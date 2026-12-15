'use strict';
// The carriers update (docs/ships/CARRIERS.md): aircraft carriers, built from the Flight deck tab's parts on a carrier's
// hull (the C class, parts.js), and the aircraft they carry. Sections: core (the tuning numbers, her flight deck's groups,
// the builder's numbers: what fits a Hangar Deck, a wing's role, a design's air wing cleaned, an aircraft built from its
// rows) [C1]; deck ops (launch, catapult and ski-jump runs, the trap, marshal, stow, lost, last flight, saves) [C2]; ai
// (CAP, strike, recall, the kinematic recovery) [C3]; hud (the helm panel's AIR line, the landing aid, alerts) [C4]; mp
// (her aircraft in a room: the flown plane and her AI air wing as the owner's extra craft; mp.js carries the messages) [C5].
// Shut for old designs: every hook opens only for v.sh.cv (Ship.groups calls groups() only for a ship with a flight deck
// part), a part with def.airGroup, catapult, arrest, skiJump, acLift, hook or deck.fly, Combat.S.cv, ai.wing, or a plane
// extra's c. No top-level DOM or THREE: it loads headless (test/lib/game.js; G.load({ carrier: false }) leaves it out).

// Every tuning number (C2-C4 read the ones beyond the core's)
const CARRIER = {
  CAT: { hold: 0.5, shot: 2.5, cycle: 30, pitch: 0.17 }, // a catapult: s held at full power before it may fire, s the stroke takes at most, s between launches, the pitch (rad) hold climbs at off it
  JUMP: { lose: 0.02, warn: 0.7 },                     // the ski jump: rolling losses (× g); a plane under warn of its weight in thrust is warned it may not climb off the ramp
  TRAP: { catch: 12, amax: 3.8, hold: 4, bolter: 25, thr: 0.35 }, // the wires: m/s closing it takes to catch, g at most, s the wire holds at full throttle, m/s a bolter, the throttle a plane without a hook must be under
  TURN: 45,                                            // s to repair, refuel and rearm an aircraft back in its hangar
  MARSHAL: { alt: 1500, R: 5000 },                     // a plane left in the air orbits her this high and this far out
  LAST: 60,                                            // s to land anywhere once your carrier is going down under you
  KEPT: 240,                                           // [rest] in a room, s of the wall clock her LAST FLIGHT lasts at most (LAST is the sim's: a slow phone or an app switch stretches it); the host believes a kept plane up to KEPT + 15 s after her down
  MAX_PARTS: 150,                                      // the most parts an aircraft from a Hangar Deck may have
  MAX_HANGARS: 16,                                     // the most Hangar Decks a design's air wing names (a forged code's longer list is cut)
  AID: { R: 4000, glide: 3.5 },                        // the landing aid: shown within R m astern of her wires, the glide slope (°) to her third wire
  MP_AI: 4,                                            // the most AI aircraft a player may have up in a room at once
  // [C3] her AI air wing: n up for CAP or a strike; CAP orbits R m round her cap m up at capV m/s, engaging what comes
  // within engage m of her; bingo under this share of its fuel (or under hp of its strength, or out of ammunition); a
  // missile every gap s; skill (the strike's release error); spool s at full power on the catapult before its shot; a
  // strike holds over her (hold m up, holdR out) with no target, looks out to strikeR m (her sea radars, its eyes' eyes m)
  // and makes runs passes at most (with no bombs: strafing runs from out m, in at strafeAlt m, the dive from dive m, off
  // at pull m); the stick banks at most bank rad getting about, no pull past aoa2 rad of angle of attack, full power
  // under slow m/s; home by a point far m further astern, then pre m astern at preAlt m, the gate final m astern on a
  // glide° glide, then on rails at v m/s over her deck, aoa° nose up, stopped within run m; with her lost they divert
  // ashore after divert s
  AI: { n: 2, cap: 3000, R: 8000, capV: 210, engage: 15000, bingo: 0.25, hp: 0.5, gap: 6, skill: 0.7, spool: 1.5, hold: 2500, holdR: 5000, strikeR: 60000, eyes: 15000, runs: 4, out: 5000, dive: 3200, strafeAlt: 250, pull: 550, aoa2: 0.22, slow: 120, bank: 1.05,
    pre: 4500, far: 3500, preAlt: 450, final: 2000, glide: 3.5, v: 70, aoa: 6, run: 80, divert: 120 },
  // [C4] the computer's carriers (an AI ship with a flight deck: the Naval Range's carrier groups, a battle's): her CAP up
  // from her first look; a strike of AI.n at the nearest enemy ship she knows of (her radars, her aircraft's eyes, her
  // own lookouts, or the range controller's call) at most every `again` s; she keeps `stand`..`far` m off the enemy she
  // knows of (opening at Full inside it, closing at Full past it, slow ahead between), and while she launches or takes
  // aircraft aboard (a run on her deck, or one on her glide or lining up for it) she steams into the wind (the sea's wind:
  // the way the swell comes from, SHIP.swellDir + 180°) at Full
  FOE: { stand: 16000, far: 30000, again: 150, ops: 3 },
};

const Carrier = (() => {
  // ==== core ====
  // A part of a carrier's flight deck (what makes Ship.groups call groups(): the same test, inline there)
  const isCvDef = (d) => !!d && !!(d.catapult || d.arrest || d.skiJump || d.airGroup || d.acLift || (d.deck && d.deck.fly));
  // Her flight deck, from Ship.groups (v.sh built, v.hydro): v.sh.cv = { decks (the fly decks: slabs, sponsons, lifts and
  // the ski jump), cats (catapults), wires, jumps (ski jumps), bays (Hangar Decks, in part order), lifts, island (her island
  // part, or null) }, or null with none of them aboard. Read by C2's deck ops; nothing else changes on her.
  function groups(v) {
    const S = v.sh;
    if (!S) return null;
    const cv = { decks: [], cats: [], wires: [], jumps: [], bays: [], lifts: [], island: null };
    let any = false;
    for (const p of v.parts) {
      const d = p.def;
      if (!isCvDef(d) && !d.island) continue;
      if (d.island) { if (!cv.island) cv.island = p; continue; }
      any = true;
      if (d.deck && d.deck.fly) cv.decks.push(p);
      if (d.catapult) cv.cats.push(p);
      if (d.arrest) cv.wires.push(p);
      if (d.skiJump) cv.jumps.push(p);
      if (d.airGroup) cv.bays.push(p);
      if (d.acLift) cv.lifts.push(p);
    }
    S.cv = any ? cv : null;
    return S.cv;
  }

  // ---- the builder's numbers (pure: no DOM, so the tests run them headless)
  // parts from parts, design rows or a template's rows ([type, x, y, rot, opts])
  const partsOf = (x) => {
    if (!Array.isArray(x) || !x.length) return [];
    if (x[0] && x[0].def) return x;
    if (Array.isArray(x[0])) return partsFromDesign(typeof templateRows === 'function' ? templateRows({ parts: x }) : x.map((r) => ({ type: r[0], x: r[1], y: r[2], rot: r[3] || 0, flip: r[1] < 0, ...(r[4] || {}) })));
    return partsFromDesign(x);
  };
  const num = (x) => (Math.abs(x) >= 10 ? Math.round(x).toLocaleString('en-US') : +x.toFixed(1));
  // An aircraft's size as it stands in a hangar: span (m across), len (m nose to tail) and kg. A plane is built nose up
  // (+y), its span across z; a helicopter nose forward (+x), its rotor's disc as wide as it is long (as MP.measure, by
  // each part's box and each of a pair).
  function measure(parts, kind) {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity, kg = 0;
    for (const p of parts) {
      const r = partRect(p), d = p.def, half = d.twinZ ? Math.max(d.w, 0.6) / 2 : partDepth(p) / 2;
      x0 = Math.min(x0, r.l); x1 = Math.max(x1, r.r); y0 = Math.min(y0, r.b); y1 = Math.max(y1, r.t);
      for (const z of partZs(p)) { z0 = Math.min(z0, z - half); z1 = Math.max(z1, z + half); }
      if (d.air && d.air.kind === 'rotor' && !d.wing) { const R = Math.max(d.w, partDepth(p)) / 2; z0 = Math.min(z0, -R); z1 = Math.max(z1, R); } // (a rotor's disc)
      kg += partKg(p);
    }
    if (!parts.length) return { span: 0, len: 0, kg: 0 };
    const zs = z1 > z0 ? z1 - z0 : 0;
    if (kind === 'heli') { const len = Math.max(x1 - x0, 0); return { span: Math.max(zs, len), len, kg }; }
    return { span: zs, len: Math.max(y1 - y0, 0), kg };
  }
  // Does a design fit a Hangar Deck (def.airGroup A)? { ok, why } in the picker's words. A design object ({ kind, parts })
  // must be a plane or a helicopter A takes; rows or parts alone are taken as a plane. free: no price cap (there is none
  // yet: a room's battles may add one), the rest still counts.
  function fits(x, A, free) { // eslint-disable-line no-unused-vars
    const design = x && !Array.isArray(x) ? x : null, kind = design ? design.kind : 'plane', parts = partsOf(design ? design.parts : x);
    if (!A) return { ok: false, why: 'Not a Hangar Deck' };
    if (!parts.length || !findControlPart(parts)) return { ok: false, why: 'No cockpit' };
    if (kind !== 'plane' && kind !== 'heli') return { ok: false, why: 'Not a plane or a helicopter' };
    if (!(A.kinds || ['plane', 'heli']).includes(kind)) return { ok: false, why: kind === 'heli' ? 'Takes planes only' : 'Takes helicopters only' };
    if (parts.some((p) => p.def.ship || p.def.dock || p.def.airGroup)) return { ok: false, why: 'Ship parts don\'t fly off her' };
    if (parts.length > CARRIER.MAX_PARTS) return { ok: false, why: `Too many parts: ${parts.length} of ${CARRIER.MAX_PARTS}` };
    const m = measure(parts, kind);
    if (m.span > A.span + 1e-9) return { ok: false, why: `${num(m.span)} m across: the hangar takes ${num(A.span)} m` };
    if (m.len > A.len + 1e-9) return { ok: false, why: `${num(m.len)} m long: the hangar takes ${num(A.len)} m` };
    if (m.kg > A.kg) return { ok: false, why: `${num(m.kg / 1000)} t: the hangar takes ${num(A.kg / 1000)} t` };
    return { ok: true, why: null };
  }
  // What an aircraft is for, from its weapons: 'fighter' (air-to-air missiles, or guns alone), 'strike' (bombs, rockets,
  // torpedoes, missiles at the ground or the sea), 'multi' (both) or null (unarmed). x: a design ({ parts }), rows or parts.
  function role(x) {
    const parts = partsOf(x && !Array.isArray(x) ? x.parts : x);
    let air = false, ground = false, gun = false;
    for (const p of parts) {
      const w = p.def.weapon;
      if (!w) continue;
      if (w.kind === 'missile') { if (w.seek === 'air' || w.seek === 'active') air = true; else ground = true; }
      else if (w.kind === 'bomb' || w.kind === 'rocket' || w.kind === 'torp') ground = true;
      else if (w.kind === 'gun' || w.kind === 'turret' || w.kind === 'agun') gun = true;
    }
    return air && ground ? 'multi' : ground ? 'strike' : air || gun ? 'fighter' : null;
  }
  // A stock aircraft a Hangar Deck may name (a template of kind plane or helicopter)
  const stockOk = (k) => typeof k === 'string' && typeof TEMPLATES !== 'undefined' && hasOwn(TEMPLATES, k) && (TEMPLATES[k].kind === 'plane' || TEMPLATES[k].kind === 'heli');
  // One Hangar Deck's pick (untrusted: a design, a code, a save): { key } a stock aircraft, { name, kind, parts } a saved
  // one (its rows cleaned: a cockpit, no ship part, at most MAX_PARTS), else null (the hangar's own stock: airGroup.stock).
  // A: the hangar's airGroup (the pick must fit it), else the Hangar Deck's.
  function cleanPick(c, A) {
    if (!c || typeof c !== 'object') return null;
    const G = A || PARTS.hangarDeck.airGroup;
    if (c.key != null) return stockOk(c.key) && fits(TEMPLATES[c.key], G, true).ok ? { key: c.key } : null;
    if (c.kind !== 'plane' && c.kind !== 'heli') return null;
    if (!Array.isArray(c.parts) || c.parts.length > CARRIER.MAX_PARTS) return null;
    const ps = partsFromDesign(c.parts);
    if (!ps.length || !fits({ kind: c.kind, parts: ps }, G, true).ok) return null;
    return { name: (typeof c.name === 'string' && c.name.trim() ? c.name : c.kind === 'heli' ? 'Helicopter' : 'Plane').slice(0, 40), kind: c.kind, parts: designRows(ps) };
  }
  // A design's air wing (design.air: one pick per Hangar Deck aboard, in part order; untrusted), cleaned: an array as long
  // as the design's Hangar Decks (at most MAX_HANGARS), each a cleaned pick or null (its stock), or null when nothing is
  // picked (every hangar its stock: what a design saved without one gets). parts: the design's (rows or parts), so each
  // pick is checked against its own hangar; none: the Hangar Deck's limits, the list kept as long as it came.
  function cleanAir(a, parts) {
    if (!Array.isArray(a)) return null;
    const bays = parts ? partsOf(parts).filter((p) => p.def.airGroup) : null, n = Math.min(bays ? bays.length : a.length, CARRIER.MAX_HANGARS);
    const out = [];
    for (let i = 0; i < n; i++) out.push(cleanPick(a[i], bays ? bays[i].def.airGroup : null));
    return out.some(Boolean) ? out : null;
  }
  // A pick's design rows (a stock aircraft's as the builder loads its template), its kind and name
  function rowsOf(c, A) {
    const G = A || PARTS.hangarDeck.airGroup, k = c && c.key ? c.key : !c ? G.stock : null;
    if (k) {
      if (!stockOk(k)) return null;
      const T = TEMPLATES[k];
      return { kind: T.kind, name: T.name, rows: typeof templateRows === 'function' ? templateRows(T) : T.parts.map((r) => ({ type: r[0], x: r[1], y: r[2], rot: r[3] || 0, flip: r[1] < 0, ...(r[4] || {}) })) };
    }
    return Array.isArray(c.parts) ? { kind: c.kind, name: c.name, rows: c.parts } : null;
  }
  // The air wing a design carries, for the builder's stats line: [{ name, n, kind }] by Hangar Deck, same picks merged
  function wing(parts, air) {
    const bays = partsOf(parts).filter((p) => p.def.airGroup), out = [];
    bays.forEach((p, i) => {
      const r = rowsOf(air && air[i], p.def.airGroup), name = r ? r.name : '?', o = out.find((e) => e.name === name);
      if (o) o.n += p.def.airGroup.n; else out.push({ name, n: p.def.airGroup.n, kind: r ? r.kind : null, rows: r ? r.rows : null });
    });
    return out;
  }
  // An aircraft from design rows, as Flight.start builds a craft (the part tree holding its cockpit): kind plane or heli,
  // its engines staged on, hold, idle; not yet placed. null with no cockpit.
  function build(rows, name, kind) {
    const parts = partsFromDesign(rows), adjAll = buildAdjacency(parts), ctrl = findControlPart(parts);
    if (!ctrl) return null;
    const keep = componentOf(ctrl.id, adjAll), ps = parts.filter((p) => keep.has(p.id)), adj = new Map();
    for (const p of ps) if (p.att != null && !keep.has(p.att)) p.att = null;
    for (const p of ps) adj.set(p.id, new Set([...adjAll.get(p.id)].filter((id) => keep.has(id))));
    const v = new Vessel(ps, adj, EARTH);
    v.kind = kind === 'heli' ? 'heli' : 'plane'; v.stages = computeStages(ps, adj, ctrl.id); v.rebuildGroups();
    for (const p of v.parts) if (p.def.thrust) p.active = true;
    v.stageIdx = v.stages.length; v.sas = 'hold'; v.throttle = 0;
    v.name = typeof name === 'string' && name ? name.slice(0, 40) : v.kind === 'heli' ? 'Helicopter' : 'Plane';
    return v;
  }

  // ==== deck ops ==== [C2]
  // Your own aircraft off her deck and back (plan §1.1 3-8, §3.3-3.4): U on a carrier launches the next ready aircraft of
  // her Hangar Decks onto a free catapult (or the ski jump's run, or a helicopter spotted aft and lashed) and you fly it;
  // the carrier parks (her heading held, her telegraph kept, her crew, damage control, radars and CIWS still at work). A
  // plane from her is a vessel of its own in F.vessels (v.carrier: her, v.bay: its Hangar Deck; C.air: the one she has up),
  // the drones' second-craft pattern. U from it: off the catapult it is struck below again at once; stopped on her deck
  // (lashed) it is struck below and turned round (CARRIER.TURN s); in the air back to her, the plane flying a marshal
  // orbit until U takes it again. Lost, you are back on her at once with no end screen (the airframe gone); her going down
  // under you is a LAST FLIGHT of CARRIER.LAST s to land anywhere. A save puts it back in its hangar.
  // The catapult is kinematic in her frame (catStep, from Flight.catapultStep on a ship), the wires act on the plane's
  // speed relative to her deck (step → trap), both each physics substep after she has moved.
  const G0C = 9.80665;
  const say = (F, t, k) => { if (F && F.toast) F.toast(t, k); };
  const keyName = (id) => (typeof Keys !== 'undefined' && Keys.k ? Keys.k(id) : id);
  const cvOf = (C) => (C && C.sh && C.sh.cv) || null;
  const flies = (a) => !!a && !a.dead && a.hulk == null && !a.isDebris && !!a.control && a.parts.length > 0; // (an aircraft still flying for someone)
  // is she there to fly from: on the flight's list, not doomed, sunk or gone, with her controls
  const shipUp = (C, F) => !!C && !C.dead && !C.fate && C.sunk == null && !C.wreck && !!C.control && C.parts.length > 0 && (!F || !F.vessels || F.vessels.includes(C));
  // is her hull still there to stand on (doomed or not: a catapult's stroke and a held launch outlast her doom)
  const hullUp = (C, F) => !!C && !C.dead && C.sunk == null && !C.wreck && C.parts.length > 0 && (!F || !F.vessels || F.vessels.includes(C));
  const onDeck = (C, p) => !!C && !!p && C.byId.has(p.id) && !p.broken;
  // a Hangar Deck's aircraft ready now (p.acN; none set: full), and those turning round (p.acT: when each is ready again)
  const ready = (p) => (p.acN == null ? p.def.airGroup.n : p.acN);
  const turning = (p) => (Array.isArray(p.acT) ? p.acT.length : 0);
  function clock(C, t) { // (the turnarounds done by t: ready again)
    const cv = cvOf(C);
    if (cv) for (const p of cv.bays) if (Array.isArray(p.acT) && p.acT.length) { const n = p.acT.filter((x) => x <= t).length; if (n) { p.acN = Math.min(p.def.airGroup.n, ready(p) + n); p.acT = p.acT.filter((x) => x > t); if (!p.acT.length) delete p.acT; } }
  }
  // her aircraft ready (left) and aboard in all (aboard: ready, turning round, and the one up)
  function left(C) { const cv = cvOf(C); return cv ? cv.bays.reduce((n, p) => n + (onDeck(C, p) ? ready(p) : 0), 0) : 0; }
  function aboard(C) { const cv = cvOf(C); return cv ? cv.bays.reduce((n, p) => n + (onDeck(C, p) ? ready(p) + turning(p) : 0), 0) : 0; }
  // does U belong to us (a carrier aboard, or a plane from one), not to the drone bays
  function owns(F) { const A = F && F.active; return !!A && ((!!A.carrier && A.kind !== 'drone') || !!cvOf(A)); }
  // a point of her part space in the sim's axes, and back (ship.js's own, exported)
  const W3 = (C, x, y, z, o) => Ship.worldOf(C, x, y, z, o || v3());
  const L3 = (C, P, o) => Ship.localOf(C, P, o || v3());
  // a craft's attitude in her part axes: its pilot frame's forward along f (her part space, unit, in her x-y plane), its
  // up along u, its right along her z
  function relQ(v, f, u) {
    const P = v.pilot, r = v3(0, 0, 1);
    const img = (i) => v3(P.F[i] * f.x + P.U[i] * u.x + P.R[i] * r.x, P.F[i] * f.y + P.U[i] * u.y + P.R[i] * r.y, P.F[i] * f.z + P.U[i] * u.z + P.R[i] * r.z);
    return qbasis(img('x'), img('y'), img('z'));
  }
  // how far its centre sits over what its wheels (else its lowest points) stand on, along its own up
  function standH(v) {
    const U = v.pilot.U, c = v.com, cz = c.z || 0;
    let low = Infinity;
    for (const k of v.wheelPts) if (!(k.retract && v.gearUp)) low = Math.min(low, (k.x - c.x) * U.x + (k.y - c.y) * U.y + (k.z - cz) * U.z - (k.r || 0));
    if (low === Infinity) for (const k of v.hull) low = Math.min(low, (k.x - c.x) * U.x + (k.y - c.y) * U.y + (k.z - cz) * U.z);
    return low === Infinity ? 0 : -low;
  }
  // T/W at full power with what it has lit (the builder's sum: def.thrust kN)
  const twOf = (v) => v.parts.reduce((s, p) => s + (p.def.thrust && p.active !== false ? p.def.thrust * 1000 : 0), 0) / (v.mass * G0C || 1);

  // ---- the launchers: a free catapult (the bow's first), else the ski jump; { K } a run to arm, or { why }
  function catBusy(F, C, p) { const K = F && F.catapult; return (!!K && K.ship === C && K.p === p && K.state !== 'done') || (!!C.cvAI && C.cvAI.runs.some((k) => k.p === p && k.state !== 'done')); } // ([C3] or one of her AI aircraft's run)
  function launcher(F, C, v) { const S = launchSite(F, C); return S.why ? S : { K: arm(F, C, v, S.p, S.jump) }; }
  // the launcher free now ({ p, jump }), or { why } (looked for before an aircraft is built: her AI's queue asks each frame)
  function launchSite(F, C) {
    const cv = cvOf(C), t = F.time || 0;
    const cats = cv.cats.filter((p) => onDeck(C, p)).sort((a, b) => b.x - a.x);
    const free = cats.find((p) => !catBusy(F, C, p) && t - (p.catAt ?? -1e9) >= (p.def.catapult.cycle || CARRIER.CAT.cycle));
    if (free) return { p: free, jump: false };
    const jump = cv.jumps.find((p) => onDeck(C, p) && !catBusy(F, C, p));
    if (jump) return { p: jump, jump: true };
    if (cats.length) { const w = Math.min(...cats.map((p) => (p.def.catapult.cycle || CARRIER.CAT.cycle) - (t - (p.catAt ?? -1e9)))); return { why: `Catapults busy: ${Math.max(1, Math.ceil(w))} s` }; }
    return { why: cv.cats.length || cv.jumps.length ? 'The catapults are out of action' : 'No catapult or ski jump: only helicopters can take off from her' };
  }
  // A run: F.catapult = { ship, p (the catapult or ski jump), v (the plane), jump, len (m of track), spd (a catapult's throw
  // over her own speed), a (its acceleration), s (m along), u (m/s along, relative to her), state 'hold' | 'shot' | 'done',
  // h (its centre over the track) }. A catapult's track runs its part's last len m to its forward end, flush on the deck
  // (its part's foot); a ski jump's is its run: along the deck to the ramp's foot, then up the ramp to its lip.
  function arm(F, C, v, p, jump) {
    const d = p.def, o = partPt(p, 0, 0), a = partPt(p, 1, 0), ax = norm3(v3(a.x - o.x, a.y - o.y, 0)), J = jump ? d.skiJump : null;
    const len = jump ? J.run : d.catapult.len, spd = jump ? 0 : d.catapult.v;
    return { ship: C, p, v, jump, ax, len, spd, a: jump ? 0 : (spd * spd) / (2 * len), s: 0, u: 0, state: 'hold', h: standH(v), z: partZ(p), t0: F.time || 0 };
  }
  // where a run's plane is at s (her part space): its point on the track, the track's forward and up there
  function trackAt(K, s, out) {
    const p = K.p, d = p.def, ax = K.ax, up = v3(-ax.y, ax.x, 0);
    let lx, ly, sl = 0;
    if (!K.jump) { lx = d.w / 2 - K.len + s; ly = -d.h / 2; }
    else {
      const foot = Math.min(1.2, d.h * 0.3), into = s - (K.len - d.w); // (m up the ramp; before it, along the deck aft of its foot)
      if (into <= 0) { lx = -d.w / 2 + into; ly = -d.h / 2 + foot; }
      else { const u = clamp(into / d.w, 0, 1); lx = -d.w / 2 + into; ly = -d.h / 2 + foot + (d.h - foot) * u * u; sl = Math.atan((2 * (d.h - foot) * u) / d.w); }
    }
    const P = partPt(p, lx, ly), cs = Math.cos(sl), sn = Math.sin(sl);
    out.f = v3(ax.x * cs + up.x * sn, ax.y * cs + up.y * sn, 0); out.u = v3(-ax.x * sn + up.x * cs, -ax.y * sn + up.y * cs, 0);
    out.P = v3(P.x + out.u.x * K.h, P.y + out.u.y * K.h, K.z); out.sl = sl;
    return out;
  }
  const _tk = {}, _tw = v3(), _tv = v3();
  // Flight.catapultStep's first line for a run on a ship (each substep, after she has moved): the plane put on her track
  // at s, moving with her plus u along it; a catapult's shuttle throws it to its speed over the stroke, a ski jump's plane
  // runs on its own thrust (less rolling losses and the ramp's climb); off the end it flies
  function catStep(F, K, h) {
    const v = F.active, C = K.ship;
    if (K.state === 'done') return;
    if (v !== K.v || v.dead || !v.parts.length || F.destroyed || !hullUp(C, F) || !onDeck(C, K.p)) { K.state = 'done'; if (F.updateHUD) F.updateHUD(true); return; }
    if (K.state === 'shot') {
      if (K.jump) { const T = trackAt(K, K.s, _tk); K.u = Math.max(0, K.u + ((v.thrust || 0) / v.mass - CARRIER.JUMP.lose * G0C - G0C * Math.sin(T.sl)) * h); }
      else K.u = Math.min(K.spd, K.u + K.a * h);
      K.s = Math.min(K.len, K.s + K.u * h);
    }
    const T = trackAt(K, K.s, _tk);
    W3(C, T.P.x, T.P.y, T.P.z, _tw);
    v.x = _tw.x; v.y = _tw.y; v.z = _tw.z;
    v.q = qnorm(qmul(C.q, relQ(v, T.f, T.u)));
    C.pointVel(v3(v.x - C.x, v.y - C.y, v.z - C.z), _tv);
    const fw = qrot(C.q, T.f.x, T.f.y, T.f.z);
    v.vx = _tv.x + fw.x * K.u; v.vy = _tv.y + fw.y * K.u; v.vz = _tv.z + fw.z * K.u;
    v.av = v3(C.av.x, C.av.y, C.av.z);
    if (K.state === 'shot' && (K.s >= K.len || (K.jump && K.u <= 0 && K.s > 1))) {
      K.state = 'done'; v.landed = false; v.restTime = 0;
      if (v.sas === 'hold') { v.holdPitch = K.jump ? null : CARRIER.CAT.pitch; v.holdBank = 0; } // (the autopilot holds the climb: a catapult's rotation, the ramp's own angle)
      say(F, K.jump ? 'Off the ramp: climb!' : 'Off the catapult: climb!');
      if (F.updateHUD) F.updateHUD(true);
    }
  }
  // LAUNCH (L, the button) on a ship's run: Flight.launchCatapult has checked the engines and throttle; the catapult's
  // stroke is timed from now (its cycle), a thump and a buzz
  function fired(F, K) { if (K && K.ship) { K.p.catAt = F.time || 0; K.t1 = F.time || 0; if (typeof Sound !== 'undefined' && Sound.cat) Sound.cat(0, K.jump); } } // ([C5] the catapult's thump and hiss, the ski jump's roar: audio.js)

  // ---- U: the key, launch, take, back, stow
  // The aircraft key (U) and the ship's FLY / a plane's SHIP button: from her, take her plane again or launch the next;
  // from her plane, back to her (struck below off the catapult or stopped on her deck); in a LAST FLIGHT, end it
  function key(F) {
    const A = F && F.active;
    if (!A || F.destroyed) return false;
    if (A.carrier && A.kind !== 'drone') {
      if (F.carrierDown) return endLastFlight(F);
      return back(F);
    }
    if (cvOf(A)) {
      const a = A.air;
      if (flies(a) && F.vessels.includes(a)) return take(F, a);
      return launch(F, A);
    }
    return false;
  }
  function take(F, a) {
    const C = a.carrier;
    if (C) { C._scale = F.scale; park(F, C); }
    F.switchTo(a, true, true);
    say(F, `${a.name} · ${keyName('drone')}: back to the ${C ? C.name : 'carrier'}`);
    return true;
  }
  // Launch the next ready aircraft (her first Hangar Deck with one ready) and fly it. Refused, with the reason, when she
  // is going down, has no Hangar Deck or nothing ready (the next turnaround's time), no launcher free (a plane), in a room
  // (C5), or when the picked aircraft can't be built.
  function launch(F, C) {
    const no = (t) => { say(F, t, 'warn'); return false; };
    if (!F || !C || F.destroyed || F.carrierDown) return false;
    const cv = cvOf(C);
    if (!cv) return no('No flight deck aboard');
    if (!shipUp(C, F)) return no('She is going down: no launch');
    if (F.mp && mpOwnUp()) return no('One aircraft at a time in a room'); // [C5] (shared with the drones: MP's own extra, c 1-3)
    if (!cv.bays.length) return no('No Hangar Deck aboard: nothing to fly');
    if (flies(C.air) && F.vessels.includes(C.air)) return take(F, C.air);
    const t = F.time || 0;
    clock(C, t);
    const bays = cv.bays.filter((p) => onDeck(C, p)), bay = bays.find((p) => ready(p) > 0);
    if (!bay) {
      const next = Math.min(...bays.flatMap((p) => p.acT || []));
      return no(Number.isFinite(next) ? `Next aircraft ready in ${Math.max(1, Math.ceil(next - t))} s` : bays.length ? 'The hangars are empty' : 'The hangars are out of action');
    }
    const i = cv.bays.indexOf(bay), r = rowsOf(C.airChoice && C.airChoice[i], bay.def.airGroup), v = r && build(r.rows, r.name, r.kind);
    if (!v) return no(`No aircraft for the ${bay.def.name}`);
    const m = typeof Settings !== 'undefined' ? Settings.get('planeStart') : null; // (as a new flight's plane starts: Settings → Planes start in)
    if (v.kind === 'plane') v.sas = m === 'aim' ? (F.aim3D && F.aim3D() ? 'aim' : 'hold') : ['level', 'heading', 'manual'].includes(m) ? m : 'hold';
    let K = null;
    if (v.kind === 'plane') {
      const L = launcher(F, C, v);
      if (L.why) return no(L.why);
      K = L.K;
      if (v.hasFlaps) v.flaps = 1; // (take-off flaps, as a carrier launch has them: the pilot raises them once climbing)
      catStep({ active: v, time: t, vessels: [C], destroyed: false }, K, 0); // (put on its track: still, held)
      if (K.jump) { const tw = twOf(v); if (tw < CARRIER.JUMP.warn) say(F, `Thrust ${tw.toFixed(2)} of its weight: it may not climb off the ramp (needs ${CARRIER.JUMP.warn})`, 'warn'); }
    } else spot(C, v);
    // the links: one aircraft fewer ready in its hangar, she parks and the aircraft is flown
    v.carrier = C; v.bay = bay; C.air = v;
    bay.acN = ready(bay) - 1;
    C._scale = F.scale;
    F.vessels.push(v);
    park(F, C);
    F.switchTo(v, true, true);
    if (K) F.catapult = K;
    F.scale = F.naturalScale ? F.naturalScale(v) : F.scale;
    if (typeof Sound !== 'undefined' && Sound.separate) Sound.separate();
    if (typeof haptic === 'function') haptic(20);
    say(F, K ? `${v.name} ${K.jump ? 'at the ski jump' : 'on the catapult'}: full throttle (${keyName('thrFull')}), then LAUNCH (${keyName('catapult')}) · ${keyName('drone')}: back to her` : `${v.name} on her deck · ${keyName('drone')}: back to her`);
    if (F.mp && typeof MP !== 'undefined' && typeof MP.sendExtra === 'function') MP.sendExtra(v); // [C5] (the room sees it on her deck: our extra, c 1-3, as a bay's drone)
    if (F.updateHUD) F.updateHUD(true);
    return true;
  }
  // A helicopter is spotted on her aftmost flight deck slab, along her, and lashed there: it lifts off on its collective
  function spot(C, v) {
    const cv = cvOf(C), D = cv.decks.filter((p) => !p.def.skiJump && onDeck(C, p)).sort((a, b) => a.x - b.x)[0] || cv.decks[0];
    const o = partPt(D, 0, D.def.h / 2), f = v3(1, 0, 0), u = v3(0, 1, 0), P = W3(C, o.x, o.y + standH(v) + 0.05, partZ(D));
    v.x = P.x; v.y = P.y; v.z = P.z; v.q = qnorm(qmul(C.q, relQ(v, f, u)));
    const pv = C.pointVel(v3(v.x - C.x, v.y - C.y, v.z - C.z)); v.vx = pv.x; v.vy = pv.y; v.vz = pv.z; v.av = v3(C.av.x, C.av.y, C.av.z);
    const Dk = Ship.D.find((k) => k.p === D);
    if (Dk) Ship.lash(v, Dk);
  }
  // She parks while her aircraft flies: her heading held (sas 'hold'; hand steering comes back with you), her telegraph
  // as it was; parked (combat.js: a hit on her is told to you)
  function park(F, C) {
    if (!C._cvPark) C._cvPark = { sas: C.sas };
    C.sas = 'hold'; C.parked = true;
    if (C.sh) C.sh.hold = null; // (her heading now, when the helm next looks)
  }
  function unpark(C) {
    const P = C && C._cvPark;
    if (!P) return;
    C._cvPark = null; C.parked = false;
    if (P.sas) C.sas = P.sas;
  }
  // a Hangar Deck's own aircraft up (her plane and her AI's), not counting a (the one being struck below)
  function upFrom(C, p, a) { let n = 0; for (const o of [C.air, ...wingUp(C.cvAI)]) if (o && o !== a && !o.dead && o.bay === p) n++; return n; }
  // From her plane back to her (U, SHIP): off the catapult or ramp, struck below again with no turnaround; stopped on her
  // deck, struck below and turned round; else the plane flies on (in the air: a marshal orbit) and you are on her
  function back(F) {
    const a = F && F.active, C = a && a.carrier;
    if (!C || a.kind === 'drone') return false;
    if (F.carrierDown) return endLastFlight(F);
    if (!shipUp(C, F)) return false;
    const K = F.catapult;
    if (K && K.ship === C && K.v === a && K.state === 'hold') { K.state = 'done'; return stow(F, a, false); }
    if (K && K.ship === C && K.v === a && K.state === 'shot') { say(F, `Launching: ${keyName('drone')} once it is off the ${K.jump ? 'ramp' : 'catapult'}`); return false; } // (mid-stroke: never abandoned on the track)
    if (stopped(a, C)) return stow(F, a, true);
    if (a.trap && a.trap.S === C) { say(F, `On the wire: ${keyName('drone')} once it has stopped you`); return false; } // (the roll-out: struck below once stopped)
    F.switchTo(C, true, true);
    say(F, `Back on the ${C.name} · ${keyName('drone')}: the ${a.name}`);
    return true;
  }
  // stopped on her deck: lashed to her, or held by her wire at rest
  function stopped(a, C) { return (!!a.lash && a.lash.s === C) || (!!a.trap && a.trap.S === C && a.trap.u === 0 && relSpeed(a, C) < 1); }
  function relSpeed(a, C) { const pv = C.pointVel(v3(a.x - C.x, a.y - C.y, a.z - C.z)); return Math.hypot(a.vx - pv.x, a.vy - pv.y, a.vz - pv.z); }
  // Struck below: the aircraft goes back in its Hangar Deck (another if its own is gone), turned round (TURN s: repaired,
  // refuelled, rearmed) or, off the catapult, ready at once; you are back on her
  function stow(F, a, turn, quiet) { // ([C3] quiet: her AI aircraft's, told by the AI's own words)
    const C = a.carrier, cv = cvOf(C);
    const was = F.active === a;
    a.dead = true;
    mpDrop(F, a, 'despawn'); // [C5] (struck below: gone from the room quietly)
    const i = F.vessels.indexOf(a);
    if (i >= 0) F.vessels.splice(i, 1);
    if (a.lash) Ship.unlash(a);
    a.trap = null;
    if (C.air === a) C.air = null;
    const room = (p) => onDeck(C, p) && ready(p) + turning(p) + upFrom(C, p, a) < p.def.airGroup.n; // (its own up count: they come home to it)
    const kin = (p) => { const r = p && cv ? rowsOf(C.airChoice && C.airChoice[cv.bays.indexOf(p)], p.def.airGroup) : null; return r ? r.name : null; }; // (a deck of its own type first)
    const bay = onDeck(C, a.bay) ? a.bay : cv && (cv.bays.find((p) => room(p) && kin(p) === kin(a.bay)) || cv.bays.find(room));
    if (bay) {
      if (turn) { const T = (bay.def.airGroup.turn || CARRIER.TURN); (bay.acT || (bay.acT = [])).push((F.time || 0) + T); if (bay.acN == null) bay.acN = bay.def.airGroup.n - 1; }
      else bay.acN = Math.min(bay.def.airGroup.n - turning(bay), ready(bay) + 1);
    }
    if (typeof FX !== 'undefined' && FX.puff) FX.puff(a.body, { x: a.x, y: a.y, z: a.z }, { x: a.vx, y: a.vy, z: a.vz }, 6, '#cfd5dc');
    if (was) F.switchTo(C, true, true);
    if (!quiet) say(F, turn ? `${a.name} struck below: ready again in ${bay ? bay.def.airGroup.turn || CARRIER.TURN : CARRIER.TURN} s · ${left(C)} ready` : `${a.name} back in the hangar · ${left(C)} ready`);
    return true;
  }
  // The plane left behind (Flight.switchTo, from it to anything): in the air it flies a marshal orbit round her (heading
  // mode, MARSHAL.alt over the sea, MARSHAL.R out) until it is taken again; on the ground or a deck it stays
  function leave(F, a) {
    if (!a || a.kind !== 'plane' || a.landed || a.lash || a.trap || !flies(a)) return;
    if (!a._marshal) a._marshal = { sas: a.sas };
    a.sas = 'heading'; a.altHold = null; a.hdgHold = null;
  }
  function takeBack(a) { // (the pilot's again: its own mode back)
    const M = a && a._marshal;
    if (!M) return;
    a._marshal = null; a.sas = M.sas || 'hold'; a.altHold = null; a.hdgHold = null; a.holdPitch = null; a.holdBank = null;
  }
  // a marshalling plane's heading and height (each frame): toward her, then round her MARSHAL.R out, left-handed
  function marshal(F, a, dt) {
    const C = a.carrier, Mh = CARRIER.MARSHAL;
    if (!C || C.dead || a.landed) return;
    const Sf = surfaceFrame(a.x, a.y, a.z), dx = C.x - a.x, dy = C.y - a.y, dz = C.z - a.z;
    const e = dx * Sf.east.x + dy * Sf.east.y + dz * Sf.east.z, n = dx * Sf.north.x + dy * Sf.north.y + dz * Sf.north.z, d = Math.hypot(e, n), brg = Math.atan2(e, -n);
    a.hdgHold = wrapAngle(brg - (Math.PI / 2 + Math.atan((Mh.R - d) / (0.3 * Mh.R))));
    a.altHold = Mh.alt;
    a.throttle = clamp(0.55 + (150 - (a.airspeed || a.speed())) * 0.02, 0.25, 0.95);
    if (a.hasRetract && !a.gearUp && a.altitude() > 150) { a.gearUp = true; for (const p of a.wheels) if (p.def.wheel.retract) p.retracted = true; }
  }

  // ---- the wires (Flight.physicsTick, when Combat.S.cv: each substep, after every craft has moved)
  // A plane whose wheels touched a carrier's flight deck this step (ship.js deckContacts: v._flyDeck) inside one of her
  // Arresting Wires' rectangles, closing on her faster than TRAP.catch along the lane (within 45°), its hook down (a
  // Tailhook part: at any throttle) or its throttle back (TRAP.thr: the old wires' rule), is caught: "WIRE n". Then its
  // speed relative to her deck along its own way is cut to the wire's (slowed to stop within the gear's run: a hooked
  // plane's in 0.8 of it, at most TRAP.amax g), and held at rest until it is lashed (throttle back) or, at full throttle
  // TRAP.hold s, the wire lets go. Missing the wires fast (forward of them, or through them unhooked with the throttle
  // up): "BOLTER". Only her deck's relative velocity is touched, never the absolute.
  function step(h, F) {
    for (const v of F.vessels) {
      if (v.kind !== 'plane' || v.remote || v.dead || (v.ai && v.ai.wing)) continue; // ([C3] her AI aircraft: launched and recovered on rails, aiStep)
      // (a touchdown: on a flight deck after 1.5 s in the air, so a bolter is never a take-off's run)
      if (!v.wheelsDown) v._airT = (v._airT || 0) + h;
      else { if (v._flyDeck && (v._airT || 0) >= 1.5) v._land = F.time || 0; v._airT = 0; }
      if (v.trap) hold(v, h, F);
      else if (v._flyDeck) tryWire(v, F);
      v._flyDeck = null;
    }
    aiStep(h, F); // [C3]
  }
  const _rv = v3(), _lp = v3();
  function relVel(v, C, o) { const pv = C.pointVel(v3(v.x - C.x, v.y - C.y, v.z - C.z)); o.x = v.vx - pv.x; o.y = v.vy - pv.y; o.z = v.vz - pv.z; return o; }
  // a wire part's lane in her part space: its forward (along the part, turned by arrest.ang toward port) and the plane's
  // place in the part's own frame (lx along it, lz across)
  function laneOf(w) { const a = ((w.def.arrest.ang || 0) * Math.PI) / 180, o = partPt(w, 0, 0), x = partPt(w, 1, 0); return v3((x.x - o.x) * Math.cos(a), (x.y - o.y) * Math.cos(a), Math.sin(a)); }
  function inPart(w, L) { const o = partPt(w, 0, 0), x = partPt(w, 1, 0), ex = x.x - o.x, ey = x.y - o.y, dx = L.x - o.x, dy = L.y - o.y; return { lx: dx * ex + dy * ey, lz: L.z - partZ(w) }; }
  function tryWire(v, F) {
    const D = v._flyDeck, C = D && D.v, cv = cvOf(C);
    if (!cv || !cv.wires.length || !v.wheelsDown || C.remote || foeCv(C)) return; // (never an enemy carrier's wires, as the landing aid)
    const K = F.catapult;
    if (K && K.v === v && K.state !== 'done') return;
    relVel(v, C, _rv);
    const sp = Math.hypot(_rv.x, _rv.y, _rv.z), L = L3(C, v, _lp), hook = !!v._hook && !v.gearUp;
    let inLane = false;
    for (const w of cv.wires) {
      if (!onDeck(C, w)) continue;
      const P = inPart(w, L), d = w.def;
      if (Math.abs(P.lx) > d.w / 2 || Math.abs(P.lz) > partDepth(w) / 2) continue;
      inLane = true;
      const ln = laneOf(w), lw = qrot(C.q, ln.x, ln.y, ln.z), along = _rv.x * lw.x + _rv.y * lw.y + _rv.z * lw.z;
      if (along < (d.arrest.catch || CARRIER.TRAP.catch) || along < sp * 0.7) continue;
      if (!hook && v.throttle > CARRIER.TRAP.thr) { v._miss = true; continue; }
      const xs = cvWires(d), n = xs.reduce((b, x, j) => (Math.abs(x - P.lx) < Math.abs(xs[b] - P.lx) ? j : b), 0) + 1;
      const dir = qunrot(C.q, _rv.x, _rv.y, _rv.z); dir.y = 0; norm3(dir); // (its own way over her deck, in her part axes, along her deck)
      v.trap = { S: C, w, n, dir, x0: v3(L.x, L.y, L.z), run: (d.arrest.run || 95) * (hook ? 0.8 : 1), amax: (d.arrest.amax || CARRIER.TRAP.amax) * G0C, u: sp, u0: sp, t: 0, full: 0, at: F.time || 0, hook };
      cvHud.msg = `WIRE ${n}`; cvHud.msgAt = F.time || 0; cvHud.v = v;
      if (v === F.active) { say(F, `WIRE ${n}${hook ? '' : ' (no hook: throttle back)'}`); if (typeof Sound !== 'undefined' && Sound.trap) Sound.trap(0); if (typeof haptic === 'function') haptic([30, 20, 60]); } // ([C5] the hook's thud and the cable paying out: audio.js)
      return;
    }
    // a bolter: fast over her deck forward of the wires, or through them without being caught
    const B = CARRIER.TRAP.bolter;
    if (sp > B && (v._miss || !inLane) && v._land != null && (F.time || 0) - v._land < 3 && (v._boltAt == null || (F.time || 0) - v._boltAt > 8)) {
      const fwd = cv.wires.some((w) => onDeck(C, w) && inPart(w, L).lx > w.def.w / 2) || v._miss;
      if (fwd) {
        v._boltAt = F.time || 0; v._miss = false;
        cvHud.msg = 'BOLTER: full power, go round'; cvHud.msgAt = F.time || 0; cvHud.v = v;
        if (v === F.active) say(F, 'BOLTER: full power, go round', 'warn');
      }
    }
  }
  function hold(v, h, F) {
    const T = v.trap, C = T.S;
    if (!C || C.dead || !C.parts.length || !onDeck(C, T.w) || v.dead) { v.trap = null; return; }
    if (v.lash) { v.trap = null; return; } // (lashed: it rides her)
    relVel(v, C, _rv);
    const fw = qrot(C.q, T.dir.x, T.dir.y, T.dir.z), L = L3(C, v, _lp);
    const run = (L.x - T.x0.x) * T.dir.x + (L.y - T.x0.y) * T.dir.y + (L.z - T.x0.z) * T.dir.z, vr = _rv.x * fw.x + _rv.y * fw.y + _rv.z * fw.z;
    T.t += h; T.run0 = Math.max(T.run0 || 0, run);
    if (T.u > 0) { const rem = Math.max(0.5, T.run - run), a = Math.min(T.amax, (T.u * T.u) / (2 * rem)); T.u = Math.max(0, T.u - Math.max(a, 2) * h); if (T.u === 0) { T.stopAt = F.time || 0; T.stop = run; } }
    // its way along over the wire's speed (or, held at rest, rolling back off it) is taken off
    const lim = T.u, dv = vr > lim ? vr - lim : T.u === 0 && vr < -0.05 ? vr : 0;
    if (dv) { v.vx -= fw.x * dv; v.vy -= fw.y * dv; v.vz -= fw.z * dv; }
    if (T.u === 0) {
      T.full = v.throttle > 0.9 ? T.full + h : 0;
      if (T.full > CARRIER.TRAP.hold) { v.trap = null; if (v === F.active) say(F, 'The wire let go', 'warn'); }
    }
  }

  // ---- losing her plane, her going down under it (LAST FLIGHT), saves
  // The flown plane is lost (Flight.onDestroyed's first line): back on her at once, no end screen, nothing booked; its
  // hulk falls and crashes as any (death.js). Her going down: the LAST FLIGHT's end instead. true: handled.
  function lost(F, a) {
    const C = a && a.carrier;
    if (!F || !C || F.active !== a || a.kind === 'drone') return false;
    if (F.carrierDown || !shipUp(C, F)) { if (!F.carrierDown) lastFlight(F, C); return endLastFlight(F); }
    mpDrop(F, a, 'down', whoDid(a, F)); // [C5] (the room sees it go down: nothing booked)
    if (C.air === a) C.air = null;
    if (F.catapult && F.catapult.v === a) F.catapult.state = 'done';
    F.crashedAt = null;
    F.switchTo(C, true, true);
    if (C._scale != null) F.scale = C._scale;
    say(F, `Aircraft lost: back on the ${C.name}`, 'warn');
    return true;
  }
  // She is going down under the flown plane (frame's poll): CARRIER.LAST s to land anywhere (stopped on the ground, or
  // lashed to another deck: the plane is yours from then on); her loss is told now in a room
  function lastFlight(F, C) {
    const A = F && F.active;
    if (!A || A.carrier !== C || F.carrierDown) return;
    F.carrierDown = C;
    cvHud.lastEnd = (F.time || 0) + CARRIER.LAST;
    cvHud.lastWall = F.mp ? wallNow() : null; // [rest] (a room's: the host times a kept plane by its clock, CARRIER.KEPT)
    if (F.mp && typeof MP !== 'undefined' && typeof MP.announceDown === 'function') MP.announceDown(C);
    if (typeof haptic === 'function') haptic([80, 50, 140]);
    say(F, `The ${C.name} is going down! ${CARRIER.LAST} s to land anywhere`, 'warn');
    if (F.updateHUD) F.updateHUD(true);
  }
  function wallNow() { return typeof performance !== 'undefined' ? performance.now() : Date.now(); }
  // the LAST FLIGHT ends (its time out, the plane lost, or U): back to her and her end, today's way
  function endLastFlight(F) {
    const C = F && F.carrierDown;
    if (!C) return false;
    const a = F.active && F.active.carrier === C ? F.active : C.air;
    if (a) mpDrop(F, a, 'down', whoDid(a, F)); // [C5] (shot down or still flying: the room hears it once)
    if (C.air === a) C.air = null;
    if (F.active !== C) F.switchTo(C, true, true);
    if (F.active !== C) { // (a ship with no controls left: by hand, as the drones' LAST FLIGHT)
      const x = F.active;
      if (x && x.ctl) { x.ctl.v = x.ctl.h = x.ctl.r = 0; }
      F.active = C;
      if (typeof Controls !== 'undefined' && Controls.relayout) Controls.relayout();
    }
    if (C._scale != null) F.scale = C._scale;
    F.destroyed = false;
    if (F.onDestroyed) F.onDestroyed();
    return true;
  }
  // down safe in a LAST FLIGHT: on a ship's deck, lashed to one other than her that is afloat and not the enemy's; else
  // stopped on the ground (never on her own doomed deck, held on her catapult or her wire, nor on an enemy's deck)
  function safe(F, a) {
    const K = F.catapult;
    if (a.trap || (K && K.v === a && K.state !== 'done')) return false;
    if (a.lash) return a.lash.s !== F.carrierDown && !a.lash.s.fate && !foeCv(a.lash.s);
    if (!a.landed || a.speed() >= 1.5) return false;
    for (const s of F.vessels) if (s.sh && s !== a && (s === F.carrierDown || s.fate || foeCv(s)) && !s.dead && s.parts.length && hd3(a, s) < (s.reach || 300) && relSpeed(a, s) < 1.5) return false; // (stopped on her deck, a doomed one's or an enemy's: not safe)
    return true;
  }
  // landed safe in a LAST FLIGHT: the plane is yours, no carrier's any more
  function saved(F, a) {
    const C = F.carrierDown;
    F.carrierDown = null; cvHud.lastEnd = null; cvHud.lastWall = null;
    if (C && C.air === a) C.air = null;
    a.carrier = null; a.bay = null;
    say(F, `Down safe: the ${a.name} is yours now`, 'achievement');
    if (F.updateHUD) F.updateHUD(true);
  }
  // A save with her plane up (Flight.serialize): each carrier saved with that aircraft back in its hangar, ready (the
  // serialised rows only; the live parts are left alone)
  function forSave(data, F, keep) {
    if (!data || !Array.isArray(data.vessels) || !Array.isArray(keep)) return data;
    keep.forEach((C, i) => {
      const row = data.vessels[i];
      if (!cvOf(C) || !row || !Array.isArray(row.parts)) return;
      if (C._cvPark && C._cvPark.sas) row.sas = C._cvPark.sas; // (her own helm mode, as U back would give it)
      const up = [C.air, ...wingUp(C.cvAI)]; // ([C3] her AI aircraft up too: each back in its hangar, ready)
      for (const a of up) {
        if (!flies(a) || !a.bay) continue;
        const r = row.parts.find((q) => q && q.id === a.bay.id), n = a.bay.def.airGroup.n;
        if (r) { r.acN = Math.min(n - (Array.isArray(r.acT) ? r.acT.length : 0), (r.acN == null ? n : r.acN) + 1); if (r.acN >= n && !r.acT) delete r.acN; }
      }
    });
    return data;
  }

  // ---- the frame (Combat.frame, when Combat.S.cv): turnarounds, her plane's marshal, her going down, the shoal stop
  const cvHud = { msg: '', msgAt: -1e9, v: null, hitAt: -1e9, lastEnd: null, lastWall: null, shoalAt: -1e9, warpAt: -1e9, pad: false }; // ([C3] warpAt: the warp's hold told; pad: the AIR pad open)
  function frame(F, dt) {
    const t = F.time || 0, A = F.active;
    for (const C of F.vessels) if (cvOf(C) && !C.remote) clock(C, t);
    for (const a of F.vessels) if (a._marshal && a !== A && !a.dead) marshal(F, a, dt);
    aiFrame(F, dt); // [C3] (her AI air wing: the orders' queue, and each of her aircraft flown)
    if (F.mp) mpSync(F, t); // [C5] (her aircraft in the room: their guns for show, what is gone dropped)
    const C = A && A.carrier && A.kind !== 'drone' ? A.carrier : null;
    if (C && !F.destroyed) {
      if (!F.carrierDown && !shipUp(C, F)) lastFlight(F, C);
      if (F.carrierDown === C) {
        if (safe(F, A)) { saved(F, A); if (F.mp && typeof MP !== 'undefined' && typeof MP.keepPlane === 'function') MP.keepPlane(A); } // ([rest] in a room it becomes our main craft there too: MP.keepPlane)
        else if ((cvHud.lastEnd != null && t >= cvHud.lastEnd) || (cvHud.lastWall != null && wallNow() - cvHud.lastWall >= CARRIER.KEPT * 1000)) endLastFlight(F); // ([rest] a room's also ends on the wall clock: never a landing its host would refuse)
      } else if (C._cvPark) shoal(F, C, t);
    }
  }
  // While she is parked: the sea bed ahead within 1.5 km shallower than her draught and 5 m: STOP is rung and you are told
  function shoal(F, C, t) {
    if (t - cvHud.shoalAt < 1) return;
    cvHud.shoalAt = t;
    const S = C.sh, sp = C.speed();
    if (!S || sp < 1 || !(S.tel > 0)) return;
    const f = v3(C.vx / sp, C.vy / sp, C.vz / sp), need = (C.draft || 10) + 5, loc = {};
    for (let d = 250; d <= 1500; d += 250) {
      const x = C.x + f.x * d, y = C.y + f.y * d, z = C.z + f.z * d;
      Terrain.locate(C.body, x, y, z, loc);
      if (-Ship.floorAt(C.body, loc.a, loc.z) < need) { S.tel = 0; say(F, `${C.name}: shoal water ahead, all stop`, 'warn'); return; }
    }
  }
  // her hit while her plane flies (Combat.damage's line for a parked ship): the alert line says so for 3 s, a buzz
  function alarm(F) {
    const t = F && Number.isFinite(F.time) ? F.time : 0;
    if (t >= cvHud.hitAt && t - cvHud.hitAt < 0.5) return;
    cvHud.hitAt = t;
    if (typeof haptic === 'function') haptic([80, 40, 80]);
    if (F && F.updateHUD) F.updateHUD(true);
  }
  // what the alert line says first while her plane is flown: the LAST FLIGHT's count, her hit, the wire or a bolter
  function alertText(F) {
    const A = F && F.active;
    if (!A || F.destroyed) return null;
    const t = F.time || 0;
    if (A.carrier && A.kind !== 'drone') {
      if (F.carrierDown && cvHud.lastEnd != null) return `${A.carrier.name.toUpperCase()} GOING DOWN · land anywhere: ${Math.max(0, Math.ceil(cvHud.lastEnd - t))} s`;
      if (t >= cvHud.hitAt && t - cvHud.hitAt < 3) return `${A.carrier.name.toUpperCase()} HIT · ${typeof Controls !== 'undefined' && Controls.touch ? 'tap SHIP' : `${keyName('drone')}: back`}`;
    }
    if (cvHud.v === A && t - cvHud.msgAt < 3) return cvHud.msg;
    return null;
  }

  // ---- the landing aid (main.js, a plane in the 3D view with a carrier's wires in play): a "ball" on the glide slope
  // (CARRIER.AID.glide° to her third wire: amber above or below the green datum bars, on them within ±0.5°), a lineup
  // caret along her angled lane, the closing speed. Within AID.R astern, gear down; at most 30 canvas calls.
  function aidOf(F) {
    const v = F && F.active;
    if (!v || v.kind !== 'plane' || v.gearUp || F.destroyed || v.trap || v.lash) return null;
    let best = null;
    for (const C of F.vessels) {
      const cv = cvOf(C);
      if (!cv || C.dead || C === v || C.body !== v.body || foeCv(C)) continue; // ([C4] never an enemy carrier's deck)
      for (const w of cv.wires) {
        if (!onDeck(C, w)) continue;
        const xs = cvWires(w.def), tx = xs[Math.min(2, xs.length - 1)], o = partPt(w, tx, w.def.h / 2), P = W3(C, o.x, o.y, partZ(w));
        const ln = laneOf(w), fw = qrot(C.q, ln.x, ln.y, ln.z), up = qrot(C.q, 0, 1, 0), rt = qrot(C.q, -ln.z, 0, ln.x);
        const dx = v.x - P.x, dy = v.y - P.y, dz = v.z - P.z, back = -(dx * fw.x + dy * fw.y + dz * fw.z), hgt = dx * up.x + dy * up.y + dz * up.z, lat = dx * rt.x + dy * rt.y + dz * rt.z;
        if (back < 40 || back > CARRIER.AID.R || Math.abs(lat) > back * 0.6 || hgt < -5) continue;
        if (best && best.back < back) continue;
        relVel(v, C, _rv);
        best = { C, back, glide: (Math.atan2(hgt, back) * 180) / Math.PI, line: (Math.atan2(lat, back) * 180) / Math.PI, close: _rv.x * fw.x + _rv.y * fw.y + _rv.z * fw.z, hook: !!v.parts.find((p) => p.def.hook) };
      }
    }
    return best;
  }
  const AIDF = HUDC.font.mono(11); // (the Field HUD's Plex, at the old size)
  function drawAid(ctx, W, H, dpr, F) {
    const A = aidOf(F);
    if (!A) return false;
    const G = CARRIER.AID, err = A.glide - G.glide, on = Math.abs(err) <= 0.5, bw = 74, bh = 132, x0 = Math.round(W - bw - 18 - Math.min(80, W * 0.06)), y0 = Math.round(H * 0.5 - bh / 2);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = HUDC.a(HUDC.ink, 0.55); ctx.fillRect(x0, y0, bw, bh); // (the Field HUD's palette: lamp green on the slope, yellow high or off the line, hot lamp low)
    const cy = y0 + bh / 2 - 6, k = 22; // (px per degree off the slope: ±2° fills it)
    ctx.fillStyle = HUDC.lock; ctx.fillRect(x0 + 6, cy - 1.5, 18, 3); ctx.fillRect(x0 + bw - 24, cy - 1.5, 18, 3); // (the datum bars)
    const by = clamp(cy - err * k, y0 + 10, y0 + bh - 26);
    ctx.fillStyle = on ? HUDC.lock : err > 0 ? HUDC.warn : HUDC.foe;
    ctx.beginPath(); ctx.arc(x0 + bw / 2, by, 7, 0, TAU); ctx.fill(); // (the ball: high amber, low red)
    const lx = clamp(x0 + bw / 2 - A.line * 6, x0 + 8, x0 + bw - 8), ly = y0 + bh - 14; // (the lineup caret: on her lane's centre line)
    ctx.strokeStyle = Math.abs(A.line) < 1 ? HUDC.lock : HUDC.warn; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x0 + bw / 2, ly - 8); ctx.lineTo(x0 + bw / 2, ly + 4); ctx.moveTo(lx - 6, ly + 4); ctx.lineTo(lx, ly - 4); ctx.lineTo(lx + 6, ly + 4); ctx.stroke();
    ctx.font = AIDF; ctx.textAlign = 'center'; ctx.fillStyle = HUDC.text;
    HUDC.rim(ctx, `${A.glide.toFixed(1)}° ${Math.round(A.close)} m/s`, x0 + bw / 2, y0 - 5); // (outside its plate, over the view: on a dark rim)
    HUDC.rim(ctx, A.back >= 1000 ? `${(A.back / 1000).toFixed(1)} km` : `${Math.round(A.back)} m`, x0 + bw / 2, y0 + bh + 13);
    if (!A.hook) { ctx.fillStyle = HUDC.warn; HUDC.rim(ctx, 'NO HOOK: THR BACK', x0 + bw / 2, y0 + bh + 26); }
    return true;
  }
  // ==== ai ==== [C3]
  // Her computer-flown air wing (plan §1.1 7, §3.6), solo only (a room refuses the orders for now: C5). Orders, on her
  // (8, 9, 0; the AIR pad): CAP keeps AI.n fighters up over her, orbiting AI.R out at AI.cap m, engaging any hostile
  // aircraft within AI.engage m of her (Combat.isFighter and her foe: the bandits, the Naval Range's strike aircraft) with
  // guns and missiles, flares and chaff against a missile on its tail; bingo (fuel under AI.bingo, nothing left to shoot,
  // or under AI.hp of its strength) it comes home and the queue launches a relief. Strike launches a pair (once) at the
  // nearest hostile ship she or one of her aircraft can see within AI.strikeR m (her sea radars: Ship.surface; their eyes
  // AI.eyes m), its attack Ship.flyStriker's (bombs where they will fall on her, then strafing); none in sight, it holds
  // over her until one is. A second press recalls that group; Recall, everything. Kept per carrier (C.cvAI = { cap, strike,
  // left (strike launches still to come), wing: [her AI aircraft up], runs: [their catapult or ramp runs], said }), never
  // in a global: C5 runs the same code for each player's own carrier in a room.
  // An AI aircraft is a Vessel of its own in F.vessels (v.carrier: her, v.bay: its Hangar Deck, v.ai = { wing, ally,
  // role 'cap' | 'strike', op, ... }): the old aerodynamics (vessel.js: an AI's plane, as the bandits' airframe), flown by
  // flyFighter's stick law (bank the lift onto where it wants to go, then pull). The launch is her real catapult or ski
  // jump run (catStep on her deck, as yours: each catapult's 30 s reset applies, and one in use is busy for you too). The
  // recovery is kinematic (riskiest, so on rails): home to a point AI.pre m astern of her wires at AI.preAlt m, then to the
  // gate AI.final m astern on her angled lane's AI.glide° glide; there it is put on rails (v.kin: no physics; its pose
  // scripted in her frame, so a hit still kills it), flown down the glide at AI.v m/s over her deck onto her third wire,
  // stopped by the wire's law (within AI.run m, at most TRAP.amax g) and struck below (turned round in TURN s). One on
  // the glide at a time (the next 1 km behind); her deck fouled by your own plane on the wires, they hold. No working
  // wires: it ditches alongside, the pilot picked up, the airframe lost. Lost in the air: one fewer in her hangar ("lost").
  // She lost: they have nowhere to land and divert ashore after AI.divert s.
  const AIK = () => CARRIER.AI;
  const wingOf = (C) => C.cvAI || (C.cvAI = { cap: false, strike: false, left: 0, wing: [], runs: [], said: {}, roles: null });
  const wingUp = (W) => (W ? W.wing.filter((a) => !a.dead && a.ai && !a.ai.gone) : []);
  const hd3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  const roomOn = (F) => !!(F && F.mp);
  // [C5] her AI aircraft may fly here: alone, or in a room whose host has AI aircraft on (MP.aiAir: a sandbox's default,
  // a battle's lobby setting); in a room each player runs their own carriers' and sends them as their extra craft
  const aiOff = (F) => roomOn(F) && !(typeof MP !== 'undefined' && typeof MP.aiAir === 'function' && MP.aiAir());
  // [C4] the computer's carrier on the other side (an AI ship not ours); and what of hers the player is told: only the
  // player's own carrier's words (an ally's or the enemy's carrier's go unsaid; the enemy's strikes have their own warning)
  const foeCv = (C) => !!C && !!C.ai && !C.ai.ally;
  const mine = (C) => !!C && !C.ai;
  const sayC = (F, C, t, k) => { if (!C || mine(C)) say(F, t, k); };
  // a Hangar Deck's aircraft, once per flight: { kind, name, role, rows } (its pick can't change while she sails)
  function bayKinds(C) {
    const W = wingOf(C), cv = cvOf(C);
    if (W.roles && W.roles.n === cv.bays.length) return W.roles;
    const out = { n: cv.bays.length, by: new Map() };
    cv.bays.forEach((p, i) => { const r = rowsOf(C.airChoice && C.airChoice[i], p.def.airGroup); out.by.set(p, r ? { kind: r.kind, name: r.name, rows: r.rows, role: r.kind === 'plane' ? role(r.rows) : null } : null); });
    return (W.roles = out);
  }
  // the Hangar Deck to launch a role's aircraft from (one ready, a plane that can do it: CAP a fighter or multi-role jet;
  // a strike a strike or multi-role jet, else a fighter to strafe), or { why }
  function bayFor(C, want, t) {
    const B = bayKinds(C), cv = cvOf(C);
    clock(C, t);
    const ok = (k) => !!k && k.kind === 'plane' && (want === 'cap' ? k.role === 'fighter' || k.role === 'multi' : k.role === 'strike' || k.role === 'multi');
    const fall = (k) => want === 'strike' && !!k && k.kind === 'plane' && k.role === 'fighter';
    const bays = cv.bays.filter((p) => onDeck(C, p));
    const able = bays.filter((p) => ok(B.by.get(p))), alt = able.length ? able : bays.filter((p) => fall(B.by.get(p)));
    if (!alt.length) return { why: want === 'cap' ? 'no fighters aboard' : 'no aircraft aboard that can strike' };
    const bay = alt.find((p) => ready(p) > 0);
    if (bay) return { bay, k: B.by.get(bay) };
    const next = Math.min(...alt.flatMap((p) => p.acT || []));
    return { why: Number.isFinite(next) ? `next ready in ${Math.max(1, Math.ceil(next - t))} s` : 'none left aboard', wait: Number.isFinite(next) };
  }
  // An order from her bridge (the keys 8, 9, 0 and the AIR pad): 'cap', 'strike' or 'recall'. true: given (its toast says
  // what happens); a room, no Hangar Deck, her going down or nothing to send: refused with the reason.
  function order(F, C, what) {
    const no = (t) => { say(F, t, 'warn'); return false; };
    if (!F || !C || F.destroyed) return false;
    const cv = cvOf(C);
    if (!cv) return false;
    if (aiOff(F)) return no('AI aircraft are off in this room: fly hers yourself (U)'); // [C5] (the host's setting)
    if (!shipUp(C, F)) return no('She is going down: no flying');
    if (!cv.bays.length) return no('No Hangar Deck aboard: no air wing');
    const W = wingOf(C), t = F.time || 0, up = wingUp(W);
    const home = (r) => { let n = 0; for (const a of up) if ((!r || a.ai.role === r) && toHome(F, a)) n++; return n; };
    if (what === 'recall') {
      W.cap = W.strike = false; W.left = 0;
      const n = home(null);
      return n ? (say(F, `Recall: ${n} aircraft coming home to land on her`), true) : no('Nothing up to recall');
    }
    if (what === 'cap') {
      if (W.cap) { W.cap = false; const n = home('cap'); say(F, n ? `CAP recalled: ${n} coming home` : 'CAP stood down'); return true; }
      const b = bayFor(C, 'cap', t);
      if (!b.bay && !b.wait) return no(`No CAP: ${b.why}`);
      W.cap = true;
      say(F, b.bay ? `CAP: ${AIK().n} × ${b.k.name} up over her (${keyName('sCap')} again: recall them)` : `CAP ordered: ${b.why}`);
      return true;
    }
    if (what === 'strike') {
      if (W.strike || up.some((a) => a.ai.role === 'strike' && a.ai.op !== 'rtb')) { W.strike = false; W.left = 0; const n = home('strike'); say(F, n ? `Strike recalled: ${n} coming home` : 'Strike called off'); return true; }
      const b = bayFor(C, 'strike', t);
      if (!b.bay && !b.wait) return no(`No strike: ${b.why}`);
      W.strike = true; W.left = AIK().n;
      const T = strikeTarget(F, C), name = b.k ? b.k.name : 'aircraft';
      say(F, T ? `Strike: ${AIK().n} × ${name} for the ${T.name || 'enemy ship'}, ${fmt.dist(hd3(C, T))} off` : `Strike: ${AIK().n} × ${name} up · no target in sight: they hold over her`);
      return true;
    }
    return false;
  }
  // ---- [C4] the computer's carriers: her orders, from her own think (ship.js, four times a second, a computer's ship with
  // a flight deck): CAP up from her first look (while she has fighters aboard to send), a strike at the nearest enemy ship
  // she knows of (strikeTarget: her radars, her lookouts, her aircraft's eyes, the range controller's call) once none of
  // hers is out and CARRIER.FOE.again s have passed since the last. No orders in a room, going down, or adrift.
  function aiThink(F, C) {
    const cv = cvOf(C), a = C && C.ai;
    if (!cv || !cv.bays.length || !a || a.down || a.role !== 'fight' || roomOn(F) || !shipUp(C, F)) return;
    const W = wingOf(C), t = F.time || 0, K = CARRIER.FOE;
    if (!W.cap && !W.capNo) { const b = bayFor(C, 'cap', t); if (b.bay || b.wait) W.cap = true; else W.capNo = true; } // (no fighters aboard: never asked again)
    if (W.strike || wingUp(W).some((o) => o.ai.role === 'strike') || t - (W.strikeAt ?? -1e9) < K.again) return;
    const T = strikeTarget(F, C);
    if (!T) return;
    const b = bayFor(C, 'strike', t);
    if (!b.bay) return;
    W.strike = true; W.left = AIK().n; W.strikeAt = t;
    const me = F.active && (F.active.carrier || F.active);
    if (me && (T === me || Ship.foe(C, me))) say(F, `Enemy carrier ${C.name} launching a strike: ${AIK().n} × ${b.k.name}`, 'warn');
  }
  // [C4] her deck busy with flying (a run on her catapults or ski jump, or one of hers on the glide or lining up for it):
  // the computer's carrier steams into the wind for it (ship.js's helm)
  function flyOps(C) {
    const W = C && C.cvAI;
    if (!W) return false;
    if (W.runs.some((k) => k.state !== 'done')) return true;
    return wingUp(W).some((o) => o.ai.op === 'final' || o.ai.op === 'deck' || (o.ai.op === 'rtb' && (o.ai.leg === 'pre' || o.ai.leg === 'gate')));
  }
  // an aircraft of hers sent home (true: it was out; on the catapult still, struck below at once)
  function toHome(F, a) {
    const A = a.ai;
    if (A.op === 'rtb' || A.op === 'final' || A.op === 'deck' || A.op === 'orphan') return A.op === 'rtb';
    if (A.op === 'cat') { const W = wingOf(a.carrier), K = W.runs.find((k) => k.v === a); if (K && K.state === 'hold') { K.state = 'done'; land(F, a, false); return false; } }
    A.op = 'rtb'; A.leg = 'far'; A.tgt = null; a.aiFire = false;
    return true;
  }
  // the nearest hostile ship afloat she can see (her sea radars) or one of her aircraft can (within AI.eyes), within AI.strikeR
  function strikeTarget(F, C) {
    const W = C.cvAI, seen = typeof Ship.surface === 'function' ? Ship.surface(C, F) : [];
    let best = null, bd = AIK().strikeR;
    for (const o of F.vessels) {
      if (o === C || !o.sh || !o.afloat || o.dead || o.fate || (o.remote && !roomOn(F)) || o.wreck || !Ship.foe(C, o)) continue; // ([C5] in a room: an enemy player's ship too)
      const d = hd3(C, o);
      if (d >= bd) continue;
      if (seen.some((c) => c.ref === o) || (W && wingUp(W).some((a) => a.ai.op !== 'cat' && hd3(a, o) < AIK().eyes)) || (C.ai && ((C.ai.seen && C.ai.tgt === o) || (W && W.cue === o)))) { bd = d; best = o; } // ([C4] a computer's carrier: also what her lookouts see and the range controller's call)
    }
    return best;
  }
  // the nearest hostile aircraft within AI.engage of her (and in sight of a's radar or eyes: no magic radar)
  function airThreat(F, C, a) {
    let best = null, bd = Infinity;
    const H = foeCv(C); // ([C4] an enemy carrier's CAP: the player's own aircraft and ours (no bandits on our side), not only the AI's bandits)
    const flying = (o) => o.kind !== 'drone' && isAirKind(o.kind) && !o.isDebris && o.hulk == null && !o.afloat && !(o.sh && o.sh.cv) && o.altitude() > 20;
    for (const o of F.vessels) {
      if (o === a || o.dead || !o.control || o.landed || (o.remote && !roomOn(F)) || (o.ai && o.ai.down) || !Ship.foe(C, o)) continue;
      if (o.remote || H ? !flying(o) : !o.ai || !Combat.isFighter(o)) continue; // ([C5] in a room: an enemy player's aircraft, their own or their carrier's, as an enemy carrier's CAP sees ours)
      if (hd3(C, o) > AIK().engage) continue;
      const d = hd3(a, o);
      if (d < bd) { bd = d; best = o; }
    }
    return best;
  }
  // launch one of her aircraft for a role (the queue, each frame): built from its Hangar Deck's pick, on a free catapult
  // or the ski jump (launcher: busy for you too), its engines at full power, the shot after AI.spool s. true: launched
  function launchAI(F, C, want) {
    const t = F.time || 0, b = bayFor(C, want, t), W = wingOf(C);
    if (roomOn(F) && mpAIUp(F) >= CARRIER.MP_AI) { if (!W.said.cap4 || t - W.said.cap4 > 30) { W.said.cap4 = t; sayC(F, C, `${CARRIER.MP_AI} AI aircraft up: the most a player may have in a room`); } return false; } // [C5] (every carrier of ours together)
    if (!b.bay) { if (!W.said[want] || t - W.said[want] > 30) { W.said[want] = t; sayC(F, C, `${want === 'cap' ? 'CAP' : 'Strike'}: ${b.why}`); } return false; }
    const S = launchSite(F, C);
    if (S.why) return false; // (every catapult busy or resetting: the next frame, nothing built)
    const v = build(b.k.rows, b.k.name, 'plane');
    if (!v) return false;
    const K = arm(F, C, v, S.p, S.jump);
    K.ai = true;
    v.sas = 'off'; v.throttle = 1; v.ctl.v = v.ctl.h = v.ctl.r = 0;
    if (v.hasFlaps) v.flaps = 1;
    const sk = clamp(AIK().skill, 0, 1);
    v.ai = { wing: true, ally: !C.ai || !!C.ai.ally, team: C.ai ? C.ai.team : undefined, role: want, op: 'cat', t: 0, down: false, skill: sk, fuel0: v.totalFuel() || 0, mAt: -1e9, ph: 'in', relAt: -9, runs: 0, relErr: 0, slot: slotOf(W) }; // ([C4] her side's: ours (ally) for the player's carrier or an allied one, the enemy's for a hostile one's)
    v.carrier = C; v.bay = b.bay;
    b.bay.acN = ready(b.bay) - 1;
    catStep(runF(F, v), K, 0);
    F.vessels.push(v); W.wing.push(v); W.runs.push(K);
    if (roomOn(F) && typeof MP !== 'undefined' && typeof MP.sendAI === 'function') MP.sendAI(v); // [C5] (the room sees it on her catapult: our extra, c 4-11)
    return true;
  }
  // each up aircraft's own slot (0, 1, ...: the lowest free): its own height and circle on station and in the marshal's
  // stack, and its own way home, so a pair launched together never flies as one
  function slotOf(W) { const used = new Set(wingUp(W).map((a) => a.ai.slot)); let i = 0; while (used.has(i)) i++; return i; }
  const _rf = { active: null, time: 0, vessels: null, destroyed: false };
  function runF(F, v) { _rf.active = v; _rf.time = F.time || 0; _rf.vessels = F.vessels; return _rf; }
  // each physics substep (Carrier.step): her AI catapult and ramp runs (held AI.spool s at full power, then the shot), and
  // her aircraft on rails
  function aiStep(h, F) {
    for (const C of F.vessels) {
      const W = C.cvAI;
      if (!W || C.remote) continue;
      for (let i = W.runs.length; i--;) {
        const K = W.runs[i], v = K.v;
        if (K.state === 'hold' && !v.dead) { v.throttle = 1; if ((F.time || 0) - K.t0 >= AIK().spool) { K.state = 'shot'; K.p.catAt = K.t1 = F.time || 0; hear(F, v, (d) => Sound.cat(d, K.jump)); } } // ([C5] heard within 1.5 km)
        if (K.state !== 'done') catStep(runF(F, v), K, h);
        if (K.state === 'done') { W.runs.splice(i, 1); if (v.ai && v.ai.op === 'cat' && !v.dead) { v.ai.op = 'climb'; v.ai.t = 0; } }
      }
    }
    for (const v of F.vessels) if (v.ai && v.ai.wing && v.ai.rail && v.kin && !v.dead) railStep(v, h, F);
  }
  // ---- the stick (flyFighter's law, as Ship.flyStriker's): roll the lift onto want (sim, unit), then pull
  const _wf = v3(), _wb = v3(), _wr = v3(), _wu = v3(), _ww = v3(), _wt = v3();
  function upOf(v, o) { const r = Math.hypot(v.x, v.y, v.z) || 1; o.x = v.x / r; o.y = v.y / r; o.z = v.z / r; return o; }
  function law(v, want, dt, fine, hard) {
    const fwd = v.axis(0, 1, 0, _wf), bodyUp = v.axis(-1, 0, 0, _wb), right = v.axis(0, 0, 1, _wr), U = upOf(v, _wu), ai = v.ai;
    const wu = dot3(want, bodyUp), wr = dot3(want, right), wf = dot3(want, fwd), off = Math.acos(clamp(wf, -1, 1));
    const bankErr = off > (fine ? 0.018 : 0.08) ? Math.atan2(wr, Math.max(wu, -0.3)) : Math.asin(clamp(dot3(right, U), -1, 1)) * 0.5;
    v.ctl.h = clamp(bankErr * 2.2 - dot3(v.av, fwd) * 0.6, -1, 1);
    const pullK = Math.abs(bankErr) < 0.9 ? 1 : 0.3, strainEase = v.strain > 0.75 ? 0.4 : 1;
    v.ctl.v = clamp(-Math.atan2(wu, Math.max(wf, 0.05)) * 3 * pullK * strainEase, -1, 0.35);
    const gMax = 0.8 * (v.gRating() || 8), nz = v.nz || 0;
    ai.pullMax = clamp((ai.pullMax ?? 1) + (nz > gMax ? -1.5 : 0.3) * Math.abs(gMax - nz) * dt, 0.1, 1);
    v.ctl.v = Math.max(v.ctl.v, -ai.pullMax);
    v.ctl.r = clamp(-wr * (fine ? 3 : 0.8), -0.5, 0.5);
    if (!hard) { // (a chase banks and pulls as hard as the bandits'; getting about, at most AI.bank of bank: a turn it can hold its height in)
      const bk = Math.asin(clamp(dot3(right, U), -1, 1)), lim = AIK().bank;
      if (Math.abs(bk) > lim && Math.sign(v.ctl.h) === -Math.sign(bk)) v.ctl.h = clamp((bk - Math.sign(bk) * lim) * 2.2 - dot3(v.av, fwd) * 0.6, -1, 1);
      guard(v);
    }
    return off;
  }
  // the stall guard (flyFighter's airframe, the bandits', never pulled past its wing; a jet with canards on it would pull
  // itself into a deep stall): past AI.aoa2 rad of angle of attack no pull, further on a push; slow, no more than a light pull
  function guard(v) {
    const bu = v.axis(-1, 0, 0, _wb), V = Math.hypot(v.vx, v.vy, v.vz) || 1;
    const aoa = -(v.vx * bu.x + v.vy * bu.y + v.vz * bu.z) / V, K = AIK();
    if (aoa > K.aoa2) v.ctl.v = Math.max(v.ctl.v, v.altitude() < 250 ? -0.15 : Math.min(0.35, (aoa - K.aoa2) * 4)); // (low down: only a lighter pull, never a push into the sea)
    if (V < K.slow) { v.ctl.v = Math.max(v.ctl.v, -0.3); v.throttle = 1; }
  }
  // fly toward P (sim) level, climbing or diving for alt (m over the sea; at most 12°), at spd m/s; a way more than 70°
  // off its own: a level turn toward it (flyStriker's). Never under 120 m (a launch's climb-out: 40).
  function steer(v, F, dt, P, alt, spd) {
    const U = upOf(v, _wu), w = _ww;
    w.x = P.x - v.x; w.y = P.y - v.y; w.z = P.z - v.z;
    flyDir(v, dt, w, alt, spd, U);
  }
  function flyDir(v, dt, w, alt, spd, U) {
    const a = v.altitude(), vs = v.vSpeed(), hx = v.vx - U.x * vs, hy = v.vy - U.y * vs, hz = v.vz - U.z * vs, Vh = Math.hypot(hx, hy, hz) || 1;
    const k0 = w.x * U.x + w.y * U.y + w.z * U.z;
    w.x -= U.x * k0; w.y -= U.y * k0; w.z -= U.z * k0; norm3(w);
    const ux = hx / Vh, uy = hy / Vh, uz = hz / Vh, c0 = w.x * ux + w.y * uy + w.z * uz;
    if (c0 < 0.34) {
      const sd = (uy * w.z - uz * w.y) * U.x + (uz * w.x - ux * w.z) * U.y + (ux * w.y - uy * w.x) * U.z >= 0 ? 1 : -1, ca = Math.cos(80 * Math.PI / 180), sa = Math.sin(80 * Math.PI / 180) * sd;
      const px = U.y * uz - U.z * uy, py = U.z * ux - U.x * uz, pz = U.x * uy - U.y * ux;
      w.x = ux * ca + px * sa; w.y = uy * ca + py * sa; w.z = uz * ca + pz * sa;
    }
    const floor = v.ai.op === 'climb' ? 40 : 120, want = Math.max(alt, floor);
    const gam = clamp((want - a) * 0.006 - vs * 0.02, -0.21, 0.21), c = Math.cos(gam), s = Math.sin(gam);
    w.x = w.x * c + U.x * s; w.y = w.y * c + U.y * s; w.z = w.z * c + U.z * s;
    if (a < floor * 0.6 || (a < floor * 2 && vs < -a / 3)) { const f = v.axis(0, 1, 0, _wt), k = 1.5; w.x = f.x + U.x * k; w.y = f.y + U.y * k; w.z = f.z + U.z * k; norm3(w); }
    law(v, w, dt, false);
    speed(v, spd);
  }
  function speed(v, spd) {
    const V = v.airspeed || v.speed();
    v.throttle = v.overspeed > 0.85 ? (v.overspeed > 0.95 ? 0 : 0.5) : clamp(0.6 + (spd - V) * 0.02, 0.15, 1);
  }
  // a circle of R m round her (left-handed, as the marshal's), alt m up, at spd
  function orbit(v, F, dt, C, R, alt, spd) {
    const U = upOf(v, _wu), w = _ww;
    let rx = C.x - v.x, ry = C.y - v.y, rz = C.z - v.z;
    const k = rx * U.x + ry * U.y + rz * U.z; rx -= U.x * k; ry -= U.y * k; rz -= U.z * k;
    const d = Math.hypot(rx, ry, rz) || 1; rx /= d; ry /= d; rz /= d;
    const tx = U.y * rz - U.z * ry, ty = U.z * rx - U.x * rz, tz = U.x * ry - U.y * rx, b = Math.atan((d - R) / (0.3 * R));
    w.x = tx * Math.cos(b) + rx * Math.sin(b); w.y = ty * Math.cos(b) + ry * Math.sin(b); w.z = tz * Math.cos(b) + rz * Math.sin(b);
    flyDir(v, dt, w, alt, spd, U);
  }
  // after an aircraft T (flyFighter's chase: aim ahead of it, roll the lift on and pull): guns within 1.1 km and 0.05 rad,
  // a missile every AI.gap s within 0.7 of its reach and its seeker's cone, never closer than 900 m
  function pursue(v, F, dt, T) {
    const U = upOf(v, _wu), dx = T.x - v.x, dy = T.y - v.y, dz = T.z - v.z, d = Math.hypot(dx, dy, dz), tof = Math.min(d / 1000, 3), w = _ww;
    w.x = dx + (T.vx - v.vx) * tof; w.y = dy + (T.vy - v.vy) * tof; w.z = dz + (T.vz - v.vz) * tof; norm3(w);
    const ga = v.groundAltitude(), vs = v.vSpeed();
    let low = false;
    if (ga < 300 || (ga < 1000 && vs < -ga / 8)) { const f = v.axis(0, 1, 0, _wt), k = clamp((700 - ga) / 500, 0.3, 1); w.x = f.x + U.x * k * 2; w.y = f.y + U.y * k * 2; w.z = f.z + U.z * k * 2; norm3(w); low = true; }
    const off = law(v, w, dt, false, !low);
    v.throttle = d > 6000 ? 1 : 0.86;
    if (v.overspeed > 0.85) v.throttle = v.overspeed > 0.95 ? 0 : 0.5;
    v.aiFire = !low && d < 1100 && off < 0.05;
    const t = F.time || 0;
    if (!low && t - v.ai.mAt >= AIK().gap && d > 900) {
      for (const sys of Combat.systems(v)) {
        const W = sys.w;
        if (W.kind !== 'missile' || W.seek !== 'air' || sys.def.aim || W.asm || W.vls || d > (W.range || 5000) * 0.7 || off > (W.cone || 0.5) * 0.7) continue;
        const p = Combat.nextStore(sys);
        if (p) { Combat.launchMissile(v, p, T, F); v.ai.mAt = t; break; }
      }
    }
  }
  // a strafing run at T (guns and rockets: a strike group with no bombs): out to AI.out m, round and in at AI.strafeAlt m,
  // then from AI.dive m a shallow dive at where she will be, nose on (the fine law); the guns within 1.2 km and 0.04 rad,
  // the rockets within 1.8 km; off at AI.pull m, climbing away. Each run in counts against AI.runs
  function strafe(a, F, dt, T) {
    const A = a.ai, K = AIK(), t = F.time || 0, U = upOf(a, _wu), w = _ww;
    const dx = T.x - a.x, dy = T.y - a.y, dz = T.z - a.z, k = dx * U.x + dy * U.y + dz * U.z, gd = Math.hypot(dx - U.x * k, dy - U.y * k, dz - U.z * k), d = Math.hypot(dx, dy, dz);
    if (A.ph === 'out') {
      a.aiFire = false;
      if (gd > K.out && t - A.relAt > 6) { A.ph = 'in'; A.runs++; }
      else { w.x = -dx; w.y = -dy; w.z = -dz; flyDir(a, dt, w, K.strafeAlt + 100, 210, U); return; }
    }
    if (gd > K.dive) { a.aiFire = false; steer(a, F, dt, T, K.strafeAlt, 200); return; }
    const tof = d / 1000;
    w.x = dx + T.vx * tof; w.y = dy + T.vy * tof; w.z = dz + T.vz * tof;
    const alt = a.altitude(), vs = a.vSpeed();
    let low = false;
    if (alt < 30 || (alt < 80 && vs < -alt / 2)) { const f = a.axis(0, 1, 0, _wt); w.x = f.x + U.x * 1.5; w.y = f.y + U.y * 1.5; w.z = f.z + U.z * 1.5; low = true; }
    norm3(w);
    const fwd = a.axis(0, 1, 0, _wf), near = !low && dot3(w, fwd) > Math.cos(0.12);
    let off;
    if (near) { // (nose within 7° of her: wings level, the pitch and the rudder walk the nose on, each with its steady error trimmed out; banking now would only roll it round its flight path)
      const bu = a.axis(-1, 0, 0, _wb), rt = a.axis(0, 0, 1, _wr), wu = dot3(w, bu), wr = dot3(w, rt), wf = dot3(w, fwd);
      off = Math.acos(clamp(wf, -1, 1));
      a.ctl.h = clamp(Math.asin(clamp(dot3(rt, U), -1, 1)) * 1.1 - dot3(a.av, fwd) * 0.6, -1, 1);
      A.iv = clamp((A.iv || 0) - wu * dt * 4, -0.3, 0.3); A.ir = clamp((A.ir || 0) - wr * dt * 4, -0.3, 0.3);
      a.ctl.v = clamp(-Math.atan2(wu, Math.max(wf, 0.05)) * 4 + A.iv, -1, 0.5);
      a.ctl.r = clamp(-wr * 6 + A.ir, -0.6, 0.6);
    } else off = law(a, w, dt, false);
    speed(a, 200);
    a.aiFire = !low && d < 1200 && off < 0.04;
    if (!low && d < 1800 && off < 0.05 && t - (A.rkAt ?? -9) > 0.2) { const sys = Combat.systems(a).find((s) => s.w.kind === 'rocket'); const p = sys && Combat.nextStore(sys); if (p) { Combat.fireRocket(a, p, true, F); A.rkAt = t; } }
    if (d < K.pull || (low && gd < K.dive * 0.5)) { A.ph = 'out'; A.relAt = t; A.iv = A.ir = 0; a.aiFire = false; }
  }
  // flares or chaff against a missile homing on it within 1.8 km (each 0.7 s at most; never the player's own counter)
  function evade(v, F, dt) {
    const ai = v.ai;
    if ((ai.flareT = (ai.flareT || 0) - dt) > 0) return;
    for (const m of Combat.S.shots) {
      if (m.k !== 'missile' || m.target !== v || hd3(m, v) > 1800) continue;
      const radar = m.sarh || m.radar, ch = radar && v.parts.some((q) => q.def.weapon && q.def.weapon.kind === 'chaff' && q.ammo > 0 && !q.def.weapon.side);
      if (ch ? Combat.chaff(v, F) : Combat.flares(v, F, !!radar)) ai.flareT = 0.7;
      break;
    }
  }
  // what is left to shoot: guns, missiles at aircraft (CAP), bombs and rockets (a strike)
  function armed(v, what) {
    for (const p of v.parts) {
      const w = p.def.weapon;
      if (!w || p.broken || !(p.ammo > 0)) continue;
      if (what === 'cap' ? w.kind === 'gun' || (w.kind === 'missile' && w.seek === 'air') : w.kind === 'bomb' || w.kind === 'rocket') return true;
    }
    return false;
  }
  function strength(v) { let a = 0, b = 0; for (const p of v.parts) { const m = Combat.maxHp(p.def); a += m * Combat.hpFrac(p); b += m; } return b ? a / b : 1; }
  // gear up and flaps in once climbing away (as the marshal's), down for the glide
  function gear(v, down) {
    if (!v.hasRetract) return;
    if (down && v.gearUp) { v.gearUp = false; for (const p of v.wheels) if (p.def.wheel.retract) p.retracted = false; }
    else if (!down && !v.gearUp) { v.gearUp = true; for (const p of v.wheels) if (p.def.wheel.retract) p.retracted = true; }
  }

  // ---- each frame (Carrier.frame): her orders' queue, then each of her aircraft flown
  function aiFrame(F, dt) {
    const t = F.time || 0;
    for (const C of F.vessels) {
      const W = C.cvAI;
      if (!W || C.remote) continue;
      W.wing = W.wing.filter((a) => !a.dead || (a.ai && !a.ai.gone && !a.ai.landed && lostOne(F, a)));
      if (!shipUp(C, F)) { if (W.cap || W.strike || W.wing.length) { W.cap = W.strike = false; W.left = 0; orphan(F, C); } continue; }
      if (aiOff(F)) { if (W.cap || W.strike || W.left || wingUp(W).length) standDown(F, C, W); continue; } // [C5] (a room's AI aircraft turned off: all home, those far off gone)
      if (roomOn(F) && C.ai) continue; // (a computer's carrier: none in a room)
      const up = wingUp(W), on = (r) => up.filter((a) => a.ai.role === r && a.ai.op !== 'rtb' && a.ai.op !== 'final' && a.ai.op !== 'deck').length;
      const capUp = W.cap && on('cap') < AIK().n && launchAI(F, C, 'cap'); // (CAP first; one that can't launch never holds up a strike)
      if (!capUp && W.strike && W.left > 0 && launchAI(F, C, 'strike')) W.left--;
      if (W.strike && W.left <= 0 && !up.some((a) => a.ai.role === 'strike')) W.strike = false;
    }
    let any = false;
    const me = F.active;
    for (const a of F.vessels) if (a.ai && a.ai.wing && !a.dead && !a.remote) { if (!foeCv(a.carrier) || (me && hd3(a, me) < CARRIER.FOE.far)) any = true; fly(F, a, dt); } // ([C4] an enemy carrier's only within FOE.far of you)
    // (the time warp held at 1× while her aircraft fly: their stick is a frame's, and the launches and the glide are hers)
    if (any && F.warpIdx > 0 && typeof F.setWarp === 'function') { F.setWarp(0); if (t - cvHud.warpAt > 10) { cvHud.warpAt = t; say(F, 'Time warp held at 1× while her aircraft are up'); } }
  }
  // [C5] the room's AI aircraft turned off (the host's setting, mid-sandbox): her orders stood down, everything of hers up
  // called home (struck below on the catapult; within AI.engage of her it lands on as ever, further off it is struck
  // below at once: gone from the room), told once
  function standDown(F, C, W) {
    const had = W.cap || W.strike || wingUp(W).length > 0;
    W.cap = W.strike = false; W.left = 0;
    let n = 0;
    for (const a of wingUp(W)) {
      if (a.ai.op === 'orphan' || a.ai.landed) continue;
      if (a.ai.op === 'final' || a.ai.op === 'deck') continue; // (on her glide or her wires already: it lands)
      if (hd3(a, C) > AIK().engage) { a.kin = false; a.ai.rail = null; land(F, a, true); n++; continue; }
      if (toHome(F, a)) n++;
    }
    if (had && (!W.offSaid || (F.time || 0) - W.offSaid > 10)) { W.offSaid = F.time || 0; sayC(F, C, `AI aircraft are off in this room${n ? `: ${n} of hers coming home` : ''}`, 'warn'); }
  }
  // her aircraft lost (shot down, crashed, its pilot out): a hulk that falls (death.js), one fewer in her hangar; told
  // once. false: gone from her wing
  function lostOne(F, a) {
    const A = a.ai;
    if (A.gone) return false;
    A.gone = true; a.kin = false; A.rail = null; a.aiFire = false;
    if (!A.down && !a.dead && typeof Combat !== 'undefined') Combat.aiDown(a, F);
    mpDrop(F, a, 'down', whoDid(a, F)); // [C5] (the room sees it go down: no death, kill or ticket)
    const C = a.carrier;
    sayC(F, C, `${C ? `${C.name}'s ` : ''}${a.name} lost`, 'warn'); // ([C4] an enemy's: "Bandit shot down!" is Combat.aiDown's)
    return false;
  }
  function fly(F, a, dt) {
    const A = a.ai, C = a.carrier, t = F.time || 0;
    A.t += dt;
    if (A.gone || A.landed) return;
    if (!a.control || A.down || !a.parts.length || a.hulk != null) { lostOne(F, a); return; }
    if (A.op === 'cat') { a.ctl.v = a.ctl.h = a.ctl.r = 0; a.aiFire = false; return; }
    if (A.op === 'final' || A.op === 'deck') { a.ctl.v = a.ctl.h = a.ctl.r = 0; a.aiFire = false; return; }
    if (A.op === 'orphan') { if (t - A.orphAt > AIK().divert) { A.landed = true; a.dead = true; mpDrop(F, a, 'despawn'); } else { orbit(a, F, dt, A.at, 4000, 1500, 170); } return; }
    if (!C || !shipUp(C, F)) { orphan(F, C); return; }
    const alt = a.altitude();
    if (alt > 120) { gear(a, false); if (a.hasFlaps && alt > 250) a.flaps = 0; }
    evade(a, F, dt);
    // bingo: fuel, its weapons spent, or shot about
    if (A.op !== 'rtb' && A.op !== 'climb') {
      const fuel = A.fuel0 > 0 ? a.totalFuel() / A.fuel0 : 1, hurt = strength(a) < AIK().hp, out = !armed(a, A.role);
      if ((fuel < AIK().bingo || hurt || (out && A.role === 'cap')) && toHome(F, a)) sayC(F, C, `${a.name}: ${hurt ? 'hit' : fuel < AIK().bingo ? 'bingo fuel' : 'out of ammunition'}, coming home`);
    }
    if (A.op === 'climb') { // (off the deck: straight ahead and up, gear and flaps in, then to its station)
      a.aiFire = false;
      const f = a.axis(0, 1, 0, _wt), P = v3(a.x + f.x * 3000, a.y + f.y * 3000, a.z + f.z * 3000);
      steer(a, F, dt, P, 600, 200);
      if (alt > 300 || A.t > 25) A.op = A.role === 'cap' ? 'cap' : 'strike';
      return;
    }
    if (A.op === 'cap' || A.op === 'engage') {
      if ((A.lookT = (A.lookT || 0) - dt) <= 0) { A.lookT = 0.5; A.tgt = airThreat(F, C, a); A.op = A.tgt ? 'engage' : 'cap'; }
      const T = A.tgt;
      if (T && !T.dead && T.control && !(T.ai && T.ai.down)) { pursue(a, F, dt, T); return; }
      A.tgt = null; A.op = 'cap'; a.aiFire = false;
      orbit(a, F, dt, C, AIK().R + 1500 * A.slot, AIK().cap + 400 * A.slot, AIK().capV);
      return;
    }
    if (A.op === 'strike') {
      if ((A.lookT = (A.lookT || 0) - dt) <= 0) { A.lookT = 2; A.tgt = strikeTarget(F, C); }
      const T = A.tgt;
      if (!T || T.dead || T.fate) { a.aiFire = false; if (A.runs > 0 || A.relAt > 0) { if (toHome(F, a)) sayC(F, C, `${a.name}: target gone, coming home`); return; } orbit(a, F, dt, C, AIK().holdR + 1500 * A.slot, AIK().hold + 400 * A.slot, 190); return; }
      if (!armed(a, 'strike') && !(a.parts.some((p) => p.def.weapon && p.def.weapon.kind === 'gun' && p.ammo > 0) && A.runs < AIK().runs)) { if (toHome(F, a)) sayC(F, C, `${a.name}: strike done, coming home`); return; }
      if (A.runs >= AIK().runs) { if (toHome(F, a)) sayC(F, C, `${a.name}: strike done, coming home`); return; }
      if (hd3(a, T) > 16000) { a.aiFire = false; steer(a, F, dt, T, 1500, 220); return; }
      if (a.parts.some((p) => p.def.weapon && p.def.weapon.kind === 'bomb' && p.ammo > 0 && !p.broken)) { Ship.flyStriker(a, F, dt); guard(a); } // (bombs: the Naval Range's strikers' attack)
      else strafe(a, F, dt, T);
      return;
    }
    if (A.op === 'rtb') rtb(F, a, C, dt);
  }
  // her lost: each of her aircraft circles where she was and diverts ashore after AI.divert s (gone from the sea)
  function orphan(F, C) {
    const W = C && C.cvAI, t = F.time || 0;
    const list = W ? W.wing : F.vessels.filter((a) => a.ai && a.ai.wing && a.carrier === C);
    let n = 0;
    for (const a of list) {
      if (a.dead || !a.ai || a.ai.gone || a.ai.op === 'orphan') continue;
      if (a.ai.op === 'cat' || a.ai.op === 'deck' || a.ai.op === 'final') { a.kin = false; a.ai.rail = null; }
      a.ai.op = 'orphan'; a.ai.orphAt = t; a.ai.at = { x: a.x, y: a.y, z: a.z }; a.aiFire = false; n++;
    }
    if (W) W.runs.length = 0;
    if (n) { if (foeCv(C)) say(F, `The enemy ${C.name}'s ${n} aircraft have nowhere to land: they turn for home`); else sayC(F, C, `${n} of ${C ? `the ${C.name}'s` : 'her'} aircraft have nowhere to land: diverting ashore`, 'warn'); }
  }
  // ---- home (plan §3.6 recovery): to the point AI.pre m astern of her third wire at AI.preAlt, then the gate AI.final m
  // astern on the glide; there, with the glide clear, on rails. Her lane's frame (part space): T (the third wire's spot
  // on her deck), ln (the lane forward), Y (her deck up)
  function laneFrame(C) {
    const w = cvOf(C).wires.find((p) => onDeck(C, p));
    if (!w) return null;
    const xs = cvWires(w.def), o = partPt(w, xs[Math.min(2, xs.length - 1)], w.def.h / 2), ln = laneOf(w);
    return { w, T: v3(o.x, o.y, partZ(w)), ln: norm3(v3(ln.x, ln.y, ln.z)) };
  }
  const _lw = v3();
  function lanePt(C, Lf, back, up, o) { return W3(C, Lf.T.x - Lf.ln.x * back, Lf.T.y - Lf.ln.y * back + up, Lf.T.z - Lf.ln.z * back, o || _lw); }
  function rtb(F, a, C, dt) {
    const A = a.ai, K = AIK(), Lf = laneFrame(C), tg = Math.tan((K.glide * Math.PI) / 180);
    a.aiFire = false;
    if (!Lf) { // (no wires left to take it: it ditches alongside her, the pilot picked up)
      if (hd3(a, C) < 1500) { A.landed = true; a.kin = false; a.dead = true; mpDrop(F, a, 'despawn'); if (typeof FX !== 'undefined' && FX.splash) FX.splash(a.body, { x: a.x, y: a.y, z: a.z }, upOf(a, v3()), 8); sayC(F, C, `${a.name}: no wires working on the ${C.name}: ditched alongside her, the pilot picked up`, 'warn'); return; }
      steer(a, F, dt, C, 400, 180); return;
    }
    const D = W3(C, Lf.T.x, Lf.T.y, Lf.T.z, v3()), deck = Math.hypot(D.x, D.y, D.z) - a.body.radius; // (her deck's height over the sea at her wires)
    if (A.leg !== 'gate') { // ('far': a point AI.far m further astern, so it comes to 'pre' lined up with her lane; then 'pre')
      gear(a, false); if (a.hasFlaps) a.flaps = 0;
      if (!glideClear(F, C, a)) { A.leg = 'far'; orbit(a, F, dt, C, K.holdR + 1000 * A.slot, K.preAlt + 200 * A.slot, 170); return; } // (the glide busy: the marshal's circle round her, each its own height, until it is clear)
      if (A.leg !== 'pre') A.leg = 'far';
      const P = lanePt(C, Lf, A.leg === 'far' ? K.pre + K.far + 2500 * A.slot : K.pre, 0, v3());
      steer(a, F, dt, P, K.preAlt + (A.leg === 'far' ? 200 * A.slot : 0), 170);
      if (hdist2(a, P) < 1500) A.leg = A.leg === 'far' ? 'pre' : 'gate';
      return;
    }
    const G = lanePt(C, Lf, K.final, K.final * tg, v3()), dG = hdist2(a, G);
    steer(a, F, dt, G, deck + K.final * tg, dG < 1500 ? 140 : 160);
    if (dG < 2000) { gear(a, true); if (a.hasFlaps) a.flaps = 1; }
    if (dG < 900) {
      const fw = qrot(C.q, Lf.ln.x, Lf.ln.y, Lf.ln.z), sp = a.speed() || 1, al = (a.vx * fw.x + a.vy * fw.y + a.vz * fw.z) / sp;
      if (al > 0.34 && glideClear(F, C, a)) startFinal(F, a, C, Lf);
      else if (dG < 300 || al <= 0.34) A.leg = 'far'; // (round again: the glide busy, or not lined up)
    }
  }
  function hdist2(a, P) { const U = upOf(a, _wu), dx = P.x - a.x, dy = P.y - a.y, dz = P.z - a.z, k = dx * U.x + dy * U.y + dz * U.z; return Math.hypot(dx - U.x * k, dy - U.y * k, dz - U.z * k); }
  // the glide clear for a: none of hers on it further out than 1 km to go, none stopped on her wires, your plane not on
  // them (trapped or lashed)
  function glideClear(F, C, a) {
    const W = wingOf(C);
    for (const o of W.wing) if (o !== a && o.ai && !o.ai.gone && (o.ai.op === 'deck' || (o.ai.op === 'final' && o.ai.rail && o.ai.rail.s > 1000))) return false;
    const p = C.air;
    if (p && !p.dead && ((p.lash && p.lash.s === C) || (p.trap && p.trap.S === C))) return false;
    return true;
  }
  // on rails: its pose in her frame (v.kin, no physics), along the glide from where it is (its offset from the glide line
  // fading out over the run in), its attitude turned onto the glide's (nose AI.aoa° up) over its first 4 s
  function startFinal(F, a, C, Lf) {
    const L = L3(C, a, v3()), T = Lf.T, ln = Lf.ln, tg = Math.tan((AIK().glide * Math.PI) / 180);
    const s0 = Math.max(50, (T.x - L.x) * ln.x + (T.y - L.y) * ln.y + (T.z - L.z) * ln.z), hS = standH(a);
    const P0 = v3(T.x - ln.x * s0, T.y - ln.y * s0 + s0 * tg + hS, T.z - ln.z * s0);
    const fw = qrot(C.q, ln.x, ln.y, ln.z);
    relVel(a, C, _rv);
    const u = clamp(_rv.x * fw.x + _rv.y * fw.y + _rv.z * fw.z, AIK().v, 160);
    a.ai.rail = { Lf, s: s0, s0, hS, u, off: v3(L.x - P0.x, L.y - P0.y, L.z - P0.z), q0: qnorm(qmul(qconj(C.q), a.q)), t: 0, run: 0, stopT: 0 };
    a.ai.op = 'final'; a.kin = true; a.aiFire = false; a.throttle = 0.4;
    gear(a, true); if (a.hasFlaps) a.flaps = 1;
  }
  const _rp = v3(), _rd = v3();
  function railStep(a, h, F) {
    const A = a.ai, R = A.rail, C = a.carrier, K = AIK();
    if (!C || !shipUp(C, F)) { a.kin = false; A.rail = null; if (A.op === 'final') { A.op = 'rtb'; A.leg = 'far'; } else orphan(F, C); return; }
    if (!onDeck(C, R.Lf.w)) { a.kin = false; A.rail = null; if (A.op === 'final') { A.op = 'rtb'; A.leg = 'far'; } else land(F, a, true); return; } // (her wire gone under it, she afloat: this one alone; on the glide it goes round, on her deck it is struck below)
    const T = R.Lf.T, ln = R.Lf.ln, tg = Math.tan((K.glide * Math.PI) / 180);
    R.t += h;
    let vz = 0; // (its sink along her up, m/s)
    if (A.op === 'final') {
      R.u += (K.v - R.u) * Math.min(1, h / 3);
      R.s -= R.u * h;
      if (R.s <= 0) { R.s = 0; A.op = 'deck'; R.wireN = 3; R.u0 = R.u; hear(F, a, (d) => Sound.trap(d)); /* ([C5] heard within 1.5 km) */ if (mine(C) && (a === F.active || hd3(a, F.active || a) < 3000)) { cvHud.msg = `${a.name}: WIRE 3`; cvHud.msgAt = F.time || 0; cvHud.v = F.active; } }
      const k = R.s / R.s0;
      _rp.x = T.x - ln.x * R.s + R.off.x * k; _rp.y = T.y - ln.y * R.s + R.s * tg + R.hS + R.off.y * k; _rp.z = T.z - ln.z * R.s + R.off.z * k;
      vz = -R.u * tg;
    } else { // (on her deck, the wire's law: stopped within AI.run m at most TRAP.amax g, then struck below)
      if (R.u > 0) { const rem = Math.max(0.5, K.run - R.run), ac = Math.min(CARRIER.TRAP.amax * G0C, (R.u * R.u) / (2 * rem)); R.u = Math.max(0, R.u - Math.max(ac, 2) * h); R.run += R.u * h; }
      else if ((R.stopT += h) > 1.5) { a.kin = false; A.rail = null; land(F, a, true); return; }
      _rp.x = T.x + ln.x * R.run; _rp.y = T.y + ln.y * R.run + R.hS; _rp.z = T.z + ln.z * R.run;
    }
    // its attitude: along the lane, the glide's angle down on the final, nose AI.aoa° up; from where it was over 4 s
    const g = A.op === 'final' ? Math.atan(tg) : 0, p = g - (K.aoa * Math.PI) / 180, c = Math.cos(p), s = Math.sin(p), hl = Math.hypot(ln.x, ln.z) || 1;
    const f = v3(ln.x * c, ln.y * c - s * hl, ln.z * c);
    const r = norm3(v3(-ln.z, 0, ln.x)), u = norm3(cross3(r, f));
    const qT = relQ2(a, norm3(f), u);
    const qR = qslerp(R.q0, qT, Math.min(1, R.t / 4));
    a.q = qnorm(qmul(C.q, qR));
    W3(C, _rp.x, _rp.y, _rp.z, _rd);
    a.x = _rd.x; a.y = _rd.y; a.z = _rd.z;
    const pv = C.pointVel(v3(a.x - C.x, a.y - C.y, a.z - C.z)), fw = qrot(C.q, ln.x, ln.y, ln.z), Y = qrot(C.q, 0, 1, 0);
    a.vx = pv.x + fw.x * R.u + Y.x * vz; a.vy = pv.y + fw.y * R.u + Y.y * vz; a.vz = pv.z + fw.z * R.u + Y.z * vz;
    a.av = v3(C.av.x, C.av.y, C.av.z); a.landed = false; a.restTime = 0;
    a.throttle = A.op === 'deck' ? 0 : 0.4;
  }
  // a craft's attitude in her part axes with its forward along f and up along u (her part space, unit; any direction)
  function relQ2(v, f, u) {
    const P = v.pilot, r = cross3(f, u);
    const img = (i) => v3(P.F[i] * f.x + P.U[i] * u.x + P.R[i] * r.x, P.F[i] * f.y + P.U[i] * u.y + P.R[i] * r.y, P.F[i] * f.z + P.U[i] * u.z + P.R[i] * r.z);
    return qbasis(img('x'), img('y'), img('z'));
  }
  // struck below (recovered: turned round; or off the catapult before its shot: ready at once), quietly or told
  function land(F, a, turn) {
    const C = a.carrier, A = a.ai;
    A.landed = true; a.kin = false;
    const W = C && C.cvAI;
    if (W) { W.wing = W.wing.filter((o) => o !== a); W.runs = W.runs.filter((k) => k.v !== a); }
    if (C) stow(F, a, turn, true);
    else a.dead = true;
    if (turn && C) sayC(F, C, `${a.name} recovered aboard the ${C.name}: ready again in ${(a.bay && a.bay.def.airGroup.turn) || CARRIER.TURN} s`);
  }
  // the AIR line (the helm panel; the touch pad's badge): her aircraft ready of those aboard, CAP and strike up, a busy
  // catapult's reset
  function airText(F, C) {
    const cv = cvOf(C);
    if (!cv || !cv.bays.length) return '';
    const W = C.cvAI, up = wingUp(W), t = F.time || 0;
    let tot = 0;
    for (const p of cv.bays) if (onDeck(C, p)) tot += p.def.airGroup.n;
    const home = (a) => a.ai.op === 'rtb' || a.ai.op === 'final' || a.ai.op === 'deck' || a.ai.op === 'orphan', n = (r) => up.filter((a) => a.ai.role === r && !home(a)).length, cap = n('cap'), stk = n('strike'), rtb = up.filter(home).length;
    const cats = cv.cats.filter((p) => onDeck(C, p)), wait = up.length && cats.length ? Math.min(...cats.map((p) => (p.def.catapult.cycle || CARRIER.CAT.cycle) - (t - (p.catAt ?? -1e9)))) : 0;
    const bits = [`AIR ${left(C)}/${tot}`];
    if (cap || (W && W.cap)) bits.push(`CAP ${cap}`);
    if (stk || (W && W.strike)) bits.push(`STK ${stk}`);
    if (rtb) bits.push(`HOME ${rtb}`);
    if (wait > 0.5) bits.push(`CAT ${Math.ceil(wait)}s`);
    return bits.join(' · '); // (ready/aboard · on CAP · on a strike · coming home · the next catapult's reset)
  }
  // ==== hud ==== [C4; C3: the AIR line and the AIR pad]
  // The helm panel's AIR line (#ship-helm's .sh-air, under the CIWS and DC line: on a desktop and a phone alike) on a
  // carrier with a Hangar Deck: airText. The touch AIR button (#btn-awing, beside FLY, over the HOLD / DC / CIWS row) opens
  // its pad (#air-pad: CAP, STRIKE, RECALL, each the key's own order; CAP and STRIKE lit while ordered, the three greyed in
  // a room). From Flight.carrierHUD (12 a second), each written only when it changes.
  const HU = { line: null, key: '', btn: null, pad: null, cap: null, stk: null, rec: null, pkey: '' };
  function hudEls() {
    if (typeof document === 'undefined') return null;
    if (!HU.btn) {
      HU.btn = document.querySelector('#btn-awing'); HU.pad = document.querySelector('#air-pad');
      if (HU.btn && HU.pad) {
        HU.cap = HU.pad.querySelector('#btn-acap'); HU.stk = HU.pad.querySelector('#btn-astrike'); HU.rec = HU.pad.querySelector('#btn-arecall');
        const F = () => (typeof Flight !== 'undefined' ? Flight : null), act = (w) => () => { const f = F(); if (f && f.active) { order(f, f.active, w); cvHud.pad = false; if (typeof Sound !== 'undefined' && Sound.click) Sound.click(); if (typeof haptic === 'function') haptic(12); if (f.updateHUD) f.updateHUD(true); } };
        HU.btn.addEventListener('click', () => { cvHud.pad = !cvHud.pad; if (typeof haptic === 'function') haptic(8); const f = F(); if (f && f.updateHUD) f.updateHUD(true); });
        HU.cap.addEventListener('click', act('cap')); HU.stk.addEventListener('click', act('strike')); HU.rec.addEventListener('click', act('recall'));
      }
    }
    if (!HU.line) {
      const box = document.querySelector('#ship-helm');
      if (box) { HU.line = document.createElement('div'); HU.line.className = 'sh-air'; HU.line.setAttribute('role', 'status'); HU.line.hidden = true; const k = box.querySelector('.sh-kit'); if (k) k.after(HU.line); else box.append(HU.line); }
    }
    return HU;
  }
  // v: the carrier sailed (a Hangar Deck aboard), else null: everything hidden
  function helm(F, v) {
    const E = hudEls();
    if (!E) return;
    const on = !!v && !!cvOf(v) && cvOf(v).bays.length > 0 && !F.destroyed && !v.fate;
    const txt = on ? airText(F, v) : '';
    if (E.line && txt !== E.key) { E.key = txt; E.line.textContent = txt; E.line.hidden = !txt; }
    if (!E.btn) return;
    if (!on) cvHud.pad = false;
    const W = on ? v.cvAI : null, up = on ? wingUp(W).length : 0, room = aiOff(F); // ([C5] greyed only while the room's AI aircraft are off)
    const pk = on ? `${up}|${cvHud.pad}|${!!(W && W.cap)}|${!!(W && W.strike)}|${room}` : '';
    if (pk === E.pkey) return;
    E.pkey = pk;
    if (E.btn.hidden !== !on) E.btn.hidden = !on;
    const sub = E.btn.querySelector('.sb-sub');
    if (sub) sub.textContent = up ? `${up} UP` : '';
    E.btn.setAttribute('aria-expanded', String(on && cvHud.pad));
    E.btn.setAttribute('aria-pressed', String(on && up > 0));
    if (E.pad.hidden !== !(on && cvHud.pad)) E.pad.hidden = !(on && cvHud.pad);
    if (!on) return;
    E.cap.setAttribute('aria-pressed', String(!!(W && W.cap))); E.stk.setAttribute('aria-pressed', String(!!(W && W.strike)));
    for (const b of [E.cap, E.stk, E.rec]) if (b.classList.contains('off') !== room) b.classList.toggle('off', room);
  }
  const padOpen = () => !!cvHud.pad;
  // ---- [rest] her deck's life, for render3d (a carrier near the camera, drawn at her T0 and T1 only): read only, it
  // writes nothing of the simulation's. out = { pulls, crew }:
  //   pulls  [{ w (an Arresting Wires part), n (its cable, 1..), H (the hook, her part space) }]: a cable pulled out by a
  //          plane on it (yours on her wire, held or rolling out; one of her AI aircraft on the rails' deck leg). render3d
  //          draws it as a V from its deck sheaves to the hook, and pays it back in once nothing holds it
  //   crew   [{ x, y, z (her part space, on her deck), fx, fz (the way they face, unit), col ('yellow' the shooter, 'green'
  //          the catapult and wire crews, 'brown' plane captains, 'white' the landing safety officers, 'blue' handlers,
  //          'purple' fuel, 'red' ordnance), pose ('stand' | 'crouch' | 'tension': the run-up signal, an arm circling
  //          overhead | 'launch': the catapult officer's launch signal, down on one knee pointing along the track) }]
  // Her crew is on deck only while she works aircraft: a catapult's run (its shooter, two hook-up men, a plane captain), a
  // plane parked or held on her (a plane captain and a chock man beside it), and while she has any up or on her deck the
  // landing safety officers on the port edge aft of her wires, the wire crew to starboard of them and handlers by her
  // island. Each stands where her flight deck is (deckAt): one that would stand off it is left out.
  const _dl = { pulls: [], crew: [] }, _dt = {}, _dw = v3();
  function deckAt(cv, C, x, z) { // (the top of her fly deck at part-space x, z: its slabs, sponsons and lifts; NaN off it)
    let top = NaN;
    for (const p of cv.decks) {
      if (p.def.skiJump || !onDeck(C, p)) continue;
      const r = partRect(p), h = (p.def.depth || p.def.w) / 2, pz = partZ(p);
      if (x >= r.l + 0.8 && x <= r.r - 0.8 && Math.abs(z - pz) <= h - 0.8 && !(r.t <= top)) top = r.t;
    }
    return top;
  }
  function hookPt(a, C) { // (where a plane's hook is: its Tailhook's aft end, else 4 m aft of its centre; her part space)
    let hk = a._hookP;
    if (hk === undefined || (hk && !a.parts.includes(hk))) hk = a._hookP = a.parts.find((p) => p.def.hook) || null;
    const P = hk ? partPt(hk, 0, -hk.def.h / 2) : { x: a.com.x, y: a.com.y - 4 }, z = hk ? partZ(hk) : a.com.z || 0;
    const W = a.toWorld(P.x, P.y, z);
    return L3(C, W, v3());
  }
  function deckLife(F, C, out) {
    const o = out || _dl, cv = cvOf(C);
    o.pulls.length = 0; o.crew.length = 0;
    if (!F || !F.vessels || !cv || C.dead || C.fate || C.wreck || C.sunk != null) return o;
    const t = F.time || 0, W = C.cvAI;
    let ops = flies(C.air) || wingUp(W).length > 0;
    const put = (x, z, fx, fz, col, pose) => { const y = deckAt(cv, C, x, z); if (Number.isFinite(y)) { const l = Math.hypot(fx, fz) || 1; o.crew.push({ x, y, z, fx: fx / l, fz: fz / l, col, pose }); return true; } return false; };
    // the wires: a plane on one, its cable pulled out to its hook
    for (const a of F.vessels) {
      if (a.dead || a.remote || a.kind !== 'plane') continue;
      if (a.trap && a.trap.S === C && onDeck(C, a.trap.w)) { o.pulls.push({ w: a.trap.w, n: a.trap.n, H: hookPt(a, C) }); ops = true; }
      else if (a.ai && a.ai.wing && a.carrier === C && a.ai.op === 'deck' && a.ai.rail && onDeck(C, a.ai.rail.Lf.w)) o.pulls.push({ w: a.ai.rail.Lf.w, n: a.ai.rail.wireN || 3, H: hookPt(a, C) });
    }
    // a catapult's run: the shooter abeam of the plane's nose on the deck's open side, the hook-up men by its nose gear
    // (stepping clear once it fires), a plane captain behind the wing
    const runs = [];
    if (F.catapult && F.catapult.ship === C && F.catapult.state !== 'done') runs.push(F.catapult);
    if (W) for (const K of W.runs) if (K.state !== 'done') runs.push(K);
    const cats = cv.cats.filter((p) => onDeck(C, p)), mz = cats.length ? cats.reduce((s, p) => s + partZ(p), 0) / cats.length : 0;
    for (const K of runs) {
      ops = true;
      const T = trackAt(K, 0, _dt), P = T.P, f = T.f, s0 = Math.sign(partZ(K.p) - mz) || 1, fz = 0;
      const fire = K.state === 'shot', ready = fire || (K.v && K.v.throttle >= 0.9);
      let side = s0;
      if (!put(P.x + f.x * 14, P.z + side * 11, -side * 0.3 + f.x * 0.2, -side, 'yellow', ready ? 'launch' : 'tension')) { side = -s0; put(P.x + f.x * 14, P.z + side * 11, f.x * 0.2, -side, 'yellow', ready ? 'launch' : 'tension'); }
      for (const k of [-1, 1]) put(P.x + f.x * (fire ? -2 : 3), P.z + k * (fire ? 9 : 4), -k * 0.2, -k, 'green', fire ? 'stand' : 'crouch');
      put(P.x - f.x * 9, P.z - side * 9, f.x, fz, 'brown', 'stand');
    }
    // parked: a plane lashed to her, or held still by her wire
    for (const a of F.vessels) {
      if (a.dead || a.remote || !isAirKind(a.kind) || a.kind === 'drone' || a === C) continue;
      if (!((a.lash && a.lash.s === C) || (a.trap && a.trap.S === C && a.trap.u === 0)) || runs.some((K) => K.v === a)) continue; // (one on her catapult has its own crew)
      ops = true;
      const L = L3(C, a, _dw), r = Math.min(9, Math.max(4, (a.reach || 6) * 0.6));
      put(L.x + 2, L.z + r, 0, -1, 'brown', 'stand');
      put(L.x - 2, L.z - r, 0, 1, 'blue', 'crouch');
    }
    if (!ops) return o;
    // the landing area: the safety officers on her port edge aft of the wires, facing aft up the glide; the wire crew
    // to starboard of the wires, facing them
    for (const w of cv.wires) {
      if (!onDeck(C, w)) continue;
      const xs = cvWires(w.def), Z = (w.def.depth || w.def.w) / 2, z0 = partZ(w), fw = Math.sign(C.sh.ax.x) || 1; // (her bow's way along part x)
      const xa = xs.map((x) => partPt(w, x, 0).x).reduce((m, x) => (fw > 0 ? Math.min(m, x) : Math.max(m, x)), fw > 0 ? Infinity : -Infinity); // (her aftmost wire)
      for (const k of [0, 1]) for (const dx of [-2, 6, 14]) if (put(xa - fw * (dx + k * 1.2), z0 - Z + 2 + k * 1.5, -fw, 0.3, 'white', 'stand')) break; // (on her port edge aft of the wires, 13 m off her lane's middle: clear of a landing plane's wingtip)
      const m = partPt(w, xs[Math.min(1, xs.length - 1)], 0);
      for (const k of [0, 1]) put(m.x + k * 3, z0 + Z + 2 + k * 1.5, 0, -1, 'green', k ? 'crouch' : 'stand');
      break;
    }
    // handlers by her island, on its port side, facing the deck
    const I = cv.island;
    if (I && onDeck(C, I)) {
      const ix = I.x, iz = partZ(I) - ((I.def.depth || I.def.w) / 2 + 3);
      [['blue', -9], ['purple', -3], ['red', 4], ['blue', 10]].forEach(([c, dx], k) => put(ix + dx, iz - (k % 2) * 2, Math.sin(t * 0.1 + k) * 0.3, -1, c, k === 2 ? 'crouch' : 'stand'));
    }
    return o;
  }
  // ==== mp ==== [C5] (mp.js carries the messages)
  // In a room (plan §6) her flown plane is the player's own extra craft (c 1-3, as a bay's drone: MP.sendExtra), and each
  // of her AI aircraft one more (c 4-11: MP.sendAI), at most CARRIER.MP_AI up for a player at once, every carrier of theirs
  // together, while the room's AI aircraft are on (MP.aiAir). The owner runs them (this file, as alone) and their messages
  // carry `c` last, so every one-craft message is as it was; peers draw ghosts (mp.js onExtraSpawn: only from a player whose
  // ship has a Hangar Deck the aircraft fits). Hits on them come back through MP.sendHit and land here (mp.js onHit); their
  // kills are ours (Combat.byMe, combat.js ours: their shots and hits go out as ours); their losses book no death, kill or
  // ticket (a `down` with c). Gone from her (struck below, ditched, diverted): despawn {c}; lost: down {c}, once (mpDrop).
  // whoever brought one down: the credited killer, else the last hitter within 20 s (as the drones')
  function whoDid(a, F) { return a.doomBy || (a.lastHitBy && a.lastHitBy !== a && ((F && F.time) || 0) - (a.lastHitAt ?? -99) < 20 ? a.lastHitBy : null); }
  // one of ours leaves the room (MP.dropExtra: once; nothing for a craft never sent)
  function mpDrop(F, a, how, by) { if (F && F.mp && a && a.craft && typeof MP !== 'undefined' && typeof MP.dropExtra === 'function') MP.dropExtra(a, how, by); }
  // our own extra up (a bay's drone or her plane: c 1-3): one at a time in a room
  function mpOwnUp() { return typeof MP !== 'undefined' && !!MP.extra && [...MP.extra].some(([c, E]) => c >= 1 && c <= 3 && E && E.v && !E.v.dead); }
  // our AI aircraft up, every carrier of ours together (CARRIER.MP_AI at most in a room)
  function mpAIUp(F) { let n = 0; for (const a of F.vessels) if (a.ai && a.ai.wing && !a.remote && !a.dead && !a.ai.gone && !a.ai.landed && a.carrier && !a.carrier.ai) n++; return n; }
  // a sound of hers within 1.5 km of the player's craft (her AI aircraft's catapult shots and traps)
  function hear(F, v, fn) {
    if (typeof Sound === 'undefined' || !Sound.cat || !v) return;
    const A = F && F.active, d = A && A.body === v.body ? hd3(v, A) : Infinity;
    if (d < 1500) fn(d);
  }
  // each frame in a room (Carrier.frame): her AI aircraft's guns for show (pv's gunOn: peers fire them while it is set),
  // anything of ours a carrier sent that is no longer in play dropped (her plane shot down while it marshalled; one gone
  // some other way), and each AI extra's snapshots slowed (MP_SNAP_FAR_MS) while no other player's craft (theirs or one
  // of their second craft) is within 20 km of it, twice a second
  function mpSync(F, t) {
    if (typeof MP === 'undefined' || !MP.extra || !MP.extra.size) return;
    const look = t - (cvHud.mpAt ?? -1e9) >= 0.5;
    if (look) cvHud.mpAt = t;
    const peers = look && typeof MP.ghosts === 'function' ? MP.ghosts().concat(typeof MP.extraGhosts === 'function' ? MP.extraGhosts() : []) : null; // (their main craft and their second ones: a carrier's plane, her AI aircraft, a drone)
    for (const E of [...MP.extra.values()]) {
      const a = E && E.v;
      if (!a || a.kind === 'drone' || !a.carrier) continue; // (a bay's drone: drone.js's)
      const lost = a.down || a.hulk != null || !a.control || !a.parts.length || (a.ai && a.ai.gone);
      if (lost) { mpDrop(F, a, 'down', whoDid(a, F)); if (a.carrier.air === a && a !== F.active) a.carrier.air = null; continue; }
      if (a.dead || !F.vessels.includes(a)) { mpDrop(F, a, 'despawn'); continue; }
      if (a.ai && a.ai.wing) for (const p of a.parts) if (p.def.weapon && p.def.weapon.kind === 'gun') p.gunOn = !!a.aiFire && !(p.ammo <= 0);
      if (peers && a.ai && a.ai.wing) E.far = !peers.some((g) => g.body === a.body && hd3(g, a) < 20000);
    }
  }

  return {
    groups, isCvDef, measure, fits, role, cleanPick, cleanAir, rowsOf, wing, build, // core [C1]
    owns, key, launch, take, back, stow, park, unpark, leave, takeBack, catStep, fired, step, lost, lastFlight, endLastFlight, forSave, frame, alarm, alertText, // deck ops [C2]
    left, aboard, aidOf, drawAid, trackAt, standH, ready, // (the HUD's and the tests')
    order, airText, strikeTarget, airThreat, wingOf, bayFor, // ai [C3]
    aiThink, flyOps, // [C4] (the computer's carriers: ship.js's think and helm)
    helm, padOpen, // hud [C3]
    deckLife, // [rest] (render3d: her wires pulled out, her deck crew)
    mpAIUp, mpSync, // mp [C5]
    get hud() { return cvHud; },
  };
})();
