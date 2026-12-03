// What the shop does, with no DOM. Every action takes (data, now, ...) and may change the data or throw; the
// caller (db.change) works on a copy, so a throw leaves nothing behind.
(function () {
  'use strict';
  const I2P = globalThis.I2P;
  const { PROVIDERS, taka, dhaka, round2, iso } = I2P;
  const DAY = 24 * 3600000, HOLD = 30 * 60000;
  const NEXT = {
    draft: ['confirmed', 'cancelled'], confirmed: ['packed', 'cancelled'], packed: ['booked', 'cancelled'],
    booked: ['shipped', 'cancelled'], shipped: ['delivered', 'refused'], refused: ['returned']
  };
  const PAYABLE = ['draft', 'confirmed', 'packed', 'booked', 'shipped'];
  const LABEL = { confirmed: 'Confirm', packed: 'Pack', booked: 'Mark booked', shipped: 'Ship', delivered: 'Delivered', refused: 'Refused', returned: 'Returned', cancelled: 'Cancel' };

  const find = (d, t, col, v) => d[t].find(r => r[col] === v) || null;
  const all = (d, t, col, v) => d[t].filter(r => r[col] === v);
  const nextId = (d, t) => d[t].reduce((m, r) => Math.max(m, r[I2P.TABLES[t][0]]), 0) + 1;
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const productOf = (d, v) => find(d, 'product', 'product_id', v.product_id);
  const optionText = (d, v) => productOf(d, v).options.map(o => v.values[o]).join(' / ');
  const label = (d, v) => productOf(d, v).name + ' · ' + optionText(d, v);
  const free = v => v.on_hand - v.reserved;
  const must = (row, text) => { if (!row) throw new Error(text); return row; };
  const order = (d, id) => must(find(d, 'customer_order', 'order_id', id), 'Order #' + id + ' does not exist.');
  const blocked = c => new Error(c.name + ' is blacklisted, so no order can be placed or confirmed for them.');

  // ---- money ----
  const itemsTotal = (d, id) => round2(all(d, 'order_line', 'order_id', id).reduce((s, l) => s + l.qty * l.unit_price, 0));
  const paid = (d, id) => round2(all(d, 'payment', 'order_id', id).reduce((s, p) => s + p.amount, 0));
  const codOf = (items, delivery, advance) => Math.max(0, round2(items + delivery - advance));
  const cod = (d, o) => codOf(itemsTotal(d, o.order_id), o.delivery_charge, paid(d, o.order_id));
  const deliveryCharge = (d, locationId) => {
    const loc = must(find(d, 'location', 'location_id', locationId), 'Unknown delivery area.');
    return find(d, 'delivery_zone', 'zone_id', loc.zone_id).charge;
  };

  function addPayment(d, now, orderId, p) {
    const o = order(d, orderId), trx = String(p.trx_id || '').trim(), amount = round2(Number(p.amount));
    if (PAYABLE.indexOf(o.status) < 0) throw new Error('Order #' + orderId + ' is ' + o.status + '; payments can no longer be added.');
    if (PROVIDERS.indexOf(p.provider) < 0) throw new Error('Choose bKash, Nagad or Rocket.');
    if (!trx) throw new Error('A TrxID is required.');
    if (!(amount > 0)) throw new Error('The payment amount must be above ৳0.');
    if (d.payment.some(x => x.provider === p.provider && x.trx_id === trx)) throw new Error(p.provider + ' TrxID ' + trx + ' was already used.');
    d.payment.push({ payment_id: nextId(d, 'payment'), order_id: orderId, provider: p.provider, trx_id: trx, amount, created_at: iso(now) });
  }

  // ---- orders ----
  // o: customer_id, channel_id, staff_id, lines [{variant_id, qty}], location_id, address, advance, draft. Returns the order id.
  function placeOrder(d, now, o) {
    const cust = must(find(d, 'customer', 'customer_id', o.customer_id), 'Unknown customer.');
    if (!o.lines.length) throw new Error('The order has no items.');
    if (cust.blacklisted) throw blocked(cust);
    const want = new Map();
    o.lines.forEach(l => {
      if (!(Number.isInteger(l.qty) && l.qty > 0)) throw new Error('Each quantity must be a whole number, 1 or more.');
      want.set(l.variant_id, (want.get(l.variant_id) || 0) + l.qty);
    });
    const address = (o.address || '').trim() || null, locationId = o.location_id === undefined ? null : o.location_id;
    if (!o.draft && (locationId === null || !address)) throw new Error('An area and an address are required.');
    const id = nextId(d, 'customer_order');
    d.customer_order.push({
      order_id: id, customer_id: o.customer_id, channel_id: o.channel_id, staff_id: o.staff_id || null, location_id: locationId,
      address, status: o.draft ? 'draft' : 'confirmed', delivery_charge: locationId === null ? 0 : deliveryCharge(d, locationId),
      hold_until: o.draft ? iso(new Date(now.getTime() + HOLD)) : null, created_at: iso(now)
    });
    let n = 0;
    want.forEach((qty, vid) => {
      const v = must(find(d, 'variant', 'variant_id', vid), 'Unknown item.'), left = free(v);
      if (left < qty) throw new Error('Not enough ' + productOf(d, v).name + ' ' + optionText(d, v) + ': ' + left + ' available, ' + qty + ' wanted.');
      v.reserved += qty;
      d.order_line.push({ order_id: id, line_no: ++n, variant_id: vid, qty, unit_price: v.price });
    });
    if (o.advance) addPayment(d, now, id, o.advance);
    return id;
  }

  // o: location_id, address, staff_id (each optional, the draft's own are used otherwise)
  function confirmOrder(d, now, id, o) {
    const ord = order(d, id);
    if (ord.status !== 'draft') throw new Error('Order #' + id + ' is ' + ord.status + ', only a draft can be confirmed.');
    const cust = find(d, 'customer', 'customer_id', ord.customer_id);
    if (cust.blacklisted) throw blocked(cust);
    const loc = o.location_id || ord.location_id, address = (o.address || '').trim() || ord.address;
    if (!loc || !address) throw new Error('An area and an address are required.');
    Object.assign(ord, { location_id: loc, address, delivery_charge: deliveryCharge(d, loc), hold_until: null, status: 'confirmed', staff_id: o.staff_id || ord.staff_id });
  }

  function setStatus(d, now, id, to) {
    const ord = order(d, id);
    if ((NEXT[ord.status] || []).indexOf(to) < 0) throw new Error('Order #' + id + ' cannot move from ' + ord.status + ' to ' + to + '.');
    if (to === 'confirmed') return confirmOrder(d, now, id, {});
    all(d, 'order_line', 'order_id', id).forEach(l => {
      const v = find(d, 'variant', 'variant_id', l.variant_id), move = (qty, kind) =>
        d.stock_movement.push({ movement_id: nextId(d, 'stock_movement'), variant_id: v.variant_id, qty, kind, order_id: id, line_no: l.line_no, created_at: iso(now) });
      if (to === 'shipped') { v.on_hand -= l.qty; v.reserved -= l.qty; move(-l.qty, 'order_out'); }
      if (to === 'cancelled') v.reserved -= l.qty;
      if (to === 'returned') { v.on_hand += l.qty; move(l.qty, 'return_in'); }
    });
    ord.status = to;
  }

  function releaseHolds(d, now) {
    d.customer_order.filter(o => o.status === 'draft' && o.hold_until && Date.parse(o.hold_until) < now.getTime())
      .forEach(o => setStatus(d, now, o.order_id, 'cancelled'));
  }

  // ---- chats ----
  const windowOpen = (conv, now) => conv.last_customer_msg_at !== null && now.getTime() - Date.parse(conv.last_customer_msg_at) <= DAY;
  const say = (d, now, convId, sender, text) => {
    text = String(text || '').trim();
    if (!text) throw new Error('Type a message first.');
    must(find(d, 'conversation', 'conversation_id', convId), 'This chat does not exist.');
    d.message.push({ message_id: nextId(d, 'message'), conversation_id: convId, sender, text, sent_at: iso(now) });
  };

  function reply(d, now, convId, text) {
    const conv = must(find(d, 'conversation', 'conversation_id', convId), 'This chat does not exist.');
    if (!windowOpen(conv, now)) throw new Error('The 24-hour reply window is closed; the customer has to message first.');
    say(d, now, convId, 'staff', text);
  }

  // The AI's reply is stored like any message, but it never touches last_customer_msg_at, so it cannot reopen the 24-hour window.
  const aiSays = (d, now, convId, text) => say(d, now, convId, 'ai', text);

  function customerSays(d, now, convId, text) {
    say(d, now, convId, 'customer', text);
    find(d, 'conversation', 'conversation_id', convId).last_customer_msg_at = iso(now);
  }

  // A new website chat. A phone that belongs to a known customer reuses that customer; otherwise a new "Customer N".
  function startChat(d, now, phone) {
    phone = String(phone || '').replace(/[\s-]/g, '').replace(/^(\+?880)/, '0');
    if (phone && !/^01[3-9]\d{8}$/.test(phone)) throw new Error('That is not a valid Bangladeshi mobile number.');
    let cust = phone ? find(d, 'customer', 'phone', phone) : null;
    if (!cust) {
      const id = nextId(d, 'customer');
      cust = { customer_id: id, name: 'Customer ' + id, phone: phone || null, blacklisted: false, created_at: iso(now) };
      d.customer.push(cust);
    }
    const channel = find(d, 'channel', 'name', 'website').channel_id;
    let conv = d.conversation.find(c => c.customer_id === cust.customer_id && c.channel_id === channel);
    if (!conv) {
      conv = { conversation_id: nextId(d, 'conversation'), customer_id: cust.customer_id, channel_id: channel, last_customer_msg_at: null };
      d.conversation.push(conv);
    }
    return conv.conversation_id;
  }

  // ---- what the pages show ----
  const messagesOf = (d, convId) => all(d, 'message', 'conversation_id', convId).sort((a, b) => a.sent_at < b.sent_at ? -1 : a.sent_at > b.sent_at ? 1 : a.message_id - b.message_id);

  // The chat list: latest activity first, with badges, search (name, phone or any message) and the waiting dot.
  function chatList(d, query) {
    const q = String(query || '').trim().toLowerCase(), drafts = new Set();
    d.customer_order.forEach(o => { if (o.status === 'draft') drafts.add(o.customer_id); });
    return d.conversation.map(c => {
      const cust = find(d, 'customer', 'customer_id', c.customer_id), msgs = messagesOf(d, c.conversation_id), last = msgs[msgs.length - 1] || null;
      const channel = cap(find(d, 'channel', 'channel_id', c.channel_id).name);
      return {
        id: c.conversation_id, customer: cust, channel, last, waiting: !!last && last.sender === 'customer',
        badges: [channel].concat(cust.blacklisted ? ['Blocked'] : [], drafts.has(c.customer_id) ? ['Draft'] : []),
        at: last ? last.sent_at : cust.created_at,
        text: [cust.name, cust.phone].concat(msgs.map(m => m.text)).join('\n').toLowerCase()
      };
    }).filter(c => c.text.indexOf(q) >= 0).sort((a, b) => a.at < b.at ? 1 : a.at > b.at ? -1 : b.id - a.id);
  }

  function orderView(d, o) {
    const cust = find(d, 'customer', 'customer_id', o.customer_id), loc = o.location_id === null ? null : find(d, 'location', 'location_id', o.location_id);
    const lines = all(d, 'order_line', 'order_id', o.order_id).map(l => {
      const v = find(d, 'variant', 'variant_id', l.variant_id);
      return { variant_id: l.variant_id, qty: l.qty, price: l.unit_price, total: round2(l.qty * l.unit_price), name: label(d, v) };
    });
    return Object.assign({}, o, {
      customer: cust, channel: cap(find(d, 'channel', 'channel_id', o.channel_id).name), area: loc ? loc.thana + ', ' + loc.district : '',
      lines, items: itemsTotal(d, o.order_id), paid: paid(d, o.order_id), cod: cod(d, o), next: NEXT[o.status] || [],
      payments: all(d, 'payment', 'order_id', o.order_id)
    });
  }

  // Orders, newest first, for a status ('' = all) and a search over order no., customer, phone, status and items.
  function orderList(d, status, query) {
    const q = String(query || '').trim().toLowerCase().replace(/^#/, '');
    return d.customer_order.filter(o => !status || o.status === status).map(o => orderView(d, o))
      .filter(o => [o.order_id, o.customer.name, o.customer.phone, o.status].concat(o.lines.map(l => l.name)).join(' ').toLowerCase().indexOf(q) >= 0)
      .sort((a, b) => a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : b.order_id - a.order_id);
  }

  function stockView(d, productId) {
    const rows = d.variant.map(v => Object.assign({}, v, { product: productOf(d, v).name, text: optionText(d, v), available: free(v) }))
      .map(r => Object.assign(r, { low: r.available <= r.reorder_level, alert: r.available <= 0 ? 'Out' : r.available <= r.reorder_level ? 'Reorder' : 'OK' }));
    const low = rows.filter(r => r.low).length;
    return { rows: rows.filter(r => !productId || r.product_id === productId), low, badge: low ? low + ' at or below reorder level' : 'All stocked' };
  }

  const variantsOf = (d, productId) => d.variant.filter(v => v.product_id === productId);
  const optionValues = (d, productId, opt) => variantsOf(d, productId).map(v => v.values[opt]).filter((x, i, all) => all.indexOf(x) === i);

  // One row of choices per option of the product. A value is enabled when some in-stock variant has it together with the options already picked.
  function optionRows(d, productId, picked) {
    const opts = find(d, 'product', 'product_id', productId).options;
    return opts.map(opt => ({ name: opt, values: optionValues(d, productId, opt).map(value => ({ value, enabled: variantsOf(d, productId).some(v =>
      free(v) > 0 && v.values[opt] === value && opts.every(o => o === opt || !picked[o] || v.values[o] === picked[o])) })) }));
  }

  // The in-stock variant with exactly the picked values, or null.
  function pickVariant(d, productId, picked) {
    const opts = find(d, 'product', 'product_id', productId).options;
    return variantsOf(d, productId).find(v => free(v) > 0 && opts.every(o => v.values[o] === picked[o])) || null;
  }

  // For a two-option product: first option down the side, second across the top, "available / on hand" in each cell.
  function stockGrid(d, productId) {
    const [rowOpt, colOpt] = find(d, 'product', 'product_id', productId).options, cols = optionValues(d, productId, colOpt);
    return { rowOpt, colOpt, cols, rows: optionValues(d, productId, rowOpt).map(r => ({ value: r, cells: cols.map(c => {
      const v = variantsOf(d, productId).find(x => x.values[rowOpt] === r && x.values[colOpt] === c);
      return v && { text: free(v) + ' / ' + v.on_hand, low: free(v) <= v.reorder_level, out: free(v) <= 0 };
    }) })) };
  }

  function receipt(d, id) {
    const o = orderView(d, order(d, id));
    return {
      title: 'Receipt for order #' + id,
      rows: [['Order', '#' + id], ['Date', dhaka.dateTime(o.created_at)], ['Customer', o.customer.name], ['Phone', o.customer.phone || '—'],
        ['Deliver to', [o.address, o.area].filter(Boolean).join(', ') || 'Not set yet']],
      lines: o.lines.map(l => [l.name, l.qty, taka(l.price), taka(l.total)]),
      totals: [['Items', taka(o.items)], ['Delivery', taka(o.delivery_charge)], ['Advance paid', o.paid ? '−' + taka(o.paid) : taka(0)], ['COD to collect', taka(o.cod)]]
    };
  }

  Object.assign(I2P, { PAYABLE, LABEL, find, cap, label, optionRows, pickVariant, stockGrid, codOf, placeOrder, confirmOrder, setStatus, addPayment, releaseHolds, windowOpen,
    reply, aiSays, customerSays, startChat, messagesOf, chatList, orderView, orderList, stockView, receipt });
})();
