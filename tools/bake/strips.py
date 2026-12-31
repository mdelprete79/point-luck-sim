# Ground under every runway. The 30 m coast falls short where an island was built out for its field (Eten at Truk: the satellite picture shows
# land some 80 m beyond it), and planes came down in the water. Where the middle line of a strip in land/terrain.json lies in the sea, the coast is moved
# out to SIDE metres beside it and END beyond its ends, at the height of the rest of the strip. Where only an edge of it is wet (Eastern Island at Midway:
# the shore cut into the paving) there is EDGE metres of ground beside it. Run after bases.py and harbor.py: python3 tools/bake/strips.py [area ...]
import json, math, os, sys
import numpy as np
from PIL import Image
SIDE, END, EDGE = 60, 35, 24                      # where a good part of the strip is wet; a third of that where only its end is
land = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'land'); T = json.load(open(land + '/terrain.json')); my = lambda v: np.log(np.tan(np.pi / 4 + np.radians(v) / 2))
for name, A in T.items():
    if not isinstance(A, dict) or 'box' not in A or sys.argv[1:] and name not in sys.argv[1:]: continue
    w, s, e, n = A['box']; p = f'{land}/t_{name}_h.png'; img = None
    for f in (f for S in A['sites'] for f in S.get('fields', [])):
        if img is None: img = np.array(Image.open(p).convert('RGB')); N = img.shape[0]; h = img[..., 0].astype('f4') * 256 + img[..., 1]; sd = (img[..., 2].astype('f4') - 128) * 10; done = 0
        la, lo = f['at']; mx, mz = 111320 * math.cos(math.radians(la)), 110574; M = (e - w) * mx / N; cx, cy = (lo - w) / (e - w) * N - .5, (my(n) - my(la)) / (my(n) - my(s)) * N - .5; R = int((f['len'] / 2 + 300) / M) + 2
        y0, y1, x0, x1 = max(0, int(cy) - R), min(N, int(cy) + R), max(0, int(cx) - R), min(N, int(cx) + R); Y, X = np.mgrid[y0:y1, x0:x1]; X = (X - cx) * M; Y = (Y - cy) * M; c, k = math.cos(f['a']), math.sin(f['a'])
        q, r = np.abs(X * c + Y * k) - f['len'] / 2, np.abs(-X * k + Y * c) - f['wide'] / 2; on = np.maximum(q, r) < 0; H, D = h[y0:y1, x0:x1], sd[y0:y1, x0:x1]
        mid = on & (r < -f['wide'] / 2 + M); wet = float((D[mid] < 5).mean())
        if not wet and not (D[on] < 8).any(): continue
        m = 1 if wet > .15 else 1 / 3; a, b = (q - END * m, r - SIDE * m) if wet else (q - EDGE, r - EDGE); box = -(np.hypot(np.maximum(a, 0), np.maximum(b, 0)) + np.minimum(np.maximum(a, b), 0)); dry = on & (D > 15); top = float(np.clip(np.median(H[dry]) if dry.any() else 6, 4, 12)); E = np.maximum(D, box)      # heights in half metres
        if not wet: E += np.maximum(50 - np.abs(D - box), 0) ** 2 / 200 * (np.maximum(D, box) < 25)
        if wet and m == 1: E += np.maximum(120 - np.abs(D - box), 0) ** 2 / 480 * (np.maximum(D, box) < 40)      # the corner between the old shore and the new one is filled
        new = (E > 0) & (D < 15); H[new] = top; D[:] = E; done += int(new.sum()); print(name, f['n'], 'built out', int(new.sum()), 'cells at', top / 2, 'm')
    if img is not None and done: v = np.rint(h).astype(int); Image.fromarray(np.dstack([v >> 8, v & 255, np.clip(np.rint(sd / 10 + 128), 0, 255).astype(int)]).astype('uint8')).save(p, optimize=True)
