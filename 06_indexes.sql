-- =====================================================================
-- 06_indexes.sql : indexes for "where is my parcel?" style lookups
-- Compare with 07_benchmark.sql (EXPLAIN ANALYZE before and after).
-- =====================================================================
CREATE INDEX ix_message_customer_time ON inbox.message (customer_id, sent_at DESC);
CREATE INDEX ix_message_order         ON inbox.message (order_id) WHERE order_id IS NOT NULL;
CREATE INDEX ix_order_customer        ON orders.customer_order (customer_id, created_at DESC);
CREATE INDEX ix_order_status          ON orders.customer_order (status);
CREATE INDEX ix_order_location        ON orders.customer_order (location_id);
CREATE INDEX ix_order_hold            ON orders.customer_order (hold_until) WHERE status = 'draft';
CREATE INDEX ix_order_line_product    ON orders.order_line (product_id);
CREATE INDEX ix_payment_order         ON orders.payment (order_id);
CREATE INDEX ix_audit_table_key       ON orders.audit_log (table_name, row_key);
ANALYZE;
