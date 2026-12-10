// The ships update, WP14: the combat matrix's ship rows (spec §20, §8.12), the reach layer. For each of the seven kinds
// (rocket, plane, car, helicopter, drone, Armour, ship) a craft of that kind delivers a round on a ship, and a ship
// delivers one on a craft of each kind: one seeded engagement per pair, through the game's own fire paths (a bomb from
// the craft's own bay or rack, a gun laid by Aim, a naval salvo, the close-in gun, an anti-ship missile). Delivered: the
// target lost hit points, was holed, knocked out, shot down or put out of action. A way exists for every pair; how hard
// each is (the effort bands) is ships-combat's and ships-damage's.
//   node test/matrix.test.js
const G = require('./lib/game.js');
const ctx = G.load({ combat: true, flight: true });
const R = (c) => G.run(ctx, c);
const t = G.checks('matrix: ships against every kind, every kind against ships');

// ---------------------------------------------------------------- the stand-ins (ships-combat.test's)
R(`var fsim = (v, list) => Object.assign(${'(' + G.sim.toString() + ')()'}, { active: v, vessels: list || [v], running: true, warpIdx: 0 });
var build = (rows, kind, name) => { const parts = partsFromDesign(rows), adjAll = buildAdjacency(parts), ctrl = findControlPart(parts), keep = componentOf(ctrl.id, adjAll);
  const ps = parts.filter((p) => keep.has(p.id)), adj = new Map(); for (const p of ps) adj.set(p.id, new Set([...adjAll.get(p.id)].filter((id) => keep.has(id))));
  const v = new Vessel(ps, adj, EARTH); v.kind = kind; v.name = name || kind; v.stages = computeStages(ps, adj, ctrl.id); v.rebuildGroups(); return v; };
var ship = (key, place) => { const v = build(templateRows(TEMPLATES[key]).map((r) => ({ ...r })), TEMPLATES[key].kind, TEMPLATES[key].name);
  v.placeOnSurface(EARTH, siteAngle(EARTH, place.e), 0, place.z || 0, place.yaw || 0); v.launchedAt = Ship.launch(v, place); return v; };
var tick = (F, secs, each, frozen) => { const n = Math.round(secs * 120); for (let i = 0; i < n; i++) { if (each && each(i / 120, i) === false) return i;
  if (!frozen) for (const v of F.vessels.slice()) { if (v.dead || v.wreck) continue; v.physicsStep(1 / 120, F); }
  Combat.step(1 / 120, F);
  F.time += 1 / 120; if (i % 2 === 0) { Combat.S.sea = F.vessels.some((o) => o.hydro); Combat.S.pd = F.vessels.some((o) => o.ciws && o.ciws.length && !o.dead); if (Combat.S.sea) Ship.frame(F, 2 / 120); if (Combat.S.pd) Ship.ciwsStep(F, 2 / 120); } } return n; };
var hpOf = (v) => v.parts.reduce((s, p) => s + (p.hp == null ? Combat.maxHp(p.def) : Math.max(0, p.hp)), 0);
var holeA = (v) => v.parts.reduce((s, p) => s + (p.holes ? p.holes.reduce((q, h) => q + h.a, 0) : 0), 0);
var dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
var unitTo = (a, b) => { const x = b.x - a.x, y = b.y - a.y, z = b.z - a.z, l = Math.hypot(x, y, z) || 1; return { x: x / l, y: y / l, z: z / l }; };
// a craft of a stock template (extra rows hung on its first part), placed e m east of the pad and z across
var craft = (key, kind, e, z, yaw, extra) => { const v = build(templateRows(TEMPLATES[key]).map((r) => ({ ...r })).concat(extra || []), kind, TEMPLATES[key].name); v.placeOnSurface(EARTH, siteAngle(EARTH, e), 0, z, yaw || 0); return v; };
// lifted h m straight up, hanging still (an aircraft over its target, out of its physics: the shot is the craft's own)
var lift = (v, h) => { const r = Math.hypot(v.x, v.y, v.z), k = (r + h) / r; v.x *= k; v.y *= k; v.z *= k; v.vx = v.vy = v.vz = 0; v.landed = false; v.contactTime = 0; return v; };
// over a ship's middle, h m up
var over = (v, tg, h) => { const r = Math.hypot(tg.x, tg.y, tg.z), k = (r + h) / r; v.x = tg.x * k; v.y = tg.y * k; v.z = tg.z * k; v.vx = v.vy = v.vz = 0; v.landed = false; v.contactTime = 0; return v; };
// what a target has lost: hit points, holes, knocked out, shot down, put out of action
var state = (v) => ({ hp: hpOf(v), holes: holeA(v), n: v.parts.length, ko: !!v.ko, down: v.hulk != null || !!v.dead || !!v.down, fate: v.fate || '' });
var lost = (a, b) => ({ dhp: Math.round(a.hp - b.hp), holes: +(b.holes - a.holes).toFixed(2), parts: a.n - b.n, ko: b.ko && !a.ko, down: b.down && !a.down, fate: b.fate });
var hurt = (L) => L.dhp > 0 || L.holes > 0 || L.parts > 0 || L.ko || L.down || !!L.fate;
Ship.seed(1414); Armour.seed(77); Ship.setSea('calm'); Combat.reset({});`);

const rows = [];
const row = (dir, kind, how, L) => rows.push({ dir, kind, how, L, ok: R(`hurt(${JSON.stringify(L)})`) });
const run = (code) => R(`(() => { Combat.reset({}); Ship.resetCombat(); Ship.seed(1414); Armour.seed(77); ${code} })()`);

// ================================================================ every kind against a ship (a Cyclon patrol boat)
// a bomb from the craft's own rack, the craft hanging h m over her middle: a rocket carrying a rack of 250 lb bombs (the
// old Bombs part on a Hopper), the Stratobomber's 1000 lb bomb, a Dragonfly helicopter with the same rack, the Baba Yara
// drone's own bomblets
const drop = (key, kind, part, h, extra) => run(`
  const tg = ship('cyclon', { e: -3000, z: -600, yaw: 0 }), a = craft('${key}', '${kind}', -3000, 0, 0, ${JSON.stringify(extra || [])}), F = fsim(a, [a, tg]);
  tick(F, 1, null, true); over(a, tg, ${h}); const s0 = state(tg), p = a.parts.find((q) => q.type === '${part}');
  Combat.dropBomb(a, p, F); tick(F, 12, null, true);
  return lost(s0, state(tg)); `);
row('to ship', 'rocket', 'a Hopper rocket with a rack of 250 lb bombs, dropped from 150 m', drop('hopper', 'rocket', 'bombs', 150, [{ type: 'bombs', x: 0.9, y: 0, rot: 0, att: 0 }]));
row('to ship', 'plane', "the Stratobomber's 1000 lb bomb from 300 m", drop('bomber', 'plane', 'bombL', 300));
row('to ship', 'helicopter', 'a Dragonfly with a rack of 250 lb bombs, from 120 m', drop('dragonfly', 'heli', 'bombs', 120, [{ type: 'bombs', x: 0.9, y: 0, rot: 0, att: 0 }]));
row('to ship', 'drone', "the Baba Yara's bomblet from 40 m", drop('babaYara', 'drone', 'drBombs', 40));
// a ground vehicle's gun laid by Aim (the gunner's aim on her middle), from the shore's stand-in 500 m off: the Desert
// Technical's 12.7 mm, the TK-34's 85 mm
const lay = (key, kind, part, n, every) => run(`
  const a = craft('${key}', '${kind}', -3000, 0, Math.PI / 2), tg = ship('cyclon', { e: -3000, z: -500, yaw: 0 }), F = fsim(a, [a, tg]); tick(F, 2);
  F.groundAim = true; const sys = Combat.systems(a); a.wsel = sys.findIndex((s) => s.key === '${part}'); const s0 = state(tg); let shots = 0;
  for (let k = 0; k < ${n}; k++) { const P = tg.toWorld(tg.com.x, tg.com.y + 1, tg.com.z); F.aim = { P, o: { x: a.x, y: a.y, z: a.z }, dir: unitTo(a, P), d: dist(a, P), src: 'vessel', v: tg }; tick(F, ${every}); if (Aim.fire(a, sys[a.wsel], 1 / 120, F, null)) shots++; }
  tick(F, 3);
  return { ...lost(s0, state(tg)), shots, d: Math.round(dist(a, tg)) }; `);
row('to ship', 'car', "the Desert Technical's 12.7 mm, laid by the aim 500 m off", lay('technical', 'car', 'mgHeavy', 40, 0.25));
row('to ship', 'Armour', "the TK-34's 85 mm, laid by the aim 500 m off", lay('tk34', 'tank', 'gun85', 3, 8));
row('to ship', 'ship', "the Arley's anti-ship missile from 4 km", run(`
  const a = ship('arley', { e: -3000, z: 0, yaw: Math.PI / 2 }), tg = ship('cyclon', { e: -3000, z: -4000, yaw: 0 }), F = fsim(a, [a, tg]); tick(F, 1, null, true);
  const s0 = state(tg), s = Combat.launchMissile(a, a.parts.find((p) => p.type === 'asm4'), tg, F);
  tick(F, 40, () => Combat.S.shots.includes(s), true); tick(F, 2, null, true);
  return lost(s0, state(tg)); `));

// ================================================================ a ship (the Arley) against every kind
// her 127 mm laid on it (Ship.salvo, as the computer's ships fire), on the shore's stand-in 800 m off: a rocket standing
// on its tail, the Desert Technical, a TK-34
const salvo = (key, kind) => run(`
  const a = ship('arley', { e: -3000, z: 0, yaw: Math.PI / 2 }), tg = craft('${key}', '${kind}', -3000, -800, 0), F = fsim(tg, [a, tg]); // (the target the active craft: the Arley the computer's, laying her own guns)
  a.ai = { sea: true }; tick(F, 3); const s0 = state(tg); let fired = 0;
  for (let k = 0; k < 4 && !hurt(lost(s0, state(tg))); k++) { a.aimP = tg.toWorld(tg.com.x, tg.com.y, tg.com.z); tick(F, 3.4); fired += Ship.salvo(a, a.aimP, F); tick(F, 3); }
  return { ...lost(s0, state(tg)), fired }; `);
// her close-in gun at an aircraft or a drone hanging h m up, off m away (by itself: no one aims it)
const ciws = (key, kind, off, h) => run(`
  const a = ship('arley', { e: -3000, z: 0, yaw: 0 }), tg = lift(craft('${key}', '${kind}', -3000, -${off}, 0), ${h}), F = fsim(a, [a, tg]);
  const s0 = state(tg), gun = a.ciws[0];
  tick(F, 12, () => !hurt(lost(s0, state(tg))), true); tick(F, 1, null, true);
  return { ...lost(s0, state(tg)), rounds: (gun.shots || 0) * 5 }; `);
row('from ship', 'rocket', 'her 127 mm at a Hopper rocket standing 800 m off', salvo('hopper', 'rocket'));
row('from ship', 'plane', 'her close-in gun at an FS-16 900 m off, 150 m up', ciws('fs16', 'plane', 900, 150));
row('from ship', 'car', 'her 127 mm at the Desert Technical 800 m off', salvo('technical', 'car'));
row('from ship', 'helicopter', 'her close-in gun at a Dragonfly 900 m off, 120 m up', ciws('dragonfly', 'heli', 900, 120));
row('from ship', 'drone', 'her close-in gun at a Bumble 600 m off, 30 m up', ciws('bumble', 'drone', 600, 30));
row('from ship', 'Armour', 'her 127 mm at a TK-34 800 m off', salvo('tk34', 'tank'));
row('from ship', 'ship', "her anti-ship missile at a Cyclon 4 km off", rows.find((r) => r.kind === 'ship').L);

const say = (L) => [L.fate ? L.fate : L.down ? 'down' : L.ko ? 'knocked out' : '', L.dhp > 0 ? `${L.dhp} hp` : '', L.holes > 0 ? `${L.holes} m² of holes` : '', L.parts > 0 ? `${L.parts} parts off` : ''].filter(Boolean).join(', ') || 'nothing';
for (const r of rows) t(`${r.dir === 'to ship' ? r.kind + ' -> ship' : 'ship -> ' + r.kind}: ${r.how}: ${say(r.L)}`, r.ok, r.L);
t.done();
