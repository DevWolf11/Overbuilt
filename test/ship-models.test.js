// The ships' detailed models (WP16, docs/ships/WP16.md): the models' contract (parts3d.js region "ships: models' contract",
// WP16a) and every ship part's model against it, in Node with the tree's own three.js (scene objects and geometry; no
// renderer).   node test/ship-models.test.js [--update]
//   1  what must not move: the numbers the simulation reads from a ship part's layouts (the anti-ship canisters' mouths,
//      the launch cells, the close-in gun's muzzle, the outboard's propeller height, the foils' height and chord, every
//      hull's hit triangles: sim:* keys, never re-baselined), every part that isn't a ship's builds exactly as before
//      (model:* keys, never re-baselined) and every ship part draws the triangles it drew at 727e2d2 (look:* keys: a
//      package that changes a part's model on purpose re-baselines that part's key, and says so). baseline/ship-models.json,
//      made from 727e2d2's tree (ROOT=<that checkout> node test/ship-models.test.js --update runs section 1 only there)
//   2  the model context (parts.js): shipCtx and shipPartCtx on the stock ships (WP16 §5's table), nb on each wall and
//      turn, shipName, PartPaint.ship (shipPaintOf), CTX_USE's rows and the keys they make
//   3  the contract's tools: node()'s classes, runs, tails and flags; SG; cutColour; wear; far; FIT
//   4  every ship part's model, in every paint and context variant: inside its box (the Gun House in its outline prism,
//      the ring in its lathe outline; tall rods exempt and listed), its roles at their pivots (§3.3's limits), its runs in
//      order, two builds identical; and once its row in its package's caps block below is no longer marked old (its
//      recipe rebuilt to the contract): every piece classed and of an allowed kind, every midOnly with its near twin over
//      the same planes, no coplanar overlap and no relief under 3 cm in a drawn set, a building's faces covered
//   5  the caps: every part within its row, the Arley's sums within WP16 §6.3's tiers
//   6  VesselMesh: ranges and shadow hooks only on classed meshes, the context once per part object (a split keeps it),
//      the hangar's context afresh on a move (a part whose key changed rebuilt in its place), the dressing hooks on a
//      layout change, fade, X-ray, the bake's list and ranges, an old jet and tank identical before and after a ship
const path = require('path'), fs = require('fs'), vm = require('vm');
const G = require('./lib/game.js'), BL = require('./lib/baseline.js');
const ctx = G.load({ earth: false });
const run = (code, name) => vm.runInContext(code, ctx, { filename: name });
run(fs.readFileSync(path.join(G.ROOT, 'js', 'vendor', 'three.min.js'), 'utf8'), 'three.min.js');
// (no page: a canvas whose 2D context takes every call and gives back itself, enough for the painted textures' makeMat)
run(`var window = this; var __c2d = new Proxy(function () {}, { get: (t, k) => (k === 'canvas' ? { width: 64, height: 64 } : __c2d), apply: () => __c2d, set: () => true });
var document = { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => __c2d }) };`);
let src = fs.readFileSync(path.join(G.ROOT, 'js', 'parts3d.js'), 'utf8');
const NEW = src.includes('_ship: {');
if (!NEW) src = src.replace('  const api = {\n', '  const api = { _t: { model },\n'); // (a checkout from before the contract: section 1 only)
run(src + '\nthis.Parts3D = Parts3D;', 'parts3d.js');
run('Parts3D.init(THREE);');
const R = (code) => vm.runInContext(code, ctx);
const THREE = ctx.THREE, P3 = ctx.Parts3D, PARTS = ctx.PARTS, S = NEW ? P3._ship : null, model = NEW ? S.model : P3._t.model;
const t = G.checks("ship models: the contract (WP16a) and every ship part's model");
const SKINS4 = [null, 'navyGrey', 'navyDark', 'navySplinter', 'patrolWhite'];
const SHIPS = ['cyclon', 'zodiak', 'higgens', 'pegazus', 'osca', 'vizby', 'olivar', 'arley'];
const short = (o) => JSON.stringify(o).slice(0, 600);

// ---- hashing: two 32-bit FNV-1a lanes over strings and typed arrays' bytes
function hasher() {
  let a = 0x811c9dc5 | 0, b = 0x01000193 ^ 0x5bd1e995;
  const byte = (x) => { a = Math.imul(a ^ x, 0x01000193); b = Math.imul(b ^ x, 0x5bd1e995) ^ (b >>> 15); };
  return {
    s(str) { for (let i = 0; i < str.length; i++) { const c = str.charCodeAt(i); byte(c & 255); byte(c >>> 8); } byte(0); return this; },
    arr(A) { const u = new Uint8Array(A.buffer, A.byteOffset, A.byteLength); for (let i = 0; i < u.length; i++) byte(u[i]); byte(1); return this; },
    f(x) { return this.arr(new Float64Array([x])); },
    get() { return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0'); },
  };
}
const SUBKEYS = (s) => Object.keys(s).filter((k) => k !== 'pieces' && k !== 'subs').sort();
// a model exactly (every attribute's and index's bytes, the nodes' fields): the old parts'
function hashModel(m, H = hasher()) {
  H.s('anim:' + JSON.stringify(m.anim || null));
  const walk = (n) => {
    H.s('node:' + JSON.stringify(SUBKEYS(n).filter((k) => k !== 'anim').map((k) => [k, n[k]])));
    for (const pc of n.pieces) {
      const g = pc[0];
      H.s('piece:' + pc[1]);
      for (const k of Object.keys(g.attributes).sort()) { H.s(k + g.attributes[k].itemSize); H.arr(g.attributes[k].array); }
      if (g.index) H.arr(g.index.array);
    }
    for (const s of n.subs) walk(s);
  };
  walk(m);
  return H.get();
}
// what a model draws: every piece's triangles corner by corner (de-indexed, so an index alone changes nothing), its kind,
// and the nodes' places and roles
function hashLook(m) {
  const H = hasher();
  const walk = (n) => {
    H.s('node:' + JSON.stringify(SUBKEYS(n).filter((k) => k !== 'anim').map((k) => [k, n[k]])));
    for (const pc of n.pieces) {
      const g = pc[0], I = g.index, cnt = I ? I.count : g.attributes.position.count;
      H.s('piece:' + pc[1]);
      for (const k of ['position', 'normal', 'color', 'uv']) {
        const A = g.attributes[k];
        if (!A) { H.s('no ' + k); continue; }
        const out = new Float32Array(cnt * A.itemSize);
        for (let j = 0; j < cnt; j++) { const i = I ? I.getX(j) : j; for (let c = 0; c < A.itemSize; c++) out[j * A.itemSize + c] = A.array[i * A.itemSize + c]; }
        H.s(k); H.arr(out);
      }
    }
    for (const s of n.subs) walk(s);
  };
  walk(m);
  return H.get();
}
const PART_RECIPE = R('PART_RECIPE'), LATHE_SHAPES = R('LATHE_SHAPES');
const recipeOf = (d) => (d.body3d ? d.body3d : d.shape === 'sep' && d.side ? 'box' : PART_RECIPE[d.shape] || (LATHE_SHAPES.has(d.shape) ? 'lathe' : 'extrude'));

// ================================================================== 1. what must not move
{
  const snap = {};
  const num = (x) => (Number.isFinite(x) ? +x.toPrecision(12) : x);
  const nums = (o) => JSON.parse(JSON.stringify(o, (k, v) => (typeof v === 'number' ? num(v) : v)));
  let simBad = [];
  for (const k in PARTS) {
    const d = PARTS[k];
    if (!d.ship) continue;
    const st = d.style, row = {};
    if (st === 'nvAsm') { const L = ctx.nvAsmLay(d), n = (d.weapon && d.weapon.ammo) || 0; row.mouths = []; for (let i = 0; i < n; i++) row.mouths.push(nums(L.mouth(i))); }
    if (st === 'nvVls') row.cells = nums(ctx.nvVlsLay(d).cells);
    if (st === 'nvCiws') row.gun = nums(ctx.nvCiwsLay(d).gun);
    if (st === 'outboard') { const L = ctx.shOutboardLay(d); row.screwY = num(d.screw.y); row.hubY = num(L.hub.y); if (Math.abs(d.screw.y - L.hub.y) > 1e-9) simBad.push(`${k}: screw.y ${d.screw.y} is not the hub's ${L.hub.y}`); }
    if (st === 'foil' || st === 'foilAft') { const L = ctx.shFoilLay(d); Object.assign(row, { y: num(d.foil.y), chord: num(d.foil.chord), yf: num(L.yf), c: num(L.c) }); if (Math.abs(d.foil.y - L.yf) > 1e-9 || Math.abs(d.foil.chord - L.c) > 1e-9) simBad.push(`${k}: foil ${d.foil.y}/${d.foil.chord} against shFoilLay ${L.yf}/${L.c}`); }
    if (d.shull) { const T = ctx.shullTris(d), H = hasher(); for (const a of ['pos', 'tri', 'code', 'nrm']) H.arr(new Float64Array(Array.from(T[a]))); row.tris = H.get(); row.n = T.code.length; row.rings = ctx.shullOf(d).rings.length; }
    if (Object.keys(row).length) snap['sim:' + k] = row;
  }
  t('1 the outboard\'s propeller height is shOutboardLay\'s hub, the foils\' height and chord shFoilLay\'s', !simBad.length, simBad.join('; '));
  // every part that isn't a ship's, exactly; a wing (its paint in its geometry) also in a paint and a camouflage
  let nOld = 0;
  const errs = [];
  for (const k in PARTS) {
    const d = PARTS[k];
    if (d.ship) continue;
    const r = recipeOf(d), row = {};
    for (const flip of d.gv ? [false] : [false, true]) for (const sk of r === 'wing' || r === 'biplane' ? [null, 'navyGrey', 'woodland'] : [null]) {
      let h;
      try { h = hashModel(model(d, flip, sk)); } catch (e) { h = 'err ' + String(e && e.message).slice(0, 60); errs.push(k); }
      row[(flip ? 'f' : '') + (sk || '')] = h;
      nOld++;
    }
    snap['model:' + k] = row;
  }
  // every ship part as it draws, in each ship paint
  let nShip = 0;
  for (const k in PARTS) {
    const d = PARTS[k];
    if (!d.ship) continue;
    const row = {};
    for (const sk of SKINS4) { row[sk || '-'] = hashLook(model(d, false, sk)); nShip++; }
    snap['look:' + k] = row;
  }
  t(`1 ${nOld} models of the ${Object.keys(snap).filter((k) => k.startsWith('model:')).length} parts that aren't a ship's and ${nShip} of the ship parts' built`, nOld > 300 && nShip > 200, errs.length ? 'built with an error (in the baseline as such): ' + errs.join(' ') : undefined);
  t('1 sim numbers, old parts\' models and ship parts\' looks against baseline/ship-models.json (727e2d2)', BL.check('ship-models', snap) === 0);
}
if (!NEW) { console.log('(a checkout from before the models\' contract: section 1 only)'); t.done(); process.exit(); }

// ================================================================== geometry helpers
const v3 = new THREE.Vector3();
const runsOf = (g) => g.userData.runs;
// a model's pieces at rest in its part's frame: [{ g, kind, fl, M }]
function pieces(m) { const out = []; S.walk(m, (g, kind, fl, M) => out.push({ g, kind, fl, M: M.clone() })); return out; }
// the triangles of a piece's index range, in the part's frame: [Float64Array(9)]
function trisOf(pc, from, count) {
  const g = pc.g, P = g.attributes.position, I = g.index, out = [];
  for (let j = from; j + 2 < from + count; j += 3) {
    const t9 = new Float64Array(9);
    for (let q = 0; q < 3; q++) { v3.fromBufferAttribute(P, I ? I.getX(j + q) : j + q).applyMatrix4(pc.M); t9[q * 3] = v3.x; t9[q * 3 + 1] = v3.y; t9[q * 3 + 2] = v3.z; }
    out.push(t9);
  }
  return out;
}
const triNormal = (T) => { const ux = T[3] - T[0], uy = T[4] - T[1], uz = T[5] - T[2], wx = T[6] - T[0], wy = T[7] - T[1], wz = T[8] - T[2]; const n = [uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx], L = Math.hypot(...n); return { n: L > 1e-12 ? n.map((c) => c / L) : null, area: L / 2 }; };
// a convex polygon (2D) clipped by another (anticlockwise); area
function clip2(P, Q) {
  let out = P;
  for (let k = 0; k < Q.length && out.length; k++) {
    const a = Q[k], b = Q[(k + 1) % Q.length], inp = out, s = (p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
    out = [];
    for (let i = 0; i < inp.length; i++) {
      const p = inp[i], q = inp[(i + 1) % inp.length], sp = s(p), sq = s(q);
      if (sp >= 0) out.push(p);
      if ((sp >= 0) !== (sq >= 0)) { const u = sp / (sp - sq); out.push([p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u]); }
    }
  }
  return out;
}
const area2 = (P) => { let a = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };
const ccw = (P) => (area2(P) < 0 ? [...P].reverse() : P);
// pairs of same-facing triangles (normals within 1°) whose planes lie lo..hi apart and whose projections overlap by more
// than 1 cm²: coplanar overlaps (0..1 mm: they fight for the depth buffer) or relief under 3 cm (1 mm..3 cm)
function planePairs(T, lo, hi, cap = 5) {
  const items = [];
  for (const t9 of T) {
    const { n, area } = triNormal(t9);
    if (!n || area < 1e-6) continue;
    items.push({ t9, n, d: n[0] * t9[0] + n[1] * t9[1] + n[2] * t9[2], key: n.map((c) => Math.round(c * 60)) });
  }
  const by = new Map();
  for (const it of items) { const k = it.key.join(','); if (!by.has(k)) by.set(k, []); by.get(k).push(it); }
  const out = [], cos1 = Math.cos((1 * Math.PI) / 180);
  for (const [k, A] of by) {
    const [kx, ky, kz] = k.split(',').map(Number), near = [];
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) { const B = by.get(`${kx + dx},${ky + dy},${kz + dz}`); if (B && (dx || dy || dz ? `${kx + dx},${ky + dy},${kz + dz}` > k : true)) near.push(B); }
    for (const B of near) for (let i = 0; i < A.length; i++) for (let j = B === A ? i + 1 : 0; j < B.length; j++) {
      const a = A[i], b = B[j];
      if (a.n[0] * b.n[0] + a.n[1] * b.n[1] + a.n[2] * b.n[2] < cos1) continue;
      const dd = Math.abs(a.d - b.d);
      if (dd < lo || dd > hi) continue;
      const n = a.n, u = Math.abs(n[0]) < 0.9 ? [0, -n[2], n[1]] : [n[2], 0, -n[0]], ul = Math.hypot(...u), U = u.map((c) => c / ul), V = [n[1] * U[2] - n[2] * U[1], n[2] * U[0] - n[0] * U[2], n[0] * U[1] - n[1] * U[0]];
      const pr = (t9) => ccw([0, 1, 2].map((q) => [t9[q * 3] * U[0] + t9[q * 3 + 1] * U[1] + t9[q * 3 + 2] * U[2], t9[q * 3] * V[0] + t9[q * 3 + 1] * V[1] + t9[q * 3 + 2] * V[2]]));
      const ov = Math.abs(area2(clip2(pr(a.t9), pr(b.t9))));
      if (ov > 1e-4) { out.push({ gap: +dd.toFixed(4), cm2: +(ov * 1e4).toFixed(1), at: [a.t9[0], a.t9[1], a.t9[2]].map((c) => +c.toFixed(2)) }); if (out.length >= cap) return out; }
    }
  }
  return out;
}
// the triangles a model draws at a tier: T2 [midOnly | mid], T1 [mid | near], T0 [mid | near | fine] (tall rods too)
function drawnSet(ps, tier) {
  const [a, b] = tier === 'T2' ? ['midOnly', 'mid'] : tier === 'T1' ? ['mid', 'near'] : ['mid', 'fine'], out = [];
  for (const pc of ps) { const [s, c] = S.runs(runsOf(pc.g), a, b); out.push(...trisOf(pc, s, c)); }
  return out;
}
// every context variant of a part's model: the product of its CTX_USE fields' values
function variants(d) {
  const F = S.ctxUse(d) || [], vals = { stealth: [false, true], aegis: [false, true], bay: [0, 1], egg: [0, 1], nb: Array.from({ length: 16 }, (_, i) => i) };
  let out = [{}];
  for (const f of F) out = out.flatMap((o) => vals[f].map((v) => ({ ...o, [f]: v })));
  return F.length ? out : [null];
}

// ================================================================== the caps (triangles per class: the most over a part's
// paints and context variants). Each package edits only its own block: it raises its rows to the design's §6.3 allocation
// as its models land, and drops `old` from a row once that part's recipe keeps the models' contract (classed pieces of the
// allowed kinds, no coplanar overlap, no relief under 3 cm, a building's faces covered): until then section 4 checks it
// only for what today's models keep (its box, roles, runs, determinism). box: how far (m) a part's model may reach past
// its box at rest, where today's does (a search radar's feed boom): an allowance to drop, never to raise (the rule is
// 1.5 cm). dress / superDress: the Arley's dressing (her whole vessel's, by class). Filled with today's counts (727e2d2).
const CAPS = {
  // [WP16b] hulls and their dressing
  hbBowM: { old: true, midOnly: 0, mid: 1150, near: 0, fine: 0 },
  hbMidM: { old: true, midOnly: 0, mid: 862, near: 0, fine: 0 },
  hbSternM: { old: true, midOnly: 0, mid: 678, near: 0, fine: 0 },
  hbBowS: { old: true, midOnly: 0, mid: 686, near: 0, fine: 0 },
  hbMidS: { old: true, midOnly: 0, mid: 494, near: 0, fine: 0 },
  hbSternS: { old: true, midOnly: 0, mid: 402, near: 0, fine: 0 },
  hbBowL: { old: true, midOnly: 0, mid: 1402, near: 0, fine: 0 },
  hbMidL: { old: true, midOnly: 0, mid: 1230, near: 0, fine: 0 },
  hbSternL: { old: true, midOnly: 0, mid: 1238, near: 0, fine: 0 },
  hbBowX: { old: true, midOnly: 0, mid: 1388, near: 0, fine: 0 },
  hbMidX: { old: true, midOnly: 0, mid: 1238, near: 0, fine: 0 },
  hbSternX: { old: true, midOnly: 0, mid: 1284, near: 0, fine: 0 },
  ribHull: { old: true, midOnly: 0, mid: 3028, near: 0, fine: 0 },
  lcHull: { old: true, midOnly: 0, mid: 1300, near: 0, fine: 0 },
  pontoon: { old: true, midOnly: 0, mid: 684, near: 0, fine: 0 },
  stepHull: { old: true, midOnly: 0, mid: 1234, near: 0, fine: 0 },
  dress: { midOnly: 0, mid: 0, near: 0, fine: 0 },
  // [WP16c] superstructure, drive, kit
  bridgeM: { old: true, midOnly: 0, mid: 22, near: 0, fine: 0 },
  consoleS: { old: true, midOnly: 0, mid: 234, near: 0, fine: 0 },
  bridgeL: { old: true, midOnly: 0, mid: 22, near: 0, fine: 0 },
  deckhouseL: { old: true, midOnly: 0, mid: 12, near: 0, fine: 0 },
  stealthHouse: { old: true, midOnly: 0, mid: 12, near: 0, fine: 0 },
  mastLattice: { old: true, midOnly: 0, mid: 1228, near: 0, fine: 0 },
  mastPole: { old: true, midOnly: 0, mid: 260, near: 0, fine: 0 },
  funnel: { old: true, midOnly: 0, mid: 12, near: 0, fine: 0 },
  helipad: { old: true, midOnly: 0, mid: 12, near: 0, fine: 0 },
  hangar: { old: true, midOnly: 0, mid: 12, near: 0, fine: 0 },
  dieselM: { old: true, midOnly: 0, mid: 12, near: 0, fine: 0 },
  screwM: { old: true, midOnly: 0, mid: 536, near: 0, fine: 0 },
  rudderM: { old: true, midOnly: 0, mid: 144, near: 0, fine: 0 },
  dieselS: { old: true, midOnly: 0, mid: 12, near: 0, fine: 0 },
  turbine: { old: true, midOnly: 0, mid: 12, near: 0, fine: 0 },
  outboard: { old: true, midOnly: 0, mid: 1112, near: 0, fine: 0 },
  screwS: { old: true, midOnly: 0, mid: 536, near: 0, fine: 0 },
  screwL: { old: true, midOnly: 0, mid: 536, near: 0, fine: 0 },
  waterjet: { old: true, midOnly: 0, mid: 184, near: 0, fine: 0 },
  rudderL: { old: true, midOnly: 0, mid: 144, near: 0, fine: 0 },
  foilBow: { old: true, midOnly: 0, mid: 192, near: 0, fine: 0 },
  foilAft: { old: true, midOnly: 0, mid: 1104, near: 0, fine: 0 },
  bulkhead: { old: true, midOnly: 0, mid: 12, near: 0, fine: 0 },
  pump: { old: true, midOnly: 0, mid: 12, near: 0, fine: 0 },
  ballast: { old: true, midOnly: 0, mid: 12, near: 0, fine: 0 },
  dcLocker: { old: true, midOnly: 0, mid: 12, near: 0, fine: 0 },
  magazine: { old: true, midOnly: 0, mid: 12, near: 0, fine: 0 },
  torpDecoy: { old: true, midOnly: 0, mid: 12, near: 0, fine: 0 },
  superDress: { midOnly: 0, mid: 0, near: 0, fine: 0 },
  // [WP16d] naval weapons and sensors
  nRingM: { old: true, midOnly: 0, mid: 264, near: 0, fine: 0 },
  nHouse127: { old: true, midOnly: 0, mid: 20, near: 0, fine: 0 },
  nGun57: { old: true, midOnly: 0, mid: 324, near: 0, fine: 0 },
  nGun76: { old: true, midOnly: 0, mid: 324, near: 0, fine: 0 },
  nGun127: { old: true, midOnly: 0, mid: 324, near: 0, fine: 0 },
  nGun152: { old: true, midOnly: 0, mid: 324, near: 0, fine: 0 },
  ciws: { old: true, midOnly: 0, mid: 804, near: 0, fine: 0 },
  asm2: { old: true, midOnly: 0, mid: 108, near: 0, fine: 0 },
  asm4: { old: true, midOnly: 0, mid: 156, near: 0, fine: 0 },
  vls8: { old: true, midOnly: 0, mid: 204, near: 0, fine: 0 },
  torpTube: { old: true, midOnly: 0, mid: 836, near: 0, fine: 0 },
  nRadarAir: { old: true, midOnly: 0, mid: 460, near: 0, fine: 0, box: 0.54 }, // (box: today's feed boom reaches 0.54 m past its box at rest: drop it with the new model)
  nRadarFC: { old: true, midOnly: 0, mid: 692, near: 0, fine: 0 },
  nRadarSea: { old: true, midOnly: 0, mid: 460, near: 0, fine: 0, box: 0.4 }, // (box: likewise 0.40 m)
  decoy: { old: true, midOnly: 0, mid: 360, near: 0, fine: 0 },
};
// WP16 §6.3: the Arley's triangles at each tier (T2 [midOnly | mid], T1 [mid | near], T0 [mid | near | fine]), her parts as
// she flies (inner parts aren't built in flight)
const ARLEY = { T2: 28000, T1: 92000, T0: 128000 };
// the buildings (§3.1a "Hits": each side and top face at least 85 % covered within 0.5 m, roofs at the box top)
const BUILDINGS = ['bridgeM', 'bridgeL', 'deckhouseL', 'stealthHouse', 'hangar', 'funnel', 'consoleS'];

// ================================================================== 2. the model context
{
  const parts = (key) => ctx.partsFromDesign(ctx.templateRows(ctx.TEMPLATES[key]));
  const shipOf = (key) => { const ps = parts(key), V = ctx.shipCtx(ps); return { ps, V, own: new Map(ps.map((p) => [p, ctx.shipPartCtx(p, ps, V)])) }; };
  const A = shipOf('arley'), O = shipOf('olivar'), Z = shipOf('vizby'), PG = shipOf('pegazus'), OS = shipOf('osca'), CY = shipOf('cyclon');
  t('2 stealth: the Vizby only; aegis: the Arley only (two launchers, no hangar; the Olivar has a hangar)', Z.V.stealth && !A.V.stealth && !O.V.stealth && A.V.aegis && !O.V.aegis && !Z.V.aegis && !PG.V.aegis && !CY.V.aegis,
    short([A.V, O.V, Z.V]));
  const bayOf = (S1) => S1.ps.filter((p) => p.type === 'deckhouseL' && S1.own.get(p).bay).map((p) => p.x);
  t('2 bay: the Arley\'s after deckhouse (x -12), the Olivar\'s at x 0, one a ship', short(bayOf(A)) === '[-12]' && short(bayOf(O)) === '[0]', short([bayOf(A), bayOf(O)]));
  const eggOf = (S1) => S1.ps.filter((p) => p.type === 'nRadarFC' && S1.own.get(p).egg).map((p) => p.x);
  t('2 egg: the Olivar\'s forward fire-control radar (27.5), the Pegazus\' and the Osca\'s; none on the Arley (aegis) or the Vizby (stealth)',
    short(eggOf(O)) === '[27.5]' && short(eggOf(PG)) === '[9.5]' && short(eggOf(OS)) === '[9.5]' && !eggOf(A).length && !eggOf(Z).length, short([eggOf(O), eggOf(PG), eggOf(OS), eggOf(A), eggOf(Z)]));
  const NB = R('SHIP_NB'), nbAt = (S1, type, x) => S1.own.get(S1.ps.find((p) => p.type === type && Math.abs(p.x - x) < 1e-6)).nb;
  t('2 nb: the Olivar\'s deckhouses end to end with her bridge (x 14: fore and aft butted; x 0: fore; the bridge: aft)', nbAt(O, 'deckhouseL', 14) === (NB.fore | NB.aft) && nbAt(O, 'deckhouseL', 0) === NB.fore && nbAt(O, 'bridgeL', 26) === NB.aft,
    short([nbAt(O, 'deckhouseL', 14), nbAt(O, 'deckhouseL', 0), nbAt(O, 'bridgeL', 26)]));
  t('2 nb: the Arley\'s forward deckhouse stands 2 m clear of her bridge (WP16e closes the gap), hulls and inner parts never butted', nbAt(A, 'deckhouseL', 28) === 0 && A.ps.filter((p) => p.def.shull || p.def.inner).every((p) => A.own.get(p).nb === 0));
  // every wall, and the part turned: another deckhouse (14 × 5 × 12 m) against each face of one at the origin
  const H = PARTS.deckhouseL, mk = (type, x, y, extra) => ctx.makePart(type, x, y, extra || {});
  const nbWith = (x, y, z, rot, nrot) => { const h = mk('deckhouseL', 0, 0, { rot: rot || 0 }), b = mk('deckhouseL', x, y, { z, rot: nrot || 0 }), ps = [h, b]; return ctx.shipPartCtx(h, ps, ctx.shipCtx(ps)).nb; };
  const w = H.w, hh = H.h, D = H.depth;
  const walls = { fore: nbWith(w + 0.1, 0, 0), aft: nbWith(-w - 0.2, 0, 0), stbd: nbWith(0, 0, D + 0.25), port: nbWith(0, 0, -D - 0.05), far: nbWith(w + 0.5, 0, 0), off: nbWith(0, hh + 0.01, D), inside: nbWith(0.5, 0, 0) };
  t('2 nb: each wall by a box within 0.3 m of it (fore 1, aft 2, port 4, stbd 8); none 0.5 m off, nor beside the wall but higher; a box through the part butts what it reaches past',
    walls.fore === NB.fore && walls.aft === NB.aft && walls.stbd === NB.stbd && walls.port === NB.port && walls.far === 0 && walls.off === 0 && walls.inside === NB.fore, short(walls));
  const turned = { r1: nbWith(0, w / 2 + hh / 2 + 0.1, 0, 1), r2: nbWith(-w - 0.1, 0, 0, 2), r3: nbWith(0, -w / 2 - hh / 2 - 0.1, 0, 3), r1side: nbWith(0, 0, D + 0.1, 1, 1) };
  t('2 nb: in the part\'s own frame, its turn undone (turned a quarter, its fore wall faces up; its sides stay port and starboard)', turned.r1 === NB.fore && turned.r2 === NB.fore && turned.r3 === NB.fore && turned.r1side === NB.stbd, short(turned));
  const half = nbWith(w + 0.1, hh * 0.6, 0);
  t('2 nb: a box over less than half a wall leaves it free', half === 0, half);
  t('2 shipName: capitals, digits, spaces and hyphens, two words, 14 characters', ctx.shipName('Arley Berk Destroyer') === 'ARLEY BERK' && ctx.shipName('<img src=x onerror=1>') === 'IMG SRC' && ctx.shipName('a'.repeat(40)) === 'A'.repeat(14) && ctx.shipName(null) === '' && ctx.shipName('Ost-3 !!') === 'OST-3',
    short([ctx.shipName('Arley Berk Destroyer'), ctx.shipName('<img src=x onerror=1>'), ctx.shipName('Ost-3 !!')]));
  t('2 shipCtx: no hull number until WP16b\'s shipNumber; the name sanitised', A.V.no === null && ctx.shipCtx(A.ps, 0, 'Arley Berk').name === 'ARLEY BERK' && ctx.shipCtx(A.ps, 0, '***').name === null);
  const jet = ctx.partsFromDesign(ctx.templateRows(ctx.TEMPLATES.fs16)), PP = ctx.shipPaintOf(A.ps), PP2 = ctx.shipPaintOf(A.ps);
  t('2 PartPaint.ship: null for a design with no ship part; for a ship her context, her parts and of(p), cached until the layout changes', ctx.shipPaintOf(jet) === null && ctx.shipPaintOf([]) === null && PP === PP2 && PP.aegis && PP.parts === A.ps && PP.of(A.ps[7]).bay === 0 && R('PartPaint.ship') === null);
  A.ps[7].x += 0.5;
  t('2 PartPaint.ship: worked out again when a part moves', ctx.shipPaintOf(A.ps) !== PP);
  A.ps[7].x -= 0.5;
  // a mirrored pair spread apart in depth, one +z and the other -z (a sum of the places would stay where it was: the
  // Arley's four such pairs of ship parts, every one)
  const mirrored = A.ps.filter((p) => p.def.ship && ctx.partZ(p) > 0).map((p) => [p, A.ps.find((q) => q !== p && q.type === p.type && q.x === p.x && q.y === p.y && Math.abs(ctx.partZ(q) + ctx.partZ(p)) < 1e-9)]).filter((e) => e[1]);
  const spread = mirrored.map(([p, q]) => {
    const z0 = p.z, z1 = q.z, P0 = ctx.shipPaintOf(A.ps);
    p.z = ctx.partZ(p) + 0.5; q.z = ctx.partZ(q) - 0.5;
    const P1 = ctx.shipPaintOf(A.ps);
    p.z = z0; q.z = z1;
    return P1 !== P0 && ctx.shipPaintOf(A.ps) !== P1;
  });
  t('2 PartPaint.ship: worked out again when a mirrored pair spreads apart in depth (and when it comes back)', spread.length >= 4 && spread.every(Boolean), short({ pairs: spread.length, spread }));
  const PN = ctx.shipPaintOf(A.ps, 'Arley Berk Destroyer'), PN2 = ctx.shipPaintOf(A.ps, 'Arley Berk Destroyer'), PX = ctx.shipPaintOf(A.ps, '<b>x</b>'), P0 = ctx.shipPaintOf(A.ps);
  t('2 PartPaint.ship: the design\'s name as her transom carries it (shipName\'d), worked out again when it changes', PN.name === 'ARLEY BERK' && PN === PN2 && PX.name === 'B X' && P0.name === null && P0 !== PN,
    short([PN.name, PX.name, P0.name]));
  // CTX_USE: a row by type, style or shape, its fields sorted and cleaned; the key holds only those
  const CU = S.CTX_USE;
  CU.house = ['nb', 'bay', 'name', 'no', 'bogus'];
  const F1 = S.ctxUse(H), k1 = S.ctxPick(H, { nb: 5, bay: 1, stealth: true }).key, k0 = S.ctxPick(H, null).key, kA = S.ctxPick(PARTS.funnel, { nb: 5 }).key;
  CU.deckhouseL = (d) => (d.type === 'deckhouseL' ? ['stealth'] : []);
  const F2 = S.ctxUse(H);
  delete CU.house; delete CU.deckhouseL;
  t('2 CTX_USE: a row by type over style over shape; only stealth, aegis, nb, bay, egg (never no or name); the key from those alone; alone, a part has the context of a ship of that one part',
    short(F1) === '["bay","nb"]' && k1 === 'bay=1,nb=5' && k0 === 'bay=1,nb=0' && kA === '' && short(F2) === '["stealth"]' && S.ctxUse(H) === null, short([F1, k1, k0, kA, F2]));
}

// ================================================================== 3. the contract's tools
{
  const Gm = THREE.BufferGeometry, quadGeo = (x0, x1, y0, y1) => { const g = new Gm(); g.setAttribute('position', new THREE.Float32BufferAttribute([x0, y0, 0, x1, y0, 0, x1, y1, 0, x0, y1, 0], 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); return g; };
  const areaOf = (g, from = 0, cnt) => { let a = 0; const ps = [{ g, M: new THREE.Matrix4() }]; for (const T of trisOf(ps[0], from, cnt == null ? (g.index ? g.index.count : g.attributes.position.count) : cnt)) a += triNormal(T).area; return a; };
  // node(): the classes in order, a tail at the end of near, flags apart; no class: as ever
  const q = (x, tail) => { const g = quadGeo(x, x + 1, 0, 1); if (tail) g.userData.tail = tail; return g; };
  const node = (list) => S.node(list);
  const A1 = node([[q(0), 'shipVC', 'fine'], [q(1), 'shipVC', 'near'], [q(2), 'shipVC', 'midOnly'], [q(3), 'shipVC'], [q(4), 'shipVC', 'near'], [q(5), 'shipVC', 'mid', { tall: true }], [q(6), 'glass', 'near']]);
  const pv = A1.pieces.map(([g, k, fl]) => [k, fl, g.userData.runs]);
  t('3 node(): a kind\'s pieces in class order [midOnly | mid | near | fine]; tall pieces (tall: noPick too) and other kinds apart; no class is mid',
    pv.length === 3 && pv[0][0] === 'shipVC' && !pv[0][1] && short(pv[0][2]) === short({ own: true, midOnly: [0, 6], mid: [6, 6], near: [12, 12], tail: [24, 0], fine: [24, 6] }) && pv[1][1].tall && pv[1][1].noPick && short(pv[1][2].mid) === '[0,6]' && pv[2][0] === 'glass', short(pv));
  const AT = node([[q(0, 3), 'shipVC', 'near'], [q(1), 'shipVC', 'near'], [q(2), 'shipVC', 'mid']]), gT = AT.pieces[0][0], rT = gT.userData.runs, tx = trisOf({ g: gT, M: new THREE.Matrix4() }, rT.tail[0], 3)[0];
  t('3 node(): a near piece\'s tail (its last userData.tail index entries) at the end of the near run, after every near piece\'s body: the marked piece\'s own last triangle',
    short(rT) === short({ own: true, midOnly: [0, 0], mid: [0, 6], near: [6, 12], tail: [15, 3], fine: [18, 0] }) && Math.max(tx[0], tx[3], tx[6]) <= 1 + 1e-6, short(rT));
  const A2 = node([[q(0, 3), 'shipVC', 'near'], [q(1), 'shipVC', 'fine'], [q(2), 'shipVC', 'mid']]);
  t('3 node(): with a tail, a kind\'s fine pieces get a geometry of their own (every tier one range)', A2.pieces.length === 2 && A2.pieces[0][0].userData.runs.fine[1] === 0 && A2.pieces[1][0].userData.runs.fine[1] === 6, short(A2.pieces.map((p) => p[0].userData.runs)));
  let threw = false; try { node([[q(0), 'shipVC', 'huge']]); } catch (e) { threw = true; }
  t('3 node(): an unknown class is refused', threw);
  const A3 = node([[q(0), 'steel'], [q(1), 'steel'], [q(2), 'ink']]);
  t('3 node(): without classes, today\'s merge (no runs)', A3.pieces.length === 2 && !A3.pieces[0][0].userData.runs && A3.pieces[0].length === 2);
  // SG: closed primitives face out; paint on a camouflage skin goes to shipCamo; a kind put on everything
  const out = (g) => { const p = { g, M: new THREE.Matrix4() }, T = trisOf(p, 0, g.index.count); let bad = 0; const c = [0, 0, 0]; const P = g.attributes.position; for (let i = 0; i < P.count; i++) { c[0] += P.getX(i) / P.count; c[1] += P.getY(i) / P.count; c[2] += P.getZ(i) / P.count; } for (const t9 of T) { const { n } = triNormal(t9); if (!n) continue; const m = [(t9[0] + t9[3] + t9[6]) / 3 - c[0], (t9[1] + t9[4] + t9[7]) / 3 - c[1], (t9[2] + t9[5] + t9[8]) / 3 - c[2]]; if (n[0] * m[0] + n[1] * m[1] + n[2] * m[2] < -1e-9) bad++; } return { tris: T.length, bad }; };
  const sg = S.SG(null), prims = {};
  sg.box(-1, 1, -0.5, 0.5, -0.3, 0.3, S.SC.white); prims.box = out(sg.take().vc);
  sg.prism([[-1, -1], [1, -1], [1.2, 0.5], [0, 1.4], [-1.1, 0.4]], 0, 2, S.SC.white); prims.prism = out(sg.take().vc);
  sg.slab([[-2, -1], [2, -1], [1.5, 1], [-1.8, 1.2]], -0.5, 0.5, S.SC.white); prims.slab = out(sg.take().vc);
  sg.cyl([0, 0, 0], [0.3, 2, 0.1], 0.5, 0.3, S.SC.white, { seg: 16 }); prims.cyl = out(sg.take().vc);
  sg.cyl([0, 0, 0], [0, 0, 2], 0.5, 0.5, S.SC.white, { seg: 4, smooth: false }); prims.prism4 = out(sg.take().vc);
  sg.rod([0, 0, 0], [1, 1, 1], 0.03, S.SC.white); prims.rod = out(sg.take().vc);
  sg.lathe([[0.5, 0], [0.5, 1], [0.3, 1.4], [0.001, 1.5]], S.SC.white, { seg: 16 }); prims.lathe = out(sg.take().vc);
  sg.wall([3, 1, 2], [1, 0, 0]).box(-0.5, 0.5, 0, 1, 0, 0.2, S.SC.white).frame(); prims.walled = out(sg.take().vc);
  t('3 SG: every closed primitive\'s triangles face out (box, prism, slab, cyl, a faceted 4-sided one, rod, lathe, a box on a wall\'s frame)', Object.values(prims).every((p) => p.tris > 0 && p.bad === 0), short(prims));
  const camo = S.SG(ctx.SKINS.navySplinter);
  camo.box(0, 1, 0, 1, 0, 1, S.SC.paint(ctx.SKINS.navySplinter)).box(2, 3, 0, 1, 0, 1, S.SC.steelDark).box(4, 5, 0, 1, 0, 1, S.SC.k(S.SC.paint(ctx.SKINS.navySplinter), 0.9));
  const cp = camo.pieces('near'), plain = S.SG(ctx.SKINS.navyGrey);
  plain.box(0, 1, 0, 1, 0, 1, S.SC.paint(ctx.SKINS.navyGrey));
  const pp = plain.pieces('mid'), gl = S.SG(null);
  gl.quad([0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], S.SC.white).box(0, 1, 0, 1, 1, 2, S.SC.white);
  const gp = gl.pieces('near', null, 'glass');
  t('3 SG: paint (and a tone of it) on a camouflage skin goes to shipCamo, colours of their own to shipVC; on a plain skin all shipVC; a kind given takes all',
    cp.length === 2 && cp[0][1] === 'shipVC' && cp[0][0].index.count === 36 && cp[1][1] === 'shipCamo' && cp[1][0].index.count === 72 && cp[1][2] === 'near' && pp.length === 1 && pp[0][1] === 'shipVC' && gp.length === 1 && gp[0][1] === 'glass' && gp[0][0].index.count === 42,
    short([cp.map((p) => [p[1], p[0].index.count]), pp.map((p) => p[1]), gp.map((p) => [p[1], p[0].index.count])]));
  const c0 = S.SC.paint(ctx.SKINS.navyGrey), cs = S.SC.paint(ctx.SKINS.navySplinter), w1 = S.wear(c0, 1.234, 2, 3), w2 = S.wear(c0, 1.234, 2, 3), w3 = S.wear(c0, 7, 2, 3);
  t('3 SC and wear: linear colours as three\'s Color makes them; paint marked (white on a camouflage); wear deterministic, within ±3 %, keeping the mark',
    Math.abs(S.SC.lin('#8b939a')[0] - new THREE.Color('#8b939a').r) < 1e-12 && c0.paint && cs.paint && cs[0] === 1 && w1[0] === w2[0] && w1.paint && Math.abs(w1[0] / c0[0] - 1) <= 0.03 + 1e-12 && w1[0] !== w3[0] && !S.SC.steelDark.paint && S.SC.k(c0, 0.5).paint,
    short([w1, w3, c0]));
  // cutColour: area kept, the inside coloured on vertices of its own, every vertex on its triangle's plane, the tail kept
  const sq = S.SG(null);
  sq.quad([0, 0, 0], [4, 0, 0], [4, 2, 0], [0, 2, 0], S.SC.white).quad([0, 0, 0], [0, 2, 0], [0, 2, -1], [0, 0, -1], S.SC.white); // (a wall facing +z and one facing -x)
  const base = sq.take().vc;
  base.userData.tail = 3;
  const red = [1, 0, 0], cut = S.cutColour(base, [[[1, 0.5], [3, 0.5], [3, 1.5], [1, 1.5]]], red, 'side+');
  const col = cut.attributes.color, I = cut.index;
  let inA = 0, red3 = 0, mixed = 0;
  for (let j = 0; j < I.count; j += 3) {
    const r = [0, 1, 2].map((q2) => col.getX(I.getX(j + q2)) === 1 && col.getY(I.getX(j + q2)) === 0);
    const T9 = trisOf({ g: cut, M: new THREE.Matrix4() }, j, 3)[0];
    if (r.every(Boolean)) { red3++; inA += triNormal(T9).area; } else if (r.some(Boolean)) mixed++;
  }
  const flatOK = (() => { const P = cut.attributes.position; for (let i = 0; i < P.count; i++) { const x = P.getX(i), z = P.getZ(i); if (!(Math.abs(z) < 1e-9 || Math.abs(x) < 1e-9)) return false; } return true; })();
  t('3 cutColour: the wall cut along the polygon (area kept), 2 m² coloured on vertices of its own (no mixed triangle), the other wall untouched, the tail its last triangles',
    Math.abs(areaOf(cut) - areaOf(base)) < 1e-9 && Math.abs(inA - 2) < 1e-9 && mixed === 0 && flatOK && cut.userData.tail === 3 && triNormal(trisOf({ g: cut, M: new THREE.Matrix4() }, I.count - 3, 3)[0]).n[0] < -0.99,
    short({ area: [areaOf(cut), areaOf(base)], inA, red3, mixed, tail: cut.userData.tail }));
  const hole = S.cutColour(base, [[[1, 0.5], [3, 0.5], [3, 1.5], [1, 1.5]]], null, 'side+'), plan = S.cutColour(base, [[[1, 0.5], [3, 0.5], [3, 1.5], [1, 1.5]]], red, 'plan');
  const two = S.cutColour(S.cutColour(base, [[[0.5, 0.5], [1.5, 0.5], [1.5, 1.5], [0.5, 1.5]]], (p, n, old) => old.map((c) => c * 0.5), 'side+'), [[[1, 0], [2, 0], [2, 2], [1, 2]]], (p, n, old) => old.map((c) => c * 0.5), 'side+');
  let quarter = 0; { const C = two.attributes.color, I2 = two.index; for (let j = 0; j < I2.count; j += 3) { const ok = [0, 1, 2].every((q2) => Math.abs(C.getX(I2.getX(j + q2)) - S.SC.white[0] * 0.25) < 1e-6); if (ok) quarter += triNormal(trisOf({ g: two, M: new THREE.Matrix4() }, j, 3)[0]).area; } }
  t('3 cutColour: null cuts the inside away (a hole for a recess); plan leaves walls alone; a colour of the old one, each vertex once (two polygons overlapping: their overlap a quarter as bright, 0.5 m²)',
    Math.abs(areaOf(hole) - (areaOf(base) - 2)) < 1e-9 && plan.index.count === base.index.count && Math.abs(quarter - 0.5) < 1e-9, short({ hole: areaOf(hole), quarter }));
  // far: the default box in the skin's paint, its top band; a FAR row; inner parts none
  const fb = S.far(PARTS.deckhouseL, 'navyGrey'), f2 = S.far(PARTS.deckhouseL, 'navyGrey');
  S.FAR.funnel = () => ({ top: { h: 0.8, rgb: S.SC.soot } });
  const ff = S.far(PARTS.funnel, 'navyGrey');
  S.FAR.mastPole = () => null;
  const fn = S.far(PARTS.mastPole, null);
  delete S.FAR.funnel; delete S.FAR.mastPole;
  const fc = ff.attributes.color, sootN = (() => { let n = 0; for (let i = 0; i < fc.count; i++) if (Math.abs(fc.getX(i) - S.SC.soot[0]) < 1e-6) n++; return n; })();
  t('3 far: the box in the skin\'s paint (12 triangles, one geometry cached), a FAR row\'s black top band, null for nothing far, none inside a hull', fb && fb.index.count === 36 && fb === f2 && Math.abs(fb.attributes.color.getX(0) - S.SC.lin('#8b939a')[0]) < 1e-6 && ff.index.count === 60 && sootN === 20 && fn === null && S.far(PARTS.turbine) === null,
    short({ fb: fb && fb.index.count, ff: ff.index.count, sootN }));
  // FIT: every fitting builds, classed, of the allowed kinds, deterministic, with no coplanar overlap or relief under 3 cm
  const SKs = ctx.SKINS.navyGrey, fits = {
    railRun: () => S.FIT.railRun([[0, 0, 0], [6, 0, 0], [9, 0.3, 2]], { S: SKs }), hatch: () => S.FIT.hatch(1, 0.8, { at: [1, 2, 3], yaw: 0.3, S: SKs }),
    door: () => S.FIT.door(0.8, 1.9, { at: [0, 0, 2], n: [0, 0, 1], S: SKs }), porthole: () => S.FIT.porthole(0.2, { at: [1, 1.5, -2], n: [0, 0, -1], S: SKs }),
    windowBand: () => S.FIT.windowBand([[-2, 0], [2, 1]], { at: [3, 2, 0], n: [1, 0, 0], panes: 5, visor: 0.25, S: SKs }), ladder: () => S.FIT.ladder(3, { at: [0, 0, 1], n: [0, 0, 1], S: SKs }),
    ladderUp: () => S.FIT.ladder(0, { at: [0, 0, 0], to: [2, 3, 0], S: SKs }), vent: () => S.FIT.vent('mushroom', { at: [0, 0, 0], S: SKs }), goose: () => S.FIT.vent('gooseneck', { at: [0, 0, 0], yaw: 1 }),
    louvre: () => S.FIT.vent('louvre', { at: [0, 1, 1], n: [0, 0, 1], S: SKs }), navLight: () => S.FIT.navLight('green', { at: [0, 0, 0] }), whip: () => S.FIT.whip(9, { at: [0, 0, 0] }),
    searchlight: () => S.FIT.searchlight(0.25, { at: [0, 0, 0], yaw: 0.5 }), raft: () => S.FIT.raft({ at: [0, 1, 0] }), bitts: () => S.FIT.bitts({ at: [0, 0, 0] }), chock: () => S.FIT.chock({ at: [0, 0, 0] }), cleat: () => S.FIT.cleat({ at: [0, 0, 0] }),
  };
  const fitBad = [], fitHash = [];
  for (const [k, f] of Object.entries(fits)) {
    const a = f(), b = f(), mm = node(a.map((p) => [...p]));
    const ps = pieces(mm), allOK = a.every((p) => S.KINDS.has(p[1]) && S.CLS.includes(p[2]));
    const T = drawnSet(ps, 'T0'), co = planePairs(T, 0, 0.001), re = planePairs(T, 0.001, 0.0299);
    if (!allOK || co.length || re.length || hashLook(node(b)) !== hashLook(mm)) fitBad.push(`${k} ${short({ allOK, co, re })}`);
    fitHash.push(k + ':' + T.length);
  }
  t('3 FIT: every fitting builds classed pieces of the allowed kinds, twice the same, no coplanar overlap, no relief under 3 cm', !fitBad.length, fitBad.join(' | ') || fitHash.join(' '));
  const wp = fits.whip(), wb = new THREE.Box3().setFromBufferAttribute(wp[0][0].attributes.position), rr = fits.railRun(), rb = new THREE.Box3().setFromBufferAttribute(rr[0][0].attributes.position);
  const ph = fits.porthole(), wbnd = fits.windowBand();
  t('3 FIT: a whip is tall (never picked, never casting), 6 m at most, Ø 5 cm at its foot; a rail stands 1 m; recesses give their opening to cut (porthole side-, window band end+)',
    wp[0][3] && wp[0][3].tall && wp[0][2] === 'fine' && wb.max.y - wb.min.y <= 6 + 1e-9 && wb.max.x - wb.min.x <= 0.06 && Math.abs(rb.max.y - 1.3) < 1e-6 && ph.hole[0].proj === 'side-' && ph.hole[0].poly.length === 12 && wbnd.hole[0].proj === 'end+' && wbnd.some((p) => p[1] === 'glass' && p[2] === 'near'),
    short({ whip: [wb.min, wb.max], rail: rb.max.y, ph: ph.hole[0].proj, wb: wbnd.hole[0].proj }));
}

// The contract's checks on a part's model (pieces at rest, ps) for one context and paint: its pieces' kinds and classes,
// every midOnly piece with a near twin over the same planes (area for area), no coplanar overlap or relief under 3 cm in a
// drawn set, a building's coverage. Lists of what's wrong, by check.
function strictIssues(d, ps, cx, sk, building) {
  const out = { kind: [], twin: [], coplanar: [], relief: [], cover: [] };
  for (const pc of ps) { const Rn = runsOf(pc.g); if (!(S.KINDS.has(pc.kind) && Rn && Rn.own)) out.kind.push(`${pc.kind}${Rn && Rn.own ? '' : ' unclassed'}`); }
  const plane = (T9) => { const { n: nn, area } = triNormal(T9); return nn ? { key: nn.map((c) => Math.round(c * 200)).join(',') + '|' + Math.round((nn[0] * T9[0] + nn[1] * T9[1] + nn[2] * T9[2]) * 1000), area } : null; };
  const sum = (cls) => { const mp = new Map(); for (const pc of ps) { const Rn = runsOf(pc.g); if (!Rn) continue; for (const T9 of trisOf(pc, Rn[cls][0], Rn[cls][1])) { const p = plane(T9); if (p) mp.set(p.key, (mp.get(p.key) || 0) + p.area); } } return mp; };
  const mo = sum('midOnly');
  if (mo.size) { const ne = sum('near'); for (const [key, a] of mo) { const b = ne.get(key) || 0; if (Math.abs(a - b) > Math.max(1e-4, a * 0.01)) { out.twin.push(`${key}: midOnly ${a.toFixed(3)} m², near ${b.toFixed(3)}`); break; } } }
  for (const tier of ['T2', 'T1', 'T0']) {
    const T = drawnSet(ps, tier), co = planePairs(T, 0, 0.001, 2), re = planePairs(T, 0.001, 0.0299, 2);
    if (co.length) out.coplanar.push(`${tier} ${short(co)}`);
    if (re.length) out.relief.push(`${tier} ${short(re)}`);
  }
  if (building) {
    const C = S.coverage(d, cx, sk), low = ['fore', 'aft', 'port', 'stbd', 'top'].filter((f) => C[f].cover < 0.85 || C[f].recess > 2.4);
    if (low.length || Math.abs(C.roof - d.h / 2) > 0.015) out.cover.push(short(C));
  }
  return out;
}

// the checks themselves, on a test part built through the contract (S.BUILD.__wp16aTest: a 14 × 5 × 12 m house, walls
// 0.1 m in from its box, a window band cut into its fore wall, a door, its roof plain (midOnly) and marked (near) at the
// box top) and on copies of it each broken one way: they must find exactly what was broken
{
  const SGc = S.SG, SC = S.SC, FIT = S.FIT, CU = S.cutColour;
  S.BUILD.__wp16aTest = (d, flip, skin, cx) => {
    const Sk = skin ? ctx.SKINS[skin] : null, paint = SC.paint(Sk), w = d.w / 2, h = d.h / 2, D = d.depth / 2, e = 0.1, bad = d.bad || '', g = SGc(Sk), list = [];
    g.box(-w + e, w - e, -h, h - 0.3, -D + e, D - e, paint, '-y+y+x');
    list.push(...g.pieces('mid'));
    // the fore wall, its window band cut out of it
    g.quad([w - e, -h, -D + e], [w - e, -h, D - e], [w - e, h - 0.3, D - e], [w - e, h - 0.3, -D + e], paint);
    const wb = FIT.windowBand([[-3, 0.5], [3, 1.6]], { at: [w - e, -h, 0], n: [1, 0, 0], panes: 5, S: Sk });
    list.push([CU(g.take().vc, [wb.hole[0].poly], null, wb.hole[0].proj), 'shipVC', 'mid']);
    list.push(...wb, ...FIT.door(0.8, 1.9, { at: [w * 0.5, -h, D - e], n: [0, 0, 1], S: Sk }));
    // the roof: a slab to the box's edges, its top plain (midOnly) and marked (near) over the same planes
    g.box(-w, w, h - 0.3, h - 0.01, -D, D, paint, '+y');
    list.push(...g.pieces('mid'));
    g.quad([-w, h, -D], [-w, h, D], [w, h, D], [w, h, -D], SC.deck).quad([-w, h - 0.01, -D], [-w, h, -D], [w, h, -D], [w, h - 0.01, -D], paint).quad([-w, h - 0.01, D], [w, h - 0.01, D], [w, h, D], [-w, h, D], paint).quad([w, h - 0.01, -D], [w, h, -D], [w, h, D], [w, h - 0.01, D], paint).quad([-w, h - 0.01, -D], [-w, h - 0.01, D], [-w, h, D], [-w, h, -D], paint);
    const top = g.take().vc;
    list.push([top.clone(), 'shipVC', 'midOnly']);
    if (!bad.includes('twin')) list.push([CU(top, [[[-2, -2], [2, -2], [2, 2], [-2, 2]]], SC.yellow, 'plan'), 'shipVC', 'near']);
    if (bad.includes('coplanar')) { g.quad([-w + e, -h + 1, D - e], [-w + e + 2, -h + 1, D - e], [-w + e + 2, -h + 2, D - e], [-w + e, -h + 2, D - e], SC.rust); list.push(...g.pieces('near')); }
    if (bad.includes('relief')) { g.box(-w + 1, -w + 3, -h + 1, -h + 2, D - e, D - e + 0.01, SC.rust, '-z'); list.push(...g.pieces('near')); }
    if (bad.includes('kind')) { g.box(-1, 1, -1, 1, -1, 1, SC.white); list.push([g.take().vc, 'steel', 'mid']); }
    if (bad.includes('cover')) { list.splice(0, 1); g.box(-w + 3, w - e, -h, h - 0.3, -D + e, D - e, paint, '-y+y+x'); list.push(...g.pieces('mid')); }
    return S.node(list);
  };
  const mk = (bad) => ({ ...PARTS.deckhouseL, type: '__wp16aTest' + (bad || ''), body3d: '__wp16aTest', bad, ship: true });
  const issues = (bad) => { const d = mk(bad), r = strictIssues(d, pieces(model(d, false, 'navyGrey', null)), null, 'navyGrey', true); return Object.fromEntries(Object.entries(r).filter(([, v]) => v.length).map(([k2, v]) => [k2, v.length])); };
  const good = issues(''), found = {};
  for (const b of ['twin', 'coplanar', 'relief', 'kind', 'cover']) found[b] = issues(b);
  t('4 the contract\'s checks pass a part built to it (walls, a window band cut into its wall, a door, a roof plain and marked) and find each fault put into a copy, and only it',
    !Object.keys(good).length && Object.entries(found).every(([b, r]) => Object.keys(r).length === 1 && r[b] > 0), short({ good, found }));
  delete S.BUILD.__wp16aTest;
}

// ================================================================== 4. every ship part's model
{
  const inBox = [], tallList = [], roleBad = [], runBad = [], kindBad = [], twinBad = [], coplanar = [], relief = [], coverBad = [], detBad = [];
  const CLS = S.CLS, cos1 = Math.cos(Math.PI / 180);
  let nModels = 0, nNew = 0;
  const counts = {};
  for (const k in PARTS) {
    const d = PARTS[k];
    if (!d.ship) continue;
    const row = CAPS[k], strict = row && !row.old, cnt = { midOnly: 0, mid: 0, near: 0, fine: 0 };
    if (strict) nNew++;
    for (const cx of variants(d)) for (const sk of SKINS4) {
      const m = model(d, false, sk, cx), ps = pieces(m), n = { midOnly: 0, mid: 0, near: 0, fine: 0 };
      nModels++;
      for (const pc of ps) {
        const Rn = runsOf(pc.g), ic = pc.g.index ? pc.g.index.count : Rn && !Rn.own ? pc.g.attributes.position.count : -1;
        if (!Rn || ic < 0) { runBad.push(`${k} no runs, or classed runs with no index`); continue; }
        let at = 0;
        for (const c of CLS) { if (Rn[c][0] !== at) runBad.push(`${k} ${c} starts at ${Rn[c][0]}, not ${at}`); at += Rn[c][1]; n[c] += Rn[c][1] / 3; }
        if (at !== ic || Rn.tail[0] + Rn.tail[1] !== Rn.near[0] + Rn.near[1] || Rn.tail[0] < Rn.near[0]) runBad.push(`${k} runs ${short(Rn)} over ${ic}`);
        if (pc.fl && pc.fl.tall) tallList.push(k);
      }
      for (const c of CLS) cnt[c] = Math.max(cnt[c], n[c]);
      if (sk !== null && sk !== 'navySplinter') continue; // (the shapes don't change with a plain paint: their checks once, and on a camouflage)
      // inside its clash shape (its box for most; the Gun House its outline prism, the ring its lathe outline), at rest
      const Sh = ctx.clashShape(d, false), hd = (d.depth || d.w) / 2, dep = Sh.depth || d.depth || d.w;
      let worst = 0;
      for (const pc of ps) {
        if (pc.fl && pc.fl.tall) continue;
        const P = pc.g.attributes.position;
        for (let i = 0; i < P.count; i++) {
          v3.fromBufferAttribute(P, i).applyMatrix4(pc.M);
          worst = Math.max(worst, Math.abs(v3.x) - d.w / 2, Math.abs(v3.y) - d.h / 2, Math.abs(v3.z) - hd);
          if (Sh.box || d.shull) continue;
          let s = ctx.clashSpan(Sh, v3.y);
          if (!s) { const a = ctx.clashSpan(Sh, v3.y - 0.003), c = ctx.clashSpan(Sh, v3.y + 0.003); s = a && c ? [Math.min(a[0], c[0]), Math.max(a[1], c[1]), a[2] || c[2]] : a || c; }
          if (!s) { worst = 9; continue; }
          const e = s[2] ? 0 : Sh.pad, lo = s[0] - e, hi = s[1] + e;
          worst = Math.max(worst, Sh.round && !s[2] ? Math.hypot(v3.x - (lo + hi) / 2, v3.z) - (hi - lo) / 2 : Math.max(lo - v3.x, v3.x - hi, Math.abs(v3.z) - (s[2] ? hd : dep / 2 + e)));
        }
      }
      if (worst > Math.max(0.015, (row && row.box) || 0)) inBox.push(`${k}${sk ? '|' + sk : ''}${cx ? short(cx) : ''} ${worst.toFixed(3)}`);
      if (!strict) continue;
      const iss = strictIssues(d, ps, cx, sk, BUILDINGS.includes(k));
      for (const [name, list] of Object.entries({ kind: kindBad, twin: twinBad, coplanar, relief, cover: coverBad })) for (const x of iss[name]) list.push(`${k}${cx ? short(cx) : ''}${sk ? '|' + sk : ''} ${x}`);
    }
    counts[k] = cnt;
    // its roles at their pivots (§3.3's limits)
    const L = (f) => f(d), want = {};
    const st = d.style;
    if (d.shull && d.shull.ends && d.shull.ends.fore === 'ramp') { const Rp = ctx.shRampLay(d); want.shRamp = [Rp.x, Rp.y, 0]; }
    if (st === 'screw') want.shScrew = [0, 0, 0];
    if (st === 'rudder') want.shRud = [ctx.shRudderLay(d).xs, 0, 0];
    if (st === 'outboard') want.shOut = [ctx.shOutboardLay(d).cl, 0, 0];
    if (st === 'waterjet') want.shJet = [ctx.shJetLay(d).xn, 0, 0];
    if (d.shape === 'tgun') { const ty = ctx.gunLayout(d).ty; want.yaw = [0, ty, 0]; want.pitch = [0, ty, 0]; want.recoil = [0, ty, 0]; if (Math.abs(ty - (-d.h / 2 + d.aim.pivot * d.h)) > 1e-9) roleBad.push(`${k} trunnion ${ty}`); }
    if (d.shape === 'tradar') { const Rd = ctx.radarLayout(d); if (Rd.track) { want.yaw = [0, Rd.ty, 0]; want.pitch = [0, Rd.ty, 0]; } else want.antenna = [0, Rd.ant.y, 0]; }
    if (st === 'nvCiws') { const Lc = ctx.nvCiwsLay(d); want.nvYaw = [0, Lc.yb, 0]; want.nvPitch = [Lc.gun.x, Lc.gun.y, 0]; want.nvSpin = [Lc.gun.x, Lc.gun.y, 0]; }
    if (st === 'nvAsm' || st === 'nvVls') for (let i = 0; i < d.weapon.ammo; i++) want['nvCap' + i] = null;
    void L;
    const got = {};
    (function walk(n, M) { for (const s of n.subs) { const Lm = new THREE.Matrix4().compose(new THREE.Vector3(...(s.pos || [0, 0, 0])), new THREE.Quaternion().setFromEuler(new THREE.Euler(...(s.rot || [0, 0, 0]))), new THREE.Vector3(1, 1, 1)), W = new THREE.Matrix4().multiplyMatrices(M, Lm); if (s.role) got[s.role] = new THREE.Vector3().setFromMatrixPosition(W).toArray(); walk(s, W); } })(model(d, false, null), new THREE.Matrix4());
    for (const [role, at] of Object.entries(want)) {
      if (!got[role]) roleBad.push(`${k} no ${role}`);
      else if (at && Math.hypot(got[role][0] - at[0], got[role][1] - at[1], got[role][2] - at[2]) > 1e-6) roleBad.push(`${k} ${role} at ${short(got[role])}, not ${short(at)}`);
    }
    // two builds the same (the model built afresh, the cache's entries for it cleared)
    const h1 = hashLook(model(d, false, 'navySplinter'));
    for (const key of [...S.models.keys()]) if (key === k || key.startsWith(k + '|')) S.models.delete(key);
    const h2 = hashLook(model(d, false, 'navySplinter'));
    if (h1 !== h2) detBad.push(k);
  }
  const nShip = Object.values(PARTS).filter((d) => d.ship).length;
  t(`4 every ship part's model in every paint and context variant (${nModels} of ${nShip} parts) has its runs in order over an index`, !runBad.length && nShip === 59, runBad.slice(0, 6).join('; '));
  t('4 every ship part\'s model lies inside its box (the Gun House in its outline prism, the ring in its lathe outline), at rest', !inBox.length, inBox.slice(0, 8).join('; ') + (tallList.length ? ` (tall rods exempt: ${[...new Set(tallList)].join(' ')})` : ''));
  t('4 every role of §3.3\'s limits at its pivot (ramp, screws, rudders, outboard, waterjet, the guns\' trunnions, radars, the close-in gun, the canisters\' and cells\' covers)', !roleBad.length, roleBad.slice(0, 6).join('; '));
  t('4 two builds of every ship part\'s model are the same', !detBad.length, detBad.join(' '));
  t(`4 parts rebuilt to the contract (${nNew} of ${nShip}): every piece classed and of the allowed kinds (shipVC, shipCamo, glass)`, !kindBad.length, kindBad.slice(0, 6).join('; '));
  t('4 ... every midOnly piece with its near twin over the same planes', !twinBad.length, twinBad.slice(0, 4).join('; '));
  t('4 ... no two triangles of a drawn set (T2, T1, T0) coplanar and overlapping', !coplanar.length, coplanar.slice(0, 4).join('; '));
  t('4 ... nothing proud or recessed by less than 3 cm in a drawn set', !relief.length, relief.slice(0, 4).join('; '));
  t('4 ... every building\'s side and top faces 85 % covered within 0.5 m, recesses 2.4 m at most, its roof at its box top', !coverBad.length, coverBad.slice(0, 3).join('; '));
  // today's buildings, measured (for the packages: where they start)
  const today = BUILDINGS.map((k) => { const C = S.coverage(PARTS[k], null, null); return `${k} ${['fore', 'aft', 'port', 'stbd', 'top'].map((f) => Math.round(C[f].cover * 100)).join('/')} roof ${(C.roof - PARTS[k].h / 2).toFixed(2)}`; });
  console.log('      (coverage today, fore/aft/port/stbd/top %, roof against the box top: ' + today.join('; ') + ')');

  // ================================================================ 5. the caps
  const over = [];
  for (const [k, c] of Object.entries(counts)) {
    const row = CAPS[k];
    if (!row) { over.push(`${k}: no caps row`); continue; }
    for (const q of CLS) if (c[q] > row[q]) over.push(`${k} ${q} ${c[q]} > ${row[q]}`);
  }
  t('5 every ship part\'s triangles, class by class, within its caps row', !over.length, over.slice(0, 8).join('; '));
  const arley = ctx.templateRows(ctx.TEMPLATES.arley).map((r) => PARTS[r.type]).filter((d) => d && !d.inner);
  const tier = (from, list) => arley.reduce((s, d) => s + list.reduce((a, q) => a + (CAPS[d.type] ? CAPS[d.type][q] : 0), 0), 0) + ['dress', 'superDress'].reduce((s, k) => s + list.reduce((a, q) => a + CAPS[k][q], 0), 0);
  const sums = { T2: tier('T2', ['midOnly', 'mid']), T1: tier('T1', ['mid', 'near']), T0: tier('T0', ['mid', 'near', 'fine']) };
  const real = { T2: 0, T1: 0, T0: 0 };
  for (const d of arley) { const c = counts[d.type]; if (!c) continue; real.T2 += c.midOnly + c.mid; real.T1 += c.mid + c.near; real.T0 += c.mid + c.near + c.fine; }
  t(`5 the Arley's caps sum within §6.3 (T2 ${sums.T2} ≤ ${ARLEY.T2}, T1 ${sums.T1} ≤ ${ARLEY.T1}, T0 ${sums.T0} ≤ ${ARLEY.T0}; her models now ${real.T2} / ${real.T1} / ${real.T0})`,
    sums.T2 <= ARLEY.T2 && sums.T1 <= ARLEY.T1 && sums.T0 <= ARLEY.T0 && real.T1 <= sums.T1);
}

// ================================================================== 6. VesselMesh
{
  const parts = (key) => ctx.partsFromDesign(ctx.templateRows(ctx.TEMPLATES[key]));
  // an old jet and tank: their models before any ship was built (section 1 built every model already: built afresh here)
  const oldHash = (key) => { const ps = parts(key); for (const p of ps) for (const k2 of [...S.models.keys()]) if (k2 === p.type || k2.startsWith(p.type + '|')) S.models.delete(k2); const H = hasher(); for (const p of ps) H.s(hashModel(model(p.def, !!p.flip, p.skin))); return H.get(); };
  const jet0 = oldHash('fs16'), tank0 = oldHash('tk34');
  const A = parts('arley'), vmA = new P3.VesselMesh(A, {});
  let meshes = 0, hooks = 0, runs = 0, castBad = 0;
  vmA.group.traverse((o) => {
    if (!o.isMesh) return;
    meshes++;
    if (o.userData.runs) runs++;
    if (Object.prototype.hasOwnProperty.call(o, 'onBeforeRender')) hooks++;
    const rig = vmA.items.get(o.userData.part);
    if (rig && o.castShadow !== (!rig.small)) castBad++;
  });
  t('6 the Arley today: 72 meshes as before, every one with its runs (all mid), none with range hooks, each casting as rig.small says', meshes === 72 && runs === 72 && hooks === 0 && castBad === 0, short({ meshes, runs, hooks, castBad }));
  const ctxs = A.filter((p) => p.def.ship).map((p) => S.ctxOf(p));
  t('6 the context worked out once per ship part object, frozen, the vessel\'s fields in each (the Arley aegis)', ctxs.every((c) => c && Object.isFrozen(c) && c.aegis === true && c.stealth === false && 'nb' in c));
  // a split: the bow half's parts are the same objects: its new VesselMesh keeps their context (the very objects)
  const bow = A.filter((p) => p.x > 30), before = bow.map((p) => S.ctxOf(p)), vmB = new P3.VesselMesh(bow, {});
  t('6 a split\'s half keeps its parts\' context (the same objects, not worked out again for the half)', bow.every((p, i) => S.ctxOf(p) === before[i]) && vmB.list.length === bow.length);
  vmB.dispose();
  // the hangar: afresh on every VesselMesh; a move that changes a part's key rebuilds that part, in its place
  const O = parts('olivar'), CU = S.CTX_USE;
  CU.house = ['nb', 'bay'];
  const vmH = new P3.VesselMesh(O, { builder: true }), dh = O.find((p) => p.type === 'deckhouseL' && p.x === 14), rig0 = vmH.items.get(dh), i0 = vmH.list.indexOf(rig0), key0 = rig0.ctxKey, others = vmH.list.filter((r) => r !== rig0);
  const sv = { parts: O }, so = { dt: 0.016, time: 0 };
  vmH.sync(sv, so);
  const same = vmH.items.get(dh) === rig0;
  dh.x -= 3; // (off the bridge: its fore wall free)
  vmH.sync(sv, so);
  const rig1 = vmH.items.get(dh);
  t('6 the hangar: a move that changes a part\'s context key (a wall no longer butted) builds that part again in its place; the rest kept',
    same && rig1 !== rig0 && rig1.ctxKey !== key0 && vmH.list.indexOf(rig1) === i0 && others.every((r) => vmH.list.includes(r)) && vmH.pickables.length === vmH.list.reduce((s, r) => s + r.meshes.length, 0), short({ key0, key1: rig1.ctxKey }));
  dh.x += 3;
  delete CU.house;
  for (const k2 of [...S.models.keys()]) if (k2.startsWith('deckhouseL|')) S.models.delete(k2);
  vmH.dispose();
  // the dressing: dressRig hangs classed pieces on a rig in the vessel's frame; a layout change drops them and calls the hooks
  const C = parts('cyclon'), vmC = new P3.VesselMesh(C, { builder: true }), hull = C.find((p) => p.type === 'hbMidM'), rigH = vmC.items.get(hull);
  const calls0 = S.dressCalls();
  const sg = S.SG(ctx.SKINS.patrolWhite);
  sg.box(-1, 1, 3, 3.6, -0.3, 0.3, S.SC.paint(ctx.SKINS.patrolWhite));
  const pcs = sg.pieces('mid');
  sg.box(-1, 1, 3.6, 4, -0.3, 0.3, S.SC.steelDark);
  pcs.push(...sg.pieces('near'));
  sg.rod([0, 4, 0], [0, 9, 0], 0.025, S.SC.white);
  pcs.push(...sg.pieces('fine', { tall: true }));
  sg.quad([-1, 3, 0.31], [1, 3, 0.31], [1, 3.6, 0.31], [-1, 3.6, 0.31], S.SC.white);
  pcs.push(...sg.pieces('near', null, 'glass'));
  S.dressRig(vmC, rigH, pcs);
  const dm = rigH.dressMeshes, byCls = (fl) => dm.find((m) => (fl === 'tall' ? m.userData.tall : !m.userData.tall && !!m.material.userData.glass === (fl === 'glass')));
  const solid = byCls('solid'), tall = byCls('tall'), glass = byCls('glass');
  t('6 dressRig: in rig.dress (in the vessel group), the rig\'s materials, ranges and hooks on classed meshes, never picked; casting only with a mid run, never tall rods or glass',
    rigH.dress.parent === vmC.group && dm.length === 3 && solid.castShadow && !tall.castShadow && !glass.castShadow && solid.userData.shRange[1] === 36 && Object.prototype.hasOwnProperty.call(solid, 'onBeforeShadow') && tall.userData.noPick && solid.material === rigH.mats.shipVC && rigH.matList.includes(solid.material),
    short({ n: dm.length, cast: [solid.castShadow, tall.castShadow, glass.castShadow], sh: solid.userData.shRange }));
  // the hooks set the range on the shared geometry just round a draw and put it back
  const D = solid.geometry.drawRange;
  solid.onBeforeRender(); const inDraw = [D.start, D.count]; solid.onAfterRender(); const afterDraw = [D.start, D.count];
  solid.onBeforeShadow(); const inShadow = [D.start, D.count]; solid.onAfterShadow();
  t('6 the range hooks: [mid | near | fine] for a draw, [midOnly | mid] for the shadow, the whole after (a raycast sees every triangle)', short(inDraw) === '[0,72]' && short(inShadow) === '[0,36]' && afterDraw[0] === 0 && afterDraw[1] === Infinity, short({ inDraw, inShadow, afterDraw }));
  // fade (a loose part in the hangar) and back; X-ray: mid only, glass and tall rods hidden, back
  vmC.setOpacity(hull, 0.4);
  const faded = dm.every((m) => !m.castShadow);
  vmC.setOpacity(hull, 1);
  const back = solid.castShadow && !tall.castShadow && !glass.castShadow;
  P3.xray = true; vmC.setXray(true);
  const xr = [short(solid.userData.range), glass.visible, tall.visible];
  vmC.setXray(false); P3.xray = false;
  t('6 fade: see-through dressing casts nothing, and back as before; X-ray: the mid run only, glass and tall rods hidden; then back', faded && back && xr[0] === '[0,36]' && xr[1] === false && xr[2] === false && short(solid.userData.range) === '[0,72]' && glass.visible && tall.visible, short({ faded, back, xr }));
  // the bake: a tier's hiding ignored, other hiding kept; a classed mesh's [mid | near | fine]
  const list = [];
  solid.visible = false; solid.userData.tierHidden = true; glass.visible = false;
  S.bakeList(rigH, list);
  const inList = list.map((it) => it.o);
  solid.visible = true; delete solid.userData.tierHidden; glass.visible = true;
  t('6 the bake\'s list: a node hidden for its tier baked all the same, one hidden otherwise left out, the dressing in', inList.includes(solid) && !inList.includes(glass) && inList.includes(tall));
  // a layout change: the dressing dropped (a stub hook hangs nothing yet) and the hooks called once
  hull.x += 0.5;
  vmC.sync({ parts: C }, so);
  hull.x -= 0.5;
  t('6 a layout change drops every rig\'s dressing and calls shipDress and superDress (once a change, nothing for an unchanged layout)', rigH.dress === null && S.dressCalls() === calls0 + 1 && (vmC.sync({ parts: C }, so), S.dressCalls() === calls0 + 2) && (vmC.sync({ parts: C }, so), S.dressCalls() === calls0 + 2),
    short({ calls: S.dressCalls() - calls0 }));
  // the Cyclon's mirrored screws spread apart in depth (one +z, the other -z: what a sum of the places would miss), then back
  const scr = C.filter((p) => p.type === 'screwM'), zs = scr.map((p) => p.z), calls1 = S.dressCalls();
  scr.forEach((p) => { p.z = ctx.partZ(p) + (ctx.partZ(p) > 0 ? 0.5 : -0.5); });
  vmC.sync({ parts: C }, so);
  const callsSpread = S.dressCalls() - calls1;
  scr.forEach((p, i) => { p.z = zs[i]; });
  vmC.sync({ parts: C }, so);
  t('6 ...and when a mirrored pair spreads apart in depth, and comes back (the layout compared exactly)', scr.length === 2 && callsSpread === 1 && S.dressCalls() - calls1 === 2, short({ n: scr.length, callsSpread, calls: S.dressCalls() - calls1 }));
  vmC.dispose();
  const vmJ = new P3.VesselMesh(parts('fs16'), {}), jetN = vmJ.shipN;
  vmJ.dispose(); vmA.dispose();
  t('6 an old jet and tank: no context, no dressing calls, and their models identical after every ship model was built', jetN === 0 && oldHash('fs16') === jet0 && oldHash('tk34') === tank0, short({ jetN }));
}
t.done();
