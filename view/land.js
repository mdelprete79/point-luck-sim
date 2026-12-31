// The shore in the close-up view: islands with their real heights (the chart's relief picture) inside their real coastlines (drawn from
// above by close.js: a sharp picture nearby, a wide one out to the horizon). Units: 10 m.
import * as THREE from 'three';
import { SKY } from '../carrier/sky.js';
import { mapU, MAP_GLSL } from './chart.js';

export function makeLand(U, lite) {
  const NA = lite ? 120 : 260, NR = lite ? 70 : 150, R0 = 12, R1 = 7000, pos = [], idx = []; for (let j = 0; j <= NR; j++) { const r = R0 * Math.pow(R1 / R0, j / NR) - (j ? 0 : R0); for (let i = 0; i < NA; i++) { const a = i / NA * Math.PI * 2; pos.push(Math.cos(a) * r, 0, Math.sin(a) * r); if (j < NR) { const p = j * NA + i, q = j * NA + (i + 1) % NA; idx.push(p, q, p + NA, q, q + NA, p + NA); } } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  const u = { ...U, ...mapU, uN: { value: null }, uF: { value: null }, uNM: { value: new THREE.Vector3() }, uFM: { value: new THREE.Vector3() }, uC: { value: new THREE.Vector2() }, uA: { value: new THREE.Vector2() }, uK: { value: 667 }, uHz: { value: 3000 } };
  const COMMON = `precision highp float; ${MAP_GLSL} uniform sampler2D uN, uF; uniform vec3 uNM, uFM; uniform vec2 uC, uA; uniform float uK;
    // how much of the ground here is land, seen sharply (lod 0) or softly; the near picture gives way to the wide one at its edge
    float cover(vec2 p, float lod){ vec2 a = (p - uNM.xy) * vec2(uNM.z, -uNM.z) + .5, b = (p - uFM.xy) * vec2(uFM.z, -uFM.z) + .5; vec2 e = abs(a - .5); float k = smoothstep(.42, .49, max(e.x, e.y)); vec2 f = abs(b - .5); float o = 1. - step(.5, max(f.x, f.y)); return mix(textureLod(uN, a, lod).r, textureLod(uF, b, max(0., lod - 2.5)).r * o, k); }
    float hill(vec2 p){ float m = max(cover(p, 4.), 0.), h = texture2D(uRel, mapUV(p / uK + uA)).b * 300.; vec2 q = p + uA * uK; float n = mvn(q * .006) * .5 + mvn(q * .017 + 7.) * .28 + mvn(q * .05 + 3.) * .14 + mvn(q * .15) * .05; float s = smoothstep(.5, 1., m); return .1 + s * (.6 + (h * 1.15 + 3.) * (.35 + 1.3 * n) * s); }`;
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: u, side: THREE.DoubleSide, vertexShader: `${COMMON} varying vec3 vW; void main(){ vec2 p = position.xz + uC; float r = length(position.xz), y = hill(p) - max(r - 400., 0.) * .0004; if (cover(p, 5.) < .01) y = -6.; vW = vec3(p.x, y, p.y); gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.); }`.replace(/fwidth\(([^)]*)\)/g, '1.0'),
    fragmentShader: `${COMMON} varying vec3 vW; uniform vec3 uSunD, uSunC; uniform float uHz; ${SKY}
      void main(){ vec2 p = vW.xz; float c0 = cover(p, 0.); if (c0 < .5 || inTerr(p / uK + uA)) discard; vec3 V = cameraPosition - vW; float dist = length(V); V /= dist; float e = max(1.5, dist * .004), h = hill(p); vec3 N = normalize(vec3(h - hill(p + vec2(e, 0.)), e, h - hill(p + vec2(0., e)))); vec2 q = p + uA * uK;
        vec3 c = landColor(vec3(p.x / uK + uA.x, 0., p.y / uK + uA.y)) * .62; float n1 = mvn(q * .11), n2 = mvn(q * .43), n3 = mvn(q * 1.7), n4 = mvn(q * 5.3), f = 1. - smoothstep(60., 400., dist);
        c *= .62 + .5 * n1 + .34 * n2 + (.36 * n3 + .3 * n4 - .33) * f; c = mix(c, c * vec3(1.35, 1.2, .8), smoothstep(.55, .8, mvn(q * .031)) * .5); // canopy, and clearings
        float soft = cover(p, 3.); c = mix(vec3(.50, .44, .32) * (.85 + .3 * n3), c, smoothstep(.56, .68, soft + (n2 - .5) * .1)); // a strip of beach
        float l = max(dot(N, uSunD), 0.); vec3 col = c * (uSunC * 1.35 * l + vec3(.30, .40, .52) * (.55 + .45 * N.y)); vec3 hz = hazeCol(-V); col = mix(hz, col, exp(-pow(dist / uHz, 1.15))); gl_FragColor = vec4(col, 1.); }` })); mesh.frustumCulled = false; mesh.visible = false; return { mesh, u };
}
