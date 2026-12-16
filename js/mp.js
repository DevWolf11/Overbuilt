'use strict';
// Multiplayer: the session, the match and the shared world.
// One player hosts (their browser is the room, see net.js); the host's copy of the session `state` is the
// truth and goes out to everyone on every change. Each player flies their own craft and sends snapshots of it;
// everyone else shows it as a "remote" Vessel (remote = the owner's player id) posed from those snapshots and
// never stepped by the physics. Hits are decided by the shooter, against the craft as the shooter saw it:
// rounds and blasts that reach someone else's craft become a `hit` message (part ids and damage) that its
// owner applies. Explosions are also sent (`boom`) so everyone sees them.
//
// Modes: 'sandbox' (free play, up to 5) and 'pvp' (1v1, 2v2, 3v3 or free-for-all: lobby -> build ->
// [test -> polish] -> battle -> results).

const MP_FORMATS = { '1v1': { teams: 2, n: 2 }, '2v2': { teams: 2, n: 4 }, '3v3': { teams: 2, n: 6 }, ffa: { teams: 0, n: 6 } };
const MP_DEFAULTS = { format: '1v1', build: 180, test: true, polish: 120, budget: 75000, carriers: true, ff: false, tod: 'day', limit: 900 }; // (cap: the part limit, on unless set false)
const MP_CARRIER = { bonus: 1.3, span: 13, length: 16, mass: 12000 }; // more money, but the craft has to fit the deck and the catapult
const MP_KINDS_PVP = ['plane', 'heli', 'car'];
const MP_SNAP_MS = 1000 / 15, MP_PV_MS = 200, MP_HP_MS = 500;
const MP_SNAP_DRONE_MS = 100; // (the big update: a second craft's snapshots, a drone from a tank's bay, 10 a second)
const MP_MAX_PARTS = 600; // the most parts a craft in the shared world may have with the room's part limit on (bigger spawns are ignored)
// The part limit off (settings.cap false, the host's choice, in a sandbox at any time): a craft as big as one spawn
// message carries, MP_SPAWN_CHARS of JSON (the host passes on nothing past NET_MAX_BYTES), about 5,000 parts.
// MP_NET_PARTS only turns a forged list away sooner.
const MP_SPAWN_CHARS = 250000, MP_NET_PARTS = 20000;
const MP_TEAM_NAMES = ['Faroes', 'Shetland'];
// Where players start. Bases use EARTH.airfields (and the space centre's own runway); carriers EARTH.carriers.
const MP_SPAWNS = [
  { id: 'faroes', name: 'Faroes', kind: 'base', team: 0, desc: 'The space centre’s runway. Your team’s home field.' },
  { id: 'shetland', name: 'Shetland', kind: 'base', team: 1, airfield: 'shetland', desc: 'Sumburgh airfield at the south tip of Shetland.' },
  { id: 'scotland', name: 'Scotland', kind: 'base', team: -1, airfield: 'scotland', desc: 'Wick airfield on the north coast of Scotland.' },
  { id: 'carrierA', name: 'Carrier West', kind: 'carrier', team: 0, carrier: 'west', desc: 'Catapult launch from the sea west of the Faroes.' },
  { id: 'carrierB', name: 'Carrier East', kind: 'carrier', team: 1, carrier: 'east', desc: 'Catapult launch from the North Sea, east of Shetland.' },
  { id: 'carrierC', name: 'Carrier South', kind: 'carrier', team: -1, carrier: 'south', desc: 'Catapult launch off the coast of Scotland.' },
];
// Ground battles (the ground update) are a game of their own inside 'pvp': settings.game 'ground'. An air battle
// carries none of these settings (no `game` means air), so it is exactly what it was. The arena isn't chosen: the
// host's map decides it (GroundMode.pick). Each team starts on its pad (a spawn of kind 'pad': no money bonus, no
// size limits); aircraft, with air support on, join at respawn.
const MP_ARMS = { gun: 'guns', agun: 'guns', rocket: 'rockets', missile: 'missiles', bomb: 'bombs', warhead: 'a warhead' }; // (an aircraft's weapons, as the respawn list says them)
const MP_GROUND = { game: 'ground', tickets: 600, respawn: 'free', air: false, aim: 'arcade', arena: 'highland' };
const MP_PADS = [
  { id: 'pad0', name: 'North pad', kind: 'pad', team: 0, desc: 'Your team’s start, at the north end of the battlefield.' },
  { id: 'pad1', name: 'South pad', kind: 'pad', team: 1, desc: 'Your team’s start, at the south end of the battlefield.' },
];
// [WP11] (the ships update) Naval battles: a game of their own inside 'pvp' too, settings.game 'naval', fought over three
// zones at sea in the Shetland Sound (space.js EARTH.arenas.sound) by ships (aircraft at a respawn with air support on),
// with the ground battle's rules (gmode.js: tickets, zones, respawns, the lineup); MP.ground stays false in one (Highland
// Ridge's props and the ground update's gates stay shut), MP.naval is true, and MP.zoned is either. settings.sea: the
// room's sea state ('calm' | 'moderate' | 'rough'; none: moderate), everyone's (a sandbox room's too).
const MP_NAVAL = { game: 'naval', tickets: 600, respawn: 'free', air: false, aim: 'arcade', arena: 'sound', sea: 'moderate' };
const MP_SEA_PADS = [
  { id: 'sea0', name: 'West', kind: 'pad', team: 0, desc: 'Your team’s start, at the west end of the Sound.' },
  { id: 'sea1', name: 'East', kind: 'pad', team: 1, desc: 'Your team’s start, at the east end of the Sound.' },
];
const MP_SEA_MS = 180000; // (our doomed ship's snapshots go on while she goes down: until she is gone or a wreck, 3 minutes at most)
const MP_MKILL = 10; // (a peer's mkill messages believed a second at most)
// [WP11] how near a missile one of a player's craft must be to have killed it (an mkill, MP.onMkill): 3 km with a
// close-in gun aboard (its reach and the lag), a vertical launcher's SAMs' reach (+1 km) with one that shoots missiles,
// 0 with neither (no point defence: it can't have)
function mpPdReach(g) {
  let r = g && g.ciws && g.ciws.some((p) => !p.broken) ? 3000 : 0;
  if (g) for (const p of g.parts) { const w = p.def.weapon; if (w && w.vls && w.missiles && !p.broken) r = Math.max(r, (w.range || 0) + 1000); }
  return r;
}
const MP_HULL_MS = 500; // (a ship's holes and fires to everyone, when they change: twice a second at most)
// What the host may set in the lobby, and to what (anything else is refused)
const MP_SET_OK = {
  format: (v, st) => hasOwn(MP_FORMATS, v) && !((st.game === 'ground' || st.game === 'naval') && v === 'ffa'), budget: (v, st) => [45000, 75000, 120000].includes(v) || (v === 300000 && st.game === 'naval'), build: [120, 180, 300], // ([C5] $300k: a naval battle's Fleet, the carriers)
  test: [true, false], carriers: [true, false], ff: [true, false], tod: ['day', 'dusk', 'night'], limit: [600, 900, 1500], cap: [true, false],
  game: ['air', 'ground', 'naval'], tickets: [400, 600, 900], respawn: ['free', 'lineup'], air: [true, false], aim: ['arcade', 'realistic'],
  sea: ['calm', 'moderate', 'rough'], // [WP11]
  aiAir: [true, false], // [C5] (the carriers' AI aircraft in this room: unset, a sandbox's on and a battle's off, MP.aiAir)
};
const MP_WRECKS = 8, MP_WRECK_MS = 300000, MP_SINK_MS = 6000; // the most wrecks standing on the field, how long each stays (from its `down`), the last ms of it sinking into the ground
const MP_SEA_WRECK = 30; // ([WP11] m a sunk ship's last snapshot may put her wreck from where her ghost was going down)
const MP_WRECK_AGL = 10; // (a knocked-out ground vehicle higher than this off the ground leaves no wreck: none hangs in the air)
const mpAir = (kind) => kind === 'plane' || kind === 'heli' || kind === 'drone';
// The craft index of a message (the big update's drones): 0 for a player's main craft (no `c`: every message of one
// craft is as it was), 1-3 for a second one (a drone from their tank's bay); -1 for anything else, which is refused
// (NaN, 0.5, '1', 4, 1e9, {}, null)
// ([C5] the carriers: 1-3 also their own plane or helicopter off their carrier's deck, one at a time with a drone; 4-11 their
// carrier's AI aircraft, at most CARRIER.MP_AI up at once: MP_XAI)
const MP_XAI = [4, 11];
const mpC = (m) => (m.c === undefined ? 0 : Number.isInteger(m.c) && m.c >= 1 && m.c <= MP_XAI[1] ? m.c : -1);
const MP_SNAP_FAR_MS = 500; // ([C5] an AI aircraft of ours with no other player's craft within 20 km: two snapshots a second)
// living troops on board (a hull's built-in bay and placed troop bays, while they're whole), at most 12
function mpTroops(v) {
  let n = 0;
  for (const p of v.parts) {
    const d = p.def;
    if (d.troops && !p.broken && !(p.hp <= 0)) n += d.troops;
    if (d.mods) for (let i = 0; i < d.mods.length; i++) if (d.mods[i].k === 'troops' && !p.broken && !(p.mods && p.mods[i] <= 0)) n += d.mods[i].troops || 0;
  }
  return Math.min(12, n);
}
// (e, z) of a point near Earth (sim), as the arenas give them
const mpLoc = {};
function mpEZ(x, y, z, out) {
  Terrain.locate(EARTH, x, y, z, mpLoc);
  out.e = wrapAngle(EARTH.padAngle - mpLoc.a) * EARTH.radius; out.z = mpLoc.z;
  return out;
}

// Checks for what other players send (a broken or hostile peer must not be able to break our game).
const mpNums = (a, n) => Array.isArray(a) && a.length === n && a.every(Number.isFinite);
const mpBody = (id) => (typeof id === 'string' && hasOwn(BODY_BY_ID, id) && BODY_BY_ID[id]) || null;
// A peer's spawn rows rebuilt clean, [id, type, x, y, rot, flip, z, att, skin, mm?]: unique ids, known parts, depth and
// paint as the builder allows them, att another id of the same craft (0: none) and never in a loop, skin 0 for
// the part's own look, mm an armoured part's thickness as the builder allows it (left off when it has none). Anything
// else in a row is dropped. null: not a craft we take (max: the room's part limit, MP.maxParts()).
function mpSpawnRows(list, max = MP_MAX_PARTS) {
  if (!Array.isArray(list) || list.length > max) return null;
  const rows = [], links = [], seen = new Set();
  for (const r of list) {
    if (!Array.isArray(r) || !Number.isSafeInteger(r[0]) || r[0] <= 0 || seen.has(r[0]) || typeof r[1] !== 'string' || !hasOwn(PARTS, r[1]) || !Number.isFinite(r[2]) || !Number.isFinite(r[3])) continue;
    const def = PARTS[r[1]];
    seen.add(r[0]);
    const row = [r[0], r[1], clamp(r[2], -500, 500), clamp(r[3], -500, 500), (r[4] | 0) & 3, r[5] ? 1 : 0, cleanZ(r[6], def), 0, cleanSkin(r[8], def) || 0], mm = cleanMm(r[9], def);
    if (mm != null) row.push(mm);
    rows.push(row);
    links.push(r[7]);
  }
  const ps = rows.map((q, i) => ({ id: q[0], att: Number.isSafeInteger(links[i]) && seen.has(links[i]) ? links[i] : null }));
  cleanAtt(ps); // (self links and loops)
  ps.forEach((p, i) => { rows[i][7] = p.att || 0; });
  return rows;
}

// The JSON a design's parts take in a spawn message (as startFlight writes its rows), to know before flying that it
// can be sent: only asked of a craft past MP_MAX_PARTS, with the part limit off.
function mpSpawnChars(parts) {
  let n = 0;
  for (const p of parts) n += JSON.stringify([p.id, p.type, +(+p.x || 0).toFixed(3), +(+p.y || 0).toFixed(3), p.rot || 0, p.flip ? 1 : 0, +partZ(p).toFixed(3), p.att || 0, p.skin || 0]).length + 1 + (p.mm != null ? String(p.mm).length + 1 : 0);
  return n + 60; // (the message around them)
}

const MP = {
  active: false,
  state: null,
  peers: new Map(),    // pid -> { ghost, snap, design, gun: {}, lastSeen }
  myDesign: null,      // the design this player fights with (Builder.serialize format)
  spawnId: null,
  rwr: new Map(),      // pid -> time their radar lock on us was last reported
  missiles: new Map(), // our missiles in flight: shot -> id
  nextMissile: 1,
  // (ground battles)
  wrecks: [],          // knocked-out hulks left on the field: { v, pid, t (ms), bits (a tossed turret) }, the oldest first
  hulk: null,          // ours, from its `down` until we respawn (one of the wrecks from its down): { v, bits }
  battleCost: new Map(), // host: pid -> what the craft they last spawned cost (priced here from its spawn rows)
  battleKind: new Map(), // host: pid -> its kind
  spots: new Map(),    // pid -> { t (ms), man } when a teammate (or we, by hand) last spotted that enemy
  pings: [],           // map pings from the team: { e, z, by, t }
  lineup: [null, null, null], // Lineup of 3: the designs for slots 2 and 3 (slot 1 is the one built)
  // (the big update's drones) our second craft in the room: c -> { v, c, msg, sent, lastParts }; at most one at a time
  extra: new Map(),
  nextC: 1,            // the craft index the next launch takes (1 -> 2 -> 3 -> 1)
  nextAI: 4,           // [C5] the craft index our carrier's next AI aircraft takes (4 -> ... -> 11 -> 4, a free one)
  mainDown: false,     // our main craft's down is told (a tank knocked out under its flown drone: announceDown)

  get live() { return this.active && !!this.state; },
  get isHost() { return Net.isHost; },
  get me() { return this.state ? this.state.players.find((p) => p.pid === Net.me) : null; },
  get pvp() { return !!this.state && this.state.mode === 'pvp'; },
  // a ground battle (settings.game 'ground'); every new branch in an air battle's way checks this first
  get ground() { return !!this.state && this.state.mode === 'pvp' && this.state.settings.game === 'ground'; },
  // [WP11] a naval battle (settings.game 'naval': the Sound); and a battle over zones with tickets, ground or naval
  get naval() { return !!this.state && this.state.mode === 'pvp' && this.state.settings.game === 'naval'; },
  get zoned() { return this.ground || this.naval; },
  // Is this client stuck in the 2D view (no WebGL)? A ground battle can't be seen there: the 2D view is a side cut
  // through the launch site, far from Highland Ridge. (Retro 2D flight, a silly setting, is off in any battle.)
  no3D() { return typeof Render3D !== 'undefined' && (!Render3D.supported || !!Render3D.failed); },
  get phase() { return this.state ? this.state.phase : null; },
  // the local craft is in the shared world (sandbox flights, PvP battle)
  get shared() { return this.live && Flight.running && !!Flight.mp && !Flight.mp.solo; },
  player(pid) { return this.state ? this.state.players.find((p) => p.pid === pid) : null; },
  nameOf(pid) { const p = this.player(pid); return p ? p.name : Net.names.get(pid) || `Player ${pid}`; },
  teamOf(pid) { const p = this.player(pid); return p ? p.team : -1; },
  ffa() { return this.pvp && this.state.format === 'ffa'; },
  // can a player hurt another? (sandbox: anyone; team battles: enemies, or friends with friendly fire on)
  hostile(a, b) {
    if (!this.state || a === b) return false;
    if (!this.pvp || this.ffa()) return true;
    return this.teamOf(a) !== this.teamOf(b) || !!this.state.settings.ff;
  },
  enemy(a, b) { return !!this.state && a !== b && (!this.pvp || this.ffa() || this.teamOf(a) !== this.teamOf(b)); },

  // ------------------------------------------------------------------ session
  myName() { return (store.get('rss.mp.name', '') || '').trim() || 'Player'; },
  async host(mode, transport, settings) { // (settings: over the defaults, e.g. { game: 'ground' }; each as setSetting allows it)
    const name = this.myName();
    await Net.host({ transport, name, maxPlayers: mode === 'sandbox' ? 5 : 6 });
    this.begin();
    const st = { ...MP_DEFAULTS };
    if (mode === 'pvp' && settings && settings.game === 'ground') this.groundSettings(st);
    if (mode === 'pvp' && settings && settings.game === 'naval') this.navalSettings(st); // [WP11]
    if (settings) for (const k of Object.keys(settings)) if (k !== 'game' && this.settingOk(k, settings[k], st)) st[k] = settings[k];
    this.state = {
      mode, phase: mode === 'sandbox' ? 'free' : 'lobby', ends: 0, endsLen: 0, round: 0, result: null,
      settings: st, players: [], feed: [],
      t0: this.timeOfDay('day'), t0At: Net.hostNow(), // the sandbox's shared clock (sun and clouds)
    };
    this.addPlayer(1, name);
    this.push();
    return Net.code;
  },
  async join(code, transport, status) {
    await Net.join(code, { transport, name: this.myName(), status });
    this.begin();
    // the host's `state` follows the welcome
    return new Promise((resolve) => {
      const t0 = performance.now();
      const wait = () => { if (this.state || performance.now() - t0 > 8000 || !this.active) resolve(); else setTimeout(wait, 50); };
      wait();
    });
  },
  begin() {
    this.active = true;
    this.awake(true);
    this.state = null;
    this.peers.clear(); this.rwr.clear(); this.missiles.clear(); this.extra.clear(); this.mainDown = false;
    this.wrecks = []; this.battleCost.clear(); this.battleKind.clear(); this.spots.clear(); this.pings.length = 0;
    this.myDesign = null; this.spawnId = null; this.feedSeen = 0; this.seenPhase = null; this.seenRound = null; this.seenEpoch = null; this.crushRate = new Map();
    this.torps = new Map(); this.seaSink = null; this.mkillAt = new Map(); this.nextTorp = 1; // [WP11]
    this.downAt = null; // [rest] (the host's: when each player's craft went down, keptOk)
    this.ownClock(); // [WP11] (the sea clock: the host's from its first snapshot that carries one)
    if (typeof Props !== 'undefined') { Props.reset(); Props.sync(true); } // (the room's props: everything stood up, and what falls is shared)
    this.borrow();
    if (!this.bound) this.bind();
    clearInterval(this.tickTimer);
    this.tickTimer = setInterval(() => this.tick(), 250); // keeps running in a background tab
  },
  // Leave the room (or it closed under us).
  end(reason) {
    if (!this.active) return;
    this.active = false;
    this.awake(false);
    clearInterval(this.tickTimer);
    Net.leave();
    if (typeof Props !== 'undefined') Props.sync(false);
    this.dropAllGhosts();
    if (this.wrecks.length) this.clearWrecks();
    this.extra.clear(); this.mainDown = false;
    this.state = null;
    Builder.mp = null;
    this.giveBack();
    this.ownClock(); this.ownSea(); // [WP11] (our own sea again, if the room's had replaced it)
    if (App.scene === 'flight') { Flight.stop(); Flight.mp = null; }
    UI.closeModal();
    MPUI.hide();
    App.toHome();
    if (reason) UI.toast(reason, 'warn');
  },
  // A room borrows the builder: builds in a match use the battle's money (Budget, util.js: none until a budget is set)
  // and never touch the player's saved blueprint (borrowed holds it, and Builder.save holds off while it is set).
  borrow() {
    if (this.borrowed) return;
    this.borrowed = { design: store.get('rss.design', null) };
    Budget.funds = null;
  },
  giveBack() {
    const s = this.borrowed;
    if (!s) return;
    Budget.funds = null;
    this.borrowed = null;
    store.set('rss.design', s.design);
    Builder.savedAs = null;
    if (s.design && s.design.parts && s.design.parts.length) {
      Builder.loadDesign(s.design);
      const e = s.design.savedAs && Builder.designs().find((x) => x.name === s.design.savedAs);
      if (e) Builder.markSaved(e);
    } else Builder.loadTemplate('hopper');
    Builder.buildPalette();
  },
  // the builder's money in a match: the budget for the chosen spawn, or none (null: a sandbox room)
  setMoney(budget) {
    if (!this.borrowed) return;
    Budget.funds = budget == null ? null : budget;
  },

  // Keep the screen on while in a room: a sleeping phone can't let friends in, and drops out of the room.
  // (The browser lets go of the lock when the game goes out of sight; it's taken again on the way back.)
  awake(on) {
    this.wantAwake = on;
    if (!on) { if (this.wakeLock) { this.wakeLock.release().catch(() => {}); this.wakeLock = null; } return; }
    if (this.wakeLock || !navigator.wakeLock || document.hidden) return;
    navigator.wakeLock.request('screen').then((l) => {
      if (!this.wantAwake || this.wakeLock) { l.release().catch(() => {}); return; }
      this.wakeLock = l;
      l.addEventListener('release', () => { if (this.wakeLock === l) this.wakeLock = null; });
    }).catch(() => {});
  },
  bind() {
    this.bound = true;
    document.addEventListener('visibilitychange', () => { if (!document.hidden && this.wantAwake) this.awake(true); });
    Net.on('state', (m) => { if (!Net.isHost && m.f === 1) this.applyState(m.s); });
    Net.on('join', (m) => { if (Net.isHost && this.state) { this.addPlayer(m.pid, m.name); this.feed(`${m.name} joined`); this.push(); this.sendFallen(m.pid); this.sendWrecks(m.pid); } });
    Net.on('leave', (m) => this.onLeave(m.pid));
    Net.on('closed', (m) => this.end(m.reason || 'The room closed'));
    Net.on('warn', (m) => { UI.toast(m.text, m.ok ? '' : 'warn'); if (this.state) MPUI.refresh(); }); // (the room card says when joining is paused: Net.offline)
    Net.on('set', (m) => { if (Net.isHost) this.applySet(m.f, m.k, m.v); });
    Net.on('chat', (m) => MPUI.chat(m.f, m.text));
    // the shared world
    Net.on('spawn', (m) => this.onSpawn(m));
    Net.on('despawn', (m) => { if (m.c !== undefined) { const c = mpC(m); if (c > 0) { this.airLeft(m.f, c); this.dropExtraGhost(m.f, c); } return; } this.dropGhost(m.f, false); this.peer(m.f).design = null; }); // (c: their drone docked)
    Net.on('s', (m) => this.onSnap(m));
    Net.on('want', (m) => { const c = mpC(m); if (c >= 0) this.resendSpawn(m.f, c); }); // someone sees our craft (c: our drone) but missed its spawn (joined later)
    Net.on('pv', (m) => this.onPartVis(m));
    Net.on('parts', (m) => this.onParts(m));
    Net.on('hp', (m) => this.onHp(m));
    Net.on('hull', (m) => { const P = this.peers.get(m.f); if (P && P.ghost && m.c === undefined && typeof Ship !== 'undefined') Ship.unhull(P.ghost, m); }); // [WP11] (a ship's holes and fires, on her ghost)
    Net.on('down', (m) => this.onDown(m));
    Net.on('gun', (m) => { const P = this.peers.get(m.f); if (P) P.gun[m.k] = !!m.on; });
    Net.on('hit', (m) => this.onHit(m));
    Net.on('boom', (m) => this.onBoom(m));
    Net.on('shot', (m) => { const P = this.peers.get(m.f), c = mpC(m), g = c > 0 ? this.ghostOf(m.f, c) : c ? null : P && P.ghost; if (P && g && Flight.running) { if (m.k === 'stor') { if (!c && typeof Ship !== 'undefined') Ship.netTorp(g, m, Flight); return; } if (m.k === 'shell' && !c) P.firedAt = performance.now(); Combat.netShot(g, m); } }); // (a main gun's flash gives it away: spotted; c: their drone's; [WP11] stor: a ship's torpedo, a copy for show)
    Net.on('msl', (m) => this.onMissile(m));
    Net.on('mp', (m) => Combat.netMissileUpdate(m.f, m.id, m, m.tg === Net.me && this.hostile(m.f, Net.me) ? this.mine(m.tc) : null)); // (tc: after our drone)
    Net.on('mx', (m) => Combat.netMissileEnd(m.f, m.id));
    Net.on('mkill', (m) => this.onMkill(m)); // [WP11] (their close-in gun or SAM killed our missile)
    Net.on('cm', (m) => { const P = this.peers.get(m.f), c = mpC(m), g = c > 0 ? this.ghostOf(m.f, c) : c ? null : P && P.ghost; if (P && g && Flight.running) { if (m.nz !== undefined) { if (!c && typeof Ship !== 'undefined') Ship.netNoise(g, m, Flight); return; } Combat.netFlares(g, m); } }); // (c: from their drone; [WP11] nz: a ship's torpedo noisemaker)
    Net.on('lock', (m) => { if (m.on) this.rwr.set(m.f, performance.now()); else this.rwr.delete(m.f); });
    Net.on('rdr', (m) => { const P = this.peers.get(m.f); if (P && (m.on === 0 || m.on === 1)) P.radarOff = m.on === 0; }); // (their radar off: it paints nobody's search strobes; anything else ignored)
    // ground battles: the zones and tickets (host), what each player sees (to the host) and their team's spots (host)
    Net.on('obj', (m) => this.onObj(m));
    Net.on('seen', (m) => this.onSeen(m));
    Net.on('spot', (m) => this.onSpot(m));
    // the props knocked over: on any player's screen (the host relays it), and the room's set for one joining late (host)
    Net.on('crush', (m) => this.onCrush(m));
    Net.on('fallen', (m) => this.onFallen(m));
    Net.on('wrecks', (m) => this.onWrecks(m));
  },

  // ------------------------------------------------------------------ host: roster and settings
  addPlayer(pid, name) {
    const s = this.state;
    if (!s || s.players.some((p) => p.pid === pid)) return;
    const p = { pid, name, team: 0, ready: false, spawn: null, alive: false, kills: 0, deaths: 0, dmg: 0, ping: 0, kind: 'plane', flying: false };
    if (s.mode === 'pvp') {
      if (s.format === 'ffa') p.team = pid;
      else { const n0 = s.players.filter((q) => q.team === 0).length, n1 = s.players.filter((q) => q.team === 1).length; p.team = n1 < n0 ? 1 : 0; }
    }
    s.players.push(p);
  },
  onLeave(pid) {
    this.dropGhost(pid, true);
    this.dropExtraGhost(pid, 0); // (their drone too)
    this.peers.delete(pid);
    this.rwr.delete(pid);
    if (!Net.isHost || !this.state) return;
    const p = this.player(pid);
    this.state.players = this.state.players.filter((q) => q.pid !== pid);
    if (p) this.feed(`${p.name} left`);
    if (this.state.phase === 'battle') this.checkWin();
    if (this.state.phase === 'build' || this.state.phase === 'polish') this.maybeAllReady();
    this.push();
  },
  // a change to one player's own row (team, ready, spawn) or a host setting
  applySet(pid, k, v) {
    const s = this.state, p = this.player(pid);
    if (!s || !p) return;
    // (a ground battle under way: who is on the field is the host's to say, from spawns and downs, never a client's)
    if (pid !== Net.me && this.zoned && s.phase === 'battle' && (k === 'flying' || k === 'ready' || k === 'spawn')) return;
    if (k === 'ready') p.ready = !!v;
    else if (k === 'spawn') { if (this.spawnsFor(p).some((sp) => sp.id === v)) p.spawn = v; }
    else if (k === 'kind') p.kind = String(v).slice(0, 8);
    else if (k === 'flying') p.flying = !!v;
    else if (k === 'team') { if (s.phase === 'lobby' && s.mode === 'pvp' && s.format !== 'ffa' && (v === 0 || v === 1)) p.team = v; }
    else if (k === 'name') p.name = String(v).slice(0, 18) || p.name;
    else if (k === 'dmg') { if (s.phase === 'battle' || s.mode === 'sandbox') this.addDamage(pid, clamp(+v || 0, 0, 20000)); }
    else if (k === 'slot' && this.zoned) { // the lineup slot to spawn next: unused, the respawn time come, the team's tickets left
      const o = s.obj;
      if (s.settings.respawn !== 'lineup' || !Number.isInteger(v) || v < 0 || v > 2 || ((p.slots || 0) & (1 << v)) || !o || !(o.tk[p.team] > 0) || Net.hostNow() < (p.respawnAt || 0) - 300) return;
      p.slot = v;
    } else if (k === 'troops' && this.zoned) { if (!Number.isInteger(v) || v < 0 || v > 12 || p.troops === v) return; p.troops = v; } // (living troops aboard: captures)
    else if (k === 'airSlots' && this.zoned) { if (!Number.isInteger(v) || v < 0 || v > 7 || (p.airSlots || 0) === v) return; p.airSlots = v; } // (the lineup's aircraft, a bit a slot: they need a sortie point)
    else return;
    if (s.phase === 'build' || s.phase === 'polish') this.maybeAllReady();
    this.push();
  },
  setMine(k, v) {
    if (!this.live) return;
    if (Net.isHost) this.applySet(Net.me, k, v);
    else { const p = this.me; if (p) { p[k] = v; MPUI.refresh(); } Net.send({ t: 'set', k, v }, 1); }
  },
  setSetting(k, v) {
    if (!Net.isHost || !this.state) return;
    const s = this.state;
    if (s.phase !== 'lobby' && !((k === 'cap' || k === 'sea' || k === 'aiAir') && s.mode === 'sandbox')) return; // (a sandbox's part limit changes any time: it is for the next craft flown; [WP11] and its sea)
    if (!this.settingOk(k, v, s.settings) || (k === 'game' && s.mode !== 'pvp')) return; // (each key to its own values only)
    if (k === 'game' && (v === 'ground' || v === 'naval')) {
      if (v === 'ground') this.groundSettings(s.settings); else this.navalSettings(s.settings); // ([WP11] naval: the Sound's)
      if (s.settings.budget === 300000 && v !== 'naval') s.settings.budget = 120000; // ([C5] the Fleet is a naval battle's)
      if (s.settings.format === 'ffa') { k = 'format'; v = '1v1'; } // (ground and naval battles are team games)
      else { this.push(); return; }
    }
    if (k === 'game' && s.settings.budget === 300000) s.settings.budget = 120000; // ([C5] the Fleet is a naval battle's)
    if (k === 'format') {
      s.settings.format = v; s.format = v;
      // re-deal teams for the new format
      s.players.forEach((p, i) => { p.team = v === 'ffa' ? p.pid : i % 2; });
    } else s.settings[k] = v;
    this.push();
  },
  // [C5] the carriers' AI aircraft fly in this room: the host's setting, else on in a sandbox and off in a battle (unset
  // until the host changes it, so a room's state is as it was)
  aiAir() { const st = this.state && this.state.settings; return !!st && (st.aiAir != null ? st.aiAir === true : this.state.mode === 'sandbox'); },
  settingOk(k, v, st) { const ok = hasOwn(MP_SET_OK, k) && MP_SET_OK[k]; return !!ok && (typeof ok === 'function' ? ok(v, st) : ok.includes(v)); },
  // a ground battle's settings over these (game, tickets, respawns, air support, aim; the arena from the host's map)
  groundSettings(st) {
    for (const k of Object.keys(MP_GROUND)) if (k === 'game' || !hasOwn(st, k)) st[k] = MP_GROUND[k];
    st.arena = GroundMode.pick(this.mapReady());
    return st;
  },
  // [WP11] a naval battle's settings over these (as a ground battle's, and the sea; the arena is the Sound, which needs the
  // real map: the lobby's button says so without it)
  navalSettings(st) {
    for (const k of Object.keys(MP_NAVAL)) if (k === 'game' || k === 'arena' || !hasOwn(st, k)) st[k] = MP_NAVAL[k];
    return st;
  },
  mapReady() { return typeof Terrain !== 'undefined' && !!Terrain.earthMap && Terrain.earthMap.state === 'ready'; },
  // the kinds a battle takes from the builder: planes, helicopters and cars in the air; Armour and cars on the ground
  // (aircraft join a ground battle only at a respawn, with air support on: designProblems' `air`)
  kindsFor(st) { return st && st.game === 'ground' ? ['tank', 'car'] : st && st.game === 'naval' ? ['ship'] : MP_KINDS_PVP; }, // ([WP11] a naval battle: ships)
  // the most parts a craft in this room may have: the part limit, or (off) what a spawn message carries
  maxParts() { return this.state && this.state.settings && this.state.settings.cap === false ? MP_NET_PARTS : MP_MAX_PARTS; },
  // host: send the session to everyone (and apply it here)
  push() {
    const s = this.state;
    if (!s) return;
    for (const p of s.players) p.ping = Net.pings.get(p.pid) || 0;
    s.format = s.settings.format;
    Net.send({ t: 'state', s });
    this.applyState(s);
  },
  feed(text) {
    const s = this.state;
    if (!s) return;
    s.feed.push({ n: (s.feedN = (s.feedN || 0) + 1), text });
    if (s.feed.length > 12) s.feed.shift();
  },

  // ------------------------------------------------------------------ everyone: react to the session
  applyState(s) {
    const prev = this.state, prevPhase = this.seenPhase || null, prevRound = this.seenRound ?? -1; // (the host's state is edited in place)
    this.state = Net.isHost ? s : JSON.parse(JSON.stringify(s));
    const me = this.me;
    if (!me) { if (!Net.isHost && this.active && prev) this.end('You were removed from the room'); return; }
    this.roomSea(); // [WP11]
    const ids = new Set(this.state.players.map((p) => p.pid));
    for (const pid of [...this.peers.keys()]) if (!ids.has(pid)) { this.dropGhost(pid, true); this.peers.delete(pid); this.rwr.delete(pid); }
    // kill feed and chat-like notices
    for (const f of this.state.feed) if (f.n > (this.feedSeen || 0)) { this.feedSeen = f.n; MPUI.notice(f.text); }
    // a new match, its test flights or its battle: every prop stood up again, here and in the host's set (a respawn keeps them)
    const ep = this.crushEpoch();
    if (ep !== this.seenEpoch) { this.seenEpoch = ep; if (typeof Props !== 'undefined' && Props.synced) Props.reset(); }
    if (this.state.phase !== prevPhase || this.state.round !== prevRound) {
      this.seenPhase = this.state.phase; this.seenRound = this.state.round;
      this.onPhase(prevPhase, this.state.phase);
    }
    MPUI.refresh();
  },
  // [WP11] the room's sea state, everyone's, in a naval battle or a sandbox room (none set: moderate), whatever Settings →
  // Sea says outside the room. An air or a ground battle has no sea of its own: the player's own, untouched (given back
  // if a naval lobby had set it), and no call into ship.js at all
  roomSea() {
    if (typeof Ship === 'undefined' || !this.state || !this.state.settings) return;
    if (!this.naval && this.state.mode !== 'sandbox') { this.ownSea(); return; }
    const want = SHIP.SEAS.includes(this.state.settings.sea) ? this.state.settings.sea : 'moderate';
    this.seaSet = true;
    if (Ship.sea() !== want) Ship.setSea(want);
  },
  // [WP11] the player's own sea again (Settings → Sea), once the room's had replaced it
  ownSea() {
    if (!this.seaSet || typeof Ship === 'undefined') return;
    this.seaSet = false;
    Ship.setSea((typeof Settings !== 'undefined' && Settings.get('sea')) || 'moderate');
  },
  // [WP11] the sea's clock our own again (it followed the host's from a snapshot carrying st: a room with a ship in it)
  ownClock() {
    if (this.seaClk && typeof Ship !== 'undefined') Ship.slew();
    this.seaClk = false;
  },
  onPhase(from, to) {
    const s = this.state;
    Net.lock(s.mode === 'pvp' && to !== 'lobby', 'A battle is in progress: wait for it to finish');
    switch (to) {
      case 'lobby':
        this.leaveFlight();
        if (this.wrecks.length) this.clearWrecks(); // (a sandbox's kept from the hangar too: a new battle starts with none)
        UI.closeModal();
        this.myDesign = null;
        App.showMP();
        break;
      case 'free':
        if (!from || from === 'lobby') App.showMP();
        break;
      case 'build':
        this.spawnId = this.me.spawn || this.defaultSpawn();
        if (this.me.spawn !== this.spawnId) this.setMine('spawn', this.spawnId);
        this.enterBuild(true);
        if (this.zoned) MPUI.mapCheck(); // (our ground isn't the host's without the same map; [WP11] the Sound needs it)
        break;
      case 'test':
        this.startFlight(true);
        break;
      case 'polish':
        UI.closeModal();
        this.leaveFlight();
        this.enterBuild(false);
        UI.toast('Test flight over: polish your design');
        break;
      case 'battle':
        if (this.zoned) { this.spawned = false; this.spots.clear(); this.pings.length = 0; this.troopsSent = -1; }
        this.startFlight(false);
        break;
      case 'results':
        MPUI.results(s.result);
        break;
    }
  },

  // ------------------------------------------------------------------ host: running the match
  startMatch() {
    const s = this.state;
    if (!Net.isHost || !s || s.mode !== 'pvp' || s.phase !== 'lobby') return;
    s.round++;
    for (const p of s.players) Object.assign(p, { ready: false, alive: false, kills: 0, deaths: 0, dmg: 0, spawn: null, flying: false });
    if (this.zoned) { // (a ground battle's own score: captures, score, sortie points for aircraft, the lineup's slots used; [WP11] a naval battle's too)
      for (const p of s.players) Object.assign(p, { caps: 0, score: 0, sorties: 0, respawnAt: 0, slot: 0, slots: 0, airSlots: 0, troops: 0, cost: 0, sortieEnd: 0 });
      s.settings.arena = this.naval ? 'sound' : GroundMode.pick(this.mapReady());
      delete s.obj;
      this.battleCost.clear(); this.battleKind.clear();
    }
    s.result = null;
    s.feed.length = 0;
    this.setPhase('build', s.settings.build);
  },
  setPhase(phase, seconds) {
    const s = this.state;
    s.phase = phase;
    s.ends = seconds ? Net.hostNow() + seconds * 1000 : 0;
    s.endsLen = seconds || 0;
    s.allReadyAt = 0;
    if (phase === 'build' || phase === 'polish') for (const p of s.players) p.ready = false;
    if (phase === 'battle') { for (const p of s.players) { p.alive = true; p.flying = false; } s.battleAt = Net.hostNow(); s.tod = this.timeOfDay(s.settings.tod); s.sides = [...new Set(s.players.map((p) => p.team))]; }
    if (phase === 'battle' && this.zoned) { // the zones and the tickets (gmode.js)
      s.obj = GroundMode.init(s.settings.arena, s.settings, [0, 1].map((t) => s.players.filter((p) => p.team === t).length));
      this.gt = { at: Net.hostNow(), sent: 0, sig: '', tenth: [10, 10] };
    }
    if (phase === 'test') s.tod = this.timeOfDay(s.settings.tod);
    this.push();
  },
  // everyone ready: the phase ends 3 seconds later
  maybeAllReady() {
    const s = this.state, all = s.players.length && s.players.every((p) => p.ready);
    if (!all && s.allReadyAt) { s.allReadyAt = 0; s.ends = s.endsFull || s.ends; return; } // someone changed their mind
    if (!all || s.allReadyAt) return;
    s.allReadyAt = Net.hostNow(); s.endsFull = s.ends;
    s.ends = Math.min(s.ends || Infinity, Net.hostNow() + 3000);
  },
  // host clock tick (wall clock: keeps going in a background tab)
  tick() {
    if (!this.live) return;
    if (Net.isHost) {
      const s = this.state, now = Net.hostNow();
      if (s.ends && now >= s.ends) this.advance();
      // refresh pings in the lobby now and then (and a ground battle's arena, once the host's map is in)
      if ((s.phase === 'lobby' || s.phase === 'free') && now - (this.pingPushed || 0) > 4000) { this.pingPushed = now; if (this.ground) s.settings.arena = GroundMode.pick(this.mapReady()); this.push(); }
      if (this.zoned && s.phase === 'battle' && s.obj) { try { this.groundTick(now); } catch (e) { console.error(e); } }
    }
    if (this.zoned && this.phase === 'battle') this.groundReports();
    if (this.state && this.state.settings && this.state.settings.sea) this.roomSea(); // [WP11] (Settings → Sea changed in a room: the room's again)
    this.sendCrush();
    // clients report the damage they dealt about once a second (the host keeps the score)
    if (!Net.isHost && this.dmgOut > 0 && performance.now() - (this.dmgSent || 0) > 1000) {
      this.dmgSent = performance.now();
      Net.send({ t: 'set', k: 'dmg', v: Math.round(this.dmgOut) }, 1);
      this.dmgOut = 0;
    }
    MPUI.tick();
  },
  advance() {
    const s = this.state, st = s.settings;
    switch (s.phase) {
      case 'build': if (st.test) this.setPhase('test', 60); else this.setPhase('battle', st.limit); break;
      case 'test': this.setPhase('polish', st.polish); break;
      case 'polish': this.setPhase('battle', st.limit); break;
      case 'battle': this.finish(null, 'time'); break;
    }
  },
  // host: is it over? (one team, or one player in a free-for-all, left flying)
  checkWin() {
    const s = this.state;
    if (!Net.isHost || !s || s.phase !== 'battle' || this.finishing) return;
    if (this.zoned) return this.checkGround(); // (tickets and zones, not the last team flying)
    const teams = new Set(s.players.filter((p) => p.alive).map((p) => p.team));
    const started = new Set(s.sides || s.players.map((p) => p.team));
    if (teams.size > 1 || (started.size <= 1 && teams.size === 1)) return;
    this.finishing = true;
    setTimeout(() => { this.finishing = false; this.finish(teams.size ? [...teams][0] : null, 'last'); }, 3500);
  },
  finish(winner, why) {
    const s = this.state;
    if (!s || s.phase !== 'battle') return;
    if (this.zoned) { // on time: more tickets wins (GroundMode.result); the result keeps the tickets and the arena
      if (why === 'time') { const r = s.obj && GroundMode.result(s.obj, true, this.aliveByTeam()); winner = r ? r.winner : null; why = r ? r.why : 'draw'; }
      s.result = { winner, why, ffa: false, ground: true, tk: s.obj ? s.obj.tk.slice() : [0, 0], arena: s.settings.arena, players: s.players.map((p) => ({ ...p })) };
      if (this.naval) s.result.naval = true; // [WP11]
      this.setPhase('results', 0);
      return;
    }
    if (why === 'time') { // the side with the most players still flying (then kills) wins; otherwise a draw
      const score = new Map();
      for (const p of s.players) { const sc = score.get(p.team) || [0, 0]; sc[0] += p.alive ? 1 : 0; sc[1] += p.kills; score.set(p.team, sc); }
      const ranked = [...score].sort((a, b) => b[1][0] - a[1][0] || b[1][1] - a[1][1]);
      winner = ranked.length > 1 && (ranked[0][1][0] !== ranked[1][1][0] || ranked[0][1][1] !== ranked[1][1][1]) ? ranked[0][0] : null;
    }
    s.result = { winner, why, ffa: s.format === 'ffa', players: s.players.map((p) => ({ ...p })) };
    this.setPhase('results', 0);
  },
  backToLobby() {
    if (!Net.isHost || !this.state) return;
    const s = this.state;
    s.result = null;
    for (const p of s.players) Object.assign(p, { ready: false, alive: false, flying: false });
    delete s.obj;
    this.setPhase(s.mode === 'pvp' ? 'lobby' : 'free', 0);
  },

  // ------------------------------------------------------------------ host: a ground battle (the rules: gmode.js)
  // Every tick (250 ms, host time, so a phone host that looked away catches up, a second at most): the vehicles on the
  // field from their last snapshots (under 2 s old) and our own, the zones and the bleed; captures go in the feed and
  // score; the tickets and the zones go out as `obj` twice a second while they change (every 2 s anyway), the whole
  // state only on a capture or every tenth of the tickets lost.
  groundTick(now) {
    const s = this.state, o = s.obj, G = this.gt || (this.gt = { at: now, sent: 0, sig: '', tenth: [10, 10] });
    const dt = Math.max(0, (now - G.at) / 1000);
    G.at = now;
    const { units, pids } = this.groundUnits(now);
    let push = false;
    for (const e of GroundMode.tick(o, dt, units)) {
      const zn = o.zones.find((q) => q.id === e.zone), name = zn ? zn.id : '?';
      if (e.k === 'cap') {
        this.feed(`${MP_TEAM_NAMES[e.team]} took ${name}`);
        for (const i of e.by || []) { const p = this.player(pids[i]); if (p) { p.caps = (p.caps || 0) + 1; p.score = (p.score || 0) + 2; p.sorties = (p.sorties || 0) + 1; } }
      } else this.feed(`${MP_TEAM_NAMES[e.team]} lost ${name}`);
      push = true;
    }
    for (const t of [0, 1]) { // (every tenth of the tickets: a push, so the score and the bar stay right)
      const tenth = Math.ceil((o.tk[t] / Math.max(1, s.settings.tickets || 600)) * 10);
      if (tenth < G.tenth[t]) { G.tenth[t] = tenth; push = true; }
    }
    for (const p of s.players) if (!p.flying && p.alive && !this.canRespawn(p)) { p.alive = false; push = true; } // (out of tickets or slots)
    if (this.checkGround()) return;
    if (push) { this.push(); G.sent = now; G.sig = this.objSig(o); this.sendObj(o); return; }
    const sig = this.objSig(o);
    if ((sig !== G.sig && now - G.sent >= 500) || now - G.sent >= 2000) { G.sig = sig; G.sent = now; this.sendObj(o); }
  },
  objSig(o) { let s = o.tk[0] + ',' + o.tk[1]; for (const z of o.zones) s += ';' + z.own + ',' + Math.round(z.p * 100); return s; },
  sendObj(o) { Net.send({ t: 'obj', tk: [o.tk[0], o.tk[1]], z: o.zones.map((z) => [z.own, Math.round(z.p * 100)]) }); },
  // who is on the field, for the zones: each player's vehicle from its last snapshot (under 2 s old) and ours; a player
  // who came back before their respawn time doesn't count until then
  groundUnits(now) {
    const units = [], pids = [], q = {};
    const add = (pid, x, y, z, V, kind, gd) => {
      const p = this.player(pid);
      if (!p || !p.flying || now < (p.respawnAt || 0) || !Number.isFinite(x + y + z)) return;
      mpEZ(x, y, z, q);
      units.push({ team: p.team, e: q.e, z: q.z, kind, speed: Math.hypot(V[0], V[1], V[2]), gd: !!gd, troops: p.troops || 0 });
      pids.push(pid);
    };
    const v = this.main(), sea = this.naval; // (our tank while we fly its drone; [WP11] at sea: a ship afloat, her snapshots' af)
    if (this.shared && v && !Flight.destroyed && v.body === EARTH) add(Net.me, v.x, v.y, v.z, [v.vx, v.vy, v.vz], v.kind, sea ? !!v.afloat : performance.now() - (this.gdAt || -1e9) < 500);
    for (const [pid, P] of this.peers) {
      const S = P.snap;
      if (!S || !P.design || performance.now() - (P.recv || 0) > 2000 || S.b !== EARTH.id || P.sink) continue;
      add(pid, S.P[0], S.P[1], S.P[2], S.V, P.design.kind, sea ? S.af === 1 && typeof Ship !== 'undefined' && Ship.netAfloat(EARTH, S.P[0], S.P[1], S.P[2]) : S.gd === 1); // ([WP11] af believed only where a ship can float: Ship.netAfloat)
    }
    return { units, pids };
  },
  // can this player spawn again (Free: while the team has tickets; Lineup: while a slot is unused, too, and an aircraft's
  // only with a sortie point to fly it)
  canRespawn(p) {
    const s = this.state, o = s && s.obj;
    if (!o || !p || !(o.tk[p.team] > 0)) return false;
    return s.settings.respawn !== 'lineup' || !!(7 & ~(p.slots || 0) & ~((p.sorties || 0) > 0 ? 0 : p.airSlots || 0));
  },
  aliveByTeam() { const n = [0, 0]; for (const p of this.state.players) if ((p.team === 0 || p.team === 1) && (p.alive || p.flying)) n[p.team]++; return n; },
  // host: over? (a team out of tickets, or with nobody left; the result shows 3.5 s later)
  checkGround() {
    const s = this.state;
    if (!Net.isHost || !s || s.phase !== 'battle' || !s.obj || this.finishing) return false;
    const r = GroundMode.result(s.obj, false, this.aliveByTeam());
    if (!r) return false;
    this.finishing = true;
    this.push(); this.sendObj(s.obj);
    setTimeout(() => { this.finishing = false; this.finish(r.winner, r.why); }, 3500);
    return true;
  },

  // ------------------------------------------------------------------ spawns, money and limits
  spawnsFor(p) {
    const s = this.state;
    if (!s || !p) return [];
    if (this.ground) return MP_PADS.filter((sp) => sp.team === p.team); // (each team its pad; no carriers)
    if (this.naval) return MP_SEA_PADS.filter((sp) => sp.team === p.team); // [WP11] (each team its end of the Sound)
    const ffa = s.format === 'ffa';
    return MP_SPAWNS.filter((sp) => (sp.kind !== 'carrier' || s.settings.carriers) && (ffa ? true : sp.team === p.team));
  },
  defaultSpawn() {
    const p = this.me, list = this.spawnsFor(p);
    if (this.ffa()) { // spread out: the base the fewest others picked
      const used = new Map();
      for (const q of this.state.players) if (q.spawn) used.set(q.spawn, (used.get(q.spawn) || 0) + 1);
      const bases = list.filter((sp) => sp.kind === 'base').sort((a, b) => (used.get(a.id) || 0) - (used.get(b.id) || 0) || ((Net.me + MP_SPAWNS.indexOf(a)) % 3) - ((Net.me + MP_SPAWNS.indexOf(b)) % 3));
      return (bases[0] || list[0]).id;
    }
    return (list.find((sp) => sp.kind === 'base') || list[0]).id;
  },
  spawnDef(id) { return MP_SPAWNS.find((sp) => sp.id === id) || (this.ground && MP_PADS.find((sp) => sp.id === id)) || (this.naval && MP_SEA_PADS.find((sp) => sp.id === id)) || MP_SPAWNS[0]; },
  budgetFor(spawnId) {
    const s = this.state;
    if (!this.pvp) return null;
    if (this.zoned) return s.settings.budget; // (a pad: no bonus, whatever spawn an air battle left behind)
    return Math.round(s.settings.budget * (this.spawnDef(spawnId).kind === 'carrier' ? MP_CARRIER.bonus : 1));
  },
  limitsFor(spawnId) { return this.pvp && !this.zoned && this.spawnDef(spawnId).kind === 'carrier' ? MP_CARRIER : null; },
  // The size of a design: span across (wings, pods wherever they hang), length along, mass.
  measure(parts) {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity, mass = 0;
    for (const p of parts) {
      const r = partRect(p), d = p.def, half = d.twinZ ? Math.max(d.w, 0.6) / 2 : partDepth(p) / 2; // (each of a pair, pylon and all)
      x0 = Math.min(x0, r.l); x1 = Math.max(x1, r.r); y0 = Math.min(y0, r.b); y1 = Math.max(y1, r.t);
      for (const z of partZs(p)) { z0 = Math.min(z0, z - half); z1 = Math.max(z1, z + half); }
      mass += partKg(p);
    }
    return { span: z1 > z0 ? z1 - z0 : 0, length: Math.max(y1 - y0, 0), height: Math.max(x1 - x0, 0), mass };
  },
  // problems with a design for the current match (shown in the builder's stats, and checked before flying). air: a
  // respawn in a ground battle, where aircraft may join too with air support on.
  designProblems(stats, parts, kind, air) {
    const out = [], max = this.maxParts();
    const say = max === MP_MAX_PARTS && this.state && this.state.mode === 'sandbox'; // (a battle's settings are its lobby's: fixed by the time anyone builds)
    if (parts.length > max) out.push(`Too many parts for the shared world: ${parts.length}, the most is ${max}${say ? (Net.isHost ? ' (turn the part limit off in the room’s settings)' : ' (the host can turn the part limit off)') : ''}.`);
    else if (parts.length > MP_MAX_PARTS) { // (the limit off: as big as the others can be sent)
      const n = mpSpawnChars(parts);
      if (n > MP_SPAWN_CHARS) out.push(`Too big to send to the others: ${Math.ceil(n / 1024)} KB of parts, the most is ${Math.floor(MP_SPAWN_CHARS / 1024)} KB (about ${Math.floor(parts.length * MP_SPAWN_CHARS / n)} parts of these).`);
    }
    if (!this.pvp) return out;
    const budget = this.budgetFor(this.spawnId);
    if (stats.cost > budget) out.push(`Over budget by ${money(stats.cost - budget)}: remove parts or pick cheaper ones.`);
    if (this.ground) {
      if (!this.kindsFor(this.state.settings).includes(kind) && !(air && this.state.settings.air && mpAir(kind)))
        out.push(mpAir(kind) && this.state.settings.air ? 'Aircraft join a ground battle when you respawn: build Armour or a car.' : 'Ground battles are for Armour and cars: switch the vehicle type.');
      return out;
    }
    if (this.naval) { // [WP11]
      if (!this.kindsFor(this.state.settings).includes(kind) && !(air && this.state.settings.air && mpAir(kind)))
        out.push(mpAir(kind) && this.state.settings.air ? 'Aircraft join a naval battle when you respawn: build a ship.' : 'Naval battles are for ships: switch the vehicle type.');
      return out;
    }
    if (!MP_KINDS_PVP.includes(kind)) out.push('Battles are for planes, helicopters and cars: switch the vehicle type.');
    const L = this.limitsFor(this.spawnId);
    if (L && parts.length) {
      const m = this.measure(parts);
      if (kind !== 'plane' && kind !== 'heli') out.push('Only planes and helicopters fly from a carrier.');
      if (m.span > L.span) out.push(`Too wide for the carrier: ${m.span.toFixed(1)} m across, the deck takes ${L.span} m.`);
      if (m.length > L.length) out.push(`Too long for the carrier: ${m.length.toFixed(1)} m, the deck takes ${L.length} m.`);
      if (m.mass > L.mass) out.push(`Too heavy for the catapult: ${fmt.mass(m.mass)}, it takes ${fmt.mass(L.mass)}.`);
    }
    return out;
  },
  // a design that flies in this match: the player's, if it passes, or a stock one that fits the budget
  battleDesign() {
    const d = this.myDesign || Builder.serialize();
    if (this.naval) { // [WP11] a naval battle's stock: the money tier's ships (GroundMode.navalStock), then the patrol boat
      if (this.fits(d, this.spawnAir)) return d;
      const keys = GroundMode.navalStock(this.state.settings.budget), key = keys.find((k) => hasOwn(TEMPLATES, k) && this.fits({ kind: TEMPLATES[k].kind, parts: templateRows(TEMPLATES[k]) }))
        || keys.find((k) => hasOwn(TEMPLATES, k)) || Object.keys(TEMPLATES).find((k) => TEMPLATES[k].kind === 'ship');
      const t = TEMPLATES[key];
      UI.toast(`Your design can’t fight in this battle: you get the ${t.name} instead`, 'warn');
      return { name: t.name, kind: t.kind, key, parts: templateRows(t), ...(t.air ? { air: t.air } : {}) }; // ([C5] a stock carrier: her template's air wing)
    }
    if (this.ground) { // a ground battle's stock: the money tier's vehicles (GROUND_STOCK), then the technical; never a plane
      if (this.fits(d, this.spawnAir)) return d;
      const key = GroundMode.stock(this.state.settings.budget).find((k) => hasOwn(TEMPLATES, k) && this.fits({ kind: TEMPLATES[k].kind, parts: templateRows(TEMPLATES[k]) }))
        || (hasOwn(TEMPLATES, GROUND_STOCK.fallback) ? GROUND_STOCK.fallback : Object.keys(TEMPLATES).find((k) => isGround(TEMPLATES[k].kind)));
      const t = TEMPLATES[key];
      UI.toast(`Your design can’t fight in this battle: you get a ${t.name} instead`, 'warn');
      return { name: t.name, kind: t.kind, key, parts: templateRows(t) };
    }
    const parts = partsFromDesign(d.parts); // (as Flight.start will build it: depth, paint and attachments)
    const ctrl = findControlPart(parts);
    const keep = ctrl ? componentOf(ctrl.id, buildAdjacency(parts)) : new Set(), used = parts.filter((p) => keep.has(p.id)); // (loose parts stay behind)
    if (ctrl && !this.designProblems({ cost: designCost(used) }, used, d.kind).length) return d;
    const stock = ['mustang', 'camel', 'skylark'].map((k) => TEMPLATES[k]).find((t) => {
      const ps = partsFromDesign(templateRows(t));
      return !this.designProblems({ cost: designCost(ps) }, ps, t.kind).length;
    }) || TEMPLATES.camel;
    UI.toast(`Your design can’t fly in this battle: you get a ${stock.name} instead`, 'warn');
    return { name: stock.name, kind: stock.kind, parts: templateRows(stock) };
  },
  // Can this design fight in this battle, as Flight.start will build it (the part tree holding the control part, loose
  // parts left behind)? air: an aircraft at a ground battle's respawn.
  fits(d, air) {
    if (!d || !Array.isArray(d.parts)) return false;
    const parts = partsFromDesign(d.parts), ctrl = findControlPart(parts);
    if (!ctrl) return false;
    const keep = componentOf(ctrl.id, buildAdjacency(parts)), used = parts.filter((p) => keep.has(p.id));
    return !this.designProblems({ cost: designCost(used) }, used, d.kind, air).length;
  },
  // What a player may come back in at a ground battle's respawn: their saved designs of those kinds that fit the
  // battle, then the stock ones (TEMPLATES; worked out once per money and kind of craft). air: planes and helicopters.
  choices(air) {
    const kinds = air ? ['plane', 'heli', 'drone'] : this.naval ? ['ship'] : ['tank', 'car'], out = [], st = this.state.settings; // ([WP11] a naval battle: ships)
    // (P4 play-test) aircraft are air support: what each carries (guns, rockets, missiles, bombs), the armed ones first
    const arms = (rows) => { if (!air) return undefined; const k = new Set(); for (const p of partsFromDesign(rows)) { const w = p.def.weapon; if (w && MP_ARMS[w.kind]) k.add(MP_ARMS[w.kind]); } return [...k].join(', '); };
    for (const d of Builder.designs ? Builder.designs() : []) {
      if (!kinds.includes(d.kind)) continue;
      const des = { name: String(d.name).slice(0, 40), kind: d.kind, parts: d.parts };
      if (this.fits(des, air)) out.push({ name: des.name, design: des, cost: designCost(partsFromDesign(d.parts)), saved: true, arms: arms(d.parts) });
    }
    const key = st.budget + (air ? 'a' : this.naval ? 's' : 'g') + (st.air ? '+' : '-');
    if (!this.stockMemo || this.stockMemo.key !== key) {
      const list = [];
      for (const k of Object.keys(TEMPLATES)) {
        const t = TEMPLATES[k];
        if (!kinds.includes(t.kind)) continue;
        const des = { name: t.name, kind: t.kind, key: k, parts: templateRows(t), ...(t.air ? { air: t.air } : {}) };
        if (this.fits(des, air)) list.push({ name: t.name, design: des, cost: designCost(partsFromDesign(des.parts)), arms: arms(des.parts) });
      }
      list.sort((a, b) => (a.design.kind === 'car') - (b.design.kind === 'car') || (air ? !a.arms - !b.arms : 0)); // (Armour first, by era; then the cars. Aircraft: armed first)
      this.stockMemo = { key, list };
    }
    if (air) out.sort((a, b) => !a.arms - !b.arms);
    return out.concat(this.stockMemo.list);
  },
  // A time of day for the match: the sun's height over the islands (degrees) for day, dusk and night.
  timeOfDay(tod) {
    const want = { day: 40, dusk: 4, night: -25 }[tod] ?? 40;
    const T = EARTH.period || TAU * Math.sqrt(EARTH.orbitRadius ** 3 / SUN.mu);
    const up = surfaceFrame(Math.cos(EARTH.padAngle), Math.sin(EARTH.padAngle), 0).up;
    let best = 0, err = Infinity;
    for (let i = 0; i < 720; i++) {
      const t = (i / 720) * T, bp = bodyPos(EARTH, t), r = Math.hypot(bp.x, bp.y, bp.z || 0) || 1;
      const el = Math.asin(clamp(-(bp.x * up.x + bp.y * up.y + (bp.z || 0) * up.z) / r, -1, 1)) * (180 / Math.PI);
      // prefer the morning side, so dusk comes later rather than sooner
      const e = Math.abs(el - want);
      if (e < err) { err = e; best = t; }
    }
    return best;
  },

  // ------------------------------------------------------------------ the local player's flights
  // App.launch in a match: sandbox flies into the shared world; in a PvP build it means "ready".
  launch() {
    if (!this.live) return false;
    if (this.pvp) {
      if (this.phase === 'build' || this.phase === 'polish') { this.toggleReady(); return true; }
      UI.toast('Wait for the next phase'); return true;
    }
    const probs = this.designProblems(Builder.statsData, Builder.parts.filter((p) => Builder.attached.has(p.id)), Builder.kind);
    if (probs.length) { UI.toast(probs[0], 'warn'); return true; } // (too big for the others to see)
    this.myDesign = Builder.serialize();
    this.startFlight(false);
    return true;
  },
  toggleReady() {
    const me = this.me;
    if (!me) return;
    if (!me.ready) {
      this.myDesign = Builder.serialize();
      const probs = this.designProblems(Builder.statsData, Builder.parts.filter((p) => Builder.attached.has(p.id)), Builder.kind);
      if (!Builder.ctrl) { UI.toast(this.ground ? 'Add a hull (or a car’s chassis and cab) first' : this.naval ? 'Add a hull and a bridge first' : 'Add a cockpit or command part first'); return; }
      if (probs.length) { UI.toast(probs[0], 'warn'); return; }
    }
    this.setMine('ready', !me.ready);
  },
  enterBuild(first) {
    const s = this.state, kinds = this.kindsFor(s.settings);
    Builder.mp = { budget: this.budgetFor(this.spawnId), limits: this.limitsFor(this.spawnId), kinds };
    Builder.renderKind();
    this.setMoney(Builder.mp.budget);
    if (App.scene !== 'build') App.toBuild();
    if (this.ground) { // Armour or a car: start from the money's stock tank when the hangar holds something else
      if (first && !kinds.includes(Builder.kind)) {
        const key = GroundMode.stock(s.settings.budget).find((k) => hasOwn(TEMPLATES, k));
        if (key && Builder.loadTemplate) { Builder.loadTemplate(key); UI.toast(`Ground battle: start from the ${TEMPLATES[key].name}, or build your own`); }
        else if (Builder.setKind) Builder.setKind('tank');
      }
      if (first) this.lineup = [null, ...GroundMode.stock(s.settings.budget).filter((k) => hasOwn(TEMPLATES, k)).slice(0, 2).map((k) => ({ name: TEMPLATES[k].name, kind: TEMPLATES[k].kind, key: k, parts: templateRows(TEMPLATES[k]) }))];
      Builder.buildPalette(); Builder.changed(true);
      return; // (no spawn map: the arena shows in the lobby)
    }
    if (this.naval) { // [WP11] a ship: start from the money's stock ship when the hangar holds something else
      const stock = GroundMode.navalStock(s.settings.budget).filter((k) => hasOwn(TEMPLATES, k));
      if (first && !kinds.includes(Builder.kind)) {
        const key = stock.find((k) => this.fits({ kind: TEMPLATES[k].kind, parts: templateRows(TEMPLATES[k]) })) || stock[0];
        if (key && Builder.loadTemplate) { Builder.loadTemplate(key); UI.toast(`Naval battle: start from the ${TEMPLATES[key].name}, or build your own`); }
        else if (Builder.setKind) Builder.setKind('ship');
      }
      if (first) this.lineup = [null, ...stock.filter((k) => this.fits({ kind: TEMPLATES[k].kind, parts: templateRows(TEMPLATES[k]) })).slice(0, 2).map((k) => ({ name: TEMPLATES[k].name, kind: TEMPLATES[k].kind, key: k, parts: templateRows(TEMPLATES[k]), ...(TEMPLATES[k].air ? { air: TEMPLATES[k].air } : {}) }))]; // ([C5] a stock carrier with her air wing)
      Builder.buildPalette(); Builder.changed(true);
      return;
    }
    if (first && !MP_KINDS_PVP.includes(Builder.kind)) Builder.setKind && Builder.setKind('plane');
    Builder.buildPalette(); Builder.changed(true);
    if (first && s.mode === 'pvp') setTimeout(() => MPUI.openSpawnMap(), 400);
  },
  // Fly: a test flight (alone) or into the shared world (sandbox, battle).
  startFlight(solo) {
    const s = this.state, ground = this.zoned && !solo && s.phase === 'battle'; // ([WP11] a naval battle's spawns and respawns are a ground battle's)
    UI.closeModal(); MPUI.closeSpawnMap();
    // our knocked-out hulk, a wreck in MP.wrecks since its `down` (onLocalDestroyed), stays where it stopped, with its
    // thrown turret: in every shared mode (a sandbox's too). Its pieces now carry the ids our new craft has: hits never
    // look in them
    const H = this.hulk;
    this.hulk = null;
    if (H) for (const q of H.bits || []) q.foreign = Net.me;
    this.dropExtras(); // (our drone goes with the craft it came from)
    if (App.scene === 'flight' || Flight.running) { if (Flight.running && Flight.mp && !Flight.mp.solo) Net.send({ t: 'despawn' }); Flight.stop(); this.dropAllGhosts(); }
    this.seaSink = null; if (this.torps && this.torps.size) this.torps.clear(); // [WP11] (our old ship's going down, and her torpedoes, are no longer told)
    if (!Net.isHost) this.ownClock(); // [WP11] (the host's sea clock afresh: its next snapshot puts us on it)
    let design;
    if (this.pvp) {
      this.myDesign = Builder.mp ? Builder.serialize() : this.myDesign;
      design = this.battleDesign();
      this.myDesign = design;
    } else design = this.myDesign || Builder.serialize();
    this.spawnAir = false;
    const kind = hasOwn(VEHICLE_KINDS, design.kind) ? design.kind : 'plane';
    const place = this.placement(this.pvp ? this.spawnId || this.defaultSpawn() : null, kind, design);
    const time = this.pvp ? (s.tod || 0) + Math.max(0, (Net.hostNow() - (s.battleAt || Net.hostNow())) / 1000) : this.sandboxTime();
    const again = ground && !!this.spawned; // (a respawn, not the battle's first spawn)
    if (ground) { this.spawned = true; if (!mpAir(kind)) this.groundDesign = design; if (!this.lineup[0] && !again) this.lineup[0] = design; }
    App.afterEarth(() => {
      if (!this.live) return;
      App.showScene('flight');
      const opts = { place, time, mp: { mode: s.mode, solo: !!solo, phase: s.phase } };
      if (ground || this.wrecks.length) opts.keep = this.wrecks.flatMap((w) => (w.bits ? [w.v, ...w.bits] : [w.v])); // (the hulks on the field, ours too, and their thrown turrets)
      Flight.start(design, opts);
      // a spawn on top of a wreck: it starts sinking, here and (at our first snapshot) on every other screen alike
      if (!solo && typeof Death !== 'undefined' && Flight.active) { const a = Flight.active; Death.clearSpawn(a.body, a.toWorld(a.com.x, a.com.y, a.com.z || 0)); }
      if (ground && Flight.active) Flight.active.spawnAt = Flight.time; // (4 s of spawn protection: Armour)
      this.hoverHold = null; if (place && place.air && kind === 'heli' && Flight.active) this.hover(Flight.active); // [WP11] (a helicopter joining a naval battle over the sea: its rotor turning, hovering)
      Builder.mp = null;
      if (!solo) { this.sendSpawn(); this.setMine('flying', true); if (this.pvp) this.setMine('kind', kind); }
      if (ground && s.settings.respawn === 'lineup') { // (which slots are aircraft, so the host knows when none we can take is left)
        const a = this.lineup.reduce((n, d, i) => n | (d && mpAir(d.kind) ? 1 << i : 0), 0);
        if (this.me && (this.me.airSlots || 0) !== a) this.setMine('airSlots', a);
      }
      MPUI.refresh();
      if (this.zoned && this.no3D()) { Flight._warn2d = true; UI.toast(this.naval ? 'Naval battles need the 3D view: this device can’t show it' : 'Ground battles need the 3D view: this device can’t show it', 'warn'); } // (in place of flight.js's 'Ground combat needs the 3D view')
      const tip = place && place.carrier ? 'Throttle up, then hit LAUNCH (L) for the catapult' : null;
      if (solo) UI.toast(this.ground ? 'Test drive: one minute on your pad, nobody can hurt you' : this.naval ? 'Sea trial: one minute at your start, nobody can hurt you' : 'Test flight: one minute, nobody can hurt you');
      else if (ground) UI.toast(again ? `Back in the fight: ${design.name || VEHICLE_KINDS[kind].name}` : `Battle! Hold the zones: ${s.settings.tickets || 600} tickets each`);
      else if (this.pvp) UI.toast(tip || 'Battle! Last team flying wins');
      else if (tip) UI.toast(tip);
    });
  },
  // sandbox: a fresh craft at the start (the old one goes, as if it crashed out of sight). A ground battle: back in
  // (the design and slot the Respawn panel chose: respawnWith), once the host's row says we may.
  respawn() {
    if (!this.live) return;
    if (this.pvp) { if (this.zoned) this.respawnWith(this.groundDesign || this.myDesign); return; }
    if (Flight.running && !Flight.destroyed && Flight.mp && !Flight.mp.solo) Net.send({ t: 'despawn' });
    this.startFlight(false);
  },
  // (a ground battle) may we spawn now: in the battle, knocked out, our team's tickets (and in a lineup, the slot) left,
  // and the host's respawn time come (300 ms early for the trip there)
  canSpawnNow(slot) {
    const s = this.state, me = this.me;
    if (!this.zoned || !me || s.phase !== 'battle' || !s.obj || (Flight.running && !Flight.destroyed)) return false;
    if (!(s.obj.tk[me.team] > 0) || Net.hostNow() < (me.respawnAt || 0) - 300) return false;
    if (s.settings.respawn === 'lineup') { const k = slot == null ? me.slot || 0 : slot; return Number.isInteger(k) && k >= 0 && k <= 2 && !((me.slots || 0) & (1 << k)); }
    return true;
  },
  // back in a ground battle in this design (the Respawn panel's choice; slot: the lineup's)
  respawnWith(design, slot) {
    if (!design || !this.canSpawnNow(slot)) return false;
    if (this.state.settings.respawn === 'lineup' && slot != null) this.setMine('slot', slot);
    this.myDesign = design;
    this.spawnAir = mpAir(design.kind);
    this.startFlight(false);
    return true;
  },
  // a knocked-out hulk kept on the field (ours at a respawn, the others' on their `down`), in every shared mode: still,
  // never stepped, solid to shells, charred, burning then smoking (death.js); five minutes from its `down` (t), the last
  // 6 s of them sinking into the ground (solid until it is gone). A 9th standing starts the oldest standing one sinking
  // now: on every screen at the same `down`, so they stay solid alike (sinkAt: when it began early, by our clock)
  addWreck(v, pid, bits, t) {
    v.wreck = true; v.vx = v.vy = v.vz = 0; v.av = v3(0, 0, 0);
    const now = performance.now();
    this.wrecks.push({ v, pid, t: t || now, bits: bits && bits.length ? bits : null, sinkAt: null });
    let up = 0;
    for (const w of this.wrecks) if (this.sinkStart(w) > now) up++;
    for (const w of this.wrecks) { if (up <= MP_WRECKS) break; if (this.sinkStart(w) > now) { w.sinkAt = now; up--; } }
  },
  // when a wreck starts sinking (performance.now() ms): early (the cap, a spawn on top of it), else its last 6 s
  sinkStart(w) { return w.sinkAt != null ? w.sinkAt : w.t + MP_WRECK_MS - MP_SINK_MS; },
  // a wreck's sinking at now: 0 standing, 0..1 going down (v.sink on the hulk and its thrown turret: the renderer lowers
  // them), gone at 1 (true); a clock past its end drops it at once
  sinkWreck(w, now) {
    const k = (now - this.sinkStart(w)) / MP_SINK_MS;
    if (!(k > 0)) return false;
    if (k >= 1) return true;
    w.v.sink = k;
    if (w.bits) for (const q of w.bits) q.sink = k;
    return false;
  },
  dropWreck(w) {
    this.wrecks = this.wrecks.filter((x) => x !== w);
    w.v.dead = true;
    if (Flight.vessels) Flight.vessels = Flight.vessels.filter((v) => v !== w.v && !(w.bits && w.bits.includes(v)));
  },
  clearWrecks() { for (const w of [...this.wrecks]) this.dropWreck(w); },
  // sandbox: everyone shares the host's clock so the sun and the clouds agree
  sandboxTime() { return this.state && this.state.t0 != null ? this.state.t0 + (Net.hostNow() - this.state.t0At) / 1000 : 0; },
  leaveFlight() {
    if (App.scene !== 'flight' && !Flight.running) return;
    this.dropExtras();
    if (Flight.running && Flight.mp && !Flight.mp.solo) { Net.send({ t: 'despawn' }); if (!this.pvp) this.setMine('flying', false); }
    Flight.stop();
    this.dropAllGhosts();
    this.hulk = null;
    // (review MP-P2-1) a sandbox's wrecks stand on in the room while we are in the hangar, and go back into our next
    // flight (startFlight keeps them; any past their five minutes are dropped at once), so we meet what everyone else
    // does; a battle's go with it (and every wreck at the lobby: onPhase)
    if (this.wrecks.length && this.pvp) this.clearWrecks();
    Combat.reset(Flight);
  },
  // Where a craft starts for a spawn point (PvP) or the normal sites (sandbox): placement for Flight.start. design
  // (sandbox): whether a car carries a weapon.
  placement(spawnId, kind, design) {
    if (!spawnId) { // sandbox: the usual pad, runway or helipad, a little apart so craft don't start inside each other
      const slot = Math.max(0, this.state.players.map((p) => p.pid).sort((a, b) => a - b).indexOf(Net.me));
      // (the spawn points update: a spot we picked in the hangar, Spawns in mpui.js; ours alone, so nothing a peer sends
      // is taken for a place: they see where we are, as ever)
      const mine = typeof Spawns !== 'undefined' ? Spawns.room(kind, slot) : null;
      if (mine) return mine;
      // (Armour and cars armed by the ground update: the tank yard on the space centre's island, side by side facing the
      // open ground (props.js yardPlace), when the map is in and the view is 3D. An old car's gun, flares or chaff keep it
      // on the runway, as before.)
      const armed = kind === 'car' && design && Array.isArray(design.parts) && design.parts.some((q) => { const d = q && hasOwn(PARTS, q.type) && PARTS[q.type]; return d && d.gv && d.weapon && d.weapon.kind !== 'smoke'; });
      if ((kind === 'tank' || armed) && this.mapReady() && (typeof App === 'undefined' || !App.use3D || App.use3D()) && typeof Props !== 'undefined') return this.yardSpot(slot);
      if (!slot) return null;
      if (kind === 'plane' || kind === 'car') return { e: EARTH.sites.runway.east + slot * 220, z: 0, yaw: 0, soft: true };
      if (kind === 'heli' || kind === 'drone') return { e: EARTH.sites.helipad.east + (slot % 2 ? 1 : -1) * Math.ceil(slot / 2) * 35, z: 0, yaw: 0, soft: true }; // (a drone from the helipad too)
      if (kind === 'ship') return { e: EARTH.sites.bay.east, z: (slot % 2 ? 1 : -1) * Math.ceil(slot / 2) * 450, yaw: Math.PI }; // [C5] (the bay, 450 m abreast either side in turn: two ships, a carrier among them, started inside each other; Ship.launch moves a shallow spot out to sea)
      return null; // rockets share the pad
    }
    if (this.zoned) { // a ground battle: the team's pad (gmode.js), the slot by player number among the team ([WP11] a naval battle's end of the Sound)
      const me = this.me, team = me && me.team === 1 ? 1 : 0;
      const slot = Math.max(0, this.state.players.filter((p) => p.team === team).map((p) => p.pid).sort((a, b) => a - b).indexOf(Net.me));
      const cv = kind === 'ship' && typeof Carrier !== 'undefined' && !!design && Array.isArray(design.parts) && design.parts.some((q) => { const t = q && (q.type || q[0]); return typeof t === 'string' && hasOwn(PARTS, t) && !!PARTS[t].airGroup; }); // [C5] (a carrier, a ship with a Hangar Deck: further astern, out of sight)
      return this.padPlace(this.state.settings.arena, team, slot, cv ? 'carrier' : kind);
    }
    const sp = this.spawnDef(spawnId);
    const mates = this.state.players.filter((p) => (p.spawn || null) === spawnId).map((p) => p.pid).sort((a, b) => a - b);
    const slot = Math.max(0, mates.indexOf(Net.me));
    if (sp.kind === 'carrier') return carrierPlacement(EARTH.carriers[sp.carrier], slot, kind);
    if (sp.id === 'faroes') {
      if (kind === 'heli') return { e: EARTH.sites.helipad.east + slot * 40, z: slot * 30, yaw: 0 };
      return { e: EARTH.sites.runway.east + slot * 230, z: 0, yaw: 0 };
    }
    return airfieldPlacement(EARTH.airfields[sp.airfield], slot, kind);
  },
  // [WP11] A helicopter started in the air (a sea arena's start: nothing to stand on): its engines started (as STAGE would)
  // and its collective at a hover, held there (hoverStep) until its player first touches the stick or the throttle, so it
  // hangs where it started for the player to fly off
  hover(v) {
    if (!v || v.kind !== 'heli' || !v.stages) return;
    if ((v.stages[v.stageIdx] || []).some((id) => { const p = v.byId.get(id); return p && p.def.thrust && p.def.air; }) && typeof Flight.stage === 'function') Flight.stage();
    const t = this.hoverThrottle(v);
    if (t == null) return;
    v.throttle = t;
    this.hoverHold = { v, alt: v.altitude(), thr: v.throttle };
  },
  // the throttle at which v's rotors hold its weight where it is (the air there: airThrust's), or null (no rotor turning)
  hoverThrottle(v) {
    const rho = airDensity(v.body, v.altitude()), r = v.radius(), g = v.body.mu / (r * r);
    let T = 0;
    for (const p of v.parts) if (p.def.air && p.def.air.kind === 'rotor' && p.active) T += p.def.thrust * 1000 * airThrust(p.def.air, rho, 0);
    return T > 0 ? clamp((v.mass * g) / T, 0.05, 1) : null;
  },
  // each frame while the hold lasts: the collective about the hover throttle (its weight now, as fuel burns) to hold the
  // height it started at; let go for good once its player touches the throttle (it is no longer what we set) or the
  // stick, or it is no longer the craft flown
  hoverStep() {
    const H = this.hoverHold, v = H && H.v, c = v && v.ctl;
    if (!H || v !== Flight.active || v.dead || Flight.destroyed || v.landed || v.throttle !== H.thr || (c && (c.v || c.h || c.r))) { this.hoverHold = null; return; }
    const t0 = this.hoverThrottle(v);
    if (t0 == null) { this.hoverHold = null; return; }
    const err = H.alt - v.altitude(), vs = v.vSpeed();
    v.throttle = H.thr = clamp(t0 * (1 + clamp(0.02 * err - 0.08 * vs, -0.3, 0.3)), 0, 1);
  },
  // A spot at the sandbox's tank yard (Props.yardPlace): our own, or the next of its eight that no other player's craft
  // stands within 10 m of (one parked on ours)
  yardSpot(slot) {
    const first = Props.yardPlace(slot), at = [], now = performance.now();
    for (const [, P] of this.peers) if (P.snap && P.snap.b === EARTH.id && now - (P.recv || 0) < 6000) at.push(mpEZ(P.snap.P[0], P.snap.P[1], P.snap.P[2], {}));
    for (let k = 0; k < 8 && at.length; k++) { const pl = k ? Props.yardPlace(slot + k) : first; if (pl && !at.some((a) => Math.hypot(a.e - pl.e, a.z - pl.z) < 10)) return pl; }
    return first;
  },
  // A spot on an arena's pad (GroundMode.placement): our own, or, when a wreck or another vehicle stands within 12 m of
  // it (we were knocked out at the start), the next of the pad's spots that is clear
  padPlace(arena, team, slot, kind) {
    const first = GroundMode.placement(arena, team, slot, kind);
    if (!first || first.air || kind === 'heli' || kind === 'drone') return first;
    const at = [], now = performance.now(), A = GroundMode.arena(arena), clear = A && A.sea ? (kind === 'carrier' ? 220 : 90) : 12; // ([WP11] at sea: a ship's length clear; [C5] a carrier's)
    for (const w of this.wrecks) if (w.v.body === EARTH && !w.v.dead) at.push(mpEZ(w.v.x, w.v.y, w.v.z, {}));
    for (const [, P] of this.peers) if (P.snap && P.snap.b === EARTH.id && now - (P.recv || 0) < 6000) at.push(mpEZ(P.snap.P[0], P.snap.P[1], P.snap.P[2], {}));
    if (!at.length) return first;
    for (let k = 0; k < 6; k++) {
      const pl = k ? GroundMode.placement(arena, team, slot + k, kind) : first;
      if (pl && !at.some((a) => Math.hypot(a.e - pl.e, a.z - pl.z) < clear)) return pl;
    }
    return first;
  },

  // ------------------------------------------------------------------ the shared world: our craft
  // kept: [rest] our carrier's plane, down safe elsewhere in her LAST FLIGHT (keepPlane): `kept` on its spawn, so the
  // host counts us flying again with no lineup slot or sortie spent (only then: every other spawn as ever)
  sendSpawn(kept) {
    const v = Flight.active;
    if (!v) return;
    this.lastParts = v.parts.length;
    this.sent = { s: 0, pv: 0, hp: 0, hpSig: '' };
    this.spawnMsg = { t: 'spawn', name: v.name, kind: v.kind, parts: this.spawnRows(v) };
    if (kept) this.spawnMsg.kept = 1;
    Net.send(this.spawnMsg);
    if (Net.isHost && this.zoned) this.priceSpawn(Net.me, mpSpawnRows(this.spawnMsg.parts, this.maxParts()), v.kind, !!kept);
    if (kept && Net.isHost && this.state) { const p = this.player(Net.me); if (p) { p.flying = true; if (this.zoned) p.alive = true; this.push(); } }
  },
  // [rest] Our carrier's plane (or helicopter), down safe somewhere else in her LAST FLIGHT (Carrier.saved): it becomes
  // our main craft in the room. Its extra goes (despawn {c}) and it is spawned again as our craft, `kept` (sendSpawn);
  // her down stays told and booked (the tickets she cost), her sinking is no longer sent (everyone else puts her under
  // as our new craft appears: onSpawn's sinkDone), and from now on the plane is streamed, hit, downed and booked as any
  // main craft (its own tickets, priced by the host from its spawn rows).
  keepPlane(v) {
    if (!this.shared || !v || v !== Flight.active || v.carrier) return false;
    if (v.craft) { this.dropExtra(v, 'despawn'); v.craft = 0; }
    this.keptShip();
    this.mainDown = false; this.downBy = 0; this.seaSink = null; this.hulk = null;
    if (this.torps && this.torps.size) this.torps.clear(); // (her torpedoes are no longer told)
    this.sendSpawn(true);
    this.setMine('flying', true); if (this.pvp) this.setMine('kind', v.kind);
    return true;
  },
  // [rest] keepPlane's: her, still going down on our screen, as everyone else will have her once the kept plane appears.
  // Her last snapshot said she was a wreck (sk 2: a wreck on every screen): one of the room's wrecks here too, as at a
  // respawn (afterUpdate's line, which stops reading her once the plane is our main craft). Else they put her under
  // (onSpawn's sinkDone, no wreck): so do we (death.js's plunge where the water is, then she is gone), so she never
  // settles on a shallow bed as a wreck nobody else has.
  keptShip() {
    const Z = this.seaSink, g = Z && Z.v;
    if (!g || g.dead || !g.parts.length) return;
    if (Z.done) { if (!Z.kept) { Z.kept = true; this.addWreck(g, Net.me); } return; }
    const D = typeof Death !== 'undefined' ? Death : null;
    if (D && D.sea && g.body && Flight.running) {
      const c = g.toWorld(g.com.x, g.com.y, g.com.z || 0), L = Terrain.locate(g.body, c.x, c.y, c.z, {});
      if (Terrain.waterAt(g.body, L.a, L.z)) { g.vx = g.vy = g.vz = 0; D.sea(g, Flight, L, c); }
    }
    g.dead = true; g.wreck = false; // (frozen on her bed here a moment before her last snapshot said so: under all the same, drawn going)
    if (Flight.vessels) Flight.vessels = Flight.vessels.filter((q) => q !== g);
  },
  // host, [rest]: a spawn marked kept is taken as one only from a player whose ship went down within her LAST FLIGHT's
  // time on the wall clock (CARRIER.KEPT: a room's LAST FLIGHT ends on it too, however slowly the sim ran there, and 15 s
  // for the landing to reach us), who had their own aircraft off her up before she went down and not lost or put away
  // since (P.air: so it is that plane, never a new one), no bigger than it was, that fits one of her Hangar Decks, and
  // who isn't flying: else it is any other spawn, priced as one. Believed once (P.air spent).
  keptOk(pid, hangars, rows, kind) {
    const p = this.player(pid), at = this.downAt && this.downAt.get(pid), P = this.peers.get(pid), A = P && P.air;
    if (!p || p.flying || at == null || typeof Carrier === 'undefined' || typeof CARRIER === 'undefined' || !Array.isArray(hangars) || !hangars.length) return false;
    if (Net.hostNow() - at > (CARRIER.KEPT + 15) * 1000 || (kind !== 'plane' && kind !== 'heli')) return false;
    if (!A || A.up > at || (A.gone != null && A.gone < at) || A.kind !== kind || !Array.isArray(rows) || rows.length > A.n) return false;
    const parts = this.partsOfRows(rows), D = parts.length ? { kind, parts } : null;
    const ok = !!D && hangars.some((k) => hasOwn(PARTS, k) && PARTS[k].airGroup && Carrier.fits(D, PARTS[k].airGroup, true).ok);
    if (ok) P.air = null;
    return ok;
  },
  // host, [rest]: a player's own aircraft off their carrier (c 1-3) put away (despawn c): when, for keptOk (a record that
  // outlives the ghost's, which goes after 15 s of silence)
  airLeft(pid, c) {
    const P = Net.isHost ? this.peers.get(pid) : null;
    if (P && P.air && P.air.c === c && P.air.gone == null) P.air.gone = Net.hostNow();
  },
  // host, a ground battle: what a player's new craft costs, from the spawn rows as everyone builds it (their armour
  // too); it prices the tickets they lose with it (never their own word). A lineup slot is used; an aircraft spends a
  // sortie point.
  priceSpawn(pid, rows, kind, kept) {
    const s = this.state, p = this.player(pid);
    if (!s || !p || !rows || s.phase !== 'battle') return false;
    const cost = designCost(rows.map((r) => ({ type: r[1], mm: r[9] })));
    this.battleCost.set(pid, cost); this.battleKind.set(pid, kind);
    p.cost = cost;
    if (p.flying || kept) return true; // (the same craft's spawn again, for someone who missed it: no new slot or sortie; [rest] nor a carrier's plane kept from her LAST FLIGHT)
    if (s.settings.respawn === 'lineup') p.slots = (p.slots || 0) | (1 << (p.slot || 0));
    if (mpAir(kind)) p.sorties = Math.max(0, (p.sorties || 0) - 1);
    return true;
  },
  // a craft's parts as spawn rows: [id, type, x, y, rot, flip, z, att (the host's id; ghosts keep ours: 0 for none or a
  // host gone), skin, mm (armour dialled thicker or thinner, only then)]
  spawnRows(v) {
    const ids = new Set(v.parts.map((p) => p.id));
    return v.parts.map((p) => {
      const r = [p.id, p.type, +p.x.toFixed(3), +p.y.toFixed(3), p.rot || 0, p.flip ? 1 : 0, +partZ(p).toFixed(3), p.att != null && p.att !== p.id && ids.has(p.att) ? p.att : 0, p.skin || 0];
      if (p.mm != null) r.push(p.mm);
      return r;
    });
  },
  // someone asks for our craft's spawn (c: our drone's, our second craft)
  resendSpawn(pid, c) {
    if (c) {
      const E = this.extra.get(c);
      if (!this.shared || !E || E.v.dead || !E.v.parts.length) return;
      Net.send(E.msg, pid);
      Net.send({ t: 'parts', ids: E.v.parts.map((p) => p.id), c }, pid);
      E.sent.hpSig = ''; E.sent.pvFull = 0;
      return;
    }
    const v = this.main();
    if (!this.shared || !this.spawnMsg || !v || Flight.destroyed || this.mainDown) return;
    Net.send(this.spawnMsg, pid);
    Net.send({ t: 'parts', ids: v.parts.map((p) => p.id) }, pid);
    if (v.radarOff) Net.send({ t: 'rdr', on: 0 }, pid); // (the spawn turned our radar on again on their screen)
    if (this.sent) { this.sent.hpSig = ''; this.sent.pvFull = 0; this.sent.hullSig = ''; } // and the damage and moving parts, with the next updates ([WP11] a ship's holes too)
  },
  // after each Flight.update: snapshots of our craft, at fixed wall-clock rates. last: our hulk's last word as it starts
  // to fall on everyone else's screen (onLocalDestroyed): everything now, whatever the clocks, though we are destroyed
  // (the parts the killing hit took, a wing's half, what burns, where it is), the snapshots stopping after it
  afterUpdate(last) {
    if (!this.shared) return;
    // (the big update's drones) our main craft (the tank while its drone is flown: inline, as mptrace's stand-in has no
    // carrier) and our second craft, each with its own clocks; a main craft's down told (announceDown) sends no more
    // (but its last word: a hulk's fall)
    const a = Flight.active, main = a && a.carrier ? a.carrier : a, S = this.sent, Z = this.seaSink;
    const sinking = !!Z && Z.v === main && !Z.done && !main.dead && performance.now() - Z.t < MP_SEA_MS; // ([WP11] our doomed ship going down: everyone sees her go, MP_SEA_MS at most)
    if (main && S && !((Flight.destroyed && !last && !sinking) || !main.parts.length) && (!this.mainDown || last || sinking)) this.stream(main, S, 0, null, last);
    if (Z && Z.done && !Z.kept && Z.v === main) { Z.kept = true; this.addWreck(main, Net.me); } // ([WP11] our sunk ship on a shallow bed: one of the room's wrecks, as on every other screen, kept at our respawn)
    if (this.extra.size) for (const [c, E] of this.extra) if (!E.v.dead && E.v.parts.length) this.stream(E.v, E.sent, c, E, false);
  },
  // One craft's updates (c: its craft index, 0 the main craft; E its extra's record): the parts it has left on a change,
  // snapshots (15 a second, a drone's 10), the moving parts' states and the health of its parts. c = 0: exactly as ever
  // (every object and its order); otherwise `c` goes last on each, and a motor's throttle in tenths.
  stream(v, S, c, E, last) {
    const now = performance.now();
    if (v.parts.length !== (E ? E.lastParts : this.lastParts)) {
      if (E) E.lastParts = v.parts.length; else this.lastParts = v.parts.length;
      const m = { t: 'parts', ids: v.parts.map((p) => p.id) };
      if (c) m.c = c;
      Net.send(m);
    }
    const ground = this.ground && !c; // (gd: the main craft's only)
    if (ground && (v.wheelsDown || v.contactTime > 0)) this.gdAt = now; // (on the ground in the last half second: it may take a zone)
    if (last || now - S.s >= (c ? (E && E.far ? MP_SNAP_FAR_MS : MP_SNAP_DRONE_MS) : MP_SNAP_MS)) { // ([C5] far: an AI aircraft of ours nobody is near)
      S.s = now;
      const r2 = (x) => Math.round(x * 100) / 100, r4 = (x) => Math.round(x * 1e4) / 1e4;
      const snap = { t: 's', th: Math.round(Net.hostNow()), b: v.body.id, P: [r2(v.x), r2(v.y), r2(v.z)], V: [r2(v.vx), r2(v.vy), r2(v.vz)],
        Q: [r4(v.q.w), r4(v.q.x), r4(v.q.y), r4(v.q.z)], W: [r4(v.av.x), r4(v.av.y), r4(v.av.z)], C: [r4(v.com.x), r4(v.com.y), r4(v.com.z || 0)],
        g: v.gearUp ? 1 : 0, l: v.landed ? 1 : 0 };
      if (ground) snap.gd = now - (this.gdAt || -1e9) < 500 ? 1 : 0;
      if (!c && typeof Ship !== 'undefined') this.seaSnap(v, snap); // [WP11] (a ship's sh, af and sk; the host's sea clock st: ship rooms only)
      if (c) snap.c = c;
      Net.send(snap);
    }
    if (last || now - S.pv >= MP_PV_MS) { // moving parts: only those that changed (all of them every 2 s)
      S.pv = now;
      const full = now - (S.pvFull || 0) > 2000, list = [];
      if (full) S.pvFull = now;
      if (!S.pvSig) S.pvSig = new Map();
      for (const p of v.parts) {
        const d = p.def;
        if (!(d.wing || d.thrust || d.weapon || d.chute || (d.wheel && d.wheel.retract) || d.ring || d.trackRadar || d.cuas || d.dock)) continue; // (a turret ring's yaw rides in aimYaw; the big update's counter-drone kit and bays: their aim, fire, rounds and lids)
        const row = [p.id, Math.round((p.deflect || 0) * 100) / 100, c ? Math.round((p.firing || 0) * 10) / 10 : Math.round((p.firing || 0) * 100) / 100, Math.round((p.ab || 0) * 100) / 100,
          p.retracted ? 1 : 0, p.sweep != null ? Math.round(p.sweep * 100) / 100 : null, Math.round((p.aimYaw || 0) * 100) / 100, Math.round((p.aimEl || 0) * 100) / 100,
          p.ammo == null ? null : p.ammo, Math.round((p.deployed || 0) * 100) / 100, p.used ? 1 : 0, p.gunOn ? 1 : 0];
        if (p.cut) row.push(p.cut); // (a 13th column: a main wing with half shot off, 1 its +z half gone, -1 its -z half; intact craft never send it)
        const sig = row.join();
        if (!full && S.pvSig.get(p.id) === sig) continue;
        S.pvSig.set(p.id, sig);
        list.push(row);
      }
      if (list.length) Net.send(c ? { t: 'pv', list, c } : { t: 'pv', list });
    }
    if (!c && v.sh && typeof Ship !== 'undefined' && (last || now - (S.hull || 0) >= MP_HULL_MS)) { // [WP11] (a ship's holes and fires, when they change; an intact ship's: nothing)
      S.hull = now;
      const h = Ship.hullMsg(v), sig = h ? JSON.stringify(h) : '';
      if (sig !== (S.hullSig || '')) { S.hullSig = sig; Net.send(h || { t: 'hull', ho: [], fi: [] }); }
    }
    if (!c && v.radarOff && !last && now - (S.rdr || 0) >= 5000) this.sendRadar(false); // (our radar off: said again every 5 s, for those who joined since; nothing while it is on; the main craft's only)
    if (last || now - S.hp >= MP_HP_MS) {
      S.hp = now;
      const list = [];
      for (const p of v.parts) if (p.hp != null) list.push(p.burn > 0 ? [p.id, Math.round(Combat.hpFrac(p) * 100), 1] : [p.id, Math.round(Combat.hpFrac(p) * 100)]); // (a 3rd column while it burns: the others draw its fire)
      const sig = list.join(';');
      if (sig !== S.hpSig) { S.hpSig = sig; Net.send(c ? { t: 'hp', list, c } : { t: 'hp', list }); }
    }
  },
  // [WP11] a ship's fields on our main craft's snapshot: sh (her telegraph and rudders), af (afloat), sk (2: our doomed ship
  // is a wreck now: the last of her snapshots); on the host's, st (its sea clock) while any hydro vessel is in play. An old
  // craft's snapshot in a room with no ship gets none of them (Combat.S.sea shut).
  seaSnap(v, snap) {
    if (v.sh) {
      const sh = Ship.snap(v);
      if (sh) { snap.sh = sh; if (v.afloat) snap.af = 1; }
      const Z = this.seaSink;
      if (Z && Z.v === v && v.wreck && !Z.done) { snap.sk = 2; Z.done = true; }
    }
    if (Net.isHost && typeof Combat !== 'undefined' && Combat.S && Combat.S.sea && Flight.running) snap.st = Math.round(Ship.seaT(Flight) * 1000) / 1000;
  },
  // our main craft: the tank while its drone is flown, else the craft we fly (or nothing)
  main() { const a = Flight.active; return a && a.carrier ? a.carrier : a; },
  // a craft of ours by its index: 0 the main one, 1-3 our drone up (its `tc`, a missile after it; [C5] or our carrier's
  // plane, 4-11 her AI aircraft); anything else the main
  mine(c) {
    if (Number.isInteger(c) && c >= 1 && c <= MP_XAI[1]) { const E = this.extra.get(c); return E && !E.v.dead ? E.v : null; }
    return this.main();
  },
  // (the big update's drones) Our drone from a tank's bay goes up in the room as our second craft: its spawn with the
  // next craft index (c, 1 -> 2 -> 3), streamed beside the tank (stream) until it docks or is lost (dropExtra). One at a
  // time: an older one still listed goes first. Never in a test flight.
  // [C5] Our carrier's plane or helicopter goes up the same way (kind its own, hg: its Hangar Deck's kind, as a drone's bay).
  sendExtra(v) {
    if (!this.shared || !v) return false;
    this.dropOwn();
    const c = this.nextC;
    this.nextC = (c % 3) + 1;
    const air = v.kind !== 'drone' && !!v.carrier; // [C5]
    const msg = { t: 'spawn', name: v.name, kind: air ? (v.kind === 'heli' ? 'heli' : 'plane') : 'drone', parts: this.spawnRows(v), c };
    if (air) { if (v.bay && hasOwn(PARTS, v.bay.type)) msg.hg = v.bay.type; } // [C5] (the Hangar Deck it came from: checked against her design there)
    else if (v.bay && hasOwn(PARTS, v.bay.type)) msg.bay = v.bay.type; // (its bay's kind: a player who never saw our tank, or saw it go down, still builds it: P4-MP-2)
    v.craft = c;
    this.extra.set(c, { v, c, msg, sent: { s: 0, pv: 0, hp: 0, hpSig: '' }, lastParts: v.parts.length });
    Net.send(msg);
    return true;
  },
  // [C5] Our carrier's AI aircraft goes up in the room (Carrier.launchAI, while the room's AI aircraft are on): its spawn
  // with the next free craft index 4-11 (c), kind plane, hg its Hangar Deck's kind; streamed as our drone is (stream, its
  // snapshots slower while nobody else is near: E.far, Carrier's mpSync) until it is struck below, lost or diverted
  // (dropExtra). Its kills are ours (combat.js ours); its loss books nothing. Carrier keeps CARRIER.MP_AI up at most.
  sendAI(v) {
    if (!this.shared || !v || v.craft) return false;
    let c = 0;
    for (let i = 0, n = MP_XAI[1] - MP_XAI[0] + 1; i < n && !c; i++) { const k = MP_XAI[0] + ((this.nextAI - MP_XAI[0] + i) % n); if (!this.extra.has(k)) c = k; }
    if (!c) return false;
    this.nextAI = c >= MP_XAI[1] ? MP_XAI[0] : c + 1;
    const msg = { t: 'spawn', name: v.name, kind: 'plane', parts: this.spawnRows(v), c };
    if (v.bay && hasOwn(PARTS, v.bay.type)) msg.hg = v.bay.type;
    v.craft = c;
    this.extra.set(c, { v, c, msg, sent: { s: 0, pv: 0, hp: 0, hpSig: '' }, lastParts: v.parts.length, ai: true });
    Net.send(msg);
    return true;
  },
  // [C5] our own second craft (a bay's drone, our carrier's plane: c 1-3) gone from the room before the next goes up; our
  // carrier's AI aircraft fly on
  dropOwn() {
    for (const [c] of [...this.extra]) if (c <= 3) { if (this.shared) Net.send({ t: 'despawn', c }); this.extra.delete(c); }
  },
  // Our second craft leaves the room: docked ('despawn'), or lost ('down': shot down, its warhead gone off, crashed, its
  // battery flat or nobody's), by: who did it (a peer's craft or their stand-in: credited by their pid; anything else
  // none). A drone shot down in the air falls on every screen (fall, the damage model's rule: its last updates first);
  // x: its warhead burst. Nothing is booked: no death, kill or ticket. Once per drone.
  dropExtra(v, how, by) {
    const c = v && v.craft, E = c ? this.extra.get(c) : null;
    if (!E || E.v !== v) return false;
    this.extra.delete(c);
    if (!this.shared) return true;
    if (how !== 'down') { Net.send({ t: 'despawn', c }); return true; }
    const pid = this.pidOf(by), P = v.toWorld(v.com.x, v.com.y, v.com.z || 0);
    const msg = { t: 'down', by: pid && pid !== Net.me ? pid : 0, P: [P.x, P.y, P.z] };
    if (v.dl && v.dl.boom) msg.x = 1;
    const fall = !!v.down && !v.dead && v.parts.length > 0 && !v.landed && v.groundAltitude() > 10;
    if (!fall) { msg.c = c; Net.send(msg); return true; }
    Promise.resolve().then(() => { // (as our main craft's last word: what the hit took, then where it goes)
      try {
        if (this.shared && !v.dead && v.parts.length && !v.landed) {
          this.stream(v, E.sent, c, E, true);
          const r1 = (x) => Math.round(x * 10) / 10;
          msg.fall = [r1(v.vx), r1(v.vy), r1(v.vz)];
        }
      } finally { msg.c = c; Net.send(msg); }
    });
    return true;
  },
  // every second craft of ours gone from the room (a new flight, back to the hangar, a respawn): despawn {c} while we
  // fly; keepDown: our main craft's down stays told (sendExtra's one-at-a-time)
  dropExtras(keepDown) {
    if (this.extra.size) for (const [c] of this.extra) if (this.shared) Net.send({ t: 'despawn', c });
    this.extra.clear();
    if (!keepDown) this.mainDown = false;
  },
  // our craft is gone (Flight.onDestroyed): tell everyone, and who did it
  onLocalDestroyed() {
    if (this.live && Flight.mp && Flight.mp.solo) { // a test flight: try again while the clock runs
      setTimeout(this.afterFall(() => {
        if (!this.live || this.phase !== 'test' || App.scene !== 'flight' || !Flight.destroyed) return;
        const g = this.ground;
        UI.modal({ kicker: g ? 'Test drive' : 'Test flight', title: g ? 'Vehicle lost' : 'Craft lost', body: '<p>Only a test: nothing is lost. Try again, or wait for the polish phase to fix what broke.</p>',
          actions: [{ label: g ? 'Drive again' : 'Fly again', primary: true, onClick: () => { if (this.phase === 'test') this.startFlight(true); } }] });
      }), 1400);
      return true;
    }
    if (!this.shared) return false;
    const s = this.state, battle = this.zoned && s.phase === 'battle';
    // (the big update's drones) a tank knocked out under its flown drone was told at once (Drone.lastFlight:
    // announceDown); its LAST FLIGHT over, only the timers are left. (mptrace's stand-in never sets mainDown.)
    const by = this.mainDown && !!Flight.carrierDown && Flight.active === Flight.carrierDown ? this.downBy || 0 : this.announceDown(Flight.active);
    // (each end screen waits for the fall and the crash: Flight.afterFall; the delays as ever)
    if (battle) { // knocked out: the Respawn panel
      Flight.ended = false;
      setTimeout(this.afterFall(() => {
        if (!this.live || !this.zoned || this.phase !== 'battle' || !Flight.destroyed) return;
        const me = this.me;
        if (me && me.alive) MPUI.respawnPanel(by);
        else { MPUI.spectate(1); UI.toast(`${by ? `Knocked out by ${this.nameOf(by)}` : 'Knocked out'}. No respawns left: spectating (${MPUI.switchWord()} to switch)`, 'warn'); }
      }), 1800);
      return true;
    }
    if (!this.pvp) { // sandbox: back to the hangar or fly again
      setTimeout(this.afterFall(() => {
        if (!this.live || App.scene !== 'flight' || !Flight.destroyed) return;
        UI.modal({ kicker: by ? `Shot down by ${this.nameOf(by)}` : 'Crashed', title: 'Craft lost', body: Flight.summaryHTML(),
          actions: [{ label: 'Back to hangar', onClick: () => { this.leaveFlight(); App.toBuild(); } }, { label: 'Fly again', primary: true, onClick: () => this.startFlight(false) }] });
      }), 1600);
      return true;
    }
    // a battle: watch the others until it's over
    Flight.ended = false;
    setTimeout(this.afterFall(() => { if (this.live && Flight.destroyed) { MPUI.spectate(1); UI.toast(`${by ? `Shot down by ${this.nameOf(by)}` : 'You crashed'}. Spectating (${MPUI.switchWord()} to switch)`, 'warn'); } }), 1800);
    return true;
  },
  // Our main craft's down, told to the room (onLocalDestroyed; the big update's drones: at once, by Drone.lastFlight,
  // when a tank is knocked out under its flown drone): who did it, the wreck it leaves or its fall, the host's
  // book-keeping. The `by` it told (kept in downBy for the end screen's words).
  announceDown(v) {
    const s = this.state, battle = this.zoned && s.phase === 'battle';
    // who did it: whoever crippled it (doomBy, death.js: an aircraft shot apart, however long it then fell or burned),
    // else the last hit within 20 s. (mptrace's stand-in craft has no doomBy, down or ko: every new read stops there.)
    const src = this.pidOf(v.doomBy) ? v.doomBy : this.pidOf(v.lastHitBy) && Flight.time - (v.lastHitAt || -99) < 20 ? v.lastHitBy : null;
    const by = src && this.pidOf(src) !== Net.me ? this.pidOf(src) : 0; // (never ourselves: our own old pieces carry our id)
    const P = v.toWorld(v.com.x, v.com.y, v.com.z || 0), msg = { t: 'down', by, P: [P.x, P.y, P.z] };
    // an aircraft shot down in the air (its pilot out, its lift or its rotor gone) falls on every screen from where it is,
    // with its velocity (fall: MP.toFall there), and crashes where it hits; a knocked-out ground vehicle on the ground
    // stays as a wreck (w) on every screen, in every mode
    const fall = !!v.down && !v.dead && v.parts.length > 0 && isAirKind(v.kind) && !v.landed && v.groundAltitude() > 10;
    const ko = v.ko, wreck = !!ko && !v.dead && v.parts.length > 0 && isGround(v.kind) && v.groundAltitude() < MP_WRECK_AGL;
    this.hulk = null;
    if (wreck) {
      msg.w = 1; if (ko.x) msg.x = 1;
      // it stops here, as it does on every other screen (a wreck is never stepped), with the turret it threw (not
      // pieces of anyone else's); a wreck of ours from the respawn on (startFlight). (death.js's settle, written out:
      // the mp loader has no death.js)
      // (review P2-GND-2/3) it joins the room's wrecks now, at the down, as it does on every other screen: the 9th
      // wreck's cap and a spawn on top of it (Death.clearSpawn) act on it here at the same moment as there
      const bits = ko.x ? Flight.vessels.filter((q) => q.tossed && !q.foreign && !q.dead && !q.remote) : null;
      this.addWreck(v, Net.me, bits);
      this.hulk = { v, bits };
    }
    if (wreck || battle) msg.why = ko ? (ko.why === 'hull' ? 'parts' : ko.why) : 'parts';
    // [WP11] a doomed ship (sunk, capsized, her magazine gone, out of action): sea { why, at }; she goes on being sent
    // while she goes down (afterUpdate: seaSink), and a wreck on a shallow bed stays one on every screen (sk)
    if (v.sh && v.fate && typeof Ship !== 'undefined') { const d = Ship.downSea(v); if (d) { msg.sea = d; this.seaSink = { v, t: performance.now(), done: false }; } }
    // falling: the last word waits for the hit under way to end (a hit message's later rows, the rest of a blast's
    // parts: what they take here goes there too), at the end of this task; first everything that hit changed (the
    // parts it took, a wing's half, what burns, where it is), then the down with where it goes. Crashed by then: no fall.
    if (fall) Promise.resolve().then(() => this.lastWord(v, msg));
    else Net.send(msg);
    if (Net.isHost) this.recordDown(Net.me, by);
    this.mainDown = true; this.downBy = by;
    return by;
  },
  // our hulk's down with its fall (onLocalDestroyed), sent once whatever happens
  lastWord(v, msg) {
    try {
      if (this.shared && Flight.active === v && !v.dead && v.parts.length && !v.landed) {
        this.afterUpdate(true);
        const r1 = (x) => Math.round(x * 10) / 10;
        msg.fall = [r1(v.vx), r1(v.vy), r1(v.vz)];
      }
    } finally { Net.send(msg); }
  },
  // an end screen's timer callback that waits, once due, for our falling hulk to crash (Flight.afterFall: 1.2 s after
  // the crash, at most 10 s after the death), then runs go
  afterFall(go) { return () => (typeof Flight.afterFall === 'function' ? Flight.afterFall(go) : go()); },
  // the player a craft stands for: a peer's ghost, the stand-in a hit message makes, their falling hulk or its pieces
  // on our screen (foreign); else 0
  pidOf(o) { return (o && (o.remote || o.foreign)) || 0; },
  // host: book-keeping for a craft lost
  recordDown(pid, by) {
    const s = this.state, p = this.player(pid);
    if (!s || !p || !p.flying) return;
    p.flying = false;
    if (Net.isHost) (this.downAt || (this.downAt = new Map())).set(pid, Net.hostNow()); // ([rest] when: a carrier's plane kept from her LAST FLIGHT must come within it, keptOk)
    const ground = this.zoned && s.phase === 'battle' && s.obj;
    if (s.phase === 'battle' && !ground) p.alive = false;
    p.deaths++;
    const k = by && by !== pid ? this.player(by) : null;
    if (ground) { // the team pays for it in tickets, priced from its spawn rows here (x1.5 for an aircraft); back in 5 s
      const kind = this.battleKind.get(pid) || p.kind;
      GroundMode.death(s.obj, p.team, this.battleCost.get(pid) || 0, kind === 'drone' ? 'drone' : mpAir(kind)); // (a drone flown alone: 10 + cost / 2,500)
      if (mpAir(kind)) p.sortieEnd = Net.hostNow();
      if (k && k.team !== p.team) { k.score = (k.score || 0) + 3; k.sorties = (k.sorties || 0) + 1; }
      p.respawnAt = Net.hostNow() + 5000;
      p.alive = this.canRespawn(p);
      if (k) { k.kills++; this.feed(`${k.name} ⟶ ${p.name}`); } else this.feed(mpAir(kind) ? `${p.name} crashed` : kind === 'ship' ? `${p.name} went down` : `${p.name} is out`);
      if (this.gt) this.gt.sig = ''; // (the tickets went out with this state)
    } else if (k) { k.kills++; this.feed(`${k.name} ⟶ ${p.name}`); } else this.feed(`${p.name} crashed`);
    if (s.phase === 'battle') this.checkWin();
    this.push();
  },

  // ------------------------------------------------------------------ the shared world: everyone else
  peer(pid) {
    let P = this.peers.get(pid);
    if (!P) { P = { ghost: null, snap: null, gun: {}, design: null }; this.peers.set(pid, P); }
    return P;
  },
  // a player's second craft (the big update's drones: c, its index): its record in P.x (c -> { c, design, ghost, snap,
  // recv, asked, gun }), its ghost (main ghost P.ghost: c 0)
  ghostOf(pid, c) { const P = this.peers.get(pid); return !P ? null : c ? ((P.x && P.x.get(c)) || {}).ghost || null : P.ghost; },
  onSpawn(m) {
    if (m.c !== undefined) return this.onExtraSpawn(m); // (a second craft: a drone from their tank's bay)
    const parts = mpSpawnRows(m.parts, this.maxParts());
    if (!parts) return;
    const P = this.peer(m.f);
    const hg = m.kept === 1 && Net.isHost ? (P.design && Array.isArray(P.design.parts) ? P.design.parts.map((r) => r[1]).filter((k) => hasOwn(PARTS, k) && PARTS[k].airGroup) : P.hangars) : null; // ([rest] her Hangar Decks, before her design goes)
    if (P.sink) this.sinkDone(m.f, P, false); // [WP11] (their old ship, still going down: under now)
    this.dropGhost(m.f, false);
    P.design = { kind: typeof m.kind === 'string' && hasOwn(VEHICLE_KINDS, m.kind) ? m.kind : 'plane', parts, name: shipName(m.name) }; // (never the raw message) [WP16a] (name: her design's, as her transom carries it: shipName's capitals, digits, spaces and hyphens, 14 at most; geometry only, never HTML)
    P.bays = parts.map((r) => r[1]).filter((k) => hasOwn(PARTS, k) && PARTS[k].dock); // (kept past its down: its LAST FLIGHT's drone still comes from one)
    P.hangars = parts.map((r) => r[1]).filter((k) => hasOwn(PARTS, k) && PARTS[k].airGroup); // ([rest] the same for a carrier's Hangar Decks: her LAST FLIGHT's plane, and her orphans, still come from one; and a kept plane, keptOk)
    P.snap = null;
    P.fresh = true; // (a new craft: a wreck its first snapshot puts it on top of starts sinking, as on its owner's screen)
    P.radarOff = false; // (a new craft starts with its radar on: its owner says otherwise with 'rdr')
    if (Flight.running && Flight.mp && !Flight.mp.solo) this.buildGhost(m.f);
    if (Net.isHost && this.state) {
      const p = this.player(m.f), kept = !!hg && this.keptOk(m.f, hg, parts, P.design.kind); // ([rest] a carrier's plane kept from her LAST FLIGHT)
      const priced = this.zoned && this.priceSpawn(m.f, parts, P.design.kind, kept); // (a ground battle: priced here; [WP11] a naval one too)
      if (p && (!p.flying || priced)) { p.flying = true; if (kept && this.zoned) p.alive = true; this.push(); }
    }
  },
  // A peer's drone from their tank's bay (spawn with c), their second craft: taken only as a drone (40 parts at most) that
  // fits one of the bays of the craft they fight in (their own main design: Drone.fits, so a forged one can't put a
  // fighter in the air beside their tank). It replaces any other of theirs; nothing is priced, booked or counted.
  onExtraSpawn(m) {
    const c = mpC(m);
    if (c > 0 && (m.kind === 'plane' || m.kind === 'heli')) return this.onAirSpawn(m, c); // [C5] (an aircraft off their carrier)
    if (c <= 0 || c > 3 || m.kind !== 'drone' || typeof Drone === 'undefined') return;
    const rows = mpSpawnRows(m.parts, DRONE.MAX_PARTS), P = this.peers.get(m.f);
    if (!rows || !rows.length || !P) return;
    // the bays it may come from: the owner's tank's, when we know it; else (a late joiner, or the tank's down seen: its
    // design gone, and never sent again) the bay the spawn names, a real bay part (P4-MP-2)
    const docks = P.design && Array.isArray(P.design.parts) ? P.design.parts.map((r) => r[1]) : (P.bays || []).concat(typeof m.bay === 'string' ? [m.bay] : []);
    const parts = this.partsOfRows(rows), D = parts.length ? { kind: 'drone', parts } : null;
    const free = !!this.state && this.state.mode === 'sandbox'; // (a sandbox room: a bay takes a drone of any price, as the sender's does)
    if (!D || !docks.some((k) => hasOwn(PARTS, k) && PARTS[k].dock && Drone.fits(D, PARTS[k].dock, free).ok)) return;
    for (const k of [1, 2, 3]) { this.airLeft(m.f, k); this.dropExtraGhost(m.f, k); } // (one at a time: an older one, and this one's old ghost, go; [C5] their carrier's AI aircraft fly on)
    if (!P.x) P.x = new Map();
    const E = { c, design: { kind: 'drone', parts: rows }, ghost: null, snap: null, recv: performance.now(), asked: 0, gun: {} }; // (recv: silent 15 s from its spawn, it goes)
    P.x.set(c, E);
    if (Flight.running && Flight.mp && !Flight.mp.solo) this.buildGhost(m.f, E);
  },
  // [C5] A peer's aircraft off their carrier (spawn with c and kind plane or heli): c 1-3 the one they fly (one at a time,
  // with their drone), c 4-11 one of her AI aircraft (a plane; only while this room's AI aircraft are on, and at most
  // CARRIER.MP_AI of theirs up at once). Taken only from a player whose ship has a Hangar Deck it fits (Carrier.fits: the
  // hangar's kinds, span, length and weight; a cockpit, no ship part, CARRIER.MAX_PARTS at most), the hangar named (hg)
  // when we never saw their ship or saw her go down. Nothing is priced, booked or counted.
  onAirSpawn(m, c) {
    if (typeof Carrier === 'undefined' || typeof CARRIER === 'undefined') return;
    const ai = c >= MP_XAI[0];
    if (ai && (m.kind !== 'plane' || !this.aiAir())) return;
    const rows = mpSpawnRows(m.parts, CARRIER.MAX_PARTS), P = this.peers.get(m.f);
    if (!rows || !rows.length || !P) return;
    if (P.design && Array.isArray(P.design.parts)) P.hangars = P.design.parts.map((r) => r[1]).filter((k) => hasOwn(PARTS, k) && PARTS[k].airGroup); // (kept past her down: her LAST FLIGHT's plane and her orphans still come from one)
    const hangars = P.design && Array.isArray(P.design.parts) ? P.hangars : (P.hangars || []).concat(typeof m.hg === 'string' && hasOwn(PARTS, m.hg) && PARTS[m.hg].airGroup ? [m.hg] : []);
    const parts = this.partsOfRows(rows), D = parts.length ? { kind: m.kind, parts } : null;
    if (!D || !hangars.some((k) => Carrier.fits(D, PARTS[k].airGroup, true).ok)) return;
    if (!P.x) P.x = new Map();
    if (ai) {
      const up = [...P.x.values()].filter((E) => E.c >= MP_XAI[0] && E.c !== c).length;
      if (up >= CARRIER.MP_AI) return; // (a forged fifth: refused)
      this.dropExtraGhost(m.f, c);
    } else for (const k of [1, 2, 3]) this.dropExtraGhost(m.f, k);
    const E = { c, design: { kind: m.kind, parts: rows }, ghost: null, snap: null, recv: performance.now(), asked: 0, gun: {}, ai };
    P.x.set(c, E);
    if (!ai && Net.isHost) P.air = { c, kind: m.kind, n: rows.length, up: Net.hostNow(), gone: null }; // [rest] (their own aircraft up: what a kept spawn must be, keptOk)
    if (Flight.running && Flight.mp && !Flight.mp.solo) this.buildGhost(m.f, E);
  },
  // R: a record with a design and a snapshot (the peer's own for their main craft; E for their drone)
  buildGhost(pid, E) {
    const R = E || this.peers.get(pid);
    if (!R || !R.design || R.ghost) return;
    const v = this.vesselOf(R.design.parts, R.design.kind, pid);
    if (!v) return;
    v.sas = 'off';
    for (const p of v.parts) if (p.def.weapon) p.ammo = p.def.weapon.ammo; // (kept in step by the owner's part states)
    v.hiddenUntilSnap = true;
    if (E) { v.craft = E.c; v.name = `${this.nameOf(pid)}'s ${E.ai ? 'AI ' : ''}${R.design.kind === 'drone' ? 'drone' : R.design.kind === 'heli' ? 'helicopter' : 'plane'}`; } // (text only: never innerHTML; [C5] their carrier's aircraft)
    if (v.sh && typeof Ship !== 'undefined') Ship.ghost(v, R.design.parts); // [WP11] (a ship: afloat when her snapshots say so; her draft when a torpedo first needs it, once a design)
    R.ghost = v;
    if (R.snap) this.poseGhost(R, 0, true);
  },
  // A player's craft (remote: pid) from clean spawn rows (mpSpawnRows), in depth and along att (the owner's own joints)
  vesselOf(rows, kind, pid) {
    const parts = this.partsOfRows(rows);
    if (!parts.length) return null;
    const v = new Vessel(parts, buildAdjacency(parts), EARTH);
    v.kind = hasOwn(VEHICLE_KINDS, kind) ? kind : 'plane';
    v.name = this.nameOf(pid);
    v.remote = pid;
    v.rebuildGroups();
    return v;
  },
  // parts from clean spawn rows (mpSpawnRows), with the owner's ids and joints
  partsOfRows(rows) {
    const parts = [];
    for (const [id, type, x, y, rot, flip, z, att, skin, mm] of rows) { // (clean: see mpSpawnRows)
      const p = makePart(type, x, y, { flip: !!flip, rot, z, skin: skin || null });
      p.id = id; p.att = att || null;
      if (mm != null) p.mm = mm;
      parts.push(p);
    }
    return parts;
  },
  // A player's second craft out of our world: c (0: every one of theirs), its record too (docked, down, gone silent,
  // the player gone)
  dropExtraGhost(pid, c) {
    const P = this.peers.get(pid);
    if (!P || !P.x) return;
    for (const [k, E] of [...P.x]) {
      if (c && k !== c) continue;
      if (E.ghost) { E.ghost.dead = true; if (Flight.vessels) Flight.vessels = Flight.vessels.filter((v) => v !== E.ghost); E.ghost = null; }
      P.x.delete(k);
    }
  },
  // Take a player's craft out of our world (it comes back from their design and snapshots when we fly again). Their
  // main craft's (their drone's: dropExtraGhost; it flies on while the tank it came from is knocked out)
  dropGhost(pid, boom) {
    const P = this.peers.get(pid);
    if (!P) return;
    if (P.ghost) {
      if (boom && Flight.running) { const g = P.ghost; FX.explosion(g.body, g.toWorld(g.com.x, g.com.y, g.com.z || 0), { x: g.vx * 0.3, y: g.vy * 0.3, z: g.vz * 0.3 }, 4, true); }
      P.ghost.dead = true;
      if (Flight.vessels) Flight.vessels = Flight.vessels.filter((v) => v !== P.ghost);
      if (Flight.spectate === P.ghost) { Flight.spectate = null; setTimeout(() => { if (this.live && Flight.destroyed && !Flight.spectate) MPUI.spectate(1); }, 1500); }
      P.ghost = null;
    }
    P.gun = {};
  },
  dropAllGhosts() {
    for (const pid of [...this.peers.keys()]) {
      this.dropGhost(pid, false);
      const P = this.peers.get(pid);
      if (P && P.x) for (const E of P.x.values()) if (E.ghost) { E.ghost.dead = true; E.ghost = null; } // (their drones come back from their designs and snapshots too)
    }
    if (Flight.vessels) Flight.vessels = Flight.vessels.filter((v) => !v.remote);
  },
  onSnap(m) {
    if (!mpNums(m.P, 3) || !mpNums(m.V, 3) || !mpNums(m.Q, 4) || !mpNums(m.W, 3) || !(mpNums(m.C, 3) || mpNums(m.C, 2)) || !Number.isFinite(m.th) || !mpBody(m.b)) return;
    if (!(Math.hypot(...m.Q) > 0.5)) return;
    const c = mpC(m);
    if (c) { // (their drone's: its own record; missed its spawn, ask for it, every 3 s at most)
      if (c < 0) return;
      const P = this.peer(m.f), E = P.x && P.x.get(c), now = performance.now();
      if (!E) {
        const A = P.xAsked || (P.xAsked = {});
        if (this.shared && now - (A[c] ?? -1e9) > 3000) { A[c] = now; Net.send({ t: 'want', c }, m.f); }
        return;
      }
      E.snap = m; E.recv = now;
      if (!E.ghost && Flight.running && Flight.mp && !Flight.mp.solo) this.buildGhost(m.f, E);
      return;
    }
    const P = this.peer(m.f);
    P.snap = m; P.recv = performance.now();
    if (m.f === 1 && !Net.isHost && typeof m.st === 'number' && typeof Ship !== 'undefined' && Flight.running) { Ship.slew(m.st, Flight, (Net.hostNow() - m.th) / 1000); this.seaClk = true; } // [WP11] (the host's sea clock: ours slews to it; a number only)
    if (!P.design && this.shared && P.recv - (P.asked || 0) > 3000) { P.asked = P.recv; Net.send({ t: 'want' }, m.f); }
    if (!P.ghost && P.design && Flight.running && Flight.mp && !Flight.mp.solo) this.buildGhost(m.f);
  },
  // dead reckoning: where the owner's craft should be now, from its last snapshot; then ease the ghost there
  poseGhost(P, dt, snap) {
    const g = P.ghost, S = P.snap;
    if (!g || !S) return;
    if (S.b !== g.body.id) g.body = mpBody(S.b) || g.body;
    const age = clamp((Net.hostNow() - S.th) / 1000, 0, 0.75), SV = g.sh && typeof Ship !== 'undefined' ? Ship.netVW(g, S) : S; // ([WP11] a ship's speed and spin as a ship's can be)
    const tx = S.P[0] + SV.V[0] * age, ty = S.P[1] + SV.V[1] * age, tz = S.P[2] + SV.V[2] * age;
    const W = SV.W, wl = Math.hypot(W[0], W[1], W[2]);
    let tq = quat(S.Q[0], S.Q[1], S.Q[2], S.Q[3]);
    if (wl > 1e-6) tq = qnorm(qmul(tq, qaxis(W[0] / wl, W[1] / wl, W[2] / wl, wl * age))); // body-frame spin
    const ex = tx - g.x, ey = ty - g.y, ez = tz - g.z, err = Math.hypot(ex, ey, ez), first = g.hiddenUntilSnap;
    if (snap || g.hiddenUntilSnap || err > 60) { g.x = tx; g.y = ty; g.z = tz; g.q = tq; g.hiddenUntilSnap = false; }
    else {
      const k = Math.min(1, dt * 10);
      g.x += ex * k; g.y += ey * k; g.z += ez * k;
      g.q = qnorm(qslerp(g.q, tq, Math.min(1, dt * 14)));
    }
    g.vx = SV.V[0]; g.vy = SV.V[1]; g.vz = SV.V[2];
    g.av = v3(W[0], W[1], W[2]);
    const c0 = g.com0 || (g.com0 = { ...g.com }), C = S.C; // (fuel moves it, but never off the craft: a forged one would move the hit boxes away)
    if (Math.hypot(C[0] - c0.x, C[1] - c0.y, (C[2] || 0) - (c0.z || 0)) <= (g.reach || 30) + 1) g.com = { x: C[0], y: C[1], z: C[2] || 0 };
    g.gearUp = !!S.g; g.landed = !!S.l;
    if (g.sh && typeof Ship !== 'undefined') Ship.unsnap(g, S); // [WP11] (a ship: her telegraph, rudders, afloat)
    g.lastSeen = P.recv;
    // a craft just spawned (its first snapshot since its spawn) on top of a wreck: the wreck starts sinking, as its owner
    // saw at its start (death.js clearSpawn)
    if (first && P.fresh) { P.fresh = false; if (typeof Death !== 'undefined') Death.clearSpawn(g.body, g.toWorld(g.com.x, g.com.y, g.com.z || 0)); }
  },
  // before each Flight.update: put every ghost where it should be and make sure the flight lists it
  beforeUpdate(dt) {
    if (this.hoverHold) this.hoverStep(); // [WP11] (a helicopter that joined over the sea, hovering until its player flies it)
    if (!this.shared) return;
    const list = Flight.vessels;
    for (const [pid, P] of this.peers) {
      if (P.x && P.x.size) this.extrasUpdate(pid, P, dt, list); // (their drone: it flies on whatever became of their tank)
      try {
        if (P.sink && this.sinkStep(pid, P, dt)) continue; // [WP11] (their doomed ship going down: posed from her snapshots until she is gone or a wreck)
        if (!P.ghost && P.design && P.snap) this.buildGhost(pid);
        const g = P.ghost;
        if (!g) continue;
        if (performance.now() - (P.recv || 0) > 6000) { g.vx = g.vy = g.vz = 0; continue; } // silent: it stays where it was
        this.poseGhost(P, dt, false);
        if (!g.dead && g.parts.length && !list.includes(g)) list.push(g);
        if (g._ease) this.easeTurrets(g, dt);
      } catch (e) { console.error(e); this.dropGhost(pid, false); P.design = null; P.snap = null; }
    }
    // radar locks time out
    for (const [pid, t] of this.rwr) if (performance.now() - t > 2500) this.rwr.delete(pid);
    // watching a peer's hulk fall (toFall): once it has crashed, on to the next player 1.5 s later
    const sp = Flight.spectate;
    if (sp && sp.foreign && sp.dead && !this.specT) this.specT = setTimeout(() => { this.specT = 0; if (Flight.spectate && Flight.spectate.dead) { Flight.spectate = null; if (this.live && Flight.destroyed) MPUI.spectate(1); } }, 1500);
    // the wrecks on the field stay in the flight (a respawn rebuilt its list) until they go: five minutes, the last 6 s
    // sinking (or sooner, sunk for the cap or a spawn on top of them)
    if (this.wrecks.length) {
      const now = performance.now();
      for (const w of [...this.wrecks]) {
        if (w.v.dead || this.sinkWreck(w, now)) { this.dropWreck(w); continue; }
        if (!list.includes(w.v)) list.push(w.v);
        if (w.bits) for (const q of w.bits) if (!q.dead && q.parts.length && !list.includes(q)) list.push(q); // (its thrown turret)
      }
    }
  },
  // (the big update's drones) a peer's second craft each frame: built once its spawn and a snapshot are in, posed, listed;
  // silent 6 s it stays where it was, 15 s it is gone
  extrasUpdate(pid, P, dt, list) {
    const now = performance.now();
    for (const [c, E] of [...P.x]) {
      try {
        if (now - (E.recv || 0) > 15000) { this.dropExtraGhost(pid, c); continue; }
        if (!E.ghost && E.design && E.snap) this.buildGhost(pid, E);
        const g = E.ghost;
        if (!g) continue;
        if (now - (E.recv || 0) > 6000) { g.vx = g.vy = g.vz = 0; continue; }
        this.poseGhost(E, dt, false);
        if (!g.dead && g.parts.length && !list.includes(g)) list.push(g);
        if (g._ease) this.easeTurrets(g, dt);
      } catch (e) { console.error(e); this.dropExtraGhost(pid, c); }
    }
  },
  // A ghost's turrets and guns (the ground update's parts) ease toward the angles in its part states, so they don't
  // step five times a second; the renderer and our hit tests both see the eased pose
  easeTurrets(g, dt) {
    const k = 1 - Math.exp(-12 * Math.max(0, dt));
    for (const p of g._ease) {
      p.aimYaw += wrapAngle(p.aimYawT - p.aimYaw) * k;
      p.aimEl += (p.aimElT - p.aimEl) * k;
    }
  },
  onPartVis(m) {
    const c = mpC(m), g = c < 0 ? null : this.ghostOf(m.f, c); // (c: their drone's)
    if (!g || !Array.isArray(m.list)) return;
    const by = new Map(g.parts.map((p) => [p.id, p]));
    let cuts = null; // (half wings this message cuts: all at once, after the rows)
    for (const row of m.list) {
      if (!Array.isArray(row)) continue;
      const [id, defl, fire, ab, ret, sweep, ay, ae, ammo, dep, used, gun] = row.map((x) => (x == null || Number.isFinite(x) ? x : 0));
      const p = by.get(id);
      if (!p) continue;
      p.deflect = defl; p.firing = fire; p.ab = ab; p.retracted = !!ret;
      if (sweep != null) p.sweep = sweep;
      if (p.def.gv) { // (eased toward: easeTurrets; the first angles taken as they are)
        const y = wrapAngle(ay || 0), e = clamp(ae || 0, -1.6, 1.6); // (a turn is a turn; no gun points past straight up)
        if (p.aimYawT == null) { p.aimYaw = y; p.aimEl = e; (g._ease || (g._ease = [])).push(p); }
        p.aimYawT = y; p.aimElT = e;
      } else { p.aimYaw = ay; p.aimEl = ae; } // (an old turret: as ever)
      if (ammo != null) p.ammo = ammo;
      p.deployed = dep; p.used = !!used; p.gunOn = !!gun;
      if (p.def.thrust) p.active = fire > 0;
      const c = row[12]; // (the big update: a main wing with half shot off, the half that went; never undone)
      if ((c === 1 || c === -1) && !p.cut && p.def.wing && !p.def.wing.control && isAirKind(g.kind)) (cuts || (cuts = [])).push([p, c]);
    }
    if (cuts) this.cutHalves(m.f, g, cuts);
  },
  // A peer's aircraft lost half a main wing (its pv row's 13th column): the ghost's wing shows the half that is left
  // (parts3d cuts its model), and the half that went falls here as a piece of our own physics (foreign: a picture),
  // burning nothing, within 3 km of the camera; our HUD says WING OFF when it was our doing (a hit of ours in 8 s).
  // (review MP-P2-2) every cut of one message at once: the ghost rebuilt once, at most 6 halves falling (onParts'
  // cap), one WING OFF: a forged message cutting every wing of a 600-part craft cost 3 s and left 581 vessels
  cutHalves(pid, g, cuts) {
    for (const [p, c] of cuts) {
      p.cut = c;
      const mh = Combat.maxHp(p.def);
      if (p.hp != null) p.hp = Math.min(p.hp, 0.5 * mh); // (its health is the half's from now: the rows say so)
    }
    g.rebuildGroups();
    if (this.near(g)) for (const [p, c] of cuts.slice(0, 6)) {
      const q = makePart(p.type, p.x, p.y, { flip: p.flip, rot: p.rot, z: p.z, skin: p.skin });
      q.cut = -c; q.hp = 1;
      if (p.fuel != null) { q.fuel = p.fuel / 2; p.fuel /= 2; }
      this.chip(g, [q], pid);
    }
    this.lostByMe(g, 'WING OFF');
  },
  onParts(m) {
    const c = mpC(m), g = c < 0 ? null : this.ghostOf(m.f, c); // (c: their drone's; never their main craft's)
    if (!g || !Array.isArray(m.ids)) return;
    const keep = new Set(m.ids);
    const gone = g.parts.filter((p) => !keep.has(p.id));
    if (!gone.length) return;
    for (const p of gone) {
      const zs = partZs(p), vel = { x: g.vx, y: g.vy, z: g.vz }; // (each of a pair)
      for (const z of zs) { const wp = g.toWorld(p.x, p.y, z); FX.sparks(g.body, wp, vel, 12 / zs.length); FX.puff(g.body, wp, vel, 6 / zs.length, '#cfd5dc'); }
    }
    // (the big update) what came off falls here too, as pieces of our own physics, before the ghost lets go of them
    if (this.near(g)) this.chips(g, g.sh ? gone.filter((p) => !p.def.hull) : gone, m.f); // ([WP11] a ship's hull broken off: its owner sinks it, here it goes with its sparks)
    if (isAirKind(g.kind)) { // (our HUD's word for a loss of ours: a hit of ours on it in the last 8 s)
      if (gone.some((p) => p.def.wing && !p.def.wing.control)) this.lostByMe(g, 'WING OFF');
      else if (gone.some((p) => (p.def.wing && p.def.wing.control) || p.def.shape === 'vtail' || p.def.fin)) this.lostByMe(g, 'TAIL OFF');
      if (gone.some((p) => p.def.air && p.def.air.kind === 'rotor')) this.lostByMe(g, 'ROTOR OFF');
    }
    g.parts = g.parts.filter((p) => keep.has(p.id));
    for (const p of g.parts) if (p.att != null && !keep.has(p.att)) p.att = null; // (its host broke off)
    for (const id of [...g.adj.keys()]) if (!keep.has(id)) g.adj.delete(id);
    if (g.plated) { // (a lost ring stops turning what is left of its turret)
      for (const s of g.adj.values()) for (const id of [...s]) if (!keep.has(id)) s.delete(id);
      g.byId = new Map(g.parts.map((p) => [p.id, p]));
      Aim.groups(g);
      if (g._ease) g._ease = g._ease.filter((p) => keep.has(p.id));
    }
  },
  onHp(m) {
    const c = mpC(m), g = c < 0 ? null : this.ghostOf(m.f, c);
    if (!g || !Array.isArray(m.list)) return;
    const by = new Map(g.parts.map((p) => [p.id, p])), air = isAirKind(g.kind);
    let lit = false;
    for (const row of m.list) {
      if (!Array.isArray(row)) continue;
      const p = by.get(row[0]);
      if (!p || !Number.isFinite(row[1])) continue;
      p.hp = (clamp(row[1], 0, 100) / 100) * Combat.maxHp(p.def) * (p.cut ? 0.5 : 1); // (a wing with half shot off: the half's own health)
      if (air && !p.def.gv) { const b = row[2] === 1 ? 1 : 0; if (b && !(p.burn > 0)) lit = true; p.burn = b; } // (a 3rd column: it burns; its owner runs the fire, we draw it)
    }
    if (lit) this.lostByMe(g, 'ON FIRE');
  },
  // is a ghost near enough the camera for its falling pieces (3 km)?
  near(g) { return Flight.running && typeof Flight.dist === 'function' && typeof Flight.absPos === 'function' && !!Flight.camAbs && Flight.dist(Flight.absPos(g), Flight.camAbs) < 3000; },
  // our HUD's banner for a peer's aircraft's loss when a hit of ours on it landed in the last 8 s (death.js's feedback)
  lostByMe(g, text) {
    if (typeof Death !== 'undefined' && g.hitByMeAt != null && performance.now() - g.hitByMeAt < DEATH.hitWin * 1000) Death.feedback(text, Flight);
  },
  // The parts a peer's craft lost (onParts: gone) fall here as pieces of our own physics: in
  // connected sets (over the ghost's joints), the 6 heaviest, each placed and moving as the craft breaking in two
  // places its pieces (Vessel.splitComponents). The part objects move into the pieces (their ids are the owner's: a
  // hit message naming them lands nowhere, the pieces are foreign). An aircraft's fall and crash (hulk), a ground
  // vehicle's lie and sink away (junk): death.js
  chips(g, gone, pid) {
    const ids = new Set(gone.map((p) => p.id)), left = new Set(ids), sets = [];
    while (left.size) {
      const id0 = left.values().next().value, set = [], todo = [id0];
      left.delete(id0);
      while (todo.length) {
        const id = todo.pop();
        set.push(id);
        for (const n of g.adj.get(id) || []) if (left.has(n)) { left.delete(n); todo.push(n); }
      }
      sets.push(gone.filter((p) => set.includes(p.id)));
    }
    const mass = (ps) => ps.reduce((s, p) => s + (p.def.mass || 0) + (p.fuel || 0), 0);
    sets.sort((a, b) => mass(b) - mass(a));
    for (const ps of sets.slice(0, 6)) this.chip(g, ps, pid);
  },
  // one piece of a peer's craft (parts ps, off ghost g) falling on our screen
  chip(g, ps, pid) {
    const ids = new Set(ps.map((p) => p.id)), adj = new Map(), air = isAirKind(g.kind);
    const burnT = typeof FIRE !== 'undefined' ? FIRE.t0 + FIRE.tSpan / 2 : 15;
    for (const p of ps) {
      adj.set(p.id, new Set([...(g.adj.get(p.id) || [])].filter((id) => ids.has(id))));
      if (p.att != null && !ids.has(p.att)) p.att = null;
      if (p.def.thrust) { p.active = false; p.firing = 0; }
      if (p.def.control) p.ko = true;
      if (p.burn > 0) p.burn = burnT; // (it burns on as it falls: a picture)
    }
    const v = new Vessel(ps, adj, g.body);
    const rel = qrot(g.q, v.com.x - g.com.x, v.com.y - g.com.y, (v.com.z || 0) - (g.com.z || 0));
    v.x = g.x + rel.x; v.y = g.y + rel.y; v.z = g.z + rel.z;
    const pv = g.pointVel(rel);
    v.vx = pv.x; v.vy = pv.y; v.vz = pv.z;
    v.q = quat(g.q.w, g.q.x, g.q.y, g.q.z); v.av = v3(g.av.x, g.av.y, g.av.z);
    v.kind = g.kind; v.name = 'Debris'; v.isDebris = true; v.throttle = 0; v.sas = 'off'; v.foreign = pid;
    if (air) v.hulk = Flight.time || 0; else v.junkAt = Flight.time || 0;
    v.rebuildGroups();
    if (Flight.vessels) Flight.vessels.push(v);
    return v;
  },
  onDown(m) {
    if (m.c !== undefined) return this.onExtraDown(m); // (their drone: nothing booked)
    const P = this.peers.get(m.f), ground = this.zoned, at = mpNums(m.P, 3) ? { x: m.P[0], y: m.P[1], z: m.P[2] } : null; // (a down with no place: no blast, the rest as ever)
    const g = P && P.ghost, kind = (P && P.design && P.design.kind) || (g && g.kind);
    if (m.sea !== undefined && typeof Ship !== 'undefined' && this.downSea(m, P, g)) return; // [WP11] (a ship doomed: she goes down on every screen)
    // a knocked-out ground vehicle (w) stays as a wreck, on every screen, in every mode; an ammunition detonation (x)
    // throws its turret here too. (Never an aircraft's, nor one in the sky or never seen yet: that one goes. Its owner
    // sends w on the ground only: the margin is for the ghost's lag.)
    const hulk = m.w === 1 && g && isGround(kind) && Flight.running && !g.dead && g.parts.length && !g.hiddenUntilSnap && g.groundAltitude() < MP_WRECK_AGL * 3 ? g : null;
    // an aircraft shot down in the air (fall: its velocity, 0.1 m/s) falls here too, from where its owner says, and
    // crashes where it hits: a hulk of our own physics, no longer theirs (toFall). Only a ghost we have seen fly, and a
    // velocity a craft could have
    const fall = !hulk && mpNums(m.fall, 3) && Math.hypot(m.fall[0], m.fall[1], m.fall[2]) <= 2000 && g && isAirKind(kind) && Flight.running && !g.dead && g.parts.length && !g.hiddenUntilSnap ? g : null;
    if (g && Flight.running && at && !fall) {
      const D = typeof Death !== 'undefined' ? Death : null, vel = { x: g.vx * 0.3, y: g.vy * 0.3, z: g.vz * 0.3 };
      if (hulk && D) D.deathFX(g, Flight, m.x === 1 ? 'ammo' : 'ko', undefined, at); // (the death its owner saw: a detonation, or a knock-out's fire)
      else if (D && isAirKind(kind) && !g.hiddenUntilSnap && (g.groundAltitude() < 30 || this.aglAt(g.body, at) < 30)) this.crashAt(g, at); // (it crashed: the fireball its owner saw, and the crash site)
      else if (D && D.seaDown && isGround(kind) && !hulk && !g.hiddenUntilSnap && D.seaDown(g, Flight, at)) { /* (sea crash fix: a ground vehicle that went under on its owner's screen goes under here too: render3d draws its ghost sinking) */ }
      else {
        FX.explosion(g.body, at, vel, hulk && m.x !== 1 ? 2.5 : hulk ? 6 : 5, airDensity(g.body, g.altitude()) > 0.01); // (mid-air, never seen, or no damage model: as ever)
        if (Flight.dist(Flight.absPos(g), Flight.camAbs) < 4000) Sound.explode();
      }
    }
    if (hulk) {
      P.ghost = null; P.gun = {};
      if (Flight.spectate === g) { Flight.spectate = null; setTimeout(() => { if (this.live && Flight.destroyed && !Flight.spectate) MPUI.spectate(1); }, 1500); }
      let bits = null;
      if (m.x === 1) { try { bits = Armour.toss(g, Flight, null); for (const q of bits) q.foreign = m.f; } catch (e) { console.error(e); bits = null; } } // (its pieces carry its owner's part ids)
      // where its owner's hulk stopped (P: its centre of mass, the turret gone), give or take 20 m: a forged P can't carry it off
      const dx = at ? at.x - g.x : 0, dy = at ? at.y - g.y : 0, dz = at ? at.z - g.z : 0;
      if (dx * dx + dy * dy + dz * dz < 400) for (const o of bits ? [g, ...bits] : [g]) { o.x += dx; o.y += dy; o.z += dz; }
      g.ko = { why: m.why === 'ammo' || m.why === 'crew' ? m.why : 'hull', x: m.x === 1, t: Flight.time || 0 }; // (it burns, then smokes, as any wreck: death.js)
      this.addWreck(g, m.f, bits);
    } else if (fall) this.toFall(m.f, g, m, at);
    else this.dropGhost(m.f, false);
    this.peer(m.f).design = null; // (a new craft comes with a new spawn)
    if (m.by === Net.me) {
      Combat.S.kills++;
      const ko = isGround(kind);
      UI.toast(`${this.nameOf(m.f)} ${ko ? 'knocked out!' : 'shot down!'}`, 'kill'); Sound.chime();
      if (typeof Death !== 'undefined') Death.feedback(ko ? 'KNOCKED OUT' : 'SHOT DOWN', Flight); // (the air HUD's banner)
      if (ground) Armour.fb.ko = { text: m.x === 1 ? 'Ammo detonation!' : ko ? 'Knocked out!' : 'Shot down!', t: Flight.time || 0 }; // (the ground HUD's banner)
    }
    if (Net.isHost) this.recordDown(m.f, m.by);
  },
  // A peer's drone down (down with c): shot down in the air, it falls here too (toFall, its own record: a hulk of our
  // physics, no longer theirs); else a small blast where it went (a warhead's, x: bigger), and it goes. Their tank and
  // the battle are untouched: no death, kill, ticket or feed, P.design kept. Ours to shoot down: the toast, the chime and
  // the SHOT DOWN banner (no kill counted).
  onExtraDown(m) {
    const c = mpC(m), P = this.peers.get(m.f), E = c > 0 && P && P.x ? P.x.get(c) : null;
    if (P && P.air && P.air.c === c) P.air = null; // [rest] (their aircraft lost: never kept, keptOk)
    if (!E) return;
    const g = E.ghost, at = mpNums(m.P, 3) ? { x: m.P[0], y: m.P[1], z: m.P[2] } : null;
    const fall = mpNums(m.fall, 3) && Math.hypot(m.fall[0], m.fall[1], m.fall[2]) <= 2000 && g && Flight.running && !g.dead && g.parts.length && !g.hiddenUntilSnap ? g : null;
    if (fall) { this.toFall(m.f, g, m, at, E); P.x.delete(c); }
    else {
      if (g && Flight.running && at && !g.hiddenUntilSnap) {
        FX.explosion(g.body, at, { x: g.vx * 0.3, y: g.vy * 0.3, z: g.vz * 0.3 }, E.design && E.design.kind !== 'drone' ? 4 : m.x === 1 ? 3 : 1.2, airDensity(g.body, g.altitude()) > 0.01); // ([C5] an aircraft's: a fighter's blast)
        if (typeof Flight.dist === 'function' && Flight.dist(Flight.absPos(g), Flight.camAbs) < 1500) Sound.explode();
      }
      this.dropExtraGhost(m.f, c);
    }
    if (m.by === Net.me) {
      const k = E.design && E.design.kind; // [C5] (their carrier's aircraft: its own words)
      UI.toast(`${this.nameOf(m.f)}'s ${E.ai ? 'AI ' : ''}${k === 'plane' ? 'plane' : k === 'heli' ? 'helicopter' : 'drone'} ${k === 'drone' ? 'down' : 'shot down'}!`, 'kill'); Sound.chime();
      if (typeof Death !== 'undefined') Death.feedback('SHOT DOWN', Flight);
    }
  },
  // How high a point (body coordinates) is over the ground or the water under it (m)
  aglAt(b, at) { const L = Terrain.locate(b, at.x, at.y, at.z, {}); return Math.hypot(at.x, at.y, at.z) - b.radius - Terrain.surfaceAt(b, L.a, L.z); },
  // A peer's aircraft crashed (a down with no fall, on or near the ground): the fireball and the crash site its owner
  // saw (death.js's crash, at its owner's place), here too. Only pictures and sound: it hurts nothing.
  crashAt(g, at) {
    if (typeof Death === 'undefined') return;
    const L = Terrain.locate(g.body, at.x, at.y, at.z, {}), wet = !!Terrain.waterAt(g.body, L.a, L.z);
    const k = Death.deathFX(g, Flight, 'crash', undefined, at, { water: wet });
    if (k >= 2.5) Death.pyre(g.body, at, k, wet, Flight);
    if (wet && Death.sea) Death.sea(g, Flight, L, at); // (sea crash fix: in the water it goes under here as on its owner's screen, ploughing in when fast: render3d draws the ghost going down)
  },
  // A peer's aircraft shot down in the air (its down's fall): on our screen it becomes a hulk of our own physics (P's
  // ghost no more: never locked, tagged, spotted or hit, no score; foreign: hits never look in it, only a picture), with
  // its last pose and the owner's velocity, its pilot out, its engines dead, falling with its spin, and it crashes where
  // it hits (death.js: one fireball and a crash site, no damage). E: a record other than the peer's (a second craft's,
  // the drones package's), with the same ghost and gun fields.
  toFall(pid, g, m, at, E) {
    const R = E || this.peers.get(pid);
    if (R && R.ghost === g && R.snap && !g.hiddenUntilSnap) this.poseGhost(R, 0, true); // (where the last snapshot, just come with the down, put it)
    if (R) { R.ghost = null; R.gun = {}; }
    const burnT = typeof FIRE !== 'undefined' ? FIRE.t0 + FIRE.tSpan / 2 : 15; // (a fire it had goes on for the picture: its owner's runs out of sight)
    Object.assign(g, { remote: 0, foreign: pid, isDebris: true, throttle: 0, hulk: Flight.time || 0, down: true, sas: 'off', _ease: null });
    for (const p of g.parts) {
      if (p.def.control) p.ko = true;
      if (p.def.thrust) { p.active = false; p.firing = 0; }
      if (p.burn > 0) p.burn = burnT;
    }
    g.rebuildGroups(); // (its lift without a half shot off: the physics' own)
    g.vx = m.fall[0]; g.vy = m.fall[1]; g.vz = m.fall[2];
    if (at) { // (where its owner's hulk was, give or take 60 m: a forged P can't carry it off)
      const c = g.toWorld(g.com.x, g.com.y, g.com.z || 0), dx = at.x - c.x, dy = at.y - c.y, dz = at.z - c.z;
      if (dx * dx + dy * dy + dz * dz < 3600) { g.x += dx; g.y += dy; g.z += dz; }
    }
    if (Flight.vessels && !Flight.vessels.includes(g)) Flight.vessels.push(g);
  },

  // ------------------------------------------------------------------ combat over the network
  // our round (or blast) hit someone else's craft: list = [[part, damage], ...] on that craft (side: the half of an
  // aircraft's plain wing it hit, 1 or -1, when we know it: combat.js)
  sendHit(ghost, part, dmg, kind, side) { this.sendHits(ghost, [side === 1 || side === -1 ? [part, dmg, side] : [part, dmg]], kind); },
  // (the ground update: kind 'pen' or 'np' as well; mods: [[host part, module index, damage], ...] for its built-in crew,
  // ammunition and fuel, as m rows; dir: [x, y, z] toward us, for their hit arc; hot: a shaped charge, APHE or HE.
  // A wreck takes nothing, nor a peer's falling hulk on our screen: no longer theirs to hurt. The big update: a row's
  // 3rd element, the wing half [part, damage, side], so the same half goes on every screen; our HUD's hit tick.)
  // ([WP11] sea: what it tore and lit in another player's ship's hull, { ho, fi, kb }: Ship.netRows writes them, last)
  sendHits(ghost, list, kind, mods, dir, hot, sea) {
    if (!this.shared || !ghost || !ghost.remote || ghost.wreck || ghost.fate || !this.hostile(Net.me, ghost.remote)) return; // ([WP11] a ship going down takes nothing more)
    const out = [], m = [];
    let total = 0;
    for (const [p, d, sd] of list) if (p && d > 0.05) { out.push(sd === 1 || sd === -1 ? [p.id, Math.round(d * 10) / 10, sd] : [p.id, Math.round(d * 10) / 10]); total += d; }
    if (mods) for (const [p, i, d] of mods) if (p && d > 0.05 && m.length < 32) { m.push([p.id, i, Math.round(d * 10) / 10]); total += d; }
    const x = sea && ghost.sh && typeof Ship !== 'undefined' ? Ship.netRows(sea) : null; // [WP11]
    if (!out.length && !m.length && !x) return;
    const msg = { t: 'hit', to: ghost.remote, list: out, k: kind || 'shot' };
    if (m.length) msg.m = m;
    if (dir && dir.length === 3 && dir.every(Number.isFinite)) msg.d = dir.map((x) => Math.round(x * 1000) / 1000);
    if (hot) msg.h = 1;
    if (x) Object.assign(msg, x); // [WP11] (ho, fi, kb)
    Net.send(msg, ghost.remote);
    if (Net.isHost) this.addDamage(Net.me, total); else this.dmgOut = (this.dmgOut || 0) + total;
    ghost.hitByMeAt = performance.now(); // (its losses in the next 8 s show on our HUD: lostByMe)
    if (typeof Death !== 'undefined' && (isAirKind(ghost.kind) || isGround(ghost.kind))) Death.hit(Flight); // (the hit tick)
  },
  onHit(m) {
    if (!this.shared || m.to !== Net.me) return;
    const v = Flight.active, P = this.peers.get(m.f);
    if (!v || (Flight.destroyed && !this.extra.size) || !this.hostile(m.f, Net.me)) return; // (our drone still flies after our craft is lost: it can still be hit)
    const by = (P && P.ghost) || { remote: m.f, name: this.nameOf(m.f) };
    const list = Array.isArray(m.list) ? m.list.slice(0, 64) : [[m.part, m.dmg]];
    // a part may have broken off into a piece of debris since: look in every craft of ours
    const mine = Flight.vessels.filter((x) => !x.remote && (!x.ai || (x.ai.wing && x.craft)) && !x.wreck && !x.foreign); // (not our old hulk, nor pieces of someone else's; [C5] our carrier's AI aircraft in the room are ours)
    const find = (id) => { for (const x of mine) { const part = x.parts.find((p) => p.id === id); if (part) return [part, x]; } return [null, null]; };
    // first: the hit may be the one that brings us down. (A drone from a bay that we fly: the craft each row hits, below.
    // [C5] A hit on our carrier's AI aircraft alone, while we sail her, is theirs, never hers: no credit for her loss)
    const aiOnly = this.extra.size > 0 && list.length > 0 && !Array.isArray(m.m) && m.ho === undefined && m.fi === undefined && m.kb === undefined && list.every((r) => { const o = Array.isArray(r) ? find(r[0])[1] : null; return !!o && o !== v && !!o.ai && !!o.ai.wing; });
    if (!v.carrier && !aiOnly) { v.lastHitBy = by; v.lastHitAt = Flight.time; }
    // (the big update's drones) the hit on our drone or on the tank it came from: each of them knows who hit it, and a
    // hit on our tank while we fly its drone raises the alarm. Old craft (no bays, not a drone) get nothing new.
    let carrierHit = false;
    if (v.carrier || v.kind === 'drone' || (v.docks && v.docks.length) || this.extra.size) for (const row of list) {
      const owner = Array.isArray(row) ? find(row[0])[1] : null;
      if (!owner || owner === v || !(owner.kind === 'drone' || (owner.docks && owner.docks.length) || owner.carrier || (owner.sh && owner.sh.cv))) continue; // ([C5] our carrier's aircraft, and her)
      owner.lastHitBy = by; owner.lastHitAt = Flight.time;
      if (owner === v.carrier) carrierHit = true;
    }
    if (carrierHit && v.kind === 'drone' && typeof Drone !== 'undefined' && Drone.alarm) Drone.alarm(Flight);
    else if (carrierHit && typeof Carrier !== 'undefined' && Carrier.alarm) Carrier.alarm(Flight); // [C5] (our carrier hit while her plane flies)
    if (m.h === 1) Armour.hot = true; // (a shaped charge, APHE or HE: our ammunition cooks off more easily)
    let first = true, hitV = false;
    if ((m.ho !== undefined || m.fi !== undefined || m.kb !== undefined) && typeof Ship !== 'undefined') Ship.netHit(m, mine, by, Flight); // [WP11] (a ship: the holes and fires it made, our own parts only: Ship.cleanHoles)
    Combat.holdRips(); // (the ground update's kit it strips goes in one piece: Combat.flushRips)
    try {
      for (const row of list) {
        if (!Array.isArray(row)) continue;
        const [id, dmg, side] = row, [part, owner] = find(id);
        if (!part || !(dmg > 0)) continue;
        if (owner === v) hitV = true;
        if (first) { first = false; const zs = partZs(part); for (const z of zs) FX.sparks(owner.body, owner.toWorld(part.x, part.y, z), { x: owner.vx, y: owner.vy, z: owner.vz }, 4 / zs.length); Sound.hit(); }
        Combat.damage(owner, part, Math.min(dmg, 5000), m.k === 'blast' ? 'blast' : 'shot', Flight, by, side === 1 || side === -1 ? side : undefined); // (side: the wing half the shooter saw hit)
      }
      // (the ground update) built-in modules, as m rows [part id, module index, damage], each checked (we decide what
      // follows: deaths, cook-offs, fires), and where it came from for the hit arc (d, else the shooter's bearing)
      if (Array.isArray(m.m)) for (const row of m.m.slice(0, 32)) {
        if (!Array.isArray(row)) continue;
        const [id, i, dmg] = row, [part, owner] = find(id);
        if (!part || !part.def.mods || !Number.isInteger(i) || i < 0 || i >= part.def.mods.length || !Number.isFinite(dmg) || !(dmg > 0)) continue;
        if (owner === v) hitV = true;
        Armour.modDamage(owner, part, i, Math.min(dmg, 2000), Flight, by, m.h === 1);
      }
    } finally { Combat.flushRips(); }
    if (m.h === 1) Armour.hot = false;
    if (v.gv && !v.dead && (hitV || !this.extra.size)) { // (with our drone up, only a hit on the craft we are in)
      let d = Array.isArray(m.d) && m.d.length === 3 && m.d.every(Number.isFinite) ? { x: m.d[0], y: m.d[1], z: m.d[2] } : null, l = d ? Math.hypot(d.x, d.y, d.z) : 0;
      if (!(l >= 0.1 && l <= 10) && by.parts) { d = { x: by.x - v.x, y: by.y - v.y, z: by.z - v.z }; l = Math.hypot(d.x, d.y, d.z); }
      if (l > 0 && Number.isFinite(l)) Armour.hurt(v, { x: d.x / l, y: d.y / l, z: d.z / l }, m.k === 'pen' ? 'pen' : 'np', Flight);
    }
  },
  // our explosion, for everyone to see (what it hit was settled here and sent as hits)
  sendBoom(b, at, blast) {
    if (!this.shared) return;
    Net.send({ t: 'boom', b: b.id, P: [Math.round(at.x * 10) / 10, Math.round(at.y * 10) / 10, Math.round(at.z * 10) / 10], r: blast });
  },
  onBoom(m) {
    if (!this.shared || !Flight.running) return;
    if (!mpNums(m.P, 3)) return;
    Combat.netBoom(mpBody(m.b) || EARTH, { x: m.P[0], y: m.P[1], z: m.P[2] }, clamp(+m.r || 5, 1, 60));
  },
  addDamage(pid, dmg) { const p = this.player(pid); if (p) p.dmg = Math.round((p.dmg || 0) + dmg); },
  // missiles: we fly ours and tell the others where they are
  sendMissile(s, w) {
    if (!this.shared) return;
    // (an anti-tank missile goes as one against the ground, and a wire-guided or top-attack one tells nobody it's
    // coming, now or in its updates: it has no seeker a warning receiver would hear)
    const id = this.nextMissile++, gr = w.seek === 'ground' || w.seek === 'saclos' || w.seek === 'top', quiet = gr && w.seek !== 'ground';
    this.missiles.set(s, { id, at: 0, quiet });
    const tgt = s.target && s.target.remote && !quiet ? s.target.remote : 0;
    const m = { t: 'msl', id, b: s.b.id, P: [s.x, s.y, s.z], V: [s.vx, s.vy, s.vz], D: [s.dx, s.dy, s.dz], tg: tgt, radar: w.radar ? 1 : 0, glide: w.glide ? 1 : 0, agm: gr ? 1 : 0 };
    if (s.asm) m.asm = 1; else if (s.vls) m.vls = 1; // [WP11] (an anti-ship missile, a vertical-launch SAM: what the copy is)
    if (tgt && s.target.craft) m.tc = s.target.craft; // (the big update's drones: after their drone, not their main craft)
    if (s.owner && s.owner.craft && !s.owner.remote) m.c = s.owner.craft; // (fired by our drone)
    Net.send(m);
  },
  onMissile(m) {
    const P = this.peers.get(m.f), c = mpC(m), g = c > 0 ? this.ghostOf(m.f, c) : c ? null : P && P.ghost; // (c: their drone fired it)
    if (!P || !g || !Flight.running) return;
    Combat.netMissile(g, m, m.tg === Net.me && this.hostile(m.f, Net.me) ? this.mine(m.tc) : null); // (tc: after our drone)
    if (m.asm === 1 || m.vls === 1) { const r = Combat.shots[Combat.shots.length - 1]; if (r && r.netId === m.id && r.net === m.f) { if (m.asm === 1) r.asm = true; else r.vls = true; r.big = true; } } // [WP11] (a ship's missile: its thick trail, and what it is to the HUD and the close-in gun)
  },
  // [WP11] our close-in gun or SAM killed a copy of another player's missile (ship.js kill): its owner ends it (mkill)
  sendMkill(m) {
    if (!this.shared || !m || !Number.isSafeInteger(m.net) || m.net === Net.me || m.netId == null) return;
    Net.send({ t: 'mkill', pid: m.net, id: m.netId }, m.net);
  },
  // a peer says their close-in gun or SAM killed our missile `id`: ended (a burst where it is, and its end to everyone:
  // syncMissiles' mx) only if one of their craft that could have done it is near enough (mpPdReach: a close-in gun
  // within 3 km of it, a vertical launcher's SAMs within their reach; a craft with neither can't: an air or a ground
  // battle's never could), at most MP_MKILL of theirs a second
  onMkill(m) {
    if (!this.shared || m.pid !== Net.me || !Number.isSafeInteger(m.id) || !Number.isSafeInteger(m.f) || m.f === Net.me) return false;
    const R = this.mkillAt || (this.mkillAt = new Map()), now = performance.now(), q = R.get(m.f) || { t: now, tok: MP_MKILL };
    q.tok = Math.min(MP_MKILL, q.tok + Math.max(0, now - q.t) * (MP_MKILL / 1000)); q.t = now; R.set(m.f, q);
    if (q.tok < 1) return false;
    q.tok -= 1;
    let s = null;
    for (const [k, M] of this.missiles) if (M.id === m.id) { s = k; break; }
    if (!s || s.dead || !Combat.shots.includes(s)) return false;
    const P = this.peers.get(m.f), theirs = [P && P.ghost, ...(P && P.x ? [...P.x.values()].map((E) => E.ghost) : [])].filter((g) => g && !g.dead && g.parts.length);
    if (!theirs.some((g) => g.body === s.b && Math.hypot(g.x - s.x, g.y - s.y, g.z - s.z) < mpPdReach(g))) return false;
    s.dead = true; s.killedBy = P && P.ghost ? P.ghost : null;
    FX.explosion(s.b, { x: s.x, y: s.y, z: s.z }, { x: s.vx * 0.3, y: s.vy * 0.3, z: s.vz * 0.3 }, 1.6, true);
    return true;
  },
  // each frame: where our missiles are (10 Hz), and which have gone
  syncMissiles() {
    if (this.torps && this.torps.size) this.syncTorps(); // [WP11]
    if (!this.shared || !this.missiles.size) return;
    const now = performance.now(), live = new Set(Combat.shots);
    for (const [s, M] of this.missiles) {
      if (!live.has(s)) { Net.send({ t: 'mx', id: M.id }); this.missiles.delete(s); continue; }
      if (now - M.at < 100) continue;
      M.at = now;
      const r = (x) => Math.round(x * 10) / 10;
      const m = { t: 'mp', id: M.id, P: [r(s.x), r(s.y), r(s.z)], V: [r(s.vx), r(s.vy), r(s.vz)], D: [+s.dx.toFixed(3), +s.dy.toFixed(3), +s.dz.toFixed(3)], tg: !M.quiet && s.target && s.target.remote ? s.target.remote : 0 };
      if (s.pit) m.a = 1; // (an active radar missile on its own seeker now: the target's warning says MISSILE ACTIVE; absent otherwise)
      if (m.tg && s.target.craft) m.tc = s.target.craft; // (after their drone)
      Net.send(m);
    }
  },
  // [WP11] (the ships update) our ship's torpedo (ship.js fireTorp): a 'stor' shot with an id, then where it is every
  // second, and its end, so the others' copies run with it (Ship.netTorp)
  sendTorp(s) {
    if (!this.shared || !s || s.k !== 'stor' || !s.owner || s.owner.remote || s.owner.ai) return;
    const id = this.nextTorp++;
    if (!this.torps) this.torps = new Map();
    this.torps.set(s, { id, at: performance.now() });
    Net.send(Ship.torpMsg(s, id, false));
  },
  syncTorps() {
    if (!this.shared) { this.torps.clear(); return; }
    const now = performance.now(), live = new Set(Combat.shots);
    for (const [s, T] of this.torps) {
      if (!live.has(s) || s.dead) { Net.send(Ship.torpMsg(s, T.id, true)); this.torps.delete(s); continue; }
      if (now - T.at < 1000) continue;
      T.at = now;
      Net.send(Ship.torpMsg(s, T.id, false));
    }
  },
  sendShot(s) { // bombs, rockets and shells: the others fly a copy for show
    if (!this.shared) return;
    const m = { t: 'shot', k: s.k, b: s.b.id, P: [s.x, s.y, s.z], V: [s.vx, s.vy, s.vz], D: [s.dx || 0, s.dy || 0, s.dz || 0], burn: s.burn || 0, accel: s.accel || 0, small: s.small ? 1 : 0, torpedo: s.torpedo ? 1 : 0 };
    if (s.k === 'shell') m.sh = s.sh; // (which round: SHELLS)
    if (s.owner && s.owner.craft && !s.owner.remote) m.c = s.owner.craft; // (the big update: from our drone)
    Net.send(m);
  },
  sendGun(key, on) { if (this.shared) Net.send({ t: 'gun', k: key, on: on ? 1 : 0 }); },
  // (the big update's drones: from our tank while we fly its drone, or from our drone, c last)
  ourCm(v) { return v === Flight.active || (!!v && (v === (Flight.active && Flight.active.carrier) || (!!v.craft && !v.remote && this.extra.has(v.craft)))); },
  sendSmoke(v, c) { if (this.shared && this.ourCm(v)) { const m = { t: 'cm', smoke: 1, P: [c.x, c.y, c.z], D: [c.dx || 0, c.dy || 0, c.dz || 0] }; if (v && v.craft && !v.remote) m.c = v.craft; Net.send(m); } }, // (a smoke grenade's cloud: Aim.netSmoke)
  sendFlares(v, f) { if (this.shared && this.ourCm(v)) { const m = { t: 'cm', P: [f.x, f.y, f.z], V: [f.vx, f.vy, f.vz], chaff: f.chaff ? (f.str > 1 ? 2 : 1) : 0 }; if (v && v.craft && !v.remote) m.c = v.craft; Net.send(m); } }, // (chaff 2: a dispenser's bundle)
  sendNoise(v, p, Fd) { if (this.shared && v === this.main() && v.sh && p && Fd) Net.send({ t: 'cm', nz: [p.id, +(+Fd.x || 0).toFixed(3), +(+Fd.y || 0).toFixed(3)] }); }, // [WP11] (our Torpedo Decoy's noisemaker, streamed astern: their torpedoes weigh it too, Ship.netNoise)
  // our radar on or off (radar.js toggle; every 5 s while off, from afterUpdate): their advanced warning receivers hear
  // the search of a radar that is on (the main craft's only)
  sendRadar(on) {
    if (!this.shared) return;
    Net.send({ t: 'rdr', on: on ? 1 : 0 });
    if (this.sent) this.sent.rdr = performance.now();
  },
  sendLock(target, on) {
    if (!this.shared) return;
    if (this.lockSent && (!on || this.lockSent !== target)) { Net.send({ t: 'lock', on: 0 }, this.lockSent); this.lockSent = 0; }
    if (on && target) { Net.send({ t: 'lock', on: 1 }, target); this.lockSent = target; }
  },
  // remote craft the local seekers and HUD can see (enemies only)
  enemyGhosts() {
    const out = [];
    if (!this.shared) return out;
    for (const [pid, P] of this.peers) if (P.ghost && !P.ghost.dead && P.ghost.parts.length && this.enemy(Net.me, pid)) out.push(P.ghost);
    for (const [pid, P] of this.peers) if (P.x && P.x.size && this.enemy(Net.me, pid)) for (const E of P.x.values()) { const g = E.ghost; if (g && !g.dead && g.parts.length) out.push(g); } // (their drones: seekers, turrets, counter-drone kit and warning receivers see them too)
    return out;
  },
  // the other players' second craft (their drones from a bay), alive
  extraGhosts() {
    const out = [];
    for (const [, P] of this.peers) if (P.x) for (const E of P.x.values()) { const g = E.ghost; if (g && !g.dead && g.parts.length) out.push(g); }
    return out;
  },
  // the colour another player's craft has on the map and globe: team mates, everyone in the sandbox; enemies hidden
  mapColor(g) {
    if (!this.pvp) return HUDC.warn; // (the map's and the globe's: the Field palette)
    return !this.ffa() && this.teamOf(g.remote) === this.teamOf(Net.me) ? HUDC.friend : null;
  },
  ghosts() { const out = []; for (const [, P] of this.peers) if (P.ghost && !P.ghost.dead && P.ghost.parts.length) out.push(P.ghost); return out; },

  // ------------------------------------------------------------------ ground battles: the objective and spotting
  // the host's tickets and zones, between whole states: { tk: [a, b], z: [[own, p×100], ...] }, one row a zone
  onObj(m) {
    const o = this.state && this.state.obj;
    if (Net.isHost || m.f !== 1 || !o || !this.zoned) return;
    if (!mpNums(m.tk, 2) || !Array.isArray(m.z) || m.z.length !== o.zones.length || !m.z.every((r) => mpNums(r, 2))) return;
    o.tk[0] = clamp(Math.round(m.tk[0]), 0, 99999); o.tk[1] = clamp(Math.round(m.tk[1]), 0, 99999);
    m.z.forEach(([own, p], i) => { const zn = o.zones[i]; zn.own = own === 0 || own === 1 ? own : -1; zn.p = clamp(Math.round(p), -100, 100) / 100; });
  },
  // host: a player says which enemies they see (at most 6, 1 Hz, by hand too: man) or pings a spot on the map (pt);
  // their team hears it as `spot`. Only real enemies of theirs count, twice a second at most.
  onSeen(m) {
    const s = this.state, p = this.player(m.f);
    if (!Net.isHost || !this.zoned || !s || s.phase !== 'battle' || !p) return;
    const now = performance.now(), R = this.seenAt || (this.seenAt = new Map()), last = R.get(m.f) || [-1e9, -1e9];
    if (now - last[0] < 1000) return; // (two in the last second already)
    R.set(m.f, [last[1], now]);
    const ids = [];
    if (Array.isArray(m.ids)) for (const id of m.ids.slice(0, 6)) if (Number.isSafeInteger(id) && !ids.includes(id) && this.player(id) && this.enemy(m.f, id)) ids.push(id);
    const pt = mpNums(m.pt, 2) ? [clamp(Math.round(m.pt[0]), -1e6, 1e6), clamp(Math.round(m.pt[1]), -1e6, 1e6)] : null;
    if (!ids.length && !pt) return;
    const out = { t: 'spot', ids, by: m.f, man: m.man === 1 ? 1 : 0 };
    if (pt) out.pt = pt;
    for (const q of s.players) {
      if (q.pid === m.f || q.team !== p.team) continue;
      if (q.pid === Net.me) this.onSpot({ ...out, f: 1 }); else Net.send(out, q.pid);
    }
  },
  // a teammate spotted these (the host passes it on): marked for 3 s, 15 s when they did it by hand; a map ping for 10 s
  onSpot(m) {
    if (m.f !== 1 || !this.zoned || !Array.isArray(m.ids)) return;
    const now = performance.now(), man = m.man === 1;
    for (const id of m.ids.slice(0, 6)) if (Number.isSafeInteger(id) && this.enemy(Net.me, id)) { const S = this.spots.get(id); this.spots.set(id, { t: now, man: man || !!(S && S.man && now - S.t < 15000) }); }
    if (mpNums(m.pt, 2) && Number.isSafeInteger(m.by)) {
      this.pings = this.pings.filter((q) => now - q.t < 10000);
      this.pings.push({ e: m.pt[0], z: m.pt[1], by: m.by, t: now }); while (this.pings.length > 4) this.pings.shift();
    }
  },
  // (for the HUD) we spot these enemies (by hand: man; pt: a place on the map, [e, z]): our team marks them too
  sendSeen(ids, man, pt) {
    if (!this.shared || !this.zoned || this.phase !== 'battle') return;
    const msg = { t: 'seen', ids: (Array.isArray(ids) ? ids : []).filter(Number.isSafeInteger).slice(0, 6), man: man ? 1 : 0 };
    if (pt && Number.isFinite(pt[0]) && Number.isFinite(pt[1])) msg.pt = [Math.round(pt[0]), Math.round(pt[1])];
    if (man) for (const id of msg.ids) this.spots.set(id, { t: performance.now(), man: true }); // (we see our own marks)
    if (Net.isHost) this.onSeen({ ...msg, f: Net.me }); else Net.send(msg, 1);
  },
  // Is that player's craft spotted (shown: a tag, the minimap)? Friends always. In a ground battle an enemy is when:
  // within 250 m; in our sight (Aim.sees: the ground, wrecks and smoke in the way) within 1.5 km (+25% with a living
  // commander), 3 km between the ground and the air; a teammate spotted it in the last 3 s, or by hand in the last 15 s;
  // or it fired its main gun within 2.5 km in the last 3 s. Aircraft see aircraft as in an air battle (6 km).
  spotted(pid, eye) {
    if (!this.pvp || (!this.ffa() && this.teamOf(pid) === this.teamOf(Net.me))) return true;
    const P = this.peers.get(pid), g = P && P.ghost;
    if (!g || g.dead || !g.parts.length) return false;
    const me = eye || Flight.spectate || Flight.active;
    if (!me) return false;
    if (!this.zoned) return MPUI.spotted(g, me, Flight);
    const now = performance.now(), S = this.spots.get(pid);
    if (S && now - S.t < (S.man ? 15000 : 3000)) return true;
    const d = Math.hypot(g.x - me.x, g.y - me.y, g.z - me.z);
    if (d < 250) return true;
    if (P.firedAt && now - P.firedAt < 3000 && d < 2500) return true;
    return this.sees(me, g, d);
  },
  // our own eyes: aircraft by aircraft within 6 km (as an air battle) or held by our radar (radar.js: so a radar plane
  // spots enemy aircraft for its team), else Aim.sees within 1.5 km (+25% with a commander) or 3 km between the ground
  // and the air
  sees(me, g, d) {
    // (the big update's drones, first) a drone we fly sees by its camera (a gimbal 3 km, an FPV camera 1.5 km, none
    // 600 m); a drone is seen as our sensors and eyes mark it (Drone.marked: 400 m by eye, a detector, a Drone Radar)
    if (me.kind === 'drone' && typeof Drone !== 'undefined') return d < (Drone.spotR(me) || 600) && Aim.sees(me, g, Aim.eyes(me));
    if (g.kind === 'drone' && typeof Drone !== 'undefined') return Drone.marked(me, g) > 0;
    // [WP11] at sea (a naval battle: a ship looking, or a ship looked at): eyes within the horizon, the sea radars' contacts
    if (this.naval && typeof Ship !== 'undefined' && (me.sh || g.sh || isSea(me.kind) || isSea(g.kind))) {
      if (Ship.spots(me, g, d, Flight)) return true;
      if (!(mpAir(me.kind) && mpAir(g.kind))) return false;
    }
    const airMe = mpAir(me.kind), airG = mpAir(g.kind);
    if (airMe && airG) return d < 6000 * (1 - 0.5 * Combat.stealthOf(g)) || (me === Flight.active && typeof Radar !== 'undefined' && Radar.has(g)); // (and further on our radar: air contacts only, a mast's ground ones stay ours)
    const reach = airMe !== airG ? 3000 : me.gv && Armour.has(me, 'commander') ? 1875 : 1500;
    return d < reach && Aim.sees(me, g, Aim.eyes(me)); // (a thermal sight sees through smoke)
  },
  // once a second in a ground battle: the enemies we see go to the host (for our team), and our living troops
  groundReports() {
    const now = performance.now(), v = Flight.active;
    if (!this.shared || !v || Flight.destroyed || now - (this.reportAt || 0) < 1000) return;
    this.reportAt = now;
    const ids = [];
    for (const [pid, P] of this.peers) {
      const g = P.ghost;
      if (!g || g.dead || !g.parts.length || !this.enemy(Net.me, pid)) continue;
      const d = Math.hypot(g.x - v.x, g.y - v.y, g.z - v.z);
      if (d < 250 || this.sees(v, g, d)) ids.push(pid);
      if (ids.length >= 6) break;
    }
    if (ids.length) this.sendSeen(ids, 0);
    const M = v.carrier || v, n = M.gv ? mpTroops(M) : 0; // (a drone we fly from a tank spots for the team; the troops are the tank's)
    if (n !== this.troopsSent) { this.troopsSent = n; this.setMine('troops', n); }
    // out of the battle area: a warning only, every 5 s while out (aircraft fly where they like)
    const A = EARTH.arenas && EARTH.arenas[this.state.settings.arena], B = A && A.box, q = mpEZ(v.x, v.y, v.z, this.repQ || (this.repQ = {}));
    if (B && v.body === EARTH && !mpAir(v.kind) && (q.e < B.e0 || q.e > B.e1 || q.z < B.z0 || q.z > B.z1) && now - (this.oobAt || 0) > 5000) { this.oobAt = now; UI.toast('Out of the battle area: the zones are behind you', 'warn'); }
  },

  // ------------------------------------------------------------------ the props knocked over (props.js)
  // What falls on our screen (our vehicle, a ghost's as we see it) goes to the room 4 times a second, at most 16 a time
  // (Props.outbox: the rest waits), so never more than the 64 a second a peer believes of us; the host relays it and keeps
  // the room's set. Messages carry the room's epoch (the match and its stage): one sent before a new battle stood
  // everything up isn't believed after it.
  crushEpoch() { const s = this.state; return s ? (s.round || 0) * 4 + (s.phase === 'battle' || s.phase === 'results' ? 2 : s.phase === 'test' || s.phase === 'polish' ? 1 : 0) : -1; },
  sendCrush() {
    if (!this.live || typeof Props === 'undefined' || !Props.synced || !Props.queued) return;
    for (const b of Props.outbox(16)) Net.send({ t: 'crush', r: this.crushEpoch(), m: b.m, g: b.g, ids: b.ids, d: b.d });
  },
  // a peer's: checked (Props.netFall: whole numbers within the layout, only props that crush), at most 64 props a second
  // from any one player (a tank through a wood knocks over a few a second)
  onCrush(m) {
    if (!this.live || typeof Props === 'undefined' || !Number.isSafeInteger(m.f) || m.f === Net.me || m.r !== this.crushEpoch()) return;
    const R = this.crushRate || (this.crushRate = new Map()), now = performance.now(), q = R.get(m.f) || { t: now, tok: 64 }, n = Array.isArray(m.ids) ? m.ids.length : 0;
    q.tok = Math.min(64, q.tok + Math.max(0, now - q.t) * 0.064); q.t = now;
    R.set(m.f, q);
    if (!(n > 0) || n > Props.NET_MAX || q.tok < n) return;
    if (Props.netFall(m.m, m.g, m.ids, m.d, Flight.running ? Flight.time : -1e9) >= 0) q.tok -= n;
  },
  // host: the room's set, to a player who just joined (a few bodies a message)
  sendFallen(pid) {
    if (!Net.isHost || typeof Props === 'undefined' || !Props.synced || !Props.room.size) return;
    const L = Props.roomList(400);
    for (let i = 0; i < L.length; i += 4) Net.send({ t: 'fallen', r: this.crushEpoch(), L: L.slice(i, i + 4).map((b) => [b.m, b.g, b.ids, b.d]) }, pid);
  },
  // the room's set, from the host as we join: already down (no fall to watch)
  onFallen(m) {
    if (Net.isHost || m.f !== 1 || !this.live || typeof Props === 'undefined' || m.r !== this.crushEpoch() || !Array.isArray(m.L) || m.L.length > 8) return;
    for (const b of m.L) if (Array.isArray(b) && b.length === 4) Props.netFall(b[0], b[1], b[2], b[3], -1e9);
  },
  // ------------------------------------------------------------------ [WP11] ships going down on every screen
  // A peer's doomed ship (their down's sea: Ship.onDownSea): her ghost stays, posed from her snapshots as she goes down
  // (P.sink; never hit, targeted or taking a zone: g.fate); nothing booked beyond the down itself. true: handled.
  downSea(m, P, g) {
    const D = Ship.onDownSea(m);
    if (!D || !P || !g || !g.sh || g.dead || !g.parts.length || !Flight.running || g.hiddenUntilSnap) return false;
    g.fate = D.why;
    P.sink = { t: performance.now(), why: D.why };
    if (m.by === Net.me) {
      Combat.S.kills++;
      const word = typeof SHIP_FATES !== 'undefined' && SHIP_FATES[D.why] ? SHIP_FATES[D.why] : 'Sunk'; // (flight.js's words: Sunk, Capsized, …)
      UI.toast(`${this.nameOf(m.f)}: ${word.toLowerCase()}!`, 'kill'); Sound.chime(); // (a peer's name: a toast is text)
      if (typeof Death !== 'undefined') Death.feedback(D.why === 'action' ? 'OUT OF ACTION' : D.why === 'capsized' ? 'CAPSIZED' : 'SUNK', Flight);
      if (this.zoned && typeof Armour !== 'undefined') Armour.fb.ko = { text: `${word}!`, t: Flight.time || 0 };
    }
    if (Net.isHost) this.recordDown(m.f, m.by);
    return true;
  },
  // a sinking ghost each frame (beforeUpdate): posed from her snapshots while they come; her last one says she is a wreck
  // (sk 2: she stays one, a room's wreck); silent 3 s, or past MP_SEA_MS, she is gone (sinkDone). true: dealt with.
  sinkStep(pid, P, dt) {
    const g = P.ghost, now = performance.now();
    if (!g || g.dead) { P.sink = null; return false; }
    if (P.snap && P.snap.sk === 2 && (P.recv || 0) >= P.sink.t) { this.sinkDone(pid, P, true); return true; }
    if (now - (P.recv || 0) > 3000 || now - P.sink.t > MP_SEA_MS + 5000) { this.sinkDone(pid, P, false); return true; }
    this.poseGhost(P, dt, false);
    if (!Flight.vessels.includes(g)) Flight.vessels.push(g);
    return true;
  },
  // her going down ends: a wreck where she lies (a room's wreck: five minutes, solid), or under (the sea takes what is
  // left of her: death.js's plunge where the water is, then she is gone). A wreck only where a sunk ship can lie: her
  // last snapshot within MP_SEA_WRECK m of where her ghost was going down, her centre no more than MP_WRECK_AGL over the
  // sea and her keel within MP_WRECK_AGL × 3 of what is under her (the ground rule's margin); else she goes under, no
  // wreck (a forged last snapshot can neither carry her off nor hang a solid wreck in the air)
  sinkDone(pid, P, wreck) {
    const g = P.ghost;
    P.sink = null;
    if (!g) { P.design = null; return; }
    if (wreck && Flight.running) {
      const was = { x: g.x, y: g.y, z: g.z };
      if (P.snap) this.poseGhost(P, 0, true);
      wreck = Math.hypot(g.x - was.x, g.y - was.y, g.z - was.z) <= MP_SEA_WRECK && g.altitude() <= MP_WRECK_AGL && g.groundAltitude() < MP_WRECK_AGL * 3;
      if (!wreck) { g.x = was.x; g.y = was.y; g.z = was.z; } // (she goes under where she was going down)
    }
    if (wreck && Flight.running) {
      P.ghost = null; P.gun = {};
      g.ko = g.ko || { why: 'ship', x: false, t: Flight.time || 0 };
      this.addWreck(g, pid, null);
      if (!Flight.vessels.includes(g)) Flight.vessels.push(g);
    } else {
      const D = typeof Death !== 'undefined' ? Death : null;
      if (D && D.sea && Flight.running && g.body) {
        const c = g.toWorld(g.com.x, g.com.y, g.com.z || 0), L = Terrain.locate(g.body, c.x, c.y, c.z, {});
        if (Terrain.waterAt(g.body, L.a, L.z)) { g.vx = g.vy = g.vz = 0; D.sea(g, Flight, L, c); }
      }
      this.dropGhost(pid, false);
    }
    P.design = null;
  },
  // (review MP-P2-1) host: the room's wrecks, to a player who just joined, one a message (a wreck is a design's rows), so
  // a late joiner meets the same wrecks as everyone else (they stop shells and block sight): its owner, kind, the parts
  // left on it as spawn rows, where it lies (P, Q, C: its centre of mass), how old it is (a, ms) and how long it has been
  // sinking (s, ms; -1 standing), its knock-out (why, x) and the turret a detonation threw (bits, at most 2)
  sendWrecks(pid) {
    if (!Net.isHost) return;
    const now = performance.now();
    const one = (v) => {
      const ids = new Set(v.parts.map((p) => p.id));
      return { b: v.body.id, P: [v.x, v.y, v.z], Q: [v.q.w, v.q.x, v.q.y, v.q.z], C: [v.com.x, v.com.y, v.com.z || 0], r: v.parts.map((p) => {
        const r = [p.id, p.type, +p.x.toFixed(3), +p.y.toFixed(3), p.rot || 0, p.flip ? 1 : 0, +partZ(p).toFixed(3), p.att != null && p.att !== p.id && ids.has(p.att) ? p.att : 0, p.skin || 0];
        if (p.mm != null) r.push(p.mm);
        return r;
      }) };
    };
    for (const w of this.wrecks) {
      const o = w.v;
      if (o.dead || !o.parts.length || this.sinkStart(w) + MP_SINK_MS <= now) continue;
      Net.send({ t: 'wrecks', p: w.pid, k: o.kind, a: Math.round(now - w.t), s: w.sinkAt != null ? Math.round(now - w.sinkAt) : -1, why: o.ko ? o.ko.why : 'hull', x: o.ko && o.ko.x ? 1 : 0,
        ...one(o), bits: (w.bits || []).filter((q) => !q.dead && q.parts.length).slice(0, 2).map(one) }, pid);
    }
  },
  // a wreck from the host as we join (sendWrecks): built from its rows, where it lies, as old as it is; a ground
  // vehicle's only, at most 2·MP_WRECKS held
  onWrecks(m) {
    if (Net.isHost || m.f !== 1 || !this.live || this.wrecks.length >= 2 * MP_WRECKS || !Number.isSafeInteger(m.p) || m.p <= 0 || typeof m.k !== 'string' || !(isGround(m.k) || m.k === 'ship') || !hasOwn(VEHICLE_KINDS, m.k)) return; // ([WP11] a ship's wreck too)
    if (!Number.isFinite(m.a) || !Number.isFinite(m.s)) return;
    const one = (o) => {
      if (!o || !mpNums(o.P, 3) || !mpNums(o.Q, 4) || !mpNums(o.C, 3) || !(Math.hypot(...o.Q) > 0.5) || !mpBody(o.b)) return null;
      const rows = mpSpawnRows(o.r, this.maxParts());
      const v = rows && rows.length ? this.vesselOf(rows, m.k, m.p) : null;
      if (!v) return null;
      v.body = mpBody(o.b); v.x = o.P[0]; v.y = o.P[1]; v.z = o.P[2]; v.q = qnorm(quat(o.Q[0], o.Q[1], o.Q[2], o.Q[3]));
      if (Math.hypot(o.C[0] - v.com.x, o.C[1] - v.com.y, o.C[2] - (v.com.z || 0)) <= (v.reach || 30) + 1) v.com = { x: o.C[0], y: o.C[1], z: o.C[2] }; // (never off the craft)
      v.wreck = true; v.vx = v.vy = v.vz = 0; v.av = v3(0, 0, 0); v.landed = true;
      return Math.abs(Math.hypot(v.x, v.y, v.z) - v.body.radius) < 20000 ? v : null; // (on its body's ground: the host's word, the map may not be in yet)
    };
    const v = one(m);
    if (!v) return;
    const bits = Array.isArray(m.bits) ? m.bits.slice(0, 2).map(one).filter(Boolean) : [];
    for (const q of bits) { q.remote = 0; q.foreign = m.p; q.isDebris = true; q.tossed = true; } // (its pieces carry its owner's part ids: hits never look in them)
    if (bits.length) v.koH = Math.max(v.bounds.maxY, ...bits.map((q) => q.bounds.maxY)) - Math.min(v.bounds.minY, ...bits.map((q) => q.bounds.minY)); // ([WP8] as tall as it stood, its turret on: death.js swamp, as on its owner's screen)
    const now = performance.now(), age = clamp(m.a, 0, MP_WRECK_MS);
    v.ko = { why: m.why === 'ammo' || m.why === 'crew' || (m.why === 'ship' && v.sh) ? m.why : 'hull', x: m.x === 1, t: (Flight.running ? Flight.time || 0 : 0) - age / 1000 }; // (it burns, then smokes, as any wreck: death.js; [WP11] a ship's: 'ship')
    this.addWreck(v, m.p, bits, now - age);
    if (m.s >= 0) { const w = this.wrecks.at(-1); if (w.v === v) w.sinkAt = now - clamp(m.s, 0, MP_SINK_MS); }
  },
};

// ------------------------------------------------------------------ placements
// Airfields and carriers (space.js) have a centre (e, z), a heading `yaw` and half-sizes along (hl) and across
// (hw); (c, s) is the way along them in (east, z), the way a craft placed with that yaw faces.
// Runways: start near the threshold facing along it, later players further down (and off to the side past three).
function airfieldPlacement(af, slot, kind) {
  if (!af) return null;
  const at = (along, side) => ({ e: af.e + af.c * along - af.s * side, z: af.z + af.s * along + af.c * side, yaw: af.yaw });
  if (kind === 'heli') return at(-af.hl * 0.5 + slot * 45, af.hw + 45);
  return at(-af.hl + 90 + (slot % 3) * 230, slot >= 3 ? (slot % 2 ? 12 : -12) : 0);
}
// Carriers: two bow catapults side by side (later players queue behind them); helicopters on the aft deck.
function carrierPlacement(cv, slot, kind) {
  if (!cv) return null;
  const heli = kind === 'heli';
  const along = heli ? -cv.hl + 28 + (slot % 4) * 26 : cv.hl - cv.cat - 4 - Math.floor(slot / 2) * 40;
  const side = heli ? 0 : slot % 2 ? 6 : -6;
  return {
    e: cv.e + cv.c * along - cv.s * side, z: cv.z + cv.s * along + cv.c * side, yaw: cv.yaw,
    carrier: cv, catapult: heli ? null : { length: cv.hl - along - 3, speed: 78 },
  };
}
