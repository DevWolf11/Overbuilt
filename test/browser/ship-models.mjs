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
// and crew label (her own camera) and a turning radar's angle (warm() draws as many frames as the background work needs).
// So read a FAIL there with --sheets (WP16a a1's base and head: every differing pixel was one of those). No console errors
// (App.frame swallows them).
import fs from 'node:fs';
import path from 'node:path';
import { launch, serve, watch, openGame, checks } from '../lib/browser.mjs';

const args = process.argv.slice(2), opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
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
    draw(n = 6) { for (let i = 0; i < n; i++) { Flight.updateCamera(); Render3D.renderFlight(Flight, 1 / 60, true); } },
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
          if (merge) { await page.evaluate(() => { Render3D.shipMerge = true; __sea.draw(8); }); await shot(page, `pair-${key}-merged`); await page.evaluate(() => { Render3D.shipMerge = false; __sea.draw(8); }); }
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
    H.arley.aegis && !H.olivar.aegis && JSON.stringify(H.arley.bay) === '[[28,0],[-12,1]]' && JSON.stringify(H.olivar.bay) === '[[14,0],[0,1]]' && JSON.stringify(H.olivar.egg) === '[[26.25,0],[27.5,1]]', JSON.stringify([H.arley, H.olivar]).slice(0, 600));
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
} finally {
  ok('no console errors', !errs.length, errs.slice(0, 8).join('\n'));
  ok.done();
  await b.close(); srv.close();
}
