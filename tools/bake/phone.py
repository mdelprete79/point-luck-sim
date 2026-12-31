# The satellite pictures for phones: land/m_<name>.webp, 2048 points a side, for every area whose own picture (land/c_<name>.webp) is larger.
# Unpacking a picture of 4096 takes 64 MB before it can be made smaller, more than a phone may have left. Run after color.py: python3 tools/bake/phone.py
import glob, os, sys
from multiprocessing import Pool
from PIL import Image
os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'land'))
def one(f):
    im = Image.open(f); o = 'm' + f[1:]
    if im.size[0] <= 2048: return 0
    im.convert('RGB').resize((2048, 2048), Image.LANCZOS).save(o, quality=82, method=4); return os.path.getsize(o)
if __name__ == '__main__':
    with Pool(3) as p: L = [x for x in p.map(one, sorted(glob.glob('c_*.webp')), 4) if x]
    print(len(L), 'pictures', sum(L) // 1024, 'KB')
