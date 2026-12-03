// The page shell: DOM helpers, tabs, the header buttons, banners, and the redraw on every change.
(function () {
  'use strict';
  const I2P = globalThis.I2P, { dhaka } = I2P;
  const TABS = ['inbox', 'orders', 'stock'];
  const ui = I2P.ui = { pages: {}, staffId: null, tab: 'inbox' };
  const $ = id => document.getElementById(id);
  let timer;

  ui.h = function (tag, attrs, ...kids) {
    const el = document.createElement(tag);
    Object.keys(attrs || {}).forEach(k => {
      const v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
      else if (k === 'class') el.className = v;
      else if (k in el) el[k] = v;
      else el.setAttribute(k, v);
    });
    el.append(...kids.flat(Infinity).filter(k => k !== null && k !== undefined && k !== false));
    return el;
  };
  ui.clear = el => { while (el.firstChild) el.removeChild(el.firstChild); return el; };
  ui.option = (value, text, selected) => ui.h('option', { value: String(value), selected }, text);

  ui.avatar = (id, name, size) => ui.h('span', {
    class: 'av', 'aria-hidden': 'true',
    style: 'width:' + size + 'px;height:' + size + 'px;font-size:' + Math.round(size * 0.38) + 'px;background:hsl(' + (id * 67 % 360) + ',55%,40%)'
  }, name.split(' ').map(w => w.charAt(0)).join('').slice(0, 2).toUpperCase());

  // Chat bubbles for one thread, seen from one side: `mine` is 'customer' (the phone) or 'staff' (the inbox, where the
  // AI's replies are the shop's side too). That side's messages are drawn on the right. Redrawn only when they change.
  ui.bubbles = (box, msgs, mine) => {
    const sig = msgs.map(m => m.message_id).join();
    if (box.dataset.sig === sig) return;
    box.dataset.sig = sig;
    ui.clear(box);
    if (!msgs.length) box.append(ui.h('div', { class: 'sys' }, 'No messages yet.'));
    let prev = 0;
    msgs.forEach(m => {
      const t = Date.parse(m.sent_at);
      if (t - prev > 30 * 60000 || dhaka.day(t) !== dhaka.day(prev)) box.append(ui.h('div', { class: 'ts' }, dhaka.dateTime(t)));
      box.append(ui.h('div', { class: 'mr' + ((m.sender === 'customer') === (mine === 'customer') ? ' r' : ''), title: dhaka.clock(t) },
        ui.h('div', { class: 'bub' }, m.sender === 'ai' ? ui.h('span', { class: 'ailab' }, 'AI') : null, m.text)));
      prev = t;
    });
    box.scrollTop = box.scrollHeight;
  };

  ui.say = (text, bad) => {
    const box = $('msg');
    box.textContent = text;
    box.className = (bad ? 'error' : 'notice') + ' top-error';
    box.hidden = !text;
    clearTimeout(timer);
    if (text && !bad) timer = setTimeout(() => { box.hidden = true; }, 6000);
  };
  // Run fn; show its error instead of throwing. True when it worked.
  ui.act = fn => {
    ui.say('');
    try { fn(); return true; } catch (e) { ui.say(e.message, true); return false; }
  };
  ui.change = fn => ui.act(() => I2P.db.change(fn));
  ui.typing = panel => panel.contains(document.activeElement) && /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName);
  // Draw now, unless someone is typing in the panel: then draw when they leave it.
  ui.redraw = (panel, fn) => {
    if (!ui.typing(panel)) return fn();
    panel.onfocusout = e => {
      if (e.relatedTarget && panel.contains(e.relatedTarget)) return;
      panel.onfocusout = null;
      setTimeout(() => ui.redraw(panel, fn), 0);
    };
  };

  function render() {
    const box = $('warn');
    box.hidden = !I2P.db.warning;
    box.textContent = I2P.db.warning || '';
    ui.pages[ui.tab]();
    ui.pages.phone();
  }

  ui.render = render;

  function showTab(name) {
    ui.tab = name;
    TABS.forEach(n => {
      $('tabbtn-' + n).setAttribute('aria-selected', String(n === name));
      $('tab-' + n).hidden = n !== name;
    });
    ui.say('');
    render();
  }

  function fillStaff() {
    const sel = $('staff-select');
    ui.clear(sel);
    const staff = I2P.db.get().staff;
    if (!staff.some(s => s.staff_id === ui.staffId)) ui.staffId = (staff.find(s => s.role === 'moderator') || staff[0]).staff_id;
    staff.forEach(s => sel.append(ui.option(s.staff_id, s.name + ' (' + s.role.replace('_', ' ') + ')', s.staff_id === ui.staffId)));
  }

  function start() {
    let storage = null;
    try { storage = globalThis.localStorage; } catch (e) { storage = null; }
    const db = I2P.db = I2P.makeDb(storage);
    db.listeners.push(render);
    fillStaff();
    TABS.forEach(n => { $('tabbtn-' + n).onclick = () => showTab(n); });
    $('staff-select').onchange = e => { ui.staffId = Number(e.target.value); };
    $('export-btn').onclick = () => ui.act(() => {
      const name = 'inbox2parcel-' + dhaka.day(new Date()) + '.json', url = URL.createObjectURL(new Blob([db.exportText()], { type: 'application/json' }));
      const a = ui.h('a', { href: url, download: name });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      ui.say('Saved everything to ' + name + '.');
    });
    $('import-btn').onclick = () => { $('import-file').value = ''; $('import-file').click(); };
    $('import-file').onchange = e => {
      const file = e.target.files[0], reader = new FileReader();
      if (!file) return;
      reader.onerror = () => ui.say('The file could not be read, so nothing was changed.', true);
      reader.onload = () => { if (ui.act(() => db.importText(String(reader.result)))) { fillStaff(); ui.say('Imported ' + file.name + '.'); } };
      reader.readAsText(file);
    };
    $('reset-btn').onclick = () => {
      if (confirm('Reset all demo data back to the starting seed? Orders and messages you added will be lost.')) { db.reset(); fillStaff(); }
    };
    // another window saved something; expired drafts give their stock back even when nobody clicks
    globalThis.addEventListener('storage', e => { if (e.key === I2P.KEY && db.sync()) render(); });
    setInterval(() => {
      try { db.change(() => {}); } catch (e) { ui.say(e.message, true); }
      render();
    }, 30000);
    showTab('inbox');
  }

  document.addEventListener('DOMContentLoaded', start);
})();
