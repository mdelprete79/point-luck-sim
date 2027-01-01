// Point Luck: the chat. Message threads with the staff, HYPO and each commander, the composer that turns typed orders
// into orders (with brain.js for the AI reply), and brainCtx, the chat's view of the game.
import { hasKey, keySample } from './ownkey.js';
import { onKey } from './about.js';
import { createBrain } from '../brain.js';
import * as E from '../sim/engine.js';
import { T, US, JP, BASE, BASES, PLACES, ALLPLACES, CMDRS, HOME, contacts, strikes, news, priorities, when, dateTxt, localHour, daylight, describePos, friendly,
  returnBase, setOrder, bestTarget, capOf, rangesFor, orderPhrase, RAID_STAGE, AREAS, hypoEstimates } from '../sim/engine.js';
import { gdist, gbear, gdest, COMPASS, compass } from '../sim/geo.js';
import { $, S } from './state.js';
import { glog } from './log.js';
import { setSpeed, slowTo, brake } from './clock.js';
import { signal, cardOf, dropSignal, clearSignals, dismiss, inBattle, headline, nameOf, answers } from './signals.js';
import { M5, X10 } from './state.js';
import { labelsEl, selectUnit, shipsTxt, shadowNote, hasVis, isEscort } from '../view/pieces.js';
import { opens, closeOpen } from './open.js';
import './bases.js';

function hint(t) { const h = $('#hint'); h.textContent = t; h.classList.toggle('show', !!t); }
let hintT = 0; S.hint = (t, ms) => { hint(t); clearTimeout(hintT); hintT = setTimeout(() => { if ($('#hint').textContent === t) hint(''); }, ms); };
const threads = {}; for (const k of Object.keys(CMDRS)) threads[k] = { msgs: [] }; // kept a person each (his side of the talk is what the AI reads); the radio shows them all as one
let only = null, seq = 0; // only: the radio shows one person; seq: the order things were said in
const curK = () => S.openThread; // who the next order goes to
/* The composer (#comp) is one, in two places: alone at the foot of the screen, the bar he writes in (Tab, the pen, a tap on a card), or under the log in the whole radio (the Radio button, or the small one on the bar).
   setPanel: 'slim' the bar, true the radio, false neither. Both are closed unless he asks; the bar closes when he has sent */
// phones: the radio has two heights; tapping or dragging the grip moves between them; typing makes it full
// touch scrolling for the message list and the tab row, done by hand: inside the artifact frame some phones never scroll
// these natively. A drag past a few pixels scrolls (and is not a tap); a flick keeps going and slows.
function touchScroll(el, axis) {
  let s = null, v = 0, raf = 0; const Y = axis === 'y';
  const by = d => { if (Y) el.scrollTop += d; else el.scrollLeft += d; };
  el.addEventListener('touchstart', e => { cancelAnimationFrame(raf); if (e.touches.length !== 1) { s = null; return; } const t = e.touches[0]; s = { x: t.clientX, y: t.clientY, last: Y ? t.clientY : t.clientX, t: performance.now(), moved: false }; v = 0; }, { passive: true });
  el.addEventListener('touchmove', e => {
    if (!s || e.touches.length !== 1) return; const t = e.touches[0], c = Y ? t.clientY : t.clientX;
    if (!s.moved && Math.abs(Y ? t.clientY - s.y : t.clientX - s.x) < 6) return;
    s.moved = true; if (e.cancelable) e.preventDefault();
    const now = performance.now(), dc = c - s.last; v = 0.7 * v + 0.3 * dc / Math.max(8, now - s.t); s.last = c; s.t = now; by(-dc);
  }, { passive: false });
  el.addEventListener('touchend', () => { if (!s) return; const moved = s.moved; s = null; if (!moved) return; let vel = -v * 16;
    const step = () => { vel *= 0.94; if (Math.abs(vel) < 0.4) return; by(vel); raf = requestAnimationFrame(step); }; raf = requestAnimationFrame(step); });
  el.addEventListener('touchcancel', () => { s = null; });
}
touchScroll($('#msgs'), 'y');
function sheet(h) { const P = $('#panel'); P.classList.toggle('full', h === 'full'); P.dataset.h = h; const el = $('#msgs'); el.scrollTop = el.scrollHeight; }
{ const g = $('#grip'); let y0 = null;
  g.addEventListener('pointerdown', e => { y0 = e.clientY; g.setPointerCapture(e.pointerId); });
  g.addEventListener('pointerup', e => { if (y0 == null) return; const dy = e.clientY - y0, full = $('#panel').dataset.h === 'full'; y0 = null;
    if (dy < -8 || dy < 8 && !full) sheet('full'); else if (full) sheet('half'); else setPanel(false); });
  const vv = window.visualViewport; const root = document.documentElement, fit = () => { root.style.setProperty('--vvh', (vv ? vv.height : innerHeight) + 'px'); root.style.setProperty('--kb', (vv ? Math.max(0, root.clientHeight - vv.height - vv.offsetTop) : 0) + 'px'); }; if (vv) for (const n of ['resize', 'scroll']) vv.addEventListener(n, fit); fit(); // --kb: what the keyboard covers and the browser has not scrolled clear
  $('#say').addEventListener('focus', () => { if (innerWidth < 760 && !isSlim()) sheet('full'); });
}
function setPanel(open, type = true) {
  const P = $('#panel'), slim = open === 'slim', whole = open && !slim; if (open) P.classList.toggle('slim', slim);
  if (whole || slim && innerWidth < 560) for (const l of labelsEl.querySelectorAll('.lbl.open')) l.classList.remove('open'); /* on a phone there is one thing at the foot of the screen */ if (whole) { if (innerWidth < 760) sheet('half'); }
  else if (!open) { placing(false); only = null; pickOff(); if (document.activeElement === $('#say')) $('#say').blur(); }
  P.classList.toggle('closed', !open); document.body.classList.toggle('saying', slim); $('#opener').style.display = whole && innerWidth > 760 ? 'none' : 'flex'; /* on a narrow screen it is part of the clock's bar */ S.writing = slim ? S.openThread : null;
  if (whole) { for (const m of waiting()) m.unread = false; clearSignals(); renderMsgs(); } refreshUnread();
  if (type && (slim || whole && !TOUCH.matches)) $('#say').focus({ preventScroll: true }); // ready to type; the radio not on a touch screen, where it would bring up the keyboard over the messages
}
const TOUCH = matchMedia('(pointer: coarse)'), isSlim = () => $('#panel').classList.contains('slim'), isOpen = () => !$('#panel').classList.contains('closed'), hears = k => isOpen() && !isSlim() && (!only || only === k); // a message he can see arriving needs no card
$('#radio').onclick = $('#log').onclick = () => { const up = isOpen() && !isSlim(); only = null; setPanel(!up); }; $('#pen').onclick = () => setPanel('slim'); $('#close').onclick = () => setPanel(false); $('#all').onclick = () => { only = null; renderMsgs(); };
/** the bar, ready to write to him */
const write = S.write = k => { address(CMDRS[k] ? k : 'staff'); if (isOpen() && !isSlim()) $('#say').focus(); else setPanel('slim'); };
S.closeRadio = () => { if (!isOpen()) return false; setPanel(false); return true; }; opens('radio', isOpen, () => setPanel(false));
// Tab: the bar, and away again; with names on offer it takes the first. Typing in any other field keeps it
addEventListener('keydown', e => {
  if (e.key !== 'Tab' || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return; const a = document.activeElement; if (a && a !== $('#say') && a.matches('input,textarea,select,[contenteditable]')) return;
  e.preventDefault(); if (!e.repeat && !takeFirst()) setPanel(isOpen() ? false : 'slim');
});
// unread: what came while the radio was shut and he neither answered nor waved away: it is in the log
const waiting = () => Object.values(threads).flatMap(t => t.msgs).filter(m => m.unread), read = m => { if (m.unread) { m.unread = false; refreshUnread(); } };
function refreshUnread() { const n = waiting().length; $('#opener').classList.toggle('unread', n > 0); $('#opener .badge').textContent = n > 99 ? '99+' : n; }
const plain = t => LONG.reduce((s, [a, b]) => s.includes(a) ? s.replaceAll(a, b) : s, String(t ?? '')), LONG = []; // "Tulagi / Gavutu / Florida" is Tulagi in anything said (nick in ui/forces.js)
function post(k, from, text, chips) {
  if (!LONG.length) for (const b of BASES) if (b.short.includes(' / ')) LONG.push([b.short, b.short.split(' / ')[0]]); text = plain(text);
  if (capturing && from === 'them') { actCapture = text; return { from, text, t: T }; }
  const m = { k, from, text, chips, t: T, t0: T, n: ++seq }; threads[k].msgs.push(m);
  if (!(from === 'them' && text === '…')) glog('msg', { th: k, from, text: String(text).slice(0, 700), q: chips ? chips.map(c => c.label) : undefined }); // (the typing placeholder is not logged)
  m.unread = from === 'them' && text !== '…' && !hears(k);
  renderMsgs(); refreshUnread(); return m;
}
const el = (tag, cls, t) => { const x = document.createElement(tag); if (cls) x.className = cls; if (t != null) x.textContent = t; return x; };
const TIMED = /^(\d\d:\d\d|[A-Z][a-z]+ \d+:) /; // a running report's lines each start with their hour (HYPO's with the date)
let drawing = 0; const renderMsgs = () => { if (!drawing && isOpen()) drawing = requestAnimationFrame(() => { drawing = 0; drawMsgs(); }); }; // once a frame, however much arrives
const opened = new Set(); // reports whose earlier lines he has unfolded
const whole = new Set(); // lines he has tapped to read in full
/** a report's line: its short form, complete in itself. The commander's reasons are there at a tap, but nothing on the screen asks for one */
function said(m, line, full) {
  const s = m.sh?.[line] || full; if (s === full) return document.createTextNode(full);
  const id = m.k + '/' + (m.t0 ?? m.t) + '/' + line, x = el('span', 'more', whole.has(id) ? full : s); x.onclick = e => { e.stopPropagation(); whole.has(id) ? whole.delete(id) : whole.add(id); x.textContent = whole.has(id) ? full : s; }; return x;
}
/** an answer to him: its first sentence; the rest, where there is any, at a tap on the arrow */
function answered(m, full) {
  const s = headline(full), id = m.k + '/' + m.n; if (s.endsWith('…') || full.length - s.length < 12) return document.createTextNode(full);
  const x = el('span', 'more', whole.has(id) ? full : s); if (!whole.has(id)) x.append(el('i', 'mo', ' ›')); x.onclick = e => { e.stopPropagation(); whole.has(id) ? whole.delete(id) : whole.add(id); renderMsgs(); }; return x;
}
/** the orders he was given with that answer, when there was more than one: "3 orders", and at a tap each on a line of its own */
function orders(m) {
  const id = 'o/' + m.k + '/' + m.n, up = whole.has(id), b = el('button', 'os', `${m.ords.length} orders ${up ? '⌄' : '›'}`); b.setAttribute('aria-expanded', up); b.onclick = () => { up ? whole.delete(id) : whole.add(id); renderMsgs(); }; if (!up) return [b];
  const L = el('ol'); for (const [what, when_] of m.ords) { const l = el('li', /^If/.test(when_) ? 'if' : ''); l.append(el('b', '', what), el('small', '', when_)); L.append(l); } return [b, L];
}
let given = null; // the orders the tool has just written down for him, for the answer that is on its way: { k, list }
/** a list of orders in short lines, from the engine's own words: [what, when] */
function listOf(u) {
  const cut = s => { const i = s.search(/, (there by|until|for \d|once)| at dawn on /); return i < 0 ? [s, ''] : [s.slice(0, i), s.slice(i).replace(/^[, ]+/, '')]; }, big = ([a, b]) => [a[0].toUpperCase() + a.slice(1), b], out = [], now = u.todo?.cur || !u.todo ? E.orderNow(u.order, u).split(/, (?:keeping|coming|staying)|; |: | from a station/)[0] + E.todoEnds(u) : '';
  if (now) out.push(big(cut(now))); if (now && u.order.posture === 'raid' && u.order.next) out.push([`Put in at ${BASE[u.order.next].short}`, 'afterwards']); const all = E.todoNext(u).replace(/^\. /, '').split(/\. (?=If )|^(?=If )/).filter(Boolean); for (const p of all) { const q = p.match(/^(If [^:]+): (.*)$/); if (q) out.push(big([q[2], q[1]])); else for (const s of p.replace(/^Then /, '').split('; then ')) out.push(big(cut(s))); } return out;
}
/** the radio: everyone in one log, in the order it was said. A running report is one entry with its latest lines; the hours before fold away */
function drawMsgs() {
  const box = $('#msgs'), all = Object.entries(threads).filter(([k]) => !only || k === only).flatMap(([k, th]) => th.msgs.map(m => (m.k = m.k || k, m))).sort((a, b) => a.t - b.t || (a.n || 0) - (b.n || 0)).slice(-90);
  const n0 = only && nameOf(only); $('#who').textContent = n0 ? n0.who ? `${n0.tag} ${n0.who}` : n0.tag : 'Radio'; $('#all').hidden = !only;
  let day = ''; const out = [];
  for (const m of all) {
    const w = when(m.t), n = nameOf(m.k); if (w.day !== day) { day = w.day; out.push(el('h3', '', day.replace(/, 1942$/, ''))); }
    if (m.from === 'sys') { out.push(el('p', 'sys', m.text)); continue; }
    const d = el('div', `m ${m.from}${n.us ? ' us' : ''}`), h = el('div', 'h'), b = el('button', '', m.from === 'me' ? `You to ${n.tag}` : n.tag); if (n.who && m.from !== 'me') b.append(el('small', '', ' ' + n.who));
    b.onclick = () => { only = m.k; address(m.k); renderMsgs(); }; h.append(b, el('time', '', w.hm)); d.append(h);
    const lines = m.from === 'them' ? m.text.split('\n') : [m.text];
    if (lines.length > 1 && lines.slice(1).every(l => TIMED.test(l))) { // a running report
      const one = l => { const p = el('p', 'l'), q = l.match(TIMED); if (q) p.append(el('time', '', q[1].replace(/:$/, ''))); p.append(said(m, l, q ? l.slice(q[0].length) : l)); return p; }, cut = Math.max(0, lines.length - 3), id = m.k + '/' + (m.t0 ?? m.t);
      if (cut) { const D = el('details'); D.open = opened.has(id); D.ontoggle = () => opened[D.open ? 'add' : 'delete'](id); D.append(el('summary', '', `Earlier (${cut})`), ...lines.slice(0, cut).map(one)); d.append(D); }
      d.append(...lines.slice(cut).map(one));
    } else { const t = (m.text || '').replace(TIMED, ''), p = el('p'); p.append(m.from === 'them' && m.rep && !m.chips && lines.length === 1 ? said(m, m.text, t) : m.from === 'them' && !m.chips && !m.typing && lines.length === 1 ? answered(m, t) : t); d.append(p); if (m.ords) d.append(...orders(m)); }
    if (m.chips) { const row = el('div', 'chips ' + answers(m.chips)); for (const c of m.chips) { const b = el('button', m.answered === c.label ? 'picked' : '', c.label); if (c.sub) b.append(el('small', '', c.sub)); b.disabled = !!m.answered; b.onclick = () => answer(m, c.label); row.append(b); } d.append(row); }
    out.push(d);
  }
  box.replaceChildren(...out); box.scrollTop = box.scrollHeight;
}
/** a question's answer, from its card or from the radio; if the question stopped the clock, the clock goes on as before */
function answer(m, label) {
  if (m.answered) return; m.answered = label; m.unread = false; dropSignal(idOf(m)); post(m.k, 'me', label); m.chips.find(c => c.label === label)?.act(); renderMsgs(); goOn(m);
}
function goOn(m) { if (!m.held) return; const sp = m.held; m.held = 0; if (S.speedIdx === 0 && !Object.values(threads).some(t => t.msgs.some(x => x.held && !x.answered))) setSpeed(sp); }
const idOf = m => 'm:' + m.k + '/' + m.n;
/** the next order goes to him. His force is the one picked out on the chart */
function address(k) { const same = S.openThread === k; S.openThread = k; const u = CMDRS[k]?.unit; $('#to').textContent = '@' + nameOf(k).tag; if (u && S.selected !== u) selectUnit(u, false); if (!same) placing(false); if (S.writing) S.writing = k; syncComposer(); }
S.onSelect = id => { const u = US.find(x => x.id === id); if (u && S.openThread !== u.cmdr) address(u.cmdr); if (S.writing && !TOUCH.matches) $('#say').focus({ preventScroll: true }); }; // a force picked on the chart is the one he is talking to
function showThread(k) { address(CMDRS[k] ? k : 'staff'); only = null; setPanel(true); }
/** a card for a message, unless he can already see it: one a sender, so the latest replaces the one before */
function call(m, short, o = {}) {
  if (hears(m.k)) return; // o.vital: news of the enemy's carriers and of our own strikes shows even while his battle card is up. o.reply: the answer to his own words, in the place of the sign that he was thinking
  if (m.chips) signal({ id: idOf(m), k: m.k, text: short || headline(m.text), asks: m.chips, answer: l => answer(m, l), stay: true });
  else if (/^In reserve:/.test(short || '')) signal({ id: 'reserve', k: m.k, text: short.replace(/^In reserve/, 'Ready to send'), told: true, read: () => read(m) }); // an arrival (forcesTick in the engine): to be read, no more
  else if (o.reply) signal({ id: o.reply, k: m.k, text: short || headline(m.text, 240), read: () => read(m) });
  else if (o.vital || !inBattle(m.k)) { // what he said in the last half hour stays above the new line: three reports in the same minute are all on the card
    const id = 'say:' + m.k, was = cardOf(id)?.all || [], t = short || headline(m.text), all = [...was.filter(x => x.t !== t && T - x.at <= 30), { t, at: T, m, l: o.launch }].slice(-3), at = all.findLastIndex(x => x.l && T < x.l.till), l = all[at]?.l; signal({ id, k: m.k, ...(l ? { at, watch: () => S.goShip?.(l.id, l.ship, 62), over: () => T >= l.till || S.watching?.(l.id) } : {}), text: all[0].t, more: all.slice(1).map(x => x.t), all, read: () => all.forEach(x => read(x.m)) }); }
}
addEventListener('keydown', e => { if (e.key !== 'Escape') return; if (S.placing) { placing(false); syncComposer(); } else if ($('#pick').childElementCount) pickOff(); else if (!closeOpen().length) dismiss(); }); // with nothing of his open, he leaves the building; after that the newest card of news goes
// a message rewritten in place: a running report gets a new line, and a card like a new message; a proposal gets its outcome (quietly)
const lastLine = t => String(t).split('\n').pop(), brief = (m, s) => { if (s) (m.sh || (m.sh = {}))[lastLine(m.text)] = s; }; // the short form of a report's line: the radio shows it, a tap gives the whole
function updateMsg(m, text, o = {}) {
  text = plain(text); if (o.short) o = { ...o, short: plain(o.short) };
  m.text = text; brief(m, o.short); (m.ups || (m.ups = [])).push(T); const th = threads[m.k]; if (!th) return; if (o.move) { const i = th.msgs.indexOf(m); if (i >= 0 && i < th.msgs.length - 1) th.msgs.push(...th.msgs.splice(i, 1)); } if (o.move || !m.chips) { m.t = T; m.n = ++seq; }
  glog('msg', { th: m.k, from: m.from, text: String(text).split('\n').pop().slice(0, 700), update: true }); // a running report's new line goes to the playtest log too
  if (m.answered) { dropSignal(idOf(m)); goOn(m); }
  if (o.move) { m.unread = !hears(m.k); if (!o.quiet) call(m, o.short, o); }
  renderMsgs(); refreshUnread();
  if (o.launch) brake(X10); else if (o.urgent) slowTo(M5);
}
/** o: { short: the line for the card, quiet: to the radio only } */
function report(k, text, chips, urgent, noPause, o = {}) {
  if (o.short) o = { ...o, short: plain(o.short) }; if (chips) for (const c of chips) c.label = plain(c.label);
  const msg = post(k, 'them', text, chips);
  msg.rep = true; brief(msg, o.short); if (!o.quiet) call(msg, o.short, { ...o, urgent });
  if (chips && !noPause) { msg.held = S.speedIdx; setSpeed(0); } else if (o.launch) brake(X10); /* our planes are starting: slow enough to go and watch */ else if (urgent) slowTo(M5);
  return msg;
}
/* ---------------- who an order is for: @TF 11, @Halsey, @staff ---------------- */
const flat = s => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const people = () => [...US.map(u => u.cmdr), 'staff', 'hypo'].filter((k, i, a) => CMDRS[k] && a.indexOf(k) === i);
const callsigns = k => { const n = nameOf(k); return [n.tag, n.who].filter(Boolean).map(flat); };
/** the names at the front of what he typed ("@TF 8 @Spruance head west", "Halsey, ..."), and the order itself */
function addressed(txt) {
  const to = []; let t = txt.trim();
  for (;;) { const m = t.match(/^[@&]\s*(tf\s*\d+|[a-z]+)[\s,:]*/i) || (!to.length && t.match(/^(tf\s*\d+|[a-z]+)\s*[,:]\s+/i)); const k = m && people().find(k => callsigns(k).includes(flat(m[1]))); if (!k) break; if (!to.includes(k)) to.push(k); t = t.slice(m[0].length); }
  return { to, text: t.trim() };
}
const pickOff = () => $('#pick').replaceChildren();
function pickList(q = '') {
  $('#pick').replaceChildren(...people().filter(k => !q || callsigns(k).some(c => c.startsWith(q) || c.replace(/^tf/, '').startsWith(q))).map(k => { const n = nameOf(k), b = el('button', k === S.openThread ? 'on' : ''); b.type = 'button'; b.append(el('b', '', n.tag), el('span', '', n.who || (k === 'hypo' ? 'Codebreakers' : 'Ships, bases, repairs, priorities')));
    b.onclick = () => { address(k); $('#say').value = $('#say').value.replace(/[@&][\w ]*$/, ''); pickOff(); syncComposer(); $('#say').focus(); }; return b; }));
}
/** "@sp" and Tab or Enter: the first name on offer */
const takeFirst = () => { const b = /[@&][\w ]*$/.test($('#say').value) && $('#pick').firstElementChild; if (b) b.click(); return !!b; };
$('#to').onclick = () => $('#pick').childElementCount ? pickOff() : pickList();
$('#say').addEventListener('input', () => { const m = $('#say').value.match(/[@&]([\w ]*)$/); if (m) pickList(flat(m[1])); else pickOff(); });

/* ---------------- composer & orders ---------------- */
const drafts = {};
function curUnit() { const c = CMDRS[curK()]; return c?.unit ? US.find(u => u.id === c.unit) : null; }
function getDraft(u) { if (!drafts[u.id]) drafts[u.id] = JSON.parse(JSON.stringify(u.order)); return drafts[u.id]; }
function draftChanged(u) { const d = drafts[u.id]; if (!d) return false; const o = u.order; return d.posture !== o.posture || d.mergeInto !== o.mergeInto || d.speed !== o.speed || d.r !== o.r || gdist(d.obj, o.obj) > 3 || d.screenOf !== o.screenOf || d.approach !== o.approach || d.via?.name !== o.via?.name || !!d.ambush !== !!o.ambush || d.aim !== o.aim || d.size !== o.size || d.next !== o.next || (d.hunt || '') !== (o.hunt || '') || !!d.defend !== !!o.defend || (d.attackOn || null) !== (o.attackOn || null); } // the trap, the standing attack and the intent are orders too
function syncComposer() {
  const rc = CMDRS[S.openThread]; const retired = !!(rc && rc.retiredFrom && !rc.unit); $('#place').hidden = !rc?.unit; $('#say').placeholder = rc?.unit ? 'Orders, or @name' : 'Ask, or @name';
  $('#say').disabled = retired; if (retired) { $('#say').placeholder = `${rc.name} is ashore (lately ${rc.retiredFrom})`; $('#send').disabled = true; return; }
  const u = curUnit(); if (!u) { $('#send').disabled = !$('#say').value.trim(); return; } const d = getDraft(u);
  $('#place').classList.toggle('on', S.placing); // orders are typed; the pin sets a patrol point on the chart
  const txt = $('#say').value.trim();
  $('#send').disabled = !(txt || draftChanged(u));
}
/** picking a point on the chart for the force being spoken to, from the radio's pin or the one on her card; Escape or a tap on the hint calls it off */
function placing(on) { if (!on && !S.placing) return; S.placing = on; hint(on ? `Tap the chart where ${curUnit().short} should go  ·  Cancel` : ''); }
$('#hint').onclick = () => { placing(false); syncComposer(); };
$('#place').onclick = () => { if (!curUnit()) return; placing(!S.placing); syncComposer(); if (S.placing && TOUCH.matches) { $('#say').blur(); if (innerWidth < 760) setPanel('slim', false); } }; // on a phone the chart must show
$('#say').addEventListener('input', syncComposer);
$('#say').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing && !takeFirst()) $('#send').click(); });

const PULLBACK_RX = /\b(retire|withdraw|pull back|pull out|fall back|fall off|draw off|back off|open the range|clear out|move off)\b[^.]*?\b(northeast|northwest|southeast|southwest|north|south|east|west)\b/;
const PULLBACK_DIRS = { north: 0, northeast: 45, east: 90, southeast: 135, south: 180, southwest: 225, west: 270, northwest: 315 };
// the latest report of enemy carriers we hold (our belief, not the truth)
const freshestCarriers = () => contacts.filter(c => !c.forecast && /carrier/i.test(c.label || '') && T - c.t < 24 * 60).sort((a, b) => b.t - a.t)[0] || null;
// "max speed", "best speed", "flank", "full speed" = fast; "economical", "slow", "economy" = economy; "at 20 knots" = 20
function speedOfText(t) {
  const k = t.match(/\b(?:at\s+)?(\d{1,2})\s*(?:knots|kts?|kn)\b/); if (k) return +k[1];
  if (/\b(max(imum)? speed|best speed|top speed|flank( speed)?|full speed|all speed|full steam|with all haste|fast as)\b/.test(t)) return 'fast';
  if (/\b(economical|economy|slow(ly)?|save fuel|conserve fuel)\b/.test(t)) return 'economy';
  return null;
}
function parseOrder(txt, u) {
  const t = txt.toLowerCase(); const d = JSON.parse(JSON.stringify(getDraft(u))); let got = false;
  const spd = speedOfText(t); if (spd != null) d.speed = spd; else delete d.speed;
  // "combine with TF 11", "merge with Brown": close with that force; the staff merges us into her once together
  if (/\b(combine|merge|amalgamate)\b/.test(t)) { const o = US.find(x => x.id !== u.id && (t.replace(/\s+/g, '').includes(x.short.toLowerCase().replace(/\s+/g, '')) || t.includes(x.id) || t.includes(CMDRS[x.cmdr].name.toLowerCase()) || x.carriers.some(k => t.includes(k.n.toLowerCase())))); if (o) return { ...d, posture: 'screen', screenOf: o.id, merge: true }; }
  if (/\b(strike|attack|hit|ambush|launch|sink)\b/.test(t)) { d.posture = 'strike'; got = true; }
  else if (/\b(patrol|search|wait|hold|loiter|lie in wait|stay)\b/.test(t)) { d.posture = 'patrol'; got = true; }
  else if (/\b(screen|join|escort|stay with)\b/.test(t)) { d.posture = 'screen'; got = true; }
  else if (/\b(support|back up|cover|protect)\b/.test(t)) { d.posture = 'support'; got = true; }
  const wantReturn = /\b(return|go home|back to|withdraw|retire|come home|put in|in port|refuel)\b/.test(t);
  if (wantReturn) { d.posture = 'return'; const b = returnBase(u); d.base = b.id; d.obj = { lat: b.lat, lon: b.lon }; d.objName = b.short; got = true; }
  if (isEscort(d.posture)) { const o = US.find(x => x.id !== u.id && (t.includes(x.short.toLowerCase()) || t.includes(x.id) || t.includes(CMDRS[x.cmdr].name.toLowerCase()) || x.carriers.some(k => t.includes(k.n.toLowerCase())))); if (o) { d.screenOf = o.id; got = true; } else if (!d.screenOf) { const n = US.filter(x => x !== u).sort((a, b) => gdist(u, a) - gdist(u, b))[0]; if (n) d.screenOf = n.id; } }
  let place = null;
  for (const [n, p] of Object.entries(ALLPLACES).sort((x, y) => (y[1].sea || 0) - (x[1].sea || 0))) { const keys = [n.toLowerCase(), ...(p.alias || [])]; if (keys.some(k => t.includes(k))) { place = n; break; } } // a sea area named outright wins over a base in it
  const rel = t.match(/(\d{2,4})\s*(?:nm|nautical miles|miles|mi)?\s*(north|south|east|west|northeast|northwest|southeast|southwest|ne|nw|se|sw|n|s|e|w)\b\s*of/)
    || (place && t.match(/(\d{2,4})\s*(?:nm|nautical miles?|miles?|mi)\s+(?:to the\s+)?(northeast|northwest|southeast|southwest|north|south|east|west|ne|nw|se|sw|n|s|e|w)\b/)) || null; // "closer to Wake, 70 miles SE": the place is named elsewhere
  // "retire to the east", "pull back 200 miles north": stand off at sea that way (no port named), not a return to base
  const pb = !rel && t.match(PULLBACK_RX), friendlyPort = place && PLACES[place] && BASE[PLACES[place].base] && friendly(BASE[PLACES[place].base]);
  if (pb && !friendlyPort) {
    const mi = t.match(/(\d{2,4})\s*(?:nm|nautical miles?|miles?|mi)\b/), miles = mi ? Math.max(50, Math.min(600, +mi[1])) : 200;
    d.posture = 'patrol'; d.obj = E.nearestWater(gdest(u, PULLBACK_DIRS[pb[2]], miles)); d.objName = describePos(d.obj); d.r = 75; delete d.base; return d;
  }
  // "go to Pearl", "head for Noumea": a friendly port named with a plain going verb means put in there
  const portB = place && PLACES[place] && BASE[PLACES[place].base] && friendly(BASE[PLACES[place].base]) ? BASE[PLACES[place].base] : null;
  if (portB && !rel && /\b(go|head|proceed|make for|sail|steam|set course|get to|get over|run)\b/.test(t) && !/\b(patrol|search|wait|hold|loiter|strike|attack|cover|off)\b/.test(t)) { d.posture = 'return'; d.base = portB.id; d.obj = { lat: portB.lat, lon: portB.lon }; d.objName = portB.short; return d; }
  if (place && !wantReturn && d.posture === 'return') { d.posture = 'patrol'; d.r = d.r || 150; got = true; }
  if (place && d.posture === 'return' && PLACES[place] && BASE[PLACES[place].base] && friendly(BASE[PLACES[place].base])) { const b = BASE[PLACES[place].base]; d.base = b.id; d.obj = { lat: b.lat, lon: b.lon }; d.objName = b.short; }
  if (place && d.posture !== 'return' && !isEscort(d.posture)) {
    let p = { lat: ALLPLACES[place].lat, lon: ALLPLACES[place].lon }, nm = place;
    if (rel) { const dirs = { n: 0, ne: 45, e: 90, se: 135, s: 180, sw: 225, w: 270, nw: 315, north: 0, northeast: 45, east: 90, southeast: 135, south: 180, southwest: 225, west: 270, northwest: 315 }; p = gdest(p, dirs[rel[2]], +rel[1]); nm = `${rel[1]} miles ${COMPASS[Math.round(dirs[rel[2]] / 45) % 8]} of ${place}`; }
    d.obj = p; d.objName = nm; got = true;
  }
  const w = t.match(/within\s+(\d{2,3})/); if (w) { d.r = Math.max(50, Math.min(400, +w[1])); d.rSaid = true; got = true; } else delete d.rSaid;
  // a strike or patrol with nowhere named: at the enemy carriers we believe in, or here if he says so, or ask; never silently 'where we are'
  if ((d.posture === 'strike' || d.posture === 'patrol') && !place && !rel && !(d.posture === 'strike' && u.order.posture === 'strike' && !/\b(carriers?|enemy|kido|japs?|japanese)\b/.test(t))) {
    if (/\b(here|where you are|present position|current position|your station|this area|stay put)\b/.test(t)) { d.obj = { lat: u.lat, lon: u.lon }; d.objName = describePos(u); }
    else if (d.posture === 'strike') { const c = freshestCarriers(); if (c) { d.obj = { lat: c.lat, lon: c.lon }; d.objName = c.label.replace(/\?$/, ''); d.target = 'carriers'; } else return { posture: 'strike', needPlace: true, noCarriers: true }; }
    else return { posture: 'patrol', needPlace: true };
  }
  if (/\b(first|single|one) (good )?(sighting|contact|report)\b|launch when you see|free to launch|your discretion|own judgment/.test(t)) { d.auth = 'free'; got = true; }
  return got ? d : null;
}
function etaText(u, d) {
  const tgt = (isEscort(d.posture) && d.screenOf && US.find(x => x.id === d.screenOf)) || d.obj; // a task force merged away leaves nothing to follow
  const dist = gdist(u, tgt); const edge = d.posture === 'patrol' || d.posture === 'strike' ? Math.max(0, dist - d.r * 0.5) : dist;
  if (edge < 20) return 'We are there now.';
  const spd = d.posture === 'strike' ? Math.max(20, E.transitKn(u, d)) : E.transitKn(u, d); return `We should be there by ${when(T + edge / spd * 60, false)}.`;
}
let turn = Promise.resolve(); // one at a time: what he writes while somebody is thinking waits its turn
/** his answer is on its way: a small sign where it will come */
let asked = 0; function thinking(k) { clearSignals(k); const id = 'ask:' + ++asked, n = nameOf(k); if (!hears(k)) signal({ id, k, text: (n.who ? n.who + ' ' : '') + 'is thinking', busy: true, stay: true }); return id; }
/** his words to one person, and the answer */
async function say(k, txt, id, to) {
  post(k, 'me', txt); const typing = post(k, 'them', '…'); typing.typing = true; typingMsgs[k] = typing;
  let res; actCapture = null; const t0 = performance.now(); S.asking = true; // the clock runs at 1x while he thinks (ui/clock.js), so an order is not days old when it lands
  try { res = await brain.ask({ cmdrId: k, text: txt, history: threads[k].msgs.filter(m => !m.typing), ctx: brainCtx, to }); }
  catch (e) { res = { reply: 'Say again, Admiral. The signal was garbled.', usedAI: false }; }
  S.asking = false; delete typingMsgs[k]; typing.typing = false; typing.t = T; typing.n = ++seq; typing.text = (!res.usedAI && actCapture) ? actCapture : res.reply; if (given?.k === k && given.list.length > 1) typing.ords = given.list; given = null;
  glog('chat', { th: k, said: txt.slice(0, 400), reply: String(typing.text).slice(0, 600), ai: !!res.usedAI, tier: res.tier, hard: res.hard, why: res.why, sec: Math.round((performance.now() - t0) / 100) / 10, order: res.order ? String(res.order).slice(0, 300) : undefined }); // what the order tool actually did
  if (!res.usedAI) plainly(res.why); actCapture = null; dropSignal(hears(k) && id); typing.unread = !hears(k); call(typing, null, { reply: id });
  for (const m of threads[k].msgs) if (m.chips && m.answered) { m.unread = false; dropSignal(idOf(m)); goOn(m); } // he answered a question in his own words
  renderMsgs(); refreshUnread();
  if (!to?.passed) for (const p of res.pass || []) if (CMDRS[p.to]) await say(p.to, p.words, thinking(p.to), { passed: true }); // what he said that was for somebody else
}
$('#send').onclick = async () => {
  const typed = $('#say').value.trim(), A = addressed(typed);
  if (/^[@&]/.test(typed) && !A.to.length) { hint('No one answers to that name. Pick from the list'); setTimeout(() => hint(''), 4000); pickList(); return; }
  if (A.to.length) address(A.to[0]); $('#say').value = ''; pickOff(); syncComposer(); if (typed && !A.text) return; // a name on its own only turns to him
  if (only && !A.to.concat(S.openThread).every(k => k === only)) only = null;
  if (isSlim()) setPanel(false);
  if (A.text) { for (const k of A.to.length ? A.to : [S.openThread]) { const id = thinking(k); turn = turn.then(() => say(k, A.text, id, A.to.length > 1 ? A.to.map(k => nameOf(k).tag) : null)).catch(e => { dropSignal(id); console.warn(e); }); } return turn; }
  const k = S.openThread, u = curUnit();
  if (!u) return;
  const d = getDraft(u);
  post(k, 'me', `${u.short}: ${orderPhrase(d).replace(/^./, c => c.toUpperCase())}.`);
  setOrder(u, d, true); S.placing = false; hint('');
  const c = CMDRS[u.cmdr];
  let reply = `Understood. We'll ${orderPhrase(u.order)}. ${etaText(u, u.order)}`;
  if (c.trait === 'cautious' && u.fuel < 0.7 && u.order.posture !== 'return') reply += ` We have used a good part of our fuel, so I would rather not run far.`;
  const id = thinking(k); setTimeout(() => call(post(k, 'them', reply), `Under way for ${u.order.objName}. ${etaText(u, u.order)}`, { reply: id }), 700);
  delete drafts[u.id]; syncComposer();
};

/* ---------------- commander brain (AI chat with keyword fallback) ---------------- */
const typingMsgs = {}; let actCapture = null, capturing = false;
const brain = createBrain({
  getSample: async () => { if (hasKey()) return keySample(); for (let i = 0; i < 20 && !window.claude && (top !== window || /claude/.test(location.host)); i++) await new Promise(r => setTimeout(r, 250)); return window.claude ? await window.claude.use('sample') : null; },
  fallbackParse: (text, unitId) => { const u = US.find(x => x.id === unitId); return u ? parseOrder(text, u) : null; },
  onTyping: (k, t) => { const m = typingMsgs[k]; if (m && t) { m.text = t; renderMsgs(); } },
});
onKey(() => brain.reset());
let told = 0; const plainly = why => { if (window.claude || !why || told > (hasKey() ? 2 : 0)) return; told++; hint(hasKey() ? `Claude did not answer (${why.replace(/^\w+: /, '').slice(0, 90)}). The built-in order reader did.` : 'The built-in order reader answered. For real conversation, tap the date and pick Commanders’ chat'); setTimeout(() => hint(''), 9000); };
function pendingFor(k) { const m = threads[k].msgs.filter(m => m.chips && !m.answered).pop(); return m ? { m, text: m.text, choices: m.chips.map(c => c.label) } : null; }
const LEASH = { ask: 'tight', propose: 'judgment', free: 'free' }; // how much a commander does without asking
const yardDays = k => k.yardDays > 0 ? Math.max(1, Math.ceil(k.yardDays - (k.yard || 0) / 1440)) : undefined; // what the yard says is left
const brainCtx = {
  snapshot(k) {
    const c = CMDRS[k]; const u = c.unit ? US.find(x => x.id === c.unit) : null; const ref = u || HOME; const w = when();
    const pq = pendingFor(k);
    const unitSnap = u && {
      id: u.id, name: u.name, position: { lat: +u.lat.toFixed(2), lon: +u.lon.toFixed(2), described: u.inPort ? 'in port at ' + BASE[u.inPort].short : describePos(u) }, speedKnots: Math.round(u.speed), headingDeg: Math.round(u.hdg), fuelPct: Math.round(u.fuel * 100),
      carriers: u.carriers.map(x => ({ name: x.n, aircraft: x.ac, fighters: x.f, diveBombers: x.d, torpedoPlanes: x.t, status: x.dmg >= 2 ? 'sunk' : x.dmg ? 'damaged' : 'ok', yardDaysLeft: yardDays(x) })), fightersOnPatrol: Math.round(capOf(u)), capShare: u.capShare, strikeRadiusMiles: (R => ({ diveBombers: R.D, torpedoPlanes: R.T, fighters: R.F }))(rangesFor('us')),
      canLaunch: u.carriers.some(k => k.dmg < 1), launchNote: !u.carriers.length ? 'no carriers in this force' : u.carriers.some(k => k.dmg < 1) ? (u.inPort ? 'in port' : T - u.lastLaunch < 360 ? 'strike already flown recently; rearming' : (daylight(u.lon) ? 'can launch' : 'night: no strikes until dawn')) : (u.carriers.some(k => k.dmg === 1) ? 'carriers damaged: cannot launch until repaired' : 'no carriers left'),
      escorts: u.ships, ships: u.shipsArr.map(s => s.count ? `${s.count} ${s.name}` : s.name), homeBase: BASE[u.base] ? BASE[u.base].short : 'Pearl Harbor',
      lastRaid: u.order.raidBase ? BASE[u.order.raidBase].short : u.struckBase ? BASE[u.struckBase].short : undefined,
      order: { posture: u.order.posture, described: E.orderNow(u.order, u), toFollow: E.todoWords(u).replace(/^[.,] /, '') || undefined, raidStage: u.raid ? RAID_STAGE[u.raid.stage] : undefined, objectiveName: u.order.objName, lat: +u.order.obj.lat.toFixed(2), lon: +u.order.obj.lon.toFixed(2), radiusMiles: u.order.r, screenOf: u.order.screenOf || null, launches: 'you decide when to launch at enemy ships within your orders; no further word from the Admiral is needed' },
      initiative: { tight: 'asks before acting', judgment: 'proposes, then acts after 90 minutes without a reply', free: 'acts on his own and reports' }[u.leash], etaText: etaText(u, u.order), pendingQuestion: pq ? { text: pq.text, choices: pq.choices } : null,
      enemySearch: shadowNote(u) || 'not believed found by the enemy recently',
      strikesAirborne: strikes.filter(s => s.home === u.id).map(s => ({ name: s.name, aircraft: s.n, phase: s.phase === 'out' ? 'outbound' : s.phase === 'attack' ? 'attacking now' : 'returning' })),
    };
    return {
      time: `${w.day}, ${w.hm} Pearl Harbor time`, campaign: 'Pacific, 1942', localTimeAtUnit: String(Math.floor(localHour(ref.lon))).padStart(2, '0') + ':00', daylight: daylight(ref.lon),
      commander: { id: k, name: c.name, full: c.full, role: c.role, persona: c.persona, trait: (c.traits || [c.trait]).filter(Boolean).join(', ') || null, unitId: c.unit || null, unitName: u ? u.name : null, kind: c.kind || (c.unit ? 'fleet' : 'staff') },
      unit: unitSnap,
      otherUnits: US.filter(x => x !== u).map(x => ({ id: x.id, name: x.name, commander: CMDRS[x.cmdr].name, described: x.inPort ? 'in port at ' + BASE[x.inPort].short : describePos(x), distanceMiles: Math.round(gdist(ref, x)), bearingDeg: Math.round(gbear(ref, x)), carriers: x.carriers.map(y => ({ name: y.n, aircraft: y.ac, status: y.dmg >= 2 ? 'sunk' : y.dmg ? 'damaged' : 'ok', yardDaysLeft: yardDays(y) })), ships: x.shipsArr.filter(s => !s.sunk).map(s => s.count > 1 ? `${s.count} ${s.type === 'DD' ? 'destroyers' : s.name}` : s.name), shipTypes: c.kind === 'staff' ? x.shipsArr.filter(s => !s.sunk).map(s => ({ name: s.name, type: s.type, count: s.count || 1 })) : undefined, fuelPct: Math.round(x.fuel * 100), orders: orderPhrase(x.order, x) })),
      contacts: contacts.filter(x => hasVis(x) && (x.forecast ? T < x.until : T - x.t < 24 * 60)).map(x => ({ label: x.label, source: x.src, ageHours: x.forecast ? 0 : +((T - x.t) / 60).toFixed(1), lat: +x.lat.toFixed(1), lon: +x.lon.toFixed(1), distanceMiles: Math.round(gdist(ref, x)), bearingDeg: Math.round(gbear(ref, x)), uncertaintyMiles: Math.round(x.err + (x.forecast ? 0 : Math.min((T - x.t) / 60 * 8, 60))), note: x.forecast ? 'codebreaker forecast, not a sighting' : undefined })),
      strikes: strikes.map(s => ({ name: s.name, side: s.side === 'us' ? 'US' : 'Japanese', phase: s.phase === 'out' ? 'outbound' : s.phase === 'attack' ? 'attacking now' : 'returning' })),
      places: BASES.map(b => ({ name: b.short, owner: b.owner, lat: b.lat, lon: b.lon, airfield: b.airfield, port: b.port, fuelOil: b.fuel >= 2, aliases: PLACES[b.short].alias })).concat(Object.entries(ALLPLACES).filter(([, q]) => q.sea).map(([n, q]) => ({ name: n, owner: 'sea', lat: q.lat, lon: q.lon, aliases: q.alias || [] }))),
      bases: c.kind === 'staff' ? BASES.filter(friendly).filter(b => b.air.patrol + b.air.fighter + b.air.bomber + b.air.dive > 0 || b.pool.length).map(b => ({ name: b.short, owner: b.owner, patrolPlanes: b.air.patrol, fighters: b.air.fighter, bombers: b.air.bomber + b.air.dive, damaged: !!b.dmg, shipsWaiting: b.pool.map(s => s.name) })) : undefined,
      intel: c.kind === 'intel' ? hypoEstimates(false).map(e => ({ group: e.group, estimate: e.estimate, confidence: e.confidence })) : undefined,
      recent: news.slice(-12).map(n => `${dateTxt(n.t)}: ${n.text}`),
      pools: c.kind === 'staff' ? BASES.filter(b => friendly(b) && b.pool.length).map(b => ({ base: b.short, ships: b.pool.map(x => ({ name: x.name, type: x.type })) })) : undefined,
      priorities: c.kind === 'staff' ? priorities : undefined,
      areas: c.kind === 'staff' ? Object.keys(AREAS) : undefined,
      marines: c.kind === 'staff' ? E.marinesNow() : undefined,
      seabees: c.kind === 'staff' ? E.seabeesNow() : undefined,
    };
  },
  assignShips: (k, o) => E.assignShips(k, o),
  reorganize: (k, o) => E.reorganize(k, o),
  setPriorities: (k, o) => E.setPriorities(k, o),
  landMarines: place => E.landMarines(place),
  sendSeabees: o => E.sendSeabees(o),
  /** the Admiral's orders to a force: one order, or { orders: [...], add, ifs, initiative } (sim/orders.js). id: another force than k's own; its commander then answers for himself */
  issueOrder(k, o, id) {
    const u = US.find(x => x.id === (id || CMDRS[k].unit)); if (!u) return { ok: false, error: id ? `no task force called "${id}"; there are ${US.map(x => x.short).join(', ')}` : 'this commander commands no ships' };
    const plan = o.orders || o.ifs ? o : o.posture ? { orders: [o] } : {}, asks = LEASH[o.initiative], notes = asks && asks !== u.leash ? [asks === 'free' ? 'I act on my own judgment from here and report' : asks === 'tight' ? 'I ask you before anything outside my orders; when to launch within them stays my call' : 'I propose, and go ahead if I hear nothing'] : [];
    const only = asks && !plan.orders?.length && !plan.ifs?.length, r = only ? { ok: true } : E.giveOrders(u, plan); if (!r.ok) return r; if (asks) u.leash = asks;
    if (r.changed && !r.waits && u.order.posture === 'strike') { const bt = bestTarget(u); if (bt && !u.order.attackOrdered && !u.order.hunt) u.attackOn = bt.c.id; E.requestStrikeCheck(u); }
    if (!only) given = { k, list: listOf(u) }; delete drafts[u.id]; syncComposer(); const now = E.orderNow(u.order, u), end = E.todoEnds(u), risk = r.changed && !r.waits && u.order.posture === 'raid' ? E.raidWarning(u, BASE[u.order.raidBase]) : ''; notes.push(...(r.notes || []));
    const first = only ? '' : r.waits !== undefined ? now + (r.waits ? ` until we sail about ${dateTxt(r.waits)}` : '') : r.changed || r.added ? `${now}${end}. ${etaText(u, u.order)}` : `hold to present orders: ${now}${end}`;
    const summary = [first, only ? '' : E.todoNext(u), ...notes, risk].map(s => s.replace(/^[. ]+|[. ]+$/g, '')).filter(Boolean).join('. ') + '.'; // sentence by sentence
    if (u.cmdr !== k) call(post(u.cmdr, 'them', `Understood. We'll ${summary}`), u.inPort && !r.changed ? undefined : `${u.short}: ${now}.`);
    return { ok: true, summary, ...(u.cmdr !== k ? { answers: `${CMDRS[u.cmdr].name} (${u.short}) has the order and has acknowledged it himself` } : {}), ...(risk ? { warning: risk } : {}) };
  },
  answerPending(k, label) {
    const pq = pendingFor(k); if (!pq) return { ok: false, error: 'no question pending' };
    const ch = pq.m.chips.find(c => c.label.toLowerCase() === String(label).toLowerCase()); if (!ch) return { ok: false, error: 'choices are: ' + pq.choices.join(', ') };
    pq.m.answered = ch.label; capturing = true; actCapture = null; let out = null;
    try { out = ch.act(); } finally { capturing = false; }
    renderMsgs();
    return { ok: true, result: actCapture || (typeof out === 'string' ? out : null) || 'done' };
  },
  distance(from, to) {
    const a = E.findThing(from), b = E.findThing(to); if (!a || !b) return { error: `don't know where ${!a ? from : to} is` };
    return { miles: Math.round(gdist(a, b)), bearingDeg: Math.round(gbear(a, b)) };
  },
};
/** the button on a beach's label (view/pieces.js): the same order as a typed one, said and answered in the radio, with a card */
S.sendTo = (u, b) => {
  const k = u.cmdr, r = brainCtx.issueOrder(k, { posture: 'strike', defend: true, objective: { place: b.short } }); if (!r.ok) return r;
  post(k, 'me', `${u.short}: go to ${b.short} and cover our men there.`);
  call(post(k, 'them', `Understood. We'll ${r.summary}`), `Under way for ${b.short}. ${etaText(u, u.order)}`, { reply: thinking(k) }); return r;
};
/** a build ordered from a base's card: the card itself shows it at once, so nothing is said in the radio */
S.sendSeabees = (b, what) => E.sendSeabees({ to: b.id, what });
labelsEl.addEventListener('click', e => { const a = e.target.closest('a[data-k]'); if (a) { e.stopPropagation(); a.closest('.lbl').classList.remove('open'); write(a.dataset.k); return; }
  const w = e.target.closest('a[data-w]'); if (w) { e.stopPropagation(); address(w.dataset.w); w.closest('.lbl').classList.remove('open'); placing(true); syncComposer(); } }, true); // capture: runs before the label's own tap handler
/** the log as it is saved, and put back */
const saveThreads = skip => Object.fromEntries(Object.entries(threads).map(([k, th]) => [k, { msgs: th.msgs.filter(m => !m.typing && !skip(m)).slice(-80).map(({ from, text, t, t0, n, rep, sh, ords }) => ({ from, text, t, t0, n, ...(ords ? { ords } : {}), ...(rep ? { rep, sh } : {}) })) }]));
function loadThreads(o) { for (const [k, th] of Object.entries(o)) { threads[k] = { msgs: th.msgs.map(m => ({ ...m, k })) }; for (const m of th.msgs) seq = Math.max(seq, m.n || 0); } refreshUnread(); }
export { hint, threads, saveThreads, loadThreads, address, setPanel, refreshUnread, post, renderMsgs, showThread, updateMsg, report, drafts, curUnit, getDraft, draftChanged, syncComposer, parseOrder, etaText, brain, brainCtx };
