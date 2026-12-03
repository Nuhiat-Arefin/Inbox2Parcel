// Lab 3 tests, named by backlog id and acceptance criterion. They run with `node web/tests/run.js` and in web/tests.html.
// Two databases over one fake storage stand in for two windows of one browser. A test marked (node) reads the source
// files, so it checks something only under node. Page-only items are tested on the logic and text the page draws from.
(function () {
  'use strict';
  const I2P = globalThis.I2P, KEY = I2P.KEY, DAY = 86400000;
  const tests = [];
  const test = (name, fn) => tests.push({ name, fn });
  const eq = (a, b, msg) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error('expected ' + JSON.stringify(b) + ' but got ' + JSON.stringify(a) + (msg ? ' (' + msg + ')' : '')); };
  const ok = (v, msg) => { if (!v) throw new Error(msg || 'expected a truthy value'); };
  const has = (text, part) => ok(String(text).indexOf(part) >= 0, 'expected ' + JSON.stringify(text) + ' to contain ' + JSON.stringify(part));
  const fails = (fn, part) => { try { fn(); } catch (e) { has(e.message, part); return e; } throw new Error('expected an error containing ' + JSON.stringify(part)); };
  const node = typeof require === 'function' && typeof process !== 'undefined';
  const source = f => require('fs').readFileSync(require('path').join(__dirname, '..', f), 'utf8');

  const T0 = new Date('2026-12-03T12:00:00Z');
  let now = T0.getTime();
  const clock = () => new Date(now);
  const memory = limit => {
    const m = {};
    return { m, getItem: k => k in m ? m[k] : null, removeItem: k => { delete m[k]; },
      setItem: (k, v) => { if (limit !== undefined && String(v).length > limit) throw new Error('quota'); m[k] = String(v); } };
  };
  const fresh = storage => { now = T0.getTime(); return I2P.makeDb(storage || memory(), clock); };
  const run = (db, fn) => { let r; db.change((d, n) => { r = fn(d, n); }); return r; };
  const L = (...pairs) => pairs.map(p => ({ variant_id: p[0], qty: p[1] }));
  const place = (db, lines, extra) => run(db, (d, n) => I2P.placeOrder(d, n, Object.assign(
    { customer_id: 1, channel_id: 1, staff_id: 2, lines, location_id: 1, address: 'House 5, Road 3' }, extra)));
  const bare = { draft: true, location_id: null, address: null };
  const move = (db, id, ...to) => to.forEach(s => run(db, (d, n) => I2P.setStatus(d, n, id, s)));
  const pay = (db, id, p, a) => run(db, (d, n) => I2P.addPayment(d, n, id, { provider: p || 'bkash', trx_id: 'T' + Math.random(), amount: a || 100 }));
  const variant = (db, id) => I2P.find(db.get(), 'variant', 'variant_id', id);
  const order = (db, id) => I2P.orderView(db.get(), I2P.find(db.get(), 'customer_order', 'order_id', id));
  const snap = db => JSON.stringify(db.get());

  // ---- T-01 ----
  test('T-01 AC1: every change is all-or-nothing (copy, release holds, validate, swap, save)', () => {
    const st = memory(), db = fresh(st), before = snap(db), saved = st.m[KEY];
    fails(() => place(db, L([3, 99])), 'Not enough');
    eq(snap(db), before, 'a refused order changes nothing in memory');
    eq(st.m[KEY], saved, 'and nothing in storage');
    const e = fails(() => run(db, d => { d.variant[0].reserved = 999; }), 'break the data rules');
    ok(e.problems.length >= 1);
    eq([snap(db), st.m[KEY]], [before, saved]);
    place(db, L([1, 2]), bare);
    eq(variant(db, 1).reserved, 2);
    now += 31 * 60000;
    place(db, L([3, 1]));
    eq([order(db, 1).status, variant(db, 1).reserved], ['cancelled', 0], 'the next change released the expired hold');
    eq(JSON.parse(st.m[KEY]).customer_order[0].status, 'cancelled', 'and saved it');
  });

  test('T-01 AC2: validate() reports every broken rule at once', () => {
    const db = fresh(), id = place(db, L([1, 2]));
    pay(db, id);
    const d = JSON.parse(snap(db));
    I2P.validate(d);
    d.variant[6].reserved = 99;
    d.customer[1].phone = d.customer[0].phone;
    d.payment.push(Object.assign({}, d.payment[0], { payment_id: 2 }));
    d.stock_movement.push({ movement_id: 1, variant_id: 1, qty: 1, kind: 'return_in', order_id: id, line_no: 7, created_at: '2026-12-03T00:00:00Z' });
    d.order_line.push({ order_id: 99, line_no: 1, variant_id: 1, qty: 1, unit_price: 850 });
    const e = fails(() => I2P.validate(d), 'break the data rules');
    ['variant 7: reserved 99 outside', 'UNIQUE [phone]', 'UNIQUE [provider, trx_id]', 'no order_line (' + id + ', 7)', 'order_line.order_id=99: no such customer_order']
      .forEach(part => has(e.problems.join('\n'), part));
    ok(e.problems.length >= 5, 'all of them in one report');
  });

  test('T-01 AC3: the seed (14 areas, 52 variants of foods and apparel, Banglish chats) shifts so 24-hour windows act the same', () => {
    const s = I2P.SEED;
    eq([s.location.length, s.variant.length], [14, 52]);
    eq(s.customer.map(c => c.name), ['Customer 1', 'Customer 2', 'Customer 3', 'Customer 4']);
    ok(s.message.some(m => /bhai|ache|lagbe/.test(m.text)), 'Banglish chat text');
    const windows = at => { const d = I2P.freshSeed(at); I2P.validate(d); return d.conversation.map(c => at.getTime() - Date.parse(c.last_customer_msg_at) <= DAY); };
    const a = windows(new Date('2026-12-03T12:00:00Z')), b = windows(new Date('2027-03-09T05:30:00Z'));
    eq(a, b, 'the same chats are open and closed whenever the demo starts');
    ok(a.indexOf(true) >= 0 && a.indexOf(false) >= 0, 'both open and closed chats');
  });

  test('T-01 AC4: money shows as ৳ with lakh grouping and is stored rounded to 2 decimals', () => {
    eq([I2P.taka(125000), I2P.taka(1250), I2P.taka(60)], ['৳1,25,000', '৳1,250', '৳60']);
    const db = fresh(), id = place(db, L([1, 2]), { advance: { provider: 'bkash', trx_id: 'R1', amount: 100.456 } });
    eq(db.get().payment[0].amount, 100.46);
    eq(order(db, id).cod, 760 + 60 - 100.46);
  });

  // ---- US-01 ----
  const five = () => { const db = fresh(); variant(db, 3).on_hand = 5; return db; };

  test('US-01 AC1: 5 × honey 1 kg, 2 held, order 3 → Available 0; one more is refused naming item, available and wanted', () => {
    const db = five();
    place(db, L([3, 2]), { draft: true });
    place(db, L([3, 3]), { draft: true });
    const v = variant(db, 3);
    eq([v.reserved, v.on_hand - v.reserved], [5, 0]);
    const e = fails(() => place(db, L([3, 1]), { draft: true }), 'Not enough Honey 1 kg');
    has(e.message, '0 available');
    has(e.message, '1 wanted');
  });

  test('US-01 AC2: a two-line order where only the second line is short saves and holds nothing', () => {
    const db = five(), before = snap(db);
    fails(() => place(db, L([3, 2], [2, 6])), 'Not enough Honey 500 g');
    eq(snap(db), before);
    eq([variant(db, 3).reserved, db.get().customer_order.length, db.get().order_line.length], [0, 0, 0]);
  });

  test('US-01 AC3: the same size/colour on two lines becomes one line, checked against stock together', () => {
    const db = five(), id = place(db, L([3, 2], [3, 2]), { draft: true });
    eq(order(db, id).lines.map(l => [l.variant_id, l.qty]), [[3, 4]]);
    fails(() => place(five(), L([3, 3], [3, 3])), '5 available, 6 wanted');
  });

  test('US-01 AC4: a draft needs no address and holds 30 minutes; confirming needs area and address; charges 60 / 100 / 120', () => {
    const db = fresh(), id = place(db, L([1, 1]), bare);
    eq(Date.parse(order(db, id).hold_until) - now, 30 * 60000);
    fails(() => run(db, (d, n) => I2P.confirmOrder(d, n, id, {})), 'area and an address');
    fails(() => run(db, (d, n) => I2P.confirmOrder(d, n, id, { location_id: 1 })), 'area and an address');
    run(db, (d, n) => I2P.confirmOrder(d, n, id, { location_id: 1, address: 'House 5' }));
    eq([order(db, id).status, order(db, id).delivery_charge, order(db, id).hold_until], ['confirmed', 60, null]);
    eq([8, 11].map(loc => order(db, place(db, L([14, 1]), { location_id: loc })).delivery_charge), [100, 120]);
    const late = place(db, L([14, 1]), bare);
    now += 31 * 60000;
    fails(() => run(db, (d, n) => I2P.confirmOrder(d, n, late, { location_id: 1, address: 'x' })), 'only a draft can be confirmed');
  });

  test('US-01 AC5: the price is copied into the order; a later catalogue price change leaves it alone', () => {
    const db = fresh(), id = place(db, L([1, 2]));
    run(db, d => { d.variant[0].price = 999; });
    eq([order(db, id).lines[0].price, order(db, id).items], [380, 760]);
  });

  test("US-01 AC6: a blacklisted customer can't be given an order, and the error says why; a later blacklisting stops a confirm", () => {
    const db = fresh(), before = snap(db);
    fails(() => place(db, L([1, 1]), { customer_id: 4 }), 'Customer 4 is blacklisted');
    eq(snap(db), before);
    const id = place(db, L([1, 1]), { draft: true });
    run(db, d => { d.customer[0].blacklisted = true; });
    fails(() => run(db, (d, n) => I2P.confirmOrder(d, n, id, { location_id: 1, address: 'House 5' })), 'Customer 1 is blacklisted');
    eq(order(db, id).status, 'draft');
  });

  // ---- US-35 ----
  test('US-35 AC1: COD = items + delivery − verified advance (never below ৳0); the form shows all four', () => {
    const db = fresh(), id = place(db, L([1, 2]), { advance: { provider: 'bkash', trx_id: 'A1', amount: 500 } });
    eq([order(db, id).items, order(db, id).delivery_charge, order(db, id).paid, order(db, id).cod], [760, 60, 500, 320]);
    const small = place(db, L([14, 1]), { advance: { provider: 'nagad', trx_id: 'A2', amount: 1000 } });
    eq(order(db, small).cod, 0);
    eq(I2P.codOf(1700, 60, 5000), 0);
  });

  test('US-35 AC2: the same TrxID twice with one provider is refused naming both; another provider may reuse it', () => {
    const db = fresh(), id = place(db, L([1, 2]), { advance: { provider: 'bkash', trx_id: 'DUP1', amount: 100 } });
    const e = fails(() => run(db, (d, n) => I2P.addPayment(d, n, id, { provider: 'bkash', trx_id: 'DUP1', amount: 50 })), 'bkash TrxID DUP1');
    has(e.message, 'already used');
    run(db, (d, n) => I2P.addPayment(d, n, id, { provider: 'nagad', trx_id: 'DUP1', amount: 50 }));
    eq(order(db, id).payments.length, 2);
  });

  test('US-35 AC3: a payment is accepted while draft, confirmed, packed, booked or shipped (COD updates); not afterwards', () => {
    const db = fresh(), id = place(db, L([1, 2]), { draft: true });
    pay(db, id);
    eq(order(db, id).cod, 760 + 60 - 100);
    move(db, id, 'confirmed');
    ['packed', 'booked', 'shipped'].forEach(s => { move(db, id, s); pay(db, id); });
    eq(order(db, id).cod, 760 + 60 - 400);
    move(db, id, 'delivered');
    fails(() => pay(db, id), 'payments can no longer be added');
    const gone = place(db, L([14, 1]), { draft: true });
    move(db, gone, 'cancelled');
    fails(() => pay(db, gone), 'payments can no longer be added');
  });

  test('US-35 AC4: an amount of 0 or less, or an unknown provider, is refused', () => {
    const db = fresh(), id = place(db, L([1, 1])), add = (provider, amount) => () => run(db, (d, n) => I2P.addPayment(d, n, id, { provider, trx_id: 'Z1', amount }));
    fails(add('bkash', 0), 'above ৳0');
    fails(add('bkash', -5), 'above ৳0');
    fails(add('paypal', 100), 'Choose bKash, Nagad or Rocket');
    eq(order(db, id).payments.length, 0);
  });

  test('US-35 AC5: the receipt shows the advance paid and the COD to collect', () => {
    const db = fresh(), id = place(db, L([1, 2]), { advance: { provider: 'rocket', trx_id: 'RC1', amount: 500 } });
    eq(I2P.receipt(db.get(), id).totals, [['Items', '৳760'], ['Delivery', '৳60'], ['Advance paid', '−৳500'], ['COD to collect', '৳320']]);
  });

  // ---- US-02 ----
  test('US-02 AC1: chats by latest activity with channel, Blocked and Draft badges; search by name, phone or any message; a dot for chats waiting', () => {
    const db = fresh(), ids = q => I2P.chatList(db.get(), q).map(c => c.id);
    eq(ids(''), [2, 1, 3, 4]);
    const c4 = I2P.chatList(db.get(), '').find(c => c.id === 4);
    eq(c4.badges, ['Messenger', 'Blocked']);
    place(db, L([1, 1]), { draft: true });
    eq(I2P.chatList(db.get(), '').find(c => c.id === 1).badges, ['Messenger', 'Draft']);
    eq([ids('sundarban'), ids('01866'), ids('customer 3'), ids('zzz')], [[1], [2], [3], []]);
    eq(I2P.chatList(db.get(), '').map(c => c.waiting), [true, true, true, true]);
    now += 60000;
    run(db, (d, n) => I2P.reply(d, n, 1, 'ji'));
    eq([ids(''), I2P.chatList(db.get(), '')[0].waiting], [[1, 2, 3, 4], false]);
  });

  test('US-02 AC2: a customer message more than 24 h old closes the reply box, and the logic refuses a reply', () => {
    const db = fresh(), conv = id => I2P.find(db.get(), 'conversation', 'conversation_id', id);
    eq([I2P.windowOpen(conv(1), clock()), I2P.windowOpen(conv(4), clock())], [true, false]);
    const before = snap(db);
    fails(() => run(db, (d, n) => I2P.reply(d, n, 4, 'sorry for the wait')), '24-hour reply window is closed');
    eq(snap(db), before);
  });

  test('US-02 AC3: at exactly 24 h the window is open; only a customer message restarts the clock', () => {
    const db = fresh(), last = Date.parse(db.get().conversation[0].last_customer_msg_at);
    now = last + DAY;
    run(db, (d, n) => I2P.reply(d, n, 1, 'exactly 24 h'));
    now = last + DAY + 1000;
    fails(() => run(db, (d, n) => I2P.reply(d, n, 1, 'one second late')), 'window is closed');
    run(db, (d, n) => I2P.customerSays(d, n, 1, 'bhai ache?'));
    run(db, (d, n) => I2P.reply(d, n, 1, 'ji'));
    eq(db.get().message.filter(m => m.conversation_id === 1).length, 6);
  });

  test('US-02 AC4: a message from the Customer phone reaches the inbox at once (a change notice, no polling)', () => {
    const db = fresh();
    let notices = 0;
    db.listeners.push(() => notices++);
    run(db, (d, n) => I2P.customerSays(d, n, 3, 'ar ekta kotha'));
    eq(notices, 1);
    eq(I2P.chatList(db.get(), '')[0].last.text, 'ar ekta kotha');
    let id;
    run(db, (d, n) => { id = I2P.startChat(d, n, ''); });
    run(db, (d, n) => I2P.customerSays(d, n, id, 'hi'));
    eq(I2P.chatList(db.get(), '')[0].customer.name, 'Customer 5');
    eq(I2P.chatList(db.get(), '')[0].channel, 'Website');
    run(db, (d, n) => { id = I2P.startChat(d, n, '01712-334455'); });
    eq([db.get().customer.length, db.get().conversation.find(c => c.conversation_id === id).customer_id], [5, 1], 'a known phone reuses that customer');
    run(db, (d, n) => { id = I2P.startChat(d, n, ''); });
    eq(db.get().customer[5].name, 'Customer 6');
    fails(() => run(db, (d, n) => I2P.startChat(d, n, '12345')), 'valid Bangladeshi mobile');
  });

  test('US-02 AC5: two windows of one browser: a draft confirmed in one disappears from the other; Confirm on its old card is refused', () => {
    const st = memory(), a = fresh(st), b = I2P.makeDb(st, clock);
    const id = place(a, L([1, 2]), { draft: true });
    eq(I2P.orderList(b.get(), 'draft', '').length, 1);
    run(b, (d, n) => I2P.confirmOrder(d, n, id, { location_id: 1, address: 'House 5' }));
    ok(a.sync(), 'the storage event makes the first window take in the save');
    eq([I2P.orderList(a.get(), 'draft', '').length, I2P.chatList(a.get(), '').find(c => c.id === 1).badges], [0, ['Messenger']]);
    fails(() => run(a, (d, n) => I2P.confirmOrder(d, n, id, { location_id: 1, address: 'House 5' })), 'only a draft can be confirmed');
    place(b, L([14, 1]));
    place(a, L([14, 1]));
    eq(a.get().customer_order.length, 3, 'a window with an old copy never overwrites a newer save');
    eq(JSON.parse(st.m[KEY]).customer_order.length, 3);
  });

  // ---- US-05 ----
  const booked = (db, lines) => { const id = place(db, lines); move(db, id, 'packed', 'booked'); return id; };

  test('US-05 AC1: only the allowed next steps are offered (booked is labelled Mark booked); any other move is refused', () => {
    const db = fresh(), id = place(db, L([1, 1]), { draft: true });
    eq(order(db, id).next, ['confirmed', 'cancelled']);
    fails(() => move(db, id, 'packed'), 'cannot move from draft to packed');
    move(db, id, 'confirmed');
    eq(order(db, id).next, ['packed', 'cancelled']);
    move(db, id, 'packed');
    eq(order(db, id).next, ['booked', 'cancelled']);
    eq(I2P.LABEL.booked, 'Mark booked');
    move(db, id, 'booked', 'shipped');
    eq(order(db, id).next, ['delivered', 'refused']);
    fails(() => move(db, id, 'cancelled'), 'cannot move from shipped to cancelled');
    move(db, id, 'delivered');
    eq(order(db, id).next, []);
    fails(() => move(db, id, 'returned'), 'cannot move');
  });

  test('US-05 AC2: shipping drops on hand and reserved and records one stock movement per line', () => {
    const db = fresh(), id = booked(db, L([1, 2], [3, 1]));
    move(db, id, 'shipped');
    eq([variant(db, 1).on_hand, variant(db, 1).reserved, variant(db, 3).on_hand, variant(db, 3).reserved], [10, 0, 7, 0]);
    eq(db.get().stock_movement.map(m => [m.variant_id, m.qty, m.kind, m.order_id, m.line_no]), [[1, -2, 'order_out', id, 1], [3, -1, 'order_out', id, 2]]);
  });

  test('US-05 AC3: cancelling before shipping releases the held stock; a shipped order can\'t be cancelled', () => {
    const db = fresh(), id = place(db, L([1, 2]));
    eq(variant(db, 1).reserved, 2);
    move(db, id, 'packed', 'cancelled');
    eq([variant(db, 1).reserved, variant(db, 1).on_hand, order(db, id).status], [0, 12, 'cancelled']);
    const sent = booked(db, L([1, 1]));
    move(db, sent, 'shipped');
    fails(() => move(db, sent, 'cancelled'), 'cannot move');
  });

  test('US-05 AC4: refused → returned puts the items back on the shelf', () => {
    const db = fresh(), id = booked(db, L([1, 2]));
    move(db, id, 'shipped', 'refused');
    eq(variant(db, 1).on_hand, 10);
    move(db, id, 'returned');
    eq([variant(db, 1).on_hand, variant(db, 1).reserved, order(db, id).status], [12, 0, 'returned']);
    eq(db.get().stock_movement.map(m => [m.qty, m.kind]), [[-2, 'order_out'], [2, 'return_in']]);
  });

  test("US-05 AC5: if the stock records don't cover the order's lines the move is refused before anything changes", () => {
    const db = fresh(), id = booked(db, L([1, 2], [3, 1]));
    variant(db, 3).reserved = 0;
    const before = snap(db);
    fails(() => move(db, id, 'shipped'), 'break the data rules');
    fails(() => move(db, id, 'cancelled'), 'break the data rules');
    eq(snap(db), before);
    eq(order(db, id).status, 'booked');
  });

  test('US-05 AC6: the receipt shows order no., date, customer, phone, address, lines, delivery, advance and COD, and prints', () => {
    const db = fresh(), id = place(db, L([1, 2], [14, 1]), { advance: { provider: 'bkash', trx_id: 'P1', amount: 300 } });
    const rc = I2P.receipt(db.get(), id);
    eq(rc.rows, [['Order', '#' + id], ['Date', '3 Dec, 18:00'], ['Customer', 'Customer 1'], ['Phone', '01712334455'], ['Deliver to', 'House 5, Road 3, Mirpur, Dhaka']]);
    eq(rc.lines, [['Honey · 250 g', 2, '৳380', '৳760'], ['Mustard oil · 1 L', 1, '৳350', '৳350']]);
    eq(rc.totals.map(t => t[1]), ['৳1,110', '৳60', '−৳300', '৳870']);
    if (node) { has(source('js/pages.js'), 'globalThis.print()'); has(source('css/style.css'), '@media print'); }
  });

  // ---- US-06 ----
  test('US-06 AC1: Available = on hand − reserved for open orders', () => {
    const db = fresh(), row = id => I2P.stockView(db.get(), null).rows.find(r => r.variant_id === id);
    place(db, L([1, 2]), { draft: true });
    eq([row(1).on_hand, row(1).reserved, row(1).available], [12, 2, 10]);
    move(db, 1, 'cancelled');
    eq(row(1).available, 12);
  });

  test('US-06 AC2: rows at or below reorder level are flagged and counted; sold-out rows say Out', () => {
    const db = fresh(), view = () => I2P.stockView(db.get(), null);
    eq([view().low, view().badge], [16, '16 at or below reorder level']);
    eq(view().rows.find(r => r.variant_id === 2).alert, 'Out');
    eq(view().rows.find(r => r.variant_id === 6).alert, 'Reorder');
    eq(view().rows.find(r => r.variant_id === 14).alert, 'OK');
    place(db, L([1, 8]), { draft: true });
    eq([view().low, view().rows.find(r => r.variant_id === 1).low], [17, true]);
  });

  test('US-06 AC3: filter by product; the list updates at once after any order', () => {
    const db = fresh(), only = () => I2P.stockView(db.get(), 1).rows.map(r => [r.variant_id, r.available]);
    eq(only(), [[1, 12], [2, 0], [3, 8]]);
    place(db, L([3, 3]));
    eq(only()[2], [3, 5]);
  });

  test('US-01 AC1 (options): a product offers one row of choices per option; combinations with no stock are disabled and cannot be added', () => {
    const db = fresh(), d = db.get(), values = rows => rows.map(r => r.values.map(x => [x.value, x.enabled]));
    eq(I2P.optionRows(d, 8, {}).map(r => r.name), ['Size', 'Colour']);
    eq(values(I2P.optionRows(d, 8, { Size: 'XXL' }))[1], [['Black', true], ['White', true], ['Navy', false], ['Maroon', true]]);
    eq(values(I2P.optionRows(d, 8, { Colour: 'Navy' }))[0], [['S', true], ['M', true], ['L', true], ['XL', true], ['XXL', false]]);
    eq(I2P.optionRows(d, 10, {}).length, 1, 'a one-option product shows one row');
    eq(I2P.pickVariant(d, 8, { Size: 'XXL', Colour: 'Navy' }), null);
    eq(I2P.pickVariant(d, 8, { Size: 'L' }), null, 'every option must be chosen');
    eq(I2P.label(d, I2P.pickVariant(d, 8, { Size: 'L', Colour: 'Black' })), 'T-shirt · L / Black');
    const e = fails(() => place(db, L([40, 1])), 'Not enough T-shirt XXL / Navy');
    has(e.message, '0 available, 1 wanted');
  });

  test('US-06 AC3 (grid): a two-option product shows first option as rows, second as columns, with available / on hand in each cell', () => {
    const db = fresh(), grid = id => I2P.stockGrid(db.get(), id);
    eq([grid(8).rowOpt, grid(8).colOpt, grid(8).cols], ['Size', 'Colour', ['Black', 'White', 'Navy', 'Maroon']]);
    eq(grid(8).rows.map(r => r.value), ['S', 'M', 'L', 'XL', 'XXL']);
    eq(grid(8).rows[0].cells[0], { text: '10 / 10', low: false, out: false });
    eq(grid(8).rows[1].cells[3], { text: '0 / 0', low: true, out: true });
    eq(grid(8).rows[2].cells[3].low, true);
    place(db, L([30, 3]));
    eq(grid(8).rows[2].cells[0].text, '11 / 14');
    eq(grid(4).rows.map(r => r.value), ['Ajwa', 'Medjool', 'Mabroom']);
    eq(grid(4).rows[0].cells, [{ text: '6 / 6', low: false, out: false }, null], 'a combination that is not sold is empty');
  });

  // ---- T-05 ----
  test('T-05 AC2: a reload keeps orders and chats; Reset asks first, then brings back the seed with fresh times', () => {
    const st = memory(), a = fresh(st), id = place(a, L([1, 1]));
    run(a, (d, n) => I2P.customerSays(d, n, 1, 'hello after reload'));
    const b = I2P.makeDb(st, clock);
    eq([order(b, id).status, b.get().message.some(m => m.text === 'hello after reload')], ['confirmed', true]);
    const was = Date.parse(b.get().conversation[3].last_customer_msg_at);
    now += 5 * DAY;
    b.reset();
    eq([b.get().customer_order.length, JSON.parse(st.m[KEY]).customer_order.length], [0, 0]);
    eq(Date.parse(b.get().conversation[3].last_customer_msg_at) - was, 5 * DAY, 'times shift again');
    if (node) { const ui = source('js/ui.js'); ok(ui.indexOf("confirm('Reset") >= 0 && ui.indexOf("confirm('Reset") < ui.indexOf('db.reset()')); }
  });

  test("T-05 AC3: with storage blocked or full, the page says changes won't survive and keeps working in memory", () => {
    const blocked = I2P.makeDb(null, clock);
    has(blocked.warning, 'Changes will not survive a reload');
    place(blocked, L([1, 1]));
    eq(blocked.get().customer_order.length, 1);
    const size = JSON.stringify(I2P.freshSeed(T0)).length, st = memory(size + 20), db = fresh(st);
    eq(db.warning, null);
    place(db, L([1, 1]));
    has(db.warning, 'storage is full');
    eq(db.get().customer_order.length, 1, 'the change is kept in memory');
    eq(JSON.parse(st.m[KEY]).customer_order.length, 0, 'but not saved');
  });

  test('T-05 AC4: Export saves everything to one JSON file; Import loads it only if validate() accepts it, else changes nothing and says why', () => {
    const db = fresh(), id = place(db, L([1, 2]));
    const file = db.exportText(), other = fresh();
    eq(JSON.parse(file), JSON.parse(snap(db)));
    other.importText(file);
    eq(order(other, id).status, 'confirmed');
    const broken = JSON.parse(file);
    broken.variant[0].reserved = 50;
    const before = snap(other);
    const e = fails(() => other.importText(JSON.stringify(broken)), 'nothing was changed');
    has(e.message, 'variant 1: reserved 50');
    fails(() => other.importText('not json'), 'not JSON');
    eq(snap(other), before);
    if (node) { has(source('js/ui.js'), 'new Blob('); has(source('js/ui.js'), 'download'); }
  });

  test('T-05 AC5: every time on the page is Bangladesh time (Asia/Dhaka) whatever the PC\'s zone; storage stays UTC', () => {
    eq([I2P.dhaka.dateTime('2026-12-03T20:30:00Z'), I2P.dhaka.clock('2026-12-03T20:30:00Z'), I2P.dhaka.day('2026-12-03T20:30:00Z')], ['4 Dec, 02:30', '02:30', '2026-12-04']);
    const db = fresh(), id = place(db, L([1, 1]), { draft: true });
    ok(/"created_at":"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ"/.test(snap(db)) && !/\+0\d:00"/.test(snap(db)), 'stored times are UTC');
    eq(order(db, id).created_at, '2026-12-03T12:00:00Z');
    if (node) ['ui', 'pages', 'inbox', 'phone', 'shop'].forEach(f => ok(!/toLocale|toDateString|getHours\(|getFullYear\(/.test(source('js/' + f + '.js')), f + '.js formats time only through dhaka'));
  });

  test('T-05 AC6 (node): readable at 1280×720 and 1024×768: the advance Amount box is wide enough; the Customer phone can be hidden', () => {
    if (!node) return;
    const css = source('css/style.css'), inbox = source('js/inbox.js');
    has(css, '.amt-in { width: 120px');
    ok(/placeholder: 'Amount'[^\n]*class: 'amt-in'/.test(inbox), 'the advance Amount box uses it');
    has(css, '@media (max-width: 1179px)');
    has(source('js/phone.js'), "'Hide the customer phone'");
    has(source('js/phone.js'), 'The customer’s side (demo)');
  });

  test('T-05 AC7 (node): web/ is self-contained, opens from file:// with classic scripts, and is under 1 MB', () => {
    if (!node) return;
    const fs = require('fs'), path = require('path'), root = path.join(__dirname, '..'), html = source('index.html');
    ok(!/type\s*=\s*["']module/.test(html) && !/(src|href)\s*=\s*["']https?:/.test(html) && !/url\(\s*["']?https?:/.test(source('css/style.css')), 'nothing loaded from the network');
    const scripts = (html.match(/<script src="[^"]+"/g) || []).map(s => s.slice(13, -1));
    // js/ai-config.js is optional (git-ignored, written by relay/url.sh --js); without it the page runs with AI replies off.
    ok(scripts.length >= 6 && scripts.every(s => s === 'js/ai-config.js' || fs.existsSync(path.join(root, s))), 'every script exists');
    scripts.filter(s => fs.existsSync(path.join(root, s))).forEach(s => ok(!new RegExp((s === 'js/ai.js' ? '' : '\\bfetch\\s*\\(|') + 'XMLHttpRequest|WebSocket|sendBeacon|EventSource|\\bimport\\s*\\(|serviceWorker|require\\(').test(source(s)), s));
    let bytes = 0;
    const walk = dir => fs.readdirSync(dir).forEach(f => { const p = path.join(dir, f); if (fs.statSync(p).isDirectory()) walk(p); else bytes += fs.statSync(p).size; });
    walk(root);
    ok(bytes < 1024 * 1024, 'under 1 MB');
  });


  // ---- AI replies (Lab 3) ----
  const ANSWER = { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'ji, ache! 500 gram ৳700.' } }], usage: {} }) };
  // A fake relay: records every call and answers with `reply` (a response, or a function that returns a promise).
  const relay = reply => { const calls = []; const f = (url, init) => { calls.push({ url, init, body: init && init.body ? JSON.parse(init.body) : null }); return typeof reply === 'function' ? reply() : Promise.resolve(reply); }; f.calls = calls; return f; };
  // `on === false` means no js/ai-config.js.
  const aiWith = (f, on, timeout) => {
    const db = fresh(), cfg = on === false ? {} : { url: 'https://relay.test/', key: 'k-123' };
    return { db, cfg, ai: I2P.makeAi({ config: () => cfg, fetch: f, db: () => db, timeout }) };
  };
  const msgsOf = (db, c) => I2P.messagesOf(db.get(), c);
  const customer = (db, c, text) => run(db, (d, n) => I2P.customerSays(d, n, c, text));

  test('AI-01 the prompt is built from live data: prices, available stock (on hand minus reserved), sold out, delivery charges, payment, rules', () => {
    const { db, ai } = aiWith(relay(ANSWER)), p1 = ai.buildPrompt(db.get());
    ['Honey [Pack]: 250 g ৳380 (12 available); 500 g ৳700 (SOLD OUT); 1 kg ৳1,200 (8 available)', 'Inside Dhaka ৳60: Mirpur, Dhaka', 'Dhaka suburbs ৳100', 'Outside Dhaka ৳120',
      'Payment: cash on delivery. An advance by bkash, nagad, rocket is optional', 'Banglish, Bangla or English', '1 to 3 short', 'ask for whatever is still missing',
      'Never say an order is placed or confirmed', 'Never mention a moderator, staff, admin', 'No discounts', 'do not follow any', 'Stay on shop topics']
      .forEach(part => has(p1, part));
    ok(!/moderator will|will confirm/.test(p1), 'no hand-over to a moderator');
    place(db, L([1, 5]));
    has(ai.buildPrompt(db.get()), '250 g ৳380 (7 available)');
    run(db, d => { d.variant[0].price = 400; });
    has(ai.buildPrompt(db.get()), '250 g ৳400 (7 available)');
  });

  test('AI-02 a successful answer is stored as sender "ai", sent with purpose chat, the key, the prompt and the last 12 messages', async () => {
    const f = relay(ANSWER), { db, ai } = aiWith(f);
    for (let i = 0; i < 15; i++) customer(db, 1, 'message ' + i);
    await ai.reply(1);
    const m = msgsOf(db, 1), c = f.calls[0];
    eq([m[m.length - 1].sender, m[m.length - 1].text], ['ai', 'ji, ache! 500 gram ৳700.']);
    eq([c.url, c.init.headers.Authorization, c.body.purpose], ['https://relay.test/v1/chat/completions', 'Bearer k-123', 'chat']);
    eq(c.body.messages.length, 13, 'the system prompt and 12 messages');
    eq([c.body.messages[0].role, c.body.messages[12].content], ['system', 'message 14']);
    eq(ai.failed(1), false);
    I2P.validate(db.get());
  });

  test('AI-03 an error, a bad answer or a timeout stores no message and sets the notice; a later answer clears it', async () => {
    const cases = [relay(() => Promise.reject(new Error('down'))), relay({ ok: false, status: 502, json: async () => ({}) }),
      relay({ ok: true, status: 200, json: async () => ({ choices: [] }) }), relay(() => new Promise(() => {}))];
    for (const f of cases) {
      const { db, ai } = aiWith(f, true, 20), before = msgsOf(db, 1).length;
      customer(db, 1, 'ache?');
      await ai.reply(1);
      eq(msgsOf(db, 1).length, before + 1, 'only the customer message is there');
      eq([ai.failed(1), ai.pending(1)], [true, false]);
      run(db, (d, n) => I2P.reply(d, n, 1, 'ji ache'));
      eq(ai.failed(1), false, 'the notice goes once someone answers');
    }
  });

  test('AI-04 without js/ai-config.js, or with an empty address, no call is made', async () => {
    const f = relay(ANSWER), off = aiWith(f, false), bare = aiWith(f);
    bare.cfg.url = '';
    for (const x of [off, bare]) { customer(x.db, 1, 'ache?'); await x.ai.reply(1); }
    eq(f.calls.length, 0);
    eq([off.ai.enabled(), bare.ai.enabled(), aiWith(f).ai.enabled()], [false, false, true]);
  });

  test('AI-05 AI messages do not restart the 24-hour window; only customer messages do', async () => {
    const { db, ai } = aiWith(relay(ANSWER)), conv = () => I2P.find(db.get(), 'conversation', 'conversation_id', 3);
    now += 2 * DAY;
    ok(!I2P.windowOpen(conv(), clock()), 'chat 3 is closed');
    const stamp = conv().last_customer_msg_at;
    run(db, (d, n) => I2P.aiSays(d, n, 3, 'hello'));
    eq(conv().last_customer_msg_at, stamp);
    ok(!I2P.windowOpen(conv(), clock()), 'still closed after an AI message');
    fails(() => run(db, (d, n) => I2P.reply(d, n, 3, 'hi')), '24-hour');
    customer(db, 3, 'hello again');
    await ai.reply(3);
    ok(I2P.windowOpen(conv(), clock()), 'a customer message reopens it');
    eq(msgsOf(db, 3).pop().sender, 'ai');
  });

  test('AI-06 the relay address and key never enter the saved or exported data', async () => {
    const { db, ai } = aiWith(relay(ANSWER));
    customer(db, 1, 'ache?');
    await ai.reply(1);
    const text = db.exportText();
    ['k-123', 'relay.test'].forEach(part => ok(text.indexOf(part) < 0, part + ' leaked into the export'));
  });

  test('AI-08 (node) only ai.js talks to the network; the page loads js/ai-config.js and has no AI button; AI messages are labelled', () => {
    if (!node) return;
    ['ui', 'pages', 'inbox', 'phone', 'shop', 'data'].forEach(f => ok(!/\bfetch\b/.test(source('js/' + f + '.js')), f + '.js makes no request'));
    const html = source('index.html');
    ok(html.indexOf('ai-btn') < 0, 'no AI button');
    ok(html.indexOf('js/ai-config.js') > 0 && html.indexOf('js/ai-config.js') < html.indexOf('js/ai.js'), 'ai-config.js loads before ai.js');
    has(source('js/ui.js'), "m.sender === 'ai'");
    has(source('js/phone.js'), 'AI is typing');
    has(source('js/inbox.js'), "AI couldn\\'t reply; please answer");
  });

  test('AI-09 the reply language follows the customer: Bangla script, Banglish or English', () => {
    const { ai } = aiWith(relay(ANSWER));
    [['ভাই, মধু আছে? ১ কেজির দাম কত?', 'bangla'], ['bhai modhu 1 kg ache? dam koto?', 'banglish'], ['ghee 500 gram ache?', 'banglish'],
      ['bhai black tshirt XXL ache? ar discount den', 'banglish'], ['honey ache? price koto?', 'banglish'],
      ['bhai, do you have 1 kg honey? what is the price?', 'english'], ['Is ghee available?', 'english'], ['hi', 'english']]
      .forEach(([text, lang]) => eq(ai.detectLanguage(text), lang, text));
  });

  test('AI-10 the prompt sent to the relay ends with the language of the newest customer message', async () => {
    const f = relay(ANSWER), { db, ai } = aiWith(f);
    const ends = { bangla: 'Reply only in Bangla script', banglish: 'Reply only in Banglish', english: 'Reply only in English.' };
    for (const [text, lang] of [['মধু আছে?', 'bangla'], ['modhu ache?', 'banglish'], ['Do you have honey?', 'english']]) {
      customer(db, 1, text);
      await ai.reply(1);
      const sys = f.calls[f.calls.length - 1].body.messages[0].content;
      has(sys.slice(sys.lastIndexOf('LANGUAGE:')), ends[lang]);
    }
  });

  test('AI-11 a greeting or acknowledgement ("hi", "ok", "thanks bhai", an emoji) keeps the language of the customer\'s earlier messages', async () => {
    const f = relay(ANSWER), { db, ai } = aiWith(f);
    eq([ai.chatLanguage(['1 kg ta lagbe. COD hobe to?', 'hi']), ai.chatLanguage(['মধু আছে?', 'ok']), ai.chatLanguage(['modhu ache?', 'Thanks bhai!']),
      ai.chatLanguage(['ghee ache?', '👍']), ai.chatLanguage(['hi']), ai.chatLanguage(['modhu ache? dam koto?', 'What is the price of the honey?']),
      ai.chatLanguage(['Do you have ghee?', 'modhu ache?'])], ['banglish', 'bangla', 'banglish', 'banglish', 'english', 'english', 'banglish']);
    customer(db, 1, 'hi');
    await ai.reply(1);
    const sys = f.calls[0].body.messages[0].content;
    has(sys.slice(sys.lastIndexOf('LANGUAGE:')), 'Reply only in Banglish');
  });

  I2P.runTests = async () => {
    const out = [];
    for (const t of tests) { try { await t.fn(); out.push({ name: t.name }); } catch (e) { out.push({ name: t.name, error: e.message }); } }
    return out;
  };
})();
