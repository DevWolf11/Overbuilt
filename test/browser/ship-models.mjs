// The ships' detailed models in the page (WP16, docs/ships/WP16.md; the models' contract is parts3d.js's region "ships:
// models' contract", checked part by part in Node by test/ship-models.test.js).
//   node test/browser/ship-models.mjs                 the checks (a few minutes):
//     1  the hangar: every stock ship built (Builder, Render3D's hangar view) with no console error; her VesselMesh's every
//        ship mesh carrying its runs, the range hooks on exactly the classed ones (none today; a package's once it lands);
//        the context worked out (the Arley aegis, her after deckhouse carrying the boats, the Olivar's forward fire-control
//        radar the egg); X-ray on and off
//     2  the blueprint and World's 2D view: drawing a ship, the 2D art sees PartPaint.ship (her context and name), null
//        after it (a part's art throwing too) and for a jet drawn next
//     3  an old jet (FS-16) and tank (TK-34): their meshes' geometry hashed before any ship was built and after every one
//        was (their models built afresh): identical
//     4  at sea: the Arley on a Calm sea, drawn by her own camera: no error, her VesselMesh with her context
//   node test/browser/ship-models.mjs --shots <dir> [--ships arley,cyclon] [--only hangar,sea,phone,parts,pairs]
//     WP16 §9's pictures, the same for every package: High unless named, Calm, noon, the render bench's open sea (e -1344,
//     z 3967, yaw 0.5), a desktop at 1280 × 720 (device scale 1) and phones at 390 × 844, DPR 1.75 (the game's High cap):
//       part-<key>.png (each ship part alone in the hangar, three-quarter from the bow, 960 × 540) and sheet-<tab>.png;
//       with --ctx, each part also in the contexts given (its model's CTX_USE fields only, a set at most once a part):
//       --ctx 'stealth;egg=0;aegis,nb=15' (sets split by ';', fields by ',', a bare field true) or --ctx all (every
//       variant of its row: true and false for stealth, aegis, bay, egg; nb 0 and 15): part-<key>@<fields>.png
//       hangar-<k>-{bow,stern,zoom}; sea-<k>-{30,200,1500,chase,weapons,bridge,aft,game,chase-low};
//       phone-<k>-{game,chase,chase-low}; pair-<k>-{merged,rigs} (a paused frame, the sea's clock held, with the ship layer
//       merged and not: once WP16a's step 2 has its switch, Render3D.shipMerge; until then pair-<k>-rigs alone)
//     and shots.tsv beside them: each picture's name and every ship's tier in it (Render3D.info().ships once WP16a's
//     step 2 reports them; until then estimated: k = CSS px per metre at her nearest point, kd = k × the pixel ratio,
//     §6.1's thresholds, marked est)
//     5  [WP16a a2] the ship layer at sea: the same paused frame merged and by her rigs alone (every stock ship at her chase,
//        300 m and 1.5 km on a desktop High; the Arley, Vizby and Cyclon on a phone High and Low and a desktop Low) within
//        0.01 % of its pixels; fewer GL draws; her tier where the camera is put for it, and WP16 §6.3's table as measured
//        (her draws, shadow draws, triangles and bytes at T0-T3: logged, and a2-table.json in --a2-out, default the OS temp
//        dir); the hysteresis as the camera creeps; a tap on merged parts; a part shot off; a wreck baked at T3 and T1; a
//        cold load's prewarm and the hangar's rebuild; a stub on a 4× slowed CPU; memory over a dozen arrivals (--no-a2:
//        skipped; --a2-only: this section alone)
//   --shots ... --only tiers ([WP16a a2]): a fleet tinted by tier (Render3D.shipTint) from 30 m, 300 m, 1 km and 3 km on a
//     desktop and a phone (tiers-<sea|phone>-<m>), and the Arley from a camera creeping out (tiers-creep-<n>)
//   node test/browser/ship-models.mjs --compare <dirA> <dirB> [--sheets <dir>] [--max 0.0001]
//     every picture of dirA also in dirB: the share of its pixels differing by more than 2/255 (fails past --max; a
//     picture of A missing in B fails too: a --shots run that died part way, a renamed shot); --sheets writes each pair
//     side by side (A left, B right)
// ROOT=<another checkout> serves that checkout's game (the "before" pictures from a commit this script didn't exist in).
// Times on Flight.time, never the wall clock: every picture is drawn with the flight paused at noon (the sea's waves on
// Flight.time, its ripples held: they drift only on frames drawn unpaused), her own camera's after half a second of her
// flight in fixed steps, so the ships themselves come out the same on every run. The hangar's pictures match within
// --compare's 0.01 % (two runs of one tree: 0.0063 % at most), and so does every part's own model in its picture; the
// floor's grid under a part alone can come out a little shifted from run to run (two full runs of one tree: 5 of 59
// parts, 0.5-9 % of their pixels, every one on the grid's lines, the part's own pixels identical). The sea's, the phones'
// and the pairs' still vary a little with how loaded the machine is (0-4.5 % of their pixels between two runs hours
// apart), never on a ship's hull or superstructure: the far shore's detail at the horizon, funnel smoke, the HUD's minimap
// and crew label (her own camera); a turning radar's angle no longer ([WP16a a2]: draw() sets every turning radar, rotor
// and prop back to rest before a picture, since warm() draws as many frames as the background work needs, which differs
// between trees). So read a FAIL there with --sheets (WP16a a1's base and head: every differing pixel was one of those).
// No console errors
// (App.frame swallows them).
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { launch, serve, watch, openGame, checks } from '../lib/browser.mjs';

const args = process.argv.slice(2), opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
const SKIP5 = args.includes('--no-a2'), ONLY5 = args.includes('--a2-only'), OUT5 = opt('--a2-out') || path.join(os.tmpdir(), 'ship-models-a2'); // ([WP16a a2] section 5's table and pictures)
const SHIPS = ['zodiak', 'higgens', 'cyclon', 'pegazus', 'osca', 'vizby', 'olivar', 'arley'];
const SEA = { e: -1344, z: 3967, yaw: 0.5 }, T_NOON = 70500;
// how long one picture may take: a 1280 × 720 frame in software WebGL on a machine other runs share took over 4 minutes
// once (the run died 9 pictures in); a slow picture is the same picture, so wait for it
const SHOT_MS = 900000;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

// ---------------------------------------------------------------------------------------------------- page helpers
// (look.mjs's and parts2.mjs's from WP16's research, unchanged in what they frame)
const HELPERS = () => {
  window.__hg = {
    clean() { // the builder's panels hidden, the 3D view the whole window
      let st = document.getElementById('__look'); if (!st) { st = document.createElement('style'); st.id = '__look'; document.head.appendChild(st); }
      st.textContent = '#build-ui{display:none!important} #toast, .toast{display:none!important}';
      Builder.area = { w: innerWidth, h: innerHeight, cx: innerWidth / 2, cy: innerHeight / 2 };
      Builder.viewArea = function () { return { w: innerWidth, h: innerHeight, cx: innerWidth / 2, cy: innerHeight / 2 }; };
    },
    frames(n = 40) { for (let i = 0; i < n; i++) Render3D.renderBuilder(Builder, 0.1, true); },
    allIn() { Builder.attached = new Set(Builder.parts.map((p) => p.id)); },
    load(design, quick) { // a template key, or a design { name, kind, parts }
      if (typeof design === 'string') Builder.loadTemplate(design); else Builder.loadDesign(design);
      Builder.xray = false; this.clean(); Builder.fitView(); this.allIn();
      Render3D.renderBuilder(Builder, 0.1, true); Render3D.resetCamera(true); this.frames(quick ? 2 : 30);
      return { n: Builder.parts.length, scale: Builder.cam.scale };
    },
    view(yaw, pitch, zoom = 1, focus = null, quick = false) { // yaw: 0 broadside from starboard, + toward the bow; focus: a part-space point to centre
      Builder.fitView(); Builder.cam.scale *= zoom; this.allIn();
      Render3D.resetCamera(true); Render3D.orbitBy((0.5 - yaw) / 0.006, (pitch - 0.16) / 0.006);
      this.frames(quick ? 12 : 40);
      if (focus) for (let k = 0; k < 4; k++) {
        const s = Render3D.designToScreen(focus[0], focus[1], focus[2] || 0);
        if (!s) break;
        Render3D.panBy(-(s.x - innerWidth / 2), -(s.y - innerHeight / 2)); this.frames(20);
      }
      this.allIn(); this.frames(quick ? 1 : 10);
    },
    part(k, yaw, pitch, zoom, cx) { // (parts2.mjs) one part alone, settled with big steps; cx: the context its model is built in (WP16a's --ctx: Parts3D._ship.CTX_FORCE, the hangar's own build)
      const d = PARTS[k], rot = d.aim && d.weapon ? 3 : 0;
      Parts3D._ship.CTX_FORCE.on = cx || null;
      Builder.loadDesign({ name: k, kind: 'ship', parts: [{ type: k, x: 0, y: 0, rot, flip: false }] });
      Builder.xray = false; this.clean();
      Builder.fitView(); Builder.cam.scale *= zoom || 1; this.allIn();
      Render3D.resetCamera(true); Render3D.orbitBy((0.5 - yaw) / 0.006, (pitch - 0.16) / 0.006);
      for (let i = 0; i < 4; i++) Render3D.renderBuilder(Builder, 0.6, true);
      this.allIn(); Render3D.renderBuilder(Builder, 0.016, true);
      Parts3D._ship.CTX_FORCE.on = null;
      return { name: d.name, w: d.w, h: d.h, depth: d.depth, shape: d.shape, style: d.style || '', use: Parts3D._ship.ctxUse(d) };
    },
    // the context sets a part is shot in (--ctx): only the fields its model's CTX_USE row lists, each set once
    ctxSets(k, spec) {
      const F = Parts3D._ship.ctxUse(PARTS[k]) || [], out = [], seen = new Set();
      if (!F.length) return out;
      let sets = [];
      if (spec === 'all') { sets = [{}]; for (const f of F) sets = sets.flatMap((o) => (f === 'nb' ? [0, 15] : f === 'bay' || f === 'egg' ? [0, 1] : [false, true]).map((v) => ({ ...o, [f]: v }))); }
      else sets = spec.split(';').map((s) => Object.fromEntries(s.split(',').filter(Boolean).map((f) => { const [n, v] = f.split('='); return [n.trim(), v == null ? true : v === 'true' ? true : v === 'false' ? false : +v]; })));
      for (const s of sets) { const o = Object.fromEntries(Object.entries(s).filter(([f]) => F.includes(f))); if (!Object.keys(o).length) continue; const lab = Object.entries(o).map(([f, v]) => f + (v === true ? '' : v === false ? '0' : v)).join(','); if (seen.has(lab)) continue; seen.add(lab); out.push({ cx: o, lab }); }
      return out;
    },
  };
  window.__sea = {
    start(key, place, T) {
      store.set('rss.flight', null);
      if (typeof Ship !== 'undefined') Ship.setSea('calm');
      const t = TEMPLATES[key], tp = { name: t.name, kind: t.kind, parts: templateRows(t) };
      App.showScene('flight');
      Flight.start(tp, place ? { place } : undefined);
      Flight.paused = true; Flight.time = T;
      Render3D.setVisible(true);
      return { kind: Flight.active.kind, name: Flight.active.name, n: Flight.active.parts.length };
    },
    async warm(min = 60) {
      Render3D.skipDraw = true;
      let n = 0, quiet = 0;
      for (; n < 4000; n++) {
        Flight.updateCamera(); Render3D.renderFlight(Flight, 1 / 60, true);
        quiet = !Render3D.bench.busy() ? quiet + 1 : 0;
        if (n >= min && quiet >= 30) break;
        if ((n & 31) === 31) await new Promise((r) => setTimeout(r, 0));
      }
      Render3D.skipDraw = false;
      return n;
    },
    hud(on) {
      let st = document.getElementById('__look'); if (!st) { st = document.createElement('style'); st.id = '__look'; document.head.appendChild(st); }
      st.textContent = on ? '' : '#flight-ui, #view, #toast, .toast, #gmap, #hint {display:none!important}';
    },
    size(v) { const B = v.bounds; return { L: B.maxX - B.minX, H: B.maxY - B.minY, D: (B.maxZ != null ? B.maxZ - B.minZ : 0) }; },
    // a free camera: eye from target t (part space) along az (0 = from the bow, 90 = from starboard, 180 = from astern), el up, at dist
    cam(t, az, el, dist) {
      const v = Flight.active, a = (az * Math.PI) / 180, e = (el * Math.PI) / 180;
      const ex = t[0] + Math.cos(a) * Math.cos(e) * dist, ez = t[2] + Math.sin(a) * Math.cos(e) * dist;
      const at = v.toWorld(ex, t[1], ez), lk = v.toWorld(t[0], t[1], t[2] || 0), r = Math.hypot(v.x, v.y, v.z);
      const up = Math.sin(e) * dist;
      at.x += (v.x / r) * up; at.y += (v.y / r) * up; at.z += (v.z / r) * up;
      Flight.impactCam = { at: { x: at.x, y: at.y, z: at.z }, look: { x: lk.x, y: lk.y, z: lk.z }, until: 1e15, t0: 0 };
    },
    free() { Flight.impactCam = null; document.body.classList.remove('impactcam'); },
    // (every turning radar, rotor and prop of every craft set back to its rest angle first: their angle grows by a step
    // every frame drawn, and warm() draws as many frames as the background work needs, which differs between two trees,
    // so without this a picture's radar would face wherever that run left it; after it, n frames on from rest)
    draw(n = 6) {
      for (const v of Flight.vessels || []) {
        const vm = Render3D.meshOf(v);
        if (vm && vm.list) for (const rig of vm.list) {
          if (typeof rig.fspin === 'number') rig.fspin = 0; // (props, rotors, the Rotodome)
          if (rig.antenna) rig.antenna.rotation.y = 0; // (a search radar's antenna)
          if (rig.shScrew) rig.shScrew.rotation.x = 0; // (a ship's screw)
          if (rig.nvSpin) rig.nvSpin.rotation.x = 0; // (a close-in gun's barrels)
        }
      }
      for (let i = 0; i < n; i++) { Flight.updateCamera(); Render3D.renderFlight(Flight, 1 / 60, true); }
    },
    // her own camera as she launched: the flight run n steps of 1/60 s (the same steps on every run, never the wall
    // clock), each frame drawn paused: the water's ripples drift only on frames drawn unpaused (render3d: S.waterT), so
    // every sea picture of a run, whatever ships it takes and in whatever order, has the ripples where the first has them
    play(n = 30) {
      Render3D.skipDraw = true;
      try { for (let i = 0; i < n; i++) { Flight.paused = false; Flight.update(1 / 60); Flight.paused = true; Flight.updateCamera(); Render3D.renderFlight(Flight, 1 / 60, true); } }
      finally { Flight.paused = true; Render3D.skipDraw = false; }
      this.draw(2);
    },
    // every ship's tier in this picture: Render3D.info().ships (WP16a's step 2) or an estimate (est): k, CSS px per metre at
    // her nearest point, from how many pixels a metre at her middle spans and her size (§6.1); kd = k × the pixel ratio
    tiers() {
      const I = Render3D.info() || {}, high = Settings.high, out = {};
      if (I.ships) return { from: 'info', ships: I.ships };
      const pr = I.pixelRatio || 1, H = innerHeight, f = H / (2 * Math.tan((25 * Math.PI) / 180));
      for (const v of Flight.vessels || []) {
        if (!v || !v.parts || !v.parts.some((p) => p.def.ship)) continue;
        const bp = bodyPos(v.body, Flight.time), c = v.toWorld(v.com.x, v.com.y, v.com.z || 0), r = Math.hypot(v.x, v.y, v.z) || 1;
        const P0 = Render3D.project(bp.x + c.x, bp.y + c.y, c.z), P1 = Render3D.project(bp.x + c.x + v.x / r, bp.y + c.y + v.y / r, c.z + v.z / r);
        if (P0.behind) continue;
        const kc = Math.hypot(P1.x - P0.x, P1.y - P0.y), dist = kc > 0 ? f / kc : Infinity, S2 = this.size(v), ext = Math.max(S2.L, S2.H, S2.D);
        const k = f / Math.max(1, dist - ext / 2), kd = k * pr;
        const tier = high ? (kd >= 20 ? 'T0' : k >= 2 ? 'T1' : k >= 0.7 ? 'T2' : 'T3') : (k >= 3 ? 'T1' : k >= 1.1 ? 'T2' : 'T3');
        out[(v.name || 'ship') + (v === Flight.active ? '*' : '')] = { tier, k: +k.toFixed(2), kd: +kd.toFixed(2), dist: Math.round(dist) };
      }
      return { from: 'est', ships: out };
    },
  };
  // [WP16a a2] the ship layer: WebGL draws counted by pass (as render-bench's), the layers settled, a frame's pixels, the
  // camera placed for a tier, her info
  window.__sl = {
    spy() {
      if (window.__slSpy) return;
      window.__slSpy = true;
      const P = WebGL2RenderingContext.prototype, fb = P.bindFramebuffer, de = P.drawElements, da = P.drawArrays, dei = P.drawElementsInstanced, dai = P.drawArraysInstanced;
      let cur = null;
      P.bindFramebuffer = function (t, f) { if (t === this.FRAMEBUFFER || t === this.DRAW_FRAMEBUFFER) cur = f; return fb.call(this, t, f); };
      const add = (gl, n, i) => { const C = window.__pass; if (!C) return; let k = 'canvas'; if (cur) { const v = gl.getParameter(gl.VIEWPORT); k = v[2] === 2048 && v[3] === 2048 ? 'shadow' : 'env'; } const q = C[k] || (C[k] = { draws: 0, verts: 0 }); q.draws++; q.verts += n * i; };
      P.drawElements = function (m, n, t, o) { add(this, n, 1); return de.call(this, m, n, t, o); };
      P.drawArrays = function (m, f, n) { add(this, n, 1); return da.call(this, m, f, n); };
      P.drawElementsInstanced = function (m, n, t, o, i) { add(this, n, i); return dei.call(this, m, n, t, o, i); };
      P.drawArraysInstanced = function (m, f, n, i) { add(this, n, i); return dai.call(this, m, f, n, i); };
    },
    frame(skip, dt = 1 / 60) { const sk = Render3D.skipDraw; Render3D.skipDraw = !!skip; try { Flight.updateCamera(); Render3D.renderFlight(Flight, dt, true); } finally { Render3D.skipDraw = sk; } },
    // frames (nothing drawn) until every ship layer's jobs are done and every built layer shown
    settle(max = 400) {
      let n = 0;
      for (; n < max; n++) { this.frame(true); const I = (Render3D.info() || {}).ships || []; if (n > 3 && I.every((x) => !x.jobs && !x.pend && !x.farOnly)) break; }
      this.frame(true);
      return n;
    },
    // one frame drawn and its pixels (rgba) read; with the draws by pass and every ship's info (dt 0: nothing moves, a
    // turning radar or a spinning gun included, so two shots differ only by what was switched between them)
    shot() {
      const gl = document.getElementById('view3d').getContext('webgl2');
      window.__pass = {};
      this.frame(false, 0);
      const pass = window.__pass; window.__pass = null;
      const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, buf = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
      return { buf, w, h, pass, ships: (Render3D.info() || {}).ships || [] };
    },
    // the share of pixels differing by more than 2/255 in a channel, and the worst
    diff(a, b) {
      let n = 0, worst = 0;
      for (let i = 0; i < a.length; i += 4) { const d = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])); if (d > 2) n++; if (d > worst) worst = d; }
      return { share: n / (a.length / 4), n, worst };
    },
    // the same paused frame with her layers merged and with her rigs alone (and merged again: the noise)
    pair() {
      // (and the page's other background work done too, as warm() waits for it: a camera just moved can start a ground or
      // cloud job whose landing between two shots changes the picture, merged or not)
      Render3D.shipMerge = true; this.settle(); for (let n = 0, q = 0; n < 600 && q < 8; n++) { this.frame(true); q = Render3D.bench.busy() ? 0 : q + 1; }
      this.frame(false, 0); const A = this.shot(); // (one frame drawn first: the first drawn after a run of undrawn ones can differ from the next, merged or not)
      Render3D.shipMerge = false; this.frame(true, 0); const B = this.shot();
      Render3D.shipMerge = true; this.frame(true, 0); const C = this.shot();
      const me = (s) => s.ships.find((x) => x.active) || s.ships[0] || {};
      // (d: her rigs alone against merged, both drawn after a frame of their own; A, the first shot after the settle, is
      // only the noise's: on a loaded machine the first picture after a run of undrawn frames can differ from the next)
      return { d: this.diff(C.buf, B.buf), noise: this.diff(A.buf, C.buf), on: { pass: C.pass, me: me(C) }, off: { pass: B.pass, me: me(B) } };
    },
    // f: CSS px a metre at 1 m from the camera (H / 2 tan(fov / 2)), from the renderer's own measure at her centre
    f(dist) { const v = Flight.active, c = v.toWorld(v.com.x, v.com.y, v.com.z || 0), bp = bodyPos(v.body, Flight.time); return dist / Render3D.metresPerPixelAt(bp.x + c.x, bp.y + c.y, c.z); }, // (the camera dist m from her centre, looking at it)
    // the camera off her port quarter (az 150°, 18° up) at the distance that gives her k (CSS px a metre at her nearest point)
    at(k) {
      const v = Flight.active, S2 = __sea.size(v), ext = Math.max(S2.L, S2.H, S2.D, 1), c = v.com;
      __sea.cam([c.x, c.y, c.z || 0], 150, 18, 100); this.frame(true);
      const f = this.f(100), d = f / k + ext / 2;
      __sea.cam([c.x, c.y, c.z || 0], 150, 18, d); this.frame(true);
      return { d: Math.round(d), f: Math.round(f), ext: Math.round(ext) };
    },
    vm() { return Render3D.meshOf(Flight.active); },
  };
  // a page-side hash (two FNV-1a lanes) of a VesselMesh's geometry: positions, normals, colours, indices, and each mesh's
  // place in its group
  window.__hashVM = (vm) => {
    let a = 0x811c9dc5 | 0, b = 0x01000193 ^ 0x5bd1e995;
    const byte = (x) => { a = Math.imul(a ^ x, 0x01000193); b = Math.imul(b ^ x, 0x5bd1e995) ^ (b >>> 15); };
    const arr = (A) => { const u = new Uint8Array(A.buffer, A.byteOffset, A.byteLength); for (let i = 0; i < u.length; i++) byte(u[i]); byte(1); };
    vm.group.updateMatrixWorld(true);
    let n = 0;
    vm.group.traverse((o) => {
      if (!o.isMesh || !o.geometry) return;
      n++;
      const g = o.geometry;
      for (const k of ['position', 'normal', 'color', 'uv']) if (g.attributes[k]) arr(g.attributes[k].array);
      if (g.index) arr(g.index.array);
      arr(new Float32Array(o.matrixWorld.elements));
    });
    return { n, h: (a >>> 0).toString(16) + (b >>> 0).toString(16) };
  };
};

async function openPage(b, srv, vp, settings, errs, tag) {
  const touch = !!vp[2], ctx = await b.newContext({ viewport: { width: vp[0], height: vp[1] }, deviceScaleFactor: vp[3] || 1, hasTouch: touch, isMobile: touch });
  const page = await ctx.newPage();
  watch(page, errs, tag || `${vp[0]}x${vp[1]} `);
  await openGame(page, srv.url, settings);
  await page.evaluate(HELPERS);
  return { ctx, page };
}

// ---------------------------------------------------------------------------------------------------- --compare
if (args[0] === '--compare') {
  const A = args[1], B = args[2], sheets = opt('--sheets'), max = +(opt('--max') || 0.0001);
  if (!A || !B) { console.error('usage: --compare <dirA> <dirB> [--sheets <dir>] [--max 0.0001]'); process.exit(2); }
  if (sheets) fs.mkdirSync(sheets, { recursive: true });
  const b = await launch(), page = await (await b.newContext({ viewport: { width: 800, height: 600 } })).newPage(), rows = [];
  let bad = 0;
  for (const f of fs.readdirSync(A).filter((x) => x.endsWith('.png')).sort()) {
    if (!fs.existsSync(path.join(B, f))) { rows.push(`${f}\tmissing in B`); bad++; continue; } // (a picture that isn't there doesn't match)
    const da = 'data:image/png;base64,' + fs.readFileSync(path.join(A, f)).toString('base64'), db = 'data:image/png;base64,' + fs.readFileSync(path.join(B, f)).toString('base64');
    const r = await page.evaluate(async ([da, db]) => {
      const load = (s) => new Promise((ok, no) => { const im = new Image(); im.onload = () => ok(im); im.onerror = no; im.src = s; });
      const [ia, ib] = await Promise.all([load(da), load(db)]);
      if (ia.width !== ib.width || ia.height !== ib.height) return { size: [ia.width, ia.height, ib.width, ib.height] };
      const px = (im) => { const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const x = c.getContext('2d'); x.drawImage(im, 0, 0); return x.getImageData(0, 0, im.width, im.height).data; };
      const pa = px(ia), pb = px(ib);
      let n = 0, worst = 0;
      for (let i = 0; i < pa.length; i += 4) { const d = Math.max(Math.abs(pa[i] - pb[i]), Math.abs(pa[i + 1] - pb[i + 1]), Math.abs(pa[i + 2] - pb[i + 2])); if (d > 2) n++; worst = Math.max(worst, d); }
      return { share: n / (pa.length / 4), worst, w: ia.width, h: ia.height };
    }, [da, db]);
    if (r.size || r.share > max) bad++;
    rows.push(`${f}\t${r.size ? 'sizes differ ' + r.size.join('x') : (r.share * 100).toFixed(4) + ' %\tworst ' + r.worst}`);
    if (sheets && !r.size) {
      await page.setViewportSize({ width: Math.min(4000, r.w * 2 + 10), height: r.h + 30 });
      await page.setContent(`<body style="margin:0;background:#222;color:#eee;font:14px sans-serif"><div>${f}: A | B (${(r.share * 100).toFixed(4)} % differ)</div><img src="${da}"> <img src="${db}"></body>`);
      await page.screenshot({ path: path.join(sheets, 'ab-' + f), timeout: SHOT_MS });
    }
  }
  console.log(rows.join('\n'));
  console.log(bad ? `FAIL ${bad} pictures missing in B or differing by more than ${(max * 100).toFixed(4)} % of their pixels` : `ok   every picture within ${(max * 100).toFixed(4)} %`);
  await b.close();
  process.exit(bad ? 1 : 0);
}

// ---------------------------------------------------------------------------------------------------- --shots
if (args[0] === '--shots') {
  const OUT = path.resolve(args[1] || 'shots'), only = (opt('--only') || 'hangar,sea,phone,parts,pairs').split(','), ships = opt('--ships') ? opt('--ships').split(',') : SHIPS;
  fs.mkdirSync(OUT, { recursive: true });
  const srv = await serve(), b = await launch(), errs = [], TSV = path.join(OUT, 'shots.tsv');
  if (!fs.existsSync(TSV)) fs.writeFileSync(TSV, 'name\ttiers\n');
  const side = (name, info) => fs.appendFileSync(TSV, `${name}\t${JSON.stringify(info)}\n`);
  const shot = async (page, name, info) => { await page.screenshot({ path: path.join(OUT, name + '.png'), timeout: SHOT_MS }); side(name, info === undefined ? await page.evaluate(() => (typeof Flight !== 'undefined' && Flight.running ? __sea.tiers() : { from: 'hangar', tier: 'mid|near|fine' })) : info); log(name); };
  try {
    // ---- the hangar: each ship three-quarter from the bow and from the stern, and her superstructure close
    if (only.includes('hangar')) {
      const { ctx, page } = await openPage(b, srv, [1280, 720], { build3d: true, quality: 'high' }, errs);
      await page.evaluate(async () => { await Render3D.load(); App.toBuild(); });
      await page.waitForTimeout(500);
      for (const key of ships) {
        const r = await page.evaluate((key) => {
          const o = __hg.load(key), ctrl = Builder.parts.find((p) => p.def.control && !p.def.weapon && p.def.shape !== 'tturret') || Builder.parts[0], R = partRect(ctrl);
          return { ...o, ctrl: [ctrl.type, (R.l + R.r) / 2, (R.b + R.t) / 2] };
        }, key);
        await page.evaluate(() => __hg.view(0.75, 0.32)); await shot(page, `hangar-${key}-bow`, { from: 'hangar' });
        await page.evaluate(() => __hg.view(-0.85, 0.32)); await shot(page, `hangar-${key}-stern`, { from: 'hangar' });
        await page.evaluate((c) => __hg.view(0.6, 0.28, c.k, [c.x, c.y, 0]), { k: key === 'zodiak' || key === 'higgens' ? 1.6 : key === 'arley' ? 4 : key === 'olivar' ? 3 : 2.2, x: r.ctrl[1], y: r.ctrl[2] });
        await shot(page, `hangar-${key}-zoom`, { from: 'hangar' });
      }
      await ctx.close();
    }
    // ---- every ship part alone, three-quarter from the bow, and the contact sheets by tab
    if (only.includes('parts')) {
      const { ctx, page } = await openPage(b, srv, [960, 540], { build3d: true, quality: 'high' }, errs);
      await page.evaluate(async () => { await Render3D.load(); App.toBuild(); });
      await page.waitForTimeout(500);
      const tabs = await page.evaluate(() => { const T = {}; for (const [k, d] of Object.entries(PARTS)) if (d.ship && !d.retired && /^sh/.test(d.cat)) (T[d.cat] = T[d.cat] || []).push(k); return T; });
      const want = opt('--parts') ? opt('--parts').split(',') : null, thumbs = {};
      for (const keys of Object.values(tabs)) for (const k of keys) {
        if (want && !want.includes(k)) continue;
        const info = await page.evaluate((k) => __hg.part(k, 0.7, 0.3, 1), k);
        const buf = await page.screenshot({ type: 'png', timeout: SHOT_MS });
        fs.writeFileSync(path.join(OUT, `part-${k}.png`), buf); side(`part-${k}`, { from: 'hangar' }); log(`part-${k}`);
        thumbs[k] = { ...info, src: 'data:image/png;base64,' + buf.toString('base64') };
        if (opt('--ctx')) for (const { cx, lab } of await page.evaluate(([k, spec]) => __hg.ctxSets(k, spec), [k, opt('--ctx')])) { // (the part in each context asked for)
          await page.evaluate(([k, cx]) => __hg.part(k, 0.7, 0.3, 1, cx), [k, cx]);
          fs.writeFileSync(path.join(OUT, `part-${k}@${lab}.png`), await page.screenshot({ type: 'png', timeout: SHOT_MS })); side(`part-${k}@${lab}`, { from: 'hangar', ctx: cx }); log(`part-${k}@${lab}`);
        }
      }
      const sheet = await ctx.newPage();
      for (const [tab, keys] of Object.entries(tabs)) {
        const ks = keys.filter((k) => thumbs[k]);
        if (!ks.length) continue;
        await sheet.setViewportSize({ width: 1830, height: 400 });
        await sheet.setContent(`<html><body style="margin:0;background:#222;color:#eee;font:16px sans-serif;width:1830px">` + ks.map((k) => `<div style="display:inline-block;width:600px;margin:5px;vertical-align:top"><img src="${thumbs[k].src}" style="width:600px;height:338px;display:block"><div>${k}: ${thumbs[k].name} (${thumbs[k].w}×${thumbs[k].h}×${thumbs[k].depth} m, ${thumbs[k].shape}/${thumbs[k].style})</div></div>`).join('') + '</body></html>');
        await sheet.screenshot({ path: path.join(OUT, `sheet-${tab}.png`), fullPage: true }); log(`sheet-${tab}`);
      }
      await ctx.close();
    }
    // ---- the sea on a desktop: close, 200 m, 1.5 km, the chase, bridge, weapons, aft, her own camera, the chase on Low;
    // and a paused pair, the ship layer merged and not
    if (only.includes('sea') || only.includes('pairs')) {
      const { ctx, page } = await openPage(b, srv, [1280, 720], { quality: 'high', targets: 'off' }, errs);
      await page.waitForFunction(() => Terrain.earthMap.state !== 'loading', null, { timeout: 300000 });
      await page.evaluate(async () => { await Render3D.load(); if (Render3D.bench) Render3D.bench.pin = true; });
      for (const key of ships) {
        await page.evaluate(([k, p, T]) => __sea.start(k, p, T), [key, SEA, T_NOON]);
        await page.evaluate(() => __sea.warm());
        await page.evaluate(() => __sea.hud(false));
        const geo = await page.evaluate(() => {
          const v = Flight.active, S2 = __sea.size(v), c = v.com, ctrl = v.control || v.parts[0], CR = partRect(ctrl);
          const gun = v.parts.find((p) => p.def.place === 'ring' || p.def.shape === 'tturret' || p.def.shape === 'turret') || v.parts.find((p) => p.def.weapon) || ctrl, G = partRect(gun);
          return { ...S2, com: [c.x, c.y, c.z || 0], ctrl: [ctrl.type, (CR.l + CR.r) / 2, (CR.b + CR.t) / 2, partZ(ctrl)], gun: [gun.type, (G.l + G.r) / 2, (G.b + G.t) / 2, partZ(gun)] };
        });
        const L = Math.max(geo.L, 8), c = geo.com, small = L < 20;
        const at = async (name, t, az, el, dist) => { await page.evaluate(([t, az, el, dist]) => { __sea.cam(t, az, el, dist); __sea.draw(8); }, [t, az, el, dist]); await shot(page, name); };
        if (only.includes('pairs')) { // (the flight paused, the sea's clock held: the same frame twice, merged and not)
          await page.evaluate(([c, L]) => { __sea.cam([c[0], c[1], c[2]], 150, 18, 1.5 * L); }, [c, L]);
          const merge = await page.evaluate(() => 'shipMerge' in Render3D);
          if (merge) { await page.evaluate(() => { Render3D.shipMerge = true; __sl.settle(); __sea.draw(8); }); await shot(page, `pair-${key}-merged`); await page.evaluate(() => { Render3D.shipMerge = false; __sea.draw(8); }); }
          else await page.evaluate(() => __sea.draw(8));
          await shot(page, `pair-${key}-rigs`);
          if (merge) await page.evaluate(() => { Render3D.shipMerge = true; });
        }
        if (!only.includes('sea')) continue;
        await at(`sea-${key}-30`, [c[0] + 0.3 * L, c[1], c[2]], 45, 12, 30);
        await at(`sea-${key}-200`, c, 60, 6, 200);
        await at(`sea-${key}-1500`, c, 60, 3, 1500);
        await at(`sea-${key}-chase`, c, 150, 18, 1.5 * L);
        await at(`sea-${key}-bridge`, [geo.ctrl[1], geo.ctrl[2], geo.ctrl[3]], 40, 20, small ? 12 : L > 100 ? 40 : 28);
        await at(`sea-${key}-weapons`, [geo.gun[1], geo.gun[2], geo.gun[3]], -50, 24, small ? 10 : L > 100 ? 30 : 22);
        await at(`sea-${key}-aft`, [c[0] - L * 0.3, c[1], c[2]], -140, 22, Math.max(14, L * 0.45));
        await page.evaluate(() => Settings.set('quality', 'low'));
        await at(`sea-${key}-chase-low`, c, 150, 18, 1.5 * L);
        await page.evaluate(() => Settings.set('quality', 'high'));
        // her own camera with the HUD, as she launched (an armed ship: her guns' camera): half a second of her flight in
        // fixed steps (__sea.play), then the page's own paused frames draw the HUD over it
        await page.evaluate(() => { __sea.free(); __sea.hud(true); __sea.play(30); });
        await page.waitForTimeout(600);
        await shot(page, `sea-${key}-game`);
        await page.evaluate(() => __sea.hud(false));
      }
      await ctx.close();
    }
    // ---- [WP16a a2] the tiers coloured: a fleet (the Arley, a Vizby 400 m off her beam, an Osca 900 m off) seen from 30 m,
    // 300 m, 1 km and 3 km off the Arley, each ship tinted by her tier (T0 red, T1 green, T2 blue, T3 yellow), on a desktop
    // and a phone; and the Arley from a camera creeping out from 40 m to 2 km, a picture every 20 % (tiers-creep-<n>): pops
    if (only.includes('tiers')) {
      for (const [vp, tag] of [[[1280, 720], 'sea'], [[390, 844, true, 1.75], 'phone']]) {
        const { ctx, page } = await openPage(b, srv, vp, { quality: 'high', targets: 'off' }, errs);
        await page.waitForFunction(() => Terrain.earthMap.state !== 'loading', null, { timeout: 300000 });
        await page.evaluate(async () => { await Render3D.load(); if (Render3D.bench) Render3D.bench.pin = true; });
        await page.evaluate(([p, T]) => { __sea.start('arley', p, T); Ship.aiSpawn(Flight, 'vizby', { e: p.e + 150, z: p.z + 400, yaw: 0.5 }, { role: 'loop' }); Ship.aiSpawn(Flight, 'osca', { e: p.e - 200, z: p.z + 900, yaw: 0.5 }, { role: 'loop' }); }, [SEA, T_NOON]);
        await page.evaluate(async () => { await __sea.warm(); __sea.hud(false); Render3D.shipTint = true; }); // (warm awaited: drawing is off while it runs)
        for (const dist of [30, 300, 1000, 3000]) {
          await page.evaluate((dist) => { const v = Flight.active, c = v.com; __sea.cam([c.x, c.y, c.z || 0], 120, 8, dist); __sl.settle(); __sea.draw(4); }, dist);
          await shot(page, `tiers-${tag}-${dist}`);
        }
        if (tag === 'sea') for (let i = 0, d = 40; d < 2000; i++, d *= 1.2) {
          await page.evaluate((d) => { const v = Flight.active, c = v.com; __sea.cam([c.x, c.y, c.z || 0], 150, 18, d); __sl.settle(); __sea.draw(2); }, d);
          await shot(page, `tiers-creep-${String(i).padStart(2, '0')}`);
        }
        await page.evaluate(() => { Render3D.shipTint = false; });
        await ctx.close();
      }
    }
    // ---- a phone in portrait at DPR 1.75: her own camera with the HUD, the chase, the chase on Low
    if (only.includes('phone')) {
      const { ctx, page } = await openPage(b, srv, [390, 844, true, 1.75], { quality: 'high', targets: 'off' }, errs);
      await page.waitForFunction(() => Terrain.earthMap.state !== 'loading', null, { timeout: 300000 });
      await page.evaluate(async () => { await Render3D.load(); if (Render3D.bench) Render3D.bench.pin = true; });
      for (const key of ships) {
        await page.evaluate(([k, p, T]) => __sea.start(k, p, T), [key, SEA, T_NOON]);
        await page.evaluate(() => __sea.warm(40));
        await page.evaluate(() => { __sea.free(); __sea.hud(true); __sea.play(30); });
        await page.waitForTimeout(600);
        await shot(page, `phone-${key}-game`);
        const geo = await page.evaluate(() => { const v = Flight.active; return { ...__sea.size(v), com: [v.com.x, v.com.y, v.com.z || 0] }; });
        await page.evaluate(([c, L]) => { __sea.hud(false); __sea.cam([c[0], c[1], c[2]], 150, 18, 1.5 * L); __sea.draw(8); }, [geo.com, Math.max(8, geo.L)]);
        await shot(page, `phone-${key}-chase`);
        await page.evaluate(([c, L]) => { Settings.set('quality', 'low'); __sea.cam([c[0], c[1], c[2]], 150, 18, 1.5 * L); __sea.draw(8); }, [geo.com, Math.max(8, geo.L)]);
        await shot(page, `phone-${key}-chase-low`);
        await page.evaluate(() => Settings.set('quality', 'high'));
      }
      await ctx.close();
    }
  } finally {
    console.log(`errors: ${errs.length}`); if (errs.length) console.log(errs.slice(0, 20).join('\n'));
    await b.close(); srv.close();
  }
  process.exit(errs.length ? 1 : 0);
}

// ---------------------------------------------------------------------------------------------------- the checks
const srv = await serve(), b = await launch(), errs = [];
const ok = checks('ship models in the page: the contract in the hangar, the blueprint and at sea (WP16a)');
try {
  if (!ONLY5) { // (--a2-only: section 5 alone)
  const { ctx, page } = await openPage(b, srv, [1280, 720], { build3d: true, quality: 'high' }, errs);
  await page.evaluate(async () => { await Render3D.load(); App.toBuild(); });
  await page.waitForTimeout(500);
  // 3 (before): an old jet's and tank's meshes, before any ship is built
  const hashOld = () => page.evaluate(() => {
    const S = Parts3D._ship, out = {};
    for (const key of ['fs16', 'tk34']) {
      const parts = partsFromDesign(templateRows(TEMPLATES[key]));
      for (const p of parts) for (const k of [...S.models.keys()]) if (k === p.type || k.startsWith(p.type + '|')) S.models.delete(k); // (built afresh)
      const vm = new Parts3D.VesselMesh(parts, {});
      out[key] = __hashVM(vm);
      vm.dispose();
    }
    return out;
  });
  const old0 = await hashOld();
  // 1 the hangar: every stock ship, drawn, and her VesselMesh looked at
  const hangar = [];
  for (const key of SHIPS) {
    const r = await page.evaluate((key) => {
      __hg.load(key, true); __hg.view(0.75, 0.32, 1, null, true);
      const parts = Builder.parts, vm = new Parts3D.VesselMesh(parts, { builder: true }), S = Parts3D._ship;
      let meshes = 0, runs = 0, hooks = 0, ship = 0, classed = 0, hookBad = 0;
      vm.group.traverse((o) => { if (!o.isMesh) return; meshes++; if (!o.userData.part || !o.userData.part.def.ship) return; ship++; const own = !!(o.userData.runs && o.userData.runs.own), hooked = Object.prototype.hasOwnProperty.call(o, 'onBeforeRender'); if (o.userData.runs) runs++; if (own) classed++; if (hooked) hooks++; if (hooked !== own) hookBad++; });
      const c = (type, f) => parts.filter((p) => p.type === type).map((p) => [p.x, (S.ctxOf(p) || {})[f]]);
      const out = { key, meshes, ship, runs, hooks, classed, hookBad, aegis: parts.some((p) => p.def.ship && S.ctxOf(p) && S.ctxOf(p).aegis), bay: c('deckhouseL', 'bay'), egg: c('nRadarFC', 'egg') };
      Builder.xray = true; __hg.frames(2); Builder.xray = false; __hg.frames(2); // (X-ray on and off in the hangar's own VesselMesh)
      vm.setXray(true); vm.setXray(false);
      vm.dispose();
      return out;
    }, key);
    hangar.push(r);
  }
  ok('1 the hangar: every stock ship built and drawn, every ship part\'s mesh with its runs, the range hooks on exactly the classed ones; X-ray on and off',
    hangar.length === 8 && hangar.every((r) => r.ship > 0 && r.runs === r.ship && r.hookBad === 0 && r.hooks === r.classed), hangar.map((r) => `${r.key} ${r.meshes}/${r.runs}/${r.hooks}`).join(' '));
  const H = Object.fromEntries(hangar.map((r) => [r.key, r]));
  ok('1 the context in the hangar: the Arley aegis (her after deckhouse at x -12 carrying the boats), the Olivar not (the boats at x 0, her forward fire-control radar the egg)',
    H.arley.aegis && !H.olivar.aegis && JSON.stringify(H.arley.bay) === '[[30,0],[-12,1]]' && JSON.stringify(H.olivar.bay) === '[[14,0],[0,1]]' && JSON.stringify(H.olivar.egg) === '[[26.25,0],[27.5,1]]', JSON.stringify([H.arley, H.olivar]).slice(0, 600));
  // 2 the blueprint: PartPaint.ship while a ship's parts are drawn, null after and for a jet
  const bp = await page.evaluate(() => {
    const out = {}, cv = document.createElement('canvas'); cv.width = 800; cv.height = 500;
    const c2 = cv.getContext('2d'), orig = drawPart, seen = [];
    drawPart = function (ctx, p, lw) { seen.push(PartPaint.ship ? (PartPaint.ship.aegis ? 'aegis' : 'ship') + (PartPaint.ship.parts === Builder.parts ? '' : '?') + (PartPaint.ship.name && PartPaint.ship.name === shipName(Builder.name) ? '' : ' name ' + PartPaint.ship.name) : 'null'); return orig.apply(this, arguments); };
    try {
      for (const key of ['arley', 'fs16']) { seen.length = 0; Builder.loadTemplate(key); Builder.render(c2, 800, 500, 1); out[key] = [...new Set(seen)]; out[key + 'After'] = PartPaint.ship; }
      // World's 2D vessel draw (the 2D flight view): the Arley, then the same with a part's art throwing (App.frame would
      // swallow it), then a jet
      const F = { time: 0, canvas: cv, scale: 1 }, ves = (key) => { const t = TEMPLATES[key], ps = partsFromDesign(templateRows(t)); return { body: { parent: null }, x: 0, y: 0, rot: 0, com: { x: 0, y: 0 }, bounds: { minX: -80, maxX: 80, minY: -10, maxY: 20 }, heatFlux: 0, parts: ps, name: t.name, width: 20 }; };
      const named = (v) => (PartPaint.ship ? (PartPaint.ship.aegis ? 'aegis' : 'ship') + (PartPaint.ship.parts === v.parts ? '' : '?') + (PartPaint.ship.name === shipName(v.name) ? '' : ' name ' + PartPaint.ship.name) : 'null');
      for (const [key, boom] of [['arley', false], ['arley', true], ['fs16', false]]) {
        const v = ves(key), seen2 = [], tag = key + (boom ? 'Boom' : '');
        drawPart = function (ctx, p, lw) { seen2.push(named(v)); if (boom && p.type === 'funnel') throw new Error('a broken art'); return orig.apply(this, arguments); };
        try { World.drawVessel(c2, v, { x: 0, y: 0 }, [1, 0, 0, 1, 0, 0], 1, F); } catch (e) { out[tag + 'Threw'] = true; }
        out['world' + tag] = [...new Set(seen2)]; out['world' + tag + 'After'] = PartPaint.ship;
      }
    } finally { drawPart = orig; }
    return out;
  });
  ok('2 the blueprint: a ship\'s parts drawn with PartPaint.ship set (the Arley: aegis, her parts, her design\'s name), null after it and for a jet', JSON.stringify(bp.arley) === '["aegis"]' && bp.arleyAfter === null && JSON.stringify(bp.fs16) === '["null"]' && bp.fs16After === null, JSON.stringify(bp));
  ok('2 World\'s 2D view: the Arley\'s parts drawn with PartPaint.ship set (aegis, her parts, her name), null after it, after a part\'s art throws, and for a jet drawn next',
    JSON.stringify(bp.worldarley) === '["aegis"]' && bp.worldarleyAfter === null && bp.arleyBoomThrew && bp.worldarleyBoomAfter === null && JSON.stringify(bp.worldfs16) === '["null"]' && bp.worldfs16After === null, JSON.stringify(bp).slice(0, 600));
  // 3 (after): the jet and tank again, every ship built
  const old1 = await hashOld();
  ok('3 an old jet (FS-16) and tank (TK-34): their meshes\' geometry the same before any ship was built and after every one was', JSON.stringify(old0) === JSON.stringify(old1) && old0.fs16.n > 20 && old0.tk34.n > 10, JSON.stringify({ old0, old1 }));
  await ctx.close();
  // 4 at sea: the Arley, her own camera, a few frames drawn
  const s = await openPage(b, srv, [1280, 720], { quality: 'high', targets: 'off' }, errs);
  await s.page.waitForFunction(() => Terrain.earthMap.state !== 'loading', null, { timeout: 300000 });
  await s.page.evaluate(async () => { await Render3D.load(); });
  await s.page.evaluate(([k, p, T]) => __sea.start(k, p, T), ['arley', SEA, T_NOON]);
  await s.page.evaluate(() => __sea.warm(30));
  const sea = await s.page.evaluate(() => {
    __sea.draw(4);
    const v = Flight.active, vm = Render3D.meshOf(v), S = Parts3D._ship;
    let runs = 0, ship = 0;
    vm.group.traverse((o) => { if (o.isMesh && o.userData.part && o.userData.part.def.ship) { ship++; if (o.userData.runs) runs++; } });
    return { ship, runs, aegis: v.parts.filter((p) => p.def.ship).every((p) => S.ctxOf(p) && S.ctxOf(p).aegis), calls: (Render3D.info() || {}).calls, tiers: __sea.tiers() };
  });
  ok('4 at sea: the Arley drawn by her own camera, her ship meshes with their runs, her context worked out (aegis)', sea.ship > 50 && sea.runs === sea.ship && sea.aegis && sea.calls > 0, JSON.stringify(sea));
  await s.ctx.close();
  // 6 [rest] a carrier's deck life (render3d deckSync), up close on a Nimits: a deck far busier than any (40 crewmen, as
  // Carrier.deckLife would give them) drawn as whole figures only (its boxes a sum of whole figures', 7 standing, 8
  // crouched: none cut in half at the buffer's end), at least the 24 of four catapult runs at once; and its own buffers
  // let go with her (a new flight: the deck mesh's geometry disposed)
  const cvp = await openPage(b, srv, [1280, 720], { quality: 'high', targets: 'off' }, errs);
  await cvp.page.waitForFunction(() => Terrain.earthMap.state !== 'loading', null, { timeout: 300000 });
  await cvp.page.evaluate(async () => { await Render3D.load(); });
  await cvp.page.evaluate(([k, p, T]) => __sea.start(k, p, T), ['nimits', SEA, T_NOON]);
  await cvp.page.evaluate(() => __sea.warm(30));
  const deck = await cvp.page.evaluate(([p, T]) => {
    const C = Flight.active, c = C.com, real = Carrier.deckLife, N = 40, size = (i) => (i % 2 ? 8 : 7);
    Carrier.deckLife = (F, V, out) => {
      const o = real(F, V, out);
      if (V !== C) return o;
      o.pulls.length = 0; o.crew.length = 0;
      for (let i = 0; i < N; i++) o.crew.push({ x: c.x + (i % 10) * 3 - 15, y: C.bounds.maxY - 2, z: Math.floor(i / 10) * 3 - 6, fx: 1, fz: 0, col: 'yellow', pose: i % 2 ? 'crouch' : 'stand' });
      return o;
    };
    try {
      __sea.cam([c.x, c.y, c.z || 0], 150, 25, 90); __sl.settle(); __sea.draw(3);
      const tier = ((Render3D.info().ships || []).find((x) => x.active) || {}).tier;
      let m = null;
      Render3D.meshOf(C).group.traverse((o) => { if (o.isMesh && o.frustumCulled === false && o.geometry.attributes.color && o.geometry.attributes.position.usage === 35048 && o.geometry.index) m = o; }); // (35048: DynamicDrawUsage)
      if (!m) return { tier, found: false };
      const boxes = m.geometry.drawRange.count / 36;
      let sum = 0, whole = -1;
      for (let i = 0; i <= N; i++) { if (sum === boxes) whole = i; if (i < N) sum += size(i); }
      let disposed = false;
      m.geometry.addEventListener('dispose', () => { disposed = true; });
      __sea.start('arley', p, T); __sea.draw(3);
      return { tier, found: true, shown: m.visible, boxes, whole, disposed };
    } finally { Carrier.deckLife = real; }
  }, [SEA, T_NOON]);
  ok(`6 a Nimits' deck life up close (her tier ${deck.tier}): 40 crewmen drawn as whole figures only (${deck.boxes} boxes: the first ${deck.whole} men whole, none cut), at least the 24 of four catapult runs at once`,
    deck.found && deck.shown && deck.whole >= 24 && deck.whole < 40 && deck.boxes <= 256, JSON.stringify(deck));
  ok('6 ...and the deck mesh\'s buffers let go with her (a new flight: its geometry disposed)', deck.found && deck.disposed === true, JSON.stringify(deck));
  await cvp.ctx.close();
  }
  // ---- 5 the ship layer (WP16a step 2: the merge and the tiers), at sea. Pixel-equal: the same paused frame (the flight
  // paused, the sea's clock held) with her layers merged and with her rigs alone differs in at most 0.01 % of its pixels by
  // more than 2/255 (and the noise, merged twice, is reported); her tier, draws (her own count and the canvas's GL draws),
  // shadow draws and triangles at each tier on a desktop and a phone, High and Low (WP16 §6.3, reported); the hysteresis
  // as the camera creeps; a part shot off; a tap; a wreck baked at T3 and T1; the stub on a 4× slowed CPU; the load's
  // prewarm; the hangar's rebuild; memory over a dozen respawns
  if (!SKIP5) {
    const A2 = { pairs: [], table: {}, prog: [] };
    const sea5 = async (vp, quality, tag) => {
      const P = await openPage(b, srv, vp, { quality, targets: 'off' }, errs, tag);
      await P.page.waitForFunction(() => Terrain.earthMap.state !== 'loading', null, { timeout: 300000 });
      await P.page.evaluate(async () => { await Render3D.load(); if (Render3D.bench) Render3D.bench.pin = true; __sl.spy(); });
      return P;
    };
    const tierRow = async (page, key) => page.evaluate(([key, pr]) => {
      const out = {};
      for (const [tier, k] of [['T0', 30 / pr], ['T1', 4], ['T2', 1], ['T3', 0.3]]) {
        const at = __sl.at(k);
        __sl.settle();
        const s = __sl.shot(), me = s.ships.find((x) => x.active) || {};
        Render3D.shipMerge = false; __sl.frame(true); const r = __sl.shot(); Render3D.shipMerge = true; __sl.frame(true);
        out[tier] = { got: me.tier, d: at.d, draws: me.draws, shadow: me.shadow, tris: me.tris, bytes: me.bytes, gl: (s.pass.canvas || {}).draws || 0, glSh: (s.pass.shadow || {}).draws || 0, glRigs: (r.pass.canvas || {}).draws || 0, glShRigs: (r.pass.shadow || {}).draws || 0 };
      }
      return out;
    }, [key, await page.evaluate(() => (Render3D.info() || {}).pixelRatio || 1)]);
    // 5a every stock ship on a desktop, High: the pair at her chase (1.5 her length), 300 m and 1.5 km; her §6.3 row
    const D = await sea5([1280, 720], 'high');
    for (const key of SHIPS) {
      await D.page.evaluate(([k, p, T]) => __sea.start(k, p, T), [key, SEA, T_NOON]);
      await D.page.evaluate(async () => { await __sea.warm(30); __sea.hud(false); });
      // (no new program: her rigs alone drawn at the three places (and at T0) first, then merged: the programs alive the same;
      // a layer's material is its rigs' own, copied, and the far's the hull's)
      A2.prog.push(await D.page.evaluate((key) => {
        const v = Flight.active, S2 = __sea.size(v), c = v.com, n = () => Render3D.info().programs;
        const at = (merge) => { Render3D.shipMerge = merge; for (const pl of [8, 1.5 * Math.max(8, S2.L), 300, 1500]) { __sea.cam([c.x, c.y, c.z || 0], 150, 18, pl); if (merge) __sl.settle(); __sl.shot(); __sl.shot(); } return n(); };
        const p0 = at(false), p1 = at(true);
        return { key, rigs: p0, merged: p1 };
      }, key));
      for (const [name, place] of [['chase', 'chase'], ['300m', 300], ['1500m', 1500]]) {
        const r = await D.page.evaluate((pl) => { const v = Flight.active, S2 = __sea.size(v), c = v.com; __sea.cam([c.x, c.y, c.z || 0], 150, 18, pl === 'chase' ? 1.5 * Math.max(8, S2.L) : pl); __sl.frame(true); const p2 = __sl.pair(); return { d: p2.d, noise: p2.noise, tier: p2.on.me.tier, draws: [(p2.on.pass.canvas || {}).draws, (p2.off.pass.canvas || {}).draws], me: p2.on.me }; }, place);
        A2.pairs.push({ key, at: name, vp: 'desktop', q: 'high', ...r });
      }
      A2.table['desktop high ' + key] = await tierRow(D.page, key);
    }
    // 5b a phone (DPR 1.75) High and Low, and a desktop on Low: the Arley, the Vizby and the Cyclon at her chase and 300 m
    const Ph = await sea5([390, 844, true, 1.75], 'high', 'phone ');
    for (const [P, vpName, quals] of [[Ph, 'phone', ['high', 'low']], [D, 'desktop', ['low']]]) for (const q of quals) {
      await P.page.evaluate((q) => Settings.set('quality', q), q);
      for (const key of ['arley', 'vizby', 'cyclon']) {
        await P.page.evaluate(([k, p, T]) => __sea.start(k, p, T), [key, SEA, T_NOON]);
        await P.page.evaluate(async () => { await __sea.warm(30); __sea.hud(false); });
        for (const [name, place] of [['chase', 'chase'], ['300m', 300]]) {
          const r = await P.page.evaluate((pl) => { const v = Flight.active, S2 = __sea.size(v), c = v.com; __sea.cam([c.x, c.y, c.z || 0], 150, 18, pl === 'chase' ? 1.5 * Math.max(8, S2.L) : pl); __sl.frame(true); const p2 = __sl.pair(); return { d: p2.d, noise: p2.noise, tier: p2.on.me.tier, draws: [(p2.on.pass.canvas || {}).draws, (p2.off.pass.canvas || {}).draws], me: p2.on.me }; }, place);
          A2.pairs.push({ key, at: name, vp: vpName, q, ...r });
        }
        if (key === 'arley' || (vpName === 'phone' && q === 'high')) A2.table[`${vpName} ${q} ${key}`] = await tierRow(P.page, key);
      }
      await P.page.evaluate(() => Settings.set('quality', 'high'));
    }
    await Ph.ctx.close();
    const bad = A2.pairs.filter((p2) => p2.d.share > 0.0001);
    ok(`5 the ship layer pixel-equal: ${A2.pairs.length} paused frames (every stock ship at her chase, 300 m and 1.5 km on a desktop; three on a phone High and Low and a desktop Low) merged and by her rigs alone differ in at most 0.01 % of their pixels by more than 2/255 (the worst ${Math.max(...A2.pairs.map((p2) => p2.d.share * 100)).toFixed(4)} %, merged twice ${Math.max(...A2.pairs.map((p2) => p2.noise.share * 100)).toFixed(4)} %)`,
      !bad.length, JSON.stringify(bad.map((p2) => ({ key: p2.key, at: p2.at, vp: p2.vp, q: p2.q, d: p2.d, noise: p2.noise, tier: p2.tier }))).slice(0, 900));
    ok(`5 no new shader program: every stock ship drawn by her rigs alone at 8 m, her chase, 300 m and 1.5 km, then merged there, with the programs alive the same (${A2.prog.map((x) => x.key + ' ' + x.rigs + (x.merged !== x.rigs ? '→' + x.merged : '')).join(', ')})`, A2.prog.length === SHIPS.length && A2.prog.every((x) => x.merged === x.rigs), JSON.stringify(A2.prog));
    ok('5 ...and merged she costs fewer GL draws in every pair (the canvas\'s draws merged against her rigs alone)', A2.pairs.every((p2) => p2.draws[0] <= p2.draws[1]), JSON.stringify(A2.pairs.filter((p2) => p2.draws[0] > p2.draws[1]).map((p2) => [p2.key, p2.at, p2.vp, p2.q, p2.draws])));
    log('WP16 §6.3 as measured on today\'s models (her own draws / shadow draws / triangles / kB; gl: the canvas\'s GL draws merged and with her rigs alone, the scene\'s too):');
    for (const [k, row] of Object.entries(A2.table)) log(`  ${k.padEnd(22)} ` + ['T0', 'T1', 'T2', 'T3'].map((t) => { const r = row[t]; return `${t}${r.got !== t ? '(' + r.got + ')' : ''} ${r.draws}/${r.shadow}/${r.tris}/${Math.round(r.bytes / 1024)} gl ${r.gl}:${r.glRigs} sh ${r.glSh}:${r.glShRigs}`; }).join(' | '));
    fs.mkdirSync(OUT5, { recursive: true });
    fs.writeFileSync(path.join(OUT5, 'a2-table.json'), JSON.stringify(A2, (k, v) => (k === 'buf' ? undefined : v), 1));
    ok('5 her tier as placed: the camera at each tier\'s distance on a desktop High finds every stock ship there (T0, T1, T2, T3)', SHIPS.every((k) => ['T0', 'T1', 'T2', 'T3'].every((t) => A2.table['desktop high ' + k][t].got === t)), JSON.stringify(Object.fromEntries(SHIPS.map((k) => [k, ['T0', 'T1', 'T2', 'T3'].map((t) => A2.table['desktop high ' + k][t].got).join()]))));
    // 5c the hysteresis: the Arley, the camera creeping in from 3 km to 15 m and back out (2 % a frame): each tier on once
    // and off once, at its threshold
    await D.page.evaluate(([k, p, T]) => __sea.start(k, p, T), ['arley', SEA, T_NOON]);
    await D.page.evaluate(async () => { await __sea.warm(30); __sea.hud(false); });
    const cr = await D.page.evaluate(() => {
      const v = Flight.active, c = v.com, seq = [];
      let last = null;
      const step = (d) => { __sea.cam([c.x, c.y, c.z || 0], 150, 18, d); __sl.frame(true); const me = (Render3D.info().ships || []).find((x) => x.active); if (me && me.tier !== last) { seq.push([me.tier, Math.round(d), me.k]); last = me.tier; } };
      for (let d = 3000; d > 15; d /= 1.02) step(d);
      for (let d = 15; d < 3000; d *= 1.02) step(d);
      return seq;
    });
    ok(`5 the hysteresis: the camera creeping in to 15 m and back out switches her tiers once each way (${cr.map((x) => x[0] + '@' + x[1] + 'm').join(' ')})`, cr.map((x) => x[0]).join() === 'T3,T2,T1,T0,T1,T2,T3', JSON.stringify(cr));
    // 5d a part shot off at T1: her merged runs collapsed, the picture still the same merged or not; 5e a tap picks merged parts
    const sh = await D.page.evaluate(() => {
      const v = Flight.active, c = v.com, S2 = __sea.size(v);
      __sea.cam([c.x, c.y, c.z || 0], 150, 18, 1.5 * S2.L); __sl.settle();
      // a tap on each of five parts' middles (her merged layers and her rigs): the part under it (the bridge's a metre under
      // its roof: [WP16e] her forward deckhouse, butted on its aft face, hides its middle from astern)
      const taps = [];
      for (const type of ['funnel', 'bridgeL', 'deckhouseL', 'vls8', 'nGun127']) {
        const p = v.parts.find((q) => q.type === type), R = partRect(p), w = v.toWorld((R.l + R.r) / 2, type === 'bridgeL' ? R.t - 1 : (R.b + R.t) / 2, partZ(p)), bp = bodyPos(v.body, Flight.time), s = Render3D.project(bp.x + w.x, bp.y + w.y, w.z), rc = document.getElementById('view3d').getBoundingClientRect();
        const got = s && !s.behind ? Render3D.pickPart(rc.left + s.x, rc.top + s.y) : null;
        Render3D.shipMerge = false; __sl.frame(true);
        const got2 = s && !s.behind ? Render3D.pickPart(rc.left + s.x, rc.top + s.y) : null;
        Render3D.shipMerge = true; __sl.frame(true);
        taps.push([type, got && got.part && got.part.type, got2 && got2.part && got2.part.type]);
      }
      const vm = __sl.vm(), lost = [v.parts.find((q) => q.type === 'mastLattice'), v.parts.find((q) => q.type === 'funnel')];
      Flight.ripParts(v, lost, 'shot');
      for (let i = 0; i < 4; i++) __sl.frame(true);
      let collapsed = 0;
      for (const L of [vm.sl.body, vm.sl.glass]) if (L) for (const it of L.meshes) collapsed += it.lost || 0;
      const p2 = __sl.pair();
      return { taps, collapsed, d: p2.d, noise: p2.noise, gone: lost.every((q) => !v.parts.includes(q)), info: p2.on.me };
    });
    ok(`5 a tap on her funnel, bridge, deckhouse, launcher and gun picks what it picks by her rigs alone, the part in front (${sh.taps.map((x) => x.join('/')).join(' ')}: the launcher's middle lies under the deck, the gun's in its house)`, sh.taps.every(([a, m, r]) => m === r && m != null) && sh.taps.filter(([a, m]) => a === m).length >= 3, JSON.stringify(sh.taps));
    ok(`5 a part shot off (her lattice mast and a funnel): their triangles collapsed in her layers (${sh.collapsed} index entries), nothing rebuilt, the picture merged or not the same (${(sh.d.share * 100).toFixed(4)} %)`, sh.gone && sh.collapsed > 0 && sh.d.share <= 0.0001, JSON.stringify(sh));
    // 5f a wreck baked at T3 and at T1: one rig mesh, her layers kept, her guns and radars in it
    const wk = [];
    for (const [tier, dist] of [['T3', 4000], ['T1', 250]]) {
      await D.page.evaluate(([k, p, T]) => __sea.start(k, p, T), ['arley', SEA, T_NOON]);
      await D.page.evaluate(async (dist) => { await __sea.warm(30); __sea.hud(false); const v = Flight.active, c = v.com; __sea.cam([c.x, c.y, c.z || 0], 150, 18, dist); __sl.settle(); v.wreck = true; __sl.frame(true); }, dist);
      // (the bake as render3d makes it, timed: once her textures' small copies are read back, bakeReady)
      await D.page.waitForFunction(() => { __sl.frame(true); return !!(__sl.vm() || {}).baked || __sl.vm().bakeReady(); }, null, { timeout: 120000, polling: 200 });
      wk.push(await D.page.evaluate((tier) => {
        const vm = __sl.vm(), t0 = performance.now(), okB = vm.baked ? null : vm.bake(), ms = performance.now() - t0;
        __sl.frame(true);
        const me = (Render3D.info().ships || []).find((x) => x.active) || {}, B = vm.baked, at = vm.bakeAt || [], types = [...new Set(at.map((r) => r.part.type))];
        let meshes = 0; vm.group.traverse((o) => { if (o.isMesh && o.userData.baked) meshes++; });
        return { tier, got: me.tier, baked: !!B, ms: okB ? +ms.toFixed(1) : null, meshes, kept: !!vm.sl.body && vm.sl.body.meshes.every((it) => !!it.mesh.parent), types, shown: !!B && B.visible };
      }, tier));
      await D.page.evaluate(() => { Flight.active.wreck = false; });
    }
    ok(`5 a wreck baked at T3 and at T1: one mesh of her rigs (her guns and radars in it), her layers kept (${wk.map((w) => w.tier + ': ' + w.types.length + ' kinds of part, ' + w.ms + ' ms').join(', ')}; ≤ 15 ms)`, wk.every((w) => w.baked && w.meshes === 1 && w.kept && w.types.includes('nGun127') && w.types.includes('nRadarAir') && w.got === w.tier && (w.ms == null || w.ms <= 15)) && !wk[0].shown && wk[1].shown, JSON.stringify(wk));
    await D.ctx.close();
    // 5g a cold page: the load's prewarm (every model the flight can bring, ms) and the hangar's rebuild of a cached Arley;
    // then the stub on a 4× slowed CPU: an Olivar whose models aren't built arriving 600 m off (Ship.aiSpawn), her far
    // mesh at once and her whole layers within 2 s, no frame over the base + 16 ms but for one part's model or rig (JS:
    // nothing drawn)
    const C = await sea5([1280, 720], 'high', 'cold ');
    await C.page.evaluate(([k, p, T]) => __sea.start(k, p, T), ['cyclon', SEA, T_NOON]);
    // (the hangar's rebuild six times: the first paints her parts' 2D art into their textures, cached for the rest: a cached
    // rebuild is their median, as one build alone can catch a collection or the machine's other work)
    const cold = await C.page.evaluate(() => { __sl.frame(true); const t = (Render3D.info().t || {}).shipWarm || null, parts = partsFromDesign(templateRows(TEMPLATES.arley)), hb = []; for (let i = 0; i < 6; i++) { const t0 = performance.now(), vm = new Parts3D.VesselMesh(parts, { builder: true, ship: true, name: 'Arley Berk' }); hb.push(+(performance.now() - t0).toFixed(1)); vm.dispose(); } const c = hb.slice(1).sort((a, b) => a - b); return { warm: t, hangar: c[2], hangar0: hb[0], builds: hb }; });
    const cdp = await C.ctx.newCDPSession(C.page);
    // (every model of hers uncached: each part type she carries, so her first sight is truly cold)
    await C.page.evaluate(async () => { await __sea.warm(30); const S = Parts3D._ship, types = new Set(partsFromDesign(templateRows(TEMPLATES.olivar)).map((p) => p.type)); for (const k of [...S.models.keys()]) if (types.has(k.split('|')[0])) S.models.delete(k); });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    const stub = await C.page.evaluate(() => {
      const ft = () => { const t0 = performance.now(); __sl.frame(true); return performance.now() - t0; };
      const base = []; for (let i = 0; i < 30; i++) base.push(ft());
      base.sort((a, b) => a - b);
      const b0 = base[Math.floor(base.length * 0.9)];
      const a = Ship.aiSpawn(Flight, 'olivar', { e: -1344 + 600, z: 3967, yaw: 0.5 }, { role: 'loop' }) || null;
      if (!a) return { err: 'no spawn' };
      // (each frame's own time, and that time less its steps that build one part's model or add one rig: today's single
      // recipes and their painted textures, which the packages slice into steps; a2's own steps, the far, the entries and
      // the merges, stay in it)
      const fr = [], frA2 = [], heavy = [], SLs = Parts3D._ship.SL.stats, t0 = performance.now();
      let farFirst = null, full = null;
      for (let i = 0; i < 400; i++) {
        SLs.last = [];
        const f = ft(), rec = SLs.last.filter((s) => /^(model|rig) /.test(s[2]));
        fr.push(f); frA2.push(f - rec.reduce((n, s) => n + s[1], 0));
        for (const s of SLs.last) if (s[1] > 4) heavy.push(s[0] + (s[2] ? ' ' + s[2] : '') + ' ' + s[1].toFixed(1));
        const vm = Render3D.meshOf(a), I = vm && vm.shipInfo();
        if (farFirst == null && vm) farFirst = !!vm.farOnly;
        if (I && !I.farOnly && I.layers.body > 0 && !I.jobs && !I.pend) { full = performance.now() - t0; break; }
      }
      return { base: b0, worst: Math.max(...fr), worstA2: Math.max(...frA2), frames: fr.length, farFirst, full, heavy };
    });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    log(`cold load: prewarm ${JSON.stringify(cold.warm)} ms, the hangar's cached Arley ${cold.hangar.toFixed(1)} ms; stub on 4×: ${JSON.stringify(stub)}`);
    ok(`5 a cold flight's load builds the models of every ship it can bring (${cold.warm ? cold.warm.last : '?'} ms, ≤ 300 on a desktop) and the hangar rebuilds a cached Arley in ${cold.hangar.toFixed(1)} ms (≤ 30; ${cold.hangar0.toFixed(1)} ms painting her textures the first time)`, !!cold.warm && cold.warm.last <= 300 && cold.hangar <= 30, JSON.stringify(cold));
    // (a2's own work holds the frame: no frame over the base + 16 ms less its single model and rig steps, today's recipes
    // and art, which WP16b-d slice; the whole frame's worst and every step over 4 ms logged, for a3 to bring under it)
    log(`stub's frames whole: worst ${stub.worst != null ? stub.worst.toFixed(1) : '-'} ms; steps over 4 ms: ${(stub.heavy || []).join(', ') || 'none'}`);
    ok(`5 an Olivar whose models aren't built, arriving on a 4× slowed CPU: a far-only stub at first sight, her whole ship within 2 s (${stub.full != null ? Math.round(stub.full) : '-'} ms), no frame over the base + 16 ms but for one part's model or rig (base ${stub.base != null ? stub.base.toFixed(1) : '-'}, worst ${stub.worstA2 != null ? stub.worstA2.toFixed(1) : '-'}; whole frames ${stub.worst != null ? stub.worst.toFixed(1) : '-'})`, stub.farFirst === true && stub.full != null && stub.full <= 2000 && stub.worstA2 <= stub.base + 16, JSON.stringify(stub));
    // 5h memory: a dozen Olivars arriving and going (a respawn's): the geometries and the heap after them as before
    const mem = await C.page.evaluate(() => {
      for (const o of Flight.vessels.filter((q) => q.ai)) Flight.vessels.splice(Flight.vessels.indexOf(o), 1); // (the stub's Olivar gone first)
      __sl.frame(true); __sl.frame(true);
      const g0 = Render3D.info().memory.geometries, h0 = performance.memory ? performance.memory.usedJSHeapSize : 0;
      for (let i = 0; i < 12; i++) {
        const a = Ship.aiSpawn(Flight, 'olivar', { e: -1344 + 400, z: 3967, yaw: 0.5 }, { role: 'loop' });
        if (!a) continue;
        __sl.settle(120);
        const k = Flight.vessels.indexOf(a); if (k >= 0) Flight.vessels.splice(k, 1);
        __sl.frame(true); __sl.frame(true);
      }
      const g1 = Render3D.info().memory.geometries, h1 = performance.memory ? performance.memory.usedJSHeapSize : 0;
      return { g0, g1, h0: Math.round(h0 / 1e6), h1: Math.round(h1 / 1e6), live: Parts3D._ship.SL.all.size };
    });
    ok(`5 a dozen Olivars arriving and going: the GPU's geometries as before (${mem.g0} → ${mem.g1}), every ship layer let go (${mem.live} left: hers)`, mem.g1 <= mem.g0 + 2 && mem.live <= 2, JSON.stringify(mem));
    await C.ctx.close();
  }
} finally {
  ok('no console errors', !errs.length, errs.slice(0, 8).join('\n'));
  ok.done();
  await b.close(); srv.close();
}
