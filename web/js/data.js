// The data object: its tables, validate(), the seed with fresh times, money and Dhaka time, and the saved copy.
(function () {
  'use strict';
  const I2P = globalThis.I2P = globalThis.I2P || {};
  const KEY = 'i2p.lab3.v1';

  const TABLES = {
    product: ['product_id', 'name', 'category', 'options'],
    variant: ['variant_id', 'product_id', 'values', 'price', 'on_hand', 'reserved', 'reorder_level'],
    delivery_zone: ['zone_id', 'name', 'charge'],
    location: ['location_id', 'zone_id', 'district', 'thana'],
    channel: ['channel_id', 'name'],
    customer: ['customer_id', 'name', 'phone', 'blacklisted', 'created_at'],
    conversation: ['conversation_id', 'customer_id', 'channel_id', 'last_customer_msg_at'],
    message: ['message_id', 'conversation_id', 'sender', 'text', 'sent_at'],
    staff: ['staff_id', 'name', 'role'],
    customer_order: ['order_id', 'customer_id', 'channel_id', 'staff_id', 'location_id', 'address', 'status',
      'delivery_charge', 'hold_until', 'created_at'],
    order_line: ['order_id', 'line_no', 'variant_id', 'qty', 'unit_price'],
    payment: ['payment_id', 'order_id', 'provider', 'trx_id', 'amount', 'created_at'],
    stock_movement: ['movement_id', 'variant_id', 'qty', 'kind', 'order_id', 'line_no', 'created_at']
  };
  const FKS = [ // table, column, referenced table, may be null
    ['variant', 'product_id', 'product'], ['location', 'zone_id', 'delivery_zone'],
    ['conversation', 'customer_id', 'customer'], ['conversation', 'channel_id', 'channel'],
    ['message', 'conversation_id', 'conversation'], ['customer_order', 'customer_id', 'customer'],
    ['customer_order', 'channel_id', 'channel'], ['customer_order', 'staff_id', 'staff', true],
    ['customer_order', 'location_id', 'location', true], ['order_line', 'order_id', 'customer_order'],
    ['order_line', 'variant_id', 'variant'], ['payment', 'order_id', 'customer_order'],
    ['stock_movement', 'variant_id', 'variant']
  ];
  const UNIQUES = [['customer', ['phone']], ['location', ['district', 'thana']],
    ['conversation', ['customer_id', 'channel_id']], ['payment', ['provider', 'trx_id']]];
  const PROVIDERS = ['bkash', 'nagad', 'rocket'];
  const STATUSES = ['draft', 'confirmed', 'packed', 'booked', 'shipped', 'delivered', 'refused', 'returned', 'cancelled'];
  const OPEN = ['draft', 'confirmed', 'packed', 'booked'];
  const ENUMS = [['channel', 'name', ['messenger', 'website', 'phone']], ['message', 'sender', ['customer', 'staff', 'ai']],
    ['staff', 'role', ['shop_admin', 'moderator', 'packer', 'accountant']], ['customer_order', 'status', STATUSES],
    ['payment', 'provider', PROVIDERS], ['stock_movement', 'kind', ['order_out', 'return_in']]];

  const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const num = v => typeof v === 'number' && isFinite(v);
  const pos = v => num(v) && v > 0;
  const nonneg = v => num(v) && v >= 0;
  const copy = v => JSON.parse(JSON.stringify(v));
  const round2 = x => Math.round(x * 100) / 100;
  const iso = d => d.toISOString().slice(0, 19) + 'Z';
  const TIME_KEY = /_at$|^hold_until$/, ISO = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/;

  // Every broken rule, as a list of sentences (empty when the data is fine).
  function problems(d) {
    const out = [], rows = {}, keys = {};
    const bad = m => { out.push(m); return false; };
    if (!isObj(d)) return ['data is not an object'];
    Object.keys(TABLES).forEach(t => {
      if (!Array.isArray(d[t])) return bad(t + ': table missing');
      rows[t] = d[t].filter((r, i) => isObj(r) || bad(t + '[' + i + ']: row is not an object'));
      const key = t === 'order_line' ? ['order_id', 'line_no'] : [TABLES[t][0]], seen = keys[t] = {};
      rows[t].forEach((r, i) => {
        if (Object.keys(r).sort().join() !== TABLES[t].slice().sort().join()) bad(t + '[' + i + ']: columns must be ' + TABLES[t].join(', '));
        Object.keys(r).forEach(c => {
          if (TIME_KEY.test(c) && r[c] !== null && !(ISO.test(r[c]) && !isNaN(Date.parse(r[c])))) bad(t + '[' + i + '].' + c + ': not a UTC time');
        });
        const k = key.map(c => r[c]).join('/');
        if (seen[k]) bad(t + ': duplicate key ' + k);
        seen[k] = true;
      });
    });
    const each = (t, fn) => (rows[t] || []).forEach(fn);
    FKS.forEach(([t, c, ref, nullable]) => each(t, r => {
      if (r[c] === null) { if (!nullable) bad(t + '.' + c + ': required'); } else if (!(keys[ref] || {})[r[c]]) bad(t + '.' + c + '=' + r[c] + ': no such ' + ref);
    }));
    UNIQUES.forEach(([t, cols]) => {
      const seen = {};
      each(t, r => {
        if (cols.some(c => r[c] === null)) return;
        const k = cols.map(c => r[c]).join('/');
        if (seen[k]) bad(t + ': UNIQUE [' + cols.join(', ') + '] violated by ' + k);
        seen[k] = true;
      });
    });
    ENUMS.forEach(([t, c, list]) => each(t, r => { if (list.indexOf(r[c]) < 0) bad(t + '.' + c + '=' + r[c] + ': not one of ' + list.join(', ')); }));

    const prod = {}, seenValues = {};
    each('product', r => {
      prod[r.product_id] = r;
      if (!(Array.isArray(r.options) && r.options.length >= 1 && r.options.length <= 2 && r.options.every(o => typeof o === 'string' && o))) bad('product ' + r.product_id + ': options must be one or two names');
    });
    each('variant', r => {
      const opts = prod[r.product_id] && Array.isArray(prod[r.product_id].options) ? prod[r.product_id].options : null;
      if (!(opts && isObj(r.values) && Object.keys(r.values).sort().join() === opts.slice().sort().join() && opts.every(o => typeof r.values[o] === 'string' && r.values[o]))) {
        bad('variant ' + r.variant_id + ': values must be exactly its product\'s options');
      } else {
        const k = r.product_id + '/' + opts.map(o => r.values[o]).join('/');
        if (seenValues[k]) bad('variant ' + r.variant_id + ': same options as another variant of its product');
        seenValues[k] = true;
      }
      if (!pos(r.price)) bad('variant ' + r.variant_id + ': price must be above 0');
      if (!nonneg(r.reorder_level)) bad('variant ' + r.variant_id + ': reorder_level must be 0 or more');
      if (!(nonneg(r.reserved) && num(r.on_hand) && r.reserved <= r.on_hand)) bad('variant ' + r.variant_id + ': reserved ' + r.reserved + ' outside 0..on_hand ' + r.on_hand);
    });
    each('delivery_zone', r => { if (!nonneg(r.charge)) bad('delivery_zone ' + r.zone_id + ': charge must be 0 or more'); });
    each('customer', r => {
      if (r.phone !== null && !/^01\d{9}$/.test(r.phone)) bad('customer ' + r.customer_id + ': phone must be 01XXXXXXXXX');
      if (typeof r.blacklisted !== 'boolean') bad('customer ' + r.customer_id + ': blacklisted must be true or false');
    });
    each('payment', r => { if (!pos(r.amount)) bad('payment ' + r.payment_id + ': amount must be above 0'); });
    each('stock_movement', r => {
      if (!num(r.qty)) bad('stock_movement ' + r.movement_id + ': qty must be a number');
      if (!(keys.order_line || {})[r.order_id + '/' + r.line_no]) bad('stock_movement ' + r.movement_id + ': no order_line (' + r.order_id + ', ' + r.line_no + ')');
    });
    const held = {}, status = {};
    each('customer_order', r => {
      status[r.order_id] = r.status;
      if (!nonneg(r.delivery_charge)) bad('customer_order ' + r.order_id + ': delivery_charge must be 0 or more');
      if (r.status !== 'draft' && r.status !== 'cancelled' && (r.location_id === null || !String(r.address || '').trim())) {
        bad('customer_order ' + r.order_id + ': location_id and address required for status ' + r.status);
      }
    });
    each('order_line', r => {
      if (!(pos(r.qty) && Number.isInteger(r.qty))) bad('order_line (' + r.order_id + ', ' + r.line_no + '): qty must be a whole number above 0');
      if (!pos(r.unit_price)) bad('order_line (' + r.order_id + ', ' + r.line_no + '): unit_price must be above 0');
      if (OPEN.indexOf(status[r.order_id]) >= 0) held[r.variant_id] = (held[r.variant_id] || 0) + r.qty;
    });
    each('variant', r => {
      if (r.reserved !== (held[r.variant_id] || 0)) bad('variant ' + r.variant_id + ': reserved ' + r.reserved + ' should equal ' + (held[r.variant_id] || 0) + ', the quantity in draft, confirmed, packed and booked orders');
    });
    return out;
  }

  function validate(d) {
    const p = problems(d);
    if (!p.length) return;
    const e = new Error('Not saved, this would break the data rules (' + p.length + '): ' + p.slice(0, 3).join('; '));
    e.problems = p;
    throw e;
  }

  // The seed with every time (keys ending _at, and hold_until) moved by now minus the seed's anchor.
  function freshSeed(now) {
    const d = copy(I2P.SEED), delta = now.getTime() - Date.parse(I2P.ANCHOR);
    Object.keys(d).forEach(t => d[t].forEach(r => Object.keys(r).forEach(k => {
      if (TIME_KEY.test(k) && r[k]) r[k] = iso(new Date(Date.parse(r[k]) + delta));
    })));
    return d;
  }

  // ---- money and time ----
  const money = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });
  const taka = n => '৳' + money.format(n);
  const zone = { timeZone: 'Asia/Dhaka', hourCycle: 'h23' };
  const fmt = (locale, o) => { const f = new Intl.DateTimeFormat(locale, Object.assign({}, zone, o)); return v => f.format(new Date(v)); };
  const dhaka = {
    dateTime: fmt('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }),
    clock: fmt('en-GB', { hour: '2-digit', minute: '2-digit' }),
    day: fmt('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' })
  };

  // ---- the saved copy ----
  // One data object in `storage` (or only in memory when there is none). Every read and change looks at the saved
  // text first, so a second window never overwrites a newer save. `warning` says why saving is not working.
  function makeDb(storage, clock) {
    clock = clock || (() => new Date());
    try { storage.setItem('i2p.probe', '1'); storage.removeItem('i2p.probe'); } catch (e) { storage = null; }
    const db = { warning: null, listeners: [], now: clock };
    let data, raw;

    function save() {
      db.warning = null;
      if (!storage) db.warning = 'This browser is not letting the page save anything.';
      else try { storage.setItem(KEY, raw); } catch (e) { db.warning = 'Browser storage is full.'; }
      if (db.warning) db.warning += ' Changes will not survive a reload; the demo keeps working in this window.';
    }
    function take(text) {
      try { const d = JSON.parse(text); validate(d); data = d; raw = text; return true; } catch (e) { return false; }
    }
    function set(d) { data = d; raw = JSON.stringify(d); save(); db.listeners.forEach(fn => fn()); }

    db.sync = () => !!storage && !db.warning && storage.getItem(KEY) !== raw && take(storage.getItem(KEY));
    db.get = () => { db.sync(); return data; };
    // fn(copy, now) may change the copy or throw; the copy replaces the data only if it passes validate().
    db.change = fn => {
      db.sync();
      const now = clock(), work = copy(data);
      I2P.releaseHolds(work, now);
      const result = fn(work, now);
      validate(work);
      if (JSON.stringify(work) !== raw) set(work);
      return result;
    };
    db.reset = () => set(freshSeed(clock()));
    db.exportText = () => { db.sync(); return raw; };
    db.importText = text => {
      let d;
      try { d = JSON.parse(text); } catch (e) { throw new Error('This file is not JSON, so nothing was changed.'); }
      const p = problems(d);
      if (p.length) throw new Error('This file breaks the data rules, so nothing was changed. ' + p.length + ' problem(s), for example: ' + p[0]);
      set(d);
    };

    if (!(storage && take(storage.getItem(KEY)))) set(freshSeed(clock()));
    return db;
  }

  Object.assign(I2P, { KEY, TABLES, PROVIDERS, STATUSES, problems, validate, freshSeed, makeDb, taka, dhaka, round2, iso });
})();
