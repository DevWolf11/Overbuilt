'use strict';
// Flight scene: simulation loop, time warp, camera, HUD, controls, milestones and saving.

const WARPS = [1, 2, 4, 8, 25, 100, 500, 2500, 10000, 50000, 250000, 1000000];
const PHYS_WARP_MAX = 3; // index of the last physics warp (8x)
const PHYS_DT = 1 / 120;
const NEAR_DIST = 6000;  // vessels closer than this to the active one get full physics
// the autopilot's keys: their actions in the binding table (Keys, controls.js), and the mode each sets
const SAS_KEYS = { sasHold: 'hold', sasPro: 'prograde', sasRetro: 'retrograde', sasOut: 'radialOut', sasIn: 'radialIn', sasTarget: 'target' };
const PLANE_SAS_KEYS = { apHold: 'hold', apLevel: 'level', apHeading: 'heading', apOff: 'off', apAim: 'aim' };
const DRONE_KEYS = { dLevel: 'hold', dAcro: 'acro' }; // (the big update: a drone flies Level, sas 'hold', or Acro)
const NO_SAS_KEYS = {}; // (the ships update: a ship's helm keys are Flight.shipKey's)
// (the ships update) how a ship was lost, v.fate (ship.js's doom: Ship.doom(v, sim, why) sets it), in the strip and the end screen
const SHIP_FATES = { sunk: 'Sunk', capsized: 'Capsized', magazine: 'Lost to a magazine explosion', action: 'Out of action' };
const SHIP_ROW = { sunk: 'Sunk', capsized: 'Capsized', magazine: 'Broken in two', action: 'Out of action' }; // ([WP8] the flight data's damage row: narrow, so short)
const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
const PLANE_SAS = new Set(['hold', 'level', 'heading', 'off', 'aim']); // (the Off button flies the manual law: sas 'manual', PR #40)
// every milestone's name: the flags award() raises that toast and go in the flight's summary (the rest only steer hints)
const MILESTONES = (() => {
  const n = { liftoff: 'Liftoff', alt1k: 'First Hop', space: 'Edge of Space', recoveredSpace: 'Safe Return', 'orbit:earth': 'Into Orbit',
    splashdown: 'Splashdown', drive1k: 'Road Trip', tankRange: 'Tank Range', takeoff: 'Wheels Up', hover: 'Hover', runwayLanding: 'Greaser',
    flyHigh: 'High Flyer', supersonic: 'Sound Barrier', mach2: 'Mach 2', seaplane: 'Seaplane', escapeSun: 'Interstellar', sunDive: 'Icarus' };
  for (const b of [MOON, VENUS, MARS, MERCURY, PHOBOS, JUPITER, EUROPA]) {
    n[`soi:${b.id}`] = `${b.name} Flyby`; n[`orbit:${b.id}`] = `${b.name} Orbit`;
    if (b !== JUPITER) { n[`land:${b.id}`] = `${b.name} Landing`; n[`home:${b.id}`] = `Return from ${b.name}`; }
  }
  return n;
})();
// The milestones the player has reached (rss.milestones: a known flag -> true), so each toasts and is listed once ever,
// unless Settings → Repeat milestones every flight (repeatMs). Cleaned on load; the first time, seeded from an old career
// save's done missions (rss.career, read only: never written or deleted), so a returning player isn't congratulated again.
// Held in memory too, so a storage that fails (a private window, the Node tests) still says each once a session.
const Achieved = {
  KEY: 'rss.milestones',
  got: null,
  OLD: { recoverSpace: 'recoveredSpace', orbitEarth: 'orbit:earth', splash: 'splashdown' }, // (the missions whose id wasn't their flag)
  clean(m) {
    const out = {};
    if (m && typeof m === 'object' && !Array.isArray(m)) for (const k of Object.keys(m)) if (hasOwn(MILESTONES, k) && m[k] === true) out[k] = true;
    return out;
  },
  load() {
    if (this.got) return this.got;
    const raw = store.get(this.KEY, null);
    if (raw == null) { // never written: seed it from career's record, once
      const c = store.get('rss.career', null), done = c && typeof c === 'object' && c.done && typeof c.done === 'object' && !Array.isArray(c.done) ? c.done : {};
      const seed = {};
      for (const id of Object.keys(done)) { const f = hasOwn(this.OLD, id) ? this.OLD[id] : id; if (done[id] && hasOwn(MILESTONES, f)) seed[f] = true; }
      this.got = seed; store.set(this.KEY, seed);
    } else {
      this.got = this.clean(raw);
      if (JSON.stringify(this.got) !== JSON.stringify(raw)) store.set(this.KEY, this.got); // (junk dropped)
    }
    return this.got;
  },
  has(f) { return !!this.load()[f]; },
  add(f) { this.load()[f] = true; store.set(this.KEY, this.got); },
};

const Flight = {
  running: false,
  // the ground update's aim mode (§8): aiming a ground vehicle's guns, the aim camera on, looking round freely (C held),
  // the machine guns firing (Space, the MG button). aimYaw and aimPitch: where the crosshair looks, in the local surface
  // frame (yaw from east toward game north, so turning the hull never swings it); aimDir: that way in the sim; aim: what
  // the crosshair is on (ghud.js: { o, dir, P, d, src, indirect }); sight: the gunner's sight at zoom; zero: Realistic
  // aim's sight setting (m); mouseFire: the left button under pointer lock
  groundAim: false, aimCam: false, freeLook: false, mgFiring: false,
  aimYaw: 0, aimPitch: 0, aimDir: null, aim: null, sight: false, zoom: 3, zero: 800, mouseFire: false,

  init(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.pointers = new Map();
    this.stick = { v: 0, h: 0, r: 0 }; // touch joystick and roll buttons
    this.stickAim = { x: 0, y: 0 }; // the stick in Aim: the circle's rate (x right, y up), shaped (controls.js)
    this.scale = 12;
    this.bindDom();
  },

  // ------------------------------------------------------------------ lifecycle
  // opts (multiplayer): { place: { e, z, yaw, catapult }, time, mp: { mode, solo, phase } }; place.air { alt, speed }:
  // start flying, that high over the spot at that speed with the gear up; keep: vessels to keep (other players' wrecks,
  // the Practice Battle's AI), as they are
  start(design, opts) {
    this.design = design;
    this.mp = (opts && opts.mp) || null;
    this.spawnOpts = opts || null;
    const parts = partsFromDesign(design.parts); // (with their depth, paint and what each is attached to)
    const adjAll = buildAdjacency(parts);
    const ctrl = findControlPart(parts);
    const keep = componentOf(ctrl.id, adjAll);
    const ps = parts.filter((p) => keep.has(p.id));
    for (const p of ps) if (p.att != null && !keep.has(p.att)) p.att = null; // its host was left behind
    const adj = new Map();
    for (const p of ps) adj.set(p.id, new Set([...adjAll.get(p.id)].filter((id) => keep.has(id))));
    const v = new Vessel(ps, adj, EARTH);
    v.name = design.name || (design.kind === 'tank' || design.kind === 'drone' || design.kind === 'ship' ? VEHICLE_KINDS[design.kind].name : 'Rocket');
    v.kind = VEHICLE_KINDS[design.kind] ? design.kind : 'rocket';
    v.stages = computeStages(ps, adj, ctrl.id);
    v.rebuildGroups();
    // a new flight of a plane starts in the mode Settings → Planes start in picks: hold, the autopilot, unless another is
    // chosen (level, heading, Off's manual law, or Aim, the mouse aim, in 3D only: else hold)
    if (v.kind === 'plane') { const m = Settings.get('planeStart'); v.sas = m === 'aim' ? (this.aim3D() ? 'aim' : 'hold') : ['level', 'heading', 'manual'].includes(m) ? m : 'hold'; }
    // (the big update) a drone: no stage to find, its motors on; Level (Settings → Drones start in: Acro for a multirotor);
    // a winged one with its throttle up for its air start
    if (v.kind === 'drone') {
      for (const p of v.parts) if (p.def.thrust) p.active = true;
      v.stageIdx = v.stages.length;
      v.sas = !v.aircraft && Settings.get('droneStart') === 'acro' ? 'acro' : 'hold';
      v.throttle = v.aircraft ? 0.7 : 0;
    }
    if (v.kind === 'ship') v.sas = 'hold'; // (the ships update: the helm holds her heading when the rudder is let go; Ships: hold toggles hand steering)
    if (v.docks.length) v.droneChoice = Drone.cleanChoice(design.drone); // (the drone its bays carry: a stock one, or a saved design)
    if (v.sh && v.sh.cv && typeof Carrier !== 'undefined') v.airChoice = Carrier.cleanAir(design.air, v.parts); // [C2] (the aircraft her Hangar Decks carry)
    if (v.aimed.length) Aim.limits(v); // (how far its turrets turn and its guns dip: worked out now, not on the first frame it aims)
    // each kind starts at its own site: the pad, the runway or the helipad
    const K = VEHICLE_KINDS[v.kind];
    // a plane on floats and no wheels starts on the water, nose out to sea (and a ship, the ships update: her site is the bay;
    // [WP5] a plane with a hull part too, a flying boat: def.hull is only ever a ship part's)
    const sea = v.kind === 'plane' && v.parts.some((p) => p.def.float || p.def.hull) && !v.wheels.length, bay = sea || K.site === 'bay';
    const P = opts && opts.place && !(sea && opts.place.soft) ? opts.place : null; // a spawn point: an airfield or a carrier's deck
    if (P) v.placeOnSurface(EARTH, siteAngle(EARTH, P.e), K.launchRot, P.z, P.yaw || 0);
    else v.placeOnSurface(EARTH, siteAngle(EARTH, EARTH.sites[sea ? 'bay' : K.site].east), K.launchRot, 0, bay ? Math.PI : 0);
    const air = P && P.air ? P.air : v.kind === 'drone' && v.dr && v.dr.wing ? { alt: 120, speed: 26 } : null; // (a winged drone can't take off: it starts in the air wherever it starts, the helipad, a spawn point's drone pad, a room's or a battle's place; it sat on the ground at a room's and a battle's)
    if (air) { // an air start: raised over the spot, flying along its nose, gear up
      const r = v.radius(), up = +air.alt || 0, sp = +air.speed || 0, f = v.axis(v.pilot.F.x, v.pilot.F.y, v.pilot.F.z);
      v.x += (v.x / r) * up; v.y += (v.y / r) * up; v.z += (v.z / r) * up;
      v.vx = f.x * sp; v.vy = f.y * sp; v.vz = f.z * sp;
      v.landed = false;
      if (v.hasRetract) { v.gearUp = true; for (const p of v.wheels) if (p.def.wheel.retract) p.retracted = true; }
    }
    // (the ships update) a craft that floats, started on the water: afloat at her marks there, still, the telegraph at Stop
    // (ship.js; a spot too shallow is moved out to sea). An air start stays in the air.
    if (!air && v.hydro && typeof Ship !== 'undefined' && Ship.overWater(v)) Ship.launch(v, P);
    if (v.kind === 'heli') v.throttle = 0;
    if (v.kind === 'drone') v.dl = { t: 0, at0: { x: v.x, y: v.y, z: v.z }, t0: 0 }; // (the law's state, drone.js: where it took off, for safe-arm and home)
    // a ground vehicle's battlefield props (props.js), laid out now if they aren't yet: part of the launch, not a stall a
    // frame or two into the drive
    if (typeof Props !== 'undefined' && (v.gv || v.gear.length)) Props.needNear(v.x, v.y, v.z);
    const kept = opts && Array.isArray(opts.keep) ? opts.keep.filter((o) => o && o !== v && !o.dead) : [];
    this.resetState([v, ...kept], v, opts && opts.time != null ? opts.time : 0);
    if (P && P.catapult && v.kind === 'plane') this.armCatapult(v, P);
    if (P && P.air && v.kind === 'plane' && (v.stages[v.stageIdx] || []).some((id) => { const p = v.byId.get(id); return p && p.def.thrust && p.def.air; })) this.stage(); // (an air start comes with its engines running: stage 1, as STAGE would)
    this.scale = this.naturalScale(v);
    if (v.kind === 'drone') this.setFpv(Settings.get('droneView') !== 'chase', true); // (the big update: a drone starts in the view last picked, FPV by default)
    this.updateDvEstimate();
    this.updateHUD(true);
    if (!this.mp) this.save();
    $('#warp').hidden = !!this.mp;
    Controls.relayout(); // (the custom touch layout, and the stick's place)
  },

  // The view's scale that frames a craft (planes lie on their side; a drone is small: the camera comes closer)
  naturalScale(v) {
    if (isSea(v.kind) && typeof Ship !== 'undefined' && Ship.chaseFar && typeof Render3D !== 'undefined' && Render3D.supported && !Render3D.failed && !Silly.on('retro2d')) { const W = typeof innerWidth !== 'undefined' ? innerWidth : 800, H = typeof innerHeight !== 'undefined' ? innerHeight : 600; return H / 2 / Math.tan((25 * Math.PI) / 180) / Ship.chaseFar(v, W, H); } // [WP12] (a ship's follow camera from her reach, the aim camera's own, or farther on a screen too narrow for it (a phone in portrait): a destroyer whole, a RIB close, eased into on her loss; the 2D view keeps its framing)
    const h = v.bounds.maxY - v.bounds.minY, w = v.bounds.maxX - v.bounds.minX;
    const tall = v.kind === 'plane' ? w : h, wide = v.kind === 'plane' ? h : w;
    const W = typeof innerWidth !== 'undefined' ? innerWidth : 800, H = typeof innerHeight !== 'undefined' ? innerHeight : 600;
    return clamp(Math.min((H * 0.42) / tall, (W * 0.5) / wide), 1.5, v.kind === 'drone' ? DRONE.LAUNCH.SCALE : 40);
  },

  resetState(vessels, active, time) {
    this.vessels = vessels;
    this.active = active;
    this.time = time;
    this.warpIdx = 0;
    this.mapMode = false;
    FX.clear();
    this.flags = {};
    this.fresh = {}; // (the milestones this flight reached that the summary lists: new ones, or every one with repeatMs)
    this.stats = { maxAlt: 0, maxSpeed: 0, maxG: 0 };
    this.driven = 0; this.hoverSince = null; this.lastCheck = time;
    this.destroyed = false;
    this.crashedAt = null; // (the big update: when the active craft crashed in one fireball, death.js; the end screen counts from it)
    this.carrierDown = null; // (the big update's drones: the tank knocked out under its flown drone, its LAST FLIGHT's)
    this.endReset(); // (and the last life's end: its strip, its end screen still waiting)
    this.ended = false;
    this.paused = false;
    this.flash = null;
    this.prediction = null;
    this.approach = null;
    this.window = null;
    this.target = null;
    this.predTimer = 0; this.hudTimer = 0; this.dvTimer = 0; this.saveTimer = 10;
    this.dvLeft = 0;
    this.camAbs = this.absPos(active);
    this.camRel = { b: active.body, x: active.x, y: active.y, z: active.z };
    this.viewQ = this.viewFrame(active.x, active.y, active.z);
    this.viewRot = Math.PI / 2 - Math.atan2(active.y, active.x);
    this.machWas = 0;
    this.firing = false; this.mgFiring = false; this.shotYet = false; this.fireTap = false; // (a press while the last craft was lost fires nothing here: review P5-MODES-1)
    this.aimReset(); // (a new flight: aimed afresh along the hull, out of the sight)
    this.spectate = null; // multiplayer: someone else's craft the camera follows after ours is lost
    this.catapult = null; this.wireCaught = false;
    this.setFpv(false, true); this.clearImpact(); this.droneLift = 0; this.gimbalReset(); // (the big update's drones: chase view, no impact view, the lever and the gimbal at rest)
    Combat.reset(this);
    this.running = true;
    MapView.focusVessel();
    $('#btn-map').classList.remove('on'); document.body.classList.remove('mapping');
    $('#map-legend').hidden = true;
    $('#btn-center').hidden = true;
    this.syncSas();
    this.syncAwake();
    const silly = Silly.list.filter(([k]) => Silly.on(k)).map(([, name]) => name);
    if (silly.length) this.toast(`Silly settings on: ${silly.join(', ')}`);
  },

  stop() {
    this.running = false;
    this.setFpv(false, true); this.clearImpact();
    Sound.engine(0, 0); Sound.wind(0); Sound.buzz(0); Sound.laser(0); if (Sound.sea) Sound.sea(null); // ([WP12] a ship's)
    this.aimReset();
    this.syncAwake();
  },

  revert() {
    if (this.mp) { MP.respawn(); return; }
    if (GroundAI.battle && GroundAI.revert(this)) return; // (a Practice Battle: back on its pad, the AI kept)
    if (typeof Ship !== 'undefined' && Ship.battle && Ship.battleRevert(this)) return; // [WP10b] (the Naval Practice battle: back at her start, the computer's ships kept)
    store.set('rss.flight', null);
    const k = this.design.kind, place = typeof Spawns !== 'undefined' ? Spawns.solo(k).place : k === 'tank' ? GroundMode.soloPlace(k) : null; // (back where it starts: the spot picked in Sandbox, else as ever, Armour on its range)
    this.start(this.design, place ? { place } : undefined);
  },

  // What a flight under way holds on to: the screen kept on, and the sound running. Paused or over, both are
  // let go, and the screen too once the craft is lost; out of sight the browser drops the lock (and Sound
  // sleeps), so it's taken again on the way back. (Multiplayer keeps the screen on for the room: MP.awake.)
  syncAwake() {
    Sound.setLive(this.running && !this.paused && !this.ended);
    const want = this.running && !this.paused && !this.ended && !this.destroyed && !document.hidden, L = this.wakeLock;
    if (!want) { if (L) { this.wakeLock = null; L.release().catch(() => {}); } return; }
    if (L || this.lockAsked || !navigator.wakeLock) return;
    try {
      this.lockAsked = true;
      navigator.wakeLock.request('screen').then((l) => {
        this.lockAsked = false; this.wakeLock = l;
        l.addEventListener('release', () => { if (this.wakeLock === l) this.wakeLock = null; });
        this.syncAwake(); // (let go at once if the flight paused or ended meanwhile)
      }).catch(() => { this.lockAsked = false; });
    } catch (e) { this.lockAsked = false; /* not available */ }
  },
  // Pausing (the menu, a recovered craft): the HUD is brought up to date once, then left alone until the flight
  // carries on.
  setPaused(on) {
    this.paused = on;
    if (on) { this.updatePrediction(); this.updateDvEstimate(); this.updateHUD(true); }
    this.syncAwake();
  },

  // ------------------------------------------------------------------ save / resume
  // (the big update) a drone from a bay is never saved: its tank is, with that drone back in its bay (Drone.forSave), and
  // the tank is the craft flown when the save comes back
  serialize() {
    const keep = this.vessels.filter((v) => (v.control || v === this.active) && !v.dead && !v.ai && !v.wreck && v.parts.length && !v.carrier);
    const a = this.active && this.active.carrier ? this.active.carrier : this.active;
    const out = {
      v: 2, time: this.time, design: this.design,
      active: keep.indexOf(a), flags: this.flags, fresh: this.fresh, stats: this.stats,
      target: this.target ? this.target.id : null, scale: a && a !== this.active && a._scale != null ? a._scale : this.scale,
      vessels: keep.map((v) => v.serialize()),
    };
    const o2 = keep.some((v) => v.drone || (v.docks && v.docks.length)) && typeof Drone !== 'undefined' ? Drone.forSave(out, this, keep) : out; // (a bay: its lid saved shut too)
    return keep.some((v) => v.sh && v.sh.cv) && typeof Carrier !== 'undefined' ? Carrier.forSave(o2, this, keep) : o2; // [C2] (a carrier's plane up: back in its hangar)
  },
  save() {
    if (this.mp || !this.running || this.ended || !this.active || !this.active.parts.length || this.active.dead) return; // (dead: crashed in one piece, death.js)
    if (typeof GroundAI !== 'undefined' && GroundAI.battle) return; // (a Practice Battle's vehicle is lent, and the battle can't be saved: nothing to resume)
    if (typeof Ship !== 'undefined' && Ship.battle) return; // [WP10b] (the Naval Practice battle's ship too)
    if (this.carrierDown) return; // (a LAST FLIGHT: the tank is lost, its drone not saved)
    if (this.destroyed && !this.vessels.some((v) => v.control && !v.dead && v !== this.active)) return;
    store.set('rss.flight', this.serialize());
  },
  restore(d) {
    this.mp = null; this.spawnOpts = null;
    $('#warp').hidden = false;
    const vessels = d.vessels.map((x) => Vessel.restore(x));
    for (const v of vessels) if (v.kind === 'plane' && v.sas === 'off') v.sas = 'manual'; // (a save from before PR #40: its Off is the manual law now)
    let maxId = 0;
    for (const v of vessels) for (const p of v.parts) maxId = Math.max(maxId, p.id);
    _partSeq = Math.max(_partSeq, maxId + 1);
    for (const v of vessels) if (v.docks.length && typeof Drone !== 'undefined') v.droneChoice = Drone.cleanChoice(d.design && d.design.drone); // (the drone its bays carry)
    for (const v of vessels) if (v.sh && v.sh.cv && typeof Carrier !== 'undefined') v.airChoice = Carrier.cleanAir(d.design && d.design.air, v.parts); // [C2] (her air wing)
    const active = vessels[clamp(d.active, 0, vessels.length - 1)] || vessels[0];
    this.design = d.design;
    this.resetState(vessels, active, d.time || 0);
    this.flags = d.flags || {};
    this.fresh = d.fresh && typeof d.fresh === 'object' && !Array.isArray(d.fresh) ? Achieved.clean(d.fresh) : {};
    this.stats = d.stats || this.stats;
    this.target = d.target ? BODY_BY_ID[d.target] : null;
    this.scale = d.scale || 12;
    this.updatePrediction();
    this.updateDvEstimate();
    this.updateHUD(true);
    Controls.relayout();
  },

  // ------------------------------------------------------------------ helpers
  absPos(v) {
    const b = bodyPos(v.body, this.time);
    return { x: b.x + v.x, y: b.y + v.y, z: v.z };
  },
  dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z); },
  // The view's axes at a body-relative point: y up, x east, z north. Returns the sim -> view rotation.
  viewFrame(x, y, z) {
    const F = surfaceFrame(x, y, z);
    return qconj(qbasis(F.east, F.up, F.north));
  },
  toast(t, k) { UI.toast(t, k); },

  canRails() {
    const v = this.active;
    if (!v || !v.parts.length) return false;
    if (v.sh && Ship.busy(v)) return 'damage'; // ([WP8] water coming in, a fire, her damage control at work: the rails would stop it all; aground as well as afloat)
    if (v.landed && v.speed() < 0.2) return true;
    // (the ships update: a ship afloat, still, her telegraph at Stop, is moored for the warp: she sleeps on the swell)
    if (v.sh && v.afloat && v.speed() < 0.5 && !(v.thrust > 0) && !v.sh.tel && !v.fate) { Ship.moor(v, this); return true; } // ([WP8] never a doomed one: she is going down)
    if (v.thrust > 0) return 'engines';
    if (v.altitude() < v.body.warpAlt) return v.body.atmoHeight ? 'atmosphere' : v.body.star ? 'star' : 'surface';
    return true;
  },

  setWarp(i) {
    if (this.mp) { this.warpIdx = 0; this.updateHUD(true); return; } // everyone shares one clock
    if ((typeof GroundAI !== 'undefined' && (GroundAI.battle || GroundAI.range)) || (typeof Ship !== 'undefined' && Ship.battle)) { this.warpIdx = 0; this.updateHUD(true); return; } // (the Tank Range's and the Practice Battle's bar takes the warp's place: their AI run on the sim's clock; [WP10b] the Naval Practice battle's too)
    i = clamp(i, 0, WARPS.length - 1);
    if (i > PHYS_WARP_MAX) {
      const ok = this.canRails();
      if (ok !== true) {
        const why = { engines: 'Cut the engines to time warp faster', atmosphere: 'Can’t time warp faster inside an atmosphere', star: 'Too close to the Sun for faster time warp', damage: 'Can’t time warp faster while she floods, burns or her crew fight the damage' }[ok] // ([WP8] damage: Ship.busy)
          || 'Too close to the surface for faster time warp';
        this.toast(why);
        i = Math.min(i, PHYS_WARP_MAX);
      }
    }
    if (i > PHYS_WARP_MAX && this.warpIdx <= PHYS_WARP_MAX) for (const v of this.vessels) v.av = v3();
    this.warpIdx = i;
    this.updateHUD(true);
  },

  setSas(mode) {
    const v = this.active;
    if (!v) return;
    if (v.kind === 'drone') { this.droneSas(v, mode); return; } // (the big update: Level or Acro)
    if (mode === 'target' && !this.target) { this.toast('Pick a target on the map first'); return; }
    if (v.kind === 'plane' && mode === 'off') mode = 'manual'; // (a plane's Off: the manual law, PR #40)
    if (v.kind === 'plane' && mode === 'aim' && !this.aim3D()) { this.toast('Aim needs the 3D view'); return; }
    v.sas = v.sas === mode && mode !== 'hold' ? 'hold' : mode;
    v.holdPitch = v.holdBank = v.altHold = v.hdgHold = null; // each mode starts from where the craft is now
    if (v.kind === 'plane') this.toast({ hold: 'Autopilot: hold attitude', level: 'Autopilot: level flight, holding altitude', heading: 'Autopilot: holding heading and altitude (A/D turn)', manual: 'Autopilot off: you fly it',
      aim: Controls.touch ? 'Aim: the stick moves the circle, the plane flies to it (drag the view to look round)' : 'Aim: the mouse moves the circle, the plane flies to it (keys still fly it)' }[v.sas]);
    this.syncSas();
  },
  // Planes get their own autopilot buttons; everything else gets the rocket set.
  // (the big update) A drone gets its mode pad: Level, Acro, View, Home, Land, and Tank for one from a bay (data-drone).
  syncSas() {
    const v = this.active, m = v ? (v.sas === 'manual' ? 'off' : v.sas) : 'hold', plane = !!v && v.kind === 'plane', drone = !!v && v.kind === 'drone';
    document.querySelectorAll('#sas-bar .sas-btn').forEach((b) => {
      const d = b.dataset.drone, pressed = b.dataset.dact ? (b.dataset.dact === 'view' && drone && !!this.fpv) || (b.dataset.dact === 'lock' && drone && !!(v.dl && v.dl.lockOn)) : b.dataset.sas === m;
      if (b.getAttribute('aria-pressed') !== String(pressed)) b.setAttribute('aria-pressed', String(pressed));
      const hide = plane ? !!d || !PLANE_SAS.has(b.dataset.sas) || (b.dataset.sas === 'aim' && !this.aim3D()) : drone ? !d || (d === 'bay' && !v.carrier) || (b.dataset.dact === 'lock' && (!v.dr || !!v.dr.wing || !v.dr.cam)) : !!b.dataset.plane || !!d;
      if (b.hidden !== hide) b.hidden = hide;
    });
    $('#sas-bar').classList.toggle('plane', plane);
    $('#sas-bar').classList.toggle('drone', drone);
    if (drone || this._drone) this.syncDroneBody(v); // (an old craft: never, after the first)
  },

  // ------------------------------------------------------------------ drones (the big update; drone.js has the rest)
  // Level (sas 'hold': the stick asks for a ground speed, letting go stops it and holds its height) or Acro (the stick
  // sets rates, nothing levels it, the throttle is the pilot's), for a multirotor or a winged drone alike. Either takes
  // the drone back from Home, Land or holding (dl.mode 'pilot'). Not on a hulk nobody flies.
  droneSas(v, mode) {
    if (this.inert(v) || (mode !== 'hold' && mode !== 'acro')) return;
    v.sas = mode;
    if (v.dl && v.dl.lockOn) Drone.unlock(this, v);
    if (v.dl) { v.dl.mode = 'pilot'; v.dl.hold = null; v.dl.wh = null; v.dl.autoLand = false; } // (each mode starts from where it is now)
    this.toast(mode === 'acro' ? 'Acro: the stick turns it and nothing levels it; the throttle is yours'
      : v.aircraft ? 'Level: the stick banks and dives it; let go and it flies straight and level' : 'Level: the stick flies it; let go and it stops and holds its height');
    this.syncSas();
    this.updateHUD(true);
  },
  // the body's classes for a drone: drone (its HUD: the stage box goes, the mode pad comes), drone-level (a multirotor in
  // Level: the throttle box is the climb lever, Max and Cut hold to climb and descend). Written on a change only.
  syncDroneBody(v) {
    const drone = !!v && v.kind === 'drone' && !this.destroyed, lvl = drone && this.droneLevel(v), bc = document.body.classList;
    if (bc.contains('drone') !== drone) bc.toggle('drone', drone);
    if (bc.contains('drone-level') !== lvl) { bc.toggle('drone-level', lvl); this.droneLift = 0; $('#btn-tmax').textContent = lvl ? '▲' : 'Max'; $('#btn-tcut').textContent = lvl ? '▼' : 'Cut'; this.updateThrottleDom(); }
    $('#throttle-track').setAttribute('aria-label', lvl ? 'Climb lever: up climbs, down descends, let go to hold the height' : 'Throttle');
    // the roll buttons' labels: a Level drone's slide (Settings → Drone stick: Tilt, its turn), from the bindings
    const tilt = Settings.get('droneStick') === 'tilt', what = !lvl ? null : tilt ? 'Turn' : 'Slide';
    for (const [id, k, side] of [['#rot-left', 'rollL', 'left'], ['#rot-right', 'rollR', 'right']]) {
      const e = $(id), t = what ? `${what} ${side} (${Keys.k(k)})` : e.dataset.aria.replace('{k}', Keys.k(k));
      if (e.getAttribute('aria-label') !== t) e.setAttribute('aria-label', t);
    }
    this._drone = drone;
  },

  // ------------------------------------------------------------------ ships (the ships update; ship.js has the rest)
  // The helm's inputs, Flight's side of it: the engine-order telegraph (v.sh.tel, -3 Full astern … 0 Stop … 4 Flank),
  // rung a step at a time by W/S (and the throttle keys; held: another step after SHIP.TEL_HOLD s, then every
  // TEL_REPEAT s), set at once by Z (Flank), X (Stop) and the touch lever; the rudder is the stick, v.ctl.h (−1 port …
  // +1 starboard, readControls as a car's steering); v.sas 'hold' (the helm holds her heading when the rudder is let go)
  // or 'manual' (hand steering). Ship.pre (ship.js core) turns ctl.h and sas into the rudder (sh.rud, sh.hold) and the
  // telegraph into her engines' demand; for a ship readControls keeps ctl.v at 0, so its own stepping of the telegraph
  // from ctl.v (for a craft driven that way) never rings a second step. A ship with no hull aboard (no v.sh) has no helm.
  helmOf(v) { return !!v && v.kind === 'ship' && !!v.sh && !v.dead ? v.sh : null; },
  // (a key's press rings its step at once, shipKey, however short the tap; held, readControls rings on: helmKeys)
  helmKeys(v, dir, dt) {
    const H = this._helm || (this._helm = { dir: 0, t: 0 });
    dir = Math.sign(dir);
    if (!this.helmOf(v) || this.paused) { H.dir = dir; return; }
    if (dir !== H.dir) { H.dir = dir; H.t = 0; return; } // (the press rang its step; another key, or none, starts afresh)
    if (!dir) return;
    H.t += dt;
    if (H.t >= SHIP.TEL_HOLD) { H.t -= SHIP.TEL_REPEAT; this.setTel(v, v.sh.tel + dir); } // (held: another step, and on)
  },
  // ring the telegraph to t (a click, a buzz; drag: the lever's own, a lighter one)
  setTel(v, t, drag) {
    const sh = this.helmOf(v);
    if (!sh || this.inert(v)) return;
    t = clamp(Math.round(t), -3, 4);
    if (!(t === t) || t === sh.tel) return;
    sh.tel = t;
    Sound.click(); haptic(drag ? 6 : 12);
    this.updateThrottleDom();
    if (typeof Ship !== 'undefined') Ship.hud(this);
  },
  // the telegraph's words, short: one or two lines for the lever's label
  telWord(t, short) {
    const n = SHIP.TEL_NAMES[clamp(Math.round(t), -3, 4) + 3] || 'Stop';
    if (!short) return t > 0 && t < 4 ? `${n} ahead` : n;
    return t < 0 ? n.replace(' ', '\n') : t > 0 && t < 4 ? `${n}\nahead` : n;
  },
  // the throttle box as the telegraph lever, eight detents (Stop three-sevenths up, the line across it): the fill runs from
  // Stop to the rung order (up ahead, down astern), the order as its label
  telDom(v) {
    const t = v.sh.tel, f = $('#throttle-fill'), L = $('#throttle-label'), txt = this.telWord(t, true);
    const lo = `${(((Math.min(t, 0) + 3) / 7) * 100).toFixed(1)}%`, h = `${((Math.abs(t) / 7) * 100).toFixed(1)}%`;
    if (f.style.bottom !== lo) f.style.bottom = lo;
    if (f.style.height !== h) f.style.height = h;
    if (L.textContent !== txt) L.textContent = txt;
    f.classList.toggle('astern', t < 0);
  },
  // body.ship (the ground HUD's ship layer, style.css): the lever's buttons and label are the telegraph's, and back
  syncShipBody(on) {
    this._bodyShip = on;
    if (typeof document === 'undefined') return;
    document.body.classList.toggle('ship', on);
    const lvl = document.body.classList.contains('drone-level'), mx = $('#btn-tmax'), ct = $('#btn-tcut');
    mx.textContent = on ? 'Flank' : lvl ? '▲' : 'Max'; ct.textContent = on ? 'Stop' : lvl ? '▼' : 'Cut';
    mx.title = on ? `Flank speed (${Keys.k('thrFull')})` : ''; ct.title = on ? `All stop (${Keys.k('thrCut')})` : '';
    $('#throttle-track').setAttribute('aria-label', on ? 'Engine-order telegraph: up rings ahead, down astern, Stop just under the middle' : lvl ? 'Climb lever: up climbs, down descends, let go to hold the height' : 'Throttle');
    $('#throttle-fill').classList.remove('astern'); $('#throttle-fill').style.bottom = '';
    this.updateThrottleDom();
  },
  // A ship's own keys (true: taken): Z flank, X stop, the heading hold, the CIWS, damage control's priority, the bridge view
  shipKey(e) {
    const v = this.active, K = (id) => Keys.is(e.code, id), sh = this.helmOf(v);
    if (!v || this.destroyed) return false;
    if (K('thrFull') || K('thrCut')) { if (sh) this.setTel(v, K('thrFull') ? 4 : 0); return true; }
    const up = K('fwd') || K('thrUp'), dn = K('back') || K('thrDown');
    if (up !== dn) { // (W/S and the throttle keys: a step now; held, helmKeys rings on after SHIP.TEL_HOLD s)
      if (sh) { this.setTel(v, sh.tel + (up ? 1 : -1)); const H = this._helm || (this._helm = { dir: 0, t: 0 }); H.dir = up ? 1 : -1; H.t = 0; }
      return true;
    }
    if (K('sView')) { this.setBridge(!this.bridge); return true; }
    if (v.sh && v.sh.cv && (K('sCap') || K('sStrike') || K('sRecall')) && typeof Carrier !== 'undefined') { Carrier.order(this, v, K('sCap') ? 'cap' : K('sStrike') ? 'strike' : 'recall'); Sound.click(); this.updateHUD(true); return true; } // [C3] (a carrier's air wing: CAP, a strike, recall; any other ship's 8, 9 and 0 as before)
    if (!sh || this.inert(v)) return false;
    if (K('sHold')) {
      v.sas = v.sas === 'manual' ? 'hold' : 'manual'; sh.hold = null;
      this.toast(v.sas === 'manual' ? 'Hand steering: the rudder centres when you let go' : 'Heading hold: let go of the rudder and she holds her heading');
    } else if (K('sCiws')) {
      sh.ciwsOn = !sh.ciwsOn;
      this.toast(!v.ciws.length ? 'No CIWS aboard' : sh.ciwsOn ? 'CIWS: firing by itself at anything coming in' : 'CIWS: holding fire');
    } else if (K('sDc')) {
      const P = ['auto', 'flood', 'fire'], i = (P.indexOf(sh.dcPri) + 1) % P.length;
      sh.dcPri = P[i];
      this.toast(`Damage control: ${['anything first', 'flooding first', 'fires first'][i]}`);
    } else return false;
    Sound.click(); this.updateHUD(true);
    return true;
  },
  // The bridge view (Ships: H): the eye over her wheelhouse, looking along the bow and rolling with her (render3d's
  // first-person path, at 60°); off with any other view change (setFpv). Not while her guns aim (the aim camera has it).
  setBridge(on) {
    const v = this.active;
    if (on && !(v && isSea(v.kind) && v.sh)) on = false;
    else if (on && !(typeof App !== 'undefined' && App.use3D())) { this.toast('The bridge view needs the 3D view'); on = false; }
    else if (on && this.groundAim) { this.toast('Her guns have the camera: the bridge view is for sailing'); on = false; }
    this.bridge = !!on;
    if (typeof Render3D !== 'undefined' && Render3D.setFpv) Render3D.setFpv(this.bridge, this.bridge ? 60 : 50);
    Controls.keyHints(this, true);
    return this.bridge;
  },
  // a multirotor flown Level: the climb lever
  droneLevel(v) { return !!v && v.kind === 'drone' && v.sas !== 'acro' && !v.aircraft; },
  // First person (FPV) or the chase view. FPV needs the 3D view and a camera aboard; the choice is remembered for the next
  // drone (Settings → Drone view: FPV keeps its level-horizon kind). quiet: no toast (a start, a switch, a death).
  setFpv(on, quiet) {
    const v = this.active;
    this.bridge = false; // (the ships update: a ship's bridge view shares the renderer's camera: any view change leaves it)
    if (on) {
      if (!v || v.kind !== 'drone') on = false;
      else if (!(typeof App !== 'undefined' && App.use3D())) { if (!quiet) this.toast('FPV needs the 3D view'); on = false; }
      else if (!v.dr || !v.dr.cam) { if (!quiet) this.toast('No camera aboard'); on = false; }
    }
    on = !!on;
    if (on && !quiet && this.fpv !== on) this.gimbalReset();
    this.fpv = on;
    if (typeof document !== 'undefined' && document.body && document.body.classList.contains('fpv') !== on) document.body.classList.toggle('fpv', on);
    if (typeof Render3D !== 'undefined' && Render3D.setFpv) Render3D.setFpv(on, on ? Drone.fov(v, this) : 50);
    if (!quiet) { // (the FPV kind last used, first person or with the horizon held level, kept in rss.droneView while the chase view is picked)
      const was = Settings.get('droneView');
      if (was !== 'chase') store.set('rss.droneView', was);
      Settings.set('droneView', !on ? 'chase' : was !== 'chase' ? was : store.get('rss.droneView', 'fpv') === 'fpvLevel' ? 'fpvLevel' : 'fpv');
      this.syncSas(); Controls.keyHints(this, true);
    }
    return on;
  },
  // the gimbal camera: looking along the drone's heading, level (yaw ±170°, pitch −85° to +20°), zoom 1×, 4×, 12×, thermal
  gimbalReset() { this.gim = { yaw: 0, pitch: 0, zoom: 0, thermal: false, pz: 1 }; },
  gimbalOn() { const v = this.active; return !!(this.fpv && v && v.kind === 'drone' && v.dr && v.dr.cam && v.dr.cam.def.drone.cam.gimbal); },
  gimbalBy(dx, dy, k = 0.004) {
    const g = this.gim, z = [1, 4, 12][g.zoom] || 1;
    g.yaw = clamp(g.yaw - (dx * k) / z, -2.967, 2.967); g.pitch = clamp(g.pitch - (dy * k) / z, -1.484, 0.349);
  },
  gimbalZoom(dir) {
    const g = this.gim, z = clamp(g.zoom + dir, 0, 2);
    if (z === g.zoom) return;
    g.zoom = z; Sound.click();
    if (typeof Render3D !== 'undefined' && Render3D.setFpv) Render3D.setFpv(true, Drone.fov(this.active, this));
  },
  gimbalThermal() {
    if (!this.gimbalOn()) { this.toast(this.fpv ? 'Thermal needs a gimbal camera' : 'Thermal: in the FPV view, with a gimbal camera'); return; }
    this.gim.thermal = !this.gim.thermal; Sound.click();
    this.toast(this.gim.thermal ? 'Thermal on: vehicles show through smoke' : 'Thermal off');
  },
  // The impact view (a warhead gone off, drone.js): any key, tap or click ends it at once
  clearImpact() {
    if (!this.impactCam) return false;
    this.impactCam = null;
    if (typeof document !== 'undefined' && document.body) document.body.classList.remove('impactcam');
    return true;
  },
  // A drone's own keys (the binding table's Drones group, context 'drone'), and the throttle's Full and Cut that a Level
  // multirotor doesn't have (its lever is Shift/Ctrl). true when the key was one of them.
  droneKey(e) {
    const v = this.active, K = (id) => Keys.is(e.code, id);
    if (K('dHome')) { if (!this.inert(v)) Drone.home(this, v); return true; }
    if (K('dLand')) { if (!this.inert(v)) Drone.land(this, v); return true; }
    if (K('dLock')) { if (!this.inert(v)) Drone.lockOn(this, v); return true; }
    if (K('dView')) { this.setFpv(!this.fpv); return true; }
    if (K('dThermal')) { this.gimbalThermal(); return true; }
    if ((K('thrFull') || K('thrCut')) && this.droneLevel(v)) return true; // (Level: the lever, not a throttle)
    if (K('camera') && this.gimbalOn()) { this.gimLook = performance.now(); return true; } // (held: the mouse looks round; a tap centres it)
    return false;
  },
  // Flaps in three steps; retractable gear up and down. (the big update) Neither moves on a hulk nobody flies (inert)
  cycleFlaps() {
    const v = this.active;
    if (this.inert(v)) return;
    if (!v || !v.hasFlaps) { this.toast('No flaps on this craft'); return; }
    v.flaps = v.flaps >= 1 ? 0 : v.flaps + 0.5;
    Sound.click();
    this.updateHUD(true);
  },
  toggleGear() {
    const v = this.active;
    if (this.inert(v)) return;
    if (!v || !v.hasRetract) { this.toast('No retractable gear on this craft'); return; }
    if (!v.gearUp && v.wheelsDown) { this.toast('Can’t raise the gear on the ground'); return; }
    v.gearUp = !v.gearUp;
    for (const p of v.wheels) if (p.def.wheel.retract) p.retracted = v.gearUp;
    Sound.click();
    this.toast(v.gearUp ? 'Gear up' : 'Gear down');
    this.updateHUD(true);
  },
  // Over-stressed wings tear off and tumble away as debris (as do parts shot or knocked off), taking what's
  // attached to them along (the engines and stores on a wing), unless the craft itself hangs off them.
  // cause: 'g' (too much load), 'speed' (flutter, past a wing's speed limit), 'impact', or a hit.
  ripParts(v, parts, cause = 'g') {
    if (v.dead) return; // (the big update: a craft that crashed this step goes in one piece, its queued g-rips with it)
    const ctrl = v.control, keep = ctrl || v.keepPart; // (keep: a knocked-out pilot's cockpit stays with the hulk too)
    for (const p of parts) {
      const go = new Set([p.id]);
      for (const c of v.parts) if (c.att === p.id) { const br = [c, ...attachedTo(v.parts, [c])]; if (!br.includes(keep)) for (const q of br) go.add(q.id); }
      for (const id of go) for (const n of [...(v.adj.get(id) || [])]) if (!go.has(n)) { v.adj.get(id).delete(n); v.adj.get(n) && v.adj.get(n).delete(id); }
      const zs = partZs(p), vel = { x: v.vx, y: v.vy, z: v.vz };
      const k = v.kind === 'drone' ? clamp(Math.max(p.def.w, p.def.h) / 2, 0.15, 1) : 1; // (the big update, plan I5: a drone's motor torn off throws as little as it is)
      for (const z of zs) {
        const wp = v.toWorld(p.x, p.y, z);
        FX.sparks(v.body, wp, vel, k < 1 ? Math.ceil((14 * k) / zs.length) : 14 / zs.length);
        FX.puff(v.body, wp, vel, k < 1 ? Math.ceil((8 * k) / zs.length) : 8 / zs.length, '#cfd5dc');
      }
    }
    if (v === this.active) {
      const name = parts[0].def.name, at = v.overMach ? `Mach ${v.mach.toFixed(2)}` : `${Math.round(v.speed() * 3.6)} km/h`, hit = cause !== 'g' && cause !== 'speed' && cause !== 'impact';
      if (!(hit && typeof Death !== 'undefined' && Death.lose(v, this, { name, k: 'off', text: `${name} shot off!`, bang: true }))) { // (a hit window's losses: one toast at its end, death.js)
        this.toast(cause === 'g' ? `${name} torn off at ${v.gForce.toFixed(1)} g!` : cause === 'speed' ? `Flutter tore the ${name} off at ${at}!`
          : `${name} ${cause === 'impact' ? 'knocked' : 'shot'} off!`, 'warn');
        Sound.explode(); haptic([60, 40, 80]);
      }
    }
    const pieces = v.splitComponents();
    for (const piece of pieces) { piece.isDebris = !piece.control; this.vessels.push(piece); }
    v.rebuildGroups();
    if (v === this.active && !v.control && ctrl) this.onDestroyed();
  },

  setTarget(b) {
    this.target = b && b !== this.active.body ? b : null;
    if (!this.target && this.active.sas === 'target') { this.active.sas = 'hold'; this.syncSas(); }
    this.toast(this.target ? `Target: ${this.target.name}` : 'Target cleared');
    this.updatePrediction();
    this.updateHUD(true);
  },

  // force: in a room's battle too (only drone.js passes it, for a tank and its own drone); quiet: no "Controlling" toast.
  // (the big update) Between a tank and its drone: the craft left behind is a tank parked (its controls let go, braked,
  // its crew and kit at work) or a drone holding where it is (unless homing or landing); the one taken is unparked, and
  // each keeps the view's scale it had; a drone is flown in the view last picked for drones.
  switchTo(v, force, quiet) {
    if (!v || v === this.active || !v.control || v.ai || v.remote) return;
    // a tap on our bay's drone, or from it on its tank: as the drone key does it (Level takes it, never with its link
    // lost; back to the tank, or a LAST FLIGHT's end: P4-BAY-1)
    if (!force && typeof Drone !== 'undefined' && v.kind === 'drone' && v.carrier && v.carrier.drone === v) { Drone.take(this, v); return; }
    if (!force && this.active && this.active.carrier === v) { if (this.active.kind === 'drone') { if (typeof Drone !== 'undefined') Drone.back(this); } else if (typeof Carrier !== 'undefined') Carrier.back(this); return; } // ([C2] from a carrier's plane: back to her, carrier.js)
    if (!force && v.kind !== 'drone' && v.carrier && v.carrier.air === v && typeof Carrier !== 'undefined') { Carrier.take(this, v); return; } // [C2] (a tap on her plane: as U)
    if (this.mp && this.mp.mode === 'pvp' && !force) return; // one craft, one life
    const was = this.active, bay = !!(v.carrier || v.parked || (was && (was.carrier || was.drone || was.air))); // (an old craft: never; [C2] air: a carrier's plane up)
    if (bay && was) {
      was._scale = this.scale;
      was.ctl.v = was.ctl.h = was.ctl.r = 0;
      if (was.kind === 'drone') was.ctl.z = 0;
      if (was.drone === v) { was.brake = true; was.parked = true; was.throttle = 0; } // (the tank: parked)
      else if (was.carrier && was.dl) { if (was.dl.mode !== 'home' && was.dl.mode !== 'land') was.dl.mode = 'hold'; was.dl.holdAt = null; } // (the drone: it holds)
      else if (was.carrier && was.kind !== 'drone' && typeof Carrier !== 'undefined') Carrier.leave(this, was); // [C2] (her plane: in the air it marshals round her)
    }
    this.active = v;
    this.destroyed = false;
    if (bay) { v.parked = false; if (v._scale != null) this.scale = v._scale; }
    if (bay && (v._cvPark || v._marshal) && typeof Carrier !== 'undefined') { Carrier.unpark(v); Carrier.takeBack(v); } // [C2] (her own helm back; her plane its own mode)
    this.setFpv(bay && v.kind === 'drone' && Settings.get('droneView') !== 'chase', true); this.droneLift = 0; // (the big update: out of a drone's camera, or into its own)
    this.syncAwake();
    this.prediction = null;
    MapView.focusVessel();
    this.syncSas();
    this.updatePrediction();
    this.updateDvEstimate();
    this.updateHUD(true);
    if (bay) Controls.relayout(); // (the air and ground HUDs swap)
    if (!quiet) this.toast(`Controlling ${v.name}`);
  },

  // ------------------------------------------------------------------ actions
  stage() {
    if (this.destroyed) return;
    if (this.warpIdx > PHYS_WARP_MAX) this.setWarp(0);
    const v = this.active;
    if (v.stageIdx >= v.stages.length) { this.toast('No stages left. Tap parts to use them.'); return; }
    const ids = v.stages[v.stageIdx];
    const parts = ids.map((id) => v.byId.get(id)).filter(Boolean);
    let used = false, chutesOnly = parts.length > 0;
    for (const p of parts) if (p.def.separator) { this.fireSeparator(v, p); used = true; }
    for (const p of parts) {
      if (p.def.thrust) {
        chutesOnly = false;
        if (this.partOut(p)) this.toast(`${p.def.name} is out`); // (an engine shot dead stays dead: the damage model's)
        else if (v.hasFuelFor(p)) { p.active = true; used = true; } else this.toast(`${p.def.name}: no fuel`);
      } else if (p.def.chute) {
        if (this.deployChute(v, p)) used = true;
      } else chutesOnly = false;
    }
    if (chutesOnly && !used) return; // keep the parachute stage for later
    v.stageIdx++;
    if (used) { Sound.ignite(); haptic(15); }
    this.updateDvEstimate();
    this.updateHUD(true);
  },

  // ---- the stage box as each vehicle's own (the owner's "staging is mostly only for rockets"). A rocket keeps STAGE.
  // Any other craft's box says what its next stage does (START ENGINE, START ROTOR, DROP TANKS, RELEASE, BOOSTERS,
  // CHUTE: each still Flight.stage(), so starting is the stage it always was), and once nothing is left to stage it is
  // the engine's switch (engine(): off, and on again), or nothing at all (a buggy: wheels drive, nothing to stage).
  // The switch's engines: those already lit by a stage (or switched off by it, or lit by hand), not solid (a booster
  // can't be shut down), not shot dead. Nothing here runs until the box is drawn or the key or the switch is pressed.
  switchable(v) {
    const lit = new Set();
    for (let i = 0; i < v.stageIdx && i < v.stages.length; i++) for (const id of v.stages[i]) lit.add(id);
    return v.parts.filter((p) => p.def.thrust && !p.def.solid && (p.active || lit.has(p.id) || (v._engOff && v._engOff.has(p.id))) && !this.partOut(p));
  },
  // what the box offers: { act: 'stage'|'engine', word, start, on } or null (no box)
  stageAct(v) {
    if (!v || v.kind === 'drone') return null;
    const next = v.stages[v.stageIdx];
    if (v.kind === 'rocket') return next ? { act: 'stage', word: 'Stage' } : null;
    // the first stage ahead with something left to do: a stage whose parts are all gone (shot off, broken or split away)
    // or all engines already lit by hand is as good as done, so the box names the one after it (stageBtn steps past them,
    // as Space always did one press at a time); none left, the switch comes
    let i = v.stageIdx, parts = null;
    for (; i < v.stages.length; i++) {
      parts = v.stages[i].map((id) => v.byId.get(id)).filter(Boolean);
      if (parts.length && !parts.every((p) => p.def.thrust && p.active)) break;
    }
    if (i < v.stages.length) {
      const c = this._sword;
      if (c && c.v === v && c.i === i && c.si === v.stageIdx && c.n === v.parts.length) return c.a;
      const a = { act: 'stage', word: this.stageWord(v, parts), i };
      a.start = /^Start/.test(a.word);
      this._sword = { v, i, si: v.stageIdx, n: v.parts.length, a };
      return a;
    }
    const eng = this.switchable(v), on = this.engRunning(v, eng);
    return eng.length ? { act: 'engine', word: on ? 'Engine off' : 'Engine on', on } : null;
  },
  // the switch's engines running: lit and with fuel to burn (an engine run dry reads as off: ENGINE ON, its lamp out)
  engRunning(v, eng) { return eng.some((p) => p.active && v.hasFuelFor(p)); },
  // the word for a stage of a craft that isn't a rocket, from its parts
  stageWord(v, parts) {
    const seps = parts.filter((p) => p.def.separator), thr = parts.filter((p) => p.def.thrust);
    if (seps.length) { // what goes: tanks alone are dropped, anything else released
      const ctrl = v.control || v.parts[0], adj = new Map([...v.adj].map(([k, s]) => [k, new Set(s)]));
      for (const s of seps) if (ctrl && adj.has(s.id)) cutSeparator(s.id, adj, ctrl.id);
      const keep = ctrl ? componentOf(ctrl.id, adj) : new Set(), gone = v.parts.filter((p) => !keep.has(p.id) && !p.def.separator);
      return gone.length && gone.some((p) => p.def.fuel) && !gone.some((p) => p.def.thrust || p.def.control || p.def.wing || p.def.weapon) ? 'Drop tanks' : 'Release';
    }
    if (thr.length) {
      const n = thr.reduce((s, p) => s + (p.def.twinZ || /\btwin\b|engines\b|turbofans\b/i.test(p.def.name) ? 2 : 1), 0);
      if (thr.every((p) => p.def.solid)) return n > 1 ? 'Boosters' : 'Booster';
      if (this.switchable(v).length) return 'Ignite'; // (more engines once the first are running)
      if (thr.some((p) => p.def.air && p.def.air.kind === 'rotor')) return 'Start rotor';
      return n > 1 ? 'Start engines' : 'Start engine';
    }
    if (parts.some((p) => p.def.chute)) return 'Chute';
    return 'Stage';
  },
  // ENGINE OFF and ON (the engine key, or the box once nothing is left to stage): off shuts every running engine that
  // can be shut (no thrust, no plume, no engine note; the throttle stays where it is), on relights those it shut, and the
  // ones a stage lit, that are whole and have fuel. Saved as every engine's on or off always was (p.active).
  engine() {
    if (this.destroyed) return;
    const v = this.active;
    if (!v || v.down || this.inert(v) || v.kind === 'drone') return;
    const eng = this.switchable(v);
    if (!eng.length) { this.toast(v.stageIdx < v.stages.length ? `Nothing to switch yet: ${Keys.k('stage')} starts it` : 'No engine to switch'); return; }
    if (this.warpIdx > PHYS_WARP_MAX) this.setWarp(0);
    if (this.engRunning(v, eng)) {
      const off = v._engOff || (v._engOff = new Set());
      for (const p of eng) if (p.active) { p.active = false; off.add(p.id); }
      this.toast(eng.some((p) => p.def.air && p.def.air.kind === 'rotor') ? 'Engine off: the rotor winds down' : 'Engine off');
      Sound.click(); haptic(10);
    } else {
      let lit = 0;
      for (const p of eng) { if (v.hasFuelFor(p)) { p.active = true; lit++; } }
      if (lit) { this.toast('Engine on'); Sound.ignite(); haptic(15); } else this.toast('No fuel to relight', 'warn');
    }
    this.updateDvEstimate();
    this.updateHUD(true);
  },
  // the box's button: STAGE (and the words that stage), or the engine's switch
  stageBtn() {
    const v = this.active, a = this.stageAct(v);
    if (a && a.act === 'engine') { this.engine(); return; }
    // (stages with nothing left to do before the one the box names: stepped past first, each as Space's stage() would)
    if (a && v && a.i > v.stageIdx) for (let n = a.i - v.stageIdx; n > 0 && v.stageIdx < a.i && !this.destroyed; n--) this.stage();
    this.stage();
  },

  fireSeparator(v, sep) {
    if (sep.fired) return;
    sep.fired = true;
    const ctrl = v.control;
    if (ctrl) cutSeparator(sep.id, v.adj, ctrl.id);
    else for (const n of [...v.adj.get(sep.id)]) { v.adj.get(sep.id).delete(n); v.adj.get(n).delete(sep.id); }
    const mBefore = v.mass;
    const pieces = v.splitComponents();
    for (const piece of pieces) {
      let dx = piece.x - v.x, dy = piece.y - v.y, dz = piece.z - v.z;
      const l = Math.hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l;
      const mu = (piece.mass * v.mass) / (piece.mass + v.mass);
      const J = 2.2 * mu;
      piece.vx += dx * J / piece.mass; piece.vy += dy * J / piece.mass; piece.vz += dz * J / piece.mass;
      v.vx -= dx * J / v.mass; v.vy -= dy * J / v.mass; v.vz -= dz * J / v.mass;
      const tw = randDir();
      piece.av.x += tw.x * 0.08; piece.av.y += tw.y * 0.08; piece.av.z += tw.z * 0.08;
      this.vessels.push(piece);
    }
    const wp = v.toWorld(sep.x, sep.y, partZc(sep)), vel = { x: v.vx, y: v.vy, z: v.vz };
    FX.puff(v.body, wp, vel, 12, '#e8edf2');
    FX.sparks(v.body, wp, vel, 10);
    Sound.separate();
    if (Silly.on('hollywood')) { FX.explosion(v.body, wp, vel, 1.5, airDensity(v.body, v.altitude()) > 0.01); Sound.explode(); }
    if (pieces.length) this.toast(`Separated ${fmt.mass(mBefore - v.mass)}`);
  },

  deployChute(v, p) {
    if (p.deployed > 0 || p.used) return false;
    const b = v.body;
    if (!b.atmoHeight) { this.toast('No air here. Parachutes need an atmosphere.'); return false; }
    if (v.altitude() > b.atmoHeight * 0.85) { this.toast('Too high: wait for thicker air'); return false; }
    // the limit is how hard the air pushes: 250 m/s in Earth's lower air, faster where the air is thin
    const q = 0.5 * airDensity(b, v.altitude()) * v.speed() ** 2;
    if (v.speed() > 250 && q > 12000) { this.toast(`Too fast to deploy (${Math.round(v.speed())} m/s). Slow down first.`); return false; }
    p.deployed = 0.01;
    Sound.separate();
    this.toast('Parachute deployed');
    return true;
  },

  breakParts(v, parts, cause) {
    // (the big update) a crash meets the damage model first (death.js): a hulk, or any aircraft whose cockpit breaks,
    // goes up in one fireball; a ground vehicle's cab or hull is knocked out and stays. What it leaves goes on as ever.
    if (cause === 'impact' && typeof Death !== 'undefined') { parts = Death.impact(v, parts, this); if (!parts || !parts.length) return; }
    const air = airDensity(v.body, v.altitude()) > 0.01;
    const kv = cause === 'heat' ? 0.9 : 0.2;
    for (const p of parts) {
      for (const z of partZs(p)) FX.explosion(v.body, v.toWorld(p.x, p.y, z), { x: v.vx * kv, y: v.vy * kv, z: v.vz * kv }, Math.max(p.def.w, p.def.h), air); // (each of a pair)
      v.parts = v.parts.filter((q) => q !== p);
      for (const n of v.adj.get(p.id) || []) v.adj.get(n) && v.adj.get(n).delete(p.id);
      v.adj.delete(p.id);
    }
    // (radar) the sets inside the parts that blew up go with them, unseen: no flash of their own, no lone debris
    const kids = v.parts.filter((q) => innerRadar(q.def) && !parts.includes(q) && parts.some((h) => h.id === q.att));
    for (const q of kids) {
      v.parts = v.parts.filter((o) => o !== q);
      for (const n of v.adj.get(q.id) || []) v.adj.get(n) && v.adj.get(n).delete(q.id);
      v.adj.delete(q.id);
    }
    if (v === this.active || this.dist(this.absPos(v), this.camAbs) < 3000) { Sound.explode(); haptic([40, 30, 60]); }
    if (!v.parts.length) { v.dead = true; if (v === this.active) this.onDestroyed(); return; }
    const hadControl = !!v.control;
    const pieces = v.splitComponents();
    for (const piece of pieces) { piece.isDebris = !piece.control; this.vessels.push(piece); }
    v.rebuildGroups();
    if (v === this.active && !v.control) this.onDestroyed();
    else if (!hadControl) v.isDebris = true;
  },

  // The craft is lost (destroyed, knocked out, its pilot knocked out, shot down, crashed). No end screen over the fall
  // (the big update, death.js): #flight-alert becomes the strip, "Pilot knocked out · by Bea · tap for options", and the
  // end screen (this one's, a room's, the Practice Battle's) waits through afterFall: an aircraft's comes 1.2 s after
  // its crash, at most 10 s after the death; a tap on the strip brings it at once.
  onDestroyed() {
    if (this.active && this.active.carrier && this.active.kind === 'drone' && typeof Drone !== 'undefined' && Drone.lost(this, this.active, 'down')) return; // (a drone from a bay: back to its tank, drone.js)
    if (this.active && this.active.carrier && this.active.kind !== 'drone' && typeof Carrier !== 'undefined' && Carrier.lost(this, this.active)) return; // [C2] (a carrier's plane: back on her, carrier.js)
    if (this.destroyed) return;
    this.destroyed = true;
    const v = this.active;
    this.diedAt = this.time; this.endPending = true; this.endAsk = false;
    this.deathText = this.deathLine(v);
    if (this.fpv) this.setFpv(false, true); // (the big update: a drone lost is watched falling, from behind)
    if (v && v.down && !v.dead) haptic([80, 50, 140]); // (an aircraft shot down or its pilot out: a crash's and a knock-out's buzz is death.js's deathFX)
    this.setSight(false); this.unlockPointer(); // (out of the gunner's sight, the mouse let go)
    this.syncAwake();
    this.strip(true);
    this.warpIdx = 0;
    if (this.catapult) this.catapult.state = 'done';
    if (this.mp && MP.onLocalDestroyed()) { this.updateHUD(true); return; }
    if (GroundAI.battle && GroundAI.onDestroyed(this)) return; // (the Practice Battle: its own respawn, keeping its AI)
    if (typeof Ship !== 'undefined' && Ship.battle && Ship.battleLost(this)) return; // [WP10b] (the Naval Practice battle: its own respawn, keeping its ships)
    const ground = !!this._bodyGround; // (as it was: a knocked-out vehicle's HUD goes back to the flight's)
    this.endAfter(Silly.on('ghostCam') ? 5000 : 1600, () => { // leave time to enjoy the view
      if (!this.running || this.ended || !this.destroyed) return;
      const others = this.vessels.filter((x) => x.control && !x.dead && !x.ai && !x.remote && x !== this.active && !x.carrier); // (a bay's drone isn't a craft of its own)
      if (!others.length) { this.ended = true; store.set('rss.flight', null); this.syncAwake(); }
      const acts = [
        { label: 'Back to hangar', onClick: () => App.toBuild() },
        { label: 'Revert to launch', primary: !others.length, onClick: () => this.revert() },
      ];
      if (others.length) acts.push({ label: `Switch to ${others[0].name}`, primary: true, onClick: () => this.switchTo(others[0]) });
      const sea = !!v && (isSea(v.kind) || !!(v.sh && v.fate)), fate = sea ? SHIP_FATES[v.fate] || 'Ship lost' : null; // (the ships update: Sunk, Capsized…; [WP8] a flying boat or an amphibious tank lost on the water too)
      UI.modal({ kicker: ground && GroundAI.range ? 'Tank Range' : ground && typeof Ship !== 'undefined' && Ship.tally && Ship.tally(this) ? 'Naval Range' : 'Mission update', title: fate || (ground ? 'Knocked out' : 'Vessel destroyed'), body: this.summaryHTML('', ground), actions: acts }); // ([WP10] the Naval Range's kicker)
    });
  },
  // What the strip says happened: a ground vehicle's ammunition gone up, knocked out (wrecked in a crash of its own);
  // an aircraft's pilot knocked out, shot down (down, or credited to someone), crashed (by itself); a drone lost; and who
  // did it: the credited killer (doomBy), else the last hitter within 20 s, by name (a room's player by theirs), 24 letters
  deathLine(v) {
    const t = this.time || 0, hit = v && v.lastHitBy && v.lastHitBy !== v && t - (v.lastHitAt ?? -99) < 20 ? v.lastHitBy : null;
    const by = (v && v.doomBy && v.doomBy !== v ? v.doomBy : null) || hit;
    let what = 'Destroyed';
    if (v && (isSea(v.kind) || (v.sh && v.fate))) what = SHIP_FATES[v.fate] || 'Destroyed'; // (the ships update: what ship.js's fate says, v.fate; [WP8] a flying boat's or an amphibious tank's lost on the water)
    else if (v && isGround(v.kind)) what = v.ko && v.ko.x ? 'Ammo detonation' : v.ko && v.ko.why === 'hull' && !by ? 'Wrecked' : 'Knocked out';
    else if (v && isAirKind(v.kind)) {
      what = v.kind === 'drone' ? 'Drone lost' : v.hulkWhy === 'pilot' ? 'Pilot knocked out' : v.down || (v.hulk != null && v.doomBy) ? 'Shot down'
        : this.crashedAt != null ? 'Crashed' : by ? 'Shot down' : 'Destroyed';
    }
    let name = '';
    if (by) name = String((by.remote && typeof MP !== 'undefined' ? MP.nameOf(by.remote) : by.name || (by.def && by.def.name)) || '').slice(0, 24);
    return name ? `${what} · by ${name}` : what;
  },
  // The strip (#flight-alert, class lost): what happened, and how to go on (a tap or a click on it: endNow). Shown from
  // the death while the end screen waits (not under a dialog, nor while watching someone else in a room); off: gone.
  strip(on) {
    const al = $('#flight-alert');
    if (!on) { if (al.classList.contains('lost')) { al.classList.remove('lost'); al.hidden = true; } return; }
    al.classList.remove('critical'); al.classList.add('lost');
    const txt = `${this.deathText || 'Destroyed'} · ${Controls.touch ? 'tap for options' : 'Esc for options'}`;
    if (al.textContent !== txt) al.textContent = txt;
    const show = !!this.endPending && !UI.modalOpen && !this.spectate;
    if (al.hidden === show) al.hidden = !show;
    if (show) this.placeAlert(al);
  },
  // Where the alert line goes (#flight-alert: a warning, or the strip once lost). Its own place, top middle under the
  // panels, when that is clear (a desktop's); else the nearest height at which it clears every control and panel on the
  // screen and what the canvas draws there (the warning receiver's lines and scope, a room's scope, the ground HUD's
  // diagram and scope), in the gap they leave, on more lines when the gap is narrow, never lower than the top half (Aim's
  // circle rests in the middle; the strip of a craft lost may go lower: no circle then). On a phone in portrait its own place runs over the flight data (an over-g's always
  // did), on its side over the weapon buttons. Measured when it shows, when its words (not their figures), the screen or
  // the HUD's size change, when the flight data or a bar changes size, and once a second while it shows; never while
  // it is hidden.
  placeAlert(al) {
    if (!al || al.hidden || typeof document === 'undefined' || typeof innerWidth === 'undefined' || !al.getBoundingClientRect) return;
    const W = innerWidth, H = innerHeight, z = (typeof Controls !== 'undefined' && Controls.z) || 1, now = performance.now();
    const P = this._alP || (this._alP = { key: '', at: -1e9, how: '' });
    if (!P.ro && typeof ResizeObserver === 'function') { // (the flight data grows a row, the room's bar a line: placed again at once)
      P.ro = new ResizeObserver(() => { if (!al.hidden && P.key) { P.key = ''; this.placeAlert(al); } });
      for (const q of ['#flight-ui .telemetry', '#mp-bar', '#gai-bar', '#naval-bar']) { const e = document.querySelector(q); if (e) P.ro.observe(e); } // ([WP10] the Naval Range's bar: ship.js observes it too when it makes it)
    }
    const key = `${al.className}|${al.textContent.replace(/[\d.,]+/g, '0')}|${W}|${H}|${z}`;
    if (key === P.key && now - P.at < 1000) return;
    P.key = key; P.at = now;
    // (mw: the width it may take, wrapping, 0: on one line; null: as the style sheet has it)
    const st = al.style, put = (t, x, mw) => {
      st.top = t == null ? '' : `${t / z}px`; st.left = x == null ? '' : `${x / z}px`;
      st.maxWidth = mw ? `${mw / z}px` : mw === 0 ? 'none' : ''; st.whiteSpace = mw ? 'normal' : mw === 0 ? 'nowrap' : '';
      st.width = mw ? 'max-content' : ''; st.textAlign = mw ? 'center' : '';
    };
    const box = () => { const r = al.getBoundingClientRect(); return r.width > 0 && r.height > 0 ? { l: r.left, t: r.top, r: r.right, b: r.bottom } : null; };
    put(null, null, null); // (its own place, to measure)
    const A = box();
    if (!A) return;
    const all = this.alertClear(W, H), hard = all.filter((o) => !o.soft), at = (R, obs) => obs.some((o) => R.l < o.r + o.p && R.r > o.l - o.p && R.t < o.b + o.p && R.b > o.t - o.p);
    if (!at(A, all) && A.l >= 0 && A.r <= W) { P.how = 'own'; return; }
    put(null, null, 0);
    // (hi: the lowest its bottom may go: the top half while flying, for Aim's circle; the strip once lost, with no circle
    // to keep clear, anywhere above the bottom controls: on a small phone a killer's name left it no room up there,
    // review P2-HUD-1)
    const L = box() || A, w = L.r - L.l + 24, h = L.b - L.t, hi = this.destroyed && al.classList.contains('lost') ? H - 8 : H / 2 - 30; // (on one line; 24: room for its figures to grow)
    const line = Math.max(12, (parseFloat(getComputedStyle(al).lineHeight) || 17) * z), padX = 34 * z;
    // the nearest place clear of obs: on its one line, else on two or three in the widest gap of at least 150 px at a
    // height that holds it (its lines guessed from its line's width; the best dozen by nearness, fewer lines and the
    // middle tried, measured)
    const search = (obs) => {
      const gaps = (t, b) => { // (the gaps obs leave along a band)
        const xs = obs.filter((o) => t < o.b + o.p && b > o.t - o.p).map((o) => [o.l - o.p, o.r + o.p]).sort((a, c) => a[0] - c[0]), out = [];
        let x = 8;
        for (const [a, c] of xs) { if (a > x) out.push([x, a]); x = Math.max(x, c); }
        if (W - 8 > x) out.push([x, W - 8]);
        return out;
      };
      const fit = (t, hh, ww) => { // (the centre nearest the middle for a box ww wide)
        let best = null;
        for (const [a, c] of gaps(t, t + hh)) { if (c - a < ww) continue; const x = clamp(W / 2, a + ww / 2, c - ww / 2); if (best == null || Math.abs(x - W / 2) < Math.abs(best - W / 2)) best = x; }
        return best;
      };
      const tops = (hs) => [...new Set([A.t, ...obs.flatMap((o) => [o.b + o.p + 1, ...hs.map((hh) => o.t - o.p - 1 - hh)])].map(Math.round))]
        .filter((t) => t >= 8 && t + h <= hi).sort((a, c) => Math.abs(a - A.t) - Math.abs(c - A.t));
      for (const t of tops([h])) { const x = fit(t, h, w); if (x != null) { put(t, x, 0); return 'line'; } }
      const cand = [];
      for (const t of tops([h + line, h + 2 * line])) {
        const g = gaps(t, t + h).filter(([a, c]) => c - a >= 150).sort((p, q) => q[1] - q[0] - (p[1] - p[0]))[0];
        if (!g) continue;
        const gw = g[1] - g[0], n = Math.ceil((w - 24 - padX) / Math.max(1, gw - padX)), x = (g[0] + g[1]) / 2;
        if (n > 3 || t + h + (n - 1) * line > hi || fit(t, h + (n - 1) * line, gw) == null) continue;
        cand.push({ t, x, gw, k: Math.abs(t - A.t) + 60 * (n - 1) + 0.5 * Math.abs(x - W / 2) }); // (near its own place, on few lines, near the middle)
      }
      cand.sort((p, q) => p.k - q.k);
      // ([WP12] a ship's a pixel inside the gap on each side: laid out across the whole gap, the box can land a subpixel
      // past an obstacle's fractional edge and be thrown out, so on a 360 × 640 phone at UI size 125% her flooding line found
      // no place beside the crew box and fell back over her hull diagram)
      const sl = this.active && isSea(this.active.kind) ? 2 : 0;
      for (const c of cand.slice(0, 12)) {
        put(c.t, c.x, c.gw - sl);
        const R = box();
        if (R && !at(R, obs) && R.b <= hi) return 'wrap';
      }
      return '';
    };
    // clear of everything; else of all but a toast (passing); else of the controls and panels alone (the warning
    // receiver's lines, up for a whole engagement, may then show under it: a small phone in portrait has no room for all
    // of them; a phone on its side keeps them clear, review P5-COMBO-4)
    const noToast = all.filter((o) => o.soft !== 'toast');
    const how = search(all) || (noToast.length < all.length && search(noToast)) || (hard.length < noToast.length && search(hard));
    if (how) { P.how = how; return; }
    put(null, null, null); P.how = 'none'; // (no room anywhere: its own place, as ever)
  },
  // What the alert line keeps clear of (screen px boxes, p: the gap kept): this HUD's controls and the panels, the first
  // toast's slot (it would cover the line), and what the canvas draws (the warning receiver's lines and scope while
  // alive, a room's scope, the ground HUD's diagram and scope: drawn lines, no gap)
  alertClear(W, H) {
    const out = [], add = (e) => { if (!e || e.hidden) return; const r = e.getBoundingClientRect(); if (r.width > 0 && r.height > 0) out.push({ l: r.left, t: r.top, r: r.right, b: r.bottom, p: 6 }); };
    const C = typeof Controls !== 'undefined' && Controls.CTL, hud = C ? Controls.hud() : 'air';
    if (C) for (const k in C) if (k !== 'joy' && (C[k][2] === 'both' || C[k][2] === hud)) add(document.querySelector(C[k][0]));
    for (const q of ['#flight-ui .telemetry', '#flight-ui .flight-top-right', '#warp', '#gmap', '#mp-bar', '#gai-bar', '#naval-bar', '#mp-feed', '#hint', '#flight-ui .rot-controls']) add(document.querySelector(q)); // ([WP10] the Naval Range's bar)
    const T = document.querySelector('#toasts'), tr = T && T.getBoundingClientRect();
    if (tr && tr.width > 0) out.push({ l: tr.left, t: tr.top, r: tr.right, b: tr.top + 36, p: 4, soft: 'toast' });
    const box = (l, t, r, b, soft) => out.push({ l, t, r, b, p: 0, soft }), ball = (x, y, R, b = 14) => box(x - R, y - R, x + R, y + R + b);
    // (the scope is drawn whenever rwrBox is set: a threat display's, or a radar's with any warning receiver or none,
    // review P5-COMBO-1; the warning's lines only with a warning receiver)
    const R = !this.destroyed && Combat.S.rwrBox;
    if (R && R.W === W && R.H === H) { if (Combat.S.rwr > 0) box(W / 2 - 150, R.ty - 22, W / 2 + 150, R.ty + 44, true); if (Combat.S.rwr > 1 || R.rad) ball(R.x, R.y, R.R, R.lines === 2 ? 28 : 14); }
    const M = this.mp && typeof MPUI !== 'undefined' && W >= 761 && MPUI.scope;
    if (M) ball(M.x, M.y, M.R, 4);
    const G = this._bodyGround && typeof GHUD !== 'undefined' && GHUD._S && GHUD._S.P;
    if (G && G.diag) box(G.diag.x, G.diag.y, G.diag.x + G.diag.w, G.diag.y + G.diag.h + 18);
    if (G && G.scope) ball(G.scope.x, G.scope.y, G.scope.R);
    return out;
  },
  // The end screen's timers (this one's, GroundAI's Practice Battle panel, a room's: mp.js) go through afterFall(cb):
  // cb runs once the craft has stopped falling (a hulk that hasn't crashed or landed yet) and 1.2 s after a crash, at
  // most 10 s (sim time) after the death; polled every 250 ms. Each waits (in turn, together when the fall is over), so a
  // second timer never drops the first. Out of the flight (left, reverted): at once, as the timers it replaces did
  // (each checks for itself).
  afterFall(cb) {
    if (typeof cb !== 'function') return;
    this.endCbs = (this.endCbs || []).concat(cb); // (a new list: never one shared through a prototype)
    if (this.endAsk) { this.endNow(); return; } // (the strip was tapped before the timer came)
    if (!this._fallT) this.fallPoll();
  },
  fallPoll() {
    this._fallT = null;
    if (!this.endCbs || !this.endCbs.length) return;
    if (this.fallDone()) { this.endGo(); return; }
    this._fallT = setTimeout(() => this.fallPoll(), 250);
  },
  // what waited for the fall, now (the strip gone)
  endGo() {
    clearTimeout(this._fallT); this._fallT = null;
    const cbs = this.endCbs || [];
    this.endCbs = []; this.endPending = false; this.strip(false);
    for (const cb of cbs) cb();
  },
  fallDone() {
    const v = this.active, t = this.time || 0, D = typeof DEATH !== 'undefined' ? DEATH : { endAfter: 1.2, endMax: 10 };
    if (v && v.fate && v.sh && typeof SHIP !== 'undefined' && this.running && this.diedAt != null && t >= this.diedAt) return t - this.diedAt >= SHIP.FATE.wait || !!(v.dead || v.wreck || v.sunk != null); // ([WP8] a ship lost: until she has gone down, at most FATE.wait s)
    if (!this.running || this.diedAt == null || t - this.diedAt >= D.endMax || t < this.diedAt) return true;
    const falling = !!v && v.hulk != null && !v.dead && v.parts.length > 0 && !v.landed && !v.splashed;
    const crashed = this.crashedAt != null && t >= this.crashedAt && t - this.crashedAt < D.endAfter;
    return !falling && !crashed;
  },
  // The strip tapped (or clicked): the end screen now. Before its timer has come (the first 1.6 s), this one's runs at
  // once; a room's or the Practice Battle's runs the moment its timer comes (endAsk).
  endNow() {
    if (!this.destroyed) return;
    const go = this._endGo;
    if (this.endCbs && this.endCbs.length) { this.endGo(); return; }
    if (go) { clearTimeout(this._endT); this._endT = null; this._endGo = null; this.endPending = false; this.strip(false); go(); return; }
    this.endAsk = true;
  },
  // this flight's own end screen: after ms, then through afterFall
  endAfter(ms, go) {
    clearTimeout(this._endT);
    this._endGo = go;
    this._endT = setTimeout(() => { this._endT = null; this._endGo = null; this.afterFall(go); }, ms);
  },
  // a new flight (resetState): no strip, nothing waiting
  endReset() {
    clearTimeout(this._fallT); clearTimeout(this._endT);
    this._fallT = this._endT = null; this._endGo = null; this.endCbs = [];
    this.diedAt = null; this.endPending = false; this.endAsk = false; this.deathText = '';
    this.strip(false);
  },

  canRecover() {
    const v = this.active;
    return !this.mp && !GroundAI.battle && !(typeof Ship !== 'undefined' && Ship.battle) && v && v.parts.length && !v.dead && (v.landed || v.splashed || (v.hydro && v.afloat && isSea(v.kind))) && v.body === EARTH && v.speed() < 1.2 && this.time > 3 // (a Practice Battle's vehicles are free: nothing to recover)
      && !v.carrier && !(v.drone && !v.drone.dead) && !(v.air && !v.air.dead); // ([C2] nor a carrier while her plane flies; the big update: not a drone from a bay, nor its tank while it flies; the ships update: a ship stopped afloat)
  },

  recover() {
    if (!this.canRecover()) return;
    const v = this.active;
    if (this.flags.space) this.award('recoveredSpace');
    for (const b of BODIES) if (this.flags[`land:${b.id}`]) this.award(`home:${b.id}`);
    if (v.splashed) this.award('splashdown');
    this.ended = true;
    this.setPaused(true);
    store.set('rss.flight', null);
    UI.modal({
      kicker: 'Recovered', title: Object.keys(this.flags).some((k) => k.startsWith('home:')) ? 'Welcome home' : this._bodyGround ? (GroundAI.range ? 'Off the range' : 'Back to the hangar') : 'Mission complete',
      body: this.summaryHTML(),
      actions: [
        { label: 'Fly again', onClick: () => this.revert() },
        { label: 'Back to hangar', primary: true, onClick: () => App.toBuild() },
      ],
    });
  },

  summaryHTML(extra = '', ground = !!this._bodyGround) {
    // the milestones this flight reached for the first time (or all of them with repeatMs); none: no heading at all
    const got = Object.keys(this.fresh || {}).map((f) => MILESTONES[f]).filter(Boolean);
    const ms = got.length ? `<h3 class="summary-h">Milestones</h3><ul class="milestones">${got.map((a) => `<li>${a}</li>`).join('')}</ul>` : '';
    if (ground) { // (P4 play-test) a ground vehicle's: what it drove and how fast in km/h, and the Tank Range's tally (not a rocket's flight)
      const R0 = GroundAI.range, NR = typeof Ship !== 'undefined' && Ship.tally ? Ship.tally(this) : null; // ([WP10] the Naval Range's tally: ships sunk)
      const kos = (R0 ? `<div><dt>Knock-outs</dt><dd>${R0.kos}${R0.best ? ` · best shot ${fmt.dist(R0.best)}` : ''}</dd></div>` : '') + (NR ? `<div><dt>Ships sunk</dt><dd>${NR.kos}${NR.best ? ` · best shot ${fmt.dist(NR.best)}` : ''}</dd></div>` : '');
      const sea = !!this.active && isSea(this.active.kind) && typeof SHIP !== 'undefined'; // (the ships update: sailed, in knots)
      return `<dl class="summary">
      <div><dt>Time</dt><dd>${fmt.clock(this.time)}</dd></div>${kos}
      <div><dt>${sea ? 'Sailed' : 'Driven'}</dt><dd>${fmt.dist(this.driven || 0)}</dd></div>
      <div><dt>Top speed</dt><dd>${sea ? `${Math.round(this.stats.maxSpeed * SHIP.KN)} kn` : `${Math.round(this.stats.maxSpeed * 3.6)} km/h`}</dd></div>
    </dl>${extra}${ms}`;
    }
    return `<dl class="summary">
      <div><dt>Flight time</dt><dd>${fmt.clock(this.time)}</dd></div>
      <div><dt>Farthest</dt><dd>${fmt.dist(this.stats.maxAlt)}</dd></div>
      <div><dt>Top speed</dt><dd>${fmt.speed(this.stats.maxSpeed)}</dd></div>
    </dl>${extra}${ms}`;
  },

  openMenu() {
    if (this.ended || UI.modalOpen) return; // (already open: Esc under pointer lock comes as a key and as the lock let go)
    this.unlockPointer(); this.menuAt = performance.now();
    if (this.mp) { this.openMpMenu(); return; }
    this.setPaused(true);
    const acts = [
      { label: 'Save & exit', onClick: () => { this.save(); App.toBuild(); } },
      { label: 'Revert to launch', onClick: () => this.revert() },
    ];
    if (this.canRecover()) acts.push({ label: 'Recover', onClick: () => this.recover() });
    // the controls, from here: on touch the layout editor (over the paused flight), with a keyboard the Keys screen;
    // either way back to this menu after
    acts.push({ label: Controls.touch ? 'Edit controls' : 'Keys', onClick: () => {
      this.setPaused(true);
      if (Controls.touch) Controls.edit({ done: () => this.openMenu() }); else Controls.keysScreen({ onClose: () => this.openMenu() });
    } });
    acts.push({ label: 'Resume', primary: true, onClick: () => {} });
    UI.modal({
      kicker: `T+ ${fmt.clock(this.time)} · ${this.active.name}`, title: 'Paused',
      body: Flight.controlsHelp(),
      actions: acts,
      onClose: () => { if (!this.ended) this.setPaused(false); },
    });
  },

  // Multiplayer: the world goes on while the menu is open.
  openMpMenu() {
    const acts = [{ label: 'Leave the room', onClick: () => MPUI.leave() }];
    if (!Controls.touch) acts.push({ label: 'Keys', onClick: () => Controls.keysScreen({ onClose: () => { if (this.running && this.mp && !this.ended) this.openMenu(); } }) }); // (the world goes on meanwhile, as under this menu)
    if (this.mp.mode === 'sandbox') {
      acts.push({ label: 'Back to hangar', onClick: () => { MP.leaveFlight(); App.toBuild(); } });
      acts.push({ label: 'Respawn', onClick: () => MP.respawn() });
    }
    acts.push({ label: 'Resume', primary: true, onClick: () => {} });
    const what = this.mp.solo ? 'Test flight' : this.mp.mode === 'pvp' ? 'Battle' : 'Multiplayer sandbox';
    UI.modal({ kicker: `${what} · ${this.active.name}`, title: 'Menu', body: Flight.controlsHelp(), actions: acts });
  },

  // The keys as they are bound now (Keys, controls.js): the same lists as README's Controls table (its defaults) and the
  // manual's (App.showHelp). On touch controls the touch line comes first and the keys fold away under "Keys".
  controlsHelp() {
    if (this.running && this.active && isSea(this.active.kind)) return this.shipHelp(); // (the ships update: a ship's helm, then her guns as a tank's)
    if (this.groundAim) return this.groundHelp(); // (aiming a ground vehicle: its own list)
    if (this.running && this._bodyGround) return this.driveHelp(); // (one with nothing to aim, or in the 2D view: the keys it has)
    if (this.running && this.active && this.active.kind === 'drone') return this.droneHelp(); // (the big update: a drone's own)
    const K = (id) => Keys.kbd(id), P = (a, b) => Keys.pair(a, b), f = (...ids) => Keys.firsts(...ids);
    return `<div class="help-grid">
      <div>${P('fwd', 'back')}<span>Pitch: nose down / up (cars and Armour drive forward / back)</span></div>
      <div>${P('left', 'right')}<span>Rockets turn left / right; planes and helicopters roll; cars and Armour steer (tracks turn on the spot)</span></div>
      <div>${f('rollL', 'rollR')}<span>Rockets roll; planes and helicopters yaw</span></div>
      <div>${f('thrUp', 'thrDown')}<span>Throttle up / down</span></div>
      <div>${f('thrFull', 'thrCut')}<span>Full throttle / cut</span></div>
      <div>${K('stage')}<span>Rockets: next stage. Other craft: what the stage box says (start the engine or rotor, drop tanks, release, boosters, chute)</span></div>
      <div>${K('engine')}<span>Engine off / on (planes, helicopters, cars with engines: the throttle stays where it is)</span></div>
      <div>${Keys.run(['sasHold', 'sasPro', 'sasRetro', 'sasOut', 'sasIn', 'sasTarget'])}<span>Autopilot: hold, prograde, retrograde, radial out/in, target</span></div>
      <div>${Keys.run(['apHold', 'apLevel', 'apHeading', 'apOff', 'apAim'])}<span>Plane autopilot: hold attitude, level (holds altitude), heading, off (you fly it: the stick asks for g, it stays trimmed), aim</span></div>
      <div><span class="tap">Mouse</span><span>Planes in Aim (${Keys.k('apAim')}): move the circle, the plane flies its nose there (click the view to capture the mouse, <kbd>Esc</kbd> lets it go; on touch the stick moves it, a drag on the view looks round, a double tap puts it on the nose); the keys still fly it, within the autopilot's limits, the circle following · hold ${K('camera')} to look round, tap it to put the circle on the nose · left click fires</span></div>
      <div>${K('map')}<span>Map view (tap a planet to target it; ${K('mapView')} switches between the globe and the solar system)</span></div>
      ${this.mp ? '' : `<div>${f('warpDown', 'warpUp')}<span>Time warp down / up</span></div>`}
      <div>${f('prevCraft', 'nextCraft')}<span>${this.mp ? 'After you are shot down: watch another player' : 'Switch between your vessels'}</span></div>
      <div><kbd>Wheel</kbd><span>Zoom (pinch on touch)</span></div>
      <div>${K('brake')}<span>Hold to brake on wheels (and pop the air brakes)</span></div>
      <div>${f('flaps', 'gear')}<span>Planes: flaps (three steps), retractable gear up / down</span></div>
      <div>${K('camera')}<span>Reset the camera (drag to look around); in Aim, hold to look round, tap to put the circle on the nose</span></div>
      <div>${f('fire', 'weapon')}<span>Fire (hold) / change weapon · ${K('cm')} flares and chaff</span></div>
      <div>${f('radarNext', 'radarPower')}<span>Radar: the next target (Shift: back) / on or off · touch: tap a target, or tap RDR; hold RDR for on/off</span></div>
      ${this.mp ? `${this.carrierLine() || `<div>${K('catapult')}<span>Carrier catapult: launch</span></div>`}<div>${f('chat', 'score')}<span>Chat · scoreboard (hold)</span></div>` : this.carrierLine()}
      <div><span class="tap">Tap a part</span><span>Toggle an engine, fire a separator, open a parachute</span></div>
    </div>`;
  },

  // a ground vehicle out of aim mode (no guns aboard, or the 2D view): driving, and the old keys that still work for it
  driveHelp() {
    const K = (id) => Keys.kbd(id), P = (a, b) => Keys.pair(a, b), f = (...ids) => Keys.firsts(...ids);
    return `<div class="help-grid">
      <div>${P('fwd', 'back')}<span>Drive forward / reverse</span></div>
      <div>${P('left', 'right')}<span>Turn (tracks turn on the spot; reversing turns like a car's tail)</span></div>
      <div>${K('brake')}<span>Hold to brake</span></div>
      <div>${K('stage')}<span>What the stage box says (a booster, start the engines)</span></div>
      <div>${K('engine')}<span>Engine off / on (jets or rockets aboard)</span></div>
      <div>${K('cm')}<span>Smoke (and flares or chaff)</span></div>
      ${this.bayLine()}
      <div>${K('map')}<span>Map view (${K('mapView')}: the globe or the solar system)</span></div>
      ${this.mp ? '' : `<div>${f('warpDown', 'warpUp')}<span>Time warp down / up</span></div>`}
      <div>${f('prevCraft', 'nextCraft')}<span>${this.mp ? 'After you are shot down: watch another player' : 'Switch between your vessels'}</span></div>
      <div><kbd>Wheel</kbd><span>Zoom (pinch on touch)</span></div>
      <div>${K('camera')}<span>Reset the camera (drag to look around)</span></div>
      <div><kbd>Esc</kbd>${K('menu')}<span>Menu</span></div>
      ${this.mp ? `<div>${f('chat', 'score')}<span>Chat · scoreboard (hold)</span></div>` : `<div>${K('recover')}<span>Recover (stopped on the ground)</span></div>`}
      <div><span class="tap">Tap a part</span><span>Toggle an engine, fire a separator</span></div>
    </div>`;
  },
  // Armour and armed cars (§8.4): the same list as README's "Armour and armed cars" block and the manual's
  groundHelp() {
    const K = (id) => Keys.kbd(id), P = (a, b) => Keys.pair(a, b), f = (...ids) => Keys.firsts(...ids), T = Controls.touch;
    const touch = '<div><span class="tap">Touch</span><span>Left thumb: the stick drives, hold Brake to stop. Right thumb: FIRE, and drag the view or slide on FIRE to aim; hold MG for the machine guns; pinch to zoom; the binoculars for the sight; tap a shell chip to load it next, hold it to load it now; tap the weapon chip to change weapon; Smoke (CM) and LOCK; hold an enemy\'s tag to spot it; tap MAP or the minimap for the tactical map (its Globe button: the old map); Realistic aim: tap Zero to set the sight (with a rangefinder, its range; without, the commander\'s reading, then 100 m steps)</span></div>';
    // (P4 play-test) on a phone the touch line, and the keys folded away under "Keys" (they were a wall of twenty rows)
    return `${T ? `<div class="help-grid">${touch}</div><details class="help-keys"><summary>Keys, with a keyboard</summary>` : ''}<div class="help-grid">
      <div>${P('fwd', 'back')}<span>Drive forward / reverse</span></div>
      <div>${P('left', 'right')}<span>Turn (tracks turn on the spot; reversing turns like a car's tail)</span></div>
      <div>${K('brake')}<span>Hold to brake</span></div>
      <div>${K('stage')}${K('engine')}<span>What the stage box says (a booster, start the engines) / engine off or on (jets or rockets aboard)</span></div>
      <div><span class="tap">Mouse</span><span>Aim (click the view to capture the mouse; without it, drag)</span></div>
      <div>${f('aimL', 'aimR')}<span>Turn the aim left / right</span></div>
      <div><span class="tap">Left click</span>${K('fire')}<span>Fire the selected weapon (hold for automatic guns; a tap of rocket artillery ripples what its rails hold, another tap stops it)</span></div>
      <div>${K('mg')}<span>Machine guns (hold)</span></div>
      <div><span class="tap">Right mouse</span>${K('sight')}<span>Gunner's sight: hold, or ${Keys.k('sight')} toggles it (${Keys.k('sight')} stays the throttle with jets or rockets aboard)</span></div>
      <div><kbd>Wheel</kbd><span>Zoom the view or the sight (3×, 6×, 8×)</span></div>
      <div>${Keys.run(['shell1', 'shell2', 'shell3', 'shell4'])}<span>Choose the next shell (twice: unload and load it now)</span></div>
      <div>${K('weapon')}<span>Change weapon (<kbd>Shift</kbd>+${f('weapon')} back)</span></div>
      <div>${K('cm')}<span>Smoke (and flares or chaff)</span></div>
      <div>${K('lock')}<span>Radar lock (with a tracking radar)</span></div>
      <div>${K('spot')}<span>Spot the enemy under the crosshair for your team</span></div>
      ${this.bayLine()}
      <div>${K('tacMap')}<span>Tactical map (tap it to set a rocket-artillery strike, or to ping; Esc shuts it)</span></div>
      <div>${K('camera')}<span>Hold: look round, the turret holds · tap: aim straight ahead</span></div>
      <div>${K('zero')}<span>Realistic aim: set the sight to the rangefinder's range (or the commander's reading) · ${f('zeroUp', 'zeroDown')} step it 100 m (or, with the mouse free, the wheel at the sight's right edge)</span></div>
      ${this.mp ? '' : `<div>${f('warpDown', 'warpUp')}<span>Time warp down / up</span></div>`}
      <div>${f('prevCraft', 'nextCraft')}<span>${this.mp ? 'After you are shot down: watch another player' : 'Switch between your vessels'}</span></div>
      <div><kbd>Esc</kbd>${K('menu')}<span>Menu (Esc also lets the mouse go)</span></div>
      ${this.mp ? `<div>${f('chat', 'score')}<span>Chat · scoreboard (hold)</span></div>` : `<div>${K('recover')}<span>Recover (stopped on the ground)</span></div>`}
      ${T ? '' : touch}
    </div>${T ? '</details>' : ''}`;
  },

  // A ship (the ships update): the same list as README's Ships block and the manual's. The helm first, then her guns, which
  // aim and fire as a tank's (the Armour keys while she aims). On touch the touch line first and the keys folded away.
  shipHelp() {
    const K = (id) => Keys.kbd(id), P = (a, b) => Keys.pair(a, b), f = (...ids) => Keys.firsts(...ids), T = Controls.touch;
    const touch = '<div><span class="tap">Touch</span><span>Left thumb: the stick is the rudder (sideways; let go and she holds her heading). The lever over it is the engine telegraph: drag it to a step, Flank at the top, Stop just under the middle, astern below; FLANK and STOP ring them at once; over it HOLD (the heading hold or hand steering), DC (damage control first on anything, flooding or fires) and CIWS (her close-in guns by themselves or holding fire); on a carrier FLY (fly one of her aircraft) and AIR (her air wing: CAP, STRIKE, RECALL). Right thumb: her guns as a tank\'s: FIRE, drag the view or slide on FIRE to aim, the binoculars for the sight, the shell chips and the weapon chip</span></div>';
    return `${T ? `<div class="help-grid">${touch}</div><details class="help-keys"><summary>Keys, with a keyboard</summary>` : ''}<div class="help-grid">
      <div>${P('fwd', 'back')}<span>Ring the engine telegraph a step ahead / astern (hold to keep ringing): Full astern, Half, Slow, Stop, Slow ahead, Half, Full, Flank</span></div>
      <div>${P('left', 'right')}<span>Rudder to port / starboard (let go: she holds her new heading; at speed her steering gear puts it over only as far as it can take: 'limit' on the helm)</span></div>
      <div>${f('thrFull', 'thrCut')}<span>Flank speed / all stop</span></div>
      <div>${K('sHold')}<span>Heading hold on or off (off: hand steering, the rudder centres when you let go)</span></div>
      <div>${K('sView')}<span>Bridge view or chase view (while her guns aren't aiming)</span></div>
      <div><span class="tap">Mouse</span><span>Her guns aim and fire as a tank's: click the view to capture the mouse, left click fires, the right button (or ${Keys.k('sight')}) is the sight; ${f('aimL', 'aimR')} turn the aim</span></div>
      <div>${Keys.run(['shell1', 'shell2', 'shell3', 'shell4'])}<span>Choose the next shell (twice: unload and load it now) · ${K('weapon')} change weapon · ${K('fire')} fire</span></div>
      <div>${K('cm')}<span>Decoys, chaff and smoke</span></div>
      <div>${K('sCiws')}<span>CIWS and point defence fire by themselves (on/off)</span></div>
      <div>${K('sDc')}<span>Damage control first on: anything, flooding, fires</span></div>
      <div>${f('lock', 'spot', 'tacMap')}<span>Radar lock · spot the enemy under the crosshair · tactical map</span></div>
      <div>${K('camera')}<span>Reset the camera (drag to look around); aiming, hold to look round</span></div>
      ${this.bayLine()}${this.cvLine()}${this.wingLine()}
      <div>${K('map')}<span>Map view (${K('mapView')}: the globe or the solar system)</span></div>
      ${this.mp ? '' : `<div>${f('warpDown', 'warpUp')}<span>Time warp down / up</span></div>`}
      <div>${f('prevCraft', 'nextCraft')}<span>${this.mp ? 'After you are sunk: watch another player' : 'Switch between your vessels'}</span></div>
      <div><kbd>Esc</kbd>${K('menu')}<span>Menu (Esc also lets the mouse go)</span></div>
      ${this.mp ? `<div>${f('chat', 'score')}<span>Chat · scoreboard (hold)</span></div>` : `<div>${K('recover')}<span>Recover (stopped, afloat or aground)</span></div>`}
      ${T ? '' : touch}
    </div>${T ? '</details>' : ''}`;
  },

  // [C2] a carrier's aircraft: in the manual always, in flight for a plane or helicopter from her deck
  carrierLine() {
    const v = this.running ? this.active : null, k = (id) => Keys.k(id);
    return !this.running || (v && v.carrier && v.kind !== 'drone') ? `<div>${Keys.kbd('drone')}<span>Flown from a carrier: back to her (stopped on her deck: struck below) · on her catapult: full throttle (${k('thrFull')}), then LAUNCH (${k('catapult')}); on a ski jump, the same · land with the Tailhook down on her wires (no hook: throttle back)</span></div>` : '';
  },
  // [C2] a carrier's U line: in the manual's Ships list always, in flight on a carrier
  cvLine() {
    const c = this.running ? this.active : null;
    return !this.running || (c && c.sh && c.sh.cv) ? `<div>${Keys.kbd('drone')}<span>A carrier: fly one of her aircraft off her deck (from a catapult, the ski jump or her helicopter deck) · ${Keys.k('drone')} again: back to her (it flies a holding circle round her)</span></div>` : '';
  },
  // [C3] a carrier's air wing (8, 9, 0): in the manual's Ships list always, in flight on a carrier
  wingLine() {
    const c = this.running ? this.active : null;
    return !this.running || (c && c.sh && c.sh.cv) ? `<div>${Keys.firsts('sCap', 'sStrike', 'sRecall')}<span>A carrier's air wing (Sandbox, and rooms with AI aircraft on): CAP, two fighters over her that take on enemy aircraft (again: recall them) · a strike, a pair at the nearest enemy ship she can see (again: recall it) · recall everything (they land on her wires and are struck below)${Controls.touch ? ' · on touch, AIR' : ''}</span></div>` : '';
  },
  // (the big update) the U line: in the manual always, in flight for a vehicle with a drone bay aboard
  bayLine() {
    const v = this.running ? this.active : null;
    return !this.running || (v && v.docks && v.docks.length) ? `<div>${Keys.kbd('drone')}<span>Launch a drone (Drone Rack, Hangar or Launch Tubes aboard) · ${Keys.k('drone')} again: back to the tank</span></div>` : '';
  },
  // A drone (the big update): the same list as README's Drones block and the manual's. On touch the touch line first and
  // the keys folded away under "Keys", as groundHelp's.
  droneHelp() {
    const K = (id) => Keys.kbd(id), P = (a, b) => Keys.pair(a, b), f = (...ids) => Keys.firsts(...ids), T = Controls.touch, k = (id) => Keys.k(id);
    const tilt = Settings.get('droneStick') === 'tilt'; // (the Tilt layout: the stick sideways and A/D slide, the side buttons and Q/E turn; UX-P4-4, UX-P4-5)
    const touch = `<div><span class="tap">Touch</span><span>The stick flies it (forward and back go, sideways ${tilt ? 'slides' : 'turns'}: Settings → Drone stick swaps turning and sliding); the round arrow buttons by the stick ${tilt ? 'turn' : 'slide'} it; the throttle box is the climb lever: drag up to climb, down to descend, let go and it springs back and holds the height (▲ and ▼ hold too); the pad: Level, Acro, the view, Home, Land, Lock (lock on to the vehicle in the middle of the picture: the drone flies the attack itself; any stick takes it back) and back to the tank; a gimbal camera: drag the view to look round, double-tap to centre it, tap ZOOM to zoom, hold it for thermal</span></div>`;
    return `${T ? `<div class="help-grid">${touch}</div><details class="help-keys"><summary>Keys, with a keyboard</summary>` : ''}<div class="help-grid">
      <div>${P('fwd', 'back')}<span>Level: fly forward / back (let go: it stops and hovers) · Acro: pitch</span></div>
      <div>${P('left', 'right')}<span>Level: ${tilt ? 'slide left / right' : 'turn (carving at speed)'} · Acro: roll · winged drones bank to turn</span></div>
      <div>${f('rollL', 'rollR')}<span>Level: ${tilt ? 'turn (carving at speed)' : 'slide left / right'} · Acro: yaw</span></div>
      <div>${f('thrUp', 'thrDown')}<span>Level: climb / descend (let go: it holds its height over the ground) · Acro and winged drones: throttle up / down</span></div>
      <div>${f('thrFull', 'thrCut')}<span>Acro and winged drones: full throttle / cut</span></div>
      <div>${f('dLevel', 'dAcro')}<span>Level (stops and holds its height when you let go) / Acro (no self-levelling; the throttle is yours)</span></div>
      <div>${f('dHome', 'dLand')}<span>Fly home (to its bay, or where it took off) / land here</span></div>
      <div>${K('dLock')}<span>Lock on: the vehicle nearest the middle of the picture (a camera aboard, a multirotor); the drone flies the attack itself, climbing to 30 m, closing in and diving onto its roof. Any stick, a mode or ${k('dLock')} again takes it back; a lost link breaks the lock</span></div>
      <div>${K('dView')}<span>First-person (FPV) or chase view (Settings → Drone view: first person, first person with a level horizon, or chase)</span></div>
      <div>${K('drone')}<span>A drone from a bay: back to the tank (it hovers where you left it) · near its bay: dock</span></div>
      <div>${f('fire', 'weapon')}<span>Fire: drop, launch or set off the charge / change weapon</span></div>
      <div>${K('camera')}<span>Chase view: reset the camera · gimbal camera: hold and move the mouse (or hold the right button) to look round, tap to centre</span></div>
      <div><kbd>Wheel</kbd><span>Zoom (a gimbal camera: 1×, 4×, 12×)</span></div>
      <div>${K('dThermal')}<span>Gimbal camera: thermal (vehicles show through smoke)</span></div>
      <div>${K('map')}<span>Map view (${K('mapView')}: the globe or the solar system)</span></div>
      <div><kbd>Esc</kbd>${K('menu')}<span>Menu</span></div>
      ${this.mp ? `<div>${f('chat', 'score')}<span>Chat · scoreboard (hold)</span></div>` : ''}
      ${T ? '' : touch}
    </div>${T ? '</details>' : ''}`;
  },

  // ------------------------------------------------------------------ simulation
  update(rdt) {
    if (!this.running) return;
    this.frameN = (this.frameN || 0) + 1;
    const dt = Math.min(rdt, 0.05);
    this.groundTick(dt);
    this.readControls(dt);
    this.planeTick(dt);
    if (this.mp) MP.beforeUpdate(dt); // pose the other players' craft
    if (!this.paused) {
      if (this.mp) this.warpIdx = 0;
      let warp = WARPS[this.warpIdx];
      if (this.warpIdx > PHYS_WARP_MAX && this.canRails() !== true) {
        this.warpIdx = 0; warp = 1;
        this.toast('Time warp stopped');
      }
      if (this.warpIdx <= PHYS_WARP_MAX) {
        const total = dt * warp;
        const t0 = this.time;
        const near = [], far = [];
        const ap = this.absPos(this.active);
        for (const v of this.vessels) {
          if (v.remote || v.kin || v.wreck) continue; // other players' craft: their owners fly them (ground AI moves itself; wrecks stay put)
          if (v === this.active) { near.push(v); continue; }
          const d = this.dist(this.absPos(v), ap);
          if (this.stepsNear(v, d)) near.push(v);
          else if (!v.landed && !v.hydro) far.push(v); // (the ships update: one afloat out of range waits where it is, never on rails)
        }
        // (frame times come in a hair over 1/60 s, 16.7 or 16.8 ms: a step may run up to 5% long rather than add a third)
        const n = Math.max(1, Math.ceil(total / (warp >= 4 ? PHYS_DT * 2 : PHYS_DT) - 0.05));
        const h = total / n;
        for (let i = 0; i < n; i++) this.physicsTick(h, near);
        for (const v of far) {
          const used = this.railsAdvance(v, total, false, t0);
          if (used < total - 1e-6 && !v.control) v.dead = true; // fell into an atmosphere out of sight
        }
        Combat.frame(this, dt * warp);
        this.emitParticles(dt * warp);
        FX.update(dt * warp, this);
      } else {
        const t0 = performance.now();
        this.railsTick(dt * warp);
        FX.clear();
        if (performance.now() - t0 > 14 && this.warpIdx > PHYS_WARP_MAX + 1) {
          this.warpIdx--;
          this.toast('Time warp lowered to keep things smooth');
        }
      }
      this.cleanup();
      this.checkMilestones();
      if (this.mp) { MP.afterUpdate(); MP.syncMissiles(); }
    }
    const v = this.active;
    if (v && v.parts.length && !v.dead && !this.paused) { // (dead: crashed in one piece, death.js: quiet, as when every part broke)
      const maxT = v.parts.reduce((s, p) => s + (p.def.thrust || 0) * 1000, 0);
      const air = clamp(airDensity(v.body, v.altitude()) / 0.6, 0, 1);
      const ek = this.engineKind(v);
      if (v.gear.length && !maxT) { // (running gear: the engine's note rises with the power it gives, idling at 0.3)
        const P = v._kw != null && v._kwN === v.parts.length ? v._kw : (v._kwN = v.parts.length, v._kw = v.parts.reduce((s, p) => s + (p.def.engine ? (p.def.engine.kw || 0) * 1000 : 0), 0));
        Sound.engine(P > 0 && !v.ko && !this.destroyed ? 0.3 + 0.7 * clamp((v.drivePower || 0) / P, 0, 1) : 0, Math.max(air, 0.6), ek);
      } else if (!maxT && ek === 'car') { // (an old car's driven wheels: the engine idles, and revs with the pedal and the wheels' speed; they were silent)
        const drv = v.parts.some((p) => p.def.wheel && p.def.wheel.drive);
        Sound.engine(drv && !v.ko && !this.destroyed ? 0.3 + 0.7 * clamp(Math.max(Math.abs((v.ctl && v.ctl.v) || 0) * 0.6, Math.abs(v.wheelSpeed || 0) / 14), 0, 1) : 0, Math.max(air, 0.6), ek);
      } else { // (an air-breathing engine lit but giving nothing still idles: its whistle or its rotor's beat)
        let ab = 0, idle = false;
        if (ek !== 'rocket') for (const p of v.parts) if (p.def.air && p.active && !p.noAir && !(p.hp != null && Death.partDead(p))) { idle = true; if (p.ab > ab) ab = p.ab; }
        Sound.engine(maxT ? (v.thrust || 0) / maxT : 0, air, ek, ab, idle && !this.destroyed && v.throttle > 0);
      }
      Sound.wind(clamp((v.dynP || 0) / 30000, 0, 1) + clamp((v.heatFlux || 0) / 2e8, 0, 1) + (this.destroyed ? 0 : 0.5 * smoothstep(0.97, 1.15, v.overspeed || 0))); // (and a fluttering wing's roar)
      this.soundBarrier(v);
      // stall warning horn
      const stall = v.aircraft && v.aoa != null && !v.wheelsDown && v.airspeed > 10 && v.aoa > (v.stallAoA - 0.03 * v.flaps) * 0.9;
      this.stallBeep = stall ? (this.stallBeep || 0) - rdt : 0;
      if (stall && this.stallBeep <= 0) this.stallBeep = Sound.stall() || 0.35; // (a cockpit's "STALL", every 1.1 s; the old beep every 0.35 s)
      // structure: a fast high pip for too many g, a low rattle for too fast, quicker the closer to breaking
      const st = this.structAlert(v);
      this.structBeep = st ? (this.structBeep || 0) - rdt : 0;
      if (st && this.structBeep <= 0) {
        Sound.beep(st.kind === 'g' ? 1320 : 520);
        this.structBeep = st.level > 1 ? 0.12 : 0.3;
        if (st.level > 1) haptic(25);
      }
    } else { Sound.engine(0, 0); Sound.wind(0); }
    if (typeof Ship !== 'undefined' && (Combat.S.sea || Sound.seaOn === true)) Ship.sounds(this, rdt); // [WP12] (a ship's engines, bow wave, close-in guns, torpedoes and hits: only with one in the flight)

    if (!this.paused) { // (nothing changes while paused: setPaused brought these up to date)
      this.predTimer -= rdt;
      if (this.predTimer <= 0) { this.predTimer = this.mapMode ? 0.12 : 0.3; this.updatePrediction(); }
      this.dvTimer -= rdt;
      if (this.dvTimer <= 0) { this.dvTimer = 0.5; this.updateDvEstimate(); }
      this.hudTimer -= rdt;
      if (this.hudTimer <= 0) { this.hudTimer = 0.08; this.updateHUD(); }
      if (this._bodyGround) GHUD.frame(this); // (the minimap and the tactical map: redrawn only when what they show changed)
    }
    this.saveTimer -= rdt;
    if (this.saveTimer <= 0) { this.saveTimer = 10; this.save(); }
  },

  // Who gets the full physics (the rest go on rails while airborne, or sleep): anything within 6 km of the active craft,
  // anything flown in the air, and (the big update) a falling hulk out to 12 km (an aircraft shot down, its pieces: it
  // falls and crashes, instead of vanishing on rails a few km off). d: its distance from the active craft.
  // A tank parked while its drone flies is always stepped, however far the drone (its kit, repairs and the AI's targeting
  // go on: plan I14).
  // (the ships update) and an AI ship out to SHIP.aiNear (12 km): the computer's fleet keeps sailing
  stepsNear(v, d) { return d < NEAR_DIST || (v.control && !v.landed && v.altitude() < v.body.warpAlt) || (v.hulk != null && d < DEATH.hulkFar) || (!!this.active.carrier && v === this.active.carrier) || (v.hydro && (!!v.ai || !!v.fate) && d < SHIP.aiNear); }, // ([WP8] a doomed ship is stepped until she is gone or a wreck)

  // The stick: W/S (↑/↓), A/D (←/→) and Q/E (or the keys bound in their place), plus the touch joystick and roll
  // buttons. A plane in Aim: the stick moves the circle (planeTick), not the plane; keys still fly it by hand.
  readControls(dt) {
    const k = this.keys, key = (id, but) => (Keys.held(k, id, but) ? 1 : 0);
    const v = this.active;
    if (!v) return;
    const st = this.stick, sv = this.flyAim ? 0 : st.v, sh = this.flyAim ? 0 : st.h;
    v.ctl.v = v.kind === 'ship' ? 0 : clamp(key('fwd') - key('back') + sv, -1, 1); // (a ship: W/S ring her telegraph here, shipKey and helmKeys, so Ship.pre's own stepping from ctl.v never doubles them; her stick is her rudder alone)
    v.ctl.h = clamp(key('right') - key('left') + sh, -1, 1);
    v.ctl.r = clamp(key('rollR') - key('rollL') + st.r, -1, 1);
    if (Silly.on('drunk')) { // the stick wanders off on its own, in waves
      const t = this.time, w = Math.max(0, Math.sin(t * 0.23)) * 0.6;
      v.ctl.v = clamp(v.ctl.v + w * Math.sin(t * 1.1), -1, 1);
      v.ctl.h = clamp(v.ctl.h + w * Math.sin(t * 0.7 + 2), -1, 1);
      v.ctl.r = clamp(v.ctl.r + w * 0.6 * Math.sin(t * 0.9 + 4), -1, 1);
    }
    if (this.inert(v)) { v.ctl.v = v.ctl.h = v.ctl.r = 0; if (v.kind === 'drone') v.ctl.z = 0; v.brake = !!v.ko; return; } // (nobody at the controls: a knocked-out vehicle brakes)
    const ga = this.groundAim, shiftSight = ga && !this.thrusty(v); // (aiming with no thrust parts: Shift is the sight)
    const dT = key('thrUp', shiftSight ? 'sight' : null) - key('thrDown');
    if (v.kind === 'drone') { // (the big update) Level: Shift/Ctrl and the touch lever are the climb lever (drone.js's law sets the throttle); Acro and winged drones: the throttle, ramped
      if (this.droneLevel(v)) v.ctl.z = clamp(dT + (this.droneLift || 0), -1, 1);
      else { v.ctl.z = 0; if (dT) this.setThrottle(v.throttle + dT * dt * DRONE.RAMP); }
    } else if (v.kind === 'ship') this.helmKeys(v, key('fwd') - key('back') + dT, dt); // (the ships update: W/S, and the throttle keys, ring the telegraph a step at a time)
    else if (dT) this.setThrottle(v.throttle + dT * dt * 0.9);
    v.brake = !!key('brake') || this.touchBrake;
    this.firing = !!key('fire') || !!this.touchFire || (this.mouseAim() && this.mouseFire);
    this.mgFiring = ga && (!!key('mg') || !!this.touchMG);
    if (this.firing || this.mgFiring || this.fireTap) this.shotYet = true; // (the ground tip goes once the trigger is found)
    if (ga) { // Q/E traverse the aim at 60°/s (a ground vehicle doesn't roll on them)
      const q = key('aimR') - key('aimL');
      if (q) this.aimYaw = wrapAngle(this.aimYaw - q * 1.0472 * dt);
    }
    if (v.kind === 'drone' && typeof Drone.lagged === 'function') Drone.lagged(v, v.ctl, this); // (a weak link: the inputs arrive late, drone.js)
  },
  // ------------------------------------------------------------------ ground vehicles: aim mode (§8)
  // Every frame, before the controls: body.ground (the ground HUD's layout) for a ground vehicle with running gear or the
  // ground update's parts; groundAim (the aim camera, the keys, the trigger) when it also has guns or launchers and the 3D
  // view is up (in 2D, driving works and the guns hold their aim). Then the crosshair's way from aimYaw/aimPitch, and
  // what it is on (GHUD.aimUpdate: a full look 20 times a second, the point carried along the ray between).
  groundTick(dt) {
    const v = this.active, ok = !!v && v.parts.length > 0 && !v.dead;
    // (the ships update: a ship has the ground HUD too, body.ship over it: her guns aim as a tank's, the throttle box is her
    // engine-order telegraph, the stick her rudder)
    const sea = ok && isSea(v.kind), gr = ok && ((isGround(v.kind) && (v.gear.length > 0 || v.gv)) || sea);
    if (sea !== !!this._bodyShip) this.syncShipBody(sea);
    if (gr !== !!this._bodyGround) { this._bodyGround = gr; document.body.classList.toggle('ground', gr); Controls.relayout(); } // (the custom layout's other HUD)
    const th = gr && (this.thrusty(v) || (sea && !!v.sh)), sg = gr && (v.stageIdx < v.stages.length || (this.thrusty(v) && !!this.stageAct(v))); // (a throttle with thrust parts aboard, or a ship's telegraph; a Stage pill while stages remain, or the engine's switch)
    if (th !== !!this._gth) { this._gth = th; document.body.classList.toggle('g-thrust', th); }
    if (sg !== !!this._gst) { this._gst = sg; document.body.classList.toggle('g-stages', sg); }
    const aimed = gr || (ok && isGround(v.kind)) ? v.aimed.length > 0 : false, has3d = aimed && App.use3D();
    const want = ok && aimed && has3d && !this.mapMode && !this.destroyed && this.running;
    if (ok && aimed && !has3d && !this._warn2d) { this._warn2d = true; this.toast('Ground combat needs the 3D view'); }
    if (want !== this.groundAim) this.setGroundAim(want);
    if (this._locked && (UI.modalOpen || !this.mouseAim() || this.paused)) this.unlockPointer();
    if (!this.groundAim) return;
    if (this._aimV !== v) this.aimAlong(v);
    // the pitch's limits: -0.35 rad, up to +1.35 or the steepest gun aboard (an SPAA's 85°, nearly straight up)
    if (this._elV !== v.aimed) { this._elV = v.aimed; this._elHi = clamp(Math.max(1.35, ...v.aimed.map((p) => ((p.def.aim.el && p.def.aim.el[1]) || 0) * Math.PI / 180)), 1.35, 1.5); }
    this.aimPitch = clamp(this.aimPitch, -0.35, this._elHi);
    const r = Math.hypot(v.x, v.y, v.z) || 1, ux = v.x / r, uy = v.y / r, uz = v.z / r, el = Math.hypot(ux, uy) || 1;
    const ex = uy / el, ey = -ux / el, nx = ey * uz, ny = -ex * uz, nz = ex * uy - ey * ux; // (east; north = east × up, game south)
    const cp = Math.cos(this.aimPitch), sp = Math.sin(this.aimPitch), cy = Math.cos(this.aimYaw), sy = Math.sin(this.aimYaw);
    const D = this.aimDir || (this.aimDir = v3());
    D.x = ex * cp * cy - nx * cp * sy + ux * sp; D.y = ey * cp * cy - ny * cp * sy + uy * sp; D.z = -nz * cp * sy + uz * sp;
    GHUD.aimUpdate(this);
    // a buzz for a main-gun shot (20 ms) and a reload done (8 ms)
    const st = Aim.status(v), p = st && st.part;
    if (p && st.kind === 'tgun') {
      if (p.shotAt != null && p.shotAt !== this._shotAt) { if (this._shotAt !== undefined && this.time - p.shotAt < 0.5) haptic(20); this._shotAt = p.shotAt; }
      if (st.reload >= 1 && this._reloading) haptic(8);
      this._reloading = st.reload < 1;
    }
  },
  // aim mode on or off: the aim camera, and out of the sight and the pointer lock when it ends
  setGroundAim(on) {
    this.groundAim = on; this.aimCam = on;
    if (!on) { this.setSight(false); this.unlockPointer(); this.freeLook = false; this.mouseFire = false; this.sightHold = false; }
    if (!this.aim) this.aim = { o: v3(), dir: v3(), P: v3(), d: 1500, src: 'none', indirect: false, v: null };
    GHUD.tactical(false);
  },
  // a new flight, or the end of one: out of the sight, the mouse let go, the aim to start afresh
  aimReset() {
    this.groundAim = this.aimCam = this.freeLook = this.mouseFire = this.sightHold = false; // (first: no aim to keep as the sight shuts)
    this._flyV = this._flyCV = null; this.flyLook = null; if (this.flyAim) { this.flyAim = false; document.body.classList.remove('flyaim'); }
    this.setSight(false); this.unlockPointer();
    this._aimV = null; this._warn2d = false; this.strike = null; this.zoom = 3;
    if (this._bodyGround || this._gth || this._gst) { this._bodyGround = this._gth = this._gst = false; document.body.classList.remove('ground', 'g-thrust', 'g-stages'); }
    if (this._bodyShip) this.syncShipBody(false);
    if (typeof GHUD !== 'undefined') GHUD.tactical(false);
  },
  // the crosshair straight ahead along v's hull, level
  aimAlong(v) {
    const P = v.pilot, f = v.axis(P.F.x, P.F.y, P.F.z), r = Math.hypot(v.x, v.y, v.z) || 1, ux = v.x / r, uy = v.y / r, uz = v.z / r, el = Math.hypot(ux, uy) || 1;
    const ex = uy / el, ey = -ux / el, nx = ey * uz, ny = -ex * uz, nz = ex * uy - ey * ux;
    this.aimYaw = Math.atan2(-(f.x * nx + f.y * ny + f.z * nz), f.x * ex + f.y * ey);
    this.aimPitch = 0; this._aimV = v;
  },
  // drag (touch, or the mouse without the pointer locked) or mouse movement turns the aim: k rad a pixel, slower in the
  // sight; a drag right swings it right, up lifts it
  aimBy(dx, dy, k = 0.006) {
    if (this.flyAim) { this.flyAimBy(dx, dy, k); return; }
    if (!this.groundAim) return;
    const s = k / (this.sight ? this.zoom : 1);
    this.aimYaw = wrapAngle(this.aimYaw - dx * s);
    this.aimPitch = clamp(this.aimPitch - dy * s, -0.35, this._elHi || 1.35);
    if (this.strike && Math.hypot(dx, dy) > 0) this.strikeMove = (this.strikeMove || 0) + Math.hypot(dx, dy);
  },
  // The gunner's sight: in (zoom 3, or 3/6/8 with the wheel; 3 and 6 on touch) or out
  setSight(on, zoom) {
    on = !!on && this.groundAim && !this.mapMode && !this.destroyed;
    if (zoom) this.zoom = zoom;
    if (on === this.sight && (!on || !zoom)) return;
    if (on !== this.sight) this.keepAimPoint(on); // (in or out, not a new zoom)
    this.sight = on;
    if (App.use3D() || !on) Render3D.setSight(on, this.zoom);
    document.body.classList.toggle('sighting', on);
    if (typeof GHUD !== 'undefined') GHUD.redrawDiagram = true;
  },
  // In or out of the sight, the crosshair stays on its point (as in War Thunder). The two views look along parallel
  // lines 1.6-2.5 m apart (the sight from the turret's roof, the third-person camera through 1 m over the turret's
  // pivot), so keeping the aim's way dropped the crosshair by that much at every range: a tank picked out in third
  // person sat over the sight's crosshair, and a shot fired at once fell short. Once a toggle: what the crosshair is
  // on now (a full look), and the aim turned so that the other view's line of sight runs through it. Looking round (C),
  // the aim the guns come back to is turned instead, onto the point they hold; on the sky (a way, not a point) and
  // with a rocket strike set on the tactical map, nothing changes.
  keepAimPoint(sight) {
    const v = this.active, A = this.aim;
    if (!this.groundAim || this.destroyed || this.mapMode || !v || !A || !this.aimDir || this.strike || !App.use3D() || typeof GHUD === 'undefined' || (this.viewVessel && this.viewVessel !== v)) return;
    if (!this.freeLook) GHUD.aimUpdate(this, true);
    if (A.src !== 'vessel' && A.src !== 'ground') return;
    const P = this._keepP || (this._keepP = v3()), W = this._keepW || (this._keepW = v3()), E = this._keepE || (this._keepE = v3());
    P.x = A.P.x; P.y = A.P.y; P.z = A.P.z;
    if (A.src === 'vessel' && A.v) { // (the point as drawn: a far vessel is drawn raised, and the views see it there)
      const w = A.v, r = Math.hypot(w.x, w.y, w.z) || 1, off = Render3D.reseatOf(w);
      P.x += (w.x / r) * off; P.y += (w.y / r) * off; P.z += (w.z / r) * off;
    }
    if (!Render3D.aimWay(v, sight, P, W, E)) return;
    const r = Math.hypot(v.x, v.y, v.z) || 1, ux = v.x / r, uy = v.y / r, uz = v.z / r, el = Math.hypot(ux, uy) || 1;
    const ex = uy / el, ey = -ux / el, nx = ey * uz, ny = -ex * uz, nz = ex * uy - ey * ux; // (groundTick's east, north and up)
    const yaw = Math.atan2(-(W.x * nx + W.y * ny + W.z * nz), W.x * ex + W.y * ey), pitch = clamp(Math.asin(clamp(W.x * ux + W.y * uy + W.z * uz, -1, 1)), -0.35, this._elHi || 1.35);
    if (this.freeLook) { this.freeYaw = yaw; this.freePitch = pitch; return; }
    this.aimYaw = yaw; this.aimPitch = pitch;
    // the way and the ray from the new eye at once (the point carried along it until the next look, 50 ms on, is the
    // same point; until a frame is drawn from there, the ray starts there)
    const cp = Math.cos(pitch), sp = Math.sin(pitch), cy = Math.cos(yaw), sy = Math.sin(yaw), D = this.aimDir;
    D.x = ex * cp * cy - nx * cp * sy + ux * sp; D.y = ey * cp * cy - ny * cp * sy + uy * sp; D.z = -nz * cp * sy + uz * sp;
    A.o.x = E.x; A.o.y = E.y; A.o.z = E.z; A.dir.x = D.x; A.dir.y = D.y; A.dir.z = D.z; A.d = Math.hypot(P.x - E.x, P.y - E.y, P.z - E.z);
    GHUD.holdEye(E);
  },
  // the mouse let go (the game's own doing: it doesn't open the menu)
  unlockPointer() {
    this._locked = false;
    if (document.pointerLockElement) { this._ownUnlock = true; try { document.exitPointerLock(); } catch (e) { /* not supported */ } }
  },
  // ------------------------------------------------------------------ planes: Aim, the mouse aim (PR #40)
  // The circle is a way through the world: flyF (where it points) and flyU (the view's up), kept as their (east, up,
  // north) parts at the craft, so the circle stays put over the ground as the plane flies on round the planet. The mouse
  // (captured) or a drag turns it about the view's own axes, so it goes over the top in a loop; the view's up comes back to
  // the sky's, gently, unless the circle points nearly straight up or down. Keys or the stick held fly the plane by hand
  // (the manual law) and the circle rides the nose meanwhile. C held looks round (flyLook) while the plane holds the circle;
  // a tap of C puts the circle on the nose. The vessel's instructor (Vessel.aimTarget) flies the nose onto flyDir.
  flyAim: false, flyF: null, flyU: null, flyLook: null, flyDir: null, flyUp: null, flyCamDir: null, flyCamUp: null,
  // aiming with the mouse or a drag: a ground vehicle's guns, or a plane's circle
  mouseAim() { return this.groundAim || this.flyAim; },
  // can a plane fly Aim here: the 3D view (or three.js still on its way), not the Retro 2D flight
  aim3D() { return typeof App !== 'undefined' && !Silly.on('retro2d') && Render3D.supported && !Render3D.failed; },
  planeTick(dt) {
    const v = this.active, ok = this.running && !!v && v.parts.length > 0 && !v.dead && v.kind === 'plane' && v.sas === 'aim';
    if (ok && !this.aim3D()) { this.setSas('hold'); this.toast('Aim needs the 3D view: the autopilot holds instead'); return; }
    const on = ok && !this.destroyed && !this.mapMode && this.viewVessel === v;
    if (on !== this.flyAim) {
      this.flyAim = on; document.body.classList.toggle('flyaim', on);
      if (!on) { this.flyLook = null; this.mouseFire = false; if (this._locked) this.unlockPointer(); }
    }
    if (!ok) { this._flyV = this._flyCV = null; return; }
    const F = surfaceFrame(v.x, v.y, v.z), toSim = (a, o) => { o.x = F.east.x * a.x + F.up.x * a.y + F.north.x * a.z; o.y = F.east.y * a.x + F.up.y * a.y + F.north.y * a.z; o.z = F.east.z * a.x + F.up.z * a.y + F.north.z * a.z; return o; };
    if (this._flyV !== v || !this.flyF) this.flyAlong(v);
    const c = v.ctl, R = this.stickAim;
    if (c.v || c.h || c.r) this.flyAlong(v, true); // (flown by hand: the circle rides the nose)
    else if (R && (R.x || R.y) && on) { // the stick: the circle's rate, about the view's own axes, up to 100°/s (× its speed)
      const k = 1.745 * clamp(+Settings.get('stickSens') || 1, 0.3, 3) * dt, inv = Settings.get('aimInvert') ? -1 : 1;
      this.flyAimBy(R.x, -R.y * inv, k, true);
    }
    if (this.flyLook && this.flyLookBack) this.flyLookEase(dt); // (a finger lifted after looking round: the view glides back)
    for (const A of this.flyLook ? [this.flyLook, { f: this.flyF, u: this.flyU }] : [{ f: this.flyF, u: this.flyU }]) this.flyLevel(A.f, A.u, dt);
    this.flyDir = toSim(this.flyF, this.flyDir || v3()); this.flyUp = toSim(this.flyU, this.flyUp || v3());
    const C = this.flyCamEase(v, on, dt);
    this.flyCamDir = toSim(C.f, this._camD || (this._camD = v3())); this.flyCamUp = toSim(C.u, this._camU || (this._camU = v3()));
    const D = v.aimDir || (v.aimDir = v3()); // (the vessel's own copy: the physics steps read it)
    D.x = this.flyDir.x; D.y = this.flyDir.y; D.z = this.flyDir.z;
  },
  // The camera's own way (local, like flyF/flyU): it eases after the circle as War Thunder's does (the play-test after
  // PR #40: locked to the circle, the view jerked with every flick), most of the way in under half a second and slowing
  // as it closes, but never so far behind that the circle leaves the middle of the screen (60% of the way to its edge,
  // across and up, so a phone held upright keeps it too); looking round it is the look's own, as before, and it starts
  // on the circle when Aim comes on or the craft changes
  flyCamEase(v, on, dt) {
    const T = this.flyLook || { f: this.flyF, u: this.flyU };
    let C = this._flyC;
    if (!C || !on || this.flyLook || this._flyCV !== v) {
      if (!C) C = this._flyC = { f: v3(), u: v3() };
      C.f.x = T.f.x; C.f.y = T.f.y; C.f.z = T.f.z; C.u.x = T.u.x; C.u.y = T.u.y; C.u.z = T.u.z;
      this._flyCV = on ? v : null;
      return C;
    }
    const k = 1 - Math.exp(-dt / this.FLY_CAM_TAU);
    // the most it may trail: the circle 60% of the way from the middle to the screen's edge, in the direction it lies
    const r = cross3(C.f, C.u, this._tr || (this._tr = v3())), tx = dot3(T.f, r), ty = dot3(T.f, C.u), th = Math.hypot(tx, ty) || 1;
    const W = (typeof App !== 'undefined' && App.W) || 1, H = (typeof App !== 'undefined' && App.H) || 1, tv = 0.4663; // (tan 25°: the flight camera's 50°)
    const lag = Math.atan(0.6 / Math.hypot(tx / th / (tv * W / H), ty / th / tv));
    this.flyTurn(C.f, T.f, C.u, k, 0, lag);
    this.flyTurn(C.u, T.u, C.f, k, 0, Math.PI);
    const d = dot3(C.u, C.f); C.u.x -= C.f.x * d; C.u.y -= C.f.y * d; C.u.z -= C.f.z * d; // (kept square to f)
    if (len3(C.u) < 1e-6) { C.u.x = T.u.x; C.u.y = T.u.y; C.u.z = T.u.z; } else norm3(C.u);
    return C;
  },
  FLY_CAM_TAU: 0.18, // (0.12 until the play-test after PR #41 asked for a little more delay)
  // a toward b (unit vectors, about ax when they're opposite) by k of the angle between, at least min radians, and
  // leaving at most max between them; the angle it was
  flyTurn(a, b, ax, k, min, max) {
    const d = clamp(dot3(a, b), -1, 1), th = Math.acos(d);
    if (th < 1e-6) { a.x = b.x; a.y = b.y; a.z = b.z; return 0; }
    const n = cross3(a, b, this._tn || (this._tn = v3()));
    if (len3(n) < 1e-6) { n.x = ax.x; n.y = ax.y; n.z = ax.z; }
    norm3(n);
    const t = Math.min(th, Math.max(th * k, min, th - max)), ca = Math.cos(t), sa = Math.sin(t), c = cross3(n, a, this._tc || (this._tc = v3())), dn = dot3(n, a);
    a.x = a.x * ca + c.x * sa + n.x * dn * (1 - ca); a.y = a.y * ca + c.y * sa + n.y * dn * (1 - ca); a.z = a.z * ca + c.z * sa + n.z * dn * (1 - ca);
    norm3(a);
    return th;
  },
  // the circle on the nose (keep: the view's up as it was, else the sky's)
  flyAlong(v, keep) {
    const F = surfaceFrame(v.x, v.y, v.z), P = v.pilot, n = v.axis(P.F.x, P.F.y, P.F.z), u = v.axis(P.U.x, P.U.y, P.U.z);
    const loc = (a) => v3(dot3(a, F.east), dot3(a, F.up), dot3(a, F.north));
    this.flyF = loc(n);
    const up = keep && this.flyU ? this.flyU : Math.abs(this.flyF.y) < 0.97 ? v3(0, 1, 0) : loc(u);
    const k = dot3(up, this.flyF);
    this.flyU = norm3(v3(up.x - this.flyF.x * k, up.y - this.flyF.y * k, up.z - this.flyF.z * k));
    if (!len3(this.flyU) || !Number.isFinite(this.flyU.x)) this.flyU = norm3(loc(u));
    this._flyV = v;
  },
  // its up back towards the sky's (2 rad/s; not near straight up or down, where the sky's up is no guide)
  flyLevel(f, u, dt) {
    const k = f.y, w = 1 - smoothstep(0.85, 0.97, Math.abs(k));
    if (w <= 0) return;
    const lx = -f.x * k, ly = 1 - f.y * k, lz = -f.z * k, ll = Math.hypot(lx, ly, lz);
    if (ll < 1e-6) return;
    const r = cross3(f, u), ang = Math.atan2((r.x * lx + r.y * ly + r.z * lz) / ll, (u.x * lx + u.y * ly + u.z * lz) / ll); // (about f, from u to the level up)
    const a = clamp(ang, -2 * w * dt, 2 * w * dt), ca = Math.cos(a), sa = Math.sin(a);
    const nx = u.x * ca + r.x * sa, ny = u.y * ca + r.y * sa, nz = u.z * ca + r.z * sa;
    u.x = nx; u.y = ny; u.z = nz; norm3(u);
  },
  // a drag right turns the circle right, up lifts it, about the view's own axes (looking round: the view instead, unless
  // circle: the stick, which always moves the circle)
  flyAimBy(dx, dy, k, circle) {
    const A = (!circle && this.flyLook) || { f: this.flyF, u: this.flyU };
    if (!A.f) return;
    const f = A.f, u = A.u, r = cross3(f, u), a = dx * k, b = -dy * k;
    const ca = Math.cos(a), sa = Math.sin(a);
    let fx = f.x * ca + r.x * sa, fy = f.y * ca + r.y * sa, fz = f.z * ca + r.z * sa; // (right)
    const cb = Math.cos(b), sb = Math.sin(b);
    const ux = u.x * cb - fx * sb, uy = u.y * cb - fy * sb, uz = u.z * cb - fz * sb; // (up)
    fx = fx * cb + u.x * sb; fy = fy * cb + u.y * sb; fz = fz * cb + u.z * sb;
    f.x = fx; f.y = fy; f.z = fz; norm3(f);
    const d = ux * f.x + uy * f.y + uz * f.z; // (kept square to f)
    u.x = ux - f.x * d; u.y = uy - f.y * d; u.z = uz - f.z * d; norm3(u);
  },
  // C: held, look round (the plane holds the circle); a tap, the circle on the nose
  flyLookStart() { if (this.flyLook || !this.flyF) return; this.flyLook = { f: v3(this.flyF.x, this.flyF.y, this.flyF.z), u: v3(this.flyU.x, this.flyU.y, this.flyU.z) }; this.flyLookAt = performance.now(); },
  flyLookEnd() {
    if (!this.flyLook) return;
    this.flyLook = null; this.flyLookBack = false;
    if (performance.now() - (this.flyLookAt || 0) < 250 && this.active) this.flyAlong(this.active, true);
  },
  // On touch, a finger dragged on the view looks round (the circle stays where it is, the plane flies on to it); lifted,
  // the view glides back onto the circle (flyLookEase). A double tap puts the circle on the nose.
  flyLookDrag(dx, dy) {
    if (!this.flyF) return;
    if (!this.flyLook) this.flyLook = { f: v3(this.flyF.x, this.flyF.y, this.flyF.z), u: v3(this.flyU.x, this.flyU.y, this.flyU.z) };
    this.flyLookBack = false;
    this.flyAimBy(dx, dy, 0.006 * clamp(+Settings.get('aimSens') || 1, 0.3, 3));
  },
  flyLookRelease() { if (this.flyLook) this.flyLookBack = true; },
  // the view back toward the circle: most of the way in a quarter second, settled within half a degree
  flyLookEase(dt) {
    const L = this.flyLook, k = 1 - Math.exp(-dt * 9);
    const tf = this.flyTurn(L.f, this.flyF, L.u, k, 0.6 * dt, Math.PI), tu = this.flyTurn(L.u, this.flyU, L.f, k, 0.6 * dt, Math.PI);
    const d = dot3(L.u, L.f); L.u.x -= L.f.x * d; L.u.y -= L.f.y * d; L.u.z -= L.f.z * d; norm3(L.u); // (kept square to f)
    if (tf < 0.008 && tu < 0.02) { this.flyLook = null; this.flyLookBack = false; }
  },
  // The HUD of Aim: the circle (white; amber when the g limit holds the pull back, red at the AoA's) where you want to go,
  // and one cross where the plane points now and its guns hit (Combat.aimCross: the selected gun's pipper, green, or pale
  // blue for a missile or bomb selected or no guns at all; it was a nose cross with the pipper beside it until the
  // play-test after PR #40), with a faint line between them while they're far apart
  drawFlyAim(ctx, W, H, dpr) {
    const v = this.active;
    if (!this.flyAim || !v || !v.parts.length || !this.flyDir || !Render3D.ready || this.destroyed) return;
    const bp = bodyPos(v.body, this.time), L = 2000, D = this.flyDir, X = Combat.aimCross(v, this._cross || (this._cross = {}));
    const c = Render3D.project(bp.x + v.x + D.x * L, bp.y + v.y + D.y * L, v.z + D.z * L);
    const n = Render3D.project(bp.x + X.x, bp.y + X.y, X.z);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineWidth = 2;
    const col = v.pitchLimit === 'aoa' ? HUDC.foe : v.pitchLimit === 'g' ? HUDC.warn : HUDC.text; // (the Field HUD's palette: paper, yellow at the g limit, hot lamp at the AoA's)
    const dx = X.x - v.x, dy = X.y - v.y, dz = X.z - v.z, off = Math.acos(clamp((dx * D.x + dy * D.y + dz * D.z) / (Math.hypot(dx, dy, dz) || 1), -1, 1));
    if (!c.behind && !n.behind && off > 0.44) {
      ctx.globalAlpha = 0.35; ctx.strokeStyle = HUDC.text; ctx.setLineDash([4, 6]);
      ctx.beginPath(); ctx.moveTo(n.x, n.y); ctx.lineTo(c.x, c.y); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
    }
    if (!n.behind) { // (four ticks round a dot where the rounds go, inside the circle when the nose is on it)
      const cross = (w, c, r) => {
        ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath();
        for (const [ex, ey] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { ctx.moveTo(n.x + ex * 5, n.y + ey * 5); ctx.lineTo(n.x + ex * 12, n.y + ey * 12); }
        ctx.stroke();
        ctx.fillStyle = c; ctx.beginPath(); ctx.arc(n.x, n.y, r, 0, TAU); ctx.fill();
      };
      cross(4, HUDC.a(HUDC.ink, 0.55), 3); cross(2, X.armed ? (typeof Radar !== 'undefined' && Radar.S.gunIn ? HUDC.warn : HUDC.lock) : HUDC.friend, 1.8); // (yellow: the radar holds the gun's target inside 900 m)
    }
    if (!c.behind) {
      ctx.strokeStyle = HUDC.a(HUDC.ink, 0.55); ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(c.x, c.y, 17, 0, TAU); ctx.stroke();
      ctx.strokeStyle = col; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(c.x, c.y, 17, 0, TAU); ctx.stroke();
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  },
  // does the craft have any thrust parts (then Shift stays its throttle in aim mode)
  thrusty(v) { if (v._thrN !== v.parts.length) { v._thrN = v.parts.length; v._thr = v.parts.some((p) => p.def.thrust); } return v._thr; },

  // (the sounds update) What the craft's engine sounds like (Sound.engine's recordings): a drone's motors, a tank's or a
  // car's engine, else whatever gives most of its thrust (jets, fans and ramjets a jet, props, rotors), rockets otherwise.
  // Kept on the vessel until its parts change.
  engineKind(v) {
    if (v._ekN === v.parts.length && v._ek) return v._ek;
    let k = 'rocket';
    if (v.kind === 'drone') k = 'drone';
    else if (v.gear.length && !v.parts.some((p) => p.def.thrust)) k = v.kind === 'tank' || v.gv ? 'tank' : 'car';
    else {
      const T = {};
      for (const p of v.parts) if (p.def.thrust) { const a = p.def.air ? p.def.air.kind : 'rocket'; T[a] = (T[a] || 0) + p.def.thrust; }
      const best = Object.keys(T).sort((a, b) => T[b] - T[a])[0];
      k = !best ? (v.kind === 'car' || v.kind === 'tank' ? v.kind : 'rocket') : best === 'prop' ? 'prop' : best === 'rotor' ? 'rotor' : best === 'rocket' ? 'rocket' : 'jet';
    }
    v._ekN = v.parts.length; v._ek = k;
    return k;
  },
  // Breaking the sound barrier: a boom when the craft first passes Mach 1 in thick enough air.
  soundBarrier(v) {
    const m = effectMach(v), air = airDensity(v.body, v.altitude());
    if (m >= 1 && this.machWas < 1 && air > 0.05 && this.warpIdx <= PHYS_WARP_MAX) {
      Sound.boom(clamp(air / 1.2, 0.3, 1));
      haptic([30, 20, 50]);
      this.boomAt = performance.now();
      // the shock wave: a ring racing outwards and a burst of condensation
      const pos = { x: v.x, y: v.y, z: v.z }, vel = { x: v.vx * 0.9, y: v.vy * 0.9, z: v.vz * 0.9 }, L = Math.max(v.width, v.bounds.maxY - v.bounds.minY, 3);
      FX.add({ kind: 'ring', b: v.body, ...pos, vx: vel.x, vy: vel.y, vz: vel.z, max: 0.7, size: L * 0.6, grow: L * 7, color: '#eef6ff', alpha: 0.9 });
      FX.puff(v.body, pos, vel, 22, '#f4f8ff');
      if (v.mach < 1) { if (!this.flags.fakeBoom) this.toast('Sound barrier broken! Allegedly.'); this.flags.fakeBoom = true; }
      else { if (!this.flags.machOne) this.toast('Sound barrier broken!', 'achievement'); this.flags.machOne = true; }
    }
    if (m < 0.97 || m >= 1) this.machWas = m;
  },

  // (the big update) the active craft destroyed with nobody at its controls: a knocked-out ground vehicle, a falling
  // hulk without its pilot, an aircraft shot down. The stick, the throttle and its parts do nothing
  inert(v) { return !!v && this.destroyed && (!!v.ko || (v.hulk != null && !v.control) || !!v.down); },
  // an engine (or cockpit) shot dead, kept aboard at 0: the damage model's (Death.partDead; no death.js, none is)
  partOut(p) { return typeof Death !== 'undefined' && Death.partDead(p); },
  setThrottle(t) {
    if (!this.active || this.inert(this.active)) return;
    this.active.throttle = clamp(t, 0, 1);
    this.updateThrottleDom();
  },

  physicsTick(h, list) {
    let lashed = null;
    for (const v of list.slice()) {
      if (v.dead) continue;
      if (v.lash) { (lashed || (lashed = [])).push(v); continue; } // [WP6] (lashed to a ship's deck: it rides her, after she has moved)
      if (v !== this.active && v.landed && v.restTime > 2 && !v.thrust) continue; // sleeping
      if (v.moored && v !== this.active) { Ship.drift(v, h, this); continue; } // (the ships update: moored, it bobs on the swell, no physics)
      v.physicsStep(h, this);
      this.checkSOI(v, this.time);
    }
    if (lashed) for (const v of lashed) if (!v.dead) Ship.lashStep(v, h, this); // [WP6]
    // other players' craft coast between snapshots, so rounds and missiles meet them where they are now
    if (this.mp) for (const v of this.vessels) if (v.remote && !v.wreck) { v.x += v.vx * h; v.y += v.vy * h; v.z += v.vz * h; }
    if (this.catapult) this.catapultStep(h);
    if (Combat.S.cv && typeof Carrier !== 'undefined') Carrier.step(h, this); // [C2] (a carrier's wires, after every craft has moved)
    this.arrestStep(h);
    Combat.step(h, this);
    this.time += h;
  },

  checkSOI(v, t) {
    const b = v.body;
    for (const c of b.children) {
      const cp = childRel(c, t);
      const dx = v.x - cp.x, dy = v.y - cp.y;
      if (dx * dx + dy * dy + v.z * v.z < c.soi * c.soi) {
        const cv = childRelVel(c, t);
        v.x = dx; v.y = dy; v.vx -= cv.x; v.vy -= cv.y; v.body = c;
        if (v === this.active) { this.toast(`Entered ${c.name}’s sphere of influence`); this.prediction = null; }
        return true;
      }
    }
    if (b.parent && v.radius() > b.soi) {
      const bp = childRel(b, t), bv = childRelVel(b, t);
      v.x += bp.x; v.y += bp.y; v.vx += bv.x; v.vy += bv.y; v.body = b.parent;
      if (v === this.active) { this.toast(`Left ${b.name}’s sphere of influence`); this.prediction = null; }
      return true;
    }
    return false;
  },

  railsTick(T) {
    const a = this.active;
    const t0 = this.time;
    const used = this.railsAdvance(a, T, true, t0);
    for (const v of this.vessels) {
      if (v === a || v.dead || v.remote || v.kin || v.wreck) continue; // (ground AI and wrecks stay where they are)
      const u = this.railsAdvance(v, used, false, t0);
      if (u < used - 1e-6 && !v.control) v.dead = true;
    }
    this.time = t0 + used;
  },

  // On-rails Kepler propagation with event detection (atmosphere/surface, SOI changes).
  railsAdvance(v, T, isActive, t0) {
    if ((v.landed || v.moored) && v.speed() < 0.2) return T;
    if (v.hydro && (v.afloat || v.landed)) return T; // (the ships update: afloat is no orbit: it waits where it is)
    v.av = v3();
    let done = 0;
    const put = (s) => { v.x = s.x; v.y = s.y; v.z = s.z; v.vx = s.vx; v.vy = s.vy; v.vz = s.vz; };
    for (let guard = 0; guard < 400 && done < T - 1e-9; guard++) {
      const body = v.body;
      const start = { x: v.x, y: v.y, z: v.z, vx: v.vx, vy: v.vy, vz: v.vz };
      const o = orbitOf(start, body.mu);
      const stateFn = (dtt) => {
        if (!o.degenerate) return stateAt(o, dtt);
        const s = { ...start };
        const n = Math.max(1, Math.ceil(dtt / 0.5));
        for (let i = 0; i < n; i++) gravityStep(s, body.mu, dtt / n);
        return s;
      };
      const minR = body.radius + body.warpAlt;
      const tBase = t0 + done;
      const event = (s, tt) => {
        const r = Math.hypot(s.x, s.y, s.z);
        if (r < minR) return 'low';
        if (body.parent && r > body.soi) return 'out';
        for (const c of body.children) {
          if (Math.abs(r - c.orbitRadius) > c.soi) continue;
          const cp = childRel(c, tBase + tt);
          if ((s.x - cp.x) ** 2 + (s.y - cp.y) ** 2 + s.z * s.z < c.soi * c.soi) return 'in';
        }
        return null;
      };
      const speed = Math.hypot(start.vx, start.vy, start.vz);
      let maxChunk = 120;
      for (const c of body.children) maxChunk = Math.min(maxChunk, (c.soi * 0.5) / (speed + c.orbitSpeed + 1));
      let elapsed = 0, hit = null;
      const remaining = T - done;
      while (elapsed < remaining - 1e-9) {
        const r = v.radius();
        const tdyn = Math.sqrt((r * r * r) / body.mu);
        const chunk = Math.min(remaining - elapsed, maxChunk, Math.max(0.5, tdyn * 0.04));
        const s = stateFn(elapsed + chunk);
        const ev = event(s, elapsed + chunk);
        if (ev) {
          let lo = elapsed, hi = elapsed + chunk;
          for (let i = 0; i < 40; i++) {
            const mid = (lo + hi) / 2;
            if (event(stateFn(mid), mid)) hi = mid; else lo = mid;
          }
          put(stateFn(hi));
          elapsed = hi; hit = ev;
          break;
        }
        put(s);
        elapsed += chunk;
      }
      done += elapsed;
      if (!hit) break;
      if (hit === 'low') {
        if (isActive) {
          this.warpIdx = 0;
          this.toast(body.atmoHeight ? `Entering ${body.name}’s atmosphere` : 'Approaching the surface');
        }
        return done;
      }
      this.checkSOI(v, t0 + done);
    }
    return done;
  },

  cleanup() {
    const a = this.active;
    const ap = this.absPos(a);
    this.vessels = this.vessels.filter((v) => {
      if (v.dead || !v.parts.length) return false;
      if (v === a || v.control || v.remote) return true;
      return this.dist(this.absPos(v), ap) < 150000;
    });
  },

  // ------------------------------------------------------------------ carriers
  // A catapult launch: the craft is held on the deck until LAUNCH, then the shuttle throws it along the
  // catapult track to `speed` (about 3 g) and lets go at the bow.
  armCatapult(v, P) {
    const F0 = surfaceFrame(v.x, v.y, v.z), c = Math.cos(P.yaw || 0), s = -Math.sin(P.yaw || 0);
    const dir = norm3(v3(F0.east.x * c + F0.north.x * s, F0.east.y * c + F0.north.y * s, F0.east.z * c + F0.north.z * s));
    const L = Math.max(30, P.catapult.length), sp = P.catapult.speed;
    this.catapult = { v, state: 'hold', x: v.x, y: v.y, z: v.z, q: quat(v.q.w, v.q.x, v.q.y, v.q.z), dir, length: L, speed: sp, a: (sp * sp) / (2 * L), s: 0, u: 0 };
  },
  launchCatapult() {
    const C = this.catapult;
    if (!C || C.state !== 'hold' || this.destroyed || C.v !== this.active) return;
    if (this.active.throttle < 0.5 || !this.active.parts.some((p) => p.def.thrust && p.active)) { // (the keys from the bindings, and the engine's own switch once it has been shut down)
      const a = this.stageAct(this.active);
      this.toast(a && a.act === 'engine' ? `Engine on (${Keys.k('engine')}) and throttle up first (${Keys.k('thrFull')})` : `Engines on and throttle up first (${Keys.k('stage')}, then ${Keys.k('thrFull')})`); return;
    }
    C.state = 'shot';
    if (C.ship && typeof Carrier !== 'undefined') Carrier.fired(this, C); // [C2] (a carrier's catapult: its cycle starts)
    if (!(C.ship && typeof Carrier !== 'undefined' && Sound.cat)) Sound.cat(0); // (the shuttle's slam and the steam; [C5] a carrier's is hers: Sound.cat, from Carrier.fired)
    haptic([40, 30, 90]);
    this.updateHUD(true);
  },
  catapultStep(h) {
    const C = this.catapult, v = this.active;
    if (C.ship) { if (typeof Carrier !== 'undefined') Carrier.catStep(this, C, h); return; } // [C2] (a carrier's catapult or ski jump: kinematic in her frame, carrier.js)
    if (C.state === 'done') return;
    if (v !== C.v || v.dead || !v.parts.length || this.destroyed) { C.state = 'done'; this.updateHUD(true); return; }
    if (C.state === 'shot') { C.u = Math.min(C.speed, C.u + C.a * h); C.s = Math.min(C.length, C.s + C.u * h); }
    const d = C.dir;
    v.x = C.x + d.x * C.s; v.y = C.y + d.y * C.s; v.z = C.z + d.z * C.s;
    v.vx = d.x * C.u; v.vy = d.y * C.u; v.vz = d.z * C.u;
    v.q = quat(C.q.w, C.q.x, C.q.y, C.q.z); v.av = v3();
    if (C.state === 'shot' && C.s >= C.length) { C.state = 'done'; v.landed = false; this.toast('Off the catapult: climb!'); this.updateHUD(true); }
  },
  // Landing on a deck: with the throttle back, the arrestor wires catch the plane and stop it in about 100 m.
  arrestStep(h) {
    const v = this.active;
    if (!v || v.kind !== 'plane' || !v.wheelsDown || v.body !== EARTH || (this.catapult && this.catapult.state !== 'done')) { if (v && !v.wheelsDown) this.wireCaught = false; return; }
    const L = v.surfaceSpot(), dk = Terrain.deckAt(v.body, L.a, L.z);
    if (dk !== dk || v.throttle > 0.35) return;
    const sp = Math.hypot(v.vx, v.vy, v.vz);
    if (sp < 2) return;
    const k = Math.max(0, 1 - (26 * h) / sp);
    v.vx *= k; v.vy *= k; v.vz *= k;
    if (!this.wireCaught && sp > 15) { this.wireCaught = true; this.toast('Wire caught!'); Sound.click(); haptic(30); }
  },

  award(flag) {
    if (this.flags[flag]) return;
    this.flags[flag] = true;
    // a milestone toasts and goes in the summary the first time ever (with a chime), and again only with repeatMs
    if (!hasOwn(MILESTONES, flag)) return;
    const first = !Achieved.has(flag);
    if (first) Achieved.add(flag);
    else if (!Settings.get('repeatMs')) return;
    (this.fresh || (this.fresh = {}))[flag] = true;
    this.toast(MILESTONES[flag], 'achievement');
    if (first) Sound.chime();
  },

  // A craft's height over the ground below, worked out once a frame: the milestones, engine dust, rotor wash,
  // the HUD and its hints all ask. (Moving or turning the craft, changing its shape or working its gear asks
  // the ground again.)
  groundAlt(v) {
    const m = v._gAlt || (v._gAlt = {}), q = v.q;
    if (m.n !== this.frameN || m.x !== v.x || m.y !== v.y || m.z !== v.z || m.qw !== q.w || m.qx !== q.x || m.qy !== q.y || m.qz !== q.z
      || m.com !== v.com || m.hull !== v.hull || m.wheels !== v.wheelPts || m.gear !== v.gearUp || m.body !== v.body) {
      m.n = this.frameN; m.x = v.x; m.y = v.y; m.z = v.z; m.qw = q.w; m.qx = q.x; m.qy = q.y; m.qz = q.z;
      m.com = v.com; m.hull = v.hull; m.wheels = v.wheelPts; m.gear = v.gearUp; m.body = v.body;
      m.h = v.groundAltitude();
    }
    return m.h;
  },

  checkMilestones() {
    const v = this.active;
    if (!v || !v.parts.length || this.destroyed) return;
    const b = v.body, alt = v.altitude(), sp = v.speed();
    const ap = this.absPos(v), ep = bodyPos(EARTH, this.time);
    this.stats.maxAlt = Math.max(this.stats.maxAlt, Math.hypot(ap.x - ep.x, ap.y - ep.y, ap.z) - EARTH.radius);
    this.stats.maxSpeed = Math.max(this.stats.maxSpeed, sp);
    const o = this.prediction && this.prediction[0] && this.prediction[0].body === b ? this.prediction[0].o : null;
    if (b === EARTH && alt > EARTH.padHeight + 60 && this.time > 1) this.award('liftoff');
    if (b === EARTH && alt > 1000) this.award('alt1k');
    if (b === EARTH && alt > EARTH.atmoHeight) this.award('space');
    if (b !== EARTH && !b.star) this.award(`soi:${b.id}`);
    if (b.star) { this.award('space'); if (alt < 3e6) this.award('sunDive'); if (o && !o.degenerate && o.e >= 1) this.award('escapeSun'); }
    if (o && !b.star && !o.degenerate && o.e < 1 && o.rp > b.radius + b.warpAlt && o.ra < b.soi) this.award(`orbit:${b.id}`);
    const settled = v.landed && v.contactTime > 1.5 && sp < 0.6 && v.control;
    if (settled && b !== EARTH && !b.star) this.award(`land:${b.id}`);
    // planes, cars and helicopters
    const dtm = Math.max(0, this.time - (this.lastCheck ?? this.time));
    this.lastCheck = this.time;
    if (b === EARTH && v.control) {
      const ga = this.groundAlt(v), vs = v.vSpeed();
      if (v.kind === 'plane') {
        if (!v.wheelsDown && !v.onFloats && ga > 10 && sp > 30) this.award('takeoff');
        if (alt > 8000 && v.lift > 0.3 * v.mass * G0) this.award('flyHigh');
        const east = -wrapAngle(Math.atan2(v.y, v.x) - EARTH.padAngle) * EARTH.radius, north = Math.asin(clamp(v.z / v.radius(), -1, 1)) * EARTH.radius;
        if (this.flags.takeoff && settled && east > EARTH.runway.from && east < EARTH.runway.to && Math.abs(north) < 40) this.award('runwayLanding');
      }
      if (v.mach >= 1 && alt < 15000 && v.parts.some((p) => p.def.air && p.firing > 0)) this.award('supersonic');
      if (v.kind === 'plane' && v.mach >= 2) this.award('mach2');
      if (v.kind === 'plane' && this.flags.takeoff && v.onFloats && v.splashed && settled) this.award('seaplane');
      if (v.kind === 'heli' && ga > 20 && Math.abs(vs) < 2 && sp < 5) {
        if (this.hoverSince == null) this.hoverSince = this.time;
        if (this.time - this.hoverSince >= 10) this.award('hover');
      } else this.hoverSince = null;
      if (isGround(v.kind) && v.wheelsDown && sp > 0.5) {
        this.driven += sp * dtm;
        if (this.driven > 1000) this.award('drive1k');
      }
      if (isSea(v.kind) && !v.landed && sp > 0.5) this.driven += sp * dtm; // (the ships update: how far she sailed, for the end screen)
    }
    if (settled) for (const p of v.parts) if (p.def.chute && p.deployed > 0 && !p.used) p.used = true; // canopy collapses
  },

  updatePrediction() {
    const v = this.active;
    if (!v || !v.parts.length) { this.prediction = null; return; }
    this.prediction = predictTrajectory(v.body, { x: v.x, y: v.y, z: v.z, vx: v.vx, vy: v.vy, vz: v.vz }, this.time, 4);
    this.approach = this.target ? closestApproach(this.prediction, this.target) : null;
    this.window = null;
    const t = this.target;
    if (t && t.parent && !v.landed) {
      const o = this.prediction[0].o;
      // phase angles only make sense for an orbit close to the planets' plane
      if (t.parent === v.body && !o.degenerate && o.e < 0.5 && o.incl < 0.35 && Math.sign(o.dir) === Math.sign(t.orbitDir)) {
        const r = v.radius();
        this.window = transferWindow(r, Math.atan2(v.y, v.x), Math.sqrt(v.body.mu / (r * r * r)), t, this.time);
      } else if (v.body.parent && t.parent === v.body.parent && t !== v.body) {
        const bp = childRel(v.body, this.time);
        this.window = transferWindow(v.body.orbitRadius, Math.atan2(bp.y, bp.x), v.body.n, t, this.time);
      }
    }
  },

  updateDvEstimate() {
    const v = this.active;
    if (!v || !v.parts.length || !v.control) { this.dvLeft = 0; return; }
    const remaining = [v.parts.filter((p) => p.def.thrust && p.active).map((p) => p.id), ...v.stages.slice(v.stageIdx)];
    this.dvLeft = estimateDeltaV(v.parts, v.adj, v.control.id, remaining, false).total;
  },

  emitParticles(dt) {
    if (dt <= 0) return;
    const rate = Settings.high ? 1 : 0.45;
    for (const v of this.vessels) {
      const rho = airDensity(v.body, v.altitude());
      for (const e of v.parts) {
        if (!e.firing) continue;
        if (e.def.air) { if (e.def.air.kind === 'rotor' && v === this.active) this.rotorWash(v, e, dt); continue; }
        const nz = nozzleOf(e.def), ax = partAxis(e), dir = v.axis(ax.x, ax.y, 0); // dir: the way the engine pushes
        if (rho > 0.01 || e.def.solid) {
          const smoky = e.def.solid ? 2.2 : e.def.plume === 'hydro' || e.def.plume === 'ion' || e.def.plume === 'nuclear' ? 0.35 : 1;
          e._emit = (e._emit || 0) + 22 * e.firing * Math.max(e.def.w, 1) * smoky * Math.min(1, rho * 2 + (e.def.solid ? 0.3 : 0)) * rate * dt;
          const zs = partZs(e); // (from the engine's own depth; a pair takes turns)
          while (e._emit >= 1) {
            e._emit -= 1;
            const np = partPt(e, 0, nz.y - e.def.w * 0.6), wp = v.toWorld(np.x, np.y, zs[(e._puff ^= 1) % zs.length]);
            const sp = 25 + Math.random() * 25, j = randDir(), js = Math.random() * 5;
            FX.add({ kind: 'smoke', b: v.body, x: wp.x, y: wp.y, z: wp.z,
              vx: v.vx - dir.x * sp + j.x * js, vy: v.vy - dir.y * sp + j.y * js, vz: v.vz - dir.z * sp + j.z * js,
              max: 2.2 + Math.random() * 2.6, size: Math.max(e.def.w, 1) * 0.7, grow: Math.max(e.def.w, 1) * 3.4, color: e.def.solid ? '#e9e6e0' : '#d9dde2', alpha: 0.34 });
          }
        }
        // ground interaction: dust or spray kicked up near the surface
        if (v === this.active && Settings.high) {
          const ga = this.groundAlt(v);
          if (ga < 40 && ga > -5 && e.firing > 0.2) {
            e._dust = (e._dust || 0) + 30 * e.firing * (1 - ga / 40) * dt;
            e._dust = this.groundDust(v, e._dust, 8, 18, 3, 1, 0.45);
          }
        }
      }
      // condensation streaks from the wingtips when pulling hard in moist low air: off each tip as the 3D model has it
      // (Parts3D.wingTip: swept, cranked, a swing wing's sweep, winglets; until the owner's report after PR #50 the part's
      // middle at 97% of the half span, a swept wing's streak metres ahead of its tip), each puff put back by the step
      // FX.update is about to move it (smoke's drag, 1.6/s) so it is drawn at the tip this frame, not a frame's flight ahead
      if (v.aircraft && v.mainWing && v.gForce > 3 && v.airspeed > 70 && rho > 0.3 && Settings.high && !v.wheelsDown) {
        const w = v.mainWing, half = w.def.wing.span / 2, k = clamp((v.gForce - 3) / 4, 0, 1), lead = 0.97 * Math.exp(-1.6 * dt) * dt;
        const tipOf = typeof Parts3D !== 'undefined' && Parts3D.wingTip;
        for (const s of [-1, 1]) {
          if (s === w.cut) continue; // (half the wing shot off: no tip there; before the dice, so a whole wing's draws are as ever)
          if (Math.random() > 0.35 + 0.6 * k) continue;
          const tp = tipOf ? tipOf(w, s) : null, wp = tp ? v.toWorld(tp.x, tp.y, tp.z) : v.toWorld(w.x, w.y, partZc(w) + s * half * 0.97);
          FX.add({ kind: 'smoke', b: v.body, x: wp.x - v.vx * lead, y: wp.y - v.vy * lead, z: wp.z - v.vz * lead, vx: v.vx * 0.97, vy: v.vy * 0.97, vz: v.vz * 0.97,
            max: 0.5 + 0.6 * k, size: 0.25, grow: 0.9, color: '#f4f8ff', alpha: 0.5 + 0.35 * k });
        }
      }
      // reentry plasma trail
      if (v.heatFlux > 4e7 && Settings.high) {
        const k = clamp((v.heatFlux - 4e7) / 1.5e8, 0, 1);
        if (Math.random() < 0.6 * k + 0.2) {
          const sp = v.speed() || 1;
          FX.add({ kind: 'plasma', b: v.body, x: v.x - (v.vx / sp) * 2, y: v.y - (v.vy / sp) * 2, z: v.z - (v.vz / sp) * 2, vx: v.vx * 0.85, vy: v.vy * 0.85, vz: v.vz * 0.85,
            max: 0.4 + Math.random() * 0.4, size: Math.max(v.width, 1.5) * 0.6, grow: Math.max(v.width, 1.5), color: '#ff9a4a', alpha: 0.5 * k });
        }
      }
      if (v.gear.length && v.wheelsDown && !v.splashed && !v.wreck) this.trackDust(v, dt);
      if (v.splashed && !v._splashFx) {
        v._splashFx = true;
        const L = v.surfaceSpot();
        FX.splash(v.body, { x: v.x, y: v.y, z: v.z }, Terrain.normalAt(v.body, L.a, L.z), 30);
        if (v === this.active && Sound.splash) Sound.splash(3, 0); // (a craft into the water: heard)
      }
      if (!v.splashed) v._splashFx = false;
      if (v.hydro && typeof Ship !== 'undefined') Ship.fx(v, dt, this); // [WP2] (the ships update: bow spray, funnel smoke, the screws' wash)
    }
  },

  // Dust or spray thrown sideways along the ground under a craft; returns the unspent fraction of `count`.
  groundDust(v, count, s0, s1, lift, size, alpha) {
    if (count < 1) return count;
    const b = v.body, L = v.surfaceSpot(), n = Terrain.normalAt(b, L.a, L.z), water = Terrain.waterAt(b, L.a, L.z);
    const base = b.radius + Terrain.surfaceAt(b, L.a, L.z), r = v.radius();
    const px = (v.x / r) * base, py = (v.y / r) * base, pz = (v.z / r) * base;
    const color = water ? '#eaf4ff' : clearZone(b, L.a) && Math.abs(L.z) < 300 ? '#c9ccd1' : b.colors.surface;
    while (count >= 1) {
      count -= 1;
      const d = randDir(), dn = dot3(d, n), l = Math.hypot(d.x - n.x * dn, d.y - n.y * dn, d.z - n.z * dn) || 1, s = s0 + Math.random() * s1;
      const tx = (d.x - n.x * dn) / l, ty = (d.y - n.y * dn) / l, tz = (d.z - n.z * dn) / l;
      FX.add({ kind: 'smoke', b, x: px, y: py, z: pz, vx: v.vx + tx * s + n.x * lift, vy: v.vy + ty * s + n.y * lift, vz: v.vz + tz * s + n.z * lift,
        max: 1.2 + Math.random() * 1.5, size: size, grow: 4.5 * size, color, alpha });
    }
    return count;
  },

  // Tracks and armoured wheels throw dust behind them over 4 m/s, more the faster (a third as much on low quality),
  // within 300 m of the camera, not on the paved runway or its road. The puffs build up and go out at most 10 times a
  // second a vehicle (each costs a few ground lookups), from each side's rear in turn.
  trackDust(v, dt) {
    const sp = v.speed(), f = this.viewVessel;
    if (sp < 4 || !f || f.body !== v.body || Math.hypot(v.x - f.x, v.y - f.y, v.z - f.z) > 300) return;
    v._dust = (v._dust || 0) + sp * 0.9 * (Settings.high ? 1 : 1 / 3) * dt;
    if ((v._dustT = (v._dustT || 0) - dt) > 0 || v._dust < 1) return;
    v._dustT = 0.1;
    const g = v.gear[(v._dsi = ((v._dsi || 0) + 1) % v.gear.length)], d = g.def;
    const fwd = qrot(v.q, v.pilot.F.x, v.pilot.F.y, v.pilot.F.z, this._dq || (this._dq = v3())), sg = fwd.x * v.vx + fwd.y * v.vy + fwd.z * v.vz < 0 ? 1 : -1; // (behind it, the way it goes)
    const wp = v.toWorld(g.x + sg * (d.w || 2) * 0.45, g.y - (d.h || 1) * 0.5, partZ(g)), b = v.body, L = Terrain.locate(b, wp.x, wp.y, wp.z, this._dl || (this._dl = {}));
    const e = -wrapAngle(L.a - EARTH.padAngle) * b.radius, n = Math.floor(v._dust);
    v._dust -= n;
    if (b === EARTH && Math.abs(L.z) < Terrain.trackHalf(e) + 2) return; // (paving)
    const nrm = Terrain.normalAt(b, L.a, L.z), base = b.radius + Terrain.surfaceAt(b, L.a, L.z), k = base / (L.r || 1);
    for (let i = 0; i < n; i++) {
      const r = randDir(), s = 1.5 + Math.random() * 2.5;
      FX.add({ kind: 'smoke', b, x: wp.x * k, y: wp.y * k, z: wp.z * k, vx: v.vx * 0.3 + r.x * s + nrm.x * 1.2, vy: v.vy * 0.3 + r.y * s + nrm.y * 1.2, vz: v.vz * 0.3 + r.z * s + nrm.z * 1.2,
        max: 1.6 + Math.random() * 1.6, size: 1.1, grow: 4.2, color: '#a39783', alpha: 0.32 });
    }
  },
  // Downwash from a helicopter rotor near the ground kicks up dust or spray.
  rotorWash(v, e, dt) {
    if (!Settings.high) return;
    const ga = this.groundAlt(v);
    if (ga > 15 || ga < -2 || e.firing < 0.2) return;
    e._dust = (e._dust || 0) + 26 * e.firing * (1 - ga / 15) * dt;
    e._dust = this.groundDust(v, e._dust, 6, 12, 1.5, 0.8, 0.4);
  },

  // ------------------------------------------------------------------ input
  bindDom() {
    const c = this.canvas;
    // every key through the one binding table (Keys, controls.js): its defaults are the keys the game always had
    addEventListener('keydown', (e) => {
      if (App.scene !== 'flight' || UI.modalOpen || Controls.editing) return;
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return; // typing in the chat
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
      this.keys.add(e.code);
      if (e.repeat) return;
      const K = (id) => Keys.is(e.code, id);
      if (this.impactCam && this.clearImpact()) return; // (a drone's impact view: any key ends it)
      if (!K('sight')) this._shiftTap = false; // (Shift+Tab: a modifier, not the sight)
      if (K('fire')) this.fireTap = true;
      if (K('drone')) { this.bayKey(); return; } // (the big update: launch a drone from a bay, or switch between it and its tank; [C2] a carrier's aircraft)
      if (this.groundAim && this.groundKey(e)) return; // (aiming a ground vehicle: its own keys first)
      if (this.flyAim && K('camera')) { this.flyLookStart(); return; } // (a plane in Aim: C held looks round)
      const kind = this.active && this.active.kind, sas = kind === 'plane' ? PLANE_SAS_KEYS : kind === 'drone' ? DRONE_KEYS : kind === 'ship' ? NO_SAS_KEYS : SAS_KEYS; // (a ship: her own helm keys, below; never a rocket's autopilot)
      for (const id in sas) if (K(id)) { this.setSas(sas[id]); return; }
      if (kind === 'ship' && this.shipKey(e)) return; // (the ships update: flank, stop, heading hold, CIWS, damage control, the bridge view)
      if (kind === 'drone' && this.droneKey(e)) return; // (a drone's Home, Land, view and thermal)
      if (e.code === 'Escape') this.openMenu(); // (Esc always: not a binding)
      else if (K('stage')) this.stageBtn(); // (what the stage box says: a rocket's stage() as ever; a plane's START ENGINE, RELEASE..., then its engine's switch)
      else if (K('engine')) this.engine(); // (engine off and on: any craft but a drone with engines a stage has lit)
      else if (K('map')) this.toggleMap();
      else if (K('mapView')) { if (this.mapMode) this.setMapView(GlobeView.active ? 'system' : 'globe'); }
      else if (K('warpDown')) this.setWarp(this.warpIdx - 1);
      else if (K('warpUp')) this.setWarp(this.warpIdx + 1);
      else if (K('thrFull')) this.setThrottle(1);
      else if (K('thrCut')) this.setThrottle(0);
      else if (K('prevCraft') || K('nextCraft')) this.cycleVessel(K('nextCraft') ? 1 : -1);
      else if (K('weapon')) { Combat.cycle(this, e.shiftKey ? -1 : 1); this.updateHUD(true); }
      else if (K('menu')) this.openMenu();
      else if (K('recover')) { if (this.canRecover()) this.recover(); else if (this.active && this.active.drone && !this.active.drone.dead && !this.mp) this.toast('Bring the drone home first'); }
      else if (K('camera')) { if (App.use3D()) Render3D.resetCamera(); }
      else if (K('flaps')) this.cycleFlaps();
      else if (K('gear')) this.toggleGear();
      else if (K('cm')) this.countermeasures();
      else if (K('radarNext')) { if (typeof Radar !== 'undefined') Radar.next(this, e.shiftKey ? -1 : 1); } // (I, Shift+I back: no-ops without a radar or a target)
      else if (K('radarPower')) { if (typeof Radar !== 'undefined') { Radar.toggle(this); this.updateHUD(true); } } // (O: the radar off, silent, or on)
      else if (K('catapult')) this.launchCatapult();
    });
    addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      if (Keys.is(e.code, 'camera') && this.freeLook) this.endFreeLook();
      if (Keys.is(e.code, 'camera') && this.flyLook) this.flyLookEnd();
      if (Keys.is(e.code, 'camera') && this.gimLook != null) { if (performance.now() - this.gimLook < 250) this.gimbalReset(); this.gimLook = null; } // (a drone's gimbal: a tap of C centres it)
      // Shift (a modifier bound to the sight) on its own toggles the gunner's sight, on its way up (with a key pressed
      // meanwhile it was a modifier)
      if (Keys.is(e.code, 'sight') && Keys.mod(e.code) && this._shiftTap) { this._shiftTap = false; if (App.scene === 'flight' && this.groundAim && !UI.modalOpen) this.setSight(!this.sight); }
    });
    addEventListener('blur', () => {
      this.keys.clear(); Object.assign(this.stick, { v: 0, h: 0, r: 0 }); this.stickAim.x = this.stickAim.y = 0; this.touchBrake = false; this.touchFire = false;
      this.mouseFire = false; this.touchMG = false; this._shiftTap = this._capBtn = false; if (this.sightHold) { this.sightHold = false; this.setSight(false); }
      if (this.freeLook) { this.freeLook = false; this.aimYaw = this.freeYaw; this.aimPitch = this.freePitch; } // (C let go in another window: back to the guns' aim)
      this.flyLook = null; this.flyLookBack = false; // (and a plane's view back on its circle)
      this.gimLook = null; this.droneLift = 0; // (a drone's climb lever springs back)
    });
    document.addEventListener('visibilitychange', () => { if (this.running) this.syncAwake(); });
    // pointer lock (aim mode, a mouse): the game's own release says nothing; one the player makes (Esc) opens the menu
    document.addEventListener('pointerlockchange', () => {
      const on = document.pointerLockElement === this.canvas;
      if (on) { this._locked = true; return; }
      const own = this._ownUnlock;
      this._locked = false; this._ownUnlock = false; this.mouseFire = false;
      if (this.sightHold) { this.sightHold = false; this.setSight(false); }
      if (!own && App.scene === 'flight' && this.running && !(performance.now() - (this.menuAt || -1e9) < 400)) { this.openMenu(); this.escAt = performance.now(); }
    });
    // (and if the Esc that let the lock go comes to the page after it, as a key, it doesn't close the menu it opened: this
    // runs before the dialogs' own Escape handler, main.js's, which is added later)
    addEventListener('keydown', (e) => {
      if (e.code === 'Escape' && performance.now() - (this.escAt || -1e9) < 400) { this.escAt = 0; e.preventDefault(); e.stopImmediatePropagation(); }
    }, true);

    c.addEventListener('wheel', (e) => {
      if (App.scene !== 'flight') return;
      e.preventDefault();
      if (this.groundAim && !this.mapMode && GHUD.wheel(this, e)) return; // (the sight's zoom steps, or its range ladder)
      if (!this.mapMode && this.gimbalOn()) { this._gw = (this._gw || 0) + e.deltaY; if (Math.abs(this._gw) >= 60) { this.gimbalZoom(this._gw < 0 ? 1 : -1); this._gw = 0; } return; } // (a drone's gimbal: 1×, 4×, 12×)
      this.zoomBy(Math.exp(-e.deltaY * 0.0015), e.clientX, e.clientY);
    }, { passive: false });

    c.addEventListener('pointerdown', (e) => {
      if (App.scene !== 'flight') return;
      if (this.impactCam && this.clearImpact()) return; // (a drone's impact view: a tap ends it)
      // aiming with a mouse: the first click captures it (and doesn't fire); captured, the buttons fire (left) and hold the
      // sight (right); without the capture (refused, or none on this device) a left drag aims and the right button holds
      // the sight; nothing orbits
      if (this.mouseAim() && e.pointerType === 'mouse' && !this.mapMode) {
        if (this._locked) { this.mouseButtons(e.buttons); return; }
        if (e.button === 2) { this.mouseButtons(2); return; }
        if (e.button !== 0) return;
        if (c.requestPointerLock && !this.destroyed) { this._capBtn = true; try { const r = c.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch (err) { /* not here */ } }
      }
      try { c.setPointerCapture(e.pointerId); } catch (err) { /* (a pointer lock still letting go, just after aim mode ended) */ }
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now() });
      if (this.pointers.size === 2) this.pinch = this.pinchInfo();
      if (this.groundAim) GHUD.press(this, e, this.pointers.size === 1); // (a long press on an enemy's tag spots it)
    });
    c.addEventListener('contextmenu', (e) => { if (this.mouseAim() || this.gimbalOn()) e.preventDefault(); }); // (the right button holds the sight, or turns a drone's gimbal)
    c.addEventListener('pointermove', (e) => {
      if (App.scene !== 'flight') return;
      if (this._locked && this.mouseAim() && e.pointerType === 'mouse') { // (captured: the mouse's own movement aims; clientX/Y stand still)
        this.mouseButtons(e.buttons);
        this.aimBy(e.movementX || 0, e.movementY || 0, 0.0022 * (Settings.get('aimSens') || 1));
        return;
      }
      if (this.mouseAim() && e.pointerType === 'mouse') { // (a second button comes as a move: the left onto a held right starts a drag)
        this.mouseButtons(e.buttons);
        if (e.buttons & 1 && !this.pointers.has(e.pointerId) && !this.mapMode) { try { c.setPointerCapture(e.pointerId); } catch (err) { /* gone */ } this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now() }); return; }
      }
      // a drone's gimbal camera, with a mouse: C held, or the right button, turns it (no button needed for C)
      if (e.pointerType === 'mouse' && !this.mapMode && this.gimbalOn() && (this.gimLook != null || e.buttons & 2)) { this.gimbalBy(e.movementX || 0, e.movementY || 0, 0.003); return; }
      const p = this.pointers.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      if (this.pointers.size === 2 && this.pinch) {
        const now = this.pinchInfo();
        this.zoomBy(now.d / this.pinch.d, now.cx, now.cy);
        if (this.mapMode) this.mapPan(now.cx - this.pinch.cx, now.cy - this.pinch.cy);
        this.pinch = now;
      } else if (this.pointers.size === 1 && this.mapMode) this.mapPan(dx, dy);
      else if (this.pointers.size === 1 && this.flyAim && e.pointerType !== 'mouse') this.flyLookDrag(dx, dy); // (a plane in Aim, a finger: look round; only the stick moves the circle)
      else if (this.pointers.size === 1 && this.fpv) { if (this.gimbalOn()) this.gimbalBy(dx, dy); } // (a drone's FPV: a drag turns a gimbal camera, else nothing)
      else if (this.pointers.size === 1 && this.mouseAim()) { this.aimBy(dx, dy, (e.pointerType === 'mouse' ? 0.0035 : 0.006) * (Settings.get('aimSens') || 1)); if (this.groundAim) GHUD.dragged(p, e); }
      else if (this.pointers.size === 1 && App.use3D()) Render3D.orbitBy(dx, dy);
    });
    c.addEventListener('dblclick', () => { if (App.scene === 'flight' && !this.mapMode && App.use3D() && !this.mouseAim()) { if (this.fpv) this.gimbalReset(); else Render3D.resetCamera(); } });
    const up = (e) => {
      if (App.scene !== 'flight') return;
      // (captured: no tap, no drag; the click that asked for the capture may end after it came, and goes from the list)
      if (this.mouseAim() && e.pointerType === 'mouse') { this.mouseButtons(e.buttons); if (this._locked) { this.pointers.delete(e.pointerId); this.pinch = null; return; } }
      if (this.groundAim) GHUD.press(this, e, false);
      const p = this.pointers.get(e.pointerId);
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) this.pinch = null;
      if (this.flyAim && e.pointerType !== 'mouse' && !this.pointers.size) this.flyLookRelease(); // (the view glides back onto the circle)
      if (!p || e.type === 'pointercancel') return;
      const moved = Math.hypot(e.clientX - p.sx, e.clientY - p.sy);
      if (this.fpv && moved < 10 && this.pointers.size === 0 && Drone.tap(this, e.clientX, e.clientY, performance.now() - p.t)) return; // (a drone's ZOOM pill: a tap steps the zoom, a long press is thermal)
      if (!(moved < 10 && performance.now() - p.t < 450 && this.pointers.size === 0)) return;
      // a plane in Aim, a finger: a double tap puts the circle on the nose (a single tap waits to see it isn't one)
      if (this.flyAim && e.pointerType !== 'mouse') {
        const now = performance.now(), L = this._tap1;
        clearTimeout(this._tapT);
        if (L && now - L.t < 330 && Math.hypot(e.clientX - L.x, e.clientY - L.y) < 40) {
          this._tap1 = null;
          if (this.active) { this.flyAlong(this.active, true); this.flyLook = null; this.flyLookBack = false; haptic(12); }
          return;
        }
        const x = e.clientX, y = e.clientY;
        this._tap1 = { t: now, x, y };
        this._tapT = setTimeout(() => { this._tap1 = null; if (App.scene === 'flight' && this.running && !Controls.editing) this.tapAt(x, y); }, 330);
        return;
      }
      if (this.fpv && e.pointerType !== 'mouse') { // (a drone's FPV, a finger: a double tap centres the gimbal; a tap on the OSD's ZOOM pill steps it)
        const now = performance.now(), L = this._ftap;
        this._ftap = { t: now, x: e.clientX, y: e.clientY };
        if (L && now - L.t < 330 && Math.hypot(e.clientX - L.x, e.clientY - L.y) < 40) { this._ftap = null; this.gimbalReset(); haptic(12); return; }
      }
      this.tapAt(e.clientX, e.clientY);
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('lostpointercapture', () => { if (!this._locked) { this.mouseFire = false; if (this.sightHold) this.mouseButtons(0); } });

    const hold = (btn, val) => {
      const on = (e) => { e.preventDefault(); btn.setPointerCapture && btn.setPointerCapture(e.pointerId); this.stick.r = val; btn.classList.add('held'); };
      const off = () => { if (this.stick.r === val) this.stick.r = 0; btn.classList.remove('held'); };
      btn.addEventListener('pointerdown', on);
      btn.addEventListener('pointerup', off);
      btn.addEventListener('pointercancel', off);
      btn.addEventListener('lostpointercapture', off);
      btn.addEventListener('contextmenu', (e) => e.preventDefault());
    };
    hold($('#rot-left'), -1);
    hold($('#rot-right'), 1);
    // the flight stick: the floating stick in its zone (controls.js, Controls.bindStick): up is W (nose down, drive
    // forward), right is D; a plane in Aim: it moves the circle
    const brake = $('#btn-brake');
    const brakeOff = () => { this.touchBrake = false; brake.classList.remove('held'); };
    brake.addEventListener('pointerdown', (e) => { e.preventDefault(); brake.setPointerCapture && brake.setPointerCapture(e.pointerId); this.touchBrake = true; brake.classList.add('held'); });
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) brake.addEventListener(ev, brakeOff);
    brake.addEventListener('contextmenu', (e) => e.preventDefault());
    // weapons: hold FIRE, tap the chip to change weapon
    const fire = $('#btn-fire');
    const fireOff = () => { this.touchFire = false; this.fireAt = null; fire.classList.remove('held'); };
    fire.addEventListener('pointerdown', (e) => { e.preventDefault(); fire.setPointerCapture && fire.setPointerCapture(e.pointerId); this.touchFire = true; this.fireTap = true; this.fireAt = { x: e.clientX, y: e.clientY }; fire.classList.add('held'); haptic(10); });
    // aiming a ground vehicle: one thumb fires and aims, sliding on FIRE (a plane in Aim: FIRE only fires, the stick aims)
    fire.addEventListener('pointermove', (e) => {
      const p = this.fireAt;
      if (!p || !this.groundAim) return;
      this.aimBy(e.clientX - p.x, e.clientY - p.y, e.pointerType === 'mouse' ? 0.0035 : 0.006);
      p.x = e.clientX; p.y = e.clientY;
    });
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) fire.addEventListener(ev, fireOff);
    fire.addEventListener('contextmenu', (e) => e.preventDefault());
    $('#btn-weapon').addEventListener('click', () => { Combat.cycle(this); this.updateHUD(true); });
    $('#btn-cm').addEventListener('click', () => this.countermeasures());
    // the RDR pill: a tap picks the next target, a hold (0.6 s, its ring filling) switches the radar on or off
    // (the hold is timed by the touches' own time stamps, and the timer's switch waits for any lift already queued, so a
    // busy frame never turns a tap into a hold or a hold into a tap)
    const rdr = $('#btn-radar');
    let rdrT = null, rdrAt = 0, rdrDown = false;
    const rdrOff = () => { clearTimeout(rdrT); rdrT = null; rdrDown = false; rdr.classList.remove('holding'); };
    const rdrPower = () => { rdrOff(); if (typeof Radar !== 'undefined') Radar.toggle(this); haptic(20); this.updateHUD(true); };
    rdr.addEventListener('pointerdown', (e) => {
      e.preventDefault(); rdr.setPointerCapture && rdr.setPointerCapture(e.pointerId);
      rdrOff(); rdrDown = true; rdrAt = e.timeStamp; rdr.classList.add('holding');
      rdrT = setTimeout(() => { rdrT = setTimeout(() => { if (rdrDown) rdrPower(); }, 0); }, 600);
    });
    rdr.addEventListener('pointerup', (e) => {
      if (!rdrDown) return; // (held: already switched)
      const held = e.timeStamp - rdrAt >= 600;
      if (held) { rdrPower(); return; }
      rdrOff();
      if (typeof Radar !== 'undefined') { Radar.next(this, 1); haptic(10); }
    });
    for (const ev of ['pointercancel', 'lostpointercapture']) rdr.addEventListener(ev, rdrOff);
    rdr.addEventListener('contextmenu', (e) => e.preventDefault());
    $('#btn-catapult').addEventListener('click', () => this.launchCatapult());
    $('#btn-stage').addEventListener('click', () => this.stageBtn());
    $('#btn-flaps').addEventListener('click', () => this.cycleFlaps());
    $('#btn-gear').addEventListener('click', () => this.toggleGear());
    $('#btn-map').addEventListener('click', () => { if (this.groundAim && !this.mapMode) GHUD.tactical(!GHUD.tacOpen); else this.toggleMap(); }); // (a ground vehicle's MAP is the tactical map, as M is; the globe is a button on it)
    $('#btn-menu').addEventListener('click', () => this.openMenu());
    $('#flight-alert').addEventListener('click', () => { if (this.destroyed && this.endPending) this.endNow(); }); // (the strip: the end screen now)
    $('#btn-recover').addEventListener('click', () => this.recover());
    $('#warp-up').addEventListener('click', () => this.setWarp(this.warpIdx + 1));
    $('#warp-down').addEventListener('click', () => this.setWarp(this.warpIdx - 1));
    $('#warp-label').addEventListener('click', () => this.setWarp(0));
    $('#btn-tmax').addEventListener('click', () => { const v = this.active; if (this.helmOf(v)) this.setTel(v, 4); else if (!this.droneLevel(v)) this.setThrottle(1); }); // (a ship's FLANK)
    $('#btn-tcut').addEventListener('click', () => { const v = this.active; if (this.helmOf(v)) this.setTel(v, 0); else if (!this.droneLevel(v)) this.setThrottle(0); }); // (and STOP)
    // (the big update) a Level multirotor's ▲ and ▼: held, the lever up or down; let go, it springs back to hold
    for (const [id, z] of [['#btn-tmax', 1], ['#btn-tcut', -1]]) {
      const b = $(id), off = () => { if (this.droneHeld === b) { this.droneHeld = null; this.droneLift = 0; } b.classList.remove('held'); };
      b.addEventListener('pointerdown', (e) => { if (!this.droneLevel(this.active)) return; e.preventDefault(); b.setPointerCapture && b.setPointerCapture(e.pointerId); this.droneHeld = b; this.droneLift = z; b.classList.add('held'); });
      for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(ev, off);
    }
    $('#btn-drone').addEventListener('click', () => { this.bayKey(); this.updateHUD(true); });
    $('#btn-ship').addEventListener('click', () => { this.bayKey(); this.updateHUD(true); }); // [C2] (a carrier's plane: back to her)
    document.querySelectorAll('#sas-bar [data-dact]').forEach((b) => b.addEventListener('click', () => {
      const v = this.active, a = b.dataset.dact;
      if (!v || v.kind !== 'drone') return;
      if (a === 'view') this.setFpv(!this.fpv);
      else if (a === 'back') Drone.key(this);
      else if (this.inert(v)) return;
      else if (a === 'home') Drone.home(this, v);
      else if (a === 'land') Drone.land(this, v);
      else if (a === 'lock') Drone.lockOn(this, v);
    }));
    $('#btn-center').addEventListener('click', () => { if (GlobeView.active) GlobeView.center(); else { MapView.focusVessel(); MapView.fit(this); MapView.focusVessel(); } });
    $('#btn-mapview').addEventListener('click', () => this.setMapView(GlobeView.active ? 'system' : 'globe'));
    document.querySelectorAll('[data-sas]').forEach((b) => b.addEventListener('click', () => this.setSas(b.dataset.sas)));
    const track = $('#throttle-track');
    // (the big update) a Level multirotor's climb lever: above the middle climbs, below descends, the middle (±5%) holds;
    // let go and it springs back to the middle
    const setFromY = (e) => {
      const r = track.getBoundingClientRect(), y = (e.clientY - r.top) / r.height;
      if (this.droneLevel(this.active)) { const z = clamp((0.5 - y) * 2.2, -1, 1); this.droneLift = Math.abs(0.5 - y) <= 0.05 ? 0 : z; return; }
      if (this.helmOf(this.active)) { this.setTel(this.active, Math.round(clamp(1 - y, 0, 1) * 7) - 3, true); return; } // (the ships update: a ship's telegraph lever, eight detents, Flank at the top)
      this.setThrottle(1 - y);
    };
    const trackOff = () => { this.dragThrottle = false; this.droneLift = 0; };
    track.addEventListener('pointerdown', (e) => { track.setPointerCapture(e.pointerId); setFromY(e); this.dragThrottle = true; });
    track.addEventListener('pointermove', (e) => { if (this.dragThrottle) setFromY(e); });
    track.addEventListener('pointerup', trackOff);
    track.addEventListener('pointercancel', trackOff);
    GHUD.bind(); // (the ground controls: sight, MG, lock, the ammo chips, aiming by sliding on FIRE)
  },
  // the mouse's buttons in aim mode (e.buttons: 1 left, 2 right): captured, the left fires (a press shorter than a frame,
  // a touchpad's tap, still fires once: fireTap); the right holds the sight. The press that asked for the capture isn't a
  // trigger, even when the capture comes while it is still held and the mouse moves.
  mouseButtons(b) {
    if (this._capBtn) { if (b & 1) b &= ~1; else this._capBtn = false; }
    if (b & 1) this._shiftTap = false; // (Shift held for a click: a modifier, not the sight)
    if (this._locked) { const l = !!(b & 1); if (l && !this.mouseFire) this.fireTap = true; this.mouseFire = l; }
    const r = !!(b & 2);
    if (r && !this.sightHold && !this.sight) { this.sightHold = true; this.setSight(true); }
    else if (!r && this.sightHold) { this.sightHold = false; this.setSight(false); }
  },
  // A ground vehicle's own keys while aiming (§8.4); true when the key was one of them
  groundKey(e) {
    const v = this.active, k = e.code, K = (id) => Keys.is(k, id);
    if (!v) return false;
    for (let i = 0; i < 4; i++) if (K(`shell${i + 1}`)) { if (Aim.select(v, i, this)) { Sound.click(); this.updateHUD(true); } return true; } // shells (twice: unload, reload with it now)
    if (K('mg')) return true; // (held: the machine guns; the Stage button still stages)
    if (K('sight') && !(K('thrUp') && this.thrusty(v))) { // (with thrust parts aboard, a key that is the throttle's stays the throttle)
      if (Keys.mod(k)) this._shiftTap = true; else this.setSight(!this.sight); // (a modifier: on the keyup, unless it was one)
      return true;
    }
    if ((K('zeroUp') || K('zeroDown')) && Aim.realistic()) { e.preventDefault(); GHUD.zeroStep(this, K('zeroUp')); this.updateHUD(true); return true; } // (Realistic: the sight's range; [WP9] GHUD.zeroStep: to 20 km in 500 m steps past 3 km on a ship)
    if (K('lock')) { const on = Aim.lockKey(v); if (Aim.kit(v).track) { this.toast(on ? 'Radar: looking for a lock' : 'Radar lock off'); this.updateHUD(true); } return true; }
    if (K('spot')) { GHUD.spot(this); return true; }
    if (K('tacMap')) { GHUD.tactical(!GHUD.tacOpen); return true; }
    if (k === 'Escape') { if (!GHUD.tacOpen) return false; GHUD.tactical(false); return true; } // (Esc shuts the tactical map first)
    if (K('zero')) { GHUD.zeroKey(this); return true; } // (Realistic aim: the sight set to the rangefinder's range, or the commander's reading; R stays Recover)
    if (K('camera')) { this.freeLook = true; this.freeAt = performance.now(); this.freeYaw = this.aimYaw; this.freePitch = this.aimPitch; return true; }
    return false;
  },
  // C let go: after a look round (held), the view comes back to where the guns aim; a tap aims straight ahead
  endFreeLook() {
    this.freeLook = false;
    if (performance.now() - (this.freeAt || 0) < 250 && this.active) this.aimAlong(this.active);
    else { this.aimYaw = this.freeYaw; this.aimPitch = this.freePitch; }
  },

  countermeasures() {
    if (this.destroyed || !this.active) return;
    if (Combat.countermeasures(this.active, this)) this.updateHUD(true);
  },

  // U (the drone key) and the DRONE, FLY and SHIP buttons: a carrier's (a flight deck aboard, or her plane flown) or a
  // drone bay's ([C2] the kind decides, carrier.js or drone.js)
  bayKey() {
    const A = this.active;
    if (A && ((A.carrier && A.kind !== 'drone') || (A.sh && A.sh.cv)) && typeof Carrier !== 'undefined') return Carrier.key(this);
    if (typeof Drone !== 'undefined') return Drone.key(this);
    return false;
  },

  cycleVessel(dir) {
    if (this.active && this.active.carrier && !this.destroyed) { this.bayKey(); return; } // (a bay's drone: back to its tank, or dock; [C2] a carrier's plane: back to her)
    if (this.mp && (this.destroyed || this.mp.mode === 'pvp')) return; // (spectating: mpui.js)
    const list = this.vessels.filter((v) => v.control && !v.dead && !v.ai && !v.remote && !v.carrier); // (a bay's drone is U's)
    if (list.length < 2) { this.toast('No other vessels to switch to'); return; }
    const i = list.indexOf(this.active);
    this.switchTo(list[(i + dir + list.length) % list.length]);
  },

  pinchInfo() {
    const [a, b] = [...this.pointers.values()];
    return { d: Math.max(10, Math.hypot(a.x - b.x, a.y - b.y)), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
  },

  zoomBy(f, cx, cy) {
    if (!this.mapMode && this.gimbalOn()) { // (a pinch on a drone's gimbal camera steps its zoom)
      this.gim.pz *= f;
      if (this.gim.pz > 1.35 || this.gim.pz < 0.74) { this.gimbalZoom(this.gim.pz > 1 ? 1 : -1); this.gim.pz = 1; }
      return;
    }
    if (this.groundAim && this.sight && !this.mapMode) { // (a pinch in the sight steps its zoom: 3 and 6 on touch)
      this._pz = (this._pz || 1) * f;
      if (this._pz > 1.35 || this._pz < 0.74) { this.setSight(true, this._pz > 1 ? 6 : 3); this._pz = 1; }
      return;
    }
    if (this.mapMode) { if (GlobeView.active) GlobeView.zoom(f); else MapView.zoom(f, cx, cy); return; }
    // (the aim camera stands 7-30 m back, render3d.js: the scale kept to that, so no notch is lost past either end)
    const k = this.groundAim ? ((typeof App !== 'undefined' && App.H) || innerHeight) / 2 / Math.tan((25 * Math.PI) / 180) : 0;
    const sea = this.groundAim && this.active && isSea(this.active.kind) && typeof Ship !== 'undefined', far = sea ? Ship.aimFar(this.active) : 30; // ([WP12] a ship's aim camera reaches back by her length: render3d aimDist)
    const s0 = sea ? Math.max(this.scale, k / far) : this.scale; // ([WP12] from where her aim camera stands: on a phone her follow camera's farther stand, Ship.chaseFar, would lose the first notch in)
    this.scale = this.groundAim ? clamp(s0 * f, k / far, Math.min(80, k / 7)) : clamp(this.scale * f, 0.00005, this.active && this.active.kind === 'drone' ? DRONE.LAUNCH.ZOOM : 80);
    if (sea && s0 * f < k / far) this.scale = Math.min(k / far, this.naturalScale(this.active)); // ([WP12] out past her reach: back to her follow camera's own stand, so on a phone in portrait the camera her loss eases into still frames her whole)
  },

  toggleMap() {
    this.mapMode = !this.mapMode;
    if (this.mapMode) { this.updatePrediction(); MapView.fit(this); GlobeView.open(this); }
    $('#btn-map').classList.toggle('on', this.mapMode);
    document.body.classList.toggle('mapping', this.mapMode); // (the map keeps the HUD's blur: style.css)
    Controls.measureStick(); // (the stick's zone: just the ring on the map, so a drag elsewhere pans it)
    $('#map-legend').hidden = !this.mapMode;
    $('#btn-center').hidden = !this.mapMode;
    this.syncMapView();
  },
  // The map has two views: the globe of the planet you're at (3D) and the whole solar system (flat).
  setMapView(m) {
    GlobeView.setMode(m, this);
    this.syncMapView();
  },
  syncMapView() {
    const globe = this.mapMode && GlobeView.active && App.use3D();
    if (this.mapMode && GlobeView.active && !App.use3D()) GlobeView.mode = 'system'; // the globe needs WebGL
    $('#btn-mapview').hidden = !this.mapMode || !App.use3D();
    $('#btn-mapview').textContent = globe ? 'System' : 'Globe';
    $('#map-legend').classList.toggle('globe', globe);
  },
  mapPan(dx, dy) { if (GlobeView.active) GlobeView.drag(dx, dy); else MapView.pan(dx, dy); },

  tapAt(cx, cy) {
    const v = this.active;
    if (!v || !v.parts.length) return;
    if (this.mapMode) {
      if (GlobeView.active) return;
      const hit = MapView.hit(this, cx, cy);
      if (!hit) return;
      if (hit.vessel) { this.switchTo(hit.vessel); return; }
      const b = hit.body;
      if (b === this.target) { this.setTarget(null); return; }
      MapView.focusBody(b, this);
      if (b !== v.body) this.setTarget(b);
      return;
    }
    if (this.destroyed) { if (this.mp && !this.mp.solo && MP.pvp) MPUI.spectate(1); return; } // (shot down: a tap watches the next player)
    if (!this.groundAim && typeof Radar !== 'undefined' && Radar.tap(this, cx, cy)) return; // (a tap on the radar scope or a target's marker picks a target)
    if (App.use3D()) {
      const hit = Render3D.pickPart(cx, cy);
      if (!hit || !hit.part) return;
      if (hit.vessel && hit.vessel !== v) { if (hit.vessel.control) this.switchTo(hit.vessel); return; }
      if (this.groundAim) return; // (aiming: a tap is an aim, not a part; under pointer lock no tap comes at all)
      this.usePart(v, hit.part);
      return;
    }
    const W = innerWidth, H = innerHeight;
    const dx = (cx - W / 2) / this.scale, dy = -(cy - H / 2) / this.scale;
    const c = Math.cos(-this.viewRot), s = Math.sin(-this.viewRot);
    const wx = c * dx - s * dy, wy = s * dx + c * dy;
    const pad = Math.max(0.25, 14 / this.scale);
    for (const ves of [v, ...this.vessels.filter((x) => x !== v)]) {
      const bp = bodyPos(ves.body, this.time);
      const lp = ves.toLocal(this.camAbs.x + wx - bp.x, this.camAbs.y + wy - bp.y, ves.z);
      const p = ves.hitTest(lp.x, lp.y, pad);
      if (!p) continue;
      if (ves !== v) { if (ves.control) this.switchTo(ves); return; }
      this.usePart(v, p);
      return;
    }
  },

  usePart(v, p) {
    if (v.down || this.inert(v)) return; // (a hulk shot down: nobody aboard to work its parts)
    if (p.def.thrust && this.partOut(p)) { this.toast(`${p.def.name} is out`); return; } // (an engine shot dead won't relight)
    if (v.activatePart(p, this)) {
      this.flash = { id: p.id, t: performance.now() };
      Sound.click();
      this.updateDvEstimate();
      this.updateHUD(true);
    }
  },

  // ------------------------------------------------------------------ HUD
  updateThrottleDom() {
    if (this._bodyShip && this.helmOf(this.active)) { this.telDom(this.active); return; } // (the ships update: the telegraph lever, while body.ship is on)
    const v = this.active, t = v ? v.throttle : 0;
    $('#throttle-fill').style.height = `${t * 100}%`;
    // (the big update) a Level multirotor's lever: the motors' output as the fill, and what the lever asks: ▲ climbing at,
    // HOLD the height it holds over the ground, ▼ descending at
    const txt = v && v.kind === 'drone' && Flight.droneLevel(v) ? Drone.leverText(v) : `${Math.round(t * 100)}%`, L = $('#throttle-label');
    if (L.textContent !== txt) L.textContent = txt;
  },

  hint() {
    const v = this.active;
    if (!v || this.destroyed) return '';
    if (v.righting && v.gear && v.gear.length) return 'Righting…'; // (the helping hand rolling a ground vehicle back onto its tracks: said even with hints off)
    if (!Settings.get('hints')) return '';
    const b = v.body;
    const o = this.prediction && this.prediction[0] && this.prediction[0].o;
    const alt = v.altitude();
    if (v.kind !== 'rocket' && b === EARTH) return this.vehicleHint(v);
    if (b === EARTH) {
      const T = Controls.touch, k = (id) => Keys.k(id);
      if (v.stageIdx === 0 && v.landed && this.time < 20) return `Tap STAGE (${k('stage')}) to light the engines.`;
      const lean = Math.PI / 2 - v.attitude().pitch;
      if (!this.flags.space && alt < 2500 && v.thrust > 0) return 'Climb straight up for now.';
      if (!this.flags.space && alt < 22000 && v.thrust > 0 && lean < 0.35) return T ? 'Push the stick right to lean east, toward 45°, and build sideways speed.' : `Lean east with ${k('right')} toward 45° to build sideways speed.`;
      if (o && !o.degenerate && o.ra - EARTH.radius > 34000 && o.rp < EARTH.radius + 30000 && alt < 30000 && v.thrust > 0)
        return `Apoapsis is above the air. Cut the throttle (${k('thrCut')}) and coast up.`;
      if (o && !o.degenerate && o.e < 1 && o.rp < EARTH.radius + 30000 && alt > 28000 && v.thrust === 0 && !v.landed)
        return `Coast to apoapsis, press PRO (${k('sasPro')}) and burn until periapsis passes 30 km.`;
      if (o && !o.degenerate && o.e < 1 && o.rp > EARTH.radius + 30000 && !this.flags['soi:moon'] && !this.target)
        return `In orbit! Open the map (${k('map')}) and tap the Moon to target it.`;
      if (this.target && this.window && this.window.wait > 120) return `Warp ahead: the ${this.target.name} transfer window opens in ${fmt.duration(this.window.wait)}.`;
      if (this.target && this.window && this.window.wait <= 120 && !(this.approach && this.approach.encounter)) return 'Window open: burn prograde until the map shows an encounter.';
      const chute = v.parts.find((p) => p.def.chute && !p.deployed && !p.used);
      if (chute && alt < 9000 && (v.speed() < 250 || (v.dynP || 0) < 12000) && !v.landed && v.vSpeed() < 0) return 'Deploy the parachute now (STAGE).';
      if (this.canRecover()) return 'Safely down. Tap Recover to finish the flight.';
    }
    if (b !== EARTH && !b.star && v.landed && this.flags[`land:${b.id}`]) return `You landed on ${b.name}. Plan your trip home from the map.`;
    if (b !== EARTH && !b.star && o && !o.degenerate && o.e >= 1 && !v.landed) return `Burn retrograde (${Keys.k('sasRetro')}) near periapsis to be captured by ${b.name}.`;
    return '';
  },

  vehicleHint(v) {
    const T = Controls.touch, k = (id) => Keys.k(id), ws = `${k('fwd')}/${k('back')}`, ad = `${k('left')}/${k('right')}`; // (the keys as bound: W/S, A/D by default)
    if (v.kind === 'drone') return Drone.help(this) || ''; // (the big update: a drone's first moments)
    if (isSea(v.kind)) { // (the ships update: her helm, for her first moments)
      const sh = v.sh;
      if (!sh || this.time > 30 || this.mp || this.shotYet || (sh.tel !== 0 && this.time > 12)) return '';
      if (typeof Ship !== 'undefined' && Ship.alert(v, this)) return ''; // ([WP12] a warning takes the tip's place: on a small phone the alert line had no room beside it and lay over her hull diagram)
      if (sh.tel === 0) return T ? 'The lever on the left is her engine telegraph: push it up to ring ahead. The stick is the rudder.' : `${k('fwd')} rings the telegraph ahead a step at a time (${k('thrFull')}: flank, ${k('thrCut')}: stop), ${ad} put the rudder over.`;
      return T ? 'Let go of the stick and she holds her new heading.' : `Let go of ${ad} and she holds her new heading (${k('sHold')}: hand steering).`;
    }
    if (this._bodyGround) { // (a ground vehicle with tracks, armoured wheels or the ground update's guns)
      if (this.time > 15 || this.mp || this.shotYet) return ''; // (P4 play-test: not for 30 s, over the kill banner and the targets' labels on a phone)
      if (this.groundAim) return T ? 'Left thumb drives. Drag the view, or slide on FIRE, to aim. Binoculars: the gunner’s sight.'
        : `${ws} drive, ${ad} turn (tracks turn on the spot). Click the view: the mouse aims, left click fires, hold right for the sight.`;
      return T ? 'The stick drives: up goes, sideways turns (on the spot when stopped).' : `${ws} drive, ${ad} turn: tracks turn on the spot. Hold ${k('brake')} to brake.`;
    }
    const sp = v.speed(), ga = this.groundAlt(v), started = v.parts.some((p) => p.def.thrust && p.active);
    // (the stage box's word: START ENGINE, START ROTOR...; ENGINE ON once switched off)
    const act = started ? null : this.stageAct(v), go = act && act.act === 'stage' ? `Tap ${act.word.toUpperCase()} (${k('stage')})` : act && act.act === 'engine' ? `Engine off: tap ENGINE ON (${k('engine')})` : '';
    if (this.canRecover() && this.stats.maxSpeed > 8) return 'Safely stopped. Tap Recover to finish, or carry on.';
    if (v.kind === 'plane' && this.catapult && this.catapult.state === 'hold') {
      if (!started) return act && act.act === 'engine' ? `On the catapult with the engine off: tap ENGINE ON (${k('engine')}).` : `On the catapult: ${go ? go.replace(/^Tap/, 'tap') : `tap START ENGINE (${k('stage')})`}.`;
      return v.throttle < 0.9 ? `Full throttle (${k('thrFull')}), then hit LAUNCH (${k('catapult')}).` : `Catapult ready: hit LAUNCH (${k('catapult')}).`;
    }
    if (v.kind === 'plane') {
      if (!started && v.parts.some((p) => p.def.thrust)) return go ? `${go}.` : '';
      if (v.wheelsDown && v.throttle < 0.9 && sp < 20 && !this.flags.takeoff) return `Full throttle (${k('thrFull')}) and roll down the runway.`;
      if (v.wheelsDown && !this.flags.takeoff) return sp < 50 ? (T ? 'Keep rolling straight (the stick steers the nose wheel)…' : `Keep rolling straight (${ad} steer the nose wheel)…`)
        : this.flyAim ? (T ? 'Push the stick up: the circle rises over the horizon, and the plane takes off.' : `Lift the circle over the horizon (the mouse, or ${k('back')}) to take off.`) : (T ? 'Pull the stick back gently to take off.' : `Pull up gently with ${k('back')} to take off.`);
      if (v.aoa != null && !v.wheelsDown && v.aoa > v.stallAoA * 0.9) return 'Stalling! Push the nose down and add power.';
      if (!v.wheelsDown && v.gearUp === false && v.hasRetract && sp > 90 && ga > 150) return `Raise the gear (${k('gear')}) to cut drag.`;
      if (!v.wheelsDown && ga < 600 && !this.flags.flyHigh) return this.flyAim ? (T ? 'The stick moves the circle: the plane flies to it, the cross is where the nose (and the guns) point. Drag the view to look round; double-tap it to put the circle on the nose.' : `Move the mouse: the plane flies to the circle; the cross is where the nose (and the guns) point. Hold ${k('camera')} to look round.`)
        : T ? 'Stick left/right banks to turn, forward/back pitches. The horizon button holds your altitude for you.' : `Bank with ${ad} to turn, pitch with ${ws}. Press ${k('apLevel')} for level flight (holds altitude), ${k('apHeading')} to hold a heading.`;
      if (!v.wheelsDown && ga > 150 && !this.mp && Combat.systems(v).length && Combat.S.kills === 0 && this.time - (this.weaponHintAt ?? (this.weaponHintAt = this.time)) < 40)
        return Settings.get('targets') === 'off' ? (T ? 'Hold FIRE to shoot; tap the weapon chip to change weapon. Turn on targets in Settings.' : `Hold ${k('fire')} to fire, ${k('weapon')} changes weapon. Turn on targets in Settings for something to shoot.`)
          : (T ? 'Targets wait around the islands (the brackets). Hold FIRE to shoot; tap the weapon chip to change weapon.' : `Targets wait around the islands (the brackets). Hold ${k('fire')} to fire, ${k('weapon')} changes weapon.`);
      if (!v.wheelsDown && v.mach > 0.85 && v.mach < 1 && !this.flags.machOne) return 'Nearly Mach 1. Keep going to break the sound barrier!';
      if (v.wheelsDown && sp > 2) return `Hold ${k('brake')} (Brake) to stop.`;
      return '';
    }
    if (v.kind === 'car') {
      if (sp < 1 && !this.flags.drive1k) return T ? 'Push the stick up to drive, sideways to steer; hold Brake to stop. The road past the runway runs down the headland to a slipway.' : `${ws} to drive, ${ad} to steer, hold ${k('brake')} to brake. The road past the runway runs down the headland to a slipway.`;
      return '';
    }
    if (v.kind === 'heli') {
      if (!started) return go ? `${go}.` : '';
      if (v.landed && v.throttle < 0.6) return T ? 'Raise the throttle until it lifts off.' : `Raise the throttle (${k('thrUp')}) until it lifts off.`;
      if (!v.landed && !this.flags.hover) return T ? 'The stick tilts it to fly that way; let go and it levels out. ⟲ ⟳ turn. Lower the throttle to come down.' : `${k('fwd')}/${k('left')}/${k('back')}/${k('right')} tilt it to fly that way; let go and it levels out. ${k('rollL')}/${k('rollR')} turn. Lower the throttle (${k('thrDown')}) to come down.`;
      return '';
    }
    return '';
  },

  // Where on the real Earth: the country or sea below, and the nearest town (refreshed every second or so).
  // Is a plane's structure at risk? { kind: 'g' or 'speed', level: 1 near the limit, 2 over it (breaking) }.
  // Compass heading (degrees, real north on the real Earth) of the flight path, or of the nose when slow.
  compass(v) {
    const h = v.heading();
    if (v.body !== EARTH || !EARTH.mapped) return (((h * 180) / Math.PI) % 360 + 360) % 360;
    return Terrain.bearingAt(Math.atan2(v.y, v.x), Math.asin(clamp(v.z / v.radius(), -1, 1)), Math.sin(h), Math.cos(h));
  },
  // The speed warning is for anything with wings (a winged rocket's can flutter off on the way up too), and
  // a fluttering wing's comes first unless the load is past its limit too: easing off the stick won't save it.
  structAlert(v) {
    if (!v || v.landed || this.destroyed || !(v.airspeed > 20)) return null;
    const sp = v.overspeed > 1 ? { kind: 'speed', level: 2 } : Math.max(v.overspeed || 0, v.overWarn || 0) > 0.9 ? { kind: 'speed', level: 1 } : null;
    // (a plane flown by a law that keeps it inside its limits, hold, level, heading or Aim (its keys too): no warning under
    // the wings' rating, the plane is keeping itself safe; past it, or flown by hand (Off), the warning as ever)
    if (v.kind === 'plane' && v.strain > (v.planeLaw && v.sas !== 'manual' ? 1 : 0.85)) {
      const stress = v.overspeed > 1 ? 0 : v.wings.reduce((m, p) => Math.max(m, p.stress || 0), 0); // (stress from flutter is the speed's doing)
      const g = { kind: 'g', level: v.strain > 1 || stress > 0.3 ? 2 : 1 };
      if (!sp || g.level > sp.level || (g.level === sp.level && (sp.level < 2 || v.strain > 1))) return g;
    }
    return sp;
  },

  whereText(v, alt) {
    if (v.body !== EARTH || !EARTH.mapped || alt > 60000) return '';
    if (this.whereAt && performance.now() - this.whereAt < 900) return this.whereTxt;
    const r = Math.hypot(v.x, v.y, v.z), D = Terrain.DEG, g = Terrain.toGeo(Math.atan2(v.y, v.x), Math.asin(v.z / r)), lon = g.lon * D, lat = g.lat * D;
    const reg = Terrain.regionAt(lon, lat), sea = v.splashed || Terrain.earthH(Math.atan2(v.y, v.x), Math.asin(v.z / r) * EARTH.radius) < 0;
    const place = sea ? reg.sea || reg.country : reg.country || reg.sea;
    const near = Terrain.citiesNear(lon, lat, 1.5)[0];
    let txt = place ? (sea ? place : 'Over ' + place) : '';
    if (near) {
      const d = near[1], rc = Terrain.cityRadius(near[0][2]);
      txt += (txt ? ' · ' : '') + (d < rc ? near[0][0] : `${near[0][0]} ${fmt.dist(d)}`);
    }
    this.whereAt = performance.now(); this.whereTxt = txt;
    return txt;
  },

  updateHUD(force) {
    const v = this.active;
    if (!v || !v.parts.length) return;
    const b = v.body;
    const alt = v.altitude();
    const ground = this.groundAlt(v);
    const vs = v.vSpeed();
    // (a label drawn over itself in the HUD's new face keeps its text in data-g too: style.css "FIELD HUD", the overlay labels)
    const set = (id, txt) => { const e = document.getElementById(id); if (e.textContent !== txt) { e.textContent = txt; if (e.dataset.g !== undefined) e.dataset.g = txt; } };
    set('t-body', b.name + (v.splashed ? ' · splashed' : v.landed ? ' · landed' : ''));
    set('t-vessel', v.name);
    const where = this.whereText(v, alt), we = $('#t-where');
    we.hidden = !where;
    if (where) set('t-where', where);
    set('t-alt', fmt.dist(alt));
    $('#row-ground').hidden = !(ground < 5000);
    set('t-ground', fmt.dist(Math.max(0, ground)));
    const rocket = v.kind === 'rocket', gnd = !!this._bodyGround;
    // (a ground vehicle's speed says which way it goes: ▲ forward, ▼ in reverse)
    const fw = gnd ? v.axis(v.pilot.F.x, v.pilot.F.y, v.pilot.F.z, this._fw || (this._fw = v3())) : null, sgn = fw && v.speed() > 0.3 ? (v.vx * fw.x + v.vy * fw.y + v.vz * fw.z < 0 ? ' ▼' : ' ▲') : '';
    const kn = isSea(v.kind) && typeof SHIP !== 'undefined' ? SHIP.KN : 0; // (the ships update: a ship's displays speak knots)
    set('t-speed', rocket ? fmt.speed(v.speed()) : kn ? `${Math.round(v.speed() * kn).toLocaleString('en-US')} kn${sgn}` : `${Math.round(v.speed() * 3.6).toLocaleString('en-US')} km/h${sgn}`);
    const crew = gnd && v.gv ? Armour.crewOf(v) : null;
    const rc = $('#row-crew'), noCrew = !(crew && crew.crew.length);
    if (rc.hidden !== noCrew) rc.hidden = noCrew; // (only on a change: an old craft's HUD tick writes nothing new)
    if (!noCrew) { // (against the crew it set out with: a turret thrown off takes its men with it, they still count)
      let n = 0; for (const e of crew.crew) if (e.alive) n++;
      const all = (v._crewN = Math.max(v._crewN || 0, crew.crew.length));
      set('t-crew', `${n}/${all}`); rc.classList.toggle('danger', n < all);
    }
    const mach = v.mach > 0.3 && !v.landed;
    $('#row-mach').hidden = !mach;
    if (mach) { set('t-mach', `M ${v.mach.toFixed(2)}`); $('#row-mach').classList.toggle('sonic', v.mach >= 0.95 && v.mach < 1.15); }
    const aoa = v.kind === 'plane' && v.aoa != null && !v.landed;
    $('#row-aoa').hidden = !aoa;
    const stalling = aoa && !v.wheelsDown && v.aoa > (v.stallAoA - 0.03 * v.flaps) * 0.9;
    if (aoa) set('t-aoa', stalling ? `STALL ${(v.aoa * 180 / Math.PI).toFixed(0)}°` : `${(v.aoa * 180 / Math.PI).toFixed(1)}°`);
    $('#row-aoa').classList.toggle('danger', !!stalling);
    const hdg = !rocket && v.body === EARTH;
    $('#row-hdg').hidden = !hdg;
    if (hdg) { const c = this.compass(v); set('t-hdg', `${String(Math.round(c) % 360).padStart(3, '0')}° ${COMPASS[Math.round(c / 22.5) % 16]}`); }
    const integ = Combat.integrity(v); // the share of the craft's health that's gone
    // (the big update) an aircraft's fire (death.js): only once it has been hurt at all (an old flight without hits asks nothing)
    const hurt = integ <= 0.995, air = isAirKind(v.kind) && typeof Death !== 'undefined', fire = hurt && air ? Death.burning(v) : null;
    const pct = `${Math.max(1, Math.round((1 - integ) * 100))}%`;
    // (the row is narrow: "Pilot knocked out" took two lines on a phone and a desktop alike; the strip says it in full)
    const dmg = v.fate && v.sh ? SHIP_ROW[v.fate] || 'Lost' : v.ko ? 'Knocked out' : v.down ? (v.hulkWhy === 'pilot' && v.kind !== 'drone' ? 'Pilot KO' : 'Shot down') // (P4 play-test: not "8%" with its turret thrown)
      : v.hulk != null && air ? `Crippled · ${pct}` : fire ? `On fire · ${pct}` : null;
    $('#row-dmg').hidden = !hurt && !dmg;
    if (dmg) { set('t-dmg', dmg); $('#row-dmg').classList.add('danger'); }
    else if (hurt) { set('t-dmg', pct); $('#row-dmg').classList.toggle('danger', integ < 0.6); }
    const gload = v.kind === 'plane' && !v.landed && v.airspeed > 20;
    $('#row-g').hidden = !gload;
    const st = this.structAlert(v);
    if (gload) {
      const gr = v.gRating();
      set('t-g', gr ? `${v.nz.toFixed(1)} / ${gr.toFixed(gr < 10 ? 1 : 0)} g` : `${v.gForce.toFixed(1)} g`);
      $('#row-g').classList.toggle('danger', !!(st && st.kind === 'g'));
    }
    // over-g or overspeed: the wings are at risk (near a wing's speed limit, or past it and fluttering apart). (the big
    // update) An aircraft's fire and a leaking tank too, in order: breaking (over-g or overspeed at level 2) > a fire >
    // the level-1 warnings > a fuel leak. Once lost, it is the strip (what happened, tap for options) while the end
    // screen waits, and nothing else.
    if (this.destroyed) {
      if (this.endPending && !(this.endCbs && this.endCbs.length) && !this._endGo && this.diedAt != null && this.time - this.diedAt > DEATH.endMax + 2) this.endPending = false; // (no end screen came for it: nothing to tap for)
      this.strip(true);
    } else {
      const al = $('#flight-alert'), leak = hurt && air && !fire && v.parts.some(Death.leaking);
      let msg = null, crit = false;
      const struct = () => {
        const fast = v.overMach ? `M ${v.mach.toFixed(2)}` : rocket ? fmt.speed(v.speed()) : kn ? `${Math.round(v.speed() * kn)} kn` : `${Math.round(v.speed() * 3.6).toLocaleString('en-US')} km/h`;
        return st.kind === 'g' ? `Over-g · ${v.nz.toFixed(1)} g · ease off` : `Overspeed · ${fast}${st.level > 1 ? ' · slow down' : ''}`;
      };
      const dm = v.carrier ? (v.kind === 'drone' ? (typeof Drone !== 'undefined' ? Drone.alertText(this) : null) : typeof Carrier !== 'undefined' ? Carrier.alertText(this) : null) : Combat.S.cv && typeof Carrier !== 'undefined' ? Carrier.alertText(this) : null; // (a drone from a bay: its LAST FLIGHT, its tank hit; plan I6)
      const sw = !dm && v.sh && typeof Ship !== 'undefined' ? Ship.alert(v, this) : null; // [WP12] (a ship's: a torpedo, a missile her radar hears, a magazine fire, flooding, her list, a fire)
      if (dm) { msg = dm; crit = true; }
      else if (sw) { msg = sw.text; crit = sw.crit; }
      else if (st && st.level > 1) { msg = struct(); crit = true; }
      else if (fire) { msg = fire.def.thrust ? 'Engine fire · throttle back or dive' : 'Fire · dive to put it out'; crit = true; }
      else if (st) msg = struct();
      else if (leak) msg = v.kind === 'drone' ? 'Battery damaged' : 'Fuel leak';
      if (al.classList.contains('lost')) al.classList.remove('lost');
      al.hidden = !msg;
      if (msg) { set('flight-alert', msg); al.classList.toggle('critical', crit); this.placeAlert(al); }
    }
    // orbital readouts mean little for a car or a plane low in the air
    const orbital = rocket || !b.atmoHeight || alt > b.atmoHeight * 0.7;
    if (this._orbital !== orbital) { this._orbital = orbital; document.querySelectorAll('.orbit-row').forEach((e) => { e.hidden = !orbital; }); }
    set('t-vs', (vs >= 0 ? '+' : '') + fmt.speed(vs));
    const o = this.prediction && this.prediction[0] && this.prediction[0].body === b ? this.prediction[0].o : null;
    let ap = '—', pe = '—', apT = '', peT = '';
    if (o && !o.degenerate) {
      if (o.e < 1 && o.ra < b.soi) { ap = fmt.dist(o.ra - b.radius); apT = fmt.duration(timeToNu(o, Math.PI)); }
      else ap = 'Escape';
      pe = o.rp < b.radius ? 'Suborbital' : fmt.dist(o.rp - b.radius);
      if (o.rp >= b.radius && (o.e < 1 || o.nu0 < 0)) peT = fmt.duration(timeToNu(o, 0));
    } else if (o) { ap = fmt.dist(o.ra - b.radius); pe = 'Suborbital'; }
    if (v.landed) { apT = ''; peT = ''; }
    set('t-ap', ap); set('t-apt', apT);
    set('t-pe', pe); set('t-pet', peT);
    set('t-dv', `${Math.round(this.dvLeft).toLocaleString('en-US')} m/s`);
    set('t-time', this.mp && MP.zoned ? '' : fmt.clock(this.time)); // (a ground battle: its clock is the bar's, not the room's day count, "5d 13:53"; [WP11] a naval battle's too)
    // heat
    $('#row-heat').hidden = !(v.maxHeat > 0.3);
    $('#heat-fill').style.width = `${clamp(v.maxHeat, 0, 1) * 100}%`;
    $('#row-heat').classList.toggle('danger', v.maxHeat > 0.75);
    // target
    let tgt = '';
    if (this.target) {
      const parts = [this.target.name];
      if (this.approach && this.approach.encounter) parts.push('encounter');
      else if (this.approach && this.approach.dist != null) parts.push(`closest ${fmt.dist(this.approach.dist)}`);
      if (this.window) parts.push(this.window.wait < 120 ? 'window open' : `window ${fmt.duration(this.window.wait)}`);
      tgt = parts.join(' · ');
    }
    $('#row-target').hidden = !tgt;
    set('t-target', tgt);
    // encounter / escape line
    let enc = '';
    const pred = this.prediction;
    if (pred && pred.length > 1) {
      const p0 = pred[0], p1 = pred[1];
      if (p0.end === 'encounter') {
        const pe2 = p1.o.degenerate ? 0 : p1.o.rp - p1.body.radius;
        enc = `${p1.body.name} in ${fmt.duration(p0.tEnd - this.time)} · Pe ${pe2 < 0 ? 'impact' : fmt.dist(pe2)}`;
      } else if (p0.end === 'escape') enc = `Leaves ${b.name} SOI in ${fmt.duration(p0.tEnd - this.time)}`;
    }
    if (!enc && orbital && pred && pred[0].end === 'impact' && !v.landed && ground > 200) enc = `Impact in ${fmt.duration(pred[0].tEnd - this.time)}`;
    $('#row-enc').hidden = !enc;
    set('t-enc', enc);

    const warp = WARPS[this.warpIdx];
    set('warp-label', warp >= 1e6 ? `${warp / 1e6}M×` : warp >= 1e4 ? `${warp / 1000}k×` : `${warp}×`);
    $('#warp').classList.toggle('rails', this.warpIdx > PHYS_WARP_MAX);

    // the stage box (each vehicle's own: stageAct). A rocket: STAGE with its number, its stage's fuel and what the next
    // stage does on one line, and with nothing left to stage the fuel line alone, or no box once nothing burns. Any
    // other craft: one plate, the word of what it does (START ENGINE, DROP TANKS..., ENGINE OFF or ON) with its fuel at
    // its foot; no box with nothing to stage or switch (a buggy). The ground's pill says the same word.
    const sf = v.stageFuel(), act = this.stageAct(v), rk = v.kind === 'rocket';
    this._sact = act; // (the key hints say the same: Controls.keyHints)
    const frac = sf.cap ? sf.fuel / sf.cap : 0, box = this._sbox || (this._sbox = $('#flight-ui .stage-box'));
    $('#fuel-fill').style.transform = `scaleX(${frac})`;
    $('#fuel-fill').classList.toggle('low', frac < 0.15);
    set('fuel-label', sf.cap ? (rk ? `Fuel ${fmt.mass(sf.fuel)}` : fmt.mass(sf.fuel)) : '');
    const next = v.stages[v.stageIdx];
    set('stage-num', rk && next ? `Stage ${v.stageIdx + 1}/${v.stages.length}` : '');
    const sn = rk && next ? describeStage(next, v.byId) : '', sne = $('#stage-next');
    set('stage-next', sn);
    if (sne.title !== sn) sne.title = sn; // (the line ends in … when it is long: the whole of it on a hover)
    set('btn-stage', act ? act.word : 'Stage');
    const eng = act && act.act === 'engine', want = { veh: !rk, done: !act, nofuel: !sf.cap, eng, off: eng && !act.on, none: !act && (!rk || !sf.cap) };
    for (const c in want) if (box.classList.contains(c) !== want[c]) box.classList.toggle(c, want[c]); // (classes, not className: the editor's mark rides on it)
    const eb = $('#btn-stage'), tip = act && act.act === 'engine' ? `${act.on ? 'Engine running: shut it down' : 'Engine off: start it again'} (${Keys.k('engine')})` : `${act ? act.word : 'Stage'} (${Keys.k('stage')})`;
    if (eb.title !== tip) { eb.title = tip; eb.setAttribute('aria-label', tip); }
    $('#btn-brake').hidden = !v.wheels.length && !v.airbrakes.length && !v.gear.length; // (running gear brakes too)
    const ws = Combat.status(v);
    // a radar aboard: the RDR pill (touch), and the weapon box shows for it even on a craft with nothing to fire
    const rdr = typeof Radar !== 'undefined' && Radar.aboard(v) && !this.destroyed && !this.groundAim;
    $('#weapon-box').hidden = (!ws && !rdr) || this.destroyed;
    $('#btn-cm').hidden = !(ws && (ws.flares > 0 || ws.chaff > 0 || ws.smoke > 0)) || this.destroyed; // (a ground vehicle's smoke grenades: SMOKE)
    $('#btn-fire').hidden = !!(ws && ws.cmOnly) || (!ws && rdr); // (only flares or chaff on board: nothing to fire)
    if (rdr || this._rdr) this.radarPill(v, ws, rdr); // (an old craft: never)
    if (v.kind === 'drone' || (v.docks && v.docks.length) || (v.cuas && v.cuas.length) || this._dhud) this.droneHUD(v, gnd); // (the big update's drones, a jammer's JAM chip included: an old craft never comes here)
    $('#btn-catapult').hidden = !(this.catapult && this.catapult.state === 'hold' && !this.destroyed);
    if ((v.sh && v.sh.cv) || (v.carrier && v.kind !== 'drone') || this._cvhud) this.carrierHUD(v); // [C2] (a carrier's FLY button, her plane's SHIP: an old craft never comes here)
    if (ws) {
      set('w-name', (ws.radar && ws.radar !== 'ok' ? '⊘ ' : '') + ws.name + (ws.n > 1 ? ' ▸' : '')); // (⊘: radar missiles with no radar to guide them)
      const fl = ws.flares || (ws.cmOnly && ws.fl) ? `✦${ws.flares}` : '', ch = ws.chaff || (ws.cmOnly && ws.ch) ? `≋${ws.chaff}` : '';
      const cm = fl && ch ? `${fl} ${ch}` : fl || ch; // flares and chaff left (0 shown when they are all a craft has)
      set('w-ammo', [ws.ammo, cm, ws.stealth > 0.05 ? `◈${Math.round(ws.stealth * 100)}%` : '', ws.kills ? `${ws.kills} ✕` : ''].filter((s) => s !== '' && s != null).join(' · '));
      $('#btn-weapon').classList.toggle('lock', ws.lock);
    }
    const nobody = this.inert(v); // (a hulk nobody flies: no flaps or gear to work)
    $('#btn-flaps').hidden = !v.hasFlaps || nobody;
    set('btn-flaps', v.flaps ? `Flaps ${Math.round(v.flaps * 100)}%` : 'Flaps');
    $('#btn-flaps').classList.toggle('on', v.flaps > 0);
    $('#btn-gear').hidden = !v.hasRetract || nobody;
    set('btn-gear', v.gearUp ? 'Gear up' : 'Gear down');
    $('#btn-gear').classList.toggle('on', !v.gearUp);
    $('#btn-stage').disabled = !act || this.destroyed;
    $('#btn-recover').hidden = !this.canRecover();
    const h = this.hint();
    $('#hint').hidden = !h;
    set('hint-text', h);
    if (gnd || this._gsync) { this._gsync = gnd; GHUD.sync(this, ws); } // (the ground controls; once more as they go)
    if ((kn || this._shud) && typeof Ship !== 'undefined') { this._shud = !!kn; Ship.hud(this); } // (the ships update: the helm panel; once more as it goes)
    Controls.keyHints(this, false, ws); // (a desktop's key hints: rebuilt only when what they say changes)
    if (force) { this.updateThrottleDom(); this.syncSas(); }
  },

  // (the big update) A drone's telemetry rows (battery, link: the chase view's; FPV has them on its OSD), the JAM chip, the
  // stage box gone, the climb lever's label; a carrier's DRONE button (drones left, ▸ while one is up, greyed when a
  // launch would be refused for speed or an empty bay). Each written on a change only.
  droneHUD(v, gnd) {
    const drone = v.kind === 'drone' && !this.destroyed, hide = (e, h) => { if (e.hidden !== h) e.hidden = h; }, set = (e, t) => { if (e.textContent !== t) e.textContent = t; };
    const rb = $('#row-batt'), rl = $('#row-link');
    hide(rb, !drone); hide(rl, !drone);
    if (drone) {
      const B = Drone.batt(v, this), L = Drone.linkState(v);
      set($('#t-batt'), B.text); rb.classList.toggle('danger', B.q <= DRONE.BATT.CRIT); rb.classList.toggle('warn', B.q <= DRONE.BATT.WARN && B.q > DRONE.BATT.CRIT);
      set($('#t-link'), L.text); rl.classList.toggle('danger', L.bad);
      if (this.droneLevel(v)) this.updateThrottleDom();
    }
    const n = Drone.jamN(this), jc = $('#jam-chip'), jt = n > 0 && !this.destroyed ? `JAM · ${n} drone${n > 1 ? 's' : ''}` : '';
    hide(jc, !jt); if (jt) set(jc, jt);
    const b = $('#btn-drone'), dk = gnd && v.docks.length > 0 && !this.destroyed;
    hide(b, !dk);
    if (dk) {
      const up = !!(v.drone && !v.drone.dead), left = Drone.left(v), t = up ? '▸ DRONE' : 'DRONE', badge = up ? '' : `×${left}`;
      if (b.firstChild.textContent !== t) b.firstChild.textContent = t;
      set(b.querySelector('.badge'), badge);
      const off = !up && (left <= 0 || v.speed() > DRONE.LAUNCH.V);
      if (b.classList.contains('off') !== off) b.classList.toggle('off', off);
      b.setAttribute('aria-pressed', String(up));
    }
    this._dhud = drone || dk || n > 0;
  },
  // [C2] A carrier's own touch buttons: on her, the DRONE button as FLY (her aircraft ready, ▸ while one is up, greyed
  // when none is; in a room too [C5]); on her plane, SHIP (back to her; struck below when stopped on her deck).
  // Written on a change only.
  carrierHUD(v) {
    const hide = (e, h) => { if (e.hidden !== h) e.hidden = h; }, set = (e, t) => { if (e.textContent !== t) e.textContent = t; };
    const cv = !!(v.sh && v.sh.cv) && !this.destroyed, plane = !!v.carrier && v.kind !== 'drone' && !this.destroyed, b = $('#btn-drone'), s = $('#btn-ship');
    if (cv) {
      hide(b, false);
      const up = !!(v.air && !v.air.dead), n = Carrier.left(v), t = up ? '▸ FLY' : 'FLY';
      if (b.firstChild.textContent !== t) b.firstChild.textContent = t;
      set(b.querySelector('.badge'), up ? '' : `×${n}`);
      const off = !up && n <= 0;
      if (b.classList.contains('off') !== off) b.classList.toggle('off', off);
      b.setAttribute('aria-pressed', String(up));
    } else if (this._cvhud === 'ship' && !(v.docks && v.docks.length)) hide(b, true);
    hide(s, !plane);
    Carrier.helm(this, v.sh && v.sh.cv && !this.destroyed ? v : null); // [C3] (the helm panel's AIR line, the AIR button and its pad: greyed in a room whose AI aircraft are off)
    this._cvhud = cv ? 'ship' : plane ? 'plane' : null;
  },
  // The RDR pill (touch: a desktop hides it and has I and O) and what the weapon box shows for a radar: its words
  // ('RDR PD', 'RDR OFF', 'RDR OUT'), dimmed while off, red when knocked out; on a craft with a radar and nothing to
  // fire, the box holds the pill alone. Written only on change; an old craft never comes here (rdr false and _rdr unset).
  radarPill(v, ws, rdr) {
    const b = $('#btn-radar'), chip = $('#btn-weapon'), t = rdr ? Radar.pill(v) : '';
    if (b.hidden !== !rdr) b.hidden = !rdr;
    if (rdr && b.textContent !== t) b.textContent = t;
    const off = rdr && !!v.radarOff, out = rdr && t === 'RDR OUT';
    if (b.classList.contains('off') !== off) b.classList.toggle('off', off);
    if (b.classList.contains('out') !== out) b.classList.toggle('out', out);
    const noChip = !ws && rdr;
    if (chip.hidden !== noChip) chip.hidden = noChip;
    this._rdr = rdr;
  },

  // ------------------------------------------------------------------ rendering
  // Follow the active vessel; the view turns so its local "up" points up (both renderers use this).
  // The camera follows the craft's position relative to its body, so after a crash it stays over the
  // wreck instead of being left behind in space while the planet moves on along its orbit.
  // the craft the camera shows: ours, or the player we watch after ours is lost
  get viewVessel() { const s = this.spectate; return s && !s.dead && s.parts.length ? s : this.active; },
  updateCamera() {
    const v = this.viewVessel, c = this.camRel;
    if (this.destroyed && Silly.on('ghostCam')) { // the classic crash bug: the camera stays behind while the planet flies on
      if (!this.ghostAt) this.ghostAt = { ...this.camAbs };
      this.camAbs = this.ghostAt;
      return;
    }
    this.ghostAt = null;
    if (v && v.parts.length && !v.dead) { c.b = v.body; c.x = v.x; c.y = v.y; c.z = v.z; }
    const bp = bodyPos(c.b, this.time);
    this.camAbs = { x: bp.x + c.x, y: bp.y + c.y, z: c.z };
    this.viewQ = qslerp(this.viewQ, this.viewFrame(c.x, c.y, c.z), 0.25, this.viewQ);
    const want = Math.PI / 2 - Math.atan2(c.y, c.x);
    this.viewRot += wrapAngle(want - this.viewRot) * 0.25;
  },

  render(ctx, W, H, dpr) {
    if (!this.running) return;
    this.updateCamera();
    if (this.mapMode) MapView.render(ctx, W, H, dpr, this);
    else World.render(ctx, W, H, dpr, this);
  },
};

function haptic(p) { try { if (navigator.vibrate) navigator.vibrate(p); } catch (e) { /* unsupported */ } }
