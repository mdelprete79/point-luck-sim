// Point Luck: signals. The one place on the chart where news pops up: short cards at the top left, one card a subject, rewritten
// in place as things change. Everything else (the full reports, the conversation) is in the radio, ui/chat.js. A battle is one card a
// side, with a line for each big ship hit and the button to go and watch; a question stays until it is answered; the rest fade by
// themselves, sooner or later by how much there is to read, or go with the x or a swipe. What nobody waved away counts as unread.
import { US, CMDRS, T } from '../sim/engine.js';
import { $, S } from './state.js';
import { hull } from './forces.js';

const box = $('#sig'), cards = new Map(), MAX = 4;
const mk = (tag, cls, t) => { const x = document.createElement(tag); if (cls) x.className = cls; if (t != null) x.textContent = t; return x; };
/** how a sender is named: the force first, then the admiral */
export function nameOf(k) { const c = CMDRS[k] || {}, u = c.unit && US.find(x => x.id === c.unit); return u ? { tag: u.short, who: c.name, us: true } : { tag: c.name || 'Staff', who: '', us: c.kind === 'fleet' }; }
/** the first sentence or two of a report, short enough for a card; the whole of it is in the radio */
export function headline(text, room = 130) {
  const t = String(text).split('\n').pop().replace(/^(\d\d:\d\d|[A-Z][a-z]+ \d+:) /, ''), S1 = t.match(/[^.!?]+(?:[.!?](?=\s|$)|$)\s*/g) || [t];
  let s = S1[0].trim(); if (room > 130) for (const x of S1.slice(1)) { if (s.length + x.length > room) break; s += ' ' + x.trim(); } // an answer to him: as much of it as a card holds
  else if (s.length < 40 && S1[1]) s = /^(aye|understood|yes|very well)\b/i.test(s) ? S1[1].trim() : s.length + S1[1].length < 110 ? s + ' ' + S1[1].trim() : s;
  return s.length > room ? s.slice(0, room - 4).replace(/[\s,;:]+\S*$/, '') + '…' : s;
}
/** the answers to a question, here and in the radio: a list, a row each with its small print at the right; or, where all are a word or two and fit, side by side in equal widths */
export const answers = L => 'ans ' + (L.some(a => a.sub) || L.some(a => a.label.length * 7.6 > (316 - 8 * (L.length - 1)) / L.length - 16) ? 'list' : 'row');
function drop(id) { const c = cards.get(id); if (!c) return; c.el.remove(); cards.delete(id); }
/** he waved it away: read, and gone */
function wave(id) { const o = cards.get(id)?.o; if (!o) return; o.read?.(); o.away?.(); drop(id); }
/** put up a card, or rewrite it: { id, k: sender, text: words, or [words, go] parts (a ship he can go to), big: the text is the verdict of a battle, more: [lines], ships: [{ name, state, kind, foe, sunk, go }], sum: a line under them, watch: fn, at: the line it is about (0 the first), over: fn, nothing left to watch, asks: [{ label, sub }], answer: fn(label), stay: it never goes by itself, live: a battle going on, told: a tap only puts it away,
    result: what it came to, busy: he is thinking, read: fn, he has seen it, away: fn, he waved it away } */
function signal(o) {
  let c = cards.get(o.id);
  if (!c) { c = { el: mk('div', 's') }; cards.set(o.id, c); box.append(c.el); for (const [id, x] of cards) { if (cards.size <= MAX) break; if (!x.o?.asks && !x.o?.live && !x.o?.busy && id !== o.id) drop(id); } }
  const n = nameOf(o.k), el = c.el, p = mk('p'); if (o.result && !c.o?.result) { cards.delete(o.id); cards.set(o.id, c); box.append(el); } /* the latest result comes last, unfolded */ c.o = o;
  el.className = 's' + (n.us ? ' us' : '') + (o.asks ? ' ask' : '') + (o.result ? ' res' : '') + (o.busy ? ' busy' : ''); el.style.cssText = ''; el.replaceChildren(p);
  const x = mk('button', 'x', '×'); x.setAttribute('aria-label', 'Dismiss'); x.onclick = e => { e.stopPropagation(); wave(o.id); };
  const tx = mk('span', o.big ? 'v' : '', Array.isArray(o.text) ? null : o.text); if (Array.isArray(o.text)) for (const [t, go] of o.text) { const q = mk('span', go ? 'to' : '', t); if (go) q.onclick = e => { e.stopPropagation(); go(); }; tx.append(q); } const say = mk('span', 'say'); say.append(mk('b', '', n.tag), tx); p.append(say); /* the name runs into the text, so that every line of a card starts at one edge */ const eye = q => { const w = mk('button', 'w', 'Watch'); w.onclick = e => { e.stopPropagation(); o.watch(); }; q.append(w); }, at = o.at || 0; if (o.watch && !at) eye(p); if (!o.asks && !o.busy) p.append(x);
  (o.more || []).forEach((t, i) => { const q = mk('p', 'also'); q.append(mk('span', '', t)); if (o.watch && at === i + 1) eye(q); el.append(q); }); // the key stands on the line that says what there is to watch (at: which one)
  if (o.ships?.length) { const u = mk('ul'); for (const h of o.ships) { const l = mk('li', (h.foe ? 'foe' : '') + (h.sunk ? ' sunk' : '')), c = mk('div', 'pc'); c.innerHTML = hull(h.kind); c.append(mk('b', '', h.name)); l.append(c, mk('em', '', h.state)); l.onclick = e => { e.stopPropagation(); h.go?.(); }; u.append(l); } el.append(u); }
  if (o.sum) el.append(mk('p', 'sum', o.sum));
  if (o.asks) { const d = mk('div', 'q ' + answers(o.asks)); for (const a of o.asks) { const b = mk('button', '', a.label); if (a.sub) b.append(mk('small', '', a.sub)); b.onclick = e => { e.stopPropagation(); drop(o.id); o.answer(a.label); }; d.append(b); } el.append(d); }
  el.onclick = () => { if (swiped && performance.now() - swiped < 400) return; if (o.result || o.told) wave(o.id); else { o.read?.(); S.write?.(o.k); } }; // a tap: to answer him. A result has nothing more to click through
  c.left = Math.max(7000, Math.min(12000, 5000 + 50 * [o.text, ...o.more || []].flat(2).join('').length)); return c;
}
/* how long a card still has, in real time. It stands still while the mouse or a finger is on the cards (nothing may move away under it), while he is writing to that man, and while the page is hidden */
const MOUSE = matchMedia('(hover: hover)'); let last = performance.now(), finger = null, swiped = 0;
setInterval(() => {
  const now = performance.now(), dt = Math.min(1000, now - last); last = now; if (document.hidden) return; const still = finger || MOUSE.matches && box.querySelector('.s:hover');
  for (const [id, c] of cards) { if (c.o.stay || c.o.over) continue; /* a launch: as long as there is something to watch */ if (still || c.o.k === S.writing) { if (c.left < 1500) c.left = 1500; } else c.left -= dt; if (c.left <= 0) drop(id); else c.el.classList.toggle('out', c.left < 400); }
}, 200);
/* a swipe: the card goes sideways with the finger, and away if it was pushed far or flicked; else it springs back. Up or down is the map's (view/frame.js reads S.swipe). Nothing is refused: on an
   iPhone that hands the gesture to the app. A question only gives a little: it wants an answer */
document.addEventListener('touchstart', e => { if (finger) settle(false); S.swipe = false; const el = e.touches.length === 1 && e.target.closest?.('.s'), id = el && [...cards].find(([, c]) => c.el === el)?.[0], t = e.touches[0]; if (id) finger = { id, el, x: t.clientX, y: t.clientY, dx: 0, v: 0, t: e.timeStamp, t0: performance.now() }; }, { capture: true, passive: true });
document.addEventListener('touchmove', e => {
  const f = finger; if (!f || f.off) return; const t = e.touches[0], x = t.clientX - f.x, y = t.clientY - f.y;
  if (!S.swipe) { if (Math.hypot(x, y) < 7) return; if (e.touches.length > 1 || Math.abs(x) < Math.abs(y)) { f.off = true; return; } S.swipe = true; f.x0 = x; f.el.style.transition = 'none'; }
  const o = cards.get(f.id)?.o, d = (x - f.x0) * (!o || o.asks || o.busy ? 0.2 : 1); f.v = 0.5 * f.v + 0.5 * (d - f.dx) / Math.max(4, e.timeStamp - f.t); f.t = e.timeStamp; f.dx = d;
  f.el.style.transform = `translateX(${d}px)`; f.el.style.opacity = Math.max(0.15, 1 - Math.abs(d) / f.el.offsetWidth);
}, { capture: true, passive: true });
function settle(let_go) {
  const f = finger, o = cards.get(f.id)?.o; finger = null; if (performance.now() - f.t0 > 500) swiped = performance.now(); /* a finger that rested on it was reading, no tap */ if (!S.swipe || !f.el.style.transform) return; swiped = performance.now(); const w = f.el.offsetWidth, far = Math.abs(f.dx) > w * 0.35 || Math.abs(f.dx) > 25 && f.v * f.dx > 0 && Math.abs(f.v) > 0.4;
  f.el.style.transition = 'transform .18s ease-out, opacity .18s'; if (let_go && far && o && !o.asks && !o.busy) { f.el.style.transform = `translateX(${Math.sign(f.dx) * (w + 40)}px)`; f.el.style.opacity = 0; setTimeout(() => { if (cards.get(f.id)?.o === o) wave(f.id); }, 170); /* unless it was rewritten meanwhile: that is news */ } else { f.el.style.transform = f.el.style.opacity = ''; }
}
for (const n of ['touchend', 'touchcancel']) document.addEventListener(n, e => { if (finger && !e.touches.length) settle(n === 'touchend'); }, { capture: true, passive: true });
/** his cards are done with: he is being written to (k), or the whole radio is open (all of them). Questions and battles stay */
function clear(k) { for (const [id, c] of [...cards]) if ((!k || c.o.k === k) && (c.o.read || !k && c.o.busy)) wave(id); }
/** the newest card that can go, goes (Escape) */
function dismiss() { const id = [...cards.keys()].reverse().find(id => { const o = cards.get(id).o; return !o.asks && !o.live && !o.busy; }); if (id) wave(id); return !!id; }

/* ---------------- a battle: one card for our force under attack, one for our strike ---------------- */
const fights = new Map(), of = new Map(); // fights: card id -> what it says; of: strike id -> its card
const RANK = { '': 0, out: 1, sinking: 2 }, count = (n, w, ws) => n ? `${n} ${n > 1 ? ws : w}` : '';
function show(id) {
  const f = fights.get(id); if (!f || f.shut) return;
  const done = f.done?.length && !f.on.size, hurt = [...f.ships.values()].sort((a, b) => RANK[b.state] - RANK[a.state]), live = hurt.length ? [...hurt.slice(0, 2).map((h, i) => [`${i ? ', ' : ''}${h.name} ${h.state === 'sinking' ? 'sinking' : h.state === 'out' ? 'on fire' : [count(h.bombs, 'bomb', 'bombs'), count(h.torps, 'torpedo', 'torpedoes')].filter(Boolean).join(', ')}`, () => S.goShip?.(h.force, h.name)]), ...(hurt.length > 2 ? [[`, ${hurt.length - 2} more hit`]] : [])] : f.text;
  signal({ id, k: f.k, ...(done ? verdict(f) : { text: f.on.size ? live : f.text }), watch: f.on.size && !f.seen?.() ? f.watch : null, stay: true, live: f.on.size > 0, result: !f.on.size, away: () => { f.shut = true; } }); // while it goes on one line, the worst first; a result stays until it is waved away (or six hours of the war have gone by: tidy); of several only the latest is unfolded (.res in the style sheet)
}
/** a group is going in: ours on them (their card is under our force's name) or theirs on us */
function battle(s, o) { // o: { id, k, text, watch, seen }
  let f = fights.get(o.id); if (!f || (!f.on.size && (f.done || T - f.t > 90))) fights.set(o.id, f = { on: new Set(), ships: new Map() }); if (!f.on.has(s)) f.shut = false; // a new attack brings back a card he waved away
  Object.assign(f, { k: o.k, text: o.text, watch: o.watch, seen: o.seen, t: T }); f.on.add(s); of.set(s, o.id); show(o.id);
}
function shipHit(h) { const id = of.get(h.id.split(':')[0]), f = fights.get(id); if (!f) return; const was = f.ships.get(h.name); f.ships.set(h.name, { ...h, state: was && RANK[was.state] > RANK[h.state] ? was.state : h.state }); show(id); }
/** the last bomb is down: what it came to */
function battleOver(s, text, res) { // res: what it came to, ship by ship (tallyOf in the engine); a base's text says it all
  let id = of.get(s.id), f = fights.get(id); of.delete(s.id);
  if (!f) { const u = US.find(x => x.id === (s.side === 'us' ? s.home : s.target)); if (!u) return; id = (s.side === 'us' ? 'b:' : 'a:') + u.id; fights.set(id, f = { on: new Set(), ships: new Map(), k: u.cmdr }); } // the page was loaded again in the middle of it
  f.on.delete(s.id); f.t = T; f.ours = s.side === 'us'; if (text) f.text = text; if (res) (f.done ||= []).push(res); if (!f.on.size) f.shut = false; /* a card waved away during the attack comes back with the result */ show(id);
}
/** the result: the verdict in a few words, the counters of the ships hit (a sunk one struck through), and one line: what hit them and who did not come back */
function verdict(f) {
  const D = f.done, sum = g => D.reduce((a, r) => a + g(r), 0), up = s => s[0].toUpperCase() + s.slice(1), any = h => /^an? /.test(h.raw), ships = D.flatMap(r => r.ships).sort((a, b) => b.v - a.v || !!b.cv - !!a.cv), num = L => L.reduce((n, h) => n + (any(h) ? h.n || 1 : 1), 0);
  const of = (L, how) => { const cv = L.filter(h => h.cv), M = cv.length ? cv : L, n = num(M); return n > 1 ? `${n} ${cv.length ? 'carriers' : 'ships'} ${how}` : `${up(any(M[0]) ? M[0].name : M[0].raw)} ${how === 'badly hit' && M[0].cv ? M[0].state : how}`; }, sunk = ships.filter(h => h.v === 2), bad = ships.filter(h => h.v === 1);
  const text = sunk.length ? of(sunk, 'sinking') : bad.length ? of(bad, 'badly hit') : ships.length ? of(ships, 'lightly hit') : f.ours ? 'No hits' : 'No ship hit', b = sum(r => r.bombs), t = sum(r => r.torps), lost = sum(r => r.lost), n = sum(r => r.n), more = ships.length - 5;
  return { text, big: true, ships: ships.slice(0, 5).map(h => ({ name: up(any(h) ? h.name.replace(/^an? /, '') : h.raw), state: h.state, kind: h.cv ? 'CV' : h.w === 'battleship' ? 'BB' : 'CA', foe: f.ours, sunk: h.v === 2, go: () => S.goShip?.(h.force, h.raw) })),
    sum: [more > 0 && `${more} more hit`, [count(b, 'bomb', 'bombs'), count(t, 'torpedo', 'torpedoes')].filter(Boolean).join(', '), `${lost} of ${n} planes ${f.ours ? 'lost' : 'shot down'}`].filter(Boolean).join(' · ') };
}
const inBattle = k => [...fights.values()].some(f => f.on.size && f.k === k); // his card is up: what he says meanwhile goes to the radio only
/** once a second or so: the Watch button goes when he is there already; a card whose strike never reported back is let go */
function tidy() { for (const c of cards.values()) if (c.o.over?.()) { c.el.querySelector('.w')?.remove(); c.o.over = c.o.watch = null; } for (const [id, f] of fights) if (f.on.size) { const c = cards.get(id), w = c?.el.querySelector('.w'); if (w && f.seen?.() || c && !w && !f.seen?.() && f.watch && !f.shut) show(id); if (T - f.t > 240) { f.on.clear(); show(id); } } else if (T - f.t > 360) { drop(id); fights.delete(id); } }
const cardOf = id => cards.get(id)?.o; // what a card says now, if it is up
export { signal, cardOf, drop as dropSignal, clear as clearSignals, dismiss, battle, shipHit, battleOver, inBattle, tidy };
