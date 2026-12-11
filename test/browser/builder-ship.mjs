// Building a ship (the ships update, WP4): the seven-button kind strip with Ship, the five Ship tabs (Ship hulls first),
// an empty blueprint from the Hopper; the slice ship built by taps alone (a midsection, a bow, a stern, a second
// midsection, the wheelhouse, a pair of diesels, a pair of screws and their rudders), each part where it goes, joined end to
// end; a midsection tapped onto a finished hull goes in behind the bow; the stats speak ship (displacement, draught,
// stability, top speed in knots; no thrust, Δv or stages) and the blue waterline is drawn at her draft in 2D and 3D; a
// 152 m hull fits a 360×640 phone and a 1280×720 desktop; each warning fires (no hull, no bridge, no screw, no rudder, no
// engine, open stern and bow, top-heavy, a list, down by the bow, overloaded, sinks, a propeller out of the water), the
// rocket's "No engine fires in stage 1" never; and she launches, console clean. Then (WP7) the builder complete, on a phone
// in portrait and a desktop: a destroyer built by 32 taps from an empty blueprint (every place: hulls, the bridge, a gun
// ring, its gun house and the gun into it, deckhouse, funnel, helideck, hangar, close-in gun, mast and radars, cells,
// launchers, tubes and decoys at the edge, turbines, propellers, rudders, the hold's kit, a bulkhead, a bow foil), the
// tray's lines and a part's card in a ship's words, X-ray numbering her compartments, 3D, the hangar's Ships group by class.
//   node test/browser/builder-ship.mjs        (screenshots: SHOTS=<dir>, default test/.cache/shots/)
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, launch, serve, watch, openGame, checks } from '../lib/browser.mjs';
const SHOTS = (process.env.SHOTS || path.join(ROOT, 'test', '.cache', 'shots')) + path.sep;
fs.mkdirSync(SHOTS, { recursive: true });
const srv = await serve(), b = await launch();
const errs = [];
const ok = checks('builder: ships');
const open = async (w, h, touch, settings = {}) => {
  const page = await (await b.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch, deviceScaleFactor: touch ? 2 : 1 })).newPage();
  watch(page, errs, `${w}x${h} `);
  await openGame(page, srv.url, { build3d: false, ...settings });
  await page.evaluate(() => App.toBuild());
  await page.waitForTimeout(300);
  return page;
};
const frames = (page, n) => page.evaluate((n) => new Promise((ok) => { let i = 0; const f = () => (++i >= n ? ok() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
const tapPart = async (page, tab, name, touch = true) => {
  const t = page.locator('#palette-tabs .tab', { hasText: new RegExp(`^${tab}$`) }), it = page.locator('#palette-items .part-item', { has: page.locator('.part-name', { hasText: new RegExp(`^${name}$`) }) });
  if (touch) { await t.tap(); await it.tap(); } else { await t.click(); await it.click(); }
  await frames(page, 2);
};
// the parts on the blueprint not under a panel (drawn on the bare canvas)
const inSight = (page) => page.evaluate(() => {
  let vis = 0;
  for (const p of Builder.parts) { const s = Builder.partScreen(p), e = s && document.elementFromPoint(s.x, s.y); if (e && e.tagName === 'CANVAS') vis++; }
  return { n: Builder.parts.length, vis };
});
const stats = (page) => page.evaluate(() => {
  const S = Builder.statsData.ship, txt = (id) => $(id).textContent.split(String.fromCharCode(160)).join(' '), shown = (id) => !$(id).hidden; // (no-break spaces read as spaces)
  return { kind: Builder.kind, warn: txt('#s-warn'), line: shown('#s-ground') ? txt('#s-ground') : '', disp: txt('#s-disp'), draught: txt('#s-draught'), gm: txt('#s-gm'), top: txt('#s-top'),
    rows: ['#s-mass-row', '#s-disp-row', '#s-draught-row', '#s-stab-row', '#s-top-row', '#s-thrust-row', '#s-twr-row', '#s-dv-row', '#s-stage-box'].filter(shown),
    S: S && { hull: S.hull, draft: S.draft, GM: S.GM, top: S.top, trim: S.trim, heel: S.heel, open: S.open, comps: S.comps, sinks: S.sinks }, launch: !$('#btn-launch').disabled };
});

// ---- 1. a phone in portrait (390 × 844): the kind strip, the tabs, the slice ship by taps
let page = await open(390, 844, true);
const ev = (f, a) => page.evaluate(f, a);
await ev(() => { Builder.loadTemplate('hopper'); });
let r = await ev(() => { const s = $('#kind-select'), bs = [...s.querySelectorAll('.kind-btn')], R0 = s.getBoundingClientRect(); return { n: bs.length, ship: bs.map((x) => x.dataset.kind).indexOf('ship'), inside: bs.every((x) => { const q = x.getBoundingClientRect(); return q.left >= R0.left - 0.5 && q.right <= R0.right + 0.5 && q.width > 30; }) }; });
ok('the kind strip has seven buttons, Ship last, each in the strip', r.n === 7 && r.ship === 6 && r.inside, JSON.stringify(r));
await page.locator('#kind-select [data-kind="ship"]').tap();
await frames(page, 2);
r = await ev(() => ({ kind: Builder.kind, parts: Builder.parts.length, tab: Builder.category, name: Builder.name, tabs: [...document.querySelectorAll('#palette-tabs .tab')].map((t) => t.textContent), sym: Builder.symmetry, symKey: Builder.symKey('ship') }));
ok('Ship from the Hopper: a new, empty Ship design on the Ship hulls tab, symmetry on (its own setting)', r.kind === 'ship' && r.parts === 0 && r.tab === 'shHull' && r.name === 'Ship' && r.sym && r.symKey === 'rss.symmetryShip', JSON.stringify(r));
ok('the six Ship tabs (the carriers\' Flight deck the sixth), then More', ['Ship hulls', 'Superstructure', 'Propulsion', 'Naval weapons', 'Ship kit', 'Flight deck'].every((t, i) => r.tabs[i] === t) && /More/.test(r.tabs[6] || ''), r.tabs.join('|'));
r = await stats(page);
ok('an empty ship: no hull, no bridge, ship rows (no thrust, T/W, Δv or stages), can\'t launch', /No hull: she can't float/.test(r.warn) && /Add a bridge/.test(r.warn) && !/stage 1/.test(r.warn) && !r.launch
  && r.rows.join() === '#s-disp-row,#s-draught-row,#s-stab-row,#s-top-row', JSON.stringify(r));
await tapPart(page, 'Ship hulls', 'Patrol Midsection');
r = await stats(page);
ok('a midsection alone floats (draught, GM, the waterline) with both ends open', r.S.hull && r.S.draft > 0.2 && r.S.GM > 0.5 && /The stern is open/.test(r.warn) && /The bow is open/.test(r.warn), JSON.stringify(r));
await tapPart(page, 'Ship hulls', 'Patrol Bow');
await tapPart(page, 'Ship hulls', 'Patrol Stern');
await tapPart(page, 'Ship hulls', 'Patrol Midsection');
r = await ev(() => { const hs = Builder.parts.filter((p) => p.def.shull).sort((a, b) => a.x - b.x); return { types: hs.map((p) => p.type).join(), xs: hs.map((p) => p.x), ys: hs.map((p) => p.y), open: Builder.statsData.ship.open }; });
ok('four taps: stern, midsection, midsection, bow, end to end (a second midsection goes in behind the bow), no end open', r.types === 'hbSternM,hbMidM,hbMidM,hbBowM' && r.open === 0
  && JSON.stringify(r.xs) === '[-7,0,8,17]' && JSON.stringify(r.ys) === '[0,0,0,0.3]', JSON.stringify(r));
r = await stats(page);
ok('the hull: still no bridge, nothing pushes or steers her', /Add a bridge/.test(r.warn) && /nothing pushes her/.test(r.warn) && /No rudder/.test(r.warn) && !/open/.test(r.warn), r.warn);
await tapPart(page, 'Superstructure', 'Wheelhouse');
await tapPart(page, 'Propulsion', 'Large Marine Diesel');
await tapPart(page, 'Propulsion', 'Propeller');
r = await stats(page);
ok('the wheelhouse on deck, a pair of diesels inside, a pair of screws: she can launch, a rudder still wanted', r.launch && !/Add a bridge/.test(r.warn) && /No rudder/.test(r.warn) && !/nothing pushes/.test(r.warn) && !/No engine/.test(r.warn), r.warn);
await tapPart(page, 'Propulsion', 'Rudder');
r = await ev(() => {
  const ps = Builder.parts, by = (t) => ps.filter((p) => p.type === t), adj = buildAdjacency(ps), c = findControlPart(ps), comp = c ? componentOf(c.id, adj) : new Set();
  const hull = (p) => ps.find((q) => q.id === p.att), deck = (p) => { const h = hull(p); return h ? h.y + shullSec(h.def.shull.st, p.x - h.x)[0] : NaN; };
  const br = by('bridgeM')[0], ds = by('dieselM'), sc = by('screwM'), ru = by('rudderM');
  return { n: ps.length, joined: comp.size, bridgeOnDeck: br && Math.abs(partRect(br).b - deck(br)) < 0.02,
    dieselsIn: ds.length === 2 && ds.every((p) => hull(p) && hull(p).def.shull && Math.abs(partZ(p) + partZ(ds[0] === p ? ds[1] : ds[0])) < 0.01),
    screws: sc.map((p) => [p.x, p.y, partZ(p)]), rudders: ru.map((p) => [p.x, p.y, partZ(p)]),
    ruddersBehind: ru.length === 2 && ru.every((q) => sc.some((s) => Math.abs(partZ(s) - partZ(q)) < 0.01 && partRect(q).r < partRect(s).l + 1e-6 && partRect(s).l - partRect(q).r < 0.2)) };
});
ok('nine taps make the slice ship: 11 parts, all joined, the bridge on the deck, the diesels a pair inside the hull, each rudder just behind its screw',
  r.n === 11 && r.joined === 11 && r.bridgeOnDeck && r.dieselsIn && r.ruddersBehind, JSON.stringify(r));
r = await stats(page);
ok('no warnings left; displacement, draught, GM and ~knots read, and the line her freeboard and compartments', r.warn === '' && /^\d+(\.\d)? t$/.test(r.disp) && /^\d+\.\d m$/.test(r.draught)
  && /^GM \d/.test(r.gm) && /^~\d+ kn$/.test(r.top) && /^freeboard \d+\.\d m · 4 compartments · 4,000 kW · turns in ~\d+ m/.test(r.line), JSON.stringify(r));
r = await inSight(page);
ok('the ship stays in sight as she grows (every part on the bare blueprint)', r.vis === r.n, JSON.stringify(r));
// the waterline: drawn across her at her draft (the pixel under the line amidships is blue, the one well above it not)
const wlPix = () => ev(() => {
  const S = Builder.statsData.ship, x = S.x0 + 0.3 * (S.x1 - S.x0), // (clear of the centre-of-mass marker)
    W = Builder.waterline3d(), y = W.a + W.bx * x;
  const d = Builder.toDisp(x, y), c = App.canvas.getBoundingClientRect(), k = Builder.cam.scale, dpr = App.canvas.width / c.width;
  const sx = (c.width / 2 + (d.x - Builder.cam.x) * k) * dpr, sy = (c.height / 2 - (d.y - Builder.cam.y) * k) * dpr;
  const px = (yy) => [...App.ctx.getImageData(Math.round(sx), Math.round(yy), 1, 1).data];
  let on = px(sy); for (let d = -4; d <= 4; d++) { const q = px(sy + d); if (q[2] - q[0] > on[2] - on[0]) on = q; } // (the bluest pixel across the line)
  return { on, above: px(sy - 14 * dpr) };
});
await ev(() => { Builder.selected = null; Builder.renderInfo(); });
await frames(page, 3);
r = await wlPix();
ok('2D: the blue waterline is drawn across her at her draft', r.on[2] > 200 && r.on[2] > r.on[0] + 100 && !(r.above[2] > r.above[0] + 100), JSON.stringify(r));
await page.screenshot({ path: SHOTS + 'ship-phone-2d.png' });
// a part's card up: the ship still in sight above it
await ev(() => { Builder.selected = Builder.parts.find((p) => p.type === 'bridgeM'); Builder.renderInfo(); Builder.layout(); Builder.keepInView(); });
await frames(page, 3);
r = await inSight(page);
ok('with a part\'s card up she is still in sight above it', r.vis === r.n, JSON.stringify(r));
await page.screenshot({ path: SHOTS + 'ship-phone-card.png' });

// ---- 2. the warnings, each from a design that has the fault (the slice ship's rows, less some, or with weight added: each
// added part hangs on a hull segment, so it is aboard)
const warnOf = (rows, name = 'W') => ev(([rows, name]) => { Builder.loadDesign({ name, kind: 'ship', parts: rows }); return $('#s-warn').textContent; }, [rows, name]);
const slice = await ev(() => Builder.serialize().parts);
const without = (types) => { const keep = slice.map((q) => !types.includes(q.type)), idx = []; let k = 0; for (const f of keep) idx.push(f ? k++ : -1);
  return slice.filter((_, i) => keep[i]).map((q) => { const o = { ...q }; delete o.att; if (q.att != null && idx[q.att] >= 0) o.att = idx[q.att]; return o; }); };
const host = (t, n = 0) => slice.map((q, i) => [q, i]).filter(([q]) => q.type === t)[n][1];
const plus = (extra) => slice.concat(extra.map(([x, y, z, on]) => ({ type: 'dieselM', x, y, z, flip: x < 0, rot: 0, att: on })));
let w = await warnOf(without(['hbSternM']));
ok('warning: no stern -> the stern is open', /The stern is open: she will flood/.test(w), w);
w = await warnOf(without(['hbBowM']));
ok('warning: no bow -> the bow is open', /The bow is open: she will flood/.test(w), w);
w = await warnOf(without(['dieselM']));
ok('warning: screws but no engine', /No engine turns her propellers/.test(w) && !/nothing pushes/.test(w), w);
w = await warnOf(without(['screwM']));
ok('warning: no screw', /No screw or waterjet: nothing pushes her/.test(w), w);
w = await warnOf(without(['rudderM']));
ok('warning: no rudder', /No rudder: she can't steer/.test(w), w);
w = await warnOf(without(['bridgeM']));
ok('warning: no bridge (and her hull\'s numbers still show)', /Add a bridge/.test(w) && (await stats(page)).S.hull, w);
w = await warnOf(plus([0, 1, 2, 3].map((i) => [-2 + 4 * i, 30, 0, host('hbMidM')])));
ok('warning: top-heavy (weight piled high) -> she will capsize, GM red', /Top-heavy: GM −\d/.test(w) && (await ev(() => $('#s-gm').className)) === 'bad', w);
w = await warnOf(plus([[4, 3.1, 2.4, host('hbMidM', 1)], [4, 5.3, 2.4, host('hbMidM', 1)]]));
ok('warning: weight to one side -> she lists to starboard', /She lists \d+° to starboard: move weight across/.test(w), w);
w = await warnOf(plus([0, 1, 2].map((i) => [18, 3.4 + 2.2 * i, 0, host('hbBowM')])));
ok('warning: weight in the bow -> down by the bow', /Down by the bow [\d.]+°: move weight aft/.test(w), w);
w = await warnOf(plus([...Array(100)].map((_, i) => [-6 + 4 * (i % 6), 3.2 + 2.2 * Math.floor(i / 12), i % 12 < 6 ? 2 : -2, host('hbMidM')])));
ok('warning: far too heavy -> she\'ll sink (and the draught row says so)', /She'll sink/.test(w) && (await stats(page)).draught === 'sinks', w);
r = await ev((slice) => { // (laden a diesel at a time, low and level, until the deck nears the water)
  for (let n = 60; n < 100; n++) {
    const rows = slice.concat([...Array(n)].map((_, i) => ({ type: 'dieselM', x: -6 + 4 * (i % 6), y: -0.5 + 0.01 * Math.floor(i / 12), z: i % 12 < 6 ? 2 : -2, flip: false, rot: 0, att: 1 })));
    Builder.loadDesign({ name: 'L', kind: 'ship', parts: rows });
    const w = $('#s-warn').textContent;
    if (/Overloaded|sink/.test(w)) return { n, w };
  }
  return null;
}, slice);
ok('warning: heavily laden -> overloaded, her deck near the water (before she sinks)', r && /Overloaded: her deck is only 0\.\d m above the water/.test(r.w), JSON.stringify(r));
w = await warnOf(slice.map((q) => (q.type === 'screwM' ? { ...q, y: q.y + 5 } : q)));
ok('warning: a propeller out of the water', /A propeller is out of the water/.test(w), w);
ok('never the rocket\'s "No engine fires in stage 1" on a ship', !/stage 1/.test(w));

// ---- 3. a 152 m hull fits a 360 × 640 phone and a 1280 × 720 desktop (2D)
const LONG = () => { const rows = [{ type: 'hbSternM', x: -73, y: 0, flip: true, rot: 0 }]; for (let i = 0; i < 17; i++) rows.push({ type: 'hbMidM', x: -66 + 8 * i, y: 0, flip: -66 + 8 * i < 0, rot: 0 }); rows.push({ type: 'hbBowM', x: 71 + 0, y: 0.3, flip: false, rot: 0 }); return rows; };
const fits = async (pg) => pg.evaluate((rows) => {
  Builder.loadDesign({ name: 'Long', kind: 'ship', parts: rows }); Builder.fitView();
  const a = Builder.viewArea(), c = App.canvas.getBoundingClientRect(), k = Builder.cam.scale;
  let l = Infinity, r = -Infinity;
  for (const p of Builder.parts) { const R = partRect(p); for (const x of [R.l, R.r]) { const sx = c.left + c.width / 2 + (x - Builder.cam.x) * k; l = Math.min(l, sx); r = Math.max(r, sx); } }
  const len = Math.max(...Builder.parts.map((p) => partRect(p).r)) - Math.min(...Builder.parts.map((p) => partRect(p).l));
  return { len, l, r, a0: a.cx - a.w / 2, a1: a.cx + a.w / 2, scale: k };
}, LONG());
await page.close();
for (const [W, H, touch] of [[360, 640, true], [1280, 720, false]]) {
  const pg = await open(W, H, touch);
  for (const fold of [true, false]) { // (the panel as it opens, folded on a small phone, and opened out)
    if (!fold) await pg.evaluate(() => { $('#stats').classList.remove('collapsed'); Builder.layout(); });
    r = await pg.evaluate(() => { const s = $('#kind-select').getBoundingClientRect(), p = $('#stats').getBoundingClientRect(), bs = [...document.querySelectorAll('#kind-select .kind-btn')];
      return { folded: $('#stats').classList.contains('collapsed'), inside: s.left >= p.left - 0.5 && s.right <= p.right + 0.5, fit: bs.every((b) => b.scrollWidth <= b.clientWidth && b.getBoundingClientRect().right <= s.right + 0.5 && b.getBoundingClientRect().width > 25), n: bs.length }; });
    ok(`${W}×${H}: the kind strip (${r.folded ? 'folded' : 'open'}) keeps all seven inside the panel, each label whole`, r.n === 7 && r.inside && r.fit, JSON.stringify(r));
  }
  r = await fits(pg);
  ok(`a ${Math.round(r.len)} m hull fits ${W}×${H} (all of her inside the view)`, r.len > 150 && r.l >= r.a0 - 1 && r.r <= r.a1 + 1 && r.scale >= 1.2 - 1e-9, JSON.stringify(r));
  await frames(pg, 3);
  await pg.screenshot({ path: SHOTS + `ship-152m-${W}x${H}.png` });
  if (W === 1280) { // the slice ship on a desktop, 2D, then 3D, and a launch
    await pg.evaluate(() => Builder.loadTemplate('cyclon'));
    await frames(pg, 3);
    await pg.screenshot({ path: SHOTS + 'ship-desktop-2d.png' });
    await pg.keyboard.press('KeyV');
    await pg.waitForFunction(() => Render3D.ready && App.preview3D(), null, { timeout: 30000 });
    await pg.evaluate(() => Render3D.orbitBy(0.5, -0.25));
    await pg.waitForTimeout(2500);
    await pg.screenshot({ path: SHOTS + 'ship-desktop-3d.png' });
    r = await pg.evaluate(() => ({ wl: !!Builder.waterline3d(), err: null }));
    ok('3D: the waterline sheet is asked for while building a ship', r.wl, JSON.stringify(r));
    await pg.keyboard.press('KeyV');
    await pg.evaluate(() => App.launch());
    await pg.waitForFunction(() => Flight.running && Flight.time > 0.3, null, { timeout: 60000 }).catch(() => {});
    r = await pg.evaluate(() => ({ running: Flight.running, kind: Flight.active && Flight.active.kind, hydro: Flight.active && Flight.active.hydro, name: Flight.active && Flight.active.name }));
    ok('she launches: a ship, afloat (hydro) in flight', r.running && r.kind === 'ship' && r.hydro, JSON.stringify(r));
  }
  await pg.close();
}
// a phone in 3D (the slice ship and its waterline sheet)
page = await open(390, 844, true, { build3d: true });
await page.evaluate(() => { Builder.loadTemplate('cyclon'); });
await page.waitForFunction(() => Render3D.ready && App.preview3D(), null, { timeout: 30000 }).catch(() => {});
await page.waitForTimeout(2500);
await page.screenshot({ path: SHOTS + 'ship-phone-3d.png' });
await page.close();

// ---- 4. the kind strip, seven buttons, at every size from a small phone to a big desktop, in 2D and 3D, folded and open,
// at the smallest and largest UI size: every button inside the panel and inside the strip, its label whole (the lead's
// review: at 1280 × 720 in 3D Ship was cut off at the panel's edge)
const stripOf = (pg) => pg.evaluate(() => {
  const s = $('#kind-select'), p = $('#stats'), S = s.getBoundingClientRect(), P = p.getBoundingClientRect(), bs = [...s.querySelectorAll('.kind-btn')];
  const bad = bs.filter((b) => { const r = b.getBoundingClientRect(); return !(r.width > 25 && r.left >= S.left - 0.5 && r.right <= S.right + 0.5 && r.left >= P.left - 0.5 && r.right <= P.right + 0.5 && b.scrollWidth <= b.clientWidth); }).map((b) => b.dataset.kind);
  return { shown: getComputedStyle(s).display !== 'none', n: bs.length, bad, folded: p.classList.contains('collapsed'), strip: [Math.round(S.left), Math.round(S.right)], panel: [Math.round(P.left), Math.round(P.right)] };
});
for (const [W, H, touch] of [[360, 640, true], [390, 844, true], [844, 390, true], [768, 1024, true], [1280, 720, false], [1920, 1080, false]]) {
  for (const ui of [0.5, 1.5]) for (const d3 of [false, true]) {
    const pg = await open(W, H, touch, { uiSize: ui, build3d: d3 });
    await pg.evaluate(() => Builder.loadTemplate('cyclon'));
    if (d3) await pg.waitForFunction(() => Render3D.ready && App.preview3D(), null, { timeout: 30000 }).catch(() => {});
    await frames(pg, 3);
    for (const fold of [true, false]) {
      await pg.evaluate((fold) => { $('#stats').classList.toggle('collapsed', fold); Builder.layout(); }, fold);
      await frames(pg, 2);
      const r = await stripOf(pg), is3 = await pg.evaluate(() => App.preview3D());
      if (r.shown) ok(`${W}×${H} ${is3 ? '3D' : '2D'} ${fold ? 'folded' : 'open'} UI ${ui * 100}%: all seven kind buttons inside the panel, labels whole`, r.n === 7 && !r.bad.length && is3 === d3, JSON.stringify(r));
      if (W === 1280 && d3 && !fold && ui === 1.5) await pg.screenshot({ path: SHOTS + 'ship-kinds-1280-3d.png' });
    }
    await pg.close();
  }
}

// ---- 5. (WP7) the builder complete: every place by taps from the tray (a destroyer built from an empty blueprint), a
// gun tapped into its gun house, the tray's lines and a part's card in a ship's words, X-ray of her insides, the hangar's
// Ships group by class; on a phone in portrait and a desktop, 2D, 3D and X-ray. The spec's parts not in the catalogue
// yet come from test/lib/shipdefs.js (test-only defs, the real parts left alone as they land).
const DEFS = fs.readFileSync(path.join(ROOT, 'test', 'lib', 'shipdefs.js'), 'utf8');
const SEQ = [['Ship hulls', 'Destroyer Midsection'], ['Ship hulls', 'Destroyer Bow'], ['Ship hulls', 'Destroyer Stern'], ['Ship hulls', 'Destroyer Midsection'],
  ['Superstructure', 'Bridge'], ['Naval weapons', 'Naval Gun Ring'], ['Naval weapons', 'Gun House'], ['Naval weapons', '76 mm Rapid Gun'], ['Superstructure', 'Deckhouse'],
  ['Superstructure', 'Funnel'], ['Superstructure', 'Helicopter Deck'], ['Superstructure', 'Helicopter Hangar'], ['Naval weapons', 'Close-In Gun'], ['Superstructure', 'Lattice Mast'],
  ['Naval weapons', 'Air Search Radar'], ['Naval weapons', 'Fire-Control Radar'], ['Naval weapons', 'Surface Search Radar'], ['Naval weapons', 'Vertical Launcher'],
  ['Naval weapons', 'Quad Anti-ship Missiles'], ['Naval weapons', 'Torpedo Tubes'], ['Naval weapons', 'Decoy Launcher'], ['Propulsion', 'Gas Turbine'], ['Propulsion', 'Gas Turbine'],
  ['Propulsion', 'Large Propeller'], ['Propulsion', 'Large Rudder'], ['Ship kit', 'Shell Magazine'], ['Ship kit', 'Salvage Pump'], ['Ship kit', 'Damage Control Party'],
  ['Ship kit', 'Fuel and Ballast'], ['Ship kit', 'Watertight Bulkhead'], ['Ship kit', 'Torpedo Decoy'], ['Propulsion', 'Bow Hydrofoil']];
for (const [W, H, touch] of [[390, 844, true], [1280, 720, false]]) {
  const tag = touch ? 'phone' : 'desktop', pg = await open(W, H, touch);
  await pg.evaluate(DEFS);
  await pg.evaluate(() => { Builder.loadTemplate('hopper'); Builder.pickKind('ship'); Builder.buildPalette(); window.__toasts = []; const t0 = UI.toast; UI.toast = (m, ...a) => { window.__toasts.push(m); return t0.call(UI, m, ...a); }; });
  const miss = [];
  for (const [tab, name] of SEQ) {
    const n0 = await pg.evaluate(() => Builder.parts.length);
    await tapPart(pg, tab, name, touch);
    const n1 = await pg.evaluate(() => Builder.parts.length);
    if (n1 <= n0) miss.push(name + ': ' + (await pg.evaluate(() => window.__toasts.slice(-1)[0])));
  }
  r = await pg.evaluate(() => {
    const ps = Builder.parts, one = (t) => ps.find((p) => p.type === t), clash = ps.some((a, i) => ps.some((b, j) => j > i && partsClash(a, b)));
    const adj = buildAdjacency(ps), c = findControlPart(ps), comp = c ? componentOf(c.id, adj) : new Set(), gun = one('nGun76'), house = one('nHouse127');
    return { n: ps.length, joined: comp.size, clash, gunIn: !!gun && !!house && gun.att === house.id, deckOn: one('funnel') && one('funnel').att === (one('deckhouseL') || {}).id, kind: Builder.kind };
  });
  ok(`${tag}: 32 taps from the tray build a destroyer, every part placed (none refused), every one joined, nothing clashing`, !miss.length && r.joined === r.n && !r.clash && r.kind === 'ship', JSON.stringify({ miss, ...r }));
  ok(`${tag}: ...the gun tapped after its gun house goes into the house (the tank's rules), the funnel onto the deckhouse`, r.gunIn && r.deckOn, JSON.stringify(r));
  await pg.evaluate(() => { Builder.selected = null; Builder.renderInfo(); Builder.setXray(false); Builder.fitView(); });
  await frames(pg, 3);
  r = await inSight(pg);
  ok(`${tag}: ...and Fit shows all of her on the bare blueprint`, r.vis === r.n, JSON.stringify(r));
  await pg.screenshot({ path: SHOTS + `ship-wp7-${tag}-2d.png` });
  // the tray in a ship's words: each item's line is Ship.line's
  r = await pg.evaluate(() => {
    const bad = [], seen = [];
    for (const c of ['shHull', 'shSuper', 'shDrive', 'shArms', 'shKit']) {
      Builder.category = c; Builder.buildPalette();
      for (const it of document.querySelectorAll('#palette-items .part-item')) {
        const name = it.querySelector('.part-name').textContent, spec = it.querySelector('.part-spec').textContent, k = Object.keys(PARTS).find((q) => PARTS[q].name === name && PARTS[q].ship);
        if (!k) continue;
        seen.push(name);
        const want = Ship.line(PARTS[k]);
        if (want && spec !== want) bad.push(`${name}: ${spec} ≠ ${want}`);
        const sp = it.querySelector('.part-spec'), lh = parseFloat(getComputedStyle(sp).lineHeight) || 14;
        if (want && sp.getBoundingClientRect().height > 1.5 * lh) bad.push(`${name}: "${spec}" wraps`);
      }
    }
    return { n: seen.length, bad, prop: [...document.querySelectorAll('#palette-items .part-item')].length };
  });
  ok(`${tag}: the tray's line under each ship part is its own ("2,000 kW", "35° · 0.8 m²", "8 SAMs"), one line each`, r.n >= 30 && !r.bad.length, JSON.stringify(r));
  await pg.evaluate(() => { Builder.category = 'shDrive'; Builder.buildPalette(); });
  await frames(pg, 2);
  await pg.screenshot({ path: SHOTS + `ship-wp7-${tag}-tray.png` });
  // a part's card: the turbine's and the propeller's lines
  r = await pg.evaluate(() => {
    const out = {};
    for (const t of ['turbine', 'screwL', 'hbMidX', 'vls8']) { Builder.selected = Builder.parts.find((p) => p.type === t); Builder.renderInfo(); out[t] = $('#pi-specs').textContent; }
    Builder.selected = Builder.parts.find((p) => p.type === 'screwL'); Builder.renderInfo(); Builder.layout();
    return out;
  });
  ok(`${tag}: a part's card speaks ship: the turbine's power and spool, the propeller's push in knots, a hull's float and compartment, the cells' SAMs`,
    /22 t · 20,000 kW · turbine · full power in 15 s/.test(r.turbine) && /about \d+ kN at 15 kn on \d+(\.\d)? MW/.test(r.screwL) && /Floats up to [\d,]+ t of ship · draws \d+\.\d m at her marks · one watertight compartment, 24 m/.test(r.hbMidX) && /8 SAMs · 12 km/.test(r.vls8), JSON.stringify(r));
  await frames(pg, 3);
  await pg.screenshot({ path: SHOTS + `ship-wp7-${tag}-card.png` });
  // X-ray: her compartments numbered, the bulkhead, the belt, the magazine; off again: gone
  await pg.evaluate(() => { Builder.selected = null; Builder.renderInfo(); Builder.setXray(true); Builder.fitView(); });
  await frames(pg, 3);
  r = await pg.evaluate(() => ({ on: Builder.xrayShown(), labels: (Builder.xrayLabels || []).map((l) => l[2]) }));
  ok(`${tag}: X-ray on a ship: her watertight compartments numbered from the bow (a bulkhead making five of four segments)`, r.on && r.labels.join() === '1,2,3,4,5', JSON.stringify(r));
  await pg.screenshot({ path: SHOTS + `ship-wp7-${tag}-xray.png` });
  await pg.evaluate(() => Builder.setXray(false));
  await frames(pg, 3);
  r = await pg.evaluate(() => ({ on: Builder.xrayShown(), labels: Builder.xrayLabels }));
  ok(`${tag}: ...X-ray off: the bands and numbers go`, !r.on && !r.labels, JSON.stringify(r));
  // 3D
  await pg.evaluate(() => App.setPreview3D(true));
  await pg.waitForFunction(() => Render3D.ready && App.preview3D(), null, { timeout: 30000 }).catch(() => {});
  await pg.evaluate(() => Render3D.orbitBy && Render3D.orbitBy(0.6, -0.2));
  await pg.waitForTimeout(2500);
  await pg.screenshot({ path: SHOTS + `ship-wp7-${tag}-3d.png` });
  await pg.evaluate(() => App.setPreview3D(false));
  // the hangar: the Ships group first while building a ship, by class then cost
  r = await pg.evaluate(() => {
    Builder.openHangar();
    const hs = [...document.querySelectorAll('.hangar h3.summary-h')].map((h) => h.textContent), i = hs.indexOf('Ships'), list = document.querySelectorAll('.hangar .template-list')[0];
    const cards = list ? [...list.querySelectorAll('.template')].map((b) => b.querySelector('.template-blurb').textContent) : [];
    return { hs, i, cards };
  });
  ok(`${tag}: the hangar while building a ship: Ships is the first stock group, each card saying her class ("Patrol boat · …")`, r.hs.filter((h) => !/Your designs/.test(h))[0] === 'Ships' && r.cards.length >= 1 && r.cards.every((c) => /^(Boat|Patrol boat|Escort|Destroyer|Carrier|Flying boat) · /.test(c)), JSON.stringify(r));
  await frames(pg, 2);
  await pg.screenshot({ path: SHOTS + `ship-wp7-${tag}-hangar.png` });
  await pg.evaluate(() => UI.closeModal());
  await pg.close();
}

// ---- 6. (WP9) every naval weapon by a tap: the Arley's hulls and superstructure with her weapons taken off, then each of
// the fifteen tapped from the Naval weapons tab (each gun into a gun house on a ring of its own, the tank's rules): each
// one placed (none refused), joined to her, nothing clashing; on a phone in portrait and a desktop
const ARMS = [['Naval Gun Ring', 'Gun House', '57 mm Naval Gun'], ['Naval Gun Ring', 'Gun House', '76 mm Rapid Gun'], ['Naval Gun Ring', 'Gun House', '127 mm Naval Gun'], ['Naval Gun Ring', 'Gun House', '152 mm Naval Gun'],
  ['Close-In Gun'], ['Twin Anti-ship Missiles'], ['Quad Anti-ship Missiles'], ['Vertical Launcher'], ['Torpedo Tubes'], ['Air Search Radar'], ['Fire-Control Radar'], ['Surface Search Radar'], ['Decoy Launcher']];
for (const [W, H, touch] of [[390, 844, true], [1280, 720, false]]) {
  const tag = touch ? 'phone' : 'desktop', pg = await open(W, H, touch), miss = [], got = [];
  for (const group of ARMS) {
    await pg.evaluate(() => { Builder.loadTemplate('arley'); Builder.parts = Builder.parts.filter((p) => p.def.cat !== 'shArms'); Builder.changed(); Builder.category = 'shArms'; Builder.buildPalette(); window.__toasts = window.__toasts || []; if (!window.__tw) { window.__tw = true; const t0 = UI.toast; UI.toast = (m, ...a) => { window.__toasts.push(m); return t0.call(UI, m, ...a); }; } });
    for (const name of group) {
      const n0 = await pg.evaluate(() => Builder.parts.length);
      await tapPart(pg, 'Naval weapons', name, touch);
      const n1 = await pg.evaluate(() => Builder.parts.length);
      if (n1 <= n0) miss.push(name + ': ' + (await pg.evaluate(() => window.__toasts.slice(-1)[0])));
    }
    const r = await pg.evaluate((last) => { const ps = Builder.parts, adj = buildAdjacency(ps), c = findControlPart(ps), comp = c ? componentOf(c.id, adj) : new Set(), p = ps.find((q) => q.def.name === last && q.def.cat === 'shArms');
      const clash = ps.some((a, i) => ps.some((b, j) => j > i && partsClash(a, b))), house = p && p.def.weapon && p.def.weapon.naval ? ps.find((q) => q.type === 'nHouse127') : null;
      return { name: last, placed: !!p, joined: !!p && comp.has(p.id), clash, inHouse: house ? p.att === house.id : null }; }, group[group.length - 1]);
    got.push(r);
  }
  await pg.evaluate(() => { Builder.selected = null; Builder.renderInfo(); Builder.fitView(); });
  await frames(pg, 3);
  await pg.screenshot({ path: SHOTS + `ship-wp9-${tag}-decoy.png` });
  const bad = got.filter((r) => !r.placed || !r.joined || r.clash || r.inHouse === false);
  ok(`${tag}: (WP9) all fifteen naval weapons placed by taps on the Arley's bare hull (the four guns each into a gun house on a ring of its own), joined, nothing clashing`, !miss.length && !bad.length, JSON.stringify({ miss, bad }));
  await pg.close();
}

// ---- 7. [review hud-1] a carrier's Hangar Decks keep their own aircraft when another is deleted: the Nimits' first (her
// FS-35Cs) deleted, her second keeps its Strikers (airChoice is by the hangars' order); the design and its code say so
{
  const pg = await open(1280, 720, false);
  const r = await pg.evaluate(() => {
    App.toBuild(); Builder.loadTemplate('nimits');
    const hs = Builder.hangars(), before = hs.map((p) => Builder.hangarAir(p).name);
    Builder.selected = hs[0]; Builder.deleteSelected();
    const after = Builder.hangars().map((p) => Builder.hangarAir(p).name), ser = Builder.serialize().air, code = Builder.parseCode(Builder.designCode(Builder.serialize()));
    Builder.selected = Builder.hangars()[0]; Builder.deleteSelected();
    return { before, after, ser, code: code && code.air, none: Builder.airChoice };
  });
  ok('(C1 review) the Nimits\' first Hangar Deck deleted: the other keeps its Strikers (the design and its code carry them alone); both gone, no pick left over for the next one',
    r.before.join() === 'FS-35C,Striker' && r.after.join() === 'Striker' && JSON.stringify(r.ser) === '[{"key":"striker"}]' && JSON.stringify(r.code) === '[{"key":"striker"}]' && r.none === null, JSON.stringify(r));
  await pg.close();
}

ok('no page errors', errs.length === 0, errs.slice(0, 5).join('\n'));
await b.close(); srv.close();
ok.done();
