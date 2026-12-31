# Writes the bases measured off old plans and photographs into view/ports.js: the seaplane base on Dublon (Truk), Ford Island (Pearl Harbor), Rabaul's waterfront and streets.
# Everything below is in the picture's own pixels, as read; fit() turns them into latitude and longitude. usage: python3 tools/bake/plans.py   (then harbor.py for the ground under the slabs)
import json, math, os
ROOT = os.path.join(os.path.dirname(__file__), '..', '..'); F = os.path.join(ROOT, 'view/ports.js'); s = open(F).read(); head, body = s.split('export default ', 1); D = json.loads(body.strip().rstrip(';'))
R = lambda p: [round(p[0], 6), round(p[1], 6)]
def similar(P):                                               # picture (u, v down) to the ground, least squares: turn, scale, shift
    import numpy as np
    la0, lo0 = P[0][2], P[0][3]; k = 111320 * math.cos(math.radians(la0)); A, b = [], []
    for u, v, la, lo in P: A += [[u, v, 1, 0], [-v, u, 0, 1]]; b += [(lo - lo0) * k, (la - la0) * 110574]
    a, c, e, f = np.linalg.lstsq(np.array(A, float), np.array(b, float), rcond=None)[0]
    return (lambda u, v: R((la0 + (-a * v + c * u + f) / 110574, lo0 + (a * u + c * v + e) / k))), (lambda d: round(math.degrees(math.atan2(a * math.cos(math.radians(d)) + c * math.sin(math.radians(d)), c * math.cos(math.radians(d)) - a * math.sin(math.radians(d)))) % 360, 1)), math.hypot(a, c)
def rect(at, hd, m): return lambda k, u, v, l, w, d, **o: {'at': at(u, v), 'h': hd(d), 'l': round(l * m, 1), 'w': round(w * m, 1), 'k': k, **o}   # d: which way its length runs on the picture, clockwise from right

# ---- Dublon: "Plan of Dublon Island Seaplane Base", compiled 1946 (pacificwrecks.com), north up, 0.48 m to the pixel; checked against today's shore and the photographs of 29 April 1944
M = .48; at = lambda x, y: R((7.36355 + (1050 - y) * M / 110574, 151.8772 + (x - 1050) * M / 110410)); hd = lambda d: (90 + d) % 360; q = rect(at, hd, M); T = D['truk']; Y = 'y'
P = lambda *L: [at(*p) for p in L]
C = lambda L: [R((7.36956 - y / 110574, 151.88279 + x / 110410)) for x, y in L]                # the wharf across the bay, in metres east and south of its corner; the lorries' way and the rail line on it are INFERRED
WAY = [(116, -2), (117, 60), (113, 118), (127, 164), (160, 204), (229, 263), (300, 308), (357, 348)]; TRAM = [(403, 333), (300, 273.6), (190, 210), (160, 200), (131, 200), (100, 184), (82, 165), (80, 140), (90, 102), (102, 68)]
LOOP = [(112, 8), (113, 60), (109, 118), (123, 166), (157, 207), (226, 267), (298, 312), (352, 353), (362, 346), (302, 304), (232, 259), (164, 201), (131, 162), (117, 118), (121, 60), (120, 8)]
T['slabs'] = [{'id': 'sea', 'p': P((930, 690), (930, 1010), (1012, 1049), (1036, 1049), (1036, 1280), (1066, 1280), (1066, 1049), (1118, 1054), (1217, 1012), (1217, 985), (1335, 985), (1322, 960), (1335, 945), (1300, 870), (1312, 846), (1350, 846), (1350, 560), (1035, 566), (1035, 690)), 'g': 90, 'air': 1, 'worn': 3},   # the mole as long as it is on the photographs and on today's pictures; the plan breaks it off
              {'id': 'camp', 'p': P((20, 640), (240, 590), (655, 572), (1035, 566), (1035, 690), (930, 690), (930, 868), (660, 868), (130, 1012), (60, 985)), 'g': 90, 'f': 'dirt', 'worn': 2},
              {**next(s for s in T['slabs'] if s['id'] == 'wharf'), 'worn': 1, 'way': C(WAY), 'tram': C(TRAM)}]   # its outline is from today's pictures, no plan of it found; its ground by view/yard.js
T['ramps'] = [{'at': at(971, 1030), 'h': 210, 'len': 32, 'w': 44}, {'at': at(1168, 1033), 'h': 155, 'len': 36, 'w': 51}]
sh = [q('jpHangar', 1237, 630, 150, 103, 90, y=9, lean=-1), q('jpHangar', 1128, 652, 112, 70, 90, y=7.5, open=[.12, .6]), q('jpTower', 1089, 1004, 23, 18, 180, y=14), q('shelter', 1093, 1040, 42, 16, 0, y=3)]
for u, v in [(156, 790), (290, 753), (171, 845), (307, 806)]: sh.append(q('barrack', u, v, 98, 23, -15, y=5, vent=1))
for u, v, n in [(418, 712, 2), (434, 770, 1), (209, 940, 1), (334, 902, 1), (461, 867, 2)]: sh.append(q('barrack', u, v, 92, 24, -15, y=5 + 3 * (n - 1), n=n))
for u, v in [(148, 896), (286, 858), (416, 822)]: sh.append(q('barrack', u, v, 24, 18, -15, y=4))
for i in range(4): sh.append(q('barrack', 265 + 32 * i, 667 - 9 * i, 48, 22, 75, y=4, up=0))
sh += [q('shed', 431, 667, 58, 14, -15, y=4, stack=1), q('shed', 478, 645, 26, 15, 75, y=4), q('shed', 598, 612, 90, 21, -15, y=5.5, dock=1), q('shed', 525, 683, 60, 16, -15, y=4), q('barrack', 113, 666, 52, 20, -15, y=5), q('barrack', 122, 709, 84, 22, -15, y=5, vent=1), q('barrack', 169, 648, 36, 20, -15, y=4), q('barrack', 105, 959, 48, 30, -15, y=8, n=2),
       q('barrack', 683, 604, 38, 26, 0, y=5), q('shed', 811, 613, 32, 17, 0, y=5), q('shed', 908, 613, 50, 20, 0, y=6.5, mon=1), q('shed', 1027, 591, 42, 30, 0, y=7, mon=1), q('barrack', 1112, 573, 40, 24, 0, y=8, n=2), q('concrete', 762, 640, 28, 16, 0, y=7.5, stack=2, tall=.6), q('shed', 906, 655, 50, 24, 0, y=5, stack=1), q('barrack', 975, 647, 34, 26, 0, y=4, up=0),
       q('barrack', 738, 711, 87, 25, 0, y=8, n=2, vent=1), q('barrack', 857, 711, 92, 25, 0, y=8, n=2, vent=1), q('barrack', 678, 699, 26, 20, 90, y=4), q('barrack', 678, 784, 24, 20, 90, y=4), q('barrack', 737, 793, 88, 22, 0, y=5, vent=1), q('barrack', 857, 793, 95, 22, 0, y=5), q('barrack', 822, 773, 36, 11, 0, y=4), q('shed', 890, 855, 40, 12, 0, y=4)]
for u, v in [(543, 628), (833, 613), (947, 611), (992, 593), (416, 647), (458, 646), (391, 680), (326, 697), (514, 702), (796, 686), (703, 771), (796, 790), (307, 782), (436, 747), (170, 819), (183, 866), (321, 829), (449, 795)]: sh.append(q('cistern', u, v, 12.5, 12.5, 0, y=3))
T['sheds'] = sh + [s for s in T['sheds'] if s['at'][0] > 7.366]
T['piers'] = []; T['towers'] = [{'k': 'water', 'at': at(1312, 682)}]; T['cranes'] = [{'k': 'hammer', 'at': at(1051, 1235), 'h': 90, 's': .36}]
T['guns'] = P((643, 655), (675, 856), (535, 889), (1074, 1068), (1106, 1068))
W = lambda w, *L: {'w': w, 'p': P(*L)}
T['lanes'] = [W(7, (20, 700), (225, 648), (440, 606), (655, 582), (1035, 572)), W(6, (658, 585), (658, 866)), W(5, (665, 624), (1030, 624), (1030, 672), (665, 672)), W(4, (665, 755), (930, 755)), W(5, (660, 855), (930, 855)), W(6, (120, 985), (380, 915), (655, 842)), W(4, (75, 755), (125, 980)), W(4, (215, 725), (275, 940)), W(4, (358, 700), (415, 905)), W(4, (485, 665), (540, 875)), W(3.5, (75, 780), (215, 745), (365, 705), (640, 632)), W(3.5, (98, 832), (490, 725)), W(3.5, (110, 880), (505, 775)), W(3.5, (122, 930), (515, 825)), W(5, (205, 600), (225, 725))]
T['ramp'] = {'at': at(1080, 900), 'h': 180}; T['roads'] = [{'n': 4, 'p': P((960, 760), (1180, 770), (1290, 830), (1180, 930), (1010, 980), (960, 880))}, {'n': 2, 'p': C(LOOP)}]; T['floats'] = {'mono': 13, 'biplane': 5}; T['apron'] = 3

# ---- Ford Island: 80-G-279385, 10 November 1941, straight down; tied to the hangars, the storehouse and the point that still stand (within 30 m, mostly 10). What still stands is placed and sized from today's picture
at, hd, M = similar([(553, 187, 21.35859, -157.962956), (607, 190, 21.357573, -157.96439), (550, 140, 21.357675, -157.961994), (590, 132, 21.356922, -157.962529), (497, 197, 21.35973, -157.961855), (566, 88, 21.356431, -157.961301), (716, 180, 21.355207, -157.966063)])
E = lambda x, y: (430 + x / 5, 70 + y / 5); q = rect(at, hd, M); A = D['pearl']; P = lambda *L: [at(*E(*p)) for p in L]                                              # E: read on the seaplane end enlarged five times
B = lambda k, la, lo, h, l, w, **o: {'at': [la, lo], 'h': h, 'l': l, 'w': w, 'k': k, **o}
shore = [(0, 292), (345, 82), (418, 158), (690, 88), (762, 178), (1270, 322), (1266, 402), (1395, 428), (1450, 500), (1418, 592), (1262, 702), (1168, 805), (1168, 905)]
A['slabs'] = [s for s in A['slabs'] if s['id'] not in ('ford_s', 'ford_t')] + [
    {'id': 'ford_s', 'p': P(*shore[2:], (1060, 850), (905, 770), (750, 742), (478, 735), (492, 868), (362, 858), (330, 735), (265, 705), (250, 575), (440, 520), (418, 420)), 'g': 45, 'air': 1},
    {'id': 'ford_t', 'p': P(*shore[:3], (418, 420), (440, 520), (250, 575), (265, 705), (0, 760)), 'g': 45, 'f': 'grass'}]
for v in A['slabs']: v.update({'yard': {'worn': 4}, 'merry': {'worn': 4}, 'stores': {'worn': 4}, 'sub': {'worn': 5}, 'ford_s': {'worn': 3}, 'ford_n': {'worn': 3}}.get(v['id'], {}))   # what kind of ground, after the Navy's photographs of 1941 and 1942 (docs/SOURCES.md, Yards and wharves)
A['ramps'] = [{'at': at(*E(1150, 288)), 'h': hd(-74), 'len': 34, 'w': 62}, {'at': at(*E(905, 219)), 'h': hd(-74), 'len': 34, 'w': 62}]   # where the paving slopes into the harbour on today's picture; the length is inferred
nw = [(21.36538, -157.96343), (21.36609, -157.96242), (21.36452, -157.96446)]
A['sheds'] = [s for s in A['sheds'] if s['at'][0] < 21.355 or s['at'][1] > -157.955] + [
    B('usHangar', 21.359762, -157.961856, 300, 79, 46, y=11.5, no=37, open=[[.08, .42], [.6, .7]]), B('usHangar', 21.357653, -157.964393, 335.4, 117, 50, y=12.5, no=54, glass=1, open=[[.1, .3], [.55, .8]]),
    B('concrete', 21.35852, -157.962911, 319.7, 106, 56, y=13, n=2, mon=3, sash=.9, tall=.7, bay=.7, doors=5), B('concrete', 21.357725, -157.961911, 323.4, 80, 43, y=14, n=3, mon=3, doors=4), B('concrete', 21.357404, -157.962244, 323.4, 57, 34, y=10, n=2, doors=4),
    q('usHangar', 676.3, 181.3, 97.6 / M, 53 / M, 51, y=12.5, no=6, glass=1, open=[[.15, .45], [.5, .75]]), q('usHangar', 619.5, 143.6, 113 / M, 47 / M, 110.9, y=12, side=1, open=[[.3, .55], []]), q('usHangar', 634.5, 149.4, 113 / M, 47 / M, 110.9, y=12, side=-1, open=[[], [.2, .5]]), q('concrete', 587, 133.6, 97 / M, 52 / M, 94.6, y=12, n=2, doors=5, sash=.8),
    B('concrete', 21.359017, -157.960369, 213, 184, 14, y=12, n=3, sash=.5, bay=.42), B('concrete', 21.35952, -157.960382, 303, 34, 22, y=12, n=3, sash=.5, bay=.42), B('concrete', 21.35915, -157.960618, 303, 30, 28, y=9, n=2, sash=.5, bay=.42), B('concrete', 21.358813, -157.960846, 303, 40, 24, y=12, n=3, sash=.5, bay=.42),
    q('shed', *E(680, 215), 14, 8, 2, y=6), q('shed', *E(450, 545), 5, 15, 0, y=5), q('shed', *E(485, 545), 5, 15, 0, y=5), q('barrack', *E(168, 530), 17, 6, -8, y=8, n=2, up=0, c=[.5, .48, .42]), q('barrack', *E(172, 605), 17, 6, -38, y=5, up=0, c=[.5, .48, .42]), q('barrack', *E(425, 345), 6, 15, 0, y=5, up=0, c=[.5, .48, .42]), q('concrete', *E(1110, 760), 9, 6, -40, y=7, n=1, doors=2),
    B('usTower', 21.360693, -157.961264, 272, 14, 14, y=60)] + [B('usHangar', *p, 319 if i < 2 else 48, 94 if i < 2 else 60, 60, y=12.5, mon=1 if i < 2 else 0, open=[[.1, .45], [.55, .8]]) for i, p in enumerate(nw)]
A['towers'] = [t for t in A['towers'] if t['at'][0] < 21.359]
A['lanes'] = [{'w': 11, 'k': 'tar', 'p': P(*L)} for L in [[(0, 330), (230, 340), (420, 280), (560, 262), (700, 268)], [(120, 640), (260, 545), (440, 490), (690, 455), (860, 470), (1010, 520)], [(716, 200), (706, 470)]]] + [{'k': 'grass', 'p': P(*L), 'w': 0} for L in [[(700, 590), (770, 588), (800, 640), (780, 690), (690, 670)], [(505, 300), (545, 300), (540, 470), (505, 470)], [(425, 610), (525, 600), (530, 670), (440, 665)], [(710, 480), (800, 470), (800, 560), (710, 570)]]]
A['ramp'] = {'at': at(*E(1060, 620)), 'h': 60}; A['floats'] = {'mono': 6}; A['guns'] = P((1400, 470), (1235, 385), (880, 215))


# ---- Rabaul: target chart of 18 March 1943 with every wharf named (pacificwrecks.com), north up; read at 900 pixels wide, 7.28 m to the pixel. Each place is moved to the nearest
# point of the game's own shore (land/t_rabaul_h.png), the wharf runs straight out from it. Lengths of wharves from the vertical photograph of 17 June 1943; what stood behind each is inferred
from PIL import Image
at = lambda x, y: R((-(4.2 + (y - 140) / 253 / 60), 152.178 + (x - 600) * 6.577e-5)); box = json.load(open(os.path.join(ROOT, 'land/terrain.json')))['rabaul']['box']; im = Image.open(os.path.join(ROOT, 'land/t_rabaul_h.png')).convert('RGB'); N = im.width; my = lambda a: math.log(math.tan(math.pi / 4 + math.radians(a) / 2))
def sd(la, lo):
    u, v = (lo - box[0]) / (box[2] - box[0]) * N - .5, (my(box[3]) - my(la)) / (my(box[3]) - my(box[1])) * N - .5; i, j = int(u), int(v); f, g = u - i, v - j; q = lambda a, b: (im.getpixel((a, b))[2] - 128) * 10
    return (q(i, j) * (1 - f) + q(i + 1, j) * f) * (1 - g) + (q(i, j + 1) * (1 - f) + q(i + 1, j + 1) * f) * g
mv = lambda p, e, n: (p[0] + n / 110574, p[1] + e / 111020)
def shore(p):                                                 # the nearest point of the shore and the way inland (east, north)
    for _ in range(80):
        gx, gy = sd(*mv(p, 45, 0)) - sd(*mv(p, -45, 0)), sd(*mv(p, 0, 45)) - sd(*mv(p, 0, -45)); l = math.hypot(gx, gy) or 1; gx, gy = gx / l, gy / l; d = sd(*p)
        if abs(d) < 2: break
        p = mv(p, -gx * max(-20, min(20, d * .6)), -gy * max(-20, min(20, d * .6)))
    return p, gx, gy
slabs, sheds, ramps, guns = [], [], [], []
def yard(n, x, y, W, D, things, air=0, off=4):
    (la, lo), gx, gy = shore(at(x, y)); tx, ty = gy, -gx; q = lambda t, i: R(mv((la, lo), tx * t + gx * i, ty * t + gy * i)); hg = math.degrees(math.atan2(gx, gy)) % 360; ht = (hg + 90) % 360   # t along the shore, i inland
    print(n, q(0, 0), 'inland', round(hg)); slabs.append({'id': n, 'p': [q(-W / 2, -off), q(W / 2, -off), q(W / 2 + 4, D), q(-W / 2 - 4, D)], 'g': round(ht, 1), **({'air': 1, 'worn': 3} if air else {'f': 'lane', 'worn': 2})})
    for t in things:
        k, a, b = t[0], t[1], t[2]; o = t[3]
        if k in ('wharf', 'slipway'): sheds.append({'at': q(a, b), 'h': round((hg + 180) % 360, 1), 'k': k, 'y': 3, **o})
        elif k == 'ramp': ramps.append({'at': q(a, b), 'h': round((hg + 180) % 360, 1), **o})
        elif k == 'gun': guns.append(q(a, b))
        else: sheds.append({'at': q(a, b), 'h': round((ht + o.pop('turn', 0)) % 360, 1), 'k': k, **o})
W = lambda l, w, t=0, tw=12, **o: {'l': l, 'w': w, 't': t, 'tw': tw, **o}; S = lambda l, w, y, **o: {'l': l, 'w': w, 'y': y, **o}; white = [.55, .53, .47]
yard('ndl', 600, 265, 170, 66, [('wharf', 0, -3, W(128, 12, 72, 14)), ('shed', -42, 22, S(56, 20, 6, rise=.24, dock=1)), ('shed', 44, 22, S(60, 20, 6, rise=.24, dock=1)), ('shed', -46, 50, S(44, 15, 5)), ('barrack', 8, 50, S(22, 11, 4, c=white)), ('shed', 52, 50, S(40, 16, 5, mon=1)), ('gun', 82, 6, {})])
yard('burns', 597, 240, 110, 52, [('wharf', 0, -3, W(72, 9, 34)), ('shed', -28, 20, S(44, 18, 5.5, rise=.24, dock=1)), ('shed', 28, 20, S(36, 16, 5)), ('barrack', 24, 41, S(24, 11, 4, c=white)), ('shed', -26, 42, S(30, 12, 4.5))])
yard('carpenter', 596, 221, 104, 52, [('wharf', 0, -3, W(66, 9, 30)), ('shed', -24, 22, S(46, 20, 6, rise=.24, mon=1)), ('shed', 30, 20, S(32, 16, 5)), ('shed', 14, 42, S(48, 11, 4.5))])
yard('raaf', 598, 290, 50, 30, [('wharf', 0, -3, W(56, 4.5, 0, rail=0)), ('shed', -8, 17, S(18, 9, 4)), ('gun', 17, 14, {})])
yard('sea', 592, 356, 118, 78, [('ramp', -26, 0, {'len': 30, 'w': 24}), ('shed', 34, 52, S(30, 20, 7, rise=.22, mon=1)), ('barrack', -34, 66, S(28, 9, 4, up=0)), ('wharf', 44, -3, W(34, 4, 0, rail=0)), ('gun', 52, 14, {}), ('gun', -52, 40, {})], air=1)
yard('customs', 470, 147, 92, 46, [('wharf', 0, -3, W(46, 11, 44, 12)), ('barrack', -22, 26, S(30, 14, 7, n=2, c=white)), ('shed', 24, 22, S(38, 17, 5.5, rise=.24, dock=1))])
yard('komine', 515, 143, 100, 50, [('slipway', -26, 2, S(44, 7, 3)), ('slipway', 2, 2, S(38, 6, 3)), ('shed', -26, 30, S(16, 26, 7, rise=.2, turn=90) | {'l': 26, 'w': 16}), ('shed', 32, 24, S(26, 14, 5, stack=1)), ('shed', 4, 34, S(20, 12, 4.5))])
yard('oil', 372, 188, 96, 46, [('wharf', 0, -3, W(58, 8, 30)), ('shed', -28, 24, S(30, 14, 5)), ('cistern', 24, 20, S(12, 12, 5)), ('cistern', 40, 22, S(12, 12, 5))])
yard('burns2', 302, 232, 100, 48, [('wharf', 0, -3, W(62, 9, 36)), ('shed', -26, 20, S(42, 18, 5.5, rise=.24, dock=1)), ('shed', 26, 22, S(34, 16, 5))])
yard('toboi', 256, 275, 100, 48, [('wharf', 0, -3, W(60, 9, 30)), ('shed', -24, 20, S(44, 18, 5.5, rise=.24, dock=1)), ('shed', 28, 20, S(32, 16, 5, mon=1))])
L = lambda w, *p: {'w': w, 'p': [at(*q) for q in p]}
streets = [L(9, (690, 105), (318, 105)), L(8, (608, 122), (608, 330)), L(8, (690, 82), (690, 330))] + [L(6, (x, 82), (x, 318)) for x in (635, 669)] + [L(5, (x, 122), (x, 318)) for x in (621, 652)] + [L(5, (x, 80), (x, 165)) for x in (709, 725)] + [L(5, (420, y), (725, y)) for y in (80, 92)] + [L(5, (585, y), (725, y)) for y in (120, 135, 150, 165)] + \
    [L(5, (600, y), (690, y)) for y in (187, 204, 222, 240, 258, 275, 298, 318)] + [L(5, (330, 122), (560, 122))] + [L(5, (x, 92), (x, 140)) for x in (418, 443, 470, 500)] + [L(7, (318, 105), (285, 165), (262, 235), (232, 300), (190, 390), (150, 480)), L(5, (300, 150), (345, 185)), L(5, (285, 175), (325, 205)), L(5, (330, 125), (365, 170))]
tanks = [{'at': R(mv((-4.19966, 152.176), i % 3 * 34, -(i // 3) * 36)), 'r': 9, 'y': 8} for i in range(5)]
D['rabaul'] = {'owner': 'jp', 'mid': [-4.2125, 152.1705], 'slabs': slabs, 'ramps': ramps, 'piers': [], 'sheds': sheds, 'berths': [], 'ships': [], 'lie': [[-4.2066, 152.1705, 128], [-4.2128, 152.1662, 122], [-4.2165, 152.1725, 130], [-4.2195, 152.1640, 126]],
    'fdock': [], 'cranes': [], 'quays': [], 'tanks': tanks, 'towers': [], 'balloons': [], 'boats': [{'cls': 'tug', 'kn': 6, 'n': 2, 'p': [[-4.2045, 152.1745], [-4.2085, 152.1755], [-4.2140, 152.1735], [-4.2160, 152.1680], [-4.2100, 152.1640], [-4.2050, 152.1685]]}],
    'water': [[-4.2090, 152.1715], [-4.2350, 152.1700]], 'ramp': {'at': slabs[4]['p'][0], 'h': ramps[0]['h']}, 'plane': 'H6K', 'fighter': 'A6M', 'apron': 1, 'floats': {'mono': 3, 'biplane': 1}, 'roads': [], 'buoys': [[-4.2146, 152.1758], [-4.2158, 152.1757], [-4.2170, 152.1760]], 'steam': [], 'guns': guns, 'streets': streets}

line = lambda v: '[\n   ' + ',\n   '.join(json.dumps(x, separators=(',', ':')) for x in v) + ' ]' if isinstance(v, list) and v and isinstance(v[0], dict) else json.dumps(v, separators=(',', ':'))
open(F, 'w').write(head + 'export default {\n' + ',\n'.join(f' "{n}": {{\n' + ',\n'.join(f'  "{k}": {line(v)}' for k, v in d.items()) + ' }' for n, d in D.items()) + '\n};\n')
print({n: {k: len(v) for k, v in d.items() if isinstance(v, list)} for n, d in D.items()})
