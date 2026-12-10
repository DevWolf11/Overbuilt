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
  CAT: { hold: 0.5, shot: 2.5, cycle: 30 },           // a catapult: s held at full power before it may fire, s the stroke takes at most, s between launches
  JUMP: { lose: 0.02, warn: 0.7 },                     // the ski jump: rolling losses (× g); a plane under warn of its weight in thrust is warned it may not climb off the ramp
  TRAP: { catch: 12, amax: 3.8, hold: 4, bolter: 25, thr: 0.35 }, // the wires: m/s closing it takes to catch, g at most, s the wire holds at full throttle, m/s a bolter, the throttle a plane without a hook must be under
  TURN: 45,                                            // s to repair, refuel and rearm an aircraft back in its hangar
  MARSHAL: { alt: 1500, R: 5000 },                     // a plane left in the air orbits her this high and this far out
  LAST: 60,                                            // s to land anywhere once your carrier is going down under you
  MAX_PARTS: 150,                                      // the most parts an aircraft from a Hangar Deck may have
  MAX_HANGARS: 16,                                     // the most Hangar Decks a design's air wing names (a forged code's longer list is cut)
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
  // ==== ai ==== [C3]
  // ==== hud ==== [C4]
  // ==== mp ==== (mp.js carries the messages) [C5]

  return { groups, isCvDef, measure, fits, role, cleanPick, cleanAir, rowsOf, wing, build };
})();
