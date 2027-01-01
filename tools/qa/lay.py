"""Lay our ship over her source at one scale, with a grid in feet, and check named points.

python3 -I tools/qa/lay.py tools/sheets/ships/<class>.json <folder of the source pictures> <folder of our renders> <out folder>

The sheet (kept in the repository; the source pictures are not):
{ "class": "ddKagero", "length": 388.7, "limit": 3, "views": { "side": { "picture": "a.png", "a": [px, feet], "b": [px, feet], "water": px, "up": px for 1 ft (left out: as along), "invert": true }, "top": { ..., "middle": px } },
  "points": [ ["funnel 1, fore edge at the top", "side", source x ft, source height ft, our x, our height, "measured" | "inferred"], ... ] }
a and b are two far points that are not in question (bow and stern), in the picture's pixels and in feet from amidships, bow +. Our renders, at 4 px a foot, 1800 wide for a ship under 430 ft, 3800 for a carrier:
  node tools/shipyard.cjs <renders>/<class>-side.png 'close&k=<class>&elev=4' 1800 560      (&flat=port: <class>-port.png, a view named "port"; &flat=top: <class>-top.png)
"""
import json, os, sys
from PIL import Image, ImageChops, ImageDraw, ImageOps
Image.MAX_IMAGE_PIXELS = None
sheet, src, ren, out = sys.argv[1:5]; C = json.load(open(sheet)); K = 4; os.makedirs(out, exist_ok=True)
for v, s in C.get('views', {}).items():
    r = os.path.join(ren, f"{C['class']}-{v}.png"); p = os.path.join(src, s['picture'])
    if not (os.path.exists(r) and os.path.exists(p)): print(v, 'left out, no picture:', r if not os.path.exists(r) else p); continue
    ours = Image.open(r).convert('RGB'); W, H = ours.size; a = Image.open(p).convert('L')
    if s.get('invert'): a = ImageOps.invert(a)
    (pa, fa), (pb, fb) = s['a'], s['b']; px = (pb - pa) / (fb - fa); up = s.get('up', abs(px)) # px a foot; minus: the picture's bow is to the left
    top = v == 'top'; y0 = s['middle'] if top else s['water']; line = H / 2 if top else H - 16.4 * K
    x0 = -W / 2 * (-1 if v == 'port' else 1) # feet*4 at our left edge: to port the bow is at the left
    sg = -1 if v == 'port' else 1; A = px * sg / K; B = pa + px * (sg * -W / 2 / K - fa); D = up / K
    img = ImageOps.autocontrast(a.transform((W, H), Image.AFFINE, (A, 0, B, 0, D, y0 - line * D), Image.BICUBIC, fillcolor=255), cutoff=1)
    red = Image.merge('RGB', (Image.new('L', (W, H), 255), img, img)); o = Image.new('RGB', (W, H * 3), 'white')
    for i, q in enumerate((img.convert('RGB'), ours, ImageChops.multiply(ours, red))): o.paste(q, (0, H * i))
    d = ImageDraw.Draw(o)
    for ft in range(-500, 501, 10):
        x = W / 2 + sg * ft * K
        if 0 <= x < W: d.line((x, 0, x, o.height if ft % 50 == 0 else 8), fill=(0, 140, 255)); ft % 50 or d.text((x + 3, 10), str(ft), fill=(0, 0, 200))
    for i in range(3):
        for h in range(-50 if top else 0, 130, 10): y = H * i + line - h * K; H * i <= y < H * (i + 1) and d.line((0, y, W if h % 30 == 0 else 8, y), fill=(0, 160, 90)); d.text((10, y - 11), str(h), fill=(0, 110, 60))
    f = os.path.join(out, f"lay-{C['class']}-{v}.png"); o.save(f); print(f, 'px a foot of the source: %.2f' % abs(px))
lim = C.get('limit', 3); bad = 0; P = C.get('points', [])
for n, v, sx, sh, ox, oh, *how in sorted(P, key=lambda q: -max(abs((q[2] or 0) - (q[4] or 0)) if None not in (q[2], q[4]) else 0, abs((q[3] or 0) - (q[5] or 0)) if None not in (q[3], q[5]) else 0)):
    dx = None if None in (sx, ox) else ox - sx; dh = None if None in (sh, oh) else oh - sh; w = max(abs(dx or 0), abs(dh or 0)) > lim; bad += w
    print(('OVER ' if w else 'ok   ') + f'{n} ({v}): along ' + ('-' if dx is None else f'{dx:+.1f}') + ', height/side ' + ('-' if dh is None else f'{dh:+.1f}') + (' ' + how[0] if how else ''))
print(f'{bad} of {len(P)} points are more than {lim} ft out'); sys.exit(1 if bad else 0)
