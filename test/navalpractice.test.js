// The ships update, the Naval Practice battle (spec §9.3; WP10b): you and two computer's ships against three in the
// Shetland Sound, the Naval Battle's rules (GroundMode) run alone. The start (three a side at the pads, out of each other's
// sight), the stock by the money's tier and the player's own ship when it fits, the battle played (columns, zones taken,
// fighting, tickets bleeding, nobody on the shores, nobody fired on by their own side), a computer's ship lost and back at
// her start, the player's respawn and Revert, the result by tickets and by time, Play again, leaving (everything put
// away), the gates (a room, the Naval Range and the old target range off, the ground Practice Battle untouched) and the
// cost (six ships' physics and AI with the LOD, timed as the page runs them). Real stock ships on the real map, stepped
// as Flight.update steps them (two 1/120 s physics steps a frame for what is stepped near, Combat.step with each,
// Combat.frame once a frame), with a Flight stand-in whose start() builds, places and floats a design as Flight.start does
// (keeping opts.keep) and whose onDestroyed and revert open with flight.js's lines. Seeded.
// Math.random is seeded too (fresh), so a run is the same battle every time.
//   node test/navalpractice.test.js
const G = require('./lib/game.js');
const ctx = G.load({ combat: true, flight: true });
const R = (c) => G.run(ctx, c);
const J = (c) => JSON.parse(R(c));
const t = G.checks('naval practice: the Naval Practice battle');
ctx.__hr = () => Number(process.hrtime.bigint()) / 1e6;

R(`
Settings.data.targets = 'practice';
var world = () => ({ time: 0, target: null, toasts: [], broken: [], vessels: [], active: null, firing: false, mgFiring: false, groundAim: false, aim: null, zero: 800, warpIdx: 0,
  running: true, destroyed: false, camAbs: null, flags: {}, downs: 0, design: null, starts: 0,
  toast(m) { this.toasts.push(m); },
  // (Flight.onDestroyed's and Flight.revert's first lines, as flight.js has them)
  onDestroyed() { if (this.destroyed) return; this.destroyed = true; this.downs++; if (GroundAI.battle && GroundAI.onDestroyed(this)) return; if (Ship.battle && Ship.battleLost(this)) return; },
  revert() { if (GroundAI.battle && GroundAI.revert(this)) return; if (Ship.battle && Ship.battleRevert(this)) return; this.start(this.design, {}); },
  start(design, opts) {
    this.design = design; this.starts++;
    const ps = partsFromDesign(design.parts), adjAll = buildAdjacency(ps), ctrl = findControlPart(ps), keep = componentOf(ctrl.id, adjAll), parts = ps.filter((p) => keep.has(p.id)), adj = new Map();
    for (const p of parts) { if (p.att != null && !keep.has(p.att)) p.att = null; adj.set(p.id, new Set([...adjAll.get(p.id)].filter((id) => keep.has(id)))); }
    const v = new Vessel(parts, adj, EARTH); v.name = design.name; v.kind = design.kind; v.stages = computeStages(parts, adj, ctrl.id); v.rebuildGroups();
    if (v.kind === 'ship') v.sas = 'hold';
    if (v.aimed.length) Aim.limits(v);
    const P = opts && opts.place, K = VEHICLE_KINDS[v.kind];
    v.placeOnSurface(EARTH, siteAngle(EARTH, P ? P.e : EARTH.sites[K.site].east), K.launchRot, P ? P.z : 0, P ? P.yaw || 0 : 0);
    if (v.hydro && Ship.overWater(v)) Ship.launch(v, P);
    this.vessels = [v, ...(opts && Array.isArray(opts.keep) ? opts.keep.filter((o) => o && o !== v && !o.dead) : [])]; this.active = v; this.destroyed = false; this.firing = false;
    this.time = opts && opts.time != null ? opts.time : 0;
    Combat.reset(this); this.running = true;
    return v;
  },
  ripParts(v, parts) { for (const p of parts) { for (const n of v.adj.get(p.id) || []) v.adj.get(n) && v.adj.get(n).delete(p.id); v.adj.get(p.id).clear(); } for (const q of v.splitComponents()) { q.isDebris = !q.control; this.vessels.push(q); } v.rebuildGroups(); if (v === this.active && !v.control) this.onDestroyed(); },
  breakParts(v, parts) { for (const p of parts) { v.parts = v.parts.filter((q) => q !== p); for (const n of v.adj.get(p.id) || []) v.adj.get(n) && v.adj.get(n).delete(p.id); v.adj.delete(p.id); }
    if (!v.parts.length) { v.dead = true; if (v === this.active) this.onDestroyed(); return; } for (const q of v.splitComponents()) { q.isDebris = !q.control; this.vessels.push(q); } v.rebuildGroups(); if (v === this.active && !v.control) this.onDestroyed(); },
  cleanup() { this.vessels = this.vessels.filter((v) => !v.dead && v.parts.length); } });
// flight.js's stepsNear: near the player (3 km), or a hydro vessel of the computer's or going down out to SHIP.aiNear
var near = (F, v) => { const A = F.active, d = A ? Math.hypot(v.x - A.x, v.y - A.y, v.z - A.z) : 0; return v === A || d < 3000 || (v.hydro && (!!v.ai || !!v.fate) && d < SHIP.aiNear); };
// secs of 60 fps frames: each two 1/120 s physics steps (a moored ship drifts), Combat.step, then Combat.frame
var go = (F, secs, each) => { for (let f = 0, N = Math.round(secs * 60); f < N; f++) { if (each && each(F, f) === false) return f;
  for (let i = 0; i < 2; i++) { for (const v of F.vessels.slice()) { if (v.remote || v.wreck || v.kin || v.dead || !v.parts.length) continue; if (v.moored && v !== F.active) { Ship.drift(v, 1 / 120, F); continue; } if (near(F, v)) v.physicsStep(1 / 120, F); } Combat.step(1 / 120, F); F.time += 1 / 120; }
  Combat.frame(F, 1 / 60); if (f % 6 === 0) F.cleanup(); } return Math.round(secs * 60); };
var designOf = (key) => ({ name: TEMPLATES[key].name, kind: TEMPLATES[key].kind, parts: templateRows(TEMPLATES[key]) });
var ez = (v) => { const L = Terrain.locate(EARTH, v.x, v.y, v.z, {}); return { e: -wrapAngle(L.a - EARTH.padAngle) * EARTH.radius, z: L.z }; };
var deepAt = (v) => { const L = Terrain.locate(EARTH, v.x, v.y, v.z, {}); return -Terrain.heightAt(EARTH, L.a, L.z); };
var dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
var padOf = (team) => EARTH.arenas.sound.pads[team];
var fromPad = (v, team) => { const P = ez(v), f = padOf(team); return Math.round(Math.hypot(P.e - f.e, P.z - f.z)); };
var ships = (team) => Ship.aiShips.filter((v) => v.ai.nb && !v.ai.down && (team == null || v.ai.side === team));
var fresh = (n) => { Math.random = mulberry32(700 + n); Combat.reset({}); Ship.aiReset(null); Ship.seed(500 + n); Armour.seed(600 + n); Ship.setSea('calm'); Settings.data.targets = 'practice'; }; // (Math.random too: combat.js, aim.js, armour.js and ship.js roll with it, so every run is the same battle)
var nomDraft = (v) => (v.__d0 != null ? v.__d0 : (v.__d0 = v.draft || 0)); // (her draft as she came out: a ship flooded down onto the bed is sinking, not stranded)
var reachOf = (key) => { const ps = partsFromDesign(templateRows(TEMPLATES[key])); return new Vessel(ps, buildAdjacency(ps), EARTH).reach; };
`);

// ================================================================ the start
// 1. Three a side at the pads: you and two allies at the West pad (120 m abreast), three enemies at the East one 9.4 km
// off, out of each other's sight (no ship of either side sees one of the other: radars and lookouts over the horizon);
// 600 tickets a side, three zones, its objective GroundMode.obj()'s; neither the old target range nor the Naval Range on
{
  const o = J(`(() => { fresh(1); var F = world(); const ok = Ship.practice({ F, money: 120000, design: null, seed: 11 }); go(F, 1.5);
    const B = Ship.battle, A = Ship.aiShips, me = F.active;
    const seen = A.map((v) => Ship._ai.seaSeen(v, F).length), meSees = Ship._ai.seaSeen(me, F).length; // (the foes each sees: radars and lookouts)
    globalThis.F1 = F;
    return JSON.stringify({ ok, on: !!B, obj: GroundMode.obj() === (B && B.obj), tk: B && B.obj.tk, zones: B && B.obj.zones.map((z) => z.id + z.own).join(), arena: B && B.arena,
      me: [me.name, fromPad(me, 0), me.afloat], ai: A.map((v) => [v.ai.key, v.ai.side, v.ai.ally, fromPad(v, v.ai.side), v.afloat, v.ai.role]), seen, meSees,
      old: Combat.S.spawned || Combat.S.targets.length, range: !!Ship.naval, toasts: F.toasts }); })()`);
  t(`the start: the battle on (${o.arena}), its objective GroundMode.obj()'s, ${o.tk} tickets, zones ${o.zones}; you in the ${o.me[0]} at the West pad and two allies abreast, three enemies at the East pad, all afloat`,
    o.ok && o.on && o.obj && o.tk.join() === '600,600' && o.zones === 'A-1,B-1,C-1' && o.me[1] < 30 && o.me[2]
      && o.ai.length === 5 && o.ai.filter((a) => a[1] === 0).length === 2 && o.ai.every((a) => a[2] === (a[1] === 0) && a[3] <= 260 && a[4] && a[5] === 'fight'), o);
  t(`...out of each other's sight: no ship of either side sees one of the other's (${o.seen.join(', ')}; you see ${o.meSees}); the old target range and the Naval Range stay off`,
    o.seen.every((n) => n === 0) && o.meSees === 0 && !o.old && !o.range, o);
}

// 2. The stock by the money's tier (NAVAL_STOCK): you the tier's first that fits the money, your allies its second and
// third, the enemy all three; your own ship when it is a ship with a hull within the money (the class picker says so:
// practiceShip), else the stock one and the reason said
{
  const o = J(`(() => { const out = {};
    for (const cash of [45000, 75000, 120000]) { fresh(2); const F = world(); Ship.practice({ F, money: cash, design: designOf('buggy'), seed: 3 });
      out[cash] = { me: F.active.name, cost: designCost(F.active.parts), allies: ships(0).map((v) => v.ai.key), foes: ships(1).map((v) => v.ai.key), why: F.toasts.find((m) => /: you take/.test(m)) || null, aiCost: Math.max(...ships().map((v) => designCost(v.parts))) }; }
    fresh(3); let F = world(); Ship.practice({ F, money: 75000, design: designOf('cyclon'), seed: 3 }); out.own = { me: F.active.name, why: F.toasts.some((m) => /: you take/.test(m)) };
    fresh(4); F = world(); Ship.practice({ F, money: 45000, design: designOf('arley'), seed: 3 }); out.over = { me: F.active.name, why: F.toasts.find((m) => /: you take/.test(m)) };
    const hull = designOf('cyclon'); hull.parts = hull.parts.filter((r) => !PARTS[r.type].hull); hull.name = 'Raft';
    fresh(5); F = world(); Ship.practice({ F, money: 45000, design: hull, seed: 3 }); out.hull = { me: F.active.name, why: F.toasts.find((m) => /: you take/.test(m)) };
    const was = globalThis.Builder; globalThis.Builder = { serialize: () => designOf('olivar') };
    out.pick = [45000, 75000, 120000].map((c) => Ship.practiceShip(c));
    globalThis.Builder = was;
    const fit = (c) => [...new Set([...NAVAL_STOCK[c], NAVAL_STOCK.fallback])].filter((k) => designCost(partsFromDesign(templateRows(TEMPLATES[k]))) <= c).slice(0, 3);
    out.stock = { 45000: fit(45000), 75000: fit(75000), 120000: fit(120000) };
    out.left = [45000, 75000, 120000].map((c) => NAVAL_STOCK[c].filter((k) => designCost(partsFromDesign(templateRows(TEMPLATES[k]))) > c));
    return JSON.stringify(out); })()`);
  const at = (S, i) => S[i % S.length], tierOk = [45000, 75000, 120000].every((c) => { const S = o.stock[c], r = o[c]; return r.allies.join() === [at(S, 1), at(S, 2)].join() && r.foes.join() === [0, 1, 2].map((i) => at(S, i)).join() && r.cost <= c && r.aiCost <= c && /Naval practice is for ships/.test(r.why); });
  t(`the stock: $45k you take the ${o[45000].me} (allies ${o[45000].allies.join(', ')}; enemies ${o[45000].foes.join(', ')}), $75k the ${o[75000].me}, $120k the ${o[120000].me}: every ship, yours and the computer's, within the money (left out: ${o.left.map((L) => L.join(', ') || 'none').join(' / ')}); a buggy on the blueprint said ("Naval practice is for ships")`,
    tierOk && o[45000].me === 'Cyclon Patrol Boat' && o[75000].me === 'Vizby Stealth Corvette' && o[120000].me === 'Arley Berk Destroyer' && o.left[0].includes('osca') && !o[45000].foes.includes('osca'), o);
  t(`...your own ship when it fits: a Cyclon at $75k is yours (${o.own.me}); an Arley at $45k isn't ("${o.over.why}"), nor a ship with no hull ("${o.hull.why}"); the class picker says so (an Olivar on the blueprint: ${o.pick.map((p) => `${p.yours ? 'yours' : 'stock'} ${p.name}`).join(', ')})`,
    o.own.me === 'Cyclon Patrol Boat' && !o.own.why && o.over.me === 'Cyclon Patrol Boat' && /costs more than \$45,000/.test(o.over.why) && /has no hull/.test(o.hull.why)
      && !o.pick[0].yours && !o.pick[1].yours && o.pick[2].yours && o.pick[2].name === 'Olivar Perri Frigate', o);
}

// 2b. [C5] The Fleet ($300k, the carriers update): you take the Nimits, your allies the Kusnetsoff and an Arley, the enemy
// all three; the carriers start in their own rows 700 m astern of their pads (their islands, 40 m up, are seen 10.3 km
// over the horizon: the pads are 9.4 km apart), the others at the pads, nobody in sight of the other side; then a minute
// on (stepped with physicsTick's deck: Carrier.step), the computer's carriers have their air wings up and yours takes orders
{
  const o = J(`(() => { fresh(40); var F = world(); const ok = Ship.practice({ F, money: 300000, design: null, seed: 40 });
    var goD = (F, secs) => { for (let f = 0, N = Math.round(secs * 60); f < N; f++) {
      for (let i = 0; i < 2; i++) { const L = []; for (const v of F.vessels.slice()) { if (v.remote || v.wreck || v.kin || v.dead || !v.parts.length) continue; if (v.lash) { L.push(v); continue; } if (v.moored && v !== F.active) { Ship.drift(v, 1 / 120, F); continue; } if (near(F, v) || (v.ai && v.ai.wing)) v.physicsStep(1 / 120, F); }
        for (const v of L) if (!v.dead) Ship.lashStep(v, 1 / 120, F); if (Combat.S.cv) Carrier.step(1 / 120, F); Combat.step(1 / 120, F); F.time += 1 / 120; }
      Combat.frame(F, 1 / 60); if (f % 6 === 0) F.cleanup(); } };
    goD(F, 1.5);
    const me = F.active, A = ships(), cv = (v) => !!(v.sh && v.sh.cv && v.sh.cv.bays.length);
    const seen = A.map((v) => Ship._ai.seaSeen(v, F).length), meSees = Ship._ai.seaSeen(me, F).length;
    const start = { me: [me.name, fromPad(me, 0), cv(me), me.afloat], ai: A.map((v) => [v.ai.key, v.ai.side, fromPad(v, v.ai.side), cv(v), v.afloat]), seen, meSees, cost: designCost(me.parts), aiCost: Math.max(...A.map((v) => designCost(v.parts))) };
    const order = Carrier.order(F, me, 'cap');
    goD(F, 60);
    const wing = F.vessels.filter((v) => v.ai && v.ai.wing && !v.dead && !v.ai.gone);
    return JSON.stringify({ ok, start, order, ours: wing.filter((v) => v.carrier === me).length, allies: wing.filter((v) => v.carrier !== me && v.ai.ally).length, foes: wing.filter((v) => !v.ai.ally).length,
      lost: F.toasts.filter((m) => / lost$/.test(m)).length, destroyed: F.destroyed }); })()`);
  const S = o.start;
  t(`the Fleet ($300k): you take the ${S.me[0]} ($${S.cost}), allies ${S.ai.filter((a) => a[1] === 0).map((a) => a[0]).join(', ')}, enemies ${S.ai.filter((a) => a[1] === 1).map((a) => a[0]).join(', ')}, every ship within the money ($${S.aiCost} the dearest of the computer's)`,
    o.ok && S.me[0] === 'Nimits Supercarrier' && S.me[2] && S.me[3] && S.ai.filter((a) => a[1] === 0).map((a) => a[0]).join() === 'kusnetsoff,arley' && S.ai.filter((a) => a[1] === 1).map((a) => a[0]).join() === 'nimits,kusnetsoff,arley' && S.cost <= 300000 && S.aiCost <= 300000 && S.ai.every((a) => a[4]), o);
  t(`...the carriers in their own rows astern (you ${S.me[1]} m from your pad, theirs ${S.ai.filter((a) => a[3]).map((a) => a[2]).join(', ')} m), the Arleys at the pads (${S.ai.filter((a) => !a[3]).map((a) => a[2]).join(', ')} m); nobody in sight of the other side (${S.seen.join(', ')}; you see ${S.meSees})`,
    S.me[1] >= 650 && S.ai.filter((a) => a[3]).every((a) => a[2] >= 650) && S.ai.filter((a) => !a[3]).every((a) => a[2] <= 300) && S.seen.every((n) => n === 0) && S.meSees === 0, o);
  t(`...a minute on: your CAP order taken (${o.ours} of yours up, ${o.lost} lost to the enemy's air wing and relieved), the allied carrier's CAP up (${o.allies}) and the enemy's air wing (${o.foes}: CAP and a strike), you afloat`,
    o.order === true && o.ours === 2 && o.allies >= 2 && o.foes >= 4 && !o.destroyed, o);
}

// 2c. [review] The Fleet's stock carriers carry their templates' air wings (the Nimits her Strikers: the design given,
// and the respawn panel's stock ships); and you lost and back (Ship.battleRespawn) with the computer's carriers' aircraft
// up, those aircraft stay in the flight, flying (every one their wings count up is in F.vessels, then and 20 s on)
{
  const o = J(`(() => { fresh(40); var F = world(); Ship.practice({ F, money: 300000, design: null, seed: 40 });
    var goD = (F, secs) => { for (let f = 0, N = Math.round(secs * 60); f < N; f++) {
      for (let i = 0; i < 2; i++) { const L = []; for (const v of F.vessels.slice()) { if (v.remote || v.wreck || v.kin || v.dead || !v.parts.length) continue; if (v.lash) { L.push(v); continue; } if (v.moored && v !== F.active) { Ship.drift(v, 1 / 120, F); continue; } if (near(F, v) || (v.ai && v.ai.wing)) v.physicsStep(1 / 120, F); }
        for (const v of L) if (!v.dead) Ship.lashStep(v, 1 / 120, F); if (Combat.S.cv) Carrier.step(1 / 120, F); Combat.step(1 / 120, F); F.time += 1 / 120; }
      Combat.frame(F, 1 / 60); if (f % 6 === 0) F.cleanup(); } };
    const air = JSON.stringify(TEMPLATES.nimits.air), given = JSON.stringify(F.design.air || null), panel = Ship.practiceChoices(300000).filter((c) => c.design.key === 'nimits' || c.design.key === 'kusnetsoff').map((c) => [c.design.key, JSON.stringify(c.design.air || null) === JSON.stringify(TEMPLATES[c.design.key].air || null)]);
    goD(F, 45);
    const cvs = Ship.aiShips.filter((v) => v.sh && v.sh.cv && v.sh.cv.bays.length);
    const snap = () => cvs.map((C) => { const up = C.cvAI ? C.cvAI.wing.filter((a) => !a.dead && !a.ai.gone && !a.ai.landed) : []; return [up.length, up.filter((a) => F.vessels.includes(a)).length]; });
    const before = snap(); Ship.doom(F.active, F, 'action', null); goD(F, SHIP.NBATTLE.respawn + 0.5); const ok = Ship.battleRespawn(F, Ship.battle.design);
    const after = snap(); goD(F, 20); const later = snap();
    return JSON.stringify({ air, given, panel, ok, before, after, later, again: JSON.stringify(F.design.air || null) }); })()`);
  t(`[review] the Fleet's stock Nimits given with her template's air wing (${o.given}), and the respawn panel's stock carriers with theirs (${o.panel.map((p) => p[0]).join(', ')})`,
    o.given === o.air && o.again === o.air && o.panel.length >= 1 && o.panel.every((p) => p[1]), o);
  t(`...you lost and back with their aircraft up (${o.before.map((b) => b[0]).join('/')}): every aircraft the carriers count up is still in the flight (${o.after.map((b) => b.join(' of ')).join(', ')}; 20 s on ${o.later.map((b) => b.join(' of ')).join(', ')})`,
    o.ok && o.before.some((b) => b[0] > 0) && [...o.after, ...o.later].every((b) => b[0] === b[1]), o);
}

// ================================================================ the battle played (§9.3)
// 3. Seven minutes of a $75k battle, you parked at your start: the allies steam in column (the second 600 m astern of
// the first) to the nearest zone and take it, the enemy the same on their side; they fight on the way (rounds, missiles
// and torpedoes both ways, hits taken); the zones' bleed and the losses drain tickets; nobody strands on the Sound's
// shores or shoals (her draft as she came out and a metre more under her always: a ship flooded down onto the bed is
// sinking, not stranded), nobody leaves the battle area (300 m of slack for a turn at its edge), no ship of a column
// closes on the one she follows (40 m between their reaches at least), and no ship is ever hit by one of her own side.
// The minimap's enemy (Ship.battleSeen): what your side's sensors and lookouts see
{
  const o = J(`(() => { fresh(6); var F = world(); Ship.practice({ F, money: 75000, design: null, seed: 21 });
    const me = F.active; me.parts.forEach((p) => { p.hp = 1e9; }); // (you sit it out at your start)
    const col = [0, 0], caps = [], fire = [new Set(), new Set()], hit = [0, 0], ff = []; let bed = 0, sunkBed = 0, shallow = Infinity, maxCol = 0, n = 0, gap = Infinity, out = 0;
    const box = EARTH.arenas.sound.box, outOf = (v) => { const P = ez(v); return Math.max(box.e0 - P.e, P.e - box.e1, box.z0 - P.z, P.z - box.z1, 0); };
    const last = new Map();
    const side = (o) => (o && o.ai && o.ai.nb ? o.ai.side : o && o._nb ? 0 : -1); // (a side's: the computer's ships and yours)
    go(F, 420, (F, f) => {
      for (const s of Combat.S.shots) if (side(s.owner) >= 0 && (s.k === 'shell' || s.k === 'missile' || s.k === 'bullet' || s.k === 'stor')) fire[side(s.owner)].add(s);
      if (f % 30) return;
      const B = Ship.battle; if (!B) return;
      for (const v of ships()) {
        const a = v.ai; n++;
        if (a.state === 'column' && a.lead) { col[a.side]++; maxCol = Math.max(maxCol, dist(v, a.lead)); gap = Math.min(gap, dist(v, a.lead) - v.reach - a.lead.reach); }
        const keel = deepAt(v) - nomDraft(v);
        if (v.landed || v.contactTime > 0) { if (keel < 1) bed++; else sunkBed++; }
        shallow = Math.min(shallow, keel); out = Math.max(out, outOf(v));
        const h = v.lastHitBy; if (h && last.get(v) !== v.lastHitAt) { last.set(v, v.lastHitAt); if (side(h) >= 0 && h !== v) { if (side(h) === a.side) ff.push([a.key, h.ai ? h.ai.key : 'you']); else hit[a.side]++; } }
      }
      { const h = me.lastHitBy; if (h && last.get(me) !== me.lastHitAt) { last.set(me, me.lastHitAt); if (side(h) === 0 && h !== me) ff.push(['you', h.ai.key]); else if (side(h) === 1) hit[0]++; } }
      for (const z of B.obj.zones) if (z.own >= 0 && !caps.some((c) => c[0] === z.id && c[1] === z.own)) caps.push([z.id, z.own, Math.round(F.time)]);
    });
    const B = Ship.battle;
    globalThis.F3 = F;
    const eyes = [me, ...ships(0)], want = new Set(); for (const v of eyes) for (const x of Ship._ai.seaSeen(v, F, [])) want.add(x);
    const got = Ship.battleSeen(F), seen = { got: got.size, want: want.size, same: got.size === want.size && [...want].every((x) => got.has(x)), foes: [...got].every((x) => x.ai && x.ai.side === 1) };
    return JSON.stringify({ col, maxCol: Math.round(maxCol), gap: Math.round(gap), out: Math.round(out), sunkBed, seen, caps, fire: fire.map((s) => s.size), hit, ff, bed, shallow: +shallow.toFixed(1), tk: B.obj.tk, t: Math.round(B.t), over: !!B.over,
      zones: B.obj.zones.map((z) => z.id + z.own).join(), states: ships().map((v) => [v.ai.key, v.ai.side, v.ai.state]), feed: F.toasts.filter((m) => /took|sunk|out of action|tickets/.test(m)).slice(0, 12) }); })()`);
  t(`the battle: each side's ships steam in column (${o.col.join(' / ')} looks, at most ${o.maxCol} m apart) and take zones (${o.caps.map((c) => `${c[0]} by ${c[1] ? 'the enemy' : 'your side'} at ${c[2]} s`).join(', ')})`,
    o.col[0] > 10 && o.col[1] > 10 && o.caps.some((c) => c[1] === 0) && o.caps.some((c) => c[1] === 1), o);
  t(`...and fight: rounds and missiles both ways (${o.fire.join(' / ')}), hits taken (${o.hit.join(' / ')}); tickets ${o.tk.join(' – ')} after ${o.t} s (the bleed and the losses)`,
    o.fire[0] > 20 && o.fire[1] > 20 && o.hit[0] + o.hit[1] >= 3 && o.tk[0] < 600 && o.tk[1] < 600, o);
  t(`...nobody stranded on the Sound's shores or shoals (${o.bed} touches; at least ${o.shallow} m under a keel as she came out; ${o.sunkBed} looks at ships flooded down onto the bed), nobody out of the battle area (${o.out} m at most), no column closing up (${o.gap} m between reaches at the closest), nobody hit by their own side (${o.ff.length})`,
    o.bed === 0 && o.shallow >= 1 && o.out <= 300 && o.gap >= 40 && o.ff.length === 0, o);
  t(`...the minimap's enemy: the ${o.seen.got} enemy ship(s) your side's sensors and lookouts see (Ship.battleSeen: ${o.seen.same ? 'theirs exactly' : 'NOT theirs'})`, o.seen.same && o.seen.foes, o.seen);
}

// 4. The zones' bleed: one side holding more zones than the other loses a ticket a second for each it holds fewer of
{
  const o = J(`(() => { const F = F3, B = Ship.battle, O = B.obj, tk = O.tk.slice();
    for (const z of O.zones) { z.own = 1; z.p = 1; }
    const keep = ships().map((v) => [v, v.ai.role]); for (const [v] of keep) v.ai.role = 'passive'; // (nobody moves the zones meanwhile)
    const lost = [0, 0], gd = GroundMode.death; GroundMode.death = function (obj, team, ...r) { const n = gd.call(this, obj, team, ...r); if (obj === O) lost[team] += n; return n; }; // (a ship lost meanwhile to a hit already on its way: not the bleed)
    try { go(F, 10); } finally { GroundMode.death = gd; }
    const d = [tk[0] - O.tk[0] - lost[0], tk[1] - O.tk[1] - lost[1]];
    for (const [v, r] of keep) v.ai.role = r;
    return JSON.stringify({ d, lost, zones: O.zones.map((z) => z.id + z.own).join() }); })()`);
  t(`...the bleed: with the enemy holding all three zones your side loses about 3 tickets a second (${o.d[0]} in 10 s, ships lost meanwhile apart: ${o.lost.join(' / ')}), theirs none from it (${o.d[1]})`,
    o.d[0] >= 27 && o.d[0] <= 33 && o.d[1] === 0, o);
}

// 4b. Allies in column with you (§9.3): you steam for zone C at Full; once you are under way your allies form up astern of
// you (the first 600 m astern, the second astern of her), never closing on you; stopped, they go on for a zone alone
{
  const o = J(`(() => { fresh(15); var F = world(); Ship.practice({ F, money: 75000, design: null, seed: 21 });
    const me = F.active; me.parts.forEach((p) => { p.hp = 1e9; });
    const C = EARTH.arenas.sound.zones.find((z) => z.id === 'C'), Cp = Ship._ai.simAt(C.e, C.z, 0);
    let n = 0, mine = 0, gap = Infinity, d1 = [];
    go(F, 150, (F, f) => {
      if (f % 30 === 0) { me.sh.hold = Ship._ai.bearingTo(me, me.sh, Cp); me.sh.man = false; Ship.setTel(me, 3); }
      if (f % 60 || F.time < 60) return; // (formed up: they start abreast of you)
      const A = ships(0).sort((p, q) => p.ai.order - q.ai.order);
      for (const v of A) { n++; if (v.ai.lead === me || (v.ai.lead && v.ai.lead.ai && v.ai.lead.ai.lead === me)) mine++; if (v.ai.lead === me) gap = Math.min(gap, dist(v, me) - v.reach - me.reach); }
      if (f % 600 === 0 && A[0]) d1.push(Math.round(dist(A[0], me)));
    });
    const followed = ships(0).map((v) => v.ai.lead === me ? 'you' : v.ai.lead ? v.ai.lead.ai.key : '-');
    Ship.setTel(me, -3); go(F, 90, () => { if (me.speed() < 0.9 * SHIP.NBATTLE.withYou[0]) { Ship.setTel(me, 0); return false; } }); go(F, SHIP.NBATTLE.withYou[1] + 5); // (stopped, Full astern to under 2 m/s: the allies go on alone)
    const stopped = +me.speed().toFixed(2);
    const alone = ships(0).map((v) => v.ai.lead === me ? 'you' : v.ai.lead ? v.ai.lead.ai.key : '-');
    return JSON.stringify({ share: +(mine / Math.max(1, n)).toFixed(2), gap: Math.round(gap), d1, followed, alone, stopped, states: ships(0).map((v) => v.ai.state) }); })()`);
  t(`allies in column with you: under way, they follow you (${Math.round(o.share * 100)} % of looks; the first ${o.d1.join(', ')} m off you, ${o.gap} m between reaches at the closest; ${o.followed.join(', ')}); stopped, they go on alone (${o.alone.join(', ')})`,
    o.share >= 0.9 && o.gap >= 100 && o.d1.every((d) => d >= 250 && d <= 1100) && o.d1.slice(-3).every((d) => d >= 400) && !o.alone.includes('you'), o);
}
// 4c. A ship turning to retreat leaves her column: the next one leads it, the last follows her, and the side goes on for
// its zone; the orders give the retreating ship no lead
{
  const o = J(`(() => { fresh(16); var F = world(); Ship.practice({ F, money: 75000, design: null, seed: 21 }); go(F, 3);
    const L = ships(1).sort((p, q) => p.ai.order - q.ai.order), before = L.map((v) => v.ai.lead ? v.ai.lead.ai.key : '-');
    L[0].ai.retreat = true; go(F, 2);
    const after = L.map((v) => v.ai.lead ? v.ai.lead.ai.key : '-');
    return JSON.stringify({ keys: L.map((v) => v.ai.key), before, after, goal: L[1].ai.goal && L[1].ai.goal.zone }); })()`);
  t(`...a ship turning to retreat leaves her column: leads ${o.before.join(', ')} → ${o.after.join(', ')} (${o.keys.join(', ')}); the next goes on for ${o.goal}`,
    o.before[1] === o.keys[0] && o.after[0] === '-' && o.after[1] === '-' && o.after[2] === o.keys[1] && !!o.goal, o);
}
// 4d. Shores before torpedoes: a ship by the Sound's north shore (Shetland's shoals 400-600 m north of her) combing a
// torpedo running north at her takes the open way along its track, never the shoals (her keel clear of the bed); stuck
// on a shore with a torpedo about, she backs off it
{
  const o = J(`(() => { fresh(17); var F = world(); Ship.practice({ F, money: 120000, design: null, seed: 5 }); go(F, 2); F.active.parts.forEach((p) => { p.hp = 1e9; });
    const put = (v, P) => { v.placeOnSurface(EARTH, siteAngle(EARTH, P.e), 0, P.z, P.yaw); Ship.launch(v, P); const q = v.ai; q.path = null; q.wayTo = null; q.avoid = null; };
    const t = ships(1).find((v) => v.ai.key === 'vizby'), sh = ships(0).find((v) => v.parts.some((p) => p.def.weapon && p.def.weapon.kind === 'torp'));
    for (const v of ships()) if (v !== t) v.ai.role = 'passive';
    ships(1).filter((v) => v !== t).forEach((v, i) => put(v, { e: 24000, z: 5500 + 400 * i, yaw: Math.PI }));
    ships(0).filter((v) => v !== sh).forEach((v, i) => put(v, { e: 15500, z: 5500 + 400 * i, yaw: 0 }));
    put(t, { e: 20150, z: 2750, yaw: Math.PI / 2 }); put(sh, { e: 20150, z: 5250, yaw: Math.PI / 2 });
    t.parts.forEach((p) => { p.hp = 1e9; }); t.ai.tgt = null;
    sh.parts.forEach((p) => { if (p.def.weapon && p.def.weapon.kind === 'torp') p.ammo = 99; });
    let bed = 0, keel = Infinity, comb = 0, n = 0;
    go(F, 75, (F, f) => { if (f === 30) Ship.torpAt(sh, Ship._ai.bearingTo(sh, sh.sh, t), F); if (f % 30) return; n++; if (t.ai.state === 'comb') comb++; keel = Math.min(keel, deepAt(t) - nomDraft(t)); if (t.contactTime > 0 || t.landed) bed++; });
    // aground with a torpedo running at her: astern
    const a = t.ai; a.backUntil = F.time + 5; a.torp = { vx: 0, vy: 0, vz: 0, x: t.x, y: t.y, z: t.z }; Ship._ai.helm(t, F, F.time); const tel = t.sh.tel;
    return JSON.stringify({ comb: +(comb / n).toFixed(2), keel: +keel.toFixed(1), bed, tel }); })()`);
  t(`...shores before torpedoes: combing a torpedo's track by Shetland's shoals (${Math.round(o.comb * 100)} % of the time), never on the bed (${o.bed} touches; ${o.keel} m under her keel at least); stuck with a torpedo about, astern (telegraph ${o.tel})`,
    o.comb > 0.3 && o.bed === 0 && o.keel >= 3 && o.tel < 0, o);
}
// 4e. A frigate's guns stay on the ship they are laid on while her fire-control radar's lock (her SAM's) is on a missile
// astern of her (they had followed the lock and fired past it into her own side): the allied Olivar laid on an enemy ship
// 3.5 km ahead, a missile 2 km astern locked
{
  const o = J(`(() => { fresh(18); var F = world(); Ship.practice({ F, money: 120000, design: null, seed: 5 }); go(F, 2); F.active.parts.forEach((p) => { p.hp = 1e9; });
    const put = (v, P) => { v.placeOnSurface(EARTH, siteAngle(EARTH, P.e), 0, P.z, P.yaw); Ship.launch(v, P); };
    const ol = ships(0).find((v) => v.ai.key === 'olivar'), en = ships(1)[0];
    for (const v of ships()) v.ai.role = 'passive';
    put(ol, { e: 17000, z: 4600, yaw: 0 }); put(en, { e: 20500, z: 4600, yaw: Math.PI }); ol.parts.forEach((p) => { p.hp = 1e9; }); en.parts.forEach((p) => { p.hp = 1e9; });
    const gun = ol.parts.find((p) => p.def.weapon && p.def.weapon.kind === 'tgun'), M = Ship._ai.simAt(15000, 4600, 30);
    const fake = { k: 'missile', x: M.x, y: M.y, z: M.z, vx: 0, vy: 0, vz: 0, dead: false, b: EARTH };
    const a = ol.ai; let worst = 1;
    go(F, 8, (F, f) => { a.gt = en; a.gk = 'sea'; a.tgt = en; a.seen = true; ol.trk = ol.trk || {}; ol.trk.lock = fake; ol.trk.on = true;
      if (f < 240 || f % 10) return; const D = Aim.dir(ol, gun, { x: 0, y: 0, z: 0 }), P = ol.aimP; if (!P) return; const dx = P.x - ol.x, dy = P.y - ol.y, dz = P.z - ol.z, l = Math.hypot(dx, dy, dz);
      worst = Math.min(worst, (D.x * dx + D.y * dy + D.z * dz) / l); });
    // (and a gun whose barrel is off her point holds its fire whatever its _err reads (fix2): swung astern, read laid)
    for (const v of ships()) { v.ai.role = 'passive'; v.ai.gt = null; v.ai.tgt = null; }
    const P = { x: ol.aimP.x, y: ol.aimP.y, z: ol.aimP.z }, g = ol.tgOf.get(gun.id), turn = (d) => { if (g) g.ring.aimYaw = (g.ring.aimYaw || 0) + d; else gun.aimYaw = (gun.aimYaw || 0) + d; };
    const cosTo = () => { const D = Aim.dir(ol, gun, { x: 0, y: 0, z: 0 }), dx = P.x - ol.x, dy = P.y - ol.y, dz = P.z - ol.z; return (D.x * dx + D.y * dy + D.z * dz) / Math.hypot(dx, dy, dz); };
    const fire = () => { gun._err = 0; gun.reload = 0; gun.ammo = Math.max(1, gun.ammo || 0); return Ship.salvo(ol, P, F); };
    turn(Math.PI); const cb = cosTo(), back = fire(); turn(-Math.PI); const cf = cosTo(), fwd = fire();
    return JSON.stringify({ worst: +worst.toFixed(3), aim: !!ol.aimP, back, cb: +cb.toFixed(2), fwd, cf: +cf.toFixed(3) }); })()`);
  t(`...a frigate's 76 mm stays laid on her ship while her SAM's lock is on a missile astern (barrel to her aim point: cos ${o.worst} at the worst); swung astern (cos ${o.cb}) with its error read 0 it fires ${o.back} rounds, laid (cos ${o.cf}) ${o.fwd}`, o.aim && o.worst > 0.95 && o.cb < 0 && o.back === 0 && o.cf > 0.95 && o.fwd > 0, o);
}

// 4f. The battle's area holds its ships (review: in three seeded $120k battles ships ended 2.2-4.4 km out of it): one
// whose rudders are shot away takes her way off astern and stops (she had steamed on, straight out of the Sound, at Half
// for minutes; at Stop an Arley coasts on at 6 m/s two minutes later) and
// leaves her column, the next one leading; one retreating from an enemy south of her by the area's north side, where
// straight away is out of it, keeps in it
{
  const o = J(`(() => { fresh(21); var F = world(); Ship.practice({ F, money: 120000, design: null, seed: 21 }); go(F, 3); F.active.parts.forEach((p) => { p.hp = 1e9; });
    const box = EARTH.arenas.sound.box, outOf = (v) => { const P = ez(v); return Math.max(box.e0 - P.e, P.e - box.e1, box.z0 - P.z, P.z - box.z1, 0); };
    const L = ships(1).sort((p, q) => p.ai.order - q.ai.order), lead = L[0];
    go(F, 20); const v0 = +lead.speed().toFixed(1);
    F.breakParts(lead, lead.sh.rudders.slice()); go(F, 60);
    const adrift = { key: lead.ai.key, v0, v: +lead.speed().toFixed(1), state: lead.ai.state, tel: lead.sh.tel, lead: lead.ai.lead ? 'x' : '-', leads: L.slice(1).map((v) => v.ai.lead ? v.ai.lead.ai.key : '-'), steer: lead.sh.rudders.length };
    // (fix2: adrift NBATTLE.adrift s, she is given up: out of action, her side's tickets, and a fresh one back at her start)
    const B = Ship.battle, tk0 = B.obj.tk[1]; let gaveAt = null, nu = null, nuAt = null, back = null;
    // (finish1: the fresh one looked at 3 s after she is back, not wherever she is by the end: an Arley at Flank tears
    // her own rudders off in a hard enough turn, WP6's rudders: in this check's run one did, a minute after she was back)
    const fresh1 = (F) => { if (!nu) { nu = ships(1).find((v) => v !== lead && v.ai.key === lead.ai.key) || null; if (nu) nuAt = F.time; }
      if (nu && !back && F.time - nuAt >= 3) back = { pad: fromPad(nu, 1), steer: nu.sh.rudders.length, state: nu.ai.state }; };
    go(F, SHIP.NBATTLE.adrift, (F, f) => { if (gaveAt == null && lead.fate) gaveAt = Math.round(F.time); fresh1(F); });
    const given = { fate: lead.fate || null, down: !!lead.ai.down, at: gaveAt, lost: tk0 - B.obj.tk[1] };
    go(F, SHIP.NBATTLE.back + 3, (F) => { fresh1(F); });
    given.back = back;
    // a retreat by the north side
    const put = (v, P) => { v.placeOnSurface(EARTH, siteAngle(EARTH, P.e), 0, P.z, P.yaw); Ship.launch(v, P); const q = v.ai; q.path = null; q.wayTo = null; q.avoid = null; q.away = null; };
    // (finish1: whichever of them is afloat then, the Vizby and the Olivar first: the battle before decides who is; the
    // enemy's Olivar had been put out of action by your side's guns, her respawn not yet due)
    const steady = (v) => v.ai.state !== 'adrift' && v !== lead, r = ships(0).find((v) => v.ai.key === 'vizby') || ships(0).find(steady), en = ships(1).find((v) => v.ai.key === 'olivar') || ships(1).find(steady);
    for (const v of ships()) if (v !== r) v.ai.role = 'passive';
    put(r, { e: 20600, z: 2800, yaw: -Math.PI / 2 }); put(en, { e: 20600, z: 4300, yaw: 0 }); r.parts.forEach((p) => { p.hp = 1e9; }); en.parts.forEach((p) => { p.hp = 1e9; });
    let out = 0, n = 0, ret = 0;
    go(F, 90, (F, f) => { r.ai.retreat = true; r.ai.tLast = { x: en.x, y: en.y, z: en.z }; if (f % 30) return; n++; if (r.ai.state === 'retreat') ret++; out = Math.max(out, outOf(r)); });
    return JSON.stringify({ adrift, given, retreat: { share: +(ret / n).toFixed(2), out: Math.round(out), at: ez(r), who: [r.ai.key, en.ai.key] } }); })()`);
  t(`the battle's area holds its ships: the enemy's ${o.adrift.key} with her rudders shot away stops (${o.adrift.v0} → ${o.adrift.v} m/s a minute later, ${o.adrift.state}, telegraph ${o.adrift.tel}) and leaves her column (it follows ${o.adrift.leads.join(', ')}); a ship retreating by the area's north side stays in it (your ${o.retreat.who[0]} from the enemy ${o.retreat.who[1]}: ${o.retreat.out} m out at most, retreating ${Math.round(o.retreat.share * 100)} % of the time)`,
    o.adrift.steer === 0 && o.adrift.state === 'adrift' && o.adrift.tel <= 0 && o.adrift.v < 1.5 && o.adrift.lead === '-' && o.adrift.leads[0] === '-'
      && o.retreat.share > 0.8 && o.retreat.out === 0, o);
  t(`...and adrift ${'NBATTLE.adrift'} s she is given up (review: a rudderless Arley sat 7 km off for 8 minutes, an Olivar 443 m off her start for the battle's last 270 s): ${o.given.fate} at ${o.given.at} s (−${o.given.lost} tickets), and ${'NBATTLE.back'} s later a fresh ${o.adrift.key} is back ${o.given.back && o.given.back.pad} m from her start with her rudders (${o.given.back && o.given.back.steer}), ${o.given.back && o.given.back.state}`,
    o.given.fate === 'action' && o.given.down && o.given.at >= 2 + 20 + 60 && o.given.lost >= 30 && !!o.given.back && o.given.back.pad < 1500 && o.given.back.steer > 0 && o.given.back.state !== 'adrift', o);
}

// 4g. Never through each other (review, fix2): (a) a column follower's anti-ship missile flies out along her bow before it
// turns for its target: her lead 600 m ahead, 9° off her bow, lies 195 m off the line to an enemy 6.4 km out 28° off it
// (past the line's 180 m) but on the missile's way, so the launch is held (asmFriend; ahead 9° the other way, clear);
// (b) an ally out of action but afloat is a hull in the way as any other; (c) the close-in gun's rounds spread with the
// range: an ally 700 m off, 10° off its line to a missile 1.4 km out, 122 m from it, holds its fire (past the old 15 m and
// her reach), one 35° off doesn't
{
  const o = J(`(() => { fresh(31); var F = world(); Ship.practice({ F, money: 120000, design: null, seed: 31 }); go(F, 2); F.active.parts.forEach((p) => { p.hp = 1e9; });
    for (const v of ships()) v.ai.role = 'passive';
    const put = (v, e, z, yaw) => { v.placeOnSurface(EARTH, siteAngle(EARTH, e), 0, z, yaw); Ship.launch(v, { e, z, yaw }); v.vx = v.vy = v.vz = 0; };
    const vz = ships(0).find((v) => v.ai.key === 'vizby'), ol = ships(0).find((v) => v.ai.key === 'olivar'), en = ships(1)[0], A = Ship._ai, deg = Math.PI / 180;
    const at = (e, z, b, d) => [e + d * Math.cos(b * deg), z + d * Math.sin(b * deg)];
    put(vz, 15500, 3400, 0); put(en, ...at(15500, 3400, 28, 6400), Math.PI); put(ol, ...at(15500, 3400, 9, 600), 0); go(F, 0.5);
    const name = (o) => (o ? o.ai.key : null), off = Math.round(600 * Math.sin(19 * deg));
    const a = { line: name(A.friendInLine(vz, en, 120, 500, F)), asm: name(A.asmFriend(vz, en, 120, 500, F)) };
    put(ol, ...at(15500, 3400, -9, 600), 0); go(F, 0.5);
    const a2 = { line: name(A.friendInLine(vz, en, 120, 500, F)), asm: name(A.asmFriend(vz, en, 120, 500, F)) };
    // (b) the Olivar out of action, afloat, on the line
    put(ol, ...at(15500, 3400, 28, 700), 0); go(F, 0.5); Ship.doom(ol, F, 'action'); go(F, 1);
    const b = { fate: ol.fate, afloat: !!ol.afloat, line: name(A.friendInLine(vz, en, 120, 500, F)) };
    // (c) your Arley's close-in gun, a missile coming at her, the Vizby 700 m off
    const me = F.active, p = me.ciws[0], M0 = A.simAt(16000, 4600, 0, v3()), dirTo = (bb) => { const [e, z] = at(16000, 4600, bb, 1400), Q = A.simAt(e, z, 10, v3()), d = Math.hypot(Q.x - M0.x, Q.y - M0.y, Q.z - M0.z); return { x: (Q.x - M0.x) / d, y: (Q.y - M0.y) / d, z: (Q.z - M0.z) / d }; };
    put(me, 16000, 4600, 0); put(vz, ...at(16000, 4600, 0, 700), 0); go(F, 0.5);
    p.eK = SHIP.CIWS.err * 1400 / SHIP.CIWS.errD;
    const c = { near: A.ciwsFriend(me, p, F, dirTo(10)), far: A.ciwsFriend(me, p, F, dirTo(35)), old: name(A.friendInLine(me, (() => { const D = dirTo(10); return { x: M0.x + D.x * 1400, y: M0.y + D.y * 1400, z: M0.z + D.z * 1400 }; })(), 15, 0, F)) }; // (old: the line to the missile, 15 m and her reach)
    return JSON.stringify({ a, a2, b, c, off }); })()`);
  t(`never through each other: a follower's missile with her lead 600 m ahead, 9° off her bow and ${o.off} m off the line to an enemy 28° off it: the line ${o.a.line || 'clear'}, the missile's way ${o.a.asm || 'clear'} (held); her lead 9° the other way: ${o.a2.line || 'clear'}, ${o.a2.asm || 'clear'}`,
    o.a.line === null && o.a.asm === 'olivar' && o.a2.line === null && o.a2.asm === null, o);
  t(`...an ally out of action (${o.b.fate}) but afloat on the line is in the way (${o.b.line}); your close-in gun holds for an ally 700 m off, 10° off its line to a missile (${o.c.near}; the old 15 m line: ${o.c.old || 'clear'}), and fires past one 35° off (${o.c.far})`,
    o.b.fate === 'action' && o.b.afloat && o.b.line === 'olivar' && o.c.near === true && o.c.far === false && o.c.old === null, o);
}

// 4h. [WP10b] No ship rams her own side's ship lying stopped (review: an Olivar steaming for zone B at 10 m/s rammed her
// side's Arley given up across her track, 57,940 of crash damage, keel segments 10.9 m into each other: a ship of her side
// was kept only the 40 m a column mate under way is). The enemy's Arley stopped 1 km east of zone B, broadside to the
// way there, -60, 0 and +40 m off it, her rudders shot away (adrift, then given up: out of action, afloat); their Olivar
// 2.5 km east of B heading west for it at 10 m/s, every other ship passive (verify2/adriftway2.js's set-up). And once
// with the Olivar 1.3 km off, so she meets the Arley still adrift. Each: no damage from her own side, the hulls never
// closer than 30 m (their keels' segments less their half beams within 150 m of both reaches, else the gap between
// those; [WP10b] S1: the reaches alone count a hull's half-length sideways, and an Olivar passing the Arley's end 62 m
// clear read 0 m: she now passes that close, where finish2 kept 170-230 m), and on for her zone past the Arley
{
  const o = J(`(() => { const out = [];
    const keel = (v) => { const B = v.bounds, c = v.com || { y: 0 }; return [v.toWorld(B.minX, c.y, 0), v.toWorld(B.maxX, c.y, 0), Math.max(Math.abs(B.minZ || 0), Math.abs(B.maxZ || 0))]; };
    const segD = (a0, a1, b0, b1) => { let best = Infinity; for (let i = 0; i <= 40; i++) { const t = i / 40, P = { x: a0.x + (a1.x - a0.x) * t, y: a0.y + (a1.y - a0.y) * t, z: a0.z + (a1.z - a0.z) * t }; const dx = b1.x - b0.x, dy = b1.y - b0.y, dz = b1.z - b0.z, L = dx * dx + dy * dy + dz * dz, u = Math.max(0, Math.min(1, ((P.x - b0.x) * dx + (P.y - b0.y) * dy + (P.z - b0.z) * dz) / L)); best = Math.min(best, Math.hypot(P.x - b0.x - dx * u, P.y - b0.y - dy * u, P.z - b0.z - dz * u)); } return best; };
    const sideOf = (o) => (o && o.ai && o.ai.nb ? o.ai.side : o && o._nb ? 0 : -1), dmg = Combat.damage;
    for (const [off, e0, secs] of [[-60, 23900, 170], [0, 23900, 170], [40, 23900, 170], [0, 23200, 105]]) {
      fresh(21); Math.random = mulberry32(21); var F = world(); Ship.practice({ F, money: 120000, design: null, seed: 21 }); go(F, 2); F.active.parts.forEach((p) => { p.hp = 1e9; });
      const put = (v, e, z, yaw, sp) => { v.placeOnSurface(EARTH, siteAngle(EARTH, e), 0, z, yaw); Ship.launch(v, { e, z, yaw }); const q = v.ai; q.path = null; q.wayTo = null; q.avoid = null; q.away = null;
        const Fw = qrot(v.q, v.sh.ax.x, v.sh.ax.y, v.sh.ax.z); v.vx = Fw.x * sp; v.vy = Fw.y * sp; v.vz = Fw.z * sp; };
      const E = ships(1), ar = E.find((v) => v.ai.key === 'arley'), ol = E.find((v) => v.ai.key === 'olivar');
      for (const v of ships()) if (v !== ar && v !== ol) v.ai.role = 'passive';
      for (const v of ships(0)) put(v, 16000, 6500 - 200 * ships(0).indexOf(v), 0, 0);
      put(ar, 22400, 3800 + off, Math.PI / 2, 0); put(ol, e0, 3800, Math.PI, 10);
      ar.parts.forEach((p) => { p.hp = 1e9; }); ol.parts.forEach((p) => { p.hp = 1e9; });
      F.breakParts(ar, ar.sh.rudders.slice());
      for (const v of [ar, ol]) { v.ai.tgt = null; v.ai.seen = false; }
      const r = { off, e0, hits: 0, gap: Infinity, at: null, state: null, states: new Set() };
      Combat.damage = function (v, p, amt, cause, sim, by) { if (by && v !== by && sideOf(v) >= 0 && sideOf(v) === sideOf(by)) r.hits++; return dmg.apply(this, arguments); };
      try {
        go(F, secs, (F, f) => { if (f % 6) return;
          let g = dist(ar, ol) - ar.reach - ol.reach;
          if (g < 150) { const A = keel(ar), O = keel(ol); g = segD(A[0], A[1], O[0], O[1]) - A[2] - O[2]; }
          if (g < r.gap) { r.gap = +g.toFixed(1); r.at = Math.round(F.time); r.state = ar.ai.state; }
          r.states.add(ol.ai.state); });
      } finally { Combat.damage = dmg; }
      out.push({ ...r, states: [...r.states], past: Math.round(ez(ar).e - ez(ol).e), goal: ol.ai.goal && ol.ai.goal.zone }); }
    return JSON.stringify(out); })()`);
  t(`no ship rams her own side's ship lying stopped: the enemy's Olivar steaming for zone B past their Arley stopped across her way (rudders shot away), ${o.map((r) => `${r.off} m off it (${r.e0 - 22400} m to go): ${r.hits} hits from her own side, ${r.gap} m between the hulls at the closest (${r.at} s, the Arley ${r.state}), ${r.past} m past her`).join('; ')}`,
    o.every((r) => r.hits === 0 && r.gap > 30 && r.past > 0 && r.goal === 'B' && r.states.includes('zone')) && o.slice(0, 3).every((r) => r.state === 'down') && o[3].state === 'adrift', o);
}

// 4i. [WP10b] finish2: nor one lying stopped right on her bow (review: in natural battles an Arley back at her start 240 m
// behind her side's Olivar given up went ahead at Flank, her helm 60° over, and rammed her at 10 m/s, 56,840 of damage
// each way; a Vizby steering round the Sound's shallows, whose helm overrides the room a hull gets, ran into another
// given up at 11 m/s). Her way is taken off for a hull lying stopped on her track ahead (S1: its keel line within her
// beam, its and NBATTLE.wayM m of her track): Slow, her helm hard over, and astern only while she can't turn clear in
// time (avoidShips' wayOf). (a) The enemy's Arley stopped, her bow on their Olivar given up 240 m off
// (centre to centre) and 0 or 30 m off her track, every other ship passive: no hits from her own side and the hulls
// more than 10 m apart (their keels within 150 m of both reaches, as 4h's), for two and a half minutes (the Olivar goes
// down in that time; her helm alone passed within 0.2-0.4 m of her). (b) A ship coming back takes a
// start whose way ahead is open: the Olivar given up 300 m ahead of the East pad's middle start, the Arley lost; she comes
// back at a start with no hull lying stopped within NBATTLE.wayL m ahead of her (of her reach, its own and 40 m)
{
  const o = J(`(() => { const out = [];
    const keel = (v) => { const B = v.bounds, c = v.com || { y: 0 }; return [v.toWorld(B.minX, c.y, 0), v.toWorld(B.maxX, c.y, 0), Math.max(Math.abs(B.minZ || 0), Math.abs(B.maxZ || 0))]; };
    const segD = (a0, a1, b0, b1) => { let best = Infinity; for (let i = 0; i <= 40; i++) { const t = i / 40, P = { x: a0.x + (a1.x - a0.x) * t, y: a0.y + (a1.y - a0.y) * t, z: a0.z + (a1.z - a0.z) * t }; const dx = b1.x - b0.x, dy = b1.y - b0.y, dz = b1.z - b0.z, L = dx * dx + dy * dy + dz * dz, u = Math.max(0, Math.min(1, ((P.x - b0.x) * dx + (P.y - b0.y) * dy + (P.z - b0.z) * dz) / L)); best = Math.min(best, Math.hypot(P.x - b0.x - dx * u, P.y - b0.y - dy * u, P.z - b0.z - dz * u)); } return best; };
    const sideOf = (o) => (o && o.ai && o.ai.nb ? o.ai.side : o && o._nb ? 0 : -1), dmg = Combat.damage;
    const put = (v, e, z, yaw) => { v.placeOnSurface(EARTH, siteAngle(EARTH, e), 0, z, yaw); Ship.launch(v, { e, z, yaw }); const q = v.ai; q.path = null; q.wayTo = null; q.avoid = null; q.away = null; };
    for (const lat of [0, 30]) {
      fresh(25); Math.random = mulberry32(25); var F = world(); Ship.practice({ F, money: 120000, design: null, seed: 25 }); go(F, 1); F.active.parts.forEach((p) => { p.hp = 1e9; });
      const E = ships(1), ar = E.find((v) => v.ai.key === 'arley'), ol = E.find((v) => v.ai.key === 'olivar');
      for (const v of ships()) if (v !== ar) v.ai.role = 'passive';
      put(ar, 23000, 4600, Math.PI); put(ol, 22760, 4600 + lat, Math.PI / 2); Ship.doom(ol, F, 'action');
      ar.parts.forEach((p) => { p.hp = 1e9; }); ol.parts.forEach((p) => { p.hp = 1e9; });
      const r = { lat, hits: 0, gap: Infinity, at: null, caps: new Set(), moved: 0 };
      Combat.damage = function (v, p, amt, cause, sim, by) { if (by && v !== by && sideOf(v) >= 0 && sideOf(v) === sideOf(by)) r.hits++; return dmg.apply(this, arguments); };
      const e0 = ez(ar);
      try {
        go(F, 150, (F, f) => { if (f % 6) return; if (ar.ai.way != null) r.caps.add(ar.ai.way);
          if (ol.wreck || ol.dead || !ol.afloat) return;
          let g = dist(ar, ol) - ar.reach - ol.reach;
          if (g < 150) { const A = keel(ar), O = keel(ol); g = segD(A[0], A[1], O[0], O[1]) - A[2] - O[2]; }
          if (g < r.gap) { r.gap = +g.toFixed(1); r.at = Math.round(F.time); } });
      } finally { Combat.damage = dmg; }
      const e1 = ez(ar); r.moved = Math.round(Math.hypot(e1.e - e0.e, e1.z - e0.z));
      out.push({ ...r, caps: [...r.caps].sort(), sunk: !!(ol.wreck || ol.dead), state: ar.ai.state }); }
    // (b) a start whose way ahead is open
    fresh(26); Math.random = mulberry32(26); var F = world(); Ship.practice({ F, money: 120000, design: null, seed: 26 }); go(F, 1);
    const B = Ship.battle, E = ships(1), ar = E.find((v) => v.ai.key === 'arley'), ol = E.find((v) => v.ai.key === 'olivar'), P0 = GroundMode.placement(B.arena, 1, 0, 'ship');
    for (const v of ships()) v.ai.role = 'passive';
    for (const v of E) if (v !== ol) put(v, 21000, 3000 + 300 * E.indexOf(v), 0);
    put(ol, P0.e + Math.cos(P0.yaw) * 300, P0.z + Math.sin(P0.yaw) * 300, Math.PI / 2); Ship.doom(ol, F, 'action');
    const had = new Set(Ship.aiShips); Ship.doom(ar, F, 'sunk', F.active);
    let nv = null; go(F, SHIP.NBATTLE.back + 3, () => { if (!nv) nv = Ship.aiShips.find((o) => !had.has(o)) || null; });
    let ahead = null;
    if (nv) { const P = ez(nv), Q = ez(ol), yaw = Math.PI, c = Math.cos(yaw), s = Math.sin(yaw), de = Q.e - P.e, dz = Q.z - P.z, room = nv.reach + ol.reach + SHIP.NBATTLE.gap; ahead = { along: Math.round(de * c + dz * s), lat: Math.round(Math.abs(dz * c - de * s)), room: Math.round(room) }; }
    return JSON.stringify({ a: out, b: { back: nv && nv.ai.key, ahead, slot0: [Math.round(P0.e), Math.round(P0.z)], at: nv && [Math.round(ez(nv).e), Math.round(ez(nv).z)] } }); })()`);
  t(`no ship rams her own side's ship lying stopped on her bow: the enemy's Arley stopped 240 m behind their Olivar given up, ${o.a.map((r) => `${r.lat} m off her track: ${r.hits} hits from her own side, ${r.gap} m between the hulls at the closest (${r.at} s), her telegraph held to ${r.caps.join(', ')}, ${r.moved} m under way, the Olivar ${r.sunk ? 'gone down' : 'still afloat'}`).join('; ')}`,
    o.a.every((r) => r.hits === 0 && r.gap > 10 && r.caps.length > 0 && r.sunk), o.a);
  t(`...a ship back at her side's start takes one whose way ahead is open: the ${o.b.back} at ${o.b.at} (the middle start ${o.b.slot0}, an Olivar given up 300 m ahead of it), that hulk ${o.b.ahead && `${o.b.ahead.along} m along her heading and ${o.b.ahead.lat} m off her track (room ${o.b.ahead.room} m)`}`,
    o.b.back === 'arley' && !!o.b.ahead && (o.b.ahead.lat >= o.b.ahead.room || o.b.ahead.along < -o.b.ahead.room || o.b.ahead.along > 700 + o.b.ahead.room), o.b);
}

// [WP10b] S1: a scene for 4j and 4k. Ships of the enemy's side only (the rest passive, parked in the Sound's north-west), the
// battle's orders held: the ship S.ram = [key, e, z, yaw°, m/s, goal zone] steaming for her goal, S.hulks = [[key, e, z, yaw°,
// how: 'adrift' (rudders shot away; never given up while it runs) | 'hold' (holding zone B)], ...] lying stopped. Each
// 1/10 s: hits from her own side, the hulls' gap (between their reaches, or within 150 m of them their keels' segments less
// their half beams), her helm's order past 20° either way swung over to the other side (reversals), her stopped hulls'
// offset (a.offS) swung over past 10°, her telegraph ahead <-> astern, s astern; when she is past them all (her centre her
// reach and 8 m beyond the far one along her way). S.swAt: at that many s her goal becomes zone S.goal2 (4m); S.lead: the
// hulk (its index) she follows in column (4n)
R(`var passScene = (S) => { const out = { hits: 0, gap: Infinity, helmRev: 0, offRev: 0, telRev: 0, astern: 0, past: null, rud: 0, rud0: 0 }, ad = SHIP.NBATTLE.adrift, dmg = Combat.damage;
  const keel = (v) => { const B = v.bounds, c = v.com || { y: 0 }; return [v.toWorld(B.minX, c.y, 0), v.toWorld(B.maxX, c.y, 0), Math.max(Math.abs(B.minZ || 0), Math.abs(B.maxZ || 0))]; };
  const segD = (a0, a1, b0, b1) => { let best = Infinity; for (let i = 0; i <= 40; i++) { const t = i / 40, P = { x: a0.x + (a1.x - a0.x) * t, y: a0.y + (a1.y - a0.y) * t, z: a0.z + (a1.z - a0.z) * t }; const dx = b1.x - b0.x, dy = b1.y - b0.y, dz = b1.z - b0.z, L = dx * dx + dy * dy + dz * dz, u = Math.max(0, Math.min(1, ((P.x - b0.x) * dx + (P.y - b0.y) * dy + (P.z - b0.z) * dz) / L)); best = Math.min(best, Math.hypot(P.x - b0.x - dx * u, P.y - b0.y - dy * u, P.z - b0.z - dz * u)); } return best; };
  const sideOf = (o) => (o && o.ai && o.ai.nb ? o.ai.side : o && o._nb ? 0 : -1), D = Math.PI / 180;
  try {
    SHIP.NBATTLE.adrift = 1e6;
    fresh(S.seed); Math.random = mulberry32(S.seed); var F = world(); Ship.practice({ F, money: 120000, design: null, seed: S.seed }); go(F, 2); F.active.parts.forEach((p) => { p.hp = 1e9; });
    const B = Ship.battle; B.ordT = 1e12;
    const put = (v, e, z, yaw, sp) => { v.placeOnSurface(EARTH, siteAngle(EARTH, e), 0, z, yaw); Ship.launch(v, { e, z, yaw }); const q = v.ai; if (q) { q.path = null; q.wayTo = null; q.avoid = null; q.away = null; q.lead = null; q.tgt = null; q.seen = false; }
      const Fw = qrot(v.q, v.sh.ax.x, v.sh.ax.y, v.sh.ax.z); v.vx = Fw.x * sp; v.vy = Fw.y * sp; v.vz = Fw.z * sp; v.parts.forEach((p) => { p.hp = 1e9; }); };
    const zone = (id) => { const z = B.obj.zones.find((q) => q.id === id); return { zone: z.id, e: z.e, z: z.z, r: z.r }; };
    const pool = ships(1).slice(), take = (k) => pool.splice(pool.findIndex((v) => v.ai.key === k), 1)[0];
    const v = take(S.ram[0]), H = S.hulks.map((h) => take(h[0])), all = [v, ...H];
    let k = 0; for (const o of ships()) if (!all.includes(o)) { o.ai.role = 'passive'; o.ai.lead = null; put(o, 14700 + 260 * k, 6850 - (k % 2) * 140, 0, 0); k++; }
    put(F.active, 14700, 2700, 0, 0);
    put(v, S.ram[1], S.ram[2], S.ram[3] * D, S.ram[4]); v.ai.goal = zone(S.ram[5]); v.ai.hold = false;
    S.hulks.forEach((h, i) => { const o = H[i]; put(o, h[1], h[2], h[3] * D, 0); if (h[4] === 'adrift') F.breakParts(o, o.sh.rudders.slice()); else { o.ai.goal = zone(h[5]); o.ai.hold = false; } });
    if (S.lead != null) v.ai.lead = H[S.lead];
    const hz = S.hulks.filter((h) => h[4] === 'hold').map((h) => B.obj.zones.find((q) => q.id === h[5])), E0 = S.ram[1], far = Math.min(...S.hulks.map((h) => h[1]));
    out.rud0 = v.sh.rudders.length;
    Combat.damage = function (o, p, amt, cause, sim, by) { if (by && o !== by && sideOf(o) >= 0 && sideOf(o) === sideOf(by)) out.hits++; return dmg.apply(this, arguments); };
    let hs = 0, os = 0, ts = 0;
    const t0 = F.time;
    go(F, S.secs, (F, f) => { for (const z of hz) z.p = 0; if (S.swAt != null && !out.sw && F.time - t0 >= S.swAt) { out.sw = true; v.ai.goal = zone(S.goal2); } if (f % 6) return;
      for (const o of H) { let g = dist(v, o) - v.reach - o.reach; if (g < 150) { const A = keel(v), Q = keel(o); g = segD(A[0], A[1], Q[0], Q[1]) - A[2] - Q[2]; } if (g < out.gap) out.gap = +g.toFixed(1); }
      const r = v.sh.rud || 0, rs = Math.abs(r) > 20 ? Math.sign(r) : 0; if (rs && hs && rs !== hs) out.helmRev++; if (rs) hs = rs;
      const w = v.ai.offS || 0, ws = Math.abs(w) > 10 * D ? Math.sign(w) : 0; if (ws && os && ws !== os) out.offRev++; if (ws) os = ws;
      const s = Math.sign(v.sh.tel); if (s && ts && s !== ts) out.telRev++; if (s) ts = s; if (s < 0) out.astern += 0.1;
      if (out.past == null && ez(v).e < far - v.reach - 8) out.past = +(F.time - t0).toFixed(1); });
    out.rud = v.sh.rudders.filter((p) => !p.broken && v.byId.has(p.id)).length; out.astern = Math.round(out.astern);
  } finally { Combat.damage = dmg; SHIP.NBATTLE.adrift = ad; }
  return out; };`);

// 4j. [WP10b] S1: a hull lying stopped dead ahead: she picks the side she passes it on once and keeps it, her helm never
// swinging hard over one way and then the other (review: finish2 turned her from the side of her bow the hull's centre lay
// on; dead ahead the first metre her turn's kick put her across flipped it: an Arley at 15 m/s, the offset -24°, +26°, -30°
// in 7 s, her helm full over each way, both rudders torn off before the steering gear held them, adrift, given up). An
// Arley at 15 m/s for zone A (Flank) with her side's Olivar adrift across her track 1.8 km ahead (on it, and 10 m off it);
// an Olivar at 12 m/s for zone A with her side's Arley holding zone B across her track 1.5 km ahead: no helm order swung
// past 20° to the other side, the offset never swung over, both rudders aboard, no hits from her own side, the hulls well
// apart, past within 160 s
{
  const o = J(`(() => JSON.stringify([
    passScene({ seed: 21, secs: 160, ram: ['arley', 24200, 3800, 180, 15, 'A'], hulks: [['olivar', 22400, 3800, 90, 'adrift']] }),
    passScene({ seed: 21, secs: 160, ram: ['arley', 24200, 3800, 180, 15, 'A'], hulks: [['olivar', 22400, 3810, 90, 'adrift']] }),
    passScene({ seed: 21, secs: 160, ram: ['olivar', 22900, 3800, 180, 12, 'A'], hulks: [['arley', 21400, 3800, 90, 'hold', 'B']] })]))()`);
  const who = ['the Arley, the Olivar adrift on her track', '...10 m off it', 'the Olivar, the Arley holding zone B'];
  t(`a hull lying stopped dead ahead: she picks a side and keeps it, ${o.map((r, i) => `${who[i]}: her helm swung over ${r.helmRev} times, the offset ${r.offRev}, rudders ${r.rud}/${r.rud0}, ${r.hits} hits, ${r.gap} m between the hulls, past at ${r.past} s`).join('; ')}`,
    o.every((r) => r.helmRev === 0 && r.offRev === 0 && r.rud === r.rud0 && r.hits === 0 && r.gap > 30 && r.past != null && r.past < 160), o);
}

// 4k. [WP10b] S1: held only by a hull whose keel line lies on her track, and past it under helm (review: finish2's way cap
// counted a hull lying stopped on her track while its centre was within both reaches and 40 m of it, and backed her within
// 20 s or 60 m of those: between two hulks 300 m apart she shuttled ahead and astern for minutes and never got through,
// and from rest 280 m behind one across her track she was past only after 263 s, six times ahead and astern). (a) An
// Olivar at 11 m/s for zone B, her side's Arley and Vizby adrift lying along her way 150 m either side of it 600 m ahead:
// through within 120 s, no telegraph reversal; (b) the Olivar at rest 280 m behind the Arley adrift across her track: past
// within 90 s (Slow, her helm hard over, then on her way), at most one reversal, the hulls apart
{
  const o = J(`(() => JSON.stringify([
    passScene({ seed: 21, secs: 120, ram: ['olivar', 23000, 3800, 180, 11, 'B'], hulks: [['arley', 22400, 3650, 0, 'adrift'], ['vizby', 22400, 3950, 0, 'adrift']] }),
    passScene({ seed: 21, secs: 90, ram: ['olivar', 22700, 3800, 180, 0, 'B'], hulks: [['arley', 22420, 3800, 90, 'adrift']] })]))()`);
  t(`between two hulks 300 m apart she goes through: past at ${o[0].past} s, ${o[0].telRev} telegraph reversals (${o[0].astern} s astern), ${o[0].gap} m from the nearer, ${o[0].hits} hits`,
    o[0].past != null && o[0].past <= 120 && o[0].telRev === 0 && o[0].gap > 50 && o[0].hits === 0, o[0]);
  t(`...from rest 280 m behind a hulk across her track: past at ${o[1].past} s, ${o[1].telRev} telegraph reversals (${o[1].astern} s astern), ${o[1].gap} m between the hulls, ${o[1].hits} hits`,
    o[1].past != null && o[1].past <= 90 && o[1].telRev <= 1 && o[1].gap > 10 && o[1].hits === 0, o[1]);
}

// 4l. [WP10b] S1: her guns hold their fire while a ship of her side lies on the line to the point they are laid on, not
// only on the line to her target (review: the fall of shot walks that point up to a quarter of the range off the target,
// and in a seeded $120k battle a Vizby's salvoes, walked across her side's Olivar 150 m off the line to their target 600 m
// out, struck her five times). Your Vizby 2.6 km from an enemy, her Olivar 700 m out and 160 m off the line to it (outside
// the line's ffW + 1 % of the range and her reach), the fall of shot's correction held on the line through the Olivar
// (three quarters of the range out): no round fired, none on her; with no correction she fires at her target. Struck: the
// Olivar's lastHitBy (a shell's hit on a ship never passes through Combat.damage)
{
  const run = (towards) => J(`(() => { fresh(18); var F = world(); Ship.practice({ F, money: 120000, design: null, seed: 5 }); go(F, 2); F.active.parts.forEach((p) => { p.hp = 1e9; });
    const put = (v, P) => { v.placeOnSurface(EARTH, siteAngle(EARTH, P.e), 0, P.z, P.yaw); Ship.launch(v, P); };
    const vz = ships(0).find((v) => v.ai.key === 'vizby'), ol = ships(0).find((v) => v.ai.key === 'olivar'), en = ships(1)[0];
    for (const v of ships()) if (v !== vz) v.ai.role = 'passive';
    put(vz, { e: 17000, z: 4600, yaw: 0 }); put(ol, { e: 17700, z: 4760, yaw: 0 }); put(en, { e: 19600, z: 4600, yaw: Math.PI });
    for (const v of [vz, ol, en]) v.parts.forEach((p) => { p.hp = 1e9; });
    const a = vz.ai, seen = new Set(), D = dist(en, vz), w = SHIP.AI.ffW + 0.01 * D, A = Ship._ai;
    let shells = 0, struck = 0, lh = null, line = null, laid = null;
    go(F, 10, (F, f) => { a.gt = en; a.gk = 'sea'; a.tgt = en; a.seen = true; a.lead = null; a.corrFor = en;
      if (${towards}) { const dx = ol.x - vz.x, dy = ol.y - vz.y, dz = ol.z - vz.z, l = Math.hypot(dx, dy, dz), k = 0.75 * D / l; a.corr.x = vz.x + dx * k - en.x; a.corr.y = vz.y + dy * k - en.y; a.corr.z = vz.z + dz * k - en.z; }
      else a.corr.x = a.corr.y = a.corr.z = 0;
      for (const s of Combat.S.shots) if (s.owner === vz && !seen.has(s)) { seen.add(s); shells++; }
      if (ol.lastHitBy === vz && ol.lastHitAt !== lh) { lh = ol.lastHitAt; struck++; }
      if (f === 300) { line = A.friendInLine(vz, en, w, 300, F) === ol; laid = A.friendInLine(vz, a.P, w, 300, F) === ol; } });
    return JSON.stringify({ shells, struck, line, laid }); })()`);
  const o = [run(true), run(false)];
  t(`her guns hold their fire while her own side lies on the line they are laid on: her Olivar 160 m off the line to the target (on it: ${o[0].line}), on the line to her guns' point (${o[0].laid}): ${o[0].shells} rounds fired, ${o[0].struck} on the Olivar; her guns laid on the target: ${o[1].shells} rounds, ${o[1].struck} on her`,
    !o[0].line && o[0].laid && o[0].shells === 0 && o[0].struck === 0 && !o[1].laid && o[1].shells > 0 && o[1].struck === 0, o);
}

// 4m. [WP10b] S1: never across a hull lying stopped from the side her bow is on (review: in a seeded $120k battle an allied
// Vizby steering 55° to starboard of your ship stopped on her way had her course swing 45° to port, a torpedo's track
// combed and back in column; the side nearer her new course was the hull's far one, and her helm put her bow onto your
// stern at 10 m/s, 9,211 of damage each way, twice). A Vizby at 11 m/s for zone A, her side's Arley adrift along her way
// 60 m to port of her track 900 m ahead; her goal turned to zone C (43° to port) 35, 40 and 45 s on, the Arley's near end
// 410, 340 and 280 m ahead: no hits, never astern, the offset never swung over, the hulls well apart
{
  const o = J(`(() => JSON.stringify([35, 40, 45].map((sw) => passScene({ seed: 21, secs: 100, ram: ['vizby', 21700, 3800, 180, 11, 'A'], hulks: [['arley', 20800, 3860, 0, 'adrift']], swAt: sw, goal2: 'C' }))))()`);
  t(`her course swung across a hull lying stopped: she keeps to the side her bow is on, ${o.map((r, i) => `turned for C ${35 + 5 * i} s on: ${r.hits} hits, ${r.gap} m between the hulls, ${r.astern} s astern, the offset swung over ${r.offRev} times`).join('; ')}`,
    o.every((r) => r.sw && r.hits === 0 && r.gap > 30 && r.astern === 0 && r.telRev === 0 && r.offRev === 0), o);
}

// 4n. [WP10b] S1: a ship whose helm stops her engines while she is still under way toward a hull lying stopped on her
// track backs her way off, Slow astern, rather than coast onto it with her helm over (review: an allied Vizby in column,
// her engines stopped as she closed on her lead, coasted at 7 m/s onto your ship's quarter: a ship with her engines
// stopped answers her helm little, and one on waterjets not at all). A ship at 7 m/s in column astern of her lead lying
// stopped on its track (adrift): a Vizby 300 m astern of an Arley and 30 m off its track, an Arley 400 m astern of a Vizby
// on it. No hits, the hulls over 15 m apart (on a526494, coasting: 3.4 m and 0.7 m)
{
  const o = J(`(() => JSON.stringify([
    passScene({ seed: 21, secs: 120, ram: ['vizby', 21700, 3770, 180, 7, 'A'], hulks: [['arley', 21400, 3800, 180, 'adrift']], lead: 0 }),
    passScene({ seed: 21, secs: 120, ram: ['arley', 21800, 3800, 180, 7, 'A'], hulks: [['vizby', 21400, 3800, 180, 'adrift']], lead: 0 })]))()`);
  t(`a ship whose helm stops her engines short of a hull lying stopped on her way backs her way off: ${o.map((r, i) => `${['a Vizby 300 m astern of her lead', 'an Arley 400 m astern of hers'][i]}: ${r.hits} hits, ${r.gap} m between the hulls, ${r.astern} s astern`).join('; ')}`,
    o.every((r) => r.hits === 0 && r.gap > 15), o);
}

// 4o. [WP10b] S1: when the side she passes a hull lying stopped on changes, her ordered heading starts from her bow and
// never sweeps back across the hull (review: in the seeded $120k battle, seed 21, an allied Vizby picked starboard of your
// ship stopped ahead, backed while her column slowed, her heading drifted to port across your hull's middle, her side
// switched to port, and the offset ran back from +74° at 8°/s: she was ordered 116° to starboard of her bow, across your
// ship, for 20 s, went astern too late and lay against your side for two minutes). As there at 618 s: a Vizby heading 226°
// at 6 m/s for zone A (270°), her side's Arley adrift on her starboard bow (its ends 174 m ahead 51 m off and 334 m ahead 18
// m off), her side starboard with its offset at +74°. One helm: the side port, her ordered heading within 10° of her bow;
// 40 s on: never ordered over 70° off her bow, the hulls over 30 m apart, never astern, no hits
{
  const o = J(`(() => { const D = Math.PI / 180, out = {}, ad = SHIP.NBATTLE.adrift, dmg = Combat.damage;
    const keel = (v) => { const B = v.bounds, c = v.com || { y: 0 }; return [v.toWorld(B.minX, c.y, 0), v.toWorld(B.maxX, c.y, 0), Math.max(Math.abs(B.minZ || 0), Math.abs(B.maxZ || 0))]; };
    const segD = (a0, a1, b0, b1) => { let best = Infinity; for (let i = 0; i <= 40; i++) { const t = i / 40, P = { x: a0.x + (a1.x - a0.x) * t, y: a0.y + (a1.y - a0.y) * t, z: a0.z + (a1.z - a0.z) * t }; const dx = b1.x - b0.x, dy = b1.y - b0.y, dz = b1.z - b0.z, L = dx * dx + dy * dy + dz * dz, u = Math.max(0, Math.min(1, ((P.x - b0.x) * dx + (P.y - b0.y) * dy + (P.z - b0.z) * dz) / L)); best = Math.min(best, Math.hypot(P.x - b0.x - dx * u, P.y - b0.y - dy * u, P.z - b0.z - dz * u)); } return best; };
    const sideOf = (q) => (q && q.ai && q.ai.nb ? q.ai.side : q && q._nb ? 0 : -1);
    try {
      SHIP.NBATTLE.adrift = 1e6;
      fresh(21); Math.random = mulberry32(21); var F = world(); Ship.practice({ F, money: 120000, design: null, seed: 21 }); go(F, 2); F.active.parts.forEach((p) => { p.hp = 1e9; });
      const B = Ship.battle; B.ordT = 1e12;
      const put = (v, e, z, yaw, sp) => { v.placeOnSurface(EARTH, siteAngle(EARTH, e), 0, z, yaw); Ship.launch(v, { e, z, yaw }); const q = v.ai; if (q) { q.path = null; q.wayTo = null; q.avoid = null; q.away = null; q.lead = null; q.tgt = null; q.seen = false; }
        const Fw = qrot(v.q, v.sh.ax.x, v.sh.ax.y, v.sh.ax.z); v.vx = Fw.x * sp; v.vy = Fw.y * sp; v.vz = Fw.z * sp; v.parts.forEach((p) => { p.hp = 1e9; }); };
      const zone = (id) => { const z = B.obj.zones.find((q) => q.id === id); return { zone: z.id, e: z.e, z: z.z, r: z.r }; };
      const pool = ships(1).slice(), take = (k) => pool.splice(pool.findIndex((v) => v.ai.key === k), 1)[0], v = take('vizby'), h = take('arley');
      let k = 0; for (const q of ships()) if (q !== v && q !== h) { q.ai.role = 'passive'; q.ai.lead = null; put(q, 14700 + 260 * k, 6850 - (k % 2) * 140, 0, 0); k++; }
      put(F.active, 14700, 2700, 0, 0);
      put(h, 20793, 3952, -124 * D, 0); F.breakParts(h, h.sh.rudders.slice());
      v.ai.role = 'passive'; go(F, 1, () => { put(v, 21000, 3800, -136 * D, 6); }); // (the Arley's helm finds herself adrift)
      const a = v.ai, S = v.sh; a.role = 'fight'; a.goal = zone('A'); a.hold = false;
      a.stSide = 1; a.stEdge = 6 * D; a.offS = 74 * D; a.offSAt = F.time; a.way = null; a.wayA = false;
      Ship._ai.helm(v, F, F.time);
      out.side = a.stSide; out.off = Math.round(wrapAngle(S.hold - Ship.heading(v, S)) / D);
      let gap = Infinity, hits = 0, maxOff = 0, astern = 0;
      Combat.damage = function (q, p, amt, cause, sim, by) { if (by && q !== by && sideOf(q) >= 0 && sideOf(q) === sideOf(by)) hits++; return dmg.apply(this, arguments); };
      go(F, 40, (F, f) => { if (f % 6) return; const A = keel(v), Q = keel(h); gap = Math.min(gap, segD(A[0], A[1], Q[0], Q[1]) - A[2] - Q[2]);
        maxOff = Math.max(maxOff, Math.abs(wrapAngle(S.hold - Ship.heading(v, S)))); if (S.tel < 0) astern += 0.1; });
      Object.assign(out, { gap: +gap.toFixed(1), hits, maxOff: Math.round(maxOff / D), astern: Math.round(astern) });
    } finally { Combat.damage = dmg; SHIP.NBATTLE.adrift = ad; }
    return JSON.stringify(out); })()`);
  t(`her side changed: her ordered heading starts from her bow (side ${o.side}, ${o.off}° off her bow), never sweeping back across the hull (at most ${o.maxOff}° off her bow in 40 s), ${o.gap} m between the hulls, ${o.astern} s astern, ${o.hits} hits`,
    o.side === -1 && Math.abs(o.off) <= 10 && o.maxOff <= 70 && o.gap > 30 && o.astern === 0 && o.hits === 0, o);
}

// 4p. [WP10b] S1: a wreck standing within her draft (and NBATTLE.shoal m) of the surface is met as a hull lying stopped; one
// deep under her is passed over (review: in a seeded $75k battle a Vizby given up settled on an 18.7 m bed by the bow, her
// stern 11 m out of the water, and her side's Osca ran into her at 15.8 m/s: wrecks were passed over as if deep). An
// Olivar at 12 m/s for zone A, her side's Arley 1.8 km ahead across her track made a wreck where she floats, then 40 m
// down: no hits, past it; afloat, the hulls over 30 m apart; deep, her stopped-hull offset never set
{
  const run = (deep) => J(`(() => { const D = Math.PI / 180, out = {}, ad = SHIP.NBATTLE.adrift, dmg = Combat.damage;
    const keel = (v) => { const B = v.bounds, c = v.com || { y: 0 }; return [v.toWorld(B.minX, c.y, 0), v.toWorld(B.maxX, c.y, 0), Math.max(Math.abs(B.minZ || 0), Math.abs(B.maxZ || 0))]; };
    const segD = (a0, a1, b0, b1) => { let best = Infinity; for (let i = 0; i <= 40; i++) { const t = i / 40, P = { x: a0.x + (a1.x - a0.x) * t, y: a0.y + (a1.y - a0.y) * t, z: a0.z + (a1.z - a0.z) * t }; const dx = b1.x - b0.x, dy = b1.y - b0.y, dz = b1.z - b0.z, L = dx * dx + dy * dy + dz * dz, u = Math.max(0, Math.min(1, ((P.x - b0.x) * dx + (P.y - b0.y) * dy + (P.z - b0.z) * dz) / L)); best = Math.min(best, Math.hypot(P.x - b0.x - dx * u, P.y - b0.y - dy * u, P.z - b0.z - dz * u)); } return best; };
    const sideOf = (q) => (q && q.ai && q.ai.nb ? q.ai.side : q && q._nb ? 0 : -1);
    try {
      SHIP.NBATTLE.adrift = 1e6;
      fresh(21); Math.random = mulberry32(21); var F = world(); Ship.practice({ F, money: 120000, design: null, seed: 21 }); go(F, 2); F.active.parts.forEach((p) => { p.hp = 1e9; });
      const B = Ship.battle; B.ordT = 1e12;
      const put = (v, e, z, yaw, sp) => { v.placeOnSurface(EARTH, siteAngle(EARTH, e), 0, z, yaw); Ship.launch(v, { e, z, yaw }); const q = v.ai; if (q) { q.path = null; q.wayTo = null; q.avoid = null; q.away = null; q.lead = null; q.tgt = null; q.seen = false; }
        const Fw = qrot(v.q, v.sh.ax.x, v.sh.ax.y, v.sh.ax.z); v.vx = Fw.x * sp; v.vy = Fw.y * sp; v.vz = Fw.z * sp; v.parts.forEach((p) => { p.hp = 1e9; }); };
      const zone = (id) => { const z = B.obj.zones.find((q) => q.id === id); return { zone: z.id, e: z.e, z: z.z, r: z.r }; };
      const pool = ships(1).slice(), take = (k) => pool.splice(pool.findIndex((v) => v.ai.key === k), 1)[0], v = take('olivar'), h = take('arley');
      let k = 0; for (const q of ships()) if (q !== v && q !== h) { q.ai.role = 'passive'; q.ai.lead = null; put(q, 14700 + 260 * k, 6850 - (k % 2) * 140, 0, 0); k++; }
      put(F.active, 14700, 2700, 0, 0);
      put(h, 22400, 3800, 90 * D, 0); Ship.doom(h, F, 'action'); h.wreck = true; h.wreckAt = F.time; h.vx = h.vy = h.vz = 0; // (frozen where she floats)
      if (${deep}) { const r = Math.hypot(h.x, h.y, h.z), f = (r - 40) / r; h.x *= f; h.y *= f; h.z *= f; }
      put(v, 24200, 3800, 180 * D, 12); v.ai.goal = zone('A'); v.ai.hold = false;
      let gap = Infinity, hits = 0, maxOff = 0, past = null; const t0 = F.time;
      Combat.damage = function (q, p, amt, cause, sim, by) { if (by && q !== by && sideOf(q) >= 0 && sideOf(q) === sideOf(by)) hits++; return dmg.apply(this, arguments); };
      go(F, 170, (F, f) => { if (f % 6) return; const A = keel(v), Q = keel(h); gap = Math.min(gap, segD(A[0], A[1], Q[0], Q[1]) - A[2] - Q[2]); maxOff = Math.max(maxOff, Math.abs(v.ai.offS || 0));
        if (past == null && ez(v).e < 22400 - v.reach - 8) past = +(F.time - t0).toFixed(1); });
      Object.assign(out, { top: h.wTop != null ? Math.round(h.wTop) : null, gap: +gap.toFixed(1), hits, maxOff: Math.round(maxOff / D), past });
    } finally { Combat.damage = dmg; SHIP.NBATTLE.adrift = ad; }
    return JSON.stringify(out); })()`);
  const o = [run(false), run(true)];
  t(`a wreck standing near the surface is met as a hull lying stopped (its top ${o[0].top} m: ${o[0].hits} hits, ${o[0].gap} m between the hulls, past at ${o[0].past} s); one 40 m down is passed over (top ${o[1].top} m: her offset ${o[1].maxOff}°, ${o[1].hits} hits, past at ${o[1].past} s)`,
    o[0].hits === 0 && o[0].gap > 30 && o[0].past != null && o[1].hits === 0 && o[1].maxOff === 0 && o[1].top < -10 && o[1].past != null, o);
}

// 4q. [WP10b] final: from rest close behind a hull lying stopped across her bow she backs at most once and gets round it
// on one side (review: an Arley from rest 240 m behind an Olivar adrift across her bow, her course to zone B 20-25° off
// her bow, went ahead and astern six times in five minutes, 113 s astern, her side flipping: wayOf held her unable to
// turn for the whole turn to her course though 8° cleared the hulk's near end, she backed only until that turn fitted,
// and stopOff picked her side afresh each time her course came clear). An Arley from rest 240 m behind her side's Olivar
// adrift across her bow, an Olivar 240 m behind her side's Arley: no hits, the hulls apart, at most two telegraph
// reversals (astern once), past within three minutes (on 759159b: 6 and 4 reversals, past at 291 and 252 s)
{
  const o = J(`(() => JSON.stringify([
    passScene({ seed: 21, secs: 170, ram: ['arley', 23000, 4400, 180, 0, 'B'], hulks: [['olivar', 22760, 4400, 90, 'adrift']] }),
    passScene({ seed: 21, secs: 190, ram: ['olivar', 23000, 4400, 180, 0, 'B'], hulks: [['arley', 22760, 4400, 90, 'adrift']] })]))()`);
  const who = ['the Arley 240 m behind an Olivar', 'the Olivar 240 m behind an Arley'];
  t(`from rest close behind a hull lying stopped across her bow she backs once at most and gets round: ${o.map((r, i) => `${who[i]}: ${r.telRev} telegraph reversals (${r.astern} s astern), past at ${r.past} s, ${r.gap} m between the hulls, ${r.hits} hits`).join('; ')}`,
    o.every((r) => r.hits === 0 && r.gap > 10 && r.telRev <= 2 && r.past != null && r.past < 180), o);
}

// 4r. [WP10b] final: a ship following her column at speed never runs onto your ship lying stopped across her way (review:
// an allied Vizby on waterjets in column at 10 m/s, her lead Olivar 7 m/s ahead, your Arley stopped across her way 370 m
// ahead: her way capped at Slow she still made 7-8 m/s and turned at 2-3°/s, a circle three times the one wayOf allowed
// her length; she went astern 85 m off, too late, and struck you at 2.3 m/s, 2,590 of damage each way; 24 of 44 such
// runs struck, every one at 12 m/s). Now her way comes off while she can still stop short of it, unless she is turning
// clear of it at her own rate (lateFor). The Vizby at 10 and 12 m/s, your ship 370 m ahead 50 m off her track: no hits,
// the hulls apart
R(`var colRam = (S) => { const out = { hits: 0, gap: Infinity, astern: 0 }, dmg = Combat.damage, D = Math.PI / 180;
  const keel = (v) => { const B = v.bounds, c = v.com || { y: 0 }; return [v.toWorld(B.minX, c.y, 0), v.toWorld(B.maxX, c.y, 0), Math.max(Math.abs(B.minZ || 0), Math.abs(B.maxZ || 0))]; };
  const segD = (a0, a1, b0, b1) => { let best = Infinity; for (let i = 0; i <= 40; i++) { const t = i / 40, P = { x: a0.x + (a1.x - a0.x) * t, y: a0.y + (a1.y - a0.y) * t, z: a0.z + (a1.z - a0.z) * t }; const dx = b1.x - b0.x, dy = b1.y - b0.y, dz = b1.z - b0.z, L = dx * dx + dy * dy + dz * dz, u = Math.max(0, Math.min(1, ((P.x - b0.x) * dx + (P.y - b0.y) * dy + (P.z - b0.z) * dz) / L)); best = Math.min(best, Math.hypot(P.x - b0.x - dx * u, P.y - b0.y - dy * u, P.z - b0.z - dz * u)); } return best; };
  const sideOf = (o) => (o && o.ai && o.ai.nb ? o.ai.side : o && o._nb ? 0 : -1), ad = SHIP.NBATTLE.adrift;
  try {
    SHIP.NBATTLE.adrift = 1e6;
    fresh(21); Math.random = mulberry32(21); var F = world(); Ship.practice({ F, money: 120000, design: null, seed: 21 }); go(F, 2); F.active.parts.forEach((p) => { p.hp = 1e9; });
    const B = Ship.battle; B.ordT = 1e12;
    const put = (v, e, z, yaw, sp) => { v.placeOnSurface(EARTH, siteAngle(EARTH, e), 0, z, yaw); Ship.launch(v, { e, z, yaw }); const q = v.ai; if (q) { q.path = null; q.wayTo = null; q.avoid = null; q.away = null; q.lead = null; q.tgt = null; q.seen = false; }
      const Fw = qrot(v.q, v.sh.ax.x, v.sh.ax.y, v.sh.ax.z); v.vx = Fw.x * sp; v.vy = Fw.y * sp; v.vz = Fw.z * sp; v.parts.forEach((p) => { p.hp = 1e9; }); };
    const zone = (id) => { const z = B.obj.zones.find((q) => q.id === id); return { zone: z.id, e: z.e, z: z.z, r: z.r }; };
    const pool = ships(0).slice(), take = (k) => pool.splice(pool.findIndex((v) => v.ai.key === k), 1)[0], v = take('vizby'), L = take('olivar'), me = F.active;
    let k = 0; for (const o of ships()) if (o !== v && o !== L) { o.ai.role = 'passive'; o.ai.lead = null; put(o, 14700 + 260 * k, 6850 - (k % 2) * 140, 0, 0); k++; }
    put(L, 16800, 4650, -5 * D, 7); L.ai.goal = zone('C'); L.ai.hold = false;
    put(v, 16150, 4530, -5 * D, S.v); v.ai.goal = zone('C'); v.ai.hold = false; v.ai.lead = L;
    put(me, S.e, S.z, 90 * D, 0);
    Combat.damage = function (o, p, amt, cause, sim, by) { if (by && o !== by && sideOf(o) >= 0 && sideOf(o) === sideOf(by)) out.hits++; return dmg.apply(this, arguments); };
    go(F, S.secs, (F, f) => { me.sh.tel = 0; me.throttle = 0; if (f % 6) return; const A = keel(v), Q = keel(me); out.gap = Math.min(out.gap, +(segD(A[0], A[1], Q[0], Q[1]) - A[2] - Q[2]).toFixed(1)); if (v.sh.tel < 0) out.astern += 0.1; });
    out.astern = Math.round(out.astern);
  } finally { Combat.damage = dmg; SHIP.NBATTLE.adrift = ad; }
  return out; };`);
{
  const o = J(`JSON.stringify([colRam({ v: 10, e: 16520, z: 4580, secs: 80 }), colRam({ v: 12, e: 16500, z: 4570, secs: 80 })])`);
  t(`a ship following her column at speed never runs onto your ship stopped across her way: a Vizby at ${[10, 12].map((s, i) => `${s} m/s: ${o[i].hits} hits, ${o[i].gap} m between the hulls, ${o[i].astern} s astern`).join('; ')}`,
    o.every((r) => r.hits === 0 && r.gap > 10), o);
}

// 4s. [WP10b] fin-r-1: from rest close behind a hull lying stopped across her bow, her course clear past one end of it,
// she goes round that end (review: d50a717 picked the end nearer her bow, the far one from her course, an edge that grew
// past the 90° her helm is given as she closed: an Olivar 200-260 m behind an Arley adrift, her course to zone B 29-37°
// off her bow, went ahead and astern seven times, 143-155 s astern, never past in 300 s; on 759159b she was past at
// 68-72 s, never astern). The Olivar from rest 260 m behind her side's Arley adrift across her bow, 240 m behind it 100 m
// further north, and 200 m behind it there: no hits, the hulls apart, at most two telegraph reversals, past within two
// minutes
{
  const o = J(`(() => JSON.stringify([
    passScene({ seed: 21, secs: 120, ram: ['olivar', 23000, 5000, 180, 0, 'B'], hulks: [['arley', 22740, 5000, 90, 'adrift']] }),
    passScene({ seed: 21, secs: 120, ram: ['olivar', 23000, 5100, 180, 0, 'B'], hulks: [['arley', 22760, 5100, 90, 'adrift']] }),
    passScene({ seed: 21, secs: 120, ram: ['olivar', 23000, 5100, 180, 0, 'B'], hulks: [['arley', 22800, 5100, 90, 'adrift']] })]))()`);
  const who = ['the Olivar 260 m behind an Arley', '...240 m behind it 100 m north', '...200 m behind it'];
  t(`from rest behind a hull lying stopped, her course clear past one end, she goes round that end: ${o.map((r, i) => `${who[i]}: ${r.telRev} telegraph reversals (${r.astern} s astern), past at ${r.past} s, ${r.gap} m between the hulls, ${r.hits} hits`).join('; ')}`,
    o.every((r) => r.hits === 0 && r.gap > 10 && r.telRev <= 2 && r.past != null && r.past < 120), o);
}

// 4t. [WP10b] fin-r-2: under way, her course clear of a hull lying stopped across her bow, she steers for her course and
// passes it without going astern (review: on d50a717 lateFor called her late on its first call, before it had measured
// her turn, and she went Half astern at once at 10 m/s, then went round the hull's far end: an Olivar at 10 m/s, her
// course 45° off her bow and 200 m clear of the hull 400 m ahead, went ahead and astern 10-12 times, 114 s astern, never
// past in 200 s; 759159b passed at 43 s without slowing; still called late within her stopping distance till her turn had
// shown, she went astern for 5-15 s with the hull lying obliquely). The Olivar at 10 m/s, her bow on her side's Arley
// adrift 400 m ahead, her course to zone B 45° to port of her bow with the Arley across it, and 45° to starboard; and 30°
// either way with the Arley lying obliquely: never astern, no hits, the hulls apart, past within a minute
{
  const o = J(`(() => JSON.stringify([
    passScene({ seed: 21, secs: 60, ram: ['olivar', 23000, 3800, -225, 10, 'B'], hulks: [['arley', 22717, 3517, 90, 'adrift']] }),
    passScene({ seed: 21, secs: 60, ram: ['olivar', 23000, 3800, -135, 10, 'B'], hulks: [['arley', 22717, 4083, 90, 'adrift']] }),
    passScene({ seed: 21, secs: 60, ram: ['olivar', 23000, 3800, -210, 10, 'B'], hulks: [['arley', 22654, 3600, 0, 'adrift']] }),
    passScene({ seed: 21, secs: 60, ram: ['olivar', 23000, 3800, -150, 10, 'B'], hulks: [['arley', 22654, 4000, 0, 'adrift']] })]))()`);
  const who = ['her course 45° to port of her bow', '...to starboard', '30° to port, the hull oblique', '...to starboard'];
  t(`under way, her course clear of a hull lying stopped on her bow, she steers for it and never goes astern: ${o.map((r, i) => `${who[i]}: ${r.astern} s astern, ${r.telRev} telegraph reversals, past at ${r.past} s, ${r.gap} m between the hulls, ${r.hits} hits`).join('; ')}`,
    o.every((r) => r.hits === 0 && r.gap > 10 && r.astern === 0 && r.telRev === 0 && r.past != null && r.past < 60), o);
}

// ================================================================ ships lost and back
// 5. An enemy ship you sink: her side loses 30 + her price / $2,500 tickets, she is your kill, the feed says it; she
// comes back NBATTLE.back s later at her side's start, out of your side's sight where it can be
{
  const o = J(`(() => { fresh(7); var F = world(); Ship.practice({ F, money: 75000, design: null, seed: 31 }); go(F, 2);
    const B = Ship.battle, v = ships(1)[1], key = v.ai.key, tk = B.obj.tk[1], want = 30 + Math.round(designCost(v.parts) / 2500), kos = B.kos;
    v.lastHitBy = F.active; v.lastHitAt = F.time; Ship.doom(v, F, 'sunk', F.active);
    const lost = tk - B.obj.tk[1], line = F.toasts.slice(-3), had = new Set(Ship.aiShips);
    go(F, SHIP.NBATTLE.back - 1); const early = ships(1).filter((o) => !had.has(o)).length;
    go(F, 6); const nv = ships(1).find((o) => !had.has(o));
    const seen = nv ? ships(0).concat([F.active]).filter((o) => Ship._ai.seaSeen(o, F).includes(nv)).length : -1;
    globalThis.F5 = F;
    return JSON.stringify({ key, lost, want, kos: B.kos - kos, line, early, back: nv && [nv.ai.key, nv.ai.side, nv.ai.ally, fromPad(nv, 1), nv.afloat, nv.ai.nb === B], seen, down: v.ai.down, kept: F.vessels.includes(v) }); })()`);
  t(`an enemy ${o.key} you sink costs her side ${o.lost} tickets (30 + her price / $2,500: ${o.want}), counts as yours (+${o.kos}), the feed says "${o.line.join(' | ')}"`,
    o.lost === o.want && o.kos === 1 && o.line.some((m) => m === `−${o.want} enemy tickets`) && o.down && o.kept, o);
  t(`...and she comes back ${'NBATTLE.back'} s later (none before: ${o.early}) at the East pad (${o.back && o.back[3]} m from it), afloat, on the enemy's side, unseen by yours (${o.seen})`,
    o.early === 0 && !!o.back && o.back[0] === o.key && o.back[1] === 1 && !o.back[2] && o.back[3] < 400 && o.back[4] && o.back[5] && o.seen === 0, o);
}
// 6. An ally lost (not by you): your side's tickets, the feed's "Ally … sunk"; sunk by you: "You sank your ally's …", no
// kill counted (and no "Enemy …: sunk!" from the damage model)
{
  const o = J(`(() => { const F = F5, B = Ship.battle, A = ships(0), tk = B.obj.tk[0], kos = B.kos;
    Ship.doom(A[0], F, 'capsized', ships(1)[0]); const l1 = F.toasts.slice(-1)[0], lost1 = tk - B.obj.tk[0];
    A[1].lastHitBy = F.active; Ship.doom(A[1], F, 'sunk', F.active); const l2 = F.toasts.slice(-2);
    return JSON.stringify({ l1, lost1, l2, kos: B.kos - kos }); })()`);
  t(`...an ally lost: "${o.l1}" (−${o.lost1}); one you sink: "${o.l2.join(' | ')}", no kill counted`,
    /^Ally .+ capsized \(−\d+ tickets\)$/.test(o.l1) && o.lost1 > 30 && o.l2.some((m) => /^You sank your ally’s .+ \(−\d+ tickets\)$/.test(m)) && !o.l2.some((m) => /^Enemy /.test(m)) && o.kos === 0, o);
}

// 6b. A ship comes back clear of every hull: your 155 m Arley stopped 100 m ahead of the West pad's middle (inside the
// old 90 m test's reach of the next start), an ally sunk: 15 s later she comes back where neither hull reaches the other
// (both reaches and 40 m apart), and nobody is holed or charged for it
{
  const o = J(`(() => { fresh(19); var F = world(); Ship.practice({ F, money: 120000, design: null, seed: 3 }); go(F, 1);
    const B = Ship.battle, me = F.active, pad = padOf(0), P = { e: pad.e + 100, z: pad.z, yaw: 0 };
    me.placeOnSurface(EARTH, siteAngle(EARTH, P.e), VEHICLE_KINDS.ship.launchRot, P.z, P.yaw); Ship.launch(me, P); me.parts.forEach((p) => { p.hp = 1e9; });
    for (const v of ships(0)) { const Q = { e: pad.e + 1500, z: pad.z - 1200 - 400 * v.ai.order, yaw: 0 }; v.placeOnSurface(EARTH, siteAngle(EARTH, Q.e), 0, Q.z, 0); Ship.launch(v, Q); v.ai.role = 'passive'; }
    const vic = ships(0).find((v) => v.ai.key === 'olivar'), had = new Set(Ship.aiShips), tk = B.obj.tk[0]; Ship.doom(vic, F, 'sunk', ships(1)[0]); const lost1 = tk - B.obj.tk[0];
    let nv = null, d = null;
    go(F, 30, () => { if (!nv) { nv = Ship.aiShips.find((o) => !had.has(o)) || null; if (nv) d = Math.round(dist(me, nv) - me.reach - nv.reach); } });
    const holes = (v) => v.parts.reduce((s, p) => s + (p.holes ? p.holes.length : 0), 0);
    return JSON.stringify({ back: nv && nv.ai.key, d, holes: [holes(me), nv ? holes(nv) : -1], fate: nv && nv.fate, lost: tk - B.obj.tk[0] - lost1, feed: F.toasts.slice(-2) }); })()`);
  t(`...a ship comes back clear of every hull: the ${o.back} ${o.d} m beyond both reaches of your stopped Arley, holes ${o.holes.join(' / ')}, no more tickets charged (${o.lost})`,
    o.back === 'olivar' && o.d >= 40 && o.holes[0] === 0 && o.holes[1] === 0 && !o.fate && o.lost === 0, o);
}

// 6c. [WP10b] finish2: a ship given up goes down within a minute or so of her scuttling, and costs little while she does
// (review: WP8's 1 m² scuttling holes kept an Olivar out of action afloat for 500 s and an Arley 440 s, each stepped at
// a live ship's cost beside her replacement, the battle 1.8-2.6 times the Hostile wave's four, and in the way of her own
// side's columns). The enemy's Arley and Olivar and your ally's Vizby put out of action, and your own Arley too (you
// respawned): each scuttled NBATTLE.scuttle s on, under within NBATTLE.sink s (and half that again) of it, a wreck on the
// bed; while they drift each works out her water forces one step in 2 × LOD_AI (a live computer's ship one in LOD_AI
// within 3 km of you, one in 2 × LOD_AI further off; yours every step). A Naval Range ship (no battle) still scuttled
// with WP8's 1 m² holes
{
  const o = J(`(() => { fresh(23); var F = world(); Ship.practice({ F, money: 120000, design: null, seed: 23 }); go(F, 1);
    const E = ships(1), A = ships(0), dn = [E.find((v) => v.ai.key === 'arley'), E.find((v) => v.ai.key === 'olivar'), A.find((v) => v.ai.key === 'vizby')];
    for (const v of dn) Ship.doom(v, F, 'action');
    const mine = F.active; Ship.doom(mine, F, 'action', E[2]); go(F, SHIP.NBATTLE.respawn + 0.5); Ship.battleRespawn(F, Ship.battle.design); dn.push(mine);
    const r = dn.map((v) => ({ key: v.ai ? v.ai.key : 'you', sc: null, wr: null, n: 0, full: 0 })), L = { n: 0, full: 0 }, L2 = { n: 0, full: 0 }, Y = { n: 0, full: 0 };
    const far2 = (v) => { const A = F.active; return (A.x - v.x) ** 2 + (A.y - v.y) ** 2 + (A.z - v.z) ** 2 > 4 * SHIP.LOD * SHIP.LOD; };
    const FO = Ship.forces; Ship.forces = function (v, dt) { const k = dn.indexOf(v), c = k >= 0 ? r[k] : v === F.active ? Y : v.ai && v.ai.nb && !v.fate && v.sh.Lwl >= 20 ? (far2(v) ? L2 : L) : null, T0 = v.hT && v.hT.x, F0 = v.hF && v.hF.x;
      const out = FO.apply(this, arguments); if (c) { c.n++; if (v.hF && (v.hF.x !== F0 || v.hT.x !== T0)) c.full++; } return out; };
    try { go(F, 100, (F) => { dn.forEach((v, i) => { if (r[i].sc == null && v.sh.scuttled) r[i].sc = F.time; if (r[i].wr == null && (v.wreck || v.dead)) r[i].wr = F.time; }); }); } finally { Ship.forces = FO; }
    for (const [i, v] of dn.entries()) { const t0 = v.doomed; r[i].sc = r[i].sc == null ? null : Math.round(r[i].sc - t0); r[i].wr = r[i].wr == null ? null : Math.round(r[i].wr - t0); r[i].holes = v.sh.comps.map((c) => c.holes.length ? +c.holes[c.holes.length - 1].a.toFixed(1) : 0); }
    // (a Naval Range ship, no battle: WP8's own)
    fresh(24); var G = world(); const nr = G.start(designOf('olivar'), { place: { e: 19800, z: 5000, yaw: 0 } }); G.active = G.start(designOf('cyclon'), { place: { e: 16000, z: 4600, yaw: 0 }, keep: [nr] }); Ship.doom(nr, G, 'action');
    go(G, SHIP.FATE.scuttleT + 1, () => { if (!Combat.S.sea) Ship.frame(G, 1 / 60); });
    return JSON.stringify({ r, live: [L.full, L.n], far: [L2.full, L2.n], you: [Y.full, Y.n], nr: nr.sh.comps.map((c) => c.holes.length ? c.holes[c.holes.length - 1].a : 0) }); })()`);
  const S = 45, SC = 20, K = 4;
  t(`a ship given up goes down within a minute or so of her scuttling: ${o.r.map((x) => `${x.key} scuttled at ${x.sc} s, a wreck at ${x.wr} s (holes ${x.holes.join('/')} m²), her forces in ${x.full} of ${x.n} steps`).join('; ')}; the live computer's ships' within 3 km of you ${o.live.join(' of ')}, further off ${o.far.join(' of ')}, yours ${o.you.join(' of ')}`,
    o.r.every((x) => x.sc === SC && x.wr != null && x.wr - x.sc <= 1.5 * S && x.wr - x.sc >= 0.5 * S && Math.abs(x.full / x.n - 1 / (2 * K)) < 0.01) && o.live[1] > 1000 && Math.abs(o.live[0] / o.live[1] - 1 / K) < 0.01 && o.far[1] > 1000 && Math.abs(o.far[0] / o.far[1] - 1 / (2 * K)) < 0.01 && o.you[0] === o.you[1], o);
  t(`...a Naval Range ship given up keeps WP8's scuttling holes: ${o.nr.join('/')} m²`, o.nr.length > 0 && o.nr.every((a) => a === 1), o);
}

// 7. The player's ship lost: her side's tickets, the strip's line; the respawn refused before NBATTLE.respawn s and done
// after, at her side's start, in the same ship, with every computer's ship and her own hulk (still going down) kept
{
  const o = J(`(() => { fresh(8); var F = world(); Ship.practice({ F, money: 75000, design: null, seed: 41 }); go(F, 2);
    const B = Ship.battle, me = F.active, tk = B.obj.tk[0], ai = Ship.aiShips.slice();
    Ship.doom(me, F, 'sunk', ships(1)[0]);
    const lost = tk - B.obj.tk[0], dn = F.downs, line = F.toasts.slice(-1)[0], early = Ship.battleRespawn(F, B.design);
    go(F, SHIP.NBATTLE.respawn + 0.5);
    const late = Ship.battleRespawn(F, B.design), n = F.active;
    const kept = ai.every((v) => F.vessels.includes(v)) && F.vessels.includes(me);
    go(F, 3);
    // a ship of the enemy's finished by your last one (her torpedo or missile landing after you were back): yours
    const en = ships(1)[0], kos = B.kos; en.lastHitBy = me; en.lastHitAt = F.time; Ship.doom(en, F, 'sunk', me); const kill = { kos: B.kos - kos, feed: F.toasts.slice(-3) };
    globalThis.F7 = F;
    return JSON.stringify({ lost, dn, line, early, late, fresh: n !== me && n.name === me.name && !F.destroyed && !!Ship.battle, at: fromPad(n, 0), afloat: n.afloat, kept, sinking: !!me.fate && !me.dead, lostN: B.lost, spawnAt: n.spawnAt != null, kill }); })()`);
  t(`you lost: −${o.lost} tickets, "${o.line}" (whose ship it was said); the respawn refused before ${5} s and done after, ${o.at} m from your start, the AI and your own hulk kept (still going down)`,
    o.lost >= 30 && o.dn === 1 && /^Sunk by the enemy .+ \(−\d+ tickets\)$/.test(o.line) && !o.early && o.late && o.fresh && o.at < 400 && o.afloat && o.kept && o.sinking && o.lostN === 1 && o.spawnAt, o);
  t(`...an enemy finished by your last ship after you are back is your kill (+${o.kill.kos}): "${o.kill.feed.join(' | ')}"`,
    o.kill.kos === 1 && o.kill.feed.some((m) => /^−\d+ enemy tickets$/.test(m)) && o.kill.feed.some((m) => /^Enemy .+: sunk!$/.test(m)) && !o.kill.feed.some((m) => /enemy tickets\)$/.test(m)), o.kill);
}
// 8. Revert to launch under way: back at her start in a fresh ship, the AI kept, for her side's tickets as a loss
{
  const o = J(`(() => { const F = F7, B = Ship.battle, old = F.active, ai = Ship.aiShips.slice(), tk = B.obj.tk[0];
    old.vx += 1; F.revert();
    return JSON.stringify({ fresh: F.active !== old && !!Ship.battle && F.active._nb === B, kept: ai.every((v) => F.vessels.includes(v)), gone: !F.vessels.includes(old), lost: tk - B.obj.tk[0], line: F.toasts.slice(-1)[0] }); })()`);
  t(`...Revert to launch under way: a fresh ship at her start (${o.line}), the old one gone, the AI kept`, o.fresh && o.kept && o.gone && o.lost >= 30 && /^Back to your start/.test(o.line), o);
}

// ================================================================ the result
// 9. By tickets (the enemy's last ones gone with a ship), by time (the limit reached: more tickets wins), a draw on level
// tickets; the computer's ships stop and hold their fire; Play again (Revert, over) starts a new battle
{
  const o = J(`(() => { const out = {};
    fresh(9); let F = world(); Ship.practice({ F, money: 45000, design: null, seed: 51 }); go(F, 1);
    let B = Ship.battle; B.obj.tk[1] = 10; Ship.doom(ships(1)[0], F, 'sunk', F.active); go(F, 0.5);
    out.tickets = { over: B.over, line: B.result && B.result.line, title: B.result && B.result.title, stop: ships().every((v) => v.ai.role === 'passive' && !v.aimFire) };
    go(F, 3); out.tickets.tel = ships().map((v) => v.sh.tel);
    F.revert(); const B2 = Ship.battle; out.again = { fresh: !!B2 && B2 !== B && B2.obj.tk.join() === '600,600' && !B2.over && ships().length === 5 && !B.F.vessels.some((v) => v.ai && v.ai.nb === B && !v.dead) };
    fresh(10); F = world(); Ship.practice({ F, money: 45000, design: null, seed: 52 }); go(F, 1);
    B = Ship.battle; B.t = SHIP.NBATTLE.limit - 0.3; B.obj.tk[0] = 300; B.obj.tk[1] = 400; go(F, 1);
    out.time = { over: B.over, line: B.result && B.result.line, title: B.result && B.result.title };
    fresh(11); F = world(); Ship.practice({ F, money: 45000, design: null, seed: 53 }); go(F, 1);
    B = Ship.battle; B.t = SHIP.NBATTLE.limit - 0.3; B.obj.tk[0] = B.obj.tk[1] = 250; go(F, 1);
    out.draw = { over: B.over, line: B.result && B.result.line, title: B.result && B.result.title };
    return JSON.stringify(out); })()`);
  t(`the result by tickets: "${o.tickets.title}: ${o.tickets.line}"; the computer's ships stop (telegraphs ${o.tickets.tel.join(', ')}) and never fire`,
    !!o.tickets.over && o.tickets.over.why === 'tickets' && o.tickets.title === 'Victory' && /^The enemy is out of tickets/.test(o.tickets.line) && o.tickets.stop && o.tickets.tel.every((x) => x === 0), o.tickets);
  t(`...by time: "${o.time.title}: ${o.time.line}"; level: "${o.draw.title}: ${o.draw.line}"; Play again (Revert once it's over): a new battle, 600 tickets a side, the old one's ships gone`,
    !!o.time.over && o.time.over.why === 'time' && o.time.title === 'Defeat' && /^Time’s up: the enemy holds more tickets \(300 – 400\)$/.test(o.time.line)
      && o.draw.title === 'Draw' && /level on tickets/.test(o.draw.line) && o.again.fresh, o);
}

// ================================================================ leaving, and the gates
// 10. Leaving: a flight begun another way (a launch from the hangar) puts it all away on its first frame: no battle, no
// objective, none of its ships left (afloat, going down or wrecks), nothing of the AI on; and a ship launched then at
// the West pad with the targets on gets the Naval Range, as WP10 left it
{
  const o = J(`(() => { fresh(12); var F = world(); F.navalRange = true; Ship.practice({ F, money: 45000, design: null, seed: 61 }); go(F, 2); // (navalRange: this stand-in is the game's flight for the range)
    const B = Ship.battle, ai = Ship.aiShips.slice(); Ship.doom(ships(1)[0], F, 'sunk', F.active); go(F, 1);
    const all = F.vessels.filter((v) => v.ai && v.ai.nb === B), mine = F.active;
    const P = EARTH.arenas.sound.pads[0]; Settings.data.targets = 'off'; F.start(designOf('cyclon'), { place: { e: P.e, z: P.z, yaw: 0 } }); go(F, 1 / 60);
    const out = { battle: Ship.battle, obj: GroundMode.obj(), left: all.filter((v) => !v.dead).length + (mine.dead ? 0 : 1), n: all.length, ai: Ship.aiShips.length, on: Ship.aiOn };
    Settings.data.targets = 'practice'; go(F, 2.5);
    return JSON.stringify({ ...out, battle: out.battle === null, obj: out.obj === null, range: Ship.naval && Ship.naval.mode }); })()`);
  t(`leaving (a new flight): no battle, no objective, none of the ${o.n} ships it put out left (${o.left}; your last one too), the computer's ships ${o.ai}, nothing on (aiOn ${o.on}); a ship launched at the West pad then gets the Naval Range (${o.range})`,
    o.battle && o.obj && o.left === 0 && o.n >= 5 && o.ai === 0 && !o.on && o.range === 'practice', o);
}
// 11. A room: no battle starts (practice refuses), and one on is put away; the ground Practice Battle is never touched by
// a naval one (GroundAI.battle null throughout) and a naval one never runs beside a ground one
{
  const o = J(`(() => { fresh(13); var F = world(); const room = { active: true, live: true, state: {} }; Flight.running = true; // (GroundAI.battle reads the game's Flight: running, as in a flight)
    globalThis.MP = room; const r = Ship.practice({ F, money: 45000, design: null, seed: 71 }), on = !!Ship.battle; delete globalThis.MP;
    Ship.practice({ F, money: 45000, design: null, seed: 71 }); go(F, 1); const gb = GroundAI.battle, all = F.vessels.filter((v) => v.ai && v.ai.sea);
    globalThis.MP = room; const was = !!Ship.battle; Ship.aiFrame(F, 1 / 60); const off = Ship.battle === null && Ship.aiShips.length === 0 && all.every((v) => v.dead); delete globalThis.MP;
    fresh(14); const F2 = world(); GroundAI.startBattle(F2, { money: 45000, design: designOf('tk34'), seed: 5 }); go(F2, 1);
    const g = { ground: !!GroundAI.battle, naval: Ship.battle, ships: Ship.aiShips.length };
    GroundAI.reset(F2);
    // (review) one left while all its computer's ships are down, between their respawns (none out): a room's first frame
    // puts it away too, so its bar never shows over the room's HUD
    fresh(20); const F3 = world(); Ship.practice({ F: F3, money: 45000, design: null, seed: 7 }); go(F3, 1);
    for (const v of Ship.aiShips.slice()) Ship.doom(v, F3, 'sunk', F3.active); go(F3, 1);
    const down = { ships: Ship.aiShips.length, on: Ship.aiOn };
    globalThis.MP = room; const R2 = world(); R2.mp = { mode: 'sandbox' }; R2.start(designOf('skylark'), {}); Ship.aiFrame(R2, 1 / 60); const leak = { on: Ship.aiOn, battle: Ship.battle }; delete globalThis.MP;
    Flight.running = false;
    return JSON.stringify({ r, on, was, gb: gb === null, off, g, down, leak: { on: leak.on, battle: leak.battle === null } }); })()`);
  t(`a room: practice refuses (${o.r}) and one on is put away (with its ships afloat, or all of them down: ${o.down.ships} out, then aiOn ${o.leak.on}); a naval battle leaves GroundAI.battle null, and a ground Practice Battle runs no naval one`,
    o.r === false && !o.on && !o.was && o.gb && o.off && o.g.ground && o.g.naval === null && o.g.ships === 0 && o.down.ships === 0 && o.down.on && !o.leak.on && o.leak.battle, o);
}

// ================================================================ the cost (§15)
// 12a. A floating craft's ground contact skips its hull's probes when its box's lowest point is clear of the bed (two
// [WP10b] early-outs in Vessel.ground: in the Sound, 15-40 m deep, every long ship probed her whole hull each step):
// over lim0, or (review) over the highest lattice node within BED_M steps of her points (Vessel.bedTop, kept while
// they move under 0.9 of that). They change nothing: an Arley at Flank across the Sound, a Cyclon by Shetland's shore,
// a Zodiak run up the slipway (40 s) and an Arley at Flank onto Shetland's shoals (aground; 90 s), each with and without
// them, end in the very same state, bit for bit, the bed's bound clearing most of the steps on the way
{
  const o = J(`(() => { const out = [];
    const run = (key, place, tel, secs, off) => { fresh(90); const F = world(), LR = Vessel.prototype.lowReach, BT = Vessel.prototype.bedTop; let used = 0;
      if (off) Vessel.prototype.lowReach = () => Infinity; // (both early-outs off: every probe as before)
      else Vessel.prototype.bedTop = function (b) { const t = BT.call(this, b); if (Math.hypot(this.x, this.y, this.z) - this.lowReach() > b.radius + t) used++; return t; };
      try { const v = F.start(designOf(key), { place }); Ship.setTel(v, tel); let bed = 0; go(F, secs, () => { if (v.contactTime > 0) bed++; });
        return { s: [v.x, v.y, v.z, v.vx, v.vy, v.vz, v.q.w, v.q.x, v.q.y, v.q.z, v.av ? v.av.x : 0, v.av ? v.av.y : 0].map((x) => x.toPrecision(17)).join() + v.parts.map((p) => p.hp).join(), bed, used }; }
      finally { Vessel.prototype.lowReach = LR; Vessel.prototype.bedTop = BT; } };
    for (const [key, place, tel, secs] of [['arley', { e: 16000, z: 4600, yaw: 0 }, 4, 40], ['cyclon', { e: 17300, z: 2300, yaw: Math.PI / 2 }, 3, 40], ['zodiak', { e: 3600, z: 0, yaw: Math.PI }, 2, 40], ['arley', { e: 20150, z: 2750, yaw: Math.PI / 2 }, 4, 90]]) {
      const a = run(key, place, tel, secs, false), b = run(key, place, tel, secs, true); out.push([key, a.s === b.s, a.bed, b.bed, a.used, secs * 120]); }
    return JSON.stringify(out); })()`);
  t(`...the bed's early-outs change nothing: ${o.map((r) => `${r[0]} ${r[1] ? 'identical' : 'DIFFERENT'} (aground ${r[2]} frames; the bed's bound cleared ${r[4]} of ${r[5]} steps)`).join(', ')}`,
    o.every((r) => r[1] && r[2] === r[3]) && o[2][2] > 0 && o[3][2] > 0 && o[0][4] > 0.9 * o[0][5] && o[3][4] > 0.3 * o[3][5], o);
}
// 12b. [WP10b] finish2: a ship afloat over a sunk ship's wreck counts no deck of hers (review: a live Olivar adrift over a
// battle's wreck had probed her whole hull for the bed every step, 19 ms a second: the wreck's helicopter deck, 20 m
// under her keel, raised her contact check's floor to it). The enemy's Olivar given up goes down to a wreck on the bed;
// an ally's Olivar put right over her: no deck under her (Ship.deckTop), her deck contacts never asked for, while the
// wreck's deck is still in Ship.D (a helicopter could still find it)
{
  const o = J(`(() => { fresh(27); var F = world(); Ship.practice({ F, money: 120000, design: null, seed: 27 }); go(F, 1);
    const E = ships(1), A = ships(0), wr = E.find((v) => v.ai.key === 'olivar'), al = A.find((v) => v.ai.key === 'olivar');
    for (const v of ships()) v.ai.role = 'passive';
    Ship.doom(wr, F, 'action'); let t = 0; while (!wr.wreck && t < 120 * 120) { wr.physicsStep(1 / 120, F); F.time += 1 / 120; if (t % 2) Ship.frame(F, 1 / 60); t++; }
    const P = ez(wr); al.placeOnSurface(EARTH, siteAngle(EARTH, P.e), 0, P.z, 0); Ship.launch(al, { e: P.e, z: P.z, yaw: 0 });
    const DC = Ship.deckContacts; let calls = 0; Ship.deckContacts = function (v) { if (v === al) calls++; return DC.apply(this, arguments); };
    let top = null, deck = false, gap = null;
    try { for (let i = 0; i < 240; i++) { al.physicsStep(1 / 120, F); F.time += 1 / 120; if (i % 2) Ship.frame(F, 1 / 60); } top = Ship.deckTop(al); deck = Ship.D.some((D) => D.v === wr); gap = Math.round(dist(al, wr)); } finally { Ship.deckContacts = DC; }
    return JSON.stringify({ wreck: !!wr.wreck, secs: Math.round(t / 120), top: Number.isFinite(top) ? +top.toFixed(1) : 'none', deck, calls, gap, afloat: al.afloat }); })()`);
  t(`a ship afloat over a wreck counts no deck of hers: the enemy's Olivar a wreck on the bed ${o.secs} s after she was given up, an ally's Olivar ${o.gap} m over her: the deck under her ${o.top}, her deck contacts asked for ${o.calls} times (the wreck's deck still among the decks: ${o.deck})`,
    o.wreck && o.afloat && o.top === 'none' && o.calls === 0 && o.deck && o.gap < 60, o);
}
// 12. Six ships' physics and AI ($120k: your Arley Berk and five computer's ships, the allies 120-240 m off, the enemy
// 9.4 km: the LOD's), timed in a plain script (the test VM's globals cost several times a page's: navalai.test 16b) as
// the page runs them: Flight.update's frame (what is near stepped twice at 1/120 s with each tick's Combat.step, then
// Combat.frame: Ship.frame's moorings, decks, bumps, flooding and the AI), on the main thread (§15's "of a core": each
// step's wall time, the slowest tenth of the steps left out as navalai.test 16 leaves out the slowest thinks: a garbage
// collection or another process lands on whichever step runs then; the process's CPU time beside it, which also counts
// the collector's helper threads). Against §15's Hostile wave (navalai.test 16b's: your Arley and three computer's ships
// 4.5 km off, at their LOD_AI, 15 ms for four), whose four ships are stepped in the very same frames in a world of their
// own (review: timed apart, a shared machine's load moved the two by half), and (finish2) built afresh 4.5 km off before
// each part, so it is that wave in every window (review: never reset, its ships had closed to 1.9-2.7 km by the fight,
// every step at k = 2, and flattered the fight by 0.1). Three parts, two 10 s runs each, the lower run asserted: the
// start (15 s in); a fight (the enemy's three put 6 km off your side's, 20 s in); and (finish2) hulks (review: ships out
// of action had stayed afloat for minutes at a live ship's cost): the enemy's Arley and Olivar and your ally's Vizby put
// out of action 5 s before, their replacements back at 15 s, nine hulls. Six ships within the wave's budget for six,
// 1.5 times its four, with every computer's ship's forces one step in LOD_AI within 3 km of you and one in 2 × LOD_AI
// further off ([WP10b]): asserted at 1.6 at the start (measured 1.26-1.4) and 1.8 in the fight (1.55-1.68: a fight adds
// what it brings, the guns laid every step, shots, flooding, debris; per ship of a class the battle costs about what the
// wave does, its six heavier than the wave's four by their mix, an Arley where the wave has an Osca: reported), 2.75 with
// the three hulks (1.9-2.5). And deterministically: each live computer's ship worked her water forces out in one step of
// LOD_AI within 3 km of you and one of 2 × LOD_AI beyond, each hulk in one of 2 × LOD_AI, your ship in every one
// (review: a partial revert of the battle's LOD, every other step, passed the timings). The AI and the rest of the
// battle's frame against the wave's four in the same frames, so the machine's load cancels (review: a 30 % costlier
// think, Ship.frame or Combat.step had passed): a think within §15's 0.1 ms at the start (0.06-0.07) and 0.19 in the
// fight (0.15-0.17: her sea picture over the horizon, the shells in the air, her gunnery and salvoes; the Naval Range's
// ships cost the same in the same fight), × the machine's own speed (the wave's four against their 15 ms); the AI's
// frame within 0.2 of the wave's physics in the fight (0.14-0.17), Ship.frame besides it within 0.27 (0.21-0.23),
// Combat.step within 1.9 (1.3-1.65: the fight's 70 shells in the air cost more than its six ships' physics, and that
// spread is itself a quarter: a 30 % costlier Combat.step shows on a quiet run). No ship counts another's deck out
// of her reach (they had: 7,188 of 7,200 ground() calls in the first 10 s probed a whole hull); no ship afloat probes her
// hull for the bed while it can't reach her (12a's bound; finish2: ships alone, not debris lying on the bed, nor a hulk
// settling onto it). ([WP10b] P1: a ship's physics no longer walks her parts through the loops that do nothing for her
// (Vessel.shipLoops), so the wave's own physics, the yardstick, costs 0.80-0.87 of what it did when these limits were
// set (25.4-26.2 → 22.2-22.6 ms a second in the fight's frames; its four alone, the old code and the new in the same
// frames, 0.78-0.82) while the AI, Ship.frame and Combat.step cost what they did (3.5-3.6, 5.2-5.4, 44-45 ms a second):
// their limits and the machine's speed are against the wave's physics as it cost then, its measure here × WAVE_P1)
{
  const fs = require('fs'), path = require('path'), src = (f) => fs.readFileSync(path.join(G.ROOT, 'js', f), 'utf8'), b = src('builder.js');
  const ship = src('ship.js'), hook = '    aiFrame(F, dt); // [WP10]', hook2 = '        think(v, F);\n', hook3 = "    if (far && v.hF && (k === 2 ? (S.lodT = S.lodT ? 0 : 1) === 0 : (S.lodT = (S.lodT + 1) % k) !== 1)) return; // (the step between: last step's forces again)\n";
  if (!ship.includes(hook) || !ship.includes(hook2) || !ship.includes(hook3)) throw new Error("Ship.frame's aiFrame line, aiFrame's think or forces' LOD line moved: the cost check times and counts them");
  const combat = src('combat.js'), chook = '    if (S.sea) Ship.frame(F, dt);';
  if (!combat.includes(chook)) throw new Error("Combat.frame's Ship.frame line moved: the cost check times it");
  const vessel = src('vessel.js'), vhook = '  ground(dt, sim) {\n', vhook2 = '    const contacts = [], loc = {}, cz = this.com.z || 0;\n';
  if (!vessel.includes(vhook) || !vessel.includes(vhook2)) throw new Error("Vessel.ground's first line or its probes' moved: the cost check counts them");
  const afloatShip = 'this.sh && this.sh.rings.length && !this.isDebris && !this.fate';
  const code = [src('util.js').replace(/const \$ =[\s\S]*$/, ''), src('space.js'), src('terrain.js'), `Terrain.setEarthData(require(${JSON.stringify(path.join(G.ROOT, 'test/lib/earth.js'))}).layers());`,
    src('parts.js'), vessel.replace(vhook, `  ground(dt, sim) {\n    if (${afloatShip}) __GN++;\n`).replace(vhook2, `    if (${afloatShip}) __GF++;\n` + vhook2), src('gear.js'), src('aim.js'), src('armour.js'), src('drone.js'),
    'var __GN = 0, __GF = 0, __AI = 0, __AH = [], __SF = [], __TH = 0, __THN = 0, __TT = [], __FC = new Map(), __cpu = () => { const u = process.cpuUsage(); return (u.user + u.system) / 1000; }, __hr = () => Number(process.hrtime.bigint()) / 1e6;',
    ship.replace(hook, '    { const __a = __cpu(), __h = __hr(); aiFrame(F, dt); __AI += __cpu() - __a; __AH.push(__hr() - __h); } //').replace(hook2, '        { const __t = __cpu(), __h = __hr(); think(v, F); __TT.push(__hr() - __h); __TH += __cpu() - __t; __THN++; }\n')
      .replace(hook3, "    const __L = !sim || !sim.__nbc ? null : v === A ? 'you' : (v.ai && v.ai.nb) || v._nb ? (v.fate ? 'hulk' : 'live') + ' ' + (far ? k : 1) + ' ' + (far2 ? 'far' : 'near') : 'other', __c = __L && (__FC.get(__L) || __FC.set(__L, [0, 0]).get(__L)); if (__c) __c[0]++;\n" + hook3 + '    if (__c) __c[1]++;\n'),
    'var Sound = new Proxy({}, { get: () => () => {} }); var FX = { add() {}, explosion() {}, sparks() {}, puff() {}, splash() {}, clear() {}, list: [], death() {}, flame() {}, smoke() {}, trail() {}, seed() {}, rnd() { return 0.5; }, q() { return 1; }, nq(n) { return n; }, dir() { return { x: 0, y: 0, z: 1 }; } }; var Settings = { get: (k) => ({ targets: \'off\' })[k] };',
    combat.replace(chook, '    if (S.sea) { const __s = __hr(); Ship.frame(F, dt); __SF.push(__hr() - __s); }'), src('radar.js'), src('death.js'), src('gmode.js'), src('groundai.js'),
    b.match(/const TEMPLATES = \{[\s\S]*?\n\};/)[0], b.match(/function templateRows\(t\) \{[\s\S]*?\n\}/)[0], `
    Math.random = mulberry32(81); Ship.seed(81); Armour.seed(81); Ship.setSea('calm');
    const cpu = __cpu, hr = __hr;
    // (the Hostile wave: the player's Arley at Half, a Vizby, an Osca and an Olivar 4.5 km off, physics alone; built afresh
    // before each part and stepped 30 s on its own, so each part's windows meet it 45-75 s out, 3.5-4.5 km apart: LOD_AI)
    const mk = (key, e, z, yaw, ai) => { const rows = templateRows(TEMPLATES[key]).map((r) => ({ ...r })), parts = partsFromDesign(rows), adjAll = buildAdjacency(parts), ctrl = findControlPart(parts), keep = componentOf(ctrl.id, adjAll);
      const ps = parts.filter((p) => keep.has(p.id)), adj = new Map(); for (const p of ps) adj.set(p.id, new Set([...adjAll.get(p.id)].filter((id) => keep.has(id))));
      const v = new Vessel(ps, adj, EARTH); v.kind = 'ship'; v.name = key; v.stages = []; v.rebuildGroups(); v.placeOnSurface(EARTH, siteAngle(EARTH, e), 0, z, yaw); Ship.launch(v, { e, z, yaw }); v.sh.tel = 2; if (ai) v.ai = { sea: true }; return v; };
    let W = [], G = null;
    const wstep = (secs) => { for (let i = 0; i < secs * 120; i++) { for (const o of W) o.physicsStep(1 / 120, G); G.time += 1 / 120; } };
    const wave = () => { const pl = mk('arley', 9000, 0, 0); W = [pl, ...['vizby', 'osca', 'olivar'].map((k, i) => mk(k, 13500, -1500 + i * 1500, Math.PI, true))]; G = { time: 0, active: pl, vessels: W, toast() {}, ripParts() {}, breakParts() {} }; wstep(30); };
    const wd = () => Math.round(Math.min(...W.slice(1).map((o) => Math.hypot(o.x - W[0].x, o.y - W[0].y, o.z - W[0].z))));
    wave(); const waveT = []; for (let r = 0; r < 2; r++) { const a = cpu(); wstep(10); waveT.push((cpu() - a) / 10); }
    // (the battle, with Flight.start's stand-in)
    const F = { time: 0, vessels: [], active: null, running: true, destroyed: false, toast() {}, onDestroyed() { this.destroyed = true; },
      ripParts(v, parts) { for (const p of parts) { for (const n of v.adj.get(p.id) || []) v.adj.get(n) && v.adj.get(n).delete(p.id); v.adj.get(p.id).clear(); } for (const q of v.splitComponents()) { q.isDebris = !q.control; this.vessels.push(q); } v.rebuildGroups(); },
      breakParts(v, parts) { for (const p of parts) { v.parts = v.parts.filter((q) => q !== p); for (const n of v.adj.get(p.id) || []) v.adj.get(n) && v.adj.get(n).delete(p.id); v.adj.delete(p.id); } if (!v.parts.length) { v.dead = true; return; } for (const q of v.splitComponents()) { q.isDebris = !q.control; this.vessels.push(q); } v.rebuildGroups(); },
      start(design, opts) { const ps = partsFromDesign(design.parts), adjAll = buildAdjacency(ps), ctrl = findControlPart(ps), keep = componentOf(ctrl.id, adjAll), parts = ps.filter((p) => keep.has(p.id)), adj = new Map();
        for (const p of parts) adj.set(p.id, new Set([...adjAll.get(p.id)].filter((id) => keep.has(id))));
        const v = new Vessel(parts, adj, EARTH); v.name = design.name; v.kind = design.kind; v.stages = []; v.rebuildGroups(); v.sas = 'hold'; if (v.aimed.length) Aim.limits(v);
        const P = opts.place; v.placeOnSurface(EARTH, siteAngle(EARTH, P.e), 0, P.z, P.yaw || 0); Ship.launch(v, P);
        this.vessels = [v, ...(opts.keep || [])]; this.active = v; this.time = opts.time != null ? opts.time : 0; Combat.reset(this); return v; } };
    Ship.practice({ F, money: 120000, design: null, seed: 81 }); F.__nbc = true;
    F.active.parts.forEach((p) => { p.hp = 1e9; });
    const near = (v) => { const A = F.active, d = Math.hypot(v.x - A.x, v.y - A.y, v.z - A.z); return v === A || d < 3000 || (v.hydro && (!!v.ai || !!v.fate) && d < SHIP.aiNear); };
    // (each substep: the battle's ships, then the Hostile wave's four (their own world, G), then the battle's Combat.step;
    // each loop's CPU time and wall time, each ship's wall time by her class for the report)
    let ph = 0, wph = 0, dk = 0, BH = [], WH = [], CS = [];
    const cls = new Map(), clsOf = (v) => v === F.active ? 'you' : v.ai && v.ai.key ? v.ai.key + (v.fate ? ' hulk' : '') : v.fate ? 'your hulk' : v.isDebris ? 'debris' : 'other', add = (k, t) => cls.set(k, (cls.get(k) || 0) + t);
    const frame = () => { for (let i = 0; i < 2; i++) { const a = cpu(), ah = hr(); for (const v of F.vessels.slice()) { if (v.dead || v.wreck || v.remote || v.kin || !v.parts.length || !near(v) || v.lash) continue; if (v !== F.active && v.landed && v.restTime > 2 && !v.thrust) continue; if (v.moored && v !== F.active) { Ship.drift(v, 1 / 120, F); continue; } const t = hr(); v.physicsStep(1 / 120, F); add(clsOf(v), hr() - t); } ph += cpu() - a; BH.push(hr() - ah);
        const b = cpu(), bh = hr(); for (const o of W) { const t = hr(); o.physicsStep(1 / 120, G); add('wave ' + o.name, hr() - t); } G.time += 1 / 120; wph += cpu() - b; WH.push(hr() - bh); const c = hr(); Combat.step(1 / 120, F); CS.push(hr() - c); F.time += 1 / 120; }
      Combat.frame(F, 1 / 60); F.vessels = F.vessels.filter((v) => !v.dead && v.parts.length); };
    // (the slowest tenth of the steps (thinks, frames) left out; the rest summed, scaled back to all of them)
    const trim = (L) => { const q = L.slice().sort((x, y) => x - y), k = Math.max(1, Math.floor(q.length * 0.9)); return (q.slice(0, k).reduce((m, x) => m + x, 0) * L.length) / k; };
    const win = (secs, n, deck) => { const r = []; for (let k = 0; k < n; k++) { ph = 0; wph = 0; BH = []; WH = []; CS = []; __TT = []; __AH = []; __SF = []; cls.clear(); __AI = 0; __TH = 0; __THN = 0; for (let f = 0; f < secs * 60; f++) { frame(); if (deck && f % 30 === 0) dk += F.vessels.filter((v) => v.sh && Ship.D.length && Ship.deckTop(v) > -Infinity).length; }
      const ah = trim(__AH) / secs, sf = trim(__SF) / secs - ah;
      r.push({ ph: ph / secs, ai: __AI / secs, think: __TH / Math.max(1, __THN), wph: wph / secs, mb: trim(BH) / secs, mw: trim(WH) / secs, tm: trim(__TT) / Math.max(1, __TT.length), ah, sf, cs: trim(CS) / secs, cls: new Map([...cls].map(([c, t]) => [c, t / secs])) }); } return r; };
    wave(); win(15, 1, true); const start = win(10, 2, true), wd0 = wd();
    const put = (v, e, z, yaw) => { v.placeOnSurface(EARTH, siteAngle(EARTH, e), 0, z, yaw); Ship.launch(v, { e, z, yaw }); };
    wave(); Ship.aiShips.filter((v) => v.ai.nb && v.ai.side === 1).forEach((v, i) => put(v, 21500, 4400 + 250 * i, Math.PI));
    win(20, 1); __GN = 0; __GF = 0; __FC.clear(); const fight = win(10, 2), probed = [__GF, __GN], wd1 = wd(), seen = Ship.aiShips.filter((v) => v.ai.nb && v.ai.seen).length;
    // (the battle's LOD, counted: the force calls and the ones worked out, by kind of ship, her step and her distance)
    const lod = () => Object.fromEntries([...__FC].map(([L, x]) => [L, [x[1], x[0]]])), lodF = lod();
    // (hulks: three put out of action, 5 s on; their replacements come back at 15 s)
    wave(); const A = Ship.aiShips.filter((v) => v.ai.nb && !v.ai.down), E = A.filter((v) => v.ai.side === 1), H = [E.find((v) => v.ai.key === 'arley'), E.find((v) => v.ai.key === 'olivar'), A.find((v) => v.ai.side === 0 && v.ai.key === 'vizby')].filter(Boolean);
    for (const v of H) Ship.doom(v, F, 'action');
    win(5, 1); __FC.clear(); const hulk = win(10, 2), wd2 = wd(), lodH = lod();
    const hulks = H.filter((v) => !v.dead && !v.wreck && v.afloat).length, liveN = Ship.aiShips.filter((v) => v.ai.nb && !v.ai.down && !v.fate).length;
    const sum = (r, k) => r.reduce((m, x) => m + x[k], 0) / r.length, f1 = (x) => +x.toFixed(1), f2 = (x) => +x.toFixed(2), f3 = (x) => +x.toFixed(3);
    // (each class's ms a second a ship, the fight's two runs: the battle afloat in them, by key, against the wave's)
    const per = (r) => { const T = new Map(); for (const w of r) for (const [c, t] of w.cls) T.set(c, (T.get(c) || 0) + t / r.length); return T; }, FP = per(fight), HP = per(hulk);
    const n = (k) => Math.max(1, Ship.aiShips.filter((v) => v.ai.nb && v.ai.key === k && !v.fate).length), pair = (k, wk) => [f1((FP.get(k) || 0) / (k === 'you' ? 1 : n(k))), f1(FP.get('wave ' + wk) || 0)];
    const part = (r) => ({ main: f2(Math.min(...r.map((x) => x.mb / x.mw))), cpu: f2(sum(r, 'ph') / sum(r, 'wph')), ms: f1(sum(r, 'mb')), same: f1(sum(r, 'mw')), think: f3(Math.min(...r.map((x) => x.tm))), thinkCpu: f3(Math.min(...r.map((x) => x.think))),
      ai: f2(sum(r, 'ah')), sf: f2(sum(r, 'sf')), cs: f2(sum(r, 'cs')), aiK: f2(Math.min(...r.map((x) => x.ah / x.mw))), sfK: f2(Math.min(...r.map((x) => x.sf / x.mw))), csK: f2(Math.min(...r.map((x) => x.cs / x.mw))), runs: r.map((x) => f2(x.mb / x.mw)) });
    console.log(JSON.stringify({ start: part(start), fight: part(fight), hulk: part(hulk), wave: f1(Math.min(...waveT)), dk, probed, on: !!Ship.battle, seen, wd: [wd0, wd1, wd2], lodF, lodH, hulks, liveN, k: SHIP.LOD_AI,
      class: { you: pair('you', 'arley'), vizby: pair('vizby', 'vizby'), olivar: pair('olivar', 'olivar'), arley: [pair('arley', 'arley')[0], f1(FP.get('wave osca') || 0)], debris: f1(FP.get('debris') || 0),
        hulks: H.map((v) => [v.ai.key, f1(HP.get(v.ai.key + ' hulk') || 0)]) } }));`].join('\n;\n');
  const o = JSON.parse(require('child_process').execFileSync(process.execPath, ['-'], { input: code, encoding: 'utf8', maxBuffer: 1 << 24 }).trim().split('\n').pop());
  const WAVE_P1 = 0.85, w0 = (x) => +(x * WAVE_P1).toFixed(2); // [WP10b] P1 (the wave's physics as it cost before: above)
  const k = Math.max(1, o.wave / (15 * WAVE_P1)), S = o.start, Fi = o.fight, Hu = o.hulk, q = (x) => x[0] / Math.max(1, x[1]), K = o.k;
  t(`cost, as the page runs it: six ships' physics at the start ${S.ms} ms a second of the sim on the main thread, ${S.main}× the Hostile wave's four stepped in the same frames (${S.same} ms, the wave ${o.wd[0]} m off; runs ${S.runs.join('×, ')}×, the lower one asserted; the process's CPU ${S.cpu}×; §15's budget for six, its 15 ms for four: 1.5×, asserted at 1.6× for a shared machine's noise), no ship counting another's deck out of her reach (${o.dk}); a think ${S.think} ms a ship (CPU ${S.thinkCpu}; §15: ≤ 0.1), the AI's frame ${S.ai} ms a second`,
    o.on && S.main <= 1.6 && o.dk === 0 && S.think <= 0.1 * k, o);
  t(`...in a fight: ${Fi.ms} ms a second, ${Fi.main}× the wave's (${Fi.same} ms in the same frames, the wave built afresh: ${o.wd[1]} m off; runs ${Fi.runs.join('×, ')}×, the lower one asserted at 1.8×; CPU ${Fi.cpu}×), a ship of a class ms a second as the wave's (your Arley ${o.class.you.join(' / ')}, a Vizby ${o.class.vizby.join(' / ')}, an Olivar ${o.class.olivar.join(' / ')}; their Arley ${o.class.arley[0]} where the wave has an Osca, ${o.class.arley[1]}; debris ${o.class.debris}); ${o.seen} of the computer's ships seeing an enemy; ships' hulls probed for the bed in ${o.probed[0]} of their ${o.probed[1]} contact checks`,
    o.on && o.seen >= 3 && Fi.main <= 1.8 && o.probed[1] > 0 && o.probed[0] <= 0.02 * o.probed[1], o);
  t(`...the AI and the rest of the battle's frame in the fight against the wave's physics in the same frames: a think ${Fi.think} ms a ship (CPU ${Fi.thinkCpu}; asserted at 0.19), the AI's frame ${Fi.ai} ms a second (${Fi.aiK} of the wave's, ${w0(Fi.aiK)} of what it cost before P1; ${(Fi.ai / 10).toFixed(2)} % of this core, ${(Fi.ai * 4 / 10).toFixed(1)} % of a phone's at 4×; asserted at 0.2), Ship.frame besides it ${Fi.sf} (${Fi.sfK}, ${w0(Fi.sfK)}; asserted at 0.27), Combat.step ${Fi.cs} (${Fi.csK}, ${w0(Fi.csK)}; asserted at 1.9)`,
    Fi.think <= 0.19 * k && w0(Fi.aiK) <= 0.2 && w0(Fi.sfK) <= 0.27 && w0(Fi.csK) <= 1.9, o);
  const lodOk = (L) => Object.entries(L).every(([k, x]) => k === 'other' || (k === 'you' ? x[0] === x[1] : Math.abs(q(x) - 1 / (k === 'live ' + K + ' near' ? K : k === 'live ' + 2 * K + ' far' || k === 'hulk ' + 2 * K + ' far' || k === 'hulk ' + 2 * K + ' near' ? 2 * K : NaN)) < 0.01));
  const lodS = (L) => Object.entries(L).filter(([k]) => k !== 'other').map(([k, x]) => `${k === 'you' ? 'yours' : k.replace(/ (\d+) /, ', one in $1, ')} ${x.join(' of ')}`).join('; ');
  t(`...the battle's LOD, counted (each kind of ship's force calls, how many worked out): in the fight ${lodS(o.lodF)}; with hulks ${lodS(o.lodH)} (LOD_AI ${K}: one in ${K} for a live computer's ship within 3 km of you, one in ${2 * K} further off and for a hulk, yours every one)`,
    lodOk(o.lodF) && lodOk(o.lodH) && !!o.lodF.you && !!o.lodF['live ' + K + ' near'] && !!o.lodF['live ' + 2 * K + ' far'] && Object.keys(o.lodH).some((k) => /^hulk/.test(k)), o);
  t(`...with ${o.hulks} hulks drifting (out of action 5 s before) beside ${o.liveN} live computer's ships, nine hulls: ${Hu.ms} ms a second, ${Hu.main}× the wave's four (${Hu.same} ms, ${o.wd[2]} m off; runs ${Hu.runs.join('×, ')}×; asserted at 2.75×), each hulk ${o.class.hulks.map((h) => `${h[0]} ${h[1]}`).join(', ')} ms a second; a think ${Hu.think} ms`,
    o.hulks === 3 && Hu.main <= 2.75 && Hu.think <= 0.2 * k, o);
}
t.done();
