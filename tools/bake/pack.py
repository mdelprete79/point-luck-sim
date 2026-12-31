# The live page may hold only so many files, so the 5-degree coast squares of land_global.py (land/f_<lon>_<lat>.bin) are packed sixteen to a
# file: land/p_<lon>_<lat>.bin, 20 degrees a side, with each square's place in it (start, length) added to its line in land/index.json.
# usage: python3 pack.py      (removes the single squares when done)
import collections, json, os
os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'land')); I = json.load(open('index.json')); P = collections.defaultdict(bytearray); old = []
for t in I['tiles']:
    f = f'f_{t[0]}_{t[1]}.bin'; b = open(f, 'rb').read(); k = (t[0] // 20 * 20, t[1] // 20 * 20); t[6:] = [len(P[k]), len(b)]; P[k] += b; old.append(f)
for (lo, la), b in P.items(): open(f'p_{lo}_{la}.bin', 'wb').write(b)
json.dump(I, open('index.json', 'w'))
for f in old: os.remove(f)
print(len(old), 'squares in', len(P), 'files, the largest', max(map(len, P.values())))
