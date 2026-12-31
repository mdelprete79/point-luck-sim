// The sea of the close-up view: the carrier viewer's sea laid out on the map. The water stands still in the world and
// the ships move through it on any course at any speed, so what they do to it (foam, churned water, their own wave trains) is drawn
// from above into two pictures, a sharp one around the camera and a wide one, which the water then reads. Units: 10 m.
import * as THREE from 'three';
import { SKY, SUN, SUNCOL } from '../carrier/sky.js';
import { INSMOKE } from '../carrier/ao.js';
import { DOCKS, RIVER, SHOAL } from './terrain.js';
// The shore. The swell dies away toward the beach, so the water's edge stands still where the coast is (uTH, metres from it) and only the surf
// moves on it: rows of breakers that come in, run up the sand and slide back, by their own clock (uShore: seconds, never faster than life).
// How much of it there is: most where the open sea and the trade wind come in, little inside a reef, none in a harbour.
const SURF = `uniform vec2 uShore; uniform vec3 uTT; uniform float uPx; const float WAVE = 9., ROW = 34.;   // seconds from one breaker to the next, metres between them
  float hn(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float vnn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hn(i), hn(i + vec2(1., 0.)), f.x), mix(hn(i + vec2(0., 1.)), hn(i + vec2(1., 1.)), f.x), f.y); }
  // m: metres in the area, sd: metres inland, so: the same with its corners rounded off, pix: metres across a pixel, lace: broken foam. x: how much white, y: how much water lies there (0 dry sand, 1 deep)
  vec2 surfAt(vec2 m, float sd, float so, float pix, float lace, float open, float shoal){ float ph = uShore.x / WAVE + vnn(m / 210.) * 1.6 + vnn(m / 62. + 7.) * .5, id = floor(ph), f = ph - id, big = open * (.65 + .7 * hn(vec2(id - 1., 3.)));
    float up = f < .3 ? sin(f / .3 * 1.5708) : .5 + .5 * cos((f - .3) / .7 * 3.1416), far = smoothstep(1.5, 9., pix), run = (1.2 + 6.5 * big) * step(1.5, uShore.y), edge = 3. + (vnn(m / 26.) - .5) * 5. + (vnn(m / 7.) - .5) * 1.6, line = edge + run * (up - .35), d = line - sd;   // d: metres out from the edge of the water
    float wet = smoothstep(-pix * .5, pix * .5 + .3, d), deep = wet * mix(.42, 1., smoothstep(0., 5. + run * .6, d)), front = f < .34 ? 1. : 1. - smoothstep(.34, .8, f), w = 2.4 + 3.2 * big + pix * .8;
    float white = wet * (1. - smoothstep(w * .5, w * 1.6, d)) * mix(.40, 1., front) * smoothstep(.34, .52, lace + .22 * front - .16 * smoothstep(w * .3, w, d)) * (.70 + .30 * open);                                                   // the edge of the sheet as it runs up
    if (uShore.y > 1.5) white = max(white, wet * (1. - smoothstep(2., 6. + 9. * big, d)) * smoothstep(.56, .68, lace + .08 * front) * .8 * (1. - far) * (.3 + .7 * open));                         // the lace it leaves as it slides back
    if (uShore.y > 2.5 && open > .04) for (int k = 0; k < 4; k++) { float a = float(k), j = id + a, x = (a + 1. - f) * ROW, s = open * (.6 + .8 * hn(vec2(j, 3.))), o = edge - so - x, gone = smoothstep(.30, .62, vnn(vec2(j * 17.3, 0.) + m / 48.) + s * .42 - x / ROW * .10);   // the rows still coming in: a sharp front, foam trailing behind it, in lengths
      float tail = 3. + 9. * max(1. - x / ROW * .22, .1) * s + pix, b = smoothstep(-.8 - pix, .4, o) * exp(-max(o, 0.) / tail); white = max(white, shoal * b * gone * smoothstep(.62 - .42 * b, .74 - .34 * b, lace) * smoothstep(1.15, .5, x / (ROW * (1.6 + 2.2 * s))) * min(1., s * 2.)); }
    white = clamp(white, 0., 1.) * mix(1., .8, far); return vec2(white, max(deep, white)); }
  // how much surf a stretch of coast gets. g: the way inland; rf: how much reef lies off it
  float opens(vec2 g, float off, float rf){ return max(.16 * (1. - smoothstep(0., 90., off)), smoothstep(-60., -420., off) * (1. - .85 * smoothstep(.35, .8, rf))) * mix(.45, 1., smoothstep(-.6, .7, dot(normalize(g + 1e-4), vec2(-.977, .213)))); }
`;
const SHIP_V = 1.29, G = 0.981; // 25 knots; gravity (tens of metres)
const NW = 56, FULLV = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';
let r0 = 4201; const rr = () => (r0 = (r0 * 16807) % 2147483647) / 2147483647, gs = () => Math.sqrt(-2 * Math.log(rr() + 1e-9)) * Math.cos(6.2832 * rr());
function band(L, l0, l1, mss, spread, shape) {
  const ws = []; while (ws.length < NW) { const lam = l0 * Math.pow(l1 / l0, (ws.length + rr()) / NW), a = Math.PI + 0.25 + gs() * spread, k = L / lam, n = Math.round(Math.cos(a) * k), m = Math.round(Math.sin(a) * k); if (!n && !m) continue; const kx = 2 * Math.PI * n / L, kz = 2 * Math.PI * m / L, kk = Math.hypot(kx, kz); ws.push({ n, m, kk, e: shape(lam) * (0.4 + 1.2 * rr()), w: Math.sqrt(G * kk), p: rr() * 6.2832 }); }
  const sum = ws.reduce((v, w) => v + w.e, 0); for (const w of ws) w.s = Math.sqrt(2 * mss * w.e / sum); return { L, ws, u: ws.map(w => new THREE.Vector4(w.n, w.m, w.s, 0)), k: ws.map(w => w.kk), hs: Math.sqrt(ws.reduce((v, w) => v + (w.s / w.kk) ** 2 / 2, 0)) };
}
const tileMat = disp => new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, vertexShader: FULLV, uniforms: { uN: { value: null }, uK: { value: null } }, fragmentShader: `precision highp float; varying vec2 vUv; uniform vec4 uN[${NW}]; uniform float uK[${NW}];
  void main(){ vec3 D = vec3(0.); vec2 g = vec2(0.); float xx = 0., zz = 0., xz = 0.;
    for (int i = 0; i < ${NW}; i++) { vec4 w = uN[i]; vec2 d = normalize(w.xy); float ph = 6.2831853 * fract(dot(w.xy, vUv)) + w.w, c = cos(ph) * w.z, s = sin(ph) * w.z; ${disp ? 'D += vec3(-d.x * s, c, -d.y * s) / uK[i];' : 'g -= d * s; xx -= d.x * d.x * c; zz -= d.y * d.y * c; xz -= d.x * d.y * c;'} }
    ${disp ? 'gl_FragColor = vec4(D, 1.);' : 'const float Q = 1.15; vec2 sl = g / max(vec2(.35), 1. + Q * vec2(xx, zz)); gl_FragColor = vec4(sl, (1. + Q * xx) * (1. + Q * zz) - Q * Q * xz * xz, dot(sl, sl));'} }` });
// foam textures: R soft noise, G the lacework foam makes as it breaks up, B fine bubbles; tiling, with every size down to a pixel
function foamTex() {
  const N = 512, d = new Uint8Array(N * N * 4), H = (x, y, p, s) => { let h = ((x % p + p) % p) * 374761393 + ((y % p + p) % p) * 668265263 + s * 144269; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
  const vn = (x, y, p, s) => { const X = x * p, Y = y * p, i = Math.floor(X), j = Math.floor(Y); let f = X - i, g = Y - j; f = f * f * (3 - 2 * f); g = g * g * (3 - 2 * g); return (H(i, j, p, s) * (1 - f) + H(i + 1, j, p, s) * f) * (1 - g) + (H(i, j + 1, p, s) * (1 - f) + H(i + 1, j + 1, p, s) * f) * g; };
  const wo = (x, y, p, s) => { const X = x * p, Y = y * p, i = Math.floor(X), j = Math.floor(Y); let a = 9, b = 9; for (let q = -1; q < 2; q++) for (let w = -1; w < 2; w++) { const dx = i + q + H(i + q, j + w, p, s) - X, dy = j + w + H(i + q, j + w, p, s + 7) - Y, e = Math.hypot(dx, dy); if (e < a) { b = a; a = e; } else if (e < b) b = e; } return [a, b - a]; };
  for (let y = 0, o = 0; y < N; y++) for (let x = 0; x < N; x++, o += 4) { const u = x / N, v = y / N, n = vn(u, v, 5, 1) * 0.5 + vn(u, v, 11, 2) * 0.28 + vn(u, v, 23, 3) * 0.15 + vn(u, v, 47, 4) * 0.07, wu = u + (vn(u, v, 9, 5) - 0.5) * 0.09, wv = v + (vn(u, v, 9, 6) - 0.5) * 0.09, a = wo(wu, wv, 9, 11), b = wo(wu, wv, 22, 12), c = wo(u, v, 55, 13);
    d[o] = n * 255; d[o + 1] = 255 * Math.min(1, Math.max(0, 1 - a[1] * 2.1) * 0.55 + Math.max(0, 1 - b[1] * 2.2) * 0.33 + Math.max(0, 1 - c[1] * 2) * 0.16 + (n - 0.5) * 0.35); d[o + 2] = 255 * (Math.max(0, 1 - c[0] * 1.3) * 0.5 + vn(u, v, 120, 9) * 0.5); d[o + 3] = 255; }
  const t = new THREE.DataTexture(d, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 8; t.needsUpdate = true; return t;
}
const KX = [-150, 16], KZ = 62; // the patch of sea the ship's own waves are worked out for
const KELVIN = `precision highp float; varying vec2 vUv; uniform float uL; void main(){ float x = mix(${KX[0].toFixed(1)}, ${KX[1].toFixed(1)}, vUv.x), z = (vUv.y * 2. - 1.) * ${KZ.toFixed(1)}; const float k0 = ${(G / SHIP_V ** 2).toFixed(4)}; vec3 o = vec3(0.);
  for (int i = 0; i < 720; i++) { float th = -1.42 + 2.84 * (float(i) + .5) / 720., c = cos(th), k = k0 / (c * c), a = exp(-k * .55) / c; vec2 d = vec2(c, sin(th));
    for (int j = 0; j < 2; j++) { float s = -((x - (j == 0 ? uL * .907 : uL * -.89) ) * d.x + z * d.y), w = smoothstep(0., 2.2, s) * (j == 0 ? 1. : -.55); if (w == 0.) continue; float p = k * s; o += vec3(k * d * cos(p), sin(p)) * a * w; } }
  gl_FragColor = vec4(o * 2.84 / 720., 1.); }`;
export class Sea {
  constructor(renderer, U, { lite = false } = {}) {
    this.r = renderer; const eq = l => Math.exp(-(Math.max(0, Math.log(l / 7.5)) ** 2) * 2.2);
    this.b = [band(83, 2.4, 26, 0.0044, 0.5, eq), band(11.7, 0.5, 2.4, 0.0052, 0.75, () => 1), band(2.9, 0.12, 0.5, 0.0060, 1.0, () => 1)];
    const RT = (n, t = THREE.RepeatWrapping) => new THREE.WebGLRenderTarget(n, n, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: t, wrapT: t, anisotropy: 8 });
    const n = 256; this.slope = this.b.map(() => RT(n)); this.disp = RT(n); this.ms = tileMat(false); this.md = tileMat(true);
    this.q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.ms); this.q.frustumCulled = false; this.s = new THREE.Scene(); this.s.add(this.q); this.c = new THREE.Camera();
    this.kel = RT(lite ? 512 : 1024, THREE.ClampToEdgeWrapping); this.refl = new THREE.WebGLRenderTarget(lite ? 384 : 768, lite ? 384 : 768, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }); this.rc = new THREE.PerspectiveCamera(); this.tm = new THREE.Matrix4();
    const WS = lite ? 1024 : 2048; this.wk = [0, 1].map(() => { const t = new THREE.WebGLRenderTarget(WS, WS, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: 4 }); return t; });
    this.u = { ...U, uA: { value: this.slope[0].texture }, uB: { value: this.slope[1].texture }, uCC: { value: this.slope[2].texture }, uD: { value: this.disp.texture }, uK: { value: this.kel.texture }, uFoam: { value: foamTex() }, uOff: { value: [0, 0, 0].map(() => new THREE.Vector2()) }, uTime: { value: 0 }, uRefl: { value: this.refl.texture }, uTM: { value: this.tm }, uC: { value: new THREE.Vector2() }, uBase: { value: new THREE.Vector2() }, uWk0: { value: this.wk[0].texture }, uWk1: { value: this.wk[1].texture }, uW0: { value: new THREE.Vector3() }, uW1: { value: new THREE.Vector3() }, uHz: { value: 1500 }, uH: { value: 40 }, uLand: { value: null }, uLM: { value: new THREE.Vector3(0, 0, 0) }, uTH: { value: null }, uTR: { value: null }, uCo: { value: new THREE.Vector3() }, uTC: { value: new THREE.Vector4() }, uCalm: { value: new THREE.Vector4(0, 0, 1, 0) }, uShore: { value: new THREE.Vector2(0, 3) }, uTT: { value: new THREE.Vector3(1, 1, 1) }, uPx: { value: 0.001 }, uShad: { value: null }, uShM: { value: new THREE.Matrix4() }, uShOn: { value: 0 }, uGap: { value: .0002 } };
    const g = this.grid(lite), hs = this.b[0].hs.toFixed(4); this.hs = this.b[0].hs;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: `precision highp float; uniform sampler2D uD; uniform sampler2D uTH, uTR; uniform vec3 uCo; uniform vec4 uTC; uniform vec2 uOff[3], uC; uniform vec4 uCalm; uniform float uH; varying vec3 vW; varying vec2 vP; varying float vH;
      void main(){ float r = length(position.xz); vec2 p = position.xz + uC; float lod = max(0., log2(max(.35, max(r, uH) * .018) / ${(83 / n).toFixed(4)})); vec3 D = textureLod(uD, p / 83. + uOff[0], lod).xyz * (1. - smoothstep(900., 1800., max(r, uH))); D.xz *= 1.15; D *= 1. - uCalm.w * (1. - smoothstep(uCalm.z * .8, uCalm.z, length(p - uCalm.xy))); vec2 tq = p * uTC.zw + uTC.xy; if (uTC.z > 0. && all(greaterThan(tq, vec2(0.))) && all(lessThan(tq, vec2(1.)))) D *= smoothstep(12., 240., -textureLod(uTH, tq, 0.).g) * (uCo.z > .5 ? 1. - .75 * smoothstep(.3, .8, textureLod(uTR, tq, 4.).r) : 1.);   // calm toward the beach, and inside a reef
        vP = p; vH = D.y; vec3 w = vec3(p.x + D.x, D.y - max(r - 400., 0.) * .0004, p.y + D.z); vW = w; gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.); }`,
      fragmentShader: `precision highp float; varying vec3 vW; varying vec2 vP; varying float vH; uniform vec4 uCalm; uniform float uH; uniform sampler2D uA, uB, uCC, uFoam, uRefl, uShad, uWk0, uWk1, uLand, uTH; uniform vec4 uTC; uniform vec2 uOff[3], uBase; uniform vec3 uW0, uW1, uLM; uniform float uTime, uShOn, uHz; uniform mat4 uTM, uShM; uniform vec3 uSunD, uSunC; uniform float uDisc;
      ${SHOAL} ${SKY} ${DOCKS} ${SURF} ${RIVER}
      ${INSMOKE} uniform mat4 uSmM; uniform float uGap; /* what lies between a hull and her shadow on the water */
      #include <packing>
      float sq(float x){ return x * x; }
      float shadow(vec3 p){ if (uShOn < .5) return 1.; vec4 q = uShM * vec4(p, 1.); vec3 c = q.xyz / q.w; if (any(lessThan(c.xy, vec2(.002))) || any(greaterThan(c.xy, vec2(.998)))) return 1.; float s = 0.; for (int i = 0; i < 8; i++) { float a = float(i) * 2.4, r = .0009 * sqrt(float(i) + .5); s += step(c.z - uGap, unpackRGBAToDepth(texture2D(uShad, c.xy + vec2(cos(a), sin(a)) * r))); } return s / 8.; }
      // what the ships do to the water: x white foam, y water full of air, zw the slopes of their own waves
      vec4 wakes(vec2 p){ vec2 a = (p - uW0.xy) * vec2(uW0.z, -uW0.z) + .5, b = (p - uW1.xy) * vec2(uW1.z, -uW1.z) + .5; vec2 e = abs(a - .5), f = abs(b - .5); float k = 1. - smoothstep(.44, .495, max(e.x, e.y)), q = 1. - smoothstep(.44, .495, max(f.x, f.y)); return texture2D(uWk0, a) * k + texture2D(uWk1, b) * (1. - k) * q; }
      void main(){ vec3 V = cameraPosition - vW; float dist = length(V); V /= dist; vec2 p = vP, P = vP + uBase; float open = 1., reef = 0., surf = 0., near = 0., mud = 0., sd = -999.; vec2 rr = vec2(0.), sf = vec2(0., 1.); vec2 tq = p * uTC.zw + uTC.xy; if (uTC.z > 0. && all(greaterThan(tq, vec2(0.))) && all(lessThan(tq, vec2(1.)))) { if (inDock(tq)) discard; sd = textureLod(uTH, tq, lv(0.)).g; if (sd > 15.) discard; near = 1. - smoothstep(12., 240., -sd);
        float rn = texture2D(uFoam, P * .021).r - .5; if (uCo.z > .5) { rr = textureLod(uTR, tq, lv(0.)).rg; vec2 ra = textureLod(uTR, tq, lv(4.5)).rg; surf = smoothstep(.10, .24, rr.y) * (1. - smoothstep(.30, .55, rr.y)) * (1. - smoothstep(.12, .34, ra.x)) * smoothstep(.05, .13, abs(rr.y - textureLod(uTR, tq, lv(3.)).g)); rr = clamp(rr + rn * .10 * rr, 0., 1.); } else reef = 1. - smoothstep(20., 330., -sd + rn * 190.); } else if (uLM.z > 0.) { vec2 l = (p - uLM.xy) * vec2(uLM.z, -uLM.z) + .5; if (all(greaterThan(l, vec2(0.))) && all(lessThan(l, vec2(1.)))) open = 1. - smoothstep(.35, .65, texture2D(uLand, l).r); if (open < .02) discard; }
        if (near > .01) { vec2 m = tq * uTT.z; float pix = max(dist * uPx * 14., .05), e = 60. / uTT.z, off = textureLod(uTH, tq, lv(5.)).g, rf = uCo.z > .5 ? textureLod(uTR, tq, lv(4.)).r : 0.; vec2 g = vec2(textureLod(uTH, tq + vec2(e, 0.), lv(2.)).g - textureLod(uTH, tq - vec2(e, 0.), lv(2.)).g, textureLod(uTH, tq + vec2(0., e), lv(2.)).g - textureLod(uTH, tq - vec2(0., e), lv(2.)).g);
          float lc = texture2D(uFoam, m * .031).g * .45 + texture2D(uFoam, m * .013 + .4).g * .30 + texture2D(uFoam, m * .097).g * .25; float ow = opens(g, off, rf) * (1. - uCalm.w * (1. - smoothstep(uCalm.z * .8, uCalm.z, length(p - uCalm.xy)))); float rv = inland(tq); mud = uCo.x + uCo.z > .5 ? 0. : max(smoothstep(6., 36., textureLod(uTH, tq, lv(3.5)).g), smoothstep(45., 90., textureLod(uTH, tq, lv(4.6)).g)); surf *= 1. - .7 * near; ow *= 1. - mud; /* mud: water shut in by land takes the colour of the rivers, fully so wherever inland() can find one, so the two meet unseen */ sf = surfAt(m, sd, mix(sd, textureLod(uTH, tq, lv(2.3)).g, smoothstep(2., 30., -sd)), pix, lc, ow, uCo.z > .5 ? smoothstep(.22, .55, rr.x) : 1.); sf.y *= 1. - smoothstep(.03, .5, rv); /* thins out over a river's own water */ }
        vec4 A = texture2D(uA, p / 83. + uOff[0]), B = texture2D(uB, p / 11.7 + uOff[1]), C = texture2D(uCC, p / 2.9 + uOff[2]), C2 = texture2D(uCC, mat2(.8,.6,-.6,.8) * P / 11.3 + .31);
        { float q = (1. - uCalm.w * (1. - smoothstep(uCalm.z * .8, uCalm.z, length(p - uCalm.xy)))) * (1. - .8 * near), s = sqrt(q); A.xy *= q; A.w *= q * q; A.z = mix(1., A.z, q); B.xy *= s; B.w *= q; B.z = mix(1., B.z, s); C.xy *= s; C.w *= q; C2.xy *= s; C2.w *= q; }   // sheltered water: a harbour, a lagoon
        float n0 = texture2D(uFoam, P * .0032 + uTime * .0006).r, gust = .62 + .78 * smoothstep(.28, .72, n0);            // cat's paws: patches of rougher and smoother water
        vec4 W = wakes(p); vec4 K = vec4(W.zw, 0., 0.);
        vec2 sl = A.xy + (B.xy * gust + C2.xy * .55) + C.xy * gust * .9 + K.xy; float J = A.z + (B.z - 1.) * .8;
        float var = .0062 * gust + .5 * (max(A.w - dot(A.xy, A.xy), 0.) + gust * gust * (max(B.w - dot(B.xy, B.xy), 0.) + .8 * max(C.w - dot(C.xy, C.xy), 0.)) + .3 * max(C2.w - dot(C2.xy, C2.xy), 0.));
        vec4 f1 = texture2D(uFoam, P * .085), f2 = texture2D(uFoam, P * .31 + sl * .05), f3 = texture2D(uFoam, P * 1.13); float lace = f1.g * .42 + f2.g * .38 + f3.g * .2 + (f3.b - .5) * .12, nn = f1.r * .5 + f2.r * .5;
        vec2 w = min(W.xy, vec2(1.2, 1.));
        float fold = smoothstep(.60, .18, J - (gust - 1.) * .30), cap = fold * smoothstep(.30, .62, lace + fold * .28);                // whitecaps where the crests fold over
        float trail = smoothstep(.86, .45, J) * smoothstep(.56, .70, lace) * smoothstep(1.02, 1.3, gust) * .35;                       // the thin streaks they leave
        float dn = clamp(w.x, 0., 1.2), foam = smoothstep(1.02 - dn, 1.28 - dn * .72, lace * .82 + .12 + dn * .10) * smoothstep(0.02, .12, dn); foam = clamp(max(foam, max(cap, trail)), 0., 1.); foam = max(foam, surf * smoothstep(.40, .62, lace + .16 * sin(uTime * .55 + P.x * .05 + P.y * .04)));   // breakers on the outer edge of a reef
        foam = max(foam, sf.x);
        sl *= 1. - .35 * w.y; sl += (vec2(f2.r, f1.r) - .5) * .5 * w.y + (vec2(f3.r, f3.b) - .5) * .35 * foam;                       // the wake is flat but churned
        vec3 N = normalize(vec3(-sl.x, 1., -sl.y)); float nv = min(dot(N, V), 1.); /* rounding takes it past 1 where the water faces the eye squarely, and pow() of less than nothing is no number */ if (nv < .03) { N = normalize(N + V * (.03 - nv + .01)); nv = clamp(dot(N, V), .02, 1.); }
        float sg = sqrt(var), F = .02 + .98 * pow(1. - nv, 5. * exp(-2.69 * sg)) / (1. + 22.7 * pow(sg, 1.5)); float cn = texture2D(uFoam, P * .00062 + vec2(uTime * .00012, .3)).r * .7 + texture2D(uFoam, P * .0019 + vec2(uTime * .0003, .7)).r * .3, cs = 1. - .55 * smoothstep(.52, .66, cn) * (1. - .75 * smoothstep(350., 1300., uH)); float sh = shadow(vW) * cs * inSmoke((uSmM * vec4(vW, 1.)).xyz), sunlit = mix(.12, 1., sh);   // the clouds' own shadows, out beyond the ship
        vec3 R = reflect(-V, N); R.y = abs(R.y) + sg * .22; R = normalize(R); vec3 sky = skyMap(R, clamp(4.2 + sg * 10., 4.2, 6.)); sky *= mix(vec3(.80,.90,1.), vec3(.74,.80,.86), smoothstep(.25, .9, F));
        vec4 rq = uTM * vec4(vW.x, 0., vW.z, 1.); vec2 ru = rq.xy / rq.w; vec3 vd = normalize(vec3(V.x, 0., V.z)); float along = dot(sl, vd.xz), across = dot(sl, vec2(vd.z, -vd.x)); float per = clamp(26. / dist, .1, 1.);
        vec4 m = vec4(0.); if (rq.w > 0. && ru.x > 0. && ru.x < 1. && ru.y > 0. && ru.y < 1.) { for (int i = 0; i < 5; i++) { float o = (float(i) - 2.) * .5; m += texture2D(uRefl, ru + vec2(across * .16, along * .42 + o * sg * .42) * per, .8 + sg * 8.); } m /= 5.; } sky = mix(sky, m.rgb / max(m.a, .001), m.a * .96);
        vec3 hz = hazeCol(-V); float ld = max(dot(N, uSunD), 0.);
        vec3 deep = vec3(.0035,.0290,.0680) * (.35 + .65 * sunlit) * (1. + 1.2 * dot(sl, -uSunD.xz)); float thin = max(vH / ${hs}, 0.);
        vec3 body = deep + vec3(.004,.052,.056) * (pow(max(dot(-V, normalize(uSunD + N * .35)), 0.), 3.) * 1.5 + .16) * smoothstep(.2, 2.6, thin + .5 * (B.w * 30.)) * sunlit;
        body = mix(body, vec3(.040,.235,.265) * (.30 + .70 * sunlit), clamp(w.y * .62 + foam * .15, 0., .8));                         // bubbles under the surface turn it pale green
        if (reef > 0.) body = mix(body, mix(vec3(.012,.150,.165), vec3(.10,.25,.20), smoothstep(.72, 1., reef)) * (.72 + .5 * smoothstep(.35, .65, texture2D(uFoam, P * .013).r)) * (.35 + .65 * sunlit), reef * .85);   // shallows over the reef
        if (max(rr.x, rr.y) > .01) body = mix(body, shoal(rr) * (.90 + .20 * smoothstep(.36, .64, texture2D(uFoam, mat2(.83,.56,-.56,.83) * P * .0119).r * .5 + texture2D(uFoam, mat2(.42,-.91,.91,.42) * P * .0047).r * .3 + texture2D(uFoam, P * .0017).r * .2)) * (.30 + .70 * sunlit), smoothstep(.02, .32, max(rr.x, rr.y)) * .94);
        body = mix(body, vec3(.088,.143,.082) * (.30 + .70 * sunlit), mud);
        vec3 c = body * (1. - F) + sky * F;
        vec3 H = normalize(uSunD + V); vec2 e = -H.xz / H.y - sl; float s2 = var * 1.15 + .0010, Dg = exp(-dot(e, e) / (2. * s2)) / (6.2832 * s2), Fs = .02 + .98 * pow(1. - clamp(dot(H, V), 0., 1.), 5.);
        c += uSunC * min(7., 1.25 * Fs * Dg / (4. * max(nv, .06) * pow(H.y, 4.))) * sh * (1. - foam);
        vec3 fc = (uSunC * 1.02 * (.35 + .65 * ld) * sunlit + vec3(.26,.33,.42)) * (.62 + .46 * lace) * (.86 + .2 * f3.b); c = mix(c, fc, foam * .92);
        c = mix(hz, c, exp(-pow(dist / uHz, 1.25))); gl_FragColor = vec4(c, sf.y);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`, transparent: true })); this.mesh.frustumCulled = false; this.mesh.renderOrder = -5; this.wakeInit(lite);
  }
  grid(lite) { const R = [0]; let r = 0, d = lite ? 0.5 : 0.32; while (r < 30000) { r += d; R.push(r); d = Math.max(d, r < 46 ? 0 : r * (lite ? 0.036 : 0.024)); } const S = lite ? 288 : 448, pos = new Float32Array(R.length * S * 3), idx = new Uint32Array((R.length - 1) * S * 6); let o = 0, q = 0;
    for (const x of R) for (let j = 0; j < S; j++) { const a = j / S * 2 * Math.PI; pos[o++] = Math.cos(a) * x; pos[o++] = 0; pos[o++] = Math.sin(a) * x; }
    for (let i = 0; i < R.length - 1; i++) for (let j = 0; j < S; j++) { const a = i * S + j, b = i * S + (j + 1) % S, c = a + S, e = b + S; idx[q++] = a; idx[q++] = b; idx[q++] = c; idx[q++] = b; idx[q++] = e; idx[q++] = c; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(new THREE.BufferAttribute(idx, 1)); return g; }
  // the ships' own marks on the water, drawn from straight above: a ribbon along each ship's track, and a patch around each hull with
  // the water thrown off her bow and her wave train (its pattern stretches with the square of her speed)
  wakeInit(lite) {
    const m = new THREE.ShaderMaterial({ vertexShader: FULLV, fragmentShader: KELVIN, uniforms: { uL: { value: 11.7 } }, depthTest: false, depthWrite: false }); this.pass(m, this.kel); m.dispose();
    this.wc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 10); this.wc.up.set(0, 0, -1); this.wc.position.y = 5; this.wc.lookAt(0, 0, 0); this.wsc = new THREE.Scene();
    const add = { transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor }, MR = lite ? 6000 : 14000, G0 = new THREE.BufferGeometry(); this.MR = MR;
    for (const [k, n] of [['position', 3], ['aT', 4]]) G0.setAttribute(k, new THREE.BufferAttribute(new Float32Array(MR * n), n).setUsage(THREE.DynamicDrawUsage)); const ix = new Uint32Array(MR * 3); G0.setIndex(new THREE.BufferAttribute(ix, 1).setUsage(THREE.DynamicDrawUsage)); this.rib = G0;
    const N2 = 'uniform sampler2D uFoam;', nz = 'vec2 P = vW + uBase; float nn = texture2D(uFoam, P * .085).r * .5 + texture2D(uFoam, P * .31).r * .5, wob = nn - .5;';
    const a = new THREE.Mesh(G0, new THREE.ShaderMaterial({ ...add, uniforms: this.u, vertexShader: 'attribute vec4 aT; varying vec4 vT; varying vec2 vW; void main(){ vT = aT; vW = position.xz; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }',
      fragmentShader: `precision highp float; varying vec4 vT; varying vec2 vW; uniform vec2 uBase; ${N2} float sq(float x){ return x * x; }
      void main(){ ${nz} float u = max(vT.x, 0.), hb = vT.z, L = hb * 9., k = vT.w, ww = hb * (.86 + .5 * (1. - exp(-u / 6.))) + u * .030, z = abs(vT.y) * (ww * 1.5 + .25);
        float track = smoothstep(ww * 1.15, ww * .55, z + wob * .7 * min(1., hb)); float dens = track * (exp(-u / (L * .28)) * .55 + exp(-u / (L * 2.4)) * .44 + exp(-u / (L * 11.)) * .20);
        float edge = exp(-sq((z - ww * .98 - wob * .6) / (.14 + u * .012))) * exp(-u / (L * 2.4)) * .5; gl_FragColor = vec4(max(dens, edge) * k, track * (.85 * exp(-u / (L * 1.6)) + .35 * exp(-u / (L * 7.))) * k, 0., 0.); }` })); a.frustumCulled = false; this.wsc.add(a);
    const q = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), G1 = new THREE.InstancedBufferGeometry(); G1.index = q.index; G1.setAttribute('position', q.attributes.position); this.hA = new THREE.InstancedBufferAttribute(new Float32Array(96 * 4), 4); this.hB = new THREE.InstancedBufferAttribute(new Float32Array(96 * 4), 4); G1.setAttribute('aA', this.hA); G1.setAttribute('aB', this.hB); G1.instanceCount = 0; this.hull = G1;
    const b = new THREE.Mesh(G1, new THREE.ShaderMaterial({ ...add, uniforms: this.u, vertexShader: `attribute vec4 aA, aB; varying vec2 vQ, vW; varying vec4 vS; varying vec2 vD; void main(){ float s = aB.w, x0 = min(-aB.x - 2., ${KX[0].toFixed(1)} * s), x1 = aB.x + 3., z = max(${KZ.toFixed(1)} * s, aB.x * 1.2 + 6.); vec2 q = vec2(mix(x0, x1, position.x + .5), position.z * 2. * z); vQ = q; vS = aB; vD = vec2(cos(aA.z), sin(aA.z)); vec2 w = aA.xy + vec2(q.x * vD.x - q.y * vD.y, q.x * vD.y + q.y * vD.x); vW = w; gl_Position = projectionMatrix * viewMatrix * vec4(w.x, 0., w.y, 1.); }`,
      fragmentShader: `precision highp float; varying vec2 vQ, vW, vD; varying vec4 vS; uniform sampler2D uK; uniform vec2 uBase; ${N2} float sq(float x){ return x * x; }
      void main(){ ${nz} float L = vS.x, hb = vS.y, k = vS.z, x = vQ.x, nz = abs(vQ.y), s = L * .955 - x, u = max(-x - L * .95, 0.); vec2 o = vec2(0.);
        if (x > -L * 1.5 && nz < 6. + L * 1.2) { float hull = hb * (1. - pow(1. - clamp(s / (L * .75), 0., 1.), 2.2)) * (1. - pow(clamp((-x - L * .45) / (L * .53), 0., 1.), 2.6) * .9), d = nz - hull, fast = smoothstep(.36, 1.25, vS.w);
          float side = smoothstep(-.15, .25, s) * (1. - smoothstep(0., L * .12, u)) * exp(-sq(max(d, 0.) / (.12 + hb * .14 + max(s, 0.) * .050 * fast))) * (.70 + .5 * exp(-s / (L * .35)) + .22 * fast);
          float c = hb * .35 + max(s, 0.) * .27, w = .14 + max(s, 0.) * mix(.035, .055, fast), arm = exp(-sq((nz - c - wob * .5) / w)) * smoothstep(0., .8, s) * exp(-s / (L * mix(.72, 1.15, fast))) * 1.2;
          float in1 = smoothstep(c + .2, c - .3, nz) * smoothstep(.3, 2., s) * exp(-s / (L * mix(.8, 1.2, fast))) * mix(.46, .66, fast); o = vec2(max(max(side, arm), in1), max(side, in1 * 1.4) * .6); }
        vec2 kq = vec2(x + (11.7 - L) , vQ.y) / vS.w, uv = vec2((kq.x - ${KX[0].toFixed(1)}) / ${(KX[1] - KX[0]).toFixed(1)}, kq.y / ${(2 * KZ).toFixed(1)} + .5); vec2 e = smoothstep(vec2(0.), vec2(.12, .06), uv) * smoothstep(vec2(0.), vec2(.02, .06), 1. - uv), g = texture2D(uK, uv).xy * .11 * k * e.x * e.y;
        gl_FragColor = vec4(o * k, g.x * vD.x - g.y * vD.y, g.x * vD.y + g.y * vD.x); }` })); b.frustumCulled = false; this.wsc.add(b);
  }
  // ships: [{ x, z, th, L, hb, kn, hist: [x, z, ...] newest first }], lines: [{ x0, z0, x1, z1, w, k }] (torpedo tracks), all in scene units
  wakes(ships, lines, cx, cz, half) {
    const P = this.rib.attributes.position.array, A = this.rib.attributes.aT.array, I = this.rib.index.array; let n = 0, m = 0, h = 0;
    const strip = (pts, hb, k, u0) => { let u = u0; const c = pts.length / 2; if (c < 2 || n + c * 2 > this.MR) return; const first = n;
      for (let i = 0; i < c; i++) { const a = Math.max(0, i - 1) * 2, b = Math.min(c - 1, i + 1) * 2; let dx = pts[a] - pts[b], dz = pts[a + 1] - pts[b + 1]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l; if (i) u += Math.hypot(pts[i * 2] - pts[i * 2 - 2], pts[i * 2 + 1] - pts[i * 2 - 1]);
        const ww = hb * (0.86 + 0.5 * (1 - Math.exp(-u / 6))) + u * 0.03, w = ww * 1.5 + 0.25, kk = k * (1 - Math.max(0, (i / (c - 1) - 0.75) * 4)); for (const s of [-1, 1]) { P.set([pts[i * 2] - dz * w * s, 0, pts[i * 2 + 1] + dx * w * s], n * 3); A.set([u, s, hb, kk], n * 4); n++; } if (i < c - 1) { const q = first + i * 2; I.set([q, q + 1, q + 2, q + 1, q + 3, q + 2], m); m += 6; } } };
    for (const s of ships) { const k = Math.max(0, Math.min(1.15, (s.kn - 4) / 21)) * (1 - (s.far || 0)) + (s.far || 0) * Math.min(1.5, s.kn / 11); if (k < 0.02) continue; /* from high up the wake is what gives a ship away */ const v = (s.kn / 25) ** 2; if (h < 96) { this.hA.array.set([s.x, s.z, s.th, 0], h * 4); this.hB.array.set([s.L, s.hb, k * (1 - 0.9 * (s.far || 0)), Math.max(0.12, v)], h * 4); h++; } strip(s.hist, s.hb, k, 0); }
    for (const l of lines) strip(l.pts, l.w, l.k, 0.5);
    this.rib.setDrawRange(0, m); this.hull.instanceCount = h; for (const a of [this.rib.attributes.position, this.rib.attributes.aT, this.rib.index, this.hA, this.hB]) a.needsUpdate = true;
    const r = this.r, ca = r.getClearAlpha(), cc = r.getClearColor(new THREE.Color()), ac = r.autoClear; r.setClearColor(0, 0); r.autoClear = true;
    [half, half * 8].forEach((H, i) => { const px = 2 * H / this.wk[i].width, x = Math.round(cx / px) * px, z = Math.round(cz / px) * px, c = this.wc; c.left = -H; c.right = H; c.top = H; c.bottom = -H; c.position.set(x, 5, z); c.updateProjectionMatrix(); c.updateMatrixWorld(); this.u[i ? 'uW1' : 'uW0'].value.set(x, z, 1 / (2 * H)); r.setRenderTarget(this.wk[i]); r.render(this.wsc, c); }); r.setRenderTarget(null); r.setClearColor(cc, ca); r.autoClear = ac;
  }
  pass(m, rt) { this.q.material = m; this.r.setRenderTarget(rt); this.r.render(this.s, this.c); this.r.setRenderTarget(null); }
  // height of the long waves at a point, for the ships to ride
  height(x, z) { let h = 0; for (const w of this.b[0].ws) h += Math.cos(6.283185307 * (w.n * x + w.m * z) / 83 + w.ph) * w.s / w.kk; return h; }
  // t: the sea's clock; (bx, bz): where the scene's origin lies in the world, so the waves stay put when the origin is moved
  step(t, bx, bz) { const fr = v => v - Math.floor(v); this.u.uTime.value = t; this.u.uBase.value.set(bx % 4000, bz % 4000); this.b.forEach((b, i) => { const ox = fr(bx / b.L), oz = fr(bz / b.L); this.u.uOff.value[i].set(ox, oz); b.ws.forEach((w, j) => { w.pt = (w.p - w.w * t) % 6.283185307; w.ph = w.pt + 6.283185307 * fr(w.n * ox + w.m * oz); b.u[j].w = w.pt; }); }); }
  render(scene, cam, sun, hide, mirror) {
    this.u.uC.value.set(cam.position.x, cam.position.z); this.u.uH.value = cam.position.y;
    this.b.forEach((b, i) => { for (const m of i ? [this.ms] : [this.ms, this.md]) { m.uniforms.uN.value = b.u; m.uniforms.uK.value = b.k; m.uniformsNeedUpdate = true; this.pass(m, m === this.md ? this.disp : this.slope[i]); } });
    this.u.uShOn.value = 0; if (sun.userData.on && sun.shadow.map) { this.u.uShad.value = sun.shadow.map.texture; this.u.uShM.value.copy(sun.shadow.matrix); this.u.uShOn.value = 1; }
    if (!mirror) { this.tm.makeScale(0, 0, 0); return; }
    // the ships' mirror image: drawn from below the surface, ships only
    const rc = this.rc, r = this.r, tg = cam.userData.target; rc.fov = cam.fov; rc.aspect = cam.aspect; rc.near = 1; rc.far = 700; rc.updateProjectionMatrix(); rc.position.set(cam.position.x, -cam.position.y, cam.position.z); rc.up.set(0, -1, 0); rc.lookAt(tg.x, -tg.y, tg.z); rc.updateMatrixWorld();
    this.tm.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(rc.projectionMatrix).multiply(rc.matrixWorldInverse);
    const vis = hide.map(o => o.visible); hide.forEach(o => { o.visible = false; }); this.mesh.visible = false; const au = r.shadowMap.autoUpdate; cutAt(rc); r.shadowMap.autoUpdate = false; const ca = r.getClearAlpha(); r.setClearAlpha(0); r.setRenderTarget(this.refl); r.clear(); r.render(scene, rc); r.setRenderTarget(null); r.setClearAlpha(ca); r.shadowMap.autoUpdate = au; this.mesh.visible = true; hide.forEach((o, i) => { o.visible = vis[i]; });
  }
}
// nothing under the water belongs in the mirror: the near plane of its camera is laid along the surface (as in three's Reflector). Clipping planes would do it too, but with them on
// every material in the picture has to build a second program, and the view stood still for a second the first time it came inside 4 km
const CLIP = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0.02), cpl = new THREE.Plane(), c4 = new THREE.Vector4(), q4 = new THREE.Vector4();
function cutAt(c) { const p = c.projectionMatrix.elements; cpl.copy(CLIP).applyMatrix4(c.matrixWorldInverse); c4.set(cpl.normal.x, cpl.normal.y, cpl.normal.z, cpl.constant); q4.set((Math.sign(c4.x) + p[8]) / p[0], (Math.sign(c4.y) + p[9]) / p[5], -1, (1 + p[10]) / p[14]); c4.multiplyScalar(2 / c4.dot(q4)); p[2] = c4.x; p[6] = c4.y; p[10] = c4.z + 1; p[14] = c4.w; c.projectionMatrixInverse.copy(c.projectionMatrix).invert(); }
