-- =====================================================================
-- 02_orders.sql : staff, locations, orders, lines, advance payments
-- Order lifecycle:
--   draft -> confirmed -> packed -> booked -> shipped
--   -> delivered | refused -> returned          (cancelled before shipping)
-- =====================================================================

CREATE TABLE orders.staff (
    staff_id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name     text NOT NULL,
    role     text NOT NULL CHECK (role IN ('shop_admin','moderator','packer','accountant','chatbot')),
    active   boolean NOT NULL DEFAULT true
);

CREATE TABLE orders.location (
    location_id     int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    district        text NOT NULL,
    thana           text NOT NULL,
    delivery_charge numeric(8,2) NOT NULL CHECK (delivery_charge >= 0),
    UNIQUE (district, thana)
);

CREATE TABLE orders.customer_order (
    order_id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    customer_id       bigint NOT NULL REFERENCES inbox.customer,
    staff_id          int REFERENCES orders.staff,
    location_id       int REFERENCES orders.location,        -- empty while draft
    replaces_order_id bigint UNIQUE REFERENCES orders.customer_order,  -- exchange, at most once
    channel           text NOT NULL CHECK (channel IN ('messenger','website','phone')),
    status            text NOT NULL DEFAULT 'draft'
                      CHECK (status IN ('draft','confirmed','packed','booked',
                                        'shipped','delivered','refused','returned','cancelled')),
    hold_until        timestamptz,                           -- draft stock hold expiry
    address           text,
    delivery_charge   numeric(8,2) NOT NULL DEFAULT 0 CHECK (delivery_charge >= 0),
    refused           boolean NOT NULL DEFAULT false,        -- set when the parcel was refused
    cod_amount        numeric(10,2) NOT NULL DEFAULT 0,      -- DERIVED (trigger + cod_due)
    created_at        timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT location_once_confirmed CHECK (
        status IN ('draft','cancelled') OR (location_id IS NOT NULL AND address IS NOT NULL)),
    CONSTRAINT not_self_exchange CHECK (replaces_order_id IS NULL OR replaces_order_id <> order_id)
);

CREATE TABLE orders.order_line (                              -- weak entity
    order_id   bigint NOT NULL REFERENCES orders.customer_order ON DELETE CASCADE,
    line_no    int NOT NULL,
    product_id int NOT NULL,                                  -- product catalogue lives outside this database
    qty        int NOT NULL CHECK (qty > 0),
    unit_price numeric(10,2) NOT NULL CHECK (unit_price >= 0),
    PRIMARY KEY (order_id, line_no)
);

CREATE TABLE orders.payment (
    payment_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    order_id   bigint NOT NULL REFERENCES orders.customer_order ON DELETE CASCADE,
    provider   text NOT NULL CHECK (provider IN ('bkash','nagad','rocket')),
    trx_id     text NOT NULL,
    amount     numeric(10,2) NOT NULL CHECK (amount > 0),
    status     text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','verified','rejected')),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (provider, trx_id)                                 -- one TrxID counts once
);

-- ---------------------------------------------------------------------
-- Functions
-- ---------------------------------------------------------------------
CREATE FUNCTION orders.status_rank(p_status text) RETURNS int
LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE p_status
        WHEN 'draft' THEN 0 WHEN 'confirmed' THEN 1 WHEN 'packed' THEN 2 WHEN 'booked' THEN 3
        WHEN 'shipped' THEN 4 WHEN 'delivered' THEN 5 WHEN 'refused' THEN 5
        WHEN 'returned' THEN 6 WHEN 'cancelled' THEN 7 END
$$;

CREATE FUNCTION orders.delivery_charge(p_location_id int) RETURNS numeric
LANGUAGE sql STABLE AS $$
    SELECT delivery_charge FROM orders.location WHERE location_id = p_location_id
$$;

-- COD to collect = items + delivery - verified advance
CREATE FUNCTION orders.cod_due(p_order_id bigint) RETURNS numeric
LANGUAGE sql STABLE AS $$
    SELECT greatest(0,
        coalesce((SELECT sum(qty * unit_price) FROM orders.order_line WHERE order_id = p_order_id), 0)
        + o.delivery_charge
        - coalesce((SELECT sum(amount) FROM orders.payment
                    WHERE order_id = p_order_id AND status = 'verified'), 0))
    FROM orders.customer_order o WHERE o.order_id = p_order_id
$$;

-- blocked / high / medium / low, from refused parcels
CREATE FUNCTION orders.risk_level(p_customer_id bigint) RETURNS text
LANGUAGE plpgsql STABLE AS $$
DECLARE v_total int; v_refused int;
BEGIN
    IF EXISTS (SELECT 1 FROM inbox.customer WHERE customer_id = p_customer_id AND blacklisted) THEN
        RETURN 'blocked';
    END IF;
    SELECT count(*) FILTER (WHERE status NOT IN ('draft','cancelled')),
           count(*) FILTER (WHERE refused)
      INTO v_total, v_refused
      FROM orders.customer_order WHERE customer_id = p_customer_id;
    IF v_refused >= 2 OR (v_total >= 3 AND v_refused::numeric / v_total > 0.4) THEN RETURN 'high';
    ELSIF v_refused = 1 THEN RETURN 'medium';
    END IF;
    RETURN 'low';
END $$;

-- ---------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------
-- Orders only move forward
CREATE FUNCTION orders.trg_status_forward() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE r_old int := orders.status_rank(OLD.status); r_new int := orders.status_rank(NEW.status);
BEGIN
    IF NEW.status <> OLD.status THEN
        IF r_new <= r_old OR (NEW.status = 'cancelled' AND r_old > 3) THEN
            RAISE EXCEPTION 'invalid_status_move: order % cannot go from % to %',
                OLD.order_id, OLD.status, NEW.status USING ERRCODE = 'IP001';
        END IF;
        IF NEW.status = 'refused' THEN NEW.refused := true; END IF;
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER order_status_forward BEFORE UPDATE OF status ON orders.customer_order
    FOR EACH ROW EXECUTE FUNCTION orders.trg_status_forward();

-- Keep cod_amount correct
CREATE FUNCTION orders.trg_refresh_cod() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE v_order bigint := CASE WHEN TG_OP = 'DELETE' THEN OLD.order_id ELSE NEW.order_id END;
BEGIN
    UPDATE orders.customer_order SET cod_amount = orders.cod_due(v_order)
     WHERE order_id = v_order AND cod_amount IS DISTINCT FROM orders.cod_due(v_order);
    RETURN NULL;
END $$;
CREATE TRIGGER line_cod  AFTER INSERT OR UPDATE OR DELETE ON orders.order_line
    FOR EACH ROW EXECUTE FUNCTION orders.trg_refresh_cod();
CREATE TRIGGER pay_cod   AFTER INSERT OR UPDATE OR DELETE ON orders.payment
    FOR EACH ROW EXECUTE FUNCTION orders.trg_refresh_cod();
CREATE TRIGGER order_cod AFTER INSERT OR UPDATE OF delivery_charge ON orders.customer_order
    FOR EACH ROW EXECUTE FUNCTION orders.trg_refresh_cod();

-- ---------------------------------------------------------------------
-- place_order: the order, its lines and the bKash advance, all or nothing.
-- p_lines: [{"product_id":1,"qty":2,"unit_price":850}, ...]
-- ---------------------------------------------------------------------
CREATE FUNCTION orders.place_order(
    p_customer_id bigint, p_staff_id int, p_channel text,
    p_location_id int, p_address text, p_lines jsonb,
    p_advance_provider text DEFAULT NULL, p_advance_trx text DEFAULT NULL,
    p_advance_amount numeric DEFAULT NULL,
    p_as_draft boolean DEFAULT false,
    p_replaces_order_id bigint DEFAULT NULL, p_hold_minutes int DEFAULT 30)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
    v_order bigint; v_risk text; v_adv numeric := coalesce(p_advance_amount, 0);
BEGIN
    IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) = 0 THEN
        RAISE EXCEPTION 'empty_order: an order needs at least one line' USING ERRCODE = 'OR001';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM inbox.customer WHERE customer_id = p_customer_id) THEN
        RAISE EXCEPTION 'unknown_customer: %', p_customer_id USING ERRCODE = 'OR002';
    END IF;
    v_risk := orders.risk_level(p_customer_id);
    IF v_risk = 'blocked' THEN
        RAISE EXCEPTION 'customer_blacklisted: %', p_customer_id USING ERRCODE = 'OR003';
    END IF;
    IF v_risk = 'high' AND v_adv <= 0 AND NOT p_as_draft THEN
        RAISE EXCEPTION 'advance_required: high-risk customer % must pay an advance', p_customer_id
            USING ERRCODE = 'OR004';
    END IF;
    IF NOT p_as_draft AND (p_location_id IS NULL OR p_address IS NULL) THEN
        RAISE EXCEPTION 'location_required: confirmed orders need a location and address'
            USING ERRCODE = 'OR005';
    END IF;
    IF p_replaces_order_id IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM orders.customer_order
             WHERE order_id = p_replaces_order_id AND customer_id = p_customer_id
               AND status IN ('delivered','refused','returned')) THEN
        RAISE EXCEPTION 'invalid_exchange: order % cannot be replaced', p_replaces_order_id
            USING ERRCODE = 'OR006';
    END IF;

    INSERT INTO orders.customer_order(customer_id, staff_id, location_id, replaces_order_id, channel,
                                      status, hold_until, address, delivery_charge)
    VALUES (p_customer_id, p_staff_id, p_location_id, p_replaces_order_id, p_channel,
            CASE WHEN p_as_draft THEN 'draft' ELSE 'confirmed' END,
            CASE WHEN p_as_draft THEN now() + make_interval(mins => p_hold_minutes) END,
            p_address, coalesce(orders.delivery_charge(p_location_id), 0))
    RETURNING order_id INTO v_order;

    INSERT INTO orders.order_line(order_id, line_no, product_id, qty, unit_price)
    SELECT v_order, (row_number() OVER (ORDER BY q.product_id))::int, q.product_id, q.qty, q.unit_price
      FROM (SELECT x.product_id, sum(x.qty)::int AS qty, max(x.unit_price) AS unit_price
              FROM jsonb_to_recordset(p_lines) AS x(product_id int, qty int, unit_price numeric)
             GROUP BY x.product_id) q;

    IF p_advance_provider IS NOT NULL THEN
        INSERT INTO orders.payment(order_id, provider, trx_id, amount, status)
        VALUES (v_order, p_advance_provider, p_advance_trx, v_adv, 'verified');
    END IF;
    RETURN v_order;
END $$;

-- The chatbot may only draft; staff confirm.
CREATE FUNCTION orders.chatbot_draft_order(p_customer_id bigint, p_lines jsonb,
        p_location_id int DEFAULT NULL, p_address text DEFAULT NULL)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
    RETURN orders.place_order(p_customer_id,
        (SELECT staff_id FROM orders.staff WHERE role = 'chatbot' AND active ORDER BY staff_id LIMIT 1),
        'messenger', p_location_id, p_address, p_lines, p_as_draft => true);
END $$;

CREATE FUNCTION orders.confirm_order(p_order_id bigint, p_location_id int DEFAULT NULL,
        p_address text DEFAULT NULL, p_staff_id int DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE o orders.customer_order%ROWTYPE; v_loc int; v_addr text;
BEGIN
    SELECT * INTO o FROM orders.customer_order WHERE order_id = p_order_id FOR UPDATE;
    IF NOT FOUND OR o.status <> 'draft' THEN
        RAISE EXCEPTION 'invalid_status_move: only a draft can be confirmed' USING ERRCODE = 'IP001';
    END IF;
    v_loc := coalesce(p_location_id, o.location_id);
    v_addr := coalesce(p_address, o.address);
    IF v_loc IS NULL OR v_addr IS NULL THEN
        RAISE EXCEPTION 'location_required: confirmed orders need a location and address' USING ERRCODE = 'OR005';
    END IF;
    UPDATE orders.customer_order
       SET location_id = v_loc, address = v_addr, delivery_charge = orders.delivery_charge(v_loc),
           hold_until = NULL, staff_id = coalesce(p_staff_id, staff_id), status = 'confirmed'
     WHERE order_id = p_order_id;
END $$;

-- Move an order to its next status (packed, booked, shipped, delivered, refused, returned, cancelled)
CREATE PROCEDURE orders.advance_order(p_order_id bigint, p_status text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
    UPDATE orders.customer_order SET status = p_status WHERE order_id = p_order_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'unknown order %', p_order_id USING ERRCODE = 'OR002'; END IF;
END $$;

-- Auto-confirm guardrails: draft, complete address, low risk, bot not paused,
-- total under the limit (default 5,000 BDT)
CREATE FUNCTION orders.can_auto_confirm(p_order_id bigint, p_limit numeric DEFAULT 5000)
RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT coalesce(
        o.status = 'draft' AND o.location_id IS NOT NULL AND o.address IS NOT NULL
        AND (coalesce((SELECT sum(qty * unit_price) FROM orders.order_line WHERE order_id = o.order_id), 0)
             + o.delivery_charge) < p_limit
        AND orders.risk_level(o.customer_id) = 'low'
        AND NOT coalesce(c.bot_paused_until > now(), false), false)
    FROM orders.customer_order o JOIN inbox.customer c USING (customer_id)
    WHERE o.order_id = p_order_id
$$;

CREATE FUNCTION orders.auto_confirm_drafts(p_limit numeric DEFAULT 5000) RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE r record; n int := 0;
BEGIN
    FOR r IN SELECT order_id FROM orders.customer_order WHERE status = 'draft' ORDER BY order_id LOOP
        IF orders.can_auto_confirm(r.order_id, p_limit) THEN
            PERFORM orders.confirm_order(r.order_id);
            n := n + 1;
        END IF;
    END LOOP;
    RETURN n;
END $$;

-- Draft holds expire on a timer
CREATE FUNCTION orders.release_expired_holds() RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE r record; n int := 0;
BEGIN
    FOR r IN SELECT order_id FROM orders.customer_order
              WHERE status = 'draft' AND hold_until < now()
              ORDER BY order_id FOR UPDATE SKIP LOCKED LOOP
        UPDATE orders.customer_order SET status = 'cancelled', hold_until = NULL
         WHERE order_id = r.order_id;
        n := n + 1;
    END LOOP;
    RETURN n;
END $$;

CREATE PROCEDURE orders.merge_customers(p_keep bigint, p_drop bigint)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE d inbox.customer%ROWTYPE;
BEGIN
    IF p_keep = p_drop THEN
        RAISE EXCEPTION 'cannot merge a customer with itself' USING ERRCODE = 'OR002';
    END IF;
    SELECT * INTO d FROM inbox.customer WHERE customer_id = p_drop FOR UPDATE;
    IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM inbox.customer WHERE customer_id = p_keep) THEN
        RAISE EXCEPTION 'unknown_customer' USING ERRCODE = 'OR002';
    END IF;
    UPDATE orders.customer_order SET customer_id = p_keep WHERE customer_id = p_drop;
    UPDATE inbox.message         SET customer_id = p_keep WHERE customer_id = p_drop;
    UPDATE inbox.customer SET psid = NULL WHERE customer_id = p_drop;
    UPDATE inbox.customer k
       SET psid = coalesce(k.psid, d.psid),
           blacklisted = k.blacklisted OR d.blacklisted,
           last_customer_msg_at = greatest(k.last_customer_msg_at, d.last_customer_msg_at)
     WHERE k.customer_id = p_keep;
    DELETE FROM inbox.customer WHERE customer_id = p_drop;
END $$;

-- Link chat messages to the order they led to
ALTER TABLE inbox.message
    ADD CONSTRAINT message_order_fk FOREIGN KEY (order_id) REFERENCES orders.customer_order ON DELETE SET NULL;
