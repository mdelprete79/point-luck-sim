// Ship and plane miniatures, ported from the battle demo. Units: 1 = 100 m, ships drawn 10x oversize.
import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { fittings } from './fittings.js';
import { shapes, gunHouse, letGo } from './shapes.js';
import { warParts, turret as bigTurret, jpHouse, type89, shield12, shield15 } from './warparts.js';
import { house38 } from './arms.js';
import { kaHull, surveyParts } from './survey.js';
import { PLANS } from './plans.js';
import { BOAT, boatParts } from './boats.js';
import { floatSkin } from './floats.js';
let renderer = { capabilities: { getMaxAnisotropy: () => 4 } };
export function initShips(r) { renderer = r; }
function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat); }
  return letGo(t);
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
// ---------- what paint and planks are really like, close by ----------
// Two photographs (tools/bake/trees/coat.py: painted steel, deck planks) in the squares land/veg.webp leaves free, so they take no graphics memory: view/close.js hands them over. Until they are there, and on phones
// (COAT.lite), the same rules run without them. Where a ship is worn is read off period photographs, named in docs/SOURCES.md. Everything is measured in the ship's own coordinates and gone before it is finer than the picture's points
export const COAT = { uVeg: { value: null }, lite: false };
const COAT_GLSL = `uniform vec4 uHw, uSt, uDk;
#ifdef SHIP_FLYJP
uniform vec4 uLf[3];
#endif
 uniform mat3 normalMatrix; float wS = 0.; vec3 wG = vec3(0.); // wS: rougher or smoother than the paint; wG: how the plate slopes
#ifndef COAT_LITE
uniform sampler2DArray uVeg;
float snap(float k, vec2 m, vec2 x, vec2 y) { return textureSize(uVeg, 0).x < 2 ? 0. : textureGrad(uVeg, vec3(m, k), x, y).a * 4. - 2.; }
#else
float snap(float k, vec2 m, vec2 x, vec2 y) { return 0.; }
#endif
float cover(float d, float w, float f) { return clamp((w + f * .5 - abs(d)) / max(f, 1e-5), 0., min(1., 2. * w / max(f, 1e-5))); }   // a line w to either side, as much of it as falls in a point of the picture
float steel(vec3 P, vec3 a, vec3 X, vec3 Y) {   // 2.5 m of plate, laid afresh in every patch so that it never repeats
  vec2 m = a.y > .7 ? P.xz : a.z >= a.x ? P.xy : P.zy, x = a.y > .7 ? X.xz : a.z >= a.x ? X.xy : X.zy, y = a.y > .7 ? Y.xz : a.z >= a.x ? Y.xy : Y.zy; m.y = -m.y; x.y = -x.y; y.y = -y.y;
  if (max(length(x), length(y)) > .06) return 0.; float q = wn3(P * 3.1 + 7.) * 6., i = floor(q), f = smoothstep(.3, .7, q - i), v = 0.; x *= 4.; y *= 4.; m *= 4.;
  if (f < 1.) v = (1. - f) * snap(5., m + fract(sin(vec2(3.17, 7.31) * i + 1.7) * 437.5), x, y); if (f > 0.) v += f * snap(5., m + fract(sin(vec2(3.17, 7.31) * (i + 1.) + 1.7) * 437.5), x, y); return v; }
// planks six inches wide: q.x across them, q.y along. Each board is dealt one of the five in the photograph and a shade of its own. Back: grain, shade, gap, and how rounded its edges are
vec4 planks(vec2 q, vec2 x, vec2 y) { float k = q.x / .0152, i = floor(k), u = k - i, b = q.y / .52 + wh1(i) * 7., j = floor(b), h = wh1(i * 1.7 + j * 31.3), fw = (abs(x.x) + abs(y.x)) / .0152, fz = abs(x.y) + abs(y.y);
  float gap = max(cover(min(u, 1. - u), .055, fw), cover(min(b - j, 1. - b + j) * .52, .0004, fz)), g = fw > 3. ? 0. : snap(6., vec2((floor(h * 4.99) + u) * .2, q.y / .13 + h * 17.), vec2(x.x / .076, x.y / .13), vec2(y.x / .076, y.y / .13));
  return vec4(g, (h - .5) * (1. - smoothstep(.5, 1.6, fw)), gap, (step(.5, u) * 2. - 1.) * smoothstep(.30, .5, abs(u - .5)) * (1. - smoothstep(.12, .4, fw))); }
`;
const COAT_MAIN = `{ vec3 a = abs(N), X = dFdx(P), Y = dFdy(P), C = diffuseColor.rgb; float fp = max(length(X), length(Y));
#if defined(SHIP_FLY) || defined(SHIP_FLYJP) || defined(SHIP_WOOD)
  if (N.y > .5) {
  #ifdef SHIP_FLY
    vec2 q = P.xz; vec4 w = planks(q, X.xz, Y.xz);                                // American planks lie across the ship
  #else
    vec2 q = P.zx; vec4 w = planks(q, X.zx, Y.zx);
  #endif
    float wood = 1.;
  #ifdef SHIP_FLYJP
    wood = smoothstep(uDk.x + .74, uDk.x + .76, P.x) * (uDk.w > 1.5 ? 1. : 1. - smoothstep(uDk.y - 1.51, uDk.y - 1.49, P.x)); // bare steel at the ends; Akagi's planks ran to the bow (photograph of April 1942)
    if (uSt.y > uSt.x) { wood = smoothstep(uSt.x - .01, uSt.x + .01, P.x) * (1. - smoothstep(uSt.y - .01, uSt.y + .01, P.x)); for (int i = 0; i < 3; i++) wood *= step(.0001, max(abs(P.x - uLf[i].x) - uLf[i].y, abs(P.z - uLf[i].z) - uLf[i].w)); } // steel further in than that, and lifts of steel (steel in carrier/fleet.js)
  #endif
    float far = wn3(vec3(P.x * .55, 3., P.z * 1.3)), run = .5 + .36 * snap(6., vec2(P.z / 1.1 + far * .1, P.x / 7.3), vec2(abs(X.z) / 1.1 + .02, X.x / 7.3), vec2(Y.z / 1.1, Y.x / 7.3 + .008));   // the planes roll fore and aft, and so does the wear
    float mid = exp(-P.z * P.z / .42), aft = min(uDk.w, 1.) * (1. - smoothstep(uDk.x + 6., uDk.x + 11., P.x)), use = clamp(.18 + mid * .50 + aft * mid * .30, 0., 1.);
    float worn = uDk.w > 0. ? use * smoothstep(.34, .70, run * .55 + far * .42 + w.x * .07 + w.y * .20) : uDk.w < 0. ? .05 * far : .25 * far;
    C *= 1. + wood * (w.x * .20 + w.y * .46); C = mix(C, C * vec3(.46, .44, .43), wood * w.z * .9);
  #ifdef SHIP_FLY
    C = mix(C, vec3(dot(C, vec3(.3, .59, .11))) * vec3(1.02, 1., .99), .08 * wood + use * .40); C = mix(C, vec3(.140, .133, .124) * (1. + w.x * .30 + w.y * .8), worn * .72);                                                     // the stain gone, grey weathered fir under it
    float sd = (fract((P.x - uDk.x) / .122 + .5) - .5) * .122, sf = abs(X.x) + abs(Y.x), st = cover(sd - .001, .0052, sf), sl = fract(P.z / .0125), sz = (abs(X.z) + abs(Y.z)) / .0125, hole = cover(sl - .5, .30, sz) * cover(sd - .001, .0024, sf);   // the steel strips planes are tied down to, every four feet: scuffed bright, a row of slots down the middle
    C = mix(C, mix(vec3(.135, .150, .168), vec3(.30, .31, .32), worn * .7 + .15) * (1. + w.x * .1), st); C = mix(C, vec3(.012), hole * .9); wS -= st * .22 * (1. - hole) * (1. - smoothstep(.004, .016, sf)); w.w *= 1. - st;
  #else
    C = mix(C, C * vec3(.70, .69, .70) + vec3(.012), worn * wood * .75);
    if (uDk.w > 1.5) {   // a deck long at sea, as the photographs of Akagi have it: the wood gone grey and dark, wide black seams, a steel strip across every sixteen feet or so, dark where planes stood and ran up (the colour itself is INFERRED: all the photographs are black and white)
      float mark = smoothstep(.30, .46, min(C.r, min(C.g, C.b))) + smoothstep(.18, .3, C.r - 2.5 * C.g), bare = wood * (1. - min(mark, 1.)), u = fract(P.z / .0152), fq = (abs(X.z) + abs(Y.z)) / .0152, sx = (fract((P.x - uDk.x) / .5 + .5) - .5) * .5, fx = abs(X.x) + abs(Y.x);
      float stand = smoothstep(.42, .72, wn3(vec3(P.x * .9, 11., P.z * 1.7)) * .6 + far * .45) * (1. - .5 * smoothstep(uDk.y - 7., uDk.y - 3., P.x));
      C = mix(C, mix(vec3(dot(C, vec3(.3, .59, .11))) * vec3(1.05, 1., .91), C, .42) * (.66 - .17 * stand + w.y * .16), bare); C *= 1. - .10 * (wood - bare);
      C = mix(C, C * .30, bare * cover(min(u, 1. - u), .10, fq)); C = mix(C, vec3(.085, .088, .088) * (1. + w.x * .1), bare * cover(sx, .0036, fx)); }
  #endif
    if (uDk.w > 0.) {
      float ln = P.z / .055, li = floor(ln), sg = P.x / 1.6 + wh1(li) * 9., si = floor(sg), hh = wh1(li * 3.1 + si * 17.7), rub = step(.80 - .22 * aft, hh) * cover((ln - li - .5) * .055, .006 + .006 * wh1(hh * 91.), fp) * smoothstep(.0, .12, sg - si) * (1. - smoothstep(.25 + hh * .5, .35 + hh * .6, sg - si)) * (.4 + .8 * run) * mid;
      C *= 1. - rub * .55; wS -= rub * .14;                                                                                           // rubber, in short streaks where wheels locked
      // oil, dripped where planes stand: soft round stains with ragged edges, drawn out aft by wheels and wind, here a few together and there none. Each has a square of a slanted net to itself (6 m and 2.3 m a side) and never reaches its edge, so no stain is cut off straight
      if (fp < .3) { float n = wn3(vec3(P.x * 11., 4., P.z * 11.)), some = (1. - smoothstep(uDk.z * .65, uDk.z * .95, abs(P.z))) * clamp(.10 + .28 * aft + (far - .5) * 1.5, .02, .75), oil = 0.; for (int i = 0; i < 2; i++) { vec2 g = mat2(.86, .51, -.51, .86) * P.xz / (i < 1 ? .60 : .23) + float(i) * 3.7, c = floor(g); float h = wh1(c.x * 7.13 + c.y * 31.7 + float(i)); if (h > some) continue; vec2 k = fract(h * vec2(571., 1131.)), d = (g - c - .5 - (vec2(k.y, fract(h * 7919.)) - .5) * .24) * mat2(.86, .51, -.51, .86); float r = .05 + .08 * k.y;
          d.x *= d.x < 0. ? .5 : .9; oil = max(oil, (1. - smoothstep(r * .15, r, length(d) + (n - .5) * r * 1.3)) * (.35 + .65 * k.x) * (i < 1 ? 1. : .7)); } oil *= 1. - smoothstep(.12, .3, fp); C *= 1. - oil * wood * .46; wS -= oil * .08; } }
    wS += wood * (w.x * .07 + w.y * .10) - worn * .06;
  #ifdef SHIP_FLY
    wG += vec3(w.w * .22, 0., 0.);
  #else
    wG += vec3(0., 0., w.w * .22 * wood);
  #endif
  }
#else
  float p = steel(P, a, X, Y); C *= 1. + p * .065; C = mix(C, C * .6 + vec3(.075, .080, .086), smoothstep(1.15, 1.9, p) * .5); wS += p * .17 - .16;     // the sheen of the paint more than its colour; chips and scratches pale
  #if defined(SHIP_HULL) || defined(SHIP_PLATE) || defined(SHIP_CAMO) || defined(SHIP_CAMOHULL)
  { float al = a.x > a.z ? P.z : P.x, s = al / .122, fs = fwidth(s), ry = P.y / .235 + .3, row = floor(ry), rx = P.x / .92 + wh1(row) * 5., pl = floor(rx) * 3.7 + row * 17.3 + (P.z > 0. ? 9. : 0.), h1 = wh1(pl + 2.), h2 = wh1(pl + 5.), dent = 1.3 * wh1(floor(s) * 5.3 + pl), near = 1. - smoothstep(.10, .42, fs), mid = 1. - smoothstep(.16, .5, fwidth(ry));
    // plating: every plate at a hair's angle to the next, and sunk a little between the frames, four feet apart
    float sl = side * (near * dent * sin(6.2832 * s) * .085 + mid * (h1 - .5) * .110), sv = side * (near * dent * sin(6.2832 * (ry - row)) * .045 + mid * (h2 - .5) * .110); wG += (a.x > a.z ? vec3(0., 0., 1.) : vec3(1., 0., 0.)) * sl + vec3(0., 1., 0.) * sv;
    float br = p * .22, tx = P.x / .55 + br * .22, ty = P.y / .19 + br * .3, tu = step(.90, wh1(floor(tx) * 7.7 + floor(ty) * 3.3 + (P.z > 0. ? 4. : 0.))) * side * (1. - smoothstep(.2, .5, fwidth(ty))); C = mix(C, C * vec3(.80, .83, .90), tu * .75); wS -= tu * .10; }  // touched up with fresh paint, darker and smoother
  #endif
  #if defined(SHIP_HULL) || defined(SHIP_CAMOHULL)
  if (P.y < uHw.z * 1.02) { if (P.y < .34) { float e = wn3(vec3(P.x * 1.1, 2., P.z)) * .6 + wn3(vec3(P.x * 7., P.y * 9., P.z)) * .4, up = side * smoothstep(.06, .08, P.y);
    float amid = 1. - smoothstep(uHw.w * .45, uHw.w * .85, abs(P.x)); C = mix(C, vec3(.21, .22, .215), up * (1. - smoothstep(.085, .115 + e * .10, P.y)) * smoothstep(.30, .62, e) * .42);            // salt and scum left along the waterline,
    C = mix(C, vec3(.105, .058, .038), up * amid * (1. - smoothstep(.085, .10 + e * .11, P.y)) * smoothstep(.46, .70, wn3(vec3(P.x * 2.7, P.y * 5., P.z + 4.)) * .6 + wn3(vec3(P.x * 19., P.y * 3., 6.)) * .4) * .60); }      // and amidships, under the discharges, rust
    for (int i = 0; i < 2; i++) { float o = float(i), c = P.x / .61 + o * .5 + (P.z > 0. ? .23 : 0.), n = floor(c), h = wh1(n * 3.3 + o * 7.1 + (P.z > 0. ? 41. : 0.)), top = i == 0 ? uHw.z * .93 : .62 * uHw.z, dy = top - P.y; if (h < .50 || dy < 0.) continue;   // what runs out of the scuppers and leaves a mark down her side
      float d = (c - n - .5 - (h - .75) * .9) * .61 + (wn3(vec3(n, P.y * 6., o)) - .5) * .016, w = .007 + dy * .022, k = cover(d, w, fp) * smoothstep(0., .03, dy) * (1. - smoothstep(.12, .25 + h * .5, dy)) * (.35 + .65 * wn3(vec3(P.x * 95., P.y * 4., o))); vec3 m = fract(h * 37.) < .5 ? C * .50 : fract(h * 37.) < .74 ? vec3(.120, .062, .036) : C * .6 + vec3(.075, .080, .083); C = mix(C, m, side * k * .62); wS += k * .06; }
    if (uDk.w > 0.) { float b = wn3(vec3(P.x * 1.7, P.y * 2.6, P.z > 0. ? 3. : 9.)) * .5 + wn3(vec3(P.x * 8., P.y * 1.1, 3.)) * .3 + wn3(vec3(P.x * 31., P.y * 1.7, 4.)) * .2, t = side * uDk.w * (1. - smoothstep(uDk.x, uDk.y, P.x + (wn3(vec3(P.x * .8, 2., P.z)) - .5) * 2.4)), lo = 1. - smoothstep(.10, .26 + b * .25, P.y);   // a grimy after end, running down in streaks, the paint gone in flakes along the water (grime: gone fore of, whole aft of, 0, how much)
      C = mix(C, C * vec3(.40, .39, .38), t * (.45 + .55 * smoothstep(.36, .62, b)) * .80); C = mix(C, C * .7 + vec3(.085, .088, .088), t * smoothstep(.66, .80, wn3(vec3(P.x * 19., P.y * .8, 7.))) * smoothstep(.35, .6, wn3(vec3(P.x * 1.3, P.y * 2., 5.))) * .5); C = mix(C, vec3(.020, .019, .018), side * uDk.w * (1. - smoothstep(uDk.y, uDk.y + 3., P.x)) * lo * smoothstep(.52, .60, wn3(vec3(P.x * 3.1, P.y * 15., 2.)) * .55 + wn3(vec3(P.x * 11., P.y * 40., 6.)) * .45) * .8); }
    vec2 d = P.xy - uHw.xy; if (uHw.w > 0. && abs(d.x) < .3) { float g = wn3(vec3(P.x * 38. - P.y * 9., P.y * 8., 1.)) * .5 + wn3(vec3(P.x * 150. - P.y * 30., P.y * 34., 2.)) * .5, by = 1. - smoothstep(.45, 1., length(d * vec2(4.6, 3.8) + vec2(0., .22)) + (g - .5) * .5), dn = (1. - smoothstep(.02, .055 - d.y * .06, abs(d.x + d.y * .10))) * smoothstep(0., .08, -d.y) * (1. - smoothstep(.25, uHw.y, -d.y)), foot = (1. - smoothstep(.5, 1., length((d - vec2(-.02, .22 - uHw.y)) * vec2(4.4, 5.5)) + (g - .5) * .9));
      C = mix(C, vec3(.19, .20, .205), side * (by * smoothstep(.42, .85, g) * .55 + foot * smoothstep(.34, .88, g) * .60)); C = mix(C, vec3(.125, .062, .034), side * (dn * smoothstep(.36, .72, g) * .62 + by * smoothstep(.60, .40, g) * .22)); } }   // scraped where the anchor comes home and where its cable rubs, and mud and rust below it
  #endif
  #if defined(SHIP_PLATE) || defined(SHIP_PLAIN) || defined(SHIP_CAMO)
  if (uSt.w > 0.) { float r = wn3(P * vec3(7., 1.6, 7.)) * .6 + wn3(P * vec3(23., 3., 23.)) * .4, t = smoothstep(uSt.z - uSt.w, uSt.z, P.y + (r - .5) * .35) * smoothstep(uSt.x - .9, uSt.x - .1, P.x) * (1. - smoothstep(uSt.x + .15, uSt.y + .3, P.x)); C = mix(C, C * .38 + vec3(.003), t * .75); wS += t * .10; }   // soot down the after end of the funnel
  #endif
#endif
  diffuseColor.rgb = max(C, vec3(0.)); }`;
// w: where this ship's anchor, funnel and flight deck are (hw: anchor x, y, height of the weather deck, half length; st: funnel aft, fore, top, how far down the soot; dk: deck aft, fore, half width, 1 where planes roll; on a Japanese flight deck st is where the planks begin and end, if not at her ends, and lf her steel lifts: middle, half length, middle, half width)
// mixed: many plain paints in one mesh, each point with its own colour, roughness and metal (fuse, below)
// A fire on board lights what is near it (view/fx.js says where, view/close.js picks the three nearest every frame): a place in the world and how strong, one list for every ship and all her paints.
// It is there in every ship's paint from the first, so that no fire makes a second program; with nothing burning (w = 0) it costs one question a point. No light of three.js, and no shadows: what faces away stays dark,
// and what lies under the deck that burns (h: how far the fire is above it) gets little
export const FIRES = { value: new Float32Array(12) }, FIRE_GLSL = 'uniform vec4 uFire[3];\n';
function firelit(mat) { const f = mat.onBeforeCompile; mat.onBeforeCompile = sh => { f?.(sh); sh.uniforms.uFire = FIRES; sh.fragmentShader = FIRE_GLSL + sh.fragmentShader.replace('#include <aomap_fragment>', `#include <aomap_fragment>
  if (uFire[0].w > 0.) for (int i = 0; i < 3; i++) { vec3 d = (viewMatrix * vec4(uFire[i].xyz, 1.)).xyz + vViewPosition; float r2 = dot(d, d), h = dot(d, viewMatrix[1].xyz);
    reflectedLight.directDiffuse += (diffuseColor.rgb + .012) * vec3(1., .37, .075) * uFire[i].w * max(dot(normal, d) / sqrt(r2 + .001) * .82 + .18, 0.) / ((r2 + .16) * (1. + r2 * .4)) * mix(1., .15, smoothstep(.75, 1., h)); }`); }; return mat; }
function weather(mat, kind = 'plain', mixed = false, w = {}) {
  const V = a => ({ value: new THREE.Vector4(...(a || [0, 0, 0, 0])) }), own = { uHw: V(w.hw), uSt: V(w.st), uDk: V(w.dk), ...(kind === 'flyjp' && { uLf: { value: [0, 1, 2].map(i => V(w.lf?.[i]).value) } }), ...(/^patch/.test(kind) && { uPatch: { value: patches() } }) };
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, own, { uVeg: COAT.uVeg });
    sh.vertexShader = 'varying vec3 vSP; varying vec3 vSN;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvSP = position; vSN = normal;');
    sh.fragmentShader = `#define SHIP_${kind.split(':')[0].toUpperCase()}\n#define LINO_L ${(+kind.split(':')[1] || 5.9).toFixed(3)}\n` + (/^patch/.test(kind) ? `#define SHIP_${kind.split(':')[1].toUpperCase()}\nuniform sampler2D uPatch;\n` : '') + (COAT.lite ? '#define COAT_LITE\n' : '') + WEATHER_GLSL + COAT_GLSL + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  {
    vec3 P = vSP, N = normalize(vSN);
#if !defined(SHIP_FLY) && !defined(SHIP_FLYJP)
    float mo = wn3(P * 3.0) * 0.6 + wn3(P * 11.0) * 0.4;
    diffuseColor.rgb *= 0.92 + mo * 0.14;                                   // weathered, uneven paint
    float side = 1.0 - smoothstep(0.55, 0.8, abs(N.y));
#ifdef SHIP_PATCH
    { vec2 q = P.xy + (vec2(wn3(vec3(P.xy * 3.1, 3.)), wn3(vec3(P.xy * 3.4, 8.))) - .5) * .05; vec3 t = texture2D(uPatch, vec2(q.x / 15.605 + .5, (P.z > 0. ? .0 : .5) + clamp(q.y / 3.901 + .0234, .002, .498))).rgb;   // Long Island: edges a hand's breadth off the line here and there
      vec2 w = smoothstep(.25, .75, t.rg); vec3 c = mix(mix(vec3(.034, .047, .080), vec3(.085, .102, .135), w.y), vec3(.165, .180, .200), w.x) * (.92 + mo * .14);
  #ifdef SHIP_PLAIN
      if (P.y > .64 && P.x > -6.22 && P.x < -.9 && abs(P.z) > (P.x > -2.45 ? .9 : .64) && distance(vColor, vec3(.085, .102, .135)) < .05) diffuseColor.rgb = mix(diffuseColor.rgb, c, side);   // of all that is plain paint only the plating round the hangar
  #else
      diffuseColor.rgb = c;
  #endif
    }
#endif
#if defined(SHIP_CAMO) || defined(SHIP_CAMOHULL)
    { vec3 navy = vec3(.034, .047, .080), sea = vec3(.085, .102, .135), haze = vec3(.165, .180, .200), up = sea;   // Hornet's Measure 12 (modified), after her colour photograph at Pearl: navy blue hull, ocean grey hangar sides that run down over it in long teeth, and on the island upright patches of haze grey
    float isl = smoothstep(1.70, 1.74, P.y), ph = wn3(vec3(P.x * 2.3 + 9., P.y * .75, P.z * 2.3)) * .62 + wn3(vec3(P.x * 6.1, P.y * 1.9, P.z * 6.1 + 4.)) * .38; up = mix(up, haze, isl * smoothstep(.47, .485, ph));
  #ifdef SHIP_CAMOHULL
    float dn = 0., px = P.x + (P.y - .84) * .16 + (wn3(vec3(P.x * 5., P.y * 7., 3.)) - .5) * .07 + (P.z > 0. ? 40. : 80.);
    for (int k = 0; k < 2; k++) { float o = float(k), w = .43 + o * .24, c = px / w + o * .37, n = floor(c), h = wh1(n * 1.9 + o * 17. + 3.), u = (c - n - .5 - (wh1(n * 3.1 + o * 5.) - .5) * .4) / (.24 + .16 * h); dn = max(dn, (.08 + .42 * h * h) * sqrt(max(0., 1. - abs(u)))); }   // each tooth its own length, blunt at the tip
    float edge = .80 - dn + (wn3(vec3(P.x * 2.2, .5, 7.)) - .5) * .08; up = mix(navy, up, smoothstep(edge - .008, edge + .008, P.y));
  #endif
    diffuseColor.rgb = up; }
#endif
#if defined(SHIP_HULL) || defined(SHIP_PLATE) || defined(SHIP_CAMO) || defined(SHIP_CAMOHULL)
    { float ry = P.y / .235 + .3, row = floor(ry), rx = P.x / .92 + wh1(row) * 5., col2 = floor(rx); vec2 fw2 = max(vec2(fwidth(rx), fwidth(ry)), .0001), e2 = min(fract(vec2(rx, ry)), 1. - fract(vec2(rx, ry)));   // the plates she is built of
      vec2 ln = (1. - smoothstep(vec2(0.), fw2 * 1.1 + vec2(.006, .02), e2)) * (1. - smoothstep(.10, .45, fw2)); float tone2 = wh1(row * 17.3 + col2 * 3.7 + (P.z > 0. ? 9. : 0.)) - .5;
      diffuseColor.rgb *= 1. + side * (tone2 * .085 - max(ln.x * .10, ln.y * .15)); float wash2 = wn3(vec3(P.x * 5., P.y * .7, P.z)) * .6 + wn3(vec3(P.x * 17., P.y * 1.1, P.z)) * .4; diffuseColor.rgb *= 1. + side * (wash2 - .5) * .16; }   // and what the weather has washed down them
#endif
#if defined(SHIP_HULL) || defined(SHIP_CAMOHULL)
    float wl = (1.0 - smoothstep(0.03, 0.12, P.y)) * smoothstep(-0.32, -0.2, P.y);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.120, .030, .022), 1. - smoothstep(-.16, -.14, P.y
#ifdef SHIP_HULL
      - uSt.x
#endif
    ));   // bottom paint
    diffuseColor.rgb *= 1.0 - 0.3 * wl * side;                              // the dark band the sea leaves along the waterline
#endif
#ifdef SHIP_DECK
    float up = smoothstep(0.7, 0.9, N.y), k = P.z / 0.085, idx = floor(k), seg = floor((P.x + wh1(idx) * 7.0) / 1.3);
    float tone = (wh1(idx * 13.1 + seg * 7.7) - 0.5) * 0.09;              // each plank run a shade apart; no cross lines
    float fw = fwidth(k), e = abs(fract(k) - 0.5) * 2.0, seam = smoothstep(1.0 - fw * 1.5 - 0.05, 1.0, e) * (1.0 - smoothstep(0.25, 0.5, fw));
    diffuseColor.rgb *= 1.0 + up * (tone - seam * 0.07);
#endif
#ifdef SHIP_LINO
    { float up = smoothstep(0.7, 0.9, N.y), k = P.x / 0.19, e = abs(fract(k) - 0.5) * 2.0, fw = fwidth(k), st = smoothstep(1.0 - fw * 1.6 - 0.05, 1.0, e) * (1.0 - smoothstep(0.3, 0.7, fw)), bare = max(smoothstep(LINO_L * .67, LINO_L * .67 + .05, P.x), 1.0 - smoothstep(-LINO_L * .84, -LINO_L * .84 + .05, P.x));   // brown linoleum in widths across the ship, held down by brass strips, tarnished brown at sea; bare steel at the ends, a little darker than her grey, where the cables and the depth charges are worked
      diffuseColor.rgb *= 1.0 + up * (wh1(floor(k + 0.5)) - 0.5) * 0.10; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.17, 0.125, 0.07), up * st * 0.3); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.068, 0.071, 0.073) * (0.9 + mo * 0.2), bare); }
#endif
#ifdef SHIP_SOOT
    diffuseColor.rgb *= 0.75 + wn3(P * 18.0) * 0.25;
#endif
#ifdef SHIP_WRECK
    { float a = wn3(P * vec3(.55, 1.2, .9) + 3.) * .55 + wn3(P * vec3(1.7, 2.9, 2.3)) * .45, b = wn3(P * vec3(5., 7., 6.) + 9.) * .6 + wn3(P * vec3(17., 21., 17.)) * .4, up = smoothstep(.55, .85, abs(N.y)), low = 1. - smoothstep(-.17, -.13, P.y);
      vec3 c = diffuseColor.rgb; c = mix(c, c * .35 + vec3(.24, .255, .255), smoothstep(uWr.z - .05, uWr.z, P.y));   // light grey tops
      c = mix(c, vec3(.125, .040, .028), low); c = mix(c, vec3(.105, .108, .078) * (.7 + b * .6), low * uWs.x * smoothstep(.38, .66, a * .5 + b * .5)); c = mix(c, vec3(.022, .021, .020), low * uWs.x * .75 * smoothstep(.52, .66, a));
      float run = wn3(vec3(P.x * 13., P.y * .9, P.z * 2. + 5.)) * .6 + wn3(vec3(P.x * 37., P.y * 1.6, 2.)) * .4, f = uWr.x * (1. - smoothstep(.55, 1., abs(P.x - uWf.x) / uWf.y + (a - .5) * .7)) * (1. - low * .7);
      vec3 ash = vec3(.128, .120, .112), soot = vec3(.022, .020, .019), rust = vec3(.088, .041, .023);
      float g = wn3(P * vec3(29., 31., 29.) + 2.) * .5 + wn3(P * vec3(61., 60., 61.)) * .5, big = wn3(P * vec3(.9, .5, 2.6) + 21.); c = mix(c, vec3(.066, .062, .058) * (.75 + g * .5), f * up * .85);   // a burnt deck has no paint left: plate, scale and ash, darker where it burned longest
      c = mix(c, ash, f * mix(.45, .50 * smoothstep(.3, .8, big), up) * smoothstep(.30, .70, mix(b, g, up * .5))); c = mix(c, soot, f * mix(.86, .62, up) * smoothstep(mix(.30, .48, up), mix(.56, .70, up), a)); c = mix(c, rust * (.6 + b * .8), f * mix(smoothstep(.50, .72, run) * .72, smoothstep(.42, .78, b * .5 + g * .5) * smoothstep(.25, .7, big) * .60, up)); c = mix(c, vec3(.008), f * step(.8, uWr.x) * up * smoothstep(.79, .83, wn3(P * vec3(2.6, 1., 3.4) + 40.)));   // paint burnt to ash, soot, then two months of rust running down
      float h = uWr.y + (run - .5) * .10, bands = .72 + .28 * smoothstep(.35, .6, wn3(vec3(P.x * .5, P.y * 24., 1.)));   // oil to the height she stood in it, line under line as she rose
      c = mix(c, vec3(.020, .017, .014), side * step(.001, uWr.y) * smoothstep(-.20, -.12, P.y) * (1. - smoothstep(h - .03, h + .02, P.y)) * bands * .93);
      vec2 q = vec2(P.x / .62, P.y / .24 + .3); q.x += wh1(floor(q.y)) * 5.; float r = wh1(floor(q.x) * 3.7 + floor(q.y) * 17.3 + (P.z > 0. ? 9. : 0.)); float at = (1. - smoothstep(2.5, 6., abs(P.x) + a * 2.)) * (1. - step(1.2, P.y)); c = mix(c, r > .84 ? vec3(.135, .046, .026) : vec3(.095, .104, .110), side * uWs.y * at * step(.60, r) * (.7 + b * .3));   // new plates amidships, where the torpedoes struck: red lead, and grey over it
      diffuseColor.rgb = c; }
#endif
    float lum = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(lum) * 1.1, 0.1 * smoothstep(0.5, 0.9, N.y));   // sun-bleached on top
#if !defined(SHIP_SOOT) && !defined(SHIP_DECK) && !defined(SHIP_LINO) && !defined(SHIP_WRECK)
    { float old = smoothstep(.42, .72, wn3(P * vec3(.9, 2.2, 1.3) + 11.) * .6 + wn3(P * vec3(4., 7., 4.)) * .4);      // months at sea: chalky patches, and what the spray has dried on
  #ifdef SHIP_WOOD
      if (uDk.w < 0.) old *= .16;   // a flight deck of one colour (calm): from above these patches read as camouflage
  #endif
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * .72 + vec3(.030, .036, .042), old * .55);
    }
#endif
#endif
    ${COAT_MAIN}
  }`).replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n  roughnessFactor = clamp(roughnessFactor + wS, .22, 1.);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n  {\n  #if NUM_DIR_LIGHTS > 0\n    wG *= min(1., 2. * abs(dot(normal, directionalLights[0].direction)));   // a sun that only grazes the side turned the least dent from lit to dark: stripes down her, flashing as she swung. So no dent changes the light by more than about a fifth\n  #endif\n    vec3 n0 = normalize(vSN); normal = normalize(normal - normalMatrix * (wG - n0 * dot(wG, n0))); }');
  };
  if (mixed) { const f = mat.onBeforeCompile; mat.onBeforeCompile = sh => { f(sh); sh.vertexShader = 'attribute vec4 aRM; varying vec2 vRM;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvRM = aRM.xy;');
    sh.fragmentShader = 'varying vec2 vRM;\n' + sh.fragmentShader.replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vRM.x;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vRM.y;'); }; }
  firelit(mat); mat.customProgramCacheKey = () => 'ship-weather-' + kind + (mixed ? '-mixed' : '');
  return mat;
}
const M = (color, rough = 0.85, metal = 0.0, kind = 'plain') => weather(new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, envMapIntensity: 0.35 }), kind);
const MAT = {
  usHull: M(0x4b5866), usUpper: M(0x66717d), jpHull: M(0x4c514b), jpUpper: M(0x6c706a),
  dark: M(0x14171b, 0.85, 0), black: M(0x0b0b0c, 0.85, 0), steel: M(0x6f767c, 0.6, 0.2), deckGray: M(0x55524c, 0.85, 0, 'deck'), soot: M(0x2a2826, 0.95, 0, 'soot'),
  usPlane: M(0x5f7183, 0.55, 0.1), jpPlane: M(0xb9b9a6, 0.55, 0.1), white: M(0xe8e8e8, 0.5, 0), red: M(0xb3241d, 0.5, 0), medgreen: M(0x2f6b45, 0.6, 0), buff: M(0xc9a566, 0.7, 0),
  engine: M(0x23272b, 0.5, 0.3), canvas: M(0x5b5d52, 0.95, 0), raft: M(0x59605f, 0.9, 0), glass: M(0x9fb3c2, 0.2, 0.2),
  pane: M(0x141b20, 0.18, 0.35), seam: M(0x2b2f31, 0.9, 0), bag: M(0xa8a28e, 0.95, 0), duck: M(0x5e615d, 0.95, 0), boat: M(0x4f5348, 0.85, 0), crate: M(0x6b5a3e, 0.95, 0), fpUs: M(0x5f6970, 0.7, 0.05), fpJp: M(0x96927d, 0.45, 0.05) // window glass, the gap round a door, canvas scrubbed pale, canvas in the ship's grey, a landing craft, boxes
};
Object.assign(MAT, { fpBelly: M(0x9ea4a5, 0.7, 0.05), fpStar: M(0x22365c, 0.7, 0), fpTip: M(0xc08a2a, 0.6, 0), fpGlass: M(0x26323a, 0.3, 0.4) }); MAT.fpGlass.userData.air = true; MAT.fpSkin = firelit(floatSkin()); // a floatplane, in the carrier planes' own two colours: fpUs above, light grey below, the blue of her insignia, the tips of her propeller, her canopy (carrier/floats.js)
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
    const own = o.material.userData.keep; let g = o.geometry.index && !own ? o.geometry.toNonIndexed() : o.geometry.clone(); // a paint with measures of its own needs no uv and shares its points (carrier/floats.js)
    g.applyMatrix4(o.matrixWorld);
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k) && !own?.includes(k)) g.deleteAttribute(k);
    if (own) g.deleteAttribute('uv'); else if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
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
  // Langley as she still was: the pale grey of peacetime, in October 1941 at Sangley Point and lighter than the destroyer beside her on the day she was lost (NH 92472). The shade is INFERRED: standard navy gray at half its lightness, like all the paints here
  pale: { hull: 0x828587, upper: 0x868a8c },
  // Long Island: Measure 12 (modified) in large patches (PATCH, below), navy blue, ocean and haze grey as on Hornet. That the three are those colours is INFERRED from black and white photographs
  patch: { hull: 0x333d4f, upper: 0x525a67, patch: true },
  white: { hull: 0xd8dad6, upper: 0xe2e3de },   // a hospital ship
  // The ships of 7 December at Pearl, after the Navy's photographs (docs/SOURCES.md): the dark grey of 1941 with light grey tops, and what fire, oil and the yard did to it.
  // fire: how much of her burnt, round x, for so far fore and aft; oil: up to what height she stood in it; top: above it light grey; weed: grown over; mend: new plates in red lead
  burnt: { hull: 0x4a5056, upper: 0x4d5359, wr: { fire: 1, oil: 0.12 } },                                  // Cassin and Downes
  sunk: { hull: 0x3f454a, upper: 0x444a4f, wr: { fire: 0.95, oil: 0.95, top: 2.6 } },                      // Arizona
  keel: { hull: 0x3f454a, upper: 0x444a4f, wr: { fire: 0.12, weed: 1 } },                                  // Oklahoma and Utah, bottom up
  oiled: { hull: 0x3f454a, upper: 0x444a4f, wr: { fire: 0.75, x: 1, w: 5, oil: 0.62, top: 2.45 } },        // West Virginia, California
  oiledN: { hull: 0x3f454a, upper: 0x444a4f, wr: { fire: 0.7, x: 2.4, w: 2.6, oil: 0.5, top: 2.75 } },     // Nevada: the bridge burnt out, the rest of her smoked
  mended: { hull: 0x3f454a, upper: 0x444a4f, wr: { fire: 0.35, x: 1, w: 4, oil: 0.3, top: 2.45, mend: 1 } }, // in the dock
  sub:  { hull: 0x1b1f24, upper: 0x20252b },
  mer:  { hull: 0x596166, upper: 0x6a7276 },   // a merchantman in the plain gray of the war (the shade is a guess)
  // The Japanese Navy: one plain grey over hull, sides and turrets, mixed by each navy yard after its own recipe, and a ship wore the grey of the yard she belonged to. The shades are the
  // Munsell values Izumi and Ishima give (halfway where they differ), with a hair of blue, as zinc white and soot give and without which the morning sun turned them brown (INFERRED), typed about half as light, as the American ones are (docs/SOURCES.md)
  jpY:  { hull: 0x494b4e, upper: 0x494b4e },   // Yokosuka, N 4 to 4.5: 13% of the light
  jpK:  { hull: 0x525459, upper: 0x525459 },   // Kure, N 4.5 to 5 and a breath of blue: 17%
  jpS:  { hull: 0x404245, upper: 0x404245 },   // Sasebo, N 3.5 to 4, the darkest: 10%
  jpM:  { hull: 0x565b5e, upper: 0x565b5e },   // Maizuru, about N 5, the lightest: 19%
  jp:   { hull: 0x4e5052, upper: 0x4e5052 },   // everybody else, the ships taken up from trade too: "a dark grey" in the American report of 1946; the shade, midway between the yards, is INFERRED
  jpSub: { hull: 0x1d1e20, upper: 0x212224 },  // a submarine: black above, red below
};
/** whose grey a class (by its key) or a carrier wears: the yard she belonged to in the Navy's own list of 31 December 1941. One model stands for a class, so it has the yard of most of its ships:
    Hiei was of Yokosuka, the rest of her class of Sasebo; of the Kageros all but five were of Kure; the light cruisers were of all four yards. INFERRED: Junyo, not in the list yet */
export const YARD = { bbNagato: 'jpY', bbYamashiro: 'jpY', bbKongo: 'jpS', bbFuso: 'jpK', bbIse: 'jpK', bbYamato: 'jpK', caTakao: 'jpY', caTakaoOld: 'jpY', caChokai: 'jpY', caMyoko: 'jpS', caMogami: 'jpK', caAoba: 'jpK', caTone: 'jpM', clNagara: 'jpM', ddKagero: 'jpK', cmJP: 'jpY', subJP: 'jpSub',
  akagi: 'jpY', akagi0: 'jpY', soryu: 'jpY', shokaku: 'jpY', shoho: 'jpY', kaga: 'jpS', hiryu: 'jpS', zuikaku: 'jpK', ryujo: 'jpK', junyo: 'jpK' };
export const yardGrey = k => PAINTS[YARD[k] || 'jp'].hull;
const coatOf = (o, paint) => paint === 'jp' && o.yard || paint;
const REDLINE = [0.1, 0, 0, 0]; // a Japanese warship had no black band at the waterline: red up to half a metre under it, then her grey (uSt, which a hull has no other use for)
const matCache = new Map();
function paintMat(hex, rough = 0.82, metal = 0.02, map = null, kind = 'plain', w) {
  const k = hex + '|' + rough + '|' + (map ? map.uuid : '') + '|' + kind + (w ? JSON.stringify(w) : '');
  if (!matCache.has(k)) matCache.set(k, weather(new THREE.MeshStandardMaterial({ color: hex, roughness: rough, metalness: metal, envMapIntensity: 0.9, map }), kind, false, w));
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
function warship(o, paint, tint = 0, fit = true) {
  if (o.boat) return boat(o.boat, paint, tint, o.men);
  return battleship(o, paint, tint, fit);
}

// ---------- every ship but the fleet carriers: a lofted hull with her sheer, turrets, and the parts of her table ----------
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
const abs1 = e => Math.abs(e) < 1;
function bbHull(o) {
  const { L, hb, fb = 0.6, sF = 0.3, sA = 0.05, fc = null, fcH = 0.22, bow = 'straight', flare = 0, b0 = 0.28, a0 = -0.42, draft = 0.45 } = o;
  const ka = o.kaLines && kaHull(o); // the Japanese destroyer's hull is written down point by point (the end of carrier/survey.js)
  const deckY = ka ? ka.deckY : x => { const s = x / L; let y = fb + sF * Math.pow(smooth(0.05, 1, s), o.sP ?? 1.6) + sA * smooth(-0.6, -1, s); if (fc != null && s < fc) y -= fcH; for (const [a, b, h] of o.isles || []) if (s >= a && s <= b) y += h; return y; };
  const rake = bow === 'clipper' ? 0.95 : bow === 'spoon' ? 0.55 : 0.12;
  const lv = [
    { y: () => -draft, w: 0.72, xs: -L * 0.84, xb: L - rake * 1.5 - draft, pb: 1.15, ps: 1.2 },
    { y: () => 0, w: 1, xs: -L * 0.962, xb: L - rake, pb: 1.25, ps: 1.35 },
    { y: x => deckY(x) * 0.55, w: 1, xs: -L * 0.986, xb: L - rake * 0.4, pb: 1.3 + flare * 0.35, ps: 1.45 },
    { y: deckY, w: 1, xs: -L, xb: L, pb: 1.38 + flare * 0.7, ps: 1.55 },
  ];
  if (o.fine) { // frames that flare: the stem in one hollow curve from the foot to the deck, the sides leaning out more and more toward it
    const low = x => fb - (fc != null ? Math.max(0, fcH) : 0) + sF * Math.pow(smooth(0.05, 1, x / L), o.sP ?? 1.6) + sA * smooth(-0.6, -1, x / L); // the sheer without the raised decks: they stand on the top strake alone, so a break in the deck is a clean step in her side
    const at = t => ({ y: t === 1 ? deckY : x => low(x) * t, w: 1, xs: o.feet ? -L + o.sternR * (1 - t ** 0.6) : -L * (0.962 + 0.038 * t ** 0.6), xb: L - (o.feet ? o.bowR : rake * 0.8) * (1 - (t === 1 ? 1 : t * low(L) / deckY(L))) ** (o.bowP ?? 1.25), pb: 1.25 + (0.13 + flare * 0.7) * t ** 1.6, ps: 1.35 + 0.2 * t });
    lv.splice(0, 4, { ...lv[0], y: () => -draft, w: 0.72 }, { ...lv[0], y: () => -draft * 0.5, w: 0.93, xs: -L * 0.93, xb: L - (o.feet ? o.bowR * 1.1 : rake * 0.95), pb: 1.2, ps: 1.28 }, ...[0, 0.18, 0.38, 0.58, 0.79, 1].map(at)); }
  const S = []; const N = 60; for (let i = 0; i <= N; i++) S.push(-Math.cos(Math.PI * i / N));
  if (fc != null) S.push(fc - 0.003, fc + 0.003); for (const [a, b] of o.isles || []) for (const e of [a, b]) if (abs1(e)) S.push(e - 0.002, e + 0.002);
  // rim: where the side above a ledge stands back from the hull's edge, as [x, how far in]: the old battleships' secondary guns stood in its notches, on the ledge (the top of the bulge)
  const rim = o.rim, inn = x => { if (!rim || x < rim[0][0] || x >= rim[rim.length - 1][0]) return 0; const i = rim.findIndex(r => r[0] > x), [p, q] = [rim[i - 1], rim[i]]; return p[1] + (q[1] - p[1]) * (x - p[0]) / (q[0] - p[0]); };
  for (const [x] of rim?.slice(1) || []) S.push(x / L); // the first is the break of the forecastle itself
  S.sort((a, b) => a - b);
  const pts = ka ? ka.rows.map(r => S.map(r)) : lv.map(l => S.map(s => { const x = l.xs + (s + 1) / 2 * (l.xb - l.xs); return [x, l.y(s * L), hb * l.w * bbForm(s, l.pb, l.ps, b0, a0)]; }));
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
  const steps = [], strip = (row, up) => {
    const pos = [], uv = [];
    for (let i = 0; i < S.length - 1; i++) {
      if (up && o.fine && Math.abs(row[i + 1][1] - row[i][1]) > 0.06) { const [a, b] = [row[i], row[i + 1]], w = rim ? Math.min(a[2], b[2]) : 0, v = (p, s) => [p[0], p[1], s * (w || p[2])]; for (const q of [v(a, 1), v(b, 1), v(a, -1), v(b, 1), v(b, -1), v(a, -1)]) steps.push(...q); continue; }   // a break in the deck is a painted bulkhead
      const p0 = [row[i][0], row[i][1], row[i][2]], p1 = [row[i + 1][0], row[i + 1][1], row[i + 1][2]];
      const q0 = [p0[0], p0[1], -p0[2]], q1 = [p1[0], p1[1], -p1[2]];
      const t = up ? [p0, p1, q0, p1, q1, q0] : [p0, q0, p1, p1, q0, q1];
      for (const q of t) { pos.push(...q); uv.push(q[0] / 7, q[2] / 0.75); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.computeVertexNormals(); return g;
  };
  let ledge = null; if (rim) { const top = pts[pts.length - 1], low = pts[pts.length - 2], P = [low, [], [], []], pos = []; // the top strake in three: up to the ledge, across it, and the wall that stands back
    top.forEach((t, i) => { const l = low[i], k = t[0] < rim[0][0] ? 1 : Math.min(1, Math.max(0, (o.ledge - l[1]) / (t[1] - l[1]))), d = inn(t[0]), a = [l[0] + (t[0] - l[0]) * k, l[1] + (t[1] - l[1]) * k, l[2] + (t[2] - l[2]) * k]; P[1].push(a); P[2].push([a[0], a[1], Math.min(a[2], t[2] - d)]); P[3].push([t[0], t[1], t[2] - d]); });
    for (let k = 0; k < 3; k++) for (let i = 0; i < S.length - 1; i++) { const br = Math.abs(P[3][i + 1][1] - P[3][i][1]) > 0.06, q = [P[k][i], P[k][i + 1], P[k + 1][i + 1], P[k + 1][i]]; if (br && k === 1) q[3] = [q[3][0], q[3][1], q[2][2]]; if (br && k === 2) q[0] = q[3] = [q[0][0], q[0][1], q[1][2]]; /* the break in the deck: `steps` has its bulkhead, the after deck runs on into the ledge */ for (const T of [[0, 1, 2], [0, 2, 3]]) { const [a, b, c] = T.map(j => q[j]); if (Math.hypot((b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) < 1e-7) continue; pos.push(...a, ...b, ...c); for (const v of [a, c, b]) pos.push(v[0], v[1], -v[2]); } }
    ledge = new THREE.BufferGeometry(); ledge.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); ledge = toCreasedNormals(ledge, 0.5); pts[pts.length - 1] = P[3]; }
  const sides = side(rim ? pts.slice(0, -1) : pts);
  const deck = strip(pts[pts.length - 1], true), bottom = strip(pts[0], false);
  const wl = lv.find(l => l.y(0) === 0);
  const bt = o.feet && L < 6.2 ? 0.035 : 0.07, band = side([-bt, bt].map(y => S.map(s => [wl.xs + (s + 1) / 2 * (wl.xb - wl.xs) - 0.01, y, hb * bbForm(s, wl.pb, wl.ps, b0, a0) + 0.008])));
  const dl = lv[lv.length - 1];
  let step = null; if (steps.length) { step = new THREE.BufferGeometry(); step.setAttribute('position', new THREE.Float32BufferAttribute(steps, 3)); step.computeVertexNormals(); }
  return { sides, deck, bottom, band, step, ledge, deckY, inn, rim, kaAt: ka?.at, edge: ka ? ka.edge : x => hb * bbForm(x / L, dl.pb, dl.ps, b0, a0) };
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
function house(g, t, n, jp, MT, up = t.up ?? 0.035) {
  if (t.jh) return jpHouse(g, t, MT, MAT, up, (o, geo, m) => o.add(new THREE.Mesh(geo, m)));
  if (t.open) return (t.open === 12 ? shield12 : t.open === 15 ? shield15 : type89)(g, MT, MAT, up, (o, geo, m) => o.add(new THREE.Mesh(geo, m)));
  if (t.box && t.D <= 0.6) return house38(g, t, n, MT, MAT, up, (o, geo, m) => o.add(new THREE.Mesh(geo, m)));
  if (t.D > 0.6) return bigTurret(g, t, n, jp, MT, MAT, up, (o, geo, m) => o.add(new THREE.Mesh(geo, m))); return gunHouse(g, t, n, MT, jp ? MAT : { ...MAT, bag: MT }, up, (o, geo, m) => o.add(new THREE.Mesh(geo, m)));
  add(g, turretGeo(t.W, t.D, t.H, jp), MT, 0, 0, 0);
  if (t.ears) add(g, G(`ear${t.W}`, () => box(0.16, 0.13, t.W * (jp ? 1.32 : 1.22))), MT, -t.D / 2 + 0.22, t.H * 0.62, 0);
  const sp = n === 3 ? t.W * 0.3 : t.W * 0.21;
  for (let k = 0; k < n; k++) {
    const z = n === 1 ? 0 : n === 3 ? (k - 1) * sp : (k ? sp : -sp);
    const b = new THREE.Group(); b.position.set(t.D / 2 - t.H * 0.55, t.H * 0.42, z); b.rotation.z = up; g.add(b);
    add(b, G(`brl${t.bl}|${t.br}`, () => cyl(t.br * 0.72, t.br, t.bl, 7).rotateZ(-Math.PI / 2).translate(t.bl / 2, 0, 0)), MAT.steel, 0, 0, 0);
    add(b, G(`slv${t.br}`, () => cyl(t.br * 1.7, t.br * 1.9, 0.26, 7).rotateZ(-Math.PI / 2).translate(0.1, 0, 0)), MT, 0, 0, 0);
  }
}
/** a class's main turret by itself, for a ship whose guns are to turn: build her with { ...class, bare: true }; userData.seats says where they sit (x, height, facing), the turret's userData.muzzle where her shells leave it (ahead of her pivot, and up), read off the barrels as they are built */
function turretOf(o, paint) { const g = new THREE.Group(), T = paintMat(shade(PAINTS[coatOf(o, paint)].upper, paint === 'jp' ? 0 : o.jp ? 0.03 : 0.035)); house(g, o.tw, o.tw.n, o.jp, T, 0.1); const out = bake(g); out.traverse(m => { m.castShadow = m.receiveShadow = true; });
  const v = new THREE.Vector3(), P = []; out.updateMatrixWorld(true); out.traverse(m => { const a = m.geometry?.attributes.position; if (a) for (let i = 0; i < a.count; i++) { v.fromBufferAttribute(a, i).applyMatrix4(m.matrixWorld); P.push([v.x, v.y]); } }); const x = P.reduce((m, p) => Math.max(m, p[0]), 0), tip = P.filter(p => p[0] > x - 0.03); out.userData.muzzle = [x, tip.reduce((s, p) => s + p[1], 0) / tip.length]; return out; }
const TRADE = /^(AP|AK|AO)$/; // merchant ships, whoever sails them, keep their black band at the waterline
function bbBuild(o) {
  const R = { H: o.jp ? 'jpH' : 'usH', U: 'U', D: 'D', T: 'T' };
  const MH = new THREE.MeshBasicMaterial(), MU = new THREE.MeshBasicMaterial(), MD = new THREE.MeshBasicMaterial(), MT = new THREE.MeshBasicMaterial();
  const s = new THREE.Group(); const { L, hb, jp } = o;
  const hull = bbHull(o); const dY = hull.deckY, edge = hull.edge;
  add(s, hull.sides, MH, 0, 0, 0); if (hull.ledge) add(s, hull.ledge, MH, 0, 0, 0); add(s, hull.bottom, MH, 0, 0, 0); add(s, hull.deck, MD, 0, 0, 0); if (!o.jp || TRADE.test(o.type)) add(s, hull.band, MAT.black, 0, 0, 0); if (hull.step) add(s, hull.step, MU, 0, 0, 0);
  const X = xn => xn * L;
  const tw = o.tw;
  // main turrets: [xn, lift above the deck, facing (+1 bow / -1 stern), optional guns]
  const turret = (xn, lift, dir, n = tw.n, t = tw) => {
    const x = X(xn), y0 = dY(x);
    const g = new THREE.Group(); g.position.set(x, y0 + lift, 0); g.rotation.y = dir > 0 ? 0 : Math.PI; s.add(g);
    if (lift > 0.06) add(s, G(`bar${t.W}|${lift}`, () => t.ring ? cyl(t.ring, t.ring, lift, 28) : cyl(t.W * 0.46, t.W * 0.5, lift + 0.04, 14)), MT, x, y0 + lift / 2 - (t.ring ? 0.014 : 0), 0);
    house(g, t, n, jp, MT);
    return g;
  };
  const seats = o.T.map(([xn, lift, dir]) => [X(xn), dY(X(xn)) + lift, dir]);
  for (const t of o.T) if (!o.bare) turret(...t); else if (t[1] > 0.06) add(s, G(`bar${tw.W}|${t[1]}`, () => tw.ring ? cyl(tw.ring, tw.ring, t[1], 28) : cyl(tw.W * 0.46, tw.W * 0.5, t[1] + 0.04, 14)), MT, X(t[0]), dY(X(t[0])) + t[1] / 2 - (tw.ring ? 0.014 : 0), 0);
  const Y = xn => dY(X(xn)), P = {}; // the parts by name: carrier/shapes.js; for a class measured off its plan also carrier/survey.js
  { const c = { s, L, X, Y, dY, edge, hb, jp, type: o.type, tw, MU, MT, MD, MAT, kaAt: hull.kaAt, house: (g, t, n, up) => house(g, t, n, jp, MT, up) }; Object.assign(P, shapes(c)); warParts(c, P); if (o.feet) surveyParts(c, P); }
  for (const [k, p] of o.parts) P[k](p);
  s.updateMatrixWorld(true); const guns = []; s.traverse(b => { if (b.userData.gun) guns.push({ g: b.userData.gun, m: b.matrixWorld.clone() }); }); // every barrel, for the check that none runs into anything (tools/clip.cjs)
  let tiny = null; if (o.fine && !small(o)) { tiny = new THREE.Group(); const T = []; s.traverse(m => { if (!m.isMesh) return; m.geometry.computeBoundingSphere(); if (m.geometry.boundingSphere.radius < 0.075 || m.geometry.userData.r < 0.0115) T.push(m); }); for (const m of T) tiny.attach(m); tiny.updateMatrixWorld(true); tiny = bake(tiny); } // window bars, ladders, wires: drawn with the small fittings, on ships close by
  const baked = bake(s);
  const roles = new Map([[MH, 'H'], [MU, 'U'], [MD, 'D'], [MT, 'T']]);
  const part = m => ({ geo: m.geometry, role: roles.get(m.material) || m.material }), parts = baked.children.map(part); parts.tiny = tiny ? tiny.children.map(m => ({ ...part(m), thin: true })) : []; parts.hull = hull; parts.seats = seats; parts.guns = guns; return parts;
}
const bbCache = new Map(), boatCache = {};
/** a small boat (carrier/boats.js): the harbour's launches, and what carries troops to a beach */
function boat(kind, paint, tint = 0, men = true) { const pz = PAINTS[paint] || PAINTS.m12, G = boatCache[kind + men] ??= boatParts(kind, men), out = new THREE.Group(), wood = kind === 'daihatsu', m = { H: paintMat(shade(pz.hull, tint), undefined, undefined, null, 'plain'), U: paintMat(shade(pz.upper, tint)), D: wood ? MAT.crate : paintMat(shade(pz.upper, tint - 0.05), 0.9, 0), K: MAT.black, S: MAT.boat, C: MAT.canvas };
  for (const k in G) { const q = new THREE.Mesh(G[k], m[k]); q.castShadow = q.receiveShadow = true; out.add(q); } out.userData.funnels = []; return out; }
// a ship is some twenty-five pieces, one a paint, and a harbour full of them is hundreds of draws, twice over with their shadows. All that is plain paint becomes
// one mesh, the paint kept point by point: the picture is the same
// Long Island's patches, each an outline in feet (x from amidships, y above the water), light on the dark hull and dark on the light plating of the hangar: her port side off 19-N-27986 (10 November 1941), her starboard side off 80-G-73390 (Pearl Harbor, 17 July 1942), both put right for
// perspective, good to about three feet. Painted once into a small picture, port above and starboard below, half a foot a point: red haze grey, green ocean grey, nothing navy blue. base: the plating of the hangar; lit, mid, dark: laid over it in that order
const PATCH = { port: { base: [[-30, 60, -30, 42, -59, 41, -59, 22, -113, 22, -139, 23.5, -161, 25, -203, 27, -203, 60]], mid: [],
    lit: [[263, 49, 238, 49, 238, 41, 238, 36, 240, 29, 243, 27, 245, 24, 247, 25, 255, 23], [214, 34, 206, 30, 201, 29, 194, 26, 193, 23, 197, 17, 203, 16, 205, 12, 210, 11, 209, 5, 219, 5, 224, 10, 220, 17, 217, 22, 218, 32], [179, 27, 172, 27, 168, 19, 166, 12, 171, 11, 172, 16, 178, 20], [156, 25, 147, 25, 146, 17, 149, 13, 153, 10, 157, 12, 154, 17, 158, 21], [134, 24, 126, 23, 124, 15, 125, 12, 130, 9, 131, 13, 135, 19], [89, 22, 85, 21, 86, 16, 86, 9, 88, 7, 90, 8, 91, 12, 97, 17, 89, 15], [67, 22, 58, 22, 57, 19, 53, 16, 62, 9, 67, 8, 69, 9, 63, 14], [31, 22, 15, 22, 15, 17, 18, 14, 19, 9, 24, 7, 28, 10, 29, 14, 31, 17], [-3, 22, -15, 22, -15, 18, -13, 13, -10, 10, -8, 6, -6, 9, 0, 11, 0, 15], [-33, 22, -46, 22, -43, 16, -44, 12, -40, 10, -39, 7, -35, 8, -37, 12, -34, 17], [-69, 24, -88, 24, -87, 17, -93, 10, -91, 6, -88, 0, -59, 0, -64, 4, -72, 7, -70, 11, -66, 15, -66, 19], [-104, 25, -127, 25, -129, 21, -125, 16, -118, 12, -111, 10, -108, 10, -104, 14], [-170, 28, -193, 28, -192, 22, -188, 18, -185, 13, -181, 10, -174, 11, -171, 15, -172, 21], [-218, 35, -233, 35, -233, 25, -232, 17, -232, 13, -236, 11, -228, 4, -216, 6, -212, 11, -218, 15, -214, 19, -213, 22, -217, 27]],
    dark: [[-60, 21, -66, 35, -73, 34, -74, 28, -74, 24, -72, 21]] },
  starboard: { base: [[-78, 60, -78, 22, -120, 22.5, -160, 24.5, -203, 27, -203, 60]], mid: [[185, 48, 206, 48, 203, 37, 206, 31, 210, 22, 214, 17, 212, 8, 202, 8, 195, 17, 187, 28]],
    lit: [[213, 52, 216, 40, 220, 35, 225, 26, 232, 25, 239, 21, 262, 21, 262, 52], [210, 21, 214, 17, 220, 6, 210, 7], [150, 27, 178, 33, 174, 25, 167, 18, 162, 14, 158, 7, 150, 10, 143, 8, 137, 8, 143, 17, 144, 24], [107, 25, 127, 26, 123, 17, 125, 10, 116, 4, 114, 9, 108, 9, 112, 17], [79, 24, 88, 24, 90, 17, 86, 9, 74, 10, 82, 14, 78, 21], [57, 24, 66, 24, 68, 16, 73, 10, 62, 9, 58, 19], [-2, 23, 7, 23, 13, 13, 16, 10, 9, 7, 2, 15], [-18, 23, -8, 23, -16, 14, -22, 8, -22, 13], [-79, 24, -71, 24, -73, 14, -75, 8, -78, 16],
      [-140, 30, -122, 30, -122, 8, -140, 8], [-158, 30, -153, 30, -152, 11, -157, 12], [-187, 32, -172, 32, -173, 18, -179, 11, -186, 17], [-213, 26, -200, 26, -189, 10, -194, 5, -206, 15]],
    dark: [[-171, 21, -171, 29, -166, 35, -158, 27, -158, 21], [-153, 21, -153, 34, -142, 34, -141, 21]] } };
let patchTex = null;
function patches() { if (patchTex) return patchTex; const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = 1024; c.height = 256; g.fillStyle = '#000'; g.fillRect(0, 0, 1024, 256);
  [PATCH.port, PATCH.starboard].forEach((S, k) => { g.save(); g.beginPath(); g.rect(0, k * 128, 1024, 128); g.clip(); const at = (p, i) => { const n = p.length / 2, j = (i % n) * 2; return [(p[j] + 256) * 2, k * 128 + 122 - p[j + 1] * 2]; };
    for (const [L, col, soft] of [[S.base, '#f00'], [S.lit, '#f00', 1], [S.mid, '#0f0', 1], [S.dark, '#000', 1]]) for (const p of L) { g.fillStyle = col; g.beginPath(); for (let i = 0; i <= p.length / 2; i++) { const a = at(p, i), b = at(p, i + 1); if (!soft) { g.lineTo(...a); continue; } const m = t => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], q = at(p, i + p.length / 2 - 1), h = [a[0] + (q[0] - a[0]) * 0.4, a[1] + (q[1] - a[1]) * 0.4]; g.lineTo(...h); g.quadraticCurveTo(...a, ...m(0.4)); } g.fill(); } g.restore(); }); // corners rounded
  patchTex = new THREE.CanvasTexture(c); patchTex.anisotropy = 4; return patchTex = letGo(patchTex); }
const mixes = {}, mix = (paint, metal, side) => mixes[paint + metal + side] ||= charred(weather(new THREE.MeshStandardMaterial({ vertexColors: true, metalness: metal ? 0.3 : 0, side, envMapIntensity: 0.9 }), PAINTS[paint]?.wr ? 'wreck' : PAINTS[paint]?.patch ? 'patch:plain' : 'plain', true), PAINTS[paint]?.wr); // metalness: only for whoever sets the light on her by it
// a wreck of 7 December: every plain part of her, guns and tubes too, has been through the same fire and oil
function charred(m, w) { if (!w) return m; const f = m.onBeforeCompile, V = (...a) => ({ value: new THREE.Vector4(...a) }), u = { uWr: V(w.fire || 0, w.oil || 0, w.top || 99, 0), uWf: V(w.x || 0, w.w || 99, 0, 0), uWs: V(w.weed || 0, w.mend || 0, 0, 0) }; m.onBeforeCompile = sh => { f(sh); Object.assign(sh.uniforms, u); sh.fragmentShader = 'uniform vec4 uWr, uWf, uWs;\n' + sh.fragmentShader; }; return m; }
function fuse(g, paint) { const by = {}; for (const o of g.children) { const m = o.material; if (o.isMesh && !o.isInstancedMesh && !o.children.length && !m.map && !m.transparent && !m.vertexColors && m.customProgramCacheKey() === 'ship-weather-plain') (by[(m.metalness > 0.2 ? 1 : 0) + '/' + m.side + '/' + +o.castShadow] ??= []).push(o); }
  for (const k in by) { const L = by[k]; if (L.length < 2) continue; const [metal, side, cast] = k.split('/').map(Number), q = new THREE.Mesh(mergeGeometries(L.map(o => { const s = o.geometry, G = s.index ? s.toNonIndexed() : new THREE.BufferGeometry(), n = (s.index ? G : s).attributes.position.count, m = o.material, c = new Float32Array(n * 3), r = new Uint8Array(n * 4), a = Math.round(m.roughness * 255), b = Math.round(m.metalness * 255); for (const k of ['position', 'normal']) if (!s.index) G.setAttribute(k, s.attributes[k]); for (const k in G.attributes) if (k !== 'position' && k !== 'normal') G.deleteAttribute(k);
      for (let i = 0; i < n; i++) { m.color.toArray(c, i * 3); r[i * 4] = a; r[i * 4 + 1] = b; } G.setAttribute('color', new THREE.BufferAttribute(c, 3)); G.setAttribute('aRM', new THREE.BufferAttribute(r, 4, true)); return G; })), mix(paint, metal, side)); q.castShadow = !!cast; q.receiveShadow = true; g.remove(...L); g.add(q); } return g; }
function battleship(o, paint, tint = 0, fit = true) {   // fit: with the small fittings, in a group of their own that is only shown from close by
  if (!bbCache.has(o)) bbCache.set(o, bbBuild(o)); const parts = bbCache.get(o); const jp = paint === 'jp'; if (o.coat && !jp && !PAINTS[paint].wr) paint = o.coat; const fk = 'fit' + jp; if (fit) parts[fk] ??= o.type === 'BB' && o.T.length < 3 ? [] : fittings({ ...o, jp }, parts, parts.hull, MAT); // transports and oilers serve both navies
  const pz = PAINTS[paint = coatOf(o, paint)];
  const mats = { H: paintMat(shade(pz.hull, tint), undefined, undefined, null, pz.wr ? 'plain' : pz.patch ? 'patch:hull' : 'hull', pz.wr || small(o) ? undefined : { hw: [o.L * 0.86, (o.fb ?? 0.6) * 0.72, o.fb ?? 0.6, o.L], ...(o.grime && { dk: o.grime }), ...(o.jp && !TRADE.test(o.type) ? { st: REDLINE } : {}) }), U: paintMat(shade(pz.upper, tint)), T: paintMat(shade(pz.upper, tint + (jp ? 0 : o.jp ? 0.03 : 0.035))),
    D: pz.wr ? paintMat(o.type === 'DD' ? 0x4d5359 : 0x5a5348, 0.95, 0) : o.lino ? paintMat(o.deck, 0.7, 0, null, 'lino:' + o.L) : o.type === 'DD' && !o.jp ? paintMat(o.deck ?? 0x3c4452, 0.9, 0) : paintMat(o.deck ?? (o.jp ? 0x8f8571 : 0x3c4452), 0.9, 0, plankTex, 'wood', o.calm && { dk: [0, 0, 0, -1] }) };
  const out = new THREE.Group();
  for (const { geo, role } of parts) { const m = new THREE.Mesh(geo, typeof role === 'string' ? mats[role] : role); m.castShadow = m.receiveShadow = true; out.add(m); }
  if (fit && !small(o)) { const f = new THREE.Group(); f.name = 'fit'; for (const { geo, role, thin } of [...parts[fk], ...parts.tiny]) { const m = new THREE.Mesh(geo, typeof role === 'string' ? mats[role] : role); m.castShadow = !thin; m.receiveShadow = true; f.add(m); } fuse(out, paint); out.add(fuse(f, paint)); } else fuse(out, paint);
  if (parts.hull?.deckY) out.userData.deck = Array.from({ length: 25 }, (_, i) => +parts.hull.deckY((i / 12 - 1) * o.L).toFixed(3)); // her main deck from stern to bow, for whatever burns or bursts on it
  out.userData.seats = parts.seats; out.userData.guns = parts.guns; out.userData.funnels = o.parts.filter(p => p[0] === 'funnel' || p[0] === 'flue').map(([k, p]) => { if (k === 'flue') { const t = p.s[p.s.length - 1]; return [(t[1] + t[2]) / 65.62, (t[0] + (t[4] ?? 0) / 2) / 32.81, (p.z ?? 0) / 32.81]; } return [p.x * o.L - Math.tan(p.rake ?? 0) * p.h, (p.y ?? 0.8) + p.h, 0]; });
  return out;
}

// ---------- ship classes (what the engine can build): two of them on the parts of carrier/shapes.js, every other one measured off its plan in carrier/plans.js ----------
// L = half length, hb = half beam, both in units of 10 m; xn = position along the hull, bow +1, stern -1
const TD4 = { n: 1, W: 0.2, D: 0.26, H: 0.14, bl: 0.4, br: 0.015 };            // old 4" single behind a shield
const small = c => /^(SS|YB|YF)/.test(c.type); // harbour craft and submarines: all of them in one piece, no fittings besides
const CLASSES = {
  cvUS: { type: 'CV', cls: 'Yorktown class', L: 12.35, hb: 1.25 },
  cvJP: { type: 'CV', cls: 'fleet carrier' },
  ...PLANS,
  caTreaty: PLANS.caNorthampton,   // any other American heavy cruiser
};
for (const [k, cls] of [['launch', 'launch'], ['daihatsu', 'landing barge'], ['lcp', 'landing boat']]) CLASSES[k] = { type: 'YB', cls, boat: k, L: BOAT[k].L / 65.62, hb: BOAT[k].hb / 32.81, fb: 0.1, T: [], tw: TD4 };
for (const k in CLASSES) { if (CLASSES[k].parts) CLASSES[k].fine = true; if (YARD[k]) CLASSES[k].yard = YARD[k]; }
export { weather, usCarrier, jpCarrier, warship, turretOf, house, plane, CLASSES, MAT, paintMat, rnd };
