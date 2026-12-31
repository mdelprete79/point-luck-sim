# What a warship's skin is made of, from overhead photographs (Poly Haven, CC0), for the two squares wear.py leaves free: added at the foot of land/wear.webp, run after it.
#   5 painted steel, 2.5 m across (blue_metal_plate, its raised ribs taken out; the fine runs of green_metal_rust laid over it): how its sheen varies, chips and scratches
#   6 deck planking, five planks across the picture (wood_planks_grey): grain, checks and knots, no gaps between them; the shader deals the planks out one by one
# Each is only light and dark about a mean of one half, nothing much broader than a sixth of its width.   usage: python3 -I coat.py <folder with the pictures>
import sys, numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter as G
N = 1024; D = sys.argv[1]
def pic(f): return np.asarray(Image.open(f'{D}/{f}_1k.jpg').convert('L').resize((N, N))).astype('f4') / 255
def flat(a, s): a = a - G(a, s, mode='wrap'); return a / a.std()
r = flat(pic('blue_metal_plate_rough'), 90); d = flat(pic('blue_metal_plate_diff'), 90)
s = np.clip(r, -2.5, 2.5) * .8 + np.clip(d, -2.5, 3) * .35
x = np.arange(N) / N; rib = np.max([np.clip(1.6 - np.abs((x - c + .5) % 1 - .5) / .040, 0, 1) for c in (.286, .788)], axis=0)[None]   # the two ribs: filled from a quarter of the picture away
s = s * (1 - rib) + np.roll(np.roll(s, N // 4, 1), N // 3, 0) * rib
s = flat(s, 110)
s += np.clip(flat(G(pic('green_metal_rust_rough'), (2, .8), mode='wrap'), 60), -2, 2.5) * .35
w = pic('wood_planks_grey_diff'); b = np.clip(np.minimum(np.arange(N) - 120, 225 - np.arange(N)) / 14, 0, 1)[:, None]; w = w * (1 - b) + np.roll(w, -330, 0) * b   # the row of nails out
w = np.log(w + .04); w = np.clip(flat(w, (120, 24)), -3, 2.6)
P = N / 5; e = np.abs(((np.arange(N) + .5) / P + .5) % 1 - .5) * P; g = np.clip((e - 5) / 8, 0, 1)[None]   # the gap is the shader's: here only wood
w = w * g + np.roll(w, 40, 1) * (1 - g); w = np.clip(w, -2.2, 2.6)
out = []
for n, a, k in (('steel', s, .11), ('planks', w, .13)): a = a - a.mean(); a = a / a.std() * k; a = np.clip(.5 + a, 0, 1); a += .5 - a.mean(); print(n, 'mean', round(float(a.mean()), 3), 'spread', round(float(a.std()), 3)); out.append(a)
old = np.asarray(Image.open('land/wear.webp').convert('RGB'))[:5 * N]
Image.fromarray(np.vstack([old, np.repeat((np.vstack(out) * 255).astype('u1')[..., None], 3, 2)])).save('land/wear.webp', quality=80, method=6)
Image.fromarray((np.hstack(out) * 255).astype('u1')).save(sys.argv[2]) if len(sys.argv) > 2 else None
