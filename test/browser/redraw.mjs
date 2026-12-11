// Redraw on demand (battery): the hangar is drawn only when something changes, so a change that forgets to ask for a
// redraw would leave a stale picture on screen. Every kind of edit, by hand and from code, must show at once in 2D
// and 3D; the idle 2D and 3D hangar must stop drawing; the home and multiplayer screens (the UI redesign: no backdrop,
// the canvas hidden under them) draw nothing at all, idle or under a dialog, and a paused flight 10 times a second; the frame cap gives a 90-144 Hz screen 60 frames' work a second. After a flight where things died (the big
// update's banners, crash sites and fires), the idle 3D hangar still draws nothing.
//   node test/browser/redraw.mjs        (screenshots go to test/.cache/shots/)
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, launch, serve, watch, openGame, checks } from '../lib/browser.mjs';
const SHOTS = path.join(ROOT, 'test', '.cache', 'shots') + path.sep;
fs.mkdirSync(SHOTS, { recursive: true });
const srv = await serve(), b = await launch();
const page = await (await b.newContext({ viewport: { width: 1200, height: 760 } })).newPage();
const errs = [];
watch(page, errs);
await openGame(page, srv.url, { build3d: false, fps: 0 });
const ev = (f, a) => page.evaluate(f, a);
const frames = (n) => ev((n) => new Promise((ok) => { let i = 0; const f = () => (++i >= n ? ok() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
const ok = checks('Redraw on demand: every edit shows at once, idle screens stop drawing');
// count what gets drawn; no safety-net redraws (only the ones asked for count)
await ev(() => {
  window.__n = { b2: 0, b3: 0, home: 0, flight: 0 };
  const wrap = (o, k, c) => { const f = o[k]; o[k] = function (...a) { const r = f.apply(this, a); if (r !== false) window.__n[c]++; return r; }; };
  wrap(Builder, 'render', 'b2'); wrap(Render3D, 'renderBuilder', 'b3');  wrap(Render3D, 'renderFlight', 'flight');
  App.heartbeat = 1e9;
  // (the UI redesign) every 2D canvas operation, to show the menus do none
  for (const k of ['clearRect', 'fillRect', 'strokeRect', 'fill', 'stroke', 'drawImage', 'fillText', 'putImageData']) { const c = App.ctx, f = c[k]; c[k] = function (...a) { window.__n.home++; return f.apply(this, a); }; }
  window.__hash = () => { const c = App.canvas, d = App.ctx.getImageData(0, 0, c.width, c.height).data; let h = 0; for (let i = 0; i < d.length; i += 3) h = (h * 31 + d[i]) | 0; return h; };
});
const at = (pick) => ev((pick) => { const p = Builder.parts.find((q) => q.type === pick) || Builder.parts[0], s = Builder.partScreen(p); return { x: s.x, y: s.y }; }, pick);
const idle = async (key, ms = 1000) => { const n0 = await ev((k) => __n[k], key); await page.waitForTimeout(ms); return (await ev((k) => __n[k], key)) - n0; };
// draws over the next n animation frames
const over = (key, n) => ev(([k, n]) => new Promise((ok) => { const c0 = __n[k]; let i = 0; const f = () => (++i >= n ? ok(__n[k] - c0) : requestAnimationFrame(f)); requestAnimationFrame(f); }), [key, n]);
// a spot on the blueprint with no part and no panel over it
const empty = () => ev(() => {
  for (let y = 120; y < innerHeight - 200; y += 20) for (let x = innerWidth - 60; x > 60; x -= 20) {
    if (document.elementFromPoint(x, y) !== App.canvas) continue;
    if (!App.preview3D() && Builder.hitParts(Builder.screenToWorld(x, y)).length) continue;
    if (App.preview3D() && Render3D.pickPart(x, y)) continue;
    return { x, y };
  }
  return null;
});
// software WebGL draws slowly, so easing takes a while here: wait until the 3D hangar has not drawn for a while
const settle3d = () => ev(() => new Promise((ok) => {
  let last = __n.b3, at = performance.now();
  const t0 = at, f = () => { if (__n.b3 !== last) { last = __n.b3; at = performance.now(); } if (performance.now() - at > 1500 || performance.now() - t0 > 40000) ok(); else requestAnimationFrame(f); };
  requestAnimationFrame(f);
}));

// ---- the 2D blueprint
await ev(() => { App.toBuild(); Builder.loadTemplate('skylark'); });
await frames(4); await page.waitForTimeout(300);
let n = await idle('b2');
ok('the idle 2D blueprint is not drawn again', n === 0, `${n} draws in 1 s`);
const shows = async (name, act) => {
  const h0 = await ev(() => __hash());
  await act();
  await frames(3);
  const h1 = await ev(() => __hash());
  ok(`2D: ${name} shows at once`, h1 !== h0);
};
const wing = await at('wing');
await shows('a click on a part (selects it)', () => page.mouse.click(wing.x, wing.y));
await shows('a part dragged (while it moves)', async () => { const p = await at('tailcone'); await page.mouse.move(p.x, p.y); await page.mouse.down(); await page.mouse.move(p.x + 30, p.y - 20, { steps: 4 }); });
await page.mouse.up(); await frames(3);
await shows('undo (button)', () => page.click('#btn-undo'));
await shows('redo (Ctrl+Y)', () => page.keyboard.press('Control+KeyY'));
await ev(() => { Builder.selected = Builder.parts.find((p) => p.type === 'wing'); Builder.renderInfo(); });
await frames(3);
await shows('paint (a swatch)', () => page.click('#pi-skins .skin-sw[data-skin="stealth"]'));
await shows('rotate (R)', async () => { await ev(() => { Builder.selected = Builder.parts.find((p) => p.def.wheel) || Builder.parts[1]; Builder.renderInfo(); }); await page.keyboard.press('KeyR'); });
await shows('zoom (wheel)', async () => { await page.mouse.move(600, 380); await page.mouse.wheel(0, -240); });
await shows('pan (drag empty space)', async () => { const p = await empty(); await page.mouse.move(p.x, p.y); await page.mouse.down(); await page.mouse.move(p.x - 50, p.y + 40, { steps: 3 }); await page.mouse.up(); });
await shows('symmetry off (button)', () => page.click('#btn-sym'));
await shows('grid on (G)', () => page.keyboard.press('KeyG'));
await shows('Fit (button)', () => page.click('#btn-fit'));
// from code, with no input at all: a multiplayer update, the hangar loading a design, a pick
await shows('a template loaded from code', () => ev(() => Builder.loadTemplate('hornet')));
await shows('a selection made from code', () => ev(() => { Builder.selected = Builder.parts[2]; Builder.renderInfo(); }));
await shows('paint changed from code (as a battle update does)', () => ev(() => { for (const p of Builder.parts) p.skin = 'grey'; Builder.changed(true); }));
await shows('the window resized', () => page.setViewportSize({ width: 1100, height: 740 }));
n = await idle('b2', 600);
ok('...and then it is idle again', n === 0, `${n} draws`);

// ---- the armour tools (the ground update): X-ray, the armour view, the arcs and the sweep's late answer each redraw
// once, and leave the hangar idle again
const TANK = ['hullMedium', 'trackMed', 'engDiesel', 'ringM', 'turretCast', 'gun85'];
const tankUp = () => ev((six) => { Builder.loadDesign({ name: 'T', kind: 'tank', parts: [] }); for (const t of six) Builder.quickAdd(t); Builder.selected = null; Builder.renderInfo(); }, TANK);
await tankUp();
await frames(4); await page.waitForTimeout(500); // (its sweep has landed)
n = await idle('b2', 600);
ok('an idle armour blueprint is not drawn again', n === 0, `${n} draws`);
const once = async (key, name, act) => { const n0 = await ev((k) => __n[k], key); await act(); await frames(4); const k = (await ev((k) => __n[k], key)) - n0; ok(`${key === 'b2' ? '2D' : '3D'}: ${name} redraws once`, k === 1, `${k} draws`); };
// (the key held while counting: its keyup is input too, and pokes a draw of its own, one frame later or in the same one
// as the keydown's, as the two happen to land; let go once the count is in)
await once('b2', 'X-ray off (X)', () => page.keyboard.down('KeyX'));
await page.keyboard.up('KeyX'); await frames(4);
await once('b2', 'X-ray on (button)', () => page.click('#btn-xray'));
await ev(() => { Builder.selected = Builder.parts.find((p) => p.type === 'hullMedium'); Builder.renderInfo(); });
await frames(4); await page.waitForTimeout(300);
await once('b2', 'the armour view (button)', () => page.click('#btn-armour'));
await once('b2', 'the armour view off', () => page.click('#btn-armour'));
await shows('the arcs (a turret ring picked)', () => ev(() => { Builder.selected = Builder.parts.find((p) => p.type === 'ringM'); Builder.renderInfo(); }));
await page.waitForTimeout(400);
// the sweep's answer, 150 ms after an edit and with no input: a mast on the deck stops the turret
await ev(() => new Promise((done) => {
  const hull = Builder.parts.find((p) => p.type === 'hullMedium'), [a] = Builder.roofOf(hull);
  const l0 = Builder.landSweep;
  Builder.landSweep = function (...x) { const r = l0.apply(this, x); Builder.landSweep = l0; window.__landed = __n.b2; return r; };
  window.__landed = null;
  Builder.addPart('radarSearch', +(a + 0.35).toFixed(3), partRect(hull).t + 0.6, 0, { att: hull });
  // (counted until the screen has been still for 0.7 s: under load software rendering may bring frames late)
  let seen = 0, quiet = performance.now();
  const t0 = performance.now(), wait = () => {
    if (__n.b2 !== seen) { seen = __n.b2; quiet = performance.now(); }
    if (window.__landed != null && ((__n.b2 > __landed && performance.now() - quiet > 700) || performance.now() - t0 > 6000)) done(true); else setTimeout(wait, 20);
  };
  wait();
}));
n = await ev(() => __n.b2 - __landed);
ok('2D: the sweep landing redraws once', n === 1, `${n} draws`);
n = await idle('b2', 600);
ok('...and then the armour blueprint is idle again', n === 0, `${n} draws`);

// ---- a ship's waterline (the ships update): an edit from code that weighs her down moves the blue line at once (looked
// for past her stern, where only the line is drawn), and then the blueprint is idle again
const wlRow = () => ev(() => {
  const W = Builder.waterline3d(), S = Builder.statsData.ship, x = S.x0 - 0.5 * (S.x0 - W.x0), c = App.canvas.getBoundingClientRect(), k = Builder.cam.scale, dpr = App.canvas.width / c.width;
  const sx = Math.round((c.width / 2 + (x - Builder.cam.x) * k) * dpr), d = App.ctx.getImageData(sx, 0, 1, App.canvas.height).data;
  let best = -1, at = -1;
  for (let y = 0; y < App.canvas.height; y++) { const b = d[4 * y + 2] - d[4 * y]; if (b > best) { best = b; at = y; } }
  return { at, best, want: Math.round((c.height / 2 - (W.a + W.bx * x - Builder.cam.y) * k) * dpr) };
});
await ev(() => { Builder.loadTemplate('cyclon'); Builder.selected = null; Builder.renderInfo(); });
await frames(4); await page.waitForTimeout(300);
const wl0 = await wlRow();
await ev(() => { const h = Builder.parts.find((p) => p.type === 'hbMidM'); for (let i = 0; i < 12; i++) Builder.addPart('dieselM', h.x - 2 + 4 * (i % 2), partRect(h).t + 1.1 + 2.2 * Math.floor(i / 2), 0, { att: h }); Builder.selected = null; Builder.renderInfo(); }); // (84 t more)
await frames(3);
const wl1 = await wlRow();
ok('2D: the waterline moves at once when an edit from code weighs her down', wl1.best > 100 && Math.abs(wl1.at - wl1.want) <= 3 && Math.abs(wl1.at - wl0.at) >= 5, JSON.stringify({ wl0, wl1 }));
n = await idle('b2', 600);
ok('...and then the ship\'s blueprint is idle again', n === 0, `${n} draws`);
// (WP7) a ship's X-ray: her compartments numbered; an edit from code that takes a hull segment off renumbers them at once
await ev(() => { Builder.loadTemplate('cyclon'); Builder.selected = null; Builder.setXray(true); Builder.renderInfo(); });
await frames(4); await page.waitForTimeout(300);
const xr0 = await ev(() => (Builder.xrayLabels || []).map((l) => l[2]).join());
await idle('b2', 300);
await ev(() => { Builder.removeParts(Builder.parts.filter((p) => p.type === 'hbBowM')); });
await frames(2);
const xr1 = await ev(() => (Builder.xrayLabels || []).map((l) => l[2]).join());
ok('2D X-ray: a ship\'s compartments renumber at once when an edit from code takes a segment off', xr0 === '1,2,3,4' && xr1 === '1,2,3', JSON.stringify({ xr0, xr1 }));
await page.waitForTimeout(500); // (the finished Cyclon carries a turret: its sweep lands 150 ms after the edit and redraws once, as a tank's)
n = await idle('b2', 600);
ok('...and then the X-ray blueprint is idle again', n === 0, `${n} draws`);
await ev(() => Builder.setXray(false));

// ---- a radar set's peek (the big update): fitted from code, its nose see-through for 1.6 s; the peek's end is exactly
// one more redraw, and then the blueprint is idle again
await ev(() => { const t = TEMPLATES.falcon; Builder.loadDesign({ name: 'F', kind: 'plane', parts: templateRows(t).filter((r) => !innerRadar(PARTS[r.type])) }); });
await frames(4); await page.waitForTimeout(300);
await ev(() => Builder.quickAdd('radarPD'));
await frames(4);
const pk = await ev(() => ({ set: Builder.parts.some((p) => p.type === 'radarPD'), shown: Builder.xrayShown() }));
n = await idle('b2', 2200);
ok('2D: a radar set\'s peek ends with one redraw', pk.set && pk.shown && n === 1, `${n} draws ${JSON.stringify(pk)}`);
n = await idle('b2', 600);
ok('...and then the blueprint with its set is idle again', n === 0, `${n} draws`);

// ---- the 3D hangar
await page.keyboard.press('KeyV');
await page.waitForFunction(() => Render3D.ready && App.preview3D(), null, { timeout: 30000 });
await ev(() => { Builder.loadTemplate('skylark'); Render3D.orbitBy(0, 0); }); // (the turntable stops)
await settle3d(); // (the camera eases into place)
const gl = () => ev(() => Render3D.info().frame);
let f0 = await gl(); await page.waitForTimeout(1000); let f1 = await gl();
ok('the idle 3D hangar issues no draw calls', f1 === f0, `${f1 - f0} renders in 1 s`);
ok('...and leaves the 2D canvas over it alone', await ev(() => !App.ink));
// the canvases only (the panels over them change with an edit too)
const ui = (on) => ev((on) => { for (const id of ['build-ui', 'toasts']) document.getElementById(id).style.visibility = on ? '' : 'hidden'; }, on);
const shot = async () => { await ui(false); const s = await page.screenshot({ clip: { x: 0, y: 0, width: 1100, height: 740 } }); await ui(true); return s; };
const shows3 = async (name, act) => {
  const s0 = await shot();
  await act();
  await frames(4);
  const s1 = await shot();
  ok(`3D: ${name} shows at once`, !s0.equals(s1));
};
await shows3('turning the view (drag)', async () => { const p = await empty(); await page.mouse.move(p.x, p.y); await page.mouse.down(); await page.mouse.move(p.x - 60, p.y + 20, { steps: 4 }); await page.mouse.up(); });
await shows3('zoom (wheel)', async () => { await page.mouse.move(600, 380); await page.mouse.wheel(0, 200); });
await settle3d();
await shows3('a click on a part (selects it)', async () => { const p = await at('fuselageS'); await page.mouse.click(p.x, p.y); });
await shows3('paint (a swatch)', () => page.click('#pi-skins .skin-sw[data-skin="stealth"]'));
await shows3('undo (button)', () => page.click('#btn-undo'));
await settle3d(); // (no input for a while: only the edit itself can ask for a picture)
await shows3('a template loaded from code', () => ev(() => Builder.loadTemplate('hornet')));
await settle3d();
await shows3('a selection made from code', () => ev(() => { Builder.selected = Builder.parts[1]; Builder.renderInfo(); }));
await page.screenshot({ path: SHOTS + 'redraw-3d.png' });
await settle3d();
f0 = await gl(); await page.waitForTimeout(1000); f1 = await gl();
ok('...and then it stops drawing again', f1 === f0, `${f1 - f0} renders in 1 s`);
// the armour tools in 3D: X-ray redraws once, the traverse fan shows with the ring picked, Test turret draws while
// it swings (3 s) and then the hangar stops again
await tankUp();
await settle3d();
f0 = await gl(); await page.waitForTimeout(1000); f1 = await gl();
ok('the idle 3D armour hangar issues no draw calls', f1 === f0, `${f1 - f0} renders in 1 s`);
// (from code: a key press would have the 3D view draw for the second after any input)
await once('b3', 'X-ray off', () => ev(() => Builder.setXray(false)));
await once('b3', 'X-ray on', () => ev(() => Builder.setXray(true)));
await settle3d();
await shows3('the traverse fan (a turret ring picked)', () => ev(() => { Builder.selected = Builder.parts.find((p) => p.type === 'ringM'); Builder.renderInfo(); }));
await settle3d();
const tt = await ev(() => new Promise((done) => { const n0 = __n.b3; Builder.testTurret(); const t0 = performance.now(), f = () => (Builder.turretTest ? requestAnimationFrame(f) : done({ draws: __n.b3 - n0, ms: performance.now() - t0, yaw: Builder.parts.find((p) => p.type === 'ringM').aimYaw })); requestAnimationFrame(f); }));
ok('Test turret draws while the turret swings, for 3 s, and sets it back', tt.draws >= 3 && tt.ms >= 2900 && tt.ms < 8000 && tt.yaw === 0, JSON.stringify(tt));
await settle3d();
f0 = await gl(); await page.waitForTimeout(1000); f1 = await gl();
ok('...and then the 3D hangar stops drawing again', f1 === f0, `${f1 - f0} renders in 1 s`);
// a rotodome turns in flight only (the big update): the idle 3D hangar holding one draws nothing
const roto = await ev(() => { Builder.loadTemplate('skylark'); Builder.quickAdd('rotodome'); Builder.selected = null; Builder.renderInfo(); Render3D.orbitBy(0, 0); return Builder.parts.some((p) => p.type === 'rotodome'); });
await settle3d();
f0 = await gl(); await page.waitForTimeout(1000); f1 = await gl();
ok('the idle 3D hangar with a rotodome aboard issues no draw calls', roto && f1 === f0, `${f1 - f0} renders in 1 s`);
await ev(() => Render3D.resetCamera()); // (the turntable spins again: it draws every frame)
n = await over('b3', 8);
ok('the spinning turntable draws every frame', n >= 7, `${n} draws in 8 frames`);

// ---- how often things are drawn, on synthetic frame times: App.frame is called with made-up times, hz frames a
// second, its own frame requests held back. (Real frames come far too slowly and unevenly under software WebGL.)
const synth = (fps, hz, secs = 1) => ev(([fps, hz, secs]) => {
  const raf = window.requestAnimationFrame, keep = ['last', 'due', 'next', 'drawnAt', 'lag', 'dirty', 'busyUntil', 'view'].map((k) => [k, App[k]]);
  const fps0 = Settings.data.fps, n0 = { ...__n }, st = App.stale;
  let work = 0;
  window.requestAnimationFrame = () => 0; // (the loop's own next frame is already asked for: it carries on afterwards)
  Settings.data.fps = fps;
  App.stale = function (...a) { work++; return st.apply(this, a); }; // (once a frame that does its work)
  App.due = 0;
  try { for (let i = 1, t0 = App.last; i <= hz * secs; i++) App.frame(t0 + (i * 1000) / hz); } finally {
    App.stale = st; window.requestAnimationFrame = raf; Settings.data.fps = fps0;
    for (const [k, v] of keep) App[k] = v;
  }
  const out = { work };
  for (const k in __n) out[k] = __n[k] - n0[k];
  return out;
}, [fps, hz, secs]);
const near = (v, want, tol) => Math.abs(v - want) <= tol;
await ev(() => App.toHome());
await frames(2);
const cap = { c120: await synth(60, 120), c90: await synth(60, 90), c144: await synth(60, 144), c60: await synth(60, 60), u120: await synth(0, 120), u60: await synth(0, 60) };
console.log('home, 1 s of frames: work done, canvas operations', JSON.stringify(Object.fromEntries(Object.entries(cap).map(([k, r]) => [k, [r.work, r.home]]))));
ok('frame cap 60: a 120 Hz screen does 60 frames of work a second', near(cap.c120.work, 60, 2));
ok('frame cap 60: a 90 Hz screen does 60', near(cap.c90.work, 60, 2));
ok('frame cap 60: a 144 Hz screen does about 60', near(cap.c144.work, 60, 4));
ok('frame cap 60: a 60 Hz screen loses no frame', cap.c60.work === 60);
ok('no cap: a 120 Hz screen does all 120', cap.u120.work === 120);
// (the performance update) the battery saver: 30 frames' work a second on a 60 or 120 Hz screen
const save = { c60: await synth(30, 60), c120: await synth(30, 120) };
ok('frame cap 30 (battery saver): a 60 Hz screen does 30 frames of work a second, a 120 Hz one 30 too', near(save.c60.work, 30, 1) && near(save.c120.work, 30, 2), JSON.stringify([save.c60.work, save.c120.work]));
// and the Settings select offers it, set and read back
const sel = await ev(() => { App.showSettings(); const s = document.getElementById('set-fps'), opts = [...s.options].map((o) => o.value); s.value = '30'; s.dispatchEvent(new Event('change')); const v = Settings.get('fps'); s.value = '0'; s.dispatchEvent(new Event('change')); UI.closeModal && UI.closeModal(); return { opts, v }; });
ok('Settings → Frame rate offers 30 (battery saver), 60 and Unlimited, and 30 sets fps 30', JSON.stringify(sel.opts) === '["30","60","0"]' && sel.v === 30, JSON.stringify(sel));
ok('the idle home screen draws nothing on the canvas (no backdrop since the UI redesign)', [cap.c120, cap.c90, cap.c144, cap.c60, cap.u120, cap.u60].every((r) => r.home === 0), JSON.stringify([cap.c120, cap.c90, cap.c144, cap.c60, cap.u120, cap.u60].map((r) => r.home)));
await ev(() => App.showSettings());
let r = await synth(0, 60);
ok('...nor under a dialog', r.home === 0, r.home);
await ev(() => UI.closeModal());
const hid = async () => ev(() => getComputedStyle(document.getElementById('view')).visibility);
const vHome = await hid();
await ev(() => MPUI.open()); await frames(2);
r = await synth(0, 60);
const vMp = await hid();
ok('the canvas is hidden under the home and multiplayer screens, and the idle multiplayer screen draws nothing', vHome === 'hidden' && vMp === 'hidden' && r.home === 0, JSON.stringify({ vHome, vMp, ops: r.home }));
await ev(() => App.toHome()); await frames(2);
// the 3D hangar with its turntable spinning: every frame, but 10 a second under a dialog
await ev(() => { App.toBuild(); Render3D.resetCamera(); });
await frames(2);
r = await synth(0, 60, 0.5);
ok('the spinning turntable draws every frame', r.b3 === 30, r.b3);
await ev(() => App.showDeltaV());
r = await synth(0, 60, 0.5);
ok('...and 10 times a second under a dialog', near(r.b3, 5, 1), r.b3);
await ev(() => UI.closeModal());
// a flight: every frame; paused, or under a dialog, 10 frames a second (no GL drawing here: it would be slow)
await ev(() => { Render3D.skipDraw = true; Builder.loadTemplate('hopper'); App.launch(); });
await page.waitForFunction(() => App.scene === 'flight' && Flight.running, null, { timeout: 60000 });
await frames(5);
r = await synth(0, 60);
ok('a flight is drawn every frame', r.flight === 60, r.flight);
await ev(() => Flight.openMenu());
r = await synth(0, 60);
ok('a paused flight 10 times a second', near(r.flight, 10, 1), r.flight);
await ev(() => { UI.closeModal(); App.showHelp(); });
r = await synth(0, 60);
ok('a flight under a dialog 10 times a second', near(r.flight, 10, 1), r.flight);
await ev(() => { UI.closeModal(); Render3D.skipDraw = false; });

// (the big update) back in the 3D hangar after a flight where things died (our pilot knocked out, a banner up, a crash site
// burning, a crash), the idle hangar still draws nothing: none of it animates there
await ev(() => { App.toBuild(); store.set('rss.flight', null); Builder.loadTemplate('mustang'); Render3D.skipDraw = true; App.launch(); }); // (the saved flight forgotten: no question)
await page.waitForFunction(() => App.scene === 'flight' && Flight.running && Flight.active && Flight.time > 0.3, null, { timeout: 60000 });
await ev(() => { const v = Flight.active; Combat.damage(v, v.control, 1e6, 'shot', Flight, null); Death.feedback('SHOT DOWN', Flight); Death.pyre(v.body, v.toWorld(v.com.x, v.com.y, 0), 5, false, Flight); });
await page.waitForFunction(() => Flight.active.dead || Flight.time > 8, null, { timeout: 60000 });
const died = await ev(() => ({ destroyed: Flight.destroyed, dead: !!Flight.active.dead, pyres: Death.S.pyres.length, fx: FX.list.length }));
await ev(() => { UI.closeModal(); Render3D.skipDraw = false; App.toBuild(); Render3D.orbitBy(0, 0); });
await page.waitForFunction(() => App.scene === 'build' && App.preview3D(), null, { timeout: 30000 });
await settle3d();
f0 = await gl(); await page.waitForTimeout(1000); f1 = await gl();
ok('after a flight where things died (pilot out, a banner, a crash site, a crash), the idle 3D hangar issues no draw calls', died.destroyed && f1 === f0, `${f1 - f0} renders in 1 s; ${JSON.stringify(died)}`);

ok('no page errors', errs.length === 0, errs.join('\n'));
ok.done();
await b.close(); srv.close();
