# Real terrain for one battle area: heights, coast, sun shadow and sky shade, from the Copernicus 30 m elevation model (GLO-30).
# Writes land/t_<name>_h.png (lossless: R,G = height in half metres, high and low byte; B = distance to the coast, 128 = the shoreline,
# 10 m a step, land above) and land/t_<name>_s.webp (R = sunlight that reaches the ground, G = open sky, B = bare volcanic ground),
# both in the chart's Mercator frame, north up, and an entry in land/terrain.json.
# With a satellite picture (sat.py) also land/t_<name>_r.webp: the shallows, R = how bright the bottom shows (sand under little water 1,
# deep water 0), G = reef that is nearly dry. kind: high = heights and coast as above; raised = coast from the picture; atoll = coast from
# the picture and the ground a few metres high, for the elevation model shows only the treetops there.
# usage: python3 terrain.py <dem_dir> <out_dir> <name> <lat> <lon> [half_deg=0.4] [size=2048] [kind sat_dir]     (pip: numpy scipy pillow tifffile imagecodecs)
# DEM tiles: https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_S05_00_E152_00_DEM/Copernicus_DSM_COG_10_S05_00_E152_00_DEM.tif
import json, math, os, sys
import numpy as np, tifffile
from PIL import Image
from scipy import ndimage as nd
dem, out, name, lat, lon = sys.argv[1], sys.argv[2], sys.argv[3], float(sys.argv[4]), float(sys.argv[5]); half = float(sys.argv[6]) if len(sys.argv) > 6 else .4; N = int(sys.argv[7]) if len(sys.argv) > 7 else 2048
KIND, SAT = (sys.argv[8], sys.argv[9]) if len(sys.argv) > 9 else ('', '')
# land made since 1942, given back to the reef: lat, lon corners
MODERN = {'pearl': [[(21.3018, -157.9505), (21.3120, -157.9505), (21.3120, -157.9040), (21.3018, -157.9040)]], 'johnston': [[(la - .004, lo - .004), (la + .004, lo - .004), (la + .004, lo + .004), (la - .004, lo + .004)] for la, lo in ((16.7618, -169.5160), (16.7556, -169.4875))]}
KEEP = {'johnston': (16.7286, -169.5340, 830, 260, 67, 2600)}   # an island made larger: lat, lon, half length and width (m), direction, how far round it to look
VENTS = {'rabaul': [(-4.2389, 152.2098, 900), (-4.2174, 152.1980, 230), (-4.2720, 152.1640, 1150)]}   # lat, lon, metres: ground still bare in 1942
# land won from the sea since: nothing that stands more than 220 m outside the coast of GSHHG, surveyed before most of it (land/p_*.bin)
OLD = {'singapore', 'hong_kong', 'yokosuka', 'manila', 'batavia', 'sydney', 'san_francisco', 'takao', 'brisbane', 'melbourne', 'surabaya', 'kure', 'sasebo', 'auckland', 'puget_sound', 'san_pedro', 'wellington', 'fremantle', 'dutch_harbor', 'sitka', 'bali', 'balikpapan', 'makassar'}
# what grows: cool = woods and grass but no palms, bare = no tree at all (tundra); the rest is tropical
WILD = {**dict.fromkeys(('dutch_harbor', 'umnak', 'cold_bay', 'adak', 'kiska', 'attu', 'paramushiro'), 'bare'), **dict.fromkeys(('kodiak', 'sitka', 'brisbane', 'sydney', 'melbourne', 'townsville', 'darwin', 'fremantle', 'auckland', 'wellington', 'san_francisco', 'san_diego', 'san_pedro', 'puget_sound', 'hong_kong', 'takao', 'mako', 'yokosuka', 'kure', 'sasebo', 'ominato'), 'cool')}
def gshhg(N):
    from PIL import ImageDraw; I = json.load(open(f'{out}/index.json')); m = Image.new('1', (N, N)); d = ImageDraw.Draw(m)
    for t in I['tiles']:
        for turn in (0, 360):
            if t[0] - turn > x1 or t[2] - turn < x0 or t[1] > float(inv(y1)) or t[3] < float(inv(y0)): continue
            b = open(f"{out}/p_{t[0] // 10 * 10}_{t[1] // 10 * 10}.bin", 'rb').read()[t[6]:t[6] + t[7]]; n = int(np.frombuffer(b, '<u4', 1)[0]); o = np.frombuffer(b, '<u4', n + 1, 4); P = np.frombuffer(b, '<f4', o[-1] * 2, 4 * (n + 2)).reshape(-1, 2).astype(float)
            for k in range(n): q = P[o[k]:o[k + 1]]; X = (q[:, 0] - turn - x0) / (x1 - x0) * N; Y = (y1 - np.degrees(np.log(np.tan(np.pi / 4 + np.radians(q[:, 1]) / 2)))) / (y1 - y0) * N; d.polygon(list(zip(X, Y)), fill=1)
    return np.array(m)
SUN = np.array([-.50, .50, .62]); SUN /= np.linalg.norm(SUN)                                               # as carrier/sky.js: x east, y up, z south
my = lambda la: math.degrees(math.log(math.tan(math.pi / 4 + math.radians(la) / 2))); inv = lambda y: np.degrees(2 * np.arctan(np.exp(np.radians(y))) - np.pi / 2)
y0, y1, x0, x1 = my(lat) - half, my(lat) + half, lon - half, lon + half; M = 2 * half * 111320 * math.cos(math.radians(lat)) / N; print('metres a pixel', round(M, 1))
la0, la1 = math.floor(inv(y0)), math.floor(inv(y1)); lo0, lo1 = math.floor(x0), math.floor(x1); rows = []
for la in range(la1, la0 - 1, -1):
    r = []
    for lo in range(lo0, lo1 + 1):
        f = f"{dem}/Copernicus_DSM_COG_10_{'S' if la < 0 else 'N'}{abs(la):02d}_00_{'E' if lo % 360 < 180 else 'W'}{(lo % 360 if lo % 360 < 180 else 360 - lo % 360):03d}_00_DEM.tif"
        e = tifffile.imread(f).astype('f4') if os.path.exists(f) else np.zeros((3600, 3600), 'f4'); r.append(e if e.shape[1] == 3600 else nd.zoom(e, (1, 3600 / e.shape[1]), order=1))      # beyond 50 degrees the tiles are narrower
    rows.append(np.hstack(r))
a = np.vstack(rows); px = 3600
land = a > 0.01; lab, n = nd.label(~land); big = np.bincount(lab.ravel()) > 4000; big[0] = False; land = ~big[lab]                # small ponds stay land
sd = np.clip(nd.distance_transform_edt(land), 0, 60) - np.clip(nd.distance_transform_edt(~land), 0, 60); sd = nd.gaussian_filter(sd - np.sign(sd) * .5, .9) * 30.9   # metres
h = nd.gaussian_filter(np.maximum(a, 0), .55)
j, i = np.mgrid[0:N, 0:N].astype('f4') + .5; LA = inv(y1 - (y1 - y0) * j / N); LO = x0 + (x1 - x0) * i / N; at = [(la1 + 1 - LA) * px - .5, (LO - lo0) * px - .5]
h = nd.map_coordinates(h, at, order=1); sd = nd.map_coordinates(sd, at, order=1)
if name in OLD: g = gshhg(N); sd = np.minimum(sd, (np.clip(nd.distance_transform_edt(g), 0, 3000 / M) - np.clip(nd.distance_transform_edt(~g), 0, 3000 / M)) * M + 220)
reef = None
if SAT:
    z = np.load(f'{SAT}/{name}.npz'); B_, G_, R_, I_ = [z[k].astype('f4') for k in ('blue', 'green', 'red', 'nir')]
    dry = ((I_ - G_ > .03) & (I_ > .07)) | ((I_ > .22) & (R_ > .16)); lab, n = nd.label(dry); c = np.bincount(lab.ravel()); ok = c >= max(4, 9000 / M / M); ok[0] = False; dry = ok[lab]      # leaves, or bare sand
    if KIND != 'high': lab, n = nd.label(~dry); c = np.bincount(lab.ravel()) > (500000 if KIND == 'raised' else 160000) / M / M; c[0] = False; dry = ~c[lab]
    else: dry |= sd > 0; lab, n = nd.label(~dry); c = np.bincount(lab.ravel()) > 200000 / M / M; c[0] = False; dry = ~c[lab]                 # with the low shores and islets the elevation model has lost
    gone = np.zeros((N, N), bool)
    if name in KEEP: la, lo, u, w, a, far = KEEP[name]; a = math.radians(a - 90); X = (LO - lo) * 111320 * math.cos(math.radians(la)); Z = (la - LA) * 110570; e = ((X * math.cos(a) + Z * math.sin(a)) / u) ** 2 + ((-X * math.sin(a) + Z * math.cos(a)) / w) ** 2; gone |= dry & (np.hypot(X, Z) < far) & (e > 1)
    for P in MODERN.get(name, []):
        from PIL import ImageDraw; m = Image.new('1', (N, N)); ImageDraw.Draw(m).polygon([((lo - x0) / (x1 - x0) * N, (y1 - my(la)) / (y1 - y0) * N) for la, lo in P], fill=1); gone |= np.array(m) & dry
    dry &= ~gone
    if KIND != 'high' or name in MODERN: sd = np.clip(nd.distance_transform_edt(dry), 0, 1500 / M) - np.clip(nd.distance_transform_edt(~dry), 0, 1500 / M); sd = nd.gaussian_filter(sd - np.sign(sd) * .5, .7) * M
    else: d2 = np.clip(nd.distance_transform_edt(dry), 0, 1500 / M) - np.clip(nd.distance_transform_edt(~dry), 0, 1500 / M); sd = np.maximum(sd, nd.gaussian_filter(d2 - np.sign(d2) * .5, .7) * M)
    wet = nd.binary_erosion(~dry, iterations=2); q = []                                                                                 # glint and thin cloud are as bright in the near infrared: take them off
    for band, full, pw in ((G_, .15, .55), (R_, .11, .7)):
        v = nd.median_filter(band - I_, 3); lo = np.percentile(v[wet], 30); hi = np.percentile(v[wet & (v < np.percentile(v[wet], 60))], 90); v = np.clip((v - hi - .004) / full, 0, 1) ** pw
        k = max(8, round(2500 / M)); n = N // k + 1; bg = np.zeros((n, n), 'f4')                                                      # what is left of the steps between pictures: the darkest water of each neighbourhood
        for u in range(n):
            for w in range(n): e = v[u * k:u * k + k, w * k:w * k + k][wet[u * k:u * k + k, w * k:w * k + k]]; bg[u, w] = min(.14, np.percentile(e, 25)) if e.size > 20 else 0
        bg = nd.zoom(nd.gaussian_filter(bg, .6), k, order=1)[:N, :N]; v = np.clip((v - bg * 1.1) / (1 - bg), 0, 1); near = np.exp(-(np.clip(nd.distance_transform_edt(~((v > .3) & wet)) * M - 700, 0, None) / 900) ** 2)
        q.append(v * near * np.clip((v - .04) / .10, 0, 1))
    ij = nd.distance_transform_edt(~wet, return_distances=False, return_indices=True); reef = [nd.gaussian_filter(v[tuple(ij)], .6) for v in q]                          # under the land: as the nearest water, so that nothing shows along the shore
    if gone.any(): g = nd.gaussian_filter(gone.astype('f4'), 1); reef = [r * (1 - g) + g * v for r, v in zip(reef, (.6, .2))]
b = np.clip(sd / 75, 0, 1); b = b * b * (3 - 2 * b); h = np.where(sd > 0, np.minimum(h, 4000) * b + np.clip(sd, 0, 60) * .035, 0)      # the canopy comes down to a beach
if KIND == 'atoll': h = np.where(sd > 0, .4 + 2.6 * (1 - np.exp(-np.clip(sd, 0, 900) / 70)), 0)
def shift(z, dx, dy): return nd.shift(z, (-dy, -dx), order=1, mode='nearest')
def horizon(dx, dy, reach, tall):                                                     # tangent of the highest ground in one direction
    t = np.zeros_like(h); d = 1.
    while d < reach:
        t = np.maximum(t, (shift(h, dx * d, dy * d) - h) / (d * M)); d = d * 1.22 + .6
    return t
f = math.hypot(SUN[0], SUN[2]); el = SUN[1] / f; hz = horizon(SUN[0] / f, SUN[2] / f, 160, 1); sun = 1 - np.clip((hz - el) / .10 + .5, 0, 1); sun = nd.gaussian_filter(sun, .6)
sky = np.zeros_like(h)
for k in range(12): t = horizon(math.cos(k * math.pi / 6), math.sin(k * math.pi / 6), 40, 0); sky += 1 / (1 + t * t)                    # cosine-weighted sky left open
sky = (sky / 12); small = h - nd.gaussian_filter(h, 3); sky = np.clip(sky + np.clip(small / 90, -.25, .12), 0, 1)
bare = np.zeros_like(h); rng = np.random.default_rng(3); nz = sum(nd.zoom(rng.random((N // s, N // s)), s, order=1)[:N, :N] * w for s, w in ((32, .5), (16, .3), (8, .2)))
for la, lo, R in VENTS.get(name, []): r = np.hypot((LO - lo) * 111320 * math.cos(math.radians(lat)), (LA - la) * 110570) / R; bare = np.maximum(bare, np.clip((1.25 - r + (nz - .5) * 1.3) * 2.2, 0, 1))
H = np.round(h * 2).astype('u4'); B = np.clip(128 + sd / 10, 0, 255); os.makedirs(out, exist_ok=True)
Image.fromarray(np.stack([H >> 8, H & 255, np.round(B).astype('u4')], -1).astype('u1')).save(f'{out}/t_{name}_h.png', optimize=True)
Image.fromarray((np.stack([sun, sky, bare], -1) * 255).round().astype('u1')).save(f'{out}/t_{name}_s.webp', quality=88, method=6)
if reef: Image.fromarray((np.stack([reef[0], reef[1], reef[0] * 0], -1) * 255).round().astype('u1')).save(f'{out}/t_{name}_r.webp', quality=84, method=6)
import fcntl
with open(f'{out}/terrain.json', 'a+') as q:   # several areas may be baked at once
    fcntl.flock(q, fcntl.LOCK_EX); q.seek(0); t = q.read(); J = json.loads(t) if t else {}; J[name] = {'box': [round(x0, 6), round(float(inv(y0)), 6), round(x1, 6), round(float(inv(y1)), 6)], 'sat': 1, **({'wild': WILD[name]} if name in WILD else {}), 'n': N, 'top': round(float(h.max()), 1), **({'reef': 1} if reef else {}), **({'coral': 1} if KIND in ('atoll', 'raised') else {})}; q.seek(0); q.truncate(); json.dump(J, q)
print(name, J[name])
if os.environ.get('LOOK'):
    gy, gx = np.gradient(h, M); nn = 1 / np.sqrt(gx * gx + gy * gy + 1); l = np.clip((-gx * SUN[0] - gy * SUN[2] + SUN[1]) * nn, 0, 1) * sun; c = np.stack([.10 + .22 * bare, .17 + .07 * bare, .06 + .10 * bare], -1) * (l * 3.2 + sky * .7)[..., None]; c = np.where((sd > 0)[..., None], c, np.array([.05, .14, .24]) if not reef else np.array([.01, .05, .10]) + reef[0][..., None] * np.array([.03, .33, .33]) + reef[1][..., None] * np.array([.22, .05, -.08])); Image.fromarray((np.clip(c, 0, 1) ** .45 * 255).astype('u1')).resize((1000, 1000)).save(f"{os.environ['LOOK']}/{name}.png")
