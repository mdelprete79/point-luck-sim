# Boat tracks of a harbour (view/ports.js, "boats"): the way between each track's points through water that is deep enough and clear of every berth and
# ship at anchor. python3 tools/bake/lanes.py truk : prints each track as it should be, with the shallowest water and the nearest ship on it; --write puts them in.
import sys, re, json, heapq, subprocess, math
import numpy as np
from PIL import Image
name, SHOAL, CLEAR, STEP = sys.argv[1], 90, 45, 15  # brightest red of the reef picture a launch may cross, metres kept from a hull, metres a cell
root = __file__.rsplit('/tools/', 1)[0]; A = json.load(open(root + '/land/terrain.json'))[name]['box']
P = json.loads(subprocess.check_output(['node', '--input-type=module', '-e', f"import m from '{root}/view/ports.js';console.log(JSON.stringify(m.{name}))"]))
R = np.array(Image.open(f'{root}/land/t_{name}_r.webp').convert('RGB'))[..., 0].astype(float); h = np.array(Image.open(f'{root}/land/t_{name}_h.png').convert('RGB')).astype(int); land = h[..., 0] * 256 + h[..., 1] > 0
la0, lo0 = P['mid']; kx, ky = 111320 * math.cos(math.radians(la0)), 110600; N = 700
LEN = dict(cv=130, bb=130, ca=102, dd=60, ao=80, oiler=82, transport=72, tender=78, subJP=55, tug=20)
xy = lambda p: ((p[1] - lo0) * kx, (p[0] - la0) * ky); ll = lambda x, y: [round(la0 + y / ky, 5), round(lo0 + x / kx, 5)]
g = (np.arange(N) - N // 2) * STEP; X, Y = np.meshgrid(g, g); la, lo = la0 + Y / ky, lo0 + X / kx; n = R.shape[0]
px = np.clip(((lo - A[0]) / (A[2] - A[0]) * n).astype(int), 0, n - 1); py = np.clip(((A[3] - la) / (A[3] - A[1]) * n).astype(int), 0, n - 1)
shoal = R[py, px]; near = np.full((N, N), 1e9)
for o in P['berths'] + P['ships']:
    x, y = xy(o['at']); L = LEN.get(o.get('k') or o['cls'], 70); s, c = math.sin(math.radians(o['h'])), math.cos(math.radians(o['h'])); dx, dy = X - x, Y - y; u = np.clip(dx * s + dy * c, -L, L); near = np.minimum(near, np.hypot(dx - u * s, dy - u * c) - max(12, (o.get('n', 1) if 'k' in o else o.get('nest', 1)) * 7))
bad = land[py, px] | (shoal > SHOAL) | (near < CLEAR); cost = 1 + (shoal / SHOAL) ** 2 + np.clip(1.5 - near / 80, 0, 1.5)
def free(c):  # the nearest cell a boat may use
    r = np.where(bad, 1e9, np.hypot(np.arange(N)[:, None] - c[0], np.arange(N)[None] - c[1])); i = int(r.argmin()); return i // N, i % N
def way(a, b):
    D, prev, Q = {a: 0}, {}, [(0, a)]
    while Q:
        d, c = heapq.heappop(Q)
        if c == b: break
        if d > D[c] + 1e-9 + math.hypot(c[0] - b[0], c[1] - b[1]): continue
        for i in (-1, 0, 1):
            for j in (-1, 0, 1):
                e = (c[0] + i, c[1] + j)
                if (i or j) and 0 <= e[0] < N and 0 <= e[1] < N and not bad[e]:
                    v = D[c] + math.hypot(i, j) * cost[e]
                    if v < D.get(e, 1e18): D[e] = v; prev[e] = c; heapq.heappush(Q, (v + math.hypot(e[0] - b[0], e[1] - b[1]), e))
    out = [b]
    while out[-1] != a: out.append(prev[out[-1]])
    return out[::-1]
def line(a, b): k = max(2, int(math.hypot(a[0] - b[0], a[1] - b[1]) * 2)); return [(round(a[0] + (b[0] - a[0]) * i / k), round(a[1] + (b[1] - a[1]) * i / k)) for i in range(k + 1)]
new = []
for b in P['boats']:
    pts = [free((round(y / STEP) + N // 2, round(x / STEP) + N // 2)) for x, y in map(xy, b['p'])]; full = []
    for i, a in enumerate(pts): full += way(a, pts[(i + 1) % len(pts)])[:-1] if a != pts[(i + 1) % len(pts)] else []
    keep, i = [full[0]], 0
    while i < len(full) - 1:  # as few corners as the water allows, none more than some 600 m apart
        j = min(len(full) - 1, i + 40)
        while j > i + 1 and any(bad[c] for c in line(full[i], full[j])): j -= 1
        keep.append(full[j]); i = j
    if len(keep) > 3 and math.hypot(keep[-1][0] - keep[0][0], keep[-1][1] - keep[0][1]) < 12: keep.pop()
    on = [c for i, a in enumerate(keep) for c in line(a, keep[(i + 1) % len(keep)])]; q = [ll((c[1] - N // 2) * STEP, (c[0] - N // 2) * STEP) for c in keep]; new.append(q)
    print(b['cls'], b['n'], len(b['p']), '->', len(q), 'points; shoal', int(max(shoal[c] for c in on)), 'nearest hull', int(min(near[c] for c in on)), 'm')
if '--write' in sys.argv:
    f = root + '/view/ports.js'; s = open(f, encoding='utf8').read(); i = s.index(f' "{name}": {{'); k = s.index('"boats": [', i); e = s.index('\n  "', k); t = s[k:e]; it = iter(new)
    t = re.sub(r'"p":\[\[.*?\]\]', lambda m: '"p":' + json.dumps(next(it), separators=(',', ':')), t); open(f, 'w', encoding='utf8').write(s[:k] + t + s[e:])
