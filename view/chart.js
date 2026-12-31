// Point Luck: the chart. The renderer, scene and camera, the sea floor and the land (flat shapes from the coastlines, fine
// squares near the camera), the water, the post passes and the camera moves (zoom, fly). Nothing here reads the simulation.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { HorizontalTiltShiftShader } from 'three/addons/shaders/HorizontalTiltShiftShader.js';
import { VerticalTiltShiftShader } from 'three/addons/shaders/VerticalTiltShiftShader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { R, LONC, LON_W, LON_E, LAT_S, LAT_N, mer, lonE, rad, deg } from '../sim/geo.js';
import { Q, LITE, $ } from '../ui/state.js';

/* ---------------- chart projection: lat/lon to world units ---------------- */
const YM = R * (mer(LAT_S) + mer(LAT_N)) / 2, MAPW = R * (LON_E - LON_W) * Math.PI / 180, MAPH = R * (mer(LAT_N) - mer(LAT_S));
function toW(lat, lon, y = 0) { return new THREE.Vector3(R * rad(lonE(lon) - LONC), y, -(R * mer(lat) - YM)); }
function fromW(x, z) { let lon = LONC + deg(x / R); if (lon > 180) lon -= 360; const my = (-z + YM) / R; return { lat: deg(2 * Math.atan(Math.exp(my)) - Math.PI / 2), lon }; }

/* ---------------- renderer & scene ---------------- */
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, LITE ? 1.25 : 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.2;
renderer.shadowMap.enabled = !Q.has('ns'); renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.prepend(renderer.domElement);
renderer.domElement.addEventListener('webglcontextlost', e => { e.preventDefault(); const d = document.createElement('div'); d.id = 'lost'; d.textContent = 'The chart ran out of graphics memory. Tap to reload.'; d.style.cssText = 'position:fixed;inset:0;z-index:40;display:flex;align-items:center;justify-content:center;background:rgba(15,20,23,.85);color:#f3ead8;font:600 16px Inter,sans-serif;text-align:center;padding:24px'; d.onclick = () => location.reload(); document.body.appendChild(d); });
const scene = new THREE.Scene();
{ const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; pm.dispose(); }
scene.background = new THREE.Color(0x0f1417);
const camera = new THREE.PerspectiveCamera(32, innerWidth / innerHeight, 0.5, 8000);
const controls = new OrbitControls(camera, renderer.domElement);
/* The Claude app on an iPhone shows the game in a sheet that a downward swipe closes, a pinch too, unless something under the finger can scroll. So there the chart and its labels stand still
   (sticky) in a box that really scrolls, with room above and below; it is put back to the middle whenever the fingers are off. The browser must be let do that scrolling: `pull` tells
   view/frame.js to refuse it nothing. Found by trial on the owner's phone ("Test A"); nothing here shows whether it works, only a real iPhone does. ?pull: try it anywhere */
const pull = navigator.maxTouchPoints > 0 && ('GestureEvent' in window || Q.has('pull')) ? document.createElement('div') : null;
if (pull) {
  pull.id = 'pull'; pull.innerHTML = '<div><div></div></div>'; document.body.prepend(pull); pull.firstChild.firstChild.append(renderer.domElement, $('#labels'), $('#look'), $('#sig')); renderer.domElement.style.touchAction = 'pan-y';
  let on = 0; const back = () => { if (!on) pull.scrollTop = innerHeight * 3; };
  for (const ev of ['touchstart', 'touchend', 'touchcancel']) document.addEventListener(ev, e => { on = e.touches.length; if (!on) for (const t of [80, 350]) setTimeout(back, t); }, { capture: true, passive: true }); // the first stops its running on, or the next tap would only stop it
  addEventListener('resize', back); requestAnimationFrame(back);
}
controls.enableDamping = true; controls.dampingFactor = 0.12;
controls.screenSpacePanning = false; controls.zoomToCursor = true; controls.zoomSpeed = 1.6;
controls.minDistance = 1.2; controls.maxDistance = 2700; controls.maxPolarAngle = 1.15; controls.minPolarAngle = 0.12;
controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_ROTATE };
const start = toW(10, -178);
controls.target.copy(start);
camera.position.copy(start).add(new THREE.Vector3(0, Math.cos(0.5), Math.sin(0.5)).multiplyScalar(1500));
controls.update();

scene.add(new THREE.HemisphereLight(0xeef3f7, 0x4a3e30, 1.25));
const sun = new THREE.DirectionalLight(0xfff0d8, 2.3);
sun.castShadow = true; sun.shadow.mapSize.set(LITE ? 1024 : 2048, LITE ? 1024 : 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.002;
scene.add(sun, sun.target);
const SUNDIR = new THREE.Vector3(-0.55, 1, -0.45).normalize();

const tl = new THREE.TextureLoader();
const loadTex = u => new Promise((res, rej) => tl.load(u, res, undefined, rej));
/* ---------------- the chart: sea floor by real depth, land as flat shapes cut from the coastlines ---------------- */
// relief.webp (tools/bake/relief_global.py, from GMRT): R hillshade, G sea depth (0..6000 m), B land height (0..3000 m), in the map's frame
const SMALL = LITE || innerWidth < 760;
const relTex = await loadTex(SMALL ? 'relief_m.webp' : 'relief.webp');
relTex.colorSpace = THREE.NoColorSpace; relTex.anisotropy = Math.min(SMALL ? 4 : 8, renderer.capabilities.getMaxAnisotropy());
const FINE_N = 16; // fine land squares drawn at once (the coarse land gives way inside them)
const mapU = { uRel: { value: relTex }, uMap: { value: new THREE.Vector2(MAPW, MAPH) }, uR: { value: R }, uYM: { value: YM }, uLonC: { value: LONC },
  uFine: { value: Array.from({ length: FINE_N }, () => new THREE.Vector4()) }, uTB: { value: new THREE.Vector4() } }; // uTB: the area view/terrain.js draws instead (corner, size)
const MAP_GLSL = `uniform sampler2D uRel; uniform vec2 uMap; uniform float uR; uniform float uYM; uniform float uLonC; uniform vec4 uFine[${FINE_N}], uTB;
bool inTerr(vec2 p) { vec2 q = p - uTB.xy; return q.x > 0. && q.y > 0. && q.x < uTB.z && q.y < uTB.w; }
vec2 mapUV(vec2 p) { return vec2(p.x / uMap.x + 0.5, 0.5 - p.y / uMap.y); }
float latOf(vec2 p) { return degrees(2.0 * atan(exp((-p.y + uYM) / uR)) - 1.5707963); }
float inFine(vec2 p) { for (int i = 0; i < ${FINE_N}; i++) { vec4 b = uFine[i]; if (b.z > b.x && p.x >= b.x && p.x <= b.z && p.y >= b.y && p.y <= b.w) return 1.0; } return 0.0; }
float mh21(vec2 p) { return fract(sin(dot(mod(p, 1000.0), vec2(127.1, 311.7))) * 43758.5453); }
float mvn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(mh21(i), mh21(i + vec2(1, 0)), f.x), mix(mh21(i + vec2(0, 1)), mh21(i + vec2(1, 1)), f.x), f.y); }
float mgrain(vec2 p, float k) { float g = 0.0; for (int o = 0; o < 4; o++) { float sc = k * pow(3.0, float(o)); float vis = 1.0 - smoothstep(0.15, 0.5, fwidth(p.x * sc)); g += (mvn(p * sc) - 0.5) * vis; } return g; }
vec3 srgb(vec3 c) { return pow(c, vec3(2.2)); }
// the sea floor by depth (m): the old chart's own colours, measured at these depths
vec3 seaFloor(float d) {
  vec3 c = srgb(vec3(0.506, 0.725, 0.671));
  c = mix(c, srgb(vec3(0.482, 0.706, 0.659)), smoothstep(65.0, 175.0, d));
  c = mix(c, srgb(vec3(0.380, 0.624, 0.604)), smoothstep(175.0, 425.0, d));
  c = mix(c, srgb(vec3(0.255, 0.490, 0.510)), smoothstep(425.0, 1050.0, d));
  c = mix(c, srgb(vec3(0.192, 0.404, 0.443)), smoothstep(1050.0, 2250.0, d));
  c = mix(c, srgb(vec3(0.145, 0.329, 0.384)), smoothstep(2250.0, 3750.0, d));
  return mix(c, srgb(vec3(0.125, 0.282, 0.349)), smoothstep(3750.0, 5250.0, d));
}
// land in natural colour: jungle in the tropics, ochre where it is dry (inland Australia), temperate greens north, tundra grey-green;
// shaded by the real relief, bare high ground browner
vec3 landColor(vec3 wp) {
  vec4 rl = texture2D(uRel, mapUV(wp.xz)); float shade = rl.r, hgt = rl.b * 3000.0, lat = latOf(wp.xz);
  float trop = 1.0 - smoothstep(18.0, 26.0, abs(lat)), cold = smoothstep(45.0, 54.0, lat);
  float lon = degrees(wp.x / uR) + uLonC, wob = (mvn(wp.xz * 0.02) - 0.5) * 6.0; // inland Australia, its edges wandering
  float dry = smoothstep(-15.0, -24.0, lat + wob) * (1.0 - smoothstep(-30.0, -37.0, lat + wob)) * smoothstep(116.0, 128.0, lon + wob) * (1.0 - smoothstep(143.0, 150.0, lon + wob));
  vec3 col = mix(mix(vec3(0.33, 0.41, 0.24), vec3(0.22, 0.34, 0.16), trop), vec3(0.47, 0.49, 0.42), cold);
  col = mix(col, vec3(0.62, 0.48, 0.30), dry);
  col *= 0.5 + 0.8 * shade;
  col = mix(col, vec3(0.45, 0.40, 0.32) * (0.6 + 0.6 * shade), smoothstep(900.0, 2200.0, hgt) * (1.0 - cold * 0.5));
  col = mix(col, vec3(0.92, 0.93, 0.95), smoothstep(2000.0, 2800.0, hgt) * smoothstep(30.0, 45.0, abs(lat))); // snow on high northern peaks
  return col * (1.0 + mgrain(wp.xz, 0.6) * 0.12);
}
float gline(float v, float w) { float d = abs(fract(v + 0.5) - 0.5); float fw = fwidth(v); return 1.0 - smoothstep(fw * w * 0.5, fw * w * 0.5 + fw, d); }
// the chart's lines of latitude and longitude (every 10 degrees, and every degree close in)
float graticule(vec2 p) {
  float lon = uLonC + degrees(p.x / uR), lat = latOf(p);
  float major = max(gline(lon / 10.0, 1.0), gline(lat / 10.0, 1.0));
  float minor = max(gline(lon, 0.8), gline(lat, 0.8)) * (1.0 - smoothstep(0.006, 0.014, fwidth(lon)));
  return max(major * 0.11, minor * 0.06);
}
`;
// the sea floor: one flat plane under the water, coloured by depth
const mapGeo = new THREE.PlaneGeometry(MAPW, MAPH, 1, 1); mapGeo.rotateX(-Math.PI / 2);
const mapMat = new THREE.MeshStandardMaterial({ roughness: 0.88, metalness: 0, envMapIntensity: 0.15 });
mapMat.onBeforeCompile = sh => {
  Object.assign(sh.uniforms, mapU);
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;').replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vWP;\n${MAP_GLSL}`).replace('#include <map_fragment>', `#include <map_fragment>
  { vec4 rl = texture2D(uRel, mapUV(vWP.xz)); vec3 c = seaFloor(rl.g * 6000.0) * (0.9 + 0.2 * rl.r);
    float n = mvn(vWP.xz * 0.9) * 0.5 + mvn(vWP.xz * 3.1) * 0.3 + mvn(vWP.xz * 11.0) * 0.2; c *= 1.0 + (n - 0.5) * 0.10;
    diffuseColor.rgb = mix(c, vec3(0.80, 0.77, 0.66), graticule(vWP.xz)); }`);
};
const mapMesh = new THREE.Mesh(mapGeo, mapMat); mapMesh.position.y = -0.05; scene.add(mapMesh);
const oceanU = { uTime: { value: 0 }, uClose: { value: 0 }, uWave: { value: 0 }, uOrigin: { value: new THREE.Vector2() }, uDS: { value: 57.8 }, uSunD: { value: SUNDIR } };
const waterMat = new THREE.MeshStandardMaterial({ color: 0x2c6673, transparent: true, opacity: 1, roughness: 0.62, metalness: 0, depthWrite: false, envMapIntensity: 0.12 });
waterMat.onBeforeCompile = sh => {
  Object.assign(sh.uniforms, oceanU);
  sh.vertexShader = 'varying vec3 vWPos;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vWPos = (modelMatrix * vec4(transformed, 1.)).xyz;');
  sh.fragmentShader = `uniform float uTime; uniform float uClose; uniform float uWave; uniform vec2 uOrigin; uniform float uDS; varying vec3 vWPos;
float hash(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec3 noised(vec2 x){ vec2 i = floor(x), f = fract(x); vec2 u = f*f*(3.-2.*f), du = 6.*f*(1.-f);
  float a = hash(i), b = hash(i+vec2(1,0)), c = hash(i+vec2(0,1)), d = hash(i+vec2(1,1));
  return vec3(a + (b-a)*u.x + (c-a)*u.y + (a-b-c+d)*u.x*u.y, du*(vec2(b-a, c-a) + (a-b-c+d)*u.yx)); }
` + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  vec3 nW = vec3(0., 1., 0.);
  if (uWave > 0.001) {
    vec2 p = (vWPos.xz - uOrigin) * uDS;
    float pf = length(fwidth(p));
    vec2 g = vec2(0.); float hl = 0., hs = 0.;
    mat2 M = mat2(1.), Rm = mat2(.8, .6, -.6, .8);
    float fq = .0012;
    for (int i = 0; i < 9; i++){
      float w = 1. - smoothstep(.1, .4, pf*fq);
      if (w > 0.) { vec2 q = M * p; vec3 n = noised(q*fq + vec2(uTime, -uTime*.7) * .04 * float(i+1)); float s = .03 * pow(.86, float(i)) * w; g += (n.yz * s) * M; if (i < 3) hl += (n.x - .5) * w; if (i > 5) hs += (n.x - .5) * w; }
      M = Rm * M; fq *= 2.6;
    }
    nW = normalize(vec3(-g.x, 1., -g.y));
    vec3 deep = vec3(.008,.048,.098), shallow = vec3(.022,.115,.200);
    vec3 oc = mix(deep, shallow, clamp(.4 + hl * .55, 0., 1.));
    float foam = smoothstep(.75, 1.1, hs) * .12; oc = mix(oc, vec3(.86,.92,.93), clamp(foam, 0., 1.));
    diffuseColor.rgb = oc;
  }
  diffuseColor.a = max(mix(0.08, 0.97, uClose), uWave * 0.38);`).replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  if (uWave > 0.001) normal = normalize(mix(normal, normalize(mat3(viewMatrix) * nW), max(uClose, uWave * 0.75)));`);
};
const water = new THREE.Mesh(new THREE.PlaneGeometry(MAPW, MAPH).rotateX(-Math.PI / 2), waterMat);
water.position.y = 0; water.receiveShadow = false; scene.add(water);
// shadows fall on the sea surface, not the sculpted seafloor below it
const shadowCatch = new THREE.Mesh(new THREE.PlaneGeometry(MAPW, MAPH).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.32, depthWrite: false }));
shadowCatch.position.y = 0.0003; shadowCatch.receiveShadow = true; shadowCatch.renderOrder = 2; scene.add(shadowCatch);
// table edge beyond the chart
const edge = new THREE.Mesh(new THREE.PlaneGeometry(MAPW * 3, MAPH * 3).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x15100c, roughness: 1 }));
edge.position.y = -4; scene.add(edge);

/* post */
const rt = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: LITE ? 0 : 4 });
const composer = new EffectComposer(renderer, rt); composer.renderTarget1.samples = 0; composer.renderTarget1.depthBuffer = false; // the scene is drawn into the second one (the passes after it change over an even number of times); the first only ever holds a flat picture
composer.setPixelRatio(Math.min(devicePixelRatio, LITE ? 1.25 : 2));
composer.addPass(new RenderPass(scene, camera));
const hts = new ShaderPass(HorizontalTiltShiftShader), vts = new ShaderPass(VerticalTiltShiftShader);
hts.uniforms.r.value = vts.uniforms.r.value = 0.5;
composer.addPass(hts); composer.addPass(vts); hts.enabled = vts.enabled = false; // switched on only when zoomed in (see the frame loop)
// darker toward the corners (the stock vignette fades them to grey, which laid a haze over everything away from the centre)
const vig = new ShaderPass({ uniforms: { tDiffuse: { value: null } }, vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
  fragmentShader: 'uniform sampler2D tDiffuse; varying vec2 vUv; void main(){ vec4 c = texture2D(tDiffuse, vUv); vec2 q = vUv - .5; gl_FragColor = vec4(c.rgb * (1. - .30 * smoothstep(.12, .62, dot(q, q) * 1.25)), c.a); }' }); composer.addPass(vig);
composer.addPass(new OutputPass());

/* ---------------- land: flat shapes from the coastlines (tools/bake/land_global.py, from GSHHG full resolution) ---------------- */
// land/coarse.bin covers the whole map (about 1 km detail, every island kept); land/p_<lon>_<lat>.bin hold 5-degree squares, up to sixteen to a file (tools/bake/pack.py), at about
// 40 m, loaded near the camera, where the coarse land gives way. Same colour, same shading: detail sharpens, nothing pops.
// .bin: uint32 n, uint32 offsets[n+1] (points), float32 lon,lat pairs; rings were cut at the square's (or the map's) edges
const LAND_Y = 0.006; // as high as the close-in sea allows without drawing over the land
function landMaterial(coarse) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, envMapIntensity: 0.15, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -12 }); // the offset: a hair above the sea, or from far off the two flicker through each other
  m.customProgramCacheKey = () => coarse ? 'land-coarse' : 'land-fine'; // three caches programs by onBeforeCompile's source text, the same for both
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, mapU);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLW;').replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvLW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vLW;\n${MAP_GLSL}`).replace('#include <map_fragment>', `#include <map_fragment>
  { if (inTerr(vLW.xz)) discard; ${coarse ? 'if (inFine(vLW.xz) > 0.5) discard;' : ''} diffuseColor.rgb = mix(landColor(vLW), vec3(0.80, 0.77, 0.66), graticule(vLW.xz) * 0.6); }`);
  };
  return m;
}
const coastMat = coarse => { const m = new THREE.LineBasicMaterial({ color: 0x2e2418, transparent: true, opacity: 0.5 }); m.customProgramCacheKey = () => coarse ? 'coast-coarse' : 'coast-fine';
  m.onBeforeCompile = sh => { Object.assign(sh.uniforms, mapU);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLW;').replace('#include <project_vertex>', '#include <project_vertex>\nvLW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vLW;\n${MAP_GLSL}`).replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n  if (inTerr(vLW.xz)' + (coarse ? ' || inFine(vLW.xz) > 0.5' : '') + ') discard;'); };
  return m; };
// one .bin into a land mesh and its coastline (the cut edges along a square's border are not coast)
function buildLand(buf, box, coarse) {
  const dv = new DataView(buf), n = dv.getUint32(0, true), off = new Uint32Array(buf, 4, n + 1), ll = new Float32Array(buf, 4 + 4 * (n + 1));
  const pos = new Float32Array(ll.length / 2 * 3), idx = [], seg = [], eps = 1e-4;
  for (let k = 0; k < ll.length / 2; k++) { const p = toW(ll[2 * k + 1], ll[2 * k]); pos[3 * k] = p.x; pos[3 * k + 2] = p.z; }
  const onEdge = (a, b) => { const ax = ll[2 * a], ay = ll[2 * a + 1], bx = ll[2 * b], by = ll[2 * b + 1];
    return (Math.abs(ax - bx) < eps && (Math.abs(ax - box[0]) < eps || Math.abs(ax - box[2]) < eps)) || (Math.abs(ay - by) < eps && (Math.abs(ay - box[1]) < eps || Math.abs(ay - box[3]) < eps)); };
  for (let r = 0; r < n; r++) {
    const a = off[r], b = off[r + 1], contour = [];
    for (let k = a; k < b; k++) contour.push(new THREE.Vector2(pos[3 * k], -pos[3 * k + 2]));
    for (const t of THREE.ShapeUtils.triangulateShape(contour, [])) idx.push(a + t[0], a + t[1], a + t[2]);
    for (let k = a; k < b; k++) { const k2 = k + 1 < b ? k + 1 : a; if (!onEdge(k, k2)) seg.push(pos[3 * k], 0, pos[3 * k + 2], pos[3 * k2], 0, pos[3 * k2 + 2]); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  const nrm = g.attributes.normal; for (let k = 0; k < nrm.count; k++) nrm.setXYZ(k, 0, 1, 0); // flat: the shading comes from the relief image
  const mesh = new THREE.Mesh(g, landMaterial(coarse)); mesh.position.y = LAND_Y; mesh.receiveShadow = true;
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(seg, 3));
  mesh.layers.enable(3); // the close-up view draws its map of the shore from this layer
  const line = new THREE.LineSegments(lg, coastMat(coarse)); line.position.y = LAND_Y + 0.0002; line.renderOrder = 3;
  return { mesh, line };
}
const coarseBuf = await (await fetch('land/coarse.bin')).arrayBuffer();
const coarseLand = buildLand(coarseBuf, [LON_W, LAT_S, LON_E, LAT_N], true);
// a land test for the close-up ships (view/fleet.js steers them clear): the coarse coastline (about 1 km) drawn into a small
// bitmap one degree square at a time, as the ships need it (about 900 m a cell)
const LT = 128, landTiles = new Map(), landRings = (() => {
  const dv = new DataView(coarseBuf), n = dv.getUint32(0, true), off = new Uint32Array(coarseBuf, 4, n + 1), ll = new Float32Array(coarseBuf, 4 + 4 * (n + 1)), out = [];
  for (let r = 0; r < n; r++) { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (let k = off[r]; k < off[r + 1]; k++) { const x = ll[2 * k], y = ll[2 * k + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    out.push({ a: off[r], b: off[r + 1], x0, y0, x1, y1 }); }
  return { ll, rings: out };
})();
function landTile(ix, iy) {
  const rs = landRings.rings.filter(q => q.x1 >= ix && q.x0 <= ix + 1 && q.y1 >= iy && q.y0 <= iy + 1); if (!rs.length) return null;
  const cv = document.createElement('canvas'); cv.width = cv.height = LT; const g = cv.getContext('2d', { willReadFrequently: true }), ll = landRings.ll;
  g.fillStyle = '#fff';
  for (const q of rs) { g.beginPath(); for (let k = q.a; k < q.b; k++) { const X = (ll[2 * k] - ix) * LT, Y = (iy + 1 - ll[2 * k + 1]) * LT; if (k === q.a) g.moveTo(X, Y); else g.lineTo(X, Y); } g.closePath(); g.fill(); }
  const d = g.getImageData(0, 0, LT, LT).data, t = new Uint8Array(LT * LT); for (let i = 0; i < t.length; i++) t[i] = d[4 * i] > 127 ? 1 : 0; return t;
}
function isLand(lat, lon) {
  const x = lonE(lon), ix = Math.floor(x), iy = Math.floor(lat), key = ix * 1000 + iy;
  let t = landTiles.get(key); if (t === undefined) { t = landTile(ix, iy); landTiles.set(key, t); }
  if (!t) return false;
  return t[Math.min(LT - 1, ((iy + 1 - lat) * LT) | 0) * LT + Math.min(LT - 1, ((x - ix) * LT) | 0)] === 1;
}
scene.add(coarseLand.mesh, coarseLand.line);
const fineIndex = (await (await fetch('land/index.json')).json()).tiles.map(([lo, la, lo1, la1, , , at, len, few]) => {
  const a = toW(la1, lo), b = toW(la, lo1); return { lo, la, lo1, la1, at, len, few, box: new THREE.Vector4(a.x, a.z, b.x, b.z), c: new THREE.Vector3((a.x + b.x) / 2, 0, (a.z + b.z) / 2), state: 'off' };
});
const packs = {}, packOf = t => { const k = t.few ? 'few' : `${Math.floor(t.lo / 20) * 20}_${Math.floor(t.la / 20) * 20}`; return packs[k] ||= fetch(`land/p_${k}.bin`).then(r => { if (!r.ok) throw new Error(k); return r.arrayBuffer(); }).catch(e => { delete packs[k]; throw e; }); };
const FINE_AT = 90; // camera distance below which the fine squares load
// called every few hundred ms by the frame loop: load the squares nearest the camera's target, drop the far ones
function landTick(dist) {
  const tgt = controls.target, want = dist < FINE_AT ? fineIndex.map(t => ({ t, d: Math.max(0, Math.abs(t.c.x - tgt.x) - (t.box.z - t.box.x) / 2, Math.abs(t.c.z - tgt.z) - (t.box.w - t.box.y) / 2) }))
    .filter(o => o.d < dist * 1.2).sort((a, b) => a.d - b.d).slice(0, SMALL ? 8 : FINE_N).map(o => o.t) : [];
  for (const t of fineIndex) {
    if (want.includes(t) && t.state === 'off') {
      t.state = 'loading';
      packOf(t).then(all => all.slice(t.at, t.at + t.len)).then(buf => { if (t.state !== 'loading') return; t.vis = buildLand(buf, [t.lo, t.la, t.lo1, t.la1], false); scene.add(t.vis.mesh, t.vis.line); t.state = 'on'; syncFine(); }).catch(() => { t.state = 'off'; });
    } else if (!want.includes(t) && t.state !== 'off' && !(t.state === 'on' && dist < FINE_AT * 1.15 && fineIndex.filter(x => x.state === 'on').length <= (SMALL ? 8 : FINE_N))) {
      if (t.vis) { for (const o of [t.vis.mesh, t.vis.line]) { o.removeFromParent(); o.geometry.dispose(); o.material.dispose(); } t.vis = null; }
      t.state = 'off'; syncFine();
    }
  }
}
// the coarse land gives way inside the loaded squares
const landSeen = { n: 0 }; // goes up when the land on the chart changes
function syncFine() { landSeen.n++; const on = fineIndex.filter(t => t.state === 'on').slice(0, FINE_N); mapU.uFine.value.forEach((v, i) => on[i] ? v.copy(on[i].box) : v.set(0, 0, 0, 0)); }

/* ---------------- camera moves: a step nearer or out, flying to a place ---------------- */
let zoomTween = null;
function zoomBy(f) { const off = camera.position.clone().sub(controls.target); zoomTween = { from: off.length(), to: THREE.MathUtils.clamp(off.length() * f, controls.minDistance, controls.maxDistance), t: 0 }; }
function stepZoom(dt) {
  if (!zoomTween) return; const Z = zoomTween; Z.t = Math.min(1, Z.t + dt * (Z.pan ? 1.1 : 3));
  const ss = x => { x = THREE.MathUtils.clamp(x, 0, 1); return x * x * (3 - 2 * x); };
  // flying somewhere: travel while high, then descend (or climb first, then travel), so the view never dives at the wrong spot
  const mode = !Z.pan ? 'zoom' : Z.to < Z.from * 0.9 ? 'in' : Z.to > Z.from * 1.1 ? 'out' : 'pan';
  const kp = mode === 'in' ? ss(Z.t / 0.55) : mode === 'out' ? ss((Z.t - 0.45) / 0.55) : ss(Z.t), kz = mode === 'in' ? ss((Z.t - 0.4) / 0.6) : mode === 'out' ? ss(Z.t / 0.55) : ss(Z.t);
  const d = Z.from * Math.pow(Z.to / Z.from, kz); const off = camera.position.clone().sub(controls.target).setLength(d);
  if (Z.pan) Z.pan[1].copy(toW(Z.ll.lat, Z.ll.lon)).add(Z.off); // a force under way is met where she is, not where she was
  if (Z.pan) controls.target.lerpVectors(Z.pan[0], Z.pan[1], kp); if (Z.lean != null) { const r = off.length(), a = Math.atan2(off.x, off.z), e0 = Z.e0 ??= Math.asin(off.y / r), e = e0 + (Z.lean - e0) * kz; off.set(Math.sin(a) * Math.cos(e) * r, Math.sin(e) * r, Math.cos(a) * Math.cos(e) * r); } camera.position.copy(controls.target).add(off); if (Z.t >= 1) zoomTween = null;
}
// glide the camera to a place, optionally to a new camera distance; on phones aim a little north so the chat sheet doesn't cover it
function flyTo(ll, dist, lean, y = 0) { /* lean: how high above the ground the view ends up looking from, in radians; y: the ground there */ const d0 = camera.position.distanceTo(controls.target), d1 = dist ? THREE.MathUtils.clamp(dist, controls.minDistance, controls.maxDistance) : d0; const to = toW(ll.lat, ll.lon); to.y += y; if (innerWidth < 760 && panelOpen()) to.z += d1 * 0.22; zoomTween = { from: d0, to: d1, t: 0, pan: [controls.target.clone(), to], ll, lean, off: to.clone().sub(toW(ll.lat, ll.lon)) }; }
const bound = () => zoomTween?.pan ? { at: zoomTween.pan[1], dist: zoomTween.to } : null; // where a flight is going
const flying = () => !!zoomTween && !!zoomTween.pan, stopFly = () => { zoomTween = null; };
const panelOpen = () => !$('#panel').matches('.closed, .slim'); // the whole radio; the bar he writes in is out of the way
window.__landTick = d => landTick(d); // tests: headless frames are too slow to load the fine squares by themselves
export { pull, mapU, MAP_GLSL, isLand, renderer, scene, camera, controls, sun, SUNDIR, toW, fromW, MAPW, MAPH, YM, loadTex, oceanU, landTick, landSeen, bound, composer, hts, vts, zoomBy, stepZoom, flyTo, flying, stopFly, panelOpen };
