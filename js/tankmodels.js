'use strict';
// The tanks' detailed models (the models update for Armour, handbook §8.15). Every visible part of a ground vehicle is
// built afresh: its armour exactly as before (a hull's and plate turret's prism, a cast turret's lathe, a track's belt
// loop: they are the hit and clash shapes, and a shell meets what is drawn), in its bare texture (plates, seams, rivets,
// welds and grime: PartPaint.bare, no painted fittings), and over it the fittings in real geometry and vertex colours:
// hatches and periscopes, headlights with their guards, tow hooks and cables, tools, louvres, exhausts, fuel drums,
// stowage, spare track links, and running gear with its own wheels, bogies, sprockets and links. It keeps to the ships'
// models' contract (parts3d.js "ships: models' contract": SG, the classes midOnly / mid / near / fine and their draw ranges
// by tier, no new shader program and no new texture), so a tank far off costs what it did and one up close shows it all.
//
// What a vehicle is decides how it is dressed: a stock vehicle (TEMPLATES) is recognised from what it is built of (LOOK:
// its hull and its main weapon) and its parts take the fittings of the real machine it stands for, a design of the
// player's those of its era and style. The look, the side a track or wheel is on and the fittings other parts' boxes leave
// out (cull: what would cross another part, a turret's sweep included) make a part's context (ctxs), worked out once per
// vessel and kept per part object (parts3d.js TM_CTX), and its model is cached per type, context and paint.
//
// Running gear: a track's road wheels, idler, sprocket and return rollers sit inside the old belt loop (trackLayout: the
// loop is the hit shape), laid out as the real one's (Christie, bogies, interleaved, torsion bars); the belt's links are
// geometry in a few phases along the loop, and the wheels' bolts and holes in phases round their turn, the draw range
// picking the phase the belt has run to (parts3d.js tmPhase), so they move with no shader and no matrix of their own.
// Loaded after parts3d.js, which calls in here for every non-ship ground part it builds (model(), tankOn).
const TankModels = (() => {
  const TM = () => Parts3D._tm;
  const SCx = Parts3D._tm.SC, L = SCx.lin;
  const C = { // (linear rgb: fittings in their own colours)
    rubber: L('#1b1d1f'), rubberW: L('#2c2c2b'), steel: L('#5d6165'), steelD: L('#33373b'), steelW: L('#7f7c74'), black: L('#101113'),
    link: L('#3b3632'), linkW: L('#6a655d'), gun: L('#2c3034'), gunL: L('#3a3f44'), glass: L('#13222c'), glassL: L('#41606c'), lamp: L('#e2dcc2'),
    red: L('#8f2b22'), amber: L('#b4762c'), wood: L('#6d5333'), canvas: L('#6c6749'), canvasD: L('#55513a'), cable: L('#3a3832'), brass: L('#9b7c45'),
    mud: L('#56472f'), dust: L('#8b7b5c'), white: L('#dcdcd2'), soot: L('#221f1d'), rust: L('#6b4730'), olive: L('#4d583a'), pad: L('#202224'),
    alu: L('#8a8d8c'), mesh: L('#2e312e'), tarp: L('#5f6146'), fuel: L('#4b5537'),
  };
  // the paint: its colour (a camouflage's surfaces white, the pattern multiplied in: tankCamo), marked as paint for SG
  const tag = (c) => { c.paint = true; return c; };
  const paintOf = (S) => tag(S && S.camo ? [1, 1, 1] : L(S ? S.base : GV_BASE));
  const solidOf = (S) => L(S ? S.base : GV_BASE); // (the paint's colour, not marked: a phased mesh's, which is never camouflaged)
  const k = (c, f) => SCx.k(c, f), mix = (a, b, t) => SCx.mix(a, b, t);
  const h3 = (x, y, z) => TM().hash3(x, y, z);

  // ---------------------------------------------------------------- what a vehicle is: its look
  // A stock vehicle by its hull and main weapon (TEMPLATES' comments name the real machines); '' for anything else.
  function lookOf(parts) {
    let hull = null;
    const types = new Set();
    for (const p of parts) if (p && p.def) { types.add(p.def.type); if (!hull && p.def.shape === 'thull') hull = p.def.type; }
    const has = (t) => types.has(t);
    if (!hull) return '';
    if (hull === 'hullMedium') return has('gun85') ? 't34' : has('gun75') ? 'm4' : has('gun105') ? 'leo1' : has('turretAA') ? 'gepard' : '';
    if (hull === 'hullHeavy') return has('gun88') || has('turretBox') ? 'tiger' : '';
    if (hull === 'hullCasemate') return 'stug';
    if (hull === 'hullLight') return has('turretOpen') ? 'm18' : has('turretAA') ? 'shilka' : '';
    if (hull === 'hullMBT') return has('turretAuto') ? 't72' : has('turretWedge') ? 'm1' : '';
    if (hull === 'hullIFV') return 'bmp2';
    if (hull === 'hullWheeled') return has('wheelArmS') ? 'puma' : has('mlrsLight') ? 'grad' : has('samCmd') ? 'osa' : has('atgmWire') ? 'brdm' : '';
    return '';
  }
  // what each look is like where it matters to more than one part: its era (fittings' style), whether its hull and turret
  // carry stowage and markings, and its national markings
  const LOOKS = {
    t34: { era: 'ww2', nat: 'soviet' }, m4: { era: 'ww2', nat: 'us' }, tiger: { era: 'ww2', nat: 'de' }, stug: { era: 'ww2', nat: 'de' },
    m18: { era: 'ww2', nat: 'us' }, puma: { era: 'ww2', nat: 'de' }, leo1: { era: 'cold', nat: 'de' }, gepard: { era: 'cold', nat: 'de' },
    t72: { era: 'cold', nat: 'soviet' }, m1: { era: 'modern', nat: 'us' }, shilka: { era: 'cold', nat: 'soviet' }, bmp2: { era: 'cold', nat: 'soviet' },
    brdm: { era: 'cold', nat: 'soviet' }, grad: { era: 'cold', nat: 'soviet' }, osa: { era: 'cold', nat: 'soviet' },
  };
  const eraOf = (d, look) => (LOOKS[look] ? LOOKS[look].era : d.family === 'Modern' ? 'modern' : d.family === 'WWII' ? 'ww2' : 'cold');

  // ---------------------------------------------------------------- fittings and the cull
  // A part's fittings are a list (fitsOf): { id, b: [x0, x1, y0, y1, z0, z1] (its box, in the part's own frame), f(g, K) },
  // the same whether laid out for the cull (boxes only) or built (each f drawing into the classed builders g with the
  // colours K). A fitting whose box crosses another part's (shrunk by a centimetre: one butting against it stays) is left
  // out, so stowage never sits inside a smoke launcher and a hatch never under an add-on brick.
  function list() {
    const F = [];
    F.fit = (id, b, f) => { F.push({ id, b, f }); return F; };
    // a fitting built in a frame fr ({ O, U, V, W }: local (u, v, w) -> O + uU + vV + wW), its box lb in that frame
    F.at = (id, fr, lb, f) => F.fit(id, frBox(fr, lb), (g, K) => { g.at(fr.O, fr.U, fr.V, fr.W); f(g, K); g.at(); });
    return F;
  }
  // a local box's corners in a frame, as a box in the part's space
  function frBox(fr, lb) {
    const B = [Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity];
    for (const u of [lb[0], lb[1]]) for (const v of [lb[2], lb[3]]) for (const w of [lb[4], lb[5]]) for (let i = 0; i < 3; i++) {
      const q = fr.O[i] + u * fr.U[i] + v * fr.V[i] + w * fr.W[i];
      B[i * 2] = Math.min(B[i * 2], q); B[i * 2 + 1] = Math.max(B[i * 2 + 1], q);
    }
    return B;
  }
  const FR = (O, U, V, W) => ({ O, U, V, W });
  // ctxs(parts): Map part -> { look, side, cull } for every part this file builds
  function ctxs(parts) {
    const out = new Map(), look = lookOf(parts), byId = new Map();
    for (const p of parts) if (p && p.id != null) byId.set(p.id, p);
    const hull = parts.find((p) => p && p.def && p.def.shape === 'thull'), zc = hull ? partZ(hull) : 0;
    // the ring a part turns on (its innermost: the first turret ring up its chain of attachments), or null
    const ringOf = (p) => { let q = p; for (let n = 0; n < 64 && q && q.att != null; n++) { const a = byId.get(q.att); if (!a || !a.def) return null; if (a.def.module === 'ring') return a; q = a; } return null; };
    const solid = [];
    for (const q of parts) {
      if (!q || !q.def || q.def.inner) continue;
      const r = ringOf(q);
      for (const B of partBoxes(q)) {
        let cyl = null;
        if (r) { // (a part on a turret: everything its box sweeps as the turret turns, against parts that don't turn with it)
          const cx = r.x, cz = partZ(r);
          let R = 0;
          for (const x of [B[0], B[1]]) for (const z of [B[4], B[5]]) R = Math.max(R, Math.hypot(x - cx, z - cz));
          cyl = { cx, cz, R };
        }
        solid.push({ q, B, ring: r, cyl });
      }
    }
    for (const p of parts) {
      if (!p || !p.def || !has(p.def)) continue;
      const d = p.def, side = partZ(p) >= zc ? 1 : -1, c = { look, side, cull: '' }, F = fitsOf(d, c);
      if (F.length) {
        const r = ringOf(p), rot = ((p.rot || 0) & 3) * (Math.PI / 2), cs = Math.cos(rot), sn = Math.sin(rot), z0 = partZ(p), zm = d.shape === 'twheel' && z0 < 0 ? -1 : 1, cut = [];
        for (const it of F) {
          // its box in the vessel's frame
          let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
          for (const x of [it.b[0], it.b[1]]) for (const y of [it.b[2], it.b[3]]) { const X = p.x + x * cs - y * sn, Y = p.y + x * sn + y * cs; x0 = Math.min(x0, X); x1 = Math.max(x1, X); y0 = Math.min(y0, Y); y1 = Math.max(y1, Y); }
          const za = z0 + zm * it.b[4], zb = z0 + zm * it.b[5], Z0 = Math.min(za, zb) + 0.01, Z1 = Math.max(za, zb) - 0.01;
          x0 += 0.01; x1 -= 0.01; y0 += 0.01; y1 -= 0.01;
          let hit = false;
          for (const s of solid) {
            if (s.q === p) continue;
            const B = s.B;
            if (y1 <= B[2] || y0 >= B[3]) continue;
            if (r && s.ring !== r) continue; // (a fitting that turns meets only what turns with it)
            if (s.cyl && s.ring !== r) { // (it turns and this fitting doesn't turn with it: its swept disc)
              const qx = clamp(s.cyl.cx, x0, x1), qz = clamp(s.cyl.cz, Z0, Z1);
              if (Math.hypot(qx - s.cyl.cx, qz - s.cyl.cz) < s.cyl.R) { hit = true; break; }
              continue;
            }
            if (x1 > B[0] && x0 < B[1] && Z1 > B[4] && Z0 < B[5]) { hit = true; break; }
          }
          if (hit) cut.push(it.id);
        }
        c.cull = cut.sort().join(',');
      }
      out.set(p, Object.freeze(c));
    }
    return out;
  }
  // the key of a part's model in its context: only what its model reads
  function key(d, c) {
    const r = RECIPE[d.shape];
    if (!r || !c) return '';
    const look = r.look ? c.look || '' : '', side = r.side ? c.side || 1 : '';
    return look + '|' + side + '|' + (c.cull || '');
  }
  function fitsOf(d, c) {
    const r = RECIPE[d.shape];
    return r && r.fits ? r.fits(d, c || { look: '', side: 1 }) : [];
  }

  // ---------------------------------------------------------------- building
  // the classed builders a model draws into, and their pieces (kinds tankVC / tankCamo)
  function builders(S) {
    const SG = TM().SG;
    const B = { S, midOnly: SG(S), mid: SG(S), near: SG(S), fine: SG(S) };
    B.at = (O, U, V, W) => { for (const c of ['midOnly', 'mid', 'near', 'fine']) B[c].frame(O, U, V, W); return B; }; // (one frame for every class)
    return B;
  }
  const retag = (L0) => L0.map((e) => [e[0], e[1] === 'shipVC' ? 'tankVC' : e[1] === 'shipCamo' ? 'tankCamo' : e[1], e[2], e[3]]);
  function pieces(g) { return retag([...g.midOnly.pieces('midOnly'), ...g.mid.pieces('mid'), ...g.near.pieces('near'), ...g.fine.pieces('fine')]); }
  // the colours a model's fittings use: the paint (P), its tones and grime, and the fixed ones
  function colours(S) {
    const P = paintOf(S);
    return Object.assign({ S, P, Pd: k(P, 0.82), Pl: k(P, 1.08), Pdd: k(P, 0.62), solid: solidOf(S), muddy: mix(P, C.mud, 0.55) }, C);
  }
  // a fitting's builders: its pieces' run (a node's), from the ones not culled
  function dress(F, c, g, K) {
    const cut = c && c.cull ? new Set(c.cull.split(',')) : null;
    for (const it of F) if (!cut || !cut.has(it.id)) it.f(g, K);
  }
  // a node of pieces (parts3d node(): merged per kind and class) with its subs and fields
  const node = (L0, subs, extra) => TM().node(L0, subs || [], extra);
  // an index range's phases as one mesh's geometry (see the head): P builds (k = 0..n-1) of one SG each, the same triangles
  // in each, joined in order; the runs make its hangar range phase 0 (what the bake and X-ray see)
  function phased(n, mk, ph) {
    const THREE = TM().THREE(), G = [];
    for (let i = 0; i < n; i++) { const g = TM().SG(null); mk(g, i); const T = g.take(true).vc; if (!T) return null; G.push(T); }
    const nv = G.reduce((a, g) => a + g.attributes.position.count, 0), each = G[0].index.count;
    if (G.some((g) => g.index.count !== each)) throw new Error('TankModels: phases differ');
    const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), col = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), idx = new (nv > 65535 ? Uint32Array : Uint16Array)(each * n);
    let o = 0;
    G.forEach((g, i) => {
      const A = g.attributes;
      pos.set(A.position.array, o * 3); nor.set(A.normal.array, o * 3); col.set(A.color.array, o * 3); uv.set(A.uv.array, o * 2);
      const I = g.index.array;
      for (let j = 0; j < each; j++) idx[i * each + j] = I[j] + o;
      o += A.position.count;
      g.dispose();
    });
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    out.setAttribute('color', new THREE.BufferAttribute(col, 3));
    out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    out.setIndex(new THREE.BufferAttribute(idx, 1));
    out.userData.runs = { midOnly: [0, 0], mid: [0, 0], near: [0, each], fine: [each, 0], tail: [each, 0], own: true };
    out.userData.ph = Object.assign({ n, each }, ph);
    return { pieces: [[out, 'tankVC', null]], subs: [] };
  }

  // ---------------------------------------------------------------- small shapes every part uses
  // a frame on a plane of a convex outline (side view): from point A towards B, t along the edge (0..1), at depth z,
  // its local axes u along the edge (towards B), v out of the plate, w across (+z)
  function onEdge(g, A, B, t, z, lift = 0) {
    let ux = B[0] - A[0], uy = B[1] - A[1];
    const Ln = Math.hypot(ux, uy) || 1;
    ux /= Ln; uy /= Ln;
    let nx = uy, ny = -ux; // (counter-clockwise outline: out is the edge turned right)
    let U = [ux, uy, 0], V = [nx, ny, 0];
    if (U[0] * V[1] - U[1] * V[0] < 0) U = [-ux, -uy, 0]; // (right-handed: u x v = +z)
    const O = [A[0] + (B[0] - A[0]) * t + nx * lift, A[1] + (B[1] - A[1]) * t + ny * lift, z];
    g.frame(O, U, V, [0, 0, 1]);
    return { O, U, V, n: [nx, ny] };
  }
  // a hatch: a round lid (r) proud by hg on a ring, hinge and handle; flat (seen from v); in the current frame at (u, w)
  function hatch(g, f, u, w, r, hg, K, o = {}) {
    const P = o.col || K.P;
    g.cyl([u, 0, w], [u, hg * 0.45, w], r * 1.08, r * 1.06, k(P, 0.88), { seg: 18, smooth: true });
    g.cyl([u, hg * 0.45, w], [u, hg, w], r, r * 0.97, P, { seg: 18, smooth: true });
    if (f) {
      f.cyl([u - r * 1.02, hg * 0.5, w - r * 0.35], [u - r * 1.02, hg * 0.5, w + r * 0.35], 0.03, 0.03, K.steelD, { seg: 6 }); // its hinge
      f.rod([u + r * 0.45, hg + 0.005, w - 0.06], [u + r * 0.45, hg + 0.005, w + 0.06], 0.012, K.steelD, 5); // its handle
      if (o.bolts) for (let i = 0; i < o.bolts; i++) { const a = (i / o.bolts) * TAU; f.box(u + Math.cos(a) * r * 0.85 - 0.012, u + Math.cos(a) * r * 0.85 + 0.012, hg - 0.002, hg + 0.012, w + Math.sin(a) * r * 0.85 - 0.012, w + Math.sin(a) * r * 0.85 + 0.012, k(P, 0.8)); }
    }
  }
  // a periscope head: an armoured box (s half-size) with its dark glass to +u
  function scope(g, u, w, s, hg, K, yaw = 0) {
    const c = Math.cos(yaw), sn = Math.sin(yaw), q = (a, b) => [u + a * c - b * sn, w + a * sn + b * c];
    const P = [q(-s, -s * 0.8), q(s, -s * 0.8), q(s, s * 0.8), q(-s, s * 0.8)].map(([a, b]) => [a, b]);
    g.prism(P.map(([a, b]) => [a, b]).map(([a, b]) => [a, b]), 0, hg, k(K.P, 0.9));
    const G = [q(s + 0.004, -s * 0.6), q(s + 0.004, s * 0.6)];
    g.quad([G[0][0], hg * 0.25, G[0][1]], [G[1][0], hg * 0.25, G[1][1]], [G[1][0], hg * 0.8, G[1][1]], [G[0][0], hg * 0.8, G[0][1]], K.glass);
  }
  // a headlight: its housing (r) facing +u, the lens, and (guard) a cage of bars round it
  function lamp(g, f, u, v, w, r, K, guard) {
    g.cyl([u - r * 1.1, v, w], [u, v, w], r * 0.85, r, K.steelD, { seg: 12, smooth: true });
    g.cyl([u, v, w], [u + 0.008, v, w], r * 0.88, r * 0.88, K.lamp, { seg: 12, smooth: true, caps: [false, true] });
    if (guard && f) {
      for (const a of [-0.9, 0, 0.9]) f.rod([u - r * 0.8, v - r * 1.2, w + Math.sin(a) * r * 1.25], [u + r * 0.9, v + Math.cos(a) * r * 1.35, w + Math.sin(a) * r * 1.25], 0.008, K.steelD, 4);
      f.rod([u + r * 0.9, v + r * 1.35, w - r * 1.25], [u + r * 0.9, v + r * 1.35, w + r * 1.25], 0.008, K.steelD, 4);
    }
  }
  // a tow hook or shackle: a block and its ring, facing out (+v) at (u, w)
  function hook(g, u, w, s, K) {
    g.box(u - s * 0.6, u + s * 0.6, 0, s * 0.8, w - s * 0.35, w + s * 0.35, K.Pd);
    g.cyl([u, s * 0.75, w - s * 0.55], [u, s * 0.75, w + s * 0.55], s * 0.42, s * 0.42, K.steelD, { seg: 8 });
  }
  // a lifting eye (fine): a loop standing up at (u, w)
  function eye(f, u, w, s, K, yaw = 0) {
    const c = Math.cos(yaw) * s, sn = Math.sin(yaw) * s;
    f.rod([u - c, 0, w - sn], [u - c * 0.6, s * 1.2, w - sn * 0.6], 0.012, K.Pd, 4);
    f.rod([u - c * 0.6, s * 1.2, w - sn * 0.6], [u + c * 0.6, s * 1.2, w + sn * 0.6], 0.012, K.Pd, 4);
    f.rod([u + c * 0.6, s * 1.2, w + sn * 0.6], [u + c, 0, w + sn], 0.012, K.Pd, 4);
  }
  // a tool clamped flat: a shovel, an axe, a crowbar, a sledgehammer (kind), from u0 to u1 at w, lying on the surface
  function tool(g, f, kind, u0, u1, w, K) {
    const L0 = u1 - u0, H = (u0 + u1) / 2;
    if (kind === 'bar') g.cyl([u0, 0.025, w], [u1, 0.025, w], 0.016, 0.016, K.steelD, { seg: 6 });
    else {
      g.cyl([u0, 0.025, w], [u1 - L0 * (kind === 'shovel' ? 0.28 : 0.12), 0.025, w], 0.018, 0.018, K.wood, { seg: 6 });
      if (kind === 'shovel') g.box(u1 - L0 * 0.3, u1, 0.012, 0.03, w - 0.11, w + 0.11, K.steelD);
      else if (kind === 'axe') g.box(u1 - L0 * 0.14, u1 - L0 * 0.02, 0.01, 0.045, w - 0.03, w + 0.12, K.steelD);
      else g.box(u1 - L0 * 0.14, u1, 0.0, 0.07, w - 0.05, w + 0.05, K.steelD);
    }
    if (f) for (const t of [0.2, 0.7]) f.box(u0 + L0 * t - 0.02, u0 + L0 * t + 0.02, 0, 0.05, w - 0.05, w + 0.05, K.Pd); // its clamps
    return H;
  }
  // a tow cable along u at w, its eyes at both ends (a rod of 8 sides, near; lying on its brackets)
  function cable(g, f, u0, u1, w, v, K) {
    g.cyl([u0, v, w], [u1, v, w], 0.022, 0.022, K.cable, { seg: 8 });
    for (const u of [u0, u1]) g.cyl([u, v, w - 0.06], [u, v, w + 0.06], 0.05, 0.05, K.cable, { seg: 8, smooth: false });
    if (f) for (const t of [0.25, 0.5, 0.75]) f.box(u0 + (u1 - u0) * t - 0.02, u0 + (u1 - u0) * t + 0.02, 0, v + 0.03, w - 0.035, w + 0.035, K.Pd);
  }
  // a louvred grille in a frame (u0..u1 x w0..w1), n slats across u, standing hg proud
  function grille(g, f, u0, u1, w0, w1, n, hg, K) {
    g.box(u0, u1, 0, hg * 0.4, w0, w1, K.mesh, '-y');
    const fr = 0.035;
    for (const [a, b, c, d] of [[u0, u1, w0, w0 + fr], [u0, u1, w1 - fr, w1], [u0, u0 + fr, w0, w1], [u1 - fr, u1, w0, w1]]) g.box(a, b, 0, hg, c, d, K.Pd, '-y');
    const tgt = f || g;
    for (let i = 0; i < n; i++) { const u = u0 + fr + ((u1 - u0 - 2 * fr) * (i + 0.5)) / n, s = ((u1 - u0 - 2 * fr) / n) * 0.36; tgt.box(u - s, u + s, hg * 0.3, hg * 0.85, w0 + fr, w1 - fr, K.Pd, '-y'); }
  }
  // a fuel drum or external tank lying along u (r, from u0 to u1), on two straps
  function drum(g, f, u0, u1, v, w, r, K, col) {
    const c = col || K.fuel;
    g.cyl([u0, v, w], [u1, v, w], r, r, c, { seg: 14, smooth: true });
    for (const t of [0.06, 0.94]) g.cyl([u0 + (u1 - u0) * (t - 0.02), v, w], [u0 + (u1 - u0) * (t + 0.02), v, w], r * 1.03, r * 1.03, k(c, 0.85), { seg: 14, smooth: true, caps: [false, false] });
    if (f) {
      for (const t of [0.3, 0.7]) f.cyl([u0 + (u1 - u0) * t - 0.015, v, w], [u0 + (u1 - u0) * t + 0.015, v, w], r * 1.04, r * 1.04, K.steelD, { seg: 14, smooth: true, caps: [false, false] });
      f.cyl([u1, v + r * 0.5, w], [u1 + 0.03, v + r * 0.5, w], 0.03, 0.03, K.steelD, { seg: 6 }); // its cap
    }
  }
  // a stowage box (u0..u1, 0..hg, w0..w1) with its lid and latches
  function bin(g, f, u0, u1, hg, w0, w1, K, col) {
    const c = col || K.P;
    g.box(u0, u1, 0, hg * 0.86, w0, w1, c, '-y');
    g.box(u0 - 0.012, u1 + 0.012, hg * 0.86, hg, w0 - 0.012, w1 + 0.012, k(c, 1.05), '');
    if (f) {
      const n = Math.max(2, Math.round((u1 - u0) / 0.45));
      for (let i = 0; i < n; i++) { const u = u0 + ((u1 - u0) * (i + 0.5)) / n; f.box(u - 0.018, u + 0.018, hg * 0.6, hg * 0.92, w1, w1 + 0.012, K.steelD); }
    }
  }
  // spare track links hung flat (n of them, each a link a and a bit wide), from u0 along u at w (centred)
  function spareLinks(g, f, u0, n, a, wd, w, K) {
    for (let i = 0; i < n; i++) {
      const u = u0 + i * a;
      g.box(u + a * 0.04, u + a * 0.96, 0, 0.04, w - wd / 2, w + wd / 2, K.link, '-y');
      g.box(u + a * 0.3, u + a * 0.7, 0.04, 0.07, w - wd * 0.08, w + wd * 0.08, K.linkW, '-y'); // its guide horn
      if (f) for (const s of [-1, 1]) f.box(u + a * 0.15, u + a * 0.85, 0.04, 0.055, w + s * wd * 0.3 - 0.02, w + s * wd * 0.3 + 0.02, K.linkW);
    }
  }
  // a weld bead (fine) along a line in the current frame
  function bead(f, a, b, K) { f.rod(a, b, 0.009, k(K.P, 0.86), 4); }

  // ---------------------------------------------------------------- recipes (filled in below, per shape)
  const RECIPE = {};

  // ================================================================= tracks
  // A track's layout for its look: its road wheels (x, y, r, inner/outer pair), return rollers, idler and sprocket (the
  // sprocket at the end its real one is, inside the same loop) and how the wheels hang (christie: inside the hull; vvss:
  // bogies; torsion: trailing arms; inter: interleaved on arms); every wheel inside the loop (trackLayout's), so the belt
  // that is drawn, hit and clashed is the one there was.
  const TRACK_LOOKS = {
    t34: { kind: 'christie', disc: 'spider', link: 'waffle', pitch: 0.172 },
    m4: { kind: 'vvss', bogies: 3, r: 0.255, rollers: 'bogie', disc: 'spoke', link: 'block', pitch: 0.152, swap: true },
    tiger: { kind: 'inter', disc: 'tiger', link: 'heavy', pitch: 0.13 },
    stug: { kind: 'torsion', n: 6, r: 0.27, rollers: 3, disc: 'small', link: 'light', pitch: 0.12, swap: true },
    m18: { kind: 'torsion', rollers: 4, disc: 'pressed', link: 'block', pitch: 0.152 },
    leo1: { kind: 'torsion', rollers: 4, disc: 'alu', link: 'pad', pitch: 0.18 },
    gepard: { kind: 'torsion', rollers: 4, disc: 'alu', link: 'pad', pitch: 0.18 },
    t72: { kind: 'torsion', n: 6, r: 0.375, rollers: 3, disc: 'ribbed', link: 'steel', pitch: 0.15 },
    m1: { kind: 'torsion', rollers: 3, disc: 'abrams', link: 'pad', pitch: 0.19 },
    shilka: { kind: 'torsion', n: 6, r: 0.3, rollers: 0, disc: 'ribbed', link: 'steel', pitch: 0.12 },
    bmp2: { kind: 'torsion', n: 6, r: 0.3, rollers: 3, disc: 'ribbed', link: 'steel', pitch: 0.13, swap: true },
  };
  const TRACK_STYLE = { // (a design's own: by the part's style)
    light: { kind: 'torsion', disc: 'pressed', link: 'light', pitch: 0.12 },
    medium: { kind: 'christie', disc: 'spider', link: 'waffle', pitch: 0.16 },
    heavy: { kind: 'inter', disc: 'tiger', link: 'heavy', pitch: 0.14 },
    modern: { kind: 'torsion', disc: 'alu', link: 'pad', pitch: 0.18 },
  };
  // the loop's middle line's height at x on its top (top) or bottom run
  function loopY(Lo, x, top) {
    const P = Lo.pts, n = P.length;
    let best = null;
    for (let i = 0; i < n; i++) {
      const A = P[i], B = P[(i + 1) % n];
      if ((A[0] - x) * (B[0] - x) > 0) continue;
      const t = B[0] === A[0] ? 0 : (x - A[0]) / (B[0] - A[0]), y = A[1] + (B[1] - A[1]) * t;
      if (best == null || (top ? y > best : y < best)) best = y;
    }
    return best == null ? (top ? Lo.fender : -1) : best;
  }
  function trackPlan(d, look) {
    const Lo = trackLayout(d), T = TRACK_LOOKS[look] && TRACK_LOOKS[look].kind ? TRACK_LOOKS[look] : TRACK_STYLE[d.style] || TRACK_STYLE.medium;
    const roads = Lo.wheels.filter((q) => q.k === 'road'), a = Math.min(...roads.map((q) => q.x)), e = Math.max(...roads.map((q) => q.x)), yb = loopY(Lo, (a + e) / 2, false) + Lo.bt / 2;
    const idl = Lo.wheels.find((q) => q.k === 'idler'), spr = Lo.wheels.find((q) => q.k === 'sprocket'), wheels = [];
    const inner = (x) => loopY(Lo, x, true) - Lo.bt / 2; // (the top run's inside at x)
    if (T.kind === 'vvss') { // bogies of two small wheels, a return roller on each
      const r = T.r, n = T.bogies, span = r * 2.35;
      for (let i = 0; i < n; i++) {
        const cx = a + r * 0.9 + ((e - a - r * 1.8) * i) / (n - 1);
        for (const s of [-1, 1]) wheels.push({ k: 'road', x: cx + (s * span) / 2, y: yb + r, r, bogie: i });
        const rr = Math.max(0.07, d.h * 0.09);
        wheels.push({ k: 'roller', x: cx - r * 0.5, y: inner(cx - r * 0.5) - rr, r: rr, bogie: i });
      }
    } else {
      const n = T.n || roads.length, r = T.r || Lo.rw, m = Math.max(0, r - Lo.rw) * 1.05, x0 = a + m, x1 = e - m;
      for (let i = 0; i < n; i++) wheels.push({ k: 'road', x: n > 1 ? x0 + ((x1 - x0) * i) / (n - 1) : (a + e) / 2, y: yb + r, r, in: T.kind === 'inter' ? i % 2 === 1 : false });
      const nr = T.rollers != null ? T.rollers : Lo.wheels.filter((q) => q.k === 'roller').length, rr = Math.max(0.05, d.h * 0.07);
      for (let i = 0; i < nr; i++) { const x = a + ((e - a) * (i + 1)) / (nr + 1); wheels.push({ k: 'roller', x, y: inner(x) - rr, r: rr }); }
    }
    // the idler and sprocket at the loop's ends, swapped for a vehicle whose sprocket is at the other end
    const I = T.swap ? { x: spr.x, y: spr.y, r: spr.r } : { x: idl.x, y: idl.y, r: idl.r }, Sp = T.swap ? { x: idl.x, y: idl.y, r: idl.r } : { x: spr.x, y: spr.y, r: spr.r };
    return { Lo, T, wheels, idler: I, sprocket: Sp, yb, a, e };
  }
  // its fittings: fender brackets and, by look, what rides on the fender (cull: under a skirt or a box)
  function trackFits(d, c) {
    const F = list(), look = c.look, s = c.side || 1, w = d.w, h = d.h, D = d.depth || 0.5, t = h / 2;
    // fender stowage by look: boxes and tanks on top of the fender, out from the hull
    const top = (id, x0, x1, hg, kind) => F.fit(id, [x0, x1, t, t + hg, -D / 2 + 0.02, D / 2 - 0.02], (g, K) => {
      const gf = g.fine;
      if (kind === 'fuel') { g.near.box(x0, x1, t, t + hg, -D / 2 + 0.03, D / 2 - 0.03, K.P, '-y'); for (let u = x0 + 0.15; u < x1 - 0.1; u += 0.32) gf.box(u - 0.015, u + 0.015, t, t + hg + 0.008, -D / 2 + 0.02, D / 2 - 0.02, K.Pd); gf.cyl([x1 - 0.12, t + hg, 0], [x1 - 0.12, t + hg + 0.03, 0], 0.035, 0.035, K.steelD, { seg: 8 }); }
      else { g.at([0, t, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]); bin(g.near, gf, x0, x1, hg, -D / 2 + 0.03, D / 2 - 0.03, K); g.at(); }
    });
    if (look === 't72') { if (s > 0) { top('f1', w * 0.02, w * 0.2, 0.32, 'fuel'); top('f2', -w * 0.18, -w * 0.02, 0.32, 'fuel'); top('f3', -w * 0.38, -w * 0.2, 0.3, 'box'); } else { top('f1', w * 0.05, w * 0.25, 0.3, 'box'); top('f2', -w * 0.15, w * 0.03, 0.32, 'fuel'); } }
    else if (look === 'leo1' || look === 'gepard') { top('f1', w * 0.12, w * 0.3, 0.26, 'box'); top('f2', -w * 0.3, -w * 0.12, 0.26, 'box'); }
    else if (look === 'bmp2') top('f1', -w * 0.4, -w * 0.2, 0.22, 'box');
    else if (look === 'tiger') F.fit('t1', [-w * 0.1, w * 0.25, t, t + 0.06, -D / 2, D / 2], (g, K) => { g.at([0, t, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]); tool(g.near, g.fine, 'bar', -w * 0.1, w * 0.25, 0, K); g.at(); });
    else if (look === 'm18' || look === 'shilka') top('f1', -w * 0.35, -w * 0.15, 0.22, 'box');
    return F;
  }
  RECIPE.ttrack = { look: true, side: true, fits: trackFits, build: buildTrack };
  function buildTrack(d, S, c) {
    let K = colours(S);
    const look = (c && c.look) || '', side = (c && c.side) || 1, Pl = trackPlan(d, look), Lo = Pl.Lo, T = Pl.T;
    const w = d.w, h = d.h, D = d.depth || 0.5, W = D - 0.02, hz = W / 2, out = side, bt = Lo.bt, Pts = Lo.pts, n = Pts.length;
    // the belt: the old textured loop (its picture runs as the belt moves), a little inside the links that cover it near
    const pos = [], nor = [], uvs = [], idx = [], U = Lo.reps / Lo.len, ins = 0.72, hzb = hz * 0.97;
    const strip = (off, nk, v0, v1) => {
      const s0 = pos.length / 3;
      for (let i = 0; i <= n; i++) { const q = Pts[i % n], sv = i < n ? q[4] : Lo.len, x = q[0] + q[2] * off, y = q[1] + q[3] * off; pos.push(x, y, hzb, x, y, -hzb); nor.push(q[2] * nk, q[3] * nk, 0, q[2] * nk, q[3] * nk, 0); uvs.push(sv * U, v0, sv * U, v1); }
      for (let i = 0; i < n; i++) { const a = s0 + i * 2; if (nk > 0) idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); else idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    };
    const edge = (z, sg, v) => {
      const s0 = pos.length / 3;
      for (let i = 0; i <= n; i++) { const q = Pts[i % n], sv = i < n ? q[4] : Lo.len; for (const o of [(bt / 2) * ins, (-bt / 2) * ins]) { pos.push(q[0] + q[2] * o, q[1] + q[3] * o, z); nor.push(0, 0, sg); uvs.push(sv * U, v); } }
      for (let i = 0; i < n; i++) { const a = s0 + i * 2; if (sg > 0) idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); else idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    };
    strip((bt / 2) * ins, 1, 0.02, 0.48); strip((-bt / 2) * ins, -1, 0.52, 0.98); edge(hzb, 1, 0.01); edge(-hzb, -1, 0.49);
    const belt = TM().geo(pos, nor, uvs, idx);
    // ---- the wheels (static: everything round its axle; their bolts and holes phased below)
    const Kf = K; // (the fender's colours: the paint, camouflaged)
    K = Object.assign({}, K, { P: K.solid, Pd: k(K.solid, 0.82), Pdd: k(K.solid, 0.62) }); // (the running gear's: one mesh, in the paint's own colour)
    const g = builders(null), zp = (q) => (q.in ? W * 0.14 : T.kind === 'inter' ? W * 0.33 : W * 0.26), ww = T.kind === 'inter' ? W * 0.17 : W * 0.32;
    const roads = Pl.wheels.filter((q) => q.k === 'road'), disc = T.disc || 'spider';
    const wheelAt = (G, cx, cy, z0, z1, r, prof, col) => { // a lathe about z from z0 to z1 (prof: [[share of r, share of the width]])
      G.frame([cx, cy, z0], [1, 0, 0], [0, 0, 1], [0, -1, 0]);
      G.lathe(prof.map(([a, b]) => [a * r, b * (z1 - z0)]), col, { seg: r > 0.2 ? 22 : 14, crease: 0.5, caps: [prof[0][0] < 0.01, prof[prof.length - 1][0] < 0.01] });
      G.frame();
    };
    const RUB = [[0.72, 0], [0.96, 0], [1, 0.08], [1, 0.92], [0.96, 1], [0.72, 1]];
    const discProf = (dish) => [[0.001, 0.5 + dish], [0.2, 0.5 + dish], [0.24, 0.42 + dish * 0.6], [0.6, 0.3], [0.74, 0.18], [0.74, 0.0], [0.6, 0.0], [0.001, 0.0]];
    for (const q of roads) {
      const z = zp(q), r = q.r;
      for (const sz of [-1, 1]) {
        const z0 = sz * z - ww / 2, z1 = sz * z + ww / 2, outer = sz === out; // (the face out from the hull carries the detail)
        // far (midOnly): a plain drum, its tyre and its painted face; near: the tyre's lathe and the dished disc
        const discCol = disc === 'alu' || disc === 'abrams' ? k(K.P, 0.95) : K.P;
        g.midOnly.cyl([q.x, q.y, z0], [q.x, q.y, z1], r, r, K.rubber, { seg: 12, smooth: true, caps: [false, false] });
        g.midOnly.cyl([q.x, q.y, z0 + 0.005], [q.x, q.y, z1 - 0.005], r * 0.74, r * 0.74, discCol, { seg: 12, smooth: true });
        if (disc === 'spoke') wheelAt(g.near, q.x, q.y, z0, z1, r, [[0.62, 0], [0.95, 0], [1, 0.15], [1, 0.85], [0.95, 1], [0.62, 1]], K.rubber);
        else wheelAt(g.near, q.x, q.y, z0, z1, r, RUB, K.rubber);
        const dz = outer ? 1 : -1, zf = dz > 0 ? z1 : z0, depth = ww * 0.92;
        g.near.frame([q.x, q.y, zf], [1, 0, 0], [0, 0, -dz], [0, dz, 0]); // (lathe axis into the wheel from its face)
        const dish = disc === 'alu' || disc === 'abrams' ? 0.12 : disc === 'ribbed' ? 0.06 : disc === 'tiger' ? 0.04 : 0.1;
        g.near.lathe(discProf(dish).map(([a, b]) => [a * r, b * depth]), discCol, { seg: r > 0.2 ? 22 : 14, crease: 0.5 });
        g.near.frame();
        // its hub cap (near), on the outer face
        if (outer) {
          g.near.frame([q.x, q.y, zf], [1, 0, 0], [0, 0, dz], [0, -dz, 0]);
          g.near.lathe([[r * 0.22, 0.0], [r * 0.2, 0.05], [r * 0.12, 0.08], [0.001, 0.085]], K.Pd, { seg: 12 });
          g.near.frame();
        }
      }
      // the axle between the pair (near)
      g.near.cyl([q.x, q.y, -z], [q.x, q.y, z], r * 0.12, r * 0.12, K.steelD, { seg: 8 });
    }
    // return rollers, the idler
    for (const q of Pl.wheels) if (q.k === 'roller') {
      g.mid.cyl([q.x, q.y, -W * 0.18], [q.x, q.y, W * 0.18], q.r, q.r, K.steelD, { seg: 10, smooth: true });
      g.near.cyl([q.x, q.y, -out * W * 0.18], [q.x, q.y, -out * W * 0.5], q.r * 0.28, q.r * 0.28, K.Pd, { seg: 8 }); // (its stub axle, into the hull)
    }
    const I = Pl.idler;
    for (const sz of [-1, 1]) {
      const z0 = sz * W * 0.2 - W * 0.13, z1 = sz * W * 0.2 + W * 0.13;
      g.midOnly.cyl([I.x, I.y, z0], [I.x, I.y, z1], I.r * 0.98, I.r * 0.98, K.Pd, { seg: 12, smooth: true });
      wheelAt(g.near, I.x, I.y, z0, z1, I.r * 0.98, [[0.001, 0], [0.92, 0], [1, 0.15], [1, 0.85], [0.92, 1], [0.001, 1]], K.Pd);
      if (sz === out) for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; g.near.box(I.x + Math.cos(a) * I.r * 0.55 - 0.03, I.x + Math.cos(a) * I.r * 0.55 + 0.03, I.y + Math.sin(a) * I.r * 0.55 - 0.03, I.y + Math.sin(a) * I.r * 0.55 + 0.03, sz > 0 ? z1 : z0 - 0.012, sz > 0 ? z1 + 0.012 : z0, K.Pdd); }
    }
    g.near.cyl([I.x, I.y, -W * 0.45], [I.x, I.y, W * 0.45], I.r * 0.16, I.r * 0.16, K.steelD, { seg: 8 });
    // ---- the suspension: bogies, trailing arms, bump stops (near), by kind; into the hull's side (-out)
    const zin = -out * W * 0.5, zarm = -out * W * 0.42;
    if (T.kind === 'vvss') {
      for (let b = 0; b < (T.bogies || 3); b++) {
        const wl = roads.filter((q) => q.bogie === b), cx = (wl[0].x + wl[1].x) / 2, cy = wl[0].y, r = wl[0].r;
        g.mid.box(cx - r * 0.55, cx + r * 0.55, cy - r * 0.1, cy + r * 1.35, zarm - out * 0.02, zarm + out * 0.1, K.Pd); // the bracket
        g.near.cyl([cx, cy + r * 0.25, zarm + out * 0.05], [cx, cy + r * 1.05, zarm + out * 0.05], r * 0.32, r * 0.32, K.Pd, { seg: 10 }); // its volute spring housing
        for (const q of wl) g.near.box(Math.min(cx, q.x) - 0.04, Math.max(cx, q.x) + 0.04, q.y - 0.05, q.y + 0.08, -W * 0.06, W * 0.06, K.Pdd); // the wheel arms
        g.fine.box(cx - 0.05, cx + 0.05, cy + r * 1.35, cy + r * 1.42, zarm - out * 0.02, zarm + out * 0.12, K.steelD); // a skid on top
      }
    } else if (T.kind === 'torsion' || T.kind === 'inter') {
      const back = Lo.front > 0 ? -1 : 1; // (arms trail back from where they are hung)
      for (const q of roads) {
        const ax = q.x + back * q.r * 0.9, ay = q.y + q.r * 0.65, za = q.in ? 0 : zarm;
        g.near.cyl([ax, ay, zin], [ax, ay, za + out * 0.02], q.r * 0.18, q.r * 0.18, K.Pd, { seg: 8 }); // the arm's hub, out of the hull
        g.near.rod([ax, ay, za], [q.x, q.y, za], q.r * 0.13, K.Pdd, 6);
        if (T.kind === 'torsion') g.fine.box(ax - 0.05, ax + 0.05, ay + q.r * 0.25, ay + q.r * 0.5, zin, zin + out * 0.08, K.steelD); // a bump stop
      }
    } else { // christie: the wheels' axles go into the hull, on its side the spring housings' covers
      for (const q of roads) g.near.cyl([q.x, q.y, zin], [q.x, q.y, zarm], q.r * 0.2, q.r * 0.2, K.Pdd, { seg: 10 });
    }
    // ---- the phased details: each road wheel's bolts, holes and spokes on its outer face, turning with it
    const subs = [];
    const PH = 4, detail = (G, q, ang) => {
      const z = zp(q), zf = out * (z + ww / 2) + out * 0.004, r = q.r, Pz = (a, rr, dz = 0) => [q.x + Math.cos(a + ang) * rr, q.y + Math.sin(a + ang) * rr, zf + out * dz];
      const dot = (a, rr, s, col, dz = 0) => { const p0 = Pz(a, rr, dz); G.cyl([p0[0], p0[1], zf - out * 0.004], [p0[0], p0[1], zf + out * (0.012 + dz)], s, s, col, { seg: 6 }); };
      const hole = (a, rr, s) => { const p0 = Pz(a, rr, 0.002); G.cyl([p0[0], p0[1], zf - out * 0.002], [p0[0], p0[1], zf + out * 0.006], s, s, K.black, { seg: 8, caps: [false, true] }); };
      if (disc === 'spider') { for (let i = 0; i < 6; i++) hole((i / 6) * TAU, r * 0.44, r * 0.11); for (let i = 0; i < 8; i++) dot((i / 8) * TAU + 0.2, r * 0.23, 0.014, K.Pd); }
      else if (disc === 'spoke') { for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU, p0 = Pz(a, r * 0.18), p1 = Pz(a, r * 0.58); G.rod([p0[0], p0[1], zf], [p1[0], p1[1], zf], r * 0.07, K.P, 4); } for (let i = 0; i < 5; i++) hole((i / 5 + 0.1) * TAU, r * 0.42, r * 0.09); }
      else if (disc === 'tiger') { for (let i = 0; i < 16; i++) dot((i / 16) * TAU, r * 0.62, 0.016, K.steelD); for (let i = 0; i < 6; i++) dot((i / 6) * TAU, r * 0.2, 0.018, K.Pd); }
      else if (disc === 'ribbed') { for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU, p0 = Pz(a, r * 0.24), p1 = Pz(a, r * 0.68); G.rod([p0[0], p0[1], zf - out * 0.01], [p1[0], p1[1], zf - out * 0.03], 0.018, K.P, 4); } for (let i = 0; i < 6; i++) dot((i / 6) * TAU, r * 0.17, 0.013, K.steelD); }
      else if (disc === 'abrams') { for (let i = 0; i < 6; i++) hole((i / 6) * TAU, r * 0.46, r * 0.1); for (let i = 0; i < 10; i++) dot((i / 10) * TAU, r * 0.24, 0.013, K.steelD); }
      else { for (let i = 0; i < (disc === 'alu' ? 10 : 8); i++) dot((i / (disc === 'alu' ? 10 : 8)) * TAU, r * (disc === 'small' ? 0.3 : 0.25), 0.014, K.steelD); if (disc === 'pressed') for (let i = 0; i < 6; i++) hole((i / 6 + 0.08) * TAU, r * 0.46, r * 0.07); }
    };
    // the sprocket, toothed rings either side of the horns on its hub, turns in the same phases as the wheels: its teeth
    // chosen so a phase's turn of the wheels is a whole number of its teeth (within a degree or two), so it wraps unseen
    const sym = { spider: 6, spoke: 5, tiger: 16, ribbed: 8, abrams: 6, alu: 10, pressed: 6, small: 8 }[disc] || 8, per = TAU / sym, r0 = roads[0].r, Sp = Pl.sprocket;
    const base = Math.max(10, Math.round(Sp.r * 36)), j0 = Math.max(1, Math.round((base * r0) / (sym * Sp.r))), nt = Math.max(6, Math.round((j0 * sym * Sp.r) / r0));
    const sprocket = (G, ang) => {
      G.frame([Sp.x, Sp.y, 0], [Math.cos(ang), Math.sin(ang), 0], [-Math.sin(ang), Math.cos(ang), 0], [0, 0, 1]);
      for (const sz of [-1, 1]) {
        const zc = sz * W * 0.22;
        for (let i = 0; i < nt; i++) { // (each tooth a slab of its own: a convex piece)
          const a0 = (i / nt) * TAU, a1 = ((i + 0.5) / nt) * TAU, ri = Sp.r * 0.8, ro = Sp.r * 1.0;
          G.slab([[ri * Math.cos(a0 - 0.08), ri * Math.sin(a0 - 0.08)], [ri * Math.cos(a1 + 0.08), ri * Math.sin(a1 + 0.08)], [ro * Math.cos(a1 - 0.06), ro * Math.sin(a1 - 0.06)], [ro * Math.cos(a0 + 0.06), ro * Math.sin(a0 + 0.06)]], zc - 0.035, zc + 0.035, K.steelD);
        }
        G.cyl([0, 0, zc - 0.04], [0, 0, zc + 0.04], Sp.r * 0.82, Sp.r * 0.82, K.Pd, { seg: 20, smooth: true });
      }
      G.cyl([0, 0, out * W * 0.3], [0, 0, out * (W * 0.3 + 0.05)], Sp.r * 0.5, Sp.r * 0.42, K.Pd, { seg: 14, smooth: true });
      for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; G.cyl([Math.cos(a) * Sp.r * 0.33, Math.sin(a) * Sp.r * 0.33, out * (W * 0.3 + 0.05)], [Math.cos(a) * Sp.r * 0.33, Math.sin(a) * Sp.r * 0.33, out * (W * 0.3 + 0.07)], 0.016, 0.016, K.steelD, { seg: 6 }); }
      G.cyl([0, 0, -W * 0.3], [0, 0, W * 0.3], Sp.r * 0.25, Sp.r * 0.25, K.Pd, { seg: 10 });
      G.frame();
    };
    const same = roads.every((q) => Math.abs(q.r - r0) < 1e-6);
    const ph = phased(PH, (G, i) => { const a = (i / PH) * per; if (same) for (const q of roads) detail(G, q, a); sprocket(G, (a * r0) / Sp.r); }, { by: 'spin', period: per, r: r0 });
    if (ph) subs.push(ph);
    // ---- the links: shoes round the loop, PH phases a link's pitch apart
    const lk = T.link || 'waffle', nl = Math.max(8, Math.round(Lo.len / (T.pitch || 0.16))), pitch = Lo.len / nl;
    const at = (sv) => { // the loop's middle line at s (interpolated), and its outward normal
      sv = ((sv % Lo.len) + Lo.len) % Lo.len;
      let i = 0;
      while (i + 1 < n && Pts[i + 1][4] <= sv) i++;
      const A = Pts[i], B = Pts[(i + 1) % n], sa = A[4], sb = i + 1 < n ? B[4] : Lo.len, t = sb > sa ? (sv - sa) / (sb - sa) : 0;
      return [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t];
    };
    const link = (G, s0, j) => {
      const A = at(s0 - pitch * 0.47), B = at(s0 + pitch * 0.47), ux = B[0] - A[0], uy = B[1] - A[1], Ln = Math.hypot(ux, uy) || 1, U2 = [ux / Ln, uy / Ln, 0], V2 = [-uy / Ln, ux / Ln, 0];
      G.frame([(A[0] + B[0]) / 2, (A[1] + B[1]) / 2, 0], U2, V2, [0, 0, 1]);
      const l = Ln / 2, ti = -bt / 2, to = bt / 2, wz = hz * 0.995, steel = (x) => mix(K.link, K.linkW, x);
      const tone = 0.15 + 0.25 * h3(s0, j, 1);
      if (lk === 'pad') { // double pin: two pins' end connectors at the edges, a rubber pad on each shoe, a centre guide
        G.box(-l, l, ti, to * 0.55, -wz * 0.86, wz * 0.86, steel(tone), '');
        G.box(-l * 0.86, l * 0.86, to * 0.55, to, -wz * 0.8, -wz * 0.08, K.pad, '');
        G.box(-l * 0.86, l * 0.86, to * 0.55, to, wz * 0.08, wz * 0.8, K.pad, '');
        for (const sz of [-1, 1]) G.box(-l * 1.02, -l * 0.4, ti * 0.6, to * 0.7, sz * wz * 0.86, sz * wz, steel(0.5), ''), G.box(l * 0.4, l * 1.02, ti * 0.6, to * 0.7, sz * wz * 0.86, sz * wz, steel(0.5), '');
        G.box(-l * 0.4, l * 0.4, ti - bt * 1.3, ti, -0.035, 0.035, steel(0.45), '');
      } else if (lk === 'block') { // rubber-block shoes with a chevron, guides each side of the middle
        G.box(-l, l, ti, to * 0.5, -wz, wz, steel(tone), '');
        for (const sz of [-1, 1]) G.box(-l * 0.84, l * 0.84, to * 0.5, to, sz * wz * 0.06, sz * wz * 0.94, K.rubberW, '');
        for (const sz of [-1, 1]) G.box(-l * 0.25, l * 0.25, ti - bt * 1.1, ti, sz * 0.03 - 0.018, sz * 0.03 + 0.018, steel(0.4), '');
      } else { // a cast or forged steel shoe: its grousers (waffle: a grid), a guide horn on every link or every other
        G.box(-l, l, ti, to * 0.45, -wz, wz, steel(tone), '');
        if (lk === 'waffle') { G.box(-l * 0.9, l * 0.9, to * 0.45, to, -wz * 0.92, -wz * 0.36, steel(tone + 0.08), ''); G.box(-l * 0.9, l * 0.9, to * 0.45, to, wz * 0.36, wz * 0.92, steel(tone + 0.08), ''); G.box(-l * 0.35, l * 0.35, to * 0.45, to * 0.9, -wz * 0.3, wz * 0.3, steel(tone + 0.04), ''); }
        else G.box(-l * 0.3, l * 0.3, to * 0.45, to, -wz * 0.95, wz * 0.95, steel(tone + 0.1), ''); // (a grouser across)
        const hornH = lk === 'heavy' ? bt * 1.8 : lk === 'light' ? bt * 1.4 : bt * 1.6;
        if (lk === 'heavy') for (const sz of [-1, 1]) G.box(-l * 0.4, l * 0.4, ti - hornH, ti, sz * W * 0.24 - 0.025, sz * W * 0.24 + 0.025, steel(0.45), '');
        else if (lk !== 'waffle' || j % 2 === 0) G.box(-l * 0.42, l * 0.42, ti - hornH, ti, -0.03, 0.03, steel(0.45), '');
      }
      G.frame();
    };
    const lph = phased(PH, (G, i) => { for (let j = 0; j < nl; j++) link(G, (j + i / PH) * pitch, j); }, { by: 'belt', period: pitch });
    if (lph) subs.push(lph);
    // ---- the fender: a thin plate over the top run, its mudguards turned down at both ends, brackets into the hull
    const fb = Lo.fender, ft = h / 2, dn = Math.min(0.24, h * 0.22), fg = builders(S);
    K = Kf;
    fg.mid.box(-w / 2 + 0.1, w / 2 - 0.1, fb, ft, -D / 2, D / 2, K.P);
    for (const sx of [-1, 1]) {
      const x0 = sx * (w / 2 - 0.1), x1 = sx * (w / 2 - 0.01);
      fg.mid.slab([[x0, fb], [x0, ft], [x1, fb - dn * 0.35], [x1, fb - dn * 0.75]].sort((p, q) => Math.atan2(p[1] - fb, p[0] - x0) - Math.atan2(q[1] - fb, q[0] - x0)), -D / 2, D / 2, K.P);
    }
    for (let i = 0; i < 5; i++) { const x = -w / 2 + 0.4 + ((w - 0.8) * i) / 4; fg.near.box(x - 0.025, x + 0.025, fb - 0.12, fb, zin - out * 0.0, zin + out * 0.06, K.Pd); } // brackets
    dress(trackFits(d, c || { look, side }), c, fg, K);
    return node(pieces(fg), [node([[belt, 'track'], ...pieces(g)], subs, { role: 'susp' })]);
  }

  // ================================================================= hulls
  // A hull's armour is its outline's prism (plated: the hit and clash shape) in its bare texture; its frames: the glacis
  // (the longest plate facing forward: u up it from its foot, v out, w across), the lower front plate, the roof (u = x,
  // v = y, w = z from the roof's height), the back plate (u = y, v back, w = z) and each side (u = x, v out, w = y).
  function hullGeom(d) {
    const w = d.w, h = d.h, D = d.depth || 2, t = h / 2, b = -h / 2, P = (d.outline || BOX_OUTLINE).map(([fx, fy]) => [fx * w, fy * h]);
    let gl = null, lo = null;
    for (let i = 0; i < P.length; i++) {
      const A = P[i], B = P[(i + 1) % P.length], dx = B[0] - A[0], dy = B[1] - A[1], L = Math.hypot(dx, dy);
      if (L < 1e-6) continue;
      const e = { A, B, L, U: [dx / L, dy / L, 0], V: [dy / L, -dx / L, 0] };
      if (e.V[0] > 0.2) { if (!gl || L > gl.L) { lo = gl; gl = e; } else lo = e; }
    }
    const gx = Math.max(...P.filter((q) => q[1] >= t - 1e-6).map((q) => q[0])), fr = (e) => FR([e.A[0], e.A[1], 0], e.U, e.V, [0, 0, 1]);
    return {
      w, h, D, t, b, P, gx, gl, lo,
      glacis: fr(gl), lower: lo ? fr(lo) : null, roof: FR([0, t, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]),
      rear: FR([-w / 2, 0, 0], [0, 1, 0], [-1, 0, 0], [0, 0, 1]), side: (s) => FR([0, 0, (s * D) / 2], [1, 0, 0], [0, 0, s], [0, 1, 0]),
      // the outline's front at height y (the side's reach forward there)
      front: (y) => { let x = -Infinity; for (let i = 0; i < P.length; i++) { const A = P[i], B = P[(i + 1) % P.length]; if ((A[1] - y) * (B[1] - y) <= 0 && A[1] !== B[1]) x = Math.max(x, A[0] + ((B[0] - A[0]) * (y - A[1])) / (B[1] - A[1])); } return x === -Infinity ? w / 2 : x; },
    };
  }
  // the fittings every hull has by its era, then its look's own
  function hullFits(d, c) {
    const F = list(), H = hullGeom(d), look = (c && c.look) || '', era = eraOf(d, look), w = H.w, h = H.h, D = H.D, t = H.t, b = H.b, gl = H.gl;
    const deck0 = -w / 2 + 0.12; // (the back of the roof)
    // ---- shared kinds of fitting
    const hatchAt = (id, fr, u, wz, r, o = {}) => F.at(id, fr, [u - r * 1.2, u + r * 1.1, 0, (o.hg || 0.06) + 0.02, wz - r * 1.1, wz + r * 1.1], (g, K) => hatch(g.near, g.fine, u, wz, r, o.hg || 0.06, K, o));
    const rectHatch = (id, fr, u0, u1, w0, w1, o = {}) => F.at(id, fr, [u0 - 0.04, u1 + 0.04, 0, 0.08, w0 - 0.04, w1 + 0.04], (g, K) => {
      const hg = o.hg || 0.04;
      g.near.box(u0, u1, 0, hg, w0, w1, K.P, '-y');
      g.fine.box(u0 + 0.03, u1 - 0.03, hg, hg + 0.008, w0 + 0.03, w1 - 0.03, k(K.P, 0.94), '-y');
      for (const wh of [w0 + (w1 - w0) * 0.2, w1 - (w1 - w0) * 0.2]) g.fine.cyl([o.hingeU != null ? o.hingeU : u0 - 0.02, hg * 0.6, wh - 0.07], [o.hingeU != null ? o.hingeU : u0 - 0.02, hg * 0.6, wh + 0.07], 0.022, 0.022, K.steelD, { seg: 6 });
      g.fine.rod([u1 - 0.08, hg + 0.012, (w0 + w1) / 2 - 0.07], [u1 - 0.08, hg + 0.012, (w0 + w1) / 2 + 0.07], 0.011, K.steelD, 5);
      if (o.peri) for (const q of o.peri) scope(g.near, q[0], q[1], 0.06, 0.08, K, q[2] || 0);
    });
    const periAt = (id, fr, u, wz, sz = 0.06, yaw = 0) => F.at(id, fr, [u - sz * 1.4, u + sz * 1.4, 0, sz * 1.5, wz - sz * 1.4, wz + sz * 1.4], (g, K) => scope(g.near, u, wz, sz, sz * 1.4, K, yaw));
    const grilleAt = (id, fr, u0, u1, w0, w1, n, hg = 0.05) => F.at(id, fr, [u0, u1, 0, hg, w0, w1], (g, K) => grille(g.near, g.fine, u0, u1, w0, w1, n, hg, K));
    const binAt = (id, fr, u0, u1, hg, w0, w1, col) => F.at(id, fr, [u0 - 0.02, u1 + 0.02, 0, hg + 0.01, w0 - 0.02, w1 + 0.03], (g, K) => bin(g.mid, g.fine, u0, u1, hg, w0, w1, K, col ? K[col] : null));
    const drumAt = (id, fr, u0, u1, wz, r, col) => F.at(id, fr, [u0 - 0.02, u1 + 0.05, 0, r * 2.1, wz - r * 1.05, wz + r * 1.05], (g, K) => drum(g.mid, g.fine, u0, u1, r, wz, r, K, col ? K[col] : null));
    const toolAt = (id, fr, kind, u0, u1, wz) => F.at(id, fr, [Math.min(u0, u1), Math.max(u0, u1), 0, 0.08, wz - 0.12, wz + 0.13], (g, K) => tool(g.near, g.fine, kind, u0, u1, wz, K));
    const cableAt = (id, fr, u0, u1, wz) => F.at(id, fr, [u0 - 0.06, u1 + 0.06, 0, 0.08, wz - 0.07, wz + 0.07], (g, K) => cable(g.near, g.fine, u0, u1, wz, 0.03, K));
    const linksAt = (id, fr, u0, n, a, wd, wz) => F.at(id, fr, [u0, u0 + n * a, 0, 0.08, wz - wd / 2, wz + wd / 2], (g, K) => spareLinks(g.near, g.fine, u0, n, a, wd, wz, K));
    const eyeAt = (id, fr, u, wz, yaw = 0) => F.at(id, fr, [u - 0.07, u + 0.07, 0, 0.09, wz - 0.07, wz + 0.07], (g, K) => eye(g.fine, u, wz, 0.05, K, yaw));
    const hookAt = (id, fr, u, wz, sz = 0.11) => F.at(id, fr, [u - sz, u + sz, 0, sz, wz - sz * 0.6, wz + sz * 0.6], (g, K) => hook(g.near, u, wz, sz, K));
    // a headlight on a bracket in front of a point of the glacis (part space), with or without its guard
    const lampAt = (id, x, y, z, r, guard, pair) => {
      const zs = pair ? [z - r * 1.4, z + r * 1.4] : [z];
      F.fit(id, [x - r * 1.6, x + r * 1.5, y - r * 1.6, y + r * 1.6, Math.min(...zs) - r * 1.4, Math.max(...zs) + r * 1.4], (g, K) => {
        for (const zz of zs) lamp(g.near, g.fine, x, y, zz, r, K, guard);
        g.near.box(x - r * 1.6, x - r * 0.9, y - r * 1.3, y - r * 0.9, Math.min(...zs) - r * 0.4, Math.max(...zs) + r * 0.4, K.Pd); // its bracket
      });
    };
    // a point on the glacis (u up it, wz across) lifted off it by lift along its normal
    const onG = (u, lift = 0) => [gl.A[0] + gl.U[0] * u + gl.V[0] * lift, gl.A[1] + gl.U[1] * u + gl.V[1] * lift];
    // exhaust pipes out of the back plate (part space: y at the pipe's root, z across), angled down by dip
    const exhaustAt = (id, y, z, r, len, dip, o = {}) => F.fit(id, [-w / 2 - len - r, -w / 2 + 0.02, y - len * Math.sin(dip) - r * 1.6, y + r * 1.6, z - r * 1.8, z + r * 1.8], (g, K) => {
      const x0 = -w / 2, x1 = x0 - len * Math.cos(dip), y1 = y - len * Math.sin(dip);
      if (o.cover) g.mid.box(x0 - len * 0.55, x0, y - r * 1.55, y + r * 1.55, z - r * 1.6, z + r * 1.6, K.P); // an armoured cover
      g.mid.cyl([x0 + 0.02, y, z], [x1, y1, z], r, r * 0.96, K.soot, { seg: 12, smooth: true, caps: [false, false] });
      g.near.cyl([x1 + 0.004, y1, z], [x1 - 0.004, y1, z], r * 0.8, r * 0.8, K.black, { seg: 12, smooth: true, caps: [false, true] });
      if (o.flange) g.fine.cyl([x0 - 0.01, y, z], [x0 - 0.045, y, z], r * 1.45, r * 1.45, K.Pd, { seg: 12 });
    });
    const muffler = (id, y, z, r, len) => F.fit(id, [-w / 2 - r * 2.4, -w / 2, y - len / 2 - 0.05, y + len / 2 + 0.12, z - r * 1.3, z + r * 1.3], (g, K) => {
      const x = -w / 2 - r * 1.15;
      g.mid.cyl([x, y - len / 2, z], [x, y + len / 2, z], r, r, K.rust, { seg: 14, smooth: true });
      g.near.cyl([x, y + len / 2, z], [x, y + len / 2 + 0.1, z], r * 0.32, r * 0.32, K.soot, { seg: 8, caps: [false, true] });
      g.near.box(x, -w / 2, y - 0.04, y + 0.04, z - 0.06, z + 0.06, K.steelD); // its bracket
      g.fine.cyl([x, y - len / 2 - 0.05, z], [x, y - len / 2, z], r * 0.5, r * 0.5, K.soot, { seg: 8 });
      for (const f of [-0.3, 0.3]) g.fine.cyl([x, y + len * f - 0.015, z], [x, y + len * f + 0.015, z], r * 1.06, r * 1.06, K.steelD, { seg: 14, caps: [false, false] });
    });
    const tailLights = (id, y, zs, red = true) => F.fit(id, [-w / 2 - 0.08, -w / 2, y - 0.06, y + 0.06, Math.min(...zs) - 0.08, Math.max(...zs) + 0.08], (g, K) => {
      for (const z of zs) { g.near.box(-w / 2 - 0.07, -w / 2, y - 0.05, y + 0.05, z - 0.07, z + 0.07, K.steelD); g.near.box(-w / 2 - 0.075, -w / 2 - 0.07, y - 0.035, y + 0.035, z - 0.05, z + 0.05, red ? K.red : K.amber); }
    });
    // ---- by era (a design of the player's, and under each look's own)
    const R = H.roof, G = H.glacis, B = H.rear;
    if (look === 't34') {
      // the driver's hatch on the glacis, left of the middle, with its two periscopes; the bow gunner's ball is a part
      rectHatch('dh', G, gl.L * 0.42, gl.L * 0.78, -0.62, -0.08, { hg: 0.05, peri: [[gl.L * 0.74, -0.5, 0], [gl.L * 0.74, -0.2, 0]] });
      lampAt('hl', onG(gl.L * 0.86, 0.12)[0], onG(gl.L * 0.86, 0.12)[1], -0.8, 0.09, false);
      linksAt('sl', G, gl.L * 0.08, 3, 0.18, 0.5, 0.38);
      for (const s of [-1, 1]) hookAt('fh' + s, H.lower || G, 0.12, s * D * 0.36);
      // the engine deck: its big louvred grille between two radiator grilles, its access hatch
      grilleAt('eg', R, deck0, deck0 + 1.0, -0.42, 0.42, 9, 0.05);
      for (const s of [-1, 1]) grilleAt('rg' + s, R, deck0 + 0.1, deck0 + 1.15, s * 0.52, s * (D / 2 - 0.12), 8, 0.04);
      rectHatch('eh', R, deck0 + 1.15, deck0 + 1.75, -0.45, 0.45, { hg: 0.035 });
      // the back plate: the transmission's round hatch, two exhausts in their covers, two smoke drums
      hatchAt('th', B, t * 0.1, 0, 0.32, { hg: 0.05, bolts: 12 });
      for (const s of [-1, 1]) exhaustAt('ex' + s, t * 0.3, s * D * 0.31, 0.065, 0.24, 0.6, { cover: true });
      for (const s of [-1, 1]) F.fit('sm' + s, [-w / 2 - 0.36, -w / 2, b + h * 0.28, b + h * 0.58, s * D * 0.18 - 0.16, s * D * 0.18 + 0.16], (g, K) => { const x = -w / 2 - 0.17, y = b + h * 0.43, z = s * D * 0.18; g.mid.cyl([x, y - 0.18, z], [x, y + 0.18, z], 0.15, 0.15, K.olive, { seg: 14, smooth: true }); g.fine.box(x + 0.1, -w / 2, y - 0.03, y + 0.03, z - 0.1, z + 0.1, K.steelD); });
      // the sides: fuel tanks (two a side, at the back), tow cables, grab rails for riders
      for (const s of [-1, 1]) {
        const S = H.side(s);
        drumAt('ft' + s + 'a', S, -w / 2 + 0.12, -w / 2 + 0.82, t - h * 0.3, 0.17);
        drumAt('ft' + s + 'b', S, -w / 2 + 0.92, -w / 2 + 1.62, t - h * 0.3, 0.17);
        cableAt('tc' + s, S, -0.3, H.front(t - h * 0.25) - 0.25, t - h * 0.22);
        F.at('gr' + s, S, [-0.2, 1.0, 0, 0.06, t - 0.12, t - 0.02], (g, K) => { for (let i = 0; i < 4; i++) { const u = -0.15 + i * 0.32; g.fine.rod([u, 0, t - 0.09], [u, 0.05, t - 0.09], 0.01, K.Pd, 4); g.fine.rod([u, 0.05, t - 0.09], [u + 0.2, 0.05, t - 0.09], 0.01, K.Pd, 4); g.fine.rod([u + 0.2, 0.05, t - 0.09], [u + 0.2, 0, t - 0.09], 0.01, K.Pd, 4); } });
      }
    } else if (look === 'm4') {
      // the driver's and co-driver's hatches raised in hoods at the top of the steep glacis (the turret ring leaves the roof no
      // room), a periscope ahead of each, the ventilator between them; the glacis' lifting eyes
      for (const s of [-1, 1]) hatchAt('dh' + s, G, gl.L * 0.86, s * 0.5, 0.23, { hg: 0.13, bolts: 8 }); // (raised: the hood)
      for (const s of [-1, 1]) periAt('dp' + s, G, gl.L * 0.74, s * 0.5, 0.05);
      F.at('vt', G, [gl.L * 0.78, gl.L * 0.98, 0, 0.12, -0.12, 0.12], (g, K) => { g.near.frame([gl.L * 0.88, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]); g.near.lathe([[0.1, 0], [0.095, 0.05], [0.055, 0.1], [0.001, 0.11]], K.P, { seg: 14 }); g.near.frame(); });
      for (const s of [-1, 1]) lampAt('hl' + s, onG(gl.L * 0.2, 0.1)[0], onG(gl.L * 0.2, 0.1)[1], s * (D / 2 - 0.2), 0.08, true);
      for (const s of [-1, 1]) eyeAt('le' + s, G, gl.L * 0.5, s * D * 0.42);
      for (const s of [-1, 1]) hookAt('fh' + s, H.lower || G, 0.1, s * D * 0.34);
      // the transmission cover's bolts (fine) along the nose
      F.at('nb', H.lower || G, [0, (H.lower || gl).L, 0, 0.02, -D / 2, D / 2], (g, K) => { const L0 = (H.lower || gl).L; for (const u of [L0 * 0.15, L0 * 0.85]) for (let i = 0; i < 12; i++) { const wz = -D / 2 + 0.12 + ((D - 0.24) * i) / 11; g.fine.cyl([u, 0, wz], [u, 0.018, wz], 0.018, 0.018, K.Pd, { seg: 6 }); } });
      // the engine deck: two grille doors, fuel caps, the tools (an axe, a shovel, a crowbar, a mattock)
      grilleAt('eg', R, deck0, deck0 + 0.7, -0.75, 0.75, 8, 0.045);
      for (const s of [-1, 1]) F.at('fc' + s, R, [deck0 + 0.85, deck0 + 1.0, 0, 0.04, s * 0.78 - 0.08, s * 0.78 + 0.08], (g, K) => g.near.cyl([deck0 + 0.92, 0, s * 0.78], [deck0 + 0.92, 0.035, s * 0.78], 0.07, 0.07, K.Pd, { seg: 10 }));
      rectHatch('eh', R, deck0 + 0.8, deck0 + 1.4, -0.42, 0.42, { hg: 0.03 });
      toolAt('t1', R, 'shovel', deck0 + 0.1, deck0 + 1.15, -D / 2 + 0.16);
      toolAt('t2', R, 'axe', deck0 + 1.2, deck0 + 1.95, -D / 2 + 0.16);
      toolAt('t3', R, 'bar', deck0 + 0.1, deck0 + 1.5, D / 2 - 0.14);
      toolAt('t4', R, 'hammer', deck0 + 1.55, deck0 + 2.3, D / 2 - 0.16);
      // the back: the exhaust's deflector, tail lights, tow pintle
      F.fit('ed', [-w / 2 - 0.3, -w / 2, b + h * 0.25, t - 0.05, -D * 0.4, D * 0.4], (g, K) => { g.mid.slab([[-w / 2, t - 0.08], [-w / 2, t - 0.28], [-w / 2 - 0.28, b + h * 0.3], [-w / 2 - 0.22, b + h * 0.25]].reverse(), -D * 0.38, D * 0.38, K.P); g.near.box(-w / 2 - 0.05, -w / 2, b + h * 0.28, t - 0.1, -D * 0.4, -D * 0.38, K.Pd); g.near.box(-w / 2 - 0.05, -w / 2, b + h * 0.28, t - 0.1, D * 0.38, D * 0.4, K.Pd); });
      tailLights('tl', t - 0.12, [-D / 2 + 0.15, D / 2 - 0.15]);
      F.fit('tp', [-w / 2 - 0.2, -w / 2, b + 0.05, b + 0.25, -0.12, 0.12], (g, K) => { g.near.box(-w / 2 - 0.12, -w / 2, b + 0.08, b + 0.22, -0.1, 0.1, K.steelD); g.near.cyl([-w / 2 - 0.16, b + 0.15, -0.08], [-w / 2 - 0.16, b + 0.15, 0.08], 0.05, 0.05, K.steelD, { seg: 8 }); });
      for (const s of [-1, 1]) { const S = H.side(s); cableAt('tc' + s, S, -w / 2 + 0.4, 0.8, t - h * 0.2); }
    } else if (look === 'tiger') {
      // the near-upright front plate: the driver's visor and his two periscopes, the bow gun is a part; the Bosch lamp
      F.at('dv', G, [gl.L * 0.35, gl.L * 0.85, 0, 0.12, -0.75, -0.25], (g, K) => { g.near.box(gl.L * 0.45, gl.L * 0.72, 0, 0.09, -0.72, -0.28, K.P); g.near.box(gl.L * 0.55, gl.L * 0.6, 0.09, 0.1, -0.66, -0.34, K.black); g.fine.box(gl.L * 0.42, gl.L * 0.45, 0, 0.11, -0.74, -0.26, K.Pd); });
      lampAt('hl', onG(gl.L * 0.96, 0.12)[0], t + 0.05, -0.25, 0.09, false);
      for (const s of [-1, 1]) hatchAt('dh' + s, R, H.gx - 0.55, s * 0.62, 0.28, { hg: 0.055, bolts: 8 });
      for (const s of [-1, 1]) periAt('dp' + s, R, H.gx - 0.18, s * 0.62, 0.06);
      for (const s of [-1, 1]) hookAt('fh' + s, H.lower || G, 0.12, s * D * 0.4, 0.13);
      // the engine deck: four grilles round the engine's hatch, the snorkel's cap; the back: two big mufflers, the cooling vents
      for (const s of [-1, 1]) { grilleAt('rg' + s + 'a', R, deck0, deck0 + 0.85, s * 0.42, s * (D / 2 - 0.15), 7); grilleAt('rg' + s + 'b', R, deck0 + 0.95, deck0 + 1.75, s * 0.42, s * (D / 2 - 0.15), 7); }
      rectHatch('eh', R, deck0 + 0.2, deck0 + 1.6, -0.32, 0.32, { hg: 0.035 });
      for (const s of [-1, 1]) muffler('mu' + s, t - h * 0.3, s * D * 0.3, 0.16, 0.7);
      for (const s of [-1, 1]) hookAt('rh' + s, B, b + 0.15, s * D * 0.38, 0.13);
      // the sides: the long tow cable, the track-cleaning tools, the jack's block
      for (const s of [-1, 1]) {
        const S = H.side(s);
        cableAt('tc' + s, S, -w / 2 + 0.3, H.front(t - h * 0.18) - 0.3, t - h * 0.16);
        toolAt('ts' + s, S, s > 0 ? 'shovel' : 'axe', -w / 2 + 0.4, -w / 2 + 1.4, t - h * 0.38);
        toolAt('tb' + s, S, 'bar', 0.2, 1.9, t - h * 0.38);
      }
    } else if (look === 'stug') {
      // the casemate's roof: the commander's scissors periscope and hatches, the loader's MG shield; vents; the driver's visor
      F.at('dv', G, [gl.L * 0.3, gl.L * 0.7, 0, 0.12, 0.25, 0.75], (g, K) => { g.near.box(gl.L * 0.38, gl.L * 0.62, 0, 0.09, 0.3, 0.7, K.P); g.near.box(gl.L * 0.47, gl.L * 0.51, 0.09, 0.1, 0.36, 0.64, K.black); });
      for (const s of [-1, 1]) rectHatch('ch' + s, R, H.gx - 1.5, H.gx - 0.85, s > 0 ? 0.08 : -0.85, s > 0 ? 0.85 : -0.08, { hg: 0.03 });
      F.at('sp', R, [H.gx - 1.3, H.gx - 1.1, 0, 0.45, -0.6, -0.4], (g, K) => { g.near.cyl([H.gx - 1.2, 0, -0.5], [H.gx - 1.2, 0.36, -0.5], 0.035, 0.035, K.steelD, { seg: 8 }); for (const s of [-1, 1]) g.near.cyl([H.gx - 1.2, 0.36, -0.5], [H.gx - 1.2 + 0.08, 0.44, -0.5 + s * 0.1], 0.025, 0.02, K.steelD, { seg: 6 }); });
      F.at('ms', R, [H.gx - 1.7, H.gx - 1.4, 0, 0.42, 0.05, 0.75], (g, K) => g.near.box(H.gx - 1.48, H.gx - 1.44, 0, 0.4, 0.1, 0.7, K.P));
      for (const s of [-1, 1]) F.at('vt' + s, R, [H.gx - 2.1, H.gx - 1.8, 0, 0.1, s * 0.5 - 0.15, s * 0.5 + 0.15], (g, K) => { g.near.frame([H.gx - 1.95, t, s * 0.5], [1, 0, 0], [0, 1, 0], [0, 0, 1]); g.near.lathe([[0.13, 0], [0.12, 0.05], [0.06, 0.09], [0.001, 0.1]], K.P, { seg: 12 }); g.near.frame(); });
      grilleAt('eg', R, deck0, deck0 + 1.1, -0.85, 0.85, 10, 0.04);
      for (const s of [-1, 1]) exhaustAt('ex' + s, t - h * 0.35, s * D * 0.28, 0.07, 0.18, 0.3, { flange: true });
      tailLights('tl', t - 0.15, [-D / 2 + 0.2]);
      for (const s of [-1, 1]) { const S = H.side(s); toolAt('ts' + s, S, 'shovel', -w / 2 + 0.3, -w / 2 + 1.3, t - h * 0.2); cableAt('tc' + s, S, -w / 2 + 1.4, 1.5, t - h * 0.14); }
    } else if (look === 'm18' || look === 'shilka') {
      const so = look === 'shilka';
      // the driver's hatch (left) and the co-driver's (right of the middle on the M18), periscopes ahead of them
      for (const s of so ? [-1] : [-1, 1]) { hatchAt('dh' + s, R, H.gx - 0.38, s * 0.42, 0.24, { hg: 0.04 }); periAt('dp' + s, R, H.gx - 0.1, s * 0.42, 0.055); }
      if (so) for (const s of [-1, 1]) lampAt('hl' + s, onG(gl.L * 0.82, 0.1)[0], onG(gl.L * 0.82, 0.1)[1], s * (D / 2 - 0.2), 0.075, true);
      else for (const s of [-1, 1]) lampAt('hl' + s, onG(gl.L * 0.25, 0.1)[0], onG(gl.L * 0.25, 0.1)[1], s * (D / 2 - 0.18), 0.07, true);
      for (const s of [-1, 1]) hookAt('fh' + s, H.lower || G, 0.08, s * D * 0.34, 0.09);
      grilleAt('eg', R, deck0, deck0 + 0.95, -0.62, 0.62, 9, 0.04);
      if (so) for (const s of [-1, 1]) grilleAt('sg' + s, H.side(s), -w / 2 + 0.2, -w / 2 + 0.9, t - 0.38, t - 0.08, 5, 0.03);
      rectHatch('eh', R, deck0 + 1.0, deck0 + 1.45, -0.5, 0.5, { hg: 0.03 });
      tailLights('tl', t - 0.12, [-D / 2 + 0.15, D / 2 - 0.15]);
      for (const s of [-1, 1]) { const S = H.side(s); toolAt('ts' + s, S, s > 0 ? 'shovel' : 'axe', -w / 2 + 0.25, -w / 2 + 1.1, t - h * 0.22); cableAt('tc' + s, S, -w / 2 + 1.25, 1.2, t - h * 0.16); }
    } else if (look === 'leo1' || look === 'gepard') {
      // the driver's hatch at the roof's front right, its periscopes; the headlight clusters in their guards at the corners
      hatchAt('dh', R, H.gx - 0.45, -0.55, 0.26, { hg: 0.04 });
      for (let i = 0; i < 3; i++) periAt('dp' + i, R, H.gx - 0.12, -0.55 + (i - 1) * 0.15, 0.05);
      for (const s of [-1, 1]) lampAt('hl' + s, onG(gl.L * 0.9, 0.12)[0], onG(gl.L * 0.9, 0.12)[1] + 0.04, s * (D / 2 - 0.16), 0.065, true, true);
      for (const s of [-1, 1]) hookAt('fh' + s, H.lower || G, 0.1, s * D * 0.36, 0.1);
      // a long engine deck of grilles, and its louvres at the back corners; the tow cables across the back plate
      for (let i = 0; i < 2; i++) grilleAt('eg' + i, R, deck0 + i * 0.85, deck0 + i * 0.85 + 0.75, -0.85, 0.85, 8, 0.04);
      for (const s of [-1, 1]) grilleAt('xg' + s, B, t * 0.0, t - 0.06, s * 0.35, s * (D / 2 - 0.12), 6, 0.04);
      F.at('rc', B, [b + 0.15, b + 0.35, 0, 0.08, -D * 0.4, D * 0.4], (g, K) => { cable(g.near, g.fine, -D * 0.38, D * 0.38, 0, 0.03, K); });
      tailLights('tl', t - 0.1, [-D / 2 + 0.1, D / 2 - 0.1]);
      for (const s of [-1, 1]) { const S = H.side(s); toolAt('ts' + s, S, 'shovel', -w / 2 + 0.3, -w / 2 + 1.2, t - h * 0.18); }
    } else if (look === 't72') {
      // the glacis' splash board (a V of plate), the driver's hatch in the middle of the roof's front with his periscope, the lamps (left, guarded)
      // (the splash board: a V of plate up the glacis)
      F.at('sv', G, [gl.L * 0.45, gl.L * 0.72, 0, 0.1, -D * 0.46, D * 0.46], (g, K) => { for (const s of [-1, 1]) { const a = [gl.L * 0.68, 0, 0], c = [gl.L * 0.48, 0, s * D * 0.45]; g.near.cyl([a[0], 0.04, 0], [c[0], 0.04, c[2]], 0.045, 0.045, K.P, { seg: 4, phase: Math.PI / 4 }); } });
      hatchAt('dh', R, H.gx - 0.3, 0, 0.27, { hg: 0.04 });
      periAt('dp', R, H.gx + 0.02, 0, 0.07);
      lampAt('hl', onG(gl.L * 0.05, 0.15)[0] - 0.1, H.lower ? onG(0, 0)[1] + 0.25 : t - 0.1, -D / 2 + 0.2, 0.08, true, true);
      F.at('db', H.lower || G, [0, 0.3, 0, 0.16, -D * 0.46, D * 0.46], (g, K) => { g.mid.box(0.02, 0.24, 0, 0.06, -D * 0.46, D * 0.46, K.P); g.near.box(0, 0.04, 0, 0.15, -D * 0.46, D * 0.46, K.steelD); }); // the dozer blade
      for (const s of [-1, 1]) hookAt('fh' + s, G, 0.1, s * D * 0.36, 0.11);
      // the deck's grilles, the snorkel's stowed tube; at the back the unditching beam and two fuel drums
      for (const s of [-1, 1]) grilleAt('eg' + s, R, deck0 + 0.2, deck0 + 1.35, s * 0.12, s * 0.95, 9, 0.04);
      F.fit('ub', [-w / 2 - 0.28, -w / 2 + 0.05, t - 0.05, t + 0.25, -D * 0.5, D * 0.5], (g, K) => { g.mid.cyl([-w / 2 - 0.12, t + 0.1, -D * 0.49], [-w / 2 - 0.12, t + 0.1, D * 0.49], 0.12, 0.12, K.wood, { seg: 10, smooth: true }); for (const s of [-1, 1]) g.near.box(-w / 2 - 0.26, -w / 2 + 0.03, t - 0.02, t + 0.24, s * D * 0.3 - 0.02, s * D * 0.3 + 0.02, K.steelD); });
      for (const s of [-1, 1]) F.fit('rd' + s, [-w / 2 - 0.65, -w / 2, b + h * 0.2, b + h * 0.2 + 0.6, s * D * 0.28 - 0.31, s * D * 0.28 + 0.31], (g, K) => { const x = -w / 2 - 0.32, y = b + h * 0.2, z = s * D * 0.28; g.mid.cyl([x, y, z], [x, y + 0.58, z], 0.29, 0.29, K.fuel, { seg: 16, smooth: true }); for (const f of [0.15, 0.85]) g.near.cyl([x, y + 0.58 * f - 0.015, z], [x, y + 0.58 * f + 0.015, z], 0.3, 0.3, k(K.fuel, 0.85), { seg: 16, smooth: true, caps: [false, false] }); g.near.box(-w / 2 - 0.04, -w / 2, y, y + 0.58, z - 0.2, z + 0.2, K.steelD); });
      for (const s of [-1, 1]) { const S = H.side(s); cableAt('tc' + s, S, -w / 2 + 0.4, 1.8, t - h * 0.2); }
    } else if (look === 'm1') {
      // the driver's hatch in the middle of the roof's front with its three periscopes; the guarded light clusters on the corners
      hatchAt('dh', R, H.gx - 0.42, 0, 0.32, { hg: 0.035 });
      for (let i = 0; i < 3; i++) periAt('dp' + i, R, H.gx - 0.08, (i - 1) * 0.16, 0.055, (i - 1) * 0.35);
      for (const s of [-1, 1]) F.fit('lc' + s, [H.gx - 0.25, H.gx + 0.05, t, t + 0.2, s * (D / 2 - 0.05) - 0.16, s * (D / 2 - 0.05) + 0.16], (g, K) => { const x = H.gx - 0.12, z = s * (D / 2 - 0.12); g.near.box(x - 0.1, x + 0.1, t, t + 0.12, z - 0.12, z + 0.12, K.Pd); for (const zz of [z - 0.06, z + 0.06]) lamp(g.near, null, x + 0.1, t + 0.07, zz, 0.04, K, false); g.fine.box(x - 0.12, x + 0.14, t + 0.16, t + 0.18, z - 0.14, z + 0.14, K.Pd); for (const zz of [z - 0.13, z + 0.13]) g.fine.box(x + 0.12, x + 0.14, t, t + 0.18, zz - 0.01, zz + 0.01, K.Pd); });
      for (const s of [-1, 1]) hookAt('fh' + s, H.lower || G, (H.lower || gl).L * 0.75, s * D * 0.36, 0.12);
      // the engine deck: its grilles, the turbine's big exhaust grille across the back plate, its tail light clusters
      for (const s of [-1, 1]) grilleAt('eg' + s, R, deck0, deck0 + 1.5, s * 0.08, s * 0.95, 11, 0.035);
      rectHatch('eh', R, deck0 + 1.55, deck0 + 2.05, -0.9, 0.9, { hg: 0.025 });
      F.at('xg', B, [b + h * 0.35, t - 0.06, 0, 0.06, -D * 0.38, D * 0.38], (g, K) => grille(g.mid, g.fine, b + h * 0.38, t - 0.1, -D * 0.36, D * 0.36, 14, 0.05, K));
      tailLights('tl', t - 0.12, [-D / 2 + 0.12, D / 2 - 0.12], false);
      for (const s of [-1, 1]) hookAt('rh' + s, B, b + 0.15, s * D * 0.36, 0.12);
    } else if (look === 'bmp2') {
      // the ribbed splash board on the glacis, the driver's hatch (left front) with his periscopes, the engine grilles (right
      // front), the commander's hatch behind the driver; the four troop hatches; the firing ports; the two big rear doors
      F.at('sb', G, [gl.L * 0.18, gl.L * 0.3, 0, 0.12, -D * 0.46, D * 0.46], (g, K) => { g.near.box(gl.L * 0.18, gl.L * 0.21, 0, 0.11, -D * 0.46, D * 0.46, K.P); for (let i = 0; i < 9; i++) { const wz = -D * 0.42 + ((D * 0.84) * i) / 8; g.near.box(gl.L * 0.18, gl.L * 0.29, 0, 0.025, wz - 0.018, wz + 0.018, K.P); } });
      F.at('rb', G, [gl.L * 0.3, gl.L * 0.95, 0, 0.03, -D * 0.46, D * 0.46], (g, K) => { for (let i = 0; i < 7; i++) { const u = gl.L * (0.34 + i * 0.09); g.fine.box(u - 0.015, u + 0.015, 0, 0.025, -D * 0.42, D * 0.42, K.P); } });
      hatchAt('dh', R, H.gx - 0.3, -0.62, 0.24, { hg: 0.04 }); for (let i = 0; i < 3; i++) periAt('dp' + i, R, H.gx - 0.05, -0.62 + (i - 1) * 0.13, 0.045);
      hatchAt('ch', R, H.gx - 0.9, -0.62, 0.24, { hg: 0.04 });
      grilleAt('eg', R, H.gx - 1.4, H.gx - 0.2, 0.15, 0.95, 9, 0.04);
      for (const s of [-1, 1]) for (const i of [0, 1]) rectHatch('rh' + s + i, R, deck0 + 0.15 + i * 0.75, deck0 + 0.8 + i * 0.75, s > 0 ? 0.1 : -0.85, s > 0 ? 0.85 : -0.1, { hg: 0.03 });
      for (const s of [-1, 1]) for (let i = 0; i < 3; i++) F.at('fp' + s + i, H.side(s), [-w / 2 + 0.6 + i * 0.75 - 0.08, -w / 2 + 0.6 + i * 0.75 + 0.08, 0, 0.05, t - 0.4, t - 0.24], (g, K) => { const u = -w / 2 + 0.6 + i * 0.75; g.near.cyl([u, 0, t - 0.32], [u, 0.045, t - 0.32], 0.07, 0.065, K.Pd, { seg: 10 }); g.fine.cyl([u, 0.04, t - 0.32], [u, 0.05, t - 0.32], 0.035, 0.035, K.black, { seg: 8, caps: [false, true] }); });
      for (const s of [-1, 1]) F.fit('rd' + s, [-w / 2 - 0.12, -w / 2, b + 0.15, t - 0.1, s > 0 ? 0.05 : -D * 0.42, s > 0 ? D * 0.42 : -0.05], (g, K) => { const z0 = s > 0 ? 0.06 : -D * 0.4, z1 = s > 0 ? D * 0.4 : -0.06; g.mid.box(-w / 2 - 0.1, -w / 2, b + 0.18, t - 0.12, z0, z1, K.P); g.fine.box(-w / 2 - 0.12, -w / 2 - 0.1, b + h * 0.5, b + h * 0.5 + 0.12, s > 0 ? z0 + 0.06 : z1 - 0.1, s > 0 ? z0 + 0.1 : z1 - 0.06, K.steelD); g.near.cyl([-w / 2 - 0.1, t - 0.4, (z0 + z1) / 2], [-w / 2 - 0.13, t - 0.4, (z0 + z1) / 2], 0.06, 0.06, K.Pd, { seg: 8 }); });
      for (const s of [-1, 1]) lampAt('hl' + s, onG(gl.L * 0.97, 0.09)[0], onG(gl.L * 0.97, 0.09)[1] + 0.05, s * (D / 2 - 0.22), 0.065, true);
      for (const s of [-1, 1]) hookAt('fh' + s, H.lower || G, 0.08, s * D * 0.36, 0.1);
    } else if (look === 'puma' || look === 'brdm' || look === 'osa' || look === 'grad') {
      // a wheeled hull: the front's vision ports (or a cab's windscreen), its hatches, the engine deck at the back, its doors
      const cab = look === 'grad';
      if (cab) { // the cab: a windscreen of two panes in the glacis, a door either side with its window
        F.at('ws', G, [gl.L * 0.35, gl.L * 0.92, 0, 0.02, -D * 0.44, D * 0.44], (g, K) => { for (const s of [-1, 1]) g.near.box(gl.L * 0.38, gl.L * 0.9, 0, 0.01, s > 0 ? 0.04 : -D * 0.42, s > 0 ? D * 0.42 : -0.04, K.glass); g.fine.box(gl.L * 0.36, gl.L * 0.92, 0, 0.015, -0.04, 0.04, K.P); });
        for (const s of [-1, 1]) F.at('cd' + s, H.side(s), [H.gx - 1.4, H.gx - 0.2, 0, 0.03, b + h * 0.3, t - 0.05], (g, K) => { g.near.box(H.gx - 1.3, H.gx - 0.3, 0, 0.012, b + h * 0.35, t - 0.1, k(K.P, 0.96)); g.near.box(H.gx - 1.15, H.gx - 0.45, 0.012, 0.018, t - h * 0.35, t - 0.16, K.glass); g.fine.box(H.gx - 0.55, H.gx - 0.4, 0.012, 0.03, b + h * 0.58, b + h * 0.62, K.steelD); });
      } else { // armoured vision ports with their shutters raised
        for (const s of [-1, 1]) F.at('vp' + s, G, [gl.L * 0.4, gl.L * 0.85, 0, 0.18, s > 0 ? 0.08 : -D * 0.42, s > 0 ? D * 0.42 : -0.08], (g, K) => { const w0 = s > 0 ? 0.12 : -D * 0.38, w1 = s > 0 ? D * 0.38 : -0.12; g.near.box(gl.L * 0.48, gl.L * 0.75, 0, 0.012, w0, w1, K.glass); g.near.slab([[gl.L * 0.76, 0], [gl.L * 0.79, 0], [gl.L * 0.9, 0.16], [gl.L * 0.87, 0.16]], w0 - 0.02, w1 + 0.02, K.P); });
        for (const s of [-1, 1]) F.at('sv' + s, H.side(s), [H.gx - 0.9, H.gx - 0.6, 0, 0.04, t - 0.32, t - 0.18], (g, K) => { g.near.box(H.gx - 0.88, H.gx - 0.62, 0, 0.03, t - 0.3, t - 0.2, K.P); g.fine.box(H.gx - 0.82, H.gx - 0.68, 0.03, 0.035, t - 0.27, t - 0.23, K.black); });
        for (const s of [-1, 1]) hatchAt('fh' + s, R, H.gx - 0.45, s * 0.5, 0.25, { hg: 0.04 });
      }
      for (const s of [-1, 1]) lampAt('hl' + s, onG(gl.L * 0.12, 0.08)[0], onG(gl.L * 0.12, 0.08)[1] + 0.05, s * (D / 2 - 0.2), 0.07, true);
      for (const s of [-1, 1]) hookAt('th' + s, H.lower || G, 0.08, s * D * 0.34, 0.1);
      grilleAt('eg', R, deck0, deck0 + 1.2, -0.85, 0.85, 11, 0.04);
      if (look === 'brdm' || look === 'osa') F.fit('wj', [-w / 2 - 0.12, -w / 2, b + h * 0.15, b + h * 0.15 + 0.5, -0.3, 0.3], (g, K) => { g.near.box(-w / 2 - 0.1, -w / 2, b + h * 0.18, b + h * 0.18 + 0.44, -0.25, 0.25, K.Pd); g.fine.cyl([-w / 2 - 0.1, b + h * 0.18 + 0.22, 0], [-w / 2 - 0.105, b + h * 0.18 + 0.22, 0], 0.16, 0.16, K.black, { seg: 14, caps: [false, true] }); });
      if (look === 'puma') for (const s of [-1, 1]) binAt('sb' + s, H.side(s), -0.6, 0.9, 0.18, t - h * 0.45, t - h * 0.12);
      tailLights('tl', t - 0.12, [-D / 2 + 0.15, D / 2 - 0.15]);
      for (const s of [-1, 1]) { const S = H.side(s); toolAt('ts' + s, S, s > 0 ? 'shovel' : 'axe', -w / 2 + 0.3, -w / 2 + 1.2, t - h * 0.2); }
    } else { // a design of the player's: by its era and style
      const modern = era === 'modern', ww2 = era === 'ww2';
      hatchAt('dh', R, H.gx - 0.4, modern ? 0 : -D * 0.22, 0.25, { hg: 0.04 });
      periAt('dp', R, H.gx - 0.1, modern ? 0 : -D * 0.22, 0.055);
      for (const s of [-1, 1]) lampAt('hl' + s, onG(gl.L * 0.5, 0.1)[0], onG(gl.L * 0.5, 0.1)[1], s * (D / 2 - 0.2), 0.075, !ww2);
      for (const s of [-1, 1]) hookAt('fh' + s, H.lower || G, 0.1, s * D * 0.35, 0.1);
      grilleAt('eg', R, deck0, deck0 + Math.min(1.2, w * 0.2), -D * 0.38, D * 0.38, 9, 0.04);
      if (d.style !== 'composite') for (const s of [-1, 1]) exhaustAt('ex' + s, t - h * 0.32, s * D * 0.3, 0.08, 0.2, 0.25, { flange: true });
      tailLights('tl', t - 0.12, [-D / 2 + 0.15, D / 2 - 0.15]);
      for (const s of [-1, 1]) { const S = H.side(s); toolAt('ts' + s, S, 'shovel', -w / 2 + 0.3, -w / 2 + 1.2, t - h * 0.2); cableAt('tc' + s, S, -w / 2 + 1.3, Math.min(1.5, H.front(t - h * 0.2) - 0.3), t - h * 0.15); }
    }
    // lifting eyes at the roof's corners, every hull
    for (const s of [-1, 1]) { eyeAt('lr' + s, R, -w / 2 + 0.18, s * (D / 2 - 0.15)); eyeAt('lf' + s, R, H.gx - 0.14, s * (D / 2 - 0.14)); }
    return F;
  }
  RECIPE.thull = { look: true, fits: hullFits, build: buildPlated };
  // a hull's or plate turret's model: its prism (the hit shape) in the bare texture, and its fittings
  function buildPlated(d, S, c) {
    const K = colours(S), g = builders(S), fits = RECIPE[d.shape].fits(d, c || { look: '', side: 1 });
    dress(fits, c, g, K);
    if (RECIPE[d.shape].extra) RECIPE[d.shape].extra(d, c || { look: '' }, g, K);
    const open = d.armour && d.armour.open;
    return node([[TM().plated(d), open ? 'plate2B' : 'plateB'], ...pieces(g)]);
  }

  // ================================================================= turrets
  // A plate turret is its prism (plated), a cast one its lathe (the outline turned: latheGeo), both in the bare texture;
  // the roof's fittings stand where the 2D art has them (GV_ROOF: cupolas, hatches, vents, periscopes and sights), seated on
  // the roof (a cast roof's height at their place: castTop), and each look adds its own (stowage, rails, ports, lamps).
  function castProfile(d) { // [[R, y], ...] up the cast turret's wall (gvCastShape, as gvCastPath draws it)
    const w = d.w, h = d.h, b = -h / 2, t = h / 2, [s0, k0, top] = gvCastShape(d), P = [[w / 2, b], [w / 2, b + h * s0]];
    const B = (a, c, e, f, u) => (1 - u) ** 3 * a + 3 * (1 - u) ** 2 * u * c + 3 * (1 - u) * u * u * e + u ** 3 * f;
    for (let i = 1; i <= 24; i++) { const u = i / 24; P.push([B(w / 2, w / 2, w * (top + 0.08), w * top, u), B(b + h * s0, b + h * k0, t, t, u)]); }
    return P;
  }
  function castTop(d, rho) { // the roof's height at distance rho from the axis
    const P = castProfile(d);
    if (rho <= P[P.length - 1][0]) return d.h / 2;
    for (let i = P.length - 1; i > 0; i--) { const A = P[i], B = P[i - 1]; if (rho >= A[0] && rho <= B[0]) return A[1] + ((B[1] - A[1]) * (rho - A[0])) / (B[0] - A[0] || 1); }
    return P[1][1];
  }
  const castR = (d, y) => { const P = castProfile(d); for (let i = 1; i < P.length; i++) if (y <= P[i][1]) { const A = P[i - 1], B = P[i]; return A[0] + ((B[0] - A[0]) * (y - A[1])) / (B[1] - A[1] || 1); } return P[P.length - 1][0]; };
  function turretFits(d, c) {
    const F = list(), look = (c && c.look) || '', era = eraOf(d, look), cast = d.shape === 'tcast', w = d.w, h = d.h, D = d.depth || w, t = h / 2, b = -h / 2;
    const Pp = cast ? null : (d.outline || BOX_OUTLINE).map(([fx, fy]) => [fx * w, fy * h]);
    const xr = cast ? 0 : Math.max(...Pp.filter((q) => q[1] >= t - 1e-6).map((q) => q[0])), xl = cast ? 0 : Math.min(...Pp.filter((q) => q[1] >= t - 1e-6).map((q) => q[0]));
    // the seat at (x, z): the roof's height there, and how far a fitting's foot must reach down to meet a sloping roof
    const seat = (x, z, r) => { if (!cast) return [t, 0.01]; const q = Math.hypot(x, z), y = castTop(d, q); return [y, Math.max(0.01, y - castTop(d, q + r))]; };
    const roofAt = (id, x, z, r, hg, f) => { const [y, dn] = seat(x, z, r); F.fit(id, [x - r * 1.25, x + r * 1.25, y - dn, y + hg, z - r * 1.25, z + r * 1.25], (g, K) => { g.at([x, y, z], [1, 0, 0], [0, 1, 0], [0, 0, 1]); f(g, K, dn); g.at(); }); };
    const ww2 = era === 'ww2', modern = era === 'modern';
    // ---- the roof's fittings from GV_ROOF
    for (const [kd, fx, fz, sz, hg] of GV_ROOF[d.type] || []) {
      const x = fx * w, z = fz * D, id = kd[0] + Math.round(fx * 100) + '_' + Math.round(fz * 100);
      if (kd === 'cupola') roofAt(id, x, z, sz, hg + 0.08, (g, K, dn) => {
        const r = sz, H0 = hg * 0.78, n = ww2 ? (look === 'tiger' ? 7 : 5) : 6;
        g.at([x, seat(x, z, r)[0], z], [1, 0, 0], [0, 1, 0], [0, 0, 1]);
        g.mid.lathe([[r * 1.05, -dn], [r * 1.05, 0.02], [r, 0.04], [r, H0], [r * 0.9, H0 + 0.01], [0.001, H0 + 0.01]], K.P, { seg: 22, crease: 0.4 });
        for (let i = 0; i < n; i++) { const a = (i / n) * TAU + (look === 'm1' ? 0 : Math.PI / n), cx = Math.cos(a) * r, cz = Math.sin(a) * r; g.near.frame([x + cx, seat(x, z, r)[0] + H0 * 0.5, z + cz], [-Math.sin(a), 0, Math.cos(a)], [0, 1, 0], [Math.cos(a), 0, Math.sin(a)]); g.near.box(-0.05, 0.05, -H0 * 0.16, H0 * 0.16, -0.005, 0.02, K.glass); g.near.box(-0.065, 0.065, H0 * 0.16, H0 * 0.24, -0.01, 0.05, K.Pd); }
        g.at([x, seat(x, z, r)[0], z], [1, 0, 0], [0, 1, 0], [0, 0, 1]);
        hatch(g.near, g.fine, 0, 0, r * 0.84, H0 + hg * 0.24, K, { col: k(K.P, 0.95), bolts: ww2 ? 0 : 8 });
        if (modern) for (let i = 0; i < 3; i++) g.fine.box(-r * 0.3 + i * r * 0.3 - 0.015, -r * 0.3 + i * r * 0.3 + 0.015, H0 + hg * 0.24, H0 + hg * 0.24 + 0.02, -r * 0.5, r * 0.5, K.Pd);
      });
      else if (kd === 'hatch') roofAt(id, x, z, sz, hg + 0.06, (g, K, dn) => { g.mid.cyl([0, -dn, 0], [0, 0.005, 0], sz * 1.06, sz * 1.06, K.P, { seg: 18, smooth: true }); hatch(g.near, g.fine, 0, 0, sz, hg, K, { bolts: ww2 ? 0 : 6 }); if (!ww2) scope(g.near, sz * 0.55, -sz * 0.45, 0.05, 0.08 + hg, K, 0); });
      else if (kd === 'vent') roofAt(id, x, z, sz, hg + 0.02, (g, K, dn) => { g.near.lathe([[sz, -dn], [sz, 0], [sz * 0.95, hg * 0.45], [sz * 0.7, hg * 0.85], [0.001, hg]], K.P, { seg: 14, crease: 0.5 }); for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; g.fine.box(Math.cos(a) * sz * 0.8 - 0.012, Math.cos(a) * sz * 0.8 + 0.012, hg * 0.1, hg * 0.4, Math.sin(a) * sz * 0.8 - 0.012, Math.sin(a) * sz * 0.8 + 0.012, K.black); } });
      else roofAt(id, x, z, sz, hg + 0.02, (g, K, dn) => { // a periscope's or a sight's armoured box, its window forward, its doors
        g.mid.box(-sz, sz, -dn, hg, -sz * 0.8, sz * 0.8, K.P, '-y');
        g.near.box(sz, sz + 0.006, hg * 0.3, hg * 0.85, -sz * 0.6, sz * 0.6, kd === 'sight' ? K.glassL : K.glass);
        if (kd === 'sight') { for (const s of [-1, 1]) g.near.box(sz - 0.02, sz + 0.12, hg * 0.25, hg * 0.9, s * sz * 0.62, s * sz * 0.66, K.Pd); g.fine.box(-sz * 0.6, sz * 0.6, hg, hg + 0.015, -sz * 0.5, sz * 0.5, K.Pd); }
      });
    }
    // ---- rails, eyes and ports, by era
    const eyes = cast ? [[-0.38, -0.3], [-0.38, 0.3], [0.2, -0.33], [0.2, 0.33]] : [[-0.42, -0.42], [-0.42, 0.42], [0.25, -0.42], [0.25, 0.42]];
    for (const [fx, fz] of eyes) { const x = fx * w, z = fz * D; if (!cast && (x > xr - 0.1 || x < xl + 0.05)) continue; roofAt('ey' + fx + '_' + fz, x, z, 0.07, 0.09, (g, K) => eye(g.fine, 0, 0, 0.05, K, Math.atan2(z, x) + Math.PI / 2)); }
    // grab rails round the sides (a WWII or Cold War turret's: riders hold them)
    if (!modern) for (const s of [-1, 1]) {
      if (cast) { const y = b + h * 0.62, R0 = castR(d, y); F.fit('gr' + s, [-R0 - 0.08, R0 * 0.3, y - 0.05, y + 0.05, s > 0 ? 0 : -R0 - 0.08, s > 0 ? R0 + 0.08 : 0], (g, K) => { let pv = null; for (let i = 0; i <= 8; i++) { const a = s * (Math.PI * 0.42 + (i / 8) * Math.PI * 0.48), q = [Math.cos(a) * (R0 + 0.06), y, Math.sin(a) * (R0 + 0.06)]; if (pv) g.fine.rod(pv, q, 0.011, K.Pd, 5); if (i === 0 || i === 8 || i === 4) g.fine.rod([Math.cos(a) * R0 * 0.98, y, Math.sin(a) * R0 * 0.98], q, 0.009, K.Pd, 4); pv = q; } }); }
      else F.fit('gr' + s, [xl + 0.1, xr - 0.15, t - 0.25, t - 0.1, s * D / 2 - 0.08, s * D / 2 + 0.08], (g, K) => { const zz = s * (D / 2 + 0.06), y = t - 0.18; g.fine.rod([xl + 0.15, y, zz], [xr - 0.25, y, zz], 0.011, K.Pd, 5); for (const x of [xl + 0.15, (xl + xr) / 2, xr - 0.25]) g.fine.rod([x, y, s * D / 2], [x, y, zz], 0.009, K.Pd, 4); });
    }
    // ---- each look's own
    const back = cast ? -w / 2 : xl, side = (s) => FR([0, 0, (s * D) / 2], [1, 0, 0], [0, 0, s], [0, 1, 0]);
    const bustleBin = (id, x0, x1, hg, z0, z1, y0) => F.fit(id, [x0 - 0.03, x1 + 0.03, y0, y0 + hg + 0.03, z0 - 0.03, z1 + 0.03], (g, K) => { g.at([0, y0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]); bin(g.mid, g.fine, x0, x1, hg, z0, z1, K); g.at(); });
    const basket = (id, x0, x1, y0, hg, z0, z1, gear) => F.fit(id, [x0 - 0.02, x1 + 0.02, y0, y0 + hg + 0.2, z0 - 0.02, z1 + 0.02], (g, K) => {
      for (const y of [y0, y0 + hg]) { g.near.rod([x0, y, z0], [x0, y, z1], 0.018, K.Pd, 5); g.near.rod([x0, y, z0], [x1, y, z0], 0.018, K.Pd, 5); g.near.rod([x0, y, z1], [x1, y, z1], 0.018, K.Pd, 5); }
      for (const [x, z] of [[x0, z0], [x0, z1], [x0, (z0 + z1) / 2]]) g.near.rod([x, y0, z], [x, y0 + hg, z], 0.016, K.Pd, 5);
      for (let i = 1; i < 6; i++) { const z = z0 + ((z1 - z0) * i) / 6; g.fine.rod([x0, y0, z], [x0, y0 + hg, z], 0.009, K.Pd, 4); }
      g.near.box(x0 + 0.02, x1, y0 - 0.02, y0, z0, z1, K.mesh);
      if (gear) { // what's in it: a rolled tarp, a box, kit bags
        g.mid.cyl([x0 + 0.2, y0 + 0.16, z0 + 0.1], [x0 + 0.2, y0 + 0.16, z0 + (z1 - z0) * 0.55], 0.15, 0.15, K.tarp, { seg: 10, smooth: true });
        g.mid.box(x0 + 0.06, x0 + 0.42, y0, y0 + hg * 0.85, z0 + (z1 - z0) * 0.6, z1 - 0.06, K.canvasD);
        g.near.box(x0 + 0.05, x0 + 0.36, y0 + 0.3, y0 + hg + 0.12, z0 + 0.15, z0 + (z1 - z0) * 0.45, K.canvas);
      }
    });
    if (look === 't34') {
      for (const s of [-1, 1]) roofAt('rv' + s, -w * 0.3, s * D * 0.12, 0.12, 0.1, (g, K, dn) => g.near.lathe([[0.12, -dn], [0.12, 0.02], [0.1, 0.07], [0.001, 0.08]], K.P, { seg: 14 }));
      for (const s of [-1, 1]) { const y = b + h * 0.4, R0 = castR(d, y); F.fit('pp' + s, [-0.1, 0.1, y - 0.06, y + 0.06, s * R0 - 0.08, s * R0 + 0.08], (g, K) => { g.near.cyl([0, y, s * R0 * 0.96], [0, y, s * (R0 + 0.045)], 0.055, 0.05, K.Pd, { seg: 10 }); g.fine.cyl([0, y, s * (R0 + 0.04)], [0, y, s * (R0 + 0.05)], 0.022, 0.022, K.black, { seg: 8 }); }); }
    } else if (look === 'm4') {
      roofAt('lh', w * 0.05, D * 0.22, 0.26, 0.06, () => {}); // (the loader's hatch is GV_ROOF's)
      F.fit('ab', [-w / 2 - 0.05, -w / 2 + 0.25, t - 0.2, t + 0.12, -D * 0.2, -D * 0.06], (g, K) => { g.near.cyl([-w / 2 + 0.12, castTop(d, w / 2 - 0.12) - 0.04, -D * 0.13], [-w / 2 + 0.12, castTop(d, w / 2 - 0.12) + 0.08, -D * 0.13], 0.06, 0.05, K.steelD, { seg: 10 }); }); // the antenna's base
      for (const s of [1]) { const y = b + h * 0.45, R0 = castR(d, y); F.fit('pp', [-0.4, -0.2, y - 0.06, y + 0.06, s * R0 - 0.08, s * R0 + 0.08], (g, K) => g.near.cyl([-0.3, y, s * R0 * 0.96], [-0.3, y, s * (R0 + 0.04)], 0.07, 0.065, K.Pd, { seg: 10 })); }
    } else if (look === 'tiger') {
      bustleBin('rb', back - 0.62, back + 0.02, 0.45, -D * 0.33, D * 0.33, b + h * 0.3); // the stowage bin across its back
      for (const s of [-1, 1]) F.at('sl' + s, side(s), [-0.9, 0.3, 0, 0.08, b + h * 0.15, b + h * 0.55], (g, K) => { for (let i = 0; i < 4; i++) { const u = -0.85 + i * 0.29; g.near.box(u, u + 0.27, 0, 0.04, b + h * 0.18, b + h * 0.52, K.link); g.fine.box(u + 0.08, u + 0.19, 0.04, 0.07, b + h * 0.3, b + h * 0.4, K.linkW); } }); // spare links on its cheeks
      F.at('eh', side(1), [back + 0.15, back + 0.75, 0, 0.06, b + h * 0.25, b + h * 0.8], (g, K) => hatch(g.near, g.fine, back + 0.45, b + h * 0.52, 0.26, 0.05, K, { bolts: 8 })); // the escape hatch, right rear
      for (const s of [-1, 1]) F.at('pp' + s, side(s), [0.3, 0.5, 0, 0.05, b + h * 0.45, b + h * 0.65], (g, K) => { g.near.cyl([0.4, 0, b + h * 0.55], [0.4, 0.04, b + h * 0.55], 0.06, 0.055, K.Pd, { seg: 10 }); });
    } else if (look === 'leo1') {
      basket('bk', back - 0.7, back + 0.05, b + h * 0.3, 0.42, -D * 0.4, D * 0.4, true); // the turret bustle's stowage basket
      for (const s of [-1, 1]) roofAt('am' + s, -w * 0.3, s * D * 0.36, 0.06, 0.12, (g, K, dn) => { g.near.cyl([0, -dn, 0], [0, 0.1, 0], 0.05, 0.04, K.steelD, { seg: 8 }); g.near.cyl([0, 0.1, 0], [0, 0.16, 0], 0.02, 0.02, K.black, { seg: 6 }); }); // antenna bases
      roofAt('sl', w * 0.22, D * 0.08, 0.2, 0.32, (g, K, dn) => { g.mid.box(-0.18, 0.12, -dn, 0.06, -0.2, 0.2, K.Pd); g.mid.box(-0.16, 0.16, 0.06, 0.3, -0.18, 0.18, K.P); g.near.box(0.16, 0.168, 0.09, 0.27, -0.15, 0.15, K.glassL); }); // the searchlight's box
    } else if (look === 't72') {
      F.fit('sk', [back - 0.25, back + 0.15, b + h * 0.35, b + h * 0.35 + 0.3, -D * 0.38, D * 0.38], (g, K) => { const x = back - 0.08, y = b + h * 0.52; g.mid.cyl([x, y, -D * 0.36], [x, y, D * 0.36], 0.12, 0.12, K.P, { seg: 12, smooth: true }); for (const s of [-1, 1]) g.near.box(x - 0.02, back + 0.12, y - 0.04, y + 0.04, s * D * 0.25 - 0.03, s * D * 0.25 + 0.03, K.steelD); g.fine.cyl([x, y, D * 0.36], [x, y, D * 0.37], 0.1, 0.1, K.Pd, { seg: 12 }); }); // the snorkel's tube
      for (const s of [-1, 1]) bustleBin('sb' + s, back - 0.25, back + 0.35, 0.3, s > 0 ? D * 0.1 : -D * 0.42, s > 0 ? D * 0.42 : -D * 0.1, b + h * 0.05);
      F.fit('ir', [w * 0.25, w * 0.5, t - 0.12, t + 0.22, D * 0.1, D * 0.3], (g, K) => { const x = w * 0.33, y = t + 0.05, z = D * 0.2; g.mid.cyl([x - 0.12, y, z], [x + 0.12, y, z], 0.14, 0.16, K.P, { seg: 14, smooth: true }); g.near.cyl([x + 0.12, y, z], [x + 0.125, y, z], 0.14, 0.14, K.glassL, { seg: 14, smooth: true }); g.near.box(x - 0.04, x + 0.04, castTop(d, Math.hypot(x, z)) - 0.04, y - 0.12, z - 0.04, z + 0.04, K.steelD); }); // the gunner's IR lamp
      roofAt('an', -w * 0.15, -D * 0.35, 0.05, 0.12, (g, K, dn) => g.near.cyl([0, -dn, 0], [0, 0.1, 0], 0.045, 0.035, K.steelD, { seg: 8 }));
    } else if (look === 'm1') {
      basket('bk', xl - 0.75, xl + 0.02, b + h * 0.35, 0.36, -D * 0.44, D * 0.44, true); // the bustle rack and its kit
      for (const s of [-1, 1]) bustleBin('sb' + s, xl + 0.5, xl + 1.4, 0.32, s > 0 ? D / 2 : -D / 2 - 0.24, s > 0 ? D / 2 + 0.24 : -D / 2, b + h * 0.35); // stowage boxes on its sides
      roofAt('ws', xl + 0.35, D * 0.32, 0.05, 0.5, (g, K, dn) => { g.near.cyl([0, -dn, 0], [0, 0.45, 0], 0.02, 0.015, K.steelD, { seg: 6 }); g.near.cyl([0, 0.45, 0], [0, 0.5, 0], 0.03, 0.03, K.steelD, { seg: 8 }); }); // the wind sensor's mast
      for (const s of [-1, 1]) roofAt('am' + s, xl + 0.2, s * D * 0.18, 0.06, 0.12, (g, K, dn) => g.near.cyl([0, -dn, 0], [0, 0.11, 0], 0.05, 0.04, K.steelD, { seg: 8 }));
    } else if (look === 'shilka' || look === 'gepard' || look === 'osa') {
      for (const s of [-1, 1]) F.at('sd' + s, side(s), [xl + 0.2, xl + 0.9, 0, 0.04, b + h * 0.2, b + h * 0.75], (g, K) => { g.near.box(xl + 0.25, xl + 0.85, 0, 0.012, b + h * 0.25, b + h * 0.72, k(K.P, 0.95)); for (const y of [b + h * 0.32, b + h * 0.65]) g.fine.cyl([xl + 0.23, 0.02, y - 0.05], [xl + 0.23, 0.02, y + 0.05], 0.018, 0.018, K.steelD, { seg: 6 }); g.fine.box(xl + 0.75, xl + 0.8, 0.012, 0.03, b + h * 0.47, b + h * 0.5, K.steelD); }); // service doors
      grillesOnRoof(F, roofAt, xl + 0.15, xl + 0.75, -D * 0.2, D * 0.2);
    } else if (look === 'bmp2' || look === 'puma') {
      F.fit('ir', [w * 0.1, w * 0.4, t, t + 0.25, -D * 0.38, -D * 0.18], (g, K) => { const x = w * 0.22, y = t + 0.13, z = -D * 0.28; g.mid.cyl([x - 0.1, y, z], [x + 0.1, y, z], 0.1, 0.11, K.P, { seg: 12, smooth: true }); g.near.cyl([x + 0.1, y, z], [x + 0.105, y, z], 0.1, 0.1, K.glassL, { seg: 12 }); g.near.box(x - 0.03, x + 0.03, t, y - 0.08, z - 0.03, z + 0.03, K.steelD); });
    } else if (look === 'm18') {
      for (const s of [-1, 1]) bustleBin('sb' + s, xl + 0.1, xl + 0.8, 0.28, s > 0 ? D / 2 : -D / 2 - 0.2, s > 0 ? D / 2 + 0.2 : -D / 2, b + h * 0.35);
      bustleBin('rb', xl - 0.42, xl + 0.01, 0.4, -D * 0.4, D * 0.4, b + h * 0.15); // the counterweight bustle
    } else if (!cast && modern) basket('bk', xl - 0.6, xl + 0.02, b + h * 0.35, 0.34, -D * 0.4, D * 0.4, false);
    else if (!cast && ww2) bustleBin('rb', xl - 0.45, xl + 0.01, 0.36, -D * 0.3, D * 0.3, b + h * 0.3);
    return F;
  }
  // louvres across a stretch of roof (an AA turret's cooling)
  function grillesOnRoof(F, roofAt, x0, x1, z0, z1) { roofAt('vg', (x0 + x1) / 2, (z0 + z1) / 2, Math.max(x1 - x0, z1 - z0) / 2, 0.05, (g, K) => grille(g.near, g.fine, (x0 - x1) / 2, (x1 - x0) / 2, z0 - (z0 + z1) / 2, z1 - (z0 + z1) / 2, 7, 0.045, K)); }
  RECIPE.tturret = { look: true, fits: turretFits, build: buildPlated };
  RECIPE.tcast = { look: true, fits: turretFits, build: (d, S, c) => {
    const K = colours(S), g = builders(S);
    dress(turretFits(d, c || { look: '' }), c, g, K);
    return node([[TM().latheGeo(TM().outline(d, false), d, {}), 'plateB'], ...pieces(g)]);
  } };

  // ================================================================= guns
  // A tank gun (weapon kind tgun), laid out as before (gunLayout: the same trunnion, mantlet and barrel's reach, the same
  // nodes yaw, pitch and recoil), now in the vehicle's paint as real guns are: the barrel's lathe with its bore, sleeves and
  // clamps, a bore evacuator or a muzzle brake with its ports; the mantlet each machine had (a cast bell, a rotor shield, a
  // Tiger's slab, a pig's head, a modern box with its canvas boot), its sight's and coaxial gun's apertures.
  // Gun space: +y up the barrel; +x is down once it goes on at rot 3 (up is -x), z across.
  const MANTLET = { t34: 'bell', m4: 'rotor', tiger: 'slab', stug: 'pig', m18: 'bell', puma: 'pig', leo1: 'cast', gepard: 'cast', t72: 'boot', m1: 'box', bmp2: 'boot', shilka: 'boot' };
  function buildGun(d, S, c) {
    const G = gunLayout(d), ty = G.ty, K = colours(S), look = (c && c.look) || '', era = eraOf(d, look);
    const pit = builders(S), rec = builders(S), Y = (y) => y - ty;
    const steel = K.P, dark = k(K.P, 0.72), bore = k(K.P, 0.06), iron = k(K.P, 0.45); // (all of it paint: one mesh a node on a camouflage)
    // ---- the barrel (on recoil): one lathe up from the mantlet's face to the muzzle
    for (const [bx, bz] of G.barrels) {
      const P = [[G.rb * 1.02, Y(G.y0 - 0.06)], [G.rb, Y(G.y0)]], feats = [];
      if (G.evac) { const E = G.evac, r0 = gunR(G, E.y0), r1 = gunR(G, E.y1); feats.push([E.y0, [[r0, Y(E.y0)], [E.r * 0.92, Y(E.y0 + 0.04)], [E.r, Y(E.y0 + 0.1)], [E.r, Y(E.y1 - 0.1)], [E.r * 0.92, Y(E.y1 - 0.04)], [r1, Y(E.y1)]]]); }
      if (G.jacket) feats.push([G.jacket.y0, [[G.jacket.r, Y(G.jacket.y0 + 0.001)], [G.jacket.r, Y(G.jacket.y1)], [gunR(G, G.jacket.y1), Y(G.jacket.y1)]]]);
      const E = G.brake || G.hider || G.muzzle;
      feats.sort((a, q) => a[0] - q[0]);
      for (const [, q] of feats) P.push(...q);
      let rEnd = G.rm;
      if (E) {
        const r0 = gunR(G, E.y0);
        P.push([r0, Y(E.y0)]);
        if (G.brake) { const Lb = G.y1 - E.y0; P.push([E.r * 0.9, Y(E.y0 + 0.01)], [E.r, Y(E.y0 + Lb * 0.06)], [E.r, Y(G.y1 - Lb * 0.04)], [E.r * 0.93, Y(G.y1)]); rEnd = E.r * 0.93; }
        else if (G.hider) { P.push([E.r, Y(E.y0 + 0.001)], [E.r, Y(G.y1)]); rEnd = E.r; }
        else { P.push([E.r * 0.97, Y(E.y0 + 0.01)], [E.r, Y(E.y0 + 0.02)], [E.r, Y(G.y1)]); rEnd = E.r; }
      } else P.push([G.rm, Y(G.y1)]);
      const cal = ((d.weapon && d.weapon.cal) || 75) / 2000;
      rec.mid.frame([bx, 0, bz], [1, 0, 0], [0, 1, 0], [0, 0, 1]);
      rec.mid.lathe(P.map(([r, y]) => [Math.max(0.001, r), y]), steel, { seg: G.rb > 0.08 ? 20 : 14, crease: 0.35, caps: [true, false] });
      rec.mid.lathe([[rEnd, Y(G.y1)], [cal * 1.15, Y(G.y1)], [cal, Y(G.y1 - 0.03)], [cal, Y(G.y1 - 0.25)], [0.001, Y(G.y1 - 0.25)]], bore, { seg: G.rb > 0.08 ? 20 : 14, crease: 0.3, caps: [false, true] }); // (the muzzle's face and the bore)
      rec.mid.frame();
      // the brake's ports (dark slots through it, either side) and its baffles' edges
      if (G.brake) {
        const B = G.brake, Lb = G.y1 - B.y0;
        for (const [a, e] of [[0.2, 0.42], [0.58, 0.8]]) for (const s of [-1, 1]) rec.near.box(bx - B.r * 0.62, bx + B.r * 0.62, Y(B.y0 + Lb * a), Y(B.y0 + Lb * e), bz + s * B.r * 0.86, bz + s * B.r * 1.005, bore, s > 0 ? '-z' : '+z');
        for (const f of [0.2, 0.42, 0.58, 0.8]) rec.fine.cyl([bx, Y(B.y0 + Lb * f) - 0.006, bz], [bx, Y(B.y0 + Lb * f) + 0.006, bz], B.r * 1.01, B.r * 1.01, dark, { seg: 18, smooth: true, caps: [false, false] });
      }
      // the evacuator's clamp bands and the thermal sleeve's clamps
      if (G.evac) for (const yy of [G.evac.y0 + 0.08, G.evac.y1 - 0.08]) rec.near.cyl([bx, Y(yy) - 0.015, bz], [bx, Y(yy) + 0.015, bz], G.evac.r * 1.03, G.evac.r * 1.03, dark, { seg: 18, smooth: true, caps: [false, false] });
      for (const yy of G.sleeves || []) { const r = gunR(G, yy); rec.near.cyl([bx, Y(yy) - 0.035, bz], [bx, Y(yy) + 0.035, bz], r * 1.12, r * 1.12, dark, { seg: 16, smooth: true }); rec.fine.box(bx - r * 1.3, bx - r * 1.08, Y(yy) - 0.03, Y(yy) + 0.03, bz - 0.025, bz + 0.025, iron); }
      if (G.sleeves && G.sleeves.length) { // the sleeve's panels between its clamps: a touch proud of the barrel, in a duller paint
        const ys = [G.y0 + 0.05, ...G.sleeves].sort((a, q) => a - q);
        for (let i = 0; i + 1 < ys.length; i++) { const a = ys[i] + 0.04, e = ys[i + 1] - 0.04; if (G.evac && a < G.evac.y1 && e > G.evac.y0) continue; if (e - a < 0.1) continue; rec.near.cyl([bx, Y(a), bz], [bx, Y(e), bz], gunR(G, a) * 1.05, gunR(G, e) * 1.05, k(K.P, 0.9), { seg: 16, smooth: true }); }
      }
      if (look === 'm1') rec.near.box(bx - G.rm * 1.9, bx - G.rm * 1.0, Y(G.y1 - 0.14), Y(G.y1 - 0.02), bz - 0.05, bz + 0.05, iron); // the muzzle reference sensor
    }
    if (G.breech) rec.mid.box(-G.breech.hx, G.breech.hx, Y(G.breech.y0), Y(G.breech.y1), -G.breech.hz, G.breech.hz, iron);
    // ---- the mantlet (on pitch)
    const M = G.mant;
    if (M) {
      const kind = MANTLET[look] || (era === 'modern' ? 'box' : era === 'ww2' ? 'bell' : 'cast'), y0 = Y(M.y0), y1 = Y(M.y1), hx = M.hx, hz = M.hz, L0 = y1 - y0;
      if (kind === 'bell' || kind === 'cast') { // a cast front: rounded every way, a collar round the gun
        pit.mid.slab([[-hx, y0], [hx, y0], [hx, y1 - L0 * 0.4], [hx * 0.7, y1], [-hx * 0.7, y1], [-hx, y1 - L0 * 0.4]], -hz * 0.92, hz * 0.92, steel);
        pit.mid.cyl([0, y1 - L0 * 0.4, 0], [0, y1, 0], hx * 1.0, hx * 0.72, steel, { seg: 16, smooth: true }); // (the rounded front)
        pit.mid.cyl([0, y1 - 0.01, 0], [0, y1 + 0.25, 0], G.rb * 1.9, G.rb * 1.45, steel, { seg: 16, smooth: true }); // the gun's collar
        for (const s of [-1, 1]) pit.mid.cyl([0, y0 + L0 * 0.5, s * hz * 0.92], [0, y0 + L0 * 0.5, s * hz], hx * 0.9, hx * 0.86, steel, { seg: 14, smooth: true }); // (its trunnion cheeks)
      } else if (kind === 'rotor') { // the rotor shield: a broad, flat-faced plate with rounded ends, the gun's sleeve through it
        pit.mid.slab([[-hx * 1.1, y0], [hx * 1.1, y0], [hx * 1.1, y1 - 0.08], [hx * 0.95, y1], [-hx * 0.95, y1], [-hx * 1.1, y1 - 0.08]], -hz * 1.05, hz * 1.05, steel);
        for (const s of [-1, 1]) pit.mid.cyl([0, y1 - 0.12, s * hz * 1.05], [0, y1 - 0.12, s * hz * 1.12], hx * 1.0, hx * 0.95, steel, { seg: 14, smooth: true });
        pit.mid.cyl([0, y1 - 0.01, 0], [0, y1 + 0.22, 0], G.rb * 1.75, G.rb * 1.6, steel, { seg: 16, smooth: true });
        for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; pit.fine.cyl([Math.cos(a) * G.rb * 1.6, y1 + 0.005, Math.sin(a) * G.rb * 1.6], [Math.cos(a) * G.rb * 1.6, y1 + 0.02, Math.sin(a) * G.rb * 1.6], 0.014, 0.014, dark, { seg: 6 }); }
      } else if (kind === 'slab') { // the Tiger's: a great curved slab, the gun's collar bolted on
        const n = 8, pts = [];
        for (let i = 0; i <= n; i++) { const a = -Math.PI / 2 + (i / n) * Math.PI; pts.push([Math.sin(a) * hx * 1.15, y0 + L0 * 0.45 + Math.cos(a) * L0 * 0.55]); }
        pit.mid.slab([[-hx * 1.15, y0], [hx * 1.15, y0], ...pts.reverse()], -hz * 1.12, hz * 1.12, steel);
        pit.mid.cyl([0, y1 - 0.02, 0], [0, y1 + 0.18, 0], G.rb * 1.85, G.rb * 1.7, steel, { seg: 18, smooth: true });
        for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU; pit.fine.cyl([Math.cos(a) * G.rb * 1.55, y1 + 0.17, Math.sin(a) * G.rb * 1.55], [Math.cos(a) * G.rb * 1.55, y1 + 0.19, Math.sin(a) * G.rb * 1.55], 0.014, 0.014, dark, { seg: 6 }); }
      } else if (kind === 'pig') { // a pig's-head cast collar
        pit.mid.frame([0, y0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]);
        pit.mid.lathe([[hz * 0.95, 0], [hz * 0.95, L0 * 0.3], [hz * 0.78, L0 * 0.7], [G.rb * 2.2, L0 * 1.05], [G.rb * 1.6, L0 * 1.25]], steel, { seg: 18, crease: 0.6, caps: [true, true] });
        pit.mid.frame();
      } else if (kind === 'box') { // a modern mantlet: a flat-faced box, chamfered, and its canvas boot to the turret
        pit.mid.slab([[-hx, y0 + L0 * 0.3], [hx, y0 + L0 * 0.3], [hx, y1 - 0.06], [hx - 0.06, y1], [-hx + 0.06, y1], [-hx, y1 - 0.06]], -hz, hz, steel);
        pit.mid.slab([[-hx * 0.85, y0], [hx * 0.85, y0], [hx * 0.95, y0 + L0 * 0.32], [-hx * 0.95, y0 + L0 * 0.32]], -hz * 0.9, hz * 0.9, K.canvasD);
        pit.near.cyl([0, y1 - 0.01, 0], [0, y1 + 0.12, 0], G.rb * 1.5, G.rb * 1.4, dark, { seg: 16, smooth: true });
      } else { // a gun in the turret's own face: only its canvas boot and a collar show
        pit.mid.cyl([0, y0 + L0 * 0.2, 0], [0, y1, 0], Math.min(hx, hz) * 0.95, G.rb * 1.7, K.canvasD, { seg: 16, smooth: true });
        for (let i = 1; i < 4; i++) { const yy = y0 + L0 * (0.2 + i * 0.2), r = Math.min(hx, hz) * 0.95 + (G.rb * 1.7 - Math.min(hx, hz) * 0.95) * (i * 0.25); pit.near.cyl([0, yy - 0.012, 0], [0, yy + 0.012, 0], r * 1.03, r * 1.03, k(K.canvasD, 0.85), { seg: 16, smooth: true, caps: [false, false] }); }
        pit.mid.cyl([0, y1 - 0.02, 0], [0, y1 + 0.1, 0], G.rb * 1.55, G.rb * 1.45, steel, { seg: 16, smooth: true });
      }
      // the sight's aperture (up: -x) and a lifting eye; the coaxial gun is a part of its own
      if (kind !== 'boot' && kind !== 'pig') {
        const ya = kind === 'slab' ? y0 + L0 + 0.005 : y1 + 0.004;
        pit.near.cyl([-hx * 0.55, ya - 0.01, -hz * 0.45], [-hx * 0.55, ya, -hz * 0.45], 0.05, 0.05, bore, { seg: 10, caps: [false, true] });
        pit.fine.cyl([-hx * 0.55, ya - 0.02, -hz * 0.45], [-hx * 0.55, ya + 0.004, -hz * 0.45], 0.065, 0.065, dark, { seg: 10, caps: [false, false] });
      }
    }
    const recoil = node(pieces(rec), null, { role: 'recoil' });
    return node([], [node([], [node(pieces(pit), [recoil], { role: 'pitch' })], { role: 'yaw', pos: [0, ty, 0] })]);
  }
  RECIPE.tgun = { look: true, only: (d) => !!(d.weapon && d.weapon.kind === 'tgun'), fits: () => [], build: buildGun };

  // ---------------------------------------------------------------- exports
  function has(d) { return !!(d && d.gv && !d.ship && !d.inner && RECIPE[d.shape] && (!RECIPE[d.shape].only || RECIPE[d.shape].only(d))); }
  function build(d, S, c) {
    const r = RECIPE[d.shape];
    return r.build(d, S, c || null);
  }
  return { has, build, key, ctxs, lookOf, fitsOf, trackPlan, LOOKS, TRACK_LOOKS, _t: { colours, builders, pieces, dress, phased } };
})();
