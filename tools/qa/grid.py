"""A piece of a ship's source with a grid in feet over it, to read numbers off.

python3 -I tools/qa/grid.py tools/sheets/ships/<class>.json side|port|top <x from> <x to> <y from> <y to> <times larger> <out.png> [--pictures <folder of the source pictures>]
Feet: x from amidships, bow +; y above the water, or to starboard of the middle in the view from above. The sheet says where the picture is and how it is scaled (see tools/qa/lay.py)."""
import json, math, os, sys
from PIL import Image, ImageDraw
Image.MAX_IMAGE_PIXELS = None
a = sys.argv[1:]; folder = a.pop(a.index('--pictures') + 1) if '--pictures' in a else '.'; a = [q for q in a if q != '--pictures']
s = json.load(open(a[0]))['views'][a[1]]; x0, x1, y0, y1, k = map(float, a[2:7])
(pa, fa), (pb, fb) = s['a'], s['b']; px = (pb - pa) / (fb - fa); up = s.get('up', abs(px)); base = s['middle'] if a[1] == 'top' else s['water']; sg = 1 if px > 0 else -1
im = Image.open(os.path.join(folder, s['picture'])).convert('L'); W, H = int((x1 - x0) * abs(px) * k), int((y1 - y0) * up * k)
left = pa + ((x0 if sg > 0 else x1) - fa) * px; v = -1 if a[1] == 'top' else 1 # from above, starboard is down when the bow is to the right
o = im.transform((W, H), Image.AFFINE, (1 / k, 0, left, 0, 1 / k, base - (y1 if v > 0 else -y0) * up), Image.BICUBIC, fillcolor=255).convert('RGB'); d = ImageDraw.Draw(o, 'RGBA')
for f in range(math.ceil(x0), int(x1) + 1):
    x = ((f - x0) if sg > 0 else (x1 - f)) / (x1 - x0) * W; d.line((x, 0, x, H if f % 5 == 0 else 6), fill=(0, 120, 255, 150 if f % 10 == 0 else 70)); f % 10 or d.text((x + 2, 6), str(f), fill=(0, 0, 220))
for f in range(math.ceil(y0), int(y1) + 1):
    y = ((y1 - f) if v > 0 else (f - y0)) / (y1 - y0) * H; d.line((0, y, W if f % 5 == 0 else 6, y), fill=(0, 160, 60, 150 if f % 10 == 0 else 70)); f % 5 or d.text((2, y - 11), str(f), fill=(0, 120, 0))
o.save(a[7]); print(o.size)
