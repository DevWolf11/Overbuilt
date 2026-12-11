# The menus' stickers, step 2 of 2 (step 1: test/tools/menu-stickers.mjs draws RAW_DIR/<name>.png from the game's own
# 2D art). Fits each into its box and writes OUT_DIR/st-<name>.webp with a 2 px near-black hairline round the art (the
# Field theme: a camo tank still reads on an olive plate); --plain for a bare cut-out, --edge for the first look's round
# cream die-cut edge. Any shadow is the theme's (.sticker's filter).
#   python3 test/tools/menu-stickers.py RAW_DIR OUT_DIR [--plain | --edge] [name ...]
from PIL import Image, ImageFilter
import sys, os
# name: (box width, box height, edge px, turn in degrees)
J = {'fs16': (960, 400, 9, 0), 'ma1': (900, 360, 9, 0), 'olivar': (1000, 360, 8, 0), 'ares': (300, 900, 8, 0),
     'buggy': (520, 440, 8, 0), 'dragonfly': (520, 420, 8, 0), 'bumble': (520, 300, 7, 0), 'sugoi57': (900, 260, 8, 0),
     'camel': (560, 340, 7, 0), 'nimits': (1100, 260, 7, 0), 'tk72': (900, 360, 9, 0), 'hummingbird': (640, 340, 8, 0),
     'technical': (560, 500, 8, 0)}
RAW, OUT = sys.argv[1], sys.argv[2]
EDGE, PLAIN = '--edge' in sys.argv[3:], '--plain' in sys.argv[3:]
for n in [a for a in sys.argv[3:] if not a.startswith('--')] or list(J):
    bw, bh, o, rot = J[n]
    pad = 6 if EDGE else 4
    if not EDGE: o = 3  # (room for the hairline)
    im = Image.open(os.path.join(RAW, n + '.png')).convert('RGBA')
    if rot: im = im.rotate(rot, expand=True, resample=Image.BICUBIC)
    im.thumbnail((bw - 2 * o - pad, bh - 2 * o - pad), Image.LANCZOS)
    W, H = im.width + 2 * o + pad, im.height + 2 * o + pad
    base = Image.new('RGBA', (W, H), (0, 0, 0, 0)); base.paste(im, (o + pad // 2, o + pad // 2), im)
    if not EDGE:
        if not PLAIN:  # the hairline: the art's alpha grown by two pixels and softened, in rgba(10, 12, 8, .92), under it
            a = base.getchannel('A').filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.GaussianBlur(.7))
            k = Image.new('RGBA', (W, H), (0, 0, 0, 0)); k.paste(Image.new('RGBA', (W, H), (10, 12, 8, 235)), (0, 0), a)
            k.alpha_composite(base); base = k
        p = os.path.join(OUT, 'st-%s.webp' % n); base.save(p, 'WEBP', quality=88, method=6)
        print(n, base.size, os.path.getsize(p)); continue
    edge = base.getchannel('A').filter(ImageFilter.GaussianBlur(o * 0.6)).point(lambda v: 255 if v > 6 else int(v * 40))
    edge = edge.filter(ImageFilter.MaxFilter(3))
    out = Image.new('RGBA', (W, H), (255, 255, 255, 0))
    out.paste(Image.new('RGBA', (W, H), (255, 250, 240, 255)), (0, 0), edge)
    out.alpha_composite(base)
    p = os.path.join(OUT, 'st-%s.webp' % n); out.save(p, 'WEBP', quality=86, method=6)
    print(n, out.size, os.path.getsize(p))
