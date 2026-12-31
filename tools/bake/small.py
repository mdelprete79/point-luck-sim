# Every area once more, small: 256 points a side, all of them on four sheets, so that the first the player sees of a base is its own ground, blurred, while the
# full pictures load (view/terrain.js, `early`). land/s_h.png heights and coast as in t_<name>_h.png, s_c.webp colours, s_s.webp shade, s_r.webp shallows.
# A sheet is ten areas wide, in the order of land/terrain.json. Run it last, after anything that changes an area's pictures or that file's order:
#   python3 tools/bake/small.py
import json, os
import numpy as np
from multiprocessing import Pool
from PIL import Image
os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'land'))
P, W = 256, 10
box = lambda a: np.asarray(Image.fromarray(a.astype(np.float32)).resize((P, P), Image.BOX))
def one(name):
    a = np.asarray(Image.open(f't_{name}_h.png').convert('RGB')).astype(np.float32)
    h = np.clip(np.rint(box(a[..., 0] * 256 + a[..., 1]) / 4) * 4, 0, 8191).astype(np.uint16); sd = np.clip(np.rint(box(a[..., 2])), 0, 255).astype(np.uint8)   # heights to two metres
    o = [np.dstack([h >> 8, h & 255, sd]).astype(np.uint8)]
    for f in (f'c_{name}.webp', f't_{name}_s.webp', f't_{name}_r.webp'):
        o.append(np.asarray(Image.open(f).convert('RGB').resize((P, P), Image.BOX)) if os.path.exists(f) else np.zeros((P, P, 3), np.uint8))
    return o
if __name__ == '__main__':
    names = list(json.load(open('terrain.json'))); H = -(-len(names) // W); S = [np.zeros((H * P, W * P, 3), np.uint8) for _ in range(4)]
    with Pool(3) as p:
        for i, o in enumerate(p.imap(one, names, 4)):
            for s, t in zip(S, o): s[i // W * P:(i // W + 1) * P, i % W * P:(i % W + 1) * P] = t
    Image.fromarray(S[0]).save('s_h.png', optimize=True)
    for s, k, q in zip(S[1:], 'csr', (80, 80, 80)): Image.fromarray(s).save(f's_{k}.webp', quality=q, method=6)
    print(len(names), 'areas', {f: os.path.getsize(f) // 1024 for f in ('s_h.png', 's_c.webp', 's_s.webp', 's_r.webp')}, 'KB')
