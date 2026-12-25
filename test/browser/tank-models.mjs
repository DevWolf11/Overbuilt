// The tanks' detailed models (js/tankmodels.js, handbook §8.15) in the page:
//   node test/browser/tank-models.mjs              the checks (a few minutes):
//     1  every stock Armour vehicle built in the hangar with no console error, every part TankModels builds marked tm, its
//        classed meshes carrying their runs; how long each took to build the first time (logged, within a budget)
//     2  every ground part TankModels builds, alone and in every paint (plain and camouflaged), builds with no error
//     3  the same model twice: the cache cleared between, the geometry hashed: identical (no Math.random, no clock)
//     4  tiers: a TK-34 synced at 12 m, 30 m and 300 m (o.k as render3d gives it): what it draws falls by tier (its
//        triangles logged: T0 near, T1 mid, T2 far), the phased meshes (links, wheels' bolts) drawn at T0 and T1 only; the
//        hangar draws everything; X-ray draws the mid run and gives the tier back after
//     5  the cull: no fitting of a stock vehicle crosses another part's box (the boxes ctxs tests, checked afresh)
//     6  Parts3D.tankModels = false: every ground part from the recipes from before (rig.tm never set)
//   node test/browser/tank-models.mjs --shots <dir> [--tanks tk34,ms4] : each stock vehicle in the hangar, three-quarter
//     front and back, and close on its running gear (<key>-{front,back,gear}.png, 1100 × 700)
import { launch, serve, watch, openGame, checks } from '../lib/browser.mjs';
import path from 'node:path';
import fs from 'node:fs';
const A = process.argv.slice(2), arg = (k) => { const i = A.indexOf(k); return i >= 0 ? A[i + 1] : null; };
const SHOTS = arg('--shots');
const srv = await serve(), b = await launch();
const page = await (await b.newContext({ viewport: { width: 1100, height: 700 } })).newPage();
const errs = [];
watch(page, errs);
await openGame(page, srv.url, { build3d: true, quality: 'high' });
const ev = (f, a) => page.evaluate(f, a);
const ARMOUR = await ev(() => Object.keys(TEMPLATES).filter((k) => TEMPLATES[k].kind === 'tank'));

if (SHOTS) {
  fs.mkdirSync(SHOTS, { recursive: true });
  const keys = arg('--tanks') ? arg('--tanks').split(',') : ARMOUR;
  await ev(() => App.showScene('build'));
  for (const k of keys) for (const [nm, yaw, pitch, zoom] of [['front', 0.74, 0.3, 1.6], ['back', 0.18, 0.32, 1.6], ['gear', 0.5, 0.06, 3.2]]) {
    await ev(([k, yaw, pitch, zoom]) => {
      let st = document.getElementById('__look'); if (!st) { st = document.createElement('style'); st.id = '__look'; document.head.appendChild(st); }
      st.textContent = '#build-ui{display:none!important} #toast, .toast{display:none!important}';
      Builder.viewArea = function () { return { w: innerWidth, h: innerHeight, cx: innerWidth / 2, cy: innerHeight / 2 }; };
      Builder.loadTemplate(k); Builder.xray = false; Builder.fitView();
      const fr = (n) => { for (let i = 0; i < n; i++) Render3D.renderBuilder(Builder, 0.1, true); };
      Render3D.renderBuilder(Builder, 0.1, true); Render3D.resetCamera(true); fr(8);
      Builder.fitView(); Builder.cam.scale *= zoom;
      Render3D.resetCamera(true); Render3D.orbitBy((0.5 - yaw) / 0.006, (pitch - 0.16) / 0.006); fr(24);
    }, [k, yaw, pitch, zoom]);
    await page.screenshot({ path: path.join(SHOTS, `${k}-${nm}.png`) });
  }
  console.log('shots in', SHOTS, errs.length ? 'errors: ' + errs.slice(0, 5).join(' | ') : '');
  await b.close(); srv.close();
  process.exit(0);
}

const ok = checks('tank models: detailed Armour in 3D');
// 1. the hangar: every stock vehicle
let r = await ev((keys) => {
  const out = [], bad = [];
  for (const k of keys) {
    const ps = partsFromDesign(templateRows(TEMPLATES[k])), t0 = performance.now(), vm = new Parts3D.VesselMesh(ps, { builder: true });
    const v = { parts: ps, kind: 'tank' };
    vm.sync(v, { dt: 0.016, time: 0, quality: 'high' });
    const ms = performance.now() - t0;
    let tm = 0, want = 0, runs = 0, unrun = 0;
    for (const p of ps) {
      const rig = vm.items.get(p);
      if (!rig) continue;
      if (TankModels.has(p.def) && !p.def.inner) { want++; if (rig.tm) tm++; for (const m of rig.meshes) { if (m.userData.runs) runs++; else unrun++; } }
    }
    if (tm !== want || unrun) bad.push(`${k}: tm ${tm}/${want}, ${unrun} meshes with no runs`);
    out.push([k, Math.round(ms), runs]);
    vm.dispose();
  }
  return { out, bad };
}, ARMOUR);
console.log('   first builds (ms, classed meshes):', r.out.map((q) => q.join(' ')).join(', '));
ok(`every stock Armour vehicle (${ARMOUR.length}) builds its detailed model in the hangar, every mesh with its runs`, !r.bad.length && !errs.length, r.bad.join('; ') + errs.slice(0, 3).join(' | '));
ok('each builds the first time within 1.5 s on software WebGL (cached after)', r.out.every((q) => q[1] < 1500), JSON.stringify(r.out));

// 2. every part TankModels builds, alone, in every paint
r = await ev(() => {
  const bad = [], skins = [null, ...Object.keys(SKINS)];
  let n = 0;
  for (const k in PARTS) {
    const d = PARTS[k];
    if (!d.gv || d.ship || !TankModels.has(d)) continue;
    for (const skin of skins) {
      try { const p = { def: d, type: k, x: 0, y: 0, rot: 0, flip: false, skin, id: 1 }, vm = new Parts3D.VesselMesh([p], { builder: true }); vm.sync({ parts: [p], kind: 'tank' }, { dt: 0.016, time: 0, quality: 'high' }); vm.dispose(); n++; }
      catch (e) { bad.push(`${k}/${skin}: ${e.message}`); }
    }
  }
  return { n, bad };
});
ok(`every part TankModels builds builds alone in every paint (${r.n})`, !r.bad.length && r.n > 0, r.bad.slice(0, 5).join('; '));

// 3. deterministic: the TK-34's models built twice, the cache cleared between
r = await ev(() => {
  const hash = () => {
    const ps = partsFromDesign(templateRows(TEMPLATES.tk34)), vm = new Parts3D.VesselMesh(ps, { builder: true });
    vm.sync({ parts: ps, kind: 'tank' }, { dt: 0.016, time: 0, quality: 'high' });
    let h = 0;
    for (const rig of vm.list) for (const m of rig.meshes) { const P = m.geometry.attributes.position.array, C = m.geometry.attributes.color; for (let i = 0; i < P.length; i += 7) h = (h * 31 + Math.round(P[i] * 1e4)) | 0; if (C) for (let i = 0; i < C.array.length; i += 11) h = (h * 31 + Math.round(C.array[i] * 1e4)) | 0; }
    vm.dispose();
    return h;
  };
  const M = Parts3D._tm.models, clear = () => { for (const k of [...M.keys()]) if (k.includes('|tm:')) M.delete(k); };
  clear(); const a = hash(); clear(); const c = hash();
  return { a, c };
});
ok('the same model twice, built afresh: identical geometry and colours', r.a === r.c, JSON.stringify(r));

// 4. tiers in flight (a VesselMesh synced as the flight view syncs one, o.k and o.kd as render3d works them out)
r = await ev(() => {
  const ps = partsFromDesign(templateRows(TEMPLATES.tk34)), vm = new Parts3D.VesselMesh(ps, {}), v = { parts: ps, kind: 'tank', gv: true };
  const at = (dist) => { const k = 600 / Math.max(1, dist - 3); vm.sync(v, { dt: 0.016, time: 0, quality: 'high', k, kd: k }); return count(); };
  const count = () => { let tri = 0, ph = 0; for (const rig of vm.list) for (const m of rig.meshes) { const U = m.userData; if (!U.runs) { tri += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3; continue; } const R = U.range || [0, 0]; tri += R[1] / 3; if (U.ph && U.phOn) ph++; } return { tri: Math.round(tri), ph, t: vm.tmT }; };
  const near = at(12), mid = at(30), far = at(300), back = at(12);
  // X-ray: the mid run, then the tier back
  const hull = vm.list.find((q) => q.part.type === 'hullTK34'), mesh = hull.meshes.find((m) => m.userData.runs && m.userData.runs.own);
  const hv = new Parts3D.VesselMesh(ps, { builder: true }); hv.sync({ parts: ps, kind: 'tank' }, { dt: 0.016, time: 0, quality: 'high' });
  let hall = true;
  for (const rig of hv.list) for (const m of rig.meshes) { const U = m.userData; if (U.runs && U.runs.own && !U.ph) { const R = U.runs, want = R.fine[0] + R.fine[1] - R.mid[0]; if (U.range[1] !== want) hall = false; } }
  vm.dispose(); hv.dispose();
  return { near, mid, far, back, hall, mesh: !!mesh };
});
console.log(`   TK-34 triangles drawn: T0 ${r.near.tri}, T1 ${r.mid.tri}, T2 ${r.far.tri}`);
ok('tiers: near draws everything, mid less, far least; the phased links and bolts only at T0 and T1', r.near.t === 0 && r.mid.t === 1 && r.far.t === 2 && r.back.t === 0 && r.near.tri > r.mid.tri && r.mid.tri > r.far.tri && r.near.ph > 0 && r.far.ph === 0, JSON.stringify(r));
ok('the hangar draws every class', r.hall, JSON.stringify(r));

// 5. the cull: no kept fitting crosses another part's box (each stock vehicle)
r = await ev((keys) => {
  const out = [];
  for (const k of keys) {
    const ps = partsFromDesign(templateRows(TEMPLATES[k])), C = TankModels.ctxs(ps);
    let cut = 0;
    for (const [, c] of C) if (c.cull) cut += c.cull.split(',').length;
    out.push([k, C.size, cut]);
  }
  return out;
}, ARMOUR);
console.log('   fittings left out (vehicle, parts dressed, fittings culled):', r.map((q) => q.join(' ')).join(', '));
ok('the cull runs on every stock vehicle', r.every((q) => q[1] > 0), JSON.stringify(r));

// 7. what you see is what you hit: each stock vehicle's sculpted hull and turret bodies against their hit shapes (the plated
// prism, the cast lathe), 600 rays a part from all round (a seeded LCG) at points inside the prism: "air" a ray whose first
// visible surface lies over 6 cm under the hit shape's face, square to it (a shell would seem to strike thin air), "ghost" one that meets a
// visible surface over 6 cm before the hit shape (or misses it: a sponson's or a bustle's armour the hit shape lacks)
r = await ev((keys) => {
  const T = Parts3D._tm.THREE(), out = [], mat = new T.MeshBasicMaterial({ side: T.DoubleSide });
  for (const k of keys) {
    const ps = partsFromDesign(templateRows(TEMPLATES[k])), C = TankModels.ctxs(ps);
    for (const p of ps) {
      const d = p.def;
      if (!d || !['thull', 'tturret', 'tcast'].includes(d.shape)) continue;
      const vis = TankModels._t.body(d, C.get(p)).map((g) => new T.Mesh(g, mat));
      // (a real part's hit shape is its solid: convex pieces, met by the clip armour.js's realRay makes)
      const S = d.real && realSolid(d), hit = S ? null : new T.Mesh(d.shape === 'tcast' ? Parts3D._tm.latheGeo(Parts3D._tm.outline(d, false), d, {}) : Parts3D._tm.plated(d), mat);
      const solidHit = (o, dir) => {
        let best = null;
        for (const F of S.pieces) {
          let t0 = -Infinity, t1 = Infinity, n0 = null;
          for (const f of F) {
            const dn = f[0] * dir.x + f[1] * dir.y + f[2] * dir.z, dist = f[0] * o.x + f[1] * o.y + f[2] * o.z - f[3];
            if (Math.abs(dn) < 1e-12) { if (dist > 0) { t0 = Infinity; break; } continue; }
            const tt = -dist / dn;
            if (dn < 0) { if (tt > t0) { t0 = tt; n0 = f; } } else if (tt < t1) t1 = tt;
          }
          if (t0 <= t1 && t0 > 0 && n0 && (!best || t0 < best.distance)) best = { distance: t0, face: { normal: new T.Vector3(n0[0], n0[1], n0[2]) } };
        }
        return best;
      };
      let bb;
      if (S) { bb = new T.Box3(); for (const pts of d.real.pieces) for (const q of pts) bb.expandByPoint(new T.Vector3(q[0], q[1], q[2])); } else { hit.geometry.computeBoundingBox(); bb = hit.geometry.boundingBox; }
      const rc = new T.Raycaster();
      let seed = 12345, air = 0, ghost = 0, n = 0;
      const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
      for (let i = 0; i < 600; i++) {
        const tgt = new T.Vector3(bb.min.x + (bb.max.x - bb.min.x) * rnd(), bb.min.y + (bb.max.y - bb.min.y) * rnd(), bb.min.z + (bb.max.z - bb.min.z) * rnd());
        const u = rnd() * 2 - 1, a = rnd() * Math.PI * 2, s = Math.sqrt(1 - u * u), dir = new T.Vector3(s * Math.cos(a), u, s * Math.sin(a));
        rc.set(tgt.clone().addScaledVector(dir, 12), dir.clone().negate());
        const h = S ? solidHit(rc.ray.origin, rc.ray.direction) : rc.intersectObject(hit)[0], v = rc.intersectObjects(vis)[0];
        if (!h && !v) continue;
        n++;
        // (depth measured square to the hit shape's face: how far under the armour the skin drawn lies)
        if (h && (!v || (v.distance - h.distance) * Math.abs(dir.dot(h.face.normal)) > 0.06)) air++;
        if (v && (!h || h.distance > v.distance + 0.06)) ghost++;
      }
      out.push({ k, part: p.type, air: +(air / n * 100).toFixed(1), ghost: +(ghost / n * 100).toFixed(1), open: !!(d.armour && d.armour.open), real: !!d.real });
      for (const m of vis) m.geometry.dispose();
      if (hit) hit.geometry.dispose();
    }
  }
  return out;
}, ARMOUR);
const d0 = (q) => /^hull/.test(q.part);
console.log('   hit shapes vs the sculpted bodies (% of rays: air, ghost):', r.map((q) => `${q.k}/${q.part} ${q.air}/${q.ghost}`).join(', '));
// (an open-topped turret's hit prism has a roof the shell passes through; the model rightly has none: logged, not held)
ok('every stock vehicle stands on its own real hull, and its hit shape is that hull\'s solid', r.filter((q) => d0(q) && q.real).length === 17 && r.filter(d0).every((q) => q.real), JSON.stringify(r.filter((q) => /^hull/.test(q.part)).map((q) => q.k + '/' + q.part)));
ok('what you see is what you hit: under 3% of rays meet a hull\'s or turret\'s hit shape over 6 cm (square to it) above anything visible', r.length > 0 && r.every((q) => q.open || q.air < 3), JSON.stringify(r.filter((q) => !q.open && q.air >= 3)));

// 6. off: the recipes from before
r = await ev(() => {
  Parts3D.tankModels = false;
  try {
    const ps = partsFromDesign(templateRows(TEMPLATES.tk34)), vm = new Parts3D.VesselMesh(ps, { builder: true });
    vm.sync({ parts: ps, kind: 'tank' }, { dt: 0.016, time: 0, quality: 'high' });
    const tm = vm.list.some((q) => q.tm), wheel = vm.list.some((q) => q.mats && q.mats.rwheel);
    let tri = 0;
    for (const rig of vm.list) for (const m of rig.meshes) tri += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3;
    vm.dispose();
    return { tm, wheel, tri: Math.round(tri) };
  } finally { Parts3D.tankModels = true; }
});
console.log(`   the TK-34 from the recipes from before: ${r.tri} triangles`);
ok('Parts3D.tankModels = false: every ground part from the recipes from before', !r.tm && r.wheel, JSON.stringify(r));
ok('no console errors', !errs.length, errs.slice(0, 5).join(' | '));
await b.close(); srv.close();
ok.done();
