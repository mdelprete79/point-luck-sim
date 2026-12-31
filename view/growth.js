// What grows where, and every tree of it. The rule (GROWS) is one piece of shader read by both the ground (view/terrain.js), which paints
// the canopy from above, and the trees, which stand on it: so a tree is never where the ground shows grass. The trees are placed by the graphics
// card: the land is a lattice of 10 m cells, a tree a cell, always the same one. Far off only one cell in four, then in sixteen, is
// drawn, those trees a little larger; the others shrink into the painted canopy as they go, so nothing pops. A tree is a card with its photograph
// from the nearest of 64 angles (tools/bake/trees). Metres from the area's north-west corner, as in terrain.js.
import * as THREE from 'three';
import { LITE } from '../ui/state.js';
import { renderer, MAP_GLSL } from './chart.js';
import { SKY } from '../carrier/sky.js';
import { letGo } from '../carrier/shapes.js';
import { FW, FH } from './field.js';
import { TW } from './town.js';

const NF = 5, NT = 3, W = 10, T = 16, LEV = 3, NEAR = LITE ? 500 : 900, FAR = LITE ? 1500 : 2600, TMAX = 1400;
export const growU = { uVeg: { value: null }, uVM: { value: null }, uVk: { value: 0 } };
/** in GLSL: the lattice's turn (its rows are the plantations' rows), what grows at m (x forest, y grass, z coconuts, w: is it open country?), a passing cloud's shadow */
export const GROWS = `uniform sampler2D uTK, uVM, uFd; uniform float uVk; const mat2 LAT = mat2(.8,-.6,.6,.8);
float strip(vec2 m){ for (int i = 0; i < ${NF}; i++) { vec4 r = uRw[i]; if (r.z <= 0.) continue; vec2 q = m - r.xy; float a = uRs[i].x; q = mat2(cos(a), -sin(a), sin(a), cos(a)) * q; float cut = uRf[i].x; if (cut < 1. && q.x + 45. * sin(q.y * .031 + float(i)) + 22. * sin(q.y * .083) > mix(-r.z - 75., r.z + 75., cut)) { if (uRf[i].w > 0. && abs(q.y) < uRs[i].y + 34. && q.x < mix(-r.z, r.z, uRf[i].w) + 430.) return 0.; continue; } /* being felled, from one end to the other; w: a strip in use that is being made longer keeps its approach */ if (abs(q.x) < r.z + 70. && abs(q.y) < uRs[i].y + r.w) return 0.; if (abs(q.x) < r.z + 430. && abs(q.y) < uRs[i].y + 34. && (cut >= 1. || q.x < 0.)) return 0.; /* the approaches, felled so that planes clear the trees */ } return 1.; }
float seen(vec3 v){ return (1. - smoothstep(.80, .90, v.r / max(v.g, .02))) * (1. - smoothstep(.36, .44, v.g)); } // is it forest in the satellite's picture?
vec4 grows(vec2 m, float sd, float lod){ vec2 uv = m / uTT.z; vec4 k = textureLod(uTK, uv, 0.);
  if (uCo.x > .5 && uVk < .5) { float w = sin(m.x / 210. + 1.4 * sin(m.y / 270.)) * sin(m.y / 190. + 1.7 * sin(m.x / 330.)); return vec4((uCo.y > .5 ? mix(vec3(0., .95, 0.), vec3(.75, .2, 0.), smoothstep(.2, .5, w)) : mix(vec3(0., 0., 1.), vec3(.95, 0., 0.), smoothstep(.25, .45, w))) * smoothstep(10., 30., sd), 1.); }
  if (uVk > .5) { vec3 v = textureLod(uVM, uv, lod).rgb; float w = seen(v), pl = 0.; if (uVk > 1.5) { pl = k.b * (1. - w); w = max(w, k.r); } /* land cleared since the war: as it was */ if (uCo.x > .5) w *= (1. - smoothstep(.33, .39, v.g)) * (1. - smoothstep(.70, .80, v.b / max(v.g, .02))); if (uCo.x > .5) k.a = smoothstep(10., 30., sd); if (uCo.x < .5 && uCo.y > 1.5) w = 0.; k.rgb = vec3(w * (1. - pl), (1. - w) * (1. - pl), pl) * k.a; } return k; } // from the satellite's colours: green is forest, yellow or pale is not; on a coral island bare sand under thin scrub is not either
// a town's sheet (view/town.js): t from -1 to 1 across it
vec3 townAt(int i, vec2 t, float lod){ return textureLod(uFd, (vec2(float(i % 2), float(i / 2)) * ${TW}. + clamp((t * .5 + .5) * ${TW}., 3., ${TW - 3}.) + vec2(0., ${FH * NF}.)) / vec2(${FW}., ${FH * NF + 2 * TW}.), lod).rgb; }
float cloudy(vec2 m){ return 1. - .42 * smoothstep(.52, .74, mvn(m / 1900. + 4.) * .6 + mvn(m / 760.) * .3 + mvn(m / 260.) * .1); }
`;

const pixels = async blob => { const b = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }), k = LITE ? .5 : 1, c = document.createElement('canvas'); c.width = b.width * k; c.height = b.height * k; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(b, 0, 0, c.width, c.height); b.close?.(); return x.getImageData(0, 0, c.width, c.height); };
const plain = (t, rep) => { t.colorSpace = THREE.NoColorSpace; t.flipY = false; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; };
/** how ground is worn (land/wear.webp, tools/bake/trees/wear.py): wear(which, m, metres across) is about 1, darker and lighter as the photograph is, and laid afresh in every patch so that it never repeats;
 * gX, gY must hold dFdx and dFdy of m. n: the noise at hand there. 0 asphalt 30 m, 1 stones 15, 2 scraped earth 25, 3 short grass 15, 4 stained concrete 12 */
export const WEAR = n => `vec2 gX, gY; float wear(float k, vec2 m, float w){ float q = ${n}(m / w * .9 + k * 7.3) * 7. + k, i = floor(q), f = smoothstep(.33, .67, q - i), v = 0.; vec2 x = gX / w, y = gY / w; if (f < 1.) v = (1. - f) * textureGrad(uVeg, vec3(m / w + fract(sin(vec2(3.17, 7.31) * i + 1.7) * 437.5), k), x, y).a; if (f > 0.) v += f * textureGrad(uVeg, vec3(m / w + fract(sin(vec2(3.17, 7.31) * (i + 1.) + 1.7) * 437.5), k), x, y).a; return 2. * v; }`;
let load = null, come = null; /** the same pictures, only fetched: while the title is up (view/terrain.js), since every base needs them and they are more than most bases are */ export const vegCome = () => come ||= Promise.all(['veg', 'trees', 'trees_n', 'wear'].map(async f => { const r = await fetch(`land/${f}.webp`); if (!r.ok) throw new Error(f); return r.blob(); })).catch(e => { come = null; throw e; });
const tA = { value: null }, tN = { value: null };
/** the canopy's and the trees' pictures: once, before the first land is shown */
export const vegReady = () => load ||= (async () => { const L = await vegCome(), sheet = async b => { const t = new THREE.Texture(await slim(b, 2)); t.needsUpdate = true; return letGo(t); }, [v, a, n, w] = await Promise.all([pixels(L[0]), sheet(L[1]), sheet(L[2]), pixels(L[3])]), s = v.width, t = plain(new THREE.DataArrayTexture(new Uint8Array(v.data.buffer), s, s, v.height / s), true); t.anisotropy = 4; for (let i = w.data.length - 4; i >= 0; i -= 4) v.data[i + 3] = w.data[i]; /* how ground is worn: in the channel the pictures leave free */ t.needsUpdate = true; letGo(t); growU.uVeg.value = t; tA.value = plain(a); tN.value = plain(n); for (const x of [t, tA.value, tN.value]) { renderer.initTexture(x); await new Promise(r => setTimeout(r, 12)); } come = null; /* unpacked: let go */ })().catch(e => { load = null; throw e; });
/** a phone has little memory: its pictures at half size */
export const slim = async (blob, by = 1) => { const o = { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }, b = await createImageBitmap(blob, o); if (!LITE || by === 1) return b; try { const h = await createImageBitmap(b, { ...o, resizeWidth: b.width / by, resizeHeight: b.height / by, resizeQuality: 'medium' }); b.close(); return h; } catch { return b; } };
/** the land's real colours, where there is a picture of this area (tools/bake/color.py) */
export async function vegMap(img, was) { const old = growU.uVM.value; let t = null; if (img) { t = letGo(plain(new THREE.Texture(img))); t.needsUpdate = true; t.anisotropy = 4; renderer.initTexture(t); } return () => { growU.uVM.value = t; growU.uVk.value = t ? was ? 2 : 1 : 0; old?.dispose(); }; }

/* ---------------- the trees ---------------- */
// R: half the card, cy: its middle above the foot (m, as photographed), k: how much larger it stands here
const KIND = [{ R: 3.10, cy: 2.51, k: 4.2 }, { R: 2.85, cy: 1.70, k: 5.2 }, { R: 8.895, cy: 8.24, k: .95 }], f3 = a => `vec3(${a.map(v => v.toFixed(3)).join()})`;
const NOISE = MAP_GLSL.match(/float mh21[^\n]*\nfloat mvn[^\n]*\n/)[0]; // the rest of the chart's helpers cannot run here
const VERT = (list, shade) => `${shade ? '#define SHADE' : ''}
precision highp float; uniform vec3 uSunD; precision highp int; attribute vec4 aT; uniform vec2 uO; uniform float uS; uniform vec3 uTT, uCo; uniform sampler2D uTH, uTS; uniform vec4 uRw[${NF}], uTown[${NT}]; uniform vec3 uRs[${NF}]; uniform vec4 uRf[${NF}]; varying vec2 vU, vM; varying vec3 vT, vW; varying vec2 vB; varying float vF;
  ${NOISE} ${GROWS}
  vec4 rnd(ivec2 c){ uvec4 v = uvec4(uint(c.x + 40000), uint(c.y + 40000), uint(c.x * 7 + c.y * 13 + 900000), 77u); v = v * 1664525u + 1013904223u; v.x += v.y * v.w; v.y += v.z * v.x; v.z += v.x * v.y; v.w += v.y * v.z; v ^= v >> 16u; v.x += v.y * v.w; v.y += v.z * v.x; v.z += v.x * v.y; v.w += v.y * v.z; return vec4(v >> 8u) / 16777216.; }
  vec3 dec(vec2 e){ vec2 q = vec2(e.x + e.y, e.x - e.y) * .5; return normalize(vec3(q.x, max(1. - abs(q.x) - abs(q.y), .02), q.y)); }
  void main(){ gl_Position = vec4(2., 2., 2., 1.); vec2 m; vec4 r, r2; float size = 1., kind = 0., grow = 1.;
    ${list ? `m = aT.xy; ivec2 c = ivec2(m); r = rnd(c); r2 = rnd(c + 7001); kind = aT.z; size = aT.w;`
    : `float st = aT.z; ivec2 c = ivec2(aT.xy + position.xy * st); r = rnd(c); r2 = rnd(c + 7001); vec2 at = vec2(c) + .5; m = transpose(LAT) * (at * ${W}.); if (m.x < 20. || m.y < 20. || m.x > uTT.z - 20. || m.y > uTT.z - 20.) return; vec2 mj = transpose(LAT) * ((at + (r.xy - .5) * .95) * ${W}.);`}
    float e = 1., lod = ${list ? '0.' : 'log2(st)'}; vec2 hs = textureLod(uTH, m / uTT.z, lod).rg; ${list ? '' : `if (hs.y < -20.) return;
    vec4 g = grows(m, hs.y, 0.); float pl = smoothstep(.40, .56, g.z), bare = max(textureLod(uTS, m / uTT.z, lod).b, 0.); bool open = false; bool beach = hs.y < 62. && uCo.y < .5 && (uCo.x > .5 || textureLod(uTH, m / uTT.z, 3.5).g < 70.) && r2.z < .55 && g.w > .5 && strip(m) > .5;
    if (pl > .5 && hs.y > 40.) { if (r.z > .95) return; kind = 2.; m += (r.xy - .5) * 1.6; } else { m = mj; hs = textureLod(uTH, m / uTT.z, lod).rg; g = grows(m, hs.y, 0.); float p = (uCo.x < .5 ? smoothstep(.30, .62, g.x) : g.x * 1.1 - .1) * (1. - bare); kind = r.w < .5 ? 0. : 1.;
      if (beach) { kind = 2.; open = true; } else if (r.z > p) { open = true; if (g.y < .35 || r2.w > .004 + .42 * smoothstep(.56, .70, mvn(m / 95. + 7.) * .55 + mvn(m / 260. + 3.) * .45) || bare > .3 || (uCo.x < .5 && uCo.y > 1.5)) return; size = .34 + .3 * r2.x; } else if (uCo.x + uCo.y < .5 && hs.y < 160. && r2.w < .10) kind = 2.; }
    if (hs.y < (kind > 1.5 ? 14. : 24.) + 5. * r2.y + 3. * uCo.x || strip(m) < .5) return; for (int i = 0; i < ${NT}; i++) { vec2 t = (m - uTown[i].xy) / max(uTown[i].z, 1.); if (uTown[i].z > 0. && max(abs(t.x), abs(t.y)) < 1. && townAt(i, t, 0.).g > .5) return; } if (uCo.x > .5 && uCo.y > .5) { size *= .30; if (kind > 1.5) return; }`}
    #ifdef SHADE
    ${list ? '' : 'if (!open) return;'}
    #endif
    vec3 o = vec3(m.x * uS + uO.x, hs.x * .1, m.y * uS + uO.y); o.y -= max(length(o.xz - cameraPosition.xz) - 400., 0.) * .0004; float D = length(o - cameraPosition) * 10.;
    ${list ? '' : `bool k1 = (c.x & 1) == 0 && (c.y & 1) == 0, k2 = (c.x & 3) == 0 && (c.y & 3) == 0; float a = smoothstep(${(NEAR * .62).toFixed(1)}, ${NEAR.toFixed(1)}, D), b = smoothstep(${(NEAR * 1.35).toFixed(1)}, ${(NEAR * 2.1).toFixed(1)}, D); grow = k2 ? 1. + .40 * a + .45 * b : k1 ? (1. + .40 * a) * (1. - b) : 1. - a; grow *= 1. - smoothstep(${(FAR * .72).toFixed(1)}, ${FAR.toFixed(1)}, D); if (grow < .03) return;`}
    vec3 K = kind < .5 ? ${f3([KIND[0].R, KIND[0].cy, KIND[0].k])} : kind < 1.5 ? ${f3([KIND[1].R, KIND[1].cy, KIND[1].k])} : ${f3([KIND[2].R, KIND[2].cy, KIND[2].k])}; float s = kind > 1.5 ? K.z * (.82 + .38 * r2.y) : K.z * (.62 + .62 * r2.y * r2.y + .3 * r.x); s *= size * grow * .1;
    o.y -= .12 * s; o.y += K.y * s; float th = r2.x * 6.2832, cs = cos(th), sn = sin(th); vec3 v = cameraPosition - o;
    #ifdef SHADE
    if (D > 1300.) return; v = uSunD; // the same photographs, taken from where the sun is, thrown along its rays onto the ground
    #endif
    v.y = max(v.y, .02 * length(v)); v = normalize(v); vec3 l = vec3(cs * v.x - sn * v.z, v.y, sn * v.x + cs * v.z);
    vec2 q = l.xz / (abs(l.x) + l.y + abs(l.z)), f = clamp(floor((vec2(q.x + q.y, q.x - q.y) * .5 + .5) * 7. + .5 + (r.zw - .5) * .35), 0., 7.); vec3 d = dec(f / 7. * 2. - 1.), up = d.y > .999 ? vec3(0., 0., -1.) : vec3(0., 1., 0.), x = normalize(cross(up, d)), y = cross(d, x); vec2 cn = ${list ? 'position.xy' : 'vec2(position.z < 1.5 ? -1. : 1., mod(position.z, 2.) < .5 ? -1. : 1.)'};
    vec3 p = (x * cn.x + y * cn.y) * K.x * s; p = vec3(cs * p.x + sn * p.z, p.y, -sn * p.x + cs * p.z); 
    #ifdef SHADE
    vec3 sn3 = uSunD / max(uSunD.y, .12); float gy = hs.x * .1; vec3 w3 = o + p; w3 -= sn3 * (w3.y - (o.y - K.y * s)); vec2 gm = (w3.xz - uO) / uS; w3.y = textureLod(uTH, gm / uTT.z, 0.).r * .1 - max(length(w3.xz - cameraPosition.xz) - 400., 0.) * .0004 + .03 + D * .00004; vW = w3; vF = .55 * (1. - smoothstep(700., 1300., D));
    #else
    vW = o + p + v * K.x * s * .35; vF = kind;
    #endif
    vU = vec2((f.x + cn.x * .5 + .5) / 8., (kind * 8. + 7. - f.y + .5 - cn.y * .5) / 24.); vB = vec2(cs, sn); vM = m;
    float w = r.y, br = kind > 1.5 ? .85 + .3 * r.w : .55 + .6 * r.w; vT = (kind > 1.5 ? vec3(.34, .37, .56) : vec3(.74 + .42 * w * w, 1.36 + .12 * w, 1.02 + .14 * r.x)) * br; if (uVk > .5 && kind < 1.5) { vec3 k = textureLod(uVM, m / uTT.z, 1.5).rgb; float sn = uCo.x < .5 ? seen(k) : 1.; k *= k * .5; if (uVk > 1.5) k = mix(vec3(.0225,.0370,.0150), k, sn); vT = (vec3(.86) + .20 * vec3(w, w * .6, r.x)) * br * clamp(k / vec3(.0225,.0370,.0150), .55, 1.7) * vec3(.80, 1.02, .92); } gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.); }`;
const FRAG = `precision highp float; uniform sampler2D tA, tN; uniform vec3 uSunD, uSunC, uTT, uCo; uniform float uHz; uniform vec4 uRw[${NF}]; uniform vec3 uRs[${NF}]; uniform vec4 uRf[${NF}]; varying vec2 vU, vM, vB; varying vec3 vT, vW; varying float vF; ${NOISE} ${GROWS} ${SKY}
  void main(){ vec4 a = texture2D(tA, vU, -.5); vec2 px = fwidth(vU) * vec2(1536., 4608.); if (a.a * (1. + .22 * max(0., log2(max(px.x, px.y)))) < .40) discard; vec3 c = pow(a.rgb, vec3(2.2)) * vT * 1.18, n = texture2D(tN, vU).rgb * 2. - 1.; if (vF > 1.5) { float g = dot(c, vec3(.30,.55,.15)); c = mix(vec3(g), c, .62) * vec3(.92,.90,1.0); } n = normalize(vec3(vB.x * n.x + vB.y * n.z, n.y + .35, -vB.y * n.x + vB.x * n.z)); vec3 V = cameraPosition - vW; float D = length(V); V /= D;
    float l = max(dot(n, uSunD) + .30, 0.) / 1.30, tr = pow(max(dot(-V, uSunD), 0.), 3.) * .5 + max(dot(-n, uSunD), 0.) * .22; vec3 col = c * (uSunC * 5.2 * (l + tr * vec3(.9, 1., .4)) * cloudy(vM) + vec3(.40,.54,.74) * (.6 + .4 * n.y) * 1.5); col = mix(hazeCol(-V), col, exp(-pow(D / uHz, 1.15))); gl_FragColor = vec4(col, 1.); }`;
const SHADE = `precision highp float; uniform sampler2D tA; varying vec2 vU; varying float vF; void main(){ float a = texture2D(tA, vU).a; if (a < .1) discard; gl_FragColor = vec4(.004, .010, .016, smoothstep(.1, .7, a) * vF); }`;
let trees = null, lone = null, under = []; const tiles = [], fr = new THREE.Frustum(), pm = new THREE.Matrix4(), ball = new THREE.Sphere();
/** the trees, sharing the ground's uniforms u; to be put in the scene once */
export function makeTrees(u) { const uni = { ...u, ...growU, tA, tN }, mat = l => new THREE.ShaderMaterial({ uniforms: uni, vertexShader: VERT(l), fragmentShader: FRAG, side: THREE.DoubleSide });
  const pos = [], idx = []; for (let j = 0; j < T; j++) for (let i = 0; i < T; i++) { const n = pos.length / 3; for (let k = 0; k < 4; k++) pos.push(i, j, k); idx.push(n, n + 2, n + 1, n + 1, n + 2, n + 3); } const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.setAttribute('aT', new THREE.InstancedBufferAttribute(new Float32Array(TMAX * 4), 4).setUsage(THREE.DynamicDrawUsage)); g.instanceCount = 0; trees = new THREE.Mesh(g, mat(false));
  const q = new THREE.PlaneGeometry(2, 2), h = new THREE.InstancedBufferGeometry(); h.index = q.index; h.setAttribute('position', q.attributes.position); h.setAttribute('aT', new THREE.InstancedBufferAttribute(new Float32Array(4096 * 4), 4)); h.instanceCount = 0; lone = new THREE.Mesh(h, mat(true)); under = [g, h].map((q, i) => { const m = new THREE.Mesh(q, new THREE.ShaderMaterial({ uniforms: uni, vertexShader: VERT(i === 1, true), fragmentShader: SHADE, side: THREE.DoubleSide, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 })); m.renderOrder = -2; return m; }); for (const m of [trees, lone, ...under]) { m.frustumCulled = false; m.visible = false; } if (put) setLone(put); put = null; return [trees, lone, ...under]; }
/** trees that stand where somebody put them (a town's gardens): [x, z, kind, size] */
let put = null; /* a base can be ready before the close-up view is: then they wait for makeTrees */ export function setLone(L) { if (!lone) { put = L; return; } const a = lone.geometry.attributes.aT; L.slice(0, 4096).forEach((v, i) => a.setXYZW(i, ...v)); a.needsUpdate = true; lone.geometry.instanceCount = Math.min(4096, L.length); }
/** once a frame: which squares of the lattice are in the picture, and how finely. s: scene units a metre; top: the highest ground (10 m) */
export function stepTrees(cam, on, ox, oz, s, side, top) { if (!trees) return; const x = (cam.position.x - ox) / s, z = (cam.position.z - oz) / s, y = cam.position.y * 10; trees.visible = on && y - top * 10 < FAR; lone.visible = on && y < 4000; under[0].visible = trees.visible && y < 1300; under[1].visible = lone.visible && y < 1300; if (!trees.visible) return; fr.setFromProjectionMatrix(pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)); tiles.length = 0;
  const u = .8 * x + .6 * z, v = -.6 * x + .8 * z, dy = Math.max(0, y - top * 10 - 40), far = [0, NEAR, NEAR * 2.1], S = T * W * 4; // LAT * m, as in the shader
  const go = (i, j, l) => { const w = T * W * (1 << l), a = i * w, b = j * w, d = Math.hypot(Math.max(a - u, 0, u - a - w), dy, Math.max(b - v, 0, v - b - w)); if (d > FAR) return; const cu = a + w / 2, cv = b + w / 2, mx = .8 * cu - .6 * cv, mz = .6 * cu + .8 * cv; if (mx < -w || mz < -w || mx > side + w || mz > side + w) return; ball.center.set(mx * s + ox, top / 2, mz * s + oz); ball.radius = w * .0708 + top / 2 + 3; if (!fr.intersectsSphere(ball)) return;
    if (l && d < far[l]) { for (const [p, q] of [[0, 0], [1, 0], [0, 1], [1, 1]]) go(i * 2 + p, j * 2 + q, l - 1); return; } if (tiles.length < TMAX) tiles.push([i * T * (1 << l), j * T * (1 << l), 1 << l, d]); };
  for (let j = Math.floor((v - FAR) / S); j <= (v + FAR) / S; j++) for (let i = Math.floor((u - FAR) / S); i <= (u + FAR) / S; i++) go(i, j, LEV - 1); tiles.sort((a, b) => a[3] - b[3]); const A = trees.geometry.attributes.aT; tiles.forEach((t, i) => A.setXYZW(i, ...t)); A.needsUpdate = true; trees.geometry.instanceCount = tiles.length; }
export const treeParts = () => [trees, lone, ...under].filter(Boolean);
