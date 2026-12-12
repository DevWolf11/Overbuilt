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
const frame = async () => { await page.evaluate(() => App.redraw()); await page.waitForTimeout(400); return page.screenshot(); };
const lit = (A, A2, B) => page.evaluate(async ([a, a2, bb]) => {
  const load = (s) => new Promise((done) => { const i = new Image(); i.onload = () => done(i); i.src = 'data:image/png;base64,' + s; });
  const im = await Promise.all([a, a2, bb].map(load)), c = document.createElement('canvas'); c.width = im[0].width; c.height = im[0].height;
  const g = c.getContext('2d'), px = im.map((i) => { g.drawImage(i, 0, 0); return g.getImageData(0, 0, c.width, c.height).data; });
  const d = (x, y, i) => Math.max(Math.abs(x[i] - y[i]), Math.abs(x[i + 1] - y[i + 1]), Math.abs(x[i + 2] - y[i + 2]));
  let n = 0, noise = 0;
  for (let i = 0; i < px[0].length; i += 4) { if (d(px[0], px[1], i) > 4) { noise++; continue; } if (d(px[0], px[2], i) > 24) n++; }
  return { n, noise };
}, [A, A2, B].map((x) => x.toString('base64')));
let order = null;
const MURK_MAX = 5, FRONT_MIN = 380;
for (const key of (process.env.ALL ? ['viper', ...LOOKALIKES] : JETS).filter((k) => !ONLY || ONLY.includes(k))) for (const [where, place, VIEWS] of PLACES) {
  await page.evaluate(([key, place]) => {
    App.toBuild(); Builder.loadTemplate(key); store.set('rss.flight', null);
    App.showScene('flight');
    Flight.start(Builder.serialize(), { place });
    document.querySelector('#flight-ui').style.visibility = 'hidden';
  }, [key, place]);
  await page.waitForFunction(() => Flight.running && Flight.active && Flight.time > 0.3, null, { timeout: 60000 });
  await page.evaluate(() => { Flight.active.throttle = 1; });
  const ab = await page.waitForFunction(() => Flight.active.parts.some((p) => p.ab > 0.9), null, { timeout: 60000 }).then(() => true, () => false);
  ok(`${key} ${where}: the afterburner lights at full throttle`, ab);
  if (!order) order = await page.evaluate(() => {
    const v = Flight.active, vm = Render3D.meshOf(v), mine = new Set();
    let scene = vm.group; while (scene.parent) scene = scene.parent;
    for (const p of v.parts) { const rig = vm.items.get(p); if (rig && rig.plumes) for (const P of rig.plumes) P.g.traverse((o) => { if (o !== P.g && (o.isMesh || o.isSprite)) mine.add(o); }); }
    const fl = [...mine].map((o) => o.renderOrder), sheets = [];
    scene.traverse((o) => { if ((o.isMesh || o.isSprite || o.isPoints) && !mine.has(o) && o.material && o.material.transparent && o.renderOrder < 5) sheets.push(o.renderOrder); });
    return { n: fl.length, lo: Math.min(...fl), hi: Math.max(...fl), sheets: Math.max(...sheets), parts: Math.min(...(() => { const a = []; scene.traverse((o) => { if (o.material && o.material.transparent && o.renderOrder >= 5) a.push(o.renderOrder); }); return a; })()) };
  });
  for (const [name, yaw, pitch] of VIEWS) {
    await page.evaluate(([yaw, pitch]) => { Flight.setPaused(false); Flight.active.throttle = 1; Render3D.resetCamera(); Render3D.orbitBy(-yaw / 0.006, (pitch - 0.2) / 0.006); }, [yaw, pitch]);
    const t0 = await page.evaluate(() => Flight.time);
    await page.waitForFunction((t0) => Flight.time > t0 + 0.6, t0, { timeout: 120000 });
    await page.evaluate(() => Flight.setPaused(true));
    await settle();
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
    document.querySelector('#flight-ui').style.visibility = 'hidden';
  });
  await page.waitForFunction(() => Flight.running && Flight.active && Flight.time > 0.3 && Render3D._t.clouds().vols > 0 && !Render3D._t.clouds().job, null, { timeout: 60000 });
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
  const views = [['murk', 200], ['murk', 350], ...(stage ? [['front', stage.front], ['behind', stage.behind], ['front', stage.front], ['behind', stage.behind]] : [])];
  const bandit = (on, what) => page.evaluate(([on, what]) => {
    const v = Flight._bandit, vm = Render3D.meshOf(v);
    if (what === 'flame') { for (const p of v.parts) { const rig = vm.items.get(p); if (rig && rig.plumes) for (const P of rig.plumes) for (const m of P.mats) m.visible = on; } } else vm.group.visible = on;
    App.redraw();
  }, [on, what]);
  for (let i = 0; i < views.length; i++) {
    const [name, at] = views[i];
    await page.evaluate(([name, at]) => {
      Flight.setPaused(false);
      const F = Flight, pl = F.active; pl.throttle = 1;
      let v = F._bandit;
      if (!v) { Settings.set('targets', 'hostile'); Combat.S.fighterT = 1e9; v = F._bandit = Combat.spawnFighter(F); v.ai.hold = true; }
      if (name === 'murk') { const n = pl.axis(0, 1, 0); F._pin = { P: { x: pl.x, y: pl.y, z: pl.z }, B: { x: pl.x + n.x * at, y: pl.y + n.y * at, z: pl.z + n.z * at } }; } else F._pin = { P: at.pl, B: at.bd };
      Object.assign(pl, F._pin.P); Object.assign(v, F._pin.B);
      v.q = { ...pl.q }; v.vx = pl.vx; v.vy = pl.vy; v.vz = pl.vz; v.av = { x: 0, y: 0, z: 0 }; v.throttle = 1;
      Render3D.resetCamera();
      if (name !== 'murk') { Render3D.orbitBy(0, -0.2 / 0.006); Render3D.setSight(true, 4); } else Render3D.setSight(false); // (along the nose, zoomed: a jet a kilometre off is a few pixels at 50°)
    }, [name, at]);
    await page.waitForFunction(() => Flight._bandit.parts.some((p) => p.ab > 0.9) && Render3D.meshOf(Flight._bandit), null, { timeout: 120000 }).catch(() => {});
    await page.evaluate(() => { const F = Flight; Object.assign(F.active, F._pin.P); Object.assign(F._bandit, F._pin.B); }); // (back where staged)
    const t0 = await page.evaluate(() => Flight.time);
    await page.waitForFunction((t0) => Flight.time > t0 + 0.3, t0, { timeout: 120000 });
    await page.evaluate(() => Flight.setPaused(true));
    await settle();
    await page.evaluate(() => { // (our own jet and its flame out of the picture, and the HUD's canvases: the target's marks over it)
      for (const c of document.querySelectorAll('canvas')) { let gl = null; try { gl = c.getContext('webgl2') || c.getContext('webgl'); } catch (e) {} if (!gl) c.style.visibility = 'hidden'; }
      const v = Flight.active, vm = Render3D.meshOf(v); vm.group.visible = false;
      for (const p of v.parts) { const rig = vm.items.get(p); if (rig && rig.plumes) for (const P of rig.plumes) for (const m of P.mats) m.visible = false; }
    });
    const A = await frame(), A2 = await frame();
    await bandit(false, 'flame'); const B = await frame(); await bandit(true, 'flame');
    await bandit(false, 'body'); const C = await frame(); await bandit(true, 'body');
    const r = await lit(A, A2, B), body = await lit(B, B, C), info = await page.evaluate(() => {
      const F = Flight, v = F._bandit, vm = Render3D.meshOf(v), o = [];
      for (const p of v.parts) { const rig = vm.items.get(p); if (rig && rig.plumes) for (const P of rig.plumes) P.g.traverse((m) => { if (m !== P.g && (m.isMesh || m.isSprite)) o.push(m.renderOrder); }); }
      return { veil: !!Render3D._t.clouds().veil, d: Math.round(Math.hypot(v.x - F.active.x, v.y - F.active.y, v.z - F.active.z)), lo: Math.min(...o), hi: Math.max(...o) };
    });
    if (SHOTS) { fs.writeFileSync(path.join(SHOTS, `plumes-bandit-${name}-${info.d}.png`), A); fs.writeFileSync(path.join(SHOTS, `plumes-bandit-${name}-${info.d}-off.png`), B); }
    if (name === 'murk') ok(`a bandit ${info.d} m ahead in the cloud (${info.veil ? 'the murk' : 'no murk!'}): its flame lights ${r.n} px (at most ${Math.max(MURK_MAX, body.n)}: ${MURK_MAX} or what its body lights, ${body.n}), drawn at ${info.lo}`, info.veil && r.n <= Math.max(MURK_MAX, body.n) && info.hi < 3.5);
    else if (i >= 4 && name === 'behind') ok(`a bandit ${info.d} m off behind a cloud, from clear air: its flame lights ${r.n} px (none; its body ${body.n}), drawn at ${info.lo} (before the puffs)`, !info.veil && r.n <= 1 && info.hi < 3);
    else if (i >= 4) ok(`a bandit ${info.d} m off with a cloud behind it: its flame lights ${r.n} px (at least ${FRONT_MIN}), drawn at ${info.lo} (after the puffs)`, !info.veil && r.n >= FRONT_MIN && info.lo > 4);
  }
  await page.evaluate(() => { Render3D.setSight(false); Flight.setPaused(false); for (const c of document.querySelectorAll('canvas')) c.style.visibility = ''; });
}
ok(`each flame's ${order && order.n} meshes are drawn after every see-through sheet (last at ${order && order.sheets}) and before the particles (${order && order.parts}): at ${order && order.lo}`,
  !!order && order.n > 0 && order.lo === order.hi && order.lo > order.sheets && order.hi < order.parts);
ok('no errors in the page', !errs.length, errs.slice(0, 3).join(' | ') || undefined);
await b.close(); srv.close();
ok.done();
