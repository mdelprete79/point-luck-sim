# Clears the dark slivers out of the pictures of the shallows (land/t_<name>_r.webp): under the land terrain.py fills them in from the nearest water, and
# a pond or a gap of a pixel or two there left a hard dark patch off the beach. Narrow dark places within 60 m of the shore are filled from both sides;
# channels and deep water further out are left alone. It also fills real narrow gaps close to a beach, so it is run only where the flaw shows (Midway):
# python3 tools/bake/shoal.py midway, after terrain.py.
import sys, json, os, numpy as np, scipy.ndimage as nd
from PIL import Image
L = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'land'); T = json.load(open(f'{L}/terrain.json'))
for name in sys.argv[1:]:
    r = np.array(Image.open(f'{L}/t_{name}_r.webp').convert('RGB')).astype('f4'); h = np.array(Image.open(f'{L}/t_{name}_h.png').convert('RGB')); n = r.shape[0]
    sd = (np.array(Image.fromarray(h[..., 2]).resize((n, n), 1)).astype('f4') - 128) * 10; o = r.copy()
    near = nd.gaussian_filter((sd > -60).astype('f4'), 1.5)
    for k in (0, 1):
        c = nd.gaussian_filter(nd.grey_closing(r[..., k], footprint=np.hypot(*np.mgrid[-6:7, -6:7]) < 6.5), 1); d = np.clip(c - r[..., k], 0, None); d = np.where(d > 22, d, 0); o[..., k] = r[..., k] + nd.gaussian_filter(nd.grey_dilation(d, 3), .7) * near
    o = np.minimum(o, 255); wet = (sd < 0) & (np.abs(o - r).max(-1) > 25); m = int(wet.sum())
    if m > 12: Image.fromarray(o.round().astype('u1')).save(f'{L}/t_{name}_r.webp', quality=84, method=6)
    print(name, m, 'rewritten' if m > 12 else '')
