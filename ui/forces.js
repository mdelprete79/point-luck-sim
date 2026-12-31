// Point Luck: the forces at our bases, as the screens want them: what the engine says (forcesOf, reserveOf, sendForce, recallForce) with its words and numbers, what is being built and could be, and
// the two drawings, the shield and the signs (one function each: shield, sym). No screen here: ui/bases.js has those, view/pieces.js the labels on the chart.
import './boot.js';
import * as E from '../sim/engine.js';
import * as SEA from '../sim/seabees.js';
import * as RES from '../sim/forces.js';
import { parks } from '../sim/combat.js';
import { S } from './state.js';
import { buildChoices, startBuild as startSite, dayIn, crewsBusy, crewPips, pie, GOOD, listUI } from '../view/plots.js';

/** KINDS: what stands at a base; HIS: what he can send. Flak is only built */
export const KINDS = RES.FORCES, HIS = RES.HIS, NAME = { troops: 'Troops', fighters: 'Fighters', bombers: 'Bombers', flak: 'Flak' };
const STEP = { troops: RES.FP.men, fighters: RES.FP.fighters, bombers: RES.FP.heavy, flak: RES.FP.guns }, num = n => Math.round(n).toLocaleString('en-US'), up = s => s ? s[0].toUpperCase() + s.slice(1) : '';
export { num, up };
/** a base's name as it fits on the chart: "Shortland / Faisi / Buin" is Shortland */
export const nick = b => b.short.split(' / ')[0];

/* ---------------- the drawings ---------------- */
export const LEVEL = ['weak', 'middling', 'strong']; // for screen readers only: on the screen the colour says it, never a word (the owner's wish)
const EDGE = 'M20 2 36 7v14c0 11-8 18-16 22C12 39 4 32 4 21V7z';
/** a base's shield; level: 0 weak, 1 middling, 2 strong: the colour, and one, two or three chevrons with the next one faint, so that it reads without the colour too. Its size is the label's --big (view/pieces.js) */
export const shield = level => `<svg class="shd l${level}" viewBox="0 0 40 46" aria-hidden="true"><path class="f" d="${EDGE}"/>${[29.5, 23, 16.5].map((y, i) => `<path class="cv c${i + 1}" d="M12.500 ${y}l7.500-5.500 7.500 5.500"/>`).join('')}</svg>`;
const SYM = { patrol: '<path d="M10 2l1.300 3.500H19v2.200l-7.700.8-.4 5.500 2.600 1.300V17h-7v-1.700L9.100 14l-.4-5.500L1 7.700V5.500h7.700z"/>', troops: '<path d="M3 13c0-5 3-8 7-8s7 3 7 8zM2 13.500h16v2H2z"/>', fighters: '<path d="M10 2c1 0 1.500 1.500 1.500 4v1.500L18 9v2.500l-6.500-.5-.4 4 2.400 1.300V18h-7v-1.700L8.900 15l-.4-4L2 11.500V9l6.500-1.500V6C8.500 3.500 9 2 10 2z"/>',
  bombers: '<path d="M10 1.500c1 0 1.500 1.500 1.500 3.500v2.500L20 9v2l-8.500-.3-.4 4.300 3 1.300V18H5.900v-1.700l3-1.300-.4-4.300L0 11V9l8.500-1.500V5c0-2 .5-3.500 1.500-3.500zM4 6h1.600v5H4zm10.400 0H16v5h-1.600z"/>', flak: '<path d="M8.300 11 15.500 1.500l1.600 1.200L10.700 12zM5 11h8l1.500 4H18v2.500H2V15h1.500z"/>' };
/** the sign of a kind of force */
export const sym = k => `<svg class="sym" viewBox="0 0 20 20" aria-hidden="true">${SYM[k]}</svg>`;

/* ---------------- what is where ---------------- */
const book = new Map(); // base -> { f, at }
/** forcesOf, kept: the chart asks for every base again and again, and the engine looks around the whole ocean for each. now: no older than half a second (a card, a tip); ui/bases.js renews the others a few at a time */
export function forces(b, now) { const t = performance.now(), k = book.get(b.id); if (k && k.own === b.owner && t - k.at < (now ? 450 : 5000)) return k.f; let f = null; try { f = E.forcesOf(b); } catch (e) { console.warn(e); } book.set(b.id, { f, at: t, own: b.owner }); return f; }
const forget = b => { book.delete(b.id); };
/** how much is there, 0 to 1: the size of the shield */
export const bulk = f => Math.min(1, ((f.troops.n) / 1500 + f.fighters.n / 36 + f.bombers.n / 27 + f.flak.n / 16) / 7.4);
/** a Japanese base: what our side believes, in rough words, and how old that is. The engine's forcesOf gives beliefs only; nothing else about the place is read */
export function guess(f) { const p = f.fighters == null && f.bombers == null ? null : (f.fighters || 0) + (f.bombers || 0), g = f.troops; return `${p == null ? 'planes unknown' : p ? `about ${num(p)} planes` : 'no planes seen'}, ${g == null ? 'garrison unknown' : g ? `about ${num(g)} troops` : 'no troops seen'}`; }
export const seenTxt = d => d == null ? '' : d < 1 ? 'seen today' : d < 2 ? 'seen yesterday' : d > 21 ? `old report, ${Math.round(d)} days` : `seen ${Math.round(d)} days ago`;
/** the one line under a base's name: what it wants, or nothing at all. What it has least of among what could go there; a base that is strong, or out of Japan's reach (level null), wants nothing */
export function wants(b, f) { if (f.level == null || f.level === 2) return ''; const has = k => f[k].n + f[k].way, w = [['troops', has('troops') < 3 * RES.FP.men], ['fighters', f.fighters.cap && has('fighters') < f.fighters.cap / 2], ['bombers', f.bombers.ok && !has('bombers')], ['troops', true]].find(([k, y]) => y && fits(b, k)); return w ? `Needs ${w[0]}` : ''; }
/** can he send nothing there: a fight, another man's command */
export const shutTo = b => b.fight ? 'fight' : RES.theirs(b) ? 'theirs' : '';
/** can one more unit of a kind go there? By the engine's own rule (refuses in sim/forces.js), with what is on its way; the engine still has the last word, and says why not */
export function fits(b, k) { const f = forces(b); if (!f || b.fight || RES.theirs(b) || k === 'bombers' && f.bombers.ok === false) return false; const due = KINDS.flatMap(j => !f[j].way ? [] : j === 'troops' || j === 'flak' ? Array.from({ length: Math.round(f[j].way / f[j].step) }, () => ({ k: j, n: 1 })) : [{ k: j, n: f[j].way }]);
  return !RES.refuses(b, { k, n: f[k].step, ...(k === 'bombers' ? { a: f[k].step > RES.FP.heavy ? 'dive' : 'bomber' } : {}) }, due); }

/** the reserve: { n: units, L: [{ k, n: units, num: men, planes or guns }], next: { date, txt, back: on their way back from a base } or null, due } */
export function reserve() {
  const r = E.reserveOf(), of = k => r.num?.[k] ?? (r.have[k] || 0) * STEP[k], L = HIS.map(k => ({ k, n: r.have[k] || 0, num: of(k) })), day = x => typeof x === 'number' ? E.dateTxt(x) : x, first = (r.next || []).find(x => HIS.includes(x.k)), d0 = first && day(first.date), N = {};
  for (const x of r.next || []) if (HIS.includes(x.k) && day(x.date) === d0 && !x.back === !first.back) N[x.k] = (N[x.k] || 0) + (x.num ?? x.n * STEP[x.k]);
  return { n: L.reduce((a, x) => a + x.n, 0), L, next: d0 ? { date: d0, txt: many(N), N, back: !!first.back } : null, due: r.due == null ? null : day(r.due) };
}
export const some = (k, n) => `${num(n)} ${k === 'flak' ? 'flak' : k}`;
/** "1,500 troops, 18 fighters" */
export const many = N => KINDS.filter(k => N[k]).map(k => some(k, N[k])).join(', ');
/** one unit of a kind, as it goes to a base */
export const stepOf = (k, b) => forces(b || E.HOME)?.[k]?.step || STEP[k];
export function send(b, k) { const r = E.sendForce(b.id, k); forget(b); way.sig = null; return r; }
export function recall(b, k) { const r = E.recallForce(b.id, k); forget(b); way.sig = null; return r; }
const way = { sig: null, L: [], raw: [], at: 0 };
/** every unit on its way: [{ id, k, from, to: bases, back, t0, eta }], for the counters that travel (ui/forces-fx.js). Only the saved game has the days they arrive, and saving is no small thing: asked again when something has gone or come (sig: what the bases expect), and never more than twice a second */
export function onTheWay(sig) {
  const t = performance.now(); if (sig === way.sig || t - way.at < 500) return way.L; way.sig = sig; way.at = t; const L = {}; way.raw = E.save().forces?.way || [];
  for (const u of way.raw) { if (!HIS.includes(u.k)) continue; const b = E.BASE[u.to] || null, a = b ? E.HOME : E.BASE[u.not || u.from]; if (!a || a === b) continue; const id = [u.k, a.id, b?.id || 'home', Math.round(u.eta)].join('~'); L[id] ||= { id, k: u.k, from: a, to: b || E.HOME, back: !b, eta: u.eta - (b ? 0 : RES.FP.refit * 1440), t0: u.t0 ?? (b && u.sea || u.eta) - (b ? 0 : RES.FP.refit * 1440) - Math.max(1, RES.daysTo(E.HOME, b || a, u.k)) * 1440 }; }
  return way.L = Object.values(L);
}
/** can he still take his last order back at once: a unit sent (back: true) or taken away less than a day ago. The opposite key does it (undone in the engine) */
export const undoes = (b, k, back) => (way.raw || []).some(u => u.k === k && u.t0 != null && E.T - u.t0 < 1440 && (back ? u.to === b.id && u.by === 'us' : !u.to && u.from === b.id));
/** the day the last of a kind on its way reaches a base, "Jan 15" */
export const etaOf = (b, k) => { const L = way.L.filter(u => u.to === b && u.k === k && !u.back); return L.length ? dayIn(Math.max(0, (Math.max(...L.map(u => u.eta)) - E.T) / 1440), 1) : null; };

/* ---------------- building ---------------- */
/** damage in plain words, or '' : one step mends in three days (the engine's daily round) */
export function damage(b) { if (!(b.dmg > 0)) return ''; const d = Math.max(1, Math.ceil((b.dmg * 3 * 1440 - (E.T - (b.dmgT || 0))) / 1440)); return `${b.airfield ? b.dmg >= 2 ? 'Runway out of action' : 'Runway damaged' : 'Wharves damaged'}, ${days(d)}`; }
export const days = n => `${n} day${n === 1 ? '' : 's'}`;
const STEPS = { ramp: ['Seaplane base'], airfield: ['Airstrip', 'Bomber field', 'Shelters and taxiways', 'Second runway', 'Major air base'], port: ['Jetty', 'Wharf', 'Harbor works', 'Bigger harbor', 'Naval base'], fuel: ['Fuel dump', 'Fuel tanks', 'Tank farm', 'Bigger tank farm', 'Naval fuel depot'] }; // what the next step of a rating is called, by the rating it has
/** what the next step of a kind gives a base without sites, { good: in the few words of a list, row: what changes, for its own card, as gains() in view/plots.js gives it } */
const gives = (b, k) => { const n = (b[k] || 0) + 1, u = RES.FP.unload, YES = '&#10003;'; return k === 'ramp' ? { good: GOOD.ramp, row: ['Patrol planes to find enemy ships', '', 'up to 6'] } : k === 'airfield' ? { good: n === 1 ? GOOD.runway : n === RES.FP.runway ? 'Bombers can use it' : `Room for ${parks(n)} planes`, row: ['Room for planes', n > 1 ? parks(n - 1) : 0, parks(n)] }
  : k === 'port' ? { good: GOOD.wharf, row: ['1,500 troops land in', days(u[n - 1] || 1), u[n] ? days(u[n]) : 'a day'] } : n === 2 ? { good: GOOD.tanks, row: [GOOD.tanks, '', YES] } : n === 3 ? { good: GOOD.farm, row: [GOOD.farm, '', YES] } : { good: n === 1 ? 'A first store, not enough for ships yet' : 'More fuel for task forces', row: ['Fuel stored here', '', 'more'] }; };
/** what is being built at a base, what else could be, and who there is to do it: { on: [{ name, state: when it is ready, or why not, in words, tag: the same in a word or two, sub }], can: [{ name, when, sub: what it is good for, go: what startBuild takes }], the most useful first, wait: why nothing can start now,
 *  instead: one piece of work is in hand, and another would be built first }. Each of can is also a card of its own (siteHTML in view/plots.js), opened by its id. At a base of sites (view/plots.js) each is that site as sites() gives it. Elsewhere one piece of work is in hand at a time: a kind that is, is never offered again */
export function builds(b) {
  const on = [], can = [], best = SEA.nextKind(b, {}); if (b.fight) return { on, can };
  if (b.plots) { const id = best && SEA.plotFor(b, best)?.id, L = buildChoices(b); return { wait: crewsBusy(), on: L.filter(q => q.job).map(q => ({ ...q, state: short(q) })).sort((x, y) => (x.d ?? 999) - (y.d ?? 999)), can: L.filter(q => !q.job).map(q => ({ ...q, when: days(q.days), sub: q.good, go: { plot: q.id } })).sort((x, y) => (y.id === id) - (x.id === id)) }; }
  const W = E.worksAt(b), name = k => STEPS[k][Math.min(STEPS[k].length - 1, b[k] || 0)], len = (k, n) => Math.max(1, Math.ceil(SEA.stepDays(b, k) / (SEA.pace(b, n) || 1))), ready = d => `Ready ${dayIn(d, 1)}`, wait = crewsBusy();
  if (W) { const d = Math.max(1, Math.ceil(SEA.stepDays(b, W.k) * (1 - W.part) / (SEA.pace(b, W.n) || 1))); on.push({ name: name(W.k), stop: W.his, part: W.part, st: W.on ? 'on' : 'stopped', ...(W.on ? { state: ready(d), tag: dayIn(d, 1), sub: W.his ? '' : 'Your staff&rsquo;s choice' } : { state: 'Stopped by bomb damage', tag: 'stopped', sub: 'Resumes after repairs' }) }); }
  for (const k of SEA.openAt(b).sort((x, y) => (y === best) - (x === best))) if (k !== W?.k) { const d = len(k, 1), g = gives(b, k), n = name(k); can.push({ id: `k:${k}`, n, name: n, when: days(d), sub: g.good, go: { kind: k }, st: 'idle', part: 0, steps: [{ name: n, s: 'now' }], rows: [g.row], head: days(d), ready: wait && !W ? '' : `ready ${dayIn(d)}`, sub2: wait && !W ? wait : '', key: wait && !W ? null : { go: 1, label: 'Build' } }); }
  return { on, can, wait: on.length ? null : wait, instead: on.length > 0 };
}
const low = t => t[0].toLowerCase() + t.slice(1), short = q => q.d == null || q.st === 'stopped' ? q.head : `Ready ${/about/.test(q.head) ? 'about ' : ''}${dayIn(q.d, 1)}`;
/** the list of it, the same on the base's card and in the close view: what is being built, what could be. A tap on a choice opens its own card (data-x), never starts anything */
export function buildList(b, B) { const opt = (q, right, on, i) => `<button class="opt${on ? ' on' : ''}" data-x="${q.id}" data-v="1" data-f="${on ? 'o' + q.id : 'c' + i}"><b>${on ? pie(q.part, q.st === 'stopped') : ''}${q.name}</b><span>${right}</span>${q.sub ? `<small>${q.sub}</small>` : ''}</button>`, L = B.on;
  return `<div class="ch">${B.wait ? `<p>${B.wait}</p>` : L.length ? '' : '<p>Optional. Your staff builds otherwise.</p>'}${L.length ? '<em>Being built</em>' : ''}${L.map(j => j.id ? opt(j, j.state, 1) : `<div class="opt on"><b>${pie(j.part, j.st === 'stopped')}${j.name}</b><span>${j.state}</span>${j.sub ? `<small>${j.sub}</small>` : ''}${j.stop ? '<button class="key" data-stop="all" data-f="stop">Stop</button>' : ''}</div>`).join('')}` +
    `${B.can.length ? `<em>${!L.length ? 'Could build' : B.instead ? 'Or build this first' : 'Could also build'}${crewPips()}</em>` : ''}${B.can.map((c, i) => opt(c, c.when, 0, i)).join('')}</div>`; }
/** the foot line of a base's card, one job always: what is being built, or what could be: [words, small print] */
export const buildLine = B => { const j = B.on[0]; return j ? [`Building ${low(j.name)}`, j.state] : [`Build here`, B.wait ? `All ${E.beePool().all} crews busy` : up(B.can.slice(0, 3).map(c => low(c.name)).join(', ')) + (B.can.length > 3 ? '&hellip;' : '')]; };
/** the one place where a build is ordered from the card. { ok, error } */
export const startBuild = (b, go) => go.plot ? startSite(b, go.plot) : S.sendSeabees(b, go.kind);
listUI({ builds: b => E.friendly(b) ? builds(b) : { on: [], can: [] }, list: buildList, start: (b, go) => startBuild(b, go) });

/** the side view of a carrier, a battleship and a cruiser, as on the counters of the forces and on the card of a battle */
export const SIL = {
  CV: '<path d="M2 28 L198 28 L188 36 L14 36 Z"/><rect x="0" y="22" width="200" height="6"/><rect x="120" y="10" width="14" height="12"/><rect x="126" y="2" width="2" height="9"/>',
  BB: '<path d="M4 28 L196 28 L186 36 L16 36 Z"/><rect x="70" y="16" width="50" height="12"/><rect x="88" y="3" width="10" height="13"/><rect x="28" y="20" width="18" height="8"/><rect x="50" y="20" width="14" height="8"/><rect x="132" y="20" width="16" height="8"/><rect x="154" y="20" width="18" height="8"/>',
  CA: '<path d="M12 28 L188 28 L178 36 L22 36 Z"/><rect x="80" y="17" width="36" height="11"/><rect x="94" y="6" width="8" height="11"/><rect x="40" y="21" width="16" height="7"/><rect x="134" y="21" width="16" height="7"/>' };
export const hull = k => `<svg viewBox="0 0 200 40" fill="currentColor" aria-hidden="true">${SIL[k] || SIL.CA}</svg>`;
