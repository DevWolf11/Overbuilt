// The sounds update: the game's recordings (assets/sfx) load, loop seamlessly, play as loud as the old procedural voices
// they replace (each rendered offline through a loudness weighting), never clip, and fall back to the old voices when
// they can't load. Run: node test/browser/sounds.mjs
import fs from 'node:fs';
import path from 'node:path';
import { launch, serve, openGame, watch, checks, ROOT } from '../lib/browser.mjs';

const ok = checks('sounds: the recordings');
const errs = [];
const srv = await serve(), b = await launch(), page = await b.newPage();
watch(page, errs);
await openGame(page, srv.url);

// the files, the list and the offline shell agree
const files = fs.readdirSync(path.join(ROOT, 'assets/sfx')).filter((f) => f.endsWith('.mp3')).map((f) => f.slice(0, -4)).sort();
const order = await page.evaluate(() => SFX.order.slice());
const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8'), credits = fs.readFileSync(path.join(ROOT, 'assets/sfx/CREDITS.md'), 'utf8');
ok(`every recording (${files.length}) is in SFX.order, once`, files.length === order.length && [...order].sort().join() === files.join(), { files: files.length, order: order.length });
ok('every recording is in the offline shell (sw.js SHELL)', files.every((f) => sw.includes(`'assets/sfx/${f}.mp3'`)));
ok('every recording is credited (assets/sfx/CREDITS.md)', files.every((f) => new RegExp(`[|,] ${f}[,| ]`).test(credits)));
const kb = files.reduce((s, f) => s + fs.statSync(path.join(ROOT, 'assets/sfx', f + '.mp3')).size, 0) / 1024;
ok(`they weigh ${Math.round(kb)} KB (under 2.5 MB)`, kb < 2560);

// nothing loads before the first gesture; after it, all of them
const before = await page.evaluate(() => ({ ctx: !!Sound.ctx, n: Object.keys(Sound.sfx).length }));
await page.mouse.click(5, 5);
await page.waitForFunction(() => Sound.ctx && Object.keys(Sound.sfx).length >= SFX.order.length, null, { timeout: 60000 }).catch(() => {});
const loaded = await page.evaluate(() => Object.keys(Sound.sfx).length);
ok(`none loads before a gesture (${before.n}); all ${order.length} after one (${loaded})`, !before.ctx && before.n === 0 && loaded === order.length);

// a loop's file holds its loop with a cyclic pad: the samples a loop's length apart match (MP3's noise aside)
const seams = await page.evaluate(() => {
  const out = {};
  for (const n in SFX.loops) {
    const b = Sound.sfx[n], d = b.getChannelData(0), sr = b.sampleRate, a = Math.round(SFX.pad * sr), L = SFX.loops[n] * sr, W = Math.round(0.02 * sr);
    let e = 0, s = 0;
    for (let i = 0; i < W; i++) { const x = d[a + i], y = d[Math.round(a + L) + i]; e += (x - y) ** 2; s += x * x; }
    out[n] = +Math.sqrt(e / s).toFixed(3);
  }
  return out;
});
ok('every loop closes on itself (its copy a loop length on matches within the MP3 noise)', Object.values(seams).every((e) => e < 0.35), seams);

// loudness: each mix rendered offline at the master's default 0.8 through a K-like weighting (38 Hz highpass, +4 dB over
// 1.5 kHz): loops as RMS over 1..3 s, one-shots as their loudest 0.4 s; old (no recordings) against new
const lv = await page.evaluate(async () => {
  const SR = 44100, out = {}, keep = Sound.sfx;
  const mk = (N) => {
    const off = new OfflineAudioContext(2, N, SR), RealAC = window.AudioContext; window.AudioContext = function () { return off; };
    Sound.ctx = null; Sound.sfxQ = []; Sound.unlock(); window.AudioContext = RealAC;
    Sound.master.gain.cancelScheduledValues(0); Sound.master.gain.value = 0.8; Sound.master.disconnect();
    const hp = off.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 38; hp.Q.value = 0.5;
    const hs = off.createBiquadFilter(); hs.type = 'highshelf'; hs.frequency.value = 1500; hs.gain.value = 4;
    const mg = off.createChannelMerger(2); Sound.master.connect(hp); hp.connect(hs); hs.connect(mg, 0, 0); Sound.master.connect(mg, 0, 1); mg.connect(off.destination); // (the left the weighted mix, the right as it plays: its peak)
    Sound._sea = null; Sound.aims = {}; Sound.vox = {}; Sound.buzzG = null; Sound.lasG = null; Sound._blasts = []; Sound._clangs = []; Sound._gunAt = 0;
    return off;
  };
  // a gun fired at its rate for a second (the render suspended at each round, the clock the render's)
  const burst = (off, rate, fire) => {
    for (let i = 0; i < rate; i++) off.suspend(Math.round((0.05 + i / rate) * SR / 128) * 128 / SR).then(() => {
      const pn = performance.now; performance.now = () => off.currentTime * 1000; try { fire(); } finally { performance.now = pn; } off.resume();
    });
  };
  const meas = async (name, f, real, shot) => {
    Sound.sfx = real ? keep : {};
    const secs = shot ? 1.5 : 3, off = mk(SR * secs); f(off);
    const rb = await off.startRendering(), d = rb.getChannelData(0), raw = rb.getChannelData(1), W = SR * 0.4;
    let s = 0, pk = 0, mm = 0, ws = 0;
    for (let i = 0; i < d.length; i++) {
      ws += d[i] * d[i]; if (i >= W) { ws -= d[i - W] * d[i - W]; mm = Math.max(mm, ws / W); }
      if (i >= SR) s += d[i] * d[i];
      pk = Math.max(pk, Math.abs(raw[i]));
    }
    const v = shot ? Math.sqrt(mm) : Math.sqrt(s / (d.length - SR));
    out[name + (real ? '' : '_old')] = { db: +(20 * Math.log10(v + 1e-9)).toFixed(1), pk: +pk.toFixed(2) };
  };
  for (const real of [false, true]) {
    for (const k of ['jet', 'prop', 'rotor', 'rocket', 'car', 'tank', 'drone']) await meas('eng_' + k, () => Sound.engine(1, 1, k, 0, true), real);
    await meas('eng_jet_idle', () => Sound.engine(0, 1, 'jet', 0, true), real);
    await meas('eng_jet_ab', () => Sound.engine(1, 1, 'jet', 1, true), real);
    await meas('eng_off', () => Sound.engine(0, 1, 'jet', 0, false), real);
    await meas('wind', () => Sound.wind(1), real);
    await meas('laser', () => Sound.laser(0.1), real);
    for (const [n, L] of [['diesel', { diesel: 1, rpm: 1, size: 0.5 }], ['turbine', { turbine: 1, rpm: 1, size: 1 }], ['petrol', { petrol: 1, rpm: 1, size: 0.08 }], ['hiss', { hiss: 1 }], ['gurgle', { gurgle: 1 }], ['ciws', { ciws: 1 }],
      ['arleyCiws', { turbine: 1, rpm: 1, hiss: 1, ciws: 1, size: 1 }], ['every', { diesel: 1, turbine: 1, rpm: 1, hiss: 1, gurgle: 1, ciws: 1, size: 1 }]]) await meas('sea_' + n, () => Sound.sea(L), real);
    for (const [n, f] of [['explode', () => Sound.explode()], ['cannon105', () => Sound.cannon(105, 0)], ['cannon30', () => Sound.cannon(30, 0)], ['blast4', () => Sound.blast(4, 0)], ['blast8', () => Sound.blast(8, 0)],
      ['boom', () => Sound.boom(1)], ['clang', () => Sound.clang(1, 0)], ['cat', () => Sound.cat(0)], ['trap', () => Sound.trap(0)], ['gun', () => Sound.gun(false)], ['click', () => Sound.click()], ['hit', () => Sound.hit()],
      // (the follow-up's: the warnings and tones, countermeasures, launches; a gun's burst as it fires every round)
      ['stall', () => Sound.stall()], ['beep', () => Sound.beep(1500)], ['beepLo', () => Sound.beep(520)], ['tone', () => Sound.tone(1250, 0.12, 0.06)], ['toneLo', () => Sound.tone(380, 0.12, 0.04)],
      ['alarm', () => Sound.alarm(true)], ['flare', () => Sound.flare()], ['chaff', () => Sound.chaff()], ['rocket', () => Sound.rocket()], ['smoke', () => Sound.smoke()], ['decoy', () => Sound.decoy()], ['splash', () => Sound.splash(2, 0)],
      ['mg', (off) => burst(off, 9, () => Sound.gun(false, 9))], ['rotary', (off) => burst(off, 55, () => Sound.gun(true, 55))]]) await meas('x_' + n, f, real, true);
  }
  Sound.sfx = keep; Sound.ctx = null; Sound.vox = {}; Sound._sea = null;
  return out;
});
if (process.env.LV) for (const k of Object.keys(lv).filter((k) => !k.endsWith("_old"))) console.log(k.padEnd(16), String(lv[k].db).padStart(7), lv[k + "_old"] ? String(lv[k + "_old"].db).padStart(7) : "", lv[k].pk);
const d = (k) => +(lv[k].db - lv[k + '_old'].db).toFixed(1);
const eng = ['jet', 'prop', 'rotor', 'rocket', 'car', 'tank', 'drone'];
ok(`each engine at full as loud as the old one (within -4..+2 dB: ${eng.map((k) => `${k} ${d('eng_' + k)}`).join(', ')})`, eng.every((k) => d('eng_' + k) >= -4 && d('eng_' + k) <= 2), lv);
ok(`a jet at full turned down after the play-test (${lv.eng_jet.db} dB, 2-6 dB under the old voice's ${lv.eng_jet_old.db}), its afterburner adding at most 3 dB (${lv.eng_jet_ab.db})`,
  d('eng_jet') <= -2 && d('eng_jet') >= -6 && lv.eng_jet_ab.db - lv.eng_jet.db <= 3);
ok(`a jet idles (${lv.eng_jet_idle.db} dB, 6-16 dB under full), its afterburner adds to it (${lv.eng_jet_ab.db} over ${lv.eng_jet.db}), an engine off is silent (${lv.eng_off.db})`,
  lv.eng_jet_idle.db < lv.eng_jet.db - 6 && lv.eng_jet_idle.db > lv.eng_jet.db - 16 && lv.eng_jet_ab.db > lv.eng_jet.db && lv.eng_off.db < -100);
const sea = ['diesel', 'turbine', 'petrol', 'hiss', 'gurgle', 'ciws'];
ok(`each ship voice as loud as its old one (within ±2.5 dB: ${sea.map((k) => `${k} ${d('sea_' + k)}`).join(', ')})`, sea.every((k) => Math.abs(d('sea_' + k)) <= 2.5));
ok(`the wind within 4 dB of the old (${d('wind')})`, Math.abs(d('wind')) <= 4);
const big = ['explode', 'cannon105', 'cannon30', 'blast4', 'blast8', 'boom', 'clang', 'cat', 'trap'];
ok(`the bangs as loud as the old ones (within ±4 dB: ${big.map((k) => `${k} ${d('x_' + k)}`).join(', ')})`, big.every((k) => Math.abs(d('x_' + k)) <= 4));
ok(`a gun, a click and a hit heard now, under the bangs (gun ${lv.x_gun.db}, click ${lv.x_click.db}, hit ${lv.x_hit.db}; an explosion ${lv.x_explode.db})`,
  [lv.x_gun, lv.x_click, lv.x_hit].every((x) => x.db > -50 && x.db < lv.x_explode.db - 8));
// the follow-up's: the warnings and tones a real beeper and a real cockpit's voice now, the countermeasures and launches
// recordings, each heard over its old voice (which was all but lost under an engine) and under an engine at full
const warn = ['stall', 'beep', 'beepLo', 'tone', 'toneLo', 'alarm'], fire = ['flare', 'chaff', 'rocket', 'smoke', 'decoy', 'splash'];
ok(`the warnings and tones from recordings, no quieter than the old ones and under an engine (${warn.map((k) => `${k} ${lv['x_' + k].db} (${d('x_' + k) > 0 ? '+' : ''}${d('x_' + k)})`).join(', ')})`,
  warn.every((k) => d('x_' + k) >= 0 && d('x_' + k) <= 12 && lv['x_' + k].db < lv.eng_tank.db - 8), lv);
ok(`flares, chaff, rockets, smoke, a ship's decoys and a shell's splash heard (${fire.map((k) => `${k} ${lv['x_' + k].db}`).join(', ')}: over -36 dB, under an engine at full)`,
  fire.every((k) => lv['x_' + k].db > -36 && lv['x_' + k].db < lv.eng_tank.db - 6));
ok(`a gun heard every round: a heavy MG's second at 9 a second (${lv.x_mg.db} dB; its old voice ${lv.x_mg_old.db}), a rotary gun's loop (${lv.x_rotary.db}); both under an explosion (${lv.x_explode.db})`,
  lv.x_mg.db > lv.x_gun.db && lv.x_mg.db < lv.x_explode.db - 6 && lv.x_rotary.db > -30 && lv.x_rotary.db < lv.x_explode.db - 4);
ok(`an anti-drone laser's hum as loud as its old whine (${d('laser')} dB)`, Math.abs(d('laser')) <= 4);
const pk = Object.entries(lv).filter(([k]) => !k.endsWith('_old')).map(([k, x]) => [k, x.pk]);
ok(`nothing new clips (every peak under 1 at the default volume; ship mixes ${lv.sea_every.pk}, ${lv.sea_arleyCiws.pk}, the biggest blast ${lv.x_blast8.pk})`, pk.every(([, p]) => p < 1), pk.filter(([, p]) => p >= 0.9));

// a flight: the engine's recording follows the craft (the Falcon a jet; a car its own), and leaving stops it
const fl = await page.evaluate(() => {
  const out = {};
  for (const t of Object.values(TEMPLATES)) {
    if (!['Falcon', 'Camel', 'Dune Buggy', 'Hummingbird', 'Bumble FPV', 'TK-72', 'Hopper', 'Catalyna Flying Boat'].includes(t.name)) continue;
    const rows = t.parts.map((r) => (Array.isArray(r) ? { type: r[0], x: r[1], y: r[2], rot: r[3] || 0, flip: r[1] < 0, ...(r[4] || {}) } : r));
    const ps = partsFromDesign(rows), v = new Vessel(ps, buildAdjacency(ps), EARTH); v.kind = t.kind; v.rebuildGroups();
    out[t.name] = Flight.engineKind(v);
  }
  return out;
}).catch((e) => ({ err: String(e) }));
const want = { Falcon: 'jet', Camel: 'prop', 'Dune Buggy': 'car', Hummingbird: 'rotor', 'Bumble FPV': 'drone', 'TK-72': 'tank', Hopper: 'rocket', 'Catalyna Flying Boat': 'prop' };
ok(`each stock craft's engine sound by what drives it (${JSON.stringify(fl)})`, Object.keys(want).every((k) => fl[k] === want[k]), fl);

// without the recordings (file://, or offline before they were cached) every voice is the old one, and nothing breaks
const fb = await page.evaluate(async () => {
  const keep = Sound.sfx; Sound.sfx = {};
  const off = new OfflineAudioContext(1, 44100, 44100), RealAC = window.AudioContext; window.AudioContext = function () { return off; };
  Sound.ctx = null; Sound.sfxQ = []; Sound.unlock(); window.AudioContext = RealAC; Sound.vox = {}; Sound.aims = {};
  Sound.engine(1, 1, 'jet', 1, true); Sound.wind(1); Sound.explode(); Sound.gun(false); Sound.cannon(105, 0); Sound.sea({ diesel: 1, rpm: 1 }); Sound.crackle(0); Sound.bell(2); Sound.buzz(0.05);
  const st = Sound.stall(); Sound.gun(true, 55); Sound.flare(); Sound.chaff(); Sound.rocket(); Sound.smoke(); Sound.decoy(); Sound.alarm(true); Sound.tone(1250, 0.1, 0.06); Sound.laser(0.05);
  const d = (await off.startRendering()).getChannelData(0); let s = 0; for (const x of d) s += x * x;
  const r = { rms: Math.sqrt(s / d.length), vox: Object.keys(Sound.vox).length, st };
  Sound.sfx = keep; Sound.ctx = null; Sound._sea = null; Sound.buzzG = null; Sound.lasG = null; Sound.vox = {};
  return r;
});
ok(`without the recordings the old voices play (${fb.rms.toFixed(3)} RMS), no recording voice is made (${fb.vox}) and the stall warning beeps every 0.35 s again (${fb.st})`, fb.rms > 0.01 && fb.vox === 0 && fb.st === 0.35);
// in a flight: the Zodiak's heavy MG (the follow-up's report: no sound) heard every round it fires, at its rate
await page.evaluate(async () => { await Render3D.load(); App.toBuild(); Builder.loadTemplate('zodiak'); Builder.changed(); store.set('rss.flight', null); App.launch(); });
await page.waitForFunction(() => Flight.running && Flight.active && Flight.active.kind === 'ship' && Flight.time > 0.5, null, { timeout: 180000 });
const zg = await page.evaluate(async () => {
  Render3D.skipDraw = true;
  const was = Sound.gun, calls = []; Sound.gun = function (big, rate) { calls.push([!!big, rate]); return was.call(this, big, rate); };
  const v = Flight.active, p = v.parts.find((q) => q.type === 'mgHeavy'), n0 = p.shots || 0;
  Flight.touchFire = true; Flight.fireTap = true;
  const t0 = Flight.time, w0 = performance.now(), f = () => new Promise((r) => requestAnimationFrame(r));
  while (Flight.time < t0 + 1.5 && performance.now() - w0 < 120000) await f();
  Flight.touchFire = false; await f(); Sound.gun = was; Render3D.skipDraw = false;
  return { rounds: (p.shots || 0) - n0, calls: calls.length, rate: calls[0] && calls[0][1], ctx: Sound.ctx && Sound.ctx.state };
});
ok(`the Zodiak's heavy MG heard every round (${zg.calls} sounds for ${zg.rounds} rounds, at ${zg.rate} a second)`, zg.rounds >= 8 && zg.calls === zg.rounds && zg.rate === 9, zg);
ok('no console errors', !errs.length, errs.slice(0, 6).join('\n'));
await b.close(); srv.close();
ok.done();
