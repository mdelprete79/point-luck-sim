// Point Luck: the frame loop and the chart's interaction. Every frame: run the clock, place every piece and label,
// drive the close-up view, render. Taps, double taps, the wheel, pinch, the battle view. One clock runs everything, at every zoom.
import * as THREE from 'three';
import * as E from '../sim/engine.js';
import { T, US, JP, PLACES, contacts, strikes, when, describePos, returnBase, rangesFor, strikeHome } from '../sim/engine.js';
import { gbear, upn, rad } from '../sim/geo.js';
import { Q, $, S, X10, M5, LITE, beat } from '../ui/state.js';
import { LOG, glog, flushLog } from '../ui/log.js';
import { step, setSpeed, slowTo, easeRate } from '../ui/clock.js';
import { nearTerrain, groundAt, stepSoft, headFor, spots, visited, soon } from './terrain.js';
import { pull, renderer, camera, controls, sun, SUNDIR, oceanU, toW, fromW, MAPW, MAPH, composer, hts, vts, stepZoom, stopFly, flyTo, flying, bound, landTick } from './chart.js';
import { signsUI, stepSigns } from './plots.js';
import { second, bVis, uVis, cVis, sVis, dbgVis, placeObjs, pinMesh, makeLabel, held, write, setLine, ringPts, routePts, pathPts, isEscort, supportPoint, labelsEl, draftRing, draftPath, draftFlag, rangeRing, fullRing, selectUnit, unitLabel, paintAshore } from './pieces.js';
import { overOf } from './struck.js';
import { fleetObjs, berthOf, SHIPS_AT, CTR_FULL, kOf, wrapA } from './fleet.js';
import { busy, behind } from './ready.js';
import { moveClose, shipAt, updateClose, renderClose, closeInfo, closeDist, focusOf, setScale, scaleDown, FADE } from './close.js';
import { halt, bar, release, goBase, stepLook, clear, stepBar, glued, nearest, clickClose, pickAt, goForce, ride, go, attack, lookingAt, quietBase } from './look.js';
import { battle, tidy } from '../ui/signals.js';
import { sounds } from './sound.js';
import { closeOpen } from '../ui/open.js';
import { hint, curUnit, getDraft, drafts, draftChanged, syncComposer } from '../ui/chat.js';

const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), plane0 = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const level = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0); function hitGround(ev, y = 0) { level.constant = -y; ndc.set(ev.clientX / innerWidth * 2 - 1, -ev.clientY / innerHeight * 2 + 1); ray.setFromCamera(ndc, camera); const p = new THREE.Vector3(); return ray.ray.intersectPlane(level, p) ? p : null; }
let down = null, clickAt = null, mouse = null, hov = 0; renderer.domElement.addEventListener('pointercancel', () => { down = null; });
renderer.domElement.addEventListener('pointermove', e => { mouse = e.pointerType === 'mouse' && !e.buttons ? [e.clientX, e.clientY] : null; }); renderer.domElement.addEventListener('contextmenu', e => e.preventDefault());
renderer.domElement.addEventListener('pointerdown', e => {
  if (!e.isPrimary) { down = clickAt = null; return; } // a second finger: he is zooming, and the finger that stood still is no tap
  down = { x: e.clientX, y: e.clientY, t: performance.now() };
});
// a double click on a force goes down to her flagship; on a strike, down among its planes
labelsEl.addEventListener('wheel', e => { e.preventDefault(); renderer.domElement.dispatchEvent(new WheelEvent('wheel', e)); }, { passive: false }); // the wheel zooms with the pointer on a counter too
// a drag of the mouse that begins on a counter or a name moves the chart as if it had begun beside it (a finger's: grip, below)
let onTag = null; labelsEl.addEventListener('pointerdown', e => { onTag = e.pointerType !== 'touch' && !e.button ? { id: e.pointerId, x: e.clientX, y: e.clientY } : null; });
labelsEl.addEventListener('pointermove', e => { if (onTag?.id !== e.pointerId || !controls.enabled || Math.hypot(e.clientX - onTag.x, e.clientY - onTag.y) < 8) return; onTag = null; renderer.domElement.dispatchEvent(new PointerEvent('pointerdown', { pointerId: e.pointerId, pointerType: e.pointerType, isPrimary: true, button: 0, buttons: 1, clientX: e.clientX, clientY: e.clientY })); down = clickAt = null; });
for (const n of ['pointerup', 'pointercancel']) addEventListener(n, () => { onTag = null; });
labelsEl.addEventListener('click', e => { closeOpen({ keep: e.target.closest('.lbl'), radio: !e.target.closest('.us'), but: e.target.closest('.plot') ? 'site' : null }); }, true); // the old card goes and the new one comes in the same click. A force's counter picks who he is talking to; any other tag is part of the chart
renderer.domElement.addEventListener('pointerup', e => {
  if (!down) return; const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y), rest = e.pointerType === 'touch' && performance.now() - down.t > 500; down = null; if (moved > 6 || rest) return; const twice = clickAt && performance.now() - clickAt.t < 380 && Math.hypot(e.clientX - clickAt.x, e.clientY - clickAt.y) < 14; clickAt = twice ? null : { t: performance.now(), x: e.clientX, y: e.clientY };
  if (second(e)) { clickAt = null; return; }
  const shut = S.placing ? [] : closeOpen(); if (shut.includes('radio')) return; // a click on the chart closes whatever he had opened (ui/open.js); with the radio open it does nothing more
  if (inClose > 0.5 && !S.placing) { clickClose(e.clientX, e.clientY, twice, twice ? hitGround(e) : null, e.pointerType === 'touch'); return; }
  const p = hitGround(e); if (!p) return;
  if (S.placing) { const u = curUnit(), ll = E.nearestWater(fromW(p.x, p.z)); drafts[u.id] = { posture: 'patrol', obj: ll, objName: describePos(ll), r: 75 }; /* go there, whatever they were doing: nothing of the old order is kept */ S.placing = false; hint(''); $('#say').value = ''; syncComposer(); $('#send').click(); return; }
  // tap on a counter
  ndc.set(e.clientX / innerWidth * 2 - 1, -e.clientY / innerHeight * 2 + 1); ray.setFromCamera(ndc, camera);
  for (const u of US) { const v = uVis[u.id]; if (v && ray.intersectObject(v.g, true).length) { if (twice) goForce(u.id); else selectUnit(u.id, !shut.includes(v.lbl)); return; } }
  for (const c of contacts) { const v = cVis[c.id]; if (v && v.g && ray.intersectObject(v.g, true).length) { if (!shut.includes(v.lbl)) v.lbl.classList.add('open'); return; } }
  for (const st of strikes) { const v = sVis[st.id]; if (v && ((v.g.visible && ray.intersectObject(v.g, true).length) || (v.pg && v.pg.visible && ray.intersectObject(v.pg, true).length))) { S.ride(st.id, twice); return; } }
});

for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(ev, e => e.preventDefault(), { passive: false });
// refuse the browser only what it would scroll or zoom itself. Not a single finger's touchstart: with every touch refused from its first moment, the Claude app on an iPhone took them all for its own swipe and began to close the game
const free = e => pull?.contains(e.target); // on an iPhone the browser scrolls the box behind the chart (view/chart.js)
document.addEventListener('touchmove', e => { if (free(e)) return; if (e.touches.length > 1 || onChart(e)) e.preventDefault(); }, { passive: false });
document.addEventListener('touchstart', e => { if (!free(e) && e.touches.length > 1) e.preventDefault(); }, { passive: false });
let lastTouchEnd = 0; document.addEventListener('touchend', e => { const n = Date.now(); if (n - lastTouchEnd < 320 && e.target === renderer.domElement) e.preventDefault(); lastTouchEnd = n; }, { passive: false });

/* two fingers, as on any map: what is under them stays under them. Apart or together zooms, a twist turns, both up or down leans the view; with a subject held, it stays
   in the middle and they zoom, twist and lean. (The controls' own way turned the view whenever the middle between the fingers moved, which in a pinch it always does) */
let grip = null; const sph = new THREE.Spherical(), gv = new THREE.Vector3();
/** the ground under a finger. Looking low across it, a finger high on the screen is near the horizon, where its breadth is miles: from where the ground would run away under it (`a0`), it goes on at that
    speed and no faster, past the horizon too, so that a slide moves the map much the same from anywhere on the glass */
const under = m => { const t = controls.target; camera.updateMatrixWorld(); ndc.set(m.x / innerWidth * 2 - 1, -m.y / innerHeight * 2 + 1); ray.setFromCamera(ndc, camera); const r = ray.ray.direction, o = camera.position, D = o.distanceTo(t), c = Math.max(0.02, (o.y - t.y) / D), H = c * D;
  const a0 = Math.acos(Math.min(0.999, Math.max(c / 1.5, Math.sqrt(c / 4)))), reach = a => a < a0 ? H * Math.tan(a) : H * Math.tan(a0) + H / Math.cos(a0) ** 2 * (a - a0), l = Math.hypot(r.x, r.z) || 1, g = reach(Math.acos(-r.y)), fx = t.x - o.x, fz = t.z - o.z, f = Math.hypot(fx, fz) || 1, more = f - reach(Math.acos(c)); /* the middle of the picture stays the middle */
  return new THREE.Vector3(o.x + r.x / l * g + fx / f * more, t.y, o.z + r.z / l * g + fz / f * more); };
const ROUND = new Set(['ship', 'strike', 'cap', 'wing']); // what one finger turns about, once held
const NEXT = 60; // px: two fingers side by side. Nearer than that they only tremble: no zoom, no twist
const fingers = e => { const [a, b] = e.touches; return b ? { n: 2, x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2, d: Math.max(NEXT, Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY)), a: Math.atan2(b.clientY - a.clientY, b.clientX - a.clientX) } : { n: 1, x: a.clientX, y: a.clientY }; };
const sig = $('#sig'), onChart = t => t.target === renderer.domElement || labelsEl.contains(t.target) || bar.contains(t.target); // the bar takes up a good part of a phone's screen: a drag that begins on it moves the map too
/* The controls see only the mouse; fingers are all ours, one or two, and at every move we ask the browser which are on the glass. Never count them from their going down and up: a phone
   does not always tell of a finger that lifted (its app took the swipe), and one that seemed to be still there left the map stuck until the page was loaded again */
addEventListener('pointerdown', e => { controls.enabled = e.pointerType !== 'touch'; }, true);
document.addEventListener('touchstart', e => { const n = e.touches.length; if (n > 2 || ![...e.touches].some(t => onChart(t) || sig.contains(t.target))) { grip = null; return; } /* the other may rest on the bar. One that begins on a card of news slides the map too, unless it goes sideways: then it waves the card away (S.swipe, ui/signals.js) */ const f = fingers(e); stopFly(); halt(); slid = 0; if (n === 2) down = clickAt = null; coast.set(0, 0, 0); grip = { was: f, from: f, how: '', slid: 0, t0: controls.target.clone() }; }, { passive: true });
document.addEventListener('touchmove', e => { if (S.swipe) grip = null; if (!grip) return; const f = fingers(e), w = grip.was, o = grip.from; if (f.n !== w.n) { grip.was = grip.from = f; grip.how = ''; return; } // a finger lifted: the other goes on sliding, once it really moves
  let turn = 0, lean = 0, zoom = 1; const held = glued(); if (f.n === 1) { if (!grip.how) { if (Math.hypot(f.x - o.x, f.y - o.y) < 7) return; grip.how = 'one'; grip.was = f; stopFly(); if (held && !(grip.round = ROUND.has(lookingAt()?.k))) release(); /* a ship or a plane he has chosen stays in the middle and the finger turns the view about her; anything else is let go, and the map slides */ return; } /* less than that is a tap */ }
  else { const tw = wrapA(f.a - o.a), dd = Math.abs(f.d - o.d), dy = Math.abs(f.y - o.y), dx = Math.abs(f.x - o.x), pinch = dd > dy * 0.7; /* px. They lean the view only when they go up or down together: with the thumb still, a pinch moves the middle between them too, by half as much as it brings them nearer */
    if (!grip.how || grip.how === 'one') { if ((pinch && dd > 10) || dx > 16 || Math.abs(tw) * f.d > 30) grip.how = 'map'; else if (dy > 14 && dy > dx * 2) grip.how = 'lean'; else return; } else if (grip.how === 'lean' && pinch && dd > 40) grip.how = 'map'; if (grip.how === 'lean') lean = (f.y - w.y) / innerHeight * -Math.PI; else { zoom = (w.d / f.d) ** 1.6; /* quicker than the fingers: the way down from the whole Pacific is long */ if (grip.turns) turn = wrapA(f.a - w.a) * THREE.MathUtils.smoothstep(f.d, NEXT, 2 * NEXT); else if (Math.abs(tw) > 0.3 && Math.abs(tw) * f.d > 50) grip.turns = true; } }
  if (f.n === 1 && held) { turn = -(f.x - w.x) / innerHeight * 2 * Math.PI; lean = -(f.y - w.y) / innerHeight * Math.PI; }
  const t = controls.target, p = !held && !lean && under(w), d0 = camera.position.distanceTo(t), off = camera.position.clone().sub(t); sph.setFromVector3(off);
  sph.radius = THREE.MathUtils.clamp(d0 * zoom, Math.min(d0, nearest() / kOf(fromW(t.x, t.z).lat)), controls.maxDistance); if (d0 < 25) sph.theta += turn; if (lean) sph.phi = THREE.MathUtils.clamp(sph.phi + lean, controls.minPolarAngle, Math.min(controls.maxPolarAngle, held ? 9 : Math.max(sph.phi, 1.35))); camera.position.copy(t).add(off.setFromSpherical(sph)); camera.lookAt(t);
  if (!held && !lean) { gv.copy(p).sub(under(f)); gv.y = 0; t.add(gv); camera.position.add(gv); if (f.n === 1) { const n = e.timeStamp, dt = Math.max(8, n - (grip.at || n - 16)) / 1000; grip.at = n; coast.lerp(gv.divideScalar(dt), 0.5).clampLength(0, 3 * sph.radius); } } // by the finger's own clock: a busy phone hands over several moves at once
  grip.was = f; }, { passive: true });
let slid = 0; addEventListener('click', e => { if (slid && performance.now() - slid < 350 && (onChart(e) || sig.contains(e.target))) { e.preventDefault(); e.stopImmediatePropagation(); } }, true); // a drag that ends where it began, on a button, is no tap on it
const coast = new THREE.Vector3(); let stuck = 0; // let go in a slide, the map runs on for a moment
for (const ev of ['touchend', 'touchcancel']) document.addEventListener(ev, e => { if (!grip) return; if (e.touches.length) { grip.was = grip.from = fingers(e); grip.how = ''; grip.turns = false; coast.set(0, 0, 0); return; }
  if (grip.how) slid = performance.now(); const g = grip, l = Math.hypot(g.was.x - g.from.x, g.was.y - g.from.y), t = controls.target; grip = null; if (g.how !== 'one' || e.timeStamp - (g.at || 0) > 90) coast.set(0, 0, 0);
  if (g.how === 'one' && !g.round && l > 40 && t.distanceTo(g.t0) < 1e-3 * camera.position.distanceTo(t) && stuck++ < 20) { const s = lookingAt(); glog('stuck', { px: Math.round(l), held: glued(), sub: s && s.k, km: +(closeDist / 100).toFixed(2), page: +(visualViewport?.scale || 1).toFixed(2) }); } }, { passive: true }); // for the log: a finger went across the glass and the map stayed where it was
function runOn(dt) { if (grip || glued() || !coast.lengthSq()) return; const d = camera.position.distanceTo(controls.target); if (coast.length() < d * 0.01) { coast.set(0, 0, 0); return; } gv.copy(coast).multiplyScalar(dt); controls.target.add(gv); camera.position.add(gv); coast.multiplyScalar(Math.exp(-dt * 7)); }

// fast wheel zoom toward the cursor; trackpad pinch arrives as ctrl+wheel
function onWheel(e) {
  e.preventDefault(); e.stopImmediatePropagation();
  const dy = e.deltaY * (e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 800 : 1);
  const k = e.ctrlKey ? 0.022 : 0.0035;
  const off = camera.position.clone().sub(controls.target); const d0 = off.length();
  const d1 = THREE.MathUtils.clamp(d0 * Math.exp(THREE.MathUtils.clamp(dy, -250, 250) * k), Math.min(d0, nearest() / kOf(fromW(controls.target.x, controls.target.z).lat)), controls.maxDistance);
  const hit = !glued() && hitGround(e, controls.target.y); // on the level the view turns about, not the sea's: over an airfield 45 m up every notch went too far down and sprang back
  if (hit) { const f = 1 - d1 / d0; const shift = hit.sub(controls.target).multiplyScalar(f); controls.target.add(shift); camera.position.add(shift); }
  camera.position.copy(controls.target).add(off.setLength(d1));
}
renderer.domElement.addEventListener('wheel', onWheel, { capture: true, passive: false });
// labels and pins sit above the canvas: let scroll and trackpad pinch over them zoom the map too
labelsEl.addEventListener('wheel', onWheel, { capture: true, passive: false });



signsUI({ labels: labelsEl, camera, toW, ground: (x, z) => groundAt(x, z) / kOf(fromW(x, z).lat), base: quietBase, spot: b => spots[b.id] || [b.lat, b.lon] });
const tmp = new THREE.Vector3();
// a label tied to a piece: offset by the piece's size on screen (k pieces south, negative = north), plus a few pixels
const _pa = new THREE.Vector3(), _pb = new THREE.Vector3();
function nearPiece(wpos, s, k, px) { _pa.copy(wpos).project(camera); _pb.copy(wpos); _pb.z += s * k; _pb.project(camera); return (_pa.y - _pb.y) / 2 * innerHeight + px; }
function place(lbl, wpos, dy = 14) {
  if (held(lbl)) return;
  tmp.copy(wpos).project(camera);
  if (tmp.z > 1 || tmp.x < -1.2 || tmp.x > 1.2 || tmp.y < -1.2 || tmp.y > 1.2) { lbl.style.display = 'none'; return; }
  lbl.style.display = ''; lbl.style.left = ((tmp.x + 1) / 2 * innerWidth) + 'px'; lbl.style.top = ((1 - tmp.y) / 2 * innerHeight + dy) + 'px';
}
/* the open card of a force or a sighting: under its counter, or over it where there is no room, and never off the screen; on a phone a sheet at the foot, the chart moved once if it would cover the counter */
let laid = null, up = null;
function lay(l, near) {
  const m = l.querySelector('.more'), c = l.firstElementChild; if (!m || l.style.display === 'none') return; up = l; const W = innerWidth, H = innerHeight, x = parseFloat(l.style.left), y = parseFloat(l.style.top), ch = c.offsetHeight, w = m.offsetWidth, h = m.offsetHeight, sheet = W < 560 && !near;
  let a = Math.max(8, Math.min(W - w - 8, x - w / 2)), b = y + ch + 6; if (sheet) { a = 8; b = H - h - 8; } else { const foot = near && !$('#look').hidden ? $('#look').offsetTop : S.writing ? H - 80 : H; if (b + h > foot - 8) b = y - h - 6; b = Math.max(70, b); }
  m.style.left = a - (x - l.offsetWidth / 2) + 'px'; m.style.top = b - y + 'px'; if (laid !== l) { laid = l; if (sheet && (y + ch > b - 12 || y < 66)) setTimeout(() => { if (l.classList.contains('open')) S.shiftChart?.(x, y, x, Math.max(80, b / 2)); }, 460); } // not before a second tap could have come: the counter must still be there
}
S.soon = soon; S.layCard = l => lay(l, inClose > 0.5); S.watching = id => inClose > 0.5 && lookingAt()?.id === id; // he is there already
let lastF = performance.now(), labelTick = 0;
let unseen = 0;
function frame(now) {
  if (Q.has('sim')) return; // test mode: no rendering, scripts drive the clock
  const dtR = Math.min(0.1, (now - lastF) / 1000) * (window.__ts || 1); lastF = now; // __ts: headless tests only (their frames are few)
  const camD = camera.position.distanceTo(controls.target);
  S.simDtMin = easeRate(dtR) * dtR; // the speed on the buttons is the speed of the world, whatever is on the screen
  { try { step(S.simDtMin); } catch (e) { if (LOG.errs++ < 50) glog('error', { msg: String(e.stack || e.message).slice(0, 500) }); setSpeed(0); } }
  { // the chart stays north-up: turning the view is allowed close in, and eases back to north as you zoom out
    const far = THREE.MathUtils.smoothstep(camD, 25, 120), az = controls.getAzimuthalAngle();
    if (far > 0.01) { const nz = Math.abs(az) < 1e-4 ? 0 : az * (1 - Math.min(1, dtR * 4 * far)); controls.minAzimuthAngle = controls.maxAzimuthAngle = nz; }
    else { controls.minAzimuthAngle = -Infinity; controls.maxAzimuthAngle = Infinity; }
  }
  const seen = safe(() => moveClose(camera, controls), []); stepZoom(dtR); runOn(dtR); stepLook(dtR, inClose > 0.5); controls.update(); clear();
  // keep the camera over the chart
  controls.target.x = THREE.MathUtils.clamp(controls.target.x, -MAPW / 2, MAPW / 2); controls.target.z = THREE.MathUtils.clamp(controls.target.z, -MAPH / 2, MAPH / 2);
  const dist = camera.position.distanceTo(controls.target);
  const s = THREE.MathUtils.clamp(dist * 0.011, 0.03, 14); // piece scale
  if (now - (landTick.at || 0) > 300) { landTick.at = now; landTick(dist); const to = bound(); if (to) headFor(to.at.x, to.at.z, to.dist); nearTerrain(controls.target, dist); } // fine land squares near the camera
  camera.near = Math.max(0.0008, dist * 0.04); camera.far = Math.max(120, dist * 25); camera.updateProjectionMatrix();
  const close = 1 - THREE.MathUtils.clamp((dist - 1.5) / 20, 0, 1);
  hts.uniforms.h.value = (2.0 * close * close) / innerWidth; vts.uniforms.v.value = (2.0 * close * close) / innerHeight;
  hts.enabled = vts.enabled = close > 0.01; // two full-screen blurs that do nothing when zoomed out
  // sun & shadows follow the view
  const span = Math.max(2.5, dist * 1.3);
  sun.position.copy(controls.target).addScaledVector(SUNDIR, span * 2); sun.target.position.copy(controls.target);
  const sc = sun.shadow.camera; sc.left = sc.bottom = -span; sc.right = sc.top = span; sc.near = 1; sc.far = span * 5; sc.updateProjectionMatrix();

  const near = inClose > 0.5; shipTags(seen, near);
  if (labelTick % 15 === 0) paintAshore();
  if (spots.done && !spots.set) { spots.set = true; for (const o of placeObjs) { const p = spots[o.b.id]; if (p) o.pin.position.copy(toW(p[0], p[1])); } }
  for (const o of placeObjs) { o.pin.position.y = 0; o.pin.scale.setScalar(s * 0.8); const show = near ? tmp.copy(o.pin.position).distanceTo(controls.target) < 3.5 : o.ash ? true : o.hush && dist > 120 ? false : o.big ? dist < 1100 || o.b.port >= 5 : dist < 380; o.lbl.style.opacity = show ? 1 : 0; o.lbl.style.pointerEvents = show ? '' : 'none'; place(o.lbl, tmp.copy(o.pin.position).setY(0), 6 + 0); }
  labelTick++; document.body.classList.toggle('placing', S.placing); // picking a point: every label lets the tap through to the chart
  if (labelTick % 40 === 0) tidy();
  for (const u of US) {
    const v = uVis[u.id]; if (!v) continue;
    // forces in the same port: close in, each label sits over its own berth; further out the counters stand side by side
    const bth = u.inPort ? berthOf({ key: u.id, o: u, side: 'us' }) : null, p = toW(u.lat, u.lon);
    if (bth) { if (dist < SHIPS_AT) { const S = 1 / kOf(u.lat); p.x += bth.ox * S; p.z += bth.oz * S; } }
    v.g.position.copy(p); v.g.scale.setScalar(s); v.g.rotation.y = bth ? Math.PI / 2 : -rad(u.hdg) + Math.PI / 2;
    if (labelTick % 15 === 1 || v.lbl.innerHTML === '') write(v.lbl, unitLabel(u));
    if (!held(v.lbl)) { const mini = dist > CTR_FULL || dist < SHIPS_AT, port = bth && dist >= SHIPS_AT && bVis[u.inPort]; v.lbl.classList.toggle('mini', mini && !port); v.lbl.classList.toggle('port', !!port); place(v.lbl, port ? tmp.copy(port.pin.position) : p, port ? S.shields ? 26 + (port.dy || 0) : 25 : dist < SHIPS_AT ? nearPiece(p, s, 0.9, 14) : mini ? -20 : -32); if (port) v.lbl.style.left = (parseFloat(v.lbl.style.left) + (bth.idx - (bth.n - 1) / 2) * 53) + 'px'; } // the counter sits on the force; close in, it hangs below the ships; forces in port are chips side by side under the port's name
    const o = u.order;
    const tgt = u.raid?.stage === 'withdraw' ? returnBase(u) : (isEscort(o.posture) && o.screenOf && supportPoint(u)) || o.obj; // a raid pulling out heads home
    setLine(v.path, routePts(u, tgt), s); v.path.material.opacity = S.selected === u.id ? 0.95 : 0.4;
    const showRing = false; // no zone ring: the commander decides how far to range
    v.ring.visible = showRing; if (showRing) { setLine(v.ring, ringPts(o.obj, o.r), s); v.ring.material.opacity = S.selected === u.id ? 0.85 : 0.35; }
    v.flag.visible = !isEscort(o.posture) && !u.inPort && u.raid?.stage !== 'withdraw'; v.path.visible = !u.inPort; v.flag.position.copy(toW(o.obj.lat, o.obj.lon)); v.flag.scale.setScalar(s * (S.selected === u.id ? 0.9 : 0.6));
    v.objLbl.textContent = !near && S.selected === u.id && v.flag.visible && !u.inPort && !(o.base && PLACES[o.objName]) && !PLACES[o.objName] ? o.objName : ''; if (v.objLbl.textContent) place(v.objLbl, v.flag.position, nearPiece(v.flag.position, s, 0.8, 6)); else v.objLbl.style.display = 'none';
  }
  up = null; { // counters never sit on top of each other: nudge overlapping ones apart sideways
    const L = US.map(u => uVis[u.id]?.lbl).filter(l => l && l.style.display !== 'none').map(l => ({ l, x: parseFloat(l.style.left), y: parseFloat(l.style.top), ...(l.classList.contains('port') ? { w: 53, h: 41 } : l.classList.contains('mini') ? { w: 54, h: 42 } : { w: 70, h: 70 }) })).sort((a, b) => a.x - b.x);
    for (let it = 0; it < 3; it++) for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) { const A = L[i], B = L[j], w = (A.w + B.w) / 2; if (A.y < B.y + B.h && B.y < A.y + A.h && B.x - A.x < w) { const d = (w - (B.x - A.x)) / 2; A.x -= d; B.x += d; } }
    for (const o of L) if (!held(o.l)) { o.l.style.left = o.x + 'px'; if (o.l.classList.contains('open')) lay(o.l, near); } else if (o.l.classList.contains('open')) up = o.l;
  }
  const su = US.find(x => uVis[x.id]?.lbl.classList.contains('open')); // how far her planes reach: only round the force whose card he has open. One kind of circle at a time (a base has its search circle, view/search.js)
  rangeRing.visible = !!su && su.carriers.some(k => k.dmg < 1) && dist > SHIPS_AT; if (rangeRing.visible) setLine(rangeRing, ringPts(su, rangesFor('us').D, 96), s); { const R = rangesFor('us'); fullRing.visible = rangeRing.visible; if (fullRing.visible) setLine(fullRing, ringPts(su, Math.min(R.F, R.D, R.T), 96), s); }
  // draft
  const cu = !$('#panel').classList.contains('closed') ? curUnit() : null; const dr = cu && drafts[cu.id];
  const showDraft = !!(cu && dr && draftChanged(cu));
  draftRing.visible = draftPath.visible = draftFlag.visible = showDraft;
  if (cu) {
    const d = getDraft(cu);
    if (showDraft) { draftRing.visible = false; const tg = (isEscort(d.posture) && d.screenOf && US.find(x => x.id === d.screenOf)) || d.obj; setLine(draftPath, pathPts(cu, tg), s); draftFlag.position.copy(toW(d.obj.lat, d.obj.lon)); draftFlag.scale.setScalar(s * (0.9 + Math.sin(now / 250) * 0.08)); }
  }
  // contacts
  for (const c of contacts) {
    const v = cVis[c.id]; if (!v || !v.g) continue; const age = c.forecast ? 0 : (T - c.t) / 60;
    const fade = c.forecast ? (T < c.until && !contacts.some(x => x.ref === c.gref && T - x.t < 720) ? 1 : 0) : (age > 12 ? 0 : 1); v.g.visible = v.disc.visible = v.ringL.visible = fade > 0; v.lbl.style.display = fade ? '' : 'none';
    if (!fade) continue;
    const r = c.err + Math.min(age * 8, 60); const p = toW(c.lat, c.lon);
    v.disc.position.copy(p).setY(0.08); v.disc.scale.setScalar(r * upn(c.lat)); v.disc.material.opacity = 0.2 * Math.max(0.15, 1 - age / 12); v.ringL.material.opacity = 0.75 * Math.max(0.25, 1 - age / 12);
    setLine(v.ringL, ringPts(c, r, 64), s); v.g.position.copy(p); v.g.scale.setScalar(s);
    if (labelTick % 15 === 1 || !v.lbl.innerHTML) { const ageTxt = age < 1 ? 'just now' : `${Math.round(age)} hr old`; write(v.lbl, `<div class="ctr jp"><b>?</b><span>${c.label.replace(/ (force|group)\?$/, '?')}</span></div><div class="more card"><div class="who">${c.label}</div><div>Course ${c.course}, speed ${c.spd}</div><div>${ageTxt[0].toUpperCase() + ageTxt.slice(1)} · ${c.src}</div></div>`); }
    { const mini = dist > CTR_FULL || dist < SHIPS_AT; v.lbl.classList.toggle('mini', mini); place(v.lbl, p, dist < SHIPS_AT ? nearPiece(p, s, -0.9, -28) : mini ? -16 : -24); if (v.lbl.classList.contains('open') && !held(v.lbl)) lay(v.lbl, near); }
  }
  if (!up) laid = null;
  for (const st of strikes) { const v = sVis[st.id]; { const f = near && focusOf(st.id); v.attackAt = f ? new THREE.Vector3(f.x, f.y, f.z) : null; v.g.visible = !near; } const p = overOf(st); v.g.position.copy(p); v.g.scale.setScalar(s); const tgt = st.phase !== 'home' ? (st.phase === 'attack' ? { lat: st.lat + Math.cos(rad(st.hdg)), lon: st.lon + Math.sin(rad(st.hdg)) } : st.aim) : (strikeHome(st) || st.aim); v.g.rotation.y = -rad(gbear(st, tgt)) + Math.PI; place(v.lbl, v.attackAt || p, near && T < st.goT ? -80 /* still starting: clear of her carrier's name */ : v.attackAt ? -34 : nearPiece(p, s, -2.6, -30)); }
  if (Q.has('truth')) for (const g of JP) { const d = dbgVis[g.id] || (dbgVis[g.id] = pinMesh(0xff00ff)); d.position.copy(toW(g.lat, g.lon)); d.scale.setScalar(s); }
  // battle hint
  stepSoft(dtR, inClose > 0); sea(dist, now / 1000); const was = inClose, d0 = closeDist; inClose = safe(() => updateClose(camera, controls, S.simDtMin * 60, dtR), inClose);
  if (d0 < 1e8) for (const [at, i, txt] of COMING_IN) if (d0 > at && closeDist <= at && slowTo(i)) { hint(txt); clearTimeout(hintT); hintT = setTimeout(() => hint(''), 5000); }
  if (near) { for (const u of US) if (uVis[u.id]) { uVis[u.id].g.visible = false; uVis[u.id].lbl.style.display = 'none'; } for (const c of contacts) { const v = cVis[c.id]; if (v && v.g) { v.g.visible = v.disc.visible = v.ringL.visible = false; v.lbl.style.display = 'none'; } } } else for (const u of US) if (uVis[u.id]) uVis[u.id].g.visible = true;
  stepBar(now); safe(() => stepSigns(now)); meter(); if (near && now - hov > 90) { hov = now; renderer.domElement.style.cursor = mouse && pickAt(...mouse) ? 'pointer' : ''; } else if (!near && renderer.domElement.style.cursor) renderer.domElement.style.cursor = '';
  // clock
  { const w = when(); if ($('#d2').textContent !== w.hm || $('#d1').textContent !== w.day) { $('#d1').innerHTML = w.day.replace(/^\w+, /, '<i>$&</i>').replace(/, \d{4}$/, '<i>$&</i>'); $('#d2').textContent = w.hm; } } // Pearl Harbor time; a narrow bar leaves out the weekday and the year
  if (inClose < 1 && !(behind() && unseen++ % 20 > 3)) composer.render(); // close in there is no chart to draw, and under the title nobody sees it: the time goes to what is made ahead (now and then one, so that its pictures are on the card)
  safe(() => renderClose(!!grip)); /* a finger down: no knock */ sounds(dtR);
  requestAnimationFrame(frame);
}
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight); });

let inClose = 0, hintT = 0;
const safe = (f, or) => { try { return f(); } catch (e) { if (LOG.errs++ < 50) { console.error(e); glog('error', { msg: String(e.stack || e.message).slice(0, 500) }); } return or; } }; // a fault in the picture is logged; the war goes on
// coming in close slows the clock, once at each of these camera distances (10 m), and there it stays until a button is pressed: going out changes nothing
const COMING_IN = [[15000, M5, 'Slowed to five minutes a second as you come in'], [FADE[0], X10, 'Slowed to 10× for the close view. It stays until you change it']];
// the chart's own sea (above the close-up view)
function sea(dist, t) { const tgt = controls.target, snap = dist < 30 ? 20 : 400; oceanU.uTime.value = t; oceanU.uClose.value = 1 - THREE.MathUtils.smoothstep(dist, 6, 18); oceanU.uWave.value = 1 - THREE.MathUtils.smoothstep(dist, 60, 520); oceanU.uOrigin.value.set(Math.round(tgt.x / snap) * snap, Math.round(tgt.z / snap) * snap); oceanU.uDS.value = 18.52 / upn(fromW(tgt.x, tgt.z).lat); controls.minDistance = nearest() / kOf(fromW(tgt.x, tgt.z).lat); }
// close in, a small tag over each carrier (or over the leading ship of a force without one): at true size a ship is easily lost in all that water. Tap it to go there
const tags = {}, tagP = new THREE.Vector3();
function shipTags(seen, near) { for (const k in tags) tags[k].on = false; if (near) for (const F of seen) { const cv = F.ships.filter(s => s.isCV), us = F.side === 'us'; for (const s of cv.length ? cv : F.ships.slice(0, 1)) { if (!s.hist || s.gone || (s.sinkT != null && s.obj && !s.obj.visible)) continue; const id = F.key + s.name + s.j, ref = s.name + '/' + s.j + '/' + (s.src?.type || s.cv), p = shipAt(F, s);
      const t = tags[id] || (tags[id] = { el: makeLabel('ship ' + (F.side === 'us' ? 'ours' : 'theirs'), '', (ev, two) => go({ k: 'ship', id: F.key, ship: ref }, two || lookingAt()?.ship === ref ? 105 : null)), k: F.key }); t.on = true;
      const txt = (cv.length ? us ? s.name : 'Enemy carrier' : us ? F.o.short || F.o.name : 'Enemy ships') + (s.note ? ', ' + s.note : s.sinkT != null ? ', sinking' : s.burn > 0.3 ? ', on fire' : ''); write(t.el, `<div class="h"><i class="dot"></i>${txt}</div>`); t.el.classList.toggle('far', closeDist > 400); place(t.el, tagP.set(p.x, 4.5 / F.K, p.z), closeDist > 400 ? -36 : -30); } }
  for (const k in tags) if (!tags[k].on) { tags[k].el.remove(); delete tags[k]; } }
// frames a second, and a softer picture if this machine cannot keep up
let beats = 0, mt = 0, mn = 0, fl = 0, lightened = false; const fpsEl = $('#fps');
// for the log: how the picture ran at each distance, every half minute of play, and every standstill of a third of a second or more
const BANDS = [[50, 'deck'], [300, 'ship'], [1000, 'base'], [3600, 'fleet'], [4600, 'fade'], [60000, 'near chart'], [1e9, 'chart']], ran = {}; let ranT = performance.now(), gone = false, told = 0; document.addEventListener('visibilitychange', () => { gone = true; });
// how much is loaded: pictures and shapes on the graphics card, the script's own memory where the browser tells (MB), areas of land since the page opened, minutes it has been open. In the log, and in the diary that outlives a page the phone closes
const load = () => ({ tex: renderer.info.memory.textures, geo: renderer.info.memory.geometries, mb: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e6) : undefined, areas: visited(), min: Math.round(performance.now() / 6e4) }), here = () => ({ km: Math.round(closeDist) / 100, base: window.__terr?.() || null, lite: LITE, ...load() });
document.addEventListener('visibilitychange', () => { if (document.hidden) beat(null); }); renderer.domElement.addEventListener('webglcontextlost', () => { glog('lost', here()); flushLog(); });
function clocked(ms) { if (gone) { gone = false; ranT = performance.now(); return; } const b = BANDS.find(b => closeDist < b[0])[1], q = ran[b] ||= { s: 0, n: 0, slow: 0, worst: 0 }; q.s += ms; q.n++; if (ms > 25) q.slow += ms; q.worst = Math.max(q.worst, ms); if (ms > 333 && told++ < 10) glog('stall', { ms: Math.round(ms), at: b, km: Math.round(closeDist) / 100, speed: S.speedIdx, base: window.__terr?.() || null });
  if (performance.now() - ranT < 30000) return; ranT = performance.now(); told = 0; glog('frames', { px: renderer.domElement.width + 'x' + renderer.domElement.height, scale: +scaleDown.toFixed(2), lite: LITE, ...load(), at: Object.fromEntries(Object.entries(ran).map(([k, q]) => [k, { sec: Math.round(q.s / 1000), fps: Math.round(q.n / q.s * 1000), slow: Math.round(100 * q.slow / q.s), worst: Math.round(q.worst) }])) }); for (const k in ran) delete ran[k]; } // slow: the share of the time below 40 a second
let ml = performance.now(); function meter() { const n0 = performance.now(); clocked(n0 - ml); mt += (n0 - ml) / 1000; ml = n0; mn++; if (mt < 1) return; const f = mn / mt; mt = mn = 0; if (++beats % 5 === 0 && !document.hidden) beat({ ...here(), fps: Math.round(f) }); const c = closeInfo(); fpsEl.textContent = `${Math.round(f)} fps${inClose > 0 ? ` · ${(c.dist / 100).toFixed(1)} km` : c.state === 'loading' ? ' · preparing the close view' : c.state === 'failed' ? ' · close view failed' : ''}${scaleDown < 1 ? ` · ${Math.round(scaleDown * 100)}% detail` : ''}`; if (inClose > 0.9 && ++fl % 15 === 1) glog('fps', { fps: Math.round(f), km: +(c.dist / 100).toFixed(1), detail: +scaleDown.toFixed(2), lite: LITE, look: lookingAt()?.k, puffs: c.puffs });
  if (inClose > 0.9 && !Q.has('sharp') && !busy()) ease(f); else tries = []; }
// How sharp the close view is drawn. A big window has far more points than a small one (his browser's full screen 4.4 million), so it begins at what this computer managed last time (KEEP)
// and goes down a step when it runs below 45 a second for four seconds; below 27 further. A step that brings no speed is taken back and not tried again: then it is not the points that are slow. Up only before the first step down, where it runs at full speed: afterwards it would swing
const KEEP = 'tabletop-pacific-points', FULL = 3.6e6; let points = FULL, tries = [], went = null, vain = false, fell = false, size = 0; try { points = +localStorage.getItem(KEEP) || FULL; } catch (e) {}
const share = () => renderer.domElement.width * renderer.domElement.height; function fit() { if (LITE || Q.has('sharp') || share() === size) return; size = share(); went = null; vain = fell = false; setScale(Math.min(1, Math.max(.6, Math.sqrt(points / size)))); } fit();
const keep = () => { if (!LITE) try { points = share() * scaleDown ** 2; localStorage.setItem(KEEP, Math.round(points)); } catch (e) {} };
function ease(f) { fit(); if (LITE && f >= 27) return void (tries = []); tries.push(f); if (tries.length < 4) return; const m = tries.reduce((a, b) => a + b) / 4; tries = [];
  if (went) { const was = went; went = null; if (m < was.f * 1.06 && m >= 27) { vain = true; setScale(was.k); return; } keep(); }
  if (m >= 57 && !fell && !LITE && scaleDown < 1) { setScale(Math.min(1, scaleDown * 1.12)); return keep(); }
  if (m >= (vain || LITE ? 27 : 45)) return; if (scaleDown > (m < 27 ? .55 : .65)) { fell = true; went = { k: scaleDown, f: m }; setScale(scaleDown * (m < 27 ? .8 : .88)); }
  else if (!LITE && m < 18 && !lightened) { lightened = true; try { localStorage.setItem('tabletop-pacific-light', '1'); hint('This picture is heavy for this computer. It will load a lighter one next time'); setTimeout(() => hint(''), 7000); } catch (e) {} } }
// an attack on one of our forces or bases, or by one of our strikes, is beginning: slow the clock enough to see it, and offer to go there
function offerWatch(s, p) {
  const B = s.battle.base && E.BASE[s.target.slice(5)], G = B || [...US, ...JP].find(x => x.id === s.battle.key), ours = s.side === 'us'; if (!G || (!ours && !B && !US.includes(G))) return; slowTo(X10); if (B) soon(B.id, true);
  const home = ours ? US.find(u => u.id === s.home) : B ? { id: B.id } : G, n = Math.round((p.els.reduce((a, e) => a + e.n, 0) + p.esc) / 5) * 5, two = s.battle.passes.indexOf(p) > 0;
  battle(s.id, { id: (ours ? 'b:' : 'a:') + (home?.id || s.fromBase || s.id), k: home?.cmdr || 'staff', text: B ? (ours ? `${two ? 'second group' : 'strike'} going in over ${B.short}${n && !two ? `, ${n} planes` : ''}` : two ? `second group coming in at ${B.short}` : `${B.short} under attack${n ? ` by ${n} planes` : ''}`) : ours ? (two ? 'second group going in' : `strike going in${n ? `, ${n} planes` : ''}`) : two ? 'second group coming in' : `under attack${n ? ` by ${n} planes` : ''}`,
    watch: () => { if (B) goBase(B.id); else if (ours) ride(s.id, true); else if (!attack(G.id)) goForce(G.id); }, seen: () => { const l = lookingAt(); return !!l && inClose > 0.5 && (l.id === s.id || l.id === G.id); } });
}
export { offerWatch, frame };
