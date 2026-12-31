// Point Luck: how far a base looks: a dotted circle where its patrol planes turn back, the slices they fly today lightly filled, fading outward, and a small faint circle for its radar. For a Japanese
// base only a red circle, when our own intelligence book believes that flying boats are there. What is drawn is what the engine says (searchOf): nothing is reckoned here. Made once when a base is
// chosen and again when the day's plan changes; there is no work a frame. ui/bases.js shows it with the base's card.
import * as THREE from 'three';
import { scene, toW, renderer } from './chart.js';
import { gdest } from '../sim/geo.js';
const root = new THREE.Group(); root.visible = false; scene.add(root); let key = '';
const at = (b, brg, nm) => toW(...Object.values(gdest(b, brg, nm)), .12), DOTS = 144, STEP = 5; // STEP: degrees and a sixth of the way out: fine enough for the curve the chart gives a straight sixty degrees
const dot = new THREE.DataTexture(Uint8Array.from({ length: 1024 }, (_, i) => { const p = i >> 2, r = Math.hypot(p % 16 - 7.5, (p >> 4) - 7.5); return i % 4 < 3 ? 255 : 255 * Math.min(1, Math.max(0, 8 - r)); }), 16, 16); dot.magFilter = dot.minFilter = THREE.LinearFilter; dot.needsUpdate = true; // round
const mat = (color, size, opacity) => new THREE.PointsMaterial({ color, map: dot, size: size * renderer.getPixelRatio(), sizeAttenuation: false, transparent: true, opacity, depthTest: false });
function ring(b, nm, m, n = DOTS) { const p = new THREE.Points(new THREE.BufferGeometry().setFromPoints(Array.from({ length: n }, (_, i) => at(b, i * 360 / n, nm))), m); p.renderOrder = 6; p.frustumCulled = false; root.add(p); }
/** one slice of forty-five degrees: strongest at the base, all but gone where the planes turn back */
function slice(b, brg, nm, P, C) { const N = 45 / STEP, v = (i, j) => { const w = at(b, brg - 22.5 + i * STEP, nm * j / 6); P.push(w.x, w.y, w.z); C.push(.95, .92, .85, .17 - .15 * j / 6); }; for (let i = 0; i < N; i++) for (let j = 0; j < 6; j++) { v(i, j); v(i + 1, j + 1); v(i, j + 1); if (j) { v(i, j); v(i + 1, j); v(i + 1, j + 1); } } }
const fill = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
/** b: the base chosen, or null; q: searchOf(b) in the engine */
export function showSearch(b, q) {
  const k = b && q && (q.r || q.radar) ? [b.id, q.r, q.radar, q.slices, q.foe].join() : ''; if (k === key) return; key = k; for (const o of root.children) { o.geometry.dispose(); if (o.material !== fill) o.material.dispose(); } root.clear(); root.visible = !!k; if (!k) return;
  if (q.slices?.length) { const P = [], C = []; for (const s of q.slices) slice(b, s, q.r, P, C); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 4)); const m = new THREE.Mesh(g, fill); m.renderOrder = 4; m.frustumCulled = false; root.add(m); }
  if (q.r) ring(b, q.r, q.foe ? mat(0xe0483c, 3, .8) : mat(0xf3ead8, 2.3, .85)); if (q.radar) ring(b, q.radar, mat(0xf3ead8, 2, .45), 60);
}
