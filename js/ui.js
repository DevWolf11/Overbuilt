'use strict';
// Dialogs, toasts, icons and the menus' wrapped controls, shared by every screen.
//
// UI.modal({ kicker, title, body, actions, onClose, size, rail, note, tools }): one frame for every dialog (the UI
// redesign): a header (kicker, title, a close ✕) over a hazard band, the body, and a footer of actions (the primary
// yellow, danger hot). size 'sheet' is the big one (Settings, How to fly, the Δv map: 1060 × 780 on a desktop, the whole
// screen on a phone); rail: [{ id, label, icon, c }] links down the left (chips along the top on a phone) that scroll the
// body to its section id and follow it as it scrolls (UI.spy); tools: buttons at the rail's foot; note: a line at the
// footer's start. A string body is HTML: never put peer text into one.
const UI = {
  modal({ title, kicker, body, actions, onClose, size, rail, note, tools, cls }) {
    const wrap = $('#modal'), card = $('#modal-card');
    if (UI._spyOff) { UI._spyOff(); UI._spyOff = null; }
    card.innerHTML = '';
    card.className = 'modal-card' + (size === 'sheet' ? ' sheet' : '') + (rail ? ' has-rail' : '') + (cls ? ' ' + cls : '');
    const head = el('header', { class: 'm-head' }), words = el('div', { class: 'm-words' });
    if (kicker) words.append(el('div', { class: 'modal-kicker', text: kicker }));
    if (title) words.append(el('h2', { class: 'modal-title', text: title }));
    const x = el('button', { class: 'm-close', type: 'button', 'aria-label': 'Close', title: 'Close' });
    x.append(icon('x'));
    x.addEventListener('click', () => { if (!UI.locked || !UI.locked()) UI.closeModal(); });
    x.hidden = !!(UI.locked && UI.locked());
    head.append(words, x);
    card.append(head);
    let b = null;
    if (body) {
      b = el('div', { class: 'modal-body' });
      if (typeof body === 'string') b.innerHTML = body; else b.append(body);
    }
    if (rail) {
      const nav = el('nav', { class: 'm-rail', 'aria-label': 'Sections' });
      for (const r of rail) {
        const a = el('a', { href: '#' + r.id, 'data-sec': r.id, style: `--c:${r.c || 'var(--yellow)'}` }, el('span', { class: 'ic' }, icon(r.icon || 'star')), el('span', { text: r.label }));
        nav.append(a);
      }
      if (tools && tools.length) nav.append(el('span', { class: 'spacer' }), el('div', { class: 'm-tools' }, ...tools));
      card.append(nav);
    }
    if (b) card.append(b);
    const row = el('div', { class: 'modal-actions' });
    if (note) row.append(el('span', { class: 'm-note', text: note }));
    for (const a of actions || []) {
      row.append(el('button', {
        class: 'btn' + (a.primary ? ' primary' : '') + (a.danger ? ' danger' : '') + (a.cls ? ' ' + a.cls : ''),
        text: a.label, ...(a.aria ? { 'aria-label': a.aria, title: a.aria } : {}),
        onclick: () => { if (a.keepOpen) { a.onClick && a.onClick(); return; } UI.closeModal(); a.onClick && a.onClick(); },
      }));
      if (a.icon) row.lastChild.prepend(icon(a.icon));
    }
    card.append(row);
    if (rail && b) UI._spyOff = UI.spy(b, card.querySelector('.m-rail'), rail.key || null);
    UI._opener = wrap.hidden ? document.activeElement : UI._opener;
    wrap.classList.toggle('has-sheet', size === 'sheet');
    wrap.hidden = false;
    UI._onClose = onClose;
    const first = row.querySelector('.primary') || row.querySelector('button');
    if (first && !isTouch) first.focus({ preventScroll: true });
  },
  closeModal() {
    $('#modal').hidden = true;
    if (UI._spyOff) { UI._spyOff(); UI._spyOff = null; }
    const f = UI._onClose; UI._onClose = null;
    const o = UI._opener; UI._opener = null;
    if (f) f();
    if ($('#modal').hidden && o && o.isConnected && o.focus && !isTouch) { try { o.focus({ preventScroll: true }); } catch (e) { /* (gone) */ } } // (focus back to what opened it)
  },
  get modalOpen() { return !$('#modal').hidden; },

  // The rail follows the pane: a link's tap scrolls its section to the top (at once in calm mode), and as the pane
  // scrolls the link of the section at its top is aria-current. key: where the last one seen is kept (store), and
  // brought back on the next open. Returns the function that stops it.
  spy(pane, rail, key) {
    if (!pane || !rail) return () => {};
    const links = [...rail.querySelectorAll('a[data-sec]')], secs = links.map((a) => pane.querySelector('#' + a.dataset.sec)).filter(Boolean);
    const mark = (id) => { for (const a of links) { const on = a.dataset.sec === id; if ((a.getAttribute('aria-current') === 'true') !== on) a.setAttribute('aria-current', String(on)); if (on && rail.scrollWidth > rail.clientWidth + 4) { const l = a.offsetLeft - 16; if (l < rail.scrollLeft || a.offsetLeft + a.offsetWidth > rail.scrollLeft + rail.clientWidth) rail.scrollLeft = l; } } if (key && id) store.set(key, id); };
    const go = (id, smooth) => { const s = pane.querySelector('#' + id); if (!s) return; const top = s === secs[0] ? 0 : s.getBoundingClientRect().top - pane.getBoundingClientRect().top + pane.scrollTop - 2; pane.scrollTo({ top, behavior: smooth && !document.body.classList.contains('calm') ? 'smooth' : 'auto' }); mark(id); };
    for (const a of links) a.addEventListener('click', (e) => { e.preventDefault(); UI._spyHold = performance.now() + 700; go(a.dataset.sec, true); });
    // which section is at the top: the last whose heading has passed the pane's top (no observer needed: the pane
    // scrolls only when someone scrolls it, so this runs only then)
    const at = () => { if (performance.now() < (UI._spyHold || 0)) return; const top = pane.getBoundingClientRect().top + 24; let cur = secs[0]; for (const s of secs) if (s.getBoundingClientRect().top <= top) cur = s; if (pane.scrollTop + pane.clientHeight >= pane.scrollHeight - 2 && secs.length) cur = secs.filter((s) => s.getBoundingClientRect().top < pane.getBoundingClientRect().bottom - 40).pop() || cur; if (cur) mark(cur.id); };
    pane.addEventListener('scroll', at, { passive: true });
    const want = key ? store.get(key, null) : null, start = UI._spyTo || (want && secs.some((s) => s.id === want) ? want : secs[0] && secs[0].id);
    UI._spyTo = null;
    if (start) requestAnimationFrame(() => { if (pane.isConnected) go(start, false); });
    return () => pane.removeEventListener('scroll', at);
  },

  // ---- the menus' controls: each wraps a real <select>, checkbox or range input and keeps it the source of truth (its
  // id, value, options and change events are what the game and the tests read and set)
  // seg(select): the choices as a row of buttons ([role=radio]; a click sets the select and fires its change); a change
  // to the select from anywhere marks the row again. Each button's word is the option's data-short, else its text up to
  // a colon; hint is a line that always says the chosen option in full.
  seg(sel, o = {}) {
    sel.classList.add('vh');
    sel.tabIndex = -1;
    const g = el('div', { class: 'seg' + (o.cls ? ' ' + o.cls : ''), role: 'radiogroup' }), hint = el('span', { class: 'set-hint' });
    if (sel.id) g.setAttribute('aria-label', o.label || sel.id);
    const bs = [...sel.options].map((opt) => {
      const b = el('button', { type: 'button', role: 'radio', 'data-v': opt.value });
      const w = opt.dataset.short || opt.text.split(':')[0];
      if (opt.dataset.sub) b.append(el('b', { text: w }), el('small', { text: opt.dataset.sub })); else b.textContent = w;
      b.addEventListener('click', () => { if (sel.disabled) return; if (sel.value !== opt.value) { sel.value = opt.value; sel.dispatchEvent(new Event('change', { bubbles: true })); } mark(); b.focus(); });
      b.addEventListener('keydown', (e) => {
        const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
        if (!d) return;
        e.preventDefault(); const i = (bs.indexOf(b) + d + bs.length) % bs.length; bs[i].click();
      });
      g.append(b);
      return b;
    });
    const mark = () => {
      for (const b of bs) { const on = b.dataset.v === sel.value; b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; b.disabled = sel.disabled; }
      const opt = sel.options[sel.selectedIndex];
      hint.textContent = opt ? opt.text : '';
    };
    sel.addEventListener('change', mark);
    sel.after(g);
    mark();
    return { el: g, hint, mark };
  },
  // toggle(checkbox): a switch button after it, mirroring it both ways
  toggle(cb, label) {
    cb.classList.add('vh');
    cb.tabIndex = -1;
    const t = el('button', { type: 'button', class: 'toggle', role: 'switch' });
    if (label) t.setAttribute('aria-label', label);
    const mark = () => { t.setAttribute('aria-checked', String(!!cb.checked)); t.disabled = cb.disabled; };
    t.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); if (cb.disabled) return; cb.checked = !cb.checked; cb.dispatchEvent(new Event('change', { bubbles: true })); mark(); });
    cb.addEventListener('change', mark);
    cb.after(t);
    mark();
    return t;
  },
  // range(input, fmt): the slider's frame (its fill to the value, --p) and a readout
  range(r, fmt = (v) => v) {
    const box = el('span', { class: 'slider' }), out = el('output', { class: 'set-val' });
    r.replaceWith(box);
    box.append(r, out);
    const mark = () => { const lo = +r.min || 0, hi = +r.max || 100; r.style.setProperty('--p', `${((+r.value - lo) / (hi - lo || 1)) * 100}%`); out.textContent = fmt(+r.value); };
    r.addEventListener('input', mark);
    r.addEventListener('change', mark);
    mark();
    return { el: box, out, mark };
  },

  toast(text, kind) {
    const host = $('#toasts');
    // collapse duplicates
    for (const t of host.children) if (t.dataset.text === text) { t.remove(); }
    const t = el('div', { class: 'toast' + (kind ? ' ' + kind : '') });
    t.append(el('b', { class: 'ti', 'aria-hidden': 'true' }, icon(kind === 'warn' ? 'bolt' : kind === 'good' || kind === 'achievement' ? 'star' : 'sparkle')), el('span', { text }));
    t.dataset.text = text;
    host.append(t);
    while (host.children.length > 4) host.firstChild.remove();
    setTimeout(() => t.classList.add('out'), kind === 'achievement' ? 3800 : 2600);
    setTimeout(() => t.remove(), kind === 'achievement' ? 4300 : 3100);
  },
};

// Inline SVG icons (stroke-based, currentColor)
const ICONS = {
  rotL: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5H4v4"/><path d="M4.6 8.6A8 8 0 1 1 4 13"/></svg>',
  rotR: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 5h4v4"/><path d="M19.4 8.6A8 8 0 1 0 20 13"/></svg>',
  menu: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
  map: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><ellipse cx="12" cy="12" rx="10" ry="5.5"/></svg>',
  rocket: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2c3 3 4 7 4 11l-4 3-4-3c0-4 1-8 4-11z"/><path d="M8 13l-3 4h4M16 13l3 4h-4M10 19l2 3 2-3"/></svg>',
  ff: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6l7 6-7 6zM13 6l7 6-7 6z"/></svg>',
  rw: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6l-7 6 7 6zM11 6l-7 6 7 6z"/></svg>',
  sound: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M17 8a5 5 0 0 1 0 8"/></svg>',
  mute: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M17 9l5 6M22 9l-5 6"/></svg>',
  trash: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>',
  home: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/></svg>',
  undo: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/></svg>',
  redo: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 14l5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/></svg>',
  save: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h11l3 3v13H5z"/><path d="M8 4v5h7V4M8 20v-6h8v6"/></svg>',
  check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>',
  dup: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="11" height="11" rx="1.5"/><rect x="10" y="10" width="11" height="11" rx="1.5"/><path d="M15.5 13.5v5M13 16h5"/></svg>',
  paste: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4h6v3H9z"/><path d="M9 5H6v16h12V5h-3"/><path d="M9 12h6M9 16h4"/></svg>',
  select: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="1" stroke-dasharray="3 2.5"/><path d="M10 9l7 3.5-3 1 2 3.5-1.5.8-2-3.5-2.5 2z"/></svg>',
  copy: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/></svg>',
  sasHold: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="1.5"/></svg>',
  sasPro: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="5"/><path d="M12 7V2M7 12H2M17 12h5"/></svg>',
  sasRetro: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="6"/><path d="M8 8l8 8M16 8l-8 8M12 18v4"/></svg>',
  sasUp: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20V5M6 11l6-6 6 6"/></svg>',
  sasDown: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v15M6 13l6 6 6-6"/></svg>',
  sasLevel: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 13h20"/><path d="M7 13a5 5 0 0 1 10 0"/><path d="M12 8V5"/></svg>',
  sasHeading: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M12 6l2.5 6H9.5z"/><path d="M12 12v6"/></svg>',
  sasAim: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="5.5"/><path d="M12 2.5v4M12 17.5v4M2.5 12h4M17.5 12h4"/></svg>',
  sasOff: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v8"/><path d="M6.3 6.3a8 8 0 1 0 11.4 0"/></svg>',
  sasTarget: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l9 9-9 9-9-9z"/><circle cx="12" cy="12" r="1.5"/></svg>',
  // (the big update's drone mode pad: Acro (a loop), Land (a pad with an arrow down), the view (an eye))
  sasAcro: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 18h7"/><path d="M10 18c5 0 8-3 8-7a5 5 0 0 0-10 0c0 4 3 7 8 7h5"/></svg>',
  lockOn: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4"/><circle cx="12" cy="12" r="3"/></svg>',
  landPad: '<svg viewBox="0 0 24 24" aria-hidden="true"><ellipse cx="12" cy="18" rx="8" ry="3"/><path d="M12 3v10M8 9l4 4 4-4"/></svg>',
  eye: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  plane: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 14h15l4-4h1l-1 6H4z"/><path d="M8 14l3-5h2l-1 5M10 14l2 4h2l-1-4"/></svg>',
  car: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 16v-4l2-4h8l4 4h4v4"/><circle cx="7" cy="16" r="2"/><circle cx="17" cy="16" r="2"/></svg>',
  tank: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="15" width="17" height="5" rx="2.5"/><path d="M4.5 15l1.5-3h11l1.5 3"/><path d="M8 12V9.5L9.5 8h4.5l1.5 1.5V12"/><path d="M15.5 10h6.5"/></svg>',
  heli: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16M12 5v3"/><path d="M8 8h6l3 4-3 3H9a3.5 3.5 0 0 1-1-7zM3 11h5M2 9v4M9 19h7M11 15v4M14 15v4"/></svg>',
  drone: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8.2 8.2l2.3 2.3M15.8 8.2l-2.3 2.3M8.2 15.8l2.3-2.3M15.8 15.8l-2.3-2.3"/><rect x="10" y="10" width="4" height="4" rx="1"/><circle cx="6" cy="6" r="3"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="18" r="3"/></svg>',
  // (the ships update: a hull with its bridge and mast, on a wave)
  ship: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 13.5h19l-3 4.5H5.5z"/><path d="M8 13.5V10h6l1.5 3.5M11 10V5.5M9.5 7h3"/><path d="M2 21c2 0 2-1.2 4-1.2s2 1.2 4 1.2 2-1.2 4-1.2 2 1.2 4 1.2 2-1.2 4-1.2"/></svg>',
  sym: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v18" stroke-dasharray="2 2.5"/><path d="M9 7L3 17h6zM15 7l6 10h-6z"/></svg>',
  center: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg>',
  snapc: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="7" width="18" height="10" rx="1"/><circle cx="12" cy="12" r="1.8"/><path d="M5.5 12h3.5M15 12h3.5M7.5 10l1.8 2-1.8 2M16.5 10l-1.8 2 1.8 2"/></svg>', // (the builder's Centre: parts to the middle of what they go on)
  grid: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16v16H4zM9.3 4v16M14.7 4v16M4 9.3h16M4 14.7h16"/></svg>',
  xray: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="6" width="19" height="12" rx="2" stroke-dasharray="3 2.2"/><circle cx="9" cy="11" r="2.2"/><path d="M6 15.5a3 3 0 0 1 6 0M15 9h3v6h-3z"/></svg>',
  plates: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/><path d="M8 10h8M8 14h8"/></svg>',
};
function icon(name) { const s = el('span', { class: 'icon' }); s.innerHTML = ICONS[name]; return s; }

// The menus' line set (the UI redesign: 24 px, drawn at 2.6 in the menus by css), under new names and redrawing a few
// old ones; the HUD keeps its own weight. Every data-icon keeps its name (the menus' Home is 'house').
for (const [k, p] of Object.entries({
  wrench: '<path d="M12.7 6.3a4 4 0 0 0 5 5L20 14l-8 8-2.5-2.5 6-6-2.6-2.6-6 6L4.4 14.4l6-6-.8-.8a4 4 0 0 1-5-5l2.6 2.6 2-2-2.6-2.6a4 4 0 0 1 5 5z"/>',
  hammer: '<path d="M14 4h5l2 3-2 2-2-1-9.5 9.5a2.1 2.1 0 0 1-3-3L14 5z"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.2 3 14.8 0 18M12 3c-3 3.2-3 14.8 0 18"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18.5 14.8c1.8.8 2.8 2.6 3 5.2"/>',
  play: '<path d="M7 4.5v15l12-7.5z"/>',
  fold: '<path d="m3 6 6-2 6 2 6-2v14l-6 2-6-2-6 2z"/><path d="M9 4v14M15 6v14"/>',
  news: '<rect x="4.5" y="3" width="15" height="18" rx="1"/><path d="M8 7.5h8M8 11.5h8M8 15.5h5"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6"/><circle cx="12" cy="17" r=".6" fill="currentColor"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
  full: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  back: '<path d="M15 5 8 12l7 7"/>',
  house: '<path d="m3 11 9-7 9 7"/><path d="M5 10v10h14V10"/>', // (the menus' Home, its own name: the drone pad's Fly home keeps ICONS.home)
  wifi: '<path d="M2.5 9a14 14 0 0 1 19 0M5.5 12.5a9.5 9.5 0 0 1 13 0M8.6 16a5 5 0 0 1 6.8 0"/><circle cx="12" cy="19.3" r="1" fill="currentColor"/>',
  laptop: '<rect x="4" y="5" width="16" height="11" rx="1.5"/><path d="M2 19h20"/>',
  pulse: '<path d="M3 12h4l2-5 4 10 2-5h6"/>',
  fly: '<path d="M21 4 3 11l6 2 2 6 3-4 4 3z"/>',
  bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  pin: '<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  cube: '<path d="m12 2.5 8.5 4.8v9.4L12 21.5l-8.5-4.8V7.3z"/><path d="m3.5 7.3 8.5 4.8 8.5-4.8M12 12v9.5"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  speaker: '<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>',
  stick: '<circle cx="12" cy="8" r="4"/><path d="M12 12v6M6 21h12"/>',
  wave: '<path d="M2 12c2.5-2.5 5-2.5 7.5 0s5 2.5 7.5 0 3.5-2 5 0"/><path d="M2 17c2.5-2.5 5-2.5 7.5 0s5 2.5 7.5 0 3.5-2 5 0"/>',
  star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',
  dots: '<circle cx="5" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="19" cy="12" r="1.4" fill="currentColor"/>',
  crown: '<path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z"/>',
  send: '<path d="M21 3 10 14"/><path d="M21 3l-7 18-4-7-7-4z"/>',
  check: '<path d="m4 12.5 5 5L20 6.5"/>',
  keys: '<rect x="2.5" y="6" width="19" height="12" rx="2"/><path d="M6 10h1M10 10h1M14 10h1M18 10h0M7 14h10"/>',
  layout: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8" cy="14" r="2.5"/><path d="M15 9h3M15 13h3"/>',
  swap: '<path d="M7 4 3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  chat: '<path d="M4 5h16v11H9l-5 4z"/>',
  target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>',
  sparkle: '<path d="M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z"/>',
  orbit: '<circle cx="12" cy="12" r="3.5"/><ellipse cx="12" cy="12" rx="10" ry="4.5" transform="rotate(-20 12 12)"/>',
})) ICONS[k] = `<svg viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
