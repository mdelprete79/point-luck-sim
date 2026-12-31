# Where a force lies in port: up to four anchorages a base ("road" in land/terrain.json: lat, lon), near its town, with open water all
# round a force of a dozen ships (1.6 km), clear of the land and if possible of the reefs. For berthOf in view/fleet.js. Run last, after
# bases.py (which writes the sites afresh). Pearl Harbor and Truk have real berths of their own (view/ports.js).
# usage: python3 roads.py [names...]     (pip: numpy scipy pillow)
import json, math, os, sys, fcntl
import numpy as np
from PIL import Image
from scipy import ndimage as nd
land = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'land'); only = sys.argv[1:]; J = json.load(open(f'{land}/terrain.json')); R = 1650; new = {}
merc = lambda la: math.degrees(math.log(math.tan(math.pi / 4 + math.radians(la) / 2))); inv = lambda y: math.degrees(2 * math.atan(math.exp(math.radians(y))) - math.pi / 2)
for name, A in J.items():
    if only and name not in only: continue
    lo0, la0, lo1, la1 = A['box']; sd = (np.array(Image.open(f'{land}/t_{name}_h.png').convert('RGB'))[..., 2].astype('f4') - 128) * 10; N = sd.shape[0]; M = (lo1 - lo0) * 111320 * math.cos(math.radians((la0 + la1) / 2)) / N; y0, y1 = merc(la0), merc(la1)
    pad = int(math.ceil(R / M)); wet = sd < -20; lab, n = nd.label(wet); size = np.bincount(lab.ravel()) * M * M; size[0] = 0; dl = nd.distance_transform_edt(wet & (size[lab] > 2e7)) * M; reef = np.zeros((N, N), bool)
    if A.get('reef'): r = np.array(Image.open(f'{land}/t_{name}_r.webp').convert('RGB').resize((N, N))); reef = (r[..., :2].max(-1) > 90) & wet
    dr = nd.distance_transform_edt(~reef) * M if reef.any() else np.full((N, N), 1e9); edge = np.zeros((N, N), bool); edge[pad:N - pad, pad:N - pad] = True
    for q in A['sites']:
        if not q['base'] or q['base'] in ('pearl', 'truk') or 'town' not in q: continue
        la, lo = q['town'][:2]; j, i = np.mgrid[0:N, 0:N]; d = np.hypot((i + .5) - (lo - lo0) / (lo1 - lo0) * N, (j + .5) - (y1 - merc(la)) / (y1 - y0) * N) * M; roads = []; cost = np.where(edge & (dl > R), d + np.clip((R - dr) / R, 0, 1) * 9000, 1e9)
        while len(roads) < 4:
            k = int(np.argmin(cost)); v, u = divmod(k, N)
            if cost[v, u] > 40000: break
            roads.append([round(inv(y1 - (v + .5) / N * (y1 - y0)), 5), round(lo0 + (u + .5) / N * (lo1 - lo0), 5)]); cost[np.hypot(i - u, j - v) * M < 3300] = 1e9
            if len(roads) == 1: print(f"  {q['base']}: {d[v, u] / 1000:.1f} km from the town, {dl[v, u] / 1000:.1f} from land, {min(dr[v, u], 99e3) / 1000:.1f} from a reef")
        new[(name, q['base'])] = roads
with open(f'{land}/terrain.json', 'r+') as f:
    fcntl.flock(f, fcntl.LOCK_EX); K = json.load(f)
    for (name, b), r in new.items():
        for q in K[name]['sites']:
            if q['base'] == b: q['road'] = r
    f.seek(0); f.truncate(); json.dump(K, f)
