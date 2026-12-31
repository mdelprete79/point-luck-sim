#!/usr/bin/env python3
"""What every airfield looked like in 1942: its surface, true length and width and how far it was built up, from tools/bake/fields1942.json (each row with its source, or marked inferred),
written into land/terrain.json. A second; run it after bases.py, which lays the strips out and levels the ground (so a strip is never made longer here than the ground that was levelled for it).
    python3 tools/bake/surfaces.py
surf: surface; lvl: 0 a bare cleared strip, 1 a basic field, 2 developed, 3 a great permanent station; min: the airfield rating at which it opens, for one built later than the base's first"""
import json
P = 'land/terrain.json'; J = json.load(open(P)); R = {(r['base'], r['field']): r for r in json.load(open('tools/bake/fields1942.json'))}
KEEP = {'pearl'}   # laid out from plans of the harbour: its strips keep their size
MIN = {'Fighter One': 3, 'Kukum': 4, 'Kwajalein': 4, 'Moen': 4, 'Param': 5, 'Mili': 2, 'Lorengau': 2, 'Momote': 3, 'Agana': 3, 'Gurguan': 4, 'Airai': 3, 'Mitchell': 3, 'Fort Glenn cross': 3, 'Fort Randall cross': 3, 'Japonski': 2, 'Dutch Harbor': 2}
OWN = {('hong_kong', 'Kai Tak'): 700, ('guadalcanal', 'Henderson Field'): 1158}   # Kai Tak: the grass field; its hard strip was 457 m
OLD = {'grass': 0, 'earth': 0, 'gravel': 0, 'black_sand': 0, 'red_earth': 1, 'coral': 2, 'sand': 2, 'concrete': 3, 'asphalt': 3, 'steel_mat': 3}   # red: what the dust and the banks are made of
n = 0
for A in J.values():
    for o in A.get('sites', []):
        for f in o['fields']:
            r = R[(o['base'], f['n'])]; n += 1
            f.setdefault('len0', f['len'])
            if o['base'] not in KEEP:
                f['len'] = min(f['len0'], OWN.get((o['base'], f['n'])) or r['len_m'] or f['len0']); f['wide'] = min(200, r['wide_m'] or 60)
            f.pop('s', 0); f['surf'], f['lvl'], f['red'] = r['surface'], r['level'], OLD[r['surface']]
            if f['n'] in MIN: f['min'] = MIN[f['n']]
json.dump(J, open(P, 'w'), separators=(', ', ': ')); print(n, 'airfields')
