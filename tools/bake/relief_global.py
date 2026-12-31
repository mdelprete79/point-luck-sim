# Whole-map relief and sea depth in the game's Mercator frame, from GMRT GeoTIFF tiles (elevation in metres, any tiling).
# usage: python3 relief_global.py <tiles_dir> <out.png> [width=4096]
#   R hillshade (land and sea floor), G sea depth (0..6000 m), B land height (0..3000 m)
import glob, math, sys
import numpy as np
from PIL import Image
src, out = sys.argv[1:3]; W = int(sys.argv[3]) if len(sys.argv) > 3 else 4096
LON0, LON1, LAT0, LAT1, R = 95.0, 243.0, -45.0, 60.0, 6378137.0
mer = lambda la: np.log(np.tan(np.pi / 4 + np.radians(la) / 2))
H = round(W * (mer(LAT1) - mer(LAT0)) / np.radians(LON1 - LON0))
lons = LON0 + (np.arange(W) + 0.5) / W * (LON1 - LON0)
ys = mer(LAT1) - (np.arange(H) + 0.5) / H * (mer(LAT1) - mer(LAT0)); lats = np.degrees(2 * np.arctan(np.exp(ys)) - np.pi / 2)
Z = np.full((H, W), np.nan, np.float32)
for f in sorted(glob.glob(src + '/*.tif')):
    im = Image.open(f); a = np.array(im, np.float32); t = im.tag_v2
    sx, sy = t[33550][0], t[33550][1]; tx, ty = t[33922][3], t[33922][4]   # pixel scale, tie point (top-left corner)
    if tx < 0 and LON1 > 180: tx += 360   # east of the date line, in the map's 95..243 longitudes
    nr, nc = a.shape; c = ((lons - tx) / sx).astype(int); r = ((ty - lats) / sy).astype(int)
    cm = (c >= 0) & (c < nc) & (lons >= tx) & (lons < tx + nc * sx); rm = (r >= 0) & (r < nr) & (lats <= ty) & (lats > ty - nr * sy)
    if not cm.any() or not rm.any(): continue
    blk = a[np.ix_(r[rm], c[cm])]; sub = Z[np.ix_(rm, cm)]; fill = np.isnan(sub) & ~np.isnan(blk); sub[fill] = blk[fill]; Z[np.ix_(rm, cm)] = sub
print('missing', round(float(np.isnan(Z).mean()) * 100, 2), '%')
Z = np.where(np.isnan(Z), -4000, Z)
px = np.radians((LON1 - LON0) / W) * R * np.cos(np.radians(lats))[:, None]   # metres per pixel east-west (and north-south, Mercator)
gy, gx = np.gradient(Z); nx, ny = -gx / px * 4, gy / px * 4
L = np.array([-0.6, 0.6, 0.55]); L /= np.linalg.norm(L)
shade = np.clip((nx * L[0] + ny * L[1] + L[2]) / np.sqrt(nx * nx + ny * ny + 1), 0, 1)
img = np.stack([shade * 255, np.clip(-Z / 6000, 0, 1) * 255, np.clip(Z / 3000, 0, 1) * 255], -1).astype(np.uint8)
Image.fromarray(img, 'RGB').save(out, optimize=True); print(out, W, H)
