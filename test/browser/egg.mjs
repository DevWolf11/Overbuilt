// The easter egg (App.bindEgg, cam-strike/): Cam-Strike, the game this repository held before Overbuilt, behind ten
// quick taps on the home's logo, and kept apart from Overbuilt:
//  - Overbuilt never fetches a cam-strike/ file until Play is pressed (nothing in index.html, SHELL or on a normal visit)
//  - nine taps, or ten slow ones, offer nothing; ten quick ones open the offer, whose Play loads Cam-Strike
//  - Cam-Strike boots on its own page with no errors, shows its menu, starts a match against bots, and its Back to
//    Overbuilt returns to Overbuilt's home
//  - with Overbuilt's service worker in control, a visit to Cam-Strike caches nothing of it, answers nothing from the cache,
//    registers no worker of its own, and leaves Overbuilt's cache whole
//  - no console errors on either side
//   node test/browser/egg.mjs        (SHOTS=<dir>: screenshots)
import fs from 'node:fs';
import { launch, serve, watch, openGame, checks, ROOT } from '../lib/browser.mjs';
const SHOTS = process.env.SHOTS || null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const srv = await serve(), b = await launch(), errs = [];
const ok = checks('egg: Cam-Strike behind the logo, kept apart from Overbuilt');

{ // the files: nothing of Cam-Strike in Overbuilt's page or its offline shell, and Cam-Strike has no worker of its own
  const idx = fs.readFileSync(`${ROOT}/index.html`, 'utf8'), sw = fs.readFileSync(`${ROOT}/sw.js`, 'utf8');
  const shell = sw.slice(sw.indexOf('const SHELL'), sw.indexOf('];', sw.indexOf('const SHELL')));
  const csMain = fs.readFileSync(`${ROOT}/cam-strike/js/main.js`, 'utf8'), csIdx = fs.readFileSync(`${ROOT}/cam-strike/index.html`, 'utf8');
  ok('files: Overbuilt\'s page and offline shell name nothing in cam-strike/; Cam-Strike registers no service worker and links no manifest',
    !/cam-strike\//.test(idx) && !/cam-strike/.test(shell) && !/serviceWorker\.register/.test(csMain) && !fs.existsSync(`${ROOT}/cam-strike/sw.js`) && !/rel="manifest"/.test(csIdx));
}

for (const [w, h, touch] of [[390, 844, true], [1440, 900, false]]) {
  const tag = `${w}x${h}`;
  const ctx = await b.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch });
  const page = await ctx.newPage(); watch(page, errs, tag + ' ');
  const egg = []; page.on('request', (r) => { if (r.url().includes('/cam-strike/')) egg.push(r.url()); });
  const ev = (f, a) => page.evaluate(f, a);
  const shot = (n) => SHOTS ? page.screenshot({ path: `${SHOTS}/${n}-${tag}.png` }) : null;
  await openGame(page, srv.url);
  await page.waitForTimeout(800);
  const tap = async (n, gap) => { for (let i = 0; i < n; i++) { await page.click('#home .logo'); if (gap) await page.waitForTimeout(gap); } };
  const open = () => ev(() => !document.getElementById('modal').hidden && document.querySelector('#modal-card .modal-title')?.textContent);
  await tap(9, 40);
  const after9 = await open();
  await page.waitForTimeout(1700);
  await tap(5, 40); await page.waitForTimeout(1700); await tap(5, 40); // (ten, but with a long gap in the middle)
  const slow = await open();
  ok(`${tag}: nine taps, or ten with a pause, open nothing; Overbuilt fetched nothing of Cam-Strike`, !after9 && !slow && !egg.length, { after9, slow, egg: egg.slice(0, 3) });
  await page.waitForTimeout(1700);
  await tap(10, 40);
  await page.waitForTimeout(300);
  const offer = await ev(() => ({ t: document.querySelector('#modal-card .modal-title')?.textContent, btns: [...document.querySelectorAll('#modal-card .modal-actions .btn')].map((n) => n.textContent) }));
  ok(`${tag}: ten quick taps offer Cam-Strike (Play and Not now), still nothing fetched`, offer.t === 'Cam-Strike' && offer.btns.includes('Play Cam-Strike') && offer.btns.includes('Not now') && !egg.length, { offer, egg: egg.length });
  await shot('offer');
  // Play: Cam-Strike on its own page
  await Promise.all([page.waitForURL(/cam-strike\/index\.html/), page.click('#modal-card .modal-actions .btn.primary')]);
  await page.waitForFunction(() => { const m = document.getElementById('menu'); return m && m.offsetParent !== null && document.querySelector('#mapPick')?.children.length > 0; }, null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const cs = await ev(() => ({ h1: document.querySelector('#menu h1')?.textContent, maps: document.querySelector('#mapPick')?.children.length, back: document.getElementById('backToOverbuilt')?.getAttribute('href'),
    App: typeof window.App, Flight: typeof window.Flight }));
  ok(`${tag}: Cam-Strike boots on its own page: its menu, its maps, a way back; none of Overbuilt loaded there`, cs.h1 === 'CAM·STRIKE' && cs.maps >= 4 && cs.back === '../index.html' && cs.App === 'undefined' && cs.Flight === 'undefined', cs);
  await shot('menu');
  // a match against bots (the menu's start button), a few seconds of play
  const start = await ev(() => { const bt = document.querySelector('#menu .team-btn[data-team="CT"]'); if (!bt) return null; bt.click(); return 'Counter-Terrorists'; });
  await page.waitForTimeout(8000);
  const play = await ev(() => ({ hud: !document.getElementById('hud').classList.contains('hidden'), menu: !document.getElementById('menu').classList.contains('hidden') && getComputedStyle(document.getElementById('menu')).display !== 'none' }));
  ok(`${tag}: a match starts (${start}) and runs: the HUD up, the menu gone`, !!start && play.hud && !play.menu, { start, play });
  await shot('match');
  // back to Overbuilt
  await page.goto(srv.url + 'cam-strike/index.html');
  await page.waitForTimeout(1500);
  await Promise.all([page.waitForURL((u) => !String(u).includes('/cam-strike/')), page.click('#backToOverbuilt')]);
  await page.waitForTimeout(1200);
  const home = await ev(() => ({ app: typeof App, scene: App.scene, home: !document.getElementById('home').hidden }));
  ok(`${tag}: Back to Overbuilt lands on Overbuilt's home`, home.app === 'object' && home.home, home);
  await ctx.close();
}

{ // Overbuilt's service worker in control: Cam-Strike is passed over
  const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage(); watch(page, errs, 'sw ');
  await page.goto(srv.url + 'index.html');
  await page.evaluate(() => navigator.serviceWorker.register('sw.js'));
  await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 60000 }).catch(() => {});
  if (!(await page.evaluate(() => !!navigator.serviceWorker.controller))) { await page.reload(); await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 30000 }).catch(() => {}); }
  const before = await page.evaluate(async () => { const k = await caches.keys(); let n = 0; for (const c of k) n += (await (await caches.open(c)).keys()).length; return { keys: k, n, ctl: !!navigator.serviceWorker.controller }; });
  await page.goto(srv.url + 'cam-strike/index.html');
  await page.waitForTimeout(6000);
  const after = await page.evaluate(async () => {
    const k = await caches.keys(), urls = [];
    for (const c of k) for (const r of await (await caches.open(c)).keys()) urls.push(r.url);
    return { keys: k, n: urls.length, egg: urls.filter((u) => u.includes('/cam-strike/')).length, regs: (await navigator.serviceWorker.getRegistrations()).map((r) => new URL(r.scope).pathname) };
  });
  ok(`sw: with Overbuilt's worker in control, Cam-Strike caches nothing (${after.egg} of its files), registers no worker (${after.regs.join(', ')}), and Overbuilt's cache stays whole (${before.n} → ${after.n})`,
    before.ctl && after.egg === 0 && after.regs.length === 1 && after.regs[0] === '/' && after.keys.join() === before.keys.join() && after.n >= before.n, { before, after });
  // offline, Cam-Strike isn't answered with Overbuilt's home
  await ctx.setOffline(true);
  const off = await page.goto(srv.url + 'cam-strike/index.html').then((r) => r && r.status()).catch((e) => 'failed');
  const offTitle = off === 'failed' ? null : await page.evaluate(() => typeof App);
  await ctx.setOffline(false);
  ok('sw: offline, a Cam-Strike page fails as any page would, never served as Overbuilt', off === 'failed' || offTitle === 'undefined', { off, offTitle });
  await ctx.close();
}
const real = errs.filter((e) => !/net::ERR_INTERNET_DISCONNECTED|Failed to fetch|ERR_INTERNET/.test(e));
ok('no console errors', !real.length, real.slice(0, 6));
await b.close(); srv.close();
process.exit(ok.done() ? 1 : 0);
