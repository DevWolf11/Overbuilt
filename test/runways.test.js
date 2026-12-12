// The runways seen from the air (render3d paveGround, mirrored by test/lib/patch.js): the terrain patch's coarse cells a
// few km off reached across a runway from the higher ground beside it and drew the grass over the strip (up to 20 m over
// the space centre's, 5 m over an airfield's ends). For views round each runway (the space centre's and both airfields',
// 1.5-12 km off, 150 and 1500 m up, eight headings, High and Low):
//  - the ground drawn (the patch's triangles) is nowhere over the paving (every 10 m along the strip, 4 m across);
//  - and only there: the ground drawn more than 2.5 cells (+ 2 m) off a strip is exactly what it was without the fix
//    (the first version lowered every vertex within a cell and a half to the strip's level, and drew hills 2-3 km off
//    20-80 m low, popping back up as the plane came near);
//  - the drawn ground's RMS error against the physics' heights (5 km round each strip, the strip itself left out) is
//    within 1.5 m of what it was without the fix, on average over the views (the space centre's: 14.7 → 15.9 m;
//    the 95159c7 version had 18.3), and no point's drawn ground lowered by more than 45 m (inside the cells over it).
//   node test/runways.test.js     (about 5 s)
const G = require('./lib/game.js'), { patchAt } = require('./lib/patch.js');
const t = G.checks('runways: the ground drawn round them kept under the paving, and only there');
const ctx = G.load({});
const T = ctx.Terrain, EARTH = ctx.EARTH, A = (e) => ctx.siteAngle(EARTH, e), F = EARTH.airfields, rw = EARTH.runway;
const mid = (rw.from + rw.to) / 2, tH = (e) => ctx.terrainHeight(EARTH, A(e));
// name, centre e and z, the way it runs (c, s), half its length, the paving's level at u along it
const fields = [['the space centre', mid, 0, 1, 0, (rw.to - rw.from) / 2, (u) => tH(mid + u) + 0.04],
  ...Object.keys(F).map((k) => [k, F[k].e, F[k].z, F[k].c, F[k].s, F[k].hl, () => F[k].h + 0.05])];
for (const [nm, fe, fz, fc, fs, hl, lvl] of fields) {
  const at = (u, v) => [fe + u * fc - v * fs, fz + u * fs + v * fc];
  let views = 0, over = 0, worstOver = -1e9, overAt = null, moved = 0, movedAt = null, deep = 0, deepAt = null, r0 = 0, r1 = 0;
  for (const high of [true, false]) for (const D of [1500, 3000, 6000, 12000]) for (const up of [150, 1500]) for (let hd = 0; hd < 8; hd++) {
    const tt = (hd * Math.PI) / 4, ce = fe + D * Math.cos(tt), cz = fz + D * Math.sin(tt), view = [high ? 'High' : 'Low', D, up, hd * 45];
    const P = patchAt(ctx, ce, cz, high, up, 30), P0 = patchAt(ctx, ce, cz, high, up, 30, false);
    views++;
    let mx = -1e9, mxAt = null;
    for (let u = -hl; u <= hl; u += 10) for (let v = -22; v <= 22; v += 4) {
      const [e, z] = at(u, v), d = P.tri(e, z) - lvl(u);
      if (d > mx) { mx = d; mxAt = [Math.round(u), v]; }
    }
    if (mx > 0) over++;
    if (mx > worstOver) { worstOver = mx; overAt = [view, mxAt]; }
    let e0 = 0, e1 = 0, n = 0;
    for (let u = -hl - 2500; u <= hl + 2500; u += 100) for (let v = -2500; v <= 2500; v += 100) {
      if (Math.abs(u) <= hl + 30 && Math.abs(v) <= 60) continue; // (not the strip itself)
      const [e, z] = at(u, v), g = T.heightAt(EARTH, A(e), z);
      if (g < 0) continue;
      const h = P.tri(e, z), h0 = P0.tri(e, z), dist = Math.hypot(Math.max(Math.abs(u) - hl, 0), Math.max(Math.abs(v) - 22.5, 0));
      e0 += (h0 - g) ** 2; e1 += (h - g) ** 2; n++;
      if (dist > P.size(e, z) * 2.5 + 2 && Math.abs(h - h0) > moved) { moved = Math.abs(h - h0); movedAt = [view, u, v]; }
      if (h0 - h > deep) { deep = h0 - h; deepAt = [view, u, v]; }
    }
    r0 += Math.sqrt(e0 / n); r1 += Math.sqrt(e1 / n);
  }
  t(`${nm}: the ground drawn nowhere over the runway in ${views} views (worst ${worstOver.toFixed(2)} m)`, over === 0, { over, overAt });
  t(`${nm}: the ground drawn more than 2.5 cells off the strip as it was without the fix (worst ${moved.toFixed(3)} m)`, moved < 1e-3, movedAt);
  t(`${nm}: the RMS error against the physics' ground ${(r0 / views).toFixed(2)} → ${(r1 / views).toFixed(2)} m, within 1.5 m; lowered by ${deep.toFixed(1)} m at most`,
    r1 / views - r0 / views < 1.5 && deep < 45, deepAt);
}
t.done();
