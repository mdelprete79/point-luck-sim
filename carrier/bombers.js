// The land bombers and flying boats of 1942, one table a type like the carrier aircraft (planes.js): lofted fuselage, wings, nacelles, real wheels.
// Paint, panel lines, national markings and wear are worked out in the shader from where a point lies on the aircraft, so a type needs no picture of
// its own. 1 unit = 10 m, nose to +x. Three levels of detail; flying, or standing on her wheels with the propellers still.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { loft, curve } from './planes.js';
import { HEAVY, heavyGeo, heavySkin } from './heavies.js'; // the B-17E, the PBY-5 and (by duo.js) the B-26 and the H6K are built and painted there, from their drawings
const V = (x, y, z) => new THREE.Vector3(x, y, z), lerp = (a, b, t) => a + (b - a) * t, TAU = Math.PI * 2, rgb = h => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };
export const BOMBERS = ['B17', 'PBY', 'G4M', 'G3M', 'B26', 'H6K'];
const tint = (g, c, k = 1) => { if (g.index) g = g.toNonIndexed(); const n = g.attributes.position.count, a = new Float32Array(n * 3), b = new Float32Array(n); for (let i = 0; i < n; i++) { a.set(c, i * 3); b[i] = k; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.setAttribute('aSk', new THREE.BufferAttribute(b, 1)); g.deleteAttribute('uv'); return g; };
const bar = (a, b, r, r2 = r, s = 6) => { const d = b.clone().sub(a), g = new THREE.CylinderGeometry(r2, r, d.length(), s); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize())); return g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2); };
/** one aircraft: { body, disc (the turning propellers), span, len, pitch, foot (how far under her middle the wheels touch) } */
export function bomberGeo(type, { lod = 0, parked = false, roll = false } = {}) { return HEAVY(type) ? heavyGeo(type, { lod, parked, roll }) : jpGeo(type, lod, parked, roll); } // roll: on her wheels with the propellers turning
export const bomberSkin = (type, late = false) => HEAVY(type) ? heavySkin(type, late) : jpSkin(type);

/* ---------- G4M and G3M: the Betty and the Nell of 1942 ----------
   Both read off the Navy's recognition manual ONI 232 (1943), side, top and front view with a foot grid (ibiblio.org/hyperwar/USN/ref/ONI/ONI-232); the Nell checked with, and her
   undercarriage taken from, the measured drawing in TAIC Manual No. 1 (page 501A-4). Colours and marks: the 4th Air Group's F-378, Deboyne, May 1942, and the Mihoro Air Group's M-372. Sources and what is INFERRED: docs/SOURCES.md.
   Everything in FEET: x aft of the nose, y above the drawing's datum, z from the middle. nose: where the nose lies in the model (10 m); fus: x, top, bottom, half width, how high the widest place lies
   (share of the height), how square the upper half is (1 round); wing, stab, fin: [z or y, leading edge, trailing edge], the tip traced point by point; wy: height at the middle, rise a foot inboard of kz and outboard;
   inc: how much lower the trailing edge lies, a foot; nac: x, top, bottom, half width; lip: the cowl's opening; dome: glass, x, top, half width, base; bows: its frames, x; gear: x, z, radius, thickness, lowest point */
const JP = {
  G4M: { nose: 0.8, fus: [[0, 0.58, 0.32, 0.12, .5, 1], [0.05, 0.9, -0.05, 0.4, .5, 1], [0.2, 1.05, -0.3, 0.75, .5, 1], [0.5, 1.41, -0.61, 1.15, .5, 1], [1, 1.84, -0.98, 1.55, .5, 1], [1.95, 2.4, -1.46, 1.95, .49, 1], [3, 2.78, -1.88, 2.25, .48, 1], [4.5, 3.32, -2.28, 2.53, .47, 1], [6, 3.65, -2.62, 2.74, .47, 1], [8, 4.08, -2.98, 2.92, .46, 1], [9.3, 4.24, -3.18, 2.98, .45, 1], [9.6, 4.45, -3.22, 3, .45, .97], [10.2, 4.85, -3.3, 3.03, .43, .94], [11, 5.45, -3.42, 3.08, .4, .92], [11.8, 5.88, -3.5, 3.12, .39, .92], [13, 6.08, -3.58, 3.14, .39, .92], [15, 6.14, -3.72, 3.15, .39, .92], [18, 6.16, -3.84, 3.16, .39, .92], [22, 6.14, -3.84, 3.16, .39, .94], [23.5, 5.95, -3.82, 3.16, .4, .96], [25.5, 5.45, -3.8, 3.16, .42, 1], [27.5, 5.16, -3.8, 3.16, .44, 1], [31, 5.05, -3.76, 3.16, .45, 1], [36, 5, -3.65, 3.14, .46, 1], [40, 4.82, -3.55, 3.1, .46, 1], [44, 4.62, -3.42, 3, .47, 1], [48, 4.3, -3.2, 2.9, .47, 1], [52, 3.98, -3.02, 2.74, .48, 1], [55, 3.68, -2.83, 2.62, .48, 1], [58, 3.22, -2.48, 2.48, .49, 1], [60, 2.88, -2.18, 2.34, .5, 1], [62.05, 2.44, -1.75, 2.08, .5, 1], [63.2, 2.18, -1.32, 1.8, .5, 1], [64, 1.88, -0.96, 1.52, .5, 1], [64.7, 1.5, -0.55, 1.15, .5, 1], [65.2, 1.1, -0.2, 0.72, .5, 1], [65.5, 0.78, 0.15, 0.35, .5, 1], [65.58, 0.6, 0.35, 0.12, .5, 1]],
    wing: [[1.5, 17.8, 34.55], [4, 18.13, 34.06], [7, 18.53, 33.5], [13, 19.3, 32.46], [20, 20.18, 31.23], [28, 21.23, 29.86], [36, 22.23, 28.4], [38, 22.5, 28.08], [39, 22.65, 27.85], [39.5, 22.7, 27.5], [40, 22.83, 27], [40.3, 22.97, 26.6], [40.6, 23.25, 26.2], [40.8, 23.45, 25.9], [41, 23.95, 25.2]], wy: [-0.12, .045, .128, 10.5], inc: .026, th: [.158, .095],
    stab: [[1.5, 51.55, 59.55], [3, 51.9, 59.41], [5, 52.37, 59.3], [8, 53.06, 59], [12, 54.1, 58.63], [14, 54.6, 58.45], [14.4, 54.75, 58.36], [14.8, 54.93, 58.24], [15.2, 55.2, 58.02], [15.5, 55.5, 57.7], [15.7, 55.85, 57.4], [15.83, 56.35, 56.95]], sy: 2.42, st: .09,
    fin: [[2.6, 48.6, 62.2], [4.1, 48.9, 62.02], [4.35, 49.5, 61.94], [4.75, 50.15, 61.83], [5.45, 51, 61.62], [7.84, 53, 60.93], [10.36, 55, 60.17], [11.55, 55.9, 59.75], [12.05, 56.35, 59.35], [12.4, 56.82, 58.85], [12.6, 57.25, 58.35], [12.68, 57.65, 57.9]], fz: 0, ft: .085,
    ez: 10.05, ey: -0.25, lip: [11.12, 1.62], nac: [[11.15, 1.75, -2.25, 2.02], [11.25, 2, -2.5, 2.27], [11.5, 2.2, -2.7, 2.47], [12.1, 2.34, -2.84, 2.6], [13, 2.41, -2.91, 2.67], [15, 2.43, -2.95, 2.7], [16.1, 2.44, -2.95, 2.72], [18, 2.44, -2.92, 2.7], [20, 2.32, -2.86, 2.58], [22, 2.1, -2.75, 2.38], [24, 1.78, -2.56, 2.1], [26, 1.25, -2.28, 1.72], [28, .5, -1.75, 1.15], [29.2, .2, -1.2, .6], [29.7, 0, -.7, .12]],
    spin: [9.75, 11, .62], disc: 10.55, blade: 5.58, gear: [21.6, 10.05, 1.95, .62, -8], tw: [50.8, -4.1, .75, 49.9],
    domes: [{ d: [[21.9, 6.1, .5], [22.1, 6.45, 1], [22.6, 6.72, 1.4], [23.4, 6.86, 1.7], [24.4, 6.72, 1.9], [25.3, 6.34, 1.92], [26.3, 5.85, 1.7], [27.1, 5.45, 1.2], [27.75, 5.14, .3]], base: 4.6, bows: [22.9, 24.05, 25.25], ribs: [.5] }],
    side: { x: [33.65, 38.25], y: 1.45, h: 1.28, out: .95, bows: [35.3, 36.55], at: [0, 0], zf: 3.14 } },
  G3M: { nose: 0.76, fus: [[0, -.35, -.65, .12, .5, 1], [.05, -.1, -.95, .5, .5, 1], [.2, .3, -1.32, .95, .5, 1], [.5, .67, -1.74, 1.3, .5, 1], [1, .96, -2.06, 1.66, .5, 1], [2, 1.31, -2.48, 2.08, .48, 1], [3, 1.59, -2.78, 2.33, .47, 1], [4, 1.8, -2.92, 2.48, .46, 1], [4.95, 1.97, -3, 2.54, .45, .98], [5.15, 2.2, -3.02, 2.54, .44, .9], [5.8, 2.95, -3.04, 2.55, .42, .74], [6.45, 3.62, -3.07, 2.55, .41, .66], [6.8, 3.74, -3.09, 2.56, .41, .64], [8.7, 3.8, -3.12, 2.57, .41, .64], [11.4, 3.83, -3.14, 2.58, .41, .66], [13.3, 3.78, -3.16, 2.6, .41, .7], [14.2, 3.7, -3.18, 2.6, .42, .85], [18, 3.7, -3.2, 2.58, .43, .9], [22.5, 3.72, -3.16, 2.55, .44, .95], [26, 3.68, -3.06, 2.5, .45, 1], [28, 3.65, -2.85, 2.45, .45, 1], [30, 3.6, -2.5, 2.36, .45, 1], [32, 3.52, -1.98, 2.28, .45, 1], [33.2, 3.47, -1.6, 2.24, .46, 1], [34, 3.43, -1.5, 2.2, .47, 1], [38, 3.2, -1.1, 2.06, .48, 1], [42, 2.94, -.67, 1.8, .48, 1], [45, 2.76, -.26, 1.54, .49, 1], [47, 2.6, -.02, 1.34, .5, 1], [49, 2.4, .32, 1.05, .5, 1], [51, 2.18, .76, .7, .5, 1], [52.5, 2, 1.18, .42, .5, 1], [53.6, 1.86, 1.55, .16, .5, 1], [53.97, 1.8, 1.72, .04, .5, 1]],
    wing: [[1.5, 13.1, 31.6], [2.3, 13.15, 30.6], [2.7, 13.2, 29.9], [3.2, 13.27, 29.42], [4, 13.34, 28.97], [5.5, 13.44, 28.52], [7, 13.53, 28.2], [13, 13.99, 26.87], [14.4, 14.1, 26.52], [14.42, 14.1, 26.5], [20, 14.48, 25.34], [28, 15.02, 23.51], [36, 15.59, 21.72], [39, 15.78, 21.07], [39.95, 15.86, 20.9], [40, 15.87, 20.88], [40.4, 15.97, 20.8], [40.7, 16.12, 20.55], [40.9, 16.3, 20.05], [41, 16.5, 19.6]], wy: [.7, .084, .084, 10], inc: .05, th: [.158, .1], flap: [14.4, 39.95, 1.3],
    stab: [[0, 45.25, 54.02], [2, 45.77, 53.81], [4, 46.34, 53.58], [8, 47.48, 53.3], [11, 48.28, 53.08], [12.1, 48.6, 52.98], [12.5, 48.72, 52.75], [12.8, 48.86, 52.3], [13, 49.1, 51.6], [13.1, 49.45, 50.8]], sy: 1.88, st: .085,
    fin: [[1.8, 46.38, 50.3], [2.3, 46.6, 51], [2.42, 46.62, 52.3], [2.55, 46.66, 52.86], [4.66, 47.25, 52.3], [5.72, 47.6, 52.05], [6.46, 47.84, 51.9], [6.88, 47.98, 51.65], [7.2, 48.1, 51.1], [7.52, 48.32, 50.3], [7.7, 48.55, 49.8], [7.78, 48.9, 49.3]], fz: 6.45, ft: .1,
    ez: 9.75, ey: -.05, lip: [9.98, 1.3], cowl: 5, nac: [[10, 1.5, -1.6, 1.55], [10.1, 1.75, -1.85, 1.82], [10.4, 1.93, -2.03, 2.02], [11, 2.04, -2.12, 2.15], [12, 2.08, -2.17, 2.2], [13.4, 2.08, -2.17, 2.2], [13.45, 1.85, -1.95, 1.95], [15, 1.95, -2.02, 1.88], [17, 1.95, -2.03, 1.75], [19.5, 1.8, -1.95, 1.62], [22, 1.55, -1.82, 1.5], [24, 1.35, -1.72, 1.25], [25.1, 1.1, -1.45, .8], [25.55, .7, -.7, .2]],
    spin: [8.2, 9.95, .78], disc: 9.35, blade: 5.25, gear: [16.56, 9.25, 1.97, .64, -7.75], up: [22.1, -1.05, 9.4], tw: [45.6, -1.62, .77, 44.9],
    domes: [{ d: [[22.75, 3.75, .7], [22.95, 4.35, 1.2], [23.4, 4.98, 1.5], [24, 5.3, 1.68], [25, 5.45, 1.8], [26, 5.3, 1.78], [27, 4.95, 1.62], [27.8, 4.42, 1.3], [28.45, 3.75, .7]], base: 3, bows: [23.65, 25.25, 26.85], ribs: [.55] }, { d: [[16.95, 3.8, .3], [17.15, 4.4, .75], [17.6, 4.93, 1.1], [18.2, 5.15, 1.25], [18.8, 4.95, 1.12], [19.2, 4.45, .8], [19.4, 3.8, .3]], base: 3.5, bows: [17.75, 18.65], ribs: [] }],
    side: { x: [33.3, 37.5], y: 1.05, h: 1, out: .85, bows: [35.2], at: [-3.1, 1.1], zf: 2.16 } } };
const FT = .03048, along = t => { const c = curve(t.map(([x, ...r]) => [-x, ...r])); return x => c(-x); };
function jpGeo(type, q, parked, roll) { const s = JP[type], L = [], D = [], bet = type === 'G4M', X = x => s.nose - x * FT, P = (x, y, z) => V(X(x), y * FT, z * FT), add = (g, c, k = 0) => L.push(tint(g, c, k)), pick = (a, n) => q === 0 ? a : a.filter((r, i) => i === 0 || i === a.length - 1 || i % n[q - 1] === 0), fus = along(s.fus), Q = [1, .55, .32][q], seg = v => Math.max(5, Math.round(v * Q));
  const white = [1, 1, 1], dark = rgb('#15181b'), steel = rgb('#6b7276'), rubber = rgb('#17181a'), glass = white, bright = rgb('#666b6c'), soot = rgb('#24282b'), frame = rgb('#70756c'), rod = (a, b, r, c = steel, n = 5, k = 0) => add(bar(P(...a), P(...b), r * FT, r * FT, n), c, k);
  const turn = g => { for (const k of ['position', 'normal']) { const a = g.attributes[k], f = k === 'normal' ? -1 : 1; for (let i = 0; i < a.count; i += 3) { const b = [0, 1, 2].map(j => [a.getX(i + j) * f, a.getY(i + j) * f, a.getZ(i + j) * f]); [0, 2, 1].forEach((j, n) => a.setXYZ(i + n, ...b[j])); } } return g; }; // a hollow, seen from inside
  // a ring round a station, the upper and the lower half each an ellipse of its own
  const ring = (x, t, b, h, k, e, n) => { const r = [], m = b + (t - b) * k;
    for (let j = 0; j <= n; j++) { const a = j / n * TAU, c = Math.cos(a), o = Math.sin(a), p = o > 0 ? e : 1; r.push(P(x, m + (o > 0 ? t - m : m - b) * Math.sign(o) * Math.abs(o) ** p, h * Math.sign(c) * Math.abs(c) ** p)); }
    return r; };
  { const S = pick(s.fus, [2, 5]).map(r => r[0]), R = []; S.forEach((x, i) => { R.push(x); if (q === 0 && S[i + 1] - x > 2.4) R.push((x + S[i + 1]) / 2); });
    add(loft(R.map(x => ring(x, ...fus(x), [36, 20, 10][q])), null, { closed: true }), white, 1); }
  // wings and tail, station by station
  const skin = (x, y) => { const [t, b, h, k, e] = fus(x), m = b + (t - b) * k, o = Math.min(1, Math.abs(y - m) / (y > m ? t - m : m - b)), p = y > m ? e : 1; return h * Math.max(0, 1 - o ** (2 / p)) ** (p / 2); }, wy = z => s.wy[0] + Math.min(z, s.wy[3]) * s.wy[1] + Math.max(0, z - s.wy[3]) * s.wy[2];
  const foil = (tab, th, put, m, k, cut) => { const end = tab.at(-1)[0], z0 = tab[0][0], rows = [...tab, [...tab.at(-1), 0]].map(([z, a, b, flat]) => { const c = b - (cut && z > cut[0] && z < cut[1] ? cut[2] + .06 : 0) - a, t = flat === 0 ? 0 : lerp(th[0], th[1], (z - z0) / (end - z0)) * (b - a), r = [];
      for (let j = 0; j <= 2 * m; j++) { const up = j <= m, u = 1 - Math.cos((up ? (m - j) / m : (j - m) / m) * Math.PI / 2), h = 5 * t * (.2969 * Math.sqrt(u) - .126 * u - .3516 * u * u + .2843 * u ** 3 - .1015 * u ** 4); r.push(put(a + u * c, z, up ? h : -h, (a + b) / 2)); }
      return r; }); add(loft(rows), white, k); };
  const n1 = [10, 5, 3][q], n2 = [7, 4, 2][q], thin = (t, a, b) => q === 0 ? t : t.filter((r, i) => i === 0 || i === t.length - 1 || (q === 1 ? a : b).includes(i));
  for (const d of [-1, 1]) { const zs = z => d * z, W = bet ? thin(s.wing, [1, 3, 8, 10, 12], [3, 9]) : thin(s.wing, [2, 4, 7, 8, 9, 14, 15, 17], [3, 15]), lift = (x, mid, y, h) => y + h * (h > 0 ? 1.12 : .88) + (mid - x) * s.inc;
    foil(W, s.th, (x, z, h, mid) => P(x, lift(x, mid, wy(z), h), zs(z)), n1, 3, q < 2 && s.flap);
    if (s.flap && q < 2) { const [z0, z1, c] = s.flap, at = along(s.wing), F = [z0, 20, 28, 36, z1].map(z => { const b = at(z)[1]; return [z, b - c, b]; }); foil(q ? [F[0], F[4]] : F, [.17, .17], (x, z, h) => { const [a, b] = at(z); return P(x, wy(z) + ((a + b) / 2 - x) * s.inc - .1 + h, zs(z)); }, q ? 2 : 4, 3); if (!q) for (let i = 0; i < 7; i++) { const v = lerp(z0 + .5, z1 - .4, i / 6), b = at(v)[1], a = at(v)[0], y = x => wy(v) + ((a + b) / 2 - x) * s.inc; rod([b - c - .3, y(b - c - .3) - .08, zs(v)], [b - c + .22, y(b - c + .22) - .16, zs(v)], .09, rgb('#3f4640'), 4); } }
    foil(thin(s.stab, bet ? [2, 5, 8] : [2, 5, 7], [5]), [s.st, s.st], (x, z, h) => P(x, s.sy + h, zs(z)), n2, 3);
    if (s.fz || d > 0) foil(thin(s.fin, bet ? [1, 4, 6, 8, 9] : [1, 3, 6, 8], bet ? [1, 4, 7] : [3, 7]), [s.ft, s.ft], (x, y, h) => P(x, y, zs(s.fz) + h), n2, 4);
    // the engine: cowl with its lip turned in, two rows of cylinders, the propeller
    { const z = s.ez, y = s.ey, N = seg(28), R = pick(s.nac, [2, 5]).map(([x, t, b, h]) => ring(x, t, b, h, .5, 1, N).map(p => (p.z += zs(z) * FT, p)));
      add(loft(R, null, { closed: true }), white, 5);
      const [lx, lr] = s.lip, O = [[lx + .02, s.nac[0][3]], [lx - .05, (s.nac[0][3] + lr) / 2 + .05], [lx + .12, lr], [lx + 1, lr * .98]]; if (q < 2) add(turn(loft((q ? [O[0], O[2], O[3]] : O).map(([x, r]) => ring(x, y + r, y - r, r, .5, 1, N).map(p => (p.z += zs(z) * FT, p))), null, { closed: true })), bet ? white : dark, bet ? 5 : 0);
      add(new THREE.CircleGeometry((q < 2 ? lr : s.nac[0][3]) * FT, N).rotateY(Math.PI / 2).translate(X(q < 2 ? lx + .95 : lx), y * FT, zs(z) * FT), rgb('#0b0c0d'));
      if (q === 0) { for (let i = 0; i < 7; i++) { const a = (i + .5) / 7 * TAU, u = [Math.cos(a), Math.sin(a)], c = (r, x) => [x, y + u[0] * r, zs(z) + u[1] * r]; rod(c(.4, lx + .8), c(lr * .97, lx + .8), .25, soot, 7); rod(c(.3, lx + .5), c(lr * .72, lx + .62), .045, rgb('#4b4f50'), 4); }
        add(new THREE.SphereGeometry(.46 * FT, 10, 6).translate(X(lx + .55), y * FT, zs(z) * FT), rgb('#3c4144')); }
      const [a, b, r] = s.spin, pts = q === 2 ? [[a, 0], [b, r]] : [[a, 0], [lerp(a, b, .06), r * .32], [lerp(a, b, .25), r * .62], [lerp(a, b, .55), r * .88], [b, r], [b + .02, 0]]; add(new THREE.LatheGeometry(pts.reverse().map(([x, r]) => new THREE.Vector2(Math.max(1e-5, r * FT), -x * FT)), seg(16)).rotateZ(-Math.PI / 2).translate(s.nose, y * FT, zs(z) * FT), bright);
      if (parked && !roll) for (let i = 0; i < 3; i++) { const G = [[.5, .2], [1.2, .32], [2.4, .43], [3.6, .44], [4.6, .37], [s.blade - .25, .24], [s.blade, .03]], S = q === 0 ? G : [G[0], G[3], G[6]], R = S.map(([r, w]) => { const t = lerp(1.05, .32, r / s.blade), th = .1 * (1 - r / s.blade) + .025, e = []; for (let j = 0; j <= 6; j++) { const k = j / 6 * TAU, c = Math.cos(k) * w, h = Math.sin(k) * th; e.push(V((c * Math.sin(t) + h * Math.cos(t)) * FT, r * FT, (c * Math.cos(t) - h * Math.sin(t)) * FT)); } return e; });
          { const g = loft(R, null, { closed: true }).rotateX(i / 3 * TAU + z * 7 + d * .4).translate(X(s.disc), y * FT, zs(z) * FT); add(g, bright); const N = L.at(-1).attributes.normal, C = L.at(-1).attributes.color; for (let k = 0; k < C.count; k++) if (N.getX(k) < 0) C.setXYZ(k, .028, .024, .021); } } // the side her crew sees is dark
      D.push(new THREE.CircleGeometry(s.blade * FT, 26).rotateY(Math.PI / 2).translate(X(s.disc) + .002, y * FT, zs(z) * FT));
      if (q < 2 && !bet) { // the Nell's intake on top of the cowl, the oil cooler under it
        add(loft([[9.98, 1.4, 2.3, .85], [10.12, 1.4, 2.5, 1.02], [10.7, 1.4, 2.65, 1.12], [11.8, 1.4, 2.66, 1.12], [12.8, 1.4, 2.5, 1], [13.6, 1.4, 2.28, .8], [14.4, 1.4, 2.05, .5]].map(([x, b, t, h]) => ring(x, t, b, h, .3, .55, seg(20)).map(p => (p.z += zs(z) * FT, p))), null, { closed: true }), white, 5); add(new THREE.CircleGeometry(FT, seg(16)).scale(.78, .29, 1).rotateY(Math.PI / 2).translate(X(9.96), 1.98 * FT, zs(z) * FT), rgb('#050607'));
        add(loft([[13.45, 2.05, 1, 1.95], [14, 2.65, 1, 1.85], [14.8, 3.02, 1, 1.5], [15.6, 3.08, 1, 1], [16.4, 2.9, 1, .25]].map(([x, t, b, h]) => ring(x, t, b, h, .1, 1, seg(24)).map(p => (p.z += zs(z) * FT, p))), null, { closed: true }), white, 5);
        add(loft([[12.9, -2.3, -2.7, .3], [13.3, -2, -2.95, .68], [14.2, -1.9, -2.92, .7], [15.2, -1.8, -2.1, .4]].map(([x, t, b, h]) => ring(x, t, b, h, .5, .8, seg(12)).map(p => (p.z += zs(z) * FT, p))), null, { closed: true }), rgb('#4c534a')); add(new THREE.CircleGeometry(.3 * FT, 8).scale(1.1, .8, 1).rotateY(Math.PI / 2).translate(X(12.88), -2.5 * FT, zs(z) * FT), rgb('#050607')); }
      if (q < 2) rod([bet ? 16 : 13.6, y - (bet ? 1.95 : 1.5), zs(z + (bet ? 1.85 : 1.2))], [bet ? 17.3 : 14.8, y - (bet ? 2.1 : 1.65), zs(z + (bet ? 1.95 : 1.3))], .17, rgb('#3a2c24'), 6); }
    // the wheels
    const tyre = (x, y, z, r, w) => { add(new THREE.LatheGeometry((q ? [[.44, -.72], [.6, -1], [.93, -.85], [1, 0], [.93, .85], [.6, 1], [.44, .72]] : [[.44, -.72], [.55, -.94], [.72, -1], [.88, -.92], [.97, -.55], [1, 0], [.97, .55], [.88, .92], [.72, 1], [.55, .94], [.44, .72]]).map(([a, b]) => new THREE.Vector2(a * r * FT, b * w * FT)), seg(26)).rotateX(Math.PI / 2).translate(X(x), y * FT, z * FT), rubber); if (r > 1) for (const e of [-1, 1]) for (const [O, c] of q ? [[[[0, .9], [.3, .84], [.45, .72]], rgb("#6b7072")]] : [[[[.36, .82], [.41, .92], [.45, .7]], rgb('#6b7072')], [[[.12, .74], [.33, .74], [.36, .82]], rgb('#6a6f71')], [[[0, 1], [.09, 1], [.13, .72]], rgb('#2a2d30')]]) add(new THREE.LatheGeometry(O.map(([a, b]) => new THREE.Vector2(Math.max(1e-5, a * r * FT), -b * w * FT)), seg(20)).rotateX(e * -Math.PI / 2).translate(X(x), y * FT, z * FT), c); if (r > 1 && !q) for (const e of [-1, 1]) for (let i = 0; i < 8; i++) add(new THREE.CircleGeometry(.045 * r * FT, 5).rotateY(e < 0 ? Math.PI : 0).translate(X(x + Math.cos(i * TAU / 8) * .235 * r), (y + Math.sin(i * TAU / 8) * .235 * r) * FT, (z + e * w * .75) * FT), rgb('#15171a')); }; // pale hub, its holes, a dark cap
    const [gx, gz, gr, gw, gy] = s.gear, ay = gy + gr, top = s.ey - 1.4;
    if (parked) { tyre(gx, ay, zs(gz), gr, gw); if (bet) { for (const e of [-1, 1]) { rod([gx - 1, top, zs(gz) + e * .95], [gx, ay, zs(gz) + e * .85], .2, steel, 7); if (q < 2) rod([gx + 2.6, top, zs(gz) + e * .7], [gx + .1, ay + 1.6, zs(gz) + e * .8], .1); { const g = new THREE.BoxGeometry(5.8 * FT, 1.45 * FT, .08 * FT).translate(X(gx + 2.7), -2.85 * FT, (zs(gz) + e * 1.45) * FT), A = g.attributes.position; for (let i = 0; i < A.count; i++) A.setY(i, A.getY(i) + (X(gx - .2) - A.getX(i)) * .1); g.computeVertexNormals(); add(g, rgb('#5f645f')); } } // the doors, from the leg aft, hung from the nacelle's edge
        rod([gx, ay, zs(gz) - .9], [gx, ay, zs(gz) + .9], .16); }
      else { const i = gz - 1.05; rod([gx - .7, top, zs(i + .1)], [gx - .1, ay + .7, zs(i)], .27, bright, 8); rod([gx - .1, ay + .8, zs(i)], [gx, ay, zs(i + .1)], .2, steel, 7); rod([gx, ay, zs(i)], [gx, ay, zs(gz)], .17); if (q < 2) for (const e of [-.35, .35]) rod([gx + 3.4, top + .2, zs(i + e)], [gx, ay + 1.1, zs(i + e * .3)], .1); } }
    else if (s.up) tyre(s.up[0], s.up[1], zs(s.up[2]), gr, gw);
    if (d > 0) { const [x, y, r, x1] = s.tw; tyre(x, y, 0, r, .28); rod([x1, fus(x1)[1] + .3, 0], [x, y, .3], .13); if (q < 2) rod([x1, fus(x1)[1] + .3, 0], [x, y, -.3], .13); }
    // the gun blister at the waist
    { const { x: [x0, x1], y, h, out, bows, at, zf } = s.side, o = at[d > 0 ? 0 : 1], prof = u => u < .3 ? Math.sin(Math.min(1, u / .3) * Math.PI / 2) ** .6 : Math.cos((u - .3) / .7 * Math.PI / 2) ** .75, half = (u, k = 1) => { const r = [], x = lerp(x0, x1, u) + o, a = Math.max(.02, prof(u)), n = seg(12); for (let j = 0; j <= n; j++) { const c = j / n * Math.PI; r.push(P(x, y + Math.cos(c) * h * a * k, zs(skin(x, y + Math.cos(c) * h * a) - .06 + out * (Math.sin(c) * a) ** .75 * k))); } return r; }, N = [12, 6, 3][q];
      add(loft(Array.from({ length: N + 1 }, (_, i) => half(i / N))), glass, 2);
      if (q === 0) { const hoop = R => { for (let i = 0; i < R.length - 1; i++) add(bar(R[i], R[i + 1], .055 * FT, .055 * FT, 4), frame); }; for (const b of bows) hoop(half((b - x0) / (x1 - x0), 1.01)); hoop(Array.from({ length: 9 }, (_, i) => { const r = half(.04 + i / 8 * .92, 1.01); return r[Math.floor(r.length / 2)]; })); }
      if (q < 2) { const x = lerp(x0, x1, .55) + o; rod([x, y, zs(zf + out * .6)], [x + 2.3, y + .1, zs(zf + out + .1)], .06, dark); } } }
  // glass on her back, with its frames
  for (const o of s.domes) { const c = along(o.d), a = o.d[0][0], b = o.d.at(-1)[0], hoop = (x, k = 1) => { const [t, h] = c(x), r = [], n = seg(16); for (let j = 0; j <= n; j++) { const u = j / n * Math.PI; r.push(P(x, o.base + (t - o.base) * Math.sin(u) ** .8 * k, h * Math.sign(Math.cos(u)) * Math.abs(Math.cos(u)) ** .8 * k)); } return r; }, N = [14, 7, 4][q];
    add(loft(Array.from({ length: N + 1 }, (_, i) => hoop(lerp(a, b, i / N)))), glass, 2);
    if (q === 0) { const line = R => { for (let i = 0; i < R.length - 1; i++) add(bar(R[i], R[i + 1], .06 * FT, .06 * FT, 4), frame); }; for (const x of o.bows) line(hoop(x, 1.008)); for (const f of [...o.ribs, 0]) for (const e of f ? [-1, 1] : [1]) line(Array.from({ length: 10 }, (_, i) => { const [t, h] = c(lerp(a + .1, b - .1, i / 9)), u = Math.PI / 2 + e * f * 1.35; return P(lerp(a + .1, b - .1, i / 9), o.base + (t - o.base) * Math.sin(u) ** .8 * 1.008, h * Math.sign(Math.cos(u)) * Math.abs(Math.cos(u)) ** .8); })); } }
  // guns, masts, the direction finder's loop
  if (q < 2) { const loop = (x, y, r) => { add(new THREE.TorusGeometry(r * FT, .05 * FT, 4, q ? 10 : 20).translate(X(x), y * FT, 0), dark); };
    if (bet) { loop(19.8, 7.18, .88); rod([5.15, 3, 1.4], [5.1, 7.8, 1.4], .06, steel, 4); rod([24.1, 6, 1.6], [24.1, 8.75, 1.7], .06, steel, 4); rod([-1.1, .1, 0], [.3, .45, 0], .05, dark); rod([64.9, .75, 0], [67.4, 1.05, 0], .09, dark, 6); rod([25.6, 6.3, 0], [28.4, 7.1, 0], .06, dark); if (!q) rod([5.1, 7.75, 1.4], [24.1, 8.7, 1.7], .012, dark, 3); }
    else { loop(14.6, 4.75, .82); rod([27.4, 4.55, 0], [31, 4.75, 0], .1, dark, 6); rod([2.4, -2.5, 0], [2.4, -4.2, 0], .07, steel, 4); rod([2.4, -4.2, 0], [1.6, -4.3, 0], .06, steel, 4); if (!q) for (const z of [-1.1, 1.1]) rod([10.8, -3.12, z], [25.5, -3.1, z], .12, dark, 4); } }
  const [tx, ty, tr] = s.tw, [gx, , , , gy] = s.gear;
  return { body: mergeGeometries(L), disc: parked && !roll ? null : mergeGeometries(D), span: s.wing.at(-1)[0] * 2 * FT, len: s.fus.at(-1)[0] * FT, pitch: Math.atan((ty - tr - gy) / (tx - gx)), foot: [X(gx), -gy * FT], half: s.wing.at(-1)[0] * FT }; }
const jpSkins = {};
/** her paint, worked out in feet as in the table; each wears a number of her own: F-301 to F-399, M-301 to M-399 (none given: the numbers in the photographs) */
function jpSkin(type) { if (jpSkins[type]) return jpSkins[type]; const nell = type === 'G3M', m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .8, metalness: .03, envMapIntensity: 1.2 }), c = h => ({ value: new THREE.Color(h) }), U = { jTop: c('#39472f'), jCam: c('#5e5138'), jBel: c('#8f948e'), jNose: { value: JP[type].nose } }; m.defines = { ...m.defines, ...(nell ? { NELL: 1, NUM0: '72.' } : { BETTY: 1, NUM0: '78.' }) };
  m.onBeforeCompile = o => { Object.assign(o.uniforms, U); o.vertexShader = o.vertexShader.replace('#include <common>', '#include <common>\nattribute float aSk, aNum; varying float vSk, vNu; varying vec3 vO, vOn;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSk = aSk; vNu = aNum; vO = position; vOn = normal;');
    o.fragmentShader = o.fragmentShader.replace('#include <common>', `#include <common>
varying float vSk, vNu; varying vec3 vO, vOn; uniform vec3 jTop, jCam, jBel; uniform float jNose; float jGl;
float jh(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); } float jn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(jh(i), jh(i + vec2(1,0)), f.x), mix(jh(i + vec2(0,1)), jh(i + vec2(1,1)), f.x), f.y); }
float at(float v, float a, float w, float d){ return (1. - smoothstep(w, w + d, abs(v - a))) * min(1., 2.5 * w / max(d, 1e-4)); }                       // a line of half width w feet, fading before it is finer than a point
float gr(float v, float s, float w, float d){ return at(abs(fract(v / s) - .5) * s, s * .5, w, d); }                                                   // the same every s feet
float bx(vec2 p, vec4 r, vec2 d){ vec2 a = smoothstep(r.xz - d, r.xz, p) * (1. - smoothstep(r.yw, r.yw + d, p)); return a.x * a.y; }
float rb(vec2 p, vec2 c, vec2 b){ vec2 q = abs(p - c) - b + .19; return abs(min(max(q.x, q.y), 0.) + length(max(q, 0.)) - .19); }
float sg(vec2 p, vec2 a, vec2 b){ p -= a; b -= a; return length(p - b * clamp(dot(p, b) / dot(b, b), 0., 1.)); }
// block figures and letters, distance to the middle of the stroke; 10 F, 11 M, 12 a dash
float fig(vec2 p, float k){ float A = rb(p, vec2(0.), vec2(.215, .415)), u = rb(p, vec2(0., .2075), vec2(.215, .2075)), l = rb(p, vec2(0., -.2075), vec2(.215, .2075));
  if (k < .5) return A; if (k < 1.5) return sg(p, vec2(0., .415), vec2(0., -.415));
  if (k < 2.5) return min(max(u, max(min(-p.x, .3 - p.y), .13 - p.y)), min(sg(p, vec2(.18, .13), vec2(-.2, -.38)), sg(p, vec2(-.2, -.415), vec2(.22, -.415))));
  if (k < 3.5) return min(max(u, min(-p.x, .3 - p.y)), max(l, min(-p.x, p.y + .3))); if (k < 4.5) return min(sg(p, vec2(.1, .415), vec2(.1, -.415)), min(sg(p, vec2(.07, .415), vec2(-.23, -.17)), sg(p, vec2(-.23, -.17), vec2(.25, -.17))));
  if (k < 5.5) return min(max(l, min(-p.x, min(p.y + .3, -p.y - .08))), min(sg(p, vec2(-.2, .415), vec2(.2, .415)), sg(p, vec2(-.2, .415), vec2(-.2, 0.)))); if (k < 6.5) return min(l, max(A, min(p.x, .28 - p.y)));
  if (k < 7.5) return min(sg(p, vec2(-.22, .415), vec2(.21, .415)), sg(p, vec2(.21, .415), vec2(-.07, -.415))); if (k < 8.5) return min(u, l); if (k < 9.5) return min(u, max(A, min(-p.x, p.y + .28)));
  if (k < 10.5) return min(sg(p, vec2(-.2, .415), vec2(-.2, -.415)), min(sg(p, vec2(-.2, .415), vec2(.22, .415)), sg(p, vec2(-.2, .03), vec2(.15, .03))));
  if (k < 11.5) return min(min(sg(p, vec2(-.23, .415), vec2(-.23, -.415)), sg(p, vec2(.23, .415), vec2(.23, -.415))), min(sg(p, vec2(-.23, .415), vec2(0., -.2)), sg(p, vec2(.23, .415), vec2(0., -.2)))); return sg(p, vec2(-.09, 0.), vec2(.09, 0.)); }
// the clear parts of the body: x how much is glass, y how much of that is frame
vec2 pane(vec3 f, vec3 n, vec3 d){ float g = 0., r = 0., a, s = abs(n.z), z = abs(f.z);
#ifdef BETTY
  if (f.x < 3.6) { g = 1. - smoothstep(2.95, 2.95 + d.x, f.x); vec2 q = vec2(f.z, f.y - .5); a = atan(q.y, q.x); r = max(max(at(f.x, 2.95, .1, d.x), at(f.x, 1.35, .06, d.x)), step(.2, length(q)) * (1. - smoothstep(.06, .06 + d.z + d.y, abs(sin(a * 3.)) / 3. * length(q)))); r = max(r, 1. - smoothstep(.22, .26, length(q))); }
  else if (f.x < 7.2) { vec2 e = vec2(f.x, f.y); g = max(max(bx(e, vec4(4.55, 5.45, 1.2, 1.75), d.xy), bx(e, vec4(5.75, 6.85, 1.15, 1.75), d.xy)), max(bx(e, vec4(4.55, 5.45, -1.05, -.5), d.xy), bx(e, vec4(5.75, 6.85, -1.1, -.55), d.xy))) * step(.5, s); }
  else if (f.x < 19.4) { float b = mix(3.95, 3.36, smoothstep(9.4, 11.2, f.x)); g = smoothstep(b - d.y, b, f.y) * (1. - smoothstep(19.05, 19.05 + d.x, f.x)) * smoothstep(9.4 - d.x, 9.4, f.x); float roof = step(s, .62);
    r = max(at(f.y, b, .1, d.y), max(at(f.x, 19., .09, d.x), at(f.x, 9.45, .1, d.x))); for (int i = 0; i < 4; i++) r = max(r, at(f.x, 11.8 + 1.8 * float(i), .075, d.x));
    r = max(r, f.x > 11.8 ? mix(max(at(f.y, 4.8, .06, d.y), at(f.y, 5.5, .06, d.y)), max(at(z, 0., .07, d.z), at(z, 1.05, .06, d.z)), roof) : max(at(z, 0., .08, d.z), at(z, 1.65, .1, d.z))); }
  else if (f.x > 59.) { g = smoothstep(62.05 - d.x, 62.05, f.x); vec2 q = vec2(f.z, f.y - .42); r = max(max(at(f.x, 62.1, .1, d.x), at(f.x, 63.55, .06, d.x)), 1. - smoothstep(.055, .055 + d.z + d.y, abs(sin(atan(q.y, q.x) * 4.)) / 4. * length(q)));
    if (f.x < 62.) { vec2 e = n.y > .75 ? vec2(f.x, z) : vec2(f.x, f.y); g = n.y > .75 ? max(bx(e, vec4(59.3, 60.45, .5, 1.05), d.xz), bx(e, vec4(60.85, 61.5, .5, 1.05), d.xz)) : max(bx(e, vec4(59.3, 60.45, .95, 1.75), d.xy), bx(e, vec4(60.85, 61.5, .95, 1.65), d.xy)) * step(.4, s); r = 0.; } }
#else
  if (f.x > 4.6 && f.x < 13.6) { float b = mix(1.75, 1.05, smoothstep(4.95, 5.5, f.x)), roof = step(s, .6); g = smoothstep(b - d.y, b, f.y) * (1. - smoothstep(13.3, 13.3 + d.x, f.x)) * smoothstep(4.98 - d.x, 4.98, f.x);
    r = max(max(at(f.y, b, .09, d.y), at(f.x, 13.25, .09, d.x)), max(at(f.x, 5., .08, d.x), max(at(f.x, 6.4, .08, d.x), max(at(f.x, 7.85, .07, d.x), max(at(f.x, 9.55, .07, d.x), at(f.x, 11.4, .07, d.x))))));
    r = max(r, f.x < 6.4 ? max(at(z, 0., .07, d.z), at(z, 1.15, .07, d.z)) : mix(at(f.y, 3.12, .05, d.y), max(at(z, .02, .06, d.z), at(z, 1.6, .08, d.z)), roof)); }
#endif
  return vec2(g, r); }`)
    .replace('#include <color_fragment>', `#include <color_fragment>
jGl = 0.; { vec3 f = vec3(jNose - vO.x, vO.yz) / ${FT}, d = fwidth(f) * 1.2 + 1e-4, N = vOn; float up = N.y, az = abs(f.z), n = jn(f.xz * .27) * .5 + jn(f.xy * .7 + 7.) * .3 + jn(f.xz * 1.9 + f.y) * .2, fine = jn(f.xz * 5. + f.y * 3.7) * .6 + jn(f.xy * 11. + f.z * 7.) * .4;
  float num = vNu < .5 ? NUM0 : floor(vNu + .5), far = max(d.x, max(d.y, d.z)), side = f.z > 0. ? 3.7 : 0.; vec2 o = vec2(num * 7.31, num * 3.17);
  // glass: sky in what looks up or lies flat to the eye, the dark of the inside with a shape or two elsewhere
  float fre = pow(1. - min(abs(dot(normalize(vViewPosition), normalize(vNormal))), 1.), 2.); vec3 gl = mix(vec3(.018, .024, .028), vec3(.16, .205, .235), clamp(.06 + .50 * smoothstep(.05, 1., up) + .28 * fre + .38 * smoothstep(.45, .62, jn(f.xy * vec2(.9, 1.3) + o)) * (1. - abs(up)), 0., 1.));
  if (vSk > 1.5 && vSk < 2.5) { jGl = 1.; diffuseColor.rgb *= gl; }
  else if (vSk > .5) { bool body = vSk < 1.5, wing = vSk > 2.5 && vSk < 3.5, fin = vSk > 3.5 && vSk < 4.5, nac = vSk > 4.5; vec3 tp = jTop;
#ifdef NELL
    tp = mix(jTop, jCam, smoothstep(.49, .53, jn(f.xz * vec2(.13, .1) + vec2(4., f.y * .05)) * .72 + n * .28));                                       // green and brown in large patches
    float ed = body ? -.40 + .34 * smoothstep(17., 3., f.x) + .10 * sin(f.x * .33 + num) + .20 * (jn(vec2(f.x * .38, num)) - .5) + .10 * (jn(vec2(f.x * 1.3, num)) - .5) - (vNu < .5 ? .34 : .34 * jh(vec2(num, 9.))) + .1 : nac ? -.22 + .22 * (jn(vec2(f.x * .6, num + 3.)) - .5) : -.15;
#else
    float ed = body ? -.62 : nac ? -.4 + .12 * sin(f.x * .8) : -.15;
#endif
    if (fin) ed = -2.; vec3 c = mix(jBel, tp, smoothstep(ed - .05, ed + .05, up + (n - .5) * .16)); 
    bool cowl = nac && f.x < 13.44; // the paint itself: every sheet of skin a little different, chalky where the sun stands on it, streaked by the wind
    float pv = jh(vec2(floor(f.x / 3.4) + num, floor((body && abs(N.z) > .5 || fin ? f.y + .4 : f.z) / 2.6) + side)), ch = clamp(.12 + .30 * smoothstep(.0, 1., up) * (.3 + n) + .22 * (jh(vec2(num, 5.)) - .5), 0., .6);
    c = mix(c, vec3(dot(c, vec3(.36, .42, .22))) * vec3(1.18, 1.17, .98) + .007, ch * step(ed, up)); c *= (.72 + .38 * n) * (.93 + .14 * pv) * (.94 + .12 * jn(vec2(f.x * .22, (wing ? f.z : f.y + f.z) * 2.6) + o)); float li = 0., metal = 0.;
    // sheets of skin, and where the moving parts end
#ifdef NELL
    if (body && f.x < 4.) { c = mix(c, vec3(.17, .175, .17) * (.8 + .4 * n), smoothstep(1.2, 1.1, f.x) * step(.4, jh(vec2(num, 6.)) + step(vNu, .5)) * .85); c *= 1. - .4 * at(f.x, 1.15, .04, d.x); } // the cap of the nose, pale on M-372
#endif
    if (body) li = max(gr(f.x, 3.4, .025, d.x) * .8, abs(N.z) > .5 ? gr(f.y + .4, 2.3, .02, d.y) * .6 : gr(f.z + .8, 1.6, .02, d.z) * .6);
    else if (wing && f.x < 40.) { li = max(gr(az + .9, 2.9, .022, d.z) * .6, gr(f.x - az * .02, 3.1, .02, d.x) * .5);
#ifdef BETTY
      float h = 31.95 - .1185 * az; if (az > 3.5 && az < 39.7) { li = max(li, at(f.x, h, .05, d.x + d.z * .12) * 1.4); if (f.x > h) li = max(max(at(az, 19.8, .05, d.z) * 1.4, at(az, 25.3, .04, d.z) * step(h + 1.5, f.x)), at(f.x, h + 1.6, .03, d.x + d.z * .12) * step(19.8, az) * step(az, 25.3)); } li = max(li, at(az, 19.8, .035, d.z));
#else
      li = max(li, at(az, 14.4, .04, d.z));
#endif
    } else if (wing) {
#ifdef BETTY
      li = max(at(f.x, 57.1, .05, d.x) * step(2., az) * 1.4, gr(az, 2.7, .02, d.z) * .5);
#else
      float h = az > 10.9 ? 50.2 : 50.75; li = max(max(at(f.x, h, .05, d.x), at(az, 10.9, .04, d.z) * step(50.2, f.x) * step(f.x, 50.75)) * 1.4, gr(az, 2.6, .02, d.z) * .5);
#endif
    } else if (fin) {
#ifdef BETTY
      li = max(at(f.x, 58.5, .05, d.x) * 1.4, gr(f.y, 2.5, .02, d.y) * .5);
#else
      li = max(at(f.x, f.y > 8.1 ? 49.05 : 49.85, .05, d.x) * 1.4, max(at(f.y, 8.1, .04, d.y) * step(49.05, f.x) * step(f.x, 49.85), gr(f.y, 2.2, .02, d.y) * .5));
#endif
    } else {
#ifdef BETTY
      li = max(at(f.x, 15.05, .08, d.x) * 1.6, max(at(f.x, 16.05, .03, d.x), at(f.x, 14.1, .025, d.x))); if (f.x > 15.05 && f.x < 16.05) li = max(li, 1. - smoothstep(.03, .03 + d.y + d.z, abs(sin(atan(f.y + .25, az - 10.05) * 11.)) / 11. * 2.7));
#else
      if (cowl) { c = vec3(.016, .017, .019) * (.7 + .7 * n); li = at(f.x, 12.2, .04, d.x); }
#endif
    }
    c *= 1. - .34 * min(li, 1.6);
    // use: bare metal at the leading edges and where the crew walk, soot behind the engines, oil and dirt under her
    // worn to the metal: ragged islands, longer fore and aft than high, along the seams, where men climb and where the propellers throw grit. L: how much of the place is bare (1: a third, .55: an eighth, .3: hardly any). Only close by
    if (far < .55 && up > ed - .1) { float bl = fin ? 0. : wing ? 1. : smoothstep(.45, .8, abs(up)), L = 0., sc = 1., hv = mix(.3, 1.25, jh(vec2(num, 2.)));
#define TW(q, s) mix(jn(f.xy * (q) + o + side + s), jn(f.xz * (q) + o + s), bl)
#define PATCH(a, b, r, w) exp(-dot((f.xy - vec2(a, b)) / vec2(r, w), (f.xy - vec2(a, b)) / vec2(r, w)))
#ifdef NELL
      if (vNu < .5) hv = 1.1; // M-372
      if (body) { float bz = (f.z > 0. ? 32.3 : 36.6) - 1., q2 = length((f.xy - vec2(bz + 1.3, 1.05)) / vec2(3.6, 2.)); L = .62 * smoothstep(13., 17., f.x) * smoothstep(36., 28., f.x) * smoothstep(.35, .8, up) + .5 * PATCH(25.6, 3.2, 3.8, 1.3); L = max(L, .8 * smoothstep(1.5, .95, q2) * smoothstep(bz + 4., bz, f.x + (1.1 - f.y))); L = max(L, 1.6 * PATCH(7.8, .5, 4.6, 1.35) * smoothstep(.25, .8, jh(vec2(num, 8.)) + step(vNu, .5))); L = max(L, .5 * PATCH(1.7, .2, 1.6, 1.)); if (f.x > 5. && f.x < 13.3 && f.y > 1.75) L = 0.; }
      else if (wing) { if (f.x < 40.) { float e = f.x - 13.06 - .0697 * az; sc = 2.; L = .95 * exp(-e * e / .12) * smoothstep(24., 9., az) + .55 * smoothstep(6.5, 3., az) * smoothstep(28., 20., f.x); } }
      else if (nac) { sc = 1.7; L = cowl ? 1. * smoothstep(11.6, 12.4, f.x) * (.45 + .8 * max(at(f.x, 12.2, .12, .3), at(f.x, 13.4, .15, .4))) * smoothstep(.2, .9, jh(vec2(num, 3.))) + .7 * smoothstep(10.25, 10., f.x) : .35 * smoothstep(17., 13.5, f.x); }
#else
      if (vNu < .5) hv = .8;
      sc = 2.2; if (body) L = .42 * max(PATCH(24.6, 5.2, 3.8, .9), PATCH(12.6, 5.9, 2.6, .8));
      else if (wing) { if (f.x < 40.) { float e = f.x - 17.62 - .128 * az; L = .85 * exp(-e * e / .10) * smoothstep(20., 8., az) + .42 * smoothstep(6., 3.5, az); } }
      else if (nac) L = .8 * smoothstep(11.5, 11.2, f.x) + .5 * at(f.x, 15.05, .15, .4);
#endif
      if (L > .015) { vec2 wp = vec2(.62, 1.55) * sc; float cl = TW(vec2(.25, .5) * sqrt(sc), 1.7); L *= hv * (.25 + 1.5 * cl) * (.8 + .45 * max(gr(f.x, 3.4, .2, .35), body && bl < .5 ? gr(f.y + .4, 2.3, .12, .3) : gr(f.z + .8, 1.6, .12, .3)));
      float m = TW(1.05 * wp, 9.1) * .32 + TW(2.6 * wp, 4.3) * .29 + mix(TW(vec2(5., 7.), 2.2), .5, smoothstep(.06, .18, far)) * .24 + mix(TW(vec2(13., 17.), 6.6), .5, smoothstep(.03, .08, far)) * .15;
      float h = .92 - .38 * sqrt(clamp(L, 0., 1.2)), w = .006 + far * .22, thin = smoothstep(h - .035, h, m); metal = smoothstep(h - w, h + w, m) * smoothstep(.55, .25, far) * .94;
      c = mix(c, c * 1.25 + .006, thin * .6 * smoothstep(.55, .3, far)); c = mix(c, vec3(.158, .164, .163) * (.70 + .55 * jn(f.xz * 2.3 + f.y * 3.) + .1 * pv), metal); } }
#ifdef BETTY
    float so = (wing || nac) && f.x > 16. && f.x < 36. ? exp(-pow((az - 10.05 - 1.3) / 1.1, 2.)) * smoothstep(16., 19., f.x) * smoothstep(36., 24., f.x) : 0.;
#else
    float so = (wing || nac) && f.x > 13.5 && f.x < 30. ? exp(-pow((az - 9.75 - 1.3) / 1., 2.)) * smoothstep(13.5, 16., f.x) * smoothstep(30., 20., f.x) : 0.;
#endif
    c *= 1. - .5 * so * (.6 + .8 * n); if (up < -.6 && (body || nac)) c *= .82 + .22 * n;
    // the red suns, the tail's stripe and number
    vec4 K = vec4(0.); float R;
#ifdef BETTY
    vec3 W = vec3(32.5, 25.4, 2.6), B = vec3(46.5, .55, 2.6), S = vec3(8.85, 9.5, 0.), C = vec3(57.05, 7.38, 1.82); float pt = 1.46, let = 10.; bool own = true;
#else
    vec3 W = vec3(33., 18.85, 2.4), B = vec3(39.6, 1.1, 1.72), S = vec3(4.55, 5.65, 0.), C = vec3(49.72, 3.3, 1.38); float pt = 1.02, let = 11.; bool own = N.z * f.z > 0.;
#endif
    if (wing && f.x < 40. && az > 25.) { R = length(vec2(az - W.x, f.x - W.y)); K = vec4(.33, .018, .014, 1. - smoothstep(W.z, W.z + d.x + d.z, R)); }
    if (body && abs(N.z) > .3) { R = length(f.xy - B.xy); K = vec4(.33, .018, .014, 1. - smoothstep(B.z, B.z + d.x, R));
#ifdef NELL
      K = mix(vec4(.55, .54, .48, 1. - smoothstep(B.z + .13, B.z + .13 + d.x, R)), vec4(K.rgb, 1.), K.a);
#endif
    }
#ifdef NELL
    if (body) K = mix(K, vec4(.55, .54, .48, 1.), max(at(f.x, 44.4, .3, d.x), at(f.x, 45.5, .3, d.x)) * step(-.5, up));
#endif
    if (fin && own && abs(N.z) > .5) { float w = bx(vec2(f.y, 0.), vec4(S.xy, -1., 1.), vec2(d.y, 1.)); float u = (N.z > 0. ? C.x - f.x : f.x - C.x) / pt + 2.5; vec2 p = vec2(0., (f.y - C.y) / C.z); if (u > 0. && u < 5. && abs(p.y) < .62) { float i = floor(u); p.x = (u - i - .5) * pt / C.z; float k = i < .5 ? let : i < 1.5 ? 12. : i < 2.5 ? 3. : i < 3.5 ? mod(floor(num / 10.), 10.) : mod(num, 10.); float sw = .078, aa = max(d.x, d.y) / C.z * .5; if (k > 10.5 && k < 11.5) { p.x *= .74; sw = .056; } w = max(w, 1. - smoothstep(sw - aa, sw + aa, fig(p, k))); } K = vec4(.50, .49, .44, w); }
    c = mix(c, K.rgb * (.78 + .44 * n), K.a * (.96 - .8 * metal));
    if (body) { vec2 g = pane(f, N, d); vec3 fr = jTop * (.75 + .3 * n);
#ifdef NELL
      fr = mix(fr, vec3(.155, .160, .150), .45 + .5 * smoothstep(.3, .6, jn(f.xy * 1.7 + o)));                                                                                                                 // her frames show pale in every photograph
#endif
      c = mix(c, mix(gl, fr, clamp(g.y, 0., 1.)), g.x); jGl = g.x * (1. - clamp(g.y, 0., 1.))
#ifdef BETTY
       * (f.x > 3.6 && f.x < 8. ? .35 : 1.)
#endif
      ; }
    diffuseColor.rgb *= c; } }`)
    .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .2, jGl);'); }; return jpSkins[type] = m; }
