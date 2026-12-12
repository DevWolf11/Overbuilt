// The menus' stickers (assets/menu/st-*.webp), step 1 of 2: draws stock templates with the game's own 2D blueprint art
// (sideOrder + drawPart, as the hangar shows them) on a big transparent canvas each, cropped to the art, into RAW_DIR.
//   node test/tools/menu-stickers.mjs RAW_DIR fs16,ma1,olivar,...      (keys of TEMPLATES)
// then step 2 fits them and writes the WebP files, a 2 px dark hairline round each (--plain: none; --edge: a die-cut cream edge):
//   python3 test/tools/menu-stickers.py RAW_DIR assets/menu [--plain | --edge] [name ...]
// A new update's headline craft becomes a sticker by adding a row to menu-stickers.py's table and running both.
import fs from 'node:fs';
import { launch, serve, openGame } from '../lib/browser.mjs';

const OUT = process.argv[2], LIST = (process.argv[3] || '').split(',').filter(Boolean);
if (!OUT || !LIST.length) { console.log('usage: node test/tools/menu-stickers.mjs RAW_DIR name,name,...'); process.exit(1); }
fs.mkdirSync(OUT, { recursive: true });
const srv = await serve(), b = await launch();
const page = await (await b.newContext({ viewport: { width: 1200, height: 800 }, deviceScaleFactor: 1 })).newPage();
page.on('pageerror', (e) => console.log('ERR', e.message));
await openGame(page, srv.url);
for (const name of LIST) {
  const url = await page.evaluate((name) => {
    const t = TEMPLATES[name];
    if (!t) return 'missing';
    const parts = partsFromDesign(templateRows(t)), rot = VEHICLE_KINDS[t.kind].launchRot || 0, C = 3000;
    let mx = 0;
    for (const p of parts) mx = Math.max(mx, Math.hypot(p.x, p.y) + Math.max(p.def.w, p.def.h));
    const sc = 1300 / mx, cv = document.createElement('canvas');
    cv.width = cv.height = C;
    const c = cv.getContext('2d');
    c.setTransform(sc, 0, 0, -sc, C / 2, C / 2); c.rotate(rot);
    PartPaint.xray = null; PartPaint.armour = false;
    PartPaint.ship = t.kind === 'ship' ? shipPaintOf(parts, t.name, 0, true) : null;
    for (const p of sideOrder(parts)) drawPart(c, p, (1.2 / sc) * 2);
    PartPaint.ship = null;
    const d = c.getImageData(0, 0, C, C).data;
    let x0 = C, y0 = C, x1 = 0, y1 = 0;
    for (let y = 0; y < C; y += 2) for (let x = 0; x < C; x += 2) if (d[(y * C + x) * 4 + 3] > 8) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const pad = 4, w = x1 - x0 + pad * 2, h = y1 - y0 + pad * 2, o = document.createElement('canvas');
    o.width = w; o.height = h;
    o.getContext('2d').drawImage(cv, x0 - pad, y0 - pad, w, h, 0, 0, w, h);
    return o.toDataURL('image/png');
  }, name);
  if (!url.startsWith('data:')) { console.log(name, url); continue; }
  fs.writeFileSync(`${OUT}/${name}.png`, Buffer.from(url.split(',')[1], 'base64'));
  console.log(name, 'ok');
}
await b.close(); srv.close(); process.exit(0);
