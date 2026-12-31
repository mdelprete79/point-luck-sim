// Point Luck: getting the close-up view ready before it is needed. A material's program is built, and a model sent to the graphics card, the first time it is
// drawn: come down on a fleet or a base and all of that falls into the same second. Here it is done beforehand, a little at a time: the programs are built in the
// background (three's compile(), which does not wait for them), then the thing is drawn once into a picture of 16 points that nobody sees.
import * as THREE from 'three';
import { renderer } from './chart.js';
import { LITE } from '../ui/state.js';

let S = null, dark = null; const wait = ms => new Promise(r => setTimeout(r, ms)), probe = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, samples: LITE ? 2 : 4 }), // the same kind of picture as the real one, or the programs would be others
  mirror = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType }); // and as the sea's mirror (view/sea.js): the card prepares once more for each kind
renderer.debug.checkShaderErrors = !!navigator.webdriver; // asking for a program's messages waits until it is built; only the tests ask
/** the close-up view tells once: { scene, cam, sun, aim() puts the camera somewhere sensible, done() the shadow picture has been drawn over } */
export const stage = o => { S = o; };
let last = 0; for (const k of ['pointerdown', 'wheel', 'keydown', 'touchmove']) addEventListener(k, () => { last = performance.now(); }, { capture: true, passive: true }); addEventListener('pointermove', e => { if (e.buttons) last = performance.now(); }, { capture: true, passive: true });
/** nobody is moving the view: a good moment for something that takes a twentieth of a second */
export const quiet = () => performance.now() - last > 900 && !document.hidden;

/** build the programs of everything in o; resolves when they are there */
export async function programs(o, scene = S?.scene, cam = S?.cam, to = probe) { if (!scene) return; const was = renderer.getRenderTarget(); renderer.setRenderTarget(to); let L; try { L = [...renderer.compile(o, cam, scene)]; } finally { renderer.setRenderTarget(was); }
  for (let i = 0; i < 400 && L.some(m => { const p = renderer.properties.get(m).currentProgram; return p && !p.isReady(); }); i++) await wait(20); }
// of everything in the scene only these are seen: they, the lights and the camera are on a layer of their own for the moment
const ONLY = 1 << 9;
function draw(list) { const { scene, cam, sun } = S, back = [], set = (o, k, v) => { back.push([o, k, o[k]]); o[k] = v; }, added = []; for (const o of scene.children) if (o.isLight) set(o.layers, 'mask', o.layers.mask | ONLY); else if (o.visible) set(o, 'visible', false); set(cam.layers, 'mask', ONLY);
  for (const q of list) { set(q.layers, 'mask', ONLY); if (q.frustumCulled) set(q, 'frustumCulled', false); if (q.isInstancedMesh && !q.count) set(q, 'count', 1); let o = q; for (; o && o !== scene; o = o.parent) { if (!o.visible) set(o, 'visible', true); if (!o.parent) { added.push(o); scene.add(o); } } }
  // their shadows go into a picture of 16 points as well: the real one keeps what it holds, and need not be drawn over for each of these
  const h = sun.shadow, own = h.map, mx = h.matrix.clone(), n = h.mapSize.clone(), nu = h.needsUpdate; if (own) { h.map = dark; h.mapSize.setScalar(16); }
  const was = renderer.getRenderTarget(), ac = renderer.autoClear; S.aim(); h.needsUpdate = true; renderer.autoClear = true; renderer.setRenderTarget(probe);
  try { renderer.render(scene, cam); renderer.setRenderTarget(mirror); renderer.render(scene, cam); } finally { renderer.setRenderTarget(was); renderer.autoClear = ac; for (const [o, k, v] of back.reverse()) o[k] = v; for (const o of added) scene.remove(o); if (own) { dark = h.map; h.map = own; h.mapSize.copy(n); h.matrix.copy(mx); h.needsUpdate = nu; } else S.done(); } }
/** on a phone the points of a large finished model are kept by the graphics card alone: ours go once it has them. Not for anything that is read or merged again */
export const shed = o => { if (LITE) o.traverse(m => { if (m.isMesh && !m.isInstancedMesh && m.geometry.attributes.position?.array.byteLength > 2e5) forget(m.geometry); }); return o; };
/** the same for one shape, anywhere (view/close.js: the planes). What is written anew each frame stays */
// whole words a point, or Metal (every Apple machine) keeps a second, padded copy of the attribute
const word = (g, k, T, f, norm, n) => { const a = g.attributes[k], N = a.count, w = n || Math.ceil(a.itemSize * T.BYTES_PER_ELEMENT / 4) * 4 / T.BYTES_PER_ELEMENT, o = new T(N * w), s = a.array, m = a.itemSize; for (let i = 0; i < N; i++) for (let j = 0; j < m; j++) o[i * w + j] = f(s[i * m + j]); const b = new THREE.InterleavedBuffer(o, w); g.setAttribute(k, new THREE.InterleavedBufferAttribute(b, m, 0, norm)); };
const squeeze = g => { const A = g.attributes, F = k => A[k]?.array instanceof Float32Array && !A[k].isInterleavedBufferAttribute && !A[k].isInstancedBufferAttribute; if (F('normal')) word(g, 'normal', Int16Array, v => Math.max(-32767, Math.min(32767, Math.round(v * 32767))), true); if (F('color') && A.color.itemSize === 3 && !A.color.array.some(v => v > 1)) word(g, 'color', Uint16Array, v => Math.max(0, Math.round(v * 65535)), true); for (const k of ['normal', 'color', 'aK']) { const a = A[k]; if (a && !a.isInterleavedBufferAttribute && !(a.array instanceof Float32Array) && a.itemSize * a.array.BYTES_PER_ELEMENT % 4) word(g, k, a.array.constructor, v => v, a.normalized); } if (F('uv') && !A.uv.array.some(v => v < 0 || v > 1)) word(g, 'uv', Uint16Array, v => Math.round(v * 65535), true); };
export const forget = g => { if (!g.boundingSphere) g.computeBoundingSphere(); if (!g.boundingBox) g.computeBoundingBox(); squeeze(g); const gone = function () { this.array = new this.array.constructor(0); }; for (const a of [...Object.values(g.attributes), g.index]) if (a?.isInterleavedBufferAttribute) a.data.onUpload(gone); else if (a?.isBufferAttribute && !a.isInstancedBufferAttribute) a.onUpload(gone); return g; };
/** a large built shape in half the space, and none of it kept here once the card has it: normals in bytes, colours in 16 bits, a yard's measures (aE) in half floats */
const conv = (a, T, f) => { const o = new T(a.length); for (let i = 0; i < a.length; i++) o[i] = f(a[i]); return o; };
export const pack = g => { const A = g.attributes, to = (k, T, f, norm) => { const a = A[k]; if (a && a.array instanceof Float32Array) g.setAttribute(k, new THREE.BufferAttribute(conv(a.array, T, f), a.itemSize, norm)); }; to('normal', Int8Array, v => Math.max(-127, Math.min(127, Math.round(v * 127))), true); to('color', Uint16Array, v => Math.max(0, Math.min(65535, Math.round(v * 65535))), true); to('aK', Uint8Array, v => v, false); if (A.aE) { const e = A.aE, H = THREE.DataUtils.toHalfFloat; g.setAttribute('aE', new THREE.Float16BufferAttribute(conv(e.array, Uint16Array, H), 4)); } if (A.aG) g.deleteAttribute('uv'); return forget(g); };
/* ---- a little a frame ---- */
// What all of them together have had of this frame: milliseconds of work, and what was sent to the card. pace: how long a frame takes, by the last few. Where frames are slow anyway each gives more, or a base would keep him waiting for a minute
let pace = 16, spent = 0, fed = 0, prev = 0, urgent = 0; /** something is being made that he waits for: what can wait does */ export const busy = () => urgent > 0; const waiting = [], fresh = () => { spent = fed = 0; for (const r of waiting.splice(0)) setTimeout(r, 0); };
(function beat(t) { if (t) { pace += (Math.min(1000, t - prev) - pace) / 4; prev = t; } fresh(); requestAnimationFrame(beat); })();
/** the next frame has begun */
const frame = () => new Promise(r => { waiting.push(r); }); setInterval(() => { if (document.hidden) fresh(); }, 1000); // a hidden page has no frames
/** do a long piece of work, written as a generator that stops often, ten milliseconds a frame; on: still wanted? */
export async function inSlices(work, on) { urgent++; try { for (;;) { if (on && !on()) throw new Error('left'); const t = performance.now(), most = behind() ? 60 : Math.max(10, pace * .4); let r = null; if (spent < most) { do r = work.next(); while (!r.done && spent + performance.now() - t < most); spent += performance.now() - t; } if (r?.done) return r.value; await frame(); } } finally { urgent--; } }
// What a thing costs the first time: one for itself, one for each half megabyte (points or pictures) the card has not had yet, three for a program it has not drawn with. A frame takes 8 of that, a slow one up to 20
/** the title is over everything: nobody sees a slow frame, so what is made ahead may take most of the time there is */ export const behind = () => { const t = document.getElementById('title'); return !!t && !t.hidden && !t.classList.contains('off'); };
let line = Promise.resolve(); /* one at a time, whoever asks */ const fill = () => behind() ? 40 : Math.min(20, Math.max(8, pace / 2)), known = new WeakSet(), once = (o, n) => !o || known.has(o) ? 0 : (known.add(o), n), size = a => (a?.data || a)?.array?.byteLength || 0;
const costOf = o => { const g = o.geometry; let c = 1 + size(o.instanceMatrix) / 5e5; if (g) c += once(g, [...Object.values(g.attributes), g.index].reduce((n, a) => n + size(a), 0) / 5e5); for (const m of [o.material].flat()) if (m) { c += once(renderer.properties.get(m).currentProgram, 3); for (const t of Object.values(m)) if (t?.isTexture) c += once(t, (t.image?.width || 0) * (t.image?.height || 0) * 4 / 5e5); } return c; };
/** make these ready: programs, then every part of them, models and pictures, drawn where nobody sees it, a few a frame, however many a single thing is made of. calm: only while nobody is moving the view, and after whatever else is asked for; on: still wanted? */
export async function prepare(list, { calm = false, on } = {}) { if (!S || !list.length) return; const was = S, go = () => S === was && (!on || on()), L = []; if (!calm) urgent++;
  try { for (const o of list) { await programs(o); if (!go()) return; o.traverse(q => { if (q.isMesh || q.isLine || q.isPoints || q.isSprite) L.push(q); }); }
    for (let i = 0, k = L.length && costOf(L[0]); i < L.length;) { const B = [], most = fill(); let c = 0; do { B.push(L[i++]); c += k; k = i < L.length ? costOf(L[i]) : 0; } while (i < L.length && c + k <= most);
      for (let n = 0; calm && (urgent || !quiet() && n < 100); n++) await wait(100); await (line = line.catch(() => {}).then(async () => { if (fed && fed + c > most) await frame(); if (go()) { fed += c; draw(B); } })); if (!go()) return; }
  } finally { if (!calm) urgent--; } }
