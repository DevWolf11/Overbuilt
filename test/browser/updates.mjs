// The updates log (App.showUpdates, js/updates.js), from a 360 x 640 phone to a 1920 x 1080 desktop:
//  - the log itself: one entry for every merge from #1 to the newest, newest first, dates never going forward down the
//    list, each with a title, a one-line short and its full paragraphs, plain text (no markup in the data)
//  - the home: the news line (a desktop) or the NEW tag (a phone) names the newest update, and an Updates button sits
//    with How to fly and Settings; nothing over anything, every button 44 px tall on touch
//  - the news line or tag opens the log on the newest update, open and in view; the Updates button opens it shut
//  - a shut entry opens on a tap and shows its full text; the rail jumps to an era; nothing scrolls sideways
//  - no console errors
//   node test/browser/updates.mjs        (SHOTS=<dir>: a screenshot of each screen at each size)
import fs from 'node:fs';
import { launch, serve, watch, openGame, checks } from '../lib/browser.mjs';
const SHOTS = process.env.SHOTS || null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const srv = await serve(), b = await launch(), errs = [];
const ok = checks('updates: the updates log, from the home screen, at every size');

// the controls inside a container: inside the window, none over another, 44 px tall on touch (menu.mjs's rule, short)
const layout = ([sel, touch]) => {
  const root = document.querySelector(sel), W = innerWidth, out = [];
  const L = [...root.querySelectorAll('button, summary')].filter((n) => n.offsetParent && !n.closest('[hidden]') && !n.closest('.m-rail')).map((n) => ({ n, id: n.id || n.closest('[id]').id, r: n.getBoundingClientRect() }))
    .filter((a) => a.r.width > 1 && a.r.height > 1);
  for (const a of L) {
    if (a.r.left < -0.5 || a.r.right > W + 0.5) out.push(`${a.id} outside (${Math.round(a.r.left)}..${Math.round(a.r.right)} of ${W})`);
    if (touch && a.r.height < 43.5 && !a.n.matches('.newtag, .tag, #home-new')) out.push(`${a.id} only ${Math.round(a.r.height)} px tall`);
  }
  for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
    const p = L[i], q = L[j], a = p.r, c = q.r;
    if (p.n.contains(q.n) || q.n.contains(p.n) || p.n.matches('.newtag') || q.n.matches('.newtag')) continue;
    if (!!p.n.closest('.modal-body') !== !!q.n.closest('.modal-body')) continue; // (a row scrolled under the pinned foot: different scroll contexts)
    if (a.left < c.right - 1 && c.left < a.right - 1 && a.top < c.bottom - 1 && c.top < a.bottom - 1) {
      const t = document.elementFromPoint((Math.max(a.left, c.left) + Math.min(a.right, c.right)) / 2, (Math.max(a.top, c.top) + Math.min(a.bottom, c.bottom)) / 2);
      if (t && (p.n.contains(t) || q.n.contains(t))) out.push(`${p.id} over ${q.id}`);
    }
  }
  if (document.documentElement.scrollWidth > W + 1) out.push('the page scrolls sideways');
  const body = root.querySelector('.modal-body');
  if (body && body.scrollWidth > body.clientWidth + 1) out.push(`the log scrolls sideways (${body.scrollWidth} > ${body.clientWidth})`);
  return out;
};
// the log's state: which entries are open, whether one is in the pane's view (below its era's sticky heading)
const state = (pr) => {
  const pane = document.querySelector('#modal-card .modal-body'), d = pr != null && document.getElementById(`upd-${pr}`);
  let seen = null;
  if (d) {
    const p = pane.getBoundingClientRect(), r = d.querySelector('summary').getBoundingClientRect(), h = d.closest('section').querySelector('h3').getBoundingClientRect();
    seen = r.top >= Math.max(p.top, h.bottom) - 1 && r.bottom <= p.bottom + 1;
  }
  return { title: document.querySelector('#modal-card .modal-title')?.textContent, n: document.querySelectorAll('#modal-card details.upd').length,
    open: [...document.querySelectorAll('#modal-card details.upd[open]')].map((n) => n.id), seen,
    full: d ? [...d.querySelectorAll('.upd-full p')].filter((p) => p.offsetHeight > 0).length : 0 };
};

const SIZES = [[360, 640], [390, 844], [844, 390], [1024, 768], [1440, 900], [1920, 1080]];
let first = true;
for (const [w, h] of SIZES) {
  const touch = Math.min(w, h) < 500, tag = `${w}x${h}`;
  const ctx = await b.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch });
  const page = await ctx.newPage(); watch(page, errs, tag + ' ');
  const ev = (f, a) => page.evaluate(f, a);
  const shot = (n) => SHOTS ? page.screenshot({ path: `${SHOTS}/${n}-${tag}.png` }) : null;
  await openGame(page, srv.url);
  await page.waitForTimeout(900);
  if (first) { // the data, once
    first = false;
    const d = await ev(() => {
      const prs = UPDATES.map((u) => u.pr), bad = [];
      for (let i = 0; i < UPDATES.length; i++) {
        const u = UPDATES[i];
        if (!/^\d{4}-\d\d-\d\d$/.test(u.date)) bad.push(`${u.pr} date ${u.date}`);
        if (i && UPDATES[i - 1].date < u.date) bad.push(`${u.pr} newer than the one above it`);
        if (!u.title || !u.short || !Array.isArray(u.full) || !u.full.length) bad.push(`${u.pr} missing words`);
        for (const t of [u.title, u.short, ...(u.full || [])]) if (/[<>]/.test(t)) bad.push(`${u.pr} has markup`);
      }
      const max = Math.max(...prs), all = Array.from({ length: max }, (_, i) => max - i);
      return { n: UPDATES.length, max, order: prs.join() === all.join(), bad, eras: UPDATE_ERAS.map((e) => UPDATES.filter((u) => updateEra(u) === e).length) };
    });
    ok(`the log: an entry for every merge from #1 to #${d.max} (${d.n}), newest first, each dated and worded, no markup (by era: ${d.eras.join(' / ')})`, d.order && d.n === d.max && !d.bad.length && d.eras.every((n) => n > 0), d);
  }
  // the home
  const home = await ev(() => ({ title: document.getElementById('home-new-title').textContent, tag: document.getElementById('home-newtag').textContent,
    line: !!document.getElementById('home-new').offsetParent, sticker: !!document.getElementById('home-newtag').offsetParent, btn: !!document.getElementById('home-updates').offsetParent,
    want: UPDATES[0].title, wantTag: `New · ${UPDATES[0].tag || UPDATES[0].title} ▸` }));
  let bad = await ev(layout, ['#home', touch]);
  ok(`${tag}: home: the ${home.line ? 'news line' : 'NEW tag'} names the newest update, an Updates button, nothing over anything${touch ? ', every button 44 px tall' : ''}`,
    home.title === home.want && home.tag === home.wantTag && (home.line || home.sticker) && home.btn && !bad.length, { home, bad });
  await shot('home');
  // the news line (or the tag) opens the log on the newest, open and in view
  await page.click(home.line ? '#home-new' : '#home-newtag');
  await page.waitForTimeout(400);
  const newest = await ev(() => UPDATES[0].pr), total = await ev(() => UPDATES.length);
  let s = await ev(state, newest);
  bad = await ev(layout, ['#modal-card', touch]);
  ok(`${tag}: the news opens Updates on the newest (#${newest}), open and in view, the rest shut, all ${total} listed; nothing over anything`,
    s.title === 'Updates' && s.n === total && s.open.join() === `upd-${newest}` && s.seen && s.full > 0 && !bad.length, { s, bad });
  await shot('log-newest');
  // a shut one opens on a tap
  await ev(() => document.getElementById('upd-38').scrollIntoView({ block: 'center' }));
  await page.click('#upd-38 > summary');
  await page.waitForTimeout(150);
  s = await ev(state, 38);
  ok(`${tag}: a tap opens an update's full story`, s.open.includes('upd-38') && s.full >= 2, s);
  await shot('log-open');
  // the rail jumps to an era (on a phone the chips scroll sideways: click by script)
  await ev(() => document.querySelector('#modal-card .m-rail a[data-sec="set-sec-upd-cam"]').click());
  await page.waitForTimeout(900);
  const era = await ev(() => { const p = document.querySelector('#modal-card .modal-body').getBoundingClientRect(), r = document.getElementById('set-sec-upd-cam').getBoundingClientRect(); return { off: Math.round(r.top - p.top) }; });
  ok(`${tag}: the rail jumps to the Cam-Strike era`, Math.abs(era.off) < 12, era);
  await shot('log-era');
  await ev(() => UI.closeModal());
  // the Updates button opens it shut
  await ev(() => document.getElementById('home-updates').scrollIntoView({ block: 'center' }));
  await page.click('#home-updates');
  await page.waitForTimeout(400);
  s = await ev(state, null);
  ok(`${tag}: the Updates button opens the log, every entry shut`, s.title === 'Updates' && s.n === total && !s.open.length, s);
  await ev(() => UI.closeModal());
  await ctx.close();
}
ok('no console errors', !errs.length, errs.slice(0, 5));
await b.close(); srv.close();
process.exit(ok.done() ? 1 : 0);
