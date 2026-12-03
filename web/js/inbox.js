// The Inbox tab: chats, the thread with its reply box, and the customer's drafts and order builder.
(function () {
  'use strict';
  const I2P = globalThis.I2P, ui = I2P.ui, { h, clear, change, option, redraw } = ui, { taka, dhaka, find } = I2P;
  const state = { sel: null, q: '', carts: {}, edits: {} };
  let built = false, list, head, strip, msgs, text, send, side;

  const blankCart = () => ({ product: '', pick: {}, qty: '1', lines: [], loc: '', addr: '', provider: 'bkash', trx: '', amount: '' });
  const locCharge = (d, id) => { const l = find(d, 'location', 'location_id', Number(id)); return l ? find(d, 'delivery_zone', 'zone_id', l.zone_id).charge : 0; };
  const locSelect = (d, selected, label) => h('select', { 'aria-label': label }, option('', 'Choose area'),
    d.delivery_zone.map(z => h('optgroup', { label: z.name },
      d.location.filter(l => l.zone_id === z.zone_id).map(l => option(l.location_id, l.thana + ', ' + l.district + ' — ' + taka(z.charge), String(l.location_id) === String(selected))))));
  const row = (a, b, cls) => h('div', { class: 'tot' + (cls || '') }, h('span', null, a), h('span', { class: 'num' }, b));

  function build() {
    built = true;
    list = h('div', { class: 'list' });
    head = h('div', { class: 'chh' });
    strip = h('div', { class: 'strip' });
    msgs = h('div', { class: 'msgs', 'aria-live': 'polite' });
    text = h('input', { type: 'text', maxLength: 2000, placeholder: 'Write a reply', 'aria-label': 'Reply text', onkeydown: e => { if (e.key === 'Enter' && !send.disabled) reply(); } });
    send = h('button', { type: 'button', class: 'snd', 'aria-label': 'Send reply', title: 'Send', onclick: reply });
    send.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3 20l18-8L3 4v6l12 2-12 2z"/></svg>';
    side = h('div', { class: 'side' });
    document.getElementById('tab-inbox').append(h('div', { class: 'app' },
      h('section', { class: 'pane', 'aria-label': 'Chats' }, h('div', { class: 'lh' }, 'Chats'),
        h('div', { class: 'srch' }, h('input', { type: 'search', placeholder: 'Search name, phone or message', 'aria-label': 'Search chats', oninput: e => { state.q = e.target.value; drawList(); } })), list),
      h('section', { class: 'pane', 'aria-label': 'Conversation' }, head, strip, msgs, h('div', { class: 'comp' }, h('div', { class: 'bar2' }, text, send))),
      h('section', { class: 'pane', 'aria-label': 'Customer and order' }, h('h3', { class: 'ph' }, 'Customer and order'), side)));
  }

  function reply() { if (change((d, now) => I2P.reply(d, now, state.sel, text.value))) text.value = ''; }

  function drawList() {
    const rows = I2P.chatList(I2P.db.get(), state.q);
    clear(list);
    if (!rows.length) list.append(h('div', { class: 'empty' }, state.q ? 'No chats match.' : 'No conversations yet. Open Customer phone to start one.'));
    rows.forEach(c => list.append(h('button', { type: 'button', class: 'cv' + (c.id === state.sel ? ' on' : '') + (c.waiting ? ' un' : ''),
      'aria-current': String(c.id === state.sel), onclick: () => { state.sel = c.id; draw(); } },
    ui.avatar(c.customer.customer_id, c.customer.name, 48),
    h('div', { class: 'tx' }, h('div', { class: 'nm' }, c.customer.name),
      h('div', { class: 'pv' }, c.last ? (c.last.sender === 'staff' ? 'You: ' : c.last.sender === 'ai' ? 'AI: ' : '') + c.last.text + ' · ' + dhaka.dateTime(c.last.sent_at) : 'New chat'),
      h('div', { class: 'bd' }, c.badges.map(b => h('span', { class: 'ch' + (b === 'Blocked' ? ' bad' : b === 'Draft' ? ' warn' : '') }, b)))),
    c.waiting ? h('span', { class: 'ud', title: 'Waiting for a reply' }) : null)));
  }

  function drawThread(d, conv, cust) {
    const open = I2P.windowOpen(conv, I2P.db.now()), last = conv.last_customer_msg_at;
    clear(head).append(ui.avatar(cust.customer_id, cust.name, 40), h('div', { class: 'who' }, h('div', { class: 'nm' }, cust.name),
      h('div', { class: 'm' }, (cust.phone || 'No phone yet') + ' · ' + I2P.cap(find(d, 'channel', 'channel_id', conv.channel_id).name))));
    clear(strip).append(h('span', { class: open ? 'win-open' : 'win-closed' },
      open ? '24 h reply window open until ' + dhaka.dateTime(Date.parse(last) + 24 * 3600000) : '24 h window closed: wait for the customer to write again'));
    if (I2P.ai.failed(conv.conversation_id)) strip.append(h('span', { class: 'ai-note' }, 'AI couldn\'t reply; please answer'));
    text.disabled = send.disabled = !open;
    text.placeholder = open ? 'Write a reply' : '24-hour window closed';
    ui.bubbles(msgs, I2P.messagesOf(d, conv.conversation_id), 'staff');
  }

  // ---- the right panel: customer, drafts, new order ----
  function draftCard(d, o) {
    const key = o.order_id + o.created_at, edit = state.edits[key] = state.edits[key] || { loc: o.location_id || '', addr: o.address || '' };
    const loc = locSelect(d, edit.loc, 'Area for draft #' + o.order_id), expired = Date.parse(o.hold_until) < I2P.db.now().getTime();
    const addr = h('input', { type: 'text', value: edit.addr, placeholder: 'House, road, area', 'aria-label': 'Address for draft #' + o.order_id });
    loc.onchange = () => { edit.loc = loc.value; };
    addr.oninput = () => { edit.addr = addr.value; };
    return h('div', { class: 'box' },
      h('div', { class: 'row' }, h('b', null, 'Draft #' + o.order_id), h('span', { class: 'st st-draft' }, 'draft')),
      h('div', { class: 'small ' + (expired ? 't-bad' : 'm') }, (expired ? 'Hold expired at ' : 'Stock held until ') + dhaka.clock(o.hold_until)),
      h('div', { style: 'margin:6px 0' }, o.lines.map(l => h('div', { class: 'slot' }, h('span', null, l.qty + ' × ' + l.name), h('span', { class: 'num' }, taka(l.total))))),
      row('Items', taka(o.items)),
      h('div', { class: 'stack', style: 'margin-top:8px' }, h('label', { class: 'field' }, 'Area', loc), h('label', { class: 'field' }, 'Address', addr),
        h('div', { class: 'row' },
          h('button', { type: 'button', class: 'btn btn-primary', onclick: () => change((d2, now) =>
            I2P.confirmOrder(d2, now, o.order_id, { location_id: Number(loc.value), address: addr.value, staff_id: ui.staffId })) }, 'Confirm'),
          h('button', { type: 'button', class: 'btn btn-danger', onclick: () => change((d2, now) => I2P.setStatus(d2, now, o.order_id, 'cancelled')) }, 'Cancel'))));
  }

  function builder(d, conv) {
    const b = state.carts[conv.conversation_id] = state.carts[conv.conversation_id] || blankCart(), redo = () => drawSide();
    b.lines = b.lines.filter(l => find(d, 'variant', 'variant_id', l.variant_id));
    const prod = h('select', { 'aria-label': 'Product', onchange: e => { b.product = e.target.value; b.pick = {}; redo(); } },
      option('', 'Choose product'), d.product.map(p => option(p.product_id, p.name, String(p.product_id) === b.product)));
    const pid = Number(b.product), chosen = b.product ? I2P.pickVariant(d, pid, b.pick) : null;
    const choices = b.product ? I2P.optionRows(d, pid, b.pick).map(r => h('div', { class: 'opt' }, h('span', { class: 'small m' }, r.name),
      h('div', { class: 'row' }, r.values.map(x => h('button', { type: 'button', class: 'btn btn-sm' + (b.pick[r.name] === x.value ? ' btn-primary' : ''), disabled: !x.enabled,
        'aria-pressed': String(b.pick[r.name] === x.value), onclick: () => { if (b.pick[r.name] === x.value) delete b.pick[r.name]; else b.pick[r.name] = x.value; redo(); } }, x.value))))) : [];
    const info = h('div', { class: 'small m' }, chosen ? taka(chosen.price) + ' · ' + (chosen.on_hand - chosen.reserved) + ' left' : b.product ? 'Choose an in-stock combination' : '');
    const qty = h('input', { type: 'number', min: 1, step: 1, value: b.qty, class: 'q-in', 'aria-label': 'Quantity', oninput: e => { b.qty = e.target.value; } });
    const loc = locSelect(d, b.loc, 'Delivery area'), addr = h('textarea', { rows: 2, placeholder: 'House, road, area', 'aria-label': 'Delivery address', value: b.addr });
    const provider = h('select', { 'aria-label': 'Advance provider', onchange: e => { b.provider = e.target.value; } }, I2P.PROVIDERS.map(p => option(p, p, p === b.provider)));
    const trx = h('input', { type: 'text', placeholder: 'TrxID', value: b.trx, 'aria-label': 'Advance TrxID', oninput: e => { b.trx = e.target.value; } });
    const amount = h('input', { type: 'number', min: 0, step: 'any', placeholder: 'Amount', value: b.amount, 'aria-label': 'Advance amount', class: 'amt-in' });
    const totals = h('div');
    function drawTotals() {
      const items = b.lines.reduce((s, l) => s + find(d, 'variant', 'variant_id', l.variant_id).price * l.qty, 0), advance = Number(b.amount) > 0 ? Number(b.amount) : 0;
      const delivery = b.loc ? locCharge(d, b.loc) : 0;
      clear(totals).append(row('Items', taka(items)), row('Delivery', b.loc ? taka(delivery) : 'choose area'),
        row('Advance paid', advance ? '−' + taka(advance) : taka(0)), row('COD to collect', taka(I2P.codOf(items, delivery, advance)), ' g'));
    }
    loc.onchange = () => { b.loc = loc.value; drawTotals(); };
    addr.oninput = () => { b.addr = addr.value; };
    amount.oninput = () => { b.amount = amount.value; drawTotals(); };
    function submit(draft) {
      let id;
      const advance = b.trx.trim() || b.amount !== '' ? { provider: b.provider, trx_id: b.trx, amount: b.amount } : null;
      if (!change((d2, now) => {
        id = I2P.placeOrder(d2, now, { customer_id: conv.customer_id, channel_id: conv.channel_id, staff_id: ui.staffId,
          lines: b.lines, location_id: b.loc ? Number(b.loc) : null, address: b.addr, advance, draft });
      })) return;
      const o = I2P.orderView(I2P.db.get(), find(I2P.db.get(), 'customer_order', 'order_id', id));
      state.carts[conv.conversation_id] = blankCart();
      redo();
      ui.say(draft ? 'Draft #' + id + ' saved (stock held for 30 minutes).' : 'Order #' + id + ' placed. COD ' + taka(o.cod) + '.');
    }
    const cart = b.lines.length ? b.lines.map((l, i) => {
      const v = find(d, 'variant', 'variant_id', l.variant_id);
      return h('div', { class: 'slot' }, h('span', null, l.qty + ' × ' + I2P.label(d, v)), h('span', { class: 'row' }, h('span', { class: 'num' }, taka(v.price * l.qty)),
        h('button', { type: 'button', class: 'btn btn-sm', 'aria-label': 'Remove line ' + (i + 1), onclick: () => { b.lines.splice(i, 1); redo(); } }, 'Remove')));
    }) : h('div', { class: 'm small' }, 'No items yet.');
    const add = () => {
      const n = Number(b.qty);
      if (!chosen) return ui.say('Choose a product and an in-stock combination first.', true);
      if (!(Number.isInteger(n) && n > 0)) return ui.say('Quantity must be a whole number, 1 or more.', true);
      const line = b.lines.find(l => l.variant_id === chosen.variant_id);
      if (line) line.qty += n; else b.lines.push({ variant_id: chosen.variant_id, qty: n });
      ui.say('');
      redo();
    };
    drawTotals();
    return h('div', { class: 'box' }, h('b', null, 'New order'), h('div', { class: 'stack' }, prod, choices, info,
      h('div', { class: 'row' }, h('label', { class: 'row small' }, 'Qty', qty), h('button', { type: 'button', class: 'btn', onclick: add }, 'Add line')), cart,
      h('label', { class: 'field' }, 'Area', loc), h('label', { class: 'field' }, 'Address', addr),
      h('div', { class: 'field' }, 'Advance payment (optional)', h('div', { class: 'row adv-row' }, provider, trx, amount)), totals,
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn', onclick: () => submit(true) }, 'Save draft'),
        h('button', { type: 'button', class: 'btn btn-primary', onclick: () => submit(false) }, 'Place order'))));
  }

  function drawSide() {
    const d = I2P.db.get(), conv = find(d, 'conversation', 'conversation_id', state.sel), cust = find(d, 'customer', 'customer_id', conv.customer_id);
    const drafts = d.customer_order.filter(o => o.customer_id === cust.customer_id && o.status === 'draft').map(o => I2P.orderView(d, o)).sort((a, b) => b.order_id - a.order_id);
    clear(side).append(
      h('div', { class: 'box' }, h('b', null, cust.name, ' ', cust.blacklisted ? h('span', { class: 'badge badge-bad' }, 'Blacklisted') : null), h('div', { class: 'm' }, cust.phone || 'No phone number on file')),
      ...drafts.map(o => draftCard(d, o)), builder(d, conv));
  }

  function draw() {
    const d = I2P.db.get();
    if (!find(d, 'conversation', 'conversation_id', state.sel)) { const first = I2P.chatList(d, '')[0]; state.sel = first ? first.id : null; }
    if (!built) build();
    drawList();
    const conv = find(d, 'conversation', 'conversation_id', state.sel);
    document.querySelector('#tab-inbox .app').classList.toggle('closed', !conv);
    if (!conv) { clear(head); clear(strip); clear(side); return ui.bubbles(msgs, [], ''); }
    drawThread(d, conv, find(d, 'customer', 'customer_id', conv.customer_id));
    redraw(side, drawSide);
  }

  ui.pages.inbox = draw;
})();
