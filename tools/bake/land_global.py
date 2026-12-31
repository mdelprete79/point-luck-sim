# Land outlines for the whole map from GSHHG full resolution (pip basemap-data-hires: gshhs_f.dat + gshhsmeta_f.dat).
# Writes land/coarse.bin (the whole map, simplified to tol_coarse degrees) and land/f_<lon>_<lat>.bin (5-degree squares at tol_fine),
# each ring clipped to its square. Format: uint32 n, uint32 offsets[n+1] (in points), float32 lon,lat pairs. Longitudes run 95..243.
# Every island is kept (a ring too small to simplify keeps its points). usage: python3 land_global.py <gshhs_f.dat> <out_dir> [tol_coarse] [tol_fine]
import json, math, os, struct, sys
import numpy as np
dat_path, out = sys.argv[1:3]; TC = float(sys.argv[3]) if len(sys.argv) > 3 else 0.01; TF = float(sys.argv[4]) if len(sys.argv) > 4 else 0.0004
LON0, LON1, LAT0, LAT1, SQ = 95.0, 243.0, -45.0, 60.0, 5
os.makedirs(out, exist_ok=True)
def dp(pts, eps):
    if len(pts) < 3: return pts
    keep = np.zeros(len(pts), bool); keep[0] = keep[-1] = True; st = [(0, len(pts) - 1)]
    while st:
        a, b = st.pop(); A, B = pts[a], pts[b]; seg = pts[a + 1:b]
        if not len(seg): continue
        D = B - A; d = np.abs(D[0] * (seg[:, 1] - A[1]) - D[1] * (seg[:, 0] - A[0])) / (np.hypot(*D) or 1e-12)
        i = int(np.argmax(d))
        if d[i] > eps: keep[a + 1 + i] = True; st += [(a, a + 1 + i), (a + 1 + i, b)]
    return pts[keep]
def simplify(ring, eps):
    if len(ring) <= 6: return ring
    far = int(np.argmax(np.hypot(*(ring - ring[0]).T)))
    s = np.vstack([dp(ring[:far + 1], eps)[:-1], dp(np.vstack([ring[far:], ring[:1]]), eps)])
    return s if len(s) >= 3 else ring
def clip(ring, x0, y0, x1, y1):   # Sutherland-Hodgman against a box
    P = ring
    for axis, val, keep_ge in ((0, x0, True), (0, x1, False), (1, y0, True), (1, y1, False)):
        if not len(P): break
        Q = []; n = len(P)
        for i in range(n):
            a, b = P[i - 1], P[i]; ia = (a[axis] >= val) if keep_ge else (a[axis] <= val); ib = (b[axis] >= val) if keep_ge else (b[axis] <= val)
            if ib:
                if not ia: t = (val - a[axis]) / (b[axis] - a[axis]); Q.append(a + t * (b - a))
                Q.append(b)
            elif ia: t = (val - a[axis]) / (b[axis] - a[axis]); Q.append(a + t * (b - a))
        P = np.array(Q) if Q else np.zeros((0, 2))
    return P
def write(path, rings):
    rings = [r for r in rings if len(r) >= 3]; off = [0]
    for r in rings: off.append(off[-1] + len(r))
    with open(path, 'wb') as f:
        f.write(struct.pack('<I', len(rings))); f.write(np.array(off, '<u4').tobytes())
        for r in rings: f.write(np.asarray(r, '<f4').tobytes())
    return len(rings), off[-1]
meta = dat_path.replace('gshhs_', 'gshhsmeta_'); dat = open(dat_path, 'rb'); rings = []
for line in open(meta):
    L = line.split(); level, npts, south, north, off, nb = int(L[0]), int(L[2]), float(L[3]), float(L[4]), int(L[5]), int(L[6])
    if level != 1 or north < LAT0 or south > LAT1: continue
    dat.seek(off); ll = np.frombuffer(dat.read(nb), '<f4').astype(float).reshape(-1, 2)
    neg = ll[:, 0] < 0   # the map's 95..243 longitudes: a ring reaching into the far west (the Americas, the Aleutians, across the
    if neg.any() and ll[neg, 0].min() < -30: ll[neg, 0] += 360   # date line) moves its western points a world round; Europe and Africa stay put
    if np.allclose(ll[0], ll[-1]): ll = ll[:-1]
    if ll[:, 0].max() < LON0 or ll[:, 0].min() > LON1: continue
    rings.append(ll)
print('rings in view', len(rings), 'points', sum(len(r) for r in rings))
coarse = [clip(simplify(r, TC), LON0, LAT0, LON1, LAT1) for r in rings]
print('coarse', write(os.path.join(out, 'coarse.bin'), coarse))
index = []
for lo in range(int(LON0), int(LON1), SQ):
    for la in range(int(LAT0), int(LAT1), SQ):
        x1, y1 = min(lo + SQ, LON1), min(la + SQ, LAT1); sel = []
        for r in rings:
            if r[:, 0].max() < lo or r[:, 0].min() > x1 or r[:, 1].max() < la or r[:, 1].min() > y1: continue
            c = clip(simplify(r, TF), lo, la, x1, y1)
            if len(c) >= 3: sel.append(c)
        if sel: n, p = write(os.path.join(out, f'f_{lo}_{la}.bin'), sel); index.append([lo, la, x1, y1, n, p])
json.dump({ 'sq': SQ, 'tiles': index }, open(os.path.join(out, 'index.json'), 'w'))
print('fine squares', len(index), 'points', sum(t[5] for t in index))
