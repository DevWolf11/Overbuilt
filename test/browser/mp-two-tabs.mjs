// Multiplayer across two tabs of one browser (BroadcastChannel, the "This device" transport): A hosts a sandbox and
// flies a Jumbo with its fan pods moved out to z 9, a stealth-grey wing and a single jet hung on the wing; B joins
// in a Skylark. B's ghost of A must match A's craft exactly. Then: the host drops a relayed message over 256 KB, and
// a forged spawn from B is rebuilt clean on A without breaking anything. Then the part limit: on, B's 1,009-part craft
// can't fly; the host turns it off and sees it. Then the props: a tree knocked over on B's
// screen falls on A's; a third tab joining later gets the room's set; a player's forged "fallen" goes nowhere. Then the
// big update's deaths on the other screen: B's plane, its pilot knocked out 1 km up, falls on A's screen as A's own hulk
// and crashes there once, leaving a crash site; B's wing loses a half, which A sees go; B's Dune Buggy knocked out in the
// sandbox stays on A's screen as a wreck. Then drones (the big update): B's TK-34 with a Drone Rack launches its drone;
// A's ghost of it is B's drone exactly, a motor torn off it leaves the tank's ghost whole, and docked it goes. Then radar: A's FS-16 locks B's 8 km ahead and B's warning receiver warns;
// A's radar off stops the warning and its search strobe on B's screen, on again brings the strobe back.
// Then carriers (C5): A's Nimits and B's Arley start 450 m abreast; A's CAP puts two AI jets up as her extras, which B sees
// launch and climb out where A flies them; A's own plane off her deck is seen too.
//   node test/browser/mp-two-tabs.mjs        (screenshot in test/.cache/shots/)
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, launch, serve, watch, openGame, checks } from '../lib/browser.mjs';
const SHOTS = path.join(ROOT, 'test', '.cache', 'shots') + path.sep;
fs.mkdirSync(SHOTS, { recursive: true });
const srv = await serve(), b = await launch();
const ctx = await b.newContext({ viewport: { width: 900, height: 560 } });
const errs = [];
const mk = async (tag) => { const p = await ctx.newPage(); watch(p, errs, tag + ' '); return p; };
const ok = checks('multiplayer: two tabs');
const T0 = Date.now();
const log = (...a) => console.log(((Date.now() - T0) / 1000).toFixed(1).padStart(6), ...a);
const A = await mk('A');
await openGame(A, srv.url);
const B = await mk('B');
await B.goto(srv.url + 'index.html');
await B.waitForTimeout(300);
for (const p of [A, B]) await p.evaluate(() => { Render3D.skipDraw = true; });
log('NET_VERSION', await A.evaluate(() => NET_VERSION));
await A.click('#home-mp');
await A.fill('#mp-name', 'Alice'); await A.dispatchEvent('#mp-name', 'change');
await A.click('[data-tr="local"]');
await A.click('#mp-create-sandbox');
await A.waitForFunction(() => MP.live && Net.code, null, { timeout: 10000 });
const code = await A.evaluate(() => Net.code);
await B.click('#home-mp');
await B.fill('#mp-name', 'Bob'); await B.dispatchEvent('#mp-name', 'change');
await B.click('[data-tr="local"]');
await B.fill('#mp-join-code', code);
await B.click('#mp-join');
await B.waitForFunction(() => MP.live && MP.me, null, { timeout: 10000 });
await A.waitForFunction(() => MP.state.players.length === 2);
log('room', code, 'joined as', await B.evaluate(() => Net.me));

// A: a Jumbo, fan pods out at z 9, the wing in stealth grey, and a single jet on the wing at z -3.5 attached to it
const setup = await A.evaluate(() => {
  Builder.loadTemplate('jumbo');
  const pods = Builder.parts.find((p) => p.type === 'fanPods'), wing = Builder.parts.find((p) => p.type === 'wingL');
  pods.z = 9; wing.skin = 'stealth';
  const jet = makePart('jet', 1.5, 11.6, { z: -3.5, att: wing.id, skin: 'stealth' });
  Builder.parts.push(jet);
  Builder.changed();
  const s = Builder.serialize();
  return { attached: Builder.parts.filter((p) => Builder.attached.has(p.id)).length, of: Builder.parts.length, rows: s.parts.filter((q) => q.z != null || q.skin || q.att != null) };
});
log('A design', JSON.stringify(setup));
await A.evaluate(() => App.launch());
await B.evaluate(() => { Builder.loadTemplate('skylark'); App.launch(); });
await A.waitForFunction(() => Flight.running && Flight.mp, null, { timeout: 60000 });
await B.waitForFunction(() => Flight.running && Flight.mp, null, { timeout: 60000 });
await B.waitForFunction(() => Flight.vessels.some((v) => v.remote), null, { timeout: 20000 });
await B.waitForTimeout(1500);
const own = await A.evaluate(() => {
  const v = Flight.active;
  return { parts: v.parts.map((p) => [p.id, p.type, partZ(p), p.skin, p.att]), com: v.com, reach: v.reach, mass: v.mass,
    spawnRow: MP.spawnMsg.parts.filter((r) => r[1] === 'fanPods' || r[1] === 'wingL' || r[1] === 'jet') };
});
const gh = await B.evaluate(() => {
  const g = Flight.vessels.find((v) => v.remote);
  const P = MP.peers.get(g.remote);
  return { name: g.name, kind: g.kind, parts: g.parts.map((p) => [p.id, p.type, partZ(p), p.skin, p.att]), com: g.com, reach: g.reach, mass: g.mass,
    design: Object.keys(P.design).join(), rowLen: [...new Set(P.design.parts.map((r) => r.length))],
    pods: g.parts.filter((p) => p.type === 'fanPods').map((p) => ({ z: p.z, partZ: partZ(p), zs: partZs(p), boxes: partBoxes(p).map((b) => b.map((x) => +x.toFixed(3))) })),
    wing: g.parts.filter((p) => p.type === 'wingL').map((p) => ({ skin: p.skin, skinOf: skinOf(p) })),
    adj: [...g.adj].map(([k, s]) => k + ':' + [...s].sort((a, b) => a - b).join(',')).sort().join(';') };
});
const ownAdj = await A.evaluate(() => [...Flight.active.adj].map(([k, s]) => k + ':' + [...s].sort((a, b) => a - b).join(',')).sort().join(';'));
log('A spawn rows (pods, wing, jet):', JSON.stringify(own.spawnRow));
log('B ghost', gh.name, gh.kind, 'design keys', gh.design, 'row lengths', JSON.stringify(gh.rowLen));
log('B ghost pods', JSON.stringify(gh.pods));
log('B ghost wing', JSON.stringify(gh.wing));
log('B ghost jet', JSON.stringify(gh.parts.filter((p) => p[1] === 'jet')));
const same = JSON.stringify(own.parts) === JSON.stringify(gh.parts);
log('ghost parts (id,type,z,skin,att) equal owner:', same, '| adjacency equal:', ownAdj === gh.adj, '| mass', own.mass, gh.mass);
log('com A', JSON.stringify(own.com), 'ghost com', JSON.stringify(gh.com));
const pass = same && ownAdj === gh.adj && gh.pods.length === 1 && gh.pods[0].partZ === 9 && gh.wing[0].skin === 'stealth';
ok('the ghost on B has the owner\'s parts (id, type, depth, paint, att) and joints', same && ownAdj === gh.adj);
ok('pods at z 9 and the stealth wing reach the ghost', pass);
ok('the ghost\'s centre of mass matches the owner\'s, across too (snapshots carry it to 4 decimals)', ['x', 'y', 'z'].every((k) => Math.abs(own.com[k] - gh.com[k]) < 1e-3) && Math.abs(gh.com.z) > 0.1, [own.com, gh.com]);

// draw a few seconds on B with the ghost in view (the skinned and moved meshes get built)
await B.evaluate(() => { Render3D.skipDraw = false; const g = Flight.vessels.find((v) => v.remote); Flight.spectate = g; });
await B.waitForTimeout(4000);
const meshes = await B.evaluate(() => { const g = Flight.vessels.find((v) => v.remote); Flight.spectate = null; return g ? g.parts.length : 0; });
await B.screenshot({ path: SHOTS + 'mp-ghost-B.png' });
await B.evaluate(() => { Render3D.skipDraw = true; });
log('B drew the ghost for 4 s, parts', meshes);

// the host drops relayed messages over 256 KB (sent from the client B to everyone)
await A.evaluate(() => { window.zz = 0; Net.on('zz', () => window.zz++); });
await B.evaluate(() => { Net.send({ t: 'zz', pad: 'x'.repeat(300 * 1024) }); Net.send({ t: 'zz', pad: 'x'.repeat(1024) }); });
await A.waitForTimeout(800);
const zz = await A.evaluate(() => window.zz);
log('host got', zz, 'of 2 zz messages (300 KB one dropped)');
ok('the host drops a client message over 256 KB and relays the small one', zz === 1);

// a forged spawn from B: junk rows, bad skin and z, an att loop; A must rebuild clean rows and not throw
await B.evaluate(() => Net.send({ t: 'spawn', kind: 'constructor', parts: [[5, 'cockpitAir', 0, 0, 0, 0, NaN, 6, 'constructor'], [6, 'fuselageW', 0, -4.6, 0, 0, 1e9, 5, '__proto__'], [6, 'gun', 0, 0], [7, '__proto__', 0, 0], [8, 'fanPods', 1.8, -4, 0, 0, -1e9, 99, 'stealth']] }));
await A.waitForTimeout(1500);
const forged = await A.evaluate(() => { const P = MP.peers.get(2); return { rows: P && P.design ? P.design.parts : null, kind: P && P.design && P.design.kind, ghost: !!(P && P.ghost), running: Flight.running }; });
log('A after forged spawn from B:', JSON.stringify(forged));
ok('a forged spawn is rebuilt clean (known types, unique ids, z and paint cleaned, kind plane) and A keeps flying', forged.running && forged.kind === 'plane' && Array.isArray(forged.rows) &&
  forged.rows.every((r) => r.length === 9 && r[1] !== '__proto__' && Number.isFinite(r[6]) && Math.abs(r[6]) <= 20 && (r[8] === 0 || r[8] === 'stealth')) && new Set(forged.rows.map((r) => r[0])).size === forged.rows.length);
await A.evaluate(() => { Render3D.skipDraw = false; Flight.spectate = Flight.vessels.find((v) => v.remote) || null; });
await A.waitForTimeout(2500);
await A.evaluate(() => { Render3D.skipDraw = true; Flight.spectate = null; });

// the part limit, a room setting: with it on (as every room starts), B's 1,009-part craft can't fly, and says who can
// turn the limit off; the host turns it off; B flies it, and the host sees all of it
const big = () => {
  Builder.loadTemplate('skylark');
  const c = Builder.parts[0];
  for (let i = 0; i < 1000; i++) Builder.parts.push(makePart('gun', c.x, c.y, { att: c.id, z: ((i % 20) - 10) * 0.05 }));
  Builder.changed(); UI._seen = []; const t0 = UI.toast; UI.toast = (x, k) => { UI._seen.push(x); t0.call(UI, x, k); };
  const flew = Flight.time; MP.launch(); UI.toast = t0;
  return { parts: Builder.parts.length, toasts: UI._seen, cap: MP.state.settings.cap, spawned: MP.spawnMsg ? MP.spawnMsg.parts.length : 0 };
};
const capOn = await B.evaluate(big);
log('B, part limit on:', JSON.stringify(capOn));
ok('the part limit on: B\'s 1,009-part craft doesn\'t fly, and the toast says the host can turn the limit off', capOn.spawned < 600 && capOn.parts > 1000 && capOn.toasts.some((x) => x.includes(String(capOn.parts)) && /host can turn the part limit off/.test(x)), capOn); // (a stock Skylark and 1,000 guns: 1,009 parts with the old Skylark, 1,010 with PR #62's)
await A.evaluate(() => MP.setSetting('cap', false));
await B.waitForFunction(() => MP.state.settings.cap === false, null, { timeout: 10000 });
const capOff = await B.evaluate(big);
log('B, part limit off:', JSON.stringify(capOff));
await B.waitForFunction(() => Flight.running && Flight.active && Flight.active.parts.length > 1000 && MP.spawnMsg && MP.spawnMsg.parts.length > 1000, null, { timeout: 120000 });
capOff.spawned = await B.evaluate(() => MP.spawnMsg.parts.length);
const seen = await A.waitForFunction(() => { const g = Flight.vessels.find((v) => v.remote === 2); return g && g.parts.length > 1000 ? g.parts.length : false; }, null, { timeout: 120000 }).then((h) => h.jsonValue()).catch(() => 0);
log('A sees B\'s ghost with', seen, 'parts');
ok('the host turns the limit off: B flies it, and the host sees all 1,009 parts', capOff.parts > 1000 && capOff.spawned === capOff.parts && seen === capOff.parts, { parts: capOff.parts, spawned: capOff.spawned, seen });
await A.evaluate(() => MP.setSetting('cap', true));
await B.waitForFunction(() => MP.state.settings.cap === true, null, { timeout: 10000 });

// the props: a tree knocked over on B's screen falls on A's (the host's) the same way; a third tab joining later gets
// the room's set; a player's forged "fallen" goes nowhere (host-only)
const mapIn = () => typeof Terrain !== 'undefined' && Terrain.earthMap && Terrain.earthMap.state === 'ready';
await A.waitForFunction(mapIn, null, { timeout: 180000 }); await B.waitForFunction(mapIn, null, { timeout: 180000 });
const built = () => Props.areas().some((m) => m.id === 'isle') && Props.areas().some((m) => m.id === 'runway');
await A.waitForFunction(built, null, { timeout: 180000 }); await B.waitForFunction(built, null, { timeout: 180000 });
const knock = await B.evaluate(() => {
  const m = Props.areas().find((q) => q.id === 'isle'), n = m.props.findIndex((p) => (p.k === Props.K.conifer || p.k === Props.K.broadleaf) && !p.down), p = m.props[n];
  const ps = partsFromDesign(templateRows(TEMPLATES.buggy)), v = new Vessel(ps, buildAdjacency(ps), EARTH); v.kind = 'car'; v.rebuildGroups();
  v.placeOnSurface(EARTH, siteAngle(EARTH, p.e - 1.6), 0, p.z, 0); const a = v.axis(1, 0, 0); v.vx = a.x * 8; v.vy = a.y * 8; v.vz = a.z * 8;
  Props.crushStep({ time: Flight.time + 1, vessels: [v] });
  return { n, down: !!p.down, fe: p.fe, fz: p.fz, queued: Props.queued, sig: m.sig };
});
const onA = await A.waitForFunction((n) => { const p = Props.areas().find((q) => q.id === 'isle').props[n]; return p.down ? { fe: p.fe, fz: p.fz, sig: Props.areas().find((q) => q.id === 'isle').sig } : false; }, knock.n, { timeout: 15000 }).then((h) => h.jsonValue()).catch(() => null);
log('B knocked over isle prop', knock.n, JSON.stringify(knock), 'A sees', JSON.stringify(onA));
ok('a tree knocked over on B\'s screen falls on the host\'s too, the same way', knock.down && !!onA && Math.hypot(onA.fe - knock.fe, onA.fz - knock.fz) < 0.02, { knock, onA });
await B.evaluate((n) => Net.send({ t: 'fallen', r: 0, L: [[2, Props.areas().find((q) => q.id === 'isle').sig, [n + 1, n + 2], [0, 0]]] }), knock.n);
const C = await mk('C');
await C.goto(srv.url + 'index.html');
await C.waitForTimeout(300);
await C.evaluate(() => { Render3D.skipDraw = true; });
await C.click('#home-mp');
await C.fill('#mp-name', 'Cy'); await C.dispatchEvent('#mp-name', 'change');
await C.click('[data-tr="local"]');
await C.fill('#mp-join-code', code);
await C.click('#mp-join');
await C.waitForFunction(() => MP.live && MP.me, null, { timeout: 10000 });
await C.waitForFunction(mapIn, null, { timeout: 180000 });
const onC = await C.waitForFunction((n) => { const m = Props.areas().find((q) => q.id === 'isle'), p = m && m.props[n]; return p && p.down ? { fe: p.fe, t0: p.t0, n: Props.crushed } : false; }, knock.n, { timeout: 120000 }).then((h) => h.jsonValue()).catch(() => null);
const forgedFallen = await A.evaluate((n) => { const m = Props.areas().find((q) => q.id === 'isle'); return !!m.props[n + 1].down || !!m.props[n + 2].down; }, knock.n);
log('C (joined later) sees', JSON.stringify(onC), '| B\'s forged fallen reached the host:', forgedFallen);
ok('a third tab joining later gets the room\'s set from the host: the tree already down there', !!onC && Math.abs(onC.fe - knock.fe) < 0.02 && onC.t0 < -1e6 && onC.n === 1, onC);
ok('...and a player\'s own "fallen" message is dropped by the host (host-only)', !forgedFallen);

// the big update's deaths on the other screen (spec-damage §10.5): B's plane, its pilot knocked out 1 km up, falls on A's
// screen as a hulk of A's own physics (no longer B's ghost) and crashes there once, leaving a crash site; B's wing loses
// its right half: A's ghost of it keeps the left half and the right one falls; B's Dune Buggy knocked out in the sandbox
// stays on A's screen as a wreck
const flyB = (key, alt) => B.evaluate(([key, alt]) => {
  UI.closeModal(); Builder.loadTemplate(key); Builder.changed(); MP.launch();
  return new Promise((done) => { const f = () => { const v = Flight.active; if (!(Flight.running && v && v.name === TEMPLATES[key].name && Flight.time > 0.3)) return requestAnimationFrame(f);
    if (alt) { const r = Math.hypot(v.x, v.y, v.z), k = (r + alt) / r, n = v.axis(0, 1, 0); v.x *= k; v.y *= k; v.z *= k; v.vx = n.x * 120; v.vy = n.y * 120; v.vz = n.z * 120; v.landed = false; v.throttle = 0.8; }
    done({ name: v.name, alt: Math.round(v.groundAltitude()) }); }; f(); });
}, [key, alt]);
const seenUp = (alt) => A.waitForFunction((alt) => { const P = MP.peers.get(2), g = P && P.ghost; return !!g && !g.hiddenUntilSnap && g.groundAltitude() > alt; }, alt, { timeout: 60000 });
await A.evaluate(() => { const W = (window.__dx = { death: [] }), f = FX.death; FX.death = function (b, at, vel, size, kind) { W.death.push({ kind, t: Flight.time }); return f.apply(this, arguments); }; });
log('B flies', JSON.stringify(await flyB('mustang', 1000)));
await seenUp(900);
await A.evaluate(() => { window.__g = MP.peers.get(2).ghost; window.__py = Death.S.pyres.length; window.__dx.death.length = 0; });
await B.evaluate(() => { const v = Flight.active; Combat.damage(v, v.control, 1e6, 'shot', Flight, null); });
await A.waitForFunction(() => window.__g.foreign === 2, null, { timeout: 20000 }).catch(() => {});
const f1 = await A.evaluate(() => { const g = window.__g, P = MP.peers.get(2); return { foreign: g.foreign, remote: g.remote, ghost: !!(P && P.ghost), inWorld: Flight.vessels.includes(g), down: !!g.down, ghosts: MP.ghosts().includes(g), control: g.control === null || g.parts.some((p) => p.def.control && p.ko), alt: Math.round(g.groundAltitude()), vy: Math.hypot(g.vx, g.vy, g.vz) }; });
log('A sees B\'s hulk', JSON.stringify(f1));
ok('B\'s pilot knocked out 1 km up: on A\'s screen a falling hulk of A\'s own (foreign, no longer B\'s ghost), moving', f1.foreign === 2 && !f1.remote && !f1.ghost && f1.inWorld && f1.down && !f1.ghosts && f1.alt > 500 && f1.vy > 20, f1);
await A.waitForFunction(() => window.__g.dead, null, { timeout: 600000 }).catch(() => {});
await A.waitForTimeout(500);
const f2 = await A.evaluate(() => ({ dead: !!window.__g.dead, deaths: window.__dx.death.map((d) => d.kind), pyres: Death.S.pyres.length - window.__py, inWorld: Flight.vessels.includes(window.__g) }));
log('A after the crash', JSON.stringify(f2));
ok('...it crashes there once (one fireball, a crash site), and is gone', f2.dead && f2.deaths.filter((k) => k === 'crash').length === 1 && f2.deaths.length === 1 && f2.pyres === 1, f2);
// half a wing
log('B flies', JSON.stringify(await flyB('mustang', 1000)));
await seenUp(900);
await A.evaluate(() => { window.__g = MP.peers.get(2).ghost; window.__n0 = Flight.vessels.length; });
const cut = await B.evaluate(() => { const v = Flight.active, w = v.mainWing; Combat.damage(v, w, 1.1 * Combat.maxHp(w.def), 'shot', Flight, null, 1); return { cut: w.cut, id: w.id, hulk: v.hulk, down: !!v.down }; });
await A.waitForFunction((id) => { const p = window.__g.parts.find((q) => q.id === id); return p && p.cut === 1; }, cut.id, { timeout: 20000 }).catch(() => {});
const c1 = await A.evaluate((id) => { const g = window.__g, p = g.parts.find((q) => q.id === id), half = Flight.vessels.slice(window.__n0).filter((o) => o.foreign === 2 && o.parts.some((q) => q.cut === -1 && q.type === p.type));
  return { cut: p && p.cut, ghost: MP.peers.get(2).ghost === g, halves: half.length, falling: half.map((o) => Math.round(Math.hypot(o.vx, o.vy, o.vz))) }; }, cut.id);
log('B cut', JSON.stringify(cut), 'A sees', JSON.stringify(c1));
ok('B\'s wing loses its right half: A\'s ghost of it keeps the left half, and the right one falls there', cut.cut === 1 && c1.cut === 1 && c1.ghost && c1.halves === 1 && c1.falling[0] > 20, { cut, c1 });
// a Dune Buggy knocked out in the sandbox: a wreck on A's screen
log('B drives', JSON.stringify(await flyB('buggy', 0)));
await A.waitForFunction(() => { const P = MP.peers.get(2), g = P && P.ghost; return !!g && !g.hiddenUntilSnap && g.kind === 'car'; }, null, { timeout: 60000 });
await A.evaluate(() => { window.__g = MP.peers.get(2).ghost; window.__w0 = MP.wrecks.length; });
await B.waitForTimeout(1500);
await B.evaluate(() => { const v = Flight.active; Combat.damage(v, v.parts.find((p) => p.def.control), 1e6, 'shot', Flight, null); });
await A.waitForFunction(() => MP.wrecks.length > window.__w0, null, { timeout: 20000 }).catch(() => {});
const k1 = await A.evaluate(() => { const g = window.__g, w = MP.wrecks.find((x) => x.v === g); return { wreck: !!g.wreck, listed: !!w, pid: w && w.pid, ko: g.ko && g.ko.why, inWorld: Flight.vessels.includes(g), ghost: !!MP.peers.get(2).ghost }; });
const kB = await B.evaluate(() => { const v = Flight.active; return { ko: v.ko && v.ko.why, wreck: !!v.wreck, v: Math.hypot(v.vx, v.vy, v.vz) }; });
log('B\'s buggy knocked out', JSON.stringify(kB), 'A sees', JSON.stringify(k1));
ok('B\'s Dune Buggy knocked out in the sandbox (its driver: crew) stops dead and stays on A\'s screen as a wreck', kB.ko === 'crew' && kB.wreck && kB.v === 0 && k1.wreck && k1.listed && k1.pid === 2 && k1.ko === 'crew' && k1.inWorld && !k1.ghost, { kB, k1 });

// drones in a room (the big update, spec-drones §16): B drives a TK-34 with a Drone Rack and launches its drone; A's
// ghost of it (B's second craft, c) is B's drone exactly (parts, centre of mass, mass); a motor torn off it (its parts
// message, c) leaves A's ghost of the tank whole; docked, it goes from A's screen and the tank stays
const BUMBLE = [['drFrameS', 0, 0], ['drFC', 0, 0.0375, 0, { att: 0 }], ['drCam', 0.155, 0.0425, 0, { att: 0 }], ['drLink', -0.1, 0.0325, 0, { att: 0 }],
  ['drMotorS', 0.15, 0.0475, 0, { z: 0.15, att: 0 }], ['drMotorS', 0.15, 0.0475, 0, { z: -0.15, att: 0 }], ['drMotorS', -0.15, 0.0475, 0, { z: 0.15, att: 0 }], ['drMotorS', -0.15, 0.0475, 0, { z: -0.15, att: 0 }],
  ['drBattS', -0.03, -0.0425, 0, { att: 0 }], ['drCharge', 0.06, -0.1125, 3, { att: 8 }]].map((r) => ({ type: r[0], x: r[1], y: r[2], rot: r[3] || 0, flip: r[1] < 0, ...(r[4] || {}) }));
await B.evaluate((rows) => { UI.closeModal(); Builder.loadTemplate('tk34'); Builder.quickAdd('dockRack'); Builder.droneChoice = TEMPLATES.bumble && TEMPLATES.bumble.kind === 'drone' ? { key: 'bumble' } : Drone.cleanChoice({ name: 'Bumble', parts: rows }); Builder.changed(); MP.launch(); }, BUMBLE);
await B.waitForFunction(() => Flight.running && Flight.active && Flight.active.name === TEMPLATES.tk34.name && Flight.time > 1 && Flight.active.speed() < 1, null, { timeout: 120000 });
const dB = await B.evaluate(() => { const C = Flight.active, docks = C.docks.length, ok = Drone.launch(Flight, C), d = Flight.active;
  return { docks, ok, c: d.craft, kind: d.kind, parts: d.parts.map((p) => [p.id, p.type, +partZ(p).toFixed(3)]).join(';'), com: [d.com.x, d.com.y, d.com.z || 0].map((x) => +x.toFixed(4)), mass: +d.mass.toFixed(4) }; });
log('B launches', JSON.stringify({ ...dB, parts: dB.parts.split(';').length }));
await A.waitForFunction((c) => { const g = MP.ghostOf(2, c); return !!g && !g.hiddenUntilSnap && !!MP.peers.get(2).ghost; }, dB.c, { timeout: 60000 }).catch(() => {});
const ghD = () => A.evaluate((c) => { const g = MP.ghostOf(2, c), t = MP.peers.get(2).ghost; return g && { name: g.name, kind: g.kind, parts: g.parts.map((p) => [p.id, p.type, +partZ(p).toFixed(3)]).join(';'), com: [g.com.x, g.com.y, g.com.z || 0].map((x) => +x.toFixed(4)), mass: +g.mass.toFixed(4),
  tank: t && t.parts.length, tankKind: t && t.kind, extras: MP.extraGhosts().length }; }, dB.c);
const gd1 = await ghD();
log('A sees', JSON.stringify(gd1 && { ...gd1, parts: gd1.parts.split(';').length }));
ok('B\'s TK-34 launches its drone from its Drone Rack; A\'s ghost of it ("Bob\'s drone") is B\'s drone: the same parts, centre of mass and mass, beside B\'s tank',
  dB.docks > 0 && dB.ok && dB.kind === 'drone' && !!gd1 && gd1.name === "Bob's drone" && gd1.parts === dB.parts && JSON.stringify(gd1.com) === JSON.stringify(dB.com) && gd1.mass === dB.mass && gd1.tankKind === 'tank' && gd1.extras === 1, { dB, gd1 });
const tank0 = gd1 && gd1.tank;
const torn = await B.evaluate(() => { const d = Flight.active, m = d.parts.filter((p) => p.def.thrust).at(-1); Combat.damage(d, m, 1e6, 'shot', Flight, null); return { id: m.id, gone: !d.parts.includes(m), n: d.parts.length }; });
await A.waitForFunction(([c, id]) => { const g = MP.ghostOf(2, c); return !!g && !g.parts.some((p) => p.id === id); }, [dB.c, torn.id], { timeout: 30000 }).catch(() => {});
const gd2 = await ghD();
log('B\'s drone loses a motor', JSON.stringify(torn), 'A sees', JSON.stringify(gd2 && { ...gd2, parts: gd2.parts.split(';').length }));
ok('...a motor torn off B\'s drone goes from A\'s ghost of the drone (its parts message, c) and A\'s ghost of the tank stays whole', torn.gone && !!gd2 && gd2.parts.split(';').length === torn.n && gd2.tank === tank0 && tank0 > 0, { torn, gd2 });
await B.evaluate(() => Drone.dock(Flight, Flight.active));
await A.waitForFunction((c) => !MP.ghostOf(2, c), dB.c, { timeout: 30000 }).catch(() => {});
const gd3 = await A.evaluate(() => ({ extras: MP.extraGhosts().length, tank: !!MP.peers.get(2).ghost, tankKind: MP.peers.get(2).ghost && MP.peers.get(2).ghost.kind }));
const dB3 = await B.evaluate(() => ({ kind: Flight.active.kind, extra: MP.extra.size }));
log('B docks', JSON.stringify(dB3), 'A sees', JSON.stringify(gd3));
ok('...B docks it (back in the tank): it goes from A\'s screen (despawn, c), B\'s tank stays', dB3.kind === 'tank' && dB3.extra === 0 && gd3.extras === 0 && gd3.tank && gd3.tankKind === 'tank', { dB3, gd3 });

// radar in a room (the big update, spec-radar §8): A flies an FS-16 8 km behind B's FS-16, its radar missiles chosen;
// A's radar locks B and B's warning receiver warns (RADAR LOCK, the lock's sender) and hears A's search; A switches its
// radar off: the lock goes, B is told (rdr) and A's search strobe stops; on again, B hears it again
log('B flies', JSON.stringify(await flyB('fs16', 3000)));
await A.evaluate(() => { UI.closeModal(); Builder.loadTemplate('fs16'); Builder.changed(); MP.launch(); });
await A.waitForFunction(() => Flight.running && Flight.active && Flight.active.name === TEMPLATES.fs16.name, null, { timeout: 60000 });
const poseB = await B.evaluate(() => { const v = Flight.active, n = v.axis(0, 1, 0); v.vx = n.x * 200; v.vy = n.y * 200; v.vz = n.z * 200; return { x: v.x, y: v.y, z: v.z, q: { ...v.q }, n: { x: n.x, y: n.y, z: n.z } }; });
await A.evaluate((B) => { const v = Flight.active; v.x = B.x - B.n.x * 8000; v.y = B.y - B.n.y * 8000; v.z = B.z - B.n.z * 8000; v.q = { ...B.q }; v.vx = B.n.x * 200; v.vy = B.n.y * 200; v.vz = B.n.z * 200; v.av = { x: 0, y: 0, z: 0 }; v.landed = false; v.throttle = 0.8;
  v.wsel = Combat.systems(v).findIndex((s) => s.w.kind === 'missile' && s.w.radar && s.w.seek === 'air'); }, poseB);
await B.waitForFunction(() => { const P = MP.peers.get(1), g = P && P.ghost; return !!g && !g.hiddenUntilSnap && g.parts.some((p) => p.type === 'radarPD'); }, null, { timeout: 60000 });
const lockA = await A.waitForFunction(() => { const L = Combat.S.lock; return L && L.remote === 2 ? { d: Math.round(Math.hypot(L.x - Flight.active.x, L.y - Flight.active.y, L.z - Flight.active.z)), held: Radar.has(L), sent: MP.lockSent } : false; }, null, { timeout: 120000 }).then((h) => h.jsonValue()).catch(() => null);
const warnB = await B.waitForFunction(() => MP.rwr.has(1) && Combat.S.rwr > 1 ? { rwr: Combat.S.rwr, off: !!MP.peers.get(1).radarOff } : false, null, { timeout: 30000 }).then((h) => h.jsonValue()).catch(() => null);
const strobeB = await B.waitForFunction(() => Radar.S.scanners.some((s) => s.ref === MP.peers.get(1).ghost), null, { timeout: 30000 }).then(() => true).catch(() => false);
log('A locks B', JSON.stringify(lockA), '| B warned', JSON.stringify(warnB), '| B hears A\'s search', strobeB);
ok('a radar plane\'s lock in a room: A\'s radar holds and locks B 8 km ahead, and B\'s warning receiver warns of it (RADAR LOCK) and hears A\'s search', !!lockA && lockA.held && lockA.sent === 2 && !!warnB && !warnB.off && strobeB, { lockA, warnB, strobeB });
// drawn: B's warning on screen; A's name tag over B marks it for a tap (radar.js picks it)
for (const p of [A, B]) await p.evaluate(() => { Render3D.skipDraw = false; });
await A.waitForTimeout(2500);
const markA = await A.evaluate(() => { const g = MP.peers.get(2).ghost; return Radar.S.marks.filter((m) => m.ref === g).map((m) => [Math.round(m.x), Math.round(m.y)]); });
await A.screenshot({ path: SHOTS + 'mp-radar-lock-A.png' }); await B.screenshot({ path: SHOTS + 'mp-radar-lock-B.png' });
for (const p of [A, B]) await p.evaluate(() => { Render3D.skipDraw = true; });
log('A\'s tag mark on B', JSON.stringify(markA));
ok('...A\'s name tag over B is a radar mark (a tap there picks B)', markA.length === 1 && markA[0][0] > 0 && markA[0][0] < 900 && markA[0][1] > 0 && markA[0][1] < 560, markA);
await A.evaluate(() => Radar.toggle(Flight));
const offB = await B.waitForFunction(() => !MP.rwr.has(1) && MP.peers.get(1).radarOff === true && !Radar.S.scanners.length ? true : false, null, { timeout: 30000 }).then(() => true).catch(() => false);
const offA = await A.evaluate(() => ({ off: !!Flight.active.radarOff, lock: !!Combat.S.lock, held: Radar.S.set.size, sent: MP.lockSent }));
log('A radar off', JSON.stringify(offA), '| B: lock gone, told, strobe gone:', offB);
ok('...A switches its radar off: no lock and no contacts on A; on B the warning stops, rdr says it is off and its search strobe goes', offB && offA.off && !offA.lock && offA.held === 0 && !offA.sent, offA);
await A.evaluate(() => Radar.toggle(Flight));
const onB = await B.waitForFunction(() => MP.peers.get(1).radarOff === false && Radar.S.scanners.some((s) => s.ref === MP.peers.get(1).ghost), null, { timeout: 30000 }).then(() => true).catch(() => false);
ok('...on again: B hears A\'s search again', onB);

// carriers in a room (the carriers update, C5): A sails the Nimits and B an Arley (B's close-in guns held: in a sandbox
// every player is everyone's foe, and on AUTO they shoot a neighbour's jets off her bow), 450 m abreast at the bay (two
// ships no longer start inside each other); A's CAP order puts two AI jets up as A's extras (c 4 and 5, the room's AI
// aircraft on by default in a sandbox) and B sees them ("Alice's AI plane") off her catapults and climbing out where A
// has them; then A flies one of her own (U): B sees "Alice's plane" leave the deck
await A.evaluate(() => { UI.closeModal(); Builder.loadTemplate('nimits'); Builder.changed(); MP.launch(); });
await B.evaluate(() => { UI.closeModal(); Builder.loadTemplate('arley'); Builder.changed(); MP.launch(); });
await A.waitForFunction(() => Flight.running && Flight.active && Flight.active.sh && Flight.active.sh.cv && Flight.time > 2, null, { timeout: 180000 });
await B.waitForFunction(() => Flight.running && Flight.active && Flight.active.name === TEMPLATES.arley.name && Flight.time > 2, null, { timeout: 180000 });
await B.evaluate(() => { Flight.active.sh.ciwsOn = false; });
await B.waitForFunction(() => { const g = MP.peers.get(1) && MP.peers.get(1).ghost; return !!g && !g.hiddenUntilSnap && g.kind === 'ship'; }, null, { timeout: 60000 });
const cv0 = await B.evaluate(() => { const g = MP.peers.get(1).ghost, v = Flight.active; return { d: Math.round(Math.hypot(v.x - g.x, v.y - g.y, v.z - g.z)), name: g.name, ai: MP.aiAir() }; });
const ord = await A.evaluate(() => Carrier.order(Flight, Flight.active, 'cap'));
await A.waitForFunction(() => [...MP.extra.values()].filter((E) => E.ai).length === 2, null, { timeout: 60000 }).catch(() => {});
const xa = await A.evaluate(() => [...MP.extra.values()].map((E) => ({ c: E.c, ai: !!E.ai, kind: E.msg.kind, hg: E.msg.hg, keys: Object.keys(E.msg).filter((k) => k !== 'f').join() })));
await B.waitForFunction(() => { const P = MP.peers.get(1); return !!P && !!P.x && [...P.x.values()].filter((E) => E.ghost && !E.ghost.hiddenUntilSnap).length === 2; }, null, { timeout: 120000 }).catch(() => {});
const xb = await B.evaluate(() => { const P = MP.peers.get(1); return P && P.x ? [...P.x.values()].map((E) => ({ c: E.c, name: E.ghost && E.ghost.name })) : []; });
log('carriers: B\'s Arley off A\'s Nimits', JSON.stringify(cv0), '| CAP', ord, '| A sends', JSON.stringify(xa), '| B sees', JSON.stringify(xb));
ok('carriers in a room: two ships at the bay start 450 m abreast; A\'s CAP order puts two AI jets up as A\'s extras (c 4, 5: kind plane, then c and hg, her Hangar Deck, as a drone\'s c and bay) and B sees both ("Alice\'s AI plane")',
  Math.abs(cv0.d - 450) < 30 && cv0.ai && ord === true && xa.length === 2 && xa.every((E) => E.ai && E.c >= 4 && E.kind === 'plane' && E.hg === 'hangarDeck' && E.keys === 't,name,kind,parts,c,hg')
  && xb.length === 2 && xb.every((E) => E.name === "Alice's AI plane"), { cv0, ord, xa, xb });
await A.waitForFunction(() => [...MP.extra.values()].filter((E) => E.ai && E.v.ai && E.v.ai.op !== 'cat').length === 2, null, { timeout: 300000 }).catch(() => {});
await B.waitForTimeout(1500);
const aj = await A.evaluate(() => [...MP.extra.values()].filter((E) => E.ai).map((E) => ({ c: E.c, op: E.v.ai.op, alt: Math.round(E.v.groundAltitude()), P: [E.v.x, E.v.y, E.v.z], v: Math.round(E.v.speed()) })));
const bj = await B.evaluate((aj) => aj.map((J) => { const E = MP.peers.get(1).x.get(J.c), g = E && E.ghost; return g ? { c: J.c, d: Math.round(Math.hypot(g.x - J.P[0], g.y - J.P[1], g.z - J.P[2])), alt: Math.round(g.groundAltitude()) } : null; }), aj);
log('A\'s jets', JSON.stringify(aj.map(({ P, ...j }) => j)), '| B\'s ghosts of them', JSON.stringify(bj));
ok('...both fly off her catapults and climb out, and B\'s ghosts of them fly with them (within a snapshot\'s travel)', aj.length === 2 && aj.every((j) => j.op !== 'cat' && j.v > 60) && bj.every((g) => g && g.d < 120), { aj, bj });
const khA = await A.evaluate(() => { Controls.keyHints(Flight, true); const l = document.querySelector('#key-hints-list'); return l ? l.textContent : ''; });
ok('...A\'s key hints on her carrier in the room: U flies her aircraft, 8/9/0 her air wing (the room\'s AI aircraft on)', /Fly her aircraft/.test(khA) && /CAP, strike, recall/.test(khA), khA);
const ownP = await A.evaluate(() => { const C = Flight.active, ok = Carrier.launch(Flight, C), v = Flight.active; return { ok, kind: v.kind, craft: v.craft, carrier: v.carrier === C }; });
const helpA = await A.evaluate(() => ({ help: /Flown from a carrier/.test(Flight.controlsHelp()), chat: /Chat/.test(Flight.controlsHelp()) }));
ok('...and flying her plane in the room, its help tells of U back to her (and the chat)', helpA.help && helpA.chat, helpA);
await B.waitForFunction((c) => { const E = MP.peers.get(1).x.get(c); return !!E && !!E.ghost && !E.ghost.hiddenUntilSnap; }, ownP.craft, { timeout: 60000 }).catch(() => {});
const ob = await B.evaluate((c) => { const P = MP.peers.get(1), E = P.x.get(c); return { name: E && E.ghost && E.ghost.name, ship: !!P.ghost && P.ghost.kind === 'ship', n: P.x.size }; }, ownP.craft);
log('A flies her plane', JSON.stringify(ownP), '| B sees', JSON.stringify(ob));
ok('...A flies one of her own (U): her extra c 1-3, and B sees "Alice\'s plane" on her deck beside her AI jets, her ship still there', ownP.ok && ownP.kind === 'plane' && ownP.craft >= 1 && ownP.craft <= 3 && ownP.carrier && ob.name === "Alice's plane" && ob.ship && ob.n === 3, { ownP, ob });

ok('no page errors', errs.length === 0, errs.join('\n'));
ok.done();
await b.close(); srv.close();
