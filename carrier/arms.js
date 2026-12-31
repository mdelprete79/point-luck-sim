// American guns as they stood on destroyers, cruisers and battleships early in 1942, in FEET like the guns of carrier/topside.js (whose 5-inch/25, open 5-inch/38 and
// quadruple 1.1-inch are used here too): x along the barrel from the mount's centre, y up from the deck. Each is a list of [paint, geometry, does it lift with the barrel].
// Sources (docs/SOURCES.md): the 5-inch/38 houses from the profiles of Hammann, Gleaves, San Juan and Conyngham (Booklets of General Plans); the 4-inch/50 and the 3-inch/23
// from Paul Jones's plan of 1940 and the photograph of Ward's No. 3 gun; the 20 mm tubs from Gleaves's deck plan and the photograph of Blue, April 1942.
// INFERRED: what hangs on a mount (wheels, seats, sights) by eye from photographs; the low twin of the Porters from photographs of Phelps alone.
import * as THREE from 'three';
import { skin, plan, slab, wall, bx } from './shapes.js';
import { FEET } from './warparts.js';
import { GUNS } from './topside.js';
const { PI, cos, sin, min, abs } = Math, { lathe, plate, block, rod, drum, f } = FEET, wheel = (x, y, z, r) => new THREE.TorusGeometry(f(r), f(0.07), 3, 9).translate(f(x), f(y), f(z));
const barrel = (x0, x1, r0, r1, s = 12) => lathe([[x0, r0], [x0 + (x1 - x0) * 0.96, r1], [x0 + (x1 - x0) * 0.965, r1 * 1.18], [x1, r1 * 1.18], [x1, r1 * 0.55], [x1 - 0.4, 0]], s);
const kin = (k, b, ky = k) => { const L = ARMS.g450.parts(); L.pop(); for (const [, g] of L) g.scale(k, ky, k); L.push(['T', barrel(...b), 1]); return L; };
const ARMS = {
  /** the 4-inch/50: nothing round it, a pedestal waist high, the slide between two cheeks, a layer on either side */
  g450: { y: 4.4, up: 0.04, gun: [4, 11.6, 0.3], parts: () => { const L = [['U', drum(0, 0, 0.32, 2.3, 2.2, 0, 14)], ['T', lathe([[0.3, 0], [0.3, 1.7], [0.7, 1.5], [1.6, 1.15], [1.9, 1.3], [2.3, 1.3], [2.3, 0]], 10).rotateZ(PI / 2)]];
    for (const z of [-0.95, 0.95]) L.push(['T', plate([[-0.9, 2.1], [0.9, 2.1], [0.75, 3.4], [0.45, 4.7], [0.15, 5], [-0.35, 5], [-0.6, 4.4], [-0.95, 3.2]], 0.3, z)], ['S', new THREE.CylinderGeometry(f(0.34), f(0.34), f(0.24), 8).rotateX(PI / 2).translate(0, f(4.4), f(z * 1.22))], ['S', wheel(z > 0 ? 0.5 : -0.4, 3.1, z * 1.75, 0.5)], ['T', block(-0.4, 0.5, 2.6, 3.4, 0.5, z * 1.35)], ['T', rod([-0.5, 1.9, z * 1.2], [-2.5, 2.1, z * 1.6], 0.09, 5)], ['D', drum(-2.5, 2.1, 2.2, 0.55, 0.55, z * 1.6, 8)], ['S', rod([-1.9, 5.5, z * 1.15], [0.5, 5.5, z * 1.15], 0.1, 5)], ['T', rod([-0.3, 4.8, z * 1.1], [-0.3, 5.5, z * 1.15], 0.08, 4)]);
    L.push(['T', lathe([[-1.9, 0], [-1.9, 0.68], [2.2, 0.66], [2.4, 0.5], [2.4, 0]], 11), 1], ['T', lathe([[-5.1, 0], [-5.1, 0.6], [-4.7, 0.82], [-1.9, 0.8], [-1.9, 0]], 11), 1], ['S', lathe([[-5.7, 0], [-5.7, 0.36], [-5.1, 0.42], [-5.1, 0]], 10), 1], ['T', block(-3.9, 1.6, 0.62, 0.86, 0.7), 1], ['T', rod([-4.6, -0.95, 0], [1.2, -0.95, 0], 0.27, 8), 1]);
    L.push(['T', barrel(2.3, 11.6, 0.52, 0.31, 11), 1]); return L; } },
  /** the 5-inch/51 and the 3-inch/50 stood on open pedestals of the same family: the 4-inch's mount at their size (INFERRED), the barrels to length */
  g551: { y: 4.9, up: 0.04, gun: [4.4, 17, 0.35], parts: () => kin(1.12, [2.5, 17, 0.6, 0.36, 12]) },
  g350: { y: 4.4, up: 0.3, gun: [3.4, 11.4, 0.25], parts: () => kin(0.82, [1.8, 11.4, 0.44, 0.25, 11], 1) },
  /** the eight-barrelled 2-pounder of the British cruisers; the ONI sheet shows only where it stood: its shape is INFERRED */
  pom: { y: 5, up: 0.35, parts: () => { const L = [['U', drum(0, 0, 1.2, 4, 3.8, 0, 18)], ['T', block(-2.6, 1.6, 1.2, 3.4, 5.2)]]; for (const z of [-3, 3]) L.push(['T', plate([[-2, 1.2], [1.8, 1.2], [1, 6], [-1, 6]], 0.35, z)], ['T', block(-2.2, 0.6, -1.4, 1.6, 1.1, z * 0.62), 1]); for (const z of [-2.4, -0.9, 0.9, 2.4]) for (const y of [-0.8, 0.8]) L.push(['S', lathe([[0.4, 0.24], [4.6, 0.2], [4.7, 0.34], [5.6, 0.34], [5.6, 0]], 6).translate(0, f(y), f(z)), 1]); return L; } },
  /** the 5-inch/51 in the round front of a casemate of radius 7: three square ports, the gun in the middle one */
  c551: { y: 3.8, up: 0.03, gun: [8.4, 17, 0.35], parts: () => [...[-0.48, 0, 0.48].flatMap(a => [[3.9, 2.4, 6, 'U', 0.02], [3.2, 2.7, 5.7, 'K', 0.07]].map(([w, y0, y1, m, d]) => [m, new THREE.BoxGeometry(f(0.2), f(y1 - y0), f(w)).translate(f(6.78 + d * 2), f((y0 + y1) / 2), 0).rotateY(-a)])), ['D', lathe([[5.6, 0], [5.6, 1.15], [7, 1.1], [8.1, 0.62], [8.1, 0]], 10), 1], ['S', barrel(7.6, 17, 0.52, 0.36, 12), 1]] },
  /** the Omahas' 6-inch/53 in its turning drum with a shallow cone on top (Marblehead's plan; NH 93507) */
  c653: { y: 4.2, up: 0.03, gun: [8, 20.5, 0.4], parts: () => [['U', drum(0, 0, 7.4, 5.8, 5.8, 0, 22)], ['U', drum(0, 7.4, 8.4, 5.9, 1.2, 0, 22)], ['K', block(5.3, 5.78, 2.4, 6.2, 2.9)], ['U', block(5.4, 5.9, 1.9, 2.4, 3.6)], ['U', block(5.4, 5.9, 6.2, 6.7, 3.6)], ['T', lathe([[5, 0], [5, 1.2], [6.2, 1.15], [7.6, 0.8], [7.6, 0]], 11), 1], ['S', barrel(7, 20.5, 0.66, 0.42, 13), 1]] },
  /** the 3-inch/23 against aircraft on its tall pedestal */
  g323: { y: 5.2, up: 0.1, gun: [2.2, 4.5, 0.2], parts: () => { const L = [['T', lathe([[0, 0], [0, 1.35], [0.5, 1.2], [2.6, 0.6], [3.3, 0.62], [3.3, 0]], 14).rotateZ(PI / 2)]]; for (const z of [-0.6, 0.6]) L.push(['T', plate([[-0.5, 3.1], [0.5, 3.1], [0.4, 5.4], [-0.4, 5.4]], 0.22, z)], ['S', wheel(-0.2, 3.9, z * 1.9, 0.4)]);
    L.push(['T', lathe([[-3.2, 0], [-3.2, 0.4], [0.6, 0.4], [0.7, 0.3], [0.7, 0]], 10), 1], ['T', block(-2, 1.6, -0.75, -0.35, 0.5), 1], ['T', barrel(0.6, 4.5, 0.3, 0.2, 10), 1]); return L; } },
  /** the 20 mm Oerlikon: one gun on a tapering pedestal, the drum on top, a split shield before the gunner */
  m20: { y: 4.6, up: 0.35, parts: () => { const L = [['T', lathe([[0, 0], [0, 1.1], [0.25, 0.9], [2.6, 0.42], [3.8, 0.4], [3.8, 0]], 10).rotateZ(PI / 2)], ['T', block(-0.4, 0.5, 3.7, 4.6, 0.5)]]; for (const z of [-1.15, 1.15]) L.push(['T', plate([[1, -1.6], [1.1, -1.6], [1.1, 1.3], [1, 1.3]], 1.7, z), 1]);
    L.push(['S', block(-2.4, 1.4, -0.2, 0.2, 0.36), 1], ['K', new THREE.CylinderGeometry(f(0.42), f(0.42), f(0.5), 10).rotateX(PI / 2).translate(f(0.2), f(0.6), 0), 1], ['S', lathe([[1.3, 0], [1.3, 0.13], [5, 0.075], [5.1, 0.12], [5.5, 0.12], [5.5, 0]], 6), 1], ['T', rod([-2.3, -0.1, -0.5], [-2.3, -0.1, 0.5], 0.09, 4), 1]); return L; } },
  /** the water-cooled 0.50-inch on its pedestal: a fat jacket nearly to the muzzle */
  m50: { y: 4.3, up: 0.3, parts: () => [['T', lathe([[0, 0], [0, 0.9], [0.2, 0.7], [1.2, 0.36], [3.9, 0.3], [3.9, 0]], 9).rotateZ(PI / 2)], ['S', block(-2.2, 0.3, -0.3, 0.25, 0.4), 1], ['S', lathe([[0.2, 0], [0.2, 0.22], [3.6, 0.22], [3.7, 0.08], [4.1, 0.08], [4.1, 0]], 8), 1], ['K', block(-0.7, 0.1, -0.35, 0.3, 0.6, 0.45), 1]] },
};
export const armOf = k => ARMS[k] || GUNS[k];
const FREE = { g525: [2.7, 8.95, 0.25], g538: [4.5, 12.75, 0.25] }; // where a barrel stands free of its mount, for tools/clip.cjs
/** the carriers' guns stand a dozen to a cruiser: wheels and barrels with every other facet, their platforms' stays left out */
const half = n => { const L = []; for (let i = 0; i < n; i += 2) L.push(i); return [...L, n]; };
const thin = g => { const q = g.parameters || {}, T = g.type === 'TorusGeometry'; if (!T && g.type !== 'LatheGeometry') return g; const A = half(T ? q.tubularSegments : q.segments), m = q.points?.length, B = T ? half(q.radialSegments) : [...Array(m).keys()], v = (i, j) => T ? j * (q.tubularSegments + 1) + i : i * m + j, I = []; for (let i = 1; i < A.length; i++) for (let j = 1; j < B.length; j++) { const a = v(A[i - 1], B[j - 1]), b = v(A[i], B[j - 1]), c = v(A[i - 1], B[j]), d = v(A[i], B[j]); I.push(...T ? [a, b, d, a, d, c] : [a, b, c, d, c, b]); } g.setIndex(I); return g; };
const lean = (k, L) => GUNS[k] ? L.filter(([p, g]) => !(p === 'U' && g.parameters?.radialSegments === 4)).map(([p, g, l]) => [p, thin(g), l]) : L;
/** put gun k on g, whose origin is the deck under it, x its bearing */
export function arm(g, k, MU, MT, MAT, put, up) { const o = armOf(k), M = { U: MU, T: MT, D: MAT.steel, S: MAT.steel, K: MAT.black, P: MAT.black }, b = new THREE.Group(), v = o.gun || FREE[k]; b.position.set(0, f(o.y), 0); b.rotation.z = up ?? o.up; if (v) b.userData.gun = v.map(f); g.add(b); for (const [p, geo, lift] of lean(k, o.parts())) put(lift ? b : g, geo, M[p]); }

/* ---------------- the houses of the 5-inch/38: flat plates, a face that leans back, the edges broken ---------------- */
// [x, bottom, top, half width, how much the edge is broken]; y the height of the guns, at: how far each is off the middle
const HOUSE = {
  one: { S: [[-8.95, 2.6, 9.6, 3.5, 1.5], [-8.5, 2, 10.7, 4, 1.4], [-4.8, 2, 11, 4.4, 1.2], [2.4, 2, 9.6, 4.8, 1], [3.7, 2, 6.9, 4.85, 0.6], [4.2, 2, 5.8, 4.8, 0.3]], y: 6.8, bl: 14.9, at: [0], ring: 4.3, foot: 2 },                       // Hammann, Gleaves: the closed single mount
  two: { S: [[-8.5, 1.7, 11.4, 7.2, 1.2], [-8.1, 1.6, 12, 7.6, 1], [-3.6, 1.6, 12, 7.7, 1], [3.7, 1.6, 10.5, 7.7, 0.9], [6.6, 1.6, 5.7, 7.7, 0.4], [6.8, 1.6, 5.2, 7.6, 0.3]], y: 8.4, bl: 16.3, at: [-3.5, 3.5], ring: 6.2, foot: 1.6 },              // San Juan: the twin
  low: { S: [[-8.6, 1.5, 8.2, 6.2, 1.6], [-7.6, 1, 9.2, 6.9, 1.4], [-3, 1, 9.6, 7.2, 1.2], [3, 1, 9, 7.2, 1.1], [6.2, 1, 6, 7, 0.8], [6.8, 1.2, 4.2, 6.8, 0.4]], y: 5.6, bl: 16.3, at: [-3, 3], ring: 6, foot: 1 },                                     // Phelps, by photographs: the low-angle twin
  half: { S: [[3.9, 2.6, 5.9, 4.4, 0.3], [3.6, 2.6, 6.5, 4.6, 0.5], [2, 2.6, 9.9, 4.6, 0.9], [-4.7, 2.6, 10.1, 4.6, 1.2], [-4.7, 2.9, 9.8, 4.3, 1.1], [1.8, 2.9, 9.6, 4.3, 0.9]], y: 5.8, open: true },                                                  // Conyngham: a shield with a roof, nothing behind
};
export function house38(g, t, n, MT, MAT, up, put) {
  if (t.us === 'top') { const G = new THREE.Group(); G.position.y = f(1.4); g.add(G); put(g, drum(0, 0, 1.6, 3.6, 3.6, 0, 20), MT); put(g, block(-8.9, 4, 1.9, 2.3, 9.2), MT); // Hammann's No. 4: flat sides and a front that leans back, no roof
    for (const z of [-4.6, 4.6]) put(g, plate([[-8.9, 2.2], [3.9, 2.2], [3.9, 6.4], [2.5, 9.6], [1.4, 8.4], [-8.9, 8.4]], 0.16, z), MT); for (const z of [-2.9, 2.9]) put(g, plate([[3.95, 2.2], [3.95, 6.4], [2.55, 9.6], [2.35, 9.6], [3.75, 6.4], [3.75, 2.2]], 3.4, z), MT); return arm(G, 'g538', MT, MT, MAT, put, up); }
  const h = HOUSE[t.us || (n === 2 ? 'two' : 'one')]; put(g, skin(h.S.map(([x, a, b, w, c]) => [[x, a, w], [x, b - c, w], [x, b - c * 0.3, w - c * 0.3], [x, b, w - c], [x, b, c - w], [x, b - c * 0.3, c * 0.3 - w], [x, b - c, -w], [x, a, -w]].map(p => p.map(f))), 0.45), MT);
  if (h.open) return arm(g, 'g538', MT, MT, MAT, put, up);
  put(g, drum(0, 0, h.foot + 0.1, h.ring, h.ring, 0, 22), MT); const W = h.S[2][3], T = h.S[2][2], y = h.y;
  for (const s of [-1, 1]) { put(g, block(-6.6, -4.3, h.foot + 0.6, h.foot + 5.8, 0.12, s * (W - 0.03)), MAT.seam); put(g, block(-6.4, -4.5, h.foot + 0.8, h.foot + 5.6, 0.2, s * (W - 0.03)), MT); put(g, block(0.9, 2.1, y - 0.1, y + 0.7, 0.5, s * (W + 0.1)), MT); put(g, block(2.08, 2.16, y + 0.05, y + 0.55, 0.36, s * (W + 0.1)), MAT.black); } // doors, the layers' sight ports
  put(g, drum(-3.6, T - 0.05, T + 0.35, 1, 0.9, -W * 0.45, 12), MT); put(g, block(-0.8, 0.4, T - 0.5, T + 0.5, 1.1, W * 0.5), MT);                                                                                                                              // the mount captain's hatch and hood
  for (const z of h.at) { const b = new THREE.Group(), q = h.S.slice(3), face = v => { for (let i = 1; i < q.length; i++) if (v >= q[i][2]) return q[i][0] + (q[i - 1][0] - q[i][0]) * (v - q[i][2]) / (q[i - 1][2] - q[i][2]); return q[q.length - 1][0]; }, x = face(y);
    const lo = y - 1.1, hi = min(y + 2.6, q[0][2] - 0.2), P = [[face(lo) + 0.06, lo], [face(hi) + 0.06, hi], [face(hi) - 0.4, hi], [face(lo) - 0.4, lo]]; put(g, plate(P, 1.5, z), MAT.dark); b.position.set(f(0.3), f(y), f(z)); b.rotation.z = up; b.userData.gun = [f(x + 1.4), f(h.bl), f(0.3)]; g.add(b);
    put(b, lathe([[x - 1.6, 0], [x - 1.6, 1], [x + 0.2, 0.95], [x + 0.9, 0.7], [x + 1, 0]], 12), MT); put(b, barrel(x + 0.6, h.bl - 0.3, 0.52, 0.33, 14), MAT.steel); }
}
