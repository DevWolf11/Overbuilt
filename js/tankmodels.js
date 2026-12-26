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
    if (PARTS[hull] && PARTS[hull].real) { for (const p of parts) if (p && p.def && p.def.real && p.def.real.kind === 'turret') return p.def.real.look; return PARTS[hull].real.look; } // (a real hull, or its real turret, says whose it is)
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
    // a tracked hull's sponsons: how far out its tracks reach (zo) and their tops (yf), in the hull's frame
    let sp = null;
    if (hull) {
      const half = (hull.def.depth || 2) / 2, tr = parts.filter((q) => q && q.def && q.def.shape === 'ttrack');
      if (tr.length >= 2) {
        let zo = Infinity, yf = -Infinity, ok = true;
        for (const q of tr) { const dz = Math.abs(partZ(q) - zc), D = q.def.depth || 0.5; if (dz - D / 2 < half - 0.08) ok = false; zo = Math.min(zo, dz + D / 2 - 0.02); yf = Math.max(yf, q.y + q.def.h / 2 - hull.y); }
        if (ok && zo - half > 0.1 && yf > -hull.def.h / 2 + 0.05 && yf < hull.def.h / 2 - 0.2) sp = [Math.round(zo * 100) / 100, Math.round((yf + 0.006) * 1000) / 1000];
      }
    }
    for (const p of parts) {
      if (!p || !p.def || !has(p.def)) continue;
      const d = p.def, side = partZ(p) >= zc ? 1 : -1, c = { look, side, cull: '' };
      if (p === hull && sp && SPONSON[look] != null) c.sp = sp;
      if (d.weapon && d.weapon.kind === 'agun' && d.style === 'pintle' && ((p.rot || 0) & 3) === 3) { // (a pintle's post down to what it stands on)
        const G = gunLayout(d), X = p.x + G.ty, Z = partZ(p), Ye = p.y - d.w / 2;
        let top = -Infinity;
        for (const s of solid) { if (s.q === p) continue; const B = s.B; if (X > B[0] && X < B[1] && Z > B[4] && Z < B[5] && B[3] <= Ye + 0.02) top = Math.max(top, B[3]); }
        const dr = Ye - top;
        if (dr > 0.01 && dr < 1.5) c.drop = Math.round(dr * 100) / 100;
      }
      const F = fitsOf(d, c);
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
    return look + '|' + side + '|' + (c.cull || '') + (c.sp ? '|' + c.sp.join(',') : '') + (c.drop ? '|d' + c.drop : '');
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

  // ================================================================= the sculpt toolkit
  // Bodies (hulls and turrets) are sculpted, not extruded: welded ones from flat plates (plate: a convex outer face, its
  // thickness behind it), cast ones from lofted rings (loft: smooth where the surface curves, a hard edge past a crease,
  // a cast surface's roughness as a little noise in its radius). Every surface's colour comes from skin(): the paint with
  // its mottle, rain streaks down the walls, dust on what faces up and mud and grime low down, in vertex colours on a
  // surface cut fine enough to carry them (sub: the longest edge of a cell), and once a part is built its vertices are
  // darkened where its own shapes hide them from the sky (aoBake: crevices, under overhangs, round fittings' feet).
  const vsub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], vadd = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const vmul = (a, s) => [a[0] * s, a[1] * s, a[2] * s], vdot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const vcross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const vunit = (a) => { const L = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / L, a[1] / L, a[2] / L]; };
  const vlerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  // smooth value noise in [0, 1] (trilinear over a lattice of hash3) and a few octaves of it
  const sstep = (t) => t * t * (3 - 2 * t);
  function vnoise(x, y, z) {
    const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z), fx = sstep(x - ix), fy = sstep(y - iy), fz = sstep(z - iz), H = TM().hash3;
    const l = (a, b, t) => a + (b - a) * t;
    return l(l(l(H(ix, iy, iz), H(ix + 1, iy, iz), fx), l(H(ix, iy + 1, iz), H(ix + 1, iy + 1, iz), fx), fy),
      l(l(H(ix, iy, iz + 1), H(ix + 1, iy, iz + 1), fx), l(H(ix, iy + 1, iz + 1), H(ix + 1, iy + 1, iz + 1), fx), fy), fz);
  }
  const fbm = (x, y, z) => vnoise(x, y, z) * 0.55 + vnoise(x * 2.07 + 11.3, y * 2.07, z * 2.07) * 0.3 + vnoise(x * 4.3, y * 4.3 + 5.1, z * 4.3) * 0.15;
  // the paint's skin: c (a colour: the paint unless given) at (x, y, z) facing n. o.g0 / o.g1: the heights (in the part's own
  // frame) where mud is thickest and where it has faded out; o.dust: dust on what faces up; o.at: the part's offset in
  // the vessel (its noise continues across parts); o.wear: more streaks and chipping (a worn machine)
  function skin(K, o = {}, c0 = null) {
    const P = c0 || K.P, g0 = o.g0 != null ? o.g0 : -1.2, g1 = o.g1 != null ? o.g1 : -0.4, dk = o.dust != null ? o.dust : 0.22, A = o.at || [0, 0, 0], wear = o.wear || 1;
    const mud = K.mud, dust = K.dust;
    return (x, y, z, nx, ny, nz) => {
      const X = x + A[0], Y = y + A[1], Z = z + A[2];
      let m = 1 + (fbm(X * 0.8, Y * 0.8, Z * 0.8) - 0.5) * 0.34 + (vnoise(X * 6.1, Y * 6.1, Z * 6.1) - 0.5) * 0.08;
      const vert = 1 - Math.abs(ny);
      m *= 1 - vert * Math.max(0, vnoise(X * 7 + Z * 7, Y * 0.55, 3.3) - 0.52) * 0.9 * wear; // (rain and oil streaks down the walls)
      if (ny > 0.5) m *= 1 + (vnoise(X * 3.3 + 9, 1.7, Z * 3.3) - 0.5) * 0.12; // (a deck's faded patches)
      if (ny < -0.3) m *= 0.86; // (an underside: no sky on it)
      let r = P[0] * m, g = P[1] * m, b = P[2] * m;
      const dt = clamp((g1 - y) / (g1 - g0 || 1), 0, 1), dd = dt * dt * (0.5 + 0.5 * fbm(X * 1.9 + 3, Y * 1.9, Z * 1.9));
      r += (mud[0] - r) * dd * 0.8; g += (mud[1] - g) * dd * 0.8; b += (mud[2] - b) * dd * 0.8;
      if (ny > 0.35) { const u = ((ny - 0.35) / 0.65) * dk * (0.3 + 0.7 * fbm(X * 1.3 + 7, Y, Z * 1.3)); r += (dust[0] - r) * u; g += (dust[1] - g) * u; b += (dust[2] - b) * u; }
      const out = [r, g, b];
      if (P.paint) out.paint = true;
      return out;
    };
  }
  // a triangle (or many: sub, the longest edge of a cell) facing n
  function subTri(G, a, b, c, n, col, sub) {
    const L = Math.max(Math.hypot(...vsub(b, a)), Math.hypot(...vsub(c, b)), Math.hypot(...vsub(a, c))), m = sub ? Math.max(1, Math.ceil(L / sub)) : 1;
    const flip = vdot(vcross(vsub(b, a), vsub(c, a)), n) < 0, ix = [];
    for (let i = 0; i <= m; i++) { ix.push([]); for (let j = 0; j <= m - i; j++) { const p = vadd(vadd(a, vmul(vsub(b, a), i / m)), vmul(vsub(c, a), j / m)); ix[i].push(G.v(p, n, col)); } }
    const T = (p, q, r) => (flip ? G.t(p, r, q) : G.t(p, q, r));
    for (let i = 0; i < m; i++) for (let j = 0; j < m - i; j++) { T(ix[i][j], ix[i + 1][j], ix[i][j + 1]); if (j < m - i - 1) T(ix[i + 1][j], ix[i + 1][j + 1], ix[i][j + 1]); }
  }
  const newell = (pts) => { const n = [0, 0, 0]; for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; n[0] += (a[1] - b[1]) * (a[2] + b[2]); n[1] += (a[2] - b[2]) * (a[0] + b[0]); n[2] += (a[0] - b[0]) * (a[1] + b[1]); } return vunit(n); };
  // a flat convex face (points in order round it, either way), facing out along `out` (or its own normal)
  function face(G, pts, col, sub, out) {
    if (pts.length < 3) return;
    let n = newell(pts);
    if (out && vdot(n, out) < 0) n = vmul(n, -1);
    G.region();
    for (let k = 1; k + 1 < pts.length; k++) subTri(G, pts[0], pts[k], pts[k + 1], n, col, sub);
  }
  // a plate: its outer face (convex, facing out), th thick behind it; o.edges: its edges' faces (where it stands proud),
  // o.back: its inner face too (an open-topped turret's walls)
  function plate(G, pts, out, th, col, sub, o = {}) {
    let n = newell(pts);
    if (out && vdot(n, out) < 0) n = vmul(n, -1);
    face(G, pts, col, sub, n);
    if (!o.edges && !o.back) return;
    const inn = pts.map((p) => vsub(p, vmul(n, th)));
    if (o.back) face(G, inn, o.backCol || col, sub, vmul(n, -1));
    if (o.edges) for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length], e = vcross(vsub(b, a), n), c = vmul(vadd(a, b), 0.5), cen = pts.reduce((s, p) => vadd(s, vmul(p, 1 / pts.length)), [0, 0, 0]);
      face(G, [a, b, inn[(i + 1) % pts.length], inn[i]], o.edgeCol || col, 0, vdot(e, vsub(c, cen)) >= 0 ? e : vmul(e, -1));
    }
  }
  // Chaikin's corner cutting (a closed loop), k times: a cast shape's softened plan
  function chaikin(pts, k) {
    let P = pts;
    for (let n = 0; n < k; n++) { const Q = []; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; Q.push(vlerp(a, b, 0.25), vlerp(a, b, 0.75)); } P = Q; }
    return P;
  }
  // a loft through closed rings of 3D points (the same count each, bottom up): quads between them, each corner's normal the
  // mean of the faces round it within o.crease (radians) of its own (smooth curves, hard edges), turned to face away from
  // the middle of its rings (or o.center, a point inside); o.capTop / o.capBot: flat caps; o.inside: facing in
  function loft(G, R, col, o = {}) {
    const nr = R.length, N = R[0].length, cr = Math.cos(o.crease != null ? o.crease : 0.6);
    const cen = R.map((ring) => ring.reduce((s, p) => vadd(s, vmul(p, 1 / N)), [0, 0, 0]));
    const fn = []; // face normals, outward
    for (let i = 0; i + 1 < nr; i++) {
      fn.push([]);
      for (let j = 0; j < N; j++) {
        const a = R[i][j], b = R[i][(j + 1) % N], c = R[i + 1][(j + 1) % N], d = R[i + 1][j];
        let n = vcross(vsub(c, a), vsub(d, b));
        if (Math.hypot(...n) < 1e-12) n = vcross(vsub(b, a), vsub(d, a));
        n = vunit(n);
        const mid = vmul(vadd(vadd(a, b), vadd(c, d)), 0.25), away = vsub(mid, o.center || vlerp(cen[i], cen[i + 1], 0.5));
        if ((vdot(n, away) < 0) !== !!o.inside) n = vmul(n, -1);
        fn[i].push(n);
      }
    }
    const cornerN = (i, j, f) => { // the normal at ring i, point j, for face f
      let s = [0, 0, 0];
      for (const [fi, fj] of [[i - 1, j - 1], [i - 1, j], [i, j - 1], [i, j]]) {
        if (fi < 0 || fi >= nr - 1) continue;
        const q = fn[fi][(fj + N) % N];
        if (vdot(q, f) >= cr) s = vadd(s, q);
      }
      return Math.hypot(...s) > 1e-9 ? vunit(s) : f;
    };
    G.region();
    for (let i = 0; i + 1 < nr; i++) for (let j = 0; j < N; j++) {
      const f = fn[i][j], j1 = (j + 1) % N;
      const ia = G.v(R[i][j], cornerN(i, j, f), col), ib = G.v(R[i][j1], cornerN(i, j1, f), col), ic = G.v(R[i + 1][j1], cornerN(i + 1, j1, f), col), id = G.v(R[i + 1][j], cornerN(i + 1, j, f), col);
      const a = R[i][j], b = R[i][j1], d = R[i + 1][j], flip = vdot(vcross(vsub(b, a), vsub(d, a)), f) < 0;
      if (flip) { G.t(ia, id, ic); G.t(ia, ic, ib); } else { G.t(ia, ib, ic); G.t(ia, ic, id); }
    }
    const cap = (ring, up, c) => { if (Math.max(...ring.map((p) => Math.hypot(p[0] - c[0], p[2] - c[2]))) < 1e-3) return; G.region(); const n = [0, up, 0], ic = G.v(c, n, col); const ix = ring.map((p) => G.v(p, n, col)); for (let j = 0; j < N; j++) { const a = ring[j], b = ring[(j + 1) % N], fl = vdot(vcross(vsub(a, c), vsub(b, c)), n) < 0; if (fl) G.t(ic, ix[(j + 1) % N], ix[j]); else G.t(ic, ix[j], ix[(j + 1) % N]); } };
    if (o.capTop) cap(R[nr - 1], 1, cen[nr - 1]);
    if (o.capBot) cap(R[0], -1, cen[0]);
  }
  // clip a polygon (2D [x, y] points) to y >= y0 (keep 1) or y <= y0 (keep -1)
  function clipY(P, y0, keep) {
    const out = [], inn = (p) => (keep > 0 ? p[1] >= y0 - 1e-9 : p[1] <= y0 + 1e-9);
    for (let i = 0; i < P.length; i++) {
      const a = P[i], b = P[(i + 1) % P.length];
      if (inn(a)) out.push(a);
      if (inn(a) !== inn(b) && Math.abs(b[1] - a[1]) > 1e-12) { const t = (y0 - a[1]) / (b[1] - a[1]); out.push([a[0] + (b[0] - a[0]) * t, y0]); }
    }
    const D = [];
    for (const p of out) if (!D.length || Math.hypot(p[0] - D[D.length - 1][0], p[1] - D[D.length - 1][1]) > 1e-6) D.push(p);
    if (D.length > 1 && Math.hypot(D[0][0] - D[D.length - 1][0], D[0][1] - D[D.length - 1][1]) <= 1e-6) D.pop();
    return D;
  }
  // ambient occlusion baked into a part's vertex colours: its triangles voxelised (cells of about 4 cm), each vertex's
  // view of the sky over its normal's hemisphere sampled along 14 rays; a vertex walled in on every side keeps 45 %
  const AO_DIRS = (() => { const D = []; for (let i = 0; i < 14; i++) { const z = 0.08 + 0.92 * ((i + 0.5) / 14), r = Math.sqrt(1 - z * z), a = i * 2.39996; D.push([r * Math.cos(a), r * Math.sin(a), z]); } return D; })();
  function aoBake(L, o = {}) {
    const ok = (g) => g && g.attributes && g.attributes.color && g.index, geos = L.map((e) => e[0]).filter(ok), occ = geos.concat((o.occ || []).map((e) => e[0]).filter(ok));
    if (!geos.length) return;
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (const g of occ) { const P = g.attributes.position.array; for (let i = 0; i < P.length; i += 3) { x0 = Math.min(x0, P[i]); x1 = Math.max(x1, P[i]); y0 = Math.min(y0, P[i + 1]); y1 = Math.max(y1, P[i + 1]); z0 = Math.min(z0, P[i + 2]); z1 = Math.max(z1, P[i + 2]); } }
    let cell = o.cell || 0.04;
    const span = Math.max(x1 - x0, y1 - y0, z1 - z0);
    if (span / cell > 220) cell = span / 220;
    x0 -= cell * 2; y0 -= cell * 2; z0 -= cell * 2;
    const nx = Math.ceil((x1 - x0) / cell) + 3, ny = Math.ceil((y1 - y0) / cell) + 3, nz = Math.ceil((z1 - z0) / cell) + 3, grid = new Uint8Array(nx * ny * nz);
    const mark = (x, y, z) => { const i = Math.floor((x - x0) / cell), j = Math.floor((y - y0) / cell), k = Math.floor((z - z0) / cell); grid[(k * ny + j) * nx + i] = 1; };
    for (const g of occ) {
      const P = g.attributes.position.array, I = g.index.array;
      for (let t = 0; t < I.length; t += 3) {
        const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
        const ab = Math.hypot(P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]), ac = Math.hypot(P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]), m = Math.max(1, Math.ceil(Math.max(ab, ac) / (cell * 0.7)));
        for (let i = 0; i <= m; i++) for (let j = 0; j <= m - i; j++) { const u = i / m, v = j / m; mark(P[a] + (P[b] - P[a]) * u + (P[c] - P[a]) * v, P[a + 1] + (P[b + 1] - P[a + 1]) * u + (P[c + 1] - P[a + 1]) * v, P[a + 2] + (P[b + 2] - P[a + 2]) * u + (P[c + 2] - P[a + 2]) * v); }
      }
    }
    const at = (x, y, z) => { const i = Math.floor((x - x0) / cell), j = Math.floor((y - y0) / cell), k = Math.floor((z - z0) / cell); return i >= 0 && j >= 0 && k >= 0 && i < nx && j < ny && k < nz && grid[(k * ny + j) * nx + i] === 1; };
    const steps = [1.6, 2.6, 4, 6, 9, 13], reach = o.reach || 1;
    for (const g of geos) {
      const P = g.attributes.position.array, Nn = g.attributes.normal.array, C = g.attributes.color.array;
      for (let v = 0; v < P.length; v += 3) {
        const n = [Nn[v], Nn[v + 1], Nn[v + 2]], t1 = vunit(Math.abs(n[1]) < 0.9 ? vcross(n, [0, 1, 0]) : vcross(n, [1, 0, 0])), t2 = vcross(n, t1);
        let occ = 0;
        for (const d of AO_DIRS) {
          const dx = t1[0] * d[0] + t2[0] * d[1] + n[0] * d[2], dy = t1[1] * d[0] + t2[1] * d[1] + n[1] * d[2], dz = t1[2] * d[0] + t2[2] * d[1] + n[2] * d[2];
          for (let s = 0; s < steps.length; s++) {
            const q = steps[s] * cell * reach;
            if (at(P[v] + n[0] * cell * 1.1 + dx * q, P[v + 1] + n[1] * cell * 1.1 + dy * q, P[v + 2] + n[2] * cell * 1.1 + dz * q)) { occ += 1 - s / (steps.length + 2); break; }
          }
        }
        const f = 1 - 0.55 * Math.min(1, occ / AO_DIRS.length) * (o.k || 1.25);
        const kf = Math.max(0.45, f) * (n[1] < -0.2 ? 0.92 : 1);
        C[v] *= kf; C[v + 1] *= kf; C[v + 2] *= kf;
      }
      g.attributes.color.needsUpdate = true;
    }
  }

  // a convex outline's corners cut: cut(i, role) gives [r, segs] (segs 1: a chamfer, more: rounded); roles, by place:
  // 'nose' (the frontmost), 'brow' (the roof's front), 'chin' (the belly's front), 'tail' (a rear corner), '' the rest
  function roles(P) {
    const xs = P.map((p) => p[0]), ys = P.map((p) => p[1]), x1 = Math.max(...xs), x0 = Math.min(...xs), y1 = Math.max(...ys), y0 = Math.min(...ys);
    const topF = Math.max(...P.filter((p) => p[1] > y1 - 1e-6).map((p) => p[0])), botF = Math.max(...P.filter((p) => p[1] < y0 + 1e-6).map((p) => p[0]));
    return P.map((p) => (p[0] > x1 - 1e-6 && p[1] > y0 + 1e-6 && p[1] < y1 - 1e-6 ? 'nose' : p[1] > y1 - 1e-6 && p[0] > topF - 1e-6 ? 'brow' : p[1] < y0 + 1e-6 && p[0] > botF - 1e-6 ? 'chin' : p[0] < x0 + 1e-6 ? 'tail' : ''));
  }
  function cutCorners(P, cut) {
    const R = roles(P), out = [];
    for (let i = 0; i < P.length; i++) {
      const a = P[(i + P.length - 1) % P.length], p = P[i], b = P[(i + 1) % P.length];
      let [r, n] = cut ? cut(i, R[i], p) : [0, 1];
      const la = Math.hypot(a[0] - p[0], a[1] - p[1]), lb = Math.hypot(b[0] - p[0], b[1] - p[1]);
      r = Math.min(r, la * 0.45, lb * 0.45);
      if (r < 1e-4) { out.push(p); continue; }
      const p0 = [p[0] + ((a[0] - p[0]) * r) / la, p[1] + ((a[1] - p[1]) * r) / la], p1 = [p[0] + ((b[0] - p[0]) * r) / lb, p[1] + ((b[1] - p[1]) * r) / lb];
      for (let k = 0; k <= n; k++) { const t = k / n; out.push([(1 - t) * (1 - t) * p0[0] + 2 * (1 - t) * t * p[0] + t * t * p1[0], (1 - t) * (1 - t) * p0[1] + 2 * (1 - t) * t * p[1] + t * t * p1[1]]); }
    }
    return out;
  }
  const area2 = (P) => { let s = 0; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; s += a[0] * b[1] - b[0] * a[1]; } return s; };
  // A slab body: a convex side outline (x, y) between two sides at z = ±zw(x, y), its edges along the sides bevelled
  // (o.c(x, y): the bevel's size there; o.nb: its steps, 1 a chamfer) and its outline's corners cut (o.cut). Sides cut
  // into bands at every height where the outline has a point (so the sides and the bevels share their vertices: no
  // T-junctions), the cross plates into strips of o.sub. Faces flat per plate.
  function slabBody(G, P0, o) {
    const sub = o.sub || 0.22, nb = o.nb || 1, zw = o.zw, col = o.col, cAt = typeof o.c === 'function' ? o.c : () => o.c || 0.03;
    let P = cutCorners(P0, o.cut);
    if (area2(P) < 0) P = P.slice().reverse();
    const n = P.length;
    // the bevel's inner line (Q) on the sides
    const Q = P.map((p, i) => {
      const a = P[(i + n - 1) % n], b = P[(i + 1) % n], e0 = vunit([p[0] - a[0], p[1] - a[1], 0]), e1 = vunit([b[0] - p[0], b[1] - p[1], 0]);
      const n0 = [-e0[1], e0[0]], n1 = [-e1[1], e1[0]], m = vunit([n0[0] + n1[0], n0[1] + n1[1], 0]), dt = Math.max(0.5, m[0] * n0[0] + m[1] * n0[1]), c = cAt(p[0], p[1]);
      return [p[0] + (m[0] * c) / dt, p[1] + (m[1] * c) / dt];
    });
    // the points round the outline: each edge cut every sub, then at every level any edge crosses
    let pts = [];
    for (let i = 0; i < n; i++) { const L = Math.hypot(P[(i + 1) % n][0] - P[i][0], P[(i + 1) % n][1] - P[i][1]), m = Math.max(1, Math.ceil(L / sub)); for (let k = 0; k < m; k++) pts.push([i, k / m]); }
    const qAt = (i, t) => { const a = Q[i], b = Q[(i + 1) % n]; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; };
    const ys = pts.map(([i, t]) => qAt(i, t)[1]), y0 = Math.min(...ys), y1 = Math.max(...ys);
    for (let y = y0 + sub; y < y1 - sub * 0.3; y += sub) ys.push(y);
    for (const y of o.levels || []) if (y > y0 && y < y1) ys.push(y);
    const lv = [...new Set(ys.map((y) => Math.round(y * 1e5) / 1e5))].sort((a, b) => a - b);
    const all = [];
    for (let k = 0; k < pts.length; k++) {
      const [i, t] = pts[k], t1 = k + 1 < pts.length && pts[k + 1][0] === i ? pts[k + 1][1] : 1, A = qAt(i, t), B = qAt(i, t1);
      all.push([i, t]);
      const ins = [];
      for (const y of lv) if ((y - A[1]) * (y - B[1]) < 0 && Math.abs(y - A[1]) > 1e-5 && Math.abs(y - B[1]) > 1e-5) ins.push(t + ((t1 - t) * (y - A[1])) / (B[1] - A[1]));
      ins.sort((a, b) => a - b);
      for (const u of ins) all.push([i, u]);
    }
    const M = all.length, q2 = all.map(([i, t]) => qAt(i, t)), p2 = all.map(([i, t]) => { const a = P[i], b = P[(i + 1) % n]; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; });
    const lvOf = (y) => { let best = 0; for (let k = 1; k < lv.length; k++) if (Math.abs(lv[k] - y) < Math.abs(lv[best] - y)) best = k; return best; };
    const top = Math.max(...p2.map((p) => p[1]));
    // the sides: bands between levels, zipped
    const rows = lv.map(() => []);
    for (let j = 0; j < M; j++) rows[lvOf(q2[j][1])].push({ x: q2[j][0], y: q2[j][1], b: true });
    for (let k = 0; k < lv.length; k++) {
      const R = rows[k].sort((a, b) => a.x - b.x);
      if (R.length === 2 && k > 0 && k < lv.length - 1) { const m = Math.ceil((R[1].x - R[0].x) / sub); for (let s = 1; s < m; s++) R.splice(s, 0, { x: R[0].x + ((R[R.length - 1].x - R[0].x) * s) / m, y: lv[k] }); }
    }
    for (const s of [1, -1]) {
      const z = (p) => s * zw(p.x, p.y);
      for (let k = 0; k + 1 < lv.length; k++) {
        const A = rows[k], B = rows[k + 1];
        if (!A.length || !B.length) continue;
        const ua = (i) => (A.length > 1 ? (A[i].x - A[0].x) / (A[A.length - 1].x - A[0].x || 1) : 0.5), ub = (j) => (B.length > 1 ? (B[j].x - B[0].x) / (B[B.length - 1].x - B[0].x || 1) : 0.5);
        let i = 0, j = 0;
        const tri = (p, q, r) => {
          const a = [p.x, p.y, z(p)], b = [q.x, q.y, z(q)], c = [r.x, r.y, z(r)];
          let nn = vcross(vsub(b, a), vsub(c, a));
          if (Math.hypot(...nn) < 1e-12) return;
          nn = vunit(nn);
          const fl = nn[2] * s < 0, N = fl ? vmul(nn, -1) : nn;
          G.region();
          const ia = G.v(a, N, col), ib = G.v(b, N, col), ic = G.v(c, N, col);
          if (fl) G.t(ia, ic, ib); else G.t(ia, ib, ic);
        };
        while (i < A.length - 1 || j < B.length - 1) {
          if (j >= B.length - 1 || (i < A.length - 1 && ua(i + 1) <= ub(j + 1))) { tri(A[i], B[j], A[i + 1]); i++; } else { tri(A[i], B[j], B[j + 1]); j++; }
        }
      }
    }
    // the bevels and the cross plates: one loft, round from the right side's bevel to the left's
    const ring = (s, th) => all.map((_, j) => { const q = q2[j], p = p2[j], f = Math.sin(th), zq = zw(q[0], q[1]), zp = zw(p[0], p[1]), c = cAt(p[0], p[1]); return [q[0] + (p[0] - q[0]) * f, q[1] + (p[1] - q[1]) * f, s * (zq + (zp - zq) * f - c * (1 - Math.cos(th)))]; });
    const Rg = [];
    for (let k = 0; k <= nb; k++) Rg.push(ring(1, (k / nb) * Math.PI / 2));
    const zmax = Math.max(...all.map((_, j) => zw(p2[j][0], p2[j][1]))), nc = Math.max(1, Math.ceil((2 * zmax) / sub)), A = Rg[nb], B = ring(-1, Math.PI / 2);
    for (let k = 1; k < nc; k++) Rg.push(A.map((p, j) => vlerp(p, B[j], k / nc)));
    for (let k = nb; k >= 0; k--) Rg.push(ring(-1, (k / nb) * Math.PI / 2));
    loft(G, Rg, col, { crease: o.crease != null ? o.crease : 0.5, center: o.center });
    return { P, Q, top };
  }
  // A cast body: rings up a profile ([[R, y], ...] bottom up), each round its axis by plan(a, y) (a = 0 forward, a factor
  // on R), roughened by noise (o.rough: metres), its roof closed by rings shrinking to the middle (all smooth)
  function castBody(G, prof, o) {
    const N = o.seg || 72, plan = o.plan || (() => 1), rough = o.rough != null ? o.rough : 0.01, R = [];
    const at = (r, y, a) => { const f = plan(a, y), x = Math.cos(a) * r * f, z = Math.sin(a) * r * f, e = rough ? (fbm(x * 2.6 + 4, y * 2.6, z * 2.6) - 0.5) * 2 * rough + (vnoise(x * 11, y * 11, z * 11) - 0.5) * rough * 0.5 : 0, k = r > 1e-3 ? (r * f + e + rough) / (r * f) : 1; return [x * k, y, z * k]; };
    for (const [r, y] of prof) R.push(Array.from({ length: N }, (_, i) => at(r, y, (i / N) * TAU)));
    const [rt, yt] = prof[prof.length - 1];
    for (let k = 1; k <= (o.roofRings || 4); k++) { const r = rt * (1 - k / ((o.roofRings || 4) + 0.15)); R.push(Array.from({ length: N }, (_, i) => at(r, yt, (i / N) * TAU))); }
    loft(G, R, o.col, { crease: o.crease != null ? o.crease : 0.9, capTop: true, capBot: true, center: [0, prof[0][1] - 0.5, 0] });
  }

  // ================================================================= hulls
  // A hull's armour is its outline's prism (plated: the hit and clash shape) in its bare texture; its frames: the glacis
  // (the longest plate facing forward: u up it from its foot, v out, w across), the lower front plate, the roof (u = x,
  // v = y, w = z from the roof's height), the back plate (u = y, v back, w = z) and each side (u = x, v out, w = y).
  // Sponsons (the overhaul): a tracked stock hull's upper hull reaches out over its tracks (as the real ones do) from the
  // tracks' tops (yf) to their outer edges (zo), its sides leaning in by SPONSON[look] a metre of height (0: upright),
  // never inside the hull's own sides; a StuG's panniers upright with its casemate set in above them.
  const SPONSON = { t34: 0.62, m4: 0, tiger: 0, stug: -1, leo1: 0.72, gepard: 0.72, m18: 0.42, bmp2: 0.28, shilka: 0.2, m1: 0.04 };
  function sponsonZw(d, look, sp, kk, hz) {
    const half = hz != null ? hz : (d.depth || 2) / 2, [zo, yf] = sp, k = kk != null ? kk : SPONSON[look];
    if (k === -1) { const yb = yf + 0.24; return { zw: (x, y) => (y < yb ? zo : Math.max(half, zo - 0.12 * Math.min(1, (y - yb) / 0.03) - Math.max(0, y - yb - 0.03) * 0.32)), levels: [yb, yb + 0.03], k: 0, zo, yf }; }
    const yk = k > 0 ? yf + (zo - half) / k : Infinity;
    return { zw: (x, y) => Math.max(half, zo - Math.max(0, y - yf) * k), levels: yk < d.h / 2 ? [yk] : [], k, zo, yf };
  }
  function hullGeom(d, c) {
    const w = d.w, h = d.h, D = d.depth || 2, t = h / 2, b = -h / 2, P = (d.outline || BOX_OUTLINE).map(([fx, fy]) => [fx * w, fy * h]);
    const R = d.real && d.real.sp, SP = R ? sponsonZw(d, null, [R.zo, R.yf], R.k, d.real.zl) : !d.real && c && c.sp && SPONSON[c.look] != null ? sponsonZw(d, c.look, c.sp) : null; // (a real hull: its own sponsons, exactly its solid's)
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
      rear: FR([-w / 2, 0, 0], [0, 1, 0], [-1, 0, 0], [0, 0, 1]), SP,
      side: (s) => { // (on a sponson: its face, leaning; w up it)
        if (!SP) return FR([0, 0, (s * D) / 2], [1, 0, 0], [0, 0, s], [0, 1, 0]);
        const k = SP.k, L = Math.hypot(1, k), z0 = SP.zo + SP.yf * k;
        return FR([0, 0, s * z0], [1, 0, 0], [0, k / L, s / L], [0, 1 / L, (-s * k) / L]);
      },
      // the outline's front at height y (the side's reach forward there)
      front: (y) => { let x = -Infinity; for (let i = 0; i < P.length; i++) { const A = P[i], B = P[(i + 1) % P.length]; if ((A[1] - y) * (B[1] - y) <= 0 && A[1] !== B[1]) x = Math.max(x, A[0] + ((B[0] - A[0]) * (y - A[1])) / (B[1] - A[1])); } return x === -Infinity ? w / 2 : x; },
    };
  }
  // the fittings every hull has by its era, then its look's own
  function hullFits(d, c) {
    const F = list(), H = hullGeom(d, c), look = (c && c.look) || '', era = eraOf(d, look), w = H.w, h = H.h, D = H.D, t = H.t, b = H.b, gl = H.gl;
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
  RECIPE.thull = { look: true, fits: hullFits, build: buildHull };
  // ---- the sculpted hull (the overhaul): its armour as plates, not the prism. Each look's form: the bevel along its
  // sides (c), its outline's corners cut by role (a T-34's rounded nose beam, a Sherman's round final-drive housing,
  // a Leopard's soft brow), weld beads along its seams, a Tiger's and a StuG's interlocked plate ends; a player's own
  // hull by its era. The body's far model is the same form, coarse (midOnly); the fine one is near.
  const HULL_FORM = {
    t34: { c: 0.035, cut: { nose: [0.16, 4], brow: [0.05, 1], chin: [0.06, 2], tail: [0.07, 2], '': [0.04, 1] }, weld: 1 },
    m4: { c: 0.045, cut: { nose: [0.22, 6], chin: [0.18, 4], brow: [0.08, 2], tail: [0.07, 2], '': [0.05, 2] }, weld: 1, housing: 1 },
    tiger: { c: 0.016, cut: { '': [0.02, 1] }, joints: 1, weld: 1 },
    stug: { c: (x, y, t) => (y > t - 0.01 ? 0.13 : 0.03), cut: { brow: [0.04, 1], nose: [0.05, 1], '': [0.03, 1] }, joints: 1, weld: 1 },
    m18: { c: 0.03, cut: { nose: [0.08, 2], '': [0.035, 1] }, weld: 1 },
    puma: { c: 0.025, cut: { '': [0.03, 1] }, weld: 1 },
    leo1: { c: 0.055, cut: { brow: [0.12, 3], nose: [0.09, 2], tail: [0.08, 2], '': [0.05, 1] }, weld: 1 },
    gepard: { c: 0.055, cut: { brow: [0.12, 3], nose: [0.09, 2], tail: [0.08, 2], '': [0.05, 1] }, weld: 1 },
    t72: { c: 0.04, cut: { nose: [0.08, 3], brow: [0.07, 2], chin: [0.06, 2], '': [0.04, 1] }, weld: 1 },
    m1: { c: 0.03, cut: { nose: [0.05, 1], brow: [0.05, 1], '': [0.03, 1] }, weld: 1 },
    shilka: { c: 0.035, cut: { nose: [0.06, 2], '': [0.035, 1] }, weld: 1 },
    bmp2: { c: 0.035, cut: { nose: [0.06, 2], brow: [0.05, 1], '': [0.035, 1] }, weld: 1 },
    brdm: { c: 0.045, cut: { nose: [0.1, 3], brow: [0.07, 2], '': [0.04, 1] }, weld: 1 },
    grad: { c: 0.045, cut: { nose: [0.1, 3], brow: [0.07, 2], '': [0.04, 1] }, weld: 1 },
    osa: { c: 0.045, cut: { nose: [0.1, 3], brow: [0.07, 2], '': [0.04, 1] }, weld: 1 },
  };
  const ERA_FORM = { ww2: { c: 0.03, cut: { nose: [0.08, 2], '': [0.035, 1] }, weld: 1 }, cold: { c: 0.04, cut: { brow: [0.07, 2], nose: [0.07, 2], '': [0.04, 1] }, weld: 1 }, modern: { c: 0.03, cut: { '': [0.03, 1] }, weld: 1 } };
  const formCut = (F) => (i, role) => F.cut[role] || F.cut[''] || [0.03, 1];
  // A real hull of several blocks (parts.js realPart): each its profile, its width by height (realZ), cut at its steps
  function realZ(Z, y) { if (y <= Z[0][0]) return Z[0][1]; for (let i = 1; i < Z.length; i++) if (y <= Z[i][0] && Z[i][0] > Z[i - 1][0]) return Z[i - 1][1] + ((Z[i][1] - Z[i - 1][1]) * (y - Z[i - 1][0])) / (Z[i][0] - Z[i - 1][0]); return Z[Z.length - 1][1]; }
  function realBlocks(d, K, g, look) {
    const F = HULL_FORM[look] || ERA_FORM[eraOf(d, look)], cf = typeof F.c === 'function' ? (x, y) => F.c(x, y, d.h / 2) : () => F.c, b = -d.h / 2;
    for (const B of d.real.blocks) {
      const Z = B.zs, steps = [];
      for (let i = 0; i + 1 < Z.length; i++) if (Math.abs(Z[i + 1][0] - Z[i][0]) < 1e-9) steps.push(Z[i][0]);
      const cuts = [-Infinity, ...steps, Infinity];
      for (let j = 0; j + 1 < cuts.length; j++) {
        let P = B.P; if (cuts[j] > -Infinity) P = clipY(P, cuts[j], 1); if (cuts[j + 1] < Infinity) P = clipY(P, cuts[j + 1], -1);
        if (P.length < 3) continue;
        const lo = cuts[j], zw = (x, y) => realZ(Z.filter((q, i) => !(Math.abs(q[0] - lo) < 1e-9 && Z[i + 1] && Math.abs(Z[i + 1][0] - lo) < 1e-9)), Math.max(y, lo + 1e-6)); // (above a step: its upper width)
        const levels = Z.map((q) => q[0]).filter((y) => y > lo + 1e-6 && y < cuts[j + 1] - 1e-6), col = skin(K, { g0: b, g1: b + d.h * 0.6, dust: 0.3 });
        slabBody(g.near, P, { zw, c: cf, nb: 2, cut: formCut(F), sub: 0.2, col, crease: 0.45, levels });
        slabBody(g.midOnly, P, { zw, c: cf, nb: 1, cut: (i, role) => [Math.min(0.06, formCut(F)(i, role)[0]), 1], sub: 50, col, crease: 0.45, levels });
      }
    }
  }
  function hullBody(d, K, g, look, c) {
    if (d.real && d.real.blocks) { g.at(); realBlocks(d, K, g, look); return; }
    const H = hullGeom(d, c), F = HULL_FORM[look] || ERA_FORM[eraOf(d, look)], half = H.D / 2, t = H.t, b = H.b;
    const cf = typeof F.c === 'function' ? (x, y) => F.c(x, y, t) : () => F.c;
    const col = skin(K, { g0: b, g1: b + H.h * 0.6, dust: 0.3 }), zw = () => half;
    g.at();
    slabBody(g.near, H.P, { zw, c: cf, nb: 2, cut: formCut(F), sub: 0.2, col, crease: 0.45 });
    slabBody(g.midOnly, H.P, { zw, c: cf, nb: 1, cut: (i, role) => [Math.min(0.06, formCut(F)(i, role)[0]), 1], sub: 50, col: skin(K, { g0: b, g1: b + H.h * 0.6, dust: 0.3 }), crease: 0.45 });
    if (H.SP) { // the sponsons: the outline above the tracks' tops, out to their edges, closed underneath
      const Ps = clipY(H.P, H.SP.yf, 1), col2 = skin(K, { g0: b, g1: b + H.h * 0.6, dust: 0.3 });
      if (Ps.length >= 3) {
        slabBody(g.near, Ps, { zw: H.SP.zw, c: cf, nb: 2, cut: formCut(F), sub: 0.2, col: col2, crease: 0.45, levels: H.SP.levels });
        slabBody(g.midOnly, Ps, { zw: H.SP.zw, c: cf, nb: 1, cut: (i, role) => [Math.min(0.06, formCut(F)(i, role)[0]), 1], sub: 50, col: col2, crease: 0.45, levels: H.SP.levels });
      }
    }
    // weld beads: along each seam across the hull (where its outline turns) and along each side's plate edges
    const beads = (P0, zwF) => {
      const bead = k(K.P, 0.86), R0 = roles(P0), P = cutCorners(P0, formCut(F)), o = area2(P) > 0 ? 1 : -1;
      for (let i = 0; i < P0.length; i++) {
        const a = P0[(i + P0.length - 1) % P0.length], p = P0[i], q = P0[(i + 1) % P0.length];
        if (R0[i] === 'chin' || (p[1] < b + 1e-6 && a[1] < b + 1e-6)) continue;
        const e0 = vunit([p[0] - a[0], p[1] - a[1], 0]), e1 = vunit([q[0] - p[0], q[1] - p[1], 0]);
        if (vdot(e0, e1) > 0.97 || formCut(F)(i, R0[i])[1] > 2) continue;
        const r = Math.min(formCut(F)(i, R0[i])[0], 0.06), m = [p[0] - (e0[0] - e1[0]) * r * 0.5, p[1] - (e0[1] - e1[1]) * r * 0.5], zz = zwF(m[0], m[1]) - cf(p[0], p[1]) * 0.8;
        g.fine.rod([m[0], m[1], -zz], [m[0], m[1], zz], 0.011, bead, 5);
      }
      for (const s of [-1, 1]) for (let i = 0; i < P.length; i++) {
        const p = P[i], q = P[(i + 1) % P.length];
        if ((p[1] < b + 0.02 && q[1] < b + 0.02) || Math.hypot(q[0] - p[0], q[1] - p[1]) < 0.12) continue;
        const nn = vunit([q[1] - p[1], -(q[0] - p[0]), 0]), L = 0.004 * o, zp = s * (zwF(p[0], p[1]) - cf(p[0], p[1]) * 0.55), zq = s * (zwF(q[0], q[1]) - cf(q[0], q[1]) * 0.55);
        g.fine.rod([p[0] + nn[0] * L, p[1] + nn[1] * L, zp], [q[0] + nn[0] * L, q[1] + nn[1] * L, zq], 0.009, bead, 4);
      }
    };
    if (F.weld) { if (H.SP) { const Ps = clipY(H.P, H.SP.yf, 1); if (Ps.length >= 3) beads(Ps, H.SP.zw); } else beads(H.P, zw); }
    if (F.joints) { // interlocked plate ends: the sides' front edges stand forward of the front plates in steps
      const y00 = H.SP ? H.SP.yf : b, hh = t - y00;
      for (const s of [-1, 1]) for (let j = 0; j < 5; j++) {
        const y0 = y00 + 0.08 + ((hh - 0.16) * j) / 5, y1 = y0 + (hh - 0.16) / 10, x = H.front((y0 + y1) / 2), zo = H.SP ? H.SP.zw(x, (y0 + y1) / 2) : half;
        g.near.box(x - 0.02, x + 0.05, y0, y1, Math.min(s * zo - 0.07 * s, s * zo), Math.max(s * zo - 0.07 * s, s * zo), k(K.P, 0.93));
      }
    }
    if (F.housing) { // a Sherman's bolted final-drive housing: its flanges' bolts across the nose
      const ys = [b + H.h * 0.18, b + H.h * 0.46];
      for (const y of ys) { const x = H.front(y) + 0.005; for (let j = 0; j < 13; j++) { const z = -half * 0.86 + (half * 1.72 * j) / 12; g.fine.cyl([x - 0.01, y, z], [x + 0.02, y, z], 0.022, 0.02, k(K.P, 0.8), { seg: 6 }); } g.near.box(x - 0.03, x + 0.012, y - 0.03, y + 0.03, -half * 0.92, half * 0.92, k(K.P, 0.92)); }
    }
  }
  function buildHull(d, S, c) {
    const K = colours(S), g = builders(S), look = (c && c.look) || '';
    dress(hullFits(d, c || { look: '', side: 1 }), c, g, K);
    hullBody(d, K, g, look, c);
    return nodeAO(pieces(g));
  }
  // a node whose pieces have their ambient occlusion baked (the far model's from itself and the mid run)
  function nodeAO(L, subs, extra) {
    const far = L.filter((e) => e[2] === 'midOnly'), mid = L.filter((e) => e[2] === 'mid'), rest = L.filter((e) => e[2] !== 'midOnly');
    aoBake(rest);
    if (far.length) aoBake(far, { occ: mid });
    return node(L, subs, extra);
  }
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
  // A real turret's surface (parts.js realPart: its rings, a superellipse each): the radius about its ring's axis at polar
  // angle a and height y (part frame), between rings straight; and the roof's height over (x, z)
  function realRad(d, a, y) {
    const S = d.real.spec;
    if (y <= S[0][0]) return realRingR(S[0], a);
    for (let i = 1; i < S.length; i++) if (y <= S[i][0]) { const u = (y - S[i - 1][0]) / (S[i][0] - S[i - 1][0] || 1); return realRingR(S[i - 1], a) * (1 - u) + realRingR(S[i], a) * u; }
    return realRingR(S[S.length - 1], a);
  }
  function realTop(d, x, z) {
    const S = d.real.spec, X = x - d.real.ax, rho = Math.hypot(X, z), a = Math.atan2(z, X);
    for (let i = S.length - 1; i > 0; i--) { const r1 = realRad(d, a, S[i][0]), r0 = realRad(d, a, S[i - 1][0]); if (rho <= r1) return S[i][0]; if (rho <= r0) return S[i - 1][0] + ((S[i][0] - S[i - 1][0]) * (r0 - rho)) / (r0 - r1 || 1); }
    return S[0][0];
  }
  // a turret's wall at height y: its axis's x and its radius by polar angle (a cast turret's lathe and plan, or a real one's rings)
  const wallOf = (d, look, y) => (d.real ? { cx: d.real.ax, R: (a) => realRad(d, a, y) } : { cx: 0, R: (a) => castR(d, y) * turretPlan(look, d)(a) }); // (a real one's rings)
  // A real turret's body: lofted up its rings (the plan's radius by polar angle, a casting's skin on a cast one), its roof
  // closed in rings; an open one's walls (real.open thick) over their rim and down their insides, no roof
  function realTurretBody(d, K, g) {
    const S = d.real.spec, b = -d.h / 2, col = skin(K, { g0: b - 0.9, g1: b + 0.15, dust: 0.36 }), cast = d.style === 'cast', open = d.real.open;
    const ring = (y, N, rough, inset) => Array.from({ length: N }, (_, i) => {
      const a = (i / N) * TAU, R = Math.max(0.02, realRad(d, a, y) - (inset || 0)), x = Math.cos(a) * R, z = Math.sin(a) * R;
      const e = rough ? (fbm(x * 2.6 + 4, y * 2.6, z * 2.6) - 0.5) * 2 * rough + (vnoise(x * 11, y * 11, z * 11) - 0.5) * rough * 0.5 : 0, k = (R + Math.max(0, e)) / R;
      return [x * k, y, z * k];
    });
    const ys = []; for (let i = 0; i < S.length; i++) { if (i) for (let k = 1; k < 3; k++) ys.push(S[i - 1][0] + ((S[i][0] - S[i - 1][0]) * k) / 3); ys.push(S[i][0]); }
    g.at([d.real.ax, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]);
    for (const [G, N, sub] of [[g.near, 72, true], [g.midOnly, 24, false]]) {
      const yy = sub ? ys : S.map((r) => r[0]), rough = sub && cast ? 0.01 : 0, R = yy.map((y) => ring(y, N, rough));
      if (!open) { // the roof: rings in to the middle at the top's height
        const yt = yy[yy.length - 1], n = sub ? 4 : 1;
        for (let k = 1; k <= n; k++) R.push(ring(yt, N, 0, 0).map(([x, y, z]) => [x * (1 - k / (n + 0.15)), y, z * (1 - k / (n + 0.15))]));
        loft(G, R, col, { crease: cast ? 0.9 : 0.45, capTop: true, capBot: true, center: [0, yy[0] - 0.5, 0] });
      } else {
        loft(G, R, col, { crease: 0.45, capBot: true, center: [0, yy[0] - 0.5, 0] });
        const yt = yy[yy.length - 1], top = ring(yt, N, 0, 0), inr = ring(yt, N, 0, open), inb = ring(yy[0] + 0.02, N, 0, open);
        loft(G, [top, inr], k(K.P, 0.9), { crease: 0.3, center: [0, yt - 3, 0] }); // (the rim)
        loft(G, [inr, inb], k(K.P, 0.78), { crease: 0.45, inside: true, center: [0, (yt + yy[0]) / 2, 0] }); // (the walls' insides)
      }
    }
    const C = d.real.collar; // (the casting's foot round the ring)
    if (C) loft(g.mid, C.map((r) => realRingPts(r, 48)), col, { crease: 0.5, capBot: true, capTop: true, center: [0, C[0][0] - 0.5, 0] });
    g.at();
  }
  function turretFits(d, c) {
    const F = list(), look = (c && c.look) || '', era = eraOf(d, look), cast = d.shape === 'tcast' || !!d.real, w = d.w, h = d.h, D = d.depth || w, t = h / 2, b = -h / 2;
    const Pp = cast ? null : (d.outline || BOX_OUTLINE).map(([fx, fy]) => [fx * w, fy * h]);
    const xr = cast ? 0 : Math.max(...Pp.filter((q) => q[1] >= t - 1e-6).map((q) => q[0])), xl = cast ? 0 : Math.min(...Pp.filter((q) => q[1] >= t - 1e-6).map((q) => q[0]));
    // the seat at (x, z): the roof's height there, and how far a fitting's foot must reach down to meet a sloping roof
    const pl = cast ? turretPlan(look, d) : () => 1, TF = cast ? null : turretForm(d, look);
    const seat = (x, z, r) => {
      if (!cast) return [t, 0.01];
      if (d.real) { const y = realTop(d, x, z); let lo = y; for (const [ex, ez] of [[r, 0], [-r, 0], [0, r], [0, -r]]) lo = Math.min(lo, realTop(d, x + ex, z + ez)); return [y, Math.max(0.01, y - lo)]; }
      const f = pl(Math.atan2(z, x)), q = Math.hypot(x, z) / f, y = castTop(d, q); return [y, Math.max(0.01, y - castTop(d, q + r / f))];
    };
    const roofAt = (id, x, z, r, hg, f) => { const [y, dn] = seat(x, z, r); F.fit(id, [x - r * 1.25, x + r * 1.25, y - dn, y + hg, z - r * 1.25, z + r * 1.25], (g, K) => { g.at([x, y, z], [1, 0, 0], [0, 1, 0], [0, 0, 1]); f(g, K, dn); g.at(); }); };
    const ww2 = era === 'ww2', modern = era === 'modern';
    // ---- the roof's fittings from GV_ROOF
    for (const [kd, fx, fz, sz, hg] of (GV_ROOF[d.type] || (d.real && d.real.roof)) || []) {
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
      if (cast) { const y = b + h * 0.62, Wl = wallOf(d, look, y), cx = Wl.cx, R0 = Math.max(Wl.R(0), Wl.R(Math.PI)); F.fit('gr' + s, [cx - R0 - 0.08, cx + R0 * 0.3, y - 0.05, y + 0.05, s > 0 ? 0 : -R0 - 0.08, s > 0 ? R0 + 0.08 : 0], (g, K) => { let pv = null; for (let i = 0; i <= 8; i++) { const a = s * (Math.PI * 0.42 + (i / 8) * Math.PI * 0.48), Ra = Wl.R(a), q = [cx + Math.cos(a) * (Ra + 0.06), y, Math.sin(a) * (Ra + 0.06)]; if (pv) g.fine.rod(pv, q, 0.011, K.Pd, 5); if (i === 0 || i === 8 || i === 4) g.fine.rod([cx + Math.cos(a) * Ra * 0.98, y, Math.sin(a) * Ra * 0.98], q, 0.009, K.Pd, 4); pv = q; } }); }
      else F.fit('gr' + s, [xl + 0.1, xr - 0.15, t - 0.25, t - 0.1, s * D / 2 - 0.08, s * D / 2 + 0.08], (g, K) => { const y = t - 0.18, zA = (x) => s * (TF.zw(x, y) + 0.06); g.fine.rod([xl + 0.15, y, zA(xl + 0.15)], [xr - 0.25, y, zA(xr - 0.25)], 0.011, K.Pd, 5); for (const x of [xl + 0.15, (xl + xr) / 2, xr - 0.25]) g.fine.rod([x, y, s * TF.zw(x, y)], [x, y, zA(x)], 0.009, K.Pd, 4); });
    }
    // ---- each look's own
    const back = cast ? -w / 2 : xl, side = (s) => FR([0, 0, s * (TF ? TF.zw((xl + xr) / 2, 0) : D / 2)], [1, 0, 0], [0, 0, s], [0, 1, 0]);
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
      for (const s of [-1, 1]) { const y = b + h * 0.4, Wl = wallOf(d, look, y), x = Wl.cx, R0 = Wl.R(s * Math.PI / 2); F.fit('pp' + s, [x - 0.1, x + 0.1, y - 0.06, y + 0.06, s * R0 - 0.08, s * R0 + 0.08], (g, K) => { g.near.cyl([x, y, s * R0 * 0.96], [x, y, s * (R0 + 0.045)], 0.055, 0.05, K.Pd, { seg: 10 }); g.fine.cyl([x, y, s * (R0 + 0.04)], [x, y, s * (R0 + 0.05)], 0.022, 0.022, K.black, { seg: 8 }); }); }
    } else if (look === 'm4') {
      roofAt('lh', w * 0.05, D * 0.22, 0.26, 0.06, () => {}); // (the loader's hatch is GV_ROOF's)
      F.fit('ab', [-w / 2 - 0.05, -w / 2 + 0.25, t - 0.2, t + 0.12, -D * 0.2, -D * 0.06], (g, K) => { g.near.cyl([-w / 2 + 0.12, castTop(d, w / 2 - 0.12) - 0.04, -D * 0.13], [-w / 2 + 0.12, castTop(d, w / 2 - 0.12) + 0.08, -D * 0.13], 0.06, 0.05, K.steelD, { seg: 10 }); }); // the antenna's base
      for (const s of [1]) { const y = b + h * 0.45, R0 = castR(d, y) * pl(s * Math.PI / 2); F.fit('pp', [-0.4, -0.2, y - 0.06, y + 0.06, s * R0 - 0.08, s * R0 + 0.08], (g, K) => g.near.cyl([-0.3, y, s * R0 * 0.96], [-0.3, y, s * (R0 + 0.04)], 0.07, 0.065, K.Pd, { seg: 10 })); }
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
  RECIPE.tturret = { look: true, fits: turretFits, build: (d, S, c) => buildTurret(d, S, c) };
  // ---- the sculpted turrets (the overhaul). A cast turret is lofted up its profile (castProfile: the hit lathe's) but
  // round a plan of its own (TURRET_PLAN: a T-34-85's long turret with its flat-sided bustle, a Sherman's round one with
  // its overhang, a Leopard 1's long pointed one, a T-72's low dome), its surface the casting's (a little noise in its
  // radius); a plate turret is a slab body whose sides lean in and, on some, close to the back (TURRET_FORM: a Tiger's
  // horseshoe, an Abrams' faceted cheeks); an open one (the M18's) is plates with their edges and insides.
  const ell = (a, az) => 1 / Math.sqrt(Math.cos(a) ** 2 + (Math.sin(a) / az) ** 2);
  const TURRET_PLAN = {
    t34: (a) => ell(a, 0.86) + 0.07 * Math.max(0, -Math.cos(a)) ** 6,
    m4: (a) => ell(a, 0.94) + 0.1 * Math.max(0, -Math.cos(a)) ** 5 + 0.03 * Math.max(0, Math.sin(a) * Math.cos(a)) * 2,
    leo1: (a) => ell(a, 0.8) * (1 - 0.06 * Math.max(0, Math.cos(a)) ** 3 * Math.abs(Math.sin(a))) + 0.12 * Math.max(0, -Math.cos(a)) ** 4,
    gepard: (a) => ell(a, 0.9),
    t72: (a) => ell(a, 0.97) + 0.02 * Math.max(0, -Math.cos(a)) ** 3,
  };
  // (never more than 4 cm inside the hit lathe anywhere: what you see is what you hit, to within a shell's width)
  const turretPlan = (look, d) => { const f = TURRET_PLAN[look] || ((a) => ell(a, 0.92)), lo = 1 - 0.04 / Math.max(0.3, ((d && d.w) || 2.6) / 2); return (a) => Math.max(lo, f(a)); };
  function turretForm(d, look) {
    const w = d.w, h = d.h, D = d.depth || w, b = -h / 2, half = D / 2;
    const Pp = (d.outline || BOX_OUTLINE).map(([fx, fy]) => [fx * w, fy * h]), xl = Math.min(...Pp.map((p) => p[0])), xr = Math.max(...Pp.map((p) => p[0]));
    const lean = (y, k) => ((y - b) / h) * k;
    let zw = (x, y) => half - lean(y, 0.06);
    if (look === 'tiger') { const xc = xl + (xr - xl) * 0.45; zw = (x, y) => half * (1 - 0.3 * clamp((xc - x) / (xc - xl), 0, 1) ** 2) - lean(y, 0.02); }
    else if (look === 'm1') { const x0 = xl + (xr - xl) * 0.55; zw = (x, y) => half - Math.max(0, x - x0) * 0.34 - lean(y, 0.07); }
    else if (look === 'bmp2' || look === 'puma' || look === 'brdm') zw = (x, y) => half - lean(y, 0.16) - Math.max(0, x - xr * 0.4) * 0.12;
    else if (look === 'shilka' || look === 'osa') zw = (x, y) => half - lean(y, 0.1);
    const zw0 = zw; // (never more than 2.5 cm inside the hit prism, a bevel's 3 more at an edge)
    return { Pp, zw: (x, y) => Math.max(half - 0.025, zw0(x, y)), xl, xr, half };
  }
  const TURRET_C = { tiger: 0.025, m1: 0.03, bmp2: 0.03, shilka: 0.03 };
  function turretBody(d, K, g, look) {
    const T = turretForm(d, look), b = -d.h / 2, col = skin(K, { g0: b - 0.9, g1: b + 0.15, dust: 0.36 });
    g.at();
    if (d.armour && d.armour.open) { openTurret(d, K, g, T, col); return; }
    const c = TURRET_C[look] || 0.03, cut = (i, role) => (role === 'brow' ? [0.06, 2] : [0.035, 1]);
    slabBody(g.near, T.Pp, { zw: T.zw, c, nb: 2, cut, sub: 0.14, col, crease: 0.45 });
    slabBody(g.midOnly, T.Pp, { zw: T.zw, c, nb: 1, cut, sub: 50, col, crease: 0.45 });
  }
  // an open-topped turret: its walls, floor and the plates' edges (the inside a shade paler)
  function openTurret(d, K, g, T, col) {
    const h = d.h, b = -h / 2, t = h / 2, th = 0.025, P = T.Pp, xf = (y) => { let x = -Infinity; for (let i = 0; i < P.length; i++) { const A = P[i], B = P[(i + 1) % P.length]; if ((A[1] - y) * (B[1] - y) <= 0 && A[1] !== B[1]) x = Math.max(x, A[0] + ((B[0] - A[0]) * (y - A[1])) / (B[1] - A[1])); } return x; };
    const xb = T.xl, inside = skin(K, { g0: b - 2, g1: b - 1, dust: 0.1 }, k(K.P, 1.05));
    for (const G of [g.near, g.midOnly]) {
      const sub = G === g.near ? 0.16 : 50;
      for (const s of [-1, 1]) {
        const pts = [[xb, b], [xf(b), b], [xf(t), t], [xb, t]].map(([x, y]) => [x, y, s * T.zw(x, y)]);
        plate(G, pts, [0, 0, s], th, col, sub, { edges: true, back: true, backCol: inside });
      }
      const Z = (x, y, s) => [x, y, s * T.zw(x, y)];
      plate(G, [Z(xf(b), b, 1), Z(xf(b), b, -1), Z(xf(t), t, -1), Z(xf(t), t, 1)], [1, 0.3, 0], th, col, sub, { edges: true, back: true, backCol: inside });
      plate(G, [Z(xb, b, 1), Z(xb, b, -1), Z(xb, t * 0.4, -1), Z(xb, t * 0.4, 1)], [-1, 0, 0], th, col, sub, { edges: true, back: true, backCol: inside });
      face(G, [Z(xb, b + th, 1), Z(xf(b), b + th, 1), Z(xf(b), b + th, -1), Z(xb, b + th, -1)], inside, sub, [0, 1, 0]);
      face(G, [Z(xb, b, 1), Z(xf(b), b, 1), Z(xf(b), b, -1), Z(xb, b, -1)], col, sub, [0, -1, 0]);
    }
  }
  function castTurretBody(d, K, g, look) {
    const plan = turretPlan(look, d), prof = castProfile(d), b = -d.h / 2, col = skin(K, { g0: b - 0.9, g1: b + 0.15, dust: 0.36 });
    g.at();
    castBody(g.near, prof, { seg: 72, plan: (a) => plan(a), rough: look === 't72' || look === 'm4' || look === 't34' ? 0.012 : 0.008, col, roofRings: 5 });
    castBody(g.midOnly, prof.filter((_, i) => i % 4 === 0 || i === prof.length - 1), { seg: 20, plan: (a) => plan(a), rough: 0, col, roofRings: 1 });
    if (look === 't34' || look === 'm4') { // the casting's seam round its middle, and the foundry's raised numbers
      const y = b + d.h * 0.35, R0 = castR(d, y), N = 64;
      for (let i = 0; i < N; i++) { const a0 = (i / N) * TAU, a1 = ((i + 1) / N) * TAU; g.fine.rod([Math.cos(a0) * R0 * plan(a0) * 1.003, y, Math.sin(a0) * R0 * plan(a0) * 1.003], [Math.cos(a1) * R0 * plan(a1) * 1.003, y, Math.sin(a1) * R0 * plan(a1) * 1.003], 0.008, k(K.P, 0.9), 4); }
      const a = -0.6, R1 = castR(d, b + d.h * 0.55) * plan(a);
      for (let i = 0; i < 4; i++) { const aa = a + i * 0.035, x = Math.cos(aa) * R1, z = Math.sin(aa) * R1; g.fine.box(x - 0.012, x + 0.012, b + d.h * 0.5, b + d.h * 0.6, z - 0.012, z + 0.012, k(K.P, 0.93)); }
    }
  }
  function buildTurret(d, S, c) {
    const K = colours(S), g = builders(S), look = (c && c.look) || '';
    dress(turretFits(d, c || { look: '', side: 1 }), c, g, K);
    if (d.real) realTurretBody(d, K, g); else if (d.shape === 'tcast') castTurretBody(d, K, g, look); else turretBody(d, K, g, look);
    return nodeAO(pieces(g));
  }
  RECIPE.tcast = { look: true, fits: turretFits, build: (d, S, c) => buildTurret(d, S, c) };

  // ================================================================= guns
  // A tank gun (weapon kind tgun), laid out as before (gunLayout: the same trunnion, mantlet and barrel's reach, the same
  // nodes yaw, pitch and recoil), now in the vehicle's paint as real guns are: the barrel's lathe with its bore, sleeves and
  // clamps, a bore evacuator or a muzzle brake with its ports; the mantlet each machine had (a cast bell, a rotor shield, a
  // Tiger's slab, a pig's head, a modern box with its canvas boot), its sight's and coaxial gun's apertures.
  // Gun space: +y up the barrel; +x is down once it goes on at rot 3 (up is -x), z across.
  const NO_BRAKE = new Set(['t34']); // (the T-34-85's 85 mm had no muzzle brake)
  const MANTLET = { t34: 'bell', m4: 'rotor', tiger: 'slab', stug: 'pig', m18: 'bell', puma: 'pig', leo1: 'cast', gepard: 'cast', t72: 'boot', m1: 'box', bmp2: 'boot', shilka: 'boot' };
  function buildGun(d, S, c) {
    const look = (c && c.look) || '', era = eraOf(d, look), G0 = gunLayout(d), ty = G0.ty, K = colours(S);
    const G = G0.brake && NO_BRAKE.has(look) ? Object.assign({}, G0, { brake: null, muzzle: { y0: G0.y1 - 0.07, r: G0.rm * 1.1 } }) : G0; // (a gun that had none on the real machine: a plain muzzle)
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
  RECIPE.tgun = { look: true, only: (d) => !!(d.weapon && (d.weapon.kind === 'tgun' || d.weapon.kind === 'agun')), fits: () => [], build: (d, S, c) => (d.weapon.kind === 'agun' ? buildAgun(d, S, c) : buildGun(d, S, c)) };
  // ---- machine guns and autocannons (weapon kind agun; the overhaul): laid out as before (gunLayout: the same trunnion,
  // box, barrels, can and post; the nodes yaw, pitch and recoil). A coaxial MG a receiver and a jacketed or plain barrel;
  // a pintle gun (a heavy MG on its post down to the roof: ctx drop) its receiver with the feed cover and charging handle,
  // a finned or sleeved barrel and a brake, the ammunition box on its tray and the spade grips; an autocannon its cradle
  // in the paint, a ribbed barrel with a sleeve where it leaves the cradle and a slotted brake; the quad mount four jacketed
  // barrels. Gun space as the main gun's: +y up the barrel, +x down once it goes on at rot 3.
  function buildAgun(d, S, c) {
    const G = gunLayout(d), ty = G.ty, K = colours(S), look = (c && c.look) || '', era = eraOf(d, look), Y = (y) => y - ty;
    const root = builders(S), pit = builders(S), rec = builders(S), st = G.st, pin = st === 'pintle', mg = st === 'mg' || pin, quad = st === 'quad';
    const metal = K.gun, metalL = K.gunL, bore = K.black, paint = K.P, dark = k(K.P, 0.7);
    const B = G.box;
    if (mg) { // ---- the receiver (on recoil with its barrel: a machine gun's whole body jumps a little)
      const hx = B.hx, hz = B.hz, y0 = Y(B.y0), y1 = Y(B.y1), L0 = y1 - y0, R = rec;
      R.mid.box(-hx, hx, y0, y1, -hz, hz, metal);
      R.near.box(-hx - 0.012, -hx, y0 + L0 * 0.15, y1 - L0 * 0.1, -hz * 0.8, hz * 0.8, metalL); // the feed cover (on top: -x)
      R.fine.cyl([-hx - 0.012, y0 + L0 * 0.16, -hz * 0.85], [-hx - 0.012, y0 + L0 * 0.16, hz * 0.85], 0.01, 0.01, metalL, { seg: 6 }); // (its hinge)
      R.near.box(-hx * 0.4, hx * 0.4, y0 + L0 * 0.45, y0 + L0 * 0.6, hz, hz + 0.05, metalL); // the charging handle's slide
      R.fine.cyl([0, y0 + L0 * 0.55, hz + 0.05], [0, y0 + L0 * 0.55, hz + 0.09], 0.012, 0.012, metal, { seg: 6 });
      R.near.box(-hx * 0.7, hx * 0.7, y1 - 0.004, y1 + 0.03, -hz * 0.7, hz * 0.7, metalL); // the barrel's trunnion block
      if (pin) { // the back plate and its spade grips, the trigger between
        R.mid.box(-hx * 0.9, hx * 0.9, y0 - 0.025, y0, -hz * 0.95, hz * 0.95, metalL);
        for (const s of [-1, 1]) { R.near.rod([0, y0 - 0.02, s * hz * 0.55], [0, y0 - 0.09, s * hz * 0.75], 0.011, metal, 6); R.near.cyl([-0.035, y0 - 0.1, s * hz * 0.75], [0.035, y0 - 0.1, s * hz * 0.75], 0.016, 0.016, K.wood, { seg: 8, smooth: true }); }
        R.fine.box(-0.012, 0.012, y0 - 0.06, y0 - 0.02, -0.01, 0.01, metalL);
      }
    } else if (B) { // ---- an autocannon's cradle (on pitch, in the paint): a long box, chamfered, its sides ribbed; the quad's mount
      const hx = B.hx, hz = B.hz, y0 = Y(B.y0), y1 = Y(B.y1), L0 = y1 - y0, P = pit;
      P.at();
      const out = [[-hx, y0], [hx, y0], [hx, y1 - L0 * 0.12], [hx * 0.7, y1], [-hx * 0.7, y1], [-hx, y1 - L0 * 0.12]];
      slabBody(P.near, out, { zw: () => hz, c: 0.02, nb: 1, cut: () => [0.015, 1], sub: 0.16, col: skin(K, { g0: -9, g1: -8, dust: 0.25 }) });
      P.midOnly.slab(out, -hz, hz, paint);
      for (let i = 1; i < 5; i++) { const y = y0 + (L0 * i) / 5; for (const s of [-1, 1]) P.fine.box(-hx * 0.8, hx * 0.8, y - 0.012, y + 0.012, s * hz, s * (hz + 0.012), dark); }
      if (quad) for (const s of [-1, 1]) { P.near.box(-hx * 0.9, hx * 0.2, y0 + L0 * 0.1, y0 + L0 * 0.7, s * hz, s * (hz + 0.12), k(K.P, 0.92)); P.fine.box(-hx * 0.85, -hx * 0.75, y0 + L0 * 0.2, y0 + L0 * 0.6, s * (hz + 0.12), s * (hz + 0.13), dark); } // (its feed chutes either side)
    }
    // ---- the barrels (on recoil)
    for (const [bx, bz] of G.barrels) {
      const r0 = G.rb, r1 = G.rm, ya = Y(G.y0), yb = Y(G.y1), L = yb - ya, R = rec, H = G.hider, col = mg ? metal : paint, colD = mg ? metal : dark;
      R.mid.frame([bx, 0, bz], [1, 0, 0], [0, 1, 0], [0, 0, 1]);
      R.mid.cyl([0, ya - 0.01, 0], [0, H ? Y(H.y0) : yb, 0], r0, r1, col, { seg: 10, smooth: true });
      R.mid.frame();
      if (H) { // the flash hider or brake, its slots
        const hy0 = Y(H.y0), hr = H.r;
        R.mid.cyl([bx, hy0, bz], [bx, yb, bz], hr, hr * 0.96, colD, { seg: 12, smooth: true, caps: [true, false] });
        R.near.cyl([bx, yb - 0.004, bz], [bx, yb + 0.001, bz], hr * 0.62, hr * 0.62, bore, { seg: 10 });
        const ns = pin || !mg ? 3 : 2;
        for (let i = 0; i < ns; i++) { const yy = hy0 + ((yb - hy0) * (i + 0.6)) / (ns + 0.4); for (const s of [-1, 1]) R.near.box(bx - hr * 0.5, bx + hr * 0.5, yy - (yb - hy0) * 0.08, yy + (yb - hy0) * 0.08, bz + s * hr * 0.78, bz + s * hr * 1.005, bore); }
      }
      if (G.jacket) { // a quad's cooling jacket: slotted
        const J = G.jacket, y0 = Y(J.y0), y1 = Y(J.y1);
        R.mid.cyl([bx, y0, bz], [bx, y1, bz], J.r, J.r * 0.92, paint, { seg: 12, smooth: true });
        for (let i = 0; i < 5; i++) { const yy = y0 + ((y1 - y0) * (i + 0.5)) / 5; R.fine.cyl([bx, yy - 0.01, bz], [bx, yy + 0.01, bz], J.r * 1.04, J.r * 1.04, dark, { seg: 12, caps: [false, false] }); }
      } else if (!mg) { // an autocannon's sleeve out of the cradle and the barrel's rib rings
        R.mid.cyl([bx, ya - 0.01, bz], [bx, ya + L * 0.18, bz], r0 * 1.55, r0 * 1.4, paint, { seg: 12, smooth: true });
        for (const f of [0.35, 0.55, 0.75]) { const yy = ya + L * f, r = r0 + (r1 - r0) * f; R.fine.cyl([bx, yy - 0.012, bz], [bx, yy + 0.012, bz], r * 1.22, r * 1.22, dark, { seg: 10 }); }
      } else if (pin) { // a heavy MG's barrel: cooling fins at its root (a ww2 or cold-war gun) or a perforated sleeve (modern)
        if (era === 'modern') { R.near.cyl([bx, ya, bz], [bx, ya + L * 0.3, bz], r0 * 1.55, r0 * 1.55, metalL, { seg: 10, smooth: true }); for (let i = 0; i < 4; i++) for (const s of [-1, 1]) R.fine.box(bx - r0 * 0.5, bx + r0 * 0.5, ya + L * (0.04 + i * 0.07), ya + L * (0.08 + i * 0.07), bz + s * r0 * 1.4, bz + s * r0 * 1.57, bore); }
        else for (let i = 0; i < 7; i++) { const yy = ya + 0.02 + i * 0.045; R.near.cyl([bx, yy - 0.008, bz], [bx, yy + 0.008, bz], r0 * 2, r0 * 2, metal, { seg: 12 }); }
        R.near.box(bx - r0 * 2.6, bx - r0 * 1.2, ya + L * 0.06, ya + L * 0.16, bz - 0.012, bz + 0.012, metal); // its carrying handle's post
        R.near.cyl([bx - r0 * 2.6, ya + L * 0.03, bz], [bx - r0 * 2.6, ya + L * 0.2, bz], 0.011, 0.011, metal, { seg: 6 });
        R.fine.box(bx - r0 * 3.4, bx - r0 * 1.2, yb - 0.1, yb - 0.08, bz - 0.006, bz + 0.006, metal); // the front sight
      } else if (era === 'ww2') { // a WWII coaxial gun's jacket: perforated
        R.near.cyl([bx, ya, bz], [bx, ya + L * 0.55, bz], r0 * 1.8, r0 * 1.8, metal, { seg: 10, smooth: true });
        for (let i = 0; i < 5; i++) R.fine.cyl([bx, ya + L * (0.06 + i * 0.1) - 0.006, bz], [bx, ya + L * (0.06 + i * 0.1) + 0.006, bz], r0 * 1.86, r0 * 1.86, bore, { seg: 10, caps: [false, false] });
      }
    }
    // ---- the ammunition box on its tray (on recoil, beside the receiver)
    if (G.can) {
      const A = G.can, y0 = Y(A.y0), y1 = Y(A.y1), z = A.z, gz = 0.05;
      rec.mid.box(A.x0, A.x1, y0, y1, z - gz, z + gz, K.olive);
      rec.near.box(A.x0 - 0.008, A.x0, y0 + 0.01, y1 - 0.01, z - gz + 0.006, z + gz - 0.006, k(K.olive, 0.85)); // its lid
      rec.fine.box(A.x0 - 0.02, A.x0 - 0.008, (y0 + y1) / 2 - 0.04, (y0 + y1) / 2 + 0.04, z - 0.01, z + 0.01, metal); // its handle
      rec.fine.box(A.x0 - 0.004, A.x0, y1 - 0.04, y1 - 0.004, z - gz - 0.004, z + gz + 0.004, k(K.olive, 0.7)); // its latch
      rec.near.box(A.x0 + 0.01, A.x0 + 0.03, y1 - 0.02, y1 + 0.05, z - gz, z - 0.02, metalL); // the belt's chute into the gun
    }
    // ---- the cradle and the pintle (on the post: root)
    if (G.post) {
      const Pp = G.post, drop = Math.max(0, (c && c.drop) || 0), x1 = Pp.x1 + drop;
      root.mid.cyl([0, ty, 0], [x1, ty, 0], Pp.r, Pp.r * 1.1, metal, { seg: 10, smooth: true });
      root.near.cyl([x1 - 0.05, ty, 0], [x1, ty, 0], Pp.r * 2.6, Pp.r * 2.8, metal, { seg: 12 }); // its base flange
      for (let i = 0; i < 4; i++) { const a = (i / 4) * TAU + 0.4; root.fine.cyl([x1 - 0.06, ty + Math.cos(a) * Pp.r * 2, Math.sin(a) * Pp.r * 2], [x1 - 0.045, ty + Math.cos(a) * Pp.r * 2, Math.sin(a) * Pp.r * 2], 0.012, 0.012, metalL, { seg: 6 }); }
      pit.near.box(-0.02, Pp.r * 1.4, -0.06, 0.08, -0.045, 0.045, metal); // the cradle under the receiver
    }
    const recoil = node(pieces(rec), null, { role: 'recoil' });
    return nodeAO(pieces(root), [node([], [node(pieces(pit), [recoil], { role: 'pitch' })], { role: 'yaw', pos: [0, ty, 0] })]);
  }

  // ---------------------------------------------------------------- exports
  // ---- kit (the overhaul): smoke dischargers, reactive armour, skirts, sights, appliqué plates and slat cages, each
  // inside its part's box (part space: +x forward, +y up, z across; c.side: which side of the vehicle it hangs on)
  const KIT_STYLES = new Set(['smoke', 'era', 'skirt', 'sight', 'plate', 'slat']);
  function buildKit(d, S, c) {
    const K = colours(S), g = builders(S), look = (c && c.look) || '', era = eraOf(d, look), w = d.w, h = d.h, D = d.depth || w, b = -h / 2, t = h / 2, st = d.style;
    const side = (c && c.side) || 1, col = skin(K, { g0: b - 1.5, g1: b - 0.6, dust: 0.3 }), dark = k(K.P, 0.72), bolt = k(K.P, 0.8);
    const boltAt = (G, p, n, r = 0.012) => G.cyl(p, [p[0] + n[0] * 0.012, p[1] + n[1] * 0.012, p[2] + n[2] * 0.012], r, r * 0.9, bolt, { seg: 6 });
    g.at();
    if (st === 'smoke') { // a bracket and a fan of tubes leaning forward, each with its grenade's cap
      const n = w > 0.45 ? 3 : 2, R = Math.min(w * 0.11, D * 0.16), L = h * 0.7, tilt = 0.45, rows = D > 0.3 ? 2 : 1;
      g.mid.box(-w * 0.48, w * 0.48, b, b + h * 0.18, -D * 0.46, D * 0.46, col);
      g.midOnly.box(-w * 0.48, w * 0.48, b + h * 0.18, b + h * 0.55, -D * 0.4, D * 0.4, K.P);
      g.near.box(-w * 0.44, w * 0.44, b + h * 0.18, b + h * 0.24, -D * 0.4, D * 0.4, dark);
      for (let r = 0; r < rows; r++) for (let i = 0; i < n; i++) {
        const x0 = -w * 0.3 + (w * 0.6 * i) / Math.max(1, n - 1) - (r ? w * 0.08 : 0), z = rows > 1 ? (r ? -1 : 1) * D * 0.22 : 0, y0 = b + h * 0.2 + (r ? h * 0.06 : 0);
        const a = [x0, y0, z], e = [x0 + Math.sin(tilt) * L, y0 + Math.cos(tilt) * L, z];
        g.near.cyl(a, e, R, R, col, { seg: 12, smooth: true, caps: [true, false] });
        g.near.cyl([e[0] - Math.sin(tilt) * 0.01, e[1] - Math.cos(tilt) * 0.01, z], e, R * 0.84, R * 0.84, K.black, { seg: 12, caps: [false, true] });
        g.fine.cyl([e[0] - Math.sin(tilt) * 0.02, e[1] - Math.cos(tilt) * 0.02, z], [e[0] - Math.sin(tilt) * 0.005, e[1] - Math.cos(tilt) * 0.005, z], R * 0.8, R * 0.7, K.olive, { seg: 10 }); // (the grenade's nose inside)
        g.fine.cyl([a[0] + Math.sin(tilt) * L * 0.2, a[1] + Math.cos(tilt) * L * 0.2, z], [a[0] + Math.sin(tilt) * L * 0.26, a[1] + Math.cos(tilt) * L * 0.26, z], R * 1.08, R * 1.08, dark, { seg: 12 });
        g.fine.rod([x0, y0 - 0.005, z], [x0 - 0.08, b + 0.02, z + 0.04], 0.006, K.cable, 4); // its firing lead
      }
    } else if (st === 'era') { // a reactive-armour block: a frame and bricks in rows, each with its bolted lid
      const nx = Math.max(2, Math.round(w / 0.27)), nz = Math.max(2, Math.round(D / 0.34)), bw = (w * 0.94) / nx, bd = (D * 0.94) / nz, bh = h * 0.42;
      g.mid.box(-w / 2, w / 2, b, b + h * 0.12, -D / 2, D / 2, dark);
      g.midOnly.box(-w * 0.47, w * 0.47, b + h * 0.12, b + h * 0.12 + bh, -D * 0.47, D * 0.47, K.P);
      for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
        const x0 = -w * 0.47 + i * bw + 0.008, x1 = x0 + bw - 0.016, z0 = -D * 0.47 + j * bd + 0.008, z1 = z0 + bd - 0.016, y0 = b + h * 0.12, y1 = y0 + bh * (0.92 + 0.08 * ((i + j) % 2));
        g.near.frame([0, 0, (z0 + z1) / 2], [1, 0, 0], [0, 1, 0], [0, 0, 1]); // (a slab is built about z = 0: each brick in its column)
        slabBody(g.near, [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], { zw: () => (z1 - z0) / 2, c: 0.008, nb: 1, cut: () => [0.008, 1], sub: 0.2, col });
        g.near.frame();
        for (const [bx, bz] of [[x0 + 0.03, z0 + 0.03], [x1 - 0.03, z0 + 0.03], [x0 + 0.03, z1 - 0.03], [x1 - 0.03, z1 - 0.03]]) g.fine.cyl([bx, y1, bz], [bx, y1 + 0.01, bz], 0.011, 0.01, bolt, { seg: 6 });
      }
    } else if (st === 'skirt') { // skirts: a rail along the top and panels hanging from it (a StuG's thin plates on hangers, spaced; a modern one's composite panels, bolted, its front end raked)
      const z0 = -D / 2, z1 = D / 2, o = side > 0 ? z1 : z0, thin = era === 'ww2', n = thin ? 5 : 6, gap = thin ? 0.05 : 0.01, pw = (w - gap * (n - 1)) / n;
      g.mid.box(-w / 2, w / 2, t - 0.06, t, z0, z1, dark); // the rail
      for (let i = 0; i < n; i++) {
        const x0 = -w / 2 + i * (pw + gap), x1 = x0 + pw, rake = !thin && i === n - 1 ? h * 0.35 : 0, y1 = t - 0.06, y0 = b + (thin ? h * 0.05 : 0);
        const pts = [[x0, y0], [x1 - rake, y0], [x1, y0 + rake], [x1, y1], [x0, y1]];
        slabBody(g.near, pts, { zw: () => D * 0.4, c: 0.006, nb: 1, cut: () => [0.01, 1], sub: 0.25, col });
        g.midOnly.slab(pts, -D * 0.4, D * 0.4, K.P);
        if (thin) for (const xx of [x0 + pw * 0.25, x1 - pw * 0.25]) { g.near.box(xx - 0.02, xx + 0.02, y1 - 0.02, t, o - 0.005, o + 0.005, K.steelD); boltAt(g.fine, [xx, y1 - 0.1, side * D * 0.4], [0, 0, side]); } // its hangers
        else { for (let j = 0; j < 4; j++) boltAt(g.fine, [x0 + 0.08 + ((pw - 0.16) * j) / 3, y1 - 0.06, side * D * 0.4], [0, 0, side]); g.near.box(x0, x1 - rake, y0, y0 + 0.05, -D * 0.42, D * 0.42, K.rubber); } // its bolts and rubber edge
      }
    } else if (st === 'sight') { // an armoured sight: its box, a window behind ballistic doors, a hood
      const lr = d.w < 0.45;
      slabBody(g.near, [[-w * 0.46, b], [w * 0.38, b], [w * 0.46, b + h * 0.2], [w * 0.46, t - h * 0.12], [w * 0.36, t], [-w * 0.46, t]], { zw: () => D * 0.44, c: 0.012, nb: 1, cut: () => [0.012, 1], sub: 0.2, col });
      g.midOnly.box(-w * 0.46, w * 0.46, b, t, -D * 0.44, D * 0.44, K.P);
      g.near.box(w * 0.46, w * 0.47, b + h * 0.3, t - h * 0.25, -D * 0.3, D * 0.3, lr ? K.glassL : K.glass);
      for (const s of [-1, 1]) { g.near.box(w * 0.46, w * 0.5, b + h * 0.25, t - h * 0.2, s * D * 0.3, s * D * 0.42, dark); g.fine.cyl([w * 0.47, b + h * 0.3, s * D * 0.42], [w * 0.47, t - h * 0.25, s * D * 0.42], 0.012, 0.012, K.steelD, { seg: 6 }); } // the doors, open, and their hinges
      g.near.box(w * 0.3, w * 0.55, t - h * 0.12, t - h * 0.04, -D * 0.4, D * 0.4, col); // the hood
      if (lr) g.fine.cyl([w * 0.47, b + h * 0.5, D * 0.15], [w * 0.48, b + h * 0.5, D * 0.15], 0.04, 0.04, K.glassL, { seg: 10 });
      for (const [x, z] of [[-w * 0.3, -D * 0.3], [-w * 0.3, D * 0.3], [w * 0.2, -D * 0.3], [w * 0.2, D * 0.3]]) boltAt(g.fine, [x, t, z], [0, 1, 0]);
    } else if (st === 'plate') { // an appliqué plate, bolted round its edge
      slabBody(g.near, [[-w / 2, b], [w / 2, b], [w / 2, t], [-w / 2, t]], { zw: () => D / 2, c: 0.01, nb: 1, cut: () => [0.02, 1], sub: 0.25, col });
      g.midOnly.box(-w / 2, w / 2, b, t, -D / 2, D / 2, K.P);
      const nb = Math.max(2, Math.round(w / 0.3)), nh = Math.max(2, Math.round(h / 0.3));
      for (const s of [-1, 1]) for (let i = 0; i < nb; i++) for (const yy of [b + 0.05, t - 0.05]) boltAt(g.fine, [-w / 2 + 0.05 + ((w - 0.1) * i) / (nb - 1), yy, s * D / 2], [0, 0, s]);
      for (const s of [-1, 1]) for (let j = 1; j < nh - 1; j++) for (const xx of [-w / 2 + 0.05, w / 2 - 0.05]) boltAt(g.fine, [xx, b + 0.05 + ((h - 0.1) * j) / (nh - 1), s * D / 2], [0, 0, s]);
    } else if (st === 'slat') { // a slat cage: flat bars on a frame of angle iron
      const ns = Math.max(4, Math.round(h / 0.1));
      for (let i = 0; i <= ns; i++) { const y = b + 0.03 + ((h - 0.06) * i) / ns; g.mid.box(-w / 2, w / 2, y - 0.01, y + 0.01, -D * 0.25, D * 0.25, col); }
      const nf = Math.max(2, Math.round(w / 0.6));
      for (let i = 0; i <= nf; i++) { const x = -w / 2 + 0.03 + ((w - 0.06) * i) / nf; g.mid.box(x - 0.025, x + 0.025, b, t, -D / 2, D / 2, dark); g.fine.box(x - 0.025, x + 0.025, b, t, -D / 2 - 0.004, -D / 2, k(K.P, 0.6)); }
    }
    return nodeAO(pieces(g));
  }
  RECIPE.tkit = { look: true, side: true, only: (d) => KIT_STYLES.has(d.style), fits: () => [], build: buildKit };
  // ---- an armoured wheel (the overhaul): an off-road tyre (its sidewall's lettering band and a chevron tread, block by
  // block), a steel disc in the paint with its lightening holes' dimples and the central tyre inflation's hub, its nuts;
  // on its spring (susp), turning about z (spin), the outer face toward the vehicle's side (c.side)
  function buildWheel(d, S, c) {
    const K = colours(S), g = builders(S), R = gvWheelR(d), W = (d.depth || 0.45) * 0.94, s = (c && c.side) || 1, o = s * W / 2;
    const rub = K.rubber, rubW = K.rubberW, paint = skin(K, { g0: -R * 1.2, g1: -R * 0.2, dust: 0.25 }), dark = k(K.P, 0.7);
    g.at();
    // the tyre: a lathe about z (built about y, then turned), its shoulders rounded
    const prof = [[0.58, -0.5], [0.8, -0.5], [0.9, -0.47], [0.96, -0.4], [0.99, -0.3], [1, -0.18], [1, 0.18], [0.99, 0.3], [0.96, 0.4], [0.9, 0.47], [0.8, 0.5], [0.58, 0.5]];
    g.mid.frame([0, 0, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0]); // (lathe's y along the axle, z)
    g.mid.lathe(prof.map(([r, y]) => [R * r * 0.97, y * W]), rub, { seg: 40, crease: 0.5, caps: [false, false] });
    g.mid.frame();
    g.midOnly.frame([0, 0, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0]);
    g.midOnly.lathe([[R * 0.58, -W / 2], [R, -W / 2], [R, W / 2], [R * 0.58, W / 2]], rub, { seg: 16, crease: 0.5 });
    g.midOnly.frame();
    // the tread: chevron blocks, two rows offset
    const nb = Math.max(24, Math.round(R * 64));
    for (let i = 0; i < nb; i++) for (const r of [-1, 1]) {
      const a = (i / nb) * TAU + (r > 0 ? Math.PI / nb : 0), ca = Math.cos(a), sa = Math.sin(a), z0 = r > 0 ? 0.03 * W : -0.34 * W, z1 = r > 0 ? 0.34 * W : -0.03 * W;
      g.near.frame([ca * R * 0.962, sa * R * 0.962, 0], [-sa, ca, 0], [0, 0, 1], [ca, sa, 0]); // (u round the tread, v across it, w out)
      const sh = (z) => 0.28 * Math.abs(z); // (seated 0.8 cm into the tyre's crown, which is 0.97 R, inside its shoulders)
      g.near.slab([[-R * 0.03 + sh(z0), z0], [R * 0.03 + sh(z0), z0], [R * 0.03 + sh(z1), z1], [-R * 0.03 + sh(z1), z1]], 0, R * 0.036, rubW, { sides: [false, true] }); // (a chevron's half, slanted)
    }
    g.near.frame();
    // the sidewall's band (lettering's place) on the outer face
    g.fine.frame([0, 0, o * 0.97], [1, 0, 0], [0, 0, s], [0, -s, 0]);
    g.fine.lathe([[R * 0.8, 0], [R * 0.8, 0.006], [R * 0.86, 0.006], [R * 0.86, 0]], rubW, { seg: 40, crease: 0.4 });
    g.fine.frame();
    // the disc: dished, in the paint, with six dimples and the hub
    g.mid.frame([0, 0, 0], [1, 0, 0], [0, 0, s], [0, -s, 0]);
    g.mid.lathe([[R * 0.6, -W * 0.42], [R * 0.6, W * 0.36], [R * 0.56, W * 0.4], [R * 0.36, W * 0.34], [R * 0.2, W * 0.38], [0.001, W * 0.4]], paint, { seg: 32, crease: 0.4 });
    g.mid.frame();
    for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; g.near.cyl([Math.cos(a) * R * 0.46, Math.sin(a) * R * 0.46, o * 0.74], [Math.cos(a) * R * 0.46, Math.sin(a) * R * 0.46, o * 0.76], R * 0.07, R * 0.07, dark, { seg: 10 }); }
    g.near.cyl([0, 0, o * 0.78], [0, 0, o * 0.98], R * 0.17, R * 0.14, paint, { seg: 18, smooth: true });
    g.near.cyl([0, 0, o * 0.98], [0, 0, o * 1.02], R * 0.06, R * 0.05, K.steelD, { seg: 10 }); // the inflation's swivel
    g.fine.rod([R * 0.05, 0, o * 1.0], [R * 0.5, R * 0.05, o * 0.8], 0.008, K.steelD, 4); // its hose to the valve
    for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; g.fine.cyl([Math.cos(a) * R * 0.27, Math.sin(a) * R * 0.27, o * 0.8], [Math.cos(a) * R * 0.27, Math.sin(a) * R * 0.27, o * 0.84], R * 0.03, R * 0.026, K.steel, { seg: 6 }); }
    const L = pieces(g);
    aoBake(L.filter((e) => e[2] !== 'midOnly'));
    return node([], [node([], [node(L, null, { role: 'spin', axis: 'z' })], { role: 'susp' })]);
  }
  RECIPE.twheel = { look: true, side: true, fits: () => [], build: buildWheel };
  // ---- launchers (the overhaul): laid out as before (launchLayout: the post, the frame, the rounds as stores that go as
  // they are fired; the nodes yaw and pitch). The post a column on its flange; the frame bevelled plate; a missile a
  // lathe with its ogive, bands and four fins (a SAM white, an anti-tank one olive); a canister ribbed, its end caps; a
  // box launcher's case bevelled with its frangible cover; a rocket pack's tubes open (their bores dark), the rockets'
  // noses in their mouths. Launcher space: +y up the rails, +x down at rot 3.
  function buildLauncher(d, S, c) {
    const L = launchLayout(d), ty = L.ty, Y = (y) => y - ty, K = colours(S), root = builders(S), pit = builders(S), sam = d.style === 'sam';
    const col = skin(K, { g0: -9, g1: -8, dust: 0.25 }), dark = k(K.P, 0.7), subs = [];
    // the post and its flange
    const Pp = L.post;
    root.mid.cyl([0, ty, 0], [Pp.x1, ty, 0], Pp.r, Pp.r * 1.15, K.steelD, { seg: 12, smooth: true });
    root.near.cyl([Pp.x1 - 0.04, ty, 0], [Pp.x1, ty, 0], Pp.r * 2.6, Pp.r * 2.8, K.steelD, { seg: 14 });
    root.near.cyl([-0.02, ty, 0], [0.05, ty, 0], Pp.r * 1.9, Pp.r * 1.9, dark, { seg: 14, smooth: true }); // the traverse bearing
    for (const F of L.frame || []) {
      const z0 = F.z || 0, out = [[F.x0, Y(F.y0)], [F.x1, Y(F.y0)], [F.x1, Y(F.y1)], [F.x0, Y(F.y1)]];
      pit.near.frame([0, 0, z0], [1, 0, 0], [0, 1, 0], [0, 0, 1]);
      slabBody(pit.near, out, { zw: () => F.hz, c: 0.012, nb: 1, cut: () => [0.015, 1], sub: 0.25, col });
      pit.near.frame();
      pit.midOnly.box(F.x0, F.x1, Y(F.y0), Y(F.y1), z0 - F.hz, z0 + F.hz, K.P);
      if (F.sight) { pit.near.box(F.x0 - 0.01, F.x0, Y(F.y1) - 0.1, Y(F.y1) - 0.02, -F.hz * 0.6, F.hz * 0.6, K.glassL); }
      if (F.pod) for (let i = 1; i < 6; i++) { const y = Y(F.y0) + (Y(F.y1) - Y(F.y0)) * (i / 6); for (const s of [-1, 1]) pit.fine.box(F.x0 + 0.03, F.x1 - 0.03, y - 0.012, y + 0.012, s * F.hz, s * (F.hz + 0.012), dark); }
    }
    if (L.tubes) for (const xx of L.tubes.xs) for (const zz of L.tubes.zs) { // the rocket pack's tubes: open, their bores dark
      const T = L.tubes, y0 = Y(T.y0), y1 = Y(T.y1);
      pit.mid.cyl([xx, y0, zz], [xx, y1, zz], T.r, T.r, col, { seg: 10, smooth: true, caps: [true, false] });
      pit.near.cyl([xx, y1 - 0.004, zz], [xx, y1, zz], T.r * 0.86, T.r * 0.86, K.black, { seg: 10, caps: [false, true] });
      pit.fine.cyl([xx, y1 - 0.04, zz], [xx, y1 - 0.01, zz], T.r * 1.06, T.r * 1.06, dark, { seg: 10 });
    }
    for (const q of L.rounds) {
      const r = builders(S), y0 = Y(q.y0), y1 = Y(q.y1);
      if (q.k === 'msl') { // body, ogive, bands and four fins
        const body = sam ? K.white : K.olive, R0 = q.r;
        r.mid.frame([q.x, 0, q.z], [1, 0, 0], [0, 1, 0], [0, 0, 1]);
        const prof = [[0.001, y0], [R0 * 0.8, y0], [R0, y0 + 0.02], [R0, y1 - R0 * 3.2]];
        for (let i = 1; i <= 6; i++) { const u = i / 6; prof.push([R0 * Math.sqrt(Math.max(0, 1 - u * u)) * (1 - 0.15 * u), y1 - R0 * 3.2 + R0 * 3.2 * u]); }
        r.mid.lathe(prof.map(([a, b]) => [Math.max(0.001, a), b]), body, { seg: 14, crease: 0.5 });
        r.mid.frame();
        for (const f of [0.18, 0.62]) r.fine.cyl([q.x, y0 + (y1 - y0) * f - 0.008, q.z], [q.x, y0 + (y1 - y0) * f + 0.008, q.z], R0 * 1.02, R0 * 1.02, sam ? K.red : K.black, { seg: 14, caps: [false, false] });
        for (let i = 0; i < 4; i++) { const a = (i / 4) * TAU + Math.PI / 4, ca = Math.cos(a), sa = Math.sin(a); r.near.frame([q.x + ca * R0, 0, q.z + sa * R0], [ca, 0, sa], [0, 1, 0], [-sa, 0, ca]); r.near.slab([[0, y0 + 0.02], [q.fin, y0 + 0.02], [q.fin * 0.7, y0 + q.fin * 1.3], [0, y0 + q.fin * 1.6]], -0.006, 0.006, body); r.near.frame(); }
        for (let i = 0; i < 4; i++) { const a = (i / 4) * TAU + Math.PI / 4, ca = Math.cos(a), sa = Math.sin(a); r.fine.frame([q.x + ca * R0, 0, q.z + sa * R0], [ca, 0, sa], [0, 1, 0], [-sa, 0, ca]); r.fine.slab([[0, y1 - R0 * 4], [q.fin * 0.3, y1 - R0 * 3.6], [q.fin * 0.3, y1 - R0 * 3.3], [0, y1 - R0 * 3.2]], -0.004, 0.004, body); r.fine.frame(); } // canards
      } else if (q.k === 'can') { // a canister: ribbed, its caps
        r.mid.cyl([q.x, y0, q.z], [q.x, y1, q.z], q.r, q.r, col, { seg: 16, smooth: true });
        for (const f of [0.08, 0.3, 0.55, 0.8]) r.near.cyl([q.x, y0 + (y1 - y0) * f - 0.015, q.z], [q.x, y0 + (y1 - y0) * f + 0.015, q.z], q.r * 1.07, q.r * 1.07, dark, { seg: 16, smooth: true });
        r.near.cyl([q.x, y1 - 0.01, q.z], [q.x, y1 + 0.015, q.z], q.r * 1.04, q.r * 0.9, K.canvasD, { seg: 16, smooth: true }); // the front cap
        r.fine.cyl([q.x - q.r, y0 + (y1 - y0) * 0.4, q.z], [q.x - q.r - 0.03, y0 + (y1 - y0) * 0.4, q.z], 0.02, 0.02, K.steelD, { seg: 6 }); // its handle's lug
      } else if (q.k === 'box') { // a box launcher's case
        r.near.frame([0, 0, q.z], [1, 0, 0], [0, 1, 0], [0, 0, 1]);
        slabBody(r.near, [[q.x - q.hx, y0], [q.x + q.hx, y0], [q.x + q.hx, y1], [q.x - q.hx, y1]], { zw: () => q.hz, c: 0.015, nb: 1, cut: () => [0.02, 1], sub: 0.25, col });
        r.near.frame();
        r.midOnly.box(q.x - q.hx, q.x + q.hx, y0, y1, q.z - q.hz, q.z + q.hz, K.P);
        r.near.box(q.x - q.hx * 0.86, q.x + q.hx * 0.86, y1, y1 + 0.012, q.z - q.hz * 0.86, q.z + q.hz * 0.86, K.canvasD); // the frangible cover
        for (const f of [0.25, 0.75]) r.fine.box(q.x - q.hx - 0.01, q.x + q.hx + 0.01, y0 + (y1 - y0) * f - 0.02, y0 + (y1 - y0) * f + 0.02, q.z - q.hz - 0.01, q.z + q.hz + 0.01, dark);
      } else if (q.k === 'cap') { // a pod's cell cover
        r.mid.box(q.x - q.r, q.x + q.r, y0 + 0.002, y1, q.z - q.r, q.z + q.r, k(K.P, 0.92));
        r.near.cyl([q.x, y1, q.z], [q.x, y1 + 0.008, q.z], q.r * 0.8, q.r * 0.8, K.canvasD, { seg: 16 });
      } else if (q.k === 'tube') for (const zz of q.zs) { // a rocket's nose in its tube
        r.mid.frame([q.x, 0, zz], [1, 0, 0], [0, 1, 0], [0, 0, 1]);
        r.mid.lathe([[0.001, y0], [q.r, y0], [q.r, y1 - q.r * 2.4], [q.r * 0.6, y1 - q.r * 1.1], [0.001, y1]], K.olive, { seg: 10, crease: 0.5 });
        r.mid.frame();
      }
      subs.push(node(pieces(r), null, { role: 'store', per: L.per }));
    }
    const Lr = pieces(root), Lp = pieces(pit);
    aoBake(Lr.concat(Lp).filter((e) => e[2] !== 'midOnly'));
    return node(Lr, [node([], [node(Lp, subs, { role: 'pitch' })], { role: 'yaw', pos: [0, ty, 0] })]);
  }
  RECIPE.tlaunch = { look: true, fits: () => [], build: buildLauncher };
  // ---- radars (the overhaul; radarLayout as before: a tracking dish on its pedestal turning and pitching, a search
  // antenna turning on its mast in flight). The dish a parabola with its rim and ribs behind, the feed horn on its
  // tripod, the pedestal's housing; the search antenna a curved reflector of slats on a truss, its feed bar, the mast's
  // rotary joint and the equipment box at its foot.
  function buildRadar(d, S, c) {
    const R = radarLayout(d), K = colours(S), col = skin(K, { g0: -9, g1: -8, dust: 0.2 }), dark = k(K.P, 0.7), root = builders(S);
    if (R.track) {
      const ty = R.ty, Sd = R.dish, pit = builders(S), y0 = Sd.y - ty - Sd.deep * 0.45, Rr = Sd.r;
      root.mid.cyl([0, ty, 0], [R.post.x1, ty, 0], R.post.r, R.post.r * 1.2, K.steelD, { seg: 12, smooth: true });
      root.near.cyl([R.post.x1 - 0.04, ty, 0], [R.post.x1, ty, 0], 0.18, 0.19, K.steelD, { seg: 16 });
      pit.mid.box(-0.13, 0.13, -0.09, 0.09, -0.16, 0.16, col); // the pedestal's head
      for (const s of [-1, 1]) pit.near.cyl([0, 0, s * 0.16], [0, 0, s * 0.2], 0.07, 0.07, dark, { seg: 12 }); // its trunnions
      const prof = []; for (let i = 0; i <= 12; i++) { const u = i / 12; prof.push([Math.max(0.001, Rr * u), y0 + Sd.deep * 1.45 * u * u]); }
      pit.mid.lathe(prof, K.white, { seg: 32, crease: 0.9, caps: [false, false] }); // the dish's face (the lathe's outside: its back)
      pit.mid.lathe(prof.map(([r, y]) => [r, y + 0.012]).reverse(), K.white, { seg: 32, crease: 0.9, caps: [false, false] }); // (its face, turned in)
      const ye = y0 + Sd.deep * 1.45;
      pit.near.cyl([0, ye - 0.01, 0], [0, ye + 0.025, 0], Rr * 1.01, Rr * 1.01, K.steelD, { seg: 32, caps: [false, false] }); // its rim
      for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; pit.fine.rod([0, y0 - 0.01, 0], [Math.cos(a) * Rr * 0.95, ye - 0.04, Math.sin(a) * Rr * 0.95], 0.012, K.steelD, 4); } // its ribs
      const fy = R.feed - ty;
      for (let i = 0; i < 3; i++) { const a = (i / 3) * TAU + 0.5; pit.near.rod([Rr * 0.85 * Math.cos(a), ye - 0.02, Rr * 0.85 * Math.sin(a)], [0, fy, 0], 0.01, K.steelD, 5); }
      pit.near.cyl([0, fy - 0.08, 0], [0, fy, 0], 0.035, 0.06, K.steelD, { seg: 10 }); // the feed horn
      pit.near.rod([0, y0, 0], [0, fy - 0.08, 0], 0.012, K.steelD, 6);
      const Lr = pieces(root), Lp = pieces(pit);
      aoBake(Lr.concat(Lp).filter((e) => e[2] !== 'midOnly'));
      return node(Lr, [node([], [node(Lp, null, { role: 'pitch' })], { role: 'yaw', pos: [0, ty, 0] })]);
    }
    const M = R.mast, A = R.ant, ant = builders(S);
    root.mid.cyl([0, M.y0, 0], [0, M.y1, 0], M.r, M.r * 0.9, col, { seg: 14, smooth: true });
    root.near.cyl([0, M.y0, 0], [0, M.y0 + 0.06, 0], M.r * 2.6, M.r * 2.5, col, { seg: 16 });
    root.near.cyl([0, M.y1, 0], [0, A.y - A.hh, 0], M.r * 1.5, M.r * 1.5, K.steelD, { seg: 14, smooth: true }); // the rotary joint
    root.near.box(-M.r * 2.2, M.r * 2.2, M.y0 + 0.06, M.y0 + 0.22, -M.r * 1.6, M.r * 1.6, col); // the equipment box at its foot
    // the reflector: slats across a curved frame, both faces
    const ny = 7, cz = (u) => -A.deep * u * u;
    for (let j = 0; j <= ny; j++) { const y = -A.hh + (2 * A.hh * j) / ny; const pts = []; for (let i = 0; i <= 10; i++) { const u = -1 + i / 5; pts.push([u * A.hw, y, cz(u)]); } for (let i = 0; i < 10; i++) ant.mid.rod(pts[i], pts[i + 1], 0.012, K.white, 4); }
    for (let i = 0; i <= 6; i++) { const u = -1 + i / 3; ant.mid.rod([u * A.hw, -A.hh, cz(u)], [u * A.hw, A.hh, cz(u)], 0.014, K.steelD, 4); }
    ant.midOnly.box(-A.hw, A.hw, -A.hh, A.hh, -A.deep - 0.02, 0.01, K.white);
    ant.near.box(-A.hw * 0.7, A.hw * 0.7, -0.03, 0.03, A.hw * 0.5, A.hw * 0.58, K.steelD); // the feed bar out in front
    for (const s of [-1, 1]) ant.near.rod([s * A.hw * 0.6, 0, -A.deep * 0.36], [s * A.hw * 0.6, 0, A.hw * 0.5], 0.012, K.steelD, 4);
    ant.near.box(-0.06, 0.06, -A.hh * 0.6, A.hh * 0.6, -0.08, 0, K.steelD); // its back truss
    const Lr = pieces(root);
    aoBake(Lr.filter((e) => e[2] !== 'midOnly'));
    return node(Lr, [node(pieces(ant), null, { role: 'antenna', pos: [0, A.y, 0] })]);
  }
  RECIPE.tradar = { look: true, fits: () => [], build: buildRadar };
  function has(d) { return !!(d && d.gv && !d.ship && !d.inner && RECIPE[d.shape] && (!RECIPE[d.shape].only || RECIPE[d.shape].only(d))); }
  function build(d, S, c) {
    const r = RECIPE[d.shape];
    return r.build(d, S, c || null);
  }
  // a hull's or turret's sculpted body alone (no fittings), its near geometries: what the hit-shape probe (tank-models.mjs)
  // holds against the part's hit prism
  function body(d, c) {
    const K = colours(null), g = builders(null), look = (c && c.look) || '';
    if (d.shape === 'thull') hullBody(d, K, g, look, c); else if (d.real) realTurretBody(d, K, g); else if (d.shape === 'tcast') castTurretBody(d, K, g, look); else turretBody(d, K, g, look);
    return pieces(g).filter((e) => e[2] !== 'midOnly').map((e) => e[0]);
  }
  return { has, build, key, ctxs, lookOf, fitsOf, trackPlan, LOOKS, TRACK_LOOKS, _t: { colours, builders, pieces, dress, phased, body } };
})();
