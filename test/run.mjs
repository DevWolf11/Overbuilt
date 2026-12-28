// Run the test suites and print a summary.
//   node test/run.mjs              the headless suites (about 40 s; the Earth map cache needs Chromium once)
//   node test/run.mjs --browser    the browser suites too (Playwright + Chromium, a few minutes)
//   node test/run.mjs -v           print every suite's full output, not just failures
//   node test/run.mjs fingerprint traces    only suites whose file names contain these words (browser ones too)
//   node test/run.mjs --update     rewrite the baselines of the suites run (name some to limit it)
import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const NODE = ['fingerprint.js', 'core.test.js', 'physics.test.js', 'flight.test.js', 'combat.test.js', 'mp.test.js', 'net.test.js', 'flutter.test.js', 'traces.js', 'handling.js', 'us4.test.js', 'shapes.test.js', 'rwr.test.js',
  'driving.js', 'ground.test.js', 'catalogue.test.js', 'armour.test.js', 'aim.test.js', 'duel.test.js', 'gmode.test.js', 'groundai.test.js', 'props.test.js', 'planes.test.js', 'instructor.test.js', 'fx.test.js', 'death.test.js', 'radar.test.js', 'drones.test.js', 'spawns.test.js', 'runways.test.js', 'ships.test.js', 'ships-builder.test.js', 'ships-drive.test.js', 'ships-damage.test.js', 'ships-combat.test.js', 'navalai.test.js', 'navalpractice.test.js', 'ship-models.test.js', 'matrix.test.js', 'carrier.test.js'];
const BROWSER = ['browser/sounds.mjs', 'browser/builder2d.mjs', 'browser/builder3d.mjs', 'browser/builder-shapes.mjs', 'browser/rwr-hud.mjs', 'browser/redraw.mjs', 'browser/menu.mjs', 'browser/mp-two-tabs.mjs',
  'browser/builder-tank.mjs', 'browser/ground-hud.mjs', 'browser/ground-battle.mjs', 'browser/ground-models.mjs', 'browser/practice-battle.mjs', 'browser/props.mjs', 'browser/plane-aim.mjs', 'browser/controls.mjs',
  'browser/graphics.mjs', 'browser/deaths.mjs', 'browser/radar.mjs', 'browser/drone-flight.mjs', 'browser/spawns.mjs', 'browser/wingtips.mjs', 'browser/plumes.mjs', 'browser/near-ground.mjs', 'browser/water.mjs', 'browser/builder-ship.mjs', 'browser/builder-place.mjs', 'browser/ship-flight.mjs', 'browser/ship-drive.mjs', 'browser/naval-battle.mjs', 'browser/naval-range.mjs', 'browser/naval-practice.mjs', 'browser/ship-models.mjs', 'browser/tank-models.mjs', 'browser/plane-skin.mjs', 'browser/hud-skin.mjs', 'browser/updates.mjs', 'browser/egg.mjs'];
const args = process.argv.slice(2), verbose = args.includes('-v'), pass = args.includes('--update') ? ['--update'] : [];
const named = args.filter((a) => !a.startsWith('-'));
let suites = [...NODE, ...(args.includes('--browser') ? BROWSER : [])];
if (named.length) suites = [...NODE, ...BROWSER].filter((s) => named.some((n) => s.includes(n)));

const run = (file, argv = [path.join(DIR, file), ...pass]) => new Promise((ok) => {
  const t0 = Date.now(), p = spawn(process.execPath, argv, { cwd: path.join(DIR, '..') });
  let out = '';
  p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (out += d));
  p.on('close', (code) => ok({ file, code, out, secs: (Date.now() - t0) / 1000 }));
});

// make the Earth map cache first if it's missing or stale (one Chromium run), so parallel suites don't race to
const earth = await run('earth cache', ['-e', `require(${JSON.stringify(path.join(DIR, 'lib', 'earth.js'))}).layers()`]);
if (earth.code !== 0) console.log('The Earth map cache could not be made (Playwright missing?):\n' + earth.out);
const results = [];
// Node suites in parallel; browser suites one at a time (they're heavy and the MP one uses two tabs)
const node = suites.filter((s) => !s.startsWith('browser/')), browser = suites.filter((s) => s.startsWith('browser/'));
const width = Math.max(1, Math.min(node.length, os.cpus().length));
const queue = [...node];
await Promise.all(Array.from({ length: width }, async () => { while (queue.length) results.push(await run(queue.shift())); }));
for (const s of browser) results.push(await run(s));

let bad = 0;
for (const r of [...suites].map((s) => results.find((x) => x.file === s))) {
  const failed = r.code !== 0 || /^FAIL/m.test(r.out);
  if (failed) bad++;
  const tally = (r.out.match(/^(all \d+ passed|\d+ of \d+ FAILED)$/m) || [])[0] || (r.out.match(/^(ok|FAIL)\s+\S+: .*$/m) || [''])[0];
  console.log(`${failed ? 'FAIL' : 'ok  '}  ${r.file.padEnd(26)} ${r.secs.toFixed(1).padStart(5)} s  ${tally}`);
  if (failed || verbose) console.log(r.out.split('\n').map((l) => '      ' + l).join('\n'));
}
console.log(bad ? `\n${bad} of ${suites.length} suites failed` : `\nall ${suites.length} suites passed`);
process.exitCode = bad ? 1 : 0;
