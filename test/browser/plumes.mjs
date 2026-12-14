// The engines' flames in 3D (the owner's report after PR #55: "the FS-35's afterburner can't be seen from some
// angles"). A flame writes no depth, so a see-through sheet of the world drawn after it, though farther off, painted
// over it: the clouds' puffs, the murk inside a cloud, the sea, the vapour cone. It is drawn after them now
// (parts3d makePlume's PLUME_ORDER) and before the particles.
//  - Every flame's meshes (both cones, the glow and the shock diamonds) come after every other see-through thing in
//    the flight's scene that the particles (S.fx, 5) come after, and before the particles.
//  - Six jets at full afterburner (old and look-alike nozzles: the Viper's Afterburning Turbojet, the FS-16's round
//    nozzle, the FS-22's flat swivelling one, the FS-35's long toothed one, the Sugoi-35's swivelling one, the
//    MyG-21's), 2.5 km up over the Faroes, inside a cloud (the murk), seen from the side, from above and from behind
//    and below; and 400 m over the open sea east of them, in clear air, from above (the sea behind the flame) and
//    from the side; paused with the pixel ratio pinned, the flame lights up at least MIN pixels of the picture (it against the same
//    frame with the flame's materials off; pixels that change between two frames of the same paused picture don't count).
//  - And never where the craft is hidden (the review of that fix: a flame drawn after the clouds shone through them):
//    another jet (a bandit) 200 and 350 m ahead inside the cloud, past the murk, lights no more than MURK_MAX px or what
//    its body lights through the murk (none, or a few px while the murk thickens); from clear air, with the sight's zoom (4x), a bandit behind a cumulus cloud lights none of the
//    picture (its flame is drawn before the puffs: renderOrder under 3), and one with the cloud behind it at least
//    FRONT_MIN px (its flame after the puffs, 4.5; a flame under the puffs lit about 300).
//  - And steep sight lines (the third review: the puffs were judged as a level view sees them): six lines 25-50° down
//    and up through a cumulus (two of them fail a level model of the puffs): a bandit whose body is mostly hidden
//    (under STEEP_HID of what it lights in the same view with the puffs not drawn) has its flame under the puffs (2.9), and one mostly seen (over
//    GRAZE_BODY) has its flame light at least EDGE_K of what it lights drawn as in plain view (wherever it is drawn: under
//    thin puffs it is covered as its body is). Counted only within 60 px of the bandit.
// ONLY=fs35,viper runs those; ALL=1 every look-alike jet (and the Viper). SHOTS=<dir> saves each view (plumes-<key>-<view>.png) and the same without the flame (-off).
//   node test/browser/plumes.mjs
import fs from 'node:fs';
import path from 'node:path';
import { launch, serve, watch, openGame, checks } from '../lib/browser.mjs';
const SHOTS = process.env.SHOTS || null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const srv = await serve(), b = await launch(), errs = [];
const ok = checks('plumes: the engines’ flames show from every side');
const ctx = await b.newContext({ viewport: { width: 800, height: 500 } }), page = await ctx.newPage();
watch(page, errs);
await openGame(page, srv.url, { quality: 'high' });
await page.evaluate(async () => { await Render3D.load(); Render3D.bench.pin = true; });
const JETS = ['viper', 'fs16', 'fs22', 'fs35', 'sugoi35', 'myg21'];
const LOOKALIKES = ['myg21', 'fs4', 'fs16', 'myg29', 'fs15', 'sugoi27', 'sugoi35', 'fs22', 'fs35', 'sugoi57', 'sugoi33', 'fs35c']; // (ALL=1: the old Viper and every look-alike jet)
// [name, camera yaw from behind, pitch] (Render3D.orbitBy from the plane's reset view: yaw 0, pitch 0.2)
const PLACES = [['in cloud', { e: 0, z: 0, yaw: 0, air: { alt: 2500, speed: 220 } }, [['side', Math.PI / 2, 0.1], ['above', 0, 1.3], ['rear-below', 0.6, -0.6]]],
  ['over the sea', { e: -1344, z: 3967, yaw: 0, air: { alt: 400, speed: 220 } }, [['above', 0, 1.3], ['side', Math.PI / 2, 0.1]]]];
const MIN = 1500;
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null;
const flame = (on) => page.evaluate((on) => {
  const v = Flight.active, vm = Render3D.meshOf(v);
  for (const p of v.parts) { const rig = vm.items.get(p); if (rig && rig.plumes) for (const P of rig.plumes) for (const m of P.mats) m.visible = on; }
  App.redraw();
}, on);
const settle = () => page.waitForFunction(() => !Render3D.bench.busy(), null, { timeout: 60000 }).catch(() => {});
// (a frame drawn: the renderer's count moved on)
const drawn = () => page.evaluate(() => new Promise((ok) => { const f0 = Render3D.info().frame; App.redraw(); const w = () => (Render3D.info().frame !== f0 ? ok() : requestAnimationFrame(w)); requestAnimationFrame(w); }));
// Every run the same picture (the review of the steep lines: they passed or failed by the run): the sim paused, its clock
// put back to the flight's first instant (the clouds' drift, the Sun and the flames' flicker all read it) and the craft
// where they were staged; then what eases over frames brought to rest at once (Render3D._t.still: the camera's lag, the
// view's up, the murk, the cloud field laid out afresh round the craft and its puffs sorted for this eye), the background
// jobs done, and the sharp cloud atlas in (High bakes it behind and swaps it in: flameVis reads it). The particles (trails
// laid while the sim ran) cleared
const home = () => page.evaluate(() => { const F = Flight, h = F._home, v = F.active; F.setPaused(true); F.time = h.t; Object.assign(v, h.P); v.q = { ...h.q }; v.vx = h.v.x; v.vy = h.v.y; v.vz = h.v.z; v.av = { x: 0, y: 0, z: 0 }; FX.clear(); });
const sharp = () => page.waitForFunction(() => { const c = Render3D._t.clouds(); return !c.on || (c.atlas && c.atlas.w >= 1024); }, null, { timeout: 120000 }).then(() => true, () => false);
const steady = async () => {
  await page.evaluate(() => { Flight.time = Flight._home.t; FX.clear(); Render3D._t.still(); }); await drawn();
  await settle(); await page.evaluate(() => Render3D._t.still()); await drawn(); await settle(); await drawn();
};
const frame = async () => { await page.evaluate(() => App.redraw()); await page.waitForTimeout(400); return page.screenshot(); };
const lit = (A, A2, B, box) => page.evaluate(async ([a, a2, bb, box]) => { // (box: only the pixels within box.r of (box.x, box.y))
  const load = (s) => new Promise((done) => { const i = new Image(); i.onload = () => done(i); i.src = 'data:image/png;base64,' + s; });
  const im = await Promise.all([a, a2, bb].map(load)), c = document.createElement('canvas'); c.width = im[0].width; c.height = im[0].height;
  const g = c.getContext('2d'), px = im.map((i) => { g.drawImage(i, 0, 0); return g.getImageData(0, 0, c.width, c.height).data; });
  const d = (x, y, i) => Math.max(Math.abs(x[i] - y[i]), Math.abs(x[i + 1] - y[i + 1]), Math.abs(x[i + 2] - y[i + 2]));
  let n = 0, noise = 0;
  for (let i = 0; i < px[0].length; i += 4) {
    if (box) { const k = i / 4, x = k % c.width, y = (k - x) / c.width; if ((x - box.x) ** 2 + (y - box.y) ** 2 > box.r * box.r) continue; }
    if (d(px[0], px[1], i) > 4) { noise++; continue; } if (d(px[0], px[2], i) > 24) n++;
  }
  return { n, noise };
}, [...[A, A2, B].map((x) => x.toString('base64')), box || null]);
let order = null;
// (the flight's flames against every other see-through thing in its scene: once, with the first jet's afterburner lit)
const orderOf = () => page.evaluate(() => {
    const v = Flight.active, vm = Render3D.meshOf(v), mine = new Set();
    let scene = vm.group; while (scene.parent) scene = scene.parent;
    for (const w of Flight.vessels) { const wm = Render3D.meshOf(w); if (wm) for (const p of w.parts) { const rig = wm.items.get(p); if (rig && rig.plumes) for (const P of rig.plumes) P.g.traverse((o) => { if (o !== P.g && (o.isMesh || o.isSprite)) mine.add(o); }); } } // (every craft's flames: a bandit's are no sheet)
    const fl = [...mine].map((o) => o.renderOrder), sheets = [];
    scene.traverse((o) => { if ((o.isMesh || o.isSprite || o.isPoints) && !mine.has(o) && o.material && o.material.transparent && o.renderOrder < 5) sheets.push(o.renderOrder); });
    return { n: fl.length, lo: Math.min(...fl), hi: Math.max(...fl), sheets: Math.max(...sheets), parts: Math.min(...(() => { const a = []; scene.traverse((o) => { if (o.material && o.material.transparent && o.renderOrder >= 5) a.push(o.renderOrder); }); return a; })()) };
});
const MURK_MAX = 5, FRONT_MIN = 380, EDGE_K = 0.75, GRAZE_BODY = 0.6, STEEP_HID = 0.35;
let steepN = 0;
for (const key of (process.env.ALL ? ['viper', ...LOOKALIKES] : JETS).filter((k) => !ONLY || ONLY.includes(k))) for (const [where, place, VIEWS] of PLACES) {
  await page.evaluate(([key, place]) => {
    App.toBuild(); Builder.loadTemplate(key); store.set('rss.flight', null);
    App.showScene('flight');
    Flight.start(Builder.serialize(), { place });
    const v = Flight.active; Flight._home = { t: Flight.time, P: { x: v.x, y: v.y, z: v.z }, q: { ...v.q }, v: { x: v.vx, y: v.vy, z: v.vz } }; // (where and when the flight starts: every view is taken there, then)
    document.querySelector('#flight-ui').style.visibility = 'hidden';
  }, [key, place]);
  await page.waitForFunction(() => Flight.running && Flight.active && Flight.time > 0.3, null, { timeout: 60000 });
  await page.evaluate(() => { Flight.active.throttle = 1; });
  const ab = await page.waitForFunction(() => Flight.active.parts.some((p) => p.ab > 0.9), null, { timeout: 60000 }).then(() => true, () => false);
  ok(`${key} ${where}: the afterburner lights at full throttle`, ab);
  await home(); // (paused from here on: the afterburner stays lit)
  await sharp();
  if (!order) order = await orderOf();
  for (const [name, yaw, pitch] of VIEWS) {
    await page.evaluate(([yaw, pitch]) => { Render3D.resetCamera(); Render3D.orbitBy(-yaw / 0.006, (pitch - 0.2) / 0.006); }, [yaw, pitch]);
    await steady();
    await flame(true);
    const A = await frame(), A2 = await frame();
    await flame(false);
    const B = await frame();
    await flame(true);
    const r = await lit(A, A2, B), sky = await page.evaluate(() => (Render3D._t.clouds().veil ? 'inside a cloud' : 'clear air'));
    const tag = `${key}-${where.replace(/ /g, '')}-${name}`;
    if (SHOTS) { fs.writeFileSync(path.join(SHOTS, `plumes-${tag}.png`), A); fs.writeFileSync(path.join(SHOTS, `plumes-${tag}-off.png`), B); }
    ok(`${key} ${where}, ${name} (${sky}): the flame lights ${r.n} px (at least ${MIN}; ${r.noise} px unsteady)`, r.n >= MIN);
  }
  await page.evaluate(() => Flight.setPaused(false));
}
// another jet's flame where a cloud hides it (the FS-16 flies; an AI bandit, held, at full throttle, flies with it)
{
  await page.evaluate(() => {
    App.toBuild(); Builder.loadTemplate('fs16'); store.set('rss.flight', null);
    App.showScene('flight');
    Flight.start(Builder.serialize(), { place: { e: 0, z: 0, yaw: 0, air: { alt: 2500, speed: 220 } } });
    const v = Flight.active; Flight._home = { t: Flight.time, P: { x: v.x, y: v.y, z: v.z }, q: { ...v.q }, v: { x: v.vx, y: v.vy, z: v.vz } };
    document.querySelector('#flight-ui').style.visibility = 'hidden';
  });
  await page.waitForFunction(() => Flight.running && Flight.active && Flight.time > 0.3, null, { timeout: 60000 });
  // the bandit (an AI fighter, held: it flies straight) spawned and its afterburner lit, the sim running; then paused for
  // good, back at the start (the clouds laid out round it, as every run has them)
  await page.evaluate(() => { const F = Flight; F.active.throttle = 1; Settings.set('targets', 'hostile'); Combat.S.fighterT = 1e9; const v = F._bandit = Combat.spawnFighter(F); v.ai.hold = true; v.throttle = 1; });
  await page.waitForFunction(() => Flight._bandit.parts.some((p) => p.ab > 0.9) && Render3D.meshOf(Flight._bandit), null, { timeout: 120000 }).catch(() => {});
  await home();
  if (!order) order = await orderOf(); // (ONLY= naming no jet: the FS-16's)
  await sharp(); await steady();
  await page.waitForFunction(() => Render3D._t.clouds().vols > 0 && !Render3D._t.clouds().job, null, { timeout: 60000 });
  // where to put them: 'murk' d m ahead (in the cloud); 'behind' and 'front' a cloud (one whose eye and jets are clear
  // of every cloud, and whose sight line meets no other) between the eye and the bandit, or behind the bandit
  const stage = await page.evaluate(() => {
    const F = Flight, pl = F.active, n = pl.axis(0, 1, 0), vs = Render3D._t.cloudVols(pl.body, F.time);
    const inn = (p, v, m) => ((p.x - v.x) / (v.r * m)) ** 2 + ((p.z - v.z) / (v.r * m)) ** 2 + ((Math.hypot(p.x, p.y) - Math.hypot(v.x, v.y)) / (v.h * m)) ** 2 < 1;
    for (const { C } of vs.map((C) => ({ C, d: Math.hypot(C.x - pl.x, C.y - pl.y, C.z - pl.z) })).sort((a, b) => a.d - b.d)) {
      const at = (k) => ({ x: C.x + n.x * k, y: C.y + n.y * k, z: C.z + n.z * k }), r = C.r;
      const s = { behind: { pl: at(-(r + 250)), bd: at(r + 150) }, front: { pl: at(-(r + 450)), bd: at(-(r + 250)) } };
      if ([s.behind.pl, s.behind.bd, s.front.pl, s.front.bd].some((p) => vs.some((v) => inn(p, v, 1.25)))) continue;
      let other = false;
      for (const v of vs) if (v !== C) for (let k = 0; k <= 40 && !other; k++) { const t = k / 40, a = s.front.pl, b = s.behind.bd; other = inn({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t }, v, 1.25); }
      if (!other) return s;
    }
    return null;
  });
  ok('a cumulus cloud with clear air before and after it is found', !!stage);
  // and two places where the jet is in plain view though a cloud is near the sight line (the second review: the flame
  // went under the clouds and a cloud behind the jet hid it): 'edge', our eye just inside a cloud's edge (the murk at a
  // few per cent) and the bandit 420 m out in clear air; 'graze', the sight line across the top of a cumulus's
  // fly-through ellipsoid (0.8 of its height up, its least depth 0.6-0.95 of the way out), over the puffs' domes. Each
  // with 'clear', the same two jets as far apart, 3 km higher (no cloud near): what the flame and the body light there
  // (chosen by what the puffs hide there, the body against the same view with the puffs not drawn: down 50° and 40° low
  // in a cloud, hidden, where the puffs as a level view sees them (the third review's bug: flameVis's el = 0) call the jet
  // in plain view and its flame shines through, so those two fail it; down 50° low and near the top and up 40°, in plain
  // view, the flame under thin puffs or dimmed; up 25°, hidden. The review after PR #56's cloud fix: the four lines then
  // (25° and 50°, up and down) no longer told the two models apart, up 50° crossing only the empty top of the ellipsoid)
  const STEEP = [[-50, 0, 0], [-40, 0.3, 1], [-50, 0.3, 0], [-50, 0.85, 1], [25, 0, 1], [40, 0, 1]];
  const more = await page.evaluate((STEEP) => {
    const F = Flight, pl = F.active, vs = Render3D._t.cloudVols(pl.body, F.time);
    const up = (C) => { const l = Math.hypot(C.x, C.y); return { x: C.x / l, y: C.y / l, z: 0 }; };
    const m = (p, C) => ((p.x - C.x) / C.r) ** 2 + ((p.z - C.z) / C.r) ** 2 + ((Math.hypot(p.x, p.y) - Math.hypot(C.x, C.y)) / C.h) ** 2;
    const minOn = (a, b, C, n = 60) => { let r = 9; for (let k = 0; k <= n; k++) { const t = k / n; r = Math.min(r, m({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t }, C)); } return r; };
    const lift = (s) => { const u = up(s.pl), k = 3000, f = (p) => ({ x: p.x + u.x * k, y: p.y + u.y * k, z: p.z }); return { pl: f(s.pl), bd: f(s.bd) }; };
    const near = vs.map((C) => ({ C, d: Math.hypot(C.x - pl.x, C.y - pl.y, C.z - pl.z) })).filter((o) => o.d < 8000).sort((a, b) => a.d - b.d).map((o) => o.C);
    let edge = null, graze = null;
    for (const D of near) { for (let a = 0; a < 8; a++) {
      const U = up(D), ex = { x: -U.y, y: U.x, z: 0 }, ang = (a / 8) * 2 * Math.PI, dir = { x: ex.x * Math.cos(ang), y: ex.y * Math.cos(ang), z: Math.sin(ang) };
      const at = (P, k) => ({ x: P.x + dir.x * k, y: P.y + dir.y * k, z: P.z + dir.z * k });
      // (a cloud deep behind the bandit, within 1.5 km, the line to it under that cloud's middle: a flame put under the
      // clouds is lost against it)
      const behind = (B, X) => vs.some((V) => V !== D && V !== X && m(B, V) > 1.2 && minOn(B, at(B, 1500), V, 150) < 0.35);
      if (!edge) {
        const P = at(D, D.r * Math.sqrt(0.94)), B = at(P, 420);
        if (!vs.some((V) => V !== D && (m(P, V) < 1.3 || minOn(P, B, V) < 1.3)) && m(B, D) > 1.3 && behind(B)) edge = { pl: P, bd: B };
      }
      if (!graze) {
        const P = { x: D.x + U.x * 0.8 * D.h, y: D.y + U.y * 0.8 * D.h, z: D.z }, E = at(P, -0.85 * D.r), B = at(P, 0.85 * D.r), mn = minOn(E, B, D);
        if (mn > 0.6 && mn < 0.95 && !vs.some((V) => m(E, V) < 1.1 || m(B, V) < 1.15 || (V !== D && minOn(E, B, V) < 1.3)) && behind(B)) graze = { pl: E, bd: B, mn: +mn.toFixed(2) };
      }
      if (edge && graze) break;
    }
    if (edge && graze) break;
  }
  // steep lines (the third review: flameVis judged the puffs as a level view sees them, so looking down 50° through a
  // cloud's upper part a hidden jet's flame shone through, and looking up 50° a jet in plain view lost its flame): for
  // each [elevation, where the line crosses the cloud's middle (of its half height), which such line], the first lines
  // through a cumulus at that elevation with the eye 250 m and the bandit 120 m outside its ellipsoid 1.6 wider, clear
  // of every other cloud (its body measured against the same view with the puffs not drawn: Render3D.bench.puffs)
  const steep = [];
  for (const [el, ud, nth] of STEEP) {
    let got = 0, hit = null;
    for (const D of near) { if (hit) break; for (let a = 0; a < 8 && !hit; a++) {
      const U = up(D), ex = { x: -U.y, y: U.x, z: 0 }, ang = (a / 8) * 2 * Math.PI, h = { x: ex.x * Math.cos(ang), y: ex.y * Math.cos(ang), z: Math.sin(ang) };
      const e = (el * Math.PI) / 180, dir = { x: h.x * Math.cos(e) + U.x * Math.sin(e), y: h.y * Math.cos(e) + U.y * Math.sin(e), z: h.z * Math.cos(e) };
      const P = { x: D.x + U.x * ud * D.h, y: D.y + U.y * ud * D.h, z: D.z }, at = (k) => ({ x: P.x + dir.x * k, y: P.y + dir.y * k, z: P.z + dir.z * k });
      let k1 = 0; while (m(at(k1), D) < 1.6 * 1.6 && k1 < 5000) k1 += 10; let k0 = 0; while (m(at(k0), D) < 1.6 * 1.6 && k0 > -5000) k0 -= 10;
      const E = at(k0 - 250), B = at(k1 + 120);
      if (vs.some((V) => m(E, V) < 1.3 || m(B, V) < 1.3) || vs.some((V) => V !== D && minOn(E, B, V) < 1.3)) continue;
      if (got++ === nth) { const u = up(E), lf = (p) => ({ x: p.x + u.x * 4000, y: p.y + u.y * 4000, z: p.z }); hit = { el, ud, s: { pl: E, bd: B, el }, up: { pl: lf(E), bd: lf(B), el } }; }
    } }
    if (hit) steep.push(hit);
  }
  return { edge, graze, edgeUp: edge && lift(edge), grazeUp: graze && lift(graze), steep };
  }, STEEP);
  ok('a cloud edge to look out of and a cumulus top to look across are found', !!(more.edge && more.graze), JSON.stringify({ edge: !!more.edge, graze: more.graze && more.graze.mn }));
  ok(`steep lines through a cumulus are found (${more.steep.length} of ${STEEP.length})`, more.steep.length === STEEP.length);
  const views = [['murk', 200], ['murk', 350], ...(stage ? [['front', stage.front], ['behind', stage.behind], ['front', stage.front], ['behind', stage.behind]] : []),
    ...(more.edge ? [['clear', more.edgeUp], ['edge', more.edge]] : []), ...(more.graze ? [['clear', more.grazeUp], ['graze', more.graze]] : []), ...more.steep.map((t) => ['steep', t.s])];
  let ref = null;
  const bandit = (on, what) => page.evaluate(([on, what]) => {
    const v = Flight._bandit, vm = Render3D.meshOf(v);
    if (what === 'flame') { for (const p of v.parts) { const rig = vm.items.get(p); if (rig && rig.plumes) for (const P of rig.plumes) for (const m of P.mats) m.visible = on; } } else vm.group.visible = on;
    App.redraw();
  }, [on, what]);
  for (let i = 0; i < views.length; i++) {
    const [name, at] = views[i];
    await page.evaluate(([name, at]) => {
      const F = Flight, pl = F.active, v = F._bandit; // (paused: the staging is all)
      if (name === 'murk') { const n = pl.axis(0, 1, 0); F._pin = { P: { x: pl.x, y: pl.y, z: pl.z }, B: { x: pl.x + n.x * at, y: pl.y + n.y * at, z: pl.z + n.z * at } }; } else F._pin = { P: at.pl, B: at.bd };
      if (name === 'edge' || name === 'graze' || name === 'clear' || name === 'steep') { // (our jet turned to look along the line to the bandit)
        let dx = at.bd.x - at.pl.x, dy = at.bd.y - at.pl.y, dz = at.bd.z - at.pl.z; const dl = Math.hypot(dx, dy, dz); dx /= dl; dy /= dl; dz /= dl;
        const n0 = pl.axis(0, 1, 0), c = n0.x * dx + n0.y * dy + n0.z * dz, ax = n0.y * dz - n0.z * dy, ay = n0.z * dx - n0.x * dz, az = n0.x * dy - n0.y * dx, sp = Math.hypot(pl.vx, pl.vy, pl.vz);
        if (Math.hypot(ax, ay, az) > 1e-9) pl.q = qnorm(qmul(qaxis(ax, ay, az, Math.acos(Math.max(-1, Math.min(1, c)))), pl.q));
        pl.vx = dx * sp; pl.vy = dy * sp; pl.vz = dz * sp; pl.av = { x: 0, y: 0, z: 0 };
      }
      F._pin.q = { ...pl.q };
      Object.assign(pl, F._pin.P); Object.assign(v, F._pin.B);
      v.q = { ...pl.q }; v.vx = pl.vx; v.vy = pl.vy; v.vz = pl.vz; v.av = { x: 0, y: 0, z: 0 }; v.throttle = 1;
      Render3D.resetCamera();
      if (name === 'murk') Render3D.setSight(false);
      else if (at.el == null) { Render3D.orbitBy(0, -0.2 / 0.006); Render3D.setSight(true, 4); } // (along the nose, zoomed: a jet a kilometre off is a few pixels at 50°)
      else { const P = at.pl, ul = Math.hypot(P.x, P.y), dl = Math.hypot(at.bd.x - P.x, at.bd.y - P.y, at.bd.z - P.z), elv = Math.asin(((at.bd.x - P.x) * P.x + (at.bd.y - P.y) * P.y) / (ul * dl)); Render3D.orbitBy(0, (-0.2 - elv) / 0.006); Render3D.setSight(true, 6); } // (a steep line: the view pitched along it, a little more zoom: 1.5 km off)
    }, [name, at]);
    await steady();
    if (name === 'edge') { // (the eye just inside the edge is the camera's: our jet moved on along the line by the camera's distance behind it, so the camera sits where staged, the murk at a few per cent, the bandit still 420 m from it)
      await page.evaluate(() => {
        const F = Flight, pl = F.active, c = Render3D.gfx().camAt, bp = bodyPos(pl.body, F.time), P = F._pin.P, B = F._pin.B;
        const k = Math.hypot(c.x - bp.x - pl.x, c.y - bp.y - pl.y, c.z - (bp.z || 0) - pl.z), dl = Math.hypot(B.x - P.x, B.y - P.y, B.z - P.z);
        Object.assign(pl, { x: P.x + ((B.x - P.x) / dl) * k, y: P.y + ((B.y - P.y) / dl) * k, z: P.z + ((B.z - P.z) / dl) * k });
      });
      await steady();
    }
    await page.evaluate(() => { // (our own jet and its flame out of the picture, and the HUD's canvases: the target's marks over it)
      for (const c of document.querySelectorAll('canvas')) { let gl = null; try { gl = c.getContext('webgl2') || c.getContext('webgl'); } catch (e) {} if (!gl) c.style.visibility = 'hidden'; }
      const v = Flight.active, vm = Render3D.meshOf(v); vm.group.visible = false;
      for (const p of v.parts) { const rig = vm.items.get(p); if (rig && rig.plumes) for (const P of rig.plumes) for (const m of P.mats) m.visible = false; }
    });
    const A = await frame(), A2 = await frame();
    await bandit(false, 'flame'); const B = await frame(); await bandit(true, 'flame');
    await bandit(false, 'body'); const C = await frame(); await bandit(true, 'body');
    const box = name === 'steep' ? await page.evaluate(() => { const F = Flight, v = F._bandit, bp = bodyPos(v.body, F.time), p = Render3D.project(bp.x + v.x, bp.y + v.y, v.z); return { x: p.x, y: p.y, r: 60 }; }) : null; // (steep: only round the bandit, as the clouds' far shimmer at 6x would swamp it)
    let all = null; // (edge, graze: the flame as drawn were the craft in plain view, against the same picture: what the clouds would leave)
    if (name === 'edge' || name === 'graze' || name === 'steep') {
      await page.evaluate(() => { Render3D.bench.flameAll = true; });
      const X = await frame(); await bandit(false, 'flame'); const Y = await frame(); await bandit(true, 'flame');
      await page.evaluate(() => { Render3D.bench.flameAll = false; App.redraw(); });
      all = await lit(X, X, Y, box); // (the flame flickers: every pixel it lights, unsteady or not, here and below)
    }
    let bare = null; // (steep: the bandit's body in the same view with the puffs not drawn, what they hide of it)
    if (name === 'steep') {
      await page.evaluate(() => { Render3D.bench.puffs = false; App.redraw(); });
      await bandit(false, 'flame'); const P = await frame(); await bandit(false, 'body'); const Q = await frame(); await bandit(true, 'body'); await bandit(true, 'flame');
      await page.evaluate(() => { Render3D.bench.puffs = true; App.redraw(); });
      bare = await lit(P, P, Q, box);
    }
    const jit = name === 'steep' ? await lit(A, A, A2, box) : null, r = await lit(A, name === 'edge' || name === 'graze' || name === 'steep' ? A : A2, B, box), body = await lit(B, B, C, box), info = await page.evaluate(() => {
      const F = Flight, v = F._bandit, vm = Render3D.meshOf(v), o = [];
      for (const p of v.parts) { const rig = vm.items.get(p); if (rig && rig.plumes) for (const P of rig.plumes) P.g.traverse((m) => { if (m !== P.g && (m.isMesh || m.isSprite)) o.push(m.renderOrder); }); }
      const cl = Render3D._t.clouds();
      return { veil: !!cl.veil, murk: cl.veil ? +cl.veil.a.toFixed(3) : 0, vis: Render3D._t.flameVis ? +Render3D._t.flameVis(v, F.time).toFixed(2) : null, d: Math.round(Math.hypot(v.x - F.active.x, v.y - F.active.y, v.z - F.active.z)), lo: Math.min(...o), hi: Math.max(...o) };
    });
    if (SHOTS) { fs.writeFileSync(path.join(SHOTS, `plumes-bandit-${name}-${info.d}.png`), A); fs.writeFileSync(path.join(SHOTS, `plumes-bandit-${name}-${info.d}-off.png`), B); }
    if (name === 'murk') ok(`a bandit ${info.d} m ahead in the cloud (${info.veil ? 'the murk' : 'no murk!'}): its flame lights ${r.n} px (at most ${Math.max(MURK_MAX, body.n)}: ${MURK_MAX} or what its body lights, ${body.n}), drawn at ${info.lo}`, info.veil && r.n <= Math.max(MURK_MAX, body.n) && info.hi < 3.5);
    else if (i >= 4 && name === 'behind') ok(`a bandit ${info.d} m off behind a cloud, from clear air: its flame lights ${r.n} px (none; its body ${body.n}), drawn at ${info.lo} (before the puffs)`, !info.veil && r.n <= 1 && info.hi < 3);
    else if (name === 'front' && i >= 4) ok(`a bandit ${info.d} m off with a cloud behind it: its flame lights ${r.n} px (at least ${FRONT_MIN}), drawn at ${info.lo} (after the puffs)`, !info.veil && r.n >= FRONT_MIN && info.lo > 4);
    else if (name === 'clear') ref = { flame: r.n, body: body.n, veil: info.veil };
    else if (name === 'edge') ok(`a bandit ${info.d} m off in clear air, a cloud behind it, seen from just inside a cloud's edge (the murk at ${info.murk}): its flame drawn at ${info.lo} (at least 4.5: after the murk and the puffs), dimmed to ${info.vis}, lights ${r.n} px (at least ${EDGE_K} of the ${all && all.n} it lights drawn as in plain view)`,
      info.veil && info.murk < 0.3 && info.lo > 4 && !!all && r.n >= EDGE_K * all.n);
    else if (name === 'graze') { // (in plain view: its body lights at least GRAZE_BODY of what it lights in clear air; else hidden or half hidden)
      const shown = !!ref && body.n >= GRAZE_BODY * ref.body;
      ok(`a bandit ${info.d} m off seen across the top of a cumulus's ellipsoid (least depth ${more.graze.mn}), a cloud behind it: its body lights ${body.n} px (${ref && ref.body} in clear air): ${shown ? `in plain view, so its flame (drawn at ${info.lo}, flameVis ${info.vis}) lights ${r.n} px, at least ${EDGE_K} of the ${all && all.n} it lights drawn as in plain view` : `hidden, so its flame lights ${r.n} px (at most ${MURK_MAX} or what its body does)`}`,
        !!ref && !ref.veil && !info.veil && !!all && (shown ? info.lo > 4 && r.n >= EDGE_K * all.n : r.n <= Math.max(MURK_MAX, body.n)));
    }
    else if (name === 'steep') { // (its body against the same view with the puffs not drawn: mostly seen, its flame after the puffs and bright; mostly hidden, its flame no brighter than its body; between, either)
      const st = more.steep[steepN++], k = bare && bare.n >= 8 ? body.n / bare.n : null, shown = k != null && k >= GRAZE_BODY, hidden = k != null && k <= STEEP_HID;
      ok(`a bandit ${info.d} m off on a line ${st.el > 0 ? 'up' : 'down'} ${Math.abs(st.el)}° through a cumulus (${st.ud} of its half height up its middle): its body lights ${body.n} px (${bare && bare.n} with the puffs not drawn; ${jit && jit.n} px unsteady): ${shown ? `in plain view, so its flame lights ${r.n} px, at least ${EDGE_K} of the ${all && all.n} it lights drawn as in plain view (one frame each, it flickers; drawn at ${info.lo}, flameVis ${info.vis}: under the puffs a flame is covered as its body is)` : hidden ? `hidden, so its flame is drawn under the puffs (at ${info.lo}, flameVis ${info.vis}), which cover it as they cover its body (it lights ${r.n} px: a bright flame shows a little through a thin puff a dim body doesn't)` : `half hidden: its flame (drawn at ${info.lo}, flameVis ${info.vis}) lights ${r.n} px, no more than drawn as in plain view (${all && all.n}) and its body allow`}`,
        k != null && !info.veil && !!all && (shown ? r.n >= EDGE_K * all.n : hidden ? info.hi < 3 : r.n <= Math.max(MURK_MAX, all.n, body.n)));
    }
  }
  await page.evaluate(() => { Render3D.setSight(false); Flight.setPaused(false); for (const c of document.querySelectorAll('canvas')) c.style.visibility = ''; });
}
ok(`each flame's ${order && order.n} meshes are drawn after every see-through sheet (last at ${order && order.sheets}) and before the particles (${order && order.parts}): at ${order && order.lo}`,
  !!order && order.n > 0 && order.lo === order.hi && order.lo > order.sheets && order.hi < order.parts);
ok('no errors in the page', !errs.length, errs.slice(0, 3).join(' | ') || undefined);
await b.close(); srv.close();
ok.done();
