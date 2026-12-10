// The carriers update (docs/ships/CARRIERS.md §4), its first two parts (C1: the catalogue, the hull and the builder):
// 1. the catalogue: the fifteen parts and their fields (the fourteen ship parts gv and ship, family Carriers, in their
//    tabs; the Tailhook a plane's, not gv), the fly decks, the hull class C's rings (one loft for the 2D art, the 3D model,
//    the clash shape, the hit triangles and the buoyancy), what a Hangar Deck takes (Carrier.fits) and cleans (cleanAir),
//    and that an old ship gets no carrier groups;
// 2. hydrostatics and trials in a calm sea: both stock carriers float at their marks with GM over 2 m, steam at their
//    target speeds, turn in under 2 km at speed heeling under 8°, and pitch under 2° in a Rough sea.
// (Deck operations, the AI and multiplayer come with C2-C5.)
//   node test/carrier.test.js
const G = require('./lib/game.js');
const ctx = G.load({ earth: false });
const R = (c) => G.run(ctx, c);
const t = G.checks('carriers: catalogue, hull and builder (C1)');
const D = 180 / Math.PI;

// ================================================================ 1. the catalogue
const NEW = ['hbBowC', 'hbMidC', 'hbSternC', 'flightDeck', 'deckSponson', 'catapult', 'arrestGear', 'skiJump', 'acLift', 'hangarDeck', 'carrierIsland', 'steamPlant', 'screwXL', 'rudderXL', 'tailhook'];
const SHIPC = R(`Object.keys(PARTS).filter((k) => PARTS[k].family === 'Carriers')`);
t('15 new parts (456 in all), the 14 ship ones family Carriers and the Tailhook', JSON.stringify(SHIPC) === JSON.stringify(NEW) && R('Object.keys(PARTS).length') === 456, SHIPC);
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
  L2(`Ship.setSea('rough'); __v.sh.tel = 2; steps(__v, __s, 20)`);
  const p = L2(`(() => { let m = 0; steps(__v, __s, 60, () => { m = Math.max(m, Math.abs(__v.trim)); }); return { pitch: m * ${D}, afloat: !!__v.afloat }; })()`);
  t(`${key}: in a Rough sea at Half she pitches at most ${p.pitch.toFixed(2)}° (under 2°)`, p.afloat && p.pitch < 2, p);
}
t.done();
