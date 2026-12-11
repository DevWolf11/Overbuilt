// The Naval Practice battle (the ships update, WP10b: spec §9.3) played in the real page, as a player meets it:
//  - Home → Multiplayer → Naval practice (vs AI): the button on (the Earth map in), the class picker saying which ship
//    you'll take at each money (the stock one: the blueprint holds no ship), Patrol picked;
//  - the battle: you and two allies at the West pad, three enemies at the East one, 600 tickets a side; the bar in the
//    time warp's place (tickets either side of the zones A, B, C, the time left), on the screen and clear of the helm
//    panel and the minimap; neither the old target range nor the Naval Range out (Targets: Practice); the computer's
//    ships under way for the zones;
//  - a sinking: an enemy ship sunk by you (her compartments flooded, your hit the last: she founders by physics, the
//    damage model dooms her; her tickets, your kill); then yours, flooded the same way after an enemy's hit: she goes
//    down, the strip, a tap, the respawn panel ("Sunk by the enemy …", the countdown, then Your ship), back at your
//    start with the battle going on;
//  - the result: the enemy's last tickets gone with a ship of theirs: Victory and the results (your tally); Play again
//    (a new battle) on the desktop, Back to hangar on the phone (everything put away: no battle, no ships, no bar);
//  - on a desktop (1280×720) and a phone in portrait (390×844): screenshots (naval-practice-*.png) to look at; no console
//    errors (App.frame swallows them).
// Times on Flight.time (headless Chromium runs the sim at about 0.08× real time: the drawing is off while waiting,
// Render3D.skipDraw). SHOTS=<dir> saves the screenshots there (default test/.cache/shots).
//   node test/browser/naval-practice.mjs
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, launch, serve, watch, openGame, checks } from '../lib/browser.mjs';
const SHOTS = process.env.SHOTS || path.join(ROOT, 'test', '.cache', 'shots');
fs.mkdirSync(SHOTS, { recursive: true });
const shot = async (page, name) => page.screenshot({ path: path.join(SHOTS, `naval-practice-${name}.png`) });
const srv = await serve(), b = await launch(), errs = [];
const ok = checks('naval practice: the Naval Practice battle from the button to the result, desktop and phone');

const instrument = () => {
  window.__errs = [];
  addEventListener('error', (e) => window.__errs.push('onerror ' + e.message));
  for (const [o, k, n] of [[Flight, 'update', 'Flight.update'], [Render3D, 'renderFlight', 'Render3D.renderFlight'], [GHUD, 'draw', 'GHUD.draw'], [GHUD, 'frame', 'GHUD.frame'], [Ship, 'frame', 'Ship.frame'], [Ship, 'aiFrame', 'Ship.aiFrame']]) {
    const f = o[k]; o[k] = function (...a) { try { return f.apply(this, a); } catch (e) { window.__errs.push(`${n}: ${e && e.stack}`); throw e; } };
  }
  window.__simWait = async (dt, draw) => { Render3D.skipDraw = !draw; const f = () => new Promise((r) => requestAnimationFrame(r)), t0 = Flight.time, w0 = performance.now(); while (Flight.time < t0 + dt && performance.now() - w0 < 900000) await f(); Render3D.skipDraw = false; };
  window.__until = async (cond, max, draw) => { Render3D.skipDraw = !draw; const f = () => new Promise((r) => requestAnimationFrame(r)), t0 = Flight.time, w0 = performance.now(); while (!cond() && Flight.time < t0 + max && performance.now() - w0 < 900000) await f(); Render3D.skipDraw = false; return cond(); };
  window.__ships = (side) => Ship.aiShips.filter((v) => v.ai.nb && !v.ai.down && (side == null || v.ai.side === side));
  window.__ez = (v) => { const L = Terrain.locate(EARTH, v.x, v.y, v.z, {}); return { e: Math.round(-wrapAngle(L.a - EARTH.padAngle) * EARTH.radius), z: Math.round(L.z) }; };
  window.__toasts = () => [...document.querySelectorAll('.toast')].map((e) => e.textContent);
};
async function open(vp, tag, settings) {
  const ctx = await b.newContext({ viewport: { width: vp[0], height: vp[1] }, hasTouch: vp[2], isMobile: vp[2] }), page = await ctx.newPage();
  watch(page, errs, tag);
  await openGame(page, srv.url, { hints: false, ...settings });
  await page.evaluate(instrument);
  return { ctx, page };
}
const pageErrors = async (page, tag) => { const e = await page.evaluate(() => window.__errs.splice(0)); for (const x of e) errs.push(tag + x); };
const frames = (page, n = 2) => page.evaluate((n) => new Promise((done) => { let i = 0; const f = () => (++i >= n ? done() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
// the bar: its text, on the screen, clear of the helm panel's box and the minimap's, the warp hidden
const barOf = (page) => page.evaluate(() => {
  const q = (s) => document.querySelector(s), box = (e) => { if (!e || e.hidden) return null; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).display !== 'none' ? r : null; };
  const B = box(q('#naval-bar')), H = box(q('#ship-helm')), M = box(q('.gmap')), W = innerWidth, Hh = innerHeight;
  const over = (a, c) => !!a && !!c && a.left < c.right - 1 && c.left < a.right - 1 && a.top < c.bottom - 1 && c.top < a.bottom - 1;
  return { shown: !!B, text: B ? q('#naval-bar').innerText.replace(/\s+/g, ' ').trim() : '', zones: B ? [...q('#naval-bar').querySelectorAll('.gai-zones b')].map((e) => e.textContent + (e.className ? ':' + e.className : '')).join(' ') : '',
    inside: !!B && B.left >= 0 && B.top >= 0 && B.right <= W && B.bottom <= Hh, helm: over(B, H), map: over(B, M), warp: !!q('#warp') && !q('#warp').hidden, btn: !!B && !!q('#naval-bar .gai-btn') && !q('#naval-bar .gai-btn').hidden };
});

for (const vp of [[1280, 720, false], [390, 844, true]]) {
  const tag = `${vp[0]}×${vp[1]} `, sz = `${vp[0]}x${vp[1]}`, phone = vp[2];
  const { ctx, page } = await open(vp, tag, { targets: 'practice' });
  const ev = (f, a) => page.evaluate(f, a);
  const press = async (sel) => { const L = page.locator(sel).first(); await L.waitFor({ state: 'visible', timeout: 60000 }); if (phone) await L.tap(); else await L.click(); };
  await page.waitForFunction(() => Terrain.earthMap.state === 'ready' && EARTH.mapped, null, { timeout: 180000 });
  await ev(async () => { await Render3D.load(); App.toHome(); });
  await page.waitForTimeout(300);
  // ---- the button and the class picker
  await press('#home-mp'); await page.waitForTimeout(300);
  const btn = await ev(() => { const e = $('#mp-practice-naval'), r = e.getBoundingClientRect(); return { on: !e.disabled, text: e.innerText.replace(/\s+/g, ' '), w: Math.round(r.width), inside: r.left >= 0 && r.right <= innerWidth }; });
  await shot(page, `button-${sz}`);
  await press('#mp-practice-naval');
  await page.waitForSelector('#modal-card .rsp-you');
  const pick = await ev(() => ({ kicker: $('#modal-card .modal-kicker').textContent, opts: [...document.querySelectorAll('#modal-card .rsp-opt')].map((e) => [e.querySelector('b').textContent, e.querySelector('.rsp-you').textContent]) }));
  await shot(page, `picker-${sz}`);
  ok(`${tag}the button "${btn.text}" is on (the map in) and on the screen; the class picker says which ship you'll take: ${pick.opts.map((o) => `${o[0]}: ${o[1]}`).join('; ')}`,
    btn.on && btn.inside && /Naval practice/i.test(btn.text) && pick.kicker === 'Naval practice' && pick.opts.length === 4 && /^You take the stock Cyclon Patrol Boat · \$30,900$/.test(pick.opts[0][1]) && /Vizby/.test(pick.opts[1][1]) && /Arley Berk/.test(pick.opts[2][1]) && /^Fleet · \$300k$/.test(pick.opts[3][0]) && /Nimits Supercarrier/.test(pick.opts[3][1]), { btn, pick });
  await press('#modal-card .rsp-opt >> text=/Patrol/');
  await page.waitForFunction(() => App.scene === 'flight' && Ship.battle && Flight.running && Flight.time > 1, null, { timeout: 180000 });
  // ---- the battle on
  const st = await ev(async () => { await window.__simWait(1.5); const B = Ship.battle, me = Flight.active, P = window.__ez(me);
    return { me: me.name, at: Math.round(Math.hypot(P.e - EARTH.arenas.sound.pads[0].e, P.z - EARTH.arenas.sound.pads[0].z)), tk: B.obj.tk.join(), zones: B.obj.zones.length, ai: window.__ships().map((v) => v.ai.key + v.ai.side),
      old: Combat.S.spawned || Combat.S.targets.length > 0, range: !!Ship.naval, warp: Flight.warpIdx, ground: !!GroundAI.battle }; });
  await page.evaluate(async () => { await window.__simWait(0.5, true); });
  await frames(page, 4);
  const bar0 = await barOf(page);
  await shot(page, `start-${sz}`);
  ok(`${tag}the battle: you in the ${st.me} ${st.at} m from the West pad, allies and enemies ${st.ai.join(', ')}, tickets ${st.tk}; the bar "${bar0.text}" (zones ${bar0.zones}) in the warp's place, on the screen and clear of the helm and the minimap; no old range, no Naval Range`,
    st.me === 'Cyclon Patrol Boat' && st.at < 60 && st.tk === '600,600' && st.zones === 3 && st.ai.join() === 'zodiak0,cyclon0,cyclon1,zodiak1,cyclon1' && !st.old && !st.range && !st.ground && st.warp === 0
      && bar0.shown && bar0.inside && !bar0.helm && !bar0.map && !bar0.warp && /600/.test(bar0.text) && /A/.test(bar0.zones) && /15:00 left|14:5\d left/.test(bar0.text), { st, bar0 });
  // under way: 40 s on, the computer's ships steam for the zones in column
  const go = await ev(async () => { await window.__simWait(40); return window.__ships().map((v) => [v.ai.key + v.ai.side, v.ai.state, v.sh.tel, Math.round(v.speed() * 1.944)]); });
  await page.evaluate(async () => { await window.__simWait(0.4, true); });
  await shot(page, `underway-${sz}`);
  ok(`${tag}...under way: ${go.map((r) => `${r[0]} ${r[1]} at ${r[3]} kn`).join(', ')}`, go.length === 5 && go.every((r) => ['zone', 'column', 'close', 'engage', 'open', 'hold', 'comb'].includes(r[1]) && r[3] >= 3), go);
  // ---- a sinking: an enemy ship you sink, then yours
  // (flooded: every compartment of hers 97 % full, so she founders as the damage model has it)
  await ev(() => { window.__flood = (v, by) => { v.lastHitBy = by; v.lastHitAt = Flight.time; for (const c of v.sh.comps) c.W = 0.97 * c.V; }; });
  const sink = await ev(async () => { const B = Ship.battle, e = window.__ships(1)[0], tk = B.obj.tk[1], me = Flight.active;
    window.__flood(e, me); await window.__until(() => !!e.fate, 15);
    const t1 = window.__toasts();
    return { fate: e.fate || '', tk: tk - B.obj.tk[1], kos: B.kos, toasts: t1.filter((x) => /sunk|tickets/.test(x)) }; });
  ok(`${tag}an enemy ship you sink (flooded: ${sink.fate}): −${sink.tk} enemy tickets, your kill (${sink.kos}): "${sink.toasts.join(' | ')}"`, sink.fate === 'sunk' && sink.tk > 30 && sink.kos === 1 && sink.toasts.some((x) => /^Enemy .+: sunk!$/.test(x)), sink);
  // (yours flooded after an enemy's hit: she founders; the strip at once, tapped before the panel's own timer)
  const lost = await ev(async () => { const B = Ship.battle, me = Flight.active, by = window.__ships(1)[0], tk = B.obj.tk[0];
    window.__flood(me, by); await window.__until(() => !!me.fate, 15);
    return { tk: tk - B.obj.tk[0], strip: $('#flight-alert').textContent, shown: !$('#flight-alert').hidden, destroyed: Flight.destroyed, fate: me.fate }; });
  if (lost.shown) await page.locator('#flight-alert').first().click({ timeout: 5000 }).catch(() => {});
  // (the panel: at once after the tap, else on its own timer, NBATTLE.panel s after she has gone down: waited for on the
  // sim's clock, Flight.time, as long as headless Chromium on a shared machine takes)
  const up = await ev(() => window.__until(() => !$('#modal').hidden && !!document.querySelector('#modal .rsp'), 30));
  const panel = !up ? { up } : await ev(() => ({ up: true, kicker: $('#modal-card .modal-kicker').textContent, title: $('#modal-card .modal-title').textContent, wait: $('#modal .rsp-wait').textContent, opts: [...document.querySelectorAll('#modal .rsp-opt')].map((e) => [e.querySelector('b').textContent, e.disabled]) }));
  await shot(page, `respawn-${sz}`);
  ok(`${tag}your ship sunk (−${lost.tk} tickets): the strip "${lost.strip}"; a tap, the respawn panel "${panel.title}": "${panel.wait}", ${panel.opts.map((o) => o[0] + (o[1] ? ' (waits)' : '')).join(', ')}`,
    lost.tk >= 30 && lost.destroyed && lost.fate === 'sunk' && lost.shown && /^Sunk/.test(lost.strip) && panel.up && panel.kicker === 'Naval practice' && /^Sunk by the enemy /.test(panel.title)
      && /Back in the fight in \d s|Pick your ship/.test(panel.wait) && panel.opts.some((o) => /^Your ship \(Cyclon Patrol Boat\)$/.test(o[0])) && panel.opts.some((o) => /Change ship/.test(o[0])), { lost, panel });
  // Watch: the panel away, her going down seen, the bar's line and its Respawn button; the button brings the panel back
  await press('#modal-card .modal-actions .btn >> text=/^Watch$/');
  await page.evaluate(async () => { await window.__simWait(1.5, true); });
  await frames(page, 3);
  const bar1 = await barOf(page);
  await shot(page, `sinking-${sz}`);
  ok(`${tag}...watching her go down: the bar "${bar1.text}" with its Respawn button (${bar1.btn}), on the screen`, /Sunk/.test(bar1.text) && bar1.btn && bar1.inside && !bar1.helm && !bar1.map, bar1);
  await press('#naval-bar .gai-btn');
  await ev(() => window.__until(() => !$('#modal').hidden && /Pick your ship|Back in the fight/.test(($('#modal .rsp-wait') || {}).textContent || ''), 10));
  await ev(() => window.__until(() => /Pick your ship/.test(($('#modal .rsp-wait') || {}).textContent || ''), 30));
  await press('#modal .rsp-opt >> text=/^Your ship/');
  const back = await ev(async () => { await window.__simWait(1); const B = Ship.battle, me = Flight.active, P = window.__ez(me);
    return { on: !!B, me: me.name, afloat: !!me.afloat, at: Math.round(Math.hypot(P.e - EARTH.arenas.sound.pads[0].e, P.z - EARTH.arenas.sound.pads[0].z)), lost: B && B.lost, modal: !$('#modal').hidden, destroyed: Flight.destroyed, ai: window.__ships().length }; });
  await page.evaluate(async () => { await window.__simWait(0.4, true); });
  await shot(page, `back-${sz}`);
  ok(`${tag}...back in the fight in the ${back.me}, afloat ${back.at} m from your start, the battle going on (${back.ai} computer's ships)`, back.on && !back.destroyed && back.afloat && back.at < 400 && back.lost === 1 && !back.modal && back.ai >= 4, back);
  // ---- the result
  const end = await ev(async () => { const B = Ship.battle, e = window.__ships(1)[0]; B.obj.tk[1] = 5; e.lastHitBy = Flight.active; Ship.doom(e, Flight, 'sunk', Flight.active);
    await window.__until(() => !$('#modal').hidden && !!document.querySelector('#modal-card .modal-title'), 10);
    return { over: B.over, title: B.result && B.result.title }; });
  await ev(() => window.__until(() => !$('#modal').hidden && /Victory|Defeat|Draw/.test(($('#modal-card .modal-title') || {}).textContent || ''), 30));
  const res = await ev(() => ({ kicker: $('#modal-card .modal-kicker').textContent, title: $('#modal-card .modal-title').textContent, body: $('#modal-card .modal-body').innerText.replace(/\s+/g, ' '), acts: [...document.querySelectorAll('#modal-card .modal-actions .btn')].map((e) => e.textContent) }));
  await shot(page, `result-${sz}`);
  ok(`${tag}the result: "${res.title}": ${res.body} (${res.acts.join(', ')})`,
    !!end.over && end.over.why === 'tickets' && res.kicker === 'Naval practice' && res.title === 'Victory' && /The enemy is out of tickets/.test(res.body) && /You: 2 ships sunk/.test(res.body) && /1 lost/.test(res.body) && res.acts.join() === 'Back to hangar,Play again', { end, res });
  if (!phone) {
    await press('#modal-card .modal-actions .btn >> text=/Play again/');
    await page.waitForFunction(() => Ship.battle && !Ship.battle.over && Flight.running && Flight.time > 1, null, { timeout: 300000 }); // (a second of the new battle's sim: about 13 s here, more on a loaded machine)
    const again = await ev(() => ({ tk: Ship.battle.obj.tk.join(), lost: Ship.battle.lost, ai: window.__ships().length, me: Flight.active.name }));
    ok(`${tag}...Play again: a new battle (${again.tk}, ${again.ai} computer's ships, you in the ${again.me})`, again.tk === '600,600' && again.lost === 0 && again.ai === 5, again);
    await ev(() => { App.toBuild(); Ship.battleLeave(Flight); });
  } else {
    await press('#modal-card .modal-actions .btn >> text=/Back to hangar/');
    await page.waitForTimeout(500);
  }
  const away = await ev(() => ({ scene: App.scene, battle: Ship.battle, ships: Ship.aiShips.length, bar: !!$('#naval-bar') && !$('#naval-bar').hidden, saved: store.get('rss.flight', null) }));
  ok(`${tag}...leaving: to the hangar (${away.scene}), no battle, no ships, no bar, nothing saved to resume`, away.scene === 'build' && away.battle === null && away.ships === 0 && !away.bar && away.saved === null, away);
  await pageErrors(page, tag);
  await ctx.close();
}
ok(`no console errors (${errs.length})`, errs.length === 0, errs.slice(0, 6));
await b.close(); srv.close();
ok.done();
