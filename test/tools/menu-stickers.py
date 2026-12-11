# The menus' stickers, step 2 of 2 (step 1: test/tools/menu-stickers.mjs draws RAW_DIR/<name>.png from the game's own
# 2D art). Fits each into its box and writes OUT_DIR/st-<name>.webp: a plain cut-out (the default), or with --edge a round
# die-cut edge in cream round it (the first, sticker look; the outline is a theme choice, --sticker-fx, otherwise).
#   python3 test/tools/menu-stickers.py RAW_DIR OUT_DIR [--edge] [name ...]
from PIL import Image, ImageFilter
import sys, os
# name: (box width, box height, edge px, turn in degrees)
J = {'fs16': (960, 400, 9, 0), 'ma1': (900, 360, 9, 0), 'olivar': (1000, 360, 8, 0), 'ares': (300, 900, 8, 0),
     'buggy': (520, 440, 8, 0), 'dragonfly': (520, 420, 8, 0), 'bumble': (520, 300, 7, 0), 'sugoi57': (900, 260, 8, 0),
     'camel': (560, 340, 7, 0), 'nimits': (1100, 260, 7, 0), 'tk72': (900, 360, 9, 0), 'hummingbird': (640, 340, 8, 0),
     'technical': (560, 500, 8, 0)}
RAW, OUT = sys.argv[1], sys.argv[2]
EDGE = '--edge' in sys.argv[3:]
for n in [a for a in sys.argv[3:] if a != '--edge'] or list(J):
    bw, bh, o, rot = J[n]
    if not EDGE: o = 0
    im = Image.open(os.path.join(RAW, n + '.png')).convert('RGBA')
    if rot: im = im.rotate(rot, expand=True, resample=Image.BICUBIC)
    im.thumbnail((bw - 2 * o - 6, bh - 2 * o - 6), Image.LANCZOS)
    W, H = im.width + 2 * o + 6, im.height + 2 * o + 6
    base = Image.new('RGBA', (W, H), (0, 0, 0, 0)); base.paste(im, (o + 3, o + 3), im)
    if not EDGE:
        p = os.path.join(OUT, 'st-%s.webp' % n); base.save(p, 'WEBP', quality=86, method=6)
        print(n, base.size, os.path.getsize(p)); continue
    edge = base.getchannel('A').filter(ImageFilter.GaussianBlur(o * 0.6)).point(lambda v: 255 if v > 6 else int(v * 40))
    edge = edge.filter(ImageFilter.MaxFilter(3))
    out = Image.new('RGBA', (W, H), (255, 255, 255, 0))
    out.paste(Image.new('RGBA', (W, H), (255, 250, 240, 255)), (0, 0), edge)
    out.alpha_composite(base)
    p = os.path.join(OUT, 'st-%s.webp' % n); out.save(p, 'WEBP', quality=86, method=6)
    print(n, out.size, os.path.getsize(p))
