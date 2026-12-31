#!/usr/bin/env python3
"""One comparison sheet for an aircraft: our model's outline in red over the source drawing, at the drawing's own scale, beside the model itself,
with photographs and the list of what is measured, inferred or done by rule. A model is not finished until someone who did not build it has judged this sheet.
  python3 -I tools/sheet.py tools/sheets/TBF.json <out.png>
The .json: { "type": "TBF", "name": "...", "src": "<folder of the pictures, inside sources/ or $SOURCES; they are not in the repository>", "ppf": 14, "size": 1800 (a large aircraft: px a foot of the sheet, and the side of its square), "band": "red1" (a Japanese carrier's bands, if wanted: red, blue or white, one or two),
  "views": [{ "view": "side|top|front", "img": "...", "ppf": px a foot in the picture, "at": [px, py] the model's origin in it, "nose": "right|left|up|down", "how": "fly|deck|field", "note": "" }],
  "photos": [{ "img": "...", "az": 35, "el": 10, "how": "fly|deck|field", "zoom": 1, "note": "whose, when, number" }],
  "parts": [["part", "measured|inferred|rule|open", "source or reason"]] }
The model's origin: x = 0 of the table, thrust line, centre line. 1 ft = 0.03048 units. Feet are printed for each view: the box round our model."""
import json, os, subprocess, sys, tempfile
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps, ImageChops
Image.MAX_IMAGE_PIXELS = None
J = json.load(open(sys.argv[1])); out = sys.argv[2]; here = os.path.dirname(os.path.abspath(__file__)); W = 1100; T = tempfile.mkdtemp()
F = lambda n, b='': ImageFont.truetype(f'/usr/share/fonts/truetype/dejavu/DejaVuSans{b}.ttf', n)
def shot(q, w, h, clear):
    o = os.path.join(T, 'a.png'); e = dict(os.environ, PAGE='things', **({'CLEAR': '1'} if clear else {}))
    r = subprocess.run(['node', os.path.join(here, 'shipyard.cjs'), o, q, str(w), str(h)], env=e, capture_output=True, text=True); print(q[:70], r.stdout.strip()[-200:], r.stderr.strip()[-300:]); return Image.open(o).convert('RGBA')
band = f"&band={J['band']}" if J.get('band') else ''; rows = []; pic = lambda n: ImageOps.exif_transpose(Image.open(os.path.join(os.environ.get('SOURCES', 'sources'), J.get('src', '.'), n))).convert('RGB')
for v in J['views']:
    im = pic(v['img']); turn = {'right': 0, 'left': 0, 'up': -90, 'down': 90}[v.get('nose', 'right')]; big = v['type'] if 'type' in v else J['type']
    ppf = J.get("ppf", 20); k = ppf / v['ppf']; im = im.resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.LANCZOS); ax, ay = (c * k for c in v['at'])
    n = J.get("size", 1500); left = v.get('nose') == 'left'; m = shot(f"plan={big}&view={'port' if left and v['view'] == 'side' else v['view']}&ppf={ppf}&how={v.get('how', 'fly')}{band}", n, n, True)
    if left and v['view'] == 'top': m = m.rotate(180)
    if turn: m = m.rotate(-turn, expand=False)
    a = m.getchannel('A').point(lambda p: 255 if p > 90 else 0); edge = ImageChops.subtract(a.filter(ImageFilter.MaxFilter(3)), a); b = a.getbbox(); pad = 60; b = (b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad)
    base = Image.new('RGB', (n, n), 'white'); base.paste(im, (round(n / 2 - ax), round(n / 2 - ay))); base = Image.blend(base, Image.new('RGB', base.size, 'white'), .25); base.paste((225, 20, 20), (0, 0), edge); mod = Image.new('RGB', (n, n), (196, 208, 214)); mod.paste(m, (0, 0), m)
    rows.append((base.crop(b), mod.crop(b), f"{v['view']}: drawing with our outline in red. {v.get('note', '')}", 'our model, same scale'))
for p in J.get('photos', []):
    q = p.get('type', J['type']); m = shot(f"q=p:{q}:{p.get('how', 'fly')}:{p.get('az', 35)}:{p.get('el', 10)}:{p.get('zoom', 1)}&n=1{band}", W, 700, False) if not p.get('plan') else None
    rows.append((pic(p['img']), m.convert('RGB'), 'photograph. ' + p.get('note', ''), 'our model, about the same view'))
Y = 70; P = J.get('parts', []); fit = lambda i: ImageOps.contain(i, (W, 760)); R = [(fit(a), fit(b), c, d) for a, b, c, d in rows]; H = Y + sum(max(a.height, b.height) + 50 for a, b, *_ in R) + 60 + 30 * len(P); o = Image.new('RGB', (2 * W + 60, H), 'white'); d = ImageDraw.Draw(o)
cnt = lambda k: sum(p[1] == k for p in P); d.text((20, 16), f"{J['name']}   {cnt('measured')} parts measured, {cnt('inferred')} inferred, {cnt('rule')} by rule, {cnt('open')} open", fill='black', font=F(28, '-Bold'))
for a, b, c, e in R:
    h = max(a.height, b.height); o.paste(a, (20, Y)); o.paste(b, (W + 40, Y)); d.text((20, Y + h + 6), c[:150], fill='black', font=F(19)); d.text((W + 40, Y + h + 6), e, fill='black', font=F(19)); Y += h + 50
for n, k, s in P: d.text((20, Y), n[:42], fill='black', font=F(19, '-Bold')); d.text((520, Y), k, fill={'measured': (20, 120, 40), 'inferred': (190, 110, 0)}.get(k, (190, 20, 20)), font=F(19, '-Bold')); d.text((680, Y), s[:150], fill='black', font=F(19)); Y += 30
o.save(out)
