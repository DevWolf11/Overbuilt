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
ok(`each flame's ${order && order.n} meshes are drawn after every see-through sheet (last at ${order && order.sheets}) and before the particles (${order && order.parts}): at ${order && order.lo}`,
  !!order && order.n > 0 && order.lo === order.hi && order.lo > order.sheets && order.hi < order.parts);
ok('no errors in the page', !errs.length, errs.slice(0, 3).join(' | ') || undefined);
await b.close(); srv.close();
ok.done();
