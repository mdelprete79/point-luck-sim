# A cloud-free picture of one area from Sentinel-2 (10 m, free and open), in the same frame as terrain.py: <cache>/<name>.npz with blue, green,
# red and near infrared reflectance. terrain.py takes the reefs, the lagoon and (on coral islands) the coast from it.
# usage: python3 -I sat.py <cache_dir> <name> <lat> <lon> <half_deg> <size> [snow]     (pip: numpy rasterio; scenes found through Earth Search, no key)
import json, math, os, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
import numpy as np, rasterio
from rasterio.vrt import WarpedVRT
from rasterio.enums import Resampling
from affine import Affine
out, name = sys.argv[1:3]; lat, lon, half = map(float, sys.argv[3:6]); N = int(sys.argv[6]); R = 6378137.; f = f'{out}/{name}.npz'
if os.path.exists(f): print(name, 'have it'); sys.exit()
SNOW = len(sys.argv) > 7      # where it lies half the year: pictures of July to September only
rad = math.radians; X = rad(lon) * R; Y = math.log(math.tan(math.pi / 4 + rad(lat) / 2)) * R; H = rad(half) * R
def ask(body):
    for k in range(6):                                                       # the search service is sometimes busy
        try: return json.load(urllib.request.urlopen(urllib.request.Request('https://earth-search.aws.element84.com/v1/search', json.dumps(body).encode(), {'Content-Type': 'application/json'}), timeout=60))['features']
        except Exception as e: err = e; time.sleep(2 + 3 * k)
    raise err
tiles = {}; g = [lat - half, lat, lat + half]; h = [lon - half, lon, lon + half]
def seen(q):                                                                 # every part of the area, or a whole picture tile can be missed
    for lim in (3, 12, 35) if not SNOW else (8, 25, 45):                                                  # clearest scenes first; a cloudy place takes what there is
        F = ask({'collections': ['sentinel-2-l2a'], 'intersects': {'type': 'Point', 'coordinates': [(q[1] + 180) % 360 - 180, q[0]]}, 'limit': 100 if not SNOW else 250, 'datetime': '2019-01-01T00:00:00Z/2026-06-01T00:00:00Z', 'query': {'eo:cloud_cover': {'lt': lim}}, 'sortby': [{'field': 'properties.eo:cloud_cover', 'direction': 'asc'}]})
        F = [f for f in F if not SNOW or f['properties']['datetime'][5:7] in ('07', '08', '09')]
        if len(F) >= 7: break
    return F
with ThreadPoolExecutor(5) as ex:
    for F in ex.map(seen, [(a, b) for a in g for b in h] + [(a, b) for a in (lat - half / 2, lat + half / 2) for b in (lon - half / 2, lon + half / 2)]):
        for it in sorted(F, key=lambda f: f['properties'].get('s2:nodata_pixel_percentage', 0) > 15):      # whole pictures before the edge of a pass
            L = tiles.setdefault(it['properties'].get('grid:code') or it['id'][4:9], {}); day = it['properties']['datetime'][:10]
            if len(L) < 7: L.setdefault(day, it)
env = dict(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR', CPL_VSIL_CURL_ALLOWED_EXTENSIONS='.tif', GDAL_HTTP_MAX_RETRY=4, GDAL_HTTP_RETRY_DELAY=1, GDAL_HTTP_TIMEOUT=60, AWS_NO_SIGN_REQUEST='YES', GDAL_CACHEMAX=128)
T = Affine(2 * H / N, 0, X - H, 0, -2 * H / N, Y + H)
def read(j):
    it, band = j
    try:
        with rasterio.Env(**env), rasterio.open('/vsicurl/' + it['assets'][band]['href']) as s, WarpedVRT(s, crs='EPSG:3857', transform=T, width=N, height=N, resampling=Resampling.average, src_nodata=0, nodata=0) as v: a = v.read(1).astype('f4')
    except Exception as e: print('  skipped', it['id'], band, str(e)[:80]); return None
    p = it['properties']; off = 1000 if not p.get('earthsearch:boa_offset_applied', False) and float(p.get('s2:processing_baseline', 0) or 0) >= 4 else 0; a[a == 0] = np.nan
    if off and np.isfinite(a).any() and np.nanpercentile(a, 2) < 900: off = 0      # some scenes have had it taken off already, whatever they say
    return (a - off) * 1e-4
S = [it for L in tiles.values() for it in L.values()]; print(name, {k: len(L) for k, L in tiles.items()}, flush=True); O = {}
with ThreadPoolExecutor(10) as ex:
    for band in ('blue', 'green', 'red', 'nir'):
        A = [a for a in ex.map(read, [(it, band) for it in S]) if a is not None]; A = np.stack(A); k = np.zeros((N, N), 'f4')
        for y in range(0, N, 256): q = A[:, y:y + 256]; c = np.isfinite(q).sum(0); q = np.sort(np.where(np.isfinite(q), q, 9), 0); k[y:y + 256] = np.where(c > 0, np.take_along_axis(q, np.clip((c * .3).astype(int), 0, None)[None], 0)[0], 0)   # low, for cloud and sun glint are bright
        O[band] = np.nan_to_num(k).astype('f2')
os.makedirs(out, exist_ok=True); np.savez_compressed(f, **O); print(name, 'done', {b: round(float(np.median(O[b])), 4) for b in O})
