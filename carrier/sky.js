// The sky: a clear trade-wind morning with banks of fair-weather cumulus, ray-marched once into a map when the page opens and then
// used three ways: as the sky itself, as what the sea reflects, and as the light on the ships.
import * as THREE from 'three';
// A sheet of plate shown from both sides: three.js moves the point it looks up in the shadow picture off the surface along the plate's own normal, which for half of them is into their own shadow. Toward the sun, whichever way the plate was built
{ const C = THREE.ShaderChunk, a = 'worldPosition + vec4( shadowWorldNormal * directionalLightShadows[ i ].shadowNormalBias, 0 )'; if (!C.shadowmap_vertex.includes(a)) console.error('THREE: shadowmap_vertex has changed'); C.shadowmap_vertex = C.shadowmap_vertex.replace(a, 'worldPosition + vec4( shadowWorldNormal * directionalLightShadows[ i ].shadowNormalBias * ( ( directionalShadowMatrix[ i ] * vec4( shadowWorldNormal, 0. ) ).z > 0. ? -1. : 1. ), 0 )'); }
const LX = new THREE.Vector3(), LY = new THREE.Vector3(), P = new THREE.Vector3();
/** where the shadow picture lies: about `at`, span to either side, moved by whole points of itself so that nothing crawls. Counted from `by`: a ship under way takes the points along with her, or her shadows would shiver as she slides across them */
export function placeSun(sun, at, span, by = null) {
  const s = sun.shadow.camera, px = 2 * span / sun.shadow.mapSize.x, r = Math.hypot(SUN.x, SUN.z), whole = L => { const u = P.dot(L), o = by ? by.x * L.x + by.z * L.z : 0; return Math.round((u - o) / px) * px + o - u; };
  if (s.right !== span || s.near !== 1) { Object.assign(s, { left: -span, right: span, top: span, bottom: -span, near: 1, far: 700 }); s.updateProjectionMatrix(); }
  LX.set(SUN.z / r, 0, -SUN.x / r); LY.crossVectors(SUN, LX); P.copy(at).setY(1.5); const u = whole(LX), v = whole(LY);
  sun.target.position.copy(P).addScaledVector(LX, u).addScaledVector(LY, v); sun.position.copy(sun.target.position).addScaledVector(SUN, 340); sun.shadow.normalBias = 0.004 + px * 0.9; }
export const SUN = new THREE.Vector3(-0.50, 0.50, 0.62).normalize(), SUNCOL = new THREE.Color(1.0, 0.90, 0.76);
export const NOISE = `float h31(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float h21(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }`;
// the map is wrapped round like a globe's, so its pole pinches: blurred, the sky straight overhead smears into a starburst, which the sea shows to anyone looking straight down. The upper sky has a flat map of its own for the blurred lookups
export const SKY = `uniform sampler2D uSky, uTop; uniform float uDrift;
vec3 skyRound(vec3 d, float y, float lod){ return textureLod(uSky, vec2(atan(d.z, d.x) / 6.2831853 + uDrift, sqrt(asin(y) / 1.5707963)), lod).rgb; }
vec3 skyTop(vec3 d, float lod){ float a = uDrift * 6.2831853, c = cos(a), s = sin(a); vec2 q = d.xz / (1. + max(d.y, 0.)); return textureLod(uTop, vec2(c * q.x - s * q.y, s * q.x + c * q.y) * .5 + .5, lod + .6).rgb; }
vec3 skyMap(vec3 d, float lod){ float y = clamp(d.y, 0.0005, 1.), k = lod < .5 ? 0. : smoothstep(.42, .7, y); if (k > .999) return skyTop(d, lod); vec3 c = skyRound(d, y, lod); return k > 0. ? mix(c, skyTop(d, lod), k) : c; }
// the haze has the colour of the horizon in that direction; looking steeply down there is no direction, so it turns to the average of the whole horizon
vec3 hazeCol(vec3 d){ float k = smoothstep(.25, .7, -d.y); vec3 c = k < 1. ? skyRound(d, .006, 2. + 5. * k) : vec3(0.); if (k > 0.) { vec3 m = vec3(0.); for (int i = 0; i < 4; i++) m += textureLod(uSky, vec2(float(i) * .25 + .125, .11), 7.).rgb; c = mix(c, m * .25, k); } return c; }`;
const BAKE = `precision highp float; varying vec2 vUv; uniform vec3 uSunD; uniform vec3 uSunC;
${NOISE}
float n3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(mix(h31(i), h31(i+vec3(1,0,0)), f.x), mix(h31(i+vec3(0,1,0)), h31(i+vec3(1,1,0)), f.x), f.y), mix(mix(h31(i+vec3(0,0,1)), h31(i+vec3(1,0,1)), f.x), mix(h31(i+vec3(0,1,1)), h31(i+vec3(1,1,1)), f.x), f.y), f.z); }
const float B = 62., T = 175.;                                   // cloud base and top, in tens of metres
float dens(vec3 p, int o){ float h = (p.y - B) / (T - B); if (h < 0. || h > 1.) return 0.;
  float big = n2(p.xz * .0021 + 3.7) * .62 + n2(p.xz * .0062 + 11.) * .38;                     // where the banks are
  float cell = n3(vec3(p.x, p.y * .8, p.z) * .0125 + 5.);                                   // each cloud
  float d = cell * .75 + big * .95 - 1.16 - h * h * .42 - h * .12; if (d < -.32) return 0.;
  float a = .5, k = .033, s = 0.; for (int i = 0; i < 5; i++) { if (i >= o) break; s += a * (n3(p * k + float(i) * 7.) - .5); a *= .52; k *= 2.15; }
  d += s * .62; return clamp(d * 5., 0., 1.) * smoothstep(0., .035, h); }
vec3 air(vec3 d){ float y = max(d.y, 0.), mu = dot(d, uSunD);
  vec3 c = mix(vec3(.36,.56,.83), vec3(.050,.150,.43), pow(y, .42)); c = mix(c, vec3(.52,.66,.80), exp(-y * 20.) * .75);
  c += uSunC * (.10 * pow(max(mu, 0.), 6.) + .22 * pow(max(mu, 0.), 40.) + .8 * pow(max(mu, 0.), 600.)); return c * .92; }
void main(){
  float az = vUv.x * 6.2831853, el = vUv.y * vUv.y * 1.5707963; vec3 d = vec3(cos(el) * cos(az), sin(el), cos(el) * sin(az));
  vec3 c = air(d); float mu = dot(d, uSunD);
  { vec2 q = d.xz / (d.y + .14); float w = n2(q * vec2(1.1, 3.2) + 4.) * .6 + n2(q * vec2(3.1, 8.) + 9.) * .4; c = mix(c, vec3(1.02,1.04,1.06), smoothstep(.52, .95, w) * .34 * smoothstep(.06, .35, d.y)); } // high thin cirrus
  float dy = max(d.y, .012), t0 = B / dy, t1 = min(T / dy, t0 + 1400.), st = (t1 - t0) / 72.; float tr = 1.; vec3 acc = vec3(0.);
  float ph = mix(.75 / (12.566) * 6., .0, 0.) + .9 * pow(max(mu, 0.), 9.), jit = h21(vUv * 1931.);
  float depth = 0., wsum = 0.;
  for (int i = 0; i < 72; i++) { float t = t0 + (float(i) + jit) * st; vec3 p = d * t; p.xz += 420.; float r = dens(p, 5); if (r > .003) {
      float sh = 0., q = 5.; for (int j = 0; j < 5; j++) { sh += dens(p + uSunD * q, j < 2 ? 4 : 2) * q * .75; q *= 1.75; }
      float ext = r * .085 * st, h = (p.y - B) / (T - B), beer = max(exp(-sh * .05), .30 * exp(-sh * .012)), pow_ = 1. - .55 * exp(-r * 6.);
      vec3 L = uSunC * 1.75 * beer * pow_ * (.62 + ph) + mix(vec3(.24,.30,.38), vec3(.46,.57,.72), smoothstep(0., .7, h)) * .82;
      float a = 1. - exp(-ext); acc += tr * a * L; depth += tr * a * t; wsum += tr * a; tr *= 1. - a; if (tr < .015) break; } }
  if (wsum > 0.) { float D = depth / wsum, f = exp(-D / 3300.); vec3 cc = acc / wsum; cc = mix(air(vec3(d.x, .03, d.z)), cc, f); c = mix(c, cc, (1. - tr) * smoothstep(.008, .03, d.y)); }
  gl_FragColor = vec4(c, 1.); }`;
export async function bakeSky(renderer, W, H, tick) {
  const rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping });
  const m = new THREE.ShaderMaterial({ vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: BAKE, uniforms: { uSunD: { value: SUN }, uSunC: { value: SUNCOL } }, depthTest: false, depthWrite: false });
  const s = new THREE.Scene(), q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m), cam = new THREE.Camera(); q.frustumCulled = false; s.add(q);
  const K = 16, ac = renderer.autoClear; renderer.autoClear = false; rt.scissorTest = true; rt.texture.generateMipmaps = false; // in strips, so no single frame is long enough to stall a phone
  for (let i = 0; i < K; i++) { if (i === K - 1) rt.texture.generateMipmaps = true; rt.scissor.set(0, Math.floor(H * i / K), W, Math.ceil(H / K)); renderer.setRenderTarget(rt); renderer.render(s, cam); renderer.setRenderTarget(null); await tick((i + 1) / K); }
  rt.scissorTest = false; m.dispose();
  const top = new THREE.WebGLRenderTarget(W / 4, W / 4, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
  q.material = new THREE.ShaderMaterial({ vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: `precision highp float; varying vec2 vUv; uniform sampler2D uSky; void main(){ vec2 q = vUv * 2. - 1.; float r = dot(q, q), y = max((1. - r) / (1. + r), .0005); gl_FragColor = vec4(textureLod(uSky, vec2(atan(q.y, q.x) / 6.2831853, sqrt(asin(y) / 1.5707963)), 1.).rgb, 1.); }`, uniforms: { uSky: { value: rt.texture } }, depthTest: false, depthWrite: false });
  renderer.setRenderTarget(top); renderer.render(s, cam); renderer.setRenderTarget(null); q.material.dispose(); renderer.autoClear = ac; rt.texture.userData.top = top.texture; return rt.texture;
}
export function skyDome(U) {
  const m = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: Object.assign(U, { uFill: { value: .6 } }), vertexShader: 'varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * mat3(modelMatrix) * position, 1.); gl_Position = p.xyww; }',
    fragmentShader: `varying vec3 vD; uniform vec3 uSunD; uniform vec3 uSunC; uniform float uDisc; uniform float uFill; ${SKY}
      void main(){ vec3 d = normalize(vD); vec3 c = d.y > 0. ? skyMap(d, 0.) : mix(hazeCol(d), vec3(.02,.06,.10), smoothstep(0., .25, -d.y)); float mu = dot(d, uSunD);
        // taken as light (no disc), the sky counts less blue than it looks: a ship's shaded side is lit as much by haze, cloud and bright water, and an eye there takes grey paint for grey. The blue sky alone made every shaded hull a navy blue one
        if (uDisc < .5) c = mix(c, vec3(dot(c, vec3(.2126, .7152, .0722))) * vec3(1.06, 1.03, .97), uFill) * (1. + .22 * uFill);
        c += uSunC * uDisc * (smoothstep(.99994, .99998, mu) * 60. + .5 * pow(max(mu, 0.), 2500.)); gl_FragColor = vec4(c, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` });
  const o = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 32), m); o.frustumCulled = false; o.renderOrder = -10; return o;
}
