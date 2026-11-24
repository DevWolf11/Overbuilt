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
var fresh = (n) => { Combat.reset({}); Ship.aiReset(null); Ship.seed(500 + n); Armour.seed(600 + n); Ship.setSea('calm'); Settings.data.targets = 'practice'; };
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
      out[cash] = { me: F.active.name, cost: designCost(F.active.parts), allies: ships(0).map((v) => v.ai.key), foes: ships(1).map((v) => v.ai.key), why: F.toasts.find((m) => /: you take/.test(m)) || null }; }
    fresh(3); let F = world(); Ship.practice({ F, money: 75000, design: designOf('cyclon'), seed: 3 }); out.own = { me: F.active.name, why: F.toasts.some((m) => /: you take/.test(m)) };
    fresh(4); F = world(); Ship.practice({ F, money: 45000, design: designOf('arley'), seed: 3 }); out.over = { me: F.active.name, why: F.toasts.find((m) => /: you take/.test(m)) };
    const hull = designOf('cyclon'); hull.parts = hull.parts.filter((r) => !PARTS[r.type].hull); hull.name = 'Raft';
    fresh(5); F = world(); Ship.practice({ F, money: 45000, design: hull, seed: 3 }); out.hull = { me: F.active.name, why: F.toasts.find((m) => /: you take/.test(m)) };
    const was = globalThis.Builder; globalThis.Builder = { serialize: () => designOf('olivar') };
    out.pick = [45000, 75000, 120000].map((c) => Ship.practiceShip(c));
    globalThis.Builder = was;
    out.stock = { 45000: NAVAL_STOCK[45000], 75000: NAVAL_STOCK[75000], 120000: NAVAL_STOCK[120000] };
    return JSON.stringify(out); })()`);
  const tierOk = [45000, 75000, 120000].every((c) => { const S = o.stock[c], r = o[c]; return r.allies.join() === S.slice(1).join() && r.foes.join() === S.join() && r.cost <= c && /Naval practice is for ships/.test(r.why); });
  t(`the stock: $45k you take the ${o[45000].me} (allies ${o[45000].allies.join(', ')}; enemies ${o[45000].foes.join(', ')}), $75k the ${o[75000].me}, $120k the ${o[120000].me}: each within the money; a buggy on the blueprint said ("Naval practice is for ships")`,
    tierOk && o[45000].me === 'Cyclon Patrol Boat' && o[75000].me === 'Vizby Stealth Corvette' && o[120000].me === 'Arley Berk Destroyer', o);
  t(`...your own ship when it fits: a Cyclon at $75k is yours (${o.own.me}); an Arley at $45k isn't ("${o.over.why}"), nor a ship with no hull ("${o.hull.why}"); the class picker says so (an Olivar on the blueprint: ${o.pick.map((p) => `${p.yours ? 'yours' : 'stock'} ${p.name}`).join(', ')})`,
    o.own.me === 'Cyclon Patrol Boat' && !o.own.why && o.over.me === 'Cyclon Patrol Boat' && /costs more than \$45,000/.test(o.over.why) && /has no hull/.test(o.hull.why)
      && !o.pick[0].yours && !o.pick[1].yours && o.pick[2].yours && o.pick[2].name === 'Olivar Perri Frigate', o);
}

// ================================================================ the battle played (§9.3)
// 3. Seven minutes of a $75k battle, you parked at your start: the allies steam in column (the second 600 m astern of
// the first) to the nearest zone and take it, the enemy the same on their side; they fight on the way (rounds, missiles
// and torpedoes both ways, hits taken); the zones' bleed and the losses drain tickets; nobody touches the Sound's shores
// or its bed (her draft and a metre more under her always), and no ship is ever hit by one of her own side
{
  const o = J(`(() => { fresh(6); var F = world(); Ship.practice({ F, money: 75000, design: null, seed: 21 });
    const me = F.active; me.parts.forEach((p) => { p.hp = 1e9; }); // (you sit it out at your start)
    const col = [0, 0], caps = [], fire = [new Set(), new Set()], hit = [0, 0], ff = []; let bed = 0, shallow = Infinity, maxCol = 0, n = 0;
    const last = new Map();
    const side = (o) => (o && o.ai && o.ai.nb ? o.ai.side : o && o._nb ? 0 : -1); // (a side's: the computer's ships and yours)
    go(F, 420, (F, f) => {
      for (const s of Combat.S.shots) if (side(s.owner) >= 0 && (s.k === 'shell' || s.k === 'missile' || s.k === 'bullet' || s.k === 'stor')) fire[side(s.owner)].add(s);
      if (f % 30) return;
      const B = Ship.battle; if (!B) return;
      for (const v of ships()) {
        const a = v.ai; n++;
        if (a.state === 'column' && a.lead) { col[a.side]++; maxCol = Math.max(maxCol, dist(v, a.lead)); }
        if (v.landed || v.contactTime > 0) bed++;
        shallow = Math.min(shallow, deepAt(v) - (v.draft || 0));
        const h = v.lastHitBy; if (h && last.get(v) !== v.lastHitAt) { last.set(v, v.lastHitAt); if (side(h) >= 0 && h !== v) { if (side(h) === a.side) ff.push([a.key, h.ai ? h.ai.key : 'you']); else hit[a.side]++; } }
      }
      { const h = me.lastHitBy; if (h && last.get(me) !== me.lastHitAt) { last.set(me, me.lastHitAt); if (side(h) === 0 && h !== me) ff.push(['you', h.ai.key]); else if (side(h) === 1) hit[0]++; } }
      for (const z of B.obj.zones) if (z.own >= 0 && !caps.some((c) => c[0] === z.id && c[1] === z.own)) caps.push([z.id, z.own, Math.round(F.time)]);
    });
    const B = Ship.battle;
    globalThis.F3 = F;
    return JSON.stringify({ col, maxCol: Math.round(maxCol), caps, fire: fire.map((s) => s.size), hit, ff, bed, shallow: +shallow.toFixed(1), tk: B.obj.tk, t: Math.round(B.t), over: !!B.over,
      zones: B.obj.zones.map((z) => z.id + z.own).join(), states: ships().map((v) => [v.ai.key, v.ai.side, v.ai.state]), feed: F.toasts.filter((m) => /took|sunk|out of action|tickets/.test(m)).slice(0, 12) }); })()`);
  t(`the battle: each side's ships steam in column (${o.col.join(' / ')} looks, at most ${o.maxCol} m apart) and take zones (${o.caps.map((c) => `${c[0]} by ${c[1] ? 'the enemy' : 'your side'} at ${c[2]} s`).join(', ')})`,
    o.col[0] > 10 && o.col[1] > 10 && o.caps.some((c) => c[1] === 0) && o.caps.some((c) => c[1] === 1), o);
  t(`...and fight: rounds and missiles both ways (${o.fire.join(' / ')}), hits taken (${o.hit.join(' / ')}); tickets ${o.tk.join(' – ')} after ${o.t} s (the bleed and the losses)`,
    o.fire[0] > 20 && o.fire[1] > 20 && o.hit[0] + o.hit[1] >= 3 && o.tk[0] < 600 && o.tk[1] < 600, o);
  t(`...nobody on the Sound's shores or its bed (${o.bed} touches; at least ${o.shallow} m under a keel), nobody hit by their own side (${o.ff.length})`,
    o.bed === 0 && o.shallow >= 1 && o.ff.length === 0, o);
}

// 4. The zones' bleed: one side holding more zones than the other loses a ticket a second for each it holds fewer of
{
  const o = J(`(() => { const F = F3, B = Ship.battle, O = B.obj, tk = O.tk.slice();
    for (const z of O.zones) { z.own = 1; z.p = 1; }
    const keep = ships().map((v) => [v, v.ai.role]); for (const [v] of keep) v.ai.role = 'passive'; // (nobody moves the zones meanwhile)
    const sh = ships(); for (const v of sh) { v.__x = [v.x, v.y, v.z]; }
    go(F, 10); const d = [tk[0] - O.tk[0], tk[1] - O.tk[1]];
    for (const [v, r] of keep) v.ai.role = r;
    return JSON.stringify({ d, zones: O.zones.map((z) => z.id + z.own).join() }); })()`);
  t(`...the bleed: with the enemy holding all three zones your side loses about 3 tickets a second (${o.d[0]} in 10 s), theirs none from it (${o.d[1]})`,
    o.d[0] >= 27 && o.d[0] <= 33, o);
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
    globalThis.F7 = F;
    return JSON.stringify({ lost, dn, line, early, late, fresh: n !== me && n.name === me.name && !F.destroyed && !!Ship.battle, at: fromPad(n, 0), afloat: n.afloat, kept, sinking: !!me.fate && !me.dead, lostN: B.lost, spawnAt: n.spawnAt != null }); })()`);
  t(`you lost: −${o.lost} tickets, "${o.line}"; the respawn refused before ${5} s and done after, ${o.at} m from your start, the AI and your own hulk kept (still going down)`,
    o.lost >= 30 && o.dn === 1 && /^Sunk by .+ \(−\d+ tickets\)$/.test(o.line) && !o.early && o.late && o.fresh && o.at < 400 && o.afloat && o.kept && o.sinking && o.lostN === 1 && o.spawnAt, o);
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
    GroundAI.reset(F2); Flight.running = false;
    return JSON.stringify({ r, on, was, gb: gb === null, off, g }); })()`);
  t(`a room: practice refuses (${o.r}) and one on is put away; a naval battle leaves GroundAI.battle null, and a ground Practice Battle runs no naval one`,
    o.r === false && !o.on && !o.was && o.gb && o.off && o.g.ground && o.g.naval === null && o.g.ships === 0, o);
}

// ================================================================ the cost (§15)
// 12a. A floating craft's ground contact skips its hull's probes when its box's lowest point is clear of the bed (a
// [WP10b] early-out in Vessel.ground: in the Sound, 15-40 m deep, every long ship probed her whole hull each step). It
// changes nothing: an Arley at Flank across the Sound, a Cyclon driven onto Shetland's shore (aground) and a Zodiak run
// up the slipway, each 40 s with and without it, end in the very same state, bit for bit
{
  const o = J(`(() => { const out = [];
    const run = (key, place, tel, off) => { fresh(90); const F = world(), LR = Vessel.prototype.lowReach; if (off) Vessel.prototype.lowReach = () => Infinity;
      try { const v = F.start(designOf(key), { place }); Ship.setTel(v, tel); let bed = 0; go(F, 40, () => { if (v.contactTime > 0) bed++; });
        return { s: [v.x, v.y, v.z, v.vx, v.vy, v.vz, v.q.w, v.q.x, v.av ? v.av.x : 0].map((x) => x.toPrecision(17)).join(), bed }; } finally { Vessel.prototype.lowReach = LR; } };
    for (const [key, place, tel] of [['arley', { e: 16000, z: 4600, yaw: 0 }, 4], ['cyclon', { e: 17300, z: 2300, yaw: Math.PI / 2 }, 3], ['zodiak', { e: 3600, z: 0, yaw: Math.PI }, 2]]) {
      const a = run(key, place, tel, false), b = run(key, place, tel, true); out.push([key, a.s === b.s, a.bed, b.bed]); }
    return JSON.stringify(out); })()`);
  t(`...the bed's early-out changes nothing: ${o.map((r) => `${r[0]} ${r[1] ? 'identical' : 'DIFFERENT'} (aground ${r[2]} frames)`).join(', ')}`, o.every((r) => r[1] && r[2] === r[3]) && o.some((r) => r[2] > 0), o);
}
// 12. Six ships' physics and AI ($120k: your Arley Berk and five computer's ships, the allies 120-240 m off, the enemy
// 9.4 km: the LOD's), timed in a plain script as the page runs them (the test VM's globals cost several times a page's:
// navalai.test 16b), in CPU time, the best of three 10 s runs: the physics within the Hostile wave's budget for six
// ships (§15: 15 ms a second for four, so 22.5 ms for six), the AI's thinking (4 a second) within 0.1 ms a ship;
// asserted at 2× (a slow, shared machine)
{
  const fs = require('fs'), path = require('path'), src = (f) => fs.readFileSync(path.join(G.ROOT, 'js', f), 'utf8'), b = src('builder.js');
  const code = [src('util.js').replace(/const \$ =[\s\S]*$/, ''), src('space.js'), src('terrain.js'), `Terrain.setEarthData(require(${JSON.stringify(path.join(G.ROOT, 'test/lib/earth.js'))}).layers());`,
    src('parts.js'), src('vessel.js'), src('gear.js'), src('aim.js'), src('armour.js'), src('drone.js'), src('ship.js'), 'var Sound = new Proxy({}, { get: () => () => {} }); var FX = { add() {}, explosion() {}, sparks() {}, puff() {}, splash() {}, clear() {}, list: [], death() {}, flame() {}, smoke() {}, trail() {}, seed() {}, rnd() { return 0.5; }, q() { return 1; }, nq(n) { return n; }, dir() { return { x: 0, y: 0, z: 1 }; } }; var Settings = { get: (k) => ({ targets: \'off\' })[k] };',
    src('combat.js'), src('radar.js'), src('death.js'), src('gmode.js'), src('groundai.js'),
    b.match(/const TEMPLATES = \{[\s\S]*?\n\};/)[0], b.match(/function templateRows\(t\) \{[\s\S]*?\n\}/)[0], `
    const cpu = () => { const u = process.cpuUsage(); return (u.user + u.system) / 1000; };
    const F = { time: 0, vessels: [], active: null, running: true, destroyed: false, toast() {}, ripParts() {}, breakParts() {}, onDestroyed() {},
      start(design, opts) { const ps = partsFromDesign(design.parts), adjAll = buildAdjacency(ps), ctrl = findControlPart(ps), keep = componentOf(ctrl.id, adjAll), parts = ps.filter((p) => keep.has(p.id)), adj = new Map();
        for (const p of parts) adj.set(p.id, new Set([...adjAll.get(p.id)].filter((id) => keep.has(id))));
        const v = new Vessel(parts, adj, EARTH); v.name = design.name; v.kind = design.kind; v.stages = []; v.rebuildGroups(); v.sas = 'hold'; if (v.aimed.length) Aim.limits(v);
        const P = opts.place; v.placeOnSurface(EARTH, siteAngle(EARTH, P.e), 0, P.z, P.yaw || 0); Ship.launch(v, P);
        this.vessels = [v, ...(opts.keep || [])]; this.active = v; this.time = opts.time != null ? opts.time : 0; Combat.reset(this); return v; } };
    Ship.setSea('calm');
    Ship.practice({ F, money: 120000, design: null, seed: 81 });
    const near = (v) => { const A = F.active, d = Math.hypot(v.x - A.x, v.y - A.y, v.z - A.z); return v === A || d < 3000 || (v.hydro && (!!v.ai || !!v.fate) && d < SHIP.aiNear); };
    // (the physics as flight.js steps it: what is near, twice a 60 fps frame; the AI's frame (Ship.frame) once a frame, timed apart)
    let ai = 0;
    const run = (secs) => { for (let f = 0; f < secs * 60; f++) { for (let i = 0; i < 2; i++) { for (const v of F.vessels) if (!v.dead && near(v)) v.physicsStep(1 / 120, F); F.time += 1 / 120; } const a = cpu(); Ship.aiFrame(F, 1 / 60); ai += cpu() - a; } };
    run(5);
    const reps = []; for (let r = 0; r < 3; r++) { ai = 0; const a = cpu(); run(10); reps.push([(cpu() - a - ai) / 10, ai / 10]); }
    const best = reps.reduce((m, r) => (r[0] + r[1] < m[0] + m[1] ? r : m));
    console.log(JSON.stringify({ phys: +best[0].toFixed(1), ai: +best[1].toFixed(2), reps: reps.map((r) => r.map((x) => +x.toFixed(1))), n: F.vessels.filter((v) => !v.dead).length, on: !!Ship.battle, lod: F.vessels.filter((v) => v.ai && v.sh && v.sh.lodT != null).length }));`].join('\n;\n');
  const o = JSON.parse(require('child_process').execFileSync(process.execPath, ['-'], { input: code, encoding: 'utf8', maxBuffer: 1 << 24 }).trim().split('\n').pop());
  t(`cost: six ships' physics ${o.phys} ms a second of the sim (runs ${o.reps.map((r) => r[0]).join(', ')}; §15's Hostile wave budget for six: 22.5 ms), the battle's AI ${o.ai} ms a second (${(o.ai / 5 / 4).toFixed(3)} ms a think a ship: ≤ 0.1); asserted at 2×`,
    o.on && o.n === 6 && o.phys <= 45 && o.ai / 5 / 4 <= 0.2, o);
}
t.done();
