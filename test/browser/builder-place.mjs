// Free placement on Armour and ships (the builder's Centre button): with Centre on (the default) a part dropped on top of
// a hull, deck or turret in 3D goes to its middle, as it always did; off, it goes where it was dropped (two gun rings
// side by side on one of the Arley's midsections, two machine-gun mounts on the TK-34's engine deck), still to the middle
// when dropped near it, hanging on what it went on, never into another part. The button shows only for Armour and ships,
// remembers itself, and the 3D hint says which. Then the parts save, load and go into a code unchanged, launch, aim and
// fire, each from its own place; in 2D a ring or turret's depth row shows with Centre off, and the slider moves it across.
// A part put on top always rests on the shape of what it hangs on (a ship's sheer deck, a sloped turret), never up in the
// air at its box's top: a sweep over every stock ship and Armour vehicle in 3D and 2D.
//   node test/browser/builder-place.mjs        (screenshots: SHOTS=<dir>, default test/.cache/shots/)
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, launch, serve, watch, openGame, checks } from '../lib/browser.mjs';
const SHOTS = (process.env.SHOTS || path.join(ROOT, 'test', '.cache', 'shots')) + path.sep;
fs.mkdirSync(SHOTS, { recursive: true });
const srv = await serve(), b = await launch();
const errs = [];
const ok = checks('builder: free placement (Centre)');
const page = await (await b.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
watch(page, errs);
await openGame(page, srv.url, { build3d: true });
await page.evaluate(() => App.toBuild());
await page.waitForFunction(() => Render3D.ready && App.preview3D(), null, { timeout: 30000 });
const ev = (f, a) => page.evaluate(f, a);
// (the real tanks) the TK-34 as it stood before, on the old parts (still in the tray): what these checks measure was laid out
// on its hull, so they keep it; the stock TK-34 now stands on its own real hull and turret
const OLD_TK34 = [{"type":"hullMedium","x":0,"y":1.1,"flip":false,"rot":0,"skin":"steppe"},{"type":"trackMed","x":0,"y":0.5,"flip":false,"rot":0,"z":-1.35,"att":0,"skin":"steppe"},{"type":"trackMed","x":0,"y":0.5,"flip":false,"rot":0,"z":1.35,"att":0,"skin":"steppe"},{"type":"engDiesel","x":-1.8,"y":1.1,"flip":true,"rot":0,"att":0},{"type":"ringM","x":0,"y":1.85,"flip":false,"rot":0,"att":0,"skin":"steppe"},{"type":"turretCast","x":0,"y":2.425,"flip":false,"rot":0,"att":4,"skin":"steppe"},{"type":"gun85","x":2.622,"y":2.425,"flip":false,"rot":3,"att":5,"skin":"steppe"},{"type":"mgCoax","x":1.4,"y":2.425,"flip":false,"rot":3,"z":0.6,"att":5},{"type":"mgCoax","x":2.03,"y":1.35,"flip":false,"rot":3,"z":0.55,"att":0}];
await page.addInitScript((r) => { window.OLD_TK34 = r; }, OLD_TK34); await ev((r) => { window.OLD_TK34 = r; }, OLD_TK34); // (kept over a reload)
// a design point on screen, once the hangar's camera has stopped easing
const settle = async (x, y, z) => {
  const at = () => ev(([x, y, z]) => Render3D.designToScreen(x, y, z), [x, y, z]);
  let p = await at();
  for (let i = 0; i < 40; i++) { await page.waitForTimeout(200); const q = await at(); if (p && q && Math.hypot(q.x - p.x, q.y - p.y) < 0.5) return q; p = q; }
  return p;
};
// drag a part from the tray to that point on screen (the drag's own path: surfaceHit, attach, the ghost, the drop)
const drop = (type, a) => ev(([type, a]) => {
  Builder.drag = { type, fromPalette: true, offset: { x: 0, y: 0 }, rot: Builder.defaultRot(PARTS[type]) };
  Render3D.editView(true);
  Builder.dragTo(a.x, a.y);
  const g = Builder.drag.ghost, n0 = Builder.parts.length;
  Builder.dropDrag(a.y);
  return { ghost: g && { x: g.x, y: g.y, z: g.z, ok: g.ok, host: g.host && g.host.type }, added: Builder.parts.length - n0 };
}, [type, a]);
const view = async (pitch) => { await ev((p) => { Render3D.resetCamera(true); Render3D.orbitBy(0, p); }, pitch); await page.waitForTimeout(300); };
const placed = (type) => ev((type) => Builder.parts.filter((p) => p.type === type).map((p) => ({ x: p.x, y: p.y, z: +partZ(p).toFixed(3), host: (Builder.parts.find((q) => q.id === p.att) || {}).type || null })), type);

// ---- 1. the button: Armour and ships only, on by default
let r = await ev(() => { Builder.loadTemplate('jumbo'); const a = $('#btn-snapc').hidden; Builder.loadDesign({ name: 'TK-34', kind: 'tank', parts: OLD_TK34 }); return { plane: a, tank: $('#btn-snapc').hidden, on: Builder.snapC, pressed: $('#btn-snapc').getAttribute('aria-pressed'), hint: $('#build-3d-hint').textContent }; });
ok('Centre: hidden on a plane, shown on Armour, on by default, and the 3D hint says so', r.plane && !r.tank && r.on && r.pressed === 'true' && /Centre off to put them anywhere/.test(r.hint), JSON.stringify(r));

// ---- 2. Centre on: a mount dropped on the TK-34's engine deck goes to the hull's middle, as ever
await ev(() => { Builder.loadDesign({ name: 'TK-34', kind: 'tank', parts: OLD_TK34 }); Builder.symmetry = false; Builder.parts = Builder.parts.filter((p) => p.type === 'hullMedium' || p.type === 'trackMed'); Builder.changed(); });
await view(120);
let at = await settle(-2.2, 1.75, 0.9);
r = await drop('mgHeavy', at);
ok('Centre on: dropped 2.2 m aft and 0.9 m right on the hull, it goes to the hull\'s middle (the old rule)', r.added === 1 && r.ghost.x === 0 && r.ghost.z === 0, JSON.stringify(r));

// ---- 3. Centre off (the button), remembered over a reload
await page.locator('#btn-snapc').click();
r = await ev(() => ({ on: Builder.snapC, pressed: $('#btn-snapc').getAttribute('aria-pressed'), stored: localStorage.getItem('rss.snapCentre'), hint: $('#build-3d-hint').textContent }));
ok('the button turns Centre off, stored, the hint follows', !r.on && r.pressed === 'false' && r.stored === 'false' && /Centre off: on top too/.test(r.hint), JSON.stringify(r));
await page.reload();
await page.waitForTimeout(400);
await ev(() => App.toBuild());
await page.waitForFunction(() => Render3D.ready && App.preview3D(), null, { timeout: 30000 });
r = await ev(() => { Builder.loadDesign({ name: 'TK-34', kind: 'tank', parts: OLD_TK34 }); return { on: Builder.snapC, pressed: $('#btn-snapc').getAttribute('aria-pressed') }; });
ok('Centre off survives a reload', !r.on && r.pressed === 'false', JSON.stringify(r));

// ---- 4. the TK-34: two machine-gun mounts side by side on the engine deck (symmetry gives the pair)
await ev(() => { Builder.loadDesign({ name: 'TK-34', kind: 'tank', parts: OLD_TK34 }); Builder.symmetry = true; Builder.changed(); });
await view(120);
at = await settle(-2.2, 1.75, 0.9);
r = await drop('mgHeavy', at);
let mg = await placed('mgHeavy');
ok('Centre off: a mount dropped 2.2 m aft and 0.9 m right lands there on the hull, with its twin 0.9 m left', r.added === 2 && mg.length === 2 && mg.every((p) => Math.abs(p.x + 2.2) < 0.02 && Math.abs(Math.abs(p.z) - 0.9) < 0.02 && p.host === 'hullMedium' && Math.abs(p.y - 2) < 0.02) && mg[0].z === -mg[1].z, JSON.stringify({ r, mg }));
r = await ev(() => { const s = Builder.attach('mgHeavy', 3, { part: Builder.parts.find((p) => p.type === 'hullMedium'), x: -2.1, y: 1.75, z: 0.8, nx: 0, ny: 1, nz: 0 }, Builder.parts); return { x: s.x, z: s.z, ok: s.ok }; });
ok('a second one put on the hull where the first stands: refused (red: no overlapping parts)', !r.ok, JSON.stringify(r));
const near = await ev(() => { const s = Builder.attach('ringS', 0, { part: Builder.parts.find((p) => p.type === 'hullMedium'), x: 0.2, y: 1.75, z: 0.12, nx: 0, ny: 1, nz: 0 }, Builder.parts); return { x: s.x, z: s.z }; });
ok('dropped within 15% of the middle (and 30 cm), it still goes to the middle', near.x === 0 && near.z === 0, JSON.stringify(near));
await page.waitForTimeout(800);
await page.screenshot({ path: SHOTS + 'place-tk34.png' });

// ---- 4b. her bow, aft of its middle, where the sheer deck runs 1.25 m under the bow's box: a ring dropped there sits on
// the deck itself (it stayed up at the box's top, floating, when the step down onto the deck was refused); her hull
// alone, so nothing of hers stands between the pointer and the deck
await ev(() => { Builder.loadTemplate('arley'); Builder.symmetry = false; Builder.parts = Builder.parts.filter((p) => p.def.shull); Builder.cam.scale = 30; Builder.setXray(false); Builder.changed(); });
await view(150);
const bow = await ev(() => { const h = Builder.parts.find((p) => p.type === 'hbBowX'), R = partRect(h); return { x: h.x - 0.3 * (R.r - R.l), t: R.t }; });
for (let i = 0; i < 6; i++) { // (the spot in the middle of the view, clear of the tray)
  const p = await settle(bow.x, 5.9, 4), a = await ev(() => Builder.viewArea());
  if (!p || Math.hypot(p.x - a.cx, p.y - a.cy) < 4) break;
  await ev(([dx, dy]) => Render3D.panBy(dx, dy), [a.cx - p.x, a.cy - p.y]);
}
at = await settle(bow.x, 5.9, 4);
r = at ? await drop('nRingM', at) : { at };
r.sits = await ev(() => { const g = Builder.parts.filter((p) => p.type === 'nRingM').find((p) => p.x > 48), h = g && Builder.parts.find((q) => q.id === g.att); return g && { y: g.y, z: partZ(g), host: h && h.type, rests: !!h && Builder.rests(h, g), holds: !!h && Builder.holds(h, g) }; });
ok('Centre off: a ring dropped on the Arley\'s bow aft of its middle rests on the sheer deck, not 1.25 m up at the box\'s top', r.added === 1 && r.sits && r.sits.host === 'hbBowX' && r.sits.rests && r.sits.holds && r.sits.y < bow.t, JSON.stringify(r));
await ev(() => { Builder.selected = null; Builder.renderInfo(); });

// ---- 5. the Arley: two gun rings side by side on her aft midsection, a 76 mm on each
await ev(() => { Builder.loadTemplate('arley'); Builder.symmetry = true; Builder.cam.scale = 60; Builder.changed(); });
await view(150);
const deck = await ev(() => { const h = Builder.parts.find((p) => p.type === 'hbMidX' && p.x === -36); return partRect(h).t; });
let ringAt = null;
for (const x of [-36, -40, -32, -44, -28]) { // (the first spot on her deck clear of her own kit)
  at = await settle(x, deck, 5);
  r = await drop('nRingM', at);
  if (r.added) { ringAt = x; break; }
}
let rings = (await placed('nRingM')).filter((p) => Math.abs(Math.abs(p.z) - 5) < 0.05);
ok('Centre off: a gun ring dropped 5 m to starboard on a midsection lands there, its twin 5 m to port, both on the hull', ringAt != null && rings.length === 2 && rings.every((p) => Math.abs(p.x - ringAt) < 0.05 && /^hb/.test(p.host)), JSON.stringify({ ringAt, r, rings }));
const rt = await ev((z) => { const g = Builder.parts.find((p) => p.type === 'nRingM' && Math.abs(partZ(p) - z) < 0.05); return partRect(g).t; }, 5);
at = await settle(rings[0].x, rt, 5);
r = await drop('nGun76', at);
let guns = (await placed('nGun76')).filter((p) => Math.abs(Math.abs(p.z) - 5) < 0.05);
ok('a 76 mm dropped on the starboard ring: on its middle, and its twin on the port ring', guns.length === 2 && guns.every((p) => p.host === 'nRingM' && Math.abs(p.x - rings[0].x) < 0.05), JSON.stringify({ r, guns }));
await ev(() => { Builder.selected = null; Builder.renderInfo(); });
// (the picture: the rings in the middle of the view, a little further off)
await ev(() => { Builder.cam.scale = 30; Builder.setXray(false); });
for (let i = 0; i < 6; i++) {
  const p = await settle(ringAt, deck, 0), a = await ev(() => Builder.viewArea());
  if (!p || Math.hypot(p.x - a.cx, p.y - a.cy) < 4) break;
  await ev(([dx, dy]) => Render3D.panBy(dx, dy), [a.cx - p.x, a.cy - p.y]);
}
await page.waitForTimeout(800);
await page.screenshot({ path: SHOTS + 'place-arley.png' });

// ---- 6. save, load and a code: the same parts where they were
r = await ev(() => {
  const sig = (ps) => ps.filter((p) => ['nRingM', 'nGun76'].includes(p.type)).map((p) => [p.type, p.x, p.y, +partZ(p).toFixed(3), p.rot | 0]).sort().join('|');
  const before = sig(Builder.parts), d = Builder.serialize();
  Builder.storeDesign('Free Arley');
  Builder.loadDesign({ name: 'TK-34', kind: 'tank', parts: OLD_TK34 });
  Builder.loadDesign(Builder.designs().find((x) => x.name === 'Free Arley'));
  const saved = sig(Builder.parts), code = Builder.designCode(d), back = Builder.parseCode(code);
  const coded = back ? sig(partsFromDesign(back.parts)) : null;
  const rows = mpSpawnRows(Builder.parts.map((p, i) => [i + 1, p.type, p.x, p.y, p.rot || 0, p.flip ? 1 : 0, partZ(p), 0, 0]), 5000);
  const peer = sig(rows.map((q) => ({ type: q[1], x: q[2], y: q[3], rot: q[4], def: PARTS[q[1]], z: q[6] })));
  return { before, same: saved === before, coded: coded === before, peer: peer === before, prefix: code.slice(0, 5) };
});
ok('saved and loaded, as a code and as a peer\'s spawn rows: every ring and gun where it was', r.same && r.coded && r.peer && r.before.split('|').length >= 4, JSON.stringify(r));

// ---- 7. she launches; the off-centre guns turn with their rings, aim and fire, each from its own muzzle
await ev(() => App.launch());
await page.waitForFunction(() => typeof Flight !== 'undefined' && Flight.running && Flight.active, null, { timeout: 90000 });
await page.waitForTimeout(1500);
r = await ev(() => {
  const v = Flight.active, F = Flight, gs = v.parts.filter((p) => p.type === 'nGun76' && Math.abs(Math.abs(partZ(p)) - 5) < 0.05), o = [];
  for (const g of gs) {
    const grp = v.tgOf && v.tgOf.get ? v.tgOf.get(g.id) : null, n0 = Combat.S.shots.length;
    const okShot = Aim.shoot(v, g, F), sh = Combat.S.shots[Combat.S.shots.length - 1], m = Aim.muzzle(v, g, { x: 0, y: 0, z: 0 });
    o.push({ z: partZ(g), turns: !!(grp || (v.tg || []).some((t) => t.ids && (t.ids.has ? t.ids.has(g.id) : t.ids.includes(g.id)))), aimed: (v.aimed || []).includes(g), shot: okShot !== false && Combat.S.shots.length === n0 + 1, from: sh ? Math.hypot(sh.x - m.x, sh.y - m.y, sh.z - m.z) : null });
  }
  const ms = gs.map((g) => Aim.muzzle(v, g, { x: 0, y: 0, z: 0 }));
  return { n: gs.length, o, apart: ms.length === 2 ? Math.hypot(ms[0].x - ms[1].x, ms[0].y - ms[1].y, ms[0].z - ms[1].z) : 0, ring: v.parts.filter((p) => p.type === 'nRingM').length };
});
ok('in flight both off-centre 76 mm guns are aimed parts on turning rings and each fires a shell from its own muzzle, 10 m apart', r.n === 2 && r.o.every((g) => g.turns && g.aimed && g.shot && g.from < 0.5) && Math.abs(r.apart - 10) < 0.6, JSON.stringify(r));
await page.screenshot({ path: SHOTS + 'place-arley-flight.png' });
await ev(() => App.toBuild());
await page.waitForTimeout(500);

// ---- 8. 2D: with Centre off a turret ring's depth row shows, and the slider moves it across; Centre on hides it again
await ev(() => { App.setPreview3D(false); App.toBuild(); });
await page.waitForTimeout(500);
r = await ev(() => {
  Builder.loadDesign({ name: 'TK-34', kind: 'tank', parts: OLD_TK34 }); Builder.symmetry = false;
  const ring = Builder.parts.find((p) => p.type === 'ringM');
  Builder.selected = ring; Builder.renderInfo();
  const shown = !$('#pi-depth').hidden;
  Builder.selected = Builder.parts.find((p) => p.type === 'hullMedium'); Builder.renderInfo();
  const hull = !$('#pi-depth').hidden;
  Builder.setSnapCentre(true); Builder.selected = ring; Builder.renderInfo();
  const on = !$('#pi-depth').hidden;
  Builder.setSnapCentre(false);
  return { shown, hull, on };
});
ok('2D, Centre off: a turret ring shows its depth row (a hull never does); Centre on hides it as before', r.shown && !r.hull && !r.on, JSON.stringify(r));
r = await ev(() => {
  Builder.loadDesign({ name: 'TK-34', kind: 'tank', parts: OLD_TK34 }); Builder.symmetry = false;
  const h = Builder.parts.find((p) => p.type === 'hullMedium'), s = Builder.snap('mgHeavy', { x: -2.2, y: partRect(h).t + 0.3 }, [], 3);
  Builder.addPart('mgHeavy', s.x, s.y, 3, { z: s.z, att: s.att, host: s.host });
  const p = Builder.selected; Builder.renderInfo(); Builder.setDepth(0.9, true); Builder.changed();
  return { x: p.x, z: partZ(p), att: (Builder.parts.find((q) => q.id === p.att) || {}).type, row: !$('#pi-depth').hidden };
});
ok('2D: a mount dropped on the engine deck hangs on the hull and the depth slider puts it 0.9 m to the right', Math.abs(r.x + 2.2) < 0.3 && Math.abs(r.z - 0.9) < 1e-6 && r.att === 'hullMedium' && r.row, JSON.stringify(r));
await page.waitForTimeout(400);
await page.screenshot({ path: SHOTS + 'place-2d.png' });

// ---- 9. a phone in portrait: the button in the column, not under a panel
const phone = await (await b.newContext({ viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })).newPage();
watch(phone, errs, '360x640 ');
await openGame(phone, srv.url, { build3d: false });
await phone.evaluate(() => App.toBuild());
await phone.waitForTimeout(300);
r = await phone.evaluate(() => { Builder.loadTemplate('cyclon'); Builder.selected = null; Builder.renderInfo(); const q = $('#btn-snapc').getBoundingClientRect(), e = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2); return { hidden: $('#btn-snapc').hidden, w: q.width, top: e && (e === $('#btn-snapc') || $('#btn-snapc').contains(e)), inside: q.left >= 0 && q.right <= innerWidth && q.top >= 0 && q.bottom <= innerHeight }; });
ok('phone 360×640: the Centre button shows for a ship, on screen and on top', !r.hidden && r.w > 20 && r.top && r.inside, JSON.stringify(r));
await phone.locator('#btn-snapc').tap();
r = await phone.evaluate(() => ({ on: Builder.snapC }));
ok('phone: a tap turns it off', !r.on, JSON.stringify(r));
await phone.screenshot({ path: SHOTS + 'place-phone.png' });

// ---- 10. no floats anywhere: with Centre off, rings, guns and mounts put on top of every hull, deck, ring and turret of
// every stock ship and Armour vehicle, at a grid of points, in 3D (attach) and in 2D from the tray (snap), either rest on
// the shape of what they hang on (moved 3 cm towards it they would cut into it) or are refused; never left up in the air
// at a box's top (323 of 3,738 such before, among them the Arley's and Olivar's bows, the Cyclon's, the MA-1's turret, and in 2D
// a gun from the tray at the centre line over a ring 5 m out); and none of them jams a turret (a part hung on a gun barrel
// it only lay on, joined to the hull beside it: 234 of 16,918 3D drops on Armour and ships did once)
r = await ev(() => {
  Builder.setSnapCentre(false);
  const o = { n: 0, placed: 0, floats: [], jams: [], kinds: new Set() }, pick = { ship: ['nRingM', 'nGun76', 'ciws'], tank: ['ringS', 'mgHeavy'] };
  for (const id of Object.keys(TEMPLATES).filter((k) => TEMPLATES[k].kind === 'tank' || TEMPLATES[k].kind === 'ship')) {
    Builder.loadTemplate(id); Builder.symmetry = false; o.kinds.add(Builder.kind);
    const base = Builder.parts.slice(), jam0 = Aim.groupsOfParts(base, buildAdjacency(base)).filter((g) => g.jam).length;
    const types = pick[Builder.kind].filter((t) => PARTS[t]), hosts = Builder.parts.filter((p) => p.def.shull || (p.def.gv && !isSurface(p.def) && /^(hull|ring|roof|deck)$/.test(p.def.place)));
    const check = (mode, type, rot, s, h) => {
      o.n++;
      if (!s || !s.ok) return;
      o.placed++;
      const p = { def: PARTS[type], type, x: s.x, y: s.y, z: s.z, rot }, a = s.att;
      const row = [id, mode, type, h.type, a && a.type, +s.x.toFixed(2), +s.y.toFixed(2), +s.z.toFixed(2)];
      if (!a || !Builder.holds(a, p) || !base.some((q) => Builder.rests(q, p))) o.floats.push(row);
      const ps = base.concat([{ id: 'probe', ...p, att: a ? a.id : null }]);
      if (Aim.groupsOfParts(ps, buildAdjacency(ps)).filter((g) => g.jam).length > jam0) o.jams.push(row);
    };
    for (const h of hosts) {
      const R = partRect(h), hd = partDepth(h) / 2;
      for (const type of types) {
        const rot = Builder.defaultRot(PARTS[type]);
        for (const fx of [-0.4, -0.15, 0.1, 0.35]) for (const fz of [-0.6, 0, 0.45]) check('3D', type, rot, Builder.attach(type, rot, { part: h, x: h.x + fx * (R.r - R.l), y: R.t, z: partZ(h) + fz * hd, nx: 0, ny: 1, nz: 0 }, Builder.parts), h);
        for (const fx of [-0.3, 0, 0.3]) check('2D', type, rot, Builder.snap(type, { x: h.x + fx * (R.r - R.l), y: R.t + 0.3 }, [], rot), h);
      }
    }
  }
  // and the 2D case itself: a 76 mm from the tray over a ring 5 m out on the Arley goes onto the ring, at its depth
  Builder.loadTemplate('arley'); Builder.symmetry = false;
  const mid = Builder.parts.find((p) => p.type === 'hbMidX' && p.x === -36), s0 = Builder.attach('nRingM', 0, { part: mid, x: -36, y: partRect(mid).t, z: 5, nx: 0, ny: 1, nz: 0 }, Builder.parts);
  Builder.addPart('nRingM', s0.x, s0.y, 0, { z: s0.z, att: s0.att, host: s0.host });
  const ring = Builder.selected, g = Builder.snap('nGun76', { x: ring.x, y: partRect(ring).t + 0.5 }, [], Builder.defaultRot(PARTS.nGun76));
  o.gun = { z: g.z, att: g.att && g.att.type, ok: g.ok };
  o.kinds = [...o.kinds];
  return o;
});
ok(`no floats: ${r.placed} of ${r.n} drops on every stock ship's and Armour vehicle's hulls, decks and turrets (3D and 2D) placed, each resting on what it hangs on`, r.floats.length === 0 && r.placed > 2000 && r.kinds.length === 2, JSON.stringify({ n: r.n, placed: r.placed, floats: r.floats.slice(0, 12) }));
ok(`no jams: none of those drops jams a turret (hung on a gun or a turret's part it was only lying against, beside the hull it touches)`, r.jams.length === 0, JSON.stringify({ jams: r.jams.length, ex: r.jams.slice(0, 12) }));
ok('2D: a 76 mm from the tray over a ring 5 m off the centre line goes onto the ring at its depth', r.gun.ok && r.gun.att === 'nRingM' && Math.abs(r.gun.z - 5) < 1e-6, JSON.stringify(r.gun));

ok('no page errors', errs.length === 0, errs.join('\n'));
ok.done();
await b.close(); srv.close();
