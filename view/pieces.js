// Point Luck: the pieces on the chart. Task-force blocks and counters, base pins and labels, sighting discs, strike
// icons, route lines and rings, and the aircraft models (air.js) they share with the close-up view.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import '../ui/boot.js';
import { createAir, mainType } from '../air.js';
import { T, US, BASE, BASES, PLACES, CMDRS, strikes, when, friendly, returnBase, orderPhrase, pathFor, fightLine, ashore, dateTxt, transitKn } from '../sim/engine.js';
import { shield, forces, bulk, nick, sym, hull, LEVEL } from '../ui/forces.js';
import { W as DW } from '../sim/decide.js';
import { men } from '../sim/ground.js';
import { gdist, gbear, gdest } from '../sim/geo.js';
import { LITE, $, S, vrnd } from '../ui/state.js';
import { scene, camera, controls, toW } from './chart.js';

// visual pieces live here, keyed by the id of the thing they show
const bVis = {}, uVis = {}, cVis = {}, sVis = {}, dbgVis = {}; // bases, US task forces, contacts, strikes, truth pins
const hasVis = c => !!(cVis[c.id] && cVis[c.id].g); // a contact whose counter is on the chart

async function stencilTex(txt, fg, bg) {
  try { await Promise.race([document.fonts.load('700 64px "Stardos Stencil"'), new Promise(r => setTimeout(r, 1500))]); } catch (e) {}
  const c = document.createElement('canvas'); c.width = 256; c.height = 128; const x = c.getContext('2d');
  x.fillStyle = bg; x.fillRect(0, 0, 256, 128); x.fillStyle = fg; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.font = '700 78px "Stardos Stencil", Impact, sans-serif'; x.fillText(txt, 128, 70);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
const blockGeo = new RoundedBoxGeometry(2, 0.7, 1, 3, 0.16);
const topGeo = new THREE.PlaneGeometry(1.8, 0.9).rotateX(-Math.PI / 2);
const qGeo = new RoundedBoxGeometry(1, 0.7, 1, 3, 0.14);
async function makeBlock(txt, color, wide = true) {
  const g = new THREE.Group();
  const m = new THREE.Mesh(wide ? blockGeo : qGeo, new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.05 }));
  m.castShadow = true; m.position.y = 0.35; g.add(m);
  const top = new THREE.Mesh(wide ? topGeo : new THREE.PlaneGeometry(0.9, 0.9).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: await stencilTex(txt, '#f3ead8', '#' + new THREE.Color(color).getHexString()), roughness: 0.6 }));
  top.position.y = 0.705; g.add(top);
  scene.add(g); return g;
}
// a task force's piece: the plot-room block, its main ship painted on top in silhouette, an admiral's pennant with the number aft
function silhouetteTex(kind, bg) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256; const x = c.getContext('2d');
  x.fillStyle = bg; x.fillRect(0, 0, 512, 256);
  // worn paint: a few faint streaks so the block reads as painted wood
  for (let i = 0; i < 40; i++) { x.fillStyle = `rgba(255,255,255,${0.015 + Math.random() * 0.03})`; x.fillRect(0, Math.random() * 256, 512, 1 + Math.random() * 2); }
  const cream = '#efe5cf'; x.fillStyle = cream; x.strokeStyle = cream; x.lineJoin = 'round';
  const hull = (L, B, cx = 256, cy = 128) => { x.beginPath(); x.moveTo(cx - L / 2, cy - B * 0.42); x.lineTo(cx + L * 0.28, cy - B / 2); x.quadraticCurveTo(cx + L * 0.47, cy - B * 0.35, cx + L / 2, cy); x.quadraticCurveTo(cx + L * 0.47, cy + B * 0.35, cx + L * 0.28, cy + B / 2); x.lineTo(cx - L / 2, cy + B * 0.42); x.quadraticCurveTo(cx - L / 2 - 8, cy, cx - L / 2, cy - B * 0.42); x.fill(); };
  if (kind === 'CV') {
    hull(420, 70); x.fillRect(46, 74, 380, 108);          // flight deck overhangs the hull
    x.fillStyle = bg; x.fillRect(250, 66, 70, 14);       // island to starboard, cut as a notch
    x.globalAlpha = 0.5; for (let i = 0; i < 9; i++) x.fillRect(70 + i * 40, 126, 22, 4); x.globalAlpha = 1;   // centreline marks
  } else {
    const big = kind === 'BB'; hull(big ? 400 : 360, big ? 92 : 64);
    x.fillStyle = bg; const tur = big ? [[150, 30], [205, 30], [330, 30], [385, 30]] : [[170, 22], [215, 22], [345, 22]];
    for (const [tx, r] of tur) { x.beginPath(); x.arc(tx + (big ? 0 : 0), 128, r, 0, Math.PI * 2); x.fill(); }
    x.fillRect(250, 116, 60, 24);                         // superstructure
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
async function pennantTex(txt) {
  try { await Promise.race([document.fonts.load('700 64px "Stardos Stencil"'), new Promise(r => setTimeout(r, 1500))]); } catch (e) {}
  const c = document.createElement('canvas'); c.width = 256; c.height = 160; const x = c.getContext('2d');
  x.fillStyle = '#1f3c72'; x.beginPath(); x.moveTo(0, 0); x.lineTo(256, 0); x.lineTo(256, 160); x.lineTo(0, 160); x.fill();
  x.fillStyle = '#f3efe4'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = '700 110px "Stardos Stencil", Impact, sans-serif'; x.fillText(txt, 128, 88);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
const mainKind = u => (u.shipsArr || []).some(s => /^CV/.test(s.type) && !s.sunk) ? 'CV' : (u.shipsArr || []).some(s => s.type === 'BB' && !s.sunk) ? 'BB' : 'CA';
const mastGeo = new THREE.CylinderGeometry(0.025, 0.03, 1.25, 8), flagGeo = new THREE.PlaneGeometry(0.62, 0.39, 6, 1);
{ const p = flagGeo.attributes.position; for (let i = 0; i < p.count; i++) { const fx = p.getX(i) + 0.31; p.setZ(i, Math.sin(fx * 7) * 0.04 * fx); } flagGeo.computeVertexNormals(); }   // a little wave in the cloth
async function makeTFBlock(u, color = 0x2c4f78) {
  const g = new THREE.Group();
  const m = new THREE.Mesh(blockGeo, new THREE.MeshStandardMaterial({ color, roughness: 0.7, metalness: 0.02 })); m.castShadow = true; m.position.y = 0.35; g.add(m);
  const kind = mainKind(u), top = new THREE.Mesh(topGeo, new THREE.MeshStandardMaterial({ map: silhouetteTex(kind, '#' + new THREE.Color(color).getHexString()), roughness: 0.75 }));
  top.position.y = 0.705; g.add(top);
  const mast = new THREE.Mesh(mastGeo, new THREE.MeshStandardMaterial({ color: 0xb08d4a, metalness: 0.7, roughness: 0.35 })); mast.position.set(-0.82, 0.7 + 0.62, 0); mast.castShadow = true; g.add(mast);
  const flag = new THREE.Mesh(flagGeo, new THREE.MeshStandardMaterial({ map: await pennantTex(u.short.replace('TF ', '')), roughness: 0.8, side: THREE.DoubleSide }));
  flag.scale.setScalar(1.35); flag.rotation.x = -1.0; flag.position.set(-0.82 - 0.31 * 1.35, 0.7 + 1.1, 0.12); flag.castShadow = true; g.add(flag); // streams aft, leaning so it reads from above
  g.userData.kind = kind; scene.add(g); return g;
}
function pinMesh(color) {
  const g = new THREE.Group();
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.32, 20, 14), new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.6 }));
  head.position.y = 0.55; head.castShadow = true; g.add(head);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.55, 8), new THREE.MeshStandardMaterial({ color: 0x888888, metalness: 0.8, roughness: 0.3 }));
  stem.position.y = 0.27; g.add(stem); scene.add(g); return g;
}
function flagMesh(color) {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.6, 8), new THREE.MeshStandardMaterial({ color: 0x3a2a12, roughness: 0.6 }));
  pole.position.y = 0.8; pole.castShadow = true; g.add(pole);
  const sh = new THREE.Shape(); sh.moveTo(0, 0); sh.lineTo(0.9, -0.25); sh.lineTo(0, -0.5);
  const fl = new THREE.Mesh(new THREE.ShapeGeometry(sh), new THREE.MeshStandardMaterial({ color, side: THREE.DoubleSide, roughness: 0.6 }));
  fl.position.set(0.04, 1.6, 0); fl.castShadow = true; g.add(fl);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.34, 0.12, 20), new THREE.MeshStandardMaterial({ color: 0x6e4a24, roughness: 0.6 }));
  base.position.y = 0.06; g.add(base); scene.add(g); return g;
}
function reticle(color) {
  const g = new THREE.Group(); const flat = geo => geo.rotateX(-Math.PI / 2);
  const mat = (c, o) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthTest: false, depthWrite: false });
  const dark = mat(0x140f0a, 0.6), light = mat(color, 1);
  const parts = [[flat(new THREE.RingGeometry(0.78, 1.32, 48)), dark], [flat(new THREE.RingGeometry(0.88, 1.2, 48)), light], [flat(new THREE.CircleGeometry(0.26, 24)), dark], [flat(new THREE.CircleGeometry(0.18, 24)), light]];
  for (const a of [0, 1, 2, 3]) { const t = flat(new THREE.PlaneGeometry(0.5, 0.14)); t.translate(1.55, 0, 0); t.rotateY(a * Math.PI / 2); const t2 = flat(new THREE.PlaneGeometry(0.62, 0.26)); t2.translate(1.55, 0, 0); t2.rotateY(a * Math.PI / 2); parts.push([t2, dark], [t, light]); }
  parts.forEach(([geo, m], i) => { const mesh = new THREE.Mesh(geo, m); mesh.position.y = 0.2; mesh.renderOrder = 7 + (m === light ? 1 : 0); g.add(mesh); });
  scene.add(g); return g;
}
function lineObj(color, dashed = true, opacity = 0.9) {
  const geo = new THREE.BufferGeometry();
  const mat = dashed ? new THREE.LineDashedMaterial({ color, dashSize: 6, gapSize: 4, transparent: true, opacity, depthTest: false }) : new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthTest: false });
  const l = new THREE.Line(geo, mat); l.renderOrder = 5; l.frustumCulled = false; scene.add(l); return l;
}
function setLine(l, pts, scale) {
  l.geometry.setFromPoints(pts); if (l.material.isLineDashedMaterial) { l.material.dashSize = 1.1 * scale; l.material.gapSize = 0.8 * scale; l.computeLineDistances(); }
}
function ringPts(c, nm, n = 96) { const pts = []; for (let i = 0; i <= n; i++) pts.push(toW(...Object.values(gdest(c, i * 360 / n, nm)), 0.15)); return pts; }
// the planned route (u.route, chosen in sim/decide.js) through its waypoints to the target; a straight line when there is none
// the track a task force will really steam: its route's waypoints (u.route, chosen in sim/decide.js) to the target, each leg on
// the water path the ships follow (nav A*, as navMove), so the line goes round islands instead of over them. Kept per unit and
// redrawn when the target or the waypoints change, or the force has moved 20 nm since
const _track = {};
function routePts(u, tgt) {
  if (!tgt) return [];
  const r = u.route, wps = r && r.wps?.length && gdist(r.goal, tgt) <= 60 ? r.wps : [];
  const key = `${tgt.lat.toFixed(2)},${tgt.lon.toFixed(2)}|${wps.map(w => w.lat.toFixed(2) + ',' + w.lon.toFixed(2)).join(';')}`, c = _track[u.id];
  if (!c || c.key !== key || gdist(c.from, u) > 20) {
    const legs = []; let a = { lat: u.lat, lon: u.lon };
    for (const w of [...wps, tgt]) { for (const q of pathFor(true, a, w)) { legs.push([a, q]); a = q; } }
    _track[u.id] = { key, from: { lat: u.lat, lon: u.lon }, legs };
  }
  const L = _track[u.id].legs, pts = [];
  L.forEach(([a, b], i) => { const seg = pathPts(i ? a : u, b); pts.push(...(i ? seg.slice(1) : seg)); }); // the first leg starts where the force is now
  return pts;
}
function pathPts(a, b) { const d = gdist(a, b), n = Math.max(2, Math.ceil(d / 40)), brg = gbear(a, b), pts = []; for (let i = 0; i <= n; i++) { const p = gdest(a, brg, d * i / n); pts.push(toW(p.lat, p.lon, 0.15)); } return pts; }


// screen keeps close company; support keeps a station of the commander's own choosing (u.support, decided in sim/decide.js)
const isEscort = p => p === 'screen' || p === 'support';
function supportPoint(u) { const t = US.find(x => x.id === u.order.screenOf); if (!t || u.order.posture !== 'support' || !u.support) return t; return gdest(t, ((u.support.axis ?? t.hdg) + u.support.rel + 360) % 360, u.support.d); }
const labelsEl = $('#labels');
// the label under the finger: from the press to a moment after the release it neither moves nor changes, or the browser drops the click (a click needs the
// same element at both ends, and a counter's contents are rewritten several times a second)
let pressed = null, letGo = 0; const held = l => l === pressed;
labelsEl.addEventListener('pointerdown', e => { clearTimeout(letGo); pressed = e.target.closest('.lbl'); }, true);
for (const ev of ['pointerup', 'pointercancel', 'blur']) addEventListener(ev, () => { clearTimeout(letGo); letGo = setTimeout(() => { pressed = null; }, 120); }, true);
/* two clicks near one place on a force's counter: come down on her. One rule, asked before anything else, since the first click opens her card and the second may land on that, on one of its keys or, on a phone, on the chart */
let first = null;
/** was that the second of two? Then away we go (the chart asks too: it hears a finger, not a click, view/frame.js) */
export function second(e) { const n = e.timeStamp /* when he clicked, not when a slow frame let us know */, f = first; first = null; if (!f || n - f.t > 450 || Math.hypot(e.clientX - f.x, e.clientY - f.y) > 30) return false; uVis[f.id]?.lbl.classList.remove('open'); S.goClose?.(f.id); return true; }
addEventListener('click', e => { if (second(e)) { e.stopPropagation(); e.preventDefault(); return; }
  const l = e.target.closest?.('.lbl.us'), u = l && !e.target.closest('.more') && US.find(u => uVis[u.id]?.lbl === l); if (u) first = { id: u.id, x: e.clientX, y: e.clientY, t: e.timeStamp }; }, true);
/** write a label's contents: only when they changed, and never under the finger */
function write(l, html) { if (l.html === html || held(l)) return; l.innerHTML = l.html = html; }
function makeLabel(cls, html, onTap) { const d = document.createElement('div'); d.className = 'lbl ' + cls; d.innerHTML = html; labelsEl.appendChild(d); let at = -1e9; if (!onTap) d.style.pointerEvents = 'none'; /* only to be read: a click goes to what is under it */ else d.addEventListener('click', e => { e.stopPropagation(); const n = performance.now(), two = e.detail > 1 || n - at < 420; at = two ? -1e9 : n; onTap(e, two); }); return d; } // two: the second tap of a double, on a phone too

// places
const OWNC = { us: 0xd9b46a, allied: 0xc7b48a, jp: 0xb8352a, neutral: 0x8b877c };
const placeObjs = [];
for (const b of BASES) {
  const pin = pinMesh(OWNC[b.owner]); pin.position.copy(toW(b.lat, b.lon));
  const big = b.airfield >= 3 || b.port >= 3;
  const lbl = makeLabel('place' + (big ? '' : ' minor'), `<div class="h"><i class="dot"></i>${b.short}</div>`, (e, two) => { if (!two) baseTap(S.shields ? nearest(e, b) : b); });
  const o = { n: b.short, p: PLACES[b.short], b, pin, lbl, big }; bVis[b.id] = o; placeObjs.push(o); paintBase(b);
}
function paintBase(b) { const o = bVis[b.id]; o.pin.children[0].material.color.setHex(OWNC[b.owner]); o.lbl.classList.toggle('jp', b.owner === 'jp'); }
/* what is happening ashore, on the base's own label: a ring round its pin (a fight: our share against theirs, with a plane in the
   middle in the colour of whoever has the sky; a landing with a date: dashed, the date after the name) */
const PLANE = '<svg viewBox="0 0 20 20"><path d="M10 1.5q1.5 1 1.5 4v1.8l7 3.2v2.2l-7-1.2-.4 4.2 2.4 1.5v1.4L10 17.8l-3.5.8v-1.4l2.4-1.5-.4-4.2-7 1.2v-2.2l7-3.2V5.5q0-3 1.5-4z"/></svg>';
const ring = a => a.fight ? `<i class="ash fight" style="--us:${Math.round(100 * a.us / Math.max(0.01, a.us + a.jp))}%">${a.sky ? `<b class="${a.sky}">${PLANE}</b>` : '<b></b>'}</i>` : `<i class="ash ${a.by}"></i>`;
const fit = u => u.carriers.some(k => k.dmg < 1);
const daysTo = (u, b) => Math.max(1, Math.round((gdist(u, b) - 150) / Math.max(20, transitKn(u, { posture: 'strike', defend: true, obj: b })) / 24)); // as he will answer (etaText in ui/chat.js): on station 150 miles off, at the speed of a force going to a fight
// a force is bound for a beach when its orders are for it, when it waits in port for the day, when it goes with one that is,
// or when it is already after the enemy within reach of the place (its order then names their carriers, not the beach)
const REACH = 250, boundFor = (u, b, deep) => u.due?.target === b.id || (isEscort(u.order.posture) ? !deep && US.some(x => x.id === u.order.screenOf && boundFor(x, b, true)) : u.order.posture !== 'return' && !!u.order.obj && (gdist(u.order.obj, b) < 60 || u.order.posture === 'strike' && !u.inPort && gdist(u, b) < REACH));
/** the two nearest forces with a flight deck that could still be of use: there in time by the staff's own measure, with the fuel for it */
const couldGo = (b, a) => US.filter(u => fit(u) && !boundFor(u, b) && T + daysTo(u, b) * 1440 < (a.fight ? T : a.t) + DW.plan.relief * 1440 && u.fuel - gdist(u, b) * 0.00011 * 1.15 > 0.3).sort((x, y) => gdist(x, b) - gdist(y, b)).slice(0, 2);
/* the part of a base's card (ui/bases.js) that tells of a fight: a bar of our men against theirs, the forces bound for it as chips, and a button for each force that could still go */
const ICON = { air: PLANE.replace(/<\/?svg[^>]*>/g, '') };
const menOf = pts => men(pts).replace(' men', ''), dayOf = t => dateTxt(t).replace(/^(\w{3})\w+/, '$1').replace(/, \d+$/, '');
function ashoreMore(b, a) {
  const L = [];
  if (a.fight) { const how = { 'gaining the upper hand': ['up', '&#9650; gaining'], 'losing ground': ['dn', '&#9660; losing'] }[a.stands] || ['', 'even'];
    L.push(`<div class="ft"><em>${menOf(a.us)}</em><i><b style="width:${Math.round(100 * a.us / Math.max(0.01, a.us + a.jp))}%"></b></i><em>${menOf(a.jp)}</em></div>`,
      `<div class="fs">Day ${Math.floor(a.days) + 1} &middot; <b class="${how[0]}">${how[1]}</b>${a.sky ? ` &middot; <svg class="${a.sky}" viewBox="0 0 20 20">${ICON.air}</svg>${a.sky === 'us' ? 'our sky' : 'their sky'}` : ''}</div>`); }
  else L.push(`<div class="fs">${a.by === 'us' ? 'Marines land' : 'Landing expected'} <b>${dayOf(a.t)}</b></div>`);
  const going = US.filter(u => boundFor(u, b)); if (going.length) L.push(`<div class="tfs">${going.map(u => `<span>${u.short} ${u.due?.target === b.id ? 'in time' : gdist(u, b) < REACH ? '&#10003;' : '&rarr;'}</span>`).join('')}</div>`);
  if (bVis[b.id].err) L.push(`<div class="fs">${bVis[b.id].err}</div>`);
  return L.join('') + couldGo(b, a).map(u => { const d = daysTo(u, b); return `<button data-u="${u.id}">Send ${u.short} &middot; ${d} day${d > 1 ? 's' : ''}</button>`; }).join('');
}
/** a base's label: its name; with the bases shown (S.shields, ui/bases.js) our own are shields, coloured by how strong they are, bigger the more is there; out of Japan's reach they are plain dots, and Japan's are red ones. .open: its card is up */
function drawBase(b) {
  const o = bVis[b.id], a = o.ash, small = a && !a.fight ? `<small>&middot; ${dayOf(a.t)}</small>` : '', own = S.shields && friendly(b) && forces(b), f = own?.level != null && own, dot = !!(S.shields && (b.owner === 'jp' || own && !f)); /* never undefined: toggle() then flips the class at every call, and the ring of a fight flashed until the Bases key had been pressed once */
  o.lbl.classList.toggle('sh', !!f); o.lbl.classList.toggle('jd', dot); o.lbl.classList.toggle('own', dot && b.owner !== 'jp'); o.pin.visible = !f && !dot; if (f) o.lbl.style.setProperty('--big', o.bulk = +bulk(f).toFixed(2));
  const html = f ? `<div class="h" aria-label="${nick(b)}: ${LEVEL[f.level] || ''}">${a ? ring(a) : ''}${shield(f.level)}<span class="nm">${nick(b)}${small}</span></div>`
    : dot ? `<div class="h">${a ? ring(a) : ''}<i class="rd"></i><span class="nm">${nick(b)}${small}</span></div>` : `<div class="h">${a ? ring(a) : ''}<i class="dot"></i>${b.short}${small}</div>`;
  if (html !== o.html && !held(o.lbl)) o.lbl.innerHTML = o.html = html; // only when something changed, and never under the finger
}
/** all of them anew: the bases are shown or put away */
const drawBases = () => { for (const o of placeObjs) drawBase(o.b); };
/** the base whose sign is nearest the finger: from far off they lie close together */
function nearest(e, b) { const d = o => { const r = o.lbl.getBoundingClientRect(); return Math.hypot(e.clientX - r.x - r.width / 2, e.clientY - r.y - r.height / 2); }, L = placeObjs.filter(o => o.lbl.style.display !== 'none' && /\b(sh|jd)\b/.test(o.lbl.className) && d(o) < 26).sort((x, y) => d(x) - d(y)); return e.target.closest('.nm') ? b : L[0]?.b || b; }
/** every few frames: the bases with something happening ashore, and those where it has just ended */
function paintAshore() {
  const now = Object.fromEntries(ashore().map(a => [a.base, a]));
  for (const o of placeObjs) if ((now[o.b.id] || o.ash) && !held(o.lbl)) { o.ash = now[o.b.id]; drawBase(o.b); }
  const F = placeObjs.filter(o => o.ash?.fight); for (const o of placeObjs) o.hush = !o.ash && F.some(f => gdist(f.b, o.b) < 40); // from far off a neighbour's name would lie across the ring (Tulagi, Guadalcanal)
}
function sendTo(b, id) { const u = US.find(x => x.id === id), r = u && S.sendTo?.(u, b); bVis[b.id].err = r && !r.ok ? `${u.short} cannot go: ${r.error}` : ''; drawBase(b); }
function baseTap(b) {
  const o = bVis[b.id]; const open = !o.lbl.classList.contains('open');
  for (const l of labelsEl.querySelectorAll('.lbl.open')) l.classList.remove('open');
  if (!open) return;
  o.err = ''; o.lbl.classList.add('open'); S.onBase?.(b); S.soon?.(b.id);
}
// US units
async function addUSVisual(u) {
  const g = await makeTFBlock(u); for (const ch of g.children) ch.visible = false; // the counter on the chart is the label
  uVis[u.id] = { g, lbl: makeLabel('us', '', e => { if (!e.target.closest('.more')) selectUnit(u.id, true); }),
    path: lineObj(0x9cc3e6, true, 0.85), ring: lineObj(0xcfe2f2, true, 0.7), flag: reticle(0xf3e3b5), objLbl: makeLabel('place', '') };
}
for (const u of US) await addUSVisual(u);
const draftRing = lineObj(0xe8c77a, true, 0.95), draftPath = lineObj(0xe8c77a, true, 0.8), draftFlag = reticle(0xf0a73c);
const rangeRing = lineObj(0xe8c77a, false, 0.35);
const fullRing = lineObj(0xe8c77a, true, 0.18); // faint, dashed: the range of a full strike (escort and torpedo planes too)
// truth markers for debugging


const contactGeo = new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2);
async function addContactVisual(c) {
  const v = cVis[c.id] = {};
  v.disc = new THREE.Mesh(contactGeo, new THREE.MeshBasicMaterial({ color: 0xc0392b, transparent: true, opacity: 0.18, depthWrite: false }));
  v.disc.renderOrder = 3; scene.add(v.disc);
  v.ringL = lineObj(0xe07a6e, true, 0.75);
  v.g = await makeBlock('?', 0x9e2b21, false); for (const ch of v.g.children) ch.visible = false;
  v.lbl = makeLabel('c', '', e => { if (!e.target.closest('.more') && v.lbl.classList.toggle('open')) S.layCard?.(v.lbl); });
}
function removeContactVisual(c) { const v = cVis[c.id]; if (!v) return; for (const k of ['g', 'disc', 'ringL']) if (v[k]) v[k].removeFromParent(); if (v.lbl) v.lbl.remove(); delete cVis[c.id]; }
const _attackPos = new THREE.Vector3();
const strikeGeo = new THREE.ConeGeometry(0.35, 1.2, 3).rotateX(Math.PI / 2);
const air = createAir({ THREE, scene, rnd: vrnd, caps: LITE || innerWidth < 760 ? { transit: 32, attack: 40 } : { transit: 48, attack: 60 } }); // planes drawn per strike: a big strike looks big (scaled down past these)
const _pm = new THREE.Object3D();
function addStrikeVisual(s) {
  const v = sVis[s.id] = { g: new THREE.Group(), pg: null };
  const inner = new THREE.Group(); inner.rotation.y = -Math.PI / 2; inner.position.y = 2.2; v.g.add(inner);
  // the chart icon: a vee of three of the strike's main type, sized alike whatever the airframe
  const type = mainType(s.planes, s.side), k = 2.2 * Math.min(1, 1.3 / air.spanOf(type)), vee = air.instanced(type, 3);
  [[0.3, 0], [-1.1, -1.4], [-1.1, 1.4]].forEach(([x, z], i) => { _pm.position.set(x + (i ? Math.sin(i * 5.3) * 0.12 : 0), i ? Math.sin(i * 3.1) * 0.12 : 0, z + (i ? Math.cos(i * 2.2) * 0.1 : 0)); _pm.rotation.set(Math.sin(i * 7.7 + 1) * 0.07, Math.sin(i * 4.9) * 0.04, 0); _pm.scale.setScalar(k); _pm.updateMatrix(); vee.setMatrixAt(i, _pm.matrix); });
  inner.add(vee); v.type = type;
  scene.add(v.g);
  v.lbl = makeLabel('strike', `<div class="h ${s.side === 'us' ? '' : 'jp'}"><i class="dot"></i>${s.name}</div>`, (ev, two) => S.ride(s.id, two));
}
function removeStrikeVisual(s) { const v = sVis[s.id]; if (!v) return; if (v.pg) { air.dropFormation(s.id); v.pg = null; } v.g.removeFromParent(); v.lbl.remove(); delete sVis[s.id]; }

/* ---------------- selection & counters ---------------- */
function selectUnit(id, toggle) {
  const u = US.find(x => x.id === id);
  if (toggle) { const l = uVis[u.id].lbl; for (const o of labelsEl.querySelectorAll('.lbl.open')) if (o !== l) o.classList.remove('open'); if (l.classList.toggle('open')) { S.layCard?.(l); if (u.inPort) S.soon?.(u.inPort); } /* in its place from the first moment */ } S.selected = id; // one detail card open at a time
  for (const x of US) uVis[x.id]?.lbl.classList.toggle('sel', x.id === id); S.onSelect?.(id);
}
// the enemy's searches as a status note (a message only the first time in a sortie)
const shadowNote = u => u.shadow && !u.inPort && T - u.shadow.t < 12 * 60 ? `${u.shadow.by === 'boat' ? 'Shadowed by a Japanese flying boat' : 'Found by a Japanese scout plane'} at ${when(u.shadow.t, false)}` : '';
// the ship list with each carrier's state: a carrier whose deck is out says so
const shipsTxt = u => (u.carriers || []).reduce((t, k) => k.dmg === 1 ? t.replace(k.n, `${k.n} (damaged, no flying)`) : t, u.ships);
/** a counter: her name, what she is, and one number: planes ready to fly, or ships where there are none. From far off, and in port, it is small: her name and her side view (.mini, .port) */
function counterHTML(u) {
  const n = (u.carriers || []).reduce((n, k) => n + (k.dmg ? 0 : k.ac || 0), 0), ships = (u.shipsArr || []).filter(x => !x.sunk).reduce((n, x) => n + (x.count || 1), 0);
  return `<div class="ctr"><div class="t"><span class="tf">TF&nbsp;</span>${u.short.replace('TF ', '')}</div>${hull(mainKind(u))}<div class="n">${(u.carriers || []).length ? `${sym('patrol')}${n}` : `${ships} ships`}</div></div>`;
}
/* the card of a task force: who commands and how fast, the planes of each carrier, the other ships, the order in two or three words with the time to get there, and the fuel. Words and numbers, no bars */
const KIND = { BB: 'battleship', CA: 'cruiser', CL: 'cruiser', CLAA: 'cruiser', DD: 'destroyer', AO: 'oiler', AP: 'transport', AK: 'cargo ship', AV: 'tender', CVE: 'escort carrier' };
const VERB = { patrol: 'Patrol', strike: 'Strike', raid: 'Raid', return: 'To port', screen: 'With', support: 'Supporting', hold: 'Hold' };
function orderShort(u) {
  const o = u.order, tf = US.find(x => x.id === o.screenOf); if (u.raid?.stage === 'withdraw') return `<b>Pulling out</b> ${returnBase(u).short}`;
  if (u.inPort) return `<b>In port</b> ${BASE[u.inPort]?.short || ''}${u.due ? ` &middot; sails for ${BASE[u.due.target]?.short || ''}` : ''}`;
  const d = o.obj && !tf ? gdist(u, o.obj) : 0, h = d > 60 ? d / Math.max(10, u.speed || u.cruise || 15) : 0;
  return `<b>${o.posture === 'strike' && o.defend ? 'Defend' : VERB[o.posture] || o.posture}</b> ${tf ? tf.short : o.objName || ''}${h ? ` &middot; ${h < 36 ? Math.round(h) + ' h' : Math.round(h / 24) + ' days'}` : ''}`;
}
function unitLabel(u) {
  const c = CMDRS[u.cmdr], sh = shadowNote(u), sea = (u.shipsArr || []).filter(x => !x.sunk && x.type !== 'CV' && x.type !== 'CVL');
  const cv = u.carriers.map(k => { const out = k.dmg >= 2 ? 'sunk' : k.dmg ? 'damaged' : ''; return `<div class="r cv ${out}"><span>${k.n}</span><b>${out || `${k.ac ?? (k.f || 0) + (k.d || 0) + (k.t || 0)} planes`}</b></div>`; }).join('');
  const esc = Object.entries(sea.reduce((m, x) => { const w = KIND[x.type] || 'ship'; m[w] = (m[w] || 0) + (x.count || 1); return m; }, {})).map(([t, n]) => `<span>${n} ${t}${n > 1 ? 's' : ''}</span>`).join(' &middot; '), fuel = Math.round(100 * u.fuel);
  return `${counterHTML(u)}<div class="more card"><div class="who">${c.name}<span>${u.inPort ? 'in port' : Math.round(u.speed) + ' kn'}</span></div>${cv}${esc ? `<div class="fs">${esc}</div>` : ''}<div class="ord">${orderShort(u)}</div>` +
    `<div class="r${u.fuel < 0.35 ? ' low' : ''}"><span>Fuel</span><b>${fuel}%</b></div>${sh ? `<div class="low">${sh.replace('Shadowed by a Japanese flying boat', 'Shadowed').replace('Found by a Japanese scout plane', 'Found by a scout')}</div>` : ''}<div class="act"><a class="go" data-w="${u.cmdr}" role="button" title="Send to a point on the chart" aria-label="Send to a point on the chart"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-6-5.6-6-11a6 6 0 0 1 12 0c0 5.4-6 11-6 11z"/><circle cx="12" cy="10" r="2.2"/></svg></a><a data-k="${u.cmdr}">Message</a></div></div>`;
}
export { bVis, uVis, cVis, sVis, dbgVis, hasVis, makeBlock, pinMesh, lineObj, setLine, ringPts, routePts, pathPts, isEscort, supportPoint, labelsEl, makeLabel, held, write, placeObjs, paintBase, paintAshore, drawBase, drawBases, nearest, ashoreMore, sendTo, addUSVisual,
  draftRing, draftPath, draftFlag, rangeRing, fullRing, addContactVisual, removeContactVisual, _attackPos, air, _pm, addStrikeVisual, removeStrikeVisual,
  selectUnit, shadowNote, shipsTxt, counterHTML, unitLabel, mainKind };
