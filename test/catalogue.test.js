// The ground update's catalogue (its design, §3 and §10.2): the 71 armour parts and the fields each must carry, the
// shells their guns fire, the four paints, and Highland Ridge's ground (levelled pads, earth berms, the fine detail
// faded), which must leave the ground everywhere else exactly as it was: heights at 2,000 points round the islands,
// the airfields and the arena are checked against the values the code gave before the arena existed.
//   node test/catalogue.test.js
//   node test/catalogue.test.js --print     the ground sample's values for this checkout (ROOT=<checkout> for another)
const G = require('./lib/game.js');
if (process.argv.includes('--print')) { console.log(JSON.stringify({ map: groundSample(G.load()), nomap: groundSample(G.load({ earth: false })) })); process.exit(0); }
const ctx = G.load({ combat: true }), R = (c) => G.run(ctx, c);
const t = G.checks('catalogue: ground parts, shells, paints and the arena ground');
const { PARTS, SHELLS, SHELL_TYPES, SKINS, EARTH, Terrain: T } = ctx;
const D = 180 / Math.PI, fin = (x) => typeof x === 'number' && Number.isFinite(x);
const bad = (list, f) => list.filter((k) => !f(k));
const show = (l) => (l.length ? l.slice(0, 6).join(', ') + (l.length > 6 ? ` (+${l.length - 6})` : '') : undefined);

// ---------------------------------------------------------------- the parts
const GV = Object.keys(PARTS).filter((k) => PARTS[k].gv && !PARTS[k].ship); // (the ground update's own: the ships update's are gv too, checked at the end)
const PLANEP = Object.keys(R('PLANE_PARTS')); // (PR #62's 95 stock-plane parts: the Catalyna's hull a copy of the Flying-boat Hull, a ship part)
const SHIPP = Object.keys(PARTS).filter((k) => PARTS[k].ship && PARTS[k].family !== 'Carriers' && !PLANEP.includes(k)); // (the ships update's 59: the carriers' 14 are carrier.test's)
const CATS = R('VEHICLE_KINDS.tank.cats'); // the Armour kind's seven tabs
const FAMILIES = ['WWII', 'Cold War', 'Modern', 'AA', 'Drones']; // (Drones: the big update's drone bays and counter-drone kit)
const PLACES = ['hull', 'roof', 'ring', 'side', 'inside', 'front', 'top', 'flank', 'face', 'skirt'];
const SHAPES = ['thull', 'tturret', 'tcast', 'tring', 'ttrack', 'twheel', 'tgun', 'tlaunch', 'tradar', 'tkit'];
const MODULES = ['track', 'wheel', 'engine', 'breech', 'ring', 'radar', 'sight', 'launcher', 'crew', 'ammo', 'fuel', 'troops'];
const ROLES = ['driver', 'gunner', 'commander', 'loader', 'radio'];
// real vehicles and weapons appear in code comments only: never in what a player reads
const REAL = /\b(tiger|panther|sherman|abrams|leopard|gepard|shilka|tunguska|pantsir|hellcat|puma|bradley|marder|javelin|stinger|grad|osa|kornet|konkurs|malyutka|patriot|stug|bofors|oerlikon|flak|kwk|t-?34|t-?72|t-?80|m1a1|m4|m18|bmp|brdm|bm-?21|zsu|9k\d+|strela|igla|tow|hellfire|maverick|katyusha|chieftain|centurion|challenger)\b/i;

t('119 ground parts (71, and the big update\'s 3 drone bays and 7 counter-drone parts, and the 38 real ones of the stock vehicles; PARTS 257 -> 328, 337 with its nine radar parts, 382 with its 35 drone parts and those 10, 389 with the ships update\'s first seven, 426 with its catalogue\'s 37: WP5, 441 with its 15 naval weapons: WP9; 456 with the carriers\' 15: C1; 494 with the real ones; 589 with the stock planes\' 95)', GV.length === 119 && Object.keys(PARTS).length === 589 && Object.keys(R('REAL_PARTS')).length === 38 && PLANEP.length === 95, `${GV.length} of ${Object.keys(PARTS).length}`);
t('each is in one of the seven ground tabs, and every tab has parts', CATS.length === 7 && CATS.every((c) => R('PART_CATEGORIES').some((q) => q.id === c) && GV.some((k) => PARTS[k].cat === c))
  && !bad(GV, (k) => CATS.includes(PARTS[k].cat)).length, show(bad(GV, (k) => CATS.includes(PARTS[k].cat))));
t('each has a family, a place and a known shape', !bad(GV, (k) => FAMILIES.includes(PARTS[k].family) && PLACES.includes(PARTS[k].place) && SHAPES.includes(PARTS[k].shape)).length,
  show(bad(GV, (k) => FAMILIES.includes(PARTS[k].family) && PLACES.includes(PARTS[k].place) && SHAPES.includes(PARTS[k].shape))));
t('tier 0-4, a price, a mass, hit points, a size and a description', !bad(GV, (k) => { const d = PARTS[k];
  return Number.isInteger(d.tier) && d.tier >= 0 && d.tier <= 4 && d.cost > 0 && d.mass > 0 && d.hp > 0 && d.w > 0 && d.h > 0 && d.depth > 0 && typeof d.desc === 'string' && d.desc.length > 20; }).length);
t('no ground part uses the fields old code reads (twinZ, mount, crew, smoke, armor, radar) or retires', !bad(GV, (k) => !['twinZ', 'mount', 'crew', 'smoke', 'armor', 'radar', 'retired', 'wheel', 'pod'].some((f) => f in PARTS[k])).length,
  show(bad(GV, (k) => !['twinZ', 'mount', 'crew', 'smoke', 'armor', 'radar', 'retired', 'wheel', 'pod'].some((f) => f in PARTS[k]))));
t('no old part gained a ground field (radar sets may be inner and have hit points; the carriers\' Tailhook and the stock planes\' own parts, new plane parts, have a family)', !Object.keys(PARTS).filter((k) => !PARTS[k].gv && k !== 'tailhook' && !PLANEP.includes(k)).some((k) => ['gv', 'family', 'place', 'outline', 'armour', 'mods', 'module', 'hp', 'aim', 'track', 'awheel', 'engine', 'ring', 'seat', 'rack', 'inner']
  .some((f) => f in PARTS[k] && !((f === 'inner' || f === 'hp') && PARTS[k].radarSet))));
t('names and descriptions use no real designation', !bad(GV, (k) => !REAL.test(PARTS[k].name) && !REAL.test(PARTS[k].desc)).length, show(bad(GV, (k) => !REAL.test(PARTS[k].name) && !REAL.test(PARTS[k].desc))));
t('module, control and inner as the catalogue has them', !bad(GV, (k) => { const d = PARTS[k];
  if (d.module != null && !MODULES.includes(d.module)) return false;
  if (d.shape === 'thull' || d.seat) return d.control === 1;
  if (d.place === 'ring') return d.control === 1 && !d.module;
  if (d.place === 'inside') return d.inner && d.flush;
  return !d.control && !d.inner; }).length);

// outlines: convex and counter-clockwise, inside the part's box; one armour factor per edge
const edges = (o) => o.map((p, i) => [p, o[(i + 1) % o.length]]);
const convex = (o) => o.length >= 3 && edges(o).every(([a, b], i) => { const [, c] = edges(o)[(i + 1) % o.length]; return (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) > 1e-9; });
const area = (o) => edges(o).reduce((s, [a, b]) => s + (a[0] * b[1] - b[0] * a[1]) / 2, 0);
const PRISM = GV.filter((k) => PARTS[k].shape === 'thull' || PARTS[k].shape === 'tturret');
t('hulls and box turrets have an outline (12, and the real ones\' 26)', PRISM.length === 38 && PRISM.every((k) => Array.isArray(PARTS[k].outline)), `${PRISM.length}`);
const OUT = GV.filter((k) => PARTS[k].outline);
// (a real hull built of blocks, the Tygr's superstructure over its hull, a truck's cab over its bed, is the one
// outline that may bend in: its hit shape is its convex pieces, realSolid)
t('every outline is convex (but a real hull of blocks), counter-clockwise and within its box', !bad(OUT, (k) => { const o = PARTS[k].outline;
  return (convex(o) || !!(PARTS[k].real && PARTS[k].real.blocks)) && area(o) > 0 && o.every(([x, y]) => fin(x) && fin(y) && Math.abs(x) <= 0.5 + 1e-9 && Math.abs(y) <= 0.5 + 1e-9); }).length, show(bad(OUT, (k) => (convex(PARTS[k].outline) || !!(PARTS[k].real && PARTS[k].real.blocks)) && area(PARTS[k].outline) > 0)));
t('hull outlines touch every side of their box (bottom, nose, top and back)', !bad(GV.filter((k) => PARTS[k].shape === 'thull'), (k) => { const o = PARTS[k].outline, xs = o.map((p) => p[0]), ys = o.map((p) => p[1]);
  return Math.min(...xs) === -0.5 && Math.max(...xs) === 0.5 && Math.min(...ys) === -0.5 && Math.max(...ys) === 0.5; }).length);
t('armour.edge has one factor per outline edge', !bad(OUT, (k) => { const a = PARTS[k].armour; return a && Array.isArray(a.edge) && a.edge.length === PARTS[k].outline.length && a.edge.every((f) => fin(f) && f >= 0 && f <= 1.5); }).length,
  show(bad(OUT, (k) => PARTS[k].armour && PARTS[k].armour.edge && PARTS[k].armour.edge.length === PARTS[k].outline.length)));
const ARM = GV.filter((k) => PARTS[k].armour);
t('armour: nominal mm within its range, steel or composite, composite stronger against shaped charges', !bad(ARM, (k) => { const a = PARTS[k].armour;
  const range = a.min == null ? a.max == null : a.min <= a.mm && a.mm <= a.max && a.min > 0;
  return a.mm > 0 && range && (a.mat === 'steel' || a.mat === 'composite') && (a.mat === 'composite' ? a.heat >= 1.4 && a.heat <= 1.6 : a.heat == null) && (a.z == null || fin(a.z))
    && (a.open == null || a.open.every((i) => PARTS[k].outline && i >= 0 && i < PARTS[k].outline.length)); }).length, show(bad(ARM, (k) => { const a = PARTS[k].armour; return a.mm > 0 && (a.mat === 'steel' || a.mat === 'composite'); })));
t('round parts (lathes) are hit as cylinders: a slope, and armour factors by bearing', !bad(GV.filter((k) => ['tcast', 'tring'].includes(PARTS[k].shape)), (k) => { const d = PARTS[k], r = d.armour && d.armour.round;
  return d.round && fin(d.round.slope) && r && ['f', 's', 'r', 't'].every((q) => fin(r[q])) && !d.outline && d.depth === d.w; }).length);

// the front armour the catalogue promises: the effective thickness against a level shot (mm x factor / cos of the plate's lean)
const eff = (k, i) => { const d = PARTS[k], [a, b] = edges(d.outline)[i], th = Math.atan2(Math.abs(b[0] - a[0]) * d.w, Math.abs(b[1] - a[1]) * d.h); return [d.armour.mm * d.armour.edge[i] / Math.cos(th), th * D]; };
// (3I's balance: the medium hull's glacis 55 mm, its lower plate 61, the casemate's nose 90 mm and the MBT hull's lower
// plate 302: a 75 mm AP shell gets through the first two only inside about 500 m, a 120 mm dart through the third
// only inside about 700 m, where the spec's first numbers let them through at any range)
const FRONT = [['hullLight', 2, 46, 57], ['hullMedium', 2, 121, 63], ['hullMedium', 1, 101, 53], ['hullHeavy', 2, 102, 10], ['hullMBT', 1, 570, 58], ['hullMBT', 2, 335, 62],
  ['hullIFV', 2, 60, 60], ['hullWheeled', 1, 40, 60], ['hullCasemate', 2, 139, 55], ['hullCasemate', 1, 95, 20], ['turretSmall', 1, 33, 25], ['turretBox', 1, 102, 11]];
const offFront = FRONT.filter(([k, i, mm, deg]) => { const [e, a] = eff(k, i); return Math.abs(e - mm) > 1.5 || Math.abs(a - deg) > 0.3; }).map(([k, i]) => `${k}[${i}] ${eff(k, i).map((x) => x.toFixed(1)).join(' mm at ')}°`);
t('the fronts: glacis angles and effective thickness as the parts table has them', !offFront.length, show(offFront) || FRONT.map(([k, i]) => `${k} ${eff(k, i)[0].toFixed(0)}`).join(', '));
t('the cast turret: 90 mm at 25° is 99 mm', Math.abs(PARTS.turretCast.armour.mm / Math.cos(PARTS.turretCast.round.slope / D) - 99) < 1);
t('the MBT hull: the upper glacis is the weak spot', eff('hullMBT', 2)[0] < eff('hullMBT', 1)[0] * 0.7);
t('sides: Light 15, Medium 40, Heavy 80, MBT 70, Troop 20, Wheeled 12, Casemate 48 mm', [['hullLight', 15], ['hullMedium', 40], ['hullHeavy', 80], ['hullMBT', 70], ['hullIFV', 20], ['hullWheeled', 12], ['hullCasemate', 48]]
  .every(([k, mm]) => Math.abs(PARTS[k].armour.mm * PARTS[k].armour.z - mm) < 0.6));

// the Applique Plate: a solid sheet, so it protects whichever way round it is laid (rot 0 on a roof, R for a front,
// rot 3 for a rear: a thin box looks the same both ways), and it weighs one sheet per mm
const turnN = (k, [x, y]) => { for (let i = 0; i < k; i++) [x, y] = [-y, x]; return [x, y]; }; // (partPt's rot)
const outFace = (k, rot, want) => edges(PARTS[k].outline || [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]).findIndex(([a, b]) => { const n = turnN(rot, [b[1] - a[1], -(b[0] - a[0])]); return Math.abs(n[0] - want[0]) < 1e-9 && Math.abs(n[1] - want[1]) < 1e-9; });
const plateOff = [0, 1, 2, 3].flatMap((rot) => [[0, 1], [1, 0], [-1, 0]].map((want) => { const a = PARTS.plateApp.armour; return a.mm * a.edge[outFace('plateApp', rot, want)]; })).filter((mm) => mm !== 30);
t('the Applique Plate is 30 mm on whichever face looks out, in every pose', !plateOff.length, plateOff.join());
t('...and weighs one sheet of steel per mm (w × depth)', Math.abs(R('massPerMm(PARTS.plateApp)') - 7.85e-3 * PARTS.plateApp.w * PARTS.plateApp.depth) < 1e-12, R('massPerMm(PARTS.plateApp)'));
t('every dialled part still weighs something at its thinnest', !bad(ARM.filter((k) => PARTS[k].armour.min != null), (k) => R(`armourMassT(PARTS.${k}, PARTS.${k}.armour.min)`) > 0.05).length);

// built-in modules: spheres inside their part (prism outlines in metres; round parts inside the cylinder)
const inPoly = (o, x, y) => edges(o).every(([a, b]) => (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) >= 0);
// (a real part: inside one of its solid's pieces, in metres)
const inReal = (k, fx, fy, fz) => { const d = PARTS[k], S = R(`realSolid(PARTS.${k}).pieces`), x = fx * d.w, y = fy * d.h, z = fz * d.depth;
  return S.some((F) => F.every(([nx, ny, nz, c]) => nx * x + ny * y + nz * z <= c + 1e-6)); };
const MODS = GV.filter((k) => PARTS[k].mods);
t('built-in crew, ammunition, fuel and troops sit inside their part (14, and the real ones\' 26)', MODS.length === 40 && !bad(MODS, (k) => PARTS[k].mods.every((m) => {
  const d = PARTS[k], [fx, fy, fz] = m.at;
  const kind = ['crew', 'ammo', 'fuel', 'troops'].includes(m.k) && (m.k !== 'crew' || ROLES.includes(m.role)) && (m.k !== 'ammo' || (m.rounds > 0 && m.cook > 0)) && (m.k !== 'troops' || m.troops > 0);
  const inside = d.real ? inReal(k, fx, fy, fz) : d.outline ? inPoly(d.outline, fx, fy) : Math.hypot(fx * d.w, fz * d.depth) <= d.w / 2 && Math.abs(fy) <= 0.5;
  return kind && inside && Math.abs(fz) <= 0.5 && m.r > 0 && m.hp > 0; })).length, `${MODS.length} parts with mods`);
t('every hull has a driver; every turret a gunner', GV.filter((k) => PARTS[k].shape === 'thull').every((k) => PARTS[k].mods.some((m) => m.role === 'driver'))
  && GV.filter((k) => PARTS[k].place === 'ring').every((k) => PARTS[k].mods.some((m) => m.role === 'gunner')));

// running gear, rings, engines, crew parts and kit
const num = (o, ks) => o && ks.every((q) => fin(o[q]) && o[q] >= 0);
t('tracks, armoured wheels and engines carry what the running gear reads', GV.filter((k) => PARTS[k].track).length === 4 && GV.filter((k) => PARTS[k].awheel).length === 2 && GV.filter((k) => PARTS[k].engine).length === 4
  && GV.every((k) => { const d = PARTS[k];
    return (!d.track || (num(d.track, ['r', 'n', 'travel', 'vmax', 'rev', 'turn', 'mu', 'side', 'crr', 'load']) && d.module === 'track' && d.breakSpeed === 18))
      && (!d.awheel || (num(d.awheel, ['r', 'travel', 'vmax', 'mu', 'side', 'load']) && d.module === 'wheel'))
      && (!d.engine || (d.engine.kw > 0 && ['petrol', 'diesel', 'turbine'].includes(d.engine.fuel) && d.module === 'engine')); }));
t('rings: rate, capacity and stabiliser; only the powered ring stabilised', GV.filter((k) => PARTS[k].ring).every((k) => { const r = PARTS[k].ring; return r.rate > 0 && r.cap > 0 && (r.stab === 0 || r.stab === 2) && (r.stab === 2) === (k === 'ringP' || PARTS[k].realBase === 'ringP') && PARTS[k].module === 'ring'; }));
t('seats, racks, the autoloader, the troop bay and the fuel cell', ['driver', 'gunner', 'commander', 'loader'].every((r) => GV.some((k) => PARTS[k].seat === r && PARTS[k].module === 'crew'))
  && GV.filter((k) => PARTS[k].rack).every((k) => num(PARTS[k].rack, ['rounds', 'cook']) && PARTS[k].module === 'ammo') && PARTS.autoloader.autoload === 7
  && PARTS.troopBay.troops === 6 && PARTS.fuelCell.module === 'fuel');
t('radars, sights, ERA, skirts and slats', PARTS.radarSearch.searchRadar.range === 10000 && PARTS.radarTrack.trackRadar.range === 8000 && PARTS.radarTrack.aim && PARTS.thermal.thermal === true && PARTS.lrf.lrf === true
  && PARTS.era.era.ke === 100 && PARTS.era.era.ce === 400 && PARTS.skirts.spaced === true && PARTS.slatCage.slat === 0.5 && PARTS.hullIFV.amph && PARTS.hullWheeled.amph);

// weapons: what aim.js and armour.js read, and every field the old firing code reads for its own kinds
const W = GV.filter((k) => PARTS[k].weapon);
const KIND = { tgun: ['cal', 'reload', 'ammo', 'each'], agun: ['cal', 'rate', 'ammo', 'each'], smoke: ['ammo', 'salvo', 'each'],
  missile: ['ammo', 'accel', 'burn', 'vmax', 'turn', 'range', 'dmg', 'blast', 'life', 'each', 'boost'], rocket: ['ammo', 'rate', 'speed', 'accel', 'burn', 'dmg', 'blast', 'he', 'spread', 'each', 'life'] };
t('every weapon has the numbers its kind is fired with', W.length === 25 && !bad(W, (k) => { const w = PARTS[k].weapon; return KIND[w.kind] && num(w, KIND[w.kind]) && w.ammo > 0; }).length,
  show(bad(W, (k) => { const w = PARTS[k].weapon; return KIND[w.kind] && num(w, KIND[w.kind]); })));
t('guns: shells to fire, a breech, flush, and an aim with a trunnion at 0.18', !bad(W.filter((k) => PARTS[k].shape === 'tgun'), (k) => { const d = PARTS[k];
  return Array.isArray(d.weapon.shells) && d.weapon.shells.length > 0 && d.module === 'breech' && d.flush && d.aim.pivot === 0.18; }).length);
t('launchers: a hot launch (coast 0), an aim, missiles with a seeker and a label', !bad(W.filter((k) => PARTS[k].shape === 'tlaunch'), (k) => { const d = PARTS[k], w = d.weapon;
  return w.coast === 0 && d.aim && d.module === 'launcher' && (w.kind === 'rocket' || (['saclos', 'top', 'clos', 'air'].includes(w.seek) && typeof w.label === 'string' && (w.seek !== 'air' || w.cone > 0))); }).length);
t('aimed parts: elevation limits, rates and a trunnion inside the part', !bad(GV.filter((k) => PARTS[k].aim), (k) => { const a = PARTS[k].aim;
  return Array.isArray(a.el) && a.el[0] < a.el[1] && a.elRate > 0 && a.pivot > 0 && a.pivot < 1 && (!a.trav || (a.trav[0] < a.trav[1] && a.travRate > 0)) && (!a.casemate || num({ a: a.casemate[0], r: a.casemate[1] }, ['a', 'r'])); }).length);
t('ATGMs: wire-guided, tandem and top attack', PARTS.atgmWire.weapon.seek === 'saclos' && PARTS.atgmTube.weapon.tandem && PARTS.atgmTop.weapon.seek === 'top' && PARTS.atgmTop.weapon.tandem
  && PARTS.samCmd.weapon.seek === 'clos' && PARTS.samLong.weapon.radar);
t('stored rounds weigh something and a fresh part is loaded', W.every((k) => { const p = R(`makePart('${k}', 0, 0)`); return p.ammo === PARTS[k].weapon.ammo && p.store > 0 && fin(R(`partStoreKg(PARTS.${k})`)); }));
// a vessel with one of each weapon: the old weapon code (systems, status, the HUD's numbers) takes the new kinds in its stride
{
  const rows = [['hullMedium', 0, 0.65], ...W.map((k, i) => [k, -2.5 + (i % 5) * 1.2, 3 + Math.floor(i / 5) * 4, 3])];
  let ok = false, err = '';
  try {
    ctx.__rows = rows;
    ok = R(`(() => { const parts = partsFromDesign(__rows.map((r) => ({ type: r[0], x: r[1], y: r[2], rot: r[3] || 0, flip: false }))), adj = new Map(parts.map((p) => [p.id, new Set(parts.filter((q) => q !== p).map((q) => q.id))]));
      const v = new Vessel(parts, adj, EARTH); v.kind = 'car'; v.rebuildGroups();
      const sys = Combat.systems(v); let n = 0;
      for (v.wsel = 0; v.wsel < sys.length; v.wsel++) { const s = Combat.status(v); if (s && typeof s.name === 'string' && Number.isFinite(s.ammo)) n++; }
      return sys.length >= 20 && n === sys.length && Number.isFinite(Combat.integrity(v)); })()`);
  } catch (e) { err = e.message; }
  t('the old weapon code lists and counts the new weapons without trouble', ok, err || undefined);
}

// ---------------------------------------------------------------- shells
const LABELS = ['AP', 'APHE', 'APCR', 'APDS', 'APFSDS', 'HEAT', 'HESH', 'HE', 'HE-VT', 'HEI', 'Ball', 'SAP']; // ([WP9] SAP: a naval gun's semi-armour-piercing round, type aphe)
const SK = Object.keys(SHELLS), used = new Set(Object.keys(PARTS).filter((k) => PARTS[k].weapon).flatMap((k) => PARTS[k].weapon.shells || [])); // ([WP9] the naval guns' too)
t('47 shells (37, and the ships update\'s ten naval ones: WP9), every one a gun fires (the close-in gun\'s, ciws20, ship.js)', SK.length === 47 && SK.every((k) => used.has(k) || k === 'ciws20'), `${SK.length}`);
t('...the naval shells: naval and a life of their own, past 3 km on their range tables (aim.js); the close-in gun\'s round with them', SK.slice(37).join() === 'he57n,hevt57n,he76n,hevt76n,he127,sap127,hevt127,he152n,sap152,ciws20'
  && SK.slice(37, 46).every((k) => SHELLS[k].naval && SHELLS[k].life >= 25) && SHELLS.ciws20.ciws && !SHELLS.ciws20.naval && SK.slice(0, 37).every((k) => !SHELLS[k].naval && !SHELLS[k].ciws));
t('every shell a gun names exists', [...used].every((k) => Object.prototype.hasOwnProperty.call(SHELLS, k)), show([...used].filter((k) => !SHELLS[k])));
t('every shell has a known type, a generic label and finite numbers', !bad(SK, (k) => { const s = SHELLS[k];
  return Object.prototype.hasOwnProperty.call(SHELL_TYPES, s.type) && LABELS.includes(s.label) && ['cal', 'v0', 'pen', 'k', 'kg', 'dmg'].every((q) => fin(s[q]) && s[q] >= 0) && s.v0 > 0 && s.k > 0 && s.k < 3e-4
    && (s.pen > 0) === !['he', 'hei', 'hevt'].includes(s.type) && (s.he == null || s.blast > 0); }).length, show(bad(SK, (k) => SHELL_TYPES[SHELLS[k].type] && LABELS.includes(SHELLS[k].label))));
t('a gun\'s shells are its calibre', W.filter((k) => PARTS[k].weapon.shells).every((k) => PARTS[k].weapon.shells.every((s) => SHELLS[s].cal === PARTS[k].weapon.cal)));
t('shell types: ricochet windows, normalisation, path, fragments', Object.values(SHELL_TYPES).every((y) => y.ric[0] < y.ric[1] && y.ric[1] <= 90 && fin(y.norm) && fin(y.L) && y.n >= 0 && y.cone >= 0));
// penetration at range: v = v0·e^(-kρx), pen·(v/v0)^1.43 (ρ 1.2: the arena's air)
const penAt = (k, x) => SHELLS[k].pen * Math.exp(-SHELLS[k].k * 1.2 * x * 1.43);
t('85 mm APHE: 124 mm at 1 km, through a Tygr\'s 102 mm front', Math.abs(penAt('aphe85', 1000) - 124) < 1.5 && penAt('aphe85', 1000) > eff('hullHeavy', 2)[0], penAt('aphe85', 1000).toFixed(1));
t('75 mm AP: 84 mm at 1 km and 95 at 300 m, short of the TK-34\'s 121 mm glacis', Math.abs(penAt('ap75', 1000) - 84) < 1 && Math.abs(penAt('ap75', 300) - 95) < 1 && penAt('ap75', 300) < eff('hullMedium', 2)[0]);
t('120 mm APFSDS at 1.5 km: through the TK-72\'s upper glacis, not its lower plate', Math.abs(penAt('apfsds120', 1500) - 517) < 3 && penAt('apfsds120', 1500) > eff('hullMBT', 2)[0] && penAt('apfsds120', 1500) < eff('hullMBT', 1)[0]);
t('105 mm APDS: 277 mm at 1 km, short of the MA-1\'s turret front', Math.abs(penAt('apds105', 1000) - 277) < 1.5 && penAt('apds105', 1000) < PARTS.turretWedge.armour.mm);

// ---------------------------------------------------------------- paints
const NEW_SKINS = ['steppe', 'ambush', 'woodland', 'whitewash'];
t('four armour paints (26 -> 30; 34 with the ships\' four), in the camouflage formats, with no accent', Object.keys(SKINS).length === 34 && NEW_SKINS.every((k) => { const s = SKINS[k];
  return s && s.accent === null && /^#[0-9a-f]{6}$/.test(s.base) && fin(s.rough) && fin(s.metal) && (k === 'steppe' ? !s.camo : ['blotch', 'splinter'].includes(s.camo.k) && s.camo.c.every((c) => /^#[0-9a-f]{6}$/.test(c))) && !REAL.test(s.name); }));
t('a hull takes them', NEW_SKINS.every((k) => R(`cleanSkin('${k}', PARTS.hullMedium)`) === k));
const SHIP_SKINS = ['navyGrey', 'navyDark', 'navySplinter', 'patrolWhite'];
t('four ship paints (30 -> 34): haze grey, a dark blue-grey, a splinter scheme and patrol white with a band (its two colours), no accent; a hull and a bridge take them', SHIP_SKINS.every((k) => { const s = SKINS[k];
  return s && s.accent === null && /^#[0-9a-f]{6}$/.test(s.base) && fin(s.rough) && fin(s.metal) && !REAL.test(s.name) && (!s.camo || (s.camo.k === 'splinter' && s.camo.c.every((c) => /^#[0-9a-f]{6}$/.test(c))))
    && (!s.band || (s.band.length === 2 && s.band.every((c) => /^#[0-9a-f]{6}$/.test(c)))) && R(`cleanSkin('${k}', PARTS.hbMidM)`) === k && R(`cleanSkin('${k}', PARTS.bridgeL)`) === k; }) && !!SKINS.patrolWhite.band && !!SKINS.navySplinter.camo);

// ---------------------------------------------------------------- the arenas
const A = EARTH.arenas, H = A && A.highland, P = EARTH.groundPads;
const S = (e, z) => T.surfaceAt(EARTH, ctx.siteAngle(EARTH, e), z), WET = (e, z) => T.waterAt(EARTH, ctx.siteAngle(EARTH, e), z);
t('Highland Ridge: its box, three zones (Hilltop, East, Slope), two pads, two air starts, twelve berms', !!H && H.clear && H.box.e0 === 16400 && H.box.e1 === 19100 && H.box.z0 === 13550 && H.box.z1 === 16450
  && H.zones.map((z) => z.id + z.name + z.r).join() === 'AHilltop55,BEast55,CSlope55' && H.zones[2].rDuel === 70 && H.pads[0] === P.highlandN && H.pads[1] === P.highlandS
  && H.air.length === 2 && H.air.every((s) => s.air.alt === 1000 && s.air.speed === 140) && H.berms.length === 12);
t('the berms come in pairs mirrored across z 15,000, and two on it', H.berms.every((b) => b.z === 15000 || H.berms.some((q) => q.e === b.e && q.z === 30000 - b.z && Math.abs(q.yaw + b.yaw) < 1e-12)) && H.berms.filter((b) => b.z === 15000).length === 2);
t('the Runway arena: pads at the runway\'s ends, three zones, no berms, ground as it is', A.runway.pads.map((p) => p.e + ':' + p.z).join() === '760:0,2640:0' && A.runway.zones.map((z) => z.e).sort().join() === '1250,1700,2150'
  && A.runway.zones.every((z) => z.r === 45) && !A.runway.berms.length && !A.runway.clear && ![P.highlandN, P.highlandS].some((p) => Math.abs(p.e - 1700) < 3000 && Math.abs(p.z) < 3000)
  && !(T.fieldAt(1700, 0).w > 0) && [[650, -250], [2750, -250], [650, 250], [2750, 250], [2100, 250]].every(([e, z]) => !(T.fieldAt(e, z).w > 0))); // (the sandbox's tank yard, props.js, levels its own pad well off the runway arena)
t('the detail fade: 1 in the box, fading over 200 m, nothing past it (and nothing round the runway)', T.arenaW(17750, 15000) === 1 && T.arenaW(16400, 13550) === 1 && T.arenaW(16300, 15000) > 0 && T.arenaW(16300, 15000) < 1
  && T.arenaW(16199, 15000) === 0 && T.arenaW(19301, 16651) === 0 && T.arenaW(1700, 0) === 0 && T.arenaW(1700, 200) === 0);
{ // ...and never on an airfield's ground: Wick's south end and blend reach into Highland Ridge's box and its fade
  const on = [], near = [];
  for (const f of Object.values(EARTH.airfields)) {
    const r = f.hl + f.hw + f.blend;
    for (let e = f.e - r; e <= f.e + r; e += 10) for (let z = f.z - r; z <= f.z + r; z += 10) {
      const q = T.fieldAt(e, z);
      if (!(q.w > 0) || q.f.pad) continue;
      if (e > 16200 && e < 19300 && z > 13350 && z < 16650) near.push(1); // (in the box or its 200 m fade)
      if (T.arenaW(e, z) !== 0) on.push(`${f.name} (${e}, ${z}) ${T.arenaW(e, z).toFixed(3)}`);
    }
  }
  t('the detail fade is 0 wherever an airfield levels the ground (its strip and blend), Wick\'s inside the fade included', !on.length && near.length > 1000, show(on) || near.length);
}
// the pads: level to ±5 cm over 160 x 70 m, dry, at their measured heights, and gone without the map
const padOff = [];
for (const [k, p] of Object.entries(P)) for (let u = -p.hl; u <= p.hl; u += 5) for (let v = -p.hw; v <= p.hw; v += 5) {
  const e = p.e + u * p.c - v * p.s, z = p.z + u * p.s + v * p.c, h = S(e, z);
  if (Math.abs(h - p.h) > 0.05 || WET(e, z)) padOff.push(`${k} (${e.toFixed(0)}, ${z.toFixed(0)}) ${h.toFixed(3)}`);
}
t('the pads are level to ±5 cm over their 160 x 70 m and dry (and the tank yard\'s over its 100 x 70 m, and the spawn points update\'s eight: six outposts\' 64 x 80 m and two launch pads\' 50 x 50 m)', Object.keys(P).join() === 'highlandN,highlandS,yard,funningur,vidareidi,tvoroyri,northRoe,bixter,lunna,watten,bettyhill' && !padOff.length, show(padOff));
{ // (the spawn points update) each new pad levelled at its own ground's height, measured without it (to 5 cm), well off the
  // airfields, the arenas, the runway and the old Shetland slope path
  const bare = G.load(), Pb = bare.EARTH.groundPads, far = [];
  for (const k of Object.keys(Pb).filter((k) => Pb[k].spawn)) delete Pb[k];
  const sp = Object.entries(P).filter(([, p]) => p.spawn), meas = sp.map(([k, p]) => [k, bare.Terrain.surfaceAt(bare.EARTH, bare.siteAngle(bare.EARTH, p.e), p.z)]);
  for (const [k, p] of sp) {
    for (const f of Object.values(EARTH.airfields)) { const de = p.e - f.e, dz = p.z - f.z, u = Math.abs(de * f.c + dz * f.s), v = Math.abs(-de * f.s + dz * f.c); if (u < f.hl + f.blend + 150 && v < f.hw + f.blend + 150) far.push(k + ' airfield'); }
    const B = H.box; if (p.e > B.e0 - 400 && p.e < B.e1 + 400 && p.z > B.z0 - 400 && p.z < B.z1 + 400) far.push(k + ' arena');
    if (Math.abs(p.z) < 400 && p.e < 3500) far.push(k + ' track');
    if (Math.hypot(p.e - 17720, p.z + 620) < 250) far.push(k + ' slope');
  }
  t('...the spawn points\' pads each levelled at its own ground\'s height (within 5 cm of the ground there without it), well off the airfields, Highland Ridge, the track and the Shetland slope test path', sp.length === 8 && meas.every(([k, h]) => Math.abs(h - P[k].h) < 0.05) && !far.length, { meas: meas.map(([k, h]) => k + ' ' + h.toFixed(2) + '/' + P[k].h), far });
}
t('each pad is levelled at its own ground\'s height (25.1 and 51.3 m), facing the other', P.highlandN.h === 25.1 && P.highlandS.h === 51.3 && P.highlandN.yaw === -Math.PI / 2 && P.highlandS.yaw === Math.PI / 2
  && T.fieldAt(17750, 13800).f === P.highlandN && T.fieldAt(17750, 16200).f === P.highlandS);
// the berms: 2.4 m high where they stand, nothing elsewhere, physics standing on them, and none without the map
const crest = H.berms.map((b) => T.bermAt(b.e, b.z));
t('each berm crests at 2.4 m', crest.every((h) => Math.abs(h - 2.4) < 0.01), crest.map((h) => h.toFixed(2)).join(' '));
t('a berm is 26 m long and ends 12 m to either side', H.berms.every((b) => T.bermAt(b.e + 13.01 * b.c, b.z + 13.01 * b.s) === 0 && T.bermAt(b.e - 12.01 * b.s, b.z + 12.01 * b.c) === 0 && T.bermAt(b.e + 6 * b.c, b.z + 6 * b.s) > 2.3));
{
  let s = 99, outside = 0, n = 0; const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < 4000; i++) { const e = 14000 + rnd() * 8000, z = 11000 + rnd() * 8000; if (e > 16400 && e < 19100 && z > 13550 && z < 16450) continue; n++; if (T.bermAt(e, z) !== 0) outside++; }
  t('no berm outside the arena box', !outside && n > 1500, `${outside} of ${n}`);
}
const flat = G.load({ combat: false }); // (a twin of the game without the berms, to see the ground under them)
G.run(flat, 'EARTH.arenas.highland.berms = []');
const lift = H.berms.map((b) => S(b.e, b.z) - flat.Terrain.surfaceAt(flat.EARTH, flat.siteAngle(flat.EARTH, b.e), b.z));
t('vehicles and shells meet the berms: the ground stands 2.4 m higher on each crest', lift.every((d) => d > 2.15 && d < 2.45), lift.map((d) => d.toFixed(2)).join(' '));
const nomap = G.load({ earth: false });
t('without the Earth map: no berms, no pads, no fade (the arena needs the map)', H.berms.every((b) => nomap.Terrain.bermAt(b.e, b.z) === 0) && nomap.Terrain.fieldAt(17750, 13800).w === 0 && nomap.Terrain.fieldAt(17750, 16200).w === 0);
// The arena's own ground mesh (render3d's quadtree, built a slice a frame near the arena in ground play), here in Node
// on Low (Phase 4 performance review): built a step at a time with every frame's slice spent at once, so each step is
// as small as a step can be, it is the very mesh built in one go, and no step works out more than one cell's heights
// (its four corners and five more: six cells a step, as it was, came to 30, and its worst steps to 18-30 ms on a phone
// with the CPU slowed 4x).
{
  const fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto');
  const cr = G.load({ flight: true }), h0 = cr.Terrain.h3dAt; // (render3d.js reads Settings; it takes h3dAt as it loads)
  let ev = 0;
  cr.Terrain.h3dAt = function () { ev++; return h0.apply(this, arguments); };
  vm.runInContext(fs.readFileSync(path.join(G.ROOT, 'js', 'render3d.js'), 'utf8') + '\nthis.Render3D = Render3D;', cr, { filename: 'render3d.js' });
  const R3 = cr.Render3D;
  const sum = (g) => { // the vertices, the triangles and the quadtree geoAt walks (packed in typed arrays: g.Q)
    const h = crypto.createHash('md5'), bytes = (a) => h.update(Buffer.from(a.buffer, a.byteOffset, a.byteLength));
    for (const k of ['va', 'vz', 've', 'vd', 'hx', 'H', 'dk', 'rd', 'rv', 'wl', 'wp', 'tri']) bytes(g[k]);
    for (const k of ['ix', 'iy', 's', 'k', 'v', 'c', 'f0', 'fl', 'Fa', 'root']) bytes(g.Q[k]);
    return h.digest('hex');
  };
  const whole = R3.arenaGeo('highland', false), one = sum(whole), evOne = ev;
  let steps = 0, last = (ev = 0), most = 0;
  const cut = R3.arenaGeo('highland', false, () => { steps++; most = Math.max(most, ev - last); last = ev; });
  const info = { n: cut.n, triangles: cut.tri.length / 3, index: cut.tri.constructor.name, evals: ev, steps, mostPerStep: most };
  t('the arena ground built a step at a time, every slice spent: the very mesh built in one go, its index already the 16-bit buffer it is drawn from', sum(cut) === one && ev === evOne && cut.n === whole.n && cut.n < 65536 && info.index === 'Uint16Array', info); // (the game's own realm: its Uint16Array)
  t('...and no step works out more than one cell\'s heights (9; six cells a step came to 30)', most >= 4 && most <= 9 && steps > ev / 9, info);
  // what the session keeps: the quadtree packed in typed arrays (as objects it was 3.6 MB of the heap, marked by every
  // major collection), read where it is drawn: within 0.3 m of the physics' ground at 2,000 points in the box
  const Bx = H.box, typed = Object.values(cut.Q).every((a) => ArrayBuffer.isView(a)), cells = cut.Q.s.length;
  let s = 5, worst = 0, off = 0;
  const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < 2000; i++) {
    const e = Bx.e0 + rnd() * (Bx.e1 - Bx.e0), z = Bx.z0 + rnd() * (Bx.z1 - Bx.z0), h = R3.arenaGeoAt(cut, cr.siteAngle(cr.EARTH, e), z);
    if (h == null) { off++; continue; }
    worst = Math.max(worst, Math.abs(h - cr.Terrain.surfaceAt(cr.EARTH, cr.siteAngle(cr.EARTH, e), z)));
  }
  t('the arena ground keeps its quadtree in typed arrays (no cell objects), and reads within 0.3 m of the physics\' ground in the box', typed && !('roots' in cut) && cells > 20000 && !off && worst < 0.3, { cells, worst: +worst.toFixed(3), off });
}

// ---------------------------------------------------------------- the ground everywhere else, as it was
// ---- ground sample (the reference values below came from this code run on the checkout before the arena, 2e9884a)
function groundSample(c) { // c: a loaded game; -> { map | nomap: ['heightAt:surfaceAt' hashes per 250 points], field: hash, wick (map only) }
  const Tc = c.Terrain, Ec = c.EARTH, ang = (e) => c.siteAngle(Ec, e);
  const hash = (vals) => { const b = new Uint8Array(Float64Array.from(vals).buffer); let h = 0x811c9dc5; for (const x of b) { h ^= x; h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16).padStart(8, '0'); };
  let s = 20261023; const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
  const near = (e, z) => e > 16400 - 210 && e < 19100 + 210 && z > 13550 - 210 && z < 16450 + 210; // (the arena box and its 200 m fade)
  const pts = (areas, keepOut) => { const out = []; for (const [n, e0, e1, z0, z1] of areas) for (let i = 0; i < n;) { const e = e0 + rnd() * (e1 - e0), z = z0 + rnd() * (z1 - z0); if (keepOut && near(e, z)) continue; out.push([e, z]); i++; } return out; };
  const blocks = (list) => { const o = []; for (let i = 0; i < list.length; i += 250) { const q = list.slice(i, i + 250); o.push(hash(q.map(([e, z]) => Tc.heightAt(Ec, ang(e), z))) + ':' + hash(q.map(([e, z]) => Tc.surfaceAt(Ec, ang(e), z)))); } return o; };
  const field = [];
  for (const f of Object.values(Ec.airfields)) { const r = f.hl + f.blend + f.hw + 50; for (let i = 0; i <= 40; i++) for (let j = 0; j <= 40; j++) { const e = f.e - r + (i / 20) * r, z = f.z - r + (j / 20) * r; if (near(e, z)) continue; const q = Tc.fieldAt(e, z); field.push(q.w, q.w > 0 ? q.h : 0); } }
  for (const site of Object.values(Ec.sites)) for (let i = -10; i <= 10; i++) for (let j = -10; j <= 10; j++) { const q = Tc.fieldAt(site.east + i * 60, j * 60); field.push(q.w, q.w > 0 ? q.h : 0); }
  if (!Ec.mapped) return { nomap: blocks(pts([[500, -30000, 40000, -30000, 30000]], false)), field: hash(field) };
  // the whole of the Scotland airfield's strip and blend (Wick: its south end reaches into the arena's box and fade), 20 m apart
  const sc = Ec.airfields.scotland, rs = sc.hl + sc.hw + sc.blend, wick = [];
  for (let e = sc.e - rs; e <= sc.e + rs; e += 20) for (let z = sc.z - rs; z <= sc.z + rs; z += 20) { const q = Tc.fieldAt(e, z); if (q.w > 0 && q.f === sc) wick.push([e, z]); }
  // round the arena (outside its fade), the Faroes and the runway, Shetland, the Scotland airfield, and anywhere
  return { map: blocks(pts([[600, 14000, 22000, 10500, 19500], [400, -3000, 4000, -4000, 4000], [400, 16500, 21000, -3500, 3000], [300, 17500, 20500, 11000, 13340], [300, -40000, 60000, -40000, 40000]], true)), field: hash(field),
    wick: wick.length + ':' + hash(wick.map(([e, z]) => Tc.heightAt(Ec, ang(e), z))) + ':' + hash(wick.map(([e, z]) => Tc.surfaceAt(Ec, ang(e), z))) };
}
// ---- end ground sample
const REF = { // (node test/catalogue.test.js --print, with ROOT at a checkout of 2e9884a; the spawn points update re-recorded
  // the four map blocks round the Faroes and Shetland and the two without the map, where the causeway's flat stood and the
  // headland's ramp now ends the track; the second map block (round the arena: Watten's and Bettyhill's pads) and the
  // map's field hash (the North Roe and Watten pads lie within the airfields' sample squares) for the spawn points' pads.
  // The arena's own block, the anywhere block, Wick's strip and the fields without the map are as they were)
  map: ['8b991bcd:61e2bffe', '234c051e:638b7c9c', '0b38965a:a196aee5', '6414a516:9f6250df', '6d4facb1:0906e3e8', '4e3424e4:93640bf5', '294a33c6:117857d0', '7c7cfbbb:3d81be7c'],
  nomap: ['156015f7:542418f9', 'a6303fb7:e1ef9dfd'],
  field: '6e950b26', nomapField: 'f0362d73', wick: '4424:8e0213a7:8e0213a7',
};
const now = groundSample(G.load()), nowNo = groundSample(nomap);
t('heightAt and surfaceAt are bit for bit as before at 2,000 points outside the arena (8 blocks of 250)', now.map.join() === REF.map.join(), now.map.filter((h, i) => h !== REF.map[i]).length + ' blocks differ');
t('...and at 500 points anywhere without the Earth map, the arena included', nowNo.nomap.join() === REF.nomap.join());
t('fieldAt is as before round every airfield and site (with and without the map; with it, as recorded since the spawn points update levelled its pads)', now.field === REF.field && nowNo.field === REF.nomapField);
t('...and the ground over the whole of the Scotland airfield\'s strip and blend (4,424 points), its end in the arena\'s fade included', now.wick === REF.wick, now.wick);

// ---------------------------------------------------------------- the ships update's parts (its first slice: three patrol-boat hull segments, a
// wheelhouse, a diesel, a propeller and a rudder; spec §6): gv and ship, in the Ship kind's tabs; each hull's sections
// convex and inside its box, the joint sections of a class matching to 1 cm, its sampled volume and fill table sound
const SH_CATS = R('VEHICLE_KINDS.ship.cats'), SH_FAM = ['Boats', 'Escorts', 'Destroyers', 'Naval'], SH_PLACES = ['keel', 'deck', 'super', 'inside', 'stern', 'bow', 'mast', 'edge', 'ring', 'front']; // ([WP9] a gun house on its ring, a gun in its front)
// (WP5's catalogue: 13 more hulls (the S, L and X classes, the RIB, the landing craft, the float and the flying boat's hull),
// 9 more superstructure parts, 9 more propulsion parts and 6 of ship kit; the naval weapons, shArms, are WP9's)
const SH_BY = (c) => SHIPP.filter((k) => PARTS[k].cat === c).join();
t('the ships update\'s parts: its first seven, WP5\'s 37 and WP9\'s 15 naval weapons (59), gv and ship, each in one of the Ship kind\'s five tabs, with a family and a place', SHIPP.length === 59
  && SH_BY('shHull') === 'hbBowM,hbMidM,hbSternM,hbBowS,hbMidS,hbSternS,hbBowL,hbMidL,hbSternL,hbBowX,hbMidX,hbSternX,ribHull,lcHull,pontoon,stepHull'
  && SH_BY('shSuper') === 'bridgeM,consoleS,bridgeL,deckhouseL,stealthHouse,mastLattice,mastPole,funnel,helipad,hangar'
  && SH_BY('shDrive') === 'dieselM,screwM,rudderM,dieselS,turbine,outboard,screwS,screwL,waterjet,rudderL,foilBow,foilAft'
  && SH_BY('shKit') === 'bulkhead,pump,ballast,dcLocker,magazine,torpDecoy' && SH_BY('shArms') === 'nRingM,nHouse127,nGun57,nGun76,nGun127,nGun152,ciws,asm2,asm4,vls8,torpTube,nRadarAir,nRadarFC,nRadarSea,decoy'
  && SHIPP.every((k) => PARTS[k].gv === true && SH_CATS.includes(PARTS[k].cat) && SH_FAM.includes(PARTS[k].family) && SH_PLACES.includes(PARTS[k].place)), SHIPP.join());
t('...tier 0-4, a price, a mass, hit points, a size and a description; no real designation; none of the fields old code reads', !bad(SHIPP, (k) => { const d = PARTS[k];
  return Number.isInteger(d.tier) && d.tier >= 0 && d.tier <= 4 && d.cost > 0 && d.mass > 0 && d.hp > 0 && d.w > 0 && d.h > 0 && d.depth > 0 && typeof d.desc === 'string' && d.desc.length > 20
    && !REAL.test(d.name) && !REAL.test(d.desc) && !/\b(cyclone|perry|burke|visby|pegasus|catalina|higgins)\b/i.test(d.name + d.desc)
    && !['twinZ', 'mount', 'crew', 'smoke', 'armor', 'radar', 'retired', 'wheel', 'pod', 'wing', 'thrust'].some((f) => f in d); }).length);
t('...and no other part floats, nor carries a ship field', Object.keys(PARTS).filter((k) => !PARTS[k].ship).every((k) => !['hull', 'shull', 'screw', 'jet', 'foil', 'steer', 'ciws', 'bulkhead'].some((f) => f in PARTS[k])));
const SHULL = SHIPP.filter((k) => PARTS[k].shull);
t('the hulls: hull: true with a shull (stations stern to bow across the part, a class, a waterline, their ends), and only they', SHULL.join() === SH_BY('shHull') && SHIPP.every((k) => !!PARTS[k].hull === !!PARTS[k].shull)
  && SHULL.every((k) => { const d = PARTS[k], S = d.shull, st = S.st;
    return ['S', 'M', 'L', 'X', 'one'].includes(S.cls) && fin(S.wl) && Math.abs(st[0][0] + d.w / 2) < 1e-9 && Math.abs(st[st.length - 1][0] - d.w / 2) < 1e-9 && st.every((r, i) => r.length === 6 && r.every(fin) && (i === 0 || r[0] > st[i - 1][0]))
      && ['joint', 'closed', 'ramp'].includes(S.ends.aft) && ['joint', 'closed', 'ramp'].includes(S.ends.fore); }));
const ringsBad = R(`(() => { const out = [];
  for (const k of ${JSON.stringify(SHULL)}) { const d = PARTS[k], H = shullOf(d);
    for (const r of H.rings.concat(H.phys)) { const P = r.P, n = r.K;
      let turn = 0; for (let i = 0; i < n; i++) { const a = i, b = (i + 1) % n, c = (i + 2) % n, cr = (P[2 * b] - P[2 * a]) * (P[2 * c + 1] - P[2 * b + 1]) - (P[2 * b + 1] - P[2 * a + 1]) * (P[2 * c] - P[2 * b]); if (cr < -1e-6) turn++; }
      let inside = true; for (let i = 0; i < n; i++) if (Math.abs(P[2 * i]) > d.h / 2 + 1e-4 || Math.abs(P[2 * i + 1]) > d.depth / 2 + 1e-4) inside = false;
      if (turn || !inside || !(r.A > 0) || n !== 15 || Math.abs(r.x) > d.w / 2 + 1e-9) out.push(k + '@' + r.x.toFixed(2)); } }
  return out; })()`);
t('every ring of every hull (15 points: the keel, five bilge points, the waterline and the deck edge each side) is convex, counter-clockwise and inside the part\'s box', !ringsBad.length, show(ringsBad));
const joints = R(`(() => { const out = {}; // (each class's joint sections, keel-relative: [height to the deck, bd, bw, waterline above the keel, nb])
  for (const k of ${JSON.stringify(SHULL)}) { const S = PARTS[k].shull, H = shullOf(PARTS[k]);
    for (const [end, r] of [['aft', H.rings[0]], ['fore', H.rings[H.nr - 1]]]) if (S.ends[end] === 'joint') (out[S.cls] = out[S.cls] || []).push([k + ' ' + end, [r.yd - r.yk, r.bd, r.bw, S.wl - r.yk, r.nb]]); }
  return out; })()`);
const offJoint = Object.values(joints).flatMap((L) => L.filter(([, s]) => s.some((x, i) => Math.abs(x - L[0][1][i]) > 0.01)).map(([k]) => k));
t('the joint sections of each class match to 1 cm (a bow\'s aft end, a midsection\'s two ends, a stern\'s fore end: deck, beam, waterline and bilge alike), in each of the four classes; the one-piece hulls have none', !offJoint.length && ['S', 'M', 'L', 'X'].every((c) => joints[c] && joints[c].length === 4) && !joints.one, show(offJoint) || JSON.stringify(joints));
// each class's joint section and design waterline as the spec's table (§6.1, keel-relative: deck height, half-breadths, waterline, bilge), the M class's waterline 0.15 m lower (WP5: she sits at it)
const CLS = { S: [1.8, 1.5, 1.45, 0.6, 1.1], M: [4, 3.5, 3.45, 1.3, 1.2], L: [6, 5.5, 5.35, 1.8, 1.6], X: [11, 8, 7.8, 5, 2.4] };
t('...and they are the spec\'s sections: S 3 m across, M 7, L 11, X 16; drawing 0.6, 1.3, 1.8 and 5 m at their marks', Object.entries(CLS).every(([c, want]) => joints[c].every(([, got]) => got.every((x, i) => Math.abs(x - want[i]) < 0.01))), JSON.stringify(joints));
// what every WP5 part carries for its job (spec §6.2, §6.3, §6.5): the engines' power, the screws', the foils', the decks', the kit's
t('what each part does, as data: engines (kW, fuel, spool), screws (diameter, efficiency), a waterjet, foils (rudders and ride-controlled hydrofoils), the deck, the funnel, the hangar, a bulkhead, a pump, the stealth, the stores', R(`(() => { const P = PARTS;
  return P.dieselS.engine.kw === 300 && P.turbine.engine.kw === 20000 && P.turbine.engine.spool === 15 && P.outboard.engine.kw === 165 && P.outboard.screw.D === 0.36 && P.outboard.steer === 30
    && P.screwS.screw.D === 0.8 && P.screwL.screw.D === 4.5 && P.screwL.screw.astern === 0.9 && P.waterjet.jet.D === 1.4 && P.waterjet.jet.steer === 30 && P.waterjet.jet.bucket === 0.5
    && P.rudderL.foil.kind === 'rudder' && P.rudderL.foil.area === 14 && P.foilBow.foil.ride && P.foilAft.foil.ride && P.foilAft.foil.intake && P.foilAft.foil.h === 1.6 && P.foilBow.foil.n === 'y'
    && P.helipad.deck.hl === 7.5 && P.helipad.deck.hw === 6.5 && P.funnel.funnel && P.hangar.hangar && P.bulkhead.bulkhead && P.pump.pump === 0.15 && P.stealthHouse.stealth === 0.4
    && P.magazine.store.rounds === 400 && P.magazine.module === 'ammo' && P.torpDecoy.decoy.torp && P.dcLocker.mods.length === 4 && P.dcLocker.mods.every((m) => m.k === 'crew' && m.role === 'dc')
    && ['consoleS', 'bridgeL', 'stealthHouse'].every((k) => P[k].control === 1 && P[k].mods.some((m) => m.role === 'driver')) && P.bridgeL.mods.filter((m) => m.role === 'gunner').length === 3
    && P.lcHull.shull.ends.fore === 'ramp' && P.lcHull.shull.cw === 2.5 && P.ribHull.shull.tubes && P.pontoon.shull.step != null && P.stepHull.shull.step != null
    && ['hbMidM', 'hbMidL', 'hbMidX'].every((k) => P[k].shull.bk) && !P.hbMidS.shull.bk && P.hbMidX.armour.belt && P.ribHull.armour.mat === 'grp'; })()`));
t('...inside parts are inner and flush (in a hull, low down), the waterjet flush in its transom; every one of the 59 (and the carriers\' 14) is drawn by the ships\' art (shull, or a kit style of its own, the carriers\' flight deck CV_KIT\'s; WP9\'s naval weapons the ground update\'s ring, house, gun and radar recipes or a naval kit style)', R(`['dieselS', 'turbine', 'bulkhead', 'pump', 'ballast', 'dcLocker', 'magazine'].every((k) => PARTS[k].inner && PARTS[k].flush && PARTS[k].place === 'inside') && PARTS.waterjet.flush
  && Object.keys(PARTS).filter((k) => PARTS[k].ship).every((k) => PARTS[k].shape === 'shull' || SH_KIT.has(PARTS[k].style) || CV_KIT.has(PARTS[k].style) || NV_KIT.has(PARTS[k].style) || PARTS[k].style === 'engine' || (PARTS[k].cat === 'shArms' && ['tring', 'tturret', 'tgun', 'tradar'].includes(PARTS[k].shape)))`));
// [WP9] the naval weapons as data (spec §6.4): the guns on the ground update's pattern (naval: their ready rounds and the
// magazines), the close-in gun's mount, the launchers' and the tubes' (missiles and cells are magazines: module 'ammo'),
// the radars (lowAir, never the Drone Radar's low), the decoy launcher on a side
t('the naval weapons as data: guns (calibre, reload, ready rounds, shells, naval), the close-in gun, anti-ship missiles, the launch cells, torpedo tubes, the three radars and the decoys', R(`(() => { const P = PARTS, w = (k) => P[k].weapon;
  return [['nGun57', 57, 0.27, 120], ['nGun76', 76, 0.75, 80], ['nGun127', 127, 3, 20], ['nGun152', 152, 6, 12]].every(([k, c, r, a]) => P[k].shape === 'tgun' && P[k].place === 'front' && w(k).kind === 'tgun' && w(k).cal === c && w(k).reload === r && w(k).ammo === a && w(k).naval && P[k].aim)
    && P.nRingM.ring.cap === 60 && P.nRingM.place === 'deck' && P.nHouse127.place === 'ring' && P.nHouse127.control === 1 && P.nHouse127.mods.map((m) => m.role).join() === 'gunner,loader'
    && P.ciws.ciws.range === 1500 && P.ciws.ciws.missiles && P.ciws.ciws.air && P.ciws.ciws.drones && !P.ciws.weapon && !P.ciws.aim && P.ciws.module === 'breech'
    && ['asm2', 'asm4'].every((k) => w(k).asm && w(k).seek === 'sea' && w(k).he === 120 && P[k].module === 'ammo' && !P[k].aim) && w('asm2').ammo === 2 && w('asm4').ammo === 4
    && w('vls8').vls && w('vls8').ammo === 8 && w('vls8').radar && w('vls8').seek === 'air' && w('vls8').prox === 8 && P.vls8.module === 'ammo' && P.vls8.flush
    && w('torpTube').kind === 'torp' && w('torpTube').side && w('torpTube').ammo === 3 && w('torpTube').depth === 6 && P.torpTube.place === 'edge'
    && P.nRadarAir.searchRadar.air && P.nRadarSea.searchRadar.sea && P.nRadarSea.searchRadar.lowAir && !P.nRadarSea.searchRadar.low && P.nRadarFC.trackRadar.missiles && P.nRadarFC.trackRadar.sea && P.nRadarFC.aim
    && w('decoy').kind === 'chaff' && w('decoy').side && P.decoy.place === 'edge' && Object.keys(P).filter((k) => P[k].cat === 'shArms').every((k) => P[k].look === 'navyGrey'); })()`));
t('volumes: a midsection\'s closed volume is its section\'s area × its length (within 0.1 %), the fill table rising from 0 at the keel to it at the deck, the physics rings spanning the part', R(`(() => {
  const H = shullOf(PARTS.hbMidM), A = H.rings[0].A;
  return Math.abs(H.vol - A * PARTS.hbMidM.w) < 1e-3 * H.vol && H.fill.v[0] === 0 && Math.abs(H.fill.v[15] - H.vol) < 1e-4 * H.vol && Array.from(H.fill.v).every((x, i, a) => i === 0 || x >= a[i - 1])
    && ['hbBowM', 'hbMidM', 'hbSternM'].every((k) => { const P = shullOf(PARTS[k]).phys, w = PARTS[k].w; return P.length >= 3 && P.length <= 8 && P[0].x === -w / 2 && P[P.length - 1].x === w / 2 && Math.abs(P.reduce((s, r) => s + r.dx, 0) - w) < 1e-9; }); })()`));

t.done();
