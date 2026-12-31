#!/usr/bin/env python3
"""Battleship Row: the shore of Ford Island behind the mooring quays, put back to 1941. Today's beach comes within 15 to 22 m of berths F5 and F6 (OpenStreetMap); in the
photograph taken from the air on 7 December 1941 (docs/SOURCES.md) there is open water behind the quays, some 50 to 60 m of it by the ships' beams (read off a slanting picture: INFERRED). Every point nearer than
CLEAR to the line of the quays becomes water. Safe to run twice; run it after harbor.py, and small.py last."""
import json, math, os
import numpy as np
from PIL import Image
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'); CLEAR = 62
A = json.load(open(f'{ROOT}/land/terrain.json'))['pearl']
ENDS = [(21.36441, -157.95114), (21.36100, -157.95590)] # a little beyond the last quay of F6 and of F4
f = f'{ROOT}/land/t_pearl_h.png'; h = np.array(Image.open(f)); H, W = h.shape[:2]; b = A['box']
kx, ky = 111320 * math.cos(math.radians(21.36)), 111320
X, Y = np.meshgrid((b[0] + (np.arange(W) + .5) / W * (b[2] - b[0])) * kx, (b[3] - (np.arange(H) + .5) / H * (b[3] - b[1])) * ky)
(x0, y0), (x1, y1) = [(lo * kx, la * ky) for la, lo in ENDS]; dx, dy = x1 - x0, y1 - y0
t = np.clip(((X - x0) * dx + (Y - y0) * dy) / (dx * dx + dy * dy), 0, 1); d = np.hypot(X - x0 - t * dx, Y - y0 - t * dy) - CLEAR
near = d < 60; sd = np.clip(np.round(128 + d / 10), 0, 255).astype(int); top = np.maximum(0, np.round(d / 12 * 2)).astype(int)
old = h[..., 0].astype(int) * 256 + h[..., 1]; new = np.where(near, np.minimum(old, top), old); s2 = np.where(near, np.minimum(h[..., 2], sd), h[..., 2])
print('points changed', int(((new != old) | (s2 != h[..., 2])).sum()), 'land to water', int(((h[..., 2] >= 128) & (s2 < 128)).sum()))
h[..., 0], h[..., 1], h[..., 2] = new >> 8, new & 255, s2; Image.fromarray(h).save(f, optimize=True)
