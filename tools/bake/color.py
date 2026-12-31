# The land in its real colours, from the satellite: land/c_<name>.webp, the square root of twice the reflectance, for view/terrain.js. The
# colours are balanced so that every island's forest has the game's green, the hills' own light and shade of the day it was taken is
# taken out (the game has its own sun), and clouds, their shadows and the towns and roads of today are covered with the land round about.
# A coral island (or one with few trees) is another case: its sand is as bright as a cloud, so nothing is taken for cloud there; only the
# runways and concrete of today, pale and grey away from the beach, are covered, and scrub keeps the shades it has.
# usage: python3 -I color.py <sat_dir> <land_dir> <name> [size]    (<sat_dir>/<name>.npz from sat.py; then "sat": 1 in land/terrain.json)
import json, sys, numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter as G, binary_dilation as BD, zoom, median_filter as MF
sat, land, name = sys.argv[1:4]; z = np.load(f'{sat}/{name}.npz'); n = z['red'].shape[0]; N = int(sys.argv[4]) if len(sys.argv) > 4 else n
C = np.stack([z[k].astype('f4') for k in ('red', 'green', 'blue')]); nir = z['nir'].astype('f4'); p = np.asarray(Image.open(f'{land}/t_{name}_h.png'))
up = lambda a: zoom(a, n / a.shape[0], order=1); h = up((p[..., 0].astype('f4') * 256 + p[..., 1]) / 2); sd = up((p[..., 2].astype('f4') - 128) * 10); on = sd > 5
r, g, b = C; nd = (nir - r) / (nir + r + 1e-3); br = C.mean(0); none = (C.min(0) <= 0) & (nir <= 0)
A0 = json.load(open(f'{land}/terrain.json'))[name]; ISLE = bool(A0.get('coral')) or name in ('nauru', 'ocean_island')
if ISLE:
    on = sd > 0; r0 = abs(A0['box'][2] - A0['box'][0]) * 111320 * np.cos(np.radians(A0['box'][1])) / n         # metres a pixel
    leaf = on & (nd > .55); V = [float(np.median(c[leaf])) for c in C] if leaf.sum() > 200 else [.05, .06, .035]; T = np.array([.040, .056, .022])
    grey = on & (nd < .34) & (br > .075) & (sd > 45); grey &= G(grey.astype('f4'), 25 / r0) > .22; shade = on & ((br < np.mean(V) * .5) | none); bad = BD(grey, iterations=max(1, round(22 / r0))) | shade | ~on
    L = np.log(np.clip(C, 3e-3, 1)); W = (~bad).astype('f4'); out = np.zeros_like(L); w0 = np.zeros((n, n), 'f4'); g_ = np.clip(np.log(T / np.array(V)), -.6, .6)
    for s in (4, 12, 40, 140):
        s = s * 10 / r0; m = max(1, int(s // 6)); w = G(W[::m, ::m], s / m); t = np.clip(zoom(w, n / w.shape[0], order=1)[:n, :n] / .15, 0, 1) * (1 - w0)
        for i in range(3): out[i] += zoom(G((L[i] * W)[::m, ::m], s / m) / (w + 1e-5), n / w.shape[0], order=1)[:n, :n] * t
        w0 += t
    out += np.log(V)[:, None, None] * (1 - w0); d0 = L.mean(0) - np.stack([G(l, 5) for l in L]).mean(0); fill = np.zeros((n, n), 'f4'); left = bad.copy()
    for d in (23, -41, 67, -97, 151, -233): u = np.roll(d0, (d, d // 2), (0, 1)); v = ~np.roll(bad, (d, d // 2), (0, 1)) & left; fill[v] = u[v]; left &= ~v
    a = np.clip(G(bad.astype('f4'), 1.) * 1.7, 0, 1); L = L * (1 - a) + (out + np.clip(fill, -.4, .4)) * a; k = np.clip((np.exp(L).mean(0) - .06) / .10, 0, 1)      # leaves get the game's green, sand its own colour
    X = np.clip(np.exp(L + g_[:, None, None] * (1 - k)), .004, .5); X[2] = np.minimum(X[2], X[1] * (.50 + .42 * k)); im = Image.fromarray((np.sqrt(X * 2).transpose(1, 2, 0) * 255).round().clip(0, 255).astype('u1')); im.save(f'{land}/c_{name}.webp', quality=82, method=6)
    print(name, n, round(r0, 1), 'm; leaves', [round(v, 3) for v in V], 'covered', round(float((bad & on).sum() / on.sum()), 3)); sys.exit()
# the cities of 1942: lat, lon, km. Built-up ground stays built-up inside, as grey roofs and streets; what has been built since outside is covered
CITY = {'sydney': [(-33.88, 151.18, 10), (-33.82, 151.2, 4)], 'melbourne': [(-37.82, 144.98, 11), (-37.86, 144.89, 4)], 'brisbane': [(-27.47, 153.03, 7)], 'fremantle': [(-31.95, 115.86, 6), (-32.05, 115.76, 4)], 'auckland': [(-36.87, 174.76, 7), (-36.82, 174.79, 2.5)], 'wellington': [(-41.29, 174.78, 4), (-41.21, 174.9, 4)], 'townsville': [(-19.26, 146.81, 3)], 'darwin': [(-12.46, 130.842, 1.8)],
 'san_francisco': [(37.76, -122.44, 7), (37.82, -122.26, 8), (37.75, -122.2, 5)], 'san_diego': [(32.73, -117.15, 6), (32.68, -117.1, 3)], 'san_pedro': [(34.05, -118.27, 14), (33.79, -118.19, 7), (33.75, -118.28, 4)], 'puget_sound': [(47.62, -122.33, 8), (47.565, -122.64, 2.5), (47.25, -122.45, 5)],
 'hong_kong': [(22.28, 114.16, 2.5), (22.315, 114.17, 3)], 'takao': [(22.63, 120.28, 3), (22.995, 120.2, 3)], 'yokosuka': [(35.45, 139.64, 6), (35.28, 139.67, 3), (35.53, 139.71, 5), (35.66, 139.75, 10)], 'kure': [(34.39, 132.455, 4), (34.24, 132.56, 2.5)], 'sasebo': [(33.17, 129.72, 2.5), (32.75, 129.87, 3)], 'ominato': [(41.25, 141.15, 1.2)],
 'manila': [(14.6, 120.98, 6)], 'singapore': [(1.29, 103.85, 4.5)], 'saigon': [(10.77, 106.69, 3.5), (10.75, 106.655, 2.5)], 'batavia': [(-6.15, 106.82, 5), (-6.19, 106.84, 4)], 'surabaya': [(-7.25, 112.74, 4.5)], 'makassar': [(-5.135, 119.415, 2)], 'palembang': [(-2.99, 104.76, 2.2)], 'bandjarmasin': [(-3.32, 114.59, 1.8)], 'davao': [(7.07, 125.61, 1.2)], 'balikpapan': [(-1.265, 116.82, 1.5)], 'kuching': [(1.558, 110.345, 1.5)]}
def cities():
    B = A0['box']; my = lambda a: np.degrees(np.log(np.tan(np.pi / 4 + np.radians(a) / 2))); j, i = np.mgrid[0:n, 0:n]; m = np.zeros((n, n), 'f4'); rng = np.random.default_rng(5); wob = zoom(G(rng.random((n // 16 + 1, n // 16 + 1)), 2), 16, order=1)[:n, :n]; wob = (wob - wob.mean()) / wob.std()
    for la, lo, km in CITY.get(name, []): px = (lo - B[0]) / (B[2] - B[0]) * n; py = (my(B[3]) - my(la)) / (my(B[3]) - my(B[1])) * n; r = km * 1000 / (abs(B[2] - B[0]) * 111320 * np.cos(np.radians(la)) / n); m = np.maximum(m, np.clip((1 - np.hypot(i - px, j - py) / r + wob * .12) * 5, 0, 1))
    return m
roofs = lambda: np.clip((C.mean(0) * .55 + C * .45) * np.array([.56, .60, .56])[:, None, None], .028, .13)
town = cities()
def cover(L, bad, V):      # what is not wanted, painted over with what lies nearest, and its grain
    W = (~bad).astype('f4'); out = np.zeros_like(L); w0 = np.zeros((n, n), 'f4')
    for s in (6, 18, 60, 220):
        m = max(1, int(s // 6)); w = G(W[::m, ::m], s / m); t = np.clip(zoom(w, n / w.shape[0], order=1)[:n, :n] / .12, 0, 1) * (1 - w0)
        for i in range(3): out[i] += zoom(G((L[i] * W)[::m, ::m], s / m) / (w + 1e-5), n / w.shape[0], order=1)[:n, :n] * t
        w0 += t
    out += np.log(V)[:, None, None] * (1 - w0); d0 = L.mean(0) - np.stack([G(l, 6) for l in L]).mean(0); fill = np.zeros((n, n), 'f4'); left = bad.copy()
    for d in (151, -233, 389, -611, 977): u = np.roll(d0, (d, d // 2), (0, 1)); v = ~np.roll(bad, (d, d // 2), (0, 1)) & left; fill[v] = u[v]; left &= ~v
    a = np.clip(G(bad.astype('f4'), 1.5) * 1.6, 0, 1); return L * (1 - a) + (out + np.clip(fill, -.35, .35)) * a
if A0.get('wild'):      # outside the tropics the land keeps the colours it has: pasture, scrub, tundra, snow. Only the light is made even and the new suburbs go
    q = on & ~none
    for i in range(3): C[i] = np.where(none, 0, np.maximum(C[i] - np.clip(np.percentile(C[i][q], 1) - .010, 0, .02), .003))
    r, g, b = C; br = C.mean(0); nd = (nir - r) / (nir + r + 1e-3); new = on & (nd < .56) & (br > .055) & (r < b * 1.55); new &= G(new.astype('f4'), 6) > .34; lake = on & (nir < .055) & (nd < .25) & (br < .07); lake &= G(lake.astype('f4'), 1.2) > .5; gy, gx = np.gradient(G(h, 1.)); lake &= np.hypot(gx, gy) < .025 * abs(A0['box'][2] - A0['box'][0]) * 111320 * np.cos(np.radians(A0['box'][1])) / n      # still water lies level; black ash does not
    if A0['wild'] == 'bare': new &= False
    bad = BD(new, iterations=4) | BD(none & on, iterations=4) | ~on | BD(lake, iterations=7); L = np.log(np.clip(C, 3e-3, 1)); gy, gx = np.gradient(G(h, 1.2)); q = on & ~bad & (br < .2) & ~new; D = np.stack([gx[q], gy[q], np.ones(q.sum())], 1).astype('f8'); k = np.linalg.lstsq(D, np.log(np.clip(nir, .02, 1))[q].astype('f8'), rcond=None)[0]; L -= np.clip(k[0] * gx + k[1] * gy, -.7, .7) * .8
    leaf = q & (nd > .70) & (br < .05); few = leaf.sum() < .02 * q.sum(); V = np.array([float(np.median(np.exp(l)[q])) for l in L]); f = np.array([float(np.median(np.exp(l)[leaf])) for l in L]) if not few else None
    gain = np.log(np.array([.0225, .0370, .0170]) / f) if not few else np.full(3, np.log(np.clip(.052 / V.mean(), .6, 1.9))); gain = np.clip(gain.mean() + (gain - gain.mean()) * .6, -.7, .7); L = cover(L, bad, V) + gain[:, None, None]; X = np.exp(L)
    w = np.clip(G((on & (nd > .62) & (br < (np.median(br[leaf]) * 1.45 if not few else .04))).astype('f4'), 1.2) * 1.4 - .2, 0, 1) * (A0['wild'] != 'bare'); w = np.where(bad & on, np.clip((X[1] / (X[0] + 1e-4) - 1.25) * 2, 0, 1) * (A0['wild'] != 'bare'), w)      # woods are told from grass by their colour (GROWS in view/growth.js), so the two are set apart
    t = X[0] / (X[1] + 1e-4); X[0] = X[1] * ((np.minimum(t, .60)) * w + np.maximum(t, .84 if A0['wild'] != 'bare' else .70) * (1 - w)); X[2] = np.minimum(X[2], X[1] * (1.0 if A0['wild'] == 'bare' else .86)); a = np.clip(G((new & (town > .3)).astype('f4'), 1.5) * 1.5, 0, 1) * town; X = X * (1 - a) + roofs() * a; X = np.clip(X, .004, .5); a = np.clip(G(lake.astype('f4'), .8), 0, 1); X = X * (1 - a) + np.array([.012, .030, .036])[:, None, None] * a
    sea = np.clip((-sd - 120) / 60, 0, 1); X = X * (1 - sea) + np.array([.02, .03, .02])[:, None, None] * sea; im = Image.fromarray((np.sqrt(X * 2).transpose(1, 2, 0) * 255).round().clip(0, 255).astype('u1')); im.save(f'{land}/c_{name}.webp', quality=80, method=6)
    print(name, n, A0['wild'], 'woods', round(float(w[on].mean()), 2), 'covered', round(float((bad & on).sum() / on.sum()), 3), 'gain', gain.round(2)); sys.exit()
wood = on & (nd > .74) & (br < .035) & (nir > .15) & (r / (g + 1e-4) < .62); f = [float(np.median(c[wood])) for c in C]; fn = float(np.median(nir[wood]))
for i, m in ((0, .0125), (2, .0115)): C[i] += max(0, m - f[i]) * (C[i] > 0); f[i] = max(f[i], m)      # a picture with too much haze taken out
cloud = on & ((b > .065) & (h > 130) | (b > .11)); dark = on & ((nir < fn * .64) & (br < np.mean(f) * 1.02) & (sd > 60) | (br < np.mean(f) * .45) | (g < f[1] * .42))                   # clouds; their shadows
new = on & (br > .058) & (nd < .60); new &= G(new.astype('f4'), 9) > .24                                                              # towns: bright ground close together; a river is too thin for it
palm = on & (r / (g + 1e-4) > 1.28 * f[0] / f[1]) & (br < np.mean(f) * 1.25) & (nir < fn * .86) & (h < 120) & (sd > 40); palm = G(palm.astype('f4'), 3) > .55                                     # the oil palm estates of today, in dark squares
bad = BD(palm, iterations=5) | BD(cloud, iterations=6) | BD(dark, iterations=4) | BD(new, iterations=5) | BD(none, iterations=8) | ~on
L = np.log(np.clip(C, 2e-3, 1)); gy, gx = np.gradient(G(h, 1.2)); q = wood & ~bad; A = np.stack([gx[q], gy[q], np.ones(q.sum())], 1).astype('f8'); lum = np.log(np.clip(nir, .02, 1))
k = np.linalg.lstsq(A, lum[q].astype('f8'), rcond=None)[0]; sh = np.clip(k[0] * gx + k[1] * gy, -.7, .7); L -= sh * .85
W = (~bad).astype('f4'); F = np.log(f); q = (wood & ~bad).astype('f4'); m = 16; w = G(q[::m, ::m], 10)                                                    # haze and the joins between pictures: the forest is given one colour everywhere
D = np.stack([G(((L[i] - F[i]) * q)[::m, ::m], 10) / (w + .004) for i in range(3)]); D = D - D.mean(0) * .35; D = np.stack([zoom(d, n / d.shape[0], order=1)[:n, :n] for d in D]); L -= D; out = np.zeros_like(L); w0 = np.zeros((n, n), 'f4')
for s in (6, 18, 60, 220):                                                                                                            # cover what is not wanted with what lies nearest
    m = max(1, int(s // 6)); w = G(W[::m, ::m], s / m); 
    for i in range(3): e = zoom(G((L[i] * W)[::m, ::m], s / m) / (w + 1e-5), n / w.shape[0], order=1)[:n, :n]; t = np.clip(zoom(w, n / w.shape[0], order=1)[:n, :n] / .12, 0, 1) * (1 - w0); out[i] += e * t
    w0 += t
out += F[:, None, None] * (1 - w0)
detail = L.mean(0) - np.stack([G(l, 6) for l in L]).mean(0); fill = np.zeros((n, n), 'f4'); left = bad.copy()
for d in (151, -233, 389, -611, 977): u = np.roll(detail, (d, d // 2), (0, 1)); v = ~np.roll(bad, (d, d // 2), (0, 1)) & left; fill[v] = u[v]; left &= ~v
out += np.clip(fill, -.4, .4); a = np.clip(G(bad.astype('f4'), 1.5) * 1.6, 0, 1); L = L * (1 - a) + out * a
T = np.log([.0225, .0370, .0150]); X = np.exp(np.stack([(L[i] - F[i]) * (1.05, 1.1, 1.)[i] + T[i] for i in range(3)])); X = np.clip(X, .004, .5); X[0] = np.minimum(X[0], X[1] + .012); X[2] = np.minimum(X[2], np.minimum(X[1], X[0] * 1.25) * .85); sea = np.clip((-sd - 120) / 60, 0, 1); X = X * (1 - sea) + np.exp(T)[:, None, None] * sea
a = np.clip(G((on & (br > .058) & (nd < .60)).astype('f4'), 1.5) * 1.5, 0, 1) * town; X = X * (1 - a) + roofs() * a
im = Image.fromarray((np.sqrt(X * 2).transpose(1, 2, 0) * 255).round().clip(0, 255).astype('u1')); im = im if N == n else im.resize((N, N), Image.LANCZOS); im.save(f'{land}/c_{name}.webp', quality=80, method=6)
print(name, n, 'forest', [round(v, 4) for v in f], 'light', k.round(4)[:2], 'covered', (bad & on).sum() / on.sum().round(3))
