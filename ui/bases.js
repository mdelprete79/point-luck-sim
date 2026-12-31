// Point Luck: the Admiral's bases and what he sends to them. The Bases key in the clock bar turns every base of ours into a shield (green, yellow or orange, bigger the more is there; Japan's are plain
// red dots). A tap on a base opens its card: what is there, minus and plus on what he can send, one building line; and with it, from the foot of the screen, the reserve: a tray of counters that is up
// only while such a card is. Of an enemy base only what we believe is shown, on a small slip. Words, numbers and drawings come from ui/forces.js, the labels from view/pieces.js, everything that moves from
// ui/forces-fx.js. A card is up as long as its label carries .open, so whatever closes the open label of a force (ui/open.js) closes it too.
import * as THREE from 'three';
import { BASES, T, friendly, supplyAt, searchOf, canForce } from '../sim/engine.js';
import { $, S, Q } from './state.js';
import { glog } from './log.js';
import { fx } from './forces-fx.js';
import { KINDS, HIS, NAME, nick, num, up, shield, sym, forces, guess, seenTxt, wants, shutTo, fits, reserve, some, stepOf, send, recall, onTheWay, etaOf, damage, days, builds, buildList, buildLine, startBuild, undoes } from './forces.js';
import { stopBuild, sites, siteHTML, crewPips, pie } from '../view/plots.js';
import { showSearch } from '../view/search.js';
import { renderer, camera, controls, fromW, flyTo } from '../view/chart.js';
import { bVis, placeObjs, labelsEl, drawBases, drawBase, nearest, ashoreMore, sendTo } from '../view/pieces.js';

const card = $('#base'), tray = $('#reserve'), btn = $('#bases'), tip = $('#btip'), SHEET = () => innerWidth < 560, near = () => document.body.classList.contains('near');
const radioOpen = () => !$('#panel').matches('.closed'), say = (el, h) => { if (el.html === h || pressed && el.contains(pressed)) return false; const k = el.contains(document.activeElement) && document.activeElement.dataset.f; el.innerHTML = el.html = h; if (k) el.querySelector(`[data-f="${k}"]`)?.focus(); return true; };
let pressed = null; addEventListener('pointerdown', e => { pressed = e.target.closest?.('#base button'); }, true); for (const n of ['pointerup', 'pointercancel', 'blur']) addEventListener(n, () => setTimeout(() => { pressed = null; }, 60), true); // a button is never replaced under the finger

/* ---------------- the shields: on or off, remembered ---------------- */
let want = false; try { want = localStorage.getItem('tp-bases') === '1'; } catch (e) {}
function see() { const on = want && !near(); btn.setAttribute('aria-pressed', on); if (on === !!S.shields) return; S.shields = on; document.body.classList.toggle('bases', on); drawBases(); names(); if (!on) tip.hidden = true; }
/** the three building crews, on the key that shows the bases, while it is on: whole ones are free */
function crewKey() { const h = `Bases${S.shields ? crewPips() : ''}`; if (btn.html !== h) btn.innerHTML = btn.html = h; }
btn.onclick = () => { want = !want; try { localStorage.setItem('tp-bases', want ? '1' : '0'); } catch (e) {} see(); glog('bases', { on: want }); };
const widths = new Map(), SMALL = 24, LARGE = 40, DOT = 9; let zoom = 0; document.fonts?.ready.then(() => widths.clear());
/** where the names go: right of the shield, else left, else below, else none, the strongest first; and a shield under the counter of a force in port comes out below it. From far off the shields are smaller */
function names() {
  if (!S.shields) return; const W = innerWidth, up_ = [...labelsEl.querySelectorAll('.lbl.us,.lbl.c')].filter(l => l.style.display !== 'none').map(l => { const r = (l.querySelector('.ctr') || l).getBoundingClientRect(); return [r.left - 2, r.top - 2, r.right + 2, r.bottom + 2]; });
  const hit = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3], L = [], dist = camera.position.distanceTo(controls.target), z = dist > 1300 ? .7 : dist > 800 ? .85 : 1; if (z !== zoom) labelsEl.style.setProperty('--z', zoom = z);
  for (const o of placeObjs) { const s = o.lbl.classList.contains('sh'), d = o.lbl.classList.contains('jd'); if (!s && !d || o.lbl.style.display === 'none') continue; const w = s ? (SMALL + o.bulk * (LARGE - SMALL)) * z : DOT, h = s ? w * 1.15 : w, x = parseFloat(o.lbl.style.left), y0 = parseFloat(o.lbl.style.top) - 6; if (!isFinite(x)) continue;
    let y = y0; for (const c of up_) if (hit([x - w / 2, y - h / 2, x + w / 2, y + h / 2], c)) y = c[3] + h / 2; if (y - y0 > 90) y = y0; o.lbl.style.setProperty('--dy', (o.dy = y - y0) + 'px');
    L.push({ o, s, x, y, w, h, big: (s ? 10 : 0) + (o.lbl.classList.contains('open') ? 99 : 0) + (o.b.port || 0) + w / 10 }); }
  const taken = [...up_, ...L.map(q => [q.x - q.w / 2, q.y - q.h / 2, q.x + q.w / 2, q.y + q.h / 2])];
  for (const q of L.sort((a, b) => b.big - a.big)) { const n = q.o.lbl.querySelector('.nm'); if (!n) continue; const nw = widths.get(n.textContent) || widths.set(n.textContent, n.offsetWidth).get(n.textContent), nh = 16, own = taken.find(t => t[0] === q.x - q.w / 2 && t[1] === q.y - q.h / 2), a = q.w / 2 + 5;
    const P = { r: [q.x + a, q.y - nh / 2, q.x + a + nw, q.y + nh / 2], l: [q.x - a - nw, q.y - nh / 2, q.x - a, q.y + nh / 2], b: [q.x - nw / 2, q.y + q.h / 2 + 1, q.x + nw / 2, q.y + q.h / 2 + 1 + nh] };
    let side = q.s || dist < 900 || q.o.lbl.classList.contains('own') && q.o.b.port >= 4 || q.big > 50 ? Object.keys(P).find(k => P[k][0] > 2 && P[k][2] < W - 2 && !taken.some(t => t !== own && hit(P[k], t))) : null; if (!side && q.big > 50) side = 'r'; if (side) taken.push(P[side]);
    const cls = side || 'n'; if (q.o.side !== cls) { q.o.lbl.classList.remove('at-r', 'at-l', 'at-b', 'at-n'); q.o.lbl.classList.add('at-' + (q.o.side = cls)); } }
}

/* ---------------- a base's card ---------------- */
let shown = null, more = false, via = false, note = null, home = null, sent = {}; // shown: whose card is up; more: the building choices in the place of the rows, 'all' or one site's (its id); note: { txt, t }: why something could not be done; home: the chart has been moved for it; sent: the numbers on it, to roll when they change
S.onBase = () => { more = false; note = home = shown = null; tip.hidden = true; paint(); };
const close = () => { for (const l of labelsEl.querySelectorAll('.lbl.place.open')) l.classList.remove('open'); paint(); };
const tell = txt => { note = { txt: `${up(txt)}.`, t: performance.now() }; };
function row(b, k, f, R) {
  const o = f[k]; if (o.fixed) return `<div class="rw">${sym(k)}<span class="n">${NAME[k]}</span><b class="ab">about ${num(o.n)}</b></div>`; const back = undoes(b, k, true), again = undoes(b, k, false), bare = k !== 'troops' && o.cap === 0 && !o.n, no = bare || k === 'bombers' && o.ok === false && !o.n, ok = !no && fits(b, k), have = R.L.find(x => x.k === k)?.n, d = o.way ? etaOf(b, k) : null, can = !shutTo(b);
  const small = o.way ? `+${num(o.way)}${d ? ` by ${d}` : ''}` : bare ? 'no airfield' : no ? 'needs bomber field' : k === 'troops' || !can || ok || !b.airfield || k === 'bombers' && o.ok === false ? '' : 'field full';
  return `<div class="rw">${sym(k)}<span class="n">${NAME[k]}</span><b data-n="${k}">${no ? '' : num(o.n)}</b>${small ? `<small>${small}</small>` : ''}` + (!can ? '' :
    `<button class="key" data-m="${k}" data-f="m${k}" aria-label="Take back ${some(k, o.step)}" ${canForce(b.id, k, true) || back ? '' : 'disabled'}>&minus;</button><button class="key navy${have || again ? '' : ' none'}" data-p="${k}" data-f="p${k}" aria-label="Send ${some(k, o.step)}" ${ok && canForce(b.id, k, false) || again ? '' : 'disabled'}>+</button>`) + '</div>';
}
/** what he cannot send, only build: flak, and patrol planes with their ramp. A number, and at a base with sites a key to that very site's choice, or how far its work is; with neither a number nor a site, no row */
const built = (b, k, name, n, kind, B) => { const own = !!b.plots && !shutTo(b), on = own && B.on.find(q => q.k === kind), can = own && B.can.find(q => q.k === kind); return !n && !on && !can ? '' : `<div class="rw">${sym(k)}<span class="n">${name}</span><b data-n="${k}">${num(n)}</b>${on || can ? `<button class="key bu" data-x="${(on || can).id}" data-f="${k}" aria-label="${on ? `${on.name}: ${on.state}` : `Build ${name.toLowerCase()}`}">${on ? pie(on.part, on.st === 'stopped') + up(on.tag) : 'Build'}</button>` : shutTo(b) ? '' : '<i></i>'}</div>`; };
const hall = '<svg class="sym" viewBox="0 0 20 20" aria-hidden="true"><path d="M2 6h16v3.500H2zM4 9.500h2V17H4zm5 0h2V17H9zm5 0h2V17h-2z"/></svg>';
/** the building line: what is being built, or what the staff would build next; it opens the choices, which stand in the place of the rows, so that the card never grows. Then the head of the card says where he is, with the way back at its left */
function building(b, B, q) {
  const j = B.on[0]; if (!j && !B.can[0]) return '';
  if (!more) { const [t, s] = buildLine(B); return `<button class="bb" data-x="all" data-f="more">${hall}<span>${t}<small>${s}</small></span>${j ? pie(j.part, j.st === 'stopped') : ''}<b>&rsaquo;</b></button>`; }
  return q ? `<div class="site">${siteHTML(q, null)}</div>` : buildList(b, B); // one thing to build: the same card as over its site
}
function face(b) {
  const a = bVis[b.id].ash, fight = a || bVis[b.id].err ? `<div class="card fg">${a ? ashoreMore(b, a) : `<div class="fs">${bVis[b.id].err}</div>`}</div>` : '';
  if (b.owner === 'jp') { const f = forces(b, true), none = !f || f.seen == null; return `<b class="nm">${nick(b)}</b><div>${none ? 'nobody has looked yet' : guess(f)}</div>${none ? '' : `<small>${seenTxt(f.seen)}</small>`}${fight}`; }
  if (!friendly(b)) return `<b class="nm">${nick(b)}</b><div>nobody is here</div>${fight}`;
  const f = forces(b, true), B = builds(b), R = reserve(), dm = damage(b), su = supplyAt(b), L = [], w = f && !shutTo(b) ? wants(b, f) : ''; if (dm) L.push(`<p class="bad">${dm}</p>`);
  if (su) L.push(`<p class="${su.cut || su.state !== 'ok' ? 'low' : ''}">${su.cut ? 'Cut off: ' : ''}${su.state === 'starving' ? `${su.cut ? 'no' : 'No'} supplies left` : su.cut ? `${days(su.days)} of supplies left` : `Supplies for ${days(su.days)}`}</p>`);
  if (note && performance.now() - note.t < 6000) L.push(`<p class="nt" role="status">${note.txt}</p>`);
  const q = more && more !== 'all' && (b.plots ? sites(b).find(q => q.id === more && q.st !== 'done') : B.can.find(q => q.id === more)) || null; if (more && !q) more = B.on.length || B.can.length ? 'all' : false;
  return `<header>${more ? `<button class="x bk" data-x="${q && via ? 'all' : ''}" data-f="back" aria-label="Back">&lsaquo;</button><div><h2>${q ? q.n : nick(b)}</h2><span>${q ? nick(b) : 'Building'}</span></div>` : `${f?.level != null ? shield(f.level) : ''}<div><h2>${nick(b)}</h2>${w ? `<span>${w}</span>` : ''}</div>`}<button class="x" data-x="shut" data-f="shut" aria-label="Close">&times;</button></header>${fight}${more ? '' : `${f ? HIS.map(k => row(b, k, f, R)).join('') + built(b, 'flak', NAME.flak, f.flak.n, 'flak', B) + built(b, 'patrol', 'Patrol planes', b.air.patrol || 0, 'ramp', B) : ''}${L.length ? `<div class="ls">${L.join('')}</div>` : ''}`}${building(b, B, q)}`;
}
/** open, written anew or put away, by what the labels say; the reserve comes and goes with it */
function paint() {
  const o = placeObjs.find(o => o.lbl.classList.contains('open')), b = o?.b || null, fresh = b !== shown; if (fresh) { shown = b; card.html = null; sent = {}; }
  document.body.classList.toggle('based', !!b); card.hidden = !b; pool(); showSearch(b, b && searchOf(b)); if (!b) return; card.classList.toggle('slip', !friendly(b));
  if (say(card, face(b))) for (const e of card.querySelectorAll('[data-n]')) { const k = e.dataset.n, was = sent[k]; sent[k] = e.textContent; if (was != null && was !== sent[k]) fx.roll(e); }
  put(o); if (fresh) { card.style.animation = 'none'; void card.offsetWidth; card.style.animation = ''; }
}
/** where it stands: beside its base, clear of the news where there is room (else over it: what he has opened lies on top), never over the reserve, under the clock or off the screen; on a phone a sheet at the foot. The chart is moved, once, if the base would be out of sight or its island under the card */
function put(o) {
  const slip = card.classList.contains('slip'), x = parseFloat(o.lbl.style.left), y = parseFloat(o.lbl.style.top) - 6, there = o.lbl.style.display !== 'none', T = tray.hidden ? null : tray.getBoundingClientRect(), foot = T ? T.top - 14 : innerHeight - 12, land = 8 / 6.55 * innerHeight / 2 / Math.tan(camera.fov * Math.PI / 360) / camera.position.distanceTo(controls.target); // the island: five miles either way
  if (!home && !near() && there) { home = true; const lo = 96, hi = slip ? innerHeight - 90 : SHEET() ? card.getBoundingClientRect().top - 34 : T && x > T.left - 30 && x < T.right + 30 ? T.top - 34 : innerHeight - 34; const free = innerWidth - card.offsetWidth - 16, x2 = !slip && !SHEET() && land > 60 && Math.max(x, innerWidth - x) - card.offsetWidth - 8 < land ? free / 2 : x; /* no room beside it on either side: it glides over a little */ if (y > hi || y < lo || Math.abs(x2 - x) > 12) shift(x, y, x2, y <= hi && y >= lo ? y : SHEET() ? (lo + hi) / 2 : y > hi ? hi - 20 : lo + 30); }
  if (SHEET() && !slip) { card.style.left = card.style.top = ''; return; } if (!there) return;
  const w = card.offsetWidth, h = card.offsetHeight, N = $('#sig'), n = N.childElementCount && N.getBoundingClientRect(), nm = o.lbl.querySelector('.nm')?.offsetWidth || 60, W = innerWidth, clear = (l, t) => l >= 8 && l + w <= W - 8 && !(n && l < n.right + 6 && t < n.bottom + 6 && t + h > n.top);
  if (slip) { let t = y + 20; if (t + h > innerHeight - 12) t = y - 20 - h; card.style.left = Math.round(Math.max(8, Math.min(W - w - 8, x - w / 2))) + 'px'; card.style.top = Math.round(t) + 'px'; return; }
  /* close in it keeps off the island itself, as far as the screen allows: to the side with more room, at the edge */ const gap = S.shields ? 34 : 26, far = Math.max(gap, land), side = parseFloat(card.style.left) + w / 2 > x, room = l => Math.abs(l + w / 2 - x) + (l + w / 2 > x === side ? 60 : 0) /* and it does not change sides for nothing */, t = Math.max(72, Math.min(foot - h, y - 70)), l = [x + gap + (S.shields ? 0 : nm / 2), x - gap - (S.shields ? 0 : nm / 2) - w].map((l, i) => i ? Math.max(l - far + gap, Math.min(l, 8)) : Math.min(l + far - gap, Math.max(l, W - w - 8))).sort((a, b) => far > gap * 2 ? room(b) - room(a) : 0).find(l => clear(l, t)) ?? Math.max(8, Math.min(W - w - 8, x + gap)); card.style.left = Math.round(l) + 'px'; card.style.top = Math.round(t) + 'px';
}
const ray = new THREE.Raycaster(), v2 = new THREE.Vector2(), pl = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
/** the chart glides until what is at (x, y) on the screen is at (x2, y2) */
function shift(x, y, x2, y2) { const at = (x, y) => { v2.set(x / innerWidth * 2 - 1, 1 - y / innerHeight * 2); ray.setFromCamera(v2, camera); return ray.ray.intersectPlane(pl, new THREE.Vector3()); }, a = at(x, y), b = at(x2, y2); if (!a || !b) return; const t = controls.target; flyTo(fromW(t.x + a.x - b.x, t.z + a.z - b.z)); }
S.shiftChart = shift;
/** one more unit of a kind to the base whose card is up: the plus of its row and the tap on its pile are the same thing */
function give(k) {
  const b = shown, n = stepOf(k, b), pile = tray.querySelector(`[data-r="${k}"] .pc`); if (!reserve().L.find(x => x.k === k)?.n && !undoes(b, k, false)) { fx.shake(pile); return; }
  const r = send(b, k); if (r.ok) { note = null; if (r.days) fx.send({ base: b, k, n, from: pile }); glog('sendforce', { base: b.id, k }); } else { tell(r.why); fx.shake(pile); }
}
card.addEventListener('click', e => {
  const a = e.target.closest('button'), b = shown; if (!a || !b) return; const d = a.dataset;
  if (d.p) give(d.p);
  else if (d.m) { const n = stepOf(d.m, b), r = recall(b, d.m); if (!r.ok) tell(r.why); else if (r.days) tell(`${some(d.m, n)} back in the reserve in ${days(r.days)}`); else note = null; }
  else if (d.u) sendTo(b, d.u);
  else if (d.go) { const r = startBuild(b, b.plots ? { plot: d.go } : { kind: d.go.slice(2) }); if (r && !r.ok) tell(r.error || r.why); else note = null; more = false; glog('buildbtn', { base: b.id, plot: d.go, ok: r?.ok }); }
  else if (d.stop) { stopBuild(b, d.stop); note = null; }
  else if (d.x === 'shut') { close(); return; } else if (d.x != null) { more = d.x || false; via = !!d.v; }
  pressed = null; paint();
});

/* ---------------- the reserve: a tray at the foot of the screen, up only while the card of a base he can send to is ---------------- */
const STAR = '<svg class="sym" viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2l2.300 5.200 5.700.6-4.300 3.800 1.300 5.600L10 14.300 5 17.200l1.300-5.600L2 7.800l5.700-.6z"/></svg>';
tray.innerHTML = `<b class="plate">Reserve</b>${HIS.map(k => `<button class="well" data-r="${k}"><span class="pc">${sym(k)}</span><em></em></button>`).join('')}<button class="well nx" data-nx="1" aria-expanded="false"><span class="pc back">${STAR}</span><em></em></button><div class="nxpop" hidden></div>`;
const pop = tray.querySelector('.nxpop'), nx = tray.querySelector('.nx'); let due = null;
function pool() {
  const on = !!shown && friendly(shown) && !shutTo(shown); document.body.classList.toggle('traying', on); if (tray.hidden === on) { tray.hidden = !on; pop.hidden = true; if (on) for (const e of tray.querySelectorAll('em')) e.textContent = ''; } if (!on) return;
  const R = reserve(); for (const x of R.L) { const w = tray.querySelector(`[data-r="${x.k}"]`), e = w.lastElementChild, t = x.n ? num(x.num) : '–', was = e.textContent; w.classList.toggle('none', !x.n); if (was !== t) { e.textContent = t; w.setAttribute('aria-label', x.n ? `${some(x.k, x.num)} in reserve. Send ${some(x.k, stepOf(x.k, shown))}` : `No ${x.k} in reserve`); if (was) fx.roll(e); } }
  nx.hidden = !R.next; if (R.next) { const t = R.next.date.replace(/^(\w{3})\w*/, '$1'); if (nx.lastElementChild.textContent !== t) nx.lastElementChild.textContent = t; const h = `<b>${R.next.back ? 'Back' : 'Arrives'} ${t}</b><div>${HIS.filter(k => R.next.N[k]).map(k => `<span>${sym(k)}${num(R.next.N[k])}</span>`).join('')}</div>${R.due && R.n ? `<small>Not sent ${/^\w+ \d/.test(R.due) ? 'by ' : ''}${R.due}? Your staff sends it</small>` : ''}`; if (pop.html !== h) pop.innerHTML = pop.html = h; nx.setAttribute('aria-label', `What comes next: ${R.next.date}`); }
}
const popup = on => { pop.hidden = !on; nx.setAttribute('aria-expanded', on); };
tray.addEventListener('click', e => { const a = e.target.closest('button'); if (a?.dataset.nx) { popup(pop.hidden); return; } popup(false); if (a?.dataset.r && shown) { give(a.dataset.r); paint(); } });
card.addEventListener('click', () => popup(false));

/* ---------------- the tip under the mouse ---------------- */
const MOUSE = matchMedia('(hover: hover)'); let over = null;
labelsEl.addEventListener('pointermove', e => { if (e.pointerType === 'touch' || !MOUSE.matches) return; const l = e.target.closest('.lbl.place'); const o = l && placeObjs.find(o => o.lbl === l); over = o ? bVis[nearest(e, o.b).id] : null; hint(); }); labelsEl.addEventListener('pointerleave', () => { over = null; hint(); }); renderer.domElement.addEventListener('pointermove', () => { if (over) { over = null; hint(); } });
function hint() {
  const o = over, b = o?.b; if (!o || !S.shields || b === shown || b.owner === 'neutral') { tip.hidden = true; return; } const f = forces(b, true), jp = b.owner === 'jp', none = !f || jp && f.seen == null;
  say(tip, `<b>${nick(b)}</b>${jp ? `<i>${none ? 'nobody has looked yet' : guess(f)}</i>${none ? '' : `<small>${seenTxt(f.seen)}</small>`}` : none ? '' : KINDS.filter(k => f[k].n).map(k => `<span>${sym(k)}${f[k].fixed ? 'about ' : ''}${num(f[k].n)}</span>`).join('')}`); tip.hidden = false;
  const r = o.lbl.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight; let x = r.x + r.width / 2 - w / 2, y = r.y - h + 2; if (y < 70) y = r.bottom - 2; tip.style.left = Math.max(8, Math.min(innerWidth - w - 8, x)) + 'px'; tip.style.top = y + 'px';
}

/* ---------------- what changes by itself: arrivals, colours, work done ---------------- */
const was = {};
let turn = 0; const forgetAll = () => { for (const k in was) delete was[k]; };
/** a few bases at a time, all of them in a second or two, and only while they are shown */
function round() {
  if (!S.shields) { forgetAll(); return; }
  for (let i = 0; i < 6; i++) { const b = BASES[turn = (turn + 1) % BASES.length]; if (!friendly(b)) { delete was[b.id]; if (b.owner === 'jp') forces(b, true); continue; } const f = forces(b, true); if (!f) continue; const now = { level: f.level, on: JSON.stringify([b.built, b.airfield, b.port, b.fuel]) }, w = was[b.id], el = bVis[b.id].lbl; for (const k of HIS) now[k] = f[k].way; was[b.id] = now; if (!w) continue;
    const came = HIS.some(k => w[k] > now[k]), done = w.on !== now.on; if (!came && !done && w.level === now.level) continue; drawBase(b); if (came || done) fx.arrive(el); if (w.level != null && now.level != null && w.level !== now.level) fx.level(el, w.level, now.level); }
}
/** the counters on their way are asked for when what the bases expect has changed */
const expects = () => { let s = `${reserve().next?.back ? reserve().next.date : ''}`; for (const b of BASES) if (friendly(b)) { const f = forces(b); if (f) for (const k of HIS) if (f[k].way) s += b.id + k + f[k].way; } return s; };
let t1 = 0, t2 = 0, t3 = 0, sig = null; const guard = f => { try { f(); } catch (e) { console.error(e); glog('error', { msg: String(e.stack || e.message).slice(0, 400) }); } };
function step(now) {
  requestAnimationFrame(step); const o = placeObjs.find(o => o.lbl.classList.contains('open')); if ((o?.b || null) !== shown) guard(paint); else if (o) guard(() => put(o));
  if (now - t1 > 200) { t1 = now; guard(() => { if (shown && (radioOpen())) close(); see(); names(); crewKey(); if (S.shields || shown) onTheWay(sig); }); }
  if (now - t2 > 500) { t2 = now; guard(() => { if (S.shields || shown) sig = expects(); if (shown) paint(); if (S.shields) drawBases(); if (over) hint(); }); }
  if (now - t3 > 100) { t3 = now; guard(round); }
  guard(() => fx.travel((S.shields || shown && friendly(shown)) && !near() ? onTheWay(sig).filter(u => T < u.eta) : [], T));
}
if (!Q.has('sim')) requestAnimationFrame(step);
