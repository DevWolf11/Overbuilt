// The ships' detailed models (WP16, docs/ships/WP16.md): the models' contract (parts3d.js region "ships: models' contract",
// WP16a) and every ship part's model against it, in Node with the tree's own three.js (scene objects and geometry; no
// renderer).   node test/ship-models.test.js [--update]
//   1  what must not move: the numbers the simulation reads from a ship part's layouts (the anti-ship canisters' mouths,
//      the launch cells, the close-in gun's muzzle, the outboard's propeller height, the foils' height and chord, every
//      hull's hit triangles: sim:* keys) and every part that isn't a ship's model (model:* keys), in
//      baseline/ship-models-fixed.json, made from 727e2d2's tree: never rewritten by --update (only by --update-fixed, run
//      from that tree: ROOT=<a 727e2d2 checkout> node test/ship-models.test.js --update-fixed); and every ship part draws
//      the triangles it drew at 727e2d2 (look:* keys, baseline/ship-models.json: a package that changes a part's model on
//      purpose re-baselines with --update, which touches this file only, and says so)
//   2  the model context (parts.js): shipCtx and shipPartCtx on the stock ships (WP16 §5's table), nb on each wall and
//      turn, shipPartCtxs the same as shipPartCtx part for part, kept per part object (2D and 3D the same number, a split
//      and a lost part changing nothing), its cost (none while no CTX_USE row asks), shipName, PartPaint.ship (shipPaintOf;
//      World's 2D vessel draw, the hangar's design cards), CTX_USE's rows and the keys they make, the builder's ghost
//   3  the contract's tools: node()'s classes, runs, tails and flags; SG; cutColour (concave outlines, no T-junction, no
//      hole where polygons share an edge or meet a triangle's edges and vertices, either way round, its steps, its cost);
//      camoSplit; wear; far; FIT; slicing (a recipe, a dressing hook as steps)
//   4  every ship part's model, in every paint and context variant: inside its box (the Gun House in its outline prism,
//      the ring in its lathe outline; tall rods exempt, each checked a thin rod or a small head), its roles at their pivots
//      (§3.3's limits: the guns' muzzle at +h/2, the lids over their cells), its runs in order, two builds identical, one
//      model for every paint only where its paint isn't in its geometry; and once its row in its package's caps block
//      below is no longer marked old (its recipe rebuilt to the contract; a part whose model has classed pieces, or pieces
//      of the contract's paint kinds shipVC and shipCamo, must drop old): every piece classed and of an allowed kind,
//      every midOnly over the same footprint as its near twin, no coplanar overlap and no step under 3 cm (proud, or a
//      recess's back) in a drawn set, a building's faces covered
//   5  the caps: every part within its row, the dressing (shipDress, superDress on the Arley) within its rows and kept
//      to the contract, each package's block within its share of the Arley's §6.3 tiers and the whole within them
//   6  VesselMesh: what holds for any ship part's model (range hooks on exactly the classed meshes, casting exactly as fade
//      says), the context once per part object (a split keeps it), the hangar's context afresh on a move (a part whose key
//      changed rebuilt in its place), the dressing hooks on a layout change (as steps too), fade, X-ray, the bake's list
//      and ranges, an old jet and tank identical before and after a ship
const path = require('path'), fs = require('fs'), vm = require('vm');
const G = require('./lib/game.js'), BL = require('./lib/baseline.js');
const ctx = G.load({ earth: false, flight: true });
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
const ms = (f) => { const t0 = process.hrtime.bigint(); f(); return Number(process.hrtime.bigint() - t0) / 1e6; };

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
// and the nodes' places and roles; attrs: which attributes (hashShape: positions alone, the shape whatever its colours)
function hashLook(m, attrs = ['position', 'normal', 'color', 'uv']) {
  const H = hasher();
  const walk = (n) => {
    H.s('node:' + JSON.stringify(SUBKEYS(n).filter((k) => k !== 'anim').map((k) => [k, n[k]])));
    for (const pc of n.pieces) {
      const g = pc[0], I = g.index, cnt = I ? I.count : g.attributes.position.count;
      H.s('piece:' + pc[1] + (pc[2] ? JSON.stringify(pc[2]) : ''));
      for (const k of attrs) {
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
const hashShape = (m) => hashLook(m, ['position']) + JSON.stringify(pieces(m).map((pc) => pc.fl || 0)); // (the pieces' flags too: a tall rod is checked as one)
const PART_RECIPE = R('PART_RECIPE'), LATHE_SHAPES = R('LATHE_SHAPES');
const recipeOf = (d) => (d.body3d ? d.body3d : d.shape === 'sep' && d.side ? 'box' : PART_RECIPE[d.shape] || (LATHE_SHAPES.has(d.shape) ? 'lathe' : 'extrude'));

// ================================================================== 1. what must not move
{
  const fixed = {}, looks = {}, PL62S = new Set(G.run(ctx, `typeof PLANE_PARTS === 'object' ? Object.keys(PLANE_PARTS) : []`)), PL62 = (k) => PL62S.has(k);
  const num = (x) => (Number.isFinite(x) ? +x.toPrecision(12) : x);
  const nums = (o) => JSON.parse(JSON.stringify(o, (k, v) => (typeof v === 'number' ? num(v) : v)));
  let simBad = [];
  for (const k in PARTS) {
    const d = PARTS[k];
    if (!d.ship || d.family === 'Carriers' || PL62(k)) continue; // (the carriers' parts came after 727e2d2: their hulls' and models' numbers are pinned in ship-models.json's looks and carrier.test.js; the Catalyna's hull, PR #62's, too)
    const st = d.style, row = {};
    if (st === 'nvAsm') { const L = ctx.nvAsmLay(d), n = (d.weapon && d.weapon.ammo) || 0; row.mouths = []; for (let i = 0; i < n; i++) row.mouths.push(nums(L.mouth(i))); }
    if (st === 'nvVls') row.cells = nums(ctx.nvVlsLay(d).cells);
    if (st === 'nvCiws') row.gun = nums(ctx.nvCiwsLay(d).gun);
    if (st === 'outboard') { const L = ctx.shOutboardLay(d); row.screwY = num(d.screw.y); row.hubY = num(L.hub.y); if (Math.abs(d.screw.y - L.hub.y) > 1e-9) simBad.push(`${k}: screw.y ${d.screw.y} is not the hub's ${L.hub.y}`); }
    if (st === 'foil' || st === 'foilAft') { const L = ctx.shFoilLay(d); Object.assign(row, { y: num(d.foil.y), chord: num(d.foil.chord), yf: num(L.yf), c: num(L.c) }); if (Math.abs(d.foil.y - L.yf) > 1e-9 || Math.abs(d.foil.chord - L.c) > 1e-9) simBad.push(`${k}: foil ${d.foil.y}/${d.foil.chord} against shFoilLay ${L.yf}/${L.c}`); }
    if (d.shull) { const T = ctx.shullTris(d), H = hasher(); for (const a of ['pos', 'tri', 'code', 'nrm']) H.arr(new Float64Array(Array.from(T[a]))); row.tris = H.get(); row.n = T.code.length; row.rings = ctx.shullOf(d).rings.length; }
    if (Object.keys(row).length) fixed['sim:' + k] = row;
  }
  t('1 the outboard\'s propeller height is shOutboardLay\'s hub, the foils\' height and chord shFoilLay\'s', !simBad.length, simBad.join('; '));
  // every part that isn't a ship's, exactly; a wing (its paint in its geometry) also in a paint and a camouflage (the
  // jets' wings in their plain paint, PR #63's skins off: the skins are plane-skin.mjs's)
  let nOld = 0;
  const skin0 = P3.planeSkin;
  if (skin0 !== undefined) P3.planeSkin = false;
  const errs = [];
  for (const k in PARTS) {
    const d = PARTS[k];
    if (d.ship || d.family === 'Carriers' || d.real || d.realBase || PL62(k)) continue; // (the carriers' Tailhook too; the stock vehicles' real parts, newer than this baseline, are tank-models.mjs's; the stock planes' own, PR #62's, newer too)
    const r = recipeOf(d), row = {};
    for (const flip of d.gv ? [false] : [false, true]) for (const sk of r === 'wing' || r === 'biplane' ? [null, 'navyGrey', 'woodland'] : [null]) {
      let h;
      try { h = hashModel(model(d, flip, sk)); } catch (e) { h = 'err ' + String(e && e.message).slice(0, 60); errs.push(k); }
      row[(flip ? 'f' : '') + (sk || '')] = h;
      nOld++;
    }
    fixed['model:' + k] = row;
  }
  if (skin0 !== undefined) P3.planeSkin = skin0;
  // every ship part as it draws, in each ship paint
  let nShip = 0;
  for (const k in PARTS) {
    const d = PARTS[k];
    if (!d.ship) continue;
    const row = {};
    for (const sk of SKINS4) { row[sk || '-'] = hashLook(model(d, false, sk)); nShip++; }
    looks['look:' + k] = row;
  }
  t(`1 ${nOld} models of the ${Object.keys(fixed).filter((k) => k.startsWith('model:')).length} parts that aren't a ship's and ${nShip} of the ship parts' built`, nOld > 300 && nShip > 200, errs.length ? 'built with an error (in the baseline as such): ' + errs.join(' ') : undefined);
  // the fixed file is never rewritten by --update (UPDATE=1): only --update-fixed, from 727e2d2's tree
  const argv = process.argv, env = process.env.UPDATE, upFixed = argv.includes('--update-fixed');
  process.argv = argv.filter((a) => a !== '--update').concat(upFixed ? ['--update'] : []);
  delete process.env.UPDATE;
  let fixedDiff;
  try { fixedDiff = BL.check('ship-models-fixed', fixed); } finally { process.argv = argv; if (env !== undefined) process.env.UPDATE = env; }
  t('1 sim numbers and old parts\' models against baseline/ship-models-fixed.json (727e2d2; never rewritten by --update)', fixedDiff === 0);
  t('1 ship parts\' looks against baseline/ship-models.json (727e2d2; a package re-baselines the parts it rebuilds)', BL.check('ship-models', looks) === 0);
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
// a 2D polygon grown by d (its Minkowski sum with a square 2d across: the convex hull of its corners moved ±d), anticlockwise
function grow(P, d) {
  const Q = [];
  for (const [x, y] of P) Q.push([x - d, y - d], [x + d, y - d], [x + d, y + d], [x - d, y + d]);
  Q.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), lo = [], hi = [];
  for (const p of Q) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let i = Q.length - 1; i >= 0; i--) { const p = Q[i]; while (hi.length >= 2 && cr(hi[hi.length - 2], hi[hi.length - 1], p) <= 0) hi.pop(); hi.push(p); }
  lo.pop(); hi.pop();
  return lo.concat(hi);
}
// a plane's 2D basis: U, V across normal n
const basis = (n) => { const u = Math.abs(n[0]) < 0.9 ? [0, -n[2], n[1]] : [n[2], 0, -n[0]], ul = Math.hypot(...u), U = u.map((c) => c / ul); return [U, [n[1] * U[2] - n[2] * U[1], n[2] * U[0] - n[0] * U[2], n[0] * U[1] - n[1] * U[0]]]; };
const proj2 = (t9, U, V) => ccw([0, 1, 2].map((q) => [t9[q * 3] * U[0] + t9[q * 3 + 1] * U[1] + t9[q * 3 + 2] * U[2], t9[q * 3] * V[0] + t9[q * 3 + 1] * V[1] + t9[q * 3 + 2] * V[2]]));
// Pairs of triangles drawn together (items { t9, m: the tiers drawing it as bits (T2 1, T1 2, T0 4), glass }) whose planes
// are parallel and face the same way (normals within 1°), lie lo..hi apart, and overlap by more than 1 cm² in projection
// (coplanar 0..1 mm: they fight for the depth buffer; 1 mm..3 cm: relief under 3 cm), or, with touch, meet without
// overlapping along an edge (within 2 mm, both opaque: a step under 3 cm, a recess's back seen through its hole beside the
// wall round it): [{ gap, cm2, at, tiers, step }] (at most cap). Found through a 0.5 m grid: about linear in the triangles.
// [WP16b] a corner of either triangle within 0.5 mm of the other's edges (corners included)
function meetIn3D(a, b) {
  const ps = (t, q, u, v) => { const ax = t[u * 3], ay = t[u * 3 + 1], az = t[u * 3 + 2], dx = t[v * 3] - ax, dy = t[v * 3 + 1] - ay, dz = t[v * 3 + 2] - az, l2 = dx * dx + dy * dy + dz * dz, s = l2 > 0 ? Math.max(0, Math.min(1, ((q[0] - ax) * dx + (q[1] - ay) * dy + (q[2] - az) * dz) / l2)) : 0; return Math.hypot(ax + dx * s - q[0], ay + dy * s - q[1], az + dz * s - q[2]); };
  for (const [s, t] of [[a, b], [b, a]]) for (let i = 0; i < 3; i++) { const q = [s[i * 3], s[i * 3 + 1], s[i * 3 + 2]]; for (const [u, v] of [[0, 1], [1, 2], [2, 0]]) if (ps(t, q, u, v) < 5e-4) return true; }
  return false;
}
function planeScan(items, lo, hi, touch, cap = 5) {
  const L = [], cos1 = Math.cos((1 * Math.PI) / 180), e = hi + (touch ? 0.003 : 0.001), cs = 0.5, out = [];
  for (const it of items) {
    const t9 = it.t9, { n, area } = triNormal(t9);
    if (!n || area < 1e-6) continue;
    const b = [Math.min(t9[0], t9[3], t9[6]) - e, Math.min(t9[1], t9[4], t9[7]) - e, Math.min(t9[2], t9[5], t9[8]) - e, Math.max(t9[0], t9[3], t9[6]) + e, Math.max(t9[1], t9[4], t9[7]) + e, Math.max(t9[2], t9[5], t9[8]) + e];
    L.push({ t9, n, d: n[0] * t9[0] + n[1] * t9[1] + n[2] * t9[2], m: it.m == null ? 7 : it.m, glass: !!it.glass, b });
  }
  const c = (x) => Math.floor(x / cs) + 2048, key = (i, j, k) => (i * 4096 + j) * 4096 + k, grid = new Map();
  L.forEach((A, i) => { for (let x = c(A.b[0]); x <= c(A.b[3]); x++) for (let y = c(A.b[1]); y <= c(A.b[4]); y++) for (let z = c(A.b[2]); z <= c(A.b[5]); z++) { const k = key(x, y, z); let G = grid.get(k); if (!G) grid.set(k, (G = [])); G.push(i); } });
  for (const [k, G] of grid) for (let p = 0; p < G.length; p++) for (let q = p + 1; q < G.length; q++) {
    const A = L[G[p]], B = L[G[q]];
    if (!(A.m & B.m)) continue;
    const lx = Math.max(A.b[0], B.b[0]), ly = Math.max(A.b[1], B.b[1]), lz = Math.max(A.b[2], B.b[2]);
    if (lx > Math.min(A.b[3], B.b[3]) || ly > Math.min(A.b[4], B.b[4]) || lz > Math.min(A.b[5], B.b[5]) || key(c(lx), c(ly), c(lz)) !== k) continue; // (the pair once: in the cell holding its boxes' overlap's low corner)
    if (A.n[0] * B.n[0] + A.n[1] * B.n[1] + A.n[2] * B.n[2] < cos1) continue;
    const dd = Math.abs(A.d - B.d);
    if (dd < lo || dd > hi) continue;
    const [U, V] = basis(A.n), pa = proj2(A.t9, U, V), pb = proj2(B.t9, U, V), ov = Math.abs(area2(clip2(pa, pb)));
    let step = false;
    if (ov <= 1e-4) {
      if (!touch || A.glass || B.glass || Math.abs(area2(clip2(grow(pa, 0.002), pb))) <= 5e-5) continue;
      // [WP16b] (two triangles that meet in space, a corner of one on the other's edge or corner within 0.5 mm, are one
      // surface over a curved hull's shallow crease under 1°, never a step: a step's two faces lie its gap apart everywhere)
      if (meetIn3D(A.t9, B.t9)) continue;
      step = true;
    }
    out.push({ gap: +dd.toFixed(4), cm2: +(ov * 1e4).toFixed(1), at: [A.t9[0], A.t9[1], A.t9[2]].map((x) => +x.toFixed(2)), tiers: ['T2', 'T1', 'T0'].filter((_, i) => A.m & B.m & (1 << i)).join(''), ...(step ? { step } : {}) });
    if (out.length >= cap) return out;
  }
  return out;
}
// a model's triangles with the tiers that draw them: T2 [midOnly | mid], T1 [mid | near], T0 [mid | near | fine]
const TIER = { midOnly: 1, mid: 7, near: 6, fine: 4 };
function tierItems(ps) {
  const out = [];
  for (const pc of ps) {
    const Rn = runsOf(pc.g), glass = pc.kind === 'glass';
    for (const c of S.CLS) for (const t9 of trisOf(pc, Rn[c][0], Rn[c][1])) out.push({ t9, m: TIER[c], glass });
  }
  return out;
}
// the triangles a model draws at a tier (tall rods too)
function drawnSet(ps, tier) { const bit = { T2: 1, T1: 2, T0: 4 }[tier]; return tierItems(ps).filter((it) => it.m & bit).map((it) => it.t9); }
// CTX_USE as rows (the packages' own, as they stand, put aside meanwhile and put back after: a check never loses one)
function withRows(rows, f) {
  const CU = S.CTX_USE, saved = { ...CU };
  for (const k of Object.keys(CU)) delete CU[k];
  Object.assign(CU, rows || {});
  try { return f(); } finally { for (const k of Object.keys(CU)) delete CU[k]; Object.assign(CU, saved); }
}
// every context variant of a part's model: the product of its CTX_USE fields' values
function variants(d) {
  const F = S.ctxUse(d) || [], vals = { stealth: [false, true], aegis: [false, true], bay: [0, 1], egg: [0, 1], nb: Array.from({ length: 16 }, (_, i) => i) };
  let out = [{}];
  for (const f of F) out = out.flatMap((o) => vals[f].map((v) => ({ ...o, [f]: v })));
  return F.length ? out : [null];
}
// every midOnly triangle over the same footprint as its near twin: per plane (normal and offset to the mm), the midOnly
// area, the near area, and how much of the midOnly area the near triangles cover (each midOnly triangle clipped by them);
// what's wrong (null: nothing)
function twinIssue(ps) {
  const by = (cls) => { const mp = new Map(); for (const pc of ps) { const Rn = runsOf(pc.g); if (!Rn) continue; for (const t9 of trisOf(pc, Rn[cls][0], Rn[cls][1])) { const { n, area } = triNormal(t9); if (!n || area < 1e-9) continue; const k = n.map((c) => Math.round(c * 200)).join(',') + '|' + Math.round((n[0] * t9[0] + n[1] * t9[1] + n[2] * t9[2]) * 1000); if (!mp.has(k)) mp.set(k, { n, T: [] }); mp.get(k).T.push({ t9, area }); } } return mp; };
  const mo = by('midOnly');
  if (!mo.size) return null;
  const ne = by('near');
  // [WP16b] planes as clusters of keys a rounding apart (normal and offset each within 1 of a neighbour's, chained): a
  // face whose plane sits on a rounding's edge has its pieces on both sides of it, the near's smaller pieces split
  // differently from the midOnly's (a hull's side 7656.49 mm out: 0.65 and 0.21 m² of it in two keys midOnly, 0.78 and
  // 0.09 near), and two faces of one plane a rounding apart (a hull's bottom across her slabs) are one footprint
  const keys = [...new Set([...mo.keys(), ...ne.keys()])], at = new Map(keys.map((k, i) => [k, i])), par = keys.map((_, i) => i);
  const find = (i) => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; };
  for (const k of keys) {
    const [a3, d0] = k.split('|'), v = a3.split(',').map(Number).concat(+d0);
    for (let m = 0; m < 81; m++) { const dd = [m % 3, ((m / 3) | 0) % 3, ((m / 9) | 0) % 3, ((m / 27) | 0) % 3].map((x) => x - 1), k2 = `${v[0] + dd[0]},${v[1] + dd[1]},${v[2] + dd[2]}|${v[3] + dd[3]}`, j2 = at.get(k2); if (j2 != null) par[find(at.get(k))] = find(j2); }
  }
  const G = new Map();
  for (const k of keys) { const r = find(at.get(k)); if (!G.has(r)) G.set(r, { k, n: null, MT: [], N: [] }); const g = G.get(r), M = mo.get(k), E = ne.get(k); if (M) { g.MT.push(...M.T); if (!g.n) { g.n = M.n; g.k = k; } } if (E) g.N.push(...E.T); }
  for (const { k, n, MT, N } of G.values()) {
    if (!MT.length) continue;
    const M = { n, T: MT };
    const [U, V] = basis(M.n), a = M.T.reduce((x, y) => x + y.area, 0), b = N.reduce((x, y) => x + y.area, 0);
    const P = N.map((e) => { const p = proj2(e.t9, U, V); return { p, b: [Math.min(...p.map((q) => q[0])), Math.min(...p.map((q) => q[1])), Math.max(...p.map((q) => q[0])), Math.max(...p.map((q) => q[1]))] }; });
    let cov = 0;
    for (const m of M.T) {
      const pm = proj2(m.t9, U, V), bx = [Math.min(...pm.map((q) => q[0])), Math.min(...pm.map((q) => q[1])), Math.max(...pm.map((q) => q[0])), Math.max(...pm.map((q) => q[1]))];
      for (const e of P) if (e.b[0] <= bx[2] && e.b[2] >= bx[0] && e.b[1] <= bx[3] && e.b[3] >= bx[1]) cov += Math.abs(area2(clip2(pm, e.p)));
    }
    const tol = Math.max(1e-4, a * 0.01);
    if (Math.abs(a - b) > tol || a - cov > tol) return `${k}: midOnly ${a.toFixed(3)} m², near ${b.toFixed(3)}, the near over the midOnly ${cov.toFixed(3)}`;
  }
  return null;
}
// tall pieces (Ø ≤ 6 cm rods up to 6 m, heads ≤ 0.4 m) and how far they reach past the box (m): each piece's triangles
// welded into connected parts by place; a part is a rod (its main axis' length ≤ 6 m, nothing over 3 cm from that axis)
// or a head (≤ 0.4 m every way); the list of what is neither, and the farthest any reaches past the part's box
function tallIssues(ps, d) {
  const bad = [], hd = (d.depth || d.w) / 2;
  let reach = 0;
  for (const pc of ps) {
    if (!(pc.fl && pc.fl.tall)) continue;
    const T = trisOf(pc, 0, pc.g.index ? pc.g.index.count : pc.g.attributes.position.count), id = new Map(), par = [];
    const find = (i) => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; };
    const vk = (x, y, z) => Math.round(x * 1e4) + ',' + Math.round(y * 1e4) + ',' + Math.round(z * 1e4);
    T.forEach((t9, i) => { par[i] = i; for (let q = 0; q < 3; q++) { const k = vk(t9[q * 3], t9[q * 3 + 1], t9[q * 3 + 2]); if (id.has(k)) par[find(i)] = find(id.get(k)); else id.set(k, i); } });
    const parts = new Map();
    T.forEach((t9, i) => { const r = find(i); if (!parts.has(r)) parts.set(r, []); for (let q = 0; q < 3; q++) parts.get(r).push([t9[q * 3], t9[q * 3 + 1], t9[q * 3 + 2]]); });
    for (const P of parts.values()) {
      const n = P.length, c = [0, 0, 0];
      for (const p of P) for (let q = 0; q < 3; q++) c[q] += p[q] / n;
      for (const p of P) reach = Math.max(reach, Math.abs(p[0]) - d.w / 2, Math.abs(p[1]) - d.h / 2, Math.abs(p[2]) - hd);
      const C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
      for (const p of P) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C[i][j] += (p[i] - c[i]) * (p[j] - c[j]);
      let ax = [1, 0, 0], far = -1;
      for (const p of P) { const q = [p[0] - c[0], p[1] - c[1], p[2] - c[2]], l = Math.hypot(...q); if (l > far) { far = l; ax = l > 1e-12 ? q.map((x) => x / l) : ax; } } // (from the farthest corner: never orthogonal to the rod)
      for (let it = 0; it < 60; it++) { const w = [0, 1, 2].map((i) => C[i][0] * ax[0] + C[i][1] * ax[1] + C[i][2] * ax[2]), l = Math.hypot(...w) || 1; ax = w.map((x) => x / l); }
      let lo = Infinity, hi = -Infinity, off = 0, ext = 0;
      for (const p of P) {
        const q = [p[0] - c[0], p[1] - c[1], p[2] - c[2]], s = q[0] * ax[0] + q[1] * ax[1] + q[2] * ax[2];
        lo = Math.min(lo, s); hi = Math.max(hi, s);
        off = Math.max(off, Math.hypot(q[0] - s * ax[0], q[1] - s * ax[1], q[2] - s * ax[2]));
      }
      for (let q = 0; q < 3; q++) ext = Math.max(ext, Math.max(...P.map((p) => p[q])) - Math.min(...P.map((p) => p[q])));
      const rod = off <= 0.031 && hi - lo <= 6.001, head = ext <= 0.401;
      if (!rod && !head) bad.push(`a tall part ${(hi - lo).toFixed(2)} m long, ${(2 * off).toFixed(3)} m across`);
    }
  }
  return { bad, reach };
}

// ================================================================== the caps (triangles per class: the most over a part's
// paints and context variants). Each package edits only its own block: it raises its rows to the design's §6.3 allocation
// as its models land, and drops `old` from a row once that part's recipe keeps the models' contract (classed pieces of the
// allowed kinds, no coplanar overlap, no step under 3 cm, a building's faces covered): until then section 4 checks it only
// for what today's models keep (its box, roles, runs, determinism), and a row left old once the part's model has classed
// pieces, or pieces of the contract's paint kinds (shipVC, shipCamo: SG's, which no model before the contract makes),
// fails. box: where a part's model may reach past its box at rest, where today's does (a search radar's feed boom:
// [[x0, x1], [y0, y1], [z0, z1]] in its frame, rounded out 1 cm), an allowance to drop, never to grow (the rule is 1.5 cm
// everywhere else). dress / superDress: the Arley's dressing (her whole vessel's, by class, measured on her VesselMesh). A
// block's rows (the Arley's parts and its dressing) sum to within its share of §6.3 (ALLOC). Filled with today's counts
// (727e2d2).
const CAPS_B = { // [WP16b] hulls and their dressing (the far loft midOnly, the near loft and her label tail near; a RIB's collar mid)
  hbBowM: { midOnly: 1110, mid: 0, near: 2100, fine: 0 },
  hbMidM: { midOnly: 870, mid: 0, near: 1260, fine: 0 },
  hbSternM: { midOnly: 690, mid: 0, near: 1110, fine: 0 },
  hbBowS: { midOnly: 680, mid: 0, near: 890, fine: 0 },
  hbMidS: { midOnly: 500, mid: 0, near: 590, fine: 0 },
  hbSternS: { midOnly: 410, mid: 0, near: 480, fine: 0 },
  hbBowL: { midOnly: 1400, mid: 0, near: 2970, fine: 0 },
  hbMidL: { midOnly: 1240, mid: 0, near: 1990, fine: 0 },
  hbSternL: { midOnly: 1250, mid: 0, near: 2160, fine: 0 },
  hbBowX: { midOnly: 1400, mid: 0, near: 4040, fine: 0 },
  hbMidX: { midOnly: 1240, mid: 0, near: 2380, fine: 0 },
  hbSternX: { midOnly: 1290, mid: 0, near: 2680, fine: 0 },
  ribHull: { midOnly: 840, mid: 1730, near: 880, fine: 540 },
  lcHull: { midOnly: 1250, mid: 12, near: 1450, fine: 0 },
  pontoon: { midOnly: 710, mid: 0, near: 740, fine: 0 },
  stepHull: { midOnly: 1190, mid: 0, near: 1350, fine: 0 },
  cnHull: { midOnly: 1190, mid: 0, near: 1350, fine: 0 }, // (PR #62: the Catalyna's, the Flying-boat Hull with its deck lowered)
  dress: { midOnly: 0, mid: 0, near: 6000, fine: 10000 },
};
const CAPS_C = { // [WP16c] superstructure, drive, kit
  bridgeM: { midOnly: 10, mid: 460, near: 520, fine: 380 },
  consoleS: { midOnly: 0, mid: 70, near: 260, fine: 100 },
  bridgeL: { midOnly: 10, mid: 1720, near: 930, fine: 890 },
  deckhouseL: { midOnly: 10, mid: 1500, near: 810, fine: 860 },
  stealthHouse: { midOnly: 10, mid: 390, near: 170, fine: 0 },
  mastLattice: { midOnly: 0, mid: 790, near: 420, fine: 220 },
  mastPole: { midOnly: 0, mid: 80, near: 50, fine: 40 },
  funnel: { midOnly: 0, mid: 830, near: 0, fine: 270 },
  helipad: { midOnly: 20, mid: 90, near: 1470, fine: 1270 },
  hangar: { midOnly: 10, mid: 1200, near: 440, fine: 800 },
  dieselM: { midOnly: 0, mid: 270, near: 0, fine: 0 },
  screwM: { midOnly: 0, mid: 310, near: 60, fine: 0 },
  rudderM: { midOnly: 0, mid: 90, near: 50, fine: 0 },
  dieselS: { midOnly: 0, mid: 230, near: 0, fine: 0 },
  turbine: { midOnly: 0, mid: 190, near: 0, fine: 0 },
  outboard: { midOnly: 0, mid: 1170, near: 0, fine: 0 },
  screwS: { midOnly: 0, mid: 290, near: 60, fine: 0 },
  screwL: { midOnly: 0, mid: 330, near: 60, fine: 0 },
  waterjet: { midOnly: 0, mid: 240, near: 0, fine: 90 },
  rudderL: { midOnly: 0, mid: 90, near: 50, fine: 0 },
  foilBow: { midOnly: 0, mid: 240, near: 350, fine: 0 },
  foilAft: { midOnly: 0, mid: 1260, near: 80, fine: 0 },
  bulkhead: { midOnly: 0, mid: 50, near: 0, fine: 0 },
  pump: { midOnly: 0, mid: 180, near: 0, fine: 0 },
  ballast: { midOnly: 0, mid: 80, near: 0, fine: 0 },
  dcLocker: { midOnly: 0, mid: 20, near: 50, fine: 0 },
  magazine: { midOnly: 0, mid: 600, near: 0, fine: 0 },
  torpDecoy: { midOnly: 0, mid: 430, near: 0, fine: 60 },
  superDress: { midOnly: 0, mid: 0, near: 2000, fine: 8000 },
};
const CAPS_D = { // [WP16d] naval weapons and sensors
  nRingM: { midOnly: 0, mid: 300, near: 100, fine: 0 },
  nHouse127: { midOnly: 0, mid: 1000, near: 1000, fine: 0 },
  nGun57: { midOnly: 0, mid: 600, near: 600, fine: 0 },
  nGun76: { midOnly: 0, mid: 600, near: 600, fine: 0 },
  nGun127: { midOnly: 0, mid: 600, near: 600, fine: 0 },
  nGun152: { midOnly: 0, mid: 600, near: 600, fine: 0 },
  ciws: { midOnly: 0, mid: 1500, near: 1500, fine: 300 },
  asm2: { midOnly: 0, mid: 1000, near: 800, fine: 300 },
  asm4: { midOnly: 0, mid: 1000, near: 800, fine: 300 },
  vls8: { midOnly: 0, mid: 400, near: 400, fine: 200 },
  torpTube: { midOnly: 0, mid: 500, near: 500, fine: 0 },
  nRadarAir: { midOnly: 0, mid: 800, near: 1200, fine: 1500 },
  nRadarFC: { midOnly: 0, mid: 600, near: 600, fine: 0 },
  nRadarSea: { midOnly: 0, mid: 400, near: 400, fine: 0 },
  decoy: { midOnly: 0, mid: 300, near: 300, fine: 0 },
};
const CAPS_CV = { // [C1] the carriers' parts (their own block, not the Arley's: none of them is aboard her)
  hbBowC: { midOnly: 1500, mid: 0, near: 5980, fine: 0 },
  hbMidC: { midOnly: 1240, mid: 0, near: 4880, fine: 0 },
  hbSternC: { midOnly: 1290, mid: 0, near: 5100, fine: 0 },
  flightDeck: { midOnly: 0, mid: 90, near: 0, fine: 0 },
  deckSponson: { midOnly: 0, mid: 40, near: 0, fine: 0 },
  catapult: { midOnly: 0, mid: 30, near: 0, fine: 0 },
  arrestGear: { midOnly: 0, mid: 160, near: 0, fine: 0 },
  skiJump: { midOnly: 0, mid: 270, near: 0, fine: 0 },
  acLift: { midOnly: 0, mid: 60, near: 0, fine: 0 },
  hangarDeck: { midOnly: 0, mid: 30, near: 0, fine: 0 },
  carrierIsland: { midOnly: 10, mid: 1840, near: 890, fine: 850 },
  steamPlant: { midOnly: 0, mid: 180, near: 0, fine: 0 },
  screwXL: { midOnly: 0, mid: 290, near: 60, fine: 0 },
  rudderXL: { midOnly: 0, mid: 90, near: 50, fine: 0 },
};
const CAPS = { ...CAPS_B, ...CAPS_C, ...CAPS_D, ...CAPS_CV };
// WP16 §6.3: the Arley's triangles at each tier (T2 [midOnly | mid], T1 [mid | near], T0 [mid | near | fine]), her parts as
// she flies (inner parts aren't built in flight), and each package's share of them (its block: her parts in it and its
// dressing)
const ARLEY = { T2: 28000, T1: 92000, T0: 128000 };
const ALLOC = { b: { caps: CAPS_B, T2: 7800, T1: 35600, T0: 53600 }, c: { caps: CAPS_C, T2: 10500, T1: 34300, T0: 50400 }, d: { caps: CAPS_D, T2: 8100, T1: 16200, T0: 18700 } };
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
  t('2 nb: the Arley\'s forward deckhouse on her bridge\'s aft face (WP16e closed the 2 m gap: x 30 fore butted, the bridge aft), hulls and inner parts never butted', nbAt(A, 'deckhouseL', 30) === NB.fore && nbAt(A, 'bridgeL', 42) === NB.aft && A.ps.filter((p) => p.def.shull || p.def.inner).every((p) => A.own.get(p).nb === 0),
    short([nbAt(A, 'deckhouseL', 30), nbAt(A, 'bridgeL', 42)]));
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
  t('2 shipCtx: her hull number from WP16b\'s shipNumber (three digits on an X hull); the name sanitised', A.V.no === ctx.shipNumber(A.ps, 0) && A.V.no >= 100 && A.V.no <= 899 && ctx.shipCtx(A.ps, 0, 'Arley Berk').name === 'ARLEY BERK' && ctx.shipCtx(A.ps, 0, '***').name === null, A.V.no); // [WP16b] (was: none until shipNumber)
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
  const [F1, k1, k0, kA, F2, F3] = withRows({ house: ['nb', 'bay', 'name', 'no', 'bogus'] }, () => {
    const r = [S.ctxUse(H), S.ctxPick(H, { nb: 5, bay: 1, stealth: true }).key, S.ctxPick(H, null).key, S.ctxPick(PARTS.funnel, { nb: 5 }).key];
    S.CTX_USE.deckhouseL = (d) => (d.type === 'deckhouseL' ? ['stealth'] : []);
    return r.concat([S.ctxUse(H), withRows({}, () => S.ctxUse(H))]);
  });
  t('2 CTX_USE: a row by type over style over shape; only stealth, aegis, nb, bay, egg (never no or name); the key from those alone; alone, a part has the context of a ship of that one part',
    short(F1) === '["bay","nb"]' && k1 === 'bay=1,nb=5' && k0 === 'bay=1,nb=0' && kA === '' && short(F2) === '["stealth"]' && F3 === null, short([F1, k1, k0, kA, F2]));
  // shipPartCtxs (a whole ship at once, a grid of boxes) gives what shipPartCtx gives, part for part: every stock ship and
  // a cluttered one (300 parts in rows and stacks, turned, butting each other)
  const clutter = (() => {
    const ps = [ctx.makePart('hbBowX', 40, 0, {}), ctx.makePart('hbMidX', 0, 0, {}), ctx.makePart('hbSternX', -40, 0, {})], kit = ['deckhouseL', 'funnel', 'mastPole', 'vls8', 'nRadarFC', 'bridgeM', 'hangar', 'asm4'];
    let i = 0;
    while (ps.length < 300) { const ty = kit[(i * 7) % kit.length], dd = PARTS[ty]; ps.push(ctx.makePart(ty, -50 + ((i * 3.7) % 100), 6 + ((i * 1.3) % 9), { z: (((i * 5) % 7) - 3) * dd.w * 0.31, rot: i % 4 === 3 ? 1 : 0 })); i++; }
    return ps;
  })();
  const same = [...SHIPS.map(parts), clutter].map((ps) => { const V = ctx.shipCtx(ps), M = ctx.shipPartCtxs(ps, V); return ps.filter((p) => p.def.ship).every((p) => short(M.get(p)) === short(ctx.shipPartCtx(p, ps, V))); });
  const nbs = ctx.shipPartCtxs(clutter, ctx.shipCtx(clutter)), butted = [...nbs.values()].filter((o) => o.nb).length;
  t('2 shipPartCtxs: every part\'s nb, bay and egg as shipPartCtx gives them, on every stock ship and a cluttered 300-part one', same.every(Boolean) && butted > 20, short({ same, butted }));
  // kept per part object, one table a ship: 3D and 2D the same number whatever the salt, and nothing changes as she loses
  // parts (a stand-in for WP16b's shipNumber: a hash of the sorted part types and the salt, as §4.4 has it)
  const shipNumber0 = ctx.shipNumber; // [WP16b] (WP16b's own, put back after: a declared function can't be deleted)
  ctx.shipNumber = (ps, salt) => { const k = ps.filter((p) => p && p.def).map((p) => p.type).sort().join(',') + '|' + (salt || 0); let h = 2166136261; for (let i = 0; i < k.length; i++) h = Math.imul(h ^ k.charCodeAt(i), 16777619); return 100 + ((h >>> 0) % 800); };
  const B = parts('arley'), vmK = new P3.VesselMesh(B, { salt: 7 }), bridge = B.find((p) => p.type === 'bridgeL'), no3 = S.ctxOf(B[0]).no, no2 = ctx.shipPaintOf(B, 'Arley Berk', 0).no, noFresh = ctx.shipCtx(B, 0).no;
  B.splice(B.findIndex((p) => p.type === 'ciws'), 1); B.splice(B.findIndex((p) => p.type === 'vls8'), 1);
  vmK.sync({ parts: B }, { dt: 0.016 });
  const after = { no3: S.ctxOf(B[0]).no, no2: ctx.shipPaintOf(B, 'Arley Berk').no, aegis3: S.ctxOf(bridge).aegis, aegis2: ctx.shipPaintOf(B, 'Arley Berk').aegis };
  vmK.dispose();
  ctx.shipNumber = shipNumber0; // [WP16b]
  t('2 kept per part object: her number salted 7 the same in 3D and in World\'s 2D, and after her close-in gun and a launcher are shot off (aegis kept too)', no3 === no2 && no3 !== noFresh && after.no3 === no3 && after.no2 === no3 && after.aegis3 && after.aegis2, short({ no3, no2, noFresh, after }));
  // the cost: no part's own context worked out while no CTX_USE row asks (a ship costs what a jet does), the hangar's
  // drag frame on a 600-part ship as cheap as a jet's
  const calls = { one: 0, all: 0 }, one0 = ctx.shipPartCtx, all0 = ctx.shipPartCtxs;
  ctx.shipPartCtx = function (...a) { calls.one++; return one0.apply(this, a); }; ctx.shipPartCtxs = function (...a) { calls.all++; return all0.apply(this, a); };
  const big = clutter.concat(clutter.slice(3).map((p) => ctx.makePart(p.type, p.x, p.y + 20, { z: p.z, rot: p.rot }))), sv = { parts: big }, so = { dt: 0.016, time: 0 };
  const drag = [], noRow = withRows({}, () => {
    const vmF = new P3.VesselMesh(big, {}), vmD = new P3.VesselMesh(big, { builder: true });
    vmD.sync(sv, so);
    const mover = big[big.length - 1];
    for (let i = 0; i < 7; i++) drag.push(ms(() => { mover.x += i % 2 ? -0.05 : 0.05; vmD.sync(sv, so); }));
    const r = { ...calls };
    withRows({ house: ['nb', 'bay'] }, () => { mover.x += 0.05; vmD.sync(sv, so); mover.x -= 0.05; vmD.sync(sv, so); });
    vmF.dispose(); vmD.dispose();
    return r;
  });
  drag.sort((a, b) => a - b);
  ctx.shipPartCtx = one0; ctx.shipPartCtxs = all0;
  t(`2 the cost: no part's context worked out while no CTX_USE row asks (flight and hangar, ${big.length} parts, 7 drag frames); with a row, one whole-ship pass a layout change; a drag frame ${drag[3].toFixed(1)} ms (under 25)`,
    noRow.one === 0 && noRow.all === 0 && calls.all === 2 && calls.one === 0 && drag[3] < 25, short({ noRow, calls, drag: drag.map((x) => +x.toFixed(1)) }));
  // World's 2D vessel draw and the hangar's design cards: PartPaint.ship her context while her parts are drawn, null after
  // (a part's art throwing or not), a jet drawn after sees null
  R(`var __seen = []; var __draw0 = drawPart; var __throwOn = null; drawPart = function (c, p, lw) { __seen.push(PartPaint.ship ? PartPaint.ship.aegis + '/' + PartPaint.ship.parts.length : 'null'); if (p === __throwOn) throw new Error('a broken art'); return __draw0(c, p, lw); };`);
  const c2 = R('__c2d'), F = { time: 0, canvas: { width: 800, height: 600 }, scale: 1 }, Av = parts('arley'), Jv = parts('fs16');
  const vessel = (ps, name) => ({ body: { parent: null }, x: 0, y: 0, rot: 0, com: { x: 0, y: 0 }, bounds: { minX: -80, maxX: 80, minY: -10, maxY: 20 }, heatFlux: 0, parts: ps, name, width: 20 });
  let threw = false;
  ctx.World.drawVessel(c2, vessel(Av, 'Arley Berk'), { x: 0, y: 0 }, [1, 0, 0, 1, 0, 0], 1, F);
  const seenShip = [...new Set(R('__seen'))], afterShip = R('PartPaint.ship');
  R('__seen = []; __throwOn = ' + 'null'); ctx.__throwOn = Av.find((p) => p.type === 'funnel');
  try { ctx.World.drawVessel(c2, vessel(Av, 'Arley Berk'), { x: 0, y: 0 }, [1, 0, 0, 1, 0, 0], 1, F); } catch (e) { threw = true; }
  const afterThrow = R('PartPaint.ship');
  ctx.__throwOn = null; R('__seen = []');
  ctx.World.drawVessel(c2, vessel(Jv, 'FS-16'), { x: 0, y: 0 }, [1, 0, 0, 1, 0, 0], 1, F);
  const seenJet = [...new Set(R('__seen'))];
  R('__seen = []');
  ctx.renderDesignThumb({ name: 'Arley Berk', parts: ctx.templateRows(ctx.TEMPLATES.arley) }, 64, 64, 1);
  const seenCard = [...new Set(R('__seen'))], afterCard = R('PartPaint.ship');
  R('drawPart = __draw0;');
  t('2 PartPaint.ship: World\'s 2D view and the hangar\'s design cards give a ship her context while her parts are drawn and null after (a broken art too); a jet drawn next sees null',
    short(seenShip) === '["true/43"]' && afterShip === null && threw && afterThrow === null && short(seenJet) === '["null"]' && short(seenCard) === '["true/43"]' && afterCard === null, short({ seenShip, threw, seenJet, seenCard }));
  // the builder's ghost: a ship part's ghost dropped among the design's parts has the context it will have once dropped
  const ghostBad = [], moved = withRows({ house: ['aegis', 'stealth', 'nb', 'bay'], bridgeL: ['aegis', 'stealth', 'nb'], tradar: (dd) => (dd.style === 'track' ? ['stealth', 'egg'] : ['stealth']) }, () => {
  for (const key of ['arley', 'olivar']) {
    const ps = parts(key), vmG = new P3.VesselMesh(ps, { builder: true });
    for (const p of ps) {
      if (!['deckhouseL', 'nRadarFC', 'bridgeL'].includes(p.type)) continue;
      const g = P3.ghost({ ...p }, false, ps.filter((q) => q !== p)), placed = vmG.items.get(p).ctxKey;
      if (g.ctxKey !== placed || P3.ghostKey({ ...p }, ps.filter((q) => q !== p)) !== placed) ghostBad.push(`${key} ${p.type}@${p.x}: placed ${placed}, ghost ${g.ctxKey}`);
      P3.freeGhost(g);
    }
    vmG.dispose();
  }
  const O2 = parts('olivar'), dh2 = O2.find((p) => p.type === 'deckhouseL' && p.x === 14), keyAt = (x) => P3.ghostKey({ ...dh2, x }, O2.filter((q) => q !== dh2));
  return [keyAt(14), keyAt(11)];
  });
  t('2 the builder\'s ghost: a ship part\'s ghost has the context it will have where it is dropped (the Arley\'s and Olivar\'s deckhouses, bridges and radars), its key moving as it does',
    !ghostBad.length && moved[0] !== moved[1], ghostBad.join('; ') + ' ' + short(moved));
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
  // cutColour: any simple outline (a concave L and a hull number's "7" colour exactly their area, either way round; one
  // that crosses itself throws), and no T-junction anywhere it cut (a grid, a small triangle inside one cell, a quad across
  // many, the X bow's loft cut into its plates, streaks and deck fields): every cut point is in every edge that has it
  const colArea = (g, rgb) => { let a = 0; const C = g.attributes.color, I = g.index; for (let j = 0; j < I.count; j += 3) { if ([0, 1, 2].every((q) => { const i = I.getX(j + q); return Math.abs(C.getX(i) - rgb[0]) < 1e-6 && Math.abs(C.getY(i) - rgb[1]) < 1e-6 && Math.abs(C.getZ(i) - rgb[2]) < 1e-6; })) a += triNormal(trisOf({ g, M: new THREE.Matrix4() }, j, 3)[0]).area; } return a; };
  // T-junctions: output vertices strictly inside another triangle's edge (within 1 µm), by a 0.25 m grid of the vertices
  const tJunctions = (g) => {
    const P = g.attributes.position, I = g.index, grid = new Map(), cs = 0.25, ck = (x, y, z) => `${Math.floor(x / cs)},${Math.floor(y / cs)},${Math.floor(z / cs)}`;
    for (let i = 0; i < P.count; i++) { const k = ck(P.getX(i), P.getY(i), P.getZ(i)); (grid.get(k) || grid.set(k, []).get(k)).push(i); }
    let n = 0;
    for (let j = 0; j < I.count; j += 3) for (let e = 0; e < 3; e++) {
      const a = I.getX(j + e), b = I.getX(j + ((e + 1) % 3)), A = [P.getX(a), P.getY(a), P.getZ(a)], B = [P.getX(b), P.getY(b), P.getZ(b)], d = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], L2 = d[0] ** 2 + d[1] ** 2 + d[2] ** 2;
      if (L2 < 1e-12) continue;
      const lo = A.map((x, q) => Math.min(x, B[q]) - 1e-6), hi = A.map((x, q) => Math.max(x, B[q]) + 1e-6);
      for (let x = Math.floor(lo[0] / cs); x <= Math.floor(hi[0] / cs); x++) for (let y = Math.floor(lo[1] / cs); y <= Math.floor(hi[1] / cs); y++) for (let z = Math.floor(lo[2] / cs); z <= Math.floor(hi[2] / cs); z++) {
        for (const i of grid.get(`${x},${y},${z}`) || []) {
          const q = [P.getX(i) - A[0], P.getY(i) - A[1], P.getZ(i) - A[2]], tt = (q[0] * d[0] + q[1] * d[1] + q[2] * d[2]) / L2, L = Math.sqrt(L2);
          if (tt * L < 1e-6 || (1 - tt) * L < 1e-6) continue;
          const cx = q[1] * d[2] - q[2] * d[1], cy = q[2] * d[0] - q[0] * d[2], cz = q[0] * d[1] - q[1] * d[0];
          if (Math.sqrt(cx * cx + cy * cy + cz * cz) / L < 1e-6) n++;
        }
      }
    }
    return n;
  };
  const gridGeo = (() => { const g = S.SG(null); g.region(); const ix = []; for (let y = 0; y <= 4; y++) for (let x = 0; x <= 4; x++) ix.push(g.v([x, y, 0], [0, 0, 1], S.SC.white)); for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { const a = ix[y * 5 + x]; g.t(a, a + 1, a + 6).t(a, a + 6, a + 5); } return g.take().vc; })();
  const L5 = [[0, 0], [3, 0], [3, 1], [1, 1], [1, 3], [0, 3]], seven = [[1, 2.5], [3, 2.5], [3, 0.5], [2.6, 0.5], [2.6, 2.1], [1, 2.1]];
  const cL = S.cutColour(gridGeo, [L5.map(([x, y]) => [x + 0.5, y + 0.5])], red, 'side+'), c7 = S.cutColour(gridGeo, [[...seven].reverse()], red, 'side+');
  let crossed = null; try { S.cutColour(gridGeo, [[[0, 0], [2, 2], [2, 0], [0, 2]]], red, 'side+'); } catch (e) { crossed = e.message; }
  const tri = S.cutColour(gridGeo, [[[1.1, 0.05], [1.5, 0.05], [1.1, 0.55]]], red, 'side+'), skew = S.cutColour(gridGeo, [[[0.3, 0.2], [3.7, 1.1], [3.5, 3.6], [0.4, 2.9]]], red, 'side+');
  t('3 cutColour: a concave outline (an L, a "7") colours exactly its area either way round, one crossing itself throws; no T-junction on a grid cut by them, by a small triangle inside one cell or a quad across many',
    Math.abs(colArea(cL, red) - 5) < 1e-6 && Math.abs(colArea(c7, red) - 1.44) < 1e-6 && /cross itself/.test(String(crossed)) && Math.abs(areaOf(cL) - 16) < 1e-9 && tJunctions(gridGeo) === 0 && tJunctions(cL) === 0 && tJunctions(c7) === 0 && tJunctions(tri) === 0 && tJunctions(skew) === 0,
    short({ L: colArea(cL, red), seven: colArea(c7, red), crossed, tj: [tJunctions(cL), tJunctions(c7), tJunctions(tri), tJunctions(skew)] }));
  // cutColour where polygons share an edge, or their corners sit on a triangle's edges and vertices (as glyphs, safety
  // lines and tone cells snapped to a lattice do): the surface kept and every point of it covered, in either order, the
  // coloured area exact, no T-junction. A corner cut once per line through it is two vertices at one place; cutEars took
  // them as two corners, found no free ear and lost the piece (v1-1: 0.25 m² of a 4 m quad, 13 of 200 snapped glyph cuts).
  {
    const quadGeo = (() => { const g = S.SG(null); g.quad([0, 0, 0], [4, 0, 0], [4, 4, 0], [0, 4, 0], S.SC.white); return g.take(true).vc; })(); // (its diagonal (0, 0)-(4, 4))
    // the points of a jittered 64 x 64 lattice over [0, 4]² that no triangle of g covers (each wall faces +z: x, y; a point
    // on an edge, within a nanometre, is covered: two triangles' rounding can each put it just outside)
    const uncovered = (g) => {
      const P = g.attributes.position, I = g.index, N = 64, bins = new Map(), bk = (i, j) => i * 64 + j;
      for (let k = 0; k < I.count; k += 3) {
        const T = [0, 1, 2].map((q) => [P.getX(I.getX(k + q)), P.getY(I.getX(k + q))]);
        if (Math.abs((T[1][0] - T[0][0]) * (T[2][1] - T[0][1]) - (T[2][0] - T[0][0]) * (T[1][1] - T[0][1])) < 1e-14) continue;
        const i0 = Math.max(0, Math.floor(Math.min(T[0][0], T[1][0], T[2][0]) * N / 4)), i1 = Math.min(N - 1, Math.floor(Math.max(T[0][0], T[1][0], T[2][0]) * N / 4)), j0 = Math.max(0, Math.floor(Math.min(T[0][1], T[1][1], T[2][1]) * N / 4)), j1 = Math.min(N - 1, Math.floor(Math.max(T[0][1], T[1][1], T[2][1]) * N / 4));
        for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) (bins.get(bk(i, j)) || bins.set(bk(i, j), []).get(bk(i, j))).push(T);
      }
      let miss = 0;
      for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
        const p = [(i + 0.37) * 4 / N, (j + 0.61) * 4 / N], c = (a, b) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
        if (!(bins.get(bk(i, j)) || []).some((T) => { const s1 = c(T[0], T[1]), s2 = c(T[1], T[2]), s3 = c(T[2], T[0]); return (s1 > -1e-9 && s2 > -1e-9 && s3 > -1e-9) || (s1 < 1e-9 && s2 < 1e-9 && s3 < 1e-9); })) miss++;
      }
      return miss;
    };
    const polyArea = (L) => { let a = 0; for (let k = 0; k < L.length; k++) { const p = L[k], q = L[(k + 1) % L.length]; a += p[0] * q[1] - q[0] * p[1]; } return Math.abs(a / 2); };
    let seed = 555; const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296), q4 = (v) => Math.round(v * 4) / 4;
    // a staircase ("skyline") outline on a 0.25 m lattice: columns of random heights on one base
    const stairs = () => { const x0 = q4(0.25 + rnd()), y0 = q4(0.25 + rnd()), cols = 2 + Math.floor(rnd() * 4), w = 0.25 * (1 + Math.floor(rnd() * 3)), L = [[x0, y0], [x0 + cols * w, y0]]; for (let c = cols - 1; c >= 0; c--) { const h = q4(0.5 + rnd() * 2.2); L.push([x0 + (c + 1) * w, y0 + h], [x0 + c * w, y0 + h]); } return L.filter((p, k) => !k || p[0] !== L[k - 1][0] || p[1] !== L[k - 1][1]); };
    // two convex polygons on either side of one edge through the grid's node (2, 2) at a random slope
    const sharedPair = () => { const th = 0.3 + rnd(), ux = Math.cos(th), uy = Math.sin(th), nx = -uy, ny = ux, L0 = 0.9 + rnd() * 0.3, L1 = 0.9 + rnd() * 0.3, w = 0.5 + rnd() * 0.4, p0 = [2 - ux * L0, 2 - uy * L0], p1 = [2 + ux * L1, 2 + uy * L1], bv = rnd() < 0.5 ? [2.4 + rnd() * 0.3, 2] : [2 - nx * w + ux * 0.1, 2 - ny * w + uy * 0.1]; return [[p0, p1, [p1[0] + nx * w, p1[1] + ny * w], [p0[0] + nx * w * 0.8, p0[1] + ny * w * 0.8]], [p0, bv, p1]]; };
    const P1 = [[0.5, 0.5], [2.5, 0.5], [2, 1], [1.5, 1]], P2 = [[0.5, 0.5], [1.5, 1], [1.5, 1.5], [1, 1.5]], stair = [[0.5, 0.5], [2.5, 0.5], [2.5, 2.25], [2, 2.25], [2, 1], [1.5, 1], [1.5, 1.5], [1, 1.5], [1, 2.75], [0.5, 2.75]];
    const A = [[2.8442476130527963, 1.3866182049501292], [2.2721078220464186, 2.1976979049196377], [1.7575883897764009, 2.746066222005316], [1.6663261649130954, 2.2424282316732835]], B = [[2.8442476130527963, 1.3866182049501292], [1.6663261649130954, 2.2424282316732835], [1.5709930181503295, 2]];
    const cases = [['P1, P2', quadGeo, [P1, P2], polyArea(P1) + polyArea(P2)], ['P2, P1', quadGeo, [P2, P1], polyArea(P1) + polyArea(P2)], ['stair', quadGeo, [stair], 2.75], ['A, B', gridGeo, [A, B], polyArea(A) + polyArea(B)], ['B, A', gridGeo, [B, A], polyArea(A) + polyArea(B)]];
    for (let k = 0; k < 120; k++) { const Ls = [stairs()]; if (rnd() < 0.6) Ls.push(stairs()); if (rnd() < 0.4) Ls.push(stairs()); cases.push(['stairs ' + k, k % 2 ? gridGeo : quadGeo, Ls, Ls.length === 1 && Ls[0].every((p) => p[0] <= 4 && p[1] <= 4) ? polyArea(Ls[0]) : null]); } // (the colour checked on one outline inside the wall)
    for (let k = 0; k < 60; k++) { const [a, b] = sharedPair(), want = polyArea(a) + polyArea(b); cases.push(['pair ' + k, gridGeo, [a, b], want], ['pair ' + k + ' turned', gridGeo, [b, a], want]); }
    const bad = [];
    for (const [name, g, Ls, want] of cases) {
      const c = S.cutColour(g, Ls, red, 'side+'), a = areaOf(c), miss = uncovered(c), ca = want == null ? null : colArea(c, red), tj = tJunctions(c);
      if (Math.abs(a - 16) > 1e-9 || miss || (want != null && Math.abs(ca - want) > 1e-6) || tj) bad.push({ name, a: +a.toFixed(6), miss, ca: ca == null ? null : +ca.toFixed(6), want: want == null ? null : +want.toFixed(6), tj });
    }
    t(`3 cutColour where polygons share an edge or meet a triangle's edges and vertices (the review's 5 cases, 120 snapped glyph cuts on one quad and on a 1 m grid, 60 pairs sharing an edge through a node, either way round): the surface kept and covered, the colour exact, no T-junction`,
      bad.length === 0, short({ cases: cases.length, bad: bad.length, first: bad.slice(0, 3) }));
    // the same on meshes as recipes make them, not only one lattice: the 4 m quad, 1 m and 0.5 m grids with each cell's
    // diagonal either way at random, and a 1 m grid with its inner nodes moved up to 0.2 m; cut by polygons whose corners
    // sit on the mesh's own vertices and its edges' middles (a fan of two triangles either side of an edge between two
    // such places, a convex outline through 3-4 of them, three corners in a line included, a staircase beside a fan), 120
    // meshes, either way round. The old cutEars lost up to half the wall (2 m²) in 2-5% of these cuts. (A moved grid's cut
    // points are rounded to float32 in the output, up to ~1e-7 m² of its 16: its surface is checked to 1e-6 m².)
    {
      const cr = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]), pick = (L) => L[Math.floor(rnd() * L.length)];
      const meshGeo = (kind) => {
        const n = kind === 'quad' ? 2 : kind === 'g05' ? 9 : 5, s = 4 / (n - 1), g = S.SG(null), ix = [], at = [];
        g.region();
        for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const moved = kind === 'moved' && x > 0 && y > 0 && x < n - 1 && y < n - 1, p = [Math.fround(x * s + (moved ? (rnd() - 0.5) * 0.4 : 0)), Math.fround(y * s + (moved ? (rnd() - 0.5) * 0.4 : 0)), 0]; ix.push(g.v(p, [0, 0, 1], S.SC.white)); at.push(p); }
        const sn = at.map((p) => [p[0], p[1]]);
        for (let y = 0; y + 1 < n; y++) for (let x = 0; x + 1 < n; x++) {
          const a = y * n + x, b = a + 1, c = a + n, d = c + 1, T = kind === 'quad' || rnd() < 0.5 ? [[a, b, d], [a, d, c]] : [[a, b, c], [b, d, c]];
          for (const [i, j, k] of T) { g.t(ix[i], ix[j], ix[k]); for (const [u, w] of [[i, j], [j, k], [k, i]]) sn.push([(at[u][0] + at[w][0]) / 2, (at[u][1] + at[w][1]) / 2]); }
        }
        return { g: g.take().vc, sn };
      };
      const fan = (sn) => { for (let k = 0; k < 50; k++) { const a = pick(sn), b = pick(sn), c = pick(sn), d = pick(sn), s1 = cr(a, b, c), s2 = cr(a, b, d); if (Math.abs(s1) > 0.1 && Math.abs(s2) > 0.1 && s1 * s2 < 0) return [[a, b, c], [a, b, d]]; } return []; };
      const hull = (sn) => {
        for (let k = 0; k < 50; k++) {
          const m = 3 + Math.floor(rnd() * 2), P = [];
          for (let i = 0; i < m; i++) P.push(pick(sn));
          const c = [P.reduce((s, p) => s + p[0], 0) / m, P.reduce((s, p) => s + p[1], 0) / m];
          P.sort((p, q) => Math.atan2(p[1] - c[1], p[0] - c[0]) - Math.atan2(q[1] - c[1], q[0] - c[0]));
          const U = P.filter((p, i) => !i || p[0] !== P[i - 1][0] || p[1] !== P[i - 1][1]);
          if (U.length >= 3 && polyArea(U) > 0.05 && U.every((p, i) => cr(p, U[(i + 1) % U.length], U[(i + 2) % U.length]) >= -1e-12)) return U;
        }
        return null;
      };
      const kinds = ['quad', 'g1', 'g05', 'moved'], bad2 = [];
      let n2 = 0;
      for (let k = 0; k < 120; k++) {
        const kind = kinds[k % 4], { g, sn } = meshGeo(kind), r = rnd();
        let Ls = [], want = null;
        if (r < 0.4) { Ls = fan(sn); want = Ls.length ? polyArea(Ls[0]) + polyArea(Ls[1]) : null; if (rnd() < 0.4) { const h = hull(sn); if (h) { Ls.push(h); want = null; } } }
        else if (r < 0.8) { for (let i = 1 + Math.floor(rnd() * 3); i > 0; i--) { const h = hull(sn); if (h) Ls.push(h); } want = Ls.length === 1 ? polyArea(Ls[0]) : null; }
        else Ls = [stairs(), ...fan(sn)];
        if (!Ls.length) continue;
        for (const order of [Ls, Ls.slice().reverse()]) {
          n2++;
          const c = S.cutColour(g, order, red, 'side+'), a = areaOf(c), miss = uncovered(c), ca = want == null ? null : colArea(c, red), tj = tJunctions(c);
          if (Math.abs(a - 16) > 1e-6 || miss || (want != null && Math.abs(ca - want) > 1e-6) || tj) bad2.push({ k, kind, turned: order !== Ls, a: +a.toFixed(6), miss, ca: ca == null ? null : +ca.toFixed(6), want: want == null ? null : +want.toFixed(6), tj });
        }
      }
      t(`3 ...and on the 4 m quad, 1 m and 0.5 m grids with their diagonals either way and a grid with its nodes moved, cut by polygons with corners on the mesh's vertices and its edges' middles (fans sharing an edge, convex outlines, three corners in a line), either way round (${n2} cuts): the surface kept and covered, the colour exact, no T-junction`,
        n2 >= 200 && bad2.length === 0, short({ cuts: n2, bad: bad2.length, first: bad2.slice(0, 3) }));
    }
    // the same where the mesh's numbers are float32 and the marking's float64, as a recipe has them (SG and the lofts store
    // float32; a recipe works its markings out in float64 from its own dimensions): grids whose spacing isn't exact in
    // float32 (1/3, 4/9 and 2/3 m), with their nodes moved, and one curved like a loft, each cell's diagonal either way;
    // corners taken in float64 on the mesh's nodes, its edges' middles and points along its diagonals, so each sits
    // 1e-8..1e-7 m off the float32 line it is on. cutEars took a corner's copies there as two places (CUT_SAME was a
    // nanometre) and lost the piece (v2-1: up to 7.6e-3 m² of the wall, ~1% of cuts on the curved grid). The surface is
    // checked to 1e-6 m² against the mesh's own (the curved one's isn't 16), every point covered, the colour exact.
    {
      const cr = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]), pick = (L) => L[Math.floor(rnd() * L.length)];
      const meshGeo = (kind) => {
        const n = kind === 'third' ? 13 : kind === 'ninth' ? 10 : 7, s = 4 / (n - 1), g = S.SG(null), ix = [], at = [];
        g.region();
        for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
          const inner = x > 0 && y > 0 && x < n - 1 && y < n - 1, px = x * s + (inner && kind !== 'third' ? (rnd() - 0.5) * 0.4 * s : 0), py = y * s + (inner && kind !== 'third' ? (rnd() - 0.5) * 0.4 * s : 0);
          const p = [px, py, kind === 'curved' ? 0.35 * Math.sin(px * 0.9) * Math.cos(py * 0.7) : 0];
          ix.push(g.v(p, [0, 0, 1], S.SC.white)); at.push(p); // (g keeps p as float32; at keeps the float64 numbers)
        }
        const sn = at.map((p) => [p[0], p[1]]);
        for (let y = 0; y + 1 < n; y++) for (let x = 0; x + 1 < n; x++) {
          const a = y * n + x, b = a + 1, c = a + n, d = c + 1, up = rnd() < 0.5, T = up ? [[a, b, d], [a, d, c]] : [[a, b, c], [b, d, c]];
          for (const [i, j, k] of T) { g.t(ix[i], ix[j], ix[k]); for (const [u, w] of [[i, j], [j, k], [k, i]]) sn.push([(at[u][0] + at[w][0]) / 2, (at[u][1] + at[w][1]) / 2]); }
          const [u, w] = up ? [a, d] : [b, c], tt = 0.15 + rnd() * 0.7; // (a point along the diagonal, in float64)
          sn.push([at[u][0] + (at[w][0] - at[u][0]) * tt, at[u][1] + (at[w][1] - at[u][1]) * tt]);
        }
        return { g: g.take().vc, sn };
      };
      const fan = (sn) => { for (let k = 0; k < 50; k++) { const a = pick(sn), b = pick(sn), c = pick(sn), d = pick(sn), s1 = cr(a, b, c), s2 = cr(a, b, d); if (Math.abs(s1) > 0.1 && Math.abs(s2) > 0.1 && s1 * s2 < 0) return [[a, b, c], [a, b, d]]; } return []; };
      const hull = (sn) => {
        for (let k = 0; k < 50; k++) {
          const m = 3 + Math.floor(rnd() * 3), P = [];
          for (let i = 0; i < m; i++) P.push(pick(sn));
          const c = [P.reduce((s, p) => s + p[0], 0) / m, P.reduce((s, p) => s + p[1], 0) / m];
          P.sort((p, q) => Math.atan2(p[1] - c[1], p[0] - c[0]) - Math.atan2(q[1] - c[1], q[0] - c[0]));
          const U = P.filter((p, i) => !i || p[0] !== P[i - 1][0] || p[1] !== P[i - 1][1]);
          if (U.length >= 3 && polyArea(U) > 0.05 && U.every((p, i) => cr(p, U[(i + 1) % U.length], U[(i + 2) % U.length]) >= -1e-12)) return U;
        }
        return null;
      };
      const kinds = ['third', 'ninth', 'twoThirds', 'curved'], bad3 = [];
      let n3 = 0;
      // first the review's two: a wall of 1/3 m panels (13 x 13 float32 nodes), its diagonals either way, cut by one convex
      // marking whose corner (0.5, 2.5) is on a panel's diagonal in float64 (the old cutEars lost 7e-5 m² there), and a
      // curved grid with moved nodes, cut by three markings (it lost 7.6e-3 m², a sliver through 0.7 m)
      const f32Geo = (pos, idx) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(new Array(pos.length).fill(0.5), 3)); g.setIndex(idx); g.computeVertexNormals(); return g; };
      const panels = (upLeft) => { const pos = [], idx = [], n = 13, s = 1 / 3; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) pos.push(i * s, j * s, 0); for (let j = 0; j + 1 < n; j++) for (let i = 0; i + 1 < n; i++) { const a = j * n + i, b = a + 1, c = a + n, d = c + 1; if (upLeft(i, j)) idx.push(a, b, c, b, d, c); else idx.push(a, b, d, a, d, c); } return f32Geo(pos, idx); };
      const M = [[0.5, 2.5], [1.394578164210543, 3.399122418370098], [4, 2.5], [4, 0.6666666666666666], [0.3333333333333333, 1.1666666666666667]];
      const CURVED = {"pos":[0,0,0,0.6666666865348816,0,0.19762486219406128,1.3333333730697632,0,0.32621368765830994,2,0,0.3408466577529907,2.6666667461395264,0,0.23641210794448853,3.3333332538604736,0,0.04939200356602669,4,0,-0.15488214790821075,0,0.6666666865348816,0,0.7638261318206787,0.7901660203933716,0.18898063898086548,1.4083845615386963,0.7849689722061157,0.28485965728759766,2.1120622158050537,0.6748090386390686,0.29484978318214417,2.6166441440582275,0.5677622556686401,0.22847461700439453,3.3142058849334717,0.595055878162384,0.050616566091775894,4,0.6666666865348816,-0.13832105696201324,0,1.3333333730697632,0,0.6495831608772278,1.23039710521698,0.12583784759044647,1.205752968788147,1.4101027250289917,0.17059583961963654,2.130887746810913,1.3345320224761963,0.19566771388053894,2.6035962104797363,1.388875961303711,0.14124760031700134,3.21437931060791,1.2476576566696167,0.055319882929325104,4,1.3333333730697632,-0.09217944741249084,0,2,0,0.6832560896873474,2.005686044692993,0.03352675959467888,1.3191889524459839,2.1253387928009033,0.026927737519145012,1.9397039413452148,2.122601270675659,0.02925223670899868,2.5589382648468018,2.1155941486358643,0.02336309477686882,3.435945987701416,2.0460386276245117,0.0023795687593519688,4,2,-0.02632487751543522,0,2.6666667461395264,0,0.7357679605484009,2.7729082107543945,-0.0778663158416748,1.310200810432434,2.611741304397583,-0.08236023783683777,2.1033735275268555,2.602715253829956,-0.08248955011367798,2.6458380222320557,2.785642385482788,-0.08927943557500839,3.369887113571167,2.5905158519744873,-0.009119680151343346,4,2.6666667461395264,0.04515937343239784,0,3.3333332538604736,0,0.6082430481910706,3.33477783203125,-0.1259683519601822,1.2781014442443848,3.436464548110962,-0.23679275810718536,2.0194430351257324,3.2557544708251953,-0.22077889740467072,2.7005386352539062,3.2162580490112305,-0.14374257624149323,3.4079930782318115,3.3149349689483643,-0.017726732417941093,4,3.3333332538604736,0.10698611289262772,0,4,0,0.6666666865348816,4,-0.18620656430721283,1.3333333730697632,4,-0.3073658049106598,2,4,-0.32115334272384644,2.6666667461395264,4,-0.22275277972221375,3.3333332538604736,4,-0.04653824865818024,4,4,0.14593341946601868],"idx":[0,1,7,1,8,7,1,2,9,1,9,8,2,3,9,3,10,9,3,4,10,4,11,10,4,5,11,5,12,11,5,6,12,6,13,12,7,8,14,8,15,14,8,9,16,8,16,15,9,10,17,9,17,16,10,11,17,11,18,17,11,12,18,12,19,18,12,13,20,12,20,19,14,15,22,14,22,21,15,16,23,15,23,22,16,17,24,16,24,23,17,18,25,17,25,24,18,19,25,19,26,25,19,20,27,19,27,26,21,22,29,21,29,28,22,23,30,22,30,29,23,24,31,23,31,30,24,25,32,24,32,31,25,26,33,25,33,32,26,27,33,27,34,33,28,29,36,28,36,35,29,30,37,29,37,36,30,31,37,31,38,37,31,32,38,32,39,38,32,33,39,33,40,39,33,34,40,34,41,40,35,36,42,36,43,42,36,37,43,37,44,43,37,38,45,37,45,44,38,39,45,39,46,45,39,40,46,40,47,46,40,41,48,40,48,47],"polys":[[[1.3333333333333333,4],[2.616644050491353,0.5677622452378273],[3.6071897141945857,1.6238288061072428],[1.7949422022793442,4.349588889628649]],[[1.7949422022793442,4.349588889628649],[3.6071897141945857,1.6238288061072428],[2.9623801047933376,3.160446043150827]],[[4,3.333333333333333],[3.3229190077322226,3.0594878739987807],[2.6458380154644447,2.7856424146642285],[1.8911963624569275,2.211011500428948],[0.38191305644189316,1.061749671958387]]]}; // (the review's case-2243)
      for (const [name, g, Ls, want] of [['1/3 m panels, M', panels(() => false), [M], polyArea(M)], ['1/3 m panels alternating, M', panels((i, j) => (i + j) % 2 === 1), [M], polyArea(M)], ['curved, three', f32Geo(CURVED.pos, CURVED.idx), CURVED.polys, null], ['curved, three turned', f32Geo(CURVED.pos, CURVED.idx), CURVED.polys.slice().reverse(), null]]) {
        n3++;
        const a0 = areaOf(g), c = S.cutColour(g, Ls, red, 'side+'), a = areaOf(c), miss = uncovered(c), ca = want == null ? null : colArea(c, red);
        if (Math.abs(a - a0) > 1e-6 || miss || (ca != null && Math.abs(ca - want) > 1e-6)) bad3.push({ name, a0: +a0.toFixed(7), a: +a.toFixed(7), miss, ca: ca == null ? null : +ca.toFixed(6), want: want == null ? null : +want.toFixed(6) });
      }
      for (let k = 0; k < 160; k++) {
        const kind = kinds[k % 4], { g, sn } = meshGeo(kind), a0 = areaOf(g), r = rnd();
        let Ls = [], want = null;
        if (r < 0.35) { Ls = fan(sn); want = Ls.length ? polyArea(Ls[0]) + polyArea(Ls[1]) : null; }
        else { for (let i = 1 + Math.floor(rnd() * 3); i > 0; i--) { const h = hull(sn); if (h) Ls.push(h); } want = Ls.length === 1 ? polyArea(Ls[0]) : null; }
        if (!Ls.length) continue;
        for (const order of [Ls, Ls.slice().reverse()]) {
          n3++;
          const c = S.cutColour(g, order, red, 'side+'), a = areaOf(c), miss = uncovered(c), ca = want == null || kind === 'curved' ? null : colArea(c, red);
          if (Math.abs(a - a0) > 1e-6 || miss || (ca != null && Math.abs(ca - want) > 1e-6)) bad3.push({ k, kind, turned: order !== Ls, a0: +a0.toFixed(7), a: +a.toFixed(7), miss, ca: ca == null ? null : +ca.toFixed(6), want: want == null ? null : +want.toFixed(6) });
        }
      }
      t(`3 ...and with float64 corners on float32 meshes, as recipes make them: 1/3, 4/9 and 2/3 m grids, moved and curved, corners on nodes, edge middles and along diagonals, either way round (${n3} cuts, the review's four among them): the surface kept and covered, the colour exact`,
        n3 >= 250 && bad3.length === 0, short({ cuts: n3, bad: bad3.length, first: bad3.slice(0, 3) }));
    }
  }
  // the X bow's hit surface (shullTris) cut as WP16b's near loft will be: §3.1's plates on both sides, scupper streaks, the
  // deck's fields; the surface is still shullTris (area, every vertex on it), no T-junction, about a vertex a triangle,
  // as steps (cutColourSteps: the same geometry, in slices), and quick (WP16 §4.2: an X bow's near loft in 12 ms)
  {
    const d = PARTS.hbBowX, T = ctx.shullTris(d), H = ctx.shullOf(d), g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(Array.from(T.pos), 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(new Array(T.pos.length).fill(0.5), 3));
    g.setIndex(Array.from(T.tri)); g.computeVertexNormals();
    const xs = H.rings.map((r) => r.x), x0 = Math.min(...xs), x1 = Math.max(...xs);
    let ytop = -Infinity; for (const r of H.rings) ytop = Math.max(ytop, r.yd);
    const plates = [], streaks = [], fields = [];
    for (let x = x0; x < x1; x += 4) for (let y = H.wl; y < ytop; y += 1.6) plates.push([[x, y], [Math.min(x + 4, x1), y], [Math.min(x + 4, x1), Math.min(y + 1.6, ytop)], [x, Math.min(y + 1.6, ytop)]]);
    for (let x = x0 + 1; x < x1; x += 4.5) streaks.push([[x, H.wl + 0.6], [x + 0.35, H.wl + 0.6], [x + 0.4, H.wl + 5], [x - 0.05, H.wl + 5]]);
    for (let x = x0 + 1; x < x1 - 2; x += 3) fields.push([[x, -3], [x + 2, -3], [x + 2, 3], [x, 3]]);
    const tone = (p, n, old) => old.map((c) => c * 0.98), side = plates.concat(streaks);
    const cut3 = () => S.cutColour(S.cutColour(S.cutColour(g, side, tone, 'side+'), side, tone, 'side-'), fields, tone, 'plan');
    const times = [];
    let out = null;
    for (let i = 0; i < 5; i++) times.push(ms(() => { out = cut3(); }));
    times.sort((x, y) => x - y);
    // every vertex on a shullTris triangle (to a micrometre: in its plane, inside it)
    const onSurf = (() => { const TT = []; for (let f = 0; f < T.code.length; f++) TT.push([T.tri[3 * f], T.tri[3 * f + 1], T.tri[3 * f + 2]].map((i) => [T.pos[i * 3], T.pos[i * 3 + 1], T.pos[i * 3 + 2]])); const P = out.attributes.position; let worst = 0; for (let i = 0; i < P.count; i++) { const p = [P.getX(i), P.getY(i), P.getZ(i)]; let best = Infinity; for (const [A, B, C] of TT) { const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], w = [C[0] - A[0], C[1] - A[1], C[2] - A[2]], n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], nl = Math.hypot(...n); if (nl < 1e-12) continue; const q = [p[0] - A[0], p[1] - A[1], p[2] - A[2]], dist = Math.abs(q[0] * n[0] + q[1] * n[1] + q[2] * n[2]) / nl; if (dist >= best) continue; const uu = u[0] * u[0] + u[1] * u[1] + u[2] * u[2], uw = u[0] * w[0] + u[1] * w[1] + u[2] * w[2], ww = w[0] * w[0] + w[1] * w[1] + w[2] * w[2], qu = q[0] * u[0] + q[1] * u[1] + q[2] * u[2], qw = q[0] * w[0] + q[1] * w[1] + q[2] * w[2], den = uu * ww - uw * uw, s1 = (ww * qu - uw * qw) / den, s2 = (uu * qw - uw * qu) / den; if (s1 >= -1e-6 && s2 >= -1e-6 && s1 + s2 <= 1 + 1e-6) best = dist; } worst = Math.max(worst, best); } return worst; })();
    const steps = (() => { const it = S.cutColourSteps(g, side, tone, 'side+'); let n = 0, r; do { r = it.next(); n++; } while (!r.done); return { n, same: hashModel({ pieces: [[r.value, 'shipVC']], subs: [] }) === hashModel({ pieces: [[S.cutColour(g, side, tone, 'side+'), 'shipVC']], subs: [] }) }; })();
    const tris = out.index.count / 3, verts = out.attributes.position.count, tj = tJunctions(out);
    t(`3 cutColour on the X bow's loft (${side.length} polygons a side, ${fields.length} deck fields): still shullTris (area, every vertex within ${onSurf.toExponential(1)} m), no T-junction, ${(verts / tris).toFixed(2)} vertices a triangle, ${steps.n} steps giving the same, ${times[0].toFixed(1)} ms at best of 5 (under 150, on a shared machine: it was 175-365 on an idle one)`,
      Math.abs(areaOf(out) - areaOf(g)) < 1e-3 && onSurf < 1e-6 && tj === 0 && verts / tris < 1.3 && steps.n >= 3 && steps.same && times[0] < 150, short({ tris, verts, tj, times: times.map((x) => +x.toFixed(1)) }));
  }
  // a big flat wall (14 x 5 m as one quad, as SG.quad builds a deckhouse's side) cut into 280 tone cells, as WP16c's plate
  // tones will be: each cell meets only the pieces near it (was every piece the cells before it made: 85 ms of CPU in one
  // step), the work comes in steps (each about a millisecond's, whatever the triangles: one big triangle's is one step), the
  // same geometry either way, its area and the cells' (17.5 m²) exact, no T-junction. Timed in CPU (process.cpuUsage), so
  // a machine other runs share doesn't fail it.
  {
    const g0 = S.SG(null); g0.quad([-7, -2.5, 0], [7, -2.5, 0], [7, 2.5, 0], [-7, 2.5, 0], S.SC.white);
    const wall = g0.take(true).vc, cells = [], dark = [0.1, 0.2, 0.3];
    for (let u = -7; u < 7; u += 0.5) for (let v = -2.5; v < 2.5; v += 0.5) cells.push([[u, v], [u + 0.25, v], [u + 0.25, v + 0.25], [u, v + 0.25]]);
    const cpu = () => { const c = process.cpuUsage(); return (c.user + c.system) / 1000; };
    let best = Infinity, longest = Infinity, n = 0, out = null;
    for (let i = 0; i < 5; i++) {
      const it = S.cutColourSteps(wall, cells, dark, 'side+'); let r, w = 0, tot = 0; n = 0;
      do { const c0 = cpu(); r = it.next(); const d = cpu() - c0; w = Math.max(w, d); tot += d; n++; } while (!r.done);
      best = Math.min(best, tot); longest = Math.min(longest, w); out = r.value;
    }
    const same = hashModel({ pieces: [[out, 'shipVC']], subs: [] }) === hashModel({ pieces: [[S.cutColour(wall, cells, dark, 'side+'), 'shipVC']], subs: [] });
    t(`3 cutColour on a big flat wall (one 14 x 5 m quad, ${cells.length} tone cells): its area and the cells' exact (${colArea(out, dark).toFixed(3)} m²), no T-junction, ${n} steps giving the same, ${best.toFixed(1)} ms of CPU at best of 5 (under 60: the old cut's 85, this one's 13-17, 48 once beside four other suites at a load of 18), its longest step ${longest.toFixed(1)} ms`,
      Math.abs(areaOf(out) - 70) < 1e-6 && Math.abs(colArea(out, dark) - 17.5) < 1e-6 && tJunctions(out) === 0 && n >= 3 && same && best < 60, short({ tris: out.index.count / 3, best: +best.toFixed(1), longest: +longest.toFixed(1), n }));
  }
  // camoSplit: a white number cut into a camouflaged piece goes to shipVC, the paint stays shipCamo (the tail with each)
  const csg = S.SG(ctx.SKINS.navySplinter);
  csg.quad([0, 0, 0], [4, 0, 0], [4, 2, 0], [0, 2, 0], S.SC.paint(ctx.SKINS.navySplinter)).quad([0, 0, 0], [0, 2, 0], [0, 2, -1], [0, 0, -1], S.SC.paint(ctx.SKINS.navySplinter));
  const camoG = csg.take().camo;
  camoG.userData.tail = 3;
  const numbered = S.cutColour(camoG, [[[1, 0.5], [2, 0.5], [2, 1.5], [1, 1.5]]], S.SC.numWhite, 'side+'), split = S.camoSplit(numbered, ctx.SKINS.navySplinter, 'near'), plainSplit = S.camoSplit(numbered, ctx.SKINS.navyGrey, 'near');
  const kinds = split.map((p) => [p[1], p[0].index.count / 3, p[0].userData.tail]);
  t('3 camoSplit: on a camouflage skin a cut piece\'s paint stays shipCamo and a white number goes to shipVC (each keeping its share of the tail, the triangles all there); on a plain skin one shipVC piece',
    split.length === 2 && split[0][1] === 'shipCamo' && split[1][1] === 'shipVC' && split.every((p) => p[2] === 'near') && kinds[0][1] + kinds[1][1] === numbered.index.count / 3 && Math.abs(colArea(split[1][0], S.SC.numWhite) - 1) < 1e-6 && kinds[0][2] === 3 && plainSplit.length === 1 && plainSplit[0][1] === 'shipVC', short(kinds));
  // far: the default box in the skin's paint, its top band; a FAR row; a row's bare geometry filled in; inner parts none
  const fb = S.far(PARTS.deckhouseL, 'navyGrey'), f2 = S.far(PARTS.deckhouseL, 'navyGrey');
  S.FAR.funnel = () => ({ top: { h: 0.8, rgb: S.SC.soot } });
  const ff = S.far(PARTS.funnel, 'navyGrey');
  S.FAR.mastPole = () => null;
  const fn = S.far(PARTS.mastPole, null);
  S.FAR.mastLattice = () => new THREE.BoxGeometry(1, 2, 3).toNonIndexed().deleteAttribute('normal');
  const fbare = S.far(PARTS.mastLattice, 'patrolWhite');
  delete S.FAR.funnel; delete S.FAR.mastPole; delete S.FAR.mastLattice;
  const fc = ff.attributes.color, sootN = (() => { let n = 0; for (let i = 0; i < fc.count; i++) if (Math.abs(fc.getX(i) - S.SC.soot[0]) < 1e-6) n++; return n; })();
  const bareOK = fbare.index && fbare.attributes.normal && fbare.attributes.uv && Math.abs(fbare.attributes.color.getX(0) - S.SC.lin(ctx.SKINS.patrolWhite.base)[0]) < 1e-6 && short(fbare.userData.runs.mid) === '[0,36]' && fbare.userData.runs.own;
  t('3 far: the box in the skin\'s paint (12 triangles, one geometry cached), a FAR row\'s black top band, null for nothing far, a row\'s bare geometry given an index, normals, uv, the paint and runs; none inside a hull',
    fb && fb.index.count === 36 && fb === f2 && Math.abs(fb.attributes.color.getX(0) - S.SC.lin('#8b939a')[0]) < 1e-6 && ff.index.count === 60 && sootN === 20 && fn === null && bareOK && S.far(PARTS.turbine) === null,
    short({ fb: fb && fb.index.count, ff: ff.index.count, sootN, bareOK }));
  // FIT: every fitting builds, classed, of the allowed kinds, deterministic, with no coplanar overlap and no step under 3 cm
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
    const items = tierItems(ps), co = planeScan(items, 0, 0.001, false), re = planeScan(items, 0.001, 0.0299, true), tl = tallIssues(ps, { w: 0, h: 0, depth: 0 });
    if (!allOK || co.length || re.length || tl.bad.length || hashLook(node(b)) !== hashLook(mm)) fitBad.push(`${k} ${short({ allOK, co, re, tall: tl.bad })}`);
    fitHash.push(k + ':' + items.length);
  }
  t('3 FIT: every fitting builds classed pieces of the allowed kinds, twice the same, no coplanar overlap, no step under 3 cm, its tall rods thin', !fitBad.length, fitBad.join(' | ') || fitHash.join(' '));
  const wp = fits.whip(), wb = new THREE.Box3().setFromBufferAttribute(wp[0][0].attributes.position), rr = fits.railRun(), rb = new THREE.Box3().setFromBufferAttribute(rr[0][0].attributes.position);
  const ph = fits.porthole(), wbnd = fits.windowBand();
  t('3 FIT: a whip is tall (never picked, never casting), 6 m at most, Ø 5 cm at its foot; a rail stands 1 m; recesses give their opening to cut (porthole side-, window band end+)',
    wp[0][3] && wp[0][3].tall && wp[0][2] === 'fine' && wb.max.y - wb.min.y <= 6 + 1e-9 && wb.max.x - wb.min.x <= 0.06 && Math.abs(rb.max.y - 1.3) < 1e-6 && ph.hole[0].proj === 'side-' && ph.hole[0].poly.length === 12 && wbnd.hole[0].proj === 'end+' && wbnd.some((p) => p[1] === 'glass' && p[2] === 'near'),
    short({ whip: [wb.min, wb.max], rail: rb.max.y, ph: ph.hole[0].proj, wb: wbnd.hole[0].proj }));
  // slicing: a recipe written as steps (a generator) builds through model() as one built at once, and modelSteps hands
  // back its steps; a dressing hook written as steps runs through dress() (drained) and vm.dressSteps (one step at a time)
  S.BUILD.__wp16aSteps = function* (d) { const sg = S.SG(null), list = []; for (let i = 0; i < 3; i++) { sg.box(i, i + 0.5, 0, 1, 0, 1, S.SC.white); list.push(...sg.pieces('mid')); yield; } return S.node(list); };
  const dS = { ...PARTS.funnel, type: '__wp16aSteps', body3d: '__wp16aSteps', ship: true }, mS = model(dS, false, null);
  for (const k2 of [...S.models.keys()]) if (k2.startsWith('__wp16aSteps')) S.models.delete(k2);
  const itS = S.modelSteps(dS, null, null);
  let nS = 0, rS;
  do { rS = itS.next(); nS++; } while (!rS.done);
  delete S.BUILD.__wp16aSteps;
  t('3 slicing: a recipe written as steps builds through model() (12 triangles a box, 3 boxes) and modelSteps yields between its steps, then caches it', mS.pieces.length === 1 && mS.pieces[0][0].userData.runs.mid[1] === 108 && nS === 4 && rS.value && rS.value === model(dS, false, null), short({ nS }));
}

// The contract's checks on a part's model (pieces at rest, ps) for one context and paint: its pieces' kinds and classes,
// every midOnly piece over the same footprint as its near twin, no coplanar overlap and no step under 3 cm (proud, or a
// recess's back beside the wall round its hole) in a drawn set, a building's coverage. Lists of what's wrong, by check.
function strictIssues(d, ps, cx, sk, building) {
  const out = { kind: [], twin: [], coplanar: [], relief: [], cover: [] };
  for (const pc of ps) { const Rn = runsOf(pc.g); if (!(S.KINDS.has(pc.kind) && Rn && Rn.own)) out.kind.push(`${pc.kind}${Rn && Rn.own ? '' : ' unclassed'}`); }
  const tw = twinIssue(ps);
  if (tw) out.twin.push(tw);
  const items = tierItems(ps), co = planeScan(items, 0, 0.001, false, 2), re = planeScan(items, 0.001, 0.0299, true, 2);
  if (co.length) out.coplanar.push(short(co));
  if (re.length) out.relief.push(short(re));
  if (building) {
    const C = S.coverage(d, cx, sk), low = ['fore', 'aft', 'port', 'stbd', 'top'].filter((f) => C[f].cover < 0.85 || C[f].recess > 2.4);
    if (low.length || Math.abs(C.roof - d.h / 2) > 0.015) out.cover.push(short(C));
  }
  return out;
}

// the checks themselves, on a test part built through the contract (S.BUILD.__wp16aTest: a 14 × 5 × 12 m house, walls
// 0.1 m in from its box, a window band cut into its fore wall, a door, its roof plain (midOnly) and marked (near) at the
// box top) and on copies of it each broken one way: they must find exactly what was broken; and a copy built right whose
// walls lean in 0.25 m (§3.3's aegis lean: its roof's margin seen edge-on, open, never a recess) must pass
{
  const SGc = S.SG, SC = S.SC, FIT = S.FIT, CU = S.cutColour;
  S.BUILD.__wp16aTest = (d, flip, skin, cx) => {
    const Sk = skin ? ctx.SKINS[skin] : null, paint = SC.paint(Sk), w = d.w / 2, h = d.h / 2, D = d.depth / 2, e = 0.1, bad = d.bad || '', g = SGc(Sk), list = [];
    const ln = bad === 'lean' ? 0.25 : 0; // (its walls leaning in from their feet, its roof as far in)
    if (ln) {
      const x0 = -w + e, x1 = w - e, z0 = -D + e, z1 = D - e, yt = h - 0.3;
      g.quad([x1, -h, z0], [x1, -h, z1], [x1 - ln, yt, z1 - ln], [x1 - ln, yt, z0 + ln], paint).quad([x0, -h, z1], [x0, -h, z0], [x0 + ln, yt, z0 + ln], [x0 + ln, yt, z1 - ln], paint);
      g.quad([x1, -h, z1], [x0, -h, z1], [x0 + ln, yt, z1 - ln], [x1 - ln, yt, z1 - ln], paint).quad([x0, -h, z0], [x1, -h, z0], [x1 - ln, yt, z0 + ln], [x0 + ln, yt, z0 + ln], paint);
      list.push(...g.pieces('mid'));
      g.box(x0 + ln, x1 - ln, yt, h, z0 + ln, z1 - ln, paint, '-y+y');
      list.push(...g.pieces('mid'));
      g.quad([x0 + ln, h, z0 + ln], [x0 + ln, h, z1 - ln], [x1 - ln, h, z1 - ln], [x1 - ln, h, z0 + ln], SC.deck);
      list.push(...g.pieces('mid'));
      return S.node(list);
    }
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
    if (bad === 'twinShape') { // (a near "twin" over the same plane and area, but elsewhere on it: 2 m forward)
      list.push([top.clone(), 'shipVC', 'midOnly']);
      list.push([top.clone().translate(2, 0, 0), 'shipVC', 'near']);
    } else {
      list.push([top.clone(), 'shipVC', 'midOnly']);
      if (!bad.includes('twin')) list.push([CU(top, [[[-2, -2], [2, -2], [2, 2], [-2, 2]]], SC.yellow, 'plan'), 'shipVC', 'near']);
    }
    if (bad.includes('coplanar')) { g.quad([-w + e, -h + 1, D - e], [-w + e + 2, -h + 1, D - e], [-w + e + 2, -h + 2, D - e], [-w + e, -h + 2, D - e], SC.rust); list.push(...g.pieces('near')); }
    if (bad.includes('relief')) { g.box(-w + 1, -w + 3, -h + 1, -h + 2, D - e, D - e + 0.01, SC.rust, '-z'); list.push(...g.pieces('near')); }
    if (bad.includes('recess')) { // (a 2 × 1 m hole cut in the aft wall, its dark back set 1 cm in: a recess under 3 cm)
      list.splice(0, 1);
      g.box(-w + e, w - e, -h, h - 0.3, -D + e, D - e, paint, '-y+y+x-x');
      list.push(...g.pieces('mid'));
      g.quad([-w + e, -h, -D + e], [-w + e, -h, D - e], [-w + e, h - 0.3, D - e], [-w + e, h - 0.3, -D + e], paint);
      list.push([CU(g.take().vc, [[[-1, -1], [1, -1], [1, 0], [-1, 0]]], null, 'end-'), 'shipVC', 'mid']);
      g.quad([-w + e + 0.01, -1, -1], [-w + e + 0.01, -1, 1], [-w + e + 0.01, 0, 1], [-w + e + 0.01, 0, -1], SC.winBack);
      list.push(...g.pieces('mid'));
    }
    if (bad.includes('kind')) { g.box(-1, 1, -1, 1, -1, 1, SC.white); list.push([g.take().vc, 'steel', 'mid']); }
    if (bad.includes('cover')) { list.splice(0, 1); g.box(-w + 3, w - e, -h, h - 0.3, -D + e, D - e, paint, '-y+y+x'); list.push(...g.pieces('mid')); }
    return S.node(list);
  };
  const mk = (bad) => ({ ...PARTS.deckhouseL, type: '__wp16aTest' + (bad || ''), body3d: '__wp16aTest', bad, ship: true });
  const issues = (bad) => { const d = mk(bad), r = strictIssues(d, pieces(model(d, false, 'navyGrey', null)), null, 'navyGrey', true); return Object.fromEntries(Object.entries(r).filter(([, v]) => v.length).map(([k2, v]) => [k2, v.length])); };
  const good = issues(''), lean = issues('lean'), found = {};
  for (const b of ['twin', 'twinShape', 'coplanar', 'relief', 'recess', 'kind', 'cover']) found[b] = issues(b);
  const want = { twinShape: 'twin', recess: 'relief' };
  t('4 the contract\'s checks pass a part built to it (walls, a window band cut into its wall, a door, a roof plain and marked; its walls leaning in) and find each fault put into a copy, and only it (a twin elsewhere on its plane, a recess\'s back 1 cm in)',
    !Object.keys(good).length && !Object.keys(lean).length && Object.entries(found).every(([b, r]) => Object.keys(r).length === 1 && r[want[b] || b] > 0), short({ good, lean, found }));
  delete S.BUILD.__wp16aTest;
}

// ================================================================== 4. every ship part's model
const counts = {};
{
  const inBox = [], tallBad = [], roleBad = [], runBad = [], kindBad = [], twinBad = [], coplanar = [], relief = [], coverBad = [], detBad = [], oldBad = [], freeBad = [];
  const CLS = S.CLS;
  let nModels = 0, nNew = 0, nChecked = 0;
  const v4 = new THREE.Vector3();
  // the roles of §3.3's limits a part's model must have, where (null: anywhere)
  const wantRoles = (d) => {
    const want = {}, st = d.style;
    if (d.shull && d.shull.ends && d.shull.ends.fore === 'ramp') { const Rp = ctx.shRampLay(d); want.shRamp = [Rp.x, Rp.y, 0]; }
    if (st === 'screw') want.shScrew = [0, 0, 0];
    if (st === 'rudder') want.shRud = [ctx.shRudderLay(d).xs, 0, 0];
    if (st === 'outboard') want.shOut = [ctx.shOutboardLay(d).cl, 0, 0];
    if (st === 'waterjet') want.shJet = [ctx.shJetLay(d).xn, 0, 0];
    if (d.shape === 'tgun') { const ty = ctx.gunLayout(d).ty; want.yaw = [0, ty, 0]; want.pitch = [0, ty, 0]; want.recoil = [0, ty, 0]; }
    if (d.shape === 'tradar') { const Rd = ctx.radarLayout(d); if (Rd.track) { want.yaw = [0, Rd.ty, 0]; want.pitch = [0, Rd.ty, 0]; } else want.antenna = [0, Rd.ant.y, 0]; }
    if (st === 'nvCiws') { const Lc = ctx.nvCiwsLay(d); want.nvYaw = [0, Lc.yb, 0]; want.nvPitch = [Lc.gun.x, Lc.gun.y, 0]; want.nvSpin = [Lc.gun.x, Lc.gun.y, 0]; }
    if (st === 'nvAsm' || st === 'nvVls') for (let i = 0; i < d.weapon.ammo; i++) want['nvCap' + i] = null;
    return want;
  };
  // a model's roles: each node's pivot, and the box of everything under it, in the part's frame at rest
  const rolesOf = (m) => {
    const got = {};
    (function walk(n, M, into) {
      for (const [g] of n.pieces) for (const r of into) { const P = g.attributes.position; for (let i = 0; i < P.count; i++) { v4.fromBufferAttribute(P, i).applyMatrix4(M); got[r].box.expandByPoint(v4); } }
      for (const s2 of n.subs) {
        const Lm = new THREE.Matrix4().compose(new THREE.Vector3(...(s2.pos || [0, 0, 0])), new THREE.Quaternion().setFromEuler(new THREE.Euler(...(s2.rot || [0, 0, 0]))), new THREE.Vector3(1, 1, 1)), W = new THREE.Matrix4().multiplyMatrices(M, Lm);
        if (s2.role) got[s2.role] = { at: new THREE.Vector3().setFromMatrixPosition(W).toArray(), box: new THREE.Box3() };
        walk(s2, W, s2.role ? into.concat([s2.role]) : into);
      }
    })(m, new THREE.Matrix4(), []);
    return got;
  };
  const roleIssues = (d, m) => {
    const out = [], want = wantRoles(d), got = rolesOf(m), st = d.style;
    for (const [role, at] of Object.entries(want)) {
      if (!got[role]) out.push(`no ${role}`);
      else if (at && Math.hypot(got[role].at[0] - at[0], got[role].at[1] - at[1], got[role].at[2] - at[2]) > 1e-6) out.push(`${role} at ${short(got[role].at)}, not ${short(at)}`);
    }
    if (d.shape === 'tgun' && Math.abs(ctx.gunLayout(d).ty - (-d.h / 2 + d.aim.pivot * d.h)) > 1e-9) out.push(`trunnion ${ctx.gunLayout(d).ty}`);
    // a gun's muzzle at +h/2: the barrel (the recoil node and what it carries) ends at its box top, within 1.5 cm
    if (d.shape === 'tgun' && got.recoil && Math.abs(got.recoil.box.max.y - d.h / 2) > 0.015) out.push(`muzzle at ${got.recoil.box.max.y.toFixed(3)}, not ${d.h / 2}`);
    // a launcher's lids over their cells: a cell's lid covers at least 90 % of the cell (VLS) and keeps within 3 cm of it,
    // a canister's within 5 cm of its mouth
    if (st === 'nvVls') { const Lv = ctx.nvVlsLay(d); Lv.cells.forEach((c, i) => { const B = got['nvCap' + i] && got['nvCap' + i].box; if (!B || B.isEmpty()) return; const ov = Math.max(0, Math.min(B.max.x, c.x + Lv.cx / 2) - Math.max(B.min.x, c.x - Lv.cx / 2)) * Math.max(0, Math.min(B.max.z, c.z + Lv.cz / 2) - Math.max(B.min.z, c.z - Lv.cz / 2)); if (ov < 0.9 * Lv.cx * Lv.cz || B.min.x < c.x - Lv.cx / 2 - 0.03 || B.max.x > c.x + Lv.cx / 2 + 0.03 || B.min.z < c.z - Lv.cz / 2 - 0.03 || B.max.z > c.z + Lv.cz / 2 + 0.03) out.push(`nvCap${i} not over its cell`); }); }
    if (st === 'nvAsm') { const La = ctx.nvAsmLay(d); for (let i = 0; i < d.weapon.ammo; i++) { const B = got['nvCap' + i] && got['nvCap' + i].box; if (!B || B.isEmpty()) continue; const c = B.getCenter(new THREE.Vector3()), mo = La.mouth(i); if (Math.hypot(c.x - mo.x, c.y - mo.y, c.z - mo.z) > 0.05) out.push(`nvCap${i} ${Math.hypot(c.x - mo.x, c.y - mo.y, c.z - mo.z).toFixed(3)} m off its mouth`); } }
    return out;
  };
  for (const k in PARTS) {
    const d = PARTS[k];
    if (!d.ship) continue;
    const row = CAPS[k], strict = row && !row.old, cnt = { midOnly: 0, mid: 0, near: 0, fine: 0 };
    if (strict) nNew++;
    let rebuilt = false; // (a piece classed, or of the contract's paint kinds: SG's, which no recipe before it makes)
    // (a shape is checked once per part: the same triangles, nodes and flags in another context variant or paint give the
    // same answers, so a deckhouse's 128 variants cost what its distinct shapes do)
    const shapes = new Set();
    for (const cx of variants(d)) {
      for (const sk of SKINS4) {
        const m = model(d, false, sk, cx), ps = pieces(m), n = { midOnly: 0, mid: 0, near: 0, fine: 0 };
        nModels++;
        for (const pc of ps) {
          const Rn = runsOf(pc.g), ic = pc.g.index ? pc.g.index.count : Rn && !Rn.own ? pc.g.attributes.position.count : -1;
          if ((Rn && Rn.own) || pc.kind === 'shipVC' || pc.kind === 'shipCamo') rebuilt = true;
          if (!Rn || ic < 0) { runBad.push(`${k} no runs, or classed runs with no index`); continue; }
          let at = 0;
          for (const c of CLS) { if (Rn[c][0] !== at) runBad.push(`${k} ${c} starts at ${Rn[c][0]}, not ${at}`); at += Rn[c][1]; n[c] += Rn[c][1] / 3; }
          if (at !== ic || Rn.tail[0] + Rn.tail[1] !== Rn.near[0] + Rn.near[1] || Rn.tail[0] < Rn.near[0]) runBad.push(`${k} runs ${short(Rn)} over ${ic}`);
        }
        for (const c of CLS) cnt[c] = Math.max(cnt[c], n[c]);
        // the shape's checks once a distinct shape (a paint or a context variant that changes a model's triangles is
        // checked as well)
        const shape = hashShape(m), first = !shapes.has(shape);
        // two builds the same (built afresh, never from the cache) in every context variant: unpainted and in every paint
        // that makes a distinct shape; and a model that serves every paint (its paint not in its geometry) the same as the
        // one built in each paint
        if (first || sk === null || S.paintFree(m)) {
          const fresh = S.fresh(d, sk, cx), hf = hashLook(fresh);
          if (hf !== hashLook(m)) (S.paintFree(m) && hashLook(S.fresh(d, sk, cx)) === hf ? freeBad : detBad).push(`${k}${cx ? short(cx) : ''}${sk ? '|' + sk : ''}`);
        }
        if (!first) continue;
        shapes.add(shape);
        nChecked++;
        // inside its clash shape (its box for most; the Gun House its outline prism, the ring its lathe outline), at rest;
        // tall rods exempt but checked thin (or a small head) and at most 6.4 m past the box
        const Sh = ctx.clashShape(d, false), hd = (d.depth || d.w) / 2, dep = Sh.depth || d.depth || d.w, allow = row && row.box;
        let worst = 0;
        for (const pc of ps) {
          if (pc.fl && pc.fl.tall) continue;
          const P = pc.g.attributes.position;
          for (let i = 0; i < P.count; i++) {
            v3.fromBufferAttribute(P, i).applyMatrix4(pc.M);
            const ex = Math.max(Math.abs(v3.x) - d.w / 2, Math.abs(v3.y) - d.h / 2, Math.abs(v3.z) - hd);
            if (allow && ex > 0.015 && v3.x >= allow[0][0] && v3.x <= allow[0][1] && v3.y >= allow[1][0] && v3.y <= allow[1][1] && v3.z >= allow[2][0] && v3.z <= allow[2][1]) continue; // (today's feed boom, where it is today)
            worst = Math.max(worst, ex);
            if (Sh.box || d.shull) continue;
            let sp = ctx.clashSpan(Sh, v3.y);
            if (!sp) { const a2 = ctx.clashSpan(Sh, v3.y - 0.003), c2 = ctx.clashSpan(Sh, v3.y + 0.003); sp = a2 && c2 ? [Math.min(a2[0], c2[0]), Math.max(a2[1], c2[1]), a2[2] || c2[2]] : a2 || c2; }
            if (!sp) { worst = 9; continue; }
            const e = sp[2] ? 0 : Sh.pad, lo = sp[0] - e, hi = sp[1] + e;
            worst = Math.max(worst, Sh.round && !sp[2] ? Math.hypot(v3.x - (lo + hi) / 2, v3.z) - (hi - lo) / 2 : Math.max(lo - v3.x, v3.x - hi, Math.abs(v3.z) - (sp[2] ? hd : dep / 2 + e)));
          }
        }
        if (worst > 0.015) inBox.push(`${k}${sk ? '|' + sk : ''}${cx ? short(cx) : ''} ${worst.toFixed(3)}`);
        const tl = tallIssues(ps, d);
        if (tl.bad.length || tl.reach > 6.4) tallBad.push(`${k}${cx ? short(cx) : ''} ${tl.bad[0] || 'reaches ' + tl.reach.toFixed(2) + ' m past its box'}`);
        // its roles at their pivots (§3.3's limits), in every context variant and shape
        for (const x of roleIssues(d, m)) roleBad.push(`${k}${cx ? short(cx) : ''} ${x}`);
        if (!strict) continue;
        const iss = strictIssues(d, ps, cx, sk, BUILDINGS.includes(k));
        for (const [name, list] of Object.entries({ kind: kindBad, twin: twinBad, coplanar, relief, cover: coverBad })) for (const x of iss[name]) list.push(`${k}${cx ? short(cx) : ''}${sk ? '|' + sk : ''} ${x}`);
      }
    }
    // a row still marked old once the part's model keeps classed pieces or the contract's paint kinds: drop old (the
    // contract's checks are owed: a recipe rebuilt with SG but its classes left off is held to them all the same)
    if (row && row.old && rebuilt) oldBad.push(k);
    counts[k] = cnt;
  }
  const nShip = Object.values(PARTS).filter((d) => d.ship).length;
  t(`4 every ship part's model in every paint and context variant (${nModels} of ${nShip} parts, ${nChecked} distinct shapes) has its runs in order (over an index where it is classed)`, !runBad.length && nShip === 74, // (73, and PR #62's Catalyna hull)
    runBad.slice(0, 6).join('; '));
  t('4 every ship part\'s model lies inside its box (the Gun House in its outline prism, the ring in its lathe outline), at rest, in every paint and context variant', !inBox.length, inBox.slice(0, 8).join('; '));
  t('4 ... its tall rods thin (≤ 6 cm across, ≤ 6 m long; a head ≤ 0.4 m), never more than 6.4 m past its box', !tallBad.length, tallBad.slice(0, 6).join('; '));
  t('4 every role of §3.3\'s limits at its pivot in every context variant (ramp, screws, rudders, outboard, waterjet, the guns\' trunnions and muzzles at +h/2, radars, the close-in gun, the lids over their cells and mouths)', !roleBad.length, roleBad.slice(0, 6).join('; '));
  t('4 two builds of every ship part\'s model are the same, in every context variant, unpainted and in every paint that changes its shape', !detBad.length, detBad.slice(0, 8).join(' '));
  t('4 a model that serves every paint (its paint not in its geometry) is the one built in each', !freeBad.length, freeBad.slice(0, 8).join(' '));
  t('4 no caps row still marked old once its part\'s model keeps classed pieces or pieces of the contract\'s paint kinds, shipVC and shipCamo (the contract\'s checks below then run on it)', !oldBad.length, oldBad.join(' '));
  t(`4 parts rebuilt to the contract (${nNew} of ${nShip}): every piece classed and of the allowed kinds (shipVC, shipCamo, glass)`, !kindBad.length, kindBad.slice(0, 6).join('; '));
  t('4 ... every midOnly piece over the same footprint as its near twin', !twinBad.length, twinBad.slice(0, 4).join('; '));
  t('4 ... no two triangles of a drawn set (T2, T1, T0) coplanar and overlapping', !coplanar.length, coplanar.slice(0, 4).join('; '));
  t('4 ... nothing proud or recessed by less than 3 cm in a drawn set (a recess\'s back beside the wall round its hole too)', !relief.length, relief.slice(0, 4).join('; '));
  t('4 ... every building\'s side and top faces 85 % covered within 0.5 m, recesses 2.4 m at most, its roof at its box top', !coverBad.length, coverBad.slice(0, 3).join('; '));
  // today's buildings, measured (for the packages: where they start)
  const today = BUILDINGS.map((k) => { const C = S.coverage(PARTS[k], null, null); return `${k} ${['fore', 'aft', 'port', 'stbd', 'top'].map((f) => Math.round(C[f].cover * 100)).join('/')} recess ${Math.max(...['fore', 'aft', 'port', 'stbd', 'top'].map((f) => C[f].recess)).toFixed(2)} roof ${(C.roof - PARTS[k].h / 2).toFixed(2)}`; });
  console.log('      (coverage today, fore/aft/port/stbd/top %, deepest recess m, roof against the box top: ' + today.join('; ') + ')');
}

// ================================================================== 5. the caps, the dressing, the shares
{
  const CLS = S.CLS, over = [];
  for (const [k, c] of Object.entries(counts)) {
    const row = CAPS[k];
    if (!row) { over.push(`${k}: no caps row`); continue; }
    for (const q of CLS) if (c[q] > row[q]) over.push(`${k} ${q} ${c[q]} > ${row[q]}`);
  }
  t('5 every ship part\'s triangles, class by class, within its caps row', !over.length, over.slice(0, 8).join('; '));
  // the dressing on the Arley as she flies: each hook run alone on her VesselMesh, its triangles by class against its row,
  // its pieces kept to the contract (classed, of the allowed kinds, no coplanar overlap, no step under 3 cm, tall rods
  // thin) and two runs the same
  const A = ctx.partsFromDesign(ctx.templateRows(ctx.TEMPLATES.arley)), vmA = new P3.VesselMesh(A, {}), dressBad = [];
  const dressed = { dress: S.shipDress, superDress: S.superDress }, dcount = {};
  for (const [name, hook] of Object.entries(dressed)) {
    const runOnce = () => {
      for (const rig of vmA.list) S.dropDress(rig);
      S.drain(hook(vmA, A));
      const ms2 = vmA.list.flatMap((rig) => rig.dressMeshes || []), H = hasher(), c = { midOnly: 0, mid: 0, near: 0, fine: 0 }, items = [], tall = [];
      for (const m of ms2) {
        const g = m.geometry, Rn = g.userData.runs;
        if (!Rn || !Rn.own || !S.KINDS.has(m.userData.kind)) dressBad.push(`${name}: a piece ${m.userData.kind} ${Rn && Rn.own ? '' : 'unclassed'}`);
        for (const q of CLS) c[q] += Rn[q][1] / 3;
        for (const k2 of ['position', 'color']) H.arr(g.attributes[k2].array);
        H.arr(g.index.array);
        const pc = { g, kind: m.userData.kind, fl: m.userData.tall ? { tall: true } : null, M: new THREE.Matrix4() };
        items.push(...tierItems([pc]));
        if (pc.fl) tall.push(pc);
      }
      return { c, hash: H.get(), items, tall };
    };
    const r1 = runOnce(), r2 = runOnce();
    for (const rig of vmA.list) S.dropDress(rig);
    dcount[name] = r1.c;
    if (r1.hash !== r2.hash) dressBad.push(`${name}: two runs differ`);
    const co = planeScan(r1.items, 0, 0.001, false, 2), re = planeScan(r1.items, 0.001, 0.0299, true, 2), tl = tallIssues(r1.tall, { w: 0, h: 0, depth: 0 });
    if (co.length) dressBad.push(`${name}: coplanar ${short(co)}`);
    if (re.length) dressBad.push(`${name}: a step under 3 cm ${short(re)}`);
    if (tl.bad.length) dressBad.push(`${name}: ${tl.bad[0]}`);
    for (const q of CLS) if (r1.c[q] > CAPS[name][q]) over.push(`${name} ${q} ${r1.c[q]} > ${CAPS[name][q]}`);
  }
  vmA.dispose();
  t(`5 the Arley's dressing within its rows (shipDress ${short(dcount.dress)}, superDress ${short(dcount.superDress)}) and kept to the contract (classed, allowed kinds, no coplanar overlap, no step under 3 cm, tall rods thin, two runs the same)`,
    !dressBad.length && !over.some((x) => /^(dress|superDress) /.test(x)), dressBad.concat(over.filter((x) => /^(dress|superDress) /.test(x))).slice(0, 6).join('; '));
  // her sums: each package's block (her parts in it, and its dressing) within its §6.3 share, and the whole within §6.3
  const arley = ctx.templateRows(ctx.TEMPLATES.arley).map((r) => PARTS[r.type]).filter((d) => d && !d.inner);
  const TIERS = { T2: ['midOnly', 'mid'], T1: ['mid', 'near'], T0: ['mid', 'near', 'fine'] }, sumOf = (rows, list) => list.reduce((a, q) => a + rows.reduce((b, r) => b + (r ? r[q] : 0), 0), 0);
  const shares = {}, shareBad = [];
  for (const [bk, B] of Object.entries(ALLOC)) {
    const rows = arley.filter((d) => B.caps[d.type]).map((d) => B.caps[d.type]).concat(bk === 'b' ? [CAPS_B.dress] : bk === 'c' ? [CAPS_C.superDress] : []);
    shares[bk] = {};
    for (const [tk, L] of Object.entries(TIERS)) { shares[bk][tk] = sumOf(rows, L); if (shares[bk][tk] > B[tk]) shareBad.push(`${bk} ${tk} ${shares[bk][tk]} > ${B[tk]}`); }
  }
  t(`5 each package's block within its share of the Arley's §6.3 tiers (b ${short(shares.b)}, c ${short(shares.c)}, d ${short(shares.d)})`, !shareBad.length, shareBad.join('; '));
  const allRows = arley.map((d) => CAPS[d.type]).concat([CAPS.dress, CAPS.superDress]), sums = {}, real = { T2: 0, T1: 0, T0: 0 };
  for (const [tk, L] of Object.entries(TIERS)) sums[tk] = sumOf(allRows, L);
  for (const d of arley) { const c = counts[d.type]; if (!c) continue; real.T2 += c.midOnly + c.mid; real.T1 += c.mid + c.near; real.T0 += c.mid + c.near + c.fine; }
  for (const k of ['dress', 'superDress']) { const c = dcount[k]; real.T2 += c.midOnly + c.mid; real.T1 += c.mid + c.near; real.T0 += c.mid + c.near + c.fine; }
  t(`5 the Arley's caps sum within §6.3 (T2 ${sums.T2} ≤ ${ARLEY.T2}, T1 ${sums.T1} ≤ ${ARLEY.T1}, T0 ${sums.T0} ≤ ${ARLEY.T0}; her models and dressing now ${real.T2} / ${real.T1} / ${real.T0})`,
    sums.T2 <= ARLEY.T2 && sums.T1 <= ARLEY.T1 && sums.T0 <= ARLEY.T0 && real.T1 <= sums.T1 && real.T0 <= sums.T0 && real.T2 <= sums.T2);
}

// ================================================================== 6. VesselMesh
{
  const parts = (key) => ctx.partsFromDesign(ctx.templateRows(ctx.TEMPLATES[key]));
  // an old jet and tank: their models before any ship was built (section 1 built every model already: built afresh here)
  const oldHash = (key) => { const ps = parts(key); for (const p of ps) for (const k2 of [...S.models.keys()]) if (k2 === p.type || k2.startsWith(p.type + '|')) S.models.delete(k2); const H = hasher(); for (const p of ps) H.s(hashModel(model(p.def, !!p.flip, p.skin))); return H.get(); };
  const jet0 = oldHash('fs16'), tank0 = oldHash('tk34');
  // what holds for any ship part's model, today's or a package's: every mesh a rig's (its model's pieces, a mesh each per
  // holder) or its dressing's, every one with runs, the range hooks on exactly the meshes with classed runs, each casting
  // exactly as fade's rule says (!rig.small and shipCasts: a midOnly or mid run, never a tall rod)
  const A = parts('arley'), vmA = new P3.VesselMesh(A, {});
  let meshes = 0, hooks = 0, runs = 0, hookBad = 0, castBad = 0, stray = 0, want = 0;
  for (const rig of vmA.list) { if (rig.part.def.inner) continue; let n = 0; S.walk(model(rig.part.def, !!rig.part.flip, rig.part.skin, rig.ctxKey ? S.ctxOf(rig.part) : undefined), () => n++); want += n * (rig.holders ? rig.holders.length : 1) + (rig.dressMeshes ? rig.dressMeshes.length : 0); }
  vmA.group.traverse((o) => {
    if (!o.isMesh) return;
    meshes++;
    const R0 = o.userData.runs, own = !!(R0 && R0.own), hooked = Object.prototype.hasOwnProperty.call(o, 'onBeforeRender');
    if (R0) runs++;
    if (hooked) hooks++;
    if (hooked !== own) hookBad++;
    const rig = vmA.items.get(o.userData.part);
    if (!rig) { stray++; return; }
    if (o.castShadow !== (!rig.small && S.shipCasts(o))) castBad++;
  });
  t(`6 the Arley (${meshes} meshes): every one a rig's or its dressing's, with runs; range hooks on exactly the classed ones (${hooks}); each casting as fade's rule says`, meshes === want && runs === meshes && hookBad === 0 && castBad === 0 && stray === 0, short({ meshes, want, runs, hooks, hookBad, castBad, stray }));
  const ctxs = A.filter((p) => p.def.ship).map((p) => S.ctxOf(p));
  t('6 the context worked out once per ship part object, frozen, the vessel\'s fields in each (the Arley aegis)', ctxs.every((c) => c && Object.isFrozen(c) && c.aegis === true && c.stealth === false && 'nb' in c));
  // a split: the bow half's parts are the same objects: its new VesselMesh keeps their context (the very objects)
  const bow = A.filter((p) => p.x > 30), before = bow.map((p) => S.ctxOf(p)), vmB = new P3.VesselMesh(bow, {});
  t('6 a split\'s half keeps its parts\' context (the same objects, not worked out again for the half)', bow.every((p, i) => S.ctxOf(p) === before[i]) && vmB.list.length === bow.length);
  vmB.dispose();
  // the hangar: afresh on every VesselMesh; a move that changes a part's key rebuilds that part, in its place
  const O = parts('olivar'), so = { dt: 0.016, time: 0 };
  withRows({ house: ['nb', 'bay'] }, () => {
  const vmH = new P3.VesselMesh(O, { builder: true }), dh = O.find((p) => p.type === 'deckhouseL' && p.x === 14), rig0 = vmH.items.get(dh), i0 = vmH.list.indexOf(rig0), key0 = rig0.ctxKey, others = vmH.list.filter((r) => r !== rig0);
  const sv = { parts: O };
  vmH.sync(sv, so);
  const same = vmH.items.get(dh) === rig0;
  dh.x -= 3; // (off the bridge: its fore wall free)
  vmH.sync(sv, so);
  const rig1 = vmH.items.get(dh);
  t('6 the hangar: a move that changes a part\'s context key (a wall no longer butted) builds that part again in its place; the rest kept',
    same && rig1 !== rig0 && rig1.ctxKey !== key0 && vmH.list.indexOf(rig1) === i0 && others.every((r) => vmH.list.includes(r)) && vmH.pickables.length === vmH.list.reduce((s, r) => s + r.meshes.length, 0), short({ key0, key1: rig1.ctxKey }));
  dh.x += 3;
  vmH.dispose();
  });
  // the dressing: dressRig hangs classed pieces on a rig in the vessel's frame; a layout change drops them and calls the hooks
  S.hull.dressOff(true); // [WP16b] (the mechanism alone: WP16b's hulls hang nothing here; its own block checks its dressing)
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
  // a dressing hook written as steps: dress() runs it to the end (the hangar, a1), vm.dressSteps one step at a time (a2's
  // jobs in flight), both hanging the same
  const hookSteps = function* (vm2, ps) { const sg2 = S.SG(null); for (const p of ps.filter((q) => q.def.shull)) { sg2.box(-0.5, 0.5, 3, 3.6, -0.3, 0.3, S.SC.steelDark); S.dressRig(vm2, vm2.items.get(p), sg2.pieces('near').map((pc) => { pc[0].translate(p.x, p.y, 0); return pc; })); yield; } };
  const trisHung = () => vmC.list.reduce((a, r) => a + (r.dressMeshes || []).reduce((b, m) => b + m.geometry.index.count / 3, 0), 0);
  S.dressTest(hookSteps);
  const hull0 = C.find((p) => p.def.shull);
  hull0.x += 0.5; vmC.sync({ parts: C }, so); hull0.x -= 0.5; vmC.sync({ parts: C }, so); // (a layout change and back: dress() drains it)
  const drained = trisHung();
  const st2 = vmC.dressSteps(C); let nSt = 0, mid = -1; while (!st2.next().done) { nSt++; if (nSt === 1) mid = trisHung(); }
  S.dressTest(null);
  S.hull.dressOff(false); // [WP16b]
  const hulls = C.filter((p) => p.def.shull).length;
  t('6 the dressing as steps: a hook that yields is run to the end by dress() on a layout change and one step at a time by vm.dressSteps (a step a hull here, part hung after the first), the same dressing either way',
    hulls > 1 && drained === 12 * hulls && nSt === hulls && mid === 12 && trisHung() === drained, short({ hulls, drained, nSt, mid }));
  vmC.dispose();
  const vmJ = new P3.VesselMesh(parts('fs16'), {}), jetN = vmJ.shipN;
  vmJ.dispose(); vmA.dispose();
  t('6 an old jet and tank: no context, no dressing calls, and their models identical after every ship model was built', jetN === 0 && oldHash('fs16') === jet0 && oldHash('tk34') === tank0, short({ jetN }));
}
// ================================================================== 7. the ship layer (WP16a step 2: merge and LOD)
// A kind-ship vessel in flight (VesselMesh(parts, { ship: true, name, salt })) draws her static pieces merged per material,
// in tiers by pixels a metre. Checked here without a renderer: what each tier draws (the merged layers and the rigs left)
// is triangle for triangle what her rigs alone draw (Parts3D.shipMerge false), the shadow casters too; the tiers'
// thresholds and hysteresis; the layers' runs, lids, chunks, camouflage, label tails and dressing on a test part built
// with every class (the packages' recipes' shape); a part lost; the bake; picking; the far-only stub and the load's
// prewarm; the jobs' slices; disposal; the hangar and every other vessel as before.
{
  const SLx = S.SL, P3x = P3, pr = 1.75, parts = (key) => ctx.partsFromDesign(ctx.templateRows(ctx.TEMPLATES[key]));
  const q = (k, cam, low) => ({ dt: 0, time: 0, rho: 1, quality: low ? 'low' : 'high', k, kd: k * pr, pxk: 1000 * pr, cam: cam || { x: 0, y: 0, z: 0 } });
  const frames = (vm, v, Q, n = 30) => { for (let i = 0; i < n; i++) { P3x.shipFrame(); vm.sync(v, Q); P3x.shipTick(1e3); } P3x.shipFrame(); vm.sync(v, Q); };
  // what her meshes draw, as triangles in her group's frame (rounded to the mm) with their material's colour and map, and
  // the shadow casters' triangles (a mesh's shadow range): sorted lists, hashed
  const v3a = new THREE.Vector3(), Mg = new THREE.Matrix4();
  function drawn(vm) {
    const tri = [], sh = [];
    vm.group.updateMatrixWorld(true);
    Mg.copy(vm.group.matrixWorld).invert();
    vm.group.traverse((o) => {
      if (!o.isMesh) return;
      for (let a = o; a && a !== vm.group; a = a.parent) if (!a.visible) return;
      const g = o.geometry, U = o.userData, I = g.index, n = I ? I.count : g.attributes.position.count, P = g.attributes.position, C = g.attributes.color, m = o.material;
      const R = U.range && ((U.runs && U.runs.own) || U.slRuns) ? U.range : [g.drawRange.start || 0, Math.min(n, Number.isFinite(g.drawRange.count) ? g.drawRange.count : n)];
      const SR = U.shRange && ((U.runs && U.runs.own) || U.slRuns) ? U.shRange : [0, n];
      const M = new THREE.Matrix4().multiplyMatrices(Mg, o.matrixWorld), key = m.color.getHexString() + (m.map ? '|m' : '') + (m.userData.glass ? '|g' : '');
      const put = (L, a, c) => {
        for (let j = a; j + 2 < a + c + 0.5; j += 3) {
          const t3 = [];
          for (let k2 = 0; k2 < 3; k2++) {
            const i = I ? I.getX(j + k2) : j + k2;
            v3a.fromBufferAttribute(P, i).applyMatrix4(M);
            // (colours as the layers keep them, 16 bits a channel; places to the mm, off the half-mm a designed size lands on)
            const cs = C && m.vertexColors ? [C.getX(i), C.getY(i), C.getZ(i)].map((x) => Math.round((x >= 0 && x <= 1 ? Math.round(x * 65535) / 65535 : x) * 500)).join(',') : ''; // (outside 0..1 kept as it is: a hull's topsides at 1.04)
            t3.push(Math.round(v3a.x * 1000 + 0.3141) + ',' + Math.round(v3a.y * 1000 + 0.3141) + ',' + Math.round(v3a.z * 1000 + 0.3141) + ':' + cs);
          }
          if (t3[0] === t3[1] && t3[1] === t3[2]) continue;
          t3.sort();
          L.push(key + '>' + t3.join(';'));
        }
      };
      put(tri, R[0], R[1]);
      if (o.castShadow) put(sh, SR[0], SR[1]);
    });
    tri.sort(); sh.sort();
    const H = hasher(); H.s(tri.join('\n')); const H2 = hasher(); H2.s(sh.join('\n'));
    return { n: tri.length, h: H.get(), ns: sh.length, hs: H2.get(), tri, sh };
  }
  // two drawn sets the same: hash-equal, or the same triangles but for corners a rounding apart (a merged vertex is moved
  // in Float32 by one matrix, a rig's by three's chain of them: a corner within 0.05 mm of a half-mm lands either side)
  function sameSet(A, B) {
    if (A.length !== B.length) return false;
    const a = new Map(), b = [];
    for (const x of A) a.set(x, (a.get(x) || 0) + 1);
    for (const x of B) { const n = a.get(x) || 0; if (n > 0) a.set(x, n - 1); else b.push(x); }
    const left = [];
    for (const [x, n] of a) for (let i = 0; i < n; i++) left.push(x);
    const parse = (x) => { const [k, r] = x.split('>'); return { k, c: r.split(';').map((v) => { const [p, c] = v.split(':'); return { p: p.split(',').map(Number), c }; }) }; };
    const L = left.map(parse), used = new Array(L.length).fill(false);
    for (const x of b) {
      const B2 = parse(x);
      const i = L.findIndex((T, j) => !used[j] && T.k === B2.k && T.c.every((v, q2) => v.c === B2.c[q2].c && v.p.every((u, w) => Math.abs(u - B2.c[q2].p[w]) <= 1)));
      if (i < 0) return false;
      used[i] = true;
    }
    return true;
  }
  const sameDrawn = (A, B) => (A.h === B.h || sameSet(A.tri, B.tri)) && (A.hs === B.hs || sameSet(A.sh, B.sh));
  const slim = (D) => ({ n: D.n, h: D.h, ns: D.ns, hs: D.hs });
  const meshesShown = (vm) => { let n = 0; vm.group.traverse((o) => { if (!o.isMesh) return; for (let a = o; a && a !== vm.group; a = a.parent) if (!a.visible) return; n++; }); return n; };

  // ---- 7a the tiers: a camera creeping in from 3 km to 2 m and back out switches each tier once each way, at its own
  // threshold (High: T2 0.7/0.6, T1 2/1.7 CSS px a metre, T0 20/17 device px; Low: 1.1/0.9, 3/2.5, no T0)
  const creep = (T) => {
    let t0 = 3, k = 0.3;
    const sw = [];
    for (; k < 40; k *= 1.01) { const n = S.tierOf(t0, k, k * pr, T); if (n !== t0) sw.push(['in', n, +k.toFixed(3)]); t0 = n; }
    for (; k > 0.3; k /= 1.01) { const n = S.tierOf(t0, k, k * pr, T); if (n !== t0) sw.push(['out', n, +k.toFixed(3)]); t0 = n; }
    return sw;
  };
  const hi = creep(S.TIERS.high), lo = creep(S.TIERS.low), near = (a, b) => Math.abs(a - b) / b < 0.011;
  t('7a the tiers: creeping in and out, each tier comes on once and goes once, at its threshold (High: T2 0.7/0.6, T1 2/1.7, T0 kd 20/17; Low: 1.1/0.9, 3/2.5, no T0)',
    hi.length === 6 && hi.map((x) => x[1]).join() === '2,1,0,1,2,3' && near(hi[0][2], 0.7) && near(hi[1][2], 2) && near(hi[2][2] * pr, 20) && near(hi[3][2] * pr, 17) && near(hi[4][2], 1.7) && near(hi[5][2], 0.6) &&
    lo.length === 4 && lo.map((x) => x[1]).join() === '2,1,2,3' && near(lo[0][2], 1.1) && near(lo[1][2], 3) && near(lo[2][2], 2.5) && near(lo[3][2], 0.9), short({ hi, lo }));

  // ---- 7b the stock ships: each tier draws exactly what her rigs alone draw (merge on and off), shadows too; fewer draws
  const counts7 = {}, eqBad = [];
  for (const key of SHIPS) {
    const A = parts(key), vm = new P3x.VesselMesh(A, { ship: true, name: ctx.TEMPLATES[key].name, salt: 0 }), v = { parts: A, wreck: false };
    const row = {};
    for (const [tier, k] of [['T3', 0.3], ['T2', 1], ['T1', 5], ['T0', 30]]) {
      P3x.shipMerge = true; frames(vm, v, q(k));
      const I = vm.shipInfo(), on = drawn(vm), dOn = meshesShown(vm);
      P3x.shipMerge = false; frames(vm, v, q(k), 2);
      const off = drawn(vm), dOff = meshesShown(vm);
      P3x.shipMerge = true; frames(vm, v, q(k), 2);
      row[tier] = { tier: I.tier, draws: dOn, rigs: dOff, tris: I.tris, shadow: I.shadow, bytes: I.bytes };
      if (I.tier !== tier || (tier !== 'T3' && !sameDrawn(on, off))) eqBad.push({ key, tier, got: I.tier, on: slim(on), off: slim(off) });
    }
    counts7[key] = row;
    vm.dispose();
  }
  t('7b every stock ship at T3, T2, T1, T0: what her merged layers and rigs draw is triangle for triangle (place to the mm, colour, material) what her rigs alone draw, and so are the shadow casters\' triangles',
    !eqBad.length, short(eqBad.slice(0, 2)));
  const big = ['vizby', 'olivar', 'arley'];
  t(`7b ...in fewer draws (the Arley T2 ${counts7.arley.T2.draws} of ${counts7.arley.T2.rigs}, T1 ${counts7.arley.T1.draws} of ${counts7.arley.T1.rigs}, T3 ${counts7.arley.T3.draws}): every ship at T2 and T1 no more than her rigs alone, the 70 m ships and bigger at most 55 % of them, one at T3`,
    SHIPS.every((k) => counts7[k].T3.draws === 1 && counts7[k].T2.draws <= counts7[k].T2.rigs && counts7[k].T1.draws <= counts7[k].T1.rigs) && big.every((k) => counts7[k].T2.draws <= 0.55 * counts7[k].T2.rigs && counts7[k].T1.draws <= 0.55 * counts7[k].T1.rigs), short(counts7));
  // (WP16 §6.3's rows: draws at T0, T1, T2 and shadow draws at T1, T2; node counts every mesh shown, no culling, at a
  // phone's pixel ratio, so her name's label patch is on at T1: the worst case)
  const BUD = { arley: [26, 22, 14, 10, 5], olivar: [26, 22, 14, 10, 5], vizby: [22, 18, 10, 8, 4], osca: [24, 20, 12, 8, 5], pegazus: [24, 20, 12, 8, 5], cyclon: [22, 20, 14, 8, 6], zodiak: [16, 14, 10, 6, 4], higgens: [16, 14, 10, 6, 4] };
  const over = SHIPS.filter((k) => { const c = counts7[k], b = BUD[k]; return !b || c.T0.draws > b[0] || c.T1.draws > b[1] || c.T2.draws > b[2] || c.T1.shadow > b[3] || c.T2.shadow > b[4]; });
  t(`7b ...and every stock ship within her WP16 §6.3 row (draws at T0/T1/T2, shadow draws at T1/T2): the Arley ${['T0', 'T1', 'T2'].map((tr) => counts7.arley[tr].draws).join('/')} (26/22/14), the Osca ${['T0', 'T1', 'T2'].map((tr) => counts7.osca[tr].draws).join('/')} (24/20/12)`,
    !over.length, short(over.map((k) => ({ k, T0: counts7[k].T0.draws, T1: counts7[k].T1.draws, T2: counts7[k].T2.draws, sh1: counts7[k].T1.shadow, sh2: counts7[k].T2.shadow, budget: BUD[k] }))));
  // her parts under water (screws' shafts and bosses, their dressing) in the wet layer at T1 and T0, none at T2; a screw
  // lost: its triangles collapsed there in place, what she draws still what her rigs draw
  {
    const A = parts('arley'), vm = new P3x.VesselMesh(A, { ship: true, name: ctx.TEMPLATES.arley.name, salt: 0 }), v = { parts: A, wreck: false };
    frames(vm, v, q(5));
    const W = vm.sl.wet, wetN = W ? W.meshes.length : 0, src = W ? W.src.size : 0, shown1 = W ? W.meshes.filter((it) => it.mesh.visible).length : 0;
    frames(vm, v, q(1)); const shown2 = W ? W.meshes.filter((it) => it.mesh.visible).length : -1;
    frames(vm, v, q(5));
    const screw = A.find((p) => p.def.ship && p.def.style === 'screw'), mesh0 = W && W.meshes[0] && W.meshes[0].mesh, v2 = { parts: A.filter((p) => p !== screw), wreck: false };
    frames(vm, v2, q(5), 3);
    const on = drawn(vm); P3x.shipMerge = false; frames(vm, v2, q(5), 2); const off = drawn(vm); P3x.shipMerge = true; frames(vm, v2, q(5), 2);
    const kept = !!mesh0 && vm.sl.wet === W && !!mesh0.parent && !W.meshes[0].parts.has(screw);
    t(`7b the Arley's parts under water: their static pieces one wet mesh a material (${wetN}, from ${src} meshes), drawn at T1 (${shown1}) and not at T2 (${shown2}); a screw lost collapsed in it in place, and she still draws what her rigs draw`,
      wetN >= 1 && src >= 4 && shown1 === wetN && shown2 === 0 && kept && sameDrawn(on, off), short({ wetN, src, shown1, shown2, kept, on: slim(on), off: slim(off) }));
    vm.dispose();
  }
  console.log('      WP16 §6.3 on today\'s models (node, no frustum culling; draws = meshes drawn, rigs = with the merge off, shadow = meshes casting):');
  for (const k of SHIPS) console.log(`      ${k.padEnd(8)} ` + ['T0', 'T1', 'T2', 'T3'].map((tr) => `${tr} ${counts7[k][tr].tris} tris ${counts7[k][tr].draws} draws (${counts7[k][tr].rigs}) ${counts7[k][tr].shadow} sh`).join(' | ') + ` | ${(counts7[k].T0.bytes / 1024).toFixed(0)} kB`);

  // ---- 7c the packages' shape: a test part built with every class (midOnly under its near twin, mid, near, fine, a
  // label tail), glass, a tall rod, shipCamo on a camouflage skin, three lids (nvCap0..2) and a turning node; three of
  // them 50 m apart (fine chunks); a dressing hook's pieces; a FAR row
  const SGc = S.SG, SCc = S.SC;
  S.BUILD.__a2Test = (d, flip, skin) => {
    const Sk = skin ? ctx.SKINS[skin] : null, paint = SCc.paint(Sk), g = SGc(Sk), list = [], subs = [];
    g.box(-4, 4, -2, 1, -3, 3, paint, '+y'); list.push(...g.pieces('mid'));
    g.quad([-4, 1, -3], [-4, 1, 3], [4, 1, 3], [4, 1, -3], SCc.deck);
    const top = g.take().vc;
    list.push([top.clone(), 'shipVC', 'midOnly']);
    list.push([S.cutColour(top, [[[-1, -1], [1, -1], [1, 1], [-1, 1]]], SCc.yellow, 'plan'), 'shipVC', 'near']);
    g.box(-1, 1, 1, 1.5, -1, 1, SCc.steelDark); list.push(...g.pieces('near'));
    g.rod([3, 1, 2], [3, 2, 2], 0.03, SCc.white, 6); list.push(...g.pieces('fine'));
    g.rod([-3, 1, -2], [-3, 5, -2], 0.025, SCc.white, 6); list.push(...g.pieces('fine', { tall: true }));
    g.quad([4.01, -1, -1], [4.01, -1, 1], [4.01, 0, 1], [4.01, 0, -1], SCc.white); list.push(...g.pieces('mid', null, 'glass'));
    for (let k2 = 0; k2 < 3; k2++) { g.box(-3 + 2 * k2, -2 + 2 * k2, -2, -1.9, -3.2, -3.01, SCc.white); subs.push({ role: 'nvCap' + k2, pieces: g.pieces('mid'), subs: [] }); }
    g.box(-0.5, 0.5, 1.5, 2, -0.5, 0.5, paint); subs.push({ role: 'nvYaw', pos: [0, 0, 0], pieces: g.pieces('mid'), subs: [] });
    return S.node(list, subs);
  };
  const dT = { ...PARTS.deckhouseL, type: '__a2t', name: 'a2 test', body3d: '__a2Test', ship: true, inner: false };
  PARTS.__a2t = dT;
  S.FAR.__a2t = () => ({ top: { h: 1, rgb: [0.01, 0.01, 0.01] } });
  const mkT = (x, skin) => { const p = ctx.makePart('__a2t', x, 0, { rot: 0, flip: false, skin: skin || null }); p.ammo = 3; return p; };
  const dressHook = (vm2, ps) => {
    const sg = SGc(null);
    for (const p of ps.filter((p2) => p2.type === '__a2t')) {
      sg.box(p.x - 4, p.x + 4, 1, 1.2, 3.2, 3.4, SCc.steelDark); S.dressRig(vm2, vm2.items.get(p), sg.pieces('near'));
      sg.rod([p.x, 1, 3.3], [p.x, 2, 3.3], 0.03, SCc.white, 6); S.dressRig(vm2, vm2.items.get(p), sg.pieces('fine'));
    }
  };
  S.dressTest(dressHook);
  for (const skin of ['navyGrey', 'navySplinter']) {
    const T3 = [mkT(0, skin), mkT(50, skin), mkT(100, skin)], vm = new P3x.VesselMesh(T3, { ship: true, name: 'Test Ship', salt: 0 }), v = { parts: T3, wreck: false };
    const camNear = { x: 50, y: 0, z: 10 };
    frames(vm, v, q(30, camNear));
    const Sx = vm.sl, body = Sx.body, B0 = body && body.meshes.find((it) => it.mesh.material.vertexColors && !it.mesh.material.map), R0 = B0 && B0.mesh.userData.slRuns;
    // (every body mesh's runs added up: on a camouflage skin the painted walls are the shipCamo mesh's mid)
    const R = body && body.meshes.reduce((a, it) => { const r = it.mesh.userData.slRuns; a.midOnly[1] += r.midOnly[1]; a.mid[1] += r.mid[1]; a.near[1] += r.near[1]; a.order = a.order && r.midOnly[0] <= r.mid[0] && r.mid[0] + r.mid[1] <= r.near[0]; return a; }, { midOnly: [0, 0], mid: [0, 0], near: [0, 0], order: true });
    const camoL = body && body.meshes.find((it) => it.mesh.material.map);
    const capsOk = Sx.caps && Sx.caps.meshes.length === 1 && Sx.caps.meshes[0].mesh.userData.ls.length === 3 && Sx.caps.meshes[0].mesh.userData.ls.every((x) => x.lidN === 3);
    // lids as the missiles go (3, 2, 1, 0): drawn as far as the first p.ammo lids; then each launcher by its own (3, 0, 1)
    const lids = [];
    for (const n of [3, 2, 1, 0]) { for (const p of T3) p.ammo = n; frames(vm, v, q(30, camNear), 1); lids.push(Sx.caps.meshes.map((it) => (it.mesh.visible ? it.mesh.geometry.drawRange.count : 0))); }
    T3[0].ammo = 3; T3[1].ammo = 0; T3[2].ammo = 1; frames(vm, v, q(30, camNear), 1);
    const mixed = Sx.caps.meshes[0].mesh.geometry.drawRange.count, mixedOk = mixed === lids[0][0] / 3 + lids[2][0] / 3;
    for (const p of T3) p.ammo = 3;
    // fine chunks: one a part, each on by its own nearness (the camera at the first part: the far ones off at kd < 20)
    frames(vm, v, q(30, { x: -40, y: 0, z: 6 }));
    const chunks = Sx.fine ? Sx.fine.meshes.map((it) => it.on) : null;
    // camouflage: the pattern unshifted on the layer, each part's shift (camoMap's, by p.y: 0 here) in its uvs
    const camoOk = skin !== 'navySplinter' || (!!camoL && camoL.mesh.material.map.offset.y === 0 && camoL.mesh.geometry.attributes.uv.count > 0);
    t(`7c the test part on ${skin}: its classes merged in order (midOnly, mid, near), its three launchers' lids one mesh, each launcher's drawn as far as its p.ammo goes (3, 2, 1, 0 missiles; 3, 0, 1), its fine runs in chunks each on by its own nearness${skin === 'navySplinter' ? ', its camouflage on the pattern unshifted' : ''}`,
      !!R && R.midOnly[1] >= 18 && R.mid[1] >= 90 && R.near[1] > 0 && R.order && capsOk && JSON.stringify(lids.map((L) => L.map((c) => (c > 0 ? 1 : 0)).join(''))) === '["1","1","1","0"]' && lids[0][0] > lids[1][0] && lids[1][0] > lids[2][0] && mixedOk && Array.isArray(chunks) && chunks.length >= 3 && chunks.filter(Boolean).length >= 1 && chunks.filter(Boolean).length < chunks.length && camoOk,
      short({ R, lids, mixed, chunks, camoOk, caps: Sx.caps && Sx.caps.meshes.length }));
    // equivalence on the test parts too, every tier
    const eq = [];
    for (const [k, cam] of [[1, camNear], [5, camNear], [30, camNear], [30, { x: -40, y: 0, z: 6 }]]) { P3x.shipMerge = true; frames(vm, v, q(k, cam)); const a = drawn(vm); P3x.shipMerge = false; frames(vm, v, q(k, cam), 2); const b = drawn(vm); P3x.shipMerge = true; if (!sameDrawn(a, b)) eq.push({ k, a: slim(a), b: slim(b) }); }
    frames(vm, v, q(30, camNear));
    t(`7c ...and what it draws at T2, T1 and T0 (every chunk near, and the far one off) is what its rigs (and their dressing, landed as a job) alone draw, the shadow casters too (${skin})`, !eq.length && Sx.dress === 2, short({ eq, dress: Sx.dress }));
    // the shadow range: midOnly and mid only; glass with no mid run, lids, chunks, labels and the far mesh never
    const casts = vm.group.children.filter((o) => o.isMesh && o.castShadow).map((o) => o.userData.layer || 'rig');
    t(`7c ...the body casts its [midOnly | mid] alone; lids, chunks, labels and the far mesh never (${skin})`, !!B0 && B0.mesh.castShadow && B0.mesh.userData.shRange[1] > 0 && B0.mesh.userData.shRange[0] + B0.mesh.userData.shRange[1] <= R0.near[0] && !casts.some((c) => ['caps', 'fine', 'far', 'label'].includes(c)), short(casts));
    // the far mesh: the FAR row's dark top on each part's box
    frames(vm, v, q(0.2));
    const far = Sx.far.meshes[0].mesh, C = far.geometry.attributes.color;
    let dark = 0;
    for (let i = 0; i < C.count; i++) if (C.getX(i) < 0.02) dark++;
    t(`7c ...at T3 one far mesh alone, the FAR row's top band in its colour (${skin})`, meshesShown(vm) === 1 && far.visible && dark > 0, short({ shown: meshesShown(vm), dark }));
    // a part lost: its triangles collapsed in every layer, nothing else changed
    frames(vm, v, q(30, camNear));
    const before = new Map(), rs = new Map(), lost = T3[1];
    for (const L of [Sx.body, Sx.glass, Sx.fine]) for (const it of L.meshes) { before.set(it.mesh, Array.from(it.mesh.geometry.index.array)); rs.set(it.mesh, (it.parts.get(lost) || []).map((r) => r.slice())); }
    const v2 = { parts: [T3[0], T3[2]], wreck: false };
    frames(vm, v2, q(30, camNear), 3);
    let changedOut = 0, notCollapsed = 0, rebuilt = 0, inLost = 0;
    for (const [m, A0] of before) {
      if (!m.parent) { rebuilt++; continue; }
      const A1 = m.geometry.index.array, R2 = rs.get(m), inR = (j) => R2.some(([s2, c]) => j >= s2 && j < s2 + c);
      for (let j = 0; j < A0.length; j++) if (inR(j)) { inLost++; if (j % 3 === 2 && !(A1[j] === A1[j - 1] && A1[j] === A1[j - 2])) notCollapsed++; } else if (A1[j] !== A0[j]) changedOut++;
    }
    const capsDrawn = Sx.caps.meshes.reduce((a, it) => a + (it.mesh.visible ? it.mesh.geometry.drawRange.count : 0), 0); // (the lost launcher's lids no longer drawn, the others' all)
    const capsLeft = Sx.caps.meshes.filter((it) => !it.gone).flatMap((it) => it.mesh.userData.ls).filter((x) => !x.gone).length;
    t(`7c a part lost: its triangles collapsed in place in every layer (each a single corner), every other index untouched, its lids gone, nothing rebuilt (${skin})`, before.size > 0 && inLost > 0 && !rebuilt && !changedOut && !notCollapsed && capsLeft === 2 && capsDrawn === (lids[0][0] * 2) / 3 && vm.list.length === 2, short({ rebuilt, changedOut, notCollapsed, inLost, capsLeft, capsDrawn }));
    vm.dispose();
  }
  S.dressTest(null);

  // ---- 7d picking: a ray at a merged part picks it (its hidden rig meshes still there to tap)
  {
    const A = parts('arley'), vm = new P3x.VesselMesh(A, { ship: true, name: 'Arley Berk', salt: 0 }), v = { parts: A, wreck: false };
    frames(vm, v, q(5));
    vm.group.updateMatrixWorld(true);
    const ray = new THREE.Raycaster(), rays = [];
    // (rays at every part's middle from 60 m off, from eight sides and above: what each picks with the merge on and off)
    for (const p of A) { if (p.def.inner) continue; const Rr = ctx.partRect(p), c = new THREE.Vector3((Rr.l + Rr.r) / 2, (Rr.b + Rr.t) / 2, ctx.partZ(p)); for (let i = 0; i < 9; i++) { const a = (i * Math.PI) / 4, d = i === 8 ? new THREE.Vector3(0, -1, 0) : new THREE.Vector3(Math.cos(a), -0.3, Math.sin(a)).normalize(); rays.push([p, c.clone().addScaledVector(d, -60), d]); } }
    const pickAll = () => rays.map(([, o, d]) => { ray.set(o, d); const g = vm.pick(ray); return g ? g.id : null; });
    const on = pickAll(), mergedHit = on.filter((id) => id != null && A.find((p) => p.id === id) && vm.items.get(A.find((p) => p.id === id)).meshes.some((m) => m.userData.merged && !m.visible)).length;
    P3x.shipMerge = false; frames(vm, v, q(5), 2); vm.group.updateMatrixWorld(true);
    const off = pickAll();
    P3x.shipMerge = true; frames(vm, v, q(5), 2);
    const same = on.filter((x, i) => x === off[i]).length;
    t(`7d picking: ${rays.length} rays at every part from nine sides pick what they pick with her rigs alone (${same} the same; ${mergedHit} on parts whose meshes are merged away)`, same === rays.length && mergedHit > rays.length / 4, short({ same, n: rays.length, mergedHit }));

    // ---- 7e the bake: a wreck folds her rigs alone (whatever her tier hid), her layers kept and charred with her
    frames(vm, v, q(30)); // ([WP16c] at T0 first: her superstructure's fine runs in a layer, so the bake keeps her layers)
    v.wreck = true; frames(vm, v, q(0.2), 3); // (at T3: every rig hidden for its tier)
    const want3 = [];
    for (const r of vm.list) S.bakeList(r, want3);
    const ok3 = vm.bake(), bk = vm.baked, layersKept = !!vm.sl.body && vm.sl.body.meshes.every((it) => !!it.mesh.parent), charred = [...vm.sl.mats.values()].every((m) => m.userData.charred);
    const guns = want3.some((it) => it.part.type === 'nGun127') && want3.some((it) => it.part.type === 'nRadarAir');
    frames(vm, v, q(0.2), 2); const hidT3 = !!bk && !bk.visible;
    frames(vm, v, q(5), 2); const shownT1 = !!bk && bk.visible;
    t(`7e a wreck baked at T3: one mesh of her rigs alone (${want3.length} meshes, the guns and radars in it though her tier hid them), her layers kept and charred; the baked mesh hidden at T3, shown at T1`,
      ok3 && !!bk && want3.length > 0 && want3.length < 30 && guns && layersKept && charred && hidT3 && shownT1, short({ ok3, n: want3.length, guns, layersKept, charred, hidT3, shownT1 }));
    vm.dispose();
  }

  // ---- 7f the far-only stub: a ship whose models aren't built draws her far mesh alone, builds nothing at first sight,
  // and has her rigs (and then her layers) once its job has run; the load's prewarm builds them ahead
  {
    const A = parts('olivar'), types = new Set(A.map((p) => p.type));
    const clear = () => { for (const k2 of [...S.models.keys()]) if (types.has(k2.split('|')[0])) S.models.delete(k2); };
    clear();
    let builds = 0;
    const B0 = {};
    for (const r of Object.keys(S.BUILD)) { B0[r] = S.BUILD[r]; S.BUILD[r] = function (...a) { builds++; return B0[r].apply(this, a); }; }
    const vm = new P3x.VesselMesh(A, { ship: true, name: 'Olivar Perri', salt: 0 }), v = { parts: A, wreck: false };
    const atFirst = builds, stub = !!vm.farOnly, rig0 = vm.list.length, m0 = SLx.stats.merges;
    P3x.shipFrame(); vm.sync(v, q(5));
    const firstSight = builds, merged0 = SLx.stats.merges - m0, shown0 = meshesShown(vm);
    // (her far mesh's job, queued at first sight and run first: here on its own, a step at a time, then shown at her next frame)
    const Jf = SLx.q.find((J) => J.vm === vm && J.kind === 'far'), first = !!Jf && [...SLx.q].sort((a, b) => (b.kind === 'far') - (a.kind === 'far'))[0] === Jf;
    let fk = 0;
    while (Jf && !Jf.done && fk < 500) { fk++; if (Jf.it.next().done) { Jf.done = true; SLx.q.splice(SLx.q.indexOf(Jf), 1); vm.sl.jobs.far = null; } }
    P3x.shipFrame(); vm.sync(v, q(5));
    const farShown = meshesShown(vm), farIs = vm.group.children.filter((o) => o.isMesh && o.visible).map((o) => o.userData.layer).join();
    let n = 0, worst = 0;
    while (vm.farOnly && n++ < 2000) { P3x.shipFrame(); vm.sync(v, q(5)); const t0 = process.hrtime.bigint(); P3x.shipTick(3); worst = Math.max(worst, Number(process.hrtime.bigint() - t0) / 1e6); }
    frames(vm, v, q(5), 10);
    const after = vm.shipInfo();
    for (const r of Object.keys(B0)) S.BUILD[r] = B0[r];
    t(`7f the far-only stub: a ship whose models aren't built builds none at first sight (the constructor: ${atFirst}, her first frame: ${firstSight - atFirst}) and merges nothing then (${merged0}); her far mesh (a job of ${fk} steps, first in the queue) alone at her next frame; her job builds them a part a step (${n} frames, the longest ${worst.toFixed(1)} ms), then her rigs and layers`,
      stub && rig0 === 0 && atFirst === 0 && firstSight === 0 && merged0 === 0 && shown0 === 0 && first && fk > 0 && farShown === 1 && farIs === 'far' && !vm.farOnly && builds > 0 && vm.list.length > 20 && after.layers.body > 0 && after.tier === 'T1', short({ stub, rig0, atFirst, firstSight, merged0, shown0, first, fk, farShown, farIs, builds, n, after }));
    vm.dispose();
    clear();
    const ms = P3x.shipWarm(parts('olivar'), 0, 'Olivar Perri'), vm2 = new P3x.VesselMesh(parts('olivar'), { ship: true, name: 'Olivar Perri', salt: 0 });
    t(`7f the load's prewarm (shipWarm: ${ms.toFixed(1)} ms) builds a design's models: the same design seen next is no stub`, !vm2.farOnly && vm2.list.length > 20);
    vm2.dispose();
  }

  // ---- 7g the jobs: every step of an Arley's layers short (the 3 ms slice), the layers revealed one a frame; the near
  // runs, labels and fine chunks let go after SL.freeS s at T2 or lower; memory freed on disposal
  {
    const A = parts('arley'), vm = new P3x.VesselMesh(A, { ship: true, name: 'Arley Berk', salt: 0 }), v = { parts: A, wreck: false };
    let worst = 0, reveals = 0, perFrame = 0;
    const st = [];
    for (let i = 0; i < 60; i++) {
      P3x.shipFrame(); const r0 = SLx.stats.reveals; vm.sync(v, q(30)); perFrame = Math.max(perFrame, SLx.stats.reveals - r0); reveals += SLx.stats.reveals - r0;
      while (SLx.q.length) { const J = SLx.q[0], t0 = process.hrtime.bigint(), r = J.it.next(), ms2 = Number(process.hrtime.bigint() - t0) / 1e6; worst = Math.max(worst, ms2); st.push(ms2); if (r.done) { SLx.q.shift(); if (J.vm.sl.jobs[J.kind] === J) J.vm.sl.jobs[J.kind] = null; } }
    }
    st.sort((a, b) => a - b);
    const med = st[st.length >> 1], p90 = st[Math.floor(st.length * 0.9)], I = vm.shipInfo();
    // (in Node the sandbox's Math is a plain object and the machine is shared, so the worst step is reported; the browser
    // test holds the frame's time)
    t(`7g the Arley's layers built in ${st.length} steps (median ${med.toFixed(2)} ms, 90 % under ${p90.toFixed(2)} ms, the longest ${worst.toFixed(2)} ms), revealed one a frame at most (${reveals} reveals)`, med <= 1 && st.length >= 10 && perFrame <= 1 && reveals >= 4 && I.layers.body > 0, short({ med, p90, worst, n: st.length, reveals, perFrame, I }));
    const f0 = SLx.freeS; SLx.freeS = 0;
    frames(vm, v, q(1), 2); frames(vm, v, q(1), 10);
    const freed = vm.shipInfo();
    SLx.freeS = f0;
    t('7g ...after SL.freeS s at T2 her fine chunks and labels let go and her body built again without its near runs', !freed.layers.fine && freed.layers.near === false, short(freed));
    let disposed = 0, layerGeos = 0;
    vm.group.traverse((o) => { if (o.isMesh && o.userData.layer) { layerGeos++; o.geometry.addEventListener('dispose', () => disposed++); } });
    vm.dispose();
    t(`7g disposal frees every layer's geometry (${layerGeos}) and drops her jobs`, layerGeos > 3 && disposed === layerGeos && !SLx.q.some((J) => J.vm === vm) && !SLx.all.has(vm), short({ layerGeos, disposed }));
  }

  // ---- 7h label patches (WP16b's labelPatch, here SL.labelFn): a hull with a label tail gets her number's patch, shown
  // by its stroke (≥ 1 device px, off 15 % below, never at T2) while its tail is left out of the drawn range; shared in an
  // LRU of 16, never in a model's key
  {
    SLx.labelFn = (d, where, text) => { const g = new THREE.PlaneGeometry(2, 0.6).translate(d.w / 2 - 2, 0, 1.01); g.deleteAttribute('uv'); const n = g.attributes.position.count; g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(0.9), 3)); g.userData.stroke = 0.3; g.userData.text = text; return g; };
    S.BUILD.__a2Hull = (d, flip, skin) => { const Sk = skin ? ctx.SKINS[skin] : null, g = SGc(Sk), list = []; g.box(-d.w / 2, d.w / 2, -1, 1, -1, 1, SCc.paint(Sk)); list.push(...g.pieces('mid')); g.box(-d.w / 2, d.w / 2, -1, 1, -1, 1, SCc.paint(Sk)); const nl = g.take().vc; nl.userData.tail = 12; list.push([nl, 'shipVC', 'near']); return S.node(list); };
    PARTS.__a2h = { ...PARTS.hbBowM, type: '__a2h', body3d: '__a2Hull', ship: true };
    const mkH = (salt, name) => { const p = ctx.makePart('__a2h', 0, 0, { rot: 0, flip: false }); return { ps: [p], vm: new P3x.VesselMesh([p], { ship: true, name, salt }) }; };
    const H0 = mkH(7, 'Label Test'), ctxNo = S.ctxOf(H0.ps[0]).no, ctxNoWant = ctx.shipNumber(H0.ps, 7); // [WP16b] (its own number: an M hull's two digits)
    H0.vm.dispose();
    const shipNumber1 = ctx.shipNumber; // [WP16b]
    ctx.shipNumber = (parts2, salt) => 100 + salt; // (WP16b's, stood in for: a number from the salt)
    const { ps: ps2, vm: vm2 } = mkH(7, 'Label Test'), v2 = { parts: ps2, wreck: false };
    frames(vm2, v2, q(20));
    const L = vm2.sl.labels, on = !!L && L.meshes.some((it) => it.mesh.visible), body = vm2.sl.body.meshes[0], rangeEnd = body.mesh.userData.range[0] + body.mesh.userData.range[1], tailAt = body.tails[0] && body.tails[0].at[0];
    frames(vm2, v2, q(2.5)); // (kd 4.4: its 0.3 m stroke 1.3 device px: on)
    const on2 = L.meshes.some((it) => it.mesh.visible);
    frames(vm2, v2, q(1.8)); // (kd 3.15: 0.95 px, within the 15 %: kept)
    const kept = L.meshes.some((it) => it.mesh.visible);
    frames(vm2, v2, q(1.75 * 0.6)); // (T2: the near loft not drawn: off)
    const offT2 = !L.meshes.some((it) => it.mesh.visible);
    frames(vm2, v2, q(20));
    const back = L.meshes.some((it) => it.mesh.visible) && body.mesh.userData.range[0] + body.mesh.userData.range[1] === tailAt;
    const keys0 = [...S.models.keys()].filter((k2) => k2.startsWith('__a2h')).length, many = [];
    for (let i = 0; i < 20; i++) { const o = mkH(200 + i, 'Ship ' + i); frames(o.vm, { parts: o.ps, wreck: false }, q(20), 3); many.push(o.vm); }
    for (const o of many) o.dispose();
    const lru = SLx.lru.size, keys1 = [...S.models.keys()].filter((k2) => k2.startsWith('__a2h')).length;
    t(`7h a label patch: her number (WP16b's shipNumber's ${ctxNo}; 107 from a stand-in) shown while its stroke is ≥ 1 device px (off 15 % below, never at T2), its tail left out of the body's range while it shows; never in a model's key, at most 16 kept (${lru})`,
      ctxNo === ctxNoWant && ctxNo >= 10 && ctxNo <= 89 && on && rangeEnd === tailAt && on2 && kept && offT2 && back && keys0 === keys1 && lru <= 16 && L.meshes[0].lru.includes('|107|'), short({ ctxNo, on, rangeEnd, tailAt, on2, kept, offT2, back, keys0, keys1, lru, key: L && L.meshes[0] && L.meshes[0].lru }));
    ctx.shipNumber = shipNumber1; SLx.labelFn = null; // [WP16b] (put back, not deleted)
    vm2.dispose();
    delete PARTS.__a2h; delete S.BUILD.__a2Hull;
  }
  // ---- 7j the a2 review's cases (fix1): recipes shaped as b, c and d will write them, losses mid-job, the bake, labels
  {
    const mkP = (type, x, o = {}) => { const p = ctx.makePart(type, x, 0, { rot: 0, flip: false, skin: o.skin || null }); if (o.ammo != null) p.ammo = o.ammo; return p; };
    const pairAt = (vm, v, Q) => { P3x.shipMerge = true; frames(vm, v, Q); const a = drawn(vm); P3x.shipMerge = false; frames(vm, v, Q, 3); const b = drawn(vm); P3x.shipMerge = true; frames(vm, v, Q, 3); return { same: sameDrawn(a, b), merged: a.n, rigs: b.n }; };
    // the own ship's number: the load's prewarm (salt 0) never fixes her live parts' context (her VesselMesh's salt holds)
    {
      const shipNumber3 = ctx.shipNumber; // [WP16b]
      ctx.shipNumber = (ps, salt) => 100 + (salt % 900);
      const me = parts('arley'), NETME = 4242;
      P3x.shipWarm(me, 0, 'Arley Berk');
      const vm = new P3x.VesselMesh(me, { ship: true, name: 'ARLEY BERK', salt: NETME }), peer = new P3x.VesselMesh(parts('arley'), { ship: true, name: 'ARLEY BERK', salt: NETME });
      const mine = S.ctxOf(me.find((p) => p.def.shull)), theirs = S.ctxOf(peer.list.find((r) => r.part.def.shull).part);
      t('7j her own ship in a room: the load\'s prewarm (salt 0) leaves her parts\' context to her VesselMesh (salt her room id), so her number is the one her peers see', !!mine && !!theirs && mine.no === 100 + (NETME % 900) && theirs.no === mine.no, short({ mine: mine && mine.no, theirs: theirs && theirs.no }));
      vm.dispose(); peer.dispose(); ctx.shipNumber = shipNumber3; // [WP16b] (put back, not deleted)
    }
    // under water at T2: a hydrofoil hides nothing (foilborne her struts stand clear); a destroyer still hides her turbines
    {
      const hid = (key) => { const A = parts(key), vm = new P3x.VesselMesh(A, { ship: true, name: 'X', salt: 0 }); frames(vm, { parts: A, wreck: false }, q(1)); const h = vm.list.filter((r) => r.root.userData.tierHidden).map((r) => r.part.type); vm.dispose(); return h; };
      const peg = hid('pegazus'), arl = hid('arley');
      t('7j at T2 the Pegazus (a hydrofoil) hides none of her parts as under water; the Arley still hides her turbines and screws', !peg.length && arl.includes('turbine') && arl.includes('screwL'), short({ peg, arl }));
    }
    // a part lost while her dressing (a stepped hook) runs: the job restarts from her parts as they are, nothing broken or orphaned
    S.BUILD.__a2Seg = (d) => { const g = SGc(null); g.box(-15, 15, -1, 1, -2, 2, SCc.paint(null)); return S.node(g.pieces('mid')); };
    PARTS.__a2s = { ...PARTS.deckhouseL, type: '__a2s', name: 'a2 seg', body3d: '__a2Seg', ship: true, inner: false, w: 30, h: 2 };
    for (const variant of ['late', 'early']) {
      S.dressTest(function* (vm2, ps) {
        for (const p of ps) {
          const rigE = vm2.items.get(p), sg = SGc(null);
          for (let x = p.x - 14; x <= p.x + 14; x += 1.5) sg.rod([x, 1, 1.9], [x, 2, 1.9], 0.03, SCc.white, 6);
          const pcs = sg.pieces('fine');
          yield;
          S.dressRig(vm2, variant === 'late' ? vm2.items.get(p) : rigE, pcs);
        }
      });
      const ps = [mkP('__a2s', -30), mkP('__a2s', 0), mkP('__a2s', 30)], vm = new P3x.VesselMesh(ps, { ship: true, name: 'T', salt: 0 }), v = { parts: ps, wreck: false };
      frames(vm, v, q(1));
      P3x.shipFrame(); vm.sync(v, q(5));
      const J = SLx.q.find((j) => j.vm === vm && j.kind === 'dress');
      let n = 0;
      while (J && SLx.q[0] !== J && n++ < 200) { const j = SLx.q[0], r = j.it.next(); if (r.done) { SLx.q.shift(); j.done = true; if (j.vm.sl.jobs[j.kind] === j) j.vm.sl.jobs[j.kind] = null; } }
      if (J) J.it.next();
      const errs = [], oe = console.error; console.error = (...a) => errs.push(String(a[0]));
      const v2 = { parts: ps.slice(1), wreck: false };
      try { frames(vm, v2, q(5), 20); } finally { console.error = oe; }
      const orphan = vm.group.children.filter((o) => o.userData && o.userData.dress && !vm.list.some((r) => r.dress === o)).length, dressed = vm.list.filter((r) => r.dress).length;
      t(`7j a part lost while her stepped dressing hook runs (${variant} rig lookup): the job starts again from her parts as they are: no error, her merge kept, no orphan dressing, both parts left dressed`, !!J && !errs.length && !vm.sl.broken && vm.sl.dress === 2 && !orphan && dressed === 2, short({ J: !!J, errs, broken: vm.sl.broken, dress: vm.sl.dress, orphan, dressed }));
      vm.dispose();
    }
    S.dressTest(null);
    // a part lost while she is still a far-only stub: collapsed out of her far mesh, no rig made for it
    {
      const A = parts('olivar'), types = new Set(A.map((p) => p.type));
      for (const k2 of [...S.models.keys()]) if (types.has(k2.split('|')[0])) S.models.delete(k2);
      const vm = new P3x.VesselMesh(A, { ship: true, name: 'X', salt: 0 });
      let v = { parts: A, wreck: false };
      P3x.shipFrame(); vm.sync(v, q(0.2));
      const Jf = SLx.q.find((J) => J.vm === vm && J.kind === 'far');
      while (Jf && !Jf.done) if (Jf.it.next().done) { Jf.done = true; SLx.q.splice(SLx.q.indexOf(Jf), 1); vm.sl.jobs.far = null; }
      const Js = SLx.q.find((J) => J.vm === vm && J.kind === 'stub'); if (Js) Js.it.next();
      P3x.shipFrame(); vm.sync(v, q(0.2));
      const stub = !!vm.farOnly && !!vm.sl.far, lost = A.find((p) => p.type === 'hangar');
      v = { parts: A.filter((p) => p !== lost), wreck: false };
      let n = 0; while (vm.farOnly && n++ < 5000) { P3x.shipFrame(); vm.sync(v, q(0.2)); P3x.shipTick(1e3); }
      frames(vm, v, q(0.2), 5);
      const far = vm.sl.far.meshes[0], I = far.mesh.geometry.index.array;
      let live = 0; for (const [s0, c] of far.parts.get(lost) || []) for (let j = s0; j < s0 + c; j += 3) if (!(I[j] === I[j + 1] && I[j] === I[j + 2])) live++;
      t('7j a part lost while she is a far-only stub: none of its triangles left in her far mesh, no rig made for it', stub && !!lost && !live && !vm.items.has(lost), short({ stub, live, rig: vm.items.has(lost) }));
      vm.dispose();
    }
    // a launcher's lids with every class (d's shape): what they draw at T2, T1, T0 is what their rigs draw, missiles fired too
    S.BUILD.__a2Launch = (d, flip, skin) => {
      const Sk = skin ? ctx.SKINS[skin] : null, paint = SCc.paint(Sk), g = SGc(Sk), list = [], subs = [];
      g.box(-3, 3, -1, 0.9, -1, 1, paint); list.push(...g.pieces('mid'));
      for (let k2 = 0; k2 < 3; k2++) {
        const x0 = -3 + 2 * k2, pcs = [];
        g.box(x0 + 0.1, x0 + 1.9, 0.9, 0.95, -0.9, 0.9, paint, '+y'); pcs.push(...g.pieces('mid'));
        g.quad([x0 + 0.1, 0.95, 0.9], [x0 + 1.9, 0.95, 0.9], [x0 + 1.9, 0.95, -0.9], [x0 + 0.1, 0.95, -0.9], paint);
        const top = g.take().vc;
        pcs.push([top.clone(), 'shipVC', 'midOnly']);
        pcs.push([S.cutColour(top, [[[x0 + 0.5, -0.4], [x0 + 1.5, -0.4], [x0 + 1.5, 0.4], [x0 + 0.5, 0.4]]], SCc.yellow, 'plan'), 'shipVC', 'near']);
        g.box(x0 + 0.2, x0 + 0.5, 0.95, 1.05, -0.2, 0.2, SCc.steelDark); pcs.push(...g.pieces('near'));
        g.rod([x0 + 1.6, 0.95, 0.6], [x0 + 1.6, 1.0, 0.6], 0.04, SCc.white, 6); pcs.push(...g.pieces('fine'));
        subs.push({ role: 'nvCap' + k2, pieces: pcs, subs: [] });
      }
      return S.node(list, subs);
    };
    PARTS.__a2L = { ...PARTS.deckhouseL, type: '__a2L', name: 'a2 launcher', body3d: '__a2Launch', ship: true, inner: false, w: 6, h: 2 };
    {
      const ps = [mkP('__a2L', 0, { ammo: 3 })], vm = new P3x.VesselMesh(ps, { ship: true, name: 'T', salt: 0 }), v = { parts: ps, wreck: false }, res = [];
      for (const ammo of [3, 1]) { ps[0].ammo = ammo; for (const k of [1, 5, 30]) res.push({ ammo, k, ...pairAt(vm, v, q(k, { x: 0, y: 0, z: 3 })) }); }
      t(`7j a launcher's lids with midOnly, mid, near and fine pieces: merged they draw what their rigs draw at T2, T1 and T0, three missiles and one (${res.map((r) => r.merged).join(', ')} triangles)`, !!vm.sl.caps && res.every((r) => r.same), short(res));
      vm.dispose();
    }
    // glass in the near and fine classes: built with the body's near runs (never at a first T2), its fine in the chunks
    S.BUILD.__a2Glass = (d, flip, skin) => {
      const Sk = skin ? ctx.SKINS[skin] : null, g = SGc(Sk), list = [];
      g.box(-2, 2, -1, 1, -1, 1, SCc.paint(Sk)); list.push(...g.pieces('mid'));
      g.quad([2.01, -0.5, -0.5], [2.01, -0.5, 0.5], [2.01, 0.5, 0.5], [2.01, 0.5, -0.5], SCc.white); list.push(...g.pieces('near', null, 'glass'));
      g.quad([-2.01, -0.5, 0.5], [-2.01, -0.5, -0.5], [-2.01, 0.5, -0.5], [-2.01, 0.5, 0.5], SCc.white); list.push(...g.pieces('fine', null, 'glass'));
      return S.node(list);
    };
    PARTS.__a2G = { ...PARTS.deckhouseL, type: '__a2G', name: 'a2 glass', body3d: '__a2Glass', ship: true, inner: false, w: 4, h: 2 };
    {
      const ps = [mkP('__a2G', 0)], vm = new P3x.VesselMesh(ps, { ship: true, name: 'T', salt: 0 }), v = { parts: ps, wreck: false };
      frames(vm, v, q(1)); const g2 = vm.shipInfo().layers.glass || 0;
      const res = [1, 5, 30].map((k) => ({ k, ...pairAt(vm, v, q(k)) }));
      const f0 = SLx.freeS; SLx.freeS = 0; frames(vm, v, q(1), 2); frames(vm, v, q(1), 10); SLx.freeS = f0;
      const freed = vm.shipInfo().layers.glass || 0;
      t(`7j near and fine glass: none built at a first T2 (${g2}), merged it draws what its rigs draw at T2, T1, T0 (fine glass at T0 only), let go after SL.freeS s at T2 (${freed})`, !g2 && !freed && res.every((r) => r.same), short({ g2, freed, res }));
      vm.dispose();
    }
    // fine chunks: rails along one 100 m part, and a dressing hook's run across three 30 m parts, cut into ≤ 40 m chunks
    S.BUILD.__a2Long = (d, flip, skin) => { const Sk = skin ? ctx.SKINS[skin] : null, g = SGc(Sk), list = []; g.box(-50, 50, -1, 1, -2, 2, SCc.paint(Sk)); list.push(...g.pieces('mid')); for (let x = -49.5; x <= 49.5; x += 1.5) g.rod([x, 1, 1.9], [x, 2, 1.9], 0.03, SCc.white, 6); list.push(...g.pieces('fine')); return S.node(list); };
    PARTS.__a2Lg = { ...PARTS.deckhouseL, type: '__a2Lg', name: 'a2 long', body3d: '__a2Long', ship: true, inner: false, w: 100, h: 2 };
    {
      const lens = [];
      { const ps = [mkP('__a2Lg', 0)], vm = new P3x.VesselMesh(ps, { ship: true, name: 'T', salt: 0 }); frames(vm, { parts: ps, wreck: false }, q(30, { x: -80, y: 2, z: 4 })); lens.push((vm.sl.fine ? vm.sl.fine.meshes : []).map((it) => ({ len: it.box.max.x - it.box.min.x, on: it.on }))); vm.dispose(); }
      S.dressTest((vm2, ps2) => { const sg = SGc(null); for (let x = -44; x <= 44; x += 1.5) sg.rod([x, 1, 1.9], [x, 2, 1.9], 0.03, SCc.white, 6); S.dressRig(vm2, vm2.items.get(ps2[0]), sg.pieces('fine')); });
      { const ps = [mkP('__a2s', -30), mkP('__a2s', 0), mkP('__a2s', 30)], vm = new P3x.VesselMesh(ps, { ship: true, name: 'T', salt: 0 }); frames(vm, { parts: ps, wreck: false }, q(30, { x: -80, y: 2, z: 4 })); lens.push((vm.sl.fine ? vm.sl.fine.meshes : []).map((it) => ({ len: it.box.max.x - it.box.min.x, on: it.on }))); vm.dispose(); }
      S.dressTest(null);
      t(`7j fine chunks cut per triangle: rails along one 100 m part and a dressing hook's run across three parts each in ≤ 40 m chunks (${lens.map((L) => L.map((c) => c.len.toFixed(1)).join('/')).join('; ')}), the far ones off`, lens.every((L) => L.length >= 3 && L.every((c) => c.len <= 40.1) && L.some((c) => c.on) && L.some((c) => !c.on)), short(lens));
    }
    // the bake: a wreck baked while her layers lacked a class (a two-loft hull seen at T2; rails before T0) draws, nearer,
    // what one baked there draws
    S.BUILD.__a2Hull2 = (d, flip, skin) => {
      const Sk = skin ? ctx.SKINS[skin] : null, g = SGc(Sk), list = [];
      g.box(-10, 10, -2, 2, -3, 3, SCc.paint(Sk));
      const plain = g.take().vc;
      list.push([plain.clone(), 'shipVC', 'midOnly']);
      list.push([S.cutColour(plain, [[[-2, -3], [2, -3], [2, 3], [-2, 3]]], SCc.boot, 'plan'), 'shipVC', 'near']);
      g.box(-1, 1, 2, 3, -1, 1, SCc.steelDark); list.push(...g.pieces('mid'));
      for (let x = -9; x <= 9; x += 1.5) g.rod([x, 2, 2.9], [x, 3, 2.9], 0.03, SCc.white, 6); list.push(...g.pieces('fine'));
      return S.node(list);
    };
    PARTS.__a2H2 = { ...PARTS.deckhouseL, type: '__a2H2', name: 'a2 hull', body3d: '__a2Hull2', ship: true, inner: false, w: 20, h: 4 };
    {
      // (the shapes drawn: one baked whole is one mesh charred in its vertex colours, one with her layers kept is charred in
      // their materials (the same product) and casts her layers' shadow, as a1's bake and her live tiers do)
      const shape = (D) => D.tri.map((x) => '>' + x.split('>')[1].split(';').map((v) => v.split(':')[0] + ':').sort().join(';'));
      const cam = { x: 0, y: 2, z: 6 }, bakedAt = (kb, kNow) => { const ps = [mkP('__a2H2', 0)], vm = new P3x.VesselMesh(ps, { ship: true, name: 'T', salt: 0 }), v = { parts: ps, wreck: false }; frames(vm, v, q(kb, cam)); v.wreck = true; frames(vm, v, q(kb, cam), 3); const ok2 = vm.bake(); frames(vm, v, q(kNow, cam)); const d = drawn(vm); vm.dispose(); return { ok: ok2, d }; };
      const res = [];
      for (const [kb, kNow] of [[1, 5], [0.2, 5], [1, 30], [5, 30], [0.2, 1]]) { const a = bakedAt(kb, kNow), b = bakedAt(kNow, kNow); res.push({ kb, kNow, baked: a.ok && b.ok, same: sameSet(shape(a.d), shape(b.d)), n: [a.d.n, b.d.n] }); }
      t('7j a wreck baked at T3, T2 or T1 while her layers lacked a class her pieces have (a two-loft hull, rails) draws, nearer, the shapes one baked there draws', res.every((r) => r.baked && r.same), short(res));
    }
    // label patches: pieces of two kinds (a camouflage skin's region shipCamo, glyphs shipVC) each with its part's own
    // material; in the hangar they follow the hull, and hide under X-ray and see-through with its region drawn instead
    S.BUILD.__a2CH = (d, flip, sk) => {
      const K = sk ? ctx.SKINS[sk] : null, g = SGc(K), list = [];
      g.box(-d.w / 2, d.w / 2, -1, 1, -1, 1, SCc.paint(K)); list.push(...g.pieces('mid'));
      g.box(-d.w / 2, d.w / 2, -1, 1, -1.001, 1.001, SCc.paint(K)); const tk = g.take(), nl = tk.camo || tk.vc; nl.userData.tail = 12; list.push([nl, tk.camo ? 'shipCamo' : 'shipVC', 'near']);
      return S.node(list);
    };
    PARTS.__a2CH = { ...PARTS.hbBowM, type: '__a2CH', body3d: '__a2CH', ship: true };
    const shipNumber2 = ctx.shipNumber; // [WP16b]
    ctx.shipNumber = (ps, salt) => 100 + salt;
    SLx.labelFn = (d, where, text, style) => {
      const g = SGc(style.S); g.quad([d.w / 2 - 3, -0.3, 1.01], [d.w / 2 - 1, -0.3, 1.01], [d.w / 2 - 1, 0.3, 1.01], [d.w / 2 - 3, 0.3, 1.01], SCc.paint(style.S));
      const tk = g.take(), cut = S.cutColour(tk.camo || tk.vc, [[[d.w / 2 - 2.2, -0.2], [d.w / 2 - 1.8, -0.2], [d.w / 2 - 1.8, 0.2], [d.w / 2 - 2.2, 0.2]]], SCc.white, 'side+');
      const pcs = S.camoSplit(cut, style.S, 'near'); pcs.forEach((pc) => { pc[0].userData.stroke = 0.3; }); return pcs;
    };
    {
      const p = mkP('__a2CH', 0, { skin: 'navySplinter' }), vm = new P3x.VesselMesh([p], { ship: true, name: 'Camo Test', salt: 7 }), v = { parts: [p], wreck: false };
      frames(vm, v, q(20));
      const L = vm.sl.labels, kinds = L ? L.meshes.map((it) => (it.mesh.material.map ? 'map' : 'vc')).sort().join() : '', shown = !!L && L.meshes.every((it) => it.mesh.visible);
      t(`7j a label patch of two kinds on a camouflage skin: one mesh a kind (${kinds}), the region's with the camouflage map, both shown`, kinds === 'map,vc' && shown, short({ kinds, shown }));
      vm.dispose();
      const h = mkP('__a2CH', 0), hv = new P3x.VesselMesh([h], { builder: true, ship: true, name: 'Hangar Test' }), hv2 = { parts: [h], wreck: false };
      hv.sync(hv2, {});
      const rig = hv.items.get(h), tm = rig.meshes.find((m) => m.userData.runs && m.userData.runs.tail && m.userData.runs.tail[1] > 0), lab = hv.hl && hv.hl.meshes[0];
      const st = () => { hv.group.updateMatrixWorld(true); const a = new THREE.Vector3().setFromMatrixPosition(rig.root.matrixWorld), b = new THREE.Vector3().setFromMatrixPosition(lab.mesh.matrixWorld); return { at: a.distanceTo(b) < 1e-6, shown: lab.mesh.visible, tail: tm.userData.range[0] + tm.userData.range[1] > tm.userData.runs.tail[0] }; };
      const s0 = st(); h.x += 6; h.y += 2; hv.sync(hv2, {}); const s1 = st(); h.rot = 1; hv.sync(hv2, {}); const s2 = st();
      P3x.xray = true; hv.sync(hv2, {}); const sx = st(); P3x.xray = false; hv.sync(hv2, {}); const sxo = st();
      hv.setOpacity(h, 0.4); const so = st(); hv.setOpacity(h, 1); const sb = st();
      const okP = (s) => s.at && s.shown && !s.tail;
      t('7j the hangar\'s patch follows its hull moved and turned, hides under X-ray and while see-through (the hull\'s own region drawn instead), and the tail is left out again after', !!lab && okP(s0) && okP(s1) && okP(s2) && !sx.shown && okP(sxo) && !so.shown && so.tail && okP(sb), short({ s0, s1, s2, sx, sxo, so, sb }));
      hv.dispose();
    }
    SLx.labelFn = null; ctx.shipNumber = shipNumber2; // [WP16b] (put back, not deleted)
    for (const k2 of ['__a2s', '__a2L', '__a2G', '__a2Lg', '__a2H2', '__a2CH']) delete PARTS[k2];
    for (const k2 of ['__a2Seg', '__a2Launch', '__a2Glass', '__a2Long', '__a2Hull2', '__a2CH']) delete S.BUILD[k2];
  }
  delete PARTS.__a2t; delete S.BUILD.__a2Test; delete S.FAR.__a2t;

  // ---- [WP16b] what is drawn is what is hit: every vertex of every hull's drawn loft (far and near, plain and stealth, a
  // plain and a banded paint) and of her label patches (a number on each bow, a name on each transom) lies on one of her
  // shullTris triangles (in its plane and inside it) to within 1 mm
  {
    const onTris = (d) => {
      const T = ctx.shullTris(d), TT = [];
      for (let f = 0; f < T.code.length; f++) {
        const [A, B, C] = [T.tri[3 * f], T.tri[3 * f + 1], T.tri[3 * f + 2]].map((i) => [T.pos[i * 3], T.pos[i * 3 + 1], T.pos[i * 3 + 2]]);
        const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], w = [C[0] - A[0], C[1] - A[1], C[2] - A[2]], n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], nl = Math.hypot(...n);
        if (nl < 1e-12) continue;
        const uu = u[0] * u[0] + u[1] * u[1] + u[2] * u[2], uw = u[0] * w[0] + u[1] * w[1] + u[2] * w[2], ww = w[0] * w[0] + w[1] * w[1] + w[2] * w[2];
        TT.push({ A, u, w, n, nl, uu, uw, ww, den: uu * ww - uw * uw, x0: Math.min(A[0], B[0], C[0]) - 2e-3, x1: Math.max(A[0], B[0], C[0]) + 2e-3 });
      }
      return (P) => {
        let worst = 0;
        for (let i = 0; i < P.count; i++) {
          const p = [P.getX(i), P.getY(i), P.getZ(i)];
          let best = Infinity;
          for (const q0 of TT) {
            if (p[0] < q0.x0 || p[0] > q0.x1) continue;
            const { A, u, w, n } = q0, q = [p[0] - A[0], p[1] - A[1], p[2] - A[2]], dist = Math.abs(q[0] * n[0] + q[1] * n[1] + q[2] * n[2]) / q0.nl;
            if (dist >= best) continue;
            const qu = q[0] * u[0] + q[1] * u[1] + q[2] * u[2], qw = q[0] * w[0] + q[1] * w[1] + q[2] * w[2], s1 = (q0.ww * qu - q0.uw * qw) / q0.den, s2 = (q0.uu * qw - q0.uw * qu) / q0.den;
            if (s1 >= -1e-4 && s2 >= -1e-4 && s1 + s2 <= 1 + 1e-4) best = dist;
          }
          worst = Math.max(worst, best);
        }
        return worst;
      };
    };
    let worst = 0, nGeo = 0, nLab = 0, patchMax = 0;
    const off = [], patchOver = [];
    for (const k of Object.keys(PARTS)) {
      const d = PARTS[k];
      if (!d.shull) continue;
      const chk = onTris(d), see = (g, what, lift = 0) => {
        // (a label patch is lifted S.hull.lift off the plating along its normals: taken back down along them, on it as the loft is)
        let P = g.attributes.position;
        if (lift) { const N = g.attributes.normal, Q = P.clone(); if (!N) { off.push(`${k} ${what} no normals`); return; } for (let i = 0; i < Q.count; i++) Q.setXYZ(i, Q.getX(i) - lift * N.getX(i), Q.getY(i) - lift * N.getY(i), Q.getZ(i) - lift * N.getZ(i)); P = Q; }
        const w = chk(P); worst = Math.max(worst, w); if (!(w <= 1e-3)) off.push(`${k} ${what} ${w.toFixed(4)}`);
      };
      for (const stealth of d.shull.cls === 'one' ? [false] : [false, true]) for (const near of [false, true]) for (const sk of [null, 'patrolWhite']) { see(S.hull.geo(d, sk ? ctx.SKINS[sk] : null, { near, stealth }), `${near ? 'near' : 'far'}${stealth ? ' stealth' : ''} ${sk || ''}`); nGeo++; }
      for (const [where, text] of [['fore', '146'], ['aft', 'ARLEY BERK']]) for (const sk of ['navyGrey', 'navySplinter']) {
        const lp = S.hull.labelPatch(d, where, text, { S: ctx.SKINS[sk], skin: sk });
        if (lp) { let n = 0; for (const pc of lp) { see(pc[0], `${where} label ${sk}`, S.hull.lift); nLab++; n += (pc[0].index ? pc[0].index.count : pc[0].attributes.position.count) / 3; } patchMax = Math.max(patchMax, n); if (n > 800) patchOver.push(`${k} ${where} ${sk} ${n}`); }
      }
    }
    t(`[WP16b] what is drawn is what is hit: every vertex of ${nGeo} hull lofts and ${nLab} label patch pieces on a shullTris triangle within 1 mm (the patches ${S.hull.lift * 1000} mm off it) (worst ${worst.toExponential(1)} m)`, !off.length && nGeo >= 50 && nLab >= 12, off.slice(0, 6).join('; '));
    t(`[WP16b] a label patch within its 0.8 k triangles (the most ${patchMax}: her number and her name, plain and camouflage, on every hull that has them)`, !patchOver.length && patchMax > 0, patchOver.slice(0, 6).join('; '));
    // ...and for every number shipNumber can give (an X or L bow 100-899, an M bow 10-89; the plain paint, which cuts
    // more than camouflage) and the longest, widest names shipName lets through (14 characters), plain and camouflage
    {
      const triN = (lp) => { let n = 0; for (const pc of lp || []) n += (pc[0].index ? pc[0].index.count : pc[0].attributes.position.count) / 3; return n; };
      const over = [], most = { num: 0, name: 0 };
      const NAMES = ['88888888888888', 'MMMMMMMMMMMMMM', 'WWWWWWW WWWWWW', 'BBBBBBBBBBBBBB', 'MWMWMWMWMWMWMW', 'ARLEY BERK'];
      for (const k of Object.keys(PARTS)) {
        const d = PARTS[k];
        if (!d.shull || !['X', 'L', 'M'].includes(d.shull.cls)) continue;
        const nums = d.shull.cls === 'M' ? Array.from({ length: 80 }, (_, i) => 10 + i) : d.shull.cls === 'X' ? Array.from({ length: 800 }, (_, i) => 100 + i) : [100, 262, 552, 808, 888];
        for (const n of nums) { const c = triN(S.hull.labelPatch(d, 'fore', String(n), { S: ctx.SKINS.navyGrey, skin: 'navyGrey' })); most.num = Math.max(most.num, c); if (c > 800) over.push(`${k} ${n} ${c}`); }
        for (const nm of NAMES) for (const sk of ['navyGrey', 'navySplinter']) { const c = triN(S.hull.labelPatch(d, 'aft', ctx.shipName(nm), { S: ctx.SKINS[sk], skin: sk })); most.name = Math.max(most.name, c); if (c > 800) over.push(`${k} ${nm} ${sk} ${c}`); }
      }
      t(`[WP16b] ...for every X bow's number (100-899), every M bow's (10-89) and the longest, widest names (the most: a number ${most.num}, a name ${most.name})`, !over.length && most.num > 0 && most.name > 0, over.slice(0, 6).join('; '));
    }
    // the cap rows themselves within the brief's (WP16b: midOnly ≤ 1.4 k a segment; the near loft X ≤ 4.5 k bow / 3.5 k,
    // L ≤ 3.8 / 3.0 k, M ≤ 2.2 / 1.8 k, S ≤ 1.0 k, one-piece ≤ 1.5 k): a row raised past them to admit a loft fails here
    {
      const briefNear = (d) => { const c = d.shull.cls, bow = d.shull.ends && d.shull.ends.fore === 'closed'; return c === 'one' ? 1500 : c === 'X' ? (bow ? 4500 : 3500) : c === 'L' ? (bow ? 3800 : 3000) : c === 'M' ? (bow ? 2200 : 1800) : 1000; };
      const rowOver = Object.keys(CAPS_B).filter((k) => k !== 'dress').filter((k) => CAPS_B[k].midOnly > 1400 || CAPS_B[k].near > briefNear(ctx.PARTS[k])).map((k) => `${k} ${short(CAPS_B[k])} (near ≤ ${briefNear(ctx.PARTS[k])})`);
      t(`[WP16b] every hull's cap row within the brief's caps (midOnly ≤ 1.4 k, the near loft by class)`, !rowOver.length && CAPS_B.dress.near <= 12000 && CAPS_B.dress.fine <= 18000, rowOver.join('; '));
    }
    // a RIB's collar: a third of its tube stands clear of her hull, outboard of her side (it lay three quarters inside her
    // sides, read as a stripe), its top no higher than her deck line (builder-shapes 3c: the model within the clash outline)
    // and its side within her box: her beam fills the box over two thirds of her length, so it stands proud forward
    for (const k of Object.keys(PARTS)) {
      const d = PARTS[k];
      if (!d.shull || !d.shull.tubes) continue;
      const T = ctx.shTubeLay(d);
      let n = 0, out = 0;
      for (const [x, y, z] of T.pts) for (let a = 0; a < 24; a++) { const th = (a / 24) * 2 * Math.PI, py = y + T.r * Math.sin(th), pz = z + T.r * Math.cos(th); n++; if (Math.abs(pz) > ctx.shHalfBeam(d, x, py)) out++; }
      t(`[WP16b] ${k}'s collar ${Math.round((100 * out) / n)} % clear of her hull (24 % before: at least 33 %)`, out / n >= 0.33);
    }
  }

  // ---- [WP16b] the joints close: where a stern, a mid and a bow segment of one class meet, each loft (far and near, plain
  // and stealth, a plain and a banded paint) has exactly the points on the joint's plane that its neighbour has, so no
  // point on one side's edge leaves a crack along the other's (a bow's knuckle line ran into her joint: a dotted seam at 30 m)
  // (heights from each joint's own keel: the segments of a class sit at their own heights)
  {
    const jointBad = [];
    let nJ = 0;
    for (const cls of ['S', 'M', 'L', 'X']) {
      const st = ctx.PARTS['hbStern' + cls], mid = ctx.PARTS['hbMid' + cls], bow = ctx.PARTS['hbBow' + cls];
      for (const sk of ['navyGrey', 'patrolWhite']) for (const near of [false, true]) for (const stealth of [false, true]) {
        const ends = (d) => { const P = S.hull.geo(d, ctx.SKINS[sk], { near, stealth }).attributes.position; let lo = Infinity, hi = -Infinity; for (let i = 0; i < P.count; i++) { lo = Math.min(lo, P.getX(i)); hi = Math.max(hi, P.getX(i)); } const at = (x) => { const k = new Set(); for (let i = 0; i < P.count; i++) if (Math.abs(P.getX(i) - x) < 1e-4) { k.add(i); } const y0 = Math.min(...[...k].map((i) => P.getY(i))); return new Set([...k].map((i) => (P.getY(i) - y0).toFixed(4) + ',' + P.getZ(i).toFixed(4))); }; return { aft: at(lo), fore: at(hi) }; };
        const S0 = ends(st), M0 = ends(mid), B0 = ends(bow);
        for (const [n, a0, b0] of [[`hbStern${cls}|hbMid${cls}`, S0.fore, M0.aft], [`hbMid${cls}|hbMid${cls}`, M0.fore, M0.aft], [`hbMid${cls}|hbBow${cls}`, M0.fore, B0.aft]]) {
          nJ++;
          const oa = [...a0].filter((k) => !b0.has(k)), ob = [...b0].filter((k) => !a0.has(k));
          if (oa.length || ob.length) jointBad.push(`${n} ${sk}${near ? ' near' : ''}${stealth ? ' stealth' : ''}: ${oa.length}/${ob.length} unmatched (${oa.concat(ob).slice(0, 3).join(' ')})`);
        }
      }
    }
    t(`[WP16b] the joints close: at each of ${nJ} joints (stern|mid, mid|mid, mid|bow of every class, far and near, plain and stealth, two paints) both lofts have the same points on its plane`, !jointBad.length, jointBad.slice(0, 6).join('; '));
  }

  // ---- [WP16b] two hull lines (a catamaran side by side, the same staggered 6 m, a second line stacked 8 m up): every
  // hull keeps its own rails, joined only along its own line (no lifeline across the air between them), every dressing
  // vertex within its own hull's x range and depth; a screw under each of two X hulls gets its shaft (one line had no
  // rails, staggered lines strung lifelines between the hulls, and only the first-listed hull's screw got a shaft)
  {
    const mk = (ty, x, y, o) => ctx.makePart(ty, x, y, Object.assign({ rot: 0, flip: false }, o || {}));
    const lay = (types, z, y, dx) => { let x = dx || 0; const out = []; for (const ty of types) { const w = ctx.PARTS[ty].w; out.push(mk(ty, x + w / 2, y || 0, { z })); x += w; } return out; };
    const M3 = ['hbSternM', 'hbMidM', 'hbBowM'];
    const designs = { catamaran: [...lay(M3, -5), ...lay(M3, 5)], staggered: [...lay(M3, -5), ...lay(M3, 5, 0, -6)], stacked: [...lay(['hbSternL', 'hbMidL', 'hbBowL'], 0), ...lay(M3, 0, 8)] };
    const bad = [], seen = [];
    for (const [k, ps] of Object.entries(designs)) {
      const RR = ctx.shRailRuns(ps, null), st = ps.filter((p) => p.def.shull).map((p) => (RR.get(p) || []).reduce((n, r) => n + r.st.length, 0));
      seen.push(`${k} ${st.join('/')}`);
      if (st.some((n) => !n)) bad.push(`${k}: a hull with no rails (${st.join('/')})`);
      for (const [p, list] of RR) for (const r of list) for (let i = 1; i < r.pts.length; i++) { const a0 = r.pts[i - 1], b0 = r.pts[i]; if (Math.abs(a0[2] - b0[2]) > 1 || Math.abs(a0[1] - b0[1]) > 1) bad.push(`${k} ${p.type}: a lifeline jumps (${a0.map((v) => v.toFixed(1))}) -> (${b0.map((v) => v.toFixed(1))})`); }
      const vm = new P3x.VesselMesh(ps, {});
      for (const rig of vm.list) S.dropDress(rig);
      S.drain(S.shipDress(vm, ps));
      for (const rig of vm.list) {
        const p = rig.part; if (!p.def.shull) continue;
        const R = ctx.partRect(p), hd = ctx.partDepth(p) / 2, z0 = ctx.partZ(p);
        for (const m of rig.dressMeshes || []) {
          const P = m.geometry.attributes.position;
          for (let i = 0; i < P.count; i++) { const x = P.getX(i), z = P.getZ(i); if (x < R.l - 0.45 || x > R.r + 0.05 || Math.abs(z - z0) > hd + 0.05) { bad.push(`${k} ${p.type}@z${z0}: (${x.toFixed(2)}, ${P.getY(i).toFixed(2)}, ${z.toFixed(2)}) outside its hull`); break; } }
        }
      }
      vm.dispose();
    }
    const A = parts('arley'), scr = A.find((p) => p.def.style === 'screw'), stern = A.find((p) => p.type === 'hbSternX'), shafts = [];
    for (const zs of [[-12, 12], [12, -12]]) {
      const ps = [];
      for (const z of zs) ps.push(mk('hbSternX', stern.x, stern.y, { z }), mk('hbMidX', stern.x + 25, stern.y, { z }));
      for (const z of zs) ps.push(mk(scr.type, scr.x, scr.y, { z: z + ctx.partZ(scr) }));
      const vm = new P3x.VesselMesh(ps, {});
      for (const rig of vm.list) S.dropDress(rig);
      S.drain(S.shipDress(vm, ps));
      shafts.push(vm.list.filter((rig) => rig.part.def.style === 'screw').map((rig) => (rig.dressMeshes || []).reduce((n, m) => n + m.geometry.attributes.position.count, 0)));
      vm.dispose();
    }
    t(`[WP16b] two hull lines: each hull its own rails (stanchions ${seen.join(', ')}), no lifeline between the lines, its dressing within its own hull; a screw under each of two X hulls its shaft (${shafts.map((s) => s.join('/')).join(', ')} vertices)`,
      !bad.length && shafts.every((s) => s.length === 2 && s[0] > 0 && s[0] === s[1]), bad.slice(0, 6).join('; '));
  }

  // ---- [WP16b] the hangar's drag: each part's rails and each hull's own fittings kept from their last build while their
  // place, paint, runs and box tests hold, so a drag builds again only the dressing round the part moved; what is hung is
  // always what a fresh build of the same layout hangs (every part of the Arley moved 1.3 m and back), and a drag frame
  // on her, with every CTX_USE row in play, costs a fraction of a full dressing
  {
    const crypto = require('crypto'), sv = { dt: 0.016, time: 0 };
    const sig = (vm) => { const out = []; for (const rig of vm.list) if (rig.dressMeshes) for (const m of rig.dressMeshes) { const g = m.geometry, h = crypto.createHash('md5'); for (const k of Object.keys(g.attributes).sort()) { const a = g.attributes[k].array; h.update(k).update(Buffer.from(a.buffer, a.byteOffset, a.byteLength)); } if (g.index) { const a = g.index.array; h.update(Buffer.from(a.buffer, a.byteOffset, a.byteLength)); } out.push(rig.part.type + ':' + m.userData.kind + ':' + h.digest('hex') + ':' + JSON.stringify(g.userData.runs || null)); } return out.join('\n'); };
    const A = parts('arley'), v = { parts: A }, vm = new P3x.VesselMesh(A, { builder: true, ship: true, name: 'Arley Berk' });
    vm.sync(v, sv);
    let moved = 0, changed = 0;
    const bad = [];
    for (const p of A) {
      if (p.def.shull || p.def.inner) continue;
      const s1 = sig(vm);
      p.x += 1.3; vm.sync(v, sv); moved++;
      const s2 = sig(vm);
      if (s2 !== s1) changed++;
      S.hull.ownCache(true); const f = new P3x.VesselMesh(A, { builder: true, ship: true, name: 'Arley Berk' }); S.hull.ownCache(false); f.sync(v, sv); if (sig(f) !== s2) bad.push(p.type + ' moved'); f.dispose(); // (a fresh build: no dressing kept)
      p.x -= 1.3; vm.sync(v, sv);
      if (sig(vm) !== s1) bad.push(p.type + ' back');
    }
    const now = () => Number(process.hrtime.bigint()) / 1e6, med = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
    const mover = A.find((p) => p.type === 'ciws'), drag = [], full = [];
    for (let i = 0; i < 15; i++) { const t0 = now(); mover.x += i % 2 ? -0.05 : 0.05; vm.sync(v, sv); drag.push(now() - t0); }
    for (let i = 0; i < 5; i++) { vm.hdCache = new Map(); const t0 = now(); mover.x += i % 2 ? -0.05 : 0.05; vm.sync(v, sv); full.push(now() - t0); }
    vm.dispose();
    // a part added (the hangar builds a new VesselMesh): the parts that stayed keep their dressing (the shared cache), and
    // she hangs what a fresh build does
    const B2 = A.concat([ctx.makePart('bridgeM', A.find((p) => p.type === 'ciws').x + 6, 6.5, { rot: 0, flip: false })]), v2 = { parts: B2 }, reb = [], fre = [];
    let sigR = null, sigF = null;
    for (let i = 0; i < 5; i++) {
      let t0 = now(); const r = new P3x.VesselMesh(B2, { builder: true, ship: true, name: 'Arley Berk' }); reb.push(now() - t0); r.sync(v2, sv); sigR = sig(r); r.dispose();
      S.hull.ownCache(true); t0 = now(); const f = new P3x.VesselMesh(B2, { builder: true, ship: true, name: 'Arley Berk' }); fre.push(now() - t0); S.hull.ownCache(false); f.sync(v2, sv); sigF = sig(f); f.dispose();
    }
    t(`[WP16b] the hangar's rebuild on a part added to the Arley: the dressing of the parts that stayed kept (${med(reb).toFixed(1)} ms against a fresh build's ${med(fre).toFixed(1)}), what she hangs what a fresh build hangs`, sigR === sigF && med(reb) <= 0.8 * med(fre), { reb: med(reb), fre: med(fre) });
    const md = med(drag.slice(3)), mf = med(full);
    t(`[WP16b] the hangar's drag on the Arley: her dressing always what a fresh build hangs (${moved} parts moved 1.3 m and back, ${changed} changing it), a drag frame ${md.toFixed(1)} ms against a full dressing's ${mf.toFixed(1)} ms (the rows in play)`, !bad.length && changed >= 3 && md <= 0.5 * mf, bad.slice(0, 6).join('; '));
  }

  // ---- [WP16b] the Arley's dressing as a2's dress job builds it in flight: within the brief's 15 ms on a desktop (warm: the
  // fastest of seven runs, the median logged, as other suites share the machine) and sliced, no step past a frame's 3 ms
  // (each step's median over the runs)
  {
    const A = parts('arley'), vmD = new P3x.VesselMesh(A, {}), now = () => Number(process.hrtime.bigint()) / 1e6, med = (a) => [...a].sort((x, y) => x - y)[a.length >> 1], tot = [], per = [];
    for (let r = 0; r < 9; r++) {
      for (const rig of vmD.list) S.dropDress(rig);
      const g = S.shipDress(vmD, A), sl = [];
      let t0 = now();
      for (;;) { const x = g.next(), t1 = now(); sl.push(t1 - t0); t0 = now(); if (x.done) break; }
      if (r >= 2) { tot.push(sl.reduce((a, b) => a + b, 0)); per.push(sl); }
    }
    for (const rig of vmD.list) S.dropDress(rig);
    vmD.dispose();
    const steps = per[0].map((_, i) => med(per.map((sl) => sl[i] || 0))), longest = Math.max(...steps);
    // her number's and her name's label patches as a2's label job builds them (each a new one: a ship's new number or name
    // costs this once): steps, none past the slice (it was one 42-90 ms call that lofted her near hull again)
    const lp = [];
    for (const [ty, where, text] of [['hbBowX', 'fore', '146'], ['hbSternX', 'aft', 'ARLEY BERK']]) {
      const lt = [], lper = [];
      for (let r = 0; r < 9; r++) {
        const g = S.hull.lpSteps(PARTS[ty], where, r < 2 ? text : text.replace(/.$/, String.fromCharCode(48 + r)), { S: ctx.SKINS.navyGrey, skin: 'navyGrey' }), sl = [];
        let t0 = now();
        for (;;) { const x = g.next(), t1 = now(); sl.push(t1 - t0); t0 = now(); if (x.done) break; }
        if (r >= 2) { lt.push(sl.reduce((a, b) => a + b, 0)); lper.push(sl); }
      }
      const ls = lper[0].map((_, i) => med(lper.map((sl) => sl[i] || 0)));
      lp.push({ ty, steps: ls.length, total: +med(lt).toFixed(1), longest: +Math.max(...ls).toFixed(1) });
    }
    t(`[WP16b] a new label patch in steps: ${lp.map((q) => `${q.ty} ${q.steps} steps, ${q.total} ms, the longest ${q.longest}`).join('; ')} (each step ≤ 3 ms)`, lp.every((q) => q.steps >= 4 && q.longest <= 3), lp);
    t(`[WP16b] the Arley's dressing built in ${Math.min(...tot).toFixed(1)} ms (median ${med(tot).toFixed(1)}; ≤ 15), in ${steps.length} steps, the longest ${longest.toFixed(1)} ms (≤ 3)`, Math.min(...tot) <= 15 && longest <= 3, { tot, longest });
  }

  // ---- 7i nothing else: the hangar's and every other vessel's VesselMesh has no ship layer; a design with no ship part
  // asked for one (opts.ship) gets none
  const vJ = new P3x.VesselMesh(parts('fs16'), { ship: true }), vH = new P3x.VesselMesh(parts('arley'), { builder: true, ship: true, name: 'Arley Berk' }), vF = new P3x.VesselMesh(parts('arley'), {});
  t('7i no ship layer for the hangar, a vessel not of kind ship (no opts.ship), or a design with no ship part', !vJ.sl && !vH.sl && !vF.sl && !vJ.shipInfo() && !SLx.all.has(vH));
  vJ.dispose(); vH.dispose(); vF.dispose();
}
t.done();
