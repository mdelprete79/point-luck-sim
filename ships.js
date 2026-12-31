// Ship and plane miniatures, ported from the battle demo. Units: 1 = 100 m, ships drawn 10x oversize.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
let renderer = { capabilities: { getMaxAnisotropy: () => 4 } };
export function initShips(r) { renderer = r; }
function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat); }
  return t;
}
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
// ---------- weathering: procedural paint wear in the ship's own coordinates (x stern->bow, y up, z beam) ----------
// kinds: hull (waterline band, rust runs), deck (faint planking, no cross lines), soot (funnel tops), plain (mottle only)
const WEATHER_GLSL = `varying vec3 vSP; varying vec3 vSN;
float wh1(float x) { return fract(sin(x * 127.1) * 43758.5453); }
float wh3(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
float wn3(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(wh3(i), wh3(i + vec3(1,0,0)), f.x), mix(wh3(i + vec3(0,1,0)), wh3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(wh3(i + vec3(0,0,1)), wh3(i + vec3(1,0,1)), f.x), mix(wh3(i + vec3(0,1,1)), wh3(i + vec3(1,1,1)), f.x), f.y), f.z); }
`;
function weather(mat, kind = 'plain') {
  mat.onBeforeCompile = sh => {
    sh.vertexShader = 'varying vec3 vSP; varying vec3 vSN;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvSP = position; vSN = normal;');
    sh.fragmentShader = `#define SHIP_${kind.toUpperCase()}\n` + WEATHER_GLSL + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  {
    vec3 P = vSP, N = normalize(vSN);
    float mo = wn3(P * 3.0) * 0.6 + wn3(P * 11.0) * 0.4;
    diffuseColor.rgb *= 0.92 + mo * 0.14;                                   // weathered, uneven paint
    float side = 1.0 - smoothstep(0.55, 0.8, abs(N.y));
#ifdef SHIP_HULL
    float wl = (1.0 - smoothstep(0.03, 0.12, P.y)) * smoothstep(-0.32, -0.2, P.y);
    diffuseColor.rgb *= 1.0 - 0.3 * wl * side;                              // the dark band the sea leaves along the waterline
    float cx = P.x * 1.9 + (P.z > 0.0 ? 0.37 : 0.0), col = step(0.8, wh1(floor(cx) + (P.z > 0.0 ? 51.0 : 0.0)));
    float fx = fract(cx), thin = smoothstep(0.0, 0.05, fx) * (1.0 - smoothstep(0.08, 0.16, fx));
    float run = wn3(vec3(P.x * 30.0, P.y * 2.2, 0.0));
    float streak = col * thin * smoothstep(0.35, 0.8, run) * smoothstep(-0.12, 0.25, P.y) * side;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.27, 0.15, 0.09), streak * 0.4);   // rust running down from scuppers and hawse pipes
#endif
#ifdef SHIP_DECK
    float up = smoothstep(0.7, 0.9, N.y), k = P.z / 0.085, idx = floor(k), seg = floor((P.x + wh1(idx) * 7.0) / 1.3);
    float tone = (wh1(idx * 13.1 + seg * 7.7) - 0.5) * 0.09;              // each plank run a shade apart; no cross lines
    float fw = fwidth(k), e = abs(fract(k) - 0.5) * 2.0, seam = smoothstep(1.0 - fw * 1.5 - 0.05, 1.0, e) * (1.0 - smoothstep(0.25, 0.5, fw));
    diffuseColor.rgb *= 1.0 + up * (tone - seam * 0.07);
#endif
#ifdef SHIP_SOOT
    diffuseColor.rgb *= 0.75 + wn3(P * 18.0) * 0.25;
#endif
    float lum = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(lum) * 1.1, 0.1 * smoothstep(0.5, 0.9, N.y));   // sun-bleached on top
  }`);
  };
  mat.customProgramCacheKey = () => 'ship-weather-' + kind;
  return mat;
}
const M = (color, rough = 0.85, metal = 0.0, kind = 'plain') => weather(new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, envMapIntensity: 0.35 }), kind);
const MAT = {
  usHull: M(0x4b5866), usUpper: M(0x66717d), jpHull: M(0x4c514b), jpUpper: M(0x6c706a),
  dark: M(0x14171b, 0.85, 0), black: M(0x0b0b0c, 0.85, 0), steel: M(0x6f767c, 0.6, 0.2), deckGray: M(0x55524c, 0.85, 0, 'deck'), soot: M(0x2a2826, 0.95, 0, 'soot'),
  usPlane: M(0x5f7183, 0.55, 0.1), jpPlane: M(0xb9b9a6, 0.55, 0.1), white: M(0xe8e8e8, 0.5, 0), red: M(0xb3241d, 0.5, 0),
  engine: M(0x23272b, 0.5, 0.3), glass: M(0x9fb3c2, 0.2, 0.2)
};
const box = (x, y, z) => new THREE.BoxGeometry(x, y, z);
const cyl = (r1, r2, h, s = 10) => new THREE.CylinderGeometry(r1, r2, h, s);
function add(parent, geo, mat, x, y, z, ry = 0, rx = 0) {
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, 0); parent.add(m); return m;
}
function halfW(x, L, hb) {
  const t = Math.min(Math.max((x - L * 0.35) / (L * 0.65), 0), 1);
  let w = hb * (1 - t * t);
  const s = (x + L) / (L * 0.12); if (s < 1) w *= 0.82 + 0.18 * Math.sqrt(Math.max(s, 0));
  return w;
}
function hullGeo(L, hb, y0, y1) {
  const shape = new THREE.Shape(); const N = 48;
  for (let i = 0; i <= N; i++) { const x = -L + 2 * L * i / N; const z = halfW(x, L, hb); i ? shape.lineTo(x, z) : shape.moveTo(x, z); }
  for (let i = N; i >= 0; i--) { const x = -L + 2 * L * i / N; shape.lineTo(x, -halfW(x, L, hb)); }
  const g = new THREE.ExtrudeGeometry(shape, { depth: y1 - y0, bevelEnabled: false, curveSegments: 4 });
  g.rotateX(-Math.PI / 2); g.translate(0, y0, 0); return g;
}
// merge a built group into one mesh per material (keeps draw calls low)
function bake(group) {
  group.updateMatrixWorld(true);
  const byMat = new Map();
  group.traverse(o => {
    if (!o.isMesh) return;
    let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    g.applyMatrix4(o.matrixWorld);
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    g.clearGroups();
    if (!byMat.has(o.material)) byMat.set(o.material, []);
    byMat.get(o.material).push(g);
  });
  const out = new THREE.Group();
  for (const [m, gs] of byMat) { const mesh = new THREE.Mesh(mergeGeometries(gs), m); mesh.castShadow = mesh.receiveShadow = true; out.add(mesh); }
  return out;
}

// ---------- paint ----------
const PAINTS = {
  m21:  { hull: 0x323c4a, upper: 0x37424f },   // US Measure 21 style: navy blue all over
  m12:  { hull: 0x323c4a, upper: 0x37424f },   // older schemes drawn as navy blue too
  m11:  { hull: 0x323c4a, upper: 0x37424f },
  jp:   { hull: 0x63676a, upper: 0x6c7072 },   // IJN medium grey (varied a little per ship below)
};
const matCache = new Map();
function paintMat(hex, rough = 0.82, metal = 0.02, map = null, kind = 'plain') {
  const k = hex + '|' + rough + '|' + (map ? map.uuid : '') + '|' + kind;
  if (!matCache.has(k)) matCache.set(k, weather(new THREE.MeshStandardMaterial({ color: hex, roughness: rough, metalness: metal, envMapIntensity: 0.9, map }), kind));
  return matCache.get(k);
}
function shade(hex, f) { const c = new THREE.Color(hex); c.offsetHSL(0, 0, f); return c.getHex(); }
function usDeckTex() {      // US flight decks were stained dark blue-grey
  return canvasTex(2048, 256, (c, w, h) => {
    c.fillStyle = '#3c4757'; c.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 7) {
      for (let x = -rnd() * 300; x < w; x += 180 + rnd() * 220) { const v = 52 + rnd() * 16 | 0; c.fillStyle = `rgb(${v},${v + 9},${v + 24})`; c.fillRect(x, y, 300, 6); }
      c.fillStyle = 'rgba(15,20,28,.5)'; c.fillRect(0, y + 6, w, 1);
    }
    c.strokeStyle = 'rgba(200,205,210,.35)'; c.lineWidth = 3;
    for (const ex of [0.2, 0.52, 0.78]) c.strokeRect(ex * w, h * 0.3, h * 0.42, h * 0.4);
    c.fillStyle = 'rgba(205,210,214,.8)';
    for (let x = 30; x < w - 30; x += 70) c.fillRect(x, h / 2 - 3, 40, 6);
    c.fillRect(w - 50, 10, 6, h - 20);
  });
}
function jpDeckTex(mark, kana) {      // Japanese decks: yellow-tan wood, carrier-specific markings
  return canvasTex(2048, 256, (c, w, h) => {
    c.fillStyle = '#b39a6a'; c.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 7) {
      for (let x = -rnd() * 300; x < w; x += 180 + rnd() * 220) { const v = 160 + rnd() * 34 | 0; c.fillStyle = `rgb(${v},${v * 0.86 | 0},${v * 0.58 | 0})`; c.fillRect(x, y, 300, 6); }
      c.fillStyle = 'rgba(60,44,22,.45)'; c.fillRect(0, y + 6, w, 1);
    }
    for (let i = 0; i < 8; i++) { c.fillStyle = i % 2 ? '#f0ebe0' : '#b3241d'; c.fillRect(i * 9, 0, 9, h); }       // striped band at the stern
    c.strokeStyle = 'rgba(40,30,18,.6)'; c.lineWidth = 3;
    for (const ex of [0.22, 0.5, 0.74]) c.strokeRect(ex * w, h * 0.3, h * 0.42, h * 0.4);
    c.fillStyle = 'rgba(245,240,225,.85)'; c.fillRect(110, h / 2 - 3, w * 0.7, 6);
    const cx = w * 0.85, cy = h / 2;
    if (mark === 'hollow') { c.strokeStyle = '#f2ece0'; c.lineWidth = 14; c.beginPath(); c.arc(cx, cy, h * 0.3, 0, 7); c.stroke(); }
    else if (mark === 'hinomaru') { c.fillStyle = '#f2ece0'; c.beginPath(); c.arc(cx, cy, h * 0.36, 0, 7); c.fill(); c.fillStyle = '#b3241d'; c.beginPath(); c.arc(cx, cy, h * 0.27, 0, 7); c.fill(); }
    if (kana) { c.save(); c.translate(150, cy); c.rotate(Math.PI / 2); c.fillStyle = '#f2ece0'; c.font = `bold ${h * 0.6 | 0}px sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(kana, 0, 0); c.restore(); }
  });
}

function plane(parent, x, y, z, jp, s = 1, ry = 0) {
  const g = new THREE.Group(); const top = jp ? MAT.jpPlane : MAT.usPlane;
  add(g, cyl(0.055, 0.03, 0.85, 8).rotateZ(Math.PI / 2), top, 0, 0, 0);
  add(g, cyl(0.07, 0.07, 0.12, 10).rotateZ(Math.PI / 2), MAT.engine, 0.46, 0, 0);
  add(g, box(0.22, 0.018, 1.16), top, 0.1, -0.02, 0);
  add(g, box(0.1, 0.015, 0.38), top, -0.36, 0.01, 0);
  add(g, box(0.13, 0.13, 0.015), top, -0.38, 0.07, 0);
  add(g, box(0.16, 0.05, 0.08), MAT.glass, 0.05, 0.06, 0);
  for (const sd of [-1, 1]) add(g, cyl(0.04, 0.04, 0.004, 12), jp ? MAT.red : MAT.white, 0.1, -0.009, sd * 0.42);
  g.position.set(x, y, z); g.scale.setScalar(s); g.rotation.y = ry; parent.add(g); return g;
}

// ---------- ship builders ----------
function usCarrier(paint) {
  const s = new THREE.Group(); const L = 12.35, hb = 1.25;
  const pz = PAINTS[paint === 'm12mod' ? 'm12' : paint];
  const H = paintMat(pz.hull, undefined, undefined, null, 'hull'), U = paintMat(pz.upper), T = paintMat(0x8c949b);
  const deck = weather(new THREE.MeshStandardMaterial({ map: usDeckTex(), roughness: 0.85, envMapIntensity: 0.25 }));
  add(s, hullGeo(L, hb, -0.7, 0.45), H, 0, 0, 0);
  add(s, hullGeo(L * 0.985, hb * 0.99, 0.45, 0.62), U, 0, 0, 0);
  add(s, box(20.5, 0.78, 2.2), MAT.dark, -0.6, 1.0, 0);
  const postGeo = box(0.07, 0.78, 0.07);
  for (let x = -10.6; x <= 9.6; x += 0.62) for (const z of [-1.12, 1.12]) add(s, postGeo, U, x, 1.0, z);
  add(s, box(21, 0.14, 2.42), U, -0.6, 0.66, 0);
  add(s, box(23.6, 0.09, 2.62), U, -0.75, 1.44, 0);
  add(s, new THREE.PlaneGeometry(23.6, 2.62).rotateX(-Math.PI / 2), deck, -0.75, 1.487, 0);
  for (const z of [-0.9, 0, 0.9]) add(s, box(0.08, 0.8, 0.08), U, -12.2, 1.0, z);
  const iz = 1.18;
  add(s, box(2.7, 0.36, 0.46), U, 0.7, 1.67, iz);
  add(s, box(2.0, 0.3, 0.42), T, 0.95, 2.0, iz);
  add(s, box(1.15, 0.3, 0.5), T, 1.45, 2.3, iz);
  add(s, box(1.17, 0.07, 0.52), MAT.black, 1.45, 2.36, iz);
  add(s, box(1.2, 0.95, 0.38), T, -0.1, 2.25, iz + 0.02);
  add(s, box(1.1, 0.05, 0.3), MAT.black, -0.1, 2.74, iz + 0.02);
  add(s, cyl(0.03, 0.04, 1.2, 6), MAT.steel, 1.0, 3.0, iz);
  add(s, box(0.05, 0.03, 0.8), MAT.steel, 1.0, 3.35, iz);
  add(s, box(0.03, 0.28, 0.38), MAT.steel, 1.0, 3.72, iz);
  for (const [x, z] of [[8.2, 1.42], [8.2, -1.42], [-9.2, 1.42], [-9.2, -1.42]]) {
    add(s, box(1.5, 0.06, 0.42), U, x, 1.26, z);
    for (const dx of [-0.38, 0.38]) {
      add(s, cyl(0.1, 0.12, 0.1, 10), MAT.steel, x + dx, 1.34, z);
      add(s, cyl(0.018, 0.018, 0.45, 6).rotateZ(Math.PI / 2), MAT.steel, x + dx + 0.22, 1.38, z);
    }
  }
  for (let r = 0; r < 6; r++) for (const z of [-0.62, 0.62]) plane(s, -11.4 + r * 1.0, 1.58, z + (r % 2 ? 0.06 : -0.06), false);
  plane(s, 4.2, 1.58, 0, false); plane(s, 6.8, 1.58, -0.5, false);
  return bake(s);
}
function jpCarrier({ L, island, funnel, mark, kana }, tint) {
  const s = new THREE.Group(); const hb = 1.25 * L / 12.35;
  const H = paintMat(shade(PAINTS.jp.hull, tint), undefined, undefined, null, 'hull'), U = paintMat(shade(PAINTS.jp.upper, tint));
  const deck = weather(new THREE.MeshStandardMaterial({ map: jpDeckTex(mark, kana), roughness: 0.85, envMapIntensity: 0.25 }));
  add(s, hullGeo(L, hb, -0.7, 0.5), H, 0, 0, 0);
  add(s, hullGeo(L * 0.97, hb * 0.98, 0.5, 1.3), U, -0.2, 0, 0);
  for (let x = -L * 0.8; x < L * 0.75; x += 0.7) for (const z of [-1, 1]) add(s, box(0.22, 0.12, 0.02), MAT.dark, x, 0.95, z * halfW(x, L * 0.97, hb * 0.98) + z * 0.01);
  const dl = L * 1.9;
  add(s, box(dl, 0.09, 2.5 * hb / 1.25), U, -L * 0.08, 1.4, 0);
  add(s, new THREE.PlaneGeometry(dl, 2.5 * hb / 1.25).rotateX(-Math.PI / 2), deck, -L * 0.08, 1.447, 0);
  for (const z of [-0.8, 0.8]) add(s, box(0.08, 0.9, 0.08), U, -L * 0.08 - dl / 2 + 0.2, 0.95, z);
  const iz = island * (hb + 0.05);
  add(s, box(1.0, 0.5, 0.4), U, L * 0.25, 1.7, iz);
  add(s, box(0.7, 0.25, 0.44), U, L * 0.25, 2.05, iz);
  add(s, box(0.72, 0.06, 0.46), MAT.black, L * 0.25, 2.1, iz);
  add(s, cyl(0.03, 0.04, 0.9, 6), MAT.steel, L * 0.25 - 0.3, 2.5, iz);
  const z0 = hb + 0.35;
  if (funnel === 'akagi') {        // one big downturned funnel and a small upright one
    add(s, box(1.5, 0.5, 0.95), U, -0.5, 0.9, z0, 0, 0.55); add(s, box(1.4, 0.06, 0.72), MAT.black, -0.5, 0.68, z0 + 0.28, 0, 0.55);
    add(s, cyl(0.18, 0.2, 0.9, 10), U, -1.9, 1.75, hb + 0.15); add(s, cyl(0.182, 0.186, 0.18, 10), MAT.soot, -1.9, 2.1, hb + 0.15); add(s, cyl(0.16, 0.16, 0.03, 10), MAT.black, -1.9, 2.21, hb + 0.15);
  } else if (funnel === 'kaga') {  // long trunked funnel running aft along the starboard side
    add(s, box(L * 0.55, 0.36, 0.42), U, -L * 0.3, 0.9, hb + 0.22); add(s, box(0.08, 0.3, 0.36), MAT.black, -L * 0.575, 0.9, hb + 0.22);
  } else {                          // two small downturned stacks
    for (const x of [-0.1, -1.3]) { add(s, box(0.8, 0.36, 0.62), U, x, 0.92, z0 - 0.08, 0, 0.55); add(s, box(0.72, 0.05, 0.46), MAT.black, x, 0.76, z0 + 0.12, 0, 0.55); }
  }
  for (let r = 0; r < 5; r++) for (const z of [-0.6, 0.6]) plane(s, -L * 0.85 + r * 1.0, 1.55, z, true);
  return bake(s);
}
function warship(o, paint, tint = 0) {
  if (o.T) return battleship(o, paint, tint);
  const { L, hb, jp, tF = 2, tA = 1, pagoda = false, funnels = 2, big = false, small = false, tripod = false, seaplane = false, supX = 0.05, supL = 0.45, bridgeX = 0.18 } = o; const deck = paint === 'jp' ? (o.deck ?? 0x6e5640) : 0x3c4452;   // US decks Deck Blue, whatever the hull type
  const s = new THREE.Group();
  const pz = PAINTS[paint];
  const H = paintMat(shade(pz.hull, tint), undefined, undefined, null, 'hull'), U = paintMat(shade(pz.upper, tint)), D = paintMat(deck, 0.9, 0, null, 'deck');
  add(s, hullGeo(L, hb, -0.55, 0.5), H, 0, 0, 0);
  add(s, hullGeo(L * 0.99, hb * 0.98, 0.5, 0.56), D, 0, 0, 0);
  const sw = hb * 1.1;
  add(s, box(L * supL, 0.4, sw), U, L * supX, 0.75, 0);
  if (pagoda) {
    for (let i = 0; i < 7; i++) add(s, box(0.95 - i * 0.08, 0.3, sw * (0.9 - i * 0.07)), U, L * bridgeX, 1.1 + i * 0.3, 0);
    add(s, box(0.6, 0.08, sw * 0.6), MAT.black, L * bridgeX, 3.0, 0);
  } else {
    add(s, box(L * 0.12, 0.45, sw * 0.85), U, L * bridgeX, 1.15, 0);
    add(s, box(L * 0.125, 0.07, sw * 0.87), MAT.black, L * bridgeX, 1.28, 0);
    add(s, cyl(0.03, 0.04, tripod ? 2.2 : 1.4, 6), MAT.steel, L * (bridgeX - 0.06), tripod ? 2.3 : 1.9, 0);
    if (tripod) { add(s, cyl(0.03, 0.04, 1.8, 6), MAT.steel, -L * 0.12, 2.0, 0); add(s, box(0.4, 0.25, 0.4), U, -L * 0.12, 2.9, 0); add(s, box(0.45, 0.25, 0.45), U, L * (bridgeX - 0.06), 3.3, 0); }
  }
  const fr = big ? 0.32 : small ? 0.15 : 0.2;
  for (let i = 0; i < funnels; i++) { const x = L * (0.02 - i * (funnels > 2 ? 0.1 : 0.14)); add(s, cyl(fr, fr * 1.1, 0.8, 12), U, x, 1.3, 0); add(s, cyl(fr * 1.012, fr * 1.03, 0.16, 12), MAT.soot, x, 1.62, 0); add(s, cyl(fr * 0.85, fr * 0.85, 0.03, 12), MAT.black, x, 1.71, 0); }
  const tr = big ? 0.42 : small ? 0.2 : 0.3, bl = big ? 1.0 : small ? 0.45 : 0.65;
  const turret = (x, y, dir) => { add(s, box(tr * 2, tr * 0.9, tr * 1.7), MAT.steel, x, y, 0);
    for (const z of [-tr * 0.35, tr * 0.35]) add(s, cyl(0.03, 0.03, bl, 6).rotateZ(Math.PI / 2), MAT.steel, x + dir * (tr + bl / 2 - 0.1), y + 0.05, z); };
  const stepF = tF > 3 ? 0.12 : 0.16;
  for (let i = 0; i < tF; i++) turret(L * (0.64 - i * stepF), 0.75 + (tF > 3 ? (i % 2) * 0.25 : i * 0.25), 1);
  for (let i = 0; i < tA; i++) turret(-L * (0.58 - i * 0.16), 0.75 + i * 0.25, -1);
  if (seaplane) { add(s, box(L * 0.42, 0.06, sw * 0.95), D, -L * 0.62 + L * 0.21, 0.62, 0); plane(s, -L * 0.55, 0.75, 0.25, true, 0.9, Math.PI); plane(s, -L * 0.75, 0.75, -0.25, true, 0.9, Math.PI); }
  return bake(s);
}

// ---------- battleships: lofted hull with sheer, real turrets, class-specific superstructure ----------
// Built once per class (geometry cached) and painted per ship. x runs stern (-L) to bow (+L); units are 10 m of the real ship.
const smooth = (a, b, x) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
const UP = new THREE.Vector3(0, 1, 0);
const gCache = new Map();
const G = (k, f) => { if (!gCache.has(k)) gCache.set(k, f()); return gCache.get(k); };
const plankTex = canvasTex(512, 64, (c, w, h) => {      // faint deck planking, tinted by the deck colour
  c.fillStyle = '#d8d8d8'; c.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 8) {
    for (let x = -rnd() * 200; x < w; x += 90 + rnd() * 140) { const v = 196 + rnd() * 50 | 0; c.fillStyle = `rgb(${v},${v},${v})`; c.fillRect(x, y, 160, 7); }
    c.fillStyle = 'rgba(70,70,70,.35)'; c.fillRect(0, y + 7, w, 1);
  }
}, 1);
function bbForm(s, pb, ps, b0, a0) {            // plan-view half-width (0..1) at s = -1 stern .. +1 bow
  if (s > b0) { const t = (s - b0) / (1 - b0); return Math.max(0, 1 - Math.pow(t, pb)); }
  if (s < a0) { const t = (a0 - s) / (1 + a0); return Math.sqrt(Math.max(0, 1 - Math.pow(t, ps))); }
  return 1;
}
function bbHull(o) {
  const { L, hb, fb = 0.6, sF = 0.3, sA = 0.05, fc = null, fcH = 0.22, bow = 'straight', flare = 0, b0 = 0.28, a0 = -0.42, draft = 0.45 } = o;
  const deckY = x => { const s = x / L; let y = fb + sF * Math.pow(smooth(0.05, 1, s), 1.6) + sA * smooth(-0.6, -1, s); if (fc != null && s < fc) y -= fcH; return y; };
  const rake = bow === 'clipper' ? 0.95 : bow === 'spoon' ? 0.55 : 0.12;
  const lv = [
    { y: () => -draft, w: 0.72, xs: -L * 0.84, xb: L - rake * 1.5 - draft, pb: 1.15, ps: 1.2 },
    { y: () => 0, w: 1, xs: -L * 0.962, xb: L - rake, pb: 1.25, ps: 1.35 },
    { y: x => deckY(x) * 0.55, w: 1, xs: -L * 0.986, xb: L - rake * 0.4, pb: 1.3 + flare * 0.35, ps: 1.45 },
    { y: deckY, w: 1, xs: -L, xb: L, pb: 1.38 + flare * 0.7, ps: 1.55 },
  ];
  const S = []; const N = 60; for (let i = 0; i <= N; i++) S.push(-Math.cos(Math.PI * i / N));
  if (fc != null) S.push(fc - 0.003, fc + 0.003);
  S.sort((a, b) => a - b);
  const pts = lv.map(l => S.map(s => { const x = l.xs + (s + 1) / 2 * (l.xb - l.xs); return [x, l.y(s * L), hb * l.w * bbForm(s, l.pb, l.ps, b0, a0)]; }));
  const side = (P, flip) => {                  // quads between consecutive levels, both sides
    const pos = [];
    for (let k = 0; k < P.length - 1; k++) for (let i = 0; i < S.length - 1; i++) for (const sd of [1, -1]) {
      const a = P[k][i], b = P[k][i + 1], c = P[k + 1][i + 1], d = P[k + 1][i];
      const v = q => [q[0], q[1], sd * q[2]];
      const t = sd > 0 !== !!flip ? [a, b, c, a, c, d] : [a, c, b, a, d, c];
      for (const q of t) pos.push(...v(q));
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    return mergeVerts(g);
  };
  const strip = (row, up) => {
    const pos = [], uv = [];
    for (let i = 0; i < S.length - 1; i++) {
      const p0 = [row[i][0], row[i][1], row[i][2]], p1 = [row[i + 1][0], row[i + 1][1], row[i + 1][2]];
      const q0 = [p0[0], p0[1], -p0[2]], q1 = [p1[0], p1[1], -p1[2]];
      const t = up ? [p0, p1, q0, p1, q1, q0] : [p0, q0, p1, p1, q0, q1];
      for (const q of t) { pos.push(...q); uv.push(q[0] / 7, q[2] / 0.75); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.computeVertexNormals(); return g;
  };
  const sides = side(pts);
  const deck = strip(pts[3], true), bottom = strip(pts[0], false);
  const wl = lv[1];
  const band = side([-0.07, 0.07].map(y => S.map(s => [wl.xs + (s + 1) / 2 * (wl.xb - wl.xs) - 0.01, y, hb * bbForm(s, wl.pb, wl.ps, b0, a0) + 0.008])));
  const dl = lv[3];
  return { sides, deck, bottom, band, deckY, edge: x => hb * bbForm(x / L, dl.pb, dl.ps, b0, a0) };
}
function mergeVerts(g) {                         // index a triangle soup so the hull sides shade smoothly
  const p = g.attributes.position.array, map = new Map(), pos = [], idx = [];
  for (let i = 0; i < p.length; i += 3) {
    const k = `${p[i].toFixed(4)},${p[i + 1].toFixed(4)},${p[i + 2].toFixed(4)}`;
    let j = map.get(k); if (j === undefined) { j = pos.length / 3; map.set(k, j); pos.push(p[i], p[i + 1], p[i + 2]); } idx.push(j);
  }
  const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); o.setIndex(idx); o.computeVertexNormals(); return o;
}
function turretGeo(W, D, H, jp) {                 // side profile: sloped face, flat roof, squared rear; Japanese sides lean in
  return G(`tur${W}|${D}|${H}|${jp}`, () => {
    const sh = new THREE.Shape();
    sh.moveTo(-D / 2, 0); sh.lineTo(D / 2, 0); sh.lineTo(D / 2 - H * 0.45, H * 0.82); sh.lineTo(D / 2 - H * 0.8, H);
    sh.lineTo(-D / 2 + 0.06, H); sh.lineTo(-D / 2, H * 0.85); sh.lineTo(-D / 2, 0);
    const g = new THREE.ExtrudeGeometry(sh, { depth: W, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.025, bevelSegments: 1, curveSegments: 1 });
    g.translate(0, 0, -W / 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const y = p.getY(i); const f = 1 - (jp ? 0.16 : 0.07) * Math.max(0, y / H); p.setZ(i, p.getZ(i) * f); if (p.getX(i) < 0) p.setZ(i, p.getZ(i) * (jp ? 0.94 : 1)); }
    g.computeVertexNormals(); return g;
  });
}
function strut(parent, a, b, r, mat, seg = 5) {
  const A = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(A), len = d.length();
  const m = new THREE.Mesh(G(`cyl${r}|${len.toFixed(3)}|${seg}`, () => cyl(r, r, len, seg)), mat);
  m.position.copy(A).addScaledVector(d, 0.5); m.quaternion.setFromUnitVectors(UP, d.normalize()); parent.add(m); return m;
}
function bbBuild(o) {
  const R = { H: o.jp ? 'jpH' : 'usH', U: 'U', D: 'D', T: 'T' };
  const MH = new THREE.MeshBasicMaterial(), MU = new THREE.MeshBasicMaterial(), MD = new THREE.MeshBasicMaterial(), MT = new THREE.MeshBasicMaterial();
  const s = new THREE.Group(); const { L, hb, jp } = o;
  const hull = bbHull(o); const dY = hull.deckY, edge = hull.edge;
  add(s, hull.sides, MH, 0, 0, 0); add(s, hull.bottom, MH, 0, 0, 0); add(s, hull.deck, MD, 0, 0, 0); add(s, hull.band, MAT.black, 0, 0, 0);
  const X = xn => xn * L;
  const tw = o.tw;
  // main turrets: [xn, lift above the deck, facing (+1 bow / -1 stern), optional guns]
  const turret = (xn, lift, dir, n = tw.n, t = tw) => {
    const x = X(xn), y0 = dY(x);
    const g = new THREE.Group(); g.position.set(x, y0 + lift, 0); g.rotation.y = dir > 0 ? 0 : Math.PI; s.add(g);
    if (lift > 0.06) add(s, G(`bar${t.W}|${lift}`, () => cyl(t.W * 0.46, t.W * 0.5, lift + 0.04, 14)), MT, x, y0 + lift / 2, 0);
    add(g, turretGeo(t.W, t.D, t.H, jp), MT, 0, 0, 0);
    if (t.ears) add(g, G(`ear${t.W}`, () => box(0.16, 0.13, t.W * (jp ? 1.32 : 1.22))), MT, -t.D / 2 + 0.22, t.H * 0.62, 0);
    const sp = n === 3 ? t.W * 0.3 : t.W * 0.21;
    for (let k = 0; k < n; k++) {
      const z = n === 1 ? 0 : n === 3 ? (k - 1) * sp : (k ? sp : -sp);
      const b = new THREE.Group(); b.position.set(t.D / 2 - t.H * 0.55, t.H * 0.42, z); b.rotation.z = 0.035; g.add(b);
      add(b, G(`brl${t.bl}|${t.br}`, () => cyl(t.br * 0.72, t.br, t.bl, 7).rotateZ(-Math.PI / 2).translate(t.bl / 2, 0, 0)), MAT.steel, 0, 0, 0);
      add(b, G(`slv${t.br}`, () => cyl(t.br * 1.7, t.br * 1.9, 0.26, 7).rotateZ(-Math.PI / 2).translate(0.1, 0, 0)), MT, 0, 0, 0);
    }
    return g;
  };
  for (const t of o.T) turret(...t);
  // ---- parts ----
  const Y = xn => dY(X(xn));
  const block = (x, y, len, w, h, mat = MU, win = false) => { add(s, box(len, h, w), mat, x, y + h / 2, 0); if (win) add(s, box(len + 0.02, 0.06, w + 0.02), MAT.black, x, y + h * 0.72, 0); };
  const rodMat = MU;
  const top = (x, y, sz, levels = 2, round = false) => {     // fire-control top: stacked platforms with a dark band
    let yy = y;
    for (let i = 0; i < levels; i++) {
      const w = sz * (1 - i * 0.16), h = 0.26 + (i === 0 ? 0.1 : 0);
      if (round) add(s, G(`rtop${w.toFixed(2)}|${h}`, () => cyl(w / 2, w / 2 * 0.92, h, 10)), MU, x, yy + h / 2, 0); else add(s, box(w, h, w * 0.92), MU, x, yy + h / 2, 0);
      add(s, round ? G(`rwin${w.toFixed(2)}`, () => cyl(w / 2 + 0.01, w / 2 + 0.01, 0.05, 10)) : box(w + 0.02, 0.05, w * 0.92 + 0.02), MAT.black, x, yy + h * 0.65, 0);
      yy += h;
    }
    add(s, cyl(0.025, 0.03, 0.6, 5), MAT.steel, x, yy + 0.3, 0);
    return yy;
  };
  const P = {
    house(p) { const [x0, x1] = [X(p.from), X(p.to)]; const x = (x0 + x1) / 2, y = Math.min(dY(x0), dY(x1)) - 0.01; block(x, y, Math.abs(x0 - x1), p.w ?? hb * 1.45, p.h ?? 0.3); },
    block(p) { const x = X(p.x); block(x, p.y ?? (Y(p.x) + (p.dy ?? 0)), p.len, p.w, p.h, MU, p.win); },
    tripod(p) {
      const x = X(p.x), y0 = p.y ?? (Y(p.x) + (p.dy ?? 0)), yt = y0 + p.h, sp = p.spread ?? 0.75;
      const rr = p.r ?? 0.075;
      strut(s, [x, y0, 0], [x, yt + 0.05, 0], rr, rodMat, 6);
      for (const z of [-1, 1]) strut(s, [x - sp * (p.dir ?? 1), y0, z * sp * 0.75], [x, yt - 0.1, 0], rr * 0.73, rodMat, 5);
      if (p.top) top(x, yt, p.top, p.levels ?? 2, p.round);
      if (p.yard) add(s, box(0.06, 0.05, p.yard), MAT.steel, x, yt - 0.25, 0);
    },
    cage(p) {                                   // hyperboloid lattice of straight rods, as the real ones were built
      const x = X(p.x), y0 = p.y ?? (Y(p.x) + (p.dy ?? 0)), h = p.h, rB = p.rB ?? 0.48, rT = p.rT ?? 0.26, n = 9, tw = 1.25;
      for (const sg of [1, -1]) for (let j = 0; j < n; j++) {
        const a = j / n * Math.PI * 2;
        strut(s, [x + rB * Math.cos(a), y0, rB * Math.sin(a)], [x + rT * Math.cos(a + sg * tw), y0 + h, rT * Math.sin(a + sg * tw)], 0.022, rodMat, 3);
      }
      for (const f of [0.22, 0.45, 0.68, 0.9]) {
        const rx = rB * (1 - f) + rT * Math.cos(tw) * f, rz = rT * Math.sin(tw) * f, r = Math.hypot(rx, rz);
        add(s, G(`band${r.toFixed(3)}`, () => new THREE.CylinderGeometry(r, r, 0.035, 10, 1, true)), rodMat, x, y0 + h * f, 0);
      }
      if (p.top) top(x, y0 + h, p.top, p.levels ?? 2, true);
    },
    tower(p) {                                  // stacked bridge levels, narrowing upward, each with a window band
      const x = X(p.x); let y = p.y ?? (Y(p.x) + (p.dy ?? 0));
      for (const [len, w, h, dx = 0] of p.lv) { add(s, box(len, h, w), MU, x + dx, y + h / 2, 0); add(s, box(len + 0.02, 0.05, w + 0.02), MAT.black, x + dx, y + h * 0.7, 0); y += h; }
      if (p.dir) { add(s, box(0.45, 0.22, 0.42), MU, x + (p.dirX ?? 0), y + 0.11, 0); add(s, box(0.12, 0.08, p.dir), MU, x + (p.dirX ?? 0) - 0.1, y + 0.16, 0); y += 0.22; }
      if (p.pole) { add(s, cyl(0.03, 0.04, p.pole, 5), MAT.steel, x - 0.1, y + p.pole / 2, 0); add(s, box(0.05, 0.04, 0.7), MAT.steel, x - 0.1, y + p.pole * 0.7, 0); }
    },
    pagoda(p) {                                 // a tripod core wrapped in cantilevered platforms of uneven sizes
      const x = X(p.x), y0 = p.y ?? (Y(p.x) + (p.dy ?? 0)), h = p.h, lean = p.lean ?? 0, n = p.n ?? 9, w1 = p.w1 ?? 1.2, d1 = p.d1 ?? 0.9;
      let sd = p.seed ?? 3; const r = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
      const at = f => x + lean * f * h;
      for (const z of [-1, 1]) strut(s, [x - 0.4, y0, z * 0.36], [at(0.92) - 0.05, y0 + h * 0.92, z * 0.1], 0.06, MU, 5);
      strut(s, [x + 0.3, y0, 0], [at(0.92), y0 + h * 0.92, 0], 0.08, MU, 6);
      add(s, box(0.34, h * 0.86, 0.3), MU, at(0.45), y0 + h * 0.43, 0);       // enclosed trunk inside the legs
      const d0 = p.d0 ?? 1.1, w0 = p.w0 ?? 1.3;
      add(s, box(d0, 0.42, w0), MU, x, y0 + 0.21, 0); add(s, box(d0 + 0.02, 0.06, w0 + 0.02), MAT.black, x, y0 + 0.31, 0);
      const pat = p.pat ?? 'wnEwnwEnwE';
      for (let i = 0; i < n; i++) {
        const f = (i + 1) / (n + 1), y = y0 + 0.42 + f * (h - 0.95), c = pat[i % pat.length], xc = at(f) + (r() - 0.45) * 0.18;
        if (c === 'E') { const d = d1 * (0.75 + r() * 0.25) * (1 - f * 0.35), w = w1 * (0.8 + r() * 0.2) * (1 - f * 0.3);
          add(s, box(d, 0.24, w), MU, xc, y + 0.12, 0); add(s, box(d + 0.02, 0.05, w + 0.02), MAT.black, xc, y + 0.17, 0);
          if (i === 2) add(s, box(d * 0.5, 0.04, w * 1.55), MU, xc + 0.05, y + 0.02, 0);            // bridge wings
        } else { const wide = c === 'w', w = w1 * (wide ? 1.25 + r() * 0.35 : 0.55 + r() * 0.2) * (1 - f * 0.35), d = d1 * (wide ? 0.7 + r() * 0.3 : 0.9 + r() * 0.3) * (1 - f * 0.35);
          add(s, box(d, 0.05, w), MU, xc, y, 0); if (wide) for (const z of [-1, 1]) add(s, G('sl', () => cyl(0.07, 0.07, 0.12, 6)), MAT.dark, xc, y + 0.08, z * w * 0.4); }
      }
      const yt = y0 + h - 0.45;
      add(s, box(0.6, 0.3, 0.62), MU, at(1), yt + 0.15, 0); add(s, box(0.62, 0.05, 0.64), MAT.black, at(1), yt + 0.21, 0);
      add(s, box(0.13, 0.1, p.rf ?? 1.1), MU, at(1) - 0.05, yt + 0.35, 0);           // rangefinder arms
      add(s, box(0.34, 0.18, 0.34), MU, at(1) - 0.02, yt + 0.49, 0);
      add(s, cyl(0.025, 0.03, 0.6, 5), MAT.steel, at(1) - 0.15, yt + 0.85, 0);
    },
    funnel(p) {                                 // raked by shearing, so the cap stays level
      const x = X(p.x), y0 = p.y ?? (Y(p.x) + (p.dy ?? 0)), h = p.h, r = p.r, ov = p.oval ?? 1.15, k = Math.tan(p.rake ?? 0), fl = p.flare ?? 1.08;
      const fg = G(`fun${r}|${h}|${ov}|${fl}|${k}`, () => { const g = cyl(r, r * fl, h, 14).scale(ov, 1, 1).translate(0, h / 2, 0); const a = g.attributes.position; for (let i = 0; i < a.count; i++) a.setX(i, a.getX(i) - k * a.getY(i)); g.computeVertexNormals(); return g; });
      add(s, fg, MU, x, y0, 0);
      add(s, G(`soot${r}|${ov}|${fl}`, () => cyl(r * 1.015, r * 1.02, 0.22, 14).scale(ov, 1, 1)), MAT.soot, x - k * (h - 0.13), y0 + h - 0.13, 0);
      add(s, G(`cap${r}|${ov}`, () => cyl(r * 1.03, r * 1.03, 0.09, 14).scale(ov, 1, 1)), MAT.black, x - k * (h - 0.04), y0 + h - 0.04, 0);
    },
    crane(p) {                                  // boat cranes beside the funnel
      const x = X(p.x), y0 = p.y ?? (Y(p.x) + (p.dy ?? 0));
      for (const z of p.z ? [p.z] : [-hb * 0.62, hb * 0.62]) {
        strut(s, [x, y0, z], [x, y0 + p.h, z], 0.06, MU, 6);
        strut(s, [x, y0 + p.h * 0.55, z], [x + (p.reach ?? -1.2), y0 + p.h * 1.1, z * (p.z ? 1 : 0.6)], 0.035, MU, 4);
      }
    },
    boats(p) {
      const x0 = X(p.x), y = p.y ?? (Y(p.x) + (p.dy ?? 0));
      for (let i = 0; i < p.n; i++) for (const z of [-1, 1]) { const g = G('boat', () => cyl(0.1, 0.1, 0.65, 6).scale(1, 0.6, 1).rotateZ(Math.PI / 2)); add(s, g, MU, x0 - i * 0.8, y + 0.07, z * (p.z ?? 0.75)); add(s, G('boatTop', () => box(0.4, 0.03, 0.13)), MAT.white, x0 - i * 0.8, y + 0.13, z * (p.z ?? 0.75)); }
    },
    aa(p) {                                     // open single AA guns along the superstructure edge
      for (let i = 0; i < p.n; i++) for (const z of [-1, 1]) {
        const xn = p.from + (p.to - p.from) * (p.n > 1 ? i / (p.n - 1) : 0), x = X(xn), y = p.y ?? Y(xn) + (p.dy ?? 0.3);
        add(s, G('aaB', () => cyl(0.09, 0.11, 0.1, 8)), MT, x, y + 0.05, z * (p.z ?? edge(x) * 0.78));
        const b = new THREE.Group(); b.position.set(x, y + 0.12, z * (p.z ?? edge(x) * 0.78)); b.rotation.z = 0.7; s.add(b);
        add(b, G('aaG', () => cyl(0.018, 0.022, 0.38, 5).rotateZ(-Math.PI / 2).translate(0.15, 0, 0)), MAT.steel, 0, 0, 0);
      }
    },
    twin(p) {                                   // enclosed twin dual-purpose mounts (US 5"/38, Japanese 12.7 cm, Yamato's 6.1" triples)
      const t = p.t ?? { W: 0.42, D: 0.5, H: 0.24, bl: 0.6, br: 0.022, n: 2 };
      for (const [xn, lift, zf = 1, dir = 1] of p.at) for (const z of p.side === false ? [0] : [-1, 1]) {
        const x = X(xn), y = Y(xn) + lift, zz = p.side === false ? 0 : z * (p.z ?? edge(x) * zf);
        const g = new THREE.Group(); g.position.set(x, y, zz); g.rotation.y = (dir > 0 ? 0 : Math.PI) + (p.side === false ? 0 : -z * (p.splay ?? 0.35) * dir); s.add(g);
        add(g, turretGeo(t.W, t.D, t.H, jp), MT, 0, 0, 0);
        if (lift > 0.06 && p.side === false) add(s, G(`bar${t.W}|${lift}`, () => cyl(t.W * 0.46, t.W * 0.5, lift + 0.04, 14)), MT, x, y - lift / 2, 0);
        for (let k = 0; k < t.n; k++) {
          const b = new THREE.Group(); b.position.set(t.D / 2 - t.H * 0.5, t.H * 0.45, t.n === 1 ? 0 : t.n === 3 ? (k - 1) * t.W * 0.3 : (k ? 1 : -1) * t.W * 0.22); b.rotation.z = p.elev ?? 0.12; g.add(b);
          add(b, G(`brl${t.bl}|${t.br}`, () => cyl(t.br * 0.72, t.br, t.bl, 7).rotateZ(-Math.PI / 2).translate(t.bl / 2, 0, 0)), MAT.steel, 0, 0, 0);
        }
      }
    },
    casemates(p) {                              // guns in hull-side ports
      for (let i = 0; i < p.n; i++) for (const z of [-1, 1]) {
        const xn = p.from + (p.to - p.from) * i / (p.n - 1), x = X(xn), y = Y(xn) - (p.dy ?? 0.16), e = edge(x);
        add(s, G('cmP', () => box(0.26, 0.14, 0.06)), MAT.dark, x, y, z * (e - 0.015));
        add(s, G('cmG', () => cyl(0.02, 0.024, 0.55, 5).rotateX(Math.PI / 2)), MAT.steel, x + 0.05, y, z * (e + 0.24));
      }
    },
    catapult(p) {                               // lattice catapult with a floatplane on it
      const x = X(p.x), y = p.y ?? (Y(p.x) + (p.dy ?? 0)) + 0.05, z = p.z ?? 0, a = p.a ?? 0;
      const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = a; s.add(g);
      add(g, box(p.len ?? 2.0, 0.07, 0.14), MAT.steel, 0, 0.04, 0);
      if (p.plane !== false) plane(g, 0.1, 0.22, 0, jp, 0.95, 0);
      if (p.ped) add(s, cyl(0.12, 0.14, 0.1, 8), MAT.steel, x, y, z);
    },
    deck(p) { const x0 = X(p.from), x1 = X(p.to); const x = (x0 + x1) / 2; add(s, box(Math.abs(x1 - x0), 0.05, p.w ?? hb * 1.6), MD, x, (p.y ?? Y(p.from)) + 0.025, 0); },
    rail(p) { add(s, box(Math.abs(X(p.from) - X(p.to)), 0.06, 0.08), MU, (X(p.from) + X(p.to)) / 2, p.y + 0.03, p.z); },
    tubes(p) {                                  // torpedo tube mount: turntable, a bank of tubes, optional splinter shield
      for (const [xn, zf = 0, a = 0] of p.at) {
        const x = X(xn), y = p.y ?? (Y(xn) + (p.dy ?? 0)), n = p.n ?? 4, g = new THREE.Group(); g.position.set(x, y, zf * edge(x)); g.rotation.y = a; s.add(g);
        add(g, G('tubB', () => cyl(0.12, 0.13, 0.06, 10)), MT, 0, 0.03, 0);
        for (let k = 0; k < n; k++) add(g, G('tub', () => cyl(0.024, 0.024, 0.62, 7).rotateZ(Math.PI / 2)), MAT.steel, 0, 0.09, (k - (n - 1) / 2) * 0.058);
        if (p.shield) add(g, G(`tubS${n}`, () => box(0.34, 0.11, n * 0.058 + 0.06)), MT, 0.1, 0.1, 0);
      }
    },
    kingpost(p) {                               // a pair of cargo posts with a crosstree and booms lowered over the hatch
      const x = X(p.x), y0 = p.y ?? (Y(p.x) + (p.dy ?? 0)), h = p.h ?? 1.2, w = p.w ?? hb * 0.55, dir = p.dir ?? 1;
      for (const z of [-w, w]) { strut(s, [x, y0, z], [x, y0 + h, z], 0.045, MU, 6); strut(s, [x, y0 + h * 0.3, z], [x + dir * (p.reach ?? 1.4), y0 + h * 0.18, z * 0.45], 0.022, MAT.steel, 4); }
      add(s, box(0.08, 0.06, w * 2 + 0.1), MU, x, y0 + h * 0.86, 0);
      if (p.mast) strut(s, [x, y0 + h * 0.86, 0], [x, y0 + h + p.mast, 0], 0.03, MU, 5);
    },
    hatch(p) { for (const xn of p.at) { const x = X(xn); add(s, box(p.len ?? 0.7, 0.1, p.w ?? hb * 0.9), MU, x, Y(xn) + 0.05, 0); add(s, box((p.len ?? 0.7) - 0.06, 0.02, (p.w ?? hb * 0.9) - 0.06), MAT.dark, x, Y(xn) + 0.11, 0); } },
    catwalk(p) { const x0 = X(p.from), x1 = X(p.to), y = Y(0) + (p.dy ?? 0.35); add(s, box(Math.abs(x0 - x1), 0.04, 0.22), MU, (x0 + x1) / 2, y, 0);
      for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x += 1.1) add(s, G('cwP', () => cyl(0.02, 0.02, 1, 4)), MU, x, (Y(x / L) + y) / 2, 0);
      for (const z of [-0.18, 0.18]) add(s, box(Math.abs(x0 - x1), 0.05, 0.05), MAT.steel, (x0 + x1) / 2, Y(0) + 0.06, z); },
    mast(p) { const x = X(p.x), y0 = p.y ?? (Y(p.x) + (p.dy ?? 0)); add(s, G(`mast${p.h}`, () => cyl(0.025, 0.04, p.h, 5)), MU, x, y0 + p.h / 2, 0); if (p.yard) add(s, box(0.05, 0.04, p.yard), MAT.steel, x, y0 + p.h * 0.75, 0); },
    ct(p) { add(s, G(`ct${p.r}|${p.h}`, () => cyl(p.r, p.r, p.h, 12).scale(1.2, 1, 1)), MT, X(p.x), (p.y ?? (Y(p.x) + (p.dy ?? 0))) + p.h / 2, 0); add(s, G(`ctw${p.r}`, () => cyl(p.r + 0.01, p.r + 0.01, 0.05, 12).scale(1.2, 1, 1)), MAT.black, X(p.x), (p.y ?? (Y(p.x) + (p.dy ?? 0))) + p.h * 0.8, 0); },
  };
  for (const [k, p] of o.parts) P[k](p);
  s.updateMatrixWorld(true);
  const baked = bake(s);
  const roles = new Map([[MH, 'H'], [MU, 'U'], [MD, 'D'], [MT, 'T']]);
  return baked.children.map(m => ({ geo: m.geometry, role: roles.get(m.material) || m.material }));
}
const bbCache = new Map();
function battleship(o, paint, tint = 0) {
  if (!bbCache.has(o)) bbCache.set(o, bbBuild(o)); const parts = bbCache.get(o);
  const pz = PAINTS[paint];
  const mats = { H: paintMat(shade(pz.hull, tint), undefined, undefined, null, 'hull'), U: paintMat(shade(pz.upper, tint)), T: paintMat(shade(pz.upper, tint + (o.jp ? 0.03 : 0.035))),
    D: paintMat(o.deck ?? (o.jp ? 0x97876d : 0x3c4452), 0.9, 0, plankTex) };
  const out = new THREE.Group();
  for (const { geo, role } of parts) { const m = new THREE.Mesh(geo, typeof role === 'string' ? mats[role] : role); m.castShadow = m.receiveShadow = true; out.add(m); }
  return out;
}

// ---------- ship classes (what the engine can build) ----------
const CLASSES = {
  cvUS:        { type: 'CV', cls: 'Yorktown class', L: 12.35, hb: 1.25 },
  cvJP:        { type: 'CV', cls: 'fleet carrier' },
  caTreaty:    { type: 'CA', cls: 'heavy cruiser', L: 9.1, hb: 0.6, tF: 2, tA: 1, funnels: 2 },
  clAtlanta:   { type: 'CL', cls: 'Atlanta class (AA)', L: 8.3, hb: 0.5, tF: 3, tA: 3, funnels: 2, small: true },
  ddPorter:    { type: 'DD', cls: 'Porter class', L: 5.7, hb: 0.55, tF: 2, tA: 2, funnels: 2 },
  ddTwo:       { type: 'DD', cls: 'destroyer', L: 5.2, hb: 0.5, tF: 2, tA: 2, funnels: 2 },
  ddOne:       { type: 'DD', cls: 'destroyer', L: 5.3, hb: 0.52, tF: 2, tA: 2, funnels: 1 },
  caCounty:    { type: 'CA', cls: 'County class', L: 9.6, hb: 0.6, tF: 2, tA: 2, funnels: 3 },
  clBrooklyn:  { type: 'CL', cls: 'Brooklyn class', L: 9.4, hb: 0.6, tF: 3, tA: 2, funnels: 2 },
  clOmaha:     { type: 'CL', cls: 'Omaha class', L: 8.6, hb: 0.5, tF: 1, tA: 1, funnels: 4, small: true },
  clLeander:   { type: 'CL', cls: 'Leander class', L: 8.6, hb: 0.55, tF: 2, tA: 2, funnels: 1 },
  clNagara:    { type: 'CL', cls: 'Nagara class', L: 8.1, hb: 0.45, jp: true, tF: 2, tA: 2, funnels: 3, small: true, deck: 0x6b4f3a },
  ddKagero:    { type: 'DD', cls: 'Kagero class', L: 5.6, hb: 0.5, jp: true, tF: 1, tA: 2, funnels: 2, deck: 0x6b4f3a },
};

// ---------- 1942 battleships (L = half length, hb = half beam, both in units of 10 m; xn = position along the hull, bow +1, stern -1) ----------
const T14 = { n: 3, W: 1.12, D: 1.28, H: 0.36, bl: 1.6, br: 0.05, ears: true };        // US 14"/45 triple
const T16c = { n: 2, W: 1.08, D: 1.3, H: 0.38, bl: 1.8, br: 0.056, ears: true };       // Colorado 16"/45 twin
const T16f = { n: 3, W: 1.3, D: 1.6, H: 0.42, bl: 1.9, br: 0.056, ears: true };       // fast battleship 16" triple
const TJ14 = { n: 2, W: 0.98, D: 1.22, H: 0.36, bl: 1.6, br: 0.05, ears: true };       // IJN 14" twin
const TJ16 = { n: 2, W: 1.12, D: 1.36, H: 0.4, bl: 1.8, br: 0.056, ears: true };      // Nagato 16" twin
const TY18 = { n: 3, W: 1.62, D: 2.1, H: 0.48, bl: 2.15, br: 0.066, ears: true };       // Yamato 18.1" triple
const T5 = { n: 2, W: 0.42, D: 0.5, H: 0.24, bl: 0.6, br: 0.022 };                    // US 5"/38 twin
const TJ5 = { n: 2, W: 0.36, D: 0.4, H: 0.2, bl: 0.5, br: 0.02 };                      // IJN 12.7 cm twin
const TY6 = { n: 3, W: 0.75, D: 0.95, H: 0.3, bl: 0.95, br: 0.03 };                    // Yamato 15.5 cm triple
const usOld = (o, extra) => ({ type: 'BB', fb: 0.6, sF: 0.3, fc: -0.3, fcH: 0.25, bow: 'straight', ...o, parts: [
  ['house', { from: 0.31, to: -0.27, h: 0.32 }], ['ct', { x: 0.33, r: 0.3, h: 0.5 }],
  ['crane', { x: -0.1, y: 0.92, h: 1.0 }], ['boats', { x: -0.02, y: 0.92, n: 2, z: 0.82 }],
  ['aa', { from: 0.18, to: -0.2, n: 4, y: 0.92, z: o.hb * 0.62 }],
  ['catapult', { x: -0.42, y: 0.35 + 0.36 + 0.33 }], ['catapult', { x: -0.8, ped: true }], ...extra] });
const bbT4 = [[0.52, 0.04, 1], [0.385, 0.36, 1], [-0.42, 0.36, -1], [-0.565, 0.04, -1]];
const BB = {
  bbPenn: usOld({ cls: 'Pennsylvania', L: 9.27, hb: 1.62, tw: T14, T: bbT4 }, [
    ['block', { x: 0.25, y: 0.92, len: 1.5, w: 2.0, h: 0.3, win: true }], ['block', { x: 0.26, y: 1.22, len: 1.0, w: 1.7, h: 0.26, win: true }],
    ['tripod', { x: 0.22, y: 0.92, h: 2.7, top: 1.05, levels: 3, spread: 0.7 }], ['funnel', { x: 0.03, y: 0.92, h: 1.4, r: 0.42, oval: 1.3 }],
    ['tripod', { x: -0.2, y: 0.92, h: 2.1, top: 0.8, levels: 2, spread: 0.6, dir: -1 }], ['casemates', { from: 0.36, to: 0.12, n: 4 }]]),
  bbNewMexico: usOld({ cls: 'New Mexico class', L: 9.51, hb: 1.62, tw: T14, T: bbT4 }, [
    ['tower', { x: 0.245, y: 0.92, lv: [[1.6, 2.0, 0.32], [1.35, 1.75, 0.3], [1.1, 1.45, 0.3], [0.9, 1.15, 0.28], [0.7, 0.85, 0.26]], dir: 0.95, pole: 1.1 }],
    ['funnel', { x: 0.035, y: 0.92, h: 1.35, r: 0.42, oval: 1.3 }],
    ['tripod', { x: -0.19, y: 0.92, h: 1.9, top: 0.62, levels: 1, spread: 0.55, dir: -1 }]]),
  bbTennessee: usOld({ cls: 'Tennessee', L: 9.52, hb: 1.49, tw: T14, T: bbT4 }, [
    ['block', { x: 0.25, y: 0.92, len: 1.4, w: 1.9, h: 0.32, win: true }], ['block', { x: 0.255, y: 1.24, len: 0.95, w: 1.5, h: 0.28, win: true }],
    ['cage', { x: 0.23, y: 0.92, h: 2.75, top: 1.05 }], ['funnel', { x: 0.075, y: 0.92, h: 1.35, r: 0.3, oval: 1.25 }], ['funnel', { x: -0.005, y: 0.92, h: 1.35, r: 0.3, oval: 1.25 }],
    ['tower', { x: -0.2, y: 0.92, lv: [[0.9, 1.0, 0.32], [0.7, 0.8, 0.3]], dir: 0.7, pole: 0.9 }]]),
  bbColorado: usOld({ cls: 'Colorado class', L: 9.52, hb: 1.49, tw: T16c, T: bbT4 }, [
    ['block', { x: 0.25, y: 0.92, len: 1.4, w: 1.9, h: 0.32, win: true }], ['block', { x: 0.255, y: 1.24, len: 0.95, w: 1.5, h: 0.28, win: true }],
    ['cage', { x: 0.23, y: 0.92, h: 2.75, top: 1.05 }], ['funnel', { x: 0.075, y: 0.92, h: 1.35, r: 0.3, oval: 1.25 }], ['funnel', { x: -0.005, y: 0.92, h: 1.35, r: 0.3, oval: 1.25 }],
    ['cage', { x: -0.2, y: 0.92, h: 2.2, top: 0.8, rB: 0.42, rT: 0.24 }]]),
  bbNC: { type: 'BB', cls: 'North Carolina class', L: 11.1, hb: 1.65, fb: 0.62, sF: 0.5, sA: 0.08, bow: 'clipper', flare: 0.4, tw: T16f,
    T: [[0.47, 0.04, 1], [0.34, 0.42, 1], [-0.42, 0.06, -1]], parts: [
    ['house', { from: 0.27, to: -0.3, w: 2.9, h: 0.32 }], ['block', { x: -0.01, y: 0.94, len: 4.4, w: 1.9, h: 0.3 }], ['ct', { x: 0.27, r: 0.36, h: 0.5, y: 0.94 }],
    ['tower', { x: 0.2, y: 1.24, lv: [[1.2, 1.25, 0.3], [0.95, 1.7, 0.1], [0.8, 0.85, 0.32], [0.72, 0.78, 0.3], [0.62, 0.7, 0.26]], dir: 0.95, pole: 0.9 }],
    ['funnel', { x: 0.07, y: 1.24, h: 1.4, r: 0.4, oval: 1.1, rake: 0.06 }], ['funnel', { x: -0.08, y: 1.24, h: 1.4, r: 0.4, oval: 1.1, rake: 0.06 }],
    ['tower', { x: -0.21, y: 1.24, lv: [[0.8, 0.9, 0.3], [0.6, 0.7, 0.25]], dir: 0.7, pole: 1.0 }],
    ['twin', { t: T5, at: [[0.2, 0.32, 0.8], [0.13, 0.62, 0.54], [0.0, 0.32, 0.8], [-0.15, 0.62, 0.54], [-0.24, 0.32, 0.8]] }],
    ['boats', { x: 0.0, y: 1.24, n: 1, z: 0.6 }],
    ['catapult', { x: -0.84, z: 0.62, a: 0.25, ped: true }], ['catapult', { x: -0.84, z: -0.62, a: -0.25, ped: true }], ['crane', { x: -0.95, h: 0.9, z: 0.001, reach: 1.0 }]] },
  bbSD: { type: 'BB', cls: 'South Dakota class', L: 10.37, hb: 1.65, fb: 0.62, sF: 0.45, sA: 0.08, bow: 'clipper', flare: 0.4, tw: T16f,
    T: [[0.45, 0.04, 1], [0.31, 0.42, 1], [-0.43, 0.06, -1]], parts: [
    ['house', { from: 0.24, to: -0.26, w: 2.9, h: 0.32 }], ['block', { x: 0.0, y: 0.94, len: 3.4, w: 1.9, h: 0.3 }], ['ct', { x: 0.22, r: 0.36, h: 0.5, y: 0.94 }],
    ['tower', { x: 0.14, y: 1.24, lv: [[1.6, 1.5, 0.32], [1.3, 1.9, 0.1], [1.2, 1.2, 0.32], [1.0, 1.0, 0.3], [0.75, 0.8, 0.26]], dir: 0.95, pole: 0.7 }],
    ['funnel', { x: 0.0, y: 1.24, h: 1.3, r: 0.48, oval: 1.25, rake: 0.05 }],
    ['tower', { x: -0.17, y: 1.24, lv: [[0.75, 0.85, 0.3]], dir: 0.65, pole: 0.8 }],
    ['twin', { t: T5, at: [[0.17, 0.32, 0.8], [0.06, 0.62, 0.54], [-0.07, 0.32, 0.8], [-0.17, 0.62, 0.54]] }],
    ['catapult', { x: -0.84, z: 0.62, a: 0.25, ped: true }], ['catapult', { x: -0.84, z: -0.62, a: -0.25, ped: true }], ['crane', { x: -0.95, h: 0.9, z: 0.001, reach: 1.0 }]] },
  bbKongo: { type: 'BB', cls: 'Kongo class', L: 11.1, hb: 1.55, jp: true, fb: 0.65, sF: 0.35, fc: -0.25, fcH: 0.22, bow: 'spoon', flare: 0.3, tw: TJ14,
    T: [[0.55, 0.04, 1], [0.43, 0.36, 1], [-0.17, 0.12, -1], [-0.57, 0.04, -1]], parts: [
    ['house', { from: 0.35, to: -0.07, w: 2.1, h: 0.3 }],
    ['pagoda', { x: 0.29, y: 0.95, h: 3.0, n: 9, w0: 1.4, d0: 1.2, w1: 1.3, d1: 1.0, seed: 5 }],
    ['funnel', { x: 0.13, y: 0.95, h: 1.5, r: 0.42, oval: 1.25, rake: 0.1 }], ['funnel', { x: 0.0, y: 0.95, h: 1.3, r: 0.36, oval: 1.2, rake: 0.1 }],
    ['tripod', { x: -0.31, h: 2.0, top: 0.5, levels: 1, spread: 0.55, dir: -1 }], ['catapult', { x: -0.42, z: 0.55, a: 0.2, ped: true }], ['crane', { x: -0.38, h: 0.9, z: -0.6, reach: 0.9 }],
    ['casemates', { from: 0.34, to: -0.08, n: 7, dy: 0.2 }], ['twin', { t: TJ5, at: [[0.06, 0.3, 0.72], [-0.07, 0.3, 0.72]] }], ['boats', { x: 0.2, y: 0.95, n: 1, z: 0.85 }]] },
  bbNagato: { type: 'BB', cls: 'Nagato class', L: 11.25, hb: 1.73, jp: true, fb: 0.7, sF: 0.38, fc: -0.3, fcH: 0.24, bow: 'spoon', flare: 0.4, tw: TJ16,
    T: [[0.53, 0.04, 1], [0.4, 0.38, 1], [-0.43, 0.38, -1], [-0.575, 0.04, -1]], parts: [
    ['house', { from: 0.31, to: -0.22, w: 2.3, h: 0.3 }],
    ['pagoda', { x: 0.25, y: 1.0, h: 3.4, n: 10, w0: 1.6, d0: 1.3, w1: 1.5, d1: 1.2, seed: 11, rf: 1.3 }],
    ['funnel', { x: 0.04, y: 1.0, h: 1.5, r: 0.55, oval: 1.35, rake: 0.16, flare: 1.15 }],
    ['tripod', { x: -0.18, y: 1.0, h: 1.6, top: 0.55, levels: 1, spread: 0.55, dir: -1 }], ['catapult', { x: -0.31, z: -0.75, a: -0.15, ped: true }], ['crane', { x: -0.28, h: 0.9, z: 0.75, reach: 0.9 }],
    ['casemates', { from: 0.33, to: -0.1, n: 7, dy: 0.22 }], ['twin', { t: TJ5, at: [[0.14, 0.3, 0.7], [0.0, 0.3, 0.72], [-0.1, 0.3, 0.72]] }], ['boats', { x: -0.05, y: 1.0, n: 1, z: 0.95 }]] },
  bbIse: { type: 'BB', cls: 'Ise class', L: 10.8, hb: 1.69, jp: true, fb: 0.62, sF: 0.32, fc: -0.36, fcH: 0.22, bow: 'spoon', flare: 0.25, tw: TJ14,
    T: [[0.58, 0.04, 1], [0.46, 0.36, 1], [-0.06, 0.36, -1], [-0.2, 0.04, -1], [-0.5, 0.36, -1], [-0.64, 0.04, -1]], parts: [
    ['house', { from: 0.4, to: 0.04, w: 2.1, h: 0.3 }],
    ['pagoda', { x: 0.33, y: 0.92, h: 3.6, n: 10, w0: 1.4, d0: 1.1, w1: 1.3, d1: 1.0, seed: 7 }],
    ['funnel', { x: 0.14, y: 0.92, h: 1.4, r: 0.45, oval: 1.3, rake: 0.12 }],
    ['tripod', { x: -0.34, h: 1.7, top: 0.5, levels: 1, spread: 0.5, dir: -1 }], ['catapult', { x: -0.86, ped: true }], ['crane', { x: -0.78, h: 0.8, z: 0.7, reach: -0.8 }],
    ['casemates', { from: 0.42, to: 0.0, n: 6, dy: 0.2 }], ['twin', { t: TJ5, at: [[0.24, 0.3, 0.65], [0.06, 0.3, 0.65]] }]] },
  bbFuso: { type: 'BB', cls: 'Fuso class', L: 10.64, hb: 1.65, jp: true, fb: 0.62, sF: 0.32, fc: -0.36, fcH: 0.22, bow: 'spoon', flare: 0.25, tw: TJ14,
    T: [[0.6, 0.04, 1], [0.48, 0.36, 1], [0.16, 0.36, 1], [-0.15, 0.12, -1], [-0.48, 0.36, -1], [-0.62, 0.04, -1]], parts: [
    ['house', { from: 0.4, to: -0.05, w: 2.0, h: 0.3 }],
    ['pagoda', { x: 0.335, y: 0.92, h: 4.1, n: 12, w0: 1.3, d0: 1.0, w1: 1.25, d1: 0.95, seed: 13, lean: 0.06 }],
    ['funnel', { x: 0.01, y: 0.92, h: 1.4, r: 0.45, oval: 1.3, rake: 0.1 }],
    ['tripod', { x: -0.31, h: 1.7, top: 0.5, levels: 1, spread: 0.5, dir: -1 }], ['catapult', { x: -0.86, ped: true }], ['crane', { x: -0.78, h: 0.8, z: 0.7, reach: -0.8 }],
    ['casemates', { from: 0.42, to: 0.0, n: 6, dy: 0.2 }], ['twin', { t: TJ5, at: [[0.24, 0.3, 0.65], [-0.04, 0.3, 0.7]] }]] },
  bbYamato: { type: 'BB', cls: 'Yamato class', L: 13.15, hb: 1.95, jp: true, fb: 0.62, sF: 0.5, sA: 0.1, fc: -0.56, fcH: 0.2, bow: 'clipper', flare: 0.6, tw: TY18,
    T: [[0.52, 0.04, 1], [0.37, 0.46, 1], [-0.36, 0.06, -1]], parts: [
    ['house', { from: 0.25, to: -0.27, w: 2.8, h: 0.32 }], ['block', { x: -0.01, y: 0.94, len: 4.2, w: 2.0, h: 0.3 }],
    ['tower', { x: 0.15, y: 1.24, lv: [[1.5, 1.7, 0.35], [1.0, 1.1, 0.4], [0.85, 0.95, 0.4], [0.8, 0.9, 0.36], [0.75, 1.3, 0.12], [0.7, 0.8, 0.32], [0.6, 0.7, 0.3]], dir: 1.55, pole: 0.7 }],
    ['funnel', { x: -0.02, y: 1.24, h: 1.4, r: 0.5, oval: 1.55, rake: 0.42, flare: 1.3 }],
    ['tripod', { x: -0.13, y: 1.24, h: 1.4, spread: 0.4, dir: -1, yard: 1.0 }],
    ['twin', { t: TY6, side: false, at: [[0.265, 0.86, 1, 1], [-0.235, 0.62, 1, -1]] }], ['twin', { t: TY6, at: [[0.05, 0.32, 0.74]], splay: 0.5 }],
    ['twin', { t: TJ5, at: [[0.12, 0.62, 0.52], [-0.06, 0.62, 0.52], [-0.14, 0.62, 0.52]] }],
    ['catapult', { x: -0.82, z: 0.75, a: 0.25, ped: true }], ['catapult', { x: -0.82, z: -0.75, a: -0.25, ped: true }], ['crane', { x: -0.97, h: 1.0, z: 0.001, reach: 1.2 }]] },
};
// heavy cruisers on the same builder
const T8 = { n: 3, W: 0.74, D: 0.92, H: 0.3, bl: 1.1, br: 0.032, ears: false };          // US 8"/55 triple
const T8t = { ...T8, n: 2, W: 0.64 };
const TJ8 = { n: 2, W: 0.64, D: 0.86, H: 0.3, bl: 1.05, br: 0.03, ears: false };       // IJN 20 cm twin
const usCA = (o, extra) => ({ type: 'CA', fb: 0.72, sF: 0.28, fc: -0.24, fcH: 0.26, bow: 'straight', tw: T8, ...o, parts: [
  ['house', { from: 0.33, to: -0.06, w: o.hb * 1.3, h: 0.28 }],
  ['aa', { from: 0.22, to: 0.0, n: 3, y: 1.0, z: o.hb * 0.5 }], ['boats', { x: 0.14, y: 1.0, n: 1, z: o.hb * 0.45 }], ...extra] });
const CA = {
  caNorthampton: usCA({ cls: 'Northampton class', L: 9.15, hb: 1.0, T: [[0.52, 0.04, 1], [0.4, 0.3, 1], [-0.47, 0.04, -1]] }, [
    ['block', { x: 0.28, y: 1.0, len: 0.95, w: 1.15, h: 0.28, win: true }], ['block', { x: 0.29, y: 1.28, len: 0.6, w: 0.85, h: 0.24, win: true }],
    ['tripod', { x: 0.25, y: 1.0, h: 1.9, top: 0.55, levels: 2, spread: 0.4 }],
    ['funnel', { x: 0.1, y: 1.0, h: 1.0, r: 0.24, oval: 1.25, rake: 0.05 }], ['funnel', { x: -0.01, y: 1.0, h: 1.0, r: 0.24, oval: 1.25, rake: 0.05 }],
    ['block', { x: -0.13, y: 0.72, len: 1.5, w: 1.45, h: 0.42 }], ['crane', { x: -0.09, y: 1.14, h: 0.7, reach: 0.9 }],
    ['catapult', { x: 0.04, y: 1.03, z: 0.55, a: 0.7, len: 1.5 }], ['catapult', { x: 0.04, y: 1.03, z: -0.55, a: -0.7, len: 1.5, plane: false }],
    ['tripod', { x: -0.27, h: 1.5, top: 0.38, levels: 1, spread: 0.35, dir: -1 }]]),
  caNewOrleans: usCA({ cls: 'New Orleans class', L: 8.95, hb: 0.94, T: [[0.5, 0.04, 1], [0.38, 0.3, 1], [-0.47, 0.04, -1]] }, [
    ['tower', { x: 0.27, y: 1.0, lv: [[1.0, 1.15, 0.28], [0.8, 0.95, 0.27], [0.6, 0.75, 0.25]], dir: 0.6 }],
    ['tripod', { x: 0.2, y: 1.0, h: 1.75, top: 0.4, levels: 1, spread: 0.3 }],
    ['funnel', { x: 0.08, y: 1.0, h: 0.95, r: 0.24, oval: 1.25 }], ['funnel', { x: 0.0, y: 1.0, h: 0.95, r: 0.24, oval: 1.25 }],
    ['block', { x: -0.15, y: 0.72, len: 1.4, w: 1.4, h: 0.42 }], ['crane', { x: -0.11, y: 1.14, h: 0.7, reach: 0.9 }],
    ['catapult', { x: -0.08, y: 1.17, z: 0.45, a: 0.5, len: 1.4 }], ['catapult', { x: -0.08, y: 1.17, z: -0.45, a: -0.5, len: 1.4, plane: false }],
    ['tripod', { x: -0.26, h: 1.3, spread: 0.3, dir: -1, yard: 0.6 }]]),
  caPensacola: usCA({ cls: 'Pensacola class', L: 8.93, hb: 0.99, fc: -0.12, T: [[0.52, 0.04, 1], [0.4, 0.3, 1, 2, T8t], [-0.36, 0.3, -1, 2, T8t], [-0.49, 0.04, -1]] }, [
    ['block', { x: 0.27, y: 1.0, len: 0.9, w: 1.1, h: 0.28, win: true }], ['block', { x: 0.28, y: 1.28, len: 0.55, w: 0.8, h: 0.24, win: true }],
    ['tripod', { x: 0.24, y: 1.0, h: 2.3, top: 0.55, levels: 2, spread: 0.4 }],
    ['funnel', { x: 0.1, y: 1.0, h: 0.95, r: 0.23, oval: 1.25 }], ['funnel', { x: 0.0, y: 1.0, h: 0.95, r: 0.23, oval: 1.25 }],
    ['catapult', { x: -0.08, y: 0.78, z: 0.5, a: 0.6, len: 1.4 }], ['catapult', { x: -0.08, y: 0.78, z: -0.5, a: -0.6, len: 1.4, plane: false }],
    ['tripod', { x: -0.2, h: 1.9, top: 0.4, levels: 1, spread: 0.35, dir: -1 }]]),
  caTakao: { type: 'CA', cls: 'Takao class', L: 10.15, hb: 1.04, jp: true, deck: 0x86684c, fb: 0.7, sF: 0.4, fc: -0.3, fcH: 0.24, bow: 'spoon', flare: 0.4, tw: TJ8,
    T: [[0.56, 0.04, 1], [0.46, 0.3, 1], [0.36, 0.1, 1], [-0.4, 0.3, -1], [-0.52, 0.04, -1]], parts: [
    ['house', { from: 0.3, to: -0.1, w: 1.3, h: 0.28 }],
    ['tower', { x: 0.235, y: 0.98, lv: [[1.2, 1.55, 0.34], [1.05, 1.4, 0.32], [0.9, 1.2, 0.3], [0.72, 0.95, 0.28], [0.5, 0.65, 0.25]], dir: 0.75 }],
    ['tripod', { x: 0.17, y: 0.98, h: 1.9, spread: 0.3, yard: 0.7 }],
    ['funnel', { x: 0.07, y: 0.98, h: 0.95, r: 0.28, oval: 1.7, rake: 0.32, flare: 1.2 }], ['funnel', { x: -0.05, y: 0.98, h: 0.95, r: 0.2, oval: 1.3, rake: 0.2 }],
    ['tripod', { x: -0.22, h: 1.5, spread: 0.35, dir: -1, yard: 0.6 }], ['crane', { x: -0.27, h: 0.7, z: 0.001, reach: -0.8 }],
    ['catapult', { x: -0.14, z: 0.55, a: 0.4, len: 1.4, ped: true }], ['catapult', { x: -0.14, z: -0.55, a: -0.4, len: 1.4, ped: true, plane: false }],
    ['twin', { t: TJ5, at: [[0.12, 0.28, 0.6], [-0.0, 0.28, 0.62]] }]] },
  caTone: { type: 'CA', cls: 'Tone class', L: 10.08, hb: 0.97, jp: true, deck: 0x86684c, fb: 0.7, sF: 0.4, fc: -0.15, fcH: 0.24, bow: 'spoon', flare: 0.4, tw: TJ8,
    T: [[0.58, 0.04, 1], [0.48, 0.3, 1], [0.37, 0.04, -1], [0.27, 0.3, -1]], parts: [
    ['house', { from: 0.21, to: -0.12, w: 1.2, h: 0.28 }],
    ['tower', { x: 0.17, y: 0.98, lv: [[0.95, 1.3, 0.32], [0.8, 1.1, 0.3], [0.65, 0.9, 0.28], [0.5, 0.65, 0.25]], dir: 0.7 }],
    ['tripod', { x: 0.12, y: 0.98, h: 1.8, spread: 0.3, yard: 0.7 }],
    ['funnel', { x: 0.01, y: 0.98, h: 1.0, r: 0.3, oval: 1.6, rake: 0.3, flare: 1.2 }],
    ['tripod', { x: -0.18, h: 1.4, spread: 0.3, dir: -1, yard: 0.6 }],
    ['catapult', { x: -0.3, z: 0.42, a: 0.35, len: 1.4, ped: true }], ['catapult', { x: -0.3, z: -0.42, a: -0.35, len: 1.4, ped: true }],
    ['catapult', { x: -0.62, z: 0, len: 0.01, plane: true }], ['catapult', { x: -0.8, z: 0, len: 0.01, plane: true }], ['crane', { x: -0.48, h: 0.75, z: 0.001, reach: -0.9 }],
    ['twin', { t: TJ5, at: [[0.06, 0.28, 0.6]] }]] },
  caAoba: { type: 'CA', cls: 'Aoba class', L: 9.25, hb: 0.86, jp: true, deck: 0x86684c, fb: 0.68, sF: 0.38, fc: -0.3, fcH: 0.24, bow: 'spoon', flare: 0.3, tw: TJ8,
    T: [[0.53, 0.04, 1], [0.42, 0.3, 1], [-0.47, 0.04, -1]], parts: [
    ['house', { from: 0.32, to: -0.08, w: 1.05, h: 0.26 }],
    ['tower', { x: 0.27, y: 0.94, lv: [[0.9, 1.1, 0.3], [0.75, 0.9, 0.28], [0.55, 0.7, 0.25]], dir: 0.6 }], ['tripod', { x: 0.21, y: 0.94, h: 1.7, spread: 0.3, yard: 0.6 }],
    ['funnel', { x: 0.09, y: 0.94, h: 0.95, r: 0.26, oval: 1.5, rake: 0.25 }], ['funnel', { x: -0.03, y: 0.94, h: 0.9, r: 0.22, oval: 1.3, rake: 0.2 }],
    ['tripod', { x: -0.2, h: 1.4, spread: 0.3, dir: -1, yard: 0.6 }], ['catapult', { x: -0.3, len: 1.4, ped: true }]] },
};
Object.assign(CLASSES, CA);

// ---------- generic cruisers, destroyers, oilers and transports on the same builder ----------
const T6 = { n: 3, W: 0.62, D: 0.8, H: 0.27, bl: 0.9, br: 0.026 };            // US 6"/47 triple
const T6t = { n: 2, W: 0.5, D: 0.66, H: 0.26, bl: 0.85, br: 0.026 };          // 6" twin (Omaha, Leander)
const TB8 = { n: 2, W: 0.62, D: 0.86, H: 0.32, bl: 1.0, br: 0.03 };            // British 8" twin (County)
const TD5 = { n: 1, W: 0.3, D: 0.42, H: 0.22, bl: 0.5, br: 0.018 };            // US destroyer 5"/38 single, enclosed
const TD4 = { n: 1, W: 0.2, D: 0.26, H: 0.14, bl: 0.4, br: 0.015 };            // old 4" single behind a shield
const TJ14s = { n: 1, W: 0.26, D: 0.36, H: 0.2, bl: 0.5, br: 0.018 };          // IJN 14 cm single
const TJD5 = { n: 2, W: 0.34, D: 0.44, H: 0.24, bl: 0.48, br: 0.018 };         // IJN destroyer 12.7 cm twin, enclosed
const GEN = {
  caCounty: { type: 'CA', cls: 'County class', L: 9.6, hb: 1.03, fb: 0.95, sF: 0.2, sA: 0.05, bow: 'straight', flare: 0.1, tw: TB8,
    T: [[0.55, 0.04, 1], [0.44, 0.3, 1], [-0.4, 0.3, -1], [-0.52, 0.04, -1]], parts: [
    ['house', { from: 0.32, to: -0.28, w: 1.35, h: 0.3 }],
    ['tower', { x: 0.27, dy: 0.3, lv: [[0.95, 1.1, 0.3], [0.75, 0.9, 0.28], [0.5, 0.6, 0.25]], dir: 0.55 }], ['tripod', { x: 0.21, dy: 0.3, h: 1.7, top: 0.4, levels: 1, r: 0.05, spread: 0.3 }],
    ['funnel', { x: 0.13, dy: 0.3, h: 1.35, r: 0.22, oval: 1.3 }], ['funnel', { x: 0.02, dy: 0.3, h: 1.35, r: 0.22, oval: 1.3 }], ['funnel', { x: -0.09, dy: 0.3, h: 1.35, r: 0.22, oval: 1.3 }],
    ['twin', { t: T5, at: [[-0.17, 0.3, 0.62]] }], ['catapult', { x: -0.22, dy: 0.3, len: 1.3 }], ['crane', { x: -0.17, dy: 0.3, h: 0.7, reach: 0.9 }],
    ['tripod', { x: -0.3, h: 1.6, spread: 0.3, dir: -1, yard: 0.6 }]] },
  clBrooklyn: { type: 'CL', cls: 'Brooklyn class', L: 9.4, hb: 0.94, fb: 0.68, sF: 0.28, sA: 0.0, bow: 'clipper', flare: 0.25, tw: T6,
    T: [[0.56, 0.04, 1], [0.45, 0.3, 1], [0.34, 0.56, 1], [-0.36, 0.3, -1], [-0.48, 0.04, -1]], parts: [
    ['house', { from: 0.26, to: -0.26, w: 1.3, h: 0.28 }], ['block', { x: 0.21, dy: 0.28, len: 0.9, w: 1.1, h: 0.3, win: true }],
    ['tower', { x: 0.22, dy: 0.58, lv: [[0.75, 0.9, 0.28], [0.55, 0.65, 0.25]], dir: 0.55 }], ['tripod', { x: 0.15, dy: 0.28, h: 1.8, r: 0.05, spread: 0.3, yard: 0.6 }],
    ['funnel', { x: 0.06, dy: 0.28, h: 0.95, r: 0.24, oval: 1.25 }], ['funnel', { x: -0.07, dy: 0.28, h: 0.95, r: 0.24, oval: 1.25 }],
    ['twin', { t: T5, at: [[0.11, 0.3, 0.62], [-0.15, 0.3, 0.62]] }], ['boats', { x: 0.0, dy: 0.28, n: 1, z: 0.45 }],
    ['tower', { x: -0.2, dy: 0.28, lv: [[0.6, 0.7, 0.26]], dir: 0.5, pole: 0.8 }],
    ['catapult', { x: -0.86, z: 0.5, a: 0.25, ped: true }], ['catapult', { x: -0.86, z: -0.5, a: -0.25, ped: true }], ['crane', { x: -0.97, h: 0.8, z: 0.001, reach: 1.0 }]] },
  clAtlanta: { type: 'CL', cls: 'Atlanta class (AA)', L: 8.3, hb: 0.8, fb: 0.62, sF: 0.3, fc: -0.15, fcH: 0.18, bow: 'clipper', flare: 0.3, tw: T5,
    T: [[0.56, 0.04, 1], [0.46, 0.27, 1], [0.36, 0.52, 1], [-0.36, 0.52, -1], [-0.46, 0.27, -1], [-0.56, 0.04, -1]], parts: [
    ['house', { from: 0.29, to: -0.27, w: 1.15, h: 0.28 }],
    ['tower', { x: 0.24, dy: 0.28, lv: [[0.85, 0.95, 0.3], [0.65, 0.75, 0.28], [0.45, 0.55, 0.25]], dir: 0.5 }], ['tripod', { x: 0.17, dy: 0.28, h: 1.6, r: 0.05, spread: 0.25, yard: 0.6 }],
    ['funnel', { x: 0.06, dy: 0.28, h: 0.9, r: 0.2, oval: 1.3, rake: 0.05 }], ['funnel', { x: -0.07, dy: 0.28, h: 0.9, r: 0.2, oval: 1.3, rake: 0.05 }],
    ['tubes', { at: [[-0.0, 0.62, 1.57], [-0.0, -0.62, -1.57]], dy: 0.28, n: 4 }], ['tower', { x: -0.2, dy: 0.28, lv: [[0.5, 0.6, 0.26]], dir: 0.45, pole: 0.7 }]] },
  clOmaha: { type: 'CL', cls: 'Omaha class', L: 8.6, hb: 0.84, fb: 0.62, sF: 0.28, fc: -0.05, fcH: 0.2, bow: 'straight', tw: T6t,
    T: [[0.55, 0.04, 1], [-0.55, 0.04, -1]], parts: [
    ['house', { from: 0.4, to: -0.36, w: 1.1, h: 0.26 }],
    ['tower', { x: 0.36, dy: 0.26, lv: [[0.7, 0.85, 0.28], [0.5, 0.6, 0.24]], dir: 0.45 }], ['tripod', { x: 0.3, dy: 0.26, h: 2.0, top: 0.4, levels: 1, r: 0.05, spread: 0.3 }],
    ...[0.18, 0.07, -0.04, -0.15].map(x => ['funnel', { x, dy: 0.26, h: 1.0, r: 0.15, oval: 1.2 }]),
    ['casemates', { from: 0.36, to: -0.32, n: 4, dy: 0.1 }], ['catapult', { x: -0.24, dy: 0.26, z: 0.4, a: 0.4, len: 1.2 }], ['tripod', { x: -0.3, dy: 0.26, h: 1.7, spread: 0.3, dir: -1, yard: 0.6 }]] },
  clLeander: { type: 'CL', cls: 'Leander class', L: 8.3, hb: 0.86, fb: 0.68, sF: 0.25, bow: 'clipper', flare: 0.2, tw: T6t,
    T: [[0.5, 0.04, 1], [0.39, 0.28, 1], [-0.4, 0.28, -1], [-0.51, 0.04, -1]], parts: [
    ['house', { from: 0.3, to: -0.28, w: 1.2, h: 0.3 }],
    ['tower', { x: 0.25, dy: 0.3, lv: [[0.85, 1.0, 0.3], [0.65, 0.8, 0.28], [0.45, 0.55, 0.25]], dir: 0.5 }], ['tripod', { x: 0.18, dy: 0.3, h: 1.8, r: 0.05, spread: 0.3, yard: 0.6 }],
    ['funnel', { x: 0.03, dy: 0.3, h: 1.1, r: 0.3, oval: 1.7, rake: 0.05 }],
    ['catapult', { x: -0.12, dy: 0.3, len: 1.3 }], ['twin', { t: T5, at: [[-0.2, 0.3, 0.62]] }], ['tripod', { x: -0.25, dy: 0.3, h: 1.5, spread: 0.3, dir: -1, yard: 0.6 }]] },
  clNagara: { type: 'CL', cls: 'light cruiser', L: 8.1, hb: 0.72, jp: true, deck: 0x86684c, fb: 0.6, sF: 0.35, fc: 0.3, fcH: 0.16, bow: 'spoon', flare: 0.35, tw: TJ14s,
    T: [[0.6, 0.03, 1], [0.5, 0.2, 1], [-0.52, 0.2, -1], [-0.63, 0.03, -1]], parts: [
    ['house', { from: 0.3, to: -0.3, w: 0.95, h: 0.26 }],
    ['tower', { x: 0.36, dy: 0.26, lv: [[0.75, 0.85, 0.32], [0.6, 0.72, 0.3], [0.48, 0.6, 0.28], [0.36, 0.45, 0.25]], dir: 0.5 }], ['tripod', { x: 0.3, dy: 0.26, h: 1.9, r: 0.05, spread: 0.3, yard: 0.6 }],
    ...[[0.16, 0.19], [0.04, 0.17], [-0.08, 0.17]].map(([x, r]) => ['funnel', { x, dy: 0.26, h: 1.0, r, oval: 1.25, rake: 0.18 }]),
    ['twin', { t: TJ14s, at: [[0.32, 0.03, 0.75], [-0.33, 0.03, 0.75]] }], ['tubes', { at: [[-0.2, 0.55, 1.57], [-0.2, -0.55, -1.57]], n: 2 }],
    ['catapult', { x: -0.4, len: 1.1 }], ['mast', { x: -0.27, h: 1.5, yard: 0.6 }]] },
  ddUS: { type: 'DD', cls: 'destroyer', L: 5.2, hb: 0.52, fb: 0.42, sF: 0.28, fc: 0.22, fcH: 0.12, bow: 'straight', flare: 0.2, draft: 0.32, tw: TD5,
    T: [[0.6, 0.03, 1], [0.48, 0.2, 1], [-0.5, 0.2, -1], [-0.64, 0.03, -1]], parts: [
    ['house', { from: 0.4, to: 0.23, w: 0.62, h: 0.28 }],
    ['tower', { x: 0.32, dy: 0.28, lv: [[0.6, 0.62, 0.26], [0.4, 0.5, 0.22]], dir: 0.4 }], ['tripod', { x: 0.25, dy: 0.28, h: 1.3, r: 0.035, spread: 0.18, yard: 0.55 }],
    ['funnel', { x: 0.1, dy: 0, h: 0.8, r: 0.15, oval: 1.3, rake: 0.08 }], ['funnel', { x: -0.06, dy: 0, h: 0.8, r: 0.15, oval: 1.3, rake: 0.08 }],
    ['tubes', { at: [[-0.18, 0, 0.15], [-0.33, 0, -0.15]], dy: 0, n: 4 }],
    ['house', { from: -0.38, to: -0.46, w: 0.5, h: 0.18 }], ['aa', { from: 0.0, to: 0.0, n: 1, dy: 0.05 }]] },
  ddUS1: { type: 'DD', cls: 'destroyer', L: 5.3, hb: 0.54, fb: 0.42, sF: 0.28, fc: 0.18, fcH: 0.12, bow: 'straight', flare: 0.2, draft: 0.32, tw: TD5,
    T: [[0.6, 0.03, 1], [0.48, 0.2, 1], [-0.42, 0.2, -1], [-0.52, 0.2, -1], [-0.65, 0.03, -1]], parts: [
    ['house', { from: 0.38, to: 0.2, w: 0.66, h: 0.28 }],
    ['tower', { x: 0.3, dy: 0.28, lv: [[0.62, 0.66, 0.26], [0.42, 0.5, 0.22]], dir: 0.42 }], ['tripod', { x: 0.22, dy: 0.28, h: 1.3, r: 0.035, spread: 0.18, yard: 0.55 }],
    ['funnel', { x: 0.06, dy: 0, h: 0.85, r: 0.19, oval: 1.35, rake: 0.08 }],
    ['tubes', { at: [[-0.12, 0, 0], [-0.26, 0, 0]], dy: 0, n: 4 }], ['house', { from: -0.33, to: -0.47, w: 0.5, h: 0.18 }]] },
  ddPorter: { type: 'DD', cls: 'Porter class', L: 5.8, hb: 0.56, fb: 0.44, sF: 0.28, fc: 0.2, fcH: 0.12, bow: 'straight', flare: 0.2, draft: 0.34, tw: T5,
    T: [[0.6, 0.03, 1], [0.48, 0.22, 1], [-0.5, 0.22, -1], [-0.63, 0.03, -1]], parts: [
    ['house', { from: 0.4, to: 0.22, w: 0.66, h: 0.3 }],
    ['tower', { x: 0.33, ddy: 0, lv: [[0.66, 0.66, 0.28], [0.45, 0.52, 0.24]], dir: 0.45 }], ['tripod', { x: 0.24, ddy: 0, h: 1.45, top: 0.3, levels: 1, r: 0.035, spread: 0.2 }],
    ['funnel', { x: 0.1, dy: 0, h: 0.85, r: 0.16, oval: 1.3, rake: 0.06 }], ['funnel', { x: -0.06, dy: 0, h: 0.85, r: 0.16, oval: 1.3, rake: 0.06 }],
    ['tubes', { at: [[-0.18, 0, 0.15], [-0.32, 0, -0.15]], dy: 0, n: 4 }], ['tripod', { x: -0.38, h: 1.0, spread: 0.18, dir: -1, yard: 0.45 }]] },
  ddFlush: { type: 'DD', cls: 'flush-deck destroyer', L: 4.75, hb: 0.46, fb: 0.38, sF: 0.22, sA: 0.0, bow: 'straight', draft: 0.3, tw: TD4,
    T: [[0.44, 0.34, 1], [-0.7, 0.03, -1]], parts: [
    ['tower', { x: 0.5, dy: 0, lv: [[0.42, 0.5, 0.24], [0.32, 0.42, 0.2]], dir: 0.3 }], ['mast', { x: 0.42, dy: 0, h: 1.4, yard: 0.5 }],
    ...[0.24, 0.1, -0.04, -0.18].map(x => ['funnel', { x, dy: 0, h: 0.75, r: 0.1, oval: 1.15 }]),
    ['tubes', { at: [[-0.32, 0.55, 1.57], [-0.32, -0.55, -1.57], [-0.46, 0.55, 1.57], [-0.46, -0.55, -1.57]], n: 3 }],
    ['house', { from: -0.5, to: -0.6, w: 0.4, h: 0.18 }], ['mast', { x: -0.55, h: 1.0 }]] },
  ddKagero: { type: 'DD', cls: 'Kagero class', L: 5.9, hb: 0.54, jp: true, deck: 0x86684c, fb: 0.46, sF: 0.34, fc: 0.3, fcH: 0.15, bow: 'clipper', flare: 0.55, draft: 0.34, tw: TJD5,
    T: [[0.56, 0.03, 1], [-0.42, 0.22, -1], [-0.55, 0.03, -1]], parts: [
    ['tower', { x: 0.4, dy: 0, lv: [[0.66, 0.66, 0.3], [0.52, 0.56, 0.28], [0.38, 0.44, 0.24]], dir: 0.42 }], ['tripod', { x: 0.32, dy: 0, h: 1.45, r: 0.035, spread: 0.2, yard: 0.55 }],
    ['funnel', { x: 0.16, dy: 0, h: 0.95, r: 0.18, oval: 1.45, rake: 0.22, flare: 1.12 }], ['funnel', { x: -0.06, dy: 0, h: 0.85, r: 0.15, oval: 1.3, rake: 0.22 }],
    ['tubes', { at: [[0.04, 0, 0], [-0.24, 0, 0]], dy: 0, n: 4, shield: true }],
    ['house', { from: -0.32, to: -0.36, w: 0.4, h: 0.22 }], ['mast', { x: -0.33, h: 1.0, yard: 0.4 }]] },
  oiler: { type: 'AO', cls: 'fleet oiler', L: 8.4, hb: 1.1, fb: 0.55, sF: 0.18, sA: 0.06, bow: 'straight', draft: 0.6, tw: TD5,
    T: [[0.86, 0.03, 1], [-0.93, 0.03, -1]], parts: [
    ['house', { from: 0.17, to: -0.02, w: 1.7, h: 0.32 }],
    ['tower', { x: 0.08, dy: 0.32, lv: [[1.1, 1.6, 0.3], [0.85, 1.3, 0.28], [0.6, 0.9, 0.25]], dir: 0.6 }],
    ['house', { from: -0.62, to: -0.88, w: 1.8, h: 0.4 }], ['block', { x: -0.75, dy: 0.4, len: 1.5, w: 1.4, h: 0.3, win: true }],
    ['funnel', { x: -0.76, dy: 0.7, h: 0.8, r: 0.32, oval: 1.25 }],
    ['catwalk', { from: 0.75, to: -0.6, dy: 0.38 }],
    ['kingpost', { x: 0.62, h: 1.3, dir: 1 }], ['kingpost', { x: 0.36, h: 1.3, dir: -1 }], ['kingpost', { x: -0.28, h: 1.3, dir: 1, mast: 0.6 }], ['kingpost', { x: -0.52, h: 1.3, dir: -1 }],
    ['hatch', { at: [0.5, 0.25, -0.18, -0.4], len: 0.5, w: 0.7 }]] },
  transport: { type: 'AP', cls: 'transport', L: 6.8, hb: 0.86, fb: 0.58, sF: 0.28, sA: 0.12, fc: 0.72, fcH: -0.12, bow: 'straight', draft: 0.5, tw: TD4,
    T: [[0.85, 0.15, 1], [-0.92, 0.12, -1]], parts: [
    ['house', { from: 0.14, to: -0.14, w: 1.4, h: 0.36 }],
    ['tower', { x: 0.08, dy: 0.36, lv: [[0.9, 1.3, 0.3], [0.65, 1.0, 0.26]], dir: 0.5 }],
    ['funnel', { x: -0.06, dy: 0.36, h: 0.85, r: 0.26, oval: 1.15 }], ['boats', { x: -0.02, dy: 0.36, n: 1, z: 0.6 }],
    ['kingpost', { x: 0.55, h: 1.2, dir: 1, mast: 0.6 }], ['kingpost', { x: 0.3, h: 1.1, dir: 1 }], ['kingpost', { x: -0.3, h: 1.1, dir: -1, mast: 0.5 }], ['kingpost', { x: -0.56, h: 1.1, dir: -1 }],
    ['hatch', { at: [0.66, 0.43, 0.22, -0.22, -0.43, -0.68], len: 0.55, w: 0.8 }], ['house', { from: -0.76, to: -0.9, w: 1.1, h: 0.26 }]] },
};
GEN.caTreaty = CA.caNorthampton;   // any other US heavy cruiser
Object.assign(CLASSES, GEN);
BB.bbYamashiro = { ...BB.bbFuso, cls: 'Fuso class', T: BB.bbFuso.T.map((t, i) => i === 2 ? [t[0], t[1], -1] : t) };
Object.assign(CLASSES, BB);
export { usCarrier, jpCarrier, warship, plane, CLASSES, MAT, paintMat, rnd };
