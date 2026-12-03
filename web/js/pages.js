// The Orders tab (with the receipt) and the Stock tab.
(function () {
  'use strict';
  const I2P = globalThis.I2P, { h, clear, change, option, redraw } = I2P.ui, { taka, dhaka } = I2P;
  const $ = id => document.getElementById(id);

  // ---- Orders ----
  const orders = { built: false, status: '', q: '', open: {}, box: null };

  function receipt(id) {
    const rc = I2P.receipt(I2P.db.get(), id), close = h('button', { type: 'button', class: 'btn' }, 'Close');
    const overlay = h('div', { class: 'overlay' },
      h('div', { class: 'receipt', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'receipt-title' },
        h('h2', { id: 'receipt-title' }, 'Inbox2Parcel'), h('div', { class: 'sub' }, rc.title),
        h('div', { class: 'kv' }, rc.rows.map(r => [h('span', null, r[0]), h('span', null, r[1])])),
        h('table', null, h('thead', null, h('tr', null, h('th', null, 'Item'), ['Qty', 'Price', 'Total'].map(t => h('th', { class: 'num' }, t)))),
          h('tbody', null, rc.lines.map(l => h('tr', null, h('td', null, l[0]), l.slice(1).map(x => h('td', { class: 'num' }, x)))))),
        rc.totals.map((t, i) => h('div', { class: 'tot' + (i === rc.totals.length - 1 ? ' g cod' : '') }, h('span', null, t[0]), h('span', { class: 'num' }, t[1]))),
        h('div', { class: 'btns' }, h('button', { type: 'button', class: 'btn btn-primary', onclick: () => globalThis.print() }, 'Print'), close)));
    close.onclick = () => overlay.remove();
    overlay.onclick = e => { if (e.target === overlay) overlay.remove(); };
    document.body.append(overlay);
    close.focus();
  }

  function details(o) {
    const provider = h('select', { 'aria-label': 'Payment provider' }, I2P.PROVIDERS.map(p => option(p, p)));
    const trx = h('input', { type: 'text', placeholder: 'TrxID', 'aria-label': 'TrxID' });
    const amount = h('input', { type: 'number', min: 0, step: 'any', placeholder: 'Amount', 'aria-label': 'Payment amount', class: 'amt-in' });
    const add = h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () =>
      change((d, now) => I2P.addPayment(d, now, o.order_id, { provider: provider.value, trx_id: trx.value, amount: amount.value })) }, 'Add payment');
    return h('tr', { class: 'detail' }, h('td', { colSpan: 7 }, h('div', { class: 'stack' },
      h('div', null, h('strong', null, 'Deliver to: '), o.area ? o.area + ' — ' + o.address : 'Not set yet'),
      h('div', { class: 'small' }, 'Items ' + taka(o.items) + ' + delivery ' + taka(o.delivery_charge) + ' − advance ' + taka(o.paid) + ' = COD ' + taka(o.cod)),
      h('div', { class: 'small' }, o.payments.length ? 'Payments: ' + o.payments.map(p => p.provider + ' ' + p.trx_id + ' ' + taka(p.amount)).join('; ') : 'No payments yet.'),
      I2P.PAYABLE.indexOf(o.status) < 0 ? null : h('div', { class: 'inline-form' }, provider, trx, amount, add))));
  }

  function drawOrders() {
    const rows = I2P.orderList(I2P.db.get(), orders.status, orders.q), body = h('tbody');
    clear(orders.box);
    if (!rows.length) return orders.box.append(h('div', { class: 'empty' }, 'No orders match. Place one from the Inbox tab.'));
    rows.forEach(o => {
      const open = !!orders.open[o.order_id];
      body.append(h('tr', null,
        h('td', null, '#' + o.order_id),
        h('td', null, o.customer.name, h('div', { class: 'm small' }, o.customer.phone || '')),
        h('td', null, o.lines.map(l => h('div', null, l.qty + ' × ' + l.name)), h('div', { class: 'm small' }, 'Items ' + taka(o.items))),
        h('td', null, h('span', { class: 'st st-' + o.status }, I2P.cap(o.status))),
        h('td', { class: 'num' }, taka(o.cod)),
        h('td', null, dhaka.dateTime(o.created_at)),
        h('td', { class: 'act' }, h('div', { class: 'actions' },
          o.next.map(s => h('button', { type: 'button', class: 'btn btn-sm' + (s === 'cancelled' ? ' btn-danger' : s === 'confirmed' ? ' btn-primary' : ''),
            onclick: () => change((d, now) => I2P.setStatus(d, now, o.order_id, s)) }, I2P.LABEL[s])),
          h('button', { type: 'button', class: 'btn btn-sm', onclick: () => receipt(o.order_id) }, 'Receipt'),
          h('button', { type: 'button', class: 'btn btn-sm', 'aria-expanded': String(open), onclick: () => { orders.open[o.order_id] = !open; drawOrders(); } }, open ? 'Hide' : 'Details')))));
      if (open) body.append(details(o));
    });
    orders.box.append(h('table', { class: 'grid' },
      h('thead', null, h('tr', null, ['Order', 'Customer', 'Items', 'Status', 'COD', 'Created', 'Actions'].map(t => h('th', { class: t === 'COD' ? 'num' : '' }, t)))), body));
  }

  I2P.ui.pages.orders = () => {
    if (!orders.built) {
      orders.built = true;
      orders.box = h('div', { class: 'w' });
      $('tab-orders').append(h('div', { class: 'wrap' }, h('div', { class: 'card' },
        h('div', { class: 'toolbar' }, h('h2', null, 'Orders'),
          h('input', { type: 'search', placeholder: 'Search order #, customer, phone, product', 'aria-label': 'Search orders', oninput: e => { orders.q = e.target.value; drawOrders(); } }),
          h('select', { 'aria-label': 'Filter by status', onchange: e => { orders.status = e.target.value; drawOrders(); } },
            option('', 'All statuses'), I2P.STATUSES.map(s => option(s, I2P.cap(s))))),
        orders.box)));
    }
    redraw(orders.box, drawOrders);
  };

  // ---- Stock ----
  const stock = { built: false, product: '' };

  I2P.ui.pages.stock = () => {
    if (!stock.built) {
      stock.built = true;
      stock.filter = h('select', { 'aria-label': 'Filter by product', onchange: e => { stock.product = e.target.value; I2P.ui.pages.stock(); } });
      stock.badge = h('span', { class: 'badge' });
      stock.box = h('div', { class: 'w' });
      $('tab-stock').append(h('div', { class: 'wrap' }, h('div', { class: 'card' }, h('div', { class: 'toolbar' }, h('h2', null, 'Stock'), stock.filter, stock.badge), stock.box)));
    }
    const d = I2P.db.get(), view = I2P.stockView(d, Number(stock.product) || null);
    clear(stock.filter).append(option('', 'All products'), ...d.product.map(p => option(p.product_id, p.name, String(p.product_id) === stock.product)));
    stock.badge.className = 'badge ' + (view.low ? 'badge-warn' : 'badge-ok');
    stock.badge.textContent = view.badge;
    const listing = p => h('table', { class: 'grid' },
      h('thead', null, h('tr', null, [p.options[0], 'Price', 'On hand', 'Reserved', 'Available', 'Reorder at', 'Alert'].map((t, i) => h('th', { class: i > 0 && i < 6 ? 'num' : '' }, t)))),
      h('tbody', null, view.rows.filter(r => r.product_id === p.product_id).map(r => h('tr', { class: r.low ? 'low' : '' },
        h('td', null, r.text), [r.price, r.on_hand, r.reserved].map((x, i) => h('td', { class: 'num' }, i ? x : taka(x))),
        h('td', { class: 'num' }, h('strong', null, r.available)), h('td', { class: 'num' }, r.reorder_level),
        h('td', null, h('span', { class: 'badge badge-' + (r.alert === 'Out' ? 'bad' : r.alert === 'Reorder' ? 'warn' : 'ok') }, r.alert))))));
    const grid = p => {
      const g = I2P.stockGrid(d, p.product_id);
      return h('table', { class: 'grid' }, h('thead', null, h('tr', null, h('th', null, g.rowOpt + ' / ' + g.colOpt), g.cols.map(c => h('th', { class: 'c' }, c)))),
        h('tbody', null, g.rows.map(r => h('tr', null, h('td', null, r.value),
          r.cells.map(c => h('td', { class: 'c' + (!c ? '' : c.out ? ' out' : c.low ? ' low' : '') }, c ? c.text : '–'))))));
    };
    clear(stock.box).append(h('div', { class: 'small m' }, 'Grids show available / on hand. Shaded: at or below reorder level. Red: sold out.'),
      ...d.product.filter(p => !stock.product || String(p.product_id) === stock.product).map(p => h('div', null, h('h3', { style: 'margin:12px 0 4px' }, p.name), p.options.length === 2 ? grid(p) : listing(p))));
  };
})();
