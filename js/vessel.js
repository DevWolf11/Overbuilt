'use strict';
// A vessel is a rigid assembly of parts flying around one body (patched conics), in full 3D.
// Part space is the builder's: +y runs up the stack, x across it, z is depth (out of the blueprint; a plane's
// right wing). Each part sits at its own depth (partZ): a twin pair one each side, so only a single part off
// the centreline moves the centre of mass across (com.z).
// The quaternion q turns part space (about the centre of mass) into the sim's axes; av is the angular
// velocity in sim axes. Positions and velocities are relative to the body's centre.

const DEFAULT_BREAK_SPEED = 9;
const BED_M = 4; // [WP10b] (lattice steps: how far round a floating craft's points Vessel.bedTop looks; it holds while they move 0.9 of it)
// (into the sea: fast skims break up) an aircraft's part meeting the water breaks when it goes fast (v m/s or more, past
// any ditching speed) and into it at all (s m/s or more), or at 60 m/s or more with its speed into the water times its
// whole speed at k m²/s² or more (the slam of the water on it: a fighter skimming in at 200 m/s and 5°, about 3,400; a
// ditching, a Mustang at 70 m/s sinking 10 m/s or a Jumbo at 80 sinking 12, 750-1,000): at that speed water is concrete,
// and nothing skips on across it like a stone. Floats skim as ever
const WATER_SLAM = { v: 100, s: 2, k: 1200 };
const waterSlam = (s, sp) => (sp >= WATER_SLAM.v && s >= WATER_SLAM.s) || (sp >= 60 && s * sp >= WATER_SLAM.k);
const hasCombat = () => typeof Combat !== 'undefined'; // (the physics also runs without weapons, in tests)
const ROUND3D = new Set(['pod', 'probe', 'probeL', 'tank', 'fuselage', 'srb', 'sep', 'nose', 'adapter', 'tailcone', 'engine', 'spike', 'ion', 'shield', 'chute', 'jet', 'cockpit', 'rotor', 'prop',
  'jetnose', 'airnose', 'float', 'droptank', 'tcast', 'tring']);
const MIN_AIR = 0.03; // kg/m³: air-breathing engines flame out below this
const MAX_SPIN = 6;   // rad/s
// Plane handling (PR #40). The autopilot's, the manual law's and the instructor's rate loop has an integral term (PLANE_KI,
// per second, of the proportional command), in the air; hold and the instructor keep within PLANE_G of the wings' g
// rating (at most PLANE_GMAX) and below PLANE_AOA of the stall; the stick's full roll is ROLL_K of the rate the ailerons
// alone would roll the plane at (clamped to ROLL_MIN..ROLL_MAX rad/s), cut by up to ROLL_AOA of it at a high angle of
// attack. A tail behind the main wing flies in its downwash (DOWNWASH of the wing's angle of attack) and moves
// TAIL_THROW times its part's throw.
// (ROLL_K was 0.45 and the AoA cut 0.75 until PR #43: slow and light planes rolled at half what
// their ailerons gave; past ROLL_MAX 4.5 the fastest jets overshoot the stop and spin past 300°/s in all axes)
const PLANE_KI = 4, PLANE_G = 0.9, PLANE_GMAX = 9.5, PLANE_AOA = 0.92, ROLL_K = 0.6, ROLL_MIN = 0.5, ROLL_MAX = 4.5, ROLL_AOA = 0.55;
// The stick's full pitch rate and the rudder's yaw rate (rad/s) under a plane's own laws (PR #44: PILOT.plane's 0.9 and
// 0.45 stay the AI's bare stick); and the share of the elevator's authority the AoA limit counts on to stop the nose (0.4)
const PLANE_Q = 1.3, PLANE_R = 0.6, PLANE_STOP = 0.4;
// (the instructor: the nose's turn rate per rad of the error (1/s); the flight path's, for the bank (1/s), and the error
// (rad) under which that comes on gently; the push it allows (g); the sideslip it may hold to put the nose on a close aim (rad), and its rudder per rad of
// sideslip; how long the nose's offset over the flight path is smoothed over (s))
// (AIM_K was 3.5 until the play-test after PR #42 (4.5 and 5, tried in PR #44, swung the nose past a 3° flick and loaded the FS-22's wing past its rating in hard reversals); the push -1.5 g and
// the slip 0.05 until PR #44, when the instructor's other limits went too: its AoA (0.8 of the stall, and never past the plain
// wing's), the floor's look ahead under a circle on the ground, and the floor near the wings' speed limit)
const AIM_K = 4, AIM_KB = 1.5, AIM_B0 = 0.08, AIM_PUSH = -3, AIM_SLIPMAX = 0.08, AIM_SLIP = 2.5, AIM_TAU = 0.8;
const AIM_JUMP = 0.03; // (rad: the circle moved further than this between two steps jumped (a flick), it isn't moving: no turn to follow; was 0.08, and a 3° flick read as a circle racing at 360°/s, banked the plane 38° and swung the nose 3° past)
const AIM_LOW0 = 120, AIM_LOW1 = 300; // (m over the ground: under the first, a circle on the horizon flies the flight path at it, a low pass; over the second, the nose)
// (the sine of the most a circle may be under the horizon and still be on it, 0.29°: further under, it is on the ground, and
// nothing holds the plane off it: no look ahead over the ground, and the nose, not the flight path, goes on it)
const AIM_GROUND = 0.005;
const DOWNWASH = 0.35, TAIL_THROW = 1.3, PLANE_GK = 1.5, PLANE_AK = 4, PLANE_AL = 0.3; // (GK, AK: how fast the g and the AoA may come on below their limits, per second; AL: the AoA limit's lead, s. AK 2.5 until PR #44, when the AoA limit held a pull back long before the limit. A quicker GK, tried then, porpoised the bomber, the airliners and the FS-16 about their g limit; a shorter AL and a bolder stop (PLANE_STOP) let a slow Sugoi-27's nose run 12° past the stall in Off)
// Where a part's mass sits across (z), one entry per copy: each side of a twin pair, or an axle's two wheels
// (track apart, either side of the part's depth).
function massZs(p) {
  const tr = p.def.wheel ? (p.def.wheel.track || 0) / 2 : 0, z = partZ(p);
  return tr ? [z - tr, z + tr] : partZs(p);
}

// Lift coefficient of a wing at angle of attack a (forward flow): linear (slope per radian) up to the
// stall, then it sinks towards a flat plate's.
function liftCoef(a, slope = 5.5, stall = 0.28) {
  const x = Math.abs(a);
  const cl = x < stall ? slope * x : lerp(slope * stall, 1.1 * Math.sin(2 * x), smoothstep(stall, stall + 0.22, x));
  return Math.sign(a) * cl;
}
// Vortex lift (wing.vortex, the look-alike jets' wings; planes only, PR #40): the swirl off a sharp, swept leading edge
// lifts on top of the wing's own lift as the angle grows (Polhamus: K·sin²α·cos α), and goes on a little past the
// wing's stall before it bursts (fading from the stall + 0.15 rad, gone by the stall + 0.45).
function vortexCl(K, a, stall) { const x = Math.abs(a), s = Math.sin(x); return Math.sign(a) * K * s * s * Math.cos(x) * (1 - smoothstep(stall + 0.15, stall + 0.45, x)); }
// The aerodynamics of one wing, worked out once per part type: lift slope from the aspect ratio
// (Helmbold's formula, less for sweep), induced drag, stall angle, where wave drag starts.
// A wing part's `plane` fields (PR #40) take the place of its own when it flies on a plane (plane: true): a delta's centre
// of lift, a canard's stall; on anything else, and on a part without them, it is the one set as before.
const WING_AERO = new Map(), WING_AERO_P = new Map();
function wingAero(d, plane) {
  if (plane && d.wing.plane) { let p = WING_AERO_P.get(d); if (!p) WING_AERO_P.set(d, (p = wingAeroOf(Object.assign({}, d.wing, d.wing.plane)))); return p; }
  let a = WING_AERO.get(d);
  if (!a) WING_AERO.set(d, (a = wingAeroOf(d.wing)));
  return a;
}
function wingAeroOf(w) {
  const AR = w.ar || (w.span * w.span) / w.area, sw = w.swing ? w.swing[0] : w.sweep || 0; // (ar: a biplane's is each wing's own)
  const a = {
    AR, slope: w.slope || (TAU * AR * Math.cos(sw)) / (2 + Math.sqrt(4 + AR * AR)), stall: w.stall || 0.3,
    kInd: 1 / (Math.PI * (w.oswald || 0.8) * AR), cd0: w.cd0 || 0.012, mcrit: w.mcrit || 0.78, wave: w.wave != null ? w.wave : 1,
    back: w.back != null ? w.back : Math.tan(sw) * (w.span / 4), // each half's centre of lift sits this far back along the chord (a part may say: a delta's)
    dihedral: w.dihedral != null ? w.dihedral : w.control ? 0 : 0.06, load: (w.load || 1) * (w.control ? 70000 : 14000),
    // the speeds it breaks at: past vne (equivalent airspeed, m/s, so it goes faster up high) or past Mach mmax
    // (0: none) the wing flutters and tears off. Moving surfaces have neither.
    vne: w.control ? 0 : w.vne || 110, mmax: w.control ? 0 : w.mmax || 0,
    // the most lift it gives (a plane's) and at what angle: the stall's, or with vortex lift, the peak of both together
    vortex: w.vortex || 0, clMax: 0, aMax: 0,
  };
  a.clMax = a.slope * a.stall; a.aMax = a.stall;
  if (a.vortex) for (let x = a.stall * 0.5; x < a.stall + 0.45; x += 0.002) { const c = liftCoef(x, a.slope, a.stall) + vortexCl(a.vortex, x, a.stall); if (c > a.clMax) { a.clMax = c; a.aMax = x; } }
  return a;
}
// A swing wing's aerodynamics for its sweep now: spread below Mach 0.55 (or with the flaps out), fully back
// by Mach 0.92; as it folds its lift moves a little aft. The sweep is kept on the part for the 3D model.
function swingAero(p, M, flaps) {
  const d = p.def, w = d.wing, base = wingAero(d), k = flaps > 0 ? 0 : smoothstep(0.55, 0.92, M), sw = lerp(w.swing[0], w.swing[1], k);
  const a = p._aero || (p._aero = Object.assign({}, base));
  a.slope = (TAU * base.AR * Math.cos(sw)) / (2 + Math.sqrt(4 + base.AR * base.AR));
  a.back = base.back + (Math.sin(sw) - Math.sin(w.swing[0])) * (w.span / 4) * 0.6; // only the outer panels pivot (the glove stays put)
  a.mcrit = lerp(base.mcrit, 0.95, k); a.wave = lerp(base.wave, 0.55, k); a.stall = lerp(base.stall, base.stall + 0.06, k);
  p.sweep = sw;
  return a;
}
// Extra drag coefficient near and past Mach 1 (shock waves), from the Mach number where it starts.
// A plane's structure: the load its main wings carry before they start to give (N; over the weight, the g
// it is good for), the never-exceed speed of the weakest (equivalent airspeed, m/s; 0: no wings) and the
// lowest Mach limit of any of them (0: none).
const FIN_LOAD = 45000; // tail fins (N/m²): as tough as the moving surfaces, so a sideslip doesn't snap them
function wingStrength(parts) {
  let S = 0, vne = 0, mmax = 0;
  for (const p of parts) {
    const d = p.def;
    if (!d.wing || d.wing.control) continue;
    const W = wingAero(d);
    S += W.load * d.wing.area;
    vne = vne ? Math.min(vne, W.vne) : W.vne;
    if (W.mmax) mmax = mmax ? Math.min(mmax, W.mmax) : W.mmax;
  }
  return { S, vne, mmax };
}
function waveDrag(M, mcrit) { return smoothstep(mcrit, mcrit + 0.2, M) * (1 - 0.45 * smoothstep(1.2, 2.3, M)); }

// Thrust factor of an air-breathing engine for the air density and the airspeed along its axis.
function airThrust(a, rho, vA) {
  if (rho < MIN_AIR) return 0;
  let k = Math.min(1.3, Math.pow(rho / EARTH.rho0, 0.7));
  const v = Math.max(0, vA);
  switch (a.kind) {
    case 'jet': k *= vA < a.vmax ? 1 + 0.5 * v / a.vmax : Math.max(0, 1.5 * (1 - (vA - a.vmax) / 200)); break; // ram air helps at speed
    case 'fan': k *= vA < a.vmax ? 1 - 0.45 * v / a.vmax : Math.max(0, 0.55 * (1 - (vA - a.vmax) / 120)); break; // strong at take-off, fades with speed
    case 'ram': k *= smoothstep(a.vmin * 0.8, a.vmin, vA) * (vA < a.vmax ? 0.6 + (0.6 * (vA - a.vmin)) / (a.vmax - a.vmin) : Math.max(0, 1.2 * (1 - (vA - a.vmax) / 300))); break;
    default: k *= Math.min(1, a.v0 / Math.max(vA, 1)); // props and rotors: constant power above v0
  }
  return k;
}
// Speed of sound near the surface, dropping a little with height.
const SOUND_SPEED = { earth: 340, venus: 410, mars: 240, jupiter: 1100 };
function soundSpeed(b, alt) { return (SOUND_SPEED[b.id] || 300) * (1 - 0.13 * smoothstep(0, 11000, alt)); }
const SAS_MODES = ['hold', 'prograde', 'retrograde', 'radialOut', 'radialIn', 'target'];

// Pilot axes per kind, in part space: F is the nose, U the craft's up; right is F × U.
// `map` says what the three stick axes do: [W/S, A/D, Q/E]; `rate` is rad/s at full stick.
function pilotFrame(F, U, map, rate) { return { F: v3(...F), U: v3(...U), R: cross3(v3(...F), v3(...U)), map, rate }; }
const PILOT = {
  rocket: pilotFrame([0, 1, 0], [0, 0, 1], ['pitch', 'yaw', 'roll'], [1.1, 1.1, 1.5]),
  plane: pilotFrame([0, 1, 0], [-1, 0, 0], ['pitch', 'roll', 'yaw'], [0.9, 1.9, 0.45]),
  heli: pilotFrame([1, 0, 0], [0, 1, 0], ['pitch', 'roll', 'yaw'], [0.9, 1.0, 1.4]),
  car: pilotFrame([1, 0, 0], [0, 1, 0], ['pitch', 'roll', 'yaw'], [0.9, 1.2, 1.2]),
  tank: pilotFrame([1, 0, 0], [0, 1, 0], ['pitch', 'roll', 'yaw'], [0.25, 0.25, 0.25]), // (in the air only: running gear never lets the stick turn the hull)
  drone: pilotFrame([1, 0, 0], [0, 1, 0], ['pitch', 'roll', 'yaw'], [4.5, 4.5, 3]), // (the big update's drones: a helicopter's frame at the Acro rates; drone.js flies them)
  ship: pilotFrame([1, 0, 0], [0, 1, 0], ['pitch', 'roll', 'yaw'], [0.25, 0.25, 0.25]), // (the ships update: as the tank's, only reaction wheels in the air use it; the helm steers a ship, ship.js)
};
// How wheeled craft sit on the ground: planes on their belly side (+x), everything else on -y.
const DRIVE = { plane: pilotFrame([0, 1, 0], [-1, 0, 0]), other: pilotFrame([1, 0, 0], [0, 1, 0]) };

const _t1 = v3(), _t2 = v3(), _t3 = v3(), _t4 = v3();
const _ia = v3(), _ib = v3(), _ic = v3(); // (applyImpulse's)
// What a ground-update part (def.gv) keeps in a saved flight, on top of every part's fields; read back sanitised.
// (rounds: a rack's left, mrounds: a host's built-in stores'; roles: who sits in a host's crew seats now, role: a placed
// seat's: armour.js's stores and seat swaps)
const GV_SAVE = ['aimYaw', 'aimEl', 'mm', 'mods', 'broken', 'ko', 'stow', 'shellSel', 'rounds', 'mrounds', 'roles', 'role', 'docked', 'dAmmo', 'acN', 'acT']; // (docked: drones left in a bay, the big update; [WP9] dAmmo: a torpedo decoy's noisemakers left; [C2] acN, acT: a Hangar Deck's aircraft ready, and when each turning round is ready again)
const GV_ROLES = new Set(['driver', 'gunner', 'commander', 'loader', 'radio', 'dc']); // ([WP8] dc: a ship's damage-control party)
function gvSave(p, o, sea) {
  if (p.def.gv) for (const k of GV_SAVE) if (p[k] != null) o[k] = p[k];
  if (sea) for (const k of SEA_SAVE) if (p[k] != null && !((k === 'fire' || k === 'fireAt') && !(p.fire > 0))) o[k] = p[k]; // ([WP8] aboard a ship only)
  return o;
}
// [WP8] (the ships update) What a part aboard a ship keeps in a saved flight (Vessel.serialize, for a hydro vessel only):
// a hull part's holes and the water in it (wc: each of its compartments' when bulkheads cut it), a rudder's angle, a fire
// burning (a hull's where it was lit: fireAt); read back sanitised by seaLoad on any part (an old part never has them):
// holes finite, inside the part's box, of (0, HOLE.cap] m², a patch in [0, 1], at most HOLE.max; water within the hull's
// volume, a compartment's at least 0 (at most 64 of them); a rudder within ±60°; a fire on (1) or gone, a hull's place
// for it finite and in the part's box; where a damage-control party (its locker's, or a bridge crew's) has walked to
// along her (dcS, m)
const SEA_SAVE = ['holes', 'water', 'wc', 'rud', 'fire', 'fireAt', 'dcS'];
function seaLoad(p) {
  const d = p.def, H = typeof SHIP !== 'undefined' ? SHIP.HOLE : { cap: 20, max: 16 };
  if (!d.shull) { delete p.holes; delete p.water; delete p.wc; }
  else {
    if (Array.isArray(p.holes)) {
      const D = partDims(p), zc = partZ(p), hd = partDepth(p) / 2, m = 0.05;
      const ok = (h) => h && [h.x, h.y, h.z, h.a].every(Number.isFinite) && h.a > 0 && h.a <= H.cap && Math.abs(h.x - p.x) <= D.w / 2 + m && Math.abs(h.y - p.y) <= D.h / 2 + m && Math.abs(h.z - zc) <= hd + m;
      const L = p.holes.filter(ok).slice(0, H.max).map((h) => ({ x: h.x, y: h.y, z: h.z, a: h.a, t: Number.isFinite(h.t) ? h.t : 0, fix: Number.isFinite(h.fix) ? clamp(h.fix, 0, 1) : 0 }));
      if (L.length) p.holes = L; else delete p.holes;
    } else delete p.holes;
    if (Number.isFinite(p.water) && p.water > 0) p.water = Math.min(p.water, shullOf(d).vol); else delete p.water;
    if (p.water > 0 && Array.isArray(p.wc) && p.wc.length > 1 && p.wc.length <= 64 && p.wc.every((w) => Number.isFinite(w))) p.wc = p.wc.map((w) => Math.max(0, w)); else delete p.wc; // (Ship.groups' carryWater clamps each into its compartment)
  }
  if (!(Number.isFinite(p.rud) && (d.foil || d.steer || d.jet))) delete p.rud; else p.rud = clamp(p.rud, -60, 60);
  if (Number.isFinite(p.fire) && p.fire > 0 && d.gv) p.fire = Math.min(p.fire, 1); else delete p.fire;
  const a = p.fireAt;
  if (d.shull && p.fire > 0 && a && Number.isFinite(a.x) && Number.isFinite(a.y) && Number.isFinite(a.z)) { const D = partDims(p), zc = partZ(p), hd = partDepth(p) / 2; p.fireAt = { x: clamp(a.x, p.x - D.w / 2, p.x + D.w / 2), y: clamp(a.y, p.y - D.h / 2, p.y + D.h / 2), z: clamp(a.z, zc - hd, zc + hd) }; }
  else delete p.fireAt;
  if (!(Number.isFinite(p.dcS) && Math.abs(p.dcS) < 2000 && (d.control || (d.mods && d.mods.some((m) => m.role === 'dc'))))) delete p.dcS;
}
function gvLoad(p) {
  const d = p.def, w = d.weapon, set = (k, v) => { if (v === undefined) delete p[k]; else p[k] = v; };
  if (!d.gv) { for (const k of GV_SAVE) delete p[k]; return; } // (old parts never carry them)
  set('aimYaw', Number.isFinite(p.aimYaw) ? (Math.abs(p.aimYaw) <= Math.PI ? p.aimYaw : wrapAngle(p.aimYaw)) : undefined);
  set('aimEl', Number.isFinite(p.aimEl) ? clamp(p.aimEl, -Math.PI / 2, Math.PI / 2) : undefined);
  set('mm', cleanMm(p.mm, d));
  set('mods', Array.isArray(p.mods) && d.mods ? p.mods.slice(0, d.mods.length).map((x, i) => (Number.isFinite(x) ? clamp(x, 0, d.mods[i].hp || 1000) : null)) : undefined);
  set('broken', p.broken ? true : undefined);
  set('ko', p.ko ? true : undefined);
  set('stow', Number.isFinite(p.stow) ? clamp(Math.round(p.stow), 0, 100000) : undefined);
  set('rounds', d.rack && Number.isFinite(p.rounds) ? clamp(Math.round(p.rounds), 0, d.rack.rounds || 0) : d.store && Number.isFinite(p.rounds) ? clamp(Math.round(p.rounds), 0, d.store.rounds || 0) : undefined); // ([WP9] a ship's magazine: its rounds left)
  set('dAmmo', d.decoy && Number.isFinite(p.dAmmo) ? clamp(Math.round(p.dAmmo), 0, d.decoy.ammo || 0) : undefined); // ([WP9] a torpedo decoy's noisemakers left)
  set('mrounds', Array.isArray(p.mrounds) && d.mods ? d.mods.map((m, i) => (m.k === 'ammo' && Number.isFinite(p.mrounds[i]) ? clamp(Math.round(p.mrounds[i]), 0, m.rounds || 0) : null)) : undefined);
  set('roles', Array.isArray(p.roles) && d.mods ? d.mods.map((m, i) => (m.k === 'crew' && GV_ROLES.has(p.roles[i]) ? p.roles[i] : null)) : undefined);
  set('role', d.seat && GV_ROLES.has(p.role) ? p.role : undefined);
  set('docked', d.dock && Number.isFinite(p.docked) ? clamp(Math.round(p.docked), 0, d.dock.n) : undefined); // (a bay's drones left; none saved: full)
  const A = d.airGroup, acN = A && Number.isFinite(p.acN) ? clamp(Math.round(p.acN), 0, A.n) : undefined; // ([C2] a Hangar Deck's aircraft ready; none saved: full)
  set('acN', acN);
  set('acT', acN != null && Array.isArray(p.acT) ? p.acT.filter(Number.isFinite).slice(0, A.n - acN) : undefined); // ([C2] the flight's clock when each turning round is ready again)
  if (Array.isArray(p.acT) && !p.acT.length) delete p.acT;
  const sh = w && w.shells, q = p.shellSel;
  set('shellSel', sh && (typeof q === 'string' ? sh.includes(q) : Number.isInteger(q) && q >= 0 && q < sh.length) ? q : undefined);
}

// (the big update's damage model) What an old part of an aircraft keeps in a saved flight: p.cut, the half of a plain
// wing shot off (1 or -1, nothing else and on nothing else); fires are never saved. A knocked-out pilot's ko isn't
// saved either (gvLoad drops it from old parts): it comes back from the cockpit's own health, at 0 or under (only a
// knock-out leaves an old control part aboard there), so the restored craft is still without a pilot.
function airLoad(p) {
  const w = p.def.wing;
  if (!(w && !w.control && (p.cut === 1 || p.cut === -1))) delete p.cut;
  delete p.burn; delete p.burnBy; delete p.fireN;
  if (p.def.control && !p.def.gv && Number.isFinite(p.hp) && p.hp <= 0) p.ko = true;
}
// A helicopter without its tail rotor (v.tailLost): the reaction's share of the main rotor's thrust × its radius, and the
// spin (rad/s) it fades out at (death.js's DEATH.tailYaw, tailW: it loads after this file)
const DEATH_TAIL_YAW = 0.12, DEATH_TAIL_W = 3.2;
// Half a wing shot off (p.cut): besides the kept half's own lift, a roll towards the lost half of this many times the
// moment the kept half's lift gives with its aileron at rest, which no autopilot or law takes back with that aileron
// and the tail (hold had held most planes' wings level, rolling under 10°/s: now every plane rolls off at 75-280°/s
// within 2 s, as in War Thunder; death.test B9). It fades as the roll lifts the kept half out of the air's way.
const DEATH_CUT_ROLL = 2;

class Vessel {
  constructor(parts, adj, body) {
    this.parts = parts;
    this.adj = adj;
    this.body = body;
    this.x = 0; this.y = 0; this.z = 0; this.vx = 0; this.vy = 0; this.vz = 0;
    this.q = quat(); this.av = v3();
    this.throttle = 1;
    this.ctl = { v: 0, h: 0, r: 0 }; // stick: W/S, A/D, Q/E, each -1..1
    this.sas = 'hold';
    this.landed = false;
    this.splashed = false;
    this.contactTime = 0;
    this.restTime = 0;
    this.isDebris = false;
    this.stages = [];
    this.stageIdx = 0;
    this.name = 'Vessel';
    this.thrust = 0;
    this.maxHeat = 0;
    this.kind = 'rocket';
    this.brake = false;
    this.cmd = v3();      // control-surface command per part axis, -1..1
    this.surfAuth = v3(); // torque the control surfaces gave at full deflection last step
    this.aoa = null;
    this.lift = 0;
    this.airspeed = 0;
    this.mach = 0;
    this.dynP = 0;
    this.steer = 0;
    this.flaps = 0;       // 0..1, planes
    this.gearUp = false;  // retractable gear folded away
    this.brakeOut = 0;    // air brakes, 0..1
    this.rip = [];        // wings overstressed this step
    this.ripWhy = null;   // 'speed' when flutter tore one of them (else the load did)
    this.com = { x: 0, y: 0, z: 0 };
    this._loc = {};
    // the ground update's (rebuildGroups sets them; these defaults keep a vessel stepped before it safe)
    this.gv = false; this.gear = this.aimed = NO_GEAR; this.tg = this.tgOf = null; this.plated = false;
    this.cuas = this.docks = NO_GEAR; this.cdLow = false; this.dr = null; // (the big update's drones: counter-drone kit, bays, a drone's groups)
    // (the ships update's: hydro, it floats (a hull part aboard, or split off one that did); sh, its groups and state
    // (ship.js); hF, hT, the water's force and torque this step (part axes); ciws, its close-in guns)
    this.hydro = false; this.sh = null; this.hF = null; this.hT = null; this.ciws = NO_GEAR;
    this.recompute(true);
  }

  get control() { const C = this.shipLoops(); return findControlPart(C ? C.ctl : this.parts); } // [WP10b] (a ship: among her control parts alone, the same part)
  // The part a craft keeps when it splits (splitComponents, Flight.ripParts): its control part, else (the big update) a
  // knocked-out pilot still aboard, an old cockpit or cab at 0, so the limp hulk falls on as one with it; else none
  get keepPart() {
    const c = this.control;
    if (c) return c;
    let best = null;
    for (const p of this.parts) if (p.ko && p.def.control && !p.def.gv && (!best || p.def.control > best.def.control)) best = p;
    return best;
  }
  get pilot() { return PILOT[this.kind] || PILOT.rocket; }
  get drive() { return this.kind === 'plane' ? DRIVE.plane : DRIVE.other; }
  // The planar view of the attitude (2D fallback): the stack axis's angle in the XY plane, and spin about z.
  get rot() { const n = qrot(this.q, 0, 1, 0, _t4); return Math.atan2(-n.x, n.y); }
  set rot(a) { this.q = qaxis(0, 0, 1, a); }
  get w() { return this.av.z; }
  set w(v) { this.av = v3(0, 0, v); }

  // What recompute needs of a part that only its type, place, turn and depth decide (not its fuel or stores),
  // kept from step to step: a burning engine has recompute run every step. Redone when the part moves.
  partGeo(p, i) {
    const G = this._geo || (this._geo = []);
    let g = G[i];
    if (g && g.p === p && g.def === p.def && g.x === p.x && g.y === p.y && g.z === p.z && g.rot === p.rot) return g;
    const { w, h } = partDims(p), d = partDepth(p), r = partRect(p), Z = partZ(p);
    g = G[i] = { p, def: p.def, x: p.x, y: p.y, z: p.z, rot: p.rot, zc: partZc(p), zs: massZs(p), copies: partZs(p), d,
      kx: (h * h + d * d) / 12, ky: (w * w + d * d) / 12, kz: (w * w + h * h) / 12, l: r.l, r: r.r, b: r.b, t: r.t,
      off: !p.def.twinZ && Z !== 0, across: Math.abs(Z) + d / 2 }; // (off the centre line, and how far out across it reaches)
    return g;
  }
  recompute(initial) {
    const parts = this.parts, n = parts.length;
    if (this._geo && this._geo.length > n) this._geo.length = n;
    let m = 0, cx = 0, cy = 0, cz = 0;
    for (let i = 0; i < n; i++) {
      const p = parts[i], pm = partKg(p);
      m += pm; cx += pm * p.x; cy += pm * p.y; cz += pm * this.partGeo(p, i).zc;
    }
    cx /= m; cy /= m; cz /= m;
    if (!initial) {
      // keep parts fixed in space when the centre of mass moves
      const d = qrot(this.q, cx - this.com.x, cy - this.com.y, cz - (this.com.z || 0), _t1);
      this.x += d.x; this.y += d.y; this.z += d.z;
    }
    this.mass = m;
    this.com = { x: cx, y: cy, z: cz };
    // inertia tensor about the centre of mass: parts are boxes, their mass shared between their copies across
    // (zz: the copies' mean square offset from the centre of mass across, zm: their mean offset)
    let Ixx = 0, Iyy = 0, Izz = 0, Ixy = 0, Ixz = 0, Iyz = 0, minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < n; i++) {
      const p = parts[i], g = this._geo[i], pm = partKg(p), d = g.d, zs = g.zs, dx = p.x - cx, dy = p.y - cy;
      let zz = 0, zm = 0;
      for (const z of zs) { zz += (z - cz) * (z - cz); zm += z - cz; }
      zz /= zs.length; zm /= zs.length;
      for (const z of g.copies) { minZ = Math.min(minZ, z - d / 2); maxZ = Math.max(maxZ, z + d / 2); } // (its partBoxes)
      Ixx += pm * (g.kx + dy * dy + zz);
      Iyy += pm * (g.ky + dx * dx + zz);
      Izz += pm * (g.kz + dx * dx + dy * dy);
      Ixy -= pm * dx * dy; Ixz -= pm * dx * zm; Iyz -= pm * dy * zm;
      minX = Math.min(minX, g.l); maxX = Math.max(maxX, g.r); minY = Math.min(minY, g.b); maxY = Math.max(maxY, g.t);
    }
    Ixx = Math.max(Ixx, 1); Iyy = Math.max(Iyy, 1); Izz = Math.max(Izz, 1);
    // the inverse by blocks: the x-y block's own, then z through its Schur complement s (so with nothing off
    // the centreline, xz = yz = 0, it is exactly the x-y block's inverse and 1/Izz)
    const det = Ixx * Iyy - Ixy * Ixy || 1, axx = Iyy / det, ayy = Ixx / det, axy = -Ixy / det;
    const ux = axx * Ixz + axy * Iyz, uy = axy * Ixz + ayy * Iyz, s = Math.max(Izz - (Ixz * ux + Iyz * uy), 1e-3);
    this.I = { xx: Ixx, yy: Iyy, zz: Izz, xy: Ixy, xz: Ixz, yz: Iyz,
      ixx: axx + (ux * ux) / s, iyy: ayy + (uy * uy) / s, ixy: axy + (ux * uy) / s, izz: 1 / s, ixz: -ux / s, iyz: -uy / s };
    this.inertia = Math.max(Ixx, Iyy, Izz);
    this.bounds = { minX, maxX, minY, maxY, minZ, maxZ };
    this.width = maxX - minX;
    // a rocket is round about its stack: parts out across the blueprint widen it as much as ones beside it
    let r = 0;
    for (let i = 0; i < n; i++) if (this._geo[i].off) r = Math.max(r, this._geo[i].across);
    this.across = Math.max(this.width, 2 * r);
    this.depth = maxZ - minZ;
  }
  // I·v and I⁻¹·v in part axes (o may be v)
  mulI(v, o = v3()) {
    const I = this.I, x = I.xx * v.x + I.xy * v.y + I.xz * v.z, y = I.xy * v.x + I.yy * v.y + I.yz * v.z, z = I.xz * v.x + I.yz * v.y + I.zz * v.z;
    o.x = x; o.y = y; o.z = z; return o;
  }
  mulInvI(v, o = v3()) {
    const I = this.I, x = I.ixx * v.x + I.ixy * v.y + I.ixz * v.z, y = I.ixy * v.x + I.iyy * v.y + I.iyz * v.z, z = I.ixz * v.x + I.iyz * v.y + I.izz * v.z;
    o.x = x; o.y = y; o.z = z; return o;
  }
  // I⁻¹·v for a vector in sim axes
  invIWorld(v, o = v3()) { qunrot(this.q, v.x, v.y, v.z, o); this.mulInvI(o, o); return qrot(this.q, o.x, o.y, o.z, o); }
  bodyAV(o = v3()) { return qunrot(this.q, this.av.x, this.av.y, this.av.z, o); }

  // [WP10b] A ship's lists for the loops over every part that physicsStep runs each step and that do nothing for nearly
  // all of hers (reaction wheels, props and rotors, chutes, the control parts the helm is found among, her parts' heat
  // at sea): null for every other craft (only kind 'ship' with her ship.js groups has them), so theirs run as ever. Made
  // from this.parts in its own order, so each loop meets the very parts it met over the whole array, in the same order,
  // and sums the same, bit for bit; made again whenever the parts or their joints change (rebuildGroups, which splits
  // and breakage call) or this.parts is not the array, or the length, they were made from. cool: at the last step's
  // heat every part was at AMBIENT_T exactly and none burned (updateHeat); eng: an engine in any of her fuel groups
  // (rebuildGroups' this.groups, which only it makes: applyEngines). (At sea a ship's 6-43 parts went through these
  // loops every step for nothing: 8-36 % of a computer's ship's physics under the LOD, where her water's forces are held
  // three steps in four, 30-36 % of a frigate's or a destroyer's; 5-18 % of the player's own, her forces every step)
  shipLoops() {
    if (!this.sh || this.kind !== 'ship') return null;
    const P = this.parts;
    let C = this._shl;
    if (C && C.parts === P && C.n === P.length) return C;
    C = this._shl = { parts: P, n: P.length, rw: 0, air: [], chutes: [], ctl: [], cool: false, groups: this.groups, eng: !this.groups || this.groups.some((g) => g.engines.length > 0) };
    for (const p of P) {
      if (p.def.torque) C.rw += p.def.torque; // (physicsStep's sum, in its order)
      if (p.def.air && p.def.air.kind !== 'jet') C.air.push(p); // (spinRotors')
      if (p.def.chute) C.chutes.push(p);
      if (p.def.control) C.ctl.push(p); // (findControlPart's)
    }
    return C;
  }

  rebuildGroups() {
    if (this._shl) this._shl = null; // [WP10b] (a ship's lists made again: shipLoops)
    this.groups = fuelGroups(this.parts, this.adj);
    this.byId = new Map(this.parts.map((p) => [p.id, p]));
    // the ground update's parts: running gear (tracks, armoured wheels), turret groups and aimed parts, armour
    this.gv = this.parts.some((p) => p.def.gv);
    this.gear = this.gv && isGround(this.kind) ? this.parts.filter((p) => p.def.track || p.def.awheel) : NO_GEAR; // (on an aircraft or a rocket: only a box, so the stick still flies it)
    this.plated = this.gv;
    // (the big update's drones) counter-drone kit, drone bays, and a working Drone Radar (its radars see low drones)
    this.cuas = this.gv ? this.parts.filter((p) => p.def.cuas) : NO_GEAR;
    this.docks = this.gv ? this.parts.filter((p) => p.def.dock) : NO_GEAR;
    this.cdLow = this.gv && this.parts.some((p) => p.def.searchRadar && p.def.searchRadar.low && !p.broken);
    for (const p of this.cuas) if (p.def.cuas.gun && p.ammo == null) p.ammo = p.def.cuas.gun.ammo; // (an anti-drone gun's rounds, saved as every part's)
    this.ciws = this.gv ? this.parts.filter((p) => p.def.ciws) : NO_GEAR; // (the ships update: close-in guns that fire by themselves, any kind)
    if (this.gv) Aim.groups(this); else { this.aimed = NO_GEAR; this.tg = this.tgOf = null; }
    let top = null; // the nose: the part furthest up the centreline (not a pod or a store out on a wing, nor a radar set inside it)
    for (const p of this.parts) if (!innerRadar(p.def) && partZs(p).length === 1 && Math.abs(partZc(p)) < partDepth(p) / 2 && (!top || partRect(p).t > partRect(top).t)) top = p;
    this.noseAero = !!(top && (top.def.aero || top.def.chute));
    this.wheels = this.parts.filter((p) => p.def.wheel);
    this.fins = this.parts.filter((p) => p.def.fin);
    this.wings = this.parts.filter((p) => p.def.wing);
    this.vtails = this.parts.filter((p) => p.def.shape === 'vtail');
    this.airbrakes = this.parts.filter((p) => p.def.airbrake);
    this.vecs = this.parts.filter((p) => p.def.vec2d); // flat vectoring nozzles
    this.hasFlaps = this.wings.some((p) => p.def.wing.flaps);
    this.hasRetract = this.wheels.some((p) => p.def.wheel.retract);
    this.noseSharp = !!(top && top.def.sharp);
    this.aircraft = this.wings.length > 0 && this.kind !== 'tank' && this.kind !== 'ship'; // (a ship with wings is never flown as a plane)
    this.mainWing = this.wings.reduce((m, p) => (!p.def.wing.control && (!m || p.def.wing.area > m.def.wing.area) ? p : m), null);
    // (a plane's wing with vortex lift lifts most a little past its own stall: that angle, and that lift)
    const plane = this.kind === 'plane', mwA = this.mainWing && wingAero(this.mainWing.def, plane);
    this.stallAoA = mwA ? (plane && mwA.vortex ? mwA.aMax : mwA.stall) : 0.3;
    this.wingStall = mwA ? mwA.stall : 0.3; // (its own stall, without the vortex lift: the instructor keeps near it)
    this.clS = 0; // area x lift coefficient at the stall, all the (non-control) wings together
    for (const p of this.wings) if (!p.def.wing.control) { const W = wingAero(p.def, plane), A = p.def.wing.area * (p.cut ? 0.5 : 1); this.clS += plane && W.vortex ? A * W.clMax : A * W.slope * W.stall; } // (p.cut: half of it shot off, death.js)
    const ws = wingStrength(this.parts);
    this.wingS = ws.S; this.vne = ws.vne; this.mmax = ws.mmax;
    this.rotors = this.parts.filter((p) => p.def.air && p.def.air.kind === 'rotor');
    this.tailRotors = this.parts.filter((p) => p.def.shape === 'tailrotor');
    if (this.kind === 'drone') Drone.groups(this); else this.dr = null; // (a drone's controller, links, cameras, battery, motors: drone.js)
    // (the ships update) a hull part aboard, or split off a craft that floated: it floats (ship.js: its rings, compartments,
    // screws and rudders). Without one the sea stays the old solid floor and nothing in ship.js runs
    this.hydro = this.parts.some((p) => p.def.hull) || !!this.hydroFrom;
    if (this.hydro && typeof Ship !== 'undefined') Ship.groups(this); else this.sh = null;
    this.recompute(false);
    this.computeAreas();
    this.computeHull();
  }

  // Projected areas seen along each part axis. Each slice through the craft sums the parts it cuts;
  // wings carry their own drag. A round part fills 0.785 of its box seen head-on; def.fill says how much
  // of it a shaped body fills (the lofted look-alikes work it out from their sections).
  computeAreas() {
    const D = this.parts.filter((p) => !p.def.wing && !p.def.wheel && !innerRadar(p.def) && !p.def.inHull) // (a radar set sits inside a nose, the Catalyna's upper hull over her hull's box: no area of their own)
      .map((p) => ({ p, d: partDims(p), dep: p.def.wheel ? 0.25 : partDepth(p), round: ROUND3D.has(p.def.shape) }));
    let ax = 0, ay = 0, az = 0;
    for (const s of D) {
      let fx = 0, fy = 0;
      for (const o of D) {
        if (Math.abs(o.p.y - s.p.y) < o.d.h / 2) fy += o.d.w * o.dep * (o.round ? 0.785 : o.p.def.fill || 1); // (fill: how much of its box a faceted body fills)
        if (Math.abs(o.p.x - s.p.x) < o.d.w / 2) fx += o.d.h * o.dep;
      }
      ax = Math.max(ax, fx); ay = Math.max(ay, fy);
      az += s.d.w * s.d.h * (s.p.def.fin || s.p.def.shape === 'vtail' ? 0.5 : 0.85);
    }
    this.area = v3(Math.max(ax, 0.5), Math.max(ay, 0.5), Math.max(az, 0.5));
    this.areaFront = this.area.y;
    // landing gear hanging in the wind (folded retractable gear doesn't count)
    this.gearDrag = 0; this.gearDragFixed = 0;
    for (const p of this.wheels) {
      const r = wheelGeom(p).r, k = 0.5 * r * massZs(p).length;
      this.gearDrag += k; if (!p.def.wheel.retract) this.gearDragFixed += k;
    }
    // (the big update) a drone's drag area, part by part (each part's own cda; wings carry their own)
    this.droneCdA = 0;
    if (this.kind === 'drone') for (const p of this.parts) if (!p.def.wing) this.droneCdA += (p.def.cda != null ? p.def.cda : 0.6 * partDims(p).w * partDepth(p)) * partZs(p).length;
  }

  // Points the ground can touch, in part space: the corners of each part's box (a diamond around a round
  // part's ends) and every wheel's centre and radius, at the depth of each copy of the part (both sides of a
  // pair, both wheels of an axle). Rocket legs and fins stand in fours around the stack: each also gets a copy
  // turned 90° about the stack's axis. Ground-update parts: tracks and armoured wheels add running-gear points
  // (Gear.points) to the wheels', inner parts (inside a hull) none, and a part with an outline its corners.
  computeHull() {
    const pts = [], wheels = [], radial = this.kind === 'rocket';
    const add = (p, x, y, z) => {
      for (const o of partZs(p)) {
        const zz = z + o;
        pts.push({ p, x, y, z: zz });
        if (radial && (p.def.leg || p.def.fin)) pts.push({ p, x: zz, y, z: -x });
      }
    };
    for (const p of this.parts) {
      if (innerRadar(p.def)) continue; // (a radar set inside a nose: no corners of its own)
      if (p.def.shull) { shullPts(p, add); continue; } // (the ships update's hull segments: their rings' keel, deck edges and waterline)
      if (p.def.wheel) {
        const g = wheelGeom(p);
        for (const z of massZs(p)) wheels.push({ p, x: g.x, y: g.y, z, r: g.r, retract: !!p.def.wheel.retract });
        continue;
      }
      if (p.def.gv) {
        const d = p.def;
        if ((d.track || d.awheel) && this.gear.length) { Gear.points(p, wheels, this.com.z || 0); continue; }
        if (d.inner) continue;
        if (d.outline) {
          const hd = partDepth(p) / 2;
          for (const [fx, fy] of d.outline) { const c = partPt(p, fx * d.w, fy * d.h); add(p, c.x, c.y, -hd); add(p, c.x, c.y, hd); }
          continue;
        }
      }
      const ax = partAxis(p), px = ax.y, py = -ax.x, hl = p.def.h / 2, hw = p.def.w / 2, hd = partDepth(p) / 2;
      const round = ROUND3D.has(p.def.shape);
      for (const s of [-1, 1]) {
        const ex = p.x + ax.x * s * hl, ey = p.y + ax.y * s * hl;
        if (round) { add(p, ex + px * hw, ey + py * hw, 0); add(p, ex - px * hw, ey - py * hw, 0); add(p, ex, ey, hw); add(p, ex, ey, -hw); }
        else for (const a of [-1, 1]) for (const c of [-1, 1]) add(p, ex + px * hw * a, ey + py * hw * a, hd * c);
      }
    }
    this.hull = pts;
    this.wheelPts = wheels;
    const D = this.drive, along = wheels.map((k) => k.x * D.F.x + k.y * D.F.y);
    this.wheelbase = wheels.length ? Math.max(1, Math.max(...along) - Math.min(...along)) : 1;
    // how far the craft reaches from its centre of mass
    const c = this.com, cz = c.z || 0;
    let reach = 0;
    for (const k of pts) reach = Math.max(reach, Math.hypot(k.x - c.x, k.y - c.y, k.z - cz));
    for (const k of wheels) reach = Math.max(reach, Math.hypot(k.x - c.x, k.y - c.y, k.z - cz) + k.r);
    this.reach = reach + 0.5;
  }

  // Local (part space) -> position relative to body centre.
  toWorld(lx, ly, lz = 0) {
    const d = qrot(this.q, lx - this.com.x, ly - this.com.y, lz - (this.com.z || 0));
    d.x += this.x; d.y += this.y; d.z += this.z;
    return d;
  }
  toLocal(wx, wy, wz = 0) {
    const d = qunrot(this.q, wx - this.x, wy - this.y, wz - this.z);
    d.x += this.com.x; d.y += this.com.y; d.z += this.com.z || 0;
    return d;
  }
  // A part-space direction in sim axes.
  axis(x, y, z, o = v3()) { return qrot(this.q, x, y, z, o); }
  // Velocity of a point given as an offset from the centre of mass (sim axes).
  pointVel(r, o = v3()) {
    const a = this.av;
    o.x = this.vx + a.y * r.z - a.z * r.y; o.y = this.vy + a.z * r.x - a.x * r.z; o.z = this.vz + a.x * r.y - a.y * r.x;
    return o;
  }

  radius() { return Math.hypot(this.x, this.y, this.z); }
  altitude() { return this.radius() - this.body.radius; }
  speed() { return Math.hypot(this.vx, this.vy, this.vz); }
  // Vertical speed (positive = climbing).
  vSpeed() { const r = this.radius() || 1; return (this.x * this.vx + this.y * this.vy + this.z * this.vz) / r; }
  surfaceSpot() { return Terrain.locate(this.body, this.x, this.y, this.z, this._loc); }
  groundHeight() { const L = this.surfaceSpot(); return Terrain.surfaceAt(this.body, L.a, L.z); }
  // Height of the craft's lowest point above the ground below it.
  groundAltitude() {
    const r = this.radius(), ux = this.x / r, uy = this.y / r, uz = this.z / r, cz = this.com.z || 0;
    let low = 0;
    for (const k of this.hull) {
      const o = qrot(this.q, k.x - this.com.x, k.y - this.com.y, k.z - cz, _t1);
      low = Math.min(low, o.x * ux + o.y * uy + o.z * uz);
    }
    for (const k of this.wheelPts) {
      if (k.retract && this.gearUp) continue;
      const o = qrot(this.q, k.x - this.com.x, k.y - this.com.y, k.z - cz, _t1);
      low = Math.min(low, o.x * ux + o.y * uy + o.z * uz - k.r);
    }
    return r + low - this.body.radius - this.groundHeight();
  }

  hasFuelFor(p) {
    if (p.def.solid) return p.fuel > 0.01;
    const g = this.groups.find((g) => g.engines.includes(p));
    return g && g.tanks.some((t) => t.fuel > 0.01);
  }

  // Thrust (part axes) and its torque this step; also burns propellant. vb is the velocity in part axes.
  applyEngines(dt, rho, vb, sim) {
    // [WP10b] a ship with no engine in any of her fuel groups (every stock one: her screws are ship.js's): the loop below
    // would fire, burn and change nothing, and give these zeros
    const SL = this.shipLoops();
    if (SL && !SL.eng && SL.groups === this.groups) return { F: v3(), T: v3(), total: 0, gimbal: 0, gimbalZ: 0, rotorTorque: 0 };
    const F = v3(), T = v3();
    let gimbal = 0, gimbalZ = 0, rotorTorque = 0, total = 0;
    const pressure = clamp(rho / EARTH.rho0, 0, 1);
    let changed = false;
    // thrust along the part's axis (in the blueprint plane) from where it sits, r × F: an engine out on one
    // wing also yaws the nose away from it
    const fire = (e, f) => {
      const a = partAxis(e), rx = e.x - this.com.x, ry = e.y - this.com.y, rz = partZc(e) - (this.com.z || 0);
      F.x += a.x * f; F.y += a.y * f; total += f;
      T.x -= rz * a.y * f; T.y += rz * a.x * f; T.z += (rx * a.y - ry * a.x) * f;
      const n = partPt(e, 0, -e.def.h / 2);
      // (vec2d: a flat nozzle swivels only in the blueprint plane, so it turns the craft about z alone: a plane's pitch)
      if (e.def.vec2d) gimbalZ += f * Math.sin(e.def.gimbal || 0) * Math.abs((this.com.x - n.x) * a.x + (this.com.y - n.y) * a.y);
      else gimbal += f * Math.sin(e.def.gimbal || 0) * Math.abs((this.com.x - n.x) * a.x + (this.com.y - n.y) * a.y);
    };
    for (const g of this.groups) {
      if (g.solid) {
        const e = g.engines[0];
        e.firing = 0;
        if (!e.active) continue;
        if (e.fuel <= 0.01) { e.flameout = true; continue; }
        const f = e.def.thrust * 1000;
        const isp = lerp(e.def.ispVac, e.def.ispSL, pressure);
        const use = (f / (isp * G0)) * dt;
        const k = Math.min(1, e.fuel / use);
        e.fuel = Math.max(0, e.fuel - use * k);
        fire(e, f * k);
        e.firing = k;
        changed = true;
        continue;
      }
      let fuel = 0;
      for (const t of g.tanks) fuel += t.fuel;
      let demand = 0;
      const firing = [];
      for (const e of g.engines) {
        e.firing = 0;
        if (!e.active) continue;
        if (fuel <= (this.kind === 'drone' ? 1e-6 : 0.01)) { e.flameout = true; continue; } // (a drone's battery: kg = kWh, so it runs to the last milliwatt-hour)
        e.flameout = false;
        let f = e.def.thrust * 1000 * this.throttle, abK = 0;
        e.ab = 0;
        if (e.def.air) {
          const a = partAxis(e), k = airThrust(e.def.air, rho, vb.x * a.x + vb.y * a.y);
          if (k <= 0) {
            if (!e.noAir && sim && !this.isDebris) sim.toast(rho >= MIN_AIR && e.def.air.kind === 'ram' ? `${e.def.name}: too slow to light (needs ${Math.round(e.def.air.vmin * 3.6)} km/h)` : `${e.def.name}: no air to breathe`, 'warn');
            e.noAir = true;
            continue;
          }
          e.noAir = false;
          f *= k;
          if (e.hp != null && hasCombat()) f *= Combat.engineK(e); // a damaged engine gives less
          // the afterburner lights above 90% throttle
          if (e.def.air.ab && this.throttle > 0.9) { abK = (this.throttle - 0.9) / 0.1; f *= 1 + (e.def.air.ab - 1) * abK; e.ab = abK; }
        }
        if (f <= 0) continue;
        const isp = lerp(e.def.ispVac, e.def.ispSL, pressure) / (1 + 1.6 * abK);
        demand += (f / (isp * G0)) * dt;
        firing.push([e, f]);
      }
      if (!firing.length) continue;
      const scale = demand > fuel ? fuel / demand : 1;
      for (const t of g.tanks) t.fuel = Math.max(0, t.fuel - demand * scale * (t.fuel / fuel));
      for (const [e, f] of firing) {
        fire(e, f * scale);
        e.firing = Math.min(1, (f * scale) / (e.def.thrust * 1000));
        if (e.def.air && e.def.air.torque) rotorTorque += e.def.air.torque * Math.min(1, e.firing * 1.5);
        // a single propeller twists the plane the other way (a twin pair turns in opposite directions, and so
        // does one on the left wing, so a mirrored pair cancels out)
        if (e.def.air && e.def.air.kind === 'prop' && !e.def.twinZ && !e.def.contra) { const a = partAxis(e), tq = -0.035 * f * scale * (e.def.w / 2) * (partZ(e) < -0.01 ? -1 : 1); T.x += a.x * tq; T.y += a.y * tq; }
        // (the big update) a helicopter without its tail rotor: the main rotor's reaction turns the craft, less the faster
        // it already spins (nothing at DEATH_TAIL_W rad/s about the rotor's axis), less with the throttle down
        if (this.tailLost && e.def.air && e.def.air.kind === 'rotor') {
          const a = partAxis(e), w = this.bodyAV(v3()), wa = w.x * a.x + w.y * a.y, tq = DEATH_TAIL_YAW * f * scale * (e.def.w / 2) * Math.max(0, 1 - wa / DEATH_TAIL_W);
          T.x += a.x * tq; T.y += a.y * tq;
        }
      }
      changed = true;
    }
    if (changed) this.recompute(false);
    return { F, T, total, gimbal, gimbalZ, rotorTorque };
  }

  // Props, rotors and tail rotors wind up and down; wheels spin from their ground speed in ground().
  spinRotors(dt) {
    let main = 0;
    const C = this.shipLoops(); // [WP10b] (a ship: her props and rotors alone, in order; most have none)
    for (const p of C ? C.air : this.parts) {
      const a = p.def.air;
      if (!a || a.kind === 'jet') continue;
      const want = (p.firing || 0) * (a.kind === 'rotor' ? 28 : 45);
      p.rpm = (p.rpm || 0) + (want - (p.rpm || 0)) * Math.min(1, dt * 1.2);
      p.spin = ((p.spin || 0) + p.rpm * dt) % TAU;
      if (a.kind === 'rotor') main = Math.max(main, p.rpm / 28);
    }
    for (const p of this.tailRotors) {
      p.firing = main;
      p.spin = ((p.spin || 0) + main * 120 * dt) % TAU;
    }
  }

  // Direction (sim axes) the autopilot wants the stack's axis to point, or null to just hold.
  sasHeading(sim) {
    const r = this.radius();
    switch (this.sas) {
      case 'prograde': case 'retrograde': {
        const s = this.speed();
        if (s < 0.5) return null;
        const k = this.sas === 'prograde' ? 1 / s : -1 / s;
        return v3(this.vx * k, this.vy * k, this.vz * k);
      }
      case 'radialOut': return v3(this.x / r, this.y / r, this.z / r);
      case 'radialIn': return v3(-this.x / r, -this.y / r, -this.z / r);
      case 'target': {
        const t = sim && sim.target;
        if (!t) return null;
        const tp = bodyPos(t, sim.time), bp = bodyPos(this.body, sim.time);
        return norm3(v3(tp.x - bp.x - this.x, tp.y - bp.y - this.y, -this.z));
      }
      default: return null;
    }
  }

  // Pitch above the horizon and bank of the pilot frame (radians; bank > 0 = right wing down).
  attitude() {
    const P = this.pilot, r = this.radius(), ux = this.x / r, uy = this.y / r, uz = this.z / r;
    const F = qrot(this.q, P.F.x, P.F.y, P.F.z, _t1), U = qrot(this.q, P.U.x, P.U.y, P.U.z, _t2), R = qrot(this.q, P.R.x, P.R.y, P.R.z, _t3);
    return {
      pitch: Math.asin(clamp(F.x * ux + F.y * uy + F.z * uz, -1, 1)),
      bank: Math.atan2(-(R.x * ux + R.y * uy + R.z * uz), U.x * ux + U.y * uy + U.z * uz),
    };
  }

  // Angular velocity (part axes) the craft should turn at: pilot, autopilot, attitude hold or rover
  // levelling. null leaves it free.
  turnTarget(sim, engF, dt = 1 / 120) {
    if (this.gear.length) return null; // (running gear rights the hull itself: Gear.ground)
    if (this.sh && this.kind === 'ship') return null; // (the ships update: a ship's rudders steer her, not reaction torques: Ship.pre)
    const P = this.pilot, c = this.ctl, wb = this.bodyAV();
    this.planeLaw = false; this.pitchLimit = null; this.limitOver = false; // (set below: a plane flown by its own laws; what held its pull back, and whether it is past it)
    const aimWas = this._aimOn; this._aimOn = false; // (was the instructor flying it last step: else it starts afresh)
    const onWheels = this.wheelsDown && this.canDrive;
    // pilot-frame rates: pitch (+ nose up), roll (+ right wing down), yaw (+ nose right); null = no input
    const want = { pitch: null, roll: null, yaw: null };
    const heli = this.kind === 'heli' && !this.aircraft;
    if (heli) {
      // helicopters: the stick sets how far the craft leans (and returns it level when let go); Q/E turn
      const at = this.attitude();
      want.pitch = clamp((-c.v * 0.42 - at.pitch) * 1.8, -0.9, 0.9);
      want.roll = clamp(wrapAngle(c.h * 0.42 - at.bank) * 1.8, -0.9, 0.9);
      want.yaw = c.r * P.rate[2];
    } else if (!onWheels) {
      const ins = [-c.v, c.h, c.r];
      for (let i = 0; i < 3; i++) if (ins[i]) want[P.map[i]] = ins[i] * P.rate[i];
    }
    const cur = { pitch: dot3(wb, P.R), roll: dot3(wb, P.F), yaw: -dot3(wb, P.U) };
    this.qNow = cur.pitch; // (a plane's AoA limit leads by how fast the AoA is growing)
    const anyInput = heli ? !!(c.v || c.h || c.r) : want.pitch != null || want.roll != null || want.yaw != null;
    const toBody = (w) => {
      const o = v3();
      for (const [k, ax, s] of [['pitch', P.R, 1], ['roll', P.F, 1], ['yaw', P.U, -1]]) {
        const val = (w[k] == null ? cur[k] : w[k]) * s;
        o.x += ax.x * val; o.y += ax.y * val; o.z += ax.z * val;
      }
      return o;
    };
    if (this.kind === 'drone') return toBody(this.aircraft ? Drone.wingTurn(this, c, dt) : Drone.turn(this, c, dt)); // (the big update: a drone's own laws, drone.js)
    if (want.pitch != null) this.holdPitch = null;
    if (want.roll != null) this.holdBank = null;

    // rovers and cars level themselves to the ground while driving or bouncing over bumps
    const rover = this.wheels.length && !this.aircraft && this.kind !== 'plane' && this.kind !== 'heli' && this.sas === 'hold' && !anyInput
      && (this.wheelsDown || (engF === 0 && this.groundAltitude() < 40));
    this.righting = false;
    if (rover) {
      const L = this.surfaceSpot(), n = Terrain.normalAt(this.body, L.a, L.z), D = this.drive;
      const u = qrot(this.q, D.U.x, D.U.y, D.U.z), ax = cross3(u, n), k = this.wheelsDown ? 1.2 : 2.5;
      // a craft on its side or roof, nearly stopped, gets a hand back onto its wheels
      this.righting = dot3(u, n) < 0.5 && this.speed() < 4 && this.groundAltitude() < 3;
      const w = qunrot(this.q, ax.x * k, ax.y * k, ax.z * k);
      const keep = dot3(wb, D.U) - dot3(w, D.U); // leave the heading to the wheels
      return v3(clamp(w.x + D.U.x * keep, -1.2, 1.2), clamp(w.y + D.U.y * keep, -1.2, 1.2), clamp(w.z + D.U.z * keep, -1.2, 1.2));
    }
    // a plane flown by hand (the Off button: 'manual') or by its instructor ('aim', the mouse aim): their own laws, and
    // hold's on the ground (PR #40). The bare stick, 'off', is the AI's.
    // (the keys in Aim: the manual law within hold's limits; on the runway the circle steers: aimSteer)
    if (this.aircraft && this.kind === 'plane' && (this.sas === 'manual' || this.sas === 'aim')) {
      this.planeLaw = true; this.rollReleased(c); this.aimSteer = 0;
      const aim = this.sas === 'aim';
      if (this.gnd()) { this._aimRwy = true; return toBody(this.planeTarget(aim && !anyInput ? this.aimRunway(want) : want, c, dt)); }
      if (anyInput || !aim || !this.aimDir) { this._aimRwy = false; return toBody(this.manualTarget(c, aim)); }
      this._aimOn = true;
      const t = this.aimTarget(dt, !aimWas, this._aimRwy);
      this._aimRwy = false;
      return toBody(t);
    }
    if (this.sas === 'off') return anyInput ? toBody(want) : null;
    const head = this.sasHeading(sim);
    if (head && !heli) {
      const n = qrot(this.q, 0, 1, 0, _t1), ax = cross3(n, head, v3()), s = len3(ax), ang = Math.atan2(s, dot3(n, head));
      const k = s > 1e-9 ? Math.min(ang * 2.2, 1.1) / s : 0;
      const w = qunrot(this.q, ax.x * k, ax.y * k, ax.z * k);
      w.y = 0; // no roll
      if (!anyInput) return w;
      const pw = { pitch: dot3(w, P.R), roll: dot3(w, P.F), yaw: -dot3(w, P.U) };
      for (const k2 in want) if (want[k2] == null) want[k2] = pw[k2];
      return toBody(want);
    }
    if (this.chuteOpen) return anyInput ? toBody(want) : null;
    if (heli) return toBody(want);
    if (this.aircraft) {
      if (this.kind === 'plane') { this.planeLaw = true; this.rollReleased(c); }
      return toBody(this.planeTarget(want, c, dt));
    }
    for (const k in want) if (want[k] == null) want[k] = 0;
    return toBody(want);
  }

  // The plane autopilot, on top of the pilot's stick. The rudder keeps every turn coordinated (Q/E still yaw).
  //   hold: keep the pitch and bank the pilot lets go at.
  //   level: wings level and hold the altitude (pitch with the stick, let go to hold the new height).
  //   heading: hold the altitude and a compass heading; A/D turn the heading instead of rolling.
  // In every mode it won't pull much past 8 g (or push past -3 g) and lowers the nose before the wing
  // stalls. 'off' (handled before this) is the bare stick: no help at all.
  planeTarget(want, c, dt) {
    const at = this.attitude(), V = Math.max(this.speed(), 20), mode = this.sas, plane = this.kind === 'plane';
    if (plane) { if (want.pitch != null && c.v) want.pitch = -c.v * PLANE_Q; if (want.yaw != null && c.r) want.yaw = c.r * PLANE_R; } // (a plane's own stick rates)
    // the ailerons roll it more gently when slow (a plane's: as fast as its own ailerons allow, rollRate), and while
    // the plane is already sliding sideways: a roll faster than the rudder can follow (adverse yaw) skids it out of control
    if (want.roll != null) {
      const sk = clamp(1 - (Math.abs(this.slip || 0) - 0.12) / 0.2, 0.25, 1);
      if (plane) want.roll = c.h * this.rollRate() * sk; else want.roll *= clamp(V / 110, 0.5, 1) * sk;
    }
    if (mode === 'level' || mode === 'heading') {
      const alt = this.altitude(), vs = this.vSpeed();
      if (want.pitch != null || this.altHold == null) { this.altHold = alt; this.pitchHold = at.pitch; }
      if (want.pitch == null) {
        // an attitude loop: the pitch to hold creeps until the climb angle matches what the altitude
        // error asks for, and leads by the error itself, so heavy planes don't porpoise
        const vsW = clamp((this.altHold - alt) * 0.2, -12, 12);
        const err = Math.asin(clamp(vsW / V, -0.5, 0.5)) - Math.asin(clamp(vs / V, -1, 1));
        this.pitchHold = clamp(this.pitchHold + err * 0.6 * dt, -0.35, 0.45);
        const turn = Math.max(0, 1 / Math.max(0.3, Math.cos(at.bank)) - 1) * 0.06; // a banked turn needs the nose a touch higher
        want.pitch = clamp((this.pitchHold + err * 0.5 + turn - at.pitch) * 1.5, -0.3, 0.3);
        // the vintage version only glanced at the climb rate now and then, and overreacted every time
        if (Silly.on('ogAutopilot')) {
          this.ogT = (this.ogT || 0) - dt;
          if (this.ogT <= 0) { this.ogT = 0.8; this.ogCmd = clamp((vsW - vs) * 0.1, -0.15, 0.15); }
          want.pitch = this.ogCmd;
        }
      }
      if (mode === 'heading') {
        const hdg = this.heading();
        if (this.hdgHold == null) this.hdgHold = hdg;
        if (c.h) this.hdgHold = wrapAngle(this.hdgHold + c.h * 0.3 * dt);
        const bankW = clamp(wrapAngle(this.hdgHold - hdg) * 1.5, -0.45, 0.45);
        want.roll = clamp(wrapAngle(bankW - at.bank) * 1.6, -0.7, 0.7);
      } else if (want.roll == null) want.roll = clamp(wrapAngle(-at.bank) * 1.6, -0.8, 0.8);
    } else {
      if (this.holdPitch == null) this.holdPitch = at.pitch;
      if (plane && want.pitch != null && want.roll == null) { this.holdBank = null; want.roll = 0; } // (a plane's: pulling, the roll stops but the bank isn't held, so a loop goes over the top)
      if (this.holdBank == null) this.holdBank = Math.abs(at.bank) < 0.06 ? 0 : at.bank;
      if (want.pitch == null) {
        want.pitch = clamp((this.holdPitch - at.pitch) * 1.6, -0.5, 0.5);
        // (a plane's: the nose held up the right way round when banked or upside down, and the pull a banked turn takes)
        if (plane) { const cb = Math.cos(at.bank), sb = Math.sin(at.bank); want.pitch = want.pitch * cb + ((G0 / V) * Math.cos(at.pitch) * sb * sb) / (Math.abs(cb) > 0.2 ? cb : cb < 0 ? -0.2 : 0.2); }
      }
      if (want.roll == null) want.roll = clamp(wrapAngle(this.holdBank - at.bank) * 1.6, -0.8, 0.8);
    }
    this.coordinate(want, at, V);
    // running out of speed nose-high (a steep climb, a loop held too long): the nose comes down before the
    // plane stalls and tumbles; diving is always allowed. (A plane's only right at the stall, below 1.1 times its stall
    // speed: before that, the stall horn says so; PR #40.)
    if (want.pitch != null && !this.gnd() && this.clS > 0 && at.pitch > 0.15) {
      const rho = airDensity(this.body, this.altitude()), vs = Math.sqrt((2 * this.mass * G0) / (Math.max(rho, 0.01) * this.clS));
      const low = 1 - V / ((plane ? 1.1 : 1.35) * vs);
      if (low > 0) want.pitch = Math.min(want.pitch, -low * 3 * Math.min(1, at.pitch / 0.5));
    }
    if (want.pitch != null) {
      if (this.gnd()) want.pitch *= 0.4; // rotate gently on the runway
      if (plane) this.limitPitch(want, at, V, this.gLimit(PLANE_G), (this.stallAoA - 0.03 * this.flaps) * PLANE_AOA);
      else {
        want.pitch = clamp(want.pitch, (-3 * G0) / V, (8 * G0) / V);
        const a = this.aoa, st = this.stallAoA - 0.03 * this.flaps;
        if (a != null && a > st * 0.85 && !this.gnd()) want.pitch = Math.min(want.pitch, -2 * (a - st * 0.85));
      }
    }
    return want;
  }
  // The rudder: the tail follows the flight path round a banked turn (the rate the turn swings it at) and any sideslip
  // is flown out, so the plane neither skids sideways nor fishtails. Held rudder (Q/E) still yaws the plane, but it won't
  // let the sideslip grow past about 12°.
  // (A plane's own laws also roll it about its flight path rather than its nose: yaw with the roll by tan(AoA), so a roll
  // at a high angle of attack doesn't turn that angle into sideslip; PR #40.)
  coordinate(want, at, V) {
    const slip = this.slip || 0;
    if (!this.gnd() && this.airspeed > 25) {
      if (want.yaw == null) want.yaw = clamp((G0 / V) * Math.sin(at.bank) * Math.cos(at.pitch) + 2.5 * slip + (this.planeLaw ? this.rollYaw(want.roll) : 0), -1.2, 1.2);
      else want.yaw += 3 * Math.sign(slip) * Math.max(0, Math.abs(slip) - 0.2);
    }
  }
  // on the ground for a plane's laws: its wheels down, or (the ships update [WP6]) a hull afloat on the water (a flying
  // boat's or a seaplane's on hull floats: her take-off run is a runway's)
  gnd() { return this.wheelsDown || (!!this.sh && this.afloat); }
  rollYaw(p) { return (p || 0) * Math.tan(clamp(this.aoa || 0, -0.5, 0.5)); }
  // ---- a plane's laws (PR #40)
  // The g a plane's law keeps to: k times the wings' rating, 2 to 9.5 g (8 without a rating)
  gLimit(k, max = PLANE_GMAX) { const r = this.gRating(); return r ? clamp(k * r, 2, max) : 8; }
  // The stick's full roll rate (rad/s): ROLL_K of the rate the ailerons alone would roll the plane at now, so a fighter
  // rolls fast, an airliner slowly, and every plane faster the faster it flies (rollNat: worked out in the aero step)
  // (and at a high angle of attack less, down to 45% of it from 70% of the stall, as fly-by-wire jets do: a fast roll
  // there swaps the angle of attack for sideslip; and pulling hard, less too: a rolling g limit)
  rollRate() {
    return (this.rollNat > 0 ? clamp(ROLL_K * this.rollNat, ROLL_MIN, ROLL_MAX) : PILOT.plane.rate[1]) * (1 - ROLL_AOA * smoothstep(0.2 * this.stallAoA, 0.7 * this.stallAoA, Math.abs(this.aoa || 0)))
      * (1 - 0.6 * smoothstep(0.5, 1, (this.nz || 0) / this.gLimit(PLANE_G))); // (and under a heavy load less, down to 40% at the g limit: a full roll there loads the rising wing's half past its rating)
  }
  // The roll part of the rate loop's integral term starts afresh when the roll stick is let go (no roll on after it)
  rollReleased(c) { if (this._rollIn && !c.h && this.rateI) this.rateI.y = 0; this._rollIn = !!c.h; }
  // Keep a wanted pitch rate (pilot frame) inside the g and AoA limits. The g: the rate that turns the path at n g (with
  // cosθ·cosφ of gravity along the lift), plus PLANE_GK times what the load is short of n (so the g comes on quickly, and
  // comes back when over); and any one surface (a rolling wing's half, a tail) kept to 90% of what it takes, the g
  // coming down (by the square of how far over it is) until it is. The AoA: aoaQ. Notes which one held it (pitchLimit, for the HUD).
  limitPitch(want, at, V, n, aLim) {
    const gV = G0 / V, cg = Math.cos(at.pitch) * Math.cos(at.bank), nz = this.nz == null ? 1 : this.nz, s = this.strain || 0;
    if (s > 0.9 && nz > 1.5) n = Math.max(1.5, Math.min(n, nz * (0.9 / s) ** 2));
    const hi = (n - cg) * gV + (n - nz) * PLANE_GK * gV; // (below n it may pitch faster, so the g comes on quickly)
    if (want.pitch > hi) { want.pitch = hi; this.pitchLimit = 'g'; }
    if (nz > n) this.limitOver = true;
    if (want.pitch < -3 * gV) want.pitch = -3 * gV;
    if (this.aoa != null && !this.gnd()) {
      const q = this.aoaQ(aLim, gV, cg, nz);
      if (want.pitch > q) { want.pitch = q; this.pitchLimit = 'aoa'; }
      if (this.aoa > aLim) this.limitOver = true;
    }
  }
  // The pitch rate that holds the AoA at aLim: the rate the path turns at (so the AoA holds), plus PLANE_AK times what it is
  // short of aLim, less what it will still rise: PLANE_AL seconds of how fast it grows now, and the angle it takes to stop
  // that with 40% of the elevator's authority (slow and high up, where there is little of it, that is most of it)
  aoaQ(aLim, gV, cg, nz) {
    const pq = this.pathQ != null ? this.pathQ : (nz - cg) * gV, ex = Math.max(0, (this.qNow || 0) - pq);
    const P = this.pilot, I = this.mulI(P.R, this._qI || (this._qI = v3())), dec = Math.max(0.03, (PLANE_STOP * (this.surfAuth.z || 0)) / Math.max(1e-6, dot3(I, P.R)));
    return pq + PLANE_AK * (aLim - this.aoa - ex * PLANE_AL - (ex * ex) / (2 * dec));
  }
  // The manual law (the Off button): the stick asks for g (let go: 1 g, so the plane is trimmed wherever it points; full
  // back: the wings' rating, full forward -3 g), the roll stick for a roll rate (let go: the roll stops, the bank stays),
  // the rudder keeps it coordinated. Nothing is held or levelled. The stall is only for the stick held right back, and
  // even then no more than 5° past it (so no jet flips over on its back); past the rating the wings warn, then give.
  // Keys flying a plane in Aim (prot) go through it too, but within hold's limits: 0.9 of the rating, 0.92 of the stall,
  // a push to -1.5 g.
  manualTarget(c, prot) {
    const at = this.attitude(), V = Math.max(this.speed(), 20), gV = G0 / V, pull = -c.v;
    const n = prot ? this.gLimit(PLANE_G) : this.gLimit(1, 12), nCmd = pull >= 0 ? 1 + pull * (n - 1) : 1 + pull * (prot ? 2.5 : 4);
    const cg = Math.cos(at.pitch) * Math.cos(at.bank), nz = this.nz == null ? 1 : this.nz;
    const sk = clamp(1 - (Math.abs(this.slip || 0) - 0.12) / 0.2, 0.25, 1);
    const want = { pitch: clamp((nCmd - cg) * gV + PLANE_GK * (nCmd - nz) * gV, -PLANE_Q, PLANE_Q), roll: c.h * this.rollRate() * sk, yaw: c.r ? c.r * PLANE_R : null }; // (the g on at hold's PLANE_GK: 0.6 until PR #44)
    const st = this.stallAoA - 0.03 * this.flaps;
    if (prot) this.limitPitch(want, at, V, n, st * PLANE_AOA);
    else {
      const aLim = pull >= 0.95 ? st + 0.087 : st;
      if (this.aoa != null) {
        const q = this.aoaQ(aLim, gV, cg, nz);
        if (want.pitch > q) { want.pitch = q; this.pitchLimit = 'aoa'; }
        if (this.aoa > aLim) this.limitOver = true;
      }
      if (want.pitch > (nCmd - cg) * gV && nz > n) this.pitchLimit = 'g';
    }
    this.coordinate(want, at, V);
    return want;
  }
  // Aim on the runway: the nose wheel and the rudder steer towards the circle; slower than 1.1 times the stall speed the
  // nose is held at its attitude standing, so it doesn't hop off too slow to fly; then the nose comes up to a circle above
  // it, gently, and with the circle about level it rotates to a take-off attitude at 1.25 times the stall speed, so it
  // lifts off rather than racing down the runway; otherwise hold's
  aimRunway(want) {
    const D = this.aimDir, P = this.pilot;
    if (!D) return want;
    const T = this.aimTmp(), F = this.axis(P.F.x, P.F.y, P.F.z, T.F), U = this.axis(P.U.x, P.U.y, P.U.z, T.U), R = this.axis(P.R.x, P.R.y, P.R.z, T.R);
    const lat = Math.atan2(dot3(D, R), Math.max(0.05, dot3(D, F)));
    this.aimSteer = clamp(lat * 2.5, -0.7, 0.7);
    want.yaw = clamp(lat * 1.2, -0.3, 0.3);
    if (this.clS <= 0) return want;
    const rho = airDensity(this.body, this.altitude()), vs = Math.sqrt((2 * this.mass * G0) / (Math.max(rho, 0.01) * this.clS)), V = this.speed(), pitch = this.attitude().pitch;
    if (V < 3 || this._aimPark == null) this._aimPark = pitch; // (the nose as it stands on its wheels)
    const r0 = this.radius(), elD = (D.x * this.x + D.y * this.y + D.z * this.z) / r0, e = Math.atan2(dot3(D, U), Math.max(0.05, dot3(D, F)));
    if (V < 1.1 * vs) { // (too slow to fly: the nose held down, on its wheels, so it doesn't hop off too soon)
      if (pitch > this._aimPark + 0.03) want.pitch = -clamp((pitch - this._aimPark) * 1.5, 0, 0.3);
      return want;
    }
    let up = e > 0.02 ? e : 0;
    if (elD > -0.05 && V > 1.25 * vs) up = Math.max(up, Math.min(0.6 * this.stallAoA, 0.17) - pitch);
    if (up > 0.02) want.pitch = clamp(up * 1.5, 0, 0.3);
    return want;
  }
  aimTmp() { return this._aimT || (this._aimT = { F: v3(), U: v3(), R: v3(), Z: v3(), v: v3(), D: v3(), Dp: v3(), W: v3(), O: v3(), Tn: v3(), ax: v3(), a: v3(), c: v3(), H: v3() }); }
  // The instructor's AoA limit: hold's, and on a wing with vortex lift no more than 4° past the plain wing's own stall (it
  // rolls hard too: further, the FS-22 skidded and departed). Until PR #44 0.8 of the stall and never past the plain wing's
  // stall, which held the FS-16 to 23° in Aim against 31° in hold (now 27°)
  aimAoA() { return Math.min(this.stallAoA * PLANE_AOA, this.wingStall + 0.07) - 0.03 * this.flaps; }
  // The g the instructor can pull now: its g limit, or what the wings lift at its AoA limit if that is less (1.05 at least)
  aimG(V) {
    const n = this.gLimit(PLANE_G);
    if (!(this.clS > 0)) return n;
    const k = this.aimAoA() / Math.max(0.05, this.stallAoA - 0.03 * this.flaps), q = this.dynP || 0.5 * airDensity(this.body, this.altitude()) * V * V;
    return clamp((q * this.clS * k) / (this.mass * G0), 1.05, n);
  }
  // The lowest the instructor lets the flight path point (rad; -π/2: anywhere):
  //  - with the circle on or over the horizon (no more than AIM_GROUND under it), over the ground and anything rising ahead
  //    along the track (1, 2, 4 and 6 s out, looked at 5 times a second), clear of it by most of the height it is flying
  //    at, 15 to 40 m (so a low pass stays low, and it climbs over a hill);
  //  - a circle under the horizon is on the ground, and is dived at and flown into, as War Thunder's would be: nothing
  //    holds the plane off it, nor its speed: past its wings' speed limit they flutter and tear, after the Overspeed
  //    warning, as in a dive flown by hand (until the owner's ask after PR #50 the look ahead held it 15-40 m up for any
  //    circle within 4° of the horizon, the nose 2-7° over a target a low pass was diving at; past 96% of the wings' speed
  //    limit the path was held shallower and shallower, level at the limit, a glider's nose 20-60° off a steep circle; and
  //    Settings → Aim pulls out of dives, PR #45's aimPull, off by default, could pull it out at the last moment: all gone);
  //  - coming in to land (the circle under the horizon, and its retractable gear down under 2.5 times its stall speed, or
  //    fixed gear under 1.6 times), down to the runway: no steeper than it can still level off from at the last moment
  //    (the height that takes at the g it can make now, V²(1 - cos γ)/(g(n - 1)), counting on 75% of that g and with 30%
  //    to spare, after rolling the wings level and the g coming on, kept above 25 m; not on its shallow approach, under
  //    10°), flaring the last 25 m.
  // (Until PR #44 the look ahead held for any circle, and over flat ground alone it allowed no more than about 25° of dive
  // from 600 m at 720 km/h; the pull-out kept 30 m; and the speed limit's floor came on from 92%.)
  aimFloor(dt, at) {
    const h = (this._aimH = this.groundAltitude()), sp = Math.max(1, this.speed()), sinG = clamp(this.vSpeed() / sp, -1, 1);
    const vst = this.clS > 0 ? Math.sqrt((2 * this.mass * G0) / (Math.max(airDensity(this.body, this.altitude()), 0.01) * this.clS)) : 0;
    // (the circle under the horizon: no take-off; once landing, until the circle goes 2° over it, a go-around)
    const A = this.aimDir, r0 = this.radius(), el = A ? (A.x * this.x + A.y * this.y + A.z * this.z) / r0 : -1, below = el < (this._landing ? 0.035 : -0.017);
    const landing = (this._landing = below && this.wheels.length > 0 && vst > 0 && (this.hasRetract ? !this.gearUp && sp < 2.5 * vst : sp < 1.6 * vst));
    const L = this._look || (this._look = { t: 0, rise: [0, 0, 0, 0], d: [1, 1, 1, 1], loc: {} });
    if ((L.t -= dt) <= 0) {
      L.t = 0.2;
      const r0 = this.radius(), ux = this.x / r0, uy = this.y / r0, uz = this.z / r0, vu = this.vx * ux + this.vy * uy + this.vz * uz;
      const hx = this.vx - ux * vu, hy = this.vy - uy * vu, hz = this.vz - uz * vu, hv = Math.hypot(hx, hy, hz), g0 = this.groundHeight();
      for (let i = 0; i < 4; i++) {
        const t = [1, 2, 4, 6][i];
        Terrain.locate(this.body, this.x + hx * t, this.y + hy * t, this.z + hz * t, L.loc);
        L.rise[i] = Terrain.surfaceAt(this.body, L.loc.a, L.loc.z) - g0; L.d[i] = Math.max(1, hv * t);
      }
    }
    const c = landing ? 0 : clamp(0.8 * h, 15, 40);
    let floor = -Math.PI / 2;
    if (landing || el > -AIM_GROUND) for (let i = 0; i < 4; i++) floor = Math.max(floor, Math.atan2(L.rise[i] + c - h, L.d[i]));
    if (landing && sinG <= -0.17) { // (a landing's shallow approach: the flare's, below)
      const n = 1 + 0.75 * (this.aimG(sp) - 1), tr = Math.abs(at.bank) / Math.max(0.3, this.rollRate()) + 0.6; // (n: 75% of the g it has over 1, as a tail, a store or a swept wing may hold it to less; tr: rolling level, and the g coming on)
      const room = h - Math.max(0, L.rise[0], L.rise[1]) - 25 + sp * sinG * tr, x = room > 0 ? (room * G0 * (n - 1)) / (1.3 * sp * sp) : 0;
      floor = Math.max(floor, x >= 2 ? -Math.PI / 2 : -Math.acos(1 - x));
    }
    if (landing) floor = Math.max(floor, -lerp(0.01, 0.12, smoothstep(2, 25, h)));
    // (and a ceiling, aimCeil: running out of speed, under 1.3 times the stall speed and slowing, the path comes down
    // towards level before the plane stalls and slides back on its tail)
    const dv = this._aimV0 != null ? (sp - this._aimV0) / Math.max(dt, 1e-3) : 0;
    this._aimV0 = sp;
    this.aimCeil = vst > 0 && dv < -0.5 ? lerp(-0.1, Math.PI / 2, smoothstep(1, 1.3, sp / vst)) : Math.PI / 2;
    return floor;
  }
  // The instructor (Aim, the mouse aim): puts the nose on aimDir (sim axes), as a pilot would.
  //  - The nose turns towards it at AIM_K per rad of the error, plus the circle's own turn rate (smoothed: a player keeping
  //    it on something that moves), the pitch part by the elevator.
  //  - The bank points the lift where it is wanted: to turn the flight path towards the aim (gently for a small error) and
  //    to hold it up against gravity, within the g it can make. An aim below the nose is pushed down to with the wings
  //    about level, banked only towards its side; more than 55° below (and more below than to the side) it rolls over and
  //    pulls, until within 17° (from 26° below when that gets there sooner than a push). An aim behind is a level turn one way, until it is well round. It rolls first, then pulls.
  //  - The rudder coordinates (the roll about the flight path), and close to the aim holds a little sideslip, at most
  //    AIM_SLIPMAX, to put the nose on it sideways while the bank comes round.
  //  - Low down (under AIM_LOW0 m, blending out by AIM_LOW1) near the horizon (the circle within a degree or so of it,
  //    blending out by 3.4°; 11° until PR #44, when a target a few degrees under it got the path, not the nose), and coming in to land, it flies the flight path at the circle rather than the nose, so a low
  //    pass on the horizon holds the height and a circle on the runway is where it lands; elsewhere the nose (and the cross
  //    with it) goes on the circle, the path aimed below it by the nose's smoothed offset (AIM_TAU). (Until the play-test
  //    after PR #42 the horizon's rule held at any height, and the cross sat 3-13° off a circle put on it.)
  //  - It stays within PLANE_G of the wings' rating and aimAoA, and the path above aimFloor.
  // fresh: the first step of it, so nothing smoothed is carried over (offRunway: just off the runway).
  aimTarget(dt, fresh, offRunway) {
    const P = this.pilot, at = this.attitude(), V = Math.max(this.speed(), 20), gV = G0 / V, slip = this.slip || 0, T = this.aimTmp();
    const F = this.axis(P.F.x, P.F.y, P.F.z, T.F), U = this.axis(P.U.x, P.U.y, P.U.z, T.U), R = this.axis(P.R.x, P.R.y, P.R.z, T.R);
    const r0 = this.radius(), sp = Math.max(1, this.speed()), Z = T.Z, vh = T.v;
    Z.x = this.x / r0; Z.y = this.y / r0; Z.z = this.z / r0;
    vh.x = this.vx / sp; vh.y = this.vy / sp; vh.z = this.vz / sp;
    const D = norm3(this.aimDir, T.D), W = T.W, O = T.O;
    if (fresh) {
      W.x = 0; W.y = 0; W.z = 0; // (and the nose's offset over the path as it is now; just off the runway, the nose is still up from the rotation: none yet)
      O.x = offRunway ? 0 : F.x - vh.x; O.y = offRunway ? 0 : F.y - vh.y; O.z = offRunway ? 0 : F.z - vh.z;
      this._aimTurn = 0; this._aimOver = 0; this._aimPush = 0; this._aimRS = 0; this._aimLift = false; this._rwy = false;
    } else {
      // (the circle's turn rate, smoothed over 0.15 s; a jump of it, a flick or the circle put back on the nose, isn't one)
      const c = cross3(T.Dp, D, T.c), s = len3(c), k = Math.min(1, dt / 0.15), j = s > AIM_JUMP ? 0 : 1 / dt;
      W.x += (c.x * j - W.x) * k; W.y += (c.y * j - W.y) * k; W.z += (c.z * j - W.z) * k;
      const wl = len3(W); if (wl > 1.5) { W.x *= 1.5 / wl; W.y *= 1.5 / wl; W.z *= 1.5 / wl; }
      const ko = Math.min(1, dt / AIM_TAU);
      O.x += (F.x - vh.x - O.x) * ko; O.y += (F.y - vh.y - O.y) * ko; O.z += (F.z - vh.z - O.z) * ko;
    }
    T.Dp.x = D.x; T.Dp.y = D.y; T.Dp.z = D.z;
    const floor = this.aimFloor(dt, at);
    if (this._landing) { W.x = 0; W.y = 0; W.z = 0; } // (in to land, the circle on a runway: its swing as the plane comes over it isn't a turn to follow)
    // (coming in to land, the last 30 m, the circle more than 20° to the side of the track or 20° under it, so passing over
    // it: on along the runway's line instead, 3° down, the flare taking it from there, no turning back for it near the
    // ground; that line is the track as the override starts, kept level, so the plane's own sideslip can't steer it)
    if (this._landing && this._aimH < 30) {
      const k = dot3(vh, Z), hx = vh.x - Z.x * k, hy = vh.y - Z.y * k, hz = vh.z - Z.z * k, hl = Math.hypot(hx, hy, hz);
      const sd = dot3(D, Z), dx = D.x - Z.x * sd, dy = D.y - Z.y * sd, dz = D.z - Z.z * sd, dl = Math.hypot(dx, dy, dz);
      const H = T.Hr || (T.Hr = v3());
      if (this._rwy || (hl > 0.1 && (sd < -0.34 || dl < 0.1 || (dx * hx + dy * hy + dz * hz) / (dl * hl) < 0.94))) {
        if (!this._rwy) { H.x = hx / hl; H.y = hy / hl; H.z = hz / hl; this._rwy = true; }
        const j = dot3(H, Z); H.x -= Z.x * j; H.y -= Z.y * j; H.z -= Z.z * j; norm3(H); // (level, as the planet turns under it)
        D.x = H.x * 0.9986 - Z.x * 0.0523; D.y = H.y * 0.9986 - Z.y * 0.0523; D.z = H.z * 0.9986 - Z.z * 0.0523;
      }
    } else this._rwy = false;
    // the nose's target: the circle, or near the horizon (wings about level, the circle not following anything) and coming
    // in to land, over it by the nose's offset over the flight path, up and down only, so the path flies at it; the path
    // that gives (the nose's target less the whole offset) between the floor and the ceiling
    // (only low down, where a circle on the horizon is a low pass to hold: higher up the nose, and the cross with it, goes on
    // the circle itself, as War Thunder's does; the play-test after PR #42: flying the path there left the nose 3-5° over
    // the circle at cruise, 10-13° slow, and a small flick down was never reached)
    // (and only for a circle on the horizon or a little over it: one under it, on the ground, gets the nose and the cross,
    // a target strafed from low down; until the owner's ask after PR #50 one up to 3.4° under it got the path, the cross
    // a few degrees over the target)
    const elD = Math.asin(clamp(dot3(D, Z), -1, 1)), kv = (this._landing ? 1 : (1 - (elD >= 0 ? smoothstep(0.015, 0.06, elD) : smoothstep(AIM_GROUND, 3 * AIM_GROUND, -elD))) * (1 - smoothstep(0.3, 0.7, Math.abs(at.bank))) * (1 - smoothstep(0.02, 0.08, len3(W))) * (1 - smoothstep(AIM_LOW0, AIM_LOW1, this._aimH))) * dot3(O, Z);
    const Tn = T.Tn;
    Tn.x = D.x + Z.x * kv - O.x; Tn.y = D.y + Z.y * kv - O.y; Tn.z = D.z + Z.z * kv - O.z; norm3(Tn);
    const sinP = dot3(Tn, Z), el = sinP < Math.sin(floor) ? floor : sinP > Math.sin(this.aimCeil) ? this.aimCeil : null;
    if (el == null) this._aimLift = false;
    else {
      // (its heading kept; one nearly straight down or up has none worth keeping: the way the plane pulls out quickest,
      // towards the top of its canopy, taken as it starts and kept while the floor or ceiling holds it)
      const sd = dot3(D, Z), dl = Math.hypot(D.x - Z.x * sd, D.y - Z.y * sd, D.z - Z.z * sd);
      let hx = Tn.x - Z.x * sinP, hy = Tn.y - Z.y * sinP, hz = Tn.z - Z.z * sinP, hl = Math.hypot(hx, hy, hz);
      if (dl < 0.3) {
        const H = T.H || (T.H = v3());
        if (!this._aimLift) {
          const k = dot3(U, Z), ux = U.x - Z.x * k, uy = U.y - Z.y * k, uz = U.z - Z.z * k, ul = Math.hypot(ux, uy, uz), j = dot3(F, Z);
          if (ul > 0.1) { H.x = ux / ul; H.y = uy / ul; H.z = uz / ul; } else { H.x = F.x - Z.x * j; H.y = F.y - Z.y * j; H.z = F.z - Z.z * j; norm3(H); }
        }
        const w = (0.3 - dl) / 0.3;
        hx = (D.x - Z.x * sd) * (1 - w) + H.x * w; hy = (D.y - Z.y * sd) * (1 - w) + H.y * w; hz = (D.z - Z.z * sd) * (1 - w) + H.z * w; hl = Math.hypot(hx, hy, hz) || 1;
      }
      this._aimLift = true;
      const cf = Math.cos(el) / hl, sf = Math.sin(el);
      Tn.x = hx * cf + Z.x * sf; Tn.y = hy * cf + Z.y * sf; Tn.z = hz * cf + Z.z * sf;
    }
    Tn.x += O.x; Tn.y += O.y; Tn.z += O.z; norm3(Tn);
    const f = dot3(Tn, F), u = dot3(Tn, U), r = dot3(Tn, R), th = Math.acos(clamp(f, -1, 1));
    if (th > 2.6 && Math.abs(at.pitch) < 1.05) { if (!this._aimTurn) this._aimTurn = r > 0.03 ? 1 : r < -0.03 ? -1 : at.bank >= 0 ? 1 : -1; }
    else if (th < 2.3 || Math.abs(at.pitch) >= 1.05) this._aimTurn = 0;
    // the axis the nose turns about: towards the aim (behind: level, about the vertical; -Z turns it right)
    const ax = T.ax;
    if (this._aimTurn) { ax.x = -Z.x * this._aimTurn; ax.y = -Z.y * this._aimTurn; ax.z = -Z.z * this._aimTurn; }
    else { cross3(F, Tn, ax); const l = len3(ax); if (l > 1e-6) { ax.x /= l; ax.y /= l; ax.z /= l; } else { ax.x = R.x; ax.y = R.y; ax.z = R.z; } }
    const thE = this._aimTurn ? Math.PI : th, kq = AIM_K * thE;
    let q = (ax.x * kq + W.x) * R.x + (ax.y * kq + W.y) * R.y + (ax.z * kq + W.z) * R.z; // (the nose's pitch rate)
    // the lift wanted: V·(b × v) + g·(Z - (Z·v)v), b the flight path's wanted turn: towards where the path should end up
    // (the nose's target less the up and down of its offset; so arriving out of a hard turn, the nose on the aim and the path
    // still behind it, it holds the bank until the path comes round), gently for a small error, within the g it can make
    // (a circle that moves, kept on something: less the whole offset, so a steady turn after it holds a steady bank)
    const kt = smoothstep(0.02, 0.08, len3(W)), zo = dot3(O, Z) * (1 - kt);
    const px = Tn.x - Z.x * zo - O.x * kt, py = Tn.y - Z.y * zo - O.y * kt, pz = Tn.z - Z.z * zo - O.z * kt, pl = Math.hypot(px, py, pz) || 1;
    let bx, by, bz;
    if (this._aimTurn) { const k = AIM_KB * Math.PI; bx = ax.x * k + W.x; by = ax.y * k + W.y; bz = ax.z * k + W.z; }
    else {
      const cx = vh.y * pz - vh.z * py, cy = vh.z * px - vh.x * pz, cz = vh.x * py - vh.y * px, cl = Math.hypot(cx, cy, cz) / pl;
      const tp = Math.atan2(cl, (vh.x * px + vh.y * py + vh.z * pz) / pl), k = cl > 1e-9 ? (AIM_KB * tp * tp) / (tp + AIM_B0) / (cl * pl) : 0;
      bx = cx * k + W.x; by = cy * k + W.y; bz = cz * k + W.z;
    }
    const zv = dot3(Z, vh), a = T.a;
    const gcx = G0 * (Z.x - vh.x * zv), gcy = G0 * (Z.y - vh.y * zv), gcz = G0 * (Z.z - vh.z * zv);
    let atx = V * (by * vh.z - bz * vh.y), aty = V * (bz * vh.x - bx * vh.z), atz = V * (bx * vh.y - by * vh.x);
    const nAv = this.aimG(V), gl = nAv * G0;
    if (Math.hypot(atx + gcx, aty + gcy, atz + gcz) > gl) {
      const A2 = atx * atx + aty * aty + atz * atz, B = atx * gcx + aty * gcy + atz * gcz, C = gcx * gcx + gcy * gcy + gcz * gcz - gl * gl;
      const s = A2 > 1e-9 ? clamp((-B + Math.sqrt(Math.max(0, B * B - A2 * C))) / A2, 0, 1) : 0;
      atx *= s; aty *= s; atz *= s;
    }
    a.x = atx + gcx; a.y = aty + gcy; a.z = atz + gcz;
    const au = dot3(a, U), ar = dot3(a, R);
    // the bank, the lift where it is wanted:
    //  - an aim far below (more than 55° under the nose, or 26° when rolling over and pulling is quicker than a push; more
    //    below than to the side): roll over and pull, until within 17° (35° until PR #44);
    //  - the floor lifting it well over the path (a pull-out): never a push, a roll over and pull if it is under the wings;
    //  - a lift wanted mostly downwards: a push with the wings level (the rudder keeping it straight), until it is wanted
    //    up, or more to the side than down;
    //  - otherwise bank towards it (past 90° for one to the side and below: a descending turn); no lift wanted either way,
    //    the bank it has;
    //  - low down (under 150 m, not pulling out): no rolling over and no descending turn, a push for any lift wanted
    //    downwards, and the bank within 80°.
    const below = Math.atan2(-u, f), lifted = el === floor && floor > Math.asin(clamp(dot3(vh, Z), -1, 1)) + 0.087; // (lifted well over where the path points now: a pull-out)
    const low = this._aimH < 150 && !lifted;
    // (or from 26° below, when rolling over and pulling gets the nose there sooner than a push: a quick jet at speed, whose
    // pull is twice its push or more; PR #44)
    const over = below > 0.96 || (below > 0.45 && Math.PI / Math.max(0.3, this.rollRate()) + below / ((this.aimG(V) + 1) * gV) < below / ((1 - AIM_PUSH) * gV));
    if (!this._aimOver) { if (!low && u < 0 && ((-u > Math.abs(r) && over) || (lifted && below > 0.35))) this._aimOver = ar > 0.2 ? 1 : ar < -0.2 ? -1 : at.bank >= 0 ? 1 : -1; }
    else if (low || u >= 0 || (below < 0.3 && !lifted)) this._aimOver = 0;
    if (this._aimOver || lifted) this._aimPush = 0;
    else if (!this._aimPush) { if (au < 0 && (low || Math.abs(ar) < -0.6 * au)) this._aimPush = 1; }
    else if (au >= 0.05 * G0 || (!low && Math.abs(ar) > Math.abs(au))) this._aimPush = 0;
    let bankErr = Math.atan2(ar, au), kr = smoothstep(0.1 * G0, 0.3 * G0, Math.hypot(ar, au));
    // (a roll of nearly half a turn either way: the way it chose first, so it doesn't flick between the two)
    if (!this._aimPush && Math.abs(bankErr) > 2.6) { if (!this._aimRS) this._aimRS = this._aimOver || Math.sign(bankErr) || 1; bankErr = this._aimRS * Math.abs(bankErr); }
    else if (Math.abs(bankErr) < 2.2) this._aimRS = 0;
    if (this._aimPush) { bankErr = Math.abs(at.pitch) < 1 ? -at.bank : Math.atan2(-r, -u); kr = 1; } // (steep, the bank means nothing: the aim under the belly)
    else if (low && Math.abs(at.pitch) < 1) bankErr = clamp(at.bank + bankErr, -1.4, 1.4) - at.bank;
    // (with the nose already on the aim, a big roll (more than 30° to go) comes slower: it rolls about the flight path, so at
    // a high AoA a quick one swings the nose off by the AoA (righting itself in a dive after rolling over to it, 15° off for a
    // second); the small banks of fine aim keep their pace, and so does a plane that rolls slowly anyway (under 2 rad/s))
    const rr = this.rollRate(), rmax = rr * (Math.abs(bankErr) > 0.5 && rr > 2 ? lerp(0.3, 1, smoothstep(0.05, 0.14, th)) : 1), want = { pitch: 0, roll: clamp(bankErr * 4, -rmax, rmax) * kr, yaw: 0 };
    // roll first, then pull (rolling over, or lifted by the floor and still rolling right round: the nose held, no push)
    const along = lerp(0.15, 1, 1 - smoothstep(0.3, 1, Math.abs(bankErr))), cg = Math.cos(at.pitch) * Math.cos(at.bank), nz = this.nz == null ? 1 : this.nz;
    q = this._aimOver || (lifted && Math.abs(bankErr) > 1.57) ? Math.max(0, q) * along : q * along;
    want.pitch = Math.max(q, (AIM_PUSH - cg) * gV + (AIM_PUSH - nz) * gV);
    this.limitPitch(want, at, V, this.gLimit(PLANE_G), this.aimAoA());
    const near = 1 - smoothstep(0.08, 0.2, th), slipT = this._aimTurn ? 0 : -clamp(Math.atan2(r, Math.max(f, 0.05)), -AIM_SLIPMAX, AIM_SLIPMAX) * near;
    want.yaw = this.airspeed > 25 ? clamp(gV * Math.sin(at.bank) * Math.cos(at.pitch) + AIM_SLIP * (slip - slipT) + this.rollYaw(want.roll), -1.2, 1.2) : 0;
    return want;
  }
  // How many g the main wings carry at this weight before they start to give (0: no wings).
  gRating() { return this.wingS ? this.wingS / (this.mass * G0) : 0; }
  // Heading of the flight path (radians; east is 90°, turning right adds), or of the nose when slow.
  // The surface frame's "north" (+z at the pad) lies to the right of east, so this counts from -north.
  heading() {
    const F = surfaceFrame(this.x, this.y, this.z);
    let e = this.vx * F.east.x + this.vy * F.east.y + this.vz * F.east.z, n = this.vx * F.north.x + this.vy * F.north.y + this.vz * F.north.z;
    if (Math.hypot(e, n) < 5) { const f = qrot(this.q, this.pilot.F.x, this.pilot.F.y, this.pilot.F.z, _t1); e = dot3(f, F.east); n = dot3(f, F.north); }
    return Math.atan2(e, -n);
  }

  physicsStep(dt, sim) {
    const b = this.body;
    const r = this.radius();
    const alt = r - b.radius;
    if (b.star && alt < b.radius * 0.35) { sim.breakParts(this, [...this.parts], 'heat'); return; }
    const rho = airDensity(b, alt);
    const m0 = this.mass;
    const gk = -b.mu / (r * r * r);
    let ax = gk * this.x, ay = gk * this.y, az = gk * this.z;
    const vb = qunrot(this.q, this.vx, this.vy, this.vz, v3()); // velocity in part axes
    const wb = this.bodyAV(v3());

    if (this.kind === 'drone' && !this.isDebris) Drone.pre(this, dt, sim); // (the big update: a drone's law sets its throttle first, drone.js)
    if (this.sh) Ship.pre(this, dt, sim); // (the ships update: the helm, the telegraph and the engines' demand of a craft that floats, ship.js)
    const eng = this.applyEngines(dt, rho, vb, sim);
    this.spinRotors(dt);
    const T = eng.T, Fb = v3(eng.F.x, eng.F.y, eng.F.z); // torque and force, part axes

    // Control: reaction wheels, gimbals and rotors steer towards a target angular velocity. Control
    // surfaces get a command too; the wings below turn it into lift this same step.
    let rw = 0;
    const SL = this.shipLoops(); // [WP10b] (a ship: the same sum, made with her parts)
    if (SL) rw = SL.rw; else for (const p of this.parts) if (p.def.torque) rw += p.def.torque;
    const A = v3(rw + eng.gimbal + eng.rotorTorque, rw + (this.kind === 'drone' ? 1 : this.tailRotors.length ? 0.6 : 0.15) * eng.rotorTorque, rw + eng.gimbal + eng.gimbalZ + eng.rotorTorque); // (a drone yaws by its motors' speeds)
    if (this.wheelsDown) { A.x *= 0.5; A.y *= 0.5; A.z *= 0.5; }
    if (this.righting) { const g = this.mass * 14 * Math.max(1, this.width); A.x += g; A.y += g; A.z += g; }
    const want = this.cmdW || (this.cmdW = v3());
    want.x = 0; want.y = 0; want.z = 0;
    let tz = 0; // (the share of the pitch authority in use: a flat nozzle shows it)
    if (!this.isDebris) {
      const wt = this.turnTarget(sim, eng.total, dt);
      // a plane flown by its own laws, in the air: the surfaces' command has an integral term too, so a steady pull or
      // roll gets the rate it asks for rather than settling short of it (PR #40; it doesn't wind up against a stop)
      const RI = wt && this.planeLaw && !this.wheelsDown ? this.rateI || (this.rateI = v3()) : null;
      if (!RI && this.rateI) { this.rateI.x = 0; this.rateI.y = 0; this.rateI.z = 0; }
      if (RI && this.limitOver && RI.z > 0) RI.z *= Math.max(0, 1 - 6 * dt); // (past the g or AoA limit, what the pull built up ebbs: no overshoot)
      if (wt) {
        const k = 0.35 / Math.max(dt, 1e-3), need = this.mulI(v3((wt.x - wb.x) * k, (wt.y - wb.y) * k, (wt.z - wb.z) * k));
        for (const a of ['x', 'y', 'z']) {
          if (this.surfAuth[a] > 0) {
            let u = need[a] / Math.max(1, this.surfAuth[a] + A[a]);
            if (RI) { const sum = u + RI[a]; if (!(Math.abs(sum) >= 1 && Math.sign(sum) === Math.sign(u))) RI[a] = clamp(RI[a] + u * dt * PLANE_KI, -0.5, 0.5); u += RI[a]; }
            want[a] = clamp(u, -1, 1);
          }
          if (A[a] > 0) T[a] += clamp(need[a], -A[a], A[a]);
        }
        if (eng.gimbalZ > 0) tz = clamp(need.z / A.z, -1, 1);
        // past the stall the ailerons work backwards (the wing they push further stalls first) and rob the tail of its pitch:
        // a plane's own laws ease off them, to 30% at the stall + 6°, and stop winding them up
        if (RI && this.aoa != null && this.aoa > this.stallAoA) { const k = 1 - 0.7 * smoothstep(this.stallAoA, this.stallAoA + 0.1, this.aoa); want.y *= k; RI.y *= k; }
        // and a surface near what it takes (a wing's half rising on its aileron at speed, under load): they give no more
        // than keeps it there, none from its rating on
        if (RI && this.strain > 0.9) { const k = clamp((1 - this.strain) / 0.1, 0, 1); want.y *= k; RI.y *= k; }
      }
    }
    // a flat nozzle's flaps swing with the pitch it gives (for the eye only, in 2D and 3D and for the other players):
    // up to make the tail push down (nose up) when the engine is behind the centre of mass
    for (const p of this.vecs || []) {
      const a = partAxis(p), n = partPt(p, 0, -p.def.h / 2), lever = (this.com.x - n.x) * a.x + (this.com.y - n.y) * a.y;
      const aim = p.firing > 0 ? -tz * (p.def.gimbal || 0) * (lever < 0 ? -1 : 1) : 0;
      p.deflect = (p.deflect || 0) + (aim - (p.deflect || 0)) * Math.min(1, dt * 14);
    }
    // control surfaces swing at a finite rate (full throw in about a tenth of a second), so they don't flap
    // from stop to stop between steps
    const mv = this.aircraft ? dt * 10 : 2;
    for (const a of ['x', 'y', 'z']) this.cmd[a] += clamp(want[a] - this.cmd[a], -mv, mv);

    // Aerodynamics, in part axes
    const v = Math.hypot(vb.x, vb.y, vb.z);
    this.chuteOpen = false;
    this.dynP = 0.5 * rho * v * v;
    this.airspeed = rho > 0 ? v : 0;
    this.mach = rho > 0 ? v / soundSpeed(b, alt) : 0;
    const aoa0 = this.aoa || 0; // (last step's: the main wing's downwash on a plane's tail)
    this.aoa = null;
    this.slip = 0;
    const auth = this.surfAuth;
    auth.x = 0; auth.y = 0; auth.z = 0;
    if (rho > 0 && v > 0.01) {
      const hx = vb.x / v, hy = vb.y / v, hz = vb.z / v, P = this.pilot;
      const along = hx * P.F.x + hy * P.F.y; // 1 = nose first
      const side = Math.abs(along);
      const L = this.bounds.maxY - this.bounds.minY;
      let cdA, area;
      if (this.kind === 'rocket') { // tuned for ascents and reentries; keep as is
        const cd = along > 0.85 ? (this.noseAero ? 0.32 : 0.62) : along < -0.85 ? 0.75 : 1.0;
        area = this.across * (this.across * side + L * (1 - side)) * 0.8;
        cdA = cd * area;
      } else {
        const cdF = along > 0.85 ? (this.noseAero ? 0.3 : 0.55) : along < -0.85 ? 0.7 : 0.8, cdO = isGround(this.kind) ? 0.5 : 0.9;
        // flow along an axis sees that axis's area; on a slender plane, cross-flow drag grows with the square of the angle
        const sq = this.kind === 'plane', ax = Math.abs(hx), ay = Math.abs(hy), az = Math.abs(hz);
        const ex = Math.abs(P.F.x) > 0.5 || !sq ? ax : ax * ax, ey = Math.abs(P.F.y) > 0.5 || !sq ? ay : ay * ay;
        const sx = this.area.x * ex, sy = this.area.y * ey, sz = this.area.z * (sq ? az * az : az);
        area = sx + sy + sz;
        cdA = (Math.abs(P.F.x) > 0.5 ? cdF : cdO) * sx + (Math.abs(P.F.y) > 0.5 ? cdF : cdO) * sy + cdO * sz;
        if (this.kind === 'drone') { cdA = this.droneCdA * (1 + 1.5 * hy * hy); area = cdA; } // (a drone: its parts' own drag, more with the air through its props)
        // shock waves near Mach 1 (a pointed nose eases them), dangling landing gear, air brakes
        cdA *= 1 + (this.noseSharp ? 0.4 : 1) * waveDrag(this.mach, 0.85);
        cdA += this.gearUp ? this.gearDragFixed : this.gearDrag;
        this.brakeOut += ((this.brake ? 1 : 0) - this.brakeOut) * Math.min(1, dt * 5);
        for (const p of this.airbrakes) { cdA += p.def.airbrake * this.brakeOut; p.deflect = this.brakeOut * 1.1; }
      }
      const above = alt - this.groundHeight(), CL = this.shipLoops(); // [WP10b] (a ship: her chutes alone, in order; none of the stock ones has one)
      for (const p of CL ? CL.chutes : this.parts) {
        if (!p.def.chute || p.deployed <= 0 || p.used) continue;
        if (p.def.brakeChute) { // a drag chute: just drag, opens at once, collapses when the craft stops
          if (p.deployed < 1) p.deployed = Math.min(1, p.deployed + dt * 2);
          cdA += (18 + 520 * p.deployed * p.deployed) * p.def.chuteArea;
          this.chuteOpen = true;
          if (this.dynP > 9500) { p.used = true; sim.toast('Brake chute torn off: too fast'); }
          else if (this.landed && v < 3) p.used = true;
          continue;
        }
        // drogue first; the main canopy opens fully close to the ground
        const cap = above < 1500 ? 1 : 0.3;
        if (p.deployed < cap) p.deployed = Math.min(cap, p.deployed + dt * (p.deployed < 0.3 ? 0.5 : 0.35));
        const k = p.deployed;
        const ca = (18 + 520 * k * k) * (p.def.chuteArea || 1);
        cdA += ca;
        // the canopy hauls the top of the stack round to trail behind (and one off the centreline twists it too)
        const pull = this.dynP * ca * (p.y + 3 - this.com.y) * 0.08, twist = this.dynP * ca * (partZc(p) - (this.com.z || 0)) * 0.08;
        T.x -= hz * pull; T.z -= (-hx + (hy > 0.9 ? 0.3 : 0)) * pull;
        T.x += hy * twist; T.y -= hx * twist;
        const damp = this.mulI(wb);
        T.x -= damp.x * 1.5; T.y -= damp.y * 1.5; T.z -= damp.z * 1.5;
        this.chuteOpen = true;
        if (this.dynP > 25000 && k > 0.5) { p.used = true; sim.toast('Parachute torn off: too fast'); }
      }
      const drag = this.dynP * cdA;
      Fb.x -= hx * drag; Fb.y -= hy * drag; Fb.z -= hz * drag;
      // weathervaning: the body turns gently into the flow, fins below the centre of mass strongly
      let finStab = 0;
      for (const f of this.fins) finStab += f.def.w * f.def.h * 0.8 * (this.com.y - f.y);
      const vane = this.dynP * (area * 0.04 * Math.min(L, 6) * (along > 0 ? 1 : -1) + finStab);
      T.x += P.F.y * hz * vane; T.y -= P.F.x * hz * vane; T.z += (P.F.x * hy - P.F.y * hx) * vane; // (nose × flow)

      // Wings (in two halves, so rolling damps itself, ailerons work and one half can stall before the
      // other) and tail fins: lift and drag at each surface's centre of lift, from the air flowing past it.
      // W: the wing's aerodynamics (null for a fin); ge: ground effect, more lift within a span of the ground.
      // (plane: a plane's own aerodynamics, PR #40; an AI's bandit keeps the old, the one its pilot, combat.js's flyFighter,
      // was tuned for)
      const M = this.mach, rip = this.rip, noodle = Silly.on('noodle'), cz = this.com.z || 0, plane = this.kind === 'plane' && !this.ai;
      let rollA = 0, rollD = 0; // (a plane's: the roll torque the surfaces give at full roll, and the damping per rad/s of roll)
      let strain = 0; // the most loaded surface's load over its limit
      for (const p of this.wings) if (p.stress) p.stress = Math.max(0, p.stress - 0.12 * dt);
      for (const p of this.vtails) if (p.stress) p.stress = Math.max(0, p.stress - 0.12 * dt);
      // (ghost: the big update's cut wing, death.js: the kept half's lift with its control at rest, worked out but not
      // applied; it returns that force's torque about the nose, and touches no authority, strain or angle of attack)
      const surf = (p, area, nrm, ch, rz, kd, main, W, ge, dw = 0, ghost) => { // (dw: the downwash the surface flies in, rad)
        const back = W ? W.back : 0;
        const rx = p.x + ch.x * (p.def.h / 4 - back) - this.com.x, ry = p.y + ch.y * (p.def.h / 4 - back) - this.com.y;
        const ux = vb.x + wb.y * rz - wb.z * ry, uy = vb.y + wb.z * rx - wb.x * rz, uz = vb.z + wb.x * ry - wb.y * rx;
        const un = ux * nrm.x + uy * nrm.y + uz * nrm.z, uc = ux * ch.x + uy * ch.y, V = Math.hypot(un, uc);
        if (V < 0.5) return 0;
        const qS = 0.5 * rho * V * V * area, slope = W ? W.slope : 3.5;
        // torque per unit of lift coefficient: -qS (r × n)
        const gx = -qS * (ry * nrm.z - rz * nrm.y), gy = -qS * (rz * nrm.x - rx * nrm.z), gz = -qS * (rx * nrm.y - ry * nrm.x);
        let Fn, Fc, defl = 0;
        if (uc > 0) {
          // a moving surface deflects whichever way turns the craft as commanded; at high speed the air
          // pushes it back, so it can't swing as far
          const gl = Math.hypot(gx, gy, gz) || 1, kq = kd * Math.min(1, 26000 / Math.max(1, qS / area));
          if (!ghost) {
            defl = kq * clamp((this.cmd.x * gx + this.cmd.y * gy + this.cmd.z * gz) / gl, -1, 1);
            auth.x += Math.abs(gx) * slope * kq; auth.y += Math.abs(gy) * slope * kq; auth.z += Math.abs(gz) * slope * kq;
            if (plane) { rollA += ((gy * gy) / gl) * slope * kq; rollD += (gy * gy * slope) / (qS * V); }
          }
          const flap = W && p.def.wing.flaps ? this.flaps : 0, stall = (W ? W.stall : 0.45) - 0.03 * flap; // (a stubby fin stalls late)
          // flaps add lift (and drag) at any angle, and make the wing stall a little sooner
          const a = Math.atan2(un, uc) - dw, ae = a + defl, x = Math.abs(ae);
          const lc = plane && W && W.vortex ? liftCoef(ae, slope, stall) + vortexCl(W.vortex, ae, stall) : liftCoef(ae, slope, stall); // (a plane's look-alike wing: vortex lift on top)
          const cl = (lc + 0.8 * flap * (1 - 0.5 * smoothstep(stall, stall + 0.22, x))) * ge * (p.hp != null && hasCombat() ? Combat.liftK(p) : 1); // a shot-up wing lifts less
          const cdw = (W ? W.cd0 : 0.012) + (W ? W.kInd : 0.1) * cl * cl + 1.2 * Math.sin(x) ** 2 * smoothstep(stall, stall + 0.22, x)
            + 0.06 * flap + (W ? 0.03 * W.wave : 0.03) * waveDrag(M, W ? W.mcrit : 0.85);
          Fn = qS * (-cl * uc - cdw * un) / V; // lift along (-uc, un)/V, drag against the flow
          Fc = qS * (cl * un - cdw * uc) / V;
          if (main) this.aoa = a;
        } else { // air flowing backwards over the surface: a flat plate
          const sn = un / V;
          Fn = -qS * (1.2 * sn * Math.abs(sn) + 0.02 * sn); Fc = -qS * 0.02 * uc / V;
        }
        // pull too hard and the structure gives way. A moment over its load is survivable (stress builds up,
        // and fades again below it); far over (or noodle wings over at all) is not.
        const fx = nrm.x * Fn + ch.x * Fc, fy = nrm.y * Fn + ch.y * Fc, fz = nrm.z * Fn;
        if (ghost) return (ry * fz - rz * fy) * P.F.x + (rz * fx - rx * fz) * P.F.y + (rx * fy - ry * fx) * P.F.z;
        const rr = Math.abs(Fn) / ((W ? W.load : FIN_LOAD) * area * (noodle ? 0.25 : 1));
        if (rr > strain) strain = rr;
        if (rr > 1) {
          p.stress = (p.stress || 0) + (rr - 1) * 2 * dt;
          if ((rr > 1.8 || noodle || p.stress >= 1) && !rip.includes(p) && !this.isDebris) rip.push(p); // (a torn-off piece tumbling on doesn't tear again)
        }
        Fb.x += fx; Fb.y += fy; Fb.z += fz;
        T.x += ry * fz - rz * fy; T.y += rz * fx - rx * fz; T.z += rx * fy - ry * fx;
        return defl;
      };
      // (a plane's tail, a smaller surface behind the main wing, flies in its downwash and its moving part swings
      // further (PR #40); a plane's plain wing's throw can be its part's: elevons on a delta, smaller ailerons on an airliner)
      const mw = plane ? this.mainWing : null, mws = mw ? wingAero(mw.def, true).stall : 0, dwn = mw ? DOWNWASH * clamp(aoa0, -mws, mws) : 0;
      for (const p of this.wings) {
        const wd = p.def.wing, W = wd.swing ? swingAero(p, M, this.flaps) : wingAero(p.def, plane), ch = partAxis(p), s = wd.span / 4;
        const tail = mw && p !== mw && p.y < mw.y - mw.def.h / 2 && wd.area < mw.def.wing.area;
        const kd = wd.control ? (tail ? wd.control * TAIL_THROW : wd.control) : plane ? wd.elevon || wd.aileron || 0.12 : 0.12; // plain wings carry ailerons
        const ge = 1 + 0.3 * Math.exp((-3 * Math.max(0, above)) / wd.span), dw = tail ? dwn : 0;
        // dihedral: each half's lift leans in towards the middle, so a sideslip rolls the plane level
        const cg = Math.cos(W.dihedral), sg = Math.sin(W.dihedral);
        // (p.cut: one half shot off, death.js: 1 the +z half, -1 the -z half; the main wing's angle is read off the other)
        const d0 = p.cut === 1 ? 0 : surf(p, wd.area / 2, v3(ch.y * cg, -ch.x * cg, sg), ch, s - cz, kd, p === this.mainWing, W, ge, dw);
        const d1 = p.cut === -1 ? 0 : surf(p, wd.area / 2, v3(ch.y * cg, -ch.x * cg, -sg), ch, -s - cz, kd, p === this.mainWing && p.cut === 1, W, ge, dw);
        p.deflect = (d0 + d1) / 2; p.aileron = (d0 - d1) / 2;
        if (p.cut) { // (the roll its lost half leaves, the controls can't take back: DEATH_CUT_ROLL)
          const k = p.cut === 1, tr = DEATH_CUT_ROLL * surf(p, wd.area / 2, v3(ch.y * cg, -ch.x * cg, k ? -sg : sg), ch, (k ? -s : s) - cz, kd, false, W, ge, dw, true);
          T.x += P.F.x * tr; T.y += P.F.y * tr; T.z += P.F.z * tr;
        }
      }
      // a fin works from where it stands; a twin pair as one fin of twice the area on the centreline
      for (const p of this.vtails) {
        const ar = p.def.w * p.def.h * 0.7 * partZs(p).length;
        p.deflect = surf(p, ar, v3(0, 0, 1), partAxis(p), partZc(p) - cz, 0.4, false, null, 1);
      }
      this.slip = Math.asin(clamp(hz, -1, 1));
      if (plane) this.rollNat = rollD > 0 ? rollA / rollD : 0; // the rate full roll would settle at, by the air alone
      // the fuselage and fin together resist yawing more than the fin alone works out to here: this damps
      // the nose's swing back and forth after a sideslip (the fishtail)
      if (this.kind === 'plane' && this.vtails.length) {
        let c = 0;
        for (const p of this.vtails) { const arm = p.y - this.com.y; c += p.def.w * p.def.h * partZs(p).length * arm * arm; }
        const wu = wb.x * P.U.x + wb.y * P.U.y + wb.z * P.U.z, k = 0.5 * rho * v * 3.5 * c * 4 * wu;
        T.x -= P.U.x * k; T.y -= P.U.y * k; T.z -= P.U.z * k;
      }
      this.strain = strain;
      this.nz = (Fb.x * P.U.x + Fb.y * P.U.y + Fb.z * P.U.z) / (this.mass * G0); // load factor through the floor
      // too fast: past its own limit (equivalent airspeed, or a Mach number where it has one) a wing flutters.
      // Stress builds, the quicker the further over, and it tears off; far over (1.3 times), at once. Noodle
      // wings give at half the speed, a shot-up wing a little sooner. The Mach limit fades out in thin air (on
      // Earth from about 21 down to 15 km), so it can't shake a wing apart high up. Only a craft someone flies.
      // overspeed is the worst wing's speed over its limit (past 1 it flutters). overWarn is the same for the
      // warning (from 0.9), which also counts the full Mach limit in thin air on the way down, so a craft
      // coming home too fast hears about it before the air thickens; overMach, the warning is about Mach.
      const eas = Math.sqrt(this.dynP / 0.6), thin = smoothstep(0.02, 0.06, (rho * 1.2) / b.rho0), live = !!this.control && !this.isDebris; // (eas: sqrt(2q / 1.2), the HUD speed at sea level; thin: by the air's share of its sea-level density)
      const sink = thin < 1 && this.vSpeed() < 0;
      let over = 0, warn = 0, overM = false;
      for (const p of this.wings) {
        const W = wingAero(p.def);
        if (!W.vne) continue;
        const k = (noodle ? 0.5 : 1) * (p.hp != null && hasCombat() ? Math.sqrt(Combat.liftK(p)) : 1);
        const re = eas / (W.vne * k), m = W.mmax ? M / (W.mmax * k) : 0, rm = m * thin, r = Math.max(re, rm), w = Math.max(re, sink ? m : rm);
        if (r > over) over = r;
        if (w > warn) { warn = w; overM = w > re; }
        if (r > 1 && live) {
          p.stress = (p.stress || 0) + ((r - 1) * 3 + 0.12) * dt;
          if ((r > 1.3 || p.stress >= 1) && !rip.includes(p)) { rip.push(p); this.ripWhy = 'speed'; }
        }
      }
      this.overspeed = over; this.overWarn = warn; this.overMach = overM;
    } else {
      for (const p of this.wings) { p.deflect = 0; p.aileron = 0; }
      if (this.kind === 'plane') this.rollNat = 0;
      this.strain = 0; this.overspeed = 0; this.overWarn = 0; this.overMach = false; this.nz = 0;
    }
    // (the ships update) the water on a craft that floats: buoyancy ring by ring, the hull's drag and lift, its screws and
    // rudders, into this.hF and this.hT (part axes; ship.js). Not in this.lift (the air's alone), in gForce
    if (this.sh) Ship.forces(this, dt, vb, wb, sim);
    if (this.updateHeat(dt, rho, v, vb, sim)) return;

    // integrate: forces into sim axes, then Euler's equations for the spin
    const Fw = qrot(this.q, Fb.x, Fb.y, Fb.z, _t1), im = 1 / this.mass;
    ax += Fw.x * im; ay += Fw.y * im; az += Fw.z * im;
    const Fa = qrot(this.q, Fb.x - eng.F.x, Fb.y - eng.F.y, Fb.z - eng.F.z, _t2);
    this.lift = (Fa.x * this.x + Fa.y * this.y + Fa.z * this.z) / r; // aerodynamic force, upwards
    const sh = this.sh;
    if (sh && this.hF) { // (the water's force, and its added mass: the step's acceleration scaled on each part axis, ship.js)
      const H = qrot(this.q, this.hF.x, this.hF.y, this.hF.z, _t3);
      ax += H.x * im; ay += H.y * im; az += H.z * im;
      if (sh.fsub > 0) { const A = Ship.addedMass(this, ax, ay, az, gk, _t3); ax = A.x; ay = A.y; az = A.z; }
    }
    this.vx += ax * dt; this.vy += ay * dt; this.vz += az * dt;
    if (this.kind === 'plane') { // (the rate the flight path turns about the pitch axis: what holds the AoA, for a plane's AoA limit)
      const v2 = this.vx * this.vx + this.vy * this.vy + this.vz * this.vz, R = qrot(this.q, this.pilot.R.x, this.pilot.R.y, this.pilot.R.z, _t3);
      this.pathQ = v2 > 1 ? ((this.vy * az - this.vz * ay) * R.x + (this.vz * ax - this.vx * az) * R.y + (this.vx * ay - this.vy * ax) * R.z) / v2 : 0;
    }
    const Iw = this.mulI(wb, _t2), gyro = cross3(wb, Iw, _t3);
    const dw = this.mulInvI(sh && this.hT ? v3(T.x + this.hT.x - gyro.x, T.y + this.hT.y - gyro.y, T.z + this.hT.z - gyro.z) : v3(T.x - gyro.x, T.y - gyro.y, T.z - gyro.z));
    if (sh && sh.fsub > 0) { const k = sh.kI, f = sh.fsub; dw.x /= 1 + k.x * f; dw.y /= 1 + k.y * f; dw.z /= 1 + k.z * f; } // (the water's added inertia)
    wb.x += dw.x * dt; wb.y += dw.y * dt; wb.z += dw.z * dt;
    const sp = len3(wb);
    if (sp > MAX_SPIN) { wb.x *= MAX_SPIN / sp; wb.y *= MAX_SPIN / sp; wb.z *= MAX_SPIN / sp; }
    qrot(this.q, wb.x, wb.y, wb.z, this.av);
    this.x += this.vx * dt; this.y += this.vy * dt; this.z += this.vz * dt;
    this.integrateSpin(dt);

    this.thrust = sh ? eng.total + sh.T : eng.total; // (a ship's screws push too)
    this.accel = eng.total / m0;
    this.gForce = Math.hypot(ax - gk * this.x, ay - gk * this.y, az - gk * this.z) / G0;
    this.ground(dt, sim);
    if (this.rip.length) {
      const r = this.rip.filter((p) => this.byId.has(p.id)), why = this.ripWhy || 'g';
      this.rip = []; this.ripWhy = null;
      if (r.length && sim.ripParts) sim.ripParts(this, r, why);
    }
  }

  integrateSpin(dt) {
    const a = this.av, q = this.q, h = 0.5 * dt;
    const w = q.w - h * (a.x * q.x + a.y * q.y + a.z * q.z), x = q.x + h * (a.x * q.w + a.y * q.z - a.z * q.y);
    const y = q.y + h * (a.y * q.w + a.z * q.x - a.x * q.z), z = q.z + h * (a.z * q.w + a.x * q.y - a.y * q.x);
    q.w = w; q.x = x; q.y = y; q.z = z;
    qnorm(q);
  }

  // Reentry heating: the leading face takes the heat; everything cools by radiation.
  updateHeat(dt, rho, v, vb, sim) {
    // compression heating only matters well above the speed of sound (jets don't glow; reentries do)
    const flux = rho > 0 ? rho * v * v * v * smoothstep(500, 1400, v) : 0;
    // [WP10b] a ship under 500 m/s (no flux) with every part at AMBIENT_T after the last step's heat (shipLoops' cool): the
    // loop below would leave each part's temperature as it is (T + (0 - 0·0.08)·dt), burn none and find the worst 0.
    // (Only this method changes a vessel's parts' temperatures; a part new or restored comes with a new parts array, or
    // a longer one: death.js's cut half, Vessel.restore, makePart's AMBIENT_T)
    const SL = this.shipLoops();
    if (SL && SL.cool && flux === 0 && Number.isFinite(dt)) { this.maxHeat = 0; this.heatFlux = flux; return false; }
    let front = -Infinity;
    if (flux > 2e6) {
      const lx = vb.x / v, ly = vb.y / v, sz = vb.z / v, lz = Math.abs(sz);
      for (const p of this.parts) {
        const d = partDims(p);
        // where it sits across: a part off the centre line, or a pair moved out from its usual spread
        const across = p.def.twinZ ? (partZ(p) - p.def.twinZ) * Math.abs(sz) : partZ(p) * sz;
        p._lead = p.x * lx + p.y * ly + Math.abs((d.w / 2) * lx) + Math.abs((d.h / 2) * ly) + (partDepth(p) / 2) * lz + across;
        if (p._lead > front) front = p._lead;
      }
    }
    let burned = null, worst = 0;
    for (const p of this.parts) {
      const T = p.temp || AMBIENT_T;
      const exposure = flux > 2e6 ? (p._lead >= front - 0.3 ? 1 : 0.12) : 0;
      p.temp = T + (flux * 2.8e-6 * exposure - (T - AMBIENT_T) * 0.08) * dt;
      const k = (p.temp - AMBIENT_T) / (p.def.maxTemp - AMBIENT_T);
      if (k > worst) worst = k;
      if (p.temp > p.def.maxTemp) (burned || (burned = [])).push(p);
    }
    this.maxHeat = worst;
    this.heatFlux = flux;
    if (burned) {
      sim.toast(`${burned[0].def.name} overheated`, 'warn');
      sim.breakParts(this, burned, 'heat');
      return true;
    }
    // [WP10b] (a ship: cool when every part came out of this at AMBIENT_T exactly, with no flux; none warmer than it if
    // the worst is 0, so this looks only while it could be so, and stops at the first part that isn't)
    if (SL && SL === this._shl) SL.cool = flux === 0 && worst === 0 && Number.isFinite(dt) && this.parts.every((p) => p.temp === AMBIENT_T);
    return false;
  }

  // [WP10b] How far under its centre of mass (along its vertical) its hull's and wheels' lowest point can lie (less a
  // wheel's radius): their box in body axes (made once a hull) against the way down in those axes, 1 cm more; never short
  lowReach() {
    let H = this._hb;
    if (!H || H.hull !== this.hull || H.wheels !== this.wheelPts) {
      H = this._hb = { hull: this.hull, wheels: this.wheelPts, x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity, z0: Infinity, z1: -Infinity, r: 0, u: v3(), qc: { w: 1, x: 0, y: 0, z: 0 } };
      for (const L of [this.hull, this.wheelPts]) for (const k of L) {
        const z = k.z || 0;
        if (k.x < H.x0) H.x0 = k.x; if (k.x > H.x1) H.x1 = k.x; if (k.y < H.y0) H.y0 = k.y; if (k.y > H.y1) H.y1 = k.y; if (z < H.z0) H.z0 = z; if (z > H.z1) H.z1 = z;
        if (L === this.wheelPts && k.r > H.r) H.r = k.r;
      }
    }
    if (!(H.x1 >= H.x0)) return 0;
    const r = Math.hypot(this.x, this.y, this.z) || 1, c = this.com, cz = c.z || 0, q = this.q;
    H.qc.w = q.w; H.qc.x = -q.x; H.qc.y = -q.y; H.qc.z = -q.z;
    const u = qrot(H.qc, this.x / r, this.y / r, this.z / r, H.u); // (up, in body axes)
    const lo = (a, b, m) => Math.min(a * m, b * m);
    return -(lo(H.x0 - c.x, H.x1 - c.x, u.x) + lo(H.y0 - c.y, H.y1 - c.y, u.y) + lo(H.z0 - cz, H.z1 - cz, u.z)) + H.r + 0.01;
  }
  // [WP10b] The highest the bed can lie (over the body's radius) under any of its hull's and wheels' points: the top
  // lattice node within BED_M steps of each one's cell when they were last looked at (Terrain.latticeTop), kept while
  // none of them can have moved 0.9 of BED_M steps since (its centre's way and its turn times its farthest point); then
  // looked at again. +Infinity by the track. (lowReach first: its box gives the farthest point)
  bedTop(b) {
    const H = this._hb, c = this.com, cz = c.z || 0, q = this.q;
    let M = this._bt;
    if (M && M.hull === this.hull && M.wheels === this.wheelPts && M.b === b && M.cx === c.x && M.cy === c.y && M.cz === cz) {
      const d = Math.hypot(this.x - M.x, this.y - M.y, this.z - M.z), th = 2 * Math.acos(Math.min(1, Math.abs(q.w * M.qw + q.x * M.qx + q.y * M.qy + q.z * M.qz)));
      if (d + M.lever * th < M.lim) return M.top;
    }
    if (!H || H.hull !== this.hull || H.wheels !== this.wheelPts || !(H.x1 >= H.x0)) return Infinity;
    const lever = Math.hypot(Math.max(Math.abs(H.x0 - c.x), Math.abs(H.x1 - c.x)), Math.max(Math.abs(H.y0 - c.y), Math.abs(H.y1 - c.y)), Math.max(Math.abs(H.z0 - cz), Math.abs(H.z1 - cz)));
    const N = this.hull.length + this.wheelPts.length, m = BED_M;
    // (a point d m off moves by under d·R/(ρ·GS) lattice steps in angle, ρ its distance from the axis; d·R/|P| in z)
    const rho = Math.hypot(this.x, this.y) - lever - 2 * m * Terrain.GS;
    if (!M || M.A.length < N) M = { A: new Float64Array(N), Z: new Float64Array(N), loc: {} };
    Object.assign(M, { hull: this.hull, wheels: this.wheelPts, b, cx: c.x, cy: c.y, cz, x: this.x, y: this.y, z: this.z, qw: q.w, qx: q.x, qy: q.y, qz: q.z, lever,
      lim: rho > 0 ? (0.9 * m * Terrain.GS * rho) / b.radius : 0 });
    this._bt = M;
    let i = 0;
    for (const L of [this.hull, this.wheelPts]) for (const k of L) {
      const o = qrot(q, k.x - c.x, k.y - c.y, (k.z || 0) - cz);
      Terrain.locate(b, this.x + o.x, this.y + o.y, this.z + o.z, M.loc);
      M.A[i] = M.loc.a; M.Z[i] = M.loc.z; i++;
    }
    return (M.top = Terrain.latticeTop(b, M.A, M.Z, N, m));
  }
  // Ground and water contact with impulses at the hull's corners and the wheels' rims.
  ground(dt, sim) {
    if (this.gear.length) return Gear.ground(this, dt, sim); // tracks and armoured wheels: their own contact (gear.js)
    const b = this.body, R = b.radius, r = this.radius();
    const clear = () => { this.landed = false; this.splashed = false; this.wheelsDown = false; this.contactTime = 0; };
    // the props' solid boxes within its reach (props.js: houses, walls, rocks, sandbags, containers...), or null: none
    // near, the same steps as ever
    const pb = b === EARTH && typeof Props !== 'undefined' ? Props.solidAt(this, dt) : null;
    if (!pb && r - this.reach > R + b.terrainMax + 5) return clear();
    // (the ships update: a craft that floats meets the sea bed, the ground and the carriers' decks, never the sea's
    // surface: ship.js floats it; one copy of the crash, dent, friction and rest rules below, with the bed's own limit)
    const hy = this.sh, surf = hy ? Ship.floorAt : Terrain.surfaceAt;
    const L0 = this.surfaceSpot(), dk = Terrain.deckAt(b, L0.a, L0.z, this.reach + 2); // part of the craft may be over a carrier's deck
    const dkT = typeof Ship !== 'undefined' && Ship.D.length ? Ship.deckTop(this) : -Infinity; // [WP6] (a ship's deck near: its top is ground too)
    const h0 = Math.max(surf(b, L0.a, L0.z), dk === dk ? dk : -Infinity, dkT), lim0 = R + h0 + 2 + this.reach * 0.3;
    if (!pb && r - this.reach > lim0) return clear();
    // [WP10b] a craft that floats, all of its hull's and wheels' points over lim0 (each probe's own test below, worked out
    // at once from their box: a ship's hull has hundreds, every step, and in a shallow sea, the Shetland Sound's 15-40 m,
    // the reach test above never clears a long ship); no deck near, no props. Or all of them over the highest the bed can
    // be under them (bedTop: every probe's floor, the lattice's, no higher; no carrier's deck near)
    if (hy && !pb && dkT === -Infinity) { const lo = r - this.lowReach(); if (lo > lim0 || (!(dk === dk) && lo > R + this.bedTop(b))) return clear(); }
    const contacts = [], loc = {}, cz = this.com.z || 0;
    const probe = (k, rad, wheel) => {
      const o = qrot(this.q, k.x - this.com.x, k.y - this.com.y, k.z - cz);
      const px = this.x + o.x, py = this.y + o.y, pz = this.z + o.z, pr = Math.hypot(px, py, pz);
      if (pr - rad > lim0) return;
      Terrain.locate(b, px, py, pz, loc);
      const pen = R + surf(b, loc.a, loc.z, pr - rad - R) - (pr - rad);
      if (pen <= 0) return;
      const n = hy ? Ship.floorNormal(b, loc.a, loc.z) : Terrain.normalAt(b, loc.a, loc.z);
      if (rad) { o.x -= n.x * rad; o.y -= n.y * rad; o.z -= n.z * rad; }
      // deep under a deck's edge: that's the ship's side, not the deck (a crash, not a lift onto it; a craft that floats
      // meets a carrier's hull as a box instead: Ship.bump)
      const side = !hy && pen > 4 && Terrain.deckAt(b, loc.a, loc.z) === Terrain.deckAt(b, loc.a, loc.z);
      const c = { p: k.p, k, r: o, pen, n, wheel, side, float: !!k.p.def.float, water: hy ? false : Terrain.waterAt(b, loc.a, loc.z) };
      if (hy) c.bed = Terrain.waterAt(b, loc.a, loc.z); // (aground under water: the sea bed's limit and grip)
      contacts.push(c);
    };
    for (const k of this.hull) probe(k, 0, false);
    for (const k of this.wheelPts) if (!(k.retract && this.gearUp)) probe(k, k.r, true);
    if (pb) this.propContacts(pb, contacts, dt);
    if (dkT > -Infinity) Ship.deckContacts(this, contacts); // [WP6] (a moving deck: contacts relative to it, deckRel)
    if (!contacts.length) return clear();

    // crash check: far past a part's limit it breaks at once; a bit past it (or near it), it's dented (Gear.ground in
    // gear.js keeps a copy of this, and of the landing and rest rules below, for running gear: change both)
    const broken = new Set(), dents = new Map(), vp = v3();
    for (const k of contacts) {
      this.pointVel(k.r, vp);
      if (k.deck) Ship.deckRel(k, vp); // [WP6]
      const lim = (k.p.def.breakSpeed || DEFAULT_BREAK_SPEED) * (k.water ? 1.8 : k.bed ? SHIP.BED_CRASH : k.deck && k.deck.fly && this._hook && !this.gearUp ? this._hook : 1), s = -dot3(vp, k.n); // ([C2] a carrier's flight deck: a plane with its Tailhook down lands harder, ship.js's _hook)
      if (k.side || s > lim * (hasCombat() ? 1.6 : 1)) { broken.add(k.p); if (hy) this.bedHit(k, s, lim); }
      else if (k.water && !k.float && s > 0 && isAirKind(this.kind) && waterSlam(s, len3(vp))) broken.add(k.p); // (into the sea fast: no skipping on like a stone. Only vessel.js's: gear.js's copy is for ground vehicles)
      else if (hasCombat() && s > lim * 0.75) dents.set(k.p, Math.max(dents.get(k.p) || 0, s / lim));
      // a spinning propeller or rotor that touches the ground shatters
      const air = k.p.def.air;
      if (air && (air.kind === 'prop' || air.kind === 'rotor') && (k.p.rpm || 0) > 8 && !k.water && !(this.dr && this.dr.guarded.has(k.p.id) && s < 6)) broken.add(k.p); // (a drone's guarded motor: a light touch)
    }
    if (broken.size && (!Silly.on('bouncy') || contacts.some((k) => k.side))) {
      sim.breakParts(this, [...broken], 'impact');
      if (!hy || this.dead || [...broken].some((p) => !this.byId.has(p.id))) return; // [WP6] (a hull holed and kept by Ship.impactSea: its contacts still hold her)
    }
    if (dents.size && sim.vessels && !Silly.on('bouncy')) for (const [p, ratio] of dents) Combat.impact(this, p, ratio, sim);
    if (this.dead || !this.parts.length) return;
    const bounce = Silly.on('bouncy') ? 0.75 : 0;

    const wheelContacts = contacts.filter((k) => k.wheel);
    const driveContacts = wheelContacts.filter((k) => k.p.def.wheel.drive);
    this.wheelsDown = wheelContacts.length > 0;
    // aircraft roll freely: their stick flies them instead of driving
    this.canDrive = !this.aircraft && driveContacts.length > 0;
    const D = this.drive, ctl = this.ctl;
    const throttle = this.canDrive ? ctl.v : 0;
    const driving = this.canDrive && throttle !== 0;
    const braking = this.brake && this.wheelsDown;
    // steering: the front wheels turn, less the faster the craft goes
    const fwdW = qrot(this.q, D.F.x, D.F.y, D.F.z), vF = this.vx * fwdW.x + this.vy * fwdW.y + this.vz * fwdW.z;
    const steerIn = clamp(this.kind === 'plane' ? ctl.h + ctl.r + (this.sas === 'aim' ? this.aimSteer || 0 : 0) : ctl.h, -1, 1); // (a plane in Aim: the circle steers it too)
    // keep the sideways pull within what the tyres hold, so the craft slides rather than flips
    this.steer = steerIn * Math.min(this.kind === 'plane' ? 0.5 : 0.6, (this.kind === 'plane' ? 3 : 6) * this.wheelbase / Math.max(1, vF * vF));
    const cs = Math.cos(this.steer), sn = Math.sin(this.steer);
    const invM = 1 / this.mass, ir = v3(), t = v3(), rn = v3();
    const impulse = (k, dir, j) => {
      this.vx += dir.x * j * invM; this.vy += dir.y * j * invM; this.vz += dir.z * j * invM;
      cross3(k.r, dir, rn); this.invIWorld(rn, ir);
      this.av.x += ir.x * j; this.av.y += ir.y * j; this.av.z += ir.z * j;
    };
    const effMass = (k, dir) => { cross3(k.r, dir, rn); this.invIWorld(rn, ir); cross3(ir, k.r, t); return invM + dot3(t, dir); };
    const roll = braking ? 0.8 : this.canDrive ? (driving || Math.abs(this.wheelSpeed || 0) > 0.5 ? 0.04 : 0.9) : 0.025;
    for (const k of contacts) {
      if (!k.wheel && !k.float) continue;
      // rolling (or sliding) direction and sideways direction of each wheel or float on the ground
      const front = k.wheel && (k.k.x - this.com.x) * D.F.x + (k.k.y - this.com.y) * D.F.y > 0.3;
      const axle = front ? v3(D.R.x * cs - D.F.x * sn, D.R.y * cs - D.F.y * sn, D.R.z * cs - D.F.z * sn) : D.R;
      const aw = qrot(this.q, axle.x, axle.y, axle.z);
      k.t1 = norm3(cross3(aw, k.n)); k.t2 = cross3(k.n, k.t1);
      // floats glide on water and drag on land; a tail wheel swivels, so it barely resists sideways
      if (k.float) { k.mu1 = k.water ? 0.035 : 0.45; k.mu2 = k.water ? 0.4 : 0.8; }
      else { k.mu1 = k.p.def.wheel.caster && !braking ? 0.02 : roll; k.mu2 = k.water ? 0.15 : k.p.def.wheel.caster ? 0.25 : 0.8; }
    }
    for (let iter = 0; iter < 4; iter++) {
      for (const k of contacts) {
        const n = k.n;
        this.pointVel(k.r, vp);
        if (k.deck) Ship.deckRel(k, vp); // [WP6]
        const vn = dot3(vp, n);
        if (vn >= 0) continue;
        const jn = -vn * (vn < -2 ? 1 + bounce : 1) / effMass(k, n);
        impulse(k, n, jn);
        this.pointVel(k.r, vp);
        if (k.deck) Ship.deckRel(k, vp); // [WP6]
        if (k.t1) {
          let vt = dot3(vp, k.t1);
          impulse(k, k.t1, clamp(-vt / effMass(k, k.t1), -k.mu1 * jn, k.mu1 * jn));
          this.pointVel(k.r, vp);
          if (k.deck) Ship.deckRel(k, vp); // [WP6]
          vt = dot3(vp, k.t2);
          impulse(k, k.t2, clamp(-vt / effMass(k, k.t2), -k.mu2 * jn, k.mu2 * jn));
        } else {
          const vnn = dot3(vp, n);
          t.x = vp.x - n.x * vnn; t.y = vp.y - n.y * vnn; t.z = vp.z - n.z * vnn;
          const vt = len3(t);
          if (vt < 1e-6) continue;
          const dir = v3(t.x / vt, t.y / vt, t.z / vt), mu = k.water ? 0.15 : k.bed ? SHIP.BED_MU : 0.9;
          impulse(k, dir, Math.max(-vt / effMass(k, dir), -mu * jn));
        }
      }
    }
    let maxPen = 0, pn = null, propPen = 0, ppn = null;
    for (const k of contacts) if (k.prop) { if (k.pen > propPen) { propPen = k.pen; ppn = k.n; } } else if (k.pen > maxPen) { maxPen = k.pen; pn = k.n; }
    if (pn) { this.x += pn.x * maxPen * 0.9; this.y += pn.y * maxPen * 0.9; this.z += pn.z * maxPen * 0.9; }
    if (ppn) { this.x += ppn.x * propPen; this.y += ppn.y * propPen; this.z += ppn.z * propPen; } // (out of a prop's face at once)

    // driven wheels: a simple speed controller along the ground (the brake works through friction above)
    if (this.wheelsDown) {
      const n = wheelContacts[0].n, fn = dot3(fwdW, n);
      const f = norm3(v3(fwdW.x - n.x * fn, fwdW.y - n.y * fn, fwdW.z - n.z * fn));
      const vt = this.vx * f.x + this.vy * f.y + this.vz * f.z;
      if (this.canDrive && !braking) {
        let top = Infinity, acc = 0;
        for (const k of driveContacts) { top = Math.min(top, k.p.def.wheel.speed || 12); acc = Math.max(acc, k.p.def.wheel.accel || 2.5); }
        const grip = Math.min(1, driveContacts.length / Math.max(1, this.wheelPts.length));
        // drive towards the commanded speed; with no input, slow down gently instead of locking the wheels
        const accel = driving ? clamp((throttle * top - vt) * 1.5, -acc, acc) * grip : clamp(-vt * 1.2, -2, 2) * grip;
        this.vx += f.x * accel * dt; this.vy += f.y * accel * dt; this.vz += f.z * accel * dt;
      }
      this.wheelSpeed = vt;
      if (!braking) for (const w of this.wheels) w.spin = ((w.spin || 0) - (vt / wheelGeom(w).r) * dt) % TAU;
    }
    this.splashed = contacts.some((k) => k.water);
    this.onFloats = contacts.some((k) => k.float);
    if (contacts.some((k) => k.water && !k.float)) { // ploughing through water (floats skim over it)
      const k = Math.exp(-0.6 * dt);
      this.vx *= k; this.vy *= k; this.vz *= k; this.av.x *= k; this.av.y *= k; this.av.z *= k;
    }

    this.contactTime += dt;
    const sp = this.speed();
    this.landed = this.contactTime > 0.2 && sp < 1.5;
    if (this.landed && !driving && sp < 0.15 && len3(this.av) < 0.05 && this.thrust < this.mass * 0.2) {
      this.restTime += dt;
      if (this.restTime > 0.5) { this.vx = 0; this.vy = 0; this.vz = 0; this.av.x *= 0.5; this.av.y *= 0.5; this.av.z *= 0.5; }
    } else this.restTime = 0;
  }

  // [WP6] a hydro vessel's broken part's worst contact this step (Ship.impactSea reads it: a hull holed and kept, or past
  // IMPACT.remove × its limit torn off): its speed into the bed over the limit, and where (part space)
  bedHit(k, s, lim) {
    const H = this._bedHit || (this._bedHit = new Map()), h = H.get(k.p), r = s / lim;
    if (h && h.r >= r) return;
    const c = this.com, o = qunrot(this.q, k.r.x, k.r.y, k.r.z);
    H.set(k.p, { r, s, lim, x: o.x + c.x, y: o.y + c.y });
  }

  // The props' solid boxes (Props.solidAt: { c, u: three unit axes, e: half sizes }) against the hull's points and the
  // wheels (a wheel's box grown by its radius), each point swept back along its own motion over this step, so a thin wall
  // isn't passed through between two steps: a contact on the face it came in by (the shallowest, for one already
  // inside), as deep as it is past that face. The crash, dent and push rules are the ground's (ground()).
  propContacts(boxes, contacts, dt) {
    const cz = this.com.z || 0, vp = v3();
    const probe = (k, rad) => {
      const o = qrot(this.q, k.x - this.com.x, k.y - this.com.y, k.z - cz), px = this.x + o.x, py = this.y + o.y, pz = this.z + o.z;
      this.pointVel(o, vp);
      let best = null;
      for (const B of boxes) {
        const dx = px - B.c.x, dy = py - B.c.y, dz = pz - B.c.z, U = B.u, E = B.e;
        // the point now and a step ago, in the box's axes
        let t0 = 0, t1 = 1, ax = -1, inside = true;
        const l = [0, 0, 0], l0 = [0, 0, 0];
        for (let i = 0; i < 3; i++) {
          const u = U[i], e = E[i] + rad, li = dx * u.x + dy * u.y + dz * u.z, di = (vp.x * u.x + vp.y * u.y + vp.z * u.z) * dt, si = li - di;
          l[i] = li; l0[i] = si;
          if (Math.abs(si) > e) inside = false;
          // the swept segment si -> li against the slab |x| <= e
          if (Math.abs(di) < 1e-12) { if (Math.abs(li) > e) { t0 = 2; break; } continue; }
          let ta = (-e - si) / di, tb = (e - si) / di;
          if (ta > tb) { const x = ta; ta = tb; tb = x; }
          if (ta > t0) { t0 = ta; ax = i; }
          if (tb < t1) t1 = tb;
          if (t0 > t1) break;
        }
        if (t0 > t1 || t0 > 1) continue;
        let n, pen;
        if (inside || ax < 0) { // (already in it a step ago: out by its nearest face)
          let lo = Infinity;
          for (let i = 0; i < 3; i++) { const d = E[i] + rad - Math.abs(l[i]); if (d < lo) { lo = d; ax = i; } }
          if (!(lo > 0)) continue;
          const sg = l[ax] < 0 ? -1 : 1;
          n = v3(U[ax].x * sg, U[ax].y * sg, U[ax].z * sg); pen = lo;
        } else {
          const sg = l0[ax] < 0 ? -1 : 1; // (the side it came from)
          n = v3(U[ax].x * sg, U[ax].y * sg, U[ax].z * sg); pen = E[ax] + rad - sg * l[ax];
          if (!(pen > 0)) continue;
        }
        if (!best || pen > best.pen) best = { n, pen };
      }
      if (!best) return;
      const n = best.n;
      if (rad) { o.x -= n.x * rad; o.y -= n.y * rad; o.z -= n.z * rad; }
      contacts.push({ p: k.p, k, r: o, pen: best.pen, n, wheel: false, side: false, float: false, water: false, prop: true });
    };
    for (const k of this.hull) probe(k, 0);
    for (const k of this.wheelPts) if (!(k.retract && this.gearUp)) probe(k, k.r);
  }

  // An impulse j (N·s) along dir (sim axes) at a part-space point P: the same arithmetic as ground()'s contacts
  // (recoil, a heavy hit, a shove from another vehicle).
  applyImpulse(P, dir, j) {
    const r = qrot(this.q, P.x - this.com.x, P.y - this.com.y, (P.z || 0) - (this.com.z || 0), _ia), k = j / this.mass;
    this.vx += dir.x * k; this.vy += dir.y * k; this.vz += dir.z * k;
    const ir = this.invIWorld(cross3(r, dir, _ib), _ic);
    this.av.x += ir.x * j; this.av.y += ir.y * j; this.av.z += ir.z * j;
  }

  // Rest on the surface of `body` at angle `ang` and depth z0, turned by `rot` (about the depth axis)
  // from upright there (part x east, y up, z north), then by `yaw` about the vertical.
  placeOnSurface(body, ang, rot, z0 = 0, yaw = 0) {
    this.body = body;
    const lat = z0 / body.radius, cl = Math.cos(lat);
    const F = surfaceFrame(cl * Math.cos(ang), cl * Math.sin(ang), Math.sin(lat));
    this.q = qmul(qbasis(F.east, F.up, F.north), qmul(qaxis(0, 1, 0, yaw), qaxis(0, 0, 1, rot)));
    const u = F.up, cz = this.com.z || 0;
    let low = Infinity;
    for (const k of this.hull) low = Math.min(low, dot3(qrot(this.q, k.x - this.com.x, k.y - this.com.y, k.z - cz, _t1), u));
    for (const k of this.wheelPts) low = Math.min(low, dot3(qrot(this.q, k.x - this.com.x, k.y - this.com.y, k.z - cz, _t1), u) - k.r);
    const r = body.radius + Terrain.surfaceAt(body, ang, z0) - low + 0.02;
    this.x = u.x * r; this.y = u.y * r; this.z = u.z * r;
    this.vx = 0; this.vy = 0; this.vz = 0; this.av = v3();
    this.landed = true;
  }

  // Engines/separators/chutes that respond to a tap.
  activatePart(p, sim) {
    if (!this.byId.has(p.id)) return false;
    if (p.def.thrust) {
      if (p.def.solid && p.active) { sim.toast('Solid boosters can’t be shut down'); return false; }
      p.active = !p.active;
      if (p.active && !this.hasFuelFor(p)) { sim.toast(`${p.def.name}: no fuel`); p.active = false; }
      return true;
    }
    if (p.def.separator) { sim.fireSeparator(this, p); return true; }
    if (p.def.chute) return sim.deployChute(this, p);
    return false;
  }

  hitTest(lx, ly, pad = 0.25) {
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const r = partRect(this.parts[i]);
      if (lx >= r.l - pad && lx <= r.r + pad && ly >= r.b - pad && ly <= r.t + pad) return this.parts[i];
    }
    return null;
  }

  totalFuel() { let f = 0; for (const p of this.parts) f += p.fuel; return f; }

  stageFuel() {
    let fuel = 0, cap = 0;
    for (const g of this.groups) {
      if (!g.engines.some((e) => e.active)) continue;
      for (const t of g.tanks) { fuel += t.fuel; cap += t.def.fuel * 1000; }
    }
    return { fuel, cap };
  }

  // Split off every part not connected to the control part (or the first part).
  splitComponents() {
    const ctrl = this.keepPart || this.parts[0];
    if (!ctrl) return [];
    const keep = componentOf(ctrl.id, this.adj);
    const rest = this.parts.filter((p) => !keep.has(p.id));
    if (!rest.length) return [];
    const pieces = [];
    const left = new Set(rest.map((p) => p.id));
    while (left.size) {
      const start = left.values().next().value;
      const comp = componentOf(start, this.adj);
      const pp = rest.filter((p) => comp.has(p.id));
      for (const p of pp) left.delete(p.id);
      pieces.push(pp);
    }
    this.parts = this.parts.filter((p) => keep.has(p.id));
    // stages after the one being fired now; the current stage is never touched so the index stays valid
    const remaining = this.stages.slice(this.stageIdx + 1);
    const out = [];
    for (const pp of pieces) {
      const ids = new Set(pp.map((p) => p.id));
      const adj = new Map();
      for (const p of pp) adj.set(p.id, new Set([...this.adj.get(p.id)].filter((id) => ids.has(id))));
      const v = new Vessel(pp, adj, this.body);
      const rel = qrot(this.q, v.com.x - this.com.x, v.com.y - this.com.y, (v.com.z || 0) - (this.com.z || 0));
      v.x = this.x + rel.x; v.y = this.y + rel.y; v.z = this.z + rel.z;
      const pv = this.pointVel(rel);
      v.vx = pv.x; v.vy = pv.y; v.vz = pv.z;
      v.q = quat(this.q.w, this.q.x, this.q.y, this.q.z); v.av = v3(this.av.x, this.av.y, this.av.z);
      v.throttle = this.throttle;
      v.kind = this.kind;
      v.gearUp = this.gearUp;
      v.isDebris = !v.control;
      v.name = v.control ? `${this.name} (${v.control.def.name})` : 'Debris';
      v.stages = remaining.map((st) => st.filter((id) => ids.has(id))).filter((st) => st.length);
      if (this.hydro) v.hydroFrom = true; // (the ships update: a piece of a craft that floated sinks or floats in the water, never on a solid sea)
      v.rebuildGroups();
      out.push(v);
    }
    for (const id of [...this.adj.keys()]) if (!this.parts.some((p) => p.id === id)) this.adj.delete(id);
    for (const set of this.adj.values()) for (const id of [...set]) if (!this.adj.has(id)) set.delete(id);
    const mine = new Set(this.parts.map((p) => p.id));
    this.stages = [...this.stages.slice(0, this.stageIdx + 1), ...remaining.map((st) => st.filter((id) => mine.has(id))).filter((st) => st.length)];
    if (this.hydro) this.hydroFrom = true; // (and so does what is left of it, its hull shot away or not)
    this.rebuildGroups();
    return out;
  }

  serialize() {
    return {
      body: this.body.id, x: this.x, y: this.y, z: this.z, vx: this.vx, vy: this.vy, vz: this.vz,
      q: [this.q.w, this.q.x, this.q.y, this.q.z], av: [this.av.x, this.av.y, this.av.z],
      throttle: this.throttle, sas: this.sas, isDebris: this.isDebris, name: this.name, kind: this.kind, flaps: this.flaps, gearUp: this.gearUp,
      stages: this.stages, stageIdx: this.stageIdx, landed: this.landed,
      parts: this.parts.map((p) => gvSave(p, { id: p.id, type: p.type, x: p.x, y: p.y, z: p.z, att: p.att, skin: p.skin, rot: p.rot || 0, flip: p.flip, fuel: p.fuel, active: p.active,
        deployed: p.deployed, used: p.used, fired: p.fired, temp: p.temp, flameout: p.flameout, hp: p.hp, ammo: p.ammo, store: p.store, ...(p.cut ? { cut: p.cut } : {}) }, !!this.sh)),
      adj: [...this.adj].map(([k, v]) => [k, [...v]]),
      ...(this.tailLost ? { tailLost: true } : {}), // (a helicopter spinning without its tail rotor)
      ...(this.gv && this.swaps && this.swaps.length ? { swaps: this.swaps.map((q) => ({ role: q.role, t: q.t })) } : {}), // (a seat waiting for someone: armour.js)
      ...(this.sh ? { sh: { tel: this.sh.tel, dcPri: this.sh.dcPri, ciwsOn: this.sh.ciwsOn }, ...(this.fate ? { fate: this.fate } : {}) } : {}), // ([WP8] a ship's helm and how she was lost)
      ...(this.hydroFrom ? { hydroFrom: true } : {}), // ([WP8] a piece of a ship: in the water, never on a solid sea)
    };
  }

  static restore(d) {
    // (ids are kept, so att still names the host; one that went with another piece, or none, is dropped)
    const parts = d.parts.filter((q) => q && hasOwn(PARTS, q.type)).map((q) => {
      const def = PARTS[q.type], p = makePart(q.type, q.x, q.y);
      Object.assign(p, q, { def, z: cleanZ(q.z, def), skin: cleanSkin(q.skin, def) });
      gvLoad(p); airLoad(p); seaLoad(p); // ([WP8] seaLoad: holes, water, rudders, fires: a ship's only)
      return p;
    });
    cleanAtt(parts);
    const ids = new Set(parts.map((p) => p.id));
    const adj = new Map(d.adj.filter(([k]) => ids.has(k)).map(([k, v]) => [k, new Set(v.filter((id) => ids.has(id)))]));
    for (const p of parts) if (!adj.has(p.id)) adj.set(p.id, new Set());
    const v = new Vessel(parts, adj, BODY_BY_ID[d.body] || EARTH);
    Object.assign(v, { throttle: d.throttle, sas: d.sas || 'hold', isDebris: d.isDebris, name: d.name || 'Vessel',
      stages: d.stages || [], stageIdx: d.stageIdx || 0, landed: !!d.landed, kind: d.kind || 'rocket', flaps: d.flaps || 0, gearUp: !!d.gearUp });
    // flights saved before the third dimension only turned about z
    v.q = d.q ? qnorm(quat(...d.q)) : qaxis(0, 0, 1, d.rot || 0);
    v.av = d.av ? v3(...d.av) : v3(0, 0, d.w || 0);
    for (const p of parts) if (p.def.wheel && p.def.wheel.retract) p.retracted = v.gearUp;
    if (v.kind === 'drone' && v.sas !== 'hold' && v.sas !== 'acro') v.sas = 'hold'; // (a drone flies Level or Acro)
    if (d.hydroFrom === true && (isSea(v.kind) || parts.some((p) => p.def.ship))) v.hydroFrom = true; // ([WP8] a piece of a ship reloads in the water: before rebuildGroups' hydro flag; only a sea kind's piece, or one with ship parts aboard: an old craft's save restores as that craft)
    v.rebuildGroups();
    if (v.sh && d.sh && typeof d.sh === 'object') { // [WP8] (her helm, cleaned)
      if (Number.isFinite(d.sh.tel)) v.sh.tel = clamp(Math.round(d.sh.tel), -3, 4);
      if (d.sh.dcPri === 'auto' || d.sh.dcPri === 'flood' || d.sh.dcPri === 'fire') v.sh.dcPri = d.sh.dcPri;
      if (typeof d.sh.ciwsOn === 'boolean') v.sh.ciwsOn = d.sh.ciwsOn;
    }
    if (v.sh && v.sh.hulls.length && (d.fate === 'sunk' || d.fate === 'capsized' || d.fate === 'magazine' || d.fate === 'action')) { v.fate = d.fate; v.doomed = 0; v.ko = { why: 'ship', x: d.fate === 'magazine', t: 0 }; } // ([WP8] still going down)
    if (d.tailLost === true && v.rotors.length && !v.tailRotors.length) v.tailLost = true;
    if (v.gv && Array.isArray(d.swaps)) { const sw = d.swaps.filter((q) => q && (q.role === 'driver' || q.role === 'gunner') && Number.isFinite(q.t)).slice(0, 4).map((q) => ({ role: q.role, t: clamp(q.t, 0, 4) })); if (sw.length) v.swaps = sw; }
    // rebuildGroups shifts position for the COM; restore the saved values
    Object.assign(v, { x: d.x, y: d.y, z: d.z || 0, vx: d.vx, vy: d.vy, vz: d.vz || 0 });
    return v;
  }
}
