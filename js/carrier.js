'use strict';
// The carriers update (docs/ships/CARRIERS.md): aircraft carriers, built from the Flight deck tab's parts on a carrier's
// hull (the C class, parts.js), and the aircraft they carry. Sections: core (the tuning numbers, her flight deck's groups,
// the builder's numbers: what fits a Hangar Deck, a wing's role, a design's air wing cleaned, an aircraft built from its
// rows) [C1]; deck ops (launch, catapult and ski-jump runs, the trap, marshal, stow, lost, last flight, saves) [C2]; ai
// (CAP, strike, recall, the kinematic recovery) [C3]; hud (the helm panel's AIR line, the landing aid, alerts) [C4]; mp
// (empty: mp.js carries the messages) [C5].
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
  MAX_PARTS: 150,                                      // the most parts an aircraft from a Hangar Deck may have
  MAX_HANGARS: 16,                                     // the most Hangar Decks a design's air wing names (a forged code's longer list is cut)
  AID: { R: 4000, glide: 3.5 },                        // the landing aid: shown within R m astern of her wires, the glide slope (°) to her third wire
  MP_AI: 4,                                            // the most AI aircraft a player may have up in a room at once
  AI: { cap: 3000, R: 8000, engage: 15000, bingo: 0.25, gap: 6, final: 400, glide: 3.5 },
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
  function catBusy(F, C, p) { const K = F && F.catapult; return !!K && K.ship === C && K.p === p && K.state !== 'done'; }
  function launcher(F, C, v) {
    const cv = cvOf(C), t = F.time || 0;
    const cats = cv.cats.filter((p) => onDeck(C, p)).sort((a, b) => b.x - a.x);
    const free = cats.find((p) => !catBusy(F, C, p) && t - (p.catAt ?? -1e9) >= (p.def.catapult.cycle || CARRIER.CAT.cycle));
    if (free) return { K: arm(F, C, v, free, false) };
    const jump = cv.jumps.find((p) => onDeck(C, p) && !catBusy(F, C, p));
    if (jump) return { K: arm(F, C, v, jump, true) };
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
    if (v !== K.v || v.dead || !v.parts.length || F.destroyed || !shipUp(C, F) || !onDeck(C, K.p)) { K.state = 'done'; if (F.updateHUD) F.updateHUD(true); return; }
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
  function fired(F, K) { if (K && K.ship) { K.p.catAt = F.time || 0; K.t1 = F.time || 0; } }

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
    if (F.mp) return no('Flying from her deck comes to rooms later');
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
  // From her plane back to her (U, SHIP): off the catapult or ramp, struck below again with no turnaround; stopped on her
  // deck, struck below and turned round; else the plane flies on (in the air: a marshal orbit) and you are on her
  function back(F) {
    const a = F && F.active, C = a && a.carrier;
    if (!C || a.kind === 'drone') return false;
    if (F.carrierDown) return endLastFlight(F);
    if (!shipUp(C, F)) return false;
    const K = F.catapult;
    if (K && K.ship === C && K.v === a && K.state === 'hold') { K.state = 'done'; return stow(F, a, false); }
    if (stopped(a, C)) return stow(F, a, true);
    F.switchTo(C, true, true);
    say(F, `Back on the ${C.name} · ${keyName('drone')}: the ${a.name}`);
    return true;
  }
  // stopped on her deck: lashed to her, or held by her wire at rest
  function stopped(a, C) { return (!!a.lash && a.lash.s === C) || (!!a.trap && a.trap.S === C && a.trap.u === 0 && relSpeed(a, C) < 1); }
  function relSpeed(a, C) { const pv = C.pointVel(v3(a.x - C.x, a.y - C.y, a.z - C.z)); return Math.hypot(a.vx - pv.x, a.vy - pv.y, a.vz - pv.z); }
  // Struck below: the aircraft goes back in its Hangar Deck (another if its own is gone), turned round (TURN s: repaired,
  // refuelled, rearmed) or, off the catapult, ready at once; you are back on her
  function stow(F, a, turn) {
    const C = a.carrier, cv = cvOf(C);
    const was = F.active === a;
    a.dead = true;
    const i = F.vessels.indexOf(a);
    if (i >= 0) F.vessels.splice(i, 1);
    if (a.lash) Ship.unlash(a);
    a.trap = null;
    if (C.air === a) C.air = null;
    const bay = onDeck(C, a.bay) ? a.bay : cv && cv.bays.find((p) => onDeck(C, p) && ready(p) + turning(p) < p.def.airGroup.n);
    if (bay) {
      if (turn) { const T = (bay.def.airGroup.turn || CARRIER.TURN); (bay.acT || (bay.acT = [])).push((F.time || 0) + T); if (bay.acN == null) bay.acN = bay.def.airGroup.n - 1; }
      else bay.acN = Math.min(bay.def.airGroup.n - turning(bay), ready(bay) + 1);
    }
    if (typeof FX !== 'undefined' && FX.puff) FX.puff(a.body, { x: a.x, y: a.y, z: a.z }, { x: a.vx, y: a.vy, z: a.vz }, 6, '#cfd5dc');
    if (was) F.switchTo(C, true, true);
    say(F, turn ? `${a.name} struck below: ready again in ${bay ? bay.def.airGroup.turn || CARRIER.TURN : CARRIER.TURN} s · ${left(C)} ready` : `${a.name} back in the hangar · ${left(C)} ready`);
    return true;
  }
  // The plane left behind (Flight.switchTo, from it to anything): in the air it flies a marshal orbit round her (heading
  // mode, MARSHAL.alt over the sea, MARSHAL.R out) until it is taken again; on the ground or a deck it stays
  function leave(F, a) {
    if (!a || a.kind !== 'plane' || a.landed || a.lash || !flies(a)) return;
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
      if (v.kind !== 'plane' || v.remote || v.dead) continue;
      // (a touchdown: on a flight deck after 1.5 s in the air, so a bolter is never a take-off's run)
      if (!v.wheelsDown) v._airT = (v._airT || 0) + h;
      else { if (v._flyDeck && (v._airT || 0) >= 1.5) v._land = F.time || 0; v._airT = 0; }
      if (v.trap) hold(v, h, F);
      else if (v._flyDeck) tryWire(v, F);
      v._flyDeck = null;
    }
  }
  const _rv = v3(), _lp = v3();
  function relVel(v, C, o) { const pv = C.pointVel(v3(v.x - C.x, v.y - C.y, v.z - C.z)); o.x = v.vx - pv.x; o.y = v.vy - pv.y; o.z = v.vz - pv.z; return o; }
  // a wire part's lane in her part space: its forward (along the part, turned by arrest.ang toward port) and the plane's
  // place in the part's own frame (lx along it, lz across)
  function laneOf(w) { const a = ((w.def.arrest.ang || 0) * Math.PI) / 180, o = partPt(w, 0, 0), x = partPt(w, 1, 0); return v3((x.x - o.x) * Math.cos(a), (x.y - o.y) * Math.cos(a), Math.sin(a)); }
  function inPart(w, L) { const o = partPt(w, 0, 0), x = partPt(w, 1, 0), ex = x.x - o.x, ey = x.y - o.y, dx = L.x - o.x, dy = L.y - o.y; return { lx: dx * ex + dy * ey, lz: L.z - partZ(w) }; }
  function tryWire(v, F) {
    const D = v._flyDeck, C = D && D.v, cv = cvOf(C);
    if (!cv || !cv.wires.length || !v.wheelsDown || C.remote) return;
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
      if (v === F.active) { say(F, `WIRE ${n}${hook ? '' : ' (no hook: throttle back)'}`); if (typeof Sound !== 'undefined' && Sound.burst) Sound.burst(0.3, 160, 0.5, 'lowpass'); if (typeof haptic === 'function') haptic([30, 20, 60]); }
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
    if (F.mp && typeof MP !== 'undefined' && typeof MP.announceDown === 'function') MP.announceDown(C);
    if (typeof haptic === 'function') haptic([80, 50, 140]);
    say(F, `The ${C.name} is going down! ${CARRIER.LAST} s to land anywhere`, 'warn');
    if (F.updateHUD) F.updateHUD(true);
  }
  // the LAST FLIGHT ends (its time out, the plane lost, or U): back to her and her end, today's way
  function endLastFlight(F) {
    const C = F && F.carrierDown;
    if (!C) return false;
    const a = F.active && F.active.carrier === C ? F.active : C.air;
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
  // landed safe in a LAST FLIGHT: the plane is yours, no carrier's any more
  function saved(F, a) {
    const C = F.carrierDown;
    F.carrierDown = null; cvHud.lastEnd = null;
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
      const a = C && C.air, row = data.vessels[i];
      if (!cvOf(C) || !flies(a) || !a.bay || !row || !Array.isArray(row.parts)) return;
      const r = row.parts.find((q) => q && q.id === a.bay.id), n = a.bay.def.airGroup.n;
      if (r) { r.acN = Math.min(n - (Array.isArray(r.acT) ? r.acT.length : 0), (r.acN == null ? n : r.acN) + 1); if (r.acN >= n && !r.acT) delete r.acN; }
    });
    return data;
  }

  // ---- the frame (Combat.frame, when Combat.S.cv): turnarounds, her plane's marshal, her going down, the shoal stop
  const cvHud = { msg: '', msgAt: -1e9, v: null, hitAt: -1e9, lastEnd: null, shoalAt: -1e9 };
  function frame(F, dt) {
    const t = F.time || 0, A = F.active;
    for (const C of F.vessels) if (cvOf(C) && !C.remote) clock(C, t);
    for (const a of F.vessels) if (a._marshal && a !== A && !a.dead) marshal(F, a, dt);
    const C = A && A.carrier && A.kind !== 'drone' ? A.carrier : null;
    if (C && !F.destroyed) {
      if (!F.carrierDown && !shipUp(C, F)) lastFlight(F, C);
      if (F.carrierDown === C) {
        if ((A.landed && A.speed() < 1.5) || (A.lash && A.lash.s !== C && !A.lash.s.fate)) saved(F, A);
        else if (cvHud.lastEnd != null && t >= cvHud.lastEnd) endLastFlight(F);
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
      if (!cv || C.dead || C === v || C.body !== v.body) continue;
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
  function drawAid(ctx, W, H, dpr, F) {
    const A = aidOf(F);
    if (!A) return false;
    const G = CARRIER.AID, err = A.glide - G.glide, on = Math.abs(err) <= 0.5, bw = 74, bh = 132, x0 = Math.round(W - bw - 18 - Math.min(80, W * 0.06)), y0 = Math.round(H * 0.5 - bh / 2);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = 'rgba(8, 11, 16, 0.55)'; ctx.fillRect(x0, y0, bw, bh);
    const cy = y0 + bh / 2 - 6, k = 22; // (px per degree off the slope: ±2° fills it)
    ctx.fillStyle = '#7dffb0'; ctx.fillRect(x0 + 6, cy - 1.5, 18, 3); ctx.fillRect(x0 + bw - 24, cy - 1.5, 18, 3); // (the datum bars)
    const by = clamp(cy - err * k, y0 + 10, y0 + bh - 26);
    ctx.fillStyle = on ? '#7dffb0' : err > 0 ? '#ffb547' : '#ff5d5d';
    ctx.beginPath(); ctx.arc(x0 + bw / 2, by, 7, 0, TAU); ctx.fill(); // (the ball: high amber, low red)
    const lx = clamp(x0 + bw / 2 - A.line * 6, x0 + 8, x0 + bw - 8), ly = y0 + bh - 14; // (the lineup caret: on her lane's centre line)
    ctx.strokeStyle = Math.abs(A.line) < 1 ? '#7dffb0' : '#ffb547'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x0 + bw / 2, ly - 8); ctx.lineTo(x0 + bw / 2, ly + 4); ctx.moveTo(lx - 6, ly + 4); ctx.lineTo(lx, ly - 4); ctx.lineTo(lx + 6, ly + 4); ctx.stroke();
    ctx.font = '600 11px ui-monospace, Menlo, Consolas, monospace'; ctx.textAlign = 'center'; ctx.fillStyle = '#f2f5f7';
    ctx.fillText(`${A.glide.toFixed(1)}° ${Math.round(A.close)} m/s`, x0 + bw / 2, y0 - 5);
    ctx.fillText(A.back >= 1000 ? `${(A.back / 1000).toFixed(1)} km` : `${Math.round(A.back)} m`, x0 + bw / 2, y0 + bh + 13);
    if (!A.hook) { ctx.fillStyle = '#ffb547'; ctx.fillText('NO HOOK: THR BACK', x0 + bw / 2, y0 + bh + 26); }
    return true;
  }
  // ==== ai ==== [C3]
  // ==== hud ==== [C4]
  // ==== mp ==== (mp.js carries the messages) [C5]

  return {
    groups, isCvDef, measure, fits, role, cleanPick, cleanAir, rowsOf, wing, build, // core [C1]
    owns, key, launch, take, back, stow, park, unpark, leave, takeBack, catStep, fired, step, lost, lastFlight, endLastFlight, forSave, frame, alarm, alertText, // deck ops [C2]
    left, aboard, aidOf, drawAid, trackAt, standH, ready, // (the HUD's and the tests')
    get hud() { return cvHud; },
  };
})();
