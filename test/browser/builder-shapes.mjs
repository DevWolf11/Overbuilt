// The builder by vehicle and by shape: each kind of craft gets its own part tabs (More shows the rest), each
// look-alike jet's parts sit together in the tray, and parts go as close as their 3D shapes let them: one put
// beside a round or tapering hull, in 2D or 3D, slides in until it meets the hull's surface.
//   node test/browser/builder-shapes.mjs
import { launch, serve, watch, openGame, checks } from '../lib/browser.mjs';
const srv = await serve(), b = await launch();
const page = await (await b.newContext({ viewport: { width: 1200, height: 760 } })).newPage();
const errs = [];
watch(page, errs);
await openGame(page, srv.url, { build3d: false });
await page.evaluate(() => App.toBuild());
await page.waitForTimeout(300);
const ev = (f, a) => page.evaluate(f, a);
const ok = checks('builder: part tabs by craft, parts by shape');
const tabs = () => ev(() => [...document.querySelectorAll('#palette-tabs .tab')].map((t) => t.textContent + (t.getAttribute('aria-selected') === 'true' ? '*' : '')));

// 1. tabs by kind
await ev(() => Builder.setKind('rocket'));
let t = await tabs();
ok('a rocket shows the rocket parts and More', t.join('|') === 'Command*|Fuel|Engines|Coupling|Aero|Utility|Structure|More…', t.join('|'));
await ev(() => Builder.setKind('plane'));
t = await tabs();
ok('a plane shows cockpits, fuselage, wings, aero engines, gear, weapons and radar', t.join('|') === 'Cockpits*|Fuselage|Wings|Aero engines|Gear|Weapons|Radar|More…', t.join('|'));
await ev(() => [...document.querySelectorAll('#palette-tabs .tab')].find((b) => b.textContent === 'More…').click());
t = await tabs();
ok('More shows every tab, the plane ones first', t.length === 33 && t.slice(0, 7).join('|') === 'Cockpits*|Fuselage|Wings|Aero engines|Gear|Weapons|Radar' && t.includes('Command') && t.includes('Hulls') && t.includes('Frames') && t.includes('Ship hulls') && t[32] === 'Fewer', t.join('|')); // (the ships update's five tabs too, and the carriers' Flight deck)
await ev(() => [...document.querySelectorAll('#palette-tabs .tab')].find((b) => b.textContent === 'Engines').click());
let items = await ev(() => [...document.querySelectorAll('#palette-items .part-item')].length);
ok('a rocket engine can still go on a plane', items > 5, items);
await ev(() => [...document.querySelectorAll('#palette-tabs .tab')].find((b) => b.textContent === 'Fewer').click());
t = await tabs();
ok('Fewer goes back to the plane tabs (from Engines, to the first)', t[0] === 'Cockpits*' && t.length === 8, t.join('|'));
await ev(() => { Builder.moreCats = false; Builder.setKind('tank'); });
t = await tabs();
ok('armour shows hulls, turrets, drive, guns, launchers, crew and kit', t.join('|') === 'Hulls*|Turrets|Drive|Guns|Launchers|Crew & ammo|Kit|More…', t.join('|'));
const per = await ev((names) => names.map((name) => { [...document.querySelectorAll('#palette-tabs .tab')].find((b) => b.textContent === name).click();
  return name + ' ' + document.querySelectorAll('#palette-items .part-item').length; }).join(', '), t.slice(0, -1).map((n) => n.replace('*', '')));
ok('each armour tab holds its parts (the catalogue\'s 81: the big update\'s 3 drone bays and 7 counter-drone parts too; since the real tanks the stock vehicles\' 14 hulls, 12 turrets and 12 rings)', per === 'Hulls 21, Turrets 35, Drive 10, Guns 16, Launchers 11, Crew & ammo 10, Kit 16', per);
await ev(() => { Builder.loadTemplate('sugoi27'); });
await ev(() => [...document.querySelectorAll('#palette-tabs .tab')].find((b) => b.textContent === 'Wings').click());
const tray = await ev(() => [...document.querySelectorAll('#palette-items > *')].map((e) => (e.classList.contains('tray-group') ? '#' + e.textContent : '.')));
const groups = tray.filter((s) => s[0] === '#').map((s) => s.slice(1));
ok('the wings tab: the stock wings first, then each jet\'s, by generation, then the stock planes\' own, each together (PR #62)', tray[0] === '.' && groups.join(',') === 'MyG-21,FS-4,FS-16,MyG-29,FS-15,Sugoi-27,FS-22,FS-35,Sugoi-57,Mustang,Camel,Catalyna,Skylark,Bushhopper,Barnstormer,Albatross,Hornet,Viper,Kestrel,Jumbo,Stratobomber,Spectre', groups.join(','));
await ev(() => Builder.loadTemplate('pathfinder'));
t = await tabs();
ok('loading a rocket brings back the rocket tabs', t[0] === 'Command*' && t.length === 8, t.join('|'));
await ev(() => Builder.loadTemplate('fs16'));
await ev(() => [...document.querySelectorAll('#palette-tabs .tab')].find((b) => b.textContent === 'Weapons').click());
const weap = await ev(() => [...document.querySelectorAll('#palette-items .part-name')].map((e) => e.textContent));
ok('the weapons tab offers both warning receivers and the manned turret, not the retired small one', weap.includes('Basic RWR') && weap.includes('Advanced RWR') && weap.includes('Gun Turret') && !weap.includes('Small Gun Turret'), weap.join(', '));

// 2. 2D: a pod put beside a nose cone's slim tip sits on the cone, not out at the edge of its box
let r = await ev(() => {
  Builder.loadDesign({ name: 't', kind: 'plane', parts: [{ type: 'noseL', x: 0, y: 0 }] });
  const n = Builder.parts[0], d = PARTS.noseL, w = PARTS.podSmall.w, R = partRect(n), y = R.t - PARTS.podSmall.h / 2 - 0.05;
  const s = Builder.snap('podSmall', { x: R.r + w / 2, y }, []);
  const at = { def: PARTS.podSmall, type: 'podSmall', x: s.x, y: s.y, z: s.z, rot: 0 }, deeper = { ...at, x: at.x - 0.03 };
  return { boxX: R.r + w / 2, x: s.x, y: s.y, att: s.att && s.att.type, free: !partsClash(at, n), deeperClash: partsClash(deeper, n) };
});
ok('2D: beside a nose cone\'s tip a pod slides in onto its surface (and no further)', r.x < r.boxX - 0.1 && r.free && r.deeperClash && r.att === 'noseL', JSON.stringify(r));
r = await ev(() => {
  Builder.loadDesign({ name: 't', kind: 'plane', parts: [{ type: 'fuselage', x: 0, y: 0 }] });
  const f = Builder.parts[0], R = partRect(f), w = PARTS.podSmall.w;
  const s = Builder.snap('podSmall', { x: R.r + w / 2, y: 0 }, []);
  return { boxX: R.r + w / 2, x: s.x };
});
ok('2D: beside a straight round fuselage it stays where its box edge was (it is round all along)', Math.abs(r.x - r.boxX) <= 0.03, JSON.stringify(r));

// 3. 3D: a part dropped on the lower curve of a round fuselage touches the curve
r = await ev(() => {
  Builder.loadDesign({ name: 't', kind: 'plane', parts: [{ type: 'fuselage', x: 0, y: 0 }] });
  const f = Builder.parts[0], rad = PARTS.fuselage.w / 2, a = Math.PI / 4;
  const hit = { part: f, x: f.x + rad * Math.cos(a), y: 0, z: rad * Math.sin(a), nx: Math.cos(a), ny: 0, nz: Math.sin(a) * 0.999 };
  const s = Builder.attach('podSmall', 0, hit, Builder.parts), R = partRect(f), w = PARTS.podSmall.w;
  const at = { def: PARTS.podSmall, type: 'podSmall', x: s.x, y: s.y, z: s.z, rot: 0 }, deeper = { ...at, x: at.x - 0.03 * Math.cos(a), z: at.z - 0.03 * Math.sin(a) };
  return { boxX: R.r + w / 2, x: s.x, z: s.z, ok: s.ok, att: s.att && s.att.type, free: !partsClash(at, f), deeperClash: partsClash(deeper, f) };
});
ok('3D: dropped on the lower curve of a fuselage, a pod hangs on the curve, not below the box', r.ok && r.x < r.boxX - 0.15 && r.free && r.deeperClash && r.att === 'fuselage', JSON.stringify(r));

// 3b. a part slid beside an old twin pair (no attachment, at its catalogue spread: they keep the side-view rules) stops at
// the pod's surface, not inside it; and one slid onto a curved hull stays on it when nudged along or moved out a little
r = await ev(() => {
  Builder.loadTemplate('jumbo');
  const pod = Builder.parts.find((p) => p.type === 'fanPods'), R = partRect(pod), w = PARTS.podSmall.w;
  const s = Builder.snap('podSmall', { x: R.r + w / 2, y: pod.y, z: partZ(pod) }, []);
  return { podX: pod.x, boxX: R.r + w / 2, x: s.x };
});
ok('beside an old pod pair a part stops at the pod\'s surface', r.x > r.podX + 0.9 && r.x <= r.boxX, JSON.stringify(r));
r = await ev(() => {
  Builder.loadDesign({ name: 't', kind: 'plane', parts: [{ type: 'cockpitJet', x: 0, y: (PARTS.fuselage.h + PARTS.cockpitJet.h) / 2 }, { type: 'fuselage', x: 0, y: 0 }] });
  const f = Builder.parts[1], rad = PARTS.fuselage.w / 2, a = Math.PI / 4;
  const hit = { part: f, x: f.x + rad * Math.cos(a), y: 0, z: rad * Math.sin(a), nx: Math.cos(a), ny: 0, nz: Math.sin(a) * 0.999 };
  const s = Builder.attach('podSmall', 0, hit, Builder.parts);
  Builder.symmetry = false; Builder.addPart('podSmall', s.x, s.y, 0, { z: s.z, att: f, host: f });
  const p = Builder.selected, out = { slid: s.x, placed: { att: !!p.att, loose: Builder.statsData.loose } };
  Builder.nudge(0, 0.25); out.afterNudge = { att: !!p.att, loose: Builder.statsData.loose };
  p.z += 0.08; Builder.changed(); Builder.letGo(new Set([p])); out.afterDepth = { att: !!p.att, loose: Builder.statsData.loose };
  return out;
});
ok('a part slid onto a fuselage\'s curve stays on it when nudged along or moved out a little', r.placed.att && !r.placed.loose && r.afterNudge.att && !r.afterNudge.loose && r.afterDepth.att && !r.afterDepth.loose, JSON.stringify(r));

// 3c. every part's 3D model fits inside its clash shape (within 1.5 cm), so nothing can be put into a canopy, a nozzle
// or a fitting (a part whose fittings stand out has a padding, CLASH_PAD, or keeps its box, CLASH_BOXED)
await ev(() => App.setPreview3D(true));
await page.waitForFunction(() => Render3D.ready && App.preview3D(), null, { timeout: 60000 });
r = await ev(() => {
  const out = [], inv = new THREE.Matrix4(), m = new THREE.Matrix4(), v = new THREE.Vector3();
  for (const type in PARTS) {
    const d = PARTS[type];
    if (isSurface(d)) continue;
    // (PR #62) the Armour parts TankModels sculpts are held to their shapes by tank-models.mjs instead: a fitting that
    // stands out of the outline (a track's fender past the glacis, a headlight, a tow hook) is culled where another part
    // stands (ctxs, its check 5), and a real part's clash shape is its solid, not this side outline (its check 7)
    if (d.gv && TankModels.has(d)) continue;
    for (const flip of [false, true]) {
      const S = clashShape(d, flip);
      if (S.box) continue;
      const p = makePart(type, 0, 0, { z: d.twinZ || 0 }); p.flip = flip;
      const root = Parts3D.buildPart(p, true); root.updateMatrixWorld(true);
      const hd = partDepth(p) / 2, dep = S.depth || partDepth(p);
      let worst = 0;
      for (const H of root.userData.rig.holders) {
        inv.copy(H.matrixWorld).invert();
        H.traverse((o) => {
          if (!o.isMesh || !o.geometry) return;
          for (let q = o; q; q = q.parent) if (!q.visible) return;
          m.multiplyMatrices(inv, o.matrixWorld);
          const pos = o.geometry.attributes.position;
          for (let i = 0; i < pos.count; i++) {
            v.fromBufferAttribute(pos, i).applyMatrix4(m);
            if (Math.abs(v.x) > d.w / 2 + 1e-6 || Math.abs(v.y) > d.h / 2 + 1e-6 || Math.abs(v.z) > hd + 1e-6) continue;
            let s = clashSpan(S, v.y);
            if (!s) { const a = clashSpan(S, v.y - 0.003), c = clashSpan(S, v.y + 0.003); s = a && c ? [Math.min(a[0], c[0]), Math.max(a[1], c[1]), a[2] || c[2]] : a || c; }
            if (!s) { worst = 9; continue; }
            const e = s[2] ? 0 : S.pad, lo = s[0] - e, hi = s[1] + e;
            worst = Math.max(worst, S.round && !s[2] ? Math.hypot(v.x - (lo + hi) / 2, v.z) - (hi - lo) / 2 : Math.max(lo - v.x, v.x - hi, Math.abs(v.z) - (s[2] ? hd : dep / 2 + e)));
          }
        });
      }
      if (worst > 0.015) out.push(`${type}${flip ? '|f' : ''} ${worst.toFixed(3)}`);
    }
  }
  return out;
});
ok('every part\'s 3D model fits inside its clash shape', !r.length, r.join(' '));
// 3d. the big update's drone parts and counter-drone kit clash as boxes (their recipes build inside them): every model, at
// rest, within 1.5 cm of its part's box (the lathes, the munition body, charges and spools, within their outlines above). The
// Drone Radar is the Search Radar's antenna, which turns in flight and reaches past its box's depth as that one's does.
r = await ev(() => {
  const out = [], inv = new THREE.Matrix4(), m = new THREE.Matrix4(), v = new THREE.Vector3();
  let n = 0;
  for (const type in PARTS) {
    const d = PARTS[type];
    if (!(d.drone || d.family === 'Drones') || isSurface(d) || d.searchRadar) continue;
    const p = makePart(type, 0, 0), root = Parts3D.buildPart(p, true), hd = partDepth(p) / 2;
    root.updateMatrixWorld(true);
    let worst = 0, meshes = 0;
    for (const H of root.userData.rig.holders) {
      inv.copy(H.matrixWorld).invert();
      H.traverse((o) => {
        if (!o.isMesh || !o.geometry) return;
        for (let q = o; q; q = q.parent) if (!q.visible) return;
        meshes++;
        m.multiplyMatrices(inv, o.matrixWorld);
        const pos = o.geometry.attributes.position;
        for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(m); worst = Math.max(worst, Math.abs(v.x) - d.w / 2, Math.abs(v.y) - d.h / 2, Math.abs(v.z) - hd); }
      });
    }
    n++;
    if (worst > 0.015 || !meshes) out.push(`${type} ${meshes ? worst.toFixed(3) : 'no mesh'}`);
  }
  return { n, out };
});
ok(`every drone part's and counter-drone part's 3D model lies inside its box (${r.n} parts)`, r.n === 41 && !r.out.length, r.out.join(' '));
// 3e. the ships update's parts: a hull's loft is checked against its clash shape above (its side outline across the beam);
// the kit that clashes as a box (the wheelhouse, propeller and rudder) has its model inside its box, at rest
r = await ev(() => {
  const out = [], inv = new THREE.Matrix4(), m = new THREE.Matrix4(), v = new THREE.Vector3();
  let n = 0, hulls = 0;
  for (const type in PARTS) {
    const d = PARTS[type];
    if (!d.ship) continue;
    if (d.shull) { hulls += clashShape(d, false).box ? 0 : 1; continue; }
    if (d.inner) continue; // (inside a hull: never drawn in flight, its box model the ground update's)
    const p = makePart(type, 0, 0), root = Parts3D.buildPart(p, true), hd = partDepth(p) / 2;
    root.updateMatrixWorld(true);
    let worst = 0, meshes = 0;
    for (const H of root.userData.rig.holders) {
      inv.copy(H.matrixWorld).invert();
      H.traverse((o) => {
        if (!o.isMesh || !o.geometry) return;
        for (let q = o; q; q = q.parent) if (!q.visible) return;
        meshes++;
        m.multiplyMatrices(inv, o.matrixWorld);
        const pos = o.geometry.attributes.position;
        for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(m); worst = Math.max(worst, Math.abs(v.x) - d.w / 2, Math.abs(v.y) - d.h / 2, Math.abs(v.z) - hd); }
      });
    }
    n++;
    if (worst > 0.015 || !meshes) out.push(`${type} ${meshes ? worst.toFixed(3) : 'no mesh'}`);
  }
  return { n, hulls, out };
});
ok(`every ship hull is lofted (clashing as its loft: ${r.hulls}) and every other ship part's model lies inside its box (${r.n} parts)`, r.hulls >= 3 && r.n >= 3 && !r.out.length, JSON.stringify(r));
// 3f. [WP16b] the hulls' dressing (shipDress: rails, bulwarks, bitts, fairleads, cleats, hatches, vents, windlasses,
// anchors and chains, bilge keels, the transom's fittings, the one-piece hulls' own, and the shafts and A-brackets hung on
// each screw), on every stock ship and on each hull class's cluttered deck (a stock ship's hulls with a console every 1.6 m
// down the centre line and both sides): every vertex a hull hangs within that hull's side outline (keel to 1.3 m over the
// deck line; 0.4 m aft of a transom at most), |z| within its depth's half (1.5 cm), none inside another part's box (a
// screw's shafts too), none within 1 m of the bridge eye (as render3d's bridgeEye puts it, before eyeOut); tall rods (the
// ensign staff, the RIB's arch) listed and held to §3.1a's own rule instead (tallBad); the same geometry built twice
r = await ev(() => {
  const S = Parts3D._ship, designs = [], byCls = new Map();
  for (const k in TEMPLATES) if (TEMPLATES[k].kind === 'ship') {
    const ps = partsFromDesign(templateRows(TEMPLATES[k]));
    designs.push([k, ps]);
    for (const p of ps) if (p.def.shull && !((p.rot || 0) & 3) && !byCls.has(p.def.shull.cls)) byCls.set(p.def.shull.cls, k);
  }
  // a cluttered deck per hull class: a stock ship's hulls (as she joins them) with a console every 1.6 m along the centre
  // line and down each side, every deck place filled
  for (const [c, k] of byCls) {
    const hs = partsFromDesign(templateRows(TEMPLATES[k])).filter((p) => p.def.shull), add = [];
    for (const h of hs) {
      if ((h.rot || 0) & 3) continue;
      const D = shHullDress(h.def), H = shullOf(h.def);
      for (let x = H.x0 + 0.8; x < H.x1 - 0.8; x += 1.6) { const [yd, bd] = D.edge(x); for (const z of bd > 1.4 ? [0, bd - 0.6, 0.6 - bd] : [0]) add.push(makePart('consoleS', h.x + x, h.y + yd + 0.7, { z: partZ(h) + z })); }
    }
    designs.push([k + '+clutter(' + c + ')', hs.concat(add)]);
  }
  const bad = [], tall = new Set(), seen = { designs: 0, verts: 0, screw: 0 };
  // [WP16b] (§3.1a: a tall rod's pieces, the triangles joined by their vertices, each a rod Ø ≤ 6 cm (its farthest
  // points' line, every vertex within 3.5 cm of it) and ≤ 6 m long, or a head within 0.41 m; never picked; within the hull's
  // outline in x (0.4 m aft of a transom at most) and its depth's half in z, 1.5 cm over)
  const tallBad = (m, p, d) => {
    if (!m.userData.noPick) return 'pickable';
    const H = shullOf(d), hd = partDepth(p) / 2, z0 = partZ(p), P = m.geometry.attributes.position, I = m.geometry.index ? m.geometry.index.array : null, n = P.count;
    const up = new Int32Array(n).map((_, i) => i), root = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
    const nt = I ? I.length : n;
    for (let t = 0; t < nt; t += 3) { const a = root(I ? I[t] : t); for (let q = 1; q < 3; q++) { const b = root(I ? I[t + q] : t + q); if (a !== b) up[b] = a; } }
    const comp = new Map();
    for (let i = 0; i < n; i++) {
      const x = P.getX(i) - p.x, z = P.getZ(i) - z0;
      if ((p.rot || 0) & 3) continue;
      if (x < H.x0 - 0.4 - 0.015 || x > H.x1 + 0.015) return `x ${x.toFixed(3)} past ${H.x0.toFixed(2)}..${H.x1.toFixed(2)}`;
      if (Math.abs(z) > hd + 0.015) return `|z| ${Math.abs(z).toFixed(3)} past ${hd}`;
      const r = root(i); let L = comp.get(r); if (!L) comp.set(r, (L = [])); L.push(i);
    }
    const V = (i) => [P.getX(i), P.getY(i), P.getZ(i)], dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    for (const L of comp.values()) {
      const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      for (const i of L) { const v = V(i); for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], v[c]); hi[c] = Math.max(hi[c], v[c]); } }
      if (hi.every((h, c) => h - lo[c] <= 0.41)) continue; // (a head: a light, a small radome)
      let a = V(L[0]), b = a, far = -1;
      for (const i of L) { const v = V(i), q = dist(v, a); if (q > far) { far = q; b = v; } }
      a = b; far = -1;
      for (const i of L) { const v = V(i), q = dist(v, a); if (q > far) { far = q; b = v; } }
      const len = dist(a, b), ax = [(b[0] - a[0]) / len, (b[1] - a[1]) / len, (b[2] - a[2]) / len];
      if (len > 6.05) return `a rod ${len.toFixed(2)} m long`;
      let w = 0;
      for (const i of L) { const v = V(i), q = [v[0] - a[0], v[1] - a[1], v[2] - a[2]], s = q[0] * ax[0] + q[1] * ax[1] + q[2] * ax[2]; w = Math.max(w, Math.hypot(q[0] - s * ax[0], q[1] - s * ax[1], q[2] - s * ax[2])); }
      if (w > 0.035 + 0.035) return `a rod ${(2 * w).toFixed(3)} m across its line`; // (a rod's farthest points are its ends' rims, so its line runs corner to corner: twice its radius each way at most)
    }
    return null;
  };
  let same = true;
  for (const [k, ps] of designs) {
    seen.designs++;
    const vm = new Parts3D.VesselMesh(ps, {}), hash = [];
    for (let pass = 0; pass < 2; pass++) {
      for (const rig of vm.list) S.dropDress(rig);
      S.drain(S.shipDress(vm, ps));
      let h = 0;
      for (const rig of vm.list) for (const m of rig.dressMeshes || []) { const P = m.geometry.attributes.position.array; for (let i = 0; i < P.length; i++) h = (Math.imul(h, 31) + Math.round(P[i] * 1e4)) | 0; }
      hash.push(h);
    }
    if (hash[0] !== hash[1]) { same = false; bad.push(`${k}: not the same twice`); }
    const c = findControlPart(ps), R0 = c ? partRect(c) : null, eye = c ? [R0.r, R0.t + 1.2, partZ(c)] : null;
    const others = ps.filter((p) => !p.def.shull && !p.def.inner).map((p) => ({ p, b: shipBox(p) }));
    for (const rig of vm.list) {
      const p = rig.part, d = p.def;
      for (const m of rig.dressMeshes || []) {
        const P = m.geometry.attributes.position;
        if (!d.shull) seen.screw += P.count; // (a screw's shafts and A-brackets: under the hull, hung on the screw: out of other parts' boxes)
        if (d.shull && m.userData.tall) { // [WP16b] a tall rod: never picked, inside the hull's outline in x and z, each piece a rod (Ø ≤ 6 cm, ≤ 6 m) or a head (≤ 0.4 m)
          tall.add(`${d.type}:${P.count}`);
          const why = tallBad(m, p, d);
          if (why) bad.push(`${k} ${d.type}@${p.x} tall: ${why}`);
          continue;
        }
        const H = d.shull ? shullOf(d) : null, R = H && H.rings, hd = partDepth(p) / 2, z0 = partZ(p), turned = !H || (p.rot || 0) & 3;
        const ring = (x) => { if (!R) return null; if (x <= R[0].x) return R[0]; for (let i = 1; i < R.length; i++) if (x <= R[i].x) { const a = R[i - 1], b = R[i], t = (x - a.x) / (b.x - a.x || 1); return { yk: a.yk + (b.yk - a.yk) * t, yd: a.yd + (b.yd - a.yd) * t }; } return R[R.length - 1]; };
        let worst = null;
        for (let i = 0; i < P.count; i++) {
          seen.verts++;
          const vx = P.getX(i), vy = P.getY(i), vz = P.getZ(i);
          let why = null;
          if (!turned) {
            const x = vx - p.x, y = vy - p.y, z = vz - z0, rr = ring(x);
            if (x < H.x0 - 0.4 - 0.015 || x > H.x1 + 0.015) why = `x ${x.toFixed(3)} past ${H.x0.toFixed(2)}..${H.x1.toFixed(2)}`;
            else if (y < rr.yk - 0.015) why = `y ${y.toFixed(3)} under the keel ${rr.yk.toFixed(3)} at x ${x.toFixed(2)}`;
            else if (y > rr.yd + 1.3 + 0.015) why = `y ${y.toFixed(3)} over the deck ${rr.yd.toFixed(3)} + 1.3 at x ${x.toFixed(2)}`;
            else if (Math.abs(z) > hd + 0.015) why = `|z| ${Math.abs(z).toFixed(3)} past ${hd}`;
          }
          if (!why) for (const o of others) { const B = o.b; if (o.p === p) continue; if (vx > B[0] + 0.01 && vx < B[1] - 0.01 && vy > B[2] + 0.01 && vy < B[3] - 0.01 && vz > B[4] + 0.01 && vz < B[5] - 0.01) { why = `inside ${o.p.def.type}'s box`; break; } }
          if (!why && eye && Math.hypot(vx - eye[0], vy - eye[1], vz - eye[2]) < 1) why = 'within 1 m of the bridge eye';
          if (why) { worst = `${k} ${d.type}@${p.x}: ${why} (${vx.toFixed(2)},${vy.toFixed(2)},${vz.toFixed(2)})`; break; }
        }
        if (worst) bad.push(worst);
      }
    }
    vm.dispose();
  }
  return { ...seen, same, tall: [...tall], bad: bad.slice(0, 12), nBad: bad.length };
});
ok(`the hulls' dressing stands on its hulls, out of other parts and the bridge eye, the same twice (${r.designs} designs, ${r.verts} vertices, ${r.screw} on screws; tall: ${r.tall.join(' ')})`, r.designs >= 12 && r.verts > 20000 && r.screw > 0 && r.same && !r.nBad, JSON.stringify(r));
// 3g. [WP16c] nothing floats: on every stock ship, and on each with parts stood on every roof (pole masts near its corners,
// helm consoles in its middle, 0.6 m in from its edges: the design's leans and chamfers are ≤ 0.5 m), every part resting on
// a superstructure, drive or kit part (its box's bottom within 2 cm of that part's box top) meets that part's drawn top
// within 2 cm: rays down at its footprint's middle and corners (shrunk 10 %) inside the other's box (a helideck's haul-down
// groove left out: a part across it stands on the deck either side); and a helicopter lands on what is drawn: the deck's
// surface at the box top over its deck.hl × deck.hw
r = await ev(() => {
  const C_CATS = new Set(['shSuper', 'shDrive', 'shKit']), ROOFED = new Set(['bridge', 'bridgeL', 'house', 'hangar', 'shStealth', 'helipad']);
  const SHIPS = ['cyclon', 'zodiak', 'higgens', 'pegazus', 'osca', 'vizby', 'olivar', 'arley'], ray = new THREE.Raycaster(), V = THREE.Vector3;
  const clutter = (rows) => {
    const out = rows.slice();
    for (const p of partsFromDesign(rows)) {
      if (!ROOFED.has(p.def.style)) continue;
      const R = partRect(p), z = partZ(p), hd = partDepth(p) / 2, cx = (R.l + R.r) / 2;
      for (const [type, w, dp, at] of [['mastPole', 0.6, 0.6, [[1, 1], [1, -1], [-1, 1], [-1, -1]]], ['consoleS', 1.2, 1.0, [[0, 0], [0.5, -0.5]]]]) {
        const ax = (R.r - R.l) / 2 - w / 2 - 0.6, az = hd - dp / 2 - 0.6;
        if (ax < 0 || az < 0) continue;
        for (const [fx, fz] of at) out.push({ type, x: cx + fx * ax, y: R.t + PARTS[type].h / 2, z: z + fz * az, flip: false, rot: 0, skin: p.skin });
      }
    }
    return out;
  };
  const groove = (Sp, bs, x, z) => { if (!Sp.def.deck) return false; const G = shKitLay(Sp.def).pad.groove, cx = (bs.l + bs.r) / 2, cz = (bs.z0 + bs.z1) / 2; return x - cx > G.x0 - 0.02 && x - cx < G.x1 + 0.02 && Math.abs(z - cz) < G.w / 2 + 0.02; };
  const down = (objs, x, z, bs) => { ray.set(new V(x, bs.t + 0.3, z), new V(0, -1, 0)); ray.far = 0.3 + (bs.t - bs.b); const h = ray.intersectObjects(objs, true).filter((q) => !q.object.userData.tall)[0]; return h ? h.point.y : null; };
  const rest = (rows, name) => {
    const A = partsFromDesign(rows), vm = new Parts3D.VesselMesh(A, {}), bad = [];
    vm.group.updateMatrixWorld(true);
    const box = new Map(A.map((p) => { const R = partRect(p), z = partZ(p), hd = partDepth(p) / 2; return [p, { l: R.l, r: R.r, b: R.b, t: R.t, z0: z - hd, z1: z + hd }]; }));
    let n = 0, pads = 0;
    for (const P of A) {
      if (P.def.inner || P.def.shull) continue;
      const bp = box.get(P), cx = (bp.l + bp.r) / 2, cz = (bp.z0 + bp.z1) / 2, hx = ((bp.r - bp.l) / 2) * 0.9, hz = ((bp.z1 - bp.z0) / 2) * 0.9;
      for (const Sp of A) {
        if (Sp === P || Sp.def.inner || !C_CATS.has(Sp.def.cat)) continue;
        const bs = box.get(Sp);
        if (Math.abs(bp.b - bs.t) > 0.02) continue;
        const rig = vm.items.get(Sp), objs = rig.holders || rig.meshes;
        for (const [x, z] of [[cx, cz], [cx - hx, cz - hz], [cx + hx, cz - hz], [cx - hx, cz + hz], [cx + hx, cz + hz]]) {
          if (!(x > bs.l && x < bs.r && z > bs.z0 && z < bs.z1) || groove(Sp, bs, x, z)) continue;
          const y = down(objs, x, z, bs), off = y == null ? null : +(y - bp.b).toFixed(3);
          n++;
          if (off == null || Math.abs(off) > 0.02) bad.push(`${name}: ${P.type} on ${Sp.type} at ${x.toFixed(2)},${z.toFixed(2)} ${off}`);
        }
      }
    }
    for (const Sp of A) {
      const dk = Sp.def.deck;
      if (!dk) continue;
      const bs = box.get(Sp), rig = vm.items.get(Sp), objs = rig.holders || rig.meshes, cx = (bs.l + bs.r) / 2, cz = (bs.z0 + bs.z1) / 2;
      let worst = 0, miss = 0;
      for (let i = 0; i <= 12; i++) for (let j = 0; j <= 10; j++) {
        const x = cx + (i / 6 - 1) * dk.hl * 0.99, z = cz + (j / 5 - 1) * dk.hw * 0.99;
        if (groove(Sp, bs, x, z)) continue;
        const y = down(objs, x, z, bs);
        if (y == null) miss++; else worst = Math.max(worst, Math.abs(y - bs.t));
      }
      pads++;
      if (worst > 0.02 || miss) bad.push(`${name}: the helideck's surface ${worst.toFixed(3)} m off, ${miss} rays missed`);
    }
    vm.dispose();
    return { n, pads, bad };
  };
  const out = { n: 0, pads: 0, bad: [] };
  for (const key of SHIPS) for (const [rows, name] of [[templateRows(TEMPLATES[key]), key], [clutter(templateRows(TEMPLATES[key])), key + '+clutter']]) { const q = rest(rows, name); out.n += q.n; out.pads += q.pads; out.bad.push(...q.bad); }
  const lone = rest([{ type: 'helipad', x: 0, y: 0, flip: false, rot: 0 }], 'a helideck alone');
  out.pads += lone.pads; out.bad.push(...lone.bad);
  return out;
});
ok(`3g nothing floats: every part resting on a superstructure, drive or kit part meets its drawn top within 2 cm, on every stock ship and with parts stood on every roof (${r.n} rays), and a helicopter lands on the drawn deck (${r.pads} decks)`, r.n > 400 && r.pads >= 7 && !r.bad.length, r.bad.slice(0, 8).join(' | '));
await ev(() => App.setPreview3D(false));

// 4. cheap enough to run on every pointer move: snap against a whole jet
r = await ev(() => {
  Builder.loadTemplate('sugoi27');
  const t0 = performance.now();
  for (let i = 0; i < 40; i++) Builder.snap('podSmall', { x: 1.6 + (i % 5) * 0.1, y: 6 + i * 0.2 }, []);
  return (performance.now() - t0) / 40;
});
ok(`snap against a 20-part jet takes ${r.toFixed(1)} ms`, r < 25, r);
r = await ev(() => { // dragging the jet's own nose about it: every move checks it against every part
  Builder.loadTemplate('sugoi27');
  const n = Builder.parts.find((p) => p.type === 'ruNose27'), others = Builder.parts.filter((p) => p !== n), t0 = performance.now();
  for (let i = 0; i < 60; i++) Builder.snap('ruNose27', { x: -2 + (i % 10) * 0.4, y: 6 + i * 0.2 }, [n]);
  return (performance.now() - t0) / 60;
});
ok(`dragging a big lofted part about its own jet: ${r.toFixed(2)} ms a move`, r < 8, r);

// 5. on a phone in portrait the More tab stays in sight at the end of the tab strip
{
  const ph = await (await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })).newPage();
  watch(ph, errs);
  await openGame(ph, srv.url, { build3d: false });
  await ph.evaluate(() => App.toBuild());
  r = await ph.evaluate(() => [...['rocket', 'plane', 'car', 'heli', 'tank', 'ship']].map((k) => { Builder.setKind(k); const strip = $('#palette-tabs').getBoundingClientRect(), m = [...document.querySelectorAll('#palette-tabs .tab')].find((t) => t.textContent === 'More…').getBoundingClientRect(); return m.right <= strip.right + 1 && m.left >= strip.left; }));
  ok('phone portrait: More is in sight for every kind of craft', r.every(Boolean), JSON.stringify(r));
}

ok('no page errors', !errs.length, errs.join('\n'));
await b.close(); srv.close();
ok.done();
