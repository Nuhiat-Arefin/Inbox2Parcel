// The customer's side of the demo: a phone beside the inbox. Pick a customer or start a new website chat, then write.
// Messages go straight into the shared data, so the inbox shows them at once. The staff answer, and so does the AI when it is on.
(function () {
  'use strict';
  const I2P = globalThis.I2P, ui = I2P.ui, { h, clear, change } = ui, { find } = I2P;
  const dock = document.getElementById('phone-dock'), screen = h('div', { class: 'phone-screen' });
  const phone = { open: false, conv: null, built: null, msgs: null, typing: null };

  function pick(d) {
    const input = h('input', { type: 'tel', placeholder: '01XXXXXXXXX', autocomplete: 'off', 'aria-label': 'Phone (optional)' });
    phone.built = null;
    clear(screen).append(
      h('div', { class: 'pk-head' }, h('b', null, 'Who is chatting?'), h('div', { class: 'm small' }, 'Pick a customer to write as, or start a new website chat.')),
      h('div', { class: 'pk-list' }, d.conversation.map(c => {
        const cust = find(d, 'customer', 'customer_id', c.customer_id);
        return h('button', { type: 'button', class: 'cv', onclick: () => { phone.conv = c.conversation_id; draw(); } },
          ui.avatar(cust.customer_id, cust.name, 36),
          h('div', { class: 'tx' }, h('div', { class: 'nm' }, cust.name), h('div', { class: 'pv' }, I2P.cap(find(d, 'channel', 'channel_id', c.channel_id).name) + (cust.phone ? ' · ' + cust.phone : ''))));
      })),
      h('form', { class: 'pk-form', autocomplete: 'off', onsubmit: e => {
        e.preventDefault();
        let id;
        if (change((d2, now) => { id = I2P.startChat(d2, now, input.value); })) { phone.conv = id; draw(); }
      } }, h('b', null, 'New website chat'), h('label', { class: 'field' }, 'Phone (optional)', input), h('button', { type: 'submit', class: 'btn btn-primary' }, 'Start chat')));
  }

  function chat(d) {
    const cust = find(d, 'customer', 'customer_id', find(d, 'conversation', 'conversation_id', phone.conv).customer_id);
    const text = h('input', { type: 'text', maxLength: 1000, placeholder: 'Write a message', 'aria-label': 'Message', autocomplete: 'off' });
    phone.msgs = h('div', { class: 'msgs', 'aria-live': 'polite' });
    phone.typing = h('div', { class: 'ai-typing', 'aria-live': 'polite', hidden: true }, 'AI is typing…');
    phone.built = phone.conv;
    clear(screen).append(
      h('div', { class: 'chh' }, h('button', { type: 'button', class: 'bk', 'aria-label': 'Back to the list of customers', onclick: () => { phone.conv = null; draw(); } }, '←'),
        ui.avatar(cust.customer_id, cust.name, 34), h('div', { class: 'who' }, h('div', { class: 'nm' }, cust.name))),
      phone.msgs, phone.typing,
      h('form', { class: 'comp', onsubmit: e => {
        e.preventDefault();
        if (change((d2, now) => I2P.customerSays(d2, now, phone.conv, text.value))) { text.value = ''; I2P.ai.reply(phone.conv); }
      } }, h('div', { class: 'bar2' }, text, h('button', { type: 'submit', class: 'snd', 'aria-label': 'Send message', title: 'Send' }, '➤'))));
    text.focus();
  }

  function draw() {
    if (!phone.open) return;
    const d = I2P.db.get();
    if (phone.conv !== null && !find(d, 'conversation', 'conversation_id', phone.conv)) phone.conv = null;
    if (phone.conv === null) { if (phone.built !== null || !ui.typing(screen)) pick(d); return; }
    if (phone.built !== phone.conv) chat(d);
    ui.bubbles(phone.msgs, I2P.messagesOf(d, phone.conv), 'customer');
    phone.typing.hidden = !I2P.ai.pending(phone.conv);
  }

  dock.append(
    h('div', { class: 'phone-label' }, h('div', null, h('b', null, 'Customer’s phone'), h('div', { class: 'small' }, 'The customer’s side (demo)')),
      h('button', { type: 'button', class: 'btn btn-sm', 'aria-label': 'Hide the customer phone', onclick: () => toggle(false) }, 'Hide')),
    h('div', { class: 'phone-frame' }, h('div', { class: 'phone-notch', 'aria-hidden': 'true' }), screen));

  function toggle(on) {
    phone.open = on;
    dock.hidden = !on;
    document.body.classList.toggle('phone-open', on);
    document.getElementById('phone-btn').setAttribute('aria-pressed', String(on));
    draw();
  }

  document.getElementById('phone-btn').onclick = () => toggle(!phone.open);
  ui.pages.phone = draw;
})();
