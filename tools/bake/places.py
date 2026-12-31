#!/usr/bin/env python3
"""A place on the ground for everything that can be built at a base (a base offers only what its ground has room for, and whatever is built shows): a jetty and tanks where bases.py found none, because the place had
no port in January 1942, and a seaplane ramp for the bases marked "seaplanes" in 1942.json. By rule, NOT from plans: believable spots, not historical ones (Tulagi's ramp is looked for at Gavutu, where the seaplane base was).
Writes piers, tanks and slip [lat, lon, direction to the water] into land/terrain.json. A few seconds; run it after bases.py, which writes the sites afresh.
    python3 tools/bake/places.py"""
import json, math, os
import numpy as np
from PIL import Image
from scipy import ndimage as nd
os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
P = 'land/terrain.json'; J = json.load(open(P)); B = {b['id']: b for b in json.load(open('1942.json'))['bases']}; HINT = {'tulagi': (-9.1150, 160.1900)}
merc = lambda la: math.degrees(math.log(math.tan(math.pi / 4 + math.radians(la) / 2))); inv = lambda y: math.degrees(2 * math.atan(math.exp(math.radians(y))) - math.pi / 2)
for name, A in J.items():
    todo = [o for o in A.get('sites', []) if o['base'] and o.get('town') and (not o.get('piers') or not o.get('tanks') or B.get(o['base'], {}).get('seaplanes') and not o.get('slip'))]
    if not todo: continue
    lo0, la0, lo1, la1 = A['box']; N = A['n']; img = np.array(Image.open(f'land/t_{name}_h.png')); h = (img[..., 0].astype('f4') * 256 + img[..., 1]) / 2; sd = (img[..., 2].astype('f4') - 128) * 10
    side = (lo1 - lo0) * 111320 * math.cos(math.radians((la0 + la1) / 2)); M = side / N; y1, y0 = merc(la1), merc(la0); gz, gx = np.gradient(nd.gaussian_filter(h, 1.5), M); slope = np.hypot(gx, gz)
    m = lambda la, lo: ((lo - lo0) / (lo1 - lo0) * side, (y1 - merc(la)) / (y1 - y0) * side); ll = lambda x, z: [round(float(inv(y1 - z / side * (y1 - y0))), 5), round(float(lo0 + x / side * (lo1 - lo0)), 5)]
    at = lambda a, x, z: float(nd.map_coordinates(a, [[z / M - .5], [x / M - .5]], order=1, mode='nearest')[0])
    F = [(*m(*f['at']), f['a'], f['len'], f.get('wide', 60)) for o in A['sites'] for f in o['fields']]
    def dry(x, z, r):                                                                                              # clear of every runway by r metres
        return all(abs((x - a) * math.cos(t) + (z - b) * math.sin(t)) > L / 2 + r or abs(-(x - a) * math.sin(t) + (z - b) * math.cos(t)) > W / 2 + r for a, b, t, L, W in F)
    def shore(cx, cz, far):                                                                                        # the points of the shore round a place, the nearest first, each with the way to the water
        L = {}
        for r in np.arange(0, far, max(12, M / 2)):
            for t in np.arange(0, 6.283, max(.05, 14 / max(r, 1))):
                x, z = cx + r * math.cos(t), cz + r * math.sin(t)
                if 0 < x < side and 0 < z < side and abs(at(sd, x, z)) < 9: L.setdefault((int(x / 15), int(z / 15)), (x, z))
        for x, z in sorted(L.values(), key=lambda q: math.hypot(q[0] - cx, q[1] - cz)):
            e = max(40, M * 1.2); d = math.atan2(at(sd, x, z - e) - at(sd, x, z + e), at(sd, x - e, z) - at(sd, x + e, z)); k = 0
            while k < 20 and at(sd, x, z) > 2: x += 3 * math.cos(d); z += 3 * math.sin(d); k += 1
            yield x, z, d
    out = lambda x, z, d, u, v=0: (x + math.cos(d) * u - math.sin(d) * v, z + math.sin(d) * u + math.cos(d) * v)
    for o in todo:
        id = o['base']; tx, tz = m(*o['town'][:2]); R = o['town'][2]; said = []
        if not o.get('piers'):
            Q = o['piers'] = []
            for deep, L in ((18, 18), (12, 14), (6, 10), (5, 6)):
                for x, z, d in shore(tx, tz, 1500):
                    if all(at(sd, *out(x, z, d, u)) < -deep * min(1, u / 90) for u in (L * 5, L * 10, L * 16)[:3 if L > 6 else 2]) and all(at(sd, *out(x, z, d, -45, v)) > 14 and at(slope, *out(x, z, d, -45, v)) < .2 for v in (-20, 0, 20)) and dry(x, z, 70): Q.append(ll(x, z) + [round(d, 3), L]); break
                if Q: break
            said.append(f'jetty {Q} {math.hypot(m(*Q[0][:2])[0] - tx, m(*Q[0][:2])[1] - tz):.0f} m from the town' if Q else 'NO JETTY')
        if not o.get('tanks'):                                                                                     # room for two rows of three (tankAt in view/terrain.js), by the edge of the town
            C = [(tx + math.cos(t) * r, tz + math.sin(t) * r) for r in R * np.arange(.8, 3.6, .1) for t in np.arange(0, 6.28, .15)]; best = None
            for edge, tilt in ((60, .1), (40, .16), (32, .3)):
                best = next(((x, z) for x, z in C if all(at(sd, x + i * 34, z + k * 36) > edge and at(slope, x + i * 34, z + k * 36) < tilt and dry(x + i * 34, z + k * 36, 75) for i in range(3) for k in range(2)) and all(math.hypot(*(a - b for a, b in zip(m(*q[:2]), (x + 34, z + 18)))) > 90 for q in o['piers'])), None)
                if best: break
            if best: o['tanks'] = ll(*best)
            said.append(f"tanks {o.get('tanks', 'NO ROOM')}")
        if B[id].get('seaplanes'):
            hx, hz = m(*HINT[id]) if id in HINT else (tx, tz)
            for x, z, d in shore(hx, hz, 2500):
                if all(at(sd, *out(x, z, d, u, v)) < -.25 * u for u in (40, 90, 160) for v in (-17, 17)) and all(at(sd, *out(x, z, d, -u, v)) > .45 * u and at(h, *out(x, z, d, -u, v)) < 7 for u in (30, 70) for v in (-20, 20)) and dry(x, z, 60) and all(math.hypot(*(a - b for a, b in zip(m(*q[:2]), (x, z)))) > 150 for q in o['piers']): o['slip'] = ll(x, z) + [round(d, 3)]; break
            said.append(f"ramp {o.get('slip', 'NO ROOM')}")
        print(f'{id}:', '; '.join(said))
json.dump(J, open(P, 'w'), separators=(', ', ': '))
