// The runways seen from the air (render3d paveGround, mirrored by test/lib/patch.js): the terrain patch's coarse cells a
// few km off reached across a runway from the higher ground beside it and drew the grass over the strip (up to 20 m over
// the space centre's, 5 m over an airfield's ends). For views round each runway (the space centre's and both airfields',
// 1.5-12 km off, 150 and 1500 m up, eight headings, High and Low):
//  - the ground drawn (the patch's triangles) is nowhere over the paving (every 10 m along the strip, 4 m across);
//  - and only there: nothing more than 2.5 cells (+ 2 m) off a strip is lowered (the first version lowered every vertex
//    within a cell and a half to the strip's level, and drew hills 2-3 km off 20-80 m low, popping back up as the plane
//    came near), and no land drawn more than 3.5 cells off is raised (the sea vertices beside lowered land, below);
//  - the drawn ground's RMS error against the physics' heights (5 km round each strip, the strip itself left out) is
//    within 1.5 m of what it was without the fix, on average over the views (the space centre's: 14.68 → 15.47 m;
//    the 95159c7 version had 18.31, bf4f2a2 15.57), and no point's drawn ground lowered by more than 30 m at the
//    space centre, 12 m at an airfield (0f6c2b5, which floored a corner at the paving's level, pulled a hillside by
//    Scotland's strip down 40.9 m and Shetland's 15.9 m; now 26.4, 8.4 and 6.8 m);
//  - the coast drawn kept, within 2.5 cells of a strip (every 25 m): land drawn (0.3 m or more without the fix) drawn
//    under the sea's 0 m with it, and sea drawn (under 0) drawn as land (0.3 m or more), each under 1 km² over a
//    field's 128 views and 6 m under or up at most. bf4f2a2 lowered a limit's corners whatever stood beside them,
//    a shore vertex at +1 m among them, and drew 4.78 km² of the space centre's land as sea, down to 10 m under, in 69
//    of its views; now 0.75 km² (4.4 m) and 0.53 km² of sea as land (4.8 m), where a coarse cell far off can't keep
//    its coast both ways.
//   node test/runways.test.js     (about 10 s)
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
  let views = 0, wet = 0, wetMax = 0, wetAt = null, dry = 0, dryMax = 0, dryAt = null, over = 0, worstOver = -1e9, overAt = null, moved = 0, movedAt = null, raised = 0, raisedAt = null, deep = 0, deepAt = null, r0 = 0, r1 = 0;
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
    let cs = 0; // (the cells over the strip: the fix moves nothing past 2.5 of them, the check above)
    for (let u = -hl; u <= hl; u += 50) for (const v of [-22, 0, 22]) cs = Math.max(cs, P.size(...at(u, v)));
    const B = cs * 2.5 + 2;
    for (let u = -hl - B; u <= hl + B; u += 25) for (let v = -B; v <= B; v += 25) { // (the coast drawn: land, at PAVE_SHORE or more, and sea, under 0)
      const [e, z] = at(u, v), h0 = P0.tri(e, z), h = P.tri(e, z);
      if (h0 >= 0.3 && h < 0) { wet++; if (-h > wetMax) { wetMax = -h; wetAt = [view, Math.round(u), Math.round(v), +h0.toFixed(2), +h.toFixed(2)]; } }
      if (h0 < 0 && h >= 0.3) { dry++; if (h > dryMax) { dryMax = h; dryAt = [view, Math.round(u), Math.round(v), +h0.toFixed(2), +h.toFixed(2)]; } }
    }
    if (mx > worstOver) { worstOver = mx; overAt = [view, mxAt]; }
    let e0 = 0, e1 = 0, n = 0;
    for (let u = -hl - 2500; u <= hl + 2500; u += 100) for (let v = -2500; v <= 2500; v += 100) {
      if (Math.abs(u) <= hl + 30 && Math.abs(v) <= 60) continue; // (not the strip itself)
      const [e, z] = at(u, v), g = T.heightAt(EARTH, A(e), z);
      if (g < 0) continue;
      const h = P.tri(e, z), h0 = P0.tri(e, z), dist = Math.hypot(Math.max(Math.abs(u) - hl, 0), Math.max(Math.abs(v) - 22.5, 0));
      e0 += (h0 - g) ** 2; e1 += (h - g) ** 2; n++;
      if (dist > P.size(e, z) * 2.5 + 2 && h0 - h > moved) { moved = h0 - h; movedAt = [view, u, v]; }
      if (dist > P.size(e, z) * 3.5 + 2 && Math.max(h, h0) >= 0 && h - h0 > raised) { raised = h - h0; raisedAt = [view, u, v]; }
      if (h0 - h > deep) { deep = h0 - h; deepAt = [view, u, v]; }
    }
    r0 += Math.sqrt(e0 / n); r1 += Math.sqrt(e1 / n);
  }
  t(`${nm}: the ground drawn nowhere over the runway in ${views} views (worst ${worstOver.toFixed(2)} m)`, over === 0, { over, overAt });
  t(`${nm}: nothing lowered more than 2.5 cells off the strip (worst ${moved.toFixed(3)} m), no land drawn raised more than 3.5 off (${raised.toFixed(3)} m)`, moved < 1e-3 && raised < 1e-3, movedAt || raisedAt);
  const ws = (wet * 625) / 1e6, ds = (dry * 625) / 1e6;
  t(`${nm}: the coast drawn kept: land drawn under the sea ${ws.toFixed(2)} km² in all, at most ${wetMax.toFixed(2)} m under; sea drawn as land ${ds.toFixed(2)} km², at most ${dryMax.toFixed(2)} m up`,
    ws < 1 && ds < 1 && wetMax < 6 && dryMax < 6, { wetAt, dryAt });
  t(`${nm}: the RMS error against the physics' ground ${(r0 / views).toFixed(2)} → ${(r1 / views).toFixed(2)} m, within 1.5 m; lowered by ${deep.toFixed(1)} m at most`,
    r1 / views - r0 / views < 1.5 && deep < (nm === 'the space centre' ? 30 : 12), deepAt);
}
t.done();
