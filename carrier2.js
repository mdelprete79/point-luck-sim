// USS Enterprise (CV-6), early 1942, from her real dimensions. 1 unit = 10 m, bow toward +x, waterline y = 0, starboard +z.
// Hull 251 m overall / 25 m beam, flight deck 244 x 26 m standing 17 m above the sea, island and funnel to starboard.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { paintMat, MAT } from './ships.js';
// Built for the game's own closest view: parts that would be thinner than a pixel there are left out, every plain paint is merged
// into one coloured mesh, and all carriers share the same geometry (six draw calls a ship). FULL = every rail and crewman (shipyard).
let FULL = false, FINE = 1;
let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const V = (x, y, z) => new THREE.Vector3(x, y, z), clamp = (x, a, b) => Math.max(a, Math.min(b, x)), sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const std = (color, rough = 0.8, metal = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, envMapIntensity: 0.4, ...extra });

class Kit { // geometry gathered per material, merged at the end
  constructor() { this.m = new Map(); }
  put(mat, g, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    if (!FULL) { g.computeBoundingBox(); const d = g.boundingBox.getSize(V(0, 0, 0)).toArray().sort((a, b) => b - a); if (d[1] < 0.011 / FINE || d[0] < 0.05 / FINE) return this; }
    if (g.index) g = g.toNonIndexed(); else g = g.clone();
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    g.clearGroups(); g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z));
    if (!this.m.has(mat)) this.m.set(mat, []); this.m.get(mat).push(g); return this;
  }
  box(mat, x, y, z, w, h, d, ry = 0, rz = 0) { return this.put(mat, new THREE.BoxGeometry(w, h, d), x, y, z, 0, ry, rz); }
  cyl(mat, x, y, z, r1, r2, h, s = 12, open = false) { if (!FULL) s = Math.max(5, Math.round(s * 0.55)); return this.put(mat, new THREE.CylinderGeometry(r1, r2, h, s, 1, open), x, y, z); }
  rod(mat, a, b, r = 0.012, s = 5) { if (!FULL) { if (r < 0.0045 / FINE) return this; r = Math.max(r, 0.008); s = r > 0.02 ? 5 : 3; } const d = b.clone().sub(a), g = new THREE.CylinderGeometry(r, r, d.length(), s, 1, true); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.clone().normalize())); const c = a.clone().add(b).multiplyScalar(0.5); return this.put(mat, g, c.x, c.y, c.z); }
  extrude(mat, pts, y0, y1, bevel = 0) { const sh = new THREE.Shape(pts.map(p => new THREE.Vector2(p[0], -p[1]))); const g = new THREE.ExtrudeGeometry(sh, { depth: y1 - y0 - 2 * bevel, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 8 }); g.rotateX(-Math.PI / 2); return this.put(mat, g, 0, y0 + bevel, 0); }
  add(kit, x, y, z, ry = 0, s = 1) { for (const [mat, gs] of kit.m) for (const g of gs) { const c = g.clone(); c.applyMatrix4(new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)), V(s, s, s))); if (!this.m.has(mat)) this.m.set(mat, []); this.m.get(mat).push(c); } return this; }
  group() { const out = new THREE.Group(); for (const [mat, gs] of this.m) { const o = new THREE.Mesh(mergeGeometries(gs), mat); o.castShadow = o.receiveShadow = true; out.add(o); } return out; }
}
// rows of points joined into a smooth skin (rows[i][j] = Vector3); closed joins the last column to the first
function skin(rows, closed = false, flip = false) {
  const n = rows[0].length, pos = [], uv = [], idx = [];
  rows.forEach((r, i) => r.forEach((p, j) => { pos.push(p.x, p.y, p.z); uv.push(i / (rows.length - 1), j / (n - 1)); }));
  for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < (closed ? n : n - 1); j++) { const a = i * n + j, b = i * n + (j + 1) % n, c = a + n, d = b + n; flip ? idx.push(a, b, c, b, d, c) : idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
const stadium = (x0, x1, z, w, n = 8) => { const r = w / 2, p = []; for (let i = 0; i <= n; i++) { const a = -Math.PI / 2 + Math.PI * i / n; p.push([x1 - r + Math.cos(a) * r, z + Math.sin(a) * r]); } for (let i = 0; i <= n; i++) { const a = Math.PI / 2 + Math.PI * i / n; p.push([x0 + r + Math.cos(a) * r, z + Math.sin(a) * r]); } return p; };
const rounded = (x0, x1, z0, z1, r = 0.06) => { const p = []; for (const [cx, cz, a0] of [[x1 - r, z0 + r, -90], [x1 - r, z1 - r, 0], [x0 + r, z1 - r, 90], [x0 + r, z0 + r, 180]]) for (let i = 0; i <= 3; i++) { const a = (a0 + i * 30) * Math.PI / 180; p.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]); } return p; };

/* ---------- textures ---------- */
function tex(w, h, draw, srgb = true) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }
const DX0 = -12.42, DX1 = 11.98, DW = 1.31, DY = 1.68; // flight deck: ends, half width, height
function deckMaps() {
  const W = FULL ? 4096 : 2048, H = FULL ? 512 : 256, px = x => (x - DX0) / (DX1 - DX0) * W, pz = z => (z + DW) / (2 * DW) * H, sx = W / (DX1 - DX0), sz = H / (2 * DW);
  const draw = bump => (c) => {
    c.fillStyle = bump ? '#b0b0b0' : '#46566a'; c.fillRect(0, 0, W, H);
    for (let x = 0; x < W; x += 3) for (let y = -rnd() * 160; y < H;) { const l = 90 + rnd() * 150, v = rnd(); c.fillStyle = bump ? `rgba(${v * 60 + 120 | 0},${v * 60 + 120 | 0},${v * 60 + 120 | 0},.6)` : `rgba(${58 + v * 20 | 0},${72 + v * 21 | 0},${90 + v * 22 | 0},.8)`; c.fillRect(x, y, 2.4, l); y += l + 1; }
    c.fillStyle = bump ? '#606060' : 'rgba(24,31,41,.75)'; for (let x = 0; x < W; x += sx * 0.122) c.fillRect(x, 0, 1.6, H);         // steel tie-down strips across the planks
    if (!bump) {
      for (let i = 0; i < 70; i++) { const x = rnd() * W, y = H * (0.18 + rnd() * 0.64), r = 30 + rnd() * 160, g = c.createRadialGradient(x, y, 0, x, y, r); const pale = rnd() < 0.5; g.addColorStop(0, pale ? 'rgba(150,162,172,.14)' : 'rgba(18,22,28,.18)'); g.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = g; c.fillRect(x - r, y - r, 2 * r, 2 * r); }
      for (let i = 0; i < 130; i++) { const x = px(-11.5 + rnd() * 9), y = H * (0.5 + (rnd() - 0.5) * 0.42), l = 60 + rnd() * 300; c.fillStyle = `rgba(14,16,20,${0.05 + rnd() * 0.13})`; c.fillRect(x, y, l, 2 + rnd() * 3); } // tyre rubber on the landing area
    }
    for (const [ex, ew] of [[7.75, 1.46], [0.55, 1.46], [-7.05, 1.46]]) { c.strokeStyle = bump ? '#303030' : 'rgba(12,16,22,.95)'; c.lineWidth = 4; c.strokeRect(px(ex - ew / 2), pz(-0.72), ew * sx, 1.34 * sz); if (!bump) { c.strokeStyle = 'rgba(190,200,208,.35)'; c.lineWidth = 1.5; c.strokeRect(px(ex - ew / 2) + 4, pz(-0.72) + 4, ew * sx - 8, 1.34 * sz - 8); } }
    if (!bump) { c.fillStyle = 'rgba(214,220,224,.62)'; for (let x = px(-10.2); x < px(11.2); x += sx * 0.42) c.fillRect(x, H / 2 - 2.5, sx * 0.24, 5); // centre line, worn
      for (const z of [-1.17, 1.17]) { c.fillStyle = 'rgba(214,220,224,.28)'; c.fillRect(px(-11.6), pz(z) - 1, px(11.2) - px(-11.6), 2); }
      c.fillStyle = 'rgba(214,220,224,.75)'; for (let k = 0; k < 9; k++) c.fillRect(px(-12.2), pz(-1.1 + k * 0.26), sx * 0.34, 0.13 * sz); } // ramp stripes
  };
  return { map: tex(W, H, draw(false)), bumpMap: tex(W, H, draw(true), false) };
}
const starTex = () => tex(128, 128, (c) => { c.fillStyle = '#17294f'; c.beginPath(); c.arc(64, 64, 62, 0, 7); c.fill(); c.fillStyle = '#eceae2'; c.beginPath(); for (let i = 0; i < 10; i++) { const r = i % 2 ? 23 : 60, a = -Math.PI / 2 + i * Math.PI / 5; c.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r); } c.fill(); c.fillStyle = '#b3241d'; c.beginPath(); c.arc(64, 64, 17, 0, 7); c.fill(); });

/* ---------- aircraft, tail down on the deck: origin on the deck under the wing ---------- */
let AM = null;
function planeMats() { return AM ??= { roundel: std(0x17294f), starW: std(0xeceae2), top: std(0x33475c, 0.7), belly: std(0x767f86, 0.7), engine: std(0x1c1e20, 0.5, 0.4), cowl: std(0x2e4155, 0.45, 0.1), glass: std(0x6f8792, 0.12, 0.3, { envMapIntensity: 1.1 }), frame: std(0x2c3e50, 0.6), tyre: std(0x121212, 0.95), prop: std(0x26292b, 0.5, 0.3), star: new THREE.MeshStandardMaterial({ map: starTex(), roughness: 0.6, alphaTest: 0.5, polygonOffset: true, polygonOffsetFactor: -2 }), rudR: std(0xa9302a, 0.7), rudW: std(0xdedbd2, 0.7) }; }
function wingPanel(z0, z1, x0, c0, c1, sweep, y0, dih, t0, t1) { // from the root (z0) to the tip (z1); a real section, rounded tip
  const rows = [], n = FULL ? 9 : 3; for (let i = 0; i <= n; i++) { const f = FULL ? i / n : [0, 0.78, 0.94, 1][i], tip = f > 0.8 ? Math.sqrt(Math.max(0.03, 1 - ((f - 0.8) / 0.2) ** 2)) : 1; const z = z0 + (z1 - z0) * f, c = (c0 + (c1 - c0) * f) * (0.35 + 0.65 * tip), xm = x0 - sweep * f, t = (t0 + (t1 - t0) * f) * tip, y = y0 + dih * Math.abs(z - z0); const r = [];
    for (const [u, v] of FULL ? [[0.5, 0], [0.42, 0.62], [0.2, 1], [-0.1, 0.8], [-0.5, 0.06], [-0.5, -0.06], [-0.1, -0.35], [0.2, -0.5], [0.42, -0.36]] : [[0.5, 0], [0.2, 1], [-0.5, 0], [0.1, -0.5]]) r.push(V(xm + u * c, y + v * t, z)); rows.push(r); }
  return skin(rows, true, z1 > z0);
}
// the national insignia: painted on a disc, or (in the game's version, which carries no textures) cut out as a blue disc and white star
const star5 = r => { const a = []; for (let i = 0; i < 10; i++) { const q = i % 2 ? r * 0.42 : r, t = Math.PI / 2 + i * Math.PI / 5; a.push(new THREE.Vector2(Math.cos(t) * q, Math.sin(t) * q)); } return new THREE.ShapeGeometry(new THREE.Shape(a)); };
function star(k, m, r, x, y, z, rx = 0, ry = 0, rz = 0) { if (FULL) return k.put(m.star, new THREE.CircleGeometry(r, 20), x, y, z, rx, ry, rz); if (r < 0.05) return; k.put(m.roundel, new THREE.CircleGeometry(r, 9), x, y, z, rx, ry, rz).put(m.starW, star5(r * 0.95).translate(0, 0, 0.003), x, y, z, rx, ry, rz); }
function aircraft(type) {
  const m = planeMats(), k = new Kit(), S = { SBD: { l: 1.0, sp: 0.635, r: 0.068, wy: -0.035, c0: 0.31, c1: 0.15, dih: 0.1 }, F4F: { l: 0.88, sp: 0.58, r: 0.083, wy: 0.012, c0: 0.25, c1: 0.17, dih: 0.03 }, TBD: { l: 1.07, sp: 0.4, r: 0.075, wy: -0.035, c0: 0.34, c1: 0.27, dih: 0.0 } }[type];
  const nose = S.l * 0.36, tail = -S.l * 0.6, secs = [[nose, S.r * 0.96], [nose - 0.03, S.r * 1.08], [nose - 0.13, S.r * 1.1], [nose - 0.2, S.r], [0, S.r * 0.98], [-0.16, S.r * 0.86], [-0.34, S.r * 0.55], [tail + 0.03, S.r * 0.22], [tail, S.r * 0.05]].filter((v, i) => FULL || ![1, 3, 6, 8].includes(i)), RN = FULL ? 9 : 4;
  const ring = ([x, r], i, up) => { const a = []; for (let j = 0; j <= RN; j++) { const t = Math.PI * j / RN * (up ? 1 : -1); a.push(V(x, Math.sin(t) * r * (up ? 1 : 1.05) + (x < -0.1 ? 0.012 * (x + 0.1) / (tail + 0.1) : 0), Math.cos(t) * r * 0.86)); } return a; };
  k.put(m.top, skin(secs.map((s, i) => ring(s, i, true)), false, true)).put(m.belly, skin(secs.map((s, i) => ring(s, i, false)), false, false));
  k.put(m.engine, new THREE.CircleGeometry(S.r * 0.9, 8), nose - 0.012, 0, 0, 0, Math.PI / 2);
  if (FULL) k.put(m.cowl, new THREE.TorusGeometry(S.r * 0.93, 0.012, 5, 16), nose, 0, 0, 0, Math.PI / 2);
  k.put(m.prop, new THREE.ConeGeometry(0.017, 0.05, 8), nose + 0.028, 0, 0, 0, 0, -Math.PI / 2);
  for (let i = 0; i < 3; i++) { const a = i * 2 * Math.PI / 3 + 0.4; k.put(m.prop, new THREE.BoxGeometry(0.007, 0.155, 0.022).translate(0, 0.08, 0), nose + 0.024, 0, 0, a); }
  for (const s of [-1, 1]) {
    k.put(m.top, wingPanel(0, s * S.sp, 0.07, S.c0, S.c1, 0.035, S.wy, S.dih, 0.026, 0.01));
    if (type === 'TBD') k.put(m.top, wingPanel(0, s * 0.33, 0.055, 0.27, 0.15, 0.03, 0, 0, 0.018, 0.008).rotateX(-s * Math.PI * 0.7), 0, S.wy + 0.045, s * 0.41); // outer wings folded back over the centre section
    k.put(m.top, wingPanel(0, s * S.sp * 0.36, tail + 0.075, 0.13, 0.07, 0.02, 0.022, 0, 0.01, 0.004));
    if (type !== 'TBD') { const z = s * S.sp * 0.66; star(k, m, 0.062, 0.062, S.wy + S.dih * S.sp * 0.66 + 0.026, z, -Math.PI / 2 - s * S.dih * 0.98); }
    star(k, m, 0.036, -0.2, 0.004, s * S.r * 0.72, 0, s > 0 ? 0 : Math.PI, 0);
    const gz = s * (type === 'F4F' ? 0.085 : 0.17), wh = -0.135; k.rod(m.frame, V(0.1, S.wy, gz), V(0.115, wh + 0.02, gz), 0.007).put(m.tyre, new THREE.CylinderGeometry(0.03, 0.03, 0.017, 12), 0.115, wh, gz, Math.PI / 2);
  }
  k.put(m.top, new THREE.ExtrudeGeometry(new THREE.Shape([[0.09, 0], [0.02, 0.12], [-0.035, 0.135], [-0.035, 0]].map(p => new THREE.Vector2(...p))), { depth: 0.01, bevelEnabled: false }), tail + 0.05, 0.02, -0.005);
  if (FULL || type === 'SBD' || type === 'TBD') for (let i = 0; i < 7; i += FULL ? 1 : 2) k.box((FULL ? i % 2 : i % 4) ? m.rudW : m.rudR, tail - 0.01, 0.03 + i * 0.018, 0, 0.05, FULL ? 0.018 : 0.036, 0.012); // red and white rudder stripes, January to May 1942
  const GN = FULL ? 6 : 3, cl = type === 'F4F' ? 0.13 : type === 'SBD' ? 0.27 : 0.4, cx = type === 'F4F' ? 0.0 : 0.05 - cl * 0.3; // greenhouse and its frames
  k.put(m.glass, skin([[0.5, 0.2], [0.36, 0.85], [0, 1], [-0.36, 0.9], [-0.5, 0.25]].map(([u, h]) => { const a = []; for (let j = 0; j <= GN; j++) { const t = Math.PI * j / GN; a.push(V(cx + u * cl, S.r * 0.72 + Math.sin(t) * 0.05 * h, Math.cos(t) * 0.036)); } return a; }), false, true));
  if (FULL) for (let i = 0; i <= 4; i++) { const x = cx + (0.36 - i * 0.18) * cl; k.put(m.frame, new THREE.TorusGeometry(0.041, 0.0028, 4, 10, Math.PI), x, S.r * 0.74, 0, 0, Math.PI / 2); }
  const out = new Kit(), q = new THREE.Matrix4().makeRotationZ(0.17).setPosition(0, 0.175, 0); for (const [mat, gs] of k.m) for (const g of gs) { g.applyMatrix4(q); (out.m.get(mat) || out.m.set(mat, []).get(mat)).push(g); } return out;
}

/* ---------- the ship ---------- */
function build() {
  const DN = FULL ? 110 : 40;
  const k = new Kit(), out = new THREE.Group();
  const H = paintMat(0x44566c, undefined, undefined, null, 'hull'), U = paintMat(0x4d5e72), T = paintMat(0x5a6b7e), D = paintMat(0x384552), blk = MAT.black, st = std(0x59636d, 0.55, 0.35), dark = std(0x0d1013, 0.95), win = std(0x0c1418, 0.15, 0.4, { envMapIntensity: 1 }), wood = std(0x7a6a50, 0.9), canvas = std(0x8d8a7c, 0.95), warm = new THREE.MeshStandardMaterial({ color: 0x12100d, emissive: 0xffb066, emissiveIntensity: 0.02, roughness: 1 });
  // hull: lofted sections, fine at the bow with flare above the water, full amidships, rounded cruiser stern
  const deckY = x => 0.84 + 0.2 * sm(6.5, 12.5, x) ** 1.4, lv = [{ y: () => -0.75, w: 0.74, a: -10.7, b: 11.2, pb: 1.25, ps: 1.5 }, { y: () => -0.3, w: 0.97, a: -11.5, b: 11.42, pb: 1.4, ps: 1.9 }, { y: () => 0, w: 1, a: -11.85, b: 11.6, pb: 1.5, ps: 2.1 }, { y: x => deckY(x) * 0.36, w: 1, a: -12.1, b: 11.85, pb: 1.68, ps: 2.3 }, { y: x => deckY(x) * 0.7, w: 1, a: -12.25, b: 12.2, pb: 2.05, ps: 2.5 }, { y: deckY, w: 1, a: -12.32, b: 12.55, pb: 2.6, ps: 2.7 }];
  const half = (l, x) => { const f = clamp((x - 0.5) / (l.b - 0.5), 0, 1), s = clamp((-5.5 - x) / (-5.5 - l.a), 0, 1); return 1.265 * l.w * (x > 0.5 ? 1 - f ** l.pb : Math.sqrt(Math.max(0, 1 - s ** l.ps))); };
  const N = FULL ? 90 : 34, rowsAt = sd => { const R = []; for (let i = 0; i <= N; i++) { const u = (1 - Math.cos(Math.PI * i / N)) / 2; R.push(lv.map(l => { const x = l.a + (l.b - l.a) * u; return V(x, l.y(x), sd * half(l, x)); })); } return R; };
  const SR = rowsAt(1), PR = rowsAt(-1); k.put(H, skin(SR, false, false)).put(H, skin(PR, false, true));
  k.put(D, skin(SR.map((r, i) => [r[5], PR[i][5]]), false, false)); // weather deck
  const hullZ = (x, y) => { const top = deckY(x), f = clamp(y / top, 0, 1), a = f < 0.36 ? [2, 3, f / 0.36] : f < 0.7 ? [3, 4, (f - 0.36) / 0.34] : [4, 5, (f - 0.7) / 0.3]; return half(lv[a[0]], x) * (1 - a[2]) + half(lv[a[1]], x) * a[2]; };
  const band = sd => { const R = []; for (let i = 0; i <= N; i++) { const u = (1 - Math.cos(Math.PI * i / N)) / 2, x = -11.93 + 23.6 * u; R.push([-0.08, 0.075].map(y => V(x, y, sd * (half(lv[2], clamp(x, -11.85, 11.6)) + 0.006)))); } return R; };
  k.put(blk, skin(band(1))).put(blk, skin(band(-1), false, true)); // boot topping
  for (const sd of [-1, 1]) {
    for (const [y, a, b, dx] of [[0.6, -10.6, 10.2, 0.235], [0.34, -9.6, 9.6, 0.235]]) for (let x = a; x < b; x += dx) if (rnd() > 0.12) { const z = hullZ(x, y); k.put(dark, new THREE.CircleGeometry(0.02, 8), x, y, sd * (z + 0.005), 0, (sd > 0 ? 0 : Math.PI) + (x > 5 ? sd * 0.12 : 0)); } // portholes
    k.rod(D, V(-10.8, 0.73, sd * (hullZ(-10.8, 0.73) + 0.006)), V(1, 0.73, sd * 1.272), 0.009, 4); // degaussing cable
    const az = hullZ(10.75, 0.72); k.box(blk, 10.75, 0.72, sd * (az + 0.01), 0.07, 0.24, 0.035).box(blk, 10.75, 0.6, sd * (az + 0.012), 0.22, 0.05, 0.04); // anchors
  }
  // forecastle gear
  for (const z of [-0.18, 0.18]) { k.cyl(st, 10.5, 1.07, z, 0.07, 0.09, 0.12, 12); for (let x = 10.6; x < 11.7; x += 0.055) k.box(blk, x, 1.075, z * (1 - (x - 10.6) * 0.35), 0.04, 0.02, 0.028); } for (const [x, z] of [[11.4, 0.2], [11.4, -0.2], [10, 0.42], [10, -0.42]]) k.cyl(st, x, deckY(x) + 0.05, z, 0.025, 0.025, 0.09, 8).cyl(st, x + 0.1, deckY(x) + 0.05, z, 0.025, 0.025, 0.09, 8);
  // hangar: open bays with roller shutters between the frames, a lit deck and spare aircraft inside
  k.box(D, -0.65, 0.86, 0, 19.9, 0.03, 2.3).box(warm, -0.65, 0.88, 0, 19.7, 0.012, 2.1).box(dark, -0.65, 1.15, 0, 19.7, 0.56, 0.05);
  const bw = 0.71; for (let i = 0; i < 28; i++) { const x = -10.55 + i * bw + bw / 2; for (const sd of [-1, 1]) { const z = sd * 1.17, open = [3, 4, 5, 9, 10, 11, 16, 17, 21, 22, 23].includes(i);
      k.box(U, x - bw / 2, 1.15, z, 0.075, 0.6, 0.09); if (!open) { k.box(T, x, 1.15, z - sd * 0.02, bw - 0.07, 0.58, 0.03); if (FULL) for (let q = 0; q < 6; q++) k.box(U, x, 0.92 + q * 0.09, z - sd * 0.002, bw - 0.08, 0.012, 0.012); } else k.box(U, x, 1.4, z, bw, 0.09, 0.06).box(T, x, 0.9, z, bw, 0.05, 0.03); } }
  k.box(U, 9.33, 1.15, 0, 0.07, 0.6, 2.34).box(U, -10.6, 1.15, 0, 0.07, 0.6, 2.3).box(U, -0.65, 1.49, 0, 20.2, 0.1, 2.44);
  for (const [x0, x1] of [[9.4, 11.4], [-12.05, -10.7]]) for (let x = x0; x <= x1 + 0.01; x += (x1 - x0) / 3) for (const sd of [-1, 1]) { const z = sd * Math.min(1.0, hullZ(x, 0.8) * 0.9), top = V(x, 1.6, sd * 0.98); k.rod(U, V(x, x > 0 ? deckY(x) : 0.84, z), top, 0.028, 6).rod(U, V(x, 1.5, -0.98), V(x, 1.5, 0.98), 0.02, 5); if (x < x1 - 0.1) k.rod(U, top, V(x + (x1 - x0) / 3, x > 0 ? deckY(x + 0.6) : 0.84, sd * Math.min(1, hullZ(x + 0.5, 0.8) * 0.9)), 0.014, 4); }
  // flight deck: tapered ends, round-downs, edge plating
  const dw = x => DW - 0.2 * sm(9.2, 11.9, x) - 0.07 * sm(-10.5, -12.4, x), dy = x => DY - 0.16 * sm(11.3, 12.05, x) ** 2 - 0.2 * sm(-11.5, -12.45, x) ** 2;
  { const R = [], E = [[], []]; for (let i = 0; i <= DN; i++) { const x = DX0 + (DX1 - DX0) * i / DN, w = dw(x), r = []; for (let j = 0; j <= 4; j++) r.push(V(x, dy(x), w * (1 - j / 2))); R.push(r); for (const [n, sd] of [[0, 1], [1, -1]]) E[n].push([V(x, dy(x), sd * w), V(x, dy(x) - 0.09, sd * w)]); }
    const g = skin(R), p = g.attributes.position, uv = g.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) - DX0) / (DX1 - DX0), 1 - (p.getZ(i) + DW) / (2 * DW));
    const dm = new THREE.MeshStandardMaterial({ ...deckMaps(), bumpScale: 0.6, roughness: 0.86, envMapIntensity: 0.3 }); const d = new THREE.Mesh(g, dm); d.receiveShadow = d.castShadow = true; dm.side = THREE.DoubleSide; out.add(d);
    k.put(U, skin(E[0], false, true)).put(U, skin(E[1])); k.put(U, new THREE.BoxGeometry(0.03, 0.1, 2.2), DX1, dy(DX1) - 0.05).put(U, new THREE.BoxGeometry(0.03, 0.1, 2.44), DX0, dy(DX0) - 0.05); }
  for (let i = 0; i < 9; i++) { const x = -11.0 + i * 0.52; k.rod(st, V(x, DY + 0.012, -1.2), V(x, DY + 0.012, 1.2), 0.0045, 4); for (const z of [-1.2, 1.2]) k.box(D, x, DY + 0.01, z, 0.09, 0.022, 0.07); } // arresting wires
  for (const x of [-5.7, -4.9]) { k.rod(st, V(x, DY + 0.09, -1.15), V(x, DY + 0.09, 1.0), 0.004, 4); for (const z of [-1.15, 1.0]) k.rod(st, V(x, DY, z), V(x, DY + 0.1, z), 0.01, 5); } // barriers, half raised
  // catwalks with rails and life rafts, light anti-aircraft guns, 5-inch guns on their sponsons
  const gun20 = (x, y, z, ry) => { const g = new Kit(); g.cyl(st, 0, 0.05, 0, 0.012, 0.022, 0.1, 6).box(D, 0, 0.115, 0, 0.09, 0.022, 0.022).rod(blk, V(0.03, 0.12, 0), V(0.2, 0.16, 0), 0.006, 5).put(T, new THREE.BoxGeometry(0.008, 0.08, 0.1), 0.045, 0.125, 0); k.add(g, x, y, z, ry); };
  const gun5 = (x, y, z, ry) => { const g = new Kit(); g.cyl(st, 0, 0.05, 0, 0.08, 0.1, 0.1, 14).box(U, 0, 0.16, 0.055, 0.16, 0.15, 0.025).box(U, 0, 0.16, -0.055, 0.16, 0.15, 0.025).box(D, -0.05, 0.2, 0, 0.17, 0.065, 0.075).rod(st, V(0, 0.21, 0), V(0.45, 0.31, 0), 0.0135, 8).rod(st, V(0, 0.19, 0), V(0.2, 0.235, 0), 0.022, 8); k.add(g, x, y, z, ry); };
  for (const sd of [-1, 1]) { const y = 1.5, zo = 1.5;
    for (const [a, b] of sd < 0 ? [[-7.6, 7.2]] : [[-7.6, -2.4], [3.5, 7.2]]) { k.box(U, (a + b) / 2, y, sd * 1.4, b - a, 0.02, 0.2); for (let x = a; x <= b + 0.01; x += 0.37) k.rod(U, V(x, y, sd * zo), V(x, y + 0.13, sd * zo), 0.005, 4).rod(U, V(x, y - 0.01, sd * zo), V(x, y - 0.2, sd * 1.22), 0.008, 4); for (const h of [0.065, 0.13]) k.rod(U, V(a, y + h, sd * zo), V(b, y + h, sd * zo), 0.0035, 4);
      for (let x = a + 0.7; x < b - 0.4; x += 1.05) { k.put(U, new THREE.CylinderGeometry(0.15, 0.15, 0.12, 12, 1, true, 0, Math.PI).rotateY(sd > 0 ? -Math.PI / 2 : Math.PI / 2), x, y + 0.05, sd * 1.5); k.put(U, new THREE.CylinderGeometry(0.15, 0.11, 0.02, 12), x, y - 0.01, sd * 1.5); gun20(x, y, sd * 1.5, -sd * (Math.PI / 2 - 0.35)); }
      for (let x = a + 1.2; x < b; x += 2.1) k.put(canvas, new THREE.CapsuleGeometry(0.035, 0.2, FULL ? 3 : 1, FULL ? 6 : 5), x, y - 0.1, sd * 1.53, 0, 0, Math.PI / 2); }
    for (const cx of [8.55, -9.0]) { const pts = [[cx - 0.75, 1.2], [cx + 0.75, 1.2], [cx + 0.68, 1.62], [cx + 0.45, 1.78], [cx - 0.45, 1.78], [cx - 0.68, 1.62]].map(p => [p[0], sd * p[1]]); if (sd < 0) pts.reverse(); k.extrude(U, pts, 1.36, 1.42);
      for (let i = 0; i < 5; i++) { const P = [[cx + 0.75, 1.2], [cx + 0.68, 1.62], [cx + 0.45, 1.78], [cx - 0.45, 1.78], [cx - 0.68, 1.62], [cx - 0.75, 1.2]], a = P[i], b = P[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]); k.box(U, (a[0] + b[0]) / 2, 1.475, sd * (a[1] + b[1]) / 2, l, 0.12, 0.014, -Math.atan2(sd * (b[1] - a[1]), b[0] - a[0])); }
      for (const dx of [-0.5, 0, 0.5]) k.rod(U, V(cx + dx, 1.37, sd * 1.7), V(cx + dx, 0.85, sd * hullZ(cx + dx, 0.8)), 0.022, 5);
      for (const dx of [-0.35, 0.35]) gun5(cx + dx, 1.42, sd * 1.52, -sd * 0.5); } }
  // island
  const Z = 1.27; k.extrude(U, rounded(-1.75, 3.05, 1.0, 1.62, 0.1), 1.5, 1.98).extrude(U, rounded(-1.35, 2.9, 1.03, 1.55, 0.09), 1.98, 2.24).extrude(T, rounded(1.35, 2.85, 1.0, 1.58, 0.12), 2.24, 2.5).extrude(T, rounded(1.45, 2.7, 1.03, 1.54, 0.12), 2.5, 2.74);
  const rail = (pts, y, h = 0.11) => { for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; k.rod(T, V(a[0], y + h, a[1]), V(b[0], y + h, b[1]), 0.004, 4).rod(T, V(a[0], y + h / 2, a[1]), V(b[0], y + h / 2, b[1]), 0.003, 4).rod(T, V(a[0], y, a[1]), V(a[0], y + h, a[1]), 0.004, 4); } };
  const plat = (x0, x1, z0, z1, y, solid) => { k.extrude(D, rounded(x0, x1, z0, z1, 0.1), y, y + 0.022); const p = rounded(x0, x1, z0, z1, 0.1); if (solid) for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l > 0.01) k.box(T, (a[0] + b[0]) / 2, y + 0.07, (a[1] + b[1]) / 2, l + 0.01, 0.11, 0.01, -Math.atan2(b[1] - a[1], b[0] - a[0])); } else rail(p, y); };
  plat(1.2, 3.15, 0.9, 1.72, 2.24, true); plat(1.3, 3.0, 0.92, 1.7, 2.5, true); plat(1.45, 2.75, 1.0, 1.56, 2.74, true); plat(-1.9, -0.9, 0.98, 1.62, 2.24, true);
  const windows = (x0, x1, z0, z1, y, h = 0.07) => { for (let x = x0 + 0.12; x < x1 - 0.06; x += 0.125) for (const [z, r] of [[z0 - 0.003, Math.PI], [z1 + 0.003, 0]]) k.put(win, new THREE.PlaneGeometry(0.085, h), x, y, z, 0, r); for (let z = z0 + 0.12; z < z1 - 0.05; z += 0.11) k.put(win, new THREE.PlaneGeometry(0.08, h), x1 + 0.003, y, z, 0, Math.PI / 2); };
  windows(1.6, 2.85, 1.0, 1.58, 2.42); windows(1.6, 2.7, 1.03, 1.54, 2.66, 0.06);
  for (let x = -1.4; x < 2.8; x += 0.3) for (const y of [1.86, 2.13]) k.put(dark, new THREE.CircleGeometry(0.018, 8), x, y, (y < 2 ? 1.0 : 1.03) - 0.004, 0, Math.PI).put(dark, new THREE.CircleGeometry(0.018, 8), x, y, (y < 2 ? 1.62 : 1.55) + 0.004);
  for (const x of [-0.9, 0.7, 2.2]) k.box(D, x, 1.8, 0.995, 0.085, 0.2, 0.012); // doors onto the deck
  // funnel: three uptakes in one casing, raked cap, steam pipes, soot
  k.extrude(U, stadium(-1.15, 1.12, Z + 0.02, 0.48, 10), 2.22, 3.2).extrude(MAT.soot, stadium(-1.2, 1.17, Z + 0.02, 0.53, 10), 3.12, 3.3, 0.012); for (const x of [-0.72, 0, 0.7]) k.extrude(dark, stadium(x - 0.29, x + 0.29, Z + 0.02, 0.36, 8), 3.29, 3.315).extrude(MAT.soot, stadium(x - 0.31, x + 0.31, Z + 0.02, 0.4, 8), 3.29, 3.306);
  for (const y of [2.55, 2.88]) k.extrude(T, stadium(-1.165, 1.135, Z + 0.02, 0.5, 10), y, y + 0.018); for (const [x, z] of [[-0.35, 1.03], [0.3, 1.03], [-0.35, 1.55], [0.3, 1.55]]) k.rod(st, V(x, 2.24, z), V(x, 3.34, z), 0.014, 6); for (let y = 2.3; y < 3.15; y += 0.06) k.box(st, 0.95, y, 1.045, 0.06, 0.006, 0.008);
  plat(-0.6, 0.5, 0.86, 1.05, 2.72, false);
  // gun directors, searchlights, 1.1-inch quads in tubs ahead of and behind the island
  const director = (x, y, z) => k.cyl(T, x, y + 0.07, z, 0.1, 0.12, 0.14, 14).box(U, x, y + 0.2, z, 0.24, 0.14, 0.24).put(U, new THREE.CylinderGeometry(0.02, 0.02, 0.5, 8), x, y + 0.23, z, Math.PI / 2).box(win, x + 0.122, y + 0.22, z, 0.004, 0.035, 0.13); director(2.35, 2.76, Z); director(-1.45, 2.27, Z);
  for (const z of [1.0, 1.55]) k.put(st, new THREE.CylinderGeometry(0.055, 0.055, 0.07, 14), 0.1, 2.83, z < 1.2 ? 0.93 : 1.6, 0, 0, Math.PI / 2).put(win, new THREE.CircleGeometry(0.05, 14), 0.137, 2.83, z < 1.2 ? 0.93 : 1.6, 0, Math.PI / 2);
  const quad = (x, y, z, ry) => { k.put(U, new THREE.CylinderGeometry(0.2, 0.2, 0.13, 18, 1, true), x, y + 0.065, z).cyl(D, x, y + 0.008, z, 0.2, 0.2, 0.016, 18); const g = new Kit(); g.cyl(st, 0, 0.05, 0, 0.05, 0.08, 0.09, 10).box(D, -0.02, 0.13, 0, 0.14, 0.07, 0.11); for (const a of [-0.036, -0.012, 0.012, 0.036]) g.rod(blk, V(0.04, 0.14, a), V(0.25, 0.21, a), 0.0055, 5); k.add(g, x, y, z, ry); }; k.put(U, new THREE.CylinderGeometry(0.2, 0.2, 0.13, 18, 1, true), 0, -50, 0);
  quad(3.35, 1.7, Z, 0.1); quad(2.98, 1.98, Z, 0.1); quad(-2.05, 1.7, Z, Math.PI); quad(-1.62, 1.98, Z + 0.02, Math.PI);
  // tripod mast, yards, CXAM radar, homing beacon, signal halyards and the colours
  const top = V(1.32, 4.15, Z); for (const [x, z] of [[1.42, Z], [0.98, Z - 0.17], [0.98, Z + 0.19]]) k.rod(T, V(x, 2.24, z), V(top.x, 3.75, Z), 0.024, 7); k.rod(T, V(top.x, 3.6, Z), V(top.x, 4.75, Z), 0.013, 6); plat(1.12, 1.62, Z - 0.18, Z + 0.18, 3.62, true); plat(1.2, 1.5, Z - 0.13, Z + 0.13, 3.95, false);
  for (const [y, w] of [[3.88, 0.62], [4.42, 0.38]]) k.rod(T, V(top.x, y, Z - w), V(top.x, y, Z + w), 0.009, 5); k.cyl(st, top.x, 4.78, Z, 0.04, 0.04, 0.05, 10);
  { const cx = 1.52, cy = 4.24, s = 0.27; for (let i = 0; i <= 6; i++) { const q = -s + i * s / 3; k.rod(st, V(cx, cy - s, Z + q), V(cx, cy + s, Z + q), 0.005, 4).rod(st, V(cx, cy + q, Z - s), V(cx, cy + q, Z + s), 0.005, 4); for (let j = 0; j <= 6; j += 2) k.rod(st, V(cx, cy + q, Z - s + j * s / 3), V(cx + 0.05, cy + q, Z - s + j * s / 3), 0.003, 3); } k.rod(T, V(top.x, 4.05, Z), V(cx, cy, Z), 0.018, 6); }
  for (const w of [-0.55, -0.4, -0.25, 0.3, 0.45, 0.58]) k.rod(D, V(top.x, 3.88, Z + w), V(1.5, 2.6, Z + w * 0.42), 0.0022, 3);
  k.rod(T, V(-1.0, 2.24, Z + 0.02), V(-1.05, 3.95, Z + 0.02), 0.014, 6).rod(T, V(-1.05, 3.6, Z - 0.3), V(-1.05, 3.6, Z + 0.34), 0.007, 4); k.rod(D, V(-1.05, 3.92, Z), V(top.x, 4.5, Z), 0.0022, 3);
  { const f = tex(190, 100, c => { for (let i = 0; i < 13; i++) { c.fillStyle = i % 2 ? '#e9e5da' : '#a9302a'; c.fillRect(0, i * 100 / 13, 190, 8); } c.fillStyle = '#22315a'; c.fillRect(0, 0, 76, 54); c.fillStyle = '#e9e5da'; for (let a = 0; a < 6; a++) for (let b = 0; b < 8; b++) c.fillRect(5 + b * 9, 5 + a * 8, 3, 3); }); const R = []; for (let i = 0; i <= 12; i++) { const u = i / 12; R.push([0, 1].map(v => V(-1.07 - u * 0.4, 3.86 - v * 0.22 - u * 0.03, Z + 0.02 + Math.sin(u * 7) * 0.035 * u))); } const g = skin(R), uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i)); const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: f, side: THREE.DoubleSide, roughness: 0.9 })); m.castShadow = true; out.add(m); }
  // aircraft crane behind the island, tractors, boats under the deck edge aft, radio masts along the port edge
  k.cyl(U, -2.75, 1.8, 1.3, 0.05, 0.07, 0.36, 10); const jib = V(-4.0, 2.55, 1.35); for (const [dy2, dz] of [[0, -0.03], [0, 0.03], [0.07, 0]]) k.rod(U, V(-2.75, 1.98 + dy2, 1.3 + dz), V(jib.x, jib.y + dy2 * 0.4, jib.z + dz * 0.4), 0.007, 4); for (let i = 0; i < 9; i++) { const f = i / 9, g2 = (i + 1) / 9, p = q => V(-2.75 - 1.25 * q, 1.98 + 0.57 * q, 1.3 + 0.05 * q); k.rod(U, p(f).add(V(0, 0, i % 2 ? 0.03 : -0.03)), p(g2).add(V(0, 0.06, 0)), 0.004, 3); } k.rod(D, jib, V(jib.x, 1.95, jib.z), 0.003, 3).rod(D, V(-2.4, 2.45, 1.3), jib, 0.003, 3).rod(U, V(-2.75, 1.98, 1.3), V(-2.4, 2.45, 1.3), 0.014, 5);
  for (const sd of [-1, 1]) for (const x of [-11.35, -10.75]) k.put(canvas, new THREE.SphereGeometry(1, FULL ? 12 : 7, FULL ? 8 : 4).scale(0.4, 0.085, 0.11), x, 0.98, sd * 0.86);
  for (const x of [6.9, 4.4, -3.2, -6.4]) { k.rod(st, V(x, 1.55, -1.42), V(x, 2.05, -2.05), 0.01, 4).rod(st, V(x + 0.05, 1.55, -1.42), V(x, 2.05, -2.05), 0.006, 4); } for (const [a, b] of [[6.9, 4.4], [-3.2, -6.4]]) k.rod(D, V(a, 2.05, -2.05), V(b, 2.05, -2.05), 0.002, 3);
  const yel = std(0xb08a2a, 0.7); for (const [x, z] of [[3.6, 0.92], [-3.4, 0.98]]) k.box(yel, x, DY + 0.055, z, 0.2, 0.06, 0.12).box(D, x - 0.05, DY + 0.1, z, 0.06, 0.05, 0.1);
  if (FULL) out.add(k.group()); else { const hull = new Map([[H, k.m.get(H)]]); k.m.delete(H); out.add(new THREE.Mesh(mergeGeometries(hull.get(H)), H), new THREE.Mesh(baked(k.m), FITTINGS)); }
  // air group spotted aft: torpedo planes folded at the stern, dive bombers, fighters ahead; a few in the open hangar bays
  const inst = (kit, list) => { if (!FULL) { const lo = list.filter(p => p[1] > 1.5), im = new THREE.InstancedMesh(baked(kit.m), PLANE, lo.length); lo.forEach(([x, y, z, ry], i) => im.setMatrixAt(i, new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z))); im.castShadow = true; out.add(im); return; } for (const [mat, gs] of kit.m) { const im = new THREE.InstancedMesh(mergeGeometries(gs), mat, list.length); list.forEach(([x, y, z, ry], i) => im.setMatrixAt(i, new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z))); im.castShadow = im.receiveShadow = true; out.add(im); } };
  const j = () => (rnd() - 0.5) * 0.07, tbd = [], sbd = [], f4f = []; for (let r = 0; r < 3; r++) for (const z of [-0.82, 0, 0.82]) tbd.push([-11.55 + r * 1.02, DY, z + j(), j()]); for (let r = 0; r < 6; r++) for (const z of r % 2 ? [-0.62, 0.62] : [-0.66, 0.6]) sbd.push([-8.35 + r * 0.98, DY, z + j(), (z < 0 ? -0.12 : 0.12) + j()]); for (let r = 0; r < 3; r++) for (const z of [-0.68, 0.42]) f4f.push([-2.35 + r * 1.0, DY, z * (r > 0 ? 0.88 : 1) - 0.05 + j(), j()]); f4f.push([8.6, DY, 0.05, 0]); for (const x of [-8.2, -3.9, -3.2, 1.1, 4.7, 5.4]) sbd.push([x, 0.88, rnd() < 0.5 ? -0.62 : 0.62, Math.PI / 2 * (rnd() < 0.5 ? 1 : -1)]);
  inst(aircraft('TBD'), tbd); inst(aircraft('SBD'), sbd); inst(aircraft('F4F'), f4f);
  // deck crew, for scale: 1.8 m tall, coloured jerseys
  if (FULL) { const N2 = 74, g = mergeGeometries([new THREE.CapsuleGeometry(0.017, 0.11, 2, 6).translate(0, 0.1, 0), new THREE.SphereGeometry(0.014, 6, 5).translate(0, 0.186, 0)]), im = new THREE.InstancedMesh(g, std(0xffffff, 0.9), N2), cols = [0x24364f, 0x2b3d55, 0x8a7434, 0x6e2f2a, 0x54422c, 0x9a978c, 0x3a5439, 0x4c5a68]; for (let i = 0; i < N2; i++) { const near = i < 44; const p = near ? [...tbd, ...sbd.slice(0, 12), ...f4f][i % 27] : null, x = near ? p[0] + (rnd() - 0.4) * 0.9 : -1 + rnd() * 12, z = near ? clamp(p[2] + (rnd() < 0.5 ? 0.33 : -0.33), -1.2, 0.95) : (rnd() < 0.7 ? -1.1 + rnd() * 0.25 : 0.7 + rnd() * 0.2); im.setMatrixAt(i, new THREE.Matrix4().makeRotationY(rnd() * 6).setPosition(x, dy(x), z)); im.setColorAt(i, new THREE.Color(cols[i % cols.length])); } im.castShadow = true; out.add(im); }
  out.userData.funnels = [[-0.72, 3.35, 1.29, 0.25], [0, 3.35, 1.29, 0.25], [0.7, 3.35, 1.29, 0.25]];
  return out;
}
// one geometry from many paints: each part's paint becomes its vertices' colour
function baked(m) {
  const L = []; for (const [mat, gs] of m) for (const g of gs) { const n = g.attributes.position.count, a = new Float32Array(n * 3), c = mat.map ? new THREE.Color(0xa0504a) : mat.color; for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3); const h = g.clone(); h.setAttribute('color', new THREE.BufferAttribute(a, 3)); L.push(h); }
  return mergeGeometries(L);
}
const FITTINGS = std(0xffffff, 0.72, 0, { vertexColors: true, side: THREE.DoubleSide, envMapIntensity: 0.6 }), PLANE = std(0xffffff, 0.65, 0, { vertexColors: true, side: THREE.DoubleSide, envMapIntensity: 0.6 });
let shared = null;
// a carrier at anchor in the game: geometry and paint shared by every ship of the class
export function enterprise({ full = false, lite = false } = {}) {
  FULL = full; FINE = lite ? 0.6 : 1; if (full) return build();
  shared ??= build(); const o = shared.clone(); o.userData.funnels = shared.userData.funnels; return o;
}
