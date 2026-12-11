// The menus after the UI redesign (home, Play online, a battle lobby, Settings), from a 360 x 640 phone to a 1920 x 1080
// desktop, portrait and landscape:
//  - nothing scrolls sideways, every control is inside the window and none sits over another
//  - on a touch screen every control is at least 44 px tall (the big ones far more)
//  - Settings' segmented controls, switches and sliders drive the real <select>, checkbox and range under them (their
//    ids are the old ones: every other test and Settings itself read those)
//  - the home screen issues no canvas operation while it sits still (the old backdrop drew 30 times a second), nor
//    under a dialog, and the canvas is hidden under it
//  - with a saved flight a phone's home still fits (the Resume plate's long line once pushed the column off the screen)
//  - a phone lobby's Chat badge clears when Chat opens and the Players count stays; with the server lost the room code and its
//    copy button stay on screen
//  - the board's names clear their play buttons and the art from 1024 to 1920 px wide (GROUND ran under its button at 1280)
//  - no console errors
//   node test/browser/menu.mjs        (SHOTS=<dir>: a screenshot of each screen at each size)
import fs from 'node:fs';
import { launch, serve, watch, openGame, checks } from '../lib/browser.mjs';
const SHOTS = process.env.SHOTS || null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const srv = await serve(), b = await launch(), errs = [];
const ok = checks('menu: the redesigned menus fit every screen, drive the real inputs and draw nothing while idle');

// the controls inside a container: each inside the window across, none over another (one inside another is fine), and
// on touch at least 44 px tall; plus the page's sideways overflow
// (a control in a pinned dock or foot and one in the scrolled page under it, or one in a rail that scrolls sideways, are in
// different scroll contexts: those pairs and those rails' items are not counted)
const layout = (sel, touch) => {
  const root = document.querySelector(sel), W = innerWidth, out = [];
  const scope = (n) => {
    for (let a = n.parentElement; a && a !== document.body; a = a.parentElement) {
      const cs = getComputedStyle(a);
      if (cs.position === 'fixed' || cs.position === 'sticky') return { a, x: false };
      if (/(auto|scroll)/.test(cs.overflowX) && a.scrollWidth > a.clientWidth + 1) return { a, x: true };
      if (/(auto|scroll)/.test(cs.overflowY) && a.scrollHeight > a.clientHeight + 1) return { a, x: false };
    }
    return { a: document.body, x: false };
  };
  const L = [...root.querySelectorAll('button, input:not(.vh), a[href], .seg, .toggle')].filter((n) => {
    if (!n.offsetParent || n.closest('[hidden]') || n.classList.contains('vh')) return false;
    const r = n.getBoundingClientRect(), cs = getComputedStyle(n);
    return r.width > 1 && r.height > 1 && cs.visibility !== 'hidden';
  }).map((n) => ({ n, s: scope(n), id: n.id || (n.className && String(n.className).split(' ')[0]) || n.tagName, r: n.getBoundingClientRect() }));
  for (const a of L) {
    if (!a.s.x && (a.r.left < -0.5 || a.r.right > W + 0.5)) out.push(`${a.id} outside (${Math.round(a.r.left)}..${Math.round(a.r.right)} of ${W})`);
    if (touch && a.n.matches('button, input') && !a.n.closest('.seg, .m-rail') && a.r.height < 43.5 && !a.n.matches('.newtag, .tag, #home-new')) out.push(`${a.id} only ${Math.round(a.r.height)} px tall`);
  }
  for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
    const p = L[i], q = L[j];
    if (p.n.contains(q.n) || q.n.contains(p.n) || p.s.a !== q.s.a) continue;
    if (p.n.matches('.newtag') || q.n.matches('.newtag')) continue; // (the board's NEW tag is a sticker slapped over a tile's corner, by design)
    const a = p.r, c = q.r;
    if (a.left < c.right - 1 && c.left < a.right - 1 && a.top < c.bottom - 1 && c.top < a.bottom - 1) {
      // (a scrolled panel's rows can sit under a pinned foot: only count pairs both actually visible at that point)
      const x = (Math.max(a.left, c.left) + Math.min(a.right, c.right)) / 2, y = (Math.max(a.top, c.top) + Math.min(a.bottom, c.bottom)) / 2;
      const top = document.elementFromPoint(x, y);
      if (top && (p.n.contains(top) || q.n.contains(top))) out.push(`${p.id} over ${q.id}`);
    }
  }
  const sw = document.documentElement.scrollWidth, rw = root.scrollWidth > root.clientWidth + 1;
  if (sw > W + 1) out.push(`the page scrolls sideways (${sw} > ${W})`);
  if (rw) out.push(`${sel} scrolls sideways (${root.scrollWidth} > ${root.clientWidth})`);
  return out;
};

const SIZES = [[360, 640], [390, 844], [844, 390], [1440, 900], [1920, 1080]];
for (const [w, h] of SIZES) {
  const touch = Math.min(w, h) < 500, tag = `${w}x${h}`;
  const ctx = await b.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch });
  const page = await ctx.newPage(); watch(page, errs, tag + ' ');
  const ev = (f, a) => page.evaluate(f, a);
  const shot = (n) => SHOTS ? page.screenshot({ path: `${SHOTS}/${n}-${tag}.png` }) : null;
  await openGame(page, srv.url);
  await page.waitForTimeout(900); // (the slap-in is off on Low; fonts and stickers in)
  let bad = await ev(layout, ['#home', touch]);
  ok(`${tag}: home: everything inside the window, nothing over anything${touch ? ', every button 44 px tall' : ''}`, !bad.length, bad);
  await shot('home');
  if (w < 821) { // a saved flight: the Resume plate shows (its long line must not widen the column past the screen)
    await ev(() => { localStorage.setItem('rss.flight', JSON.stringify({ time: 3, active: 0, vessels: [{ name: 'Rocket with a long name, saved', body: 'earth', kind: 'rocket' }] })); App.toHome(); });
    await page.waitForTimeout(300);
    bad = await ev(layout, ['#home', touch]);
    const fs = await ev(() => { const n = document.getElementById('home-fs'); n.scrollIntoView({ block: 'center' }); const r = n.getBoundingClientRect(), t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { resume: !document.getElementById('home-resume').hidden, right: Math.round(r.right), hit: n.contains(t) }; });
    ok(`${tag}: home with a saved flight: Resume shows, everything inside the window, Fullscreen tappable`, !bad.length && fs.resume && fs.hit, { bad, fs });
    await shot('home-saved');
    await ev(() => { localStorage.removeItem('rss.flight'); App.toHome(); document.getElementById('home').scrollTo(0, 0); });
    await page.waitForTimeout(200);
  }
  // Play online
  await page.click('#home-mp');
  await page.waitForTimeout(500);
  bad = await ev(layout, ['#mp-ui', touch]);
  ok(`${tag}: Play online: the same`, !bad.length, bad);
  await shot('mp');
  // a battle lobby on this device
  await page.click('[data-tr="local"]');
  await page.click('#mp-create-ground');
  await page.waitForFunction(() => MP.live, null, { timeout: 15000 });
  await page.waitForTimeout(400);
  bad = await ev(layout, ['#mp-ui', touch]);
  const lob = await ev(() => ({ game: document.getElementById('mp-ui').dataset.game, steps: [...document.querySelectorAll('#mp-band .steps li')].map((n) => n.className), tab: document.getElementById('mp-lobby').dataset.tab,
    panels: [...document.querySelectorAll('.mp-card')].filter((n) => n.offsetParent).length }));
  ok(`${tag}: a ground battle's lobby: the same; coloured ground, the lobby phase now, ${touch && w < 821 ? 'one panel at a time' : 'its panels'}`, !bad.length && lob.game === 'ground' && lob.steps[0] === 'now' && (w < 821 || h <= 560 ? lob.panels === 1 : lob.panels === 3), { bad, lob });
  await shot('lobby');
  if (w < 821 || h <= 560) { // the tabs show each panel in turn
    const seen = [];
    for (const t of ['match', 'chat', 'players']) { await page.click(`#mp-tabs [data-tab="${t}"]`); seen.push(await ev(() => [...document.querySelectorAll('.mp-card')].filter((n) => n.offsetParent).map((n) => n.dataset.tab).join())); }
    ok(`${tag}: the lobby's tabs show Match, Chat, then Players`, seen.join('|') === 'match|chat|players', seen);
    // the badges: chat from a peer counts on Chat; opening Chat clears it, and Players keeps its count (#mp-lobby's own
    // data-tab once matched the Chat badge's selector first)
    const badge = () => ev(() => { const q = (t) => document.querySelector(`#mp-tabs > [data-tab="${t}"] .badge`); return { p: q('players').hidden ? null : q('players').textContent, c: q('chat').hidden ? null : q('chat').textContent }; });
    await ev(() => { MP.state.players.push({ pid: 7, name: 'Bob', team: 1, kind: 'tank', ping: 50 }); MPUI.refresh(); for (let i = 0; i < 3; i++) MPUI.chat(7, 'hi ' + i); });
    const b0 = await badge();
    await page.click('#mp-tabs [data-tab="chat"]');
    const b1 = await badge();
    await ev(() => { MPUI.chat(7, 'read at once'); MPUI.refresh(); });
    const b2 = await badge();
    await page.click('#mp-tabs [data-tab="players"]');
    await ev(() => { MP.state.players = MP.state.players.filter((p) => p.pid !== 7); MPUI.refresh(); });
    ok(`${tag}: the Chat badge counts a peer's chat and clears when Chat opens; Players keeps its count`, b0.c === '3' && b0.p === '2' && b1.c === null && b1.p === '2' && b2.c === null && b2.p === '2', { b0, b1, b2 });
  }
  { // the matchmaking server lost: its toast takes the head, and the room code and its copy button stay on screen and tappable
    await ev(() => { Net.offline = true; MPUI.refresh(); document.getElementById('mp-ui').scrollTo(0, 0); });
    await page.waitForTimeout(100);
    const off = await ev(() => ['#mp-net', '#mp-code', '#mp-code-box .cp'].map((s) => { const n = document.querySelector(s), r = n.getBoundingClientRect(), t = document.elementFromPoint(Math.min(r.left + r.width / 2, innerWidth - 1), r.top + r.height / 2); return { s, l: Math.round(r.left), r: Math.round(r.right), hit: !n.hidden && n.contains(t) }; }));
    await shot('lobby-offline');
    await ev(() => { Net.offline = false; MPUI.refresh(); });
    ok(`${tag}: server lost: the toast shows, and the room code and its copy button are inside the window and tappable`, off.every((o) => o.hit && o.l >= -0.5 && o.r <= w + 0.5), off);
  }
  await ev(() => MP.end());
  await page.waitForFunction(() => !MP.active && App.scene === 'home', null, { timeout: 10000 }).catch(() => {});
  await ev(() => { if (App.scene !== 'home') App.toHome(); });
  // Settings
  await page.click('#home-settings');
  await page.waitForTimeout(400);
  bad = await ev(layout, ['#modal-card', touch]);
  const card = await ev(() => { const c = document.getElementById('modal-card'), r = c.getBoundingClientRect(), bdy = c.querySelector('.modal-body'); return { l: r.left, r: r.right, t: r.top, b: r.bottom, sw: bdy.scrollWidth, cw: bdy.clientWidth }; });
  ok(`${tag}: Settings: inside the window, nothing scrolls sideways or overlaps`, !bad.length && card.l >= -0.5 && card.r <= w + 0.5 && card.t >= -0.5 && card.b <= h + 0.5 && card.sw <= card.cw + 1, { bad, card });
  await shot('settings');
  if (tag === '390x844' || tag === '1440x900') {
    const drive = await ev(() => {
      const q = document.getElementById('set-quality'), seg = q.nextElementSibling, want = q.value === 'high' ? 'low' : 'high';
      seg.querySelector(`[data-v="${want}"]`).click();
      const a = { sel: q.value, set: Settings.get('quality'), mark: seg.querySelector('[aria-checked="true"]').dataset.v };
      const f = document.getElementById('set-fps'), fs = f.nextElementSibling; // (and a change made on the select shows on the buttons)
      f.value = '30'; f.dispatchEvent(new Event('change', { bubbles: true }));
      const b = { set: Settings.get('fps'), mark: fs.querySelector('[aria-checked="true"]').dataset.v };
      f.value = '0'; f.dispatchEvent(new Event('change', { bubbles: true }));
      const c = document.getElementById('set-hints'), sw = c.parentElement.querySelector('.toggle[role="switch"]'), was = c.checked;
      sw.click();
      const t = { cb: c.checked, flipped: c.checked === !was, set: Settings.get('hints'), aria: sw.getAttribute('aria-checked') };
      sw.click();
      const v = document.getElementById('set-volume'), out = v.closest('.slider').querySelector('output');
      v.value = '0.4'; v.dispatchEvent(new Event('input', { bubbles: true })); v.dispatchEvent(new Event('change', { bubbles: true }));
      const r = { set: Settings.get('volume'), out: out.textContent };
      q.value = 'low'; q.dispatchEvent(new Event('change', { bubbles: true }));
      return { want, a, b, t, r };
    });
    ok(`${tag}: Settings' segmented control sets the Graphics select and Settings, and the select's change shows on its buttons`, drive.a.sel === drive.want && drive.a.set === drive.want && drive.a.mark === drive.want && drive.b.set === 30 && drive.b.mark === '30', drive);
    ok(`${tag}: a switch flips its checkbox (and Settings), a slider sets the volume and its readout`, drive.t.flipped && drive.t.set === drive.t.cb && drive.t.aria === String(drive.t.cb) && Math.abs(drive.r.set - 0.4) < 1e-6 && /40/.test(drive.r.out), drive);
  }
  await ev(() => UI.closeModal());
  // the home screen still: no canvas operation for a second, nor under a dialog; the canvas hidden
  if (tag === '1440x900' || tag === '360x640') {
    const idle = await ev(async () => {
      const c = App.ctx, n = { ops: 0 }, keep = {};
      for (const k of ['clearRect', 'fillRect', 'strokeRect', 'fill', 'stroke', 'drawImage', 'fillText', 'putImageData']) { keep[k] = c[k]; c[k] = function (...a) { n.ops++; return keep[k].apply(this, a); }; }
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      await wait(300); n.ops = 0; let frames = 0; const t0 = performance.now();
      await new Promise((r) => { const f = () => { frames++; if (performance.now() - t0 < 1000) requestAnimationFrame(f); else r(); }; requestAnimationFrame(f); });
      const still = n.ops; App.showDeltaV(); await wait(200); n.ops = 0; await wait(800);
      const dialog = n.ops; UI.closeModal();
      for (const k in keep) c[k] = keep[k];
      return { still, dialog, frames, view: getComputedStyle(document.getElementById('view')).visibility, scene: document.body.dataset.scene };
    });
    ok(`${tag}: the idle home screen does no canvas work, nor under a dialog; the canvas is hidden`, idle.still === 0 && idle.dialog === 0 && idle.view === 'hidden' && idle.scene === 'home', idle);
  }
  await ctx.close();
}
// the board's names on a desktop: none runs under its tile's play button or its art (GROUND reached its button at 1280 x 720,
// SPACE its rocket)
for (const [w, h] of [[1024, 768], [1280, 720], [1366, 768], [1920, 1080]]) {
  const tag = `${w}x${h}`, ctx = await b.newContext({ viewport: { width: w, height: h } });
  const page = await ctx.newPage(); watch(page, errs, tag + ' ');
  await openGame(page, srv.url);
  await page.waitForTimeout(900);
  const tiles = await page.evaluate(() => [...document.querySelectorAll('.mode')].map((m) => {
    const g = document.createRange(); g.selectNodeContents(m.querySelector('.name'));
    const t = g.getBoundingClientRect(), a = m.querySelector('.arrow').getBoundingClientRect(), img = m.querySelector('.art img').getBoundingClientRect(), tile = m.getBoundingClientRect();
    const meet = (p, q) => p.left < q.right && q.left < p.right && p.top < q.bottom && q.top < p.bottom;
    // (the art's box is mostly clear sky: only the rocket, standing up the tile's right side, can meet a name)
    return { go: m.dataset.go, fs: getComputedStyle(m.querySelector('.name')).fontSize, arrow: meet(t, a), art: m.dataset.go === 'space' && meet(t, img), out: t.right > tile.right };
  }));
  const badT = tiles.filter((t) => t.arrow || t.art || t.out);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/board-${tag}.png` });
  ok(`${tag}: the board's names clear their play buttons and the rocket`, !badT.length, tiles);
  await ctx.close();
}
ok('no console errors', errs.length === 0, errs.slice(0, 5).join('\n'));
await b.close(); srv.close();
process.exit(ok.done() ? 1 : 0);
