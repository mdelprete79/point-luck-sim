# The routing grid (nav.png: white = water, one cell per pixel, plain lon/lat cells of 148/W degrees from 95E, 60N down)
# from the same coastlines the chart draws (land/coarse.bin). A cell is land (black) when more than half of it is land,
# coastal (grey: open to ships, but a fleet miles across keeps off it where it can) when it or any cell beside it holds any land.
# usage: python3 nav_bake.py <land/coarse.bin> <out nav.png> [W=1184]
import struct, sys
import numpy as np
from PIL import Image, ImageDraw
src, out = sys.argv[1:3]; W = int(sys.argv[3]) if len(sys.argv) > 3 else 1184
LON0, LON1, LAT0, LAT1, SS = 95.0, 243.0, -45.0, 60.0, 4
H = round(W * (LAT1 - LAT0) / (LON1 - LON0)); step = (LON1 - LON0) / W
b = open(src, 'rb').read(); n = struct.unpack_from('<I', b, 0)[0]; off = np.frombuffer(b, '<u4', n + 1, 4); ll = np.frombuffer(b, '<f4', offset=4 + 4 * (n + 1)).reshape(-1, 2)
img = Image.new('L', (W * SS, H * SS), 0); dr = ImageDraw.Draw(img)
for r in range(n):
    P = ll[off[r]:off[r + 1]]
    if len(P) < 3: continue
    xy = np.stack([(P[:, 0] - LON0) / step * SS, (LAT1 - P[:, 1]) / step * SS], -1)
    dr.polygon([tuple(q) for q in xy], fill=255)
land = np.array(img, np.float32).reshape(H, SS, W, SS).mean((1, 3)) / 255
p = np.pad(land > 0, 1); coast = np.any([p[1 + a:H + 1 + a, 1 + c:W + 1 + c] for a in (-1, 0, 1) for c in (-1, 0, 1)], 0)
# straits narrower than a cell that ships did use: without them the port behind is walled off, and a force bound there had no way but straight over the land
WAYS = [[(103.2, 1.15), (103.75, 1.15), (104.1, 1.25), (104.6, 1.35)],  # Singapore Strait
        [(132.4, 34.05), (132.4, 33.75), (132.05, 33.35), (132.1, 32.9), (132.4, 32.4)],  # Kure, the Inland Sea and the Bungo Strait
        [(237.6, 47.6), (237.55, 48.0), (237.2, 48.2), (236.2, 48.25), (235.0, 48.5)]]  # Puget Sound and the Strait of Juan de Fuca
for way in WAYS:
    for (x0, y0), (x1, y1) in zip(way, way[1:]):
        for k in range(41): land[int((LAT1 - y0 - (y1 - y0) * k / 40) / step), int((x0 + (x1 - x0) * k / 40 - LON0) / step)] = 0.4
# lakes, and coves with no way out at this scale, are land: a port put on one could never be left
free, lab, main = land <= 0.5, np.zeros((H, W), bool), [(int((LAT1 - 0) / step), int((180 - LON0) / step))]; lab[main[0]] = True
while main:
    y, x = main.pop()
    for q in ((y - 1, x), (y + 1, x), (y, x - 1), (y, x + 1)):
        if 0 <= q[0] < H and 0 <= q[1] < W and free[q] and not lab[q]: lab[q] = True; main.append(q)
print('closed', int((free & ~lab).sum()), 'cells of lakes and coves'); land[free & ~lab] = 1
Image.fromarray(np.where(land > 0.5, 0, np.where(coast, 170, 255)).astype(np.uint8), 'L').save(out, optimize=True)
print(out, W, H, 'water', round(float((land <= 0.5).mean()), 4))
