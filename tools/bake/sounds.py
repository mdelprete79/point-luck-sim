#!/usr/bin/env python3
"""The game's sounds, cut from real recordings: python3 -I tools/bake/sounds.py [folder to keep the downloads in]   (needs ffmpeg, numpy, scipy)
Writes view/sounds.bin (all pieces one after another, 22,050 a second, one byte each, mu-law) and view/sounds.json (kind: [[first byte, length], ...]).
Every recording is from the USC Optical Sound Effects Library (Hollywood effects of the 1930s to 1980s, digitised by the University of Southern
California), on archive.org, each item marked CC0 (public domain). Each row: archive.org item, start of the file's name, [from, seconds] of each piece.
A piece starts at its own first sharp rise; a loop is laid over itself for a second so that it joins."""
import json, os, subprocess, sys, tempfile, urllib.parse, urllib.request
import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, sosfiltfilt
SR = 22050; G4, G33, W = 'GOLD_TAPE_04_Aircraft-WWII_Fighters', 'GOLD_TAPE_33_Explosions_and_War', 'GOLD_TAPE_53_54_Water'
CUT = {
  # guns, bursts, bombs
  'flak': (G33, 'G33-15-', [[4.1, 1.5], [8.15, 1.5], [14.9, 1.5], [20.8, 1.5]]),
  'gun': (G33, 'G33-02_', [[8.0, 1.5], [20.7, 1.5], [29.1, 1.5]]),                                 # a 37 mm gun, by its tail as big as a 5-inch at some distance: INFERRED
  'big': (G33, 'G33-05-', [[11.2, 3.2], [18.3, 3.2], [24.9, 3.2]]),
  'rattle': (G33, 'G33-27-', [[3.1, 1.25], [5.8, 1.1], [7.15, 1.55]]),                             # an automatic gun, eight rounds a second: the 20 mm
  'mg': ('Red_Library_Guns_Machine', 'R12-01-', [[17.0, 1.5], [28.0, 1.6]]),
  'boom': ('SSE_Library_EXPLOSIONS', 'REAL/EXPLReal_Explosion; bomb or shell', [[0, 5.8]]),
  'boom2': ('SSE_Library_EXPLOSIONS', 'REAL/EXPLReal_Single heavy explosions 1', [[0, 4.3]]),
  'boom3': ('SSE_Library_EXPLOSIONS', 'REAL/EXPLReal_Heavy explosions; 2 takes', [[5.1, 4.8]]),
  'hit': ('Red_Library_Explosions', 'R09-47-', [[0.3, 4.6], [6.4, 4.8]]),                          # a ship struck, or going up inside: long and deep
  'hit2': ('SSE_Library_EXPLOSIONS', 'REAL/EXPLReal_Several large buildings', [[21.6, 6.5], [31.0, 6.5]]),
  'deep': ('Red_Library_Explosions', 'R09-52-', [[0.3, 11]]),                                      # under it, when it is a carrier: a huge explosion rolling away
  'water': ('SSE_Library_EXPLOSIONS', 'REAL/EXPLReal_Depth charge with water', [[5.65, 4.6], [12.1, 4.8], [31.4, 4.6]]),
  # what goes on and on
  'one~': (G4, 'G04-14-', [[2.4, 8.6]]),       # a TBF Avenger
  'many~': (G4, 'G04-13-', [[13, 11]]),        # a squadron in formation
  'ship~': (W, 'G54-02-', [[11, 11]]),         # a bow wave
  'fire~': ('Red_Library_Fire', 'R27-25-', [[12, 11]]),
  'sea~': (W, 'G53-09-', [[10.5, 16]]),
  'dozer~': ('GOLD_TAPE_15_Tanks_Bulldozers', 'G15-20-', [[13, 10]]),   # a Caterpillar at work
  'hammer': ('Red_Library_Tools', 'R28-41-', [[29.2, 2.2], [33.15, 2.9], [36.17, 3.2]]),           # nails or stakes, four or five blows
  'wind~': ('GOLD_TAPE_55_56_Weather-Wind', 'G55-13-', [[13, 9]]),
}
# the old film track squeezed every blast flat, so a dozen guns at once were one roar: each is let die away faster, to a third in so many seconds, and stands out again
DIE = { 'flak': .4, 'gun': .38, 'rattle': 1.2, 'mg': 1.5, 'big': .9, 'boom': 1.2, 'hit': 2.4, 'deep': 5, 'water': 1.1 }
SOFT = { 'hammer': 2200, 'dozer': 1300 } # the squeal of the tracks and the ring of the metal taken off: it is heard as a man at work, not as somebody beating a sheet of iron
# the recordings are dry and end soon: a ship struck rolls on over the water, each blast laid over itself again and again, duller and fainter (seconds until it has sunk to a third, how much of it)
ROLL = { 'hit': (1.3, .55) }
def roll(p, s, k):
    n = int(s * 3.2 * SR); t = np.arange(n) / SR; ir = np.random.default_rng(1).standard_normal(n) * np.exp(-t / s) * np.minimum(1, t / .05); ir = sosfiltfilt(butter(2, 900, 'low', fs=SR, output='sos'), ir)
    for at, g in ((.31, 9), (.74, 7), (1.25, 5)): ir[int(at * SR)] += g * np.exp(-at / s) # and off the clouds and the other ships
    w = np.fft.irfft(np.fft.rfft(p, len(p) + n) * np.fft.rfft(ir, len(p) + n))[:len(p) + n]; w *= k * np.abs(p).max() / np.abs(w).max(); w[:len(p)] += p; return w[:int(9 * SR)] * np.minimum(1, np.arange(min(len(w), 9 * SR))[::-1] / (1.5 * SR))
def main():
    keep = sys.argv[1] if len(sys.argv) > 1 else tempfile.mkdtemp(); os.makedirs(keep, exist_ok=True); lists, table, out, at = {}, {}, [], 0
    for kind, (item, name, cuts) in CUT.items():
        f = os.path.join(keep, item + '~' + name.split('/')[-1].replace(' ', '_').strip('-_') + '.mp3')
        if not os.path.exists(f):
            if item not in lists: lists[item] = json.load(urllib.request.urlopen(f'https://archive.org/metadata/{item}', timeout=60))
            assert 'publicdomain/zero' in lists[item]['metadata']['licenseurl'], item
            n = next(x['name'] for x in lists[item]['files'] if x['name'].startswith(name) and x['name'].endswith('.mp3'))
            open(f, 'wb').write(urllib.request.urlopen(f'https://archive.org/download/{item}/' + urllib.parse.quote(n), timeout=90).read())
        w = f[:-3] + 'wav'; subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', f, '-ac', '1', '-ar', str(SR), w], check=True)
        d = wavfile.read(w)[1] / 32768; d = sosfiltfilt(butter(2, 35, 'high', fs=SR, output='sos'), d); loop = kind.endswith('~'); key = kind.rstrip('~23')
        for a, n in cuts:
            a, n = int(a * SR), int(n * SR)
            if loop:
                x = SR; p = d[a:a + n + x].copy(); u = np.linspace(0, np.pi / 2, x); p[:x] = p[:x] * np.sin(u) + p[n:n + x] * np.cos(u); p = p[:n]
            else:
                q = np.abs(d[a:a + SR // 2]); on = int(np.argmax(q > 0.35 * q.max())); a = max(0, a + on - 110); p = d[a:a + n].copy(); p[:60] *= np.linspace(0, 1, 60); t = min(len(p) * 2 // 5, int(1.2 * SR)); p[-t:] *= np.cos(np.linspace(0, np.pi / 2, t)) ** 2
            if key in SOFT: p = sosfiltfilt(butter(2, SOFT[key], 'low', fs=SR, output='sos'), p)
            if key in DIE: p *= np.exp(-np.maximum(0, np.arange(len(p)) / SR - .03) / DIE[key])
            if key == 'deep': p = np.tanh(p / np.abs(p).max() * 2.2) # a small speaker cannot play so deep: its overtones, which it can
            if key in ROLL: p = roll(p, *ROLL[key])
            p *= 0.9 / np.abs(p).max(); m = np.round(np.sign(p) * np.log1p(255 * np.abs(p)) / np.log(256) * 127).astype(np.int8)
            table.setdefault(key, []).append([at, len(m)]); out.append(m.tobytes()); at += len(m)
    here = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'view'); open(os.path.join(here, 'sounds.bin'), 'wb').write(b''.join(out)); json.dump(table, open(os.path.join(here, 'sounds.json'), 'w')); print(round(at / SR, 1), 's', at // 1024, 'KB', {k: len(v) for k, v in table.items()})
main()
