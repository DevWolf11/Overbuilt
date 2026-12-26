'use strict';
// Part catalogue, attachment rules, staging, Δv and part drawing.
// Units: metres, tonnes, kN, seconds, kelvin.

const PART_CATEGORIES = [
  { id: 'command', name: 'Command' },
  { id: 'fuel', name: 'Fuel' },
  { id: 'engine', name: 'Engines' },
  { id: 'coupling', name: 'Coupling' },
  { id: 'aero', name: 'Aero' },
  { id: 'utility', name: 'Utility' },
  { id: 'structure', name: 'Structure' },
  { id: 'cabins', name: 'Cockpits' },
  { id: 'air', name: 'Fuselage' },
  { id: 'wings', name: 'Wings' },
  { id: 'airEng', name: 'Aero engines' },
  { id: 'airGear', name: 'Gear' },
  { id: 'weapons', name: 'Weapons' },
  { id: 'ground', name: 'Ground' },
  // the ground update's parts (tanks and other armour): kinds of part, so any craft may carry them
  { id: 'hulls', name: 'Hulls' },
  { id: 'turrets', name: 'Turrets' },
  { id: 'drive', name: 'Drive' },
  { id: 'guns', name: 'Guns' },
  { id: 'launchers', name: 'Launchers' },
  { id: 'crew', name: 'Crew & ammo' },
  { id: 'kit', name: 'Kit' },
  // the big update's drones (the Drone kind's four tabs; after Kit, so the ground tabs keep their places)
  { id: 'drFrame', name: 'Frames' },
  { id: 'drPower', name: 'Motors & power' },
  { id: 'drLink', name: 'Links & sensors' },
  { id: 'drPay', name: 'Payloads' },
  // the ships update's five tabs (the Ship kind's; after the drones', so the ground and drone tabs keep their places, and
  // before Radar, which stays last)
  { id: 'shHull', name: 'Ship hulls' },
  { id: 'shSuper', name: 'Superstructure' },
  { id: 'shDrive', name: 'Propulsion' },
  { id: 'shArms', name: 'Naval weapons' },
  { id: 'shKit', name: 'Ship kit' },
  // the carriers update's Flight deck tab (after the ships update's, before Radar)
  { id: 'shAir', name: 'Flight deck' },
  // the big update's radar parts (planes and helicopters; last, so the ground and drone tabs keep their places)
  { id: 'radar', name: 'Radar' },
];

// Vehicle kinds decide where a design launches and how the builder shows it. launchRot is the
// craft's rotation at launch: planes are built and launched nose-right (local +y points east). cats: the
// part tabs the builder shows for it, in order (More shows the rest: any part still goes on any craft).
const VEHICLE_KINDS = {
  rocket: { id: 'rocket', name: 'Rocket', site: 'pad', launchRot: 0, cats: ['command', 'fuel', 'engine', 'coupling', 'aero', 'utility', 'structure'] },
  plane: { id: 'plane', name: 'Plane', site: 'runway', launchRot: -Math.PI / 2, cats: ['cabins', 'air', 'wings', 'airEng', 'airGear', 'weapons', 'radar'] },
  car: { id: 'car', name: 'Car', site: 'runway', launchRot: 0, cats: ['ground', 'utility', 'structure', 'weapons'] },
  heli: { id: 'heli', name: 'Helicopter', site: 'helipad', launchRot: 0, cats: ['airEng', 'cabins', 'air', 'airGear', 'fuel', 'ground', 'wings', 'weapons', 'radar'] },
  tank: { id: 'tank', name: 'Armour', site: 'runway', launchRot: 0, cats: ['hulls', 'turrets', 'drive', 'guns', 'launchers', 'crew', 'kit'] },
  // (the big update: drones, built from their own small parts and flown by their own laws, drone.js)
  drone: { id: 'drone', name: 'Drone', site: 'helipad', launchRot: 0, cats: ['drFrame', 'drPower', 'drLink', 'drPay'] },
  // (the ships update: ships, built bow-right from hull segments, as Armour is: +x the bow, +y up, +z starboard; ship.js)
  ship: { id: 'ship', name: 'Ship', site: 'bay', launchRot: 0, cats: ['shHull', 'shSuper', 'shDrive', 'shArms', 'shKit', 'shAir'] },
};
// The kinds that drive on the ground (tracks, armour and aimed guns work on any of them; behaviour comes from parts).
const GROUND_KINDS = new Set(['car', 'tank']);
function isGround(kind) { return GROUND_KINDS.has(kind); }
// The kinds that fly as aircraft: the damage model's air rule (death.js) covers them. 'drone' is the Drone kind,
// harmless before it exists.
const AIR_KINDS = new Set(['plane', 'heli', 'drone']);
function isAirKind(kind) { return AIR_KINDS.has(kind); }
// The kinds that sail (the ships update): ship.js floats any craft with a hull part (def.hull: v.hydro); this only says
// what a craft *is* (a surface contact, never an air target; zones at sea; the helm keys and HUD; knots)
const SEA_KINDS = new Set(['ship']);
function isSea(kind) { return SEA_KINDS.has(kind); }
// The menus' four modes (the UI redesign): each kind of craft belongs to one, and its colour means the same everywhere
// (css/style.css reads it through data-m: the builder's kind tiles, How to fly's sections, a lobby player's avatar)
const MODE_OF = { rocket: 'space', plane: 'air', heli: 'air', drone: 'air', car: 'ground', tank: 'ground', ship: 'sea' };
// A vessel's running gear (v.gear) when it has none: every old design.
const NO_GEAR = Object.freeze([]);

// A radar part (def.radarSet; radar.js reads it, the builder shows it). kind: its short name on the scope and the RWR;
// range: m against a fighter with no stealth (× (1 − stealth), × its health factor); cone: half-angle in degrees about
// the part's own +y (180: all round); scan: s for one sweep across the cone (all round: one turn), the scope's sweep;
// down: it sees low targets (else a target below it by 50 m or under 300 m above the ground is lost in the clutter at any
// speed); notch: m/s (with down): a low target crossing its beam slower hides; lock: s to lock a radar missile; guide:
// 0 nothing (guns only), 1 semi-active radar missiles, 2 those and a data link (active ones go on alone near the
// target); tws: targets its missiles may be guided at at once; eccm: 0..1 against a jammer (reach past 5 km ×
// (0.7 + 0.3·eccm), lock × (2 − eccm)); lpi: 0..1 (a warning receiver hears its lock and search only within
// range × (1 − lpi)); warn: a tail warning (looks behind, no lock, no guidance); ground: m, it also marks vehicles on the
// ground that far. Frozen: shared by every part of the type. (No old part has one: cockpits, noses, the Radome and the
// Drone Core carried a hidden `radar` number before the big update; now only radar parts see.)
function radarDef(o) { return Object.freeze({ kind: 'PD', range: 18000, cone: 60, scan: 2, down: true, notch: 40, lock: 1.4, guide: 2, tws: 2, eccm: 0, lpi: 0, warn: false, ground: 0, ...o }); }
function innerRadar(d) { return !!(d && d.inner && d.radarSet); } // (a set inside a nose, cockpit or fuselage)
// The inner radar sets' common fields: they sit inside a body (flush: they may overlap it; inner: hidden in flight,
// drawn on top in X-ray), as deep as they are wide (a round set), with hit points of their own (a near miss that leaves
// the nose standing mostly leaves the set working too).
const RADAR_SET = { cat: 'radar', tray: 'Inside a nose', inner: true, flush: true, shape: 'radarset', maxTemp: 2400 };
const RADAR_ROOM = ' Goes inside a nose, cockpit or fuselage; a Radome has the most room.';

const FUEL_PER_M2 = 0.55; // tonnes of propellant per m² of tank side area
const AMBIENT_T = 290;

function tank(name, w, h, tier, desc) {
  const fuel = +(w * h * FUEL_PER_M2).toFixed(2);
  return { cat: 'fuel', name, w, h, fuel, mass: +(fuel / 9).toFixed(3), shape: 'tank', tier, cost: Math.round(200 + fuel * 600), desc };
}

const PARTS = {
  // ---- command
  pod: { cat: 'command', name: 'Command Pod', w: 2, h: 2, mass: 1.2, control: 3, torque: 25000, shape: 'pod', aero: true, breakSpeed: 12, maxTemp: 2600,
    tier: 0, cost: 6000, crew: 2, desc: 'Two-seat capsule with a reaction wheel and a built-in heat shield.' },
  podSmall: { cat: 'command', name: 'Mini Pod', w: 1, h: 1.25, mass: 0.55, control: 2, torque: 7000, shape: 'pod', aero: true, breakSpeed: 11, maxTemp: 2400,
    tier: 1, cost: 3500, crew: 1, desc: 'A single-seat capsule for slim landers.' },
  probe: { cat: 'command', name: 'Probe Core', w: 1, h: 1, mass: 0.25, control: 1, torque: 6000, shape: 'probe',
    tier: 0, cost: 3000, desc: 'Light uncrewed controller. Weak reaction wheel.' },
  probeL: { cat: 'command', name: 'Probe Core L', w: 2, h: 0.75, mass: 0.45, control: 1, torque: 14000, shape: 'probeL',
    tier: 1, cost: 5000, desc: 'Flat probe core that fits standard 2 m stacks.' },

  // ---- fuel
  tankS: tank('Fuel Tank S', 2, 1, 0, 'Short tank for fine-tuning a stage.'),
  tankM: tank('Fuel Tank M', 2, 2, 0, 'Standard tank.'),
  tankL: tank('Fuel Tank L', 2, 4, 0, 'Long tank for core stages.'),
  tankXL: tank('Fuel Tank XL', 2, 6, 1, 'Extra-long tank. Heavy, but saves separators.'),
  tankThinS: tank('Slim Tank S', 1, 1, 1, 'Tiny tank for probes and landers.'),
  tankThin: tank('Slim Tank', 1, 2, 1, 'Narrow tank for landers and boosters.'),
  tankThinL: tank('Slim Tank L', 1, 4, 1, 'Long narrow tank for side boosters.'),
  tankWide: tank('Wide Tank', 3, 3, 2, 'Heavy tank sized for the Titan.'),
  tankWideL: tank('Wide Tank L', 3, 6, 2, 'The biggest tank. Fill it, then add more engines.'),

  // ---- engines
  hawk: { cat: 'engine', name: 'Hawk', w: 2, h: 2, mass: 1.4, thrust: 200, ispSL: 250, ispVac: 290, gimbal: 0.07, shape: 'engine', plume: 'kero',
    mount: 0.34, bellTop: 0.36, bellBot: 0.86, tier: 0, cost: 8000, maxTemp: 2300, desc: 'Reliable first-stage engine. Strong at sea level.' },
  titan: { cat: 'engine', name: 'Titan', w: 3, h: 3, mass: 3.6, thrust: 520, ispSL: 260, ispVac: 300, gimbal: 0.06, shape: 'engine', plume: 'kero',
    mount: 0.3, bellTop: 0.34, bellBot: 0.9, tier: 2, cost: 20000, maxTemp: 2300, desc: 'Heavy lifter for big rockets.' },
  valiant: { cat: 'engine', name: 'Valiant', w: 2, h: 1.5, mass: 0.55, thrust: 50, ispSL: 190, ispVac: 345, gimbal: 0.08, shape: 'engine', plume: 'hydro',
    mount: 0.28, bellTop: 0.3, bellBot: 1.0, tier: 1, cost: 6000, maxTemp: 2300, desc: 'Vacuum engine. Weak in the air, very efficient in space.' },
  kolibri: { cat: 'engine', name: 'Kolibri', w: 1, h: 1, mass: 0.12, thrust: 12, ispSL: 230, ispVac: 315, gimbal: 0.1, shape: 'engine', plume: 'hydro',
    mount: 0.35, bellTop: 0.4, bellBot: 0.9, tier: 1, cost: 1500, maxTemp: 2300, desc: 'Tiny engine for landers and probes.' },
  spire: { cat: 'engine', name: 'Spire Aerospike', w: 2, h: 1.5, mass: 1.2, thrust: 130, ispSL: 300, ispVac: 325, gimbal: 0.05, shape: 'spike', plume: 'spike',
    mount: 0.3, tier: 2, cost: 15000, maxTemp: 2300, desc: 'Keeps its efficiency at every altitude. Great for single-stage landers.' },
  prometheus: { cat: 'engine', name: 'Prometheus', w: 2, h: 3, mass: 3.0, thrust: 70, ispSL: 280, ispVac: 850, gimbal: 0.04, shape: 'engine', style: 'nuclear', plume: 'nuclear',
    mount: 0.48, bellTop: 0.3, bellBot: 0.8, tier: 3, cost: 30000, maxTemp: 2500, desc: 'Nuclear thermal engine. Heavy, gentle, and astonishingly efficient.' },
  whisper: { cat: 'engine', name: 'Whisper Ion', w: 1, h: 0.75, mass: 0.25, thrust: 6, ispSL: 120, ispVac: 3000, gimbal: 0.12, shape: 'ion', plume: 'ion',
    tier: 4, cost: 20000, maxTemp: 1800, desc: 'Ion drive. Feeble push, enormous range. Use physics warp for long burns.' },
  spark: { cat: 'engine', name: 'Spark SRB', w: 1, h: 4, mass: 0.35, thrust: 140, ispSL: 200, ispVac: 225, gimbal: 0, shape: 'srb', plume: 'solid', solid: true,
    fuel: 2.0, tier: 0, cost: 2500, maxTemp: 2100, desc: 'Solid rocket booster. Cheap and punchy, but once lit it burns to the end.' },
  thunder: { cat: 'engine', name: 'Thunder SRB', w: 1.5, h: 8, mass: 0.9, thrust: 420, ispSL: 210, ispVac: 235, gimbal: 0, shape: 'srb', plume: 'solid', solid: true,
    fuel: 6.5, tier: 2, cost: 7000, maxTemp: 2100, desc: 'Heavy solid booster for big launches. Cannot be throttled or shut down.' },

  // ---- coupling
  separator: { cat: 'coupling', name: 'Separator', w: 2, h: 0.5, mass: 0.08, separator: true, shape: 'sep', tier: 0, cost: 400,
    desc: 'Splits the rocket in two. Stays attached to the part that falls away.' },
  separatorS: { cat: 'coupling', name: 'Separator S', w: 1, h: 0.5, mass: 0.04, separator: true, shape: 'sep', tier: 1, cost: 250,
    desc: 'Separator for 1 m stacks.' },
  separatorL: { cat: 'coupling', name: 'Separator L', w: 3, h: 0.5, mass: 0.14, separator: true, shape: 'sep', tier: 2, cost: 600,
    desc: 'Separator for 3 m stacks.' },
  sideSep: { cat: 'coupling', name: 'Side Separator', w: 0.5, h: 2, mass: 0.06, separator: true, side: true, shape: 'sep', tier: 1, cost: 350,
    desc: 'Attach boosters to the side of a stage.' },

  // ---- aero
  nose: { cat: 'aero', name: 'Nose Cone', w: 2, h: 1.5, mass: 0.08, aero: true, shape: 'nose', tier: 0, cost: 300, desc: 'Cuts drag when it leads the way.' },
  noseS: { cat: 'aero', name: 'Nose Cone S', w: 1, h: 1, mass: 0.04, aero: true, shape: 'nose', tier: 0, cost: 150, desc: 'Small cone for boosters and probes.' },
  noseL: { cat: 'aero', name: 'Nose Cone L', w: 3, h: 2, mass: 0.15, aero: true, shape: 'nose', tier: 2, cost: 500, desc: 'Cone for heavy 3 m rockets.' },
  fin: { cat: 'aero', name: 'Fin', w: 0.75, h: 1.5, mass: 0.05, fin: true, shape: 'fin', tier: 0, cost: 250,
    desc: 'Mount low on the sides to keep the rocket pointing where it flies.' },
  heatShield: { cat: 'aero', name: 'Heat Shield', w: 2, h: 0.5, mass: 0.3, heatShield: true, shape: 'shield', maxTemp: 4200, breakSpeed: 12, tier: 1, cost: 1500,
    desc: 'Lead with it on reentry. Fast returns from the Moon or planets need one.' },
  heatShieldL: { cat: 'aero', name: 'Heat Shield L', w: 3, h: 0.5, mass: 0.45, heatShield: true, shape: 'shield', maxTemp: 4200, breakSpeed: 12, tier: 2, cost: 2200,
    desc: 'Heat shield for 3 m craft.' },

  // ---- utility
  chute: { cat: 'utility', name: 'Parachute', w: 1, h: 0.5, mass: 0.1, chute: true, chuteArea: 1, shape: 'chute', maxTemp: 1700, tier: 0, cost: 800,
    desc: 'Opens below 250 m/s in Earth\u2019s air (faster in thin air). A drogue first, the main canopy near the ground.' },
  chuteL: { cat: 'utility', name: 'Heavy Parachute', w: 2, h: 0.5, mass: 0.25, chute: true, chuteArea: 2.6, shape: 'chute', maxTemp: 1700, tier: 2, cost: 1600,
    desc: 'Big canopy for heavy landers.' },
  leg: { cat: 'utility', name: 'Landing Leg', w: 0.5, h: 3, mass: 0.08, leg: true, breakSpeed: 16, shape: 'leg', tier: 1, cost: 600,
    desc: 'Mount on a side. Absorbs harder touchdowns.' },
  wheel: { cat: 'utility', name: 'Rover Wheel', w: 1, h: 1, mass: 0.1, wheel: { r: 0.45, drive: true, speed: 12, accel: 2.5, track: 2 }, breakSpeed: 14, shape: 'wheel', tier: 3, cost: 1200,
    desc: 'Mount under a chassis. On the ground, W/S drive and A/D steer.' },
  rcs: { cat: 'utility', name: 'RCS Block', w: 0.5, h: 0.75, mass: 0.05, torque: 9000, shape: 'rcs', tier: 2, cost: 1200,
    desc: 'Side-mounted thrusters. Extra turning power for big rockets.' },

  // ---- structure
  girder: { cat: 'structure', name: 'Girder', w: 0.5, h: 4, mass: 0.12, shape: 'girder', tier: 1, cost: 300, desc: 'Light lattice beam for building outward.' },
  adapter: { cat: 'structure', name: 'Adapter 2–1', w: 2, h: 1, topW: 1, mass: 0.08, shape: 'adapter', tier: 1, cost: 300, desc: 'Narrows a 2 m stack to 1 m.' },
  adapterL: { cat: 'structure', name: 'Adapter 3–2', w: 3, h: 1, topW: 2, mass: 0.12, shape: 'adapter', tier: 2, cost: 400, desc: 'Narrows a 3 m stack to 2 m.' },

  // ---- aircraft. Planes are built nose-right: the stack runs along local +y (the nose) and the
  // landing gear hangs on the local +x side, which is down once the plane sits on the runway.
  // The blueprint is a side view, so a wing part is the wing's cross-section: `span` is how far it
  // reaches across (shown in 3D), `area` its lifting area. Wings and tail surfaces may pass through
  // the fuselage they are mounted on; twin parts (twinZ) are a pair, one on each side.
  // Wing fields: sweep (rad), taper (tip chord lost, 0..1), stall (rad), mcrit (Mach where wave drag
  // starts), load (strength, 1 = about 9 g for a light plane), dihedral (rad), flaps, vne (equivalent airspeed
  // in m/s, the HUD speed at sea level, where it starts to flutter apart: faster up high, in thinner air), mmax
  // (the Mach number where it does, up to where the air gets very thin; none for the delta, tails and strakes).
  // A subsonic wing's Mach limit keeps its breaking speed about the same at every height.
  // On a plane only (PR #40): vortex (vortex lift off a sharp, swept leading edge: the look-alike jets' wings lift more at
  // high angles, Polhamus's K), elevon (a plain wing's throw, rad, when it is a tailless delta's elevons: 0.12 otherwise),
  // aileron (the same for a big wing's small ailerons), and `plane: { ... }`, fields that take the place of the part's own
  // when it flies on a plane (a delta's centre of lift `back`, m behind its quarter chord; a canard's later `stall`).

  // fuselage
  cockpitS: { cat: 'cabins', name: 'Bush Cockpit', w: 1.5, h: 2, mass: 0.45, control: 3, torque: 1500, crew: 1, shape: 'cockpit', aero: true, breakSpeed: 11,
    tier: 0, cost: 2500, desc: 'Small cockpit for light planes and gliders.' },
  cockpit: { cat: 'cabins', name: 'Cockpit', w: 2, h: 2.5, mass: 0.9, control: 3, torque: 2500, crew: 1, shape: 'cockpit', aero: true, breakSpeed: 12,
    tier: 0, cost: 4500, desc: 'Streamlined plane nose with a bubble canopy on top.' },
  cockpitJet: { cat: 'cabins', name: 'Fighter Nose', w: 1.6, h: 4.2, mass: 0.8, control: 3, torque: 2500, crew: 1, radarFit: 'radarPD', shape: 'jetnose', aero: true, sharp: true,
    breakSpeed: 12, maxTemp: 2400, tier: 2, cost: 3500, desc: 'Long pointed nose with a bubble canopy. Slips through the sound barrier with less drag. Room inside for a radar set (Radar tab).' },
  cockpitAir: { cat: 'cabins', name: 'Airliner Nose', w: 3, h: 3.4, mass: 1.4, control: 3, torque: 4000, crew: 2, shape: 'airnose', aero: true, breakSpeed: 12,
    tier: 1, cost: 6500, desc: 'Flight deck for a wide fuselage.' },
  cockpitTandem: { cat: 'cabins', name: 'Tandem Cockpit', w: 1.7, h: 5.2, mass: 1.0, control: 3, torque: 2800, crew: 2, radarFit: 'radarPulse', shape: 'jetnose',
    canopy: { at: 0.36, len: 0.3, seats: 2 }, aero: true, sharp: true, breakSpeed: 12, maxTemp: 2400, tier: 2, cost: 5500,
    desc: 'Two seats in a row under one long canopy, like a jet trainer. Pointed for speed. Room inside for a radar set (Radar tab).' },
  cockpitStealth: { cat: 'cabins', name: 'Stealth Nose', w: 2, h: 4.6, mass: 0.9, control: 3, torque: 2600, crew: 1, radarFit: 'radarPD', stealth: 0.6, shape: 'jetnose',
    style: 'stealth', facets: 6, canopy: { at: 0.32, len: 0.2, gold: true }, aero: true, sharp: true, breakSpeed: 12, maxTemp: 2400, tier: 4, cost: 10500,
    desc: 'Faceted nose with a gold-tinted canopy. Radar glances off it: build the whole plane stealthy and enemy radars, SAMs and fighters find you much later. Room inside for a radar set (Radar tab).' },
  cockpitBomber: { cat: 'cabins', name: 'Glazed Bomber Nose', w: 3, h: 3.6, mass: 1.3, control: 3, torque: 4000, crew: 3, shape: 'glassnose', aero: true, breakSpeed: 12,
    tier: 1, cost: 6000, desc: 'A greenhouse nose for the bomb aimer, with the flight deck behind. Fits a wide fuselage.' },
  cockpitWarbird: { cat: 'cabins', name: 'Warbird Cockpit', w: 2, h: 2.6, mass: 0.7, control: 3, torque: 2200, crew: 1, shape: 'cabin', breakSpeed: 12,
    tier: 1, cost: 4000, desc: 'A fuselage section with a bubble canopy. Put the engine and propeller in front of it, like a WWII fighter.' },
  cockpitHeli: { cat: 'cabins', name: 'Helicopter Bubble', w: 2.4, h: 2.4, mass: 0.5, control: 3, torque: 5000, crew: 2, shape: 'bubble', aero: true, breakSpeed: 10,
    tier: 1, cost: 3500, desc: 'An all-glass cabin with a view all round. Main rotor on top, a tail boom behind and skids underneath.' },
  droneCore: { cat: 'cabins', name: 'Drone Core', w: 1.2, h: 1.4, mass: 0.15, control: 2, torque: 1200, crew: 0, shape: 'dronecore', depth: 1.2, breakSpeed: 12,
    tier: 2, cost: 3000, desc: 'Remote-control brain with a satellite link: no pilot, no canopy, light and cheap. Put it in a fuselage stack.' },
  radome: { cat: 'air', name: 'Radome', w: 2, h: 2.2, mass: 0.1, shape: 'nose', aero: true, sharp: true, tier: 1, cost: 600, radarFit: 'radarPD',
    desc: 'Pointed nose cone for a fuselage. Lower drag, especially near Mach 1, and the most room of any nose for a radar set (Radar tab).' },
  fuselageS: { cat: 'air', name: 'Short Fuselage', w: 2, h: 2, fuel: 1, mass: 0.18, shape: 'fuselage', tier: 0, cost: 1000,
    desc: 'Short plane body with a fuel tank.' },
  fuselage: { cat: 'air', name: 'Fuselage', w: 2, h: 4, fuel: 2, mass: 0.35, shape: 'fuselage', tier: 0, cost: 1800,
    desc: 'Plane body with passenger windows and a fuel tank in its belly.' },
  fuselageL: { cat: 'air', name: 'Long Fuselage', w: 2, h: 8, fuel: 4, mass: 0.7, shape: 'fuselage', tier: 1, cost: 3200,
    desc: 'Long passenger cabin with lots of fuel.' },
  fuselageSlim: { cat: 'air', name: 'Slim Fuselage', w: 1.5, h: 4, fuel: 1.2, mass: 0.22, shape: 'fuselage', tier: 0, cost: 1300,
    desc: 'Narrow body for light planes and gliders.' },
  fuselageW: { cat: 'air', name: 'Wide Fuselage', w: 3, h: 6, fuel: 7, mass: 1.1, shape: 'fuselage', tier: 1, cost: 4500,
    desc: 'Wide-body airliner cabin.' },
  fuselageAd: { cat: 'air', name: 'Fuselage Adapter', w: 3, h: 1.5, topW: 2, mass: 0.12, shape: 'adapter', tier: 1, cost: 500,
    desc: 'Narrows a 3 m fuselage to 2 m towards the nose. Rotate it to narrow towards the tail.' },
  tailconeS: { cat: 'air', name: 'Slim Tail Cone', w: 1.5, h: 2.5, botW: 0.5, mass: 0.1, shape: 'tailcone', aero: true, tier: 0, cost: 300,
    desc: 'Tail cone for a slim fuselage.' },
  tailcone: { cat: 'air', name: 'Tail Cone', w: 2, h: 2.5, botW: 0.7, mass: 0.15, shape: 'tailcone', aero: true, tier: 0, cost: 400,
    desc: 'Tapers the back of a fuselage up towards the tail.' },
  tailconeL: { cat: 'air', name: 'Long Tail Cone', w: 2, h: 4, botW: 0.6, mass: 0.22, shape: 'tailcone', aero: true, tier: 1, cost: 600,
    desc: 'Longer tail: the tail surfaces get more leverage.' },
  tailconeW: { cat: 'air', name: 'Wide Tail Cone', w: 3, h: 4.5, botW: 0.9, mass: 0.35, shape: 'tailcone', aero: true, tier: 1, cost: 800,
    desc: 'Tail cone for a wide fuselage.' },
  fuselageCargo: { cat: 'air', name: 'Cargo Fuselage', w: 3, h: 7, fuel: 3, mass: 1.5, shape: 'fuselage', style: 'cargo', tier: 1, cost: 4000,
    desc: 'Big-bellied freighter hull with a loading ramp at the back. Fits the other 3 m parts.' },
  fuselageTank: { cat: 'air', name: 'Tank Fuselage', w: 2, h: 4, fuel: 3.2, mass: 0.4, shape: 'fuselage', style: 'tank', tier: 0, cost: 1600,
    desc: 'No windows, just fuel: half as much again as a plain fuselage.' },
  fuselageArmor: { cat: 'air', name: 'Armoured Fuselage', w: 2, h: 4, fuel: 1.5, mass: 1.4, armor: 0.6, shape: 'fuselage', style: 'armor', breakSpeed: 16, tier: 2, cost: 5000,
    desc: 'A titanium tub: shrugs off 60% of gunfire and blast damage, and takes hard landings well. Heavy.' },
  fuselageStealth: { cat: 'air', name: 'Stealth Fuselage', w: 2, h: 5, fuel: 2.5, mass: 0.5, stealth: 0.6, facets: 6, shape: 'fuselage', style: 'stealth', tier: 4, cost: 9000,
    desc: 'Faceted, radar-absorbing body. The more of the plane is stealthy, the later enemies find you; bombs and missiles hung outside spoil it.' },
  fuselageIntake: { cat: 'air', name: 'Intake Fuselage', w: 2, h: 3.5, fuel: 1.6, mass: 0.4, shape: 'fuselage', style: 'intake', tier: 2, cost: 2500,
    desc: 'A fuselage with an air intake on each cheek: the classic jet look. Put it ahead of the jet engine.' },
  tailBoom: { cat: 'air', name: 'Tail Boom', w: 0.7, h: 5, mass: 0.12, shape: 'fuselage', style: 'boom', tier: 0, cost: 500,
    desc: 'A slim tube to carry a tail: for helicopters (tail rotor at the end) and twin-boom planes.' },
  fuselageAdS: { cat: 'air', name: 'Slim Adapter', w: 2, h: 1, topW: 1.5, mass: 0.06, shape: 'adapter', tier: 0, cost: 300,
    desc: 'Narrows a 2 m fuselage to a slim 1.5 m one. Rotate it to narrow the other way.' },
  rotodome: { cat: 'radar', tray: 'Outside', name: 'Radar Rotodome', w: 1.7, h: 5, mass: 0.9, shape: 'rotodome', tier: 3, cost: 12000,
    radarSet: radarDef({ kind: 'AEW', range: 45000, cone: 180, scan: 4.8, notch: 30, lock: 2.0, tws: 4, eccm: 0.5 }),
    desc: 'Spinning early-warning radar on a pylon: sees all round to 45 km, guides radar missiles at four targets, slow to lock (2 s). Mount it on top of the fuselage.' },

  // wings and tails
  wingS: { cat: 'wings', name: 'Small Wing', w: 0.35, h: 1.75, mass: 0.15, shape: 'wing', wing: { area: 7, span: 5, flaps: true, vne: 250, mmax: 0.74 }, breakSpeed: 14, tier: 0, cost: 700,
    desc: 'Short wing with ailerons and flaps, for small planes or a slow plane\'s canard (on a fast jet, use the Canard).' },
  wing: { cat: 'wings', name: 'Wing', w: 0.5, h: 3, mass: 0.4, shape: 'wing', wing: { area: 30, span: 13, flaps: true, vne: 236, mmax: 0.74 }, breakSpeed: 14, tier: 0, cost: 1500,
    desc: 'Main wing with ailerons and flaps (one part is the whole span). Put it through the fuselage near the centre of mass, high, low or in the middle. It stalls if the nose is pulled too high.' },
  wingL: { cat: 'wings', name: 'Large Wing', w: 0.8, h: 5, mass: 1.6, fuel: 3, shape: 'wing', wing: { area: 75, span: 28, flaps: true, sweep: 0.42, taper: 0.62, mcrit: 0.82, load: 1.1, vne: 264, mmax: 1.02, aileron: 0.05 },
    breakSpeed: 14, tier: 1, cost: 4500, desc: 'Long, gently swept airliner wing with flaps and fuel tanks inside.' },
  wingSwept: { cat: 'wings', name: 'Swept Wing', w: 0.45, h: 4, mass: 0.6, shape: 'wing', wing: { area: 32, span: 11, sweep: 0.6, taper: 0.55, mcrit: 0.9, load: 1.4, flaps: true, vne: 375, mmax: 1.7 },
    breakSpeed: 14, tier: 2, cost: 3500, desc: 'Swept back for fast jets: less drag near Mach 1, but it needs more speed to lift.' },
  wingDelta: { cat: 'wings', name: 'Delta Wing', w: 0.5, h: 7, mass: 1.1, fuel: 1.5, shape: 'wing',
    wing: { area: 48, span: 9.5, sweep: 1, taper: 0.92, slope: 2.6, stall: 0.55, mcrit: 0.95, wave: 0.5, load: 1.8, dihedral: 0, vne: 444, elevon: 0.3, plane: { back: 2.2 } },
    breakSpeed: 14, tier: 2, cost: 5000, desc: 'Big triangle for supersonic fighters. Hard to stall, little wave drag, but sluggish at low speed.' },
  wingGlider: { cat: 'wings', name: 'Glider Wing', w: 0.25, h: 1.4, mass: 0.25, shape: 'wing', wing: { area: 21, span: 19, taper: 0.5, load: 0.6, dihedral: 0.09, vne: 139, mmax: 0.5 },
    breakSpeed: 12, tier: 0, cost: 1800, desc: 'Very long, thin wing: hardly any drag, so it glides for miles. Fragile at high speed.' },
  stabilizer: { cat: 'wings', name: 'Tailplane', w: 0.3, h: 1.8, mass: 0.12, shape: 'wing', wing: { area: 6, span: 6, vne: 556 }, breakSpeed: 14, tier: 0, cost: 500,
    desc: 'Fixed horizontal tail: keeps the nose steady. Pair it with an elevator to pitch.' },
  elevator: { cat: 'wings', name: 'Elevator', w: 0.3, h: 1.5, mass: 0.12, shape: 'elevator', wing: { area: 5, span: 5, control: 0.35 }, breakSpeed: 14, tier: 0, cost: 900,
    desc: 'Moving tail surface. The stick (W/S) and the autopilot pitch the plane with it, and it helps roll too. Put it far behind the centre of mass.' },
  elevatorL: { cat: 'wings', name: 'Large Elevator', w: 0.35, h: 2.2, mass: 0.25, shape: 'elevator', wing: { area: 11, span: 9, control: 0.35 }, breakSpeed: 14, tier: 1, cost: 1500,
    desc: 'All-moving tail for big planes.' },
  canard: { cat: 'wings', name: 'Canard', w: 0.25, h: 1.2, mass: 0.08, shape: 'elevator', wing: { area: 3, span: 4, control: 0.3, plane: { stall: 0.45 } }, breakSpeed: 14, tier: 1, cost: 900,
    desc: 'Small moving foreplane near the nose. Twitchy and fun.' },
  vtailS: { cat: 'wings', name: 'Small Tail Fin', w: 1.1, h: 1.5, mass: 0.05, shape: 'vtail', tier: 0, cost: 250,
    desc: 'Tail fin with a rudder for light planes.' },
  vtail: { cat: 'wings', name: 'Vertical Tail', w: 1.6, h: 2.2, mass: 0.1, shape: 'vtail', tier: 0, cost: 400,
    desc: 'Tail fin with a rudder (Q/E). Keeps a plane pointing into the wind. Mount it on top of the tail.' },
  vtailL: { cat: 'wings', name: 'Large Tail Fin', w: 2.4, h: 3.4, mass: 0.25, shape: 'vtail', tier: 1, cost: 800,
    desc: 'Big fin for airliners.' },
  vtailTwin: { cat: 'wings', name: 'Twin Tail Fins', w: 1.6, h: 2.2, mass: 0.2, shape: 'vtail', twinZ: 1.4, tier: 2, cost: 900,
    desc: 'A pair of fins, one each side, like a fighter jet.' },
  airbrake: { cat: 'wings', name: 'Air Brake', w: 0.25, h: 1.4, mass: 0.06, shape: 'airbrake', airbrake: 3.5, tier: 1, cost: 700,
    desc: 'Panel on top of the fuselage. Hold B in the air to pop it up and slow down.' },
  wingSwing: { cat: 'wings', name: 'Swing Wing', w: 0.45, h: 3.4, mass: 1.0, shape: 'wing',
    wing: { area: 38, span: 13, swing: [0.25, 1.05], taper: 0.5, mcrit: 0.8, load: 1.5, flaps: true, vne: 431, mmax: 2.5 }, breakSpeed: 14, tier: 3, cost: 8000,
    desc: 'Variable sweep: spread wide for slow flight and landing, folding back by itself as you go faster. The best of both, at a price.' },
  wingForward: { cat: 'wings', name: 'Forward-Swept Wing', w: 0.45, h: 3.6, mass: 0.75, shape: 'wing',
    wing: { area: 30, span: 11, sweep: -0.5, taper: 0.5, stall: 0.38, mcrit: 0.88, load: 1.6, flaps: true, vne: 389, mmax: 1.8 }, breakSpeed: 14, tier: 3, cost: 7000,
    desc: 'Swept forwards: the tips keep flying after the root stalls, so it stays controllable at crazy angles. Its lift sits well ahead of the part: mount it further back.' },
  wingElliptical: { cat: 'wings', name: 'Elliptical Wing', w: 0.4, h: 2.8, mass: 0.45, shape: 'wing',
    wing: { area: 27, span: 11.8, planform: 'ellipse', oswald: 0.97, flaps: true, load: 1.3, vne: 236, mmax: 0.74, dihedral: 0.07 }, breakSpeed: 14, tier: 1, cost: 3000,
    desc: 'The famous curved wing of a WWII fighter: the least drag for its lift, and a lovely shape.' },
  wingBiplane: { cat: 'wings', name: 'Biplane Wings', w: 2.2, h: 1.7, mass: 0.6, shape: 'biplane',
    wing: { area: 40, span: 10, ar: 5, gap: 1.7, thick: 0.22, stall: 0.32, oswald: 0.62, cd0: 0.03, load: 2.2, vne: 156, mmax: 0.48, dihedral: 0.05 }, breakSpeed: 14, tier: 0, cost: 2200,
    desc: 'Two wings braced with struts and wires: lots of lift and very strong, but draggy. Slow and stately, or loopy and aerobatic.' },
  wingStraightL: { cat: 'wings', name: 'Long Straight Wing', w: 0.6, h: 3.4, mass: 0.9, fuel: 1.5, shape: 'wing',
    wing: { area: 55, span: 30, taper: 0.4, flaps: true, load: 1.2, vne: 208, mmax: 0.66, dihedral: 0.05 }, breakSpeed: 14, tier: 1, cost: 3200,
    desc: 'Long, slender wing for transports and turboprops: lifts a lot at low speed and sips fuel.' },
  wingWinglet: { cat: 'wings', name: 'Winglet Wing', w: 0.8, h: 5, mass: 1.7, fuel: 3, shape: 'wing',
    wing: { area: 75, span: 29, sweep: 0.45, taper: 0.65, mcrit: 0.84, load: 1.1, oswald: 0.92, winglets: true, flaps: true, vne: 264, mmax: 1.05, aileron: 0.05 }, breakSpeed: 14, tier: 2, cost: 6000,
    desc: 'Modern airliner wing with upturned winglets at the tips: less drag, longer range.' },
  wingStrake: { cat: 'wings', name: 'Strakes', w: 0.18, h: 3, mass: 0.06, shape: 'wing',
    wing: { area: 5, span: 4, sweep: 1.3, taper: 0.95, slope: 1.6, stall: 0.9, mcrit: 0.95, wave: 0.4, load: 2, vne: 556 }, breakSpeed: 14, tier: 3, cost: 2500,
    desc: 'Knife-thin extensions ahead of the wing root. They keep lifting long after the wing stalls: for wild high-angle flying.' },
  stabilizerL: { cat: 'wings', name: 'Large Tailplane', w: 0.35, h: 2.4, mass: 0.25, shape: 'wing', wing: { area: 13, span: 10, vne: 556 }, breakSpeed: 14, tier: 1, cost: 900,
    desc: 'Big fixed tail for heavy planes.' },
  vtailV: { cat: 'wings', name: 'V-Tail', w: 0.3, h: 1.7, mass: 0.18, shape: 'elevator', wing: { area: 9, span: 6, control: 0.35, dihedral: 0.62 }, breakSpeed: 14, tier: 2, cost: 1600,
    desc: 'Two tail surfaces in a V: they pitch and yaw the plane at once, so it needs no separate fin or elevator. Less drag, more style.' },

  // aero engines
  propS: { cat: 'airEng', name: 'Small Propeller', w: 1.9, h: 0.7, mass: 0.15, thrust: 14, ispSL: 3400, ispVac: 3400, gimbal: 0, air: { kind: 'prop', v0: 40 }, blades: 2,
    shape: 'prop', plume: 'none', aero: true, breakSpeed: 9, maxTemp: 1500, tier: 0, cost: 1800, desc: 'Little two-blade engine for light planes.' },
  propeller: { cat: 'airEng', name: 'Propeller', w: 2.6, h: 0.9, mass: 0.35, thrust: 34, ispSL: 3200, ispVac: 3200, gimbal: 0, air: { kind: 'prop', v0: 45 },
    shape: 'prop', plume: 'none', aero: true, breakSpeed: 10, maxTemp: 1500, tier: 0, cost: 4000,
    desc: 'Piston engine and propeller. Mount it on the nose. Needs air, and pulls hardest at low speed.' },
  propL: { cat: 'airEng', name: 'Radial Engine', w: 3.4, h: 1.3, mass: 0.8, thrust: 62, ispSL: 3000, ispVac: 3000, gimbal: 0, air: { kind: 'prop', v0: 70 }, blades: 4,
    shape: 'prop', plume: 'none', aero: true, breakSpeed: 10, maxTemp: 1500, tier: 1, cost: 6500, desc: 'Big four-blade warbird engine. Lots of torque: the plane wants to roll.' },
  turboprop: { cat: 'airEng', name: 'Turboprop', w: 3.6, h: 1.8, mass: 0.7, thrust: 70, ispSL: 5200, ispVac: 5200, gimbal: 0, air: { kind: 'prop', v0: 95 }, blades: 5,
    shape: 'prop', plume: 'none', aero: true, breakSpeed: 10, maxTemp: 1600, tier: 2, cost: 9000, desc: 'Gas turbine driving a five-blade prop: fast, frugal and strong.' },
  pusher: { cat: 'airEng', name: 'Pusher Propeller', w: 2.6, h: 0.9, mass: 0.35, thrust: 32, ispSL: 3200, ispVac: 3200, gimbal: 0, air: { kind: 'prop', v0: 45 }, pusher: true,
    shape: 'prop', plume: 'none', breakSpeed: 10, maxTemp: 1500, tier: 1, cost: 4000, desc: 'Propeller that faces backwards: mount it on the tail end and it pushes.' },
  propTwin: { cat: 'airEng', name: 'Twin Wing Props', w: 2.6, h: 1.6, mass: 0.9, thrust: 64, ispSL: 3200, ispVac: 3200, gimbal: 0, air: { kind: 'prop', v0: 55 },
    twinZ: 3.2, pod: true, shape: 'prop', plume: 'none', aero: true, breakSpeed: 10, maxTemp: 1500, tier: 1, cost: 8000,
    desc: 'Two propeller engines in nacelles, one on each wing. Drop them onto a wing.' },
  jetS: { cat: 'airEng', name: 'Small Turbojet', w: 1, h: 2.2, mass: 0.45, thrust: 45, ispSL: 4000, ispVac: 4000, gimbal: 0, air: { kind: 'jet', vmax: 550 },
    shape: 'jet', plume: 'jet', maxTemp: 2000, tier: 1, cost: 6000, desc: 'Compact jet for light fast planes.' },
  jet: { cat: 'airEng', name: 'Turbojet', w: 1.5, h: 3, mass: 1.1, thrust: 110, ispSL: 4200, ispVac: 4200, gimbal: 0.02, air: { kind: 'jet', vmax: 650 },
    shape: 'jet', plume: 'jet', maxTemp: 2000, tier: 2, cost: 12000,
    desc: 'Air-breathing jet for fast planes. Thrust grows with speed up to about Mach 2, but it flames out in thin air.' },
  jetAB: { cat: 'airEng', name: 'Afterburning Turbojet', w: 1.8, h: 4, mass: 1.6, thrust: 135, ispSL: 4000, ispVac: 4000, gimbal: 0.03, air: { kind: 'jet', vmax: 1100, ab: 1.75 },
    shape: 'jet', plume: 'jet', maxTemp: 2200, tier: 3, cost: 18000, desc: 'Above 90% throttle the afterburner lights: much more thrust, much more fuel. Mach 2 and beyond.' },
  jetPods: { cat: 'airEng', name: 'Twin Jet Pods', w: 1.2, h: 2.6, mass: 1, thrust: 90, ispSL: 4000, ispVac: 4000, gimbal: 0, air: { kind: 'jet', vmax: 600 },
    twinZ: 2.8, pod: true, shape: 'jet', plume: 'jet', maxTemp: 2000, tier: 1, cost: 11000, desc: 'Two small jets in pods under the wings. Drop them onto a wing.' },
  turbofan: { cat: 'airEng', name: 'Turbofan', w: 2.4, h: 3.2, mass: 1.5, thrust: 150, ispSL: 9000, ispVac: 9000, gimbal: 0, air: { kind: 'fan', vmax: 290 },
    shape: 'jet', plume: 'jet', fan: true, maxTemp: 1900, tier: 2, cost: 14000, desc: 'Big quiet airliner engine: very frugal and strong at take-off, but it runs out of puff near Mach 1.' },
  fanPods: { cat: 'airEng', name: 'Twin Turbofan Pods', w: 2.2, h: 3.4, mass: 2.6, thrust: 230, ispSL: 8500, ispVac: 8500, gimbal: 0, air: { kind: 'fan', vmax: 290 },
    twinZ: 5.5, pod: true, shape: 'jet', plume: 'jet', fan: true, maxTemp: 1900, tier: 2, cost: 24000, desc: 'A pair of turbofans hanging under the wings. Drop them onto a wing.' },
  jetF: { cat: 'airEng', name: 'Fighter Turbofan', w: 1.6, h: 3.6, mass: 1.3, thrust: 125, ispSL: 5200, ispVac: 5200, gimbal: 0.02, air: { kind: 'jet', vmax: 900, ab: 1.6 },
    shape: 'jet', plume: 'jet', maxTemp: 2200, tier: 3, cost: 20000, desc: 'Modern fighter engine: frugal at cruise, afterburner above 90% throttle. Mach 1.8 with ease.' },
  jetTV: { cat: 'airEng', name: 'Thrust-Vectoring Jet', w: 1.7, h: 3.8, mass: 1.5, thrust: 130, ispSL: 4800, ispVac: 4800, gimbal: 0.3, vector: true, air: { kind: 'jet', vmax: 950, ab: 1.6 },
    shape: 'jet', plume: 'jet', maxTemp: 2200, tier: 4, cost: 30000, desc: 'Its nozzle swivels with the stick, so the plane turns even when the wings have stalled. Afterburner above 90%.' },
  ramjet: { cat: 'airEng', name: 'Ramjet', w: 1.3, h: 4.4, mass: 0.6, thrust: 180, ispSL: 3500, ispVac: 3500, gimbal: 0, air: { kind: 'ram', vmin: 260, vmax: 1100 },
    shape: 'jet', plume: 'jet', maxTemp: 2600, tier: 3, cost: 15000, desc: 'No moving parts and huge thrust, but only above about 950 km/h. Get there on another engine first.' },
  jato: { cat: 'airEng', name: 'JATO Booster', w: 0.6, h: 2, mass: 0.08, fuel: 0.22, thrust: 45, ispSL: 200, ispVac: 210, gimbal: 0, shape: 'srb', plume: 'solid', solid: true,
    tier: 0, cost: 900, maxTemp: 2000, desc: 'Strap-on rocket for a short take-off or a glider launch. Burns for about ten seconds.' },
  propContra: { cat: 'airEng', name: 'Contra-Rotating Prop', w: 3.4, h: 1.8, mass: 1.0, thrust: 85, ispSL: 3000, ispVac: 3000, gimbal: 0, air: { kind: 'prop', v0: 80 }, blades: 3,
    contra: true, shape: 'prop', plume: 'none', aero: true, breakSpeed: 10, maxTemp: 1600, tier: 3, cost: 12000,
    desc: 'Two propellers spinning opposite ways: huge power with no torque roll at all.' },
  propV12: { cat: 'airEng', name: 'V12 Inline Engine', w: 3, h: 1.6, mass: 0.6, thrust: 50, ispSL: 3100, ispVac: 3100, gimbal: 0, air: { kind: 'prop', v0: 75 }, blades: 3,
    spinner: 'long', shape: 'prop', plume: 'none', aero: true, breakSpeed: 10, maxTemp: 1500, tier: 1, cost: 6000,
    desc: 'A sleek liquid-cooled V12 behind a pointed spinner, as in the fastest piston fighters. Pairs well with the Warbird Cockpit.' },
  ductedFan: { cat: 'airEng', name: 'Ducted Fan', w: 2.2, h: 1.6, mass: 0.45, thrust: 40, ispSL: 3600, ispVac: 3600, gimbal: 0, air: { kind: 'prop', v0: 85 }, blades: 7,
    duct: true, shape: 'prop', plume: 'none', aero: true, breakSpeed: 10, maxTemp: 1500, tier: 2, cost: 7000,
    desc: 'A many-bladed fan inside a ring: quieter, and better at speed than an open propeller.' },
  electric: { cat: 'airEng', name: 'Electric Motor', w: 2.2, h: 1.1, mass: 0.2, fuel: 0.06, battery: true, thrust: 24, ispSL: 60000, ispVac: 60000, gimbal: 0,
    air: { kind: 'prop', v0: 45 }, blades: 2, style: 'electric', shape: 'prop', plume: 'none', aero: true, breakSpeed: 9, maxTemp: 1400, tier: 2, cost: 5000,
    desc: 'A silent motor with its own battery, good for about 20 minutes at full power. Needs no fuel tank.' },
  turbofanHB: { cat: 'airEng', name: 'Geared Turbofan', w: 3.2, h: 4.2, mass: 2.8, thrust: 290, ispSL: 11000, ispVac: 11000, gimbal: 0, air: { kind: 'fan', vmax: 285 },
    shape: 'jet', plume: 'jet', fan: true, maxTemp: 1900, tier: 3, cost: 26000, desc: 'The biggest, most frugal fan: for long-haul airliners and heavy lifters.' },
  fanPodsL: { cat: 'airEng', name: 'Twin Geared Turbofan Pods', w: 3, h: 4.4, mass: 5, thrust: 540, ispSL: 10500, ispVac: 10500, gimbal: 0, air: { kind: 'fan', vmax: 285 },
    twinZ: 7, pod: true, shape: 'jet', plume: 'jet', fan: true, maxTemp: 1900, tier: 3, cost: 48000,
    desc: 'A pair of giant turbofans for the wings of a big airliner. Drop them onto a wing.' },
  scramjet: { cat: 'airEng', name: 'Scramjet', w: 1.4, h: 5, mass: 0.9, thrust: 240, ispSL: 2600, ispVac: 2600, gimbal: 0, air: { kind: 'ram', vmin: 900, vmax: 2300 },
    shape: 'jet', style: 'scram', plume: 'jet', maxTemp: 3400, tier: 4, cost: 40000,
    desc: 'Supersonic-combustion ramjet: dead below Mach 2.7, then it pushes on towards Mach 7. Get up to speed on a ramjet or rocket first, and watch the heat.' },
  pulsejet: { cat: 'airEng', name: 'Pulsejet', w: 0.7, h: 3.4, mass: 0.16, thrust: 28, ispSL: 1500, ispVac: 1500, gimbal: 0, air: { kind: 'jet', vmax: 230 },
    shape: 'jet', style: 'pulse', plume: 'jet', maxTemp: 1900, tier: 0, cost: 1500, desc: 'A loud, cheap stovepipe with no moving parts. Thirsty, but it works from a standstill.' },
  rocketPlane: { cat: 'airEng', name: 'Rocket Motor', w: 1.3, h: 2, mass: 0.35, thrust: 70, ispSL: 255, ispVac: 310, gimbal: 0.04, shape: 'engine', plume: 'kero',
    mount: 0.35, bellTop: 0.4, bellBot: 0.85, tier: 3, cost: 9000, maxTemp: 2400,
    desc: 'A liquid rocket for X-planes: needs no air, so it goes all the way to space. Drinks fuel at an astonishing rate.' },
  rotor: { cat: 'airEng', name: 'Main Rotor', w: 10, h: 1.2, mass: 0.7, thrust: 80, ispSL: 2600, ispVac: 2600, gimbal: 0, air: { kind: 'rotor', v0: 25, torque: 14000 },
    shape: 'rotor', plume: 'none', breakSpeed: 8, maxTemp: 1500, tier: 1, cost: 9000,
    desc: 'Helicopter rotor and turboshaft. Throttle sets the lift; the stick tilts the craft. Mount it on top of the cabin.' },
  tailRotor: { cat: 'airEng', name: 'Tail Rotor', w: 1.6, h: 1.6, mass: 0.05, shape: 'tailrotor', tier: 1, cost: 800,
    desc: 'Anti-torque rotor for the end of a tail boom. Spins with the main rotor.' },

  // gear and extras
  gearS: { cat: 'airGear', name: 'Small Gear', w: 1, h: 0.7, mass: 0.06, shape: 'gear', wheel: { r: 0.3, drive: false, brake: true, track: 1.4 }, breakSpeed: 6, tier: 0, cost: 500,
    desc: 'Light landing gear for small planes.' },
  gear: { cat: 'airGear', name: 'Landing Gear', w: 1.4, h: 0.9, mass: 0.15, shape: 'gear', wheel: { r: 0.4, drive: false, brake: true, track: 1.8 }, breakSpeed: 7, tier: 0, cost: 800,
    desc: 'Wheel on a sideways strut. Mount it under the fuselage. It rolls freely; hold B to brake.' },
  gearL: { cat: 'airGear', name: 'Heavy Gear', w: 2, h: 1.4, mass: 0.5, shape: 'gear', wheel: { r: 0.6, drive: false, brake: true, track: 2.8 }, breakSpeed: 9, tier: 1, cost: 2000,
    desc: 'Big wheels for heavy planes.' },
  gearR: { cat: 'airGear', name: 'Retractable Gear', w: 1.4, h: 0.9, mass: 0.22, shape: 'gear', wheel: { r: 0.42, drive: false, brake: true, track: 1.8, retract: true }, breakSpeed: 7,
    tier: 1, cost: 1800, desc: 'Folds away in flight (G) to cut drag. Remember to put it down before landing!' },
  gearSR: { cat: 'airGear', name: 'Small Retractable Gear', w: 1, h: 0.7, mass: 0.09, shape: 'gear', wheel: { r: 0.3, drive: false, brake: true, track: 1.4, retract: true }, breakSpeed: 6,
    tier: 1, cost: 900, desc: 'Light gear that folds away (G): for small, fast planes.' },
  gearRL: { cat: 'airGear', name: 'Heavy Retractable Gear', w: 2, h: 1.4, mass: 0.6, shape: 'gear', wheel: { r: 0.6, drive: false, brake: true, track: 2.8, retract: true }, breakSpeed: 9,
    tier: 2, cost: 2600, desc: 'Big wheels that fold away in flight.' },
  gearBogie: { cat: 'airGear', name: 'Airliner Bogie', w: 2.2, h: 2.4, mass: 1.0, shape: 'gear', wheel: { r: 0.55, drive: false, brake: true, track: 3, retract: true, bogie: true },
    breakSpeed: 11, tier: 2, cost: 4000, desc: 'Four-wheel main gear for heavy jets: strong, and it folds away (G).' },
  gearTundra: { cat: 'airGear', name: 'Tundra Tyres', w: 1.6, h: 1.3, mass: 0.25, shape: 'gear', wheel: { r: 0.58, drive: false, brake: true, track: 2.2, fat: true }, breakSpeed: 11,
    tier: 1, cost: 1400, desc: 'Big squashy balloon tyres: they soak up hard landings and rough fields.' },
  skids: { cat: 'airGear', name: 'Landing Skids', w: 1.2, h: 3.2, mass: 0.08, shape: 'skid', twinZ: 1.1, depth: 0.15, breakSpeed: 8, tier: 0, cost: 400,
    desc: 'A pair of tube skids for helicopters: put them under the cabin. They slide rather than roll.' },
  tailWheel: { cat: 'airGear', name: 'Tail Wheel', w: 0.6, h: 0.5, mass: 0.03, shape: 'gear', wheel: { r: 0.2, drive: false, track: 0, caster: true }, breakSpeed: 6, tier: 0, cost: 300,
    desc: 'Little swivelling wheel under the tail, for a taildragger.' },
  floats: { cat: 'airGear', name: 'Floats', w: 1, h: 5, mass: 0.3, shape: 'float', float: true, twinZ: 1.6, aero: true, breakSpeed: 10, tier: 1, cost: 1500,
    desc: 'A pair of pontoons: take off from and land on water. They skid on land.' },
  dropTanks: { cat: 'airGear', name: 'Drop Tanks', w: 0.7, h: 2.6, mass: 0.08, fuel: 1.2, shape: 'droptank', twinZ: 3, pod: true, aero: true, tier: 1, cost: 900,
    desc: 'Extra fuel in a pair of tanks under the wings. Drop them onto a wing.' },
  brakeChute: { cat: 'airGear', name: 'Brake Chute', w: 0.7, h: 0.5, mass: 0.05, chute: true, brakeChute: true, chuteArea: 0.35, shape: 'chute', tier: 1, cost: 600,
    desc: 'Drag chute for short landings: open it (STAGE or tap) after touchdown, below 400 km/h.' },

  smoke: { cat: 'airGear', name: 'Smoke Generator', w: 0.4, h: 1, mass: 0.04, shape: 'smokegen', smoke: true, tier: 0, cost: 300,
    desc: 'Air-show smoke. Tap it in flight to switch the trail on and off.' },

  // ---- weapons. Twin pods drop onto a wing like drop tanks; guns and the heavy bomb go on the fuselage.
  // weapon.ammo counts both pods; each: kg released per round (bombs and missiles get lighter as they go).
  gun: { cat: 'weapons', name: 'Machine Gun', w: 0.35, h: 1.5, mass: 0.07, shape: 'gun', tier: 1, cost: 1500,
    weapon: { kind: 'gun', ammo: 600, rate: 16, speed: 880, dmg: 9, spread: 0.004, each: 0.05 },
    desc: 'Fast-firing gun. Mount it on the fuselage pointing forward. Hold V (or FIRE) to shoot.' },
  cannon: { cat: 'weapons', name: 'Autocannon', w: 0.5, h: 2.4, mass: 0.22, shape: 'gun', calibre: 30, tier: 2, cost: 4500,
    weapon: { kind: 'gun', ammo: 180, rate: 8, speed: 1000, dmg: 34, blast: 3, spread: 0.003, each: 0.4 },
    desc: 'Heavy 30 mm cannon: slower, but every shell explodes. Tears tanks and boats apart.' },
  gunPods: { cat: 'weapons', name: 'Gun Pods', w: 0.55, h: 2.4, mass: 0.2, shape: 'gunpod', twinZ: 2.4, pod: true, aero: true, tier: 1, cost: 3000,
    weapon: { kind: 'gun', ammo: 800, rate: 24, speed: 900, dmg: 9, spread: 0.006, each: 0.05 },
    desc: 'A pair of gun pods for the wings. Drop them onto a wing.' },
  rocketPods: { cat: 'weapons', name: 'Rocket Pods', w: 0.75, h: 2.1, mass: 0.16, shape: 'rocketpod', twinZ: 3.1, pod: true, aero: true, tier: 2, cost: 4000,
    weapon: { kind: 'rocket', ammo: 14, rate: 6, speed: 60, accel: 700, burn: 1.1, dmg: 110, blast: 9, each: 15 },
    desc: 'Fourteen unguided rockets in two pods. Point the nose at the target and ripple them off.' },
  aam: { cat: 'weapons', name: 'Heat-Seeking Missiles', w: 0.45, h: 2.9, mass: 0.04, shape: 'missile', twinZ: 3.6, pod: true, aero: true, tier: 2, cost: 9000,
    weapon: { kind: 'missile', seek: 'air', ammo: 2, range: 5000, cone: 0.35, accel: 260, burn: 3, vmax: 900, turn: 30, dmg: 400, blast: 15, each: 90, life: 18 },
    desc: 'Short-range missiles that home on engine heat: a hot jet seen from behind locks from 5 km, a cold one or one coming at you much closer. The motor burns 3 s, then they coast, so long or low shots run out of energy. Flares fool them, more so if the target throttles back.' },
  radarMissiles: { cat: 'weapons', name: 'Radar Missiles', w: 0.5, h: 3.6, mass: 0.05, shape: 'missile', twinZ: 2.4, pod: true, aero: true, tier: 3, cost: 16000,
    weapon: { kind: 'missile', seek: 'air', radar: true, ammo: 2, range: 15000, cone: 0.6, accel: 240, burn: 5, vmax: 1300, turn: 25, dmg: 450, blast: 16, each: 150, life: 30 },
    desc: 'Long-range missiles that ride your radar: fit one (Radar tab) and keep the target in its scan until they hit. A low target flying across your beam (notching), or chaff, can shake them. A target with a warning receiver (RWR) hears them coming.' },
  agm: { cat: 'weapons', name: 'Attack Missiles', w: 0.5, h: 2.8, mass: 0.05, shape: 'missile', agm: true, twinZ: 2.9, pod: true, aero: true, tier: 2, cost: 12000,
    weapon: { kind: 'missile', seek: 'ground', ammo: 2, range: 8000, cone: 0.5, accel: 200, burn: 4, vmax: 700, turn: 18, dmg: 900, blast: 20, each: 200 },
    desc: 'Guided missiles for tanks, boats and buildings. Point at a ground target until it locks.' },
  bombs: { cat: 'weapons', name: 'Bombs', w: 0.75, h: 2.4, mass: 0.04, shape: 'bomb', twinZ: 2.7, pod: true, aero: true, tier: 1, cost: 2500,
    weapon: { kind: 'bomb', ammo: 2, dmg: 1200, blast: 30, each: 250 },
    desc: 'A pair of 250 kg bombs. The bombsight on the HUD shows where they will land.' },
  bombL: { cat: 'weapons', name: 'Heavy Bomb', w: 1.1, h: 3.8, mass: 0.08, shape: 'bomb', aero: true, tier: 3, cost: 6000,
    weapon: { kind: 'bomb', ammo: 1, dmg: 4000, blast: 55, each: 1000 },
    desc: 'One 1-tonne bomb. Hang it under the fuselage.' },
  flares: { cat: 'weapons', name: 'Flares', w: 0.4, h: 0.9, mass: 0.03, shape: 'flares', tier: 2, cost: 1200,
    weapon: { kind: 'flare', ammo: 30, each: 1 },
    desc: 'Hot decoys that pull heat-seeking missiles off you, with a chaff cloud for radar missiles: press K (or CM). Flying solo, with a warning receiver (RWR) on board, they also fire on their own when a missile closes in.' },
  // (one press of K: flares, if fitted, and a bundle from here; with no dispenser the flares bring their own weaker cloud)
  chaff: { cat: 'weapons', name: 'Chaff Dispenser', w: 0.4, h: 0.9, mass: 0.03, shape: 'flares', style: 'chaff', tier: 2, cost: 1500,
    weapon: { kind: 'chaff', ammo: 24, each: 1 },
    desc: 'Bundles of foil that burst into a glittering cloud and pull radar missiles off you, far better than the cloud that comes with flares: press K (or CM). Best once the missile is a few km out, flying across its path. Flying solo, with a warning receiver (RWR) on board, it also fires on its own against radar missiles.' },
  // Radar warning receivers (def.rwr: 1 basic, 2 with a threat display): without one a missile homing on you goes
  // unannounced, and only its red marker (in sight, within 4 km) gives it away
  rwr: { cat: 'weapons', name: 'Basic RWR', w: 0.24, h: 0.8, mass: 0.015, shape: 'rwr', rwr: 1, tier: 2, cost: 1000,
    desc: 'A radar warning receiver: a warning and a tone when any missile is homing on you, and when another player\'s radar locks on, but not what kind of missile or where from. Flying solo it sets off your flares by itself. Without one, only your eyes tell you a missile is coming.' },
  rwrPlus: { cat: 'weapons', name: 'Advanced RWR', w: 0.3, h: 1.1, mass: 0.03, shape: 'rwr', rwr: 2, tier: 3, cost: 3000,
    desc: 'A warning receiver with a threat display: where each missile and radar lock is coming from, what kind of missile it is, how soon it arrives and what to do about it (flares against a heat seeker; notch and chaff against a radar missile). Flying solo it picks the right decoy by itself.' },
  gatling: { cat: 'weapons', name: 'Rotary Cannon', w: 0.8, h: 3.2, mass: 0.9, shape: 'gun', barrels: 7, calibre: 30, tier: 3, cost: 12000,
    weapon: { kind: 'gun', ammo: 1100, rate: 60, speed: 1050, dmg: 24, spread: 0.006, each: 0.3 },
    desc: 'Seven spinning barrels: a 30 mm buzz saw for busting tanks. Mount it along the nose.' },
  // (the first turret, retired from the tray for the manned one: old designs keep it, and it flies and fights as before)
  turret: { cat: 'weapons', name: 'Small Gun Turret', retired: true, w: 1, h: 1.4, mass: 0.35, shape: 'turret', tier: 2, cost: 6000,
    weapon: { kind: 'turret', ammo: 800, rate: 12, speed: 900, dmg: 8, spread: 0.006, range: 1100, each: 0.05 },
    desc: 'A defensive turret that aims and fires on its own at enemy fighters and drones within a kilometre, while the craft is in the air. Put it on top of (or under) a bomber.' },
  turretL: { cat: 'weapons', name: 'Gun Turret', w: 1.4, h: 2.6, depth: 1.6, mass: 0.6, shape: 'turret', style: 'manned', tier: 2, cost: 7000,
    weapon: { kind: 'turret', ammo: 800, rate: 12, speed: 900, dmg: 8, spread: 0.006, range: 1100, each: 0.05 },
    desc: 'A manned turret, big enough for its gunner: twin heavy machine guns that aim and fire on their own at enemy fighters and drones within a kilometre, but only while the craft is in the air. Put it on top of (or under) a bomber.' },
  bombBay: { cat: 'weapons', name: 'Internal Bomb Bay', w: 2, h: 4, mass: 0.55, shape: 'fuselage', style: 'bay', bay: true, stealth: 0.5, tier: 3, cost: 7000,
    weapon: { kind: 'bomb', ammo: 4, dmg: 1200, blast: 30, each: 250 },
    desc: 'A fuselage section with four 250 kg bombs inside: no drag, and a stealth plane stays stealthy.' },
  clusterBombs: { cat: 'weapons', name: 'Cluster Bombs', w: 0.75, h: 2.6, mass: 0.04, shape: 'bomb', style: 'cluster', twinZ: 2.7, pod: true, aero: true, tier: 2, cost: 5000,
    weapon: { kind: 'bomb', cluster: 24, ammo: 2, dmg: 220, blast: 10, each: 300 },
    desc: 'Each one bursts 150 m up and scatters 24 bomblets over a football pitch. For convoys and SAM sites.' },
  glideBombs: { cat: 'weapons', name: 'Guided Glide Bombs', w: 0.7, h: 2.8, mass: 0.04, shape: 'bomb', style: 'guided', twinZ: 2.9, pod: true, aero: true, tier: 3, cost: 11000,
    weapon: { kind: 'missile', seek: 'ground', glide: true, label: 'GBU', ammo: 2, range: 12000, cone: 0.45, accel: 0, burn: 0, vmax: 420, turn: 5, dmg: 1300, blast: 28, each: 250, life: 90 },
    desc: 'Bombs with fins and a seeker: lock a ground target up to 12 km away and let it glide in. Release high and fast.' },
  torpedo: { cat: 'weapons', name: 'Torpedoes', w: 0.7, h: 3.6, mass: 0.04, shape: 'bomb', style: 'torpedo', twinZ: 2.6, pod: true, aero: true, tier: 2, cost: 8000,
    weapon: { kind: 'bomb', torpedo: true, ammo: 2, dmg: 2200, blast: 16, each: 700 },
    desc: 'Drop them low and slow over the sea (under 400 km/h when they hit the water): they swim to the nearest boat or ship.' },
  harm: { cat: 'weapons', name: 'Anti-Radar Missiles', w: 0.5, h: 3.8, mass: 0.05, shape: 'missile', style: 'harm', twinZ: 2.6, pod: true, aero: true, tier: 3, cost: 15000,
    weapon: { kind: 'missile', seek: 'radar', label: 'ARM', ammo: 2, range: 22000, cone: 0.8, accel: 260, burn: 5, vmax: 1400, turn: 20, dmg: 700, blast: 18, each: 360 },
    desc: 'They home on enemy radars (radar stations, SAM sites, AA guns and frigates) from 22 km away.' },
  cruiseMissile: { cat: 'weapons', name: 'Cruise Missile', w: 0.9, h: 5, mass: 0.08, shape: 'missile', style: 'cruise', agm: true, aero: true, tier: 4, cost: 30000,
    weapon: { kind: 'missile', seek: 'ground', label: 'CRUISE', ammo: 1, range: 30000, cone: 0.6, accel: 45, burn: 140, vmax: 270, turn: 10, dmg: 2600, blast: 40, each: 1100, life: 150 },
    desc: 'A one-tonne missile with its own jet engine: lock any ground target up to 30 km away and it flies there by itself. Hang it under the fuselage.' },
  ecm: { cat: 'weapons', name: 'ECM Jammer Pod', w: 0.55, h: 2.6, mass: 0.25, shape: 'ecm', ecm: true, aero: true, tier: 3, cost: 9000,
    desc: 'Jams enemy radars: incoming SAMs often lose you, and AA gunners aim badly. Hang it under the fuselage or a wing.' },

  // ---- radar (the big update): sets that go inside a nose, cockpit or fuselage (tray group "Inside a nose"), and
  // radars outside (a pod, a mast over a helicopter's rotor; the Rotodome is with the fuselage parts above)
  radarRanging: { ...RADAR_SET, name: 'Ranging Radar', w: 0.4, h: 0.35, depth: 0.4, mass: 0.005, hp: 120, style: 'dish', tier: 1, cost: 1000,
    radarSet: radarDef({ kind: 'RNG', range: 8000, cone: 20, scan: 0.6, down: false, notch: 0, lock: 0, guide: 0, tws: 0 }),
    desc: 'A small gun-ranging radar: finds a target dead ahead out to 8 km, leads your guns out to 3 km and cues heat seekers on to it (they lock faster). It can\'t guide radar missiles and can\'t see anything below you.' + RADAR_ROOM },
  radarPulse: { ...RADAR_SET, name: 'Pulse Radar', w: 0.6, h: 0.5, depth: 0.6, mass: 0.01, hp: 160, style: 'dish', tier: 2, cost: 2500,
    radarSet: radarDef({ kind: 'PULSE', range: 14000, cone: 45, scan: 2.4, down: false, notch: 0, lock: 1.8, guide: 1, tws: 1 }),
    desc: 'The first fighter radar: 14 km, ±45°, guides radar missiles at one target at a time. It can\'t look down: anything below you is lost in the ground\'s echo, so get under them.' + RADAR_ROOM },
  radarPD: { ...RADAR_SET, name: 'Pulse-Doppler Radar', w: 0.7, h: 0.55, depth: 0.7, mass: 0.01, hp: 180, style: 'dish', tier: 3, cost: 3500,
    radarSet: radarDef({ kind: 'PD', range: 18000, cone: 60, scan: 2.0, down: true, notch: 40, lock: 1.4, guide: 2, tws: 2 }),
    desc: 'Looks down as well as up: 18 km, ±60°, and guides radar missiles at two targets at once (active ones go on alone for the last 6 km). A low target flying across its beam can still hide (notching).' + RADAR_ROOM },
  radarPESA: { ...RADAR_SET, name: 'PESA Radar', w: 0.9, h: 0.55, depth: 0.9, mass: 0.01, hp: 200, style: 'pesa', tier: 4, cost: 6500,
    radarSet: radarDef({ kind: 'PESA', range: 24000, cone: 60, scan: 1.2, down: true, notch: 25, lock: 1.0, guide: 2, tws: 4, eccm: 0.5 }),
    desc: 'An electronically steered array: 24 km, ±60°, locks in a second, guides missiles at four targets, shrugs off half of a jammer\'s effect, and only a low target almost exactly across its beam can hide.' + RADAR_ROOM },
  radarAESA: { ...RADAR_SET, name: 'AESA Radar', w: 0.8, h: 0.45, depth: 0.8, mass: 0.01, hp: 200, style: 'aesa', tier: 4, cost: 9000,
    radarSet: radarDef({ kind: 'AESA', range: 26000, cone: 70, scan: 0.8, down: true, notch: 15, lock: 0.7, guide: 2, tws: 6, eccm: 0.7, lpi: 0.6 }),
    desc: 'The best there is: 26 km, ±70°, locks in 0.7 s, guides missiles at six targets, hard to jam or notch, and quiet: warning receivers hear it only within 10 km.' + RADAR_ROOM },
  radarTail: { ...RADAR_SET, name: 'Tail Warning Radar', w: 0.32, h: 0.3, depth: 0.32, mass: 0.005, hp: 100, style: 'dish', tier: 2, cost: 1200,
    radarSet: radarDef({ kind: 'TAIL', range: 4000, cone: 60, scan: 1.0, down: true, notch: 0, lock: 0, guide: 0, tws: 0, warn: true }),
    desc: 'A small radar looking backwards: CHECK SIX and a tone when an enemy aircraft comes within 3 km of your tail, and its blips on your scope. Put it in the tail cone or the back of the fuselage.' },
  radarPod: { cat: 'radar', tray: 'Outside', name: 'Radar Pod', w: 0.55, h: 2.4, mass: 0.16, shape: 'ecm', style: 'radar', pod: true, aero: true, tier: 3, cost: 4000,
    radarSet: radarDef({ kind: 'POD', range: 12000, cone: 45, scan: 2.0, down: true, notch: 40, lock: 1.6, guide: 1, tws: 1 }),
    desc: 'A radar in a pod for a plane with no room in its nose: 12 km, ±45°, guides radar missiles at one target. Hang it under a wing or the fuselage. It spoils stealth like any store.' },
  radarMast: { cat: 'radar', tray: 'Outside', name: 'Mast Radar', w: 0.9, h: 0.95, mass: 0.12, shape: 'mastdome', tier: 3, cost: 6000,
    radarSet: radarDef({ kind: 'MAST', range: 9000, cone: 180, scan: 1.5, down: true, notch: 10, lock: 1.0, guide: 2, tws: 2, eccm: 0.3, ground: 8000 }),
    desc: 'A dome on a mast over a helicopter\'s rotor: sees all round to 9 km, picks out low, slow targets other radars lose, and marks vehicles on the ground out to 8 km. Put it on top of the main rotor.' },
  radarMissilesA: { cat: 'weapons', name: 'Active Radar Missiles', w: 0.45, h: 3.7, mass: 0.05, shape: 'missile', style: 'arh', twinZ: 2.4, pod: true, aero: true, tier: 4, cost: 19000,
    weapon: { kind: 'missile', seek: 'air', radar: true, active: 6000, label: 'ARH', ammo: 2, range: 15000, cone: 0.6, accel: 240, burn: 5, vmax: 1300, turn: 25, dmg: 450, blast: 16, each: 150, life: 30 },
    desc: 'Long-range missiles with their own radar: they ride yours until 6 km out, then home by themselves, so you can turn away (with a pulse-Doppler radar or better; from a pulse radar or a pod they ride it all the way). A low target flying across their beam, or chaff, can still shake them.' },

  // ---- ground
  cab: { cat: 'ground', name: 'Driver Cab', w: 2.4, h: 1.5, mass: 0.6, control: 2, torque: 4000, crew: 2, shape: 'cab', depth: 2, aero: true, breakSpeed: 11, tier: 0, cost: 2500,
    desc: 'Two-seat cab for cars and trucks.' },
  chassis: { cat: 'ground', name: 'Chassis', w: 4, h: 0.5, mass: 0.5, shape: 'chassis', depth: 2.2, tier: 0, cost: 800,
    desc: 'Flat car frame. Hang wheels under it and put a cab on top.' },
  chassisL: { cat: 'ground', name: 'Long Chassis', w: 6, h: 0.5, mass: 0.75, shape: 'chassis', depth: 2.4, tier: 1, cost: 1100,
    desc: 'Longer frame for trucks and big rovers.' },
  carWheel: { cat: 'ground', name: 'Car Wheel', w: 1.2, h: 1.2, mass: 0.08, shape: 'wheel', wheel: { r: 0.54, drive: true, speed: 38, accel: 5, track: 2 }, breakSpeed: 16, tier: 0, cost: 600,
    desc: 'Driven road wheel. Mount it under a chassis. W/S drive, A/D steer the front wheels; hold B to brake.' },

  // ---- 5th generation: the FS-22 (after the F-22) and FS-35 (after the F-35), at full scale. Their bodies are
  // lofted from cross-sections (us5Lofts, at the end of this file) for both the 2D art and the 3D model (body3d 'us5').
  // look: the camouflage they come in; fill: how much of the side-view box's front the body really fills (drag);
  // doors: bay or gun doors that open only to fire (stealthOf counts them while open); bayRack: where each store
  // leaves the bay, by store; vec2d: a flat nozzle that vectors in pitch only; irK: the exhaust's heat, as seen by
  // heat seekers; twinMirror: the left one of a pair is the mirror image (canted fins, gear legs).
  us5Nose22: { cat: 'cabins', name: 'FS-22 Stealth Nose', w: 2.2, h: 5.6, depth: 2.36, mass: 2.4, control: 3, torque: 3200, crew: 1, radarFit: 'radarAESA', stealth: 0.7,
    shape: 'us5body', us5: 'nose22', body3d: 'us5', look: 'raptor', fill: 0.6, aero: true, sharp: true, breakSpeed: 12, maxTemp: 2400, tier: 4, cost: 2700,
    desc: 'The FS-22’s chined nose: a sharp-edged radome and a frameless gold-tinted bubble canopy. Radar barely sees it. Put the Caret-Intake Fuselage behind it. Room inside for a radar set (Radar tab).' },
  us5Intake22: { cat: 'air', name: 'FS-22 Caret-Intake Fuselage', w: 2.2, h: 4.4, depth: 4.66, mass: 3.3, fuel: 2.6, stealth: 0.7, shape: 'us5body', us5: 'intake22',
    body3d: 'us5', look: 'raptor', fill: 0.45, bay: true, doors: true, bayRack: [[0.38, -0.78, -2.67], [0.38, -0.78, 2.67]], tier: 4, cost: 11000,
    weapon: { kind: 'missile', seek: 'air', ammo: 2, range: 5000, cone: 0.35, accel: 260, burn: 3, vmax: 900, turn: 30, dmg: 400, blast: 15, each: 90, life: 18 },
    desc: 'The FS-22’s middle: raked caret intakes on both cheeks, and a heat-seeking missile in a side bay behind each one. The doors swing out only to fire, so it stays stealthy until then.' },
  us5Bay22: { cat: 'weapons', name: 'Internal Missile Bay', w: 2.2, h: 3.8, depth: 4.66, mass: 3.0, fuel: 1.4, stealth: 0.7, shape: 'us5body', us5: 'bay22', body3d: 'us5',
    look: 'raptor', fill: 0.57, bay: true, doors: true, tier: 4, cost: 13000,
    bayRack: [[1.05, 0, -0.16], [1.05, 0, 0.16], [1.05, 0, -0.47], [1.05, 0, 0.47], [1.05, 0, -0.78], [1.05, 0, 0.78]],
    weapon: { kind: 'missile', seek: 'air', radar: true, active: 6000, ammo: 6, range: 15000, cone: 0.6, accel: 240, burn: 5, vmax: 1300, turn: 25, dmg: 450, blast: 16, each: 150, life: 30 },
    desc: 'The FS-22’s belly bay: six radar missiles inside, out of the wind and out of sight. The doors snap open for each launch and shut again, and only while they are open do enemy radars see you sooner (watch ◈). With a pulse-Doppler radar or better they go active 6 km out: turn away and they carry on.' },
  us5Aft22: { cat: 'air', name: 'FS-22 Aft Fuselage', w: 2.2, h: 2.0, depth: 4.5, mass: 1.9, fuel: 0.6, stealth: 0.7, shape: 'us5body', us5: 'aft22', body3d: 'us5', look: 'raptor',
    fill: 0.5, tier: 4, cost: 5000, desc: 'The FS-22’s tail end, with the booms that carry its tailplanes. Two Flat Vectoring Nozzle Engines go behind it, the Canted Twin Tails on top.' },
  us5Eng22: { glowAft: 7, glowK: 0.2, cat: 'airEng', name: 'Flat Vectoring Nozzle Engine', w: 1.2, h: 3.1, depth: 1.48, mass: 1.8, thrust: 186, ispSL: 5400, ispVac: 5400, gimbal: 0.35, vec2d: true, irK: 0.7,
    stealth: 0.6, air: { kind: 'jet', vmax: 580, ab: 1.3 }, shape: 'jet', us5: 'eng22', body3d: 'us5', look: 'raptor', plume: 'jet', maxTemp: 2300, tier: 4, cost: 24000,
    desc: 'The FS-22’s engine: strong enough to cruise past Mach 1.5 without the afterburner, and its flat nozzle swings up and down with the stick to pitch the plane, even stalled. It also hides the hot exhaust from heat seekers. Fit them in pairs.' },
  us5Wing22: { cat: 'wings', name: 'FS-22 Wing', w: 0.45, h: 9.84, mass: 3.0, fuel: 2.2, shape: 'wing', us5: 'wing', look: 'raptor', breakSpeed: 14, tier: 4, cost: 8000,
    wing: { vortex: 2.5, aileron: 0.15, area: 78, span: 13.56, sweep: 0.539, taper: 0.83, stall: 0.48, mcrit: 0.92, wave: 0.5, load: 2.6, dihedral: -0.05, flaps: true, vne: 486, mmax: 2.5 },
    desc: 'The FS-22’s big clipped-diamond wing, with fuel inside: swept 42° at the front and forwards at the back. Lifts at high angles, slips through the sound barrier. Put its root on the chines of the bay section.' },
  us5Tail22: { cat: 'wings', name: 'FS-22 Stabilators', w: 0.3, h: 5.6, mass: 0.65, shape: 'elevator', us5: 'wing', look: 'raptor', breakSpeed: 14, tier: 4, cost: 3000,
    wing: { area: 20, span: 8.84, sweep: 0.57, taper: 0.82, control: 0.35, root: 1.95 },
    desc: 'All-moving tailplanes in the same diamond shape as the wing, on booms beside the engines. They pitch the plane and help it roll.' },
  us5Fins22: { cat: 'wings', name: 'FS-22 Canted Twin Tails', w: 2.6, h: 4, mass: 0.55, twinZ: 2.0, stealth: 0.7, cant: 0.49, tipC: 1.5, tipLE: 1.25, shape: 'vtail', us5: 'fin',
    body3d: 'us5', look: 'raptor', twinMirror: true, tier: 4, cost: 2500,
    desc: 'A pair of big fins leaning outwards (28°), so radar waves glance off them, with rudders. Mount them on top of the aft fuselage.' },
  us5Gun: { cat: 'weapons', name: 'Internal Rotary Cannon', w: 0.35, h: 1.8, depth: 0.45, mass: 0.3, stealth: 0.7, shape: 'gun', us5: 'gun', body3d: 'us5', look: 'raptor', barrels: 6, calibre: 20,
    doors: true, tier: 3, cost: 8000, weapon: { kind: 'gun', ammo: 480, rate: 50, speed: 1050, dmg: 14, spread: 0.004, each: 0.26 },
    desc: 'A 20 mm six-barrel cannon buried in the skin, behind a door that snaps open as you fire: a stealth fighter’s gun. Mount it beside the fuselage at a wing root.' },
  us5GearN: { cat: 'airGear', name: 'Stealth Nose Gear', w: 0.9, h: 0.8, mass: 0.25, shape: 'gear', us5: 'gear', body3d: 'us5', wheel: { r: 0.33, drive: false, brake: true, track: 0, retract: true },
    breakSpeed: 8, tier: 3, cost: 1500, desc: 'One steerable wheel on a tall leg that folds away (G), behind doors. For the nose of a big fighter.' },
  us5GearM: { cat: 'airGear', name: 'Stealth Main Gear', w: 0.9, h: 1.0, mass: 0.7, shape: 'gear', us5: 'gear', body3d: 'us5', twinZ: 1.6, twinMirror: true,
    wheel: { r: 0.45, drive: false, brake: true, track: 0, retract: true }, breakSpeed: 9, tier: 3, cost: 2600,
    desc: 'A pair of single-wheel legs that fold into the fuselage sides (G). For heavy fighters.' },
  us5Nose35: { cat: 'cabins', name: 'FS-35 Stealth Nose', w: 2.4, h: 4.5, depth: 2.44, mass: 1.8, control: 3, torque: 3000, crew: 1, radarFit: 'radarAESA', stealth: 0.65,
    shape: 'us5body', us5: 'nose35', body3d: 'us5', look: 'lightning', fill: 0.6, aero: true, sharp: true, breakSpeed: 12, maxTemp: 2400, tier: 4, cost: 6000,
    desc: 'The FS-35’s nose: a chined radome, the faceted window of its targeting camera under the chin and a tall bulged canopy for a good view. Put the Bump-Intake Fuselage behind it. Room inside for a radar set (Radar tab).' },
  us5Intake35: { cat: 'air', name: 'FS-35 Bump-Intake Fuselage', w: 2.4, h: 2.6, depth: 3.9, mass: 2.5, fuel: 1.8, stealth: 0.65, shape: 'us5body', us5: 'intake35', body3d: 'us5',
    look: 'lightning', fill: 0.45, tier: 4, cost: 8000,
    desc: 'The FS-35’s intakes: a smooth bump on each side sweeps the slow air away, so the inlets need no splitter plate, and the raked lips hide the engine face from radar.' },
  us5Bay35: { cat: 'weapons', name: 'FS-35 Missile Bays', w: 2.4, h: 3.8, depth: 3.84, mass: 2.3, fuel: 1.7, stealth: 0.65, shape: 'us5body', us5: 'bay35', body3d: 'us5',
    look: 'lightning', fill: 0.58, bay: true, doors: true, tier: 4, cost: 12000, bayRack: [[1.16, 0, -0.33], [1.16, 0, 0.33], [1.16, 0, -0.7], [1.16, 0, 0.7]],
    weapon: { kind: 'missile', seek: 'air', radar: true, active: 6000, ammo: 4, range: 15000, cone: 0.6, accel: 240, burn: 5, vmax: 1300, turn: 25, dmg: 450, blast: 16, each: 150, life: 30 },
    desc: 'Two bays in the FS-35’s belly, left and right, with two radar missiles each. Their doors open only for a launch, so the plane keeps its stealth until it shoots. With a pulse-Doppler radar or better they go active 6 km out: turn away and they carry on.' },
  us5Aft35: { cat: 'air', name: 'FS-35 Aft Fuselage', w: 2.4, h: 2.4, depth: 3.6, mass: 1.5, fuel: 0.9, stealth: 0.65, shape: 'us5body', us5: 'aft35', body3d: 'us5', look: 'lightning',
    fill: 0.5, tier: 4, cost: 5000, desc: 'The FS-35’s tail end around its single big engine, with booms for the tailplanes. The FS-35 Stealth Turbofan goes behind it.' },
  us5Eng35: { glowAft: 7, glowK: 0.2, cat: 'airEng', name: 'FS-35 Stealth Turbofan', w: 1.5, h: 2.4, depth: 1.52, mass: 1.75, thrust: 196, ispSL: 5300, ispVac: 5300, gimbal: 0.02, irK: 0.85, stealth: 0.6,
    air: { kind: 'jet', vmax: 450, ab: 1.47 }, shape: 'jet', us5: 'eng35', body3d: 'us5', look: 'lightning', plume: 'jet', maxTemp: 2300, tier: 4, cost: 32000,
    desc: 'One huge fighter engine, the most powerful ever fitted to a fighter, with a sawtooth-edged round nozzle that scatters radar. Afterburner above 90%. Runs out of puff past about Mach 1.6.' },
  us5Wing35: { cat: 'wings', name: 'FS-35 Wing', w: 0.45, h: 6.46, mass: 2.0, fuel: 1.8, shape: 'wing', us5: 'wing', look: 'lightning', breakSpeed: 14, tier: 4, cost: 7000,
    wing: { vortex: 3, area: 42.7, span: 10.7, sweep: 0.418, taper: 0.765, stall: 0.52, mcrit: 0.88, wave: 0.6, load: 3.3, dihedral: 0.02, flaps: true, vne: 458, mmax: 2.0 },
    desc: 'The FS-35’s trapezoid wing, swept 34°, with fuel inside: big for the plane, so it is agile at low speed.' },
  us5Tail35: { cat: 'wings', name: 'FS-35 Stabilators', w: 0.25, h: 4.4, mass: 0.45, shape: 'elevator', us5: 'wing', look: 'lightning', breakSpeed: 14, tier: 4, cost: 2500,
    wing: { area: 12, span: 6.7, sweep: 0.5, taper: 0.8, control: 0.35, root: 1.5 },
    desc: 'All-moving tailplanes for the FS-35, on the booms beside its engine.' },
  us5Fins35: { cat: 'wings', name: 'FS-35 Canted Twin Tails', w: 2.1, h: 2.8, mass: 0.35, twinZ: 1.45, stealth: 0.65, cant: 0.35, tipC: 1.05, tipLE: 1.35, shape: 'vtail', us5: 'fin',
    body3d: 'us5', look: 'lightning', twinMirror: true, tier: 4, cost: 2000,
    desc: 'The FS-35’s fins, leaning out 20°, with rudders. Mount them on top of the aft fuselage.' },

  // ---- Russian look-alike jets: the MyG-21, MyG-29, Sugoi-27, Sugoi-35 and Sugoi-57, at the real aircraft's size
  // (their templates are in builder.js). The hulls are lofted from cross-sections (`loft`, `glass`: see ruSample at
  // the end of this file), drawn by RU_ART (`ru`) and lofted again in 3D by parts3d.js. A wing with a `plan` is
  // drawn in 3D to that planform, LERX and all: [[s, leading edge, trailing edge], ...], s out along the half-span
  // (0..1), the edges in metres from the part's centre (fore +). Engines: thrust in proportion to the stock ones
  // (the Fighter Turbofan stands for a 76 kN class engine), times two for a pair.
  ruIRST: { cat: 'air', name: 'IRST Ball', w: 0.36, h: 0.8, depth: 0.42, mass: 0.12, irst: 0.3, shape: 'ruLoft', ru: 'irst', ruBall: [-0.02, 0.58, 0.17],
    loft: ruG(0, 0, { s: [[0, 0.16, 0.18, 0.05], [0.15, 0.05, 0.18, 0.15], [0.42, -0.06, 0.18, 0.19], [0.6, -0.07, 0.18, 0.19], [0.8, 0, 0.18, 0.1]], n: 2, nb: 6 }),
    tier: 3, cost: 2500,
    desc: 'Infrared search-and-track: a glass ball ahead of the canopy that sees engine heat. Heat-seeking missiles lock on from 30% further away. Mount it on top of the nose.' },
  ruGearNoseL: { cat: 'airGear', name: 'Tall Nose Gear', w: 2.55, h: 0.9, mass: 0.25, shape: 'gear', wheel: { r: 0.34, drive: false, brake: true, track: 0, retract: true }, breakSpeed: 9,
    tier: 3, cost: 1000, desc: 'A long single-wheel nose leg for big fighters that sit high. Folds away (G).' },
  ruGearMainL: { cat: 'airGear', name: 'Heavy Fighter Main Gear', w: 1.6, h: 1.1, mass: 0.9, twinZ: 1.9, shape: 'gear', wheel: { r: 0.52, drive: false, brake: true, track: 0, retract: true },
    breakSpeed: 10, tier: 3, cost: 2200, desc: 'A pair of long main legs with big single wheels, one under each engine nacelle. Folds away (G).' },

  // the Sugoi-27 (after the Su-27 Flanker), also the Sugoi-35's airframe
  ruNose27: { cat: 'cabins', name: 'Sugoi-27 Nose', w: 1.7, h: 8.3, depth: 1.64, mass: 2.2, control: 3, torque: 4000, crew: 1, radarFit: 'radarPD', shape: 'ruLoft', ru: 'nose',
    ruRadome: 5.9, aero: true, sharp: true, breakSpeed: 12, maxTemp: 2400, tier: 3, cost: 5000,
    loft: ruG(-0.1, 13.6, { s: [[13.6, -0.95, 0.36, 0.82, -0.3], [14.3, -0.95, 0.5, 0.82, -0.25], [15.1, -0.95, 0.7, 0.82, -0.18], [16.0, -0.95, 0.75, 0.82, -0.15],
      [17.0, -0.95, 0.75, 0.8, -0.15], [17.8, -0.95, 0.72, 0.76, -0.15], [18.6, -0.83, 0.66, 0.7, -0.12], [19.5, -0.66, 0.55, 0.6, -0.08], [20.5, -0.47, 0.38, 0.44, -0.05],
      [21.3, -0.25, 0.17, 0.24, -0.04], [21.9, -0.04, -0.03, 0, -0.035]], n: 2.2, nb: 2.3 }),
    glass: ruG(-0.1, 13.6, { s: [[13.75, -0.96, -0.82, 0.1, -0.9], [14.2, -1.12, -0.78, 0.32, -0.84], [15.0, -1.32, -0.72, 0.46, -0.8], [15.9, -1.36, -0.72, 0.48, -0.79],
      [16.6, -1.25, -0.74, 0.45, -0.8], [17.05, -1.04, -0.8, 0.36, -0.86], [17.3, -0.96, -0.86, 0.2, -0.92]], n: 2, nb: 6, frames: [0.66] }),
    desc: 'The long, drooping nose of a big air-superiority fighter: a long radome and a bubble canopy with a view all round. Put an IRST ball ahead of the canopy. Room inside for a radar set (Radar tab).' },
  ruBody27: { cat: 'air', name: 'Sugoi-27 Centre Fuselage', w: 1.3, h: 10, depth: 2.6, mass: 3.2, fuel: 3, shape: 'ruLoft', ru: 'body', ruLines: [1.6, 3.4, 5.4, 7.6], ruBrake: [7.9, 9.4], tier: 3, cost: 4500,
    loft: ruG(-0.3, 3.6, { s: [[3.6, 0.15, 0.35, 0.38, 0.3, 2, 2], [4.2, -0.1, 0.35, 0.5, 0.28, 1.9, 3], [5.0, -0.4, 0.35, 0.72, 0.25, 1.8, 3], [6.0, -0.62, 0.35, 0.98, 0.22, 1.7, 3],
      [7.0, -0.78, 0.35, 1.18, 0.2, 1.6, 3], [8.5, -0.88, 0.35, 1.3, 0.2, 1.6, 3], [10.0, -0.93, 0.35, 1.3, 0.18, 1.6, 3], [11.5, -0.95, 0.35, 1.22, 0.1, 1.7, 3],
      [12.6, -0.95, 0.35, 1.02, -0.1, 1.9, 2.6], [13.6, -0.95, 0.36, 0.82, -0.3, 2.2, 2.3]] }),
    desc: 'The flat lifting body of a Sugoi-27, with a big airbrake on its spine and fuel inside. The nacelles hang under it; it narrows into the tail stinger.' },
  ruNacelle27: { cat: 'air', name: 'Sugoi-27 Intake Nacelles', w: 1.35, h: 10, depth: 1.4, twinZ: 1.3, mass: 2.8, fuel: 1, shape: 'ruLoft', ru: 'nacelle', ruIntake: [9.3, 10],
    loft: ruG(1.025, 3.6, { s: [[3.6, 0.33, 1.57, 0.62, 0.95, 2, 2], [5.5, 0.34, 1.58, 0.64, 0.96, 2.4, 2.4], [8.0, 0.35, 1.63, 0.68, 0.99, 3, 3], [11.0, 0.35, 1.68, 0.7, 1.0, 4.5, 4],
      [12.9, 0.35, 1.7, 0.7, 1.0, 6, 5], [13.25, 0.95, 1.7, 0.7, 1.3, 6, 5], [13.6, 1.55, 1.7, 0.68, 1.62, 6, 5]] }),
    tier: 3, cost: 3500, desc: 'A pair of engine nacelles with raked intakes, far apart with a tunnel between them. Hang them under the centre fuselage.' },
  ruAL31: { glowAft: 7, glowK: 0.2, cat: 'airEng', name: 'Sugoi-27 Twin Engines', w: 1.24, h: 2.3, depth: 1.24, twinZ: 1.3, mass: 1.8, thrust: 270, ispSL: 5200, ispVac: 5200, gimbal: 0.02,
    air: { kind: 'jet', vmax: 720, ab: 1.65 }, shape: 'jet', body3d: 'ruLoft', ru: 'jet', ruJet: { petal: 1.1, exit: 0.44 }, plume: 'jet', maxTemp: 2300, tier: 3, cost: 20000,
    loft: ruG(0.95, 1.3, { s: [[2.4, 0.37, 1.53, 0.58], [3.6, 0.33, 1.57, 0.62]], mat: 'metal' }, { s: [[1.3, 0.48, 1.42, 0.47], [2.4, 0.38, 1.52, 0.57]], mat: 'steelDark' }),
    desc: 'Two big afterburning turbofans, nozzles and all, for the back of a pair of nacelles: a Sugoi’s heart. Afterburner above 90% throttle, Mach 2 and more up high.' },
  ruStinger27: { cat: 'air', name: 'Sugoi-27 Tail Stinger', w: 0.75, h: 3.6, depth: 0.76, mass: 0.3, shape: 'ruLoft', ru: 'tail', tier: 3, cost: 900,
    loft: ruG(0.525, 0, { s: [[0, 0.47, 0.58, 0.06, 0.52], [0.25, 0.3, 0.74, 0.2, 0.52], [0.9, 0.2, 0.86, 0.32, 0.52], [2.2, 0.16, 0.9, 0.37, 0.5], [3.0, 0.15, 0.75, 0.38, 0.4],
      [3.6, 0.15, 0.42, 0.38, 0.3]] }),
    desc: 'The long boom between the engines that ends the tail: room for the brake chute and the flares.' },
  ruBoom27: { cat: 'air', name: 'Sugoi-27 Tail Booms', w: 0.35, h: 6, depth: 0.5, twinZ: 2.25, mass: 0.5, shape: 'ruLoft', ru: 'tail', tier: 3, cost: 1100,
    loft: ruG(0.505, 0.9, { s: [[0.9, 0.47, 0.56, 0.04], [1.3, 0.38, 0.64, 0.18], [2.0, 0.33, 0.68, 0.25], [5.8, 0.33, 0.68, 0.25], [6.9, 0.36, 0.62, 0.2]], n: 3 }),
    desc: 'A pair of flat beams beside the engines that carry the fins and the tailerons.' },
  ruFins27: { cat: 'wings', name: 'Sugoi-27 Twin Fins', w: 3.17, h: 4.6, depth: 0.2, twinZ: 2.25, mass: 0.4, shape: 'vtail', body3d: 'ruFin', ru: 'fin',
    ruFin: { rte: 0.174, tle: 0.37, tte: 0, cant: 0, star: 0.12 }, tier: 3, cost: 1300, desc: 'Two tall fins with rudders, one on each tail boom.' },
  ruVentral27: { cat: 'wings', name: 'Sugoi-27 Ventral Fins', w: 0.9, h: 1.8, depth: 0.12, twinZ: 2.25, mass: 0.1, shape: 'vtail', body3d: 'ruFin', ru: 'fin',
    ruFin: { rte: 0.11, tle: 0.39, tte: 0, cant: 0.3 }, tier: 3, cost: 400, desc: 'Little fins under the tail booms, splayed outwards: steadier at high angles of attack.' },
  ruWing27: { cat: 'wings', name: 'Sugoi-27 Wing', w: 0.45, h: 9.55, mass: 2.8, fuel: 1.5, shape: 'wing',
    wing: { vortex: 1, aileron: 0.15, area: 62, span: 14.7, sweep: 0.733, taper: 0.76, slope: 3, stall: 0.45, mcrit: 0.95, wave: 0.3, load: 2.72, dihedral: 0, flaps: true, vne: 472, mmax: 2.8,
      plan: [[0, 4.775, -4.775], [0.109, 4.775, -4.775], [0.129, 4.175, -4.79], [0.17, 3.225, -4.865], [0.231, 2.025, -4.945], [0.299, 0.925, -5.045], [0.361, 0.075, -5.125],
        [0.422, -0.595, -5.215], [1, -4.425, -6.025]] },
    breakSpeed: 14, tier: 3, cost: 5500,
    desc: 'A Sugoi-27’s wing in one piece: the big curved root extension (LERX) blending into a 42° swept wing with flaps, 14.7 m across. It keeps lifting at wild angles of attack.' },
  ruTail27: { cat: 'wings', name: 'Sugoi-27 Tailerons', w: 0.18, h: 3, mass: 0.5, shape: 'elevator',
    wing: { area: 12.25, span: 9.9, sweep: 0.785, mcrit: 0.95, wave: 0.4, control: 0.22, plan: [[0.505, 1.5, -1.5], [1, -0.95, -1.95]] }, breakSpeed: 14, tier: 3, cost: 1700,
    desc: 'All-moving swept tailplanes on the tail booms (the middle of the part is left open for the engines). They pitch the plane and help it roll.' },  // the Sugoi-35 (after the Su-35): the Flanker airframe with a bigger radar and vectoring engines
  ruNose35: { cat: 'cabins', name: 'Sugoi-35 Nose', w: 1.7, h: 8.3, depth: 1.66, mass: 2.5, control: 3, torque: 4500, crew: 1, radarFit: 'radarPESA', shape: 'ruLoft', ru: 'nose',
    ruRadome: 5.5, aero: true, sharp: true, breakSpeed: 12, maxTemp: 2400, tier: 4, cost: 2000,
    loft: ruG(-0.1, 13.6, { s: [[13.6, -0.95, 0.36, 0.83, -0.3], [14.3, -0.95, 0.5, 0.83, -0.25], [15.1, -0.95, 0.7, 0.83, -0.18], [16.0, -0.95, 0.75, 0.83, -0.15],
      [17.0, -0.95, 0.75, 0.81, -0.15], [17.8, -0.95, 0.73, 0.78, -0.15], [18.6, -0.86, 0.69, 0.73, -0.12], [19.5, -0.72, 0.6, 0.65, -0.08], [20.5, -0.52, 0.43, 0.49, -0.05],
      [21.35, -0.27, 0.2, 0.26, -0.04], [21.9, -0.04, -0.03, 0, -0.035]], n: 2.2, nb: 2.3 }),
    glass: ruG(-0.1, 13.6, { s: [[13.75, -0.96, -0.82, 0.1, -0.9], [14.2, -1.12, -0.78, 0.32, -0.84], [15.0, -1.32, -0.72, 0.46, -0.8], [15.9, -1.36, -0.72, 0.48, -0.79],
      [16.6, -1.25, -0.74, 0.45, -0.8], [17.05, -1.04, -0.8, 0.36, -0.86], [17.3, -0.96, -0.86, 0.2, -0.92]], n: 2, nb: 6, frames: [0.66] }),
    desc: 'An upgraded Sugoi nose: a fatter radome. Put an IRST ball ahead of the canopy, a little to the right. Room inside for a radar set (Radar tab).' },
  ruAL41: { glowAft: 7, glowK: 0.2, cat: 'airEng', name: 'Sugoi-35 Vectoring Engines', w: 1.26, h: 2.5, depth: 1.26, twinZ: 1.3, mass: 2.0, thrust: 282, ispSL: 5000, ispVac: 5000, gimbal: 0.1, vector: true,
    air: { kind: 'jet', vmax: 760, ab: 1.65 }, shape: 'jet', body3d: 'ruLoft', ru: 'jet', ruJet: { petal: 1.4, exit: 0.45 }, plume: 'jet', maxTemp: 2300, tier: 4, cost: 26000,
    loft: ruG(0.95, 1.1, { s: [[2.5, 0.36, 1.54, 0.59], [3.6, 0.33, 1.57, 0.63]], mat: 'metal' }, { s: [[1.1, 0.47, 1.43, 0.48], [2.5, 0.37, 1.53, 0.58]], mat: 'steelDark', vec: 1.4 }),
    desc: 'A pair of uprated afterburning turbofans whose nozzles swivel in every direction with the stick: the plane still turns when its wings have stalled. Afterburner above 90%.' },
  ruStinger35: { cat: 'air', name: 'Sugoi-35 Tail Stinger', w: 0.8, h: 3.6, depth: 0.86, mass: 0.35, shape: 'ruLoft', ru: 'tail', tier: 4, cost: 1100,
    loft: ruG(0.53, 0, { s: [[0.35, 0.36, 0.7, 0.14, 0.53], [0.7, 0.2, 0.86, 0.33, 0.53], [1.6, 0.14, 0.93, 0.42, 0.52], [3.0, 0.13, 0.78, 0.43, 0.4], [3.6, 0.15, 0.42, 0.39, 0.3]] }),
    desc: 'A shorter, fatter stinger between the engines, with room for the brake chute and the flares.' },

  // the MyG-29 (after the MiG-29 Fulcrum)
  ruGearNose2: { cat: 'airGear', name: 'Twin Nose Gear', w: 2.0, h: 0.9, mass: 0.18, shape: 'gear', wheel: { r: 0.3, drive: false, brake: true, track: 0.52, retract: true }, breakSpeed: 9,
    tier: 3, cost: 1200, desc: 'A long nose leg with two wheels side by side, for fighters that sit high. Folds away (G).' },
  ruGearMain: { cat: 'airGear', name: 'Fighter Main Gear', w: 1.2, h: 0.9, mass: 0.45, twinZ: 1.4, shape: 'gear', wheel: { r: 0.4, drive: false, brake: true, track: 0, retract: true },
    breakSpeed: 9, tier: 2, cost: 2000, desc: 'A pair of main legs with single wheels, one each side under the wing roots or nacelles. Folds away (G).' },
  ruNose29: { cat: 'cabins', name: 'MyG-29 Nose', w: 1.5, h: 6.5, depth: 1.44, mass: 1.6, control: 3, torque: 3000, crew: 1, radarFit: 'radarPD', shape: 'ruLoft', ru: 'nose', ruRadome: 3.9,
    aero: true, sharp: true, breakSpeed: 12, maxTemp: 2400, tier: 3, cost: 4000,
    loft: ruG(-0.1, 10.4, { s: [[10.4, -0.85, 0.32, 0.72, -0.26], [11.0, -0.85, 0.45, 0.72, -0.22], [11.8, -0.85, 0.6, 0.72, -0.15], [12.6, -0.85, 0.65, 0.7, -0.12],
      [13.9, -0.84, 0.64, 0.64, -0.08], [14.6, -0.7, 0.58, 0.55, -0.04], [15.3, -0.5, 0.47, 0.44, 0], [15.9, -0.3, 0.35, 0.31, 0.04], [16.5, -0.1, 0.22, 0.16, 0.07],
      [16.9, 0.07, 0.11, 0, 0.09]], n: 2.2, nb: 2.3 }),
    glass: ruG(-0.1, 10.4, { s: [[10.55, -0.86, -0.74, 0.1, -0.8], [11.0, -1.05, -0.7, 0.3, -0.75], [11.7, -1.2, -0.66, 0.42, -0.72], [12.4, -1.18, -0.68, 0.42, -0.73],
      [12.95, -1.0, -0.74, 0.34, -0.78], [13.25, -0.86, -0.8, 0.18, -0.83]], n: 2, nb: 6, frames: [0.7] }),
    desc: 'A light fighter’s drooping nose with its radome and a bubble canopy. Put an IRST ball just ahead of the windscreen. Room inside for a radar set (Radar tab).' },
  ruBody29: { cat: 'air', name: 'MyG-29 Centre Fuselage', w: 1.15, h: 7.4, depth: 2.2, mass: 2.2, fuel: 2, shape: 'ruLoft', ru: 'body', ruLines: [1.0, 2.6, 4.2, 5.8], tier: 3, cost: 4000,
    loft: ruG(-0.275, 3.0, { s: [[3.0, 0.08, 0.3, 0.36, 0.25, 2, 2], [3.6, -0.15, 0.3, 0.45, 0.22, 1.9, 3], [4.6, -0.42, 0.3, 0.7, 0.18, 1.8, 3], [6.0, -0.62, 0.3, 0.98, 0.15, 1.7, 3],
      [7.5, -0.76, 0.3, 1.1, 0.12, 1.6, 3], [9.0, -0.84, 0.3, 1.0, 0, 1.8, 2.8], [10.4, -0.85, 0.32, 0.72, -0.26, 2.2, 2.3]] }),
    desc: 'The flat lifting fuselage of a MyG-29, its hump behind the canopy full of fuel. The intake nacelles hang under it.' },
  ruNacelle29: { cat: 'air', name: 'MyG-29 Intake Nacelles', w: 1.15, h: 7.2, depth: 1.2, twinZ: 1.2, mass: 1.8, fuel: 0.6, shape: 'ruLoft', ru: 'nacelle', ruIntake: [6.2, 7.2],
    loft: ruG(0.875, 2.8, { s: [[2.8, 0.355, 1.395, 0.52, 0.875, 2, 2], [4.5, 0.33, 1.42, 0.56, 0.88, 2.5, 2.5], [6.5, 0.3, 1.45, 0.6, 0.9, 3.5, 3.5], [9.0, 0.3, 1.45, 0.6, 0.9, 6, 5],
      [9.4, 0.75, 1.45, 0.6, 1.1, 6, 5], [10.0, 1.32, 1.45, 0.58, 1.38, 6, 5]] }),
    tier: 3, cost: 3000, desc: 'Two widely spaced engine nacelles with ramp intakes under the wing-root extensions, and a lifting tunnel between them.' },
  ruRD33: { glowAft: 7, glowK: 0.2, cat: 'airEng', name: 'MyG-29 Twin Engines', w: 1.04, h: 2.2, depth: 1.04, twinZ: 1.2, mass: 1.4, thrust: 162, ispSL: 5000, ispVac: 5000, gimbal: 0.02,
    air: { kind: 'jet', vmax: 720, ab: 1.65 }, shape: 'jet', body3d: 'ruLoft', ru: 'jet', ruJet: { petal: 1.0, exit: 0.36 }, plume: 'jet', maxTemp: 2300, tier: 3, cost: 18000,
    loft: ruG(0.875, 0.6, { s: [[1.6, 0.4, 1.35, 0.47], [2.8, 0.355, 1.395, 0.52]], mat: 'metal' }, { s: [[0.6, 0.48, 1.27, 0.38], [1.6, 0.41, 1.34, 0.46]], mat: 'steelDark' }),
    desc: 'Two light afterburning turbofans for a pair of nacelles: a nimble fighter’s engines. Afterburner above 90% throttle.' },
  ruBeaver29: { cat: 'air', name: 'MyG-29 Beavertail', w: 0.3, h: 3, depth: 1.1, mass: 0.15, shape: 'ruLoft', ru: 'tail', tier: 3, cost: 600,
    loft: ruG(0.27, 0, { s: [[0, 0.22, 0.32, 0.3, 0.27], [0.6, 0.15, 0.38, 0.52, 0.27], [2.4, 0.12, 0.42, 0.55, 0.27], [3.0, 0.12, 0.3, 0.4, 0.22, 2.5, 2.5]], n: 3 }),
    desc: 'The flat tail between the engines, with the brake chute and the airbrakes.' },
  ruBoom29: { cat: 'air', name: 'MyG-29 Tail Booms', w: 0.3, h: 4.7, depth: 0.45, twinZ: 2.025, mass: 0.3, shape: 'ruLoft', ru: 'tail', tier: 3, cost: 1000,
    loft: ruG(0.45, 0.7, { s: [[0.7, 0.4, 0.5, 0.04], [1.0, 0.33, 0.57, 0.15], [1.6, 0.3, 0.6, 0.22], [4.6, 0.3, 0.6, 0.22], [5.4, 0.33, 0.56, 0.18]], n: 3 }),
    desc: 'A pair of flat beams outside the engines for the fins and tailerons.' },
  ruFins29: { cat: 'wings', name: 'MyG-29 Twin Fins', w: 2.5, h: 3.8, depth: 0.18, twinZ: 2.025, mass: 0.3, shape: 'vtail', body3d: 'ruFin', ru: 'fin', twinMirror: true,
    ruFin: { rte: 0.105, tle: 0.295, tte: 0, cant: 0.105, star: 0.13 }, tier: 3, cost: 1200, desc: 'Two fins with rudders, leaning slightly outwards, one on each tail boom.' },
  ruTail29: { cat: 'wings', name: 'MyG-29 Tailerons', w: 0.15, h: 2.4, mass: 0.3, shape: 'elevator',
    wing: { area: 7.05, span: 7.78, sweep: 0.873, mcrit: 0.95, wave: 0.4, control: 0.35, plan: [[0.578, 1.2, -1.2], [1, -0.75, -1.6]] }, breakSpeed: 14, tier: 3, cost: 1600,
    desc: 'All-moving swept tailplanes on the tail booms (open in the middle for the engines).' },
  ruWing29: { cat: 'wings', name: 'MyG-29 Wing', w: 0.36, h: 9.05, mass: 1.6, fuel: 0.6, shape: 'wing',
    wing: { vortex: 3.5, area: 38, span: 11.36, sweep: 0.85, taper: 0.8, slope: 2.9, stall: 0.45, mcrit: 0.95, wave: 0.3, load: 2.45, dihedral: 0, flaps: true, vne: 472, mmax: 2.6,
      plan: [[0, 4.525, -4.525], [0.127, 4.525, -4.475], [0.167, 3.725, -4.455], [0.229, 2.525, -4.415], [0.29, 1.375, -4.375], [0.343, 0.375, -4.345], [1, -2.985, -4.175]] },
    breakSpeed: 14, tier: 3, cost: 5000,
    desc: 'A MyG-29’s wing in one piece: sharp 73° root extensions running into a 42° swept wing with flaps, 11.4 m across.' },

  // the Sugoi-57 (after the Su-57): stealthy, chined, its weapons inside
  ruGearNose2L: { cat: 'airGear', name: 'Tall Twin Nose Gear', w: 2.45, h: 0.9, mass: 0.24, shape: 'gear', wheel: { r: 0.32, drive: false, brake: true, track: 0.55, retract: true },
    breakSpeed: 9, tier: 4, cost: 1300, desc: 'A tall nose leg with two wheels side by side, for a big fighter. Folds away (G).' },
  ruNose57: { cat: 'cabins', name: 'Sugoi-57 Nose', w: 1.38, h: 7.5, depth: 1.84, mass: 2.2, control: 3, torque: 4500, crew: 1, radarFit: 'radarAESA', stealth: 0.6, shape: 'ruLoft', ru: 'nose',
    ruRadome: 5.0, aero: true, sharp: true, breakSpeed: 12, maxTemp: 2400, tier: 4, cost: 2200,
    loft: ruG(-0.09, 12.6, { s: [[12.6, -0.78, 0.25, 0.92, 0.1], [13.4, -0.78, 0.4, 0.88, 0.12], [14.4, -0.78, 0.53, 0.82, 0.14], [15.4, -0.78, 0.58, 0.76, 0.15],
      [16.4, -0.78, 0.57, 0.68, 0.15], [17.2, -0.76, 0.52, 0.58, 0.15], [18.0, -0.56, 0.42, 0.46, 0.14], [18.8, -0.34, 0.31, 0.33, 0.12], [19.5, -0.15, 0.2, 0.19, 0.1],
      [20.1, 0.06, 0.09, 0, 0.08]], n: 2, nb: 2.6, chine: true }),
    glass: ruG(-0.09, 12.6, { s: [[13.0, -0.79, -0.7, 0.1, -0.74], [13.5, -0.98, -0.62, 0.36, -0.66], [14.3, -1.17, -0.56, 0.5, -0.6], [15.2, -1.2, -0.56, 0.52, -0.6],
      [15.9, -1.1, -0.58, 0.48, -0.63], [16.3, -0.92, -0.64, 0.36, -0.7], [16.6, -0.79, -0.72, 0.16, -0.76]], n: 2, nb: 6, gold: true }),
    desc: 'A chined stealth nose with a long frameless, gold-tinted canopy. Radar glances off it. Room inside for a radar set (Radar tab).' },
  ruBody57: { cat: 'air', name: 'Sugoi-57 Centre Fuselage', w: 1.03, h: 9.1, depth: 3.5, mass: 4.0, fuel: 4, stealth: 0.6, shape: 'ruLoft', ru: 'body', ruLines: [1.4, 3.2, 5.4, 7.6],
    loft: ruG(-0.265, 3.5, { s: [[3.5, 0, 0.25, 0.5, 0.18, 1.6, 3], [4.5, -0.35, 0.25, 1.0, 0.15, 1.4, 4], [6.0, -0.58, 0.25, 1.55, 0.12, 1.3, 4], [8.0, -0.72, 0.25, 1.75, 0.1, 1.3, 4],
      [10.0, -0.78, 0.25, 1.62, 0.1, 1.4, 4], [11.5, -0.78, 0.25, 1.25, 0.1, 1.7, 3], [12.6, -0.78, 0.25, 0.92, 0.1, 2, 2.6]], chine: true }),
    tier: 4, cost: 8000, desc: 'A wide, flat, chined stealth body with fuel inside. The engines hang far apart under it, with the weapons bay between them.' },
  ruNacelle57: { cat: 'air', name: 'Sugoi-57 Intake Nacelles', w: 1.2, h: 9.7, depth: 1.3, twinZ: 1.7, mass: 3.2, fuel: 1.0, stealth: 0.6, shape: 'ruLoft', ru: 'nacelle',
    ruIntake: [8.9, 9.7, 'bot'],
    loft: ruG(0.85, 3.5, { s: [[3.5, 0.275, 1.425, 0.575, 0.85, 2, 2], [5.5, 0.26, 1.44, 0.6, 0.86, 3, 3], [8.0, 0.25, 1.45, 0.64, 0.85, 4, 4], [11.5, 0.25, 1.45, 0.65, 0.85, 5, 5],
      [12.4, 0.25, 1.45, 0.65, 0.85, 6, 6], [12.8, 0.25, 1.05, 0.65, 0.65, 6, 6], [13.2, 0.25, 0.62, 0.62, 0.44, 6, 6]] }),
    tier: 4, cost: 5500, desc: 'Two engine nacelles set far apart, with raked stealthy intakes.' },
  ruAL41F1: { glowAft: 7, glowK: 0.2, cat: 'airEng', name: 'Sugoi-57 Vectoring Engines', w: 1.15, h: 2.7, depth: 1.15, twinZ: 1.7, mass: 2.2, thrust: 304, ispSL: 5000, ispVac: 5000, gimbal: 0.3, vector: true,
    air: { kind: 'jet', vmax: 770, ab: 1.58 }, shape: 'jet', body3d: 'ruLoft', ru: 'jet', ruJet: { petal: 1.5, exit: 0.4 }, plume: 'jet', maxTemp: 2300, tier: 4, cost: 33500,
    loft: ruG(0.85, 0.8, { s: [[2.3, 0.32, 1.38, 0.53], [3.5, 0.275, 1.425, 0.575]], mat: 'metal' }, { s: [[0.8, 0.4, 1.3, 0.43], [2.3, 0.33, 1.37, 0.52]], mat: 'steelDark', vec: 1.5 }),
    desc: 'The newest pair of afterburning turbofans: strong enough to cruise past Mach 1, with nozzles that swivel with the stick. Afterburner above 90%.' },
  ruBay57: { cat: 'weapons', name: 'Internal Radar Missiles', w: 0.45, h: 6, depth: 2.1, mass: 0.6, stealth: 0.6, bay: true, doors: true, shape: 'ruLoft', ru: 'bay', tier: 4, cost: 21000,
    weapon: { kind: 'missile', seek: 'air', radar: true, active: 6000, label: 'RV-77', ammo: 4, range: 15000, cone: 0.6, accel: 240, burn: 5, vmax: 1300, turn: 25, dmg: 450, blast: 16, each: 150, life: 30 },
    loft: ruG(0.475, 5.0, { s: [[5.0, 0.25, 0.4, 0.9, 0.3, 4, 4], [5.6, 0.25, 0.65, 1.04, 0.4, 5, 5], [10.4, 0.25, 0.68, 1.04, 0.4, 5, 5], [11.0, 0.25, 0.45, 0.95, 0.3, 4, 4]] }),
    desc: 'Two long bays between the engines with four radar missiles inside: no drag, and a stealth plane stays stealthy. They ride your radar like the outside ones. With a pulse-Doppler radar or better they go active 6 km out: turn away and they carry on.' },
  ruBayS57: { cat: 'weapons', name: 'Internal Heat Seekers', w: 0.36, h: 3, depth: 0.5, twinZ: 2.6, mass: 0.1, stealth: 0.6, bay: true, doors: true, shape: 'ruLoft', ru: 'bay', tier: 4, cost: 8000,
    weapon: { kind: 'missile', seek: 'air', label: 'RV-74', ammo: 2, range: 5000, cone: 0.35, accel: 260, burn: 3, vmax: 900, turn: 30, dmg: 400, blast: 15, each: 90, life: 18 },
    loft: ruG(0.43, 9.0, { s: [[9.0, 0.25, 0.32, 0.12, 0.27, 3, 3], [9.5, 0.25, 0.58, 0.24, 0.35, 4, 4], [11.4, 0.25, 0.6, 0.24, 0.36, 4, 4], [12.0, 0.25, 0.36, 0.16, 0.28, 3, 3]] }),
    desc: 'A pair of little bays in the wing roots, outside the intakes, each with a heat seeker inside.' },
  ruStinger57: { cat: 'air', name: 'Sugoi-57 Tail Cone', w: 0.5, h: 3.5, depth: 1.0, mass: 0.25, stealth: 0.6, shape: 'ruLoft', ru: 'tail', tier: 4, cost: 1000,
    loft: ruG(0.25, 0, { s: [[0, 0.18, 0.32, 0.1, 0.25, 1.6, 2], [0.6, 0.06, 0.45, 0.35, 0.25, 1.6, 2.5], [2.8, 0, 0.5, 0.48, 0.22, 1.6, 3], [3.5, 0, 0.25, 0.5, 0.18, 1.6, 3]], chine: true }),
    desc: 'A short flat tail cone between the engines.' },
  ruBoom57: { cat: 'air', name: 'Sugoi-57 Tail Booms', w: 0.3, h: 4.5, depth: 0.5, twinZ: 2.6, mass: 0.5, stealth: 0.6, shape: 'ruLoft', ru: 'tail', tier: 4, cost: 1200,
    loft: ruG(0.4, 0.8, { s: [[0.8, 0.36, 0.44, 0.04], [1.1, 0.28, 0.52, 0.16], [1.6, 0.25, 0.55, 0.25], [4.6, 0.25, 0.55, 0.25], [5.3, 0.28, 0.52, 0.2]], n: 3 }),
    desc: 'A pair of flat beams outside the engines for the fins and tailerons.' },
  ruFins57: { cat: 'wings', name: 'Sugoi-57 All-Moving Fins', w: 2.16, h: 3.6, depth: 0.16, twinZ: 2.6, mass: 0.35, stealth: 0.6, shape: 'vtail', body3d: 'ruFin', ru: 'fin', twinMirror: true,
    ruFin: { rte: 0.167, tle: 0.333, tte: 0, cant: 0.454, all: true, star: 0.13 }, tier: 4, cost: 2200,
    desc: 'Two small fins canted outwards (stealthy), each turning all in one piece as a rudder.' },
  ruTail57: { cat: 'wings', name: 'Sugoi-57 Tailerons', w: 0.14, h: 2.8, mass: 0.5, shape: 'elevator',
    wing: { area: 10, span: 10, sweep: 0.785, mcrit: 0.95, wave: 0.4, control: 0.35, plan: [[0.57, 1.4, -1.4], [1, -0.75, -1.75]] }, breakSpeed: 14, tier: 4, cost: 2000,
    desc: 'All-moving tailplanes on the tail booms (open in the middle for the engines).' },
  ruLevcon57: { cat: 'wings', name: 'Sugoi-57 LEVCONs', w: 0.12, h: 2.7, mass: 0.25, shape: 'elevator',
    wing: { area: 5, span: 5.3, sweep: 1.1, mcrit: 0.95, wave: 0.5, control: 0.25, plan: [[0.377, 1.35, -1.35], [1, -1.9, -2.2]] }, breakSpeed: 14, tier: 4, cost: 2500,
    desc: 'Leading-edge vortex controllers: moving root extensions ahead of the wing that pitch the nose like canards and keep it flying at wild angles.' },
  ruWing57: { cat: 'wings', name: 'Sugoi-57 Wing', w: 0.36, h: 7.4, mass: 3.0, fuel: 1.0, shape: 'wing',
    wing: { vortex: 4.5, aileron: 0.15, area: 74, span: 14.1, sweep: 0.6, taper: 0.8, slope: 3.0, stall: 0.45, mcrit: 0.95, wave: 0.5, load: 2.3, dihedral: 0, flaps: true, vne: 472, mmax: 2.6,
      plan: [[0, 3.7, -3.7], [0.17, 3.7, -3.55], [0.369, 3.5, -3.35], [1, -1.44, -2.74]] },
    breakSpeed: 14, tier: 4, cost: 7500, desc: 'A big 48° swept stealth wing with flaps, 14.1 m across. Put the LEVCONs ahead of its roots.' },

  // the MyG-21 (after the MiG-21 Fishbed)
  ruGearNose: { cat: 'airGear', name: 'Short Nose Gear', w: 0.78, h: 0.8, mass: 0.1, shape: 'gear', wheel: { r: 0.27, drive: false, brake: true, track: 0, retract: true }, breakSpeed: 8,
    tier: 2, cost: 900, desc: 'A short single-wheel nose leg for a small fighter. Folds away (G).' },
  ruNose21: { cat: 'cabins', name: 'MyG-21 Shock-Cone Nose', w: 1.57, h: 5.1, depth: 1.24, mass: 1.3, control: 3, torque: 2200, crew: 1, radarFit: 'radarPulse', shape: 'ruLoft', ru: 'nose21',
    ruCone: 4.4, ruLip: 4.7, aero: true, sharp: true, breakSpeed: 12, maxTemp: 2400, tier: 2, cost: 5900,
    loft: ruG(-0.165, 9.4, { s: [[9.4, -0.62, 0.62, 0.62, 0], [11.0, -0.62, 0.62, 0.62, 0], [12.6, -0.59, 0.59, 0.59, 0], [13.6, -0.53, 0.53, 0.53, 0], [14.1, -0.48, 0.48, 0.48, 0]], open: true },
      { s: [[13.8, -0.31, 0.31, 0.31, 0], [14.15, -0.25, 0.25, 0.25, 0], [14.5, -0.01, 0.01, 0, 0]] },
      { s: [[9.4, -0.92, -0.3, 0.28, -0.55], [9.95, -0.93, -0.3, 0.3, -0.55]] }),
    glass: ruG(-0.165, 9.4, { s: [[9.95, -0.93, -0.55, 0.3, -0.6], [10.4, -0.99, -0.52, 0.36, -0.57], [11.0, -1.0, -0.5, 0.37, -0.55], [11.5, -0.92, -0.52, 0.33, -0.57],
      [11.85, -0.72, -0.56, 0.2, -0.6], [12.0, -0.63, -0.59, 0.05, -0.61]], n: 2, nb: 6, frames: [0.62] }),
    desc: 'A round nose that is all intake, with a shock cone in its mouth and a small bubble canopy behind. A long pitot boom on top. Room inside for a radar set (Radar tab).' },
  ruBody21: { cat: 'air', name: 'MyG-21 Fuselage', w: 1.57, h: 6.2, depth: 1.24, mass: 1.6, fuel: 2, shape: 'ruLoft', ru: 'body', ruLines: [0.8, 2.4, 4.0, 5.4], tier: 2, cost: 3500,
    loft: ruG(-0.165, 3.2, { s: [[3.2, -0.6, 0.6, 0.6, 0], [5.0, -0.61, 0.62, 0.62, 0.005], [9.4, -0.62, 0.62, 0.62, 0]] },
      { s: [[4.4, -0.6, -0.3, 0.1, -0.45], [5.4, -0.8, -0.3, 0.2, -0.5], [8.0, -0.9, -0.3, 0.26, -0.55], [9.4, -0.92, -0.3, 0.28, -0.55]] }),
    desc: 'A slim round fuselage full of fuel, with the dorsal spine running back from the canopy to the fin.' },
  ruR25: { glowAft: 7, glowK: 0.2, cat: 'airEng', name: 'MyG-21 Afterburning Turbojet', w: 1.2, h: 3.2, depth: 1.2, mass: 1.25, thrust: 103, ispSL: 4000, ispVac: 4000, gimbal: 0.02, air: { kind: 'jet', vmax: 800, ab: 1.73 },
    shape: 'jet', body3d: 'ruLoft', ru: 'jet', ruJet: { petal: 1.0, exit: 0.4, paint: true }, plume: 'jet', maxTemp: 2300, tier: 2, cost: 14500,
    loft: ruG(0, 0, { s: [[1.0, -0.52, 0.52, 0.52], [3.2, -0.6, 0.6, 0.6]] }, { s: [[0, -0.45, 0.45, 0.45], [1.0, -0.5, 0.5, 0.5]], mat: 'steelDark' }),
    desc: 'The rear fuselage of a small fighter with its afterburning turbojet and nozzle: thirsty, loud and fast. Afterburner above 90% throttle.' },
  ruWing21: { cat: 'wings', name: 'MyG-21 Delta Wing', w: 0.25, h: 6.1, mass: 0.9, fuel: 0.3, shape: 'wing',
    wing: { vortex: 2.5, area: 23, span: 7.15, sweep: 0.8, taper: 0.9, slope: 2.6, stall: 0.5, mcrit: 0.95, wave: 0.45, load: 2.25, dihedral: 0, flaps: true, vne: 472,
      plan: [[0, 3.05, -3.05], [0.173, 2.1, -3.05], [1, -2.45, -3.05]] },
    breakSpeed: 14, tier: 2, cost: 3800, desc: 'A small, thin 57° delta with clipped tips, 7.2 m across: little drag at Mach 2, but it needs speed to lift.' },
  ruTail21: { cat: 'wings', name: 'MyG-21 Stabilator', w: 0.12, h: 1.9, mass: 0.12, shape: 'elevator',
    wing: { area: 4.5, span: 3.6, sweep: 0.96, taper: 0.6, mcrit: 0.95, wave: 0.5, control: 0.35 }, breakSpeed: 14, tier: 2, cost: 1000,
    desc: 'A small swept all-moving tailplane, low on the tail behind a delta.' },
  ruFin21: { cat: 'wings', name: 'MyG-21 Fin', w: 2.2, h: 4.1, depth: 0.16, mass: 0.15, shape: 'vtail', body3d: 'ruFin', ru: 'fin',
    ruFin: { rte: 0.024, tle: 0.27, tte: 0, cant: 0, star: 0.12 }, tier: 2, cost: 600, desc: 'A big fin swept back at 60°, with a rudder. Stand it on the spine at the tail.' },
  ruAAM21: { cat: 'weapons', name: 'Early Heat Seekers', w: 0.4, h: 2.8, mass: 0.04, shape: 'missile', twinZ: 2.3, pod: true, aero: true, tier: 2, cost: 6000,
    weapon: { kind: 'missile', seek: 'air', label: 'RV-13', ammo: 2, range: 4000, cone: 0.3, accel: 230, burn: 2.5, vmax: 800, turn: 24, dmg: 380, blast: 14, each: 75, life: 16 },
    desc: 'A pair of first-generation heat seekers for a small wing: they lock on to a hot engine from 4 km, best from behind, and turn less hard than the newer ones. Flares fool them easily.' },
  ruVentral21: { cat: 'wings', name: 'MyG-21 Ventral Fin', w: 0.3, h: 1.7, depth: 0.1, mass: 0.03, shape: 'vtail', body3d: 'ruFin', ru: 'fin',
    ruFin: { rte: 0.1, tle: 0.45, tte: 0, cant: 0 }, tier: 2, cost: 300, desc: 'A little fin under the tail, for steadiness at Mach 2.' },

  // ---- US 3rd- and 4th-generation look-alikes (FS-4, FS-16, FS-15): lofted bodies, see us4Rows at the end of this file
  // shared by the FS look-alikes: single-wheel gear legs and the 20 mm cannon
  us4LegS: { flush: true, cat: 'airGear', name: 'Short Gear Leg', w: 0.75, h: 0.7, mass: 0.1, shape: 'gear', wheel: { r: 0.3, drive: false, brake: true, track: 0, retract: true }, breakSpeed: 8, tier: 2, cost: 700,
    desc: 'A single small wheel on a short leg that folds away (G): the nose gear of a low-slung fighter.' },
  us4LegM: { flush: true, cat: 'airGear', name: 'Gear Leg', w: 1.3, h: 0.9, mass: 0.22, shape: 'gear', wheel: { r: 0.42, drive: false, brake: true, track: 0, retract: true }, breakSpeed: 8, tier: 2, cost: 900,
    desc: 'A single wheel on a leg that folds away (G). Use a pair, one each side, for a fighter\'s main gear.' },
  us4LegL: { flush: true, cat: 'airGear', name: 'Long Gear Leg', w: 1.75, h: 0.9, mass: 0.28, shape: 'gear', wheel: { r: 0.42, drive: false, brake: true, track: 0, retract: true }, breakSpeed: 8, tier: 2, cost: 1100,
    desc: 'A single wheel on a long leg that folds away (G): a tall fighter\'s nose gear, or one under each wing for a wide stance.' },
  us4Vulcan: { flush: true, cat: 'weapons', name: '20 mm Rotary Cannon', w: 0.32, h: 1.8, mass: 0.12, shape: 'gun', barrels: 6, calibre: 20, tier: 3, cost: 7000, weapon: { kind: 'gun', ammo: 510, rate: 50, speed: 1030, dmg: 11, spread: 0.005, each: 0.25 },
    desc: 'Six spinning 20 mm barrels: a short, savage burst for dogfights. Tuck it inside the fuselage with just the muzzle at a gun port.' },
  // FS-4 (3rd generation, after the F-4 Phantom II)
  us4f4Nose: { cat: 'cabins', name: 'FS-4 Twin-Seat Nose', w: 2.18, h: 8.6, depth: 1.46, fill: 0.72, mass: 2.3, control: 3, torque: 4000, crew: 2, radarFit: 'radarPulse', aero: true, sharp: true, breakSpeed: 12, maxTemp: 2400, tier: 2, cost: 3500, shape: 'us4body',
    body: { tubes: [
      { st: [[-4.3, -0.71, 0.37, 1.09, 0.73, 2.6, 3.2], [-3.3, -0.63, 0.35, 1.07, 0.7, 2.6, 3], [-2.1, -0.53, 0.33, 1.03, 0.68, 2.5, 2.8], [-0.9, -0.47, 0.32, 0.97, 0.66, 2.4, 2.6], [0.1, -0.43, 0.31, 0.91, 0.63, 2.3, 2.4], [1.3, -0.35, 0.31, 0.82, 0.57, 2.2, 2.2], [2.3, -0.25, 0.32, 0.73, 0.48, 2, 2], [3.4, -0.07, 0.33, 0.59, 0.31, 2, 2], [4.3, 0.31, 0.33, 0.35, 0, 2, 2]] },
      { st: [[-4.3, -0.83, -0.71, -0.55, 0.3, 2], [-3.7, -0.99, -0.73, -0.47, 0.4, 2], [-2.9, -1.09, -0.75, -0.47, 0.46, 2], [-2.1, -1.09, -0.75, -0.47, 0.47, 2], [-1.3, -1.03, -0.73, -0.47, 0.46, 2], [-0.6, -0.95, -0.68, -0.47, 0.42, 2], [-0.1, -0.65, -0.53, -0.45, 0.28, 2], [0.2, -0.43, -0.43, -0.41, 0.05, 2]], kind: 'glass', front: 'open', back: 'open' }],
      seats: [[-0.85, -0.95], [-0.91, -2.6]],
      frames: [-0.18, -1.6, -1.8, -3.65],
      deco: [['tone', 2.3, '#2c3034'], ['line', -0.47, -0.9, 0.97, -0.9], ['line', -0.63, -3.3, 1.07, -3.3]] },
    desc: 'A long drooping radome and two seats in a row under a framed canopy, pilot in front and radar operator behind. The Side Intakes go either side of its back end. Room inside for a radar set (Radar tab).' },
  us4f4Body: { cat: 'air', name: 'FS-4 Centre Fuselage', w: 1.98, h: 5.1, depth: 1.48, fill: 0.82, mass: 2.2, fuel: 3.2, tier: 2, cost: 2800, shape: 'us4body',
    body: { tubes: [
      { st: [[-2.55, -0.77, 0.21, 0.99, 0.74, 3, 3.5], [-1.05, -0.79, 0.21, 0.99, 0.74, 3, 3.5], [0.45, -0.81, 0.21, 0.97, 0.74, 3, 3.4], [2.55, -0.87, 0.21, 0.93, 0.73, 2.6, 3.2]] },
      { st: [[-2.25, -0.77, -0.75, -0.64, 0.04, 2], [-0.55, -0.87, -0.77, -0.64, 0.26, 2], [1.15, -0.94, -0.81, -0.64, 0.3, 2], [2.55, -0.99, -0.86, -0.69, 0.3, 2]], back: 'open', hide: true }],
      deco: [['line', -0.79, -0.05, 0.99, -0.05], ['line', -0.84, 1.75, 0.95, 1.75]] },
    desc: 'The middle of a heavy twin-jet fighter: the spine behind the canopy, a big fuel tank and wells for radar missiles underneath. The wing goes through it, low.' },
  us4f4Intakes: { cat: 'air', name: 'FS-4 Side Intakes', w: 1.76, h: 7.8, depth: 0.85, fill: 0.81, mass: 1.4, twinZ: 1.12, twinMirror: true, tier: 2, cost: 2000, shape: 'us4body',
    body: { tubes: [
      { st: [[-3.9, -0.88, 0.1, 0.88, 0.38, 3.5], [-1.9, -0.8, 0.1, 0.86, 0.38, 4], [0.1, -0.7, 0.08, 0.84, 0.38, 4.5], [1.6, -0.62, 0.06, 0.8, 0.38, 5], [2.8, -0.58, 0.06, 0.78, 0.38, 5]], front: 'intake' }],
      plates: [[-0.66, 0.84, 2.3, 3.9, -0.4, 0.05]],
      deco: [['line', -0.6, 2.2, 0.8, 2.2], ['line', -0.8, -1.8, 0.86, -1.8]] },
    desc: 'A pair of tall intakes with splitter plates standing off the fuselage ahead of them, and the ducts behind. Put them either side of the centre fuselage, flush.' },
  us4f4Engines: { glowAft: 7, glowK: 0.2, cat: 'airEng', name: 'FS-4 Twin Turbojets', w: 1.76, h: 5.5, depth: 3, fill: 0.91, mass: 4.5, thrust: 211, ispSL: 4200, ispVac: 4200, gimbal: 0.02, air: { kind: 'jet', vmax: 800, ab: 1.6 }, plume: 'jet', maxTemp: 2300, tier: 2, cost: 17000, shape: 'us4body',
    body: { tubes: [
      { st: [[0.25, -0.21, 0.25, 0.71, 0.46, 2], [1.45, -0.42, 0.18, 0.8, 0.56, 2.4], [2.75, -0.62, 0.1, 0.88, 0.62, 3]], z: [-0.62, 0.62], back: 'open', hide: true },
      { st: [[-2.75, -0.5, -0.36, -0.24, 0.1, 2], [-1.95, -0.6, -0.4, -0.16, 0.3, 2.5], [-0.75, -0.7, -0.36, -0.04, 0.46, 3], [0.45, -0.78, -0.24, 0.24, 0.66, 3], [1.65, -0.84, -0.04, 0.62, 1.1, 3.4], [2.75, -0.88, 0.1, 0.88, 1.5, 3.6]] }],
      noz: [{ x: 0.25, y0: 0.65, y1: 0.1, r0: 0.52, r1: 0.44, z: [-0.62, 0.62] }],
      deco: [['line', -0.8, 1.25, 0.7, 1.25]] },
    desc: 'The back of a 1960s twin-jet fighter: two thirsty afterburning turbojets low down, their nozzles tucked under the tail boom that carries the fin and stabilator. Mach 2 and more up high.' },
  us4f4Wing: { cat: 'wings', name: 'FS-4 Dog-Tooth Wing', w: 0.4, h: 6.6, mass: 2.6, fuel: 0.6, shape: 'wing', wing: { vortex: 2.5, area: 49.2, span: 11.7, sweep: 0.773, taper: 0.77, flaps: true, stall: 0.36, mcrit: 0.85, wave: 0.5, cd0: 0.01, load: 2.15, dihedral: 0.08, vne: 444, mmax: 2.6, crank: { at: 0.64, d0: 0, d1: 0.21, tooth: 0.12 } }, breakSpeed: 14, tier: 2, cost: 4000,
    desc: 'A swept wing whose outer panels tilt up 12° beyond a dog-tooth notch in the leading edge: the FS-4\'s trademark, added to cure a wobble. Mount it low through the fuselage.' },
  us4f4Stab: { cat: 'wings', name: 'Anhedral Stabilator', w: 0.2, h: 2.6, mass: 0.4, shape: 'elevator', wing: { area: 9.3, span: 5.4, sweep: 0.666, taper: 0.615, dihedral: -0.4, control: 0.35 }, breakSpeed: 14, tier: 2, cost: 1200,
    desc: 'An all-moving tailplane that droops 23° (anhedral), so it stays out of the wing\'s wake at high angles. Mount it on the tail boom.' },
  us4f4Fin: { cat: 'wings', name: 'FS-4 Tail Fin', w: 2.17, h: 5.05, mass: 0.3, shape: 'vtail', vtail: { tle: 0.29, tte: 0.08 }, tier: 2, cost: 900,
    desc: 'A long, steeply swept fin with a rudder, running from the spine to the end of the tail boom.' },
  us4f4Gun: { flush: true, cat: 'weapons', name: 'FS-4 Chin Gun', w: 0.64, h: 3.25, depth: 0.44, fill: 0.66, mass: 0.25, tier: 2, cost: 4500, weapon: { kind: 'gun', ammo: 640, rate: 50, speed: 1030, dmg: 11, spread: 0.005, each: 0.25 }, shape: 'us4body',
    body: { tubes: [
      { st: [[-1.625, -0.2, 0, 0.06, 0.04, 2], [-1.125, -0.2, 0.1, 0.26, 0.19, 2], [-0.075, -0.22, 0.11, 0.32, 0.22, 2], [0.925, -0.28, 0.07, 0.26, 0.19, 2], [1.625, -0.32, 0.03, 0.16, 0.13, 2]], front: 'intake' }] },
    desc: 'A 20 mm rotary cannon in a long fairing under the nose, the muzzle near the radome. Fit it under a fighter nose.' },
  // FS-16 (4th generation, after the F-16)
  us4f16Nose: { cat: 'cabins', name: 'FS-16 Bubble Canopy Nose', w: 1.86, h: 6.5, depth: 1.36, fill: 0.56, mass: 1.5, control: 3, torque: 3000, crew: 1, radarFit: 'radarPD', aero: true, sharp: true, breakSpeed: 12, maxTemp: 2400, tier: 3, cost: 1300, shape: 'us4body',
    body: { tubes: [
      { st: [[-3.25, -0.27, 0.48, 0.93, 0.68, 2.6, 3.6], [-2.25, -0.23, 0.46, 0.93, 0.64, 2.6, 3.4], [-1.25, -0.2, 0.45, 0.93, 0.61, 2.6, 3.2], [-0.25, -0.19, 0.43, 0.93, 0.57, 2.6, 3], [0.35, -0.17, 0.41, 0.9, 0.53, 2.4, 2.8], [1.05, -0.1, 0.37, 0.81, 0.45, 2.2, 2.4], [1.75, 0.02, 0.33, 0.65, 0.31, 2, 2], [2.35, 0.17, 0.31, 0.47, 0.16, 2, 2], [2.75, 0.3, 0.3, 0.3, 0, 2, 2]] },
      { st: [[-3.25, -0.61, -0.43, -0.12, 0.3, 2], [-2.85, -0.75, -0.43, -0.09, 0.37, 2], [-2.35, -0.87, -0.43, -0.09, 0.41, 2], [-1.75, -0.93, -0.44, -0.09, 0.43, 2], [-1.15, -0.9, -0.43, -0.09, 0.42, 2], [-0.55, -0.74, -0.37, -0.09, 0.38, 2], [-0.05, -0.45, -0.25, -0.09, 0.28, 2], [0.3, -0.19, -0.17, -0.12, 0.06, 2]], kind: 'glass', front: 'open', back: 'open' }],
      seats: [[-0.59, -1.65]],
      probe: [0.3, 2.75, 3.25, 0.03],
      deco: [['tone', 1.05, -0.1], ['line', -0.17, 0.35, 0.9, 0.35], ['line', -0.27, -2.65, 0.93, -2.65]] },
    desc: 'Pointed radome, chined nose and a frameless bubble canopy: the pilot sits high with a view all round. Hang the Chin Intake under it. Room inside for a radar set (Radar tab).' },
  us4f16Body: { cat: 'air', name: 'FS-16 Blended Fuselage', w: 1.63, h: 5.6, depth: 1.64, fill: 0.74, mass: 2.3, fuel: 2.6, tier: 3, cost: 2700, shape: 'us4body',
    body: { tubes: [
      { st: [[-2.8, -0.525, 0.275, 0.815, 0.78, 2.4, 3], [-2.2, -0.545, 0.295, 0.815, 0.8, 2.4, 3], [-1.2, -0.565, 0.315, 0.815, 0.82, 2.4, 3.2], [-0.2, -0.585, 0.315, 0.795, 0.82, 2.4, 3.4], [0.8, -0.585, 0.315, 0.765, 0.8, 2.4, 3.6], [1.8, -0.545, 0.295, 0.735, 0.75, 2.5, 3.6], [2.8, -0.485, 0.265, 0.715, 0.68, 2.6, 3.6]] },
      { st: [[-2.6, -0.525, -0.505, -0.385, 0.02, 2], [-2, -0.585, -0.485, -0.335, 0.16, 2], [-1.2, -0.625, -0.485, -0.335, 0.2, 2], [0.3, -0.685, -0.525, -0.335, 0.24, 2], [1.8, -0.755, -0.585, -0.335, 0.28, 2], [2.8, -0.815, -0.625, -0.335, 0.3, 2]], back: 'open', hide: true }],
      deco: [['line', -0.685, 0.3, 0.795, 0.3], ['line', -0.585, -1.8, 0.815, -1.8]] },
    desc: 'The wide, flat middle of a blended-body fighter, with the dorsal spine on top and fuel inside. The wing goes through it.' },
  us4f16Intake: { cat: 'air', name: 'FS-16 Chin Intake', w: 0.64, h: 4.2, depth: 1.32, fill: 0.73, mass: 0.4, tier: 3, cost: 1200, shape: 'us4body',
    body: { tubes: [
      { st: [[-2.1, -0.47, -0.37, -0.3, 0.66, 3], [-1.6, -0.47, -0.24, -0.02, 0.62, 3], [-0.9, -0.5, -0.14, 0.18, 0.58, 3], [-0.1, -0.52, -0.09, 0.28, 0.54, 3, 3.2], [0.9, -0.54, -0.08, 0.32, 0.51, 3, 3.2], [1.7, -0.54, -0.08, 0.32, 0.49, 3], [2.1, -0.54, -0.08, 0.3, 0.47, 3]], front: 'intake', rake: -0.25 }] },
    desc: 'The single gaping intake that hangs under the cockpit and feeds the engine. Put it under the nose and the fuselage; the nose gear folds into it.' },
  us4f16Engine: { glowAft: 7, glowK: 0.2, cat: 'airEng', name: 'FS-16 Afterburning Turbofan', w: 1.34, h: 3.4, depth: 2.04, fill: 0.66, mass: 2.3, thrust: 128, ispSL: 5200, ispVac: 5200, gimbal: 0.02, air: { kind: 'jet', vmax: 750, ab: 1.7 }, plume: 'jet', maxTemp: 2200, tier: 3, cost: 17500, shape: 'us4body',
    body: { tubes: [
      { st: [[-0.6, -0.51, 0.07, 0.65, 0.58, 2, 2], [0.1, -0.57, 0.09, 0.67, 0.66, 2.2, 2.6], [0.9, -0.63, 0.11, 0.67, 0.74, 2.3, 2.8], [1.7, -0.67, 0.13, 0.67, 0.78, 2.4, 3]] },
      { st: [[-1.45, 0.02, 0.12, 0.21, 0.12, 2.5], [-1.1, -0.03, 0.12, 0.27, 0.22, 3], [-0.1, -0.05, 0.12, 0.31, 0.3, 3], [0.9, -0.03, 0.12, 0.31, 0.28, 3], [1.6, 0.02, 0.12, 0.25, 0.1, 3]], z: [-0.72, 0.72], hide: true }],
      noz: [{ x: 0.07, y0: -0.55, y1: -1.7, r0: 0.59, r1: 0.47 }],
      deco: [['line', -0.63, 0.9, 0.67, 0.9]] },
    desc: 'The tail of a single-engine fighter: one big afterburning turbofan, the petal nozzle and the fairings the tailplanes hinge on. Afterburner above 90% throttle: Mach 2 up high.' },
  us4f16Wing: { cat: 'wings', name: 'FS-16 Cropped Delta Wing', w: 0.22, h: 4.8, mass: 1.3, fuel: 0.6, shape: 'wing', wing: { vortex: 4.5, area: 27.9, span: 9.45, sweep: 0.532, taper: 0.773, flaps: true, stall: 0.4, mcrit: 0.9, wave: 0.6, load: 2.72, dihedral: 0, vne: 450, mmax: 2.4 }, breakSpeed: 14, tier: 3, cost: 4500,
    desc: 'A small, thin cropped delta with flaperons and a straight trailing edge: agile and quick, good for 9 g. Put it through the fuselage at the waist.' },
  us4f16Lerx: { cat: 'wings', name: 'FS-16 Strakes (LERX)', w: 0.1, h: 5.84, mass: 0.12, shape: 'wing', wing: { area: 2.6, span: 2.3, sweep: 1.355, taper: 0.993, slope: 1.6, stall: 0.9, mcrit: 0.95, wave: 0.4, load: 2, vne: 556 }, breakSpeed: 14, tier: 3, cost: 1200,
    desc: 'The long blended strakes from the cockpit to the wing root: they keep the wing flying at angles that would stall it. Line their tips up with the wing\'s leading edge.' },
  us4f16Fin: { cat: 'wings', name: 'FS-16 Tail Fin', w: 2.6, h: 3.9, mass: 0.2, shape: 'vtail', vtail: { tle: 0.32, tte: 0.03 }, tier: 3, cost: 1000,
    desc: 'A single tall, swept fin with a rudder. Mount it on the spine over the engine.' },
  us4f16Stab: { cat: 'wings', name: 'FS-16 Stabilators', w: 0.16, h: 2.64, mass: 0.25, shape: 'elevator', wing: { area: 5.9, span: 5.6, sweep: 0.596, taper: 0.68, dihedral: -0.175, control: 0.35 }, breakSpeed: 14, tier: 3, cost: 1500,
    desc: 'All-moving swept tailplanes, drooping a little (anhedral). They pitch the plane and help it roll. Mount them on the tail fairings.' },
  us4f16Ventral: { cat: 'wings', name: 'Ventral Fins', w: 0.6, h: 1.4, mass: 0.04, shape: 'vtail', twinZ: 0.62, twinMirror: true, vtail: { tle: 0.45, tte: 0, cant: 0.26 }, tier: 3, cost: 400,
    desc: 'A pair of small fins under the tail, splayed outwards: they keep the nose straight at high angles of attack.' },
  // FS-15 (4th generation, after the F-15)
  us4f15Nose: { cat: 'cabins', name: 'FS-15 Nose', w: 2.3, h: 7.8, depth: 1.42, fill: 0.65, mass: 2, control: 3, torque: 4000, crew: 1, radarFit: 'radarPD', aero: true, sharp: true, breakSpeed: 12, maxTemp: 2400, tier: 3, cost: 4500, shape: 'us4body',
    body: { tubes: [
      { st: [[-3.9, -0.57, 0.45, 1.15, 0.71, 2.6, 3], [-3.1, -0.53, 0.43, 1.11, 0.7, 2.6, 3], [-2.1, -0.45, 0.4, 1.05, 0.68, 2.6, 2.8], [-0.9, -0.39, 0.37, 1.01, 0.67, 2.5, 2.6], [0.3, -0.37, 0.35, 0.99, 0.66, 2.4, 2.4], [1.3, -0.32, 0.33, 0.93, 0.62, 2.2, 2.2], [2.3, -0.19, 0.31, 0.79, 0.49, 2, 2], [3.2, 0.02, 0.29, 0.57, 0.28, 2, 2], [3.9, 0.27, 0.27, 0.27, 0, 2, 2]] },
      { st: [[-3.9, -0.77, -0.6, -0.37, 0.38, 2], [-3.3, -0.95, -0.63, -0.33, 0.46, 2], [-2.5, -1.1, -0.65, -0.31, 0.5, 2], [-1.7, -1.15, -0.65, -0.31, 0.5, 2], [-0.9, -1.07, -0.63, -0.31, 0.47, 2], [-0.2, -0.77, -0.53, -0.31, 0.38, 2], [0.4, -0.39, -0.37, -0.31, 0.08, 2]], kind: 'glass', front: 'open', back: 'open' }],
      seats: [[-0.85, -1.5]],
      frames: [-0.35],
      deco: [['tone', 1.3, -0.1], ['line', -0.32, 1.3, 0.93, 1.3], ['line', -0.5, -3.2, 1.11, -3.2]] },
    desc: 'A big radome and a tall bubble canopy, the pilot sitting high above the box intakes. Put the FS-15 Box Intakes either side of its back end. Room inside for a radar set (Radar tab).' },
  us4f15Body: { cat: 'air', name: 'FS-15 Centre Fuselage', w: 1.97, h: 7.6, depth: 1.42, fill: 0.82, mass: 2.6, fuel: 4.4, tier: 3, cost: 4000, shape: 'us4body',
    body: { tubes: [
      { st: [[-3.8, -0.785, 0.255, 0.985, 0.71, 3, 3.5], [-1.8, -0.785, 0.255, 0.985, 0.71, 3, 3.5], [0.2, -0.795, 0.255, 0.985, 0.71, 3, 3.5], [2.2, -0.795, 0.245, 0.965, 0.71, 2.8, 3.2], [3.8, -0.785, 0.235, 0.935, 0.71, 2.6, 3]] },
      { st: [[-0.4, -0.785, -0.765, -0.665, 0.04, 2], [1.2, -0.865, -0.785, -0.665, 0.3, 2], [2.7, -0.935, -0.815, -0.665, 0.36, 2], [3.8, -0.985, -0.815, -0.665, 0.38, 2]], back: 'open', hide: true }],
      deco: [['line', -0.795, 0.2, 0.985, 0.2], ['line', -0.785, -2.2, 0.985, -2.2]] },
    desc: 'The middle of a twin-engine fighter: a flat deck between the intake ducts, a big fuel tank, the dorsal spine behind the canopy. The wing goes through it.' },
  us4f15Intakes: { cat: 'air', name: 'FS-15 Box Intakes', w: 1.8, h: 9.8, depth: 1.1, fill: 0.94, mass: 1.6, twinZ: 1.27, tier: 3, cost: 2500, shape: 'us4body',
    body: { tubes: [
      { st: [[-4.9, -0.9, 0.02, 0.82, 0.55, 3.5, 3.5], [-2.9, -0.9, 0.02, 0.87, 0.55, 4, 4], [-0.9, -0.88, 0.02, 0.9, 0.55, 5, 5], [1.1, -0.73, 0.07, 0.9, 0.55, 6, 6], [3.1, -0.53, 0.17, 0.9, 0.55, 6, 6], [4.9, -0.43, 0.22, 0.9, 0.55, 6, 6]], front: 'intake', rake: 0.45 }],
      deco: [['line', -0.48, 3.7, 0.9, 3.3], ['line', -0.88, -1.9, 0.9, -1.9]] },
    desc: 'A pair of big square intakes with raked mouths, standing just clear of the cockpit, and the ducts behind them. Put them either side of the centre fuselage, flush.' },
  us4f15Engines: { glowAft: 7, glowK: 0.2, cat: 'airEng', name: 'FS-15 Twin Turbofans', w: 1.77, h: 4, depth: 3.7, fill: 0.95, mass: 4, thrust: 255, ispSL: 5000, ispVac: 5000, gimbal: 0.02, air: { kind: 'jet', vmax: 800, ab: 1.7 }, plume: 'jet', maxTemp: 2300, tier: 4, cost: 25000, shape: 'us4body',
    body: { tubes: [
      { st: [[-1.1, -0.585, 0.035, 0.655, 0.62, 2], [0, -0.665, 0.035, 0.755, 0.66, 2.2], [1, -0.765, 0.055, 0.835, 0.68, 2.6], [2, -0.885, 0.085, 0.885, 0.71, 3]], z: [-0.66, 0.66], back: 'open' },
      { st: [[-1.7, -0.585, -0.405, -0.205, 0.16, 3], [-0.8, -0.665, -0.385, -0.045, 0.24, 3.5], [0.5, -0.765, -0.325, 0.335, 0.3, 4], [2, -0.885, 0.035, 0.835, 0.3, 4]], z: [-1.55, 1.55], hide: true },
      { st: [[-0.4, -0.585, -0.415, -0.265, 0.15, 2.5], [0.8, -0.785, -0.265, 0.235, 0.5, 3], [2, -0.885, 0.155, 0.885, 0.71, 3, 3.5]], hide: true }],
      noz: [{ x: 0.035, y0: -1.05, y1: -2, r0: 0.64, r1: 0.52, z: [-0.66, 0.66] }],
      deco: [['line', -0.765, 0.6, 0.755, 0.6]] },
    desc: 'The back end of a twin-engine fighter: two afterburning turbofans side by side and the tail booms that carry its fins and stabilators. Afterburner above 90% throttle: Mach 2.5 up high.' },
  us4f15Wing: { cat: 'wings', name: 'FS-15 Wing', w: 0.38, h: 6.9, mass: 2.5, fuel: 0.8, shape: 'wing', wing: { vortex: 3.5, area: 56.5, span: 13.05, sweep: 0.674, taper: 0.75, flaps: true, stall: 0.36, mcrit: 0.9, wave: 0.4, cd0: 0.009, load: 2.36, dihedral: 0, vne: 450, mmax: 2.85 }, breakSpeed: 14, tier: 3, cost: 5500,
    desc: 'A big swept wing with cropped tips: huge area for its weight, so it turns hard and climbs like a rocket. Mount it high, through the top of the intake ducts.' },
  us4f15Tails: { cat: 'wings', name: 'FS-15 Twin Tails', w: 2.9, h: 3.9, mass: 0.5, shape: 'vtail', twinZ: 1.55, vtail: { tle: 0.45, tte: 0 }, tier: 3, cost: 1200,
    desc: 'A pair of tall upright fins with rudders, one on each tail boom.' },
  us4f15Stab: { cat: 'wings', name: 'FS-15 Stabilators', w: 0.2, h: 4.03, mass: 0.45, shape: 'elevator', wing: { area: 10.4, span: 8.6, sweep: 0.793, taper: 0.752, control: 0.35 }, breakSpeed: 14, tier: 3, cost: 1800,
    desc: 'Big all-moving swept tailplanes that reach out behind the nozzles. Mount them on the tail booms.' },
  // ---- the ground update: armour (tanks, tank destroyers, SPAA, armoured cars, fighting vehicles, launchers). Built
  // like the car: +x forward, +y up, +z to the right; weapons fire along their own +y, so they go on at rot 3.
  // gv: a ground-update part (each opts in to what follows). family: its era group in the tray. place: where
  // quick-add puts it. outline: the side-view shape as fractions of w and h about the centre, counter-clockwise (2D
  // outline, clash shape, 3D extrude and the prism shells hit); a hull's edges run bottom, lower front, upper front,
  // top, rear. round: a part hit as an upright cylinder, its side tilted back by `slope`°. armour: nominal mm (and the
  // range the player may dial, min to max; none: fixed), each outline edge's share of it (edge), the sides' (z), steel
  // or composite (heat: its strength against shaped charges), missing plates (open) and a round part's share by
  // bearing (round: front, sides, rear, roof). hp: hit points. mods: what is built in (crew by role, ammunition,
  // fuel, troops), as spheres at fractions of w, h and depth from the centre. module: at 0 hp it breaks but stays.
  // inner: inside a hull or turret (hidden in flight). track, awheel, engine: the running gear and its power. ring:
  // a turret ring (°/s, the t it turns well, stab 2: held steady). aim: an aimed part (elevation and its own traverse
  // in °, their rates in °/s, the trunnion as a share of h from the breech, spread in mrad, stab 1 or 2, an arc of its
  // own in a hull with no turret). weapon.kind tgun: a main gun (reload s, ammo: rounds ready, shells: SHELLS keys);
  // agun: an aimed automatic gun; smoke: dischargers. Launchers are 'missile' or 'rocket' with def.aim (boost: launch
  // speed, coast 0: a hot launch, stow: reloads carried, heat: warhead mm, tandem, he: blast penetration mm).
  // Real vehicles appear in comments only.

  // hulls: the crew's home, the control part (a casemate's gun sits in its front plate)
  hullLight: { gv: true, family: 'WWII', place: 'hull', cat: 'hulls', name: 'Light Hull', w: 4.4, h: 1.1, depth: 1.8, mass: 4.0, control: 1, shape: 'thull', style: 'rivet',
    outline: [[-0.5, -0.5], [0.4125, -0.5], [0.5, -0.15], [0.2498, 0.5], [-0.5, 0.5]], // glacis 57°
    armour: { mm: 25, min: 10, max: 60, edge: [0.4, 0.8, 1, 0.4, 0.6], z: 0.6, mat: 'steel' }, hp: 900, breakSpeed: 15,
    mods: [{ k: 'crew', role: 'driver', at: [0.25, -0.05, -0.22], r: 0.38, hp: 100 }, { k: 'crew', role: 'radio', at: [0.25, -0.05, 0.22], r: 0.38, hp: 100 },
      { k: 'ammo', at: [-0.05, -0.2, 0.25], r: 0.3, hp: 100, rounds: 10, cook: 1 }, { k: 'fuel', at: [-0.2, -0.1, -0.25], r: 0.35, hp: 150 }],
    tier: 0, cost: 3000, desc: 'A small, quick hull for scouts and light tanks. Its thin sloped glacis turns rifle rounds; inside sit a driver, a radio operator, ten shells and fuel.' },
  hullMedium: { gv: true, family: 'WWII', place: 'hull', cat: 'hulls', name: 'Sloped Medium Hull', w: 5.6, h: 1.3, depth: 2.2, mass: 11, control: 1, shape: 'thull', style: 'welded',
    outline: [[-0.5, -0.5], [0.3922, -0.5], [0.5, -0.15], [0.2039, 0.5], [-0.5, 0.5]], // lower plate 53°, glacis 63° (TK-34 after the T-34)
    armour: { mm: 55, min: 15, max: 120, edge: [0.33, 1.1, 1, 0.37, 0.74], z: 0.727, mat: 'steel' }, hp: 1100, breakSpeed: 15, // (a 75 mm AP through the lower plate inside ~600 m, never the glacis)
    mods: [{ k: 'crew', role: 'driver', at: [0.28, -0.05, -0.22], r: 0.38, hp: 100 }, { k: 'crew', role: 'radio', at: [0.28, -0.05, 0.22], r: 0.38, hp: 100 },
      { k: 'ammo', at: [0, -0.25, 0], r: 0.4, hp: 100, rounds: 20, cook: 1 }, { k: 'fuel', at: [-0.1, 0, -0.35], r: 0.3, hp: 150 }, { k: 'fuel', at: [-0.1, 0, 0.35], r: 0.3, hp: 150 }],
    tier: 1, cost: 6500, desc: 'The classic sloped medium hull: its 55 mm glacis, laid back at 63°, stops shells twice that thick, and the plate below it is the weak spot. A driver, a radio operator, 20 shells and two fuel tanks inside.' },
  hullHeavy: { gv: true, family: 'WWII', place: 'hull', cat: 'hulls', name: 'Heavy Box Hull', w: 6.0, h: 1.6, depth: 2.6, mass: 24, control: 1, shape: 'thull', style: 'welded',
    outline: [[-0.5, -0.5], [0.4565, -0.5], [0.5, -0.15], [0.4694, 0.5], [-0.5, 0.5]], // nose plate 25°, front plate 10° (Tygr: the Tiger I)
    armour: { mm: 100, min: 40, max: 200, edge: [0.25, 1, 1, 0.25, 0.8], z: 0.8, mat: 'steel' }, hp: 1400, breakSpeed: 15,
    mods: [{ k: 'crew', role: 'driver', at: [0.3, 0, -0.22], r: 0.4, hp: 100 }, { k: 'crew', role: 'radio', at: [0.3, 0, 0.22], r: 0.4, hp: 100 },
      { k: 'ammo', at: [0.05, -0.2, -0.3], r: 0.4, hp: 100, rounds: 30, cook: 1 }, { k: 'ammo', at: [0.05, -0.2, 0.3], r: 0.35, hp: 100, rounds: 20, cook: 1 }],
    tier: 2, cost: 10000, desc: 'Thick flat plates instead of slopes: 100 mm almost upright in front, 80 mm on the sides. Angle it to the enemy and few guns get through.' },
  hullMBT: { gv: true, family: 'Modern', place: 'hull', cat: 'hulls', name: 'Main Battle Hull', w: 7.2, h: 1.4, depth: 2.5, mass: 24, control: 1, shape: 'thull', style: 'composite',
    outline: [[-0.5, -0.5], [0.5, -0.5], [0.2822, 0.2], [0.1725, 0.5], [-0.5, 0.5]], // lower plate 58°, upper glacis 62° (TK-72, MA-1: the T-72B, M1A1)
    armour: { mm: 350, min: 150, max: 600, edge: [0.06, 0.863, 0.4486, 0.06, 0.12], z: 0.2, mat: 'composite', heat: 1.6 }, hp: 1500, breakSpeed: 15,
    mods: [{ k: 'crew', role: 'driver', at: [0.3, -0.1, 0], r: 0.38, hp: 100 }, { k: 'ammo', at: [-0.05, -0.25, 0.3], r: 0.35, hp: 100, rounds: 16, cook: 1 },
      { k: 'fuel', at: [0.2, -0.2, -0.3], r: 0.35, hp: 150 }],
    tier: 3, cost: 17000, desc: 'A modern composite hull, extra strong against shaped charges: a thick lower front plate, and above it a thinner upper glacis that is its weak spot. The driver sits in the middle.' },
  hullIFV: { gv: true, family: 'Cold War', place: 'hull', cat: 'hulls', name: 'Troop Hull', w: 6.4, h: 1.7, depth: 2.4, mass: 10, control: 1, shape: 'thull', style: 'welded', amph: true,
    outline: [[-0.5, -0.5], [0.3734, -0.5], [0.5, -0.1], [0.224, 0.5], [-0.5, 0.5]], // lower plate 50°, glacis 60° (BMK-2: the BMP-2)
    armour: { mm: 30, min: 10, max: 60, edge: [0.33, 0.8, 1, 0.5, 0.5], z: 0.667, mat: 'steel' }, hp: 1000, breakSpeed: 15,
    mods: [{ k: 'crew', role: 'driver', at: [0.3, -0.1, -0.25], r: 0.38, hp: 100 }, { k: 'troops', at: [-0.25, 0, 0], r: 0.8, hp: 400, troops: 6 },
      { k: 'fuel', at: [0.05, -0.15, 0.3], r: 0.35, hp: 150 }],
    tier: 1, cost: 6000, desc: 'A lightly armoured hull with six troops in the back, who capture zones half as fast again while they live. It floats: drive into water and it swims.' },
  hullWheeled: { gv: true, family: 'Cold War', place: 'hull', cat: 'hulls', name: 'Wheeled Hull', w: 6.2, h: 1.5, depth: 2.5, mass: 7, control: 1, shape: 'thull', style: 'welded', amph: true,
    outline: [[-0.5, -0.5], [0.3114, -0.5], [0.5, -0.05], [0.1344, 0.5], [-0.5, 0.5]], // boat bow 60°, glacis 70°
    armour: { mm: 20, min: 8, max: 40, edge: [0.4, 1, 0.7, 0.5, 0.5], z: 0.6, mat: 'steel' }, hp: 900, breakSpeed: 15,
    mods: [{ k: 'crew', role: 'driver', at: [0.15, -0.05, -0.2], r: 0.38, hp: 100 }, { k: 'crew', role: 'commander', at: [0.05, 0.1, 0.2], r: 0.38, hp: 100 },
      { k: 'fuel', at: [-0.2, -0.1, 0], r: 0.4, hp: 150 }],
    tier: 1, cost: 4500, desc: 'A boat-shaped hull for armoured cars: put armoured wheels beside it, not tracks. Fast on roads and it swims, but its armour only stops rifle rounds.' },
  hullCasemate: { gv: true, family: 'WWII', place: 'hull', cat: 'hulls', name: 'Casemate Hull', w: 6.0, h: 2.0, depth: 2.5, mass: 22, control: 1, shape: 'thull', style: 'welded',
    outline: [[-0.5, -0.5], [0.4636, -0.5], [0.5, -0.2], [0.1668, 0.5], [-0.5, 0.5]], // nose 20°, front plate 55° (StuQ III: the StuG III)
    armour: { mm: 80, min: 30, max: 150, edge: [0.25, 1.12, 1, 0.25, 0.6], z: 0.6, mat: 'steel' }, hp: 1500, breakSpeed: 15,
    mods: [{ k: 'crew', role: 'driver', at: [0.15, -0.1, -0.25], r: 0.38, hp: 100 }, { k: 'crew', role: 'gunner', at: [0.05, 0.05, 0.2], r: 0.38, hp: 100 },
      { k: 'crew', role: 'loader', at: [-0.1, 0.05, -0.2], r: 0.38, hp: 100 }, { k: 'crew', role: 'commander', at: [-0.15, 0.15, 0.2], r: 0.38, hp: 100 },
      { k: 'ammo', at: [0, -0.3, 0.3], r: 0.35, hp: 100, rounds: 30, cook: 1 }, { k: 'ammo', at: [-0.05, -0.3, -0.3], r: 0.35, hp: 100, rounds: 20, cook: 1 }],
    tier: 2, cost: 11000, desc: 'A tall hull with the gun built into its front plate and no turret: low on cost, thick in front. The gun swings only a little, so turn the whole vehicle to aim.' },

  // turrets: rings turn what stands on them; turret shells seat the gun crew
  ringS: { gv: true, family: 'WWII', place: 'roof', cat: 'turrets', name: 'Small Turret Ring', w: 1.4, h: 0.2, depth: 1.4, mass: 0.3, shape: 'tring', module: 'ring',
    ring: { rate: 30, cap: 4, stab: 0 }, round: { slope: 0 }, armour: { mm: 30, mat: 'steel', round: { f: 1, s: 1, r: 1, t: 0.5 } }, hp: 300,
    tier: 0, cost: 1500, desc: 'A small turret ring: lay it flat on the hull roof and everything standing on it turns with your aim. Light turrets only: a heavy one turns it slowly.' },
  ringM: { gv: true, family: 'WWII', place: 'roof', cat: 'turrets', name: 'Turret Ring', w: 2.0, h: 0.2, depth: 2.0, mass: 0.6, shape: 'tring', module: 'ring',
    ring: { rate: 24, cap: 12, stab: 0 }, round: { slope: 0 }, armour: { mm: 35, mat: 'steel', round: { f: 1, s: 1, r: 1, t: 0.5 } }, hp: 350,
    tier: 0, cost: 2500, desc: 'A turret ring for medium turrets: it turns 24° a second with up to 12 t on it. Lay it flat on the hull roof.' },
  ringL: { gv: true, family: 'WWII', place: 'roof', cat: 'turrets', name: 'Heavy Turret Ring', w: 2.4, h: 0.22, depth: 2.4, mass: 1.0, shape: 'tring', module: 'ring',
    ring: { rate: 18, cap: 25, stab: 0 }, round: { slope: 0 }, armour: { mm: 45, mat: 'steel', round: { f: 1, s: 1, r: 1, t: 0.5 } }, hp: 400,
    tier: 2, cost: 3500, desc: 'A heavy turret ring that carries up to 25 t, if slowly. Lay it flat on the hull roof under a big turret.' },
  ringP: { gv: true, family: 'Cold War', place: 'roof', cat: 'turrets', name: 'Powered Ring', w: 2.2, h: 0.22, depth: 2.2, mass: 0.9, shape: 'tring', module: 'ring',
    ring: { rate: 40, cap: 20, stab: 2 }, round: { slope: 0 }, armour: { mm: 200, mat: 'steel', round: { f: 1, s: 1, r: 1, t: 0.5 } }, hp: 400, // (its armoured collar: the slot under a modern turret stops WWII shells, not darts)
    tier: 3, cost: 6000, desc: 'A powered, stabilised turret ring: it turns fast and keeps the turret pointing at the target while the hull turns and bumps beneath it.' },
  turretSmall: { gv: true, family: 'WWII', place: 'ring', cat: 'turrets', name: 'Small Turret', w: 1.8, h: 0.75, depth: 1.6, mass: 1.4, control: 1, shape: 'tturret', style: 'small',
    outline: [[-0.5, -0.5], [0.5, -0.5], [0.3057, 0.5], [-0.5, 0.5]], // front 25°
    armour: { mm: 30, min: 8, max: 80, edge: [0.5, 1, 0.33, 0.67], z: 0.67, mat: 'steel' }, hp: 600, breakSpeed: 15,
    mods: [{ k: 'crew', role: 'gunner', also: 'commander', at: [-0.05, -0.1, 0], r: 0.35, hp: 100 }, { k: 'ammo', at: [-0.36, -0.15, 0.2], r: 0.22, hp: 100, rounds: 20, cook: 1 }],
    tier: 0, cost: 2500, desc: 'A one-man turret for a light gun: its gunner commands and loads too, so reloads are slow. 20 rounds in its back. Sit it on a turret ring and put the gun in its front.' },
  turretCast: { gv: true, family: 'WWII', place: 'ring', cat: 'turrets', name: 'Cast Turret', w: 2.6, h: 0.95, depth: 2.6, mass: 6.5, control: 1, shape: 'tcast', style: 'cast',
    round: { slope: 25 }, armour: { mm: 90, min: 20, max: 160, mat: 'steel', round: { f: 1, s: 0.65, r: 0.55, t: 0.22 } }, hp: 900, breakSpeed: 15,
    mods: [{ k: 'crew', role: 'gunner', at: [0.15, -0.1, 0.25], r: 0.35, hp: 100 }, { k: 'crew', role: 'commander', at: [-0.2, 0.05, 0.25], r: 0.35, hp: 100 },
      { k: 'crew', role: 'loader', at: [0.05, -0.1, -0.25], r: 0.35, hp: 100 }, { k: 'ammo', at: [-0.32, -0.1, 0], r: 0.3, hp: 100, rounds: 16, cook: 1 }],
    tier: 1, cost: 6000, desc: 'A rounded cast turret whose curved front turns shells aside. It seats a gunner, a commander and a loader, with 16 shells in its back.' },
  turretBox: { gv: true, family: 'WWII', place: 'ring', cat: 'turrets', name: 'Box Turret', w: 2.9, h: 1.0, depth: 2.4, mass: 11, control: 1, shape: 'tturret', style: 'box',
    outline: [[-0.5, -0.5], [0.5, -0.5], [0.433, 0.5], [-0.5, 0.5]], // front 11°
    armour: { mm: 100, min: 40, max: 200, edge: [0.4, 1, 0.4, 0.8], z: 0.8, mat: 'steel' }, hp: 1100, breakSpeed: 15,
    mods: [{ k: 'crew', role: 'gunner', at: [0.15, -0.1, 0.25], r: 0.35, hp: 100 }, { k: 'crew', role: 'commander', at: [-0.25, 0.05, 0.25], r: 0.35, hp: 100 },
      { k: 'crew', role: 'loader', at: [0.05, -0.1, -0.25], r: 0.35, hp: 100 }, { k: 'ammo', at: [-0.38, -0.1, 0], r: 0.3, hp: 100, rounds: 12, cook: 1 }],
    tier: 2, cost: 7000, desc: 'A big turret of thick upright plates, with room for a gunner, a commander, a loader and 12 shells. Keep its face to the enemy.' },
  turretWedge: { gv: true, family: 'Modern', place: 'ring', cat: 'turrets', name: 'Wedge Turret', w: 3.8, h: 0.85, depth: 3.2, mass: 16, control: 1, shape: 'tturret', style: 'wedge',
    outline: [[-0.42, -0.5], [0.5, -0.5], [0.464, 0.1], [0.0431, 0.5], [-0.5, 0.5]], // face 15°, wedge roof 78°, the bustle overhanging behind
    armour: { mm: 500, min: 200, max: 800, edge: [0.1, 1, 0.3, 0.06, 0.08], z: 0.16, mat: 'composite', heat: 1.5 }, hp: 1300, breakSpeed: 15,
    mods: [{ k: 'crew', role: 'gunner', at: [0.1, -0.1, 0.22], r: 0.35, hp: 100 }, { k: 'crew', role: 'commander', at: [-0.08, 0.05, 0.22], r: 0.35, hp: 100 },
      { k: 'crew', role: 'loader', at: [0.05, -0.1, -0.22], r: 0.35, hp: 100 }, { k: 'ammo', at: [-0.36, 0, 0], r: 0.35, hp: 100, rounds: 34, cook: 1, blowout: true }],
    tier: 3, cost: 15000, desc: 'A modern turret with a wedge of composite armour in front and its 34 rounds in a bustle behind blow-out panels: hit there, the blast vents upwards and the crew lives.' },
  turretAuto: { gv: true, family: 'Cold War', place: 'ring', cat: 'turrets', name: 'Autoloader Turret', w: 3.0, h: 0.8, depth: 3.0, mass: 9, control: 1, shape: 'tcast', style: 'auto',
    round: { slope: 30 }, armour: { mm: 420, min: 150, max: 600, mat: 'composite', heat: 1.4, round: { f: 1, s: 0.5, r: 0.25, t: 0.07 } }, hp: 1200, breakSpeed: 15,
    mods: [{ k: 'crew', role: 'gunner', at: [0.1, 0, -0.25], r: 0.35, hp: 100 }, { k: 'crew', role: 'commander', at: [0, 0.05, 0.25], r: 0.35, hp: 100 },
      { k: 'ammo', at: [0, -0.45, 0], r: 0.5, hp: 40, rounds: 22, cook: 1.4, autoload: 7 }], // (the carousel, under the turret floor)
    tier: 3, cost: 13000, desc: 'A low, round turret with an autoloader carousel under it: no loader, a steady 7 s reload for big guns, but a hit in the carousel sets off its 22 rounds.' },
  turretOpen: { gv: true, family: 'WWII', place: 'ring', cat: 'turrets', name: 'Open-Top Turret', w: 2.4, h: 0.85, depth: 2.2, mass: 2.5, control: 1, shape: 'tturret', style: 'open',
    outline: [[-0.5, -0.5], [0.5, -0.5], [0.3349, 0.5], [-0.5, 0.5]], // front 25°, no roof (MS-18: the M18)
    armour: { mm: 25, min: 10, max: 60, edge: [0.5, 1, 0, 0.6], z: 0.8, mat: 'steel', open: [2] }, hp: 600, breakSpeed: 15,
    mods: [{ k: 'crew', role: 'gunner', at: [0.1, 0, 0.22], r: 0.35, hp: 100 }, { k: 'crew', role: 'loader', at: [-0.1, 0, -0.22], r: 0.35, hp: 100 }],
    tier: 1, cost: 2500, desc: 'A light turret open to the sky: its gunner and loader see everything, but shells bursting above them get in.' },
  turretAA: { gv: true, family: 'AA', place: 'ring', cat: 'turrets', name: 'AA Turret', w: 2.6, h: 1.2, depth: 2.4, mass: 6, control: 1, shape: 'tturret', style: 'aa',
    outline: [[-0.5, -0.5], [0.5, -0.5], [0.2335, 0.5], [-0.5, 0.5]], // front 30°
    armour: { mm: 30, min: 10, max: 60, edge: [0.5, 1, 0.5, 0.67], z: 0.667, mat: 'steel' }, hp: 900, breakSpeed: 15,
    mods: [{ k: 'crew', role: 'gunner', at: [0.1, -0.05, 0.22], r: 0.35, hp: 100 }, { k: 'crew', role: 'commander', at: [-0.15, 0.05, -0.22], r: 0.35, hp: 100 }],
    tier: 2, cost: 6000, desc: 'A boxy turret for anti-aircraft guns and missiles: mount them on its sides and radars on its roof.' },

  // drive: one track or armoured wheel per side (symmetry adds the other), and an engine inside the hull
  trackLight: { gv: true, family: 'WWII', place: 'side', cat: 'drive', name: 'Light Track', w: 4.0, h: 0.9, depth: 0.4, mass: 1.3, shape: 'ttrack', style: 'light', module: 'track',
    track: { r: 0.3, n: 3, travel: 0.22, vmax: 15, rev: 0.4, turn: 0.9, mu: 0.9, side: 0.6, crr: 0.035, load: 18 }, armour: { mm: 15, mat: 'steel' }, hp: 450, breakSpeed: 18,
    tier: 0, cost: 1300, desc: 'A light, quick track for one side of a small tank: put one beside the hull on each side. It carries 18 t.' },
  trackMed: { gv: true, family: 'WWII', place: 'side', cat: 'drive', name: 'Medium Track', w: 5.6, h: 1.0, depth: 0.5, mass: 3.0, shape: 'ttrack', style: 'medium', module: 'track',
    track: { r: 0.32, n: 3, travel: 0.25, vmax: 14, rev: 0.35, turn: 0.7, mu: 0.9, side: 0.6, crr: 0.035, load: 35 }, armour: { mm: 20, mat: 'steel' }, hp: 550, breakSpeed: 18,
    tier: 1, cost: 2000, desc: 'A wide track for one side of a medium tank, carrying 35 t. Put one beside the hull on each side.' },
  trackHeavy: { gv: true, family: 'WWII', place: 'side', cat: 'drive', name: 'Heavy Track', w: 6.2, h: 1.1, depth: 0.7, mass: 5.5, shape: 'ttrack', style: 'heavy', module: 'track',
    track: { r: 0.38, n: 3, travel: 0.25, vmax: 12, rev: 0.3, turn: 0.55, mu: 0.9, side: 0.6, crr: 0.035, load: 60 }, armour: { mm: 25, mat: 'steel' }, hp: 650, breakSpeed: 18,
    tier: 2, cost: 2800, desc: 'A very wide track with interleaved road wheels for heavy tanks: it carries 60 t over soft ground, but pivots slowly.' },
  trackMBT: { gv: true, family: 'Modern', place: 'side', cat: 'drive', name: 'Modern Track', w: 6.8, h: 1.1, depth: 0.65, mass: 5.0, shape: 'ttrack', style: 'modern', module: 'track',
    track: { r: 0.35, n: 3, travel: 0.35, vmax: 19, rev: 0.4, turn: 0.6, mu: 0.9, side: 0.6, crr: 0.035, load: 70 }, armour: { mm: 25, mat: 'steel' }, hp: 650, breakSpeed: 18,
    tier: 3, cost: 3500, desc: 'A modern track with long-travel suspension: it carries 70 t at up to 68 km/h and rides over bumps smoothly.' },
  wheelArm: { gv: true, family: 'Cold War', place: 'side', cat: 'drive', name: 'Armoured Wheel', w: 1.3, h: 1.3, depth: 0.45, mass: 0.45, shape: 'twheel', module: 'wheel',
    awheel: { r: 0.6, travel: 0.3, vmax: 26, mu: 0.75, side: 0.75, load: 6 }, armour: { mm: 10, mat: 'steel' }, hp: 300, breakSpeed: 18,
    tier: 1, cost: 750, desc: 'A big run-flat wheel: line them up beside the hull, one per side for each axle. Faster than tracks on roads; each carries 6 t.' },
  wheelArmS: { gv: true, family: 'WWII', place: 'side', cat: 'drive', name: 'Light Armoured Wheel', w: 1.1, h: 1.1, depth: 0.4, mass: 0.25, shape: 'twheel', module: 'wheel',
    awheel: { r: 0.5, travel: 0.26, vmax: 30, mu: 0.75, side: 0.75, load: 3.5 }, armour: { mm: 10, mat: 'steel' }, hp: 220, breakSpeed: 18,
    tier: 0, cost: 500, desc: 'A light run-flat wheel for small armoured cars: fast, but each carries only 3.5 t.' },
  engPetrol: { gv: true, family: 'WWII', place: 'inside', cat: 'drive', name: 'Petrol Engine', w: 1.4, h: 0.8, depth: 1.4, mass: 0.9, shape: 'tkit', style: 'engine', inner: true, flush: true, module: 'engine',
    engine: { kw: 260, fuel: 'petrol' }, hp: 300,
    tier: 0, cost: 2000, desc: 'A light, cheap petrol engine (260 kW) that catches fire easily when hit. Put it inside the hull, at the back.' },
  engDiesel: { gv: true, family: 'WWII', place: 'inside', cat: 'drive', name: 'Tank Diesel', w: 1.6, h: 0.9, depth: 1.6, mass: 1.6, shape: 'tkit', style: 'engine', inner: true, flush: true, module: 'engine',
    engine: { kw: 450, fuel: 'diesel' }, hp: 350,
    tier: 1, cost: 3500, desc: 'A tank diesel: 450 kW, and far less likely to burn when hit. Put it inside the hull, at the back.' },
  engDieselL: { gv: true, family: 'Cold War', place: 'inside', cat: 'drive', name: 'Heavy Diesel', w: 1.8, h: 1.0, depth: 1.8, mass: 2.6, shape: 'tkit', style: 'engine', inner: true, flush: true, module: 'engine',
    engine: { kw: 750, fuel: 'diesel' }, hp: 400,
    tier: 2, cost: 5500, desc: 'A big 750 kW diesel for heavy and modern tanks. Put it inside the hull, at the back.' },
  engTurbine: { gv: true, family: 'Modern', place: 'inside', cat: 'drive', name: 'Turbine Engine', w: 1.6, h: 0.9, depth: 1.4, mass: 1.5, shape: 'tkit', style: 'engine', inner: true, flush: true, module: 'engine',
    engine: { kw: 1100, fuel: 'turbine', ir: 1.25 }, hp: 350, // (ir: its hot exhaust lets heat seekers lock on 25% further away)
    tier: 3, cost: 9000, desc: 'A gas turbine: 1,100 kW from a small, light engine, but its hot exhaust lets heat seekers lock on from further away.' },

  // guns: barrels along +y (h is the length), fitted at rot 3 in a turret's front (or a casemate hull's), breech inside
  gun37: { gv: true, family: 'WWII', place: 'front', cat: 'guns', name: '37 mm Light Gun', w: 0.35, h: 2.2, depth: 0.5, mass: 0.4, shape: 'tgun', flush: true, module: 'breech', hp: 150,
    weapon: { kind: 'tgun', cal: 37, reload: 2.5, ammo: 12, shells: ['ap37', 'he37'], each: 1.5 },
    aim: { el: [-10, 25], elRate: 12, pivot: 0.18, disp: 0.3, casemate: [20, 15] },
    tier: 0, cost: 2500, desc: 'A light gun with quick reloads, firing armour-piercing and explosive rounds: enough for light vehicles. Put it in a turret front, pointing forward.' },
  gun50: { gv: true, family: 'WWII', place: 'front', cat: 'guns', name: '50 mm Gun', w: 0.4, h: 2.9, depth: 0.6, mass: 0.7, shape: 'tgun', style: 'brake', flush: true, module: 'breech', hp: 180,
    weapon: { kind: 'tgun', cal: 50, reload: 4.0, ammo: 10, shells: ['ap50', 'apcr50', 'he50'], each: 4 },
    aim: { el: [-10, 20], elRate: 10, pivot: 0.18, disp: 0.3, casemate: [15, 12] },
    tier: 1, cost: 3500, desc: 'A 50 mm gun with a light, fast tungsten-cored round that goes through thicker armour up close.' },
  gun75: { gv: true, family: 'WWII', place: 'front', cat: 'guns', name: '75 mm Tank Gun', w: 0.45, h: 3.2, depth: 0.8, mass: 1.0, shape: 'tgun', style: 'brake', flush: true, module: 'breech', hp: 220,
    weapon: { kind: 'tgun', cal: 75, reload: 6.0, ammo: 8, shells: ['ap75', 'he75'], each: 9 },
    aim: { el: [-10, 25], elRate: 6, pivot: 0.18, disp: 0.3, stab: 1, casemate: [12, 6] },
    tier: 1, cost: 4500, desc: 'A stabilised short 75 mm gun with a strong explosive shell. Its armour-piercing round bounces off steep slopes: go for the sides.' },
  gun76L: { gv: true, family: 'WWII', place: 'front', cat: 'guns', name: '76 mm Long Gun', w: 0.5, h: 4.2, depth: 0.8, mass: 1.3, shape: 'tgun', style: 'brake', flush: true, module: 'breech', hp: 240,
    weapon: { kind: 'tgun', cal: 76, reload: 6.5, ammo: 8, shells: ['ap76', 'apcr76', 'he76'], each: 10 },
    aim: { el: [-10, 20], elRate: 6, pivot: 0.18, disp: 0.25, casemate: [12, 6] },
    tier: 1, cost: 6000, desc: 'A long 76 mm gun: a fast armour-piercing round, and a tungsten core for close fights.' },
  gun85: { gv: true, family: 'WWII', place: 'front', cat: 'guns', name: '85 mm Gun', w: 0.55, h: 4.6, depth: 0.9, mass: 1.6, shape: 'tgun', style: 'brake', flush: true, module: 'breech', hp: 260,
    weapon: { kind: 'tgun', cal: 85, reload: 7.0, ammo: 6, shells: ['aphe85', 'he85'], each: 16 },
    aim: { el: [-5, 22], elRate: 6, pivot: 0.18, disp: 0.3, casemate: [10, 5] },
    tier: 1, cost: 6500, desc: 'An 85 mm gun whose armour-piercing shell bursts once inside: one good hit can knock out a crew.' },
  gun88: { gv: true, family: 'WWII', place: 'front', cat: 'guns', name: '88 mm Long Gun', w: 0.6, h: 5.2, depth: 1.0, mass: 1.8, shape: 'tgun', style: 'brake', flush: true, module: 'breech', hp: 280,
    weapon: { kind: 'tgun', cal: 88, reload: 7.5, ammo: 6, shells: ['aphe88', 'apcr88', 'he88'], each: 20 },
    aim: { el: [-8, 15], elRate: 5, pivot: 0.18, disp: 0.25, casemate: [10, 5] },
    tier: 2, cost: 8000, desc: 'A long 88 mm gun: flat-shooting and hard-hitting far out.' },
  gun105: { gv: true, family: 'Cold War', place: 'front', cat: 'guns', name: '105 mm Rifled Gun', w: 0.6, h: 6.0, depth: 1.0, mass: 2.4, shape: 'tgun', style: 'evac', flush: true, module: 'breech', hp: 300,
    weapon: { kind: 'tgun', cal: 105, reload: 6.5, ammo: 5, shells: ['apds105', 'heat105', 'hesh105'], each: 22 },
    aim: { el: [-10, 20], elRate: 8, pivot: 0.18, disp: 0.25, casemate: [8, 5] },
    tier: 2, cost: 10000, desc: 'A 105 mm gun with a round for every target: a fast discarding-sabot core, a shaped charge, and a squash head that knocks the inside off a plate.' },
  gun120: { gv: true, family: 'Modern', place: 'front', cat: 'guns', name: '120 mm Smoothbore', w: 0.65, h: 6.4, depth: 1.1, mass: 3.2, shape: 'tgun', style: 'evac', flush: true, module: 'breech', hp: 320,
    weapon: { kind: 'tgun', cal: 120, reload: 6.0, ammo: 5, shells: ['apfsds120', 'heat120', 'he120'], each: 22 },
    aim: { el: [-9, 20], elRate: 10, pivot: 0.18, disp: 0.2, stab: 1, casemate: [6, 5] },
    tier: 3, cost: 15000, desc: 'A stabilised 120 mm smoothbore: its fin-stabilised dart goes through almost any armour at 1.5 km, and it shoots straight on the move.' },
  gun125: { gv: true, family: 'Cold War', place: 'front', cat: 'guns', name: '125 mm Smoothbore', w: 0.65, h: 6.2, depth: 1.1, mass: 3.0, shape: 'tgun', style: 'evac', flush: true, module: 'breech', hp: 320,
    weapon: { kind: 'tgun', cal: 125, reload: 7.0, ammo: 5, shells: ['apfsds125', 'heat125', 'he125'], each: 25 },
    aim: { el: [-6, 14], elRate: 10, pivot: 0.18, disp: 0.25, stab: 1, casemate: [6, 5] },
    tier: 3, cost: 14000, desc: 'A stabilised 125 mm smoothbore with hard-hitting darts and shaped charges, but only 6° of depression: pick your hills.' },
  gun152: { gv: true, family: 'Cold War', place: 'front', cat: 'guns', name: '152 mm Howitzer', w: 0.8, h: 5.0, depth: 1.2, mass: 4.5, shape: 'tgun', style: 'brake', flush: true, module: 'breech', hp: 350,
    weapon: { kind: 'tgun', cal: 152, reload: 15, ammo: 4, shells: ['he152', 'aphe152', 'heat152'], each: 45 },
    aim: { el: [-5, 20], elRate: 4, pivot: 0.18, disp: 0.5, casemate: [8, 4] },
    tier: 2, cost: 9000, desc: 'A 152 mm howitzer: slow to load, but its huge explosive shell wrecks whatever it lands on, armoured or not.' },
  ac20: { gv: true, family: 'AA', place: 'front', cat: 'guns', name: '20 mm Autocannon', w: 0.25, h: 2.0, depth: 0.35, mass: 0.1, shape: 'tgun', style: 'auto', flush: true, module: 'breech', hp: 100,
    weapon: { kind: 'agun', cal: 20, rate: 7, ammo: 400, shells: ['ap20', 'hei20'], each: 0.25 },
    aim: { el: [-10, 80], elRate: 40, pivot: 0.18, disp: 1.5, stab: 1, casemate: [20, 15] },
    tier: 1, cost: 3000, desc: 'A 20 mm autocannon that elevates to 80°: it shreds light vehicles and helicopters. Hold FIRE.' },
  ac30: { gv: true, family: 'Cold War', place: 'front', cat: 'guns', name: '30 mm Autocannon', w: 0.3, h: 2.6, depth: 0.4, mass: 0.18, shape: 'tgun', style: 'auto', flush: true, module: 'breech', hp: 120,
    weapon: { kind: 'agun', cal: 30, rate: 5.5, ammo: 300, shells: ['apds30', 'hei30'], each: 0.8 },
    aim: { el: [-10, 60], elRate: 35, pivot: 0.18, disp: 1.2, stab: 2, casemate: [15, 12] },
    tier: 2, cost: 5000, desc: 'A fully stabilised 30 mm autocannon for fighting vehicles: accurate on the move, against light armour and aircraft.' },
  ac35: { gv: true, family: 'AA', place: 'flank', cat: 'guns', name: '35 mm AA Gun', w: 0.35, h: 3.2, depth: 0.5, mass: 0.5, shape: 'tgun', style: 'auto', flush: true, module: 'breech', hp: 140,
    weapon: { kind: 'agun', cal: 35, rate: 9.5, ammo: 320, shells: ['hevt35', 'apds35'], each: 1.6 },
    aim: { el: [-5, 85], elRate: 60, pivot: 0.18, disp: 1.0, stab: 2, casemate: [10, 10] },
    tier: 3, cost: 6000, desc: 'A fast-firing anti-aircraft gun whose shells burst when they pass close to an aircraft. Mount a pair on an AA turret, with a tracking radar to lead the target.' },
  aa23q: { gv: true, family: 'AA', place: 'front', cat: 'guns', name: 'Quad 23 mm AA Gun', w: 0.9, h: 2.0, depth: 1.0, mass: 0.9, shape: 'tgun', style: 'quad', barrels: 4, flush: true, module: 'breech', hp: 160,
    weapon: { kind: 'agun', cal: 23, rate: 55, ammo: 2000, shells: ['heit23', 'ap23'], each: 0.35 },
    aim: { el: [-4, 85], elRate: 60, pivot: 0.18, disp: 2.0, casemate: [10, 10] },
    tier: 2, cost: 8000, desc: 'Four 23 mm barrels firing together: a wall of shells against low aircraft and light vehicles.' },
  mgCoax: { gv: true, family: 'WWII', place: 'front', cat: 'guns', name: 'Coaxial MG', w: 0.12, h: 1.0, depth: 0.2, mass: 0.02, shape: 'tgun', style: 'mg', flush: true, module: 'breech', hp: 50,
    weapon: { kind: 'agun', cal: 7.6, rate: 12, ammo: 2000, shells: ['ball8'], each: 0.025 },
    aim: { el: [-10, 20], elRate: 30, trav: [-3, 3], travRate: 30, pivot: 0.18, disp: 2.5 },
    tier: 0, cost: 800, desc: 'A machine gun beside the main gun that aims with it (Space fires it): for open-topped and lightly armoured vehicles.' },
  mgHeavy: { gv: true, family: 'WWII', place: 'top', cat: 'guns', name: 'Heavy MG Mount', w: 0.5, h: 1.6, depth: 0.5, mass: 0.06, shape: 'tgun', style: 'pintle', flush: true, module: 'breech', hp: 80,
    weapon: { kind: 'agun', cal: 12.7, rate: 9, ammo: 500, shells: ['ball13'], each: 0.12 },
    aim: { el: [-10, 70], elRate: 90, trav: [-180, 180], travRate: 90, pivot: 0.18, disp: 3.0 },
    tier: 0, cost: 1500, desc: 'A heavy machine gun on a swivel of its own: it aims all round and high, at aircraft and light vehicles. Put it on a turret roof, or on a car.' },

  // launchers: aimed tubes and rails for anti-tank and anti-aircraft missiles and artillery rockets
  atgmWire: { gv: true, family: 'Cold War', place: 'front', cat: 'launchers', name: 'Wire-Guided Missile Rail', w: 0.4, h: 1.2, depth: 0.4, mass: 0.05, shape: 'tlaunch', style: 'atgm', module: 'launcher', hp: 80,
    weapon: { kind: 'missile', seek: 'saclos', label: 'ATGM', ammo: 1, stow: 2, reload: 20, boost: 60, coast: 0, accel: 160, burn: 1.2, vmax: 150, turn: 10, range: 3000, heat: 400, dmg: 600, blast: 3, life: 24, each: 11 },
    aim: { el: [-5, 20], elRate: 20, pivot: 0.3 },
    tier: 1, cost: 4000, desc: 'A rail with an anti-tank missile that flies where your crosshair points: keep it on the target until it hits. Slow, but it pierces 400 mm.' },
  atgmTube: { gv: true, family: 'Cold War', place: 'flank', cat: 'launchers', name: 'Twin ATGM Launcher', w: 0.9, h: 1.4, depth: 0.8, mass: 0.25, shape: 'tlaunch', style: 'atgm', module: 'launcher', hp: 120,
    weapon: { kind: 'missile', seek: 'saclos', label: 'ATGM', ammo: 2, stow: 4, reload: 10, boost: 60, coast: 0, accel: 200, burn: 1.3, vmax: 300, turn: 12, range: 3750, heat: 650, tandem: true, dmg: 700, blast: 3, life: 18, each: 25 },
    aim: { el: [-5, 20], elRate: 25, pivot: 0.3 },
    tier: 2, cost: 9000, desc: 'Two anti-tank missiles in tubes, steered by your crosshair. Their tandem warheads go through reactive armour.' },
  atgmTop: { gv: true, family: 'Modern', place: 'flank', cat: 'launchers', name: 'Top-Attack Launcher', w: 0.5, h: 1.2, depth: 0.5, mass: 0.12, shape: 'tlaunch', style: 'atgm', module: 'launcher', hp: 100,
    weapon: { kind: 'missile', seek: 'top', label: 'ATGM', ammo: 2, stow: 2, reload: 12, boost: 40, coast: 0, accel: 120, burn: 2.5, vmax: 220, turn: 15, range: 2500, cone: 0.052, lockT: 1.5, loft: 150,
      heat: 750, tandem: true, dmg: 750, blast: 3, life: 20, each: 16 },
    aim: { el: [-5, 30], elRate: 25, pivot: 0.3 },
    tier: 3, cost: 15000, desc: 'Fire and forget: hold the crosshair on a vehicle until it locks, and the missile climbs high and dives onto its thin roof.' },
  samIR: { gv: true, family: 'AA', place: 'flank', cat: 'launchers', name: 'IR SAM Rack', w: 1.0, h: 1.6, depth: 1.0, mass: 0.4, shape: 'tlaunch', style: 'sam', module: 'launcher', hp: 150,
    weapon: { kind: 'missile', seek: 'air', label: 'SAM', ammo: 4, stow: 4, reload: 15, boost: 60, coast: 0, range: 5000, cone: 0.3, accel: 300, burn: 2, vmax: 600, turn: 22, dmg: 260, blast: 6, life: 16, each: 11 },
    aim: { el: [-5, 80], elRate: 40, pivot: 0.3 },
    tier: 2, cost: 9000, desc: 'Four heat-seeking anti-aircraft missiles: aim at an aircraft until it locks, then fire. Flares can fool them.' },
  samCmd: { gv: true, family: 'AA', place: 'flank', cat: 'launchers', name: 'Radar SAM Launcher', w: 1.2, h: 2.4, depth: 1.2, mass: 0.8, shape: 'tlaunch', style: 'sam', module: 'launcher', hp: 200,
    weapon: { kind: 'missile', seek: 'clos', radar: true, label: 'SAM-R', ammo: 2, stow: 4, reload: 10, boost: 50, coast: 0, range: 8000, accel: 400, burn: 2.5, vmax: 720, turn: 30, dmg: 300, blast: 9, life: 20, each: 130 },
    aim: { el: [0, 85], elRate: 40, pivot: 0.3 },
    tier: 3, cost: 16000, desc: 'Anti-aircraft missiles steered along a tracking radar\'s beam to the target: lock it with the radar, then fire. Needs a Tracking Radar on board.' },
  samLong: { gv: true, family: 'AA', place: 'front', cat: 'launchers', name: 'Long-Range SAM Launcher', w: 2.0, h: 3.6, depth: 1.8, mass: 5.0, shape: 'tlaunch', style: 'sam', module: 'launcher', hp: 400,
    weapon: { kind: 'missile', seek: 'air', radar: true, label: 'SAM-L', ammo: 4, boost: 40, coast: 0, range: 15000, cone: 0.6, accel: 250, burn: 6, vmax: 1100, turn: 25, dmg: 450, blast: 17, life: 30, each: 250 },
    aim: { el: [5, 75], elRate: 20, pivot: 0.3 },
    tier: 4, cost: 32000, desc: 'Four big anti-aircraft missiles that home on a tracking radar\'s reflection out to 15 km: keep the target locked until they hit.' },
  mlrsLight: { gv: true, family: 'Cold War', place: 'front', cat: 'launchers', name: 'Rocket Rails', w: 1.0, h: 3.6, depth: 1.4, mass: 0.6, shape: 'tlaunch', style: 'mlrs', module: 'launcher', hp: 200,
    weapon: { kind: 'rocket', ammo: 16, stow: 16, reload: 45, rate: 4, speed: 50, coast: 0, accel: 300, burn: 1.4, dmg: 600, blast: 10, he: 25, spread: 0.015, each: 40, life: 60 },
    aim: { el: [0, 55], elRate: 15, pivot: 0.3 },
    tier: 1, cost: 6000, desc: 'Sixteen artillery rockets on rails: raise them and ripple them at ground targets kilometres away. Reloading takes a while.' },
  mlrsPod: { gv: true, family: 'Modern', place: 'front', cat: 'launchers', name: 'Rocket Artillery Pod', w: 2.0, h: 4.0, depth: 1.8, mass: 2.2, shape: 'tlaunch', style: 'mlrs', module: 'launcher', hp: 350,
    weapon: { kind: 'rocket', ammo: 6, stow: 6, reload: 60, rate: 1.5, speed: 60, coast: 0, accel: 420, burn: 2.2, dmg: 1400, blast: 18, he: 45, spread: 0.012, each: 150, life: 60 },
    aim: { el: [0, 55], elRate: 12, pivot: 0.3 },
    tier: 3, cost: 14000, desc: 'Six heavy artillery rockets that reach about 8 km: pick a point on the map and blanket it.' },

  // crew and ammunition: placed inside a hull or turret, they take over from its built-in crew or racks
  seatDriver: { gv: true, family: 'WWII', place: 'inside', cat: 'crew', name: 'Driver\'s Seat', w: 0.8, h: 0.9, depth: 0.7, mass: 0.1, shape: 'tkit', style: 'seat', inner: true, flush: true,
    seat: 'driver', control: 1, module: 'crew', hp: 100,
    tier: 0, cost: 400, desc: 'A driver: without one the vehicle can\'t move. Put it inside the hull, at the front.' },
  seatGunner: { gv: true, family: 'WWII', place: 'inside', cat: 'crew', name: 'Gunner\'s Seat', w: 0.8, h: 0.9, depth: 0.7, mass: 0.1, shape: 'tkit', style: 'seat', inner: true, flush: true,
    seat: 'gunner', control: 1, module: 'crew', hp: 100,
    tier: 0, cost: 400, desc: 'A gunner: without one the main gun can\'t fire. Put it inside the turret.' },
  seatCommander: { gv: true, family: 'WWII', place: 'inside', cat: 'crew', name: 'Commander\'s Seat', w: 0.8, h: 1.0, depth: 0.7, mass: 0.1, shape: 'tkit', style: 'seat', inner: true, flush: true,
    seat: 'commander', control: 1, module: 'crew', hp: 100,
    tier: 0, cost: 400, desc: 'A commander: spots enemies a quarter further off and reads the range. Put it inside the turret.' },
  seatLoader: { gv: true, family: 'WWII', place: 'inside', cat: 'crew', name: 'Loader\'s Seat', w: 0.8, h: 0.9, depth: 0.7, mass: 0.1, shape: 'tkit', style: 'seat', inner: true, flush: true,
    seat: 'loader', control: 1, module: 'crew', hp: 100,
    tier: 0, cost: 400, desc: 'A loader: without one (or an autoloader) the main gun reloads half as slowly again. Put it inside the turret.' },
  ammoRack: { gv: true, family: 'WWII', place: 'inside', cat: 'crew', name: 'Ammo Rack', w: 0.8, h: 0.6, depth: 1.2, mass: 0.3, shape: 'tkit', style: 'rack', inner: true, flush: true,
    rack: { rounds: 20, cook: 1 }, module: 'ammo', hp: 100,
    tier: 0, cost: 500, desc: 'Twenty more rounds for the main gun, inside the hull or turret. A hit may set them off, so they are fired first.' },
  ammoRackL: { gv: true, family: 'WWII', place: 'inside', cat: 'crew', name: 'Large Ammo Rack', w: 1.2, h: 0.8, depth: 1.6, mass: 0.5, shape: 'tkit', style: 'rack', inner: true, flush: true,
    rack: { rounds: 40, cook: 1 }, module: 'ammo', hp: 120,
    tier: 1, cost: 800, desc: 'Forty rounds in a big rack: more to shoot, and more to go up if it is hit.' },
  wetRack: { gv: true, family: 'WWII', place: 'inside', cat: 'crew', name: 'Wet Ammo Rack', w: 0.8, h: 0.6, depth: 1.2, mass: 0.4, shape: 'tkit', style: 'rack', inner: true, flush: true,
    rack: { rounds: 14, cook: 0.3 }, module: 'ammo', hp: 120,
    tier: 1, cost: 900, desc: 'Fourteen rounds in water-jacketed racks: far less likely to explode when hit.' },
  autoloader: { gv: true, family: 'Cold War', place: 'inside', cat: 'crew', name: 'Autoloader Carousel', w: 1.6, h: 0.5, depth: 1.6, mass: 1.2, shape: 'tkit', style: 'loader', inner: true, flush: true,
    rack: { rounds: 22, cook: 1.4 }, autoload: 7.0, module: 'ammo', hp: 120,
    tier: 3, cost: 5000, desc: 'A carousel that loads guns of 100 mm and over every 7 seconds, with no loader. A hit there is likely to set off all 22 rounds.' },
  troopBay: { gv: true, family: 'Cold War', place: 'inside', cat: 'crew', name: 'Troop Bay', w: 2.0, h: 1.1, depth: 1.6, mass: 0.8, shape: 'tkit', style: 'troops', inner: true, flush: true,
    troops: 6, module: 'troops', hp: 400,
    tier: 1, cost: 2000, desc: 'Six troops in the back: while they live, the vehicle captures zones half as fast again.' },
  fuelCell: { gv: true, family: 'WWII', place: 'inside', cat: 'crew', name: 'Fuel Cell', w: 0.8, h: 0.8, depth: 1.2, mass: 0.4, shape: 'tkit', style: 'cell', inner: true, flush: true,
    module: 'fuel', hp: 150,
    tier: 0, cost: 400, desc: 'A fuel tank inside the hull: shell fragments stop in it before they reach the crew, but it may catch fire.' },

  // kit: radars, sights, smoke, and armour to hang on
  radarSearch: { gv: true, family: 'AA', place: 'top', cat: 'kit', name: 'Search Radar', w: 1.2, h: 1.2, depth: 0.4, mass: 0.3, shape: 'tradar', style: 'search', module: 'radar', hp: 150,
    searchRadar: { range: 10000, rpm: 60 },
    tier: 2, cost: 6000, desc: 'A spinning radar that shows every aircraft within 10 km on a scope. Put it on a turret roof.' },
  radarTrack: { gv: true, family: 'AA', place: 'top', cat: 'kit', name: 'Tracking Radar', w: 0.9, h: 0.9, depth: 0.9, mass: 0.25, shape: 'tradar', style: 'track', module: 'radar', hp: 150,
    trackRadar: { range: 8000, cone: 0.5 }, aim: { el: [-5, 85], elRate: 60, trav: [-180, 180], travRate: 90, pivot: 0.3 },
    tier: 2, cost: 6000, desc: 'A radar dish that locks on to an aircraft (L) and follows it, so your guns aim ahead of it. Radar SAMs need one. The target hears the lock.' },
  thermal: { gv: true, family: 'Modern', place: 'top', cat: 'kit', name: 'Thermal Sight', w: 0.5, h: 0.4, depth: 0.5, mass: 0.05, shape: 'tkit', style: 'sight', module: 'sight', hp: 80,
    thermal: true,
    tier: 3, cost: 4000, desc: 'A thermal sight: enemy vehicles glow in it, even through smoke.' },
  lrf: { gv: true, family: 'Cold War', place: 'top', cat: 'kit', name: 'Laser Rangefinder', w: 0.4, h: 0.3, depth: 0.3, mass: 0.02, shape: 'tkit', style: 'sight', module: 'sight', hp: 60,
    lrf: true,
    tier: 2, cost: 1500, desc: 'A laser rangefinder: the sight knows the exact range to whatever you aim at.' },
  smokeL: { gv: true, family: 'WWII', place: 'flank', cat: 'kit', name: 'Smoke Launchers', w: 0.5, h: 0.5, depth: 0.4, mass: 0.05, shape: 'tkit', style: 'smoke', hp: 60,
    weapon: { kind: 'smoke', ammo: 2, salvo: 3, each: 7.5 },
    tier: 0, cost: 800, desc: 'Smoke grenade launchers: K (or SMOKE) throws a screen in front of the turret that hides you and breaks missile guidance. Two salvos.' },
  era: { gv: true, family: 'Cold War', place: 'face', cat: 'kit', name: 'Reactive Bricks', w: 0.8, h: 0.4, depth: 1.0, mass: 0.25, shape: 'tkit', style: 'era', hp: 40,
    era: { ke: 100, ce: 400 },
    tier: 3, cost: 400, desc: 'Explosive armour bricks: each one blows apart the first shaped charge or dart that hits it (tandem warheads get through). Cover the front with them.' },
  skirts: { gv: true, family: 'WWII', place: 'skirt', cat: 'kit', name: 'Side Skirt', w: 4.5, h: 0.8, depth: 0.06, mass: 0.2, shape: 'tkit', style: 'skirt', hp: 150,
    armour: { mm: 6, mat: 'steel' }, spaced: true,
    tier: 1, cost: 450, desc: 'A thin plate hung over the tracks: shaped charges go off on it, and lose much of their punch before they reach the hull.' },
  plateApp: { gv: true, family: 'WWII', place: 'face', cat: 'kit', name: 'Applique Plate', w: 1.5, h: 0.06, depth: 1.0, mass: 0.4, shape: 'tkit', style: 'plate', hp: 200,
    armour: { mm: 30, min: 10, max: 80, edge: [1, 1, 1, 1], z: 1, mat: 'steel', slab: true }, // (one solid sheet: as thick whichever way round it lies)
    tier: 1, cost: 600, desc: 'An extra armour plate: lay it on a hull or turret face (turn it with R for a front) and its thickness adds to the plate behind.' },
  slatCage: { gv: true, family: 'Modern', place: 'skirt', cat: 'kit', name: 'Slat Cage', w: 2.0, h: 1.0, depth: 0.1, mass: 0.15, shape: 'tkit', style: 'slat', hp: 120,
    armour: { mm: 2, mat: 'steel' }, slat: 0.5,
    tier: 2, cost: 700, desc: 'A cage of bars on the sides: half the shaped charges that hit it are crushed before they go off. No use against darts.' },

  // ---- the big update's drones (drone.js; the Drone kind's four tabs). Drone-sized parts: +x forward, +y up, +z right,
  // as helicopters. Each part's role is its def.drone (fc: a flight controller's law limits; frame: the motor stations,
  // [x, z]; motor, guard, legs, body, cell, loud: what it is; link, cam, warhead: their numbers; hp: its hit points; rot:
  // the turn it goes on at). mass in tonnes without the battery's charge; a battery's fuel is its charge, 1 kg = 1 kWh;
  // a motor's isp is 3600 × its grams of lift per watt, so the engine code drains watt-hours at the right rate. cda:
  // drag area, m² (wings carry their own). tray: the tray group.
  // frames and controllers
  drFC: { cat: 'drFrame', tray: 'Controllers', name: 'FPV Flight Controller', w: 0.10, h: 0.04, depth: 0.10, mass: 0.00003, shape: 'dbox', style: 'fc', control: 1, crew: 0, cda: 0.0004,
    drone: { fc: { kind: 'fpv', lean: 0.75, vmax: 30, vz: 8, dive: 0.6, fs: 'drop', radio: 1000 }, hp: 20 }, maxTemp: 1500,
    tier: 1, cost: 200, desc: 'The brain of a racing drone: it leans hard (108 km/h flat out) and dives steeply. Its own radio reaches 1 km; lose the link and it falls.' },
  drFCgps: { cat: 'drFrame', tray: 'Controllers', name: 'GPS Flight Controller', w: 0.12, h: 0.05, depth: 0.12, mass: 0.00005, shape: 'dbox', style: 'fcgps', control: 1, crew: 0, cda: 0.0006,
    drone: { fc: { kind: 'gps', lean: 0.45, vmax: 16, vz: 5, dive: 0, fs: 'home', radio: 1000 }, hp: 20 }, maxTemp: 1500,
    tier: 1, cost: 600, desc: 'A steady brain with GPS: it holds its place, cruises at 58 km/h and flies home by itself if it loses you. Its own radio reaches 1 km.' },
  drFrameS: { cat: 'drFrame', tray: 'Multirotor', name: 'FPV Frame', w: 0.36, h: 0.035, depth: 0.36, mass: 0.00014, shape: 'dframe', cda: 0.0035,
    drone: { frame: { tips: [[0.15, 0.15], [0.15, -0.15], [-0.15, 0.15], [-0.15, -0.15]] }, hp: 25 }, maxTemp: 1500,
    tier: 1, cost: 120, desc: 'A small carbon X frame for four racing motors: the start of an FPV drone. The controller and camera go on top, the battery underneath.' },
  drFrameM: { cat: 'drFrame', tray: 'Multirotor', name: 'Quad Frame', w: 0.5, h: 0.05, depth: 0.5, mass: 0.00018, shape: 'dframe', cda: 0.005,
    drone: { frame: { tips: [[0.2, 0.2], [0.2, -0.2], [-0.2, 0.2], [-0.2, -0.2]] }, hp: 30 }, maxTemp: 1500,
    tier: 1, cost: 200, desc: 'A bigger X frame for four lift motors, with room underneath for a gimbal camera: the start of a scout drone.' },
  drFrameH: { cat: 'drFrame', tray: 'Multirotor', name: 'Hex Frame', w: 1.2, h: 0.08, depth: 1.2, mass: 0.0022, shape: 'dframe', cda: 0.05,
    drone: { frame: { tips: [[0.6, 0], [0.3, 0.52], [-0.3, 0.52], [-0.6, 0], [-0.3, -0.52], [0.3, -0.52]] }, hp: 60 }, maxTemp: 1500,
    tier: 2, cost: 900, desc: 'A heavy six-armed frame for big motors: it lifts bombs and two big batteries, and keeps flying with one motor shot off.' },
  drFrameO: { cat: 'drFrame', tray: 'Multirotor', name: 'Octo Frame', w: 1.9, h: 0.1, depth: 1.9, mass: 0.0042, shape: 'dframe', cda: 0.08,
    drone: { frame: { tips: [[0.878, 0.364], [0.364, 0.878], [-0.364, 0.878], [-0.878, 0.364], [-0.878, -0.364], [-0.364, -0.878], [0.364, -0.878], [0.878, -0.364]] }, hp: 90 }, maxTemp: 1500,
    tier: 3, cost: 1600, desc: 'Eight arms for heavy motors: the biggest lifter there is, and it shrugs off losing a motor.' },
  drLegs: { cat: 'drFrame', tray: 'Multirotor', name: 'Landing Legs', w: 0.3, h: 0.12, depth: 0.3, mass: 0.00003, shape: 'dlegs', flush: true, breakSpeed: 8, cda: 0.001,
    drone: { legs: 1, hp: 15 }, maxTemp: 1500,
    tier: 1, cost: 40, desc: 'Light legs that keep the props off the ground when it lands. A battery or a camera can sit between them.' },
  drLegsL: { cat: 'drFrame', tray: 'Multirotor', name: 'Landing Skids', w: 0.9, h: 0.35, depth: 0.8, mass: 0.0012, shape: 'dlegs', flush: true, breakSpeed: 9, cda: 0.02,
    drone: { legs: 1, hp: 40 }, maxTemp: 1500,
    tier: 2, cost: 150, desc: 'Tall skids for a heavy drone, with room for bombs and batteries under the frame.' },
  drGuard: { cat: 'drFrame', tray: 'Multirotor', name: 'Prop Guard', w: 0.24, h: 0.1, depth: 0.24, mass: 0.000025, shape: 'dguard', flush: true, cda: 0.0008,
    drone: { guard: 1, hp: 10 }, maxTemp: 1500,
    tier: 1, cost: 30, desc: 'A ring round one motor: its prop survives a bump or a hard landing slower than 6 m/s.' },
  drBody: { cat: 'drFrame', tray: 'Fixed wing', name: 'Munition Body', w: 0.16, h: 1.1, depth: 0.16, mass: 0.0012, shape: 'dbody', flush: true, cda: 0.012,
    drone: { body: 1, rot: 3, hp: 40 }, maxTemp: 1500,
    tier: 2, cost: 600, desc: 'The tube of a winged munition: the controller and battery go inside, a charge on its nose, a wing through its middle and a pusher at its tail.' },
  drWing: { cat: 'drFrame', tray: 'Fixed wing', name: 'Drone Wing', w: 0.03, h: 0.22, mass: 0.0006, shape: 'wing', wing: { area: 0.36, span: 1.7, vne: 80 }, breakSpeed: 8,
    drone: { rot: 3, hp: 25 }, maxTemp: 1500,
    tier: 2, cost: 200, desc: 'A light wing for a loitering munition: put it through the Munition Body just behind the balance point. It breaks past about 290 km/h.' },
  drTail: { cat: 'drFrame', tray: 'Fixed wing', name: 'Drone Tail', w: 0.02, h: 0.14, mass: 0.00015, shape: 'elevator', wing: { area: 0.1, span: 0.7, control: 0.35 }, breakSpeed: 8,
    drone: { rot: 3, hp: 15 }, maxTemp: 1500,
    tier: 2, cost: 120, desc: 'A small moving tailplane that pitches a winged drone up and down. Put it at the tail of the body.' },
  drFin: { cat: 'drFrame', tray: 'Fixed wing', name: 'Drone Fin', w: 0.14, h: 0.14, depth: 0.01, mass: 0.00005, shape: 'vtail', breakSpeed: 8, cda: 0.0005,
    drone: { rot: 3, hp: 10 }, maxTemp: 1500,
    tier: 2, cost: 60, desc: 'A fin that keeps a winged drone pointing into the wind. Stand it on top of the body\'s tail.' },
  // motors and power
  drMotorS: { cat: 'drPower', tray: 'Motors', name: 'Racing Motor', w: 0.2, h: 0.06, depth: 0.2, mass: 0.00006, shape: 'dmotor', thrust: 0.016, ispSL: 15120, ispVac: 15120, gimbal: 0, plume: 'none',
    air: { kind: 'rotor', v0: 35, torque: 40 }, breakSpeed: 6, cda: 0.0012, drone: { motor: 1, hp: 15 }, maxTemp: 1500,
    tier: 1, cost: 150, desc: 'A fast-spinning motor and prop: 1.6 kg of lift each, but thirsty (4.2 g a watt). Four on an FPV Frame make a racer.' },
  drMotorM: { cat: 'drPower', tray: 'Motors', name: 'Lift Motor', w: 0.26, h: 0.07, depth: 0.26, mass: 0.00005, shape: 'dmotor', thrust: 0.008, ispSL: 21600, ispVac: 21600, gimbal: 0, plume: 'none',
    air: { kind: 'rotor', v0: 25, torque: 25 }, breakSpeed: 6, cda: 0.0012, drone: { motor: 1, hp: 15 }, maxTemp: 1500,
    tier: 1, cost: 200, desc: 'A quiet, frugal motor with a big slow prop: 0.8 kg of lift each at 6 g a watt. Scouts on four of them stay up half an hour.' },
  drMotorL: { cat: 'drPower', tray: 'Motors', name: 'Heavy Motor', w: 0.5, h: 0.12, depth: 0.5, mass: 0.0003, shape: 'dmotor', thrust: 0.06, ispSL: 25200, ispVac: 25200, gimbal: 0, plume: 'none',
    air: { kind: 'rotor', v0: 25, torque: 90 }, breakSpeed: 6, cda: 0.012, drone: { motor: 1, hp: 30 }, maxTemp: 1500,
    tier: 2, cost: 600, desc: 'A big motor with a half-metre prop: 6 kg of lift each. Six of them on a Hex Frame carry bombs.' },
  drFan: { cat: 'drPower', tray: 'Motors', name: 'Ducted Fan', w: 0.24, h: 0.12, depth: 0.24, mass: 0.00015, shape: 'dmotor', style: 'duct', thrust: 0.02, ispSL: 10800, ispVac: 10800, gimbal: 0, plume: 'none',
    air: { kind: 'rotor', v0: 45, torque: 45 }, breakSpeed: 9, cda: 0.0015, drone: { motor: 1, guard: 1, hp: 25 }, maxTemp: 1500,
    tier: 2, cost: 350, desc: 'A fan in a ring: 2 kg of lift and hungry (3 g a watt), but the ring guards it, so a bump that would shatter a prop doesn\'t.' },
  drPusher: { cat: 'drPower', tray: 'Motors', name: 'Pusher Motor', w: 0.3, h: 0.1, depth: 0.3, mass: 0.0003, shape: 'dmotor', style: 'pusher', thrust: 0.03, ispSL: 28800, ispVac: 28800, gimbal: 0, plume: 'none',
    air: { kind: 'prop', v0: 30 }, breakSpeed: 8, cda: 0.001, drone: { motor: 1, rot: 3, hp: 20 }, maxTemp: 1500,
    tier: 2, cost: 300, desc: 'A propeller that pushes a winged drone along: 3.1 kg of thrust. Put it on the Munition Body\'s tail.' },
  drBattS: { cat: 'drPower', tray: 'Batteries', name: 'Battery 50 Wh', w: 0.14, h: 0.05, depth: 0.06, mass: 0.00028, fuel: 0.00005, shape: 'dbox', style: 'batt', cda: 0.0008,
    drone: { cell: 1, hp: 15 }, maxTemp: 1500,
    tier: 1, cost: 120, desc: 'A small flight battery: 50 Wh, about seven minutes for a racer. It goes under the frame, touching it.' },
  drBattM: { cat: 'drPower', tray: 'Batteries', name: 'Battery 100 Wh', w: 0.16, h: 0.06, depth: 0.08, mass: 0.00045, fuel: 0.0001, shape: 'dbox', style: 'batt', cda: 0.001,
    drone: { cell: 1, hp: 15 }, maxTemp: 1500,
    tier: 1, cost: 250, desc: 'A 100 Wh flight battery: a racer\'s long-range pack, or half an hour for a quiet scout.' },
  drBattL: { cat: 'drPower', tray: 'Batteries', name: 'Battery 700 Wh', w: 0.4, h: 0.12, depth: 0.2, mass: 0.004, fuel: 0.0007, shape: 'dbox', style: 'batt', cda: 0.006,
    drone: { cell: 1, hp: 40 }, maxTemp: 1500,
    tier: 2, cost: 900, desc: 'A big 700 Wh battery for heavy lifters: two keep a bomber up for half an hour.' },
  drGen: { cat: 'drPower', tray: 'Batteries', name: 'Hybrid Generator', w: 0.4, h: 0.22, depth: 0.3, mass: 0.0045, fuel: 0.002, shape: 'dbox', style: 'gen', cda: 0.012,
    drone: { cell: 1, loud: 1, hp: 60 }, maxTemp: 1500,
    tier: 3, cost: 2500, desc: 'A small engine and generator: 2 kWh for long flights, but loud: drone detectors hear it twice as far away.' },
  // links and sensors
  drLink: { cat: 'drLink', tray: 'Links', name: 'Radio Link', w: 0.05, h: 0.03, depth: 0.05, mass: 0.00002, shape: 'dbox', style: 'link', cda: 0.0002,
    drone: { link: { kind: 'radio', range: 2500 }, hp: 10 }, maxTemp: 1500,
    tier: 1, cost: 80, desc: 'A video and control radio good for 2.5 km in the open. Hills cut it off, and jammers break it.' },
  drLinkL: { cat: 'drLink', tray: 'Links', name: 'Long-range Link', w: 0.08, h: 0.1, depth: 0.04, mass: 0.00006, shape: 'dbox', style: 'linkL', cda: 0.0005,
    drone: { link: { kind: 'long', range: 8000 }, hp: 10 }, maxTemp: 1500,
    tier: 1, cost: 400, desc: 'A stronger radio: 8 km in the open, and a jammer has to come much closer to break it.' },
  drSpool: { cat: 'drLink', tray: 'Links', name: 'Fibre Spool', w: 0.1, h: 0.14, depth: 0.1, mass: 0.0012, shape: 'dspool', cda: 0.002,
    drone: { link: { kind: 'fibre', range: 5000 }, hp: 20 }, maxTemp: 1500,
    tier: 2, cost: 900, desc: 'Flies down a fibre-optic line that unwinds behind it: no jammer can touch it and no detector hears it, but it snaps for good at 5 km.' },
  drSpoolL: { cat: 'drLink', tray: 'Links', name: 'Long Fibre Spool', w: 0.14, h: 0.16, depth: 0.14, mass: 0.0028, shape: 'dspool', cda: 0.003,
    drone: { link: { kind: 'fibre', range: 12000 }, hp: 25 }, maxTemp: 1500,
    tier: 3, cost: 1600, desc: '12 km of fibre-optic line: it can\'t be jammed or heard, but it is heavy.' },
  drSat: { cat: 'drLink', tray: 'Links', name: 'Satellite Link', w: 0.2, h: 0.08, depth: 0.2, mass: 0.0012, shape: 'dbox', style: 'sat', cda: 0.004,
    drone: { link: { kind: 'sat', range: 50000, lag: 0.25 }, hp: 25 }, maxTemp: 1500,
    tier: 3, cost: 2500, desc: 'Steers the drone through a satellite: 50 km, and a jammer must be very close to break it, but every input arrives a quarter of a second late.' },
  drCam: { cat: 'drLink', tray: 'Cameras', name: 'FPV Camera', w: 0.05, h: 0.05, depth: 0.05, mass: 0.00002, shape: 'dbox', style: 'cam', cda: 0.0003,
    drone: { cam: { tilt: 0.44, fov: 100, spot: 1500 }, hp: 8 }, maxTemp: 1500,
    tier: 1, cost: 100, desc: 'A wide racing camera tilted 25° up: fly in first person and spot vehicles out to 1.5 km. It goes at the front of the frame.' },
  drGimbal: { cat: 'drLink', tray: 'Cameras', name: 'Gimbal Camera', w: 0.09, h: 0.1, depth: 0.09, mass: 0.00008, shape: 'dbox', style: 'gimbal', cda: 0.0008,
    drone: { cam: { gimbal: 1, fov: 60, zoom: [1, 4, 12], thermal: 1, spot: 3000 }, hp: 12 }, maxTemp: 1500,
    tier: 2, cost: 900, desc: 'A steadied camera that looks wherever you want, zooms 12× and sees heat: it spots vehicles out to 3 km, through smoke. It hangs under the frame.' },
  // payloads
  drCharge: { cat: 'drPay', tray: 'Warheads', name: 'Shaped Charge', w: 0.09, h: 0.28, depth: 0.09, mass: 0.0009, shape: 'dcharge', style: 'shaped', cda: 0.004,
    drone: { warhead: { pen: 350, he: 10, blast: 3, dmg: 500 }, rot: 3, hp: 20 }, weapon: { kind: 'warhead', ammo: 1, label: 'CHARGE' }, maxTemp: 1500,
    tier: 1, cost: 700, desc: 'A kamikaze drone\'s warhead: it pierces 350 mm when the drone flies into something, once 20 m clear of where it took off. Roofs are thin.' },
  drChargeT: { cat: 'drPay', tray: 'Warheads', name: 'Tandem Charge', w: 0.1, h: 0.4, depth: 0.1, mass: 0.0016, shape: 'dcharge', style: 'tandem', cda: 0.005,
    drone: { warhead: { pen: 650, tandem: true, he: 12, blast: 3.5, dmg: 700 }, rot: 3, hp: 25 }, weapon: { kind: 'warhead', ammo: 1, label: 'CHARGE' }, maxTemp: 1500,
    tier: 2, cost: 1400, desc: 'Two charges, one behind the other: the first sets off reactive bricks and beats cages, the second pierces 650 mm.' },
  drChargeHE: { cat: 'drPay', tray: 'Warheads', name: 'Frag Charge', w: 0.12, h: 0.22, depth: 0.12, mass: 0.0012, shape: 'dcharge', style: 'frag', cda: 0.004,
    drone: { warhead: { pen: 0, he: 20, blast: 7, dmg: 700 }, rot: 3, hp: 20 }, weapon: { kind: 'warhead', ammo: 1, label: 'CHARGE' }, maxTemp: 1500,
    tier: 1, cost: 600, desc: 'A fragmentation charge: no jet, but a 7 m burst that breaks thin roofs and shreds open-topped vehicles and their crews.' },
  drGrenade: { cat: 'drPay', tray: 'Drops', name: 'Grenade Dropper', w: 0.12, h: 0.06, depth: 0.1, mass: 0.0002, shape: 'dbox', style: 'drop', cda: 0.002,
    weapon: { kind: 'bomb', ammo: 3, each: 0.5, dmg: 140, blast: 3, he: 22, label: 'DROP' }, drone: { hp: 15 }, maxTemp: 1500,
    tier: 1, cost: 300, desc: 'Three grenades on a release: hover over a vehicle and drop them on its thin roof or through an open top.' },
  drBombs: { cat: 'drPay', tray: 'Drops', name: 'Bomb Rack', w: 0.5, h: 0.2, depth: 0.3, mass: 0.0008, shape: 'dbox', style: 'bombs', cda: 0.03,
    weapon: { kind: 'bomb', ammo: 2, each: 3, dmg: 300, blast: 6, he: 45, label: 'BOMB' }, drone: { hp: 30 }, maxTemp: 1500,
    tier: 2, cost: 600, desc: 'Two 3 kg bombs for a heavy drone: either one beats any roof it bursts within a metre or so of.' },
  drMissile: { cat: 'drPay', tray: 'Missiles', name: 'Mini Missiles', w: 0.12, h: 0.6, depth: 0.3, mass: 0.0006, shape: 'dmissile', cda: 0.02,
    weapon: { kind: 'missile', seek: 'ground', ammo: 2, each: 4, dmg: 500, blast: 4, heat: 450, range: 3000, lockT: 1.2, cone: 0.35, burn: 1.8, accel: 110, vmax: 220, turn: 10, life: 20, label: 'MSL' },
    drone: { rot: 3, hp: 30 }, maxTemp: 1500,
    tier: 3, cost: 1800, desc: 'Two small anti-tank missiles: put a vehicle up to 3 km away near the middle of the camera\'s view, hold it there until it locks (about a second), and fire. Each one pierces 450 mm.' },

  // the drone bays (Armour's Launchers tab): a tank carries its drones in them and launches them (drone.js). dock: n drones,
  // each at most kg, span m across and budget $ (the bay's price pays for them), the stock drone it carries unless told
  // otherwise, how they go up (a hop, or out of a tube at v0 m/s pitched el°); wing: winged drones only
  dockRack: { gv: true, family: 'Drones', place: 'top', cat: 'launchers', name: 'Drone Rack', w: 1.0, h: 0.35, depth: 0.8, mass: 0.08, shape: 'tkit', style: 'dock', body3d: 'dock', module: 'launcher', hp: 150,
    dock: { n: 3, kg: 3.5, span: 0.8, budget: 3000, stock: 'bumble', launch: 'hop' },
    tier: 2, cost: 10000, desc: 'Three small drones (up to 3.5 kg and $3,000 each) on the deck. Stop, press DRONE and fly one.' },
  dockHangar: { gv: true, family: 'Drones', place: 'top', cat: 'launchers', name: 'Drone Hangar', w: 1.6, h: 0.6, depth: 1.4, mass: 0.3, shape: 'tkit', style: 'dockH', body3d: 'dock', module: 'launcher', hp: 250,
    dock: { n: 1, kg: 25, span: 1.8, budget: 9000, stock: 'mavik', launch: 'hop' },
    tier: 3, cost: 12000, desc: 'One bigger drone (up to 25 kg and $9,000): a scout or a bomber. Stop, press DRONE and fly it.' },
  dockTubes: { gv: true, family: 'Drones', place: 'top', cat: 'launchers', name: 'Launch Tubes', w: 1.6, h: 0.45, depth: 0.7, mass: 0.2, shape: 'tkit', style: 'dockT', body3d: 'dock', module: 'launcher', hp: 150,
    dock: { n: 2, kg: 8, span: 1.8, budget: 4500, wing: true, stock: 'lancett', launch: 'tube', v0: 28, el: 20 },
    tier: 3, cost: 11000, desc: 'Two winged munitions fired out of tubes (up to 8 kg and $4,500 each).' },
  // counter-drone kit (Armour's Kit tab): what each does is drone.js's (cuas); the Drone Radar is a search radar that looks low
  cdJam: { gv: true, family: 'Drones', place: 'top', cat: 'kit', name: 'Drone Jammer', w: 0.6, h: 0.5, depth: 0.4, mass: 0.06, shape: 'tkit', style: 'jam', body3d: 'kit', module: 'radar', hp: 120,
    cuas: { jam: 500 },
    tier: 2, cost: 4000, desc: 'Jams drone radios: their links break up inside 500 m and are lost inside about 125 m (2.5 s later an FPV drops, a GPS drone flies home). Fibre drones don\'t care.' },
  cdJamL: { gv: true, family: 'Drones', place: 'top', cat: 'kit', name: 'Wide-band Jammer', w: 1.0, h: 0.8, depth: 0.6, mass: 0.25, shape: 'tkit', style: 'jamL', body3d: 'kit', module: 'radar', hp: 180,
    cuas: { jam: 1000 },
    tier: 3, cost: 9000, desc: 'Twice the reach: radio links break up inside 1 km and are lost inside about 250 m; long-range and satellite links hold out closer in.' },
  cdDetect: { gv: true, family: 'Drones', place: 'top', cat: 'kit', name: 'Drone Detector', w: 0.3, h: 0.5, depth: 0.3, mass: 0.02, shape: 'tkit', style: 'det', body3d: 'kit', module: 'sight', hp: 80,
    cuas: { detect: 2000 },
    tier: 1, cost: 2000, desc: 'Hears drone radios out to 2 km and marks them (fibre drones are silent). Cues your anti-drone gun.' },
  cdRadar: { gv: true, family: 'Drones', place: 'top', cat: 'kit', name: 'Drone Radar', w: 0.6, h: 0.6, depth: 0.15, mass: 0.12, shape: 'tradar', style: 'search', module: 'radar', hp: 120,
    searchRadar: { range: 4000, rpm: 90, low: true },
    tier: 3, cost: 8000, desc: 'A small radar that sees drones down to the ground, fibre ones too, 4 km out. Your radars see low drones with it.' },
  cdGun: { gv: true, family: 'Drones', place: 'top', cat: 'kit', name: 'Anti-drone Gun', w: 0.9, h: 0.6, depth: 0.6, mass: 0.35, shape: 'tkit', style: 'rws', body3d: 'rws', module: 'breech', hp: 250,
    cuas: { gun: { range: 250, cued: 500, rate: 6, speed: 1000, spread: 0.005, ab: 0.8, abR: 1, abD: 4, dmg: 8, ammo: 150, yaw: 1.2, elr: 0.8, el: [-10, 85], acq: 2, jit: 0.025, walk: [3, 0.1, 4, 12], cueJ: 1 } },
    tier: 2, cost: 9000, desc: 'A remote gun that aims and fires by itself, on the ground too, with rounds that burst beside a drone. 250 m alone, 500 m with a sensor. It takes a moment to find a drone and aims no better at one creeping in than at one racing, so about half get through it (a fast one diving in more often), but one that hangs about in its reach it walks its bursts onto.' },
  cdLaser: { gv: true, family: 'Drones', place: 'top', cat: 'kit', name: 'Anti-drone Laser', w: 0.8, h: 0.7, depth: 0.8, mass: 0.7, shape: 'tkit', style: 'laser', body3d: 'laserT', module: 'breech', hp: 200,
    cuas: { laser: { range: 450, cued: 700, kill: [2.5, 3.5], on: 3, cool: 8, yaw: 1, elr: 1, el: [-5, 88], acq: 3 } },
    tier: 4, cost: 15000, desc: 'Once it has found a drone (about 3 s), burns its controller out in 2.5 s up close; past about 250 m its 3 s of beam isn\'t enough, and then it needs 8 s to cool. Two drones close together beat it. It tracks 450 m out alone, 700 m with a sensor. No use in smoke.' },
  cdCage: { gv: true, family: 'Drones', place: 'top', cat: 'kit', name: 'Roof Cage', w: 3.0, h: 0.75, depth: 3.0, mass: 0.35, shape: 'tkit', style: 'cage', body3d: 'cage', flush: true, hp: 300,
    armour: { mm: 2, mat: 'steel' }, slat: 0.5, cage: true,
    tier: 1, cost: 1500, desc: 'A slatted cage over the turret: half the plain shaped charges that hit it are crushed. Tandem charges get through.' },

  // ---- the ships update (ship.js; the Ship kind's five tabs). Built bow-right as Armour is: +x the bow, +y up, +z to
  // starboard; aimed parts fire along their own +y, so they go on at rot 3. Every ship part is gv: true (turrets, Aim,
  // armour, crew, modules, repairs and X-ray come with it) and ship: true (the ships update's own; greppable as gv and
  // drone are). What a ship part may carry, beside the ground update's fields (above):
  // - hull: true: it floats (any craft with one is v.hydro, ship.js). shull: its shape, stations along its own x (stern ->
  //   bow), sampled by shullOf (at the end of this file) into the rings that are its 2D outline, its 3D loft, its clash
  //   shape, where it is hit and what floats: { cls: the joint class ('S', 'M', 'L', 'X'; 'one' for one-piece hulls), wl:
  //   the design waterline's y, st: [[x, yd (deck), yk (keel), bd (half-breadth at the deck), bw (at the waterline), nb
  //   (the bilge's exponent: 1 a V, 2 an ellipse, 4-8 a flat bottom)], ...], ends: { aft, fore }: 'joint' (meets the
  //   next segment: open if nothing does), 'closed' (a transom or a stem) or 'ramp'; plane: a planing bottom; k: the
  //   form factor on friction; pump: its own bilge pump, m³/s; bk: bilge keels (roll damping) }. armour on a hull: { mm,
  //   plate (the plain plating, mm), deck (the deck's share), belt: [y0, y1] (a belt band, opt-in), mat: 'steel', 'alu'
  //   (0.34 of steel's weight per mm) or 'grp' (glass fibre: no armour) }.
  // - place: where a tap in the tray puts it (Ship.spotOf): keel, deck, super, inside, stern, bow, mast, edge.
  // - engine: { kw, fuel: 'diesel' | 'petrol' | 'turbine', spool: s from idle to full }: shaft power (a tank's engine and
  //   a ship's are one pool). screw: { D: m, eta } a propeller, thrust along its own +x. jet: { D, steer: ° } a
  //   waterjet. steer: ° an outboard turns with the helm. foil: { kind: 'rudder' | 'foil' | 'skeg', area: m², ar, n:
  //   'z' | 'y' (its lift's normal), max: ° (a rudder's throw), inc: ° (a hydrofoil's incidence), chord: m, load: kN }.
  // - deck: { hl, hw } a landable deck (helipads); ciws: { range, missiles, air } a close-in gun that fires by itself;
  //   bulkhead: splits its host hull's compartment; stealth: a share off a radar's reach; pump: m³/s.
  // family: its tray group (Boats, Escorts, Destroyers, Naval). Real ships appear in comments only.
  // ==== shHull ====
  // (the M class: a 32 m patrol boat's segments, after the Cyclone class; the joint section deck +2.0, keel -2.0, beam
  // 7.0 m, waterline -0.4 in a midsection's frame. The bow's centre sits 0.3 m higher than a midsection's: bottoms level.
  // [WP1] Their masses take in the fuel, stores and fitting-out (24, 22, 15 t, were 9, 8, 5.5): the Cyclon's slice is 110 t,
  // as the spec's Cyclon, and makes 33 knots on her two diesels; at 57 t she planed at 49. [WP5] The waterline 15 cm lower
  // (−0.55, was −0.4; the bow's −0.85): the finished Cyclon, 124 t, floats at it (she rode 0.3 m over the old marks, her
  // boot-top clear of the water); bilge keels, bk 0.1, so she rolls 8° beam-on in a Moderate sea, not 13°)
  hbBowM: { gv: true, ship: true, family: 'Boats', place: 'keel', cat: 'shHull', name: 'Patrol Bow', w: 10, h: 4.6, depth: 7.0, mass: 24, shape: 'shull', hull: true,
    shull: { cls: 'M', wl: -1.0, st: [[-5, 1.7, -2.3, 3.5, 3.45, 1.2], [-2, 1.85, -2.3, 3.3, 3.15, 1.1], [1, 2.0, -2.05, 2.6, 2.2, 1.0], [3.5, 2.15, -1.2, 1.4, 0.8, 1.0], [5, 2.3, 0.2, 0.15, 0.05, 1]],
      ends: { aft: 'joint', fore: 'closed' }, plane: true, k: 0.15, pump: 0.01, bk: 0.1 },
    armour: { mm: 6, plate: 6, mat: 'alu' }, hp: 2200, breakSpeed: 6,
    tier: 1, cost: 2000, desc: 'The front of a patrol boat: a hard chine and a flared bow that throws the spray aside. Put it on the front of a Patrol Midsection.' },
  hbMidM: { gv: true, ship: true, family: 'Boats', place: 'keel', cat: 'shHull', name: 'Patrol Midsection', w: 8, h: 4.0, depth: 7.0, mass: 22, shape: 'shull', hull: true,
    shull: { cls: 'M', wl: -0.7, st: [[-4, 2.0, -2.0, 3.5, 3.45, 1.2], [4, 2.0, -2.0, 3.5, 3.45, 1.2]], ends: { aft: 'joint', fore: 'joint' }, plane: true, k: 0.15, pump: 0.01, bk: 0.1 },
    armour: { mm: 6, plate: 6, mat: 'alu' }, hp: 2000, breakSpeed: 6,
    tier: 1, cost: 1600, desc: 'An 8 m length of aluminium patrol-boat hull, a watertight compartment of its own. Fast enough to start lifting onto the plane. Add as many as you like between a bow and a stern.' },
  hbSternM: { gv: true, ship: true, family: 'Boats', place: 'keel', cat: 'shHull', name: 'Patrol Stern', w: 6, h: 4.0, depth: 7.0, mass: 15, shape: 'shull', hull: true,
    shull: { cls: 'M', wl: -0.7, st: [[-3, 2.0, -1.7, 3.3, 3.2, 1.6], [3, 2.0, -2.0, 3.5, 3.45, 1.2]], ends: { aft: 'closed', fore: 'joint' }, plane: true, k: 0.15, pump: 0.01, bk: 0.1 },
    armour: { mm: 6, plate: 6, mat: 'alu' }, hp: 1500, breakSpeed: 6,
    tier: 1, cost: 1200, desc: 'The back of a patrol boat, closed by a flat transom: propellers, waterjets and rudders hang under it.' },
  // [WP5] (the S class: a boat's segments, 8-20 m; joint section deck +0.9, keel -0.9, beam 3.0 m, waterline -0.3 in a
  // midsection's frame; the bow's centre 0.15 m higher. Aluminium, a planing bottom, no bilge keels)
  hbBowS: { gv: true, ship: true, family: 'Boats', place: 'keel', cat: 'shHull', name: 'Small Bow', w: 5, h: 2.1, depth: 3.0, mass: 2.0, shape: 'shull', hull: true,
    shull: { cls: 'S', wl: -0.45, st: [[-2.5, 0.75, -1.05, 1.5, 1.45, 1.1], [-1, 0.82, -1.05, 1.4, 1.3, 1.0], [0.5, 0.9, -0.9, 1.1, 0.9, 1.0], [1.75, 0.97, -0.5, 0.6, 0.35, 1.0], [2.5, 1.05, 0.1, 0.07, 0.02, 1]],
      ends: { aft: 'joint', fore: 'closed' }, plane: true, k: 0.12, pump: 0.005 },
    armour: { mm: 4, plate: 4, mat: 'alu' }, hp: 600, breakSpeed: 5,
    tier: 1, cost: 600, desc: 'The front of a small boat (3 m across): a sharp V that cuts through a chop. Put it on the front of a Small Midsection.' },
  hbMidS: { gv: true, ship: true, family: 'Boats', place: 'keel', cat: 'shHull', name: 'Small Midsection', w: 4, h: 1.8, depth: 3.0, mass: 1.8, shape: 'shull', hull: true,
    shull: { cls: 'S', wl: -0.3, st: [[-2, 0.9, -0.9, 1.5, 1.45, 1.1], [2, 0.9, -0.9, 1.5, 1.45, 1.1]], ends: { aft: 'joint', fore: 'joint' }, plane: true, k: 0.12, pump: 0.005 },
    armour: { mm: 4, plate: 4, mat: 'alu' }, hp: 550, breakSpeed: 5,
    tier: 1, cost: 500, desc: 'A 4 m length of small aluminium hull with a planing bottom: launches, workboats and gunboats. A watertight compartment of its own.' },
  hbSternS: { gv: true, ship: true, family: 'Boats', place: 'keel', cat: 'shHull', name: 'Small Stern', w: 3, h: 1.8, depth: 3.0, mass: 1.4, shape: 'shull', hull: true,
    shull: { cls: 'S', wl: -0.3, st: [[-1.5, 0.9, -0.75, 1.4, 1.35, 1.5], [1.5, 0.9, -0.9, 1.5, 1.45, 1.1]], ends: { aft: 'closed', fore: 'joint' }, plane: true, k: 0.12, pump: 0.005 },
    armour: { mm: 4, plate: 4, mat: 'alu' }, hp: 450, breakSpeed: 5,
    tier: 1, cost: 400, desc: 'The back of a small boat, a flat transom for an outboard, a small propeller or a waterjet.' },
  // [WP5] (the L class: corvettes, 60-110 m, after a Visby or a big offshore patrol ship; joint section deck +3.0, keel
  // -3.0, beam 11 m, waterline -1.2; steel, bilge keels. The stern's flat run aft carries waterjets)
  hbBowL: { gv: true, ship: true, family: 'Escorts', place: 'keel', cat: 'shHull', name: 'Corvette Bow', w: 22, h: 7.2, depth: 11, mass: 130, shape: 'shull', hull: true,
    shull: { cls: 'L', wl: -1.8, st: [[-11, 2.4, -3.6, 5.5, 5.35, 1.6], [-4, 2.6, -3.6, 5.3, 5.0, 1.5], [3, 2.85, -3.4, 4.3, 3.6, 1.3], [8, 3.2, -2.4, 2.4, 1.4, 1.1], [11, 3.6, -0.6, 0.2, 0.05, 1]],
      ends: { aft: 'joint', fore: 'closed' }, k: 0.18, pump: 0.03, bk: true },
    armour: { mm: 8, plate: 8, mat: 'steel' }, hp: 7000, breakSpeed: 7,
    tier: 2, cost: 4000, desc: 'The front of a corvette (11 m across, 22 m long): a fine entry and a high flared stem for the open sea. Put it on the front of a Corvette Midsection.' },
  hbMidL: { gv: true, ship: true, family: 'Escorts', place: 'keel', cat: 'shHull', name: 'Corvette Midsection', w: 16, h: 6, depth: 11, mass: 115, shape: 'shull', hull: true,
    shull: { cls: 'L', wl: -1.2, st: [[-8, 3, -3, 5.5, 5.35, 1.6], [8, 3, -3, 5.5, 5.35, 1.6]], ends: { aft: 'joint', fore: 'joint' }, k: 0.18, pump: 0.03, bk: true },
    armour: { mm: 8, plate: 8, mat: 'steel' }, hp: 6000, breakSpeed: 7,
    tier: 2, cost: 3000, desc: 'A 16 m length of steel corvette hull with bilge keels to damp her roll: engine rooms, mess decks, magazines. A watertight compartment of its own.' },
  hbSternL: { gv: true, ship: true, family: 'Escorts', place: 'keel', cat: 'shHull', name: 'Corvette Stern', w: 18, h: 6, depth: 11, mass: 115, shape: 'shull', hull: true,
    shull: { cls: 'L', wl: -1.2, st: [[-9, 3, -2.2, 5.2, 5.0, 3.0], [-3, 3, -2.8, 5.45, 5.3, 1.8], [9, 3, -3, 5.5, 5.35, 1.6]], ends: { aft: 'closed', fore: 'joint' }, k: 0.18, pump: 0.03, bk: true },
    armour: { mm: 8, plate: 8, mat: 'steel' }, hp: 5500, breakSpeed: 7,
    tier: 2, cost: 3500, desc: 'The back of a corvette, its bottom running flat to a wide transom: room for big propellers, or waterjets right at the keel.' },
  // [WP5] (the X class: frigates and destroyers, 100-200 m, after an Arleigh Burke's lines; joint section deck +5.5, keel
  // -5.5, beam 16 m, waterline -0.5 (a 5 m draught); steel 12 mm, the deck 10; bilge keels; a midsection may take a belt.
  // The bow's flare is the spec's less 0.3-1.1 m at the waterline: a flare over a round bilge is a hollow section)
  hbBowX: { gv: true, ship: true, family: 'Destroyers', place: 'keel', cat: 'shHull', name: 'Destroyer Bow', w: 34, h: 13, depth: 16, mass: 1050, shape: 'shull', hull: true,
    shull: { cls: 'X', wl: -1.0, st: [[-17, 5.0, -6.0, 8.0, 7.8, 2.4], [-6, 5.3, -6.0, 7.7, 7.4, 2.1], [5, 5.8, -5.6, 6.0, 5.4, 1.7], [12, 6.2, -4.0, 3.6, 2.9, 1.4], [17, 6.5, -0.5, 0.3, 0.05, 1]],
      ends: { aft: 'joint', fore: 'closed' }, k: 0.2, pump: 0.08, bk: 0.05 },
    armour: { mm: 12, plate: 12, deck: 10, mat: 'steel' }, hp: 22000, breakSpeed: 8,
    tier: 3, cost: 6000, desc: 'The front of a destroyer (16 m across, 34 m long), its flared bow throwing green seas aside: room for a gun and missile cells on its deck. Put it on the front of a Destroyer Midsection.' },
  hbMidX: { gv: true, ship: true, family: 'Destroyers', place: 'keel', cat: 'shHull', name: 'Destroyer Midsection', w: 24, h: 11, depth: 16, mass: 1400, shape: 'shull', hull: true,
    shull: { cls: 'X', wl: -0.5, st: [[-12, 5.5, -5.5, 8.0, 7.8, 2.4], [12, 5.5, -5.5, 8.0, 7.8, 2.4]], ends: { aft: 'joint', fore: 'joint' }, k: 0.2, pump: 0.08, bk: 0.05 },
    armour: { mm: 12, min: 12, max: 150, plate: 12, deck: 10, mat: 'steel', belt: { y: [-2.0, 2.0] } }, hp: 20000, breakSpeed: 8, // ([WP8] min, max: the belt's dial)
    tier: 3, cost: 3000, desc: 'A 24 m length of steel destroyer hull: her machinery, magazines and a watertight compartment of its own. Its side can carry an armour belt along the waterline.' },
  hbSternX: { gv: true, ship: true, family: 'Destroyers', place: 'keel', cat: 'shHull', name: 'Destroyer Stern', w: 26, h: 11, depth: 16, mass: 850, shape: 'shull', hull: true,
    shull: { cls: 'X', wl: -0.5, st: [[-13, 5.5, -3.0, 7.0, 6.6, 3.2], [-4, 5.5, -4.9, 7.9, 7.6, 2.6], [13, 5.5, -5.5, 8.0, 7.8, 2.4]], ends: { aft: 'closed', fore: 'joint' }, k: 0.2, pump: 0.08, bk: 0.05 },
    armour: { mm: 12, plate: 12, deck: 10, mat: 'steel' }, hp: 17000, breakSpeed: 8,
    tier: 3, cost: 4000, desc: 'The back of a destroyer: a broad transom stern over two big propellers and their rudders, and a long flat quarterdeck for a helicopter.' },
  // [WP5] one-piece hulls (they join nothing): a RIB, a landing craft, a float for seaplanes and a flying boat's hull
  ribHull: { gv: true, ship: true, family: 'Boats', place: 'keel', cat: 'shHull', name: 'RIB Hull', w: 9, h: 1.6, depth: 3.2, mass: 2.5, shape: 'shull', hull: true,
    shull: { cls: 'one', wl: -0.3, st: [[-4.5, 0.6, -0.55, 1.6, 1.45, 1.0], [-1, 0.65, -0.62, 1.6, 1.5, 1.0], [2, 0.7, -0.45, 1.35, 1.1, 1.0], [3.8, 0.75, -0.05, 0.75, 0.45, 1.0], [4.5, 0.8, 0.35, 0.15, 0.05, 1]],
      ends: { aft: 'closed', fore: 'closed' }, plane: true, tubes: true, k: 0.35, pump: 0.005 }, // (k: the tubes' drag on top of the hull's: 0.12 made her 46 knots)
    armour: { mm: 4, plate: 4, mat: 'grp' }, hp: 500, breakSpeed: 5,
    tier: 1, cost: 1200, desc: 'A 9 m rigid-hulled inflatable: a deep-V glass-fibre hull ringed by buoyancy tubes. Hang outboards on its transom and it planes at 40 knots. Bullets go straight through it.' },
  lcHull: { gv: true, ship: true, family: 'Boats', place: 'keel', cat: 'shHull', name: 'Landing Craft Hull', w: 12, h: 2.8, depth: 3.4, mass: 8.5, shape: 'shull', hull: true,
    shull: { cls: 'one', wl: -0.7, st: [[-6, 1.4, -1.2, 1.7, 1.7, 6], [-5, 1.4, -1.4, 1.7, 1.7, 6], [4.5, 1.4, -1.4, 1.7, 1.7, 6], [6, 1.4, -0.6, 1.7, 1.7, 6]],
      ends: { aft: 'closed', fore: 'ramp' }, k: 0.3, cw: 2.5, pump: 0.01 },
    armour: { mm: 6, plate: 6, mat: 'steel' }, hp: 2500, breakSpeed: 6,
    tier: 1, cost: 2500, desc: 'A 12 m steel box with a ramp for a bow: slow (its blunt front pushes a wall of water), but it runs up a beach and its troops wade ashore. The ramp drops when she grounds.' },
  pontoon: { gv: true, ship: true, family: 'Boats', place: 'keel', cat: 'shHull', name: 'Float', w: 6, h: 0.9, depth: 0.9, mass: 0.25, shape: 'shull', hull: true,
    // (the step: the keel jumps 10 cm up just aft of the middle, so the float lifts onto its forebody and the water breaks clean)
    shull: { cls: 'one', wl: -0.1, st: [[-3, 0.45, 0.15, 0.15, 0.12, 1], [-0.6, 0.45, -0.3, 0.42, 0.4, 1.4], [0, 0.45, -0.32, 0.45, 0.44, 1.4], [0.05, 0.45, -0.42, 0.45, 0.44, 1.4], [2.3, 0.45, -0.3, 0.43, 0.42, 1.4], [3, 0.45, 0.25, 0.1, 0.05, 1]],
      ends: { aft: 'closed', fore: 'closed' }, plane: true, step: 0.03, k: 0.1 },
    armour: { mm: 2, plate: 2, mat: 'alu' }, hp: 300, breakSpeed: 4,
    tier: 1, cost: 400, desc: 'A 6 m aluminium float with a planing step: it holds up 2 tonnes. Put a pair under a plane (symmetry on) and it floats and takes off from the water; one under each wingtip keeps a flying boat level.' },
  stepHull: { gv: true, ship: true, family: 'Boats', place: 'keel', cat: 'shHull', name: 'Flying-boat Hull', w: 18, h: 3.2, depth: 3.0, mass: 4.5, shape: 'shull', hull: true,
    // (on a plane it goes on turned along the nose, rot 1: its bow is the plane's nose)
    shull: { cls: 'one', wl: -0.8, st: [[-9, 1.0, 0.6, 0.3, 0.2, 1], [-5, 1.3, -0.5, 1.1, 0.9, 1.2], [-1.1, 1.5, -1.05, 1.5, 1.45, 1.3], [-0.95, 1.5025, -1.3, 1.5, 1.45, 1.3], [5, 1.6, -1.1, 1.5, 1.45, 1.3], [8, 1.6, -0.4, 0.9, 0.6, 1.2], [9, 1.6, 0.4, 0.2, 0.05, 1]],
      ends: { aft: 'closed', fore: 'closed' }, plane: true, step: -1.02, k: 0.12, pump: 0.01 },
    armour: { mm: 3, plate: 3, mat: 'alu' }, hp: 1500, breakSpeed: 5,
    tier: 1, cost: 3000, desc: 'An 18 m boat hull for a flying boat, stepped under its middle so it skims up onto the plane and breaks free of the water. Turn it along a plane\'s nose and build the plane on top.' },
  // ==== shSuper ====
  bridgeM: { gv: true, ship: true, family: 'Naval', place: 'deck', cat: 'shSuper', name: 'Wheelhouse', w: 5, h: 3, depth: 5, mass: 6, control: 1, shape: 'tkit', style: 'bridge', hp: 1200,
    armour: { mm: 6, mat: 'steel' },
    mods: [{ k: 'crew', role: 'driver', at: [0.25, 0, -0.2], r: 0.45, hp: 100 }, { k: 'crew', role: 'commander', at: [0.25, 0.1, 0.2], r: 0.45, hp: 100 },
      { k: 'crew', role: 'gunner', at: [-0.15, 0, -0.2], r: 0.45, hp: 100 }, { k: 'crew', role: 'radio', at: [-0.15, 0, 0.2], r: 0.45, hp: 100 }],
    tier: 1, cost: 2500, desc: 'A small ship\'s bridge: the helmsman, the captain, a gunner and the radio operator stand behind its windows. Every ship needs one (or a bigger bridge) to be steered.' },
  // [WP5] the rest of the superstructure (tkit styles drawn by shKit: parts.js's hull art; 3D by parts3d shipKit)
  consoleS: { gv: true, ship: true, family: 'Boats', place: 'deck', cat: 'shSuper', name: 'Helm Console', w: 1.2, h: 1.4, depth: 1.0, mass: 0.3, control: 1, shape: 'tkit', style: 'console', hp: 200,
    mods: [{ k: 'crew', role: 'driver', at: [-0.15, 0.25, -0.15], r: 0.3, hp: 100 }, { k: 'crew', role: 'commander', at: [-0.15, 0.25, 0.25], r: 0.3, hp: 100 }],
    tier: 1, cost: 600, desc: 'A boat\'s helm under a little windscreen: the coxswain and the boat\'s captain stand at it in the open, so any hit nearby reaches them.' },
  bridgeL: { gv: true, ship: true, family: 'Naval', place: 'super', cat: 'shSuper', name: 'Bridge', w: 10, h: 7, depth: 12, mass: 120, control: 1, shape: 'tkit', style: 'bridgeL', hp: 6000,
    armour: { mm: 10, mat: 'steel' },
    mods: [{ k: 'crew', role: 'driver', at: [0.3, 0.25, -0.1], r: 0.45, hp: 100 }, { k: 'crew', role: 'commander', at: [0.3, 0.25, 0.1], r: 0.45, hp: 100 },
      { k: 'crew', role: 'gunner', at: [0, -0.2, -0.2], r: 0.45, hp: 100 }, { k: 'crew', role: 'radio', at: [0, -0.2, 0.2], r: 0.45, hp: 100 },
      { k: 'crew', role: 'gunner', at: [-0.2, -0.2, -0.2], r: 0.45, hp: 100 }, { k: 'crew', role: 'gunner', at: [-0.2, -0.2, 0.2], r: 0.45, hp: 100 }],
    tier: 2, cost: 4000, desc: 'A warship\'s bridge on two decks: the pilot house with its raked windows over the operations room. Six aboard: the helmsman, the captain, the radio and three gunners for her weapons.' },
  deckhouseL: { gv: true, ship: true, family: 'Naval', place: 'super', cat: 'shSuper', name: 'Deckhouse', w: 14, h: 5, depth: 12, mass: 90, shape: 'tkit', style: 'house', hp: 5000,
    armour: { mm: 8, mat: 'steel' },
    tier: 2, cost: 2000, desc: 'A block of superstructure (quarters, stores, workshops): a base for masts, guns and funnels, and steel that keeps hits off the hull.' },
  stealthHouse: { gv: true, ship: true, family: 'Naval', place: 'super', cat: 'shSuper', name: 'Stealth Superstructure', w: 30, h: 6, depth: 10, mass: 70, control: 1, shape: 'tkit', style: 'shStealth', hp: 6000,
    armour: { mm: 10, mat: 'composite' }, stealth: 0.4,
    mods: [{ k: 'crew', role: 'driver', at: [0.38, 0.1, -0.1], r: 0.45, hp: 100 }, { k: 'crew', role: 'commander', at: [0.38, 0.1, 0.1], r: 0.45, hp: 100 },
      { k: 'crew', role: 'gunner', at: [0.3, -0.2, -0.2], r: 0.45, hp: 100 }, { k: 'crew', role: 'radio', at: [0.3, -0.2, 0.2], r: 0.45, hp: 100 }],
    tier: 3, cost: 6000, desc: 'A faceted composite superstructure, the bridge in its front: flat slanted walls and nothing sticking out, so radars see her about 40 % nearer than a plain ship. Hide missiles and radars in it.' },
  mastLattice: { gv: true, ship: true, family: 'Naval', place: 'mast', cat: 'shSuper', name: 'Lattice Mast', w: 3, h: 14, depth: 3, mass: 8, shape: 'tkit', style: 'lattice', hp: 900,
    tier: 2, cost: 800, desc: 'A 14 m steel lattice mast: radars on top of it see from its height, further over the horizon.' },
  mastPole: { gv: true, ship: true, family: 'Boats', place: 'mast', cat: 'shSuper', name: 'Pole Mast', w: 0.6, h: 6, depth: 0.6, mass: 0.6, shape: 'tkit', style: 'pole', hp: 200,
    tier: 1, cost: 200, desc: 'A 6 m pole mast for a boat or a small ship: navigation lights, aerials and a small radar on top.' },
  funnel: { gv: true, ship: true, family: 'Naval', place: 'super', cat: 'shSuper', name: 'Funnel', w: 5, h: 6, depth: 4, mass: 12, shape: 'tkit', style: 'funnel', funnel: true, hp: 1500,
    armour: { mm: 6, mat: 'steel' },
    tier: 2, cost: 600, desc: 'A raked funnel for the engines\' exhausts: smoke when she makes way. Shot through, it smokes black and the engines lose 15 % of their power.' },
  helipad: { gv: true, ship: true, family: 'Naval', place: 'deck', cat: 'shSuper', name: 'Helicopter Deck', w: 16, h: 0.4, depth: 14, mass: 25, shape: 'tkit', style: 'helipad', hp: 2500,
    deck: { hl: 7.5, hw: 6.5 },
    tier: 2, cost: 1500, desc: 'A 16 by 14 m landing deck with its circle and lights: a helicopter can land on it while she is under way and stays put. Keep it clear above.' },
  hangar: { gv: true, ship: true, family: 'Naval', place: 'super', cat: 'shSuper', name: 'Helicopter Hangar', w: 12, h: 6, depth: 10, mass: 60, shape: 'tkit', style: 'hangar', hangar: true, hp: 3500,
    armour: { mm: 8, mat: 'steel' },
    tier: 2, cost: 1500, desc: 'A hangar for one helicopter, its door aft: a helicopter on a deck of hers within 20 m of the door is repaired and rearmed in a minute.' },
  // ==== shDrive ====
  dieselM: { gv: true, ship: true, family: 'Naval', place: 'inside', cat: 'shDrive', name: 'Large Marine Diesel', w: 3.5, h: 2.2, depth: 1.8, mass: 7, shape: 'tkit', style: 'engine', inner: true, flush: true, module: 'engine', hp: 600,
    engine: { kw: 2000, fuel: 'diesel' },
    tier: 1, cost: 2500, desc: 'A 2,000 kW diesel for patrol boats and landing craft. Put it inside a hull, low down; it turns every propeller and waterjet aboard.' },
  screwM: { gv: true, ship: true, family: 'Naval', place: 'stern', cat: 'shDrive', name: 'Propeller', w: 0.6, h: 2.2, depth: 2.2, mass: 2.5, shape: 'tkit', style: 'screw', hp: 300,
    screw: { D: 2.2, eta: 0.62 },
    tier: 1, cost: 900, desc: 'A 2.2 m propeller on its shaft. Hang it under the stern, well below the waterline: out of the water it pushes nothing.' },
  rudderM: { gv: true, ship: true, family: 'Naval', place: 'stern', cat: 'shDrive', name: 'Rudder', w: 1.4, h: 1.8, depth: 0.15, mass: 1, shape: 'tkit', style: 'rudder', hp: 300,
    foil: { kind: 'rudder', area: 0.8, ar: 1.3, n: 'z', max: 35, chord: 1.4, load: 300 }, // (area: the blade's, behind its stock and horn: [WP1] 2.5 turned a 110 t boat in 2.4 lengths at 34 kn and heeled her 30°)
    tier: 1, cost: 500, desc: 'A rudder for boats and small ships, turning 35° each way. Put it just behind a propeller: the screw\'s wash steers her even at low speed.' },
  // [WP5] the rest of propulsion. Outboards, waterjets and hydrofoils' ride control are flown by ship.js's core (WP6)
  dieselS: { gv: true, ship: true, family: 'Boats', place: 'inside', cat: 'shDrive', name: 'Small Marine Diesel', w: 1.6, h: 1.0, depth: 0.9, mass: 1.2, shape: 'tkit', style: 'engine', inner: true, flush: true, module: 'engine', hp: 300,
    engine: { kw: 300, fuel: 'diesel' },
    tier: 1, cost: 800, desc: 'A 300 kW diesel for boats and landing craft, or to potter about on when the big engines are off. Put it inside a hull, low down.' },
  turbine: { gv: true, ship: true, family: 'Naval', place: 'inside', cat: 'shDrive', name: 'Gas Turbine', w: 8, h: 3, depth: 3, mass: 22, shape: 'tkit', style: 'engine', inner: true, flush: true, module: 'engine', hp: 2500,
    engine: { kw: 20000, fuel: 'turbine', spool: 15 },
    tier: 3, cost: 4000, desc: 'A 20,000 kW gas turbine and its gearbox: frigates and destroyers make 30 knots on two to four. It takes 15 s to spool up. Put it inside a hull, low down.' },
  outboard: { gv: true, ship: true, family: 'Boats', place: 'stern', cat: 'shDrive', name: 'Outboard Motor', w: 0.8, h: 1.6, depth: 0.6, mass: 0.35, shape: 'tkit', style: 'outboard', hp: 150,
    engine: { kw: 165, fuel: 'petrol', spool: 2 }, screw: { D: 0.36, eta: 0.6, y: -0.62 }, steer: 30, // (screw.y: its propeller's height in the part, at the foot of its leg: shOutboardLay's hub)
    tier: 1, cost: 1200, desc: 'A 165 kW outboard with its own propeller: clamp it on a transom, its leg under the keel. It swings 30° with the helm to steer.' },
  screwS: { gv: true, ship: true, family: 'Boats', place: 'stern', cat: 'shDrive', name: 'Small Propeller', w: 0.3, h: 0.8, depth: 0.8, mass: 0.2, shape: 'tkit', style: 'screw', hp: 120,
    screw: { D: 0.8, eta: 0.58 },
    tier: 1, cost: 300, desc: 'A 0.8 m propeller for boats and landing craft. Hang it under the stern, below the waterline.' },
  screwL: { gv: true, ship: true, family: 'Naval', place: 'stern', cat: 'shDrive', name: 'Large Propeller', w: 1.2, h: 4.5, depth: 4.5, mass: 18, shape: 'tkit', style: 'screw', hp: 1200,
    screw: { D: 4.5, eta: 0.68, astern: 0.9 },
    tier: 2, cost: 2500, desc: 'A 4.5 m controllable-pitch propeller for frigates and destroyers: it pushes nearly as hard astern as ahead. Hang it well under the stern.' },
  waterjet: { gv: true, ship: true, family: 'Naval', place: 'stern', cat: 'shDrive', name: 'Waterjet', w: 3, h: 1.4, depth: 1.4, mass: 4, shape: 'tkit', style: 'waterjet', flush: true, hp: 600,
    jet: { D: 1.4, steer: 30, bucket: 0.5 },
    tier: 2, cost: 2500, desc: 'A waterjet in the transom at the keel: no propeller to foul, a nozzle that swings 30° to steer and a bucket that throws the jet forward to go astern. Best at high speed.' },
  rudderL: { gv: true, ship: true, family: 'Naval', place: 'stern', cat: 'shDrive', name: 'Large Rudder', w: 4, h: 5, depth: 0.5, mass: 12, shape: 'tkit', style: 'rudder', hp: 1500,
    foil: { kind: 'rudder', area: 14, ar: 1.5, n: 'z', max: 35, chord: 4, load: 3000 },
    tier: 2, cost: 1500, desc: 'A big spade rudder for frigates and destroyers, 35° each way. Put it just behind a Large Propeller.' },
  foilBow: { gv: true, ship: true, family: 'Naval', place: 'bow', cat: 'shDrive', name: 'Bow Hydrofoil', w: 2, h: 3.6, depth: 6, mass: 4, shape: 'tkit', style: 'foil', hp: 500,
    foil: { kind: 'foil', n: 'y', area: 7, ar: 5, chord: 1.2, inc: 2, y: -1.6, ride: true, max: 8, load: 1500 }, // (max: its strut turns 8° with the helm: she steers by it foilborne, as the real one did)
    tier: 2, cost: 3000, desc: 'An upside-down T of a foil on a strut under the bow, the strut turning 8° with the helm. With a Main Hydrofoil aft, past about 30 knots they lift the whole hull out of the water and she flies on them, level, over the waves.' },
  foilAft: { gv: true, ship: true, family: 'Naval', place: 'keel', cat: 'shDrive', name: 'Main Hydrofoil', w: 2.4, h: 3.6, depth: 12, mass: 9, shape: 'tkit', style: 'foilAft', hp: 900,
    foil: { kind: 'foil', n: 'y', area: 15, ar: 6, chord: 1.6, inc: 2, y: -1.6, ride: true, intake: true, h: 1.6, struts: 2, load: 3500 }, // (struts: its two, the skegs that hold her straight foilborne)
    tier: 2, cost: 5000, desc: 'A 12 m foil on two struts, aft of her middle: it carries most of her weight foilborne, and its pod feeds her waterjets when the hull is clear of the sea.' },
  // ==== shArms ====
  // [WP9] Naval weapons and sensors (ship.js combat). The guns are the ground update's pattern on a bigger scale: a ring on
  // the deck, a gun house on it (its gunner and loader) and the gun in the house's front, so Aim, the sight, reloads, crews
  // and repairs work as on a tank; weapon.naval: its ready rounds are refilled from a Shell Magazine aboard (Ship.refill)
  // and its shells (SHELLS' naval block) fly by the long range tables past 3 km. The close-in gun fires by itself (ciws:
  // Ship.ciwsStep); anti-ship missiles (asm) sea-skim to a surface contact (Ship.asmStep); the vertical launcher's SAMs
  // (vls) climb out of the deck and ride a fire-control radar's lock, at aircraft or at missiles (S3); torpedo tubes
  // (kind 'torp') and decoy launchers fire outboard by the side they stand on (weapon.side: + or - z, never across a
  // part's own axes); the radars are surface (sea), air (air) and fire-control ones. Launchers and cells are magazines
  // (module 'ammo': Ship.magazine counts their missiles × MAG.missile rounds). Real ships' names in comments only.
  nRingM: { gv: true, ship: true, family: 'Naval', look: 'navyGrey', place: 'deck', cat: 'shArms', name: 'Naval Gun Ring', w: 3.4, h: 0.3, depth: 3.4, mass: 3, shape: 'tring', module: 'ring',
    ring: { rate: 30, cap: 60, stab: 1 }, round: { slope: 0 }, armour: { mm: 20, mat: 'steel', round: { f: 1, s: 1, r: 1, t: 0.5 } }, hp: 1500,
    tier: 2, cost: 1200, desc: 'A powered ring for a naval gun: it turns 30° a second with up to 60 t on it. Lay it on a deck, on the centre line or out to one side, and put a Gun House on it.' },
  nHouse127: { gv: true, ship: true, family: 'Naval', look: 'navyGrey', place: 'ring', cat: 'shArms', name: 'Gun House', w: 5, h: 3, depth: 4.4, mass: 6, control: 1, shape: 'tturret', style: 'naval',
    outline: [[-0.5, -0.5], [0.5, -0.5], [0.5, -0.12], [0.18, 0.5], [-0.42, 0.5], [-0.5, 0.3]], // (faceted: a raked front and a chamfered back)
    armour: { mm: 12, min: 6, max: 40, mat: 'steel' }, hp: 3000, breakSpeed: 15,
    mods: [{ k: 'crew', role: 'gunner', at: [0.1, -0.15, -0.25], r: 0.4, hp: 100 }, { k: 'crew', role: 'loader', at: [-0.25, -0.2, 0.2], r: 0.4, hp: 100 }],
    tier: 2, cost: 2500, desc: 'A faceted splinter-proof house for a naval gun, its gunner and loader inside. Sit it on a Naval Gun Ring and put any naval gun in its front.' },
  nGun57: { gv: true, ship: true, family: 'Naval', look: 'navyGrey', place: 'front', cat: 'shArms', name: '57 mm Naval Gun', w: 0.5, h: 4.6, depth: 0.7, mass: 3, shape: 'tgun', style: 'naval', flush: true, module: 'breech', hp: 600,
    weapon: { kind: 'tgun', cal: 57, reload: 0.27, ammo: 120, shells: ['he57n', 'hevt57n'], each: 4, naval: true },
    aim: { el: [-10, 77], elRate: 40, pivot: 0.18, disp: 0.2 },
    tier: 2, cost: 3500, desc: 'A quick-firing 57 mm gun, 220 rounds a minute while you hold FIRE: explosive shells for boats, and proximity-fused ones that burst beside aircraft and missiles.' },
  nGun76: { gv: true, ship: true, family: 'Naval', look: 'navyGrey', place: 'front', cat: 'shArms', name: '76 mm Rapid Gun', w: 0.6, h: 5.2, depth: 0.8, mass: 4.5, shape: 'tgun', style: 'naval', flush: true, module: 'breech', hp: 900,
    weapon: { kind: 'tgun', cal: 76, reload: 0.75, ammo: 80, shells: ['he76n', 'hevt76n'], each: 6, naval: true },
    aim: { el: [-15, 85], elRate: 35, pivot: 0.18, disp: 0.25 },
    tier: 2, cost: 4000, desc: 'A 76 mm rapid-fire gun, 80 rounds a minute while you hold FIRE: it reaches about 17 km and its proximity shells bring down aircraft.' },
  nGun127: { gv: true, ship: true, family: 'Naval', look: 'navyGrey', place: 'front', cat: 'shArms', name: '127 mm Naval Gun', w: 0.8, h: 7.2, depth: 1.0, mass: 18, shape: 'tgun', style: 'naval', flush: true, module: 'breech', hp: 1500,
    weapon: { kind: 'tgun', cal: 127, reload: 3, ammo: 20, shells: ['he127', 'sap127', 'hevt127'], each: 25, naval: true },
    aim: { el: [-15, 65], elRate: 20, pivot: 0.18, disp: 0.3 },
    tier: 3, cost: 5000, desc: 'A destroyer\'s 127 mm gun: 20 rounds a minute out to 24 km (20 km takes a minute), explosive, semi-armour-piercing or proximity-fused. 20 ready rounds; a Shell Magazine aboard refills them.' },
  nGun152: { gv: true, ship: true, family: 'Naval', look: 'navyGrey', place: 'front', cat: 'shArms', name: '152 mm Naval Gun', w: 1.0, h: 8.5, depth: 1.2, mass: 30, shape: 'tgun', style: 'naval', flush: true, module: 'breech', hp: 2000,
    weapon: { kind: 'tgun', cal: 152, reload: 6, ammo: 12, shells: ['he152n', 'sap152'], each: 45, naval: true },
    aim: { el: [-10, 45], elRate: 12, pivot: 0.18, disp: 0.3 },
    tier: 3, cost: 6000, desc: 'A cruiser\'s 152 mm gun: slow and heavy, its 45 kg shells reach 28 km and its armour-piercing round goes through 130 mm of belt.' },
  ciws: { gv: true, ship: true, family: 'Naval', look: 'navyGrey', place: 'deck', cat: 'shArms', name: 'Close-In Gun', w: 2.2, h: 4.2, depth: 2.2, mass: 6, shape: 'tkit', style: 'nvCiws', module: 'breech', hp: 800,
    ciws: { range: 1500, rate: 75, ammo: 1500, reload: 30, yaw: [-150, 150], el: [-25, 85], slew: 115, missiles: true, air: true, drones: true },
    tier: 3, cost: 5000, desc: 'A six-barrelled 20 mm gun under a radar dome that fires by itself: 4,500 rounds a minute at missiles, aircraft and drones inside 1.5 km. On by default (CIWS key to hold fire).' },
  asm2: { gv: true, ship: true, family: 'Naval', look: 'navyGrey', place: 'deck', cat: 'shArms', name: 'Twin Anti-ship Missiles', w: 6, h: 1.8, depth: 2.6, mass: 2.6, shape: 'tkit', style: 'nvAsm', module: 'ammo', hp: 600,
    weapon: { kind: 'missile', asm: true, seek: 'sea', label: 'ASM', ammo: 2, range: 18000, speed: 260, turn: 6, dmg: 3000, blast: 12, he: 120, arm: 1, life: 75, each: 700 },
    tier: 2, cost: 5000, desc: 'Two anti-ship missiles in canisters angled up over the bow: each skims the waves 8 m up at 260 m/s to a ship 18 km off and goes in through her side. Fire them at the ship under the crosshair, or ahead at the nearest one.' },
  asm4: { gv: true, ship: true, family: 'Naval', look: 'navyGrey', place: 'deck', cat: 'shArms', name: 'Quad Anti-ship Missiles', w: 6, h: 2.4, depth: 4.6, mass: 5.2, shape: 'tkit', style: 'nvAsm', module: 'ammo', hp: 900,
    weapon: { kind: 'missile', asm: true, seek: 'sea', label: 'ASM', ammo: 4, range: 18000, speed: 260, turn: 6, dmg: 3000, blast: 12, he: 120, arm: 1, life: 75, each: 700 },
    tier: 3, cost: 9000, desc: 'Four anti-ship missiles in two pairs of canisters: sea-skimmers that reach 18 km and burst inside a ship\'s hull. Hit by a shell, they can go up.' },
  vls8: { gv: true, ship: true, family: 'Naval', look: 'navyGrey', place: 'deck', cat: 'shArms', name: 'Vertical Launcher', w: 3.2, h: 2.4, depth: 3.2, mass: 9.2, shape: 'tkit', style: 'nvVls', flush: true, module: 'ammo', hp: 1500,
    weapon: { kind: 'missile', vls: true, seek: 'air', radar: true, label: 'SAM', ammo: 8, range: 12000, speed: 900, accel: 320, burn: 5, vmax: 950, turn: 30, cone: 0.6, dmg: 900, blast: 8, prox: 8, life: 30, missiles: true, each: 600 },
    tier: 3, cost: 9000, desc: 'Eight missile cells set into the deck: their SAMs climb straight out, pitch over and ride a Fire-Control Radar\'s lock to aircraft 12 km off, or to an incoming missile. Lock with the radar (L), then fire.' },
  torpTube: { gv: true, ship: true, family: 'Naval', look: 'navyGrey', place: 'edge', cat: 'shArms', name: 'Torpedo Tubes', w: 3.4, h: 0.8, depth: 1.0, mass: 0.5, shape: 'tkit', style: 'nvTorp', module: 'launcher', hp: 500,
    weapon: { kind: 'torp', label: 'TORP', ammo: 3, speed: 22, range: 8000, depth: 6, seek: 'active', cone: 30, acquire: 1500, dmg: 4000, blast: 12, side: true, each: 230 },
    tier: 2, cost: 3000, desc: 'Three homing torpedoes fired out over the side they stand on: they run 6 m down at 43 knots, look for a ship within 1.5 km and burst under her keel. On a plane they drop into the sea; on land they fire nothing.' },
  nRadarAir: { gv: true, ship: true, family: 'Naval', look: 'navyGrey', place: 'mast', cat: 'shArms', name: 'Air Search Radar', w: 4, h: 1.2, depth: 1.2, mass: 2, shape: 'tradar', style: 'search', module: 'radar', hp: 400,
    searchRadar: { range: 18000, rpm: 15, air: true },
    tier: 2, cost: 3000, desc: 'A big turning radar that shows aircraft and missiles over 100 m up out to 18 km. A sea-skimming missile hides under its horizon until it is about 4 km off. Put it high on a mast.' },
  nRadarFC: { gv: true, ship: true, family: 'Naval', look: 'navyGrey', place: 'mast', cat: 'shArms', name: 'Fire-Control Radar', w: 1.2, h: 1.2, depth: 1.2, mass: 1.2, shape: 'tradar', style: 'track', module: 'radar', hp: 300,
    trackRadar: { range: 14000, cone: 0.5, missiles: true, sea: true }, aim: { el: [-10, 85], elRate: 60, trav: [-180, 180], travRate: 90, pivot: 0.3 },
    tier: 2, cost: 3000, desc: 'A dish that locks an aircraft or an incoming missile (L) for the vertical launcher\'s SAMs, and ranges the guns on a ship: in Realistic aim it is the gunner\'s rangefinder.' },
  nRadarSea: { gv: true, ship: true, family: 'Naval', look: 'navyGrey', place: 'mast', cat: 'shArms', name: 'Surface Search Radar', w: 2.4, h: 0.6, depth: 0.6, mass: 0.8, shape: 'tradar', style: 'search', module: 'radar', hp: 250,
    searchRadar: { range: 14000, rpm: 24, sea: true, lowAir: true }, // (lowAir: and anything under 100 m within 10 km; never `low`, the Drone Radar's mark)
    tier: 1, cost: 2000, desc: 'A turning radar that finds ships over the horizon (14 km from a high mast) and anything low: sea-skimming missiles inside 10 km, helicopters. It shows them on the scope.' },
  decoy: { gv: true, ship: true, family: 'Naval', look: 'navyGrey', place: 'edge', cat: 'shArms', name: 'Decoy Launcher', w: 1.2, h: 1.0, depth: 1.0, mass: 0.6, shape: 'tkit', style: 'nvDecoy', hp: 200,
    weapon: { kind: 'chaff', ammo: 12, flare: true, side: true, each: 15 },
    tier: 1, cost: 1500, desc: 'Rockets that burst 300 m out over the side: a chaff cloud for radar missiles and flares for heat seekers. The countermeasure key fires a pair from every launcher.' },
  // ==== shKit ====
  // [WP5] (inside a hull: drawn by shKit; what flooding, fires and the damage-control party do with them is WP8's)
  bulkhead: { gv: true, ship: true, family: 'Naval', place: 'inside', cat: 'shKit', name: 'Watertight Bulkhead', w: 0.3, h: 2, depth: 2, mass: 1.5, shape: 'tkit', style: 'bulkhead', inner: true, flush: true, bulkhead: true, hp: 800,
    tier: 1, cost: 400, desc: 'A steel wall across the hull: it splits the compartment it stands in, so a hole floods only one side of it.' },
  pump: { gv: true, ship: true, family: 'Naval', place: 'inside', cat: 'shKit', name: 'Salvage Pump', w: 1.2, h: 1.0, depth: 1.0, mass: 1, shape: 'tkit', style: 'pump', inner: true, flush: true, module: 'engine', pump: 0.15, hp: 300,
    tier: 1, cost: 800, desc: 'A big pump that throws 150 litres a second overboard from the worst flooded compartment. Shot to pieces, it stops.' },
  ballast: { gv: true, ship: true, family: 'Naval', place: 'inside', cat: 'shKit', name: 'Fuel and Ballast', w: 3, h: 0.8, depth: 2.5, mass: 10, shape: 'tkit', style: 'ballast', inner: true, flush: true, hp: 2000,
    tier: 1, cost: 100, desc: '10 tonnes of fuel and water low in the hull: it trims her level, brings her down to her marks and makes her steadier.' },
  dcLocker: { gv: true, ship: true, family: 'Naval', place: 'inside', cat: 'shKit', name: 'Damage Control Party', w: 2, h: 2, depth: 2, mass: 1.5, shape: 'tkit', style: 'locker', inner: true, flush: true, hp: 300,
    mods: [{ k: 'crew', role: 'dc', at: [-0.25, 0, -0.25], r: 0.4, hp: 100 }, { k: 'crew', role: 'dc', at: [0.25, 0, -0.25], r: 0.4, hp: 100 },
      { k: 'crew', role: 'dc', at: [-0.25, 0, 0.25], r: 0.4, hp: 100 }, { k: 'crew', role: 'dc', at: [0.25, 0, 0.25], r: 0.4, hp: 100 }],
    tier: 1, cost: 1500, desc: 'Four sailors with pumps, plugs and hoses: they patch holes, fight fires and mend what is broken while she fights on.' },
  magazine: { gv: true, ship: true, family: 'Naval', place: 'inside', cat: 'shKit', name: 'Shell Magazine', w: 4, h: 2.5, depth: 4, mass: 12, shape: 'tkit', style: 'magazine', inner: true, flush: true, module: 'ammo', store: { rounds: 400 }, hp: 1200,
    tier: 2, cost: 1500, desc: '400 shells deep in the hull, feeding every naval gun aboard. Keep it low and well inside: if a fire reaches it, she goes up.' },
  torpDecoy: { gv: true, ship: true, family: 'Naval', place: 'stern', cat: 'shKit', name: 'Torpedo Decoy', w: 1.5, h: 0.6, depth: 0.6, mass: 0.4, shape: 'tkit', style: 'tdecoy', decoy: { torp: true, ammo: 4, life: 60, p: 0.6 }, hp: 150,
    tier: 2, cost: 1000, desc: 'Four noisemakers streamed astern on a cable: with a torpedo in the water, the countermeasure key lets one go, and a homing torpedo near it chases it more often than not.' },
  // ---- the carriers update (docs/ships/CARRIERS.md): a carrier's hull (the C class), her flight deck (the Flight deck
  // tab: decks, catapults, wires, the ski jump, lifts and the Hangar Deck, which carries her air wing), her island and her
  // machinery; and the Tailhook, a plane's (not gv). New fields: deck.fly (a deck planes land and roll on: the flight
  // deck's slabs, sponsons, lifts and the ski jump), deck.ramp ({ ang: °, len: m } the ski jump's curve over its last len
  // m), catapult ({ len: m of track, v: m/s it throws a plane over the deck's speed, cycle: s between launches }), arrest
  // ({ n wires, run: m a caught plane runs out, amax: g at most, ang: ° the landing lane's angle off her centre line (−:
  // toward port), catch: m/s closing over the deck it takes to catch }), skiJump ({ ang, run: m of deck behind it a plane
  // runs, cycle }), acLift (a deck-edge lift), airGroup ({ n aircraft, span, len: m, kg the most each may weigh, kinds,
  // turn: s to repair, refuel and rearm one, stock: the template it carries unless told }), island (a carrier's island:
  // her bridge, to starboard), hook ({ k }: a plane's tailhook). Real ships in comments only (after the Nimitz and Kuznetsov).
  // [C1] (the C class: a 300 m supercarrier's segments, the joint section deck +14, keel −14, 40 m across at the waterline
  // with a flat bottom, the waterline −3 (an 11 m draught); the bow's centre 1 m higher than a midsection's: bottoms level.
  // Their masses take in her fuel, stores, crew and fitting-out: the Nimits floats at her marks)
  hbBowC: { gv: true, ship: true, family: 'Carriers', place: 'keel', cat: 'shHull', name: 'Carrier Bow', w: 60, h: 28, depth: 40, mass: 13000, shape: 'shull', hull: true,
    shull: { cls: 'C', wl: -3, st: [[-30, 14, -14, 20, 19.8, 4], [-12, 14, -14, 20, 19.4, 3.4], [4, 14, -13.5, 18.6, 15.2, 2.4], [16, 14, -10.5, 14, 8.2, 1.8], [24, 14, -6.5, 9, 3.6, 1.4], [30, 14, 0, 3.2, 0.05, 1]],
      ends: { aft: 'joint', fore: 'closed' }, k: 0.22, pump: 0.3, bk: 0.03 },
    armour: { mm: 20, plate: 20, deck: 20, mat: 'steel' }, hp: 90000, breakSpeed: 8,
    tier: 4, cost: 20000, desc: 'The front of an aircraft carrier: 60 m of flared bow that keeps her flight deck dry, 40 m across. Put it on the front of a Carrier Midsection.' },
  hbMidC: { gv: true, ship: true, family: 'Carriers', place: 'keel', cat: 'shHull', name: 'Carrier Midsection', w: 40, h: 28, depth: 40, mass: 10600, shape: 'shull', hull: true,
    shull: { cls: 'C', wl: -3, st: [[-20, 14, -14, 20, 19.8, 4], [20, 14, -14, 20, 19.8, 4]], ends: { aft: 'joint', fore: 'joint' }, k: 0.22, pump: 0.3, bk: 0.03 },
    armour: { mm: 20, min: 20, max: 150, plate: 20, deck: 20, mat: 'steel', belt: { y: [-6, 1] } }, hp: 80000, breakSpeed: 8,
    tier: 4, cost: 12000, desc: 'A 40 m length of carrier hull, 40 m across and 28 deep: her machinery, hangars, fuel and a watertight compartment of its own. Its side can carry an armour belt.' },
  hbSternC: { gv: true, ship: true, family: 'Carriers', place: 'keel', cat: 'shHull', name: 'Carrier Stern', w: 40, h: 28, depth: 40, mass: 7600, shape: 'shull', hull: true,
    shull: { cls: 'C', wl: -3, st: [[-20, 14, -7.5, 19, 15.5, 6], [-6, 14, -13, 19.8, 19.2, 4.6], [20, 14, -14, 20, 19.8, 4]], ends: { aft: 'closed', fore: 'joint' }, k: 0.22, pump: 0.3, bk: 0.03 },
    armour: { mm: 20, plate: 20, deck: 20, mat: 'steel' }, hp: 70000, breakSpeed: 8,
    tier: 4, cost: 15000, desc: 'The back of an aircraft carrier: a wide transom over a flat run for three or four big propellers and two rudders.' },
  // ==== shAir ====
  flightDeck: { gv: true, ship: true, family: 'Carriers', place: 'fdeck', cat: 'shAir', name: 'Flight Deck', w: 40, h: 1.2, depth: 40, mass: 700, shape: 'tkit', style: 'fdeck', hp: 20000,
    deck: { hl: 20, hw: 20, fly: true }, armour: { mm: 25, mat: 'steel' },
    tier: 4, cost: 3000, desc: 'A 40 by 40 m slab of armoured flight deck, its non-skid, lines and lights: lay them end to end along her top. Planes land and roll on it while she steams.' },
  deckSponson: { gv: true, ship: true, family: 'Carriers', place: 'fdeck', cat: 'shAir', name: 'Deck Sponson', w: 40, h: 1.2, depth: 16, mass: 300, shape: 'tkit', style: 'fdeck', hp: 9000,
    deck: { hl: 20, hw: 8, fly: true }, armour: { mm: 15, mat: 'steel' },
    tier: 4, cost: 1500, desc: 'A 16 m wide strip of flight deck that hangs out over her side: the angled landing lane to port, or room for parked aircraft to starboard.' },
  catapult: { gv: true, ship: true, family: 'Carriers', place: 'fdeck', cat: 'shAir', name: 'Steam Catapult', w: 90, h: 0.2, depth: 1.5, mass: 200, shape: 'tkit', style: 'catapult', hp: 3000,
    catapult: { len: 85, v: 72, cycle: 30 },
    tier: 4, cost: 5000, desc: 'An 85 m steam catapult flush in the flight deck, its blast deflector at the back: it throws a plane off her bow at 72 m/s more than her own speed. One launch every 30 s.' },
  arrestGear: { gv: true, ship: true, family: 'Carriers', place: 'fdeck', cat: 'shAir', name: 'Arresting Wires', w: 40, h: 0.2, depth: 30, mass: 150, shape: 'tkit', style: 'arrest', hp: 2500,
    arrest: { n: 4, run: 95, amax: 3.8, ang: -9, catch: 12 },
    tier: 4, cost: 4000, desc: 'Four wires across the angled landing lane, aft: a plane landing on with its gear down is caught and stopped in about 90 m. With a Tailhook it is caught at full throttle too.' },
  skiJump: { gv: true, ship: true, family: 'Carriers', place: 'fdeck', cat: 'shAir', name: 'Ski Jump', w: 36, h: 6, depth: 30, mass: 900, shape: 'tkit', style: 'skiJump', hp: 12000,
    deck: { hl: 18, hw: 15, fly: true, ramp: { ang: 15, len: 36 } }, skiJump: { ang: 15, run: 180, cycle: 40 },
    tier: 4, cost: 5000, desc: 'A ramp curving up 15° at her bow: a plane with enough thrust runs 180 m up it under its own power and is thrown into a climb. No catapult needed, but a heavy plane needs full afterburner.' },
  acLift: { gv: true, ship: true, family: 'Carriers', place: 'fdeck', cat: 'shAir', name: 'Aircraft Lift', w: 20, h: 1.2, depth: 16, mass: 150, shape: 'tkit', style: 'acLift', hp: 5000,
    deck: { hl: 10, hw: 8, fly: true }, acLift: true,
    tier: 4, cost: 2500, desc: 'A lift at the deck\'s edge that brings aircraft up from her hangar and takes them down again. Planes can stand on it too.' },
  hangarDeck: { gv: true, ship: true, family: 'Carriers', place: 'inside', cat: 'shAir', name: 'Hangar Deck', w: 40, h: 8, depth: 30, mass: 1500, shape: 'tkit', style: 'hangarDeck', inner: true, flush: true, module: 'fuel', hp: 15000,
    airGroup: { n: 6, span: 20, len: 22, kg: 36000, kinds: ['plane', 'heli'], turn: 45, stock: 'fs35c' },
    tier: 4, cost: 6000, desc: 'A hangar inside her hull for six aircraft (planes or helicopters up to 20 m across, 22 m long and 36 t), with their fuel and weapons: each is repaired, refuelled and rearmed in 45 s. Pick what it carries in the builder.' },
  carrierIsland: { gv: true, ship: true, family: 'Carriers', place: 'super', cat: 'shSuper', name: 'Carrier Island', w: 30, h: 20, depth: 12, mass: 900, control: 1, island: true, shape: 'tkit', style: 'bridgeL', hp: 20000,
    armour: { mm: 10, mat: 'steel' },
    mods: [{ k: 'crew', role: 'driver', at: [0.3, 0.3, -0.1], r: 0.45, hp: 100 }, { k: 'crew', role: 'commander', at: [0.3, 0.3, 0.1], r: 0.45, hp: 100 },
      { k: 'crew', role: 'gunner', at: [0, 0, -0.2], r: 0.45, hp: 100 }, { k: 'crew', role: 'radio', at: [0, 0, 0.2], r: 0.45, hp: 100 },
      { k: 'crew', role: 'gunner', at: [-0.2, -0.2, -0.2], r: 0.45, hp: 100 }, { k: 'crew', role: 'gunner', at: [-0.2, -0.2, 0.2], r: 0.45, hp: 100 },
      { k: 'crew', role: 'gunner', at: [-0.3, 0.1, -0.2], r: 0.45, hp: 100 }, { k: 'crew', role: 'gunner', at: [-0.3, 0.1, 0.2], r: 0.45, hp: 100 }],
    tier: 4, cost: 6000, desc: 'A carrier\'s island, at the starboard edge of her deck: the bridge, flight control over the deck and her funnel, with radar mounts on top. Eight aboard: the helmsman, the captain, the radio and five gunners.' },
  steamPlant: { gv: true, ship: true, family: 'Carriers', place: 'inside', cat: 'shDrive', name: 'Carrier Steam Plant', w: 14, h: 8, depth: 10, mass: 3000, shape: 'tkit', style: 'engine', inner: true, flush: true, module: 'engine', hp: 8000,
    engine: { kw: 75000, fuel: 'turbine', spool: 25 },
    tier: 4, cost: 8000, desc: 'A 75,000 kW plant (boilers or a reactor) and its steam turbines: four of them drive a supercarrier at 30 knots. 25 s to full power. Put it low inside her hull.' },
  screwXL: { gv: true, ship: true, family: 'Carriers', place: 'stern', cat: 'shDrive', name: 'Carrier Propeller', w: 1.6, h: 6.4, depth: 6.4, mass: 60, shape: 'tkit', style: 'screw', hp: 4000,
    screw: { D: 6.4, eta: 0.7, astern: 0.9 },
    tier: 4, cost: 3000, desc: 'A 6.4 m five-bladed propeller for a carrier: hang four of them well under her stern.' },
  rudderXL: { gv: true, ship: true, family: 'Carriers', place: 'stern', cat: 'shDrive', name: 'Carrier Rudder', w: 6, h: 7, depth: 0.7, mass: 50, shape: 'tkit', style: 'rudder', hp: 5000,
    foil: { kind: 'rudder', area: 40, ar: 1.6, n: 'z', max: 35, chord: 6, load: 12000 },
    tier: 4, cost: 2000, desc: 'A huge spade rudder, 35° each way: two of them, each behind a pair of propellers, turn a carrier.' },
  // the plane's: a hook under its tail (not a ship part: no gv). It lowers with the gear and catches a carrier's wires at
  // any throttle (carrier.js)
  tailhook: { family: 'Carriers', cat: 'airGear', name: 'Tailhook', w: 0.3, h: 2.2, depth: 0.3, mass: 0.08, shape: 'hook', hook: { k: 1.3 }, breakSpeed: 9, tier: 2, cost: 800,
    desc: 'A hook under the tail that comes down with the gear: on a carrier the wires catch it even at full throttle (land on at full power, so a miss is a go-round), it stops the plane in a shorter run, and the gear takes a harder landing on her deck.' },
};
for (const k in PARTS) {
  const d = PARTS[k];
  d.type = k;
  d.maxTemp = d.maxTemp || 2000;
  if (d.solid) d.cost = d.cost || 2000;
}

// The tech tiers a part's (and a template's) `tier` counts in, basic to advanced: data, as each part's `cost` is (a
// multiplayer battle's budget prices a design by it); nothing is locked by tier.
const TIERS = [
  { name: 'Basic rocketry', cost: 0 },
  { name: 'Orbital flight', cost: 20000 },
  { name: 'Heavy lifting', cost: 60000 },
  { name: 'Deep space', cost: 150000 },
  { name: 'Advanced propulsion', cost: 400000 },
];

function partDryKg(def) { return def.mass * 1000; }
function partFuelKg(def) { return (def.fuel || 0) * 1000; }
function partStoreKg(def) { const w = def.weapon; return w ? w.ammo * (w.each || 0) : 0; } // bombs, missiles and rounds on board
function partKg(p) { return (p.mm == null ? p.def.mass : armourMassT(p.def, p.mm)) * 1000 + p.fuel + (p.store || 0); }
// Armour thickness (def.armour; the ground update). A part's p.mm is the nominal thickness the player dialled (5 mm steps
// within its range; none: the catalogue's). Each face is mm × its edge factor (outline edges i -> i+1, a box's
// [bottom, front, top, rear]), both z faces mm × z, a round part's side by bearing and its roof (round: {f, s, r, t}).
// Thicker plate weighs its steel (7.85 t/m³ per metre; composite 0.45 of that) and costs $400 a tonne ($900 composite).
function cleanMm(v, def) {
  const a = def && def.armour;
  if (!a || a.min == null || a.max == null || !Number.isFinite(v)) return undefined;
  return clamp(Math.round(v / 5) * 5, a.min, a.max);
}
const BOX_OUTLINE = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]];
const MM_MASS = new Map(); // def -> t per mm (worked out once)
function massPerMm(def) {
  let k = MM_MASS.get(def);
  if (k != null) return k;
  const a = def.armour, w = def.w, h = def.h, d = partDepth({ def });
  let A = 0;
  const belt = def.shull && a.belt && (Array.isArray(a.belt) ? a.belt : a.belt.y); // [WP8]
  if (belt) A = 2 * w * Math.abs(belt[1] - belt[0]); // ([WP8] a ship's armour belt: its band along both sides is what the dial thickens)
  else if (a.round) { const R = a.round, r = w / 2; A = Math.PI * w * h * ((R.f ?? 1) + 2 * (R.s ?? 1) + (R.r ?? 1)) / 4 + Math.PI * r * r * (R.t ?? 1); }
  else if (a.slab) A = w * d; // (a solid plate, thin in h: one sheet, though each face is hit at its full thickness)
  else {
    const o = def.outline || BOX_OUTLINE, n = o.length, open = a.open || [];
    let area = 0;
    for (let i = 0; i < n; i++) {
      const [x0, y0] = o[i], [x1, y1] = o[(i + 1) % n];
      area += (x0 * y1 - x1 * y0) / 2;
      if (!open.includes(i)) A += Math.hypot((x1 - x0) * w, (y1 - y0) * h) * d * (a.edge ? a.edge[i] ?? 1 : 1);
    }
    A += 2 * Math.abs(area) * w * h * (a.z ?? 1);
  }
  k = 7.85e-3 * (a.mat === 'composite' ? 0.45 : 1) * A;
  MM_MASS.set(def, k);
  return k;
}
// ---------------------------------------------------------------- real parts (the tank models' second pass)
// A stock vehicle's own hull and turret, shaped after the real machine (def.real). Its hit and clash shape is a solid of
// convex pieces, each the hull of its points (realSolid): what TankModels draws is what shells meet. Its outline (the
// side silhouette) still drives the 2D art, the builder's armour view and dial, the mass of its plate and every check
// that reads an outline; each face of the solid takes its thickness from the outline edge it faces (or the sides, EZ),
// so the dial thickens all of it. Old parts are untouched: the stock vehicles moved onto these.
// A hull: P its side profile (metres, convex, any origin), zl the lower hull's half width between the tracks, sp the
// sponsons over them { zo (half width at their foot), yf (their foot: the tracks' tops, in P's frame), k (the side's lean,
// metres in a metre up) }. A turret: rings [y, xf, xb, zs, nf, nb] up from its base (metres; the ring's axis at x = 0, a
// superellipse plan: forward xf, back xb, half width zs, exponents nf in front and nb behind), its axis kept at the part's
// ring.x offset (real.ax: the axis's x in the part's frame).
function hull2(P) { // the convex hull of 2D points, counter-clockwise
  const S = P.map((p) => [p[0], p[1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]), cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const p of S) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 1e-9) lo.pop(); lo.push(p); }
  for (let i = S.length - 1; i >= 0; i--) { const p = S[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 1e-9) up.pop(); up.push(p); }
  lo.pop(); up.pop();
  return lo.concat(up);
}
function simplify2(P, deg) { // drop the corners of a convex polygon that turn less than deg
  const out = P.slice();
  for (let again = true; again && out.length > 4;) {
    again = false;
    for (let i = 0; i < out.length && out.length > 4; i++) {
      const a = out[(i + out.length - 1) % out.length], b = out[i], c = out[(i + 1) % out.length];
      const t = Math.abs(Math.atan2((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]), (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1])));
      if (t < (deg * Math.PI) / 180) { out.splice(i, 1); again = true; i--; }
    }
  }
  return out;
}
// The convex hull of 3D points as its face planes [nx, ny, nz, c] (n·p <= c inside; coplanar faces merged), by
// incremental insertion. Small inputs (tens to a few hundred points), worked out once per def.
function hull3(pts) {
  const P = pts, n = P.length, eps = 1e-7;
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], crs = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dt = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const face = (a, b, c) => { const nn = crs(sub(P[b], P[a]), sub(P[c], P[a])), l = Math.hypot(nn[0], nn[1], nn[2]) || 1; const N = [nn[0] / l, nn[1] / l, nn[2] / l]; return { v: [a, b, c], n: N, c: dt(N, P[a]) }; };
  // a first tetrahedron
  let i0 = 0, i1 = -1, i2 = -1, i3 = -1;
  for (let i = 1; i < n; i++) if (Math.hypot(...sub(P[i], P[i0])) > 1e-6) { i1 = i; break; }
  for (let i = 1; i < n && i1 >= 0; i++) { const c = crs(sub(P[i1], P[i0]), sub(P[i], P[i0])); if (Math.hypot(...c) > 1e-6) { i2 = i; break; } }
  for (let i = 1; i < n && i2 >= 0; i++) { const f = face(i0, i1, i2); if (Math.abs(dt(f.n, P[i]) - f.c) > 1e-6) { i3 = i; break; } }
  if (i3 < 0) return [];
  let F = [face(i0, i1, i2), face(i0, i2, i3), face(i0, i3, i1), face(i1, i3, i2)];
  const cen = [0, 1, 2].map((k) => (P[i0][k] + P[i1][k] + P[i2][k] + P[i3][k]) / 4);
  F = F.map((f) => (dt(f.n, cen) > f.c ? face(f.v[0], f.v[2], f.v[1]) : f));
  for (let i = 0; i < n; i++) {
    if (i === i0 || i === i1 || i === i2 || i === i3) continue;
    const vis = F.filter((f) => dt(f.n, P[i]) - f.c > eps);
    if (!vis.length) continue;
    const E = new Map();
    for (const f of vis) for (let k = 0; k < 3; k++) { const a = f.v[k], b = f.v[(k + 1) % 3], key = a + ',' + b, rk = b + ',' + a; if (E.has(rk)) E.delete(rk); else E.set(key, [a, b]); }
    F = F.filter((f) => !vis.includes(f));
    for (const [a, b] of E.values()) F.push(face(a, b, i));
  }
  const out = [];
  for (const f of F) if (!out.some((g) => g[0] * f.n[0] + g[1] * f.n[1] + g[2] * f.n[2] > 1 - 1e-6 && Math.abs(g[3] - f.c) < 1e-5)) out.push([f.n[0], f.n[1], f.n[2], f.c]);
  return out;
}
// the outline edges' roles by their outward normals (the hull's: floor, lower, glacis, roof, rear; a turret's: floor,
// front, roof, rear) and the factor each takes of the nominal plate
function realRoles(o, w, h, turret) {
  const R = [];
  for (let i = 0; i < o.length; i++) {
    const P = o[i], Q = o[(i + 1) % o.length], nx = (Q[1] - P[1]) * h, ny = (P[0] - Q[0]) * w, l = Math.hypot(nx, ny) || 1, x = nx / l, y = ny / l;
    R.push(y < -0.94 ? 'floor' : y > 0.94 ? 'roof' : x > 0 ? (turret ? 'front' : y > 0 ? 'glacis' : 'lower') : 'rear');
  }
  return R;
}
// A real turret's ring (its plan at one height, about the ring's axis): [y, xf, xb, zs, nf, nb] a superellipse (forward xf,
// back xb, half width zs, its exponents in front and behind), or [y, 'p', [[x, z], ...]] a convex polygon's half from the
// front (z = 0) round to the back (z = 0, its other half mirrored). Its radius at polar angle a, and its points.
function realRingR(r, a) {
  const c = Math.cos(a), s = Math.sin(a);
  if (r[1] === 'p') {
    const H = r[2], zs = Math.abs(s), sg = s < 0 ? -1 : 1;
    for (let i = 0; i + 1 < H.length; i++) { // (the ray from the axis meets the half it points into: z >= 0, mirrored)
      const [ax, az] = H[i], [bx, bz] = H[i + 1], ex = bx - ax, ez = bz - az, den = c * ez - zs * ex;
      if (Math.abs(den) < 1e-12) continue;
      const tt = (ax * ez - az * ex) / den, u = Math.abs(ex) > Math.abs(ez) ? (c * tt - ax) / ex : (zs * tt - az) / ez;
      if (tt > 0 && u >= -1e-9 && u <= 1 + 1e-9) return tt;
    }
    return 0;
  }
  const [, xf, xb, zz, nf, nb] = r, X = c >= 0 ? xf : xb, n = c >= 0 ? nf || 2.4 : nb || nf || 2.4;
  return 1 / Math.pow(Math.pow(Math.abs(c) / X, n) + Math.pow(Math.abs(s) / zz, n), 1 / n);
}
function realRingPts(r, N) {
  if (r[1] === 'p') { const H = r[2]; return H.map(([x, z]) => [x, r[0], z]).concat(H.slice(1, -1).reverse().map(([x, z]) => [x, r[0], -z])); }
  return Array.from({ length: N }, (_, i) => { const a = (i / N) * 2 * Math.PI, R = realRingR(r, a); return [Math.cos(a) * R, r[0], Math.sin(a) * R]; });
}
// Make a real part's def: its size, outline, armour factors and pieces from o (see above). Its pieces' points are in
// the part's own frame (centred on its box).
function realPart(base, o) {
  const d = Object.assign({ gv: true, real: null }, base), mm = o.mm;
  let pieces, xs = [], ys = [], zmax = 0, ax = 0;
  if (o.P) { // a hull: blocks, each a convex profile at a half width (a block with sponsons in three bands); its outline o.P
    const P = o.P, x0 = Math.min(...P.map((p) => p[0])), x1 = Math.max(...P.map((p) => p[0])), y0 = Math.min(...P.map((p) => p[1])), y1 = Math.max(...P.map((p) => p[1]));
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, sh = (Q) => Q.map(([x, y]) => [x - cx, y - cy]);
    const clip = (C, yc, keepBelow) => { // a convex profile clipped at yc
      const out = [];
      for (let i = 0; i < C.length; i++) {
        const A = C[i], B = C[(i + 1) % C.length], ia = keepBelow ? A[1] <= yc : A[1] >= yc, ib = keepBelow ? B[1] <= yc : B[1] >= yc;
        if (ia) out.push(A);
        if (ia !== ib) { const u = (yc - A[1]) / (B[1] - A[1]); out.push([A[0] + (B[0] - A[0]) * u, yc]); }
      }
      return out;
    };
    const prismOf = (C, zf) => C.flatMap(([x, y]) => [[x, y, -zf(y)], [x, y, zf(y)]]);
    // each block's half width by height: knots [y, z] (two at one y: a step), straight between, flat past the ends; a
    // sponson { zo, yf, k } is a step out at yf and a lean back in by k a metre
    const knots = (B) => {
      if (B.zs) return B.zs.map(([y, z]) => [y - cy, z]);
      if (!B.sp) return [[0, B.z]];
      const { zo, yf, k } = B.sp, Y = yf - cy;
      return k > 0 ? [[Y, B.z], [Y, zo], [Y + (zo - B.z) / k, B.z]] : [[Y, B.z], [Y, zo]];
    };
    const blocks = (o.blocks || [{ P: o.P, z: o.zl, sp: o.sp }]).map((B) => ({ P: sh(hull2(B.P)), zs: knots(B) }));
    pieces = [];
    for (const B of blocks) {
      const Z = B.zs, band = (ya, yb, za, zb) => { let C = B.P; if (ya > -Infinity) C = clip(C, ya, false); if (yb < Infinity) C = clip(C, yb, true); if (C.length >= 3 && Math.max(...C.map((p) => p[1])) - Math.min(...C.map((p) => p[1])) > 1e-6) pieces.push(prismOf(C, (y) => (yb > ya && Number.isFinite(yb - ya) ? za + ((zb - za) * (y - ya)) / (yb - ya) : za))); };
      band(-Infinity, Z[0][0], Z[0][1], Z[0][1]);
      for (let i = 0; i + 1 < Z.length; i++) if (Z[i + 1][0] > Z[i][0] + 1e-9) band(Z[i][0], Z[i + 1][0], Z[i][1], Z[i + 1][1]);
      band(Z[Z.length - 1][0], Infinity, Z[Z.length - 1][1], Z[Z.length - 1][1]);
    }
    d.w = +(x1 - x0).toFixed(4); d.h = +(y1 - y0).toFixed(4); d.depth = 2 * (o.zl || Math.max(...blocks.flatMap((B) => B.zs.map((q) => q[1]))));
    d.outline = sh(P).map(([x, y]) => [+(x / d.w).toFixed(4), +(y / d.h).toFixed(4)]);
    const one = blocks.length === 1 && !o.blocks;
    d.real = { look: o.look, kind: 'hull', x0, pieces, blocks: one ? null : blocks, sp: one && o.sp ? { zo: o.sp.zo, yf: o.sp.yf - cy, k: o.sp.k } : null, zl: o.zl || d.depth / 2, cy };
  } else { // a turret: the hull of its rings (and its collar, a piece of its own)
    const N = o.N || 48, rings = o.rings;
    const raw = rings.map((r) => realRingPts(r, N)), col = o.collar ? o.collar.map((r) => realRingPts(r, N)) : [];
    const all = raw.flat().concat(col.flat()), x0 = Math.min(...all.map((p) => p[0])), x1 = Math.max(...all.map((p) => p[0])), y0 = Math.min(...all.map((p) => p[1])), y1 = Math.max(...all.map((p) => p[1]));
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, mv = (P) => P.map(([x, y, z]) => [x - cx, y - cy, z]);
    zmax = Math.max(...all.map((p) => Math.abs(p[2])));
    ax = -cx;
    pieces = [mv(raw.flat())];
    if (col.length) pieces.push(mv(col.flat()));
    d.w = +(x1 - x0).toFixed(4); d.h = +(y1 - y0).toFixed(4); d.depth = +(2 * zmax).toFixed(4);
    const S = simplify2(hull2(mv(all).map((p) => [p[0], p[1]])), 9);
    d.outline = S.map(([x, y]) => [+(x / d.w).toFixed(4), +(y / d.h).toFixed(4)]);
    const yS = (r) => [r[0] - cy, ...r.slice(1)];
    d.real = { look: o.look, kind: 'turret', pieces, spec: rings.map(yS), collar: o.collar ? o.collar.map(yS) : null, ax, N, cy, open: o.open || 0 };
  }
  const roles = realRoles(d.outline, d.w, d.h, !o.P), top = o.top ?? (o.P ? mm.glacis : mm.front); // (top: the plate the dial reads, else the glacis or the front)
  d.armour = Object.assign({ mm: top, min: o.min ?? Math.max(10, top - 40), max: o.max ?? top + 60, mat: o.mat || 'steel' }, o.armour || {});
  d.armour.edge = roles.map((r, i) => +(((o.mmEdge && o.mmEdge[i] != null ? o.mmEdge[i] : mm[r] ?? top) || 0) / top).toFixed(3));
  d.armour.z = +(mm.side / top).toFixed(3);
  if (o.open) { d.armour.open = roles.map((r, i) => (r === 'roof' ? i : -1)).filter((i) => i >= 0); d.armour.edge = d.armour.edge.map((e, i) => (roles[i] === 'roof' ? 0 : e)); } // (an open turret: no roof)
  return d;
}
const REAL_SOLID = new Map();
// A real part's solid: its pieces' face planes, each tagged with the outline edge it takes its plate from (EZ = -1: the
// sides), and the radius about its centre (for the bounding sphere)
function realSolid(d) {
  let S = REAL_SOLID.get(d);
  if (S) return S;
  const o = d.outline, w = d.w, h = d.h, E = o.map((P, i) => { const Q = o[(i + 1) % o.length], nx = (Q[1] - P[1]) * h, ny = (P[0] - Q[0]) * w, l = Math.hypot(nx, ny) || 1; return [nx / l, ny / l]; });
  let R = 0;
  const P = o.map(([fx, fy]) => [fx * w, fy * h]), segD = (x, y, i) => { const A = P[i], B = P[(i + 1) % P.length], ex = B[0] - A[0], ey = B[1] - A[1], u = clamp(((x - A[0]) * ex + (y - A[1]) * ey) / (ex * ex + ey * ey || 1), 0, 1); return Math.hypot(A[0] + ex * u - x, A[1] + ey * u - y); };
  const pieces = d.real.pieces.map((pts) => {
    for (const p of pts) R = Math.max(R, Math.hypot(p[0], p[1], p[2]));
    return hull3(pts).map(([nx, ny, nz, c]) => {
      let tag = -1;
      if (Math.abs(nz) <= 0.55) { // (the outline edge facing its way, the nearest of those that do to the face's middle)
        const l = Math.hypot(nx, ny) || 1, on = pts.filter((p) => Math.abs(nx * p[0] + ny * p[1] + nz * p[2] - c) < 1e-5), mx = on.reduce((s, p) => s + p[0], 0) / (on.length || 1), my = on.reduce((s, p) => s + p[1], 0) / (on.length || 1);
        const al = E.map(([ex, ey]) => (nx * ex + ny * ey) / l), top = Math.max(...al);
        let bd = Infinity;
        al.forEach((s, i) => { if (s >= top - 0.12) { const dd = segD(mx, my, i) - s * 0.05; if (dd < bd) { bd = dd; tag = i; } } });
      }
      return [nx, ny, nz, c, tag];
    });
  });
  S = { pieces, R: R + 0.05 };
  REAL_SOLID.set(d, S);
  return S;
}
// The real parts themselves, one hull and turret (and a ring set flush in the roof) for each stock vehicle. Plate
// thicknesses keep each vehicle's balance (the old parts' figures, face by face); the shapes and angles are the real
// machine's, from its drawings and photographs (metres: x from the hull's tail, y from the ground; a turret's about its
// ring's axis, y up from its foot). realOf takes everything else (crew, modules, mass, cost) from the part it replaces.
const REAL_KEEP = new Set(['w', 'h', 'depth', 'outline', 'armour', 'round', 'type', 'maxTemp', 'name', 'desc', 'shape']);
function realOf(old, over, spec) {
  const D = PARTS[old], base = {};
  for (const k in D) if (!REAL_KEEP.has(k)) base[k] = JSON.parse(JSON.stringify(D[k]));
  base.shape = D.shape === 'thull' ? 'thull' : 'tturret';
  if (D.armour) spec = Object.assign({ mat: D.armour.mat, min: D.armour.min, max: D.armour.max, armour: D.armour.heat != null ? { heat: D.armour.heat } : undefined }, spec);
  const d = realPart(Object.assign(base, over), spec);
  if (spec.roof) d.real.roof = spec.roof.map(([kd, x, z, r, hg]) => [kd, +((x + d.real.ax) / d.w).toFixed(4), +(z / d.depth).toFixed(4), r, hg]); // (GV_ROOF's form)
  return d;
}
const flushRing = (old, name, w) => Object.assign(JSON.parse(JSON.stringify(PARTS[old])), { name, h: 0.08, w, depth: w, realBase: old,
  desc: name.replace(/ Turret Ring$/, '') + '\'s turret ring, set flush in its roof. ' + PARTS[old].desc.replace(/ Lay it flat on the hull roof[^.]*\./, '') });
// a convex half plan [[x, z], ...] (front to back, z >= 0) moved in by e (its plates leaning in), or scaled
function pin(H, e) {
  const F = H.concat(H.slice(1, -1).reverse().map(([x, z]) => [x, -z])), n = F.length, L = [];
  for (let i = 0; i < n; i++) { const A = F[i], B = F[(i + 1) % n], dx = B[0] - A[0], dz = B[1] - A[1], l = Math.hypot(dx, dz) || 1, nx = dz / l, nz = -dx / l; L.push([A[0] - nx * e, A[1] - nz * e, dx, dz]); }
  // (F runs clockwise in x-z seen from above: out is (dz, -dx); each vertex where its two moved edges meet)
  const out = F.map((_, i) => { const a = L[(i + n - 1) % n], b = L[i], den = a[2] * b[3] - a[3] * b[2]; if (Math.abs(den) < 1e-12) return [b[0], b[1]]; const u = ((b[0] - a[0]) * b[3] - (b[1] - a[1]) * b[2]) / den; return [a[0] + a[2] * u, a[1] + a[3] * u]; });
  return out.slice(0, H.length).map(([x, z], i) => [+x.toFixed(4), i === 0 || i === H.length - 1 ? 0 : +z.toFixed(4)]);
}
const psc = (H, kx, kz) => H.map(([x, z]) => [x * kx, z * (kz ?? kx)]);
const P_TIGER = [[1.0, 0], [1.0, 0.92], [0.78, 1.14], [0.15, 1.2], [-0.55, 1.15], [-1.05, 0.95], [-1.38, 0.55], [-1.45, 0]];
const P_M18 = [[0.98, 0], [0.98, 0.5], [0.62, 0.98], [-0.55, 1.02], [-1.2, 0.88], [-1.62, 0.62], [-1.62, 0]];
const P_M1 = [[1.5, 0], [1.5, 0.56], [1.12, 1.56], [0.25, 1.64], [-1.6, 1.58], [-2.45, 1.32], [-2.45, 0]];
const P_SPAA = [[1.08, 0], [1.08, 0.98], [0.78, 1.4], [-1.42, 1.42], [-1.62, 1.12], [-1.62, 0]];
const P_GEP = [[1.18, 0], [1.18, 0.9], [0.9, 1.2], [-1.4, 1.22], [-1.6, 1.02], [-1.6, 0]];
const P_OSA = [[1.25, 0], [1.25, 0.85], [0.95, 1.2], [-1.0, 1.22], [-1.35, 0.92], [-1.35, 0]];
const REAL_PARTS = {
  // ---- TK-34 (the T-34-85): a 6.1 m hull, its glacis 60° from upright, the lower plate 53°, the rear plates 47° and 45°,
  // the sponsons' sides 40° over 0.5 m tracks, 0.4 m off the ground; a cast turret 2.8 m long with its overhanging bustle
  hullTK34: realOf('hullMedium', { name: 'TK-34 Hull', desc: 'The TK-34\'s own hull: a long glacis laid back at 60°, sponsons sloping in over the tracks, a driver and a radio operator up front, 20 shells and two fuel tanks inside.' },
    { look: 't34', P: [[0.55, 0.4], [5.37, 0.4], [6.1, 0.95], [4.84, 1.68], [0.68, 1.68], [0, 0.95]], zl: 1.0, sp: { zo: 1.5, yf: 1.0, k: 0.84 },
      mm: { glacis: 55, lower: 60, roof: 20, floor: 18, rear: 41, side: 40 } }),
  turretTK34: realOf('turretCast', { name: 'TK-34 Turret', desc: 'The TK-34\'s long cast turret, its bustle hanging out over the engine deck: a gunner, a commander and a loader, and 16 shells in its back.' },
    { look: 't34', collar: [[0, 0.95, 0.97, 0.95, 2.1], [0.08, 0.97, 0.99, 0.97, 2.1]],
      rings: [[0.05, 1.07, 1.57, 1.03, 2.3, 3.4], [0.12, 1.13, 1.64, 1.07, 2.3, 3.4], [0.52, 1.15, 1.68, 1.06, 2.35, 3.5], [0.65, 1.11, 1.64, 1.02, 2.4, 3.5], [0.7, 1.05, 1.59, 0.97, 2.5, 3.6], [0.72, 0.98, 1.54, 0.91, 2.6, 3.6]],
      mm: { front: 90, side: 58, rear: 50, roof: 20, floor: 20 },
      roof: [['cupola', -0.3, -0.45, 0.34, 0.2], ['hatch', 0.08, 0.42, 0.27, 0.04], ['vent', -0.75, -0.15, 0.12, 0.07], ['vent', -0.75, 0.15, 0.12, 0.07], ['scope', 0.5, -0.42, 0.06, 0.08], ['scope', 0.5, 0.42, 0.06, 0.08]] }),
  ringTK34: flushRing('ringM', 'TK-34 Turret Ring', 1.9),
  // ---- MS-4 (the M4A3 Sherman): a tall 5.84 m hull, upright sponsons the full 2.62 m width, the 47° glacis over a
  // rounded transmission housing; a round cast turret with a bustle, the rotor shield in front
  hullMS4: realOf('hullMedium', { name: 'MS-4 Hull', desc: 'The MS-4\'s tall hull: a 47° glacis over its rounded transmission housing, upright sponsons over the tracks, a driver and a co-driver up front.' },
    { look: 'm4', P: [[0.55, 0.43], [5.0, 0.43], [5.45, 0.6], [5.72, 0.85], [5.84, 1.12], [5.0, 1.9], [0.25, 1.9], [0, 1.65], [0, 1.05], [0.2, 0.6]], zl: 0.8, sp: { zo: 1.31, yf: 1.02, k: 0 },
      mm: { glacis: 55, lower: 61, roof: 20, floor: 18, rear: 41, side: 40 } }),
  turretMS4: realOf('turretCast', { name: 'MS-4 Turret', desc: 'The MS-4\'s round cast turret with its bustle: a gunner, a commander and a loader, and 16 shells in its back.' },
    { look: 'm4', collar: [[0, 0.9, 0.92, 0.9, 2.0], [0.06, 0.92, 0.94, 0.92, 2.0]],
      rings: [[0.04, 0.95, 1.2, 0.94, 2.0, 2.3], [0.15, 1.0, 1.32, 0.98, 2.0, 2.4], [0.45, 0.98, 1.34, 0.98, 2.0, 2.4], [0.65, 0.88, 1.28, 0.92, 2.0, 2.4], [0.78, 0.7, 1.16, 0.8, 2.1, 2.4], [0.82, 0.55, 1.05, 0.7, 2.2, 2.4]],
      mm: { front: 90, side: 58, rear: 50, roof: 20, floor: 20 },
      roof: [['cupola', -0.35, 0.42, 0.3, 0.18], ['hatch', -0.3, -0.42, 0.26, 0.04], ['vent', -0.85, 0, 0.1, 0.06], ['scope', 0.4, -0.4, 0.06, 0.08], ['scope', 0.4, 0.4, 0.06, 0.08]] }),
  ringMS4: flushRing('ringM', 'MS-4 Turret Ring', 1.9),
  // ---- Tygr I (the Tiger I): a 6.32 m hull, its superstructure a box overhanging the tracks with an upright 100 mm
  // front plate, the nose plates below; the horseshoe turret, one bent plate round its sides and back, its front flat
  hullTygr: realOf('hullHeavy', { name: 'Tygr I Hull', desc: 'The Tygr\'s hull: a box superstructure over the tracks, its 100 mm front plates upright, the nose stepped out below; a driver and a radio operator up front.' },
    { look: 'tiger', P: [[0.35, 0.47], [5.7, 0.47], [6.32, 1.05], [6.12, 1.5], [5.6, 1.6], [5.6, 1.98], [0.2, 1.98], [0.05, 1.2]],
      zl: 0.95, blocks: [{ P: [[0.35, 0.47], [5.7, 0.47], [6.32, 1.05], [6.12, 1.5], [5.55, 1.6], [0.15, 1.6], [0.05, 1.2]], z: 0.95 }, { P: [[0.1, 1.15], [5.6, 1.15], [5.6, 1.98], [0.2, 1.98]], z: 1.6 }],
      mm: { glacis: 100, lower: 100, roof: 25, floor: 25, rear: 80, side: 80 }, mmEdge: [25, 100, 100, 60, 100, 25, 80, 80] }),
  turretTygr: realOf('turretBox', { name: 'Tygr I Turret', desc: 'The Tygr\'s horseshoe turret: one thick plate bent round its sides and back, a flat front behind the mantlet; three crew and its shells.' },
    { look: 'tiger', rings: [[0, 'p', P_TIGER], [0.8, 'p', P_TIGER], [0.84, 'p', psc(P_TIGER, 0.97)]],
      mm: { front: 100, side: 80, rear: 80, roof: 40, floor: 40 },
      roof: [['cupola', -0.6, -0.55, 0.32, 0.2], ['hatch', -0.15, 0.55, 0.24, 0.04], ['vent', 0.55, 0, 0.1, 0.05]] }),
  ringTygr: flushRing('ringL', 'Tygr I Turret Ring', 2.2),
  // ---- StuQ III (the StuG III G): the low hull of its tank, upright panniers over the tracks and a casemate on top
  // whose sides lean in, its front plates sloped above the gun
  hullStuQ: realOf('hullCasemate', { name: 'StuQ III Hull', desc: 'The StuQ\'s low hull and casemate: panniers over the tracks, the casemate\'s sides leaning in and its gun in the front plate; four crew inside.' },
    { look: 'stug', P: [[0.3, 0.4], [4.65, 0.4], [5.4, 0.85], [5.32, 1.25], [5.05, 1.25], [4.85, 1.7], [4.2, 1.98], [1.45, 1.98], [1.3, 1.25], [0.05, 1.25], [0, 0.85]], zl: 1.0,
      blocks: [{ P: [[0.3, 0.4], [4.65, 0.4], [5.4, 0.85], [5.32, 1.25], [0.05, 1.25], [0, 0.85]], zs: [[1.02, 1.0], [1.02, 1.47]] },
        { P: [[1.3, 1.25], [5.05, 1.25], [4.85, 1.7], [4.2, 1.98], [1.45, 1.98]], zs: [[1.25, 1.18], [1.98, 0.98]] }],
      mm: { glacis: 80, lower: 90, roof: 20, floor: 20, rear: 48, side: 48 }, mmEdge: [20, 90, 80, 80, 80, 80, 50, 20, 48, 20, 48] }),
  // ---- MS-18 (the M18 Hellcat): a low, light hull, its upper sides leaning 23° in, the glacis laid back; an open turret
  // of thin leaning plates with a long counterweight bustle
  hullMS18: realOf('hullLight', { name: 'MS-18 Hull', desc: 'The MS-18\'s low, light hull, its sides leaning in over the tracks: fast, and thin everywhere.' },
    { look: 'm18', P: [[0.4, 0.36], [4.6, 0.36], [5.44, 0.92], [4.55, 1.55], [0.15, 1.55], [0, 1.0]], zl: 0.88, sp: { zo: 1.43, yf: 0.9, k: 0.42 },
      mm: { glacis: 25, lower: 20, roof: 10, floor: 10, rear: 15, side: 15 } }),
  turretMS18: realOf('turretOpen', { name: 'MS-18 Turret', desc: 'The MS-18\'s open turret: thin leaning plates, a counterweight bustle behind, no roof.' },
    { look: 'm18', rings: [[0, 'p', P_M18], [0.72, 'p', pin(P_M18, 0.3)]], open: 0.03,
      mm: { front: 25, side: 20, rear: 15, roof: 0, floor: 13 } }),
  ringMS18: flushRing('ringM', 'MS-18 Turret Ring', 1.9),
  // ---- Leapard 1 (the Leopard 1): a 7.09 m hull with its wedge nose (60° above, 64° below), sponsons nearly upright;
  // a long cast turret, its front drawn to a point round the mantlet, its sides leaning in, its bustle long
  hullLeapard: realOf('hullMedium', { name: 'Leapard 1 Hull', desc: 'The Leapard\'s long, low hull: a wedge nose and light plate, built for speed over armour.' },
    { look: 'leo1', P: [[0.5, 0.44], [5.95, 0.44], [7.09, 1.0], [5.95, 1.62], [0.1, 1.62], [0, 1.05]], zl: 1.0, sp: { zo: 1.62, yf: 1.1, k: 0.15 },
      mm: { glacis: 55, lower: 61, roof: 20, floor: 18, rear: 41, side: 40 } }),
  turretLeapard: realOf('turretCast', { name: 'Leapard 1 Turret', desc: 'The Leapard\'s long cast turret, pointed at the front round its mantlet, a bustle and a stowage basket behind.' },
    { look: 'leo1', collar: [[0, 1.0, 1.0, 1.0, 2.0], [0.06, 1.02, 1.02, 1.02, 2.0]],
      rings: [[0.04, 1.1, 1.55, 1.12, 1.7, 2.6], [0.14, 1.22, 1.75, 1.2, 1.7, 2.8], [0.45, 1.12, 1.78, 1.06, 1.7, 2.8], [0.7, 0.95, 1.7, 0.88, 1.8, 2.8], [0.8, 0.8, 1.6, 0.74, 1.9, 2.8]],
      mm: { front: 90, side: 58, rear: 50, roof: 20, floor: 20 },
      roof: [['cupola', -0.35, 0.45, 0.3, 0.16], ['hatch', -0.35, -0.42, 0.26, 0.04], ['sight', 0.35, 0.42, 0.12, 0.15]] }),
  ringLeapard: flushRing('ringP', 'Leapard 1 Turret Ring', 2.1),
  // ---- TK-72 (the T-72B): a 6.86 m hull, its glacis 68° from upright, fenders out over the tracks; the low dome turret
  // with its thick cheeks
  hullTK72: realOf('hullMBT', { name: 'TK-72 Hull', desc: 'The TK-72\'s low hull: a glacis laid back at 68° over layered armour, fenders over its tracks, the driver alone up front.' },
    { look: 't72', P: [[0.3, 0.47], [5.9, 0.47], [6.86, 0.95], [5.3, 1.58], [0.15, 1.58], [0, 1.3]], zl: 1.08, sp: { zo: 1.73, yf: 1.1, k: 0 },
      top: 260, min: 130, max: 520, mm: { glacis: 157, lower: 260, roof: 21, floor: 21, rear: 42, side: 70 } }),
  turretTK72: realOf('turretAuto', { name: 'TK-72 Turret', desc: 'The TK-72\'s low cast dome, its cheeks thickened with layered armour, its autoloader\'s carousel below.' },
    { look: 't72', rings: [[0, 1.14, 1.12, 1.1, 2.0, 2.0], [0.15, 1.25, 1.15, 1.17, 1.9, 2.1], [0.4, 1.14, 1.05, 1.07, 1.9, 2.1], [0.6, 0.86, 0.85, 0.86, 2.0, 2.0], [0.72, 0.52, 0.55, 0.56, 2.0, 2.0]],
      mm: { front: 420, side: 210, rear: 105, roof: 30, floor: 30 },
      roof: [['cupola', -0.15, 0.4, 0.34, 0.14], ['hatch', -0.15, -0.4, 0.27, 0.04], ['sight', 0.3, -0.38, 0.13, 0.16]] }),
  ringTK72: flushRing('ringP', 'TK-72 Turret Ring', 2.1),
  // ---- MA-1 Abrahm (the M1A1): a 7.92 m hull, its long glacis laid back 79°, the tracks under skirts; the faceted turret,
  // its cheeks angled back, its sides flat, its bustle long
  hullMA1: realOf('hullMBT', { hp: 1800, name: 'MA-1 Hull', desc: 'The MA-1\'s long, low hull: a glacis laid almost flat over layered armour, its driver alone up front.' },
    { look: 'm1', P: [[0.4, 0.48], [7.2, 0.48], [7.92, 1.18], [6.1, 1.55], [0.1, 1.55], [0, 1.0]], zl: 1.16, sp: { zo: 1.8, yf: 1.1, k: 0 },
      top: 230, min: 120, max: 460, mm: { glacis: 157, lower: 230, roof: 21, floor: 21, rear: 42, side: 70 }, mmEdge: [21, 230, 157, 21, 42, 42] }),
  turretMA1: realOf('turretWedge', { name: 'MA-1 Turret', desc: 'The MA-1\'s faceted turret: flat cheeks angled back over layered armour, a long bustle with blow-out panels over its ammunition.' },
    { look: 'm1', rings: [[0, 'p', P_M1], [0.42, 'p', [[1.42, 0], [1.42, 0.56], [1.08, 1.56], [0.25, 1.64], [-1.6, 1.58], [-2.45, 1.32], [-2.45, 0]]], [0.72, 'p', [[0.95, 0], [0.95, 0.52], [0.78, 1.5], [0.25, 1.6], [-1.6, 1.55], [-2.4, 1.28], [-2.4, 0]]]],
      mm: { front: 500, side: 80, rear: 40, roof: 21, floor: 50 },
      roof: [['cupola', -0.45, 0.65, 0.3, 0.14], ['hatch', -0.5, -0.62, 0.26, 0.04], ['sight', 0.2, 0.7, 0.15, 0.17]] }),
  ringMA1: flushRing('ringP', 'MA-1 Turret Ring', 2.3),
  // ---- ZSY-23 Shilko (the ZSU-23-4): a light boxy hull; a wide flat turret of thin leaning plates
  hullShilko: realOf('hullLight', { name: 'Shilko Hull', desc: 'The Shilko\'s light, boxy hull, its sides nearly upright over the tracks.' },
    { look: 'shilka', P: [[0.4, 0.4], [5.7, 0.4], [6.54, 0.95], [5.75, 1.42], [0.1, 1.42], [0, 0.95]], zl: 1.05, sp: { zo: 1.5, yf: 0.9, k: 0.1 },
      mm: { glacis: 25, lower: 20, roof: 10, floor: 10, rear: 15, side: 15 } }),
  turretShilko: realOf('turretAA', { name: 'Shilko Turret', desc: 'The Shilko\'s wide, flat turret: its four guns in front, its radar at the back.' },
    { look: 'shilka', rings: [[0, 'p', P_SPAA], [0.75, 'p', pin(P_SPAA, 0.13)]],
      mm: { front: 30, side: 20, rear: 20, roof: 15, floor: 15 } }),
  ringShilko: flushRing('ringM', 'Shilko Turret Ring', 1.9),
  // ---- Gepardo (the Gepard): the Leapard's hull; a tall box turret, its guns outside its sides, radars above
  turretGepardo: realOf('turretAA', { name: 'Gepardo Turret', desc: 'The Gepardo\'s tall box turret: a gun each side, the search radar behind, the tracking radar in front.' },
    { look: 'gepard', rings: [[0, 'p', P_GEP], [0.95, 'p', pin(P_GEP, 0.08)]],
      mm: { front: 30, side: 20, rear: 20, roof: 15, floor: 15 } }),
  // ---- BMK-2 (the BMP-2): a long, sharp nose laid back 73°, the sides leaning in over the tracks; a low two-man turret
  hullBMK2: realOf('hullIFV', { name: 'BMK-2 Hull', desc: 'The BMK-2\'s hull: a long, sharp nose laid well back, the sides leaning in, the troops behind; it swims.' },
    { look: 'bmp2', P: [[0.3, 0.42], [5.65, 0.42], [6.72, 0.98], [4.4, 1.68], [0.6, 1.68], [0, 1.2], [0.05, 0.85]], zl: 1.12, sp: { zo: 1.57, yf: 1.0, k: 0.28 },
      mm: { glacis: 30, lower: 24, roof: 15, floor: 10, rear: 15, side: 20 } }),
  turretBMK2: realOf('turretSmall', { name: 'BMK-2 Turret', desc: 'The BMK-2\'s low two-man turret, its faces leaning in.' },
    { look: 'bmp2', rings: [[0, 0.92, 0.95, 0.9, 2.6, 2.6], [0.12, 0.95, 0.98, 0.93, 2.6, 2.6], [0.52, 0.66, 0.74, 0.64, 2.6, 2.6], [0.58, 0.55, 0.64, 0.55, 2.6, 2.6]],
      mm: { front: 30, side: 20, rear: 20, roof: 10, floor: 15 },
      roof: [['hatch', -0.2, 0.3, 0.25, 0.04], ['scope', 0.3, -0.3, 0.07, 0.08]] }),
  ringBMK2: flushRing('ringS', 'BMK-2 Turret Ring', 1.4),
  // ---- Pumo 8×8 (the Sd.Kfz. 234/2): a pointed hull, its upper sides leaning in over the wheels, narrow between them;
  // the small oval turret
  hullPumo: realOf('hullWheeled', { name: 'Pumo Hull', desc: 'The Pumo\'s pointed hull, narrow between its eight wheels, its upper sides leaning in.' },
    { look: 'puma', P: [[0.6, 0.45], [5.9, 0.45], [6.8, 1.1], [5.4, 1.75], [0.5, 1.75], [0, 1.2], [0.15, 0.8]], zs: null, zl: 0.62,
      blocks: [{ P: [[0.6, 0.45], [5.9, 0.45], [6.8, 1.1], [5.4, 1.75], [0.5, 1.75], [0, 1.2], [0.15, 0.8]], zs: [[1.05, 0.62], [1.05, 1.16], [1.75, 0.92]] }],
      mm: { glacis: 14, lower: 20, roof: 10, floor: 8, rear: 10, side: 12 } }),
  turretPumo: realOf('turretSmall', { name: 'Pumo Turret', desc: 'The Pumo\'s small oval turret.' },
    { look: 'puma', rings: [[0, 0.85, 0.98, 0.8, 2.4, 2.4], [0.5, 0.66, 0.8, 0.63, 2.4, 2.4], [0.55, 0.56, 0.72, 0.55, 2.4, 2.4]],
      mm: { front: 30, side: 20, rear: 20, roof: 10, floor: 15 },
      roof: [['hatch', -0.25, 0, 0.26, 0.04]] }),
  ringPumo: flushRing('ringS', 'Pumo Turret Ring', 1.4),
  // ---- BRDK-2 Gadfly (the BRDM-2): a boat on four wheels, narrow below its fenders, its sides leaning in above them
  hullBRDK2: realOf('hullWheeled', { name: 'BRDK-2 Hull', desc: 'The BRDK-2\'s boat hull on four wheels: it swims, and its missiles rise out of its roof.' },
    { look: 'brdm', P: [[0.4, 0.43], [4.7, 0.43], [5.75, 1.0], [5.2, 1.7], [4.6, 1.95], [0.6, 1.95], [0, 1.45], [0.1, 0.8]], zl: 0.72,
      blocks: [{ P: [[0.4, 0.43], [4.7, 0.43], [5.75, 1.0], [5.2, 1.7], [4.6, 1.95], [0.6, 1.95], [0, 1.45], [0.1, 0.8]], zs: [[1.12, 0.72], [1.12, 1.17], [1.95, 0.86]] }],
      mm: { glacis: 14, lower: 20, roof: 10, floor: 8, rear: 10, side: 12 } }),
  // ---- BK-21 Grod (the BM-21 on its six-wheeled truck): a frame, the bed the launcher turns on, the cab and the bonnet
  hullBK21: realOf('hullWheeled', { name: 'BK-21 Truck', mods: [{ k: 'crew', role: 'driver', at: [0.187, 0.088, -0.2], r: 0.38, hp: 100 }, { k: 'crew', role: 'commander', at: [0.187, 0.088, 0.2], r: 0.38, hp: 100 }, { k: 'fuel', at: [-0.092, -0.379, 0], r: 0.4, hp: 150 }], desc: 'The BK-21\'s six-wheeled truck: its cab and bonnet up front, the bed its launcher turns on behind. Thin steel all round.' },
    { look: 'grad', P: [[0, 0.78], [7.35, 0.78], [7.35, 1.55], [7.1, 1.85], [6.0, 1.9], [5.75, 2.6], [4.65, 2.6], [4.6, 1.42], [0, 1.42]], zl: 0.45,
      blocks: [{ P: [[0, 0.78], [7.35, 0.78], [7.35, 1.12], [0, 1.12]], z: 0.45 }, { P: [[0, 1.16], [4.6, 1.16], [4.6, 1.42], [0, 1.42]], z: 1.15 },
        { P: [[4.6, 1.2], [6.0, 1.2], [6.0, 1.88], [5.75, 2.6], [4.65, 2.6]], z: 1.1 }, { P: [[6.0, 1.12], [7.35, 1.12], [7.35, 1.55], [7.1, 1.85], [6.0, 1.9]], z: 0.86 }],
      mm: { glacis: 10, lower: 10, roof: 8, floor: 8, rear: 8, side: 8 }, min: 8 }),
  ringBK21: flushRing('ringM', 'BK-21 Launcher Ring', 1.9),
  // ---- OK-8 Hive (the 9K33 Osa): a 9.14 m boat hull on six wheels, its bow a wedge; a big box turret with its radars
  hullOK8: realOf('hullWheeled', { name: 'OK-8 Hull', desc: 'The OK-8\'s long boat hull on six wheels: it swims, and carries its radars and missiles on one turret.' },
    { look: 'osa', P: [[0.3, 0.4], [7.8, 0.4], [9.14, 1.1], [8.4, 1.8], [0.2, 1.8], [0, 1.2]], zl: 0.8,
      blocks: [{ P: [[0.3, 0.4], [7.8, 0.4], [9.14, 1.1], [8.4, 1.8], [0.2, 1.8], [0, 1.2]], zs: [[1.3, 0.8], [1.3, 1.375], [1.8, 1.3]] }],
      mm: { glacis: 14, lower: 20, roof: 10, floor: 8, rear: 10, side: 12 } }),
  turretOK8: realOf('turretAA', { name: 'OK-8 Turret', desc: 'The OK-8\'s big turret: its missiles either side, its radars above.' },
    { look: 'osa', rings: [[0, 'p', P_OSA], [0.9, 'p', pin(P_OSA, 0.1)]],
      mm: { front: 30, side: 20, rear: 20, roof: 15, floor: 15 } }),
  ringOK8: flushRing('ringP', 'OK-8 Turret Ring', 2.1),
};
for (const k in REAL_PARTS) { const d = REAL_PARTS[k]; d.type = k; d.maxTemp = d.maxTemp || 2000; PARTS[k] = d; }

// ---- the real planes (the planes update): the stock planes rebuilt on parts lofted to the real aircraft's lines, after
// the look-alike jets' way (shape ruLoft: the sections are the 2D art, the 3D body and the clash shape at once). Their
// physics is the old parts' (mass, fuel, crew, control, thrust, the wings' area and span), so a stock plane flies as it
// did; only how it looks, and where its wheels and guns are, follow the real one. Stations are metres from the tail's
// end (y) and down from the thrust line (x); plBody measures a part's box from its sections.
function ruCut(s, y0, y1) {
  const at = (y) => {
    for (let i = 1; i < s.length; i++) if (s[i][0] >= y - 1e-9) {
      const a = s[i - 1], b = s[i], t = b[0] > a[0] ? (y - a[0]) / (b[0] - a[0]) : 1;
      return a.map((v, k) => (k === 0 ? y : v == null || b[k] == null ? undefined : +(v + (b[k] - v) * t).toFixed(4)));
    }
    return [y, ...s[s.length - 1].slice(1)];
  };
  const out = [at(Math.max(y0, s[0][0]))];
  for (const r of s) if (r[0] > out[0][0] + 1e-6 && r[0] < y1 - 1e-6) out.push(r);
  if (y1 > out[out.length - 1][0] + 1e-6) out.push(at(Math.min(y1, s[s.length - 1][0])));
  return out;
}
function plBody(y0, y1, hull, glass, def) {
  let tp = Infinity, bt = -Infinity, hw = 0;
  for (const L of [...hull, ...(glass || [])]) for (const r of L.s) { tp = Math.min(tp, r[1]); bt = Math.max(bt, r[2]); hw = Math.max(hw, r[3]); }
  const xc = +((tp + bt) / 2).toFixed(3);
  return Object.assign({ shape: 'ruLoft', w: +(bt - tp).toFixed(3), h: +(y1 - y0).toFixed(3), depth: +(2 * hw).toFixed(3), plX: xc, plY: +((y0 + y1) / 2).toFixed(3),
    loft: ruG(xc, y0, ...hull), glass: glass ? ruG(xc, y0, ...glass) : undefined }, def);
}
// the Mustang (after the P-51D): a slim oval fuselage, the V12 under a long cowling, a bubble canopy over a cut-down
// spine, the radiator scoop under the belly behind the wing, a laminar wing with a straight leading edge
const MST_BODY = [[0, -0.34, -0.06, 0.02], [0.4, -0.36, 0.06, 0.07], [1.4, -0.42, 0.26, 0.17], [2.6, -0.47, 0.44, 0.29], [3.8, -0.52, 0.58, 0.39],
  [4.4, -0.54, 0.64, 0.42], [5.5, -0.56, 0.74, 0.47], [6.5, -0.56, 0.76, 0.48], [7.0, -0.55, 0.74, 0.47], [7.8, -0.52, 0.66, 0.46], [8.6, -0.47, 0.6, 0.43],
  [9.2, -0.36, 0.4, 0.36]].map((r) => [r[0], r[1], r[2], r[3], undefined, 2.3, 2.3]);
const MST_SCOOP = [[2.5, 0.3, 0.42, 0.1], [3.2, 0.35, 0.86, 0.3], [4.0, 0.45, 1.06, 0.36], [4.6, 0.55, 1.1, 0.37], [5.3, 0.62, 1.06, 0.36]].map((r) => [...r, undefined, 2.6, 2.6]);
const MST_GLASS = [[4.55, -0.58, -0.54, 0.1, -0.56], [5.0, -0.95, -0.55, 0.3, -0.58], [5.6, -1.15, -0.55, 0.36, -0.6], [6.1, -1.17, -0.55, 0.36, -0.6],
  [6.55, -1.05, -0.55, 0.33, -0.6], [6.95, -0.7, -0.55, 0.3, -0.58]];
// the Camel: round at the cowling, slab-sided behind it (the superellipse's n), the hump a loft of its own
const CAM_BODY = [[0, -0.27, 0.02, 0.05, undefined, 3, 3], [0.8, -0.32, 0.14, 0.17, undefined, 3.5, 3.5], [2.0, -0.42, 0.32, 0.3, undefined, 4, 4], [3.2, -0.52, 0.5, 0.4, undefined, 4, 4],
  [4.2, -0.6, 0.6, 0.47, undefined, 4, 4], [5.0, -0.62, 0.62, 0.5, undefined, 3.6, 3.6], [5.6, -0.61, 0.62, 0.56, undefined, 2.2, 2.2], [6.2, -0.6, 0.6, 0.6, 0, 2, 2], [6.55, -0.52, 0.52, 0.52, 0, 2, 2]];
const CAM_HUMP = [[4.55, -0.58, -0.3, 0.06, -0.45], [4.8, -0.74, -0.3, 0.26, -0.5], [5.35, -0.76, -0.3, 0.28, -0.5], [5.6, -0.66, -0.3, 0.24, -0.5]];
const CAM_SCREEN = [[4.3, -0.62, -0.58, 0.18, -0.6], [4.42, -0.86, -0.58, 0.19, -0.62], [4.5, -0.8, -0.58, 0.2, -0.62], [4.55, -0.74, -0.58, 0.2, -0.62]];
// the Catalyna (after the PBY-5): her boat hull's bottom as before (the same keel, chines, step and waterline breadths, so
// she floats, planes and breaks free as she did), its deck lowered to carry a round-topped upper hull; the bow turret
// and the cockpit's glazing on it; the wing on a pylon over it
const CN_TOP = [[-9, -1.0, -0.95, 0.3, -0.98, 2, 8], [-7, -1.55, -0.2, 0.62, -0.25, 2.2, 8], [-5, -1.75, -0.12, 0.98, -0.18, 2.2, 8], [-2, -1.95, -0.12, 1.42, -0.18, 2.3, 8],
  [5, -2.0, -0.12, 1.45, -0.18, 2.3, 8], [7, -1.85, -0.12, 1.25, -0.18, 2.2, 8], [8.3, -1.4, -0.4, 0.8, -0.45, 2, 6], [9.05, -0.55, -0.45, 0.1, -0.5, 2, 4]];
const CN_PIT = [[5.25, -1.98, -1.75, 0.6, -1.85], [5.75, -2.32, -1.78, 1.0, -1.95], [6.6, -2.3, -1.78, 1.05, -1.95], [7.05, -2.0, -1.75, 0.85, -1.85]];
const CN_BOW = [[7.9, -1.6, -1.45, 0.4, -1.5], [8.2, -1.95, -1.45, 0.42, -1.55], [8.5, -1.9, -1.4, 0.38, -1.5], [8.75, -1.6, -1.3, 0.2, -1.4]];
const CN_PYLON = [[-0.2, -2.0, -1.9, 0.05, undefined, 2, 2], [0.4, -2.75, -1.9, 0.26, undefined, 2, 2], [2.4, -2.75, -1.9, 0.32, undefined, 2, 2], [3.2, -2.75, -1.9, 0.22, undefined, 2, 2], [3.6, -2.75, -2.0, 0.05, undefined, 2, 2]];
// the Skylark (a four-seat high-wing trainer of the classic kind): a slim tail boom, a cabin with windows all round
// under the wing, a short cowling; the Seagull is the same plane on floats
const SKY_BODY = [[0, -0.52, -0.36, 0.06, undefined, 2, 2], [1.0, -0.56, -0.24, 0.17, undefined, 2.2, 2.2], [2.4, -0.68, 0.06, 0.32, undefined, 3, 3], [3.6, -0.92, 0.36, 0.5, undefined, 3.6, 3],
  [4.4, -1.04, 0.5, 0.57, undefined, 4, 3], [5.4, -1.05, 0.55, 0.58, undefined, 4, 3], [6.25, -0.62, 0.52, 0.55, undefined, 3, 3], [6.9, -0.48, 0.42, 0.48, undefined, 2.5, 2.5], [7.3, -0.34, 0.3, 0.3, undefined, 2, 2]];
const SKY_GLASS = [[3.75, -0.9, -0.55, 0.51, -0.6], [4.4, -1.02, -0.5, 0.585, -0.58], [5.4, -1.03, -0.52, 0.595, -0.6], [5.9, -0.95, -0.55, 0.57, -0.6], [6.3, -0.64, -0.6, 0.53, -0.62]];
// the Bushhopper (a two-seat bush plane of the classic kind): a slab-sided fabric fuselage, the high wing on the cabin
// roof, windows all round, big soft tyres
const BH_BODY = [[0, -0.3, -0.1, 0.04, undefined, 3, 3], [1.5, -0.36, 0.08, 0.2, undefined, 4, 4], [3.5, -0.55, 0.35, 0.33, undefined, 4.5, 4.5], [5.5, -0.85, 0.5, 0.36, undefined, 5, 5],
  [6.8, -0.9, 0.52, 0.37, undefined, 5, 5], [7.4, -0.55, 0.48, 0.36, undefined, 4, 4], [8.0, -0.4, 0.38, 0.33, undefined, 3, 3], [8.4, -0.3, 0.26, 0.24, undefined, 2.4, 2.4]];
const BH_GLASS = [[5.6, -0.84, -0.4, 0.37, -0.45], [6.2, -0.88, -0.3, 0.378, -0.4], [6.9, -0.88, -0.32, 0.378, -0.42], [7.45, -0.56, -0.52, 0.36, -0.55]];
// the Barnstormer (a two-seat biplane trainer of the classic kind): a deep slab-sided fuselage with two open cockpits,
// a bare radial engine on its nose, two staggered wings on struts
const BS_BODY = [[0, -0.4, -0.12, 0.05, undefined, 3, 3], [1.0, -0.45, 0.05, 0.18, undefined, 4, 4], [2.5, -0.58, 0.35, 0.33, undefined, 4, 4], [4.0, -0.66, 0.55, 0.42, undefined, 4.5, 4.5],
  [5.4, -0.68, 0.6, 0.45, undefined, 4, 4], [6.1, -0.6, 0.58, 0.48, undefined, 2.8, 2.8], [6.35, -0.5, 0.5, 0.45, 0, 2.2, 2.2]];
const BS_SCREEN = [[4.25, -0.68, -0.64, 0.16, -0.66], [4.36, -0.9, -0.64, 0.17, -0.68], [4.42, -0.86, -0.64, 0.18, -0.68]];
const BS_SCREEN2 = [[5.45, -0.69, -0.65, 0.16, -0.67], [5.56, -0.9, -0.65, 0.17, -0.69], [5.62, -0.86, -0.65, 0.18, -0.69]];
// the Albatross (a sailplane of the modern kind): a slim pod with a long canopy, a thin boom, a T-tail, a long tapered
// wing with its water ballast inside
const AL_BODY = [[0, -0.18, -0.02, 0.05, undefined, 2, 2], [1.5, -0.2, 0.04, 0.09, undefined, 2, 2], [3.5, -0.25, 0.12, 0.13, undefined, 2, 2], [4.6, -0.38, 0.32, 0.27, undefined, 2.4, 2.2],
  [5.6, -0.48, 0.45, 0.32, undefined, 2.4, 2.2], [7.0, -0.46, 0.45, 0.32, undefined, 2.4, 2.2], [8.0, -0.3, 0.32, 0.22, undefined, 2.2, 2.2], [8.6, -0.05, 0.05, 0.03, undefined, 2, 2]];
const AL_GLASS = [[6.2, -0.46, -0.4, 0.2, -0.42], [6.7, -0.68, -0.38, 0.29, -0.42], [7.5, -0.66, -0.36, 0.3, -0.4], [8.2, -0.38, -0.32, 0.2, -0.34]];
// (the jets) a body that takes over an old part's job: everything the old part carries but its shape and size
const PL_SHAPE = ['shape', 'w', 'h', 'depth', 'style', 'facets', 'canopy', 'type', 'botW', 'body3d', 'name', 'desc'];
function plFrom(base, def) { // (and as much frontal area as the old part had: fill, set once the body's size is known)
  const B = PARTS[base], o = Object.assign({}, B); for (const k of PL_SHAPE) delete o[k];
  o.areaOf = B.w * (B.depth || B.w) * (['fuselage', 'tailcone', 'jetnose', 'airnose', 'cockpit'].includes(B.shape) ? 0.785 : 1); return Object.assign(o, def);
}
function plWingOf(base, def, plan) { return Object.assign({}, PARTS[base], { plainTip: true }, def, { wing: Object.assign({}, PARTS[base].wing, { planform: undefined, plan }) }); }
const plRound = (rows, n) => rows.map((r) => [r[0], r[1], r[2], r[3], r[4], r[5] || n, r[6] || r[5] || n]);
// the Hornet and the Striker (a swept-wing day fighter of the early jet age): a round body round one turbojet, the
// intake in its nose, a bubble canopy well forward, a wing and tail swept at 35°
const HN_BODY = plRound([[3.0, -0.74, 0.74, 0.74], [4.5, -0.86, 0.84, 0.85], [6.5, -0.9, 0.86, 0.87], [8.2, -0.86, 0.8, 0.8], [9.8, -0.7, 0.68, 0.68], [10.8, -0.58, 0.58, 0.58], [11.2, -0.55, 0.55, 0.55]], 2);
const HN_SPINE = plRound([[3.2, -0.86, -0.55, 0.12], [5.0, -1.02, -0.55, 0.2], [6.8, -1.08, -0.5, 0.24], [7.6, -1.04, -0.5, 0.26]], 2);
const HN_GLASS = [[7.6, -1.0, -0.6, 0.26, -0.7], [8.2, -1.28, -0.6, 0.42, -0.72], [8.9, -1.34, -0.6, 0.45, -0.74], [9.5, -1.18, -0.62, 0.4, -0.72], [9.95, -0.8, -0.62, 0.3, -0.7]];
// the Viper and the Falcon (a canard delta of the fourth generation): a flat blended body over a chin intake, the
// cockpit high on the nose, two fins leaning out
const VP_BODY = plRound([[4.0, -0.78, 0.7, 0.9, undefined, 2.6], [6.0, -0.82, 0.72, 1.02, undefined, 2.8], [8.0, -0.8, 0.62, 0.92, undefined, 2.6], [10.0, -0.74, 0.5, 0.74, undefined, 2.3],
  [11.6, -0.64, 0.46, 0.6, undefined, 2.1], [12.8, -0.5, 0.42, 0.48], [13.6, -0.34, 0.3, 0.32], [14.2, -0.06, 0.04, 0.05]], 2);
const VP_INTAKE = plRound([[5.0, 0.3, 0.8, 0.5, undefined, 3], [7.0, 0.36, 1.12, 0.6, undefined, 3.4], [9.3, 0.4, 1.18, 0.62, undefined, 3.4], [9.7, 0.4, 1.18, 0.62, undefined, 3.4]], 3);
const VP_GLASS = [[10.4, -0.74, -0.5, 0.36, -0.6], [11.0, -1.12, -0.5, 0.46, -0.62], [11.8, -1.16, -0.48, 0.46, -0.62], [12.6, -0.82, -0.44, 0.38, -0.56], [12.95, -0.54, -0.42, 0.3, -0.5]];
// the Kestrel (a swing-wing two-seat interceptor): a wide, flat body between two box intakes, the wing roots in a fixed
// glove, a long canopy over the pilot and the radar operator
const KS_BODY = plRound([[4.0, -0.64, 0.72, 1.35, undefined, 3.6], [6.0, -0.66, 0.76, 1.5, undefined, 4], [9.0, -0.68, 0.78, 1.5, undefined, 4], [10.6, -0.7, 0.72, 1.12, undefined, 3.4],
  [11.5, -0.72, 0.66, 0.82, undefined, 2.6], [13.5, -0.68, 0.6, 0.72, undefined, 2.2], [15.0, -0.52, 0.46, 0.52], [16.0, -0.3, 0.28, 0.3], [16.7, -0.05, 0.05, 0.05]], 2);
const KS_GLASS = [[11.9, -0.8, -0.56, 0.38, -0.64], [12.5, -1.16, -0.56, 0.5, -0.66], [14.0, -1.2, -0.56, 0.52, -0.66], [14.9, -0.92, -0.52, 0.44, -0.62], [15.25, -0.62, -0.48, 0.34, -0.56]];
// the Jumbo (a twin-engined wide-body airliner): a round tube, the tail swept up to the fin, a rounded nose with the
// flight deck's windscreen; the Stratobomber (a six-engined jet bomber of the fifties, cut to two pods): a slimmer tube,
// a fighter's bubble canopy over the crew, a glazed nose for the bomb aimer
const JB_BODY = plRound([[0, -1.25, -0.6, 0.16], [1.5, -1.38, 0.02, 0.62], [3.0, -1.45, 0.8, 1.18], [4.5, -1.5, 1.4, 1.48], [6.0, -1.5, 1.5, 1.5], [16.5, -1.5, 1.5, 1.5],
  [17.8, -1.4, 1.42, 1.42], [18.9, -1.12, 1.24, 1.16], [19.6, -0.66, 0.94, 0.72], [19.9, -0.2, 0.6, 0.25]], 2);
const JB_SCREEN = [[17.7, -1.38, -0.9, 1.0, -1.1], [18.3, -1.3, -0.92, 1.06, -1.1], [18.85, -1.1, -0.95, 1.06, -1.04], [19.15, -0.96, -0.95, 0.9, -0.98]];
const BM_BODY = plRound([[0, -1.05, -0.45, 0.14], [1.5, -1.12, 0.1, 0.55], [3.0, -1.2, 0.84, 1.0], [4.5, -1.25, 1.25, 1.2], [6.0, -1.28, 1.28, 1.22], [15.5, -1.28, 1.28, 1.22],
  [17.0, -1.12, 1.18, 1.08], [18.4, -0.8, 0.98, 0.84], [19.4, -0.46, 0.66, 0.5], [19.9, -0.1, 0.3, 0.12]], 2);
const BM_GLASS = [[16.6, -1.24, -0.9, 0.34, -1.0], [17.1, -1.74, -0.9, 0.54, -1.04], [17.8, -1.8, -0.88, 0.56, -1.02], [18.35, -1.48, -0.84, 0.48, -0.98], [18.65, -1.0, -0.8, 0.36, -0.9]];
const BM_NOSE = [[19.0, -0.62, 0.82, 0.66, 0.1], [19.5, -0.42, 0.62, 0.46, 0.1], [19.94, -0.08, 0.28, 0.1, 0.1]];
// the Spectre (a faceted stealth striker of the first kind): flat facets meeting in hard edges, a pyramid over a flat
// belly, a faceted canopy, a wing swept at 67°
const SP_BODY = [[4.0, -0.55, 0.62, 1.2, 0.3, 1, 5], [6.0, -0.8, 0.72, 1.45, 0.32, 1, 5], [9.0, -0.95, 0.72, 1.45, 0.32, 1, 5], [12.0, -0.9, 0.66, 1.05, 0.3, 1, 5],
  [14.0, -0.7, 0.54, 0.75, 0.26, 1, 4], [16.0, -0.4, 0.34, 0.4, 0.14, 1, 3], [17.6, -0.03, 0.06, 0.03, 0.02, 1, 2]];
const SP_GLASS = [[13.3, -0.82, -0.62, 0.3, -0.72], [13.9, -1.1, -0.62, 0.46, -0.76], [15.0, -0.98, -0.56, 0.46, -0.72], [15.6, -0.72, -0.5, 0.36, -0.62]];
const PLANE_PARTS = {
  mstAft: plBody(0, 4.4, [{ s: ruCut(MST_BODY, 0, 4.4) }, { s: ruCut(MST_SCOOP, 0, 4.4) }], null,
    { family: 'Mustang', cat: 'air', name: 'Mustang Rear Fuselage', mass: 0.1, fuel: 0.2, ru: 'mstAft', tier: 1, cost: 2200,
      desc: 'The slim rear fuselage of a WWII fighter, with the radiator scoop under its belly.' }),
  mstPit: plBody(4.4, 7.0, [{ s: ruCut(MST_BODY, 4.4, 7.0) }, { s: ruCut(MST_SCOOP, 4.4, 7.0), open: true }], [{ s: MST_GLASS, n: 2, nb: 6, frames: [0.82] }],
    { family: 'Mustang', cat: 'cabins', name: 'Mustang Cockpit', mass: 0.6, fuel: 1.8, control: 3, torque: 2200, crew: 1, breakSpeed: 12, ru: 'mstPit', tier: 1, cost: 4000,
      desc: 'The middle of a WWII fighter: a bubble canopy all round, the wing\'s roots and the fuel tanks under it, the mouth of the radiator scoop.' }),
  mstCowl: plBody(7.0, 9.2, [{ s: ruCut(MST_BODY, 7.0, 9.2) }], null,
    { family: 'Mustang', cat: 'air', name: 'Mustang Cowling', mass: 0.5, aero: true, ru: 'mstCowl', tier: 1, cost: 600,
      desc: 'The long cowling over the V12 itself, its exhaust stacks along each side and the carburettor\'s intake under the chin. Put the propeller on its nose.' }),
  mstProp: Object.assign({}, PARTS.propV12, { family: 'Mustang', name: 'Mustang Propeller', w: 3, h: 1.0, blades: 4, spinR: 0.37,
    desc: 'A four-bladed propeller 3 m across behind a pointed spinner, driven by the V12 under the cowling.' }),
  mstWing: { family: 'Mustang', cat: 'wings', name: 'Mustang Wing', w: 0.4, h: 2.65, mass: 0.45, shape: 'wing',
    wing: Object.assign({}, PARTS.wingElliptical.wing, { planform: undefined, plan: [[0, 1.325, -1.325], [0.94, 1.03, -0.3], [0.985, 0.93, -0.22], [1, 0.72, -0.08]] }),
    plainTip: true, breakSpeed: 14, tier: 1, cost: 3000, desc: 'A laminar-flow wing with a straight leading edge and square-cut tips, 11.8 m across: fast, but it stalls sharply.' },
  mstTail: { family: 'Mustang', cat: 'wings', name: 'Mustang Tailplane', w: 0.14, h: 1.3, mass: 0.12, shape: 'elevator',
    wing: { area: 5, span: 4.2, control: 0.35, plan: [[0, 0.65, -0.65], [0.86, 0.48, -0.36], [0.97, 0.34, -0.26], [1, 0.18, -0.16]] }, plainTip: true, breakSpeed: 14, tier: 1, cost: 900,
    desc: 'A small tailplane with rounded tips and elevators, set across the tail at mid-height.' },
  mstFin: { family: 'Mustang', cat: 'wings', name: 'Mustang Fin', w: 1.45, h: 2.5, depth: 0.14, mass: 0.1, shape: 'vtail', body3d: 'ruFin', ru: 'fin',
    ruFin: { rte: 0, tle: 0.36, tte: 0, cant: 0 }, tier: 1, cost: 400, desc: 'A tall fin with a long dorsal fillet and a big rudder (Q/E).' },
  mstGear: Object.assign({}, PARTS.gearR, { family: 'Mustang', name: 'Mustang Main Gear', w: 1.6, h: 0.7, twinZ: 1.8, wheel: Object.assign({}, PARTS.gearR.wheel, { r: 0.36, track: 0 }),
    desc: 'Two long legs 3.6 m apart that fold inwards into the wing (G): a wide, steady track on the ground.' }),
  mstTailWheel: Object.assign({}, PARTS.tailWheel, { flush: true, family: 'Mustang', name: 'Mustang Tail Wheel', w: 0.9, h: 0.45, wheel: Object.assign({}, PARTS.tailWheel.wheel, { r: 0.19 }), retract: undefined,
    desc: 'A small steerable tail wheel on a long leg: it sits the plane nose-high, as a taildragger does.' }),
  mstGuns: Object.assign({}, PARTS.gunPods, { family: 'Mustang', name: 'Mustang Wing Guns', w: 0.12, h: 0.9, depth: 0.5, shape: 'gun', twinZ: 2.3, aero: undefined,
    desc: 'Three heavy machine guns in each wing, firing out of its leading edge.' }),
  // the Camel (after the Sopwith Camel F.1, 1.17 times its size so the old wings' numbers fit): a round cowling over a
  // rotary engine, a deep slab-sided fuselage with the hump over its twin guns, an open cockpit, staggered wings
  camAft: plBody(0, 3.4, [{ s: ruCut(CAM_BODY, 0, 3.4) }], null,
    { family: 'Camel', cat: 'air', name: 'Camel Rear Fuselage', mass: 0.15, aero: true, ru: 'camAft', tier: 0, cost: 500,
      desc: 'The fabric-covered rear of a WWI fighter\'s box-girder fuselage, tapering to the tail.' }),
  camPit: plBody(3.4, 5.6, [{ s: ruCut(CAM_BODY, 3.4, 5.6) }, { s: CAM_HUMP }], [{ s: CAM_SCREEN, n: 2, nb: 2 }],
    { family: 'Camel', cat: 'cabins', name: 'Camel Cockpit', mass: 0.7, control: 3, torque: 2200, crew: 1, breakSpeed: 12, ru: 'camPit', tier: 0, cost: 4500,
      desc: 'An open cockpit behind a little windscreen, and the hump over the guns in front of it.' }),
  camCowl: plBody(5.6, 6.55, [{ s: ruCut(CAM_BODY, 5.6, 6.55), open: true }], null,
    { family: 'Camel', cat: 'air', name: 'Camel Cowling', mass: 0.18, fuel: 1, aero: true, ru: 'camCowl', tier: 0, cost: 500,
      desc: 'The round cowling over a rotary engine, open at the front for the air, with the fuel tank behind it. Put the propeller on its nose.' }),
  camProp: Object.assign({}, PARTS.propeller, { family: 'Camel', name: 'Camel Propeller', h: 0.7, blades: 2, spinR: 0.22,
    desc: 'A two-bladed wooden propeller 2.6 m across.' }),
  camWing: Object.assign({}, PARTS.wingBiplane, { family: 'Camel', name: 'Camel Wings', h: 1.6,
    wing: Object.assign({}, PARTS.wingBiplane.wing, { stagger: 0.46, plan: [[0, 0.8, -0.8], [0.9, 0.8, -0.8], [0.97, 0.74, -0.8], [1, 0.62, -0.62]] }), plainTip: true,
    desc: 'Two staggered wings, 10 m across, braced by a pair of struts each side and wires: lots of lift and very strong, but draggy.' }),
  camTail: { family: 'Camel', cat: 'wings', name: 'Camel Tailplane', w: 0.1, h: 1.2, mass: 0.12, shape: 'elevator',
    wing: { area: 5, span: 3.4, control: 0.35, plan: [[0, 0.5, -0.7], [0.6, 0.42, -0.7], [0.85, 0.24, -0.62], [1, -0.08, -0.4]] }, plainTip: true, breakSpeed: 14, tier: 0, cost: 900,
    desc: 'A tailplane with rounded tips and big elevators, low on the tail.' },
  // (the stock Small Gear's very wheels and legs, set into the fuselage as the real V-struts are: flush, so the body
  // around their tops is no overlap, and the Camel stands on the ground exactly as before)
  camGear: Object.assign({}, PARTS.gearS, { flush: true, family: 'Camel', name: 'Camel Gear', desc: 'Two wire-spoked wheels on a V of struts, with a rubber-sprung axle between them.' }),
  camFin: { family: 'Camel', cat: 'wings', name: 'Camel Fin', w: 1.25, h: 1.4, depth: 0.08, mass: 0.1, shape: 'vtail', body3d: 'ruFin', ru: 'fin',
    ruFin: { rte: 0, tle: 0.55, tte: 0.08, cant: 0 }, tier: 0, cost: 400, desc: 'A small fin and a big round rudder (Q/E).' },
  cnHull: Object.assign({}, PARTS.stepHull, { family: 'Catalyna', name: 'Catalyna Hull',
    shull: Object.assign({}, PARTS.stepHull.shull, { st: [[-9, 1.0, 0.6, 0.3, 0.2, 1], [-5, 0.2, -0.5, 0.995, 0.9, 1.2], [-1.1, 0.2, -1.05, 1.47, 1.45, 1.3], [-0.95, 0.2, -1.3, 1.47, 1.45, 1.3],
      [5, 0.2, -1.1, 1.47, 1.45, 1.3], [8, 0.2, -0.4, 0.725, 0.6, 1.2], [9, 0.8, 0.4, 0.125, 0.05, 1]] }),
    desc: 'A flying boat\'s 18 m planing bottom, stepped under its middle so it skims up onto the plane and breaks free of the water: the lower half of her hull. Turn it along a plane\'s nose and put the Catalyna Upper Hull on it.' }),
  cnBow: plBody(3.6, 9.05, [{ s: ruCut(CN_TOP, 3.6, 9.05) }], [{ s: CN_PIT, n: 2.4, nb: 6, frames: [0.35, 0.7] }, { s: CN_BOW, n: 2, nb: 4, frames: [0.5] }],
    { flush: true, family: 'Catalyna', cat: 'cabins', name: 'Catalyna Bow', mass: 0.62, control: 3, torque: 2500, crew: 1, inHull: true, aero: true, breakSpeed: 12, ru: 'cnBow', tier: 1, cost: 4500,
      desc: 'The round top of a flying boat\'s bow: the glazed turret and the cockpit with windows all round. It sits on the Catalyna Hull, inside its outline, so it adds no drag of its own.' }),
  cnAft: plBody(-9, 3.6, [{ s: ruCut(CN_TOP, -9, 3.6) }], null,
    { flush: true, family: 'Catalyna', cat: 'air', name: 'Catalyna Upper Hull', mass: 0.01, inHull: true, aero: true, ru: 'cnAft', tier: 1, cost: 600,
      desc: 'The round top of a flying boat\'s hull behind the cockpit, narrowing to the tail. It sits on the Catalyna Hull, inside its outline.' }),
  cnPylon: plBody(-0.2, 3.6, [{ s: CN_PYLON }], null,
    { family: 'Catalyna', cat: 'air', name: 'Catalyna Wing Pylon', mass: 0.05, aero: true, ru: 'cnPylon', tier: 1, cost: 500,
      desc: 'The streamlined tower that lifts a flying boat\'s wing and engines high above the spray, the flight engineer inside it.' }),
  cnWing: Object.assign({}, PARTS.wingStraightL, { family: 'Catalyna', name: 'Catalyna Wing', plainTip: true,
    wing: Object.assign({}, PARTS.wingStraightL.wing, { plan: [[0, 1.7, -1.7], [0.42, 1.7, -1.7], [0.94, 1.12, -0.62], [1, 0.82, -0.42]] }),
    desc: 'A long parasol wing, 30 m across: a broad straight centre and tapering outer panels with the floats under their tips. It lifts a lot at low speed and sips fuel.' }),
  cnEngine: Object.assign({}, PARTS.propL, { family: 'Catalyna', name: 'Catalyna Radial Engine', mass: 0.9, blades: 3, spinR: 0.24, nacelle: [3.4, 0.68],
    desc: 'A big radial engine in a round cowling on the wing\'s leading edge, its nacelle running back over the wing, turning a three-bladed propeller.' }),
  cnStrut: { flush: true, family: 'Catalyna', cat: 'air', name: 'Catalyna Float Struts', w: 2.4, h: 1.2, depth: 0.12, mass: 0.02, twinZ: 12.6, shape: 'girder', body3d: 'plStrut', fill: 0.1, floatStruts: true, aero: true, tier: 1, cost: 300,
    desc: 'A pair of strut frames from the wing\'s outer panels down to the floats (with these aboard, floats under the wing hang on them, not on pylons).' },
  cnFin: { family: 'Catalyna', cat: 'wings', name: 'Catalyna Fin', w: 3.4, h: 3.4, depth: 0.18, mass: 0.25, shape: 'vtail', body3d: 'ruFin', ru: 'fin',
    ruFin: { rte: 0, tle: 0.42, tte: 0.04, cant: 0 }, tier: 1, cost: 800, desc: 'A tall fin rising from the hull\'s tail, a big rudder behind it (Q/E).' },
  cnTail: Object.assign({}, PARTS.elevatorL, { family: 'Catalyna', name: 'Catalyna Tailplane', plainTip: true,
    wing: Object.assign({}, PARTS.elevatorL.wing, { plan: [[0, 1.1, -1.1], [0.8, 0.95, -1.05], [0.95, 0.6, -0.95], [1, 0.2, -0.6]] }),
    desc: 'A broad tailplane set part way up the fin, with big elevators.' }),
  skAft: plBody(0, 3.6, [{ s: ruCut(SKY_BODY, 0, 3.6) }], null,
    { family: 'Skylark', cat: 'air', name: 'Skylark Tail Boom', mass: 0.15, fuel: 0.3, aero: true, ru: 'skAft', tier: 0, cost: 400,
      desc: 'A light plane\'s slim rear fuselage, sweeping up to the tail.' }),
  skCab: plBody(3.6, 6.25, [{ s: ruCut(SKY_BODY, 3.6, 6.25) }], [{ s: SKY_GLASS, n: 4, nb: 8, frames: [0.3, 0.62] }],
    { family: 'Skylark', cat: 'cabins', name: 'Skylark Cabin', mass: 0.63, fuel: 0.7, control: 3, torque: 2500, crew: 1, aero: true, breakSpeed: 12, ru: 'skCab', tier: 0, cost: 4500,
      desc: 'A four-seat cabin with windows all round, a big curved windscreen and the fuel under the seats. The wing goes on its roof.' }),
  skCowl: plBody(6.25, 7.3, [{ s: ruCut(SKY_BODY, 6.25, 7.3) }], null,
    { family: 'Skylark', cat: 'air', name: 'Skylark Cowling', mass: 0.45, aero: true, ru: 'skCowl', tier: 0, cost: 500,
      desc: 'The short cowling over a flat-four engine, its air inlets either side of the spinner. Put the propeller on its nose.' }),
  skProp: Object.assign({}, PARTS.propeller, { family: 'Skylark', name: 'Skylark Propeller', h: 0.75, blades: 2, spinR: 0.27,
    desc: 'A two-bladed metal propeller 2.6 m across behind a round spinner.' }),
  skWing: Object.assign({}, PARTS.wing, { family: 'Skylark', name: 'Skylark Wing', h: 2.0, plainTip: true,
    wing: Object.assign({}, PARTS.wing.wing, { dihedral: 0.03, plan: [[0, 1.0, -1.0], [0.45, 1.0, -1.0], [0.97, 0.78, -0.66], [1, 0.7, -0.6]] }),
    desc: 'A high wing 13 m across, straight inboard and tapered out to the tips, with big flaps. Forgiving and slow to stall.' }),
  skStrut: { flush: true, family: 'Skylark', cat: 'air', name: 'Skylark Wing Struts', w: 1.35, h: 0.3, depth: 5.2, mass: 0.02, shape: 'girder', body3d: 'plBrace', brace: [2.6, 0.52], fill: 0.03, aero: true, tier: 0, cost: 200,
    desc: 'A pair of struts from the bottom of the cabin out to the wings.' },
  skTail: { family: 'Skylark', cat: 'wings', name: 'Skylark Tailplane', w: 0.12, h: 1.2, mass: 0.12, shape: 'elevator',
    wing: { area: 5, span: 3.4, control: 0.35, plan: [[0, 0.6, -0.6], [0.7, 0.45, -0.6], [0.95, 0.28, -0.55], [1, 0.15, -0.4]] }, plainTip: true, breakSpeed: 14, tier: 0, cost: 900,
    desc: 'A tailplane with an elevator across its whole span, at the bottom of the tail.' },
  skFin: { family: 'Skylark', cat: 'wings', name: 'Skylark Fin', w: 1.5, h: 2.1, depth: 0.12, mass: 0.1, shape: 'vtail', body3d: 'ruFin', ru: 'fin',
    ruFin: { rte: 0, tle: 0.6, tte: 0.18, cant: 0 }, tier: 0, cost: 400, desc: 'A swept fin with a long fillet along the boom, and a rudder (Q/E).' },
  skMain: Object.assign({}, PARTS.gear, { family: 'Skylark', name: 'Skylark Main Gear', w: 1.35, h: 0.7, wheel: Object.assign({}, PARTS.gear.wheel, { r: 0.3, track: 2.5 }), pant: true,
    desc: 'Two sprung steel legs 2.5 m apart, their wheels in streamlined fairings.' }),
  skNose: Object.assign({}, PARTS.gear, { flush: true, family: 'Skylark', name: 'Skylark Nose Gear', w: 1.4, h: 0.6, wheel: Object.assign({}, PARTS.gear.wheel, { r: 0.26, track: 0, brake: false }), pant: true,
    desc: 'A single nose wheel in a fairing on a sprung leg under the cowling.' }),
  bhAft: plBody(0, 5.5, [{ s: ruCut(BH_BODY, 0, 5.5) }], null,
    { family: 'Bushhopper', cat: 'air', name: 'Bushhopper Fuselage', mass: 0.05, fuel: 0.25, aero: true, ru: 'bhAft', tier: 0, cost: 500,
      desc: 'The fabric-covered, slab-sided rear of a bush plane\'s steel-tube fuselage.' }),
  bhCab: plBody(5.5, 7.4, [{ s: ruCut(BH_BODY, 5.5, 7.4) }], [{ s: BH_GLASS, n: 5, nb: 8, frames: [0.45] }],
    { family: 'Bushhopper', cat: 'cabins', name: 'Bushhopper Cabin', mass: 0.4, fuel: 0.95, control: 3, torque: 1500, crew: 1, aero: true, breakSpeed: 11, ru: 'bhCab', tier: 0, cost: 2500,
      desc: 'A narrow two-seat cabin, one behind the other, with windows all round, a skylight and the fuel under the floor. The wing goes on its roof.' }),
  bhCowl: plBody(7.4, 8.4, [{ s: ruCut(BH_BODY, 7.4, 8.4) }], null,
    { family: 'Bushhopper', cat: 'air', name: 'Bushhopper Cowling', mass: 0.32, aero: true, ru: 'bhCowl', tier: 0, cost: 400,
      desc: 'The small cowling over a flat-four engine. Put the propeller on its nose.' }),
  bhProp: Object.assign({}, PARTS.propS, { family: 'Bushhopper', name: 'Bushhopper Propeller', blades: 2, spinR: 0.2,
    desc: 'A two-bladed propeller 1.9 m across.' }),
  bhWing: Object.assign({}, PARTS.wing, { family: 'Bushhopper', name: 'Bushhopper Wing', h: 1.9, plainTip: true,
    wing: Object.assign({}, PARTS.wing.wing, { dihedral: 0.02, plan: [[0, 0.95, -0.95], [0.95, 0.95, -0.95], [0.99, 0.82, -0.9], [1, 0.62, -0.78]] }),
    desc: 'A plain rectangular high wing 13 m across with rounded tips: slow, gentle and short on the runway.' }),
  bhStrut: { flush: true, family: 'Bushhopper', cat: 'air', name: 'Bushhopper Wing Struts', w: 1.45, h: 0.3, depth: 5, mass: 0.02, shape: 'girder', body3d: 'plBrace', brace: [2.5, 0.38], fill: 0.03, aero: true, tier: 0, cost: 200,
    desc: 'A pair of struts from the bottom of the fuselage out to the wings.' },
  bhTail: { family: 'Bushhopper', cat: 'wings', name: 'Bushhopper Tailplane', w: 0.1, h: 1.1, mass: 0.12, shape: 'elevator',
    wing: { area: 5, span: 3.2, control: 0.35, plan: [[0, 0.55, -0.55], [0.75, 0.48, -0.55], [0.95, 0.3, -0.5], [1, 0.1, -0.35]] }, plainTip: true, breakSpeed: 14, tier: 0, cost: 900,
    desc: 'A rounded tailplane braced to the fin, with big elevators.' },
  bhFin: { family: 'Bushhopper', cat: 'wings', name: 'Bushhopper Fin', w: 1.15, h: 1.3, depth: 0.08, mass: 0.05, shape: 'vtail', body3d: 'ruFin', ru: 'fin',
    ruFin: { rte: 0, tle: 0.45, tte: 0, cant: 0 }, tier: 0, cost: 250, desc: 'A small rounded fin and a big rudder (Q/E).' },
  bhGear: Object.assign({}, PARTS.gearS, { flush: true, family: 'Bushhopper', name: 'Bushhopper Gear', w: 1.05, wheel: Object.assign({}, PARTS.gearS.wheel, { r: 0.38, track: 1.9 }),
    desc: 'A sprung V of legs with big, soft balloon tyres for rough strips.' }),
  bsAft: plBody(0, 4.0, [{ s: ruCut(BS_BODY, 0, 4.0) }], [{ s: BS_SCREEN, n: 2, nb: 2 }],
    { family: 'Barnstormer', cat: 'air', name: 'Barnstormer Rear Fuselage', mass: 0.59, aero: true, ru: 'bsAft', tier: 1, cost: 1000,
      desc: 'The deep fabric-covered rear of a biplane\'s fuselage, with the pupil\'s open cockpit and its little windscreen.' }),
  bsPit: plBody(4.0, 6.35, [{ s: ruCut(BS_BODY, 4.0, 6.35) }], [{ s: BS_SCREEN2, n: 2, nb: 2 }],
    { family: 'Barnstormer', cat: 'cabins', name: 'Barnstormer Cockpit', mass: 0.61, fuel: 1, control: 3, torque: 2500, crew: 1, aero: true, breakSpeed: 12, ru: 'bsPit', radial: [6.6, 0.62, 7], tier: 1, cost: 4500,
      desc: 'The front of a biplane\'s fuselage: the fuel tank and the instructor\'s open cockpit under the top wing, and the bare radial engine on its nose, its cylinders out in the wind.' }),
  bsProp: Object.assign({}, PARTS.propL, { family: 'Barnstormer', name: 'Barnstormer Propeller', h: 0.9, blades: 2, spinR: 0.2,
    desc: 'A big two-bladed propeller 3.4 m across, turned by the radial engine behind it. Lots of torque: the plane wants to roll.' }),
  bsWingTop: Object.assign({}, PARTS.wing, { family: 'Barnstormer', name: 'Barnstormer Top Wing', h: 1.7, plainTip: true,
    wing: Object.assign({}, PARTS.wing.wing, { plan: [[0, 0.85, -0.85], [0.95, 0.85, -0.85], [1, 0.62, -0.72]] }),
    desc: 'The top wing of a biplane, straight and square-tipped, its ailerons out at the tips. Pair it with the bottom wing below.' }),
  bsWingLow: Object.assign({}, PARTS.wing, { family: 'Barnstormer', name: 'Barnstormer Bottom Wing', h: 1.7, plainTip: true,
    wing: Object.assign({}, PARTS.wing.wing, { dihedral: 0.06, plan: [[0, 0.85, -0.85], [0.95, 0.85, -0.85], [1, 0.62, -0.72]] }),
    desc: 'The bottom wing of a biplane, set a little behind the top one and angled up towards its tips.' }),
  bsStruts: { family: 'Barnstormer', cat: 'air', name: 'Barnstormer Interplane Struts', w: 1.65, h: 1.3, depth: 0.1, mass: 0.02, twinZ: 3.3, shape: 'girder', body3d: 'plStrut', fill: 0.1, aero: true, tier: 1, cost: 300,
    desc: 'A pair of N-struts that hold a biplane\'s two wings apart, out along the span.' },
  bsCabane: { flush: true, family: 'Barnstormer', cat: 'air', name: 'Barnstormer Cabane Struts', w: 0.3, h: 1.1, depth: 0.1, mass: 0.01, twinZ: 0.42, shape: 'girder', body3d: 'plStrut', fill: 0.1, aero: true, tier: 1, cost: 200,
    desc: 'The short struts that carry a biplane\'s top wing over the fuselage.' },
  bsTail: { family: 'Barnstormer', cat: 'wings', name: 'Barnstormer Tailplane', w: 0.1, h: 1.2, mass: 0.12, shape: 'elevator',
    wing: { area: 5, span: 3.4, control: 0.35, plan: [[0, 0.6, -0.6], [0.75, 0.52, -0.6], [0.95, 0.32, -0.52], [1, 0.1, -0.36]] }, plainTip: true, breakSpeed: 14, tier: 1, cost: 900,
    desc: 'A rounded tailplane with big elevators, braced to the fin.' },
  bsFin: { family: 'Barnstormer', cat: 'wings', name: 'Barnstormer Fin', w: 1.4, h: 1.5, depth: 0.08, mass: 0.1, shape: 'vtail', body3d: 'ruFin', ru: 'fin',
    ruFin: { rte: 0, tle: 0.42, tte: 0, cant: 0 }, tier: 1, cost: 400, desc: 'A rounded fin and a big balanced rudder (Q/E).' },
  bsGear: Object.assign({}, PARTS.gearS, { family: 'Barnstormer', name: 'Barnstormer Gear', w: 1.4, wheel: Object.assign({}, PARTS.gearS.wheel, { r: 0.34, track: 2.0 }),
    desc: 'Tall sprung legs 2 m apart: a steady stance for a nose-high taildragger.' }),
  alAft: plBody(0, 4.6, [{ s: ruCut(AL_BODY, 0, 4.6) }], null,
    { family: 'Albatross', cat: 'air', name: 'Albatross Tail Boom', mass: 0.1, fuel: 0.68, fill: 2.2, aero: true, ru: 'alAft', tier: 0, cost: 300,
      desc: 'A sailplane\'s thin composite tail boom, with a ballast tank to trim her.' }),
  alPod: plBody(4.6, 8.6, [{ s: ruCut(AL_BODY, 4.6, 8.6) }], [{ s: AL_GLASS, n: 2, nb: 6, frames: [0.25] }],
    { family: 'Albatross', cat: 'cabins', name: 'Albatross Cockpit Pod', mass: 0.67, fuel: 0.52, fill: 2.45, control: 3, torque: 1500, crew: 1, aero: true, breakSpeed: 11, ru: 'alPod', tier: 0, cost: 2800,
      desc: 'A sailplane\'s slender pod: the pilot lies back under one long canopy, a ballast tank behind the seat. The wing goes on its shoulders.' }),
  alWing: Object.assign({}, PARTS.wingGlider, { family: 'Albatross', name: 'Albatross Wing', plainTip: true,
    wing: Object.assign({}, PARTS.wingGlider.wing, { plan: [[0, 0.7, -0.7], [0.5, 0.62, -0.62], [0.86, 0.47, -0.45], [1, 0.3, -0.24]] }),
    desc: 'A very long, thin wing 19 m across in three tapering panels: hardly any drag, so it glides for miles. Fragile at high speed.' }),
  alTail: { family: 'Albatross', cat: 'wings', name: 'Albatross Tailplane', w: 0.08, h: 0.9, mass: 0.12, shape: 'elevator',
    wing: { area: 5, span: 3.0, control: 0.35, plan: [[0, 0.45, -0.45], [0.9, 0.32, -0.42], [1, 0.22, -0.36]] }, plainTip: true, breakSpeed: 14, tier: 0, cost: 900,
    desc: 'A slim tailplane for the top of a T-tail, with an elevator.' },
  alFin: { family: 'Albatross', cat: 'wings', name: 'Albatross Fin', w: 1.35, h: 1.35, depth: 0.1, mass: 0.1, shape: 'vtail', body3d: 'ruFin', ru: 'fin',
    ruFin: { rte: 0, tle: 0.75, tte: 0.4, cant: 0 }, tier: 0, cost: 400, desc: 'A tall swept fin with a rudder (Q/E): the tailplane goes on top of it.' },
  alGear: Object.assign({}, PARTS.gearS, { flush: true, family: 'Albatross', name: 'Albatross Gear', w: 0.55, wheel: Object.assign({}, PARTS.gearS.wheel, { r: 0.24, track: 0.6 }),
    desc: 'Two small wheels side by side under the pod, half sunk into it.' }),
  // ---- the Hornet and the Striker
  hnAft: plBody(3.0, 7.4, [{ s: ruCut(HN_BODY, 3.0, 7.4) }, { s: ruCut(HN_SPINE, 3.0, 7.4) }], null,
    plFrom('fuselage', { family: 'Hornet', name: 'Hornet Fuselage', mass: 0.53, aero: true, ru: 'hnAft', tier: 2, desc: 'A swept-wing fighter\'s round middle, its fuel tanks round the jet pipe and a spine behind the canopy. Fly it with a turbojet on its tail.' })),
  hnNose: plBody(7.4, 11.2, [{ s: ruCut(HN_BODY, 7.4, 11.2), open: true }, { s: ruCut(HN_SPINE, 7.4, 11.2) }], [{ s: HN_GLASS, n: 2, nb: 6, frames: [0.3] }],
    plFrom('cockpitJet', { family: 'Hornet', name: 'Hornet Nose', mass: 0.62, ru: 'hnNose', desc: 'An early jet fighter\'s nose: the engine\'s intake in its mouth, a bubble canopy. Room inside for a radar set (Radar tab).' })),
  hnWing: plWingOf('wingSwept', { family: 'Hornet', name: 'Hornet Wing', desc: 'A thin wing swept at 35°, with slats on its leading edge. Fast and steady, but not for slow flying.' },
    [[0, 2.0, -1.6], [0.16, 1.9, -1.6], [1, -1.3, -2.45]]),
  hnTail: plWingOf('elevator', { family: 'Hornet', name: 'Hornet Tailplane', desc: 'A swept all-moving tailplane: it keeps its bite near the speed of sound.' },
    [[0, 0.75, -0.75], [0.16, 0.7, -0.75], [1, -0.45, -1.1]]),
  hnFin: Object.assign({}, PARTS.vtail, { family: 'Hornet', name: 'Hornet Fin', body3d: 'ruFin', ru: 'fin', ruFin: { rte: 0, tle: 0.62, tte: 0.2, cant: 0 }, desc: 'A tall fin swept back at 35°, with a rudder.' }),
  // ---- the Viper and the Falcon
  vpAft: plBody(4.0, 8.0, [{ s: ruCut(VP_BODY, 4.0, 8.0) }, { s: ruCut(VP_INTAKE, 4.0, 8.0) }], null,
    plFrom('fuselage', { family: 'Viper', name: 'Viper Fuselage', aero: true, ru: 'vpAft', tier: 3, desc: 'A delta fighter\'s flat, blended middle over the intake duct. Its engine goes on its tail.' })),
  vpMid: plBody(8.0, 10.0, [{ s: ruCut(VP_BODY, 8.0, 10.0) }, { s: ruCut(VP_INTAKE, 8.0, 10.0), open: true }], null,
    plFrom('fuselageS', { family: 'Viper', name: 'Viper Intake', aero: true, ru: 'vpMid', tier: 3, desc: 'The chin intake under a delta fighter\'s cockpit, with its splitter plate.' })),
  vpNose: plBody(10.0, 14.2, [{ s: ruCut(VP_BODY, 10.0, 14.2) }], [{ s: VP_GLASS, n: 2, nb: 6, frames: [0.22] }],
    plFrom('cockpitJet', { family: 'Viper', name: 'Viper Nose', ru: 'vpNose', desc: 'A modern fighter\'s nose: the cockpit high under a one-piece canopy, the radome in front. Room inside for a radar set (Radar tab).' })),
  vpWing: plWingOf('wingDelta', { family: 'Viper', name: 'Viper Delta Wing', desc: 'A big cropped delta: lots of lift and fuel, and gentle at high angles of attack. Fly it with canards.' },
    [[0, 3.5, -3.5], [0.18, 3.3, -3.5], [0.92, -2.2, -3.45], [1, -2.6, -3.3]]),
  vpCanard: plWingOf('canard', { family: 'Viper', name: 'Viper Canards', desc: 'Small swept foreplanes beside the cockpit, moved by the stick.' },
    [[0, 0.6, -0.6], [0.2, 0.55, -0.6], [1, -0.4, -0.65]]),
  vpFin: Object.assign({}, PARTS.vtailTwin, { family: 'Viper', name: 'Viper Fins', body3d: 'ruFin', ru: 'fin', ruFin: { rte: 0.05, tle: 0.55, tte: 0.15, cant: 0.26 }, desc: 'Two swept fins leaning outwards, with rudders.' }),
  // ---- the Kestrel
  ksAft: plBody(4.0, 7.5, [{ s: ruCut(KS_BODY, 4.0, 7.5) }], null,
    plFrom('fuselageIntake', { family: 'Kestrel', name: 'Kestrel Engine Bay', aero: true, ru: 'ksAft', tier: 3, desc: 'The wide, flat back of a swing-wing interceptor between its two engine ducts.' })),
  ksMid: plBody(7.5, 11.5, [{ s: ruCut(KS_BODY, 7.5, 11.5) }], null,
    plFrom('fuselage', { family: 'Kestrel', name: 'Kestrel Wing Glove', aero: true, ru: 'ksMid', tier: 3, desc: 'The fixed glove the swing wings pivot in, and the box intakes either side of it.' })),
  ksNose: plBody(11.5, 16.7, [{ s: ruCut(KS_BODY, 11.5, 16.7) }], [{ s: KS_GLASS, n: 2, nb: 6, frames: [0.36, 0.62] }],
    plFrom('cockpitTandem', { family: 'Kestrel', name: 'Kestrel Nose', ru: 'ksNose', desc: 'A long nose with the pilot and the radar operator under one canopy, the radome in front. Room inside for a radar set (Radar tab).' })),
  ksFin: Object.assign({}, PARTS.vtailTwin, { family: 'Kestrel', name: 'Kestrel Fins', body3d: 'ruFin', ru: 'fin', ruFin: { rte: 0.02, tle: 0.6, tte: 0.22, cant: 0.08 }, desc: 'Two swept fins standing on the engine bay, with rudders.' }),
  ksTail: plWingOf('elevator', { family: 'Kestrel', name: 'Kestrel Tailplane', desc: 'Wide all-moving tailplanes that also roll the plane when the wings are back.' },
    [[0, 0.75, -0.75], [0.3, 0.7, -0.8], [1, -0.55, -1.05]]),
  // ---- the Jumbo and the Stratobomber
  jbAft: plBody(0, 4.5, [{ s: ruCut(JB_BODY, 0, 4.5) }], null,
    plFrom('tailconeW', { family: 'Jumbo', name: 'Jumbo Tail Cone', aero: true, ru: 'jbAft', desc: 'An airliner\'s tail, swept up to the fin, the auxiliary power unit\'s exhaust in its tip.' })),
  jbBody: plBody(4.5, 10.5, [{ s: ruCut(JB_BODY, 4.5, 10.5) }], null,
    plFrom('fuselageW', { family: 'Jumbo', name: 'Jumbo Cabin', ru: 'jbBody', win: true, desc: 'Six metres of a wide-body airliner\'s cabin: two aisles, a row of windows, the doors and the fuel in the wing box below.' })),
  jbFwd: plBody(10.5, 16.5, [{ s: ruCut(JB_BODY, 10.5, 16.5) }], null,
    plFrom('fuselageW', { family: 'Jumbo', name: 'Jumbo Forward Cabin', ru: 'jbBody', win: true, desc: 'The front six metres of a wide-body airliner\'s cabin, with the boarding doors.' })),
  jbNose: plBody(16.5, 19.9, [{ s: ruCut(JB_BODY, 16.5, 19.9) }], [{ s: JB_SCREEN, n: 2.4, nb: 6, frames: [0.28, 0.6] }],
    plFrom('cockpitAir', { family: 'Jumbo', name: 'Jumbo Flight Deck', ru: 'jbNose', desc: 'A wide-body\'s rounded nose, its flight deck behind six windscreen panes.' })),
  jbWing: plWingOf('wingL', { family: 'Jumbo', name: 'Jumbo Wing', desc: 'A long wing swept at 30° with raked tips, flaps along its trailing edge and its fuel inside. Hang the engines under it.' },
    [[0, 2.5, -2.5], [0.11, 2.5, -2.5], [0.36, 1.1, -2.3], [1, -2.6, -3.3]]),
  jbTail: plWingOf('elevatorL', { family: 'Jumbo', name: 'Jumbo Tailplane', desc: 'An airliner\'s swept tailplane with elevators.' },
    [[0, 1.1, -1.1], [0.2, 1.0, -1.1], [1, -0.8, -1.5]]),
  jbFin: Object.assign({}, PARTS.vtailL, { family: 'Jumbo', name: 'Jumbo Fin', body3d: 'ruFin', ru: 'fin', ruFin: { rte: 0, tle: 0.58, tte: 0.26, cant: 0 }, desc: 'A tall swept fin with a rudder.' }),
  bmAft: plBody(0, 4.5, [{ s: ruCut(BM_BODY, 0, 4.5) }], null,
    plFrom('tailconeW', { family: 'Stratobomber', name: 'Stratobomber Tail', aero: true, ru: 'bmAft', tier: 2, desc: 'A jet bomber\'s slim tail, swept up to the fin.' })),
  bmBody: plBody(4.5, 10.5, [{ s: ruCut(BM_BODY, 4.5, 10.5) }], null,
    plFrom('fuselageW', { family: 'Stratobomber', name: 'Stratobomber Fuselage', ru: 'bmBody', tier: 2, desc: 'Six metres of a jet bomber\'s fuselage: fuel tanks and the bomb bay.' })),
  bmFwd: plBody(10.5, 16.5, [{ s: ruCut(BM_BODY, 10.5, 16.5) }], null,
    plFrom('fuselageW', { family: 'Stratobomber', name: 'Stratobomber Forward Fuselage', ru: 'bmBody', tier: 2, desc: 'The front of a jet bomber\'s fuselage, under the turret: fuel and the crew\'s gear.' })),
  bmNose: plBody(16.5, 19.9, [{ s: ruCut(BM_BODY, 16.5, 19.9) }], [{ s: BM_GLASS, n: 2, nb: 6, frames: [0.3, 0.62] }, { s: BM_NOSE, n: 2, nb: 2, frames: [0.5] }],
    plFrom('cockpitAir', { family: 'Stratobomber', name: 'Stratobomber Nose', ru: 'bmNose', tier: 2, desc: 'A jet bomber\'s nose: the crew under a fighter-like bubble canopy, the bomb aimer in the glazed tip.' })),
  bmWing: plWingOf('wingL', { family: 'Stratobomber', name: 'Stratobomber Wing', desc: 'A long, thin wing swept at 35°, flexing in turbulence. Hang the engines under it.' },
    [[0, 2.5, -2.5], [0.09, 2.5, -2.5], [1, -2.9, -3.8]]),
  // ---- the Spectre
  spBay: plBody(4.0, 8.0, [{ s: ruCut(SP_BODY, 4.0, 8.0) }], null,
    plFrom('bombBay', { family: 'Spectre', name: 'Spectre Bomb Bay', ru: 'spBay', desc: 'A stealth striker\'s faceted belly with four bombs inside, behind doors that open only to drop them.' })),
  spBody: plBody(8.0, 13.0, [{ s: ruCut(SP_BODY, 8.0, 13.0) }], null,
    plFrom('fuselageStealth', { family: 'Spectre', name: 'Spectre Fuselage', aero: true, ru: 'spBody', stealth: 0.6522, // (its box smaller than the Stealth Fuselage's, the Spectre as stealthy as before: 0.4709)
       desc: 'A stealth striker\'s faceted middle: every face tilted to throw radar away, the fuel inside.' })),
  spNose: plBody(13.0, 17.6, [{ s: ruCut(SP_BODY, 13.0, 17.6) }], [{ s: SP_GLASS, n: 1, nb: 6, frames: [0.3] }],
    plFrom('cockpitStealth', { family: 'Spectre', name: 'Spectre Nose', ru: 'spNose', desc: 'A faceted pyramid of a nose with a faceted, gold-tinted canopy. Radar barely sees it. Room inside for a radar set (Radar tab).' })),
  spWing: plWingOf('wingDelta', { family: 'Spectre', name: 'Spectre Wing', desc: 'A wing swept back at 67°, faceted like the body: lifts well enough, hides better.' },
    [[0, 3.5, -3.5], [0.3, 2.6, -3.5], [1, -3.3, -3.5]]),
  ksWing: Object.assign({}, PARTS.wingSwing, { family: 'Kestrel', name: 'Kestrel Swing Wings', plainTip: true }),
};
for (const k in PLANE_PARTS) {
  const d = PLANE_PARTS[k]; for (const f in d) if (d[f] === undefined) delete d[f];
  if (d.areaOf) { d.fill = +(d.areaOf / (d.w * d.depth)).toFixed(3); delete d.areaOf; } d.type = k; d.maxTemp = d.maxTemp || 2000; PARTS[k] = d; }
function armourMassT(def, mm) { const a = def.armour; return a && Number.isFinite(mm) ? def.mass + massPerMm(def) * (mm - a.mm) : def.mass; }
function armourCostDelta(def, mm) {
  const m = cleanMm(mm, def);
  return m == null ? 0 : Math.round((armourMassT(def, m) - def.mass) * (def.armour.mat === 'composite' ? 900 : 400));
}

let _partSeq = 1;
// z: where the part sits across the blueprint (see partZ); att: the id of the part it is attached to;
// skin: its paint (SKINS), null for its own look.
function makePart(type, x, y, extra) {
  const def = PARTS[type];
  const p = { id: _partSeq++, type, def, x, y, z: partDefaultZ(def), att: null, skin: null, flip: x < 0, fuel: partFuelKg(def), active: false, deployed: 0, temp: AMBIENT_T };
  if (def.weapon) { p.ammo = def.weapon.ammo; p.store = partStoreKg(def); }
  if (extra) Object.assign(p, extra);
  if (!Number.isFinite(p.z)) p.z = partDefaultZ(def);
  if (p.att === undefined) p.att = null;
  if (p.skin === undefined) p.skin = null;
  return p;
}
// Parts turn in 90° steps about their centre: p.rot = 0..3, counterclockwise in part space.
function partDims(p) { const d = p.def; return p.rot & 1 ? { w: d.h, h: d.w } : { w: d.w, h: d.h }; }
// A point given relative to the centre of the unturned part -> part space.
function partPt(p, lx, ly) {
  switch (p.rot & 3) {
    case 1: return { x: p.x - ly, y: p.y + lx };
    case 2: return { x: p.x - lx, y: p.y - ly };
    case 3: return { x: p.x + ly, y: p.y - lx };
    default: return { x: p.x + lx, y: p.y + ly };
  }
}
const PART_AXES = [{ x: 0, y: 1 }, { x: -1, y: 0 }, { x: 0, y: -1 }, { x: 1, y: 0 }];
// Where the part's own "up" points: engines thrust along it, wings fly along it.
function partAxis(p) { return PART_AXES[p.rot & 3]; }
// A part's mirror image across the stack's axis is turned the other way.
function mirrorRot(k) { return (4 - ((k || 0) & 3)) & 3; }
function partRect(p) {
  const { w, h } = partDims(p);
  return { l: p.x - w / 2, r: p.x + w / 2, b: p.y - h / 2, t: p.y + h / 2 };
}
// Size across the build plane (z): round parts are as deep as they are wide, wings span it.
function partDepth(p) {
  const d = p.def;
  if (d.depth) return d.depth;
  if (d.wing) return d.wing.span;
  if (d.fin || d.shape === 'vtail' || d.shape === 'tailrotor') return 0.15;
  if (d.wheel) return 0.4;
  return d.w;
}

// ---------------------------------------------------------------------------
// Depth: the third axis, across the blueprint (z). The 2D blueprint looks along it from +z; for planes
// +z is the right wing. A part's p.z is where it sits along it. Twin parts (def.twinZ: engine pods,
// stores, floats, twin tails) are a pair, one each side, and their p.z is how far out each one sits.
// Wings span both sides through the centre and rocket legs and fins stand in fours around the stack,
// so those always sit at z = 0.
const PART_Z_MAX = 20;
// [C1] a ship part's depth may go further out: a carrier's sponsons and lifts hang 20-38 m off her centre line (every other
// part keeps PART_Z_MAX, so an old design loads exactly as before)
const SHIP_Z_MAX = 40;
function zMax(d) { return d && d.ship ? SHIP_Z_MAX : PART_Z_MAX; }
function hasOwn(o, k) { return o != null && Object.prototype.hasOwnProperty.call(o, k); }
function zLocked(d) { return !!(d.wing || d.leg || d.fin); }
function partDefaultZ(d) { return zLocked(d) ? 0 : d.twinZ || 0; }
function twinMinZ(d) { return partDepth({ def: d }) / 2 + 0.05; } // closer in, the two halves would overlap
function cleanZ(z, d) {
  if (zLocked(d)) return 0;
  if (!Number.isFinite(z)) return partDefaultZ(d);
  if (d.twinZ) return clamp(Math.abs(z), twinMinZ(d), zMax(d));
  return clamp(z, -zMax(d), zMax(d));
}
// The part's depth: the centre for one part, how far out each one sits for a twin pair (>= 0).
function partZ(p) {
  const d = p.def;
  if (zLocked(d)) return 0;
  const z = Number.isFinite(p.z) ? p.z : partDefaultZ(d);
  return d.twinZ ? Math.abs(z) : z;
}
// Where its mass sits across: a pair balances out at 0.
function partZc(p) { return p.def.twinZ ? 0 : partZ(p); }
// The depth of each copy: both sides of a pair, else the part itself.
function partZs(p) { const z = partZ(p); return p.def.twinZ ? [-z, z] : [z]; }
// Its boxes in 3D, [l, r, b, t, near, far]: the side-view rectangle at each copy's depth.
function partBoxes(p) {
  const R = partRect(p), hd = partDepth(p) / 2;
  return partZs(p).map((z) => [R.l, R.r, R.b, R.t, z - hd, z + hd]);
}

// Wheel centre and radius in part space. Most wheels hang below an upright strut; landing gear
// struts run sideways, with the wheel at the outer end (away from the fuselage).
function wheelGeom(p) {
  const d = p.def, r = d.wheel.r || Math.min(d.w, d.h) * 0.45;
  const c = d.shape === 'gear' ? partPt(p, (p.flip ? -1 : 1) * (d.w / 2 - r), 0) : partPt(p, 0, -d.h * 0.05);
  return { x: c.x, y: c.y, r };
}

// How far two ranges overlap (negative: the gap between them).
function spanOverlap(a0, a1, b0, b1) { return Math.min(a1, b1) - Math.max(a0, b0); }
// Two parts are attached if they share a face: flush in one axis, overlapping in the other two.
function partsTouch(a, b) {
  const A = partRect(a), B = partRect(b), eps = 0.02, m = 0.1;
  const ox = spanOverlap(A.l, A.r, B.l, B.r), oy = spanOverlap(A.b, A.t, B.b, B.t);
  const ty = ox > m && (Math.abs(A.t - B.b) < eps || Math.abs(B.t - A.b) < eps), tx = oy > m && (Math.abs(A.r - B.l) < eps || Math.abs(B.r - A.l) < eps);
  if (!ty && !tx && !(ox > m && oy > m)) return false;
  const ha = partDepth(a) / 2, hb = partDepth(b) / 2, mz = Math.min(m, ha, hb);
  for (const za of partZs(a)) for (const zb of partZs(b)) {
    const oz = spanOverlap(za - ha, za + ha, zb - hb, zb + hb);
    if ((ty || tx) && oz > mz) return true;
    if (ox > m && oy > m && Math.abs(oz) < eps && !legacyTwin(a) && !legacyTwin(b)) return true; // side by side across the blueprint
  }
  return false;
}
// A pair placed before parts had a depth (no att, at its catalogue spread): it keeps the side-view rules
// it was built with, overlapping the hull it hangs beside and joined only as its pylons show.
function legacyTwin(p) { return !!p.def.twinZ && p.att === null && Math.abs(partZ(p) - p.def.twinZ) < 5e-4; }
// The same in the side view alone, as parts joined before they had a depth.
function partsTouch2D(a, b) {
  const A = partRect(a), B = partRect(b), eps = 0.02, m = 0.1;
  const ox = spanOverlap(A.l, A.r, B.l, B.r), oy = spanOverlap(A.b, A.t, B.b, B.t);
  return (ox > m && (Math.abs(A.t - B.b) < eps || Math.abs(B.t - A.b) < eps)) || (oy > m && (Math.abs(A.r - B.l) < eps || Math.abs(B.r - A.l) < eps));
}
// Do the parts' boxes overlap by more than m (side view) and mz (across)?
function partsOverlap(a, b, m = 0.02, mz = m) {
  const A = partRect(a), B = partRect(b);
  if (spanOverlap(A.l, A.r, B.l, B.r) <= m || spanOverlap(A.b, A.t, B.b, B.t) <= m) return false;
  const ha = partDepth(a) / 2, hb = partDepth(b) / 2;
  for (const za of partZs(a)) for (const zb of partZs(b)) if (spanOverlap(za - ha, za + ha, zb - hb, zb + hb) > mz) return true;
  return false;
}
// Wings and tail surfaces are thin plates that may pass through the hull they are mounted on (a mid or
// low wing, a fin on the tail cone), and engine pods and drop tanks hang off wings. So a surface and a
// non-surface may overlap, and overlapping is how they attach; two parts of the same sort may not. A
// wing and a fin are plates at right angles, so a fin may stand through a tailplane too.
function isSurface(d) { return !!(d.wing || d.shape === 'vtail'); }
function surfaceKind(d) { return d.wing ? 'wing' : d.shape === 'vtail' ? 'fin' : null; }
function partsMix(a, b) { const sa = surfaceKind(a.def), sb = surfaceKind(b.def); return sa !== sb && !!(sa || sb); }
// ---------------------------------------------------------------------------
// Outlines. A part's 3D model (parts3d.js) is built from its outline: revolved for the round shapes
// (LATHE_SHAPES), extruded for the flat ones (PART_FLAT_DEPTH, else up to a metre deep), or by a recipe of its own
// (PART_RECIPE). The builder's clash test reads the same outlines, so parts can sit as close as their 3D shapes let them.
const LATHE_SHAPES = new Set(['pod', 'probe', 'probeL', 'tank', 'fuselage', 'srb', 'sep', 'nose', 'adapter', 'tailcone', 'engine', 'spike', 'ion', 'shield', 'jet', 'cockpit',
  'jetnose', 'airnose', 'float', 'droptank', 'glassnose', 'bubble', 'cabin', 'rwr', 'tcast', 'tring', 'radarset', 'mastdome',
  'dbody', 'dcharge', 'dspool']); // (the drones': the munition body, the charges and the fibre spools)
// (the ground update's: hulls and plate turrets are extrusions of their outlines, cast turrets and rings lathes)
const PART_RECIPE = { chute: 'chute', fin: 'extrude', vtail: 'vtail', leg: 'leg', rcs: 'rcs', girder: 'girder', chassis: 'chassis', cab: 'cab',
  wing: 'wing', elevator: 'wing', prop: 'prop', rotor: 'rotor', tailrotor: 'tailRotor', wheel: 'wheel', gear: 'gear', airbrake: 'airbrake',
  gun: 'gun', gunpod: 'store', rocketpod: 'store', missile: 'store', bomb: 'store', biplane: 'biplane', rotodome: 'rotodome', skid: 'skid', ecm: 'ecm',
  turret: 'turret', dronecore: 'drone', ruLoft: 'ruLoft', us4body: 'us4body', shull: 'shipHull', // (shipHull: the ships update's hull loft)
  ttrack: 'trackUnit', twheel: 'awheel', tgun: 'tankGun', tlaunch: 'launcher', tradar: 'radarAnt', tkit: 'kit',
  // (the drones' frames, motors, boxes, legs, guards and missile rails: built from drLayout inside their boxes, and
  // clashing as boxes)
  dframe: 'droneFrame', dmotor: 'droneMotor', dbox: 'droneBox', dlegs: 'droneLegs', dguard: 'droneGuard', dmissile: 'droneMissile' };

// A stand-in canvas context that records the path calls partPath() makes as polygons
// [x0, y0, x1, y1, ...], flattening curves. Anything else it might call is a no-op.
function pathRecorder() {
  const polys = [], stack = [];
  let cur = null, has = false, sx = 0, sy = 0, cx = 0, cy = 0, m = [1, 0, 0, 1, 0, 0];
  const pt = (x, y) => { cur.push(m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]); cx = x; cy = y; };
  const ensure = (x, y) => { if (!cur) c.moveTo(has ? cx : x, has ? cy : y); };
  const c = {
    polys,
    beginPath() { polys.length = 0; cur = null; has = false; },
    moveTo(x, y) { cur = []; polys.push(cur); pt(x, y); sx = x; sy = y; has = true; },
    lineTo(x, y) { if (!cur && !has) c.moveTo(x, y); else { ensure(x, y); pt(x, y); } },
    closePath() { if (cur) { cur = null; cx = sx; cy = sy; } },
    bezierCurveTo(x1, y1, x2, y2, x, y) {
      ensure(x1, y1);
      const x0 = cx, y0 = cy;
      for (let i = 1; i <= 16; i++) {
        const t = i / 16, u = 1 - t;
        pt(u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x, u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y);
      }
    },
    quadraticCurveTo(x1, y1, x, y) {
      ensure(x1, y1);
      const x0 = cx, y0 = cy;
      for (let i = 1; i <= 12; i++) { const t = i / 12, u = 1 - t; pt(u * u * x0 + 2 * u * t * x1 + t * t * x, u * u * y0 + 2 * u * t * y1 + t * t * y); }
    },
    arc(x, y, r, a0, a1, ccw) { c.ellipse(x, y, r, r, 0, a0, a1, ccw); },
    ellipse(x, y, rx, ry, rot, a0, a1, ccw) {
      let s = a1 - a0;
      if (!ccw) s = s >= TAU ? TAU : ((s % TAU) + TAU) % TAU;
      else s = -s >= TAU ? -TAU : -((((a0 - a1) % TAU) + TAU) % TAU);
      const n = Math.max(2, Math.ceil(Math.abs(s) / (TAU / 48))), cr = Math.cos(rot), sr = Math.sin(rot);
      for (let i = 0; i <= n; i++) {
        const a = a0 + (s * i) / n, ex = rx * Math.cos(a), ey = ry * Math.sin(a);
        c.lineTo(x + ex * cr - ey * sr, y + ex * sr + ey * cr);
      }
    },
    rect(x, y, w, h) { c.moveTo(x, y); pt(x + w, y); pt(x + w, y + h); pt(x, y + h); c.closePath(); },
    roundRect(x, y, w, h) { c.rect(x, y, w, h); },
    save() { stack.push(m.slice()); },
    restore() { if (stack.length) m = stack.pop(); },
    translate(x, y) { m[4] += m[0] * x + m[2] * y; m[5] += m[1] * x + m[3] * y; },
    rotate(a) {
      const co = Math.cos(a), si = Math.sin(a), [a0, b0, c0, d0] = m;
      m[0] = a0 * co + c0 * si; m[1] = b0 * co + d0 * si; m[2] = c0 * co - a0 * si; m[3] = d0 * co - b0 * si;
    },
    scale(x, y) { m[0] *= x; m[1] *= x; m[2] *= y; m[3] *= y; },
  };
  return new Proxy(c, { get: (o, k) => (k in o ? o[k] : NOOP) });
}

// 3D silhouettes for the aircraft and ground shapes follow the spec geometry rather than partPath, so a
// canopy bubble in a 2D outline never gets revolved into the hull. Coordinates are relative to the centre.
const PART_PROFILE = {
  probeL(c, w, h) { c.rect(-w / 2, -h / 2, w, h * 0.75); },
  ion(c, w, h) {
    const y = -h / 2 + h * 0.3;
    c.rect(-w * 0.4, y, w * 0.8, h * 0.7);
    c.moveTo(-w * 0.4, y); c.ellipse(0, y, w * 0.4, h * 0.3, 0, Math.PI, TAU); c.closePath();
  },
  cockpit(c, w, h) { // nose at +y, canopy (added separately) on the -x side
    const b = -h / 2, t = h / 2;
    c.moveTo(-w / 2, b); c.lineTo(w / 2, b); c.lineTo(w / 2, b + h * 0.28);
    c.bezierCurveTo(w / 2, b + h * 0.72, w * 0.26, t, w * 0.12, t);
    c.lineTo(0, t);
    c.bezierCurveTo(-w * 0.3, t, -w / 2, b + h * 0.88, -w / 2, b + h * 0.6);
    c.closePath();
  },
  tailcone(c, w, h, d) { // the -x edge stays straight; the +x edge sweeps up to it
    const b = -h / 2, t = h / 2, bw = d.botW || w * 0.35;
    c.moveTo(-w / 2, b); c.lineTo(-w / 2 + bw, b);
    c.bezierCurveTo(-w / 2 + bw + w * 0.12, b + h * 0.4, w / 2, t - h * 0.5, w / 2, t);
    c.lineTo(-w / 2, t); c.closePath();
  },
  jet(c, w, h) {
    const b = -h / 2, t = h / 2;
    c.moveTo(-w * 0.3, b); c.lineTo(w * 0.3, b);
    c.bezierCurveTo(w * 0.4, b + h * 0.22, w / 2, b + h * 0.4, w / 2, b + h * 0.62);
    c.bezierCurveTo(w / 2, t - h * 0.1, w * 0.47, t, w * 0.43, t);
    c.lineTo(-w * 0.43, t);
    c.bezierCurveTo(-w * 0.47, t, -w / 2, t - h * 0.1, -w / 2, b + h * 0.62);
    c.bezierCurveTo(-w / 2, b + h * 0.4, -w * 0.4, b + h * 0.22, -w * 0.3, b);
    c.closePath();
  },
  jetnose(c, w, h, d) { HULLS.jetnose(c, 0, 0, w, h, d); },
  airnose(c, w, h, d) { HULLS.airnose(c, 0, 0, w, h, d); },
  float(c, w, h, d) { HULLS.float(c, 0, 0, w, h, d); },
  droptank(c, w, h, d) { HULLS.droptank(c, 0, 0, w, h, d); },
  rwr(c, w, h, d) { HULLS.rwr(c, 0, 0, w, h, d); },
  cab(c, w, h) { // side view, driving towards +x
    const l = -w / 2, r = w / 2, b = -h / 2, t = h / 2;
    c.moveTo(l, b); c.lineTo(r, b); c.lineTo(r, b + h * 0.45); c.lineTo(r - w * 0.05, b + h * 0.53);
    c.lineTo(r - w * 0.3, b + h * 0.56); c.lineTo(r - w * 0.46, t); c.lineTo(l + w * 0.06, t); c.lineTo(l, t - h * 0.08);
    c.closePath();
  },
};

function partOutline(d, flip) {
  const c = pathRecorder(), P = PART_PROFILE[d.shape];
  if (P) P(c, d.w, d.h, d); else partPath(c, outlineDummy(d, flip));
  return c.polys.filter((q) => q.length >= 6);
}

// Horizontal extent of the outline at height y.
function outlineSpan(polys, y) {
  let lo = Infinity, hi = -Infinity;
  for (const P of polys) for (let i = 0, n = P.length; i < n; i += 2) {
    const j = (i + 2) % n, y1 = P[i + 1], y2 = P[j + 1];
    if ((y1 <= y) !== (y2 <= y)) { const x = P[i] + ((y - y1) * (P[j] - P[i])) / (y2 - y1); if (x < lo) lo = x; if (x > hi) hi = x; }
  }
  return lo <= hi ? [lo, hi] : null;
}
const PART_FLAT_DEPTH = { fin: 0.12 };
const NOOP = () => {};
// A part to draw an outline from: at the origin, unturned.
function outlineDummy(d, flip) { return { def: d, type: d.type, x: 0, y: 0, flip: !!flip, skin: null, deployed: 0, used: false, firing: 0, temp: AMBIENT_T, spin: 0, deflect: 0 }; }

// The builder's clash test reads the parts' 3D shapes, height by height along the axis they run on: a round part
// (revolved in 3D) is a disc at each height, as wide as its outline there; a flat one (extruded) is its outline,
// as deep as its model; a lofted jet body is its side outline, as deep as its box. Parts built some other way
// (gear, props, guns, wings, rocket fins) keep their box. A round part's 2D path counts as well as its 3D
// profile, so a canopy drawn in 2D still takes room. Cached per type and side.
// The model's fittings that stand out of its outline (canopies, nozzle lips, intake frames): how far, in metres
// (CLASH_PAD: the shape grows by that much all round), or so far that the part keeps its box (CLASH_BOXED: canopies
// of the tandem, stealth and look-alike noses, float struts, drop-tank pylons, radiator fins, tail booms).
// Measured from the 3D models; test/browser/builder-shapes.mjs checks every model still fits inside its shape.
const CLASH_PAD = { cockpit: 0.11, cockpitS: 0.09, cockpitJet: 0.22, cockpitAir: 0.21, cockpitWarbird: 0.11, heatShield: 0.07, heatShieldL: 0.1,
  us4f4Nose: 0.04, us4f4Intakes: 0.08, us4f4Gun: 0.05, us4f16Nose: 0.03, us4f16Intake: 0.16, us4f15Nose: 0.04, us4f15Intakes: 0.05,
  ruIRST: 0.13, ruAL41F1: 0.12, ruAL41: 0.12, ruAL31: 0.11, ruR25: 0.1, ruRD33: 0.1, ruNacelle27: 0.03, ruNacelle29: 0.03, ruNacelle57: 0.03,
  us5Eng22: 0.11, us5Eng35: 0.11, us5Gun: 0.13, us5Bay22: 0.04,
  mstCowl: 0.1, camPit: 0.09, bsPit: 0.05 }; // (PR #62: the Mustang's carburettor intake, the Camel's guns, the Barnstormer's windscreen)
const CLASH_BOXED = new Set(['prometheus', 'hawk', 'floats', 'dropTanks', 'cockpitTandem', 'cockpitStealth', 'us5Nose22', 'us5Nose35', 'us5Aft35', 'ruNose21',
  'us4f4Engines', 'us4f16Engine', 'us4f15Engines']);
const CLASH_STEP = 0.01; // (the outline's extent is looked up every centimetre up the part)
const CLASH_SHAPES = new Map();
function clashShape(d, flip) {
  const key = d.type + (flip ? '|f' : '');
  let S = CLASH_SHAPES.get(key);
  if (S) return S;
  const r = d.body3d || (d.shape === 'sep' && d.side ? 'box' : PART_RECIPE[d.shape] || (LATHE_SHAPES.has(d.shape) ? 'lathe' : 'extrude'));
  const keep = CLASH_BOXED.has(d.type), round = r === 'lathe' && !keep, flat = r === 'extrude' && !d.fin && !d.leg && !keep, loft = (r === 'us5' || r === 'ruLoft' || r === 'us4body' || r === 'shipHull') && !d.wheel && !isSurface(d) && !keep;
  let polys = round || flat || loft ? partOutline(d, flip) : [];
  // (PR #62) a stock plane's body (plBody: plY) wears its canopies on top of its hull, where the jets' sit inside theirs,
  // and some of its lofts end inside the part (the Mustang's scoop at its mouth, a windscreen's front): its outline here
  // is every loft, hull and glass, each run 1.2 cm on past its own ends (the flat end face, met on the centimetre
  // lattice from the outside), clipped to the hull's length (past it the box, as for every part). The jets' as before.
  if (loft && d.plY != null && r === 'ruLoft') polys = plClash(d);
  if (round && PART_PROFILE[d.shape]) { const c = pathRecorder(); partPath(c, outlineDummy(d, flip)); polys = polys.concat(c.polys.filter((q) => q.length >= 6)); }
  if (!polys.length) S = { box: true, round: false, polys: [[-d.w / 2, -d.h / 2, d.w / 2, -d.h / 2, d.w / 2, d.h / 2, -d.w / 2, d.h / 2]], ys: [-d.h / 2, d.h / 2], depth: 0, pad: 0 };
  else {
    S = { box: false, round, polys, ys: [...new Set(polys.flatMap((P) => P.filter((v, i) => i & 1)))].sort((a, b) => a - b), depth: flat ? d.depth || PART_FLAT_DEPTH[d.shape] || Math.min(d.w, 1) : 0, pad: CLASH_PAD[d.type] || 0, w: d.w, h: d.h };
    const n = Math.ceil(d.h / CLASH_STEP) + 1; // (NaN: no outline at that height)
    S.lo = new Float32Array(n); S.hi = new Float32Array(n);
    for (let i = 0; i < n; i++) { const sp = outlineSpan(polys, Math.min(d.h / 2, -d.h / 2 + i * CLASH_STEP)); S.lo[i] = sp ? sp[0] : NaN; S.hi[i] = sp ? sp[1] : NaN; }
  }
  CLASH_SHAPES.set(key, S);
  return S;
}
function plClash(d) {
  const L = ruLofts(d), all = [...L.hull, ...L.glass].map((l) => l.st).filter((st) => st.length > 1);
  const ys = L.hull.flatMap((l) => l.st.map((s) => s.y)), a = Math.min(...ys), b = Math.max(...ys), out = [];
  for (const st0 of all) {
    const st = [{ y: st0[0].y - 0.012, top: st0[0].top, bot: st0[0].bot }, ...st0, { y: st0[st0.length - 1].y + 0.012, top: st0[st0.length - 1].top, bot: st0[st0.length - 1].bot }], c = [];
    for (let i = 0; i < st.length; i++) {
      const s = st[i]; if (s.y >= a && s.y <= b) c.push(s);
      const n = st[i + 1];
      if (n && n.y > s.y) for (const y of [a, b]) if (s.y < y && n.y > y) { const k = (y - s.y) / (n.y - s.y); c.push({ y, top: s.top + (n.top - s.top) * k, bot: s.bot + (n.bot - s.bot) * k }); }
    }
    c.sort((p, q) => p.y - q.y);
    if (c.length < 2) continue;
    const P = [];
    for (const q of c) P.push(q.top, q.y);
    for (let i = c.length - 1; i >= 0; i--) P.push(c[i].bot, c[i].y);
    out.push(P);
  }
  return out;
}
// The shape's extent across at local height ly: [lo, hi, solid]. Past the ends of its outline, but still inside its
// box, it is the box (solid: fittings drawn beyond the outline, such as nozzles); null in a gap of the outline.
function clashSpan(S, ly) {
  if (S.box || ly < S.ys[0] - 1e-6 || ly > S.ys[S.ys.length - 1] + 1e-6) return [-S.w / 2 || 0, S.w / 2 || 0, true];
  const f = (ly + S.h / 2) / CLASH_STEP, i = Math.max(0, Math.min(S.lo.length - 2, Math.floor(f))), t = f - i;
  const a0 = S.lo[i], a1 = S.lo[i + 1], b0 = S.hi[i], b1 = S.hi[i + 1];
  if (a0 !== a0) return a1 !== a1 ? null : [a1, b1, false];
  if (a1 !== a1) return [a0, b0, false];
  return [a0 + (a1 - a0) * t, b0 + (b1 - b0) * t, false];
}
// A part's turn: 0 to 3 quarters. Along its own axis (y, or x when turned a quarter) a local height ly sits at u.
function clashU(p, k, ly) { return k === 0 ? p.y + ly : k === 1 ? p.x - ly : k === 2 ? p.y - ly : p.x + ly; }
// Where the shape is across that axis at u, in part space: [v0, v1, solid], or null where it has no outline.
function clashSection(p, S, k, u) {
  const s = S.box ? [-p.def.w / 2, p.def.w / 2, true] : clashSpan(S, k === 0 ? u - p.y : k === 1 ? p.x - u : k === 2 ? p.y - u : u - p.x);
  if (!s) return null;
  const c = k & 1 ? p.y : p.x, e = s[2] ? 0 : S.pad;
  return k < 2 ? [c + s[0] - e, c + s[1] + e, s[2]] : [c - s[1] - e, c - s[0] + e, s[2]];
}
// How far two parts' sections at u cut into each other, the deepest of their copies (-Infinity: nothing there).
function sectionsCutAt(a, A, ka, b, B, kb, u) {
  const sa = clashSection(a, A, ka, u), sb = sa && clashSection(b, B, kb, u);
  if (!sb) return -Infinity;
  // a solid section is the part's box; a padded flat one is deeper by the padding both sides
  const ra = A.round && !sa[2], rb = B.round && !sb[2], da = sa[2] ? partDepth(a) : (A.depth || partDepth(a)) + 2 * A.pad, db = sb[2] ? partDepth(b) : (B.depth || partDepth(b)) + 2 * B.pad;
  let deep = -Infinity;
  for (const za of partZs(a)) for (const zb of partZs(b)) deep = Math.max(deep, sectionsCut(sa, za, ra, da, sb, zb, rb, db));
  return deep;
}
// How far two sections cut into each other (positive: they overlap), each a disc (round) or a rectangle d deep,
// at depth z.
function sectionsCut(sa, za, ra, da, sb, zb, rb, db) {
  if (ra && rb) return (sa[1] - sa[0]) / 2 + (sb[1] - sb[0]) / 2 - Math.hypot((sa[0] + sa[1]) / 2 - (sb[0] + sb[1]) / 2, za - zb);
  if (!ra && !rb) return Math.min(spanOverlap(sa[0], sa[1], sb[0], sb[1]), spanOverlap(za - da / 2, za + da / 2, zb - db / 2, zb + db / 2));
  const [D, zd, R, zr, dr] = ra ? [sa, za, sb, zb, db] : [sb, zb, sa, za, da]; // a disc and a rectangle
  const cv = (D[0] + D[1]) / 2, dv = Math.max(R[0] - cv, 0, cv - R[1]), dz = Math.max(zr - dr / 2 - zd, 0, zd - zr - dr / 2);
  return (D[1] - D[0]) / 2 - Math.hypot(dv, dz);
}
// Do two parts whose boxes overlap also overlap in shape, by more than m? Parts lying across each other (one
// turned a quarter) are left to their boxes. Sampled at every height where either outline turns and at quarters
// in between (between them each edge runs straight, so how far they cut in rises and falls only once).
// A real hull (d.real, upright and unflipped) meets a part turned across it (a launcher laid along it, a gun) by its
// solid pieces, not its box: a truck's launcher over its bed, behind its cab. The other part is its box; no old part
// takes this path.
function realHullClash(h, o, m) {
  const S = realSolid(h.def), R = partRect(o), hd = partDepth(o) / 2, X0 = R.l - h.x, X1 = R.r - h.x, Y0 = R.b - h.y, Y1 = R.t - h.y;
  for (const z of partZs(o)) {
    const Z0 = z - hd - partZ(h), Z1 = z + hd - partZ(h);
    for (let k = 0; k < S.pieces.length; k++) {
      const pts = h.def.real.pieces[k];
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const p of pts) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); z0 = Math.min(z0, p[2]); z1 = Math.max(z1, p[2]); }
      if (x0 >= X1 - m || x1 <= X0 + m || y0 >= Y1 - m || y1 <= Y0 + m || z0 >= Z1 - m || z1 <= Z0 + m) continue;
      let apart = false;
      for (const [nx, ny, nz, c] of S.pieces[k]) { // (all eight corners outside one face: apart)
        const near = Math.min(nx * X0, nx * X1) + Math.min(ny * Y0, ny * Y1) + Math.min(nz * Z0, nz * Z1);
        if (near - c >= m) { apart = true; break; }
      }
      if (!apart) return true;
    }
  }
  return false;
}
const realUp = (p) => !!(p.def.real && p.def.real.kind === 'hull' && !((p.rot || 0) & 3) && !p.flip);
function shapesClash(a, b, m) {
  const A = clashShape(a.def, a.flip), B = clashShape(b.def, b.flip), ka = (a.rot || 0) & 3, kb = (b.rot || 0) & 3;
  if ((ka & 1) !== (kb & 1) && (realUp(a) || realUp(b))) return realUp(a) ? realHullClash(a, b, m) : realHullClash(b, a, m);
  if ((A.box && B.box) || (ka & 1) !== (kb & 1)) return true;
  const RA = partRect(a), RB = partRect(b), odd = ka & 1, e = 1e-4;
  const lo = Math.max(odd ? RA.l : RA.b, odd ? RB.l : RB.b) + e, hi = Math.min(odd ? RA.r : RA.t, odd ? RB.r : RB.t) - e;
  if (hi <= lo) return false;
  const us = [lo, hi];
  for (const ly of A.ys) us.push(clashU(a, ka, ly));
  for (const ly of B.ys) us.push(clashU(b, kb, ly));
  us.sort((x, y) => x - y);
  const H = [];
  for (const u of us) if (u >= lo && u <= hi && !(H.length && u - H[H.length - 1] <= e)) H.push(u);
  const cuts = (u) => sectionsCutAt(a, A, ka, b, B, kb, u) > m;
  for (let i = 0; i < H.length; i++) {
    if (cuts(H[i])) return true;
    if (i + 1 < H.length) for (const f of [0.25, 0.5, 0.75]) if (cuts(H[i] + (H[i + 1] - H[i]) * f)) return true;
  }
  return false;
}

// A flush part (def.flush: an internal gun, a chin-gun fairing, a gear leg whose top sits in its well) is set into
// the bodies around it, so it may overlap them (but not another flush part).
function partsClash(a, b) {
  if (!!a.def.twinZ !== !!b.def.twinZ && (legacyTwin(a) || legacyTwin(b))) return false;
  if (!a.def.flush !== !b.def.flush) return false;
  return !partsMix(a, b) && partsOverlap(a, b) && shapesClash(a, b, 0.02);
}
// ---------------------------------------------------------------------------
// Radar sets inside a nose, cockpit or fuselage (the big update). Pure geometry on the parts' real outlines, shared by
// the builder (where a set may go), the joins (which body holds a set placed without att) and the warnings.
// A body a radar set may sit inside: not a wing or tail surface, fin, pod, wheel, leg, weapon, engine, pair, flush or
// inner part, separator, chute, radar or the ground update's armour.
function radarHost(d) { return !!d && !isSurface(d) && !d.fin && !d.pod && !d.wheel && !d.leg && !d.weapon && !d.thrust && !d.twinZ && !d.flush && !d.inner && !d.gv && !d.separator && !d.chute && !d.radarSet; }
// A host's room: its outline's span every centimetre along its own (unturned) axis, from partOutline (the real outline,
// not the clash shape, since CLASH_BOXED noses clash as boxes), round for a lathe shape, else as deep as it is tall at
// that station but no deeper than the part. Cached per type and side, as CLASH_SHAPES.
const INSIDE_SHAPES = new Map();
function insideShape(d, flip) {
  const key = d.type + (flip ? '|f' : '');
  let S = INSIDE_SHAPES.get(key);
  if (S) return S;
  const polys = partOutline(d, flip), n = Math.ceil(d.h / CLASH_STEP) + 1;
  S = { y0: -d.h / 2, n, lo: new Float32Array(n), hi: new Float32Array(n), round: LATHE_SHAPES.has(d.shape), depth: partDepth({ def: d }) };
  for (let i = 0; i < n; i++) { const sp = outlineSpan(polys, Math.min(d.h / 2, -d.h / 2 + i * CLASH_STEP)); S.lo[i] = sp ? sp[0] : NaN; S.hi[i] = sp ? sp[1] : NaN; }
  INSIDE_SHAPES.set(key, S);
  return S;
}
// The span [lo, hi] across the host's axis at local height ly (between the centimetre samples, straight), or null
// outside the part or where the outline has none.
function insideSpan(S, ly) {
  const f = (ly - S.y0) / CLASH_STEP;
  if (!(f >= -1e-6 && f <= S.n - 1 + 1e-6)) return null;
  const i = Math.max(0, Math.min(S.n - 2, Math.floor(f))), t = Math.min(1, Math.max(0, f - i));
  const a0 = S.lo[i], a1 = S.lo[i + 1], b0 = S.hi[i], b1 = S.hi[i + 1];
  if (a0 !== a0 || a1 !== a1) return t < 1e-6 && a0 === a0 ? [a0, b0] : t > 1 - 1e-6 && a1 === a1 ? [a1, b1] : null;
  return [a0 + (a1 - a0) * t, b0 + (b1 - b0) * t];
}
// A point (x, y) in part space taken into H's unturned frame (the inverse of partPt).
function partLocal(H, x, y) { const dx = x - H.x, dy = y - H.y; switch (H.rot & 3) { case 1: return { x: dy, y: -dx }; case 2: return { x: -dx, y: -dy }; case 3: return { x: -dy, y: dx }; default: return { x: dx, y: dy }; } }
// Is set q wholly inside host H, m clear of its skin? (m < 0: a looser test.) Along the host's axis every 2 cm and at
// both ends of the set: a set lying along the host is a disc as wide as the set; one lying across it a box.
function insideOf(q, H, m = 0.04) {
  if (!q || !H || !q.def || !H.def) return false;
  const c = partLocal(H, q.x, q.y), dz = partZ(q) - partZ(H), S = insideShape(H.def, H.flip);
  const along = (((q.rot || 0) ^ (H.rot || 0)) & 1) === 0, d = q.def;
  const len = along ? d.h : d.w, ax = along ? d.w / 2 : d.h / 2, az = d.w / 2; // (the set's half-extents across H and in depth)
  const u0 = c.y - len / 2, u1 = c.y + len / 2, k = Math.max(1, Math.ceil((u1 - u0) / 0.02 - 1e-9));
  for (let i = 0; i <= k; i++) {
    const sp = insideSpan(S, i === k ? u1 : u0 + i * 0.02);
    if (!sp) return false;
    const half = (sp[1] - sp[0]) / 2, mid = (sp[0] + sp[1]) / 2, ox = Math.abs(c.x - mid), oz = Math.abs(dz);
    if (S.round) { if ((along ? Math.hypot(ox, oz) + ax : Math.hypot(ox + ax, oz + az)) + m > half) return false; }
    else if (ox + ax + m > half || oz + az + m > Math.min(half, S.depth / 2)) return false;
  }
  return true;
}
// The first spot inside H for a set of `type` turned `rot`, or null. fwd: the craft's nose in part space (PILOT[kind].F;
// its negative for a tail set): the stations run from H's end that faces it to the other, 2 cm apart, each on the
// outline's middle line. A pose is taken when it is inside (m clear) and clashes with none of `others` (flush against
// flush: never into an internal gun, a gear well or another set). want == null (a tap): the front-most; want {x, y} (a
// drag): the accepted station nearest want along H's axis, within 1 m of it, else null.
function insideSpot(type, rot, H, want, others, fwd, m = 0.04) {
  const d = PARTS[type];
  if (!d || !H || !radarHost(H.def)) return null;
  rot = (rot || 0) & 3;
  const ax = partAxis(H), sgn = ax.x * fwd.x + ax.y * fwd.y >= 0 ? 1 : -1, S = insideShape(H.def, H.flip);
  const len = (((rot ^ (H.rot || 0)) & 1) === 0) ? d.h : d.w, top = H.def.h / 2 - len / 2;
  const wy = want ? (want.x - H.x) * ax.x + (want.y - H.y) * ax.y : 0;
  let best = null, bd = Infinity;
  for (let i = 0; ; i++) {
    const ly = sgn * (top - i * 0.02);
    if (ly * sgn < -top - 1e-9) break;
    if (want && Math.abs(ly - wy) > 1) continue;
    const sp = insideSpan(S, ly);
    if (!sp) continue;
    const at = partPt(H, (sp[0] + sp[1]) / 2, ly), x = +at.x.toFixed(3), y = +at.y.toFixed(3);
    const pose = { id: -1, type, def: d, x, y, z: partZ(H), rot, flip: x < 0, att: null };
    if (!insideOf(pose, H, m) || (others && others.some((o) => o !== H && o.def && partsClash(pose, o)))) continue;
    if (!want) return pose;
    const e = Math.abs(ly - wy);
    if (e < bd) { bd = e; best = pose; }
  }
  return best;
}
// The host a set with no att sits in: the radar hosts whose rect holds its centre (and whose depth holds its z); the
// first that insideOf(s, h, -0.02) accepts, else the smallest rect, else the lowest index. null if none.
function insideHostOf(s, parts) {
  let best = null, ba = Infinity;
  const z = partZ(s);
  for (const h of parts) {
    if (h === s || !radarHost(h.def)) continue;
    const R = partRect(h), hz = partZ(h), hd = partDepth(h) / 2;
    if (s.x < R.l || s.x > R.r || s.y < R.b || s.y > R.t || z < hz - hd || z > hz + hd) continue;
    if (insideOf(s, h, -0.02)) return h;
    const a = (R.r - R.l) * (R.t - R.b);
    if (a < ba) { ba = a; best = h; }
  }
  return best;
}
// What a design's radar parts add up to, for the builder's stats row: the best working forward or all-round radar (the
// longest reach), whether a tail set, a radar missile for air targets (not an aimed launcher's), an active one and a
// radar that guides them are aboard.
const radarWorks = (p) => !p.broken && !(p.hp != null && p.hp <= 0); // (null hp: a part at full health; null <= 0 is true)
// [C4] A ship's own radars (the naval search and fire-control sets, never a radarSet) go in `sea` ({ air, surf: the best
// air and surface search reach, fc: working fire-control radars, cells: vertical launch cells aboard}), only when she has
// one or cells; her cells (w.vls) ride a fire-control radar's lock and are never a plane's radar missiles (no Fit a
// radar for a ship: it had read "Radar: none" in amber, with the button, on every ship with SAM cells).
function radarSummary(parts) {
  let best = null, tail = false, missiles = false, arh = false, guiding = false, sea = null;
  for (const p of parts) {
    const d = p.def, R = d.radarSet, w = d.weapon;
    if (w && w.radar && w.seek === 'air' && !d.aim && !w.vls) { missiles = true; if (w.active) arh = true; }
    if (d.ship && ((w && w.vls) || ((d.searchRadar || d.trackRadar) && radarWorks(p)))) {
      sea = sea || { air: 0, surf: 0, fc: 0, cells: 0 };
      if (w && w.vls) sea.cells++;
      else if (d.trackRadar) sea.fc++;
      else if (d.searchRadar.air) sea.air = Math.max(sea.air, d.searchRadar.range);
      else sea.surf = Math.max(sea.surf, d.searchRadar.range);
    }
    if (!R || !radarWorks(p)) continue;
    if (R.warn) { tail = true; continue; }
    if (R.guide >= 1) guiding = true;
    if (!best || R.range > best.range) best = { name: d.name, kind: R.kind, range: R.range, cone: R.cone };
  }
  const out = { best, tail, missiles, arh, guiding };
  if (sea) out.sea = sea;
  return out;
}
// A radar part's lines on its part card (empty ones left out).
function radarSpecs(R) {
  const km = (m) => +(m / 1000).toFixed(1);
  return [
    `${km(R.range)} km ${R.warn ? 'behind' : R.cone >= 180 ? 'all round' : 'ahead, ±' + R.cone + '°'} (${(R.range * (1 - 0.68) / 1000).toFixed(1)} km against a stealth jet)`,
    R.down ? (R.notch > 0 ? 'looks down (a low target crossing slower than ' + R.notch + ' m/s hides)' : 'looks down') : 'blind to targets below it',
    R.guide ? 'locks in ' + R.lock + ' s (' + (R.lock * (2 - R.eccm)).toFixed(1) + ' s on a jammer)' : '',
    R.guide === 2 ? 'guides radar missiles at ' + R.tws + ' targets; active ones go on alone' : R.guide === 1 ? 'guides radar missiles at ' + R.tws + ' target' + (R.tws > 1 ? 's' : '') : R.warn ? 'warns of an enemy behind (3 km)' : 'guns: leads to 3 km, cues heat seekers',
    R.ground ? 'marks vehicles on the ground (' + km(R.ground) + ' km)' : '',
    R.eccm >= 0.7 ? 'hard to jam' : R.eccm >= 0.3 ? 'resists jamming' : '',
    R.lpi ? 'warning receivers hear it only within ' + (R.range * (1 - R.lpi) / 1000).toFixed(1) + ' km' : '',
  ].filter(Boolean);
}
// The builder's radar warnings, in order (any kind of craft): radar missiles with nothing to guide them, a set that isn't
// inside a body, active missiles that can't go on alone, and two radars looking forward.
function radarProblems(parts) {
  const out = [], radars = parts.filter((p) => p.def.radarSet), byId = new Map(parts.map((p) => [p.id, p]));
  const rocks = parts.filter((p) => { const w = p.def.weapon; return w && w.radar && w.seek === 'air' && !p.def.aim && !w.vls; }); // ([WP9] a ship's launch cells ride her fire-control radar: Ship.kitWarnings)
  const guides = radars.filter((p) => p.def.radarSet.guide >= 1);
  if (rocks.length && !guides.length) {
    if (!radars.length) out.push('Radar-guided missiles need a radar to lock on: fit one inside the nose.');
    else { const b = radars.reduce((m, p) => (!m || (!p.def.radarSet.warn && (m.def.radarSet.warn || p.def.radarSet.range > m.def.radarSet.range)) ? p : m), null); out.push(`The ${b.def.name} can't guide radar missiles: fit a Pulse radar or better.`); }
  }
  const loose = new Set();
  for (const p of radars) if (innerRadar(p.def)) {
    const h = p.att != null ? byId.get(p.att) : null;
    if (!(h && radarHost(h.def) && insideOf(p, h, -0.02))) loose.add(p.def.name);
  }
  for (const n of loose) out.push(`The ${n} isn't inside a nose or fuselage: drag it into one.`);
  if (guides.length && rocks.some((p) => p.def.weapon.active)) {
    const g = guides.reduce((m, p) => (!m || p.def.radarSet.guide > m.def.radarSet.guide || (p.def.radarSet.guide === m.def.radarSet.guide && p.def.radarSet.range > m.def.radarSet.range) ? p : m), null);
    if (g.def.radarSet.guide < 2) out.push(`With a ${g.def.name} the active radar missiles ride it all the way: a pulse-Doppler or better lets them go on alone.`);
  }
  if (radars.filter((p) => !p.def.radarSet.warn && p.def.radarSet.cone < 180).length >= 2) out.push('Two radars look forward: only the best one locks.');
  return out;
}
function partsMounted(a, b) { return partsMix(a, b) && partsOverlap(a, b, 0.04, 0); }
function partsMounted2D(a, b) {
  if (!partsMix(a, b)) return false;
  const A = partRect(a), B = partRect(b);
  return spanOverlap(A.l, A.r, B.l, B.r) > 0.04 && spanOverlap(A.b, A.t, B.b, B.t) > 0.04;
}
// Twin parts placed before parts had a depth (no att) still join whatever they meet in the side view,
// as the pylons drawn for them show: twin tails on the jet pipe, floats under the fuselage.
function pylonLink(a, b) {
  const old = (p) => p.def.twinZ && p.att == null;
  return (old(a) || old(b)) && (partsTouch2D(a, b) || partsMounted2D(a, b));
}

// Which parts hold together: shared faces, surfaces through what they're mounted on, and every part
// attached to another (att), wherever exactly it ended up.
function buildAdjacency(parts) {
  const adj = new Map(), byId = new Map();
  for (const p of parts) { adj.set(p.id, new Set()); byId.set(p.id, p); }
  const link = (a, b) => { adj.get(a.id).add(b.id); adj.get(b.id).add(a.id); };
  const sets = parts.some((p) => innerRadar(p.def)); // (a radar set joins only the body it sits in: never by its faces)
  for (let i = 0; i < parts.length; i++)
    for (let j = i + 1; j < parts.length; j++) {
      const a = parts[i], b = parts[j];
      if (sets && (innerRadar(a.def) || innerRadar(b.def))) continue;
      if (partsTouch(a, b) || partsMounted(a, b) || pylonLink(a, b)) link(a, b);
    }
  // a radar set placed with no att (a template's legacy rows, a hand-edited code) joins the one body it sits inside
  for (const s of parts) if (innerRadar(s.def) && s.att == null) { const h = insideHostOf(s, parts); if (h) link(s, h); }
  for (const p of parts) if (p.att != null && p.att !== p.id && byId.has(p.att)) link(p, byId.get(p.att));
  return adj;
}

// ---------------------------------------------------------------------------
// Designs as saved: [{type, x, y, flip, rot, z?, att?, skin?, mm?}], where att is the index of the part it is
// attached to in the same list (mm: an armoured part's dialled thickness). Only what differs from the defaults is written, so designs saved before
// parts had a depth or paint read back the same.
function designRows(parts) {
  const at = new Map(parts.map((p, i) => [p.id, i]));
  return parts.map((p) => {
    const q = { type: p.type, x: +p.x.toFixed(3), y: +p.y.toFixed(3), flip: p.flip, rot: p.rot || 0 }, z = partZ(p);
    if (Math.abs(z - partDefaultZ(p.def)) > 5e-4) q.z = +z.toFixed(3);
    if (p.att != null && at.has(p.att) && p.att !== p.id) q.att = at.get(p.att);
    if (p.skin) q.skin = p.skin;
    if (p.mm != null && p.def.armour && Math.abs(p.mm - p.def.armour.mm) > 0.5) q.mm = p.mm;
    return q;
  });
}
// ...and back. Rows of unknown parts are dropped only after the links are read, so indices still match;
// anything malformed (from an old version, a pasted code or a peer) falls back to a default.
function partsFromDesign(rows) {
  if (!Array.isArray(rows)) return [];
  const made = rows.map((q) => {
    if (!q || typeof q.type !== 'string' || !hasOwn(PARTS, q.type) || !Number.isFinite(q.x) || !Number.isFinite(q.y)) return null;
    const def = PARTS[q.type], mm = cleanMm(q.mm, def);
    const p = makePart(q.type, clamp(q.x, -500, 500), clamp(q.y, -500, 500), { flip: !!q.flip, rot: (q.rot | 0) & 3, z: cleanZ(q.z, def), skin: cleanSkin(q.skin, def) });
    if (mm != null) p.mm = mm;
    return p;
  });
  made.forEach((p, i) => {
    if (!p) return;
    const a = rows[i].att, h = Number.isInteger(a) && a !== i ? made[a] : null;
    p.att = h ? h.id : null;
  });
  const parts = made.filter(Boolean);
  cleanAtt(parts);
  // a radar set with no att hangs on the body it sits inside (never one that hangs, through others, on the set)
  for (const s of parts) if (innerRadar(s.def) && s.att == null) {
    const h = insideHostOf(s, parts);
    if (h && !attachedTo(parts, [s]).includes(h)) s.att = h.id;
  }
  return parts;
}
// Drop links to parts that aren't there and break any loop (a part attached, through others, to itself).
function cleanAtt(parts) {
  const byId = new Map(parts.map((p) => [p.id, p])), done = new Set();
  for (const p of parts) if (p.att != null && (p.att === p.id || !byId.has(p.att))) p.att = null;
  for (const p of parts) {
    const path = new Set();
    for (let q = p; q && q.att != null && !done.has(q.id); q = byId.get(q.att)) {
      path.add(q.id);
      if (path.has(q.att)) { q.att = null; break; }
    }
    for (const id of path) done.add(id);
  }
  return parts;
}
// Everything attached to these parts, and to what's attached to them, and so on (not the parts themselves).
function attachedTo(parts, roots) {
  const kids = new Map();
  for (const p of parts) if (p.att != null) { if (!kids.has(p.att)) kids.set(p.att, []); kids.get(p.att).push(p); }
  const seen = new Set(roots), out = [], stack = [...roots];
  while (stack.length) for (const k of kids.get(stack.pop().id) || []) if (!seen.has(k)) { seen.add(k); out.push(k); stack.push(k); }
  return out;
}

function componentOf(startId, adj, skip) {
  const seen = new Set([startId]);
  const stack = [startId];
  while (stack.length) {
    const id = stack.pop();
    for (const n of adj.get(id) || []) if (!seen.has(n) && !(skip && skip(n))) { seen.add(n); stack.push(n); }
  }
  return seen;
}

function findControlPart(parts) {
  let best = null;
  for (const p of parts) if (p.def.control && !p.ko && (!best || p.def.control > best.def.control)) best = p; // (ko: a knocked-out crew)
  return best;
}

function designCost(parts) { return parts.reduce((s, p) => s + (p.def || PARTS[p.type]).cost + (p.mm != null ? armourCostDelta(p.def || PARTS[p.type], p.mm) : 0), 0); }

// Exhaust exit of an engine, in part space relative to the part centre.
function nozzleOf(def) {
  switch (def.shape) {
    case 'srb': return { y: -def.h / 2, half: def.w * 0.36 };
    case 'ion': return { y: -def.h / 2, half: def.w * 0.32 };
    case 'spike': return { y: -def.h / 2, half: def.w * 0.42 };
    case 'jet': return { y: -def.h / 2, half: def.w * 0.28 };
    case 'us4body': { const n = def.body.noz && def.body.noz[0]; return n ? { y: n.y1, half: n.r1, x: n.x } : { y: -def.h / 2, half: def.w * 0.28 }; } // (x: the nozzle's height)
    default: return { y: -def.h / 2, half: (def.w * (def.bellBot || 0.8)) / 2 };
  }
}

// ---------------------------------------------------------------------------
// Staging heuristic.
// Segments are the pieces left after removing separators. The segment with the
// control part is the root; each separator joins a segment to one deeper in the tree.
// Stage 1 ignites every engine at the bottom of its column. Each following stage
// fires the deepest remaining separators and ignites engines that are now exposed.

function computeStages(parts, adj, controlId) {
  const byId = new Map(parts.map((p) => [p.id, p]));
  const isSep = (id) => byId.get(id).def.separator;
  const segOf = new Map();
  const segs = [];
  for (const p of parts) {
    if (p.def.separator || segOf.has(p.id)) continue;
    const comp = componentOf(p.id, adj, isSep);
    const idx = segs.length;
    segs.push({ ids: comp, depth: -1, below: [] });
    for (const id of comp) segOf.set(id, idx);
  }
  const root = segOf.get(controlId);
  if (root == null) return [];
  segs[root].depth = 0;
  const seps = [];
  const queue = [root];
  while (queue.length) {
    const si = queue.shift();
    for (const id of segs[si].ids) for (const n of adj.get(id)) {
      if (!isSep(n) || seps.find((s) => s.id === n)) continue;
      const sp = byId.get(n);
      for (const m of adj.get(n)) {
        if (isSep(m)) continue;
        const sj = segOf.get(m);
        if (sj === si || segs[sj].depth >= 0) continue;
        segs[sj].depth = segs[si].depth + 1;
        seps.push({ id: n, far: sj, near: si, depth: segs[sj].depth });
        // a vertical separator hanging under the near segment's engines blocks them until it fires
        if (!sp.def.side && [...segs[si].ids].some((i) => byId.get(i).def.thrust && sp.y < byId.get(i).y)) segs[si].below.push(sj);
        queue.push(sj);
      }
    }
  }
  const attachedSegs = segs.map((s, i) => i).filter((i) => segs[i].depth >= 0);
  const enginesIn = (si) => [...segs[si].ids].map((i) => byId.get(i)).filter((q) => q.def.thrust);
  const stages = [];
  const ignited = new Set();
  const dropped = new Set();
  const exposed = (si) => segs[si].below.every((sj) => dropped.has(sj));
  const igniteExposed = (list) => {
    for (const si of attachedSegs) {
      if (dropped.has(si) || !exposed(si)) continue;
      for (const e of enginesIn(si)) if (!ignited.has(e.id)) { ignited.add(e.id); list.push(e.id); }
    }
  };
  const first = [];
  igniteExposed(first);
  if (first.length) stages.push(first);
  const maxDepth = Math.max(0, ...seps.map((s) => s.depth));
  for (let d = maxDepth; d >= 1; d--) {
    const st = [];
    for (const s of seps) if (s.depth === d) {
      if (!st.includes(s.id)) st.push(s.id);
      const stack = [s.far];
      while (stack.length) {
        const k = stack.pop(); dropped.add(k);
        for (const t of seps) if (t.near === k) stack.push(t.far);
      }
    }
    igniteExposed(st);
    if (st.length) stages.push(st);
  }
  const chutes = parts.filter((p) => p.def.chute && segOf.get(p.id) != null && segs[segOf.get(p.id)].depth >= 0).map((p) => p.id);
  if (chutes.length) stages.push(chutes);
  return stages;
}

function describeStage(ids, byId) {
  const counts = {};
  for (const id of ids) {
    const p = byId.get(id); if (!p) continue;
    const verb = p.def.thrust ? 'Ignite ' + p.def.name : p.def.separator ? 'Separate' : p.def.chute ? 'Deploy parachute' : p.def.name;
    counts[verb] = (counts[verb] || 0) + 1;
  }
  return Object.entries(counts).map(([k, n]) => (n > 1 && !k.startsWith('Separate') ? `${k} ×${n}` : k)).join(' · ') || '—';
}

// Δv estimate by replaying the stage list.
function estimateDeltaV(parts, adj, controlId, stages, useSeaLevel) {
  if (!controlId) return { total: 0, perStage: [], twr: [] };
  const P = parts.map((p) => ({ ...p, fuel: p.fuel }));
  const byId = new Map(P.map((p) => [p.id, p]));
  const A = new Map([...adj].map(([k, v]) => [k, new Set(v)]));
  let attached = componentOf(controlId, A);
  const active = new Set();
  const perStage = [], twr = [];
  let total = 0;
  for (const st of stages) {
    for (const id of st) {
      const p = byId.get(id);
      if (!p || !attached.has(id)) continue;
      if (p.def.thrust && !p.def.air) active.add(id); // air-breathing engines don't count in space
      if (p.def.separator) {
        cutSeparator(id, A, controlId);
        attached = componentOf(controlId, A);
      }
    }
    let dv = 0, firstTwr = 0;
    for (let guard = 0; guard < 24; guard++) {
      const groups = fuelGroups([...attached].map((i) => byId.get(i)), A);
      let F = 0, mdot = 0;
      const burning = [];
      for (const g of groups) {
        const fuel = g.tanks.reduce((s, t) => s + t.fuel, 0);
        const eng = g.engines.filter((e) => active.has(e.id));
        if (fuel <= 1e-6 || !eng.length) continue;
        let gm = 0;
        for (const e of eng) {
          const isp = useSeaLevel ? e.def.ispSL : e.def.ispVac;
          F += e.def.thrust * 1000; gm += e.def.thrust * 1000 / (isp * G0);
        }
        mdot += gm; burning.push({ g, fuel, gm });
      }
      if (!burning.length) break;
      const tBurn = Math.min(...burning.map((b) => b.fuel / b.gm));
      const m0 = [...attached].reduce((s, i) => s + partKg(byId.get(i)), 0);
      if (!firstTwr) firstTwr = F / (m0 * EARTH.surfaceG);
      const m1 = m0 - mdot * tBurn;
      dv += (F / mdot) * Math.log(m0 / m1);
      for (const b of burning) {
        const used = b.gm * tBurn;
        for (const t of b.g.tanks) t.fuel = Math.max(0, t.fuel - used * (t.fuel / b.fuel));
      }
    }
    perStage.push(dv);
    twr.push(firstTwr);
    total += dv;
  }
  return { total, perStage, twr };
}

// Fire a separator: cut its links on the control part's side, so it stays with the piece that falls away.
function cutSeparator(sepId, adj, controlId) {
  for (const n of [...adj.get(sepId)]) {
    adj.get(sepId).delete(n); adj.get(n).delete(sepId);
    if (!componentOf(controlId, adj).has(n)) { adj.get(sepId).add(n); adj.get(n).add(sepId); }
  }
}

// Liquid fuel flows freely inside a segment; separators and solid boosters block it.
// Each solid booster is its own group, burning its own propellant.
function fuelGroups(parts, adj) {
  const ids = new Set(parts.map((p) => p.id));
  const byId = new Map(parts.map((p) => [p.id, p]));
  const seen = new Set();
  const groups = [];
  for (const p of parts) {
    if (seen.has(p.id) || p.def.separator) continue;
    if (p.def.solid) { seen.add(p.id); groups.push({ tanks: [p], engines: [p], solid: true }); continue; }
    if (p.def.battery) { seen.add(p.id); groups.push({ tanks: [p], engines: [p] }); continue; } // an electric motor runs on its own battery
    const comp = componentOf(p.id, adj, (n) => !ids.has(n) || byId.get(n).def.separator || byId.get(n).def.solid || byId.get(n).def.battery);
    const g = { tanks: [], engines: [] };
    for (const id of comp) {
      seen.add(id);
      const q = byId.get(id);
      if (q.def.fuel) g.tanks.push(q);
      if (q.def.thrust) g.engines.push(q);
    }
    groups.push(g);
  }
  return groups;
}

// ---------------------------------------------------------------------------
// Drawing. Called with a transform where 1 unit = 1 metre and +y is up.

const PAL = {
  ink: '#1a1f27', steel: '#79828d', steelLight: '#c4cbd3', steelDark: '#4d545d',
  orange: '#ff7a1a', glass: '#7fd8ff', gold: '#d9a441', goldDark: '#a7782a', hazard: '#ffc93c', chuteA: '#ff7a1a', chuteB: '#f3f1ea',
  shield: '#3a2f2a', shieldLight: '#5a4a40', nuclear: '#7dffb0', ion: '#7fb8ff',
};
// Paint. A skin repaints a part's body; markings that mean something (glass, hazard stripes, nozzles,
// tyres, struts) keep their colours. Purely cosmetic: nothing but the drawing reads it, so a stealth-grey
// wing is no stealthier. base: the body colour (#rrggbb); paint: reuse one of the tuned painters;
// accent: what happens to livery stripes ('keep' them, null to hide them, unset: a tone of the base);
// rough/metal: the finish in 3D.
const SKINS = {
  white: { name: 'Gloss white', base: '#e3e7eb', paint: 'hull', accent: 'keep' },
  light: { name: 'Light grey', base: '#b9c0c7', accent: 'keep' },
  grey: { name: 'Air-superiority grey', base: '#8e98a3' },
  stealth: { name: 'Stealth grey', base: '#4b5058', paint: 'dark', accent: null, rough: 0.85, metal: 0.05 },
  black: { name: 'Night black', base: '#26292e', accent: null, rough: 0.8, metal: 0.1 },
  navy: { name: 'Navy blue', base: '#24344d' },
  blue: { name: 'Blue', base: '#2f6fb7' },
  olive: { name: 'Olive drab', base: '#5f6b52', rough: 0.8, metal: 0.05 },
  tan: { name: 'Desert tan', base: '#c2ad84', rough: 0.75, metal: 0.05 },
  red: { name: 'Racing red', base: '#c8322b' },
  orange: { name: 'Safety orange', base: '#ff7a1a' },
  yellow: { name: 'Trainer yellow', base: '#f2c230' },
  metal: { name: 'Bare metal', base: '#8d96a0', paint: 'metal', accent: 'keep', rough: 0.35, metal: 0.75 },
  // 5th-generation camouflage (camo: a second tone laid over the base in soft blotches; pat: which pattern, us5CamoAt)
  raptor: { name: 'FS-22 two-tone stealth grey', base: '#8a9199', camo: '#6a7179', pat: 0, accent: null, rough: 0.6, metal: 0.22 },
  lightning: { name: 'FS-35 radar-absorbent grey', base: '#5c6269', camo: '#50565d', pat: 1, accent: null, rough: 0.5, metal: 0.25 },
  splinter: { name: 'Aggressor splinter', base: '#97a3ad', camo: '#46505a', pat: 2, accent: null, rough: 0.6, metal: 0.12 },
  // camouflage for the Russian look-alike jets (camo: the pattern over the base, drawn by camoCanvas at the end of this file)
  ruFlanker: { name: 'Sugoi blue', base: '#b7c4ce', camo: { k: 'blotch', c: ['#8fa2b2', '#61788c'], seed: 27, n: 10 }, accent: null, rough: 0.7, metal: 0.1 },
  ruSplinter: { name: 'Grey splinter', base: '#98a3ac', camo: { k: 'splinter', c: ['#6c7883', '#47525d'], seed: 35 }, accent: null, rough: 0.7, metal: 0.1 },
  ruFulcrum: { name: 'MyG grey-green', base: '#b9c0b9', camo: { k: 'blotch', c: ['#8e9b8f', '#6d7c70'], seed: 29 }, accent: null, rough: 0.7, metal: 0.1 },
  ruPixel: { name: 'Digital splinter', base: '#a9b6bf', camo: { k: 'digital', c: ['#7e8d99', '#5b6976', '#c7d1d8'], seed: 57, n: 16, r: 0.7, px: 0.125 }, accent: null, rough: 0.75, metal: 0.08 },
  ruFrontline: { name: 'Frontline camo', base: '#a69c74', camo: { k: 'blotch', c: ['#5c6a40', '#7d5e3f', '#4f5a36'], seed: 21, n: 13, r: 0.75 }, accent: null, rough: 0.75, metal: 0.05 },
  // the US 3rd/4th-generation look-alikes' schemes (patterned as the Russian ones; gull and gunship grey are plain)
  us4viper: { name: 'FS-16 two-tone grey', base: '#7f878e', camo: { k: 'blotch', c: ['#5d646b'], seed: 16, n: 9 }, accent: null, rough: 0.72, metal: 0.08 },
  us4eagle: { name: 'FS-15 blue-grey', base: '#8a949d', camo: { k: 'blotch', c: ['#5d6b7b'], seed: 15, n: 9 }, accent: null, rough: 0.72, metal: 0.08 },
  us4sea: { name: 'Vietnam SEA camouflage', base: '#69734f', camo: { k: 'blotch', c: ['#a78d63', '#3f4a34'], seed: 4, n: 11 }, accent: null, rough: 0.8, metal: 0.05 },
  us4gull: { name: 'Navy gull grey', base: '#a7aaa6', accent: null, rough: 0.7, metal: 0.1 },
  us4gunship: { name: 'Gunship grey', base: '#50565d', accent: null, rough: 0.78, metal: 0.08 },
  // armour's: a plain green, two three-tone schemes and winter white over green (patches sized for a tank, not a jet)
  steppe: { name: 'Steppe green', base: '#4d5a36', accent: null, rough: 0.82, metal: 0.05 },
  ambush: { name: 'Ambush three-tone', base: '#b9a46e', camo: { k: 'blotch', c: ['#5b6a3d', '#7a5136'], seed: 41, n: 52, r: 0.34 }, accent: null, rough: 0.82, metal: 0.05 },
  woodland: { name: 'Woodland three-tone', base: '#55603e', camo: { k: 'blotch', c: ['#614b34', '#24261f'], seed: 53, n: 56, r: 0.32 }, accent: null, rough: 0.82, metal: 0.05 },
  whitewash: { name: 'Winter whitewash', base: '#e2e4df', camo: { k: 'splinter', c: ['#5a623f', '#9a9e92'], seed: 61, n: 26, r: 0.5 }, accent: null, rough: 0.86, metal: 0.03 },
  // [WP5] the ships update's: haze grey, a dark blue-grey, a splinter scheme in ship-sized patches and a patrol boat's white
  // with a slanted red band at the bow (band: the stripe's colours, drawn on a hull's closed bow by shullDraw and the loft)
  navyGrey: { name: 'Haze grey', base: '#8b939a', accent: null, rough: 0.72, metal: 0.15 },
  navyDark: { name: 'Dark blue-grey', base: '#5d666e', accent: null, rough: 0.75, metal: 0.12 },
  navySplinter: { name: 'Naval splinter', base: '#9aa3aa', camo: { k: 'splinter', c: ['#6b757e', '#454e57'], seed: 83, n: 10, r: 1.6 }, accent: null, rough: 0.72, metal: 0.12 },
  patrolWhite: { name: 'Patrol white', base: '#e6e9ea', band: ['#c8322b', '#24477f'], accent: null, rough: 0.6, metal: 0.12 },
};
const SKIN_IDS = Object.keys(SKINS);
// Shapes that are all structure, rubber or cloth: nothing to paint. (A track's fender and road wheels, and an armoured
// wheel's hub, are painted with the hull; their links and tyres keep their colours.)
const NO_SKIN = new Set(['sep', 'shield', 'chute', 'leg', 'wheel', 'gear', 'girder', 'rotor', 'tailrotor', 'radarset', 'dmotor', 'dguard', 'dlegs']);
function skinnable(d) { return !NO_SKIN.has(d.shape); }
function cleanSkin(id, d) { return typeof id === 'string' && hasOwn(SKINS, id) && skinnable(d) ? id : null; }
// The paint a part comes in, as a skin, when it has one worth matching (stealth parts are dark grey; look: a part
// that comes in a camouflage of its own, the 5th-generation ones).
function ownSkin(d) { return d.look || (d.style === 'stealth' ? 'stealth' : null); }
// What a part looks painted in: its skin, else its own look.
function skinOf(p) { return p.skin || ownSkin(p.def); }

// With flat = true, parts are painted without fake cylinder shading (used for 3D textures,
// where real lighting does the shading). skin: the SKINS entry of the part being drawn, if any
// (set by drawPart only).
const PartPaint = { flat: false, skin: null, camoAt: null, xray: null, armour: false, ship: null, bare: false }; // camoAt: [x, y], where a part drawn at the origin really is (a 3D texture), so its camouflage lines up with its neighbours'
// xray: the builder's X-ray (the design's parts, or true): armour drawn as an outline over a faint fill, what is inside
// (inner parts, built-in crew and stores) on top; armour: its armour view (plate edges coloured by thickness). The
// builder sets both around its blueprint only (ground update parts: gvDraw at the end of this file).
// ship [WP16a]: while the builder's blueprint or World's 2D view draws a design with a ship part, its model context
// (shipPaintOf: the vessel's { stealth, aegis, no, name }, parts, and of(p) for a part's { nb, bay, egg }); null otherwise
// bare [tank models]: a 3D texture for a ground part whose fittings are built in 3D (tankmodels.js): its plates, seams,
// rivets, welds and grime only, every fitting drawn on them (lamps, hooks, tools, boxes, drums, grilles, hatches, slits,
// ports, the turret's roof fittings) left out
function darkGradient0(ctx, l, r) { // stealth grey
  if (PartPaint.flat) return '#4b5058';
  const g = ctx.createLinearGradient(l, 0, r, 0);
  g.addColorStop(0, '#2d3036'); g.addColorStop(0.45, '#5a5f68'); g.addColorStop(1, '#33373d');
  return g;
}
function tintGradient0(ctx, l, r, c) { // hull shading in another colour
  if (PartPaint.flat) return c;
  const k = ctx.createLinearGradient(l, 0, r, 0);
  k.addColorStop(0, shade(c, -0.35)); k.addColorStop(0.4, shade(c, 0.12)); k.addColorStop(1, shade(c, -0.25));
  return k;
}
// The painted body: the skin's own painter or its colour with hull shading.
function skinFill(ctx, l, r) {
  const s = PartPaint.skin;
  if (s.camo) return typeof s.camo === 'string' ? us5CamoFill(ctx, s) : camoFill(ctx, s); // (a camouflage: its pattern, in metres; a two-tone one is us5CamoFill's, a patterned one camoFill's, both at the end of this file)
  switch (s.paint) {
    case 'hull': return hullGradient0(ctx, l, r);
    case 'dark': return darkGradient0(ctx, l, r);
    case 'metal': return metalGradient(ctx, l, r);
    default: return tintGradient0(ctx, l, r, s.base);
  }
}
// Body painters: the part's own look unless it wears a skin.
function darkGradient(ctx, l, r) { return PartPaint.skin ? skinFill(ctx, l, r) : darkGradient0(ctx, l, r); }
function tintGradient(ctx, l, r, c) { return PartPaint.skin ? skinFill(ctx, l, r) : tintGradient0(ctx, l, r, c); }
function hullGradient(ctx, l, r) { return PartPaint.skin ? skinFill(ctx, l, r) : hullGradient0(ctx, l, r); }
function goldGradient(ctx, l, r) { return PartPaint.skin ? skinFill(ctx, l, r) : goldGradient0(ctx, l, r); }
// metalGradient stays bare metal (nozzle bells, ramps); bodies made of metal use bodyMetal.
function bodyMetal(ctx, l, r) { return PartPaint.skin ? skinFill(ctx, l, r) : metalGradient(ctx, l, r); }
// A body painted some other way: own() gives its unskinned fill.
function bodyGrad(ctx, l, r, own) { return PartPaint.skin ? skinFill(ctx, l, r) : own(); }
// A flat body colour, and a darker or lighter tone of the body (belly, chines, ribs).
function bodyFlat(hex) { return PartPaint.skin ? PartPaint.skin.base : hex; }
function bodyTone(hex, k) { return PartPaint.skin ? shade(PartPaint.skin.base, k) : hex; }
// A livery stripe or tip: as drawn, hidden, or a tone of the skin.
function accent(css) {
  const s = PartPaint.skin;
  if (!s || s.accent === 'keep') return css;
  if (s.accent === null) return 'rgba(0,0,0,0)';
  return s.accent || shade(s.base, skinLum(s.base) < 0.35 ? 0.22 : -0.25);
}
function skinLum(hex) { const n = parseInt(hex.slice(1), 16); return (0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255; }
function shade(hex, k) { // lighten (k > 0) or darken a #rrggbb colour
  const n = parseInt(hex.slice(1), 16), f = (v) => Math.round(clamp(k > 0 ? v + (255 - v) * k : v * (1 + k), 0, 255));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}
// Sawtooth panel line across a stealth part.
function sawtooth(ctx, l, r, y, k) {
  ctx.beginPath(); ctx.moveTo(l, y);
  const n = 4, dx = (r - l) / n;
  for (let i = 0; i < n; i++) { ctx.lineTo(l + dx * (i + 0.5), y + k); ctx.lineTo(l + dx * (i + 1), y); }
  ctx.stroke();
}
function hullGradient0(ctx, l, r) {
  if (PartPaint.flat) return '#e3e7eb';
  const g = ctx.createLinearGradient(l, 0, r, 0);
  g.addColorStop(0, '#9da6b0'); g.addColorStop(0.3, '#f5f7f9'); g.addColorStop(0.55, '#e6e9ed'); g.addColorStop(1, '#8e97a1');
  return g;
}
function metalGradient(ctx, l, r) {
  if (PartPaint.flat) return '#8d96a0';
  const g = ctx.createLinearGradient(l, 0, r, 0);
  g.addColorStop(0, '#3f454d'); g.addColorStop(0.35, '#b8c0c9'); g.addColorStop(0.6, '#8a939d'); g.addColorStop(1, '#353a41');
  return g;
}
function goldGradient0(ctx, l, r) {
  if (PartPaint.flat) return '#d6a243';
  const g = ctx.createLinearGradient(l, 0, r, 0);
  g.addColorStop(0, '#8c6420'); g.addColorStop(0.35, '#f0c35c'); g.addColorStop(0.65, '#d9a441'); g.addColorStop(1, '#7c5718');
  return g;
}

// Airfoil half-thickness (NACA 00xx, 1 at the thickest point); f = 0 at the leading edge.
function foilHalf(f) { return (0.2969 * Math.sqrt(f) - 0.126 * f - 0.3516 * f * f + 0.2843 * f ** 3 - 0.1036 * f ** 4) / 0.1; }

// Wing cross-section: leading edge at +y, turned about the quarter chord by p.deflect.
// ox, th: offset across the part and thickness, for one of a biplane's two wings.
function foilPath(ctx, p, ox = 0, th = p.def.w) {
  const d = p.def, x = p.x + ox, h = d.h, t = p.y + h / 2, py = p.y + h / 4, a = p.deflect || 0;
  const c = Math.cos(a), s = Math.sin(a), N = 18, pts = [];
  for (let i = 0; i <= N; i++) { const f = Math.pow(i / N, 1.6); pts.push([foilHalf(f) * th / 2, t - f * h]); }
  const put = (dx, yy, first) => {
    const dy = yy - py, X = x + c * dx - s * dy, Y = py + s * dx + c * dy;
    if (first) ctx.moveTo(X, Y); else ctx.lineTo(X, Y);
  };
  pts.forEach(([hx, yy], i) => put(hx, yy, i === 0));
  for (let i = N; i >= 0; i--) put(-pts[i][0], pts[i][1], false);
  ctx.closePath();
}

// Side-view outlines of the aircraft and ground hulls (parts3d.js revolves or extrudes the same shapes).
const HULLS = {
  cockpit(ctx, x, y, w, h) { // nose at +y; the canopy sits on the -x side, drawn separately
    const b = y - h / 2, t = y + h / 2;
    ctx.moveTo(x - w / 2, b); ctx.lineTo(x + w / 2, b); ctx.lineTo(x + w / 2, b + h * 0.28);
    ctx.bezierCurveTo(x + w / 2, b + h * 0.72, x + w * 0.26, t, x + w * 0.12, t);
    ctx.lineTo(x, t);
    ctx.bezierCurveTo(x - w * 0.3, t, x - w / 2, b + h * 0.88, x - w / 2, b + h * 0.6);
    ctx.closePath();
  },
  tailcone(ctx, x, y, w, h, d) { // the -x edge stays straight; the +x edge sweeps up to it
    const b = y - h / 2, t = y + h / 2, bw = d.botW || w * 0.35;
    ctx.moveTo(x - w / 2, b); ctx.lineTo(x - w / 2 + bw, b);
    ctx.bezierCurveTo(x - w / 2 + bw + w * 0.12, b + h * 0.4, x + w / 2, t - h * 0.5, x + w / 2, t);
    ctx.lineTo(x - w / 2, t); ctx.closePath();
  },
  jet(ctx, x, y, w, h) {
    const b = y - h / 2, t = y + h / 2;
    ctx.moveTo(x - w * 0.3, b); ctx.lineTo(x + w * 0.3, b);
    ctx.bezierCurveTo(x + w * 0.4, b + h * 0.22, x + w / 2, b + h * 0.4, x + w / 2, b + h * 0.62);
    ctx.bezierCurveTo(x + w / 2, t - h * 0.1, x + w * 0.47, t, x + w * 0.43, t);
    ctx.lineTo(x - w * 0.43, t);
    ctx.bezierCurveTo(x - w * 0.47, t, x - w / 2, t - h * 0.1, x - w / 2, b + h * 0.62);
    ctx.bezierCurveTo(x - w / 2, b + h * 0.4, x - w * 0.4, b + h * 0.22, x - w * 0.3, b);
    ctx.closePath();
  },
  jetnose(ctx, x, y, w, h) { // long ogive towards +y; the canopy (on the -x side) is drawn separately
    const b = y - h / 2, t = y + h / 2;
    ctx.moveTo(x - w / 2, b); ctx.lineTo(x + w / 2, b);
    ctx.bezierCurveTo(x + w / 2, b + h * 0.45, x + w * 0.14, t - h * 0.08, x, t);
    ctx.bezierCurveTo(x - w * 0.14, t - h * 0.08, x - w / 2, b + h * 0.45, x - w / 2, b);
    ctx.closePath();
  },
  airnose(ctx, x, y, w, h) { // blunt airliner nose, rounder on the top (-x) side
    const b = y - h / 2, t = y + h / 2;
    ctx.moveTo(x - w / 2, b); ctx.lineTo(x + w / 2, b);
    ctx.bezierCurveTo(x + w / 2, b + h * 0.55, x + w * 0.3, t, x + w * 0.05, t);
    ctx.bezierCurveTo(x - w * 0.3, t, x - w / 2, b + h * 0.7, x - w / 2, b + h * 0.35);
    ctx.closePath();
  },
  glassnose(ctx, x, y, w, h) { // round bomber nose: a bullet, glazed towards the tip
    const b = y - h / 2, t = y + h / 2;
    ctx.moveTo(x - w / 2, b); ctx.lineTo(x + w / 2, b);
    ctx.bezierCurveTo(x + w / 2, b + h * 0.5, x + w * 0.32, t, x, t);
    ctx.bezierCurveTo(x - w * 0.32, t, x - w / 2, b + h * 0.5, x - w / 2, b);
    ctx.closePath();
  },
  bubble(ctx, x, y, w, h) { // helicopter cabin: a glass egg on a flat floor
    const b = y - h / 2, t = y + h / 2;
    ctx.moveTo(x - w * 0.36, b); ctx.lineTo(x + w * 0.36, b);
    ctx.bezierCurveTo(x + w * 0.5, b + h * 0.12, x + w * 0.5, t, x, t);
    ctx.bezierCurveTo(x - w * 0.5, t, x - w * 0.5, b + h * 0.12, x - w * 0.36, b);
    ctx.closePath();
  },
  float(ctx, x, y, w, h) { // pontoon on the +x side with a stepped bottom; struts drawn separately
    const l = x - w * 0.1, r = x + w / 2, b = y - h / 2, t = y + h / 2;
    ctx.moveTo(l, b + h * 0.06); ctx.lineTo(l, t - h * 0.2);
    ctx.bezierCurveTo(l, t - h * 0.04, x + w * 0.2, t, r, t - h * 0.02);
    ctx.lineTo(r, b + h * 0.45); ctx.lineTo(r - w * 0.08, b + h * 0.42); ctx.lineTo(r - w * 0.08, b);
    ctx.lineTo(l + w * 0.1, b); ctx.closePath();
  },
  rwr(ctx, x, y, w, h) { // a warning receiver's slim antenna fairing, round, blunt at the front (+y), tapered behind
    const l = x - w / 2, r = x + w / 2, b = y - h / 2, t = y + h / 2;
    ctx.moveTo(x, t); ctx.bezierCurveTo(x + w * 0.42, t, r, t - h * 0.1, r, t - h * 0.26); ctx.lineTo(r, b + h * 0.34);
    ctx.bezierCurveTo(r, b + h * 0.14, x + w * 0.18, b, x, b); ctx.bezierCurveTo(x - w * 0.18, b, l, b + h * 0.14, l, b + h * 0.34);
    ctx.lineTo(l, t - h * 0.26); ctx.bezierCurveTo(l, t - h * 0.1, x - w * 0.42, t, x, t); ctx.closePath();
  },
  droptank(ctx, x, y, w, h) { // tank on the +x side, pointed at both ends; pylon drawn separately
    const l = x - w * 0.05, r = x + w / 2, c = (l + r) / 2, b = y - h / 2, t = y + h / 2;
    ctx.moveTo(c, t); ctx.bezierCurveTo(r, t - h * 0.2, r, b + h * 0.25, c, b);
    ctx.bezierCurveTo(l, b + h * 0.25, l, t - h * 0.2, c, t); ctx.closePath();
  },
  cab(ctx, x, y, w, h) { // driving towards +x
    const l = x - w / 2, r = x + w / 2, b = y - h / 2, t = y + h / 2;
    ctx.moveTo(l, b); ctx.lineTo(r, b); ctx.lineTo(r, b + h * 0.45); ctx.lineTo(r - w * 0.05, b + h * 0.53);
    ctx.lineTo(r - w * 0.3, b + h * 0.56); ctx.lineTo(r - w * 0.46, t); ctx.lineTo(l + w * 0.06, t); ctx.lineTo(l, t - h * 0.08);
    ctx.closePath();
  },
};

// Outline path of a part (used for fills, heat glow and highlights).
// A turned part is drawn as an unturned copy at the origin, inside a rotated frame.
function turned(ctx, p, draw) {
  const k = (p.rot + (p.def.pusher ? 2 : 0)) & 3; // a pusher prop is a tractor drawn the other way round
  if (!k) return draw(p);
  ctx.save();
  ctx.translate(p.x, p.y); ctx.rotate((k * Math.PI) / 2);
  const q = Object.create(p);
  q.x = 0; q.y = 0; q.rot = 0;
  draw(q);
  ctx.restore();
}
function partPath(ctx, p) { turned(ctx, p, (q) => partPath0(ctx, q)); }
// The order to draw parts in the side view, back to front: by depth (the view looks from +z, so the far
// side first), then legs, fins and wheels, the hull, the wings and tail surfaces through it, and the pods
// hanging off them. Picking goes the other way.
// A part inside a hull or turret (def.inner) goes under everything, out of sight, or over everything in X-ray.
function sideLayer(d) { return d.inner ? 4 : d.pod ? 3 : isSurface(d) ? 2 : d.leg || d.fin || d.wheel ? 0 : 1; }
function sideOrder(parts) {
  return parts.map((p, i) => [p, p.def.inner ? (PartPaint.xray ? 1e6 : -1e6) : Math.round(partZ(p) * 20), sideLayer(p.def), i])
    .sort((a, b) => a[1] - b[1] || a[2] - b[2] || a[3] - b[3]).map((e) => e[0]);
}
// Draw a part in its paint (the one place a skin is switched on).
function drawPart(ctx, p, lw) {
  const prev = PartPaint.skin;
  PartPaint.skin = p.skin && hasOwn(SKINS, p.skin) && skinnable(p.def) ? SKINS[p.skin] : null;
  try { turned(ctx, p, (q) => drawPart0(ctx, q, lw)); } finally { PartPaint.skin = prev; }
}

function partPath0(ctx, p) {
  const d = p.def, x = p.x, y = p.y, w = d.w, h = d.h;
  const l = x - w / 2, r = x + w / 2, b = y - h / 2, t = y + h / 2;
  ctx.beginPath();
  if (d.us5) { us5Path(ctx, p); return; } // (the 5th-generation look-alikes: at the end of this file)
  switch (d.ru ? 'ru' : d.shape) { // (d.ru: a look-alike jet's lofted hull, case 'ru' at the end)
    case 'pod': {
      const tw = w * 0.42;
      ctx.moveTo(l, b); ctx.lineTo(r, b); ctx.lineTo(x + tw / 2, t); ctx.lineTo(x - tw / 2, t); ctx.closePath();
      break;
    }
    case 'adapter': {
      const tw = d.topW;
      ctx.moveTo(l, b); ctx.lineTo(r, b); ctx.lineTo(x + tw / 2, t); ctx.lineTo(x - tw / 2, t); ctx.closePath();
      break;
    }
    case 'nose':
      ctx.moveTo(l, b);
      ctx.bezierCurveTo(l, b + h * 0.6, x - w * 0.18, t, x, t);
      ctx.bezierCurveTo(x + w * 0.18, t, r, b + h * 0.6, r, b);
      ctx.closePath();
      break;
    case 'fin': {
      const s = p.flip ? -1 : 1, inn = x - s * w / 2, out = x + s * w / 2;
      ctx.moveTo(inn, t); ctx.lineTo(out, b + h * 0.28); ctx.lineTo(out, b); ctx.lineTo(inn, b); ctx.closePath();
      break;
    }
    case 'shield':
      ctx.moveTo(l, t); ctx.lineTo(r, t); ctx.lineTo(r, b + h * 0.45);
      ctx.quadraticCurveTo(x, b - h * 0.25, l, b + h * 0.45); ctx.closePath();
      break;
    case 'wheel':
      ctx.arc(x, y - h * 0.05, Math.min(w, h) * 0.45, 0, TAU);
      break;
    case 'probe': {
      const bh = h * 0.7, c = 0.18 * w;
      ctx.moveTo(l + c, b); ctx.lineTo(r - c, b); ctx.lineTo(r, b + c); ctx.lineTo(r, b + bh - c); ctx.lineTo(r - c, b + bh);
      ctx.lineTo(l + c, b + bh); ctx.lineTo(l, b + bh - c); ctx.lineTo(l, b + c); ctx.closePath();
      break;
    }
    case 'engine': {
      const mh = h * d.mount, tw = w * d.bellTop / 2, bw = w * d.bellBot / 2, yt = t - mh;
      ctx.rect(l + w * 0.12, yt, w * 0.76, mh);
      ctx.moveTo(x - tw, yt);
      ctx.bezierCurveTo(x - tw, yt - (yt - b) * 0.45, x - bw * 0.95, b + (yt - b) * 0.2, x - bw, b);
      ctx.lineTo(x + bw, b);
      ctx.bezierCurveTo(x + bw * 0.95, b + (yt - b) * 0.2, x + tw, yt - (yt - b) * 0.45, x + tw, yt);
      ctx.closePath();
      break;
    }
    case 'spike': {
      const mh = h * d.mount;
      ctx.rect(l + w * 0.05, t - mh, w * 0.9, mh);
      ctx.moveTo(l + w * 0.08, t - mh); ctx.lineTo(r - w * 0.08, t - mh); ctx.lineTo(x + w * 0.14, b); ctx.lineTo(x - w * 0.14, b); ctx.closePath();
      break;
    }
    case 'srb': {
      const nh = Math.min(0.7, h * 0.12);
      ctx.rect(l, b + nh, w, h - nh);
      ctx.moveTo(x - w * 0.22, b + nh); ctx.lineTo(x + w * 0.22, b + nh); ctx.lineTo(x + w * 0.36, b); ctx.lineTo(x - w * 0.36, b); ctx.closePath();
      break;
    }
    case 'cockpit': case 'tailcone': case 'jet': case 'cab': case 'jetnose': case 'airnose': case 'float': case 'droptank': case 'glassnose': case 'bubble': case 'rwr':
      HULLS[d.shape](ctx, x, y, w, h, d);
      break;
    case 'biplane': { // two wings stacked across the part
      const g = d.wing.gap / 2, th = d.wing.thick;
      foilPath(ctx, p, -g, th); foilPath(ctx, p, g, th);
      break;
    }
    case 'rotodome': // the dish (on the -x side, the top of a plane) and its pylon
      ctx.rect(l, b, w * 0.32, h);
      ctx.rect(l + w * 0.3, y - 0.6, w * 0.7, 1.2);
      break;
    case 'radarset': { // an antenna disc over the front (+y) 28%, its face a shallow dome, and the electronics drum behind
      const dw = w * 0.35, ft = t - h * 0.28;
      ctx.moveTo(x - dw, b); ctx.lineTo(x + dw, b); ctx.lineTo(x + dw, ft); ctx.lineTo(r, ft); ctx.lineTo(r, t - h * 0.1);
      ctx.quadraticCurveTo(x, t + h * 0.1, l, t - h * 0.1); ctx.lineTo(l, ft); ctx.lineTo(x - dw, ft); ctx.closePath();
      break;
    }
    case 'mastdome': { // a slim stalk up the lower 40% and an oblate dome on it, as wide as the part
      const k = Math.min(0.99, 0.06 / (w / 2)), ry = h * 0.3, yc = t - ry;
      ctx.moveTo(x - 0.06, b); ctx.lineTo(x + 0.06, b);
      ctx.ellipse(x, yc, w / 2, ry, 0, -Math.acos(k), Math.PI + Math.acos(k));
      ctx.closePath();
      break;
    }
    case 'skid': // a tube along the bottom (+x) and two struts up to the cabin
      ctx.rect(r - 0.24, b + 0.1, 0.24, h - 0.2);
      ctx.rect(l, y + h * 0.25 - 0.07, w - 0.2, 0.14);
      ctx.rect(l, y - h * 0.25 - 0.07, w - 0.2, 0.14);
      break;
    case 'ecm': { // a pod on a pylon, hanging on the +x side
      const cx = x + w * 0.12, rw = w * 0.66;
      ctx.rect(l, y - h * 0.18, cx - l, h * 0.36);
      ctx.rect(cx - rw / 2, b + h * 0.06, rw, h * 0.88);
      break;
    }
    case 'turret': // base on the +x (mounting) side, dome and twin barrels pointing along +y
      if (d.style === 'manned') { // the ring, the collar, the glazed dome over the gunner and the guns out of its front
        const x0 = x + w * 0.086, ry = w * 0.47;
        ctx.rect(x + w * 0.3, y - w * 0.514, w * 0.2, w * 1.028); ctx.rect(x0, y - ry * 1.03, x + w * 0.3 - x0, ry * 2.06);
        ctx.moveTo(x0, y + ry); ctx.ellipse(x0, y, w * 0.53, ry, 0, Math.PI / 2, Math.PI * 1.5); ctx.closePath();
        ctx.rect(x - w * 0.075, y + 0.2, w * 0.1, h / 2 - 0.2);
        break;
      }
      ctx.rect(x + w * 0.1, b + h * 0.15, w * 0.4, h * 0.7);
      ctx.moveTo(x + w * 0.12, y); ctx.ellipse(x - w * 0.04, y, w * 0.36, h * 0.34, 0, 0, TAU);
      ctx.rect(x - w * 0.16, y, w * 0.14, h / 2);
      break;
    case 'airbrake':
      ctx.rect(l, b, w, h);
      break;
    case 'wing': case 'elevator':
      foilPath(ctx, p);
      break;
    case 'vtail': { // def.vtail (optional): where the root's trailing edge and the tip's edges sit, as fractions up the chord
      const s = p.flip ? -1 : 1, inn = x - s * w / 2, out = x + s * w / 2, v = d.vtail || {};
      ctx.moveTo(inn, b + h * (v.rte || 0)); ctx.lineTo(inn, t); ctx.lineTo(out, b + h * (v.tle != null ? v.tle : 0.4)); ctx.lineTo(out, b + h * (v.tte || 0)); ctx.closePath();
      break;
    }
    case 'us4body':
      us4Path(ctx, p);
      break;
    case 'prop':
      ctx.rect(x - 0.36, b, 0.72, h * 0.3);
      ctx.moveTo(x - 0.3, b + h * 0.3); ctx.quadraticCurveTo(x - 0.3, t, x, t); ctx.quadraticCurveTo(x + 0.3, t, x + 0.3, b + h * 0.3); ctx.closePath();
      ctx.rect(l, b + h * 0.42 - 0.05, w, 0.1);
      break;
    case 'rotor':
      ctx.rect(x - 0.09, b, 0.18, h - 0.28);
      ctx.rect(x - 0.32, t - 0.38, 0.64, 0.2);
      ctx.rect(l, t - 0.31, w, 0.06);
      break;
    case 'tailrotor':
      ctx.arc(x, y, Math.min(w, h) * 0.47, 0, TAU);
      break;
    case 'gear': {
      const g = wheelGeom(p), i = x - (p.flip ? -1 : 1) * w / 2;
      ctx.rect(Math.min(i, g.x), g.y - 0.08, Math.abs(g.x - i), 0.16);
      ctx.moveTo(g.x + g.r, g.y); ctx.arc(g.x, g.y, g.r, 0, TAU);
      break;
    }
    case 'chute':
      ctx.rect(l + w * 0.1, b, w * 0.8, h * 0.4);
      ctx.moveTo(l + w * 0.1, b + h * 0.4); ctx.quadraticCurveTo(x, t + h * 0.4, r - w * 0.1, b + h * 0.4); ctx.closePath();
      break;
    case 'ru': // the Russian look-alike jets (MyG and Sugoi): lofted hulls and fins, RU_ART at the end of this file
      ruPath(ctx, p);
      break;
    case 'thull': case 'tturret': case 'tcast': case 'tring': case 'ttrack': case 'twheel': case 'tgun': case 'tlaunch': case 'tradar': case 'tkit':
      gvPath(ctx, p); // (the ground update's armour, at the end of this file)
      break;
    case 'dframe': case 'dmotor': case 'dbox': case 'dlegs': case 'dguard': case 'dbody': case 'dcharge': case 'dspool': case 'dmissile':
      drPath(ctx, p); // (the big update's drones, at the end of this file)
      break;
    case 'shull':
      shullPath(ctx, p); // (the ships update's hull segments, at the end of this file)
      break;
    default:
      ctx.rect(l, b, w, h);
  }
}

// The manned turret's side view: its twin guns (a cooling jacket on each), the ring on the mount, the collar in the
// craft's paint and the glazed dome, with the gunner's helmet and shoulders showing through it.
function drawMannedTurret(ctx, d, x, y, w, h) {
  const x0 = x + w * 0.086, rx = w * 0.53, ry = w * 0.47, gx = x - w * 0.025, L = h / 2 - 0.15; // (L: the guns' reach from their trunnion)
  ctx.fillStyle = '#23272d'; ctx.fillRect(gx - w * 0.03, y + 0.3, w * 0.06, L - 0.18); // barrel
  ctx.fillStyle = '#4c545e'; ctx.fillRect(gx - w * 0.05, y + 0.15 + L * 0.38, w * 0.1, L * 0.28); ctx.strokeRect(gx - w * 0.05, y + 0.15 + L * 0.38, w * 0.1, L * 0.28); // jacket
  ctx.fillStyle = '#1b1e22'; for (let i = 0; i < 4; i++) ctx.fillRect(gx - w * 0.012, y + 0.15 + L * (0.41 + i * 0.065), w * 0.024, L * 0.03); // its holes
  ctx.fillRect(gx - w * 0.045, y + 0.15 + L - 0.07, w * 0.09, 0.07); // muzzle
  ctx.fillStyle = PAL.steelDark; ctx.fillRect(x + w * 0.3, y - w * 0.514, w * 0.2, w * 1.028); ctx.strokeRect(x + w * 0.3, y - w * 0.514, w * 0.2, w * 1.028);
  ctx.fillStyle = bodyGrad(ctx, x0, x + w * 0.3, () => (PartPaint.flat ? '#7d8790' : metalGradient(ctx, x0, x + w * 0.3)));
  ctx.fillRect(x0, y - ry * 1.03, x + w * 0.3 - x0, ry * 2.06); ctx.strokeRect(x0, y - ry * 1.03, x + w * 0.3 - x0, ry * 2.06);
  ctx.beginPath(); ctx.moveTo(x0, y + ry); ctx.ellipse(x0, y, rx, ry, 0, Math.PI / 2, Math.PI * 1.5); ctx.closePath();
  ctx.fillStyle = PAL.glass; ctx.fill();
  ctx.save(); ctx.clip(); ctx.globalAlpha = 0.75; ctx.fillStyle = '#2c3138'; // the gunner
  ctx.fillRect(x - w * 0.12, y - 0.22, w * 0.22, 0.44);
  ctx.beginPath(); ctx.arc(x - w * 0.22, y + 0.02, w * 0.1, 0, TAU); ctx.fill();
  ctx.globalAlpha = 1; ctx.strokeStyle = 'rgba(40,46,54,0.8)'; ctx.lineWidth *= 0.7; // the dome's frame
  ctx.beginPath(); ctx.ellipse(x0, y, rx * 0.55, ry, 0, Math.PI / 2, Math.PI * 1.5); ctx.moveTo(x0 - rx, y); ctx.lineTo(x0, y); ctx.stroke();
  ctx.restore();
  ctx.beginPath(); ctx.moveTo(x0, y + ry); ctx.ellipse(x0, y, rx, ry, 0, Math.PI / 2, Math.PI * 1.5); ctx.closePath(); ctx.stroke();
}

function drawPart0(ctx, p, lw) {
  const d = p.def, x = p.x, y = p.y, w = d.w, h = d.h;
  const l = x - w / 2, r = x + w / 2, b = y - h / 2, t = y + h / 2;
  ctx.lineWidth = lw;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(8,11,16,0.9)';
  if (d.us5) us5Draw(ctx, p, lw); // (the 5th-generation look-alikes draw themselves, at the end of this file; the heat glow follows)
  else switch (d.ru ? 'ru' : d.shape) {
    case 'pod': {
      const tw = w * 0.42;
      partPath(ctx, p); ctx.fillStyle = hullGradient(ctx, l, r); ctx.fill();
      ctx.fillStyle = '#4a3a30'; ctx.fillRect(l, b, w, h * 0.09);
      ctx.fillStyle = accent(PAL.orange); ctx.fillRect(x - tw / 2, t - h * 0.08, tw, h * 0.08);
      // panel line
      ctx.strokeStyle = 'rgba(20,26,34,0.25)';
      ctx.beginPath(); ctx.moveTo(l + w * 0.08, b + h * 0.45); ctx.lineTo(r - w * 0.08, b + h * 0.45); ctx.stroke();
      ctx.strokeStyle = 'rgba(8,11,16,0.9)';
      ctx.beginPath(); ctx.arc(x - w * 0.1, y + h * 0.02, w * 0.14, 0, TAU);
      ctx.fillStyle = PAL.glass; ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.arc(x - w * 0.13, y + h * 0.06, w * 0.05, 0, TAU); ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.fill();
      partPath(ctx, p); ctx.stroke();
      break;
    }
    case 'probe': {
      const bh = h * 0.7;
      partPath(ctx, p); ctx.fillStyle = goldGradient(ctx, l, r); ctx.fill(); ctx.stroke();
      ctx.fillStyle = PAL.ink; ctx.fillRect(x - w * 0.22, b + bh * 0.3, w * 0.44, bh * 0.4);
      ctx.fillStyle = PAL.glass; ctx.fillRect(x - w * 0.1, b + bh * 0.42, w * 0.2, bh * 0.16);
      ctx.beginPath(); ctx.moveTo(x + w * 0.2, b + bh); ctx.lineTo(x + w * 0.2, t - 0.04);
      ctx.lineWidth = lw * 1.5; ctx.stroke(); ctx.lineWidth = lw;
      ctx.beginPath(); ctx.arc(x + w * 0.2, t - 0.06, 0.06, 0, TAU); ctx.fillStyle = PAL.orange; ctx.fill();
      break;
    }
    case 'probeL': {
      ctx.fillStyle = goldGradient(ctx, l, r);
      ctx.fillRect(l, b, w, h * 0.75); ctx.strokeRect(l, b, w, h * 0.75);
      ctx.fillStyle = bodyTone(PAL.goldDark, -0.3);
      for (let i = 1; i < 4; i++) ctx.fillRect(l + (w * i) / 4 - 0.02, b, 0.04, h * 0.75);
      ctx.fillStyle = PAL.ink; ctx.fillRect(x - w * 0.18, b + h * 0.18, w * 0.36, h * 0.38);
      ctx.fillStyle = PAL.glass; ctx.fillRect(x - w * 0.06, b + h * 0.28, w * 0.12, h * 0.16);
      // dish
      ctx.beginPath(); ctx.ellipse(r - w * 0.2, b + h * 0.86, w * 0.14, h * 0.12, 0, Math.PI, TAU);
      ctx.fillStyle = PAL.steelLight; ctx.fill(); ctx.stroke();
      break;
    }
    case 'tank': {
      ctx.fillStyle = hullGradient(ctx, l, r); ctx.fillRect(l, b, w, h);
      const band = Math.min(0.16, h * 0.12);
      ctx.fillStyle = PAL.ink; ctx.fillRect(l, b, w, band); ctx.fillRect(l, t - band, w, band);
      if (h >= 2) {
        ctx.fillStyle = accent('rgba(255,122,26,0.95)');
        ctx.fillRect(l + w * 0.14, b + band, Math.min(0.18, w * 0.09), h - band * 2);
      }
      if (h >= 3) {
        ctx.strokeStyle = 'rgba(20,26,34,0.35)';
        for (let yy = b + 2; yy < t - 0.5; yy += 2) { ctx.beginPath(); ctx.moveTo(l, yy); ctx.lineTo(r, yy); ctx.stroke(); }
        ctx.strokeStyle = 'rgba(8,11,16,0.9)';
      }
      // fuel gauge stripe (flight only)
      if (p.fuelFrac != null && d.fuel) {
        const f = p.fuelFrac;
        ctx.fillStyle = 'rgba(10,14,20,0.18)';
        ctx.fillRect(r - w * 0.16, b + band, w * 0.08, (h - band * 2) * (1 - f) );
      }
      ctx.strokeRect(l, b, w, h);
      break;
    }
    case 'engine': {
      const mh = h * d.mount;
      if (d.style === 'nuclear') {
        ctx.fillStyle = bodyFlat('#2b3138'); ctx.fillRect(l + w * 0.1, t - mh, w * 0.8, mh); ctx.strokeRect(l + w * 0.1, t - mh, w * 0.8, mh);
        ctx.fillStyle = PAL.nuclear;
        for (let i = 0; i < 3; i++) ctx.fillRect(l + w * 0.1, t - mh * (0.25 + i * 0.25), w * 0.8, mh * 0.05);
        ctx.fillStyle = '#ffd23f';
        ctx.beginPath(); ctx.arc(x, t - mh * 0.5, w * 0.08, 0, TAU); ctx.fill();
        // radiator fins
        ctx.fillStyle = '#5a636d';
        ctx.fillRect(l, t - mh * 0.85, w * 0.1, mh * 0.6); ctx.fillRect(r - w * 0.1, t - mh * 0.85, w * 0.1, mh * 0.6);
      } else {
        ctx.fillStyle = bodyMetal(ctx, l + w * 0.12, r - w * 0.12);
        ctx.fillRect(l + w * 0.12, t - mh, w * 0.76, mh);
        ctx.strokeRect(l + w * 0.12, t - mh, w * 0.76, mh);
        ctx.fillStyle = PAL.ink; ctx.fillRect(l + w * 0.12, t - mh * 0.35, w * 0.76, mh * 0.12);
        ctx.strokeStyle = 'rgba(30,34,40,0.8)';
        ctx.beginPath(); ctx.moveTo(x - w * 0.2, t - mh * 0.2); ctx.lineTo(x - w * 0.1, t - mh); ctx.moveTo(x + w * 0.2, t - mh * 0.2); ctx.lineTo(x + w * 0.1, t - mh); ctx.stroke();
        ctx.strokeStyle = 'rgba(8,11,16,0.9)';
      }
      const tw = w * d.bellTop / 2, bw = w * d.bellBot / 2, yt = t - mh;
      ctx.beginPath();
      ctx.moveTo(x - tw, yt);
      ctx.bezierCurveTo(x - tw, yt - (yt - b) * 0.45, x - bw * 0.95, b + (yt - b) * 0.2, x - bw, b);
      ctx.lineTo(x + bw, b);
      ctx.bezierCurveTo(x + bw * 0.95, b + (yt - b) * 0.2, x + tw, yt - (yt - b) * 0.45, x + tw, yt);
      ctx.closePath();
      ctx.fillStyle = metalGradient(ctx, x - bw, x + bw); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.18)';
      ctx.beginPath(); ctx.moveTo(x - bw * 0.35, b + 0.05); ctx.lineTo(x - tw * 0.4, yt - 0.05); ctx.stroke();
      ctx.strokeStyle = 'rgba(8,11,16,0.9)';
      ctx.fillStyle = 'rgba(10,12,16,0.6)'; ctx.fillRect(x - bw, b, bw * 2, Math.min(0.1, h * 0.05));
      if (p.firing > 0) { ctx.fillStyle = `rgba(255,170,80,${0.35 * p.firing})`; ctx.fillRect(x - bw * 0.9, b, bw * 1.8, Math.min(0.25, h * 0.1)); }
      break;
    }
    case 'spike': {
      const mh = h * d.mount;
      ctx.fillStyle = bodyMetal(ctx, l, r); ctx.fillRect(l + w * 0.05, t - mh, w * 0.9, mh); ctx.strokeRect(l + w * 0.05, t - mh, w * 0.9, mh);
      ctx.fillStyle = PAL.ink; ctx.fillRect(l + w * 0.05, t - mh * 0.4, w * 0.9, mh * 0.15);
      ctx.beginPath(); ctx.moveTo(l + w * 0.08, t - mh); ctx.lineTo(r - w * 0.08, t - mh); ctx.lineTo(x + w * 0.14, b); ctx.lineTo(x - w * 0.14, b); ctx.closePath();
      ctx.fillStyle = metalGradient(ctx, l, r); ctx.fill(); ctx.stroke();
      ctx.fillStyle = 'rgba(20,24,30,0.55)';
      ctx.beginPath(); ctx.moveTo(l + w * 0.08, t - mh); ctx.lineTo(x - w * 0.14, b); ctx.lineTo(x - w * 0.05, b); ctx.lineTo(x - w * 0.12, t - mh); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(r - w * 0.08, t - mh); ctx.lineTo(x + w * 0.14, b); ctx.lineTo(x + w * 0.05, b); ctx.lineTo(x + w * 0.12, t - mh); ctx.closePath(); ctx.fill();
      break;
    }
    case 'ion': {
      ctx.fillStyle = bodyMetal(ctx, l, r); ctx.fillRect(l + w * 0.1, b + h * 0.3, w * 0.8, h * 0.7); ctx.strokeRect(l + w * 0.1, b + h * 0.3, w * 0.8, h * 0.7);
      ctx.fillStyle = '#20262e'; ctx.beginPath(); ctx.ellipse(x, b + h * 0.3, w * 0.4, h * 0.3, 0, Math.PI, TAU); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = 'rgba(127,184,255,0.7)';
      for (let i = -2; i <= 2; i++) { ctx.beginPath(); ctx.moveTo(x + i * w * 0.08, b + h * 0.3); ctx.lineTo(x + i * w * 0.08, b + h * 0.06); ctx.stroke(); }
      ctx.strokeStyle = 'rgba(8,11,16,0.9)';
      ctx.fillStyle = PAL.gold; ctx.fillRect(l + w * 0.2, t - h * 0.25, w * 0.6, h * 0.12);
      break;
    }
    case 'srb': {
      const nh = Math.min(0.7, h * 0.12);
      ctx.fillStyle = hullGradient(ctx, l, r); ctx.fillRect(l, b + nh, w, h - nh);
      ctx.fillStyle = PAL.ink;
      const seg = (h - nh) / 4;
      for (let i = 1; i < 4; i++) ctx.fillRect(l, b + nh + seg * i - 0.05, w, 0.1);
      ctx.fillStyle = accent(PAL.orange); ctx.fillRect(l, t - 0.35, w, 0.35);
      ctx.fillStyle = '#2b3138'; ctx.fillRect(l, b + nh, w, 0.14);
      ctx.strokeRect(l, b + nh, w, h - nh);
      ctx.beginPath(); ctx.moveTo(x - w * 0.22, b + nh); ctx.lineTo(x + w * 0.22, b + nh); ctx.lineTo(x + w * 0.36, b); ctx.lineTo(x - w * 0.36, b); ctx.closePath();
      ctx.fillStyle = metalGradient(ctx, x - w * 0.36, x + w * 0.36); ctx.fill(); ctx.stroke();
      if (p.fuelFrac != null) {
        ctx.fillStyle = 'rgba(10,14,20,0.18)';
        ctx.fillRect(r - w * 0.2, b + nh + 0.2, w * 0.1, (h - nh - 0.6) * (1 - p.fuelFrac));
      }
      break;
    }
    case 'sep': {
      ctx.save();
      ctx.beginPath(); ctx.rect(l, b, w, h); ctx.clip();
      ctx.fillStyle = PAL.ink; ctx.fillRect(l, b, w, h);
      ctx.fillStyle = PAL.hazard;
      const s = 0.28, span = w + h;
      for (let k = -span; k < span; k += s * 2) {
        ctx.beginPath();
        ctx.moveTo(l + k, b); ctx.lineTo(l + k + s, b); ctx.lineTo(l + k + s + h, t); ctx.lineTo(l + k + h, t); ctx.closePath(); ctx.fill();
      }
      ctx.restore();
      ctx.strokeRect(l, b, w, h);
      break;
    }
    case 'nose': {
      partPath(ctx, p); ctx.fillStyle = hullGradient(ctx, l, r); ctx.fill();
      ctx.save(); ctx.clip(); ctx.fillStyle = accent(PAL.orange); ctx.fillRect(l, t - h * 0.22, w, h * 0.22);
      ctx.fillStyle = PAL.ink; ctx.fillRect(l, b, w, Math.min(0.1, h * 0.08)); ctx.restore();
      partPath(ctx, p); ctx.stroke();
      break;
    }
    case 'fin': {
      partPath(ctx, p); ctx.fillStyle = hullGradient(ctx, l, r); ctx.fill();
      ctx.save(); ctx.clip();
      const s = p.flip ? -1 : 1;
      ctx.fillStyle = accent(PAL.orange); ctx.fillRect(Math.min(x + s * w * 0.25, x + s * w / 2), b, w * 0.25, h);
      ctx.restore();
      partPath(ctx, p); ctx.stroke();
      break;
    }
    case 'shield': {
      partPath(ctx, p);
      const g = ctx.createLinearGradient(0, b, 0, t);
      g.addColorStop(0, '#241c18'); g.addColorStop(1, PAL.shieldLight);
      ctx.fillStyle = g; ctx.fill(); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      for (let i = 0; i < w * 4; i++) ctx.fillRect(l + 0.12 + i * 0.25, b + h * 0.45, 0.06, 0.06);
      ctx.fillStyle = PAL.ink; ctx.fillRect(l, t - 0.08, w, 0.08);
      break;
    }
    case 'chute': {
      if (p.used) { ctx.fillStyle = PAL.steelDark; ctx.fillRect(l + w * 0.1, b, w * 0.8, h * 0.4); ctx.strokeRect(l + w * 0.1, b, w * 0.8, h * 0.4); break; }
      ctx.fillStyle = PAL.steelLight; ctx.fillRect(l + w * 0.1, b, w * 0.8, h * 0.4);
      ctx.beginPath(); ctx.moveTo(l + w * 0.1, b + h * 0.4);
      ctx.quadraticCurveTo(x, t + h * 0.4, r - w * 0.1, b + h * 0.4); ctx.closePath();
      ctx.fillStyle = p.deployed > 0 ? PAL.steel : PAL.orange; ctx.fill(); ctx.stroke();
      ctx.strokeRect(l + w * 0.1, b, w * 0.8, h * 0.4);
      break;
    }
    case 'leg': {
      const s = p.flip ? -1 : 1;
      const inner = x - s * w / 2, outer = x + s * w / 2;
      ctx.fillStyle = PAL.steelDark;
      ctx.fillRect(Math.min(inner, inner + s * 0.18), t - 0.9, 0.18, 0.9);
      ctx.strokeStyle = PAL.steelLight; ctx.lineCap = 'round';
      ctx.lineWidth = 0.13;
      ctx.beginPath(); ctx.moveTo(inner + s * 0.09, t - 0.15); ctx.lineTo(outer - s * 0.12, b + 0.16); ctx.stroke();
      ctx.lineWidth = 0.08; ctx.strokeStyle = PAL.steel;
      ctx.beginPath(); ctx.moveTo(inner + s * 0.09, t - 0.85); ctx.lineTo(outer - s * 0.16, b + 0.5); ctx.stroke();
      ctx.lineCap = 'butt';
      ctx.fillStyle = PAL.ink;
      ctx.fillRect(Math.min(outer, outer - s * 0.48), b, 0.48, 0.12);
      ctx.lineWidth = lw; ctx.strokeStyle = 'rgba(8,11,16,0.9)';
      break;
    }
    case 'wheel': {
      const rad = Math.min(w, h) * 0.45, cy = y - h * 0.05;
      ctx.fillStyle = PAL.steelDark; ctx.fillRect(x - w * 0.1, cy, w * 0.2, t - cy);
      ctx.beginPath(); ctx.arc(x, cy, rad, 0, TAU); ctx.fillStyle = '#20242a'; ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.arc(x, cy, rad * 0.62, 0, TAU); ctx.fillStyle = PAL.steelLight; ctx.fill();
      ctx.strokeStyle = PAL.steelDark; ctx.lineWidth = rad * 0.1;
      const sp = p.spin || 0;
      ctx.beginPath();
      for (let i = 0; i < 5; i++) { const a = sp + (i * TAU) / 5; ctx.moveTo(x, cy); ctx.lineTo(x + Math.cos(a) * rad * 0.6, cy + Math.sin(a) * rad * 0.6); }
      ctx.stroke();
      ctx.lineWidth = lw; ctx.strokeStyle = 'rgba(8,11,16,0.9)';
      ctx.beginPath(); ctx.arc(x, cy, rad * 0.16, 0, TAU); ctx.fillStyle = PAL.orange; ctx.fill();
      break;
    }
    case 'rcs': {
      const s = p.flip ? -1 : 1, out = x + s * w / 2;
      ctx.fillStyle = bodyFlat('#d7dce1'); ctx.fillRect(l, y - h * 0.3, w, h * 0.6); ctx.strokeRect(l, y - h * 0.3, w, h * 0.6);
      ctx.fillStyle = PAL.steelDark;
      ctx.fillRect(x - w * 0.12, t - h * 0.2, w * 0.24, h * 0.2);
      ctx.fillRect(x - w * 0.12, b, w * 0.24, h * 0.2);
      ctx.fillRect(Math.min(out, out - s * w * 0.2), y - h * 0.1, w * 0.2, h * 0.2);
      break;
    }
    case 'girder': {
      ctx.strokeStyle = '#9aa3ad'; ctx.lineWidth = 0.08;
      const xl = l + w * 0.15, xr = r - w * 0.15;
      ctx.beginPath(); ctx.moveTo(xl, b); ctx.lineTo(xl, t); ctx.moveTo(xr, b); ctx.lineTo(xr, t);
      for (let yy = b; yy < t - 0.01; yy += 0.5) { ctx.moveTo(xl, yy); ctx.lineTo(xr, Math.min(t, yy + 0.5)); ctx.moveTo(xl, yy); ctx.lineTo(xr, yy); }
      ctx.stroke();
      ctx.fillStyle = PAL.steelDark; ctx.fillRect(l, b, w, 0.1); ctx.fillRect(l, t - 0.1, w, 0.1);
      ctx.lineWidth = lw; ctx.strokeStyle = 'rgba(8,11,16,0.9)';
      break;
    }
    case 'cockpit': {
      partPath(ctx, p); ctx.fillStyle = hullGradient(ctx, l, r); ctx.fill();
      ctx.save(); ctx.clip();
      ctx.fillStyle = PAL.ink; ctx.fillRect(l, t - h * 0.1, w, h * 0.1); // nose cap
      ctx.fillStyle = accent(PAL.orange); ctx.fillRect(x + w * 0.05, b, w * 0.12, h * 0.75); // stripe along the belly side
      ctx.restore();
      partPath(ctx, p); ctx.stroke();
      // bubble canopy on the -x side (the top of a plane)
      ctx.beginPath(); ctx.ellipse(x - w * 0.42, b + h * 0.42, w * 0.22, h * 0.3, 0, 0, TAU);
      ctx.fillStyle = PAL.glass; ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(x - w * 0.5, b + h * 0.5, w * 0.06, h * 0.12, 0, 0, TAU); ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.fill();
      break;
    }
    case 'jetnose': { // canopy: where along the nose (at) and how long (len), as fractions of its length
      const cp = d.canopy || {}, at = cp.at || 0.3, cl = cp.len || 0.2, stealth = d.style === 'stealth';
      partPath(ctx, p); ctx.fillStyle = stealth ? darkGradient(ctx, l, r) : hullGradient(ctx, l, r); ctx.fill();
      ctx.save(); ctx.clip();
      if (stealth) { // dark chines along both edges and sawtooth panel lines
        ctx.fillStyle = bodyTone('#2b2e34', -0.42); ctx.fillRect(l, b, w * 0.14, h); ctx.fillRect(r - w * 0.14, b, w * 0.14, h);
        ctx.strokeStyle = 'rgba(15,17,20,0.7)'; ctx.lineWidth = lw; sawtooth(ctx, l, r, b + h * 0.12, h * 0.05); sawtooth(ctx, l, r, b + h * 0.62, h * 0.05);
      } else {
        ctx.fillStyle = '#3a4048'; ctx.fillRect(l, t - h * 0.2, w, h * 0.2); // radome tip
        ctx.fillStyle = accent(PAL.orange); ctx.fillRect(x + w * 0.05, b, w * 0.1, h * 0.6);
      }
      ctx.restore();
      ctx.strokeStyle = 'rgba(8,11,16,0.9)'; ctx.lineWidth = lw;
      partPath(ctx, p); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(x - w * 0.42, b + h * at, w * 0.2, h * cl, 0, 0, TAU);
      ctx.fillStyle = cp.gold ? '#c9a24a' : PAL.glass; ctx.fill(); ctx.stroke();
      if ((cp.seats || 1) > 1) { ctx.beginPath(); ctx.moveTo(x - w * 0.62, b + h * at); ctx.lineTo(x - w * 0.22, b + h * at); ctx.stroke(); } // the frame between the seats
      ctx.beginPath(); ctx.ellipse(x - w * 0.5, b + h * (at + cl * 0.3), w * 0.05, h * cl * 0.35, 0, 0, TAU); ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.fill();
      break;
    }
    case 'glassnose': {
      partPath(ctx, p); ctx.fillStyle = hullGradient(ctx, l, r); ctx.fill();
      ctx.save(); ctx.clip();
      ctx.fillStyle = bodyTone('#c9ced4', -0.11); ctx.fillRect(x + w * 0.22, b, w * 0.3, h); // belly
      ctx.fillStyle = accent(PAL.orange); ctx.fillRect(x + w * 0.1, b, w * 0.05, h * 0.6);
      ctx.fillStyle = PAL.glass; ctx.fillRect(l, b + h * 0.6, w, h * 0.4); // the glazed tip, framed
      ctx.strokeStyle = 'rgba(40,48,58,0.85)'; ctx.lineWidth = lw * 1.3;
      ctx.beginPath();
      for (let i = 0; i < 4; i++) { const yy = b + h * (0.6 + i * 0.1); ctx.moveTo(l, yy); ctx.lineTo(r, yy); }
      for (let i = 1; i < 5; i++) { const xx = l + (w * i) / 5; ctx.moveTo(xx, b + h * 0.6); ctx.lineTo(xx, t); }
      ctx.stroke();
      ctx.restore();
      ctx.strokeStyle = 'rgba(8,11,16,0.9)'; ctx.lineWidth = lw;
      partPath(ctx, p); ctx.stroke();
      ctx.fillStyle = PAL.ink; // flight deck windows on top, behind the glazing
      for (let i = 0; i < 3; i++) ctx.fillRect(x - w * 0.47 + i * w * 0.07, b + h * 0.38 - i * h * 0.02, w * 0.05, h * 0.1);
      break;
    }
    case 'cabin': { // a fuselage section with a bubble canopy on top (-x)
      ctx.fillStyle = hullGradient(ctx, l, r); ctx.fillRect(l, b, w, h);
      ctx.fillStyle = accent('#2f6fb7'); ctx.fillRect(x + w * 0.04, b, w * 0.1, h);
      ctx.fillStyle = accent(PAL.orange); ctx.fillRect(x + w * 0.14, b, w * 0.04, h);
      ctx.fillStyle = PAL.ink; ctx.fillRect(l, b, w, 0.06); ctx.fillRect(l, t - 0.06, w, 0.06);
      ctx.strokeRect(l, b, w, h);
      ctx.beginPath(); ctx.ellipse(x - w * 0.42, y + h * 0.05, w * 0.22, h * 0.34, 0, 0, TAU);
      ctx.fillStyle = PAL.glass; ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x - w * 0.64, y - h * 0.05); ctx.lineTo(x - w * 0.2, y - h * 0.05); ctx.stroke(); // canopy frame
      ctx.beginPath(); ctx.ellipse(x - w * 0.52, y + h * 0.14, w * 0.05, h * 0.1, 0, 0, TAU); ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.fill();
      break;
    }
    case 'bubble': {
      partPath(ctx, p); ctx.fillStyle = PAL.glass; ctx.fill();
      ctx.save(); ctx.clip();
      ctx.fillStyle = hullGradient(ctx, l, r); ctx.fillRect(l, b, w, h * 0.24); // floor and doors' sills
      ctx.fillStyle = accent(PAL.orange); ctx.fillRect(l, b + h * 0.24, w, h * 0.04);
      ctx.fillStyle = '#3a4048'; ctx.beginPath(); ctx.arc(x - w * 0.08, b + h * 0.5, w * 0.11, 0, TAU); ctx.fill(); // the pilot
      ctx.strokeStyle = 'rgba(40,48,58,0.8)'; ctx.lineWidth = lw * 1.3;
      ctx.beginPath(); ctx.moveTo(x + w * 0.12, b + h * 0.28); ctx.lineTo(x + w * 0.04, t); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.beginPath(); ctx.ellipse(x + w * 0.25, b + h * 0.66, w * 0.06, h * 0.14, -0.3, 0, TAU); ctx.fill();
      ctx.restore();
      ctx.strokeStyle = 'rgba(8,11,16,0.9)'; ctx.lineWidth = lw;
      partPath(ctx, p); ctx.stroke();
      break;
    }
    case 'dronecore': {
      const bh = h * 0.78;
      ctx.fillStyle = bodyGrad(ctx, l, r, () => (PartPaint.flat ? '#6b737c' : metalGradient(ctx, l, r))); ctx.fillRect(l, b, w, bh); ctx.strokeRect(l, b, w, bh);
      ctx.beginPath(); ctx.ellipse(x, b + bh, w * 0.34, h - bh, 0, 0, Math.PI); ctx.fillStyle = '#e9ecef'; ctx.fill(); ctx.stroke(); // satellite dome
      ctx.fillStyle = PAL.ink; for (let i = 0; i < 3; i++) ctx.fillRect(l + w * 0.15, b + h * (0.12 + i * 0.12), w * 0.7, 0.05); // vents
      ctx.fillStyle = '#7dffb0'; ctx.fillRect(l + w * 0.12, b + h * 0.58, w * 0.12, w * 0.12); // status light
      ctx.fillStyle = accent(PAL.orange); ctx.fillRect(r - w * 0.22, b + h * 0.58, w * 0.1, w * 0.12);
      break;
    }
    case 'rotodome': {
      const dw = w * 0.32;
      ctx.fillStyle = PAL.steelDark; ctx.fillRect(l + w * 0.3, y - 0.6, w * 0.7, 1.2); ctx.strokeRect(l + w * 0.3, y - 0.6, w * 0.7, 1.2);
      ctx.fillStyle = bodyGrad(ctx, l, l + dw, () => (PartPaint.flat ? '#eef1f4' : hullGradient0(ctx, l, l + dw))); ctx.fillRect(l, b, dw, h);
      ctx.fillStyle = '#2b3036'; ctx.fillRect(l, b + h * 0.06, dw, h * 0.3); ctx.fillRect(l, t - h * 0.36, dw, h * 0.3); // the radar arrays
      ctx.fillStyle = accent(PAL.orange); ctx.fillRect(l + dw * 0.3, y - 0.2, dw * 0.4, 0.4);
      ctx.strokeRect(l, b, dw, h);
      break;
    }
    case 'radarset': { // a radar set: the electronics drum and the antenna's face (a dish, slots or a tiled array), rimmed in cyan
      const dw = w * 0.35, ft = t - h * 0.28, face = () => { ctx.beginPath(); ctx.moveTo(r, ft); ctx.lineTo(r, t - h * 0.1); ctx.quadraticCurveTo(x, t + h * 0.1, l, t - h * 0.1); ctx.lineTo(l, ft); ctx.closePath(); };
      ctx.fillStyle = '#3a4048'; ctx.fillRect(x - dw, b, dw * 2, ft - b); ctx.strokeRect(x - dw, b, dw * 2, ft - b);
      ctx.fillStyle = '#59616b'; ctx.fillRect(x - dw * 0.7, b + (ft - b) * 0.3, dw * 1.4, (ft - b) * 0.12); // a card rack
      face(); ctx.fillStyle = d.style === 'dish' ? '#8a96a3' : '#2f353c'; ctx.fill();
      ctx.save(); face(); ctx.clip();
      if (d.style === 'dish') { // the dish's curve and its feed horn
        ctx.strokeStyle = '#5d6772'; ctx.lineWidth = lw * 0.8;
        for (const f of [0.35, 0.7]) { ctx.beginPath(); ctx.moveTo(l, ft + h * 0.04 * f); ctx.quadraticCurveTo(x, t - h * 0.2 + h * 0.18 * f, r, ft + h * 0.04 * f); ctx.stroke(); }
        ctx.beginPath(); ctx.arc(x, t - h * 0.06, Math.min(w, h) * 0.05, 0, TAU); ctx.fillStyle = '#2b3036'; ctx.fill();
      } else if (d.style === 'pesa') { // rows of slots
        ctx.fillStyle = '#9aa6b2';
        for (let i = 0; i < 3; i++) for (let j = 0; j < 7; j++) ctx.fillRect(l + w * (0.06 + j * 0.13), ft + h * (0.04 + i * 0.075), w * 0.08, h * 0.03);
      } else { // a grid of gold tiles
        ctx.fillStyle = '#c9a24a';
        for (let i = 0; i < 4; i++) for (let j = 0; j < 5; j++) ctx.fillRect(l + w * (0.03 + j * 0.19), ft + h * (0.015 + i * 0.065), w * 0.16, h * 0.05);
      }
      ctx.restore();
      ctx.strokeStyle = '#5fd7ff'; ctx.lineWidth = lw; face(); ctx.stroke(); ctx.strokeStyle = 'rgba(8,11,16,0.9)';
      if (PartPaint.xray) { ctx.strokeStyle = '#5fd7ff'; ctx.lineWidth = lw * 1.5; partPath(ctx, p); ctx.stroke(); ctx.lineWidth = lw; ctx.strokeStyle = 'rgba(8,11,16,0.9)'; }
      break;
    }
    case 'mastdome': { // the mast radar: a white dome with a dark band on a grey stalk
      const ry = h * 0.3, yc = t - ry;
      ctx.fillStyle = '#59616b'; ctx.fillRect(x - 0.06, b, 0.12, yc - b); ctx.strokeRect(x - 0.06, b, 0.12, yc - b);
      ctx.beginPath(); ctx.ellipse(x, yc, w / 2, ry, 0, 0, TAU); ctx.fillStyle = bodyFlat('#d6dbe0'); ctx.fill();
      ctx.save(); ctx.clip(); ctx.fillStyle = '#3a4048'; ctx.fillRect(l, yc - ry * 0.12, w, ry * 0.24); ctx.restore();
      ctx.beginPath(); ctx.ellipse(x, yc, w / 2, ry, 0, 0, TAU); ctx.stroke();
      break;
    }
    case 'skid': {
      ctx.fillStyle = PAL.steelDark;
      for (const yy of [y + h * 0.25, y - h * 0.25]) { ctx.fillRect(l, yy - 0.07, w - 0.2, 0.14); ctx.strokeRect(l, yy - 0.07, w - 0.2, 0.14); }
      ctx.beginPath(); ctx.moveTo(r - 0.24, b + 0.1); ctx.lineTo(r, b + 0.1); ctx.lineTo(r, t - 0.35); ctx.quadraticCurveTo(r, t - 0.05, r - 0.4, t - 0.1);
      ctx.lineTo(r - 0.4, t - 0.24); ctx.quadraticCurveTo(r - 0.24, t - 0.26, r - 0.24, t - 0.4); ctx.closePath();
      ctx.fillStyle = bodyFlat(PAL.steelLight); ctx.fill(); ctx.stroke();
      break;
    }
    case 'airnose': {
      partPath(ctx, p); ctx.fillStyle = hullGradient(ctx, l, r); ctx.fill();
      ctx.save(); ctx.clip();
      ctx.fillStyle = bodyTone('#c9ced4', -0.11); ctx.fillRect(x + w * 0.22, b, w * 0.3, h); // belly
      ctx.fillStyle = accent('#2f6fb7'); ctx.fillRect(x + w * 0.04, b, w * 0.1, h * 0.8);
      ctx.fillStyle = accent(PAL.orange); ctx.fillRect(x + w * 0.14, b, w * 0.04, h * 0.7);
      ctx.fillStyle = PAL.ink; ctx.fillRect(l, t - h * 0.05, w, h * 0.05);
      ctx.restore();
      partPath(ctx, p); ctx.stroke();
      ctx.fillStyle = PAL.ink; // windscreen, on the top side near the nose
      for (let i = 0; i < 3; i++) ctx.fillRect(x - w * 0.36 + i * w * 0.07, b + h * 0.62 - i * h * 0.03, w * 0.05, h * 0.11);
      ctx.fillStyle = PAL.glass;
      for (let yy = b + 0.3; yy < b + h * 0.45; yy += 0.5) ctx.fillRect(x - w * 0.2, yy, w * 0.1, 0.24);
      break;
    }
    case 'float': {
      const s = 0.09, xa = x - w / 2, xb = x - w * 0.1;
      ctx.fillStyle = PAL.steelDark; // struts up to the fuselage
      for (const yy of [y + h * 0.18, y - h * 0.22]) ctx.fillRect(xa, yy - s / 2, xb - xa, s);
      partPath(ctx, p); ctx.fillStyle = bodyGrad(ctx, xb, x + w / 2, () => { if (PartPaint.flat) return '#e8b23a'; const g = ctx.createLinearGradient(xb, 0, x + w / 2, 0); g.addColorStop(0, '#ffd36a'); g.addColorStop(1, '#c98f1c'); return g; });
      ctx.fill();
      ctx.save(); ctx.clip(); ctx.fillStyle = PAL.ink; ctx.fillRect(x + w * 0.3, b, w * 0.2, h); ctx.restore();
      partPath(ctx, p); ctx.stroke();
      break;
    }
    case 'rwr': { // in the craft's paint, with dark radomes at both ends (the advanced one: a third band of antennas)
      partPath(ctx, p); ctx.fillStyle = hullGradient(ctx, l, r); ctx.fill();
      ctx.save(); ctx.clip(); ctx.fillStyle = '#272c33';
      ctx.fillRect(l, t - h * 0.2, w, h * 0.2); ctx.fillRect(l, b, w, h * 0.17);
      if (d.rwr > 1) ctx.fillRect(l, y - h * 0.06, w, h * 0.12);
      ctx.restore(); partPath(ctx, p); ctx.stroke();
      break;
    }
    case 'droptank': {
      ctx.fillStyle = PAL.steelDark; ctx.fillRect(x - w / 2, y - h * 0.15, w * 0.5, h * 0.3); // pylon
      partPath(ctx, p); ctx.fillStyle = hullGradient(ctx, x - w * 0.05, r); ctx.fill();
      ctx.save(); ctx.clip(); ctx.fillStyle = accent(PAL.orange); ctx.fillRect(l, t - h * 0.14, w, h * 0.06); ctx.fillRect(l, b + h * 0.08, w, h * 0.06); ctx.restore();
      partPath(ctx, p); ctx.stroke();
      break;
    }
    case 'airbrake': {
      ctx.fillStyle = bodyFlat(PAL.steelLight); ctx.fillRect(l, b, w, h);
      ctx.fillStyle = PAL.hazard;
      for (let yy = b; yy < t - 0.01; yy += 0.3) ctx.fillRect(l, yy, w, 0.15);
      ctx.strokeRect(l, b, w, h);
      break;
    }
    case 'fuselage': {
      if (d.style) { drawFuselageStyle(ctx, p, lw); break; }
      ctx.fillStyle = hullGradient(ctx, l, r); ctx.fillRect(l, b, w, h);
      ctx.fillStyle = bodyTone('#c9ced4', -0.11); ctx.fillRect(x + w * 0.22, b, w * 0.28, h); // belly
      ctx.fillStyle = accent('#2f6fb7'); ctx.fillRect(x + w * 0.04, b, w * 0.1, h); // cheatline
      ctx.fillStyle = accent(PAL.orange); ctx.fillRect(x + w * 0.14, b, w * 0.04, h);
      ctx.fillStyle = PAL.glass;
      for (let yy = b + 0.35; yy < t - 0.3; yy += 0.55) ctx.fillRect(x - w * 0.2, yy, w * 0.13, 0.28);
      ctx.fillStyle = PAL.ink; ctx.fillRect(l, b, w, 0.06); ctx.fillRect(l, t - 0.06, w, 0.06);
      if (p.fuelFrac != null) { ctx.fillStyle = 'rgba(10,14,20,0.18)'; ctx.fillRect(x - w * 0.42, b + 0.1, w * 0.06, (h - 0.2) * (1 - p.fuelFrac)); }
      ctx.strokeRect(l, b, w, h);
      break;
    }
    case 'tailcone': {
      partPath(ctx, p); ctx.fillStyle = hullGradient(ctx, l, r); ctx.fill();
      ctx.save(); ctx.clip();
      ctx.fillStyle = accent('#2f6fb7'); ctx.fillRect(x + w * 0.04, b, w * 0.1, h);
      ctx.fillStyle = accent(PAL.orange); ctx.fillRect(x + w * 0.14, b, w * 0.04, h);
      ctx.fillStyle = PAL.ink; ctx.fillRect(l, b, w, 0.12);
      ctx.restore();
      partPath(ctx, p); ctx.stroke();
      break;
    }
    case 'biplane': { // struts and bracing wires between the two wings, then the wings as any other
      const g = d.wing.gap / 2;
      ctx.fillStyle = PAL.steelDark;
      for (const yy of [y + h * 0.12, y - h * 0.22]) ctx.fillRect(x - g, yy - 0.05, 2 * g, 0.1);
      ctx.strokeStyle = 'rgba(40,46,54,0.8)'; ctx.lineWidth = 0.025;
      ctx.beginPath(); ctx.moveTo(x - g, y + h * 0.12); ctx.lineTo(x + g, y - h * 0.22); ctx.moveTo(x - g, y - h * 0.22); ctx.lineTo(x + g, y + h * 0.12); ctx.stroke();
      ctx.strokeStyle = 'rgba(8,11,16,0.9)'; ctx.lineWidth = lw;
    }
    // falls through
    case 'wing': case 'elevator': {
      partPath(ctx, p); ctx.fillStyle = hullGradient(ctx, l, r); ctx.fill();
      ctx.save(); ctx.clip();
      ctx.fillStyle = PAL.steel; ctx.fillRect(l - 1, t - h * 0.08, w + 2, h * 0.08); // leading edge
      ctx.fillStyle = accent(d.shape === 'elevator' ? PAL.orange : 'rgba(255,122,26,0.85)'); // control surfaces
      ctx.fillRect(l - 1, b - 1, w + 2, h * (d.shape === 'elevator' ? 0.35 : 0.18) + 1);
      ctx.restore();
      partPath(ctx, p); ctx.stroke();
      break;
    }
    case 'vtail': {
      partPath(ctx, p); ctx.fillStyle = hullGradient(ctx, l, r); ctx.fill();
      ctx.save(); ctx.clip();
      const s = p.flip ? -1 : 1, out = x + s * w / 2;
      ctx.fillStyle = accent(PAL.orange); ctx.fillRect(Math.min(out, out - s * w * 0.3), b, w * 0.3, h);
      ctx.fillStyle = accent('#2f6fb7'); ctx.fillRect(l, b, w, h * 0.12);
      ctx.restore();
      partPath(ctx, p); ctx.stroke();
      break;
    }
    case 'prop': {
      const R = propRadius(d), rows = d.contra ? [b + h * 0.38, b + h * 0.56] : [b + h * 0.42];
      ctx.fillStyle = bodyMetal(ctx, x - 0.36, x + 0.36); ctx.fillRect(x - 0.36, b, 0.72, h * 0.3); ctx.strokeRect(x - 0.36, b, 0.72, h * 0.3);
      rows.forEach((yb, row) => {
        if (p.firing > 0.3) { // blur of the spinning disc, seen edge-on
          ctx.fillStyle = `rgba(150,160,175,${0.25 * p.firing})`;
          ctx.beginPath(); ctx.ellipse(x, yb, R, 0.08, 0, 0, TAU); ctx.fill();
        }
        ctx.fillStyle = '#2b3036';
        const nb = d.blades || 3, sp = (row ? -1 : 1) * (p.spin || 0) + row * 0.5;
        for (let i = 0; i < nb; i++) {
          const k = Math.cos(sp + (i * TAU) / nb) * R;
          ctx.fillRect(Math.min(x, x + k), yb - 0.06, Math.abs(k), 0.12);
          ctx.fillStyle = PAL.hazard; ctx.fillRect(x + k - Math.sign(k) * 0.14 - 0.07, yb - 0.06, 0.14, 0.12); ctx.fillStyle = '#2b3036';
        }
      });
      if (d.duct) { // the ring round the fan, seen from the side
        const yb = rows[0];
        ctx.fillStyle = hullGradient(ctx, l, r);
        for (const s2 of [-1, 1]) { const xx = x + s2 * (R + 0.08); ctx.fillRect(xx - 0.08, yb - 0.42, 0.16, 0.84); ctx.strokeRect(xx - 0.08, yb - 0.42, 0.16, 0.84); }
      }
      ctx.beginPath(); ctx.moveTo(x - 0.3, b + h * 0.3); ctx.quadraticCurveTo(x - 0.3, t, x, t); ctx.quadraticCurveTo(x + 0.3, t, x + 0.3, b + h * 0.3); ctx.closePath();
      ctx.fillStyle = d.style === 'electric' ? tintGradient(ctx, x - 0.3, x + 0.3, '#3b7dd8') : hullGradient(ctx, x - 0.3, x + 0.3); ctx.fill(); ctx.stroke();
      ctx.fillStyle = PAL.orange; ctx.beginPath(); ctx.arc(x, t - 0.1, 0.07, 0, TAU); ctx.fill();
      break;
    }
    case 'jet': {
      const scram = d.style === 'scram', pulse = d.style === 'pulse';
      partPath(ctx, p); ctx.fillStyle = scram ? darkGradient(ctx, l, r) : pulse ? tintGradient(ctx, l, r, '#8a6f55') : bodyMetal(ctx, l, r); ctx.fill();
      ctx.save(); ctx.clip();
      if (scram) { // heat tiles, and the wedge of the intake ramp
        ctx.strokeStyle = 'rgba(10,12,14,0.5)'; ctx.lineWidth = lw;
        ctx.beginPath(); for (let yy = b + 0.3; yy < t; yy += 0.4) { ctx.moveTo(l, yy); ctx.lineTo(r, yy); } ctx.stroke();
        ctx.fillStyle = '#1b1d21'; ctx.beginPath(); ctx.moveTo(l, t); ctx.lineTo(x, t - h * 0.3); ctx.lineTo(r, t); ctx.closePath(); ctx.fill();
        ctx.fillStyle = accent(PAL.orange); ctx.fillRect(l, b + h * 0.08, w, h * 0.03);
      } else if (pulse) { // a valve box at the front, rings down the pipe
        ctx.fillStyle = bodyTone('#5d4a3a', -0.3); ctx.fillRect(l, t - h * 0.22, w, h * 0.22);
        ctx.fillStyle = 'rgba(30,22,16,0.5)'; for (let i = 1; i < 6; i++) ctx.fillRect(l, b + h * 0.13 * i, w, 0.05);
      }
      if (scram || pulse) { ctx.restore(); partPath(ctx, p); ctx.stroke(); ctx.fillStyle = '#15181c'; ctx.fillRect(x - w * 0.24, b, w * 0.48, 0.08); if (p.firing > 0) { ctx.fillStyle = `rgba(255,150,80,${0.4 * p.firing})`; ctx.fillRect(x - w * 0.24, b, w * 0.48, 0.12); } break; }
      ctx.fillStyle = hullGradient(ctx, l, r); ctx.fillRect(l, t - h * 0.55, w, h * 0.55); // cowling
      ctx.fillStyle = accent(PAL.orange); ctx.fillRect(l, t - h * 0.58, w, h * 0.04);
      ctx.fillStyle = PAL.ink; ctx.fillRect(l, t - h * 0.06, w, h * 0.06); // intake lip
      ctx.fillStyle = 'rgba(20,24,30,0.45)'; for (let i = 1; i < 4; i++) ctx.fillRect(l, b + h * 0.1 * i, w, 0.04);
      ctx.restore();
      partPath(ctx, p); ctx.stroke();
      ctx.fillStyle = '#15181c'; ctx.fillRect(x - w * 0.24, b, w * 0.48, 0.08);
      if (p.firing > 0) { ctx.fillStyle = `rgba(255,150,80,${0.4 * p.firing})`; ctx.fillRect(x - w * 0.24, b, w * 0.48, 0.12); }
      break;
    }
    case 'rotor': {
      const yb = t - 0.28, R = w / 2;
      ctx.fillStyle = PAL.steel; ctx.fillRect(x - 0.09, b, 0.18, yb - b);
      ctx.fillStyle = PAL.steelDark; ctx.beginPath(); ctx.moveTo(x - 0.42, b); ctx.lineTo(x + 0.42, b); ctx.lineTo(x + 0.11, b + 0.36); ctx.lineTo(x - 0.11, b + 0.36); ctx.closePath(); ctx.fill(); ctx.stroke();
      if (p.firing > 0.3) {
        ctx.fillStyle = `rgba(150,160,175,${0.22 * p.firing})`;
        ctx.beginPath(); ctx.ellipse(x, yb, R, 0.07, 0, 0, TAU); ctx.fill();
      }
      const droop = 0.18 * (1 - Math.min(1, (p.firing || 0) * 2));
      for (let i = 0; i < 4; i++) {
        const k = Math.cos((p.spin || 0) + (i * TAU) / 4) * R;
        if (Math.abs(k) < 0.05) continue;
        ctx.strokeStyle = '#30353c'; ctx.lineWidth = 0.09; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(x, yb); ctx.lineTo(x + k, yb - droop * Math.abs(k) / R); ctx.stroke();
        ctx.strokeStyle = PAL.hazard; ctx.beginPath(); ctx.moveTo(x + k * 0.94, yb - droop * 0.94); ctx.lineTo(x + k, yb - droop * Math.abs(k) / R); ctx.stroke();
      }
      ctx.lineCap = 'butt'; ctx.lineWidth = lw; ctx.strokeStyle = 'rgba(8,11,16,0.9)';
      ctx.fillStyle = PAL.steelDark; ctx.fillRect(x - 0.3, yb - 0.08, 0.6, 0.16); ctx.strokeRect(x - 0.3, yb - 0.08, 0.6, 0.16);
      ctx.fillStyle = PAL.orange; ctx.beginPath(); ctx.arc(x, yb + 0.1, 0.12, Math.PI, TAU); ctx.fill();
      break;
    }
    case 'tailrotor': {
      const R = Math.min(w, h) * 0.47;
      if (p.firing > 0.3) { ctx.fillStyle = `rgba(150,160,175,${0.25 * p.firing})`; ctx.beginPath(); ctx.arc(x, y, R, 0, TAU); ctx.fill(); }
      ctx.strokeStyle = '#30353c'; ctx.lineWidth = 0.14; ctx.lineCap = 'round';
      const a = p.spin || 0;
      ctx.beginPath(); ctx.moveTo(x - Math.cos(a) * R, y - Math.sin(a) * R); ctx.lineTo(x + Math.cos(a) * R, y + Math.sin(a) * R); ctx.stroke();
      ctx.strokeStyle = PAL.orange; ctx.lineWidth = 0.14;
      ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * R * 0.85, y + Math.sin(a) * R * 0.85); ctx.lineTo(x + Math.cos(a) * R, y + Math.sin(a) * R);
      ctx.moveTo(x - Math.cos(a) * R * 0.85, y - Math.sin(a) * R * 0.85); ctx.lineTo(x - Math.cos(a) * R, y - Math.sin(a) * R); ctx.stroke();
      ctx.lineCap = 'butt'; ctx.lineWidth = lw; ctx.strokeStyle = 'rgba(8,11,16,0.9)';
      ctx.fillStyle = PAL.steelDark; ctx.beginPath(); ctx.arc(x, y, 0.14, 0, TAU); ctx.fill(); ctx.stroke();
      break;
    }
    case 'gear': {
      const g = wheelGeom(p), s = p.flip ? -1 : 1, i = x - s * w / 2;
      if (p.retracted) { ctx.fillStyle = PAL.steelDark; ctx.fillRect(Math.min(i, i + s * 0.3), g.y - 0.2, 0.3, 0.4); break; }
      ctx.fillStyle = PAL.steelDark; ctx.fillRect(Math.min(i, i + s * 0.12), g.y - 0.2, 0.12, 0.4);
      ctx.strokeStyle = PAL.steelLight; ctx.lineWidth = 0.12; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(i + s * 0.1, g.y); ctx.lineTo(g.x, g.y); ctx.stroke();
      ctx.lineCap = 'butt'; ctx.lineWidth = lw; ctx.strokeStyle = 'rgba(8,11,16,0.9)';
      const bog = d.wheel.bogie ? g.r * 1.06 : 0;
      if (bog) { ctx.fillStyle = PAL.steel; ctx.fillRect(g.x - 0.08, g.y - bog, 0.16, bog * 2); ctx.strokeRect(g.x - 0.08, g.y - bog, 0.16, bog * 2); }
      for (const wy of bog ? [g.y - bog, g.y + bog] : [g.y]) {
        ctx.beginPath(); ctx.arc(g.x, wy, g.r, 0, TAU); ctx.fillStyle = '#20242a'; ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.arc(g.x, wy, g.r * 0.6, 0, TAU); ctx.fillStyle = PAL.steelLight; ctx.fill();
        ctx.strokeStyle = PAL.steelDark; ctx.lineWidth = g.r * 0.12;
        ctx.beginPath();
        for (let k = 0; k < 5; k++) { const a = (p.spin || 0) + (k * TAU) / 5; ctx.moveTo(g.x, wy); ctx.lineTo(g.x + Math.cos(a) * g.r * 0.58, wy + Math.sin(a) * g.r * 0.58); }
        ctx.stroke();
        ctx.lineWidth = lw; ctx.strokeStyle = 'rgba(8,11,16,0.9)';
        ctx.beginPath(); ctx.arc(g.x, wy, g.r * 0.18, 0, TAU); ctx.fillStyle = PAL.orange; ctx.fill();
      }
      break;
    }
    case 'cab': {
      partPath(ctx, p); ctx.fillStyle = bodyGrad(ctx, l, r, () => { if (PartPaint.flat) return '#e2642e'; const g = ctx.createLinearGradient(0, b, 0, t); g.addColorStop(0, '#b8481d'); g.addColorStop(0.5, '#ef7a3c'); g.addColorStop(1, '#d4602a'); return g; });
      ctx.fill();
      ctx.save(); ctx.clip();
      ctx.fillStyle = PAL.ink; ctx.fillRect(l, b, w, h * 0.12);
      ctx.fillStyle = accent('rgba(255,255,255,0.75)'); ctx.fillRect(l, b + h * 0.3, w, h * 0.06);
      ctx.restore();
      // side windows: one behind the windscreen, one at the back
      ctx.fillStyle = PAL.glass;
      ctx.beginPath(); ctx.moveTo(r - w * 0.33, b + h * 0.6); ctx.lineTo(r - w * 0.47, t - h * 0.1); ctx.lineTo(x - w * 0.02, t - h * 0.1); ctx.lineTo(x - w * 0.02, b + h * 0.6); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillRect(l + w * 0.1, b + h * 0.6, w * 0.32, h * 0.3); ctx.strokeRect(l + w * 0.1, b + h * 0.6, w * 0.32, h * 0.3);
      ctx.fillStyle = '#fff4d6'; ctx.fillRect(r - 0.12, b + h * 0.3, 0.12, 0.14); // headlight
      ctx.fillStyle = '#ff3b2f'; ctx.fillRect(l, b + h * 0.3, 0.1, 0.14);
      partPath(ctx, p); ctx.stroke();
      break;
    }
    case 'chassis': {
      ctx.fillStyle = bodyFlat('#3a4048'); ctx.fillRect(l, b, w, h);
      ctx.fillStyle = PAL.steelDark; ctx.fillRect(l, b + h * 0.35, w, h * 0.3);
      ctx.fillStyle = PAL.hazard; ctx.fillRect(l, t - h * 0.18, 0.4, h * 0.18); ctx.fillRect(r - 0.4, t - h * 0.18, 0.4, h * 0.18);
      ctx.fillStyle = 'rgba(255,255,255,0.25)';
      for (let xx = l + 0.5; xx < r - 0.3; xx += 0.75) { ctx.beginPath(); ctx.arc(xx, y, 0.06, 0, TAU); ctx.fill(); }
      ctx.strokeRect(l, b, w, h);
      break;
    }
    // ---- weapons: stores hang on the +x side (below a wing or the fuselage), the pylon reaches to -x
    case 'gun': {
      if (d.barrels > 1) { // a rotary cannon: drum, motor and a cluster of barrels that turns as it fires
        const bw = w * 0.56, bt = b + h * 0.36;
        ctx.fillStyle = bodyFlat('#5d6670'); ctx.fillRect(l, b, w, h * 0.36); ctx.strokeRect(l, b, w, h * 0.36);
        ctx.fillStyle = '#2b3036'; ctx.fillRect(x - bw / 2, bt, bw, t - bt); ctx.strokeRect(x - bw / 2, bt, bw, t - bt);
        ctx.fillStyle = '#4a525b';
        for (let i = 0; i < 3; i++) { const k = Math.sin((p.spin || 0) + (i * TAU) / 3) * bw * 0.32; ctx.fillRect(x + k - bw * 0.07, bt, bw * 0.14, t - bt); }
        for (const yy of [bt + (t - bt) * 0.35, t - h * 0.06]) { ctx.fillStyle = '#1b1f24'; ctx.fillRect(x - bw * 0.62, yy, bw * 1.24, h * 0.05); }
        break;
      }
      const big = (d.calibre || 0) > 20, bw = w * (big ? 0.34 : 0.3);
      ctx.fillStyle = bodyFlat('#5d6670'); ctx.fillRect(l, b, w, h * 0.42); ctx.strokeRect(l, b, w, h * 0.42); // receiver
      ctx.fillStyle = '#2b3036'; ctx.fillRect(x - bw / 2, b + h * 0.42, bw, h * 0.58); ctx.strokeRect(x - bw / 2, b + h * 0.42, bw, h * 0.58); // barrel
      ctx.fillStyle = '#1b1f24'; ctx.fillRect(x - bw * 0.8, t - h * 0.08, bw * 1.6, h * 0.08); // muzzle
      if (big) { ctx.fillStyle = '#3d444c'; ctx.fillRect(l + w * 0.1, b + h * 0.08, w * 0.8, h * 0.06); }
      break;
    }
    case 'gunpod': case 'rocketpod': case 'missile': case 'bomb': {
      const pod = d.shape === 'gunpod' || d.shape === 'rocketpod', cx = x + w * 0.12, rw = w * (d.shape === 'missile' ? 0.42 : d.shape === 'bomb' ? 0.62 : 0.66);
      ctx.fillStyle = PAL.steelDark; ctx.fillRect(l, y - h * 0.18, cx - l, h * 0.36); // pylon
      if ((p.ammo === 0) && !pod) break; // all fired: just the pylon
      const bl = cx - rw / 2, br = cx + rw / 2, bt = t - (d.shape === 'gunpod' ? h * 0.12 : 0);
      ctx.beginPath();
      if (d.shape === 'missile') {
        ctx.moveTo(bl, b + h * 0.06); ctx.lineTo(bl, t - h * 0.16); ctx.quadraticCurveTo(cx, t + h * 0.02, br, t - h * 0.16); ctx.lineTo(br, b + h * 0.06); ctx.closePath();
      } else if (d.shape === 'bomb') {
        ctx.moveTo(cx - rw * 0.2, b + h * 0.12); ctx.bezierCurveTo(bl, b + h * 0.3, bl, t - h * 0.12, cx, t);
        ctx.bezierCurveTo(br, t - h * 0.12, br, b + h * 0.3, cx + rw * 0.2, b + h * 0.12); ctx.closePath();
      } else {
        ctx.moveTo(bl, b + h * 0.05); ctx.lineTo(bl, bt - h * 0.08); ctx.quadraticCurveTo(cx, bt + h * 0.02, br, bt - h * 0.08); ctx.lineTo(br, b + h * 0.05); ctx.closePath();
      }
      ctx.fillStyle = bodyFlat(storeColour(d)); ctx.fill(); ctx.stroke();
      if (d.style) { drawStoreStyle(ctx, d, cx, rw, b, t, h); break; }
      if (d.shape === 'missile') { // fins, seeker and a band
        ctx.fillStyle = '#4d545d';
        ctx.beginPath(); ctx.moveTo(bl, b + h * 0.06); ctx.lineTo(bl - rw * 0.7, b); ctx.lineTo(bl, b + h * 0.24); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(br, b + h * 0.06); ctx.lineTo(br + rw * 0.7, b); ctx.lineTo(br, b + h * 0.24); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.fillStyle = d.weapon.radar ? '#e8e2d0' : '#2c3a48'; ctx.fillRect(bl, t - h * 0.2, rw, h * 0.05);
        ctx.fillStyle = d.agm ? '#3f6b3a' : '#ffb547'; ctx.fillRect(bl, y - h * 0.02, rw, h * 0.04);
      } else if (d.shape === 'bomb') { // tail fins and yellow nose band
        ctx.fillStyle = bodyTone('#4b5541', -0.2); ctx.fillRect(cx - rw * 0.55, b, rw * 1.1, h * 0.12); ctx.strokeRect(cx - rw * 0.55, b, rw * 1.1, h * 0.12);
        ctx.fillStyle = PAL.hazard; ctx.fillRect(cx - rw * 0.42, t - h * 0.22, rw * 0.84, h * 0.04);
      } else if (d.shape === 'rocketpod') { // tube mouths
        ctx.fillStyle = '#1b1f24';
        for (let i = 0; i < 3; i++) ctx.fillRect(bl + rw * (0.12 + i * 0.28), bt - h * 0.06, rw * 0.18, h * 0.05);
      } else { // gun pod barrel
        ctx.fillStyle = '#2b3036'; ctx.fillRect(cx - rw * 0.1, bt - h * 0.06, rw * 0.2, h * 0.18);
      }
      break;
    }
    case 'ecm': {
      const cx = x + w * 0.12, rw = w * 0.66;
      ctx.fillStyle = PAL.steelDark; ctx.fillRect(l, y - h * 0.18, cx - l, h * 0.36);
      ctx.beginPath(); ctx.moveTo(cx - rw / 2, b + h * 0.12); ctx.lineTo(cx - rw / 2, t - h * 0.12); ctx.quadraticCurveTo(cx, t + h * 0.02, cx + rw / 2, t - h * 0.12);
      ctx.lineTo(cx + rw / 2, b + h * 0.12); ctx.quadraticCurveTo(cx, b - h * 0.02, cx - rw / 2, b + h * 0.12); ctx.closePath();
      ctx.fillStyle = bodyFlat('#7d8790'); ctx.fill(); ctx.stroke();
      if (d.style === 'radar') { // a radar pod: a white radome over its front fifth, no emitters or blades
        ctx.save(); ctx.clip(); ctx.fillStyle = '#eef1f4'; ctx.fillRect(cx - rw / 2, t - h * 0.2, rw, h * 0.2); ctx.restore();
        ctx.beginPath(); ctx.moveTo(cx - rw / 2, t - h * 0.2); ctx.lineTo(cx + rw / 2, t - h * 0.2); ctx.stroke();
        ctx.fillStyle = '#7dffb0'; ctx.fillRect(cx - rw * 0.1, y - 0.05, rw * 0.2, 0.1);
        break;
      }
      ctx.fillStyle = '#2b3036'; ctx.fillRect(cx - rw / 2, t - h * 0.2, rw, h * 0.08); ctx.fillRect(cx - rw / 2, b + h * 0.12, rw, h * 0.08); // emitter windows
      ctx.fillStyle = '#4d545d';
      for (const yy of [y - h * 0.15, y + h * 0.1]) { ctx.beginPath(); ctx.moveTo(cx + rw / 2, yy); ctx.lineTo(cx + rw / 2 + 0.18, yy - 0.05); ctx.lineTo(cx + rw / 2 + 0.18, yy + 0.12); ctx.lineTo(cx + rw / 2, yy + 0.16); ctx.closePath(); ctx.fill(); }
      ctx.fillStyle = '#7dffb0'; ctx.fillRect(cx - rw * 0.1, y - 0.05, rw * 0.2, 0.1);
      break;
    }
    case 'turret': {
      if (d.style === 'manned') { drawMannedTurret(ctx, d, x, y, w, h); break; }
      ctx.fillStyle = PAL.steelDark; ctx.fillRect(x + w * 0.1, b + h * 0.15, w * 0.4, h * 0.7); ctx.strokeRect(x + w * 0.1, b + h * 0.15, w * 0.4, h * 0.7);
      ctx.fillStyle = '#2b3036';
      for (const dx of [-0.05, 0.05]) { ctx.fillRect(x - w * 0.09 + dx - 0.035, y, 0.07, h / 2); }
      ctx.beginPath(); ctx.ellipse(x - w * 0.04, y, w * 0.36, h * 0.34, 0, 0, TAU);
      ctx.fillStyle = bodyGrad(ctx, x - w * 0.4, x + w * 0.32, () => (PartPaint.flat ? '#7d8790' : metalGradient(ctx, x - w * 0.4, x + w * 0.32))); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(x - w * 0.16, y + h * 0.08, w * 0.14, h * 0.13, 0, 0, TAU); ctx.fillStyle = PAL.glass; ctx.fill(); ctx.stroke();
      break;
    }
    case 'flares': {
      ctx.fillStyle = bodyFlat('#4d545d'); ctx.fillRect(l, b, w, h); ctx.strokeRect(l, b, w, h);
      if (d.style === 'chaff') { // chaff: four wrapped bundles of silver foil
        for (let i = 0; i < 4; i++) {
          const yy = b + h * (0.08 + i * 0.225), bh = h * 0.17;
          ctx.fillStyle = '#c3cbd4'; ctx.fillRect(l + w * 0.14, yy, w * 0.72, bh);
          ctx.fillStyle = '#eef3f8'; ctx.fillRect(l + w * 0.2, yy + bh * 0.6, w * 0.36, bh * 0.22);
          ctx.fillStyle = '#7d8790'; ctx.fillRect(x - w * 0.05, yy, w * 0.1, bh);
        }
        break;
      }
      ctx.fillStyle = '#ffb547';
      for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) { ctx.beginPath(); ctx.arc(l + w * (0.3 + j * 0.4), b + h * (0.2 + i * 0.3), w * 0.12, 0, TAU); ctx.fill(); }
      break;
    }
    case 'hook': { // [C1] the Tailhook: its arm along the tail, the hook at its aft end, striped as the real ones are
      ctx.fillStyle = bodyFlat('#c9ced3'); ctx.fillRect(l + w * 0.2, b + h * 0.12, w * 0.6, h * 0.88); ctx.strokeRect(l + w * 0.2, b + h * 0.12, w * 0.6, h * 0.88);
      ctx.fillStyle = '#1d2024'; for (let i = 0; i < 4; i++) ctx.fillRect(l + w * 0.2, b + h * (0.2 + i * 0.2), w * 0.6, h * 0.08);
      ctx.fillStyle = '#3a3f44'; ctx.fillRect(l, b, w, h * 0.12); ctx.strokeRect(l, b, w, h * 0.12); // (the hook point)
      break;
    }
    case 'smokegen': {
      ctx.fillStyle = bodyFlat('#d7dbe0'); ctx.fillRect(l, b, w, h); ctx.strokeRect(l, b, w, h);
      ctx.fillStyle = accent('#e8483a'); ctx.fillRect(l, b + h * 0.25, w, h * 0.12);
      ctx.fillStyle = '#2b3036'; ctx.fillRect(x - w * 0.25, b - h * 0.02, w * 0.5, h * 0.1);
      break;
    }
    // ---- US 3rd/4th-generation look-alikes: a lofted body with its canopy, intakes and nozzles (us4* helpers at the end)
    case 'us4body':
      drawUS4(ctx, p, lw);
      break;
    default: // shapes without a dedicated drawing
      partPath(ctx, p); ctx.fillStyle = hullGradient(ctx, l, r); ctx.fill(); ctx.stroke();
      break;
    case 'adapter': {
      partPath(ctx, p); ctx.fillStyle = hullGradient(ctx, l, r); ctx.fill();
      ctx.save(); ctx.clip(); ctx.fillStyle = PAL.ink; ctx.fillRect(l, b, w, 0.12); ctx.fillRect(l, t - 0.12, w, 0.12); ctx.restore();
      partPath(ctx, p); ctx.stroke();
      break;
    }
    case 'ru': // the Russian look-alike jets (MyG and Sugoi): RU_ART at the end of this file
      ruDraw(ctx, p, lw);
      break;
    case 'thull': case 'tturret': case 'tcast': case 'tring': case 'ttrack': case 'twheel': case 'tgun': case 'tlaunch': case 'tradar': case 'tkit':
      gvDraw(ctx, p, lw); // (the ground update's armour, at the end of this file)
      break;
    case 'dframe': case 'dmotor': case 'dbox': case 'dlegs': case 'dguard': case 'dbody': case 'dcharge': case 'dspool': case 'dmissile':
      drDraw(ctx, p, lw); // (the big update's drones, at the end of this file)
      break;
    case 'shull':
      shullDraw(ctx, p, lw); // (the ships update's hull segments, at the end of this file)
      break;
  }
  // heat glow
  const hot = p.temp ? (p.temp - 900) / (d.maxTemp - 900) : 0;
  if (hot > 0) {
    ctx.save();
    partPath(ctx, p); ctx.clip();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = `rgba(255,${Math.round(110 - 60 * Math.min(1, hot))},30,${Math.min(0.85, hot * 0.9)})`;
    ctx.fillRect(l - 0.5, b - 0.5, w + 1, h + 1);
    ctx.restore();
  }
}

// Blade radius of a propeller (a ducted fan's blades stop short of its ring).
function propRadius(d) { return d.duct ? d.w / 2 - 0.2 : d.w / 2; }

// Fuselage sections with their own paint: cargo, tank, armour, stealth, intakes, tail boom, bomb bay.
function drawFuselageStyle(ctx, p, lw) {
  const d = p.def, st = d.style, x = p.x, y = p.y, w = d.w, h = d.h, l = x - w / 2, r = x + w / 2, b = y - h / 2, t = y + h / 2;
  const base = { cargo: '#8f978c', armor: '#8b939c', bay: '#a9b0b8', tank: null, intake: null, boom: null }[st];
  ctx.fillStyle = st === 'stealth' ? darkGradient(ctx, l, r) : base ? tintGradient(ctx, l, r, base) : hullGradient(ctx, l, r);
  ctx.fillRect(l, b, w, h);
  if (st === 'stealth') {
    ctx.fillStyle = bodyTone('#2b2e34', -0.42); ctx.fillRect(l, b, w * 0.14, h); ctx.fillRect(r - w * 0.14, b, w * 0.14, h);
    ctx.strokeStyle = 'rgba(15,17,20,0.7)'; ctx.lineWidth = lw; sawtooth(ctx, l, r, b + h * 0.1, 0.25); sawtooth(ctx, l, r, t - h * 0.14, 0.25);
  } else if (st === 'cargo') {
    ctx.fillStyle = bodyTone(shade('#8f978c', -0.25), -0.25); ctx.fillRect(x + w * 0.22, b, w * 0.28, h); // belly
    ctx.strokeStyle = 'rgba(20,24,28,0.75)'; ctx.lineWidth = lw * 1.2;
    ctx.strokeRect(x + w * 0.05, b + 0.15, w * 0.4, h * 0.22); // the loading ramp at the back
    ctx.strokeRect(x - w * 0.1, t - h * 0.28, w * 0.35, h * 0.16); // crew door
    ctx.fillStyle = PAL.glass; for (let yy = b + h * 0.45; yy < t - h * 0.35; yy += 0.9) { ctx.beginPath(); ctx.arc(x - w * 0.2, yy, 0.13, 0, TAU); ctx.fill(); }
    if (!PartPaint.skin || PartPaint.skin.accent !== null) { // the roundel, unless the paint is low-visibility
      ctx.fillStyle = '#2f6fb7'; ctx.beginPath(); ctx.arc(x - w * 0.12, y, w * 0.12, 0, TAU); ctx.fill(); ctx.fillStyle = '#eef1f4'; ctx.beginPath(); ctx.arc(x - w * 0.12, y, w * 0.07, 0, TAU); ctx.fill();
      ctx.fillStyle = '#d23a2f'; ctx.beginPath(); ctx.arc(x - w * 0.12, y, w * 0.03, 0, TAU); ctx.fill();
    }
  } else if (st === 'tank') {
    ctx.fillStyle = accent('#2f6fb7'); ctx.fillRect(x + w * 0.04, b, w * 0.1, h);
    ctx.fillStyle = PAL.hazard; for (const yy of [b + h * 0.2, y, t - h * 0.2]) ctx.fillRect(l, yy - 0.08, w, 0.16);
    if (p.fuelFrac != null) { ctx.fillStyle = 'rgba(10,14,20,0.18)'; ctx.fillRect(x - w * 0.42, b + 0.1, w * 0.06, (h - 0.2) * (1 - p.fuelFrac)); }
  } else if (st === 'armor') {
    ctx.strokeStyle = 'rgba(30,34,40,0.6)'; ctx.lineWidth = lw;
    ctx.beginPath(); for (let yy = b + h / 4; yy < t - 0.01; yy += h / 4) { ctx.moveTo(l, yy); ctx.lineTo(r, yy); } ctx.moveTo(x, b); ctx.lineTo(x, t); ctx.stroke();
    ctx.fillStyle = 'rgba(30,34,40,0.55)';
    for (let yy = b + 0.15; yy < t; yy += h / 4) for (const xx of [l + 0.12, x - 0.12, x + 0.12, r - 0.12]) { ctx.beginPath(); ctx.arc(xx, yy, 0.04, 0, TAU); ctx.fill(); }
    ctx.fillStyle = accent(PAL.orange); ctx.fillRect(x + w * 0.14, b, w * 0.04, h);
  } else if (st === 'intake') {
    ctx.fillStyle = accent('#2f6fb7'); ctx.fillRect(x + w * 0.04, b, w * 0.1, h);
    ctx.fillStyle = PAL.steelDark; ctx.fillRect(x - w * 0.3, b, w * 0.55, h * 0.7); // the intake duct along the cheek
    ctx.fillStyle = '#15181c'; ctx.fillRect(x - w * 0.26, t - h * 0.32, w * 0.47, h * 0.06); // its mouth
    ctx.fillStyle = PAL.hazard; ctx.fillRect(x - w * 0.3, t - h * 0.26, w * 0.55, 0.06);
  } else if (st === 'boom') {
    ctx.fillStyle = accent(PAL.orange); ctx.fillRect(l, b, w, 0.25); ctx.fillRect(l, t - 0.25, w, 0.25);
    ctx.fillStyle = PAL.ink; ctx.fillRect(l, y - 0.04, w, 0.08);
  } else if (st === 'bay') {
    ctx.strokeStyle = 'rgba(20,24,28,0.8)'; ctx.lineWidth = lw * 1.2; // the bomb-bay doors on the belly
    ctx.strokeRect(x + w * 0.2, b + h * 0.08, w * 0.28, h * 0.84);
    ctx.beginPath(); ctx.moveTo(x + w * 0.34, b + h * 0.08); ctx.lineTo(x + w * 0.34, t - h * 0.08); ctx.stroke();
    ctx.fillStyle = PAL.hazard; ctx.fillRect(x + w * 0.2, b + h * 0.08, w * 0.28, 0.08);
    ctx.fillStyle = '#d23a2f'; for (let i = 0; i < (p.ammo == null ? 4 : p.ammo); i++) ctx.fillRect(x - w * 0.3 + i * 0.18, y - 0.06, 0.12, 0.12); // bombs left
  }
  ctx.fillStyle = PAL.ink; ctx.fillRect(l, b, w, 0.06); ctx.fillRect(l, t - 0.06, w, 0.06);
  ctx.strokeStyle = 'rgba(8,11,16,0.9)'; ctx.lineWidth = lw;
  ctx.strokeRect(l, b, w, h);
}
// Missiles and bombs: their body colour, and the extra paint for the special ones.
function storeColour(d) {
  if (d.shape === 'missile') return { harm: '#e6e9ec', cruise: '#c9c2a6' }[d.style] || (d.agm ? '#c9c2a6' : '#eef1f4');
  if (d.shape === 'bomb') return { cluster: '#8d949c', guided: '#9aa38c', torpedo: '#3f464e' }[d.style] || '#5f6b52';
  return '#7d8790';
}
function drawStoreStyle(ctx, d, cx, rw, b, t, h) {
  const bl = cx - rw / 2, br = cx + rw / 2;
  switch (d.style) {
    case 'cluster': // yellow bands and a split line down the casing
      ctx.fillStyle = PAL.hazard; for (const f of [0.35, 0.55, 0.75]) ctx.fillRect(cx - rw * 0.42, b + h * f, rw * 0.84, h * 0.04);
      ctx.fillStyle = '#5d646c'; ctx.fillRect(cx - rw * 0.55, b, rw * 1.1, h * 0.12);
      break;
    case 'guided': // canards at the nose, big tail fins and a seeker window
      ctx.fillStyle = '#5d646c'; ctx.fillRect(cx - rw * 0.7, b, rw * 1.4, h * 0.14);
      ctx.fillRect(cx - rw * 0.62, t - h * 0.32, rw * 1.24, h * 0.06);
      ctx.fillStyle = '#2c3a48'; ctx.fillRect(cx - rw * 0.2, t - h * 0.1, rw * 0.4, h * 0.06);
      break;
    case 'torpedo': // contra-props and a cross of fins at the tail
      ctx.fillStyle = '#9aa3ad'; ctx.fillRect(cx - rw * 0.55, b, rw * 1.1, h * 0.05); ctx.fillRect(cx - rw * 0.4, b + h * 0.06, rw * 0.8, h * 0.03);
      ctx.fillStyle = accent(PAL.orange); ctx.fillRect(cx - rw * 0.42, t - h * 0.2, rw * 0.84, h * 0.03);
      break;
    case 'arh': { // an active radar missile: the radar missile's fins, a grey radome tip and a cyan band
      ctx.fillStyle = '#4d545d';
      ctx.beginPath(); ctx.moveTo(bl, b + h * 0.06); ctx.lineTo(bl - rw * 0.7, b); ctx.lineTo(bl, b + h * 0.24); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(br, b + h * 0.06); ctx.lineTo(br + rw * 0.7, b); ctx.lineTo(br, b + h * 0.24); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(bl, t - h * 0.16); ctx.quadraticCurveTo(cx, t + h * 0.02, br, t - h * 0.16); ctx.closePath(); ctx.fillStyle = '#9aa3ad'; ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#5fd7ff'; ctx.fillRect(bl, t - h * 0.21, rw, h * 0.04);
      ctx.fillStyle = '#ffb547'; ctx.fillRect(bl, (b + t) / 2 - h * 0.02, rw, h * 0.04);
      break;
    }
    case 'harm': case 'cruise': { // fins, a band and (cruise) little wings mid-body
      const big = d.style === 'cruise';
      ctx.fillStyle = '#4d545d';
      ctx.beginPath(); ctx.moveTo(bl, b + h * 0.06); ctx.lineTo(bl - rw * 0.6, b); ctx.lineTo(bl, b + h * 0.2); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(br, b + h * 0.06); ctx.lineTo(br + rw * 0.6, b); ctx.lineTo(br, b + h * 0.2); ctx.closePath(); ctx.fill();
      if (big) { ctx.fillStyle = bodyTone('#9a9478', -0.24); ctx.fillRect(bl - rw * 0.35, b + h * 0.42, rw * 1.7, h * 0.08); ctx.fillStyle = '#2b3036'; ctx.fillRect(cx - rw * 0.25, b + h * 0.08, rw * 0.5, h * 0.06); }
      else { ctx.fillStyle = '#4d545d'; ctx.fillRect(bl, b + h * 0.5, rw, h * 0.1); ctx.fillStyle = '#e8483a'; ctx.fillRect(bl, t - h * 0.3, rw, h * 0.04); }
      break;
    }
  }
}

// Canopy for an opened parachute, drawn in part space.
function drawCanopy(ctx, p, lw) {
  const k = p.deployed;
  if (k <= 0 || p.used) return;
  const big = p.def.chuteArea > 1 ? 1.5 : 1;
  const x = p.x, base = p.y + p.def.h / 2;
  const cw = (2.5 + 6.5 * k) * big, ch = (3 + 6 * k) * big;
  const top = base + ch;
  ctx.lineWidth = lw;
  ctx.strokeStyle = 'rgba(230,230,230,0.7)';
  ctx.beginPath();
  for (let i = -2; i <= 2; i++) { ctx.moveTo(x, base); ctx.lineTo(x + (i / 2) * cw / 2, top - ch * 0.12); }
  ctx.stroke();
  const segs = 6;
  for (let i = 0; i < segs; i++) {
    const a0 = Math.PI - (i / segs) * Math.PI, a1 = Math.PI - ((i + 1) / segs) * Math.PI;
    ctx.beginPath();
    ctx.moveTo(x, top - ch * 0.12);
    ctx.ellipse(x, top - ch * 0.12, cw / 2, ch * 0.42, 0, -a0, -a1, false);
    ctx.closePath();
    ctx.fillStyle = i % 2 ? PAL.chuteB : PAL.chuteA;
    ctx.fill();
  }
  ctx.beginPath(); ctx.ellipse(x, top - ch * 0.12, cw / 2, ch * 0.42, 0, Math.PI, TAU); ctx.strokeStyle = 'rgba(8,11,16,0.6)'; ctx.stroke();
}

// Render a whole saved design onto a small canvas (the hangar's thumbnails).
function renderDesignThumb(d, w, h, dpr, rot = 0) {
  const c = document.createElement('canvas');
  c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
  const ps = partsFromDesign(d.parts); // with their depth and paint
  if (!ps.length) return c;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  const cr = Math.cos(rot), sr = Math.sin(rot), ac = Math.abs(cr), as = Math.abs(sr);
  for (const p of ps) { // bounds in display space (planes are shown nose-right, as on the blueprint)
    const { w: pw, h: ph } = partDims(p), cx = cr * p.x - sr * p.y, cy = sr * p.x + cr * p.y;
    const hw = (ac * pw + as * ph) / 2, hh = (as * pw + ac * ph) / 2;
    x0 = Math.min(x0, cx - hw); x1 = Math.max(x1, cx + hw);
    y0 = Math.min(y0, cy - hh); y1 = Math.max(y1, cy + hh);
  }
  const s = Math.min((c.width * 0.86) / Math.max(x1 - x0, 0.5), (c.height * 0.86) / Math.max(y1 - y0, 0.5));
  const ctx = c.getContext('2d');
  ctx.setTransform(s, 0, 0, -s, c.width / 2 - (s * (x0 + x1)) / 2, c.height / 2 + (s * (y0 + y1)) / 2);
  ctx.rotate(rot);
  const lw = Math.min(0.08, dpr / s);
  const sh = PartPaint.ship;
  PartPaint.ship = shipPaintOf(ps, d.name, 0, true); // [WP16a] (a ship's model context and name, for her parts' 2D art, as the builder gives it)
  try { for (const p of sideOrder(ps)) drawPart(ctx, p, lw); } finally { PartPaint.ship = sh; } // back to front, as in the builder
  return c;
}

// Render a part onto a small canvas for the palette, in a paint (a SKINS id) if given.
function renderPartIcon(type, size, dpr, rot = 0, skin = null) {
  const c = document.createElement('canvas');
  c.width = c.height = Math.round(size * dpr);
  const ctx = c.getContext('2d');
  const def = PARTS[type];
  const s = (size * dpr * 0.8) / Math.max(def.w, def.h, def.drone ? 0.12 : 1.2); // (a drone's parts are small: drawn to a tenth of the size)
  ctx.setTransform(s, 0, 0, -s, c.width / 2, c.height / 2);
  ctx.rotate(rot);
  const p = { def, type, x: 0, y: 0, flip: false, deployed: 0, skin };
  drawPart(ctx, p, (1.4 / s) * dpr);
  return c;
}

// ===========================================================================
// 5th-generation look-alikes: the FS-22 (after the F-22 Raptor) and the FS-35 (after the F-35 Lightning II). Their
// shapes, camouflage and 2D art. A body is lofted through cross-sections, `rings` of points [x, y, z] in the part's own
// frame (+x down, +y towards the nose, +z the right wing); the same lofts make the 2D outline and art here and the 3D
// model (parts3d.js, BUILD.us5), so the two agree. A loft is { rings, kind: 'body' (in its paint) or a material
// ('goldglass', 'intake'...), smooth (rounded, not faceted), open (an arch such as a canopy: nothing from its last
// point back to its first), caps: 'front' | 'back' | 'both' (else none) and capKind, skip: [[i, k]] faces left out
// (between rings i and i+1 and points k and k+1) where a door fills the hole, sil: false to leave it out of the outline }.

// A table of sections [y, ...] (y ascending), at y (clamped to its ends).
function us5Lerp(rows, y) {
  if (y <= rows[0][0]) return rows[0].slice(1);
  for (let i = 1; i < rows.length; i++) if (y <= rows[i][0]) {
    const a = rows[i - 1], b = rows[i], k = (y - a[0]) / (b[0] - a[0]);
    return a.slice(1).map((v, j) => v + (b[j + 1] - v) * k);
  }
  return rows[rows.length - 1].slice(1);
}
// A stealth section r = [top, bot, cw, cx, tw, bw]: a flat spine (x = top) sloping out to sharp chines cw out at
// height cx, and a belly (x = bot) with flat sides bw out. keels: points on the belly at these half widths
// (descending), where bay doors hinge.
function us5Hex(y, r, keels) {
  const [top, bot, cw, cx, tw, bw] = r, sh = top + (cx - top) * 0.18, lo = bot - (bot - cx) * 0.22;
  const K = (keels || []).map((z) => [bot + (lo - bot) * (z / bw), y, z]);
  return [[top, y, 0], [sh, y, tw], [cx, y, cw], [lo, y, bw], ...K, [bot, y, 0], ...K.slice().reverse().map((q) => [q[0], y, -q[2]]), [lo, y, -bw], [cx, y, -cw], [sh, y, -tw]];
}
// The upper half of a section, closed by a flat underside at the chines (a shelf over the intakes).
function us5Lid(y, r) { const [top, , cw, cx, tw] = r, sh = top + (cx - top) * 0.18; return [[cx, y, cw], [sh, y, tw], [top, y, 0], [sh, y, -tw], [cx, y, -cw]]; }
// The lower middle of a body b = [bot, cw, cx, bw, lo]: from the chines (cw out at height cx) down to a belly.
function us5Belly(y, b) { const [bot, cw, cx, bw, lo] = b; return [[cx, y, -cw], [lo, y, -bw], [bot, y, 0], [lo, y, bw], [cx, y, cw]]; }
// The spine's height at z across a section: where a canopy sits.
function us5Top(r, z) {
  const [top, , cw, cx, tw] = r, sh = top + (cx - top) * 0.18, a = Math.abs(z);
  return a <= tw ? top + ((sh - top) * a) / (tw || 1) : a <= cw ? sh + ((cx - sh) * (a - tw)) / (cw - tw || 1) : cx;
}
// An arch from the left sill over the top to the right one: a canopy's section (hgt above the sill, hw out).
function us5Arch(y, sill, hgt, hw, n = 12) {
  const R = [];
  for (let i = 0; i <= n; i++) { const a = Math.PI * (1 - i / n); R.push([sill - hgt * Math.pow(Math.sin(a), 0.7), y, hw * Math.cos(a)]); }
  return R;
}
// An ellipse round (xc, zc), rz across and rx up and down (n points, starting at the top).
function us5Oval(y, xc, zc, rz, rx, n = 16, rot = 0) {
  const R = [];
  for (let i = 0; i < n; i++) { const a = rot + (i / n) * TAU; R.push([xc - rx * Math.cos(a), y, zc + rz * Math.sin(a)]); }
  return R;
}
// A canopy on a table of sections, from its stations [y, height, half width].
function us5Canopy(rows, C, kind = 'goldglass') {
  return { rings: C.map(([y, hg, hw]) => us5Arch(y, us5Top(us5Lerp(rows, y), hw) + 0.015, hg, hw)), kind, smooth: true, open: true, canopy: true };
}
const us5Mirror = (R) => R.map((q) => [q[0], q[1], -q[2]]);

// The bays, shared by the art and the 3D model: the doors' extent along the part (y0..y1); each door [the ring point
// it hinges on, the point it reaches to (fractional: between two points), how far it swings open (radians about the
// long axis)] on the rings of the bay's loft (the right duct, for side bays); where the stores sit (mx: their height
// inside; at: [x, z] of a side bay's missile, shut) and the cavity's roof.
const US5_BAYS = {
  intake22: { y0: 0.6, y1: -2.15, side: true, doors: [[1, 2, -1.3]], msl: 'aim9', at: [0.42, 2.0] },
  bay22: { y0: 1.8, y1: -1.8, doors: [[4, 5, -1.75], [6, 5, 1.75]], msl: 'aim120', mx: 0.6, roof: 0.3 },
  bay35: { y0: 1.75, y1: -1.75, doors: [[4, 4.5, -1.7], [5, 4.5, 1.7], [7, 7.5, -1.7], [8, 7.5, 1.7]], msl: 'aim120', mx: 0.68, roof: 0.42 },
};
// A ring point by a fractional index (between two points).
function us5At(R, f) { const i = Math.floor(f), k = f - i, a = R[i], b = R[Math.min(R.length - 1, i + 1)]; return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]; }
// Where a door's free edge is ([x, z]) when open by k (0 shut .. 1 open), turned about its hinge as rotation.y turns it in 3D.
function us5Swing(R, door, k) {
  const h = R[door[0]], f = us5At(R, door[1]), a = door[2] * k, dx = f[0] - h[0], dz = f[2] - h[2];
  return [h[0] + dx * Math.cos(a) + dz * Math.sin(a), h[2] - dx * Math.sin(a) + dz * Math.cos(a)];
}

const US5_N22 = [[-2.8, -0.85, 0.88, 1.18, 0.07, 0.46, 0.64], [-2.0, -0.80, 0.84, 1.10, 0.07, 0.44, 0.60], [-1.0, -0.70, 0.76, 0.98, 0.08, 0.40, 0.52],
  [0, -0.58, 0.66, 0.80, 0.09, 0.33, 0.40], [0.8, -0.44, 0.55, 0.62, 0.10, 0.26, 0.30], [1.6, -0.28, 0.43, 0.41, 0.11, 0.17, 0.19],
  [2.3, -0.11, 0.28, 0.20, 0.12, 0.07, 0.09], [2.8, 0.12, 0.12, 0, 0.12, 0, 0]];
const US5_N35 = [[-2.25, -0.95, 1.0, 1.22, 0.08, 0.46, 0.7], [-1.2, -0.84, 0.94, 1.07, 0.10, 0.41, 0.6], [-0.1, -0.65, 0.80, 0.85, 0.12, 0.32, 0.44],
  [0.95, -0.42, 0.59, 0.57, 0.14, 0.21, 0.27], [1.75, -0.16, 0.37, 0.26, 0.15, 0.08, 0.1], [2.25, 0.17, 0.17, 0, 0.17, 0, 0]];
// the FS-22's body behind its intakes, wide over the ducts (front and back of the bay section), and the FS-35's
const US5_MID22 = [-0.88, 0.92, 2.33, -0.05, 0.55, 2.0], US5_MID22B = [-0.86, 0.90, 2.27, -0.05, 0.58, 1.95];
const US5_MID35 = [-1.15, 1.05, 1.92, -0.02, 0.6, 1.62], US5_MID35B = [-1.06, 1.03, 1.88, -0.02, 0.62, 1.58];
// a duct beside the body: [inner top, outer top, outer bottom, inner bottom] at y, each [x, z] (z on the right)
const us5Duct = (y, it, ot, ob, ib) => [[it[0], y, it[1]], [ot[0], y, ot[1]], [ob[0], y, ob[1]], [ib[0], y, ib[1]]];
// a pair of lofts, the right one and its mirror image
const us5Pair = (L) => [L, { ...L, rings: L.rings.map(us5Mirror), left: true }];
// a tail boom beside the engines at (xc, zc), tapering off behind y1
const us5Boom = (y0, y1, xc, zc, hw, hx) => ({ rings: [us5Oval(y0, xc, zc, hw, hx, 6), us5Oval((y0 + y1) / 2, xc, zc, hw, hx, 6), us5Oval(y1 + 0.5, xc, zc, hw * 0.6, hx * 0.7, 6), us5Oval(y1, xc + hx * 0.2, zc, 0.02, 0.02, 6)] });

const US5_SHAPES = {
  nose22() {
    return [{ rings: US5_N22.map((r) => us5Hex(r[0], r.slice(1))), caps: 'back', chine: true },
      us5Canopy(US5_N22, [[0.6, 0, 0.06], [0.3, 0.3, 0.3], [-0.25, 0.52, 0.43], [-0.85, 0.66, 0.48], [-1.5, 0.7, 0.49], [-2.2, 0.62, 0.47], [-2.9, 0.45, 0.42], [-3.4, 0.24, 0.32], [-3.75, 0.03, 0.16]])];
  },
  intake22() {
    const LID = [[-2.2, ...US5_MID22], [0.9, -0.87, 0, 2.31, -0.04, 0.52, 0], [1.4, -0.865, 0, 2.06, -0.01, 0.5, 0], [1.8, -0.86, 0, 1.62, 0.03, 0.48, 0], [2.2, ...US5_N22[0].slice(1)]];
    const BELLY = [[-2.2, 0.92, 1.24, -0.05, 1.24, 0.80], [0.6, 0.91, 1.24, -0.04, 1.22, 0.79], [1.6, 0.9, 1.22, 0.0, 0.95, 0.75], [2.2, 0.88, 1.18, 0.07, 0.64, 0.702]];
    const duct = { rings: [[[0.02, 1.15, 1.26], [-0.04, 0.75, 2.30], [0.76, 1.65, 2.06], [0.84, 2.2, 1.27]],
      us5Duct(0.6, [0.0, 1.26], [-0.05, 2.31], [0.75, 2.04], [0.81, 1.27]), us5Duct(-2.15, [-0.02, 1.25], [-0.05, 2.33], [0.73, 2.0], [0.8, 1.25]),
      us5Duct(-2.2, [-0.02, 1.25], [-0.05, 2.33], [0.73, 2.0], [0.8, 1.25])], caps: 'front', capKind: 'intake', inset: 0.06, skip: [[1, 1]], duct: true };
    return [{ rings: [-2.2, 0.9, 1.4, 1.8, 2.2].map((y) => us5Lid(y, us5Lerp(LID, y))), chine: true },
      { rings: [-2.2, 0.6, 1.6, 2.2].map((y) => us5Belly(y, us5Lerp(BELLY, y))) }, ...us5Pair(duct)];
  },
  bay22() { // (the bay's floor is flat between the keels, where its doors hinge)
    const B = [[-1.9, ...US5_MID22B], [1.9, ...US5_MID22]], R = [-1.9, -1.8, 1.8, 1.9].map((y) => us5Hex(y, us5Lerp(B, y), [0.95]));
    for (const r of [R[1], R[2]]) r[5][0] = r[4][0];
    return [{ rings: R, skip: [[1, 4], [1, 5]], chine: true }];
  },
  aft22() {
    const A = [[-1.0, -0.70, 0.66, 1.72, -0.02, 0.85, 1.35], [0.2, -0.82, 0.84, 2.12, -0.04, 0.68, 1.8], [1.0, ...US5_MID22B]];
    // and between the engines, a flat tail fairing (the "beaver tail") running back between the nozzles
    const dia = (y, top, bot, hw) => [[top, y, 0], [(top + bot) / 2, y, hw], [bot, y, 0], [(top + bot) / 2, y, -hw]];
    const tail = { rings: [dia(-0.9, -0.42, 0.34, 0.24), dia(-2.0, -0.24, 0.2, 0.16), dia(-3.0, -0.05, 0.05, 0.02)] };
    return [{ rings: [-1.0, -0.4, 0.2, 0.6, 1.0].map((y) => us5Hex(y, us5Lerp(A, y))), caps: 'back', chine: true }, ...us5Pair(us5Boom(0.4, -3.4, 0.2, 1.98, 0.21, 0.32)), tail];
  },
  nose35() {
    return [{ rings: US5_N35.map((r) => us5Hex(r[0], r.slice(1))), caps: 'back', chine: true },
      us5Canopy(US5_N35, [[0.3, 0, 0.07], [0.0, 0.38, 0.36], [-0.45, 0.62, 0.5], [-1.0, 0.75, 0.56], [-1.65, 0.75, 0.56], [-2.25, 0.63, 0.53], [-2.75, 0.43, 0.46], [-3.05, 0.2, 0.33], [-3.2, 0.03, 0.18]])];
  },
  intake35() {
    const LID = [[-1.3, ...US5_MID35], [0.15, -1.14, 0, 1.9, -0.01, 0.57, 0], [0.75, -1.06, 0, 1.6, 0.04, 0.5, 0], [1.3, ...US5_N35[0].slice(1)]];
    const BELLY = [[-1.3, 1.05, 1.27, -0.02, 1.27, 0.87], [0.3, 1.04, 1.27, 0.0, 1.25, 0.86], [1.3, 1.0, 1.22, 0.08, 0.7, 0.81]];
    const duct = { rings: [[[0.02, 1.0, 1.28], [-0.03, 0.88, 1.93], [0.8, 0.32, 1.66], [0.88, 0.48, 1.29]],
      us5Duct(0.2, [0.0, 1.28], [-0.02, 1.93], [0.8, 1.65], [0.87, 1.28]), us5Duct(-1.3, [-0.02, 1.27], [-0.02, 1.92], [0.815, 1.62], [0.87, 1.27])],
    caps: 'front', capKind: 'intake', inset: 0.06, duct: true };
    // the bump: a smooth bulge on the body's side just ahead of each inlet (it pushes the slow air aside)
    const bump = { rings: [1.45, 1.25, 1.0, 0.75, 0.5].map((y, i) => us5Oval(y, 0.42, 1.2, [0.03, 0.12, 0.17, 0.18, 0.16][i], [0.12, 0.33, 0.41, 0.42, 0.4][i], 12)), smooth: true, sil: false };
    return [{ rings: [-1.3, 0.15, 0.75, 1.3].map((y) => us5Lid(y, us5Lerp(LID, y))), chine: true },
      { rings: [-1.3, 0.3, 1.3].map((y) => us5Belly(y, us5Lerp(BELLY, y))) }, ...us5Pair(duct), ...us5Pair(bump)];
  },
  bay35() { // (two flat-floored bays, a keel between them)
    const B = [[-1.9, ...US5_MID35B], [1.9, ...US5_MID35]], R = [-1.9, -1.75, 1.75, 1.9].map((y) => us5Hex(y, us5Lerp(B, y), [0.9, 0.12]));
    for (const r of [R[1], R[2]]) { r[5][0] = r[4][0]; r[7][0] = r[8][0]; }
    return [{ rings: R, skip: [[1, 4], [1, 7]], chine: true }];
  },
  aft35() {
    const A = [[-1.2, -0.82, 0.8, 1.22, 0.0, 0.5, 0.78], [-0.2, -0.96, 0.95, 1.62, -0.01, 0.56, 1.25], [1.2, ...US5_MID35B]];
    return [{ rings: [-1.2, -0.7, -0.2, 0.5, 1.2].map((y) => us5Hex(y, us5Lerp(A, y))), caps: 'back', chine: true }, ...us5Pair(us5Boom(0.0, -2.4, 0.2, 1.55, 0.2, 0.3))];
  },
  eng22() { // the nacelle back to the nozzle's throat (the nozzle itself is drawn on its own: it swivels)
    const box = (y, hw, hh, c) => [[-hh, y, -hw + c], [-hh, y, hw - c], [-hh + c, y, hw], [hh - c, y, hw], [hh, y, hw - c], [hh, y, -hw + c], [hh - c, y, -hw], [-hh + c, y, -hw]];
    return [{ rings: [box(-0.45, 0.6, 0.47, 0.12), box(0.5, 0.71, 0.56, 0.18), box(1.55, 0.74, 0.6, 0.2)], caps: 'front' }];
  },
  eng35() {
    return [{ rings: [us5Oval(0.15, 0, 0, 0.73, 0.73, 24), us5Oval(0.6, 0, 0, 0.75, 0.75, 24), us5Oval(1.2, 0, 0, 0.75, 0.75, 24)], smooth: true, caps: 'front' }];
  },
};
// The lofts of a part type (worked out once, kept on its def out of sight).
function us5Lofts(d) {
  if (!d._us5) Object.defineProperty(d, '_us5', { value: US5_SHAPES[d.us5] ? US5_SHAPES[d.us5]().map((L) => ({ kind: 'body', ...L })) : [], enumerable: false });
  return d._us5;
}
// A loft seen from the side (+z): along its top edge from the back to the front, then back along its bottom.
function us5Side(L) {
  const top = [], bot = [];
  for (const R of L.rings) {
    let a = R[0], b = R[0];
    for (const q of R) { if (q[0] < a[0]) a = q; if (q[0] > b[0]) b = q; }
    top.push([a[0], a[1]]); bot.push([b[0], b[1]]);
  }
  return [...top, ...bot.reverse()];
}
// Its chine: the point furthest out on the right, ring by ring.
function us5Chine(L) { return L.rings.map((R) => R.reduce((m, q) => (q[2] > m[2] ? q : m), R[0])).map((q) => [q[0], q[1]]); }

// Flat parts in the part's frame: a canted fin seen from the side (its root on the inner edge, its tip on the outer;
// flip: standing up from the top of the plane), the flat nozzle (its flaps swivel about the hinge; the sidewall
// stays), the round one.
function us5FinPoly(d, flip) {
  const s = flip ? -1 : 1, xi = -s * d.w / 2, xo = s * d.w / 2, t = d.h / 2;
  return [[xi, t], [xo, t - d.tipLE], [xo, t - d.tipLE - d.tipC], [xi, -t]];
}
const US5_NOZ22 = { hinge: -0.45, len: 1.1, x0: 0.44, x1: 0.17, hw: 0.55, side: [[-0.48, -0.45], [0.48, -0.45], [0.48, -1.42], [-0.48, -1.12]] };
const US5_NOZ35 = { y0: 0.15, y1: -1.2, r0: 0.7, r1: 0.55, teeth: 14 };
// The gun's fairing seen from the side: a low hump on its base (the side it mounts by), the port at the front.
function us5GunPoly(d, flip) {
  const b = flip ? 1 : -1, t = d.h / 2, base = b * d.w / 2, H = d.w * 0.55;
  return [[base, -t], [base, t - 0.05], [base - b * H * 0.6, t], [base - b * H, t - 0.4], [base - b * H * 0.85, -t + 0.6], [base - b * 0.01, -t]];
}

// ---- camouflage: soft blotches of a second tone (the skin's camo) over its base, repeating every 16 m; u, v in metres
const US5_CAMO_TILE = 16;
function us5CamoAt(pat, u, v) {
  const k = TAU / US5_CAMO_TILE, s = Math.sin;
  if (pat === 1) { // fine, faint patches: the quilted look of a radar-absorbent coat
    const n = s(4 * k * u + 0.9 * s(3 * k * v)) * s(4 * k * v + 0.8 * s(2 * k * u + 1.3)) + 0.3 * s(7 * k * u - 5 * k * v);
    return smoothstep(0.15, 0.45, n);
  }
  if (pat === 2) { // hard-edged splinters
    const n = s(3 * k * u + 2 * k * v + 1.1) + 0.8 * s(5 * k * u - 3 * k * v + 0.4) + 0.6 * s(k * u + 4 * k * v);
    return smoothstep(0.22, 0.34, n);
  }
  const n = s(2 * k * u + 1.6 * s(k * v + 0.7)) * s(2 * k * v + 1.4 * s(3 * k * u + 1.9)) + 0.35 * s(k * u - 3 * k * v + 1.2 * s(2 * k * v));
  return smoothstep(0.08, 0.32, n);
}
const US5_CAMO = {};
// The pattern as a tile (a canvas, 16 px a metre), per skin.
function us5CamoTile(S) {
  if (US5_CAMO[S.name]) return US5_CAMO[S.name];
  const N = 256, c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d'), img = g.createImageData(N, N), A = parseInt(S.base.slice(1), 16), B = parseInt(S.camo.slice(1), 16);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const t = us5CamoAt(S.pat, ((i + 0.5) / N) * US5_CAMO_TILE, ((j + 0.5) / N) * US5_CAMO_TILE), o = (j * N + i) * 4;
    for (let ch = 0; ch < 3; ch++) { const sh = 16 - ch * 8, a = (A >> sh) & 255, b = (B >> sh) & 255; img.data[o + ch] = Math.round(a + (b - a) * t); }
    img.data[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return (US5_CAMO[S.name] = c);
}
// The fill of a camouflaged skin: its tile as a pattern in metres (in the coordinates of whatever is being drawn).
function us5CamoFill(ctx, S) {
  if (typeof document === 'undefined' || !ctx.createPattern) return S.base;
  const pat = ctx.createPattern(us5CamoTile(S), 'repeat');
  if (!pat) return S.base;
  const o = PartPaint.camoAt || [0, 0];
  if (pat.setTransform && typeof DOMMatrix !== 'undefined') pat.setTransform(new DOMMatrix().translate(-o[0], -o[1]).scale(US5_CAMO_TILE / 256)); // (in metres, from the blueprint's origin)
  return pat;
}

// ---- 2D: the outline (each loft from the side, and the flat parts' shapes) and the art.
function us5Path(ctx, p) {
  const d = p.def, poly = (P) => { P.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); };
  if (d.us5 === 'wing') { foilPath(ctx, p); return; }
  if (d.us5 === 'gear') {
    const g = wheelGeom(p), s = p.flip ? -1 : 1, i = p.x - s * d.w / 2;
    ctx.rect(Math.min(i, g.x) - 0.08, g.y - 0.09, Math.abs(g.x - i) + 0.16, 0.18); ctx.moveTo(g.x + g.r, g.y); ctx.arc(g.x, g.y, g.r, 0, TAU);
    return;
  }
  ctx.save(); ctx.translate(p.x, p.y);
  if (d.us5 === 'fin') poly(us5FinPoly(d, p.flip));
  else if (d.us5 === 'gun') poly(us5GunPoly(d, p.flip));
  else if (d.us5 === 'eng22') { const N = US5_NOZ22; poly(N.side); poly([[-N.x0, N.hinge], [N.x0, N.hinge], [N.x1, N.hinge - N.len], [-N.x1, N.hinge - N.len]]); }
  else if (d.us5 === 'eng35') { const N = US5_NOZ35; poly([[-N.r0, N.y0], [N.r0, N.y0], [N.r1, N.y1], [-N.r1, N.y1]]); }
  for (const L of us5Lofts(d)) if (L.kind === 'body' && L.sil !== false) poly(us5Side(L));
  ctx.restore();
}

function us5Draw(ctx, p, lw) {
  const d = p.def, prev = PartPaint.skin, own = !prev && d.look && hasOwn(SKINS, d.look);
  if (own) PartPaint.skin = SKINS[d.look]; // (their own look: a camouflage, as if painted)
  try { (US5_ART[d.us5] || US5_ART.body)(ctx, p, lw, d); } finally { PartPaint.skin = prev; }
}
// Draw in the part's frame (x and y relative to its centre).
function us5Local(ctx, p, f) { ctx.save(); ctx.translate(p.x, p.y); try { f(); } finally { ctx.restore(); } }
const us5Poly = (ctx, P) => { ctx.beginPath(); P.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); };
const US5_INK = 'rgba(8,11,16,0.9)', US5_LINE = 'rgba(18,22,27,0.42)';
// The body: every loft in its paint, on the blueprint with a soft light from above, and its chines as creases.
function us5Body(ctx, p, lw, d) {
  const L = us5Lofts(d).filter((q) => q.kind === 'body' && q.sil !== false), w = d.w;
  partPath(ctx, p); ctx.fillStyle = skinFill(ctx, p.x - w / 2, p.x + w / 2); ctx.fill();
  if (!PartPaint.flat) {
    ctx.save(); partPath(ctx, p); ctx.clip();
    const g = ctx.createLinearGradient(p.x - w / 2, 0, p.x + w / 2, 0);
    g.addColorStop(0, 'rgba(255,255,255,0.16)'); g.addColorStop(0.42, 'rgba(255,255,255,0)'); g.addColorStop(0.58, 'rgba(0,0,0,0.04)'); g.addColorStop(1, 'rgba(0,0,0,0.3)');
    ctx.fillStyle = g; ctx.fillRect(p.x - w, p.y - d.h, w * 2, d.h * 2);
    ctx.restore();
  }
  us5Local(ctx, p, () => {
    ctx.strokeStyle = 'rgba(12,15,19,0.5)'; ctx.lineWidth = lw * 1.1;
    for (const q of L) if (q.chine) { ctx.beginPath(); us5Chine(q).forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke(); }
  });
}
function us5Outline(ctx, p, lw) { ctx.strokeStyle = US5_INK; ctx.lineWidth = lw; partPath(ctx, p); ctx.stroke(); }
// A panel line across a body at y, from its spine to its belly, sawtooth-edged as on a stealth plane.
function us5Seam(ctx, rows, y, k, lw) {
  const r = us5Lerp(rows, y), n = 5, dx = (r[1] - r[0] - 0.08) / n;
  ctx.strokeStyle = US5_LINE; ctx.lineWidth = lw;
  ctx.beginPath(); ctx.moveTo(r[0] + 0.04, y);
  for (let i = 0; i < n; i++) { ctx.lineTo(r[0] + 0.04 + dx * (i + 0.5), y + k); ctx.lineTo(r[0] + 0.04 + dx * (i + 1), y); }
  ctx.stroke();
}
// A missile seen from the side, nose forward, centred on (x, y): white, with fins (aim9: slim, with canards).
function us5Missile(ctx, x, y, len, kind, lw) {
  const r = kind === 'aim9' ? 0.065 : 0.09, t = y + len / 2, b = y - len / 2, f = kind === 'aim9' ? 0.16 : 0.2;
  ctx.fillStyle = '#e6e9ec'; ctx.strokeStyle = US5_INK; ctx.lineWidth = lw;
  ctx.beginPath(); ctx.moveTo(x - r, b); ctx.lineTo(x - r, t - r * 3); ctx.quadraticCurveTo(x, t + 0.02, x + r, t - r * 3); ctx.lineTo(x + r, b); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#9aa3ad';
  for (const yy of [b, kind === 'aim9' ? t - len * 0.22 : y]) { ctx.beginPath(); ctx.moveTo(x - r - f, yy); ctx.lineTo(x + r + f, yy); ctx.lineTo(x + r, yy + f * 1.4); ctx.lineTo(x - r, yy + f * 1.4); ctx.closePath(); ctx.fill(); }
  ctx.fillStyle = kind === 'aim9' ? '#3b4652' : '#c9cfd6'; ctx.fillRect(x - r, t - r * 3.2, r * 2, r * 1.2);
}
// A canopy: gold-tinted glass from its sill up, with a long reflection; frame: a bow across it at that y.
function us5Glass(ctx, p, lw, d, frame) {
  const C = us5Lofts(d).find((q) => q.canopy);
  us5Local(ctx, p, () => {
    const P = us5Side(C), top = Math.min(...P.map((q) => q[0])), sill = Math.max(...P.map((q) => q[0]));
    us5Poly(ctx, P);
    let g = '#c3974a';
    if (!PartPaint.flat) { g = ctx.createLinearGradient(top, 0, sill, 0); g.addColorStop(0, '#f0d38a'); g.addColorStop(0.5, '#c79a45'); g.addColorStop(1, '#7c5a22'); }
    ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = US5_INK; ctx.lineWidth = lw; ctx.stroke();
    const n = Math.floor(P.length / 2), a = P[Math.floor(n * 0.3)], b = P[Math.floor(n * 0.75)];
    ctx.strokeStyle = 'rgba(255,248,225,0.55)'; ctx.lineWidth = lw * 2.2; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(a[0] + 0.1, a[1]); ctx.lineTo(b[0] + 0.08, b[1]); ctx.stroke(); ctx.lineCap = 'butt';
    if (frame != null) {
      const q = P.slice(0, n).reduce((m, v) => (Math.abs(v[1] - frame) < Math.abs(m[1] - frame) ? v : m), P[0]);
      ctx.strokeStyle = US5_INK; ctx.lineWidth = lw * 2.4; ctx.beginPath(); ctx.moveTo(q[0], frame); ctx.lineTo(sill - 0.02, frame); ctx.stroke();
    }
  });
}
// Bay doors on a belly, seen edge-on from the side: a seam when shut; open, they hang below the belly.
function us5BellyDoors(ctx, p, lw, d, B) {
  const k = clamp(p.deployed || 0, 0, 1), R = us5Lofts(d)[0].rings, bot = (i) => Math.max(...R[i].map((q) => q[0]));
  us5Local(ctx, p, () => {
    ctx.strokeStyle = US5_LINE; ctx.lineWidth = lw;
    ctx.beginPath(); ctx.moveTo(bot(2) - 0.02, B.y0 + 0.05); ctx.lineTo(bot(2) - 0.12, B.y0 - 0.1); ctx.lineTo(bot(1) - 0.12, B.y1 + 0.1); ctx.lineTo(bot(1) - 0.02, B.y1 - 0.05); ctx.stroke();
    if (k <= 0) return;
    const drop = Math.max(...B.doors.map((D) => us5Swing(R[1], D, k)[0])) - bot(1);
    ctx.fillStyle = bodyTone('#5a6068', -0.35); ctx.strokeStyle = US5_INK;
    us5Poly(ctx, [[bot(2) - 0.05, B.y0 - 0.05], [bot(2) + drop, B.y0 - 0.25], [bot(1) + drop, B.y1 + 0.05], [bot(1) - 0.05, B.y1 + 0.05]]); ctx.fill(); ctx.stroke();
  });
}

const US5_ART = {
  body(ctx, p, lw, d) { us5Body(ctx, p, lw, d); us5Outline(ctx, p, lw); },
  nose22(ctx, p, lw, d) {
    us5Body(ctx, p, lw, d);
    us5Local(ctx, p, () => { us5Seam(ctx, US5_N22, 1.0, 0.12, lw); us5Seam(ctx, US5_N22, -2.7, -0.1, lw); });
    us5Outline(ctx, p, lw);
    us5Glass(ctx, p, lw, d, null);
  },
  nose35(ctx, p, lw, d) {
    us5Body(ctx, p, lw, d);
    us5Local(ctx, p, () => {
      us5Seam(ctx, US5_N35, 0.9, 0.12, lw);
      const r = us5Lerp(US5_N35, 0.45)[1]; // the targeting camera's faceted window under the chin
      us5Poly(ctx, [[r - 0.03, 0.85], [r + 0.13, 0.62], [r + 0.13, 0.2], [r - 0.03, 0.05]]); ctx.fillStyle = '#2a3a52'; ctx.fill(); ctx.strokeStyle = US5_INK; ctx.lineWidth = lw; ctx.stroke();
      ctx.strokeStyle = 'rgba(160,200,255,0.5)'; ctx.beginPath(); ctx.moveTo(r + 0.05, 0.7); ctx.lineTo(r + 0.05, 0.3); ctx.stroke();
    });
    us5Outline(ctx, p, lw);
    us5Glass(ctx, p, lw, d, -2.3);
  },
  intake22(ctx, p, lw, d) {
    us5Body(ctx, p, lw, d);
    const B = US5_BAYS.intake22, D = B.doors[0], k = clamp(p.deployed || 0, 0, 1), duct = us5Lofts(d).find((q) => q.duct);
    us5Local(ctx, p, () => {
      us5Poly(ctx, duct.rings[0].map((q) => [q[0], q[1]])); ctx.fillStyle = '#121519'; ctx.fill(); ctx.strokeStyle = US5_INK; ctx.lineWidth = lw; ctx.stroke(); // the inlet
      // the side bay's door on the duct, sawtooth at both ends; open, the bay is dark and the missile swings out on its arm
      const R = duct.rings[1], h = R[D[0]], hx = h[0], fx = us5At(R, D[1])[0], door = [[hx + 0.03, B.y0], [fx - 0.03, B.y0 - 0.12], [fx - 0.03, B.y1 + 0.12], [hx + 0.03, B.y1]];
      us5Poly(ctx, door);
      if (k > 0) {
        ctx.fillStyle = '#16191d'; ctx.fill();
        const tip = us5Swing(R, D, k)[0], a = D[2] * k, x = hx + (B.at[0] - hx) * Math.cos(a) + (B.at[1] - h[2]) * Math.sin(a);
        us5Poly(ctx, [[hx, B.y0], [tip, B.y0 - 0.12], [tip, B.y1 + 0.12], [hx, B.y1]]); ctx.fillStyle = skinFill(ctx, hx, tip); ctx.fill(); ctx.strokeStyle = US5_INK; ctx.stroke();
        if ((p.ammo == null ? 2 : p.ammo) >= 2) us5Missile(ctx, x, (B.y0 + B.y1) / 2, 2.7, 'aim9', lw); // (the near bay's: the first heat seeker leaves from the near side)
      } else { ctx.strokeStyle = US5_LINE; ctx.lineWidth = lw; ctx.stroke(); }
      us5Seam(ctx, [[-2.2, ...US5_MID22], [2.2, ...US5_MID22]], -2.1, 0.1, lw);
    });
    us5Outline(ctx, p, lw);
  },
  intake35(ctx, p, lw, d) {
    us5Body(ctx, p, lw, d);
    us5Local(ctx, p, () => {
      const m = us5Lofts(d).find((q) => q.duct).rings[0];
      ctx.beginPath(); ctx.ellipse(0.42, 1.0, 0.36, 0.42, 0, 0, TAU); ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fill(); // the bump, catching the light
      ctx.strokeStyle = US5_LINE; ctx.lineWidth = lw; ctx.stroke();
      us5Poly(ctx, m.map((q) => [q[0], q[1]])); ctx.fillStyle = '#121519'; ctx.fill(); ctx.strokeStyle = US5_INK; ctx.stroke(); // the inlet
      us5Seam(ctx, [[-1.3, ...US5_MID35], [1.3, ...US5_MID35]], -1.2, 0.1, lw);
    });
    us5Outline(ctx, p, lw);
  },
  bay22(ctx, p, lw, d) {
    const rows = [[-1.9, ...US5_MID22B], [1.9, ...US5_MID22]];
    us5Body(ctx, p, lw, d);
    us5BellyDoors(ctx, p, lw, d, US5_BAYS.bay22);
    us5Local(ctx, p, () => us5Seam(ctx, rows, -1.75, 0.1, lw));
    us5Outline(ctx, p, lw);
  },
  bay35(ctx, p, lw, d) {
    const rows = [[-1.9, ...US5_MID35B], [1.9, ...US5_MID35]];
    us5Body(ctx, p, lw, d);
    us5BellyDoors(ctx, p, lw, d, US5_BAYS.bay35);
    us5Local(ctx, p, () => us5Seam(ctx, rows, 1.8, -0.1, lw));
    us5Outline(ctx, p, lw);
  },
  eng22(ctx, p, lw, d) {
    const N = US5_NOZ22;
    us5Local(ctx, p, () => { // the flaps (swivelling about the throat with the stick), behind the fixed sidewall
      ctx.save(); ctx.translate(0, N.hinge); ctx.rotate(p.deflect || 0);
      us5Poly(ctx, [[-N.x0, 0], [N.x0, 0], [N.x1, -N.len], [-N.x1, -N.len]]); ctx.fillStyle = bodyMetal(ctx, -N.x0, N.x0); ctx.fill(); ctx.strokeStyle = US5_INK; ctx.lineWidth = lw; ctx.stroke();
      ctx.fillStyle = p.firing > 0 ? `rgba(255,150,80,${0.25 + 0.5 * p.firing})` : '#15181c'; ctx.fillRect(-N.x1 + 0.05, -N.len, (N.x1 - 0.05) * 2, 0.12);
      ctx.restore();
    });
    us5Body(ctx, p, lw, d);
    us5Local(ctx, p, () => {
      us5Poly(ctx, N.side); ctx.fillStyle = skinFill(ctx, -0.5, 0.5); ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.fill(); ctx.strokeStyle = US5_INK; ctx.lineWidth = lw; ctx.stroke();
      ctx.strokeStyle = US5_LINE; ctx.beginPath(); ctx.moveTo(-0.45, 0.9); ctx.lineTo(0.45, 0.9); ctx.stroke();
    });
    us5Outline(ctx, p, lw);
  },
  eng35(ctx, p, lw, d) {
    const N = US5_NOZ35;
    us5Body(ctx, p, lw, d);
    us5Local(ctx, p, () => { // the round nozzle, its trailing edge in teeth
      us5Poly(ctx, [[-N.r0, N.y0], [N.r0, N.y0], [N.r1, N.y1 + 0.12], [-N.r1, N.y1 + 0.12]]); ctx.fillStyle = bodyGrad(ctx, -N.r0, N.r0, () => (PartPaint.flat ? '#4a4f56' : tintGradient0(ctx, -N.r0, N.r0, '#4a4f56'))); ctx.fill();
      ctx.strokeStyle = US5_INK; ctx.lineWidth = lw; ctx.stroke();
      ctx.fillStyle = '#3d4248'; ctx.beginPath();
      const n = 7;
      ctx.moveTo(-N.r1, N.y1 + 0.12);
      for (let i = 0; i < n; i++) { const x = -N.r1 + (2 * N.r1 * i) / n; ctx.lineTo(x + N.r1 / n, N.y1); ctx.lineTo(x + (2 * N.r1) / n, N.y1 + 0.12); }
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = US5_LINE;
      for (const yy of [-0.3, -0.75]) { const k = (N.y0 - yy) / (N.y0 - N.y1), rr = N.r0 + (N.r1 - N.r0) * k; ctx.beginPath(); ctx.moveTo(-rr, yy); ctx.lineTo(rr, yy); ctx.stroke(); }
      if (p.firing > 0) { ctx.fillStyle = `rgba(255,150,80,${0.4 * p.firing})`; ctx.fillRect(-N.r1, N.y1, N.r1 * 2, 0.12); }
    });
    us5Outline(ctx, p, lw);
  },
  wing(ctx, p, lw, d) { // in its paint: a darker leading edge, and the flaperons (or the moving tail's hinge) as a seam
    const { x, y } = p, w = d.w, h = d.h, l = x - w / 2, r = x + w / 2, t = y + h / 2, b = y - h / 2;
    partPath(ctx, p); ctx.fillStyle = skinFill(ctx, l, r); ctx.fill();
    ctx.save(); partPath(ctx, p); ctx.clip();
    ctx.fillStyle = 'rgba(0,0,0,0.22)'; ctx.fillRect(l - 1, t - h * 0.06, w + 2, h * 0.06);
    ctx.strokeStyle = US5_LINE; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(l - 1, b + h * (d.wing.control ? 0.5 : 0.2)); ctx.lineTo(r + 1, b + h * (d.wing.control ? 0.5 : 0.2)); ctx.stroke();
    ctx.restore();
    us5Outline(ctx, p, lw);
  },
  fin(ctx, p, lw, d) { // a canted fin from the side, with its rudder
    const P = us5FinPoly(d, p.flip);
    us5Local(ctx, p, () => {
      us5Poly(ctx, P); ctx.fillStyle = skinFill(ctx, -d.w / 2, d.w / 2); ctx.fill();
      if (!PartPaint.flat) { ctx.fillStyle = 'rgba(0,0,0,0.1)'; ctx.fill(); }
      const k = 0.3, a = [P[3][0] + (P[0][0] - P[3][0]) * 0.1, P[3][1] + d.h * k * 0.95], c = [P[2][0], P[2][1] + d.tipC * k];
      ctx.strokeStyle = US5_LINE; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(c[0] - (c[0] - a[0]) * 0.06, c[1]); ctx.stroke();
      us5Poly(ctx, P); ctx.strokeStyle = US5_INK; ctx.stroke();
    });
  },
  gun(ctx, p, lw, d) { // a low fairing with the gun's port at the front; firing, the door on top lifts and the barrels show
    const P = us5GunPoly(d, p.flip), b = p.flip ? 1 : -1, k = clamp(p.deployed || 0, 0, 1), t = d.h / 2, base = b * d.w / 2, H = d.w * 0.55;
    us5Local(ctx, p, () => {
      us5Poly(ctx, P); ctx.fillStyle = skinFill(ctx, -d.w / 2, d.w / 2); ctx.fill(); ctx.strokeStyle = US5_INK; ctx.lineWidth = lw; ctx.stroke();
      const xa = base - b * H * 0.7, xb = base - b * H * 0.15;
      ctx.fillStyle = '#121519'; ctx.fillRect(Math.min(xa, xb), t - 0.28, Math.abs(xb - xa), 0.26); // the port
      if (k > 0) { ctx.fillStyle = '#4a5058'; ctx.fillRect(Math.min(xa, xb) + 0.02, t - 0.26, Math.abs(xb - xa) - 0.04, 0.05); }
      ctx.save(); ctx.translate(base - b * (H + 0.01), t - 0.42); ctx.rotate(b * k);
      ctx.strokeStyle = k > 0 ? US5_INK : US5_LINE; ctx.lineWidth = lw * (k > 0 ? 2 : 1); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, 0.42); ctx.stroke();
      ctx.restore();
    });
  },
  gear(ctx, p, lw, d) { // a tall leg down to one wheel, a door beside it; folded away, nothing shows
    if (p.retracted) return;
    const g = wheelGeom(p), s = p.flip ? -1 : 1, i = p.x - s * d.w / 2;
    ctx.fillStyle = PAL.steelLight; ctx.fillRect(Math.min(i, g.x), g.y - 0.07, Math.abs(g.x - i), 0.14);
    ctx.fillStyle = PAL.steelDark; ctx.fillRect(Math.min(i, i + s * 0.35), g.y - 0.11, 0.35, 0.22);
    ctx.fillStyle = '#4f555c'; ctx.fillRect(Math.min(i, i + s * d.w * 0.6), g.y + 0.16, d.w * 0.6, 0.05); // the gear door, edge-on
    ctx.beginPath(); ctx.arc(g.x, g.y, g.r, 0, TAU); ctx.fillStyle = '#20242a'; ctx.fill(); ctx.strokeStyle = US5_INK; ctx.lineWidth = lw; ctx.stroke();
    ctx.beginPath(); ctx.arc(g.x, g.y, g.r * 0.58, 0, TAU); ctx.fillStyle = PAL.steelLight; ctx.fill();
    ctx.strokeStyle = PAL.steelDark; ctx.lineWidth = g.r * 0.12; ctx.beginPath();
    for (let k = 0; k < 5; k++) { const a = (p.spin || 0) + (k * TAU) / 5; ctx.moveTo(g.x, g.y); ctx.lineTo(g.x + Math.cos(a) * g.r * 0.55, g.y + Math.sin(a) * g.r * 0.55); }
    ctx.stroke(); ctx.lineWidth = lw;
  },
};

// ===========================================================================
// Russian look-alike jets (the MyG and Sugoi parts): camouflage paint, lofted hulls and their 2D art.

// Camouflage (a skin with `camo`: { k: 'blotch' | 'splinter' | 'digital', c: [colours over the base], seed, n: patches of the
// first colour (two fewer of each next one), r: their size, px: a digital pattern's pixel in metres }): a
// seamless pattern in metres (16 m to a tile; 16 px to the metre on screen, 32 in 3D textures), the same on every part, so in the side view the
// patches run on across the joins. The 3D wings take the same canvas as a texture. Without a page (tests) it is the
// base colour.
const CAMO_M = 16, CAMO_PX = 16, CAMO = new Map(); // (the screen's resolution: a fine tile costs the 2D blueprint dear)
function camoCanvas(s, ppm = CAMO_PX) {
  if (!s || !s.camo || typeof document === 'undefined') return null;
  const key = s.name + '|' + ppm;
  let cv = CAMO.get(key);
  if (cv) return cv;
  cv = document.createElement('canvas');
  cv.width = cv.height = CAMO_M * ppm;
  const ctx = cv.getContext('2d'), C = s.camo, T = CAMO_M * ppm;
  let seed = (C.seed || 7) >>> 0;
  const rnd = () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  // pixel art: the digital pattern is drawn on a coarse grid (a quarter metre a pixel), then blown up unsmoothed
  const px = C.k === 'digital' ? Math.max(1, Math.round((C.px || 0.25) * ppm)) : 1, g = px > 1 ? document.createElement('canvas') : cv, c = px > 1 ? g.getContext('2d') : ctx, S = T / px;
  if (px > 1) g.width = g.height = S;
  c.fillStyle = s.base; c.fillRect(0, 0, S, S);
  const shape = (pts, smooth) => { // a closed patch, drawn nine times over so it wraps round the tile's edges
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
      c.beginPath();
      if (smooth) {
        const n = pts.length, mx = (i) => (pts[i % n][0] + pts[(i + 1) % n][0]) / 2 + ox, my = (i) => (pts[i % n][1] + pts[(i + 1) % n][1]) / 2 + oy;
        c.moveTo(mx(0), my(0));
        for (let i = 1; i <= n; i++) c.quadraticCurveTo(pts[i % n][0] + ox, pts[i % n][1] + oy, mx(i), my(i));
      } else pts.forEach(([x, y], i) => (i ? c.lineTo(x + ox, y + oy) : c.moveTo(x + ox, y + oy)));
      c.closePath(); c.fill();
    }
  };
  C.c.forEach((col, k) => {
    c.fillStyle = col;
    const n = (C.n || (C.k === 'blotch' ? 9 : 12)) - k * (C.k === 'blotch' ? 2 : 3);
    for (let i = 0; i < n; i++) {
      const cx = rnd() * S, cy = rnd() * S, R = ((C.k === 'blotch' ? 1.4 + rnd() * 2.2 : 1.2 + rnd() * 2.4) * (C.r || 1) * ppm) / px, a0 = rnd() * TAU, stretch = 1.3 + rnd() * 1.4;
      const m = C.k === 'blotch' ? 8 : 4 + Math.floor(rnd() * 3), pts = [];
      for (let j = 0; j < m; j++) {
        const a = (j / m) * TAU + (rnd() - 0.5) * 0.6, rr = R * (0.55 + rnd() * 0.65);
        const u = Math.cos(a) * rr * stretch, v = Math.sin(a) * rr; // long patches, laid at a slant
        pts.push([cx + u * Math.cos(a0) - v * Math.sin(a0), cy + u * Math.sin(a0) + v * Math.cos(a0)]);
      }
      shape(pts, C.k === 'blotch');
    }
  });
  if (px > 1) { ctx.imageSmoothingEnabled = false; ctx.drawImage(g, 0, 0, T, T); }
  CAMO.set(key, cv);
  return cv;
}
function camoFill(ctx, s) {
  const ppm = PartPaint.flat ? 32 : CAMO_PX, cv = camoCanvas(s, ppm), pat = cv && ctx.createPattern ? ctx.createPattern(cv, 'repeat') : null;
  if (!pat) return s.base;
  const o = PartPaint.camoAt || [0, 0];
  if (pat.setTransform && typeof DOMMatrix !== 'undefined') pat.setTransform(new DOMMatrix([1 / ppm, 0, 0, 1 / ppm, -o[0], -o[1]])); // pixels to metres, from the blueprint's origin
  return pat;
}

// A lofted hull: cross-sections along the part. def.loft (and def.glass, its canopies) are lists of
//   { s: [[y, top, bot, hw, mid, nt, nb], ...], n, nb, z, chine, mat }
// y: metres up the part from its tail end (0) to its nose (h); top, bot: the section's top and bottom (x, metres
// from the part's centre; -x is up on a plane); hw: its half-width across; mid: the height of its widest line
// (default halfway); nt, nb: how its upper and lower halves round off (superellipse exponents: 2 round, more is
// boxier, less comes to a ridge), default n and nb. Two rows at the same y make a step; between rows the values
// follow a smooth curve that never overshoots. z: the section's centre across; chine: a crease along the widest
// line; mat: its 3D material. A canopy shows above its widest line only. parts3d.js lofts the same sections.
function ruMono(xs, vs) {
  const n = xs.length;
  if (n < 2) return () => vs[0];
  const dl = [], m = [];
  for (let i = 0; i < n - 1; i++) dl.push((vs[i + 1] - vs[i]) / (xs[i + 1] - xs[i]));
  m[0] = dl[0]; m[n - 1] = dl[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = dl[i - 1] * dl[i] <= 0 ? 0 : (dl[i - 1] + dl[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (dl[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
    const a = m[i] / dl[i], b = m[i + 1] / dl[i], q = a * a + b * b;
    if (q > 9) { const k = 3 / Math.sqrt(q); m[i] = k * a * dl[i]; m[i + 1] = k * b * dl[i]; }
  }
  return (x) => {
    let i = 0;
    while (i < n - 2 && x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i], t = clamp((x - xs[i]) / h, 0, 1), t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * vs[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * vs[i + 1] + (t3 - t2) * h * m[i + 1];
  };
}
// Loft rows written in the aircraft's own frame (y from its tail, x down from its datum), moved to the part's: x from
// the part's centre xc, y from its tail end y0.
function ruG(xc, y0, ...lofts) {
  return lofts.map((L) => Object.assign({}, L, { s: L.s.map((r) => r.map((v, i) => (v == null ? undefined : i === 0 ? +(v - y0).toFixed(4) : i <= 2 || i === 4 ? +(v - xc).toFixed(4) : v))) }));
}
// The sections, sampled densely along the part (y now from the part's centre); cached per part type.
const RU_SAMPLED = new WeakMap();
function ruSample(L, h) {
  const n0 = L.n || 2, nb0 = L.nb || n0, runs = [];
  let run = [];
  for (const r of L.s) { if (run.length && Math.abs(r[0] - run[run.length - 1][0]) < 1e-6) { runs.push(run); run = []; } run.push(r); }
  runs.push(run);
  const step = clamp(h / 40, 0.05, 0.3), st = [];
  runs.forEach((R, j) => {
    const ys = R.map((r) => r[0]), col = (i, f) => ruMono(ys, R.map((r) => (r[i] != null ? r[i] : f(r))));
    const top = col(1), bot = col(2), hw = col(3), mid = col(4, (r) => (r[1] + r[2]) / 2), nt = col(5, () => n0), nb = col(6, () => nb0), at = [];
    for (let i = 0; i < ys.length; i++) {
      at.push(ys[i]);
      if (i + 1 < ys.length) { const k = Math.ceil((ys[i + 1] - ys[i]) / step - 1e-9); for (let q = 1; q < k; q++) at.push(ys[i] + ((ys[i + 1] - ys[i]) * q) / k); }
    }
    at.forEach((y, i) => st.push({ y: y - h / 2, top: top(y), bot: bot(y), hw: Math.max(0, hw(y)), mid: mid(y), nt: Math.max(0.6, nt(y)), nb: Math.max(0.6, nb(y)), step: j > 0 && i === 0 }));
  });
  return Object.assign({}, L, { st });
}
function ruLofts(d) {
  let o = RU_SAMPLED.get(d);
  if (!o) RU_SAMPLED.set(d, (o = { hull: (d.loft || []).map((L) => ruSample(L, d.h)), glass: (d.glass || []).map((L) => ruSample(L, d.h)) }));
  return o;
}
// A section's outline at angle a (0: the +z side, π/2: its top, π: -z, 3π/2: its bottom), as [x, z].
function ruPt(s, a, zc) {
  const c = Math.cos(a), sn = Math.sin(a), up = sn >= 0, e = 2 / (up ? s.nt : s.nb);
  return [up ? s.mid - (s.mid - s.top) * Math.pow(Math.abs(sn), e) : s.mid + (s.bot - s.mid) * Math.pow(Math.abs(sn), e), (zc || 0) + s.hw * Math.sign(c) * Math.pow(Math.abs(c), e)];
}
// The section of hull loft k at y (from the part's tail end), interpolated.
function ruAt(d, y, k = 0) {
  const st = ruLofts(d).hull[k].st, yy = y - d.h / 2;
  if (yy <= st[0].y) return st[0];
  for (let i = 1; i < st.length; i++) if (st[i].y >= yy) {
    const a = st[i - 1], b = st[i], t = b.y > a.y ? (yy - a.y) / (b.y - a.y) : 1, L = (k2) => lerp(a[k2], b[k2], t);
    return { y: yy, top: L('top'), bot: L('bot'), hw: L('hw'), mid: L('mid'), nt: L('nt'), nb: L('nb') };
  }
  return st[st.length - 1];
}
// A fin's side view: root chord on the inner edge (from rte up to the top), tip chord on the outer (tte to tle).
function ruFinPath(ctx, p) {
  const d = p.def, F = d.ruFin, s = p.flip ? -1 : 1, b = p.y - d.h / 2, h = d.h, inn = p.x - (s * d.w) / 2, out = p.x + (s * d.w) / 2;
  ctx.moveTo(inn, b + h); ctx.lineTo(out, b + h * F.tle); ctx.lineTo(out, b + h * F.tte); ctx.lineTo(inn, b + h * F.rte); ctx.closePath();
}
// The side view of the hull (each loft's top edge from the tail to the nose and its bottom edge back), or the fin.
function ruPath(ctx, p) {
  const d = p.def;
  if (d.ruFin) { ruFinPath(ctx, p); return; }
  for (const L of ruLofts(d).hull) {
    const st = L.st;
    st.forEach((s, i) => (i ? ctx.lineTo(p.x + s.top, p.y + s.y) : ctx.moveTo(p.x + s.top, p.y + s.y)));
    for (let i = st.length - 1; i >= 0; i--) ctx.lineTo(p.x + st[i].bot, p.y + st[i].y);
    ctx.closePath();
  }
}
const RU_INK = 'rgba(8,11,16,0.9)', RU_PANEL = 'rgba(24,30,38,0.38)';
// The 2D art: the hull in its paint, a paler belly, then the part's own details (RU_ART) and its canopy.
function ruDraw(ctx, p, lw) {
  const d = p.def, A = RU_ART[d.ru] || {}, w = d.w, h = d.h, x = p.x, b = p.y - h / 2, l = x - w / 2, r = x + w / 2;
  const G = { p, d, x, b, l, r, w, h, lw, X: (v) => x + v, Y: (v) => b + v, at: (y, k) => ruAt(d, y, k), s: p.flip ? -1 : 1 };
  ctx.beginPath(); ruPath(ctx, p);
  ctx.fillStyle = A.fill ? A.fill(ctx, G) : hullGradient(ctx, l, r); ctx.fill();
  ctx.save(); ctx.clip();
  if (!d.ruFin && A.belly !== false) { // the underside a shade paler (on paint: of the paint; low-visibility paint stays even)
    const S = PartPaint.skin;
    ctx.fillStyle = S ? shade(S.base, S.camo ? 0.22 : S.accent === null ? 0.06 : 0.25) : '#ccd2d8';
    for (const L of ruLofts(d).hull) {
      ctx.beginPath();
      L.st.forEach((s, i) => { const yy = p.y + s.y, xx = x + s.bot - (s.bot - s.top) * 0.14; if (i) ctx.lineTo(xx, yy); else ctx.moveTo(xx, yy); });
      for (let i = L.st.length - 1; i >= 0; i--) ctx.lineTo(x + L.st[i].bot + 0.5, p.y + L.st[i].y);
      ctx.closePath(); ctx.fill();
    }
  }
  if (A.body) { ctx.lineWidth = lw; ctx.strokeStyle = RU_PANEL; A.body(ctx, G); }
  ctx.restore();
  ctx.strokeStyle = RU_INK; ctx.lineWidth = lw;
  ctx.beginPath(); ruPath(ctx, p); ctx.stroke();
  for (const L of ruLofts(d).glass) { // the canopy above its sill, with a glint and its frames
    const st = L.st;
    ctx.beginPath();
    st.forEach((s, i) => (i ? ctx.lineTo(x + s.top, p.y + s.y) : ctx.moveTo(x + s.top, p.y + s.y)));
    for (let i = st.length - 1; i >= 0; i--) ctx.lineTo(x + st[i].mid, p.y + st[i].y);
    ctx.closePath();
    ctx.fillStyle = L.gold ? '#c9a24a' : PAL.glass; ctx.fill(); ctx.stroke();
    const k = Math.floor(st.length * 0.62), s = st[k];
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.beginPath(); ctx.ellipse(x + s.top + (s.mid - s.top) * 0.35, p.y + s.y, (s.mid - s.top) * 0.16, (st[st.length - 1].y - st[0].y) * 0.16, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(40,48,58,0.85)'; ctx.lineWidth = lw * 1.4;
    for (const f of L.frames || []) { const q = st[Math.round(f * (st.length - 1))]; ctx.beginPath(); ctx.moveTo(x + q.mid, p.y + q.y); ctx.lineTo(x + q.top, p.y + q.y); ctx.stroke(); }
    ctx.strokeStyle = RU_INK; ctx.lineWidth = lw;
  }
  if (A.over) A.over(ctx, G);
}
// Details: a panel line across the hull at y (from the tail end), part of the way from the top (k0) to the bottom (k1);
// a line along it, k of the way down from the top; a red star with a white rim.
function ruCross(ctx, G, y, k0 = 0, k1 = 1) {
  const s = G.at(y), t = s.top + (s.bot - s.top) * k0, u = s.top + (s.bot - s.top) * k1;
  ctx.beginPath(); ctx.moveTo(G.X(t), G.Y(y)); ctx.lineTo(G.X(u), G.Y(y)); ctx.stroke();
}
function ruAlong(ctx, G, y0, y1, k) {
  ctx.beginPath();
  for (let i = 0; i <= 12; i++) { const y = lerp(y0, y1, i / 12), s = G.at(y), xx = G.X(s.top + (s.bot - s.top) * k); if (i) ctx.lineTo(xx, G.Y(y)); else ctx.moveTo(xx, G.Y(y)); }
  ctx.stroke();
}
function ruStar(ctx, cx, cy, R, lw) {
  if (PartPaint.skin && PartPaint.skin.accent === null && !PartPaint.skin.camo) return; // (low-visibility paint: no markings)
  const pts = (rr) => { ctx.beginPath(); for (let i = 0; i < 10; i++) { const a = Math.PI / 2 + (i * Math.PI) / 5, q = i % 2 ? rr * 0.4 : rr; ctx.lineTo(cx + Math.cos(a) * q, cy + Math.sin(a) * q); } ctx.closePath(); };
  pts(R * 1.3); ctx.fillStyle = '#f2f4f6'; ctx.fill();
  pts(R); ctx.fillStyle = '#c8322b'; ctx.fill();
  ctx.lineWidth = lw; ctx.strokeStyle = 'rgba(90,20,18,0.8)'; ctx.stroke();
}
// A darker tone of the paint (radomes, antennas, dielectric panels).
const ruDark = (hex, k) => (PartPaint.skin ? shade(PartPaint.skin.base, k) : hex);

const RU_ART = {
  // a nose: the radome from ruRadome (metres up the part) to the tip, panel lines, the nose-gear doors and an
  // angle-of-attack vane
  nose: {
    body(ctx, G) {
      const R0 = G.d.ruRadome, chine = G.d.loft[0].chine;
      ctx.fillStyle = ruDark('#b3bcc5', -0.16); ctx.fillRect(G.l - 1, G.Y(R0), G.w + 2, G.h - R0 + 1);
      ctx.fillStyle = '#4b535c'; ctx.fillRect(G.l - 1, G.Y(G.h - 0.2), G.w + 2, 1); // the pitot tip
      ruCross(ctx, G, R0); ruCross(ctx, G, R0 - 2.2, 0, 0.45); ruCross(ctx, G, 0.6);
      ruAlong(ctx, G, 0.6, R0, chine ? 0.5 : 0.45);
      if (chine) { ctx.strokeStyle = 'rgba(24,30,38,0.55)'; ruMid(ctx, G, 0, G.h); } // the chine
      const g = G.at(1.4); ctx.strokeStyle = RU_PANEL; ctx.strokeRect(G.X(g.bot - 0.3), G.Y(0.9), 0.28, 1.3); // nose-gear doors
      ctx.fillStyle = '#3f474f'; ctx.fillRect(G.X(G.at(R0 - 1.2).mid - 0.05), G.Y(R0 - 1.3), 0.12, 0.22); // the angle-of-attack vane
    },
  },
  // the MyG-21's nose: the intake ring round the shock cone (a radome), the long pitot boom over it
  nose21: {
    body(ctx, G) {
      const C = G.d.ruCone;
      ctx.fillStyle = ruDark('#59626b', -0.38); ctx.fillRect(G.l - 1, G.Y(C), G.w + 2, G.h - C + 1); // the cone
      for (const y of [0.5, 2.6, C - 1.1]) ruCross(ctx, G, y);
      ruAlong(ctx, G, 0.3, C - 0.1, 0.45);
      ctx.fillStyle = ruDark('#9aa3ac', -0.22); ctx.fillRect(G.X(G.at(C - 1.6).top + 0.1), G.Y(C - 1.9), 0.18, 0.6); // a dielectric panel
    },
    over(ctx, G) {
      const lip = G.d.ruLip, s = G.at(lip - 0.02);
      ctx.fillStyle = '#15181c'; ctx.fillRect(G.X(s.top + 0.04), G.Y(lip - 0.05), s.bot - s.top - 0.08, 0.07); // the intake's mouth
      ctx.strokeStyle = '#3f474f'; ctx.lineWidth = Math.max(G.lw * 2, 0.05); // the pitot boom
      ctx.beginPath(); ctx.moveTo(G.X(s.top + 0.12), G.Y(lip - 0.3)); ctx.lineTo(G.X(s.top + 0.12), G.Y(G.h + 1.1)); ctx.stroke();
      ctx.lineWidth = G.lw; ctx.strokeStyle = RU_INK;
    },
  },
  // a centre fuselage: frames (ruLines, metres up the part), a seam along it, an airbrake on the spine (ruBrake)
  body: {
    body(ctx, G) {
      for (const y of G.d.ruLines || []) ruCross(ctx, G, y);
      ruAlong(ctx, G, 0.4, G.h - 0.3, G.d.loft[0].chine ? 0.55 : 0.3);
      if (G.d.loft[0].chine) { ctx.strokeStyle = 'rgba(24,30,38,0.55)'; ruMid(ctx, G, 0, G.h); }
      const B = G.d.ruBrake;
      if (B) { const s = G.at((B[0] + B[1]) / 2); ctx.strokeStyle = RU_PANEL; ctx.strokeRect(G.X(s.top + 0.02), G.Y(B[0]), 0.2, B[1] - B[0]); }
    },
  },
  // engine nacelles: frames, a seam, the intake's dark mouth on its raked face (ruIntake: from, to, and 'bot' when the
  // face is on the underside) and the ramp-bleed louvres behind it
  nacelle: {
    body(ctx, G) {
      const I = G.d.ruIntake;
      for (const k of [0.12, 0.36, 0.62, 0.84]) ruCross(ctx, G, I[0] * k);
      ruAlong(ctx, G, 0, I[0] - 0.2, 0.5);
      ctx.fillStyle = ruDark('#9aa3ac', -0.2);
      for (let i = 0; i < 4; i++) { const y = I[0] - 1.6 + i * 0.22, s = G.at(y); ctx.fillRect(G.X(I[2] === 'bot' ? s.bot - 0.42 : s.top + 0.12), G.Y(y), 0.3, 0.1); }
    },
    over(ctx, G) {
      const I = G.d.ruIntake, bot = I[2] === 'bot', a = G.at(I[0] + 0.02), c = G.at(I[1] - 0.04);
      ctx.strokeStyle = '#15181c'; ctx.lineWidth = Math.max(G.lw * 3, 0.07);
      ctx.beginPath(); ctx.moveTo(G.X(bot ? a.bot - 0.05 : a.top + 0.05), G.Y(I[0] + 0.02)); ctx.lineTo(G.X(bot ? c.bot - 0.02 : c.top + 0.02), G.Y(I[1] - 0.04)); ctx.stroke();
      ctx.lineWidth = G.lw; ctx.strokeStyle = RU_INK;
    },
  },
  // a tail stinger or boom: frames and a dark aerial at the tip
  tail: {
    body(ctx, G) {
      ruCross(ctx, G, G.h * 0.25); ruCross(ctx, G, G.h * 0.62);
      if (G.d.loft[0].chine) { ctx.strokeStyle = 'rgba(24,30,38,0.55)'; ruMid(ctx, G, 0, G.h); }
      ctx.fillStyle = '#4b535c'; ctx.fillRect(G.l - 1, G.Y(-1), G.w + 2, 1 + Math.min(0.3, G.h * 0.06));
    },
  },
  // an engine's aft casing (bare titanium, or painted like the fuselage: ruJet.paint) and its nozzle petals
  jet: {
    belly: false,
    fill: (ctx, G) => (G.d.ruJet.paint ? hullGradient(ctx, G.l, G.r) : bodyGrad(ctx, G.l, G.r, () => (PartPaint.flat ? '#8a8378' : tintGradient0(ctx, G.l, G.r, '#8a8378')))),
    body(ctx, G) {
      const y1 = G.d.ruJet.petal; // petals from the tail end up to y1
      ctx.fillStyle = PartPaint.flat ? '#3a3e44' : metalGradient(ctx, G.l, G.r); ctx.fillRect(G.l - 1, G.Y(-1), G.w + 2, y1 + 1);
      ctx.fillStyle = 'rgba(160,110,60,0.35)'; ctx.fillRect(G.l - 1, G.Y(y1), G.w + 2, Math.min(0.6, (G.h - y1) * 0.45)); // heat tint
      ctx.strokeStyle = 'rgba(12,14,18,0.6)';
      for (let i = 1; i < 7; i++) { const k = i / 7, s0 = G.at(0.02), s1 = G.at(y1 - 0.02); ctx.beginPath(); ctx.moveTo(G.X(lerp(s0.top, s0.bot, k)), G.Y(0)); ctx.lineTo(G.X(lerp(s1.top, s1.bot, k)), G.Y(y1)); ctx.stroke(); }
      ctx.strokeStyle = RU_PANEL; ruCross(ctx, G, y1); ruCross(ctx, G, (y1 + G.h) / 2);
      if (G.p.firing > 0) { ctx.fillStyle = `rgba(255,150,80,${0.45 * G.p.firing})`; ctx.fillRect(G.l - 1, G.Y(-1), G.w + 2, 1.12); }
    },
  },
  // a fin: the rudder's hinge (none on an all-moving fin), a red star and a dark tip
  fin: {
    body(ctx, G) {
      const F = G.d.ruFin, s = G.s, inn = G.x - (s * G.w) / 2, out = G.x + (s * G.w) / 2, b = G.b, h = G.h;
      if (!F.all) { ctx.beginPath(); ctx.moveTo(lerp(inn, out, 0.08), b + h * (F.rte + 0.1)); ctx.lineTo(lerp(inn, out, 0.92), b + h * (F.tte + 0.08)); ctx.stroke(); }
      ctx.fillStyle = '#3f474f'; ctx.fillRect(Math.min(out, out - s * 0.18), b, 0.18, h);
      if (F.star) ruStar(ctx, lerp(inn, out, 0.48), b + h * lerp((F.rte + F.tte) / 2, (1 + F.tle) / 2, 0.5), Math.min(G.w, h) * F.star, G.lw);
    },
  },
  // the sensor ball's fairing; the ball itself is drawn over it
  irst: {
    body(ctx, G) { ruCross(ctx, G, G.h * 0.3); },
    over(ctx, G) {
      const B = G.d.ruBall, cx = G.X(B[0]), cy = G.Y(B[1]);
      ctx.beginPath(); ctx.arc(cx, cy, B[2], 0, TAU); ctx.fillStyle = PartPaint.flat ? '#b48a3c' : '#c79a46'; ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.arc(cx - B[2] * 0.3, cy + B[2] * 0.25, B[2] * 0.3, 0, TAU); ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.fill();
    },
  },
  // the internal weapons bay: two doors along the belly, and the missiles still inside
  bay: {
    body(ctx, G) {
      ctx.strokeStyle = 'rgba(20,24,28,0.75)'; ctx.lineWidth = G.lw * 1.2;
      const a = G.at(G.h / 2);
      ctx.strokeRect(G.X(a.bot - 0.14), G.Y(0.7), 0.12, G.h - 1.4);
      ctx.beginPath(); ctx.moveTo(G.X(a.bot - 0.14), G.Y(G.h / 2)); ctx.lineTo(G.X(a.bot - 0.02), G.Y(G.h / 2)); ctx.stroke();
      ctx.fillStyle = '#d23a2f';
      for (let i = 0; i < (G.p.ammo == null ? G.d.weapon.ammo : G.p.ammo); i++) ctx.fillRect(G.X(a.top + 0.06), G.Y(1 + i * 0.5), 0.1, 0.32); // missiles left
    },
  },
};
// A line along the widest part of the hull (a chine), from y0 to y1.
function ruMid(ctx, G, y0, y1) {
  ctx.beginPath();
  for (let i = 0; i <= 16; i++) { const y = lerp(y0, y1, i / 16), s = G.at(y); if (i) ctx.lineTo(G.X(s.mid), G.Y(y)); else ctx.moveTo(G.X(s.mid), G.Y(y)); }
  ctx.stroke();
}

// ===========================================================================
// US 3rd- and 4th-generation look-alikes (FS-4, FS-16, FS-15): lofted bodies (shape 'us4body') and camouflage.
//
// def.body describes the body in the part's own coordinates (about its centre; x is down, y towards the nose):
//   tubes: [{ st, z, kind, front, back, rake, hide }]: surfaces lofted through stations st = [[y, xt, xw, xb, hw, nt, nb], ...]
//     in rising y. xt: the top (negative is up), xb: the bottom, xw: the waist, where it is widest (hw either side); nt and
//     nb: how square the upper and lower halves are (2 round, 4 boxy; nb defaults to nt). Two stations at the same y make a
//     step. In between it is a smooth monotone curve, so a few stations draw a smooth body. z: copies across (default [0]);
//     kind: 'hull' (painted, default) or 'glass'; front/back: 'cap' (default), 'open' or 'intake' (a dark mouth); rake: how
//     far the lower lip of the front end sits behind the upper one (negative: ahead of it); hide: no outline in 2D.
//   noz: [{ x, y0, y1, r0, r1, z }]: nozzles from the base (y0, radius r0) to the exit (y1, r1); the first one is where
//     the flame comes out (nozzleOf), at each z. plates: [[x0, x1, y0, y1, z, t]] splitter plates; seats: [[x, y]] pilots;
//     frames: [y, ...] canopy bows; probe: [x, y0, y1, r] a pitot boom; colour: the unpainted body colour;
//     deco: ['line', x0, y0, x1, y1] panel lines, ['tone', y0, k or '#colour'] a radome from y0 forwards, ['port', x, y, w, h].
// The 2D art below and the 3D loft (parts3d.js) are both made from it, so the two views agree.

// Monotone cubic through (X, V), rising X: no overshoot, and a flat run stays flat.
function us4Pchip(X, V) {
  const n = X.length, d = [], m = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) d.push((V[i + 1] - V[i]) / (X[i + 1] - X[i]));
  if (n === 2) m[0] = m[1] = d[0];
  else if (n > 2) {
    for (let i = 1; i < n - 1; i++) {
      if (d[i - 1] * d[i] <= 0) continue;
      const h0 = X[i] - X[i - 1], h1 = X[i + 1] - X[i], w1 = 2 * h1 + h0, w2 = h1 + 2 * h0;
      m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]);
    }
    const end = (h0, h1, d0, d1) => {
      let s = ((2 * h0 + h1) * d0 - h0 * d1) / (h0 + h1);
      if (Math.sign(s) !== Math.sign(d0)) s = 0; else if (Math.sign(d0) !== Math.sign(d1) && Math.abs(s) > Math.abs(3 * d0)) s = 3 * d0;
      return s;
    };
    m[0] = end(X[1] - X[0], X[2] - X[1], d[0], d[1]);
    m[n - 1] = end(X[n - 1] - X[n - 2], X[n - 2] - X[n - 3], d[n - 2], d[n - 3]);
  }
  return (x) => {
    if (n === 1) return V[0];
    let i = 0;
    while (i < n - 2 && x > X[i + 1]) i++;
    const h = X[i + 1] - X[i], t = (x - X[i]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * V[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * V[i + 1] + (t3 - t2) * h * m[i + 1];
  };
}
// A tube's sections, every 0.2 m or closer and at every station: { y, xt, xw, xb, hw, nt, nb, run } (run: which smooth
// stretch it belongs to; a step starts a new one). Worked out once per tube.
function us4Rows(T) {
  if (T._rows) return T._rows;
  const st = T.st, rows = [], runs = [[st[0]]];
  for (let i = 1; i < st.length; i++) { if (st[i][0] - st[i - 1][0] < 1e-6) runs.push([]); runs[runs.length - 1].push(st[i]); }
  runs.forEach((S, run) => {
    const Y = S.map((s) => s[0]), F = [1, 2, 3, 4, 5, 6].map((k) => us4Pchip(Y, S.map((s) => (s[k] != null ? s[k] : s[5]))));
    const at = (y) => { const v = F.map((f) => f(y)); return { y, xt: v[0], xw: v[1], xb: v[2], hw: Math.max(0, v[3]), nt: Math.max(1.2, v[4]), nb: Math.max(1.2, v[5]), run }; };
    for (let j = 0; j < S.length - 1; j++) {
      const ya = Y[j], yb = Y[j + 1], m = Math.max(1, Math.ceil((yb - ya) / 0.2 - 1e-9));
      for (let q = 0; q < m; q++) rows.push(at(ya + ((yb - ya) * q) / m));
    }
    rows.push(at(Y[Y.length - 1]));
  });
  T._rows = rows;
  return rows;
}
// A point round a section, at angle a (0: the right side, z+; pi/2: the top), relative to the tube's own centre line.
function us4Pt(r, a) {
  const c = Math.cos(a), s = Math.sin(a), up = s >= 0, e = 2 / (up ? r.nt : r.nb);
  const z = r.hw * Math.sign(c) * Math.pow(Math.abs(c), e), k = Math.pow(Math.abs(s), e);
  return { x: up ? r.xw - (r.xw - r.xt) * k : r.xw + (r.xb - r.xw) * k, z };
}
// Where the lip of a raked mouth cuts a point at fraction f down the front section (0 the top, 1 the bottom).
function us4Lip(T, yf, f) { const k = T.rake || 0; return yf - (k > 0 ? k * f : -k * (1 - f)); }
// The tube's outline seen from the side (+z), at the part's (x, y), kept within its box across (a tube may reach into
// the part it hangs on; only its own box shows). A raked front end is cut on the slant.
function us4Outline(ctx, T, x, y, w) {
  const R = us4Rows(T), yf = R[R.length - 1].y, c = (v) => x + Math.max(-w / 2, Math.min(w / 2, v));
  ctx.moveTo(c(R[0].xt), y + R[0].y);
  for (const q of R) ctx.lineTo(c(q.xt), y + Math.min(q.y, us4Lip(T, yf, 0)));
  for (let i = R.length - 1; i >= 0; i--) ctx.lineTo(c(R[i].xb), y + Math.min(R[i].y, us4Lip(T, yf, 1)));
  ctx.closePath();
}
function us4Path(ctx, p) {
  for (const T of p.def.body.tubes) us4Outline(ctx, T, p.x, p.y, p.def.w);
}
// The body's own paint (or its skin): a light air-superiority grey with hull shading.
function us4Fill(ctx, p, l, r) { return tintGradient(ctx, l, r, p.def.body.colour || '#b9c1c9'); }
// One nozzle seen from the side: petals tapering to the exit, a dark rim, and a glow while it fires.
function us4Nozzle(ctx, p, N) {
  const x = p.x + (N.x || 0), y0 = p.y + N.y0, y1 = p.y + N.y1;
  ctx.beginPath(); ctx.moveTo(x - N.r0, y0); ctx.lineTo(x + N.r0, y0); ctx.lineTo(x + N.r1, y1); ctx.lineTo(x - N.r1, y1); ctx.closePath();
  ctx.fillStyle = metalGradient(ctx, x - N.r0, x + N.r0); ctx.fill(); ctx.stroke();
  ctx.strokeStyle = 'rgba(20,24,30,0.55)';
  ctx.beginPath();
  for (let i = 1; i < 6; i++) { const k = i / 6 - 0.5; ctx.moveTo(x + 2 * k * N.r0, y0); ctx.lineTo(x + 2 * k * N.r1, y1); }
  ctx.stroke();
  ctx.strokeStyle = 'rgba(8,11,16,0.9)';
  ctx.fillStyle = '#15181c'; ctx.fillRect(x - N.r1, y1, 2 * N.r1, 0.07);
  if (p.firing > 0) { ctx.fillStyle = `rgba(255,150,80,${0.45 * p.firing})`; ctx.fillRect(x - N.r1, y1, 2 * N.r1, 0.12); }
}
// A radome or another patch of its own colour: a tone of the paint (k), or a colour of its own.
function us4Tone(B, k) { return typeof k === 'string' ? k : bodyTone(shade(B.colour || '#b9c1c9', k), k); }
function drawUS4(ctx, p, lw) {
  const d = p.def, B = d.body, x = p.x, y = p.y, w = d.w, h = d.h, l = x - w / 2, r = x + w / 2;
  const hulls = B.tubes.filter((T) => (T.kind || 'hull') === 'hull'), glass = B.tubes.filter((T) => T.kind === 'glass');
  ctx.save();
  for (const N of B.noz || []) us4Nozzle(ctx, p, N);
  for (const T of glass) { // the canopy (its lower half is hidden by the body): glass, a highlight, its bows and the pilots
    const R = us4Rows(T);
    let top = R[0];
    for (const q of R) if (q.xt < top.xt) top = q;
    ctx.beginPath(); us4Outline(ctx, T, x, y, w); ctx.fillStyle = PAL.glass; ctx.fill(); ctx.stroke();
    ctx.save(); ctx.clip();
    ctx.fillStyle = '#3a4048';
    for (const [sx, sy] of B.seats || []) { ctx.beginPath(); ctx.arc(x + sx, y + sy, 0.13, 0, TAU); ctx.fill(); }
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.beginPath(); ctx.ellipse(x + top.xt * 0.55 + top.xw * 0.45, y + top.y + 0.2, 0.07, Math.min(0.9, (R[R.length - 1].y - R[0].y) * 0.22), 0, 0, TAU); ctx.fill();
    ctx.lineWidth = lw * 1.6;
    ctx.beginPath(); for (const fy of B.frames || []) { ctx.moveTo(x + top.xt - 1, y + fy); ctx.lineTo(x + top.xb + 1, y + fy); }
    ctx.stroke();
    ctx.lineWidth = lw;
    ctx.restore();
  }
  ctx.beginPath(); for (const T of hulls) us4Outline(ctx, T, x, y, w);
  ctx.fillStyle = us4Fill(ctx, p, l, r); ctx.fill();
  ctx.save(); ctx.clip();
  for (const D of B.deco || []) {
    if (D[0] === 'tone') { ctx.fillStyle = us4Tone(B, D[2]); ctx.fillRect(l, y + D[1], w, h); }
    else if (D[0] === 'port') { ctx.fillStyle = '#1b1f24'; ctx.fillRect(x + D[1] - D[3] / 2, y + D[2] - D[4] / 2, D[3], D[4]); }
  }
  ctx.strokeStyle = 'rgba(20,26,34,0.32)'; ctx.lineWidth = lw * 0.8;
  ctx.beginPath(); for (const D of B.deco || []) if (D[0] === 'line') { ctx.moveTo(x + D[1], y + D[2]); ctx.lineTo(x + D[3], y + D[4]); }
  ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = 'rgba(8,11,16,0.9)'; ctx.lineWidth = lw;
  for (const T of hulls) if (!T.hide) { ctx.beginPath(); us4Outline(ctx, T, x, y, w); ctx.stroke(); }
  for (const T of hulls) if (T.front === 'intake') { // the mouth: a dark slot behind the lip
    const R = us4Rows(T), q = R[R.length - 1], yt = y + us4Lip(T, q.y, 0), yb = y + us4Lip(T, q.y, 1), k = 0.16;
    ctx.beginPath(); ctx.moveTo(x + q.xt, yt); ctx.lineTo(x + q.xb, yb); ctx.lineTo(x + q.xb - 0.06, yb - k); ctx.lineTo(x + q.xt + 0.06, yt - k); ctx.closePath();
    ctx.fillStyle = '#15181c'; ctx.fill();
  }
  for (const P of B.plates || []) { // splitter plates stand clear of the body, ahead of the mouth
    ctx.fillStyle = us4Tone(B, -0.08); ctx.fillRect(x + P[0], y + P[2], P[1] - P[0], P[3] - P[2]);
    ctx.strokeRect(x + P[0], y + P[2], P[1] - P[0], P[3] - P[2]);
  }
  if (B.probe) { const [px, y0, y1, pr] = B.probe; ctx.fillStyle = PAL.steelDark; ctx.fillRect(x + px - pr, y + y0, 2 * pr, y1 - y0); }
  ctx.restore();
}
// The body seen from above, for the right half of its 3D texture (x here runs across the part, along z): its paint.
// Like drawPart, the one other place that puts a skin on.
function drawPartTop(ctx, p) {
  const prev = PartPaint.skin;
  PartPaint.skin = p.skin && hasOwn(SKINS, p.skin) && skinnable(p.def) ? SKINS[p.skin] : null;
  try {
    const d = p.def, B = d.body, D = d.depth || d.w;
    ctx.fillStyle = us4Fill(ctx, p, -D / 2, D / 2); ctx.fillRect(-D / 2 - 0.1, -d.h / 2 - 0.1, D + 0.2, d.h + 0.2);
    for (const E of B.deco || []) if (E[0] === 'tone') { ctx.fillStyle = us4Tone(B, E[2]); ctx.fillRect(-D / 2 - 0.1, E[1], D + 0.2, d.h); }
  } finally { PartPaint.skin = prev; }
}

// ===========================================================================
// The ground update's armour (def.gv): hulls (thull), turrets (tturret, and the round tcast), turret rings (tring),
// tracks (ttrack), armoured wheels (twheel), guns (tgun), launchers (tlaunch), radars (tradar) and kit (tkit). Their
// outlines (gvPath), side-view art (gvDraw), the plan and end views a plated part's 3D texture adds (gvPlan, gvEnd), the
// builder's X-ray and armour views, and the layouts parts3d.js builds their models from (trackLayout, gunLayout,
// launchLayout, radarLayout), so the 2D and 3D pictures agree. Coordinates are the part's own, unturned (x across the
// side view, y along it, z across it); a tank's front is +x and its up +y, a gun or launcher fires along its own +y (it
// goes on at rot 3: barrel forward, base down). Nothing here reads p.flip.
const GV_BASE = '#646d50', GV_RUBBER = '#1c1f23', GV_GUN = '#30353a', GV_INK = 'rgba(8,11,16,0.9)'; // (GV_BASE: armour's own olive drab)
const gvBase = () => (PartPaint.skin ? PartPaint.skin.base : GV_BASE);
const gvTone = (k) => shade(gvBase(), k);
function gvTrace(ctx, P) { for (let i = 0; i < P.length; i++) { if (i) ctx.lineTo(P[i][0], P[i][1]); else ctx.moveTo(P[i][0], P[i][1]); } ctx.closePath(); }
function gvPoly(ctx, P) { ctx.beginPath(); gvTrace(ctx, P); }
function gvPts(d, x, y) { return (d.outline || BOX_OUTLINE).map(([fx, fy]) => [x + fx * d.w, y + fy * d.h]); }
// across a convex outline at height yy: [left, right]
function gvSpan(P, yy) {
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < P.length; i++) {
    const [x0, y0] = P[i], [x1, y1] = P[(i + 1) % P.length];
    if ((y0 <= yy) !== (y1 <= yy)) { const xx = x0 + ((yy - y0) * (x1 - x0)) / (y1 - y0); lo = Math.min(lo, xx); hi = Math.max(hi, xx); }
  }
  return lo <= hi ? [lo, hi] : [P[0][0], P[0][0]];
}
// Armour paint, lit from above in 2D; flat for a 3D texture. A camouflage (or a skin with a painter of its own) is laid on
// as it is, and gvShade lights it.
function gvFill(ctx, b, t, l, r) {
  const s = PartPaint.skin;
  if (s && (s.camo || s.paint)) return skinFill(ctx, l, r);
  const c = s ? s.base : GV_BASE;
  if (PartPaint.flat) return c;
  const g = ctx.createLinearGradient(0, b, 0, t);
  g.addColorStop(0, shade(c, -0.34)); g.addColorStop(0.55, shade(c, 0.02)); g.addColorStop(1, shade(c, 0.16));
  return g;
}
function gvShade(ctx, l, r, b, t) {
  const s = PartPaint.skin;
  if (PartPaint.flat || !s || !(s.camo || s.paint)) return;
  const g = ctx.createLinearGradient(0, b, 0, t);
  g.addColorStop(0, 'rgba(0,0,0,0.32)'); g.addColorStop(0.6, 'rgba(0,0,0,0.04)'); g.addColorStop(1, 'rgba(255,255,255,0.1)');
  ctx.fillStyle = g; ctx.fillRect(l, b, r - l, t - b);
}
// dust and mud low down (paint, so 3D textures keep it)
function gvGrime(ctx, l, r, b, t, k = 0.36, f = 0.55) {
  const g = ctx.createLinearGradient(0, b, 0, b + (t - b) * f);
  g.addColorStop(0, `rgba(78,62,40,${k})`); g.addColorStop(1, 'rgba(78,62,40,0)');
  ctx.fillStyle = g; ctx.fillRect(l, b, r - l, (t - b) * f);
}
function gvAlong(x0, y0, x1, y1, step, inset = 0) { // points every step along a line, its ends left out
  const L = Math.hypot(x1 - x0, y1 - y0), n = Math.max(1, Math.round((L - 2 * inset) / step)), out = [];
  for (let i = 0; i <= n; i++) { const k = (inset + ((L - 2 * inset) * i) / n) / (L || 1); out.push([x0 + (x1 - x0) * k, y0 + (y1 - y0) * k]); }
  return out;
}
function gvRivets(ctx, pts, rr) { // rivet and bolt heads: a dark dot, lit on top
  ctx.beginPath(); for (const [x, y] of pts) { ctx.moveTo(x + rr, y); ctx.arc(x, y, rr, 0, TAU); }
  ctx.fillStyle = 'rgba(18,22,14,0.5)'; ctx.fill();
  ctx.beginPath(); for (const [x, y] of pts) { ctx.moveTo(x + rr * 0.55, y + rr * 0.3); ctx.arc(x, y + rr * 0.3, rr * 0.55, 0, TAU); }
  ctx.fillStyle = 'rgba(255,255,232,0.26)'; ctx.fill();
}
// a plate joint: a dark line with a lit edge under it (welded: a bead)
function gvSeam(ctx, lw, pts, bead) {
  ctx.lineWidth = lw * (bead ? 1.1 : 0.75); ctx.strokeStyle = 'rgba(14,18,10,0.55)';
  ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,230,0.17)'; ctx.lineWidth = lw * 0.6;
  ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y - lw * 0.9) : ctx.moveTo(x, y - lw * 0.9))); ctx.stroke();
}
function gvBox(ctx, lw, x, y, w, h, k = -0.08) { // a stowage box or bin: a lid line and a latch
  ctx.fillStyle = gvTone(k); ctx.fillRect(x, y, w, h);
  ctx.lineWidth = lw * 0.7; ctx.strokeStyle = 'rgba(10,12,8,0.7)'; ctx.strokeRect(x, y, w, h);
  ctx.strokeStyle = 'rgba(255,255,230,0.2)'; ctx.beginPath(); ctx.moveTo(x, y + h * 0.82); ctx.lineTo(x + w, y + h * 0.82); ctx.stroke();
  ctx.fillStyle = 'rgba(20,22,18,0.75)'; ctx.fillRect(x + w / 2 - Math.min(0.04, w * 0.08), y + h * 0.55, Math.min(0.08, w * 0.16), h * 0.2);
}
function gvLamp(ctx, lw, x, y, r, face = 1) { // a headlight: its housing and the glass, facing +x (or -x)
  ctx.fillStyle = '#2d3238'; ctx.fillRect(x - r, y - r * 0.8, r * 2, r * 1.6);
  ctx.fillStyle = '#e9e2c4'; ctx.fillRect(face > 0 ? x + r * 0.55 : x - r, y - r * 0.6, r * 0.45, r * 1.2);
  ctx.lineWidth = lw * 0.6; ctx.strokeStyle = 'rgba(8,10,12,0.8)'; ctx.strokeRect(x - r, y - r * 0.8, r * 2, r * 1.6);
}
function gvHook(ctx, lw, x, y, r) { // a tow hook or shackle
  ctx.lineWidth = Math.max(lw, r * 0.45); ctx.strokeStyle = '#25292e';
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke();
}
function gvCable(ctx, lw, x0, x1, y) { // a tow cable along the side, its eyes at the ends
  ctx.lineWidth = Math.max(lw * 1.4, 0.035); ctx.strokeStyle = '#3a3c36';
  ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke();
  ctx.lineWidth = lw * 0.5; ctx.strokeStyle = 'rgba(200,200,180,0.35)'; ctx.setLineDash([0.03, 0.04]);
  ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke(); ctx.setLineDash([]);
  for (const xx of [x0, x1]) gvHook(ctx, lw, xx, y, 0.035);
}
function gvGrille(ctx, lw, x, y, w, h, n) { // louvres
  ctx.fillStyle = '#23272b'; ctx.fillRect(x, y, w, h);
  ctx.fillStyle = gvTone(-0.18);
  for (let i = 0; i < n; i++) ctx.fillRect(x + (w * (i + 0.2)) / n, y, (w * 0.5) / n, h);
  ctx.lineWidth = lw * 0.6; ctx.strokeStyle = 'rgba(10,12,8,0.75)'; ctx.strokeRect(x, y, w, h);
}
function gvSlit(ctx, lw, x, y, w, h) { // a vision slit or block: a dark slot under a lip
  ctx.fillStyle = gvTone(-0.25); ctx.fillRect(x - w * 0.12, y - h * 0.35, w * 1.24, h * 1.7);
  ctx.fillStyle = '#12161a'; ctx.fillRect(x, y, w, h);
  ctx.fillStyle = 'rgba(127,216,255,0.35)'; ctx.fillRect(x + w * 0.1, y + h * 0.25, w * 0.8, h * 0.3);
}
function gvPort(ctx, lw, x, y, r) { // a pistol or firing port: a plug in a ring
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fillStyle = gvTone(-0.2); ctx.fill();
  ctx.lineWidth = lw * 0.6; ctx.strokeStyle = 'rgba(10,12,8,0.7)'; ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y, r * 0.45, 0, TAU); ctx.fillStyle = '#1a1d20'; ctx.fill();
}
function gvDrum(ctx, lw, x, y, w, h) { // an external fuel drum lying along the side, round: lit along its top
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, gvTone(-0.38)); g.addColorStop(0.62, gvTone(0.04)); g.addColorStop(0.8, gvTone(0.12)); g.addColorStop(1, gvTone(-0.2));
  ctx.fillStyle = g; ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x, y, w, h, h * 0.18); else ctx.rect(x, y, w, h); ctx.fill();
  ctx.lineWidth = lw * 0.7; ctx.strokeStyle = 'rgba(10,12,8,0.7)'; ctx.stroke();
  ctx.strokeStyle = 'rgba(10,12,8,0.45)'; ctx.beginPath();
  for (const f of [0.22, 0.78]) { ctx.moveTo(x + w * f, y); ctx.lineTo(x + w * f, y + h); }
  ctx.stroke();
  ctx.fillStyle = '#2a2d2a'; ctx.fillRect(x + w * 0.42, y - h * 0.08, w * 0.16, h * 0.08); // its strap
}
function gvTool(ctx, lw, x0, x1, y) { // a shovel or crowbar clamped to the side
  ctx.lineWidth = Math.max(lw, 0.03); ctx.strokeStyle = '#5a4a36'; ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1 - (x1 - x0) * 0.22, y); ctx.stroke();
  ctx.fillStyle = '#3b4046'; ctx.fillRect(x1 - (x1 - x0) * 0.22, y - 0.06, (x1 - x0) * 0.22, 0.12);
  ctx.fillStyle = '#2a2d30'; for (const f of [0.18, 0.62]) ctx.fillRect(x0 + (x1 - x0) * f, y - 0.05, 0.04, 0.1);
}

// ---- hulls (thull): side plates, seams, rivets or welds, lights, hooks, tools and stowage, by style and type. The
// outline's points: bottom rear, bottom front, the nose (the lower plate's top), the glacis' top, the top rear.
function gvHull(ctx, p, lw) {
  const d = p.def, x = p.x, y = p.y, w = d.w, h = d.h, l = x - w / 2, r = x + w / 2, b = y - h / 2, t = y + h / 2, P = gvPts(d, x, y), st = d.style, ty = d.type;
  gvPoly(ctx, P); ctx.fillStyle = gvFill(ctx, b, t, l, r); ctx.fill();
  ctx.save(); ctx.clip();
  gvShade(ctx, l, r, b, t);
  const five = P.length >= 5, N = five ? P[2] : [r, y], G = five ? P[3] : [r, t], ys = b + h * (ty === 'hullCasemate' ? 0.46 : 0.5);
  const front = (yy) => gvSpan(P, yy)[1], k = Math.min(0.1, h * 0.07);
  // plate edges: lit where they face up, in shadow below and behind
  ctx.lineWidth = k; ctx.strokeStyle = 'rgba(255,255,236,0.17)';
  ctx.beginPath(); ctx.moveTo(l, t); ctx.lineTo(G[0], G[1]); ctx.lineTo(N[0], N[1]); ctx.stroke();
  ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.moveTo(l, t); ctx.lineTo(l, b); ctx.lineTo(P[1][0], b); ctx.stroke();
  // the upper hull: its joint with the lower (and the engine bay's plate behind)
  const xe = l + w * (st === 'composite' ? 0.27 : 0.31);
  if (st === 'rivet') {
    const rr = Math.min(0.026, h * 0.022), s = 0.2;
    gvSeam(ctx, lw, [[l, ys], [front(ys), ys]]);
    gvRivets(ctx, [...gvAlong(l, ys + 0.06, front(ys + 0.06) - 0.05, ys + 0.06, s, 0.08), ...gvAlong(l, t - 0.07, G[0] - 0.05, t - 0.07, s, 0.08),
      ...gvAlong(G[0] - 0.07, G[1] - 0.07, N[0] - 0.07, N[1], s * 0.9, 0.06), ...gvAlong(l + 0.07, ys + 0.1, l + 0.07, t - 0.1, s, 0), ...gvAlong(xe + 0.06, ys + 0.12, xe + 0.06, t - 0.12, s, 0)], rr);
    gvSeam(ctx, lw, [[xe, ys], [xe, t]]);
  } else if (st === 'composite') {
    gvSeam(ctx, lw, [[l, ys], [front(ys), ys]]);
    for (const f of [0.27, 0.6]) gvSeam(ctx, lw, [[l + w * f, ys], [l + w * f, t]]);
    // the thick front: layers of composite under the plates
    ctx.lineWidth = lw * 0.55; ctx.strokeStyle = 'rgba(12,14,10,0.32)';
    for (const e of [0.09, 0.18, 0.27]) { ctx.beginPath(); ctx.moveTo(P[1][0] - e * 1.2, b); ctx.lineTo(N[0] - e, N[1] - e * 0.2); ctx.lineTo(G[0] - e * 0.9, t); ctx.stroke(); }
  } else {
    gvSeam(ctx, lw, [[l, ys], [front(ys), ys]], true);
    gvSeam(ctx, lw, [[xe, ys], [xe, t]], true);
    gvSeam(ctx, lw, [[G[0] - k * 1.6, t - k * 0.6], [N[0] - k * 1.6, N[1]]], true);
  }
  if (!PartPaint.bare) {
    // fittings, by type
    const up = ys + (t - ys) * 0.5, hr = Math.min(0.09, h * 0.07);
    if (ty === 'hullLight') {
      gvGrille(ctx, lw, l + w * 0.05, ys + (t - ys) * 0.22, w * 0.2, (t - ys) * 0.55, 8);
      gvCable(ctx, lw, l + w * 0.36, l + w * 0.78, up);
    } else if (ty === 'hullMedium') {
      for (const f of [0.04, 0.17]) gvDrum(ctx, lw, l + w * f, ys + (t - ys) * 0.14, w * 0.12, (t - ys) * 0.66);
      gvCable(ctx, lw, l + w * 0.34, l + w * 0.7, up);
      ctx.lineWidth = Math.max(lw, 0.025); ctx.strokeStyle = gvTone(-0.3); // a handrail for riding infantry
      ctx.beginPath(); ctx.moveTo(l + w * 0.36, t - 0.1); ctx.lineTo(l + w * 0.66, t - 0.1);
      for (const f of [0.38, 0.51, 0.64]) { ctx.moveTo(l + w * f, t - 0.1); ctx.lineTo(l + w * f, t); }
      ctx.stroke();
    } else if (ty === 'hullHeavy') {
      gvTool(ctx, lw, l + w * 0.38, l + w * 0.72, ys + (t - ys) * 0.68);
      gvCable(ctx, lw, l + w * 0.36, l + w * 0.86, ys + (t - ys) * 0.32);
      gvBox(ctx, lw, l + w * 0.05, ys + (t - ys) * 0.15, w * 0.16, (t - ys) * 0.55);
      ctx.lineWidth = lw * 0.7; ctx.strokeStyle = 'rgba(12,14,10,0.5)'; // the interlocked plates' joints at the front
      ctx.beginPath();
      for (let i = 0; i < 4; i++) { const yy = ys + ((t - ys) * (i + 0.5)) / 4, xx = front(yy) - 0.14; ctx.moveTo(xx, yy - 0.05); ctx.lineTo(xx + 0.07, yy - 0.05); ctx.lineTo(xx + 0.07, yy + 0.05); ctx.lineTo(xx, yy + 0.05); }
      ctx.stroke();
    } else if (ty === 'hullMBT') {
      gvBox(ctx, lw, l + w * 0.03, ys + (t - ys) * 0.2, w * 0.2, (t - ys) * 0.62, -0.05);
      gvGrille(ctx, lw, l + w * 0.005, b + h * 0.12, w * 0.025, h * 0.3, 2);
      gvBox(ctx, lw, l + w * 0.62, ys + (t - ys) * 0.25, w * 0.09, (t - ys) * 0.5, -0.1);
    } else if (ty === 'hullIFV') {
      for (const f of [0.14, 0.27, 0.4]) gvPort(ctx, lw, l + w * f, ys + (t - ys) * 0.42, Math.min(0.07, h * 0.04));
      gvSlit(ctx, lw, front(t - 0.16) - 0.36, t - 0.16, 0.18, 0.05);
      ctx.lineWidth = lw * 0.9; ctx.strokeStyle = 'rgba(255,255,236,0.2)'; // the trim vane, folded on the glacis
      ctx.beginPath(); ctx.moveTo(N[0] - 0.12, N[1] + 0.02); ctx.lineTo(G[0] - 0.12, G[1] - 0.02); ctx.stroke();
      gvBox(ctx, lw, l + w * 0.5, ys + (t - ys) * 0.2, w * 0.12, (t - ys) * 0.5, -0.07);
    } else if (ty === 'hullWheeled') {
      const dx = x - w * 0.02, dw = w * 0.14; // a side door, its hinges and handle
      ctx.lineWidth = lw * 0.8; ctx.strokeStyle = 'rgba(12,14,10,0.6)'; ctx.strokeRect(dx - dw / 2, ys - (t - ys) * 0.1, dw, (t - ys) * 0.88);
      ctx.fillStyle = '#2a2e30'; for (const f of [0.2, 0.62]) ctx.fillRect(dx - dw / 2 - 0.02, ys + (t - ys) * f, 0.05, 0.08);
      ctx.fillRect(dx + dw * 0.32, ys + (t - ys) * 0.42, 0.04, 0.12);
      gvSlit(ctx, lw, front(t - 0.15) - 0.42, t - 0.15, 0.2, 0.05);
      gvBox(ctx, lw, l + w * 0.04, ys + (t - ys) * 0.18, w * 0.13, (t - ys) * 0.55);
      gvPort(ctx, lw, l + w * 0.3, ys + (t - ys) * 0.45, 0.05);
    } else if (ty === 'hullCasemate') {
      gvSlit(ctx, lw, front(t - 0.2) - 0.3, t - 0.2, 0.18, 0.05);
      gvBox(ctx, lw, l + w * 0.06, ys + (t - ys) * 0.25, w * 0.16, (t - ys) * 0.45);
      gvTool(ctx, lw, l + w * 0.36, l + w * 0.66, ys + (t - ys) * 0.3);
      gvRivets(ctx, gvAlong(front(ys + 0.1) - 0.08, ys + 0.1, G[0] - 0.08, t - 0.08, 0.2, 0.05), 0.025); // the bolted-on front plate
    }
    if (five && st !== 'composite') gvLamp(ctx, lw, G[0] - hr * 1.6, t - hr * 1.3, hr);
    else if (five) { ctx.fillStyle = '#22262a'; ctx.fillRect(G[0] - 0.22, t - 0.08, 0.14, 0.05); ctx.fillStyle = '#e9e2c4'; ctx.fillRect(G[0] - 0.1, t - 0.075, 0.03, 0.04); }
  }
  gvGrime(ctx, l, r, b, t);
  ctx.restore();
  if (five && !PartPaint.bare) { gvHook(ctx, lw, P[1][0] + (N[0] - P[1][0]) * 0.35, b + (N[1] - b) * 0.35, Math.min(0.06, h * 0.04)); gvHook(ctx, lw, l + 0.1, b + h * 0.12, Math.min(0.06, h * 0.04)); }
  ctx.strokeStyle = GV_INK; ctx.lineWidth = lw;
  gvPoly(ctx, P); ctx.stroke();
}

// ---- turrets (tturret): plate turrets by style (small, box, wedge, open, aa). The outline runs from the bottom rear
// along the bottom, up the face (a wedge's in two), back along the roof to the top rear.
function gvTurret(ctx, p, lw) {
  if (p.def.ship) { nvHouseDraw(ctx, p, lw); return; } // [WP16d] (the Gun House)
  const d = p.def, x = p.x, y = p.y, w = d.w, h = d.h, l = x - w / 2, r = x + w / 2, b = y - h / 2, t = y + h / 2, P = gvPts(d, x, y), st = d.style, n = P.length;
  const front = (yy) => gvSpan(P, yy)[1], back = (yy) => gvSpan(P, yy)[0], rf = P[n - 2][0], k = Math.min(0.08, h * 0.08);
  gvPoly(ctx, P); ctx.fillStyle = gvFill(ctx, b, t, l, r); ctx.fill();
  ctx.save(); ctx.clip();
  gvShade(ctx, l, r, b, t);
  ctx.lineWidth = k; ctx.strokeStyle = 'rgba(255,255,236,0.18)';
  ctx.beginPath(); ctx.moveTo(P[n - 1][0], t); for (let i = n - 2; i >= 1; i--) ctx.lineTo(P[i][0], P[i][1]); ctx.stroke();
  ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.moveTo(P[n - 1][0], t); ctx.lineTo(P[0][0], b); ctx.lineTo(P[1][0], b); ctx.stroke();
  const mid = y + h * 0.08, F = !PartPaint.bare; // (F: its fittings, unless bare)
  if (st === 'small') {
    gvRivets(ctx, [...gvAlong(back(b + 0.06), b + 0.06, front(b + 0.06) - 0.04, b + 0.06, 0.16, 0.06), ...gvAlong(back(t - 0.06) + 0.04, t - 0.06, front(t - 0.06) - 0.04, t - 0.06, 0.16, 0.06)], 0.018);
    if (F) gvSlit(ctx, lw, front(mid) - 0.32, mid, 0.16, 0.04);
    if (F) gvPort(ctx, lw, l + w * 0.24, y - h * 0.08, 0.045);
  } else if (st === 'box') {
    gvSeam(ctx, lw, [[front(t - 0.05) - 0.16, t - 0.02], [front(b + 0.05) - 0.16, b + 0.02]], true);
    gvSeam(ctx, lw, [[l, t - 0.12], [rf - 0.1, t - 0.12]], true);
    if (F) gvSlit(ctx, lw, front(mid) - 0.5, mid, 0.2, 0.05);
    if (F) gvPort(ctx, lw, x - w * 0.02, y - h * 0.12, 0.06);
    if (F) { ctx.lineWidth = lw * 0.8; ctx.strokeStyle = 'rgba(12,14,10,0.5)'; ctx.beginPath(); ctx.arc(l + w * 0.22, y, h * 0.2, 0, TAU); ctx.stroke(); } // the escape hatch
    if (F) gvRivets(ctx, gvAlong(l + w * 0.22 - h * 0.15, y + h * 0.15, l + w * 0.22 + h * 0.15, y + h * 0.15, 0.1, 0), 0.016);
  } else if (st === 'wedge') {
    gvSeam(ctx, lw, [[back(b + h * 0.2), b + h * 0.2], [front(b + h * 0.2), b + h * 0.2]]);
    gvSeam(ctx, lw, [[x + w * 0.1, b], [x + w * 0.02, t]]); // the cheek's composite block
    ctx.lineWidth = lw * 0.5; ctx.strokeStyle = 'rgba(12,14,10,0.3)';
    for (const e of [0.08, 0.16]) { ctx.beginPath(); ctx.moveTo(front(b) - e, b); ctx.lineTo(P[2][0] - e, P[2][1]); ctx.lineTo(P[3][0] - e * 0.7, t); ctx.stroke(); }
    const x0 = l + w * 0.03, x1 = l + w * 0.3, y0 = b + h * 0.36, y1 = t - h * 0.08; // the bustle rack: rails, bars, and kit strapped in it
    if (F) {
      gvBox(ctx, lw, x0 + 0.06, y0 + 0.02, (x1 - x0) * 0.45, (y1 - y0) * 0.6, -0.14);
      ctx.fillStyle = '#4c4a3a'; ctx.fillRect(x0 + (x1 - x0) * 0.55, y0 + 0.02, (x1 - x0) * 0.35, (y1 - y0) * 0.45);
      ctx.lineWidth = Math.max(lw * 0.8, 0.022); ctx.strokeStyle = '#2b2e2c';
      ctx.beginPath(); ctx.moveTo(x0, y1); ctx.lineTo(x1, y1); ctx.moveTo(x0, y0); ctx.lineTo(x1, y0);
      for (let i = 0; i <= 6; i++) { const xx = x0 + ((x1 - x0) * i) / 6; ctx.moveTo(xx, y0); ctx.lineTo(xx, y1); }
      ctx.stroke();
    }
    if (F) gvGrille(ctx, lw, x + w * 0.05, b + h * 0.3, w * 0.1, h * 0.12, 4);
  } else if (st === 'open') {
    ctx.fillStyle = gvTone(-0.42); ctx.fillRect(l, t - h * 0.1, w, h * 0.1); // the far wall's inside, over the open top
    gvSeam(ctx, lw, [[l, t - h * 0.1], [rf, t - h * 0.1]]);
    gvRivets(ctx, gvAlong(l + 0.08, b + 0.08, front(b + 0.08) - 0.06, b + 0.08, 0.2, 0.04), 0.02);
    if (F) gvBox(ctx, lw, l + w * 0.04, b + h * 0.2, w * 0.2, h * 0.42, -0.1);
  } else if (st === 'aa') {
    if (F) for (let i = 0; i < 3; i++) gvSlit(ctx, lw, l + w * (0.38 + i * 0.13), t - h * 0.16, 0.14, 0.05);
    if (F) { ctx.lineWidth = lw * 0.8; ctx.strokeStyle = 'rgba(12,14,10,0.55)'; ctx.strokeRect(l + w * 0.12, b + h * 0.12, w * 0.2, h * 0.62); ctx.fillStyle = '#2a2e30'; ctx.fillRect(l + w * 0.29, b + h * 0.4, 0.035, 0.1); } // a side door
    if (F) gvGrille(ctx, lw, l + w * 0.4, b + h * 0.12, w * 0.24, h * 0.18, 7);
    gvSeam(ctx, lw, [[l, t - h * 0.3], [front(t - h * 0.3), t - h * 0.3]]);
  }
  gvGrime(ctx, l, r, b, t, 0.22, 0.5);
  ctx.restore();
  ctx.strokeStyle = GV_INK; ctx.lineWidth = lw;
  gvPoly(ctx, P); ctx.stroke();
  if (F) gvRoof(ctx, p, lw);
}

// What stands on a turret's roof, by type (2D and 3D, parts3d.js builds them in its paint): [kind, x as a share of w,
// z as a share of depth, radius or half-size (m), height (m)]. On the roof (its base at h/2), so they stand out of the
// part's box and its clash shape: low, and clear of the middle where kit goes.
const GV_ROOF = {
  turretSmall: [['hatch', -0.12, 0, 0.27, 0.05], ['scope', 0.22, 0.2, 0.07, 0.07]],
  turretCast: [['cupola', -0.18, -0.2, 0.3, 0.17], ['hatch', -0.04, 0.21, 0.25, 0.04], ['vent', 0.17, 0.02, 0.11, 0.06], ['scope', 0.24, -0.2, 0.07, 0.07]],
  turretAuto: [['cupola', -0.06, -0.19, 0.34, 0.14], ['hatch', -0.04, 0.2, 0.27, 0.04], ['sight', 0.2, -0.17, 0.13, 0.16]],
  turretBox: [['cupola', -0.32, -0.22, 0.32, 0.2], ['hatch', -0.14, 0.22, 0.24, 0.04], ['vent', 0.24, 0, 0.1, 0.05]],
  turretWedge: [['cupola', -0.14, 0.2, 0.3, 0.14], ['hatch', -0.18, -0.2, 0.26, 0.04], ['sight', -0.03, 0.22, 0.15, 0.17]],
  turretAA: [['hatch', -0.28, -0.22, 0.25, 0.04], ['hatch', -0.28, 0.22, 0.25, 0.04]],
};
function gvRoof(ctx, p, lw) {
  const F = GV_ROOF[p.def.type] || (p.def.real && p.def.real.roof);
  if (!F) return;
  const d = p.def, t = p.y + d.h / 2;
  for (const [k, fx, , s, hg] of F) {
    const cx = p.x + fx * d.w;
    ctx.lineWidth = lw * 0.8; ctx.strokeStyle = GV_INK;
    if (k === 'cupola') {
      ctx.fillStyle = gvTone(-0.06); ctx.fillRect(cx - s, t, s * 2, hg * 0.78); ctx.strokeRect(cx - s, t, s * 2, hg * 0.78);
      ctx.fillStyle = '#14181b'; for (let i = 0; i < 4; i++) ctx.fillRect(cx - s * 0.8 + i * s * 0.44, t + hg * 0.3, s * 0.2, hg * 0.2); // its vision blocks
      ctx.fillStyle = gvTone(0.04); ctx.fillRect(cx - s * 0.86, t + hg * 0.78, s * 1.72, hg * 0.22); ctx.strokeRect(cx - s * 0.86, t + hg * 0.78, s * 1.72, hg * 0.22);
    } else if (k === 'hatch') {
      ctx.fillStyle = gvTone(-0.04); ctx.fillRect(cx - s, t, s * 2, hg); ctx.strokeRect(cx - s, t, s * 2, hg);
    } else if (k === 'vent') {
      ctx.beginPath(); ctx.moveTo(cx - s, t); ctx.quadraticCurveTo(cx, t + hg * 2, cx + s, t); ctx.closePath(); ctx.fillStyle = gvTone(-0.1); ctx.fill(); ctx.stroke();
    } else { // a periscope or a sight's armoured box, its window to the front
      ctx.fillStyle = gvTone(-0.08); ctx.fillRect(cx - s, t, s * 2, hg); ctx.strokeRect(cx - s, t, s * 2, hg);
      ctx.fillStyle = '#16303f'; ctx.fillRect(cx + s * 0.45, t + hg * 0.35, s * 0.55, hg * 0.45);
    }
  }
}

// ---- round turrets (tcast): a cast dome (cast) or a low autoloader turret (auto), revolved in 3D (the outline is the
// lathe's profile and the round hit shape); the 2D art wraps round it, its middle on the sides.
function gvCastShape(d) { return d.style === 'auto' ? [0.12, 0.5, 0.31] : [0.2, 0.6, 0.34]; } // (the side's foot, the shoulder's pull, the roof's radius)
function gvCastPath(ctx, d, x, y) {
  const w = d.w, h = d.h, l = x - w / 2, r = x + w / 2, b = y - h / 2, t = y + h / 2, [s, k, top] = gvCastShape(d);
  ctx.moveTo(l, b); ctx.lineTo(r, b); ctx.lineTo(r, b + h * s);
  ctx.bezierCurveTo(r, b + h * k, x + w * (top + 0.08), t, x + w * top, t);
  ctx.lineTo(x - w * top, t);
  ctx.bezierCurveTo(x - w * (top + 0.08), t, l, b + h * k, l, b + h * s);
  ctx.closePath();
}
function gvCast(ctx, p, lw) {
  const d = p.def, x = p.x, y = p.y, w = d.w, h = d.h, l = x - w / 2, r = x + w / 2, b = y - h / 2, t = y + h / 2, auto = d.style === 'auto', F = !PartPaint.bare;
  ctx.beginPath(); gvCastPath(ctx, d, x, y); ctx.fillStyle = gvFill(ctx, b, t, l, r); ctx.fill();
  ctx.save(); ctx.clip();
  gvShade(ctx, l, r, b, t);
  if (!auto) { // the casting's rough skin
    ctx.fillStyle = 'rgba(20,24,14,0.12)';
    ctx.beginPath(); for (let i = 0; i < 40; i++) { const hs = (k) => { const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); }, xx = l + w * hs(1), yy = b + h * hs(2), rr = 0.015 + hs(3) * 0.035; ctx.moveTo(xx + rr, yy); ctx.arc(xx, yy, rr, 0, TAU); }
    ctx.fill();
    gvSeam(ctx, lw, [[l, y + h * 0.05], [r, y + h * 0.05]]); // the casting's seam
  }
  ctx.fillStyle = gvTone(-0.22); ctx.fillRect(l, b, w, h * 0.1); // the ring guard round its foot
  ctx.strokeStyle = 'rgba(255,255,236,0.16)'; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(l, b + h * 0.1); ctx.lineTo(r, b + h * 0.1); ctx.stroke();
  if (auto) {
    gvSeam(ctx, lw, [[l, y - h * 0.08], [r, y - h * 0.08]]);
    if (F) for (const f of [0.08, 0.2]) gvBox(ctx, lw, l + w * f, b + h * 0.16, w * 0.1, h * 0.32, -0.1); // stowage boxes on its back
    if (F) gvSlit(ctx, lw, x + w * 0.18, y + h * 0.12, 0.16, 0.04);
  } else if (F) {
    gvSlit(ctx, lw, x + w * 0.14, y - h * 0.02, 0.18, 0.045);
    gvPort(ctx, lw, x - w * 0.12, y - h * 0.12, 0.05);
    gvRivets(ctx, [[x - w * 0.24, t - h * 0.2], [x + w * 0.2, t - h * 0.2]], 0.03); // the lifting eyes' bosses
    ctx.lineWidth = Math.max(lw, 0.025); ctx.strokeStyle = gvTone(-0.32); // a grab rail
    ctx.beginPath(); ctx.moveTo(x - w * 0.34, y + h * 0.12); ctx.lineTo(x - w * 0.02, y + h * 0.12); ctx.stroke();
  }
  gvGrime(ctx, l, r, b, t, 0.18, 0.4);
  ctx.restore();
  ctx.strokeStyle = GV_INK; ctx.lineWidth = lw;
  ctx.beginPath(); gvCastPath(ctx, d, x, y); ctx.stroke();
  if (F) gvRoof(ctx, p, lw);
}

// ---- turret rings (tring): a steel band with its bolt ring (revolved in 3D)
function gvRingPath(ctx, d, x, y) {
  const w = d.w, h = d.h, l = x - w / 2, r = x + w / 2, b = y - h / 2, t = y + h / 2, c = Math.min(0.04, h * 0.25);
  ctx.moveTo(l, b); ctx.lineTo(r, b); ctx.lineTo(r, t - c); ctx.lineTo(r - c, t); ctx.lineTo(l + c, t); ctx.lineTo(l, t - c); ctx.closePath();
}
function gvRing(ctx, p, lw) {
  if (p.def.ship && !PartPaint.skin && p.def.look && hasOwn(SKINS, p.def.look)) { nvLook(p.def, () => gvRing(ctx, p, lw)); return; } // [WP16d] (in its own look: navy grey)
  const d = p.def, x = p.x, y = p.y, w = d.w, h = d.h, l = x - w / 2, r = x + w / 2, b = y - h / 2, t = y + h / 2;
  ctx.beginPath(); gvRingPath(ctx, d, x, y); ctx.fillStyle = PartPaint.skin ? gvTone(-0.12) : PartPaint.flat ? '#5a614c' : gvFill(ctx, b, t, l, r); ctx.fill();
  ctx.fillStyle = '#25292d'; ctx.fillRect(l, y + h * 0.12, w, h * 0.1); // the race between the fixed and the turning ring
  gvRivets(ctx, gvAlong(l, y - h * 0.18, r, y - h * 0.18, Math.max(0.12, w / 18), 0.06), Math.min(0.022, h * 0.12));
  ctx.strokeStyle = GV_INK; ctx.lineWidth = lw;
  ctx.beginPath(); gvRingPath(ctx, d, x, y); ctx.stroke();
}

// ---- tracks (ttrack): road wheels, the drive sprocket (at the front or the back), the idler at the other end, return
// rollers, the belt round them and the fender over it. TRACK_LOOK by style, in shares of h: n road wheels of radius rw,
// the sprocket's and idler's radii (rs, ri) and how far above the road wheels' axles they sit (ls, li), return rollers,
// the belt's thickness bt (m); inter: interleaved road wheels (a heavy tank's).
const TRACK_LOOK = {
  light: { n: 5, rw: 0.3, front: true, rs: 0.29, ls: 0.24, ri: 0.25, li: 0.06, rollers: 3, bt: 0.05 },
  medium: { n: 5, rw: 0.39, front: false, rs: 0.33, ls: 0.05, ri: 0.3, li: 0.05, rollers: 0, bt: 0.07 },
  heavy: { n: 8, rw: 0.36, front: true, rs: 0.33, ls: 0.07, ri: 0.28, li: 0.05, rollers: 0, bt: 0.09, inter: true },
  modern: { n: 7, rw: 0.3, front: false, rs: 0.29, ls: 0.22, ri: 0.28, li: 0.18, rollers: 3, bt: 0.08 },
};
const TRACK_PITCH = 0.15, GV_LAYOUT = new Map(); // (a link, m; and the layouts below, worked out once per part type)
// The wheels ({k: road|idler|sprocket|roller, x, y, r, in: an interleaved wheel's inner row}) and the belt's middle line
// round them (the hull of their discs), clockwise seen from +z from the sprocket's far point: pts [x, y, nx, ny (out), s
// (the length along it)], so a point on the belt at s moves on to s + p.belt as the tank drives forward. reps: the
// texture's repeats round it (about two links each).
function trackLayout(d) {
  let L = GV_LAYOUT.get(d);
  if (L) return L;
  const k = TRACK_LOOK[d.style] || TRACK_LOOK.medium, w = d.w, h = d.h, bt = k.bt, rw = k.rw * h, yw = -h / 2 + bt + rw, fs = k.front ? 1 : -1;
  const rs = k.rs * h, ri = k.ri * h, ys = yw + k.ls * h, yi = yw + k.li * h, xs = fs * (w / 2 - bt - rs), xi = -fs * (w / 2 - bt - ri);
  const reach = (r, dy) => Math.sqrt(Math.max(0, (r + rw + 0.03) ** 2 - dy * dy)), a = xi + fs * reach(ri, yi - yw), e = xs - fs * reach(rs, ys - yw), wheels = [];
  for (let i = 0; i < k.n; i++) wheels.push({ k: 'road', x: k.n > 1 ? a + ((e - a) * i) / (k.n - 1) : 0, y: yw, r: rw, in: !!k.inter && i % 2 === 1 });
  wheels.push({ k: 'idler', x: xi, y: yi, r: ri }, { k: 'sprocket', x: xs, y: ys, r: rs });
  const top = h / 2 - 0.05 - bt, rr = Math.max(0.05, h * 0.07);
  for (let i = 0; i < k.rollers; i++) wheels.push({ k: 'roller', x: a + ((e - a) * (i + 1)) / (k.rollers + 1), y: top - rr, r: rr });
  // the hull of the wheels' discs, out to the belt's middle (monotone chain, counter-clockwise), then turned round
  const S = [];
  for (const q of wheels) for (let i = 0; i < 40; i++) { const an = (i / 40) * TAU, R = q.r + bt / 2; S.push([q.x + R * Math.cos(an), q.y + R * Math.sin(an)]); }
  S.sort((u, v) => u[0] - v[0] || u[1] - v[1]);
  const cr = (o, u, v) => (u[0] - o[0]) * (v[1] - o[1]) - (u[1] - o[1]) * (v[0] - o[0]), lo = [], hi = [];
  for (const q of S) { while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 1e-9) lo.pop(); lo.push(q); }
  for (let i = S.length - 1; i >= 0; i--) { const q = S[i]; while (hi.length > 1 && cr(hi[hi.length - 2], hi[hi.length - 1], q) <= 1e-9) hi.pop(); hi.push(q); }
  let H = lo.slice(0, -1).concat(hi.slice(0, -1)).reverse(); // (clockwise)
  let i0 = 0; for (let i = 1; i < H.length; i++) if (fs * H[i][0] > fs * H[i0][0]) i0 = i;
  H = H.slice(i0).concat(H.slice(0, i0));
  const n = H.length, pts = [];
  let s = 0;
  for (let i = 0; i < n; i++) {
    const A = H[(i + n - 1) % n], B = H[i], C = H[(i + 1) % n];
    let nx = -(C[1] - A[1]), ny = C[0] - A[0]; // (clockwise: out is the tangent turned left)
    const m = Math.hypot(nx, ny) || 1;
    if (i) s += Math.hypot(B[0] - A[0], B[1] - A[1]);
    pts.push([B[0], B[1], nx / m, ny / m, s]);
  }
  const len = s + Math.hypot(H[0][0] - H[n - 1][0], H[0][1] - H[n - 1][1]);
  L = { k, bt, rw, rs, front: fs, wheels, pts, len, reps: Math.max(1, Math.round(len / (2 * TRACK_PITCH))), fender: h / 2 - 0.045 };
  GV_LAYOUT.set(d, L);
  return L;
}
// the belt's edge (side +1 out, -1 in) as a path, from the layout's middle line
function gvBeltTrace(ctx, L, x, y, side) {
  const o = (side * L.bt) / 2;
  L.pts.forEach((q, i) => (i ? ctx.lineTo(x + q[0] + q[2] * o, y + q[1] + q[3] * o) : ctx.moveTo(x + q[0] + q[2] * o, y + q[1] + q[3] * o)));
  ctx.closePath();
}
function gvTrackPath(ctx, d, x, y) {
  const L = trackLayout(d);
  gvBeltTrace(ctx, L, x, y, 1);
  ctx.rect(x - d.w / 2, y + L.fender, d.w, d.h / 2 - L.fender);
}
// A road wheel's (idler's, roller's) face, its paint, rubber and bolts, turned by a: the 2D art, and the texture all a
// track's wheels share in 3D (parts3d.js), where it turns as the belt runs. The hub's middle is dark: the tyres and
// arms the 3D model colours from that one texel.
function gvWheelFace(ctx, x, y, r, a, style, kind) {
  const rub = kind === 'idler' ? 0 : style === 'modern' ? 0.13 : 0.17, ca = Math.cos(a), sa = Math.sin(a);
  const at = (rr, an, f) => { const c = Math.cos(an), s = Math.sin(an); f(x + rr * (c * ca - s * sa), y + rr * (s * ca + c * sa)); };
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fillStyle = kind === 'idler' ? '#3a4046' : GV_RUBBER; ctx.fill();
  const R = r * (1 - rub);
  ctx.beginPath(); ctx.arc(x, y, R, 0, TAU); ctx.fillStyle = gvTone(kind === 'roller' ? -0.2 : -0.05); ctx.fill();
  ctx.lineWidth = r * 0.04; ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.stroke();
  if (kind === 'roller') { ctx.beginPath(); ctx.arc(x, y, r * 0.3, 0, TAU); ctx.fillStyle = '#2b2f34'; ctx.fill(); return; }
  if (style === 'light' && kind === 'road') { // spoked
    ctx.fillStyle = 'rgba(14,16,12,0.85)';
    for (let i = 0; i < 6; i++) { const an = (i / 6) * TAU + 0.26; ctx.beginPath(); at(R * 0.62, an, (px, py) => ctx.arc(px, py, R * 0.2, 0, TAU)); ctx.fill(); }
  } else if (style === 'medium' && kind === 'road') { // dished, with lightening holes
    ctx.beginPath(); ctx.arc(x, y, R * 0.72, 0, TAU); ctx.strokeStyle = 'rgba(255,255,236,0.22)'; ctx.lineWidth = r * 0.05; ctx.stroke();
    ctx.fillStyle = 'rgba(14,16,12,0.8)';
    ctx.beginPath(); for (let i = 0; i < 8; i++) at(R * 0.5, (i / 8) * TAU, (px, py) => { ctx.moveTo(px + R * 0.1, py); ctx.arc(px, py, R * 0.1, 0, TAU); }); ctx.fill();
  } else {
    const nb = style === 'heavy' ? 12 : 10, rb = style === 'heavy' ? 0.78 : kind === 'idler' ? 0.6 : 0.4;
    ctx.beginPath(); ctx.arc(x, y, R * (rb + 0.1), 0, TAU); ctx.strokeStyle = 'rgba(0,0,0,0.3)'; ctx.lineWidth = r * 0.04; ctx.stroke();
    ctx.fillStyle = 'rgba(20,22,18,0.7)';
    ctx.beginPath(); for (let i = 0; i < nb; i++) at(R * rb, (i / nb) * TAU, (px, py) => { ctx.moveTo(px + r * 0.035, py); ctx.arc(px, py, r * 0.035, 0, TAU); }); ctx.fill();
  }
  ctx.beginPath(); ctx.arc(x, y, r * 0.24, 0, TAU); ctx.fillStyle = gvTone(-0.18); ctx.fill(); // the hub and its cap
  ctx.fillStyle = 'rgba(20,22,18,0.7)';
  ctx.beginPath(); for (let i = 0; i < 6; i++) at(r * 0.16, (i / 6) * TAU, (px, py) => { ctx.moveTo(px + r * 0.025, py); ctx.arc(px, py, r * 0.025, 0, TAU); }); ctx.fill();
  ctx.beginPath(); ctx.arc(x, y, r * 0.09, 0, TAU); ctx.fillStyle = '#2b2f34'; ctx.fill();
}
// the drive sprocket: its teeth (n of them) and hub, turned by a
function gvSprocket(ctx, lw, x, y, r, a) {
  const n = Math.max(10, Math.round(r * 36)), ri = r * 0.84;
  ctx.beginPath();
  for (let i = 0; i < n * 2; i++) { const an = a + (i / (n * 2)) * TAU, rr = i % 2 ? ri : r; if (i) ctx.lineTo(x + rr * Math.cos(an), y + rr * Math.sin(an)); else ctx.moveTo(x + rr * Math.cos(an), y + rr * Math.sin(an)); }
  ctx.closePath(); ctx.fillStyle = '#41474e'; ctx.fill(); ctx.lineWidth = lw * 0.6; ctx.strokeStyle = GV_INK; ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y, ri * 0.92, 0, TAU); ctx.fillStyle = gvTone(-0.1); ctx.fill(); ctx.stroke();
  ctx.fillStyle = 'rgba(14,16,12,0.8)';
  ctx.beginPath(); for (let i = 0; i < 6; i++) { const an = a + (i / 6) * TAU; ctx.moveTo(x + ri * 0.55 * Math.cos(an) + r * 0.09, y + ri * 0.55 * Math.sin(an)); ctx.arc(x + ri * 0.55 * Math.cos(an), y + ri * 0.55 * Math.sin(an), r * 0.09, 0, TAU); }
  ctx.fill();
  ctx.beginPath(); ctx.arc(x, y, r * 0.22, 0, TAU); ctx.fillStyle = gvTone(-0.25); ctx.fill(); ctx.stroke();
}
function gvTrack(ctx, p, lw) {
  const d = p.def, L = trackLayout(d), x = p.x, y = p.y, w = d.w, h = d.h, belt = p.belt || 0, st = d.style || 'medium', a = -belt / L.rw;
  // in the loop, the dark under the hull
  ctx.beginPath(); gvBeltTrace(ctx, L, x, y, -1); ctx.fillStyle = '#1a1d20'; ctx.fill();
  // suspension arms from the hull to each road wheel's hub (sprung tracks), the wheels' rear row first
  if (st === 'light' || st === 'modern') {
    ctx.lineWidth = L.rw * 0.32; ctx.strokeStyle = '#353a40'; ctx.lineCap = 'round'; ctx.beginPath();
    for (const q of L.wheels) if (q.k === 'road') { ctx.moveTo(x + q.x, y + q.y); ctx.lineTo(x + q.x - L.front * L.rw * 1.1, y + q.y + L.rw * 0.75); }
    ctx.stroke(); ctx.lineCap = 'butt';
  }
  // the belt, its links moving round it: plates across it and the grousers on its outer face
  ctx.beginPath(); gvBeltTrace(ctx, L, x, y, 1); gvBeltTrace(ctx, L, x, y, -1);
  ctx.fillStyle = '#3b4045'; ctx.fill('evenodd');
  const P = L.pts, n = P.length, step = L.len / Math.round(L.len / TRACK_PITCH), o = L.bt / 2;
  let s = (((belt % step) + step) % step), j = 0;
  ctx.lineWidth = Math.max(lw * 0.6, step * 0.18); ctx.strokeStyle = 'rgba(12,14,16,0.85)';
  const grip = [];
  ctx.beginPath();
  for (; s < L.len; s += step) {
    while (j < n - 1 && P[j + 1][4] <= s) j++;
    const A = P[j], B = P[(j + 1) % n], sb = j + 1 < n ? B[4] : L.len, f = sb > A[4] ? (s - A[4]) / (sb - A[4]) : 0;
    const px = A[0] + (B[0] - A[0]) * f, py = A[1] + (B[1] - A[1]) * f, nx = A[2] + (B[2] - A[2]) * f, ny = A[3] + (B[3] - A[3]) * f;
    ctx.moveTo(x + px - nx * o, y + py - ny * o); ctx.lineTo(x + px + nx * o, y + py + ny * o);
    grip.push(x + px + nx * o, y + py + ny * o, nx, ny);
  }
  ctx.stroke();
  ctx.lineWidth = Math.max(lw, L.bt * 0.5); ctx.strokeStyle = st === 'modern' || st === 'light' ? '#16181b' : '#4a5056';
  ctx.beginPath();
  for (let i = 0; i < grip.length; i += 4) { const gx = grip[i], gy = grip[i + 1], tx = -grip[i + 3] * step * 0.28, ty = grip[i + 2] * step * 0.28; ctx.moveTo(gx - tx, gy - ty); ctx.lineTo(gx + tx, gy + ty); }
  ctx.stroke();
  ctx.lineWidth = lw * 0.7; ctx.strokeStyle = GV_INK;
  ctx.beginPath(); gvBeltTrace(ctx, L, x, y, 1); ctx.stroke();
  // the wheels: the inner row of an interleaved run, then the outer one, the idler and rollers, then the sprocket
  for (const pass of [true, false]) for (const q of L.wheels) {
    if (q.k === 'sprocket' || !!q.in !== pass) continue;
    gvWheelFace(ctx, x + q.x, y + q.y, q.r, a * (L.rw / q.r), st, q.k);
    if (pass) { ctx.beginPath(); ctx.arc(x + q.x, y + q.y, q.r, 0, TAU); ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fill(); }
    ctx.beginPath(); ctx.arc(x + q.x, y + q.y, q.r, 0, TAU); ctx.lineWidth = lw * 0.6; ctx.strokeStyle = GV_INK; ctx.stroke();
  }
  const sp = L.wheels.find((q) => q.k === 'sprocket');
  gvSprocket(ctx, lw, x + sp.x, y + sp.y, sp.r, -belt / sp.r);
  // the fender over it all, in the hull's paint, turned down at both ends
  const l = x - w / 2, r = x + w / 2, ft = y + h / 2, fb = y + L.fender, dn = Math.min(0.22, h * 0.2);
  ctx.beginPath(); ctx.moveTo(l, ft); ctx.lineTo(r, ft); ctx.lineTo(r, fb - dn * 0.4); ctx.lineTo(r - 0.12, fb - dn); ctx.lineTo(r - 0.18, fb - dn); ctx.lineTo(r - 0.08, fb);
  ctx.lineTo(l + 0.08, fb); ctx.lineTo(l + 0.18, fb - dn); ctx.lineTo(l + 0.12, fb - dn); ctx.lineTo(l, fb - dn * 0.4); ctx.closePath();
  ctx.fillStyle = gvFill(ctx, fb - dn, ft, l, r); ctx.fill(); ctx.lineWidth = lw; ctx.strokeStyle = GV_INK; ctx.stroke();
  gvRivets(ctx, gvAlong(l + 0.3, fb + (ft - fb) * 0.5, r - 0.3, fb + (ft - fb) * 0.5, 0.45, 0), Math.min(0.016, (ft - fb) * 0.3));
}

// ---- armoured wheels (twheel): a chunky tyre and an armoured hub, turned by p.spin (the hub takes the paint)
function gvWheelR(d) { return (d.awheel && d.awheel.r) || Math.min(d.w, d.h) * 0.45; }
function gvAWheel(ctx, p, lw) {
  const d = p.def, R = gvWheelR(d), x = p.x, y = p.y, a = p.spin || 0;
  ctx.beginPath(); ctx.arc(x, y, R, 0, TAU); ctx.fillStyle = GV_RUBBER; ctx.fill();
  ctx.fillStyle = '#2c3035'; ctx.beginPath(); // the tread's blocks round the rim
  for (let i = 0; i < 22; i++) {
    const an = a + (i / 22) * TAU, c = Math.cos(an), s = Math.sin(an), u = -s * R * 0.09, v = c * R * 0.09;
    ctx.moveTo(x + c * R * 0.88 - u, y + s * R * 0.88 - v); ctx.lineTo(x + c * R * 0.99 - u, y + s * R * 0.99 - v); ctx.lineTo(x + c * R * 0.99 + u, y + s * R * 0.99 + v); ctx.lineTo(x + c * R * 0.88 + u, y + s * R * 0.88 + v); ctx.closePath();
  }
  ctx.fill();
  ctx.beginPath(); ctx.arc(x, y, R * 0.8, 0, TAU); ctx.lineWidth = R * 0.03; ctx.strokeStyle = 'rgba(255,255,255,0.08)'; ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y, R * 0.58, 0, TAU); ctx.fillStyle = gvTone(-0.04); ctx.fill(); ctx.lineWidth = lw * 0.6; ctx.strokeStyle = GV_INK; ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y, R * 0.44, 0, TAU); ctx.fillStyle = gvTone(-0.16); ctx.fill();
  ctx.fillStyle = 'rgba(20,22,18,0.75)'; ctx.beginPath();
  for (let i = 0; i < 8; i++) { const an = a + (i / 8) * TAU, bx = x + R * 0.34 * Math.cos(an), by = y + R * 0.34 * Math.sin(an); ctx.moveTo(bx + R * 0.035, by); ctx.arc(bx, by, R * 0.035, 0, TAU); }
  ctx.fill();
  ctx.beginPath(); ctx.arc(x, y, R * 0.16, 0, TAU); ctx.fillStyle = gvTone(-0.3); ctx.fill(); ctx.stroke();
  ctx.lineWidth = lw; ctx.strokeStyle = GV_INK; ctx.beginPath(); ctx.arc(x, y, R, 0, TAU); ctx.stroke();
}

// ---- guns (tgun): the layout a gun's 2D art and 3D model (parts3d.js tankGun) share: the trunnion ty (its pivot, from
// def.aim), the breech block behind it (inside the turret; it recoils with the barrel), a tank gun's mantlet round the
// trunnion and out of the turret face, the barrel (radius rb at y0 to rm at the muzzle) and what is on it by style:
// brake (a muzzle brake), evac (a bore evacuator and, from 120 mm, thermal sleeve bands), auto (an autocannon's housing
// and flash hider), quad (four barrels in a cradle), mg (a coaxial MG's receiver), pintle (a heavy MG on its post, an
// ammunition can beside it).
function gunLayout(d) {
  if (d.ship && d.style === 'naval') return nvGunLay(d); // [WP16d] (a naval gun's barrel, bag and breech)
  let G = GV_LAYOUT.get(d);
  if (G) return G;
  const w = d.w, h = d.h, D = d.depth || w, wp = d.weapon || {}, a = d.aim || {}, st = d.style || '', cal = (wp.cal || 30) / 1000;
  const ty = -h / 2 + (a.pivot != null ? a.pivot : 0.18) * h, y1 = h / 2;
  G = { ty, st, y1, barrels: [[0, 0]] };
  if (st === 'mg' || st === 'pintle') {
    const pin = st === 'pintle';
    G.rb = G.rm = pin ? 0.024 : 0.016;
    G.box = { y0: -h / 2 + (pin ? 0.1 : 0), y1: ty + (pin ? 0.3 : 0.16), hx: pin ? 0.075 : 0.045, hz: pin ? 0.065 : 0.06 };
    G.y0 = G.box.y1; G.hider = { y0: y1 - (pin ? 0.14 : 0.07), r: G.rb * 1.7 };
    if (pin) { G.post = { x1: w / 2, r: 0.035 }; G.can = { y0: ty - 0.05, y1: ty + 0.2, x0: -0.03, x1: 0.13, z: 0.13 }; G.grip = -h / 2 + 0.05; }
  } else if (wp.kind !== 'tgun') { // autocannons and the quad mount
    const quad = st === 'quad';
    G.box = quad ? { y0: -h / 2, y1: ty + 0.42, hx: w * 0.36, hz: D * 0.46 } : { y0: -h / 2, y1: ty + 0.28 + cal * 3, hx: w * 0.44, hz: D * 0.42 };
    G.rb = quad ? 0.03 : clamp(cal * 1.5, 0.02, w * 0.3); G.rm = G.rb * 0.85; G.y0 = G.box.y1;
    if (quad) { G.barrels = [[-w * 0.17, -D * 0.24], [-w * 0.17, D * 0.24], [w * 0.17, -D * 0.24], [w * 0.17, D * 0.24]]; G.jacket = { y0: G.y0, y1: G.y0 + 0.45, r: 0.05 }; }
    G.hider = { y0: y1 - Math.max(0.12, cal * 5), r: G.rm * 1.6 };
  } else { // a tank gun
    G.mant = { y0: ty - 0.14, y1: ty + 0.2 + cal * 2.4, hx: w * 0.47, hz: D * 0.43, round: st !== 'evac' };
    G.rb = clamp(cal * 1.32, 0.03, w * 0.32); G.rm = clamp(cal * 0.92, 0.024, G.rb); G.y0 = G.mant.y1;
    G.breech = { y0: -h / 2, y1: ty + 0.06, hx: Math.min(w * 0.42, G.rb * 2.1), hz: Math.min(D * 0.4, G.rb * 2.4) };
    const L = y1 - G.y0;
    if (st === 'brake') G.brake = { y0: y1 - clamp(cal * 3.2, 0.14, 0.55), r: G.rm * 1.75 };
    else if (st === 'evac') {
      G.evac = { y0: G.y0 + L * 0.5, y1: G.y0 + L * 0.5 + clamp(cal * 4, 0.3, 0.55), r: G.rm * 1.62 };
      if (cal >= 0.12) G.sleeves = [0.18, 0.34, 0.74, 0.88].map((f) => G.y0 + L * f);
      G.muzzle = { y0: y1 - 0.06, r: G.rm * 1.1 };
    } else G.muzzle = { y0: y1 - 0.08, r: G.rm * 1.25 };
  }
  GV_LAYOUT.set(d, G);
  return G;
}
// the barrel's radius at yy
function gunR(G, yy) { return G.rb + (G.rm - G.rb) * clamp((yy - G.y0) / (G.y1 - G.y0 || 1), 0, 1); }
function gvGunPath(ctx, d, x, y) {
  const G = gunLayout(d), B = G.mant || G.box;
  if (B) ctx.rect(x - B.hx, y + B.y0, B.hx * 2, B.y1 - B.y0);
  for (const [bx] of G.barrels) { ctx.moveTo(x + bx - G.rb, y + G.y0); ctx.lineTo(x + bx - G.rm, y + G.y1); ctx.lineTo(x + bx + G.rm, y + G.y1); ctx.lineTo(x + bx + G.rb, y + G.y0); ctx.closePath(); }
  if (G.post) ctx.rect(x, y + G.ty - G.post.r, G.post.x1, G.post.r * 2);
}
// a band round the barrel (a brake, an evacuator, a sleeve's clamp), from y0 to y1 at radius r
function gvBand(ctx, lw, x, y0, y1, r, col) {
  ctx.fillStyle = col; ctx.fillRect(x - r, y0, r * 2, y1 - y0);
  ctx.lineWidth = lw * 0.6; ctx.strokeStyle = GV_INK; ctx.strokeRect(x - r, y0, r * 2, y1 - y0);
}
function gvGun(ctx, p, lw) {
  if (p.def.ship && p.def.style === 'naval') { nvGunDraw(ctx, p, lw); return; } // [WP16d]
  const d = p.def, G = gunLayout(d), x = p.x, y = p.y;
  if (G.post) { // the pintle's post down to the roof, and its foot
    ctx.fillStyle = '#3a3f45'; ctx.fillRect(x, y + G.ty - G.post.r, G.post.x1 - 0.03, G.post.r * 2);
    ctx.fillRect(x + G.post.x1 - 0.04, y + G.ty - 0.12, 0.04, 0.24);
    ctx.lineWidth = lw * 0.6; ctx.strokeStyle = GV_INK; ctx.strokeRect(x, y + G.ty - G.post.r, G.post.x1 - 0.03, G.post.r * 2);
  }
  // the barrels, lit along one side
  for (const [bx] of G.barrels) {
    const X = x + bx;
    ctx.beginPath(); ctx.moveTo(X - G.rb, y + G.y0); ctx.lineTo(X - G.rm, y + G.y1); ctx.lineTo(X + G.rm, y + G.y1); ctx.lineTo(X + G.rb, y + G.y0); ctx.closePath();
    ctx.fillStyle = GV_GUN; ctx.fill(); ctx.lineWidth = lw * 0.7; ctx.strokeStyle = GV_INK; ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.13)';
    ctx.beginPath(); ctx.moveTo(X - G.rb * 0.7, y + G.y0); ctx.lineTo(X - G.rm * 0.7, y + G.y1); ctx.lineTo(X - G.rm * 0.25, y + G.y1); ctx.lineTo(X - G.rb * 0.25, y + G.y0); ctx.closePath(); ctx.fill();
    if (G.jacket) gvBand(ctx, lw, X, y + G.jacket.y0, y + G.jacket.y1, G.jacket.r, '#3d4349');
    if (G.hider) { gvBand(ctx, lw, X, y + G.hider.y0, y + G.y1, G.hider.r, '#26292d'); ctx.fillStyle = '#0e1012'; for (const f of [0.3, 0.62]) ctx.fillRect(X - G.hider.r * 0.3, y + G.hider.y0 + (G.y1 - G.hider.y0) * f, G.hider.r * 0.6, (G.y1 - G.hider.y0) * 0.16); }
  }
  if (G.sleeves) for (const yy of G.sleeves) gvBand(ctx, lw, x, y + yy - 0.03, y + yy + 0.03, gunR(G, yy) * 1.12, '#262a2e');
  if (G.evac) { // the bore evacuator: a fat barrel section, tapered at both ends
    const E = G.evac, r0 = gunR(G, E.y0);
    ctx.beginPath(); ctx.moveTo(x - r0, y + E.y0); ctx.lineTo(x - E.r, y + E.y0 + 0.06); ctx.lineTo(x - E.r, y + E.y1 - 0.06); ctx.lineTo(x - r0 * 0.95, y + E.y1);
    ctx.lineTo(x + r0 * 0.95, y + E.y1); ctx.lineTo(x + E.r, y + E.y1 - 0.06); ctx.lineTo(x + E.r, y + E.y0 + 0.06); ctx.lineTo(x + r0, y + E.y0); ctx.closePath();
    ctx.fillStyle = '#353a40'; ctx.fill(); ctx.lineWidth = lw * 0.6; ctx.strokeStyle = GV_INK; ctx.stroke();
  }
  if (G.brake) { // the muzzle brake: two baffles with their ports
    const B = G.brake, L = G.y1 - B.y0;
    gvBand(ctx, lw, x, y + B.y0, y + G.y1, B.r, '#2a2e33');
    ctx.fillStyle = '#0c0e10'; for (const f of [0.2, 0.58]) ctx.fillRect(x - B.r * 1.01, y + B.y0 + L * f, B.r * 2.02, L * 0.22);
  }
  if (G.muzzle) gvBand(ctx, lw, x, y + G.muzzle.y0, y + G.y1, G.muzzle.r, '#2a2e33');
  if (G.box) { // a receiver, housing or cradle
    const B = G.box, quad = G.st === 'quad';
    ctx.fillStyle = quad ? gvFill(ctx, y + B.y0, y + B.y1, x - B.hx, x + B.hx) : '#3c4248'; ctx.fillRect(x - B.hx, y + B.y0, B.hx * 2, B.y1 - B.y0);
    ctx.lineWidth = lw * 0.7; ctx.strokeStyle = GV_INK; ctx.strokeRect(x - B.hx, y + B.y0, B.hx * 2, B.y1 - B.y0);
    ctx.fillStyle = 'rgba(255,255,255,0.1)'; ctx.fillRect(x - B.hx, y + B.y0, B.hx * 0.5, B.y1 - B.y0);
    if (!G.post && G.st !== 'mg') { ctx.fillStyle = 'rgba(10,12,14,0.6)'; ctx.fillRect(x - B.hx * 0.6, y + B.y0 + (B.y1 - B.y0) * 0.55, B.hx * 1.2, (B.y1 - B.y0) * 0.08); }
  }
  if (G.can) { const C = G.can; ctx.fillStyle = '#4f5838'; ctx.fillRect(x + C.x0, y + C.y0, C.x1 - C.x0, C.y1 - C.y0); ctx.lineWidth = lw * 0.6; ctx.strokeStyle = GV_INK; ctx.strokeRect(x + C.x0, y + C.y0, C.x1 - C.x0, C.y1 - C.y0); }
  if (G.grip) { ctx.lineWidth = Math.max(lw, 0.025); ctx.strokeStyle = '#22262a'; ctx.beginPath(); ctx.moveTo(x - 0.07, y + G.grip + 0.07); ctx.lineTo(x - 0.07, y + G.grip); ctx.lineTo(x + 0.07, y + G.grip); ctx.lineTo(x + 0.07, y + G.grip + 0.07); ctx.stroke(); }
  if (G.mant) { // the mantlet: cast and rounded, or a flat plate with chamfered corners; in the armour's paint
    const M = G.mant, l = x - M.hx, r = x + M.hx, b = y + M.y0, t = y + M.y1, c = M.round ? M.hx * 0.55 : M.hx * 0.25;
    ctx.beginPath(); ctx.moveTo(l, b); ctx.lineTo(r, b); ctx.lineTo(r, t - c);
    if (M.round) ctx.quadraticCurveTo(r, t, r - c, t); else ctx.lineTo(r - c, t);
    ctx.lineTo(l + c, t);
    if (M.round) ctx.quadraticCurveTo(l, t, l, t - c); else ctx.lineTo(l, t - c);
    ctx.closePath();
    ctx.fillStyle = gvFill(ctx, b, t, l, r); ctx.fill();
    ctx.lineWidth = lw; ctx.strokeStyle = GV_INK; ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,236,0.14)'; ctx.fillRect(l + M.hx * 0.15, b, M.hx * 0.25, M.y1 - M.y0);
    gvRivets(ctx, [[l + M.hx * 0.3, t - c * 0.7], [r - M.hx * 0.3, t - c * 0.7], [l + M.hx * 0.3, b + 0.06], [r - M.hx * 0.3, b + 0.06]], Math.min(0.025, M.hx * 0.08));
    if (M.round) { ctx.fillStyle = '#121518'; ctx.fillRect(r - M.hx * 0.42, t - 0.03, M.hx * 0.22, 0.03); } // the sight's port
  }
}

// ---- launchers (tlaunch): the trunnion, the post under it (down to the base, +x), the frame that elevates and the rounds
// (each a store: drawn while loaded; per: rounds in one store). kind: msl (a missile on a rail), can (a round canister),
// box (a square one), tube (an artillery rocket in its tube), cap (a rocket pod's cell, its lid on).
function launchLayout(d) {
  let L = GV_LAYOUT.get(d);
  if (L) return L;
  const w = d.w, h = d.h, D = d.depth || w, ty = -h / 2 + ((d.aim && d.aim.pivot) || 0.3) * h, y0 = -h / 2 + 0.05, y1 = h / 2 - 0.02, T = d.type, R = [];
  L = { ty, rounds: R, post: { x1: w / 2, r: Math.min(0.06, w * 0.09) }, frame: null, per: 1 };
  if (T === 'atgmWire') {
    L.frame = [{ x0: 0.03, x1: 0.08, y0: y0 + 0.05, y1: y1 - 0.05, hz: 0.045 }];
    R.push({ k: 'msl', x: -0.05, z: 0, r: 0.065, y0: y0 + 0.08, y1, fin: 0.12 });
  } else if (T === 'atgmTube' || T === 'atgmTop') {
    const top = T === 'atgmTop', r = top ? 0.085 : 0.13, z = top ? 0.13 : 0.21;
    L.frame = [{ x0: -0.02, x1: 0.1, y0: ty - 0.22, y1: ty + 0.25, hz: D * 0.42 }];
    if (top) L.frame.push({ x0: -0.25, x1: -0.02, y0: ty - 0.12, y1: ty + 0.14, hz: 0.08, z: 0, sight: true }); // its sight unit, between the tubes
    for (const s of [-1, 1]) R.push({ k: 'can', x: -r - 0.04, z: s * z, r, y0, y1 });
  } else if (T === 'samIR') {
    L.frame = [{ x0: -0.04, x1: 0.06, y0: ty - 0.3, y1: ty + 0.3, hz: D * 0.47 }];
    for (const a of [-1, 1]) for (const s of [-1, 1]) R.push({ k: 'box', x: -0.08 + a * 0.19, z: s * 0.24, hx: 0.15, hz: 0.16, y0, y1 });
  } else if (T === 'samCmd') {
    L.frame = [{ x0: 0.0, x1: 0.09, y0: y0 + 0.2, y1: y1 - 0.25, hz: D * 0.4 }];
    for (const s of [-1, 1]) R.push({ k: 'msl', x: -0.13, z: s * 0.33, r: 0.1, y0: y0 + 0.05, y1, fin: 0.24 });
  } else if (T === 'samLong') {
    L.frame = [{ x0: -0.9, x1: 0.9, y0: ty - 0.35, y1: ty + 0.35, hz: D * 0.48 }];
    for (const a of [-1, 1]) for (const s of [-1, 1]) R.push({ k: 'box', x: a * 0.45, z: s * 0.43, hx: 0.42, hz: 0.41, y0, y1 });
  } else if (T === 'mlrsPod') {
    L.frame = [{ x0: -0.88, x1: 0.88, y0: -h / 2 + 0.02, y1: y1 - 0.06, hz: D * 0.46, pod: true }];
    for (const a of [-1, 1]) for (const z of [-0.52, 0, 0.52]) R.push({ k: 'cap', x: a * 0.42, z, r: 0.2, y0: y1 - 0.06, y1 });
  } else { // rocket rails (mlrsLight) and anything else: a pack of tubes, a row of rockets to a store
    const nr = 4, nc = Math.max(1, Math.round((d.weapon && d.weapon.ammo ? d.weapon.ammo : 16) / nr));
    L.frame = [{ x0: -w * 0.42, x1: w * 0.42, y0: y0 + h * 0.1, y1: y0 + h * 0.2, hz: D * 0.46 }, { x0: -w * 0.42, x1: w * 0.42, y0: y1 - h * 0.25, y1: y1 - h * 0.17, hz: D * 0.46 }];
    L.tubes = { r: Math.min(0.075, (w * 0.84) / nr / 2), y0, y1, xs: [], zs: [] };
    for (let i = 0; i < nr; i++) L.tubes.xs.push(-w * 0.42 + ((w * 0.84) * (i + 0.5)) / nr);
    for (let j = 0; j < nc; j++) L.tubes.zs.push(-D * 0.42 + ((D * 0.84) * (j + 0.5)) / nc);
    L.per = nc;
    for (const xx of L.tubes.xs) R.push({ k: 'tube', x: xx, zs: L.tubes.zs, r: L.tubes.r * 0.8, y0: y1 - 0.32, y1: y1 + 0.02 }); // (the rockets' noses in the tubes' mouths)
  }
  GV_LAYOUT.set(d, L);
  return L;
}
function gvLaunchPath(ctx, d, x, y) {
  const L = launchLayout(d);
  for (const F of L.frame || []) ctx.rect(x + F.x0, y + F.y0, F.x1 - F.x0, F.y1 - F.y0);
  for (const q of L.rounds) { const hx = q.hx || q.r; ctx.rect(x + q.x - hx, y + q.y0, hx * 2, q.y1 - q.y0); }
  if (L.tubes) for (const xx of L.tubes.xs) ctx.rect(x + xx - L.tubes.r, y + L.tubes.y0, L.tubes.r * 2, L.tubes.y1 - L.tubes.y0);
  ctx.rect(x, y + L.ty - L.post.r, L.post.x1, L.post.r * 2);
}
function gvLaunch(ctx, p, lw) {
  const d = p.def, L = launchLayout(d), x = p.x, y = p.y, n = p.ammo == null ? Infinity : p.ammo, sam = d.style === 'sam';
  ctx.lineWidth = lw * 0.7; ctx.strokeStyle = GV_INK;
  ctx.fillStyle = '#3a3f45'; ctx.fillRect(x, y + L.ty - L.post.r, L.post.x1, L.post.r * 2); ctx.strokeRect(x, y + L.ty - L.post.r, L.post.x1, L.post.r * 2); // the post
  if (L.tubes) { // the tube pack, the mouths dark
    const T = L.tubes;
    for (const xx of T.xs) {
      ctx.fillStyle = gvTone(-0.12); ctx.fillRect(x + xx - T.r, y + T.y0, T.r * 2, T.y1 - T.y0); ctx.strokeRect(x + xx - T.r, y + T.y0, T.r * 2, T.y1 - T.y0);
      ctx.fillStyle = 'rgba(255,255,236,0.12)'; ctx.fillRect(x + xx - T.r * 0.7, y + T.y0, T.r * 0.4, T.y1 - T.y0);
    }
  }
  for (const F of L.frame || []) {
    ctx.fillStyle = F.pod ? gvFill(ctx, y + F.y0, y + F.y1, x + F.x0, x + F.x1) : F.sight ? '#3a4046' : gvTone(-0.06);
    ctx.fillRect(x + F.x0, y + F.y0, F.x1 - F.x0, F.y1 - F.y0); ctx.strokeRect(x + F.x0, y + F.y0, F.x1 - F.x0, F.y1 - F.y0);
    if (F.sight) { ctx.fillStyle = '#16303f'; ctx.fillRect(x + F.x0 + 0.04, y + F.y1 - 0.06, F.x1 - F.x0 - 0.08, 0.05); }
    if (F.pod) { ctx.fillStyle = 'rgba(12,14,10,0.45)'; for (const f of [0.25, 0.5, 0.75]) ctx.fillRect(x + F.x0, y + F.y0 + (F.y1 - F.y0) * f, F.x1 - F.x0, 0.03); }
  }
  L.rounds.forEach((q, i) => {
    const on = i * L.per < n;
    if (q.k === 'msl') {
      if (!on) return;
      const X = x + q.x, r = q.r, tip = y + q.y1, tail = y + q.y0; // a missile: body, nose, the cruciform fins at the tail and wings forward
      ctx.fillStyle = sam ? '#e6e8e3' : '#56603f';
      ctx.beginPath(); ctx.moveTo(X - r, tail); ctx.lineTo(X - r, tip - r * 3); ctx.quadraticCurveTo(X - r, tip, X, tip); ctx.quadraticCurveTo(X + r, tip, X + r, tip - r * 3); ctx.lineTo(X + r, tail); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = sam ? '#c9ccc4' : '#454d32';
      for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(X + s * r, tail + 0.02); ctx.lineTo(X + s * (r + q.fin), tail); ctx.lineTo(X + s * (r + q.fin), tail + q.fin * 0.9); ctx.lineTo(X + s * r, tail + q.fin * 1.6); ctx.closePath(); ctx.fill(); ctx.stroke(); }
      ctx.fillStyle = sam ? '#c23b2c' : '#d8c23a'; ctx.fillRect(X - r, tip - r * 4.2, r * 2, r * 0.5);
    } else if (q.k === 'can' || q.k === 'box') {
      const hx = q.hx || q.r, X = x + q.x;
      ctx.fillStyle = on ? (sam ? '#8a9179' : gvTone(-0.04)) : '#1f2326';
      ctx.fillRect(X - hx, y + q.y0, hx * 2, q.y1 - q.y0); ctx.strokeRect(X - hx, y + q.y0, hx * 2, q.y1 - q.y0);
      ctx.fillStyle = 'rgba(12,14,10,0.55)'; for (const f of [0.08, 0.92]) ctx.fillRect(X - hx, y + q.y0 + (q.y1 - q.y0) * f - 0.025, hx * 2, 0.05); // the end rings
      if (on) { ctx.fillStyle = 'rgba(255,255,236,0.14)'; ctx.fillRect(X - hx * 0.75, y + q.y0, hx * 0.35, q.y1 - q.y0); }
    } else if (q.k === 'cap') {
      ctx.fillStyle = on ? gvTone(0.06) : '#121416'; ctx.fillRect(x + q.x - q.r, y + q.y0, q.r * 2, q.y1 - q.y0); ctx.strokeRect(x + q.x - q.r, y + q.y0, q.r * 2, q.y1 - q.y0);
    } else if (q.k === 'tube' && on) {
      ctx.fillStyle = '#7b7f6a'; ctx.beginPath(); ctx.moveTo(x + q.x - q.r, y + q.y0); ctx.lineTo(x + q.x - q.r, y + q.y1 - q.r); ctx.lineTo(x + q.x, y + q.y1); ctx.lineTo(x + q.x + q.r, y + q.y1 - q.r); ctx.lineTo(x + q.x + q.r, y + q.y0); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
  });
}

// ---- radars (tradar): a search antenna turning on a mast (flight only, so the hangar stays still), or a tracking dish
// that aims (yaw and pitch at its trunnion) on its pedestal.
function radarLayout(d) {
  if (d.ship) return nvRadarLay(d); // [WP16d] (the naval radars' own)
  let R = GV_LAYOUT.get(d);
  if (R) return R;
  const w = d.w, h = d.h, D = d.depth || w, track = d.style === 'track' || !!d.trackRadar;
  if (track) {
    const ty = -h / 2 + ((d.aim && d.aim.pivot) || 0.3) * h, dr = Math.min(w, D) * 0.42;
    R = { track, ty, post: { x1: w / 2, r: 0.07 }, dish: { y: ty + 0.2, r: dr, deep: dr * 0.38 }, feed: ty + 0.2 + dr * 0.95 };
  } else R = { track, mast: { y0: -h / 2, y1: h / 2 - 0.3, r: Math.min(0.07, D * 0.18) }, ant: { y: h / 2 - 0.2, hw: w / 2 - 0.02, hh: 0.17, deep: Math.min(0.14, D * 0.35) } };
  GV_LAYOUT.set(d, R);
  return R;
}
function gvRadarPath(ctx, d, x, y) {
  const R = radarLayout(d);
  if (R.track) { ctx.rect(x, y + R.ty - R.post.r, R.post.x1, R.post.r * 2); ctx.rect(x - R.dish.r, y + R.dish.y - 0.04, R.dish.r * 2, R.dish.deep + 0.08); return; }
  ctx.rect(x - R.mast.r, y + R.mast.y0, R.mast.r * 2, R.mast.y1 - R.mast.y0); ctx.rect(x - R.ant.hw, y + R.ant.y - R.ant.hh, R.ant.hw * 2, R.ant.hh * 2);
}
function gvRadar(ctx, p, lw) {
  if (p.def.ship) { nvRadarDraw(ctx, p, lw); return; } // [WP16d]
  const d = p.def, R = radarLayout(d), x = p.x, y = p.y;
  ctx.lineWidth = lw * 0.7; ctx.strokeStyle = GV_INK;
  if (R.track) { // pedestal, the yoke, the dish (its rim towards +y) and the feed on its struts
    ctx.fillStyle = '#3a3f45'; ctx.fillRect(x, y + R.ty - R.post.r, R.post.x1, R.post.r * 2); ctx.strokeRect(x, y + R.ty - R.post.r, R.post.x1, R.post.r * 2);
    ctx.fillRect(x + R.post.x1 - 0.05, y + R.ty - 0.18, 0.05, 0.36);
    const S = R.dish, yd = y + S.y;
    ctx.beginPath(); ctx.moveTo(x - S.r, yd + S.deep); ctx.quadraticCurveTo(x, yd - S.deep * 0.9, x + S.r, yd + S.deep); ctx.lineTo(x + S.r * 0.92, yd + S.deep * 1.1); ctx.quadraticCurveTo(x, yd - S.deep * 0.6, x - S.r * 0.92, yd + S.deep * 1.1); ctx.closePath();
    ctx.fillStyle = '#c4cbd3'; ctx.fill(); ctx.stroke();
    ctx.lineWidth = Math.max(lw * 0.6, 0.015); ctx.beginPath(); ctx.moveTo(x - S.r * 0.8, yd + S.deep); ctx.lineTo(x, y + R.feed); ctx.lineTo(x + S.r * 0.8, yd + S.deep); ctx.stroke();
    ctx.fillStyle = '#2b2f34'; ctx.fillRect(x - 0.05, y + R.feed - 0.04, 0.1, 0.08);
    ctx.fillStyle = gvTone(-0.1); ctx.fillRect(x - 0.12, y + R.ty - 0.08, 0.24, 0.16); ctx.strokeRect(x - 0.12, y + R.ty - 0.08, 0.24, 0.16);
    return;
  }
  const M = R.mast, A = R.ant;
  ctx.fillStyle = '#3a3f45'; ctx.fillRect(x - M.r, y + M.y0, M.r * 2, M.y1 - M.y0); ctx.strokeRect(x - M.r, y + M.y0, M.r * 2, M.y1 - M.y0);
  ctx.fillStyle = gvTone(-0.1); ctx.fillRect(x - M.r * 2.4, y + M.y0, M.r * 4.8, 0.08); ctx.strokeRect(x - M.r * 2.4, y + M.y0, M.r * 4.8, 0.08);
  ctx.fillRect(x - M.r * 1.6, y + M.y1 - 0.06, M.r * 3.2, A.y - A.hh - M.y1 + 0.08); // the turntable
  ctx.beginPath(); ctx.moveTo(x - A.hw, y + A.y - A.hh); ctx.quadraticCurveTo(x, y + A.y - A.hh * 0.4, x + A.hw, y + A.y - A.hh); ctx.lineTo(x + A.hw, y + A.y + A.hh);
  ctx.quadraticCurveTo(x, y + A.y + A.hh * 1.6, x - A.hw, y + A.y + A.hh); ctx.closePath();
  ctx.fillStyle = '#b9c0c6'; ctx.fill(); ctx.stroke();
  ctx.strokeStyle = 'rgba(20,24,30,0.45)'; ctx.lineWidth = lw * 0.5; ctx.beginPath();
  for (let i = 1; i < 8; i++) { const xx = x - A.hw + (A.hw * 2 * i) / 8; ctx.moveTo(xx, y + A.y - A.hh * 0.8); ctx.lineTo(xx, y + A.y + A.hh * 0.9); }
  ctx.stroke();
}

// ---- kit (tkit), by style: engines, crew seats, racks, the autoloader, the troop bay and fuel cell (inner: inside a hull
// or turret), sights, smoke dischargers, reactive bricks, skirts, plates and slat cages
const GV_CREW = { driver: '#ffb547', gunner: '#ff7a5c', commander: '#62d0ff', loader: '#9cdc6a', radio: '#c8a6ff' };
function gvKitPath(ctx, d, x, y) {
  const w = d.w, h = d.h;
  if (d.style === 'smoke') { ctx.rect(x - w / 2, y - h / 2, w, h * 0.3); for (const s of [-1, 0, 1]) ctx.rect(x + s * w * 0.28 - w * 0.12, y - h * 0.25, w * 0.24, h * 0.75); return; }
  ctx.rect(x - w / 2, y - h / 2, w, h);
}
function gvFigure(ctx, x, y, s, col) { // a crewman from the side: helmet, shoulders, a coloured badge
  ctx.fillStyle = '#3d4434'; ctx.fillRect(x - s * 0.24, y - s * 0.5, s * 0.48, s * 0.62);
  ctx.fillStyle = col; ctx.fillRect(x - s * 0.2, y - s * 0.12, s * 0.16, s * 0.12);
  ctx.beginPath(); ctx.arc(x, y + s * 0.3, s * 0.2, 0, TAU); ctx.fillStyle = '#2b2a26'; ctx.fill(); // the padded helmet
  ctx.fillStyle = '#d8b48f'; ctx.fillRect(x + s * 0.06, y + s * 0.2, s * 0.12, s * 0.12);
}
function gvShell(ctx, x, y, r, len, tip) { // a round standing up: its brass case and coloured tip
  ctx.fillStyle = '#c9a24a'; ctx.fillRect(x - r, y, r * 2, len * 0.62);
  ctx.fillStyle = tip; ctx.beginPath(); ctx.moveTo(x - r * 0.85, y + len * 0.62); ctx.lineTo(x - r * 0.6, y + len * 0.92); ctx.lineTo(x, y + len); ctx.lineTo(x + r * 0.6, y + len * 0.92); ctx.lineTo(x + r * 0.85, y + len * 0.62); ctx.closePath(); ctx.fill();
}
function gvKit(ctx, p, lw) {
  const d = p.def, x = p.x, y = p.y, w = d.w, h = d.h, l = x - w / 2, r = x + w / 2, b = y - h / 2, t = y + h / 2, st = d.style;
  ctx.lineWidth = lw * 0.7; ctx.strokeStyle = GV_INK;
  if (d.inner) { ctx.fillStyle = '#2b3035'; ctx.fillRect(l, b, w, h); } // (the compartment round it, so its 3D box is not bare)
  if (DR_KIT.has(st)) { drKit(ctx, p, lw); return; } // (the big update's counter-drone kit and drone bays)
  if (CV_KIT.has(st)) { cvKit(ctx, p, lw); return; } // [C1] (a carrier's flight deck and Hangar Deck)
  if (SH_KIT.has(st)) { shKit(ctx, p, lw); return; } // [WP2] (the ships update's wheelhouse, propeller and rudder)
  if (NV_KIT.has(st)) { nvKit(ctx, p, lw); return; } // [WP9] (the ships update's naval weapons)
  switch (st) {
    case 'engine': {
      const turb = d.engine && d.engine.fuel === 'turbine';
      ctx.fillStyle = '#4b5157'; ctx.fillRect(l, b, w, h * 0.6); ctx.strokeRect(l, b, w, h * 0.6); // the crankcase (a turbine: its gearbox)
      if (turb) {
        ctx.fillStyle = '#6d747b'; ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(l + w * 0.08, b + h * 0.35, w * 0.84, h * 0.5, h * 0.25); else ctx.rect(l + w * 0.08, b + h * 0.35, w * 0.84, h * 0.5); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#8a5a3a'; ctx.fillRect(l + w * 0.6, b + h * 0.38, w * 0.08, h * 0.44);
      } else {
        ctx.fillStyle = '#5d646b'; for (let i = 0; i < 6; i++) { const cx = l + w * (0.12 + i * 0.13); ctx.fillRect(cx, b + h * 0.6, w * 0.1, h * 0.26); ctx.strokeRect(cx, b + h * 0.6, w * 0.1, h * 0.26); } // its cylinders
        ctx.lineWidth = Math.max(lw, h * 0.05); ctx.strokeStyle = '#8a5a3a'; ctx.beginPath(); ctx.moveTo(l + w * 0.1, b + h * 0.55); ctx.lineTo(r - w * 0.12, b + h * 0.55); ctx.stroke(); // the exhaust manifold
      }
      ctx.beginPath(); ctx.arc(l + w * 0.1, b + h * 0.3, h * 0.22, 0, TAU); ctx.fillStyle = '#2b3035'; ctx.fill(); ctx.lineWidth = lw * 0.7; ctx.strokeStyle = GV_INK; ctx.stroke(); // the fan
      ctx.fillStyle = '#3a3f45'; ctx.fillRect(r - w * 0.16, b, w * 0.16, h * 0.45); ctx.strokeRect(r - w * 0.16, b, w * 0.16, h * 0.45);
      break;
    }
    case 'seat': {
      ctx.fillStyle = '#353a33'; ctx.fillRect(l + w * 0.1, b, w * 0.8, h * 0.12); ctx.fillRect(l + w * 0.12, b + h * 0.12, w * 0.12, h * 0.55); // the seat's frame and back
      ctx.fillStyle = '#4a5240'; ctx.fillRect(l + w * 0.12, b + h * 0.12, w * 0.55, h * 0.1);
      gvFigure(ctx, x - w * 0.08, y + h * 0.02, h * 0.55, GV_CREW[d.seat] || '#ffb547');
      ctx.lineWidth = lw * 0.5; ctx.strokeStyle = 'rgba(8,11,16,0.6)'; ctx.strokeRect(l, b, w, h);
      break;
    }
    case 'rack': {
      const wet = d.rack && d.rack.cook < 1;
      ctx.fillStyle = wet ? '#4b5a66' : '#3b3f38'; ctx.fillRect(l, b, w, h); ctx.strokeRect(l, b, w, h);
      const n = Math.max(3, Math.round(w / 0.13));
      for (let i = 0; i < n; i++) gvShell(ctx, l + (w * (i + 0.5)) / n, b + h * 0.08, w / n * 0.32, h * 0.82, i % 3 ? '#2b2f34' : '#c23b2c');
      ctx.fillStyle = wet ? 'rgba(127,184,255,0.25)' : 'rgba(0,0,0,0.25)'; ctx.fillRect(l, b + h * 0.3, w, h * 0.08);
      break;
    }
    case 'loader': { // the carousel under the turret floor: rounds lying in their cassettes
      ctx.fillStyle = '#3b3f38'; ctx.fillRect(l, b, w, h); ctx.strokeRect(l, b, w, h);
      for (let i = 0; i < 8; i++) { const cx = l + w * (0.08 + i * 0.12); ctx.beginPath(); ctx.arc(cx, y, h * 0.2, 0, TAU); ctx.fillStyle = '#c9a24a'; ctx.fill(); ctx.beginPath(); ctx.arc(cx, y, h * 0.08, 0, TAU); ctx.fillStyle = '#5b4a2a'; ctx.fill(); }
      ctx.fillStyle = '#5d646b'; ctx.fillRect(l, b, w, h * 0.12); ctx.fillRect(l, t - h * 0.12, w, h * 0.12);
      break;
    }
    case 'troops': {
      ctx.fillStyle = '#353a33'; ctx.fillRect(l, b, w, h * 0.12); ctx.fillRect(l, b + h * 0.12, w, h * 0.22); ctx.strokeRect(l, b, w, h);
      for (const f of [0.18, 0.5, 0.82]) gvFigure(ctx, l + w * f, b + h * 0.58, h * 0.5, '#7ed46a');
      break;
    }
    case 'cell': {
      ctx.fillStyle = '#4c5a3a'; ctx.fillRect(l, b, w, h); ctx.strokeRect(l, b, w, h);
      ctx.fillStyle = 'rgba(255,255,236,0.12)'; ctx.fillRect(l, b + h * 0.75, w, h * 0.12);
      ctx.fillStyle = '#2c3036'; ctx.fillRect(r - w * 0.3, t - h * 0.08, w * 0.18, h * 0.08);
      ctx.fillStyle = '#ffd23f'; ctx.beginPath(); ctx.moveTo(x, y + h * 0.2); ctx.quadraticCurveTo(x + w * 0.16, y - h * 0.05, x, y - h * 0.15); ctx.quadraticCurveTo(x - w * 0.16, y - h * 0.05, x, y + h * 0.2); ctx.fill();
      break;
    }
    case 'sight': { // an armoured box with its window to the front (+x)
      ctx.fillStyle = gvFill(ctx, b, t, l, r); ctx.fillRect(l, b, w, h * 0.85); ctx.strokeRect(l, b, w, h * 0.85);
      ctx.fillStyle = gvTone(-0.15); ctx.fillRect(l - w * 0.02, b + h * 0.85, w * 1.04, h * 0.15); ctx.strokeRect(l - w * 0.02, b + h * 0.85, w * 1.04, h * 0.15);
      const thermal = !!d.thermal;
      ctx.fillStyle = thermal ? '#0f1416' : '#16303f'; ctx.fillRect(r - w * 0.2, b + h * 0.25, w * 0.2, h * (thermal ? 0.45 : 0.35));
      ctx.fillStyle = thermal ? 'rgba(255,90,60,0.5)' : 'rgba(127,216,255,0.5)'; ctx.fillRect(r - w * 0.12, b + h * 0.32, w * 0.08, h * 0.12);
      break;
    }
    case 'smoke': { // dischargers on a bracket, angled up and forward
      ctx.fillStyle = gvTone(-0.12); ctx.fillRect(l, b, w, h * 0.3); ctx.strokeRect(l, b, w, h * 0.3);
      for (const s of [-1, 0, 1]) {
        const cx = x + s * w * 0.28;
        ctx.save(); ctx.translate(cx, b + h * 0.25); ctx.rotate(-0.45);
        ctx.fillStyle = gvTone(-0.04); ctx.fillRect(-w * 0.1, 0, w * 0.2, h * 0.68); ctx.strokeRect(-w * 0.1, 0, w * 0.2, h * 0.68);
        ctx.fillStyle = '#121416'; ctx.fillRect(-w * 0.07, h * 0.6, w * 0.14, h * 0.08);
        ctx.restore();
      }
      break;
    }
    case 'era': { // reactive bricks, bolted down
      ctx.fillStyle = gvFill(ctx, b, t, l, r); ctx.fillRect(l, b, w, h); ctx.strokeRect(l, b, w, h);
      ctx.strokeStyle = 'rgba(10,12,8,0.6)'; ctx.beginPath(); for (let i = 1; i < 4; i++) { ctx.moveTo(l + (w * i) / 4, b); ctx.lineTo(l + (w * i) / 4, t); } ctx.moveTo(l, y); ctx.lineTo(r, y); ctx.stroke();
      gvRivets(ctx, Array.from({ length: 4 }, (_, i) => [l + (w * (i + 0.5)) / 4, t - h * 0.2]), Math.min(0.025, h * 0.08));
      break;
    }
    case 'skirt': { // panels hung on the fender, bolted along the top, a rubber edge at the foot
      ctx.fillStyle = gvFill(ctx, b, t, l, r); ctx.fillRect(l, b, w, h);
      gvShade(ctx, l, r, b, t);
      const n = Math.max(1, Math.round(w / 1.1));
      ctx.strokeStyle = 'rgba(10,12,8,0.6)'; ctx.beginPath(); for (let i = 1; i < n; i++) { ctx.moveTo(l + (w * i) / n, b + h * 0.1); ctx.lineTo(l + (w * i) / n, t); } ctx.stroke();
      ctx.fillStyle = '#25282b'; ctx.fillRect(l, b, w, h * 0.1);
      gvRivets(ctx, gvAlong(l, t - h * 0.1, r, t - h * 0.1, 0.28, 0.1), Math.min(0.024, h * 0.04));
      gvGrime(ctx, l, r, b, t, 0.45, 0.6);
      ctx.lineWidth = lw * 0.7; ctx.strokeStyle = GV_INK; ctx.strokeRect(l, b, w, h);
      break;
    }
    case 'plate': {
      ctx.fillStyle = gvFill(ctx, b, t, l, r); ctx.fillRect(l, b, w, h); ctx.strokeRect(l, b, w, h);
      gvRivets(ctx, gvAlong(l, y, r, y, 0.25, 0.08), Math.min(0.022, h * 0.4));
      break;
    }
    case 'slat': { // a cage of bars on posts
      ctx.lineWidth = Math.max(lw, 0.035); ctx.strokeStyle = gvTone(-0.18); ctx.beginPath();
      for (let i = 0; i <= 7; i++) { const yy = b + 0.03 + ((h - 0.06) * i) / 7; ctx.moveTo(l, yy); ctx.lineTo(r, yy); }
      ctx.stroke();
      ctx.lineWidth = Math.max(lw, 0.06); ctx.strokeStyle = gvTone(-0.3); ctx.beginPath();
      for (let i = 0; i <= 4; i++) { const xx = l + 0.03 + ((w - 0.06) * i) / 4; ctx.moveTo(xx, b); ctx.lineTo(xx, t); }
      ctx.stroke();
      break;
    }
    default:
      ctx.fillStyle = gvFill(ctx, b, t, l, r); ctx.fillRect(l, b, w, h); ctx.strokeRect(l, b, w, h);
  }
}

// ---- the builder's X-ray and armour views
const GV_MOD = { crew: '#ffb547', ammo: '#ff5d5d', engine: '#9fb3c8', fuel: '#ffd23f', troops: '#7ed46a' };
function gvModKind(d) { return d.seat ? 'crew' : d.rack || d.autoload ? 'ammo' : d.engine ? 'engine' : d.troops ? 'troops' : d.module === 'fuel' ? 'fuel' : 'engine'; }
// an icon in a box of size s at (x, y): a helmet (crew), a shell (ammo), a piston (engine), a drop (fuel), two soldiers (troops)
function gvIcon(ctx, k, x, y, s) {
  ctx.fillStyle = 'rgba(12,14,18,0.85)'; ctx.strokeStyle = 'rgba(12,14,18,0.85)'; ctx.lineWidth = s * 0.08;
  ctx.beginPath();
  if (k === 'crew') { ctx.arc(x, y - s * 0.05, s * 0.3, 0, Math.PI); ctx.closePath(); ctx.fill(); ctx.fillRect(x - s * 0.4, y - s * 0.1, s * 0.8, s * 0.1); }
  else if (k === 'ammo') { ctx.rect(x - s * 0.12, y - s * 0.38, s * 0.24, s * 0.45); ctx.moveTo(x - s * 0.12, y + s * 0.07); ctx.lineTo(x, y + s * 0.38); ctx.lineTo(x + s * 0.12, y + s * 0.07); ctx.fill(); }
  else if (k === 'fuel') { ctx.moveTo(x, y + s * 0.38); ctx.quadraticCurveTo(x + s * 0.3, y - s * 0.05, x, y - s * 0.3); ctx.quadraticCurveTo(x - s * 0.3, y - s * 0.05, x, y + s * 0.38); ctx.fill(); }
  else if (k === 'troops') { for (const dx of [-0.17, 0.17]) { ctx.moveTo(x + dx * s + s * 0.1, y + s * 0.2); ctx.arc(x + dx * s, y + s * 0.2, s * 0.1, 0, TAU); ctx.rect(x + dx * s - s * 0.12, y - s * 0.35, s * 0.24, s * 0.42); } ctx.fill(); }
  else { ctx.rect(x - s * 0.22, y + s * 0.05, s * 0.44, s * 0.3); ctx.fill(); ctx.beginPath(); ctx.moveTo(x, y + s * 0.05); ctx.lineTo(x, y - s * 0.2); ctx.stroke(); ctx.beginPath(); ctx.arc(x, y - s * 0.26, s * 0.12, 0, TAU); ctx.stroke(); }
}
function gvBadge(ctx, lw, x, y, w, h, k, on) { // a rounded box in its kind's colour (dashed and empty: built in, replaced by placed parts)
  const c = Math.min(w, h) * 0.22;
  ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x - w / 2, y - h / 2, w, h, c); else ctx.rect(x - w / 2, y - h / 2, w, h);
  if (on) { ctx.globalAlpha *= 0.85; ctx.fillStyle = GV_MOD[k]; ctx.fill(); ctx.globalAlpha /= 0.85; }
  ctx.lineWidth = lw; ctx.strokeStyle = GV_MOD[k]; if (!on) ctx.setLineDash([lw * 3, lw * 2.5]);
  ctx.stroke(); ctx.setLineDash([]);
  if (on) gvIcon(ctx, k, x, y, Math.min(w, h) * 0.8);
}
function gvInner(ctx, p, lw) { gvBadge(ctx, lw, p.x, p.y, p.def.w * 0.92, p.def.h * 0.92, gvModKind(p.def), true); }
// built-in crew, stores, fuel and troops at their places (a host's crew is replaced by any seat placed on it, its stores by
// a rack or autoloader: those draw dashed)
function gvMods(ctx, p, lw, parts) {
  const d = p.def, id = p.id, on = { crew: true, ammo: true };
  if (Array.isArray(parts)) for (const q of parts) if (q.att === id && q.def) { if (q.def.seat) on.crew = false; if (q.def.rack || q.def.autoload) on.ammo = false; }
  for (const m of d.mods) {
    const s = Math.max(0.25, m.r * 1.7), k = GV_MOD[m.k] ? m.k : 'crew';
    gvBadge(ctx, lw, p.x + m.at[0] * d.w, p.y + m.at[1] * d.h, s, s, k, on[m.k] !== false);
  }
}
// a part's quarter turns, seen from inside turned()'s unturned copy of it
function gvRot(q) { const o = Object.getPrototypeOf(q); return (o && o !== Object.prototype && Object.prototype.hasOwnProperty.call(q, 'rot') ? o.rot : q.rot) & 3; }
// armour thickness as a colour: red under 30 mm, yellow at 100, green at 250, blue past 450
function gvMmColour(mm) {
  const S = [[30, 255, 59, 48], [100, 255, 210, 63], [250, 76, 217, 100], [450, 59, 130, 246]];
  if (mm <= S[0][0]) return 'rgb(255,59,48)';
  for (let i = 1; i < S.length; i++) if (mm <= S[i][0]) { const a = S[i - 1], c = S[i], k = (mm - a[0]) / (c[0] - a[0]); return `rgb(${Math.round(a[1] + (c[1] - a[1]) * k)},${Math.round(a[2] + (c[2] - a[2]) * k)},${Math.round(a[3] + (c[3] - a[3]) * k)})`; }
  return 'rgb(59,130,246)';
}
// The armour view: each plate edge 3 px thick in the colour of its thickness against a level shot from the front, back or
// side (a face looking up or down: from above or below), the sides (z faces) as a fill.
function gvArmour(ctx, p, lw) {
  const d = p.def, A = d.armour, mm = p.mm != null ? p.mm : A.mm, k = gvRot(p), x = p.x, y = p.y;
  const eff = (nx, ny, t) => { for (let i = 0; i < k; i++) { const u = nx; nx = -ny; ny = u; } const c = Math.abs(nx) > 0.2 ? Math.abs(nx) : Math.max(Math.abs(ny), 0.2); return t / c; };
  ctx.save();
  if (A.round || d.round) {
    const R = A.round || { f: 1, s: 1, r: 1, t: 1 }, sl = Math.cos((((d.round && d.round.slope) || 0) * Math.PI) / 180) || 1;
    ctx.beginPath(); gvPath(ctx, p); ctx.globalAlpha *= 0.35; ctx.fillStyle = gvMmColour(mm * R.s); ctx.fill(); ctx.globalAlpha /= 0.35;
    ctx.lineWidth = lw * 2.5;
    for (const [s, f] of [[1, R.f], [-1, R.r]]) {
      ctx.save(); ctx.beginPath(); ctx.rect(s > 0 ? x : x - d.w, y - d.h, d.w, d.h * 1.96); ctx.clip();
      ctx.beginPath(); gvPath(ctx, p); ctx.strokeStyle = gvMmColour(mm * f / sl); ctx.stroke(); ctx.restore();
    }
    ctx.beginPath(); ctx.moveTo(x - d.w * 0.3, y + d.h / 2); ctx.lineTo(x + d.w * 0.3, y + d.h / 2); ctx.strokeStyle = gvMmColour(mm * R.t); ctx.stroke();
  } else {
    const P = gvPts(d, x, y), E = A.edge || [1, 1, 1, 1];
    gvPoly(ctx, P); ctx.globalAlpha *= 0.35; ctx.fillStyle = gvMmColour(mm * (A.z != null ? A.z : 1)); ctx.fill(); ctx.globalAlpha /= 0.35;
    ctx.lineWidth = lw * 2.5; ctx.lineCap = 'round';
    for (let i = 0; i < P.length; i++) {
      const [x0, y0] = P[i], [x1, y1] = P[(i + 1) % P.length], L = Math.hypot(x1 - x0, y1 - y0) || 1, open = A.open && A.open.includes(i);
      if (open) continue;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.strokeStyle = gvMmColour(eff((y1 - y0) / L, -(x1 - x0) / L, mm * (E[i] != null ? E[i] : 1))); ctx.stroke();
    }
  }
  ctx.restore();
}

// ---- the dispatch from partPath0 and drawPart0
function gvPath(ctx, p) {
  const d = p.def, x = p.x, y = p.y;
  switch (d.shape) {
    case 'thull': case 'tturret': gvTrace(ctx, gvPts(d, x, y)); break;
    case 'tcast': gvCastPath(ctx, d, x, y); break;
    case 'tring': gvRingPath(ctx, d, x, y); break;
    case 'ttrack': gvTrackPath(ctx, d, x, y); break;
    case 'twheel': { const R = gvWheelR(d); ctx.moveTo(x + R, y); ctx.arc(x, y, R, 0, TAU); break; }
    case 'tgun': gvGunPath(ctx, d, x, y); break;
    case 'tlaunch': gvLaunchPath(ctx, d, x, y); break;
    case 'tradar': gvRadarPath(ctx, d, x, y); break;
    default: gvKitPath(ctx, d, x, y);
  }
}
const GV_ART = { thull: gvHull, tturret: gvTurret, tcast: gvCast, tring: gvRing, ttrack: gvTrack, twheel: gvAWheel, tgun: gvGun, tlaunch: gvLaunch, tradar: gvRadar, tkit: gvKit };
// In X-ray (PartPaint.xray) the armour is a faint fill under its outline, and what is inside (inner parts, built-in crew
// and stores, a gun's breech) is drawn over it; the armour view (PartPaint.armour) colours the plates by thickness.
function gvDraw(ctx, p, lw) {
  const d = p.def, X = PartPaint.xray, art = GV_ART[d.shape] || gvKit;
  if (X && d.inner) { gvInner(ctx, p, lw); return; }
  if (!X) { art(ctx, p, lw); if (PartPaint.armour && d.armour) gvArmour(ctx, p, lw); return; }
  const a = ctx.globalAlpha;
  ctx.globalAlpha = a * 0.25; art(ctx, p, lw); ctx.globalAlpha = a;
  ctx.beginPath(); gvPath(ctx, p); ctx.lineWidth = lw; ctx.strokeStyle = 'rgba(170,205,240,0.9)'; ctx.stroke();
  if (PartPaint.armour && d.armour) gvArmour(ctx, p, lw);
  if (d.shape === 'tgun') { const B = gunLayout(d).breech; if (B) gvBadge(ctx, lw, p.x, p.y + (B.y0 + B.y1) / 2, B.hx * 2, B.y1 - B.y0, 'engine', true); }
  if (d.mods) gvMods(ctx, p, lw, X);
}

// ---- a plated part's other views, for its 3D texture (parts3d.js lays the side view, these and the plan into one
// canvas): seen from above (gvPlan: x along, z across), from the front (gvEnd, end 1: across is -z, as the viewer in
// front sees it) and from behind (end -1: across is +z). Faces of its extruded outline that look up take the plan, those
// that look forward or back the ends, the sides the side view.
function gvPlanned(d) { return d.shape === 'thull' || d.shape === 'tturret' || (d.shape === 'tkit' && d.style !== 'smoke' && d.style !== 'slat'); }
function gvHatch(ctx, lw, x, z, r, k = -0.06) { // a round hatch with its hinge
  ctx.beginPath(); ctx.arc(x, z, r, 0, TAU); ctx.fillStyle = gvTone(k); ctx.fill(); ctx.lineWidth = lw * 0.8; ctx.strokeStyle = 'rgba(10,12,8,0.7)'; ctx.stroke();
  ctx.beginPath(); ctx.arc(x, z, r * 0.78, 0, TAU); ctx.strokeStyle = 'rgba(255,255,236,0.18)'; ctx.stroke();
  ctx.fillStyle = '#2a2d2f'; ctx.fillRect(x - r * 1.05, z - r * 0.25, r * 0.22, r * 0.5);
}
function gvPlan(ctx, p, lw) {
  const d = p.def, w = d.w, D = d.depth || w, l = -w / 2, r = w / 2, n = -D / 2, f = D / 2, st = d.style, ty = d.type;
  ctx.fillStyle = gvFill(ctx, n, f, l, r); ctx.fillRect(l - 0.2, n - 0.2, w + 0.4, D + 0.4);
  ctx.lineWidth = lw; ctx.strokeStyle = 'rgba(10,12,8,0.55)';
  if (d.shape === 'tkit') {
    if (st === 'era') { ctx.beginPath(); for (let i = 1; i < 4; i++) { ctx.moveTo(l + (w * i) / 4, n); ctx.lineTo(l + (w * i) / 4, f); } for (let j = 1; j < 3; j++) { ctx.moveTo(l, n + (D * j) / 3); ctx.lineTo(r, n + (D * j) / 3); } ctx.stroke(); gvRivets(ctx, [[l + w * 0.125, 0], [l + w * 0.375, 0], [l + w * 0.625, 0], [l + w * 0.875, 0]], 0.025); }
    else if (st === 'plate' || st === 'skirt') { gvRivets(ctx, [...gvAlong(l, n + 0.1, r, n + 0.1, 0.3, 0.1), ...gvAlong(l, f - 0.1, r, f - 0.1, 0.3, 0.1)], 0.022); }
    else if (st === 'rack') { const m = Math.max(3, Math.round(w / 0.13)), k = Math.max(2, Math.round(D / 0.15)); ctx.fillStyle = '#c9a24a'; ctx.beginPath(); for (let i = 0; i < m; i++) for (let j = 0; j < k; j++) { const cx = l + (w * (i + 0.5)) / m, cz = n + (D * (j + 0.5)) / k; ctx.moveTo(cx + 0.045, cz); ctx.arc(cx, cz, 0.045, 0, TAU); } ctx.fill(); }
    else if (st === 'engine') { ctx.fillStyle = '#4b5157'; ctx.fillRect(l, n, w, D); ctx.fillStyle = '#5d646b'; for (let i = 0; i < 6; i++) for (const s of [-1, 1]) ctx.fillRect(l + w * (0.12 + i * 0.13), s * D * 0.18 - D * 0.08, w * 0.1, D * 0.16); }
    else if (st === 'sight') { ctx.fillStyle = gvTone(-0.15); ctx.fillRect(l + w * 0.1, n + D * 0.1, w * 0.8, D * 0.8); ctx.strokeRect(l + w * 0.1, n + D * 0.1, w * 0.8, D * 0.8); }
    else if (st === 'cell') { ctx.fillStyle = '#4c5a3a'; ctx.fillRect(l, n, w, D); ctx.fillStyle = '#2c3036'; ctx.beginPath(); ctx.arc(r - w * 0.2, 0, Math.min(w, D) * 0.1, 0, TAU); ctx.fill(); }
    else if (st === 'seat' || st === 'troops') { ctx.fillStyle = '#353a33'; ctx.fillRect(l, n, w, D); ctx.fillStyle = '#2b2a26'; const k = st === 'troops' ? 3 : 1; for (let i = 0; i < k; i++) for (const s of k > 1 ? [-1, 1] : [0]) { ctx.beginPath(); ctx.arc(l + (w * (i + 0.5)) / k, s * D * 0.25, Math.min(0.12, w * 0.15), 0, TAU); ctx.fill(); } }
    else if (DR_KIT.has(st)) drKitPlan(ctx, p, lw); // (the big update's counter-drone kit and drone bays)
    else if (CV_KIT.has(st)) cvKitPlan(ctx, p, lw); // [C1] (a carrier's flight deck)
    else if (SH_KIT.has(st)) shKitPlan(ctx, p, lw); // [WP2] (the ships update's kit)
    else if (NV_KIT.has(st)) nvKitPlan(ctx, p, lw); // [WP9] (its naval weapons)
    else if (st === 'loader') { ctx.fillStyle = '#3b3f38'; ctx.fillRect(l, n, w, D); ctx.beginPath(); ctx.arc(0, 0, Math.min(w, D) * 0.46, 0, TAU); ctx.fillStyle = '#5b4a2a'; ctx.fill(); ctx.fillStyle = '#c9a24a'; for (let i = 0; i < 22; i++) { const a = (i / 22) * TAU; ctx.beginPath(); ctx.arc(Math.cos(a) * w * 0.36, Math.sin(a) * D * 0.36, 0.05, 0, TAU); ctx.fill(); } }
    return;
  }
  const P = gvPts(d, 0, 0), m = P.length, xr = P[m - 1][0], xg = P[m - 2][0], F = !PartPaint.bare; // the roof: from the top rear to its front edge (F: its fittings, unless bare)
  if (d.shape === 'thull') {
    const xn = P[2][0], xf = Math.max(P[1][0], xn);
    gvSeam(ctx, lw, [[xg, n], [xg, f]], true); if (xn !== xg) gvSeam(ctx, lw, [[xn, n], [xn, f]], true);
    // the engine deck: grilles either side of an access plate
    const e0 = xr + w * 0.03, e1 = xr + w * (st === 'composite' ? 0.26 : 0.3);
    if (F) for (const s of [-1, 1]) gvGrille(ctx, lw, e0, s > 0 ? D * 0.06 : -D * 0.4, e1 - e0, D * 0.34, 9);
    if (F) { ctx.fillStyle = gvTone(-0.08); ctx.fillRect(e0, -D * 0.05, e1 - e0, D * 0.1); ctx.strokeRect(e0, -D * 0.05, e1 - e0, D * 0.1); }
    ctx.strokeRect(e1 + 0.05, -D * 0.38, w * 0.08, D * 0.76); // the engine bay's hatch plate
    // the crew's hatches: the driver's (on the glacis of a sloped medium hull, in the middle of a modern one) and the
    // radio operator's
    const hr = Math.min(0.3, D * 0.12), xh = xg - hr * 1.6;
    if (!F) { /* (the hatches are built) */ } else if (ty === 'hullMedium') { ctx.fillStyle = gvTone(-0.06); ctx.fillRect(xg + (xn - xg) * 0.2, -D * 0.33, (xn - xg) * 0.38, D * 0.22); ctx.strokeRect(xg + (xn - xg) * 0.2, -D * 0.33, (xn - xg) * 0.38, D * 0.22); gvHatch(ctx, lw, xh, D * 0.25, hr); }
    else if (st === 'composite') gvHatch(ctx, lw, xh, 0, hr);
    else if (ty === 'hullIFV') { gvHatch(ctx, lw, xh, -D * 0.27, hr); for (const s of [-1, 1]) for (const k of [0.36, 0.5]) { ctx.fillStyle = gvTone(-0.07); ctx.fillRect(xr + w * k, s > 0 ? D * 0.06 : -D * 0.4, w * 0.12, D * 0.34); ctx.strokeRect(xr + w * k, s > 0 ? D * 0.06 : -D * 0.4, w * 0.12, D * 0.34); } }
    else if (ty !== 'hullCasemate') { gvHatch(ctx, lw, xh, -D * 0.25, hr); gvHatch(ctx, lw, xh, D * 0.25, hr); }
    else { gvHatch(ctx, lw, xr + w * 0.42, -D * 0.25, hr); gvHatch(ctx, lw, xr + w * 0.42, D * 0.25, hr); ctx.fillStyle = '#16191c'; ctx.fillRect(xg + 0.05, -D * 0.12, Math.max(0.1, (xn - xg) * 0.25), D * 0.24); } // (the casemate's gun port)
    if (F && st !== 'composite') { // headlights and spare track links on the glacis
      for (const s of [-1, 1]) { ctx.fillStyle = '#2d3238'; ctx.fillRect(xn - 0.22, s * D * 0.4 - 0.08, 0.16, 0.16); ctx.fillStyle = '#e9e2c4'; ctx.fillRect(xn - 0.08, s * D * 0.4 - 0.06, 0.04, 0.12); }
      if (ty === 'hullMedium' || ty === 'hullHeavy') { ctx.fillStyle = '#3b4045'; const xm = (xg + xn) / 2; for (let i = 0; i < 4; i++) { ctx.fillRect(xm - 0.08, D * (0.04 + i * 0.07), 0.16, D * 0.05); } }
    }
    if (F) gvRivets(ctx, [[xr + 0.15, n + 0.12], [xr + 0.15, f - 0.12], [xg - 0.15, n + 0.12], [xg - 0.15, f - 0.12]], 0.045); // lifting eyes
    if (st === 'rivet') gvRivets(ctx, [...gvAlong(xr, n + 0.07, xf, n + 0.07, 0.22, 0.1), ...gvAlong(xr, f - 0.07, xf, f - 0.07, 0.22, 0.1)], 0.022);
  } else { // a turret's roof: periscopes, vents, lifting eyes; a wedge's blow-out panels; an AA turret's mount for a radar
    gvSeam(ctx, lw, [[xg, n], [xg, f]], true);
    ctx.fillStyle = '#16191c';
    if (F) for (const s of [-1, 1]) ctx.fillRect(xg - 0.32, s * D * 0.34 - 0.05, 0.12, 0.1);
    if (F) gvRivets(ctx, [[xr + 0.12, n + 0.1], [xr + 0.12, f - 0.1], [xg - 0.12, n + 0.1], [xg - 0.12, f - 0.1]], 0.04);
    if (st === 'wedge') for (const s of [-1, 1]) { ctx.fillStyle = gvTone(-0.1); ctx.fillRect(xr + 0.06, s > 0 ? D * 0.04 : -D * 0.36, w * 0.24, D * 0.32); ctx.strokeRect(xr + 0.06, s > 0 ? D * 0.04 : -D * 0.36, w * 0.24, D * 0.32); }
    if (st === 'aa') { ctx.beginPath(); ctx.arc(xr + w * 0.2, 0, D * 0.2, 0, TAU); ctx.strokeStyle = 'rgba(10,12,8,0.6)'; ctx.stroke(); }
    if (st === 'open') { ctx.fillStyle = gvTone(-0.45); ctx.fillRect(l + 0.06, n + 0.06, w - 0.12, D - 0.12); } // (the open top, seen into)
  }
}
function gvEnd(ctx, p, lw, end) {
  if (CV_KIT.has(p.def.style)) { cvKitEnd(ctx, p, lw, end); return; } // [C1] (a carrier's flight deck)
  if (SH_KIT.has(p.def.style)) { shKitEnd(ctx, p, lw, end); return; } // [WP2] (the ships update's kit)
  if (NV_KIT.has(p.def.style)) { nvKitEnd(ctx, p, lw, end); return; } // [WP9] (its naval weapons)
  const d = p.def, w = d.w, h = d.h, D = d.depth || w, n = -D / 2, f = D / 2, b = -h / 2, t = h / 2, ty = d.type, F = !PartPaint.bare; // (F: its fittings, unless bare)
  ctx.fillStyle = gvFill(ctx, b, t, n, f); ctx.fillRect(n - 0.2, b - 0.2, D + 0.4, h + 0.4);
  gvShade(ctx, n, f, b, t);
  ctx.lineWidth = lw; ctx.strokeStyle = 'rgba(10,12,8,0.55)';
  if (d.shape === 'thull') {
    if (end > 0) { // tow hooks; a heavy hull's upright front plate: the driver's visor
      if (F) for (const s of [-1, 1]) gvHook(ctx, lw, s * D * 0.33, b + h * 0.14, Math.min(0.07, h * 0.05));
      if (F && (ty === 'hullHeavy' || ty === 'hullCasemate')) { gvSlit(ctx, lw, D * 0.12, t - h * 0.24, D * 0.18, h * 0.05); gvPort(ctx, lw, -D * 0.25, t - h * 0.3, Math.min(0.1, D * 0.04)); }
      gvSeam(ctx, lw, [[n, b + h * 0.3], [f, b + h * 0.3]]);
    } else { // exhausts, a hatch for the gearbox, tail lights and tow hooks
      const ex = d.style === 'composite' ? 0 : 1;
      if (!F) { /* (exhausts, the gearbox's hatch, tail lights and hooks are built) */ } else if (ex) for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(s * D * 0.3, t - h * 0.32, Math.min(0.13, h * 0.1), 0, TAU); ctx.fillStyle = '#3a2f28'; ctx.fill(); ctx.stroke(); ctx.beginPath(); ctx.arc(s * D * 0.3, t - h * 0.32, Math.min(0.07, h * 0.05), 0, TAU); ctx.fillStyle = '#121212'; ctx.fill(); }
      else gvGrille(ctx, lw, -D * 0.38, t - h * 0.55, D * 0.76, h * 0.38, 14);
      if (F && ty === 'hullMedium') gvHatch(ctx, lw, 0, t - h * 0.4, Math.min(0.32, h * 0.25));
      else if (ty === 'hullIFV') for (const s of [-1, 1]) { ctx.strokeRect(s > 0 ? D * 0.04 : -D * 0.36, b + h * 0.15, D * 0.32, h * 0.7); ctx.fillStyle = '#2a2e30'; ctx.fillRect(s * D * 0.08 - 0.03, b + h * 0.45, 0.06, 0.12); } // the troop doors
      if (F) for (const s of [-1, 1]) { ctx.fillStyle = '#c2302a'; ctx.fillRect(s * D * 0.44 - 0.04, t - h * 0.12, 0.08, 0.05); gvHook(ctx, lw, s * D * 0.36, b + h * 0.12, Math.min(0.07, h * 0.05)); }
    }
  } else if (d.shape === 'tturret') {
    if (end > 0) { ctx.fillStyle = gvTone(-0.2); ctx.fillRect(-D * 0.22, b + h * 0.15, D * 0.44, h * 0.6); if (F) gvSlit(ctx, lw, -D * 0.38, t - h * 0.3, D * 0.1, h * 0.06); } // the gun's port (the mantlet covers it)
    else if (!F) { /* (bins, racks and ports are built) */ } else if (d.style === 'box' || d.style === 'aa') { gvBox(ctx, lw, -D * 0.4, b + h * 0.15, D * 0.8, h * 0.55); }
    else if (d.style === 'wedge') { ctx.fillStyle = '#3a3c34'; ctx.fillRect(-D * 0.45, b + h * 0.2, D * 0.9, h * 0.6); }
    else gvPort(ctx, lw, 0, 0, Math.min(0.08, h * 0.08));
  } else if (d.style === 'sight') { ctx.fillStyle = d.thermal ? '#0f1416' : '#16303f'; ctx.fillRect(-D * 0.3, b + h * 0.25, D * 0.6, h * 0.4); ctx.fillStyle = 'rgba(127,216,255,0.4)'; ctx.fillRect(-D * 0.18, b + h * 0.35, D * 0.14, h * 0.15); }
  gvGrime(ctx, n, f, b, t, 0.3, 0.5);
}
// A plated part's plan, front and back views into the other quarters of its 3D texture (W x H each, in pixels: parts3d.js
// paint() draws the side view in the first). Like drawPart, it puts the part's skin on.
function drawPartViews(ctx, p, W, H) {
  const prev = PartPaint.skin, d = p.def, D = d.depth || d.w, kx = W / d.w, kz = H / D, ke = W / D, ky = H / d.h, lw = 0.9 / Math.min(kx, ky, kz, ke);
  PartPaint.skin = p.skin && hasOwn(SKINS, p.skin) && skinnable(d) ? SKINS[p.skin] : null;
  const view = (x0, y0, a, b, e, f, draw) => { ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.beginPath(); ctx.rect(x0, y0, W, H); ctx.clip(); ctx.setTransform(a, 0, 0, b, e, f); draw(); ctx.restore(); };
  try {
    view(W, 0, kx, -kz, W * 1.5, H / 2, () => gvPlan(ctx, p, lw));
    view(0, H, ke, -ky, W / 2, H * 1.5, () => gvEnd(ctx, p, lw, 1));
    view(W, H, ke, -ky, W * 1.5, H * 1.5, () => gvEnd(ctx, p, lw, -1));
  } finally { PartPaint.skin = prev; }
}

// A track's belt, as its 3D texture (parts3d.js): one repeat (about two links) along u, its inner face in the top half
// (the road wheels' paths and the guide horns between them) and its tread in the bottom half (grousers, or rubber pads).
function drawBeltTex(ctx, style, W, H) {
  const h2 = H / 2, link = W / 2;
  ctx.fillStyle = '#2a2e32'; ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 2; i++) {
    const x0 = i * link;
    // the tread (bottom half)
    if (style === 'modern' || style === 'light') {
      ctx.fillStyle = '#4a5056'; ctx.fillRect(x0, h2, link, h2);
      ctx.fillStyle = '#17191c'; ctx.fillRect(x0 + link * 0.12, h2 + h2 * 0.08, link * 0.76, h2 * 0.38); ctx.fillRect(x0 + link * 0.12, h2 + h2 * 0.54, link * 0.76, h2 * 0.38); // the rubber pads
      ctx.fillStyle = '#5e656c'; ctx.fillRect(x0, h2, link * 0.08, h2); ctx.fillRect(x0 + link * 0.92, h2, link * 0.08, h2); // the end connectors
    } else {
      ctx.fillStyle = '#41474d'; ctx.fillRect(x0 + 1, h2 + 1, link - 2, h2 - 2);
      ctx.fillStyle = '#2b2f33'; ctx.fillRect(x0 + link * 0.38, h2, link * 0.24, h2); // the grouser across the plate
      ctx.fillStyle = 'rgba(255,255,255,0.14)'; ctx.fillRect(x0 + link * 0.38, h2, link * 0.06, h2);
      if (style === 'medium') { ctx.fillStyle = '#353a3f'; for (let k = 0; k < 4; k++) ctx.fillRect(x0 + link * 0.08, h2 + h2 * (0.06 + k * 0.24), link * 0.24, h2 * 0.14); } // the waffle
      ctx.fillStyle = '#1c1f22'; ctx.fillRect(x0, h2, 2, h2);
    }
    // the inner face (top half): smooth paths where the wheels run, the guide horn between them
    ctx.fillStyle = '#3a3f44'; ctx.fillRect(x0 + 1, 0, link - 2, h2);
    ctx.fillStyle = '#80878e'; ctx.fillRect(x0, h2 * 0.08, link, h2 * 0.26); ctx.fillRect(x0, h2 * 0.66, link, h2 * 0.26);
    if (style !== 'medium' || i === 0) { ctx.fillStyle = '#25282c'; ctx.fillRect(x0 + link * 0.3, h2 * 0.38, link * 0.4, h2 * 0.24); ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fillRect(x0 + link * 0.3, h2 * 0.38, link * 0.4, h2 * 0.05); }
    ctx.fillStyle = '#1c1f22'; ctx.fillRect(x0, 0, 2, h2);
  }
}

// ---- the big update's drones and counter-drone kit: their side views (partPath0, drawPart0, gvKit) and the layouts
// parts3d.js builds their models from (drLayout), so the 2D and 3D pictures agree. Part space as everywhere, unturned and
// centred: x across the side view, y up it, z across it (depth). A drone's +x is its nose and +y up; the parts that go on
// at rot 3 (the warheads, the munition body, the pusher, the missile rail) point their +y forward. Every model lies
// inside its part's box: the clash test treats them as boxes (lathes excepted: the munition body, the charges and the
// fibre spools revolve their outlines), and test/browser/builder-shapes.mjs checks it.
const DR_LAYOUT = new Map();
// A drone motor's prop turns DR_SPIN times as fast as vessel.js's spin (28 rad/s at full throttle: a helicopter rotor's
// pace), in 2D and 3D alike: an integer, so its wrap at a full turn stays seamless.
const DR_SPIN = 8;
// The kit styles drawn here (gvKit hands them on); the rest of the ground update's kit is drawn there.
const DR_KIT = new Set(['dock', 'dockH', 'dockT', 'jam', 'jamL', 'det', 'rws', 'laser', 'cage']);
function drLayout(d) {
  let L = DR_LAYOUT.get(d);
  if (L) return L;
  const w = d.w, h = d.h, D = d.depth || w, b = -h / 2, t = h / 2, st = d.style;
  const bx = (x0, x1, y0, y1, hz, z = 0) => ({ x0, x1, y0, y1, hz, z }); // a box: x and y extents, half its depth, its middle in z
  L = { w, h, D, b, t };
  switch (d.shape) {
    case 'dframe': { // a carbon plate and a top plate on standoffs, an arm out to each motor station, a round pad at its end
      const tips = d.drone.frame.tips, ya = b + 0.42 * h, wa = 0.04 * w;
      L.plate = bx(-0.225 * w, 0.225 * w, b, ya, 0.225 * D); L.top = bx(-0.18 * w, 0.18 * w, t - 0.24 * h, t, 0.16 * D);
      L.posts = [[0.13 * w, 0.11 * D], [0.13 * w, -0.11 * D], [-0.13 * w, 0.11 * D], [-0.13 * w, -0.11 * D]]; L.pr = 0.012 * w;
      L.arm = { y0: b, y1: ya, wa };
      L.pads = tips.map(([x, z]) => { // a pad just inside its tip, as big as the box lets it be
        const r0 = Math.hypot(x, z) || 1;
        let r = 0.055 * w, cx = x, cz = z;
        for (let i = 0; i < 30; i++) { cx = x * (1 - (r * 1.02) / r0); cz = z * (1 - (r * 1.02) / r0); if (Math.abs(cx) + r <= w / 2 && Math.abs(cz) + r <= D / 2) break; r *= 0.9; }
        return { x: cx, z: cz, r };
      });
      L.tips = tips;
      L.reach = Math.max(L.plate.x1, ...tips.map(([x, z], i) => Math.max(Math.abs(x) + (wa / 2) * (Math.abs(z) / (Math.hypot(x, z) || 1)), Math.abs(L.pads[i].x) + L.pads[i].r)));
      break;
    }
    case 'dmotor': // the bell, the shaft and the prop (a pusher's bell at its +y end, which mounts it, its prop at the -y end)
      if (st === 'duct') {
        L.duct = { ri: 0.44 * w, ro: 0.5 * w, y0: b + 0.08 * h, y1: t };
        L.bell = { r: 0.13 * w, y0: b + 0.15 * h, y1: b + 0.55 * h };
        L.prop = { y: b + 0.7 * h, r: 0.42 * w, n: 5, c: 0.12 * w };
        L.nut = { y0: L.prop.y, y1: L.prop.y + 0.12 * h, r: 0.05 * w };
        L.struts = 3;
      } else if (st === 'pusher') {
        L.bell = { r: 0.15 * w, y0: t - 0.62 * h, y1: t };
        L.prop = { y: b + 0.22 * h, r: 0.49 * w, n: 2, c: 0.09 * w };
        L.nut = { y0: L.prop.y, y1: b, r: 0.07 * w };
      } else {
        L.bell = { r: 0.15 * w, y0: b, y1: b + 0.6 * h };
        L.prop = { y: t - 0.18 * h, r: 0.49 * w, n: 2, c: 0.09 * w };
        L.nut = { y0: L.prop.y, y1: t, r: 0.04 * w };
      }
      L.shaft = 0.025 * w;
      break;
    case 'dbox': { // a case (cs) and what stands on it or hangs under it
      const cs = (x0, x1, y0, y1, hz) => (L.cs = bx(x0 * w, x1 * w, y0, y1, hz * D));
      if (st === 'fc' || st === 'fcgps' || st === 'link') {
        const k = st === 'link' ? 0.4 : 0.45, y1 = b + (st === 'fc' ? 0.5 : st === 'fcgps' ? 0.42 : 0.45) * h, xw = (st === 'link' ? -0.15 : -0.25) * w;
        cs(-k, k, b, y1, k);
        L.whips = [[[xw, y1, 0.2 * D], [xw - 0.17 * w, t - 0.02 * h, 0.36 * D]], [[xw, y1, -0.2 * D], [xw + 0.15 * w, t - 0.02 * h, -0.36 * D]]];
        L.wr = 0.018 * w;
        if (st !== 'link') L.led = { x: 0.3 * w, y: y1, z: 0.3 * D, s: 0.05 * w };
        if (st === 'fcgps') L.puck = { x: 0.2 * w, m: y1, y0: t - 0.2 * h, y1: t, r: 0.2 * w };
      } else if (st === 'batt') {
        cs(-0.5, 0.5, b + 0.03 * h, t - 0.03 * h, 0.47);
        L.strap = bx(0.1 * w, 0.22 * w, b, t, D / 2);
      } else if (st === 'gen') {
        cs(-0.44, 0.44, b, b + 0.72 * h, 0.44);
        L.fins = []; for (let i = 0; i < 7; i++) L.fins.push(bx((-0.34 + i * 0.11) * w - 0.012 * w, (-0.34 + i * 0.11) * w + 0.012 * w, b + 0.72 * h, t - 0.02 * h, 0.38 * D));
        L.pipe = { x0: -0.5 * w, x1: -0.44 * w, y: b + 0.42 * h, z: 0.18 * D, r: 0.1 * h };
      } else if (st === 'linkL') {
        cs(-0.45, 0.45, b, b + 0.32 * h, 0.45);
        L.blade = { pts: [[-0.24 * w, b + 0.32 * h], [0.22 * w, b + 0.32 * h], [0.1 * w, t], [-0.12 * w, t]], hz: 0.07 * D };
      } else if (st === 'sat') {
        cs(-0.46, 0.46, b, b + 0.45 * h, 0.46);
        L.dome = { y: b + 0.45 * h, r: 0.36 * w, hgt: 0.55 * h };
      } else if (st === 'cam') {
        cs(-0.5, 0.2, b + 0.08 * h, t - 0.08 * h, 0.42);
        L.lens = { x0: 0.2 * w, x1: 0.44 * w, r: 0.3 * w, g0: 0.44 * w, g1: 0.5 * w, gr: 0.22 * w };
      } else if (st === 'gimbal') { // a mount under the frame (the top); a fork that turns, a ball that tilts in it, its lens to +x
        cs(-0.42, 0.42, t - 0.12 * h, t, 0.42);
        L.gim = { y: t - 0.12 * h, bar: t - 0.3 * h, bt: 0.05 * h, yc: b + 0.36 * h, R: 0.3 * w, arm: 0.38 * D, at: 0.045 * D, post: 0.06 * w,
          lens: { x0: 0.12 * w, x1: 0.36 * w, r: 0.14 * w, g1: 0.4 * w, gr: 0.11 * w } };
      } else if (st === 'drop' || st === 'bombs') { // a release under the frame, its stores hanging nose down (hidden as they go)
        const n = (d.weapon && d.weapon.ammo) || 1, bomb = st === 'bombs';
        cs(-0.46, 0.46, t - (bomb ? 0.2 : 0.42) * h, t, bomb ? 0.4 : 0.42);
        L.stores = [];
        for (let i = 0; i < n; i++) L.stores.push({ x: (i - (n - 1) / 2) * (bomb ? 0.44 : 0.3) * w, y0: b + (bomb ? 0.01 : 0.02) * h, y1: L.cs.y0, r: (bomb ? 0.08 : 0.12) * w, bomb });
      } else cs(-0.5, 0.5, b, t, 0.5);
      break;
    }
    case 'dlegs': // a plate under the frame, four struts splaying down to two skids
      L.plate = bx(-0.15 * w, 0.15 * w, t - 0.08 * h, t, 0.15 * D);
      L.struts = []; for (const sx of [-1, 1]) for (const sz of [-1, 1]) L.struts.push([[sx * 0.12 * w, t - 0.08 * h, sz * 0.12 * D], [sx * 0.36 * w, b + 0.07 * h, sz * 0.42 * D]]);
      L.st = 0.03 * w;
      L.skids = [-1, 1].map((sz) => bx(-0.45 * w, 0.45 * w, b, b + 0.07 * h, 0.025 * D, sz * 0.42 * D));
      break;
    case 'dguard': { // a hoop at the prop's height, three struts down and in to where it clamps on
      L.ring = { r0: 0.45 * w, r1: 0.485 * w, y0: t - 0.36 * h, y1: t - 0.06 * h };
      L.struts = [0, 1, 2].map((i) => { const a = Math.PI / 6 + (i * TAU) / 3, c = Math.cos(a), s = Math.sin(a); return [[0.465 * w * c, L.ring.y0, 0.465 * w * s], [0.18 * w * c, b + 0.04 * h, 0.18 * w * s]]; });
      L.st = 0.03 * w;
      break;
    }
    case 'dbody': { // an ogive nose blunted to a face the warhead mounts on, a boat tail the pusher mounts on
      const R = w / 2;
      L.prof = [[0.6 * R, b], [R, b + 0.12 * h], [R, t - 0.18 * h], ['q', R, t - 0.03 * h, 0.62 * R, t]];
      L.seams = [b + 0.12 * h, t - 0.18 * h];
      break;
    }
    case 'dcharge': { // a cone nose and a fuse tip; a tandem charge's precursor on a rod ahead of it; a frag charge's fluted can
      const R = w / 2;
      if (st === 'tandem') L.prof = [[0.82 * R, b], [R, b + 0.05 * h], [R, b + 0.4 * h], [0.2 * R, b + 0.6 * h], [0.12 * R, b + 0.6 * h], [0.12 * R, t - 0.22 * h], [0.42 * R, t - 0.2 * h], [0.42 * R, t - 0.1 * h], [0.14 * R, t - 0.06 * h], [0.14 * R, t]];
      else if (st === 'frag') L.prof = [[0.92 * R, b], [R, b + 0.05 * h], [R, t - 0.22 * h], ['q', R, t - 0.1 * h, 0.45 * R, t - 0.09 * h], [0.16 * R, t - 0.06 * h], [0.16 * R, t]];
      else L.prof = [[0.82 * R, b], [R, b + 0.06 * h], [R, t - 0.38 * h], [0.16 * R, t - 0.07 * h], [0.14 * R, t - 0.07 * h], [0.14 * R, t]];
      break;
    }
    case 'dspool': { // a drum: a flange at each end, the line wound between
      const R = w / 2, f = 0.07 * h;
      L.prof = [[R, b], [R, b + f], [0.84 * R, b + f], [0.84 * R, t - f], [R, t - f], [R, t]];
      L.f = f;
      break;
    }
    case 'dmissile': { // a rail on the -x side (it hangs under the drone at rot 3), two missiles side by side under it
      L.rail = bx(-0.5 * w, -0.27 * w, b + 0.03 * h, t - 0.03 * h, 0.42 * D);
      L.msl = { x: 0.12 * w, r: 0.25 * w, y0: b + 0.02 * h, y1: t - 0.02 * h, fin: 0.2 * w, fl: 0.12 * h, can: 0.09 * w, zs: [-0.25 * D, 0.25 * D] };
      L.hang = [0.3, 0.7].map((k) => b + h * k);
      break;
    }
    case 'tkit': { // the counter-drone kit and the drone bays (Armour's Kit and Launchers tabs)
      if (st === 'dock') { // a tray, posts at its corners, the folded quads on it, a mesh lid hinged at the back
        const n = d.dock.n;
        L.tray = bx(-w / 2, w / 2, b, b + 0.34 * h, D / 2);
        L.posts = []; for (const sx of [-1, 1]) for (const sz of [-1, 1]) L.posts.push(bx(sx * (w / 2 - 0.03) - 0.02, sx * (w / 2 - 0.03) + 0.02, b + 0.34 * h, t - 0.09 * h, 0.02, sz * (D / 2 - 0.03)));
        L.lid = { x: -w / 2 + 0.02, y: t - 0.045 * h, len: w - 0.04, th: 0.09 * h, hz: D / 2 - 0.01, open: 1.9 };
        L.quads = []; for (let i = 0; i < n; i++) L.quads.push({ x: (i - (n - 1) / 2) * 0.3 * w, y: b + 0.34 * h, len: 0.24 * w, hz: 0.24 * D, hgt: 0.3 * h });
      } else if (st === 'dockH') { // an open box (the walls), its drone inside, two doors over it hinged along its sides
        L.walls = bx(-w / 2, w / 2, b, t - 0.1 * h, D / 2);
        L.doors = { y: t - 0.05 * h, th: 0.08 * h, len: w - 0.06, half: D / 2 - 0.03, open: 1.75 };
        L.quads = [{ x: 0, y: b, len: 0.42 * w, hz: 0.3 * D, hgt: 0.32 * h }];
      } else if (st === 'dockT') { // a cradle and two canisters on it, side by side, a cap on each front hinged at its top
        const rt = Math.min(0.31 * h, 0.2 * D);
        L.cradle = bx(-0.42 * w, 0.42 * w, b, b + 0.1 * h, 0.42 * D);
        L.saddles = [-0.28 * w, 0.28 * w];
        L.tubes = { r: rt, y: t - rt - 0.008, x0: -0.48 * w, x1: 0.45 * w, zs: [-(D / 2 - rt - 0.012), D / 2 - rt - 0.012], bands: [-0.35 * w, 0, 0.32 * w], cap: 0.02, open: 1.8 };
      } else if (st === 'jam' || st === 'jamL') { // a case and its antennas (a big one: six, the middle pair taller)
        const big = st === 'jamL', top = b + (big ? 0.5 : 0.55) * h;
        L.cs = bx(-w / 2, w / 2, b, top, D / 2);
        L.ants = [];
        for (const fx of big ? [-0.33, 0, 0.33] : [-0.3, 0.3]) for (const fz of [-1, 1]) L.ants.push({ x: fx * w, z: fz * (big ? 0.28 : 0.3) * D, y0: top, y1: t - (big && fx ? 0.12 * h : 0.02), r: big ? 0.028 : 0.022, base: big ? 0.05 : 0.04 });
      } else if (st === 'det') { // a base, a mast and the dome on it
        L.cs = bx(-0.4 * w, 0.4 * w, b, b + 0.2 * h, 0.4 * D);
        L.mast = { y0: b + 0.2 * h, y1: t - 0.12, r: 0.025 };
        L.dome = { y: t - 0.09, rx: 0.43 * Math.min(w, D), ry: 0.09, band: 0.025 };
      } else if (st === 'rws') { // a ring; on it (yaw) a housing, the cradle's side plates and the box magazine; the gun and its sight (pitch)
        const xc = -0.06 * w, yb = b + 0.1 * h; // (the yaw axis and the ring's top; the yaw node's pieces from there, the pitch node's from the trunnion)
        L.rws = { xc, yb, ring: 0.37 * Math.min(w, D), T: 0.5 * h, // (T: the trunnion's height over the ring)
          house: bx(-0.25 * w, 0.18 * w, 0, 0.3 * h, 0.25 * D), plates: [-1, 1].map((s) => bx(-0.07 * w, 0.07 * w, 0.3 * h, 0.53 * h, 0.02 * D, s * 0.135 * D)),
          mag: bx(-0.11 * w, 0.06 * w, 0.3 * h, 0.56 * h, 0.1 * D, 0.27 * D),
          gun: bx(-0.12 * w, 0.1 * w, -0.06 * h, 0.06 * h, 0.06 * D), barrel: { x0: 0.1 * w, x1: 0.5 * w - xc - 0.012, r: 0.04 * h }, brake: 0.07 * w,
          sight: bx(-0.05 * w, 0.08 * w, 0.07 * h, 0.19 * h, 0.05 * D, -0.16 * D) };
      } else if (st === 'laser') { // a turntable, a yoke on it (yaw), the beam director between its arms (pitch), its big lens to the front
        const yb = b + 0.1 * h;
        L.las = { yb, ring: 0.37 * Math.min(w, D), T: 0.43 * h, arm: bx(-0.1 * w, 0.1 * w, 0, 0.5 * h, 0.04 * D, 0.38 * D),
          drum: { x0: -0.38 * w, x1: 0.4 * w, r: 0.26 * Math.min(h, D) }, lens: { r: 0.2 * Math.min(h, D), x1: 0.48 * w }, fins: [-0.34, -0.29, -0.24].map((k) => k * w) };
      } else if (st === 'cage') { // four corner posts and a slatted top
        const s = 0.05;
        L.posts = []; for (const sx of [-1, 1]) for (const sz of [-1, 1]) L.posts.push([sx * (w / 2 - s / 2), sz * (D / 2 - s / 2)]);
        L.s = s; L.slats = Math.max(5, Math.round(w / 0.27));
      }
      break;
    }
  }
  DR_LAYOUT.set(d, L);
  return L;
}

// A profile [[r, y], …] (['q', cr, cy, r, y]: a curve to r, y) traced round the axis at x: up the right side, down the left.
function drRev(ctx, x, y, prof) {
  const P = prof;
  ctx.moveTo(x - P[0][0], y + P[0][1]); ctx.lineTo(x + P[0][0], y + P[0][1]);
  for (let i = 1; i < P.length; i++) { const q = P[i]; if (q[0] === 'q') ctx.quadraticCurveTo(x + q[1], y + q[2], x + q[3], y + q[4]); else ctx.lineTo(x + q[0], y + q[1]); }
  const last = P[P.length - 1], end = last[0] === 'q' ? [last[3], last[4]] : last;
  ctx.lineTo(x - end[0], y + end[1]);
  for (let i = P.length - 1; i > 0; i--) {
    const q = P[i], prev = P[i - 1][0] === 'q' ? [P[i - 1][3], P[i - 1][4]] : P[i - 1];
    if (q[0] === 'q') ctx.quadraticCurveTo(x - q[1], y + q[2], x - prev[0], y + prev[1]); else ctx.lineTo(x - prev[0], y + prev[1]);
  }
  ctx.closePath();
}
// The outlines: the round parts' profiles (the clash test and the 3D lathe read them), a motor's bell and prop line; the
// rest are their boxes.
function drPath(ctx, p) {
  const d = p.def, x = p.x, y = p.y, L = drLayout(d);
  if (L.prof) { drRev(ctx, x, y, L.prof); return; }
  if (d.shape === 'dmotor') {
    const B = L.bell, P = L.prop;
    if (L.duct) { ctx.rect(x - L.duct.ro, y + L.duct.y0, L.duct.ro * 2, L.duct.y1 - L.duct.y0); ctx.rect(x - B.r, y + B.y0, B.r * 2, L.duct.y0 - B.y0); return; }
    ctx.rect(x - B.r, y + Math.min(B.y0, B.y1), B.r * 2, Math.abs(B.y1 - B.y0));
    ctx.rect(x - P.r, y + P.y - P.c * 0.25, P.r * 2, P.c * 0.5);
    ctx.rect(x - L.shaft, y + Math.min(P.y, B.y0, L.nut.y1), L.shaft * 2, Math.max(P.y, B.y0, L.nut.y1) - Math.min(P.y, B.y0, L.nut.y1));
    return;
  }
  ctx.rect(x - d.w / 2, y - d.h / 2, d.w, d.h);
}

// carbon fibre (a skin paints it) and a motor's anodised bell
function drCarbon(ctx, l, r) {
  if (PartPaint.skin) return skinFill(ctx, l, r);
  if (PartPaint.flat) return '#383d43';
  const g = ctx.createLinearGradient(l, 0, r, 0);
  g.addColorStop(0, '#2a2e33'); g.addColorStop(0.45, '#59606a'); g.addColorStop(1, '#2d3136');
  return g;
}
function drBell(ctx, l, r) {
  if (PartPaint.flat) return '#3c4249';
  const g = ctx.createLinearGradient(l, 0, r, 0);
  g.addColorStop(0, '#24282d'); g.addColorStop(0.4, '#8a939d'); g.addColorStop(1, '#2a2e33');
  return g;
}
const drBox = (ctx, x0, y0, x1, y1, fill, stroke) => { ctx.fillStyle = fill; ctx.fillRect(x0, y0, x1 - x0, y1 - y0); if (stroke) ctx.strokeRect(x0, y0, x1 - x0, y1 - y0); };
function drLine(ctx, x0, y0, x1, y1, lw, col) { // (the outline's width and colour are kept)
  const w0 = ctx.lineWidth, s0 = ctx.strokeStyle;
  ctx.lineWidth = lw; ctx.strokeStyle = col; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
  ctx.lineWidth = w0; ctx.strokeStyle = s0;
}

function drDraw(ctx, p, lw) {
  const d = p.def, x = p.x, y = p.y, L = drLayout(d), w = d.w, h = d.h, st = d.style;
  ctx.lineWidth = lw * 0.7; ctx.strokeStyle = 'rgba(8,11,16,0.9)';
  switch (d.shape) {
    case 'dframe': {
      const A = L.arm, P = L.plate, T = L.top, R = L.reach;
      drBox(ctx, x - R, y + A.y0, x + R, y + A.y1, drCarbon(ctx, x - R, x + R), true); // the arms, seen from the side
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      for (const q of L.pads) ctx.fillRect(x + q.x - q.r, y + A.y0, q.r * 2, A.y1 - A.y0); // the motor pads at their ends
      drBox(ctx, x + P.x0, y + P.y0, x + P.x1, y + P.y1, 'rgba(255,255,255,0.08)'); // the plate in the middle
      ctx.fillStyle = '#b9c1c9';
      for (const [px] of [L.posts[0], L.posts[2]]) ctx.fillRect(x + px - L.pr, y + P.y1, L.pr * 2, T.y0 - P.y1); // the standoffs
      drBox(ctx, x + T.x0, y + T.y0, x + T.x1, y + T.y1, drCarbon(ctx, x + T.x0, x + T.x1), true);
      drLine(ctx, x - R, y + A.y1 - lw * 0.6, x + R, y + A.y1 - lw * 0.6, lw * 0.5, 'rgba(255,255,255,0.18)'); // the weave's sheen along the top
      break;
    }
    case 'dmotor': {
      const B = L.bell, P = L.prop, N = L.nut, duct = L.duct, s = (p.spin || 0) * DR_SPIN;
      const blades = () => {
        if (p.firing > 0.05) { ctx.fillStyle = `rgba(160,170,184,${0.32 * Math.min(1, p.firing * 2)})`; ctx.beginPath(); ctx.ellipse(x, y + P.y, P.r, P.c * 0.4, 0, 0, TAU); ctx.fill(); } // a faint blur
        const th = Math.max(lw, P.c * 0.42);
        for (let i = 0; i < P.n; i++) {
          const k = Math.cos(s + (i * TAU) / P.n) * P.r;
          if (Math.abs(k) < th * 0.3) continue;
          ctx.fillStyle = '#4a5058'; ctx.fillRect(Math.min(x, x + k), y + P.y - th / 2, Math.abs(k), th);
          ctx.fillStyle = PAL.hazard; ctx.fillRect(x + k - Math.sign(k) * P.r * 0.14, y + P.y - th / 2, Math.sign(k) * P.r * 0.14, th); // the tips
        }
      };
      if (duct) { // the motor and its fan inside the ring, seen through its near half (a band across, part see-through)
        drBox(ctx, x - L.shaft, y + B.y1, x + L.shaft, y + P.y, '#8d96a0');
        drBox(ctx, x - B.r, y + B.y0, x + B.r, y + B.y1, drBell(ctx, x - B.r, x + B.r), true);
        blades();
        const a = ctx.globalAlpha;
        ctx.globalAlpha = a * 0.6; drBox(ctx, x - duct.ro, y + duct.y0, x + duct.ro, y + duct.y1, drCarbon(ctx, x - duct.ro, x + duct.ro)); ctx.globalAlpha = a;
        for (const sx of [-1, 1]) drBox(ctx, Math.min(x + sx * duct.ri, x + sx * duct.ro), y + duct.y0, Math.max(x + sx * duct.ri, x + sx * duct.ro), y + duct.y1, '#3c4249'); // its walls, edge on
        ctx.fillStyle = 'rgba(255,255,255,0.2)'; ctx.fillRect(x - duct.ro, y + duct.y1 - h * 0.1, duct.ro * 2, h * 0.05); // the lip's sheen
        ctx.strokeRect(x - duct.ro, y + duct.y0, duct.ro * 2, duct.y1 - duct.y0);
        break;
      }
      const y0 = Math.min(B.y0, B.y1), y1 = Math.max(B.y0, B.y1);
      drBox(ctx, x - L.shaft, y + Math.min(P.y, B.y0, B.y1), x + L.shaft, y + Math.max(P.y, B.y0, B.y1), '#8d96a0'); // the shaft
      drBox(ctx, x - B.r, y + y0, x + B.r, y + y1, drBell(ctx, x - B.r, x + B.r), true); // the bell
      const top = P.y > y1; // (the prop above the bell; a pusher's is below it)
      ctx.fillStyle = 'rgba(0,0,0,0.45)'; for (const k of top ? [0.12, 0.32, 0.52] : [0.42, 0.62, 0.82]) ctx.fillRect(x - B.r, y + y0 + (y1 - y0) * k, B.r * 2, (y1 - y0) * 0.07); // its cooling slots
      ctx.fillStyle = PAL.orange; ctx.fillRect(x - B.r, y + (top ? y1 - (y1 - y0) * 0.31 : y0 + (y1 - y0) * 0.19), B.r * 2, (y1 - y0) * 0.12); // its ring by the prop
      blades();
      ctx.fillStyle = '#9aa3ad'; ctx.beginPath(); ctx.moveTo(x - N.r, y + N.y0); ctx.lineTo(x + N.r, y + N.y0); ctx.lineTo(x, y + N.y1); ctx.closePath(); ctx.fill(); // the nut (a pusher's spinner)
      break;
    }
    case 'dbox': drBoxArt(ctx, p, lw, L); break;
    case 'dlegs': {
      const P = L.plate, sk = L.skids[0], s = Math.max(lw, L.st);
      ctx.lineCap = 'round';
      for (const [a, c] of [L.struts[0], L.struts[2]]) drLine(ctx, x + a[0], y + a[1], x + c[0], y + c[1], s, '#2b2f34'); // the struts, front and back
      ctx.lineCap = 'butt';
      drBox(ctx, x + sk.x0, y + sk.y0, x + sk.x1, y + sk.y1, '#2b2f34', true); // the skid
      ctx.fillStyle = '#c23b2c'; for (const sx of [-1, 1]) ctx.fillRect(x + sx * 0.42 * w - sx * 0.04 * w, y + sk.y0, sx * 0.04 * w, sk.y1 - sk.y0); // rubber feet
      drBox(ctx, x + P.x0, y + P.y0, x + P.x1, y + P.y1, '#3a3f46', true); // the mounting plate
      break;
    }
    case 'dguard': {
      const R = L.ring, s = Math.max(lw, L.st);
      for (const [a, c] of L.struts) drLine(ctx, x + a[0], y + a[1], x + c[0], y + c[1], s, '#2b2f34');
      drBox(ctx, x - R.r1, y + R.y0, x + R.r1, y + R.y1, '#2b2f34', true); // the hoop, side on
      ctx.fillStyle = 'rgba(255,255,255,0.16)'; ctx.fillRect(x - R.r1, y + R.y1 - (R.y1 - R.y0) * 0.25, R.r1 * 2, (R.y1 - R.y0) * 0.12);
      break;
    }
    case 'dbody': {
      const R = w / 2, l = x - R, r = x + R;
      ctx.beginPath(); drPath(ctx, p); ctx.fillStyle = tintGradient(ctx, l, r, '#7b8579'); ctx.fill();
      ctx.save(); ctx.clip();
      ctx.fillStyle = bodyTone('#4f574d', -0.3); ctx.fillRect(l, y + L.b, w, L.seams[0] - L.b); // the tail cone, darker (the motor's mount)
      ctx.fillStyle = bodyTone('#656e63', -0.15); ctx.fillRect(l, y + L.seams[1], w, L.t - L.seams[1]); // the nose
      ctx.strokeStyle = 'rgba(12,16,10,0.55)'; ctx.lineWidth = lw * 0.6;
      ctx.beginPath(); for (const yy of L.seams) { ctx.moveTo(l, y + yy); ctx.lineTo(r, y + yy); } ctx.stroke();
      ctx.strokeRect(x - R * 0.55, y - h * 0.16, R * 1.1, h * 0.3); // the hatch over the controller and battery
      ctx.fillStyle = 'rgba(12,16,10,0.6)'; ctx.fillRect(x + R * 0.3, y - h * 0.13, R * 0.12, h * 0.05); // its latch
      ctx.fillStyle = accent(PAL.hazard); ctx.fillRect(l, y + L.seams[1] - h * 0.035, w, h * 0.02); // a band behind the nose
      ctx.restore();
      ctx.beginPath(); drPath(ctx, p); ctx.strokeStyle = 'rgba(8,11,16,0.9)'; ctx.lineWidth = lw * 0.7; ctx.stroke();
      break;
    }
    case 'dcharge': {
      const R = w / 2, l = x - R, r = x + R, b = y - h / 2, t = y + h / 2;
      ctx.beginPath(); drPath(ctx, p); ctx.fillStyle = tintGradient(ctx, l, r, '#5f6b52'); ctx.fill();
      ctx.save(); ctx.clip();
      if (st === 'tandem') {
        ctx.fillStyle = bodyTone('#47513d', -0.2); ctx.fillRect(l, b + h * 0.4, w, h * 0.2); // the main charge's cone
        ctx.fillStyle = '#9aa3ad'; ctx.fillRect(x - R * 0.12, b + h * 0.6, R * 0.24, h * 0.18); // the rod
        ctx.fillStyle = bodyTone('#5f6b52', 0); ctx.fillRect(x - R * 0.42, t - h * 0.2, R * 0.84, h * 0.1); // the precursor
        ctx.fillStyle = accent('#c9a24a'); ctx.fillRect(l, b + h * 0.18, w, h * 0.03); ctx.fillRect(x - R * 0.42, t - h * 0.16, R * 0.84, h * 0.02);
      } else if (st === 'frag') {
        ctx.strokeStyle = 'rgba(14,18,10,0.5)'; ctx.lineWidth = Math.max(lw * 0.5, w * 0.03); ctx.beginPath(); // the flutes
        for (let i = 1; i < 6; i++) { const xx = l + (w * i) / 6; ctx.moveTo(xx, b + h * 0.08); ctx.lineTo(xx, t - h * 0.24); } ctx.stroke();
        ctx.fillStyle = accent('#c9a24a'); ctx.fillRect(l, b + h * 0.08, w, h * 0.04);
      } else {
        ctx.fillStyle = bodyTone('#47513d', -0.2); ctx.fillRect(l, t - h * 0.38, w, h * 0.31); // the cone
        ctx.fillStyle = accent('#c9a24a'); ctx.fillRect(l, b + h * 0.2, w, h * 0.04); // the HE band
      }
      ctx.fillStyle = '#b9c1c9'; ctx.fillRect(l, t - h * 0.07, w, h * 0.07); // the fuse tip
      ctx.restore();
      ctx.beginPath(); drPath(ctx, p); ctx.strokeStyle = 'rgba(8,11,16,0.9)'; ctx.lineWidth = lw * 0.7; ctx.stroke();
      break;
    }
    case 'dspool': {
      const R = w / 2, l = x - R, r = x + R, b = y - h / 2, t = y + h / 2, f = L.f, rc = 0.84 * R;
      drBox(ctx, x - rc, b + f, x + rc, t - f, PartPaint.flat ? '#e4ddc2' : '#e9e2c8'); // the line, wound
      ctx.save(); ctx.beginPath(); ctx.rect(x - rc, b + f, rc * 2, h - 2 * f); ctx.clip();
      ctx.strokeStyle = 'rgba(110,98,62,0.6)'; ctx.lineWidth = Math.max(lw * 0.4, h * 0.012); ctx.beginPath();
      for (let k = -8; k < 22; k++) { const y0 = b + f + (k * h) / 18; ctx.moveTo(x - rc, y0); ctx.lineTo(x + rc, y0 + h * 0.06); } ctx.stroke();
      ctx.restore();
      for (const yy of [b, t - f]) drBox(ctx, l, yy, r, yy + f, bodyFlat('#3a3f46'), true); // the flanges
      ctx.strokeRect(x - rc, b + f, rc * 2, h - 2 * f);
      ctx.fillStyle = '#e9e2c8'; ctx.fillRect(r - R * 0.2, b + f * 0.2, R * 0.08, f * 0.6); // the line's way out
      break;
    }
    case 'dmissile': {
      const Rl = L.rail, M = L.msl, n = p.ammo == null ? M.zs.length : clamp(p.ammo | 0, 0, M.zs.length);
      for (let i = 0; i < Math.min(n, 1); i++) { // (side by side: from the side the near one hides the far one)
        const xm = x + M.x, k = 1;
        drBox(ctx, x + Rl.x1, y + L.hang[0] - h * 0.03, xm - M.r, y + L.hang[0] + h * 0.03, '#2b3036'); drBox(ctx, x + Rl.x1, y + L.hang[1] - h * 0.03, xm - M.r, y + L.hang[1] + h * 0.03, '#2b3036');
        ctx.fillStyle = '#4d545d'; ctx.beginPath(); ctx.moveTo(xm - M.r, y + M.y0 + M.fl); ctx.lineTo(xm - M.r - M.fin * 0.7, y + M.y0); ctx.lineTo(xm + M.r + M.fin * 0.7, y + M.y0); ctx.lineTo(xm + M.r, y + M.y0 + M.fl); ctx.closePath(); ctx.fill(); // the tail fins
        ctx.beginPath(); ctx.moveTo(xm - M.r, y + M.y0); ctx.lineTo(xm - M.r, y + M.y1 - M.r * 3); ctx.quadraticCurveTo(xm - M.r, y + M.y1, xm, y + M.y1); ctx.quadraticCurveTo(xm + M.r, y + M.y1, xm + M.r, y + M.y1 - M.r * 3); ctx.lineTo(xm + M.r, y + M.y0); ctx.closePath();
        ctx.fillStyle = k < 1 ? '#5a6450' : '#6b7560'; ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#2c3a48'; ctx.fillRect(xm - M.r * 0.7, y + M.y1 - M.r * 1.2, M.r * 1.4, M.r * 0.9); // the seeker
        ctx.fillStyle = '#ffb547'; ctx.fillRect(xm - M.r, y + M.y1 - h * 0.3, M.r * 2, h * 0.025); // a band
        ctx.fillStyle = '#4d545d'; ctx.fillRect(xm - M.r - M.can, y + M.y1 - h * 0.27, M.can, h * 0.05); ctx.fillRect(xm + M.r, y + M.y1 - h * 0.27, M.can, h * 0.05); // the canards
      }
      drBox(ctx, x + Rl.x0, y + Rl.y0, x + Rl.x1, y + Rl.y1, bodyFlat('#5d6670'), true); // the rail
      break;
    }
  }
}
// The boxes: a case in the part's paint and what it carries
function drBoxArt(ctx, p, lw, L) {
  const d = p.def, x = p.x, y = p.y, w = d.w, h = d.h, st = d.style, C = L.cs, l = x + C.x0, r = x + C.x1, b = y + C.y0, t = y + C.y1;
  const own = { fc: '#4a5059', fcgps: '#4a5059', batt: '#434951', gen: '#6a7179', link: '#454b52', linkL: '#454b52', sat: '#4a5059', cam: '#3d434a', gimbal: '#3a3f46', drop: '#5f6b52', bombs: '#5d6670' }[st] || '#4a5059';
  const whips = () => { ctx.lineCap = 'round'; for (const [a, c] of L.whips) { drLine(ctx, x + a[0], y + a[1], x + c[0], y + c[1], Math.max(lw * 0.8, L.wr * 2), '#16191c'); drLine(ctx, x + c[0] + (a[0] - c[0]) * 0.25, y + c[1] + (a[1] - c[1]) * 0.25, x + c[0], y + c[1], Math.max(lw, L.wr * 2.4), '#3a3f46'); } ctx.lineCap = 'butt'; };
  if (st === 'gimbal') { // the fork and the ball under the mount, the lens to the front
    const G = L.gim, Ls = G.lens;
    drBox(ctx, x - G.post, y + G.bar, x + G.post, y + G.y, '#2a2e33');
    drBox(ctx, x - G.R * 0.5, y + G.bar - G.bt, x + G.R * 0.5, y + G.bar + G.bt, '#2a2e33', true); // the fork's bridge, end on
    ctx.beginPath(); ctx.arc(x, y + G.yc, G.R, 0, TAU); ctx.fillStyle = PartPaint.flat ? '#5a6168' : '#5d646c'; ctx.fill(); ctx.stroke(); // the ball
    drBox(ctx, x + Ls.x0, y + G.yc - Ls.r, x + Ls.x1, y + G.yc + Ls.r, '#2a2e33', true);
    drBox(ctx, x + Ls.x1, y + G.yc - Ls.gr, x + Ls.g1, y + G.yc + Ls.gr, PAL.glass);
    drBox(ctx, x - G.R * 0.35, y + G.yc + G.R * 0.2, x + G.R * 0.35, y + G.bar, '#33383e', true); // the near arm, down to its pivot
    ctx.beginPath(); ctx.arc(x, y + G.yc, G.R * 0.3, 0, TAU); ctx.fillStyle = '#2a2e33'; ctx.fill();
  }
  if (st === 'drop' || st === 'bombs') { // the stores, nose down (the ones gone left out)
    const n = p.ammo == null ? L.stores.length : clamp(p.ammo | 0, 0, L.stores.length);
    for (let i = 0; i < n; i++) {
      const S = L.stores[i], sx = x + S.x, y0 = y + S.y0, y1 = y + S.y1, R = S.r, H = y1 - y0;
      ctx.beginPath();
      if (S.bomb) { ctx.moveTo(sx, y0); ctx.quadraticCurveTo(sx - R, y0 + H * 0.06, sx - R, y0 + H * 0.35); ctx.lineTo(sx - R, y0 + H * 0.55); ctx.lineTo(sx - R * 0.45, y0 + H * 0.8); ctx.lineTo(sx - R * 0.4, y1); ctx.lineTo(sx + R * 0.4, y1); ctx.lineTo(sx + R * 0.45, y0 + H * 0.8); ctx.lineTo(sx + R, y0 + H * 0.55); ctx.lineTo(sx + R, y0 + H * 0.35); ctx.quadraticCurveTo(sx + R, y0 + H * 0.06, sx, y0); }
      else { ctx.moveTo(sx - R * 0.6, y0); ctx.lineTo(sx - R, y0 + H * 0.3); ctx.lineTo(sx - R, y0 + H * 0.75); ctx.lineTo(sx - R * 0.45, y0 + H * 0.9); ctx.lineTo(sx - R * 0.45, y1); ctx.lineTo(sx + R * 0.45, y1); ctx.lineTo(sx + R * 0.45, y0 + H * 0.9); ctx.lineTo(sx + R, y0 + H * 0.75); ctx.lineTo(sx + R, y0 + H * 0.3); ctx.lineTo(sx + R * 0.6, y0); }
      ctx.closePath(); ctx.fillStyle = '#5f6b52'; ctx.fill(); ctx.stroke();
      ctx.fillStyle = PAL.hazard; ctx.fillRect(sx - R, y0 + H * (S.bomb ? 0.22 : 0.45), R * 2, H * 0.05); // a band
      if (S.bomb) { ctx.fillStyle = '#3a3f46'; ctx.fillRect(sx - R * 1.06, y0 + H * 0.75, R * 2.12, H * 0.2); ctx.strokeRect(sx - R * 1.06, y0 + H * 0.75, R * 2.12, H * 0.2); } // its tail fins (crossed, seen at 45°)
    }
  }
  drBox(ctx, l, b, r, t, tintGradient(ctx, l, r, own), true); // the case
  if (!PartPaint.flat) { ctx.fillStyle = 'rgba(255,255,255,0.1)'; ctx.fillRect(l, t - (t - b) * 0.18, r - l, (t - b) * 0.08); } // (its sheen: 2D only, or a 3D case's top would take it)
  switch (st) {
    case 'fc': case 'fcgps': {
      ctx.fillStyle = '#2f7a45'; ctx.fillRect(l, b + (t - b) * 0.35, r - l, (t - b) * 0.18); // the board's edge
      ctx.fillStyle = '#c9a24a'; for (let i = 0; i < 4; i++) ctx.fillRect(l + (r - l) * (0.12 + i * 0.1), b + (t - b) * 0.35, (r - l) * 0.04, (t - b) * 0.18); // pins
      ctx.fillStyle = '#7dffb0'; ctx.fillRect(x + L.led.x - L.led.s / 2, t - L.led.s, L.led.s, L.led.s); // the LED
      whips();
      if (L.puck) { const K = L.puck; drBox(ctx, x + K.x - L.wr, y + K.m, x + K.x + L.wr, y + K.y0, '#16191c'); drBox(ctx, x + K.x - K.r, y + K.y0, x + K.x + K.r, y + K.y1, '#e9ecef', true); drBox(ctx, x + K.x - K.r, y + K.y0, x + K.x + K.r, y + K.y0 + (K.y1 - K.y0) * 0.3, '#2b2f34'); }
      break;
    }
    case 'link': ctx.fillStyle = '#62d0ff'; ctx.fillRect(r - (r - l) * 0.28, b + (t - b) * 0.4, (r - l) * 0.12, (t - b) * 0.25); whips(); break;
    case 'linkL': {
      const P = L.blade.pts;
      ctx.beginPath(); P.forEach(([px, py], i) => (i ? ctx.lineTo(x + px, y + py) : ctx.moveTo(x + px, y + py))); ctx.closePath(); ctx.fillStyle = '#1c1f22'; ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#e9ecef'; ctx.fillRect(x + P[3][0], y + P[3][1] - h * 0.12, P[2][0] - P[3][0], h * 0.05);
      ctx.fillStyle = '#62d0ff'; ctx.fillRect(r - (r - l) * 0.25, b + (t - b) * 0.35, (r - l) * 0.1, (t - b) * 0.3);
      break;
    }
    case 'sat': { const M = L.dome; ctx.beginPath(); ctx.ellipse(x, y + M.y, M.r, M.hgt, 0, 0, Math.PI); ctx.fillStyle = '#eef1f4'; ctx.fill(); ctx.stroke(); ctx.fillStyle = 'rgba(0,0,0,0.12)'; ctx.fillRect(x - M.r, y + M.y, M.r * 2, M.hgt * 0.18); break; }
    case 'cam': {
      const K = L.lens;
      drBox(ctx, x + K.x0, y - K.r, x + K.x1, y + K.r, '#2a2e33', true);
      drBox(ctx, x + K.g0, y - K.gr, x + K.g1, y + K.gr, PAL.glass);
      ctx.fillStyle = PAL.orange; ctx.fillRect(x + K.x1 - (K.x1 - K.x0) * 0.2, y - K.r, (K.x1 - K.x0) * 0.1, K.r * 2);
      break;
    }
    case 'batt': {
      ctx.fillStyle = accent('#ffd23f'); ctx.fillRect(l, b + (t - b) * 0.38, r - l, (t - b) * 0.24); // the label
      ctx.fillStyle = 'rgba(20,20,20,0.6)'; for (let i = 0; i < 3; i++) ctx.fillRect(l + (r - l) * (0.5 + i * 0.1), b + (t - b) * 0.45, (r - l) * 0.06, (t - b) * 0.1);
      const S = L.strap; drBox(ctx, x + S.x0, y + S.y0, x + S.x1, y + S.y1, '#16191c'); // the strap
      ctx.fillStyle = '#c23b2c'; ctx.fillRect(l, t - (t - b) * 0.16, (r - l) * 0.06, (t - b) * 0.12); ctx.fillStyle = '#16191c'; ctx.fillRect(l + (r - l) * 0.06, t - (t - b) * 0.16, (r - l) * 0.06, (t - b) * 0.12); // the leads
      break;
    }
    case 'gen': {
      for (const F of L.fins) drBox(ctx, x + F.x0, y + F.y0, x + F.x1, y + F.y1, '#8d96a0', true);
      const E = L.pipe; drBox(ctx, x + E.x0, y + E.y - E.r, x + E.x1, y + E.y + E.r, '#5b4a3a', true);
      ctx.fillStyle = '#16191c'; ctx.fillRect(l + (r - l) * 0.1, b + (t - b) * 0.15, (r - l) * 0.8, (t - b) * 0.12); // vents
      ctx.fillStyle = accent(PAL.orange); ctx.fillRect(r - (r - l) * 0.16, b + (t - b) * 0.55, (r - l) * 0.08, (t - b) * 0.2);
      break;
    }
    case 'drop': case 'bombs': {
      ctx.fillStyle = '#16191c'; ctx.fillRect(l + (r - l) * 0.08, b, (r - l) * 0.84, (t - b) * 0.12); // the release
      ctx.fillStyle = '#2b3036'; ctx.fillRect(l + (r - l) * 0.7, b + (t - b) * 0.3, (r - l) * 0.2, (t - b) * 0.5); ctx.strokeRect(l + (r - l) * 0.7, b + (t - b) * 0.3, (r - l) * 0.2, (t - b) * 0.5); // its servo
      break;
    }
  }
}

// The counter-drone kit's and the bays' side views (gvKit draws the rest of Armour's kit)
function drKit(ctx, p, lw) {
  const d = p.def, x = p.x, y = p.y, w = d.w, h = d.h, b = y - h / 2, t = y + h / 2, l = x - w / 2, r = x + w / 2, st = d.style, L = drLayout(d);
  ctx.lineWidth = lw * 0.7; ctx.strokeStyle = GV_INK;
  const B = (Q, k = 0, fill) => drBox(ctx, x + Q.x0, y + Q.y0, x + Q.x1, y + Q.y1, fill || (k ? gvTone(k) : gvFill(ctx, y + Q.y0, y + Q.y1, x + Q.x0, x + Q.x1)), true);
  const quad = (q, k) => { // a small drone, folded (or sitting, in the hangar): its body, arms folded along it, motors at their ends
    const qx = x + q.x, qy = y + q.y, L2 = q.len / 2, H = q.hgt;
    drBox(ctx, qx - L2, qy + H * 0.2, qx + L2, qy + H * 0.45, '#2b3036', true); // the arms
    for (const sx of [-1, 1]) drBox(ctx, qx + sx * L2 * 0.8 - L2 * 0.14, qy + H * 0.45, qx + sx * L2 * 0.8 + L2 * 0.14, qy + H * 0.7, '#3c4249', true); // two of its motors
    drBox(ctx, qx - L2 * 0.42, qy, qx + L2 * 0.42, qy + H * 0.85, k ? '#4b5157' : '#454b52', true); // its body
    ctx.fillStyle = PAL.glass; ctx.fillRect(qx + L2 * 0.42 - L2 * 0.14, qy + H * 0.5, L2 * 0.14, H * 0.18); // its camera
  };
  switch (st) {
    case 'dock': {
      B(L.tray); gvRivets(ctx, gvAlong(l, y + L.tray.y1 - h * 0.08, r, y + L.tray.y1 - h * 0.08, 0.2, 0.08), 0.014);
      const n = p.docked == null ? L.quads.length : clamp(p.docked | 0, 0, L.quads.length);
      for (let i = 0; i < n; i++) quad(L.quads[i], i & 1);
      for (const P of [L.posts[0], L.posts[2]]) B(P, -0.15);
      const Ld = L.lid, y0 = y + Ld.y - Ld.th / 2;
      if (p.deployed > 0) { // the lid open: up off the back, seen edge on
        ctx.save(); ctx.translate(x + Ld.x, y + Ld.y); ctx.rotate(Ld.open * clamp(p.deployed, 0, 1)); drBox(ctx, 0, -Ld.th / 2, Ld.len, Ld.th / 2, gvTone(-0.1), true); ctx.restore();
        break;
      }
      drBox(ctx, l, y0, r, y0 + Ld.th, gvTone(-0.1), true); // the lid's frame
      ctx.save(); ctx.beginPath(); ctx.rect(l + 0.03, y0 + Ld.th * 0.2, w - 0.06, Ld.th * 0.6); ctx.clip(); ctx.fillStyle = 'rgba(12,14,10,0.6)'; ctx.fillRect(l, y0, w, Ld.th);
      ctx.strokeStyle = gvTone(0.05); ctx.lineWidth = Math.max(lw * 0.5, 0.008); ctx.beginPath(); for (let xx = l - Ld.th; xx < r; xx += 0.05) { ctx.moveTo(xx, y0); ctx.lineTo(xx + Ld.th, y0 + Ld.th); ctx.moveTo(xx + Ld.th, y0); ctx.lineTo(xx, y0 + Ld.th); } ctx.stroke(); // the mesh
      ctx.restore();
      break;
    }
    case 'dockH': {
      const W = L.walls, Dr = L.doors;
      B(W); gvShade(ctx, l, r, y + W.y0, y + W.y1);
      ctx.lineWidth = lw * 0.7; ctx.strokeStyle = 'rgba(10,12,8,0.55)'; ctx.beginPath(); for (const k of [0.33, 0.66]) { ctx.moveTo(l + w * k, y + W.y0); ctx.lineTo(l + w * k, y + W.y1); } ctx.stroke(); // panel seams
      gvGrille(ctx, lw, l + w * 0.06, y + W.y0 + h * 0.25, w * 0.18, h * 0.3, 7); // a vent
      ctx.fillStyle = accent(PAL.hazard); ctx.fillRect(l, y + W.y1 - h * 0.08, w, h * 0.03); // a band under the doors
      drBox(ctx, l + 0.03, y + Dr.y - Dr.th / 2, r - 0.03, y + Dr.y + Dr.th / 2, gvTone(-0.06), true); // the near door's edge
      gvRivets(ctx, gvAlong(l + 0.03, y + Dr.y, r - 0.03, y + Dr.y, 0.25, 0.08), 0.015);
      for (const k of [0.3, 0.7]) drBox(ctx, l + w * k - 0.04, y + W.y1 - h * 0.16, l + w * k + 0.04, y + W.y1 - h * 0.05, '#2a2d2f'); // latches
      gvGrime(ctx, l, r, y + W.y0, y + W.y1, 0.3, 0.5);
      break;
    }
    case 'dockT': {
      const T = L.tubes, cy = y + T.y;
      B(L.cradle, -0.12); for (const sx of L.saddles) drBox(ctx, x + sx - 0.04, y + L.cradle.y1, x + sx + 0.04, cy, gvTone(-0.16), true); // the cradle and its saddles
      drBox(ctx, x + T.x0, cy - T.r, x + T.x1, cy + T.r, '#5f6b52', true); // the near canister
      ctx.fillStyle = 'rgba(255,255,236,0.14)'; ctx.fillRect(x + T.x0, cy + T.r * 0.45, T.x1 - T.x0, T.r * 0.25);
      for (const bx0 of T.bands) drBox(ctx, x + bx0 - 0.015, cy - T.r - 0.006, x + bx0 + 0.015, cy + T.r + 0.006, '#3a3f45', true);
      ctx.fillStyle = 'rgba(255,255,236,0.55)'; for (let i = 0; i < 4; i++) ctx.fillRect(x + T.x0 + 0.2 + i * 0.07, cy - T.r * 0.2, 0.04, T.r * 0.12); // a stencil
      if (p.deployed > 0) { ctx.save(); ctx.translate(x + T.x1, cy + T.r); ctx.rotate(T.open * clamp(p.deployed, 0, 1)); drBox(ctx, 0, -2 * T.r, T.cap, 0, '#3a3f45', true); ctx.restore(); }
      else drBox(ctx, x + T.x1, cy - T.r, x + T.x1 + T.cap, cy + T.r, '#3a3f45', true); // the front cap
      break;
    }
    case 'jam': case 'jamL': {
      const C = L.cs;
      B(C); gvShade(ctx, l, r, y + C.y0, y + C.y1);
      gvGrille(ctx, lw, l + w * 0.1, y + C.y0 + h * 0.08, w * 0.45, (C.y1 - C.y0) * 0.55, st === 'jamL' ? 10 : 6);
      ctx.fillStyle = '#ff5d5d'; ctx.fillRect(r - w * 0.18, y + C.y1 - (C.y1 - C.y0) * 0.3, w * 0.06, (C.y1 - C.y0) * 0.12); // its lamp
      ctx.fillStyle = '#2a2d2f'; ctx.fillRect(r - w * 0.3, y + C.y0 + h * 0.08, w * 0.16, (C.y1 - C.y0) * 0.3); // a connector panel
      for (const A of L.ants) if (A.z > 0) { // the near row
        drBox(ctx, x + A.x - A.base, y + A.y0, x + A.x + A.base, y + A.y0 + 0.06, '#2a2d2f', true);
        drBox(ctx, x + A.x - A.r, y + A.y0 + 0.06, x + A.x + A.r, y + A.y1 - A.r, '#3a3f45', true);
        ctx.beginPath(); ctx.arc(x + A.x, y + A.y1 - A.r, A.r * 1.15, 0, TAU); ctx.fillStyle = '#1c1f22'; ctx.fill();
      }
      gvGrime(ctx, l, r, y + C.y0, y + C.y1, 0.3, 0.5);
      break;
    }
    case 'det': {
      const C = L.cs, M = L.mast, Dm = L.dome;
      drBox(ctx, x - M.r, y + M.y0, x + M.r, y + Dm.y, '#3a3f45', true); // the mast
      B(C); gvRivets(ctx, [[x + C.x0 + 0.03, y + C.y1 - 0.03], [x + C.x1 - 0.03, y + C.y1 - 0.03]], 0.012);
      ctx.beginPath(); ctx.ellipse(x, y + Dm.y, Dm.rx, Dm.ry, 0, 0, TAU); ctx.fillStyle = '#e4e7ea'; ctx.fill(); ctx.stroke(); // the dome
      drBox(ctx, x - Dm.rx, y + Dm.y - Dm.band / 2, x + Dm.rx, y + Dm.y + Dm.band / 2, '#2b2f34'); // its band
      ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.beginPath(); ctx.ellipse(x - Dm.rx * 0.3, y + Dm.y + Dm.ry * 0.45, Dm.rx * 0.3, Dm.ry * 0.2, 0, 0, TAU); ctx.fill();
      break;
    }
    case 'rws': { // back to front (the viewer is at +z): ring, housing, the far plate and the sight, the gun, the near plate and the magazine
      const R = L.rws, cx = x + R.xc, yb = y + R.yb, T = yb + R.T, H = R.house, G = R.gun, S = R.sight, Q = (q, oy, fill) => drBox(ctx, cx + q.x0, oy + q.y0, cx + q.x1, oy + q.y1, fill, true);
      drBox(ctx, cx - R.ring, y - h / 2, cx + R.ring, yb, '#3a3f45', true); // the ring
      Q(H, yb, gvFill(ctx, yb, yb + H.y1, cx + H.x0, cx + H.x1)); gvGrime(ctx, cx + H.x0, cx + H.x1, yb + H.y0, yb + H.y1, 0.25, 0.5); // the housing
      Q(R.plates[0], yb, gvTone(-0.12));
      Q(S, T, '#2b2f34'); ctx.fillStyle = PAL.glass; ctx.fillRect(cx + S.x1 - 0.012, T + S.y0 + (S.y1 - S.y0) * 0.25, 0.012, (S.y1 - S.y0) * 0.5); // the sight
      Q(G, T, GV_GUN); // the gun: its receiver, barrel and muzzle brake
      drBox(ctx, cx + R.barrel.x0, T - R.barrel.r, cx + R.barrel.x1, T + R.barrel.r, '#23272c', true);
      drBox(ctx, cx + R.barrel.x1 - R.brake, T - R.barrel.r * 1.5, cx + R.barrel.x1, T + R.barrel.r * 1.5, '#1b1e22', true);
      Q(R.plates[1], yb, gvTone(-0.06));
      ctx.beginPath(); ctx.arc(cx, T, R.barrel.r * 1.2, 0, TAU); ctx.fillStyle = '#2b2f34'; ctx.fill(); ctx.stroke(); // the trunnion
      Q(R.mag, yb, gvTone(-0.08)); ctx.fillStyle = 'rgba(255,255,230,0.2)'; ctx.fillRect(cx + R.mag.x0, yb + R.mag.y1 - h * 0.05, R.mag.x1 - R.mag.x0, h * 0.02); // the box magazine
      break;
    }
    case 'laser': {
      const R = L.las, yb = y + R.yb, T = yb + R.T, Dm = R.drum, Ls = R.lens, A = R.arm;
      drBox(ctx, x - R.ring, y - h / 2, x + R.ring, yb, '#3a3f45', true); // the turntable
      drBox(ctx, x - R.ring * 0.8, yb, x + R.ring * 0.8, yb + h * 0.06, gvTone(-0.12), true);
      for (const fx of R.fins) drBox(ctx, x + fx - 0.012, T - Dm.r * 1.08, x + fx + 0.012, T + Dm.r * 1.08, '#2b2f34', true); // its cooling fins
      drBox(ctx, x + Dm.x0, T - Dm.r, x + Dm.x1, T + Dm.r, gvFill(ctx, T - Dm.r, T + Dm.r, x + Dm.x0, x + Dm.x1), true); // the beam director
      ctx.fillStyle = 'rgba(255,255,236,0.12)'; ctx.fillRect(x + Dm.x0, T + Dm.r * 0.5, Dm.x1 - Dm.x0, Dm.r * 0.2);
      drBox(ctx, x + Dm.x1, T - Ls.r * 1.12, x + Ls.x1, T + Ls.r * 1.12, '#2b2f34', true); // the lens's rim
      drBox(ctx, x + Ls.x1 - 0.02, T - Ls.r, x + Ls.x1, T + Ls.r, '#5a1c22'); // the lens, edge on
      ctx.fillStyle = 'rgba(255,120,120,0.5)'; ctx.fillRect(x + Ls.x1 - 0.02, T + Ls.r * 0.2, 0.02, Ls.r * 0.5);
      drBox(ctx, x + A.x0, yb + A.y0, x + A.x1, yb + A.y1, gvTone(-0.06), true); // the near arm of the yoke
      ctx.beginPath(); ctx.arc(x, T, (A.x1 - A.x0) * 0.42, 0, TAU); ctx.fillStyle = '#2b2f34'; ctx.fill(); ctx.stroke(); // its trunnion
      ctx.fillStyle = accent('#ffc93c'); ctx.fillRect(x + Dm.x0 + 0.06, T - Dm.r * 0.15, 0.1, Dm.r * 0.3); // a warning plate
      break;
    }
    case 'cage': {
      const s = L.s;
      ctx.fillStyle = gvTone(-0.25);
      for (let i = 0; i <= L.slats; i++) { const xx = l + s + ((w - 3 * s) * i) / L.slats; ctx.fillRect(xx, t - s * 0.9, s * 0.6, s * 0.7); } // the slats, end on
      drBox(ctx, l, t - s, r, t - s * 0.35, gvTone(-0.18), true); // the top frame's near bar
      for (const sx of [-1, 1]) drBox(ctx, x + sx * (w / 2 - s / 2) - s / 2, b, x + sx * (w / 2 - s / 2) + s / 2, t, gvTone(-0.12), true); // the near posts
      for (const sx of [-1, 1]) drBox(ctx, x + sx * (w / 2 - s * 0.75) - s * 0.75, b, x + sx * (w / 2 - s * 0.75) + s * 0.75, b + s * 0.4, gvTone(-0.3), true); // their feet
      break;
    }
  }
}
// The tops and ends of the cases and bays that parts3d.js builds as plated boxes (their 3D textures' other quarters)
function drKitPlan(ctx, p, lw) {
  const d = p.def, w = d.w, D = d.depth || w, l = -w / 2, n = -D / 2, st = d.style, L = drLayout(d);
  ctx.lineWidth = lw; ctx.strokeStyle = 'rgba(10,12,8,0.55)';
  if (st === 'jam' || st === 'jamL') { gvGrille(ctx, lw, l + w * 0.12, n + D * 0.3, w * 0.76, D * 0.4, st === 'jamL' ? 14 : 9); for (const A of L.ants) { ctx.beginPath(); ctx.arc(A.x, A.z, A.base, 0, TAU); ctx.fillStyle = '#2a2d2f'; ctx.fill(); } }
  else if (st === 'det') gvHatch(ctx, lw, 0, 0, Math.min(w, D) * 0.25);
  else if (st === 'dock') { ctx.fillStyle = gvTone(-0.25); ctx.fillRect(l + 0.04, n + 0.04, w - 0.08, D - 0.08); ctx.strokeStyle = gvTone(-0.05); for (const k of [-1, 1]) for (let i = 0; i < 3; i++) { ctx.strokeRect(l + w * (0.06 + i * 0.31), k * D * 0.22 - D * 0.12, w * 0.26, D * 0.24); } }
  else if (st === 'dockH') { // the floor: a landing pad's circle and its H
    ctx.fillStyle = gvTone(-0.22); ctx.fillRect(l + 0.05, n + 0.05, w - 0.1, D - 0.1);
    ctx.lineWidth = Math.max(lw, 0.025); ctx.strokeStyle = 'rgba(255,214,64,0.8)'; ctx.beginPath(); ctx.arc(0, 0, Math.min(w, D) * 0.32, 0, TAU); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-0.12, -0.15); ctx.lineTo(-0.12, 0.15); ctx.moveTo(0.12, -0.15); ctx.lineTo(0.12, 0.15); ctx.moveTo(-0.12, 0); ctx.lineTo(0.12, 0); ctx.stroke();
  }
}

// ===========================================================================
// ==== ships: hull geometry (the ships update; shullOf, shullPts) ====
// A hull part's def.shull (its fields: the ships update's comment in PARTS) sampled once per def into rings. The section
// at a station is a flat deck at yd across ±bd; above the waterline wl the side runs straight from (bw, wl) to (bd, yd)
// (flare when bd > bw, tumblehome when less); below it the bilge is the superellipse quadrant from (bw, wl) to (0, yk),
// (z / bw)^nb + ((wl − y) / (wl − yk))^nb = 1 (nb 1: a straight V from the chine, 2 an ellipse, 4-8 a flat bottom with
// round corners). Where the keel rises above the waterline (a stem's forefoot) the section is the straight-sided part
// above yk only. Every section is convex. The same rings are the 2D outline (shullPath), the clash shape and the 3D loft
// (parts3d), where shells meet the hull (armour.js, Ship.hullRay) and what floats (ship.js): 2D = 3D = hit = buoyancy.
//
// shullOf(def) -> { rings, nr, K, phys, x0, x1, wl, vol, fill, comp, st }:
// - rings: one per max(0.5, w/24) m along the part (and one at every station), each { x, P (a Float32Array of K [y, z]
//   pairs: the keel point, SHULL_NK bilge points, the waterline point and the deck edge up the port side (−z), then the
//   same down the starboard side; counter-clockwise seen from the bow, so its area as [y, z] pairs is positive), K, A
//   (its area to the deck), cy (its centroid's y; z is 0), girth (from the keel to one deck edge), yd, yk, bd, bw, nb };
// - phys: the rings physics uses, clamp(round(w/4), 3, 8) of them evenly from x0 to x1, each with dx (its trapezoid share);
// - vol: the closed volume to the deck (m³); fill: { y, v }, the volume under each of SHULL_FILL heights from the lowest
//   keel to the highest deck (flood levels); comp: the one compartment it makes unless bulkheaded, { x0, x1, V }.
// All in the part's own frame (its box's centre, unturned): ship.js turns them into part space (partPt) in Ship.groups.
const SHULL_NK = 5, SHULL_K = 2 * (SHULL_NK + 2) + 1, SHULL_FILL = 16;
const SHULL_CACHE = new Map();
// a station table's section at x (linear between stations; the end ones past them): [yd, yk, bd, bw, nb]
function shullSec(st, x) {
  if (x <= st[0][0]) return st[0].slice(1);
  for (let i = 1; i < st.length; i++) {
    const a = st[i - 1], b = st[i];
    if (x <= b[0]) { const t = b[0] > a[0] ? (x - a[0]) / (b[0] - a[0]) : 0; return [1, 2, 3, 4, 5].map((k) => a[k] + (b[k] - a[k]) * t); }
  }
  return st[st.length - 1].slice(1);
}
// one ring's polygon (a Float32Array of [y, z] pairs) for the section [yd, yk, bd, bw, nb] with the waterline at wl
function shullPoly(sec, wl) {
  const [yd, yk, bd, bw, nb] = sec, n = SHULL_NK, side = [[yk, 0]]; // (one side, keel to deck edge, as [y, half-breadth])
  if (yk < wl) {
    const D = wl - yk, e = 2 / Math.max(nb, 0.5);
    for (let i = 1; i <= n; i++) { const th = (Math.PI / 2) * (1 - i / (n + 1)); side.push([wl - D * Math.pow(Math.sin(th), e), bw * Math.pow(Math.cos(th), e)]); }
    side.push([wl, bw]);
  } else { // the forefoot above the waterline: a flat bottom at yk, as wide as the topsides there
    const b0 = yd > wl ? bw + ((bd - bw) * (yk - wl)) / (yd - wl) : bw;
    for (let i = 1; i <= n + 1; i++) side.push([yk, (b0 * i) / (n + 1)]);
  }
  side.push([yd, bd]);
  const P = new Float32Array(SHULL_K * 2);
  P[0] = side[0][0]; P[1] = 0; // the keel
  for (let i = 1; i < side.length; i++) { P[2 * i] = side[i][0]; P[2 * i + 1] = -side[i][1]; } // up the port side
  for (let i = 1; i < side.length; i++) { const j = SHULL_K - i; P[2 * j] = side[i][0]; P[2 * j + 1] = side[i][1]; } // down the starboard side
  return P;
}
// a ring's area and its centroid's y, of the part of it at or under y = ylim (Infinity: all of it)
function shullArea(P, ylim = Infinity) {
  const n = P.length / 2, pts = [];
  for (let i = 0; i < n; i++) { // (clipped to y <= ylim: one Sutherland-Hodgman pass)
    const j = (i + 1) % n, ay = P[2 * i], az = P[2 * i + 1], by = P[2 * j], bz = P[2 * j + 1], ia = ay <= ylim, ib = by <= ylim;
    if (ia) pts.push(ay, az);
    if (ia !== ib) pts.push(ylim, az + ((bz - az) * (ylim - ay)) / (by - ay));
  }
  let A = 0, cy = 0;
  for (let i = 0, m = pts.length / 2; i < m; i++) {
    const j = (i + 1) % m, c = pts[2 * i] * pts[2 * j + 1] - pts[2 * j] * pts[2 * i + 1];
    A += c / 2; cy += ((pts[2 * i] + pts[2 * j]) * c) / 6;
  }
  return { A, cy: A ? cy / A : 0 };
}
function shullRing(S, x) {
  const sec = shullSec(S.st, x), P = shullPoly(sec, S.wl), { A, cy } = shullArea(P);
  let girth = 0;
  for (let i = 0; i < SHULL_NK + 2; i++) girth += Math.hypot(P[2 * i + 2] - P[2 * i], P[2 * i + 3] - P[2 * i + 1]);
  return { x, P, K: SHULL_K, A, cy, girth, yd: sec[0], yk: sec[1], bd: sec[2], bw: sec[3], nb: sec[4] };
}
function shullOf(def) {
  let H = SHULL_CACHE.get(def);
  if (H) return H;
  const S = def.shull, st = S.st, x0 = st[0][0], x1 = st[st.length - 1][0], step = Math.max(0.5, def.w / 24), xs = [x0];
  for (let i = 1; i < st.length; i++) {
    const a = st[i - 1][0], b = st[i][0], n = Math.max(1, Math.ceil((b - a) / step - 1e-9));
    for (let k = 1; k <= n; k++) xs.push(a + ((b - a) * k) / n);
  }
  // ([WP6] a one-piece hull (a RIB, a float, a flying boat's) is all the hull its craft has: sampled finer, so its waterplane
  // spans its length and it has a pitch stiffness; segments chain into a ship's many rings)
  const rings = xs.map((x) => shullRing(S, x)), np = S.cls === 'one' ? clamp(Math.round(def.w / 1.2), 5, 9) : clamp(Math.round(def.w / 4), 3, 8), phys = [];
  for (let i = 0; i < np; i++) {
    const r = shullRing(S, x0 + ((x1 - x0) * i) / (np - 1));
    r.dx = ((x1 - x0) / (np - 1)) * (i === 0 || i === np - 1 ? 0.5 : 1);
    phys.push(r);
  }
  const integ = (f) => { let v = 0; for (let i = 1; i < rings.length; i++) v += ((f(rings[i - 1]) + f(rings[i])) / 2) * (rings[i].x - rings[i - 1].x); return v; };
  const vol = integ((r) => r.A);
  let lo = Infinity, hi = -Infinity;
  for (const r of rings) { lo = Math.min(lo, r.yk); hi = Math.max(hi, r.yd); }
  const fy = new Float32Array(SHULL_FILL), fv = new Float32Array(SHULL_FILL);
  for (let i = 0; i < SHULL_FILL; i++) { fy[i] = lo + ((hi - lo) * i) / (SHULL_FILL - 1); fv[i] = i === SHULL_FILL - 1 ? vol : integ((r) => Math.max(0, shullArea(r.P, fy[i]).A)); }
  H = { rings, nr: rings.length, K: SHULL_K, phys, x0, x1, wl: S.wl, vol, fill: { y: fy, v: fv }, comp: { x0, x1, V: vol }, st };
  SHULL_CACHE.set(def, H);
  return H;
}
// A hull part's points the ground can touch (Vessel.computeHull's add(p, x, y, z), z about the part's own depth): per
// physics ring the keel point and both deck edges, and both waterline points on the end rings
function shullPts(p, add) {
  const H = shullOf(p.def), n = H.phys.length;
  for (let i = 0; i < n; i++) {
    const r = H.phys[i], k = partPt(p, r.x, r.yk), d = partPt(p, r.x, r.yd);
    add(p, k.x, k.y, 0); add(p, d.x, d.y, -r.bd); add(p, d.x, d.y, r.bd);
    if (i === 0 || i === n - 1) { const w = partPt(p, r.x, H.wl), b = r.yk < H.wl ? r.bw : r.bd; add(p, w.x, w.y, -b); add(p, w.x, w.y, b); }
  }
}
// [WP8] A hull part's own triangles (pure, once per def): what is hit is what is drawn. Between each pair of neighbouring
// rings K quads of two triangles round the section (the deck strip between the deck edges among them), and each end
// closed by a fan round its ring's centroid (a transom, the stem's last section, or a joint's end: the hull a closed
// solid). parts3d's shipHullGeo builds its loft from these very vertices and triangles, in this order (its normals
// summed from tri's raw normals, nrm), so the picture is the hit shape exactly; Ship.hullRay meets shells with them.
// Vertices are made as the loft's: one per ring corner, two where it creases (a chine, a V's keel, the deck edges: a
// corner turning more than 40°), so a crease's two faces keep their own normals there.
// shullTris(def) -> { pos (Float64Array of vertices [x, y, z], the part's own frame), tri (Uint32Array, [a, b, c] a
// triangle, wound with its normal outward), nrm (Float64Array, each triangle's raw normal (b − a) × (c − a): outward,
// not unit), un (its unit normal), code (Int8Array: −6 the deck, −7 a side (its normal more across than down: the
// topsides and the upper bilge, a closed end's plate), −8 the bottom, −9 a joint's open end: no plate), slab (Uint32Array:
// slab i, between rings i and i + 1, holds triangles slab[2i] … slab[2i + 1] − 1), cap ([[first, end] the aft fan, the
// fore one]), xs (Float64Array: each ring's x, ascending), n (rings) }. Degenerate triangles (a stem's last section shrunk
// to a point) are left out, as the loft leaves them.
const SHULL_TRI_CACHE = new Map(), SHULL_CREASE = Math.cos((40 * Math.PI) / 180);
function shullTris(def) {
  let T = SHULL_TRI_CACHE.get(def);
  if (T) return T;
  const H = shullOf(def), R = H.rings, n = R.length, K = H.K, E = def.shull.ends || {};
  const pos = [], tri = [], nrm = [], un = [], code = [], slab = [], cap = [];
  const vtx = (x, y, z) => { pos.push(x, y, z); return pos.length / 3 - 1; };
  // each ring's vertices: one per corner, two where it creases (ids[i][j] = [the id the edge before it uses, the one after])
  const ids = R.map((r) => {
    const P = r.P, out = [];
    for (let j = 0; j < K; j++) {
      const a = (j + K - 1) % K, c = (j + 1) % K;
      const ux = P[2 * j] - P[2 * a], uz = P[2 * j + 1] - P[2 * a + 1], vx = P[2 * c] - P[2 * j], vz = P[2 * c + 1] - P[2 * j + 1];
      const L = Math.hypot(ux, uz) * Math.hypot(vx, vz), deckEdge = j === K / 2 - 0.5 || j === K / 2 + 0.5; // (corners 7 and 8: the deck's edges)
      const crease = deckEdge || (L > 1e-12 && (ux * vx + uz * vz) / L < SHULL_CREASE);
      const id = vtx(r.x, P[2 * j], P[2 * j + 1]);
      out.push(crease ? [id, vtx(r.x, P[2 * j], P[2 * j + 1])] : [id, id]);
    }
    return out;
  });
  const D0 = (K - 1) / 2; // (the deck: the edge from corner 7 to 8)
  const face = (a, b, c, k, out) => { // a triangle facing away from out (a point inside); k: its face code (0: by its normal)
    const ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2];
    const ux = pos[b * 3] - ax, uy = pos[b * 3 + 1] - ay, uz = pos[b * 3 + 2] - az, vx = pos[c * 3] - ax, vy = pos[c * 3 + 1] - ay, vz = pos[c * 3 + 2] - az;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (nx * nx + ny * ny + nz * nz < 1e-14) return;
    const mx = (ax + pos[b * 3] + pos[c * 3]) / 3 - out[0], my = (ay + pos[b * 3 + 1] + pos[c * 3 + 1]) / 3 - out[1], mz = (az + pos[b * 3 + 2] + pos[c * 3 + 2]) / 3 - out[2];
    if (nx * mx + ny * my + nz * mz < 0) { const t = b; b = c; c = t; nx = -nx; ny = -ny; nz = -nz; }
    const L = Math.hypot(nx, ny, nz);
    tri.push(a, b, c); nrm.push(nx, ny, nz); un.push(nx / L, ny / L, nz / L);
    code.push(k || (Math.abs(nz) >= -ny ? -7 : -8));
  };
  for (let i = 0; i + 1 < n; i++) {
    const A = ids[i], B = ids[i + 1], o = [(R[i].x + R[i + 1].x) / 2, (R[i].cy + R[i + 1].cy) / 2, 0];
    slab.push(code.length);
    for (let j = 0; j < K; j++) {
      const j1 = (j + 1) % K, k = j === D0 ? -6 : 0;
      face(A[j][1], A[j1][0], B[j1][0], k, o); face(A[j][1], B[j1][0], B[j][1], k, o);
    }
    slab.push(code.length);
  }
  for (const [i, s, e] of [[0, -1, E.aft], [n - 1, 1, E.fore]]) { // the ends: a fan round the ring's centroid, flat
    const r = R[i], c = vtx(r.x, r.cy, 0), v = [], k = e === 'joint' ? -9 : -7, c0 = code.length;
    for (let j = 0; j < K; j++) v.push(vtx(r.x, r.P[2 * j], r.P[2 * j + 1]));
    for (let j = 0; j < K; j++) face(c, v[j], v[(j + 1) % K], k, [r.x - s, r.cy, 0]);
    cap.push([c0, code.length]);
  }
  T = { pos: Float64Array.from(pos), tri: Uint32Array.from(tri), nrm: Float64Array.from(nrm), un: Float64Array.from(un), code: Int8Array.from(code),
    slab: Uint32Array.from(slab), cap, xs: Float64Array.from(R.map((r) => r.x)), n };
  SHULL_TRI_CACHE.set(def, T);
  return T;
}

// ==== ships: hull art (shullPath, shullDraw; the slice's ship kit: the wheelhouse, propeller and rudder) [WP2] ====
// The side outline (also the clash shape: clashShape lofts it across the beam): the keel from stern to bow, up the
// stem, the deck back aft, down the transom
function shullPath(ctx, p) {
  const R = shullOf(p.def).rings, x = p.x, y = p.y;
  ctx.moveTo(x + R[0].x, y + R[0].yk);
  for (let i = 1; i < R.length; i++) ctx.lineTo(x + R[i].x, y + R[i].yk);
  for (let i = R.length - 1; i >= 0; i--) ctx.lineTo(x + R[i].x, y + R[i].yd);
  ctx.closePath();
}
// A ship's colours: haze grey (a part's paint over it), the deck's grey, the boot-top's black and the antifouling's red;
// the boot-top's height by the hull's joint class (as the 3D loft's bands, parts3d shipHull)
const SH_HAZE = '#8b9298', SH_DECK = '#5e6266', SH_BOOT = '#1d2024', SH_RED = '#7a2a22', SH_GLASS = '#1b3446';
const shBase = () => (PartPaint.skin ? PartPaint.skin.base : SH_HAZE);
const shTone = (k) => shade(shBase(), k);
function shullBand(d) { const c = d.shull.cls; return c === 'S' ? 0.25 : c === 'M' ? 0.4 : 0.8; }
// the outline's foremost x at height yy (part frame): the stem above the forefoot, the rising keel below it (null: none)
function shullStem(R, yy) {
  const n = R.length, f = R[n - 1];
  if (yy > f.yd) return null;
  if (yy >= f.yk) return f.x;
  for (let i = n - 1; i > 0; i--) { const a = R[i - 1], b = R[i]; if ((a.yk - yy) * (b.yk - yy) <= 0 && a.yk !== b.yk) return a.x + ((b.x - a.x) * (yy - a.yk)) / (b.yk - a.yk); }
  return null;
}
// [WP5] a paint's band on a closed bow (skin.band: its colours; bands [c0, c1, colour index] along f = x − k·y, part frame),
// a RIB's tubes (points along the gunwale, x, y and z of the tube's centre line, and its radius) and a landing craft's ramp
// (its hinge at the fore end's foot, its height and half-width): the 2D art's and the 3D loft's
function shStripe(d) {
  const E = d.shull.ends || {};
  if (E.fore !== 'closed') return null;
  const H = shullOf(d), s = clamp(shullBand(d) / 0.4, 0.5, 2.5), c = H.x1 - Math.min(0.42 * d.w, 7 * s), k = 0.55;
  return { k, bands: [[c - 0.6 * s, c + 0.6 * s, 0], [c - 1.15 * s, c - 0.8 * s, 1]] };
}
function shTubeLay(d) {
  // (a fat tube on the gunwale, as a RIB's is: its top on the deck line (never over it: the hull's clash outline is the
  // deck, and builder-shapes 3c holds every model inside it) and most of it outboard of her side (its centre 0.7 r out
  // past the deck edge), within the part's box (its top under h/2, its side 4 cm within the depth's half: where her beam
  // fills the box the tube lies inside her side, never within 3 cm of it, so the two never shimmer), eased in where her
  // sheer or beam reaches the box by a smooth max, so the tube's line has no kink; it lay tangent inside the deck edge,
  // three quarters inside her hull)
  const H = shullOf(d), r = Math.min(0.25, d.h * 0.16), pts = [], top = d.h / 2 - r - 0.005, zo = (d.depth || d.h) / 2 - r - 0.04;
  const smax = (a, b) => (a + b + Math.sqrt((a - b) * (a - b) + 0.01)) / 2; // (within 5 cm of max(a, b))
  for (const q of H.rings) if (q.x >= H.x0 + r && q.x <= H.x1 - r * 0.8) pts.push([q.x, q.yd - smax(r, q.yd - top), Math.max(0.02, q.bd - smax(-0.7 * r, q.bd - zo))]);
  return { r, pts };
}
function shRampLay(d) { const H = shullOf(d), q = H.rings[H.nr - 1]; return { x: q.x, y: q.yk, h: q.yd - q.yk, z: Math.max(0.1, q.bd - 0.05), t: 0.08 }; }
// ---- [WP16b] the hulls' dressing and markings: the numbers the 2D art, the 3D near loft (parts3d shipHullGeo's), its
// label patches (labelPatch) and the dressing hung per vessel (shipDress) all read, so the three agree.
// SH_FONT: a stencil of straight strokes in a cell 0.6 wide and 1 tall (u right, v up), each stroke a bar of the stroke's
// width with square ends: the digits, the capitals, '-' and ' ' (a gap). Points by letter (SH_FONT_P), strokes as pairs.
const SH_FONT_P = { a: [0, 1], b: [0.6, 1], c: [0, 0.5], d: [0.6, 0.5], e: [0, 0], f: [0.6, 0], t: [0.3, 1], m: [0.3, 0.5], o: [0.3, 0], h: [0.42, 1], i: [0.6, 0.78], j: [0.6, 0.22],
  k: [0.42, 0], s: [0.04, 0.74], u: [0.45, 0.5], r: [0.12, 0.5], v: [0.48, 0.5], w: [0.3, 0.42], q: [0.36, 0.26], l: [0.1, 1], n: [0.5, 1], y: [0.1, 0], z: [0.5, 0], g: [0, 0.3], p: [0.6, 0.5] };
const SH_FONT = (() => {
  const G = { 0: 'ab bf fe ea', 1: 'to ts', 2: 'ab bd dc ce ef', 3: 'ab bf fe rd', 4: 'ac cd bf', 5: 'ba ac cd df fe', 6: 'ba ae ef fd dc', 7: 'ab bo', 8: 'ab bf fe ea cd', 9: 'ab bf fe ac cd',
    A: 'ea ab bf cd', B: 'ea ah hi id dc dj jk ke', C: 'ba ae ef', D: 'ea ah hi ij jk ke', E: 'ba ae ef cu', F: 'ba ae cu', G: 'ba ae ef fd dm', H: 'ae bf cd', I: 'to ln yz', J: 'bf fe eg',
    K: 'ae rb rf', L: 'ae ef', M: 'ea aw wb bf', N: 'ea af fb', O: 'ab bf fe ea', P: 'ea ab bd dc', Q: 'ab bf fe ea qf', R: 'ea ab bd dc mf', S: 'ba ac cd df fe', T: 'ab to', U: 'ae ef fb',
    V: 'ao ob', W: 'ae ew wf fb', X: 'af be', Y: 'am bm mo', Z: 'ab be ef', '-': 'rv', ' ': '' };
  const out = {};
  for (const ch of Object.keys(G)) out[ch] = G[ch].split(' ').filter(Boolean).map((s) => [...SH_FONT_P[s[0]], ...SH_FONT_P[s[1]]]);
  return Object.freeze(out);
})();
// text as quads in a frame of its own (u along the text, v up; the text from u 0 to w, v 0 to h): each stroke a bar sw
// wide, kept inside its glyph's cell (0.6 h wide, 0.25 h apart). { quads: [[[u, v] x 4] anticlockwise], w }
function shTextQuads(text, h, sw) {
  const cw = 0.6 * h, gap = 0.25 * h, quads = [], s = String(text || '');
  let u0 = 0;
  for (let i = 0; i < s.length; i++) {
    const G = SH_FONT[s[i]] || [];
    for (const [a0, b0, a1, b1] of G) {
      const ax = u0 + sw / 2 + (a0 / 0.6) * (cw - sw), ay = sw / 2 + b0 * (h - sw), bx = u0 + sw / 2 + (a1 / 0.6) * (cw - sw), by = sw / 2 + b1 * (h - sw), L = Math.hypot(bx - ax, by - ay);
      if (!(L > 1e-9)) continue;
      const dx = (bx - ax) / L, dy = (by - ay) / L, nx = -dy * (sw / 2), ny = dx * (sw / 2), ex = dx * (sw / 2), ey = dy * (sw / 2);
      quads.push([[ax - ex - nx, ay - ey - ny], [bx + ex - nx, by + ey - ny], [bx + ex + nx, by + ey + ny], [ax - ex + nx, ay - ey + ny]]);
    }
    u0 += cw + (i + 1 < s.length ? gap : 0);
  }
  return { quads, w: s.length ? u0 : 0 };
}
// A ship's hull number (pure: the same in 2D and 3D, for a split's halves and on every peer): a hash of her parts' types
// (sorted, so the order she was built in doesn't matter) and the salt (the owner's room id, an AI ship's order of first
// sight; 0 solo). Three digits (100-899) on a ship with an L or X hull, two (10-89) on one with an M hull, none (null) on
// small craft and one-piece hulls; never 51, 7, 31 or 1 (real ships' numbers better left alone).
function shipNumber(parts, salt) {
  if (!Array.isArray(parts)) return null;
  let cls = 0;
  const types = [];
  for (const p of parts) {
    const d = p && p.def;
    if (!d) continue;
    types.push(String(d.type || ''));
    const c = d.shull && d.shull.cls;
    if (c === 'X' || c === 'L' || c === 'C') cls = 2; else if (c === 'M' && cls < 1) cls = 1; // ([C1] a carrier's hull: three digits)
  }
  if (!cls) return null;
  types.sort();
  const s = types.join(',') + '|' + String(salt == null ? 0 : salt).slice(0, 64);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  for (let k = 0; k < 64; k++) {
    const n = cls === 2 ? 100 + ((h >>> 0) % 800) : 10 + ((h >>> 0) % 80);
    if (n !== 51 && n !== 31 && n !== 7 && n !== 1) return n;
    h = Math.imul(h ^ (k + 0x9e37), 0x01000193);
  }
  return cls === 2 ? 100 : 10;
}
// a hull's half-breadth at x and height y (the section's side, interpolated; 0 outside it)
function shHalfBeam(d, x, y) {
  const P = shullRing(d.shull, x).P, K = SHULL_K;
  let best = 0;
  for (let j = (K + 1) / 2; j < K; j++) { // (the starboard side: corners 8 .. 14, deck edge down to the keel)
    const a = j, b = (j + 1) % K, ya = P[2 * a], yb = P[2 * b], za = P[2 * a + 1], zb = P[2 * b + 1];
    if ((ya - y) * (yb - y) <= 0 && ya !== yb) best = Math.max(best, Math.abs(za + ((zb - za) * (y - ya)) / (yb - ya)));
  }
  return best;
}
// The number on a bow's sides (text: its digits: 3 on an L or X hull, 2 on an M), where the near loft keeps its label
// region and where the 2D art and the label patch draw it: { x0, x1, y0, y1 } (the part's frame: the text runs from x0 to
// x1 on the starboard side, from x1 to x0 on the port side), h, sw (its strokes), n (digits); null when it has none
function shNumLay(d) {
  const S = d.shull, E = S.ends || {};
  if (E.fore !== 'closed' || !(S.cls === 'X' || S.cls === 'L' || S.cls === 'M' || S.cls === 'C')) return null;
  const H = shullOf(d), R = H.rings, nr = R.length, n = S.cls === 'M' ? 2 : 3, mid = R[nr >> 1], fb = Math.max(0.5, mid.yd - H.wl), bt = shullBand(d);
  let h = Math.max(0.9, 0.3 * fb);
  const swOf = (hh) => Math.min(Math.max(0.3, 0.14 * hh), 0.16 * hh); // (0.3 m strokes where the cell has room: never over 0.16 of the height, so a digit's counter stays open (a quarter of its cell at least))
  const sw = swOf(h), k = bt / 0.4, yh = R[nr - 1].yd - 0.75 * k, sx = shullStem(R, yh - 0), SP = shStripe(d);
  let x1 = (sx != null ? sx : H.x1) - 1.1 * k - 0.6 * k - 0.8;
  if (SP) x1 = Math.min(x1, SP.bands[1][0] - 0.8 * h * SP.k - 0.6);
  const w = shTextQuads('8'.repeat(n), h, sw).w, x0 = Math.max(H.x0 + 0.6, x1 - w);
  if (x1 - x0 < w * 0.98) { const f = (x1 - x0) / w; h *= f; }
  const ww = shTextQuads('8'.repeat(n), h, swOf(h)).w;
  let ydm = Infinity;
  for (const r of R) if (r.x >= x1 - ww - 0.5 && r.x <= x1 + 0.5) ydm = Math.min(ydm, r.yd);
  const y1 = ydm - Math.max(0.35, 0.15 * fb), y0 = Math.max(H.wl + bt / 2 + 0.25, y1 - h);
  h = y1 - y0;
  if (!(h > 0.5)) return null;
  const sw2 = swOf(h), W = shTextQuads('8'.repeat(n), h, sw2).w;
  return { x0: x1 - W, x1, y0, y1, h, sw: sw2, n };
}
// The name on a closed stern's transom (M, L, X), read from astern along +z: the region it may fill { z0, z1, y0, y1 }
// (centred, the text fitted in it: shNameFit), its letters' height (0.9 m X, 0.7 L, 0.5 M) and strokes (a sixth of it)
function shNameLay(d) {
  const S = d.shull, E = S.ends || {};
  if (E.aft !== 'closed' || !(S.cls === 'X' || S.cls === 'L' || S.cls === 'M' || S.cls === 'C')) return null;
  const H = shullOf(d), r = H.rings[0], h = S.cls === 'C' ? 1.6 : S.cls === 'X' ? 0.9 : S.cls === 'L' ? 0.7 : 0.5, y1 = r.yd - Math.max(0.3, 0.6 * h), y0 = y1 - h;
  if (y0 < H.wl + shullBand(d) / 2 + 0.15) return null;
  const zb = Math.min(shHalfBeam(d, r.x, y0), shHalfBeam(d, r.x, y1)) - Math.max(0.4, 0.5 * h);
  if (!(zb > h)) return null;
  return { z0: -zb, z1: zb, y0, y1, h, sw: Math.max(0.06, h / 6) };
}
// the name fitted into its region: { h, sw, u0 (where it starts along +z), y0 } (its height shrunk to fit the width)
// (and the text it draws: a name whose letters' cost (SH_NAME_COST: the triangles each adds to a transom's label patch,
// measured on an M stern's, the dearest) is over SH_NAME_Q loses its last word, then letters, so its label patch stays
// within 0.8 k triangles (the region itself about 45 more); 2D and 3D alike)
const SH_NAME_Q = 660, SH_NAME_COST = { A: 44, B: 138, C: 23, D: 118, E: 39, F: 39, G: 45, H: 35, I: 43, J: 33, K: 61, L: 19, M: 117, N: 90, O: 37, P: 52, Q: 79, R: 80, S: 49, T: 21, U: 28, V: 61, W: 118, X: 56, Y: 75, Z: 64,
  0: 37, 1: 41, 2: 57, 3: 45, 4: 40, 5: 49, 6: 39, 7: 44, 8: 49, 9: 47, '-': 25, ' ': 7 };
function shNameFit(L, text) {
  const cost = (t) => { let n = 0; for (const c of t) n += SH_NAME_COST[c] || 0; return n; };
  let t = String(text || '').trim();
  while (t.length > 1 && cost(t) > SH_NAME_Q) t = t.includes(' ') ? t.slice(0, t.lastIndexOf(' ')).trim() : t.slice(0, -1).trim();
  let h = L.h, sw = L.sw, w = shTextQuads(t, h, sw).w;
  const W = L.z1 - L.z0;
  if (w > W) { const f = W / w; h *= f; sw *= f; w = W; }
  return { h, sw, u0: (L.z0 + L.z1) / 2 - w / 2, y0: L.y0 + (L.h - h) / 2, text: t };
}
// A hull part's dressing, pure and cached per def (the part's own frame): what shipDress hangs (culled there by the other
// parts' boxes, joined across joints) and the near loft's cuts. cls, fb (freeboard amidships), k (fittings' scale);
// edge(x) -> [yd, bd] (the deck edge, linear between rings); cut { strake, frame, knuckle (depth under the sheer, or 0),
// scuppers [x], streak (its length down the side), rust [{ x, y, z, s }] (under the hawse pipes) }; rails
// [x0, x1, side, h, lifelines, step]; bulwark { x0, x1, h } (a bow's, or null); items [{ k, x, y, z, rot, foot:
// [x0, x1, z0, z1, y0, y1] }] (k: bitts, chock, cleat, hatch, vent, windlass); anchors [{ x, y, z, side }] (the hawse
// pipe on the side), chain [[x, y, z] ...] per anchor (to the windlass); bilge { x0, x1, h } (a fin's span, before the
// ship's middle 40 % is taken) or null; transom { x, staff: [x, y, z], light, flap: { z, y } | null, gate: { z, y0, y1 } |
// null } or null; num (shNumLay), name (shNameLay)
const SH_DRESS = new Map();
function shHullDress(d) {
  let D = SH_DRESS.get(d);
  if (D) return D;
  const H = shullOf(d), R = H.rings, nr = R.length, S = d.shull, E = S.ends || {}, cls = S.cls, X = cls === 'X' || cls === 'C', L = cls === 'L', M = cls === 'M', small = !(X || L || M);
  const xs = R.map((r) => r.x), mid = R[nr >> 1], fb = Math.max(0.3, mid.yd - H.wl), k = shullBand(d) / 0.4, bow = E.fore === 'closed', stern = E.aft === 'closed';
  const edge = (x) => {
    if (x <= xs[0]) return [R[0].yd, R[0].bd];
    for (let i = 1; i < nr; i++) if (x <= xs[i]) { const t = (x - xs[i - 1]) / (xs[i] - xs[i - 1] || 1); return [R[i - 1].yd + (R[i].yd - R[i - 1].yd) * t, R[i - 1].bd + (R[i].bd - R[i - 1].bd) * t]; }
    return [R[nr - 1].yd, R[nr - 1].bd];
  };
  let flared = false;
  for (const r of R) if (r.x > (H.x0 + H.x1) / 2 && r.bd > r.bw * 1.05) flared = true;
  const cut = { strake: X ? 1.6 : L ? 1.2 : M ? 1.1 : 0, frame: X || L ? 4 : cls === 'one' ? 3 : 2, knuckle: bow && (X || (M && flared)) ? 0.35 * fb : 0, scuppers: [], streak: X ? 1.2 : L ? 0.9 : M ? 0.6 : 0, rust: [] };
  const num = shNumLay(d); // (no scupper's streak through her number)
  if (!small) for (let x = H.x0 + cut.frame * 1.5; x < H.x1 - (bow ? 0.3 * d.w : cut.frame); x += cut.frame * 2) if (!num || x < num.x0 - 0.6 || x > num.x1 + 0.6) cut.scuppers.push(x);
  const items = [], rails = [], anchors = [], chain = [];
  const rh = X || L ? 1.0 : M ? 0.9 : 0.7, rn = X || L ? 3 : 2, rstep = X || L ? 1.5 : M ? 1.2 : 1.0;
  // a bow's bulwark (the fore third of the bow on an X, the bow's fore part on an L or M)
  let bulwark = null;
  if (bow && !small) { const len = X ? 0.35 * d.w : L ? 0.3 * d.w : 0.3 * d.w; bulwark = { x0: H.x1 - len, x1: H.x1, h: X ? 1.0 : L ? 0.8 : 0.5 }; }
  const xa = H.x0 + (stern ? 0.25 : 0), xb = bulwark ? bulwark.x0 : H.x1 - (bow ? 0.8 : 0);
  if (cls !== 'one' && xb - xa > 1) for (const s of [-1, 1]) rails.push([xa, xb, s, rh, rn, rstep]); // (a one-piece hull's craft has none: a RIB's tubes, a landing craft's well walls, a float, a flying boat)
  // the anchors: in their hawse pipes on a bow's sides (an X's and an L's both, an M's starboard), the chain up through
  // the deck to the windlass on the centre line
  let windlass = null;
  if (bow && !small) {
    const yh = R[nr - 1].yd - 0.75 * k, sx = shullStem(R, yh);
    if (sx != null) {
      const hx = sx - 1.1 * k, sides = M ? [1] : [-1, 1];
      windlass = { x: hx - 2.6 * k, y: edge(hx - 2.6 * k)[0], z: 0 };
      for (const s of sides) {
        const z = shHalfBeam(d, hx, yh);
        if (!(z > 0.3)) continue;
        anchors.push({ x: hx, y: yh, z: s * z, side: s });
        cut.rust.push({ x: hx, y: yh, z: s * z, s, r: 0.3 * k });
        const [yd0, bd0] = edge(hx - 0.4 * k);
        chain.push([[hx - 0.4 * k, yd0, s * Math.max(0.2, bd0 - 0.7 * k)], [windlass.x + 0.5 * k, windlass.y, s * 0.35 * k]]);
      }
      if (anchors.length) { const kw = Math.min(k, 1.6); items.push({ k: 'windlass', x: windlass.x, y: windlass.y, z: 0, rot: 0, kw, foot: [windlass.x - 0.7 * kw, windlass.x + 0.7 * kw, -0.9 * kw, 0.9 * kw, windlass.y, windlass.y + 0.9 * kw] }); } // (its drum 1.25 m tall at most: an X's at the M's scale × 1.6)
    }
  }
  // bitts every 12 m on an X, 9 on an L, 6 on an M, 0.5 m in from the deck edge, a fairlead at the edge beside each; a
  // pair at a closed end; cleats every 2 m on small craft and one-piece hulls
  const put = (kind, x, s, inb, rot, w, dz, hgt) => { const [yd, bd] = edge(x), z = s * Math.max(0.15, bd - inb); items.push({ k: kind, x, y: yd, z, rot, foot: [x - w, x + w, z - dz, z + dz, yd, yd + hgt] }); };
  if (!small) {
    const step = X ? 12 : L ? 9 : 6, b0 = H.x0 + (stern ? 1.6 : step / 2), b1 = H.x1 - (bow ? 2.5 * k + 2 : step / 2);
    const xsB = [];
    for (let x = b0; x <= b1 + 1e-6; x += step) xsB.push(x);
    if (bow && b1 - (xsB[xsB.length - 1] || -1e9) > 2) xsB.push(b1);
    for (const x of xsB) for (const s of [-1, 1]) { put('bitts', x, s, 0.5 + 0.22, 0, 0.55, 0.22, 0.5); put('chock', x + 1.0, s, 0.12, Math.PI / 2, 0.3, 0.1, 0.3); }
  } else if (!(cls === 'one' && S.step != null && !S.tubes && E.fore !== 'ramp' && d.w > 10)) { // (a flying boat's hull: no cleats along her)
    for (let x = H.x0 + 0.6; x < H.x1 - 0.6; x += 2) for (const s of [-1, 1]) put('cleat', x, s, 0.12, 0, 0.175, 0.04, 0.11);
  }
  // a hatch and two mushroom vents on a bow's foredeck, a hatch amidships on a midsection (off the centre line)
  if (bow && !small) {
    const hx = (windlass ? windlass.x : H.x1 - 4) - 2.2 * k, w = X ? 1.5 : L ? 1.2 : 0.9, [yd] = edge(hx);
    items.push({ k: 'hatch', x: hx, y: yd, z: 0, rot: 0, w, foot: [hx - w / 2 - 0.05, hx + w / 2 + 0.05, -w / 2 - 0.05, w / 2 + 0.05, yd, yd + 0.13] });
    for (const s of [-1, 1]) { const vx = hx - w / 2 - 0.9, [vy, vb] = edge(vx), vz = s * Math.min(vb - 1.2, 1.4 * k); if (Math.abs(vz) > 0.5) items.push({ k: 'vent', x: vx, y: vy, z: vz, rot: 0, foot: [vx - 0.28, vx + 0.28, vz - 0.28, vz + 0.28, vy, vy + 0.68] }); }
  }
  if (!bow && !stern && !small) { const hx = (H.x0 + H.x1) / 2, w = X ? 1.5 : L ? 1.2 : 0.9, [yd, bd] = edge(hx), z = Math.min(bd * 0.55, bd - w); if (z > w / 2) items.push({ k: 'hatch', x: hx, y: yd, z, rot: 0, w, foot: [hx - w / 2 - 0.05, hx + w / 2 + 0.05, z - w / 2 - 0.05, z + w / 2 + 0.05, yd, yd + 0.13] }); }
  // bilge keels (a midsection's: shipDress keeps the parts of them in the ship's middle 40 %)
  const bilge = !bow && !stern && !small && !S.tubes ? { x0: H.x0, x1: H.x1, h: X ? 0.4 : L ? 0.3 : 0.2 } : null;
  // the transom: the ensign staff, the stern light (its corners' bitts and fairleads are the row's first pair, 1.6 m in),
  // an X's stern flap, an M's stern gate's outline (a tone step in the near loft)
  let transom = null;
  if (stern && cls !== 'one') {
    const r0 = R[0], x = r0.x, [yd, bd] = edge(x + 0.3);
    transom = { x, staff: [x + 0.25, yd, 0], light: [x + 0.25, yd, Math.min(0.6, bd * 0.3)], flap: null, gate: null };
    if (X && r0.yk < H.wl) { const zb = shHalfBeam(d, x, r0.yk + 0.15); if (zb > 1) transom.flap = { z: zb * 0.8, y: r0.yk }; }
    if (M) { const y1 = r0.yd - 1.0, y0 = H.wl + shullBand(d) / 2 + 0.25; if (y1 - y0 > 0.6) transom.gate = { z: Math.min(1.0, shHalfBeam(d, x, y0) - 0.6), y0, y1 }; }
  }
  D = { cls, small, fb, k, edge, xs, cut, rails, bulwark, items, anchors, chain, windlass, bilge, transom, num, name: shNameLay(d), flared };
  SH_DRESS.set(d, D);
  return D;
}
// A ship's other parts' boxes (shipBox: every part with a def that is no hull and not inner) and whether a box [x0, x1,
// y0, y1, z0, z1] (the vessel's frame) comes within 0.2 m of one: what the dressing is culled by, 2D and 3D alike
function shDressBoxes(ps) { return ps.filter((p) => p && p.def && !p.def.shull && !p.def.inner).map((p) => ({ p, b: shipBox(p) })); }
// (a box wholly under the fitting's foot, a launcher flush with the deck under an ensign staff, never culls it: only one
// that reaches over its foot, 0.2 m round it every other way)
function shBlocked(others, b) { for (const o of others) { const B = o.b; if (b[0] < B[1] + 0.2 && b[1] > B[0] - 0.2 && b[2] < B[3] - 0.01 && b[3] > B[2] - 0.2 && b[4] < B[5] + 0.2 && b[5] > B[4] - 0.2) return true; } return false; }
// The rails of a ship's hulls (ps: her parts), in the vessel's frame, as 3D's shipDress hangs them and shullDraw draws
// them: every unturned hull's runs (shHullDress rails) gathered per side, height and line (the hull's z), joined where
// one ends where the next begins with their deck edges meeting there (within 5 cm: a catamaran's two hulls, two lines
// stacked or a line of mixed classes never share a rail), cut where a part stands (0.2 m round its box), stretches under
// 1.5 m dropped; the stanchions laid evenly along each stretch, each
// on the segment it stands on, 0.1 m in from the deck edge. stealthOf(p): a stealth ship's hull (no rails). Map part ->
// [{ st: [[x, y, z, stands]] (stands: false in a fitting's foot), pts: [[x, y, z]] (its lifelines' line: its stanchions
// and the next one past them), n (lifelines), h (height) }]
function shRailRuns(ps, stealthOf, boxes) {
  const hulls = ps.filter((p) => p && p.def && p.def.shull), others = boxes || shDressBoxes(ps), runs = new Map(), out = new Map(), feet = []; // (boxes: shDressBoxes(ps), when the caller has them)
  for (const p of hulls) {
    if ((p.rot || 0) & 3) continue;
    for (const it of shHullDress(p.def).items) { const f = it.foot, z = partZ(p); feet.push([p.x + f[0] - 0.06, p.x + f[1] + 0.06, z + f[2] - 0.06, z + f[3] + 0.06]); } // (no stanchion stands in a fairlead or a cleat)
    if (stealthOf && stealthOf(p)) continue;
    const D = shHullDress(p.def);
    for (const [x0, x1, side, h, n, step] of D.rails) {
      const k = side + '|' + h + '|' + n + '|' + step + '|' + Math.round(partZ(p) * 20);
      if (!runs.has(k)) runs.set(k, []);
      runs.get(k).push({ p, a: p.x + x0, b: p.x + x1, side, h, n, step, D });
    }
  }
  const onFoot = (x, z) => feet.some((f) => x > f[0] && x < f[1] && z > f[2] && z < f[3]);
  const edgeAt = (r, x) => { const [yd, bd] = r.D.edge(x - r.p.x); return [r.p.y + yd, partZ(r.p) + r.side * bd]; };
  for (const R of runs.values()) {
    R.sort((u, v) => u.a - v.a || u.p.y - v.p.y);
    const spans = [];
    for (const r of R) { // (onto the span whose last segment ends where it begins, deck edge to deck edge)
      const e0 = edgeAt(r, r.a), last = spans.find((sp) => { const q = sp.segs[sp.segs.length - 1]; if (Math.abs(sp.b - r.a) > 0.05) return false; const e1 = edgeAt(q, q.b); return Math.abs(e1[0] - e0[0]) <= 0.05 && Math.abs(e1[1] - e0[1]) <= 0.05; });
      if (last) { last.b = Math.max(last.b, r.b); last.segs.push(r); } else spans.push({ a: r.a, b: r.b, segs: [r] });
    }
    for (const sp of spans) {
      const { side, h, n, step } = sp.segs[0], at = (x) => { const sg = sp.segs.find((q) => x >= q.a - 1e-6 && x <= q.b + 1e-6) || sp.segs[0], [yd, bd] = sg.D.edge(x - sg.p.x); return { y: sg.p.y + yd, z: partZ(sg.p) + side * Math.max(0.1, bd - 0.1), p: sg.p }; };
      let free = [[sp.a, sp.b]];
      for (const o of others) {
        const B = o.b;
        if (B[1] + 0.2 <= sp.a || B[0] - 0.2 >= sp.b) continue; // (nowhere along it)
        const y = at(Math.min(Math.max((B[0] + B[1]) / 2, sp.a), sp.b));
        if (!(B[5] + 0.2 > y.z - 0.05 && B[4] - 0.2 < y.z + 0.05 && B[3] + 0.2 > y.y && B[2] - 0.2 < y.y + h)) continue;
        const c0 = B[0] - 0.2, c1 = B[1] + 0.2;
        free = free.flatMap(([u, v]) => (c1 <= u || c0 >= v ? [[u, v]] : [[u, Math.min(v, c0)], [Math.max(u, c1), v]].filter(([a, b]) => b - a > 1e-6)));
      }
      for (const [u, v] of free) {
        if (v - u < 1.5) continue;
        const k = Math.max(1, Math.round((v - u) / step)), st = [];
        for (let j = 0; j <= k; j++) { const xv = u + ((v - u) * j) / k; st.push({ x: xv, ...at(xv) }); }
        // (a part's lifelines run between its own stanchions and on to the joint either side, where the next part's take
        // over: each piece within its own hull's outline, the line unbroken across the joint)
        // (at the joint, its own deck edge: the next part's begins there too)
        for (let j = 0; j <= k; ) {
          const p0 = st[j].p, run = { st: [], pts: [], n, h }, sg = sp.segs.find((q) => q.p === p0 && st[j].x >= q.a - 1e-6 && st[j].x <= q.b + 1e-6) || { a: -Infinity, b: Infinity };
          const cross = (a, b, xb) => { if (sg.D) { const [yd, bd] = sg.D.edge(xb - sg.p.x); return [xb, sg.p.y + yd, partZ(sg.p) + side * Math.max(0.1, bd - 0.1)]; } const t = (xb - a.x) / (b.x - a.x || 1); return [xb, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t]; };
          let j1 = j;
          while (j1 <= k && st[j1].p === p0) j1++;
          if (j > 0) run.pts.push(cross(st[j - 1], st[j], Math.min(Math.max(sg.a, st[j - 1].x), st[j].x)));
          for (let i = j; i < j1; i++) {
            const q = st[i], xs = sg.p ? Math.min(Math.max(q.x, sg.a + 0.03), sg.b - 0.03) : q.x; // (a stanchion at a joint kept on its own segment)
            run.pts.push([q.x, q.y, q.z]);
            if (xs === q.x) run.st.push([q.x, q.y, q.z, !onFoot(q.x, q.z)]);
            else { const [yd, bd] = sg.D.edge(xs - sg.p.x), zs = partZ(sg.p) + side * Math.max(0.1, bd - 0.1); run.st.push([xs, sg.p.y + yd, zs, !onFoot(xs, zs)]); }
          }
          if (j1 <= k) run.pts.push(cross(st[j1 - 1], st[j1], Math.max(Math.min(sg.b, st[j1].x), st[j1 - 1].x)));
          if (!out.has(p0)) out.set(p0, []);
          out.get(p0).push(run);
          j = j1;
        }
      }
    }
  }
  return out;
}
// The plating in its paint (haze grey unless painted), lighter up to the deck edge; plate seams along the sheer and
// welded frames every 4 m; the black boot-top band round the design waterline and the antifouling red under it; the
// deck edge and a rubbing strake under it; on a bow (a closed fore end) the hawse pipe and its anchor, and draft marks
// up the stem; on a closed stern the transom's edge and its marks. X-ray: the plating faint, the outline and the
// waterline; the armour view: the outline in the plating's thickness colour.
function shullDraw(ctx, p, lw) {
  const H = shullOf(p.def), d = p.def, S = d.shull, E = S.ends || {}, R = H.rings, n = R.length, x = p.x, y = p.y, wl = y + H.wl, bt = shullBand(d);
  const l = x + H.x0, r = x + H.x1, lo = y - d.h / 2 - 0.1, hi = y + d.h / 2 + 0.1, X = PartPaint.xray, a0 = ctx.globalAlpha, sk = PartPaint.skin;
  if (X) ctx.globalAlpha = a0 * 0.25;
  ctx.save();
  ctx.beginPath(); shullPath(ctx, p); ctx.clip();
  ctx.fillStyle = sk && (sk.camo || sk.paint) ? skinFill(ctx, l, r) : shBase(); ctx.fillRect(l, lo, r - l, hi - lo);
  if (!PartPaint.flat) { // (light from above: the topsides brighter toward the deck edge)
    const g = ctx.createLinearGradient(0, wl, 0, y + d.h / 2);
    g.addColorStop(0, 'rgba(0,0,0,0.16)'); g.addColorStop(0.7, 'rgba(255,255,255,0.03)'); g.addColorStop(1, 'rgba(255,255,255,0.12)');
    ctx.fillStyle = g; ctx.fillRect(l, wl, r - l, hi - wl);
  }
  const SP = sk && sk.band && !sk.camo ? shStripe(d) : null; // [WP5] (a paint's slanted band on a bow: patrol white's)
  if (SP) for (const [c0, c1, ci] of SP.bands) { ctx.fillStyle = sk.band[ci]; ctx.beginPath(); ctx.moveTo(x + c0 + SP.k * (lo - y), lo); ctx.lineTo(x + c1 + SP.k * (lo - y), lo); ctx.lineTo(x + c1 + SP.k * (hi - y), hi); ctx.lineTo(x + c0 + SP.k * (hi - y), hi); ctx.closePath(); ctx.fill(); }
  // the antifouling and the boot-top
  ctx.fillStyle = SH_RED; ctx.fillRect(l, lo, r - l, wl - bt / 2 - lo);
  ctx.fillStyle = SH_BOOT; ctx.fillRect(l, wl - bt / 2, r - l, bt);
  // plate seams: strakes along the sheer (1.1 m apart, down from the deck) and welded frames every 4 m
  const lw2 = Math.max(lw * 0.45, 0.012), frames = [];
  for (let fx = Math.ceil((H.x0 + 0.5) / 4) * 4; fx < H.x1 - 0.5; fx += 4) frames.push(x + fx);
  ctx.lineWidth = lw2; ctx.strokeStyle = 'rgba(10,14,18,0.28)'; ctx.beginPath();
  for (let k = 1; k < 8; k++) for (let i = 0; i < n; i++) { const yy = y + R[i].yd - k * 1.1; if (i) ctx.lineTo(x + R[i].x, yy); else ctx.moveTo(x + R[i].x, yy); }
  for (const fx of frames) { ctx.moveTo(fx, lo); ctx.lineTo(fx, hi); }
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.10)'; ctx.beginPath(); // (each frame's lit lip)
  for (const fx of frames) { ctx.moveTo(fx + lw2, wl + bt / 2); ctx.lineTo(fx + lw2, hi); }
  ctx.stroke();
  // the deck edge (a dark line along the sheer) and a rubbing strake under it
  const sheer = (off, wd, col) => { ctx.lineWidth = wd; ctx.strokeStyle = col; ctx.beginPath(); for (let i = 0; i < n; i++) { const yy = y + R[i].yd - off; if (i) ctx.lineTo(x + R[i].x, yy); else ctx.moveTo(x + R[i].x, yy); } ctx.stroke(); };
  const sk0 = Math.min(0.55, 0.12 + bt * 0.6);
  sheer(sk0 + bt * 0.05, bt * 0.16, 'rgba(10,14,18,0.35)');
  sheer(sk0, bt * 0.12, shTone(0.18));
  sheer(0.03, Math.max(0.05, bt * 0.15), 'rgba(12,15,19,0.75)');
  const k = bt / 0.4; // (fittings to the hull's scale: 1 on the M class)
  // [WP16b] the hull's dressing (shHullDress, as 3D's): the knuckle line, her number on the bow (PartPaint.ship's, in the
  // label patch's ink), no anchor on a stealth ship
  const DR = shHullDress(d), VS = PartPaint.ship, stealth = !!(VS && VS.stealth);
  if (DR.cut.knuckle && !stealth) { sheer(DR.cut.knuckle, Math.max(lw2 * 1.6, 0.03), 'rgba(255,255,255,0.13)'); sheer(DR.cut.knuckle + 0.04, lw2, 'rgba(10,14,18,0.22)'); }
  const ink = stealth || p.skin === 'navyDark' ? '#3a3f44' : sk && sk.camo ? '#f0ecee' : sk && sk.band ? '#1e1e20' : '#f0ecee';
  if (DR.num && VS && VS.no != null && !X) {
    const N = DR.num, s = String(VS.no).replace(/[^0-9]/g, '');
    ctx.fillStyle = ink; ctx.beginPath();
    for (const Q of shTextQuads(s, N.h, N.sw).quads) Q.forEach(([u, v], i) => (i ? ctx.lineTo(x + N.x0 + u, y + N.y0 + v) : ctx.moveTo(x + N.x0 + u, y + N.y0 + v)));
    ctx.fill('nonzero');
  }
  if (E.fore === 'closed' && !stealth) {
    // the hawse pipe, a little aft of the stem and under the deck edge, and its anchor stowed in it
    const yh = y + R[n - 1].yd - 0.75 * k, sx = shullStem(R, yh - y);
    if (sx != null) {
      const hx = x + sx - 1.1 * k;
      ctx.beginPath(); ctx.ellipse(hx, yh, 0.26 * k, 0.19 * k, 0.2, 0, TAU); ctx.fillStyle = shTone(-0.25); ctx.fill();
      ctx.beginPath(); ctx.ellipse(hx, yh, 0.18 * k, 0.13 * k, 0.2, 0, TAU); ctx.fillStyle = '#0d0f12'; ctx.fill();
      ctx.lineWidth = 0.07 * k; ctx.strokeStyle = '#2b2f34'; ctx.beginPath(); ctx.moveTo(hx, yh - 0.1 * k); ctx.lineTo(hx + 0.05 * k, yh - 0.62 * k); ctx.stroke(); // the anchor's shank
      ctx.beginPath(); ctx.moveTo(hx - 0.22 * k, yh - 0.5 * k); ctx.quadraticCurveTo(hx + 0.05 * k, yh - 0.82 * k, hx + 0.3 * k, yh - 0.48 * k); ctx.stroke(); // and its flukes
      ctx.lineWidth = lw2; ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.beginPath(); ctx.ellipse(hx, yh, 0.27 * k, 0.2 * k, 0.2, Math.PI * 0.9, Math.PI * 1.6); ctx.stroke();
    }
  }
  // draft marks: short white bars every half metre up from the keel to a metre over the waterline, by the stem and the
  // transom (longer ones at whole metres)
  ctx.fillStyle = 'rgba(236,240,242,0.85)';
  let ymin = Infinity;
  for (const q of R) ymin = Math.min(ymin, q.yk);
  for (let yy = Math.ceil(ymin * 2) / 2; yy <= H.wl + 1.01; yy += 0.5) {
    const big = Math.abs(yy - Math.round(yy)) < 1e-6, kk = Math.min(k, 1.6), bw = (big ? 0.34 : 0.2) * kk, bh = 0.07 * kk;
    if (E.fore === 'closed') { const sx = shullStem(R, yy + 0.06); if (sx != null) ctx.fillRect(x + sx - 0.45 * k - bw, y + yy, bw, bh); }
    if (E.aft === 'closed' && yy > R[0].yk + 0.1) ctx.fillRect(l + 0.25 * k, y + yy, bw, bh);
  }
  if (E.aft === 'closed') { ctx.fillStyle = 'rgba(10,14,18,0.3)'; ctx.fillRect(l, lo, 0.12 * k, hi - lo); } // the transom's edge
  if (E.fore === 'ramp') { // [WP5] the ramp across the fore end: its plate, ribs and the hinge at its foot
    const RL = shRampLay(d), rx = x + RL.x, ry = y + RL.y;
    ctx.fillStyle = shTone(-0.12); ctx.fillRect(rx - 0.35, ry, 0.35, RL.h);
    ctx.fillStyle = 'rgba(10,14,18,0.35)'; for (let i = 1; i < 5; i++) ctx.fillRect(rx - 0.35, ry + (RL.h * i) / 5, 0.35, 0.05);
    ctx.fillRect(rx - 0.38, ry, 0.05, RL.h);
    ctx.beginPath(); ctx.arc(rx - 0.15, ry + 0.12, 0.09, 0, TAU); ctx.fillStyle = '#2b2f34'; ctx.fill();
  }
  if (S.step != null) { ctx.fillStyle = 'rgba(10,14,18,0.55)'; const sx = x + S.step; ctx.fillRect(sx - 0.03, lo, 0.06, wl - lo + 0.05); } // [WP5] (a planing step's edge)
  ctx.restore();
  if (S.tubes && !X) { // [WP5] a RIB's buoyancy tubes along the gunwale (shTubeLay), a lit top and their seams
    const T = shTubeLay(d), path = () => { ctx.beginPath(); T.pts.forEach(([px, py], i) => (i ? ctx.lineTo(x + px, y + py) : ctx.moveTo(x + px, y + py))); };
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    path(); ctx.lineWidth = T.r * 2; ctx.strokeStyle = '#3b4046'; ctx.stroke();
    path(); ctx.lineWidth = T.r * 0.5; ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.save(); ctx.translate(0, T.r * 0.45); ctx.stroke(); ctx.restore();
    ctx.lineCap = 'butt'; ctx.fillStyle = 'rgba(0,0,0,0.35)';
    for (let i = 1; i < T.pts.length - 1; i += 6) { const [px, py] = T.pts[i]; ctx.fillRect(x + px - 0.02, y + py - T.r, 0.04, T.r * 2); }
  }
  ctx.globalAlpha = a0;
  ctx.beginPath(); shullPath(ctx, p);
  if (X) {
    ctx.lineWidth = lw; ctx.strokeStyle = 'rgba(170,205,240,0.9)'; ctx.stroke();
    ctx.save(); ctx.beginPath(); shullPath(ctx, p); ctx.clip(); ctx.setLineDash([lw * 4, lw * 3]); ctx.beginPath(); ctx.moveTo(l, wl); ctx.lineTo(r, wl); ctx.strokeStyle = 'rgba(80,170,255,0.9)'; ctx.stroke(); ctx.restore();
    ctx.beginPath(); shullPath(ctx, p);
  } else { ctx.lineWidth = lw; ctx.strokeStyle = 'rgba(8,11,16,0.9)'; ctx.stroke(); }
  if (PartPaint.armour && d.armour) { const mm = p.mm != null ? p.mm : d.armour.mm; ctx.lineWidth = lw * 2.5; ctx.strokeStyle = gvMmColour(mm); ctx.stroke(); }
  if (!X) shullDress2D(ctx, p, lw, DR, stealth, ink);
}
// [WP16b] a hull's side-visible dressing in 2D, from the numbers 3D hangs it by (shHullDress, shRailRuns) and culled as
// there by the design's other parts (PartPaint.ship.parts, when the part is one of them; a part drawn alone, or turned,
// shows its uncut runs): the rails (stanchions and lifelines along the sheer, both sides), a bow's bulwark, the deck
// fittings seen from the side (bitts, fairleads, cleats, hatches, vents, the windlass), the transom's ensign staff and
// stern light, and her name's letters seen edge on along the transom (a stealth ship: her hatches only)
const SH_RAIL2D = new WeakMap();
function shullDress2D(ctx, p, lw, D, stealth, ink) {
  const d = p.def, VS = PartPaint.ship, own = !!(VS && Array.isArray(VS.parts) && VS.parts.includes(p) && !((p.rot || 0) & 3)), x = p.x, y = p.y, z = partZ(p);
  let RR, others;
  if (own) {
    let c = SH_RAIL2D.get(VS);
    if (!c) { const o = shDressBoxes(VS.parts); SH_RAIL2D.set(VS, (c = { rails: shRailRuns(VS.parts, () => stealth, o), others: o })); }
    RR = c.rails.get(p) || []; others = c.others;
  } else {
    let c = SH_RAIL2D.get(d);
    if (!c) { const q = { def: d, x: 0, y: 0, rot: 0 }; SH_RAIL2D.set(d, (c = { rails: shRailRuns([q], null).get(q) || [] })); }
    RR = stealth ? [] : c.rails.map((r) => ({ ...r, st: r.st.map((s) => [s[0] + x, s[1] + y, s[2] + z, s[3]]), pts: r.pts.map((s) => [s[0] + x, s[1] + y, s[2] + z]) })); others = [];
  }
  const inBox = (f) => own && shBlocked(others, [x + f[0], x + f[1], y + f[4], y + f[5], z + f[2], z + f[3]]);
  const steel = '#2b2f34', paint = shTone(-0.08), thin = Math.max(lw * 0.6, 0.035);
  // the rails: the far side's first (a shade darker), then the near side's
  for (const far of [true, false]) for (const { st, pts, n, h } of RR) {
    if (!st.length || (st[0][2] < z) !== far) continue;
    ctx.fillStyle = far ? shTone(-0.22) : paint;
    for (const q of st) if (q[3]) ctx.fillRect(q[0] - 0.03, q[1], 0.06, h);
    ctx.lineWidth = thin; ctx.strokeStyle = far ? shTone(-0.22) : paint; ctx.beginPath();
    for (let m = 1; m <= n; m++) { const yy = (h * m) / n - (m === n ? 0.05 : 0); pts.forEach((q, i) => (i ? ctx.lineTo(q[0], q[1] + yy) : ctx.moveTo(q[0], q[1] + yy))); }
    ctx.stroke();
  }
  const H = shullOf(d);
  // a bow's bulwark: a plate along the deck edge from its after end to the stem
  if (D.bulwark && !stealth) {
    const B = D.bulwark, R = H.rings.filter((r) => r.x >= B.x0 - 1e-6 && r.bd > 0.2);
    // (a ring bay at a time, drawn where either side's stands: 3D's culling)
    const bay = (i) => { const a = R[i], b = R[i + 1], z0 = Math.min(a.bd, b.bd) - 0.08, z1 = Math.max(a.bd, b.bd); return [-1, 1].some((s) => !inBox([a.x, b.x, s > 0 ? z0 : -z1, s > 0 ? z1 : -z0, Math.min(a.yd, b.yd), Math.max(a.yd, b.yd) + B.h])); };
    ctx.fillStyle = shTone(0.04); ctx.lineWidth = thin; ctx.strokeStyle = 'rgba(10,14,18,0.6)';
    for (let i = 0; i + 1 < R.length; i++) {
      if (!bay(i)) continue;
      const a = R[i], b = R[i + 1];
      ctx.beginPath(); ctx.moveTo(x + a.x, y + a.yd); ctx.lineTo(x + b.x, y + b.yd); ctx.lineTo(x + b.x, y + b.yd + B.h); ctx.lineTo(x + a.x, y + a.yd + B.h); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(x + a.x, y + a.yd + B.h); ctx.lineTo(x + b.x, y + b.yd + B.h); ctx.stroke();
    }
  }
  // the deck's fittings, seen from the side
  for (const it of D.items) {
    if (stealth && it.k !== 'hatch') continue;
    if (inBox(it.foot)) continue;
    const f = it.foot, X0 = x + f[0], X1 = x + f[1], Y0 = y + f[4], Y1 = y + f[5], w = X1 - X0, hh = Y1 - Y0;
    ctx.fillStyle = steel;
    if (it.k === 'bitts') { ctx.fillRect(X0 + 0.1 * w, Y0, 0.8 * w, 0.06); for (const t of [0.25, 0.75]) ctx.fillRect(X0 + t * w - 0.09, Y0, 0.18, hh); }
    else if (it.k === 'chock') { ctx.fillRect(X0, Y0, w, hh * 0.45); ctx.fillRect(X0, Y0 + hh * 0.75, w, hh * 0.25); }
    else if (it.k === 'cleat') { ctx.fillRect(X0 + w * 0.3, Y0, w * 0.4, hh * 0.6); ctx.fillRect(X0, Y0 + hh * 0.6, w, hh * 0.4); }
    else if (it.k === 'hatch') { ctx.fillStyle = shTone(-0.15); ctx.fillRect(X0, Y0, w, hh); }
    else if (it.k === 'vent') { ctx.fillRect(x + it.x - 0.07, Y0, 0.14, hh * 0.7); ctx.beginPath(); ctx.ellipse(x + it.x, Y0 + hh * 0.72, w / 2, hh * 0.28, 0, 0, Math.PI); ctx.fill(); }
    else if (it.k === 'windlass') { ctx.fillRect(X0 + 0.15 * w, Y0, 0.7 * w, hh * 0.15); ctx.beginPath(); ctx.arc(x + it.x, Y0 + hh * 0.55, Math.min(w, hh) * 0.32, 0, TAU); ctx.fill(); }
  }
  // the transom: the ensign staff and the stern light; her name seen edge on (its height in the label's ink)
  const T = D.transom;
  if (T && !stealth) {
    if (!inBox([T.staff[0] - 0.1, T.staff[0] + 0.1, -0.1, 0.1, T.staff[1], T.staff[1] + 2.4])) { ctx.lineWidth = 0.045; ctx.strokeStyle = '#e8ecee'; ctx.beginPath(); ctx.moveTo(x + T.staff[0], y + T.staff[1]); ctx.lineTo(x + T.staff[0], y + T.staff[1] + 2.4); ctx.stroke(); }
    if (!inBox([T.light[0] - 0.1, T.light[0] + 0.1, T.light[2] - 0.1, T.light[2] + 0.1, T.light[1], T.light[1] + 0.2])) { ctx.fillStyle = steel; ctx.fillRect(x + T.light[0] - 0.06, y + T.light[1], 0.12, 0.14); ctx.fillStyle = '#fff4d8'; ctx.fillRect(x + T.light[0] - 0.05, y + T.light[1] + 0.14, 0.1, 0.07); }
  }
  if (D.name && VS && VS.name && !((p.rot || 0) & 3)) {
    const s = String(VS.name).toUpperCase().replace(/[^A-Z0-9 -]/g, '');
    if (s.trim()) { const F = shNameFit(D.name, s); ctx.fillStyle = ink; ctx.fillRect(x + H.x0, y + F.y0, Math.max(0.05, lw), F.h); }
  }
}
// ---- the slice's ship kit (gvKit's tkit styles, dispatched from there: SH_KIT): the wheelhouse (a deckhouse with a raked
// front, windows round its upper half), the propeller (seen edge on: its hub, shaft and two blades) and the rudder (a
// spade on its stock, the leading edge forward, under the waterline in antifouling red)
// ==== [C1] a carrier's flight deck (CV_KIT: the shAir tab's slabs, sponsons, lifts, catapults, wires, ski jump and the
// Hangar Deck inside her). Side, plan and end views; parts3d's recipes (CVK) build their models from the same numbers
// (cvRampPts: the ski jump's profile, 2D = 3D) ====
const CV_KIT = new Set(['fdeck', 'catapult', 'arrest', 'skiJump', 'acLift', 'hangarDeck']);
const CV_NONSKID = '#4b5054', CV_LINE = '#e8e8e2', CV_YEL = '#d9b82c', CV_DARK = '#25282b';
// the ski jump's side profile (part frame, aft to fore along its top): its foot the slabs' thickness up (1.2 m: it meets
// their top), rising as a parabola to its lip at the box's top, its exit angle about def.skiJump.ang. n + 1 points
function cvRampPts(d, n = 12) {
  const w = d.w, h = d.h, foot = Math.min(1.2, h * 0.3), out = [];
  for (let i = 0; i <= n; i++) { const u = i / n; out.push([-w / 2 + w * u, -h / 2 + foot + (h - foot) * u * u]); }
  return out;
}
// the four cables' places along an arresting gear (x), 12 m apart from its aft quarter
function cvWires(d) { const k = (d.arrest && d.arrest.n) || 4, step = Math.min(12, (d.w * 0.8) / Math.max(1, k - 1)), x0 = -((k - 1) * step) / 2; return Array.from({ length: k }, (_, i) => x0 + i * step); }
function cvKit(ctx, p, lw) {
  const d = p.def, x = p.x, y = p.y, w = d.w, h = d.h, l = x - w / 2, r = x + w / 2, b = y - h / 2, t = y + h / 2, st = d.style;
  ctx.lineWidth = lw * 0.7; ctx.strokeStyle = GV_INK;
  if (st === 'fdeck' || st === 'acLift') { // (a slab of deck: its plated edge, the non-skid top; a lift's yellow edge)
    ctx.fillStyle = shBase(); ctx.fillRect(l, b, w, h); ctx.strokeRect(l, b, w, h);
    ctx.fillStyle = CV_NONSKID; ctx.fillRect(l, t - Math.min(0.25, h * 0.3), w, Math.min(0.25, h * 0.3));
    if (st === 'acLift') { ctx.fillStyle = CV_YEL; ctx.fillRect(l, b + h * 0.35, w, h * 0.12); ctx.fillStyle = CV_DARK; ctx.fillRect(l + 0.3, b, 0.2, h); ctx.fillRect(r - 0.5, b, 0.2, h); }
    else { ctx.lineWidth = lw * 0.4; ctx.strokeStyle = 'rgba(10,12,14,0.35)'; ctx.beginPath(); for (let u = l + 4; u < r - 1; u += 4) { ctx.moveTo(u, b); ctx.lineTo(u, t - 0.25); } ctx.stroke(); }
    return;
  }
  if (st === 'catapult') { // (its slot flush in the deck, the shuttle at the aft end and the blast deflector folded behind it)
    ctx.fillStyle = CV_DARK; ctx.fillRect(l, b, w, h);
    ctx.fillStyle = CV_YEL; ctx.fillRect(l + 2, t - 0.02, 1.2, 0.35); ctx.strokeRect(l + 2, t - 0.02, 1.2, 0.35);
    ctx.fillStyle = shTone(-0.2); ctx.fillRect(l - 0.6, b, 0.5, h + 0.15);
    return;
  }
  if (st === 'arrest') { // (the cables across her deck on their bow springs: posts and the wire over them)
    ctx.fillStyle = CV_DARK; ctx.fillRect(l, b, w, h * 0.4);
    for (const u of cvWires(d)) { ctx.fillStyle = CV_LINE; ctx.fillRect(x + u - 0.15, b, 0.3, h); ctx.strokeRect(x + u - 0.15, b, 0.3, h); }
    return;
  }
  if (st === 'skiJump') { // (the ramp: plated sides, its non-skid top and the yellow lip)
    const P = cvRampPts(d).map(([u, v]) => [x + u, y + v]);
    gvPoly(ctx, [[l, b], [r, b], ...P.slice().reverse()]); ctx.fillStyle = shBase(); ctx.fill(); ctx.stroke();
    ctx.lineWidth = Math.max(lw * 2, 0.25); ctx.strokeStyle = CV_NONSKID; ctx.beginPath(); P.forEach(([u, v], i) => (i ? ctx.lineTo(u, v) : ctx.moveTo(u, v))); ctx.stroke();
    ctx.fillStyle = CV_YEL; ctx.fillRect(r - 0.4, t - 0.3, 0.4, 0.3);
    ctx.lineWidth = lw * 0.4; ctx.strokeStyle = 'rgba(10,12,14,0.35)'; ctx.beginPath(); for (let i = 1; i < 6; i++) { const u = l + (w * i) / 6; ctx.moveTo(u, b); ctx.lineTo(u, P[Math.round((12 * i) / 6)][1] - 0.2); } ctx.stroke();
    return;
  }
  if (st === 'hangarDeck') { // (inside her: the hangar's floor, its overhead and the aircraft parked in it, wings folded)
    ctx.fillStyle = '#3a3f44'; ctx.fillRect(l, b, w, h); ctx.strokeRect(l, b, w, h);
    ctx.fillStyle = '#5b6167'; ctx.fillRect(l, b, w, 0.3); ctx.fillRect(l, t - 0.4, w, 0.4);
    ctx.fillStyle = '#8b939a';
    for (const u of [-w * 0.3, w * 0.05, w * 0.38]) { const ax = x + u, ay = b + 0.3; ctx.beginPath(); ctx.moveTo(ax - 7, ay + 1.6); ctx.lineTo(ax + 7, ay + 1.4); ctx.lineTo(ax + 7.6, ay + 1.9); ctx.lineTo(ax - 4, ay + 2.4); ctx.lineTo(ax - 6.6, ay + 4.6); ctx.lineTo(ax - 7.4, ay + 4.6); ctx.closePath(); ctx.fill(); }
  }
}
function cvKitPlan(ctx, p, lw) { // (seen from above, part frame: x forward, z across)
  const d = p.def, w = d.w, D = d.depth || w, l = -w / 2, r = w / 2, n = -D / 2, f = D / 2, st = d.style;
  ctx.fillStyle = st === 'catapult' || st === 'arrest' ? CV_DARK : st === 'hangarDeck' ? '#3a3f44' : CV_NONSKID; ctx.fillRect(l, n, w, D);
  if (st === 'fdeck') { ctx.fillStyle = CV_LINE; if (D >= 30) for (let u = l + 2; u < r - 3; u += 8) ctx.fillRect(u, -0.25, 3, 0.5); ctx.fillRect(l, n + 0.4, w, 0.3); ctx.fillRect(l, f - 0.7, w, 0.3); }
  else if (st === 'acLift') { ctx.fillStyle = CV_YEL; ctx.fillRect(l, n, w, 0.4); ctx.fillRect(l, f - 0.4, w, 0.4); ctx.fillRect(l, n, 0.4, D); ctx.fillRect(r - 0.4, n, 0.4, D); }
  else if (st === 'catapult') { ctx.fillStyle = '#111315'; ctx.fillRect(l, -0.1, w, 0.2); ctx.fillStyle = CV_YEL; ctx.fillRect(l + 2, -0.6, 1.2, 1.2); }
  else if (st === 'arrest') { ctx.fillStyle = CV_LINE; for (const u of cvWires(d)) ctx.fillRect(u - 0.06, n, 0.12, D); }
  else if (st === 'skiJump') { ctx.fillStyle = CV_YEL; ctx.fillRect(l, -0.2, w, 0.4); ctx.fillRect(r - 0.4, n, 0.4, D); }
}
function cvKitEnd(ctx, p, lw, end) { // (from ahead or astern: its section)
  const d = p.def, h = d.h, D = d.depth || d.w, n = -D / 2, b = -h / 2;
  ctx.fillStyle = d.style === 'catapult' || d.style === 'arrest' ? CV_DARK : d.style === 'hangarDeck' ? '#3a3f44' : shBase(); ctx.fillRect(n, b, D, h);
  if (d.style !== 'hangarDeck') { ctx.fillStyle = CV_NONSKID; ctx.fillRect(n, h / 2 - Math.min(0.25, h * 0.3), D, Math.min(0.25, h * 0.3)); }
  void end; void lw;
}
// [WP5] the rest of the ships' kit (SH_KIT2: shKit2 and its plan and end views, after shKitEnd) joins them
const SH_KIT2 = new Set(['bridgeL', 'console', 'house', 'shStealth', 'lattice', 'pole', 'funnel', 'helipad', 'hangar', 'outboard', 'waterjet', 'foil', 'foilAft',
  'bulkhead', 'pump', 'ballast', 'locker', 'magazine', 'tdecoy']);
const SH_KIT = new Set(['bridge', 'screw', 'rudder', ...SH_KIT2]);
// the wheelhouse's side outline (part frame, convex, counter-clockwise): the raked windows at the front (+x)
function shBridgePts(d) {
  const w = d.w, h = d.h;
  if (d.style === 'bridgeL') return [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h * 0.12], [w / 2 - w * 0.1, h / 2], [-w / 2, h / 2]]; // [WP5] (the big bridge: its pilot house raked over the operations room)
  return [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, -h / 2 + h * 0.5], [w / 2 - w * 0.13, h / 2], [-w / 2, h / 2]];
}
// the rudder's blade (part frame): its leading edge (forward, +x), trailing edge, the blade's top and bottom; the stock
// (at xs, radius rs) up from the blade's top; t, its thickness
function shRudderLay(d) { const w = d.w, h = d.h; return { le: w / 2, te: -w / 2, top: h / 2 - Math.min(0.35, h * 0.2), bot: -h / 2, xs: w / 2 - w * 0.28, rs: Math.min(0.08, w * 0.06), t: d.depth || 0.15 }; }
// n window panes from x0 to x1, y0 to y1 (frames between them, a glint across)
function shWindows(ctx, x0, x1, y0, y1, n) {
  const gw = (x1 - x0) / n, fr = Math.min(0.08, gw * 0.14);
  for (let i = 0; i < n; i++) {
    const a = x0 + gw * i + fr / 2, b = a + gw - fr;
    let g = SH_GLASS;
    if (!PartPaint.flat) { g = ctx.createLinearGradient(0, y0, 0, y1); g.addColorStop(0, '#132430'); g.addColorStop(0.6, SH_GLASS); g.addColorStop(1, '#5b7f96'); }
    ctx.fillStyle = g; ctx.fillRect(a, y0, b - a, y1 - y0);
  }
  ctx.fillStyle = 'rgba(200,230,255,0.22)';
  ctx.beginPath(); ctx.moveTo(x0 + (x1 - x0) * 0.2, y1); ctx.lineTo(x0 + (x1 - x0) * 0.32, y1); ctx.lineTo(x0 + (x1 - x0) * 0.24, y0); ctx.lineTo(x0 + (x1 - x0) * 0.12, y0); ctx.closePath(); ctx.fill();
}
function shKit(ctx, p, lw) {
  const d = p.def, x = p.x, y = p.y, w = d.w, h = d.h, l = x - w / 2, r = x + w / 2, b = y - h / 2, t = y + h / 2, st = d.style;
  ctx.lineWidth = lw * 0.7; ctx.strokeStyle = GV_INK;
  if (SH_KIT2.has(st)) { shKit2(ctx, p, lw); return; } // [WP5]
  if (st === 'bridge') {
    const P = shBridgePts(d).map(([u, v]) => [x + u, y + v]), sk = PartPaint.skin;
    gvPoly(ctx, P); ctx.fillStyle = sk && (sk.camo || sk.paint) ? skinFill(ctx, l, r) : shBase(); ctx.fill();
    ctx.save(); ctx.clip();
    if (!PartPaint.flat) { const g = ctx.createLinearGradient(0, b, 0, t); g.addColorStop(0, 'rgba(0,0,0,0.18)'); g.addColorStop(1, 'rgba(255,255,255,0.1)'); ctx.fillStyle = g; ctx.fillRect(l, b, w, h); }
    shLayArt(ctx, p, lw, 'side', x, y); // [WP16c] (from its layout, as the model)
    ctx.restore();
    ctx.lineWidth = lw * 0.7; ctx.strokeStyle = GV_INK; gvPoly(ctx, P); ctx.stroke();
    return;
  }
  if (st === 'screw') { // seen edge on from the side: the shaft forward (+x), the boss, a blade up and a blade down
    const R = h / 2, hb = Math.min(0.2, w * 0.32);
    ctx.fillStyle = '#6b7178'; ctx.fillRect(x + w * 0.05, y - hb * 0.45, w * 0.45, hb * 0.9); ctx.strokeRect(x + w * 0.05, y - hb * 0.45, w * 0.45, hb * 0.9); // the shaft
    let g = '#b08d57';
    if (!PartPaint.flat) { g = ctx.createLinearGradient(x - w * 0.3, 0, x + w * 0.3, 0); g.addColorStop(0, '#7c6038'); g.addColorStop(0.5, '#d1ad6c'); g.addColorStop(1, '#8e6e40'); }
    for (const s of [1, -1]) { // the blades, skewed back, bronze
      ctx.beginPath(); ctx.moveTo(x + w * 0.16, y + s * hb * 0.6);
      ctx.bezierCurveTo(x + w * 0.38, y + s * R * 0.45, x + w * 0.1, y + s * R * 0.95, x - w * 0.12, y + s * R * 0.97);
      ctx.bezierCurveTo(x - w * 0.34, y + s * R * 0.8, x - w * 0.22, y + s * R * 0.3, x - w * 0.14, y + s * hb * 0.6); ctx.closePath();
      ctx.fillStyle = g; ctx.fill(); ctx.stroke();
    }
    ctx.beginPath(); ctx.ellipse(x - w * 0.02, y, w * 0.26, hb, 0, 0, TAU); ctx.fillStyle = '#a38250'; ctx.fill(); ctx.stroke(); // the boss
    ctx.beginPath(); ctx.moveTo(x - w * 0.27, y - hb * 0.6); ctx.quadraticCurveTo(x - w * 0.5, y, x - w * 0.27, y + hb * 0.6); ctx.closePath(); ctx.fillStyle = '#8e6e40'; ctx.fill(); ctx.stroke(); // its cone
    return;
  }
  if (st === 'rudder') {
    const L = shRudderLay(d), yt = y + L.top, yb = y + L.bot;
    ctx.fillStyle = '#5a5f66'; ctx.fillRect(x + L.xs - L.rs, yt - 0.02, L.rs * 2, t - yt + 0.02); ctx.strokeRect(x + L.xs - L.rs, yt - 0.02, L.rs * 2, t - yt + 0.02); // the stock
    ctx.beginPath(); ctx.moveTo(x + L.le - w * 0.04, yt); ctx.lineTo(x + L.te, yt);
    ctx.lineTo(x + L.te + w * 0.04, yb + h * 0.04); ctx.quadraticCurveTo(x + L.te + w * 0.06, yb, x + L.te + w * 0.16, yb);
    ctx.lineTo(x + L.le - w * 0.18, yb); ctx.quadraticCurveTo(x + L.le, yb, x + L.le, yb + h * 0.12); ctx.lineTo(x + L.le, yt - h * 0.06);
    ctx.quadraticCurveTo(x + L.le, yt, x + L.le - w * 0.04, yt); ctx.closePath();
    ctx.fillStyle = SH_RED; ctx.fill(); ctx.stroke();
    ctx.lineWidth = lw * 0.5; ctx.strokeStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.moveTo(x + L.xs, yt); ctx.lineTo(x + L.xs, yb + h * 0.05); ctx.stroke(); // the stock inside it
    ctx.fillStyle = shTone(-0.1); ctx.fillRect(x + L.xs - L.rs * 2, yt - 0.01, L.rs * 4, 0.06); // its collar
  }
}
// the wheelhouse's roof (gvPlan, from above: x along, z across) and its ends (gvEnd: end 1 the front, with the windows
// across it; -1 the back, a door and portholes); the propeller and rudder are not plated (no other views)
function shKitPlan(ctx, p, lw) {
  const d = p.def, w = d.w, D = d.depth || w, l = -w / 2, r = w / 2, n = -D / 2, f = D / 2;
  ctx.fillStyle = shBase(); ctx.fillRect(l - 0.2, n - 0.2, w + 0.4, D + 0.4);
  if (SH_KIT2.has(d.style)) { shKit2Plan(ctx, p, lw); return; } // [WP5]
  if (d.style === 'bridge') shLayArt(ctx, p, lw, 'plan'); // [WP16c] (from its layout, as the model)
}
function shKitEnd(ctx, p, lw, end) {
  const d = p.def, w = d.w, h = d.h, D = d.depth || w, n = -D / 2, f = D / 2, b = -h / 2, t = h / 2;
  ctx.fillStyle = shBase(); ctx.fillRect(n - 0.2, b - 0.2, D + 0.4, h + 0.4);
  if (SH_KIT2.has(d.style)) { shKit2End(ctx, p, lw, end); return; } // [WP5]
  if (d.style !== 'bridge') return;
  if (!PartPaint.flat) { const g = ctx.createLinearGradient(0, b, 0, t); g.addColorStop(0, 'rgba(0,0,0,0.18)'); g.addColorStop(1, 'rgba(255,255,255,0.1)'); ctx.fillStyle = g; ctx.fillRect(n, b, D, h); }
  shLayArt(ctx, p, lw, end > 0 ? 'fore' : 'aft'); // [WP16c] (from its layout, as the model)
}

// ==== ships: the rest of the kit's art [WP5] (SH_KIT2: superstructure, masts, the funnel, the helicopter deck and hangar,
// outboards, waterjets, hydrofoils and what goes inside a hull) ====
// Each is a side view in its part's box (x forward, y up), its plan and end views for a plated part's 3D texture after it.
// The numbers the 3D models are built from (parts3d shipKit) are here too, so the 2D art and the models agree.
// A plated part's side outline (part frame, convex, counter-clockwise): the 3D prism's (parts3d) and the art's
function shKitPts(d) {
  const w = d.w, h = d.h, st = d.style;
  if (st === 'bridge' || st === 'bridgeL') return shBridgePts(d);
  if (st === 'console') return [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h * 0.1], [-w * 0.1, h * 0.2], [-w / 2, h * 0.2]]; // (its body: the windscreen above is glass)
  if (st === 'shStealth') return [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2 - w * 0.12, h / 2], [-w / 2 + w * 0.05, h / 2]]; // (faceted: both ends slanted)
  if (st === 'funnel') return [[-w * 0.4, -h / 2], [w * 0.5, -h / 2], [w * 0.4, h / 2], [-w * 0.5, h / 2]]; // (raked aft)
  return [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
}
// An outboard (part frame): the cowl on top, its clamp at the front (+x, on the transom), the leg down to the gearcase and
// the propeller behind it at the bottom; it swings about the clamp's vertical axis (x = cl)
function shOutboardLay(d) {
  const w = d.w, h = d.h, R = d.screw ? d.screw.D / 2 : 0.18;
  return { cl: w / 2 - w * 0.12, cowl: { x0: -w / 2 + 0.02, x1: w / 2 - 0.02, y0: h / 2 - h * 0.3, y1: h / 2 }, leg: { x0: -w * 0.08, x1: w * 0.22, y0: -h / 2 + R * 2 * 0.55, y1: h / 2 - h * 0.3 },
    plate: { x0: -w * 0.28, x1: w * 0.3, y: -h / 2 + R * 2 + 0.1 }, hub: { x: -w * 0.12, y: -h / 2 + R, r: Math.min(0.07, R * 0.35), R }, z: d.depth / 2 };
}
// A waterjet (part frame): its duct along x, the intake's lip under the front, the nozzle at the back (it swings about
// y at xn, p.rud) and the reversing bucket over it
function shJetLay(d) {
  const w = d.w, h = d.h, R = Math.min(h, d.depth) / 2;
  return { R, xn: -w / 2 + w * 0.22, duct: { x0: -w / 2 + w * 0.22, x1: w / 2, r: R * 0.82 }, noz: { x0: -w / 2, r0: R * 0.45, r1: R * 0.62 }, lip: { x0: w * 0.1, x1: w / 2, y: -R } };
}
// A hydrofoil (part frame): struts down from the top to the foil, which spans the part's depth at foil.y; foilAft has two
// struts near its tips and a pod at each foot (the waterjets' intakes)
function shFoilLay(d) {
  const w = d.w, h = d.h, D = d.depth, f = d.foil || {}, c = Math.min(f.chord || w * 0.6, w * 0.95), yf = clamp(f.y != null ? f.y : -h / 2 + 0.2, -h / 2 + c * 0.1, h / 2);
  const two = d.style === 'foilAft', zs = two ? [-(D / 2 - D * 0.18), D / 2 - D * 0.18] : [0];
  return { c, yf, t: c * 0.12, span: D / 2, sc: Math.min(w * 0.8, c * 0.8), st: Math.max(0.08, c * 0.09), zs, top: h / 2, pod: two ? { r: Math.max(0.05, Math.min(c * 0.18, yf + h / 2 - 0.01)), x0: -w / 2 + 0.05, x1: w / 2 - 0.05 } : null };
}
// A lattice mast (part frame): four legs tapering from the base to the top, braced, and a platform at the top
function shLatticeLay(d) { const w = d.w, h = d.h, D = d.depth; return { b: [w / 2 - 0.1, D / 2 - 0.1], t: [w * 0.18, D * 0.18], y0: -h / 2, y1: h / 2 - 0.5, plat: { y: h / 2 - 0.5, th: 0.12, r: Math.min(w, D) * 0.42 }, bays: Math.max(3, Math.round(h / 2.2)), r: Math.min(0.09, w * 0.03) }; }
// a foil section's half-thickness at u (0 the leading edge, 1 the trailing), for a thickness t (NACA 00xx)
function shFoilT(u, t) { return 0.5 * t * 5 * (0.2969 * Math.sqrt(u) - 0.126 * u - 0.3516 * u * u + 0.2843 * u ** 3 - 0.1015 * u ** 4); }
// [WP16c] Where every fitting of a superstructure part goes, read by its 3D model (parts3d shipKit) and its 2D side, plan
// and end views alike, so the two agree: the body (levels: [y, fore, aft, port, stbd] insets of its walls from the box's
// faces, linear between; ch: its plan corners chamfered; the roof: a slab at the box top, th thick, e its eave's inset),
// and items on its faces (f: 'fore' +x, 'aft' -x, 'port' -z, 'stbd' +z; a: along the face, x on a side, z on an end; b:
// up, y): windows (a0..a1, b0..b1, panes, visor), portholes (r), doors (w, h from b), louvred vents, raft alcoves (n
// canisters along it, rows high), ladders (to h), array faces (aegis), sidelights; notches (open boxes cut from the roof's
// corners: x0..x1, z0..z1 from y0 up), the boat bay (bay), the far silhouette. ctx: the part's context (stealth, aegis, nb,
// bay; none: a part on its own). Looks only: nothing the simulation reads.
const SHK_NB = { fore: 1, aft: 2, port: 4, stbd: 8 };
function shKitLay(d, ctx) {
  const c = ctx || {}, w = d.w, h = d.h, D = d.depth || w, st = d.style, X = w / 2, Y = h / 2, Z = D / 2, nb = c.nb | 0, free = (f) => !(nb & SHK_NB[f]);
  const L = { w, h, D, items: [], notches: [], bay: null, decks: [], panel: 2.4 };
  const both = (it) => { L.items.push({ ...it, f: 'stbd' }, { ...it, f: 'port' }); }; // (a pair on both sides, the same a along x)
  const add = (...its) => L.items.push(...its);
  const lean = !!(c.aegis || c.stealth) && st !== 'bridge'; // (§3.3: an area-defence or stealth ship's walls lean in above a plain lower band, the top 0.3 m further in)
  if (st === 'bridge') { // the Wheelhouse: a reverse-raked front (the window band leaning out at its top), a notch for the searchlight and horn
    const e = 0.15, th = 0.2, yw = Y - th, ys = 0.05 - Y * 0.1;
    L.e = e; L.roof = { th, e: 0 }; L.panel = 1.7;
    L.levels = [[-Y, 0.38, 0.2, e, e], [ys, 0.38, 0.2, e, e], [yw, 0.12, 0.2, e, e]]; // (aft 0.2 in: the ladder up it within the box)
    L.decks = [ys];
    add({ k: 'win', f: 'fore', a0: -Z + 0.75, a1: Z - 0.75, b0: ys + 0.12, b1: yw - 0.12, panes: 7, wipers: 3 });
    both({ k: 'win', a0: X - 2.0, a1: X - 0.6, b0: ys + 0.12, b1: yw - 0.12, panes: 3 });
    both({ k: 'port', a: -X + 1.6, b: -Y * 0.2, r: 0.2 });
    if (free('stbd')) add({ k: 'door', f: 'stbd', a: -X + 0.75, w: 0.8, h: 1.9 });
    if (free('port')) add({ k: 'door', f: 'port', a: -X + 0.75, w: 0.8, h: 1.9 });
    add({ k: 'port', f: 'aft', a: -Z * 0.5, b: Y * 0.3, r: 0.2 }, { k: 'port', f: 'aft', a: Z * 0.5, b: Y * 0.3, r: 0.2 });
    if (free('aft')) add({ k: 'ladder', f: 'aft', a: Z - 0.75, h: h - th });
    add({ k: 'light', f: 'stbd', a: X - 0.35, b: yw - 0.4, rgb: 'green' }, { k: 'light', f: 'port', a: X - 0.35, b: yw - 0.4, rgb: 'red' });
    L.notches.push({ x0: X - 0.6, x1: X, z0: Z - 0.6, z1: Z, y0: Y - 0.62, cover: true, kit: ['searchlight', 'horn'] }); // (cover: the roof runs on over it, so a part may stand there)
    L.far = { band: [ys, yw, 'win'] };
  } else if (st === 'bridgeL') { // the Bridge: the operations deck below, the pilot house above (wings enclosed to the sides), open wing platforms aft
    const e = 0.2, th = 0.25, yw = Y - th, yd = -Y + 3.2, ln = lean ? 0.25 : 0; // (leaning 0.25 m: the window band's back still within 0.5 m of the box face)
    L.e = e; L.roof = { th, e: ln ? 0.25 : 0 }; L.ch = ln ? 0.5 : 0; L.decks = [yd];
    L.levels = ln ? [[-Y, e, e, e, e], [-Y + 2, e, e, e, e], [yw, e + ln, e + ln, e + ln, e + ln]] : [[-Y, e, e, e, e], [yd + 0.9, e, e, e, e], [yw, e + 0.3, e, e, e]];
    const b0 = ln ? Y - 1.6 : yd + 1.3, b1 = ln ? Y - 0.7 : yw - 0.45;
    add({ k: 'win', f: 'fore', a0: -Z + (ln ? 1.4 : 0.9), a1: Z - (ln ? 1.4 : 0.9), b0, b1, panes: 10 });
    both({ k: 'win', a0: X - 4.4, a1: X - 0.8, b0, b1, panes: 4 });
    for (const a of [-X + 3.0, -X + 4.3, -X + 5.6]) both({ k: 'port', a, b: -Y + 1.6, r: 0.2 });
    for (const s of ['stbd', 'port']) if (free(s)) { add({ k: 'door', f: s, a: -X + 1.4, w: 0.8, h: 1.9 }); add({ k: 'rafts', f: s, a0: X - 4.0, a1: X - 0.6, b0: -Y + 0.3, n: 2, rows: ln ? 1 : 2 }); }
    if (free('aft')) { add({ k: 'door', f: 'aft', a: 0, w: 0.9, h: 1.9 }); add({ k: 'ladder', f: 'aft', a: Z - 1.6, h: yd + Y }); }
    if (!ln) for (const a of [-Z + 2, -Z + 3.5, Z - 3.5, Z - 2]) add({ k: 'port', f: 'fore', a, b: -Y + 1.9, r: 0.2 });
    if (c.aegis) for (const f of ['fore', 'aft']) for (const s of [-1, 1]) add({ k: 'array', f, a: s * (Z - 2.75), b: -Y + 3.6, r: 1.55 }); // (§3.3: four octagonal array faces, the front and rear corners)
    add({ k: 'light', f: 'stbd', a: X - 0.5, b: b1 + 0.1, rgb: 'green' }, { k: 'light', f: 'port', a: X - 0.5, b: b1 + 0.1, rgb: 'red' });
    if (!ln) for (const s of [-1, 1]) L.notches.push({ x0: -X, x1: -X + 2, z0: s > 0 ? Z - 0.6 : -Z, z1: s > 0 ? Z : -Z + 0.6, y0: yd, bulwark: 1.0, cover: true, kit: ['searchlight', 'pelorus'] }); // (cover: the roof runs on over the wing)
    L.far = { band: [b0, b1, 'win'], step: yd };
  } else if (st === 'house' || st === 'hangar') { // the Deckhouse (with the boat bays when bay) and the Helicopter Hangar (its roller door aft)
    const e = 0.2, ef = 0.1, th = 0.25, yw = Y - th, hg = st === 'hangar', ln = lean ? 0.25 : 0, yl = -Y + 2.5; // (the end walls 0.1 m in: each side seen whole to its ends from beside her, with the boat bay's open half; the sides 0.2 m, room for their louvres and ladders)
    L.e = e; L.roof = { th, e: ln ? 0.25 : 0 }; L.ch = ln ? 0.3 : 0;
    L.levels = ln ? [[-Y, ef, ef, e, e], [yl, ef, ef, e, e], [yw, ef + ln, ef + ln, e + ln, e + ln]] : [[-Y, ef, ef, e, e], [yw, ef, ef, e, e]];
    if (hg) {
      add({ k: 'roller', f: 'aft', a0: -Z + 0.9, a1: Z - 0.9, b1: (ln ? yl : yw) - 0.5 });
      if (free('fore')) add({ k: 'door', f: 'fore', a: Z - 1.6, w: 0.8, h: 1.9 });
      let lad = !ln; // (one ladder up to the roof, on the first free side)
      for (const s of ['stbd', 'port']) {
        if (free(s)) { add({ k: 'door', f: s, a: -X + 1.6, w: 0.8, h: 1.9 }); add({ k: 'rafts', f: s, a0: X - 4.2, a1: X - 0.8, b0: -Y + 0.3, n: 2, rows: 2 }); if (lad) { add({ k: 'ladder', f: s, a: -X + 0.6, h: yw + Y }); lad = false; } }
        add({ k: 'louvre', f: s, a: 0.4, b: -Y + 1.2, w: 1.2, h: 0.9 });
        if (!ln) for (const a of [-X + 3.4, -X + 4.6]) add({ k: 'port', f: s, a, b: Y - 1.6, r: 0.2 });
      }
    } else {
      const bay = !!c.bay;
      if (bay) L.bay = { x0: -3, x1: 3, y1: -Y + 2.4, dz: 2.15 }; // (2.15 m into a wall 0.2 m in: its back 2.35 m from the box face)
      for (const s of ['stbd', 'port']) {
        if (!ln) for (let i = 0; i < 5; i++) { const a = -X + 1.4 + i * 1.6; if (!bay || a < -3.3 || a > 3.3) add({ k: 'port', f: s, a, b: Y - 1.5, r: 0.2 }); }
        add({ k: 'louvre', f: s, a: bay ? X - 2.2 : -3.6, b: -Y + 1.2, w: 1.0, h: 0.8 }, { k: 'louvre', f: s, a: bay ? -X + 2.6 : -2.4, b: -Y + 1.2, w: 1.0, h: 0.8 });
        if (free(s)) {
          add({ k: 'door', f: s, a: bay ? X - 3.8 : -X + 2.2, w: 0.8, h: 1.9 });
          if (!bay) add({ k: 'rafts', f: s, a0: -1.7, a1: 1.7, b0: -Y + 0.3, n: 2, rows: 2 }); // (§3.2: four canisters a side)
          if (bay) add({ k: 'davit', f: s, a: 0 });
        }
      }
      let lad = !ln; // (one ladder up to the roof: aft if it can, at that end on the side beside it, the ends' walls standing too near the box for one)
      for (const f of ['aft', 'fore']) if (free(f)) { // (a door in each free end)
        const sd = f === 'fore' ? 'stbd' : 'port';
        add({ k: 'door', f, a: f === 'fore' ? 2.4 : -2.4, w: 0.8, h: 1.9 });
        if (lad && free(sd)) { add({ k: 'ladder', f: sd, a: f === 'fore' ? X - 0.6 : -X + 0.6, h: yw + Y }); lad = false; }
      }
    }
    L.far = {};
  } else if (st === 'shStealth') { // the Stealth Superstructure: facets about a knuckle, a raked front with the flush window band
    const k = 0.45, yk = -Y + h * 0.45, e = 0.05;
    L.facets = { k, yk, rake: 0.45 }; L.e = e; L.roof = { th: 0, e: 0 };
    L.levels = [[-Y, e, e, k, k], [yk, e + 0.45 * 0.45, e, e, e], [Y, e + 0.45, k, k, k]]; // (fore raked 0.45 m over its height; aft plain to the knuckle; the sides out to it and in above)
    L.band = { y0: Y - 1.55, y1: Y - 0.7 }; // (the flush window band across the front facet and round the front of each side)
    for (const s of ['stbd', 'port']) for (const a of [-X + 3, X - 9]) add({ k: 'flushDoor', f: s, a, w: 0.9, h: 1.9 });
    add({ k: 'flushDoor', f: 'aft', a: 0, w: 1.0, h: 1.9 });
    L.panel = 3;
    L.far = {};
  } else if (st === 'funnel') { // the Funnel: a casing tapering 6 % to a raked top, two uptakes standing out of it, louvred intakes, the black cap
    const tp = 0.06, rake = 0.45;
    L.funnel = { tp, rake, cap: 0.8, ups: [[-w * 0.17, 0, Math.min(0.55, D * 0.15)], [w * 0.17, 0, Math.min(0.48, D * 0.13)]], lip: 0.5 };
    both({ k: 'grille', a: 0.3, b: -Y + 1.6, w: 1.6, h: 1.4 });
    add({ k: 'ladder', f: 'aft', a: D * 0.25, h: h - 0.9 });
    L.far = { top: 0.8 };
  } else if (st === 'helipad') { // the Helicopter Deck: the slab, its markings (the landing circle, line-up line, edge line), nets and lights
    const dk = d.deck || { hl: w / 2 - 0.5, hw: Z - 0.5 }, R = Math.min(dk.hl, dk.hw) * 0.62;
    L.pad = { hw: dk.hw, hl: dk.hl, circle: { x: 0, r: R, t: 0.4 }, lineUp: { t: 0.4 }, edge: { inset: 0.3, t: 0.4 }, groove: { x0: -R * 0.9, x1: R * 0.9, w: 0.35, d: 0.06 }, net: { z0: dk.hw, z1: Z, drop: 0.3 }, lights: Math.max(4, Math.round(w / 2.2)) };
    L.far = {};
  } else if (st === 'console') { // the Helm Console: its body, a curved windscreen, the wheel, a binnacle, a leaning post, a pintle post to its top
    L.con = { body: [-X + 0.02, X - 0.06, -Y, -Y + 0.92], dash: 0.22, screen: { x: X - 0.06, y0: -Y + 0.92, y1: Y - 0.03, rake: 0.18 }, post: { x: 0, r: 0.05 }, lean: -X + 0.18, seat: true };
    L.far = {};
  } else if (st === 'lattice') { // the Lattice Mast: a truss raked aft (or, aegis, a raked tripod), platforms, yards, domes, a top block
    const aeg = !!c.aegis;
    L.mast = { tripod: aeg, foot: [X - 0.12, Z - 0.12], top: [0.38, 0.38], rake: 0.35, y0: -Y, y1: Y - 0.45, r: 0.07, plat: [{ y: -Y + h * 0.52, r: 1.1 }], yard: { y: -Y + h * 0.7, half: Z - 0.06 }, domes: [{ z: -Z + 0.35, y: -Y + h * 0.52 + 0.4, r: 0.26 }, { z: Z - 0.35, y: -Y + h * 0.52 + 0.4, r: 0.26 }], block: { y0: Y - 0.45, y1: Y, hx: 1.2, hz: 0.6 }, soot: 1.5 };
    L.far = { top: 1.5 };
  } else if (st === 'pole') { // the Pole Mast: a tapered pole, a yard with its lights, a top bracket with a gearbox block
    L.mast = { pole: true, r0: w * 0.24, r1: w * 0.11, y0: -Y, y1: Y - 0.3, yard: { y: -Y + h * 0.62, half: Z - 0.04 }, block: { y0: Y - 0.3, y1: Y, hx: w * 0.42, hz: Z - 0.02 }, soot: 0.6 };
    L.far = { top: 0.6 };
  } else if (st === 'tdecoy') { // the Torpedo Decoy: its winch drum on a frame, a sheave over the stern and the towed body in its cradle
    L.tdec = { frame: [-X, -X + w * 0.48], drum: { x: -X + w * 0.24, r: Math.min(Y * 0.7, 0.2), half: Z - 0.08 }, body: { x0: -X + w * 0.52, x1: X - 0.05, r: Math.min(0.13, Y * 0.42) }, sheave: { x: X - 0.12, r: 0.12 } };
    L.far = {};
  } else if (st === 'screw') {
    L.screw = { n: d.type === 'screwS' ? 3 : d.type === 'screwL' ? 5 : 4, skew: 0.55, rake: 0.08, hub: Math.min(0.22, w * 0.3) * (d.type === 'screwL' ? 1.6 : 1) };
  }
  return L;
}
// [WP16c] a building's 2D art from its layout (shKitLay, as its 3D model is built): view 'side' (seen from starboard, at the
// part's place x, y: the starboard face's items, the boat bay, the decks' mouldings, the notches, the roof's edge), 'fore'
// and 'aft' (gvEnd's frame: z across, y up, about 0: that end's items) and 'plan' (gvPlan's: the roof, its walkway inset,
// the notches and chamfers, a rail line 0.15 m in). The part's context is the design's (PartPaint.ship), so its doors,
// rafts and boat bay are where the model has them.
const SH_LAY_ART = new Set(['bridge', 'bridgeL', 'house', 'hangar', 'shStealth']);
function shLayArt(ctx, p, lw, view, x = 0, y = 0) {
  const d = p.def, sp = PartPaint.ship, c = sp ? { stealth: sp.stealth, aegis: sp.aegis, ...(sp.of ? sp.of(p) : {}) } : null;
  const L = shKitLay(d, c), X = d.w / 2, Y = d.h / 2, Z = L.D / 2, f = view === 'side' ? 'stbd' : view, th = (L.roof && L.roof.th) || 0;
  const rect = (x0, y0, w, h, fill, ink) => { ctx.fillStyle = fill; ctx.fillRect(x0, y0, w, h); if (ink) { ctx.lineWidth = lw * 0.6; ctx.strokeStyle = GV_INK; ctx.strokeRect(x0, y0, w, h); } };
  const port = (px, py, rr) => { ctx.beginPath(); ctx.arc(px, py, rr, 0, TAU); ctx.fillStyle = SH_GLASS; ctx.fill(); ctx.lineWidth = Math.max(lw * 0.6, rr * 0.25); ctx.strokeStyle = shTone(-0.35); ctx.stroke(); };
  if (view === 'plan') {
    const e = (L.roof && L.roof.e) || 0, ch = L.ch || 0, R = (q) => [[-X + q, -Z + q + ch], [-X + q + ch, -Z + q], [X - q - ch, -Z + q], [X - q, -Z + q + ch], [X - q, Z - q - ch], [X - q - ch, Z - q], [-X + q + ch, Z - q], [-X + q, Z - q - ch]];
    gvPoly(ctx, R(e)); ctx.fillStyle = shTone(-0.28); ctx.fill();
    gvPoly(ctx, R(e + 0.15)); ctx.fillStyle = SH_DECK; ctx.fill();
    ctx.lineWidth = Math.max(lw * 0.6, 0.04); ctx.strokeStyle = shTone(-0.4); gvPoly(ctx, R(e + 0.15)); ctx.stroke(); // (the roof's rail)
    for (const q of L.notches) if (!q.cover) rect(q.x0, q.z0, q.x1 - q.x0, q.z1 - q.z0, shTone(-0.45));
    return;
  }
  // the decks' mouldings and the roof's edge
  const ax = (a) => (view === 'side' ? x + a : a);
  if (view === 'side') {
    for (const yd of L.decks) rect(x - X, y + yd - 0.04, 2 * X, 0.08, shTone(-0.12));
    if (th) rect(x - X, y + Y - th, 2 * X, th, shTone(-0.32));
    for (const q of L.notches) if (q.z1 >= Z - 1e-6) rect(x + q.x0, y + q.y0, q.x1 - q.x0, Y - th - q.y0, shTone(-0.4)); // (a corner notch on this side: a dark alcove)
    if (L.band) { ctx.fillStyle = '#1a2229'; ctx.fillRect(x + X - 6, y + L.band.y0, 4.8, L.band.y1 - L.band.y0); }
    if (L.bay) { // the boat bay: its dark recess and the boat in it, the hull in its lower half to the face
      const B = L.bay;
      rect(x + B.x0, y - Y, B.x1 - B.x0, B.y1 + Y, shTone(-0.42));
      ctx.fillStyle = '#e9e6dc'; ctx.beginPath(); ctx.moveTo(x - 2.8, y - Y + 0.25); ctx.lineTo(x + 1.7, y - Y + 0.05); ctx.lineTo(x + 2.8, y - Y + 0.6); ctx.lineTo(x + 2.8, y - Y + 0.8); ctx.lineTo(x - 2.8, y - Y + 0.8); ctx.closePath(); ctx.fill();
      rect(x - 2.8, y - Y + 0.8, 5.6, 0.4, '#d9682e');
    }
  } else { if (th) rect(-Z, Y - th, 2 * Z, th, shTone(-0.32)); if (L.band && view === 'fore') rect(-Z + 0.8, L.band.y0, 2 * Z - 1.6, L.band.y1 - L.band.y0, '#1a2229'); } // (the stealth front's flush window band)
  for (const it of L.items) {
    if (it.f !== f) continue;
    const k = it.k;
    if (k === 'win') { shWindows(ctx, ax(it.a0), ax(it.a1), y + it.b0, y + it.b1, it.panes); ctx.lineWidth = lw * 0.6; ctx.strokeStyle = GV_INK; ctx.strokeRect(ax(it.a0), y + it.b0, it.a1 - it.a0, it.b1 - it.b0); }
    else if (k === 'port') port(ax(it.a), y + it.b, it.r);
    else if (k === 'door' || k === 'flushDoor') { rect(ax(it.a) - it.w / 2, y - Y + 0.05, it.w, it.h, shTone(k === 'door' ? -0.2 : -0.08), true); if (k === 'door') rect(ax(it.a) + it.w * 0.28, y - Y + 0.05 + it.h * 0.45, 0.05, 0.12, '#20262b'); }
    else if (k === 'ladder') { ctx.lineWidth = Math.max(lw, 0.04); ctx.strokeStyle = shTone(-0.3); ctx.beginPath(); for (const s of [-0.225, 0.225]) { ctx.moveTo(ax(it.a) + s, y - Y); ctx.lineTo(ax(it.a) + s, y - Y + it.h); } for (let yy = 0.3; yy < it.h; yy += 0.3) { ctx.moveTo(ax(it.a) - 0.225, y - Y + yy); ctx.lineTo(ax(it.a) + 0.225, y - Y + yy); } ctx.stroke(); }
    else if (k === 'light') rect(ax(it.a) - 0.1, y + it.b - 0.08, 0.2, 0.16, it.rgb === 'red' ? '#c8322a' : it.rgb === 'green' ? '#2f9e52' : '#f1e3a0');
    else if (k === 'louvre' || k === 'grille') { rect(ax(it.a) - it.w / 2, y + it.b - it.h / 2, it.w, it.h, shTone(-0.25), true); ctx.lineWidth = lw * 0.5; ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); for (let yy = 0.12; yy < it.h; yy += 0.12) { ctx.moveTo(ax(it.a) - it.w / 2, y + it.b - it.h / 2 + yy); ctx.lineTo(ax(it.a) + it.w / 2, y + it.b - it.h / 2 + yy); } ctx.stroke(); }
    else if (k === 'rafts') { const rows = it.rows, n = it.n, cw = (it.a1 - it.a0) / n; rect(ax(it.a0), y + it.b0, it.a1 - it.a0, rows * 0.75, shTone(-0.38)); for (let r = 0; r < rows; r++) for (let i = 0; i < n; i++) { const cx = ax(it.a0) + cw * (i + 0.5), cy = y + it.b0 + 0.375 + r * 0.75; rect(cx - cw * 0.42, cy - 0.3, cw * 0.84, 0.6, '#ece9df'); rect(cx - 0.12, cy - 0.3, 0.24, 0.6, '#e0742f'); } }
    else if (k === 'davit') { ctx.lineWidth = Math.max(lw * 1.2, 0.08); ctx.strokeStyle = shTone(-0.45); ctx.beginPath(); for (const s of [-2.2, 2.2]) { ctx.moveTo(ax(it.a) + s, y + L.bay.y1 - 0.06); ctx.lineTo(ax(it.a) + s, y - Y + 1.25); } ctx.stroke(); }
    else if (k === 'array') { ctx.beginPath(); for (let i = 0; i < 8; i++) { const a = ((i + 0.5) / 8) * TAU; ctx.lineTo(ax(it.a) + it.r * Math.cos(a), y + it.b + it.r * Math.sin(a)); } ctx.closePath(); ctx.fillStyle = '#5d646b'; ctx.fill(); ctx.lineWidth = lw * 0.6; ctx.strokeStyle = GV_INK; ctx.stroke(); }
    else if (k === 'roller') { rect(ax(it.a0), y - Y + 0.05, it.a1 - it.a0, it.b1 + Y - 0.05, shTone(-0.15), true); ctx.lineWidth = lw * 0.5; ctx.strokeStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); for (let yy = y - Y + 0.35; yy < y + it.b1; yy += 0.3) { ctx.moveTo(ax(it.a0), yy); ctx.lineTo(ax(it.a1), yy); } ctx.stroke(); }
  }
}
// [WP16c] a building's wall inset from its box face f ('fore', 'aft', 'port', 'stbd') at height y (shKitLay's levels)
function shKitInset(L, f, y) {
  const V = L.levels, k = { fore: 1, aft: 2, port: 3, stbd: 4 }[f];
  if (!V) return 0;
  if (y <= V[0][0]) return V[0][k];
  for (let i = 1; i < V.length; i++) if (y <= V[i][0]) { const t = (y - V[i - 1][0]) / (V[i][0] - V[i - 1][0] || 1); return V[i - 1][k] + (V[i][k] - V[i - 1][k]) * t; }
  return V[V.length - 1][k];
}
function shKit2(ctx, p, lw) {
  const d = p.def, x = p.x, y = p.y, w = d.w, h = d.h, l = x - w / 2, r = x + w / 2, b = y - h / 2, t = y + h / 2, st = d.style, sk = PartPaint.skin;
  const paint = () => (sk && (sk.camo || sk.paint) ? skinFill(ctx, l, r) : shBase());
  const lit = (P) => { if (PartPaint.flat) return; ctx.save(); gvPoly(ctx, P); ctx.clip(); const g = ctx.createLinearGradient(0, b, 0, t); g.addColorStop(0, 'rgba(0,0,0,0.18)'); g.addColorStop(1, 'rgba(255,255,255,0.1)'); ctx.fillStyle = g; ctx.fillRect(l, b, w, h); ctx.restore(); };
  const ink = (a = 0.7) => { ctx.lineWidth = lw * a; ctx.strokeStyle = GV_INK; };
  const port = (px, py, rr) => { ctx.beginPath(); ctx.arc(px, py, rr, 0, TAU); ctx.fillStyle = SH_GLASS; ctx.fill(); ctx.lineWidth = Math.max(lw * 0.6, rr * 0.25); ctx.strokeStyle = shTone(-0.35); ctx.stroke(); };
  const door = (dx, dw, dh) => { ctx.fillStyle = shTone(-0.2); ctx.fillRect(dx, b + 0.05, dw, dh); ink(); ctx.strokeRect(dx, b + 0.05, dw, dh); ctx.fillStyle = '#20262b'; ctx.fillRect(dx + dw * 0.78, b + dh * 0.45, Math.min(0.05, dw * 0.1), Math.min(0.12, dh * 0.08)); };
  const rail = (y0, x0, x1) => { ctx.lineWidth = Math.max(lw * 0.6, 0.025); ctx.strokeStyle = shTone(-0.3); ctx.beginPath(); ctx.moveTo(x0, y0 + 0.9); ctx.lineTo(x1, y0 + 0.9); ctx.moveTo(x0, y0 + 0.45); ctx.lineTo(x1, y0 + 0.45); for (let xx = x0; xx <= x1 + 1e-6; xx += 1.2) { ctx.moveTo(xx, y0); ctx.lineTo(xx, y0 + 0.9); } ctx.stroke(); };
  const plated = (P, fn) => { gvPoly(ctx, P); ctx.fillStyle = paint(); ctx.fill(); lit(P); ctx.save(); gvPoly(ctx, P); ctx.clip(); fn(); ctx.restore(); ink(); gvPoly(ctx, P); ctx.stroke(); };
  const P = shKitPts(d).map(([u, v]) => [x + u, y + v]);
  switch (st) {
    case 'bridgeL': plated(P, () => shLayArt(ctx, p, lw, 'side', x, y)); return; // [WP16c] (from its layout, as the model)
    case 'console': {
      plated(P, () => { ctx.fillStyle = shTone(-0.25); ctx.fillRect(l + w * 0.1, b + h * 0.1, w * 0.55, h * 0.35); ctx.fillStyle = '#1f2a33'; ctx.fillRect(l + w * 0.25, y + h * 0.02, w * 0.3, h * 0.12); }); // (a locker, the instruments)
      ctx.fillStyle = 'rgba(150,200,230,0.45)'; ctx.beginPath(); ctx.moveTo(x + w * 0.08, y + h * 0.17); ctx.lineTo(x + w * 0.42, y + h * 0.08); ctx.lineTo(x + w * 0.12, t); ctx.lineTo(x - w * 0.12, t); ctx.closePath(); ctx.fill(); // the windscreen
      ink(); ctx.stroke();
      ctx.lineWidth = Math.max(lw, 0.035); ctx.strokeStyle = '#c9ced3'; ctx.beginPath(); ctx.moveTo(l + 0.03, y + h * 0.2); ctx.lineTo(l + 0.03, y - h * 0.05); ctx.moveTo(l + 0.03, y + h * 0.2); ctx.lineTo(x - w * 0.15, y + h * 0.2); ctx.stroke(); // a grab rail
      ctx.beginPath(); ctx.arc(x - w * 0.02, y + h * 0.28, w * 0.09, 0, TAU); ctx.lineWidth = Math.max(lw, 0.03); ctx.strokeStyle = '#2b2f34'; ctx.stroke(); // the wheel
      return;
    }
    case 'house': plated(P, () => shLayArt(ctx, p, lw, 'side', x, y)); return; // [WP16c] (from its layout, as the model)
    case 'shStealth': plated(P, () => shLayArt(ctx, p, lw, 'side', x, y)); return; // [WP16c] (from its layout, as the model)
    case 'funnel': plated(P, () => { // its casing, a louvre, the black top
      ctx.fillStyle = 'rgba(0,0,0,0.12)'; for (let i = 0; i < 4; i++) ctx.fillRect(x - w * 0.2, b + h * (0.2 + i * 0.07), w * 0.35, h * 0.03);
      ctx.fillStyle = '#16191c'; ctx.fillRect(l - w, t - h * 0.14, w * 3, h * 0.14);
      ctx.fillStyle = shTone(-0.3); ctx.fillRect(l - w, t - h * 0.17, w * 3, h * 0.03);
    }); return;
    case 'helipad': { // the deck's edge: a safety net under it, lights along the rim
      ctx.fillStyle = shTone(-0.35); ctx.fillRect(l, b, w, h); ink(); ctx.strokeRect(l, b, w, h);
      ctx.fillStyle = 'rgba(30,34,38,0.6)'; ctx.fillRect(l, b, w, h * 0.35);
      for (let i = 0; i < 8; i++) { ctx.fillStyle = i % 2 ? '#d9e6f2' : '#f1d36b'; ctx.fillRect(l + w * (0.05 + i * 0.128), t - h * 0.35, 0.18, h * 0.3); }
      return;
    }
    case 'hangar': plated(P, () => shLayArt(ctx, p, lw, 'side', x, y)); return; // [WP16c] (from its layout, as the model)
    case 'lattice': { // its legs from the side, the bracing between, the platform and its rail
      const L = shLatticeLay(d), xa = (yy) => L.b[0] + ((L.t[0] - L.b[0]) * (yy - L.y0)) / (L.y1 - L.y0);
      ctx.lineWidth = Math.max(lw * 1.4, L.r * 2); ctx.strokeStyle = shTone(-0.15); ctx.beginPath();
      for (const s of [-1, 1]) { ctx.moveTo(x + s * L.b[0], y + L.y0); ctx.lineTo(x + s * L.t[0], y + L.y1); }
      for (let i = 0; i <= L.bays; i++) { const yy = L.y0 + ((L.y1 - L.y0) * i) / L.bays; ctx.moveTo(x - xa(yy), y + yy); ctx.lineTo(x + xa(yy), y + yy); }
      ctx.stroke();
      ctx.lineWidth = Math.max(lw, L.r * 1.2); ctx.beginPath();
      for (let i = 0; i < L.bays; i++) { const ya = L.y0 + ((L.y1 - L.y0) * i) / L.bays, yb = L.y0 + ((L.y1 - L.y0) * (i + 1)) / L.bays; ctx.moveTo(x - xa(ya), y + ya); ctx.lineTo(x + xa(yb), y + yb); ctx.moveTo(x + xa(ya), y + ya); ctx.lineTo(x - xa(yb), y + yb); }
      ctx.stroke();
      ctx.fillStyle = shTone(-0.25); ctx.fillRect(x - L.plat.r, y + L.plat.y, L.plat.r * 2, L.plat.th); ink(); ctx.strokeRect(x - L.plat.r, y + L.plat.y, L.plat.r * 2, L.plat.th);
      rail(y + L.plat.y + L.plat.th - 0.5, x - L.plat.r, x + L.plat.r);
      return;
    }
    case 'pole': { // a tapering pole, a yard across, its lights
      ctx.fillStyle = shTone(-0.1); ctx.beginPath(); ctx.moveTo(x - w * 0.28, b); ctx.lineTo(x + w * 0.28, b); ctx.lineTo(x + w * 0.12, t - 0.15); ctx.lineTo(x - w * 0.12, t - 0.15); ctx.closePath(); ctx.fill(); ink(); ctx.stroke();
      ctx.fillStyle = shTone(-0.3); ctx.fillRect(l, y + h * 0.18, w, 0.08); ctx.fillRect(x - w * 0.25, b, w * 0.5, 0.15);
      ctx.fillStyle = '#ffefa8'; ctx.beginPath(); ctx.arc(x, t - 0.1, 0.08, 0, TAU); ctx.fill();
      ctx.fillStyle = '#e04b3a'; ctx.beginPath(); ctx.arc(l + 0.06, y + h * 0.18, 0.05, 0, TAU); ctx.fill(); ctx.fillStyle = '#3fd07a'; ctx.beginPath(); ctx.arc(r - 0.06, y + h * 0.18, 0.05, 0, TAU); ctx.fill();
      return;
    }
    case 'outboard': { // seen from the side: the cowl, the clamp bracket at the front, the leg, the anti-ventilation plate, the propeller
      const L = shOutboardLay(d), C = L.cowl, G = L.leg, Hb = L.hub;
      ctx.fillStyle = '#3a3f45'; ctx.fillRect(x + L.cl - 0.04, y + G.y1 - 0.25, w / 2 - (L.cl - 0.04), 0.35); ctx.strokeRect(x + L.cl - 0.04, y + G.y1 - 0.25, w / 2 - (L.cl - 0.04), 0.35); // the clamp
      ctx.fillStyle = '#2b2f34'; ctx.beginPath(); ctx.moveTo(x + G.x0, y + G.y1); ctx.lineTo(x + G.x1, y + G.y1); ctx.lineTo(x + G.x1 - 0.04, y + G.y0); ctx.lineTo(x + G.x0 + 0.02, y + G.y0); ctx.closePath(); ctx.fill(); ctx.stroke(); // the leg
      ctx.fillRect(x + L.plate.x0, y + L.plate.y, L.plate.x1 - L.plate.x0, 0.04);
      ctx.beginPath(); ctx.ellipse(x + (G.x0 + G.x1) / 2, y + Hb.y, (G.x1 - G.x0) * 0.75, Hb.r * 1.3, 0, 0, TAU); ctx.fill(); ctx.stroke(); // the gearcase
      ctx.fillStyle = '#9aa1a8'; ctx.beginPath(); ctx.moveTo(x + Hb.x, y + Hb.y + Hb.R); ctx.quadraticCurveTo(x + Hb.x - 0.12, y + Hb.y, x + Hb.x, y + Hb.y - Hb.R); ctx.quadraticCurveTo(x + Hb.x + 0.05, y + Hb.y, x + Hb.x, y + Hb.y + Hb.R); ctx.fill(); ctx.stroke(); // the propeller, edge on
      ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x + C.x0, y + C.y0, C.x1 - C.x0, C.y1 - C.y0, (C.y1 - C.y0) * 0.35); else ctx.rect(x + C.x0, y + C.y0, C.x1 - C.x0, C.y1 - C.y0);
      ctx.fillStyle = sk ? paint() : '#20242a'; ctx.fill(); ctx.stroke(); // the cowl (black, unless painted)
      ctx.fillStyle = 'rgba(255,255,255,0.15)'; ctx.fillRect(x + C.x0 + 0.05, y + C.y1 - (C.y1 - C.y0) * 0.35, (C.x1 - C.x0) * 0.6, 0.04);
      ctx.fillStyle = '#d2a134'; ctx.fillRect(x + C.x0 + 0.08, y + C.y0 + (C.y1 - C.y0) * 0.4, (C.x1 - C.x0) * 0.35, 0.05); // its stripe
      return;
    }
    case 'waterjet': { // its duct (the intake under the hull, ahead), the nozzle and the reversing bucket over it
      const L = shJetLay(d), U = L.duct, N = L.noz;
      ctx.fillStyle = '#5a6067'; ctx.fillRect(x + U.x0, y - U.r, U.x1 - U.x0, U.r * 2); ink(); ctx.strokeRect(x + U.x0, y - U.r, U.x1 - U.x0, U.r * 2);
      ctx.fillStyle = '#2b2f34'; ctx.fillRect(x + L.lip.x0, y + L.lip.y, L.lip.x1 - L.lip.x0, 0.12); // the intake's grille
      ctx.lineWidth = lw * 0.5; ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); for (let xx = x + L.lip.x0; xx < x + L.lip.x1; xx += 0.15) { ctx.moveTo(xx, y + L.lip.y); ctx.lineTo(xx, y + L.lip.y + 0.12); } ctx.stroke();
      ctx.fillStyle = '#7d848b'; ctx.beginPath(); ctx.moveTo(x + U.x0, y - N.r1); ctx.lineTo(x + N.x0, y - N.r0); ctx.lineTo(x + N.x0, y + N.r0); ctx.lineTo(x + U.x0, y + N.r1); ctx.closePath(); ctx.fill(); ink(); ctx.stroke(); // the nozzle
      ctx.fillStyle = '#4a5056'; ctx.beginPath(); ctx.moveTo(x + U.x0 + 0.1, y + U.r); ctx.quadraticCurveTo(x + N.x0 + 0.05, y + U.r, x + N.x0 + 0.05, y + N.r0 * 0.2); ctx.lineTo(x + N.x0 + 0.15, y + N.r0 * 0.2); ctx.quadraticCurveTo(x + N.x0 + 0.15, y + U.r * 0.8, x + U.x0 + 0.1, y + U.r * 0.75); ctx.closePath(); ctx.fill(); ctx.stroke(); // the bucket, raised
      return;
    }
    case 'foil': case 'foilAft': { // a strut down to the foil (seen end on: its section, in antifouling); a pod at each foot
      const L = shFoilLay(d);
      ctx.fillStyle = '#5a6168'; ctx.beginPath(); ctx.moveTo(x + L.sc / 2, y + L.top); ctx.lineTo(x + L.sc / 2, y + L.yf); ctx.lineTo(x - L.sc / 2, y + L.yf); ctx.lineTo(x - L.sc / 2, y + L.top); ctx.closePath(); ctx.fill(); ink(); ctx.stroke();
      if (L.pod) { ctx.beginPath(); ctx.ellipse(x, y + L.yf, (L.pod.x1 - L.pod.x0) / 2, L.pod.r, 0, 0, TAU); ctx.fillStyle = '#41474e'; ctx.fill(); ctx.stroke(); }
      ctx.fillStyle = SH_RED; ctx.beginPath();
      for (let i = 0; i <= 16; i++) { const u = i / 16; ctx[i ? 'lineTo' : 'moveTo'](x + L.c / 2 - u * L.c, y + L.yf + shFoilT(u, L.t)); }
      for (let i = 16; i >= 0; i--) { const u = i / 16; ctx.lineTo(x + L.c / 2 - u * L.c, y + L.yf - shFoilT(u, L.t)); }
      ctx.closePath(); ctx.fill(); ctx.stroke();
      return;
    }
    case 'tdecoy': { // a reel of cable in a box and the noisemaker on its cradle
      ctx.fillStyle = '#4a5056'; ctx.fillRect(l, b, w * 0.45, h); ink(); ctx.strokeRect(l, b, w * 0.45, h);
      ctx.beginPath(); ctx.arc(l + w * 0.22, y, h * 0.36, 0, TAU); ctx.fillStyle = '#2b2f34'; ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.arc(l + w * 0.22, y, h * 0.12, 0, TAU); ctx.fillStyle = '#c9a24a'; ctx.fill();
      ctx.fillStyle = '#d6dadd'; ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x - w * 0.02, y - h * 0.2, w * 0.5, h * 0.4, h * 0.2); else ctx.rect(x - w * 0.02, y - h * 0.2, w * 0.5, h * 0.4); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#e8762b'; ctx.fillRect(x + w * 0.3, y - h * 0.2, w * 0.06, h * 0.4);
      return;
    }
  }
  // what goes inside a hull, on its dark compartment (gvKit filled it)
  const box = (x0, y0, ww, hh, c) => { ctx.fillStyle = c; ctx.fillRect(x0, y0, ww, hh); ink(); ctx.strokeRect(x0, y0, ww, hh); };
  if (st === 'bulkhead') { box(l, b, w, h, '#6d747b'); ctx.fillStyle = 'rgba(0,0,0,0.3)'; for (let i = 1; i < 4; i++) ctx.fillRect(l, b + (h * i) / 4, w, 0.05); return; } // (its stiffeners)
  if (st === 'pump') { box(l + w * 0.05, b, w * 0.4, h * 0.85, '#3d6e9a'); ctx.beginPath(); ctx.arc(x + w * 0.2, y - h * 0.08, h * 0.36, 0, TAU); ctx.fillStyle = '#5a6168'; ctx.fill(); ctx.stroke(); ctx.fillStyle = '#4a5056'; ctx.fillRect(x + w * 0.15, y + h * 0.2, w * 0.1, h * 0.3); return; } // (its motor and its volute)
  if (st === 'ballast') { box(l + 0.05, b + 0.05, w - 0.1, h - 0.1, '#5b4a2a'); ctx.fillStyle = 'rgba(0,0,0,0.3)'; for (let i = 1; i < 3; i++) ctx.fillRect(l + (w * i) / 3, b + 0.05, 0.06, h - 0.1); ctx.fillStyle = '#c9a24a'; ctx.fillRect(l + 0.2, t - 0.2, 0.25, 0.1); return; } // (tanks)
  if (st === 'locker') { box(l + 0.05, b + 0.05, w * 0.4, h * 0.9, '#a3392f'); box(x + 0.05, b + 0.05, w * 0.4, h * 0.9, '#a3392f'); ctx.beginPath(); ctx.arc(x + w * 0.25, y, h * 0.2, 0, TAU); ctx.lineWidth = Math.max(lw, 0.06); ctx.strokeStyle = '#e8c35a'; ctx.stroke(); return; } // (lockers and a hose reel)
  if (st === 'magazine') { box(l + 0.05, b + 0.05, w - 0.1, h - 0.1, '#3b3f38'); const n = Math.max(4, Math.round(w / 0.35)); for (let k = 0; k < 2; k++) for (let i = 0; i < n; i++) gvShell(ctx, l + 0.2 + ((w - 0.4) * (i + 0.5)) / n, b + 0.15 + k * (h * 0.45), Math.min(0.09, (w - 0.4) / n / 2.6), h * 0.38, k ? '#d8c24a' : '#c4502e'); }
}
// their plan views (from above: x along, z across) and ends (end 1 the front, -1 the back) for a plated part's 3D texture
function shKit2Plan(ctx, p, lw) {
  const d = p.def, w = d.w, D = d.depth || w, l = -w / 2, r = w / 2, n = -D / 2, f = D / 2, st = d.style;
  if (SH_LAY_ART.has(st)) { shLayArt(ctx, p, lw, 'plan'); return; } // [WP16c] (from its layout, as the model)
  const roofEdge = () => { ctx.fillStyle = shTone(-0.28); ctx.fillRect(l, n, w, 0.15); ctx.fillRect(l, f - 0.15, w, 0.15); ctx.fillRect(l, n, 0.15, D); ctx.fillRect(r - 0.15, n, 0.15, D); };
  if (st === 'helipad') { // the landing circle, the H, the deck's markings and its edge lights
    ctx.fillStyle = '#3d4247'; ctx.fillRect(l, n, w, D);
    ctx.lineWidth = Math.min(w, D) * 0.03; ctx.strokeStyle = '#e8e4d0'; ctx.beginPath(); ctx.arc(0, 0, Math.min(w, D) * 0.36, 0, TAU); ctx.stroke();
    ctx.strokeStyle = '#f2d34b'; ctx.lineWidth = Math.min(w, D) * 0.015; ctx.beginPath(); ctx.moveTo(l + 0.4, 0); ctx.lineTo(r - 0.4, 0); ctx.stroke(); // the centre line
    ctx.fillStyle = '#e8e4d0'; const s = Math.min(w, D) * 0.16; ctx.fillRect(-s * 0.6, -s, s * 0.25, s * 2); ctx.fillRect(s * 0.35, -s, s * 0.25, s * 2); ctx.fillRect(-s * 0.6, -s * 0.12, s * 1.2, s * 0.24);
    ctx.strokeStyle = '#e8e4d0'; ctx.lineWidth = Math.min(w, D) * 0.012; ctx.strokeRect(l + 0.25, n + 0.25, w - 0.5, D - 0.5);
    for (let i = 0; i < 10; i++) for (const zz of [n + 0.12, f - 0.12]) { ctx.fillStyle = i % 2 ? '#d9e6f2' : '#3fd07a'; ctx.beginPath(); ctx.arc(l + (w * (i + 0.5)) / 10, zz, 0.1, 0, TAU); ctx.fill(); }
    return;
  }
  if (st === 'funnel') { const P = shKitPts(d); ctx.fillStyle = '#16191c'; ctx.fillRect(P[3][0], n, P[2][0] - P[3][0], D); ctx.fillStyle = '#2b2f33'; for (const [fx, fz] of [[-0.2, -0.2], [-0.2, 0.2], [0.15, 0]]) { ctx.beginPath(); ctx.arc(fx * w, fz * D, Math.min(w, D) * 0.12, 0, TAU); ctx.fill(); } return; }
  if (st === 'bridgeL' || st === 'house' || st === 'hangar') {
    roofEdge();
    ctx.fillStyle = SH_DECK; ctx.fillRect(l + 0.4, n + 0.4, w - 0.8, D - 0.8);
    if (st === 'house') for (const [fx, fz] of [[-0.3, -0.25], [0.2, 0.25], [0.1, -0.3]]) { ctx.fillStyle = shTone(-0.2); ctx.fillRect(fx * w - 0.4, fz * D - 0.4, 0.8, 0.8); ctx.strokeStyle = GV_INK; ctx.lineWidth = lw; ctx.strokeRect(fx * w - 0.4, fz * D - 0.4, 0.8, 0.8); } // (vents)
    if (st === 'bridgeL') { ctx.fillStyle = shTone(-0.35); ctx.beginPath(); ctx.arc(-w * 0.15, 0, 0.4, 0, TAU); ctx.fill(); gvHatch(ctx, lw, -w * 0.32, D * 0.25, 0.35, -0.12); }
    return;
  }
  if (st === 'shStealth') { ctx.lineWidth = lw * 0.5; ctx.strokeStyle = 'rgba(0,0,0,0.2)'; ctx.beginPath(); for (let fx = 0.12; fx < 0.9; fx += 0.13) { ctx.moveTo(l + w * fx, n); ctx.lineTo(l + w * fx, f); } ctx.stroke(); return; }
  if (st === 'console') { ctx.fillStyle = '#1f2a33'; ctx.fillRect(-w * 0.1, n + D * 0.15, w * 0.5, D * 0.7); }
}
function shKit2End(ctx, p, lw, end) {
  const d = p.def, h = d.h, D = d.depth || d.w, n = -D / 2, f = D / 2, b = -h / 2, t = h / 2, st = d.style;
  if (!PartPaint.flat) { const g = ctx.createLinearGradient(0, b, 0, t); g.addColorStop(0, 'rgba(0,0,0,0.18)'); g.addColorStop(1, 'rgba(255,255,255,0.1)'); ctx.fillStyle = g; ctx.fillRect(n, b, D, h); }
  if (SH_LAY_ART.has(st)) { shLayArt(ctx, p, lw, end > 0 ? 'fore' : 'aft'); return; } // [WP16c] (from its layout, as the model)
  const doorE = (dw, dh) => { ctx.fillStyle = shTone(-0.2); ctx.fillRect(-dw / 2, b + 0.05, dw, dh); ctx.lineWidth = lw; ctx.strokeStyle = GV_INK; ctx.strokeRect(-dw / 2, b + 0.05, dw, dh); };
  if (st === 'hangar' && end < 0) { ctx.fillStyle = shTone(-0.15); ctx.fillRect(n + D * 0.08, b + 0.05, D * 0.84, h * 0.82); ctx.lineWidth = lw * 0.5; ctx.strokeStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); for (let yy = b + 0.3; yy < b + h * 0.85; yy += 0.3) { ctx.moveTo(n + D * 0.08, yy); ctx.lineTo(f - D * 0.08, yy); } ctx.stroke(); return; } // (the roller door)
  if (st === 'bridgeL' && end > 0) { shWindows(ctx, n + D * 0.08, f - D * 0.08, b + h * 0.62, t - h * 0.1, 7); for (let i = 0; i < Math.floor(D / 1.6); i++) { ctx.beginPath(); ctx.arc(n + 1.2 + i * 1.6, b + h * 0.26, 0.2, 0, TAU); ctx.fillStyle = SH_GLASS; ctx.fill(); } return; }
  if (st === 'shStealth' && end > 0) { ctx.fillStyle = '#1a2229'; ctx.fillRect(n + D * 0.12, b + h * 0.65, D * 0.76, h * 0.18); return; }
  if (st === 'house' || st === 'bridgeL' || st === 'hangar') { doorE(Math.min(1, D * 0.1), Math.min(2, h * 0.4)); for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(s * D * 0.3, b + h * 0.6, 0.2, 0, TAU); ctx.fillStyle = SH_GLASS; ctx.fill(); } return; }
  if (st === 'funnel') { ctx.fillStyle = '#16191c'; ctx.fillRect(n, t - h * 0.14, D, h * 0.14); return; }
  if (st === 'console' && end > 0) { ctx.fillStyle = 'rgba(150,200,230,0.45)'; ctx.fillRect(n + D * 0.1, t - h * 0.3, D * 0.8, h * 0.28); }
}

// ==== ships: the naval weapons' art [WP9] (NV_KIT: the close-in gun, anti-ship canisters, launch cells, torpedo tubes and
// decoy launchers; the rings, gun houses, guns and radars are the ground update's recipes) ====
// Each a side view in its part's box (x forward, y up), with its plan and end views for a plated part's texture. The
// layouts are what the 3D models (parts3d navalKit) and ship.js (where a CIWS round, a missile or a torpedo leaves) use.
const NV_KIT = new Set(['nvCiws', 'nvAsm', 'nvVls', 'nvTorp', 'nvDecoy']);
const NV_LAY = new Map();
// The close-in gun (part frame): its pedestal on the deck; the mount turning on it (about x = 0, at yb) carrying the white
// radome over the gun; the six barrels out of the mount's front, elevating about their trunnion (gun: x, y), L long
function nvCiwsLay(d) {
  let L = NV_LAY.get(d);
  if (L) return L;
  const w = d.w, h = d.h, b = -h / 2, yb = b + h * 0.24;
  L = { yb, base: { r: w * 0.4, y0: b, y1: yb }, mount: { x0: -w * 0.44, x1: w * 0.16, y0: yb, y1: b + h * 0.6, z: w * 0.36 },
    dome: { x: -w * 0.12, r: w * 0.3, y0: b + h * 0.55, y1: h / 2 - 0.01 }, gun: { x: w * 0.12, y: b + h * 0.42, L: w * 0.36, r: w * 0.075, br: w * 0.02 } };
  NV_LAY.set(d, L);
  return L;
}
// Anti-ship canisters (part frame): rows stacked across their own up, two columns across z; their axis forward and 15°
// up, their back-bottom corner at O; their legs. box(r): row r's four corners; mouth(k): the k-th canister's mouth (z too)
function nvAsmLay(d) {
  let L = NV_LAY.get(d);
  if (L) return L;
  const w = d.w, h = d.h, D = d.depth, rows = (d.weapon && d.weapon.ammo) > 2 ? 2 : 1, a = (15 * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), ch = 0.45, cw = Math.min(0.8, D / 2 - 0.25);
  const len = 4.6, legs = rows > 1 ? 0.25 : 0.15, ox = -(len * c - ch * rows * s) / 2 - 0.05, oy = -h / 2 + legs;
  L = { rows, cols: 2, len, ch, cw, c, s, O: [ox + ch * rows * s, oy], zs: [-D / 4, D / 4].map((z) => Math.sign(z) * Math.min(Math.abs(z), D / 2 - cw / 2 - 0.05)), legs };
  L.box = (r) => { const [X, Y] = L.O, n0 = r * ch, n1 = (r + 1) * ch; return [[X - s * n0, Y + c * n0], [X + c * len - s * n0, Y + s * len + c * n0], [X + c * len - s * n1, Y + s * len + c * n1], [X - s * n1, Y + c * n1]]; };
  L.mouth = (k) => { const r = k % rows, col = Math.floor(k / rows) % 2, B = L.box(r); return { x: (B[1][0] + B[2][0]) / 2, y: (B[1][1] + B[2][1]) / 2, z: L.zs[col] }; };
  NV_LAY.set(d, L);
  return L;
}
// Vertical launch cells: nx along x by nz across z, their hatches on top
function nvVlsLay(d) {
  let L = NV_LAY.get(d);
  if (L) return L;
  const w = d.w, D = d.depth, nx = 4, nz = 2, g = 0.08, cx = (w - g * (nx + 1)) / nx, cz = (D - g * (nz + 1)) / nz, cells = [];
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) cells.push({ x: -w / 2 + g + cx / 2 + i * (cx + g), z: -D / 2 + g + cz / 2 + j * (cz + g) });
  L = { nx, nz, cx, cz, cells };
  NV_LAY.set(d, L);
  return L;
}
// Torpedo tubes: three in a triangle (two below side by side across z, one above between them) along x, their muzzles
// forward, in two end frames on a cradle, its training pedestal on a deck plate. tri: the 3D's and the art's (cs: each
// tube's centre [y, z]; R: an end ring's radius; cy0..cy1: the cradle; fy: the frames' top; cz: their half width)
function nvTorpLay(d) {
  let L = NV_LAY.get(d);
  if (L) return L;
  const w = d.w, h = d.h, D = d.depth, r = Math.min(0.14, D / 7), sp = 2 * r + 0.1, y = -h / 2 + 0.28, yu = y + sp * Math.sin(Math.PI / 3), x0 = -w / 2 + 0.05, x1 = w / 2 - 0.05;
  L = { r, y, x0, x1, zs: [-sp / 2, 0, sp / 2], post: { r: 0.1, y0: -h / 2 + 0.03, y1: y - r - 0.05 }, plate: { y0: -h / 2, y1: -h / 2 + 0.03, hx: w * 0.12, hz: D * 0.4 },
    tri: { r, R: r + 0.04, cs: [[y, -sp / 2], [y, sp / 2], [yu, 0]], x0, x1, post: 0.1, cy0: y - r - 0.05, cy1: y - 0.06, cz: sp / 2 + r + 0.06, fy: yu, yu } };
  NV_LAY.set(d, L);
  return L;
}
// A decoy launcher: a base block on a deck plate and six launch tubes (tr) in two rows across z, the front row at 45° and
// the back row at 60°, firing forward and up (tubes: each one's foot x, y, z, its angle a and length L)
function nvDecoyLay(d) {
  let L = NV_LAY.get(d);
  if (L) return L;
  const w = d.w, h = d.h, D = d.depth || w, tr = 0.08, y1 = -h / 2 + 0.2, tubes = [];
  for (const [x, a, len] of [[-w * 0.233, Math.PI / 3, 0.55], [w * 0.067, Math.PI / 4, 0.5]]) for (const z of [-D * 0.28, 0, D * 0.28]) tubes.push({ x, y: y1 - tr, z, a, L: len });
  L = { base: { y0: -h / 2, y1, hx: w * 0.35 }, tr, tubes, block: { x0: -w * 0.42, x1: w * 0.42, y0: y1, y1: h / 2 - 0.02 } };
  NV_LAY.set(d, L);
  return L;
}
// the art of NV_KIT (in the part's own look: navy grey, never the armour's olive). With stealth aboard (PartPaint.ship),
// the canisters, tubes and decoys are under their faceted housings, as in 3D
function nvKit(ctx, p, lw) { nvLook(p.def, () => nvKit0(ctx, p, lw)); }
function nvKit0(ctx, p, lw) {
  const d = p.def, x = p.x, y = p.y, w = d.w, h = d.h, st = d.style, sp = PartPaint.ship, stealth = !!(sp && sp.stealth);
  ctx.lineWidth = lw * 0.7; ctx.strokeStyle = GV_INK;
  const housing = (l, r, b, t, k) => { ctx.beginPath(); ctx.moveTo(l, b); ctx.lineTo(r, b); ctx.lineTo(r - k, t); ctx.lineTo(l + k, t); ctx.closePath(); ctx.fillStyle = gvFill(ctx, b, t, l, r); ctx.fill(); ctx.stroke(); };
  if (st === 'nvCiws') {
    const L = nvCiwsLay(d), B = L.base, M = L.mount, Dm = L.dome, G = L.gun;
    ctx.fillStyle = gvTone(-0.18); ctx.fillRect(x - B.r, y + B.y0, B.r * 2, B.y1 - B.y0); ctx.strokeRect(x - B.r, y + B.y0, B.r * 2, B.y1 - B.y0); // the pedestal
    ctx.fillStyle = gvTone(-0.05); ctx.fillRect(x + M.x0, y + M.y0, M.x1 - M.x0, M.y1 - M.y0); ctx.strokeRect(x + M.x0, y + M.y0, M.x1 - M.x0, M.y1 - M.y0); // the mount
    ctx.fillStyle = 'rgba(10,12,14,0.35)'; ctx.fillRect(x + M.x0 + 0.08, y + M.y0 + 0.1, (M.x1 - M.x0) * 0.35, (M.y1 - M.y0) * 0.55); // its ammunition drum's side
    // the radome: a white barrel with a rounded top
    const dx = x + Dm.x, r = Dm.r, y0 = y + Dm.y0, y1 = y + Dm.y1;
    ctx.beginPath(); ctx.moveTo(dx - r, y0); ctx.lineTo(dx - r, y1 - r); ctx.arc(dx, y1 - r, r, Math.PI, 0, true); ctx.lineTo(dx + r, y0); ctx.closePath();
    let g = '#e9ecee';
    if (!PartPaint.flat) { g = ctx.createLinearGradient(dx - r, 0, dx + r, 0); g.addColorStop(0, '#c7ccd0'); g.addColorStop(0.45, '#f4f6f7'); g.addColorStop(1, '#b9bfc4'); }
    ctx.fillStyle = g; ctx.fill(); ctx.stroke();
    ctx.lineWidth = lw * 0.5; ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.moveTo(dx - r, y0 + (y1 - y0) * 0.35); ctx.lineTo(dx + r, y0 + (y1 - y0) * 0.35); ctx.stroke(); // its seam
    // the barrels (the near one of six), their clamps and muzzle
    const gx = x + G.x, gy = y + G.y;
    ctx.fillStyle = GV_GUN; ctx.fillRect(gx, gy - G.r, G.L, G.r * 2); ctx.lineWidth = lw * 0.6; ctx.strokeStyle = GV_INK; ctx.strokeRect(gx, gy - G.r, G.L, G.r * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.14)'; ctx.fillRect(gx, gy + G.r * 0.2, G.L, G.r * 0.4);
    for (const f of [0.45, 0.86]) { ctx.fillStyle = '#1d2024'; ctx.fillRect(gx + G.L * f - 0.03, gy - G.r * 1.25, 0.06, G.r * 2.5); }
    return;
  }
  if (st === 'nvAsm') {
    const L = nvAsmLay(d), n = p.ammo == null ? Infinity : p.ammo;
    if (stealth) { // the deck box, its front through the mouths, a hatch per row (dark once fired)
      const M0 = L.mouth(0), Mt = L.mouth(L.rows - 1), on = (yy) => M0.x - L.s * ((yy - M0.y) / L.c), yT = Math.min(h / 2 - 0.02, Mt.y + L.c * (L.ch / 2 + 0.12)), xb = -w / 2 + 0.15;
      ctx.beginPath(); ctx.moveTo(x + xb, y - h / 2); ctx.lineTo(x + on(-h / 2), y - h / 2); ctx.lineTo(x + on(yT), y + yT); ctx.lineTo(x + xb + 0.5, y + yT); ctx.lineTo(x + xb, y + yT - 0.4); ctx.closePath();
      ctx.fillStyle = gvFill(ctx, y - h / 2, y + yT, x + xb, x + w / 2); ctx.fill(); ctx.stroke();
      ctx.lineWidth = Math.max(lw * 1.4, 0.05);
      for (let r = 0; r < L.rows; r++) { const Mo = L.mouth(r), a = L.ch * 0.42; ctx.strokeStyle = r < n ? gvTone(-0.2) : '#121416'; ctx.beginPath(); ctx.moveTo(x + Mo.x + L.s * a, y + Mo.y - L.c * a); ctx.lineTo(x + Mo.x - L.s * a, y + Mo.y + L.c * a); ctx.stroke(); }
      return;
    }
    // the legs to the deck under the canisters, a deck plate
    ctx.fillStyle = gvTone(-0.25);
    const B0 = L.box(0);
    for (const f of [0.16, 0.74]) { const lx = B0[0][0] + (B0[1][0] - B0[0][0]) * f, ly = B0[0][1] + (B0[1][1] - B0[0][1]) * f; ctx.fillRect(x + lx - 0.05, y - h / 2, 0.1, ly + h / 2); ctx.strokeRect(x + lx - 0.05, y - h / 2, 0.1, ly + h / 2); }
    ctx.fillRect(x + B0[0][0] - 0.1, y - h / 2, B0[1][0] - B0[0][0] + 0.2, 0.04);
    for (let r = 0; r < L.rows; r++) {
      const B = L.box(r).map(([u, v]) => [x + u, y + v]);
      gvPoly(ctx, B); ctx.fillStyle = gvFill(ctx, B[0][1], B[2][1], B[0][0], B[1][0]); ctx.fill(); ctx.stroke();
      // rings round the canister, and its front cover (dark once fired: the near column's)
      ctx.lineWidth = lw * 0.5; ctx.strokeStyle = 'rgba(10,12,14,0.35)'; ctx.beginPath();
      for (const f of L.rows > 1 ? [0.1, 0.88] : [0.08, 0.5, 0.9]) { ctx.moveTo(B[0][0] + (B[1][0] - B[0][0]) * f, B[0][1] + (B[1][1] - B[0][1]) * f); ctx.lineTo(B[3][0] + (B[2][0] - B[3][0]) * f, B[3][1] + (B[2][1] - B[3][1]) * f); }
      ctx.stroke();
      ctx.lineWidth = lw * 0.7; ctx.strokeStyle = GV_INK;
      const fired = r >= n;
      ctx.beginPath(); ctx.moveTo(B[1][0], B[1][1]); ctx.lineTo(B[2][0], B[2][1]); ctx.lineTo(B[2][0] + L.c * 0.04, B[2][1] + L.s * 0.04); ctx.lineTo(B[1][0] + L.c * 0.04, B[1][1] + L.s * 0.04); ctx.closePath();
      ctx.fillStyle = fired ? '#121416' : NV_WHITE; ctx.fill(); ctx.stroke();
    }
    return;
  }
  if (st === 'nvVls') { // the module's top 0.45 m (its cells' pits under the hatches); the rest of its box is the hull's
    const L = nvVlsLay(d), l = x - w / 2, t = y + h / 2, b = t - 0.45;
    ctx.fillStyle = gvTone(-0.2); ctx.fillRect(l, b, w, t - b); ctx.strokeRect(l, b, w, t - b);
    ctx.fillStyle = '#1c2023';
    for (let i = 0; i < L.nx; i++) { const c = L.cells[i * L.nz]; ctx.fillRect(x + c.x - L.cx / 2, t - 0.34, L.cx, 0.3); }
    ctx.lineWidth = lw * 0.7; ctx.strokeStyle = GV_INK;
    for (let i = 0; i < L.nx; i++) { const c = L.cells[i * L.nz]; ctx.fillStyle = gvTone(0.04); ctx.fillRect(x + c.x - L.cx / 2 + 0.02, t - 0.1, L.cx - 0.04, 0.06); ctx.strokeRect(x + c.x - L.cx / 2 + 0.02, t - 0.1, L.cx - 0.04, 0.06); } // (the hatches)
    return;
  }
  if (st === 'nvTorp') {
    if (stealth) { const mid = h / 2 - 0.25; ctx.fillStyle = gvFill(ctx, y - h / 2, y + mid, x - w / 2, x + w / 2); ctx.fillRect(x - w / 2 + 0.02, y - h / 2, w - 0.04, mid + h / 2); ctx.strokeRect(x - w / 2 + 0.02, y - h / 2, w - 0.04, mid + h / 2); housing(x - w / 2 + 0.02, x + w / 2 - 0.02, y + mid, y + h / 2, 0.2); ctx.fillStyle = gvTone(-0.1); ctx.fillRect(x - w * 0.25, y - h / 2 + 0.12, w * 0.5, mid + h / 2 - 0.22); return; }
    const L = nvTorpLay(d), T = L.tri, P = L.plate;
    ctx.fillStyle = gvTone(-0.25); ctx.fillRect(x - P.hx, y + P.y0, P.hx * 2, P.y1 - P.y0); ctx.strokeRect(x - P.hx, y + P.y0, P.hx * 2, P.y1 - P.y0);
    ctx.fillRect(x - T.post, y + P.y1, T.post * 2, T.cy0 - P.y1); ctx.strokeRect(x - T.post, y + P.y1, T.post * 2, T.cy0 - P.y1);
    ctx.fillRect(x - w * 0.16, y + T.cy0, w * 0.32, T.cy1 - T.cy0); ctx.strokeRect(x - w * 0.16, y + T.cy0, w * 0.32, T.cy1 - T.cy0);
    for (const ty of [T.yu, L.y]) { // the upper tube behind, the lower pair's near one in front
      const r = T.r;
      ctx.fillStyle = PartPaint.flat ? '#b9bfc2' : (() => { const g = ctx.createLinearGradient(0, y + ty - r, 0, y + ty + r); g.addColorStop(0, '#8f979b'); g.addColorStop(0.6, '#c9cfd2'); g.addColorStop(1, '#a3aaae'); return g; })();
      ctx.fillRect(x + T.x0, y + ty - r, T.x1 - T.x0, r * 2); ctx.strokeRect(x + T.x0, y + ty - r, T.x1 - T.x0, r * 2);
      ctx.fillStyle = '#2a2e32'; for (const xx of [T.x0 + 0.04, T.x1 - 0.12]) ctx.fillRect(x + xx, y + ty - T.R, 0.08, T.R * 2);
    }
    ctx.fillStyle = gvTone(-0.2); for (const f of [-0.33, 0.33]) { ctx.fillRect(x + f * w - 0.08, y + T.cy0, 0.16, T.fy - T.cy0); ctx.strokeRect(x + f * w - 0.08, y + T.cy0, 0.16, T.fy - T.cy0); }
    return;
  }
  if (st === 'nvDecoy') {
    if (stealth) { housing(x - w / 2 + 0.02, x + w / 2 - 0.02, y - h / 2, y + h / 2, 0.14); return; }
    const L = nvDecoyLay(d), B = L.base, n = p.ammo == null ? Infinity : p.ammo;
    ctx.fillStyle = gvTone(-0.22); ctx.fillRect(x - B.hx, y + B.y0, B.hx * 2, B.y1 - B.y0); ctx.strokeRect(x - B.hx, y + B.y0, B.hx * 2, B.y1 - B.y0);
    for (const [i, T] of L.tubes.entries()) {
      if (T.z !== 0) continue; // (the middle tube of each row: the others are behind it)
      const c = Math.cos(T.a), s = Math.sin(T.a), r = L.tr, ex = T.x + c * T.L, ey = T.y + s * T.L;
      ctx.beginPath(); ctx.moveTo(x + T.x + s * r, y + T.y - c * r); ctx.lineTo(x + ex + s * r, y + ey - c * r); ctx.lineTo(x + ex - s * r, y + ey + c * r); ctx.lineTo(x + T.x - s * r, y + T.y + c * r); ctx.closePath();
      ctx.fillStyle = gvFill(ctx, y + T.y, y + ey, x + T.x - r, x + ex + r); ctx.fill(); ctx.stroke();
      ctx.lineWidth = Math.max(lw * 1.2, 0.04); ctx.strokeStyle = i * 2 < n ? '#2a2e32' : '#0e1012'; ctx.beginPath(); ctx.moveTo(x + ex + s * r, y + ey - c * r); ctx.lineTo(x + ex - s * r, y + ey + c * r); ctx.stroke();
      ctx.lineWidth = lw * 0.7; ctx.strokeStyle = GV_INK;
    }
  }
}
// ==== ships: the naval weapons' layouts and art [WP16d] (the guns, the gun house, the ring, the radars; the art of NV_KIT
// below) ====
// What the 3D models (parts3d.js, WP16d's region) and these 2D views share, per part, in its own frame. nvLook(d, f): f
// drawn in the part's own look when it wears no skin (navy grey, never the armour's olive).
function nvLook(d, f) {
  const prev = PartPaint.skin;
  if (!prev && d.look && hasOwn(SKINS, d.look)) PartPaint.skin = SKINS[d.look];
  try { return f(); } finally { PartPaint.skin = prev; }
}
const NV_RUBBER = '#26282b', NV_WHITE = '#e6e8e6', NV_DARK = '#1c2529';
// A naval gun (gunLayout's naval branch): the trunnion ty (Aim's, from def.aim.pivot), the muzzle at y1 = +h/2; the barrel
// as a profile prof ([[r, y], ...] from its root, inside the house, to the muzzle: a lathe in 3D), its kind's details: the
// 57's ribbed cooling jacket (ribs), the 76's bore evacuator and slotted brake, the 127's long plain taper and muzzle ring,
// the 152's heavy barrel with an evacuator and reinforced muzzle; the rubber blast bag (bag: a bellows from r0 at y0 to r1
// at y1, its folds) round the barrel's root where it leaves the house; the breech behind the trunnion (inside the house).
// The fields gunLayout's users read (rb, rm, y0, y1, barrels, box, breech) are there too.
function nvGunLay(d) {
  let G = NV_LAY.get(d);
  if (G) return G;
  const w = d.w, h = d.h, D = d.depth || w, cal = (d.weapon && d.weapon.cal) || 76, ty = -h / 2 + (d.aim && d.aim.pivot != null ? d.aim.pivot : 0.18) * h, y1 = h / 2;
  const kind = cal < 66 ? 'jacket' : cal < 100 ? 'brake' : cal < 140 ? 'plain' : 'heavy', R = Math.min(w, D) / 2;
  const k = { jacket: { root: 0.1, r0: 0.07, r1: 0.06, bag: 0.5 }, brake: { root: 0.11, r0: 0.07, r1: 0.07, bag: 0.55 }, plain: { root: 0.24, r0: 0.2, r1: 0.1, bag: 0.75 }, heavy: { root: 0.26, r0: 0.21, r1: 0.16, bag: 0.9 } }[kind];
  const yb = ty - 0.3, yr = ty + k.bag + 0.25, L = y1 - yr, prof = kind === 'jacket' ? [[k.root, yb]] : [[k.root, yb], [k.root, yr]]; // (a step in it 3.5 cm or more, or none)
  G = { naval: true, kind, ty, st: d.style, y1, barrels: [[0, 0]], rb: k.r0, rm: k.r1, y0: yr, ribs: [], bands: [] };
  const at = (f) => yr + L * f, rAt = (y) => k.r0 + (k.r1 - k.r0) * clamp((y - yr) / L, 0, 1);
  if (kind === 'jacket') { // a water jacket over most of the barrel, ribbed; a plain muzzle beyond it
    const j0 = yr, j1 = y1 - 0.55, rj = 0.1;
    prof.push([rj, j1], [k.r1, j1], [k.r1, y1 - 0.12], [0.1, y1 - 0.12], [0.1, y1]);
    G.jacket = { y0: j0, y1: j1, r: rj };
    const n = Math.max(3, Math.round((j1 - j0 - 0.3) / 0.42));
    for (let i = 0; i <= n; i++) { const y = j0 + 0.15 + ((j1 - j0 - 0.35) * i) / n; G.ribs.push({ y0: y, y1: y + 0.05, r0: rj, r1: rj + 0.038 }); }
    G.muzzle = { y0: y1 - 0.12, r: 0.1 };
  } else if (kind === 'brake') { // a slim barrel, the bore evacuator 0.4 along it, a slotted brake at the muzzle
    const e0 = at(0.36), e1 = e0 + 0.45, b0 = y1 - 0.42, rb = 0.11;
    prof.push([k.r0, yr + 0.001], [k.r0, e0], [rb, e0 + 0.08], [rb, e1 - 0.08], [k.r0, e1], [k.r0, b0]);
    const sl = [[0, 0.2, 1], [0.2, 0.4, 0], [0.4, 0.6, 1], [0.6, 0.8, 0], [0.8, 1, 1]];
    for (const [a, c, solid] of sl) { const r = solid ? rb : k.r0; prof.push([r, b0 + 0.42 * a + (a ? 0.001 : 0)], [r, b0 + 0.42 * c]); }
    G.evac = { y0: e0, y1: e1, r: rb }; G.brake = { y0: b0, r: rb, slots: sl.filter((s) => !s[2]).map(([a, c]) => [b0 + 0.42 * a, b0 + 0.42 * c]) };
  } else if (kind === 'plain') { // long, plain and tapering from a thickened root; a ring at the muzzle
    prof.push([k.r0, yr + 0.001], [k.r1, y1 - 0.15], [0.155, y1 - 0.15], [0.155, y1]);
    G.muzzle = { y0: y1 - 0.15, r: 0.155 };
  } else { // heavy: an evacuator at its middle and a reinforced muzzle
    const e0 = at(0.42), e1 = e0 + 0.8, m0 = y1 - 0.4;
    prof.push([k.r0, yr + 0.001], [rAt(e0), e0], [0.25, e0 + 0.12], [0.25, e1 - 0.12], [rAt(e1), e1], [rAt(m0), m0], [0.205, m0 + 0.06], [0.205, y1]);
    G.evac = { y0: e0, y1: e1, r: 0.25 }; G.muzzle = { y0: m0, r: 0.205 };
  }
  // its end: the bore, dark, 0.15 m in
  const rEnd = prof[prof.length - 1][0];
  prof.push([rEnd * 0.55, y1], [rEnd * 0.55, y1 - 0.15]);
  G.prof = prof; G.bore = rEnd * 0.55;
  const r0 = Math.min(R - 0.02, k.root + (kind === 'heavy' ? 0.2 : kind === 'plain' ? 0.17 : 0.13)), by0 = ty - 0.12, by1 = ty + k.bag, folds = 2;
  G.bag = { y0: by0, y1: by1, r0, r1: k.root + 0.045, folds };
  G.box = { y0: by0, y1: by1, hx: r0, hz: r0 };
  G.breech = { y0: Math.max(-h / 2 + 0.05, yb - 1.1), y1: yb, hx: Math.min(w / 2 - 0.03, k.root * 1.5), hz: Math.min(D / 2 - 0.03, k.root * 1.7) };
  NV_LAY.set(d, G);
  return G;
}
// the barrel's outline in 2D: the profile's radius at y (its last value below y)
function nvGunR(G, y) { let r = G.prof[0][0]; for (const [q, yy] of G.prof) { if (yy > y + 1e-9) break; r = q; } return r; }
function nvGunDraw(ctx, p, lw) {
  const d = p.def, G = nvGunLay(d), x = p.x, y = p.y, B = G.bag;
  nvLook(d, () => {
    // the barrel's silhouette from its profile (the outer points: up to where the bore turns in)
    const P = G.prof.slice(0, -2);
    ctx.beginPath(); P.forEach(([r, yy], i) => (i ? ctx.lineTo(x - r, y + yy) : ctx.moveTo(x - r, y + yy))); for (let i = P.length - 1; i >= 0; i--) ctx.lineTo(x + P[i][0], y + P[i][1]); ctx.closePath();
    ctx.fillStyle = gvFill(ctx, y + G.y0, y + G.y1, x - G.rb, x + G.rb); ctx.fill(); ctx.lineWidth = lw * 0.6; ctx.strokeStyle = GV_INK; ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(x + G.rm * 0.2, y + G.y0, G.rm * 0.45, G.y1 - G.y0); // (lit along one side)
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    for (const R of G.ribs) ctx.fillRect(x - R.r1, y + R.y0, R.r1 * 2, R.y1 - R.y0);
    if (G.brake) for (const [a, c] of G.brake.slots) ctx.fillRect(x - G.brake.r, y + a, G.brake.r * 2, c - a);
    // soot at the muzzle
    const s = ctx.createLinearGradient(0, y + G.y1 - 0.6, 0, y + G.y1); s.addColorStop(0, 'rgba(30,30,32,0)'); s.addColorStop(1, 'rgba(30,30,32,0.55)');
    ctx.fillStyle = s; ctx.fillRect(x - 0.3, y + G.y1 - 0.6, 0.6, 0.6);
    // the blast bag, its folds
    ctx.beginPath(); ctx.moveTo(x - B.r0, y + B.y0); ctx.lineTo(x - B.r1, y + B.y1); ctx.lineTo(x + B.r1, y + B.y1); ctx.lineTo(x + B.r0, y + B.y0); ctx.closePath();
    ctx.fillStyle = NV_RUBBER; ctx.fill(); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.beginPath();
    for (let i = 1; i <= B.folds; i++) { const t = i / (B.folds + 1), yy = B.y0 + (B.y1 - B.y0) * t, r = B.r0 + (B.r1 - B.r0) * t; ctx.moveTo(x - r, y + yy); ctx.lineTo(x + r, y + yy); }
    ctx.stroke();
  });
}
// The Gun House (gvTurret's naval branch): its outline in the paint, a plate seam on every facet, the side door, the gun
// port's slot and the sight window on the raked front, the roof hatch, soot round the port, grime at its foot
function nvHouseDraw(ctx, p, lw) {
  const d = p.def;
  nvLook(d, () => {
    const x = p.x, y = p.y, w = d.w, h = d.h, P = gvPts(d, x, y), b = y - h / 2, t = y + h / 2, l = x - w / 2, r = x + w / 2, Lh = nvHouseLay(d);
    gvPoly(ctx, P); ctx.fillStyle = gvFill(ctx, b, t, l, r); ctx.fill();
    ctx.save(); ctx.clip();
    gvShade(ctx, l, r, b, t);
    ctx.lineWidth = lw * 0.6; ctx.strokeStyle = 'rgba(0,0,0,0.22)'; ctx.beginPath();
    for (const f of [-0.18, 0.22]) { ctx.moveTo(x + f * w, b); ctx.lineTo(x + f * w, t); } // (plate seams)
    ctx.stroke();
    const D0 = Lh.door; ctx.fillStyle = gvTone(-0.12); ctx.fillRect(x + D0.x0, y + D0.y0, D0.x1 - D0.x0, D0.y1 - D0.y0); ctx.strokeStyle = GV_INK; ctx.lineWidth = lw * 0.7; ctx.strokeRect(x + D0.x0, y + D0.y0, D0.x1 - D0.x0, D0.y1 - D0.y0);
    gvGrime(ctx, l, r, b, t, 0.22, 0.25);
    const s = ctx.createRadialGradient(x + Lh.port.x, y + Lh.port.y, 0, x + Lh.port.x, y + Lh.port.y, 1.1); s.addColorStop(0, 'rgba(32,32,34,0.5)'); s.addColorStop(1, 'rgba(32,32,34,0)');
    ctx.fillStyle = s; ctx.fillRect(x + Lh.port.x - 1.1, y + Lh.port.y - 1.1, 2.2, 2.2);
    ctx.restore();
    // the raked front's slot and window, the roof hatch (edge on)
    ctx.lineWidth = Math.max(lw * 1.6, 0.06); ctx.strokeStyle = NV_DARK;
    const F = Lh.rake, at = (v) => [x + F[0][0] + (F[1][0] - F[0][0]) * v, y + F[0][1] + (F[1][1] - F[0][1]) * v];
    ctx.beginPath(); let q = at(Lh.port.v0); ctx.moveTo(q[0], q[1]); q = at(Lh.port.v1); ctx.lineTo(q[0], q[1]); ctx.stroke();
    ctx.strokeStyle = '#3a4a55'; ctx.beginPath(); q = at(Lh.sight.v0); ctx.moveTo(q[0], q[1]); q = at(Lh.sight.v1); ctx.lineTo(q[0], q[1]); ctx.stroke();
    ctx.strokeStyle = gvTone(-0.25); ctx.beginPath(); ctx.moveTo(x + Lh.hatch.x - 0.35, t); ctx.lineTo(x + Lh.hatch.x + 0.35, t); ctx.stroke();
    gvPoly(ctx, P); ctx.lineWidth = lw; ctx.strokeStyle = GV_INK; ctx.stroke();
  });
}
// the house's layout from its outline (in metres, its own frame): the raked front face rake [[x, y] bottom, [x, y] top],
// the gun port's slot and the sight window along it (v: 0 at its foot, 1 at its top; z across), a side door, the roof
// hatch
function nvHouseLay(d) {
  let L = NV_LAY.get(d);
  if (L) return L;
  const w = d.w, h = d.h, D = d.depth || w, P = (d.outline || BOX_OUTLINE).map(([fx, fy]) => [fx * w, fy * h]);
  let k = 0, best = -1; // (the raked face: the longest edge facing up and forward)
  for (let i = 0; i < P.length; i++) { const a = P[i], c = P[(i + 1) % P.length], ex = c[0] - a[0], ey = c[1] - a[1], s = Math.hypot(ex, ey); if (ex < 0 && ey > 0 && s > best) { best = s; k = i; } }
  const A = P[k], B = P[(k + 1) % P.length], len = Math.hypot(B[0] - A[0], B[1] - A[1]);
  const vy = (yy) => clamp((yy - A[1]) / (B[1] - A[1]), 0, 1); // (where on it a height is)
  L = { P, rake: [A, B], len, D,
    port: { v0: vy(-0.2), v1: vy(Math.min(B[1] - 0.25, 1.05)), hz: Math.min(0.45, D * 0.11), x: A[0] + (B[0] - A[0]) * vy(0.4), y: 0.4 },
    sight: { v0: vy(0.35), v1: vy(0.7), z0: D * 0.24, z1: D * 0.36 },
    door: { x0: -w * 0.36, x1: -w * 0.2, y0: -h / 2 + 0.25, y1: Math.min(-h / 2 + 2.05, h / 2 - 0.5), d: 0.05 },
    hatch: { x: P.reduce((a, q) => (q[1] > h / 2 - 1e-6 ? Math.min(a, q[0]) : a), Infinity) + 0.75, z: -D * 0.22, s: 0.7 } };
  NV_LAY.set(d, L);
  return L;
}
// A naval radar's layout (radarLayout's naval branch; ctx: the part's model context: stealth, egg): the air search radar a
// mesh reflector (ant: its middle, hw × hh, deep its curve) over a 0.15 m turntable (table), its horn feed on a boom; the
// surface radar a slotted-waveguide bar (ant, its slot row's groove) over a gearbox (gear), a feed horn behind; the
// fire-control radar a dish on a yoke at the trunnion ty (Aim's, from def.aim.pivot) on a pedestal (ped), or an egg
// radome (eggR; egg: the context's, a flag). The fields radarLayout's users read (track, ty, post, dish, feed; mast, ant) are there too.
function nvRadarLay(d, ctx) {
  let R = NV_LAY.get(d);
  if (!R) {
    const w = d.w, h = d.h, D = d.depth || w, track = d.style === 'track' || !!d.trackRadar;
    if (track) {
      const ty = -h / 2 + ((d.aim && d.aim.pivot) || 0.3) * h, dr = Math.min(w, D) * 0.42;
      R = { naval: true, track, ty, post: { x1: w / 2, r: 0.07 }, dish: { y: ty + 0.2, r: dr, deep: dr * 0.38 }, feed: ty + 0.2 + dr * 0.95,
        ped: { y0: -h / 2, x0: 0.3, x1: 0.52, hz: 0.14 }, fork: { x0: 0.18, x1: 0.26, z: Math.min(D / 2 - 0.03, dr + 0.066) }, eggR: { rx: Math.min(w / 2 - 0.04, 0.5), r: Math.min(ty + h / 2 - 0.03, D / 2 - 0.04, 0.32) } };
    } else if (d.searchRadar && d.searchRadar.air) {
      const t0 = -h / 2 + 0.15;
      R = { naval: true, track, kind: 'air', table: { y0: -h / 2, y1: t0, r: Math.min(0.35, D * 0.3) }, ant: { y: (t0 + h / 2) / 2, hw: w / 2 - 0.02, hh: (h / 2 - t0) / 2, deep: Math.min(0.3, D * 0.25) }, feed: { z: D / 2 - 0.08 } };
      R.mast = { y0: -h / 2, y1: t0, r: R.table.r };
    } else {
      const g1 = -h / 2 + 0.24, hh = 0.15;
      R = { naval: true, track, kind: 'sea', gear: { y0: -h / 2, y1: g1, hx: Math.min(0.3, w * 0.12), hz: Math.min(0.22, D * 0.36) }, ant: { y: h / 2 - 0.02 - hh, hw: w / 2 - 0.02, hh, deep: 0.1, slot: 0.1 }, horn: { z0: -D / 2 + 0.04, hx: 0.3 } };
      R.mast = { y0: -h / 2, y1: g1, r: R.gear.hx };
    }
    NV_LAY.set(d, R);
  }
  if (!ctx) return R;
  return Object.assign({}, R, { stealth: !!ctx.stealth, egg: !!ctx.egg && !ctx.stealth });
}
function nvRadarDraw(ctx, p, lw) {
  const d = p.def;
  nvLook(d, () => {
    const sp = PartPaint.ship, c = sp ? { stealth: sp.stealth, ...(sp.of ? sp.of(p) : {}) } : null, R = nvRadarLay(d, c), x = p.x, y = p.y, w = d.w, h = d.h;
    ctx.lineWidth = lw * 0.7; ctx.strokeStyle = GV_INK;
    if (R.stealth) { // a faceted dome or director head
      const b = y - h / 2, t = R.track ? y + R.ty + 0.35 : y + h / 2 - 0.02, hw = R.track ? 0.45 : w * 0.42;
      ctx.beginPath(); ctx.moveTo(x - hw, b); ctx.lineTo(x + hw, b); ctx.lineTo(x + hw * 0.7, t); ctx.lineTo(x - hw * 0.7, t); ctx.closePath(); ctx.fillStyle = gvFill(ctx, b, t, x - hw, x + hw); ctx.fill(); ctx.stroke();
      return;
    }
    if (R.track) {
      const Pd = R.ped; ctx.fillStyle = gvTone(-0.15); ctx.fillRect(x + Pd.x0, y + Pd.y0, Pd.x1 - Pd.x0, R.ty + 0.12 - Pd.y0); ctx.strokeRect(x + Pd.x0, y + Pd.y0, Pd.x1 - Pd.x0, R.ty + 0.12 - Pd.y0);
      if (R.egg) { const E = R.eggR; ctx.beginPath(); ctx.ellipse(x, y + R.ty, E.rx, E.r, 0, 0, TAU); ctx.fillStyle = NV_WHITE; ctx.fill(); ctx.stroke(); return; }
      const S = R.dish, yd = y + S.y;
      ctx.fillStyle = gvTone(-0.05); ctx.fillRect(x + R.fork.x0, y + R.ty - 0.08, Pd.x0 - R.fork.x0, 0.16); ctx.strokeRect(x + R.fork.x0, y + R.ty - 0.08, Pd.x0 - R.fork.x0, 0.16);
      ctx.fillStyle = '#4a5157'; ctx.fillRect(x - 0.12, y + R.ty - 0.06, 0.24, S.y - R.ty); // (the housing behind the dish)
      ctx.beginPath(); ctx.moveTo(x - S.r, yd + S.deep); ctx.quadraticCurveTo(x, yd - S.deep * 0.9, x + S.r, yd + S.deep); ctx.lineTo(x + S.r * 0.92, yd + S.deep * 1.1); ctx.quadraticCurveTo(x, yd - S.deep * 0.6, x - S.r * 0.92, yd + S.deep * 1.1); ctx.closePath();
      ctx.fillStyle = '#c4cbd3'; ctx.fill(); ctx.stroke();
      ctx.lineWidth = Math.max(lw * 0.6, 0.015); ctx.beginPath(); ctx.moveTo(x - S.r * 0.8, yd + S.deep); ctx.lineTo(x, y + R.feed); ctx.lineTo(x + S.r * 0.8, yd + S.deep); ctx.stroke();
      ctx.fillStyle = '#2b2f34'; ctx.fillRect(x - 0.05, y + R.feed - 0.04, 0.1, 0.08);
      return;
    }
    const A = R.ant;
    if (R.kind === 'air') { // the turntable, the mesh in its frame (dark through the bars), the feed's boom
      const T = R.table; ctx.fillStyle = gvTone(-0.2); ctx.fillRect(x - T.r, y + T.y0, T.r * 2, T.y1 - T.y0); ctx.strokeRect(x - T.r, y + T.y0, T.r * 2, T.y1 - T.y0);
      ctx.fillStyle = '#3b4146'; ctx.fillRect(x - A.hw, y + A.y - A.hh, A.hw * 2, A.hh * 2);
      ctx.strokeStyle = gvTone(0.05); ctx.lineWidth = Math.max(lw * 0.5, 0.03); ctx.beginPath();
      for (let i = 0; i <= 16; i++) { const xx = x - A.hw + (A.hw * 2 * i) / 16; ctx.moveTo(xx, y + A.y - A.hh); ctx.lineTo(xx, y + A.y + A.hh); }
      for (let j = 0; j <= 4; j++) { const yy = y + A.y - A.hh + (A.hh * 2 * j) / 4; ctx.moveTo(x - A.hw, yy); ctx.lineTo(x + A.hw, yy); }
      ctx.stroke(); ctx.lineWidth = lw * 0.8; ctx.strokeStyle = GV_INK; ctx.strokeRect(x - A.hw, y + A.y - A.hh, A.hw * 2, A.hh * 2);
      return;
    }
    const Gb = R.gear; ctx.fillStyle = gvTone(-0.2); ctx.fillRect(x - Gb.hx, y + Gb.y0, Gb.hx * 2, Gb.y1 - Gb.y0); ctx.strokeRect(x - Gb.hx, y + Gb.y0, Gb.hx * 2, Gb.y1 - Gb.y0);
    ctx.fillStyle = gvFill(ctx, y + A.y - A.hh, y + A.y + A.hh, x - A.hw, x + A.hw); ctx.fillRect(x - A.hw, y + A.y - A.hh, A.hw * 2, A.hh * 2); ctx.strokeRect(x - A.hw, y + A.y - A.hh, A.hw * 2, A.hh * 2);
    ctx.fillStyle = NV_DARK; ctx.fillRect(x - A.hw + 0.06, y + A.y - A.slot / 2, A.hw * 2 - 0.12, A.slot); // (the slot row's groove)
  });
}
// their plan views (x along, z across, the part's middle at the origin) and ends, for a plated part's texture
function nvKitPlan(ctx, p, lw) {
  const d = p.def, w = d.w, D = d.depth || w;
  if (d.style !== 'nvVls') return;
  const L = nvVlsLay(d), n = p.ammo == null ? Infinity : p.ammo;
  ctx.fillStyle = '#2e3338'; ctx.fillRect(-w / 2, -D / 2, w, D);
  L.cells.forEach((c, i) => {
    ctx.fillStyle = i < n ? gvTone(0.03) : '#0f1113'; ctx.fillRect(c.x - L.cx / 2, c.z - L.cz / 2, L.cx, L.cz);
    ctx.lineWidth = lw; ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.strokeRect(c.x - L.cx / 2, c.z - L.cz / 2, L.cx, L.cz);
    if (i < n) { ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(c.x - L.cx * 0.3, c.z - 0.03, L.cx * 0.6, 0.06); } // (each hatch's hinge line)
  });
}
function nvKitEnd(ctx, p, lw, end) {
  const d = p.def, h = d.h, D = d.depth || d.w;
  if (d.style === 'nvVls') { ctx.fillStyle = '#3a3f45'; ctx.fillRect(-D / 2, -h / 2, D, h); }
  void lw; void end;
}
// ==== ships: model context [WP16a] ====
// What a ship part's 3D model and 2D art may depend on besides its own def and paint (docs/ships/WP16.md §5): looks only,
// never saved, sent or read by the sim. The vessel's fields (shipCtx): stealth (a part with def.stealth aboard), aegis (two
// or more Vertical Launchers and no Helicopter Hangar: an area-defence ship, whose bridge wears array faces), no (her hull
// number: WP16b's shipNumber(parts, salt) once it exists, else null) and name (her design's name as her transom carries it:
// shipName). A part's own (shipPartCtx, or shipPartCtxs for a whole ship at once): nb (which of its four walls another
// part's box butts), bay (the Deckhouse nearest amidships carries the boats) and egg (the forward-most Fire-Control Radar of
// a ship that is neither aegis nor stealth wears a white egg radome). Parts3D keys a model by only the fields its style
// lists in CTX_USE (never no or name: text is drawn by per-vessel label patches).
// Kept per part object (shipCtxKeep, shipCtxOf: one table per ship, its fields worked out the first time they are asked
// for), so a split's halves, whose parts are the same objects, keep their number and context and build nothing new; 2D
// (World, PartPaint.ship) and 3D (VesselMesh) read the same table, so they agree on the number whatever the salt. The
// builder's and World's 2D draws and the hangar's design cards set PartPaint.ship (shipPaintOf) while they draw a design
// with a ship part, so the 2D art can follow the same context; a part drawn on its own (the tray, a 3D texture) sees null.
// Cost: shipCtx and shipLayout are linear, shipPartCtxs about n log n (a grid of the parts' boxes), so a 1,000-part ship
// costs a millisecond or two, and nothing at all until a model or a 2D art asks.
const SHIP_NB = { fore: 1, aft: 2, port: 4, stbd: 8 }; // (nb's bits: the part's own +x, -x, -z and +z walls)
// A design's name as a ship's transom carries it: capitals, digits, spaces and hyphens only, the first two words, at most
// 14 characters ('' when nothing is left). Text from a peer goes through here before it becomes geometry, never into HTML.
function shipName(s) {
  if (typeof s !== 'string') return '';
  const w = s.slice(0, 200).toUpperCase().replace(/[^A-Z0-9 -]+/g, ' ').trim().split(/\s+/).filter(Boolean).slice(0, 2).join(' ');
  return w.slice(0, 14).trim();
}
// The vessel's context { stealth, aegis, no, name }. salt: what sets her number apart from another of her design (WP16b's
// shipNumber: the owner's room id, or an AI ship's order of first sight; 0 solo); name: her design's name (shipName'd).
function shipCtx(parts, salt, name) {
  let stealth = false, vls = 0, hangar = false;
  for (const p of parts) {
    const d = p && p.def;
    if (!d) continue;
    if (d.stealth) stealth = true;
    if (d.ship && d.style === 'nvVls') vls++;
    if (d.hangar) hangar = true;
  }
  const no = typeof shipNumber === 'function' ? shipNumber(parts, salt || 0) : null; // (WP16b's, when it is in)
  return { stealth, aegis: vls >= 2 && !hangar, no: no == null ? null : no, name: shipName(name) || null };
}
// A part's box in part space: [x0, x1, y0, y1, z0, z1] (its side-view rectangle, turned, through its depth)
function shipBox(p) { const R = partRect(p), z = partZ(p), D = partDepth(p) / 2; return [R.l, R.r, R.b, R.t, z - D, z + D]; }
// nb's walls: whether box A's wall on axis ax (0 x, 1 y, 2 z), side s (+1, -1) is butted by one of the boxes `others` gives
// (an iterable of boxes, never A's own part's): one whose near side is within 0.3 m outside the wall and whose far side is
// past it, overlapping at least half the wall's area over the other two axes
function shipWall(A, ax, s, others) {
  const F = s > 0 ? A[ax * 2 + 1] : A[ax * 2], o0 = ax === 0 ? 1 : 0, o1 = ax === 2 ? 1 : 2, area = (A[o0 * 2 + 1] - A[o0 * 2]) * (A[o1 * 2 + 1] - A[o1 * 2]);
  if (!(area > 1e-6)) return false;
  for (const B of others) {
    const near = s > 0 ? B[ax * 2] - F : F - B[ax * 2 + 1], far = s > 0 ? B[ax * 2 + 1] - F : F - B[ax * 2];
    if (near > 0.3 || far <= 1e-6) continue;
    const ov = Math.max(0, Math.min(A[o0 * 2 + 1], B[o0 * 2 + 1]) - Math.max(A[o0 * 2], B[o0 * 2])) * Math.max(0, Math.min(A[o1 * 2 + 1], B[o1 * 2 + 1]) - Math.max(A[o1 * 2], B[o1 * 2]));
    if (ov >= 0.5 * area - 1e-9) return true;
  }
  return false;
}
// nb of a part with box A and quarter turn r (its own frame: the turn undone; a ground-update part's flip changes nothing
// in 3D, so it isn't undone), its walls tested against `others`
function shipNbOf(A, r, others) {
  const fx = [[0, 1], [1, 1], [0, -1], [1, -1]][r & 3]; // (the part's own +x runs along part space's +x, +y, -x, -y for a turn of 0..3: partPt)
  let nb = 0;
  if (shipWall(A, fx[0], fx[1], others)) nb |= SHIP_NB.fore;
  if (shipWall(A, fx[0], -fx[1], others)) nb |= SHIP_NB.aft;
  if (shipWall(A, 2, -1, others)) nb |= SHIP_NB.port;
  if (shipWall(A, 2, 1, others)) nb |= SHIP_NB.stbd;
  return nb;
}
// whether a part's box takes part in nb (as a wall's owner or as what butts one): not a hull's, nor an inner part's
const shipNbBox = (q) => q && q.def && !q.def.shull && !q.def.inner;
// the Deckhouse (style house) whose centre is nearest the middle of her hulls' length (of all her parts' without a hull;
// the first on a tie), or null
function shipBayOf(parts) {
  let x0 = Infinity, x1 = -Infinity, hull = false, best = null, bd = Infinity;
  for (const q of parts) if (q && q.def && q.def.shull) hull = true;
  for (const q of parts) if (q && q.def && (!hull || q.def.shull)) { const R = partRect(q); x0 = Math.min(x0, R.l); x1 = Math.max(x1, R.r); }
  const mid = (x0 + x1) / 2;
  for (const q of parts) if (q && q.def && q.def.ship && q.def.style === 'house') { const e = Math.abs(q.x - mid); if (e < bd - 1e-9) { bd = e; best = q; } }
  return best;
}
// the forward-most Fire-Control Radar (tradar, track; the first on a tie) of a ship that is neither aegis nor stealth (V,
// shipCtx's), or null
function shipEggOf(parts, V) {
  if (V.aegis || V.stealth) return null;
  let best = null;
  for (const q of parts) if (q && q.def && q.def.ship && q.def.shape === 'tradar' && q.def.style === 'track' && (!best || q.x > best.x + 1e-9)) best = q;
  return best;
}
// A ship part's own context, given the vessel's (vctx, shipCtx's; worked out when not given): { nb, bay, egg }. Linear in
// her parts: for every part of a ship at once, shipPartCtxs.
//   nb: 4 bits (SHIP_NB) in the part's own frame, its quarter turn undone: a wall is butted when another part's box (not a
//     hull's, nor an inner part's) reaches it from outside, within 0.3 m of it, over at least half its area. Hulls and
//     inner parts: 0.
//   bay: 1 for the Deckhouse (style house) whose centre is nearest the middle of her hulls' length (the first on a tie).
//   egg: 1 for the forward-most Fire-Control Radar (tradar, track) when she is neither aegis nor stealth.
function shipPartCtx(p, parts, vctx) {
  const d = p.def, V = vctx || shipCtx(parts), out = { nb: 0, bay: 0, egg: 0 };
  if (!d || !d.ship) return out;
  if (shipNbBox(p)) {
    const others = [];
    for (const q of parts) if (q !== p && shipNbBox(q)) others.push(shipBox(q));
    out.nb = shipNbOf(shipBox(p), p.rot || 0, others);
  }
  if (d.style === 'house') out.bay = shipBayOf(parts) === p ? 1 : 0;
  if (d.shape === 'tradar' && d.style === 'track') out.egg = shipEggOf(parts, V) === p ? 1 : 0;
  return out;
}
// Every ship part's own context at once (a Map part -> { nb, bay, egg }, the very values shipPartCtx gives), in about
// n log n: bay and egg once, and each wall against only the boxes near it (a grid of 4 m cells over x and z).
function shipPartCtxs(parts, vctx) {
  const V = vctx || shipCtx(parts), out = new Map(), bay = shipBayOf(parts), egg = shipEggOf(parts, V), C = 4;
  const boxes = [], who = [], grid = new Map(), cell = (v) => Math.floor(v / C);
  for (const q of parts) if (shipNbBox(q)) {
    const B = shipBox(q), i = boxes.length;
    boxes.push(B); who.push(q);
    for (let ix = cell(B[0]); ix <= cell(B[1]); ix++) for (let iz = cell(B[4]); iz <= cell(B[5]); iz++) { const k = ix * 1048576 + iz; let L = grid.get(k); if (!L) grid.set(k, (L = [])); L.push(i); }
  }
  const seen = new Int32Array(boxes.length).fill(-1), near = [];
  for (let i = 0; i < who.length; i++) {
    const p = who[i];
    if (!p.def.ship) continue;
    const A = boxes[i];
    near.length = 0;
    // (a box that can butt any wall of A overlaps A's x and z ranges widened by 0.3 m)
    for (let ix = cell(A[0] - 0.3); ix <= cell(A[1] + 0.3); ix++) for (let iz = cell(A[4] - 0.3); iz <= cell(A[5] + 0.3); iz++) {
      const L = grid.get(ix * 1048576 + iz);
      if (L) for (const j of L) if (j !== i && seen[j] !== i) { seen[j] = i; near.push(boxes[j]); }
    }
    out.set(p, { nb: shipNbOf(A, p.rot || 0, near), bay: 0, egg: 0 });
  }
  for (const p of parts) if (p && p.def && p.def.ship) {
    let o = out.get(p);
    if (!o) out.set(p, (o = { nb: 0, bay: 0, egg: 0 }));
    if (p.def.style === 'house') o.bay = bay === p ? 1 : 0;
    if (p.def.shape === 'tradar' && p.def.style === 'track') o.egg = egg === p ? 1 : 0;
  }
  return out;
}
// The kept contexts: each ship part object -> its ship's table { parts, salt, name, V, own, out } (V the vessel's fields,
// own every part's, each worked out the first time a part's context is asked for; out the frozen contexts handed out).
// shipCtxKeep(parts, salt, name, fresh) gives every ship part among parts that has no table yet (fresh: every one, as the
// hangar does on every edit) a new table of these parts; it returns that table (null when none was needed). shipCtxOf(p):
// p's context, frozen ({ stealth, aegis, no, name, nb, bay, egg }), or null for a part never kept. A vessel made by a split
// keeps her parts' tables (the whole ship's: the number and the context she had); in flight the first to see a ship (3D's
// VesselMesh, else World's 2D) decides her salt and name.
const SHIP_CTX = new WeakMap();
function shipCtxKeep(parts, salt, name, fresh) {
  let T = null;
  for (const p of parts) {
    if (!p || !p.def || !p.def.ship || (!fresh && SHIP_CTX.has(p))) continue;
    if (!T) T = { parts: parts.filter((q) => q && q.def), salt: salt || 0, name: typeof name === 'string' ? name : '', V: null, own: null, out: new Map() };
    SHIP_CTX.set(p, T);
  }
  return T;
}
// a table's vessel fields (worked out once)
function shipCtxV(T) { if (!T.V) T.V = shipCtx(T.parts, T.salt, T.name); return T.V; }
function shipCtxOf(p) {
  const T = p && SHIP_CTX.get(p);
  if (!T) return null;
  let c = T.out.get(p);
  if (!c) {
    const V = shipCtxV(T);
    if (!T.own) T.own = shipPartCtxs(T.parts, V);
    c = Object.freeze({ ...V, ...(T.own.get(p) || { nb: 0, bay: 0, egg: 0 }) });
    T.out.set(p, c);
  }
  return c;
}
// Whether a design's layout differs from the one o[key] last saw, keeping the new one there (a flat array; none yet counts
// as a change): each part object in order, its def, place, turn, depth, flip and paint. Exact, so a mirrored pair spread
// apart in depth (one part +z, its mirror -z) or two parts trading places still counts, where a sum of them would stay
// put; nothing allocated while the layout is as it was. VesselMesh.dress's (the dressing hooks, the hangar's contexts) and
// shipPaintOf's.
const SHIP_LAY = 8; // (entries per part)
function shipLayout(o, key, parts) {
  const L = o[key], n = parts.length * SHIP_LAY;
  let same = Array.isArray(L) && L.length === n;
  for (let i = 0, j = 0; same && i < parts.length; i++, j += SHIP_LAY) {
    const p = parts[i], d = p && p.def;
    same = L[j] === p && L[j + 1] === d && (!d || (L[j + 2] === p.x && L[j + 3] === p.y && L[j + 4] === (p.rot || 0) && L[j + 5] === partZ(p) && L[j + 6] === !!p.flip && L[j + 7] === (p.skin || '')));
  }
  if (same) return false;
  const A = Array.isArray(L) ? L : (o[key] = []);
  A.length = n;
  for (let i = 0, j = 0; i < parts.length; i++, j += SHIP_LAY) {
    const p = parts[i], d = p && p.def;
    A[j] = p; A[j + 1] = d;
    if (d) { A[j + 2] = p.x; A[j + 3] = p.y; A[j + 4] = p.rot || 0; A[j + 5] = partZ(p); A[j + 6] = !!p.flip; A[j + 7] = p.skin || ''; } else A.fill(null, j + 2, j + SHIP_LAY);
  }
  return true;
}
// PartPaint.ship for a 2D draw of a whole design: the vessel's context (her number, stealth, aegis), her name, her parts and
// of(p) (a part's own { nb, bay, egg }); null for a design with no ship part. name: the design's (the builder's
// Builder.name, World's v.name, a card's d.name: shipName'd into .name, as her transom carries it in 3D; else the kept
// table's); salt: her number's (World: v.shipSalt, set by whoever salts her (WP16a's a2); 0 solo, the builder, a card).
// fresh (the builder, a card: a design being edited or drawn from its rows): the context worked out afresh whenever the
// layout changes; else (World: a vessel in flight) the kept one (shipCtxKeep: the table 3D's VesselMesh made if it saw her
// first), so 2D and 3D agree and nothing changes as she loses parts. Cached per parts array, until its layout (shipLayout),
// the name or the salt changes.
const SHIP_PAINT = new WeakMap();
function shipPaintOf(parts, name, salt, fresh) {
  if (!Array.isArray(parts) || !parts.some((p) => p && p.def && p.def.ship)) return null;
  const nm = typeof name === 'string' ? name : '', sl = salt || 0;
  let c = SHIP_PAINT.get(parts);
  if (!c) SHIP_PAINT.set(parts, (c = { lay: null, name: null, salt: null, fresh: null, val: null }));
  if (!shipLayout(c, 'lay', parts) && c.name === nm && c.salt === sl && c.fresh === !!fresh && c.val) return c.val;
  c.name = nm; c.salt = sl; c.fresh = !!fresh;
  const T0 = shipCtxKeep(parts, sl, nm, !!fresh), first = parts.find((p) => p && p.def && p.def.ship), T = T0 || SHIP_CTX.get(first), V = shipCtxV(T);
  c.val = { ...V, name: shipName(nm) || V.name, parts, of: (p) => { const o = shipCtxOf(p); return o ? { nb: o.nb, bay: o.bay, egg: o.egg } : { nb: 0, bay: 0, egg: 0 }; } };
  return c.val;
}
