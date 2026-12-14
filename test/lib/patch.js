// render3d's terrain patch, rebuilt in Node for the tools (no GPU): patchJob's vertex grid round a focus at ground level
// (its rows and columns, cell-size detail, float32 heights, every airfield's paving kept under: fieldGround and
// fieldLayout; every runway's: paveGround), read as meshHeight reads it (bilinear) or as its
// triangles draw it (tri). The arena probe and the ground probe measure the ground drawn against the physics' with it.
//
//   const P = require('./patch.js').patchAt(ctx, e0, z0, high);   // P.drawn(e, z), P.tri(e, z), P.span, P.cell(r), P.size(e, z)
//   (patchAt(ctx, e0, z0, high, up, dist, false): without paveGround, as main drew it before the runway fix)
function lib(ctx) {
  if (ctx.__patchLib) return ctx.__patchLib;
  const T = ctx.Terrain, EARTH = ctx.EARTH, R = EARTH.radius, A = (e) => ctx.siteAngle(EARTH, e);
  const c = T.cfgOf(EARTH), LAY = new Map();
  const siteE = (f, u, v) => f.e + u * f.c - v * f.s, siteZ = (f, u, v) => f.z + u * f.s + v * f.c;
  function fieldLayout(f) { // render3d's: the airfield's apron and taxiways, on its flatter side
    let Lf = LAY.get(f);
    if (Lf) return Lf;
    const hAt = (u, v) => T.heightAt(EARTH, A(siteE(f, u, v)), siteZ(f, u, v));
    let sg = 1, best = Infinity;
    for (const s of [1, -1]) {
      let cost = 0;
      for (let u = -220; u <= 120; u += 40) for (let v = 60; v <= 200; v += 35) { const h = hAt(u, s * v); cost += Math.abs(h - f.h) + (h < 2 ? 60 : 0); }
      if (cost < best) { best = cost; sg = s; }
    }
    const uA0 = -215, uA1 = 95, vA0 = 70, vA1 = 150, taxis = [uA0 + 24, uA1 - 24], out = (a, b) => (sg > 0 ? [a, b] : [-b, -a]);
    LAY.set(f, (Lf = { pads: [[uA0, uA1, ...out(vA0, vA1)], ...taxis.map((uc) => [uc - 10, uc + 10, ...out(22.5, vA0)])] }));
    return Lf;
  }
  function fieldGround(q, e, z, cell, h) {
    if (q.f.pad) return h; // (a ground pad: level, no runway to keep clear)
    const f = q.f, de = e - f.e, dz = z - f.z, u = de * f.c + dz * f.s, v = -de * f.s + dz * f.c, reach = cell * 1.5 + 2;
    if (Math.hypot(Math.max(Math.abs(u) - f.hl, 0), Math.max(Math.abs(v) - 22.5, 0)) < reach) h = Math.min(h, f.h);
    for (const [u0, u1, v0, v1] of fieldLayout(f).pads) {
      if (Math.hypot(Math.max(u0 - u, 0, u - u1), Math.max(v0 - v, 0, v - v1)) < reach) return h - (1 - q.w) * (1.2 * ctx.smoothstep(12, 24, cell) + 4 * ctx.smoothstep(48, 96, cell));
    }
    return h;
  }
  // render3d's paveGround, line for line: the corners of the triangles over a runway lowered as little as keeps their
  // surface under its paving (over their floors), the sea beside them raised to keep the coast. get(k), set(k, h): vertex k = j nc + i's height.
  let paveNodes = null;
  const PAVE_SHORE = 0.3; // (the height under which a corner is left alone: the sea is drawn at 0 m)
  const PAVE_NB = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, -1], [-1, 1]]; // (a vertex's six edges: its cells split from the +a corner to the +z one)
  function* paveGround(G, nc, nr, get, set) {
    const rw = EARTH.runway, F = EARTH.airfields;
    if (!paveNodes) { // (the space centre's strips' vertices along the track: 10 m in the numbered ends, about 20 m between)
      paveNodes = [];
      const add = (e0, e1, step) => { const n = Math.ceil((e1 - e0) / step); for (let i = paveNodes.length ? 1 : 0; i <= n; i++) paveNodes.push(e0 + ((e1 - e0) * i) / n); };
      add(rw.from, rw.from + 60, 10); add(rw.from + 60, rw.to - 60, 20); add(rw.to - 60, rw.to, 10);
    }
    // the strip's level along it, as few straight pieces as keep within 2 cm under it (each a limit per triangle edge
    // it crosses: the strips' own vertices, 10-20 m apart, made thousands, and the limits converge slower the more alike)
    const mid = (rw.from + rw.to) / 2, ph = paveNodes.map((e) => ctx.terrainHeight(EARTH, ctx.siteAngle(EARTH, e))), nu = [paveNodes[0] - mid], nh = [ph[0] - 0.02];
    for (let i = 0, j = 2; i < ph.length - 1; j++) {
      let ok = j < ph.length;
      for (let q = i + 1; ok && q < j; q++) ok = ph[i] + ((ph[j] - ph[i]) * (paveNodes[q] - paveNodes[i])) / (paveNodes[j] - paveNodes[i]) - 0.02 <= ph[q];
      if (!ok) { i = j - 1; nu.push(paveNodes[i] - mid); nh.push(ph[i] - 0.02); }
    }
    const strips = [{ E: mid, Z: 0, c: 1, s: 0, hl: (rw.to - rw.from) / 2, h: null }];
    for (const k in F) strips.push({ E: F[k].e, Z: F[k].z, c: F[k].c, s: F[k].s, hl: F[k].hl, h: F[k].h });
    const HW = 22.5, KV = [], KW = [], KT = [], loc = new Map(), ids = [], U = [0, 0, 0], V = [0, 0, 0], I = [0, 0, 0];
    const level = (S, u) => { // the paving's level at u, less 1 mm (and the space centre's 2 cm pieces); the strips stand 4-5 cm over it
      if (S.h !== null) return S.h - 0.001;
      let a = 0, b = nu.length - 1;
      if (u <= nu[0]) return nh[0] - 0.001;
      if (u >= nu[b]) return nh[b] - 0.001;
      while (b - a > 1) { const m = (a + b) >> 1; if (nu[m] <= u) a = m; else b = m; }
      return nh[a] + ((nh[b] - nh[a]) * (u - nu[a])) / (nu[b] - nu[a]) - 0.001;
    };
    const clip = (P, ax, sg, lim) => { // P's part where sg * P[ax] <= lim
      const O = [];
      for (let q = 0; q < P.length; q++) {
        const A = P[q], B = P[(q + 1) % P.length], da = sg * A[ax] - lim, db = sg * B[ax] - lim;
        if (da <= 0) O.push(A);
        if ((da < 0 && db > 0) || (da > 0 && db < 0)) { const t = da / (da - db); O.push([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t]); }
      }
      return O;
    };
    const limit = (S, p) => { // a limit at p: the triangle I's surface there at or under the paving's level
      const d = (V[1] - V[2]) * (U[0] - U[2]) + (U[2] - U[1]) * (V[0] - V[2]);
      if (Math.abs(d) < 1e-9) return;
      const w0 = Math.max(0, ((V[1] - V[2]) * (p[0] - U[2]) + (U[2] - U[1]) * (p[1] - V[2])) / d), w1 = Math.max(0, ((V[2] - V[0]) * (p[0] - U[2]) + (U[0] - U[2]) * (p[1] - V[2])) / d);
      const w2 = Math.max(0, 1 - w0 - w1), sw = w0 + w1 + w2; // (on an edge, rounding can leave a weight a hair under 0)
      KV.push(I[0], I[1], I[2]); KW.push(w0 / sw, w1 / sw, w2 / sw); KT.push(level(S, p[0]));
    };
    for (const S of strips) {
      const ex = S.hl * Math.abs(S.c) + HW * Math.abs(S.s), ez = S.hl * Math.abs(S.s) + HW * Math.abs(S.c);
      for (let i = 0; i < nc - 1; i++) {
        if (G.ea[i + 1] > S.E + ex || G.ea[i] < S.E - ex) continue; // (game east falls as i rises)
        for (let j = 0; j < nr - 1; j++) {
          if (G.z[j] > S.Z + ez || G.z[j + 1] < S.Z - ez) continue;
          const k = j * nc + i;
          for (const T of [[k, k + 1, k + nc], [k + 1, k + nc + 1, k + nc]]) {
            for (let q = 0; q < 3; q++) {
              const ii = T[q] % nc, jj = (T[q] - ii) / nc, de = G.ea[ii] - S.E, dz = G.z[jj] - S.Z;
              U[q] = de * S.c + dz * S.s; V[q] = -de * S.s + dz * S.c; I[q] = T[q];
            }
            if (Math.min(...U) >= S.hl || Math.max(...U) <= -S.hl || Math.min(...V) >= HW || Math.max(...V) <= -HW) continue;
            let P = [[U[0], V[0]], [U[1], V[1]], [U[2], V[2]]];
            P = clip(clip(clip(clip(P, 0, 1, S.hl), 0, -1, S.hl), 1, 1, HW), 1, -1, HW);
            if (!P.length) continue;
            for (let q = 0; q < P.length; q++) {
              limit(S, P[q]);
              if (S.h !== null) continue;
              const A = P[q], B = P[(q + 1) % P.length], lo = Math.min(A[0], B[0]), hi = Math.max(A[0], B[0]);
              if (hi - lo < 1e-6) continue;
              for (const u of nu) if (u > lo && u < hi) { const t = (u - A[0]) / (B[0] - A[0]); limit(S, [u, A[1] + (B[1] - A[1]) * t]); }
            }
          }
        }
      }
    }
    const n = KT.length;
    if (!n) return;
    yield;
    // the corners' heights, by their own index here (H), and each limit's corners by it (KI)
    const KI = new Int32Array(n * 3);
    for (let q = 0; q < n * 3; q++) { let x = loc.get(KV[q]); if (x === undefined) { x = ids.length; loc.set(KV[q], x); ids.push(KV[q]); } KI[q] = x; }
    const H = new Float64Array(ids.length), H0 = new Float64Array(ids.length), L0 = new Float64Array(ids.length).fill(Infinity), mu = new Float64Array(ids.length);
    const lam = new Float64Array(n), W2 = new Float64Array(n);
    for (let x = 0; x < ids.length; x++) H0[x] = H[x] = get(ids[x]);
    for (let c = 0; c < n; c++) { W2[c] = KW[c * 3] ** 2 + KW[c * 3 + 1] ** 2 + KW[c * 3 + 2] ** 2; for (let q = 0; q < 3; q++) L0[KI[c * 3 + q]] = Math.min(L0[KI[c * 3 + q]], KT[c]); }
    // Each corner's floor: PAVE_SHORE, or where it stands if lower. A corner in the sea is never moved, and none is
    // taken under the sea's 0 m surface (sharing a limit's lowering among all its corners, a shore vertex at +1 m
    // among them, had drawn land beside the runways as sea). The floor is not the paving's own level: a corner just
    // under it pinned there left the whole lowering to the far corner of a long, thin cell, a hillside 2 km off pulled
    // down 40 m that swelled back up on the approach. (The pavings are all 20 m up or more, so every limit can be met.)
    for (let x = 0; x < ids.length; x++) L0[x] = Math.min(H0[x], PAVE_SHORE);
    const over = (c) => H[KI[c * 3]] * KW[c * 3] + H[KI[c * 3 + 1]] * KW[c * 3 + 1] + H[KI[c * 3 + 2]] * KW[c * 3 + 2] - KT[c];
    // the least lowering (in the sum of squares) that meets every limit over the floors: Hildreth's method, each limit
    // in turn taking back what it had asked of its corners and asking again what it needs now (lam: what each asks, by
    // its weights), then each of its corners' floors the same (mu: what each gives back). The lowering is all but
    // settled within ten rounds (what follows shuffles the asks among limits that agree), so 16 at most.
    for (let it = 0; it < 16; it++) {
      let most = 0;
      for (let c = 0; c < n; c++) {
        const l = Math.max(0, lam[c] + over(c) / W2[c]), d = l - lam[c];
        if (d === 0) continue;
        lam[c] = l; most = Math.max(most, Math.abs(d));
        for (let q = 0; q < 3; q++) {
          const x = KI[c * 3 + q], m = Math.max(0, mu[x] + L0[x] - (H[x] -= d * KW[c * 3 + q]));
          H[x] += m - mu[x]; mu[x] = m;
        }
      }
      if (most < 0.001) break;
      if (it % 4 === 3) yield;
    }
    // What is left over (lowering only ever helps every other limit) comes from the corners still over their floors.
    // Every limit is met so: its corners all on their floors stand at PAVE_SHORE or under, below its level. (Only a
    // paving under PAVE_SHORE would take its corners over it under their floors.)
    for (let c = 0; c < n; c++) {
      let x = over(c);
      for (let r = 0; r < 3 && x > 1e-9; r++) {
        let sw = 0;
        for (let q = 0; q < 3; q++) if (KW[c * 3 + q] > 1e-9 && H[KI[c * 3 + q]] > L0[KI[c * 3 + q]]) sw += KW[c * 3 + q];
        if (!sw) break;
        for (let q = 0; q < 3; q++) {
          const y = KI[c * 3 + q], w = KW[c * 3 + q];
          if (w <= 1e-9 || H[y] <= L0[y]) continue;
          const d = Math.min(x / sw, H[y] - L0[y]);
          H[y] -= d; x -= d * w;
        }
      }
      if (x > 1e-9) for (let q = 0; q < 3; q++) if (KW[c * 3 + q] > 1e-9 && H0[KI[c * 3 + q]] > KT[c]) H[KI[c * 3 + q]] -= x; // (never here, as above)
    }
    // The shore kept. A corner lowered beside a vertex in the sea (under PAVE_SHORE, which the floors never move) would
    // move the coast drawn along their edge inland: a runway runs 500 m from the sea, and a cell reaching from 57 m
    // ground over its strip to -20 m sea a few hundred metres off drew a band of the land beside it as sea (27 m wide
    // along kilometres of coast). So the sea vertex rises (staying under 0) until the point on that edge that stood at
    // PAVE_SHORE stands at 0 or over again, as far as the limits it is in allow (their paving first) and the sea beside
    // it (below). Then no land drawn becomes sea: in any triangle, what stood at PAVE_SHORE or more lies between its corners there (on their floors,
    // at PAVE_SHORE or more) and the points on its edges that stood at PAVE_SHORE (each at 0 or over now: its land end
    // lowered and its sea end raised to match, or either end unmoved or raised).
    const up = new Map(), lims = new Map();
    for (let x = 0; x < ids.length; x++) {
      if (!(H[x] < H0[x])) continue;
      const i = ids[x] % nc, j = (ids[x] - i) / nc;
      for (const [di, dj] of PAVE_NB) {
        const ii = i + di, jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= nc || jj >= nr) continue;
        const k = jj * nc + ii, hb = get(k);
        if (hb >= PAVE_SHORE) continue;
        const t = (PAVE_SHORE - H0[x]) / (hb - H0[x]), need = (-(1 - t) * H[x]) / t; // (t: where along the edge from x it stood at PAVE_SHORE)
        if (need > (up.has(k) ? up.get(k) : hb)) up.set(k, need);
      }
    }
    if (up.size) for (let c = 0; c < n; c++) for (let q = 0; q < 3; q++) { const k = ids[KI[c * 3 + q]]; if (up.has(k)) { if (!lims.has(k)) lims.set(k, []); lims.get(k).push(c, q); } }
    for (const [k, need] of up) {
      // and no higher than keeps the sea drawn beside it sea: along each edge to land, the point that stood at 0 stays
      // at PAVE_SHORE or under (raised for the land alone, a sea vertex drew slivers of land up to 8 m out of the sea
      // where it also met land left as it was, past a strip's end). Where the two disagree (a coarse cell far off: the
      // land beside it can't keep its coast both ways) it goes halfway, the coast moving a little each way (each 4 m
      // at most, where all for the land had raised the sea up to 8 m and all for the sea sunk the land up to 7 m).
      const x = loc.get(k), hb = get(k), i = k % nc, j = (k - i) / nc;
      let h = need, cap = Infinity;
      for (const [di, dj] of PAVE_NB) {
        const ii = i + di, jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= nc || jj >= nr) continue;
        const ky = jj * nc + ii, hy = get(ky), y = loc.get(ky);
        if (!(hy > 0)) continue;
        const s = -hb / (hy - hb); // (where along the edge from k it stood at 0)
        cap = Math.min(cap, (PAVE_SHORE - s * (y === undefined ? hy : H[y])) / (1 - s));
      }
      if (cap < h) h = Math.max(hb, (h + cap) / 2);
      if (x === undefined) { if (h > hb) set(k, h); continue; }
      let d = h - H[x];
      const L = lims.get(k);
      for (let p = 0; p < L.length; p += 2) { const w = KW[L[p] * 3 + L[p + 1]]; if (w > 1e-9) d = Math.min(d, -over(L[p]) / w); }
      if (d > 0) H[x] += d;
    }
    for (let x = 0; x < ids.length; x++) if (H[x] !== H0[x]) set(ids[x], H[x]);
  }
  const bs = (a, v) => { let lo = 0, hi = a.length - 2; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (a[m] <= v) lo = m; else hi = m - 1; } return lo; };
  const cellOf = (a, i) => (a[Math.min(i + 1, a.length - 1)] - a[Math.max(i - 1, 0)]) / 2;
  // The patch on show round a focus at ground level: the camera `up` m over the ground and `dist` m from the craft
  // (updatePatch's span); its vertex heights worked out only where a sample needs them.
  function patchAt(e0, z0, high, up = 3, dist = 12, pave = true) {
    const n = high ? 96 : 64, m = high ? 56 : 36, nc = 2 * n + 1, nr = 2 * m + 1, PW = 2.2, a0 = A(e0), kl = Math.max(0.2, Math.cos(z0 / R));
    const camAlt = T.surfaceAt(EARTH, a0, z0) + up, span = Math.min(R * 1.2, Math.sqrt(2 * R * camAlt + camAlt * camAlt) + Math.sqrt(2 * R * Math.max(c.hmax, 50)) + dist * 1.5);
    const sx = new Float64Array(nc), sz = new Float64Array(nr), Gp = T.grid(nc, nr, c.k.length), hs = new Map(), FQP = { w: 0, h: 0, f: null };
    for (let i = 0; i < nc; i++) { const u = (i - n) / n; sx[i] = Math.sign(u) * Math.pow(Math.abs(u), PW) * span; }
    for (let j = 0; j < nr; j++) { const u = (j - m) / m; sz[j] = Math.sign(u) * Math.pow(Math.abs(u), PW) * span; }
    for (let i = 0; i < nc; i++) T.setCol(c, Gp, i, a0 + sx[i] / (R * kl), cellOf(sx, i));
    for (let j = 0; j < nr; j++) T.setRow(c, Gp, j, z0 + sz[j], cellOf(sz, j));
    const vert = (i, j) => { // a vertex as patchJob makes it: continent (float32, every vertex on the map), height, airfield
      const k = j * nc + i;
      let h = hs.get(k);
      if (h === undefined) {
        h = Math.fround(T.height(c, Gp, i, j, Math.fround(T.contAt(c, Gp.ang[i], Gp.phi[j])), true));
        if (T.fieldAt(Gp.ea[i], Gp.z[j], FQP).w > 0) h = Math.fround(fieldGround(FQP, Gp.ea[i], Gp.z[j], Math.max(Gp.dx[i], Gp.dz[j]), h));
        hs.set(k, h);
      }
      return h;
    };
    if (pave) { const job = paveGround(Gp, nc, nr, (k) => vert(k % nc, (k - (k % nc)) / nc), (k, h) => hs.set(k, Math.fround(h))); while (!job.next().done); } // (after: vert caches what it worked out)
    const cellAt = (e, z) => {
      const s = ctx.wrapAngle(A(e) - a0) * R * kl, t = z - z0, i = bs(sx, s), j = bs(sz, t);
      return { i, j, tx: (s - sx[i]) / (sx[i + 1] - sx[i]), tz: (t - sz[j]) / (sz[j + 1] - sz[j]) };
    };
    // meshHeight's reading (bilinear)
    const drawn = (e, z) => { const { i, j, tx, tz } = cellAt(e, z); return ctx.lerp(ctx.lerp(vert(i, j), vert(i + 1, j), tx), ctx.lerp(vert(i, j + 1), vert(i + 1, j + 1), tx), tz); };
    // what its triangles draw (the index splits each cell from its +a corner to its +z one)
    const tri = (e, z) => {
      const { i, j, tx, tz } = cellAt(e, z), h00 = vert(i, j), h10 = vert(i + 1, j), h01 = vert(i, j + 1), h11 = vert(i + 1, j + 1);
      return tx + tz <= 1 ? h00 + (h10 - h00) * tx + (h01 - h00) * tz : h11 + (h01 - h11) * (1 - tx) + (h10 - h11) * (1 - tz);
    };
    const size = (e, z) => { const { i, j } = cellAt(e, z); return Math.max(sx[i + 1] - sx[i], sz[j + 1] - sz[j]); }; // (the cell under (e, z): its longer side)
    return { span, drawn, tri, size, cell: (r) => cellOf(sx, bs(sx, r)) };
  }
  return (ctx.__patchLib = { patchAt, fieldGround, fieldLayout, paveGround });
}
module.exports = { patchAt: (ctx, ...a) => lib(ctx).patchAt(...a), lib };
