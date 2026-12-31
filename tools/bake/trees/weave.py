# The jungle's pictures from the photographed trees (bake.cjs): land/veg.webp, seven squares one under another, all seamless:
#   0 canopy colour (its shade in it)  1 canopy: slope x, slope z, height   2, 3 the same for a coconut plantation   4 grass  5 sand  6 rock (scans)
# and land/trees.webp, land/trees_n.webp: tree 1, tree 2, palm from 64 angles each: colour with its shade, and which way each leaf faces.
# usage: python3 weave.py <dir>   (<dir>: what bake.cjs wrote, and tex/ with three scans from Poly Haven, CC0; pip: numpy scipy pillow)
import sys, numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter as G
D = sys.argv[1] + '/'; rng = np.random.default_rng(5); N = 2048; OUT = 1024
def shots(n):
    a, nn, h = [np.asarray(Image.open(f'{D}top{n}_{k}.png').convert('RGBA')).astype('f4') / 255 for k in 'anh']; return [(a[q], nn[q], h[q]) for q in [np.s_[j*448:j*448+448, i*448:i*448+448] for j in range(3) for i in range(3)]]
class Sheet:
    def __init__(s, M, ground): s.M, s.pm = M, N / M; s.col = np.zeros((N, N, 3), 'f4') + np.array(ground, 'f4'); s.H, s.nx, s.nz = [np.zeros((N, N), 'f4') for _ in range(3)]; s.ao = np.full((N, N), .25, 'f4')
    def tree(s, x, z, w, top, tint, shot, dome):
        p = max(8, int(w * s.pm)); r = lambda q: np.asarray(Image.fromarray((q * 255).astype('u1')).resize((p, p), Image.LANCZOS)).astype('f4') / 255
        A, NN, HH = map(r, shot); al = np.maximum(A[..., 3], 1e-3); g = np.ix_((np.arange(p) + int(z * s.pm) - p // 2) % N, (np.arange(p) + int(x * s.pm) - p // 2) % N)
        u = (np.arange(p) / p * 2 - 1) * 1.15; hh = top * (.30 + .35 * HH[..., 0] / al) + np.sqrt(np.clip(1 - u[None] ** 2 - u[:, None] ** 2, 0, 1)) * w * dome; m = (A[..., 3] > .35) & (hh > s.H[g])
        for dst, src in ((s.col, (A[..., :3] / al[..., None]) ** 2.2 * tint), (s.H, hh), (s.nx, NN[..., 0] / al * 2 - 1), (s.nz, NN[..., 2] / al * 2 - 1), (s.ao, HH[..., 1] / al)): t = dst[g]; t[m] = src[m]; dst[g] = t
    def out(s, wide, deep, gain, tall):
        gap = np.clip((G(s.H, 22, mode='wrap') - s.H) / deep, 0, 1); ao = np.clip(s.ao * (1 - .80 * gap) * (.35 + .65 * np.clip((s.H - tall * .15) / (tall * .8), 0, 1)), 0, 1); gz, gx = np.gradient(G(s.H, wide, mode='wrap'), 1 / s.pm)
        nx, nz = [np.clip(n * .55 - q * .42, -.94, .94) for n, q in ((s.nx, gx), (s.nz, gz))]; c = np.clip(s.col * gain * (.30 + .85 * ao)[..., None], 0, 1) ** (1 / 2.2)
        return [Image.fromarray((np.clip(q, 0, 1) * 255).astype('u1')).resize((OUT, OUT), Image.BOX) for q in (c, np.dstack([nx * .5 + .5, nz * .5 + .5, s.H / 34]))]
T = [(.80,1.30,.85),(.62,1.20,.75),(1.05,1.40,.85),(.68,1.02,.95),(1.35,1.45,.75),(.52,1.02,.72)]; J = shots(1) + shots(2); s = Sheet(150., (.020, .026, .012))
for cell, w0, w1, t0, t1, pr in ((6., 8, 12, 8, 13, 1.), (10., 13, 21, 14, 24, .9), (25., 25, 34, 26, 32, .42)): # undergrowth, the high forest, a few giants
    n = int(150 / cell); q = 150 / n; P = [(i, j) for i in range(n) for j in range(n)]; rng.shuffle(P)
    for i, j in P:
        if rng.random() < pr: s.tree((i + rng.random()) * q, (j + rng.random()) * q, rng.uniform(w0, w1) * 1.2, rng.uniform(t0, t1), np.array(T[rng.integers(6)]) * rng.uniform(.75, 1.25), J[rng.integers(len(J))], .30)
L = s.out(5, 7, 1.5, 24)
P = shots('palm'); s = Sheet(80., (.050, .064, .026)); s.ao[:] = .8; f = G(rng.standard_normal((N, N)), 5, mode='wrap'); s.col *= (1 + f / f.std() * .16)[..., None]
for i in range(8):
    for j in range(8):
        if rng.random() < .95: s.tree((i + .5 + rng.uniform(-.09, .09)) * 10, (j + .5 + rng.uniform(-.09, .09)) * 10, rng.uniform(15.4, 18.5), rng.uniform(13, 17), np.array([.62, .78, .8]) * rng.uniform(.8, 1.2), P[rng.integers(9)], .05)
L += s.out(4, 14, .9, 15)
for f in ('aerial_grass_rock', 'aerial_beach_01', 'aerial_rocks_02'): L.append(Image.open(f'{D}tex/{f}_diff.jpg').convert('RGB').resize((OUT, OUT)))
v = Image.new('RGB', (OUT, OUT * 7)); [v.paste(q, (0, OUT * k)) for k, q in enumerate(L)]; v.save('land/veg.webp', quality=84, method=6); v.resize((OUT // 2, OUT * 7 // 2)).save(D + 'veg_v.png')
def spread(c, al): # colour carried on into the clear parts, so that a tree shrunk by distance keeps no dark rim
    m = (al > .5).astype('f4'); o = np.zeros_like(c); w = np.zeros_like(m)
    for sg in (1.5, 5, 16): k = G(m, sg); t = np.dstack([G(c[..., i] * m, sg) for i in range(3)]) / np.maximum(k, 1e-5)[..., None]; f = np.clip(k * 40, 0, 1) * (1 - w); o += t * f[..., None]; w += f
    o += np.array(c[m > 0].mean(0)) * (1 - w)[..., None]; return c * m[..., None] + o * (1 - m)[..., None]
A = 1536; B = 1024; ta = Image.new('RGBA', (A, A * 3)); tn = Image.new('RGB', (B, B * 3), (128, 255, 128))
for k, n in enumerate((1, 2, 'palm')):
    a, nn, h = [np.asarray(Image.open(f'{D}imp{n}_{q}.png').convert('RGBA')).astype('f4') / 255 for q in 'anh']; H = h[..., 0]; sh = (.35 + .65 * h[..., 1]) * (.45 + .55 * np.clip((H - .15) / .6, 0, 1)) if n != 'palm' else .30 + .70 * h[..., 1]
    al = a[..., 3]; c = np.dstack([spread((np.clip(a[..., :3] / np.maximum(al, .02)[..., None], 0, 1) ** 2.2 * sh[..., None] * 1.6) ** (1 / 2.2), al), al]); ta.paste(Image.fromarray((np.clip(c, 0, 1) * 255).astype('u1')).resize((A, A), Image.BOX), (0, A * k)); q = spread(np.clip(nn[..., :3] / np.maximum(al, .02)[..., None], 0, 1), al); tn.paste(Image.fromarray((q * 255).astype('u1')).resize((B, B), Image.BOX), (0, B * k))
ta.save('land/trees.webp', quality=82, method=6, exact=True); tn.save('land/trees_n.webp', quality=80, method=6)
