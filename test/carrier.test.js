// The carriers update (docs/ships/CARRIERS.md §4), its first two parts (C1: the catalogue, the hull and the builder):
// 1. the catalogue: the fifteen parts and their fields (the fourteen ship parts gv and ship, family Carriers, in their
//    tabs; the Tailhook a plane's, not gv), the fly decks, the hull class C's rings (one loft for the 2D art, the 3D model,
//    the clash shape, the hit triangles and the buoyancy), what a Hangar Deck takes (Carrier.fits) and cleans (cleanAir),
//    and that an old ship gets no carrier groups;
// 2. hydrostatics and trials in a calm sea: both stock carriers float at their marks with GM over 2 m, steam at their
//    target speeds, turn in under 2 km at speed heeling under 8°, and pitch under 2° in a Rough sea.
// 3. deck operations (C2): catapult launches at 0, 15 and 30 kn, the ski jump and its thrust warning, traps in calm and
//    rough seas at 0-30 kn (hooked at full power), no hook, bolters, her aircraft launched, flown, left circling her,
//    taken back, lost, struck below and turned round, a save and its load, and the gates (an old ship never opens them).
// 4. her air wing (C3): CAP off her catapults (their resets hers and yours alike) taking on a bandit, strikes from both
//    carriers sinking or stopping a boat, recall down the glide on rails onto her wires and below, a loss and its relief,
//    her side's safety, a room's refusal and a save with them up.
// 5. her own weapons and the computer's carriers (C4): the builder's Radar row for a ship, a computer's carrier with her
//    air wing on the enemy's side (CAP, a strike on our ship, into the wind to fly, standing off), a room's quiet, and
//    the Naval Range's carrier group with wave 4: called our place, sunk, her aircraft gone.
// (Multiplayer comes with C5.)
//   node test/carrier.test.js
const G = require('./lib/game.js');
const ctx = G.load({ earth: false });
const R = (c) => G.run(ctx, c);
const t = G.checks('carriers: catalogue, hull and builder (C1), deck operations (C2), her air wing (C3), her weapons and the computer\'s carriers (C4)');
const D = 180 / Math.PI;

// ================================================================ 1. the catalogue
const NEW = ['hbBowC', 'hbMidC', 'hbSternC', 'flightDeck', 'deckSponson', 'catapult', 'arrestGear', 'skiJump', 'acLift', 'hangarDeck', 'carrierIsland', 'steamPlant', 'screwXL', 'rudderXL', 'tailhook'];
const SHIPC = R(`Object.keys(PARTS).filter((k) => PARTS[k].family === 'Carriers')`);
t('15 new parts (456 in all; 494 with the stock vehicles\' 38 real ones, 588 with the stock planes\' 94), the 14 ship ones family Carriers and the Tailhook', JSON.stringify(SHIPC) === JSON.stringify(NEW) && R('Object.keys(PARTS).length') === 588, SHIPC);
t('...the 14 ship parts gv and ship, each in one of the Ship kind\'s six tabs (Flight deck: shAir, the sixth), with a place, a tier, a price, hit points and a description; the Tailhook a plane\'s (airGear, not gv)', R(`(() => {
  const cats = VEHICLE_KINDS.ship.cats;
  return cats.join() === 'shHull,shSuper,shDrive,shArms,shKit,shAir' && PART_CATEGORIES.some((c) => c.id === 'shAir' && c.name === 'Flight deck')
    && ${JSON.stringify(NEW.slice(0, 14))}.every((k) => { const d = PARTS[k]; return d.gv === true && d.ship === true && cats.includes(d.cat) && typeof d.place === 'string' && d.tier === 4 && d.cost > 0 && d.hp > 0 && d.mass > 0 && d.desc.length > 30; })
    && !PARTS.tailhook.gv && !PARTS.tailhook.ship && PARTS.tailhook.cat === 'airGear' && PARTS.tailhook.hook && PARTS.tailhook.hook.k > 0; })()`));
t('...in their tabs: three hulls, the flight deck\'s seven, the island, the plant and its screw and rudder', R(`['hbBowC', 'hbMidC', 'hbSternC'].every((k) => PARTS[k].cat === 'shHull') && ['flightDeck', 'deckSponson', 'catapult', 'arrestGear', 'skiJump', 'acLift', 'hangarDeck'].every((k) => PARTS[k].cat === 'shAir')
  && PARTS.carrierIsland.cat === 'shSuper' && ['steamPlant', 'screwXL', 'rudderXL'].every((k) => PARTS[k].cat === 'shDrive')`));
t('the fly decks: the slabs, sponsons, lifts and the ski jump carry deck.fly (the ski jump its ramp); the catapult, wires, lift and Hangar Deck their own fields', R(`['flightDeck', 'deckSponson', 'acLift', 'skiJump'].every((k) => PARTS[k].deck && PARTS[k].deck.fly === true) && !PARTS.helipad.deck.fly
  && PARTS.skiJump.deck.ramp.ang === PARTS.skiJump.skiJump.ang && PARTS.catapult.catapult.len > 0 && PARTS.catapult.catapult.v > 60 && PARTS.arrestGear.arrest.n === 4 && PARTS.arrestGear.arrest.run > 0
  && PARTS.acLift.acLift === true && PARTS.hangarDeck.airGroup.n === 6 && PARTS.hangarDeck.inner && PARTS.hangarDeck.airGroup.stock === 'fs35c' && PARTS.carrierIsland.island && PARTS.carrierIsland.control`));
t('no real designation in a name or description (Nimitz, Kuznetsov, Su-33, F-35C, Mk 7 or C-13 gear)', R(`Object.keys(PARTS).filter((k) => PARTS[k].family === 'Carriers').every((k) => !/(nimitz|kuznetsov|su-?33|f-?35c?\\b|mk ?7|c-?13|jbd|ford)/i.test(PARTS[k].name + ' ' + PARTS[k].desc))
  && ['nimits', 'kusnetsoff', 'sugoi33', 'fs35c'].every((k) => !/(nimitz|kuznetsov|su-?33|f-?35)/i.test(TEMPLATES[k].name + ' ' + TEMPLATES[k].blurb))`));
// the ski jump's profile (cvRampPts: the art's and the model's) rises from the slabs' thickness to its top at its exit angle
t('the ski jump\'s profile: its foot level with the slabs\' top (1.2 m up), its lip at the box\'s top, leaving at its ramp angle ±1°', R(`(() => { const d = PARTS.skiJump, P = cvRampPts(d), n = P.length - 1, a = Math.atan2(P[n][1] - P[n - 1][1], P[n][0] - P[n - 1][0]) * 180 / Math.PI, slope = Math.atan(2 * (d.h - 1.2) / d.w) * 180 / Math.PI;
  return Math.abs(P[0][1] - (-d.h / 2 + PARTS.flightDeck.h)) < 1e-9 && Math.abs(P[n][1] - d.h / 2) < 1e-9 && Math.abs(slope - d.deck.ramp.ang) < 1 && a < slope; })()`));
// the hull class C: its rings are the loft (shullOf), the clash shape and the hit triangles (shullTris)
const H = R(`['hbBowC', 'hbMidC', 'hbSternC'].map((k) => { const d = PARTS[k], S = shullOf(d), T = shullTris(d); return { k, cls: d.shull.cls, rings: S.rings.length, tris: T.tri.length / 3, deck: T.code.filter((c) => c === -6).length, x0: S.rings[0].x, x1: S.rings[S.rings.length - 1].x, w: d.w, keel: Math.min(...S.rings.map((r) => r.yk)), wl: S.wl }; })`);
t('hull class C: each segment lofted from its rings end to end (2D = 3D = clash = hit), a deck on top, 14 m from keel to deck, its marks 11 m', H.every((h) => h.cls === 'C' && h.rings >= 2 && h.tris > 20 && h.deck > 0 && Math.abs(h.x1 - h.x0 - h.w) < 1e-9 && h.wl - h.keel === 11), H);
t('...two midsections end to end join and don\'t clash; one pushed into the other clashes', R(`(() => { const a = makePart('hbMidC', 0, 0, {}), b = makePart('hbMidC', 40, 0, {}), c = makePart('hbMidC', 30, 0, {}); return !partsClash(a, b) && partsTouch(a, b) && partsClash(a, c); })()`));
t('Ship.spotOf refuses a class C hull on a destroyer\'s (too big a jump), and a Hangar Deck needs a hull', R(`(() => { const ps = [makePart('hbMidX', 0, 0, {})]; const s = Ship.spotOf('hbMidC', ps, {}); const h = Ship.spotOf('hangarDeck', [], {}); return !!(s && s.why) && (!h || !!h.why); })()`),
  R(`JSON.stringify([Ship.spotOf('hbMidC', [makePart('hbMidX', 0, 0, {})], {}), Ship.spotOf('hangarDeck', [], {})])`));
// what a Hangar Deck takes (spans and lengths as they stand: MP.measure's way), and its picks cleaned
const fit = R(`['fs35c', 'sugoi33', 'fs35', 'hummingbird', 'jumbo', 'bomber', 'bumble', 'arley'].map((k) => { const f = Carrier.fits(TEMPLATES[k], PARTS.hangarDeck.airGroup); return k + ':' + (f.ok ? 'ok' : f.why); })`);
t('a Hangar Deck takes the FS-35C, the Sugoi-33, the FS-35 and a helicopter; not the airliner or the bomber (28 m across), a drone or a ship', fit.slice(0, 4).every((s) => s.endsWith(':ok')) && /^jumbo:28 m across/.test(fit[4]) && /^bomber:28 m across/.test(fit[5])
  && !fit[6].endsWith(':ok') && !fit[7].endsWith(':ok'), fit);
t('the carriers\' jets: a tailhook each, the Sugoi-33 with canards and bombs (multirole), the FS-35C a fighter', R(`(() => { const S = TEMPLATES.sugoi33.parts.map((r) => r[0]), F = TEMPLATES.fs35c.parts.map((r) => r[0]); return S.includes('tailhook') && S.includes('canard') && S.includes('bombs') && F.includes('tailhook')
  && Carrier.role(TEMPLATES.sugoi33) === 'multi' && Carrier.role(TEMPLATES.fs35c) === 'fighter' && TEMPLATES.sugoi33.military && TEMPLATES.fs35c.military; })()`));
const ca = R(`(() => { const N = templateRows(TEMPLATES.nimits), rows = (k) => templateRows(TEMPLATES[k]);
  return {
    stock: JSON.stringify(Carrier.cleanAir([{ key: 'sugoi33' }, null], N)),
    unknown: Carrier.cleanAir([{ key: 'nope' }, { key: '__proto__' }, { key: 'arley' }, { key: 'bumble' }, { key: 'jumbo' }], N),
    notList: Carrier.cleanAir({ key: 'fs35c' }, N), noHangar: JSON.stringify(Carrier.cleanAir([{ key: 'fs35c' }], templateRows(TEMPLATES.arley))),
    rocket: Carrier.cleanAir([{ name: 'R', kind: 'rocket', parts: rows('hopper') }], N), big: Carrier.cleanAir([{ name: 'B', kind: 'plane', parts: Array(CARRIER.MAX_PARTS + 1).fill(rows('skylark')[0]) }], N),
    noCockpit: Carrier.cleanAir([{ name: 'W', kind: 'plane', parts: rows('skylark').filter((r) => !PARTS[r.type].control) }], N), wide: Carrier.cleanAir([{ name: 'J', kind: 'plane', parts: rows('jumbo') }], N),
    saved: (() => { const a = Carrier.cleanAir([null, { name: 'My jet<script>'.repeat(5), kind: 'plane', parts: rows('fs35c') }], N); return a && a[0] === null ? [a[1].name, a[1].kind, a[1].parts.length] : a; })(),
    long: (Carrier.cleanAir(Array(40).fill({ key: 'fs35c' }), null) || []).length,
  }; })()`);
t('cleanAir: a stock pick kept per Hangar Deck; unknown keys, ships, drones, a rocket, too many parts, no cockpit and too wide refused (each its hangar\'s stock); no Hangar Deck, no list; a saved jet kept with its name cut to 40', ca.stock === '[{"key":"sugoi33"},null]' && ca.unknown === null && ca.notList === null && ca.noHangar === 'null'
  && ca.rocket === null && ca.big === null && ca.noCockpit === null && ca.wide === null && JSON.stringify(ca.saved) === JSON.stringify(['My jet<script>My jet<script>My jet<scrip', 'plane', 16]) && ca.long === 16, ca);
// the groups: a carrier's v.sh.cv, an old ship none
const cv = R(`['nimits', 'kusnetsoff', 'arley', 'olivar'].map((k) => { const ps = partsFromDesign(templateRows(TEMPLATES[k])), v = new Vessel(ps, buildAdjacency(ps), EARTH); v.kind = 'ship'; v.rebuildGroups(); const C = v.sh.cv;
  return C ? [k, C.cats.length, C.wires.length, C.jumps.length, C.bays.length, C.lifts.length, !!C.island, C.decks.length > 0] : [k, null]; })`);
t('Ship.groups: the Nimits four catapults, wires, two Hangar Decks, three lifts and her island; the Kusnetsoff a ski jump, wires, one Hangar Deck, two lifts; the old ships no carrier groups (v.sh.cv null)',
  JSON.stringify(cv) === JSON.stringify([['nimits', 4, 1, 0, 2, 3, true, true], ['kusnetsoff', 0, 1, 1, 1, 2, true, true], ['arley', null], ['olivar', null]]), cv);
t('the builder\'s ship class: the two carriers "Carrier", the flying boat still last', R(`['nimits', 'kusnetsoff', 'arley', 'catalyna'].map((k) => shipClass(TEMPLATES[k]).name).join()`) === 'Carrier,Carrier,Destroyer,Flying boat');
const st = R(`['nimits', 'kusnetsoff'].map((k) => { const ps = partsFromDesign(templateRows(TEMPLATES[k])), s = Ship.stats(ps), w = []; Ship.warnings(ps, s, w); return { k, disp: Math.round(s.disp), draft: +s.draft.toFixed(2), GM: +s.GM.toFixed(2), heel: +s.heel.toFixed(2), trim: +s.trim.toFixed(2), kn: +(s.top * 1.9438).toFixed(1), cost: designCost(ps), w }; })`);
t('the builder\'s numbers: both float at their 11 m marks ±0.3 m, GM over 2 m, level, no warnings; the Nimits ~30 kn, the Kusnetsoff ~29; each within the Fleet tier ($300k)',
  st.every((s) => Math.abs(s.draft - 11) <= 0.3 && s.GM > 2 && Math.abs(s.heel) < 0.1 && Math.abs(s.trim) < 1 && !s.w.length && s.cost <= 300000) && st[0].kn >= 30 && st[1].kn >= 29, st);
// a design with a Hangar Deck: a builder warning with no flight deck over it, and with none to take off from
const w = R(`(() => { const ps = [makePart('hbMidC', 0, 0, {})], h = Ship.spotOf('hangarDeck', ps, {}); ps.push(makePart('hangarDeck', h.x, h.y, { att: ps[0].id })); const s = Ship.stats(ps), w = []; Ship.warnings(ps, s, w); return w; })()`);
t('a Hangar Deck in a bare hull: warned it has no flight deck over it', w.some((s) => /flight deck/i.test(s)), w);

// ================================================================ 2. hydrostatics and trials (a calm sea; a Rough one for the pitch)
// Each carrier settled 40 s at the bay, her draught and GM over 10 s; then under way at Flank (put at 30 kn, her plant
// at full power) 60 s and her speed; then hard over for 200 s: the turning circle (the furthest she gets from where the
// helm went over, the tactical diameter's measure) and her heel; then 60 s in a Rough sea at Half, her pitch.
const TARGET = { nimits: 30, kusnetsoff: 29 };
for (const key of ['nimits', 'kusnetsoff']) {
  const live = G.load({});
  const L2 = (c) => G.run(live, c);
  live.__v = G.craft(live, G.templateRows(live, key), 'ship'); live.__s = G.sim();
  L2('__v.placeOnSurface(EARTH, siteAngle(EARTH, EARTH.sites.bay.east - 2300), 0, 0, Math.PI); Ship.launch(__v)');
  L2(`Ship.setSea('calm'); var steps = (v, s, secs, each) => { for (let i = 0, n = Math.round(secs * 120); i < n; i++) { v.physicsStep(1 / 120, s); s.time = (s.time || 0) + 1 / 120; if (each && i % 60 === 59) each(); } };
    var mean = (secs, f) => { let n = 0, m = 0; steps(__v, __s, secs, () => { const x = f(); if (Number.isFinite(x)) { m += x; n++; } }); return n ? m / n : null; };`);
  const mark = L2(`(() => { const S = shullOf(PARTS.hbBowC); return S.wl - Math.min(...S.rings.map((r) => r.yk)); })()`);
  L2('steps(__v, __s, 40)');
  const fl = L2(`({ draft: mean(10, () => __v.draft), GM: mean(10, () => Ship.stab(__v)), afloat: !!__v.afloat })`);
  t(`${key}: afloat at her marks in flight (${fl.draft.toFixed(2)} m against ${mark} m, ±0.3), GM ${fl.GM.toFixed(2)} m (over 2)`, fl.afloat && Math.abs(fl.draft - mark) <= 0.3 && fl.GM > 2, fl);
  L2(`(() => { const v = __v, S = v.sh, f = v.axis(S.ax.x, S.ax.y, 0), V = 15.4; v.vx += f.x * V; v.vy += f.y * V; v.vz += f.z * V; S.tel = 4; S.pow = SHIP.TEL[7]; v.sas = 'hold'; })()`);
  L2('steps(__v, __s, 50)');
  const kn = L2('mean(10, () => __v.speed())') * 1.9438;
  t(`${key}: at Flank she holds ${kn.toFixed(1)} kn (her target ${TARGET[key]})`, kn >= TARGET[key], kn);
  const o = L2(`(() => { const v = __v, S = v.sh, p0 = [v.x, v.y, v.z]; let last = Ship.heading(v, S), turn = 0, heel = 0, dmax = 0, t180 = null;
    v.ctl.h = 1;
    steps(v, __s, 200, () => { const h = Ship.heading(v, S); turn += wrapAngle(h - last); last = h; heel = Math.max(heel, Math.abs(v.heel));
      dmax = Math.max(dmax, Math.hypot(v.x - p0[0], v.y - p0[1], v.z - p0[2])); if (t180 == null && Math.abs(turn) >= Math.PI) t180 = __s.time; });
    v.ctl.h = 0; return { turned: Math.abs(turn) * ${D}, dmax, heel: heel * ${D}, kn: v.speed() * 1.9438 }; })()`);
  t(`${key}: hard over from Flank she comes round ${o.turned.toFixed(0)}° in 200 s within ${o.dmax.toFixed(0)} m of where the helm went over (a turning circle under 2 km), heeling at most ${o.heel.toFixed(1)}° (under 8)`, o.turned >= 180 && o.dmax < 2000 && o.heel < 8, o);
  const bt = L2(`Ship.stats(partsFromDesign(templateRows(TEMPLATES.${key}))).turn`);
  t(`${key}: the builder's turning circle (${bt.toFixed(0)} m) is within 20% of the trial's (C2: it had shown ~5.8 km for the Nimits)`, Math.abs(bt / o.dmax - 1) < 0.2, [bt, o.dmax]);
  L2(`Ship.setSea('rough'); __v.sh.tel = 2; steps(__v, __s, 20)`);
  const p = L2(`(() => { let m = 0; steps(__v, __s, 60, () => { m = Math.max(m, Math.abs(__v.trim)); }); return { pitch: m * ${D}, afloat: !!__v.afloat }; })()`);
  t(`${key}: in a Rough sea at Half she pitches at most ${p.pitch.toFixed(2)}° (under 2°)`, p.afloat && p.pitch < 2, p);
}

// ================================================================ 3. deck operations (C2)
// A flight's stand-in (Object.create(Flight) with its screens stubbed: the real physicsTick, switchTo, catapult and
// breakParts), a carrier 2.3 km off the bay in a calm sea, stepped as the game steps (two 1/120 s substeps a frame, then
// Combat.frame). Her plane's launch is the player's U; a trap's approach is put on the glide d m astern of her third wire.
const B = G.load({ combat: true, ground: true, flight: true }), RB = (c) => G.run(B, c);
RB(`Math.random = mulberry32(4242);
  var SET = { targets: 'off', planeStart: 'hold' }, get0 = Settings.get.bind(Settings);
  Settings.get = (k) => (k in SET ? SET[k] : get0(k));
  Flight.running = true;
  var MapView = { focusVessel() {} }; Controls.relayout = () => {}; Controls.keyHints = () => {};
  var App = { use3D: () => true, showScene() {}, afterEarth(f) { f(); }, scene: 'flight' };
  var designOf = (key) => ({ name: TEMPLATES[key].name, kind: TEMPLATES[key].kind, parts: templateRows(TEMPLATES[key]), air: TEMPLATES[key].air });
  var mk = (design, east) => {
    const ps = partsFromDesign(design.parts), adjAll = buildAdjacency(ps), ctrl = findControlPart(ps), keep = componentOf(ctrl.id, adjAll), parts = ps.filter((p) => keep.has(p.id)), adj = new Map();
    for (const p of parts) { if (p.att != null && !keep.has(p.att)) p.att = null; adj.set(p.id, new Set([...adjAll.get(p.id)].filter((id) => keep.has(id)))); }
    const v = new Vessel(parts, adj, EARTH); v.name = design.name; v.kind = design.kind; v.stages = computeStages(parts, adj, ctrl.id); v.rebuildGroups();
    if (v.sh && v.sh.cv) v.airChoice = Carrier.cleanAir(design.air, v.parts);
    v.placeOnSurface(EARTH, siteAngle(EARTH, east), 0, 0, Math.PI); Ship.launch(v);
    return v; };
  var world = () => { const F = Object.create(Flight);
    Object.assign(F, { time: 0, target: null, log: [], broken: [], vessels: [], active: null, firing: false, mgFiring: false, groundAim: false, warpIdx: 0, mp: null, scale: 12, catapult: null,
      running: true, destroyed: false, camAbs: { x: 0, y: 0, z: 0 }, launchCost: 0, flags: {}, stats: { maxAlt: 0, maxSpeed: 0, maxG: 0 }, design: null, deaths: 0, ends: 0, carrierDown: null, crashedAt: null,
      toast(m) { this.log.push(m); }, award(f) { this.flags[f] = true; }, syncAwake() {}, syncSas() {}, updatePrediction() {}, updateDvEstimate() {}, updateHUD() {}, strip() {}, setSight() {}, unlockPointer() {}, setFpv() {},
      endAfter() { this.ends++; }, cleanup() { this.vessels = this.vessels.filter((v) => !v.dead && v.parts.length); },
      breakParts(v, parts, cause) { this.broken.push(cause + ':' + parts.map((p) => p.type).join(',')); return Flight.breakParts.call(this, v, parts, cause); },
      start(key, east) { const d = designOf(key); this.design = d; const v = mk(d, east == null ? EARTH.sites.bay.east - 2300 : east); this.vessels = [v]; this.active = v; Combat.reset(this); this.running = true; Ship.setSea('calm'); return v; } });
    const od = F.onDestroyed; F.onDestroyed = function () { this.deaths++; return od.call(this); };
    return F; };
  var go = (F, secs, each) => { for (let f = 0, N = Math.round(secs * 60); f < N; f++) { if (each && each(F, f) === false) return f;
    for (let i = 0; i < 2; i++) Flight.physicsTick.call(F, 1 / 120, F.vessels.filter((v) => !v.kin)); // (as the game's frame: a craft on rails, v.kin, is never physics-stepped)
    Combat.frame(F, 1 / 60); F.cleanup(); } };
  var steam = (C, kn) => { const S = C.sh, f = C.axis(S.ax.x, S.ax.y, 0), V = kn / 1.9438; C.vx += f.x * V; C.vy += f.y * V; C.vz += f.z * V; S.tel = kn > 25 ? 4 : kn > 12 ? 3 : kn > 0 ? 2 : 0; };
  var alt = (v) => v.altitude();
// a plane d m astern of her wires' middle (the lane's third wire), on a glide of g°, closing at c m/s, gear down
  var approach = (F, C, key, d, g, c, thr, hook) => {
    const v = Carrier.build(templateRows(TEMPLATES[key]), TEMPLATES[key].name, 'plane'); v.sas = 'hold';
    if (hook === false) { const h = v.parts.find((p) => p.def.hook); if (h) { v.parts = v.parts.filter((p) => p !== h); v.adj.delete(h.id); for (const s of v.adj.values()) s.delete(h.id); v.rebuildGroups(); } }
    const w = C.sh.cv.wires[0], xs = cvWires(w.def), tx = w.x + xs[2], top = w.y - w.def.h / 2, gr = g * Math.PI / 180, z = partZ(w);
    const f = v3(Math.cos(gr), -Math.sin(gr), 0), up = v3(Math.sin(gr), Math.cos(gr), 0), a = 6 * Math.PI / 180;
    const ff = v3(f.x * Math.cos(a) + up.x * Math.sin(a), f.y * Math.cos(a) + up.y * Math.sin(a), 0), uu = v3(-f.x * Math.sin(a) + up.x * Math.cos(a), -f.y * Math.sin(a) + up.y * Math.cos(a), 0);
    const P = Ship.worldOf(C, tx - d, top + Carrier.standH(v) + d * Math.tan(gr), z, v3());
    v.x = P.x; v.y = P.y; v.z = P.z; v.q = qnorm(qmul(C.q, (() => { const Pf = v.pilot, r = v3(0, 0, 1), img = (i) => v3(Pf.F[i] * ff.x + Pf.U[i] * uu.x + Pf.R[i] * r.x, Pf.F[i] * ff.y + Pf.U[i] * uu.y + Pf.R[i] * r.y, Pf.F[i] * ff.z + Pf.U[i] * uu.z + Pf.R[i] * r.z); return qbasis(img('x'), img('y'), img('z')); })()));
    const pv = C.pointVel(v3(v.x - C.x, v.y - C.y, v.z - C.z)), fw = qrot(C.q, f.x, f.y, 0);
    v.vx = pv.x + fw.x * c; v.vy = pv.y + fw.y * c; v.vz = pv.z + fw.z * c; v.av = v3(); v.landed = false; v.throttle = thr; v.flaps = v.hasFlaps ? 1 : 0; v._airT = 3; v.carrier = C;
    F.vessels.push(v); return v; };`);
const shot = (key, kn, tag) => RB(`(() => { const F = world(), C = F.start('${key}'); go(F, 5); steam(C, ${kn}); go(F, 3);
  const n0 = Carrier.left(C), ok = Carrier.key(F), v = F.active, K = F.catapult, deck = alt(C);
  go(F, 1); v.throttle = 1; Flight.launchCatapult.call(F); let off = null, rel = null, minA = 1e9, jump = 0, last = null;
  go(F, 8, () => { const pv = C.pointVel(v3(v.x - C.x, v.y - C.y, v.z - C.z)), r = Math.hypot(v.vx - pv.x, v.vy - pv.y, v.vz - pv.z);
    if (off != null && F.time - off < 0.2 && last != null) jump = Math.max(jump, Math.abs(r - last)); last = r;
    if (K.state === 'done' && off == null) { off = F.time; rel = r; } if (off != null) minA = Math.min(minA, alt(v) - deck); });
  return { ok, jump: K.jump, held: K.state, rel, stroke: off != null ? off - K.t1 : null, dv: jump, minA, climb: alt(v) - deck, broken: F.broken, kind: v.kind, n0, n1: Carrier.left(C), kn: C.speed() * 1.9438, log: F.log.slice(-3) }; })()`);
for (const kn of [0, 15, 30]) {
  const r = shot('nimits', kn);
  t(`a catapult launch at ${kn} kn: U puts an FS-35C on her bow catapult (one fewer ready), L throws it off at ${r.rel.toFixed(1)} m/s over her deck (72 ±1.5) in ${r.stroke.toFixed(2)} s with no jolt off the end (${r.dv.toFixed(2)} m/s), never under 10 m over her deck (${r.minA.toFixed(1)}) and ${r.climb.toFixed(0)} m up 8 s later (over 50), nothing broken`,
    r.ok && !r.jump && r.kind === 'plane' && r.n1 === r.n0 - 1 && Math.abs(r.rel - 72) <= 1.5 && r.stroke > 1.5 && r.stroke < 3 && r.dv < 1 && r.minA > -10 && r.climb > 50 && !r.broken.length, r);
}
{
  const r = shot('kusnetsoff', 15);
  t(`a ski-jump launch at 15 kn: a Sugoi-33 runs up the Kusnetsoff's ramp on its own engines and leaves at ${r.rel.toFixed(1)} m/s over her deck (over 70), never under 10 m over the sea's level below her deck (${r.minA.toFixed(1)}), ${r.climb.toFixed(0)} m up 8 s later (over 100), nothing broken`,
    r.ok && r.jump && r.rel > 70 && r.minA > -15 && r.climb > 100 && !r.broken.length, r);
}
// a plane too weak for the ramp is warned (its thrust under JUMP.warn of its weight)
const tw = RB(`(() => { const F = world(), C = F.start('kusnetsoff'); go(F, 1); C.airChoice = [{ name: 'Weak', kind: 'plane', parts: templateRows(TEMPLATES.fs35c) }];
  const v = (() => { Carrier.key(F); return F.active; })(); return { log: F.log.slice(-2), tw: v.parts.reduce((s, p) => s + (p.def.thrust ? p.def.thrust * 1000 : 0), 0) / (v.mass * 9.80665) }; })()`);
const twWarn = RB(`(() => { const F = world(), C = F.start('kusnetsoff'); go(F, 1); const save = CARRIER.JUMP.warn; CARRIER.JUMP.warn = 99; Carrier.key(F); CARRIER.JUMP.warn = save; return F.log.slice(-2); })()`);
t('the ski jump warns a plane with too little thrust for its weight (a stock Sugoi-33 isn\'t warned)', !tw.log.some((m) => /may not climb/.test(m)) && twWarn.some((m) => /may not climb off the ramp/.test(m)), [tw, twWarn]);

// the wires: approaches on the glide d m astern of her third wire, hooked at full power (as a real trap) and unhooked
const trap = (sea, kn, c, g, thr, hook, key = 'fs35c') => RB(`(() => { const F = world(), C = F.start('nimits'); Ship.setSea('${sea}'); go(F, 5); steam(C, ${kn}); go(F, 3);
  const v = approach(F, C, '${key}', 60, ${g}, ${c}, ${thr}, ${hook}); F.active = v; let T = null, stopAt = null, lashAt = null;
  go(F, 14, (F) => { if (v.trap && !T) T = v.trap; if (T && T.u === 0 && stopAt == null) { stopAt = F.time; v.throttle = 0; } if (v.lash && lashAt == null) lashAt = F.time; });
  const L = Ship.localOf(C, v, v3());
  return { caught: !!T, n: T && T.n, hook: T && T.hook, u0: T && T.u0, stop: T && T.stop, tStop: T && stopAt ? stopAt - T.at : null, lashAfter: lashAt && stopAt ? lashAt - stopAt : null, broken: F.broken, log: F.log.slice(-2), onDeck: Math.abs(L.y - 17.25) < 0.5 && L.x > -150 && L.x < 150, lashed: !!v.lash, dead: !!v.dead }; })()`);
for (const [sea, kn, c] of [['calm', 0, 60], ['calm', 15, 70], ['calm', 30, 58], ['rough', 30, 58]]) {
  const r = trap(sea, kn, c, 3.5, 1, true);
  t(`a trap (${sea}, ${kn} kn, closing at ${c} m/s on a 3.5° glide, hook down, full power): WIRE ${r.n}, stopped ${r.stop != null ? r.stop.toFixed(1) : '-'} m on (within her gear's 95 m run) in ${r.tStop != null ? r.tStop.toFixed(2) : '-'} s, on her deck in her moving frame, lashed ${r.lashAfter != null ? r.lashAfter.toFixed(2) : '-'} s after the throttle came back, nothing broken`,
    r.caught && r.hook && r.n >= 1 && r.n <= 4 && r.stop > 30 && r.stop <= 95 && r.tStop < 5 && r.lashAfter != null && r.lashAfter < 4 && r.onDeck && r.lashed && !r.broken.length && !r.dead && /WIRE/.test(r.log.join()), r);
}
{
  const a = trap('calm', 15, 70, 3.5, 0.2, false), b = trap('calm', 15, 70, 3.5, 1, false), c = trap('calm', 30, 80, 4.5, 1, true);
  t('no tailhook: caught only with the throttle back (the old wires\' rule: "no hook: throttle back"); at full power it bolters ("BOLTER: full power, go round") and flies on', a.caught && !a.hook && a.stop <= 100 && !a.broken.length && /no hook/.test(a.log.join())
    && !b.caught && b.log.some((m) => /BOLTER/.test(m)) && !b.dead && !b.broken.length, [a, b]);
  t('floating over the wires (closing at 80 m/s at 30 kn: too fast, it never touches before them) is a bolter too, not a crash', !c.caught && c.log.some((m) => /BOLTER/.test(m)) && !c.dead && !c.broken.length, c);
}

// her aircraft: launch, back to her, struck below and turned round, lost, a save and its load
const ops = RB(`(() => { const F = world(), C = F.start('nimits'), out = {}; go(F, 3);
  const n = Carrier.left(C);
  // U: on the catapult, held; U again: back in the hangar with no turnaround
  Carrier.key(F); const a = F.active; out.up = [a !== C, a.carrier === C, Carrier.left(C) === n - 1, !!F.catapult && F.catapult.state === 'hold', !!C.parked];
  Carrier.key(F); out.back = [F.active === C, a.dead === true, Carrier.left(C) === n, !F.vessels.includes(a), !C.parked];
  // launch one, fly it 6 s, U: she is flown again and it circles her; U: the plane again
  Carrier.key(F); const b = F.active; go(F, 1); b.throttle = 1; Flight.launchCatapult.call(F); go(F, 6);
  Carrier.key(F); out.away = [F.active === C, F.vessels.includes(b), !!b._marshal, b.sas === 'heading']; go(F, 20);
  out.marshal = [b.altHold > 1000, Number.isFinite(b.hdgHold), !b.dead]; Carrier.key(F); out.again = [F.active === b, !b._marshal];
  // a second U while one is up takes it, never launches a second
  F.switchTo(C, true, true); const c0 = F.vessels.length; Carrier.key(F); out.one = [F.active === b, F.vessels.length === c0];
  // lost: back on her at once, no end screen, and gone (one fewer aboard than before it flew: nothing given back)
  const ab = Carrier.aboard(C); F.onDestroyed.call(F); b.dead = true; F.cleanup();
  out.lost = [F.active === C, !F.destroyed, F.ends === 0, Carrier.aboard(C) === ab, ab === 2 * 6 - 1, !(C.air && !C.air.dead)];
  // the next: brought back to her deck by the approach's stand-in, stopped, U: struck below and turned round 45 s
  const d = approach(F, C, 'fs35c', 60, 3.5, 70, 1, true); C.air = d; d.bay = C.sh.cv.bays[0]; F.active = d; C.sh.cv.bays[0].acN--;
  go(F, 14, () => { if (d.trap && d.trap.u === 0) d.throttle = 0; });
  const r0 = Carrier.left(C); Carrier.key(F); const bay = C.sh.cv.bays[0];
  out.stow = [F.active === C, d.dead === true, Carrier.left(C) === r0, Array.isArray(bay.acT) && bay.acT.length === 1, Math.round(bay.acT[0] - F.time) === 45];
  go(F, 46); Carrier.frame(F, 0); out.turned = [Carrier.left(C) === r0 + 1, !bay.acT];
  // a save with a plane up: back in its hangar; what it loads, cleaned (gvLoad: acN 0..n, acT finite, at most the rest)
  const r1 = bay.acN ?? bay.def.airGroup.n; Carrier.key(F); const up = bay.acN, save = JSON.parse(JSON.stringify(Flight.serialize.call(F)));
  const row = save.vessels.flatMap((o) => o.parts || []).find((q) => q && q.type === 'hangarDeck' && q.id === bay.id);
  out.save = [!!row && up === r1 - 1 && (row.acN ?? bay.def.airGroup.n) === r1 && save.vessels.length === 1, JSON.stringify([r1, up, row && row.acN, row && row.acT])];
  const L = (o) => { const p = Object.assign(makePart('hangarDeck', 0, 0, {}), o); gvLoad(p); return [p.acN, p.acT]; };
  out.load = [JSON.stringify(L({ acN: 3, acT: [10, 20] })), JSON.stringify(L({ acN: -4 })), JSON.stringify(L({ acN: 99 })), JSON.stringify(L({ acN: 2, acT: [1, 'x', null, 1e999, 5, 6, 7, 8, 9] })), JSON.stringify(L({ acT: [5] }))];
  return out; })()`);
t('U on a carrier: her plane on a catapult (one fewer ready, she parks: her heading held); U again: struck below at once, no turnaround', ops.up.every(Boolean) && ops.back.every(Boolean), ops);
t('...launched and flown, U: back on her while it flies a marshal circle round her (1.5 km up); U: the plane again, its own autopilot back; only ever one up', ops.away.every(Boolean) && ops.marshal.every(Boolean) && ops.again.every(Boolean) && ops.one.every(Boolean), ops);
t('...lost: back on her at once, no end screen, and gone (one fewer aboard: nothing given back)', ops.lost.every(Boolean), ops.lost);
t('...trapped and stopped, U: struck below and turned round (ready again 45 s later)', ops.stow.every(Boolean) && ops.turned.every(Boolean), [ops.stow, ops.turned]);
t('...a save with a plane up puts it back in its hangar; a save\'s counts are cleaned on loading (acN 0..6, acT finite and at most the hangar\'s rest)', ops.save[0] === true
  && JSON.stringify(ops.load) === JSON.stringify(['[3,[10,20]]', '[0,null]', '[6,null]', '[2,[1,5,6,7]]', '[null,null]']), [ops.save, ops.load]);

// ================================================================ 4. her air wing (C3: the AI's aircraft)
// Her orders (8 CAP, 9 a strike, 0 recall) on a carrier steaming at 20 kn: CAP launches two FS-35Cs off her real
// catapults (each catapult's reset applies, and one in use is busy for your own plane) to orbit her and take on a
// bandit; a strike goes for a hostile ship (the Nimits' Strikers, the Kusnetsoff's Sugoi-33s: bombs); recall brings them
// down the glide on rails onto her wires and below; one shot down is one fewer aboard; they are never her side's target;
// a room refuses; a save puts them back in their hangars.
RB(`var cvWorld = (key, kn) => { const F = world(), C = F.start(key || 'nimits'); go(F, 3); steam(C, kn == null ? 20 : kn); go(F, 3); return [F, C]; };
  var upOf3 = (C) => (C.cvAI ? C.cvAI.wing.filter((a) => !a.dead && !a.ai.gone) : []);`);
const cyc = RB(`(() => { const [F, C] = cvWorld(); const n0 = Carrier.left(C), ab0 = Carrier.aboard(C), cats = new Set(), resets = [];
  const ok = Carrier.order(F, C, 'cap'); let cv = 0;
  go(F, 45, () => { if (Combat.S.cv) cv++; for (const K of (C.cvAI.runs || [])) cats.add(K.p.id); });
  const up = upOf3(C), now = F.time, ops = up.map((a) => a.ai.op), alt = up.map((a) => Math.round(a.altitude())), left1 = Carrier.left(C), ab1 = Carrier.aboard(C);
  for (const p of C.sh.cv.cats) if (p.catAt != null) resets.push(+(now - p.catAt).toFixed(1));
  // the player's own U at once after a second CAP launch: a catapult not just used (each one's 30 s reset)
  Carrier.order(F, C, 'cap'); Carrier.order(F, C, 'cap'); go(F, 0.5); const used = new Set(C.cvAI.runs.map((K) => K.p.id)); Carrier.key(F); const mine = F.catapult && F.catapult.p;
  return { ok, cv: cv > 0, n: up.length, kinds: up.map((a) => a.name), ops, alt, cats: cats.size, resets, left: [n0, left1], aboard: [ab0, ab1], ally: up.every((a) => a.ai.ally && a.carrier === C && !Combat.isFighter(a)), mineFree: !!mine && !used.has(mine.id) && !(mine.catAt != null && F.time - mine.catAt < CARRIER.CAT.cycle),
    log: F.log.slice(-4), broken: F.broken }; })()`);
t(`CAP (8): two FS-35Cs off two of her catapults (both ${cyc.resets.join(' and ')} s since their shots), climbing out on station (${cyc.alt.join(', ')} m up 45 s later), friends (never Combat.isFighter), two fewer ready; Combat.S.cv open`,
  cyc.ok && cyc.cv && cyc.n === 2 && cyc.kinds.every((k) => k === 'FS-35C') && cyc.ops.every((o) => o === 'cap') && cyc.alt.every((a) => a > 400) && cyc.cats === 2 && cyc.resets.length === 2 && cyc.left[1] === cyc.left[0] - 2 && cyc.aboard[1] === cyc.aboard[0] - 2 && cyc.ally && !cyc.broken.length, cyc);
t('...a catapult just used is busy for your own plane: U then takes a free one (each catapult\'s reset applies to hers and yours alike)', cyc.mineFree, cyc);
const bnd = RB(`(() => { Math.random = mulberry32(9); const [F, C] = cvWorld(); Carrier.order(F, C, 'cap'); go(F, 60);
  SET.targets = 'hostile'; const b = Combat.spawnFighter(F); let eng = null, downAt = null, mis = 0;
  go(F, 150, (F) => { const up = upOf3(C); if (eng == null && up.some((a) => a.ai.op === 'engage' && a.ai.tgt === b)) eng = F.time;
    for (const m of Combat.S.shots) if (m.k === 'missile' && m.owner && m.owner.ai && m.owner.ai.wing && !m._c3) { m._c3 = 1; mis++; }
    if (downAt == null && (b.dead || (b.ai && b.ai.down) || !b.control)) { downAt = F.time; return false; } });
  SET.targets = 'off';
  return { t0: 66, eng, downAt, mis, by: b.lastHitBy ? (b.lastHitBy.ai && b.lastHitBy.ai.wing ? 'wing' : b.lastHitBy === C ? 'carrier' : b.lastHitBy.name) : null, credit: F.log.some((m) => /Bandit shot down/.test(m)), up: upOf3(C).length }; })()`);
t(`...a bandit 12-16 km out: her CAP turns on it (${bnd.eng != null ? (bnd.eng - bnd.t0).toFixed(1) : '-'} s), fires ${bnd.mis} missile(s) and it is down ${bnd.downAt != null ? (bnd.downAt - bnd.t0).toFixed(0) : '-'} s after it appeared (within 90 s; hit last by ${bnd.by}), "Bandit shot down!" ours (Combat.byMe), the CAP unhurt`,
  bnd.eng != null && bnd.mis >= 1 && bnd.downAt != null && bnd.downAt - bnd.t0 < 90 && (bnd.by === 'wing' || bnd.by === 'carrier') && bnd.credit && bnd.up === 2, bnd);
for (const key of ['nimits', 'kusnetsoff']) {
  const s = RB(`(() => { Math.random = mulberry32(11); const [F, C] = cvWorld('${key}'); const T = Ship.aiSpawn(F, 'osca', { e: 6000, z: 0, yaw: 0 }, { role: 'passive', skill: 0 });
    go(F, 2); const ok = Carrier.order(F, C, 'strike'); let first = null, home = null;
    go(F, 480, (F) => { const up = upOf3(C); if (first == null && T.lastHitBy && T.lastHitBy.ai && T.lastHitBy.ai.wing) first = F.time; if (home == null && T.fate && first != null && !up.length) { home = F.time; return false; } });
    return { ok, name: (C.cvAI.wing[0] || {}).name || F.log.join().match(/× ([^ ]+(?: [^ ]+)?) up/)?.[1], first, fate: T.fate || null, home, lost: F.log.filter((m) => / lost$/.test(m)).length, rec: F.log.filter((m) => /recovered aboard/.test(m)).length, log: F.log.slice(-6) }; })()`);
  t(`a strike (9) from the ${key === 'nimits' ? 'Nimits (her Strikers' : 'Kusnetsoff (her Sugoi-33s'}, bombs) on a hostile boat 10 km off: first hit ${s.first != null ? s.first.toFixed(0) : '-'} s, she is ${s.fate === 'action' ? 'out of action' : s.fate || 'afloat'}; both home and struck below (${s.home != null ? s.home.toFixed(0) : '-'} s), none lost`,
    s.ok && s.first != null && (s.fate === 'action' || s.fate === 'sunk') && s.home != null && s.lost === 0 && s.rec === 2, s);
}
const rec = RB(`(() => { Math.random = mulberry32(5); const [F, C] = cvWorld(); const ab0 = Carrier.aboard(C), bays = C.sh.cv.bays; Carrier.order(F, C, 'cap'); go(F, 90);
  const up0 = upOf3(C).length, ok = Carrier.order(F, C, 'recall'), log0 = F.log.slice(-1)[0]; let rails = 0, maxG = 0, lastV = new Map(), all = null, onDeck = 0;
  go(F, 420, (F) => { const W = C.cvAI; for (const a of W.wing) { if (a.ai.op === 'final' || a.ai.op === 'deck') { rails++; if (!a.kin) onDeck = -1e9; const R = a.ai.rail; if (R && R.u != null) { const p = lastV.get(a); if (p != null) maxG = Math.max(maxG, (p - R.u) * 60 / 9.81); lastV.set(a, R.u); } } }
    if (all == null && !upOf3(C).length) { all = F.time; return false; } });
  const acT = bays.flatMap((p) => p.acT || []);
  return { ok, log0, up0, rails: rails > 0 && onDeck === 0, maxG: +maxG.toFixed(2), all, aboard: [ab0, Carrier.aboard(C)], turning: acT.map((x) => Math.round(x - F.time)), lost: F.log.filter((m) => / lost$/.test(m)).length, rec: F.log.filter((m) => /recovered aboard/.test(m)).length, broken: F.broken }; })()`);
t(`recall (0): both CAP jets home, one at a time down the glide on rails onto her wires (stopped at ${rec.maxG} g at most, within her gear's ${'3.8'}), struck below (all aboard ${rec.all != null ? rec.all.toFixed(0) : '-'} s), turned round 45 s, nothing lost or broken`,
  rec.ok && /Recall: 2/.test(rec.log0) && rec.up0 === 2 && rec.rails && rec.maxG <= 3.8 && rec.all != null && rec.aboard[1] === rec.aboard[0] && rec.turning.length >= 1 && rec.turning.every((s) => s > 0 && s <= 45) && rec.lost === 0 && rec.rec === 2 && !rec.broken.length, rec);
const los = RB(`(() => { Math.random = mulberry32(6); const [F, C] = cvWorld(); const ab0 = Carrier.aboard(C); Carrier.order(F, C, 'cap'); go(F, 60);
  const a = upOf3(C)[0]; Combat.aiDown(a, F); go(F, 2); const said = F.log.some((m) => /FS-35C lost/.test(m)); go(F, 40); const up = upOf3(C);
  return { ab0, said, gone: !!a.ai.gone, up: up.length, aboard: Carrier.aboard(C) }; })()`);
t(`a CAP jet shot down: "FS-35C lost", one fewer for good (${los.aboard} aboard and ${los.up} up of ${los.ab0}), and a relief launched to keep two up`, los.said && los.gone && los.up === 2 && los.aboard + los.up === los.ab0 - 1, los);
const ally = RB(`(() => { Math.random = mulberry32(7); const [F, C] = cvWorld(); Carrier.order(F, C, 'cap'); go(F, 40); const a = upOf3(C)[0];
  const E = Ship.aiSpawn(F, 'arley', { e: 2000, z: 0, yaw: 0 }, { role: 'passive', skill: 0 });
  const fire = (() => { const before = Combat.S.shots.length, sys = Combat.systems(a).find((s) => s.w.kind === 'missile' && s.w.seek === 'air'), p = sys && Combat.nextStore(sys); if (!p) return 'none'; Combat.launchMissile(a, p, null, F); return Combat.S.shots.length > before ? Combat.S.shots[Combat.S.shots.length - 1].enemy : 'none'; })();
  return { fighter: Combat.isFighter(a), foeHer: Ship.foe(C, a), foeHers: Ship.foe(a, C), enemyFoe: !!E && Ship.foe(E, a), airFoes: Ship.airFoes(C, F, 50000).includes(a), byMe: Combat.byMe(a, F), fire }; })()`);
t('her aircraft are her side\'s: never a bandit (Combat.isFighter), never her foe (her CIWS and SAMs: Ship.foe, Ship.airFoes) nor she theirs; a hostile ship\'s foe; their kills ours (Combat.byMe); their missiles not an enemy\'s', !ally.fighter && !ally.foeHer && !ally.foeHers && ally.enemyFoe && !ally.airFoes && ally.byMe && ally.fire === false, ally);
const room = RB(`(() => { const [F, C] = cvWorld(); F.mp = { room: true }; const r = [Carrier.order(F, C, 'cap'), Carrier.order(F, C, 'strike'), Carrier.order(F, C, 'recall')]; const log = F.log.slice(-1)[0]; F.mp = null;
  return { r, log, cap: !!(C.cvAI && C.cvAI.cap) }; })()`);
t('in a room whose AI aircraft are off (no host setting yet: MP.aiAir off) the orders refuse ("AI aircraft are off in this room"): nothing launched', room.r.every((x) => x === false) && /off in this room/.test(room.log) && !room.cap, room);
const sv = RB(`(() => { Math.random = mulberry32(8); const [F, C] = cvWorld(); Carrier.order(F, C, 'cap'); go(F, 40); const n = Carrier.aboard(C), up = upOf3(C).length;
  const save = JSON.parse(JSON.stringify(Flight.serialize.call(F))); const rows = save.vessels.flatMap((o) => o.parts || []).filter((q) => q && q.type === 'hangarDeck');
  return { n, up, back: rows.reduce((s, q) => s + (q.acN ?? 6), 0), vessels: save.vessels.length }; })()`);
t(`a save with her CAP up puts both back in their hangars (${sv.back} aboard in the save; her alone saved)`, sv.up === 2 && sv.back === sv.n + 2 && sv.vessels === 1, sv);

// ================================================================ 5. her own weapons and the computer's carriers (C4)
// Her weapons are the naval ones every ship has (close-in guns, SAM cells, anti-ship missiles, the naval radars): the
// builder's Radar row now shows a ship's own radars (it read "Radar: none" in amber with a Fit a radar button on every
// ship with SAM cells). A computer's carrier (Ship.aiSpawn of a carrier, role 'fight') runs her air wing on the
// enemy's side: CAP from her first look, a strike at the nearest of our ships she knows of, into the wind at Full while
// she launches or recovers, CARRIER.FOE.stand..far off; her aircraft bandits to us and friends to her. On the Naval
// Range a carrier group comes with wave 4 (the waves before it as they were), the controller calling our place to her;
// sunk, her aircraft divert and are gone.
const rs = R(`['nimits', 'kusnetsoff', 'arley', 'cyclon', 'fs35'].map((k) => { const s = radarSummary(partsFromDesign(templateRows(TEMPLATES[k]))); return [k, s.missiles, s.guiding, s.best && s.best.kind, s.sea ? [s.sea.air, s.sea.surf, s.sea.fc, s.sea.cells].join('/') : null]; })`);
t('the builder\'s Radar row for a ship: her own air and surface search and fire control (the Nimits 18/14 km, one FC, two cell blocks), never a plane\'s "missiles with no radar" (no Fit a radar); a gunboat with no radar none; a jet as before',
  JSON.stringify(rs) === JSON.stringify([['nimits', false, false, null, '18000/14000/1/2'], ['kusnetsoff', false, false, null, '18000/14000/1/2'], ['arley', false, false, null, '18000/14000/1/2'], ['cyclon', false, false, null, null], ['fs35', true, true, 'AESA', null]]), rs);
RB(`var foeWorld = (key, d, kn) => { Math.random = mulberry32(21); Ship.aiSeed(21); const F = world(), P = F.start('arley', 6000); go(F, 2); if (kn) steam(P, kn); // (east of the islands: open sea)
    const E = Ship.aiSpawn(F, key || 'kusnetsoff', { e: 6000 + d, z: 0, yaw: Math.PI }, { role: 'fight', skill: 0.6 }); return [F, P, E]; };
  var wingOf3 = (E) => (E.cvAI ? E.cvAI.wing.filter((a) => !a.dead && !a.ai.gone) : []);
  var windDeg = () => ((SHIP.swellDir + 180) % 360 + 360) % 360;`);
const fw = RB(`(() => { const [F, P, E] = foeWorld('kusnetsoff', 7000); for (const p of P.parts) if (p.def.weapon) p.ammo = 0; P.parts.forEach((p) => { p.hp = 1e9; });
  let asm = 0, ops = [], states = new Set();
  go(F, 70, (F, f) => { for (const m of Combat.S.shots) if (m.owner === E && m.k === 'missile' && m.asm && !m._c4) { m._c4 = 1; asm++; } states.add(E.ai.state);
    if (f % 30 === 0 && E.ai.state === 'flyops' && E.sh.hold != null) ops.push(Math.round(((E.sh.hold * 180 / Math.PI) % 360 + 360) % 360)); });
  const W = wingOf3(E);
  return { air: JSON.stringify(E.airChoice), ciws: E.sh.ciwsOn, asm, states: [...states], ops: [...new Set(ops)], wind: windDeg(), cap: !!(E.cvAI && E.cvAI.cap), wing: W.map((a) => a.name + ':' + a.ai.role),
    side: W.length ? { ally: W.some((a) => a.ai.ally), fighter: W.every((a) => Combat.isFighter(a)), ourFoe: W.every((a) => Ship.foe(P, a)), hers: W.some((a) => Ship.foe(E, a) || Ship.foe(a, E)), byMe: W.some((a) => Combat.byMe(a, F)) } : null, log: F.log.slice(-6) }; })()`);
t(`a computer's Kusnetsoff 7 km off: her template's air wing (${fw.air}), her close-in guns on, her anti-ship missiles at our ship (${fw.asm} in 70 s), her CAP up (${fw.wing.join(', ')})`,
  fw.air === '[{"key":"sugoi33"}]' && fw.ciws && fw.asm >= 1 && fw.cap && fw.wing.length >= 1 && fw.wing.every((w) => /^Sugoi-33:/.test(w)), fw);
t(`...her aircraft the enemy's: bandits to us (Combat.isFighter, our foes), never her foes nor ours by credit (Combat.byMe); she launched into the wind (her helm ${fw.ops.join(', ')}° while flying, the wind from ${fw.wind}°) and stood off (${fw.states.join(', ')})`,
  !!fw.side && !fw.side.ally && fw.side.fighter && fw.side.ourFoe && !fw.side.hers && !fw.side.byMe && fw.ops.length >= 1 && fw.ops.every((h) => Math.abs(((h - fw.wind + 540) % 360) - 180) <= 1) && fw.states.includes('flyops') && fw.states.includes('open'), fw);
const sk = RB(`(() => { const [F, P, E] = foeWorld('kusnetsoff', 18000, 15); let first = null, said = null;
  go(F, 300, (F) => { if (said == null && F.log.some((m) => /Enemy carrier Admiral Kusnetsoff launching a strike/.test(m))) said = F.time; if (first == null && P.lastHitBy && P.lastHitBy.ai && P.lastHitBy.ai.wing) first = F.time; if (first != null && F.time - first > 60) return false; });
  return { said, first, by: P.lastHitBy && P.lastHitBy.name, fate: P.fate || null, holes: +P.parts.reduce((s, p) => s + (p.holes ? p.holes.reduce((q, h) => q + h.a, 0) : 0), 0).toFixed(1), d: Math.round(Math.hypot(E.x - P.x, E.y - P.y, E.z - P.z)), st: E.ai.state }; })()`);
t(`...18 km off, she sends a strike at our Arley ("launching a strike" at ${sk.said != null ? sk.said.toFixed(0) : '-'} s): Sugoi-33 bombs on her at ${sk.first != null ? sk.first.toFixed(0) : '-'} s (${sk.fate || sk.holes + ' m² of holes'}), the carrier keeping ${sk.d} m off`,
  sk.said != null && sk.first != null && sk.by === 'Sugoi-33' && (sk.fate || sk.holes > 0) && sk.d > 12000, sk);
const rm = RB(`(() => { const [F, P, E] = foeWorld('kusnetsoff', 9000); F.mp = { room: true }; go(F, 20); F.mp = null; return { cap: !!(E.cvAI && E.cvAI.cap), up: wingOf3(E).length }; })()`);
t('...in a room a computer\'s carrier orders nothing (none would be there: the AI is off in rooms)', !rm.cap && rm.up === 0, rm);
const nr = RB(`(() => { Math.random = mulberry32(31); Ship.aiSeed(31); SET.targets = 'hostile'; const F = world(); F.navalRange = true; const P = F.start('arley', 6000); P.parts.forEach((p) => { p.hp = 1e9; }); for (const p of P.parts) if (p.def.weapon) p.ammo = 0;
  go(F, 2); const pre = [];
  for (let w = 1; w <= 3; w++) { let g = 0; while (!(Ship.naval && Ship.naval.wave >= w && Ship.naval.left.length) && g++ < 90) go(F, 1); pre.push(!!Ship.naval.cv); for (const v of Ship.naval.left.slice()) { v.lastHitBy = P; Ship.doom(v, F, 'sunk', P); } go(F, 2); }
  let g = 0; while (!Ship.naval.cv && g++ < 90) go(F, 1);
  const C = Ship.naval.cv, wave = Ship.naval.wave; if (!C) { SET.targets = 'off'; return { pre, wave, C: null, log: F.log.slice(-5) }; }
  const esc = Ship.aiShips.filter((v) => v.ai.lead === C).map((v) => v.ai.key), d0 = Math.round(Math.hypot(C.x - P.x, C.y - P.y, C.z - P.z));
  let strike = null; go(F, 60, (F) => { if (strike == null && C.cvAI && C.cvAI.wing.some((a) => a.ai.role === 'strike')) strike = F.time; });
  const cue = !!(C.cvAI && C.cvAI.cue === P), up = wingOf3(C).length, d0r = CARRIER.AI.divert; CARRIER.AI.divert = 5;
  C.lastHitBy = P; Ship.doom(C, F, 'sunk', P); go(F, 12); CARRIER.AI.divert = d0r;
  const left = F.vessels.filter((a) => a.ai && a.ai.wing && !a.dead).length, kos = Ship.naval.kos; SET.targets = 'off'; go(F, 1.5);
  return { pre, wave, C: C.ai.key, esc, d0, strike: strike != null, cue, up, left, kos, said: F.log.some((m) => /enemy carrier group/.test(m)), turned: F.log.some((m) => /nowhere to land: they turn for home/.test(m)), gone: !Ship.naval && !F.vessels.some((a) => a.ai && a.ai.wing && !a.dead) }; })()`);
t(`the Naval Range (Hostile): no carrier with waves 1-3 (${nr.pre.join(', ')}); with wave ${nr.wave} a ${nr.C} and her escort (${(nr.esc || []).join(', ')}) ${nr.d0} m off, told; the controller calls our place to her (${nr.cue}) and her strike is up within 60 s (${nr.up} of hers up)`,
  nr.pre.every((x) => x === false) && nr.wave === 4 && nr.C === 'kusnetsoff' && nr.esc.join() === 'arley' && nr.d0 > 14000 && nr.said && nr.cue && nr.strike, nr);
t(`...sunk: counted (${nr.kos} sunk in all), her aircraft turn for home and are gone (${nr.left} left); targets off: the range and all of it gone`, nr.kos === 7 && nr.turned && nr.left === 0 && nr.gone, nr);

// the gates: an old ship's flight never opens Combat.S.cv nor calls into carrier.js, and the same flight in a game
// without carrier.js ends exactly where it does
const B2 = G.load({ combat: true, ground: true, flight: true, carrier: false });
G.run(B2, `Math.random = mulberry32(4242);
  var SET = { targets: 'off', planeStart: 'hold' }, get0 = Settings.get.bind(Settings);
  Settings.get = (k) => (k in SET ? SET[k] : get0(k));
  Flight.running = true;
  var MapView = { focusVessel() {} }; Controls.relayout = () => {}; Controls.keyHints = () => {};
  var App = { use3D: () => true, showScene() {}, afterEarth(f) { f(); }, scene: 'flight' };
  var designOf = (key) => ({ name: TEMPLATES[key].name, kind: TEMPLATES[key].kind, parts: templateRows(TEMPLATES[key]), air: TEMPLATES[key].air });
  var mk = (design, east) => {
    const ps = partsFromDesign(design.parts), adjAll = buildAdjacency(ps), ctrl = findControlPart(ps), keep = componentOf(ctrl.id, adjAll), parts = ps.filter((p) => keep.has(p.id)), adj = new Map();
    for (const p of parts) { if (p.att != null && !keep.has(p.att)) p.att = null; adj.set(p.id, new Set([...adjAll.get(p.id)].filter((id) => keep.has(id)))); }
    const v = new Vessel(parts, adj, EARTH); v.name = design.name; v.kind = design.kind; v.stages = computeStages(parts, adj, ctrl.id); v.rebuildGroups();
    if (v.sh && v.sh.cv) v.airChoice = Carrier.cleanAir(design.air, v.parts);
    v.placeOnSurface(EARTH, siteAngle(EARTH, east), 0, 0, Math.PI); Ship.launch(v);
    return v; };
  var world = () => { const F = Object.create(Flight);
    Object.assign(F, { time: 0, target: null, log: [], broken: [], vessels: [], active: null, firing: false, mgFiring: false, groundAim: false, warpIdx: 0, mp: null, scale: 12, catapult: null,
      running: true, destroyed: false, camAbs: { x: 0, y: 0, z: 0 }, launchCost: 0, flags: {}, stats: { maxAlt: 0, maxSpeed: 0, maxG: 0 }, design: null, deaths: 0, ends: 0, carrierDown: null, crashedAt: null,
      toast(m) { this.log.push(m); }, award(f) { this.flags[f] = true; }, syncAwake() {}, syncSas() {}, updatePrediction() {}, updateDvEstimate() {}, updateHUD() {}, strip() {}, setSight() {}, unlockPointer() {}, setFpv() {},
      endAfter() { this.ends++; }, cleanup() { this.vessels = this.vessels.filter((v) => !v.dead && v.parts.length); },
      breakParts(v, parts, cause) { this.broken.push(cause + ':' + parts.map((p) => p.type).join(',')); return Flight.breakParts.call(this, v, parts, cause); },
      start(key, east) { const d = designOf(key); this.design = d; const v = mk(d, east == null ? EARTH.sites.bay.east - 2300 : east); this.vessels = [v]; this.active = v; Combat.reset(this); this.running = true; Ship.setSea('calm'); return v; } });
    const od = F.onDestroyed; F.onDestroyed = function () { this.deaths++; return od.call(this); };
    return F; };
  var go = (F, secs, each) => { for (let f = 0, N = Math.round(secs * 60); f < N; f++) { if (each && each(F, f) === false) return f;
    for (let i = 0; i < 2; i++) Flight.physicsTick.call(F, 1 / 120, F.vessels.filter((v) => !v.kin)); // (as the game's frame: a craft on rails, v.kin, is never physics-stepped)
    Combat.frame(F, 1 / 60); F.cleanup(); } };
  var steam = (C, kn) => { const S = C.sh, f = C.axis(S.ax.x, S.ax.y, 0), V = kn / 1.9438; C.vx += f.x * V; C.vy += f.y * V; C.vz += f.z * V; S.tel = kn > 25 ? 4 : kn > 12 ? 3 : kn > 0 ? 2 : 0; };
  var alt = (v) => v.altitude();
// a plane d m astern of her wires' middle (the lane's third wire), on a glide of g°, closing at c m/s, gear down
  var approach = (F, C, key, d, g, c, thr, hook) => {
    const v = Carrier.build(templateRows(TEMPLATES[key]), TEMPLATES[key].name, 'plane'); v.sas = 'hold';
    if (hook === false) { const h = v.parts.find((p) => p.def.hook); if (h) { v.parts = v.parts.filter((p) => p !== h); v.adj.delete(h.id); for (const s of v.adj.values()) s.delete(h.id); v.rebuildGroups(); } }
    const w = C.sh.cv.wires[0], xs = cvWires(w.def), tx = w.x + xs[2], top = w.y - w.def.h / 2, gr = g * Math.PI / 180, z = partZ(w);
    const f = v3(Math.cos(gr), -Math.sin(gr), 0), up = v3(Math.sin(gr), Math.cos(gr), 0), a = 6 * Math.PI / 180;
    const ff = v3(f.x * Math.cos(a) + up.x * Math.sin(a), f.y * Math.cos(a) + up.y * Math.sin(a), 0), uu = v3(-f.x * Math.sin(a) + up.x * Math.cos(a), -f.y * Math.sin(a) + up.y * Math.cos(a), 0);
    const P = Ship.worldOf(C, tx - d, top + Carrier.standH(v) + d * Math.tan(gr), z, v3());
    v.x = P.x; v.y = P.y; v.z = P.z; v.q = qnorm(qmul(C.q, (() => { const Pf = v.pilot, r = v3(0, 0, 1), img = (i) => v3(Pf.F[i] * ff.x + Pf.U[i] * uu.x + Pf.R[i] * r.x, Pf.F[i] * ff.y + Pf.U[i] * uu.y + Pf.R[i] * r.y, Pf.F[i] * ff.z + Pf.U[i] * uu.z + Pf.R[i] * r.z); return qbasis(img('x'), img('y'), img('z')); })()));
    const pv = C.pointVel(v3(v.x - C.x, v.y - C.y, v.z - C.z)), fw = qrot(C.q, f.x, f.y, 0);
    v.vx = pv.x + fw.x * c; v.vy = pv.y + fw.y * c; v.vz = pv.z + fw.z * c; v.av = v3(); v.landed = false; v.throttle = thr; v.flaps = v.hasFlaps ? 1 : 0; v._airT = 3; v.carrier = C;
    F.vessels.push(v); return v; };`);
// ================================================================ 6. the review's fixes (deck ops and her air wing)
// Her doom mid-stroke or with her plane held: the stroke finishes, the held plane can still launch, and a LAST FLIGHT
// runs (never "Down safe" on her own doomed deck); an enemy's wires never catch our plane nor is her deck a safe landing;
// U is refused mid-stroke and while the wire pays out (never abandoning the plane); a save keeps her own helm mode
const dk1 = RB(`(() => { const out = {};
  { const F = world(), C = F.start('nimits'); go(F, 3); steam(C, 15); go(F, 2); Carrier.key(F); const v = F.active, K = F.catapult; go(F, 1); v.throttle = 1;
    Flight.launchCatapult.call(F); go(F, 0.5); Ship.doom(C, F, 'sunk', null); let rel = null;
    go(F, 3, () => { if (K.state === 'done' && rel == null) { const pv = C.pointVel(v3(v.x - C.x, v.y - C.y, v.z - C.z)); rel = Math.hypot(v.vx - pv.x, v.vy - pv.y, v.vz - pv.z); } }); go(F, 8);
    out.shot = { rel, alt: Math.round(v.altitude()), down: F.carrierDown === C, active: F.active === v, ends: F.ends, dead: !!v.dead, safe: F.log.some((m) => /Down safe/.test(m)) }; }
  { const F = world(), C = F.start('nimits'); go(F, 3); Carrier.key(F); const v = F.active, K = F.catapult; go(F, 1); Ship.doom(C, F, 'sunk', null); go(F, 3);
    out.held = { K: K.state, down: F.carrierDown === C, safe: F.log.some((m) => /Down safe/.test(m)), carrier: v.carrier === C };
    v.throttle = 1; Flight.launchCatapult.call(F); go(F, 10); out.held.alt = Math.round(v.altitude()); out.held.ends = F.ends; out.held.active = F.active === v; }
  return out; })()`);
t(`[review] her doomed 0.5 s into a catapult stroke at 15 kn: the stroke finishes (off at ${dk1.shot.rel != null ? dk1.shot.rel.toFixed(0) : '-'} m/s over her deck), the plane climbs (${dk1.shot.alt} m) on its LAST FLIGHT, no end screen`,
  dk1.shot.rel > 70 && dk1.shot.alt > 100 && dk1.shot.down && dk1.shot.active && dk1.shot.ends === 0 && !dk1.shot.dead && !dk1.shot.safe, dk1.shot);
t(`...doomed with her plane held on the catapult (she stopped): still held, never "Down safe" on her own sinking deck; LAUNCH throws it off and it climbs (${dk1.held.alt} m)`,
  dk1.held.K === 'hold' && dk1.held.down && !dk1.held.safe && dk1.held.carrier && dk1.held.alt > 100 && dk1.held.ends === 0 && dk1.held.active, dk1.held);
const dk2 = RB(`(() => { const F = world(), C = F.start('nimits', 6000); go(F, 2);
  const E = Ship.aiSpawn(F, 'kusnetsoff', { e: 9000, z: 0, yaw: Math.PI }, { role: 'passive', skill: 0 }), A = Ship.aiSpawn(F, 'kusnetsoff', { e: 3000, z: 0, yaw: Math.PI }, { role: 'passive', skill: 0, ally: true }); go(F, 3);
  const v = approach(F, E, 'fs35c', 60, 3.5, 60, 0.3, true); v.carrier = C; C.air = v; v.bay = C.sh.cv.bays[0]; F.active = v; let trap = false;
  go(F, 6, () => { if (v.trap) trap = true; }); const wire = F.log.some((m) => /WIRE/.test(m));
  // a LAST FLIGHT: lashed on the enemy's deck, not safe; on an allied carrier's, safe
  if (v.trap) v.trap = null; Ship.unlash(v); v.dead = false; if (!F.vessels.includes(v)) F.vessels.push(v); F.active = v; Ship.doom(C, F, 'sunk', null); Carrier.frame(F, 0);
  const lashOn = (S) => { Ship.unlash(v); const D = Ship.D.find((k) => k.v === S && k.p.def.deck && k.p.def.deck.fly); Ship.lash(v, D); Carrier.frame(F, 0); return F.log.some((m) => /Down safe/.test(m)); };
  const onFoe = lashOn(E), onAlly = lashOn(A);
  return { trap, wire, down: !!F.carrierDown || onAlly, onFoe, onAlly }; })()`);
t('[review] our plane on an enemy carrier\'s deck: her wires never catch it (no WIRE), and in a LAST FLIGHT lashed there it is not "Down safe"; on an allied carrier\'s deck it is',
  !dk2.trap && !dk2.wire && dk2.down && !dk2.onFoe && dk2.onAlly, dk2);
const dk4 = RB(`(() => { const out = {};
  { const F = world(), C = F.start('nimits'); go(F, 5); Carrier.key(F); const v = F.active, K = F.catapult; go(F, 1); v.throttle = 1; Flight.launchCatapult.call(F); go(F, 0.3);
    const st = K.state, r = Carrier.key(F); const deck = C.altitude(); let minA = 1e9; go(F, 10, () => { minA = Math.min(minA, v.altitude()); });
    out.stroke = { st, r, active: F.active === v, marshal: !!v._marshal, said: F.log.some((m) => /Launching/.test(m)), clear: Math.round(minA - deck), alt: Math.round(v.altitude()), dead: !!v.dead }; }
  { const F = world(), C = F.start('nimits'); go(F, 5); steam(C, 15); go(F, 3);
    const v = approach(F, C, 'fs35c', 60, 3.5, 62, 1, true); C.air = v; v.bay = C.sh.cv.bays[0]; C.sh.cv.bays[0].acN--; F.active = v; let tc = null;
    go(F, 10, (F) => { if (v.trap && tc == null) tc = F.time; if (tc != null && F.time - tc >= 0.3) return false; });
    const u = v.trap && v.trap.u, r = Carrier.key(F), act = F.active === v, mar = !!v._marshal; v.throttle = 0;
    go(F, 6); const r2 = Carrier.key(F);
    out.trap = { u, r, act, mar, said: F.log.some((m) => /On the wire/.test(m)), r2, stowed: !!v.dead && F.active === C, turning: (C.sh.cv.bays[0].acT || []).length }; }
  return out; })()`);
t(`[review] U pressed mid-stroke (${dk4.stroke.st}) is refused ("Launching"): the plane is still yours, flown off the catapult (${dk4.stroke.clear} m clear of her deck at the lowest), never left on the track`,
  dk4.stroke.st === 'shot' && dk4.stroke.r === false && dk4.stroke.active && !dk4.stroke.marshal && dk4.stroke.said && dk4.stroke.clear > 0 && dk4.stroke.alt > 50 && !dk4.stroke.dead, dk4.stroke);
t(`...U while her wire still pays out (${dk4.trap.u != null ? dk4.trap.u.toFixed(0) : '-'} m/s) is refused ("On the wire"), never put on marshal; stopped, U strikes it below and turns it round`,
  dk4.trap.u > 5 && dk4.trap.r === false && dk4.trap.act && !dk4.trap.mar && dk4.trap.said && dk4.trap.r2 === true && dk4.trap.stowed && dk4.trap.turning === 1, dk4.trap);
// [rest] review kept-2: a room's LAST FLIGHT also ends on the wall clock (CARRIER.KEPT s), as its host times a kept plane;
// alone, only the sim's 60 s count (a slow phone, or the app put away, keeps it going)
const dk5 = RB(`(() => { const out = {}, now0 = performance.now;
  for (const room of [true, false]) {
    const F = world(), C = F.start('nimits'); go(F, 3); Carrier.key(F); const v = F.active, K = F.catapult; go(F, 1); v.throttle = 1; Flight.launchCatapult.call(F); go(F, 8);
    let W = 0; performance.now = () => W;
    try {
      if (room) F.mp = { solo: false }; F.onDestroyed = () => { F.ended = true; }; // (the end's own path a room's: MP, which this harness hasn't)
      Ship.doom(C, F, 'sunk', null); go(F, 1);
      const on = F.carrierDown === C && F.active === v;
      W += (CARRIER.KEPT - 1) * 1000; go(F, 0.5); const still = F.carrierDown === C && F.active === v;
      W += 2000; go(F, 0.5);
      out[room ? 'room' : 'solo'] = { on, still, t: +(F.time).toFixed(1), over: !!F.ended && F.active === C };
    } finally { performance.now = now0; F.mp = null; }
  }
  return out; })()`);
t(`[review] in a room her LAST FLIGHT ends once CARRIER.KEPT (${RB('CARRIER.KEPT')} s) of the wall clock have gone, however few of the sim's 60 s ran (the host's window for a kept plane: never a landing it would refuse); alone it goes on`,
  dk5.room.on && dk5.room.still && dk5.room.over && dk5.solo.on && dk5.solo.still && !dk5.solo.over && RB('CARRIER.KEPT') > RB('CARRIER.LAST') * 3, dk5);
const dk7 = RB(`(() => { const F = world(), C = F.start('nimits'); go(F, 3); C.sas = 'manual'; Carrier.key(F); const v = F.active; go(F, 1); v.throttle = 1; Flight.launchCatapult.call(F); go(F, 6);
  const save = JSON.parse(JSON.stringify(Flight.serialize.call(F))); return [save.vessels[0].sas, C.sas]; })()`);
t('[review] a save while her plane flies keeps her own helm mode (hand steering), not the HOLD her flying forced', dk7[0] === 'manual' && dk7[1] === 'hold', dk7);
// her air wing: a CAP that can't launch never holds up a strike; her wire broken under one jet costs only that jet; one
// aircraft built a launch, not a frame; a stranger struck below into another Hangar Deck only with room for it
const aw = RB(`(() => { const out = {};
  { Math.random = mulberry32(21); const [F, C] = cvWorld(); const [b0, b1] = C.sh.cv.bays; b0.acN = 0; b0.acT = [F.time + 200, F.time + 200];
    const capOk = Carrier.order(F, C, 'cap'), stkOk = Carrier.order(F, C, 'strike'); let n = 0, seen = new Set();
    go(F, 60, () => { for (const a of upOf3(C)) if (!seen.has(a)) { seen.add(a); n++; } });
    out.cap = { capOk, stkOk, n, kinds: [...seen].map((a) => a.name) }; }
  { Math.random = mulberry32(22); const [F, C] = cvWorld(); let builds = 0; const pf = partsFromDesign; partsFromDesign = function (...a) { builds++; return pf.apply(this, a); };
    Carrier.order(F, C, 'cap'); Carrier.order(F, C, 'strike'); go(F, 12); Combat.aiDown(upOf3(C)[0], F); go(F, 0.5); const b0 = builds; // (a CAP jet lost: its relief waits for a catapult)
    go(F, 20); partsFromDesign = pf;
    out.build = { first: b0, later: builds - b0, up: upOf3(C).length }; }
  { Math.random = mulberry32(23); const [F, C] = cvWorld(); Carrier.order(F, C, 'cap'); Carrier.order(F, C, 'strike'); go(F, 60);
    const up = upOf3(C), j = up.find((a) => a.ai.role === 'cap'), ab0 = Carrier.aboard(C) + up.length; Carrier.wingOf(C); // (one CAP jet home: put on her deck's rails)
    j.ai.op = 'rtb'; let hit = false;
    go(F, 300, () => { if (!hit && j.ai.op === 'deck') { hit = true; for (const w of C.sh.cv.wires) w.broken = true; } if (hit) return false; });
    go(F, 2); const rest = upOf3(C).filter((a) => a !== j);
    out.wire = { hit, ops: rest.map((a) => a.ai.op), orphan: rest.some((a) => a.ai.op === 'orphan'), said: F.log.some((m) => /nowhere to land/.test(m)), all: Carrier.aboard(C) + upOf3(C).length, ab0 }; }
  { Math.random = mulberry32(24); const [F, C] = cvWorld(); Carrier.order(F, C, 'cap'); Carrier.order(F, C, 'strike'); go(F, 40);
    const [b0, b1] = C.sh.cv.bays, up = upOf3(C), cap = up.filter((a) => a.bay === b0), stk = up.filter((a) => a.bay === b1); b1.broken = true;
    for (const a of stk) { a.ai.landed = true; Carrier.stow(F, a, true, true); }
    out.over = { cap: cap.length, stk: stk.length, b0: (b0.acN ?? 6) + (b0.acT || []).length + upOf3(C).filter((a) => a.bay === b0).length, n: b0.def.airGroup.n }; }
  return out; })()`);
t(`[review] CAP ordered while her fighters all turn round, then a strike: the strike still launches (${aw.cap.n}: ${aw.cap.kinds.join(', ')}) though the CAP can't`,
  aw.cap.capOk && aw.cap.stkOk && aw.cap.n === 2 && aw.cap.kinds.every((k) => k === 'Striker'), aw.cap);
t(`...a CAP jet lost while every catapult resets: its relief is built once, when one is free (${aw.build.later} builds in the next 20 s; it was one a frame)`, aw.build.later >= 1 && aw.build.later <= 3, aw.build);
t(`...her wires broken under a CAP jet rolling out: that jet alone struck below, the others fly on (${aw.wire.ops.join(', ')}; none diverted ashore), nothing lost (${aw.wire.all} of ${aw.wire.ab0})`,
  aw.wire.hit && !aw.wire.orphan && !aw.wire.said && aw.wire.ops.length >= 2 && aw.wire.all === aw.wire.ab0, aw.wire);
t(`...her strike's Hangar Deck broken: its two Strikers struck below into the other deck only as its own CAP still up leaves room (${aw.over.b0} of its ${aw.over.n} in all)`,
  aw.over.cap === 2 && aw.over.stk === 2 && aw.over.b0 <= aw.over.n, aw.over);

// [rest] her deck's life (Carrier.deckLife, what render3d draws): the wire a plane caught pulled out to its hook and paying
// out along the roll-out, let go once it stops; the catapult crew's signals; the AI's recoveries pull a wire too
const dl = RB(`(() => { const F = world(), C = F.start('nimits'); go(F, 5); steam(C, 15); go(F, 3);
  const v = approach(F, C, 'fs35c', 60, 3.5, 70, 1, true); F.active = v; const out = { H: [], after: null, crew: '', hookOk: true };
  go(F, 14, (F, f) => { const L = Carrier.deckLife(F, C), p = L.pulls[0];
    if (p) { out.n = p.n; out.trapN = v.trap && v.trap.n; const L0 = Ship.localOf(C, p.H, v3()); out.H.push(+(p.H.x - (p.w.x + cvWires(p.w.def)[p.n - 1] * (p.w.flip ? -1 : 1))).toFixed(1)); if (!(Number.isFinite(p.H.y) && Math.abs(p.H.z - partZ(p.w)) < 12)) out.hookOk = false; out.crew = L.crew.map((m) => m.col).join(','); }
    if (v.trap && v.trap.u === 0) v.throttle = 0; if (!v.trap && out.H.length && out.after == null) out.after = L.pulls.length; });
  const L = Carrier.deckLife(F, C); out.parked = L.crew.filter((m) => m.col === 'brown').length; out.lashed = !!v.lash; out.pulls = L.pulls.length;
  return out; })()`);
const dlMax = Math.max(...dl.H), dlRise = dl.H.every((h, i) => !i || h >= dl.H[i - 1] - 0.05);
t(`a trap pulls the wire it caught out to the hook (WIRE ${dl.n}, the trap's own), paying out ${dlMax.toFixed(0)} m along her deck as the plane rolls (never back), let go once the plane stops and is lashed (${dl.pulls} pulled after); her landing crew (LSOs in white, wire crew in green) out meanwhile, a plane captain by the parked plane after`,
  dl.n === dl.trapN && dl.H.length > 20 && dlMax > 40 && dlMax < 110 && dlRise && dl.hookOk && dl.after === 0 && dl.pulls === 0 && dl.lashed && /white/.test(dl.crew) && /green/.test(dl.crew) && dl.parked >= 1, dl);
const dc = RB(`(() => { const F = world(), C = F.start('nimits'); go(F, 3); const out = {}, crew = () => Carrier.deckLife(F, C).crew.map((m) => m.col + ':' + m.pose);
  Carrier.key(F); const a = F.active; go(F, 1); out.hold = crew(); a.throttle = 1; go(F, 0.2); out.full = crew(); Flight.launchCatapult.call(F); go(F, 0.5); out.shot = crew(); go(F, 6); out.gone = crew();
  const A = world(), S = A.start('arley'); go(A, 1); out.arley = JSON.stringify(Carrier.deckLife(A, S));
  return out; })()`);
t(`the catapult's crew: the shooter in yellow tensioning the plane on her catapult, then the launch signal at full power and as it goes; the hook-up men in green crouched at the bar, stood clear once it is shot; one brown plane captain (${dc.hold.length}, ${dc.full.length}, ${dc.shot.length} figures); an old ship has no deck life at all (${dc.arley})`,
  dc.hold[0] === 'yellow:tension' && dc.full[0] === 'yellow:launch' && dc.shot[0] === 'yellow:launch' && dc.hold.filter((c) => c === 'green:crouch').length >= 2 && dc.shot.slice(1, 3).every((c) => c === 'green:stand')
  && dc.hold.filter((c) => c.startsWith('brown')).length === 1 && !dc.gone.includes('yellow:launch') && dc.arley === '{"pulls":[],"crew":[]}', dc);
const dai = RB(`(() => { Math.random = mulberry32(31); const [F, C] = cvWorld(); Carrier.order(F, C, 'cap'); go(F, 60);
  const j = upOf3(C).find((a) => a.ai.role === 'cap'); j.ai.op = 'rtb'; let deck = 0, pulled = 0;
  go(F, 300, () => { if (j.ai.op === 'deck' && j.ai.rail) { deck++; if (Carrier.deckLife(F, C).pulls.length) pulled++; } else if (deck) return false; });
  return { deck, pulled }; })()`);
t(`her own air wing's recoveries pull a wire too (pulled ${dai.pulled} of the ${dai.deck} frames a CAP jet rolled out on her wires, to its stop)`, dai.deck > 30 && dai.pulled === dai.deck, dai);

RB(`var CVC = 0; for (const k of Object.keys(Carrier)) if (typeof Carrier[k] === 'function') { const f = Carrier[k]; Carrier[k] = function (...a) { CVC++; return f.apply(this, a); }; }`);
const gate = (c) => G.run(c, `(() => { Math.random = mulberry32(77); const F = world(), C = F.start('arley'); let cv = 0; if (typeof CVC !== 'undefined') CVC = 0; go(F, 3); steam(C, 20); C.ctl.h = 1; go(F, 20, () => { if (Combat.S.cv) cv++; });
  return JSON.stringify([cv, typeof CVC === 'undefined' ? 0 : CVC, C.x, C.y, C.z, C.vx, C.vy, C.vz, C.q, C.parts.length]); })()`);
const g1 = gate(B), g2 = gate(B2);
t('an old ship (the Arley, 23 s steaming and turning) never opens Combat.S.cv or calls into carrier.js, and ends exactly where she does in a game without carrier.js', JSON.parse(g1)[0] === 0 && JSON.parse(g1)[1] === 0 && g1 === g2, [g1, g2]);
t.done();
