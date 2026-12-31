# a ship's side view laid over her source drawing at one scale, with a grid in feet: source, ours, and the source's lines in red over ours
import sys, json
from PIL import Image, ImageDraw, ImageOps, ImageChops
Image.MAX_IMAGE_PIXELS = None
# usage: python3 -I tools/qa/overlay.py <config.json> <folder of the pictures> <out folder> <class> ...  (written for one review; a start for the kept tool docs/MODEL-QA.md asks for)
S = sys.argv[2] + '/'; R = sys.argv[3] + '/'
# the render: node tools/shipyard.cjs <png> 'close&k=<classes>&elev=4' 3200 <450 a class>. In the config, name: (source, bow x, stern x, waterline y (source px), render file, row, len ft, invert)
C = json.load(open(sys.argv[1]))
for k in sys.argv[4:]:
    src, bow, stern, wl, ren, row, L, inv = C[k]
    a = Image.open(S + src).convert('L')
    if inv: a = ImageOps.invert(a)
    f = L * 4 / abs(bow - stern); up = int(110 * 4 / f); dn = int(16 * 4 / f)
    x0 = int(min(bow, stern) - 30 * 4 / f); x1 = int(max(bow, stern) + 30 * 4 / f)
    a = a.crop((x0, wl - up, x1, wl + dn)); a = a.resize((int(L * 4 + 240), 504), Image.LANCZOS); a = ImageOps.autocontrast(a, cutoff=1)
    if bow < stern: a = ImageOps.mirror(a)
    W = a.width; mid = W // 2
    r = Image.open(S + ren).convert('RGB'); y0 = row * 450
    o = r.crop((1600 - mid, y0, 1600 - mid + W, y0 + 450)); ours = Image.new('RGB', (W, 504), (244, 239, 228)); ours.paste(o, (0, 440 - 384))
    # blend: source lines in red over ours
    red = Image.merge('RGB', (Image.new('L', a.size, 255), a, a)); bl = ImageChops.multiply(ours, red)
    out = Image.new('RGB', (W, 504 * 3 + 20), 'white'); out.paste(a.convert('RGB'), (0, 20)); out.paste(ours, (0, 524)); out.paste(bl, (0, 1028)); d = ImageDraw.Draw(out)
    for ft in range(-400, 401, 10):
        x = mid + ft * 4
        if 0 <= x < W:
            big = ft % 50 == 0; d.line((x, 20 if big else 14, x, out.height if big else 20), fill=(0, 140, 255) if big else (120, 120, 120))
            if big: d.text((x + 2, 0), str(ft), fill=(0, 0, 200))
    for p in range(3):
        for h in range(0, 110, 10):
            y = 20 + p * 504 + 440 - h * 4
            if h % 30 == 0: d.line((0, y, W, y), fill=(0, 170, 90)); d.text((2, y - 11), str(h), fill=(0, 120, 60))
    out.save(R + f'ov_{k}.png'); h = W // 2 + 60
    out.crop((W - h, 0, W, out.height)).save(R + f'ov_{k}_fwd.png'); out.crop((0, 0, h, out.height)).save(R + f'ov_{k}_aft.png'); print(k, out.size, round(f, 3))
