# Recuts the shore of one harbour in land/t_<name>_h.png from a 10 m Sentinel-2 picture (sat.py): straight wharves, basins and lochs that the
# 40 m coast rounds off or fills. Piers, moored ships, bridges and dry docks come out of the ground here; view/harbor.js builds them.
# usage: python3 -I harbor.py <sat.npz> <lat> <lon> <half_deg> <name> <land dir> <view/ports.js>   (the centre and size given to sat.py; run it on the output of terrain.py)
import json, math, sys
import numpy as np, scipy.ndimage as nd
from PIL import Image, ImageDraw
f, lat, lon, half, name, land = sys.argv[1], *map(float, sys.argv[2:5]), sys.argv[5], sys.argv[6]; PORT = json.loads(open(sys.argv[7]).read().split('export default ')[1].strip().rstrip(';'))[name]
# where a satellite picture is not to be trusted, or the shore was built out since: the sea is cut up to a wall that is known from a plan (corners of the water)
CUT = {'truk': [[(7.363767, 151.872896), (7.364392, 151.875504), (7.364392, 151.87673), (7.363767, 151.87673), (7.363611, 151.877035), (7.363593, 151.877496), (7.363767, 151.877874), (7.363884, 151.877874), (7.363884, 151.880), (7.3605, 151.880), (7.3605, 151.8713), (7.3631, 151.8713)]]}.get(name, [])
EDIT = {'truk': None, 'rabaul': None, 'pearl': {                                                            # as it was in 1942: (lat, lon) corners
    'land': [[(21.3496, -157.9634), (21.3496, -157.9585), (21.3528, -157.9575), (21.3535, -157.9582), (21.3527, -157.9600), (21.3521, -157.9634)], # over the dry docks
             [(21.3440, -157.9665), (21.3440, -157.9630), (21.3485, -157.9630), (21.3485, -157.9660), (21.3460, -157.9668)]],                    # dry dock 4 came in 1943
    'water': [[(21.3570, -157.9540), (21.3543, -157.9554), (21.3528, -157.9536), (21.3515, -157.9516), (21.3521, -157.9510), (21.3543, -157.9502), (21.3575, -157.9515)],   # the repair basin: its piers are built, not ground
              [(21.3680, -157.9540), (21.3705, -157.9540), (21.3712, -157.9402), (21.3690, -157.9402)],                                          # the bridge of 1998
              [(21.3608, -157.9551), (21.3614, -157.9558), (21.3640, -157.9524), (21.3632, -157.9517)], [(21.3642, -157.9505), (21.3656, -157.9505), (21.3656, -157.9494), (21.3642, -157.9494)]]}}[name] # the museum ship and the memorial
z = None if f == '-' else np.load(f)                 # '-': no picture, only lower the ground and cut the sea
g, r = (np.zeros((1200, 1200)),) * 2 if z is None else (z['green'].astype(float), z['nir'].astype(float)); n = g.shape[0]; rad = math.radians
my = lambda a: math.log(math.tan(math.pi / 4 + rad(a) / 2)); H = rad(half); X = lambda lo: (rad(lo - lon) + H) / (2 * H) * n; Y = lambda la: (my(lat) + H - my(la)) / (2 * H) * n
water = ((g - r) / (g + r + 1e-6) > .12) & (r < .10); M = 2 * H * 6378137 * math.cos(rad(lat)) / n
def poly(P): im = Image.new('1', (n, n)); ImageDraw.Draw(im).polygon([(X(b), Y(a)) for a, b in P], fill=1); return np.array(im)
disc = lambda q: np.hypot(*np.mgrid[-q:q + 1, -q:q + 1]) <= q + .3
dry = nd.binary_opening(~water, disc(2))                                      # piers and ships are narrower than this
for P in EDIT['land'] if EDIT else []: dry |= poly(P)
for P in EDIT['water'] if EDIT else []: dry &= ~poly(P)
slab = np.zeros((n, n), bool)
for k in PORT['slabs']: slab |= poly(k['p'])
if EDIT: dry &= ~(nd.binary_dilation(slab, disc(3)) & nd.binary_dilation(~(dry | slab), disc(8)))   # under the edge of a wharf the ground stops short: the sea comes up to the wall
lab, k = nd.label(~dry); c = np.bincount(lab.ravel()); c[0] = 0; dry = ~(c[lab] > 60000 / M / M)   # no ponds
lab, k = nd.label(dry); c = np.bincount(lab.ravel()); c[0] = 0; dry = c[lab] > 45000 / M / M          # no specks
sd = nd.gaussian_filter(nd.distance_transform_edt(dry) - nd.distance_transform_edt(~dry), .8) * M
p = f'{land}/t_{name}_h.png'; im = np.array(Image.open(p).convert('RGB')); N = im.shape[0]; b = json.load(open(f'{land}/terrain.json'))[name]['box']
j, i = np.mgrid[0:N, 0:N] + .5; lo = b[0] + (b[2] - b[0]) * i / N; y1, y0 = my(b[3]), my(b[1]); m = y1 - (y1 - y0) * j / N
u = (np.radians(lo - lon) + H) / (2 * H) * n - .5; v = (my(lat) + H - m) / (2 * H) * n - .5; inn = (u > 2) & (v > 2) & (u < n - 3) & (v < n - 3)
new = nd.map_coordinates(sd, [v[inn], u[inn]], order=1); edge = np.clip(np.minimum.reduce([u, v, n - u, n - v])[inn] / 40, 0, 1)
old = (im[..., 2].astype(float)[inn] - 128) * 10; s = old + (new - old) * edge if EDIT else old; 
for P in CUT: a = poly(P); d = (nd.distance_transform_edt(~a) - nd.distance_transform_edt(a)) * M; s = np.minimum(s, nd.map_coordinates(nd.gaussian_filter(d, .8), [v[inn], u[inn]], order=1))
B = im[..., 2].astype(float); B[inn] = np.clip(128 + s / 10, 0, 255)
h = im[..., 0] * 256. + im[..., 1]; q = h[inn]; q = np.where(s <= 0, 0, np.maximum(q, np.clip(s, 0, 40) * .15)); w = nd.map_coordinates(nd.gaussian_filter(nd.binary_dilation(slab, disc(3)).astype(float), 1.5), [v[inn], u[inn]], order=1); q = np.minimum(q, np.where(w > .5, 2, 1e9)); h[inn] = q       # new ground two or three metres up
h = np.rint(h).astype(int); out = np.dstack([h >> 8, h & 255, np.rint(B)]).astype('uint8'); Image.fromarray(out).save(p, optimize=True); print(name, 'recut', int(inn.sum()), 'cells')
