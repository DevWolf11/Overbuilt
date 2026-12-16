'use strict';
// Sound: real recordings (the sounds update) over the old procedural voices, which stay as the fallback.

// The recordings (assets/sfx, built by tools/sfx/build.py from public-domain and CC0 recordings: assets/sfx/CREDITS.md).
// Every file is mono MP3. A loop's file is its loop with 0.1 s of itself either side (a cyclic pad), so whatever
// priming a decoder adds, a window of the loop's exact length (loops: its seconds) inside it plays seamlessly.
// Loaded after the first gesture, in the order below (the commonest first), one at a time; from file:// (no fetch of
// local files) or when they fail, every sound falls back to its procedural voice, as before the update.
const SFX = {
  dir: 'assets/sfx/', pad: 0.1,
  loops: { jet_lo: 5, jet_hi: 5, jet_ab: 3, prop: 5, rotor: 4.5, rocket: 5, car_lo: 1.8, car_hi: 5, tank_lo: 5, tank_hi: 5, drone: 5, wind: 5, fire: 4, diesel: 4, ferry: 5, outboard: 4, bow: 5, gurgle: 4, gatling: 1.4, hum: 4 },
  order: ['click', 'wind', 'gun', 'gun_big', 'autocan', 'ping1', 'ping2', 'ricochet', 'expl1', 'expl2', 'thud', 'hiss', 'jet_lo', 'jet_hi', 'jet_ab', 'prop', 'rotor', 'car_lo', 'car_hi', 'tank_lo', 'tank_hi', 'cannon1', 'cannon2',
    'rocket', 'ignite', 'drone', 'launch', 'expl3', 'blast', 'distant', 'boom', 'fire', 'bell1', 'bell2', 'arty1', 'arty2', 'diesel', 'ferry', 'outboard', 'bow', 'gurgle', 'gatling', 'clang1', 'clang2', 'splash',
    'beep', 'stall', 'flare', 'pop', 'klaxon', 'hum'],
  // a craft's engine (Flight.engineKind): its loops (lo, crossfaded to hi with the power; ab the afterburner's), their
  // pitch from idle to full (r0..r1), the loudness at full (vol), and how much of it an idle engine keeps (idle)
  engine: {
    jet: { lo: 'jet_lo', hi: 'jet_hi', ab: 'jet_ab', r0: 0.82, r1: 1.12, vol: 0.7, idle: 0.35, abv: 0.75 }, // (turned down after the play-test: too loud at full)
    prop: { lo: 'prop', r0: 0.72, r1: 1.12, vol: 1.15, idle: 0.4 },
    rotor: { lo: 'rotor', r0: 0.9, r1: 1.06, vol: 1.2, idle: 0.55 },
    rocket: { lo: 'rocket', r0: 0.9, r1: 1.05, vol: 1.32, idle: 0 },
    car: { lo: 'car_lo', hi: 'car_hi', r0: 0.85, r1: 1.35, vol: 1.21, idle: 0.3 },
    tank: { lo: 'tank_lo', hi: 'tank_hi', r0: 0.9, r1: 1.18, vol: 1.42, idle: 0.3 },
    drone: { lo: 'drone', r0: 0.8, r1: 1.3, vol: 0.99, idle: 0.3 },
  },
};

const Sound = {
  ctx: null,
  live: false, // a flight is under way: the engine and wind loops are wanted
  quietAt: 0,  // performance.now() once the last one-off sound (a click in the hangar) has played, and a little after
  unlock() {
    if (this.ctx) { this.settle(); return; }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = this.ctx = new AC();
      this.master = ctx.createGain();
      this.master.connect(ctx.destination);
      this.applyVolume();
      // brown noise buffer shared by everything
      const len = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; }
      this.noise = buf;
      const loop = (type, freq) => {
        const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
        const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq;
        const g = ctx.createGain(); g.gain.value = 0;
        src.connect(f); f.connect(g); g.connect(this.master);
        src.start(0, Math.random() * 1.5);
        return { f, g };
      };
      const e = loop('lowpass', 300); this.engFilter = e.f; this.engGain = e.g;
      const w = loop('bandpass', 700); this.windFilter = w.f; this.windGain = w.g;
      this.windFilter.Q.value = 0.6;
      this.settle();
      this.loadSfx();
    } catch (err) { this.ctx = null; }
  },
  // ---- the recordings ----
  sfx: {},      // name -> AudioBuffer (not tied to a context: a new one plays them too)
  sfxQ: null,   // the names still to load
  loadSfx() {
    if (this.sfxQ || !this.ctx || typeof fetch !== 'function' || /^file:/.test(location.protocol)) return;
    const ctx = this.ctx, Q = this.sfxQ = SFX.order.slice();
    let fails = 0;
    const decode = (ab) => new Promise((res, rej) => { const p = ctx.decodeAudioData(ab, res, rej); if (p && p.catch) p.catch(rej); });
    const next = () => {
      const n = Q.shift();
      if (!n || fails >= 3) return; // (three failures in a row: offline before they were cached; the voices stay procedural)
      fetch(SFX.dir + n + '.mp3').then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(r.status))).then(decode)
        .then((b) => { this.sfx[n] = b; fails = 0; }, () => { fails++; })
        .then(() => setTimeout(next, 20));
    };
    next();
  },
  has(...names) { for (const n of names) if (!this.sfx[n]) return false; return true; },
  // One recording, once: vol, and o.rate (its pitch and speed), o.at (s from now), o.lp (a lowpass, Hz: distance),
  // o.dur (cut short with a fade), o.off (s into it). False when it isn't loaded (the caller plays its old voice).
  play(n, vol = 1, o = {}) {
    const b = this.sfx[n], ctx = this.ctx;
    if (!ctx || !b) return false;
    const rate = o.rate || 1, at = Math.max(0, o.at || 0), t = ctx.currentTime + at, off = (SFX.loops[n] ? SFX.pad : 0) + (o.off || 0);
    const src = ctx.createBufferSource(); src.buffer = b; src.playbackRate.value = rate;
    const g = ctx.createGain(); g.gain.value = vol;
    let head = src;
    if (o.lp && o.lp < 16000) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = o.lp; src.connect(f); head = f; }
    head.connect(g); g.connect(this.master);
    let dur = (b.duration - off) / rate;
    if (o.dur && o.dur < dur) { dur = o.dur; g.gain.setValueAtTime(vol, t + dur * 0.55); g.gain.linearRampToValueAtTime(0.0001, t + dur); }
    src.start(t, off); src.stop(t + dur + 0.02);
    this.oneOff(at + dur);
    return true;
  },
  // one of several takes, at random (those loaded)
  pick(...names) { const ok = names.filter((n) => this.sfx[n]); return ok.length ? ok[(Math.random() * ok.length) | 0] : null; },
  // how a sound d m off is heard: its level (fall, 1/(1 + d/ref)), the air taking its top off (lp, Hz) and its delay (340 m/s)
  far(d, ref) { const fall = 1 / (1 + d / ref); return { fall, lp: 500 + 15500 * fall * fall, at: d / 340 }; },
  // A looping recording (an engine, the wind, the sea), made on first use and kept: its gain, pitch and lowpass glided
  // towards what is asked each frame. False when it isn't loaded. Asking 0 of one never made makes nothing.
  loop(key, n, gain, rate = 1, lp = 20000) {
    const V = this.vox || (this.vox = {});
    let v = V[key];
    if (!v) {
      if (!(gain > 0)) return !!this.sfx[n];
      const b = this.sfx[n], ctx = this.ctx;
      if (!ctx || !b) return false;
      const src = ctx.createBufferSource(); src.buffer = b; src.loop = true; src.loopStart = SFX.pad; src.loopEnd = SFX.pad + SFX.loops[n];
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp;
      const g = ctx.createGain(); g.gain.value = 0;
      src.connect(f); f.connect(g); g.connect(this.master);
      src.start(0, SFX.pad + Math.random() * SFX.loops[n]);
      v = V[key] = { src, f, g, n };
    }
    this.glide(key + 'g', v.g.gain, gain, 0.08, 1e-4);
    this.glide(key + 'r', v.src.playbackRate, rate, 0.12, 0.004);
    this.glide(key + 'f', v.f.frequency, lp, 0.12, 20);
    return true;
  },
  // The context only runs while something needs it: a flight under way, or a one-off sound for as long as it
  // plays. Otherwise, and whenever the game is out of sight, it is suspended, so a phone's audio can sleep.
  setLive(on) { this.live = !!on; this.settle(); },
  oneOff(dur) { this.quietAt = Math.max(this.quietAt, performance.now() + dur * 1000 + 3000); this.settle(); },
  settle() {
    const ctx = this.ctx;
    if (!ctx) return;
    clearTimeout(this.napT);
    const now = performance.now(), on = !document.hidden && (this.live || now < this.quietAt);
    if (on) {
      if (ctx.state !== 'running') ctx.resume().catch(() => {});
      if (!this.live) this.napT = setTimeout(() => this.settle(), this.quietAt - now + 20);
    } else if (ctx.state === 'running') { // (once the engine and wind have faded out; at once when hidden)
      this.napT = setTimeout(() => {
        if (document.hidden || !(this.live || performance.now() < this.quietAt)) ctx.suspend().catch(() => {});
      }, document.hidden ? 100 : 1000);
    }
  },
  // out of sight: fade out and sleep (the frames stop, so nothing else would turn the engine down); back: fade in
  onVisibility() {
    if (!this.ctx) return;
    if (document.hidden) this.master.gain.setTargetAtTime(0, this.ctx.currentTime, 0.02); else this.applyVolume();
    this.settle();
  },
  applyVolume() {
    if (!this.master) return;
    this.master.gain.setTargetAtTime(Settings.get('volume'), this.ctx.currentTime, 0.05);
  },
  // Glide a loop's parameter towards v, but only once v has moved more than eps from where it was last sent
  // (engine and wind are set every frame, mostly to what they already were)
  glide(k, param, v, tau, eps) {
    const A = this.aims || (this.aims = {});
    if (Math.abs(v - A[k]) <= eps) return;
    A[k] = v;
    param.setTargetAtTime(v, this.ctx.currentTime, tau);
  },
  // The player's engine: level 0..1 (the power it gives), air 0..1 (the air's density: thinner, quieter and duller), kind
  // (Flight.engineKind: jet, prop, rotor, rocket, car, tank, drone; none: the old noise), ab 0..1 (an afterburner lit),
  // idle (running but giving nothing: a jet at idle still whistles). With its recordings loaded, those; else the old noise.
  engine(level, air, kind, ab = 0, idle = false) {
    if (!this.ctx) return;
    const L = clamp(+level || 0, 0, 1), A = clamp(+air || 0, 0, 1), E = kind && SFX.engine[kind];
    const real = E && this.has(E.lo, E.hi || E.lo), V = this.vox || (this.vox = {});
    if (V.elo && (!real || V.elo.n !== E.lo)) { // (another kind of engine, or back to the old noise: drop the old loops)
      for (const k of ['elo', 'ehi', 'eab']) { const v = V[k]; if (v) { try { v.src.stop(); } catch (e) {} v.g.disconnect(); delete V[k]; for (const s of 'grf') if (this.aims) delete this.aims[k + s]; } }
    }
    if (real) {
      const on = L > 0 || idle, p = on ? E.idle + (1 - E.idle) * L : 0, g = p * E.vol * (0.25 + 0.75 * A), rate = E.r0 + (E.r1 - E.r0) * L;
      const lp = 700 + 15000 * A * A, hi = E.hi ? Math.sin(L * Math.PI / 2) : 0, lo = E.hi ? Math.cos(L * Math.PI / 2) : 1;
      this.loop('elo', E.lo, g * lo, rate, lp);
      if (E.hi) this.loop('ehi', E.hi, g * hi, rate, lp);
      if (E.ab) this.loop('eab', E.ab, clamp(+ab || 0, 0, 1) * E.vol * (E.abv || 1.1) * (0.25 + 0.75 * A), 0.95 + 0.1 * L, lp);
      this.glide('eg', this.engGain.gain, 0, 0.08, 1e-3);
      return;
    }
    const g = L * (0.25 + 0.75 * A) * 0.9;
    this.glide('eg', this.engGain.gain, g, 0.08, 1e-3);
    this.glide('ef', this.engFilter.frequency, 180 + 520 * L * (0.4 + 0.6 * A), 0.1, 0.5);
  },
  wind(k) {
    if (!this.ctx) return;
    k = clamp(+k || 0, 0, 1.5);
    if (this.loop('wind', 'wind', k * 0.33, 0.8 + 0.3 * k, 900 + 5000 * k)) { this.glide('wg', this.windGain.gain, 0, 0.15, 1e-3); return; }
    this.glide('wg', this.windGain.gain, k * 0.35, 0.15, 1e-3);
    this.glide('wf', this.windFilter.frequency, 400 + k * 900, 0.2, 0.5);
  },
  burst(dur, freq, vol, type = 'lowpass') {
    if (!this.ctx) return;
    this.oneOff(dur);
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this.noise;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t, Math.random()); src.stop(t + dur + 0.05);
  },
  // (each one-shot below plays its recording when it is loaded, else its old voice)
  ignite() { if (this.play('ignite', 0.52)) return; this.burst(0.5, 500, 0.9); this.burst(0.15, 2000, 0.3, 'highpass'); },
  // a stage or a store let go: the clamps' thud and a puff of the pneumatics
  separate() { if (this.has('thud', 'hiss')) { this.play('thud', 0.25, { rate: 1.3 }); this.play('hiss', 0.11, { dur: 0.45, rate: 1.4 }); return; } this.burst(0.25, 900, 0.9, 'bandpass'); },
  // [C5] A carrier's catapult shot: the shuttle's thump and the steam's hiss as it runs (2.2 s), or a ski jump's roar off
  // the ramp (jump); and a trap: the hook's thud on her deck and the wire paying out with a falling whine. Further off
  // (dist, m: her AI aircraft's, heard within 1.5 km) quieter and later (340 m/s).
  _far(dist, fn) {
    const d = Math.max(0, +dist || 0);
    if (!this.ctx || d > 1500) return;
    const fall = 1 / (1 + d / 200), late = d / 340, ctx = this.ctx, t = ctx.currentTime + late;
    const noise = (dur, type, f0, f1, vol, at = 0) => {
      const src = ctx.createBufferSource(); src.buffer = this.noise;
      const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(f0, t + at); f.frequency.exponentialRampToValueAtTime(f1, t + at + dur);
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t + at); g.gain.linearRampToValueAtTime(vol * fall, t + at + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t + at + dur);
      src.connect(f); f.connect(g); g.connect(this.master); src.start(t + at, Math.random()); src.stop(t + at + dur + 0.05);
    };
    const thump = (f0, f1, dur, vol, at = 0) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(f0, t + at); o.frequency.exponentialRampToValueAtTime(f1, t + at + dur);
      g.gain.setValueAtTime(0.0001, t + at); g.gain.linearRampToValueAtTime(vol * fall + 0.01, t + at + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + at + dur);
      o.connect(g); g.connect(this.master); o.start(t + at); o.stop(t + at + dur + 0.05);
    };
    this.oneOff(late + fn(noise, thump));
  },
  cat(dist = 0, jump = false) {
    const d = Math.max(0, +dist || 0);
    if (d <= 1500 && this.has('thud', 'hiss', 'jet_ab')) { // (the shuttle's slam and the steam behind it; the jump: a roar off the ramp)
      const H = this.far(d, 200);
      if (jump) { this.play('jet_ab', 0.8 * H.fall, { at: H.at, lp: H.lp, dur: 1.6 }); this.play('thud', 0.35 * H.fall, { at: H.at, rate: 0.6, lp: H.lp }); return; }
      this.play('thud', 0.9 * H.fall, { at: H.at, rate: 0.55, lp: H.lp }); this.play('hiss', 0.6 * H.fall, { at: H.at, lp: H.lp, rate: 0.8, dur: 2.2 });
      return;
    }
    this._far(dist, (noise, thump) => {
      if (jump) { noise(1.6, 'lowpass', 700, 160, 0.7); thump(70, 40, 0.5, 0.4); return 1.6; }
      thump(55, 30, 0.45, 0.9); noise(2.2, 'bandpass', 2600, 700, 0.45); noise(0.4, 'lowpass', 600, 120, 0.8); return 2.2;
    });
  },
  trap(dist = 0) {
    const d = Math.max(0, +dist || 0);
    if (d <= 1500 && this.has('thud', 'clang1', 'hiss')) { // (the hook slamming down, steel ringing, the wire's engine paying out)
      const H = this.far(d, 200);
      this.play('thud', 0.9 * H.fall, { at: H.at, rate: 0.7, lp: H.lp }); this.play('clang1', 0.35 * H.fall, { at: H.at + 0.03, rate: 0.75, lp: H.lp, dur: 1.2 });
      this.play('hiss', 0.25 * H.fall, { at: H.at + 0.1, rate: 0.6, lp: H.lp, dur: 1.4 });
      return;
    }
    this._far(dist, (noise, thump) => {
      thump(70, 35, 0.35, 0.9); noise(0.25, 'lowpass', 900, 150, 0.7); noise(1.4, 'bandpass', 1400, 300, 0.25, 0.08); return 1.5;
    });
  },
  explode() { const n = this.pick('expl1', 'expl2'); if (n && this.play(n, 0.85, { rate: 0.92 + 0.16 * Math.random() })) return; this.burst(1.6, 260, 1.6); this.burst(0.5, 1200, 0.5); },
  click() { if (this.play('click', 0.11, { rate: 0.95 + 0.1 * Math.random() })) return; this.burst(0.06, 2400, 0.25, 'highpass'); },
  // weapons: a gun's crack (a cannon's deeper), a missile's whoosh, the tick of a hit on metal
  // Asked every round (rate: the gun's rounds a second; without it, as before the follow-up, a shot now and then). A
  // rotary gun (40 a second and up) is one ripping loop held up by its rounds and gone 0.12 s after the last; any other
  // gun a shot a round, at most 24 a second however many guns fire (each a little quieter the faster they come).
  gun(big, rate) {
    const r = +rate || 0;
    if (r >= 40 && this.loop('gunl', 'gatling', 0.6, clamp(r / 55, 0.85, 1.15))) {
      const g = this.vox.gunl.g.gain, t = this.ctx.currentTime;
      if (this.aims) delete this.aims.gunlg;
      g.cancelScheduledValues(t); g.setTargetAtTime(0.6, t, 0.015); g.setTargetAtTime(0, t + 0.12, 0.05);
      this.oneOff(0.5);
      return;
    }
    if (r > 0) { const now = performance.now(); if (now - (this._gunAt || 0) < 1000 / 24) return; this._gunAt = now; }
    const k = r > 0 ? clamp(Math.sqrt(8 / r), 0.6, 1) : 1;
    if (this.play(big ? 'autocan' : this.pick('gun', 'gun_big') || 'gun', (big ? 0.29 : 0.21) * k, { rate: (big ? 1.05 : 1.15) + 0.1 * Math.random(), dur: big ? 0.5 : 0.3 })) return;
    this.burst(big ? 0.12 : 0.06, big ? 700 : 1400, (big ? 0.55 : 0.32) * k, 'bandpass');
  },
  // countermeasures and launches out of the craft (each with its old voice as the fallback): a flare cartridge's pop and
  // fizz, a chaff bundle's thump, a rocket off its rail, a smoke grenade's launcher, a ship's decoy rockets
  flare() { if (this.play('flare', 0.09, { rate: 0.95 + 0.1 * Math.random(), dur: 0.7 })) return; this.burst(0.2, 2400, 0.3, 'highpass'); },
  chaff() { if (this.play('pop', 0.15, { rate: 1.25 + 0.1 * Math.random() })) return; this.burst(0.15, 1100, 0.3, 'bandpass'); },
  rocket() { if (this.has('ignite', 'pop')) { this.play('pop', 0.12, { rate: 0.9 }); this.play('ignite', 0.2, { rate: 1.25 + 0.1 * Math.random(), dur: 0.9 }); return; } this.burst(0.25, 1200, 0.4, 'bandpass'); },
  smoke() { if (this.play('pop', 0.19, { rate: 0.85 + 0.1 * Math.random() })) return; this.burst(0.25, 700, 0.5, 'bandpass'); },
  decoy() { if (this.has('pop', 'flare')) { this.play('pop', 0.16, { rate: 0.75 }); this.play('flare', 0.12, { at: 0.05, rate: 0.85, dur: 0.8 }); return; } this.burst(0.25, 1200, 0.4, 'bandpass'); },
  missile() { if (this.play('launch', 0.3, { rate: 1.05 + 0.1 * Math.random(), dur: 2.6 })) return; this.burst(1.1, 900, 0.6, 'bandpass'); this.burst(0.3, 300, 0.5); },
  hit() { const n = this.pick('ping1', 'ping2', 'ricochet'); if (n && this.play(n, 0.09, { rate: 0.9 + 0.25 * Math.random(), dur: 0.35 })) return; this.burst(0.05, 3200, 0.3, 'highpass'); },
  // A tank gun's report: a blast of noise through a lowpass that closes, over a 60 Hz thump, deeper and longer the bigger
  // the gun (cal, mm). Further off (dist, m) it is quieter, duller (only the low end carries) and later: sound takes its
  // time, 340 m/s, so a far gun's flash comes first. Nothing past 2 km.
  cannon(cal, dist = 0) {
    const d = Math.max(0, +dist || 0);
    if (!this.ctx || d > 2000) return;
    const k = clamp((+cal || 75) / 100, 0.3, 1.6), fall = 1 / (1 + d / 150), late = d / 340, dur = 0.45 + 0.55 * k;
    { // (its recording: an autocannon under 40 mm, a tank gun to 125, a howitzer's or a naval gun's past it; deeper the bigger)
      const c = +cal || 75, n = c < 40 ? 'autocan' : c <= 125 ? this.pick('cannon1', 'cannon2') : this.pick('arty1', 'arty2');
      if (n && this.sfx[n]) { const H = this.far(d, 150); this.play(n, (0.25 + 0.6 * Math.min(1, k)) * (c < 40 ? 1.4 : c <= 125 ? 1.1 : 1.3) * H.fall + 0.02, { at: H.at, lp: H.lp, rate: clamp(1.25 - 0.3 * k, 0.7, 1.2) * (0.97 + 0.06 * Math.random()), dur: c < 40 ? 0.5 : undefined }); return; }
    }
    this.oneOff(dur + late);
    const ctx = this.ctx, t = ctx.currentTime + late;
    const src = ctx.createBufferSource(); src.buffer = this.noise;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass';
    f.frequency.setValueAtTime((1500 - 450 * k) * (0.3 + 0.7 * fall), t); f.frequency.exponentialRampToValueAtTime(110, t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.05 + 1.5 * k * fall, t + 0.006); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t, Math.random()); src.stop(t + dur + 0.05);
    const o = ctx.createOscillator(), og = ctx.createGain(); // (the thump)
    o.type = 'sine'; o.frequency.setValueAtTime(60, t); o.frequency.exponentialRampToValueAtTime(32, t + 0.35 + 0.2 * k);
    og.gain.setValueAtTime(0.0001, t); og.gain.linearRampToValueAtTime(0.9 * k * fall + 0.02, t + 0.01); og.gain.exponentialRampToValueAtTime(0.001, t + 0.4 + 0.25 * k);
    o.connect(og); og.connect(this.master); o.start(t); o.stop(t + 0.7 + 0.25 * k);
  },
  // A death's blast (the damage model's: a craft or a vehicle going up, death.js): a burst of noise through a lowpass
  // closing to 80 Hz over a 45 -> 25 Hz thump, deeper and longer the bigger it is (size, m). Further off (dist, m) it is
  // quieter, duller and later (340 m/s); heard to 8 km when it is big (6 m or more), else 3 km. At most three start in a
  // second (the rest are dropped: a missile shredding a jet is one bang, not ten).
  blast(size, dist = 0) {
    const d = Math.max(0, +dist || 0), s = +size || 0;
    if (!this.ctx || !(s > 0) || d > (s >= 6 ? 8000 : 3000)) return;
    const now = performance.now(), B = this._blasts || (this._blasts = []);
    while (B.length && now - B[0] > 1000) B.shift();
    if (B.length >= 3) return;
    B.push(now);
    const k = clamp(s / 4, 0.4, 2), fall = 1 / (1 + d / 400), late = d / 340, dur = 1.2 + 0.8 * k;
    { // (its recording: far off, a distant boom; a big one (6 m or more) an ammunition store going up; else a blast, deeper the bigger)
      const n = d > 1500 ? 'distant' : s >= 6 ? 'blast' : this.pick('expl3', 'expl2', 'expl1');
      if (n && this.sfx[n]) { const H = this.far(d, 400); this.play(n, (0.3 + 0.45 * k) * H.fall + 0.02, { at: H.at, lp: H.lp, rate: clamp(1.2 - 0.2 * k, 0.75, 1.15) * (0.96 + 0.08 * Math.random()) }); return; }
    }
    this.oneOff(dur + late);
    const ctx = this.ctx, t = ctx.currentTime + late;
    const src = ctx.createBufferSource(); src.buffer = this.noise;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass';
    f.frequency.setValueAtTime(900 * (0.3 + 0.7 * fall), t); f.frequency.exponentialRampToValueAtTime(80, t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.01 + 0.5 * k * fall, t + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t, Math.random()); src.stop(t + dur + 0.05);
    const o = ctx.createOscillator(), og = ctx.createGain(); // (the thump)
    o.type = 'sine'; o.frequency.setValueAtTime(45, t); o.frequency.exponentialRampToValueAtTime(25, t + 0.5 + 0.3 * k);
    og.gain.setValueAtTime(0.0001, t); og.gain.linearRampToValueAtTime(0.02 + 0.6 * k * fall, t + 0.015); og.gain.exponentialRampToValueAtTime(0.001, t + 0.6 + 0.4 * k);
    o.connect(og); og.connect(this.master); o.start(t); o.stop(t + 0.9 + 0.4 * k);
  },
  // A fire's crackle (the damage model's: a part of the player's craft burning, death.js): a 40 ms click of band-passed
  // noise, each at its own pitch, quiet (0.04), `at` s from now (death.js spaces them 0.15-0.35 s apart).
  crackle(at = 0) {
    if (!this.ctx) return;
    if (this.loop('fire', 'fire', 0.3, 1)) { // (the recording: a fire's loop, held up by each crackle asked and dying away 0.5 s after the last)
      const g = this.vox.fire.g.gain, t = this.ctx.currentTime;
      if (this.aims) delete this.aims.fireg;
      g.cancelScheduledValues(t); g.setTargetAtTime(0.3, t, 0.1); g.setTargetAtTime(0, t + 0.5 + Math.max(0, +at || 0), 0.35);
      this.oneOff(2);
      return;
    }
    const a = Math.max(0, +at || 0), dur = 0.04;
    this.oneOff(dur + a);
    const ctx = this.ctx, t = ctx.currentTime + a;
    const src = ctx.createBufferSource(); src.buffer = this.noise;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1200 + 2000 * Math.random(); f.Q.value = 1.5;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.04, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t, Math.random()); src.stop(t + dur + 0.02);
  },
  // The electronic tones (the seeker's growl and lock tone, the radar's chirps, the warnings' beeps) are a real one: a
  // recorded warning beeper's 1.1 kHz note (beep), played at the pitch asked (rate f/1110) and cut to the length asked.
  // Without it, the old oscillators: tone a sine, beep a square.
  BEEP_F: 1110,
  tone(f = 1000, dur = 0.12, vol = 0.05) {
    if (!this.ctx) return;
    if (this.play('beep', vol * 1.2, { rate: clamp(f / this.BEEP_F, 0.25, 2), dur: dur + 0.02 })) return;
    this.oneOff(dur);
    const ctx = this.ctx, t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.value = f;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.02);
  },
  beep(f = 880) {
    if (!this.ctx) return;
    if (this.play('beep', 0.094, { rate: clamp(f / this.BEEP_F, 0.25, 2), dur: 0.17 })) return;
    this.oneOff(0.18);
    const ctx = this.ctx, t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'square'; o.frequency.value = f;
    g.gain.setValueAtTime(0.06, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + 0.18);
  },
  // A plane's stall warning: the recorded voice of a real one (a cockpit's "STALL"); how long until the next (s). Without
  // the recording, the old 880 Hz beep, every 0.35 s.
  stall() { if (this.play('stall', 0.14)) return 1.1; this.beep(880); return 0.35; },
  // a ship's alarm for a torpedo coming (a klaxon's blare, the recording of a real one) or a missile (the warning beeps)
  alarm(torp) { if (torp && this.play('klaxon', 0.087)) return; this.beep(torp ? 640 : 1500); },
  // Sonic boom: the double crack of an N-wave (bow and tail shocks), then a rolling rumble.
  boom(k = 1) {
    if (!this.ctx) return;
    if (this.play('boom', 0.9 * k)) return;
    this.oneOff(1.8);
    const ctx = this.ctx, t = ctx.currentTime, sr = ctx.sampleRate;
    if (!this.nwave) {
      const len = Math.round(sr * 0.32), buf = ctx.createBuffer(1, len, sr), d = buf.getChannelData(0), n = Math.round(sr * 0.045);
      for (const at of [0, Math.round(sr * 0.13)]) for (let i = 0; i < n && at + i < len; i++) d[at + i] += (1 - (2 * i) / n) * (at ? 0.8 : 1);
      this.nwave = buf;
    }
    const src = ctx.createBufferSource(); src.buffer = this.nwave;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900;
    const g = ctx.createGain(); g.gain.value = 1.4 * k;
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t);
    this.burst(1.8, 140, 1.1 * k);
    this.burst(0.35, 600, 0.4 * k, 'bandpass');
  },
  // (the big update's drones) A hostile drone's buzz: one band-passed noise loop, made on first use, its gain the level
  // asked (0 stops it: drone.js asks 0.05·(1 − d/250) while one is within 250 m); and a detector's chirp on a new contact
  // (900 then 1200 Hz, 80 ms each)
  buzz(level) {
    if (!this.ctx) return;
    const k = clamp(+level || 0, 0, 0.2);
    if (this.loop('buzz', 'drone', k * 1.9, 0.95 + 2 * k, 2500 + 60000 * k)) { if (this.buzzG) this.glide('bz', this.buzzG.gain, 0, 0.1, 1e-4); return; }
    if (!this.buzzG) {
      if (!(k > 0)) return;
      const ctx = this.ctx, src = ctx.createBufferSource(); src.buffer = this.noise; src.loop = true;
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 420; f.Q.value = 6;
      const g = ctx.createGain(); g.gain.value = 0;
      src.connect(f); f.connect(g); g.connect(this.master); src.start(0, Math.random() * 1.5);
      this.buzzG = g; this.buzzF = f;
    }
    this.glide('bz', this.buzzG.gain, k, 0.1, 1e-4);
    this.glide('bf', this.buzzF.frequency, 380 + 400 * (k / 0.05), 0.2, 2);
  },
  chirp() { this.tone(900, 0.08, 0.06); setTimeout(() => this.tone(1200, 0.08, 0.06), 80); },
  // an anti-drone laser burning near the camera: its power plant's hum (a recorded transformer's, up an octave) or, without
  // it, a thin high whine (one oscillator, made on first use); 0 stops it
  laser(level) {
    if (!this.ctx) return;
    const k = clamp(+level || 0, 0, 0.1);
    if (this.loop('las', 'hum', k * 3.2, 1.9 + 3 * k, 6000)) { if (this.lasG) this.glide('ls', this.lasG.gain, 0, 0.05, 1e-4); return; }
    if (!this.lasG) {
      if (!(k > 0)) return;
      const ctx = this.ctx, o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sawtooth'; o.frequency.value = 2200; g.gain.value = 0;
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 2400; f.Q.value = 4;
      o.connect(f); f.connect(g); g.connect(this.master); o.start();
      this.lasG = g;
    }
    this.glide('ls', this.lasG.gain, k, 0.05, 1e-4);
  },
  // (the ships update, WP12) A ship's loops, made on first use, each glided to the level asked (ship.js sounds: the
  // player's ship, or one within 1.5 km of the view; null or 0: all of them to nothing): her diesels' throb (low noise
  // beaten by their firing pulse, quickening with their load: rpm 0..1), a gas turbine's roar and whine (rising with its
  // spool), an outboard's two-stroke buzz, the bow wave's hiss with her speed, flooding's gurgle (the bridge view), a
  // close-in gun's ripping buzz while it fires. size (0..1: a RIB's 330 kW to a destroyer's 80 MW) makes the engines
  // louder and lower. At full, a destroyer at flank (about -18 dB) is as present as a tank at full power (-17), a RIB a
  // little under it (-20), and the close-in gun beside the view as loud as either; with both her loops and the gun at full,
  // or every loop at once, the mix still peaks under 1 (test/browser/ship-flight.mjs measures them).
  // seaOn: any of them still playing (Flight.update keeps asking while so).
  seaOn: false,
  SEA_REC: { diesel: 1.48, turbine: 1.0, petrol: 1.4, hiss: 0.66, gurgle: 1.17, ciws: 1.2 }, // (each recording's gain at full: set by ear-equivalent loudness against the old voices, test/browser/sounds.mjs)
  SEA: { diesel: 1.6, turbine: 1.5, whine: 0.11, petrol: 0.24, hiss: 0.25, gurgle: 1.2, ciws: 1.0, gun: 0.4, sum: 2.6 }, // (each voice's gain at full; sum: theirs together at most)
  sea(L) {
    if (!this.ctx) { this.seaOn = false; return; }
    const ctx = this.ctx, G = this._sea || (this._sea = {}), on = !!L, K = this.SEA;
    const sz = on ? clamp(+L.size || 0, 0, 1) : G.sz || 0, big = 0.55 + 0.45 * sz, low = 1.25 - 0.5 * sz;
    G.sz = sz;
    const lv = (k, m) => (on ? clamp(+L[k] || 0, 0, 1) * m : 0);
    const want = { diesel: lv('diesel', big), turbine: lv('turbine', big), petrol: lv('petrol', big), hiss: lv('hiss', 1), gurgle: lv('gurgle', 1), ciws: lv('ciws', 1) }, rpm = on ? clamp(+L.rpm || 0, 0, 1) : 0;
    // (their gains together held to 2.6, a little under a destroyer's at flank with her gun firing (2.75): that peaked at
    // 0.93, and a CODAG at flank, flooding, the gun going, all of them at once, would clip)
    let sum = 0;
    for (const k in want) sum += want[k] * K[k];
    if (sum > K.sum) for (const k in want) want[k] *= K.sum / sum;
    // (the recordings: each voice its own loop when loaded, at the gain below (SEA_REC: as loud as its old voice), pitched
    // with her rpm; a voice whose recording isn't loaded keeps its old one)
    const RC = this.SEA_REC, nm = { diesel: sz >= 0.5 ? 'ferry' : 'diesel', turbine: 'jet_hi', petrol: 'outboard', hiss: 'bow', gurgle: 'gurgle', ciws: 'gatling' };
    const rr = { diesel: (0.75 + 0.55 * rpm) * low, turbine: (0.5 + 0.4 * rpm) * low, petrol: 0.7 + 0.6 * rpm, hiss: 1, gurgle: 1, ciws: 1 };
    const heard = want.diesel + want.turbine + want.petrol + want.hiss + want.gurgle + want.ciws > 0;
    for (const k in want) if (!G[k] && this.loop('sea' + k, nm[k], want[k] * RC[k], rr[k], k === 'turbine' ? 6000 : 20000)) want[k] = 0; // (played as a recording: its old voice is left unmade)
    if (!G.diesel && !G.turbine && !G.petrol && !G.hiss && !G.gurgle && !G.ciws && !(want.diesel + want.turbine + want.petrol + want.hiss + want.gurgle + want.ciws > 0)) { this.seaOn = heard; return; }
    // (white noise for the hiss and the gun: the shared brown noise has little above a kilohertz)
    const white = () => { if (!G.white) { const n = ctx.sampleRate * 2, b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1; G.white = b; } return G.white; };
    const out = (vol) => { const g = ctx.createGain(); g.gain.value = 0; const m = ctx.createGain(); m.gain.value = vol; g.connect(m); m.connect(this.master); return g; };
    const noise = (buf, type, f, q, to) => { const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true; const fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.value = f; if (q) fl.Q.value = q; src.connect(fl); fl.connect(to); src.start(0, Math.random() * 1.5); return fl; };
    const osc = (type, f, to) => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; o.connect(to); o.start(); return o; };
    const lfo = (target, f, depth, type = 'sine') => { const d = ctx.createGain(); d.gain.value = depth; osc(type, f, d); d.connect(target); return d; };
    if (want.diesel > 0 && !G.diesel) { // (low noise through a pulse at the firing rate)
      const g = out(K.diesel), amp = ctx.createGain(); amp.gain.value = 0.55; amp.connect(g);
      const f = noise(this.noise, 'lowpass', 160, 0.9, amp), d = ctx.createGain(); d.gain.value = 0.45; const o = osc('sine', 4, d); d.connect(amp.gain);
      G.diesel = { g, f, o };
    }
    if (want.turbine > 0 && !G.turbine) { // (a roar of air through it, and the compressor's whine over it)
      const g = out(K.turbine), f = noise(this.noise, 'bandpass', 500, 0.7, g), wf = ctx.createBiquadFilter(); wf.type = 'bandpass'; wf.frequency.value = 1400; wf.Q.value = 6;
      const wg = ctx.createGain(); wg.gain.value = K.whine / K.turbine; wf.connect(wg); wg.connect(g);
      G.turbine = { g, f, o: osc('sawtooth', 700, wf), wf };
    }
    if (want.petrol > 0 && !G.petrol) { // (two outboards' two-stroke buzz, a hair apart, through a lowpass that opens with the throttle)
      const g = out(K.petrol), f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900; f.Q.value = 2; f.connect(g);
      G.petrol = { g, f, o: osc('sawtooth', 60, f), o2: osc('sawtooth', 60.7, f) };
    }
    if (want.hiss > 0 && !G.hiss) { const g = out(K.hiss); G.hiss = { g, f: noise(white(), 'bandpass', 1800, 0.45, g) }; }
    if (want.gurgle > 0 && !G.gurgle) { const g = out(K.gurgle), f = noise(this.noise, 'bandpass', 420, 4, g); lfo(f.frequency, 3.3, 160, 'triangle'); G.gurgle = { g, f }; }
    if (want.ciws > 0 && !G.ciws) { // (a gun firing 75 rounds a second: noise and a growl, chopped by a square wave at that rate)
      const g = out(K.ciws), amp = ctx.createGain(); amp.gain.value = 0.5; amp.connect(g); lfo(amp.gain, 75, 0.5, 'square');
      noise(white(), 'bandpass', 1000, 0.7, amp);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420; const lg = ctx.createGain(); lg.gain.value = K.gun / K.ciws; lp.connect(lg); lg.connect(amp); osc('sawtooth', 75, lp);
      G.ciws = { g };
    }
    for (const k in want) if (G[k]) this.glide('sea' + k, G[k].g.gain, want[k], k === 'ciws' ? 0.03 : 0.25, 1e-4);
    if (G.diesel) { this.glide('seadf', G.diesel.f.frequency, (110 + 230 * rpm) * low, 0.4, 1); this.glide('seadl', G.diesel.o.frequency, (2.5 + 8 * rpm) * low, 0.4, 0.05); }
    if (G.turbine) { this.glide('seatr', G.turbine.f.frequency, (380 + 520 * rpm) * low, 0.6, 2); this.glide('seatf', G.turbine.o.frequency, (500 + 1500 * rpm) * low, 0.6, 2); this.glide('seatb', G.turbine.wf.frequency, (1000 + 3000 * rpm) * low, 0.6, 2); }
    if (G.petrol) { const f = (45 + 125 * rpm) * low; this.glide('seapo', G.petrol.o.frequency, f, 0.3, 0.5); this.glide('seapp', G.petrol.o2.frequency, f * 1.012, 0.3, 0.5); this.glide('seapf', G.petrol.f.frequency, 700 + 1800 * rpm, 0.3, 5); }
    this.seaOn = heard;
  },
  // the engine-order telegraph's bell: n strokes of a small brass bell (three partials, a quick decay), 0.2 s apart
  bell(n = 1) {
    if (!this.ctx) return;
    if (this.play(n >= 2 ? 'bell2' : 'bell1', 0.2)) { for (let i = 2; i < n; i++) this.play('bell1', 0.2, { at: 0.3 * i }); return; }
    const ctx = this.ctx;
    this.oneOff(0.2 * n + 0.9);
    for (let i = 0; i < n; i++) {
      const t = ctx.currentTime + 0.2 * i;
      for (const [f, v, d] of [[1180, 0.07, 0.8], [2710, 0.035, 0.45], [4020, 0.02, 0.25]]) {
        const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine'; o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
        o.connect(g); g.connect(this.master); o.start(t); o.stop(t + d + 0.05);
      }
    }
  },
  // a torpedo out of its tube (a puff of air and a splash; dropped from a plane: the splash), dist m from the camera:
  // quieter, duller and later (340 m/s) further off
  torpedo(dist = 0, drop = false) {
    const d = Math.max(0, +dist || 0);
    if (!this.ctx || d > 2000) return;
    const fall = 1 / (1 + d / 200), late = d / 340, ctx = this.ctx, t = ctx.currentTime + late;
    if (this.has('hiss', 'splash')) { // (the tube's blast of air, then the splash; a dropped one: the splash)
      const H = this.far(d, 200);
      if (!drop) this.play('hiss', 0.3 * H.fall, { at: H.at, lp: H.lp, rate: 1.2, dur: 0.4 });
      this.play('splash', 0.33 * H.fall, { at: H.at + (drop ? 0 : 0.35), lp: H.lp, rate: drop ? 0.85 : 1 });
      return;
    }
    this.oneOff(1 + late);
    const hit = (dt, dur, f, type, vol) => { const src = ctx.createBufferSource(); src.buffer = this.noise; const fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.value = f; const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t + dt); g.gain.linearRampToValueAtTime(vol * fall, t + dt + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + dt + dur); src.connect(fl); fl.connect(g); g.connect(this.master); src.start(t + dt, Math.random()); src.stop(t + dt + dur + 0.05); };
    if (!drop) hit(0, 0.3, 380, 'lowpass', 0.7);
    hit(drop ? 0 : 0.35, 0.6, 1500, 'bandpass', 0.35);
  },
  // a column of water (a naval shell into the sea, a torpedo's burst), k its size (0.5..6), dist m from the camera: the
  // splash's recording, bigger lower and longer, quieter and later further off (nothing past 2.5 km); and a craft
  // ditching (k 3, beside it). Unheard before the sounds follow-up.
  splash(k = 1, dist = 0) {
    const d = Math.max(0, +dist || 0), s = clamp(+k || 1, 0.5, 6);
    if (!this.ctx || d > 2500) return;
    const H = this.far(d, 150 + 60 * s);
    if (this.play('splash', (0.1 + 0.05 * s) * H.fall, { at: H.at, lp: H.lp, rate: clamp(1.15 - 0.08 * s, 0.6, 1.1) })) return;
    this.burst(0.4 + 0.1 * s, 900, (0.15 + 0.05 * s) * H.fall, 'bandpass');
  },
  // a hull holed: a deep clang of steel (inharmonic low partials and a crack of noise), k its size (0.2..2), dist m from the
  // camera (quieter and later further off; ship.js asks within 1.5 km, nothing past 3 km whoever asks); at most three a second
  clang(k = 1, dist = 0) {
    const d = Math.max(0, +dist || 0);
    if (!this.ctx || d > 3000) return;
    const now = performance.now(), B = this._clangs || (this._clangs = []);
    while (B.length && now - B[0] > 1000) B.shift();
    if (B.length >= 3) return;
    B.push(now);
    const s = clamp(+k || 1, 0.2, 2), fall = 1 / (1 + d / 250), late = d / 340, ctx = this.ctx, t = ctx.currentTime + late;
    { const n = this.pick('clang1', 'clang2'), H = this.far(d, 250); if (n && this.play(n, 0.65 * H.fall * (0.5 + 0.5 * s), { at: H.at, lp: H.lp, rate: 0.75 - 0.12 * s })) return; }
    this.oneOff(1.4 + late);
    for (const [f, v, dur] of [[72, 0.5, 1.1], [117, 0.3, 0.8], [191, 0.18, 0.55], [305, 0.08, 0.35]]) {
      const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'triangle'; o.frequency.value = f * (1.15 - 0.15 * (s / 2));
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v * fall * (0.5 + 0.5 * s), t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.05);
    }
    const src = ctx.createBufferSource(); src.buffer = this.noise; const fl = ctx.createBiquadFilter(); fl.type = 'bandpass'; fl.frequency.value = 900; fl.Q.value = 0.8;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.3 * fall, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    src.connect(fl); fl.connect(g); g.connect(this.master); src.start(t, Math.random()); src.stop(t + 0.15);
  },
  chime() {
    if (!this.ctx) return;
    if (this.play('bell1', 0.35, { rate: 1.5 })) return; // (a small bell, up a fifth)
    this.oneOff(0.9);
    const ctx = this.ctx, t = ctx.currentTime;
    [660, 880, 1320].forEach((f, i) => {
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = f;
      const g = ctx.createGain(); g.gain.setValueAtTime(0, t + i * 0.09);
      g.gain.linearRampToValueAtTime(0.18, t + i * 0.09 + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.09 + 0.6);
      o.connect(g); g.connect(this.master); o.start(t + i * 0.09); o.stop(t + i * 0.09 + 0.7);
    });
  },
};
for (const ev of ['pointerdown', 'keydown']) window.addEventListener(ev, () => Sound.unlock(), { passive: true });
document.addEventListener('visibilitychange', () => Sound.onVisibility());
