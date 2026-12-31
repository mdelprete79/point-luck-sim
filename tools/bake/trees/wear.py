# How trodden, driven and paved ground is worn, from overhead photographs (Poly Haven, CC0): land/wear.webp, grey squares one under another, all seamless.
# The last two squares of the picture, a ship's painted steel and deck planking, come from coat.py, run after this one.
# Each is only its own light and dark, mid grey on average, with nothing broader than an eighth of its width, so that laid again and again it shows no pattern:
#   0 asphalt, 30 m across  1 stones and coral, 15 m  2 scraped earth, 25 m  3 short grass, 15 m  4 stained concrete, 12 m (scanned at 5)
# view/growth.js puts them into the spare channel of land/veg.webp's squares; WEAR there reads them.   usage: python3 -I wear.py <folder with the five *_diff_1k.jpg>
import sys, numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter as G
N = 1024; out = []
for f, wide, gain in (('aerial_asphalt_01', 160, .75), ('coast_sand_02', 90, .80), ('dirt_aerial_03', 150, 1.5), ('aerial_grass_rock', 80, .75), ('concrete_floor_damaged_01', 200, .95)):
    a = np.asarray(Image.open(f'{sys.argv[1]}/{f}_diff_1k.jpg').convert('L').resize((N, N))).astype('f4') / 255; a = (a + .02) ** 2.2; r = np.log(a / G(a, wide, mode='wrap')) * gain
    r = np.clip(r - np.log(np.exp(r).mean()), -1.4, .68); r = np.exp(r); out.append(np.clip(r / r.mean() * .5, 0, 1)); print(f, 'spread', round(float(out[-1].std()), 3))
Image.fromarray((np.vstack(out) * 255).astype('u1')).convert('RGB').save('land/wear.webp', quality=80, method=6)
