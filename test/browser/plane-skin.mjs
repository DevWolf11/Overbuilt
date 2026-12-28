// The planes' skins (parts3d.js: AF, afSkin, afWing; handbook §0.3) in the page:
//   node test/browser/plane-skin.mjs              the checks (a minute or two):
//     1  every stock plane's and look-alike jet's body (lofted, us4 and us5 bodies and their fins) wears its skin: its 3D
//        texture differs from the plain paint's; how long the skins took to paint (logged, within a budget)
//     2  every other part's texture is byte for byte what it was (the skin is the airframes' alone)
//     3  the same texture painted twice is identical (no Math.random, no clock), in its own paint and a camouflage
//     4  every airframe wing wears its panel lines (the lines' vertices put in); every other wing's geometry is
//        identical with the skins on and off
//     5  every stock plane and jet built in the hangar with no console error
//   node test/browser/plane-skin.mjs --shots <dir> [--planes mustang,jumbo]: each close up in the hangar, skin on and off
import { launch, serve, watch, openGame, checks } from '../lib/browser.mjs';
import path from 'node:path';
import fs from 'node:fs';
const A = process.argv.slice(2), arg = (k) => { const i = A.indexOf(k); return i >= 0 ? A[i + 1] : null; };
const SHOTS = arg('--shots');
const srv = await serve(), b = await launch();
const page = await (await b.newContext({ viewport: { width: 1100, height: 700 } })).newPage();
const errs = [];
watch(page, errs);
await openGame(page, srv.url, { build3d: true, quality: 'high' }, { classic: false });
const ev = (f, a) => page.evaluate(f, a);
await ev(() => { App.showScene('build'); Builder.loadTemplate('mustang'); Render3D.renderBuilder(Builder, 0.1, true); });
const PLANES = await ev(() => Object.keys(TEMPLATES).filter((k) => TEMPLATES[k].kind === 'plane'));

if (SHOTS) {
  fs.mkdirSync(SHOTS, { recursive: true });
  const keys = arg('--planes') ? arg('--planes').split(',') : PLANES;
  for (const on of [false, true]) { // (each in a page of its own: the models and textures are cached as first built)
    await openGame(page, srv.url, { build3d: true, quality: 'high' }, { classic: false });
    await ev((on) => { Parts3D.planeSkin = on; App.showScene('build'); }, on);
    for (const k of keys) {
    await ev(([k, on]) => {
      let st = document.getElementById('__look'); if (!st) { st = document.createElement('style'); st.id = '__look'; document.head.appendChild(st); }
      st.textContent = '#build-ui{display:none!important} #toast, .toast{display:none!important}';
      Builder.viewArea = function () { return { w: innerWidth, h: innerHeight, cx: innerWidth / 2, cy: innerHeight / 2 }; };
      Builder.loadTemplate(k); Builder.xray = false; Builder.fitView();
      const fr = (n) => { for (let i = 0; i < n; i++) Render3D.renderBuilder(Builder, 0.1, true); };
      Render3D.renderBuilder(Builder, 0.1, true); Render3D.resetCamera(true); fr(8);
      Builder.fitView(); Builder.cam.scale *= 1.4;
      Render3D.resetCamera(true); Render3D.orbitBy((0.5 - 0.3) / 0.006, (0.3 - 0.16) / 0.006); fr(24);
    }, [k, on]);
    await page.screenshot({ path: path.join(SHOTS, `${k}-${on ? 'skin' : 'plain'}.png`) });
    }
  }
  await ev(() => { Parts3D.planeSkin = true; });
  await b.close(); srv.close();
  process.exit(0);
}

const ok = checks('plane skins');

// 1. the airframes' bodies wear their skins
let r = await ev(() => {
  const air = (k) => /^(ru|us4|us5)/.test(k) || hasOwn(PLANE_PARTS, k), body = (d) => d.shape === 'ruLoft' || d.body3d === 'ruLoft' || d.shape === 'us4body' || d.shape === 'us5body' || d.ruFin;
  const keys = Object.keys(PARTS).filter((k) => air(k) && body(PARTS[k])), same = [], ms = [];
  for (const k of keys) {
    Parts3D.planeSkin = false; const a = Parts3D._afPaint(k).toDataURL();
    Parts3D.planeSkin = true; const t = performance.now(), c = Parts3D._afPaint(k); ms.push(performance.now() - t);
    if (c.toDataURL() === a) same.push(k);
  }
  return { n: keys.length, same, total: ms.reduce((x, y) => x + y, 0), max: Math.max(...ms) };
});
console.log(`   ${r.n} airframe bodies and fins painted with their skins in ${r.total.toFixed(0)} ms (the slowest ${r.max.toFixed(1)} ms)`);
ok('every stock plane\'s and jet\'s body and fin wears its skin', r.n > 90 && !r.same.length, r.same.join(' '));
ok('a skin paints within its budget (40 ms the texture at most)', r.max < 40, r.max.toFixed(1));

// 2. every other part's texture as it was
r = await ev(() => {
  const air = (k) => /^(ru|us4|us5)/.test(k) || hasOwn(PLANE_PARTS, k), keys = Object.keys(PARTS).filter((k) => !air(k) && !PARTS[k].gv && !PARTS[k].ship), diff = [];
  for (const k of keys) { Parts3D.planeSkin = false; const a = Parts3D._afPaint(k).toDataURL(); Parts3D.planeSkin = true; if (Parts3D._afPaint(k).toDataURL() !== a) diff.push(k); }
  return { n: keys.length, diff };
});
ok(`every other part's texture byte for byte as it was (${r.n} parts)`, r.n > 100 && !r.diff.length, r.diff.join(' '));

// 3. deterministic, in its own paint and in a camouflage
r = await ev(() => {
  const bad = [];
  for (const [k, sk] of [['mstPit', null], ['camAft', null], ['jbBody', null], ['ruBody27', null], ['us4f16Body', null], ['hnAft', 'woodland'], ['ruNose29', 'ruSplinter'], ['us5Aft35', null]]) {
    const s = sk && cleanSkin(sk, PARTS[k]) ? sk : null, a = Parts3D._afPaint(k, s).toDataURL(), c = Parts3D._afPaint(k, s).toDataURL();
    if (a !== c) bad.push(k + (s ? ':' + s : ''));
  }
  return bad;
});
ok('a skin is the same every time it is painted (in its own paint and in a camouflage)', !r.length, r.join(' '));

// 4. the wings
r = await ev(() => {
  const air = (k) => /^(ru|us4|us5)/.test(k) || hasOwn(PLANE_PARTS, k), wing = (d) => d.shape === 'wing' || d.shape === 'elevator' || d.shape === 'biplane';
  const keys = Object.keys(PARTS).filter((k) => wing(PARTS[k]) && !PARTS[k].gv), lined = [], plain = [], moved = [];
  for (const k of keys) {
    Parts3D.planeSkin = false; const a = Parts3D._afGeo(k); Parts3D.planeSkin = true; const c = Parts3D._afGeo(k);
    if (air(k)) { if (c.v > a.v) lined.push(k); else if (c.v === a.v && c.c === a.c) plain.push(k); else moved.push(k); }
    else if (c.v !== a.v || c.c !== a.c || c.p !== a.p) moved.push(k);
  }
  return { n: keys.length, lined, plain, moved };
});
console.log(`   wings with panel lines: ${r.lined.length}; airframe wings left plain: ${r.plain.join(' ') || 'none'}`);
ok('every airframe wing wears panel lines', r.lined.length > 40 && !r.plain.length, `${r.lined.length} lined; plain: ${r.plain.join(' ')}`);
ok('every other wing\'s geometry identical with the skins on and off', !r.moved.length, 'moved: ' + r.moved.join(' '));

// 5. every stock plane and jet in the hangar
r = await ev((keys) => {
  const bad = [];
  for (const k of keys) { try { Builder.loadTemplate(k); for (let i = 0; i < 3; i++) Render3D.renderBuilder(Builder, 0.1, true); } catch (e) { bad.push(k + ': ' + e.message); } }
  return bad;
}, PLANES);
ok(`every stock plane and jet built in the hangar (${PLANES.length})`, !r.length, r.join(' | '));
ok('no console errors', !errs.length, errs.slice(0, 5).join(' | '));
await b.close(); srv.close();
ok.done();
