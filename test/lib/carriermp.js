// The carriers update's rooms (docs/ships/CARRIERS.md §5 C5, §6): a carrier's own plane and her AI air wing as a player's
// extra craft. Called from mp.test.js with its ROOM prelude and check list.
// 1. a peer's (one context, the host, pid 1; Bea, pid 2, on a Nimits): her AI aircraft (spawn c 4-11, kind plane, hg its
//    Hangar Deck) taken only from a player whose ship has a Hangar Deck it fits, CARRIER.MP_AI of theirs at most, only
//    while the room's AI aircraft are on; her own plane (c 1-3) beside them; the ghosts' names; their guns for show
//    (pv's gunOn); a down with c books nothing; hostile rows refused (a jumbo, a helicopter as AI, 151 parts, no hangar).
// 2. two players on two copies of the game (as navaltrace.js passes messages): the host's Nimits with her CAP up, the
//    client seeing her AI jets launched and flying where they fly on the host's screen; the client's hit on one landing on
//    the host's real jet; the jet shot down there going down here with nothing booked; the host's own plane off her deck
//    (U) seen leaving it; the AI aircraft turned off by the host mid-sandbox: hers stood down.
// 3. [rest] a LAST FLIGHT's plane kept in a room: (a) the host's book-keeping in a naval battle (a peer's `spawn` marked
//    kept after their carrier's down: flying and alive again, no sortie or lineup slot spent, its own tickets when it
//    goes down; kept refused late, from a ship with no Hangar Deck, for a plane too big for hers, while flying); (b) two
//    players: the host's carrier sunk under her plane, the plane down safe elsewhere becomes the host's main craft on both
//    screens (despawn c 1, spawn kept with no c; the client's ghost of her gone under, the plane their main ghost) and its
//    loss is booked as any craft's (a down with no c, a death).
module.exports = async function carrierRooms(G, ROOM, t) {
  const CV = `
    Math.random = mulberry32(5150); Ship.seed(2027);
    Object.assign(Flight, { toast(m) { (Flight.log = Flight.log || []).push(m); }, warpIdx: 0, flags: {}, broken: [], catapult: null, carrierDown: null, crashedAt: null, scale: 12,
      ripParts(v, parts) { for (const p of parts) { for (const n of v.adj.get(p.id) || []) v.adj.get(n) && v.adj.get(n).delete(p.id); v.adj.get(p.id).clear(); } v.splitComponents(); v.rebuildGroups(); },
      breakParts(v, parts) { for (const p of parts) { v.parts = v.parts.filter((q) => q !== p); for (const n of v.adj.get(p.id) || []) v.adj.get(n) && v.adj.get(n).delete(p.id); v.adj.delete(p.id); } if (!v.parts.length) { v.dead = true; return; } v.splitComponents(); v.rebuildGroups(); },
      updateHUD() {}, syncSas() {}, syncAwake() {}, setSight() {}, unlockPointer() {}, setFpv() {}, award() {}, strip() {}, updatePrediction() {}, updateDvEstimate() {},
      onDestroyed() { if (this.destroyed) return; this.destroyed = true; if (this.mp) MP.onLocalDestroyed(); },
      switchTo(v) { if (v && this.vessels.includes(v)) this.active = v; } });
    var Controls = { relayout() {}, keyHints() {} }, MapView = { focusVessel() {} };
    var __start0 = Flight.start;
    // Flight.start as the game's for a ship: afloat at her marks (Ship.launch), her air wing (her design's: Carrier.cleanAir)
    Flight.start = function (design, opts) { __start0.call(this, design, opts); const v = this.active; if (v.kind === 'ship') v.sas = 'hold';
      if (v.hydro && Ship.overWater(v)) Ship.launch(v, opts.place); if (v.sh && v.sh.cv) v.airChoice = Carrier.cleanAir(design.air, v.parts); Flight.time = 0; Combat.reset(Flight); };
    // one 1/60 s frame as flight.js runs it (navaltrace's, with physicsTick's deck: lashed aircraft ride her, then her
    // catapults and wires, Carrier.step): the ghosts posed, two physics steps, Combat's frame, our updates
    var frame = () => {
      __P += 1000 / 60; __T += 1000 / 60;
      if (!Flight.running) return;
      MP.beforeUpdate(1 / 60);
      for (let i = 0; i < 2; i++) {
        const lashed = [];
        for (const v of Flight.vessels.slice()) { if (v.remote || v.dead || v.wreck || v.kin) continue; if (v.lash) { lashed.push(v); continue; } v.physicsStep(1 / 120, Flight); }
        for (const v of lashed) if (!v.dead) Ship.lashStep(v, 1 / 120, Flight);
        for (const v of Flight.vessels) if (v.remote && !v.wreck) { v.x += v.vx / 120; v.y += v.vy / 120; v.z += v.vz / 120; }
        if (Combat.S.cv) Carrier.step(1 / 120, Flight);
        Combat.step(1 / 120, Flight); Flight.time += 1 / 120;
      }
      Combat.frame(Flight, 1 / 60);
      Flight.vessels = Flight.vessels.filter((v) => !v.dead && v.parts.length);
      MP.afterUpdate(); MP.syncMissiles();
    };
    var go = (s) => { for (let i = 0, n = Math.round(s * 60); i < n; i++) frame(); };
    var rowsOf = (key) => templateRows(TEMPLATES[key]).map((q, i) => [i + 1, q.type, q.x, q.y, q.rot, q.flip ? 1 : 0, q.z || 0, q.att != null ? q.att + 1 : 0, q.skin || 0]);
    var renum = (rows, base) => { const map = new Map(rows.map((r, i) => [r[0], base + i])); return rows.map((r) => { const q = r.slice(); q[0] = map.get(r[0]); q[7] = r[7] ? map.get(r[7]) || 0 : 0; return q; }); };
    var snapOf = (v, f, c) => { const m = { t: 's', f, th: __T, b: v.body.id, P: [v.x, v.y, v.z], V: [v.vx, v.vy, v.vz], Q: [v.q.w, v.q.x, v.q.y, v.q.z], W: [0, 0, 0], C: [v.com.x, v.com.y, v.com.z || 0], g: 0, l: 0 }; if (c !== undefined) m.c = c; return m; };
    var up = (v, h) => { const r = Math.hypot(v.x, v.y, v.z); v.x += (v.x / r) * h; v.y += (v.y / r) * h; v.z += (v.z / r) * h; };
    var BAY = EARTH.sites.bay.east;`;

  // ================================================================ 1. a peer's carrier aircraft (one context)
  {
    const Q = G.load({ mp: true, combat: true, earth: false }), X = (c) => G.run(Q, c);
    X(ROOM); await X(`MP.host('sandbox', 'local')`); X(CV);
    X(`MP.addPlayer(2, 'Bea'); MP.addPlayer(3, 'Cid'); __design = { name: 'Bird', kind: 'plane', parts: templateRows(TEMPLATES.mustang) }; MP.startFlight(false); Net.out = [];
      var ship = MP.vesselOf(mpSpawnRows(rowsOf('nimits'), 600), 'ship', 2); ship.placeOnSurface(EARTH, siteAngle(EARTH, BAY - 3000), VEHICLE_KINDS.ship.launchRot, 0, Math.PI);
      emit({ t: 'spawn', f: 2, name: 'Nimits', kind: 'ship', parts: rowsOf('nimits') }); emit(snapOf(ship, 2)); MP.beforeUpdate(0.016);
      var P2 = MP.peers.get(2), jet = renum(rowsOf('fs35c'), 5000), J = MP.vesselOf(mpSpawnRows(jet, 600), 'plane', 2); J.placeOnSurface(EARTH, siteAngle(EARTH, BAY - 3000), VEHICLE_KINDS.plane.launchRot); up(J, 600);
      var spawnAI = (c, rows, kind, f = 2, hg = 'hangarDeck') => { const m = { t: 'spawn', f, name: 'FS-35C', kind: kind || 'plane', parts: rows || jet, c }; if (hg) m.hg = hg; emit(m); emit(snapOf(J, f, c)); MP.beforeUpdate(0.016); return MP.ghostOf(f, c); };
      var g4 = spawnAI(4), aiOn = MP.aiAir(), stored = 'aiAir' in MP.state.settings;`);
    t('carriers in a room: a peer\'s AI jet off her Nimits (spawn c 4, kind plane, hg hangarDeck): a ghost "Bea\'s AI plane", their craft 4, an extra; the room\'s AI aircraft on by default in a sandbox, the setting never stored until the host sets it',
      X(`!!g4 && g4.name === "Bea's AI plane" && g4.craft === 4 && g4.remote === 2 && g4.kind === 'plane' && Flight.vessels.includes(g4) && MP.extraGhosts().includes(g4) && MP.enemyGhosts().includes(g4) && !MP.ghosts().includes(g4) && aiOn && !stored && P2.ghost !== g4 && !!P2.ghost`),
      X('[!!g4, g4 && g4.name, aiOn, stored]'));
    X(`var g5 = spawnAI(5), g6 = spawnAI(6), g7 = spawnAI(7), g8 = spawnAI(8), four = [g4, g5, g6, g7].every((g) => !!g && !g.dead) && !g8 && P2.x.size === 4;`);
    t(`...four of hers up at once (CARRIER.MP_AI ${X('CARRIER.MP_AI')}): a fifth (c 8) is refused, the four kept`, X('four'), X('[P2.x.size, !!g8]'));
    X(`var mine = jet.slice(); emit({ t: 'spawn', f: 2, name: 'FS-35C', kind: 'plane', parts: mine, c: 1, hg: 'hangarDeck' }); emit(snapOf(J, 2, 1)); MP.beforeUpdate(0.016); var g1 = MP.ghostOf(2, 1);`);
    t('...her own plane (c 1, the one Bea flies) beside her four AI jets: "Bea\'s plane", the AI jets fly on', X(`!!g1 && g1.name === "Bea's plane" && P2.x.size === 5 && [g4, g5, g6, g7].every((g) => !g.dead && Flight.vessels.includes(g))`), X('[!!g1, g1 && g1.name, P2.x.size]'));
    X(`emit({ t: 'down', f: 2, by: 0, P: [g5.x, g5.y, g5.z], c: 5 }); MP.beforeUpdate(0.016);
      var g9 = spawnAI(9), hostile = [];
      hostile.push(!spawnAI(10, renum(rowsOf('jumbo'), 7000)));                                                           // too big for her hangar
      hostile.push(!spawnAI(10, renum(rowsOf('dragonfly'), 7000), 'heli'));                                               // a helicopter as an AI aircraft
      hostile.push(!spawnAI(10, Array.from({ length: 151 }, (_, i) => [8000 + i, i ? 'fuselage' : 'cockpit', 0, i, 0, 0, 0, 0, 0]))); // 151 parts
      hostile.push(!spawnAI(10, jet, 'plane', 2, null) || true);                                                          // (hg left out: her design is known, fine)
      emit({ t: 'spawn', f: 3, name: 'Arley', kind: 'ship', parts: rowsOf('arley') }); emit(snapOf(ship, 3)); MP.beforeUpdate(0.016);
      hostile.push(!spawnAI(4, jet, 'plane', 3)); hostile.push(!spawnAI(1, jet, 'plane', 3));                            // a destroyer: no Hangar Deck (hg forged)
      hostile.push(!spawnAI(12, jet)); spawnAI(0, jet); hostile.push(!P2.x.has(0) && P2.ghost !== null);                                                    // c out of range
      var refused = hostile.every(Boolean), x10 = P2.x.has(10);`);
    t('...a lost one (down c 5) frees its place (c 9 taken); refused: a plane too big for her Hangar Deck, a helicopter as an AI aircraft, 151 parts, a destroyer\'s (no Hangar Deck, hg forged), c 12 and c 0',
      X('!!g9 && !P2.x.has(5) && refused'), X('[!!g9, P2.x.has(5), hostile, x10]'));
    X(`UI.toasts = []; var bea = MP.player(2), d0 = bea.deaths, k0 = Combat.S.kills, f0 = MP.state.feed.length, fl0 = bea.flying; Flight.running = true;
      emit({ t: 'down', f: 2, by: 1, P: [g6.x, g6.y, g6.z], c: 6 });
      var booked = bea.deaths !== d0 || Combat.S.kills !== k0 || MP.state.feed.length !== f0 || bea.flying !== fl0, toast = UI.toasts.slice();`);
    t('...hers shot down by us (down c 6, by 1): "Bea\'s AI plane shot down!", no death, kill, feed line or flying change; her ship and design kept',
      X(`!booked && toast.includes("Bea's AI plane shot down!") && g6.dead && !P2.x.has(6) && !!P2.design && P2.ghost && !P2.ghost.dead`), X('[booked, toast]'));
    // their AI jet's gun fires for show while its part state says so (pv's 12th column), not on their gun key
    X(`var gun = g7.parts.find((p) => p.def.weapon && p.def.weapon.kind === 'gun'), s0 = Combat.S.shots.length;
      P2.gun = {}; g7.hiddenUntilSnap = false; emit({ t: 'pv', f: 2, list: [[gun.id, 0, 0, 0, 0, null, 0, 0, gun.def.weapon.ammo, 0, 0, 1]], c: 7 });
      for (let i = 0; i < 30; i++) Combat.step(1 / 120, Flight); var fired = Combat.S.shots.filter((s) => s.owner === g7).length;
      emit({ t: 'pv', f: 2, list: [[gun.id, 0, 0, 0, 0, null, 0, 0, gun.def.weapon.ammo, 0, 0, 0]], c: 7 }); Combat.S.shots = Combat.S.shots.filter((s) => s.owner !== g7);
      for (let i = 0; i < 30; i++) Combat.step(1 / 120, Flight); var quiet = Combat.S.shots.filter((s) => s.owner === g7).length;`);
    t('...her AI jet\'s gun fires for show while its part state says so (gunOn, pv\'s 12th column) and stops when it says not', X('gun && fired > 0 && quiet === 0'), X('[!!gun, fired, quiet]'));
    X(`MP.setSetting('aiAir', false); var offSet = MP.state.settings.aiAir === false && !MP.aiAir(); var g11 = spawnAI(11);
      MP.setSetting('aiAir', true); var back = MP.aiAir(), ph0 = MP.state.phase; MP.setSetting('aiAir', 'yes'); var junk = MP.state.settings.aiAir === true; MP.state.phase = ph0;
      var fleetSand = !MP.settingOk('budget', 300000, { game: 'air' }) && !MP.settingOk('budget', 300000, { game: 'ground' }) && MP.settingOk('budget', 300000, { game: 'naval' }) && !MP.settingOk('budget', 250000, { game: 'naval' });`);
    t('...the host turns the room\'s AI aircraft off (a sandbox: any time): a new AI spawn refused; on again; a junk value refused; the Fleet\'s $300k a naval battle\'s money only',
      X('offSet && !g11 && back && junk && fleetSand'), X('[offSet, !!g11, back, junk, fleetSand]'));
    // a peer whose ship went down (her design gone): her orphans' and LAST FLIGHT's spawns still come from her hangars
    X(`emit({ t: 'down', f: 2, by: 0, P: [ship.x, ship.y, ship.z], w: 0 }); var gone = !P2.design; emit({ t: 'despawn', f: 2, c: 7 }); var g7b = spawnAI(7);`);
    t('...her ship gone down (her design dropped): an AI jet of hers still comes from the hangars her ship had', X('gone && !!g7b'), X('[gone, !!g7b]'));
  }

  // ================================================================ 1b. [review mp-2] an enemy player's second craft beside our AI jet
  // Our CAP jet's snapshots go at the full rate (not MP_SNAP_FAR_MS) while another player's carrier plane (their extra,
  // c 1) dogfights it 300 m off, their ship 24 km away: mpSync counts the peers' second craft as well as their ships
  {
    const Q = G.load({ mp: true, combat: true, earth: false }), X = (c) => G.run(Q, c);
    X(ROOM); await X(`MP.host('sandbox', 'local')`); X(CV);
    X(`Net.send = function (m, to) { m.f = Net.me; (this.out = this.out || []).push([JSON.parse(JSON.stringify(m)), to]); };`);
    X(`MP.addPlayer(2, 'Bea'); __design = { name: 'Nimits', kind: 'ship', parts: templateRows(TEMPLATES.nimits), air: TEMPLATES.nimits.air }; MP.startFlight(false); flush(); var C = Flight.active;
      Carrier.order(Flight, C, 'cap'); go(40); var a4 = MP.extra.get(4).v;
      var ship = MP.vesselOf(mpSpawnRows(rowsOf('nimits'), 600), 'ship', 2); ship.placeOnSurface(EARTH, siteAngle(EARTH, BAY + 30000), VEHICLE_KINDS.ship.launchRot, 0, Math.PI);
      emit({ t: 'spawn', f: 2, name: 'Nimits', kind: 'ship', parts: rowsOf('nimits') }); emit(snapOf(ship, 2));
      var J = MP.vesselOf(mpSpawnRows(renum(rowsOf('fs35c'), 5000), 600), 'plane', 2);
      emit({ t: 'spawn', f: 2, name: 'FS-35C', kind: 'plane', parts: renum(rowsOf('fs35c'), 5000), c: 1, hg: 'hangarDeck' });
      var putJ = () => { J.x = a4.x + 300; J.y = a4.y; J.z = a4.z; J.q = a4.q; J.vx = a4.vx; J.vy = a4.vy; J.vz = a4.vz; J.com = a4.com; emit(snapOf(J, 2, 1)); emit(snapOf(ship, 2)); };
      putJ(); MP.beforeUpdate(0.016); Net.out = []; for (let i = 0; i < 120; i++) { if (i % 6 === 0) putJ(); frame(); }
      var far = MP.extra.get(4) && MP.extra.get(4).far, snaps = Net.out.filter(([m]) => m.t === 's' && m.c === 4).length, shipOff = Math.round(Math.hypot(MP.peers.get(2).ghost.x - a4.x, MP.peers.get(2).ghost.y - a4.y, MP.peers.get(2).ghost.z - a4.z));`);
    const r = JSON.parse(X('JSON.stringify([far, snaps, shipOff])'));
    t(`[review] an enemy player's carrier plane (their c 1) 300 m from our CAP jet, their ship ${(r[2] / 1000).toFixed(0)} km off: the jet streams at the full rate (${r[1]} snapshots in 2 s, not MP_SNAP_FAR_MS's 4)`, r[0] === false && r[1] >= 12 && r[2] > 20000, r);
  }

  // ================================================================ 2. two players: the host's Nimits and her CAP, the client watching
  {
    const mk = async (host) => {
      const Q = G.load({ mp: true, combat: true, earth: false }), X = (c) => G.run(Q, c);
      X(ROOM); X(`Net.send = function (m, to) { m.f = Net.me; (this.out = this.out || []).push([JSON.parse(JSON.stringify(m)), to]); };`); X(CV);
      if (host) await X(`MP.host('sandbox', 'local')`);
      else X(`Net.isHost = false; Net.me = 2; MP.begin();`);
      return X;
    };
    const A = await mk(true), B = await mk(false);
    const pump = () => {
      for (let k = 0; k < 4; k++) {
        const a = JSON.parse(A(`(() => { const o = Net.out || []; Net.out = []; return JSON.stringify(o); })()`));
        const b = JSON.parse(B(`(() => { const o = Net.out || []; Net.out = []; return JSON.stringify(o); })()`));
        if (!a.length && !b.length) return;
        for (const [m, to] of a) if (to == null || to === 2) { m.f = 1; B(`emit(${JSON.stringify(m)})`); }
        for (const [m, to] of b) if (to == null || to === 1) { m.f = 2; A(`emit(${JSON.stringify(m)})`); }
      }
    };
    const log = [];
    A(`var __log = []; var __s0 = Net.send; Net.send = function (m, to) { __s0.call(this, m, to); if (m.c !== undefined) { const o = JSON.parse(JSON.stringify(m)); delete o.f; __log.push(o); } }; // (as it leaves us: Net stamps the sender later)`);
    const go = (s) => { for (let i = 0, n = Math.round(s * 60); i < n; i++) { A('frame()'); B('frame()'); pump(); if (i % 30 === 0) { A('flush()'); B('flush()'); } } };
    A(`emit({ t: 'join', pid: 2, name: 'Bea' }); flush();`); pump();
    A(`__design = { name: 'Nimits', kind: 'ship', parts: templateRows(TEMPLATES.nimits), air: TEMPLATES.nimits.air }; MP.startFlight(false); flush(); var C = Flight.active;`);
    B(`__design = { name: 'Bird', kind: 'plane', parts: templateRows(TEMPLATES.mustang) }; MP.startFlight(false); flush();`);
    pump(); go(2);
    // the client's plane brought 2 km off her, 800 m up (in sight: her jets' snapshots at full rate)
    B(`(() => { const v = Flight.active, H = MP.peers.get(1).ghost; v.x = H.x; v.y = H.y; v.z = H.z; up(v, 800); const r = Math.hypot(v.x, v.y, v.z); v.x += 2000 * (v.z / r) || 0; v.vx = v.vy = v.vz = 0; v.landed = false; })()`);
    const ord = A(`JSON.stringify([Carrier.order(Flight, C, 'cap'), (Flight.log || []).slice(-1)[0]])`);
    go(40);
    const sp = JSON.parse(A(`JSON.stringify(__log.filter((m) => m.t === 'spawn').map((m) => [Object.keys(m).join(), m.c, m.kind, m.hg, m.parts.length]))`));
    const view = JSON.parse(B(`JSON.stringify((() => { const P = MP.peers.get(1), xs = P && P.x ? [...P.x.values()] : []; return xs.map((E) => [E.c, !!E.ghost, E.ghost && E.ghost.name, E.ghost && E.ghost.kind]); })())`));
    const near = JSON.parse(A(`JSON.stringify([...MP.extra.values()].map((E) => [E.c, E.v.x, E.v.y, E.v.z]))`)), seen = JSON.parse(B(`JSON.stringify([...MP.peers.get(1).x.values()].map((E) => E.ghost ? [E.c, E.ghost.x, E.ghost.y, E.ghost.z] : [E.c]))`));
    const off = near.map(([c, x, y, z]) => { const g = seen.find((s) => s[0] === c); return g && g.length > 1 ? Math.hypot(g[1] - x, g[2] - y, g[3] - z) : null; });
    t(`two players: the host's CAP order (${JSON.parse(ord)[1]}) launches two AI jets as her extras (spawn c 4 and 5, kind plane, hg hangarDeck after c, as a drone's bay)`,
      JSON.parse(ord)[0] === true && sp.length === 2 && sp.every((s) => s[0] === 't,name,kind,parts,c,hg' && s[2] === 'plane' && s[3] === 'hangarDeck') && sp.map((s) => s[1]).join() === '4,5', sp);
    t(`...the client sees them: "Hosty's AI plane" ×2, posed where they fly on the host's screen (${off.map((d) => (d == null ? '-' : d.toFixed(1))).join(', ')} m off)`,
      view.length === 2 && view.every((v) => v[1] && v[2] === "Hosty's AI plane" && v[3] === 'plane') && off.length === 2 && off.every((d) => d != null && d < 60), [view, off]);
    // the client hits one of them: it lands on the host's real jet, who knows who did it
    const hit = JSON.parse(B(`JSON.stringify((() => { const g = MP.ghostOf(1, 4), p = g.parts.find((q) => q.def.wing && !q.def.wing.control) || g.parts[1]; MP.sendHits(g, [[p, 40]], 'shot'); return [p.id]; })())`));
    pump();
    const hl = JSON.parse(A(`JSON.stringify((() => { const a = MP.extra.get(4).v, p = a.parts.find((q) => q.id === ${hit[0]}); return [p && p.hp, p && Combat.maxHp(p.def), a.lastHitBy && a.lastHitBy.remote]; })())`));
    t('...the client\'s hit on her AI jet (hit to:1, its part) lands on the host\'s real jet (its hp down), which knows who hit it', hl[0] != null && hl[0] < hl[1] && hl[2] === 2, hl);
    // [review mp-1] that hit is the jet's alone: the ship the host sails is not marked hit by them, so a later sinking by
    // flooding (Ship.doom with no by) credits nobody, never the player who scratched her CAP
    const hs = JSON.parse(A(`JSON.stringify([C.lastHitBy ? C.lastHitBy.remote || C.lastHitBy.name : null, Flight.active === C])`));
    t('...and the ship the host sails is not marked hit by them (her lastHitBy untouched: no credit for her loss to whoever scratched her CAP)', hs[0] == null && hs[1], hs);
    // shot down on the host's screen (its pilot out): down with c, nothing booked, gone (or falling) on the client's
    A(`var st0 = JSON.stringify(MP.state.players.map((p) => [p.deaths, p.kills, p.flying])), fd0 = MP.state.feed.length; var a4 = MP.extra.get(4).v; a4.lastHitBy = MP.peers.get(2).ghost; a4.lastHitAt = Flight.time; Combat.aiDown(a4, Flight);`);
    B(`UI.toasts = [];`);
    go(2);
    const dn = JSON.parse(A(`JSON.stringify([__log.filter((m) => m.t === 'down').map((m) => [Object.keys(m).join(), m.c, m.by]), JSON.stringify(MP.state.players.map((p) => [p.deaths, p.kills, p.flying])) === st0, MP.state.feed.length === fd0, MP.extra.has(4)])`));
    const bd = JSON.parse(B(`JSON.stringify([!MP.peers.get(1).x.has(4), (UI.toasts || []).slice(), MP.ghostOf(1, 5) && !MP.ghostOf(1, 5).dead])`));
    t('...her AI jet shot down: one down {c 4, by 2} goes out, last c; nothing booked (deaths, kills, flying, the feed); on the client it is gone (or falling), "Hosty\'s AI plane shot down!", her other jet flying on',
      dn[0].length === 1 && dn[0][0][1] === 4 && dn[0][0][2] === 2 && /,c$/.test(dn[0][0][0]) && dn[1] && dn[2] && !dn[3] && bd[0] && bd[1].includes("Hosty's AI plane shot down!") && bd[2], [dn, bd]);
    // a relief goes up (c 6): the most up at once held at CARRIER.MP_AI; the relay's load: messages a second from the host
    go(30);
    const rate = JSON.parse(A(`JSON.stringify((() => { const n0 = __log.length; for (let i = 0; i < 60; i++) frame(); const L = __log.slice(n0); const by = {}; for (const m of L) by[m.c] = (by[m.c] || 0) + 1; return [L.length, by, [...MP.extra.keys()]]; })())`));
    pump();
    t(`...a relief launched to keep two up (her extras now ${rate[2].join(', ')}); the room's load from her AI jets: ${rate[0]} messages a second (${Object.entries(rate[1]).map(([c, n]) => `c ${c}: ${n}`).join(', ')})`,
      rate[2].length === 2 && rate[2].includes(5) && rate[2].some((c) => c >= 6) && rate[0] > 0 && rate[0] < 60, rate);
    // her own plane off her deck (U): an extra c 1 (kind plane, hg), seen on the client as "Hosty's plane"; one at a time
    const own = JSON.parse(A(`JSON.stringify((() => { const n0 = __log.length; const ok = Carrier.key(Flight), a = Flight.active; const s = __log.slice(n0).filter((m) => m.t === 'spawn').map((m) => [Object.keys(m).join(), m.c, m.kind, m.hg]); return [ok, a.kind, !!a.carrier, s, a.craft]; })())`));
    go(1);
    const ownB = JSON.parse(B(`JSON.stringify([MP.ghostOf(1, 1) && MP.ghostOf(1, 1).name, MP.peers.get(1).ghost && MP.peers.get(1).ghost.kind])`));
    t('...the host takes her plane (U): her extra c 1 (kind plane, hg hangarDeck after c) while she streams on as the main craft; the client sees "Hosty\'s plane" beside her ghost',
      own[0] === true && own[1] === 'plane' && own[2] && own[3].length === 1 && own[3][0][0] === 't,name,kind,parts,c,hg' && own[3][0][1] === 1 && own[4] === 1 && ownB[0] === "Hosty's plane" && ownB[1] === 'ship', [own, ownB]);
    // back to her (U) and the room's AI aircraft turned off by the host: her CAP stood down, told once
    A(`Carrier.key(Flight); MP.setSetting('aiAir', false); Flight.log = [];`); go(1); pump();
    const st = JSON.parse(A(`JSON.stringify([!!(C.cvAI && C.cvAI.cap), (Flight.log || []).filter((m) => /off in this room/.test(m)).length, Carrier.order(Flight, C, 'cap')])`));
    const bset = B(`JSON.stringify([MP.state.settings.aiAir, MP.aiAir()])`);
    t('...the host turns AI aircraft off mid-sandbox: her CAP stood down ("AI aircraft are off in this room", once), a new order refused; the client\'s room says off too',
      !st[0] && st[1] >= 1 && st[2] === false && bset === '[false,false]', [st, bset]);
    const errs = [A(`JSON.stringify((Flight.log || []).filter((m) => /Error|undefined/.test(m)))`), B(`JSON.stringify((Flight.log || []).filter((m) => /Error|undefined/.test(m)))`)];
    t('...and nothing in either game\'s log reads as an error', errs.every((e) => e === '[]'), errs);
    log.length = 0;
  }
  // ================================================================ 3a. [rest] a kept plane's book-keeping (the host, a naval battle)
  {
    const Q = G.load({ mp: true, combat: true, earth: false }), X = (c) => G.run(Q, c);
    X(ROOM); await X(`MP.host('pvp', 'local', { game: 'naval' })`); X(CV);
    X(`MP.addPlayer(2, 'Bea'); MP.setSetting('test', false); __design = { name: 'Arley', kind: 'ship', parts: templateRows(TEMPLATES.arley) }; MP.startMatch(); flush(); __T += 200000; MP.tick(); flush();
      var bea = MP.player(2), team = bea.team, jet = renum(rowsOf('fs35c'), 5000), tk = () => MP.state.obj.tk[team];
      emit({ t: 'spawn', f: 2, name: 'Nimits', kind: 'ship', parts: rowsOf('nimits') }); var sFly = bea.flying;
      __T += 1000; emit({ t: 'spawn', f: 2, name: 'FS-35C', kind: 'plane', parts: jet, c: 1 }); // (her plane off her deck: her extra)
      var t0 = tk(); __T += 1000; emit({ t: 'down', f: 2, by: 0, P: [0, 0, 0] }); var shipPaid = t0 - tk(), d1 = bea.deaths;
      bea.sorties = 5; var slots0 = bea.slots || 0; bea.alive = false;
      __T += 200000; emit({ t: 'despawn', f: 2, c: 1 }); emit({ t: 'spawn', f: 2, name: 'FS-35C', kind: 'plane', parts: jet, kept: 1 }); // (200 s on the host's clock: a slow phone's 60 sim s, or the app put away a while: review kept-2)
      var kept = { flying: bea.flying, alive: bea.alive, sorties: bea.sorties, slots: (bea.slots || 0) === slots0, kind: MP.battleKind.get(2), ghost: MP.peers.get(2).design && MP.peers.get(2).design.kind };
      var t1 = tk(); emit({ t: 'down', f: 2, by: 0, P: [0, 0, 0] }); var jetPaid = t1 - tk(), d2 = bea.deaths, cost = designCost(partsFromDesign(templateRows(TEMPLATES.fs35c)));`);
    const k = JSON.parse(X(`JSON.stringify({ phase: MP.phase, sFly, shipPaid, d1, kept, jetPaid, d2, cost, want: GroundMode.death({ tk: [1e6, 1e6] }, 0, cost, true) })`));
    t(`a kept plane in a naval battle (host): her Nimits down costs ${k.shipPaid} tickets; her FS-35C, up off her before she went down, spawned kept 200 s of the host's clock later (within CARRIER.KEPT + 15) flies (alive again, no sortie (${k.kept.sorties} of 5) or lineup slot spent) and its own down costs ${k.jetPaid} tickets (an aircraft's: 1.5 × (30 + $${k.cost} / 2,500)), a death each`,
      k.phase === 'battle' && k.sFly && k.shipPaid > 0 && k.d1 === 1 && k.kept.flying && k.kept.alive && k.kept.sorties === 5 && k.kept.slots && k.kept.kind === 'plane' && k.kept.ghost === 'plane' && k.jetPaid > 0 && k.jetPaid !== k.shipPaid && k.d2 === 2, k);
    // forged or late: refused as kept (keptOk), priced as any spawn
    X(`emit({ t: 'spawn', f: 2, name: 'Nimits', kind: 'ship', parts: rowsOf('nimits') }); __T += 1000; emit({ t: 'spawn', f: 2, name: 'FS-35C', kind: 'plane', parts: jet, c: 2 }); __T += 1000; emit({ t: 'down', f: 2, by: 0, P: [0, 0, 0] });
      var ok = MP.keptOk(2, ['hangarDeck'], mpSpawnRows(jet, 600), 'plane'), big = MP.keptOk(2, ['hangarDeck'], mpSpawnRows(renum(rowsOf('jumbo'), 7000), 600), 'plane'), none = MP.keptOk(2, [], mpSpawnRows(jet, 600), 'plane'), asShip = MP.keptOk(2, ['hangarDeck'], mpSpawnRows(jet, 600), 'ship');
      var spent = MP.keptOk(2, ['hangarDeck'], mpSpawnRows(jet, 600), 'plane'); // (ok spent her plane's record: believed once)
      __T += 1000; emit({ t: 'spawn', f: 2, name: 'FS-35C', kind: 'plane', parts: jet, c: 3 });
      __T += (CARRIER.KEPT + 16) * 1000; var late = MP.keptOk(2, ['hangarDeck'], mpSpawnRows(jet, 600), 'plane');
      bea.sorties = 5; emit({ t: 'spawn', f: 2, name: 'FS-35C', kind: 'plane', parts: jet, kept: 1 }); var lateSpent = bea.sorties, fly = MP.keptOk(2, ['hangarDeck'], mpSpawnRows(jet, 600), 'plane');
      emit({ t: 'down', f: 2, by: 0, P: [0, 0, 0] }); emit({ t: 'spawn', f: 2, name: 'Arley', kind: 'ship', parts: rowsOf('arley') }); emit({ t: 'down', f: 2, by: 0, P: [0, 0, 0] }); bea.sorties = 5;
      emit({ t: 'spawn', f: 2, name: 'FS-35C', kind: 'plane', parts: jet, kept: 1 }); var fromArley = bea.sorties;`);
    const f = JSON.parse(X(`JSON.stringify({ ok, big, none, asShip, spent, late, lateSpent, fly, fromArley })`));
    t('...kept is believed only within CARRIER.KEPT (+15 s) of her down on the host\'s clock, once, for a plane that fits her Hangar Deck, from a player not flying: late, a second time, too big, no hangar, a ship or a destroyer\'s "plane" are priced as any spawn (a sortie spent)',
      f.ok && !f.spent && !f.big && !f.none && !f.asShip && !f.late && f.lateSpent === 4 && !f.fly && f.fromArley === 4, f);
    // (review kept-2) kept only for the very aircraft of hers that was up when she went down: none up, it lost (a down
    // with c), it put away before her down, a new one launched after it, or a bigger craft than it: priced as any spawn
    const fresh = (pre, post) => X(`(() => { emit({ t: 'down', f: 2, by: 0, P: [0, 0, 0] }); emit({ t: 'spawn', f: 2, name: 'Nimits', kind: 'ship', parts: rowsOf('nimits') }); __T += 1000; ${pre}; __T += 1000; emit({ t: 'down', f: 2, by: 0, P: [0, 0, 0] }); __T += 5000; ${post};
      bea.sorties = 5; emit({ t: 'despawn', f: 2, c: 1 }); emit({ t: 'spawn', f: 2, name: 'FS-35C', kind: 'plane', parts: jet, kept: 1 }); return bea.sorties; })()`);
    const up = `emit({ t: 'spawn', f: 2, name: 'FS-35C', kind: 'plane', parts: jet, c: 1 })`;
    const g = { honest: fresh(up, ''), noneUp: fresh('', ''), lost: fresh(up, `emit({ t: 'down', f: 2, c: 1, by: 0, P: [0, 0, 0] })`), putAway: fresh(`${up}; __T += 500; emit({ t: 'despawn', f: 2, c: 1 })`, ''),
      afterDown: fresh('', up), silent: fresh(up, `__T += 20000; MP.peers.get(2).x.clear()`), bigger: fresh(`emit({ t: 'spawn', f: 2, name: 'Bird', kind: 'plane', parts: renum(rowsOf('mustang'), 9000), c: 1 })`, '') };
    t('...and only for her aircraft that was up when she went down: honest (and after its ghost went silent) kept; none up, it lost, put away before her down, launched after it or a bigger craft than it was are priced as any spawn',
      g.honest === 5 && g.silent === 5 && g.noneUp === 4 && g.lost === 4 && g.putAway === 4 && g.afterDown === 4 && g.bigger === 4, g);
  }

  // ================================================================ 3b. [rest] two players: the host's carrier sunk, her plane kept
  {
    const mk = async (host) => {
      const Q = G.load({ mp: true, combat: true, earth: false }), X = (c) => G.run(Q, c);
      X(ROOM); X(`Net.send = function (m, to) { m.f = Net.me; (this.out = this.out || []).push([JSON.parse(JSON.stringify(m)), to]); };`); X(CV);
      if (host) await X(`MP.host('sandbox', 'local')`);
      else X(`Net.isHost = false; Net.me = 2; MP.begin();`);
      return X;
    };
    const A = await mk(true), B = await mk(false);
    const pump = () => {
      for (let k = 0; k < 4; k++) {
        const a = JSON.parse(A(`(() => { const o = Net.out || []; Net.out = []; return JSON.stringify(o); })()`));
        const b = JSON.parse(B(`(() => { const o = Net.out || []; Net.out = []; return JSON.stringify(o); })()`));
        if (!a.length && !b.length) return;
        for (const [m, to] of a) if (to == null || to === 2) { m.f = 1; B(`emit(${JSON.stringify(m)})`); }
        for (const [m, to] of b) if (to == null || to === 1) { m.f = 2; A(`emit(${JSON.stringify(m)})`); }
      }
    };
    const go = (s) => { for (let i = 0, n = Math.round(s * 60); i < n; i++) { A('frame()'); B('frame()'); pump(); if (i % 30 === 0) { A('flush()'); B('flush()'); } } };
    A(`var __log = []; var __s0 = Net.send; Net.send = function (m, to) { __s0.call(this, m, to); if (m.t !== 's' && m.t !== 'pv' && m.t !== 'hp') { const o = JSON.parse(JSON.stringify(m)); delete o.f; if (o.parts) o.parts = o.parts.length; __log.push(o); } };`);
    A(`emit({ t: 'join', pid: 2, name: 'Bea' }); flush();`); pump();
    A(`__design = { name: 'Nimits', kind: 'ship', parts: templateRows(TEMPLATES.nimits), air: TEMPLATES.nimits.air }; MP.startFlight(false); flush(); var C = Flight.active;`);
    B(`__design = { name: 'Bird', kind: 'plane', parts: templateRows(TEMPLATES.mustang) }; MP.startFlight(false); flush();`);
    pump(); go(2);
    A(`Carrier.key(Flight); var a = Flight.active;`); go(1); A(`a.throttle = 1; Flight.catapult.state = 'shot'; Carrier.fired(Flight, Flight.catapult);`); go(0.5);
    // (this harness has no catapult stroke, Flight.catapultStep: off her deck by hand, 3 km ahead of her and 300 m up)
    A(`Flight.catapult.state = 'done'; (() => { const f = C.axis(C.sh.ax.x, C.sh.ax.y, 0); a.x = C.x + f.x * 3000; a.y = C.y + f.y * 3000; a.z = C.z + f.z * 3000; up(a, 300); a.vx = C.vx + f.x * 90; a.vy = C.vy + f.y * 90; a.vz = C.vz + f.z * 90; a.landed = false; a.q = C.q; })();`); go(3);
    A(`var n0 = __log.length, me = MP.player(1), d0 = me.deaths; Ship.doom(C, Flight, 'sunk', null);`); go(1);
    const lf = JSON.parse(A(`JSON.stringify({ down: Flight.carrierDown === C, active: Flight.active === a, craft: a.craft, flying: me.flying, deaths: me.deaths - d0, msgs: __log.slice(n0).map((m) => m.t + (m.c != null ? ':' + m.c : '') + (m.sea ? ':sea' : '')) })`));
    // down safe 3 km off her (stopped on the ground, as safe() reads it)
    A(`var n1 = __log.length; a.landed = true; a.vx = a.vy = a.vz = 0; a.av = v3(); Carrier.frame(Flight, 0);`);
    const kp = JSON.parse(A(`JSON.stringify({ carrier: !!a.carrier, cd: !!Flight.carrierDown, craft: a.craft || 0, extra: MP.extra.size, main: MP.main() === a, mainDown: MP.mainDown, flying: me.flying, msgs: __log.slice(n1).map((m) => [m.t, m.c, m.kept, m.kind, Object.keys(m).join()]), safe: (Flight.log || []).some((x) => /Down safe/.test(x)), her: { dead: !!C.dead, listed: Flight.vessels.includes(C), wreck: MP.wrecks.some((w) => w.v === C), sea: !!C.sea } })`));
    A(`a.landed = false;`); go(2);
    const bv = JSON.parse(B(`JSON.stringify((() => { const P = MP.peers.get(1), g = P.ghost; return { kind: g && g.kind, name: g && g.name, x: P.x ? [...P.x.keys()] : [], sink: !!P.sink, ok: !!g && Math.hypot(g.x - 0, 0) >= 0 }; })())`));
    // its loss: a down with no c, booked as any craft's
    A(`var n2 = __log.length; Flight.onDestroyed();`); go(1);
    const ls = JSON.parse(A(`JSON.stringify({ msgs: __log.slice(n2).filter((m) => m.t === 'down').map((m) => Object.keys(m).join()), deaths: me.deaths - d0, flying: me.flying })`));
    t(`a kept plane in a room (two players, sandbox): the host's Nimits sunk under her FS-35C (${lf.msgs.join(', ')}): its LAST FLIGHT, the plane still her extra c ${lf.craft}, her down booked (a death)`,
      lf.down && lf.active && lf.craft === 1 && lf.msgs.includes('down:sea') && !lf.flying && lf.deaths === 1, lf);
    t(`...down safe 3 km off her: "Down safe", the plane is the host's main craft (despawn c 1, then spawn kept: ${JSON.stringify(kp.msgs.map((m) => m[4]))}), flying again in the room`,
      kp.safe && !kp.carrier && !kp.cd && !kp.craft && kp.extra === 0 && kp.main && !kp.mainDown && kp.flying && kp.msgs.length >= 2 && kp.msgs[0][0] === 'despawn' && kp.msgs[0][1] === 1 && kp.msgs.some((m) => m[0] === 'spawn' && m[2] === 1 && m[1] == null && m[3] === 'plane' && m[4] === 't,name,kind,parts,kept'), kp);
    t('...(review kept-3) on the host\'s own screen she goes under too, as on the client\'s (no wreck of hers there for nobody else: not listed, not a room wreck)', kp.her.dead && !kp.her.listed && !kp.her.wreck, kp.her);
    // her last snapshot already said wreck (sk 2: a wreck on every screen): a room's wreck here too, as at a respawn
    const wk = JSON.parse(A(`JSON.stringify((() => { const g = MP.vesselOf(rowsOf('arley'), 'ship', Net.me); if (!g) return null; g.x = a.x; g.y = a.y; g.z = a.z; Flight.vessels.push(g); MP.seaSink = { v: g, t: 0, done: true, kept: false }; MP.keptShip(); MP.seaSink = null;
      return { wreck: MP.wrecks.some((w) => w.v === g), dead: !!g.dead, again: (MP.seaSink = { v: g, t: 0, done: true, kept: true }, MP.keptShip(), MP.wrecks.filter((w) => w.v === g).length) }; })())`));
    t('...and kept after her last snapshot said wreck: a room\'s wreck on the owner\'s screen as on everyone else\'s, once', !!wk && wk.wreck && !wk.dead && wk.again === 1, wk);
    t(`...the client: her ghost gone under, the host's main ghost now the plane ("${bv.name}", ${bv.kind}), no second craft of theirs left`, bv.kind === 'plane' && !bv.sink && bv.x.length === 0, bv);
    t('...its loss later: one down with no c (a main craft\'s), a second death booked, not flying', ls.msgs.length === 1 && !/,c$/.test(ls.msgs[0]) && ls.deaths === 2 && !ls.flying, ls);
  }
};
