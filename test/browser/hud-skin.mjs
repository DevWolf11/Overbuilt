// The in-game HUD's skin (the Field HUD restyle, docs: the brief's §6.1), in the real page. A restyle may change paint,
// clip, font and colour, never where anything is or how big (one exception, the owner's: the stage box made compact, its
// entries re-baselined):
//  - Rects: every control the layout editor moves (Controls.CTL) and every panel Controls.fit keeps them clear of
//    (controls.js PANELS) measured with getBoundingClientRect, and the fitted UI scale (Controls.z), against
//    baseline/hud-rects.json (±0.5 px), in fourteen states (a buggy, a tank, a tank in its sight, a ship, a carrier, a plane
//    on hold and in Aim, a room over it, a helicopter, a drone, a rocket on its pad and climbing, a room in the hangar, the editor over the home
//    screen) plus the editor over a paused tank, at 360×640, 390×844, 430×932, 844×390 (touch) and 1280×720 and
//    1920×1080 (a desktop: body.pc, as the game decides). Also an old saved layout (rss.layout: controls moved, sized and
//    faded in both orientations, a plane and a tank) landing where it did, and UI size 150% on a phone both ways (the
//    only case where Controls.fit searches: its fitted scale must come out the same). Every craft is measured past 4.5 s
//    of flight (Recover may show from 3 s, by the craft's state, and moves the top-right cluster). The baseline was captured on main before the
//    restyle; the web fonts the HUD uses are loaded before measuring, and which loaded is kept with the baseline. The same
//    with the web fonts blocked (a school network, a first offline start: sw.js caches only the game's own files), in a
//    few states at a phone and a desktop size and at UI size 150% (keys "nofonts …", also captured on main): a label's
//    width pinned to the old face's width with the web fonts would be wrong without them. A run whose web fonts didn't load
//    (offline) is compared with those; one where only some loaded fails (its rects can't be compared with either).
//  - The old look gone, surface by surface: SURFACES lists each HUD surface's selector and the restyle's phase that does it
//    (A1 ground and sea, A2 air and the rest of the DOM, B the canvases). Only surfaces of a phase in DONE (or PHASE=A1,A2
//    on the command line) are checked: no visible element in them (or its ::before/::after) with a background, border,
//    box-shadow, gradient or text colour within ΔE 10 (CIE76) of the old HUD's navy (only with its blue cast: b* < -3,
//    since the Field inks are as dark), amber #ffb547, mint #7dffb0, lime #b9ff78, cyan #62d0ff or the blue-grey hairline
//    rgba(150,185,230); no pill (a radius of 999 px or more) except the controls that stay round (ROUND_OK); every text on
//    a panel at least 4.5:1 against that panel blended over a white sky and over the darkest sea (#0d2030), and again with
//    every round thumb button held (.held: what a press shows, its text on its own pressed fill). Phase B: the
//    HUD's overlay canvas (#view) with no more than a few dozen pixels in the old palette (not on a drone: its OSD stays
//    the goggles' look; the canvas's list also has the old red, yellow and white, which the DOM's doesn't), and its marks
//    readable over the view (markContrast: the Aim circle over the sky, the ground HUD's crosshair over the sea, the gun's
//    lamp-green ring over the Tank Range's grass: 3:1 off the view or off their own dark rims, and at
//    least 1.2:1 off the view whatever the rim, so a mark the view's own colour fails).
//  - The layout editor's marks: every movable control's dashed outline drawn on all four sides (not clipped by a
//    clip-path, an overflow or a cover): three screenshots, the outlines as they are, with every outline in the HUD
//    turned transparent, and as they are again; along each side of each control, a scan line from just outside its box
//    to its middle must find pixels that change with the outline and not between the two "as they are" shots, on at
//    least a quarter of the sample lines (a dashed outline is about half ink; a circle's outline crosses every line).
//  - A room's overlays in flight ("mp": #mp-bar, the kill feed, the scoreboard, the chat) and its bar in the hangar
//    ("mp-hangar"), stubbed with the game's own markup and MPUI.scoreTable (a real two-player room is ground-battle.mjs's
//    and mp-two-tabs.mjs's), measured like the rest and with their own boxes too (ROOM: the bar's parts and buttons, the
//    scoreboard's head, table and rows, the chat's lines and input, the kill-feed chips' heights; captured with the same
//    stub on main), with the web fonts and without; the editor's bar's boxes (EDIT) in its states the same way.
//  - Checked for the look only (the old colours, contrast, held buttons), never measured: a carrier's AIR pad open
//    ("carrier-air"); a missile locked on the weapon chip ("weapon-lock": its edge must change clearly, a ring you see).
//  - Phase D (the owner's "change those"): a LOCK label over a pale sky on its dark rim (label-rim), and the solar-system
//    map and the globe in the Field palette (map-system, map-globe; mapCheck), both checked to bite on the old code.
//  - The stage box as each vehicle's own (stage-acts, at 390×844 and 1280×720): see its block below.
//  - No console errors.
// Env: SHOTS=<dir> one PNG per state and size; SIZES=390x844,1280x720 and ONLY=tank,ship (states; also editor, layout,
// ui150, nofonts) to run a part;
// PHASE=A1 (or A1,A2 / all) to check surfaces of those phases as done; UPDATE=1 or --update rewrites the baseline's
// entries for what ran (the rest kept).
//   node test/browser/hud-skin.mjs
import fs from 'node:fs';
import path from 'node:path';
import { launch, serve, watch, openGame, checks, ROOT } from '../lib/browser.mjs';

// ---- the restyle's phases done (the restyle's commits extend this)
const DONE = ['A1', 'A2', 'B'];
const PHASES = process.env.PHASE ? (process.env.PHASE === 'all' ? ['A1', 'A2', 'B'] : process.env.PHASE.split(',')) : DONE;
// every HUD surface: [selector, phase]. An element is checked if a done surface's selector matches it or an ancestor.
const SURFACES = [
  ['#flight-ui .telemetry', 'A1'], ['#ship-helm', 'A1'], ['body:not(.drone) #flight-ui .throttle-box', 'A1'],
  ['#flight-ui .flight-top-right', 'A1'], ['#warp', 'A1'], ['#hint', 'A1'], ['#flight-alert', 'A1'],
  ['#flight-ui .rot-controls', 'A1'], ['#btn-brake', 'A1'], ['#btn-fire', 'A1'], ['#btn-cm', 'A1'], ['#flight-ui .gbtn', 'A1'], ['#ship-btns', 'A1'], ['#air-pad', 'A1'],
  ['#ammo-stack', 'A1'], ['#btn-range', 'A1'], ['body.ground #flight-ui .stage-box', 'A1'], ['#gmap', 'A1'], ['#gai-bar', 'A1'], ['#naval-bar', 'A1'],
  ['#sas-bar', 'A2'], ['#flight-ui .air-btns', 'A2'], ['#btn-weapon', 'A2'], ['#btn-radar', 'A2'], ['#btn-catapult', 'A2'], ['#btn-ship', 'A2'], ['#flight-ui .stage-box', 'A2'],
  ['#flight-ui .throttle-box', 'A2'], ['#jam-chip', 'A2'], ['#key-hints', 'A2'], ['#map-legend', 'A2'], ['#ctl-edit-bar', 'A2'], ['#gtac', 'A2'],
  ['#mp-bar', 'A2'], ['#mp-feed', 'A2'], ['#mp-score', 'A2'], ['#mp-hud-chat', 'A2'],
  ['canvas#view', 'B'],
];
// what stays round (thumb targets, the stick: the brief's §2 row 8-10)
const ROUND_OK = ['.round', '.gbtn', '#joy', '.joy-knob'];
// the old HUD's palette
const OLD = [['navy', [8, 13, 24]], ['amber', [255, 181, 71]], ['mint', [125, 255, 176]], ['lime', [185, 255, 120]], ['cyan', [98, 208, 255]], ['hairline', [150, 185, 230]]];
// (the canvases' old palette had three more: the red of an enemy, the yellow of caution and the white of a plain mark)
const OLD_CANVAS = [...OLD, ['red', [255, 93, 93]], ['yellow', [255, 210, 63]], ['white', [233, 237, 241]]];
// controls.js's PANELS (not exported; checked against the source below)
const PANELS = ['#flight-ui .telemetry', '#flight-ui .flight-top-right', '#warp', '#gmap', '#mp-bar', '#gai-bar', '#naval-bar'];

const UPDATE = process.argv.includes('--update') || process.env.UPDATE === '1';
const BASE = path.join(ROOT, 'test', 'baseline', 'hud-rects.json');
const SHOTS = process.env.SHOTS || null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const ALL_SIZES = [[360, 640, true], [390, 844, true], [430, 932, true], [844, 390, true], [1280, 720, false], [1920, 1080, false]];
const SIZES = process.env.SIZES ? ALL_SIZES.filter((s) => process.env.SIZES.split(',').includes(`${s[0]}x${s[1]}`)) : ALL_SIZES;
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null, want = (n) => !ONLY || ONLY.includes(n);
const srv = await serve(), b = await launch(), errs = [];
const ok = checks('hud-skin: the in-game HUD\'s rects, the old look gone surface by surface, contrast, the editor\'s outlines');
const base = fs.existsSync(BASE) ? JSON.parse(fs.readFileSync(BASE, 'utf8')) : { fonts: null, rects: {} };
const got = {}; // this run's rects
let fontsNow = null;
const t0 = Date.now();

const src = fs.readFileSync(path.join(ROOT, 'js', 'controls.js'), 'utf8'), pm = src.match(/const PANELS = (\[[^\]]*\])/);
ok('the test\'s PANELS list is controls.js\'s', pm && JSON.stringify(eval(pm[1])) === JSON.stringify(PANELS), pm && pm[1]);
const doneSel = SURFACES.filter(([, p]) => PHASES.includes(p)).map(([s]) => s);
if (!doneSel.length) console.log(`skip  the old look and contrast checks: no restyle phase done yet (DONE = [${DONE.join(', ')}]; PHASE=A1 checks A1's surfaces)`);
else console.log(`# surfaces checked as done (${PHASES.join(', ')}): ${doneSel.length}`);

// ---- in the page
const frames = (page, n = 3) => page.evaluate((n) => new Promise((done) => { let i = 0; const f = () => (++i >= n ? done() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
const simWait = async (page, dt) => { const t = await page.evaluate(() => Flight.time); await page.waitForFunction(([t, dt]) => Flight.time > t + dt, [t, dt], { timeout: 240000 }); };
const FONTS = ['400 12px "Chakra Petch"', '500 12px "Chakra Petch"', '600 12px "Chakra Petch"', '700 12px "Chakra Petch"', '500 12px "Barlow Condensed"', '600 12px "Barlow Condensed"', '700 12px "Barlow Condensed"',
  '400 12px "Barlow"', '500 12px "Barlow"', '600 12px "Barlow"', '700 12px "Barlow"', '400 12px "IBM Plex Mono"', '500 12px "IBM Plex Mono"', '600 12px "IBM Plex Mono"',
  '700 24px "Big Shoulders Stencil Display"', '800 24px "Big Shoulders Stencil Display"', '900 24px "Big Shoulders Stencil Display"'];
// every web font the HUD might use, loaded (they load lazily, when first used: rects must not depend on what was drawn first)
const loadFonts = (page) => page.evaluate(async (F) => {
  const out = {};
  for (const f of F) { try { await Promise.race([document.fonts.load(f), new Promise((r) => setTimeout(r, 8000))]); } catch (e) { /* offline */ } }
  await document.fonts.ready;
  // (loaded: a face of that family and weight is in, not document.fonts.check, which is true when no face is declared at all)
  for (const f of F) { const [, w, fam] = f.match(/^(\d+) \S+ "(.+)"$/); out[f] = [...document.fonts].some((x) => x.family.replace(/["']/g, '') === fam && String(x.weight) === w && x.status === 'loaded'); }
  return out;
}, FONTS);
// a state's own boxes beyond CTL and PANELS (a room's bar, scoreboard and chat; the editor's bar), each element its own key;
// "H " measures only the height (a kill-feed chip's width is its names')
const ROOM = ['#mp-bar .mp-bar-main', '#mp-phase', '#mp-timer', '#mp-bar .mp-bar-track', '#mp-bar-info', '#mp-ground', '#mp-tk0', '#mp-zones', '#mp-tk1', '#mp-cap',
  '#mp-spawn-btn', '#mp-score-btn', '#mp-ready-btn', '#mp-lineup', '#mp-lineup .mp-slot', '#mp-score', '#mp-score h3', '#mp-score table', '#mp-score tr', '#mp-hud-chat',
  '#mp-hud-log > div', '#mp-hud-input', 'H #mp-feed .kf'];
const EDIT = ['#ctl-edit-bar', '#ctl-edit-bar .ce-head', '#ctl-edit-bar .ce-head .btn', '#ctl-edit-bar .ce-tip', '#ctl-edit-bar .ce-slider', '#ctl-edit-bar .ce-foot',
  '#ctl-edit-bar .ce-seg', '#ctl-edit-bar .ce-seg .kind-btn', '#ctl-edit-bar .ce-foot .btn'];
const measure = (page, extra = []) => page.evaluate(([PANELS, extra]) => {
  const r1 = (n) => Math.round(n * 10) / 10, rect = (sel) => {
    const e = document.querySelector(sel);
    if (!e) return null;
    const cs = getComputedStyle(e), r = e.getBoundingClientRect();
    return e.hidden || cs.display === 'none' || cs.visibility === 'hidden' || !r.width || !r.height ? null : [r1(r.left), r1(r.top), r1(r.width), r1(r.height)];
  };
  const r = {};
  for (const [k, c] of Object.entries(Controls.CTL)) r[k] = rect(c[0]);
  for (const p of PANELS) r[p] = rect(p);
  for (const x of extra) {
    const h = x.startsWith('H '), sel = h ? x.slice(2) : x;
    document.querySelectorAll(sel).forEach((e, i) => { const cs = getComputedStyle(e), b = e.getBoundingClientRect(); if (e.hidden || cs.display === 'none' || !b.width) return; r[`${x} ${i}`] = h ? [0, 0, 0, r1(b.height)] : [r1(b.left), r1(b.top), r1(b.width), r1(b.height)]; });
  }
  return { z: Controls.z, pc: document.body.classList.contains('pc'), r };
}, [PANELS, extra]);
// measured until two looks 400 ms apart agree
async function settled(page, extra) {
  let a = await measure(page, extra);
  for (let i = 0; i < 5; i++) { await page.waitForTimeout(400); const c = await measure(page, extra); if (JSON.stringify(c) === JSON.stringify(a)) return c; a = c; }
  return a;
}
const diffRects = (A, B) => {
  const d = [];
  if (A.z !== B.z) d.push(`z ${B.z} → ${A.z}`);
  for (const k of new Set([...Object.keys(A.r), ...Object.keys(B.r)])) {
    const x = A.r[k], y = B.r[k];
    if (!x !== !y || (x && x.some((v, i) => Math.abs(v - y[i]) > 0.5))) d.push(`${k} ${JSON.stringify(y)} → ${JSON.stringify(x)}`);
  }
  return d;
};
function compareRects(tag, key, m) {
  got[key] = m;
  if (UPDATE) return;
  const B = base.rects[key];
  if (!B) { ok(`${tag}: rects (no baseline for "${key}": run with --update on main)`, false); return; }
  let ref = B;
  if (!key.startsWith('nofonts ') && base.fonts && fontsNow && JSON.stringify(base.fonts) !== JSON.stringify(fontsNow)) {
    // (offline: none loaded, so the fonts-blocked baseline is the one to meet; some loaded and some not: neither is)
    const none = Object.values(fontsNow).every((v) => !v);
    ref = none ? base.rects['nofonts ' + key] : null;
    if (!ref) { ok(`${tag}: rects (the web fonts that loaded differ from the baseline's${none ? ', and there is no fonts-blocked baseline for it' : ': only some loaded'})`, false, fontsNow); return; }
    console.log(`note  ${tag}: no web fonts loaded: compared with the fonts-blocked baseline`);
  }
  const d = diffRects(m, ref);
  ok(`${tag}: every control and panel where it was and as big (±0.5 px), the same UI scale ${m.z}`, !d.length, d.slice(0, 8));
}

// the old look and contrast, in the surfaces done
const audit = (page, args) => page.evaluate(({ sel, OLD, OLD_CANVAS, ROUND_OK, held }) => {
  // (held: every round thumb button shown pressed for the look, and put back, within this one task, so nothing reads it)
  const pressed = held ? [...document.querySelectorAll('#flight-ui .round:not(.held)')] : [];
  for (const e of pressed) e.classList.add('held');
  try {
  const lab = ([r, g, b]) => {
    const f = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }, R = f(r), G = f(g), B = f(b);
    const X = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047, Y = R * 0.2126 + G * 0.7152 + B * 0.0722, Z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
    const h = (t) => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116);
    return [116 * h(Y) - 16, 500 * (h(X) - h(Y)), 200 * (h(Y) - h(Z))];
  };
  const OL = OLD.map(([n, c]) => [n, lab(c)]), OLC = (OLD_CANVAS || OLD).map(([n, c]) => [n, lab(c)]);
  const old = (c, list = OL) => { // a colour [r,g,b,a] near the old palette: its name, or null
    if (!c || c[3] < 0.05) return null;
    const L = lab(c);
    for (const [n, o] of list) if (Math.hypot(L[0] - o[0], L[1] - o[1], L[2] - o[2]) < 10 && (n !== 'navy' || L[2] < -3)) return n;
    return null;
  };
  const parse = (s) => [...String(s).matchAll(/rgba?\(([^)]+)\)/g)].map((m) => { const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; });
  const shown = (e) => { const r = e.getBoundingClientRect(), cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
  const ownText = (e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
  const name = (e) => (e.id ? '#' + e.id : e.tagName.toLowerCase() + (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/).join('.') : ''));
  const roots = new Set();
  for (const s of sel) if (!s.startsWith('canvas')) document.querySelectorAll(s).forEach((e) => roots.add(e));
  const els = new Set();
  for (const r of roots) { if (shown(r)) els.add(r); r.querySelectorAll('*').forEach((e) => { if (shown(e)) els.add(e); }); }
  const bad = [], text = { n: 0, overView: 0 }, low = [];
  const lum = ([r, g, b]) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const over = (top, under) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3]));
  const look = (e, cs, who) => {
    const hit = (what, c) => { const n = old(c); if (n) bad.push(`${who} ${what} ${n} rgba(${c.map((v) => +(+v).toFixed(2)).join(',')})`); };
    for (const c of parse(cs.backgroundColor)) hit('background', c);
    for (const c of parse(cs.backgroundImage)) hit('gradient', c);
    for (const c of parse(cs.boxShadow)) hit('shadow', c);
    for (const s of ['Top', 'Right', 'Bottom', 'Left']) if (parseFloat(cs[`border${s}Width`]) > 0 && cs[`border${s}Style`] !== 'none') for (const c of parse(cs[`border${s}Color`])) hit(`border-${s.toLowerCase()}`, c);
    if (who.includes('::') ? cs.content && cs.content !== 'none' && cs.content !== 'normal' && cs.content !== '""' : ownText(e) || e.querySelector(':scope > svg') || e.dataset.icon) for (const c of parse(cs.color)) hit('text', c);
    const round = !who.includes('::') && ROUND_OK.some((q) => e.matches(q));
    if (!round) for (const s of ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft']) if (parseFloat(cs[`border${s}Radius`]) >= 999) { bad.push(`${who} radius ${cs[`border${s}Radius`]}`); break; }
  };
  for (const e of els) {
    const who = name(e), cs = getComputedStyle(e);
    look(e, cs, who);
    for (const p of ['::before', '::after']) { const ps = getComputedStyle(e, p); if (ps.content && ps.content !== 'none' && ps.content !== 'normal') look(e, ps, who + p); }
    // contrast: a text on a panel (a background somewhere between it and its surface); text right over the view is counted apart
    if (!ownText(e)) continue;
    text.n++;
    const col = parse(cs.color)[0];
    if (!col || col[3] < 0.05) continue;
    const layers = [];
    for (let a = e; a && a !== document.body; a = a.parentElement) {
      const s = getComputedStyle(a), bg = parse(s.backgroundColor)[0];
      if (bg && bg[3] > 0.02) layers.push(bg);
      else { const g = parse(s.backgroundImage).filter((c) => c[3] > 0.02); if (g.length) layers.push([0, 1, 2, 3].map((i) => g.reduce((t, c) => t + c[i], 0) / g.length)); }
      if (roots.has(a)) break;
    }
    if (!layers.length) { text.overView++; continue; }
    let worst = 99;
    for (const sky of [[255, 255, 255], [13, 32, 48]]) {
      let under = sky;
      for (let i = layers.length - 1; i >= 0; i--) under = over(layers[i], under);
      worst = Math.min(worst, ratio(over(col, under), under));
    }
    if (worst < 4.5) low.push(`${who} "${e.textContent.trim().slice(0, 20)}" ${worst.toFixed(2)}:1`);
  }
  // the overlay canvas (phase B): pixels in the old palette, in flight only (in the hangar #view is the builder's
  // blueprint, which the HUD restyle leaves alone)
  let canvas = null;
  // (the map's and the globe's own canvas: mapCheck's, with the bodies' discs left out)
  if (sel.includes('canvas#view') && App.scene === 'flight' && !document.body.classList.contains('drone') && !document.body.classList.contains('mapping')) {
    const c = document.querySelector('#view'), g = c.getContext('2d'), d = g.getImageData(0, 0, c.width, c.height).data, n = {};
    let drawn = 0;
    for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 200) continue; drawn++; const k = old([d[i], d[i + 1], d[i + 2], 1], OLC); if (k) n[k] = (n[k] || 0) + 1; }
    canvas = { drawn, old: n };
  }
  return { checked: els.size, bad, text, low, canvas };
  } finally { for (const e of pressed) e.classList.remove('held'); }
}, args);
async function oldLook(page, tag) {
  if (!doneSel.length) return;
  const a = await audit(page, { sel: doneSel, OLD, OLD_CANVAS, ROUND_OK });
  ok(`${tag}: no old HUD colours or pills left in the surfaces done (${a.checked} elements)`, !a.bad.length, a.bad.slice(0, 10));
  ok(`${tag}: every text on a panel at least 4.5:1 over a white sky and the dark sea (${a.text.n - a.text.overView} on panels, ${a.text.overView} over the view)`, !a.low.length, a.low.slice(0, 10));
  if (a.canvas) { const n = Object.values(a.canvas.old).reduce((s, v) => s + v, 0); ok(`${tag}: the HUD canvas drawn in the new palette (${n} of ${a.canvas.drawn} drawn pixels in the old one)`, n <= 40, a.canvas.old); }
  const h = await audit(page, { sel: doneSel, OLD, ROUND_OK, held: true });
  ok(`${tag}: held, every round button's text at least 4.5:1 on its pressed fill, no old colours`, !h.low.length && !h.bad.length, [...h.low, ...h.bad].slice(0, 10));
}

// the editor's outlines: three screenshots (as they are, outlines transparent, as they are again), compared in a page of
// their own
let lab = null;
async function outlines(page, tag, probe) {
  const ctl = await page.evaluate(() => {
    const E = Controls._S.editing, hud = E ? E.hud : Controls.hud(), out = [];
    for (const [k, c] of Object.entries(Controls.CTL)) {
      if (c[2] !== 'both' && c[2] !== hud) continue;
      const e = document.querySelector(c[0]);
      if (!e) continue;
      const r = e.getBoundingClientRect(), cs = getComputedStyle(e);
      if (!r.width || !r.height || cs.display === 'none' || cs.visibility === 'hidden' || cs.outlineStyle === 'none') continue;
      const s = (+e.style.scale || 1) * Controls.z;
      const rad = cs.borderTopLeftRadius.endsWith('%') ? (parseFloat(cs.borderTopLeftRadius) / 100) * Math.min(r.width, r.height) : parseFloat(cs.borderTopLeftRadius) * s;
      const o0 = parseFloat(cs.outlineOffset) * s, o1 = (parseFloat(cs.outlineOffset) + parseFloat(cs.outlineWidth)) * s;
      out.push({ k, l: r.left, t: r.top, r: r.right, b: r.bottom, rad: Math.min(rad || 0, r.width / 2, r.height / 2), o0, o1, band: Math.ceil(Math.max(0, o1)) + 2, clip: cs.clipPath });
    }
    return out;
  });
  // (the editor's own bar out of the way while they're taken: it lies over some controls by design, wherever it docks;
  // and the HUD's pulses held still, so only the outlines differ)
  await page.evaluate(() => { const s = document.createElement('style'); s.id = '__noBar'; s.textContent = '#ctl-edit-bar { visibility: hidden !important; } #flight-ui, #flight-ui * { animation-play-state: paused !important; }'; document.head.append(s); });
  await frames(page, 2);
  const A = await page.screenshot();
  await page.evaluate(() => { const s = document.createElement('style'); s.id = '__noOutline'; s.textContent = '#flight-ui, #flight-ui * { outline-color: transparent !important; }'; document.head.append(s); });
  await frames(page, 2);
  const B = await page.screenshot();
  await page.evaluate(() => document.querySelector('#__noOutline').remove());
  await frames(page, 2);
  const A2 = await page.screenshot();
  await page.evaluate(() => document.querySelector('#__noBar').remove());
  if (!lab) { lab = await b.newPage(); await lab.setContent('<canvas></canvas>'); }
  const res = await lab.evaluate(async ({ imgs, ctl }) => {
    const px = [];
    for (const s of imgs) {
      const im = new Image(); im.src = 'data:image/png;base64,' + s; await im.decode();
      const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const g = c.getContext('2d'); g.drawImage(im, 0, 0);
      px.push({ w: im.width, h: im.height, d: g.getImageData(0, 0, im.width, im.height).data });
    }
    const [a, b2, a2] = px, W = a.w, H = a.h;
    const at = (x, y) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= W || y >= H) return false; const i = (y * W + x) * 4; let ab = 0, aa = 0; for (let j = 0; j < 3; j++) { ab += Math.abs(a.d[i + j] - b2.d[i + j]); aa += Math.abs(a.d[i + j] - a2.d[i + j]); } return ab > 12 && aa <= 3; };
    const out = {};
    for (const c of ctl) {
      const cx = (c.l + c.r) / 2, cy = (c.t + c.b) / 2, sides = {}, hx = (c.r - c.l) / 2, hy = (c.b - c.t) / 2;
      // (only pixels on this control's own ring count: its box, rounded as it is, grown by the outline's offset and width)
      const ring = (x, y) => { const qx = Math.abs(x - cx) - (hx - c.rad), qy = Math.abs(y - cy) - (hy - c.rad), d = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - c.rad; return d >= c.o0 - 1.5 && d <= c.o1 + 1.5; };
      const scan = (x0, y0, dx, dy, len) => { for (let s = 0; s <= len; s++) { const x = x0 + dx * s, y = y0 + dy * s; if (ring(x, y) && at(x, y)) return true; } return false; };
      const side = (name, n, pt) => { let hit = 0; for (let i = 0; i < n; i++) if (pt(0.1 + (0.8 * (i + 0.5)) / n)) hit++; sides[name] = hit / n; };
      const nx = Math.max(6, Math.round((c.r - c.l) / 2)), ny = Math.max(6, Math.round((c.b - c.t) / 2));
      side('top', nx, (f) => scan(c.l + (c.r - c.l) * f, c.t - c.band, 0, 1, c.band + (cy - c.t)));
      side('bottom', nx, (f) => scan(c.l + (c.r - c.l) * f, c.b + c.band, 0, -1, c.band + (c.b - cy)));
      side('left', ny, (f) => scan(c.l - c.band, c.t + (c.b - c.t) * f, 1, 0, c.band + (cx - c.l)));
      side('right', ny, (f) => scan(c.r + c.band, c.t + (c.b - c.t) * f, -1, 0, c.band + (c.r - cx)));
      out[c.k] = sides;
    }
    return out;
  }, { imgs: [A, B, A2].map((x) => x.toString('base64')), ctl });
  const bad = [];
  for (const c of ctl) { const s = res[c.k]; for (const [n, f] of Object.entries(s)) if (f < 0.25) bad.push(`${c.k} ${n} ${Math.round(f * 100)}%${c.clip !== 'none' ? ' (clip-path ' + c.clip.slice(0, 30) + ')' : ''}`); }
  if (probe) return bad;
  ok(`${tag}: the editor's outline drawn on all four sides of each of ${ctl.length} movable controls (none clipped)`, ctl.length > 0 && !bad.length, bad.slice(0, 10));
}

async function shot(page, name) { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`) }); }
// a template launched (as the player does, from its spawn) or a plane put in the air; drawing off while the sim runs
async function start(page, key, air) {
  await page.evaluate(() => { try { if (Controls.editing) Controls.editDone(); } catch (e) {} try { UI.closeModal(); } catch (e) {} if (Flight.running) try { Flight.setPaused(false); } catch (e) {} });
  await page.evaluate(async ([key, air]) => {
    await Render3D.load();
    Render3D.skipDraw = true;
    App.toBuild(); Builder.loadTemplate(key); store.set('rss.flight', null);
    if (air) { App.showScene('flight'); Flight.start(Builder.serialize(), { place: { e: 0, z: 0, yaw: 0, air: { alt: 1500, speed: 200 } } }); } else App.launch();
  }, [key, !!air]);
  await page.waitForFunction(() => Flight.running && Flight.active && Flight.time > 0.6, null, { timeout: 240000 });
}
// drawing back on, the ground HUD's places looked up (once a second), fonts in: measured, checked, pictured
async function capture(page, tag, key, name, noRects, extra) {
  // (past 3 s of flight Recover may show, by the craft's state: measured past 4.5 s, so the same every run)
  await page.waitForFunction(() => Flight.paused || Flight.time > 4.5, null, { timeout: 240000 });
  await page.evaluate(() => { Render3D.skipDraw = false; App.redraw && App.redraw(); });
  await page.waitForTimeout(1300);
  await frames(page, 3);
  if (!noRects) compareRects(tag, key, await settled(page, extra));
  await oldLook(page, tag);
  if (MARKS[name.replace(/-\d+x\d+$/, '')]) await markContrast(page, tag, MARKS[name.replace(/-\d+x\d+$/, '')]);
  await shot(page, name);
}
// Phase B: a canvas mark reads over the view (the brief's §1.5): the Aim circle over the sky (plane-aim) and the ground
// HUD's crosshair over the sea (ship: the view put down on the water for it, and back), and the gun's ring in lamp green
// over the Tank Range's grass (tank: the reticle on the crosshair, the gun laid; only the ring's own greens are its core).
// Two shots of the mark's square, the HUD canvas shown and hidden; the pixels that change are the mark's (its core the
// brightest, its dark under-stroke the darkest), the hidden shot's median in the same ring the view behind it. The core
// must stand 3:1 (WCAG's for marks) off the view or off its own under-stroke (on a white sky the rim is what carries it),
// and 1.2:1 off the view whatever its rim (a mark the colour of what's behind it, held up by its rim alone, is lost: the
// paper circle over a pale noon sky stands about 1.34:1, a circle in the sky's own colour 1.02:1).
const MARKS = { 'plane-aim': 'aim', ship: 'cross', tank: 'ring' };
async function markContrast(page, tag, kind) {
  if (!PHASES.includes('B')) return;
  const pitch = kind === 'cross' ? await page.evaluate(() => { const p = [Flight.aimYaw, Flight.aimPitch]; Flight.aimYaw += Math.PI / 2; Flight.aimPitch = -0.2; return p; }) : null; // (off her beam, down on the sea)
  if (pitch != null) { await frames(page, 4); await page.waitForTimeout(300); }
  const m = await page.evaluate((kind) => {
    if (kind === 'aim') {
      const v = Flight.active, D = Flight.flyDir;
      if (!Flight.flyAim || !v || !D) return null;
      const bp = bodyPos(v.body, Flight.time), c = Render3D.project(bp.x + v.x + D.x * 2000, bp.y + v.y + D.y * 2000, v.z + D.z * 2000);
      return c.behind ? null : { x: c.x, y: c.y, r0: 13, r1: 21 };
    }
    if (kind === 'ring') { const c = hexToRgb(HUDC.lock); return Flight.groundAim && !Flight.sight ? { x: App.W / 2, y: App.H / 2, r0: 6, r1: 13, core: c } : null; }
    return Flight.groundAim && !Flight.sight ? { x: App.W / 2, y: App.H / 2, r0: 4, r1: 15 } : null;
  }, kind);
  if (!m) { ok(`${tag}: a ${{ aim: 'circle', cross: 'crosshair', ring: 'ring' }[kind]} to sample`, false); return; }
  const clip = { x: Math.round(m.x) - 24, y: Math.round(m.y) - 24, width: 48, height: 48 };
  const A = await page.screenshot({ clip });
  if (SHOTS) fs.writeFileSync(path.join(SHOTS, `mark-${tag.replace(/ /g, '-')}.png`), A);
  await page.evaluate(() => { document.querySelector('#view').style.visibility = 'hidden'; });
  await frames(page, 1);
  const B = await page.screenshot({ clip });
  await page.evaluate((pitch) => { document.querySelector('#view').style.visibility = ''; if (pitch) { Flight.aimYaw = pitch[0]; Flight.aimPitch = pitch[1]; } }, pitch);
  if (!lab) { lab = await b.newPage(); await lab.setContent('<canvas></canvas>'); }
  const r = await lab.evaluate(async ({ imgs, m, clip }) => {
    const px = [];
    for (const s of imgs) { const im = new Image(); im.src = 'data:image/png;base64,' + s; await im.decode(); const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const g = c.getContext('2d'); g.drawImage(im, 0, 0); px.push({ w: im.width, d: g.getImageData(0, 0, im.width, im.height).data }); }
    const lum = (d, i) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(d[i]) + 0.7152 * f(d[i + 1]) + 0.0722 * f(d[i + 2]); };
    const [a, b2] = px, W = a.w, bg = [];
    let hi = -1, lo = 2, n = 0;
    for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
      const d = Math.hypot(x + clip.x + 0.5 - m.x, y + clip.y + 0.5 - m.y);
      if (d < m.r0 || d > m.r1) continue;
      const i = (y * W + x) * 4, ch = Math.abs(a.d[i] - b2.d[i]) + Math.abs(a.d[i + 1] - b2.d[i + 1]) + Math.abs(a.d[i + 2] - b2.d[i + 2]);
      bg.push(lum(b2.d, i));
      if (ch <= 60) continue;
      const L = lum(a.d, i);
      lo = Math.min(lo, L);
      // (a ring's core: its own colour, within a blend's reach; the paper cross inside it isn't the ring)
      if (m.core && Math.abs(a.d[i] - m.core[0]) + Math.abs(a.d[i + 1] - m.core[1]) + Math.abs(a.d[i + 2] - m.core[2]) > 60) continue;
      n++; hi = Math.max(hi, L);
    }
    bg.sort((p, q) => p - q);
    const B = bg[bg.length >> 1], ratio = (p, q) => (Math.max(p, q) + 0.05) / (Math.min(p, q) + 0.05);
    return { n, bg: +B.toFixed(3), core: +hi.toFixed(3), rim: +lo.toFixed(3), offView: +ratio(hi, B).toFixed(2), offRim: +ratio(hi, lo).toFixed(2) };
  }, { imgs: [A, B].map((x) => x.toString('base64')), m, clip });
  const what = { aim: 'Aim circle', cross: 'crosshair', ring: "gun's lamp-green ring" }[kind];
  ok(`${tag}: the ${what} reads over the view (its core ${r.offView}:1 off the view, ${r.offRim}:1 off its own dark rim; the view's luminance ${r.bg})`, r.n >= 12 && Math.max(r.offView, r.offRim) >= 3 && r.offView >= 1.2, r);
}
// a room's overlays (#mp-bar in flight, the kill feed, the scoreboard, the chat), stubbed in the page with the game's own
// markup and builders (a real room is ground-battle.mjs's and mp-two-tabs.mjs's): checked for the old look and contrast and
// pictured, never measured (no room was up when the rects were baselined; taken down after)
const mpStub = (page, hangar) => page.evaluate((hangar) => {
  const bar = $('#mp-bar');
  bar.hidden = false; bar.classList.toggle('flight', !hangar);
  $('#mp-phase').textContent = hangar ? 'Build' : 'Battle'; $('#mp-phase').dataset.g = $('#mp-phase').textContent;
  $('#mp-timer').textContent = hangar ? '0:14' : '7:42'; $('#mp-timer-fill').style.transform = 'scaleX(0.6)';
  bar.classList.toggle('urgent', !!hangar);
  $('#mp-bar-info').hidden = !hangar; $('#mp-bar-info').innerHTML = ''; $('#mp-bar-info').append('$96k of $120k · ', el('span', { class: 'ok', text: 'fits' }));
  $('#mp-ground').hidden = !!hangar; $('#mp-tk0').textContent = '212'; $('#mp-tk1').textContent = '187';
  $('#mp-zones').replaceChildren(...[['A', ' us', 1], ['B', '', 0.4], ['C', ' them', 1]].map(([z, c, f]) => el('span', { class: 'mp-zone' + c }, el('i', { class: c.trim() || 'us', style: `transform: scaleX(${f})` }), el('b', { text: z }))));
  $('#mp-cap').hidden = !!hangar; $('#mp-cap-text').textContent = 'Taking B · 40%'; $('#mp-cap-fill').className = 'us'; $('#mp-cap-fill').style.transform = 'scaleX(0.4)';
  $('#mp-spawn-btn').hidden = true; $('#mp-score-btn').hidden = false; $('#mp-ready-btn').hidden = !hangar;
  $('#mp-lineup').hidden = !hangar;
  if (hangar) $('#mp-lineup').replaceChildren(...['Your build', 'TK-72', 'Leapard 1'].map((t, i) => el('button', { class: 'mp-slot' + (i ? '' : ' built') }, el('small', { text: String(i + 1) }), el('span', { text: t }))));
  if (hangar) return;
  const kf = (a, how, b) => el('div', { class: 'kf' }, el('span', { class: 't0', text: a }), el('span', { class: 'how', text: how }), el('span', { class: 't1', text: b }));
  $('#mp-feed').replaceChildren(kf('Wolf', 'shot down', 'Raven'), kf('Kestrel', 'knocked out', 'Badger'), el('div', { class: 'kf', text: 'Raven joined the room' }));
  const P = [['Wolf', 0, 4, 2, 1, 640], ['Kestrel', 0, 2, 1, 0, 410], ['Raven', 1, 1, 0, 2, 180], ['Badger', 1, 0, 1, 3, 90]].map(([name, team, kills, caps, deaths, score], i) => ({ pid: i + 1, name, team, kills, caps, deaths, score, ping: 40 + i * 9, alive: i !== 3 }));
  const head = 'Scoreboard · 2V2 · tickets 212 – 187';
  $('#mp-score').replaceChildren(el('h3', { text: head, 'data-g': head }), MPUI.scoreTable(P, true));
  $('#mp-score').hidden = false;
  $('#mp-hud-log').replaceChildren(el('div', null, el('b', { class: 't0', text: 'Wolf: ' }), document.createTextNode('B is ours, push to C')), el('div', null, el('b', { class: 't1', text: 'Raven: ' }), document.createTextNode('gg')));
  $('#mp-hud-chat').hidden = false; $('#mp-hud-input').hidden = false;
}, !!hangar);
const mpUnstub = (page) => page.evaluate(() => {
  for (const s of ['#mp-bar', '#mp-score', '#mp-hud-chat', '#mp-hud-input', '#mp-lineup', '#mp-cap', '#mp-ground', '#mp-ready-btn']) $(s).hidden = true;
  $('#mp-bar').classList.remove('flight', 'urgent'); $('#mp-feed').replaceChildren(); $('#mp-hud-log').replaceChildren(); $('#mp-bar-info').hidden = false;
});

// Phase D: a canvas label over the 3D view reads over a pale sky on its dark rim (the owner's "change those"). A missile lock
// forced on a point 1.5 km down the plane's path (Combat.drawHUD wrapped: its seeker's candidate and lock, a target-like
// point, set each frame),
// the LOCK label found by its fillText; the 3D view hidden over a pale sky (#e4ecf2) so what is behind is known; two
// shots of the label's box, the HUD canvas shown and hidden. The pixels that change are the label's: the darkest its rim
// (3:1 off the sky at least) and the lamp-green core 3:1 off that rim, and plenty of them dark. With the rim taken away
// (HUDC.rim drawn as a bare fillText) the same check must fail: it bites.
async function labelRim(page, tag) {
  if (!PHASES.includes('B')) return;
  const set = (bare) => page.evaluate((bare) => {
    const v = Flight.active, sp = Math.hypot(v.vx, v.vy, v.vz) || 1, T = { x: v.x + (v.vx / sp) * 1500, y: v.y + (v.vy / sp) * 1500, z: v.z + (v.vz / sp) * 1500, vx: v.vx, vy: v.vy, vz: v.vz, parts: [1], dead: false };
    if (!Combat.__dh) Combat.__dh = Combat.drawHUD;
    if (!HUDC.__rim) HUDC.__rim = HUDC.rim;
    HUDC.rim = bare ? function (ctx, t, x, y) { ctx.fillText(t, x, y); } : HUDC.__rim;
    window.__lbl = null;
    const P = CanvasRenderingContext2D.prototype;
    if (!P.__ft) { P.__ft = P.fillText; P.fillText = function (t, x, y, ...a) { if (/^LOCK /.test(String(t)) && this.canvas.id === 'view') { const m = this.getTransform(), w = this.measureText(t).width, d = devicePixelRatio; window.__lbl = { x: (m.a * x + m.e) / d, y: (m.d * y + m.f) / d, w: (m.a * w) / d }; } return P.__ft.call(this, t, x, y, ...a); }; }
    Combat.drawHUD = function (...a) { Combat.S.cand = T; Combat.S.lock = T; Combat.S.lockT = 1; return Combat.__dh.apply(this, a); };
    document.querySelector('#view3d').style.visibility = 'hidden'; document.body.style.background = '#e4ecf2'; document.querySelector('#toasts').style.visibility = 'hidden'; // (nor a toast over it)
  }, bare);
  const measure = async (bare) => {
    await set(bare);
    await frames(page, 4); await page.waitForTimeout(250);
    const L = await page.evaluate(() => window.__lbl);
    if (!L) return null;
    const clip = { x: Math.max(0, Math.round(L.x - L.w / 2 - 6)), y: Math.max(0, Math.round(L.y - 16)), width: Math.round(L.w + 12), height: 24 };
    const A = await page.screenshot({ clip });
    await page.evaluate(() => { document.querySelector('#view').style.visibility = 'hidden'; });
    await frames(page, 1);
    const B = await page.screenshot({ clip });
    await page.evaluate(() => { document.querySelector('#view').style.visibility = ''; });
    if (SHOTS) fs.writeFileSync(path.join(SHOTS, `label-rim-${tag.replace(/ /g, '-')}${bare ? '-norim' : ''}.png`), A);
    if (!lab) { lab = await b.newPage(); await lab.setContent('<canvas></canvas>'); }
    return lab.evaluate(async ({ imgs, core }) => {
      const px = [];
      for (const s of imgs) { const im = new Image(); im.src = 'data:image/png;base64,' + s; await im.decode(); const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const g = c.getContext('2d'); g.drawImage(im, 0, 0); px.push({ w: im.width, h: im.height, d: g.getImageData(0, 0, im.width, im.height).data }); }
      const lum = (d, i) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(d[i]) + 0.7152 * f(d[i + 1]) + 0.0722 * f(d[i + 2]); };
      const ratio = (p, q) => (Math.max(p, q) + 0.05) / (Math.min(p, q) + 0.05);
      const [a, b2] = px, bg = [];
      let lo = 2, hi = -1, n = 0, dark = 0;
      for (let i = 0; i < a.d.length; i += 4) {
        const sky = lum(b2.d, i); bg.push(sky);
        if (Math.abs(a.d[i] - b2.d[i]) + Math.abs(a.d[i + 1] - b2.d[i + 1]) + Math.abs(a.d[i + 2] - b2.d[i + 2]) <= 60) continue;
        n++; const L = lum(a.d, i); lo = Math.min(lo, L);
        if (ratio(L, sky) >= 3) dark++;
        if (Math.abs(a.d[i] - core[0]) + Math.abs(a.d[i + 1] - core[1]) + Math.abs(a.d[i + 2] - core[2]) <= 60) hi = Math.max(hi, L);
      }
      bg.sort((p, q) => p - q);
      const B = bg[bg.length >> 1];
      return { n, dark, sky: +B.toFixed(3), rim: +lo.toFixed(3), core: +hi.toFixed(3), rimOff: +ratio(lo, B).toFixed(2), coreOffRim: hi < 0 ? 0 : +ratio(hi, lo).toFixed(2) };
    }, { imgs: [A, B].map((x) => x.toString('base64')), core: await page.evaluate(() => hexToRgb(HUDC.lock)) });
  };
  await page.waitForFunction(() => Flight.time > 4.5, null, { timeout: 240000 });
  await page.evaluate(() => { Render3D.skipDraw = false; });
  try {
    const r = await measure(false), r0 = await measure(true);
    const pass = (q) => !!q && q.n >= 20 && q.rimOff >= 3 && q.coreOffRim >= 3 && q.dark >= q.n * 0.25;
    ok(`${tag}: a LOCK label over a pale sky stands on its dark rim (the rim ${r && r.rimOff}:1 off the sky, the green ${r && r.coreOffRim}:1 off the rim, ${r && r.dark} of ${r && r.n} pixels dark)`, pass(r), r);
    ok(`${tag}: (the rim check bites: the label drawn without its rim fails it)`, !pass(r0), r0);
  } finally {
    await page.evaluate(() => {
      Combat.drawHUD = Combat.__dh; delete Combat.__dh; HUDC.rim = HUDC.__rim; delete HUDC.__rim;
      const P = CanvasRenderingContext2D.prototype; P.fillText = P.__ft; delete P.__ft;
      Combat.S.cand = null; Combat.S.lock = false; Combat.S.lockT = 0;
      document.querySelector('#view3d').style.visibility = ''; document.body.style.background = ''; document.querySelector('#toasts').style.visibility = '';
    });
    await frames(page, 2);
  }
}
// Phase D: the maps in the Field palette (map.js's solar system, globe.js's globe), consistent with the menus and the HUD:
// the overlay canvas read back with the Moon targeted (the target's ring, its orbit and the closest approach) and the
// rocket's path drawn: no more than a few dozen pixels within ΔE 10 of the maps' old inks (the magenta target, the navy
// backdrop and outlines, the cyan, amber, purple and mint paths, the red impact), and some in the new ones (paper and the
// signal yellow, lamp green or pale blue). The stars and the bodies' own colours are the sky's, not the map's palette.
const OLD_MAP = [['magenta', [232, 120, 255]], ['navy', [4, 6, 12]], ['cyan', [98, 208, 255]], ['amber', [255, 181, 71]], ['purple', [180, 140, 255]], ['mint', [125, 255, 176]], ['red', [255, 93, 93]]];
async function mapCheck(page, tag, globe) {
  if (!PHASES.includes('B')) return;
  await frames(page, 4); await page.waitForTimeout(400);
  if (SHOTS) await shot(page, `${globe ? 'map-globe' : 'map-system'}-${tag.split(' ')[0]}`);
  const r = await page.evaluate(({ OLD_MAP }) => {
    const lab = ([r, g, b]) => {
      const f = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }, R = f(r), G = f(g), B = f(b);
      const X = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047, Y = R * 0.2126 + G * 0.7152 + B * 0.0722, Z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
      const h = (t) => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116);
      return [116 * h(Y) - 16, 500 * (h(X) - h(Y)), 200 * (h(Y) - h(Z))];
    };
    const OL = OLD_MAP.map(([n, c]) => [n, lab(c)]), NEW = [HUDC.text, HUDC.warn, HUDC.lock, HUDC.friend].map((c) => lab(hexToRgb(c)));
    const c = document.querySelector('#view'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, old = {};
    // (the system map's bodies: their discs and halos are their own colours, left out)
    const discs = [];
    if (!GlobeView.active) {
      const dpr = c.width / innerWidth, S = MapView.scale * dpr, ce = MapView.center(Flight);
      for (const b of BODIES) { const p = bodyPos(b, Flight.time); discs.push([c.width / 2 + (p.x - ce.x) * S, c.height / 2 - (p.y - ce.y) * S, Math.max(b.radius * S, 5 * dpr) * 1.2 + 8 * dpr]); }
    }
    let drawn = 0, now = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 200) continue;
      const x = (i >> 2) % c.width, y = ((i >> 2) / c.width) | 0;
      if (discs.some(([X, Y, R]) => (x - X) ** 2 + (y - Y) ** 2 < R * R)) continue;
      drawn++;
      const L = lab([d[i], d[i + 1], d[i + 2]]);
      for (const [n, o] of OL) if (Math.hypot(L[0] - o[0], L[1] - o[1], L[2] - o[2]) < 10 && (n !== 'navy' || L[2] < -3)) { old[n] = (old[n] || 0) + 1; break; }
      if (NEW.some((o) => Math.hypot(L[0] - o[0], L[1] - o[1], L[2] - o[2]) < 8)) now++;
    }
    return { drawn, old, now, target: Flight.target && Flight.target.name, globe: GlobeView.active };
  }, { OLD_MAP });
  const n = Object.values(r.old).reduce((a, v) => a + v, 0);
  ok(`${tag}: the ${globe ? 'globe' : 'solar system map'} drawn in the Field palette (${n} of ${r.drawn} drawn pixels in its old inks, ${r.now} in the new)`, r.globe === !!globe && n <= 40 && r.now >= 12, r);
}
const mapOpen = (p, globe) => p.evaluate((globe) => { const moon = BODIES.find((b) => b.name === 'Moon'); if (moon && Flight.target !== moon) Flight.setTarget(moon); if (!Flight.mapMode) Flight.toggleMap(); Flight.setMapView(globe ? 'globe' : 'system'); if (!globe) { MapView.focus = null; MapView.scale = (Math.min(innerWidth, innerHeight) * 0.42) / moon.orbitRadius; } }, globe); // (the Moon's orbit on the screen, the Earth a dot: the bodies' own colours out of the count)
const mapShut = (p) => p.evaluate(() => { if (Flight.mapMode) Flight.toggleMap(); Flight.setTarget(null); });
// a lock on the weapon chip: the HUD's own update held, the chip shot plain and locked; along its edge (a 3 px band inside its
// box) most pixels must change clearly (a ring you see, not a dimmed line), and the name's colour too
async function lockCheck(page) {
  if (!PHASES.includes('A2')) return;
  await page.evaluate(() => { Flight.__hs = Flight.updateHUD; Flight.updateHUD = function () {}; $('#btn-weapon').classList.remove('lock'); });
  await frames(page, 2);
  const r = await page.evaluate(() => { const b = $('#btn-weapon').getBoundingClientRect(); return { x: Math.floor(b.left), y: Math.floor(b.top), width: Math.ceil(b.width), height: Math.ceil(b.height) }; });
  const A = await page.screenshot({ clip: r });
  await page.evaluate(() => $('#btn-weapon').classList.add('lock'));
  await frames(page, 2);
  const B = await page.screenshot({ clip: r });
  if (!lab) { lab = await b.newPage(); await lab.setContent('<canvas></canvas>'); }
  const d = await lab.evaluate(async (imgs) => {
    const px = [];
    for (const s of imgs) { const im = new Image(); im.src = 'data:image/png;base64,' + s; await im.decode(); const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const g = c.getContext('2d'); g.drawImage(im, 0, 0); px.push({ w: im.width, h: im.height, d: g.getImageData(0, 0, im.width, im.height).data }); }
    const [a, b2] = px, W = a.w, H = a.h; let n = 0, hit = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const e = Math.min(x, y, W - 1 - x, H - 1 - y);
      if (e > 3 || (x < 8 && y < 8) || (x > W - 9 && y < 8) || (x < 8 && y > H - 9) || (x > W - 9 && y > H - 9)) continue; // (the band, its cut corners left out)
      const i = (y * W + x) * 4; n++;
      if (Math.abs(a.d[i] - b2.d[i]) + Math.abs(a.d[i + 1] - b2.d[i + 1]) + Math.abs(a.d[i + 2] - b2.d[i + 2]) > 90) hit++;
    }
    return { n, hit };
  }, [A, B].map((x) => x.toString('base64')));
  const ring = d.hit / Math.max(1, d.n);
  ok(`weapon chip: a lock shows as a ring round it (${Math.round(ring * 100)}% of its edge band changed clearly)`, ring > 0.3, d);
}

// ---- the states
const STATES = [
  ['buggy', async (p) => { await start(p, 'buggy'); await p.evaluate(() => { Flight.active.throttle = 0.6; }); await simWait(p, 1.5); }],
  ['tank', async (p) => { await start(p, 'tk72'); await p.waitForFunction(() => GroundAI.range && document.querySelector('#gai-bar'), null, { timeout: 120000 }).catch(() => {}); await simWait(p, 1.5); }],
  ['editor-ground', async (p) => { await p.evaluate(() => { Flight.setPaused(true); Controls.edit({}); }); await frames(p, 2); }, 'tank', { extra: EDIT }],
  ['tank-sight', async (p) => { await p.evaluate(() => Flight.setSight(true)); await simWait(p, 0.5); }, 'tank'],
  ['ship', async (p) => { await start(p, 'cyclon'); await simWait(p, 1); }],
  ['carrier', async (p) => { await start(p, 'nimits'); await simWait(p, 1); }],
  // (her AIR pad of orders open: touch only, a desktop has 8, 9 and 0)
  ['carrier-air', async (p) => { await p.evaluate(() => { const b = $('#btn-awing'); if (!b.hidden && b.getAttribute('aria-expanded') !== 'true') b.click(); }); await frames(p, 2); }, 'carrier',
    { noRects: true, after: (p) => p.evaluate(() => { const b = $('#btn-awing'); if (b.getAttribute('aria-expanded') === 'true') b.click(); }) }],
  ['plane-hold', async (p) => { await start(p, 'fs16', true); await p.evaluate(() => Flight.setSas('hold')); await simWait(p, 1); }],
  ['plane-aim', async (p) => { await p.evaluate(() => Flight.setSas('aim')); await simWait(p, 1); }, 'plane-hold'],
  // (a missile locked: the chip says so, its edge a ring that differs from the plain chip's: checked in the state's own step)
  ['weapon-lock', async (p) => { await lockCheck(p); }, 'plane-hold', { noRects: true, after: (p) => p.evaluate(() => { Flight.updateHUD = Flight.__hs; delete Flight.__hs; $('#btn-weapon').classList.remove('lock'); }) }],
  // (Phase D: a LOCK label over a pale sky on its dark rim, checked in the state's own step)
  ['label-rim', async (p) => { await labelRim(p, `${p.viewportSize().width}x${p.viewportSize().height} label-rim`); }, 'plane-hold', { noRects: true }],
  ['mp', async (p) => { await mpStub(p); }, 'plane-aim', { extra: ROOM, after: mpUnstub }],
  ['heli', async (p) => { await start(p, 'dragonfly'); await p.evaluate(() => { Flight.active.throttle = 0.9; }); await simWait(p, 3); }],
  ['drone', async (p) => { await start(p, 'bumble'); await p.evaluate(() => { Flight.droneLift = 1; }); await simWait(p, 2.6); await p.evaluate(() => { Flight.droneLift = 0; }); await simWait(p, 0.4); }],
  ['rocket-pad', async (p) => { await start(p, 'ares'); }],
  ['rocket-flight', async (p) => { await p.evaluate(() => { Flight.active.throttle = 1; Flight.stage(); }); await simWait(p, 3); }, 'rocket-pad'],
  // (Phase D: the map and the globe in the Field palette, the Moon targeted; checked once drawn, after capture; not measured)
  ['map-system', async (p) => { await mapOpen(p, false); }, 'rocket-flight', { noRects: true, after: async (p) => { await mapCheck(p, `${p.viewportSize().width}x${p.viewportSize().height} map-system`, false); await mapShut(p); } }],
  ['map-globe', async (p) => { await mapOpen(p, true); }, 'rocket-flight', { noRects: true, after: async (p) => { await mapCheck(p, `${p.viewportSize().width}x${p.viewportSize().height} map-globe`, true); await mapShut(p); } }],
  // (a room's bar in the hangar: outside #build-ui, it had no skin there at all)
  ['mp-hangar', async (p) => { await p.evaluate(() => { try { Flight.setPaused(false); } catch (e) {} App.toBuild(); Builder.loadTemplate('tk72'); }); await mpStub(p, true); await frames(p, 3); }, null, { extra: ROOM, after: mpUnstub }],
];
// each state after the one it continues from (tank-sight after tank...): an asked-for state brings its parents along
const needed = (n) => want(n) || STATES.some((x) => x[2] === n && needed(x[0]));
const run = STATES.filter(([n]) => needed(n));

for (const vp of run.length || want('editor') ? SIZES : []) {
  const sz = `${vp[0]}x${vp[1]}`, ctx = await b.newContext({ viewport: { width: vp[0], height: vp[1] }, hasTouch: vp[2], isMobile: vp[2] }), page = await ctx.newPage();
  watch(page, errs, sz + ' ');
  await openGame(page, srv.url, { hints: true, targets: 'practice' });
  const f = await loadFonts(page);
  if (!fontsNow) fontsNow = f;
  // the editor over the home screen (from Settings, as a player opens it): the air HUD, every control shown
  if (want('editor')) {
    await page.evaluate(() => { App.showSettings(); document.querySelector('#set-layout').click(); });
    await frames(page, 3); await page.waitForTimeout(500);
    compareRects(`${sz} editor`, `${sz} editor`, await settled(page, EDIT));
    await oldLook(page, `${sz} editor`);
    await outlines(page, `${sz} editor`);
    if (vp === SIZES[0]) { // the checks bite: a control given a chamfer's clip-path loses its outline; a navy pill in a done surface is found
      await page.evaluate(() => { document.querySelector('#sas-bar').style.clipPath = 'polygon(0 0, calc(100% - 9px) 0, 100% 9px, 100% 100%, 9px 100%, 0 calc(100% - 9px))'; });
      const cut = await outlines(page, '', true);
      await page.evaluate(() => { document.querySelector('#sas-bar').style.clipPath = ''; });
      ok('(the outline check bites: #sas-bar clipped by a chamfer is found)', cut.some((x) => x.startsWith('sas ')) && cut.every((x) => x.startsWith('sas ')), cut);
      await page.evaluate(() => { const d = document.createElement('div'); d.id = '__probe'; d.textContent = 'OLD'; d.style.cssText = 'position:fixed;left:40px;top:40px;padding:4px 10px;background:rgba(8,13,24,.82);color:#8494ab;border:1px solid rgba(150,185,230,.32);border-radius:999px'; document.querySelector('#flight-ui').append(d); });
      const r = await audit(page, { sel: ['#__probe'], OLD, ROUND_OK });
      await page.evaluate(() => document.querySelector('#__probe').remove());
      ok('(the old-look and contrast checks bite: a navy pill with dim text is found)', r.bad.some((x) => x.includes('navy')) && r.bad.some((x) => x.includes('hairline')) && r.bad.some((x) => x.includes('radius')) && r.low.length === 1, { bad: r.bad.length, low: r.low });
    }
    await shot(page, `editor-${sz}`);
    await page.evaluate(() => { Controls.editDone(); UI.closeModal(); });
  }
  await page.waitForFunction(() => Terrain.earthMap.state !== 'loading', null, { timeout: 180000 });
  for (const [name, go] of run) {
    const tag = `${sz} ${name}`;
    const opt = (STATES.find((x) => x[0] === name) || [])[3] || {};
    try {
      await go(page);
      if (!want(name)) continue;
      await capture(page, tag, tag, `${name}-${sz}`, opt.noRects, opt.extra);
      if (opt.after) await opt.after(page);
      if (name === 'editor-ground') { await outlines(page, tag); await page.evaluate(() => { Controls.editDone(); Flight.setPaused(false); }); }
    } catch (e) { ok(`${tag}: reached`, false, e.message.split('\n')[0]); }
  }
  await ctx.close();
}

// ---- an old saved layout (controls moved, sized and faded in both orientations) lands where it did
const LAYOUT = {
  portrait: { air: { fire: { x: -110, y: -150, s: 1.5, o: 0.5 }, sas: { x: 24, y: -60, s: 0.8, o: 1 }, throttle: { x: -20, y: 30, s: 1.2, o: 0.8 }, joy: { x: 30, y: -40, s: 1.25, o: 1 }, chip: { x: -40, y: -20, s: 1, o: 0.7 } },
    ground: { fire: { x: -60, y: -90, s: 1.3, o: 1 }, sight: { x: -30, y: -40, s: 0.8, o: 1 }, gmap: { x: 10, y: 40, s: 0.8, o: 0.6 }, ammo: { x: 0, y: -50, s: 1.1, o: 1 }, joy: { x: 20, y: -20, s: 1, o: 0.9 } } },
  landscape: { air: { fire: { x: -80, y: -40, s: 1.2, o: 0.6 }, sas: { x: 40, y: 10, s: 0.9, o: 1 }, stage: { x: -30, y: -20, s: 0.8, o: 1 }, joy: { x: 40, y: -10, s: 0.9, o: 1 } },
    ground: { fire: { x: -50, y: -30, s: 1.1, o: 1 }, sight: { x: -20, y: 20, s: 0.9, o: 1 }, gmap: { x: -10, y: 30, s: 0.7, o: 0.8 }, ammo: { x: 30, y: -20, s: 1, o: 1 } } },
};
// and at UI size 150%, where Controls.fit searches for the largest scale that fits (at 100% it has nothing to search)
for (const [what, L, set] of [['layout', LAYOUT, {}], ['ui150', null, { uiSize: 1.5 }]]) if (want(what)) for (const vp of [[390, 844, true], [844, 390, true]]) {
  const sz = `${vp[0]}x${vp[1]}`, ctx = await b.newContext({ viewport: { width: vp[0], height: vp[1] }, hasTouch: true, isMobile: true }), page = await ctx.newPage();
  watch(page, errs, `${what} ${sz} `);
  await openGame(page, srv.url, { hints: true, targets: 'practice', ...set });
  if (L) { await page.evaluate((L) => localStorage.setItem('rss.layout', JSON.stringify(L)), L); await page.reload(); await page.waitForTimeout(400); }
  await loadFonts(page);
  await page.waitForFunction(() => Terrain.earthMap.state !== 'loading', null, { timeout: 180000 });
  for (const [name, go] of [['plane', (p) => start(p, 'fs16', true)], ['tank', (p) => start(p, 'tk72')]]) {
    const tag = `${what} ${sz} ${name}`;
    try {
      await go(page); await simWait(page, 0.5);
      if (L) { const placed = await page.evaluate(() => document.querySelector('#btn-fire').style.translate); ok(`${tag}: the saved layout applied (FIRE moved: ${placed})`, !!placed, placed); }
      await capture(page, tag, tag, `${what}-${name}-${sz}`);
    } catch (e) { ok(`${tag}: reached`, false, e.message.split('\n')[0]); }
  }
  await ctx.close();
}

// ---- the stage box as each vehicle's own (the owner's "staging is mostly only for rockets"): a rocket's STAGE; a plane's
// START ENGINE, which stages exactly as STAGE did, then its ENGINE switch (off: no thrust, no flame, the throttle where it
// was; on: back), the engine key, a save and restore with the engine off; a helicopter's START ROTOR; a buggy with no box
// (the editor still shows it); a plane with stages after its engine (the Hopper's rows flown as a plane: RELEASE, CHUTE)
if (want('stage-acts')) for (const vp of [[390, 844, true], [1280, 720, false]]) {
  const sz = `${vp[0]}x${vp[1]}`, ctx = await b.newContext({ viewport: { width: vp[0], height: vp[1] }, hasTouch: vp[2], isMobile: vp[2] }), page = await ctx.newPage();
  watch(page, errs, `stage-acts ${sz} `);
  await openGame(page, srv.url, { hints: true, targets: 'off' });
  await loadFonts(page);
  await page.waitForFunction(() => Terrain.earthMap.state !== 'loading', null, { timeout: 180000 });
  const box = () => page.evaluate(() => {
    Flight.updateHUD(true);
    const e = document.querySelector('#flight-ui .stage-box'), r = e.getBoundingClientRect(), bt = document.querySelector('#btn-stage'), br = bt.getBoundingClientRect(), v = Flight.active;
    const eng = v.parts.filter((p) => p.def.thrust);
    return { shown: getComputedStyle(e).display !== 'none' && r.width > 0, w: r.width, h: r.height, bw: br.width, bh: br.height, word: bt.innerText.trim(), cls: e.className, hint: $('#hint-text').textContent,
      on: eng.map((p) => !!p.active).join(), firing: eng.reduce((s, p) => s + (p.firing || 0), 0), thrust: v.thrust || 0, thr: v.throttle, stageIdx: v.stageIdx,
      keys: [...document.querySelectorAll('#key-hints-list > div')].map((d) => d.innerText.replace(/\s+/g, ' ')).join(' | ') };
  });
  const tap = () => page.evaluate(() => document.querySelector('#btn-stage').click());
  const tag = (t) => `stage-acts ${sz} ${t}`;
  try {
    // a rocket: STAGE as ever
    await start(page, 'ares');
    let s = await box();
    ok(tag('rocket on its pad: STAGE, the rocket box (no .veh), a 44 px plate'), s.shown && s.word === 'STAGE' && !/\bveh\b/.test(s.cls) && Math.abs(s.bh - 44) < 0.6, s);
    // a plane on the runway: START ENGINE, the plate alone
    await start(page, 'fs16');
    s = await box();
    ok(tag('plane on the runway: START ENGINE on one 44 px plate, the tip says it'), s.shown && s.word === 'START ENGINE' && Math.abs(s.h - 44) < 0.6 && s.bh >= 44 && /START ENGINE/.test(s.hint) && s.on === 'false', s);
    if (!vp[2]) ok(tag('the key hints say Start engine'), /Space Start engine/.test(s.keys), s.keys);
    await tap(); s = await box();
    ok(tag('START ENGINE stages it: the engine lit, stage 1 done, the switch reads ENGINE OFF with its tick'), s.on === 'true' && s.stageIdx === 1 && s.word === 'ENGINE OFF' && /\beng\b/.test(s.cls) && !/\boff\b/.test(s.cls), s);
    await page.evaluate(() => Flight.setThrottle(1)); await simWait(page, 1); s = await box();
    await page.evaluate(() => { Render3D.skipDraw = false; }); await frames(page, 4);
    const lit0 = await page.evaluate(() => { const m = Render3D.meshOf && Render3D.meshOf(Flight.active); Render3D.skipDraw = true; return m && m.lit ? m.lit.length : null; });
    ok(tag('running at full throttle: thrust and a flame (drawn)'), s.thrust > 1000 && s.firing > 0.3 && lit0 > 0, { ...s, lit0 });
    await tap(); await simWait(page, 0.3); s = await box();
    await page.evaluate(() => { Render3D.skipDraw = false; }); await frames(page, 4); // (the flames drawn: VesselMesh.lit, this frame's)
    const flame = await page.evaluate(() => { const m = Render3D.meshOf && Render3D.meshOf(Flight.active); Render3D.skipDraw = true; return m && m.lit ? m.lit.length : null; });
    ok(tag('ENGINE OFF: no thrust, no flame, the throttle left at 100%, the switch reads ENGINE ON (.off)'), s.on === 'false' && s.thrust === 0 && s.firing === 0 && s.thr === 1 && s.word === 'ENGINE ON' && /\boff\b/.test(s.cls) && flame === 0, { ...s, flame });
    ok(tag('the tip says how to relight it'), /ENGINE ON/.test(s.hint), s.hint);
    await tap(); await simWait(page, 0.5); s = await box();
    ok(tag('ENGINE ON: back, thrust again'), s.on === 'true' && s.thrust > 1000 && s.word === 'ENGINE OFF', s);
    // the engine key (/)
    await page.keyboard.press('Slash'); await simWait(page, 0.2); s = await box();
    ok(tag('the engine key (/) shuts it down'), s.on === 'false' && s.thrust === 0, s);
    if (!vp[2]) ok(tag('the key hints say Engine on'), /\/ Engine on/.test(s.keys), s.keys);
    // saved and restored with the engine off: off, and the switch relights it
    // Space does what the box says: with the switch showing, it switches (it toasted "No stages left" before)
    await page.keyboard.press('Space'); await simWait(page, 0.2); s = await box();
    ok(tag('Space with the switch showing: ENGINE ON relights it'), s.on === 'true' && s.word === 'ENGINE OFF', s);
    await page.keyboard.press('Space'); await simWait(page, 0.2); s = await box();
    ok(tag('and Space again shuts it down'), s.on === 'false' && s.word === 'ENGINE ON', s);
    await page.evaluate(() => Flight.save());
    // the craft destroyed: the disabled plate dark with paper text (it was grey on the yellow at 1.16:1)
    const dead = await page.evaluate(() => {
      const d0 = Flight.destroyed; Flight.destroyed = true; Flight.updateHUD(true);
      const bt = document.querySelector('#btn-stage'), cs = getComputedStyle(bt), rgb = (c) => c.match(/[\d.]+/g).slice(0, 3).map(Number);
      const lum = ([r, g, b]) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
      const bg = cs.backgroundColor === 'rgba(0, 0, 0, 0)' ? null : rgb(cs.backgroundColor), fg = rgb(cs.color);
      const out = { disabled: bt.disabled, bg: cs.backgroundColor, img: cs.backgroundImage.slice(0, 40), fg: cs.color, ratio: bg ? +((Math.max(lum(bg), lum(fg)) + 0.05) / (Math.min(lum(bg), lum(fg)) + 0.05)).toFixed(2) : null };
      Flight.destroyed = d0; Flight.updateHUD(true); return out;
    });
    ok(tag('destroyed: the box disabled on a dark plate, its word at 4.5:1 or more'), dead.disabled && dead.img === 'none' && dead.ratio >= 4.5, dead);
    await page.evaluate(() => { App.toBuild(); App.resumeFlight(); });
    await page.waitForFunction(() => Flight.running && Flight.active && Flight.active.parts.length, null, { timeout: 120000 });
    await simWait(page, 0.3); s = await box();
    ok(tag('restored with the engine off: still off, ENGINE ON'), s.on === 'false' && s.thrust === 0 && s.word === 'ENGINE ON', s);
    await page.keyboard.press('Slash'); await simWait(page, 0.3); s = await box();
    ok(tag('and the key relights it after the restore'), s.on === 'true' && s.word === 'ENGINE OFF', s);
    await page.evaluate(() => store.set('rss.flight', null));
    // a helicopter: START ROTOR
    await start(page, 'dragonfly'); s = await box();
    ok(tag('helicopter: START ROTOR'), s.shown && s.word === 'START ROTOR' && /START ROTOR/.test(s.hint), s);
    // a buggy: no box (wheels drive, nothing to stage or switch); the editor still shows it
    await start(page, 'buggy'); s = await box();
    ok(tag('buggy: no stage box'), !s.shown && /\bnone\b/.test(s.cls), s);
    await page.evaluate(() => { Flight.setPaused(true); Controls.edit({}); }); await frames(page, 2);
    const ed = await page.evaluate(() => { const r = document.querySelector('#flight-ui .stage-box').getBoundingClientRect(); return { w: r.width, h: r.height }; });
    ok(tag('buggy in the layout editor: the box shown to place'), ed.w > 100 && ed.h >= 44, ed);
    await page.evaluate(() => { Controls.editDone(); UI.closeModal(); Flight.setPaused(false); });
    // a plane with stages after its engine: the Hopper's rows flown as a plane (hawk || separator || chute)
    await page.evaluate(() => { UI.closeModal(); });
    await page.evaluate(async () => {
      Render3D.skipDraw = true; App.toBuild(); Builder.loadTemplate('hopper'); store.set('rss.flight', null);
      const d = Builder.serialize(); d.kind = 'plane'; App.showScene('flight'); Flight.start(d);
    });
    await page.waitForFunction(() => Flight.running && Flight.active && Flight.time > 0.6, null, { timeout: 240000 });
    const words = [];
    for (let i = 0; i < 4; i++) { s = await box(); words.push(s.word); if (/^ENGINE/.test(s.word)) break; await tap(); await simWait(page, 0.2); }
    ok(tag('a plane with stages after its engine: START ENGINE, RELEASE, CHUTE, then the switch'), words.slice(0, 2).join() === 'START ENGINE,RELEASE' && words.length >= 3 && (words[2] === 'CHUTE' || /^ENGINE/.test(words[2])), words);
    // the next stage's parts gone (shot off, split away): the box names the stage after it and steps past the empty one
    await page.evaluate(async () => {
      store.set('rss.flight', null); App.toBuild(); Builder.loadTemplate('hopper');
      const d = Builder.serialize(); d.kind = 'plane'; App.showScene('flight'); Flight.start(d);
    });
    await page.waitForFunction(() => Flight.running && Flight.active && Flight.time > 0.6, null, { timeout: 240000 });
    await tap(); await simWait(page, 0.2);
    const gone = await page.evaluate(() => { const v = Flight.active; v.stages[v.stageIdx] = v.stages[v.stageIdx].map(() => -1); return v.stageIdx; });
    s = await box(); const w1 = s.word;
    await tap(); await simWait(page, 0.2); s = await box();
    ok(tag('an emptied stage: the box says CHUTE (not the switch), and a tap passes the empty stage and opens it'), w1 === 'CHUTE' && s.stageIdx === gone + 2, { w1, gone, after: s.stageIdx, word: s.word });
  } catch (e) { ok(`stage-acts ${sz}: reached`, false, e.message.split('\n')[0]); }
  await ctx.close();
}

// ---- the web fonts blocked: a few states at a phone and a desktop size, and UI size 150% on the phone (Controls.fit's
// search), keyed "nofonts …"
if (want('nofonts')) for (const [vp, set] of [[[390, 844, true], {}], [[1280, 720, false], {}], [[390, 844, true], { uiSize: 1.5 }]]) {
  const sz = `${vp[0]}x${vp[1]}`, ui = set.uiSize ? ' ui150' : '', ctx = await b.newContext({ viewport: { width: vp[0], height: vp[1] }, hasTouch: vp[2], isMobile: vp[2] }), page = await ctx.newPage();
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  const ne = []; watch(page, ne, `nofonts${ui} ${sz} `); // (the blocked font requests' own errors aside)
  await openGame(page, srv.url, { hints: true, targets: 'practice', ...set });
  const f = await loadFonts(page);
  ok(`nofonts${ui} ${sz}: the web fonts blocked (none loaded)`, Object.values(f).every((v) => !v), f);
  await page.waitForFunction(() => Terrain.earthMap.state !== 'loading', null, { timeout: 180000 });
  // (and a room, in flight and in the hangar: its overlays' labels drawn over their old boxes; plane-hold and plane-aim only
  // lead to it)
  const NOF = ui ? ['tank'] : ['buggy', 'tank', 'ship', 'drone', 'mp', 'mp-hangar'], lead = ui ? [] : ['plane-hold', 'plane-aim'];
  for (const [name, go, , opt = {}] of STATES.filter(([n]) => NOF.includes(n) || lead.includes(n))) {
    const tag = `nofonts${ui} ${sz} ${name}`;
    try {
      await go(page);
      if (name === 'plane-hold') for (let i = 0; i < 2; i++) { // (the switch's word, ENGINE OFF then ON, kept off the fuel figure beside it: it ran 25 px under it on a phone)
        const m = await page.evaluate(() => {
          Flight.updateHUD(true);
          const bt = document.querySelector('#btn-stage'), fl = document.querySelector('#fuel-label'), cs = getComputedStyle(bt), br = bt.getBoundingClientRect(), fr = fl.getBoundingClientRect();
          const rg = document.createRange(); rg.selectNodeContents(bt); const tr = rg.getBoundingClientRect();
          const contentR = br.right - parseFloat(cs.paddingRight), fits = tr.right <= contentR + 0.5;
          return { word: bt.innerText.trim(), fuel: fl.textContent, fuelL: +fr.left.toFixed(1), contentR: +contentR.toFixed(1), textR: +tr.right.toFixed(1), fits, ellipsis: cs.textOverflow === 'ellipsis' && cs.overflowX === 'hidden' };
        });
        ok(`${tag}: ${m.word} kept off the fuel figure (its content box ends before it, and the word fits or ends in …)`, /^ENGINE/.test(m.word) && (!m.fuel || m.contentR <= m.fuelL + 0.5) && (m.fits || m.ellipsis), m);
        await page.evaluate(() => { const b = document.querySelector('#btn-stage').getBoundingClientRect(); window.__sb = [b.left, b.top, b.width, b.height]; });
        if (SHOTS) { const c = await page.evaluate(() => window.__sb); await page.screenshot({ path: path.join(SHOTS, `nofonts-engine-${i ? 'on' : 'off'}-${sz}.png`), clip: { x: Math.max(0, c[0] - 8), y: Math.max(0, c[1] - 8), width: c[2] + 16, height: c[3] + 16 } }); }
        await page.evaluate(() => Flight.engine()); await simWait(page, 0.2);
      }
      if (!NOF.includes(name)) continue;
      await capture(page, tag, tag, `nofonts${ui ? '-ui150' : ''}-${name}-${sz}`, false, opt.extra);
      if (opt.after) await opt.after(page);
    } catch (e) { ok(`${tag}: reached`, false, e.message.split('\n')[0]); }
  }
  errs.push(...ne.filter((m) => !/Failed to load resource: net::ERR_FAILED/.test(m)));
  await ctx.close();
}

if (lab) await lab.close();
await b.close(); srv.close();
if (UPDATE) {
  const out = { fonts: fontsNow || base.fonts, rects: { ...base.rects, ...got } };
  const keys = Object.keys(out.rects).sort();
  fs.writeFileSync(BASE, '{\n  "fonts": ' + JSON.stringify(out.fonts) + ',\n  "rects": {\n' + keys.map((k) => `    ${JSON.stringify(k)}: ${JSON.stringify(out.rects[k])}`).join(',\n') + '\n  }\n}\n');
  console.log(`wrote ${path.relative(ROOT, BASE)} (${Object.keys(got).length} entries from this run, ${keys.length} in all)`);
}
ok('no console errors', errs.length === 0, errs.slice(0, 8).join('\n'));
console.log(`(${((Date.now() - t0) / 60000).toFixed(1)} min)`);
ok.done();
