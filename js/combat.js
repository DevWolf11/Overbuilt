'use strict';
// Weapons, damage and targets. Guns, rockets, missiles and bombs fly as projectiles stepped with the physics;
// they hit the parts of craft (every part has health), targets and the ground, and explode. Around the space
// centre a target range waits: vehicles, radars and bunkers on the islands, boats at sea and drones in the
// air. In hostile mode the AA guns, SAM sites and frigates fire back and enemy fighters come hunting.

// Targets: how tough and big they are (m), and how they move (m/s).
const TARGET_KINDS = {
  tank: { name: 'Tank', hp: 600, r: 3.6, h: 2.6, speed: 4, land: true },
  truck: { name: 'Truck', hp: 220, r: 3.2, h: 2.8, speed: 9, land: true },
  radar: { name: 'Radar', hp: 320, r: 4, h: 6, land: true, emitter: true },
  bunker: { name: 'Bunker', hp: 1600, r: 6, h: 3.5, land: true },
  aa: { name: 'AA gun', hp: 380, r: 3.2, h: 3, land: true, aa: true, emitter: true },
  sam: { name: 'SAM site', hp: 420, r: 4, h: 4, land: true, sam: true, emitter: true },
  boat: { name: 'Patrol boat', hp: 520, r: 7, h: 3.5, speed: 7, sea: true },
  ship: { name: 'Frigate', hp: 3200, r: 20, h: 9, speed: 3, sea: true, aa: true, emitter: true, rsam: true, radar: 13000 }, // (its own radar guides its SAMs)
  drone: { name: 'Target drone', hp: 140, r: 3.2, h: 1.2, speed: 75, air: true },
};
const TARGET_LAYOUT = { tank: 3, truck: 3, radar: 2, bunker: 2, aa: 3, sam: 2, boat: 4, ship: 1, drone: 4 };
// The enemy fighter: a Falcon with only its cannon.
const RAIDER = [['jetF', 0, 2.2], ['fuselage', 0, 6], ['fuselageS', 0, 9], ['cockpitJet', 0, 12.1], ['wingDelta', 0.4, 5.8],
  ['canard', 0, 10.4], ['vtailTwin', -1.55, 2.2], ['gearR', 1.7, 5.2], ['gearR', 1.5, 11.3], ['cannon', -1.25, 8.6], ['flares', -1.2, 4.3]];

const Combat = (() => {
  const S = { shots: [], targets: [], flares: [], kills: 0, lock: null, lockT: 0, cand: null, toneT: 0, warnT: 0, wasFiring: false, spawned: false, fighterT: 0, smokeT: 0, warn: false, warnR: false, killFeed: [], cmAt: -9, gunKey: null, lockPid: 0, lockAt: 0,
    rwr: 0, threats: [], lockToneT: 0, smoke: [], gai: 0, rip: null, dr: false, sea: false, pd: false }; // (rip: rocket artillery's tapped ripple; rwr: the player's warning receiver, 0 none; threats: the missiles it hears, nearest first; smoke: smoke clouds; gai: ground AI on the go)
  const mpOn = () => typeof MP !== 'undefined' && MP.active; // in a multiplayer room (no AI targets, SAMs or fighters there)
  const mode = () => (mpOn() ? 'off' : Settings.get('targets') || 'practice');
  const hostile = () => mode() === 'hostile';
  const R = () => EARTH.radius;
  let seed = 1;
  const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const len = (x, y, z) => Math.sqrt(x * x + y * y + z * z);
  // (the big update) one credit rule for "the player did it": the player's craft, or one it carries (a drone launched
  // from it: o.carrier, undefined on every other craft), so a kill finished after the drone that started it died still
  // counts; and the tank that carries the drone flown (its counter-drone kit at work while its drone is up: P4-CTR-4).
  // And the AI fighters (bandits): every AI aircraft that is neither the ground AI's nor a drone.
  function byMe(o, sim) { const A = sim && sim.active; return !!o && !!A && (o === A || (!!o.carrier && o.carrier === A) || (!!A.carrier && o === A.carrier) || (!!o.ai && !!o.ai.wing && !!A.carrier && o.carrier === A.carrier)); } // ([C3] a carrier's AI aircraft: hers, so ours, while we fly her own plane too)
  function isFighter(o) { return !!o.ai && !o.ai.ground && !o.ai.drone && !o.ai.sea && !o.ai.ally; } // ([C3] never our side's: a carrier's air wing) // ([WP9] never a ship: the computer's ships are ai.sea)
  // which half of an aircraft's plain wing a hit at `at` (body coordinates) lands on: 1 for +z, -1 for -z (else undefined)
  function wingSide(v, p, at) { return isAirKind(v.kind) && p.def.wing && !p.def.wing.control ? Math.sign(v.toLocal(at.x, at.y, at.z).z - partZc(p)) || 1 : undefined; }

  // ---------------------------------------------------------------- health
  // Every part has health from its size; control parts (the pilot) are a little tougher.
  function maxHp(d) { return d.hp || (d.drone && d.drone.hp) || Math.round((60 + 220 * Math.sqrt(d.mass + (d.fuel || 0) * 0.25)) * (d.control ? 1.4 : 1)); } // (a drone part's own: one or two near bursts)
  function hpFrac(p) { return p.hp == null ? 1 : Math.max(0, p.hp) / (p.cut ? maxHp(p.def) * 0.5 : maxHp(p.def)); } // (a wing with half shot off: the half that's left, its own pool)
  // A damaged engine loses thrust; a damaged wing, lift.
  function engineK(p) { const f = hpFrac(p); return f >= 0.6 ? 1 : 0.3 + (0.7 * f) / 0.6; }
  function liftK(p) { const f = hpFrac(p); return f >= 0.7 ? 1 : 0.45 + (0.55 * f) / 0.7; }

  // (side: the half of an aircraft's plain wing the hit was on, 1 for +z, -1 for -z, when the shooter knows it: explode,
  // moveShot, a hit message; else undefined)
  function damage(v, p, amount, cause, sim, by, side) {
    if (!(amount > 0) || v.dead || v.remote || !v.parts.includes(p)) return; // (someone else's craft: only its owner hurts it, see MP.sendHit)
    if (v.foreign) return; // (someone else's falling hulk or its pieces, on our screen: only a picture)
    if (Death.partDead(p) && (isAirKind(v.kind) || v.ko)) return; // (a dead engine, a knocked-out cockpit or cab: nothing more to take)
    if (p.broken && p.def.module === 'crew') return; // (a crewman already dead)
    if (v.spawnAt != null && (sim.time || 0) - v.spawnAt < 4) return; // (a battle's spawn protection: 4 s)
    if (Death.airRule(v, p, cause) && !v.air0) Death.base(v); // (what the aircraft had when first hit: death.js; a crash's dent is no hit)
    if (p.hp == null) p.hp = maxHp(p.def);
    const before = hpFrac(p);
    p.hp -= amount * (1 - (p.def.armor || 0)); // armour plate turns most of it away
    if (by) { v.lastHitBy = by; v.lastHitAt = sim.time || 0; }
    if (v.gv) v.hurtAt = sim.time || 0; // (repairs wait until 6 s after the last hit)
    if (v.parked && sim.active && v === sim.active.carrier) { if (sim.active.kind === 'drone') Drone.alarm(sim); else if (typeof Carrier !== 'undefined') Carrier.alarm(sim); } // (the big update: our tank hit while its drone flies; [C2] our carrier while her plane flies)
    const after = hpFrac(p);
    if (by && cause !== 'fire' && byMe(by, sim) && v !== sim.active && (isAirKind(v.kind) || isGround(v.kind) || isSea(v.kind))) Death.hit(sim); // (our hit: the HUD's tick; a fire we lit burning on is no hit; [WP8] a ship too, S6)
    const own = v === sim.active && !v.ai; // (the player's own losses from this hit: one toast for all of it, death.js)
    if (own) Death.holdLost();
    try { hurtPart(v, p, cause, sim, by, side, before, after); } finally { if (own) Death.flushLost(); }
  }
  // damage()'s second half: what the player hears, and a part at zero
  function hurtPart(v, p, cause, sim, by, side, before, after) {
    // an aircraft's engine or fuel part (> 50 kg) knocked under 30 % by a hit (not a crash's dent or a crash's own
    // blasts: the air rule's gate): it may catch fire (death.js); the player hears what really happened (on fire, or
    // badly damaged), every other kind as before
    const c30 = before >= 0.3 && after < 0.3 && after > 0 && (p.def.thrust || p.fuel > 50), air = isAirKind(v.kind) && !p.def.gv && !Silly.on('hollywood');
    const lit = c30 && air && Death.airRule(v, p, cause) && Death.ignite(v, p, p.def.thrust ? FIRE.lit30.eng : FIRE.lit30.fuel, by || v.lastHitBy, sim, true);
    if (v === sim.active && !v.ai && !p.def.gv && cause !== 'fire' && !sim.destroyed) { // (the ground update's parts say what broke themselves: armour.js; a fire burning a part down was its own toast; dead, the end strip is the message)
      const k = c30 ? (!air || lit ? 'fire' : 'bad') : before >= 0.6 && after < 0.6 && after > 0 ? 'dmg' : null; // (in a hit window, one toast for all of it: death.js)
      const msg = k === 'fire' ? (!air ? `${p.def.name} on fire!` : `${p.def.name} on fire! ${p.def.thrust ? 'Throttle back or dive' : 'Dive'} to put it out`) : k === 'bad' ? `${p.def.name} badly damaged` : `${p.def.name} damaged`;
      if (k && !Death.lose(v, sim, { name: p.def.name, k, text: msg, p, v })) sim.toast(msg, 'warn');
    }
    if (p.hp <= 0) { if (p.def.gv && p.def.control) Armour.moduleDown(v, p, cause, sim); else destroyPart(v, p, cause, sim, side); } // (a ground vehicle's hull or turret: knocked out, the hulk stays)
  }
  // A part at zero health. An aircraft's (death.js, the air rule): torn off, an engine dead, half a wing off, the pilot
  // knocked out, and only now and then the whole craft blown up. Everything else (rockets, cars, Hollywood): engines,
  // tanks, loaded weapons and cockpits blow up; the rest break off. A pair goes up where each one hangs, its fuel shared
  // between them. The order of the lines is fixed (each package of the big update has its slot).
  function destroyPart(v, p, cause, sim, side) {
    if (p.def.shull && v.sh) { Ship.holedThrough(v, p, cause, sim); return; } // ([WP8] a ship's hull at 0 hp is holed through, never blown off: ship.js)
    if (innerRadar(p.def)) { // (a radar set at 0 hp stays where it is inside its nose, dead: the player hears it once, in the hit's one toast)
      if (!p.broken) { p.broken = true; const say = `${p.def.name} knocked out: radar out`; if (v === sim.active && !v.ai && sim.toast && !sim.destroyed && !Death.lose(v, sim, { name: p.def.name, k: 'out', text: say })) sim.toast(say, 'warn'); }
      return;
    }
    if (p.def.module) return Armour.moduleDown(v, p, cause, sim); // (a track, a gun's breech, a crew seat: broken, not gone)
    if (p.def.drone && (p.def.drone.warhead || p.def.weapon) && Drone.cookOff(v, p, cause, sim)) return; // (a drone's payload at 0 hp bursts, and the drone with it: drone.js)
    const n0 = sim.vessels ? sim.vessels.length : 0; // (the pieces it makes are pushed after these)
    let det = false; // (the rare mid-air detonation: today's body, then death.js's)
    if (Death.airRule(v, p, cause)) {
      const r = Death.airPart(v, p, cause, sim, side);
      if (r === true) { Death.afterAir(v, sim, n0); return; }
      det = r === 'det';
    }
    if (Death.groundPart(v, p, cause, sim)) return; // (an old car's cab: knocked out, the hulk stays)
    const b = v.body, zs = partZs(p), n = zs.length, at = (z) => v.toWorld(p.x, p.y, z);
    const wk = p.def.weapon && p.def.weapon.kind, fuel = p.fuel || 0, stores = wk === 'rocket' || wk === 'missile' || wk === 'bomb' ? p.ammo || 0 : 0;
    const boom = p.def.thrust || fuel > 50 || stores > 0 || p.def.control;
    if (RIP.n && p.def.gv && !boom) { let e = RIP.list.find((q) => q.v === v); if (!e) RIP.list.push((e = { v, sim, cause, parts: [] })); if (!e.parts.includes(p)) e.parts.push(p); return; } // (kit torn off by a hit: together, at its end)
    const legacy = n > 1 && Math.abs(partZ(p) - p.def.twinZ) < 5e-4; // (at its usual spread: one blast in the middle, as ever)
    const fat = (legacy ? [0] : zs).map(at), sat = (legacy ? [0] : stores && stores < n ? [nextSide(p) * partZ(p)] : zs).map(at); // (a pair's last store: on the side due to go next)
    const crash = !det && (cause === 'impact' || cause === 'heat'); // (a crash's dent, a burn-up: the blasts it sets off break aircraft the old way too)
    if (det) Death.DET.n++; // (its own blasts never roll for another)
    if (crash) Death.DET.crash++;
    try {
      if (boom) sim.breakParts(v, [p], cause);
      else sim.ripParts(v, [p], cause);
      if (fuel > 500) for (const w of fat) explode(b, w, 4 + Math.sqrt(fuel / fat.length) * 0.08, 45, null, sim, true); // the fuel goes up too (not quite a chain reaction)
      if (stores) for (const w of sat) explode(b, w, p.def.weapon.blast * 0.6, (p.def.weapon.dmg * 0.5) / sat.length, null, sim, true);
    } finally { if (det) Death.DET.n--; if (crash) Death.DET.crash--; }
    if (det) Death.detonated(v, p, sim, n0);
    else if (Death.airHit(v, cause)) Death.afterAir(v, sim, n0); // (a hit's old body: crippled or down? A crash keeps the old breakage alone)
    else Death.groundPieces(v, sim, n0, cause); // (a ground vehicle's: what the hit knocked off lies as junk, then sinks)
    if (v.ai && !v.control && !v.ai.down) aiDown(v, sim);
  }
  // (the ground update) While a hit or a blast lands (holdRips ... flushRips: Armour.apply, explode, a hit message), the
  // ground update's parts it breaks off (reactive bricks, skirts, slat cages, plates: nothing that explodes) wait, and go
  // at the end in one ripParts call per craft: one split, one toast, one bang, however many bricks one shell strips.
  // Old parts break off as they always have.
  // (the big update) RIP.id numbers the hit window (an explode, a hit message): an aircraft's rare mid-air detonation
  // rolls once per craft per window (death.js detRoll, Combat.ripWin)
  const RIP = { n: 0, list: [], id: 0 };
  function holdRips() { if (!RIP.n) RIP.id = (RIP.id || 0) + 1; RIP.n++; }
  function ripWin() { return RIP.n > 0 ? RIP.id : 0; }
  // (the big update) at the outermost end, the player's own losses in the window (and in the kit torn off now) go as one
  // toast: Death.flushLost
  function flushRips() {
    RIP.n = Math.max(0, RIP.n - 1);
    if (RIP.n) return;
    Death.holdLost();
    try { flushList(); } finally { Death.flushLost(); }
  }
  function flushList() {
    while (RIP.list.length) {
      const { v, sim, cause, parts } = RIP.list.shift(), on = new Map();
      for (const p of parts) { // (each from where it is now: a turret thrown meanwhile took its bricks with it)
        const o = v.parts.includes(p) ? v : (sim.vessels || []).find((q) => q.parts.includes(p));
        if (o && !o.dead) { if (!on.has(o)) on.set(o, []); on.get(o).push(p); }
      }
      for (const [o, ps] of on) {
        const n0 = sim.vessels ? sim.vessels.length : 0;
        sim.ripParts(o, ps, cause);
        if (Death.airHit(o, cause)) Death.afterAir(o, sim, n0); // (an aircraft: crippled or down?)
        else Death.groundPieces(o, sim, n0, cause); // (a ground vehicle's torn-off kit: junk, it sinks in time)
        if (o.ai && !o.control && !o.ai.down) aiDown(o, sim);
      }
    }
  }
  // Hitting the ground a bit too hard dents a part (once per bump) instead of breaking it outright.
  function impact(v, p, ratio, sim) {
    const now = sim.time || 0;
    if (p.bumpAt != null && now - p.bumpAt < 0.4) return;
    p.bumpAt = now;
    damage(v, p, maxHp(p.def) * (ratio - 0.75) * 1.6, 'impact', sim);
    if (v === sim.active && v.parts.includes(p)) Sound.hit();
  }

  // ---------------------------------------------------------------- hit tests
  // A part's boxes in part space: its rectangle, and across (z) its depth, wing span or wheel track around
  // where it sits; a pair, one box at each side (a thin pod a little fatter, to be hittable). A wing with half shot
  // off (p.cut: 1, its +z half gone; -1, its -z half), and the half that fell: only the half that's there.
  function boxesOf(p) {
    const r = partRect(p), d = p.def, hz = d.twinZ ? Math.max(d.w, 0.6) / 2 : d.wheel ? (d.wheel.track || 0) / 2 + 0.3 : partDepth(p) / 2;
    const lo = p.cut === -1 ? 0 : -hz, hi = p.cut === 1 ? 0 : hz; // (z + -hz is z - hz to the bit: an uncut part's boxes as ever)
    return partZs(p).map((z) => [r.l, r.r, r.b, r.t, z + lo, z + hi]);
  }
  function segBox(o, e, B) { // segment o->e against an axis-aligned box: entry fraction, or -1
    let t0 = 0, t1 = 1;
    for (let i = 0; i < 3; i++) {
      const a = i === 0 ? o.x : i === 1 ? o.y : o.z, d = (i === 0 ? e.x : i === 1 ? e.y : e.z) - a, lo = B[i * 2], hi = B[i * 2 + 1];
      if (Math.abs(d) < 1e-9) { if (a < lo || a > hi) return -1; continue; }
      let ta = (lo - a) / d, tb = (hi - a) / d;
      if (ta > tb) { const s = ta; ta = tb; tb = s; }
      if (ta > t0) t0 = ta;
      if (tb < t1) t1 = tb;
      if (t0 > t1) return -1;
    }
    return t0;
  }
  // closest approach of a segment to a point: [fraction along it, distance]
  function segPoint(ax, ay, az, bx, by, bz, px, py, pz) {
    const dx = bx - ax, dy = by - ay, dz = bz - az, l2 = dx * dx + dy * dy + dz * dz;
    const t = l2 > 0 ? clamp(((px - ax) * dx + (py - ay) * dy + (pz - az) * dz) / l2, 0, 1) : 0;
    return [t, len(ax + dx * t - px, ay + dy * t - py, az + dz * t - pz)];
  }
  // The first part of v a segment (body coordinates) passes through.
  function hitVessel(v, a, b) {
    const [, dc] = segPoint(a.x, a.y, a.z, b.x, b.y, b.z, v.x, v.y, v.z);
    if (dc > (v.reach || 10) + 2) return null;
    const la = v.toLocal(a.x, a.y, a.z), lb = v.toLocal(b.x, b.y, b.z);
    let best = null, bt = 2;
    for (const p of v.parts) for (const B of boxesOf(p)) {
      const t = segBox(la, lb, B);
      if (t >= 0 && t < bt) { bt = t; best = p; }
    }
    return best ? { p: best, t: bt } : null;
  }
  function targetCentre(e) { const u = 1 / (len(e.pos.x, e.pos.y, e.pos.z) || 1), k = e.def.h / 2; return { x: e.pos.x * (1 + k * u), y: e.pos.y * (1 + k * u), z: e.pos.z * (1 + k * u) }; }

  // ---------------------------------------------------------------- explosions
  // ours: our craft and its pieces (not someone else's, not AI, not a site on the range). [C5] And in a room our carrier's
  // AI aircraft (ai.wing, sent as our extra: o.craft): their rounds, missiles and blasts are ours to tell and to credit
  const ours = (o) => !!o && !!o.parts && !o.remote && (!o.ai || (!!o.ai.wing && !!o.craft));
  // An explosion's sight and sound only (also one someone else set off: netBoom).
  function boomFX(b, at, blast, quiet, sim) {
    const air = airDensity(b, Math.hypot(at.x, at.y, at.z) - b.radius) > 0.01;
    FX.explosion(b, at, { x: 0, y: 0, z: 0 }, clamp(blast / 5, 0.6, 9), air);
    if ((!quiet || blast > 10) && sim && sim.camAbs) { const c = sim.camAbs, bp = bodyPos(b, sim.time); if (len(bp.x + at.x - c.x, bp.y + at.y - c.y, (at.z || 0) - (c.z || 0)) < 6000) Sound.explode(); }
  }
  // (the big update's drones) An airburst round's look (fx 'ab': the anti-drone gun bursts ten a second, so not today's
  // fireball of 58 particles): one flash that lights nothing, four sparks and one grey puff, drawn from FX.rnd
  function abFX(b, at) {
    FX.add({ kind: 'flash', b, x: at.x, y: at.y, z: at.z, vx: 0, vy: 0, vz: 0, max: 0.08, size: 0.6, grow: 1.4, color: '#fff3c4', alpha: 1, nolight: true });
    for (let i = 0; i < 4; i++) { const d = FX.dir(), k = 8 + 14 * FX.rnd(); FX.add({ kind: 'spark', b, x: at.x, y: at.y, z: at.z, vx: d.x * k, vy: d.y * k, vz: d.z * k, max: 0.2 + 0.25 * FX.rnd(), size: 0.12, grow: 0, color: '#ffd27a', alpha: 1 }); }
    FX.add({ kind: 'smoke', b, x: at.x, y: at.y, z: at.z, vx: 0, vy: 0, vz: 0, max: 1.1 + 0.4 * FX.rnd(), size: 0.5, grow: 2.2, color: '#6e7279', alpha: 0.55, drag: 1.5, ease: 1 });
  }
  // (he: the blast's penetration against armour; spare: a craft it leaves alone, a shell's own just after firing;
  // fx: its look, undefined today's, 'ab' an airburst round's)
  // ([WP8] o: { under (a torpedo's: its holes tamped), inside (high explosive through a hull's plate), noHoles (a
  // magazine's: it tears its own) }: what the ships update's hulls make of it, ship.js blastHull)
  function explode(b, at, blast, dmg, by, sim, quiet, he, spare, fx, o) {
    if (fx === 'ab') abFX(b, at); else boomFX(b, at, blast, quiet, sim);
    // our own fire reaching someone else's craft goes to its owner as hits, one message per craft
    const mine = typeof MP !== 'undefined' && ours(by);
    if (mine && blast >= 8) MP.sendBoom(b, at, blast); // (for everyone to see)
    holdRips(); // (a plated craft's kit it strips goes in one piece, at the end)
    try {
      for (const v of sim.vessels.slice()) {
        if (v.dead || v === spare || v.body !== b || (v.remote && !mine) || v.wreck || v.foreign) continue; // (a wreck takes nothing more; someone else's falling hulk is only a picture)
        if (len(v.x - at.x, v.y - at.y, v.z - at.z) > (v.reach || 10) + blast) continue;
        // (armour: each part where it is, turrets turned, and what the blast's penetration overmatches: Armour.blastK)
        const hits = v.remote ? [] : null, mods = v.plated ? [] : null, sea = hits && v.sh ? { ho: [], fi: [] } : null; // ([WP11] sea: the holes and fires a ghost ship's owner is told of)
        if (mods) Armour.hot = true; // (high explosive: ammunition it reaches cooks off more easily)
        for (const p of v.parts.slice()) {
          if (!v.parts.includes(p)) continue;
          let d = Infinity;
          const hull = !!p.def.shull && !!v.sh; // ([WP8] a ship's hull part: to its nearest plate, 0 inside: ship.js)
          if (hull) d = Ship.hullDist(v, p, at);
          else {
            for (const z of partZs(p)) {
              const c = mods ? Aim.pose(v, p, { x: p.x, y: p.y, z }, { x: 0, y: 0, z: 0 }) : null, w = c ? v.toWorld(c.x, c.y, c.z) : v.toWorld(p.x, p.y, z);
              d = Math.min(d, len(w.x - at.x, w.y - at.y, w.z - at.z));
            }
            d -= Math.max(p.def.w, p.def.h) / 2;
          }
          if (d >= blast) continue;
          if (hull) { const x = Ship.blastHull(v, p, d, at, blast, by, sim, o); if (sea && x) { if (x.ho) sea.ho.push(x.ho); if (x.fi) sea.fi.push(x.fi); } } // ([WP8] the hole it tears there, tamped under the water; a fire if it burst inside; [WP11] another player's ship: for her owner)
          let k = dmg * Math.pow(1 - Math.max(0, d) / blast, 1.5);
          if (mods) { k = Armour.blastK(v, p, d, blast, k, he, mods, at); if (k == null) continue; Armour.tally(v, p, k); } // (tally: what the shooter's HUD hears)
          const side = wingSide(v, p, at); // (an aircraft's plain wing: the half the blast is on)
          if (hits) hits.push(side ? [p, k, side] : [p, k]); else damage(v, p, k, 'blast', sim, by, side);
        }
        if (mods) Armour.tallyMods(v, mods);
        if (mods && !hits) for (const [h, i, k] of mods) Armour.modDamage(v, h, i, k, sim, by, true);
        if (mods) Armour.hot = false;
        const tore = !!sea && (sea.ho.length > 0 || sea.fi.length > 0); // [WP11]
        if (hits && (hits.length || (mods && mods.length) || tore)) {
          // (a drone's own burst: toward it, so the hit marker points at the drone, not its owner's tank far off; P4-MP-3)
          const bl = spare && spare.kind === 'drone' ? len(at.x - v.x, at.y - v.y, at.z - v.z) : 0, dd = bl > 0.1 ? [(at.x - v.x) / bl, (at.y - v.y) / bl, (at.z - v.z) / bl] : null;
          if (tore) MP.sendHits(v, hits, 'blast', mods, dd, !!mods, sea); // [WP11]
          else if (mods) MP.sendHits(v, hits, 'blast', mods, dd, true); else MP.sendHits(v, hits, 'blast', null, dd);
        }
      }
    } finally { flushRips(); }
    if (mpOn()) return; // (no targets in multiplayer)
    for (const e of S.targets) {
      if (!e.alive) continue;
      const c = targetCentre(e), d = len(c.x - at.x, c.y - at.y, c.z - at.z) - e.def.r;
      if (d < blast) hitTarget(e, dmg * Math.pow(1 - Math.max(0, d) / blast, 1.5), by, sim);
    }
  }

  // ---------------------------------------------------------------- weapons on a craft
  // A craft's weapon systems: one per kind of weapon part (all its guns of one type fire together).
  function systems(v) {
    if (v._wsig === v.parts.length && v._ws) return v._ws;
    const map = new Map();
    for (const p of v.parts) {
      const w = p.def.weapon;
      if (!w || w.kind === 'flare' || w.kind === 'chaff' || w.kind === 'turret' || w.kind === 'smoke') continue; // flares, chaff, turrets and smoke work by themselves
      if (!map.has(p.type)) map.set(p.type, { key: p.type, def: p.def, w, parts: [] });
      map.get(p.type).parts.push(p);
    }
    v._ws = [...map.values()]; v._wsig = v.parts.length;
    if (v.wsel == null || v.wsel >= v._ws.length) v.wsel = 0;
    return v._ws;
  }
  const ammoOf = (sys) => sys.parts.reduce((s, p) => s + (p.ammo || 0), 0);
  // the longest reach of the craft's working radar parts (radar.js; no radar part, none: no magic radar)
  const radarOf = (v) => (typeof Radar !== 'undefined' ? Radar.radarOf(v) : 0);
  // an IRST ball (def.irst, the look-alike jets) sees engine heat: heat seekers lock on that share further away
  const irstOf = (v) => v.parts.reduce((m, p) => Math.max(m, p.def.irst || 0), 0);
  // a radar warning receiver (def.rwr) on board: 0 none, 1 basic (a missile is coming), 2 with a threat display (what kind,
  // from where and what to do)
  const rwrOf = (v) => (v && v.parts ? v.parts.reduce((m, p) => Math.max(m, p.def.rwr || 0), 0) : 0);
  // how far a weapon locks: a radar missile no further than the radar that guides it reaches (none aboard: no lock at
  // all, no 5 km fallback), a heat seeker further with an IRST
  function rangeOf(v, w) { return w.radar ? Math.min(w.range, typeof Radar !== 'undefined' ? Radar.guideRange(v) : 0) : w.seek === 'air' ? w.range * (1 + irstOf(v)) : w.range; }
  // How hard a craft is to see on radar (0..0.75): the stealthy share of its hull, less for each thing hung outside.
  // (Paint never counts: a part's skin is for looks only.)
  function stealthOf(v) {
    let a = 0, s = 0, ext = 0;
    for (const p of v.parts) {
      const d = p.def;
      if (d.wing || d.wheel || d.rwr || innerRadar(d) || (d.weapon && d.weapon.kind === 'chaff')) continue; // (a chaff dispenser, and a warning receiver's antennas, sit flush in the skin; a radar set sits inside a nose)
      if (d.pod || d.shape === 'missile' || d.shape === 'bomb' || d.shape === 'ecm') { if (p.ammo !== 0) ext++; continue; }
      if (d.doors && p.deployed > 0.05) ext++; // (bay or gun doors open to fire: it shows up like a store hung outside)
      const ar = d.w * d.h; a += ar; s += ar * (d.stealth || 0);
    }
    return a ? clamp(s / a - 0.12 * ext, 0, 0.75) : 0;
  }
  const jams = (v) => !!v && !!v.parts && v.parts.some((p) => p.def.ecm);
  // where a part sits across (part z): a pair's copy on one side (side ±1), else the part itself
  const zAt = (p, side) => (p.def.twinZ ? side * partZ(p) : partZ(p));
  // where on the part a round leaves: the muzzle, the pod's mouth, the store on the pylon (part space)
  function muzzle(p, side) {
    const d = p.def, z = zAt(p, side);
    if (d.bayRack) { const r = d.bayRack[clamp((p.ammo || 1) - 1, 0, d.bayRack.length - 1)], q = partPt(p, r[0], r[1]); return { x: q.x, y: q.y, z: z + r[2] }; } // (from its own place in the bay: the one the 3D model hides next)
    if (d.bay) { const q = partPt(p, d.w * 0.6, ((p.ammo || 0) % 2 ? 0.6 : -0.6)); return { x: q.x, y: q.y, z }; } // out of the belly
    const store = d.shape === 'missile' || d.shape === 'bomb', pod = d.shape === 'gunpod' || d.shape === 'rocketpod';
    const off = pod || store ? d.w * 0.12 : 0, ly = store ? 0 : d.h / 2;
    const q = partPt(p, off, ly);
    return { x: q.x, y: q.y, z };
  }
  // the side a part fires from next (+1 the right, -1 the left, 0 the middle): a pair of rocket pods alternates,
  // a pair's missiles and bombs leave as the 3D model lets them go (right, then left); one part, where it sits
  const sideOf = (z) => (z > 0.05 ? 1 : z < -0.05 ? -1 : 0);
  const nextSide = (p) => (!p.def.twinZ ? sideOf(partZ(p)) : p.def.weapon.kind === 'rocket' ? -(p.side || 1) : (p.ammo || 0) % 2 ? -1 : 1);
  // Racks and pods take turns: the next round leaves from the other side to the last one, from the rack that has
  // waited longest (p.relN: when it last let one go), so stores and pods all along both wings empty together.
  let relSeq = 0;
  function nextStore(sys) {
    const ready = sys.parts.filter((p) => (p.ammo || 0) > 0), far = ready.filter((p) => !sys.last || nextSide(p) !== sys.last);
    let best = null;
    for (const p of far.length ? far : ready) if (!best || (p.relN || 0) < (best.relN || 0)) best = p;
    if (best) sys.last = nextSide(best);
    return best;
  }
  // Doors (def.doors: a stealth plane's bays and gun): they snap open to fire and shut again a moment after the last
  // shot. p.deployed is how far open (0..1): the 2D and 3D doors show it, the other players get it (part states), and
  // while it is open stealthOf counts the part as a store hung outside. Stepped with the physics, for our own craft.
  const DOOR_HOLD = { gun: 0.35, missile: 1.4, bomb: 1.8 };
  function openDoors(p) { if (p.def.doors) p.doorT = DOOR_HOLD[p.def.weapon.kind] || 1; }
  function doorStep(v, h) {
    if (v._dsig !== v.parts.length) { v._dsig = v.parts.length; v._doors = v.parts.filter((p) => p.def.doors); }
    for (const p of v._doors) {
      if (!(p.doorT > 0) && !(p.deployed > 0)) continue;
      const open = p.doorT > 0;
      p.doorT = Math.max(0, (p.doorT || 0) - h);
      p.deployed = open ? Math.min(1, (p.deployed || 0) + h * 5) : Math.max(0, (p.deployed || 0) - h * 2.5); // (open in 0.2 s, shut in 0.4 s)
    }
  }
  function release(v, p) { // one store gone: lighter (and the pylon shows it)
    openDoors(p);
    p.relN = ++relSeq;
    p.ammo = Math.max(0, (p.ammo || 0) - 1);
    const each = p.def.weapon.each || 0;
    p.store = p.ammo * each;
    if (each >= 10) v.recompute(false);
  }

  function fireGun(v, p, h, enemy, sim, net) { // (net: someone else's gun, rounds for show only)
    const w = p.def.weapon, twin = !!p.def.twinZ;
    p.cool = (p.cool || 0) - h;
    while (p.cool <= 0 && (p.ammo || 0) > 0) {
      p.cool += 1 / w.rate;
      p.side = twin ? -(p.side || 1) : 0;
      // guns out along the wings are toed in to meet at the pipper, 600 m ahead (axis() only turns: unit in, unit out)
      const m = muzzle(p, p.side), wp = v.toWorld(m.x, m.y, m.z), ax = partAxis(p), cz = Math.abs(m.z) > 0.3 ? -m.z / 600 : 0, cl = Math.hypot(1, cz), dir = v.axis(ax.x / cl, ax.y / cl, cz / cl);
      const s = w.spread || 0.004, jx = (Math.random() - 0.5) * 2 * s, jy = (Math.random() - 0.5) * 2 * s, jz = (Math.random() - 0.5) * 2 * s;
      const dx = dir.x + jx, dy = dir.y + jy, dz = dir.z + jz, dl = len(dx, dy, dz);
      p.shots = (p.shots || 0) + 1;
      if (p.def.barrels) p.spin = ((p.spin || 0) + (TAU / p.def.barrels)) % TAU; // the barrels turn one along per round
      S.shots.push({ k: 'bullet', b: v.body, x: wp.x, y: wp.y, z: wp.z, vx: v.vx + (dx / dl) * w.speed, vy: v.vy + (dy / dl) * w.speed, vz: v.vz + (dz / dl) * w.speed,
        t: 0, life: 3, dmg: net ? 0 : w.dmg, blast: w.blast || 0, owner: v, tracer: w.blast || p.shots % 3 === 0, enemy, net: net ? v.remote : 0 });
      p.ammo--;
      if (!net) openDoors(p);
      if (p.shots % (w.blast ? 1 : 2) === 0 && len(wp.x - sim.active.x, wp.y - sim.active.y, wp.z - sim.active.z) < 3000) {
        FX.add({ kind: 'flash', b: v.body, x: wp.x, y: wp.y, z: wp.z, vx: v.vx, vy: v.vy, vz: v.vz, max: 0.05, size: 0.5, grow: 1.2, color: '#ffd27a', alpha: 1 });
        if (v === sim.active && (p.shots % (w.blast ? 1 : 3) === 0)) Sound.gun(!!w.blast);
      }
    }
    if (!(p.ammo > 0)) p.cool = 0;
  }
  function fireRocket(v, p, enemy, sim) {
    const w = p.def.weapon, A = p.def.aim; // (A: the ground update's rocket rails, off their rails along their aim)
    p.side = nextSide(p);
    let wp, dir;
    if (A) {
      wp = Aim.muzzle(v, p, v3()); dir = Aim.dir(v, p, v3());
      const k = w.spread || 0; // (a ripple spreads)
      if (k) { dir.x += (Math.random() - 0.5) * 2 * k; dir.y += (Math.random() - 0.5) * 2 * k; dir.z += (Math.random() - 0.5) * 2 * k; norm3(dir); }
    } else { const m = muzzle(p, p.side), ax = partAxis(p); wp = v.toWorld(m.x, m.y, m.z); dir = v.axis(ax.x, ax.y, 0); }
    const s = { k: 'rocket', b: v.body, x: wp.x, y: wp.y, z: wp.z, vx: v.vx + dir.x * w.speed, vy: v.vy + dir.y * w.speed, vz: v.vz + dir.z * w.speed,
      dx: dir.x, dy: dir.y, dz: dir.z, t: 0, life: 9, burn: w.burn, accel: w.accel, dmg: w.dmg, blast: w.blast, owner: v, enemy };
    if (A) { s.life = w.life || 9; s.he = w.he ?? 3 * (w.blast || 1); s.spare = v; s.gvp = true; if (w.coast != null) s.coast = w.coast; } // (high explosive: its blast through armour, also on a direct hit; its own launcher spared at the muzzle; gvp: it meets the props)
    S.shots.push(s);
    release(v, p);
    if (v === sim.active) Sound.burst(0.25, 1200, 0.4, 'bandpass');
    if (typeof MP !== 'undefined' && ours(v)) MP.sendShot(s); // (the others fly a copy)
    return s;
  }
  function launchMissile(v, p, target, sim) {
    const w = p.def.weapon, A = p.def.aim; // (A: the ground update's launchers: out of the tube along their aim, boosted)
    p.side = nextSide(p);
    let wp, dir, down;
    if (A) { wp = Aim.muzzle(v, p, v3()); dir = Aim.dir(v, p, v3()); down = { x: dir.x * ((w.boost || 0) / 4), y: dir.y * ((w.boost || 0) / 4), z: dir.z * ((w.boost || 0) / 4) }; }
    else { const m = muzzle(p, p.side), ax = partAxis(p); wp = v.toWorld(m.x, m.y, m.z); dir = v.axis(ax.x, ax.y, 0); down = v.kind === 'plane' ? v.axis(1, 0, 0) : { x: 0, y: 0, z: 0 }; }
    const s = { k: 'missile', b: v.body, x: wp.x, y: wp.y, z: wp.z, vx: v.vx + down.x * 4, vy: v.vy + down.y * 4, vz: v.vz + down.z * 4,
      dx: dir.x, dy: dir.y, dz: dir.z, t: 0, life: w.life || 24, burn: w.burn, accel: w.accel, vmax: w.vmax, turn: w.turn, dmg: w.dmg, blast: w.blast,
      seek: w.seek, heat: !w.radar && w.seek === 'air', glide: !!w.glide, target, owner: v, launcher: v, enemy: !!v.ai && !v.ai.ally, ...airframe(w) }; // ([C3] a carrier's AI aircraft's are ours)
    if (w.asm || w.vls) Ship.armShot(s, v, p, w, sim); // ([WP9] an anti-ship missile out of its canister, a SAM up out of its cell: ship.js)
    else if (A) { // a hot launch (the motor at once, guidance a moment later: no nose-dive off the rail), a shaped charge, its guidance
      s.coast = 0.05; s.gt = 0.2; s.spare = v; s.part = p; s.sim = sim; s.enemy = !!v.ai && !v.ai.ally; s.gvp = true;
      if (w.heat) s.pen = w.heat;
      if (w.tandem) s.tandem = true;
      if (w.he) s.he = w.he;
      if (w.seek === 'saclos') { s.saclos = true; s.target = null; } // (it rides the line of aim)
      else if (w.seek === 'top') { s.top = true; s.tgt = target; s.target = null; s.loft = w.loft || 150; } // (its own lock: no proximity burst short of the roof)
      else if (w.seek === 'clos') s.clos = true; // (the tracking radar steers it)
      else if (w.radar && w.seek === 'air') s.gr = true; // (semi-active on the tracking radar)
    } else if (w.radar && w.seek === 'air') { // (an aircraft's radar missile: active ones go on alone near the target when its radar has a data link)
      const rd = typeof Radar !== 'undefined' && Radar.mainRadar(v);
      s.act = w.active || 0; s.link = !!(rd && rd.R.guide >= 2);
    }
    if (!A && w.heat) { s.pen = w.heat; if (v.kind === 'drone') s.drone = 1; } // (the big update: a drone's mini missile, a shaped charge on an optical ground seeker; drone: armour.js's drone jet)
    S.shots.push(s);
    release(v, p);
    if (v === sim.active) { if (w.glide) Sound.separate(); else Sound.missile(); }
    if (typeof MP !== 'undefined' && ours(v) && MP.shared) MP.sendMissile(s, w); // (it is streamed to the others while it flies)
    return s;
  }
  function dropBomb(v, p, sim) {
    const w = p.def.weapon;
    p.side = nextSide(p);
    const m = muzzle(p, p.side), wp = v.toWorld(m.x, m.y, m.z), down = v.kind === 'plane' ? v.axis(1, 0, 0) : { x: 0, y: 0, z: 0 };
    const ax = partAxis(p), dir = v.axis(ax.x, ax.y, 0);
    const s = { k: 'bomb', b: v.body, x: wp.x, y: wp.y, z: wp.z, vx: v.vx + down.x * 2, vy: v.vy + down.y * 2, vz: v.vz + down.z * 2,
      dx: dir.x, dy: dir.y, dz: dir.z, t: 0, life: 90, dmg: w.dmg, blast: w.blast, cluster: w.cluster || 0, torpedo: !!w.torpedo, owner: v };
    if (w.he != null) s.he = w.he; // (the big update: a drone's grenades and bombs, their blast through armour)
    S.shots.push(s);
    release(v, p);
    if (v === sim.active) Sound.separate();
    if (typeof MP !== 'undefined' && ours(v)) MP.sendShot(s);
    return s;
  }
  // Flares: a pair of hot decoys; heat seekers chasing this craft may go for them instead. Released by hand
  // (countermeasures) they come with a chaff cloud too (free), for radar missiles.
  function flares(v, sim, chaff) {
    const p = v.parts.find((q) => q.def.weapon && q.def.weapon.kind === 'flare' && q.ammo > 0);
    if (!p) return false;
    const wp = v.toWorld(p.x, p.y, partZc(p)), out = [];
    for (const s of [-1, 1]) {
      const side = v.axis(0, 0, s), down = v.kind === 'plane' ? v.axis(1, 0, 0) : side, fp = p.def.twinZ ? v.toWorld(p.x, p.y, zAt(p, s)) : wp; // (a pair: each from its own side)
      out.push({ b: v.body, x: fp.x, y: fp.y, z: fp.z, vx: v.vx * 0.7 + side.x * 25 + down.x * 15, vy: v.vy * 0.7 + side.y * 25 + down.y * 15, vz: v.vz * 0.7 + side.z * 25 + down.z * 15, t: 0, life: 4, flare: true });
      p.ammo--;
      if (p.ammo <= 0) break;
    }
    if (chaff) out.push({ b: v.body, x: wp.x, y: wp.y, z: wp.z, vx: v.vx * 0.5, vy: v.vy * 0.5, vz: v.vz * 0.5, t: 0, life: 5, chaff: true });
    for (const f of out) { S.flares.push(f); if (typeof MP !== 'undefined') MP.sendFlares(v, f); } // (heat seekers weigh each flare against the craft: decoyed)
    if (v === sim.active) Sound.burst(0.2, 2400, 0.3, 'highpass');
    return true;
  }
  // Chaff from a dispenser: one bundle a press, bursting into a cloud that radar missiles may take for the craft
  // (str 2: wider and likelier than the cloud that comes with flares, and weighed only once the missile is close: decoyed).
  const dispenser = (v) => v.parts.find((q) => q.def.weapon && q.def.weapon.kind === 'chaff' && q.ammo > 0 && !q.def.weapon.side); // ([WP9] a ship's decoy launchers (side) fire their own rockets: Ship.decoy)
  function chaff(v, sim, p = dispenser(v)) {
    if (!p) return false;
    const wp = v.toWorld(p.x, p.y, partZc(p)), down = v.kind === 'plane' ? v.axis(1, 0, 0) : { x: 0, y: 0, z: 0 };
    const f = { b: v.body, x: wp.x, y: wp.y, z: wp.z, vx: v.vx * 0.5 + down.x * 6, vy: v.vy * 0.5 + down.y * 6, vz: v.vz * 0.5 + down.z * 6, t: 0, life: 5, chaff: true, str: 2 };
    release(v, p); // (a bundle lighter)
    S.flares.push(f);
    if (typeof MP !== 'undefined') MP.sendFlares(v, f);
    if (v === sim.active) Sound.burst(0.15, 1100, 0.3, 'bandpass');
    return true;
  }
  // Countermeasures by hand (key K, or the button), at most every 0.6 s: flares, and a bundle from a chaff dispenser
  // (without one, or once it is empty, the flares bring their own cloud, as they always did). A ground vehicle's smoke
  // launchers fire their salvo first (the ground update's SMOKE).
  function countermeasures(v, sim) {
    const now = sim.time || 0;
    if (!v || v.dead || v.remote || !v.parts.length || (now >= S.cmAt && now - S.cmAt < 0.6)) return false;
    const sm = !!v.gv && Aim.smoke(v, sim);
    const nv = !!v.gv && v.parts.some((q) => q.def.decoy || (q.def.weapon && q.def.weapon.side && q.def.weapon.kind === 'chaff')) && Ship.decoy(v, sim); // ([WP9] decoy rockets, torpedo noisemakers)
    const p = dispenser(v), fl = flares(v, sim, !p), ch = !!p && chaff(v, sim, p);
    if (!fl && !ch && !sm && !nv) return false;
    S.cmAt = now;
    return true;
  }
  // What a craft drops by itself against missile m (the AI, and flying solo): chaff against a radar missile (a
  // dispenser's bundle, else flares with their cloud), flares against a heat seeker.
  function autoCM(v, sim, m) {
    if (!(m.sarh || m.radar)) return flares(v, sim);
    const p = dispenser(v);
    return p ? chaff(v, sim, p) : flares(v, sim, true);
  }

  // A defensive turret: swings round to the nearest enemy plane or drone in its half of the sky (leading it)
  // and fires when its guns are on. Aim angles are kept on the part for the 3D model: yaw about the part's
  // x axis, elevation away from its mount. Only in the air: touching the ground or the water it parks its guns
  // and holds its fire (a field of turrets round a parked plane, or on a car, shot down anything that came near).
  function turretStep(v, p, h, F) {
    const w = p.def.weapon, k = p.rot & 3, C = F.catapult, grounded = (v.contactTime > 0 && !(v.sh && v.afloat && isSea(v.kind))) || (!!C && C.v === v && C.state !== 'done'); // (on a catapult: held on the deck; [WP9] S8: a ship afloat fires, the rule is for aircraft sat on the ground or the water: a flying boat holds)
    let best = null, bd = w.range;
    if (!grounded) for (const c of candidates(v, 'air', F)) { const d = len(c.x - v.x, c.y - v.y, c.z - v.z); if (d < bd) { bd = d; best = c.ref; } }
    if (!grounded && v.sh && v.afloat && isSea(v.kind) && S.sea) for (const o of Ship.airFoes(v, F, bd)) { const d = len(o.x - v.x, o.y - v.y, o.z - v.z); if (d < bd) { bd = d; best = o; } } // ([WP9] afloat, a ship's own foes in the air too: the computer's aircraft)
    const want = grounded ? { yaw: 0, el: 0 } : { yaw: p.aimYaw || 0, el: p.aimEl || 0 };
    let on = false;
    if (best) {
      const tp = refPos(best), tof = bd / w.speed, at = v.toWorld(p.x, p.y, partZc(p));
      const ax = tp.x + (tp.vx - v.vx) * tof - at.x, ay = tp.y + (tp.vy - v.vy) * tof - at.y, az = tp.z + (tp.vz - v.vz) * tof - at.z;
      const o = v.toLocal(v.x, v.y, v.z), q = v.toLocal(v.x + ax, v.y + ay, v.z + az);
      let lx = q.x - o.x, ly = q.y - o.y; const lz = q.z - o.z;
      for (let i = 0; i < k; i++) { const t2 = lx; lx = ly; ly = -t2; } // into the turret's own (unturned) frame
      const el = Math.atan2(-lx, Math.hypot(ly, lz));
      if (el > -0.12) { want.yaw = Math.atan2(lz, ly); want.el = Math.max(0, el); on = true; }
    }
    // slew at up to 2.5 rad/s
    const dy = Math.atan2(Math.sin(want.yaw - (p.aimYaw || 0)), Math.cos(want.yaw - (p.aimYaw || 0))), de = want.el - (p.aimEl || 0), m = 2.5 * h;
    p.aimYaw = (p.aimYaw || 0) + clamp(dy, -m, m); p.aimEl = (p.aimEl || 0) + clamp(de, -m, m);
    p.gunOn = on && Math.abs(dy) <= 0.06 && Math.abs(de) <= 0.06 && p.ammo > 0; // (sent to the other players)
    if (p.gunOn) turretFire(v, p, h, F, false, false);
  }
  // A turret's guns along its aim (net: someone else's, rounds for show only).
  function turretFire(v, p, h, F, enemy, net) {
    const w = p.def.weapon, k = p.rot & 3;
    p.cool = (p.cool || 0) - h;
    if (p.cool > 0) return;
    p.cool += 1 / w.rate;
    // the guns' direction back in the vessel's frame
    const ce = Math.cos(p.aimEl || 0), gx0 = -Math.sin(p.aimEl || 0), gy0 = ce * Math.cos(p.aimYaw || 0), gz = ce * Math.sin(p.aimYaw || 0);
    let gx = gx0, gy = gy0;
    for (let i = 0; i < k; i++) { const t2 = gx; gx = -gy; gy = t2; }
    if (p.def.twinZ) p.side = -(p.side || 1); // (a pair: each side in turn)
    const dir = v.axis(gx, gy, gz), wp = v.toWorld(p.x, p.y, zAt(p, p.side)), s = w.spread;
    const dx = dir.x + (Math.random() - 0.5) * s, dyy = dir.y + (Math.random() - 0.5) * s, dz = dir.z + (Math.random() - 0.5) * s;
    p.shots = (p.shots || 0) + 1;
    S.shots.push({ k: 'bullet', b: v.body, x: wp.x + dir.x * 1.5, y: wp.y + dir.y * 1.5, z: wp.z + dir.z * 1.5, vx: v.vx + dx * w.speed, vy: v.vy + dyy * w.speed, vz: v.vz + dz * w.speed,
      t: 0, life: 2.5, dmg: net ? 0 : w.dmg, blast: 0, owner: v, tracer: p.shots % 2 === 0, enemy, net: net ? v.remote : 0 });
    p.ammo--;
    if (v === F.active && p.shots % 3 === 0) Sound.gun(false);
  }

  // ---------------------------------------------------------------- the player's trigger and lock
  const noLink = (v) => !!(v && v.kind === 'drone' && v.dl && v.dl.lost);
  function playerFrame(F, dt) {
    const v = F.active;
    if (!v || !v.parts.length || F.destroyed) { S.lock = S.cand = null; F.fireTap = false; return; } // (a press while lost is spent here, never kept for the next craft: P5-MODES-1)
    const sys = systems(v), cur = sys[v.wsel];
    const cut = noLink(v); // (a drone with its link lost: no command gets through, FIRE included; P4-CTR-1)
    const trig = !!F.firing && !cut, edge = ((trig && !S.wasFiring) || F.fireTap) && !cut, up = !trig && S.wasFiring; // (a tap shorter than a frame still counts)
    S.wasFiring = trig; F.fireTap = false;
    if (!cur) { S.lock = S.cand = null; S.rip = null; return; }
    const w = cur.w;
    if (S.rip && (S.rip.key !== cur.key || v.ko)) S.rip = null;
    if (w.kind === 'rocket' && cur.def.aim) { // rocket artillery (§7.6): a tap ripples what the rails hold (another tap stops it); held, it ripples until let go
      const now = F.time || 0, R = S.rip;
      if (edge) {
        if (R && R.on) { R.on = false; R.mute = true; } // (the tap that stops it fires nothing while it is held)
        else {
          const n = cur.parts.reduce((a, p) => a + (!p.broken && p.ammo > 0 ? p.ammo : 0), 0);
          S.rip = n ? { key: cur.key, on: true, at: now, mute: false, n } : null;
        }
      }
      const tapped = S.rip && S.rip.on && !S.rip.said && (up || (edge && !trig)) && now - S.rip.at <= 0.4;
      if (up && S.rip) { S.rip.mute = false; if (S.rip.on && now - S.rip.at > 0.4) S.rip.on = false; } // (held, not tapped: letting go stops it)
      if (tapped && S.rip.n > 1) { S.rip.said = true; F.toast(`Ripple: ${S.rip.n} rockets · ${typeof Controls !== 'undefined' ? (Controls.touch ? 'tap FIRE' : `press ${Keys.k('fire')}`) : 'press V'} again to stop`); }
      if (S.rip && !S.rip.on && !S.rip.mute) S.rip = null;
    }
    // missiles lock on to whatever sits nearest the nose, inside the seeker's cone and range
    if (w.kind === 'missile' && (w.asm || w.vls)) { // ([WP9] an anti-ship missile at the ship under the crosshair (or ahead); a vertical-launch SAM at the fire-control radar's lock)
      S.cand = S.lock = w.vls ? Aim.lockTarget(v) : Ship.asmTarget(v, F); S.lockT = 0; S.lockR = false;
    } else if (w.kind === 'missile' && cur.def.aim && (w.seek === 'saclos' || w.radar)) { // (a wire-guided missile has no seeker; a ground radar SAM rides the tracking radar's lock)
      S.cand = S.lock = w.radar ? Aim.lockTarget(v) : null; S.lockT = 0; S.lockR = false;
    } else if (w.kind === 'missile') {
      // heat seekers see a hot target further (and a cold one, or one seen from the front, much closer);
      // radar needs the craft's own radar to see the target (radar.js: its cone, reach, look-down, not notching) and
      // keeps its lock anywhere within its field; the target the player picked (I, a tap) wins over the nearest the nose
      const range = rangeOf(v, w), fwd = cur.def.aim ? Aim.aimDir(v, undefined, F) : v.kind === 'drone' ? Drone.camDir(v, F) : noseDir(v), air = w.seek === 'air', heat = air && !w.radar, sarh = air && w.radar;
      const cands = candidates(v, w.seek, F), ir = (heat || w.seek === 'top') && S.smoke.length > 0; // (smoke hides a target from an IR seeker)
      const RD = typeof Radar !== 'undefined' ? Radar : null, pick = RD ? RD.S.pick : null, rs = (t) => !!RD && RD.sees(v, t, refPos(t), 'guide') === true;
      let best = null, ba = w.cone;
      const held = sarh && S.lock && (!pick || pick === S.lock) && cands.some((c) => c.ref === S.lock);
      if (held && rs(S.lock) && !chaffBreaks(v, S.lock)) best = S.lock;
      else {
        if (held && S.lockR && RD) RD.lost(F); // (a held radar lock gone: notching, out of reach or the cone, the ground, chaff)
        for (const c of cands) {
          const dx = c.x - v.x, dy = c.y - v.y, dz = c.z - v.z, d = len(dx, dy, dz);
          if (d > (w.seek === 'top' ? range * hotK(c.ref) : range) || d < (air ? 350 : 150)) continue; // (a turbine's exhaust is seen further off)
          if (heat && d > range * clamp(Math.sqrt(irSig(c.ref, v)), 0.2, 1)) continue;
          if (sarh && !rs(c.ref)) continue;
          if (ir && Aim.smokeBlocks(v, c)) continue;
          const ang = Math.acos(clamp((dx * fwd.x + dy * fwd.y + dz * fwd.z) / d, -1, 1));
          if (pick && c.ref === pick && ang < w.cone) { best = c.ref; break; }
          if (ang < ba) { ba = ang; best = c.ref; }
        }
      }
      if (best && best === S.cand) S.lockT += dt; else { S.cand = best; S.lockT = 0; }
      // (a radar lock takes the main radar's time, longer against a jammer; a heat seeker cued by a radar holding the target 0.6 s)
      S.lock = best && S.lockT > (w.lockT || (w.radar ? (RD ? RD.lockTime(v, best) : 1.4 * (best.parts && jams(best) ? 2 : 1)) : RD && RD.has(best) ? 0.6 : 0.9)) ? best : null;
      S.lockR = !!w.radar; // (a radar lock warns its target; a heat seeker is passive)
      S.toneT -= dt;
      if (S.cand && S.toneT <= 0) { Sound.tone(S.lock ? 1250 : 820, S.lock ? 0.09 : 0.06, S.lock ? 0.06 : 0.035); S.toneT = S.lock ? 0.1 : 0.32; }
    } else { S.lock = S.cand = null; S.lockT = 0; }
    if (trig && !edge && w.naval && w.kind === 'tgun' && cur.def.aim) { Aim.fire(v, cur, dt, F, S.lock); return; } // ([WP9] a naval gun fires while FIRE is held, as fast as it loads)
    if (!edge) return;
    const whole = () => { const q = nextStore(cur); return q && !q.broken ? q : cur.parts.find((r) => !r.broken && r.ammo > 0) || null; }; // ([WP9] the next store of a launcher not shot to pieces)
    if (w.kind === 'torp') { // ([WP9] torpedo tubes: the next tube with one left, out over its side)
      const p = whole();
      if (!p) { F.toast(`${cur.def.name}: empty`); return; }
      if (!Aim.manned(v)) { F.toast('No gunner to fire'); return; }
      Ship.fireTorp(v, p, F);
      return;
    }
    if (w.kind === 'missile' && (w.asm || w.vls)) { // ([WP9] anti-ship missiles and vertical-launch SAMs)
      const p = whole();
      if (!p) { F.toast(`${cur.def.name}: empty`); return; }
      if (w.vls && !S.lock) { F.toast(Aim.kit(v).track ? 'Lock a target with the Fire-Control Radar first (L)' : 'The vertical launcher needs a Fire-Control Radar aboard', 'warn'); return; }
      if (w.asm && !S.lock) F.toast('No ship in sight ahead: the missile flies on and looks for one');
      launchMissile(v, p, S.lock, F);
      return;
    }
    // (the ground update's main guns and launchers: one round if one is loaded, from rounds in the racks too, so no
    // "empty" while it reloads; they say themselves why they can't)
    if (cur.def.aim && (w.kind === 'tgun' || w.kind === 'missile')) { Aim.fire(v, cur, dt, F, S.lock); return; }
    if (!cur.parts.some((p) => (p.ammo || 0) > 0)) { F.toast(`${cur.def.name}: empty`); return; }
    if (w.kind === 'missile' && w.radar && w.seek === 'air' && typeof Radar !== 'undefined') { // (an aircraft's radar missile: its radar guides it)
      const rd = Radar.mainRadar(v);
      if (!rd) { if (!Radar.S.said.nr) { Radar.S.said.nr = true; F.toast(`No radar to guide the ${cur.def.name}: they fly straight. Fit a radar set (builder: Radar tab).`, 'warn'); } } // (it goes, unguided)
      else if (S.lock && Radar.busy(v, S.lock)) { const n = rd.R.tws; F.toast(`Radar busy: the ${rd.p.def.name} guides missiles at ${n} target${n > 1 ? 's' : ''} at a time`, 'warn'); return; }
    }
    if (w.kind === 'missile') launchMissile(v, nextStore(cur), S.lock, F);
    else if (w.kind === 'bomb') dropBomb(v, nextStore(cur), F);
    else if (w.kind === 'warhead') Drone.detonate(v, F, null, null, null, 'fire'); // (a drone's warhead set off by hand, armed only: drone.js)
  }
  const noseDir = (v) => { const a = v.pilot.F; return v.axis(a.x, a.y, a.z); };
  // A chaff cloud's reach around the target and its odds of fooling a radar (vr: the target's speed along the beam;
  // under 80 m/s it is crossing it): the cloud that comes with flares 250 m, about 1 in 7 (3 in 5 crossing the beam);
  // a dispenser's bundle (str 2) 400 m, also about 1 in 7 (3 in 4 crossing); its edge is the reach and that it waits for
  // the missile (decoyed).
  const chaffR = (f) => (f.str > 1 ? 400 : 250);
  const chaffOdds = (f, vr) => (f.str > 1 ? (vr < 80 ? 0.75 : 0.15) : vr < 80 ? 0.6 : 0.15); // (a bundle's edge: reach, waiting for the missile, and crossing)
  // chaff near a radar-locked target can break the lock (each cloud once)
  const chaffSeen = new WeakSet();
  function chaffBreaks(v, t) {
    const tp = refPos(t);
    if (!tp) return false;
    for (const f of S.flares) {
      if (!f.chaff || chaffSeen.has(f) || len(f.x - tp.x, f.y - tp.y, f.z - tp.z) > chaffR(f)) continue;
      chaffSeen.add(f);
      const d = len(tp.x - v.x, tp.y - v.y, tp.z - v.z) || 1, vr = Math.abs((tp.vx * (tp.x - v.x) + tp.vy * (tp.y - v.y) + tp.vz * (tp.z - v.z)) / d);
      if (Math.random() < chaffOdds(f, vr)) { S.cand = null; S.lockT = 0; return true; }
    }
    return false;
  }
  // what a seeker can lock on to: planes in the air (bandits, drones), or things on the ground and at sea
  // (and the other players' craft, enemies only: in the air for air seekers, on the ground or cars for the rest)
  // (the ground update: ground vehicles of any ground kind; the local ground AI's on the ground (not their wrecks, which
  // are cold); and for anti-radar seekers, any vehicle whose search or tracking radar works: an emitter too)
  function candidates(v, seek, F) {
    const out = [], foes = typeof MP !== 'undefined' ? MP.enemyGhosts().filter((g) => !g.hiddenUntilSnap) : [];
    if (seek === 'air') {
      for (const o of F.vessels) if (o !== v && !o.dead && isFighter(o) && !o.ai.down && o.control && !o.landed) out.push({ x: o.x, y: o.y, z: o.z, ref: o }); // (a bandit shot down, its pilot alive, is no target)
      for (const e of S.targets) if (e.alive && e.def.air) out.push({ ...e.pos, ref: e });
      for (const g of foes) if (g !== v && !g.landed && !isGround(g.kind) && !isSea(g.kind) && !g.afloat) out.push({ x: g.x, y: g.y, z: g.z, ref: g }); // ([WP9] a ship, or a flying boat on the water, is a surface contact: never in the air list)
      if (S.dr && v) for (const d of Drone.threats(v, F)) if (!d.remote) out.push({ x: d.x, y: d.y, z: d.z, ref: d }); // (the big update: the drones hostile to v, its own side's never; a peer's drone ghost comes with foes)
    } else {
      for (const e of S.targets) if (e.alive && !e.def.air && (seek !== 'radar' || e.def.emitter)) { const c = targetCentre(e); out.push({ ...c, ref: e }); }
      if (seek !== 'radar') for (const g of foes) if (g !== v && !g.wreck && (g.landed || isGround(g.kind) || isSea(g.kind) || g.afloat)) out.push({ x: g.x, y: g.y, z: g.z, ref: g }); // ([WP9] ships too)
      if (S.gai || seek === 'radar') for (const o of F.vessels) {
        if (o === v || o.dead || o.wreck || !o.gv || (o.remote && !foes.includes(o))) continue;
        const ground = !!(o.ai && o.ai.ground && !o.ai.ally && o.control && !o.ko); // (not our side's, in a practice battle)
        if (seek === 'radar' ? (o.remote || ground) && emits(o) : ground) out.push({ x: o.x, y: o.y, z: o.z, ref: o });
      }
      // [WP9] ships afloat (S.sea: a hydro vessel in play), foes of v: for ground, sea, IR and TV seekers, and anti-radar
      // ones while a radar of hers works (an emitter)
      if (S.sea && v) for (const o of F.vessels) if (o.sh && o.afloat && !o.remote && !o.wreck && !(o.ai && o.ai.ground) && Ship.foe(v, o) && (seek !== 'radar' || emits(o))) out.push({ x: o.x, y: o.y, z: o.z, ref: o });
    }
    return out;
  }
  // a ground vehicle's radar, working: something an anti-radar missile can home on
  const emits = (o) => o.parts.some((p) => (p.def.searchRadar || p.def.trackRadar) && !p.broken);
  function refPos(t) { // where a missile's target is, and how fast it moves
    if (!t) return null;
    if (t.flare) return { x: t.x, y: t.y, z: t.z, vx: t.vx, vy: t.vy, vz: t.vz, alive: t.t < t.life };
    if (t.def) { const c = targetCentre(t); return { x: c.x, y: c.y, z: c.z, vx: t.vel ? t.vel.x : 0, vy: t.vel ? t.vel.y : 0, vz: t.vel ? t.vel.z : 0, alive: t.alive }; }
    if (t.k === 'missile') return { x: t.x, y: t.y, z: t.z, vx: t.vx, vy: t.vy, vz: t.vz, alive: !t.dead }; // ([WP9] S3: a missile a SAM is guided at)
    return { x: t.x, y: t.y, z: t.z, vx: t.vx, vy: t.vy, vz: t.vz, alive: !t.dead && t.parts.length > 0 };
  }

  // ---------------------------------------------------------------- stepping projectiles (with the physics)
  function step(h, F) {
    const v = F.active;
    if (v && !v.remote) doorStep(v, h);
    // guns and rocket pods fire while the trigger is held (rocket artillery also on its own once tapped: S.rip)
    let cur = v && v.parts.length && !F.destroyed && !noLink(v) && (F.firing || S.rip) ? systems(v)[v.wsel] : null;
    const rip = cur && S.rip && S.rip.key === cur.key ? S.rip : null;
    if (cur && (rip ? (F.firing ? rip.mute : !rip.on) : !F.firing)) cur = null;
    if (cur && cur.w.kind === 'gun') for (const p of cur.parts) fireGun(v, p, h, false, F);
    else if (cur && cur.w.kind === 'rocket' && cur.def.aim) { // (rocket artillery: its crew lays and ripples it, broken or unmanned it fires nothing)
      Aim.fire(v, cur, h, F, null);
      if (S.rip && !cur.parts.some((p) => !p.broken && p.ammo > 0)) S.rip = null; // (the rails are empty: the ripple is over)
    }
    else if (cur && cur.w.kind === 'rocket') {
      S.rocketT = (S.rocketT || 0) - h;
      if (S.rocketT <= 0) { const p = nextStore(cur); if (p) { fireRocket(v, p, false, F); S.rocketT = 1 / cur.w.rate; } } // (the pods ripple in turn)
    }
    if (typeof MP !== 'undefined' && MP.shared) {
      // the others fire our gun for show: tell them when it starts and stops (and switches, and when we go down)
      const key = cur && cur.w.kind === 'gun' ? cur.key : null;
      if (key !== S.gunKey) { if (S.gunKey) MP.sendGun(S.gunKey, false); if (key) MP.sendGun(key, true); S.gunKey = key; }
      if (v) netGuns(h, F);
    }
    for (const o of F.vessels) if (o.ai && o.aiFire && !o.dead && o.control) for (const p of o.parts) if (p.def.weapon && p.def.weapon.kind === 'gun') fireGun(o, p, h, !o.ai.ally, F); // ([C3] a carrier's AI aircraft's rounds are ours)
    if (v && v.parts.length && !F.destroyed && v.turrets !== 0) {
      let n = 0;
      for (const p of v.parts) if (p.def.weapon && p.def.weapon.kind === 'turret') { n++; turretStep(v, p, h, F); }
      if (!n) v.turrets = 0; // none on board: stop looking (a rebuilt craft is a new vessel)
    }
    if (S.dr) Drone.step(h, F); // (the big update's drones: fuses, docking, the counter-drone kit; drone.js)
    // the ground update's aimed guns and launchers (the player's and the ground AI's), and smoke clouds
    if ((v && v.aimed && v.aimed.length) || S.gai || S.sea) Aim.stepAll(F, h); // ([WP9] S.sea: the computer's ships aim too)
    if (S.smoke.length) Aim.smokeStep(h);
    // a jammer: enemy missiles tracking the craft lose it now and then (not at the last moment)
    if (v && jams(v)) for (const m of S.shots) if (m.k === 'missile' && m.enemy && !m.net && m.target === v && len(m.x - v.x, m.y - v.y, m.z - v.z) > 1200 && Math.random() < 0.35 * h) m.target = null;
    for (const t of S.targets) if (t.firing) aaFire(t, h, F);
    const keep = [];
    for (const s of S.shots) if (moveShot(s, h, F)) keep.push(s); else if (s.k === 'missile') s.dead = true; // ([WP9] gone: no SAM or radar holds it)
    S.shots = keep;
    for (const f of S.flares) { f.t += h; f.vx *= 1 - 0.6 * h; f.vy *= 1 - 0.6 * h; f.vz *= 1 - 0.6 * h; const r = len(f.x, f.y, f.z), g = (f.b.mu / (r * r)) * h; f.vx -= (f.x / r) * g; f.vy -= (f.y / r) * g; f.vz -= (f.z / r) * g; f.x += f.vx * h; f.y += f.vy * h; f.z += f.vz * h; }
    S.flares = S.flares.filter((f) => f.t < f.life);
  }
  // The other players' guns and turrets: rounds for show (what they hit is for their owners to say).
  function netGuns(h, F) {
    for (const [, P] of MP.peers) {
      netGhostGuns(P.ghost, P, h, F);
      if (P.x && P.x.size) for (const E of P.x.values()) netGhostGuns(E.ghost, P, h, F); // (the big update: their drone's too; a gun key fires that type on every craft of theirs)
    }
  }
  function netGhostGuns(g, P, h, F) {
    if (!g || g.dead || !g.parts.length || g.hiddenUntilSnap) return;
    const foe = typeof Net !== 'undefined' && MP.enemy(Net.me, g.remote);
    for (const p of g.parts) {
      if (p.def.cuas && p.gunOn) { Drone.netFire(g, p, h, F); continue; } // (the big update: an anti-drone gun or laser at work, for show)
      const w = p.def.weapon;
      if (!w || !(p.ammo > 0)) continue;
      if (w.kind === 'gun' && (g.craft >= 4 ? p.gunOn : P.gun && P.gun[p.type])) fireGun(g, p, h, foe, F, true); // ([C5] their carrier's AI aircraft (c 4-11): each gun as its owner's part state says, not their gun key)
      else if (w.kind === 'turret' && p.gunOn) turretFire(g, p, h, F, foe, true);
      else if (w.kind === 'agun' && p.gunOn) Aim.netFire(g, p, h, F, foe); // (an aimed automatic gun, along its aim as we see it)
    }
  }
  function moveShot(s, h, F) {
    if (s.k === 'shell') return Armour.moveShell(s, h, F); // (the ground update's shells: armour.js)
    if (s.k === 'torp') return swim(s, h, F);
    if (s.k === 'stor') return Ship.torpStep(s, h, F); // ([WP9] a ship's torpedo: ship.js)
    if (s.dead) return false; // ([WP9] a missile a CIWS or a SAM killed)
    if (s.netId != null) return moveReplica(s, h, F);
    if (s.uw != null) return underwater(s, h, F); // ([WP8] a bomb gone into the sea beside a ship, S4)
    const b = s.b, r0 = len(s.x, s.y, s.z), g = b.mu / (r0 * r0);
    s.t += h;
    const spare = s.t < 0.6 ? s.spare : undefined; // (a ground launcher's own blast doesn't hurt it at the muzzle)
    if (s.t > s.life) { if (s.k === 'missile' && !s.net) explode(b, s, s.blast * 0.4, 0, s.owner, F, true, s.he, spare); return false; }
    const rho = airDensity(b, r0 - b.radius);
    let spd = len(s.vx, s.vy, s.vz);
    let pulled = 0;
    if (s.k === 'missile' || s.k === 'rocket') {
      // the motor lights after tm and guidance starts at tg (0.35 s clear of the launcher; ground launchers sooner)
      const tm = s.coast ?? (s.k === 'missile' ? 0.35 : 0), tg = s.gt ?? 0.35, motor = s.t > tm && s.t < tm + s.burn;
      if (s.k === 'missile' && s.t > tg) {
        if (s.asm) { // ([WP9] an anti-ship missile flies itself (ship.js); its seeker, active, may take chaff for the ship)
          Ship.asmStep(s, h, F);
          const t = s.target, tp = t && !t.flare ? refPos(t) : null;
          if (tp && tp.alive) { let rx = tp.x - s.x, ry = tp.y - s.y, rz = tp.z - s.z; const d = len(rx, ry, rz) || 1; rx /= d; ry /= d; rz /= d; if (d < 4000 && decoyed(s, t, tp, rx, ry, rz, d)) Ship.asmLured(s, t, F); } // (taken in by chaff: it flies at the cloud)
        } else if (s.vls && Ship.vlsStep(s, h, F)) { /* ([WP9] a vertical-launch SAM out of its cell and over) */ }
        else if (s.air) pulled = guideAir(s, h, spd, rho); else guide(s, h, spd);
      }
      if (motor) { s.vx += s.dx * s.accel * h; s.vy += s.dy * s.accel * h; s.vz += s.dz * s.accel * h; }
      spd = len(s.vx, s.vy, s.vz);
      if (s.air) { // past its top speed the drag climbs steeply; turning hard costs speed, more so in thin air
        let loss = spd > s.vmax ? (spd - s.vmax) * 1.5 * h : 0;
        if (pulled > 0.5) { const q = 0.5 * rho * spd * spd; loss += s.bleed * pulled * pulled * 9.81 * clamp(QREF / Math.max(q, 1), 0.5, 3) * h; }
        if (loss > 0) { const k = Math.max(0, spd - loss) / (spd || 1); s.vx *= k; s.vy *= k; s.vz *= k; spd *= k; }
      } else if (s.vmax && spd > s.vmax) { const k = s.vmax / spd; s.vx *= k; s.vy *= k; s.vz *= k; spd = s.vmax; }
      if (!s.glide && Math.random() < h * (motor ? 60 : 8) && F.warpIdx <= 1) {
        if (s.big) FX.add({ kind: 'smoke', b, x: s.x, y: s.y, z: s.z, vx: 0, vy: 0, vz: 0, max: motor ? 5 : 1.6, size: 0.9, grow: 6, color: '#eef1f4', alpha: 0.7 }); // (the frigate's SAM: a thick white trail)
        else FX.add({ kind: 'smoke', b, x: s.x, y: s.y, z: s.z, vx: 0, vy: 0, vz: 0, max: motor ? 2.2 : 1, size: 0.5, grow: 3.5, color: '#d8dce2', alpha: 0.55 });
      }
      if (motor && Math.random() < h * 40) FX.add({ kind: 'fire', b, x: s.x, y: s.y, z: s.z, vx: -s.dx * 20, vy: -s.dy * 20, vz: -s.dz * 20, max: 0.12, size: 0.5, grow: 0.6, color: '#ffd27a', alpha: 1 });
    }
    // drag (rounds lose speed slowly; bombs are slippery) and gravity
    const kd = (s.air ? s.drag : s.k === 'bullet' ? 0.00012 : s.k === 'bomb' ? 0.00003 : 0.00006) * rho * spd * h;
    s.vx -= s.vx * kd + (s.x / r0) * g * h; s.vy -= s.vy * kd + (s.y / r0) * g * h; s.vz -= s.vz * kd + (s.z / r0) * g * h;
    if (s.k !== 'missile' && s.k !== 'rocket') { const l = len(s.vx, s.vy, s.vz) || 1; s.dx = s.vx / l; s.dy = s.vy / l; s.dz = s.vz / l; }
    const a = { x: s.x, y: s.y, z: s.z }, e = { x: s.x + s.vx * h, y: s.y + s.vy * h, z: s.z + s.vz * h };
    // craft (a copy of someone else's round hits nothing: its owner says what it hit)
    let hit = null, ht = 2, hv = null;
    for (const o of s.net ? [] : F.vessels) {
      if (o.dead || o.body !== b || (o === s.owner && s.t < 1.5)) continue;
      const q = o.plated ? Armour.hitFirst(o, a, e) : hitVessel(o, a, e);
      if (q && q.t < ht) { ht = q.t; hit = q.p; hv = o; }
    }
    // targets
    let ht2 = 2, he = null;
    for (const t of s.net ? [] : S.targets) {
      if (!t.alive || t === s.owner) continue;
      const c = targetCentre(t), [ft, d] = segPoint(a.x, a.y, a.z, e.x, e.y, e.z, c.x, c.y, c.z);
      if (d < t.def.r && ft < ht2) { ht2 = ft; he = t; }
    }
    if (hit && hv.wreck && ht <= ht2) { FX.sparks(b, lerp3(a, e, ht), { x: hv.vx, y: hv.vy, z: hv.vz }, 3); return false; } // (a wreck is solid, and takes nothing more)
    const armed = !s.arm || s.t >= s.arm;
    if (!armed && hit) { // too close to have armed: a dud that only knocks
      const side = wingSide(hv, hit, lerp3(a, e, ht));
      if (!hv.remote) damage(hv, hit, s.dmg * 0.1, 'shot', F, s.owner, side);
      else if (typeof MP !== 'undefined' && ours(s.owner)) MP.sendHit(hv, hit, s.dmg * 0.1, 'shot', side);
      FX.sparks(b, a, { x: hv.vx, y: hv.vy, z: hv.vz }, 6);
      return false;
    }
    // missiles burst when they pass close: the proximity fuse
    if (s.k === 'missile' && s.target && !hit && !he && armed) {
      const tp = refPos(s.target);
      if (tp && tp.alive) { const [ft, d] = segPoint(a.x, a.y, a.z, e.x, e.y, e.z, tp.x, tp.y, tp.z); if (d < (s.prox || s.blast * 0.45) && !(s.vls && ft > 1 - 1e-9)) { const at = lerp3(a, e, ft); explode(b, at, s.blast, s.dmg, s.owner, F, undefined, s.he, spare); if (s.target.k === 'missile') Ship.samKill(s, s.target, F); return false; } } // ([WP9] prox: a vertical-launch SAM's fuze, which waits for its closest pass (still closing at the step's end: the next step); S3: a missile it bursts beside is killed with p 0.7)
    }
    // (the big update) an anti-drone gun's airburst round bursts as it passes within ab m of its drone (or on it), a
    // light burst with no harm to armour (he 2): drone.js's gun fires them
    if (s.ab && s.tgt && !s.net && (!hit || hv === s.tgt) && !he) {
      const tp = refPos(s.tgt);
      if (tp && tp.alive) { const [ft, d] = segPoint(a.x, a.y, a.z, e.x, e.y, e.z, tp.x, tp.y, tp.z); if (d < s.ab) { explode(b, lerp3(a, e, ft), s.abR, s.abD, s.owner, F, true, 2, undefined, 'ab'); return false; } }
    }
    // the props that stop shells (props.js: houses, walls, rocks, containers...) stop every shot: bullets puff stone, wood,
    // earth or leaves, or spark off metal; rockets, missiles and bombs burst there with their usual blast (a copy of
    // someone else's only shows it). The ground update's own rockets and missiles build the map on the spot if need be
    // (Props.shell); every other shot looks only at what is built (Props.shot: where there's none, a look at a bitset)
    if (b === EARTH && typeof Props !== 'undefined') {
      const pt = s.gvp && !s.net ? Props.shell(a, e) : Props.shot(a, e);
      if (pt >= 0 && (!hit || pt < ht) && (!he || pt < ht2)) { propShot(s, b, lerp3(a, e, pt), F, spare); return false; }
    }
    if (hit && ht <= ht2) {
      const at = lerp3(a, e, ht);
      if (s.asm && hv.sh) return Ship.asmHit(s, hv, hit, at, F); // ([WP9] an anti-ship missile through a ship's side: it bursts inside)
      if (hv.plated && hit.def.gv) return Armour.legacyHit(s, hv, hit, at, F); // (a ground vehicle's new part, armoured or not (a brick, a gun, a sight): armour.js decides what gets through, and the blast)
      const side = s.blast ? undefined : wingSide(hv, hit, at); // (an aircraft's plain wing: the half the round hit)
      if (s.blast) explode(b, at, s.blast, s.dmg, s.owner, F, s.k === 'bullet', s.he, spare);
      else if (hv.remote) { FX.sparks(b, at, { x: hv.vx, y: hv.vy, z: hv.vz }, 3); if (typeof MP !== 'undefined' && ours(s.owner)) MP.sendHit(hv, hit, s.dmg, 'shot', side); } // (its owner takes the damage)
      else { damage(hv, hit, s.dmg, 'shot', F, s.owner, side); FX.sparks(b, at, { x: hv.vx, y: hv.vy, z: hv.vz }, 3); if (hv === F.active) Sound.hit(); }
      return false;
    }
    if (he) {
      const at = lerp3(a, e, ht2);
      if (s.blast) explode(b, at, s.blast, s.dmg, s.owner, F, s.k === 'bullet', s.he, spare);
      else { hitTarget(he, s.dmg, s.owner, F); FX.sparks(b, at, { x: 0, y: 0, z: 0 }, 3); }
      return false;
    }
    // the ground (or the sea)
    const L = Terrain.locate(b, e.x, e.y, e.z, {}), gh = b.ocean ? Math.max(0, Terrain.surfaceAt(b, L.a, L.z)) : Terrain.surfaceAt(b, L.a, L.z);
    if (s.cluster && L.r < b.radius + gh + 150 && s.t > 1) { burst(s, e, F); return false; } // a cluster bomb opens 150 m up
    if (L.r < b.radius + gh) {
      const water = b.ocean && Terrain.waterAt(b, L.a, L.z);
      if (s.torpedo && water && !s.net) { // gently enough and it swims; too fast and it breaks up
        const n = { x: e.x / L.r, y: e.y / L.r, z: e.z / L.r };
        FX.splash(b, e, n, 4);
        if (len(s.vx, s.vy, s.vz) > 110) { if (s.owner === F.active) F.toast('Torpedo broke up: drop it slower', 'warn'); return false; }
        const vn = s.vx * n.x + s.vy * n.y + s.vz * n.z, hx = s.vx - n.x * vn, hy = s.vy - n.y * vn, hz = s.vz - n.z * vn, hl = len(hx, hy, hz) || 1;
        Object.assign(s, { k: 'torp', x: e.x, y: e.y, z: e.z, dx: hx / hl, dy: hy / hl, dz: hz / hl, life: s.t + 100, run: 0 });
        return true;
      }
      if (S.sea && water && s.k === 'bomb' && s.blast > 0 && !s.net && seaNear(b, e, s.blast + 20, F)) { // ([WP8] S4: beside a ship it goes on down and bursts under the water, the near miss that springs her plates)
        FX.splash(b, e, { x: e.x / L.r, y: e.y / L.r, z: e.z / L.r }, 4);
        s.x = e.x; s.y = e.y; s.z = e.z; s.uw = 0.5;
        return true;
      }
      if (s.blast > 0 && s.net) { if (s.blast < 8) boomFX(b, e, s.blast, true, F); } // (a big one: its owner's boom shows it)
      else if (s.blast > 0) explode(b, e, s.blast, s.dmg, s.owner, F, s.k === 'bullet', s.he, spare);
      else if (Math.random() < 0.35) {
        const n = { x: e.x / L.r, y: e.y / L.r, z: e.z / L.r };
        if (water) FX.splash(b, e, n, 2); else FX.puff(b, e, { x: n.x * 3, y: n.y * 3, z: n.z * 3 }, 1, '#9a8f7c');
      }
      return false;
    }
    s.x = e.x; s.y = e.y; s.z = e.z;
    return true;
  }
  const lerp3 = (a, e, t) => ({ x: a.x + (e.x - a.x) * t, y: a.y + (e.y - a.y) * t, z: a.z + (e.z - a.z) * t });
  // [WP8] (S4) is a ship afloat within d m of the point P (her hull's reach)? And a bomb gone into the sea beside one: it
  // sinks on at 10 m/s for 0.5 s and bursts there, tamped (holes ×SHIP.HOLE.tamp: ship.js blastHull)
  function seaNear(b, P, d, F) { for (const o of F.vessels) if (o.sh && !o.dead && o.body === b && len(o.x - P.x, o.y - P.y, o.z - P.z) - (o.reach || 10) < d) return true; return false; }
  function underwater(s, h, F) {
    s.uw -= h; s.t += h;
    const r = len(s.x, s.y, s.z) || 1;
    s.x -= (s.x / r) * 10 * h; s.y -= (s.y / r) * 10 * h; s.z -= (s.z / r) * 10 * h;
    if (s.uw > 0) return true;
    explode(s.b, { x: s.x, y: s.y, z: s.z }, s.blast, s.dmg, s.owner, F, false, s.he, undefined, undefined, { under: true });
    return false;
  }
  // a shot into a prop (Props.hit: what it met): a blast bursts there (a copy: its look only, a big one shown by its
  // owner's boom, as on the ground); a plain round stops in it, with a puff of what the prop is made of, or sparks
  const PROP_PUFF = { stone: '#a49c8c', wood: '#7a5f42', earth: '#9a8a68', leaf: '#5d7a3e' };
  function propShot(s, b, at, F, spare) {
    if (s.blast > 0 && s.net) { if (s.blast < 8) boomFX(b, at, s.blast, true, F); return; }
    if (s.blast > 0) { explode(b, at, s.blast, s.dmg, s.owner, F, s.k === 'bullet', s.he, spare); return; }
    if (F.warpIdx > 1 || Math.random() > 0.6) return; // (not every round of a burst: the ground's own is a third)
    const m = Props.matOf(Props.hit), r = len(at.x, at.y, at.z) || 1;
    if (m === 'metal') FX.sparks(b, at, { x: 0, y: 0, z: 0 }, 3);
    else FX.puff(b, at, { x: (at.x / r) * 2.5, y: (at.y / r) * 2.5, z: (at.z / r) * 2.5 }, 1.5, PROP_PUFF[m] || PROP_PUFF.stone);
  }
  // A cluster bomb's casing splits: its bomblets scatter and fall on their own.
  function burst(s, at, F) {
    FX.explosion(s.b, at, { x: s.vx, y: s.vy, z: s.vz }, 0.8, true);
    for (let i = 0; i < s.cluster; i++) {
      const a = Math.random() * TAU, k = 3 + Math.random() * 9, up = len(at.x, at.y, at.z);
      const ex = { x: -at.y / up, y: at.x / up, z: 0 }, el = len(ex.x, ex.y, ex.z) || 1, nx = ex.x / el, ny = ex.y / el, nz = ex.z / el;
      const ox = (at.y * nz - at.z * ny) / up, oy = (at.z * nx - at.x * nz) / up, oz = (at.x * ny - at.y * nx) / up; // the other horizontal direction
      const cx = Math.cos(a) * k, cy = Math.sin(a) * k;
      S.shots.push({ k: 'bomb', small: true, b: s.b, x: at.x, y: at.y, z: at.z, vx: s.vx + nx * cx + ox * cy, vy: s.vy + ny * cx + oy * cy, vz: s.vz + nz * cx + oz * cy,
        dx: 0, dy: 0, dz: 0, t: 1, life: 60, dmg: s.dmg, blast: s.blast, owner: s.owner });
    }
  }
  // A torpedo runs just under the surface at 30 m/s, turning towards the nearest boat or ship within 4 km.
  function swim(s, h, F) {
    const b = s.b;
    s.t += h; s.run += h;
    if (s.t > s.life) return false;
    let best = null, bd = 4000;
    for (const t of S.targets) if (t.alive && t.def.sea) { const d = len(t.pos.x - s.x, t.pos.y - s.y, t.pos.z - s.z); if (d < bd) { bd = d; best = t; } }
    const ship = S.sea ? Ship.torpPick(s, bd, F) : null, bp = ship || (best && best.pos); // ([WP9] with ships in play, the nearest hostile one afloat)
    const r = len(s.x, s.y, s.z), nx = s.x / r, ny = s.y / r, nz = s.z / r;
    if (bp && s.run > 1) {
      let tx = bp.x - s.x, ty = bp.y - s.y, tz = bp.z - s.z;
      const k = tx * nx + ty * ny + tz * nz; tx -= nx * k; ty -= ny * k; tz -= nz * k;
      const tl = len(tx, ty, tz) || 1, m = Math.min(1, 0.6 * h);
      s.dx += (tx / tl - s.dx) * m; s.dy += (ty / tl - s.dy) * m; s.dz += (tz / tl - s.dz) * m;
    }
    const k = s.dx * nx + s.dy * ny + s.dz * nz; s.dx -= nx * k; s.dy -= ny * k; s.dz -= nz * k;
    const dl = len(s.dx, s.dy, s.dz) || 1; s.dx /= dl; s.dy /= dl; s.dz /= dl;
    const a = { x: s.x, y: s.y, z: s.z }, sp = 30;
    s.x += s.dx * sp * h; s.y += s.dy * sp * h; s.z += s.dz * sp * h;
    const r2 = len(s.x, s.y, s.z), k2 = (b.radius - 1.2) / r2; s.x *= k2; s.y *= k2; s.z *= k2; // just under the surface
    s.vx = s.dx * sp; s.vy = s.dy * sp; s.vz = s.dz * sp;
    if (S.sea && Ship.torpHit(s, a, F)) return false; // ([WP9] into a ship's hull, or under her keel)
    for (const t of S.targets) {
      if (!t.alive || !t.def.sea) continue;
      const c = targetCentre(t), [, d] = segPoint(a.x, a.y, a.z, s.x, s.y, s.z, c.x, c.y, c.z);
      if (d < t.def.r + 2) { explode(b, s, s.blast, s.dmg, s.owner, F); FX.splash(b, s, { x: nx, y: ny, z: nz }, 14); return false; }
    }
    const L = Terrain.locate(b, s.x, s.y, s.z, {});
    if (!Terrain.waterAt(b, L.a, L.z) || Terrain.heightAt(b, L.a, L.z) > -2) { explode(b, s, s.blast * 0.5, s.dmg * 0.3, s.owner, F, true); return false; } // ran aground
    if (Math.random() < h * 6 && F.warpIdx <= 1) FX.splash(b, { x: s.x * (1 + 1.2 / r2), y: s.y * (1 + 1.2 / r2), z: s.z * (1 + 1.2 / r2) }, { x: nx, y: ny, z: nz }, 1);
    return true;
  }
  // Lead pursuit: steer for where the target will be when the missile gets there, as hard as the airframe
  // allows; a heat seeker that loses sight of its target flies on blind.
  // ---------------------------------------------------------------- air-to-air seekers (and SAMs)
  // Inspired by War Thunder: the motor burns for a few seconds and then the missile coasts, losing speed to drag
  // and to every turn; the fins only pull their full g with enough air flowing past; the seeker sees only so far
  // off the nose and can only swing so fast; heat seekers can be decoyed by flares (more easily when the target
  // throttles back), and radar missiles need the launcher's radar on the target all the way: turn away, fly low
  // across its beam ("notching") or drop chaff, and they go dumb. They arm a moment after launch.
  const QREF = 0.5 * 1.225 * 400 * 400; // the dynamic pressure at which the fins give their full g
  function airframe(w) {
    if (w.seek !== 'air') return {};
    const radar = !!w.radar;
    return { air: true, sarh: radar, drag: w.drag || (radar ? 1.1e-4 : 1.6e-4), bleed: w.bleed || 0.012, gimbal: w.gimbal || (radar ? 1.1 : 0.6),
      track: w.track || (radar ? 1.0 : 0.7), arm: w.arm != null ? w.arm : 0.6, irccm: w.irccm || 0, nav: 4, cm: new WeakSet(), lostT: 0, notchT: 0, trackT: 0 };
  }
  // How much further a heat seeker locks on to a ground vehicle: its hottest running engine's def.engine.ir (a gas
  // turbine's exhaust, 1.25), else 1.
  function hotK(o) {
    let k = 1;
    if (o && o.parts) for (const p of o.parts) if (p.def.engine && p.def.engine.ir > k && !p.broken) k = p.def.engine.ir;
    return k;
  }
  // How bright a craft is to a heat seeker looking from `from` (1: a fighter jet at full dry power seen from
  // behind): its engines by thrust and afterburner (propellers and rotors run cooler) plus the warm airframe;
  // from the side about a third of that, head-on a tenth (unless the afterburner is lit).
  function irSig(o, from) {
    if (!o || !o.parts) return 1; // a target drone
    let e = 0, ab = 0;
    for (const p of o.parts) if (p.def.thrust && p.firing > 0) {
      const air = p.def.air;
      e += p.firing * p.def.thrust * (1 + 1.5 * (p.ab || 0)) * (air && (air.kind === 'prop' || air.kind === 'rotor') ? 0.5 : 1) * (p.def.irK || 1); // (irK: a flat or serrated nozzle hides some heat)
      ab = Math.max(ab, p.ab || 0);
    }
    let sig = e / 120 + 0.08;
    if (from) {
      const dx = o.x - from.x, dy = o.y - from.y, dz = o.z - from.z, d = len(dx, dy, dz) || 1, f = noseDir(o);
      const c = (dx * f.x + dy * f.y + dz * f.z) / d, head = 0.1 + 0.2 * ab; // c = 1: we see its tail
      sig *= c >= 0 ? 0.35 + 0.65 * c : 0.35 + (0.35 - head) * c;
    }
    return sig;
  }
  // (What an aircraft's radar sees is radar.js's Radar.sees: its radar parts' cones, reach, look-down and notch gates.)
  // how far a radar of range R sees t, d away: less for a stealthy craft (st: its stealth, if known), and for a jamming
  // one beyond 5 km (less so for a radar that resists jamming: eccm)
  function radarReach(R, t, d, eccm = 0, st) {
    let r = R * (1 - (st != null && st >= 0 ? st : t.parts ? stealthOf(t) : 0));
    if (t.parts && jams(t) && d > 5000) r = Math.max(5000, r * (0.7 + 0.3 * eccm));
    return r;
  }
  // a craft low down (below the radar at o, or under 300 m) moving across the beam is lost in the ground clutter (a radar
  // R that can't look down loses it there at any speed; R's notch gate, else 40 m/s)
  function clutter(o, t, tp, dx, dy, dz, d, R) {
    if (t.parts) {
      const vr = (tp.vx * dx + tp.vy * dy + tp.vz * dz) / d; // (its speed along the beam over the ground: the clutter's doppler is zero)
      const low = len(tp.x, tp.y, tp.z) < len(o.x, o.y, o.z) - 50 || (t.groundAltitude ? t.groundAltitude() < 300 : false);
      if (low && R && !R.down) return 'clutter';
      if (low && Math.abs(vr) < (R ? R.notch : 40)) return 'notch';
    }
    return true;
  }
  // A ship's radar (it guides the frigate's SAMs): all round from its mast, out to def.radar (less for a stealthy or
  // jamming craft, as above), never through the ground, and lost in the clutter like any radar. memo (the missile it
  // guides) keeps the line of sight over the ground for a quarter of a second. True, 'notch' or false.
  function siteSees(e, t, tp, memo) {
    if (!e || !e.alive || !e.def.radar || !tp || !tp.alive) return false;
    const o = mastOf(e), dx = tp.x - o.x, dy = tp.y - o.y, dz = tp.z - o.z, d = len(dx, dy, dz) || 1;
    if (d > radarReach(e.def.radar, t, d)) return false;
    let clear;
    if (memo && memo.losAt != null && memo.t - memo.losAt < 0.25) clear = memo.los;
    else { clear = clearLine(o, tp, d); if (memo) { memo.losAt = memo.t; memo.los = clear; } }
    return clear ? clutter(o, t, tp, dx, dy, dz, d) : false;
  }
  function mastOf(e) { const u = 1 / (len(e.pos.x, e.pos.y, e.pos.z) || 1), k = e.def.h + 12; return { x: e.pos.x * (1 + k * u), y: e.pos.y * (1 + k * u), z: e.pos.z * (1 + k * u) }; }
  // nothing in the way between o and p, d apart (on Earth): the ground (or the sea) sampled every 150 m or so (step: an
  // aircraft radar's coarser look, radar.js, at most 40 samples)
  const LOC = {};
  function clearLine(o, p, d, step = 150) {
    const n = clamp(Math.ceil(d / step), 4, step > 150 ? 40 : 120);
    for (let i = 1; i < n; i++) {
      const k = i / n, L = Terrain.locate(EARTH, o.x + (p.x - o.x) * k, o.y + (p.y - o.y) * k, o.z + (p.z - o.z) * k, LOC);
      if (L.r < EARTH.radius + Math.max(0, Terrain.surfaceAt(EARTH, L.a, L.z)) + 4) return false;
    }
    return true;
  }
  // Countermeasures the seeker sees around the target, each weighed once: a flare against the craft's heat, a chaff
  // cloud (radar missiles) by chaffOdds. The cloud that comes with flares is weighed the moment the seeker sees it (and
  // wasted if it is too far from the target then); a dispenser's bundle waits until the missile is within 4 km and
  // the cloud near the target, so one dropped early isn't lost.
  function decoyed(s, t, tp, rx, ry, rz, d) {
    for (const f of S.flares) {
      if (s.cm.has(f) || (s.heat ? !f.flare : !f.chaff)) continue;
      const fx = f.x - s.x, fy = f.y - s.y, fz = f.z - s.z, fd = len(fx, fy, fz) || 1;
      if (fd > d + 800 || (fx * rx + fy * ry + fz * rz) / fd < Math.cos(s.heat ? 0.3 : 0.15)) continue;
      if (f.str > 1) {
        if (d > 4000 || len(f.x - tp.x, f.y - tp.y, f.z - tp.z) > chaffR(f)) continue;
        s.cm.add(f);
        if (Math.random() < chaffOdds(f, Math.abs(tp.vx * rx + tp.vy * ry + tp.vz * rz))) { s.target = null; return true; }
        continue;
      }
      s.cm.add(f);
      if (s.heat) {
        const K = 0.3 * clamp(1 - f.t / 3, 0, 1); // a flare burns out in 3 s
        if (Math.random() < Math.min(0.85, K / (K + irSig(t, s))) * (1 - s.irccm)) { s.target = f; return true; }
      } else if (len(f.x - tp.x, f.y - tp.y, f.z - tp.z) < 250) {
        const vr = Math.abs(tp.vx * rx + tp.vy * ry + tp.vz * rz);
        if (Math.random() < chaffOdds(f, vr)) { s.target = null; return true; }
      }
    }
    return false;
  }
  // Steer by proportional navigation; returns the g pulled (turning costs speed: moveShot).
  function guideAir(s, h, spd, rho) {
    const t = s.target;
    if (!t) { if (s.part) Aim.straight(s, spd); return 0; } // (a ground launcher's flies on straight)
    const tp = refPos(t);
    if (!tp || !tp.alive) { s.target = null; return 0; }
    if (s.sarh && !t.flare) { // the launcher's radar (a craft's, or a ship's) must hold the target: notching gets 0.4 s of grace, a lost lock 1 s of memory
      // an active one with a data link goes on alone inside its own radar's reach (pit): from then it needs nobody, but a
      // low target crossing its beam can still hide from it
      if (s.act && s.link && !s.pit && len(tp.x - s.x, tp.y - s.y, tp.z - s.z) < s.act) s.pit = true;
      const r = s.pit ? clutter(s, t, tp, tp.x - s.x, tp.y - s.y, tp.z - s.z, len(tp.x - s.x, tp.y - s.y, tp.z - s.z) || 1)
        : s.gr ? Aim.radarSees(s.launcher, t, tp, s) : s.launcher && s.launcher.def ? siteSees(s.launcher, t, tp, s) // (gr: a ground launcher's tracking radar, all round)
        : typeof Radar !== 'undefined' ? Radar.sees(s.launcher, t, tp, 'guide', s) : false; // (a craft's: its own radar parts, radar.js)
      s.notchT = r === 'notch' ? s.notchT + h : 0;
      s.lostT = r === true || (r === 'notch' && s.notchT < 0.4) ? 0 : s.lostT + h;
      if (s.lostT > 1) { s.target = null; return 0; }
    }
    if (s.t > (s.coast ?? 0.35) + s.burn && spd < 150) { s.target = null; return 0; } // too slow to steer any more
    let rx = tp.x - s.x, ry = tp.y - s.y, rz = tp.z - s.z;
    const d = len(rx, ry, rz) || 1;
    rx /= d; ry /= d; rz /= d;
    if (rx * s.dx + ry * s.dy + rz * s.dz < Math.cos(s.gimbal)) { s.target = null; return 0; } // off the edge of the seeker's view
    if (!t.flare && decoyed(s, t, tp, rx, ry, rz, d)) return 0;
    // the line of sight swinging faster than the seeker can follow breaks the lock
    const vrx = tp.vx - s.vx, vry = tp.vy - s.vy, vrz = tp.vz - s.vz;
    const wx = (ry * vrz - rz * vry) / d, wy = (rz * vrx - rx * vrz) / d, wz = (rx * vry - ry * vrx) / d, wl = len(wx, wy, wz);
    s.trackT = wl > s.track ? s.trackT + h : 0;
    if (s.trackT > 0.25 && d > 60) { s.target = null; return 0; }
    // a = N · closing speed · (LOS rate × LOS), across the nose, up to what the fins can pull here
    const vc = Math.max(60, -(rx * vrx + ry * vry + rz * vrz));
    let ax = s.nav * vc * (wy * rz - wz * ry), ay = s.nav * vc * (wz * rx - wx * rz), az = s.nav * vc * (wx * ry - wy * rx);
    const ad = ax * s.dx + ay * s.dy + az * s.dz;
    ax -= s.dx * ad; ay -= s.dy * ad; az -= s.dz * ad;
    const gmax = s.turn * 9.81 * Math.min(1, (0.5 * rho * spd * spd) / QREF);
    let al = len(ax, ay, az);
    if (al > gmax) { const k = gmax / al; ax *= k; ay *= k; az *= k; al = gmax; }
    const sp = Math.max(spd, 50);
    const nx = s.dx + (ax / sp) * h, ny = s.dy + (ay / sp) * h, nz = s.dz + (az / sp) * h, nl = len(nx, ny, nz) || 1;
    s.dx = nx / nl; s.dy = ny / nl; s.dz = nz / nl;
    s.vx = s.dx * spd; s.vy = s.dy * spd; s.vz = s.dz * spd;
    return al / 9.81;
  }
  function guide(s, h, spd) {
    if (s.saclos) return Aim.guideSaclos(s, h, spd); // (the ground update's: wire-guided, top attack, command guided)
    if (s.top) return Aim.guideTop(s, h, spd);
    if (s.clos) return Aim.guideClos(s, h, spd);
    const tp = refPos(s.target);
    if (!tp || !tp.alive) { s.target = null; return; }
    const dx = tp.x - s.x, dy = tp.y - s.y, dz = tp.z - s.z, d = len(dx, dy, dz);
    const close = Math.max(150, spd - ((tp.vx * dx + tp.vy * dy + tp.vz * dz) / (d || 1)));
    const tgo = Math.min(d / close, 12);
    let ax = dx + tp.vx * tgo, ay = dy + tp.vy * tgo, az = dz + tp.vz * tgo;
    const al = len(ax, ay, az) || 1; ax /= al; ay /= al; az /= al;
    const cos = clamp(ax * s.dx + ay * s.dy + az * s.dz, -1, 1), ang = Math.acos(cos);
    if (s.heat && ang > 1.2) { s.target = null; return; } // out of the seeker's view
    const maxTurn = ((s.turn * 9.81) / Math.max(spd, 50)) * h;
    const k = ang > 1e-6 ? Math.min(1, maxTurn / ang) : 1;
    let nx = s.dx + (ax - s.dx) * k, ny = s.dy + (ay - s.dy) * k, nz = s.dz + (az - s.dz) * k;
    const nl = len(nx, ny, nz) || 1; s.dx = nx / nl; s.dy = ny / nl; s.dz = nz / nl;
    s.vx = s.dx * spd; s.vy = s.dy * spd; s.vz = s.dz * spd;
  }

  // ---------------------------------------------------------------- the other players' fire (multiplayer)
  // Copies of their rockets, bombs and missiles fly here for show only (dmg 0, no hit tests): their owners
  // say what they hit. Their flares work on our missiles, which fly here.
  const bodyOf = (id) => (typeof BODY_BY_ID !== 'undefined' && typeof id === 'string' && Object.prototype.hasOwnProperty.call(BODY_BY_ID, id) && BODY_BY_ID[id]) || EARTH;
  const vec = (a) => (Array.isArray(a) && a.length === 3 && a.every(Number.isFinite) ? a : null);
  function netShot(g, m) {
    if (m.k === 'shell') return Armour.netShell(g, m);
    const P = vec(m.P), V = vec(m.V), D = vec(m.D) || [0, 0, 0], bomb = m.k === 'bomb';
    if (!g || !P || !V) return;
    S.shots.push({ k: bomb ? 'bomb' : 'rocket', b: bodyOf(m.b), x: P[0], y: P[1], z: P[2], vx: V[0], vy: V[1], vz: V[2], dx: D[0], dy: D[1], dz: D[2],
      t: 0, life: bomb ? 90 : 9, burn: clamp(+m.burn || 0, 0, 150), accel: clamp(+m.accel || 0, 0, 400), dmg: 0, blast: bomb ? 30 : 9, small: !!m.small, torpedo: !!m.torpedo, owner: g, net: g.remote });
  }
  // a missile of theirs: dead-reckoned between their updates; aimed at us (target), it sets off our warning
  function netMissile(g, m, target) {
    const P = vec(m.P), V = vec(m.V), D = vec(m.D) || [0, 0, 1];
    if (!g || !P || !V || m.id == null) return;
    S.shots.push({ k: 'missile', b: bodyOf(m.b), x: P[0], y: P[1], z: P[2], vx: V[0], vy: V[1], vz: V[2], dx: D[0], dy: D[1], dz: D[2], t: 0, seen: 0, life: 200,
      dmg: 0, blast: 0, seek: m.agm ? 'ground' : 'air', heat: !m.radar && !m.agm, radar: !!m.radar, glide: !!m.glide, target: target || null,
      owner: g, launcher: g, enemy: true, net: m.f != null ? m.f : g.remote, netId: m.id });
  }
  const replica = (pid, id) => S.shots.find((q) => q.netId === id && q.net === pid);
  function netMissileUpdate(pid, id, m, target) {
    const s = replica(pid, id), P = vec(m.P), V = vec(m.V), D = vec(m.D);
    if (!s || !P) return;
    s.ex = P[0] - s.x; s.ey = P[1] - s.y; s.ez = P[2] - s.z; s.bt = 0.15; // eased in over 0.15 s
    if (len(s.ex, s.ey, s.ez) > 400) { s.x = P[0]; s.y = P[1]; s.z = P[2]; s.ex = s.ey = s.ez = 0; } // (too far off: jump)
    if (V) { s.vx = V[0]; s.vy = V[1]; s.vz = V[2]; }
    if (D) { s.dx = D[0]; s.dy = D[1]; s.dz = D[2]; }
    s.seen = s.t;
    s.target = target || null; // after us (now, or still: our craft may be a new one since), or no longer
    if (m.a === 1) s.pit = true; // (an active radar missile on its own seeker now: the warning says so; it never goes back)
  }
  function netMissileEnd(pid, id) {
    const s = replica(pid, id);
    if (!s) return;
    S.shots.splice(S.shots.indexOf(s), 1);
    FX.puff(s.b, { x: s.x, y: s.y, z: s.z }, { x: 0, y: 0, z: 0 }, 2, '#cfd5dc'); // (its blast comes as a boom)
  }
  function moveReplica(s, h, F) {
    s.t += h;
    if (s.t > s.life || s.t - s.seen > 3) return false; // (its end may have gone missing)
    if (s.bt > 0) { const k = Math.min(1, h / s.bt); s.x += s.ex * k; s.y += s.ey * k; s.z += s.ez * k; s.ex -= s.ex * k; s.ey -= s.ey * k; s.ez -= s.ez * k; s.bt -= h; }
    s.x += s.vx * h; s.y += s.vy * h; s.z += s.vz * h;
    if (!s.glide && Math.random() < h * 30 && F.warpIdx <= 1) FX.add({ kind: 'smoke', b: s.b, x: s.x, y: s.y, z: s.z, vx: 0, vy: 0, vz: 0, max: 1.6, size: 0.5, grow: 3.5, color: '#d8dce2', alpha: 0.55 });
    return true;
  }
  // their flares and chaff: for show, and our missiles after that craft may go for them
  // (each flare of a pair comes on its own: about the same odds per pair as ours). chaff: 0 a flare, 1 the cloud
  // that comes with flares, 2 a dispenser's bundle (anything else is taken as the nearest of those).
  function netFlares(g, m) {
    if (m.smoke) return Aim.netSmoke(g, m); // (smoke grenades)
    const P = vec(m.P), V = vec(m.V);
    if (!g || !P || !V) return;
    const c = clamp(Math.round(+m.chaff) || 0, 0, 2);
    const f = { b: g.body, x: P[0], y: P[1], z: P[2], vx: V[0], vy: V[1], vz: V[2], t: 0, life: c ? 5 : 4, remote: g.remote };
    if (c) { f.chaff = true; if (c > 1) f.str = 2; } else f.flare = true;
    S.flares.push(f); // (our missiles chasing that craft may go for it: decoyed)
  }
  const netBoom = (b, at, blast) => { if (at && Number.isFinite(at.x)) boomFX(b || EARTH, at, +blast || 5, false, typeof Flight !== 'undefined' ? Flight : null); };

  // ---------------------------------------------------------------- targets
  function hitTarget(e, dmg, by, sim) {
    if (!e.alive || !(dmg > 0)) return;
    e.hp -= dmg;
    if (by) e.lastHitBy = by;
    if (e.hp > 0) return;
    if (e.def.air) { e.fv = e.vel ? { x: e.vel.x, y: e.vel.y, z: e.vel.z } : { x: 0, y: 0, z: 0 }; e.fsT = 0; } // (a drone shot down falls on its way: fallTarget)
    e.alive = false; e.deadAt = sim.time; e.firing = false; e.vel = null;
    const c = targetCentre(e);
    FX.explosion(EARTH, c, { x: 0, y: 0, z: 0 }, clamp(e.def.r / 1.4, 2, 9), true);
    if (by === sim.active) {
      S.kills++;
      sim.toast(`${e.def.name} destroyed`, 'kill');
      Sound.explode();
    }
  }
  // An AI vehicle out of the fight. A bandit (or the Tank Range's attack plane) shot down falls limp, no stick, no
  // throttle, no autopilot (it had flown on its last stick, engines pushing, until it hit something), a hulk that
  // crashes and goes (death.js); the kill and the SHOT DOWN banner are the player's when they (or a drone they flew)
  // hit it last.
  function aiDown(v, sim) {
    if (v.ai.sea && typeof Ship !== 'undefined') { Ship.aiDown(v, sim); return; } // [WP10] (a computer's ship: her fate books her, ship.js; never a hulk)
    v.ai.down = true; v.aiFire = false;
    if (!v.ai.ground) { if (v.hulk == null) v.hulk = sim.time || 0; v.isDebris = true; v.throttle = 0; v.ctl.v = v.ctl.h = v.ctl.r = 0; }
    if (byMe(v.lastHitBy, sim) && !v.ai.ally) {
      S.kills++; sim.toast(v.ai.ground ? `Enemy ${v.name} knocked out!` : v.ai.drone ? 'Enemy drone down!' : 'Bandit shot down!', 'kill');
      Death.feedback(v.ai.ground ? 'KNOCKED OUT' : 'SHOT DOWN', sim); // (the air HUD's banner and the chime; a ground vehicle's sight shows its own, Armour.fb)
    }
    if (v.ai.ground) GroundAI.down(v, sim); // (its hulk stays; the range or the battle counts it, and brings another)
  }
  // (the big update) A target drone shot down (hitTarget kept its way: fv) falls under gravity and the air's drag,
  // burning and trailing black smoke, and ends in a small fireball where it meets the ground or the sea (the range's
  // and the Tank Range's alike: GroundAI's drones are Combat's targets too). It had hung in the sky, a black model,
  // until a new one came. Only a picture: it hurts nothing.
  const FLOC = {};
  function fallTarget(t, dt, F) {
    const f = t.fv, p = t.pos;
    if (!p || !(F.time - t.deadAt < 60)) { t.fv = null; return; }
    for (let k = 0, n = Math.max(1, Math.ceil(dt / 0.05)), h = dt / n; k < n; k++) {
      const r = len(p.x, p.y, p.z) || 1, g = EARTH.mu / (r * r), d = 0.0015 * len(f.x, f.y, f.z); // (about 80 m/s at the most)
      f.x -= ((p.x / r) * g + f.x * d) * h; f.y -= ((p.y / r) * g + f.y * d) * h; f.z -= ((p.z / r) * g + f.z * d) * h;
      p.x += f.x * h; p.y += f.y * h; p.z += f.z * h;
    }
    const L = Terrain.locate(EARTH, p.x, p.y, p.z, FLOC), g = Terrain.surfaceAt(EARTH, L.a, L.z), h = L.r - R(), v = F.active;
    const d = v && v.body === EARTH ? len(p.x - v.x, p.y - v.y, p.z - v.z) : Infinity;
    if (h <= g) { // (on the ground or the sea: put back onto it, it goes up there)
      const u = (g - h) / L.r, at = { x: p.x * (1 + u), y: p.y * (1 + u), z: p.z * (1 + u) };
      FX.death(EARTH, at, { x: 0, y: 0, z: 0 }, 2, 'crash', true, { water: !!Terrain.waterAt(EARTH, L.a, L.z) });
      if (d < 4000 && typeof Sound.blast === 'function') Sound.blast(2, d);
      t.pos = at; t.fv = null;
      return;
    }
    t.fsT = (t.fsT || 0) + dt;
    if (t.fsT >= 0.1) {
      t.fsT = Math.min(t.fsT - 0.1, 0.1);
      if (d < 8000) { FX.trail(EARTH, p, f, 'black', 1, 0.1); FX.flame(EARTH, p, { x: f.x * 0.15, y: f.y * 0.15, z: f.z * 0.15 }, 0.6); }
    }
  }
  // Flying, as the hostile range's AA guns, SAM sites, frigate and fighters see it: off the ground and over 40 m up (a car
  // on a high road counts, as it always has); Armour only once it has been in the air over a second and is more than
  // 15 m over the ground (a tank cresting a hill is no aircraft: the ground AI is its threat)
  function flyingFor(v, dt) {
    if (v.kind !== 'tank') return !v.landed && v.altitude() > 40;
    v._airT = v.contactTime > 0 || v.landed ? 0 : (v._airT || 0) + dt;
    return v._airT > 1 && v.groundAltitude() > 15;
  }
  // positions on the planet in the space centre's terms: metres along the track (e) and across it (z)
  function at(e, z, h) {
    const a = siteAngle(EARTH, e), phi = z / R(), r = R() + h, cp = Math.cos(phi);
    return { x: r * cp * Math.cos(a), y: r * cp * Math.sin(a), z: r * Math.sin(phi) };
  }
  const groundAt = (e, z) => Terrain.surfaceAt(EARTH, siteAngle(EARTH, e), z);
  const rawAt = (e, z) => Terrain.heightAt(EARTH, siteAngle(EARTH, e), z);
  // land good for a target: dry, not too steep or high, off the runway and out of the space centre
  function landOk(e, z) {
    const h = rawAt(e, z);
    if (!(h > 2 && h < 220)) return false;
    if (Math.abs(z) < 140 && e > -900 && e < EARTH.shore + 400) return false; // (the old causeway's line: as it was)
    if (Math.hypot(e - 1300, z) < 2200) return false;
    return groundAt(e, z) <= h + 0.5 && Math.abs(rawAt(e + 25, z) - h) < 12 && Math.abs(rawAt(e, z + 25) - h) < 12;
  }
  const seaOk = (e, z) => rawAt(e, z) < -12 && Math.abs(z) > 250;
  function place(kind, tries = 400) {
    const def = TARGET_KINDS[kind];
    for (let i = 0; i < tries; i++) {
      let e, z;
      if (def.land) { const shet = rnd() < 0.45; e = shet ? 17200 + rnd() * 3600 : -2500 + rnd() * 6500; z = (rnd() - 0.5) * (shet ? 6000 : 8000); if (!landOk(e, z)) continue; }
      else if (def.sea) { e = 2500 + rnd() * 14000; z = (rnd() - 0.5) * 14000; if (!seaOk(e, z)) continue; }
      else { e = 3000 + rnd() * 13000; z = (rnd() - 0.5) * 10000; }
      return { e, z };
    }
    return null;
  }
  function makeTarget(kind) {
    const def = TARGET_KINDS[kind], spot = place(kind);
    if (!spot) return null;
    const t = { kind, def, e: spot.e, z: spot.z, hp: def.hp, alive: true, heading: rnd() * TAU, turnT: 10 + rnd() * 20, fireT: rnd() * 4, burst: 0, firing: false };
    if (def.air) { t.cx = spot.e; t.cz = spot.z; t.rad = 900 + rnd() * 900; t.ang = rnd() * TAU; t.alt = 500 + rnd() * 900; t.dir = rnd() < 0.5 ? -1 : 1; }
    syncTarget(t, 0);
    return t;
  }
  function spawnAll(F) {
    seed = 1234 + ((F.time * 10) | 0);
    S.targets = [];
    for (const kind in TARGET_LAYOUT) for (let i = 0; i < TARGET_LAYOUT[kind]; i++) { const t = makeTarget(kind); if (t) S.targets.push(t); }
    S.spawned = true;
  }
  // move a target and work out where it is in 3D
  function syncTarget(t, dt) {
    const def = t.def;
    if (t.alive && def.air) {
      t.ang += (t.dir * def.speed * dt) / t.rad;
      t.e = t.cx + Math.cos(t.ang) * t.rad; t.z = t.cz + Math.sin(t.ang) * t.rad;
      t.heading = t.ang + (t.dir * Math.PI) / 2;
      const alt = Math.max(t.alt, groundAt(t.e, t.z) + 200);
      const p0 = t.pos, p = at(t.e, t.z, alt);
      t.vel = p0 && dt > 0 ? { x: (p.x - p0.x) / dt, y: (p.y - p0.y) / dt, z: (p.z - p0.z) / dt } : { x: 0, y: 0, z: 0 };
      t.pos = p; t.h = alt;
      return;
    }
    if (t.alive && def.speed && dt > 0) {
      t.turnT -= dt;
      if (t.turnT <= 0) { t.heading += (rnd() - 0.5) * 1.6; t.turnT = 12 + rnd() * 20; }
      const s = def.speed * dt, ne = t.e + Math.cos(t.heading) * s, nz = t.z - Math.sin(t.heading) * s;
      if (def.land ? landOk(ne, nz) : seaOk(ne, nz)) { t.e = ne; t.z = nz; } else t.heading += Math.PI * (0.6 + rnd() * 0.8);
    }
    // one that never moves (a radar, a bunker, AA, a SAM site) stays where it was found: no ground to look up
    // (the map is in before any target is placed)
    if (!def.speed && t.pos && t.e === t.posE && t.z === t.posZ) return;
    const g = def.sea ? 0 : groundAt(t.e, t.z), p0 = t.pos, p = at(t.e, t.z, g);
    t.vel = t.alive && def.speed && p0 && dt > 0 ? { x: (p.x - p0.x) / dt, y: (p.y - p0.y) / dt, z: (p.z - p0.z) / dt } : null;
    t.pos = p; t.h = g; t.posE = t.e; t.posZ = t.z;
  }
  // hostile AA: bursts of tracers aimed ahead of the player, while in range
  function aaFire(t, h, F) {
    t.fireT -= h;
    if (t.fireT > 0) return;
    const v = F.active, c = targetCentre(t);
    t.fireT = 0.11;
    const dx = v.x - c.x, dy = v.y - c.y, dz = v.z - c.z, d = len(dx, dy, dz), tof = d / 850;
    let ax = dx + v.vx * tof, ay = dy + v.vy * tof, az = dz + v.vz * tof;
    const al = len(ax, ay, az) || 1, s = jams(v) ? 0.03 : 0.012; // a jammer throws their aim off
    ax = ax / al + (Math.random() - 0.5) * s; ay = ay / al + (Math.random() - 0.5) * s; az = az / al + (Math.random() - 0.5) * s;
    S.shots.push({ k: 'bullet', b: EARTH, x: c.x, y: c.y, z: c.z, vx: ax * 850, vy: ay * 850, vz: az * 850, t: 0, life: 4.5, dmg: 6, blast: 0, owner: t, tracer: true, enemy: true });
  }
  function samFire(t, F) {
    const v = F.active, c = targetCentre(t), up = { x: c.x / R(), y: c.y / R(), z: c.z / R() };
    // off the rail towards the target, a little above the line of sight (its seeker has to see it from the start)
    let lx = v.x - c.x, ly = v.y - c.y, lz = v.z - c.z;
    const ll = len(lx, ly, lz) || 1; lx = lx / ll + up.x * 0.25; ly = ly / ll + up.y * 0.25; lz = lz / ll + up.z * 0.25;
    const l2 = len(lx, ly, lz) || 1, d = { x: lx / l2, y: ly / l2, z: lz / l2 };
    S.shots.push({ k: 'missile', b: EARTH, x: c.x, y: c.y, z: c.z, vx: d.x * 40, vy: d.y * 40, vz: d.z * 40, dx: d.x, dy: d.y, dz: d.z, t: 0.35, life: 26,
      burn: 5, accel: 220, vmax: 950, turn: 22, dmg: 300, blast: 13, seek: 'air', heat: true, target: v, owner: t, enemy: true, ...airframe({ seek: 'air', drag: 1.2e-4, arm: 0.4 }) }); // (no toast: only a warning receiver tells)
  }
  // The frigate's SAM: radar-guided, like a naval one. It climbs steeply off the deck trailing thick white smoke,
  // and rides the ship's radar all the way (siteSees): notching, chaff and the ground can all break it, as they
  // would a radar missile of the player's.
  function shipSamFire(t, F) {
    const v = F.active, c = mastOf(t), up = { x: c.x / len(c.x, c.y, c.z), y: c.y / len(c.x, c.y, c.z), z: c.z / len(c.x, c.y, c.z) };
    let lx = v.x - c.x, ly = v.y - c.y, lz = v.z - c.z;
    const ll = len(lx, ly, lz) || 1; lx = lx / ll + up.x * 0.6; ly = ly / ll + up.y * 0.6; lz = lz / ll + up.z * 0.6;
    const l2 = len(lx, ly, lz) || 1, d = { x: lx / l2, y: ly / l2, z: lz / l2 };
    S.shots.push({ k: 'missile', b: EARTH, x: c.x, y: c.y, z: c.z, vx: d.x * 40, vy: d.y * 40, vz: d.z * 40, dx: d.x, dy: d.y, dz: d.z, t: 0.35, life: 30,
      burn: 6, accel: 210, vmax: 1100, turn: 22, dmg: 300, blast: 14, seek: 'air', heat: false, radar: true, big: true, target: v, owner: t, launcher: t, enemy: true,
      ...airframe({ seek: 'air', radar: true, drag: 1e-4, arm: 0.4 }) }); // (no toast: a warning receiver, if fitted, says what it is and what to do)
  }

  // ---------------------------------------------------------------- enemy fighters
  function spawnFighter(F) {
    const parts = RAIDER.map(([type, x, y, rot]) => makePart(type, x, y, { flip: x < 0, rot: rot || 0 }));
    const adjAll = buildAdjacency(parts), ctrl = findControlPart(parts), keep = componentOf(ctrl.id, adjAll);
    const ps = parts.filter((p) => keep.has(p.id)), adj = new Map();
    for (const p of ps) adj.set(p.id, new Set([...adjAll.get(p.id)].filter((id) => keep.has(id))));
    const v = new Vessel(ps, adj, EARTH);
    v.kind = 'plane'; v.name = 'Bandit'; v.sas = 'off'; v.throttle = 0.95; v.gearUp = true;
    v.stages = computeStages(ps, adj, ctrl.id);
    for (const p of v.parts) { if (p.def.thrust) p.active = true; if (p.def.wheel && p.def.wheel.retract) p.retracted = true; }
    v.rebuildGroups();
    // somewhere 12-16 km from the player, 1.5-2.5 km up, flying towards them
    const pl = F.active, up0 = norm3(v3(pl.x, pl.y, pl.z)), Fr = surfaceFrame(pl.x, pl.y, pl.z), a = rnd() * TAU, d = 12000 + rnd() * 4000;
    const dir = v3(Fr.east.x * Math.cos(a) + Fr.north.x * Math.sin(a), Fr.east.y * Math.cos(a) + Fr.north.y * Math.sin(a), Fr.east.z * Math.cos(a) + Fr.north.z * Math.sin(a));
    const R0 = len(pl.x, pl.y, pl.z), p = v3(pl.x + dir.x * d, pl.y + dir.y * d, pl.z + dir.z * d), pr = len(p.x, p.y, p.z);
    const alt = Math.max(1500 + rnd() * 1000, (pl.altitude ? pl.altitude() : 0) + 500);
    const r = EARTH.radius + alt;
    v.x = (p.x / pr) * r; v.y = (p.y / pr) * r; v.z = (p.z / pr) * r;
    const up = norm3(v3(v.x, v.y, v.z)), fwd = v3(-dir.x, -dir.y, -dir.z);
    const k = dot3(fwd, up); fwd.x -= up.x * k; fwd.y -= up.y * k; fwd.z -= up.z * k; norm3(fwd);
    const nx = v3(-up.x, -up.y, -up.z);
    v.q = qbasis(nx, fwd, cross3(nx, fwd));
    v.av = v3();
    v.vx = fwd.x * 230; v.vy = fwd.y * 230; v.vz = fwd.z * 230;
    v.ai = { t: 0, down: false };
    void R0; void up0;
    F.vessels.push(v);
    return v;
  }
  // The fighter's pilot: chase the player (aiming ahead of them), roll the lift onto them and pull,
  // fire when the pipper is on; pull up from the ground first of all.
  function flyFighter(v, F, dt) {
    const pl = F.active, ai = v.ai;
    ai.t += dt;
    if (!v.control || ai.hold) { v.aiFire = false; return; }
    const up = norm3(v3(v.x, v.y, v.z)), fwd = noseDir(v), bodyUp = v.axis(-1, 0, 0), right = v.axis(0, 0, 1); // (a plane's part z points to its right)
    let want, engage = false;
    const tgtOk = pl && pl !== v && pl.parts.length && !F.destroyed && pl.body === v.body && (!pl.landed || pl.speed() > 20 || !!v.gaiPlane); // (the Tank Range's attack plane goes for a tank standing still too)
    let d = Infinity;
    if (tgtOk) {
      const dx = pl.x - v.x, dy = pl.y - v.y, dz = pl.z - v.z;
      d = len(dx, dy, dz);
      if (d < 16000 * (1 - (pl.stealth || 0))) {
        engage = true;
        const tof = Math.min(d / 1000, 3);
        want = norm3(v3(dx + (pl.vx - v.vx) * tof, dy + (pl.vy - v.vy) * tof, dz + (pl.vz - v.vz) * tof));
      }
    }
    if (!want) { // orbit the islands
      const c = at(9000, 0, 2500), dx = c.x - v.x, dy = c.y - v.y, dz = c.z - v.z;
      want = norm3(v3(dx, dy, dz));
      const k = dot3(want, up); want.x -= up.x * k * 0.8; want.y -= up.y * k * 0.8; want.z -= up.z * k * 0.8; norm3(want);
    }
    const ga = v.groundAltitude(), vs = v.vSpeed();
    if (ga < 450 || (ga < 1200 && vs < -ga / 8)) { // the ground: climb away from it
      const k = clamp((900 - ga) / 600, 0.3, 1);
      want = norm3(v3(fwd.x + up.x * k * 2, fwd.y + up.y * k * 2, fwd.z + up.z * k * 2));
    }
    // errors in the craft's own frame
    const wu = dot3(want, bodyUp), wr = dot3(want, right), wf = dot3(want, fwd);
    const off = Math.acos(clamp(wf, -1, 1));
    // roll the target overhead (lift towards it), or, when it's dead ahead, level the wings (right wing high: roll right)
    const bankErr = off > 0.08 ? Math.atan2(wr, Math.max(wu, -0.3)) : Math.asin(clamp(dot3(right, up), -1, 1)) * 0.5;
    v.ctl.h = clamp(bankErr * 2.2 - dot3(v.av, fwd) * 0.6, -1, 1);
    const pullK = Math.abs(bankErr) < 0.9 ? 1 : 0.3;
    const strainEase = v.strain > 0.75 ? 0.4 : 1;
    v.ctl.v = clamp(-Math.atan2(wu, Math.max(wf, 0.05)) * 3 * pullK * strainEase, -1, 0.35);
    // (a g ceiling, 80% of its wings' rating: the stick it may use eases off quickly while it is over that, and comes back
    // slowly while under. Its airframe is the one it was tuned for, before PR #40 (vessel.js: an AI's plane keeps the old
    // aerodynamics), which pulls no more than 75%, so it is a safety net)
    const gMax = 0.8 * (v.gRating() || 8), nz = v.nz || 0;
    ai.pullMax = clamp((ai.pullMax ?? 1) + (nz > gMax ? -1.5 : 0.3) * Math.abs(gMax - nz) * dt, 0.1, 1);
    v.ctl.v = Math.max(v.ctl.v, -ai.pullMax);
    v.ctl.r = clamp(-wr * 0.8, -0.5, 0.5);
    v.throttle = engage && d > 6000 ? 1 : 0.86; // afterburner only to close a long way
    if (v.overspeed > 0.85) v.throttle = v.overspeed > 0.95 ? 0 : 0.5; // and back off near the wings' speed limit
    // shoot when the aim is good and the player is close
    v.aiFire = engage && hostile() && d < 1100 && off < 0.05;
    // flares against a missile on its tail (chaff if it is a radar missile)
    if ((ai.flareT = (ai.flareT || 0) - dt) <= 0) {
      for (const m of S.shots) if (m.k === 'missile' && m.target === v && len(m.x - v.x, m.y - v.y, m.z - v.z) < 1800) { if (autoCM(v, F, m)) ai.flareT = 0.7; break; }
    }
  }

  // ---------------------------------------------------------------- countermeasures you can see
  // A flare trails fire, 54 sparks a second however fast the screen runs; a chaff cloud bursts once, as it opens,
  // into glinting foil (FX.twinkle) and a few big soft puffs (a dispenser's bundle more and bigger). Only within 3 km
  // of the camera: further off they would be too small to see.
  const rdir = () => { const z = Math.random() * 2 - 1, a = Math.random() * TAU, s = Math.sqrt(1 - z * z); return { x: s * Math.cos(a), y: s * Math.sin(a), z }; };
  function cmFX(F, dt) {
    const v = F.active, cam = F.camAbs, bp = cam ? bodyPos(v.body, F.time) : null;
    const cx = cam ? cam.x - bp.x : v.x, cy = cam ? cam.y - bp.y : v.y, cz = cam ? cam.z || 0 : v.z;
    for (const f of S.flares) {
      const near = f.b === v.body && len(f.x - cx, f.y - cy, f.z - cz) < 3000;
      if (f.chaff) { if (!f.shown) { f.shown = true; if (near) chaffBurst(f); } continue; }
      if (!near) continue;
      f.fxN = Math.min(6, (f.fxN ?? 1) + dt * 54);
      for (let i = 0, n = Math.floor(f.fxN); i < n; i++, f.fxN--) { // (spread back along this frame's path, so a slow frame doesn't clump them)
        const k = n > 1 ? (i / n) * dt : 0;
        FX.add({ kind: 'fire', b: f.b, x: f.x - f.vx * k, y: f.y - f.vy * k, z: f.z - f.vz * k, vx: 0, vy: 0, vz: 0, max: 0.6, size: 1.2, grow: 1.5, color: '#fff2c4', alpha: 1 });
      }
    }
  }
  function chaffBurst(f) {
    const big = f.str > 1;
    for (let i = 0, n = big ? 12 : 8; i < n; i++) {
      const d = rdir(), s = 2 + Math.random() * (big ? 9 : 6);
      FX.add({ kind: 'glint', b: f.b, x: f.x, y: f.y, z: f.z, vx: f.vx + d.x * s, vy: f.vy + d.y * s, vz: f.vz + d.z * s, max: 3 + Math.random() * 2,
        size: 0.6, grow: 0.4, color: '#eef3fa', alpha: 1, tw: Math.random() * TAU, tf: 7 + Math.random() * 8 });
    }
    for (let i = 0, n = big ? 3 : 2; i < n; i++) {
      const d = rdir(), s = 1 + Math.random() * 3;
      FX.add({ kind: 'smoke', b: f.b, x: f.x, y: f.y, z: f.z, vx: f.vx + d.x * s, vy: f.vy + d.y * s, vz: f.vz + d.z * s, max: 3.5 + Math.random(),
        size: 2, grow: big ? 12 : 8, color: '#c9ced6', alpha: big ? 0.4 : 0.3 });
    }
  }

  // ---------------------------------------------------------------- the per-frame update
  function frame(F, dt) {
    const v = F.active;
    if (!F.running || !v) return;
    // (the big update's drones: anything drone-related in play, a drone, counter-drone kit, a bay or the AI's drone war;
    // for an old flight, one look along the vessels a frame)
    S.dr = !!(typeof GroundAI !== 'undefined' && GroundAI.dw) || F.vessels.some((o) => o.kind === 'drone' || (o.cuas && o.cuas.length) || (o.docks && o.docks.length));
    if (S.dr) Drone.frame(F, dt); // (links, batteries, a carrier's last flight, clean-up, the AI's launches, marks, alarms)
    // (the ships update: a craft afloat anywhere; for an old flight, one look along the vessels a frame)
    S.sea = F.vessels.some((o) => o.hydro);
    if (S.sea) Ship.frame(F, dt); // (mooring, collisions, flooding, fires, damage control, fate, the AI: ship.js)
    else if (typeof Ship !== 'undefined' && Ship.D.length) Ship.D.length = 0; // [WP6] (no ship afloat: no moving decks)
    // [C2] (the carriers update: a carrier's flight deck in play, or her plane: shut while no ship is afloat)
    S.cv = S.sea && typeof Carrier !== 'undefined' && F.vessels.some((o) => (o.sh && o.sh.cv) || (o.carrier && o.carrier.sh && o.carrier.sh.cv));
    if (S.cv) Carrier.frame(F, dt);
    if (!S.sea && typeof Ship !== 'undefined' && Ship.aiOn) Ship.aiFrame(F, dt); // [WP10] (no ship afloat, the Naval Range's bar, ships or aircraft still out: its checks put them away)
    S.pd = F.vessels.some((o) => !!o.ciws && o.ciws.length > 0 && !o.dead); // ([WP9] a close-in gun aboard anything: ship.js fires it)
    if (S.pd && typeof Ship !== 'undefined') Ship.ciwsStep(F, dt);
    const onEarth = v.body === EARTH, near = onEarth && len(v.x - at(8000, 0, 0).x, v.y - at(8000, 0, 0).y, v.z - at(8000, 0, 0).z) < 60000;
    const m = mode();
    // the range: spawn once the player is near it (and on), keep it while they stay
    if (m !== 'off' && near && !S.spawned && Terrain.earthMap.state === 'ready' && !GroundAI.battle && !(typeof Ship !== 'undefined' && Ship.battle)) spawnAll(F); // (none in a Practice Battle; [WP10b] nor in the Naval Practice battle)
    if ((m === 'off' || !near) && S.spawned) clearTargets(F);
    if (S.spawned) {
      for (const t of S.targets) {
        if (t.alive) syncTarget(t, dt);
        else if (F.time - t.deadAt > 60) { Object.assign(t, makeTarget(t.kind) || {}); t.fv = null; } // a new one, somewhere else
      }
      // hostile sites wake when the player is near and flying (and see a stealthy craft much later)
      const flying = flyingFor(v, dt), st = v.stealth = stealthOf(v);
      for (const t of S.targets) {
        t.firing = false;
        if (!t.alive || !hostile() || !flying || F.destroyed) continue;
        const c = targetCentre(t), d = len(v.x - c.x, v.y - c.y, v.z - c.z);
        if (t.def.aa && d < 3500 * (1 - 0.6 * st)) { t.burst = (t.burst || 0) + dt; t.firing = t.burst % 7 < 3; }
        if (t.def.sam && d < 9000 * (1 - st) && v.altitude() > 150) {
          t.samT = (t.samT == null ? 4 : t.samT) - dt;
          if (t.samT <= 0 && !S.shots.some((s) => s.owner === t)) { samFire(t, F); t.samT = 22; }
        }
        // the frigate's radar SAM, one at a time: once the craft is in its radar's reach and over 150 m (as for the SAM
        // sites, so a take-off isn't met by one), after a first long look (20 s), and only when the radar sees it clearly
        // (not notching, nothing in the way); a look every second until it does
        if (t.def.rsam && d < t.def.radar && v.altitude() > 150) {
          t.rsamT = (t.rsamT == null ? 20 : t.rsamT) - dt;
          if (t.rsamT <= 0 && !S.shots.some((s) => s.k === 'missile' && s.owner === t)) {
            if (siteSees(t, v, refPos(v)) === true) { shipSamFire(t, F); t.rsamT = 13; } else t.rsamT = 1;
          }
        }
      }
      // enemy fighters in hostile mode: two at a time
      if (hostile() && !F.destroyed) {
        const alive = F.vessels.filter((o) => isFighter(o) && !o.ai.strike && !o.ai.wing && !o.ai.down && o.control && !o.dead); // ([WP10] the Naval Range's strike aircraft aren't this range's: its own two still come; [C4] nor an enemy carrier's aircraft)
        S.fighterT -= dt;
        if (alive.length < 2 && S.fighterT <= 0 && (v.kind === 'tank' ? flying : !v.landed && !(v.kind === 'drone' && v.carrier))) { // (a tank's own bay drone is the tank's: no jets for it, review P5-MODES-2)
          const b = spawnFighter(F); S.fighterT = 45;
          if (typeof Radar !== 'undefined') Radar.call(F, v, b); // (the range controller's call: "Bandit inbound: 14 km, your 10 o'clock")
        }
      }
    }
    for (const t of S.targets) if (!t.alive && t.fv) fallTarget(t, dt, F); // (drones shot down fall: the range's and the Tank Range's)
    for (const o of F.vessels) if (o.ai && !o.dead) {
      if (o.ai.ground || o.ai.drone || o.ai.sea || o.ai.strike || o.ai.wing) continue; // (the ground AI: groundai.js runs it, and says when it goes; an AI drone is drone.js's, never flyFighter's; [WP9] the computer's ships ship.js's, never flown as bandits nor cleared with them; [WP10] the Naval Range's strike aircraft too: ship.js flies them; [C3] a carrier's air wing carrier.js's, never cleared as bandits)
      if (o.control && !o.ai.down) flyFighter(o, F, dt);
      if (!o.control && !o.ai.down) aiDown(o, F);
      if (!hostile() || !near) o.dead = true;
    }
    // the ground update: the Tank Range and the Practice Battle (groundai.js); repairs, fires and crews taking another's
    // seat, and radars, for the player's ground vehicle and the ground AI's
    if (v.gv || v.kind === 'tank' || S.gai || GroundAI.battle || GroundAI.shown || (v.carrier && v.kind === 'drone')) GroundAI.frame(F, dt); // (shown: its bar still up from a flight before; carrier: a drone flown from a tank's bay)
    if (v.gv) { Armour.repairStep(v, dt, F); Aim.radarStep(v, F, dt); }
    const C = v.carrier; // (the big update: a tank parked while its drone flies: its crew mends and its radars look on)
    if (C && C.gv && !C.dead && !C.wreck) { Armour.repairStep(C, dt, F); Aim.radarStep(C, F, dt); }
    // the props anything drives (or flies) into fall over (ours, the AI's and the other players' alike: props.js); and
    // Highland Ridge's are open to old weapons and vessels in ground play only, where they're on show (render3d.js)
    if (typeof Props !== 'undefined') {
      let gv = v.kind === 'tank' || v.kind === 'drone' || !!S.gai || !!(GroundAI.battle || GroundAI.range) || (typeof MP !== 'undefined' && MP.live && MP.ground); // (a drone flown alone too: the spawn points update starts one beside the tanks' pad)
      if (!gv) for (const o of F.vessels) if ((o.gv && !isSea(o.kind)) || (o.gear && o.gear.length)) { gv = true; break; } // ([WP11] a ship's parts are gv, but no props stand at sea and render3d never shows Highland's for one: a naval battle's ships leave them shut)
      Props.play = gv;
      Props.crushStep(F);
    }
    if (S.gai) for (const o of F.vessels) if (o !== v && o.gv && o.ai && o.ai.ground && !o.dead) { Armour.repairStep(o, dt, F); Aim.radarStep(o, F, dt); }
    // missiles homing on the player's craft: only a warning receiver hears them (without one, a missile's red marker,
    // when it is in sight, is all there is). With one, a warning tone; and flying solo (not in multiplayer: K there) the
    // countermeasures go out by themselves: the right decoy with a threat display (flares against a heat seeker, chaff
    // against a radar missile), everything with the basic one, which can't tell them apart
    const rwr = S.rwr = F.destroyed ? 0 : rwrOf(v), auto = !mpOn() && rwr > 0;
    S.warn = S.warnR = false; S.threats.length = 0;
    for (const s of S.shots) if (s.k === 'missile' && s.target === v && s.enemy) {
      if (!rwr) continue;
      const d = len(s.x - v.x, s.y - v.y, s.z - v.z);
      S.warn = true; if (s.radar || s.sarh) S.warnR = true;
      S.threats.push(s);
      if (auto && d < 2200 && (S.flareT = (S.flareT || 0) - dt) <= 0 && (rwr > 1 ? autoCM(v, F, s) : countermeasures(v, F))) S.flareT = 0.6;
    }
    if (S.threats.length > 1) S.threats.sort((a, b) => len(a.x - v.x, a.y - v.y, a.z - v.z) - len(b.x - v.x, b.y - v.y, b.z - v.z));
    if (S.warn) { S.warnT -= dt; if (S.warnT <= 0) { Sound.beep(1500); S.warnT = 0.22; } }
    else if (rwr && lockers().length && (S.lockToneT -= dt) <= 0) { Sound.tone(700, 0.2, 0.04); S.lockToneT = 1; } // (a radar lock: a slow tone)
    cmFX(F, dt);
    if (typeof Radar !== 'undefined') Radar.step(F, dt); // (the player's radar picture, solo radar locks on us, search strobes: radar.js)
    playerFrame(F, dt);
    // a radar lock on another player's craft lights up their warner (sent again every second while it holds; a quiet
    // radar's only within its quiet reach)
    const lk = (S.lock && S.lock.remote && S.lockR && (typeof Radar === 'undefined' || Radar.heard(v, S.lock, S.lockPid === S.lock.remote)) ? S.lock.remote : 0) || (v.gv ? Aim.lockPid() : 0); // (or a tracking radar's)
    if (typeof MP !== 'undefined' && (lk !== S.lockPid || (lk && performance.now() - S.lockAt > 1000))) { MP.sendLock(lk, !!lk); S.lockPid = lk; S.lockAt = performance.now(); }
    // damaged parts smoke, badly damaged ones burn; leaking tanks lose fuel
    S.smokeT -= dt; S.smokeE = (S.smokeE || 0) + dt; // (smokeE: the real time the tick covers, for death.js)
    if (S.smokeT <= 0) {
      S.smokeT = 0.07; S.smokeN = (S.smokeN || 0) + 1;
      const e = S.smokeE; S.smokeE = 0;
      Death.tick(F, e, S.smokeN); // (the damage model: fires, falling hulks, crash sites, wrecks' smoke)
      let wk = null; // (knocked-out ground vehicles: only the three nearest wrecks smoke)
      for (const o of F.vessels) if (o.wreck && !o.dead) (wk = wk || []).push(o);
      if (wk && wk.length > 3) { const d = (o) => len(o.x - v.x, o.y - v.y, o.z - v.z); wk.sort((a, b) => d(a) - d(b)); wk.length = 3; }
      for (const o of F.vessels) {
        if (o.dead || o.body !== v.body || len(o.x - v.x, o.y - v.y, o.z - v.z) > 5000 || (o.wreck && !wk.includes(o))) continue;
        for (const p of o.parts) {
          if (p.def.module) { Armour.partFX(o, p, S.smokeN); continue; } // (tracks, crews, engines: only what really burns does)
          if (p.hp == null || innerRadar(p.def)) continue; // (a radar set inside a nose neither smokes nor burns)
          const f = hpFrac(p);
          if (f > 0.6) continue;
          if (!Death.partFX(o, p, f, S.smokeN)) { // (an aircraft's trails, a knocked-out hulk's parts: death.js smokes them its own way)
            const zs = partZs(p), wp = o.toWorld(p.x, p.y, zs[S.smokeN % zs.length]); // (a pair: each side in turn)
            FX.add({ kind: 'smoke', b: o.body, x: wp.x, y: wp.y, z: wp.z, vx: o.vx * 0.85, vy: o.vy * 0.85, vz: o.vz * 0.85, max: 2.5, size: 0.8, grow: 4, color: f < 0.3 ? '#2b2d31' : '#5d6168', alpha: 0.65 });
            if (f < 0.3) FX.add({ kind: 'fire', b: o.body, x: wp.x, y: wp.y, z: wp.z, vx: o.vx * 0.9, vy: o.vy * 0.9, vz: o.vz * 0.9, max: 0.35, size: 0.8, grow: 1.2, color: '#ff9a3c', alpha: 1 });
          }
          if (f < 0.5 && p.fuel > 0) p.fuel = Math.max(0, p.fuel - (0.5 - f) * (p.def.drone && p.def.drone.cell ? p.def.fuel * 1000 * DRONE.BATT.LEAK : 40) * 0.07); // (a drone's cell: a share of its own charge, not a plane tank's kg)
        }
      }
    }
  }
  function clearTargets(F) {
    S.targets = []; S.spawned = false;
    for (const o of F.vessels) if (o.ai) o.dead = true;
  }
  function reset(F) {
    S.shots = []; S.flares = []; S.targets = []; S.spawned = false; S.lock = S.cand = null; S.lockT = 0; S.warn = S.warnR = false; S.threats = []; S.rwr = 0; S.fighterT = 20; S.wasFiring = false;
    S.cmAt = -9; S.gunKey = null; S.lockPid = 0; // (the other players' missile copies and flares went with shots and flares)
    S.smoke = []; S.gai = 0; S.rip = null; S.dr = false; S.sea = false; S.pd = false; S.cv = false;
    // a new flight stands the props it knocked over up again (not a respawn in a battle, which keeps the field as it is,
    // nor any flight in a room: there the room's set rules, and a new battle stands them up, mp.js)
    if (typeof Props !== 'undefined' && Props.crushed && !(F && F.spawnOpts && Array.isArray(F.spawnOpts.keep) && F.spawnOpts.keep.length) && !mpOn()) Props.reset();
    if (typeof Armour !== 'undefined') { const fb = Armour.fb; fb.shot = fb.ko = null; fb.hurt.length = 0; } // (the last flight's hit and kill banners stay with it)
    S.smokeE = 0; S.rwrBox = rwrBox = null; // (the last flight's scope: no tap lands on it)
    Death.reset(F); // (the damage model's: crash sites, the air HUD's banner, merged losses)
    if (typeof Radar !== 'undefined') Radar.reset(); // (the radar picture, the pick, solo locks, what the chip has said)
  }

  // ---------------------------------------------------------------- HUD (drawn over the 3D view)
  // the speed a gun-like system's rounds leave at (a gun's own, an aimed gun's first shell's, a rocket pod's 400 m/s);
  // 0 for anything else (a missile, a bomb, nothing)
  function gunSpeed(s) {
    if (!s) return 0;
    const sh = s.def.aim && s.w.shells && SHELLS[s.w.shells[0]];
    return sh ? sh.v0 : s.w.kind === 'gun' ? s.w.speed : s.w.kind === 'rocket' ? 400 : 0;
  }
  const PIP = { x: 0, y: 0, z: 0, armed: false };
  // where a gun-like system's rounds are 600 m out, the craft's own velocity and the drop on the way in (sim axes, into o)
  function pipper(v, s, o) {
    const spd = gunSpeed(s), fwd = noseDir(v), tof = 600 / spd, up = norm3(v3(v.x, v.y, v.z)), g = 4.9 * tof * tof;
    o.x = v.x + (v.vx + fwd.x * spd) * tof - up.x * g; o.y = v.y + (v.vy + fwd.y * spd) * tof - up.y * g; o.z = v.z + (v.vz + fwd.z * spd) * tof - up.z * g;
    return o;
  }
  // A plane in Aim has one cross where it points and its guns hit (the play-test after PR #40: the nose's cross and the
  // pipper beside it read as two things): the selected gun or rocket pod's pipper (armed), else its first gun's, so the
  // cross doesn't jump to a missile and back; with no guns, 600 m down the nose
  function aimCross(v, o) {
    const sys = systems(v), sel = sys[v.wsel], s = gunSpeed(sel) ? sel : sys.find((x) => x.w.kind === 'gun') || sys.find(gunSpeed);
    o.armed = !!s && s === sel;
    if (s) return pipper(v, s, o);
    const f = noseDir(v);
    o.x = v.x + f.x * 600; o.y = v.y + f.y * 600; o.z = v.z + f.z * 600;
    return o;
  }
  // (review FEEL-3) A marker's label kept out from under the HUD's top panels (the flight data, the buttons top right, a
  // room's bar, the battle bar: screen px, looked up once a second) and the alert line (an engine fire's warning, an
  // over-g: looked up again as soon as it shows, moves or changes): where asked (text centred at x, its baseline y), else
  // mirrored to the marker's other side (it at mx, my, r across), else beside it on the right, else on the left, else
  // where asked or mirrored slid sideways onto the screen; where asked, kept on the screen, when none is clear. A bandit
  // dead ahead sits at the flight data's height on a phone in portrait, and under the alert line when an engine burns;
  // a far contact at the screen's edge has its label slid in, never cut off.
  const LP = { at: -1e9, W: 0, H: 0, key: '', boxes: [] };
  function labelPanels(W, H) {
    const now = performance.now(), al = typeof document !== 'undefined' ? document.getElementById('flight-alert') : null;
    const key = !al || al.hidden ? '' : `${al.className}|${al.style.top}|${al.style.left}|${al.style.maxWidth}|${al.textContent.length}`;
    if (now - LP.at < 1000 && now >= LP.at && LP.W === W && LP.H === H && LP.key === key) return LP.boxes;
    LP.at = now; LP.W = W; LP.H = H; LP.key = key; LP.boxes = [];
    if (typeof document === 'undefined') return LP.boxes;
    for (const q of ['#flight-ui .telemetry', '#flight-ui .flight-top-right', '#mp-bar', '#gai-bar', '#naval-bar', '#flight-alert']) { // ([WP10] the Naval Range's bar)
      const e = document.querySelector(q);
      if (!e || e.hidden) continue;
      const r = e.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) LP.boxes.push(r);
    }
    return LP.boxes;
  }
  const LB = []; // (the labels moved this frame: a second one keeps off the first; cleared by noHUD)
  const LC = []; // (the places hudLabel tries, in order)
  function hudLabel(ctx, t, x, y, mx, my, r, W, H) {
    const B = labelPanels(W, H);
    const w = ctx.measureText(t).width, h = 11, hit = (cx, by) => (b) => cx - w / 2 - 3 < b.right && cx + w / 2 + 3 > b.left && by - h - 2 < b.bottom && by + 3 > b.top;
    const clear = (cx, by) => cx - w / 2 >= 2 && cx + w / 2 <= W - 2 && by - h >= 0 && by <= H && !B.some(hit(cx, by)) && !LB.some(hit(cx, by));
    const R = mx + r + 6 + w / 2, L = mx - r - 6 - w / 2, sx = clamp(x, w / 2 + 2, W - w / 2 - 2), my2 = 2 * my - y + h, C = LC;
    C.length = 0;
    C.push(x, y, x, my2, R, my + 4, L, my + 4, R, my + 18, L, my + 18, R, my - 10, L, my - 10, sx, y, sx, my2);
    for (let k = 1; k <= 4; k++) C.push(sx, my2 + 14 * k, sx, y - 14 * k, R, my + 18 + 14 * k, L, my + 18 + 14 * k); // (further off, past another label or the warning)
    for (let i = 0; i < C.length; i += 2) {
      const cx = C[i], by = C[i + 1];
      if (!clear(cx, by)) continue;
      HUDC.rim(ctx, t, cx, by);
      if (LB.length < 16) LB.push({ left: cx - w / 2, right: cx + w / 2, top: by - h, bottom: by + 3 });
      return;
    }
    HUDC.rim(ctx, t, sx, clamp(y, h, H - 3));
  }
  // a frame with no HUD over the 3D view (the 2D view draws none): no scope nor markers to tap (drawHUD starts with it too)
  function noHUD() {
    LB.length = 0;
    S.rwrBox = null; // (drawRWR puts it back, drawing the scope; a tap goes to the scope only where one is drawn)
    if (typeof Radar !== 'undefined') Radar.beginFrame(); // (this frame's air markers, for taps; the gun cue)
  }
  function drawHUD(ctx, W, H, dpr, F) {
    const v = F.active, RD = typeof Radar !== 'undefined' ? Radar : null;
    noHUD();
    if (!v || !v.parts.length || F.destroyed || !Render3D.ready) return;
    const bp = bodyPos(v.body, F.time), pr = (x, y, z) => Render3D.project(bp.x + x, bp.y + y, z);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineWidth = 1.5; ctx.font = '600 11px "IBM Plex Mono", ui-monospace, monospace'; ctx.textAlign = 'center';
    const sys = systems(v), cur = sys[v.wsel];
    // targets: brackets with their distance (further with a big radar); a drone only once seen (by eye, 4 km, or radar)
    const seeR = clamp(radarOf(v) * 0.7, 14000, 32000);
    if (S.spawned && v.body === EARTH) {
      for (const t of S.targets) {
        if (!t.alive) continue;
        const c = targetCentre(t), d = len(c.x - v.x, c.y - v.y, c.z - v.z);
        if (d > seeR || (F.groundAim && !t.def.air && d > 5000)) continue; // (P4 play-test: from a ground vehicle, the islands' far targets piled up as brackets on the horizon)
        if (t.def.air && RD && !RD.seen(v, t, d)) continue;
        const s = pr(c.x, c.y, c.z);
        if (s.behind) continue;
        if (t.def.air && RD) RD.mark(t, s.x, s.y);
        const armed = hostile() && (t.def.aa || t.def.sam), col = armed ? HUDC.foe : HUDC.warn, k = 7;
        ctx.strokeStyle = col; ctx.globalAlpha = d < 6000 ? 0.95 : 0.6;
        ctx.beginPath();
        ctx.moveTo(s.x - k, s.y - k + 3); ctx.lineTo(s.x - k, s.y - k); ctx.lineTo(s.x - k + 3, s.y - k);
        ctx.moveTo(s.x + k - 3, s.y - k); ctx.lineTo(s.x + k, s.y - k); ctx.lineTo(s.x + k, s.y - k + 3);
        ctx.moveTo(s.x + k, s.y + k - 3); ctx.lineTo(s.x + k, s.y + k); ctx.lineTo(s.x + k - 3, s.y + k);
        ctx.moveTo(s.x - k + 3, s.y + k); ctx.lineTo(s.x - k, s.y + k); ctx.lineTo(s.x - k, s.y + k - 3);
        ctx.stroke();
        if (d < 5000) { const tx = `${t.def.name} ${fmt.dist(d)}`, hw = tx.length * 3.4 + 4; ctx.fillStyle = col; HUDC.rim(ctx, tx, clamp(s.x, hw, W - hw), s.y + k + 13); } // (kept on the screen: a target at its edge isn't cut off)
      }
      ctx.globalAlpha = 1;
    }
    // bandits: a diamond within eye range (6 km, less for a stealthy one), a hollow square held by the radar only; the
    // one the player picked white, with a ▸
    for (const o of F.vessels) {
      if (o.dead || !isFighter(o) || !o.control || o.ai.down) continue; // (the ground AI is tagged by the ground HUD's spotting)
      const d = len(o.x - v.x, o.y - v.y, o.z - v.z), eye = !RD || RD.eye(v, o, d), rad = !!RD && RD.has(o);
      if (!eye && !rad) continue;
      const s = pr(o.x, o.y, o.z);
      if (s.behind) continue;
      const pk = !!RD && RD.S.pick === o, col = pk ? HUDC.text : HUDC.foe;
      ctx.strokeStyle = col; ctx.fillStyle = col;
      ctx.beginPath();
      if (eye) { ctx.moveTo(s.x, s.y - 9); ctx.lineTo(s.x + 9, s.y); ctx.lineTo(s.x, s.y + 9); ctx.lineTo(s.x - 9, s.y); ctx.closePath(); } else ctx.rect(s.x - 7, s.y - 7, 14, 14);
      ctx.stroke();
      hudLabel(ctx, `${pk ? '▸ ' : ''}Bandit ${fmt.dist(d)}`, s.x, s.y + 22, s.x, s.y, 9, W, H); // (kept out from under the panels: FEEL-3)
      if (RD) RD.mark(o, s.x, s.y);
    }
    // vehicles on the ground a ground radar (the mast) holds: a small amber square and how far (ours only)
    if (RD && RD.S.gset.size) {
      ctx.strokeStyle = HUDC.warn; ctx.fillStyle = HUDC.warn; ctx.font = '600 9px "IBM Plex Mono", ui-monospace, monospace';
      for (const c of RD.S.rc) {
        if (c.k !== 'ground' || !c.ref.parts) continue;
        const s = pr(c.x, c.y, c.z);
        if (s.behind) continue;
        ctx.strokeRect(s.x - 5, s.y - 5, 10, 10);
        HUDC.rim(ctx, fmt.dist(len(c.x - v.x, c.y - v.y, c.z - v.z)), s.x, s.y + 16, 2.5);
      }
      ctx.font = '600 11px "IBM Plex Mono", ui-monospace, monospace';
    }
    // missile seeker: a circle on the candidate, closing to a diamond when it locks
    const cand = S.cand && refPos(S.cand);
    if (cand && cand.alive) {
      const s = pr(cand.x, cand.y, cand.z);
      if (!s.behind) {
        ctx.strokeStyle = S.lock ? HUDC.lock : HUDC.text; ctx.lineWidth = 2;
        const rr = S.lock ? 14 : 22 - 8 * clamp(S.lockT, 0, 1);
        ctx.beginPath(); ctx.arc(s.x, s.y, rr, 0, TAU); ctx.stroke();
        if (S.lock) { ctx.fillStyle = HUDC.lock; hudLabel(ctx, `LOCK ${fmt.dist(len(cand.x - v.x, cand.y - v.y, cand.z - v.z))}`, s.x, s.y - 20, s.x, s.y, rr, W, H); } // (kept out from under the panels: FEEL-3)
      }
    }
    // guns: a pipper where the rounds will be 600 m out, and a lead marker on the nearest bandit or drone (aiming a
    // ground vehicle's guns, the ground HUD draws its own; an aimed gun elsewhere fires its first shell)
    const spd = gunSpeed(cur);
    if (spd && !F.groundAim) {
      // the lead: the nearest aircraft within 2 km, or within 3 km one the radar holds; the picked one wins in reach.
      // The radar holding it inside 900 m turns the pipper yellow (fire)
      const lim = RD && RD.S.set.size ? 3000 : 2000, pick = RD && RD.S.pick;
      let best = null, bd = lim, pk = null, pd = 0;
      for (const c of candidates(v, 'air', F)) {
        const d = len(c.x - v.x, c.y - v.y, c.z - v.z);
        if (d > 2000 && !(RD && RD.has(c.ref))) continue;
        if (c.ref.kind === 'drone' && !(RD && RD.eye(v, c.ref, d))) continue; // (a real drone only when seen: 400 m by eye, or a drone sensor's mark; P4-CTR-5)
        if (pick && c.ref === pick && d < lim) { pk = c.ref; pd = d; }
        if (d < bd) { bd = d; best = c.ref; }
      }
      if (pk) { best = pk; bd = pd; }
      if (RD) RD.S.gunIn = !!best && bd < 900 && RD.has(best);
      const gc = RD && RD.S.gunIn ? HUDC.warn : HUDC.lock;
      const P = F.flyAim ? null : pipper(v, cur, PIP), s = P && pr(P.x, P.y, P.z); // (a plane in Aim: its one cross is the pipper, Flight.drawFlyAim)
      if (s && !s.behind) {
        ctx.strokeStyle = gc; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(s.x, s.y, 13, 0, TAU); ctx.stroke();
        ctx.beginPath(); ctx.arc(s.x, s.y, 1.8, 0, TAU); ctx.fillStyle = gc; ctx.fill();
      }
      const tp = best && refPos(best);
      if (tp) {
        const t2 = bd / spd, s2 = pr(tp.x + (tp.vx - v.vx) * t2, tp.y + (tp.vy - v.vy) * t2, tp.z + (tp.vz - v.vz) * t2);
        if (!s2.behind) { ctx.strokeStyle = HUDC.warn; ctx.beginPath(); ctx.arc(s2.x, s2.y, 6, 0, TAU); ctx.stroke(); ctx.fillStyle = HUDC.warn; HUDC.rim(ctx, 'LEAD', s2.x, s2.y - 10); }
      }
    }
    // bombs: where they would land if released now
    if (cur && cur.w.kind === 'bomb') {
      const ip = bombImpact(v);
      if (ip) {
        const s = pr(ip.x, ip.y, ip.z);
        if (!s.behind) {
          ctx.strokeStyle = HUDC.lock; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.moveTo(s.x - 10, s.y); ctx.lineTo(s.x + 10, s.y); ctx.moveTo(s.x, s.y - 10); ctx.lineTo(s.x, s.y + 10); ctx.stroke();
          ctx.beginPath(); ctx.arc(s.x, s.y, 16, 0, TAU); ctx.stroke();
          const onT = S.targets.some((t) => t.alive && !t.def.air && len(targetCentre(t).x - ip.x, targetCentre(t).y - ip.y, targetCentre(t).z - ip.z) < cur.w.blast * 0.7);
          ctx.fillStyle = onT ? HUDC.warn : HUDC.lock; HUDC.rim(ctx, onT ? 'RELEASE' : `${fmt.dist(ip.d)}`, s.x, s.y + 30);
        }
      }
    }
    // missiles in sight: a small red marker over each hostile one within 4 km (the only way to see one coming without
    // a warning receiver: look around for it)
    ctx.font = F_MSL;
    for (const s of S.shots) {
      if (!hostileMissile(s, v) || s.b !== v.body) continue;
      const d = len(s.x - v.x, s.y - v.y, s.z - v.z);
      if (d > SEE_MSL) continue;
      const p = pr(s.x, s.y, s.z);
      if (p.behind) continue;
      ctx.globalAlpha = d < 2000 ? 1 : 0.8; ctx.strokeStyle = HUDC.a(HUDC.ink, 0.55); ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(p.x - 5, p.y - 15); ctx.lineTo(p.x + 5, p.y - 15); ctx.lineTo(p.x, p.y - 8); ctx.closePath(); ctx.stroke();
      ctx.fillStyle = HUDC.foe; ctx.fill();
      hudText(ctx, 'MSL', p.x, p.y - 19, 2);
    }
    ctx.globalAlpha = 1;
    Death.drawHits(ctx, W, H, dpr, F); // (the air HUD's hit markers and banners: death.js)
    drawRWR(ctx, W, H, v, F);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }
  const SEE_MSL = 4000;
  // (the Field HUD's faces: Barlow Condensed where the old HUD had Chakra Petch, at the same size)
  const F_MSL = HUDC.font.cond(10), F_WARN = HUDC.font.cond(22), F_ADV = HUDC.font.cond(14), F_CALL = HUDC.font.cond(15);
  // text with a dark rim, so it reads over cloud as well as sea
  function hudText(ctx, t, x, y, rim = 3) {
    ctx.save(); ctx.lineWidth = rim; ctx.lineJoin = 'round'; ctx.strokeStyle = HUDC.a(HUDC.ink, 0.6); ctx.strokeText(t, x, y); ctx.restore();
    ctx.fillText(t, x, y);
  }
  // a missile the pilot would want to see: anyone's but their own side's (the AI's and the sites', and in a room an
  // enemy player's), and any homing on them
  function hostileMissile(s, v) {
    if (s.k !== 'missile' || s.owner === v) return false;
    if (s.target === v) return true; // (anything homing on us: a team-mate's too, with friendly fire on)
    if (s.net) return typeof MP === 'undefined' || typeof Net === 'undefined' || MP.enemy(Net.me, s.net);
    return !!s.enemy;
  }
  // the radars that hold us: the other players' (multiplayer), from the locks they report; flying solo, the bandits with
  // us in their nose, the frigate guiding a SAM at us and the AI's SPAA (radar.js, four times a second)
  const NONE = [];
  function lockers() {
    const loc = typeof Radar !== 'undefined' ? Radar.S.locks : NONE, mp = typeof MP !== 'undefined' && MP.rwr && MP.rwr.size;
    if (!mp && !loc.length) return NONE;
    const out = [];
    if (mp) for (const pid of MP.rwr.keys()) { const P = MP.peers.get(pid); if (P && P.ghost && !P.ghost.dead) out.push(P.ghost); }
    for (const p of loc) out.push(p);
    return out;
  }
  // What the threat display says to do about missile s, d metres out, with what the craft carries.
  function rwrAdvice(v, s, d) {
    if (s.pit) return 'ACTIVE: chaff now · turn across its path'; // (an active radar missile on its own seeker: its launcher's radar is out of it)
    const fl = v.parts.some((p) => p.def.weapon && p.def.weapon.kind === 'flare' && p.ammo > 0), ch = !!dispenser(v);
    if (s.heat) return d > 2500 ? 'throttle back · flares at 2 km' : fl ? 'FLARES NOW · break turn' : 'break turn hard';
    if (s.radar || s.sarh) return d > 4500 ? 'put it on your wing and dive (notch)' : ch ? 'CHAFF NOW · keep it on your wing' : fl ? 'FLARES (chaff cloud) · notch it' : 'notch it: on your wing, low';
    return 'turn hard and get low';
  }
  // The warning receiver's display. Basic: MISSILE (or RADAR LOCK), flashing. With a threat display also the nearest
  // missile's kind, distance, time to arrive and what to do, and a scope: each missile (by its kind), radar lock and
  // radar painting us (search strobes) round the craft, nose up, nearer the middle the closer it is. With a radar part
  // aboard the scope is the radar's (radar.js draws it, bigger) and the warning's marks go on the same disc; a tail
  // warning set says CHECK SIX even without a warning receiver. An old design without a radar draws what it always did.
  function drawRWR(ctx, W, H, v, F) {
    const RD = typeof Radar !== 'undefined' ? Radar : null;
    const rad = !!F && !F.groundAim && !!RD && RD.aboard(v), six = RD ? RD.S.six : 0; // (aiming a ground vehicle: the ground HUD has its own scope)
    if (!S.rwr && !rad && !six) return;
    const locks = S.rwr ? lockers() : NONE, blink = Math.floor(performance.now() / 250) % 2 === 0, m = S.threats[0], B = rwrPlace(W, H, rad), ty = B.ty;
    ctx.textAlign = 'center';
    if (S.rwr) {
      if (m) {
        const d = len(m.x - v.x, m.y - v.y, m.z - v.z);
        if (blink) {
          ctx.font = F_WARN; ctx.fillStyle = HUDC.foe;
          hudText(ctx, S.rwr < 2 ? 'MISSILE' : m.pit ? 'MISSILE ACTIVE' : m.heat ? 'HEAT SEEKER' : m.radar || m.sarh ? 'RADAR MISSILE' : 'MISSILE', W / 2, ty);
        }
        if (S.rwr > 1) { // (the nearest one: how far, how soon, what to do; and how many more)
          const vc = -((m.x - v.x) * (m.vx - v.vx) + (m.y - v.y) * (m.vy - v.vy) + (m.z - v.z) * (m.vz - v.vz)) / (d || 1), n = S.threats.length;
          ctx.font = '600 13px "IBM Plex Mono", ui-monospace, monospace'; ctx.fillStyle = HUDC.foeT;
          hudText(ctx, fmt.dist(d) + (vc > 30 ? ` · ${Math.max(1, Math.round(d / vc))} s` : '') + (n > 1 ? ` · +${n - 1} more` : ''), W / 2, ty + 20);
          ctx.font = F_ADV; ctx.fillStyle = HUDC.warn;
          hudText(ctx, rwrAdvice(v, m, d), W / 2, ty + 38);
        }
      } else if (locks.length && blink) {
        ctx.font = F_CALL; ctx.fillStyle = HUDC.foe;
        hudText(ctx, 'RADAR LOCK', W / 2, ty);
      }
    }
    if (six && !m && !(S.rwr && locks.length) && blink) { // (a tail warning set: an enemy within 3 km behind, with or without a warning receiver)
      ctx.font = F_CALL; ctx.fillStyle = HUDC.warn;
      hudText(ctx, `CHECK SIX ${fmt.dist(six)}`, W / 2, ty);
    }
    if (!rad && S.rwr < 2) return;
    // the scope: heading up, in the local horizontal
    const R = B.R, cx = B.x, cy = B.y;
    const up = norm3(v3(v.x, v.y, v.z)), f0 = noseDir(v), fu = dot3(f0, up);
    let fw = v3(f0.x - up.x * fu, f0.y - up.y * fu, f0.z - up.z * fu);
    if (len3(fw) < 1e-3) fw = v.axis(-1, 0, 0); // (straight up or down: the belly's way)
    norm3(fw);
    const rt = cross3(fw, up), at = (x, y, z, k) => { const dx = x - v.x, dy = y - v.y, dz = z - v.z, a = Math.atan2(dx * rt.x + dy * rt.y + dz * rt.z, dx * fw.x + dy * fw.y + dz * fw.z); return { a, x: cx + Math.sin(a) * R * k, y: cy - Math.cos(a) * R * k }; };
    ctx.save();
    if (rad) { // (the radar's scope; the warning receiver's marks on it)
      RD.draw(ctx, B, v, F, at, { fw, rt, hot: S.warn || locks.length > 0 });
      if (S.rwr > 1) rwrMarks(ctx, B, at, locks, v);
      ctx.restore();
      return;
    }
    ctx.fillStyle = HUDC.well; ctx.strokeStyle = S.warn || locks.length ? HUDC.a(HUDC.foe, 0.6) : HUDC.rim; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = HUDC.a(HUDC.label, 0.15);
    ctx.beginPath(); ctx.arc(cx, cy, R * 0.5, 0, TAU); ctx.moveTo(cx, cy - R); ctx.lineTo(cx, cy + R); ctx.moveTo(cx - R, cy); ctx.lineTo(cx + R, cy); ctx.stroke();
    ctx.fillStyle = HUDC.text; ctx.beginPath(); ctx.moveTo(cx, cy - 6); ctx.lineTo(cx + 4, cy + 4); ctx.lineTo(cx - 4, cy + 4); ctx.closePath(); ctx.fill(); // (us)
    rwrMarks(ctx, B, at, locks, v);
    ctx.restore();
    ctx.font = '600 9px "IBM Plex Mono", ui-monospace, monospace'; ctx.fillStyle = HUDC.plate; ctx.fillRect(cx - 12, cy + R + 2, 24, 12); // (on a small ink plate, as the radar's label)
    ctx.fillStyle = HUDC.label; ctx.fillText('RWR', cx, cy + R + 11);
  }
  // The warning receiver's marks on a scope (its own, or the radar's): radars painting us (an advanced RWR's search
  // strobes: faint ticks on the rim), radar locks (a strobe on the rim towards each) and missiles (a red triangle
  // pointing in at us, with its kind: A an active radar missile on its own seeker, IR, R, M).
  function rwrMarks(ctx, B, at, locks, v) {
    const R = B.R, cx = B.x, cy = B.y;
    ctx.font = '700 9px "IBM Plex Mono", ui-monospace, monospace'; ctx.textBaseline = 'middle';
    const sc = typeof Radar !== 'undefined' ? Radar.S.scanners : NONE;
    if (sc.length) {
      ctx.strokeStyle = HUDC.a(HUDC.foe, 0.45); ctx.lineWidth = 1;
      ctx.beginPath();
      for (const g of sc) { const a = at(g.x, g.y, g.z, 0).a - Math.PI / 2; ctx.moveTo(cx + Math.cos(a - 0.08) * R * 0.95, cy + Math.sin(a - 0.08) * R * 0.95); ctx.arc(cx, cy, R * 0.95, a - 0.08, a + 0.08); }
      ctx.stroke();
    }
    for (const g of locks) { // a lock: a strobe on the rim towards its radar
      const p = at(g.x, g.y, g.z, 0.9);
      ctx.strokeStyle = HUDC.foe; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(cx, cy, R * 0.9, p.a - Math.PI / 2 - 0.16, p.a - Math.PI / 2 + 0.16); ctx.stroke();
    }
    for (const s of S.threats) { // a missile: a red triangle pointing in at us, with its kind
      const d = len(s.x - v.x, s.y - v.y, s.z - v.z), p = at(s.x, s.y, s.z, 0.28 + 0.6 * clamp(d / 12000, 0, 1)), ux = (cx - p.x) / (R || 1), uy = (cy - p.y) / (R || 1), ul = Math.hypot(ux, uy) || 1;
      const ix = ux / ul, iy = uy / ul;
      ctx.fillStyle = HUDC.foe;
      ctx.beginPath(); ctx.moveTo(p.x + ix * 6, p.y + iy * 6); ctx.lineTo(p.x - ix * 4 - iy * 4.5, p.y - iy * 4 + ix * 4.5); ctx.lineTo(p.x - ix * 4 + iy * 4.5, p.y - iy * 4 - ix * 4.5); ctx.closePath(); ctx.fill();
      ctx.fillText(s.pit ? 'A' : s.heat ? 'IR' : s.radar || s.sarh ? 'R' : 'M', p.x - ix * 12, p.y - iy * 12);
    }
  }
  // Where the warning's lines and the scope go (looked up once a second, from where the panels are). The lines: a third
  // of the way down, or just below the flight data or the room's bar where they would run under one. The scope: under
  // the flight data (and the room's radar scope), else beside the room's radar scope, else beside the flight data, as
  // long as it is clear of the room's bar and the lines; else smaller, under the flight data. A radar's scope (rad) is
  // bigger (52-77 px round by the screen and the HUD's size) and also keeps clear of the buttons top right, the time
  // warp and the hint.
  let rwrBox = null, rwrAt = 0;
  function rwrPlace(W, H, rad = false) {
    const now = performance.now();
    if (rwrBox && now - rwrAt < 1000 && rwrBox.W === W && rwrBox.H === H && rwrBox.rad === rad) return (S.rwrBox = rwrBox);
    rwrAt = now;
    const rect = (q) => { const e = $(q); if (!e || e.hidden) return null; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 ? r : null; };
    const T = rect('#flight-ui .telemetry') || { left: 12, right: 220, top: 12, bottom: 220 }, lc = rect('#flight-ui .left-controls'), bar = rect('#mp-bar');
    const bottom = lc ? lc.top : H - 260, mps = typeof MPUI !== 'undefined' && MP.live && W >= 761 ? MPUI.scope : null; // (the room's scope is drawn on wide screens only)
    const hit = (a, b) => !!b && a.l < b.right && a.r > b.left && a.t < b.bottom && a.b > b.top;
    let ty = H * 0.3;
    for (const o of [T, bar]) if (o && hit({ l: W / 2 - 150, r: W / 2 + 150, t: ty - 22, b: ty + 44 }, o)) ty = o.bottom + 26;
    const text = { left: W / 2 - 150, right: W / 2 + 150, top: ty - 22, bottom: ty + 44 };
    const extra = rad ? ['#flight-ui .flight-top-right', '#warp', '#hint', '#btn-brake', '#flight-ui .throttle-box', '#flight-ui .stage-box', '#sas-bar', '#flight-ui .air-btns', '#weapon-box', '#btn-radar', '#btn-fire', '#btn-cm'].map(rect) : []; // (and the controls round it: BRAKE is outside the left controls' box in landscape)
    // (review P3-RHUD-4) a radar's scope has its label under it ("PESA 24 km · LOCK 10.4 · DMG 62%": up to 32 letters,
    // wider than the disc, kept on the screen as radar.js draws it): kept clear too, on one line where it fits anywhere,
    // else on two (the damage under the rest: 22 letters at most, 28 px high). hw: the label's half width by the disc's
    // radius (radar.js's 9 px font, 0.6 em a letter)
    const one = (R) => Math.max(R, (R >= 50 ? 32 : 29) * 2.75 + 2), two = (R) => Math.max(R, (R >= 50 ? 22 : 19) * 2.75 + 2), same = (R) => R;
    const clear = (a) => !hit(a, bar) && !hit(a, text) && !hit(a, T) && !hit(a, lc) && !extra.some((e) => hit(a, e));
    const free = (x, y, R, low, hw) => {
      if (!rad) { const a = { l: x - R, r: x + R, t: y - R, b: y + R + 14 }; return clear(a) && a.r < W && a.b < low; }
      const h = hw(R), lh = hw === two ? 28 : 14, lx = clamp(x, h, Math.max(h, W - h));
      return x + R < W && y + R + lh < low && clear({ l: x - R, r: x + R, t: y - R, b: y + R }) && clear({ l: lx - h, r: lx + h, t: y + R, b: y + R + lh });
    };
    const R0 = !rad ? (W < 500 ? 40 : 46) : H < 500 ? 40 : W < 500 ? 52 : W < 761 ? 54 : Math.round(64 * clamp(typeof Controls !== 'undefined' ? Controls.z : 1, 0.85, 1.3));
    const top = Math.max(mps ? mps.y + mps.R + 12 : T.bottom + 12, W < 500 ? ty + 52 : 0); // (a narrow screen: below the warning's lines)
    const Rs = Math.floor((bottom - top - 24) / 2);
    const tries = (hw) => {
      const out = [[T.left + R0 + 4, top + R0, R0, bottom]];
      if (mps) out.push([mps.x + mps.R + 14 + R0, mps.y, R0, bottom]);
      out.push([T.right + 14 + hw(R0), T.top + R0, R0, H]); // (a radar's: its label clear of the flight data too)
      if (Rs >= 28) out.push([T.left + Rs + 4, top + Rs, Rs, bottom]);
      if (lc) out.push([lc.right + 14 + hw(40), lc.top + 40, 40, H]); // (a short screen, the room's bar over the flight data's side: beside the controls)
      return out;
    };
    let at = null, lines = 1;
    for (const hw of rad ? [one, two] : [same]) { at = tries(hw).find(([x, y, R, low]) => free(x, y, R, low, hw)); if (at) { lines = hw === two ? 2 : 1; break; } }
    if (!at) at = tries(rad ? one : same)[0];
    rwrBox = S.rwrBox = { x: at[0], y: at[1], R: at[2], ty, W, H, rad }; // (on S for the tests)
    if (rad) rwrBox.lines = lines; // (the radar's label: 1 or 2 lines)
    return rwrBox;
  }
  // The bomb's fall, stepped until it meets the ground (drag as in flight; good to a few metres).
  function bombImpact(v) {
    const b = v.body;
    const s = { x: v.x, y: v.y, z: v.z, vx: v.vx, vy: v.vy, vz: v.vz };
    for (let i = 0; i < 1200; i++) {
      const r = len(s.x, s.y, s.z), g = b.mu / (r * r), h = 0.05, rho = airDensity(b, r - b.radius), spd = len(s.vx, s.vy, s.vz), kd = 0.00003 * rho * spd * h;
      s.vx -= s.vx * kd + (s.x / r) * g * h; s.vy -= s.vy * kd + (s.y / r) * g * h; s.vz -= s.vz * kd + (s.z / r) * g * h;
      s.x += s.vx * h; s.y += s.vy * h; s.z += s.vz * h;
      if (i % 4 === 0 || r < b.radius + 1500) {
        const L = Terrain.locate(b, s.x, s.y, s.z, {}), gh = Math.max(0, Terrain.surfaceAt(b, L.a, L.z));
        if (L.r < b.radius + gh) return { x: s.x, y: s.y, z: s.z, d: len(s.x - v.x, s.y - v.y, s.z - v.z) };
      }
    }
    return null;
  }

  // ---------------------------------------------------------------- controls
  function cycle(F, dir = 1) {
    const v = F.active, sys = v ? systems(v) : [];
    if (!sys.length) return;
    v.wsel = (v.wsel + dir + sys.length) % sys.length;
    S.lock = S.cand = null; S.lockT = 0;
    Sound.click();
  }
  // What the weapon box shows: the weapon chosen, its rounds, flares and chaff left (and the CM button). A craft with
  // only a turret shows its rounds; one with only flares or chaff, those (cmOnly: no FIRE button). The ground update's:
  // a gun by its calibre and loaded round with every round aboard (racks too) and its reload (0..1, ready); smoke
  // grenades left (smoke: the SMOKE button, also on a vehicle whose only weapons they are).
  function status(v) {
    const sys = v ? systems(v) : [];
    const has = (k) => v.parts.some((p) => p.def.weapon && p.def.weapon.kind === k);
    const sum = (k) => v.parts.filter((p) => p.def.weapon && p.def.weapon.kind === k).reduce((s, p) => s + (p.ammo || 0), 0);
    if (!sys.length) {
      if (!v) return null;
      const tur = has('turret'), sm = !!v.gv && has('smoke');
      if (!tur && !has('flare') && !has('chaff') && !sm) return null;
      const o = { name: tur ? 'TURRET' : sm && !has('flare') && !has('chaff') ? 'SMOKE' : !has('chaff') ? 'FLARES' : !has('flare') ? 'CHAFF' : 'CM', ammo: tur ? sum('turret') : null, n: 0, lock: false, kills: S.kills, flares: sum('flare'), chaff: sum('chaff'), stealth: v.stealth || 0, cmOnly: !tur, fl: has('flare'), ch: has('chaff') }; // (fl/ch: so an emptied one still shows its 0)
      if (sm) o.smoke = sum('smoke');
      return o;
    }
    const cur = sys[v.wsel], w = cur.w;
    const o = { name: w.label || SHORT[w.kind === 'missile' ? (w.seek === 'ground' ? 'agm' : w.radar ? 'radar' : 'aam') : w.kind] || cur.def.name, ammo: ammoOf(cur), n: sys.length,
      lock: !!S.lock, kills: S.kills, flares: sum('flare'), chaff: sum('chaff'), stealth: v.stealth || 0 };
    if (w.kind === 'missile' && w.radar && w.seek === 'air' && !cur.def.aim && !w.vls && typeof Radar !== 'undefined') o.radar = Radar.chipState(v, cur); // ('ok', 'off', 'none', 'guns', 'out': the chip's ⊘; [WP9] never a ship's launch cells)
    if ((w.kind === 'tgun' || w.kind === 'agun') && cur.def.aim) { // (an aimed gun: '85 mm APHE', every round it has, its reload)
      const a = Aim.status(v), sh = a && a.shells[a.sel];
      o.name = (w.cal < 15 ? 'MG' : `${w.cal} mm`) + (sh && w.shells.length > 1 ? ` ${sh.label}` : '');
      if (a) { o.ammo = a.rounds; o.reload = a.reload; o.ready = a.ready; }
    }
    if (v.gv && has('smoke')) o.smoke = sum('smoke');
    return o;
  }
  const SHORT = { gun: 'GUN', rocket: 'RKT', aam: 'AAM', radar: 'RADAR', agm: 'AGM', bomb: 'BOMB' };
  function integrity(v) { // the whole craft's health, 0..1
    let a = 0, b = 0;
    for (const p of v.parts) { const m = maxHp(p.def); a += m * hpFrac(p); b += m; }
    return b ? a / b : 1;
  }

  return {
    S, step, frame, reset, damage, impact, explode, engineK, liftK, hpFrac, maxHp, drawHUD, noHUD, aimCross, cycle, status, systems, integrity, flares, chaff, stealthOf,
    countermeasures, netShot, netMissile, netMissileUpdate, netMissileEnd, netFlares, netBoom,
    // (for the ground update's systems: aim.js, armour.js, groundai.js)
    candidates, refPos, clutter, irSig, chaffBreaks, segPoint, boxesOf, hitVessel, launchMissile, fireRocket, release, nextStore, dropBomb, // ([WP10] dropBomb: the Naval Range's strike aircraft)
    targetCentre, hitTarget, aiDown, jams, radarOf, boomFX, holdRips, flushRips, spawnFighter,
    // (the big update's radar: radar.js)
    clearLine, radarReach, siteSees, hostile,
    // (the big update's damage model: death.js, and every "the player did it" and "a bandit" test)
    ripWin, byMe, isFighter,
    get targets() { return S.targets; }, get shots() { return S.shots; }, get flaresList() { return S.flares; },
  };
})();
