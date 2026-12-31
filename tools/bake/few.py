# The smallest of the coast files (land/p_*.bin, tools/bake/pack.py) put together in one, land/p_few.bin, since the live page may hold only 512 files.
# A square that lies in it has a 1 at the end of its line in land/index.json. usage: python3 few.py   (once, after pack.py)
# python3 few.py p_160_0.bin   puts one more file at its end (done 31 December 2026, to make room for a new module)
import sys
import json, os
os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'land')); I = json.load(open('index.json')); one = sys.argv[1:]; few = bytearray(open('p_few.bin', 'rb').read() if one else b''); at = {}
for f in one or sorted(f for f in os.listdir('.') if f.startswith('p_') and f != 'p_few.bin' and os.path.getsize(f) < 90000):
    at[f] = len(few); few += open(f, 'rb').read()
for t in I['tiles']:
    f = f'p_{t[0] // 20 * 20}_{t[1] // 20 * 20}.bin'
    if f in at and len(t) < 9: t[6] += at[f]; t[8:] = [1]
open('p_few.bin', 'wb').write(few); json.dump(I, open('index.json', 'w'))
for f in at: os.remove(f)
print(len(at), 'files in one of', len(few), 'bytes')
