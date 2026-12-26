// Load the game's plain scripts into a Node VM context, headless: no DOM, no WebGL. The scripts are read from the
// repo (or from ROOT, to test another checkout) and run as they would in the page, so their globals land on the
// context. Pieces that need the page (effects, sound, settings) are stubbed.
//
//   const G = require('./lib/game.js');
//   const ctx = G.load({ combat: true });   // ctx.PARTS, ctx.Vessel, ctx.TEMPLATES, ctx.Combat, ...
//   const R = (code) => G.run(ctx, code);   // run code inside the game's scope
const vm = require('vm'), fs = require('fs'), path = require('path');
const ROOT = path.resolve(process.env.ROOT || path.join(__dirname, '..', '..'));
const src = (root, f) => fs.readFileSync(path.join(root, 'js', f), 'utf8');

// opts: root, earth (the real Earth map, default true), combat (combat.js with its internals on Combat._t, then
// radar.js and death.js when present), flight (world.js and flight.js), mp (mp.js with Net/UI/Flight stubs), ground
// (gmode.js and groundai.js, which combat, flight and mp also bring), props (every map's props built: Props.buildAll),
// drone (false: no drone.js, as before the big update's drones), ship (false: no ship.js, as before the ships update),
// carrier (false: no carrier.js, as before the carriers update), classic (false: the stock planes as the game has them;
// by default the old stock planes of test/lib/classic.js under their names, the rebuilt ones in TEMPLATES_NEW)
function load(opts = {}) {
  const root = opts.root || ROOT;
  const ctx = { console, Math: Object.create(Math), performance: { now: () => 0 } };
  vm.createContext(ctx);
  const run = (code, name) => vm.runInContext(code, ctx, { filename: name });
  run(src(root, 'util.js').replace(/const \$ =[\s\S]*$/, ''), 'util.js'); // the DOM helpers at its end need a page
  run(src(root, 'space.js'), 'space.js');
  run(src(root, 'terrain.js') + '\nthis.Terrain = Terrain;', 'terrain.js');
  if (opts.earth !== false) {
    ctx.__earth = require('./earth.js').layers();
    run('Terrain.setEarthData(__earth); delete this.__earth;');
  }
  if (fs.existsSync(path.join(root, 'js', 'props.js'))) run(src(root, 'props.js'), 'props.js'); // (the ground update's props: built when first asked)
  run(src(root, 'parts.js'), 'parts.js');
  run(src(root, 'vessel.js'), 'vessel.js');
  // the ground update's systems (each only if present, so ROOT can point at a checkout from before it)
  const has = (f) => fs.existsSync(path.join(root, 'js', f));
  for (const f of ['gear.js', 'aim.js', 'armour.js', 'drone.js']) if (has(f) && !(f === 'drone.js' && opts.drone === false)) run(src(root, f), f); // (the big update's drones: drone.js after armour.js; drone: false leaves it out, for old play's proof)
  if (has('ship.js') && opts.ship !== false) run(src(root, 'ship.js'), 'ship.js'); // (the ships update: ship.js after drone.js, as the page has it; ship: false leaves it out, for old play's proof)
  if (has('carrier.js') && opts.ship !== false && opts.carrier !== false) run(src(root, 'carrier.js') + '\nthis.CARRIER = CARRIER; this.Carrier = Carrier;', 'carrier.js'); // (the carriers update: carrier.js after ship.js; carrier: false leaves it out, for old play's proof)
  if (opts.flight && opts.mp) throw new Error('load(): flight and mp stub each other out; load them in separate contexts');
  run('var Sound = new Proxy({}, { get: () => () => {} });');
  if (opts.flight) { // world.js brings the real Settings and FX
    run('var navigator = {}; var innerWidth = 800, innerHeight = 600;');
    run(src(root, 'world.js') + '\nthis.Settings = Settings; this.FX = FX; this.World = World;', 'world.js');
    if (has('controls.js')) run(src(root, 'controls.js') + '\nthis.Keys = Keys; this.Controls = Controls;', 'controls.js'); // (the key bindings: flight.js's hints and help read them)
  } else {
    run(`var Settings = { get: (k) => ({ targets: 'hostile', high: false })[k] };
      var FX = { add() {}, explosion() {}, sparks() {}, puff() {}, splash() {}, clear() {}, list: [],
        death() {}, flame() {}, smoke() {}, trail() {}, seed() {}, rnd() { return 0.5; }, q() { return 1; }, nq(n) { return n; }, dir() { return { x: 0, y: 0, z: 1 }; } };`);
  }
  if (opts.combat) {
    // expose the internals the tests poke at on Combat._t
    let cs = src(root, 'combat.js');
    const ret = '  return {\n    S, step,';
    if (!cs.includes(ret)) throw new Error("combat.js: its final 'return { S, step, ...' moved; update test/lib/game.js");
    const names = ['boxesOf', 'hitVessel', 'muzzle', 'explode', 'destroyPart', 'fireGun', 'fireRocket', 'launchMissile', 'dropBomb',
      'systems', 'playerFrame', 'spawnFighter', 'flyFighter', 'turretFire', 'release', 'nextStore', 'nextSide',
      'chaff', 'dispenser', 'autoCM', 'cmFX', 'decoyed', 'chaffBreaks', 'siteSees', 'clearLine', 'makeTarget', 'shipSamFire', 'samFire', 'at', 'rangeOf',
      'rwrOf', 'hostileMissile', 'lockers', 'rwrAdvice', 'turretStep', 'airframe',
      'candidates', 'refPos', 'guide', 'guideAir', 'moveShot', 'netShot', 'netFlares', 'countermeasures', 'segPoint', 'damage', 'aiDown', 'targetCentre']
      .filter((n) => new RegExp(`function ${n}\\b|const ${n} =`).test(cs));
    cs = cs.replace(ret, `  return {\n    _t: { ${names.join(', ')} }, S, step,`);
    run(cs + '\nthis.Combat = Combat;', 'combat.js');
    // the big update's radar and damage model, right after combat.js (each only if present, so ROOT can point at a
    // checkout from before it; mp-only contexts load neither)
    if (has('radar.js')) run(src(root, 'radar.js') + '\nthis.Radar = Radar;', 'radar.js');
    if (has('death.js')) run(src(root, 'death.js') + '\nthis.Death = Death;', 'death.js');
  }
  // (combat.js, flight.js and mp.js call these, behind gates every old design keeps shut)
  const gm = opts.combat || opts.mp || opts.ground || opts.flight;
  if (gm && has('gmode.js')) run(src(root, 'gmode.js'), 'gmode.js');
  if (gm && has('groundai.js')) run(src(root, 'groundai.js'), 'groundai.js');
  const b = src(root, 'builder.js');
  run(b.match(/const TEMPLATES = \{[\s\S]*?\n\};/)[0] + '\nthis.TEMPLATES = TEMPLATES;', 'builder.js (TEMPLATES)');
  // (PR #62) the stock planes before they were rebuilt on their own parts, under their own names (test/lib/classic.js),
  // the rebuilt ones in TEMPLATES_NEW; classic: false keeps TEMPLATES as the game has them
  if (opts.classic === false) run('this.TEMPLATES_NEW = TEMPLATES;');
  else {
    run(fs.readFileSync(path.join(__dirname, 'classic.js'), 'utf8').replace(/\nif \(typeof module[^\n]*\n?$/, '') + '\nthis.CLASSIC = CLASSIC;', 'test/lib/classic.js');
    run('this.TEMPLATES_NEW = Object.assign({}, TEMPLATES); for (const k in CLASSIC) if (TEMPLATES[k]) TEMPLATES[k] = CLASSIC[k];');
  }
  const tr = b.match(/function templateRows\(t\) \{[\s\S]*?\n\}/);
  if (tr) run(tr[0], 'builder.js (templateRows)');
  const sc = b.match(/const SHIP_CLASSES = [^\n]*\nfunction shipClass\(t\) \{[\s\S]*?\n\}/); // (the hangar's ship classes, the ships update)
  if (sc) run(sc[0] + '\nthis.shipClass = shipClass;', 'builder.js (shipClass)');
  if (!opts.combat) run(src(root, 'combat.js').match(/const RAIDER = \[[\s\S]*?\]\];/)[0] + '\nthis.RAIDER = RAIDER;', 'combat.js (RAIDER)');
  else run('this.RAIDER = RAIDER;');
  if (opts.flight) run(src(root, 'flight.js') + '\nthis.Flight = Flight;', 'flight.js');
  if (opts.mp) {
    if (has('career.js')) run(src(root, 'career.js').match(/function money[^\n]*/)[0], 'career.js (money)'); // (money is util.js's since career mode went; a checkout from before had it here)
    run(`var Net = { names: new Map(), isHost: false, me: 1, send(m, to) { (this.out = this.out || []).push([m, to]); } };
      var UI = { toast(t, k) { (this.toasts = this.toasts || []).push(t); } };
      var Flight = { running: false, mp: null, vessels: [] };
      var Builder = {};`);
    run(src(root, 'mp.js') + '\nthis.MP = MP;', 'mp.js');
  }
  // props: every map's props built at once (as the game has them by the time anything flies there): the old baselines'
  // suites load with them in, so a baseline unchanged proves the props change nothing where none stands near
  if (opts.props) run('Props.buildAll();');
  // top-level const/let/class bindings aren't properties of the context: copy the common ones over
  for (const k of ['PARTS', 'SKINS', 'EARTH', 'MOON', 'BODIES', 'Vessel', 'VEHICLE_KINDS', 'PILOT', 'PART_Z_MAX', 'Terrain',
    'SHELLS', 'SHELL_TYPES', 'GROUND_KINDS', 'GROUND_STOCK', 'NO_GEAR', 'Gear', 'Aim', 'Armour', 'GroundMode', 'GroundAI', 'Props',
    'AIR_KINDS', 'Death', 'DEATH', 'FIRE', 'Radar', 'Drone', 'DRONE', 'DRONE_LEGACY', 'Ship', 'SHIP', 'SEA_KINDS', 'isSea', 'shullOf'])
    run(`if (typeof ${k} !== 'undefined') this.${k} = ${k};`);
  return ctx;
}
const run = (ctx, code) => vm.runInContext(code, ctx);

// A craft as Flight.start builds one from a design: rows are design rows ({type, x, y, rot, flip, z, att, skin},
// att an index) or template rows ([type, x, y, rot, extra]). Only the part tree holding the control part flies.
// The craft sits on its kind's launch site unless `at` is 'air' (3 km over the sea, level, still).
function craft(ctx, rows, kind = 'plane', at = 'site') {
  ctx.__rows = rows; ctx.__kind = kind; ctx.__at = at;
  return run(ctx, `(() => {
    const rows = __rows.map((r) => Array.isArray(r) ? { type: r[0], x: r[1], y: r[2], rot: r[3] || 0, flip: r[1] < 0, ...(r[4] || {}) } : r);
    const parts = partsFromDesign(rows), adjAll = buildAdjacency(parts), ctrl = findControlPart(parts), keep = componentOf(ctrl.id, adjAll);
    const ps = parts.filter((p) => keep.has(p.id));
    for (const p of ps) if (p.att != null && !keep.has(p.att)) p.att = null;
    const adj = new Map(); for (const p of ps) adj.set(p.id, new Set([...adjAll.get(p.id)].filter((id) => keep.has(id))));
    const v = new Vessel(ps, adj, EARTH); v.kind = __kind; v.stages = computeStages(ps, adj, ctrl.id); v.rebuildGroups();
    v.of = parts.length;
    if (__at === 'air') { v.x = EARTH.radius + 3000; v.y = 0; v.z = 0; v.vx = v.vy = v.vz = 0; v.q = { w: 1, x: 0, y: 0, z: 0 }; }
    else { const K = VEHICLE_KINDS[v.kind]; v.placeOnSurface(EARTH, siteAngle(EARTH, EARTH.sites[K.site].east), K.launchRot); }
    return v;
  })()`);
}
// a template's rows exactly as the builder loads it (templateRows), or the raw rows for old checkouts
const templateRows = (ctx, key) => (ctx.templateRows ? ctx.templateRows(ctx.TEMPLATES[key]) : ctx.TEMPLATES[key].parts);

// the stand-in for Flight a vessel's physics step reports to
function sim() {
  return { time: 0, target: null, toasts: [], broken: [], vessels: [], camAbs: { x: 0, y: 0, z: 0 },
    toast(t) { this.toasts.push(t); },
    ripParts(v, parts) {
      this.broken.push('rip:' + parts.map((p) => p.type).join(',') + '@' + (v.gForce || 0).toFixed(1) + 'g'); // (a piece never stepped, the air rule's falling half: no g yet)
      for (const p of parts) { for (const n of v.adj.get(p.id) || []) v.adj.get(n) && v.adj.get(n).delete(p.id); v.adj.get(p.id).clear(); }
      v.splitComponents(); v.rebuildGroups();
    },
    breakParts(v, parts, cause) {
      this.broken.push(cause + ':' + parts.map((p) => p.type).join(','));
      for (const p of parts) { v.parts = v.parts.filter((q) => q !== p); for (const n of v.adj.get(p.id) || []) v.adj.get(n) && v.adj.get(n).delete(p.id); v.adj.delete(p.id); }
      if (!v.parts.length) { v.dead = true; return; }
      v.splitComponents(); v.rebuildGroups();
    } };
}
// light the next stage's engines
function stage(v) { for (const id of v.stages[v.stageIdx] || []) { const p = v.byId.get(id); if (p && p.def.thrust) p.active = true; } v.stageIdx++; }

// A check list: t(name, cond, extra) prints ok/FAIL; done() prints the tally and sets the exit code.
function checks(title) {
  let fails = 0, n = 0;
  if (title) console.log('# ' + title);
  const t = (name, cond, extra) => {
    n++; if (!cond) fails++;
    console.log((cond ? 'ok   ' : 'FAIL ') + name + (extra !== undefined ? '   ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)) : ''));
  };
  t.done = () => { console.log(fails ? `${fails} of ${n} FAILED` : `all ${n} passed`); if (fails) process.exitCode = 1; return fails; };
  return t;
}
// (PR #62) the stock planes as the game has them, rebuilt on their own parts, for the baseline suites: [key + '@62', template]
// for each stock plane test/lib/classic.js keeps under its old name (none on a checkout from before PR #62, or with classic: false)
const rebuilt = (ctx) => (ctx.CLASSIC && ctx.TEMPLATES_NEW ? Object.keys(ctx.CLASSIC).filter((k) => ctx.TEMPLATES_NEW[k] && ctx.TEMPLATES_NEW[k] !== ctx.CLASSIC[k]).map((k) => [k + '@62', ctx.TEMPLATES_NEW[k]]) : []);
module.exports = { ROOT, load, run, craft, templateRows, sim, stage, checks, rebuilt };
