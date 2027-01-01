// Point Luck: the simulation engine.
// Everything that decides what happens in the war lives here: the clock, the world state (task forces, Japanese groups,
// bases, contacts, strikes, news, theater priorities), what each side believes, the commanders' decisions, strikes and
// air combat, the Japanese planner, the calendar and saving. It never touches THREE, the DOM or `window`.
// Modules it drives: combat.js (every air attack), intel.js (each side's beliefs), decide.js (one decision model for
// US task forces, Japanese carrier groups and air bases, plus missions for idle task forces), jplanner.js (Japanese
// operations, itineraries and landings), nav.js (routes around land), geo.js (great circles, seeded randomness).
// The page talks to it through:
//   init(data, navGrid, options)  build the world (options: { seed, saved, hooks })
//   begin()                       first moves of a new campaign (timeline, search plan, the planner's first tick)
//   step(minutes, stopIf)         advance the clock in 5-minute ticks; stopIf() is checked after each tick
//   save() / load(state)          a plain object to persist, and back
//   commands: setOrder, setPriorities, assignShips, requestStrikeCheck, considerStrike, decideUS, mondayBrief (the opening brief)
//   state (live bindings) and helpers for snapshots: T, US, JP, BASE, BASES, contacts, strikes, news, priorities, ...
// and it reports back through hooks (see DEFAULT_HOOKS): messages, autosave, decision traces, and visual events keyed by id.
import { buildWorld, tOf, T0, ITIN, JP_JOIN, shipList, describeShips, carrierOf, cmdrId, lastName } from '../campaign.js';
import { lonE, rad, gdist, gbear, gdest, compass, makeRng, andList, DAWN, DUSK, flightH } from './geo.js';
import { createNav } from './nav.js';
import * as ground from './ground.js';
import * as SEA from './seabees.js';
import * as SU from './supply.js';
import * as F from './forces.js';
import * as C from './combat.js';
import * as B from './battle.js';
import * as intel from './intel.js';
import { woundOf, wreckOf, holdKn, partyOf, WRECKED } from './wound.js';
import { decide, raidDanger, planMissions, note, personalityOf, stationWords, routeWords, lendNm, W as DW } from './decide.js';
import { createOrders, RAID_AIMS, RAID_SIZES } from './orders.js';
import { makePlanner, PLANNED_BASES, GROUPS as PLANNED_GROUPS } from './jplanner.js';

/* ---------------- hooks: how the engine talks to the page ---------------- */
const NOOP = () => {};
const DEFAULT_HOOKS = {
  report: (k, text, chips, urgent, noPause) => ({ from: 'them', text, chips, t: T }), // a commander reports (may pause or toast); returns the message
  post: (k, from, text, chips) => ({ from, text, chips, t: T }), // a plain message in a thread; returns the message
  update: (msg, text, o) => { msg.text = text; msg.t = T; }, // (msg, text, { urgent, move }) a message rewritten in place: a running report, a proposal's outcome
  log: NOOP,              // (kind, data) playtest log
  autosave: NOOP,         // every six game hours
  onDay: NOOP,            // once a game day, before the day's planning
  onOrderChanged: NOOP,   // (unit) a task force's orders were replaced
  onCommanderAdded: NOOP, // (cmdrId) a new admiral needs a message thread
  onCommandChanged: NOOP, // (unit, oldCmdrId, newCmdrId) a task force changed hands
  onParted: NOOP,         // (from, to, picks) a crippled carrier and a few escorts are a group of their own from now on: the same ships, where they are
  onUnitAdded: NOOP,      // (unit) a new US task force; may return a promise (the formation news waits for it)
  onUnitRemoved: NOOP,    // (group) a Japanese group left the board
  onUnitChanged: NOOP,    // (unit) a US task force's ships changed (joined, transferred); its pieces are rebuilt
  onUSUnitRemoved: NOOP,  // (unit, into) a US task force was merged into another and its number retired
  onContact: NOOP,        // (contact) a new contact or codebreaker forecast
  onContactRemoved: NOOP, // (contact)
  onStrikeLaunched: NOOP, // (strike)
  onStrikeEnded: NOOP,    // (strike)
  onBaseOwnerChanged: NOOP, // (base)
  onAttack: NOOP,         // (strike, pass) a group begins its attack run, on ships or on a base worth showing (`shown`): strike.battle is the record of what happens and when (battle.js)
  onShipHit: NOOP,        // (hit) a carrier or battleship has been hit, as it happens
  onAttackEnd: NOOP,      // (strike, battle) the last group has drawn off
  onBattle: NOOP,         // ({ lat, lon, t }) where the latest fight happened
  onDecision: NOOP,       // (trace) a non-routine commander's decision: beliefs, options with score parts, choice, why
};
let hooks = { ...DEFAULT_HOOKS };
export function setHooks(h) { hooks = { ...DEFAULT_HOOKS, ...h }; }
const report = (k, text, chips, urgent, noPause, o) => hooks.report(k, text, chips, urgent, noPause, o); // o: { short: the line for the card on the chart, quiet: no card, the radio only }
const post = (k, from, text, chips) => hooks.post(k, from, text, chips);
const update = (msg, text, o = {}) => { if (msg) hooks.update(msg, text, o); };
const arrivalMsg = {};
// what happened, counted (for the regression runs; messages are folded, so their text is not a count)
export let stats = {};
const bump = (k, n = 1) => { stats[k] = (stats[k] || 0) + n; };
/* A task force's messages in action go into one running report, updated as sightings come in and strikes go out and come
   back: say() adds to it while it is live (or sends a plain report), action() opens one if needed. A raid keeps one report
   from the run-in to clearing the area. */
const ACTION_GAP = 6 * 60;
const hmNow = () => when(T).hm;
const actionLive = u => u.aar && u.aar.msg && (T - u.aar.last < ACTION_GAP || (u.raid && u.aar.raid === u.raid.startT));
function action(u, text, urgent = true, o) {
  if (actionLive(u)) return say(u, text, urgent, false, o);
  u.aar = { last: T, raid: u.raid ? u.raid.startT : null, lines: [`${hmNow()} ${text}`] };
  u.aar.msg = report(u.cmdr, u.aar.lines[0], null, urgent, false, o); return u.aar.msg;
}
// outside action, a task force's routine news (on station, shadowed, turning for home, in port) is one running log per sortie
function say(u, text, urgent = false, quiet = false, o = {}) {
  if (!actionLive(u)) {
    const so = u.sortie || (u.sortie = {}), L = so.log;
    if (L && L.msg) { L.lines.push(`${hmNow()} ${text}`); update(L.msg, L.lines.join('\n'), { urgent: urgent && !quiet, move: !quiet, ...o }); return L.msg; }
    so.log = { lines: [`${hmNow()} ${text}`] }; so.log.msg = report(u.cmdr, so.log.lines[0], null, urgent, false, { quiet, ...o }); return so.log.msg;
  }
  const a = u.aar; a.lines.push(`${hmNow()} ${text}`); a.last = T; if (u.raid && a.raid == null) a.raid = u.raid.startT;
  update(a.msg, a.lines.join('\n'), { urgent: urgent && !quiet, move: !quiet, ...o }); return a.msg; // quiet: written in, not called out
}
/* ---------------- state ---------------- */
export let rnd = makeRng(1);
export let T = 8 * 60; // minutes since Jan 1 1942 00:00 Pearl Harbor time
export let W, BASE, BASES, PLACES, NAMED, ALLPLACES, CMDRS, US, JP, HOME;
export let contacts = [];  // {id, ref, lat, lon, err, t, label, src, course, spd}
export let strikes = [];   // {id, side, from, target, lat, lon, aim, n, bomb, esc, phase, ...}
export let news = [];      // {t, text} recent events for the staff and the brief
export let proposals = []; // open recommendations waiting for Nimitz
export let priorities = []; // theater priorities [{ area, aim }]
export let hulks = [];    // ships sunk at anchor in a port: they rest on the bottom there for the rest of the year (the close-up view notes where each lay)
export let wrecks = [];    // carriers that will not be saved, each with the escorts that stay by her (sim/wound.js)
export let transit = [];   // ships sailing to join a task force
export let usBook = intel.makeBook('us'), jpBook = intel.makeBook('jp'); // what each side believes about the other
let salt = 0;
let planner = null, landings = [], hypoSeen = {}, hypoMsg = {}, lossWatch = [], strat = { seen: null, pending: null, aimT: null }; // strat: the Japanese aim HYPO has read, and one it is about to // lossWatch: Japanese ships our flyers claim hit, for HYPO to confirm or correct // the Japanese planner, its landings still to come, what HYPO has already reported
export let operations = []; // the planner's operations (for HYPO and the playtest log)
let cid = 0, sid = 0, tlIdx = 0, nextTF = 16;
let groundMsg = {}, marines = newMarines(), verdict = false; // the landing fights' running reports (a base's fight is on the base), the Marines waiting or at sea, and whether the year has been summed up
let forces = newForces(); let bees = { units: [], sites: {}, plan: [] }; // the Seabee crews, what they are building, and the staff's plan for them
let deferred = [], jpPending = [], pendingAir = {}, invSched = new Set();
export let findPath, clearPath, nearestWater, openWater, seaRoom;
let _data = null, _nav = null, _opts = {};

/* ---------------- building the world ---------------- */
const legOf = L => ({ ...L, depT: tOf(L.dep), arrT: tOf(L.arr), pos: Array.isArray(L.to) ? { lat: L.to[0], lon: L.to[1] } : (BASE[L.to].sea || { lat: BASE[L.to].lat, lon: BASE[L.to].lon }) });
function initUS(u) { u.speed = 0; u.hdg = 90; u.wander = null; u.lastLaunch = -1e9; u.auth = 'ask'; u.leash = 'judgment'; u.ledger = {}; u.targetRef = null; }
const setPlaceSide = b => { PLACES[b.short].side = b.owner === 'jp' ? 'jp' : 'us'; };

export function init(data, navGrid, opts = {}) {
  _data = data; _nav = navGrid; _opts = opts; setHooks(opts.hooks || {});
  const seed0 = opts.seed != null ? opts.seed : Date.now() % 2147483647;
  rnd = makeRng(seed0); salt = opts.saved?.salt ?? seed0; // salt: each campaign's commanders have their own hunches (decide.js)
  W = buildWorld(structuredClone(data));
  ({ BASE, PLACES, NAMED, CMDRS, US, JP } = W); BASES = W.bases; for (const b of BASES) { b.jan = { airfield: b.airfield || 0, port: b.port || 0, fuel: b.fuel || 0 }; if (SEA.PLOTS[b.id]) { b.plots = SEA.PLOTS[b.id]; b.built = {}; b.jobs = []; SEA.fitPlots(b); b.radar = SEA.got(b, 'radar'); } b.top = SEA.topOf(b); campTick(b); } // read before a save's ratings are laid over January's
  ALLPLACES = { ...PLACES, ...NAMED }; HOME = BASE.pearl;
  for (const g of JP) { g.state = 'itin'; g.lastSeen = -1e9; g.itin = []; } // the planner writes every itinerary
  for (const u of US) { initUS(u); if (u.order.posture === 'return' && gdist(u, BASE[u.order.base]) < 25) u.inPort = u.order.base; }
  T = 8 * 60; _resume = null; stats = {}; sightMsg = null; baseHitMsg = {}; contacts = []; strikes = []; news = []; proposals = []; priorities = []; transit = []; wrecks = []; hulks = []; usBook = intel.makeBook('us'); jpBook = intel.makeBook('jp');
  cid = 0; sid = 0; tlIdx = 0; nextTF = 16; deferred = []; jpPending = []; pendingAir = {}; invSched = new Set(); landings = []; operations = []; hypoSeen = {}; hypoMsg = {}; lossWatch = []; strat = { seen: null, pending: null, aimT: null }; elsewhere = { falls: [], raids: {} }; groundMsg = {}; marines = newMarines(); verdict = false; bees = newBees(); forces = newForces(); forcesPlan = F.planOf(BASES, data.reinforcements || [], tOf); // before a save's garrisons are laid over January's
  planner = makePlanner({ rnd, tOf, bases: data.bases, templates: data.jp_operations || [], historical: ITIN });
  for (const b of BASES) b.air0 = { ...b.air };
  const S = opts.saved;
  if (S) { // a saved campaign: units, groups and bases as they were
    T = S.T; Object.assign(CMDRS, S.cmdrs); if (S.seed) rnd.setState(S.seed);
    US.length = 0; for (const su of S.us) { const u = { ...su }; initUS(u); Object.assign(u, su); US.push(u); }
    for (let i = JP.length; i--;) if (!S.jp.some(q => q.id === JP[i].id)) JP.splice(i, 1); // a group the save knows nothing of came with a later version: its ships are still in the group they were split from
    for (const sg of S.jp) { let g = JP.find(x => x.id === sg.id); if (!g) { g = { itin: [] }; JP.push(g); } Object.assign(g, sg); if (sg.itinRaw) g.itin = sg.itinRaw; delete g.itinRaw; if (g.invKey) g.apN ??= (g.shipsArr.find(x => x.type === 'AP') || {}).count || 1; /* a convoy saved before it carried the number that sailed */ for (const i of sg.warned || []) if (g.itin[i]) g.itin[i].warned = true; }
    for (const sb of S.bases) { const b = BASE[sb.id]; delete b.landT; Object.assign(b, sb); if (!b.airfield) for (const k of ['fighter', 'bomber', 'dive']) for (const a of [b.air, b.air0]) if (a?.[k]) a[k] = 0; } // (saves from before January 2027: planes with wheels sent to a place without a runway)
  }
  for (const b of BASES) setPlaceSide(b);
  for (const x of [...US, ...JP]) for (const k of x.carriers || []) C.normalizeCarrier(k);
  if (S) for (const x of [...US, ...JP]) for (const k of x.carriers || []) if (k.dmg >= 2 && k.lostT == null) k.lostT = -1e9; // lost before this was tracked: long gone
  ({ findPath, clearPath, nearestWater, openWater, seaRoom } = createNav(navGrid));
  // anchorages: every base gets a point in open water for ships to steer to
  for (const b of BASES) { const w = nearestWater(b); b.sea = { lat: w.lat, lon: w.lon }; }
  for (const g of JP) { for (const L of g.itin) if (!Array.isArray(L.to)) { const b = BASE[L.to]; L.pos = g.invasion === L.to && b.beach ? { lat: b.beach[0], lon: b.beach[1] } : b.sea; } /* a landing goes to its beach */ const b = BASE[g.base]; if (b && gdist(g, b) < 5) { g.lat = b.sea.lat; g.lon = b.sea.lon; } }
  for (const u of US) if (u.inPort) { const b = BASE[u.inPort]; u.lat = b.sea.lat; u.lon = b.sea.lon; }
  if (S) { // ...and the calendar, contacts and plans
    tlIdx = S.tlIdx; nextTF = S.nextTF; cid = S.cid; sid = S.sid; news.push(...S.news); deferred.push(...S.deferred); jpPending.push(...S.jpPending); Object.assign(pendingAir, S.pendingAir); W.spareAdm = S.spareAdm; W.gone = S.gone || []; W.garrT = S.garrT;
    for (const c of S.contacts) contacts.push(c);
    for (const k of S.invSched || []) invSched.add(k); for (const [i, inv, can, land] of S.tl || []) Object.assign(W.timeline[i], { inv, cancelled: can, landed: land });
    priorities = S.priorities || []; transit.push(...(S.transit || [])); wrecks = S.wrecks || []; hulks = S.hulks || [];
    if (S.planner) planner.load(S.planner); landings = S.landings || []; hypoSeen = S.hypoSeen || {}; lossWatch = S.lossWatch || []; strat = S.strat || strat; elsewhere = S.elsewhere || elsewhere; marines = S.marines || marines; verdict = !!S.verdict; bees = loadBees(S.bees); loadPlots(); forces = S.forces ? structuredClone(S.forces) : lateForces(S.guns);
    if (S.usBook) usBook = intel.load(S.usBook); if (S.jpBook) jpBook = intel.load(S.jpBook);
    for (const s of S.strikes || []) strikes.push(loadStrike(s));
    _resume = { proposals: S.proposals || [] };
  }
  bees.plan = SEA.planOf(BASES, tOf);
}
// the opening moves of a new campaign
export function begin() { processTimeline(); dailySearchPlan(); planTick(); refreshBaseIntel(); }

/* ---------------- time, daylight and places ---------------- */
const WD = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const dOf = t => new Date(T0 + t * 60000);
const wdOf = t => (dOf(t).getUTCDay() + 6) % 7;
function when(t = T, long = true) {
  const d = dOf(t); const hm = String(d.getUTCHours()).padStart(2, '0') + ':' + String(d.getUTCMinutes()).padStart(2, '0');
  if (long) return { day: `${WD[wdOf(t)]}, ${MON[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`, hm };
  const day = Math.floor(t / 1440), now = Math.floor(T / 1440);
  if (day === now) return hm;
  if (Math.abs(day - now) < 6) return `${WD[wdOf(t)].slice(0, 3)} ${hm}`;
  return `${MON[d.getUTCMonth()].slice(0, 3)} ${d.getUTCDate()}`;
}
const dateTxt = t => { const d = dOf(t); return `${MON[d.getUTCMonth()]} ${d.getUTCDate()}`; };
const localHour = lon => ((T / 60 + (lonE(lon) - 202.5) / 15) % 24 + 24) % 24;
const daylight = lon => { const h = localHour(lon); return h >= DAWN && h < DUSK; }; // the same day the decision model plans by
function describePos(p) {
  let best = null, bd = 1e9;
  for (const [n, q] of Object.entries(ALLPLACES)) { if (q.sea) continue; const d = gdist(q, p); if (d < bd) { bd = d; best = n; } }
  if (bd < 25) return best;
  let mb = null, md = 1e9; for (const [n, q] of Object.entries(ALLPLACES)) { if (!q.major) continue; const d = gdist(q, p); if (d < md) { md = d; mb = n; } }
  if (bd < 200 || md > 900) return `${Math.round(bd / 10) * 10} miles ${compass(gbear(ALLPLACES[best], p))} of ${best}`;
  return `${Math.round(md / 10) * 10} miles ${compass(gbear(ALLPLACES[mb], p))} of ${mb}`;
}
const friendly = b => b.owner === 'us' || b.owner === 'allied';
function nearestBase(p, test) { let best = null, bd = 1e9; for (const b of BASES) if (test(b)) { const d = gdist(p, b); if (d < bd) { bd = d; best = b; } } return best; }
const atBase = (p, b) => b && gdist(p, b) < 25;

/* ---------------- movement by sea ---------------- */
// move a ship or group toward a target by sea; returns true on arrival
// the way a force goes from a to b: round the land, and round every base in enemy hands (reefs, mines and guns: nobody steams through the other side's anchorage)
const BERTH = 40; export const pathFor = (us, a, b) => findPath(a, b, BASES.filter(x => (x.owner === 'jp') === us).map(x => ({ lat: x.lat, lon: x.lon, r: BERTH })));
// Two forces bound the same way never steam through each other: the junior (the later in its side's list) keeps CLEAR miles from the senior, on whichever side he is, or drops astern where there is no room abeam.
// Not in the approaches to a port, and not between forces ordered to join up
const CLEAR = 6;
function crowdedBy(o) {
  const L = US.includes(o) ? US : JP, n = L.indexOf(o); let near = null, nd = CLEAR; if (o.inPort) return null;
  for (let i = 0; i < n; i++) { const p = L[i]; if (p.inPort || o.order?.mergeInto === p.id || p.order?.mergeInto === o.id) continue; const d = gdist(o, p); if (d < nd) { nd = d; near = p; } }
  return near && !BASES.some(b => gdist(b.sea || b, o) < 20) ? { p: near, d: nd, odd: n % 2 } : null;
}
function navMove(o, tgt, kn, dt) {
  if (o.fuel != null && o.fuel < 0.03) kn = Math.min(kn, 8); // nearly dry: economical speed only
  const key = Math.round(tgt.lat * 20) + ',' + Math.round(tgt.lon * 20);
  if (!o.nav || o.nav.key !== key && (gdist(o.nav.goal, tgt) > 20 || T - o.nav.t > 60) || T - o.nav.t > 1440 /* a base may have changed hands */) o.nav = { key, goal: { lat: tgt.lat, lon: tgt.lon }, t: T, path: pathFor(US.includes(o), o, tgt) };
  const path = o.nav.path;
  const by = crowdedBy(o); while (path.length > 1 && gdist(o, path[0]) < (by ? CLEAR + 3 : 3)) path.shift();
  const wp = path.length > 1 ? path[0] : tgt;
  if (by) { if (path.length <= 1 && gdist(o, tgt) < CLEAR + 1) { o.speed = 0; return true; } // the senior has the spot itself
    const b = gbear(o, wp), s = by.d < 0.3 ? (by.odd ? 1 : -1) : Math.sin((gbear(by.p, o) - b) * Math.PI / 180) >= 0 ? 1 : -1, side = [s, -s].find(k => clearPath(o, gdest(o, b + 90 * k, CLEAR)));
    if (side) { moveToward(o, gdest(o, b + side * 45 * (1 - by.d / CLEAR), kn * dt / 60 + 1), kn, dt); return false; } }
  const arrived = moveToward(o, wp, kn, dt);
  return arrived && path.length <= 1;
}
// straight-line steaming (and flying) toward a point; returns true on arrival
const ATTACK_NM = 17; // where a strike's attack run begins (the attack picture's planes start 32 km out)
const SEARCH_OUT = 0.92; // share of the radius a strike that finds nothing may fly out to while searching (the rest is the reserve for the flight home)
function moveToward(o, tgt, kn, dt) {
  const d = gdist(o, tgt); if (d < 0.5) { o.speed = 0; return true; }
  if (o.carriers) kn = Math.min(kn, holdKn(o, T)); // nobody leaves a carrier that is being saved
  const step = Math.min(d, kn * dt / 60); const b = gbear(o, tgt); const p = gdest(o, b, step);
  o.lat = p.lat; o.lon = p.lon; o.speed = kn; o.hdg = b; return step >= d;
}
/* ---------------- routes: the way a task force goes on a long passage (chosen in sim/decide.js) ---------------- */
// the far goal of the present orders, if the passage is long enough to plan: raids up to their approach point, strikes, patrols, returns
function transitGoal(u) {
  const o = u.order, R = u.raid;
  if (o.posture === 'raid') { const b = BASE[o.raidBase]; if (!b || (R && R.stage !== 'approach')) return null; return gdist(u, b) > 450 ? { goal: { lat: b.lat, lon: b.lon }, name: b.short, A: 380, kind: 'raid' } : null; }
  if ((o.posture === 'strike' || o.posture === 'patrol') && o.obj) return gdist(u, o.obj) > (o.r || 150) + 300 ? { goal: { ...o.obj }, name: o.objName || describePos(o.obj), A: Math.max(250, o.r || 150), kind: o.posture } : null;
  if (o.posture === 'return') { const b = BASE[o.base] || HOME; return !u.inPort && gdist(u, b) > 500 ? { goal: { lat: b.lat, lon: b.lon }, name: b.short, A: 250, kind: 'return' } : null; }
  return null;
}
const routeFor = (u, g) => u.route && g && gdist(u.route.goal, g.goal) <= 40 ? u.route : null;
// the next point to steer for: the route's next waypoint while it lasts, else the target itself
function routeTarget(u, target, goal = target) {
  const r = u.route; if (!r || gdist(r.goal, goal) > 40) return target;
  while (r.wps.length && gdist(u, r.wps[0]) < 25) r.wps.shift();
  return r.wps.length ? r.wps[0] : target;
}
// the route view a decision needs, when a plan is due: none held for this goal, twelve hours since the last look, or news
function routeView(u, event) {
  const g = transitGoal(u); if (!g) return null;
  const cur = routeFor(u, g);
  if (cur && T - cur.t < 720 && (event === 'hourly' || event === 'order')) return null;
  const o = u.order;
  return { ...g, goalName: g.name, approach: Number.isFinite(o.approach) ? o.approach : null, via: o.via ? { name: o.via.name, pos: { lat: o.via.lat, lon: o.via.lon } } : null,
    current: cur ? { key: cur.key, wps: cur.wps.map(p => ({ ...p })), brg: cur.brg } : null, nav: (a, b) => pathFor(true, a, b), describe: describePos, tracks: intel.view(usBook, u, T, Math.max(2600, gdist(u, g.goal) + 600)),
    ports: BASES.filter(b => friendly(b) && (b.port >= 1 || b.airfield >= 1)).map(b => ({ name: b.short, pos: { lat: b.lat, lon: b.lon } })) }; // our own bases: ground truth is ours to know
}
// a decision looked at the route: keep the one chosen, or (carrying on) hold the straight one so it is not looked at again for a while
function settleRoute(u, rv, o) {
  if (!rv) return;
  const g = transitGoal(u); if (!g || gdist(g.goal, rv.goal) > 40) return; // the decision changed the orders: that order planned its own
  if (o.do?.route) return;
  const cur = routeFor(u, rv); if (cur) { cur.t = T; return; }
  u.route = { key: 'direct', wps: [], brg: gbear(rv.goal, u), goal: { ...rv.goal }, t: T, words: routeWords({ key: 'direct', wps: [], brg: gbear(rv.goal, u), goalName: rv.goalName }, describePos) };
}
function setRoute(u, r) {
  u.route = { key: r.key, wps: r.wps.map(p => seaRoom(p)), brg: r.brg, goal: { ...r.goal }, t: T, words: r.words };
  if (u.raid && u.raid.stage === 'approach' && gdist(r.goal, BASE[u.raid.base]) <= 40) { u.raid.brg = r.brg; u.raid.ap = null; }
}
/* ---------------- keeping station: never idle at sea ---------------- */
// a carrier force on station steams legs about its point: into the wind (the easterly trades, so east) and back. With planes
// aloft or a launch coming, the into-the-wind legs run at about 25 knots for launching and recovering; otherwise 15. Net drift is nil.
// steaming legs around a station point reach up to 20 nm out: a force on its legs is only sent back from beyond 30 nm
const onLegs = (u, c) => !!(u.legs && gdist(u.legs.c, c) < 30);
function keepStation(u, c, dt) {
  const air = strikes.some(s => s.home === u.id && s.side === 'us') || !!u.pendingLaunch || !!u.recheck;
  const L = u.legs && gdist(u.legs.c, c) < 30 ? u.legs : (u.legs = { c: { lat: c.lat, lon: c.lon }, into: true });
  const tgt = seaRoom(gdest(c, L.into ? 90 : 270, L.into ? (air ? 20 : 12) : (air ? 8 : 12))), kn = L.into ? (air ? 25 : 15) : (air ? 20 : 15);
  if (navMove(u, tgt, kn, dt) || gdist(u, tgt) < 2) L.into = !L.into;
}
/* ---------------- a station inside a strike or patrol zone (chosen in sim/decide.js) ---------------- */
// the zone needs a chosen station when it holds an enemy base or believed enemy forces: sitting at its centre may mean the enemy's harbour
const ashoreAt = p => BASES.some(b => gdist(b, p) < 40); // orders about a place on land
function zoneView(u, event) {
  const o = u.order; if (!(o.posture === 'strike' || o.posture === 'patrol') || !o.obj || u.attackOn) return null;
  const r = o.r || 150, c = o.obj;
  if (gdist(u, c) > r + 600) return null;
  const tracks = intel.view(usBook, c, T, r + 700);
  // something to place ourselves against: a base in the area, a contact near it, or carriers or landings HYPO expects there within two days
  const hot = tracks.some(x => (x.kind === 'base' && x.d <= r + 30) || (!x.forecast && x.kind !== 'base' && x.d <= r + 100)
    || (x.forecast && ['carriers', 'transports'].includes(x.kind) && x.d <= r + 400 && x.t - T < 2 * 1440 && T <= (x.until ?? x.t + 720)));
  if (!hot && !ashoreAt(c)) { u.zoneSt = null; return null; } // a place on land always needs one: its middle is a harbour or a beach, no place for carriers
  const cur = u.zoneSt && gdist(u.zoneSt.c, c) < 20 && u.zoneSt.r === r ? u.zoneSt : null;
  if (cur && T - cur.t < 360 && event === 'hourly') return null;
  return { c: { lat: c.lat, lon: c.lon }, r, name: o.objName, current: cur ? { key: cur.key, pos: cur.pos } : null, tracks, describe: describePos, ashore: ashoreAt(c), sea: seaRoom };
}
function settleZone(u, zv, o) {
  if (!zv) return;
  if (o.do?.zone) return;
  if (u.zoneSt && gdist(u.zoneSt.c, zv.c) < 20) u.zoneSt.t = T;
  else if (!zv.ashore) u.zoneSt = { key: 'c0', pos: { ...zv.c }, c: { ...zv.c }, r: zv.r, t: T, words: `at ${zv.name}` }; // the centre, held for a while
}
/* ---------------- a force under air attack: her captains are busy; she makes good a slow average along her course until it is over ---------------- */
const fighting = o => !!(o && o.fight && T < o.fight.until);
const bombsFalling = o => !!(o && o.fight && T < (o.fight.last ?? o.fight.until)); // another strike may begin its run once the last bomb of the one before is down
function fightAI(o, dt) {
  const f = o.fight; if (f.kn > 0) { const p = gdest(o, f.hdg, f.kn * dt / 60); o.lat = p.lat; o.lon = p.lon; } o.hdg = f.hdg; o.speed = f.kn;
  if (o.fuel != null) o.fuel = Math.max(0, o.fuel - dt / 60 * 22 * 0.00011);
}
/* ---------------- US task forces ---------------- */
// a carrier flying planes off or landing them on steams into the wind (the trades: east) at 25 knots until it is done, whatever her orders;
// both sides, and not toward a shore
function intoWind(o, dt) {
  if (o.inPort || !(o.carriers || []).some(k => k.dmg < 1 && (T - (k.launchT ?? -1e9) < 8 || k.back && T - k.back.at < Math.min(17, 2 + (k.back.f + k.back.d + k.back.t) * 0.42))) || holdKn(o, T) < 25) return false;
  const ahead = gdest(o, 90, 8); if (gdist(openWater(ahead), ahead) > 1) return false;
  const kn = Math.min(25, o.fast || 25), p = gdest(o, 90, kn * dt / 60); o.lat = p.lat; o.lon = p.lon; o.hdg = 90; o.speed = kn; if (o.fuel != null) o.fuel = Math.max(0, o.fuel - dt / 60 * kn * 0.00011); return true;
}
function usAI(u, dt) {
  if (fighting(u)) return fightAI(u, dt); if (intoWind(u, dt)) return;
  const o = u.order;
  if (o.posture === 'return') {
    const b = BASE[o.base] || HOME;
    if (navMove(u, routeTarget(u, b.sea || b, b), transitKn(u), dt) && !(u.route && routeFor(u, { goal: b }) && u.route.wps.length)) { u.speed = 0; if (!u.inPort) { u.portSince = T; u.mission = null; u.shadow = null; say(u, `${u.short} is in at ${b.short}. Fuel ${Math.round(u.fuel * 100)}%${u.carriers.some(k => k.dmg < 2) ? `, ${u.carriers.filter(k => k.dmg < 2).reduce((a, k) => a + k.ac, 0)} planes aboard` : ''}${u.carriers.some(k => k.dmg === 1) ? '; the yard will look at the damage' : ''}${noFuel(u, b)}.`, false); u.sortie = {}; } u.inPort = b.id; inPortCare(u, b, dt); } else u.inPort = null;
  } else if (u.steer && T < u.steer.until && !(o.posture === 'raid' && u.raid && u.raid.stage !== 'strike')) {
    u.inPort = null; steerAI(u, dt);
  } else if (o.posture === 'raid') {
    u.inPort = null;
    if (!u.raid || u.raid.base !== o.raidBase) u.raid = newRaid(u, o.raidBase);
    raidAI(u, dt);
  } else {
    u.inPort = null;
    if ((o.posture === 'screen' || o.posture === 'support') && o.screenOf) {
      const t = US.find(x => x.id === o.screenOf), S = o.posture === 'support' && u.support;
      if (t && t !== u && t.inPort) { setOrder(u, { posture: 'return', base: t.inPort }); return; } // she has gone in: we follow her in, and are free for new orders when fuelled
      if (!t || t === u || ((t.order.posture === 'screen' || t.order.posture === 'support') && t.order.screenOf === u.id)) { o.posture = 'patrol'; o.obj = { lat: u.lat, lon: u.lon }; o.objName = describePos(u); o.r = 60; delete o.screenOf; }
      else { const st = S ? seaRoom(gdest(t, ((S.axis ?? t.hdg) + S.rel + 360) % 360, S.d)) : gdest(t, (t.hdg + 180) % 360, 15); if (gdist(u, st) > (S ? 8 : 4)) navMove(u, st, Math.min(u.fast, Math.max(t.speed + 6, 14)), dt); else { u.speed = t.speed; u.hdg = t.hdg; if (t.speed < 2) u.speed = 0; } }
    } else {
      let goal = null, kn = o.posture === 'strike' ? (o.speed ? (o.speed === 'economy' ? transitKn(u) : Math.max(transitKn(u), 20)) : 20) : transitKn(u);
      const zs = !goal && u.zoneSt && gdist(u.zoneSt.c, o.obj) < 20 ? u.zoneSt : null;
      if (zs) { // a chosen station inside the zone: get there, then keep station
        if (gdist(u, zs.pos) > (onLegs(u, zs.pos) ? 30 : 15)) navMove(u, routeTarget(u, zs.pos, o.obj), gdist(u, o.obj) > (o.r || 150) + 100 ? transitKn(u) : 18, dt); else keepStation(u, zs.pos, dt);
        u.fuel = Math.max(0, u.fuel - dt / 60 * u.speed * 0.00011); return;
      }
      if (!goal) {
        const dObj = gdist(u, o.obj), so = u.sortie || (u.sortie = {});
        if (dObj <= o.r * 0.8 && !so.onStation && o.posture === 'patrol' && o.objName) { so.onStation = T; say(u, `On station ${/^\d/.test(o.objName) ? o.objName : 'off ' + o.objName}.`, false, true); }
        if (dObj > o.r * 0.8) goal = routeTarget(u, o.obj);
        else { if (!u.wander || gdist(u, u.wander) < 8 || T > u.wanderT) { u.wander = seaRoom(ashoreAt(o.obj) ? gdest(o.obj, gbear(o.obj, u) + (rnd() - 0.5) * 60, o.r * (0.5 + rnd() * 0.3)) : gdest(o.obj, rnd() * 360, rnd() * o.r * 0.6)); u.wanderT = T + 240; } goal = u.wander; kn = 12; }
      }
      navMove(u, goal, kn, dt);
    }
  }
  u.fuel = Math.max(0, u.fuel - dt / 60 * u.speed * 0.00011);
}
// a temporary manoeuvre a commander chose: steer = { to, kn, until, closeTo?, target? (a track id to close on) }
function steerAI(u, dt, book = usBook) {
  const st = u.steer; let to = st.to;
  if (st.target) { const tr = book.tracks.find(x => x.id === st.target); if (tr) to = tr.pos; }
  if (st.closeTo != null) { if (gdist(u, to) <= st.closeTo + 5) { u.steer = null; u.speed = Math.min(u.speed, 12); return; } to = gdest(to, gbear(to, u), st.closeTo); }
  if (navMove(u, openWater(to), st.kn, dt)) u.steer = null;
}
function inPortCare(u, b, dt) {
  if (b.fuel >= 2) u.fuel = Math.min(1, u.fuel + dt / 1440 * (b.fuel >= 3 ? 1 : 0.5));
  // replacement planes: the carrier air stations (Pearl Harbor, San Diego, Alameda at San Francisco, Seattle at Puget Sound) at full
  // rate; Noumea, slowly, once planes were being flown in there for the Guadalcanal fighting (from September 1942)
  const airRate = ['pearl', 'san_diego', 'san_francisco', 'puget_sound'].includes(b.id) || b.repair >= 4 ? 12 : b.id === 'noumea' && friendly(b) && T >= tOf('1942-09-01') ? 5 : 0;
  if (airRate) for (const k of u.carriers) refillAir(k, airRate, dt);
  if (b.repair >= 3) for (const k of u.carriers) if (C.needsYard(k)) {
    if (k.yardAt !== b.id) { // how long this yard needs for this damage (a forward yard cannot do heavy repairs)
      k.yardAt = b.id; k.yard = 0; k.yardDays = C.repairDays(k, 'us', rnd, b.id === 'pearl' || b.id === 'san_diego' || b.repair >= 5 ? 'home' : 'forward');
      if (k.yardDays == null) report(u.cmdr, `${k.n} needs more than ${b.short} can do. She has to go back to Pearl Harbor.`, null, false);
      else news.push({ t: T, text: `${k.n} in the yard at ${b.short}, about ${k.yardDays} days` });
    }
    if (k.yardDays == null) continue;
    k.yard += dt;
    if (k.yard > 1440 * k.yardDays) { C.clearDamage(k); k.yard = 0; k.yardAt = null; k.yardDays = null; report(u.cmdr, `${k.n} is out of the yard at ${b.short} and ready for sea.`, null, false); }
  }
}

/* ---------------- Japanese groups: 1942 movements until the planner takes over ---------------- */
function jpAI(g, dt) {
  if (fighting(g)) return fightAI(g, dt); if (intoWind(g, dt)) return;
  portCheck(g); if (g.sortie && !(g.steer && T < g.steer.until) && sortieAI(g, dt)) return;
  if (g.state === 'retire') { g.post = g.unload = null;
    const b = BASE[g.retireTo];
    if (navMove(g, b.sea || b, 16, dt)) {
      g.speed = 0; g.away = false;
      for (const k of g.carriers || []) { if (C.needsYard(k)) { if (k.yardDays == null) { k.yard = 0; k.yardDays = C.repairDays(k, 'jp', rnd, 'home'); } k.yard += dt; if (k.yard > 1440 * k.yardDays) { C.clearDamage(k); k.yardDays = null; } } if (k.dmg === 0) refillAir(k, 8, dt); }
      if (g.invKey) { if (g.invasion) { bump('landingsTurnedBack'); report('staff', `The Japanese landing force bound for ${BASE[g.invasion].short} has turned back.`, null, true); news.push({ t: T, text: `Japanese landing at ${BASE[g.invasion].short} turned back` }); if (!g.cancelled) planner.events({ type: 'landing_failed', base: g.invasion, opId: g.opId }); } removeJP(g); return; }
      if (T > g.retireUntil && !g.of && !(g.carriers || []).some(k => k.dmg === 1)) { g.state = 'itin'; while (g.itin[g.leg] && g.itin[g.leg].depT < T) g.leg++; }
    }
    return;
  }
  if (g.steer && T < g.steer.until) { steerAI(g, dt, jpBook); return; }
  const L = g.itin[g.leg];
  if (!L || T < L.depT) {
    if (g.atSea && g.station) { if (!g.wander || gdist(g, g.wander) < 5) g.wander = openWater(gdest(g.station, rnd() * 360, rnd() * 30)); if (navMove(g, g.wander, 8, dt)) g.wander = null; }
    // steered away from where she lay (raiders about): back there once that is over, never stopped in the open sea
    else if (g.post && gdist(g, g.post) > 3) navMove(g, g.post, 14, dt);
    else if (!g.unload && !lying(g, 40)) { g.station = { lat: g.lat, lon: g.lon }; g.atSea = true; }
    else { g.speed = 0; g.post ||= { lat: g.lat, lon: g.lon }; if (g.carriers && g.carriers.some(k => k.dmg < 1 && C.planes(k) < k.f0 + k.d0 + k.t0)) { // replacements: the home yards at full rate, Truk slowly (small batches ferried in)
      const yb = nearestBase(g, b => b.owner === 'jp' && (b.repair >= 3 || b.id === 'truk') && gdist(g, b) < 40), rate = !yb ? 0 : yb.id === 'truk' ? 3 : 8;
      if (rate) for (const k of g.carriers) refillAir(k, rate, dt); } }
    return;
  }
  g.away = false; g.post = g.unload = null;
  const kn = Math.max(10, Math.min(24, gdist(g, L.pos) * 1.2 / Math.max(30, L.arrT - T) * 60));
  if (navMove(g, L.pos, kn, dt)) { g.leg++; if (g.invKey) { if (g.invasion) invasionArrived(g); else if (L.done) { removeJP(g); return; } } g.station = L.pos; g.atSea = Array.isArray(L.to); g.away = !!L.away; g.wander = null; if (L.strike) g.baseStrike = { base: L.strike, t: T }; }
}
const AIRNAME = { patrol: 'patrol planes', fighter: 'fighters', bomber: 'bombers', dive: 'dive bombers' };
const cl = (x, a, b) => Math.max(a, Math.min(b, x));
const cap1 = s => s.replace(/^./, x => x.toUpperCase());
// a carrier that has gone down is marked sunk in its force's ship list, and the list everyone reads is rebuilt
function syncLosses(u) { let ch = false; for (const k of u.carriers || []) if (k.dmg >= 2) { const sh = u.shipsArr.find(x => x.name === k.n && /^CV/.test(x.type)); if (sh && !sh.sunk) { sh.sunk = true; ch = true; } } const t = shipList(u.shipsArr); if (ch || t !== u.ships) u.ships = t; }
// a merge the Admiral asked a commander for: once the two forces are together the staff combines them (the joining force into the other)
function mergeCheck() {
  for (const u of US.slice()) {
    const id = u.order.mergeInto; if (!id) continue;
    const t = US.find(x => x.id === id);
    if (!t || t === u) { delete u.order.mergeInto; continue; }
    if (!together(u, t)) continue;
    const r = reorganize('staff', { action: 'merge', from: u.id, to: t.id });
    if (r.ok) report('staff', `${u.short} has joined ${t.short} as you ordered, and we have merged them. ${t.short} is now ${t.ships}.${slowNote(t)}`, null, false, true); // the staff says it once; the new commander need not say it again
  }
}
function hourly() {
  for (const u of US) syncLosses(u);
  mergeCheck();
  for (const g of [...US, ...JP]) for (const k of g.carriers || []) if (k.dmg >= 2 && k.lostT == null) k.lostT = k.dmgT != null && T - k.dmgT < 60 ? k.dmgT : T; // when she went down, for the close-up view
  intel.age(usBook, T); intel.age(jpBook, T);
  // patrol planes from every friendly base, daylight only
  for (const b of BASES) {
    if (!friendly(b) || !b.sectors || !daylight(b.lon)) continue;
    for (const g of JP) {
      if (g.away || T - g.lastSeen < 180 || !inSearch(b, g)) continue;
      const d = gdist(b, g);
      let p = 0.3 * g.vis * (1.1 - d / (b.searchR + 150)); if (g.speed < 1) p *= 0.5;
      if (rnd() < p) {
        const prev = priorFix(g), { c, tr } = makeContact(g, b.short, 25 + rnd() * 35, 0.75);
        const nm = Math.round(gdist(b, c) / 10) * 10;
        sighting(prev, tr, `${b.owner === 'us' ? '' : 'Allied report. '}A patrol plane from ${b.short} sighted ${believed(tr)}, about ${nm} miles ${compass(gbear(b, c))} of ${b.short}. ${c.spd ? `Course ${c.course}, speed ${c.spd}.` : 'Ships appear stopped.'}`);
        afterCarrierContact(g, c);
      }
    }
  }
  // carrier scouts
  for (const u of US) {
    if (u.inPort || !daylight(u.lon) || !u.carriers.some(k => k.dmg < 1)) continue;
    for (const g of JP) { if (g.away) continue; const d = gdist(u, g); if (d < 250 && T - g.lastSeen > 90 && rnd() < (u.attackOn ? 0.6 : 0.4) * Math.max(0.8, g.vis)) { const prev = priorFix(g), { c, tr } = makeContact(g, u.short, 15 + rnd() * 20, 0.9); if (newsworthy(prev, tr)) { const txt = `Our scouts report ${believed(tr)}, ${Math.round(gdist(u, c) / 10) * 10} miles to the ${compass(gbear(u, c))}.`; const o = { vital: tr.kind === 'carriers' }; if (actionLive(u)) say(u, txt, true, tr.kind !== 'carriers', o); else action(u, txt, true, o); } afterCarrierContact(g, c); } }
  }
  // Japanese searches: carrier scouts and flying boats from their bases
  for (const u of US) {
    if (u.inPort) continue; let by = null;
    const vis = Math.min(1.3, 0.7 + 0.025 * shipsN(u)); // a bigger force is easier to find: 12 ships as before, 24 about a third likelier
    for (const g of JP) { if (!g.carriers || g.away || g.state === 'retire' || !daylight(g.lon) || !g.carriers.some(k => k.dmg < 1)) continue; if (gdist(g, u) < 260 && rnd() < (0.12 + (strikes.some(s => s.side === 'us' && s.target === g.id) ? 0.2 : 0)) * vis) by = 'scout'; }
    for (const b of BASES) { if (b.owner !== 'jp' || !b.sectors || !daylight(b.lon) || !inSearch(b, u)) continue; const d = gdist(b, u); if (rnd() < Math.max(0.3 * 0.8 * (1.1 - d / (b.searchR + 150)) * vis, u.shadow?.by === 'boat' && T - u.shadow.t <= HUNT.kept * 60 ? HUNT.keep : 0)) by = by || 'boat'; }
    if (by) {
      alertBases(u); sightedByJapan(u, by === 'boat' ? 'flying boat' : 'carrier scout', by === 'boat' ? 40 : 25); bump('shadowed');
      const R = u.raid, so = u.sortie || (u.sortie = {});
      // a status note on the task force (its label and the chat snapshot); a message the first time in a sortie, or when it is a carrier's scout
      // (a raider found on the way in reports through its decision instead)
      u.shadow = { t: T, by }; // (whether the force knows it was found is decided in sightedByJapan)
      const raiding = R && !R.strikes && ['approach', 'night', 'strike'].includes(R.stage);
      if (!raiding && (by === 'scout' ? T - (so.scoutTold ?? -1e9) > 720 : !so.boatTold)) { if (by === 'scout') so.scoutTold = T; else so.boatTold = T;
        say(u, by === 'boat' ? 'A Japanese flying boat shadowed us for a while before we lost it. Assume they know where we are.' : 'A Japanese scout plane found us. Their carriers may be close.', true); }
      // raiders found before their first strike: the commander decides whether to go on
      if (R && !R.spotted && ['approach', 'night', 'strike'].includes(R.stage) && !R.strikes) { R.spotted = true; decideUS(u, 'spotted'); }
    }
  }
  damageControl(); rejoin(); standing();
  for (const u of US) if (!u.inPort) decideUS(u, 'hourly');
  for (const g of JP.slice()) decideJP(g, 'hourly');
  for (const b of BASES) decideBase(b, 'hourly');
  checkTransit();
  if (Math.floor(T / 60) % 24 === 9) { planIdle(); marinesReady(); }
  todo.tick(); keepDates(); marinesTick(); beesTick(); forcesTick(); if (Math.floor(T / 60) % 6 === 0) groundTick();
}
/* ---------------- initiative: commanders act on the situation when orders run out ---------------- */
// where damaged carriers go: heavy damage needs Pearl Harbor (or the West Coast), light damage the nearest yard
// a port he would choose for himself: ours, and not within a day's steaming of a field of theirs (Singapore in January is no place to mend a carrier); one the Admiral names is his affair
const safePort = b => friendly(b) && !BASES.some(x => x.owner === 'jp' && x.airfield >= 2 && gdist(x, b) < 700);
const repairBase = u => u.carriers.some(k => k.dmg === 1 && k.repair === 'heavy') ? HOME : (nearestBase(u, x => safePort(x) && x.repair >= 3) || HOME);
// a port with no oil to give (fuel under 2: see inPortCare) says so, and names the nearest that has, whenever a force that needs oil is sent there or comes in
const noFuel = (u, b) => { if (!b || b.fuel >= 2 || u.fuel >= 0.6) return ''; const f = nearestBase(b, x => friendly(x) && x.fuel >= 2); return `. There is no fuel oil at ${b.short}${f ? `: the nearest is at ${f.short}, ${Math.round(gdist(b, f) / 10) * 10} miles${reaches0(u, b, f) ? '' : ', further than our fuel will take us'}` : ''}`; };
const reaches0 = (u, a, b) => u.fuel >= (gdist(u, a) + gdist(a, b)) * 1.15 * 0.00011;
// where a force goes when its work is done: the port it was told, else Pearl Harbor if the fuel will take it there with the usual reserve,
// else the nearest port that can fill its tanks
const oiled = b => safePort(b) && b.port >= 3 && b.fuel >= 2, reaches = (u, b) => u.fuel == null || u.fuel >= gdist(u, b) * 1.15 * 0.00011 + 0.15;
const afterRaid = u => returnBase(u, u.order?.posture === 'raid' ? { base: u.order.next } : null); // the port the Admiral named for after the raid, or the usual one
function returnBase(u, d) { return (d && d.base && BASE[d.base] && friendly(BASE[d.base])) ? BASE[d.base] : reaches(u, HOME) ? HOME : (nearestBase(u, oiled) || HOME); }
// every order, from any source, goes through here: it replaces the old plan completely
// the speed the Admiral ordered for a passage: 'fast' (best speed), 'economy', 'cruise' or knots; tactical moves keep their own
export function transitKn(u, o = u.order) {
  const s = o && o.speed; if (s == null || s === 'cruise') return u.cruise;
  if (s === 'fast') return u.fast; if (s === 'economy') return Math.min(u.cruise, 12);
  return isFinite(+s) ? Math.max(6, Math.min(u.fast, +s)) : u.cruise;
}
const speedWords = s => s === 'fast' ? 'at best speed' : s === 'economy' ? 'at economical speed' : isFinite(+s) && s != null && s !== '' ? `at ${Math.round(+s)} knots` : '';
// lying in wait for what comes after a raid: how likely her admiral thinks it still is, less with every quiet day (from Truk or the home islands it is a week's sail), and how little is enough for him to stay: a bold one holds on for some eleven days,
// a careful one for six. Having been found since, he gives it longer; while HYPO or a sighting has carriers coming he stays; fuel sends him home as it always does
const LURK = { fade: 7, seen: 0.5, least: 0.3, nerve: 0.2 };
function lurking(u) {
  const o = u.order, s = o.ambushSince ?? T, near = c => gdist(c, o.obj) < 700, seen = Math.max(s, Math.min(T, u.spottedT ?? 0)), days = Math.round((T - s) / 1440), P = persOf(u.cmdr);
  const due = contacts.some(c => c.forecast && /^forecast-hunt-/.test(c.ref) && near(c) && c.t > T - 2160 && c.t < T + 6 * 1440) || intel.view(usBook, o.obj, T, 700).some(x => !x.forecast && x.kind === 'carriers' && T - x.t < 2880);
  return { days, p: due ? 1 : Math.exp(-((T - s) - LURK.seen * (seen - s)) / 1440 / LURK.fade), least: LURK.least + LURK.nerve * ((P.caution ?? .5) - (P.aggression ?? .5)) };
}
function setOrder(u, d, replace) {
  const o = replace ? JSON.parse(JSON.stringify(d)) : { ...u.order, ...d }; delete o.targetRef;
  if (replace) { u.due = null; u.todo = null; o.fromNimitz = true; for (const p of proposals) if (p.u === u && !p.done) { p.done = true; if (!p.msg.answered) { p.msg.answered = 'Overtaken'; p.outcome('Overtaken by your new orders.', false); } } } // the Admiral's orders: an open proposal is overtaken
  else delete o.fromNimitz;
  if (replace && o.posture === 'patrol' && (u.order.ambushUntil || u.order.ambush && u.raid?.strikes)) Object.assign(o, { posture: 'strike', hunt: true, r: Math.max(o.r || 0, 150), ambushSince: u.order.ambushSince ?? T, ambushUntil: u.order.ambushUntil || T + 2880, ambushOf: u.order.ambushOf || BASE[u.order.raidBase]?.short }); // a force lying in wait that he moves lies in wait at the new spot: only home, a port or another job ends it
  if (o.posture === 'raid' && u.inPort) o.home = u.inPort;
  if (o.posture !== 'raid') delete o.raidBase;
  if (o.posture !== 'strike') { delete o.attackOn; delete o.attackOrdered; delete o.hunt; delete o.near; delete o.defend; delete o.ambushUntil; delete o.ambushSince; delete o.ambushOf; }
  if (o.posture !== 'return') delete u.of; // a crippled carrier's group that is given a job of its own is a task force like any other
  if (o.posture !== 'raid') { delete o.ambush; delete o.aim; delete o.size; delete o.next; delete o.notBefore; } // aim: what in that place he wants hit (RAID_AIMS in sim/orders.js); size: light or heavy
  if ((o.posture === 'patrol' || o.posture === 'strike') && !(o.r > 0)) o.r = 150; // a raid order carries r 0; orders built from it would keep it
  if (!(o.posture === 'raid' && u.raid && u.raid.base === o.raidBase)) u.raid = null;
  if (o.posture === 'raid' && replace && u.struckBase === o.raidBase && T - u.struckT < 2880 && !(u.raid && !u.raid.strikes && u.raid.stage !== 'withdraw')) { // hit it again: from here if he is still in reach by day, else in at night as before
    const b = BASE[o.raidBase]; u.order = o; u.raid = Object.assign(newRaid(u, b.id), { asked: true }, gdist(u, b) < 200 && daylight(b.lon) ? { stage: 'strike', strikeSince: T, lp: openWater(gdest(b, gbear(b, u), 140)) } : {}); }
  if (o.posture === 'return') { const b = returnBase(u, o); o.base = b.id; o.obj = { lat: b.lat, lon: b.lon }; o.objName = b.short; delete o.screenOf; }
  if (o.posture !== 'support' || o.screenOf !== u.order.screenOf || u.order.posture !== 'support') u.support = null;
  u.order = o; u.wander = null; u.attackOn = o.attackOn || null; // an attack the Admiral ordered names its target track before any decision runs
  bindHunt(u); u.steer = null; u.hold = null; u.targetRef = d.targetRef || null;
  if (o.posture === 'support' && !u.inPort && !u.support) chooseStation(u);
  if (u.route && !routeFor(u, transitGoal(u))) u.route = null;
  if (u.zoneSt && !(o.obj && (o.posture === 'strike' || o.posture === 'patrol') && gdist(u.zoneSt.c, o.obj) < 20 && u.zoneSt.r === (o.r || 150))) u.zoneSt = null;
  if (!d.noRoute) chooseRoute(u);
  hooks.log('order', { unit: u.id, order: orderPhrase(o, u).slice(0, 140) });
  hooks.onOrderChanged(u);
}
/* ---------------- air combat (sim/combat.js): fighters over the fleet, launches, attacks, recoveries ---------------- */
const sideOf = grp => US.includes(grp) ? 'us' : 'jp';
// fighters a force (or a base, if warned) would have up to meet an attack: for reports, the chat and the close-up view
const capOf = grp => grp.air && grp.owner ? C.baseCap(grp, true) : C.capOf(grp.carriers, sideOf(grp));
const rangesFor = (side, t = T) => C.rangesFor(side, t); // strike radii in nm for the aircraft in service on the day
function backBeforeDark(lon, d) { const h = localHour(lon); return h >= DAWN && h + flightH(d) <= DUSK; }
const kindOf = type => C.P.types[type].kind;
function kindsOf(planes) { const k = { F: 0, D: 0, T: 0, B: 0 }; for (const p of planes) k[kindOf(p.type)] += p.n; return k; }
const compFrom = planes => { const k = kindsOf(planes); return { F: k.F, D: k.D, T: k.T + k.B }; }; // what the close-up view draws
const compOf = s => s.comp || { F: 0, D: 0, T: 0 };
const radiusOf = (planes, R) => { const k = kindsOf(planes); const r = ['F', 'D', 'T'].filter(x => k[x]).map(x => R[x]); return r.length ? Math.min(...r) : R.D; };
// each kind's own radius (a strike's elements part company when the shorter-legged one reaches its limit)
const radiiOf = (planes, R, extra = 0) => { const k = kindsOf(planes), o = {}; for (const x of ['F', 'D', 'T']) if (k[x]) o[x] = R[x] + extra; if (k.B) o.B = (R.landB || R.T) + extra; return o; };
const KIND_WORDS = { F: 'fighters', D: 'dive bombers', T: 'torpedo planes', B: 'bombers' };
const newCarrier = (ship, air) => C.normalizeCarrier(carrierOf(ship, air));
// air groups are made good in a navy yard, a plane at a time, the type furthest below establishment first
function refillAir(k, perDay, dt) {
  if (k.dmg >= 1 || C.planes(k) >= k.f0 + k.d0 + k.t0) return;
  k.acc = (k.acc || 0) + dt / 1440 * perDay;
  while (k.acc >= 1 && C.planes(k) < k.f0 + k.d0 + k.t0) { k.acc -= 1; const key = [['f', 'f0'], ['d', 'd0'], ['t', 't0']].sort((x, y) => (k[y[1]] - k[y[0]]) - (k[x[1]] - k[x[0]]))[0][0]; k[key]++; }
  k.ac = C.planes(k);
}
/* ---------------- losses: every capital ship lost gets said ---------------- */
const CAPITAL = /^(CV|CVL|CVE|BB|CA|CL)/;
const KIND_OF = t => /^CV/.test(t || '') ? 'carrier' : t === 'BB' ? 'battleship' : /^C[AL]/.test(t || '') ? 'cruiser' : 'ship';
// ships lost in harbour: the base's report is about the base, so the staff names them (at sea the force's own report does)
function usLosses(names, where) { if (!names.length) return; report('staff', `${andList(names)} ${names.length > 1 ? 'have' : 'has'} been lost${where ? ` ${where}` : ''}.`, null, false, true); }
// their side: what our flyers claimed goes on HYPO's list; a day or two later traffic confirms, corrects, or says nothing
function watchLoss(name, type, claim) { const w = lossWatch.find(x => x.n === name && !x.done); if (w) { if (claim === 'sunk') w.claim = 'sunk'; return; } lossWatch.push({ n: name, type, claim, t: T, due: T + 1440 + Math.floor(rnd() * 1440) }); }
function jpShipState(name) {
  for (const g of JP) { for (const k of g.carriers || []) if (k.n === name) return { kind: 'carrier', sunk: k.dmg >= 2, hurt: k.dmg === 1, g };
    for (const sh of g.shipsArr || []) if (sh.name === name) return { kind: KIND_OF(sh.type), sunk: !!sh.sunk, hurt: !!sh.damaged, g }; }
  return null;
}
function hypoLosses() {
  const due = lossWatch.filter(w => !w.done && T >= w.due); if (!due.length) return;
  const lines = [];
  for (const w of due) {
    w.done = true; const st = jpShipState(w.n); if (!st) continue;
    const yard = st.g && (nearestBase(st.g, b => b.owner === 'jp' && (b.repair || 0) >= 3) || BASE.kure);
    if (st.sunk) lines.push(rnd() < 0.8 ? `Traffic confirms that ${w.n} has been lost.` : `${w.n} has gone silent on the radio. We cannot yet confirm her loss.`);
    else if (st.hurt) lines.push(rnd() < 0.7 ? `${w.n} is damaged and making for ${yard ? yard.short : 'a yard'}.` : `Nothing in the traffic on ${w.n}. We cannot confirm the damage claimed.`);
    else if (w.claim === 'sunk' || w.claim === 'hurt') lines.push(rnd() < 0.6 ? `${w.n} appears to be operating normally. The claims against her look optimistic.` : `No word on ${w.n} either way.`);
  }
  if (lines.length) { report('hypo', lines.join(' '), null, false, true); }
  lossWatch = lossWatch.filter(w => !w.done || T - w.t < 7 * 1440);
}
// some hours after a carrier is hit her damage control has won or lost
function damageControl() {
  for (const u of US) for (const k of u.carriers) if (C.inDanger(k) && !u.inPort && k.dmgT != null && T - k.dmgT > 150) {
    const out = C.afterAction(k, 'us', rnd);
    if (out === 'patched') action(u, `Damage control has ${k.n}'s flight deck patched. She can operate aircraft again, but she needs a yard soon.`, true);
    else if (out === 'sank') { wounded(k, { torps: 0, quick: true }, u, 'us', T - 13); /* the blast in her story comes with this news, and half an hour later she is gone */ action(u, `${k.n} could not be saved. The fires reached her magazines and she is going down.`, true, { short: `${k.n} is going down.` }); k.sunkNews = true; (W.gone = W.gone || []).push(k.n); news.push({ t: T, text: `${k.n} lost` }); syncLosses(u); }
    else action(u, k.dmg === 0 ? `${k.n}'s fires are out and she is still flying, but she needs a navy yard.` : `${k.n}'s fires are out but her deck is still unusable. She needs a navy yard.`, false);
  }
  for (const g of JP) for (const k of g.carriers || []) if (C.inDanger(k) && k.dmgT != null && T - k.dmgT > 360) { if (C.afterAction(k, 'jp', rnd) === 'sank') { wounded(k, { torps: 0 }, g, 'jp', T - 30); news.push({ t: T, text: `${k.n} sunk` }); k.sunkNews = true; watchLoss(k.n, 'CV', 'hurt'); } } // they lost her out of our sight: HYPO will hear of it
  hypoLosses();
}

/* ---------------- launching strikes ---------------- */
// a carrier strike joins up over the ships before it sets course: about ten minutes, from the first plane off to the last one in her place
const JOIN_MIN = 10, joinMin = share => (225 + Math.min(430, 12.5 * (Math.max(...share.map(x => x.f + x.d + x.t)) - 1))) / 60;
function newStrike(o) { const s = { id: 's' + (++sid), flown: 0, phase: 'out', ...(o.share ? { offT: T, goT: T + joinMin(o.share) } : {}), ...o }; s.n0 = s.n; s.comp = compFrom(s.planes); strikes.push(s); hooks.onStrikeLaunched(s); return s; }
// c = { ref, lat, lon }; plan.mix = { F, D, T } fractions of what is aboard (as decide.js gives them); 90% of the bombers are ready
// where to send a strike: the believed position carried forward along the reported course for the time the strike takes to get
// there (a fleet seen steaming will not be where it was seen); without a course, the position itself
function leadAim(book, c, from, seen) {
  const tr = book.tracks.find(x => x.ref === c.ref && !x.forecast);
  // they know we are here (we were found): they turn away from us and run, so lead along the line away from our fleet, by half
  // of what they could make while the strike flies (they may also hold on, or turn across)
  if (seen && tr && tr.kind === 'carriers') return gdest(c, gbear(from, c), 0.5 * 24 * (gdist(from, c) / 140 + JOIN_MIN / 60));
  if (!tr || tr.course == null || !((tr.spd ?? 0) >= 4)) return { lat: c.lat, lon: c.lon };
  let p = { lat: c.lat, lon: c.lon }; for (let i = 0; i < 2; i++) p = gdest(c, tr.course, tr.spd * (gdist(from, p) / 140 + JOIN_MIN / 60));
  return p;
}
function launchUS(u, c, why, plan = {}) {
  const R = rangesFor('us'), dist = gdist(u, c), wave2 = !!plan.wave2;
  const mx = plan.mix || { F: dist <= R.F - 5 ? 0.5 : 0, D: 1, T: dist <= R.T - 5 ? 1 : 0 };
  const share = C.takeStrike(u.carriers, { F: mx.F || 0, D: (mx.D || 0) * 0.9, T: (mx.T || 0) * (wave2 ? 1 : 0.9) });
  if (!share.length) return false;
  if (!wave2) { u.lastLaunch = T; u.launchLog = [...(u.launchLog || []).filter(t => T - t < 720), T]; }
  for (const x of share) x.k.launchT = T; // a launch leaves the deck busy only while the strike is spotted and taking off
  const planes = C.strikePlanes(share, 'us', T), k = kindsOf(planes), n = k.F + k.D + k.T;
  const st = newStrike({ origin: { lat: u.lat, lon: u.lon }, side: 'us', from: u.id, home: u.id, target: c.ref, lat: u.lat, lon: u.lon, aim: leadAim(usBook, c, u, u.spottedT != null && T - u.spottedT < 8 * 60), share, planes, n, ...(u.order.aim && c.ref === 'base:' + u.order.raidBase ? { goal: u.order.aim } : {}),
    radius: radiusOf(planes, R) + (plan.runIn || 0), radii: radiiOf(planes, R, plan.runIn || 0), name: `${u.short} strike` });
  const bombers = [k.D && `${k.D} dive bombers`, k.T && `${k.T} torpedo planes`].filter(Boolean).join(' and ');
  bump('usStrikes'); action(u, `${why} ${n} aircraft away toward ${c.ref.startsWith('base:') ? BASE[c.ref.slice(5)].short : 'the enemy'}, about ${Math.round(dist)} miles out: ${bombers}${k.F ? ` with ${pl(k.F, "fighter")} as escort` : ', unescorted'}. ${capOf(u)} fighters stay over the fleet.${plan.line ? ' ' + plan.line : ''}`, true, { short: `Launching ${n} planes against ${c.ref.startsWith('base:') ? BASE[c.ref.slice(5)].short : 'the enemy'}, ${Math.round(dist)} miles out.`, vital: true, launch: { id: u.id, ship: [...share].sort((a, b) => b.f + b.d + b.t - a.f - a.d - a.t)[0].k.n, till: st.goT } });
  return true;
}
function launchJP(g, tgt, isBase, aim, mix, extra = 0) {
  const m = mix || { F: 1 - g.capShare, D: 1, T: 1 };
  const share = C.takeStrike(g.carriers, { F: m.F || 0, D: (m.D || 0) * 0.85, T: (m.T || 0) * 0.85 }); if (!share.length) return false;
  for (const x of share) x.k.launchT = T; // a launch leaves the deck busy only while the strike is spotted and taking off
  const planes = C.strikePlanes(share, 'jp', T);
  newStrike({ origin: { lat: g.lat, lon: g.lon }, side: 'jp', from: g.id, home: g.id, target: isBase ? 'base:' + tgt.id : tgt.id, lat: g.lat, lon: g.lon, aim: aim || { lat: tgt.lat, lon: tgt.lon },
    share, planes, n: planes.reduce((a, p) => a + p.n, 0), radius: radiusOf(planes, rangesFor('jp')) + extra, radii: radiiOf(planes, rangesFor('jp'), extra), name: 'Japanese strike' });
  g.lastLaunch = T; g.launchLog = [...(g.launchLog || []).filter(t => T - t < 720), T]; return true;
}
/** the types of bomber a Japanese field has by now: Nells, Bettys or both */
export const bigsOf = b => { const L = [...new Set((b?.bigs || []).filter(q => q[0] <= T / 1440).map(q => q[1]))]; return L.length ? L : ['G4M']; };
// land-based bombers: planes = { B, D, F } counts taken from the base
function launchLand(b, side, targetId, aim, n, name) {
  const ty = C.typesFor(side, T), R = rangesFor(side), bigs = bigsOf(b); if (side === 'jp') ty.landB = bigs[Math.floor(T / 1440) % bigs.length]; // where both kinds are, they go turn and turn about
  // Japanese land bombers went after ships with bombs until torpedoes reached the forward fields (Guadalcanal, August)
  const planes = [{ type: ty.landB, n: n.B || 0, ...(side === 'jp' && T >= DW.landTorp ? { role: 'torpedo' } : {}) }, { type: ty.landD, n: n.D || 0 }, { type: ty.landF, n: n.F || 0 }].filter(p => p.n > 0);
  b.air.bomber -= n.B || 0; b.air.dive -= n.D || 0; b.air.fighter -= n.F || 0;
  return newStrike({ origin: { lat: b.lat, lon: b.lon }, side, land: true, fromBase: b.id, target: targetId, lat: b.lat, lon: b.lon, aim, planes, n: planes.reduce((a, p) => a + p.n, 0),
    landAir: { bomber: n.B || 0, dive: n.D || 0, fighter: n.F || 0 }, radius: (n.B ? R.landB : R.landD) + 40, name });
}
/* ---------------- strikes in the air ---------------- */
const strikeTgt = s => s.target.startsWith('base:') ? BASE[s.target.slice(5)] : s.side === 'us' ? JP.find(g => g.id === s.target) : US.find(u => u.id === s.target);
const strikeHome = s => s.fromBase ? BASE[s.fromBase] : s.side === 'us' ? US.find(u => u.id === s.home) : JP.find(g => g.id === s.home);
// a US strike's news: the carrier task force's running report, or the staff's message about a land-based strike (updated in place)
function strikeNews(s, text, urgent = true, o = {}) {
  const u = s.side === 'us' && !s.fromBase && US.find(x => x.id === s.home);
  if (u) return action(u, text, urgent, o);
  if (s.msg) { s.msgText = `${s.msgText} ${text}`; update(s.msg, s.msgText, { urgent, move: true, ...o }); return s.msg; }
  return report('staff', text, null, urgent, false, o);
}
// the leg-limit split: the elements whose fuel is spent turn back as a strike of their own; the escort stays with the bombers
// that fly on (escort fighters with a shorter radius turn back with the rest)
function splitAtLimit(s) {
  const kinds = Object.keys(s.radii), here = kindsOf(s.planes), live = kinds.filter(x => here[x] > 0);
  const spent = live.filter(x => s.flown > s.radii[x] * 1.05), on = live.filter(x => !spent.includes(x));
  if (!spent.length || !on.length || !on.some(x => x !== 'F')) return false; // all at once (or only fighters left): the old turn-back
  const isOn = p => on.includes(kindOf(p.type));
  const back = { ...s, id: 's' + (++sid), phase: 'home', planes: s.planes.filter(p => !isOn(p)), radii: Object.fromEntries(spent.map(x => [x, s.radii[x]])), search: null, parted: true };
  const col = { F: 'f', D: 'd', T: 't' };
  if (s.share) { back.share = s.share.map(x => ({ ...x, f: spent.includes('F') ? x.f : 0, d: spent.includes('D') ? x.d : 0, t: spent.includes('T') ? x.t : 0 }));
    s.share = s.share.map(x => ({ ...x, f: on.includes('F') ? x.f : 0, d: on.includes('D') ? x.d : 0, t: on.includes('T') ? x.t : 0 })); }
  back.n = back.planes.reduce((a, p) => a + p.n, 0); back.fn = s.fn ?? s.n0; back.n0 = back.n; back.comp = compFrom(back.planes); back.name = `${s.name} (${spent.map(x => KIND_WORDS[x]).join(' and ')})`;
  s.planes = s.planes.filter(isOn); s.n = s.planes.reduce((a, p) => a + p.n, 0); s.comp = compFrom(s.planes);
  s.radii = Object.fromEntries(on.map(x => [x, s.radii[x]])); s.radius = Math.max(...Object.values(s.radii));
  strikes.push(back); hooks.onStrikeLaunched(back);
  if (s.side === 'us') strikeNews(s, `The ${andList(spent.map(x => KIND_WORDS[x]))} reached the limit of their fuel and turned back; the ${andList(on.filter(x => x !== 'F' || on.length === 1).map(x => KIND_WORDS[x]))} flew on${on.includes('F') && on.length > 1 ? ' with their escort' : ''}.`, false);
  return true;
}
// nothing at the aim point: the leader searches a sector beyond it, along the target's last reported course (what his side
// believes), or straight on away from the carriers; legs out and across at 140 knots until the fuel says turn back
function startSearch(s) {
  const book = s.side === 'us' ? usBook : jpBook, tr = book.tracks.find(x => x.ref === s.target && !x.forecast);
  const away = gbear(s.origin || s, s.aim), bias = tr && tr.course != null && (tr.spd ?? 0) >= 4 ? tr.course : away;
  const left = Math.max(0, (s.radius || 0) * SEARCH_OUT - s.flown); if (left < 20) return false; // the leader keeps a reserve: he searches only as far as still leaves a sure flight home
  const leg = Math.min(left * 0.45, 70), a = s.aim, off = Math.abs(((away - bias + 540) % 360) - 180);
  // along their last course, and (a force that knows it was seen turns away) out along the line from our fleet as well
  // out along the line away from our fleet first (where a force that knows it was seen goes), then along their last course
  s.search = { wps: [gdest(a, away, leg), ...(off > 40 ? [gdest(a, bias, leg * 0.8)] : []), gdest(a, away - 35, leg * 0.6), gdest(a, away + 35, leg * 0.6), gdest(a, (away + 180) % 360, 15)], vis: 0.75 + rnd() * 0.25, t: T };
  // (no message: the outcome, found or turned back, is the one worth reading)
  return true;
}
function endStrike(s) { hooks.onStrikeEnded(s); strikes.splice(strikes.indexOf(s), 1); }
// radar at a base of ours (built on a plot): raiders are picked up a good half hour out, the fighters are up in time (P.cap.base.radar in sim/combat.js), and ships lying there wake before the bombs fall
const RADAR = 100; // miles: the SCR-270 on planes at 20,000 feet (docs/SOURCES.md)
function radarSees(s) { const b = BASE[s.target.slice(5)], d = b?.radar ? gdist(s, b) : 1e9; if (d > RADAR) return; s.seenBy = b.id; const way = compass(gbear(b, s)); for (const u of US) if (u.inPort === b.id) rouseOne(u, T, gbear(b, s)); bump('radar');
  report('staff', `Radar at ${b.short} has planes ${Math.round(d / 5) * 5} miles to the ${way}, coming in. Our fighters are going up.`, null, true, false, { short: `${b.short}: radar sees raiders, ${Math.round(d / 5) * 5} miles ${way}.` }); }
function stepStrikes(dt0) {
  for (const s of strikes.slice()) {
    if (s.side === 'jp' && s.phase === 'out' && !s.seenBy && s.target.startsWith('base:')) radarSees(s);
    if (s.phase === 'out' && !s.search?.found) meetOther(s); const tgt = strikeTgt(s), home = strikeHome(s), dt = s.goT > T - dt0 ? Math.max(0, T - s.goT) : dt0;
    if (s.phase === 'out' && s.goT > T - dt0) { if (home) { s.lat = home.lat; s.lon = home.lon; } if (dt <= 0) { if (!tgt) s.goT = T; continue; } } // still joining up over the carriers
    if (s.phase === 'out') {
      if (!tgt) { s.phase = 'home'; continue; }
      // a kind that has reached the limit of its fuel turns back alone; the rest fly on
      if (s.radii && splitAtLimit(s)) continue;
      if (s.search?.found) s.aim = { lat: tgt.lat, lon: tgt.lon }; // in contact: the leader leads them in
      const aim = gdist(s, tgt) < 45 ? tgt : s.search && !s.search.found ? s.search.wps[0] || s.aim : s.aim;
      if (s.radius && s.flown > s.radius * (s.search?.found ? 1.12 : s.search ? SEARCH_OUT + 0.02 : 1.05)) { /* in contact, they go in: the fuel cost is paid on the way home */ s.phase = 'home'; if (s.side === 'us') strikeNews(s, s.search ? (s.fromBase ? 'They searched as long as their fuel allowed without finding the enemy and turned back.' : `${s.name} searched as long as its fuel allowed without finding the enemy. Turning back.`) : s.fromBase ? 'They reached the limit of their fuel without finding the enemy and turned back.' : `${s.name} reached the limit of its fuel without finding the enemy and turned back.`); continue; }
      s.flown = (s.flown || 0) + 140 * dt / 60;
      // searching: a sighting is likelier the closer they pass (the leader's eyes, the weather)
      // en route too: a fleet's wakes and smoke can be seen well off the line of flight
      if (aim !== tgt && !s.search?.found) { const d = gdist(s, tgt); if (d < 60 && rnd() < (1 - Math.exp(-dt / 10 * 0.5 * Math.exp(-Math.max(0, d - 15) / 18))) * (s.search?.vis ?? s.vis ?? (s.vis = 0.75 + rnd() * 0.25))) { s.search = { ...(s.search || { wps: [] }), found: true }; s.aim = { lat: tgt.lat, lon: tgt.lon }; } }
      // the attack run begins about 17 miles out (where the attack picture starts its planes), not over the target's centre
      // another group's bombs are still falling: they circle a few miles short of where the run begins (right-hand circles two miles in radius, some five minutes each) until the last one is down
      const near = aim === tgt || gdist(s, tgt) < 45, off = gdist(s, tgt), falling = near && bombsFalling(tgt), held = near && T - (s.circT ?? -1e9) <= dt + 1e-6, w = 67 * dt, want = ((gbear(s, tgt) - s.hdg) % 360 + 540) % 360 - 180; // want: how far they must turn to head for the enemy
      if (near && (falling && (held || off <= ATTACK_NM + 5 + 140 * dt / 60) || held && T - s.circ < 8 && (off < ATTACK_NM || Math.abs(want) > w))) { // the last bomb is down: round once more if they are inside the line, else they turn in
        if (choosePrey(s, tgt) !== tgt) continue; /* they turn for the other group */ s.circT = T; if (falling) s.circ = T; s.flown -= 140 * dt / 60;
        const q = falling || off < ATTACK_NM || want > 0 ? w : -w, h = q * Math.PI / 360, z = gdest(s, (s.hdg + q / 2 + 360) % 360, 140 * dt / 60 * (Math.abs(h) > 1e-6 ? Math.sin(h) / h : 1)); s.lat = z.lat; s.lon = z.lon; s.hdg = (s.hdg + q + 360) % 360; continue; }
      const runIn = (aim === tgt || gdist(s, tgt) < 45) && gdist(s, tgt) <= ATTACK_NM + 140 * dt / 60;
      if (runIn ? (moveToward(s, gdest(tgt, gbear(tgt, s), ATTACK_NM), 140, dt), true) : moveToward(s, aim, 140, dt)) {
        if (!runIn && gdist(s, tgt) < 45) { /* they came to the reported place and there the enemy is: from here they close in */ }
        else if ((aim === tgt || gdist(s, tgt) < 45) && choosePrey(s, tgt) !== tgt) { /* they turn for the other group */ }
        else if ((aim === tgt || gdist(s, tgt) < 45) && !(s.land && rnd() < 0.15)) beginAttack(s, tgt);
        else if (s.search && s.search.wps.length > 1) s.search.wps.shift(); // next leg of the search
        else if (!s.search && !(s.side === 'jp' && s.land) && s.flown < (s.radius || 1e9) * (SEARCH_OUT - 0.1)) startSearch(s);
        else if (s.side === 'jp' && s.land) { s.phase = 'home'; const u = tgt; if (u.cmdr && rnd() < 0.5) action(u, 'Japanese bombers were seen searching off to the side of us, but they never found us.', false); }
        else { s.phase = 'home'; if (s.side === 'us') strikeNews(s, s.fromBase ? 'They found empty ocean where the enemy was reported and turned back.' : `${s.name} found empty ocean where the enemy was reported. Turning back.`); }
      }
    } else if (s.phase === 'attack') stepAttack(s, tgt);
    else {
      if (!home) { endStrike(s); continue; }
      s.flown = (s.flown || 0) + 140 * dt / 60;
      if (moveToward(s, home, 140, dt)) {
        if (home.carriers && !home.carriers.some(k => k.dmg < 1)) { // back over the fleet, and nowhere to land
          const left = Math.max(0, (s.radius || 0) * 2.15 - s.flown); // fuel left, in nm, before planes start ditching
          const other = s.side === 'us' ? US.find(x => x !== home && !x.inPort && x.carriers.some(k => k.dmg < 1) && gdist(home, x) <= left) : JP.find(x => x !== home && (x.carriers || []).some(k => k.dmg < 1) && gdist(home, x) <= left);
          const field = s.side === 'us' ? nearestBase(home, b => friendly(b) && b.airfield >= 1 && b.dmg < 2 && gdist(home, b) <= left) : null;
          if (other) { s.home = other.id; if (s.side === 'us') action(home, `${s.name} is back over the fleet with no deck to land on. Sending them on to ${other.short}, ${Math.round(gdist(home, other))} miles away.`, true); s.diverted = true; continue; } // (Yorktown's planes landed on Enterprise)
          if (field) { // the planes go ashore: they are the field's now
            const k = kindsOf(s.planes); field.air.fighter += k.F; field.air.dive += k.D + k.T; field.air.bomber += k.B;
            if (s.side === 'us') action(home, `${s.name} is back with no deck to land on. The planes are going ashore to ${field.short}.`, true);
            endStrike(s); continue;
          }
          if (s.side === 'us') { action(home, `${s.name} is back over the fleet with no deck to land on. Most of the planes ditched near the screen.`, true); bump('lostNoDeck', s.n); }
          endStrike(s); continue;
        }
        landHome(s, home);
      }
    }
  }
}
// a strike comes home: carrier planes land on any working deck, land-based planes go back to their field
function landHome(s, home) {
  const surv = { F: 1, D: 1, T: 1, B: 1, ...(s.surv || {}) };
  if (s.share) {
    const dark = !daylight(home.lon), over = s.radius ? Math.max(0, s.flown - s.radius * 2.0) / (s.radius * 0.4) : 0; // past twice the radius the fuel runs out, a few planes at a time, all of them by 2.4
    const fF = over > 0 ? 1 - Math.min(0.6, over * 0.6) : 1, fD = dark ? 1 - (0.2 + rnd() * 0.15) : 1, f = fF * fD;
    const back = s.share.reduce((a, x) => a + x.f * surv.F + x.d * surv.D + x.t * surv.T, 0);
    const had = home.carriers.map(k => [k.f, k.d, k.t]);
    const ditched = C.landStrike(s.share, { F: surv.F * f, D: surv.D * f, T: surv.T * f }, home.carriers);
    home.carriers.forEach((k, i) => { if (k.dmg >= 1) return; k.deckT = T; k.back = { at: T, f: k.f - had[i][0], d: k.d - had[i][1], t: k.t - had[i][2], th: rad((s.hdg ?? 0) - 90), of: { origin: s.origin, n0: s.fn ?? s.n0, planes: s.planes, surv: s.surv } }; }); // back: who came down on this deck, for the picture and the time she must hold into the wind; of: the strike they were, so the picture finds each plane where she was
    const fuelN = Math.round(back * (1 - fF)), darkN = Math.round(back * fF * (1 - fD)), lostN = fuelN + darkN + ditched;
    if (s.side === 'us') { bump('lostFuel', fuelN); bump('lostDark', darkN); bump('lostRoom', ditched); bump('backOK', Math.round(back) - lostN); }
    // say what really cost them: the fuel, the dark, or no room on the decks left to us
    const parts = [fuelN && `${fuelN} that ran out of fuel and ditched`, darkN && `${darkN} trying to land in the dark`, ditched && `${ditched} that could not find room on a deck`].filter(Boolean);
    const why = parts.length > 1 ? `${lostN} planes: ${andList(parts)}` : `${lostN} planes ${parts[0]?.replace(/^\d+ /, '') || ''}`;
    if (s.side === 'us' && lostN > 0) action(home, `${s.name} is back, but we lost ${why}.`, true);
  }
  if (s.landAir) { const L = s.landAir; home.air.bomber += Math.round(L.bomber * surv.B); home.air.dive += Math.round(L.dive * surv.D); home.air.fighter += Math.round(L.fighter * surv.F); }
  endStrike(s);
  const R = s.side === 'us' && home.raid;
  if (R && s.target === 'base:' + R.base && R.stage === 'strike' && !strikes.some(x => x.home === home.id && x.side === 'us')) decideUS(home, 'struck');
}

/* ---------------- one resolver for every attack: carrier strikes, land bombers, raids on bases ---------------- */
const shipHits = (r, test = () => true) => r.hits.filter(h => !h.carrier && h.severity !== 'light' && test(h)).length;
const lostOf = r => r.lost.F + r.lost.D + r.lost.T + r.lost.B;
const pl = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
// The attack run begins: the combat model settles the attack here, once, and battle.js lays the result out in time. From now on the
// strike carries that record, and each part of it takes effect when the clock reaches it (stepAttack).
// In sight of the enemy the leader looks over what is there. With another carrier group in view (20 miles) he weighs each by its working carriers
// and by who is already going for it: a strike from several decks can divide, half for each, or all go for the better one; in the
// confusion some hold to the group they were sent for whatever is beside it.
const SEE_NM = 20;
// what a strike comes upon is what it attacks: with the carriers it was sent for nowhere near, and others of theirs within sight (a cripple left where the report put them), it takes those
function meetOther(s) {
  if (s.target.startsWith('base:')) return; const t = strikeTgt(s); if (!t || !(t.carriers || []).length || gdist(s, t) < 45) return;
  const o = (s.side === 'us' ? JP : US).filter(g => g !== t && !g.inPort && !g.away && (g.speed > 0 || g.of) && (g.carriers || []).some(k => k.dmg < 2) && gdist(s, g) < 45 && gdist(g, s.aim) < 60).sort((a, b) => gdist(s, a) - gdist(s, b))[0]; if (o) s.target = o.id;
}
const goalOf = s => s.goal || (s.aimShips ? 'ships' : undefined); // what a strike on a base was sent for (aimShips: saves from before January 2027)
function choosePrey(s, tgt) {
  if (goalOf(s) === 'ships' && !s.chose && s.target.startsWith('base:')) { // sent for the ships of a port, and they have sailed: their wakes show from the air, so the leader takes the biggest group he can see
    s.chose = true; const at = tgt.sea || tgt, n = g => g.shipsArr.reduce((a, x) => a + (x.sunk ? 0 : x.count ?? 1), 0) + (g.carriers || []).filter(k => k.dmg < 2).length * 5; if (JP.some(g => (g.speed || 0) < 1 && gdist(g, at) < 30 && n(g))) return tgt;
    const o = JP.filter(g => !g.away && n(g) && gdist(g, at) < 50).sort((a, b) => n(b) - n(a) + (gdist(a, at) - gdist(b, at)) / 10)[0]; if (o) { s.target = o.id; s.aim = { lat: o.lat, lon: o.lon }; s.search = { wps: [], found: true }; return o; } return tgt; }
  if (s.chose || s.target.startsWith('base:') || !(tgt.carriers || []).length) return tgt; s.chose = true;
  const own = strikes.filter(x => x !== s && x.side === s.side && x.phase !== 'home');
  const worth = g => g.carriers.reduce((a, k) => a + (k.dmg >= 2 ? 0 : k.dmg >= 1 ? 0.3 : 1), 0) * Math.pow(0.65, own.filter(x => x.target === g.id && gdist(x, g) < 45).length) * (g === tgt ? 1.1 : 1) - gdist(g, tgt) / 80;
  const seen = (s.side === 'us' ? JP : US).filter(g => g === tgt || (!g.away && !g.inPort && (g.carriers || []).some(k => k.dmg < 2) && gdist(g, tgt) < SEE_NM)).map(g => ({ g, w: worth(g) })).sort((a, b) => b.w - a.w);
  if (seen.length < 2 || rnd() < 0.15) return tgt;
  const [a, b] = seen, isF = x => kindOf(x.type) === 'F', decks = [...new Set(s.planes.filter(x => !isF(x) && x.n > 0).map(x => x.src))];
  if (s.share && decks.length > 1 && b.w > 0.4 * a.w && rnd() < 0.8) { const first = a.g === tgt ? a.g : b.g === tgt ? b.g : a.g; divide(s, first === a.g ? b.g : a.g, decks.slice(Math.ceil(decks.length / 2))); if (first !== tgt) turnTo(s, first); return first; }
  if (a.g !== tgt) { turnTo(s, a.g); strikeNews(s, `${s.fromBase ? 'They have' : `${s.name} has`} two carrier groups in sight and ${s.fromBase ? 'are' : 'is'} going for the fresher one.`, false); }
  return a.g;
}
const turnTo = (s, g) => { s.target = g.id; s.aim = { lat: g.lat, lon: g.lon }; s.search = { wps: [], vis: 1, ...(s.search || {}), found: true }; };
function divide(s, other, decks) {
  const full = s.planes, name = s.name, goes = x => decks.includes(x.src), cut = on => (s.share || []).map(x => decks.includes(x.n) === on ? x : { ...x, f: 0, d: 0, t: 0 }), size = x => { x.n = x.planes.reduce((a, p) => a + p.n, 0); x.n0 = x.n; x.comp = compFrom(x.planes); };
  s.fn ??= s.n0; const two = { ...s, id: 's' + (++sid), name: `${name} (second group)`, planes: full.filter(goes), share: cut(true), whole: true, split: { t: T, from: s.id, planes: full } };
  Object.assign(s, { name: `${name} (first group)`, planes: full.filter(x => !goes(x)), share: cut(false), whole: true, split: { t: T, planes: full } }); size(s); size(two); turnTo(two, other);
  strikes.push(two); hooks.onStrikeLaunched(two); strikeNews(s, `${name} has two carrier groups in sight and is dividing: ${s.n} planes for one, ${two.n} for the other.`, false);
}
// fighters of other carrier forces of the same side close by meet the raid too, fewer the farther off: the same curve the commanders reckon with (lendNm in decide.js, half of them at 35 miles).
// A force that is itself being attacked keeps its own, and nobody lends the same fighters twice
function lentTo(tgt) {
  const side = sideOf(tgt), busy = strikes.filter(x => x.phase === 'attack' && x.side !== side && x.battle && !x.battle.base), out = [];
  for (const g of side === 'us' ? US : JP) {
    if (g === tgt || g.inPort || g.away || (g.speed || 0) < 1 || !(g.carriers || []).length || busy.some(x => x.battle.key === g.id)) continue;
    const n = Math.round(C.capOf(g.carriers, side) * lendNm(gdist(g, tgt))) - busy.reduce((a, x) => a + (x.battle.lent || []).reduce((b, l) => b + (l.id === g.id ? l.n : 0), 0), 0);
    if (n >= 2) out.push({ id: g.id, n, lost: 0, brg: Math.round(gbear(tgt, g)) });
  }
  return out;
}
// the defenders' losses fall on every force that sent fighters, by how many each sent
function capLost(b, tgt, n) {
  const all = [{ id: null, n: b.own ?? 1e9, lost: b.ownLost || 0 }, ...(b.lent || [])];
  for (; n > 0; n--) { const l = all.filter(x => x.lost < x.n).sort((x, y) => (x.lost + 1) / x.n - (y.lost + 1) / y.n)[0] || all[0]; l.lost++; C.loseFighters((l.id ? unitById(l.id) : tgt)?.carriers, 1); }
  b.ownLost = all[0].lost;
}
const lentWords = (b, us) => us && b.lent?.length ? b.lent.map(l => `${l.n} from ${unitById(l.id)?.short || 'our friends'}`).join(' and ') : '';
function beginAttack(s, tgt) {
  const atBase = s.target.startsWith('base:');
  const a = { rnd, t: T, side: s.side, land: !!s.land, whole: !!s.whole, planes: s.planes.filter(p => p.n > 0) };
  if (atBase) {
    const b = tgt, anchored = (s.side === 'us' ? JP.filter(g => g.speed < 1 && gdist(g, b.sea || b) < 30) : US.filter(u => u.inPort === b.id))
      .map(g => ({ carriers: g.carriers || [], ships: g.shipsArr || [], g }));
    a.target = { kind: 'base', base: b, warned: s.side !== 'us' || !!b.radar || T - (b.alertT ?? -1e9) < 720, anchored, ...(goalOf(s) ? { aim: goalOf(s) } : {}) };
  } else a.target = { kind: 'fleet', carriers: tgt.carriers || [], ships: tgt.shipsArr || [], moving: (tgt.speed || 0) >= 1 };
  const lent = atBase ? [] : lentTo(tgt), own = atBase ? 0 : C.capOf(tgt.carriers, sideOf(tgt)); if (lent.length) { a.target.cap = own + lent.reduce((q, l) => q + l.n, 0); bump('lentCap'); }
  // another strike of ours over the same ships within some twenty minutes: their guns are shared out between the two
  if (!atBase) a.joint = strikes.filter(x => x !== s && x.side === s.side && x.target === s.target && (x.phase === 'attack' || x.phase === 'out' && gdist(x, tgt) < 50 || T - (x.hitT ?? -1e9) < 20)).reduce((q, x) => q + x.n, 0) / Math.max(1, s.n);
  // what was actually struck, by attacker (us/jp, carrier or land planes) and target kind: the regression counts these
  bump(`hit:${s.side}${s.land ? 'L' : 'C'}:${atBase ? (a.target.anchored.some(g => g.ships.length || g.carriers.length) ? 'base+ships' : 'base') : forceOf(tgt).kind}`);
  const seed = (Math.round(T * 60) * 2654435761 + (+s.id.slice(1) || 0) * 40503) >>> 0; // its own random stream: laying the attack out in time never disturbs the war's
  s.battle = B.plan(C.resolveAttack(a), { id: s.id, key: atBase ? null : tgt.id, base: atBase, side: s.side, land: !!s.land, t: T, brg: gbear(tgt, s), seed });
  if (lent.length) Object.assign(s.battle, { lent, own });
  { const h = strikeHome(s); s.battle.brgHome = h ? gbear(tgt, h) : s.battle.brg; }
  s.battle.cvBefore = (tgt.carriers || []).some(k => k.dmg < 2); s.battle.d0 = gdist(s, strikeHome(s) || s);
  s.phase = 'attack'; stepAttack(s, tgt);
}
// a port is attacked: every force lying there goes to its guns and begins to raise steam (alarm: when the first bombs fell). An hour or so later the Japanese admiral
// decides whether to stay or put to sea (portCheck); ours wait for the Admiral's word. The close-up view has the ships at anchor slip and move from the same moment
const rouseOne = (g, t, brg) => { g.alarm = g.alarm && t - g.alarm.t < 720 ? { ...g.alarm, last: t, n: g.alarm.n + (t - g.alarm.last > 90 ? 1 : 0), brg } : { t, last: t, n: 1, brg }; };
const settle = (h, g) => { if (!g || (g.speed || 0) >= 1 || (US.includes(g) && !g.inPort)) return; const b = g.inPort ? BASE[g.inPort] : nearestBase(g, () => true); if (b && gdist(g, b.sea || b) < 30) hulks.push({ base: b.id, g: g.id, name: h.name, key: h.key.n || null, type: h.key.type || 'DD', cls: h.key.cls || '', side: US.includes(g) ? 'us' : 'jp', t: T }); };
function rouse(s, b, p) { if (s.side === 'us') { for (const g of JP) if ((g.speed || 0) < 1 && gdist(g, b.sea || b) < 30) rouseOne(g, p.tW, s.battle.brg); } else for (const u of US) if (u.inPort === b.id) rouseOne(u, p.tW, s.battle.brg); }
function portCheck(g) {
  const A = g.alarm; if (!A) return; if (T - A.last > 720 && !g.sortie) { g.alarm = null; return; } if ((g.speed || 0) >= 1 && !g.sortie) { g.alarm = null; return; }
  if (g.sortie || A.asked === A.last || T < A.last + 15 || g.invKey || g.steer || fighting(g) || (g.carriers || []).some(k => k.dmg === 1)) return; A.asked = A.last;
  const ships = g.shipsArr.filter(s => !s.sunk), n = ships.reduce((a, s) => a + (s.count ?? 1), 0) + (g.carriers || []).filter(k => k.dmg < 2).length; if (!n) return;
  const nm = JP_CMDR[g.id] || g.commander, adm = jpAdmiral(nm), hurt = ships.filter(s => s.damaged && s.damaged !== 'light').length;
  const actor = { id: g.id, side: 'jp', type: 'tf', name: g.name, cmdr: adm ? lastName(adm.name) : nm, personality: personalityOf(adm?.traits || []), leash: 'free', mission: { kind: 'patrol', target: { lat: g.lat, lon: g.lon }, r: 300 }, ledger: g.ledger || (g.ledger = {}) };
  const view = { t: T, hour: localHour(g.lon), pos: { lat: g.lat, lon: g.lon }, tracks: intel.view(jpBook, g, T, 1000), own: { carriers: g.carriers || [], ships, fuel: 0.8, fast: 30, cruise: 16 }, home: { pos: { lat: g.lat, lon: g.lon }, name: 'port' }, spotted: T, hitH: 0, friends: [], raided: { name: g.name, ships: n, hurt, raids: A.n } };
  const d = decide(actor, view, { rnd, event: 'raided', salt }); emitTrace(g.id, d.trace); if (!d.option.do?.sortie) return; bump('sorties');
  const out = openWater(gdest(g, (A.brg + 180 + (rnd() - 0.5) * 70) % 360, 170)); g.sortie = { at: T + 25 + rnd() * 45, until: T + (30 + rnd() * 24) * 60, to: out, back: { lat: g.lat, lon: g.lon }, kn: hurt ? 12 : 20 };
}
// out of the way of the next raid until it is quiet, then back to where she lay; an operation that falls due meanwhile takes her from where she is
function sortieAI(g, dt) { const S = g.sortie, L = g.itin[g.leg]; if (T < S.at) { g.speed = 0; return true; } if (g.state === 'itin' && L && T >= L.depT) { g.sortie = g.alarm = null; return false; }
  if (T < S.until) { if (navMove(g, S.to, S.kn, dt)) S.to = openWater(gdest(S.to, rnd() * 360, 40)); return true; }
  if (navMove(g, S.back, 14, dt)) { g.speed = 0; g.sortie = g.alarm = null; } return true; }
const unitById = id => US.find(u => u.id === id) || JP.find(g => g.id === id);
// where the attackers are: running in from 17 miles, over the target while the bombs fall, then out toward home
function placeAttack(s, tgt) {
  const b = s.battle, over = b.base ? tgt.sea || tgt : tgt, v = B.RUN_KN / 60; let p = b.passes[Math.max(0, b.now)], d, brg = b.brg;
  const nx = b.passes[b.now + 1]; if (nx && T >= p.tEnd - 1e-6) p = nx; // the next group is on its own now
  if (T < p.tIn) { Object.assign(s, holding(b, tgt, p)); return; }
  if (T > p.tLast) { d = Math.max(0, T - p.tLast - B.LINGER) * v; brg = b.brgHome ?? b.brg; } else d = cl((p.tW - T) * v, 0, B.RUN_NM);
  const q = gdest(over, brg, d); s.lat = q.lat; s.lon = q.lon; s.speed = B.RUN_KN; s.hdg = (brg + (T > p.tLast ? 0 : 180)) % 360;
}
// a group waiting its turn: wide left-hand circles where the run will begin, a whole number of them, so that it comes out of the last one heading in
function holding(b, tgt, p) {
  const over = b.base ? tgt.sea || tgt : tgt, t0 = Math.min(b.holdT ?? b.t0, p.tIn - 1), len = p.tIn - t0, laps = Math.max(1, Math.round(len / 5.4)), a = 360 * laps * cl((T - t0) / len, 0, 1), rr = B.RUN_KN / 60 * len / (2 * Math.PI * laps);
  const q = gdest(gdest(gdest(over, b.brg, B.RUN_NM), b.brg + 90, rr), b.brg - 90 - a, rr); return { lat: q.lat, lon: q.lon, speed: B.RUN_KN, hdg: (b.brg + 540 - a % 360) % 360 };
}
/** is the whole of a strike circling, waiting for its turn to go in? */
export const isCircling = s => s.phase === 'attack' ? !!s.battle?.passes[s.battle.now + 1] && T < s.battle.passes[s.battle.now + 1].tIn && (s.battle.now < 0 || T >= s.battle.passes[s.battle.now].tEnd) : s.circT != null && T - s.circT < 1;
/** the planes of a strike that are not in the attack going on now, and where they wait; null when all of them are in it */
export function waitingOf(s) {
  const b = s.battle, p = b?.passes[b.now], nx = b?.passes[b.now + 1], tgt = b && (b.base ? BASE[b.r.base.id] : unitById(b.key)); if (!p || !nx || !tgt || T >= p.tEnd) return null;
  const { stay } = splitGroup(s, p); return stay.length ? { ...s, ...holding(b, tgt, nx), planes: stay, since: b.holdT ?? b.t0 } : null;
}
// at anchor or alongside: in a port of its own, not merely stopped (a force caught stopped at sea gets under way when it is attacked)
const lying = (f, r = 30) => !!f.inPort || !f.unload /* off a beach, with steam up */ && BASES.some(b => (f.carriers && US.includes(f) ? friendly(b) : b.owner === 'jp') && gdist(b.sea || b, f) < r);
function stepAttack(s, tgt) {
  const b = s.battle, r = b.r; if (!tgt) { finishAttack(s, null); return; }
  while (s.phase === 'attack' && b.ei < b.ev.length && b.ev[b.ei].t <= T + 1e-6) {
    const e = b.ev[b.ei];
    if (e.k === 'pass') {
      if (!b.base && bombsFalling(tgt) && tgt.fight.by !== s.id) { B.delay(b, e.i, Math.max(4.5, (tgt.fight.last ?? tgt.fight.until) - T + 0.5)); b.holdT = T; break; } // one group at a time goes in
      b.now = e.i; b.holdT = T; const p = b.passes[e.i], moving = (tgt.speed || 0) >= 1 || !b.base && !lying(tgt);
      if (!b.base) {
        // carriers ring for flank speed when the planes are sighted, whatever they were making; turning and dodging, the force makes good about two thirds of it; so do cruisers and destroyers, and transports what they can; not onto a shore
        const hdg = tgt.hdg || 0, ahead = gdest(tgt, hdg, 6), kn = moving && gdist(nearestWater(ahead), ahead) < 1 ? Math.min((tgt.carriers || []).some(k => k.dmg < 2) ? 19 : ((tgt.shipsArr || []).some(x => /^A[PKO]$/.test(x.type) && !x.sunk) ? 8 : 16), holdKn(tgt, T)) : 0;
        tgt.fight = { until: p.tEnd, last: p.tLast, hdg, kn, anchored: !moving, by: s.id }; p.guide = { lat: tgt.lat, lon: tgt.lon, hdg, kn, anchored: !moving };
        const n = p.els.reduce((x, y) => x + y.n, 0) + p.esc, about = n < 8 ? 'A few' : `About ${Math.round(n / 5) * 5}`;
        if (s.side === 'jp') { tgt.spottedT = T; action(tgt, e.i ? 'A second group is coming in.' : `${about} enemy planes ${B.RUN_NM} miles out and closing.${p.cap > 1 ? ` ${b.own === 0 ? `Fighters are going in: ${lentWords(b, true)}.` : `Our fighters are going in${b.lent ? `, with ${lentWords(b, true)}` : ''}.`}` : ''}`, false, { quiet: true }); }
        else strikeNews(s, e.i ? 'The second group has found them and is going in.' : `${s.fromBase ? 'They have' : `${s.name} has`} the enemy in sight and ${s.fromBase ? 'are' : 'is'} going in.${b.passes.length > 1 ? ` The first group is ${about.toLowerCase()} planes; the rest wait their turn.` : ''}`, false, { quiet: true });
        hooks.onAttack(s, p);
      } else { rouse(s, tgt, p); if (shown(s, tgt)) hooks.onAttack(s, p); }
      if (!b.base && !moving && !tgt.inPort) rouseOne(tgt, p.tW, b.brg);
    } else if (e.k === 'cap') { if (b.base) tgt.air.fighter = Math.max(0, tgt.air.fighter - e.n); else capLost(b, tgt, e.n); }
    else if (e.k === 'hit') {
      const h = r.hits[e.h], ship = B.shipOf(h.key, tgt, unitById); if (ship && h.carrier && !(ship.dmg >= 1)) ship.deckAt = { at: T, f: ship.f, d: ship.d, t: ship.t, launchT: ship.launchT }; /* what she had aboard as she was struck: the planes on her deck (view/deckfire.js) */ if (ship) C.applyHit(ship, h, T, h.carrier ? C.aloftKeep(ship, s.side === 'us' ? 'jp' : 'us') : 0, e.last); if (ship && h.carrier) { (ship.struckAt ||= []).push(T); if (e.torp) (ship.torpAt ||= []).push(ship.struckAt.length - 1); } /* when each bomb or torpedo struck her: the close-up view burns her accordingly */ if (ship && h.carrier && e.last && !b.base && !tgt.inPort) wounded(ship, h, tgt, s.side === 'us' ? 'jp' : 'us', e.t); if (ship) bigHit(s, tgt, b, e, h); if (e.last && !h.carrier && h.severity === 'sunk') settle(h, b.base ? unitById(h.key.g) : tgt);
      if (e.first && !b.base) { tgt.attackedAt = T; hooks.onBattle({ lat: tgt.lat, lon: tgt.lon, t: T }); }
    } else if (e.k === 'base') { C.applyBase(tgt, r.base); worksHit(tgt, r.base); hooks.onBattle({ lat: tgt.lat, lon: tgt.lon, t: T }); }
    else if (e.k === 'part') { partGroup(s, tgt, b.passes[e.i]); if (!b.base) hooks.onBattle({ lat: tgt.lat, lon: tgt.lon, t: T }); }
    b.ei++;
    if (e.k === 'end') { finishAttack(s, tgt); return; }
  }
  placeAttack(s, tgt);
}
// she cannot keep up: the force stays by her while she is saved, or leaves her with a few escorts when she will not be
function wounded(k, h, o, side, t = T) {
  const w = woundOf(k, h, t, o); if (k.dmg < 2) { if (w) { w.was = k.wound || null; k.wound = w; } return; }
  wrecks = wrecks.filter(x => T - x.t < WRECKED); w.was = k.wound || null; k.wound = w; if (!wrecks.some(x => x.n === k.n && x.side === side)) wrecks.push(wreckOf(k, w, o, side, T, wrecks));
}
// a force held back by a crippled carrier, with sound ones beside her: her admiral looks at it when the attack is over, and again every hour or after the
// next one, and weighs staying against leaving her a few escorts (sim/decide.js: stay_by, part). Both sides
function crippleCheck(o, side) {
  if (o.inPort || fighting(o) || o.away || !(o.carriers || []).some(k => k.wound && k.dmg === 1)) return; const at = Math.max(o.attackedAt ?? 0, ...o.carriers.map(k => k.wound?.t ?? 0)); if (o.stood && o.stood.at === at && T - o.stood.t < 60) return;
  const P = partyOf(o, T, wrecks); if (!P) return; const first = o.stood?.at !== at, name = andList(P.hurt.map(k => k.n)); o.stood = { at, t: T };
  const X = { name, sound: P.sound, hurt: P.hurt.length, n: P.picks.length, H: P.H, kn: P.kn }; let actor, view;
  if (side === 'us') { actor = actorOf(o); view = viewOf(o); } else { const nm = JP_CMDR[o.id] || o.commander, adm = jpAdmiral(nm), hb = jpHome(o); actor = { id: o.id, side: 'jp', type: 'tf', name: o.name, cmdr: adm ? lastName(adm.name) : nm, personality: personalityOf(adm?.traits || []), leash: 'free', mission: { kind: 'patrol', target: { lat: o.lat, lon: o.lon }, r: 300 }, ledger: o.ledger || (o.ledger = {}) };
    view = { t: T, hour: localHour(o.lon), pos: { lat: o.lat, lon: o.lon }, tracks: intel.view(jpBook, o, T, 1000), own: { carriers: o.carriers, ships: o.shipsArr.filter(s => !s.sunk), fuel: 0.8, fast: 30, cruise: 16 }, home: { pos: { lat: hb.lat, lon: hb.lon }, name: hb.short }, spotted: o.spottedT ?? null, hitH: o.attackedAt != null ? (T - o.attackedAt) / 60 : null, friends: [] }; }
  const d = decide(actor, { ...view, cripple: X }, { rnd, event: 'crippled', salt }); emitTrace(o.id, d.trace);
  if (d.option.do?.part) part(o, side, P, name); else if (first && side === 'us') say(o, `We are staying with ${name} until she can move.`, false, true);
}
// the ships change hands and nothing else does: the same ships, in the same water, under another flag
function shift(from, to, picks) {
  for (const { s, n } of picks) if (s.count > 1 && n < s.count) { s.count -= n; to.shipsArr.push({ ...s, count: n }); }
    else { from.shipsArr.splice(from.shipsArr.indexOf(s), 1); to.shipsArr.push(s); const k = from.carriers.find(c => c.n === s.name); if (k) { from.carriers.splice(from.carriers.indexOf(k), 1); to.carriers.push(k); } }
}
const relist = g => { const ds = describeShips(g.shipsArr.filter(s => !s.sunk)); g.desc = ds.text; g.ships = ds.total; g.label = ds.cv ? 'Carrier force' : g.label; };
function part(o, side, P, name) {
  if (side === 'us') {
    const cmdr = freeAdmiral(); if (!cmdr) return; while (US.some(u => u.id === 'tf' + nextTF)) nextTF++; const num = nextTF++, names = [`${['a', 'two', 'three', 'four'][P.n - 1]} destroyer${P.n > 1 ? 's' : ''}`, ...P.picks.filter(p => /^C[AL]$/.test(p.s.type)).map(p => p.s.name)];
    const u = { id: 'tf' + num, name: `Task Force ${num}`, short: `TF ${num}`, cmdr, base: o.base, lat: o.lat, lon: o.lon, shipsArr: [], carriers: [], capShare: 0.5, order: { posture: 'return', obj: { ...o.order.obj }, base: o.base } };
    initUS(u); shift(o, u, P.picks); refitUnit(o); refitUnit(u); Object.assign(u, { fuel: o.fuel, hdg: o.hdg, speed: o.speed, attackedAt: o.attackedAt, spottedT: o.spottedT, of: o.id }); US.push(u); makeCmdr(cmdr, u); setOrder(u, { posture: 'return', base: repairBase(u).id });
    hooks.onParted(o, u, P.picks); hooks.onUnitAdded(u); news.push({ t: T, text: `${u.short} formed around ${name}` });
    say(o, `Leaving ${name} behind with ${andList(names)}, as ${u.short} under ${CMDRS[cmdr].full}. ${P.hurt.length > 1 ? 'They make' : 'She makes'} for ${BASE[u.order.base].short}; the rest of us can move again.`, true, false, { short: `${name} left behind as ${u.short}.` });
  } else {
    let i = 1; while (JP.some(g => g.id === `${o.id}-${i}`)) i++; const g = { ...o, id: `${o.id}-${i}`, name: `${name} group`, shipsArr: [], carriers: [], itin: [], leg: 0, state: 'retire', of: o.id, ledger: {}, steer: null, station: null, atSea: false, plan: null, pendingLaunch: null, baseStrike: null, nav: null, wander: null, stood: null, lostShips: 0, opId: null };
    shift(o, g, P.picks); relist(o); relist(g); g.retireTo = jpHome(g).id; g.retireUntil = T; JP.push(g); hooks.onParted(o, g, P.picks);
  }
  bump('parted');
}
// once she is out of the yard (or gone) and lies in the same port as the force she came from, her ships go back to it
function rejoin() {
  for (const u of US.slice()) { if (!u.of) continue; const f = US.find(x => x.id === u.of); if (!f) { delete u.of; continue; } if (!u.inPort || f.inPort !== u.inPort || u.carriers.some(k => k.dmg === 1)) continue; const lost = u.shipsArr.filter(s => s.sunk);
    moveShips(u, f, u.shipsArr.filter(s => !s.sunk).map(s => ({ s, n: s.count || 1 }))); f.shipsArr.push(...lost); f.carriers.push(...u.carriers.splice(0)); refitUnit(f); retireUnit(u, f); news.push({ t: T, text: `${u.short} rejoined ${f.short}` }); say(f, `The ships of ${u.short} are back with us at ${BASE[f.inPort].short}.`, false, true); }
  for (const g of JP.slice()) { if (!g.of || g.state !== 'retire' || (g.speed || 0) > 0 || g.carriers.some(k => k.dmg === 1)) continue; const f = JP.find(x => x.id === g.of); if (!f || (f.speed || 0) > 0 || f.atSea || f.away) continue;
    if (gdist(f, g) < 25) { shift(g, f, g.shipsArr.slice().map(s => ({ s, n: s.count || 1 }))); f.carriers.push(...g.carriers.splice(0)); relist(f); hooks.onUnitChanged(f); removeJP(g); } else { const b = nearestBase(f, b => b.owner === 'jp'); if (b && gdist(f, b.sea || b) < 25) g.retireTo = b.id; } }
}
// a carrier or battleship hit, told at once: what has struck her so far in this attack, and how she stands
const FLASH = /^(CV|BB|BC)/;
function bigHit(s, tgt, b, e, h) {
  const type = h.key.type || (h.carrier ? 'CV' : ''); if (!h.carrier && !FLASH.test(type)) return;
  const got = b.ev.slice(0, b.ei + 1).filter(x => x.k === 'hit' && x.h === e.h), torps = got.filter(x => x.torp).length;
  hooks.onShipHit({ id: s.id + ':' + e.h, side: s.side === 'us' ? 'jp' : 'us', force: h.key.g || tgt.id, name: h.name || h.key.n, type, bombs: got.length - torps, torps, last: !!e.last, state: e.last && (h.severity === 'sunk' || h.after?.dmg >= 2) ? 'sinking' : h.carrier && h.after?.dmg >= 1 ? 'out' : '' });
}
// which planes of a strike are in this part of the attack and which are not: its bombers by type and ship, the fighters by its share of the escort
function splitGroup(s, p) {
  const all = s.battle.passes.reduce((a, x) => a + x.esc, 0) || 1, q = cl(p.esc / all, 0, 1), sh = s.share || [], mine = x => p.els.some(e => e.type === x.type && (e.src ?? null) === (x.src ?? null)), isF = x => kindOf(x.type) === 'F';
  const fN = x => { const k = sh.find(c => c.n === x.src); return Math.round((k ? k.f : x.n) * q); };
  return { go: s.planes.filter(x => isF(x) || mine(x)).map(x => isF(x) ? { ...x, n: Math.min(x.n, fN(x)) } : x), stay: s.planes.filter(x => isF(x) || !mine(x)).map(x => isF(x) ? { ...x, n: Math.max(0, x.n - fN(x)) } : x).filter(x => x.n > 0) };
}
// the first group has done its work and goes home on its own; the rest are still looking for their chance
function partGroup(s, tgt, p) {
  if (!s.share) return; // land-based groups go home together
  const b = s.battle, brg = b.brgHome ?? b.brg, out = gdest(b.base ? tgt.sea || tgt : tgt, brg, Math.max(0, p.tEnd - p.tLast - B.LINGER) * B.RUN_KN / 60); // where its planes have got to on the way out
  const r = s.battle.r, all = s.battle.passes.reduce((a, x) => a + x.esc, 0) || 1, q = cl(p.esc / all, 0, 1);
  const has = (x, k) => p.els.some(e => C.P.types[e.type].kind === k && (e.src ?? null) === (x.n ?? null)), sh = s.share;
  const cut = sh.map(x => ({ f: Math.round(x.f * q), d: has(x, 'D') ? x.d : 0, t: has(x, 'T') ? x.t : 0 }));
  const live = x => ({ ...x, n: Math.round(x.n * (r.survFrac[kindOf(x.type)] ?? 1)) });
  const { go, stay } = splitGroup(s, p);
  const back = { ...s, of: s.id, lat: out.lat, lon: out.lon, hdg: brg, speed: B.RUN_KN, id: 's' + (++sid), phase: 'home', battle: null, surv: r.survFrac, parted: true, search: null, name: `${s.name} (first group)`, planes: go.map(live).filter(x => x.n > 0), share: sh.map((x, i) => ({ ...x, ...cut[i] })), msg: s.msg };
  back.n = back.planes.reduce((a, x) => a + x.n, 0); back.fn = s.fn ?? s.n0; back.n0 = back.n; back.comp = compFrom(back.planes); back.flown -= homeAdd(back, s.battle.d0);
  s.share = sh.map((x, i) => ({ ...x, f: x.f - cut[i].f, d: x.d - cut[i].d, t: x.t - cut[i].t })); s.planes = stay; s.n = s.planes.reduce((a, x) => a + x.n, 0); s.comp = compFrom(s.planes);
  strikes.push(back); hooks.onStrikeLaunched(back);
}
const homeAdd = (s, d0) => { const h = strikeHome(s); return h ? Math.max(0, gdist(s, h) - d0) : 0; }; // the run in and out is inside the radius the types are given
function finishAttack(s, tgt) {
  const b = s.battle; s.phase = 'home'; s.hitT = T; s.surv = b.r.survFrac;
  if (tgt) { placeAttack(s, tgt); s.flown -= homeAdd(s, b.d0); }
  s.planes = s.planes.map(p => ({ ...p, n: Math.round(p.n * (b.r.survFrac[kindOf(p.type)] ?? 1)) })); s.n = s.planes.reduce((x, p) => x + p.n, 0); s.comp = compFrom(s.planes);
  s.battle = null; if (!tgt) return;
  if (tgt.fight?.by === s.id) tgt.fight = null;
  const groups = {}, r = { ...b.r, hits: b.r.hits.map(h => ({ ...h, group: h.key.g ? (groups[h.key.g] ||= { g: unitById(h.key.g) }) : null })).filter(h => !h.group || h.group.g) };
  if (!b.base) C.crossDeck(tgt.carriers);
  if (!b.base || shown(s, tgt)) hooks.onAttackEnd(s, b, b.base ? (s.side === 'us' ? raidLine(tgt, r) : bombedLine(s, tgt, r)) : s.side === 'us' ? 'strike over' : 'attack over', b.base ? null : tallyOf(r, tgt)); attackDone(s, tgt, r, b.base, b.cvBefore);
}
// what an attack on ships came to, for the card and the radio: every ship hit, worst first, what each kind of plane did, and who did not come back
const KINDW = { CA: 'cruiser', CL: 'cruiser', BB: 'battleship', DD: 'destroyer' };
function tallyOf(r, tgt) {
  const by = new Map(), v = h => h.severity === 'sunk' ? 2 : h.severity === 'light' ? 0 : 1;
  for (const h of r.hits) { const id = h.name + (/^an? /.test(h.name) ? v(h) : ''), x = by.get(id) || { name: h.name, w: KINDW[h.type] || '', v: 0, n: 0, cv: !!h.carrier, force: h.group?.g?.id || tgt.id }; x.v = Math.max(x.v, v(h)); x.n++; by.set(id, x); }
  const ships = [...by.values()].sort((a, b) => b.v - a.v || b.cv - a.cv).map(x => ({ ...x, name: /^an? /.test(x.name) ? x.n > 1 ? `${NUMS[x.n] || x.n} ${x.name.replace(/^an? /, '')}s` : x.name : (x.w && !x.cv ? x.w + ' ' : '') + x.name, raw: x.name, state: x.v === 2 ? 'sinking' : x.v ? x.cv ? 'out of action' : 'badly damaged' : 'lightly hit' }));
  const sum = k => r.hits.reduce((a, h) => a + (h[k] || 0), 0);
  return { ships, sent: { ...r.sent }, bombs: sum('bombs'), torps: sum('torps'), lost: lostOf(r), n: r.sent.F + r.sent.D + r.sent.T + r.sent.B };
}
const scored = n => n ? pl(n, 'hit') : 'no hits';
function hitLine(q, ours) {
  const s = q.sent, a = q.ships.length ? andList(q.ships.map(x => `${x.name} ${x.state}`)) : 'no hits', how = [s.D + s.B && `${pl(s.D + s.B, s.D ? 'dive bomber' : 'bomber')}, ${scored(q.bombs)}`, s.T && `${pl(s.T, 'torpedo plane')}, ${scored(q.torps)}`].filter(Boolean).join('; ');
  return `${a}.${q.ships.length && how ? ` ${how}.` : ''} ${ours ? `We lost ${q.lost || 'none'} of ${pl(q.n, 'plane')}.` : `They lost ${q.lost ? 'about ' + q.lost : 'none'} of ${pl(q.n, 'plane')}.`}`;
}
// when a carrier battle has gone quiet, one report of where both sides stand: what we have left, what they lost, what of theirs is still out there
function fought(u, r, theirs) { const b = u.tally && T - u.tally.t < 600 ? u.tally : (u.tally = { t0: T, jp: {} }); b.t = T; if (theirs) for (const h of r.hits) if (h.carrier) b.jp[h.name] = Math.max(b.jp[h.name] || 0, h.severity === 'sunk' ? 2 : h.severity === 'light' ? 0 : 1); }
function standing() {
  for (const u of US) {
    const b = u.tally; if (!b || T - b.t < 60 || fighting(u) || strikes.some(s => s.home === u.id && s.side === 'us')) continue; u.tally = null;
    const lost = u.carriers.filter(k => k.dmg >= 2 && (k.lostT ?? k.dmgT ?? -1e9) >= b.t0 - 60).map(k => k.n), hurt = u.carriers.filter(k => k.dmg === 1).map(k => k.n), ok = u.carriers.filter(k => k.dmg < 1), planes = ok.reduce((a, k) => a + k.f + k.d + k.t, 0);
    const jl = v => Object.entries(b.jp).filter(x => x[1] === v).map(x => x[0]), left = intel.view(usBook, u, T, 500).filter(t => !t.forecast && t.kind === 'carriers' && T - t.t < 360 && (t.est?.carriers ?? 1) > 0).sort((x, y) => gdist(u, x.pos) - gdist(u, y.pos))[0];
    const ours = [lost.length && `We lost ${andList(lost)}`, hurt.length && `${andList(hurt)} damaged`, ok.length ? `${ok.length === 1 ? ok[0].n : `${ok.length} carriers`} fit to fight, ${planes} planes` : 'no carrier can launch'].filter(Boolean).join('; ');
    const them = [jl(2).length && `${andList(jl(2))} sunk or sinking`, jl(1).length && `${andList(jl(1))} out of action`].filter(Boolean).join('; ') || 'No carriers of theirs hurt that we know of';
    const text = `After the battle: ${them}. ${ours[0].toUpperCase() + ours.slice(1)}.${left ? ` Still out there: ${believed(left)}, ${Math.round(gdist(u, left.pos) / 10) * 10} miles ${compass(gbear(u, left.pos))}.` : ''}`; action(u, text, true, { short: text, vital: true });
  }
}
// what the attack leaves behind: reports, what each side now knows, losses
// an attack on a base that gets a card of its own, with Watch, like one on a force: a carrier strike by us, or by them on a base of ours, and any raid on a port
// where a force of ours lies. The land bombers' daily round is told when it is over
// a raid that went for the wharves or the stores: less comes in by sea until they are mended, and what burnt is gone (sim/supply.js)
function worksHit(b, r) { if (r.dock != null) { b.dock = Math.max(b.dock || 0, r.dock); b.dockT = T; } if (r.burnt) { const was = b.sup ?? 1; r.days = was * r.burnt * SU.holds(b); b.sup = was * (1 - r.burnt); b.fireT = T; } }
const worksTxt = (b, r) => r.base.dock != null ? r.base.dock > r.base.dock0 ? `Docks ${r.base.dock >= 2 ? 'wrecked: little gets in' : 'damaged: less gets in'} for about ${r.base.dock * SU.SP.quayDays} days.` : 'Little damage to the docks.' : r.base.burnt ? r.base.burnt >= 0.12 ? `Fuel and stores burning: about ${Math.round(r.base.days) > 1 ? `${Math.round(r.base.days)} days'` : "a day's"} worth gone.` : 'Little of the fuel burnt.' : '';
const shown = (s, b) => s.side === 'us' ? !s.land : !s.land && b.owner === 'us' && nearHome(b) || US.some(u => u.inPort === b.id);
const outFor = r => r.base.after >= 2 ? (r.base.after - 1) * 3 : 0; // a level of damage is mended every three days; at 2 or more the field cannot fly
// what the pilots saw of the ships in port: which went down, which were damaged, how many more were hit
function portHits(r) {
  const by = v => r.hits.filter(h => (h.severity === 'sunk' ? 2 : h.severity === 'light' ? 0 : 1) === v), words = l => { const one = l.filter(h => !/^an? /.test(h.name)).map(h => h.name), n = {}; for (const h of l) if (/^an? /.test(h.name)) n[h.name] = (n[h.name] || 0) + 1; return andList([...one, ...Object.entries(n).map(([k, c]) => c > 1 ? `${NUMS[c] || c} ${k.replace(/^an? /, '')}s` : k)]); };
  const s = by(2), d = by(1), l = by(0); return [s.length && `${words(s)} sunk`, d.length && `${words(d)} damaged`, l.length && `${words(l)} lightly hit`].filter(Boolean).join('; ');
}
const upper = x => x[0].toUpperCase() + x.slice(1), NUMS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
// what was destroyed, first of all: planes on the ground and in the air, then ships, then the place itself
const planesHit = r => { const g = r.base.destroyedTotal, a = r.cap.lost, n = g + a, w = n > 5 ? `About ${n} planes` : n === 1 ? 'One plane' : upper(`${NUMS[n]} planes`); return n ? `${w} destroyed${a && g ? `, ${NUMS[a] || a} of them in the air` : a ? ' in the air' : ' on the ground'}.` : 'No planes destroyed.'; };
const raidLine = (b, r) => `${b.short} hit${r.base.warned ? '' : ' by surprise'}. ${b.airfield || r.cap.lost ? planesHit(r) + ' ' : ''}${r.hits.length ? `Ships: ${portHits(r)}. ` : ''}${worksTxt(b, r) ? worksTxt(b, r) + (outFor(r) && b.airfield ? ` Field out for ${outFor(r)} days.` : '') : outFor(r) ? b.airfield ? `Field out for ${outFor(r)} days.` : 'Wharves and stores hit hard.' : b.airfield ? r.base.after > r.base.before ? 'Field damaged but still in use.' : 'Little damage to the field.' : r.base.after > r.base.before ? 'Some damage ashore.' : 'Little damage ashore.'}${lostOf(r) ? ` We lost ${pl(lostOf(r), 'plane')}.` : ' We lost none.'}`;
const bombedLine = (s, b, r) => { const add = r.base.after - r.base.before; return `${b.short} ${s.land ? 'bombed' : 'attacked'} by about ${Math.round(s.n0 / 5) * 5 || s.n0} ${s.land ? 'bombers' : 'carrier planes'}. ${b.owner === 'us' && r.base.destroyedTotal ? `We lost ${pl(r.base.destroyedTotal, 'plane')} on the ground. ` : ''}${add >= 2 ? 'Heavy damage.' : add ? 'Some damage.' : 'Little damage.'}`; };
function attackDone(s, tgt, r, atBase, cvBefore) {
  if (atBase) return s.side === 'us' ? raidResult(s, tgt, r) : baseHitByJapan(s, tgt, r);
  if (s.side === 'us') {
    const g = tgt; g.attackedAt = T; spotted(g, s.name, s.land ? 5 : 4, 0.9, 0.03, US.find(x => x.id === s.home));
    if (!s.land) { const h = US.find(x => x.id === s.home); if (h) sightedByJapan(h, 'enemy strike', strikeErr(h, g), 0.6, false, 0.03); }
    if (r.hits.some(h => h.carrier && h.severity !== 'light')) planner.events({ type: 'carriers_hit', group: g.id });
    g.lostShips = (g.lostShips || 0) + shipHits(r);
    if (!cvBefore && g.lostShips >= g.ships * 0.5 && g.state !== 'retire') { g.state = 'retire'; g.retireTo = g.invFrom || (nearestBase(g, b => b.owner === 'jp' && b.port >= 3) || BASE.truk).id; g.retireUntil = T + (g.invasion ? 0 : 14 * 1440); }
    for (const k of g.carriers || []) if (k.dmg >= 2 && !k.sunkNews) { k.sunkNews = true; news.push({ t: T, text: `${k.n} sunk by ${s.land ? BASE[s.fromBase].short + ' bombers' : US.find(x => x.id === s.home)?.short || 'US planes'}` }); }
    for (const h of r.hits) if ((h.carrier || CAPITAL.test(h.type || '')) && h.severity !== 'light') watchLoss(h.name, h.type || 'CV', h.severity === 'sunk' ? 'sunk' : 'hurt');
    if (s.land) return strikeNews(s, `They attacked the ${g.label.toLowerCase()}. ${C.summary(r, 'attacker')}`, true, { quiet: true });
    const head = cvBefore ? 'Strike over the enemy carriers.' : `Strike reached the ${g.label.toLowerCase()}.`;
    strikeNews(s, `${head} ${C.summary(r, 'attacker')}${r.cap.lost ? ` Our escorts claim ${r.cap.lost} of their fighters.` : ''}`, true, { quiet: true, short: `Strike over: ${hitLine(tallyOf(r, tgt), true)}` }); { const h = US.find(x => x.id === s.home); if (h && cvBefore) fought(h, r, true); } // (its card is the battle's own)
  } else {
    const u = tgt; u.attackedAt = T; u.spottedT = T; // being bombed is being found
    sightedByJapan(u, s.name, 5, 0.9, false, 0.03); // the strike saw what is there now
    if (!s.land) { const h = JP.find(x => x.id === s.home); if (h) spotted(h, 'strike on ' + u.short, strikeErr(h, u), 0.6, 0.03, u); }
    if (shipHits(r)) refitUnit(u);
    if (!s.land && u.carriers.length) planner.events({ type: 'battle', usClaimed: r.hits.filter(h => h.carrier && (h.severity === 'sunk' || h.severity === 'crippled')).length, lat: u.lat, lon: u.lon, cv: u.carriers.filter(k => k.dmg < 2).length });
    const who = s.land ? `twin-engine bombers from ${BASE[s.fromBase].short}` : 'enemy carrier planes';
    bump('jpStrikesOnUS'); action(u, `Under attack by ${who}. ${C.summary(r, 'defender')}${r.sunk.some(n => u.carriers.some(k => k.n === n)) ? '' : u.carriers.some(k => k.dmg === 1) ? ` Damage control is working on it.${holdKn(u, T) < 24 ? ' She is losing way.' : ''}` : ''}`, true, { quiet: true, short: `Attack over: ${hitLine(tallyOf(r, tgt), false)}` }); if (!s.land && u.carriers.length) fought(u, r, false);
    for (const k of u.carriers) if (k.dmg >= 2 && !k.sunkNews) { k.sunkNews = true; (W.gone = W.gone || []).push(k.n); news.push({ t: T, text: `${k.n} lost` }); }
    syncLosses(u);
  }
}
// finding a raider. keep: the odds an hour that a flying boat holds on to a force it has already found (kept: hours it can lose it for);
// planes: planes left at a raided base for a good chance (63%) that one follows the strike home, at least least; err: how well it reports her place
const HUNT = { keep: 0.6, kept: 2, planes: 15, least: 0.3, err: 35 };
// a US strike arrives over a Japanese base
function raidResult(s, b, r) {
  const u = US.find(x => x.id === s.home), warned = r.base.warned, add = r.base.after - r.base.before; b.dmgT = b.hitT = T;
  const destroyed = r.base.destroyedTotal, lost = lostOf(r), sent = s.n0;
  let shipTxt = '';
  for (const grp of new Set(r.hits.map(h => h.group).filter(Boolean))) {
    const g = grp.g, hs = r.hits.filter(h => h.group === grp); spotted(g, s.name, 3, 0.9, 0.03, u); // they have just bombed her: no likelier to mistake her than a strike at sea is
    g.lostShips = (g.lostShips || 0) + shipHits(r, h => h.group === grp);
    for (const h of hs) if ((h.carrier || CAPITAL.test(h.type || '')) && h.severity !== 'light') watchLoss(h.name, h.type || 'CV', h.severity === 'sunk' ? 'sunk' : 'hurt');
    for (const k of g.carriers || []) if (k.dmg >= 2 && !k.sunkNews) { k.sunkNews = true; news.push({ t: T, text: `${k.n} sunk at ${b.short}` }); }
  }
  const nShips = shipHits(r); if (r.hits.length) shipTxt = ` In the anchorage: ${portHits(r)}.`; if (u) { u.struckBase = b.id; u.struckT = T; }
  if (u && u.raid) u.raid.hits.push({ destroyed: destroyed + r.cap.lost, lost, sent, dmg: add });
  planner.events({ type: 'raid', base: b.id, land: !u, cv: u ? u.carriers.filter(k => k.dmg < 2).length : 0 });
  if (r.hits.some(h => h.carrier && h.severity !== 'light')) planner.events({ type: 'carriers_hit' });
  const outDays = outFor(r);
  const dmgTxt = !b.airfield ? add ? `Wharves and stores ${outDays ? 'hit hard' : 'damaged'}${r.base.after >= 3 ? ', fuel burning' : ''}.` : 'Little damage ashore.' : outDays ? `${r.base.after >= 3 ? 'Fuel dumps burning, hangars and runway' : 'Hangars and runway'} hit hard: the field is out of action for about ${outDays} days, no patrols or strikes from it.` : add ? b.airfield >= 2 ? 'Part of the field is out of action, but planes can still fly from it.' : 'Some damage to the field and its buildings.' : 'Little damage to the field itself.';
  const met = warned ? (r.cap.up > 2 ? 'They were waiting for us, with fighters up.' : 'They knew we were coming, but had few fighters to send up.') : 'We caught them by surprise.';
  const gnd = destroyed ? `${destroyed === 1 ? 'One plane' : `About ${destroyed} planes`} destroyed on the ground${r.cap.lost ? ` and ${pl(r.cap.lost, 'fighter')} in the air` : ''}.` : r.cap.lost ? `${r.cap.lost === 1 ? 'One of their fighters' : `${r.cap.lost} of their fighters`} shot down; nothing caught on the ground.` : 'No planes caught on the ground.';
  const short = { short: raidLine(b, r), quiet: shown(s, b) }; // the battle's card has said it
  bump('raids'); (u ? t => action(u, t, true, short) : t => report('staff', t, null, true, false, short))(`Strike over ${b.short}. ${met}${r.coordinated ? '' : ' The attack was not well coordinated.'} ${gnd}${C.strafed(r, 'The escort')} ${worksTxt(b, r)}${worksTxt(b, r) ? add && b.airfield ? ' ' + dmgTxt : '' : dmgTxt}${shipTxt} ${lost ? `We lost ${pl(lost, 'plane')}.` : 'We lost no planes.'}`);
  news.push({ t: T, text: `${u ? u.short : 'US'} raided ${b.short}: ${destroyed + r.cap.lost ? `about ${pl(destroyed + r.cap.lost, 'plane')} destroyed` : 'no planes destroyed'}${outDays && b.airfield ? `, field out ${outDays} days` : ''}${r.hits.length ? `; ${portHits(r)}` : ''}` });
  b.alertT = T; alertBases(b); baseReport(usBook, b, s.name);
  // what is left of the base goes after them: every search plane is sent out, planes follow the strike home, and the bombers are armed within an hour or two
  if ((b.air.patrol || 0) >= 3) { b.sectors = 255; b.searchR = b.searchR || 500; } b.cool = Math.max(b.cool || 0, T + 45 + rnd() * 75);
  if (u) { const n = (b.air.fighter || 0) + (b.air.bomber || 0) + (b.air.patrol || 0); if (rnd() < Math.max(HUNT.least, 1 - Math.exp(-n / HUNT.planes))) sightedByJapan(u, 'returning strike', HUNT.err, 0.75); }
}
// a Japanese carrier strike on an Allied base (and any ships in its harbor)
function baseHitByJapan(s, b, r) {
  b.dmgT = b.hitT = T; const add = r.base.after - r.base.before;
  const g = JP.find(x => x.id === s.home); if (g) { if (nearHome(b)) spotted(g, b.short, 60); else makeContact(g, b.short, 60); }
  for (const u of US.filter(x => x.inPort === b.id)) { if (shipHits(r, h => h.group?.g === u)) refitUnit(u); for (const k of u.carriers) if (k.dmg >= 2 && !k.sunkNews) { k.sunkNews = true; (W.gone = W.gone || []).push(k.n); news.push({ t: T, text: `${k.n} lost at ${b.short}` }); } usLosses(r.sunk.filter(n => (u.shipsArr || []).some(x => x.name === n && CAPITAL.test(x.type || ''))), `at ${b.short}`); }
  const ships = r.hits.filter(h => h.severity !== 'light').map(h => h.name);
  const txt = b.owner === 'us'
    ? `${b.short} is under attack by about ${s.n0} ${s.land ? `twin-engine bombers from ${BASE[s.fromBase]?.short || 'their bases'}` : 'carrier planes'}. ${r.cap.up ? `Our fighters went up and claim ${r.cap.kills} of them; we lost ${r.cap.lost}.` : 'We had no fighters to send up.'} ${r.base.destroyedTotal ? `${pl(r.base.destroyedTotal, 'plane')} destroyed on the ground.${C.strafed(r, 'Their fighters')} ` : ''}${add >= 2 ? 'Heavy damage to the airfield and facilities.' : add ? 'Damage is moderate and the field is still usable.' : 'The field came through with little damage.'}${ships.length ? ` In the harbor: ${[...new Set(ships)].join(', ')} hit.` : ''}`
    : `Allied report. ${b.short} has been ${s.land ? 'bombed by Japanese land-based bombers' : 'heavily bombed by Japanese carrier planes'}.`;
  if (!nearHome(b) || b.owner !== 'us' && s.land) { elsewhere.raids[b.id] = (elsewhere.raids[b.id] || 0) + 1; return; } // a distant war: one line a week
  const short = bombedLine(s, b, r), quiet = shown(s, b);
  // one staff message per base under attack: waves within three hours of each other are added to it
  const live = baseHitMsg[b.id] && T - baseHitMsg[b.id].last < 180;
  if (live && b.owner === 'us') { const h = baseHitMsg[b.id]; h.lines.push(`${hmNow()} ${txt}`); h.last = T; update(h.msg, h.lines.join('\n'), { urgent: true, move: true, short, quiet }); }
  else if (b.owner === 'us' || T - (b.hitNews || -1e9) > 360) { baseHitMsg[b.id] = { last: T, lines: [`${hmNow()} ${txt}`] }; baseHitMsg[b.id].msg = report('staff', baseHitMsg[b.id].lines[0], null, true, false, { short, quiet }); news.push({ t: T, text: `${b.short} hit by Japanese ${s.land ? 'bombers' : 'carrier planes'}` }); }
  b.hitNews = T;
}

/* ---------------- base searches: each base flies some sectors each day, not all ---------------- */
const sectorOf = brg => Math.floor(((brg + 22.5) % 360) / 45);
function threatBearing(b) { const foe = nearestBase(b, x => x !== b && (b.owner === 'jp' ? friendly(x) : x.owner === 'jp') && (x.airfield >= 2 || x.port >= 3)); return foe ? gbear(b, foe) : rnd() * 360; }
// the staff's air garrisons: a major base facing the Admiral's fleet is given squadrons, one every few days, from the fields the war has left behind.
// want: planes a point of its airfields (search planes: of its port, floatplanes and flying boats that need no field)
const GARR = { port: 4, field: 2, rear: 700, days: 4, squad: 9, want: { fighter: 9, bomber: 9, patrol: 2 } };
function garrisonAir() {
  if (T - (W.garrT ?? -1e9) < GARR.days * 1440) return;
  const facing = b => (b.lon > 132 || b.lon < 0) && !(b.repair >= 3); // the ocean between him and Japan; the home yards have their own (campaign.js)
  const off = b => { const f = nearestBase(b, x => friendly(x) && x.airfield >= 2); return f ? gdist(b, f) : 1e9; }, want = (b, k) => GARR.want[k] * (k === 'patrol' ? b.port : b.airfield);
  const give = (b, k, n) => { b.air0 = b.air0 || { ...b.air }; b.air[k] = (b.air[k] || 0) + n; b.air0[k] = Math.max(0, (b.air0[k] || 0) + n); };
  const jp = BASES.filter(b => b.owner === 'jp'), major = jp.filter(b => b.port >= GARR.port && b.airfield >= GARR.field && b.dmg < 2 && facing(b) && (b.flow ?? 1) >= SU.SP.need).sort((a, b) => (b.port + b.airfield) - (a.port + a.airfield) || off(a) - off(b));
  W.garrT = T;
  for (const b of major) if ((b.air0?.patrol || 0) < want(b, 'patrol')) { give(b, 'patrol', 3); break; }
  for (const b of major) for (const k of ['fighter', 'bomber'].sort((x, y) => (b.air0?.[x] || 0) - (b.air0?.[y] || 0))) {
    if ((b.air0?.[k] || 0) >= want(b, k)) continue;
    const from = jp.filter(x => !facing(x) && (x.air[k] || 0) >= GARR.squad * 2 && off(x) > GARR.rear).sort((x, y) => y.air[k] - x.air[k])[0]; if (!from) continue;
    give(from, k, -GARR.squad); give(b, k, GARR.squad); return;
  }
}
function dailySearchPlan() {
  for (const b of BASES) {
    const n = b.air.patrol; b.sectors = 0; if (!n || b.dmg >= 2 || b.owner === 'neutral') continue;
    const k = Math.max(1, Math.min(8, Math.round(n / 3 + rnd() * 2 - 0.5)));
    const pref = rnd() < 0.5 ? threatBearing(b) : gbear(b, b.owner === 'jp' ? HOME : BASE.truk); // the nearest enemy, or the enemy's main fleet base
    const order = [...Array(8).keys()].map(i => ({ i, d: Math.abs(((i * 45 - pref + 540) % 360) - 180) + rnd() * 60 })).sort((a, c) => a.d - c.d);
    for (let j = 0; j < k; j++) if (rnd() > 0.2) b.sectors |= 1 << order[j].i; // a sector in five is lost to weather
    b.searchR = n >= 6 ? 650 : 500;
  }
}
/** how far a base looks, for the chart and its card: { n: patrol planes there, r: miles they search, 0 when none fly today, slices: the bearings they fly today, each the middle of 45 degrees, radar: miles, or 0 }.
    Of a Japanese base only what our own book believes: { r, foe }, or null: no patrol planes known of there */
export function searchOf(b) {
  if (b.owner === 'jp') { const n = usBook.tracks.find(x => x.ref === 'base:' + b.id && !x.forecast)?.est?.patrol; return n >= 1 ? { r: n >= 6 ? 650 : 500, foe: true } : null; }
  if (!friendly(b)) return null; const slices = [...Array(8).keys()].filter(i => (b.sectors || 0) >> i & 1).map(i => i * 45), n = b.air.patrol || 0; return { n, r: n && slices.length ? b.searchR || 500 : 0, slices: n ? slices : [], radar: b.radar ? RADAR : 0 };
}
const inSearch = (b, p) => b.sectors && gdist(b, p) <= b.searchR && (b.sectors >> sectorOf(gbear(b, p))) & 1;
function alertBases(p) { for (const b of BASES) if (b.owner === 'jp' && gdist(b, p) < 550) b.alertT = T; }

/* ---------------- raids: run in at night, strike at dawn, pull out ---------------- */
const RAID_STAGE = { approach: 'closing in', hold: 'holding off a day', night: 'making the night run', strike: 'launching at dawn', withdraw: 'withdrawing' };
function newRaid(u, baseId) {
  bump('raidSorties');
  const b = BASE[baseId]; const home = (BASE[u.order.home] && friendly(BASE[u.order.home])) ? u.order.home : afterRaid(u).id;
  const rt = u.route && gdist(u.route.goal, b) <= 40 ? u.route : null; // the route the commander chose sets the way in
  const brg = rt ? rt.brg : (gbear(b, u) + (rnd() - 0.5) * 70 + 360) % 360;
  return { base: baseId, home, stage: 'approach', brg, ap: null, lp: null, strikes: 0, want: 1, startT: T, spotted: false, told: {}, hits: [] };
}
function endRaid(u, why) {
  if (why) say(u, why, false);
  u.raid = null; setOrder(u, { posture: 'return', base: afterRaid(u).id }); // the port he named, or the nearest port that can refuel her, not necessarily the one she sailed from
}
function raidAI(u, dt) {
  const R = u.raid, b = BASE[R.base]; const d = gdist(u, b), hb = localHour(b.lon);
  const ops = u.carriers.filter(k => k.dmg < 1).length;
  if (!ops && R.stage !== 'withdraw') { R.stage = 'withdraw'; action(u, `We cannot fly from our carriers. Calling off the raid on ${b.short} and pulling out.`, true); }
  if (b.owner !== 'jp' && R.stage !== 'withdraw') { R.stage = 'withdraw'; action(u, `${b.short} is no longer in Japanese hands. Calling off the raid.`, true); }
  if (R.stage === 'hold') {
    if (T >= R.holdUntil) { R.stage = 'approach'; R.ap = null; R.brg = (R.brg + (rnd() < 0.5 ? 60 : -60) + 360) % 360; action(u, `Starting in again toward ${b.short} from a new direction.`, false); }
    else { const away = openWater(gdest(b, gbear(b, u), 520)); navMove(u, away, u.cruise, dt); return; }
  }
  if (R.stage === 'approach') {
    if (!R.ap) R.ap = openWater(gdest(b, R.brg, 380));
    const there = gdist(u, R.ap) < (onLegs(u, R.ap) ? 30 : 15) || d < (onLegs(u, R.ap) ? 415 : 390);
    if (!there) { navMove(u, routeTarget(u, R.ap, b), transitKn(u), dt); return; }
    const runH = Math.max(0, d - 140) / (u.fast - 3), toDawn = (DAWN - hb + 24) % 24;
    if (toDawn <= runH + 0.7 && !daylight(b.lon) && T + toDawn * 60 >= (u.order.notBefore || 0)) { // (not before the morning he named)
      R.stage = 'night'; R.lp = openWater(gdest(b, gbear(b, u), 140)); action(u, `About ${Math.round(d / 10) * 10} miles from ${b.short}. Starting our run in tonight at ${u.fast - 3} knots to launch at first light.`, false); }
    else keepStation(u, R.ap, dt);
    return;
  }
  if (R.stage === 'night') {
    if (navMove(u, R.lp, u.fast - 3, dt) || (daylight(b.lon) && d <= 180)) { R.stage = 'strike'; R.strikeSince = T; }
    return;
  }
  if (R.stage === 'strike') {
    if (d > (R.hold && onLegs(u, R.hold) ? 175 : 141)) navMove(u, R.lp || b, u.fast - 3, dt); else keepStation(u, R.hold || (R.hold = { lat: u.lat, lon: u.lon }), dt);
    if (!daylight(b.lon) && R.strikes && T - u.lastLaunch > 300) { R.stage = 'withdraw'; say(u, `Too late in the day for another strike. ${u.order.ambush ? `Pulling back from ${b.short} to lie in wait for their carriers` : `Withdrawing from ${b.short}`}.`, false); }
    else if (!daylight(b.lon) && !R.strikes && T - (R.strikeSince ?? T) > 10 * 60) { R.stage = 'withdraw'; say(u, `The day went without a strike at ${b.short}. ${R.holdWhy ? R.holdWhy + ' ' : ''}Withdrawing.`, false); }
    return;
  }
  // withdraw at speed until well clear, then head home
  const out = openWater(gdest(b, gbear(b, u), 650));
  navMove(u, out, d < 450 ? u.fast - 4 : u.cruise, dt);
  // ordered to set a trap afterward: once clear of the base's first answer, the force stays in the area for the carriers they send
  // after it (an area over the base, three hundred miles out; the station, the hunt and the strike are the commander's)
  if (u.order.ambush && d > 250 && u.carriers.some(k => k.dmg < 1) && u.fuel > 0.45) {
    u.raid = null; setOrder(u, { posture: 'strike', obj: { lat: b.lat, lon: b.lon }, objName: b.short, r: 350, defend: true, hunt: true, ambushSince: T, ambushUntil: T + 2880, ambushOf: b.short });
    say(u, `Clear of ${b.short}. Now the trap: we stay in the area and wait for the carriers they send after us, out of reach of land bombers, for as long as the fuel lasts and it looks worth it.`, true);
    return;
  }
  if (d > 450 && u.order.ambush && u.fuel <= 0.45 && !R.told.home) return endRaid(u, `Clear of ${b.short}, but fuel is too low to lie in wait. Heading for ${afterRaid(u).short}.`);
  if (d > 450) endRaid(u, R.told.home ? null : `Clear of ${b.short}. Heading for ${afterRaid(u).short}.`);
}
/* ---------------- what each side believes (sim/intel.js) ---------------- */
// a Japanese group or a US task force as a searcher would see it (observe() adds the errors)
function forceOf(g) {
  const cv = (g.carriers || []).filter(k => k.dmg < 2), ships = (g.shipsArr || []).filter(s => !s.sunk && !/^CV/.test(s.type || ''));
  const n = ships.reduce((a, s) => a + (s.count ?? 1), 0) + cv.length;
  // the air group is what the carriers carry, including any of it that is away on a strike (a searcher sizes it by the decks)
  const away = { F: 0, B: 0 }; if (cv.length) for (const s of strikes) if (s.home === g.id && !s.land) for (const p of s.planes) away[kindOf(p.type) === 'F' ? 'F' : 'B'] += p.n;
  const est = { carriers: cv.length, fighters: cv.reduce((a, k) => a + (k.f || 0), away.F), bombers: cv.reduce((a, k) => a + (k.d || 0) + (k.t || 0), away.B), ships: n,
    bb: ships.filter(s => s.type === 'BB').reduce((a, s) => a + (s.count ?? 1), 0), transports: ships.filter(s => s.type === 'AP' || s.type === 'AK').reduce((a, s) => a + (s.count ?? 1), 0) };
  const kind = cv.length ? 'carriers' : g.invKey || est.transports ? 'transports' : 'surface';
  if (kind !== 'carriers') { delete est.fighters; delete est.bombers; }
  return { id: g.id, lat: g.lat, lon: g.lon, hdg: g.hdg, speed: g.speed, kind, est, label: labelOfKind(kind, est) };
}
const labelOfKind = (kind, est = {}) => kind === 'carriers' ? 'Carrier force' : kind === 'transports' ? 'Transport group' : kind === 'base' ? 'Base' : est.bb ? 'Battleship force' : 'Cruiser force';
const baseForce = b => ({ id: 'base:' + b.id, lat: b.lat, lon: b.lon, kind: 'base', label: b.short, est: { fighters: b.air.fighter, bombers: b.air.bomber, dive: b.air.dive, patrol: b.air.patrol, airfield: b.airfield, port: b.port, works: beesAt(b).length, sup: b.sup ?? 1, dmg: b.dmg } });
const trackById = id => usBook.tracks.find(x => x.id === id);
// what we believe about a force, in a sighting report
function believed(tr) {
  const e = tr.est || {}, n = e.ships || 0;
  if (tr.kind === 'carriers') return `${e.carriers > 1 ? `${e.carriers} carriers` : 'a carrier'}${n > (e.carriers || 1) ? ` with about ${n - (e.carriers || 1)} other ships` : ''}`;
  if (tr.kind === 'transports') return `transports${n ? `, about ${n} ships with their escort` : ' with a destroyer escort'}`;
  return `${e.bb ? 'battleships with' : 'cruisers and'} destroyers${n ? `, about ${n} ships` : ''}`;
}
// a US sighting: into the US book, and onto the chart as a contact (what we believe, not what is there)
function makeContact(g, src, errNm, conf = 0.85, misid) {
  const tr = intel.sight(usBook, intel.observe(forceOf(g), { rnd, t: T, src, err: errNm, confidence: conf, ...(misid != null ? { misid } : {}) }));
  g.lastSeen = T; if (rnd() < (/strike|raid/i.test(src) || errNm <= 5 ? 1 : 0.7)) g.spottedT = T; // a patrol plane is not always seen; a strike is
  let c = contacts.find(x => x.id === tr.id);
  if (!c) { c = { id: tr.id, ref: g.id }; contacts.push(c); hooks.onContact(c); }
  Object.assign(c, { lat: tr.fix.lat, lon: tr.fix.lon, err: tr.fix.err, t: T, label: labelOfKind(tr.kind, tr.est) + '?', src, course: tr.course ?? 0, spd: tr.spd ?? 0, kind: tr.kind });
  return { c, tr };
}
// a fix from our pilots over the target, or worked out from where a raid came: when it puts enemy carriers on the chart that were not there, the Admiral hears it
// from whoever will act on it (u), or from the staff. Patrol planes and a force's own scouts report theirs themselves
function spotted(g, src, errNm, conf, misid, u) {
  const prev = priorFix(g), { c, tr } = makeContact(g, src, errNm, conf, misid); if (tr.kind !== 'carriers' || !newsworthy(prev, tr)) return;
  const at = u || nearestBase(c, () => true), way = `${Math.round(gdist(at, c) / 10) * 10} miles ${compass(gbear(at, c))} of ${u ? 'us' : at.short}`, what = believed(tr), sure = /^strike on|^returning/.test(src) || errNm > 20 ? `Judging by where their planes came from, there ${tr.est?.carriers > 1 ? 'are' : 'is'}` : 'Our pilots report';
  const text = `${sure} ${what}, about ${way}.`, o = { vital: true, short: `${what[0].toUpperCase() + what.slice(1)} reported, ${way}.` };
  if (u) action(u, text, true, o); else report('staff', text, null, true, false, o);
}
// the last fix we had on a force before a new report, and whether the report is news to Nimitz: a force new to us (or forgotten),
// one that has changed shape, or one not reported for a while (carriers 3 hours, others 12)
const priorFix = g => { const tr = usBook.tracks.find(x => x.ref === g.id && !x.forecast); return tr ? { t: tr.t, kind: tr.kind } : null; };
// the staff keeps one running message of patrol-plane reports while sightings keep coming (8 hours): later fixes are written
// into it, and called out again only when they are news (a new force or a changed picture, or carriers 6 hours on)
let sightMsg = null, baseHitMsg = {};
function sighting(prev, tr, text) {
  const sm = sightMsg, urgent = tr.kind === 'carriers';
  if (sm && T - sm.last < 8 * 60) { const loud = newsworthy(prev, tr, 6); sm.lines.push(`${hmNow()} ${text}`); sm.last = T; update(sm.msg, sm.lines.join('\n'), { urgent: urgent && loud, move: loud }); return; }
  if (!newsworthy(prev, tr)) return;
  sightMsg = { last: T, lines: [`${hmNow()} ${text}`] }; sightMsg.msg = report('staff', sightMsg.lines[0], null, urgent);
}
const newsworthy = (prev, tr, hours) => !prev || prev.kind !== tr.kind || T - prev.t > (hours ?? (tr.kind === 'carriers' ? 3 : 12)) * 60;
// a Japanese sighting of a US force, into Japan's book
const NOTICED = { 'flying boat': 0.85, 'carrier scout': 0.7 }; // odds a force knows it was found: a shadowing boat is nearly always seen (radar, lookouts), a quick scout less often, an attack always
function sightedByJapan(u, src, err, conf = 0.8, alert = true, misid) { intel.sight(jpBook, intel.observe(forceOf(u), { rnd, t: T, src, err, confidence: conf, ...(misid != null ? { misid } : {}) })); if (rnd() < (NOTICED[src] ?? 1)) u.spottedT = T; if (alert) alertJapan(u); }
// carrier planes overhead give their carriers away: somewhere back along their track, the farther the vaguer
const strikeErr = (from, to) => Math.max(60, Math.round(gdist(from, to) * 0.35));
// what each side knows about the other's air bases: traffic estimates refreshed weekly, strike reports in between
function refreshBaseIntel() {
  for (const [book, theirs] of [[usBook, b => b.owner === 'jp'], [jpBook, b => friendly(b)]]) {
    book.tracks = book.tracks.filter(tr => tr.kind !== 'base' || theirs(BASE[tr.ref.slice(5)]));
    for (const b of BASES) {
      if (!theirs(b) || b.airfield + b.port + beesAt(b).length < 1) continue;
      const tr = book.tracks.find(x => x.ref === 'base:' + b.id);
      if (!tr || T - tr.t > 7 * 1440) intel.sight(book, intel.observe(baseForce(b), { rnd, t: T, src: book === usBook ? 'HYPO' : 'naval intelligence', err: 0, misid: 0.35, confidence: 0.5 }));
    }
  }
}
function baseReport(book, b, src) { intel.sight(book, intel.observe(baseForce(b), { rnd, t: T, src, err: 0, misid: 0.15, confidence: 0.8 })); }

/* ---------------- commanders decide (sim/decide.js): one model, beliefs only ---------------- */
const persOf = id => personalityOf(CMDRS[id]?.traits?.length ? CMDRS[id].traits : [CMDRS[id]?.trait].filter(Boolean));
function missionOf(u) {
  const o = u.order, at = BASE[o.base] || HOME;
  switch (o.posture) {
    case 'strike': return { kind: 'strike', target: u.attackOn && trackById(u.attackOn) ? u.attackOn : { ...o.obj }, r: o.r || 150, area: u.mission, ordered: !!(o.attackOrdered && u.attackOn && u.attackOn === o.attackOn), nimitz: !!o.fromNimitz, lying: !!o.ambushUntil };
    case 'raid': return { kind: 'raid', target: o.raidBase, aim: o.aim, size: o.size, lure: !!o.ambush, ordered: !!(u.raid?.asked && !u.raid.strikes), home: BASE[u.raid?.home || o.home]?.short };
    case 'screen': return { kind: 'screen', target: o.screenOf };
    case 'support': return { kind: 'support', target: o.screenOf };
    case 'return': return { kind: 'return', target: { lat: at.lat, lon: at.lon }, home: at.short };
  }
  return { kind: 'patrol', target: { ...o.obj }, r: o.r || 150, area: u.mission };
}
const actorOf = u => ({ id: u.id, side: 'us', type: 'tf', name: u.short, admiral: CMDRS[u.cmdr]?.name, cmdr: u.cmdr, personality: persOf(u.cmdr), leash: u.leash, mission: missionOf(u), ledger: u.ledger || (u.ledger = {}) });
// our strikes in the air: where they are, where they are going, how much fuel (nm) they have left before planes start ditching (landHome: past 2.0 radii)
const aloftOf = (id, side) => strikes.filter(s => s.home === id && s.side === side && s.radius).map(s => ({ pos: { lat: s.lat, lon: s.lon }, out: s.phase !== 'home', aim: s.aim ? { lat: s.aim.lat, lon: s.aim.lon } : null, left: s.radius * 2.0 - (s.flown || 0), n: s.n }));
const ownOf = u => ({ carriers: u.carriers, ships: u.shipsArr.filter(s => !s.sunk), fuel: u.fuel, fast: u.fast, cruise: u.cruise,
  airborne: strikes.some(s => s.home === u.id && s.side === 'us') || !!u.pendingLaunch,
  // our strikes in the air: where they are, where they are going, how much fuel (nm) they have left before planes start ditching
  aloft: aloftOf(u.id, 'us'), lastLaunchH: (T - u.lastLaunch) / 60, launches12: (u.launchLog || []).filter(t => T - t < 720).length });
// the plan under way after a launch: the strike in the air at its target (it takes part of the threat away whatever the force does
// meanwhile) and the held second wave still to come, with the course the plan steers. Gone once both are done.
function planView(x, side) {
  const P = x.plan; if (!P) return null;
  const pending = strikes.some(s => s.home === x.id && s.side === side && s.phase !== 'home'), v2 = x.hold ? P.v2 || 0 : 0;
  if (!pending && !v2) { x.plan = null; return null; }
  const st = x.steer && T < x.steer.until && ['run_in', 'strike_hold'].includes(x.steer.kind) ? x.steer : null;
  return { target: P.target, supp: P.supp || 0, pending, v2, to: st ? { ...st.to } : null, kn: st?.kn };
}
// what another of our carrier forces brings to a fight alongside: its decks, whether they can launch now, the strike it has in the
// air, and whether it is off on business of its own (going home, or on a raid)
const alongside = x => ({ carriers: x.carriers, ready: x.carriers.some(k => k.dmg < 1) && !fighting(x) && !x.pendingLaunch && !strikes.some(s => s.home === x.id && s.side === 'us') && T - x.lastLaunch >= 180,
  out: strikes.filter(s => s.home === x.id && s.side === 'us' && s.phase === 'out' && !s.target.startsWith('base:')).map(s => ({ aim: { ...s.aim }, n: s.n, eta: gdist(s, s.aim) / 140 + Math.max(0, (s.goT ?? T) - T) / 60 })),
  plan: x.plan ? planView(x, 'us') : null, apart: x.order.posture === 'return' || x.order.posture === 'raid' });
// a raid the Admiral orders: what its commander says about the danger, from his own picture (what we believe is there), or '' where there is little
function raidWarning(u, b) {
  if (!u.carriers.some(k => k.dmg < 1)) return '';
  const at = openWater(gdest(b, gbear(b, u), DW.raid.launchAt)), D = raidDanger(actorOf(u), { ...viewOf(u), hour: 9, pos: at, tracks: intel.view(usBook, { ...u, ...at }, T, 1000) }, b.id);
  const tr = usBook.tracks.find(x => x.ref === 'base:' + b.id), e = tr?.est || {}, tens = n => Math.round(n / 5) * 5, cv = D.worst.find(x => x.kind === 'carriers'), near = D.worst.find(x => x.kind === 'base' && x !== tr && x.ref !== tr?.ref);
  hooks.log('raidrisk', { unit: u.id, base: b.id, risk: +D.risk.toFixed(3) }); if (D.risk < WARN.some) return '';
  const own = (e.bombers || 0) >= 5; if (!own && !near && !cv) return ''; // fighters alone do not follow us out to sea
  const what = own && [`about ${tens(e.bombers)} bombers`, (e.fighters || 0) >= 5 && `${tens(e.fighters)} fighters`].filter(Boolean).join(' and ');
  const decks = u.carriers.filter(k => k.dmg < 1).length, mate = US.some(x => x !== u && x.carriers.some(k => k.dmg < 1));
  return `${what ? `We believe ${b.short} has ${what}.` : near ? `Bombers from ${near.label} can reach us off ${b.short}.` : ''}${cv ? ` Their carriers may be within reach${what || near ? ' too' : ''}.` : ''} Expect them to come after us.${D.risk >= WARN.grave && decks < 2 && mate ? ' I would rather have a second carrier with me.' : ''}`.trim();
}
const WARN = { some: 0.015, grave: 0.04 }; // the share of a carrier he may lose at which he speaks up, and at which one deck is too few
function viewOf(u, opts) {
  const R = u.raid, hb = u.carriers.some(k => k.dmg === 1) ? repairBase(u) : afterRaid(u); u._home = hb.id;
  const v = { t: T, hour: localHour(u.lon), pos: { lat: u.lat, lon: u.lon }, tracks: intel.view(usBook, u, T, 1000), own: ownOf(u), home: { pos: { lat: hb.lat, lon: hb.lon }, name: hb.short },
    spotted: u.spottedT ?? null, hitH: u.attackedAt != null ? (T - u.attackedAt) / 60 : null, doing: u.steer && T < u.steer.until ? u.steer.kind || null : null, plan: planView(u, 'us'),
    friends: US.filter(x => x !== u && !x.inPort).map(x => ({ id: x.id, of: x.of, name: x.short, pos: { lat: x.lat, lon: x.lon }, carriers: x.carriers.filter(k => k.dmg < 1).length, covered: US.some(v => v !== u && v !== x && v.order.posture === 'screen' && v.order.screenOf === x.id && v.carriers.some(k => k.dmg < 1)), ships: x.shipsArr.length, value: x.carriers.length ? 3 : 2,
      ...(x.carriers.length ? { force: alongside(x) } : {}) })) };
  if (opts?.route) v.route = opts.route;
  if (opts?.zone) v.zone = opts.zone;
  if (u.zoneSt && u.order.obj && ['patrol', 'strike'].includes(u.order.posture) && gdist(u.zoneSt.c, u.order.obj) < 20) v.keeps = u.zoneSt.pos;
  if (u.order.posture === 'support') { // the force we support (ours: its real position) and the station we keep off it
    const t = US.find(x => x.id === u.order.screenOf);
    if (t) v.support = { friend: { id: t.id, name: t.short, pos: { lat: t.lat, lon: t.lon }, hdg: t.hdg, value: t.carriers.length ? 3 : 2 }, current: u.support || null };
  }
  if (R) { // after the first strike, further strikes on the base come only from the commander's call when it is back aboard
    const last = R.hits.at(-1);
    v.raid = { stage: R.strikes && R.stage === 'strike' ? 'struck' : R.stage, strikes: R.strikes, holds: R.holds || 0, last: last && { sent: last.sent, lost: last.lost, destroyed: last.destroyed } };
    const bt = usBook.tracks.find(x => x.ref === 'base:' + R.base); if (bt) v.base = intel.ageTrack({ ...bt, est: { ...bt.est, warned: !!R.spotted } }, T);
  }
  return v;
}
// decision traces for the playtest log: non-routine ones, without repeating the same call hour after hour
const lastTrace = {};
function emitTrace(id, tr) {
  if (!tr || tr.routine) return;
  const sig = tr.chosen + '|' + tr.authority, last = lastTrace[id];
  if (tr.event === 'hourly' && last && last.sig === sig && T - last.t < 360) return;
  lastTrace[id] = { sig, t: T }; hooks.onDecision(tr);
}
const openProposal = u => proposals.some(p => p.u === u && !p.done);
// a route for a new order, chosen at once through the same decision (said in the reply to the order, not again)
function chooseRoute(u) {
  const zv = zoneView(u, 'order'); if (zv) { const dz = decide(actorOf(u), viewOf(u, { zone: zv }), { rnd, event: 'hourly', salt, only: ['zone', 'carry_on'] }); if (dz.option.do?.zone) u.zoneSt = { ...dz.option.do.zone, t: T }; else settleZone(u, zv, dz.option); emitTrace(u.id, dz.trace); }
  const rv = routeView(u, 'order'); if (!rv) return;
  const actor = actorOf(u), d = decide(actor, viewOf(u, { route: rv }), { rnd, event: 'hourly', salt, only: ['route', 'carry_on'] }), o = d.option;
  if (o.do?.route) setRoute(u, o.do.route);
  settleRoute(u, rv, o); emitTrace(u.id, d.trace);
  const so = u.sortie || (u.sortie = {}); (so.said || (so.said = {}))[o.kind + '|' + (o.target || '') + '|' + (d.trace.threat || '')] = T;
}
// a station for a support order, chosen at once through the same decision (said in the reply to the order, not again)
function chooseStation(u) {
  const actor = actorOf(u), d = decide(actor, viewOf(u), { rnd, event: 'hourly', salt }), o = d.option;
  if (o.kind !== 'station' || !o.do?.support) return;
  u.support = { ...o.do.support }; emitTrace(u.id, d.trace);
  const so = u.sortie || (u.sortie = {}); (so.said || (so.said = {}))[o.kind + '|' + (o.target || '') + '|' + (d.trace.threat || '')] = T;
}
// a standing order to attack their carriers (hunt true) or whatever ships of theirs are at sea (hunt 'ships', nearest the place he named, `near`): the first carriers found within a long day's reach become the target the Admiral
// named (the decision then weighs going in as his order, W.fit.attack); once they are gone or lost, the next ones found are
function bindHunt(u) {
  const o = u.order; if (o.posture !== 'strike' || !o.hunt) return;
  const old = o.attackOn && trackById(o.attackOn); if (old && T - old.t < 720) { if (gdist(o.obj, old.pos) > 30) o.obj = { lat: old.pos.lat, lon: old.pos.lon }; return; } // he goes after them where they are now
  const R = rangesFor('us'), any = o.hunt === 'ships', at = any && o.near || u, tr = usBook.tracks.filter(x => (any ? x.kind !== 'base' : x.kind === 'carriers' && (x.est?.carriers ?? 1) > 0) && !x.forecast && T - x.t < 360 && gdist(u, x.pos) < R.D + 400 && gdist(at, x.pos) < 700)
    .sort((a, b) => (any ? (a.kind === 'carriers') - (b.kind === 'carriers') : 0) || gdist(at, a.pos) - gdist(at, b.pos))[0];
  if (!tr) { if (o.attackOn) { delete o.attackOn; delete o.attackOrdered; u.attackOn = null; } return; }
  o.attackOn = tr.id; o.attackOrdered = true; u.attackOn = tr.id; o.obj = { lat: tr.pos.lat, lon: tr.pos.lon }; o.objName = tr.kind === 'carriers' ? 'the enemy carriers' : 'the ' + labelOfKind(tr.kind, tr.est).toLowerCase();
}
// two days or so before he has to turn for home he says so, once a sortie (the same reckoning as in sim/decide.js: what is left over the way home and the margin, and the share of a day's steaming at which going home is part of the mission)
function fuelWord(u) {
  const so = u.sortie || (u.sortie = {}), F = DW.fuel; if (so.dry || u.raid || u.fuel == null || u.order.posture === 'return') return;
  const h = returnBase(u), left = (u.fuel - gdist(u, h) * F.burn - F.margin - F.bingo * F.burn * 12 * F.horizon) / (F.burn * 24 * 14); if (left > 2.2) return; so.dry = T; if (left < 0.4) return; // (he is about to say that he is going)
  const n = Math.max(1, Math.round(left)); say(u, `Fuel is getting low. We can stay out here about ${n === 1 ? 'another day' : 'two more days'}, then I head for ${h.short}.`, true);
}
export function decideUS(u, event = 'hourly') {
  if (u.inPort || fighting(u)) return null; // under attack: decisions wait until it is over
  if (todo.watch(u)) event = 'orders'; // "if you find their carriers, go for them": what he told us to do if this happened
  if (event === 'hourly' && u.lastDecT != null && T - u.lastDecT < 55) return null; // one considered decision an hour: a contact just decided stands until the next
  u.lastDecT = T;
  if (u.order.ambushUntil && T > u.order.ambushUntil && !strikes.some(s => s.home === u.id)) { // every morning or so he asks himself whether they are still likely to come
    u.order.ambushSince ??= T; u.order.ambushUntil = T + 1440; const w = lurking(u); if (w.p < w.least) { say(u, `Nothing has come out after us from ${u.order.ambushOf || 'the base'} in ${NUMS[w.days] || w.days} days, and I doubt it will now. Heading for ${returnBase(u).short}.`, true); setOrder(u, { posture: 'return', base: returnBase(u).id }); return null; } }
  bindHunt(u); fuelWord(u);
  const rv = routeView(u, event), zv = rv ? null : zoneView(u, event), actor = actorOf(u), d = decide(actor, viewOf(u, { route: rv, zone: zv }), { rnd, event, salt });
  if (u.raid && u.raid.stage === 'strike' && d.option.kind === 'carry_on' && d.trace) { const s = d.trace.whyBody.split(/(?<=\.) /).slice(1).join(' '); if (s) u.raid.holdWhy = s; } // the runner-up's drawback: why he did not strike
  emitTrace(u.id, d.trace); runDecision(u, actor, d); settleRoute(u, rv, d.option); settleZone(u, zv, d.option);
  // carrier forces alongside look again at once when one of them goes in: they fight as one
  if (event !== 'company' && d.option.do?.launch && ['act', 'act_report'].includes(d.authority.mode)) for (const x of US) if (x !== u && !x.inPort && x.carriers.some(k => k.dmg < 1) && gdist(x, u) < DW.company.near) decideUS(x, 'company');
  return d;
}
function runDecision(u, actor, d) {
  const { option: o, authority: a, meanwhile: mw, trace } = d;
  if (a.mode === 'act' || a.mode === 'act_report') { if (a.mode === 'act_report') note(actor, a.key, 'done', T); return execute(u, o, trace, a.mode === 'act_report'); }
  if ((a.mode === 'propose' || a.mode === 'ask') && !openProposal(u)) proposeDecision(u, actor, d);
  if (a.mode === 'brief') { note(actor, a.key, 'briefed', T); say(u, trace.why, false, true); } // not urgent: one quiet line, at most once a week for the same idea (W.cooldown.briefed)
  if (mw) execute(u, mw, null, false);
}
// carry out a decision: o.do = { launch, move, mission, raid, wait }
function execute(u, o, trace, tell) {
  const x = o.do || {}; let said = false;
  // turning away while our strike is out or the second wave is still to go breaks the plan he announced: he says so, and why
  const breaking = ['withdraw_away', 'withdraw_home', 'abort', 'pull_out'].includes(o.kind) && (u.hold || strikes.some(s => s.home === u.id && s.side === 'us' && s.phase !== 'home'));
  if (u.hold && ['withdraw_away', 'withdraw_home', 'abort', 'pull_out'].includes(o.kind)) u.hold = null; // turning away gives up the second wave
  if (o.kind === 'carry_on' && !['run_in', 'strike_hold'].includes(u.steer?.kind)) u.steer = null; // a strike's own run in or closing for its second wave runs its course
  if (x.support) u.support = { ...x.support };
  if (x.route) setRoute(u, x.route);
  if (x.zone) u.zoneSt = { ...x.zone, t: T };
  if (x.mission && x.raid !== 'abort') applyMission(u, x.mission);
  if (x.raid) raidCommand(u, x.raid);
  if (x.move) u.steer = { to: x.move.to, kn: x.move.kn, until: T + (x.move.hours || 6) * 60, closeTo: x.move.closeTo, target: x.move.target, kind: o.kind };
  if (x.launch) {
    if (x.raid === 'again') u.pendingLaunch = { at: T + 90, L: x.launch, why: `${['Second', 'Third', 'Fourth'][(u.raid?.strikes || 1) - 1] || 'Another'} strike away against ${BASE[u.raid?.base]?.short || 'the base'}.` };
    else said = launchFor(u, x.launch, trace ? (actionLive(u) && trace.whyBody || trace.why) : `Launching against ${o.label.replace(/^strike /, '')}.`);
  }
  // what a commander does inside his orders he mentions once a sortie (or when it is news: a new target, a new threat)
  const so = u.sortie || (u.sortie = {}), said12 = so.said || (so.said = {}), key = o.kind + '|' + (o.target || '') + '|' + (trace?.threat || '');
  if (!said && trace && (tell || breaking || (!['carry_on', 'stay', 'hold'].includes(o.kind) && said12[key] == null))) { const loud = tell || breaking || ['close', 'withdraw_away', 'withdraw_home', 'abort', 'cover'].includes(o.kind); const t = actionLive(u) && trace.whyBody || trace.why; say(u, breaking ? 'Change of plan: ' + t.replace(/^\d\d:\d\d /, '').replace(/^I am /, 'I am now ') : t, loud, !loud, { short: (breaking ? 'Change of plan: ' : '') + gist(trace) }); said12[key] = T; } // routine steps are written in, not called out
}
// an appointment: a force wanted somewhere on a date fills up in port and sails to be there a day and a half ahead, rather than burn its fuel waiting off the place
const EARLY = 36, sailH = (u, a, b) => gdist(a, b) * 1.15 / Math.max(14, u.cruise);
function waitFor(u, m) {
  const b = BASE[m.target], slack = (m.due - T) / 60 - EARLY; if (slack - sailH(u, u, b) < 12) return false;
  const port = u.inPort ? BASE[u.inPort] : BASES.filter(x => friendly(x) && x.port >= 3 && x.fuel >= 3 && slack > sailH(u, u, x) + 24 + sailH(u, x, b)).sort((x, y) => gdist(u, x) + gdist(x, b) - gdist(u, y) - gdist(y, b))[0]; if (!port) return false;
  if (!u.inPort) setOrder(u, { posture: 'return', base: port.id }); u.due = { ...m }; return true;
}
function keepDates() { for (const u of US) if (u.due && (T >= u.due.due || (u.due.due - T) / 60 - EARLY <= sailH(u, u, BASE[u.due.target]))) { const m = u.due; u.due = null; if (T >= m.due || !m.ours && !friendly(BASE[m.target]) && BASE[m.target].owner !== 'neutral') continue; applyMission(u, { ...m, due: null }); say(u, `Under way for ${BASE[m.target].short}, to be on station by ${dateTxt(m.due - EARLY * 60)}.`, false); } }
function applyMission(u, m) {
  if (m.kind === 'return') setOrder(u, { posture: 'return', base: u._home || returnBase(u).id });
  else if (m.kind === 'screen') setOrder(u, { posture: 'screen', screenOf: m.target });
  else if (m.kind === 'strike') { const tr = trackById(m.target); setOrder(u, { posture: 'strike', obj: tr ? { lat: tr.pos.lat, lon: tr.pos.lon } : { ...u.order.obj }, objName: tr ? whatOf(tr) : u.order.objName, r: m.r || 150 }); if (tr) u.attackOn = tr.id; }
  else if (m.kind === 'raid') { const b = BASE[m.target]; if (u.inPort) u.order.home = u.inPort; setOrder(u, { posture: 'raid', raidBase: b.id, obj: { lat: b.lat, lon: b.lon }, objName: b.short, r: 0 }); b.raidedT = T; }
  else if (m.kind === 'defend' && m.due && waitFor(u, m)) return;
  else if (m.kind === 'defend') { const b = BASE[m.target]; setOrder(u, { posture: 'strike', obj: { lat: b.lat, lon: b.lon }, objName: b.short, r: 200, defend: true }); }
  else if (m.kind === 'patrol') setOrder(u, { posture: 'patrol', obj: { ...m.target }, objName: describePos(m.target), r: m.r || 250 });
  if (m.area) u.mission = m.area;
}
const whatOf = tr => tr.kind === 'carriers' ? 'the enemy carriers' : tr.kind === 'base' ? tr.label : 'the ' + labelOfKind(tr.kind, tr.est).toLowerCase();
function raidCommand(u, cmd) {
  const R = u.raid; if (!R) return;
  if (cmd === 'press') R.spotted = true;
  else if (cmd === 'hold') { R.stage = 'hold'; R.holds = (R.holds || 0) + 1; R.holdUntil = T + 1440; R.spotted = false; }
  else if (cmd === 'abort' || cmd === 'out') { R.stage = 'withdraw'; R.told.home = true; }
  else if (cmd === 'again') R.want = (R.strikes || 1) + 1;
}
// a launch from a decision: L = { target (a track id), aim, mix, hold:'T', runIn: knots }
function launchFor(u, L, why) {
  const tr = trackById(L.target); if (!tr) return false;
  const R = rangesFor('us'), d = gdist(u, tr.pos), hrs = flightH(d);
  const extra = L.runIn ? DW.runIn.credit * L.runIn * hrs : 0; // running in shortens the flight home by the distance closed; radius credit is under half of it (the budget is two radii)
  // the plan in one line: what we do while they are out, when they are over the target, and when they are back
  const over = when(T + (d / 140 + 0.4) * 60, false), back = when(T + (hrs - (L.runIn ? L.runIn * hrs / 140 : 0)) * 60 + 15, false); // hrs: out, attack and back (flightH)
  const line = L.hold === 'T' ? `Plan: they should be over the target about ${over}; we close at ${u.fast - 3} knots and send the torpedo planes in once inside ${Math.round(R.T - 10)} miles, then take both waves back aboard.`
    : L.runIn ? `Plan: they should be over the target about ${over}; we run in toward them at ${L.runIn} knots to shorten their way home, and expect them back about ${back}.`
    : `Plan: they should be over the target about ${over}; we stay within reach to take them back aboard about ${back}.`;
  const ok = launchUS(u, { ref: tr.ref, lat: tr.pos.lat, lon: tr.pos.lon }, why, { mix: L.mix, runIn: extra, line: tr.ref.startsWith('base:') && u.raid ? null : line });
  if (!ok) return false;
  if (u.raid && tr.ref === 'base:' + u.raid.base) u.raid.strikes++;
  u.plan = { target: tr.id, supp: L.commit?.supp || 0, v2: L.hold === 'T' ? L.commit?.v2 || 0 : 0, t: T };
  if (L.runIn) u.steer = { to: { ...tr.pos }, kn: L.runIn, until: T + hrs * 60, kind: 'run_in' };
  if (L.hold === 'T') { u.hold = { target: tr.id, until: T + 8 * 60, t0: T }; u.steer = { to: { ...tr.pos }, kn: u.fast - 3, until: T + 8 * 60, closeTo: R.T - 10, target: tr.id, kind: 'strike_hold' }; }
  return true;
}
// the torpedo planes held back go in once the range is short enough
function holdCheck(u) {
  const h = u.hold, tr = trackById(h.target), R = rangesFor('us');
  if (!tr || T > h.until || !u.carriers.some(k => k.dmg < 1)) { u.hold = null; return; }
  if (T - Math.max(tr.t, h.t0 ?? tr.t) > 180) { u.hold = null; say(u, 'Our last report on them is too old to send the torpedo planes after it. They stay aboard.', false); return; } // a fresh report (or the first wave's) within three hours of planning it, or nothing
  const d = gdist(u, tr.pos);
  if (!daylight(u.lon) || !backBeforeDark(u.lon, d)) { u.hold = null; say(u, 'No time left today to send the torpedo planes in. They are still aboard.', false); return; }
  if (d <= R.T - 5) { u.hold = null; launchUS(u, { ref: tr.ref, lat: tr.pos.lat, lon: tr.pos.lon }, `Now within torpedo range of ${whatOf(tr)}. Sending in the torpedo planes as a second wave.`, { mix: { F: 0.2, T: 1 }, wave2: true }); }
}
// a decision in one line: what he is about to do, and the reason if it is short; the situation and the rest of the argument are in the full text
const gist = trace => { const s = (trace.whyBody || trace.why).split(/(?<=[a-z\d]\.) (?=[A-Z])/).find(x => /\b(I|we|We)\b/.test(x)) || trace.why, [a, ...r] = s.replace(/^Unless you say otherwise, /, '').replace(/\.$/, '').split(', because '), w = r.join(', because '), A = a[0].toUpperCase() + a.slice(1); return `${A}${w && A.length + w.length < 125 ? ', because ' + w : ''}.`.replace(/^We are heading for (.*), because fuel is low/, 'Heading for $1, fuel is low'); };
// a decision that needs Nimitz: recommend (and go ahead at the deadline) or ask; the chips stay as they were
function proposeDecision(u, actor, d) {
  const { option: o, authority: a, trace } = d;
  note(actor, a.key, 'open', T);
  const p = { u, key: a.key, done: false, deadline: a.mode === 'propose' ? a.deadline : null, t: T, o };
  p.text = p.deadline ? `${trace.why} Recommend we go ahead at ${when(p.deadline, false)}.` : `${trace.why} Request permission.`;
  if (d.choices?.length) p.choices = [...d.choices, { label: 'Stay in port', sub: `rest for ${REST} days`, rest: true }]; // an idle force: where next?
  p.short = p.choices ? `Ready for sea. Where next?${p.deadline ? ` ${d.choices[0].label} from ${when(p.deadline, false)} unless you say otherwise.` : ''}` : gist(trace).replace(/^I am /, 'I want to go ahead: I am ').replace(/^I want to go ahead: I am (\w+)ing\b/, (m, v) => ({ tak: 'I want to take', launch: 'I want to launch', open: 'I want to open', clos: 'I want to close', send: 'I want to send', call: 'I want to call', pull: 'I want to pull', rearm: 'I want to rearm' }[v] || m)) + (p.deadline ? ` Going ahead at ${when(p.deadline, false)} unless you say no.` : '');
  bump('proposals');
  // enemy carriers in contact: the clock stops for the Admiral's answer rather than letting the proposal run out unseen
  const cvNear = u && !u.inPort && intel.view(usBook, u, T, 450).some(x => !x.forecast && x.kind === 'carriers' && T - x.t < 360);
  postProposal(p, !!p.deadline && !cvNear);
}
// the proposal's message and its two chips (also used to put an open proposal back after a saved game is loaded)
function postProposal(p, noPause) {
  const { u, o } = p, actor = actorOf(u), t0 = p.t;
  const run = () => { note(actor, p.key, 'done', T); note(actor, p.key, 'approved', T); if (o.do?.launch && T - t0 > 60) { applyMission(u, { kind: 'strike', target: o.do.launch.target, r: 150 }); requestStrikeCheck(u); } else execute(u, o, null, false); };
  // the answer is written into the proposal itself (one message, not three)
  const outcome = (txt, urgent) => { update(p.msg, `${p.text}\n${hmNow()} ${txt}`, { urgent }); return txt; };
  const chips = [
    { label: p.yes || 'Approve', act: () => { p.done = true; run(); return outcome('Proceeding.'); } },
    { label: p.no || 'Hold present orders', act: () => { p.done = true; note(actor, p.key, 'declined', T); return outcome('Understood. Holding to present orders.'); } },
  ];
  if (p.choices) chips.splice(0, 2, ...p.choices.map((c, i) => ({ label: c.label, sub: c.sub, act: () => { p.done = true;
    if (c.rest) { note(actor, p.key, 'declined', T); u.rest = { t: T + REST * 1440, th: threatsAshore().map(x => x.base) }; return outcome('Understood. Resting in port.'); }
    if (i) { note(actor, p.key, 'done', T); note(actor, `${actor.id}|mission|${c.area}`, 'approved', T); execute(u, { kind: 'mission', label: c.label, target: c.area, do: c.do }, null, false); } else run();
    return outcome(`${c.label}: getting under way.`); } })));
  p.outcome = outcome; p.msg = report(u.cmdr, p.text, chips, true, noPause, { short: p.short }); p.run = run; proposals.push(p);
}
function checkProposals() {
  for (const p of proposals) if (!p.done && p.lapse && T >= p.lapse && !p.msg.answered) { p.done = true; p.msg.answered = 'Too late'; p.outcome('Too late now: it has been overtaken by events.', false); } // a question nobody answered in time is dropped, and its force is free again
  for (const p of proposals) if (!p.done && p.deadline && T >= p.deadline && !p.msg.answered) {
    p.done = true; p.msg.answered = 'No reply'; p.run(); bump('autoProceeded'); p.outcome('No word from you, Admiral. Proceeding as planned.', false);
  }
  if (proposals.length > 40) proposals = proposals.filter(p => !p.done || T - p.t < 1440);
}
// what a task force would do on its own: the best believed target (for orders from the chat)
function bestTarget(u) {
  const tr = intel.view(usBook, u, T, 700).filter(x => !x.forecast && x.kind !== 'base' && T - x.t < 360).sort((a, b) => (b.kind === 'carriers') - (a.kind === 'carriers') || a.d - b.d)[0];
  if (!tr) return null; const book = trackById(tr.id);
  return { c: { id: tr.id, lat: tr.pos.lat, lon: tr.pos.lon, ref: book?.ref }, g: { carriers: tr.kind === 'carriers', label: labelOfKind(tr.kind, tr.est) } };
}
function considerStrike(u) { return decideUS(u, 'contact'); }
function afterCarrierContact(g, c) { const R = rangesFor('us'); for (const u of US) if (!u.inPort && u.carriers.some(k => k.dmg < 1) && gdist(u, c) < R.D + 400) decideUS(u, 'contact'); for (const b of BASES) if (friendly(b) && gdist(b, c) < R.landB) decideBase(b, 'contact'); }

/* ---------------- Japanese carrier groups and every air base decide the same way ---------------- */
const JP_CMDR = { cd1: 'Nagumo', cd2: 'Yamaguchi', cd5: 'Hara', cd4: 'Kakuta' }; // carrier division commanders
const jpAdmiral = name => (W.jpAdmirals || []).find(a => name && a.name.toLowerCase().includes(String(name).toLowerCase()));
const jpTrack = id => jpBook.tracks.find(x => x.id === id);
function jpHome(g) { const dmg = (g.carriers || []).some(k => k.dmg === 1); return nearestBase(g, b => b.owner === 'jp' && (dmg ? b.repair >= 3 : b.port >= 3)) || BASE.kure; }
// carrier divisions in company fight as one force under the senior admiral (one decision, the air groups pooled), as the First Air Fleet did
const JP_SENIOR = ['cd1', 'cd2', 'cd5', 'cd4'];
const cvGroupAtSea = x => !x.away && x.state !== 'retire' && !x.invKey && (x.carriers || []).some(k => k.dmg < 1);
function jpCompany(g) {
  if (!cvGroupAtSea(g)) return [g];
  const rank = x => { const i = JP_SENIOR.indexOf(x.id); return i < 0 ? 99 : i; };
  return JP.filter(x => x === g || cvGroupAtSea(x) && gdist(x, g) < 120).sort((a, b) => rank(a) - rank(b) || (b.carriers.length - a.carriers.length));
}
// a striking force whose operation has a landing at sea covers it: leaving it costs the operation (W.value.cover)
function jpCovering(g) {
  const L = g.itin?.[g.leg]; if (!L?.op || !/striking|cover/.test(L.role || '')) return null;
  const inv = JP.find(x => x.invKey && x.invKey.startsWith(L.op + ':') && x.state !== 'retire' && !x.away);
  return inv ? { inv, beach: BASE[inv.invasion]?.sea || { lat: inv.lat, lon: inv.lon } } : null;
}
// a Japanese launch on a decision's target (now, or when this division's own deck is ready)
function launchJPFor(m, L) {
  const tr = jpTrack(L.target), tgt = tr && (tr.ref?.startsWith('base:') ? BASE[tr.ref.slice(5)] : US.find(u => u.id === tr.ref && !u.inPort));
  if (!tgt) return false;
  const hrs = flightH(gdist(m, tr.pos)), extra = L.runIn ? DW.runIn.credit * L.runIn * hrs : 0;
  if (!launchJP(m, tgt, !!tr.ref?.startsWith('base:'), { ...tr.pos }, L.mix, extra)) return false;
  if (tr.ref?.startsWith('base:')) m.baseStrike = null;
  m.plan = { target: tr.id, supp: L.commit?.supp || 0, t: T };
  if (L.runIn) m.steer = { to: { ...tr.pos }, kn: L.runIn, until: T + hrs * 60, kind: 'run_in' };
  return true;
}
function decideJP(g, event = 'hourly') {
  if (g.away || g.state === 'retire' || fighting(g)) return null;
  const company = jpCompany(g); if (company[0] !== g) return null; // the senior admiral decides for the divisions with him
  if (event === 'hourly' && g.lastDecT != null && T - g.lastDecT < 55) return null; // one considered decision an hour
  g.lastDecT = T;
  const cvs = (g.carriers || []).filter(k => k.dmg < 2), inv = !!g.invKey;
  if (g.carriers && !cvs.length && !inv) return null; // a carrier group that has lost its carriers is going home anyway
  // a group lying in harbour with nothing of ours reported within a long day's steaming has nothing to decide
  if ((g.speed || 0) < 1 && !g.atSea && !g.baseStrike && !jpBook.tracks.some(x => !x.forecast && x.kind !== 'base' && gdist(g, x.pos) < 1000)) return null;
  if (!cvs.length && !inv && !jpBook.tracks.some(x => !x.forecast && x.kind !== 'base' && gdist(g, x.pos) < 700)) return null; // a surface group only has to think when something of ours is reported near
  const name = JP_CMDR[g.id] || g.commander, adm = jpAdmiral(name), hb = jpHome(g);
  if (g.baseStrike) { const b = BASE[g.baseStrike.base]; if (!b || b.owner === 'jp' || T - g.baseStrike.t > 1440) g.baseStrike = null; else if (!jpBook.tracks.some(x => x.ref === 'base:' + b.id)) baseReport(jpBook, b, 'operation plan'); }
  const station = g.station || (g.itin[g.leg] && g.itin[g.leg].pos) || { lat: g.lat, lon: g.lon }, cov = company.map(jpCovering).find(Boolean);
  const actor = { id: g.id, side: 'jp', type: 'tf', name: g.name, cmdr: adm ? lastName(adm.name) : name, personality: personalityOf(adm?.traits || []), leash: 'free',
    mission: g.baseStrike ? { kind: 'strike', target: 'base:' + g.baseStrike.base, r: 300, ...(cov ? { value: DW.value.cover } : {}) } : inv ? { kind: 'invade', target: { ...(BASE[g.invasion]?.sea || station) }, r: 100 } : cov ? { kind: 'cover', target: { lat: cov.beach.lat, lon: cov.beach.lon }, r: 400, value: DW.value.cover } : { kind: 'patrol', target: { lat: station.lat, lon: station.lon }, r: 300 }, ledger: g.ledger || (g.ledger = {}) };
  const view = { t: T, hour: localHour(g.lon), pos: { lat: g.lat, lon: g.lon }, tracks: intel.view(jpBook, g, T, 1000),
    own: { carriers: company.flatMap(x => x.carriers || []), ships: company.flatMap(x => x.shipsArr.filter(s => !s.sunk)), fuel: 0.8, fast: inv ? 14 : 30, cruise: inv ? 12 : 16,
      airborne: company.some(x => strikes.some(s => s.home === x.id) || !!x.pendingLaunch), aloft: company.flatMap(x => aloftOf(x.id, 'jp')), lastLaunchH: Math.min(...company.map(x => (T - (x.lastLaunch ?? -1e9)) / 60)),
      launches12: Math.max(...company.map(x => (x.launchLog || []).filter(t => T - t < 720).length)) },
    home: { pos: { lat: hb.lat, lon: hb.lon }, name: hb.short }, spotted: company.some(x => x.spottedT != null) ? Math.max(...company.map(x => x.spottedT ?? -1e9)) : null, hitH: g.attackedAt != null ? (T - g.attackedAt) / 60 : null, friends: [],
    doing: g.steer && T < g.steer.until ? g.steer.kind || null : null, plan: planView(g, 'jp') };
  if (g.baseStrike) { const bt = jpBook.tracks.find(x => x.ref === 'base:' + g.baseStrike.base); if (bt) view.base = intel.ageTrack({ ...bt, est: { ...bt.est } }, T); }
  const d = decide(actor, view, { rnd, event, salt }), o = d.option, x = o.do || {};
  emitTrace(g.id, d.trace);
  let wave = 0;
  for (const m of company) { // every division in company carries out the one decision
    if (o.kind === 'carry_on' && m.steer?.kind !== 'run_in') m.steer = null;
    if (m !== g) m.lastDecT = T;
    // the others launch when their own decks are spotted and their groups formed up: separate waves, some minutes apart
    if (x.launch && m !== g) { wave += 20 + rnd() * 40; m.pendingLaunch = { at: T + wave, L: { ...x.launch } }; }
    else if (x.launch) launchJPFor(m, x.launch);
    if (x.move) m.steer = { to: x.move.to, kn: x.move.kn, until: T + (x.move.hours || 6) * 60, closeTo: x.move.closeTo, target: x.move.target, kind: o.kind };
    if (x.mission?.kind === 'return') { const mh = jpHome(m), minv = !!m.invKey; m.state = 'retire'; m.retireTo = minv ? m.invFrom : mh.id; m.steer = null; m.retireUntil = T + (minv ? 0 : ((m.carriers || []).some(k => k.dmg === 1) ? 14 : 2) * 1440); } // a landing force that turns back reports it when it gets in (jpAI)
  }
  return d;
}
// the planes of a base that can fly today
const fit = b => { const q = C.flying(b.dmg || 0, b.airfield), o = {}; for (const k in b.air) o[k] = Math.round(b.air[k] * q * SU.flies(b.sup ?? 1)); return o; };
// an air base with bombers: strike a fresh report within reach, or keep the bombers on the ground
function decideBase(b, event = 'hourly') {
  const side = b.owner === 'jp' ? 'jp' : friendly(b) ? 'us' : null; if (!side || b.dmg >= 2 || (b.air.bomber < 4 && b.air.dive < 6)) return null;
  const book = side === 'us' ? usBook : jpBook, R = rangesFor(side);
  // a raid the staff ordered on an enemy base (runProbe): standing until flown or until it lapses
  if (b.raidOrder && (T > b.raidOrder.until || !BASE[b.raidOrder.target] || BASE[b.raidOrder.target].owner === b.owner)) b.raidOrder = null;
  const ordTr = b.raidOrder && book.tracks.find(x => x.ref === 'base:' + b.raidOrder.target);
  // nothing to decide without a report of ships in reach recent enough to search on, or an enemy airfield in reach
  if (!ordTr && !book.tracks.some(x => !x.forecast && gdist(b, x.pos) < R.landB && (x.kind === 'base' ? (x.est.airfield ?? 1) > 0 : T - x.t < DW.base.searchAgeH * 60))) return null;
  const adm = side === 'jp' ? jpAdmiral('Tsukahara') : null;
  const mission = ordTr ? { kind: 'strike', target: ordTr.id, ordered: true, why: b.raidOrder.why } : { kind: 'patrol' };
  const actor = { id: 'base:' + b.id, side, type: 'base', name: `${b.short} air group`, cmdr: adm ? lastName(adm.name) : 'staff', personality: personalityOf(adm?.traits || []), leash: 'free', mission, ledger: b.ledger || (b.ledger = {}) };
  const view = { t: T, hour: localHour(b.lon), pos: { lat: b.lat, lon: b.lon }, tracks: intel.view(book, b, T, 1000), own: { air: fit(b), dmg: b.dmg, airfield: b.airfield, coolH: Math.max(0, ((b.cool || 0) - T) / 60) }, home: { pos: { lat: b.lat, lon: b.lon }, name: b.short } };
  const d = decide(actor, view, { rnd, event, salt }), L = d.option.do?.launch;
  emitTrace(actor.id, d.trace);
  if (!L) return d;
  const tr = book.tracks.find(x => x.id === L.target), atBase = tr?.kind === 'base', tgt = tr && (atBase ? BASE[tr.ref.slice(5)] : side === 'us' ? JP.find(g => g.id === tr.ref) : US.find(u => u.id === tr.ref && !u.inPort));
  if (!tgt) return d;
  const n = { B: Math.min(L.planes.B || 0, b.air.bomber), D: Math.min(L.planes.D || 0, b.air.dive), F: Math.min(L.planes.F || 0, b.air.fighter) };
  const st = launchLand(b, side, atBase ? tr.ref : tgt.id, atBase ? { lat: tgt.lat, lon: tgt.lon } : { ...tr.pos }, n, side === 'jp' ? `Bombers from ${b.short}` : `${b.owner === 'us' ? '' : 'Allied '}bombers from ${b.short}`);
  if (atBase) b.raidOrder = null;
  b.cool = T + (side === 'jp' ? 20 : 10) * 60;
  if (side === 'us') { bump('landStrikesUS'); st.msgText = `${n.B ? `${n.B} heavy bombers` : ''}${n.B && n.D ? ' and ' : ''}${n.D ? `${n.D} dive bombers` : ''} have taken off from ${b.short} to attack the ${labelOfKind(tr.kind, tr.est).toLowerCase()} ${Math.round(gdist(b, tr.pos) / 10) * 10} miles out.`; st.msg = report('staff', st.msgText, null, false); }
  return d;
}
// a fresh report reaches every commander who could act on it
function alertJapan(p) { const R = rangesFor('jp'); for (const g of JP) if (gdist(g, p) < R.D + 400) decideJP(g, 'contact'); for (const b of BASES) if (b.owner === 'jp' && gdist(b, p) < R.landB) decideBase(b, 'contact'); }

/* ---------------- idle task forces: missions for Nimitz's priorities (decide.planMissions) ---------------- */
// what is coming ashore, as far as we know: the landings HYPO has dated, and Japanese troops already fighting on a beach of ours
const worthOf = b => (b.garrison || 0) < 1 ? 0.15 : cl(((b.airfield || 0) + (b.port || 0) + 2 * b.garrison) / 8, 0.15, 1); // what the place is to us: a field, an anchorage, men to lose. With nobody ashore to hold it there is no fight to join
export function threatsAshore() {
  const worth = worthOf, men = pts => cl(pts / 4, DW.plan.worth, 1); // our own men ashore or on their way (ours): a division is worth all we can send
  const out = BASES.filter(b => b.fight && (b.fight.by === 'us' || nearHome(b))).map(b => ({ base: b.id, pos: { lat: b.lat, lon: b.lon }, t: b.fight.t0 ?? T, conf: 1, worth: b.fight.by === 'us' ? men(b.fight.att) : worth(b), fight: true, ours: b.fight.by === 'us', label: b.short }));
  for (const L of marines.sea) { const b = BASE[L.base]; if (!out.some(x => x.base === b.id)) out.push({ base: b.id, pos: { lat: b.lat, lon: b.lon }, t: L.t, conf: 1, worth: men(L.pts), ours: true, label: b.short }); }
  for (const o of operations) { const r = o.revealed; if (!r?.dates || o.state === 'postponed') continue;
    (r.dates.landings || []).forEach((d, i) => { const b = BASE[r.objective?.[i]], t = tOf(d) + 360; if (b && t > T && nearHome(b) && b.owner !== 'jp' && !out.some(x => x.base === b.id)) out.push({ base: b.id, pos: { lat: b.lat, lon: b.lon }, t, conf: 0.25 + 0.35 * (o.confidence || 0), worth: worth(b), cv: r.forces ? r.forces.reduce((a, f) => a + f.carriers.length, 0) : null, label: b.short }); }); }
  return out;
}
// a force already out covering an area goes to the beach in it that is threatened (the same mission, its station moved)
function restation(threats) {
  for (const u of US) { const o = u.order, A = AREAS[u.mission]; if (u.inPort || !A || o.posture !== 'patrol' || o.fromNimitz || u.attackOn || u.raid || u.due || openProposal(u) || !u.carriers.some(k => k.dmg < 1)) continue;
    // in its own area it goes; to another area the Admiral wants defended only when that is worth more than the quiet watch it keeps (the staff's own weights), and not once enough decks are bound there
    const rank = a => { const i = priorities.findIndex(P => P.area === a), R = DW.plan.rank; return R[i < 0 ? R.length - 1 : Math.min(i, R.length - 1)]; }, inA = (x, a) => gdist(x.pos, AREAS[a].c) <= AREAS[a].r + 300;
    const decksAt = x => US.reduce((n, v) => n + (v !== u && (v.due ? v.due.target === x.base : !v.inPort && v.order.defend && v.order.obj && gdist(v.order.obj, x.pos) < 60) ? v.carriers.filter(k => k.dmg < 1).length : 0), 0);
    const areaOf = x => inA(x, u.mission) ? u.mission : priorities.find(P => P.aim === 'defend' && AREAS[P.area] && inA(x, P.area) && rank(P.area) * 2 * x.conf * x.worth * (decksAt(x) >= (x.cv ?? DW.plan.match) ? DW.plan.covered : 1) > rank(u.mission) * DW.plan.quiet)?.area;
    const th = threats.filter(x => x.worth >= DW.plan.worth && areaOf(x) && T + sailH(u, u, x.pos) * 60 < x.t + DW.plan.relief * 1440 && u.fuel - gdist(u, x.pos) * 0.00011 * 1.15 > 0.3).sort((a, b) => b.conf * b.worth - a.conf * a.worth || a.t - b.t)[0]; if (!th) continue;
    applyMission(u, { kind: 'defend', target: th.base, due: th.fight ? null : th.t, area: areaOf(th), ours: th.ours });
    say(u, th.ours ? (th.fight ? `The Marines are fighting at ${th.label}. I am going to their support.` : `The Marines land at ${th.label} on ${dateTxt(th.t)}. I am moving to cover them.`) : th.fight ? `Japanese troops are ashore at ${th.label}. I am going to its help.` : `HYPO dates a landing at ${th.label} for ${dateTxt(th.t)}. I am moving to meet it.`, false, false, { short: `Moving to cover ${th.label}.` }); }
  // and when that beach is quiet again (held, lost, or the landing called off) it goes back to the area's station, or to the next one threatened
  for (const u of US) { const o = u.order, A = AREAS[u.mission]; if (u.inPort || !A || !(o.posture === 'strike' && o.defend && !o.hunt) || o.fromNimitz || u.attackOn || !o.obj) continue;
    if (threats.some(x => gdist(x.pos, o.obj) < 60) || intel.view(usBook, o.obj, T, 350).some(tr => !tr.forecast && tr.kind !== 'base')) continue; // still threatened, or the enemy is still about
    applyMission(u, { kind: 'patrol', target: A.station, r: 250, area: u.mission }); }
}
const REST = 7; // days a force told to stay in port is left alone, unless a beach comes under threat that was not when he said so
const resting = (u, threats) => !!u.rest && T < u.rest.t && !threats.some(x => x.worth >= DW.plan.worth && !u.rest.th.includes(x.base));
function planIdle() {
  if (!priorities.length) return;
  const threats = threatsAshore(); restation(threats);
  const ready = US.filter(u => u.inPort && u.fuel >= 0.9 && u.carriers.length && !u.carriers.some(k => k.dmg > 0) && !openProposal(u) && !u.due && !u.todo && T - (u.portSince ?? -1e9) >= 2 * 1440 && !resting(u, threats));
  if (!ready.length) return;
  const units = ready.map(u => ({ actor: actorOf(u), view: { pos: { lat: u.lat, lon: u.lon }, hour: 12, own: ownOf(u), home: { pos: { lat: u.lat, lon: u.lon }, name: BASE[u.inPort].short } } }));
  const bases = usBook.tracks.filter(tr => tr.kind === 'base' && BASE[tr.ref.slice(5)]?.owner === 'jp').map(tr => { const b = BASE[tr.ref.slice(5)]; return { id: b.id, short: b.short, pos: { lat: b.lat, lon: b.lon }, est: tr.est, raidedT: b.raidedT, track: intel.ageTrack({ ...tr, est: { ...tr.est } }, T) }; })
    .filter(x => BASE[x.id].airfield + BASE[x.id].port >= 2);
  const areas = Object.fromEntries(Object.entries(AREAS).map(([n, A]) => [n, { ...A, stationName: describePos(A.station) }]));
  const forecasts = usBook.tracks.filter(tr => tr.forecast && !/^op-hunt-/.test(tr.key)).map(tr => ({ id: tr.id, kind: tr.kind, forecast: true, pos: tr.pos, t: tr.t, confidence: tr.confidence, label: tr.label, target: tr.target })); // (carriers out looking for a raider threaten nothing of ours: a warning to whoever is there, no reason to send anybody)
  const covered = {}; for (const x of US) { const a = x.due?.area || (!x.inPort && x.order.posture !== 'return' && x.mission); if (a) covered[a] = (covered[a] || 0) + x.carriers.filter(k => k.dmg < 1).length; } // our decks out in each area, or waiting in port for a date there
  const res = planMissions(units, priorities, { t: T, areas, bases, tracks: intel.view(usBook, HOME, T, 6000).filter(x => !x.forecast && x.kind !== 'base'), forecasts, covered, threats }, { rnd, salt });
  for (const r of res) {
    const u = US.find(x => x.id === r.unit), actor = actorOf(u); emitTrace(u.id, r.trace);
    if (r.option.kind !== 'mission') continue;
    const o = { ...r.option, kind: 'mission', target: r.option.do.mission.area };
    runDecision(u, actor, { option: o, choices: r.choices, authority: r.authority, meanwhile: null, trace: r.trace });
  }
}

/* ---------------- Japanese invasion forces sail before each landing ---------------- */
function scheduleInvasions() {
  for (const l of landings) {
    if (invSched.has(l.id)) continue;
    const b = BASE[l.base]; if (!b || (l.kind !== 'reinforce' && b.owner === 'jp')) continue;
    const from = BASE[l.from] && BASE[l.from].owner === 'jp' && l.from !== l.base ? BASE[l.from] : nearestBase(b, x => x.owner === 'jp' && x.port >= 2 && x !== b); if (!from) continue;
    const hours = gdist(from, b) * 1.25 / 12, dep = l.t - hours * 60;
    if (T < dep - 1440) continue;
    invSched.add(l.id);
    const troops = l.troops || ground.forceFor(b.garrison || 0), ap = ground.shipsFor(troops), dd = Math.min(6, 2 + Math.round(ap / 3)); // the force the planner sized to the garrison it expects
    const g = { troops, apN: ap, id: 'inv-' + l.id.replace(/:/g, '-'), name: `${l.kind === 'reinforce' ? 'Reinforcements' : 'Landing force'} for ${b.short}`, base: from.id, lat: (from.sea || from).lat, lon: (from.sea || from).lon, shipsArr: [{ name: 'Transports', type: 'AP', class: 'Maru', count: ap }, { name: 'Destroyers', type: 'DD', class: 'Mutsuki', count: dd }], label: 'Transport group', desc: 'transports with a destroyer escort', ships: ap + dd, vis: 0.9, capShare: 0.6,
      invasion: l.base, invKey: l.id, invFrom: from.id, invT: l.t, opId: l.opId, invKind: l.kind, itin: [{ to: l.base, depT: Math.max(T, dep), arrT: l.t, pos: b.beach ? { lat: b.beach[0], lon: b.beach[1] } : b.sea || { lat: b.lat, lon: b.lon } }], leg: 0, state: 'itin', lastSeen: -1e9 };
    JP.push(g);
  }
  // a landing the planner has dropped before it happened: its convoy turns back
  for (const g of JP) if (g.invKey && g.invasion && g.state !== 'retire' && !landings.some(l => l.id === g.invKey)) { g.state = 'retire'; g.retireTo = g.invFrom; g.retireUntil = T; g.cancelled = true; }
}
function invasionArrived(g) {
  const b = BASE[g.invasion], ap = (g.shipsArr || []).find(x => x.type === 'AP'), ashore = (g.troops ?? 2.5) * (g.apN ? Math.min(1, (ap?.count || 0) / g.apN) : 1); // the troops of the transports that got there
  g.invasion = null; const go = T + ground.GP.stay * 60; Object.assign(g, { unload: T, post: { lat: g.lat, lon: g.lon }, hdg: b.beach?.[2] ?? g.hdg }); // bows to seaward, ready to run for it
  g.itin.push({ to: g.invFrom, depT: go, arrT: go + gdist(g, BASE[g.invFrom]) / 12 * 60, pos: BASE[g.invFrom].sea, done: true });
  if (b.owner === 'jp' && !b.fight) { b.garrison = Math.min(5, (b.garrison || 0) + ashore / 2); planner.events({ type: 'landed', base: b.id, opId: g.opId }); return; }
  if (ashore < 0.2) { bump('landingsTurnedBack'); report('staff', `The Japanese convoy reached ${b.short} with almost nothing left to land.`, null, true, false, { short: `The landing at ${b.short} has failed.` }); planner.events({ type: 'landing_failed', base: b.id, opId: g.opId, met: b.garrison }); return; }
  goAshore(b, 'jp', ashore, g.opId);
}
/* ---------------- the fight ashore (sim/ground.js): days, not a coin toss ---------------- */
const fitCV = (list, b, r) => list.filter(x => !x.inPort && x.state !== 'retire' && gdist(x, b) < r).reduce((a, x) => a + (x.carriers || []).filter(k => k.dmg < 1).length, 0);
const bombersNear = (own, b, r, not) => BASES.reduce((a, x) => a + (own(x) && x !== not && x.dmg < 2 && !x.fight && gdist(x, b) < r ? (x.air.bomber || 0) + (x.air.dive || 0) : 0), 0);
const coverNear = (own, b) => BASES.reduce((a, x) => a + (own(x) && x.dmg < 2 && (x === b || !x.fight && gdist(x, b) < 200) ? x.air.fighter || 0 : 0), 0); // fighters that can stay over a beach: its own, and those of fields close by
function groundSay(b, text, urgent, short, end) { // one running report a fight
  if (!nearHome(b) && b.fight?.by !== 'us') return; const h = groundMsg[b.id];
  if (h) { h.lines.push(`${dateTxt(T)}: ${text}`); update(h.msg, h.lines.join('\n'), { urgent, move: !!urgent, short }); } else { const lines = [`${dateTxt(T)}: ${text}`]; groundMsg[b.id] = { lines, msg: report('staff', lines[0], null, urgent, false, { short }) }; }
  if (end) delete groundMsg[b.id];
}
/** the Japanese convoy unloading off a base now, if there is one */
export const convoyOff = id => JP.find(g => g.unload && g.itin[g.leg - 1]?.to === id);
function goAshore(b, by, pts, opId) {
  if (b.fight) { ground.join(b.fight, by, pts); groundSay(b, by === b.fight.by ? `About ${ground.men(pts)} more ${by === 'us' ? 'of ours' : 'Japanese'} have gone ashore at ${b.short}.` : `Fresh ${by === 'us' ? 'Marines' : 'Japanese troops'} have come in to hold ${b.short}.`, true, `More ${by === 'us' ? 'Marines' : 'Japanese troops'} ashore at ${b.short}.`); return; }
  const def = b.garrison || 0; if (def <= 0) { won(b, by, pts, opId); return; }
  b.fight = { ...ground.begin(by, pts, def, T, rnd), opId }; bump(by === 'us' ? 'usLandings' : 'jpLandings'); news.push({ t: T, text: by === 'us' ? `Marines land at ${b.short}` : `Japanese troops land at ${b.short}` }); hooks.log('ground', { base: b.id, by, att: +pts.toFixed(1), def });
  groundSay(b, by === 'us' ? `The Marines are ashore at ${b.short}: about ${ground.men(pts)} against a garrison of about ${ground.men(def)}. Carriers near by will count.` : `Japanese troops are landing at ${b.short}: about ${ground.men(pts)} against our ${ground.men(def)}. Carriers near by will count.`, true, by === 'us' ? `The Marines are ashore at ${b.short}.` : `Japanese troops are landing at ${b.short}.`);
}
function groundTick() { // every six hours
  for (const b of BASES) {
    const f = b.fight; if (!f) continue; const theirs = x => x.owner === 'jp', ours = friendly;
    const us = 0.7 * fitCV(US, b, 250), jp = 0.7 * fitCV(JP, b, 250), usC = coverNear(ours, b), jpC = coverNear(theirs, b), usF = bombersNear(ours, b, 350, b) >= 10 || (b.owner !== 'jp' && b.dmg < 2 && (b.air.bomber || 0) + (b.air.dive || 0) >= 6), jpF = bombersNear(theirs, b, 450, b) >= 10 || (b.owner === 'jp' && b.dmg < 2 && (b.air.bomber || 0) + (b.air.dive || 0) >= 6);
    const res = ground.step(f, f.by === 'jp' ? { attAir: jp, defAir: us, attField: jpF, defField: usF, attCover: jpC, defCover: usC, bombed: b.dmg >= 2, hungry: b.sup < SU.SP.short } : { attAir: us, defAir: jp, attField: usF, defField: jpF, attCover: usC, defCover: jpC, bombed: b.dmg >= 2, hungry: b.sup < SU.SP.short }, rnd);
    if (res === 'taken') won(b, f.by, f.att, f.opId); else if (res) lost(b, f); else if (f.n % 4 === 0) { // a line the first day, then when the fight turns, or every fourth day
      const how = ground.stands(f, f.by === 'us' ? 'us' : 'def'); if (how === f.said && f.n - f.saidN < 16) continue; f.said = how; f.saidN = f.n;
      const a = ground.men(f.by === 'us' ? f.att : f.def), z = ground.men(f.by === 'us' ? f.def : f.att); groundSay(b, `Day ${f.n / 4 + 1} at ${b.short}. Our men are ${how}: about ${a} against ${z}.`, false, `${b.short}, day ${f.n / 4 + 1}: ${how}, ${a.replace(/ men$/, '')} against ${z.replace(/ men$/, '')}.`); // the place first: two fights share a card
    }
  }
}
/** an enemy place within 40 miles of the beach just won is the same objective (Tulagi and Guadalcanal, Lae and Salamaua): the men to spare go on to it, if they are enough */
function onward(b, by, left) {
  const nb = BASES.find(x => x !== b && !x.fight && (by === 'us' ? x.owner === 'jp' : friendly(x)) && gdist(x, b) < 40), pts = left - 1;
  return nb && pts >= 1 && ground.odds(pts, nb.garrison || 0.5) > 0.65 ? { nb, pts } : null;
}
function won(b, by, left, opId) {
  const on = onward(b, by, left); if (on) left -= on.pts;
  const f = b.fight, days = f ? Math.max(1, Math.round(f.n / 4)) : 0, h = groundMsg[b.id]; b.garrison = Math.max(1, Math.round(left)); hooks.log('ground', { base: b.id, by, won: true, left: +left.toFixed(1), days });
  if (by === 'jp') {
    if (h) groundSay(b, `${b.short} has fallen after ${days === 1 ? 'a day' : days + ' days'} of fighting.`, true, `${b.short} has fallen.`, true);
    b.fight = null; captureBase(b, !!h); planner.events({ type: 'landed', base: b.id, opId }); if (on) goAshore(on.nb, by, on.pts, opId); return;
  }
  const t = `${b.short} is ours${days ? ` after ${days === 1 ? 'a day' : days + ' days'} of fighting` : ''}. ${b.airfield < 3 ? 'The engineers say planes can use the field in about ten days.' : ''}`; if (h || f) groundSay(b, t, true, `${b.short} is ours.`, true); else report('staff', t, null, true, false, { short: `${b.short} is ours.` });
  b.fight = null; b.owner = 'us'; b.heldT = T; b.sup = 1; b.supSaid = 0; for (const k in b.air) b.air[k] = 0; b.air0 = { patrol: 0, fighter: 0, bomber: 0, dive: 0 }; b.dmg = 0; if (!BASES.some(x => x !== b && x.owner === 'us' && x.opens && gdist(x, b) < 40)) b.opens = T + 10 * 1440; setPlaceSide(b); hooks.onBaseOwnerChanged(b); news.push({ t: T, text: `Marines have taken ${b.short}` }); bump('basesRetaken');
  if (on) goAshore(on.nb, 'us', on.pts, opId);
}
function lost(b, f) {
  const days = Math.max(1, Math.round(f.n / 4)); b.fight = null; b.garrison = Math.max(1, Math.round(f.def)); hooks.log('ground', { base: b.id, by: f.by, won: false, left: +f.def.toFixed(1), days });
  if (f.by === 'jp') { const g = convoyOff(b.id); if (g) g.itin[g.leg].depT = T; /* nobody left to unload for */ b.fight = null; groundSay(b, `${b.short} has held. The Japanese landing is beaten after ${days === 1 ? 'a day' : days + ' days'}.`, true, `${b.short} has held. The landing is beaten.`, true); news.push({ t: T, text: `Japanese landing at ${b.short} beaten` }); bump('landingsBeaten'); planner.events({ type: 'landing_failed', base: b.id, opId: f.opId, met: f.def0 }); return; }
  b.fight = f; groundSay(b, `We could not take ${b.short}. The Marines are being brought off after ${days === 1 ? 'a day' : days + ' days'}; they will need a month to refit.`, true, `The landing at ${b.short} has failed.`, true); b.fight = null; news.push({ t: T, text: `The Marines are thrown back at ${b.short}` });
  marines.ready.push({ name: 'The Marines', pts: Math.max(1, +(f.att0 * 0.6).toFixed(1)), t: T + 30 * 1440 });
}
/* ---------------- the Marines: from August we can take bases back ---------------- */
function newMarines() { return { ready: [{ name: 'The 1st Marine Division', pts: 4, t: tOf('1942-08-01') }, { name: 'The 2nd Marine Division', pts: 3, t: tOf('1942-11-01') }], sea: [] }; }
const depotFor = b => nearestBase(b, x => friendly(x) && x.port >= 3 && !x.fight && x !== b);
/** where a landing would pay: what the place is worth to us, against the garrison, the bombers in reach of it and the way there (the staff's estimate) */
export function landingChoices(pts) {
  const L = BASES.filter(b => b.owner === 'jp' && !b.fight && !(b.lon > 95 && b.lon < 140)).map(b => {
    const from = depotFor(b), d = from ? gdist(from, b) : 9999, p = ground.odds(pts, b.garrison || 0.5), air = bombersNear(x => x.owner === 'jp', b, 450);
    const near = BASES.filter(x => friendly(x) && x.port >= 2 && gdist(x, b) < 700).length; // it shields, or threatens, what lies near it
    return { b, from, d, p, air, near, score: (2.5 + b.airfield + b.port * 0.5 + near * 0.8) * p - air / 30 - d / 700 };
  }).filter(x => x.near && x.d < 1500 && x.p > 0.65).sort((x, y) => y.score - x.score); // only where a base of ours is near enough to support them
  return L.filter((x, i) => !L.slice(0, i).some(y => gdist(y.b, x.b) < 40)); // a place in sight of a better one is the same objective
}
const landingDays = (from, b) => 4 + gdist(from, b) * 1.25 / 12 / 24;
export function landMarines(place) {
  const b = BASE[place] || BASES.find(x => x.short.toLowerCase() === String(place || '').toLowerCase()) || BASES.find(x => String(place || '').length > 3 && x.short.toLowerCase().includes(String(place).toLowerCase())), m = marines.ready.find(x => T >= x.t);
  if (!b) return { ok: false, error: `I do not know a base called ${place}` };
  if (!m) { const n = marines.ready.sort((x, y) => x.t - y.t)[0]; return { ok: false, error: n ? `the Marines are not ready before ${dateTxt(n.t)}` : marines.sea.length ? 'every Marine division is already committed' : 'no Marines are left to send' }; }
  if (b.owner !== 'jp' && !b.fight) return { ok: false, error: `${b.short} is not in Japanese hands` };
  const from = depotFor(b); if (!from || gdist(from, b) > 1800) return { ok: false, error: `${b.short} is too far from any port of ours for the transports` };
  marines.ready.splice(marines.ready.indexOf(m), 1); const at = T + landingDays(from, b) * 1440; marines.sea.push({ name: m.name, pts: m.pts, base: b.id, from: from.id, t: at }); news.push({ t: T, text: `Marines to land at ${b.short} on ${dateTxt(at)}` });
  return { ok: true, summary: `${m.name} will sail from ${from.short} and land at ${b.short} on ${dateTxt(at)}. They need our carriers near ${b.short} that day: Japanese bombers and warships are the danger` };
}
function marinesTick() { // once a day; and each hour for a landing that is due
  offerCover();
  for (const L of marines.sea.slice()) if (T >= L.t) {
    marines.sea.splice(marines.sea.indexOf(L), 1); const b = BASE[L.base], us = fitCV(US, b, 300), jp = fitCV(JP, b, 300);
    if (friendly(b) && !b.fight) { b.garrison = Math.min(5, (b.garrison || 0) + L.pts); report('staff', `${L.name} went ashore at ${b.short} without a fight and will hold it.`, null, false, true); continue; }
    if (jp > us) { marines.ready.push({ name: L.name, pts: L.pts, t: T + 10 * 1440 }); report('staff', `Japanese carriers are off ${b.short} and ours are not. The transports have turned back; the Marines can try again in ten days.`, null, true, false, { short: `The Marines have turned back from ${b.short}: enemy carriers.` }); continue; }
    const n = bombersNear(x => x.owner === 'jp', b, 450), hit = Math.min(0.5, n / 90) * (0.4 + 0.8 * rnd()) * (us ? 0.3 : 1), pts = L.pts * (1 - hit);
    if (hit > 0.08) report('staff', `Japanese bombers got at the transports off ${b.short}. ${ground.men(L.pts * hit)} did not get ashore.${us ? '' : ' There was no carrier near to cover them.'}`, null, true, false, { short: `Bombers hit the transports off ${b.short}.` });
    goAshore(b, 'us', pts, null);
  }
}
/** the Marines and the fighting ashore, for the staff to report */
export const marinesNow = () => ({ ready: marines.ready.filter(m => T >= m.t).map(m => `${m.name}, about ${ground.men(m.pts)}`), later: marines.ready.filter(m => T < m.t).map(m => `${m.name}, ready ${dateTxt(m.t)}`), atSea: marines.sea.map(L => `${L.name}, to land at ${BASE[L.base].short} on ${dateTxt(L.t)}`),
  fighting: BASES.filter(b => b.fight && (b.fight.by === 'us' || nearHome(b))).map(fightLine) });
export const fightLine = b => { const f = b.fight, us = f.by === 'us', a = us ? f.att : f.def, z = us ? f.def : f.att; return `${us ? 'Marines' : 'Japanese troops'} ashore at ${b.short} since ${dateTxt(f.t0)}: our ${ground.men(a)} against ${ground.men(z)}, ${ground.stands(f, us ? 'us' : 'def')}`; };
const are = m => /s$/.test(m.name) ? 'are' : 'is';
function marinesReady() {
  const m = marines.ready.find(x => T >= x.t && !x.told); if (!m) return; m.told = true; const best = landingChoices(m.pts).slice(0, 3); if (!best.length) { report('staff', `${m.name} ${are(m)} ready to land, about ${ground.men(m.pts)}. Nothing Japan holds is in reach of our ports yet. Tell us when you want them.`, null, false, true); return; }
  const next = x => BASES.find(y => y !== x.b && y.owner === 'jp' && !y.fight && gdist(y, x.b) < 40);
  const L = best.map(x => `${x.b.short}${next(x) ? ' with ' + next(x).short : ''} (garrison about ${ground.men((x.b.garrison || 0.3) + (next(x)?.garrison || 0))}${x.air >= 10 ? `, ${Math.round(x.air / 5) * 5} bombers in reach` : ''})`), msg = {}; let text = `${m.name} ${are(m)} ready to land, about ${ground.men(m.pts)}. We suggest ${andList(L)}. They will need our carriers over them on the day. Where do we send them?`;
  const go = id => () => { const r = landMarines(id); update(msg.m, `${text}\n${hmNow()} ${r.ok ? r.summary : 'We cannot: ' + r.error}.`, {}); };
  msg.m = report('staff', text, [...best.map(x => ({ label: x.b.short, act: go(x.b.id) })), { label: 'Hold them', act: () => update(msg.m, `${text}\n${hmNow()} Understood. Tell the staff when you want them landed.`, {}) }], true, false, { short: `The Marines are ready to land. Where?` });
}
/* ---------------- the Seabees: three crews that build up our bases (sim/seabees.js has the numbers) ---------------- */
// a crew: { id, at: the base it works at, or where it last did, job: { by: 'us' (the Admiral) or 'staff', want: the ratings to reach; none: all the place can take } }. It goes from one base to another at once
// bees.sites: what is being built at a base: { k: the work in hand, done: { airfield: days of one crew so far, ... }, hit: the last raid counted }
function newBees() { return { units: Array.from({ length: SEA.CREWS }, (_, i) => ({ id: 'crew' + (i + 1), at: HOME.id })), sites: {} }; }
/** a save from when battalions arrived through the year and travelled: the three with the most to do are the crews */
function loadBees(o) { const w = newBees(); if (!o) return w; o = structuredClone(o); if (o.units.length === SEA.CREWS && o.units.every(u => u.at && !u.t)) return o; const rank = u => u.job ? u.job.by === 'us' ? 0 : 1 : 2, L = o.units.filter(u => !u.lost && (u.at || u.to)).sort((x, y) => rank(x) - rank(y));
  w.sites = o.sites || {}; w.units.forEach((u, i) => { const x = L[i]; if (x) { u.id = x.id; u.at = x.at || x.to; if (x.job) u.job = x.job; } }); return w; }
const cutOff = b => b.lon > 95 && b.lon < 140 && b.lat > -12; // the Philippines and the Indies: no transport of ours gets through
const beesAt = b => bees.units.filter(u => u.at === b.id && u.job);
const beeSite = b => bees.sites[b.id] || (bees.sites[b.id] = { done: {}, hit: b.hitT ?? -1e9 });
const beeJob = b => { const L = beesAt(b); return (L.find(u => u.job.by === 'us') || L[0])?.job; }; // his orders come before the staff's plan
const beeLeft = (b, k, n) => ((SEA.stepDays(b, k) - (bees.sites[b.id]?.done[k] || 0)) / (SEA.pace(b, n) || 1)); // days until the step is done
const daysW = d => { const n = Math.max(1, Math.round(d)); return `${n} day${n > 1 ? 's' : ''}`; };
function sendBees(u, b, job) {
  if (u.job?.p) letGo(BASE[u.job.at], u.job.p); // what it was at stays as it is
  if (b.plots && !job.p) { const p = SEA.plotFor(b, SEA.nextKind(b, job)); setPlot(b, p, 'staff').u = u.id; job = { by: 'staff', p: p.id, at: b.id }; }
  if (!b.plots && !beesAt(b).length) beeSite(b).hit = b.hitT ?? -1e9; u.job = job; u.at = b.id;
}
/** what the staff would do with a crew today: the plan's next piece of work that is due and short of men, soonest first */
function staffJob(u, early = 0) {
  const seen = new Set();
  for (const p of bees.plan) { const b = BASE[p.base]; if (seen.has(b.id) || !friendly(b) || b.fight || cutOff(b) || !SEA.openAt(b, p).length) continue; seen.add(b.id); // one piece of work a place at a time
    const on = beesAt(b).filter(x => x !== u).length; if (on >= SEA.SB.most) continue;
    const days = SEA.jobDays(b, p.want, bees.sites[b.id]?.done), left = (p.t - T) / 1440;
    if (on ? days > 10 && left + SEA.SB.late < days : left <= days + SEA.SB.lead + early) return { b, job: { by: 'staff', want: p.want } }; }
  return null;
}
/** the places worth building at, for a crew that has nothing to do: the staff's own first, then by siteValue */
function beeChoices(u, n = 3) {
  const risky = new Set(ashore().filter(a => a.by === 'jp').map(a => a.base)), foes = BASES.filter(b => b.owner === 'jp'), first = staffJob(u, SEA.SB.soon), near = b => usBook.tracks.reduce((a, tr) => a + (tr.kind === 'base' && gdist(tr.pos, b) < 600 ? tr.est.bombers || 0 : 0), 0);
  const L = BASES.filter(b => friendly(b) && !b.fight && !cutOff(b) && (b.lon > 140 || b.lon < -150) && b !== first?.b && (b.port || 0) < 4 && !risky.has(b.id) && !beesAt(b).length).map(b => SEA.siteValue(b, { priority: priorities.some(P => AREAS[P.area] && gdist(b, AREAS[P.area].c) <= AREAS[P.area].r + 300), front: Math.min(...foes.map(f => gdist(f, b))), bombers: near(b) })).filter(x => x.k).sort((x, y) => y.score - x.score);
  return [...(first ? [{ b: first.b, k: SEA.nextKind(first.b, first.job), job: first.job }] : []), ...L].slice(0, n);
}
/** where the staff puts a crew its plan has no work for yet: the best place, one step at a time, never one a landing is expected at. So nobody has to look after them */
// By themselves they go only where Americans are: a base of ours, or an ally's from the day our men came there in 1942 (the first date of ours in 1942.json). Before, they built airstrips on Vichy French Wallis and at Buna in the first week of January. His own orders may send them anywhere
const ours = b => b.owner === 'us' || (b.changes || []).some(c => (c.owner === 'us' || c.owner === 'allied') && tOf(c.date) <= T);
function siteJob(u) { const C = beeChoices(u, 99).find(x => !x.job && x.score > 0 && ours(x.b)); return C ? { b: C.b, job: { by: 'staff', want: { [C.k]: SEA.rated(C.b, C.k) + 1 } } } : null; }
function beesTick() { // every hour
  plotTick();
  for (const b of BASES) { const L = b.plots ? [] : beesAt(b); if (!L.length) continue; const s = beeSite(b), k = SEA.nextKind(b, beeJob(b), s.k); s.k = k;
    if ((b.hitT ?? -1e9) > s.hit) { s.hit = b.hitT; if (k) s.done[k] = Math.max(0, (s.done[k] || 0) - SEA.SB.back * (b.dmg || 0)); } // a raid undoes some days of work
    if (!k) { beesFree(b); continue; }
    s.done[k] = (s.done[k] || 0) + SEA.pace(b, L.length) / 24 * ((b.sup ?? 1) < SU.SP.short ? 0.5 : 1); if (s.done[k] < SEA.stepDays(b, k)) continue;
    const his = L.some(u => u.job.by === 'us'); s.done[k] = 0; b[k] = (b[k] || 0) + 1; bump('built'); s.k = SEA.nextKind(b, beeJob(b)); beesFree(b); const next = s.k && beesAt(b).length ? ` Next: ${SEA.stepName(b, s.k)}, about ${daysW(beeLeft(b, s.k, beesAt(b).length))}.` : '';
    const made = SEA.stepName(b, k, b[k] - 1), in6 = k === 'ramp' ? flyIn(b, 'patrol', 6) : null, done = `${b.short}: the ${made} ${/s$/.test(made) && k !== 'port' ? 'are' : 'is'} finished.${k !== 'ramp' ? '' : in6 ? ` ${upper(String(in6.n))} ${AIRNAME.patrol} have come in from ${in6.from}.` : ' No planes can be spared for it yet.'}`; news.push({ t: T, text: done.slice(0, -1), minor: true }); hooks.log('built', { base: b.id, k, to: b[k] });
    report('staff', `${done}${next}`, null, false, true, { quiet: !his, short: done }); // his own building is a card, the staff's is in the radio only
  }
  if (Math.floor(T / 60) % 24 === 10) for (const u of bees.units) if (!u.job) { const j = staffJob(u, SEA.SB.soon) || siteJob(u); if (j) sendBees(u, j.b, j.job); } // whoever he has nothing for: the staff's plan
}
function beesFree(b) { for (const u of beesAt(b)) if (!SEA.openAt(b, u.job).length) delete u.job; } // done with what was ordered: free for the next thing
/** a base has fallen: its work is lost, and the crews there are free again */
function beesLost(b) { for (const u of bees.units) if (u.at === b.id) { delete u.job; u.at = HOME.id; } delete bees.sites[b.id]; if (b.plots) { b.jobs = []; b.part = {}; b.radar = false; b.built.radar = 0; b.built.flak = 0; } }
/* ---- sites (sim/seabees.js): a base he builds piece by piece. b.jobs: [{ p: the site, d: days done, by: 'us' or 'staff', u: the crew at it }];
   b.built: how many steps of each site are done; b.part: work begun and left, in days. His orders take a free crew, or one of the staff's; with all of them at work for him no more can be ordered ---- */
const plotAt = (b, id) => b.plots?.find(p => p.id === id) || b.plots?.find(p => p.k === id), unitOf = j => bees.units.find(u => u.id === j.u), stepOf = (b, j) => SEA.BUILD[SEA.nextStep(b, plotAt(b, j.p))];
function setPlot(b, p, by) { const j = { p: p.id, d: b.part?.[p.id] || 0, by }; if (b.part) delete b.part[p.id]; b.jobs.push(j); return j; }
/** the work on a site stops: the days put into it are kept */
function letGo(b, p) { const i = b.jobs.findIndex(j => j.p === p); if (i < 0) return; const [j] = b.jobs.splice(i, 1); if (j.d > .5) (b.part ||= {})[p] = j.d; }
/** after a save is read: what an older one says of its plots is put on the sites there are now */
function loadPlots() { for (const b of BASES) if (b.plots) { const L = SEA.oldPlots(b); SEA.fitPlots(b); if (b.radar) b.built.radar = 1; b.radar = SEA.got(b, 'radar'); for (const u of bees.units) if (u.job?.p && u.job.at === b.id) { const j = b.jobs.find(j => j.u === u.id); if (j) u.job.p = j.p; else delete u.job; } for (const id of L) delete bees.units.find(u => u.id === id)?.job; for (const j of b.jobs) if (j.u && !unitOf(j)) delete j.u; for (const j of b.jobs.filter(j => !j.u && j.by === 'staff')) letGo(b, j.p); } for (const b of BASES) campTick(b); }
const his = u => u.job?.by === 'us';
/** a crew for a piece of work of his: one with nothing to do, else one of the staff's, best the one that is at it already */
function freeBees(b) { const rank = u => (u.job ? 2 : 0) + (u.at === b.id ? 0 : 1); return bees.units.filter(u => !his(u)).sort((x, y) => rank(x) - rank(y))[0]; }
const allBusy = () => `all ${SEA.CREWS === 3 ? 'three' : SEA.CREWS} Seabee crews are busy with what you have ordered`;
function plotTick() { for (const b of BASES) { if (b.plots) SEA.fitPlots(b); campTick(b); } const L = BASES.filter(b => b.plots && friendly(b) && !b.fight);
  for (const b of L) for (const j of b.jobs.filter(j => j.by === 'us' && !unitOf(j)).sort((x, y) => x.t - y.t)) { const u = freeBees(b); if (!u) break; j.u = u.id; sendBees(u, b, { by: 'us', p: j.p, at: b.id }); }
  for (const b of L) { const s = beeSite(b); if ((b.hitT ?? -1e9) > s.hit) { s.hit = b.hitT; for (const j of b.jobs) j.d = Math.max(j.d / 2, j.d - SEA.SB.back * (b.dmg || 0)); } // a raid undoes some days of work, never more than half
    for (const j of b.jobs.slice()) { const u = unitOf(j); if (u?.at !== b.id) continue; j.d += SEA.pace(b, 1) / 24 * ((b.sup ?? 1) < SU.SP.short ? 0.5 : 1); if (j.d >= stepOf(b, j).days) raised(b, j, u); } } }
/** since when each 1,500 men of a garrison have been there, for the view: their tents become huts (view/town.js). A place of ours has had its men since before the war; the first hour of a game finds them there */
function campTick(b) { const n = friendly(b) ? Math.round(b.garrison || 0) : 0, L = b.camps ||= Array(n).fill(b.owner === 'us' ? -200 * 1440 : 0); while (L.length < n) L.push(T); L.length = n; }
/** a step is done: what it is good for begins. Planes for it come from bases behind the front */
function raised(b, j, u) { const p = plotAt(b, j.p), k = SEA.nextStep(b, p), B = SEA.BUILD[k]; b.jobs.splice(b.jobs.indexOf(j), 1); b.built[p.id] = (b.built[p.id] || 0) + 1; delete u.job; bump('built'); if (SEA.KINDS.includes(p.k)) b[p.k] = (b[p.k] || 0) + 1; const aa = b.aa || 0; SEA.fitPlots(b); if (k === 'radar') b.radar = true; if (b.aa > aa) { forces.owe = (forces.owe || 0) + b.aa - aa; bump('gunsPlaced', b.aa - aa); } // the batteries he builds are the next ones of those that were to come
  let got = ''; const G = { ramp: ['patrol', 6], runway: ['fighter', 18], shelters: ['fighter', 18], bomber: ['bomber', 9] }[k]; if (G) { const r = flyIn(b, ...G); got = r ? ` ${upper(String(r.n))} ${AIRNAME[G[0]]} have come in from ${r.from}.` : ' No planes can be spared for it yet.'; }
  news.push({ t: T, text: `${b.short}: ${B.done}`, minor: true }); hooks.log('built', { base: b.id, k, p: p.id, by: j.by }); report('staff', `${b.short}: ${B.done}.${got}`, null, false, true, { quiet: j.by !== 'us', short: `${b.short}: ${B.done}.` }); }
/** planes for a new field come from where most of them stand idle, never out of nothing: he chooses where they go, not how many there are. Half stay */
function flyIn(b, k, n) { const front = x => Math.min(...BASES.filter(q => q.owner === 'jp').map(q => gdist(q, x))), from = BASES.filter(x => x !== b && friendly(x) && !cutOff(x) && (x.air[k] || 0) >= 6 && front(x) > front(b)).sort((x, y) => y.air[k] - x.air[k])[0]; if (!from) return null;
  n = Math.min(n, Math.floor(from.air[k] / 2), k === 'patrol' ? n : Math.max(0, C.parks(b.airfield) - C.landPlanes(b.air))); if (n < 1) return null; for (const [x, d] of [[from, -n], [b, n]]) { x.air0 = x.air0 || { ...x.air }; x.air[k] = (x.air[k] || 0) + d; x.air0[k] = Math.max(0, (x.air0[k] || 0) + d); } return { n, from: from.short }; }
/** his order: the next step of site p (its id, or the kind of site), begun at once; u: the crew of his that is to leave what it is at for it */
export function buildOn(b, p, u = null) { const q = plotAt(b, p); if (!q) return { ok: false, error: `nothing can be built there` }; if (!friendly(b)) return { ok: false, error: `${b.short} is not in our hands` }; if (b.fight) return { ok: false, error: `${b.short} is being fought over` };
  if (!SEA.nextStep(b, q)) return { ok: false, error: `the ${SEA.WHAT[q.k]} at ${b.short} ${q.k === 'fuel' ? 'are' : 'is'} as big as the place allows` }; const o = b.jobs.find(j => j.p === q.id);
  if (o?.by === 'us') return { ok: false, error: `that is being built already` }; if (o) { const w = unitOf(o); o.by = 'us'; o.t = T; if (w) w.job.by = 'us'; return { ok: true, summary: plotSay(b, o) }; } // the staff had begun: it is his now
  u ||= freeBees(b); if (!u) return { ok: false, error: allBusy() }; const j = setPlot(b, q, 'us'); j.t = T; bump('plots'); hooks.log('build', { base: b.id, p: q.id, k: SEA.nextStep(b, q) }); j.u = u.id; sendBees(u, b, { by: 'us', p: q.id, at: b.id }); return { ok: true, summary: plotSay(b, j) }; }
export function cancelPlot(b, p) { const j = b.jobs?.find(j => j.p === p); if (!j) return; const u = unitOf(j); letGo(b, p); if (u) delete u.job; plotTick(); }
/** days until it is done: { left, state: 'on', 'stopped', or 'waits': only in an old save with more ordered than there are crews } */
function plotWhen(b, j) { return { left: Math.max(1, Math.ceil(Math.max(0, stepOf(b, j).days - j.d) / (SEA.pace(b, 1) || 1) - .01)), state: !unitOf(j) ? 'waits' : SEA.pace(b, 1) ? 'on' : 'stopped' }; }
const plotSay = (b, j) => `${stepOf(b, j).name.toLowerCase()} at ${b.short}: ready about ${dateTxt(T + plotWhen(b, j).left * 1440)}`;
/** the pieces of work ordered, for the view: as worksAt(); p: the site, step: what is being built there; n: 0, nobody at it; idle: begun, and nobody is to go on with it: it stays as it was left */
export const plotWorks = b => b && !b.plots ? (w => w?.k === 'ramp' ? [{ p: 'ramp', k: 'ramp', step: 'ramp', part: w.part, n: w.n, on: w.on }] : [])(b.seaplanes && worksAt(b)) : [...Object.keys(b?.jobs && b.part || {}).filter(p => !b.jobs.some(j => j.p === p) && plotAt(b, p) && SEA.nextStep(b, plotAt(b, p))).map(p => { const q = plotAt(b, p), k = SEA.nextStep(b, q); return { p: q.id, k: q.k, step: k, part: cl(b.part[p] / SEA.BUILD[k].days, 0, 1), n: 0, on: false, idle: true }; }), ...(b?.jobs || []).map(j => { const n = +(unitOf(j)?.at === b.id), q = plotAt(b, j.p); return { p: j.p, k: q.k, step: SEA.nextStep(b, q), part: cl(j.d / stepOf(b, j).days, 0, 1), n, on: n && SEA.pace(b, 1) > 0 }; })];
/** the crews: how many there are, and how many are not at work for him, and where the others are */
export const beePool = () => ({ all: bees.units.length, free: bees.units.filter(u => !his(u)).length, at: [...new Set(bees.units.filter(his).map(u => BASE[u.at].short))] });
/** the sites of a base for the view and the card: [{ id, k, n, at, stood: the steps done, built: the name of the last of them, job: { step, name, get, by, left, state, part }, next: { step, name, get, days }, what could be started (a job of the staff's he can make his own) }] */
export const plotsOf = b => !b?.plots || !friendly(b) ? [] : b.plots.map(p => { const j = b.jobs.find(j => j.p === p.id), L = SEA.stood(b, p), k = SEA.nextStep(b, p), B = k && { ...SEA.BUILD[k], get: SEA.BUILD[k].get.replace('{n}', C.parks((b.airfield || 0) + 1)) }; return { ...p, stood: L, built: L.length ? SEA.BUILD[L.at(-1)].name : null, job: j ? { step: k, name: B.name, get: B.get, by: j.by, part: cl(j.d / B.days, 0, 1), ...plotWhen(b, j) } : null,
  next: k && !j ? { step: k, name: B.name, get: B.get, part: cl((b.part?.[p.id] || 0) / B.days, 0, 1), days: Math.max(1, Math.round((B.days - (b.part?.[p.id] || 0)) / (SEA.pace(b, 1) || 1))) } : null }; });
const beeSay = b => { const k = SEA.nextKind(b, beeJob(b), bees.sites[b.id]?.k); return `${SEA.stepName(b, k)} at ${b.short}: ready about ${dateTxt(T + beeLeft(b, k, beesAt(b).length) * 1440)}`; };
const baseNamed = s => { const t = String(s || '').toLowerCase().trim(), key = x => [x.id, x.short.toLowerCase(), ...(PLACES[x.short].alias || [])]; return t ? BASE[t] || BASES.find(x => key(x).includes(t)) || BASES.find(x => key(x).some(a => a.length > 3 && new RegExp(`\\b${a}\\b`).test(t))) || (t.length > 3 && BASES.find(x => x.short.toLowerCase().includes(t))) || null : null; };
/** o: { to: a base, what: 'airfield' | 'port' | 'fuel' | 'ramp', radar and flak at a base with sites; none: whatever it can take, from: the base a crew of his is to leave for it }. His order, begun at once: one step of what he named, or all of it */
export function sendSeabees(o) {
  const b = baseNamed(o.to), only = SEA.WHAT[o.what] && b && (b.plots ? SEA.KINDS : [...SEA.KINDS, 'ramp']).includes(o.what) ? o.what : null;
  if (!b) return { ok: false, error: o.to ? `I do not know a base called ${o.to}` : 'I need to know which base they should build up' };
  if (o.what === 'guns' && b.plots) o = { ...o, what: 'flak' }; if (o.what === 'guns') return sendGuns(b); // the same order, for the heavy guns
  const x = o.from && baseNamed(o.from), took = x && x !== b && bees.units.find(u => his(u) && u.at === x.id), u = took || freeBees(b), left = took ? `. The work at ${x.short} stops for it` : ''; // a crew he moves leaves what it is at
  if (b.plots && friendly(b) && !b.fight) { const k = SEA.WHAT[o.what] ? o.what : SEA.nextKind(b, {}); if (!k) return { ok: false, error: `${b.short} is built up as far as it can be, or all of it is in hand` }; const r = buildOn(b, k, took); return r.ok ? { ...r, summary: r.summary + left } : r; }
  if (!friendly(b)) return { ok: false, error: `${b.short} is not in our hands` }; if (cutOff(b)) return { ok: false, error: `no transport can get through to ${b.short}` }; if (b.fight) return { ok: false, error: `${b.short} is being fought over` };
  if (!SEA.openAt(b, only && { only }).length) return { ok: false, error: only && !SEA.kindsOf(b).includes(only) ? only === 'airfield' ? `there is no room for a runway at ${b.short}` : `${b.short} is no place for seaplanes` : only ? `the ${SEA.WHAT[only]} at ${b.short} ${only === 'fuel' ? 'are' : 'is'} as big as the place allows` : `${b.short} is built up as far as it can be` };
  const at = beesAt(b), job = () => only ? { by: 'us', want: { [only]: (b[only] || 0) + 1 } } : { by: 'us' }; if (!at.length) { if (!u) return { ok: false, error: allBusy() }; sendBees(u, b, job()); } at.forEach((y, i) => { if (i) delete y.job; else y.job = job(); }); // one piece of work a place at a time: those at it turn to this
  const w = beeSite(b); if (only) w.k = only; w.k = SEA.nextKind(b, beeJob(b), w.k); news.push({ t: T, text: `Seabees to build up ${b.short}`, minor: true }); bump('seabeesSent'); return { ok: true, summary: beeSay(b) + left };
}
/** his order taken back at a base without sites: what is done is kept */
export function stopSeabees(b) { for (const u of beesAt(b)) delete u.job; }
/* ---------------- the reserve (sim/forces.js): troops, fighters, bombers and flak for our bases. They arrive through the year; he sends them, or after two days the staff does ----------------
   forces: { have: [{ k, a, n, t: waiting since, not: the base it was taken from }], way: [{ ...the same, to: a base, or null: back to the reserve, eta }], next: the arrival to come (F.ROSTER) } flak in `have` is the staff's own */
let forcesPlan = [];
function newForces() { return { have: [], way: [], next: 0 }; }
/** a save from before there was a reserve: the calendar has placed what was due by then; batteries on their way still arrive */
function lateForces(g) { const w = newForces(); while (w.next < F.ROSTER.length && tOf(F.ROSTER[w.next][0]) <= T) w.next++; for (const s of g?.sent || []) w.way.push({ k: 'flak', n: 1, to: s.to, eta: s.eta, by: s.his ? 'us' : 'staff' }); return w; }
const dueAt = b => forces.way.filter(u => u.to === b.id), forceDepot = b => depotFor(b) || HOME, byShip = u => u.k === 'troops' || u.k === 'flak';
/** when each shipload of troops gets ashore: worked out again whenever one is sent, called back or lands, and every hour, since a new wharf speeds it up */
const berths = b => { if (b) F.queue(b, dueAt(b).filter(u => u.k === 'troops').map(u => (u.sea ??= u.eta, u))); };
/** why nothing can be sent to or taken from a place, or null */
const shut = b => !friendly(b) ? `${b.short} is not in our hands` : cutOff(b) ? `no transport can get through to ${b.short}` : F.theirs(b) ? `${b.short} is not under your command` : b.fight ? `${b.short} is being fought over` : null;
/** the unit of a kind that would go there next, or why none can */
function forcePick(b, k) { const no = shut(b); if (no) return { why: no }; const L = forces.have.filter(u => u.k === k), why = L.map(u => F.refuses(b, u, dueAt(b))), i = why.indexOf(null); if (i >= 0) return { u: L[i] };
  const n = nextForces().find(x => x.k === k); return { why: L.length ? why[0] : F.refuses(b, { k, n: 0 }, dueAt(b)) || `no ${F.WORD[k]} ${k === 'flak' ? 'is' : 'are'} in reserve${n ? `; the next ${k === 'flak' ? 'comes' : 'come'} on ${n.date}` : ''}` }; }
function sendUnit(u, b, by) { const d = F.daysTo(forceDepot(b), b, u.k); forces.have.splice(forces.have.indexOf(u), 1); forces.way.push({ k: u.k, a: u.a, n: u.n, to: b.id, eta: T + d * 1440, by, t0: T }); bump('forcesSent'); hooks.log('force', { base: b.id, k: u.k, by }); berths(b); return Math.ceil((forces.way.at(-1).eta - T) / 1440); }
/** a slip of the finger: what he sent or took back less than a day ago has not left yet, and the opposite order undoes it at once */
function undone(b, k, back) { const i = forces.way.findLastIndex(u => u.k === k && u.t0 != null && T - u.t0 < 1440 && (back ? u.to === b.id && u.by === 'us' : !u.to && u.from === b.id)); if (i < 0) return null; const [u] = forces.way.splice(i, 1); berths(BASE[u.to]);
  if (back) forces.have.push({ k, a: u.a, n: u.n, t: T }); else if (k === 'troops') b.garrison += u.n; else { const a = u.a || 'fighter'; b.air[a] += u.n; b.air0[a] = (b.air0[a] || 0) + F.full(u); } hooks.log('force', { undo: b.id, k }); return { ok: true, why: null, days: 0 }; }
/** his order: the next unit of a kind in the reserve goes to a base. { ok, why, days } */
export function sendForce(baseId, k) { const b = BASE[baseId]; if (k === 'flak') return { ok: false, why: flakWhy(b), days: 0 }; if (!b || !F.HIS.includes(k)) return { ok: false, why: 'there is no such base or force', days: 0 }; const was = friendly(b) && !b.fight && undone(b, k, false); if (was) return was; const { u, why } = forcePick(b, k); return u ? { ok: true, why: null, days: sendUnit(u, b, 'us') } : { ok: false, why, days: 0 }; }
/** what could be taken from a base: the unit, or why not */
function forceBack(b, k) { const no = shut(b), keep = (b === HOME ? F.FP.pearl : F.FP.keep)[k], A = b.air; if (no) return { why: no }; if ((k === 'troops' || k === 'flak') && (b.flow ?? 1) < SU.SP.need) return { why: `no ship can get in to ${b.short}` };
  if (k === 'troops') return b.garrison - 1 >= keep - 1e-9 ? { u: { k, n: 1 } } : { why: `${b.short} needs the men it has` };
  if (k === 'flak') return !b.plots && (b.aa || 0) > 0 ? { u: { k, n: 1 } } : { why: `the flak at ${b.short} is dug in for good` };
  const a = k === 'fighters' ? 'fighter' : (A.dive || 0) >= (A.bomber || 0) ? 'dive' : 'bomber', u = { k, ...(k === 'bombers' ? { a } : {}) }, n = Math.min(F.full(u), (A[a] || 0) - (k === 'fighters' || a === 'bomber' ? keep : 0)); return n >= F.full(u) * F.FP.half ? { u: { ...u, n }, a } : { why: `${b.short} has no ${F.WORD[k]} to spare` }; }
/** would that order be carried out now? For the keys on a base's card: one that would only be refused is not live. back: take one away, else send one */
export const canForce = (baseId, k, back) => { const b = BASE[baseId]; return !!b && (back ? !!forceBack(b, k).u : !shut(b)); };
/** his order: a unit of a kind leaves a base and goes back into the reserve. { ok, why, days } */
export function recallForce(baseId, k) { const b = BASE[baseId]; if (k === 'flak') return { ok: false, why: 'flak stays where it is dug in', days: 0 }; if (!b || !F.HIS.includes(k)) return { ok: false, why: 'there is no such base or force', days: 0 }; const was = undone(b, k, true); if (was) return was; const { u, a, why } = forceBack(b, k); if (!u) return { ok: false, why, days: 0 };
  if (k === 'troops') b.garrison = +(b.garrison - 1).toFixed(2); else if (k === 'flak') b.aa--; else { b.air[a] -= u.n; b.air0 = b.air0 || { ...b.air }; b.air0[a] = Math.max(b.air[a], (b.air0[a] || 0) - F.full(u)); }
  const d = F.daysTo(forceDepot(b), b, k) + F.FP.refit; forces.way.push({ ...u, to: null, from: b.id, eta: T + d * 1440, t0: T }); bump('forcesBack'); hooks.log('force', { from: b.id, k }); return { ok: true, why: null, days: Math.ceil(d) }; }
/** the staff's choice for a unit: where forceValue is highest */
function forceSpot(u) { const foes = BASES.filter(b => b.owner === 'jp'), threats = threatsAshore(), R = rangesFor('us'), wants = b => { const p = forcesPlan.filter(p => p.base === b.id && p.k === u.k && p.t <= T + F.FP.lead * 1440).reduce((a, p) => Math.max(a, p.n), 0), size = u.k === 'troops' ? 1 : F.full(u); return Math.max(0, p - F.hasOf(b, u.k) - dueAt(b).filter(x => x.k === u.k).reduce((a, x) => a + x.n, 0)) / size; };
  return BASES.filter(b => !shut(b) && !F.outside(b) && b.id !== u.not && !(u.k === 'flak' && b.plots) && !F.refuses(b, u, dueAt(b))).map(b => F.forceValue(b, u, { from: forceDepot(b), due: dueAt(b), plan: wants(b), front: Math.min(...foes.map(f => gdist(f, b))), hit: T - (b.hitT ?? -1e9) < 30 * 1440, threat: Math.max(0, ...threats.filter(x => x.base === b.id && !x.ours).map(x => x.conf)),
    bombers: usBook.tracks.reduce((a, tr) => a + (tr.kind === 'base' && gdist(tr.pos, b) < 600 ? tr.est.bombers || 0 : 0), 0), targets: foes.filter(f => gdist(f, b) < (u.a === 'dive' ? R.landD : R.landB)).length })).sort((x, y) => y.score - x.score)[0]; }
/** the one card of an arrival, and what became of it, in the same place */
function forceSay(line) { const m = forces.msg; if (!m) return; m.lines.push(`${dateTxt(T)}: ${line}`); update(m.msg, m.lines.join('\n'), {}); }
function forcesTick() { // every hour
  for (const id of new Set(forces.way.filter(u => u.k === 'troops' && u.to).map(u => u.to))) berths(BASE[id]);
  for (const u of forces.way.slice()) if (T >= u.eta) { const b = BASE[u.to]; // a ship waits outside until the way in is open (sim/supply.js); planes fly to a field that is in use
    if (b && friendly(b) && (byShip(u) ? (b.flow ?? 1) < SU.SP.need : b.dmg >= 2)) { u.eta += 1440; if (u.sea) u.sea = u.eta; continue; } forces.way.splice(forces.way.indexOf(u), 1);
    if (!b || !friendly(b)) { forces.have.push({ k: u.k, a: u.a, n: u.n, t: T, not: u.from }); if (b && u.k !== 'flak') forceSay(`${b.short} is lost. ${F.tell([u])} bound for it came back.`); continue; }
    if (u.k === 'troops') { b.landT = T; berths(b); if (b.fight) goAshore(b, 'us', u.n); else b.garrison = Math.min(F.FP.garrison, (b.garrison || 0) + u.n); } else if (u.k === 'flak') { b.aa = (b.aa || 0) + 1; bump('gunsPlaced'); } else { const a = u.a || 'fighter'; b.air[a] = (b.air[a] || 0) + u.n; }
    news.push({ t: T, text: `${F.tell([u])} at ${b.short}`, minor: true }); hooks.log('forceIn', { base: b.id, k: u.k, n: u.n }); }
  while (forces.next < F.ROSTER.length && T >= tOf(F.ROSTER[forces.next][0])) { const L = F.unitsOf(F.ROSTER[forces.next++][1]).map(u => ({ ...u, t: T })); forces.have.push(...L);
    const his = L.filter(u => u.k !== 'flak'); if (!his.length) continue; const text = `${upper(F.tell(his))} have arrived. They are in reserve for you to send where you want them. What is still there on ${dateTxt(T + F.FP.answer * 1440)} the staff will place.`; forces.msg = { lines: [text], msg: report('staff', text, null, false, true, { short: `In reserve: ${F.tell(his)}.` }) }; }
  if (forces.owe) { const i = forces.have.findIndex(u => u.k === 'flak'); if (i >= 0) { forces.have.splice(i, 1); forces.owe--; } } // a battery he has built was the next one
  const put = []; for (const u of forces.have.slice()) if (T >= u.t + (u.k === 'flak' ? 0 : F.FP.answer * 1440)) { const x = forceSpot(u); if (!x) { u.t = T; continue; } sendUnit(u, x.b, 'staff'); const p = u.k === 'flak' ? { L: [] } : put.find(p => p.b === x.b); p ? p.L.push(u) : put.push({ b: x.b, L: [u] }); hooks.log('forceWhy', { base: x.b.id, k: u.k, parts: Object.fromEntries(Object.entries(x.parts).map(([k, v]) => [k, +v.toFixed(2)])) }); }
  if (put.length) forceSay(`the staff has sent ${andList(put.map(p => `${F.tell(p.L)} to ${p.b.short}`))}.`);
}
/** what is still to come, soonest first, those on their way back included: [{ k, n: units, date, t, num: men, planes or guns, back }] */
function nextForces() { const L = forces.way.filter(u => !u.to).map(u => ({ k: u.k, n: 1, t: u.eta, num: F.count(u), back: true })); for (const [d, x] of F.ROSTER.slice(forces.next)) for (const k of F.HIS) { const U = F.unitsOf(x).filter(u => u.k === k); if (U.length) L.push({ k, n: U.length, t: tOf(d), num: U.reduce((a, u) => a + F.count(u), 0) }); } return L.sort((a, b) => a.t - b.t).map(x => ({ ...x, date: dateTxt(x.t) })); }
/** the reserve: { have: units of each kind, num: the same in men, planes and guns, next: nextForces(), due: the day the staff places what is waiting, or null, dueT } */
export function reserveOf() { const of = f => Object.fromEntries(F.HIS.map(k => [k, forces.have.filter(u => u.k === k).reduce((a, u) => a + f(u), 0)])), t = Math.min(...forces.have.filter(u => u.k !== 'flak').map(u => u.t + F.FP.answer * 1440)); return { have: of(() => 1), num: of(F.count), next: nextForces(), due: isFinite(t) ? dateTxt(t) : null, dueT: isFinite(t) ? t : null }; }
/** what a base has of each force, in men, planes and guns: { troops: { n, way, step }, fighters: { n, way, step, cap }, bombers: { ..., ok: the runway will do for the next that would come }, flak, level: 0 weak, 1 middle, 2 strong, null out of Japan's reach }; troops.fixed: not his to send or take (Oahu).
    Of a Japanese base only a rough idea: { seen: days since we last had word of it, troops, fighters, bombers, flak: a round number each, or null where our book has nothing } */
export function forcesOf(b) {
  const P = F.FP, room = x => C.parks(x), bombs = (n, own) => n >= 6 || bombersNear(own, b, 350, b) >= 10;
  if (b.owner === 'jp') { const tr = usBook.tracks.find(x => x.ref === 'base:' + b.id && !x.forecast), e = tr?.est || {}, near = (n, to) => n == null ? null : Math.round(n / to) * to; // a rough idea from our own book, never what is there
    return { seen: tr ? Math.max(0, Math.floor((T - tr.t) / 1440)) : null, troops: near(e.garrison == null ? null : e.garrison * P.men, 1000), fighters: near(e.fighters, 10), bombers: near(e.bombers == null && e.dive == null ? null : (e.bombers || 0) + (e.dive || 0), 10), flak: near(e.flak, 10) }; }
  const D = dueAt(b), way = k => D.filter(u => u.k === k).reduce((a, u) => a + F.count(u), 0), planes = b.air.bomber + b.air.dive, all = C.landPlanes(b.air) + way('fighters') + way('bombers'), cap = k => Math.max(0, room(b.airfield) - all) + F.hasOf(b, k) + way(k), nb = forces.have.find(u => u.k === 'bombers' && !F.refuses(b, u, D)) || forces.have.find(u => u.k === 'bombers'), fit = b.dmg < 2;
  const front = Math.min(...BASES.filter(x => x.owner === 'jp').map(x => gdist(x, b))), th = threatsAshore().find(x => x.base === b.id && !x.ours);
  return { troops: b === HOME ? { n: P.oahu, way: 0, step: P.men, fixed: true } : { n: Math.round((b.garrison || 0) * P.men), way: way('troops'), step: P.men }, fighters: { n: b.air.fighter || 0, way: way('fighters'), step: P.fighters, cap: cap('fighters') }, bombers: { n: planes, way: way('bombers'), step: nb ? F.full(nb) : P.heavy, cap: cap('bombers'), ok: b.airfield >= (nb?.a === 'dive' ? 1 : P.runway) },
    flak: { n: P.guns * (C.batteries(b) + (b.aa || 0)), way: way('flak'), step: P.guns }, level: front > P.reach && !th && !b.fight ? null : F.levelOf(F.holds({ def: b.garrison || 0, fighters: fit ? coverNear(friendly, b) : 0, field: fit && planes >= 6 || bombersNear(friendly, b, 350, b) >= 10, bombed: !fit, hungry: b.sup < SU.SP.short, cv: th?.cv ?? undefined })) };
}
const flakWhy = b => b?.plots ? `flak at ${b.short} is built by the Seabees there` : `flak is built, not sent${b ? `, and ${b.short} has no place for it; the staff sends it what comes from home` : ''}`;
/** he asks for flak in words: it is built, on a base with plots */
export function sendGuns(b) { return { ok: false, error: shut(b) || flakWhy(b) }; }
/** for a base's card: { n: its flak guns, big: the new ones among them, due: more on the way } */
export const gunsAt = b => { if (!friendly(b)) return {}; const big = 4 * (b.aa || 0); return { n: 4 * C.batteries(b) + big, big, due: dueAt(b).some(u => u.k === 'flak') }; };
/** what is being built at a base, in a short line */
export function seabeesAt(b) {
  if (!friendly(b)) return {}; if (b.plots) { const J = b.jobs.map(j => ({ j, ...plotWhen(b, j) })), on = J.filter(x => x.j.u).sort((x, y) => x.left - y.left)[0]; return { line: on ? on.state === 'stopped' ? 'work stopped' : `${stepOf(b, on.j).name.toLowerCase()}, ${daysW(on.left)}${J.length > 1 ? ` (+${J.length - 1})` : ''}` : '', plots: true }; }
  const n = beesAt(b).length, k = n ? SEA.nextKind(b, beeJob(b), bees.sites[b.id]?.k) : null; return { line: !k ? '' : SEA.pace(b, n) ? `${SEA.stepName(b, k)}, ${daysW(beeLeft(b, k, n))}` : 'work stopped' };
}
/** what is being built at a base now, for the view: { k, part: 0 to 1 of the step, n: crews, on: they are at it, his: he ordered it */
export const worksAt = b => { if (b.plots) return null; const n = beesAt(b).length, s = bees.sites[b.id], k = n && s?.k; return k ? { k, part: cl((s.done[k] || 0) / SEA.stepDays(b, k), 0, 1), n, on: SEA.pace(b, n) > 0, his: beeJob(b).by === 'us', to: (b[k] || 0) + 1 } : null; };
/** for the staff to report */
export const seabeesNow = () => ({ crews: bees.units.length, freeForNewWork: beePool().free, building: BASES.filter(b => friendly(b) && (b.plots ? b.jobs.length : beesAt(b).length)).map(b => `${b.short}: ${seabeesAt(b).line}${(b.plots ? b.jobs.some(j => j.by === 'us') : beeJob(b).by === 'us') ? '' : ' (the staff, gives way to an order of his)'}`) });
/* ---------------- HYPO dates a landing: does the Admiral want to meet it? ---------------- */
const defended = b => priorities.some(P => P.aim === 'defend' && AREAS[P.area] && gdist(b, AREAS[P.area].c) <= AREAS[P.area].r + 300); // the staff sends someone there without asking: it is the Admiral's standing order
/** the best placed commander is asked to be off a beach on a day (a landing HYPO has dated, or our own Marines'). w: { key, label, ours, yes, no, short, text(decks, by) } */
function askMeet(b, t, w) {
  const c = { lat: b.lat, lon: b.lon }, station = openWater(gdest(b, 135, 150));
  if (US.some(u => u.due && gdist(BASE[u.due.target], b) < 350 || !u.inPort && u.carriers.some(k => k.dmg < 1) && u.order.obj && u.order.posture !== 'return' && gdist(u.order.obj, b) < 350)) return false; // someone has that water already
  const forecasts = usBook.tracks.filter(tr => tr.forecast && !/^op-hunt-/.test(tr.key)).map(tr => ({ id: tr.id, kind: tr.kind, forecast: true, pos: tr.pos, t: tr.t, confidence: tr.confidence, label: tr.label, target: tr.target }));
  const can = US.filter(u => u.carriers.some(k => k.dmg < 1) && !openProposal(u) && !u.raid && !u.due && !u.todo && T + gdist(u, station) * 1.15 / Math.max(15, u.cruise) * 60 < t - 360 && u.fuel - gdist(u, station) * 0.00011 * 1.15 > 0.35);
  let best = null; for (const u of can) { // the commanders' own weighing of a mission (planMissions), with this landing as the area to defend
    const r = planMissions([{ actor: actorOf(u), view: { pos: { lat: u.lat, lon: u.lon }, hour: 12, own: ownOf(u), home: { pos: { lat: u.lat, lon: u.lon }, name: '' } } }], [{ area: b.short, aim: 'defend' }], { t: T, areas: { [b.short]: { c, r: 300, station, stationName: b.short } }, bases: [], tracks: intel.view(usBook, HOME, T, 6000).filter(x => !x.forecast && x.kind !== 'base'), forecasts, covered: {} }, { rnd, salt })[0];
    const v = (r.trace.options.find(x => x.kind === 'mission')?.score ?? -9) - gdist(u, b) / 1500; if (!best || v > best.v) best = { u, v }; }
  if (!best) return false; const u = best.u, hrs = gdist(u, station) * 1.15 / Math.max(15, u.cruise);
  postProposal({ u, key: w.key, done: false, deadline: null, lapse: t - Math.max(12, hrs) * 60, t: T, o: { kind: 'mission', label: w.label, target: b.id, do: { mission: { kind: 'defend', target: b.id, area: null, due: t, ours: w.ours } } }, yes: w.yes, no: w.no, short: w.short,
    text: w.text(andList(u.carriers.filter(k => k.dmg < 1).map(k => k.n)), dateTxt(Math.max(T + hrs * 60, t - EARLY * 60))) }, false); return true;
}
function offerIntercept(o, due) { // due: the landings HYPO has read, soonest first; asked a landing, where the place is worth holding and no standing order covers it
  const seen = hypoSeen[o.id], L = due.find(x => x.t > T + 1440 && nearHome(x.b) && (x.b.owner !== 'jp') && !seen.askedFor?.[x.b.id] && !defended(x.b) && worthOf(x.b) >= DW.plan.worth); if (!L) return; const b = L.b;
  if (!askMeet(b, L.t, { key: 'meet:' + o.id + ':' + b.id, label: `meet the landing at ${b.short}`, yes: 'Go after it', no: 'Leave it', short: `Landing at ${b.short} expected ${L.d}. Go after it?`, text: (decks, by) => `HYPO expects a landing at ${b.short} on ${L.d}. ${decks} can be on station by ${by}. Shall we go after it?` })) return;
  (seen.askedFor = seen.askedFor || {})[b.id] = T; bump('meetOffers'); return true;
}
/** our own landing, where no standing order sends anyone: who covers the Marines? Asked once, as soon as a force can be there in time */
function offerCover() {
  if (Math.floor(T / 60) % 6) return;
  for (const L of marines.sea) { const b = BASE[L.base]; if (L.asked || L.t < T + 1440 || defended(b)) continue; const d = dateTxt(L.t);
    if (askMeet(b, L.t, { key: 'cover:' + b.id + ':' + Math.round(L.t), ours: true, label: `cover the Marines landing at ${b.short}`, yes: 'Cover them', no: 'Leave it', short: `Marines land at ${b.short} ${d}. Cover them?`, text: (decks, by) => `${L.name} ${/s$/.test(L.name) ? 'land' : 'lands'} at ${b.short} on ${d}. ${decks} can be off the beach by ${by}. Shall we cover the landing?` })) L.asked = true; }
}
/** what is happening ashore that the Admiral knows of, for the map: fights, and landings with a date (our own, and those HYPO has read) */
export const ashore = () => threatsAshore().map(x => { const b = BASE[x.base], f = b.fight; if (!f) return { base: x.base, by: x.ours ? 'us' : 'jp', t: x.t, conf: x.conf };
  const us = f.by === 'us', sky = (f.sky || 1) > 1.1 ? f.by : (f.sky || 1) < 0.9 ? (us ? 'jp' : 'us') : null;
  return { base: x.base, by: f.by, fight: true, t0: f.t0, days: f.n / 4, us: us ? f.att : f.def, jp: us ? f.def : f.att, us0: us ? f.att0 : f.def0, jp0: us ? f.def0 : f.att0, sky, stands: ground.stands(f, us ? 'us' : 'def') }; });
/* ---------------- December 31: how the year went, against the real one ---------------- */
function yearEnd() {
  verdict = true; const sunk = list => list.flatMap(x => x.carriers || []).filter(k => k.dmg >= 2).length, us = sunk(US), jp = sunk(JP), held = b => friendly(BASE[b]);
  const KEY = [['midway', 1], ['port_moresby', 1], ['guadalcanal', 1], ['noumea', 1], ['suva', 1], ['samoa', 1], ['rabaul', 0], ['lae', 0], ['kiska', 0], ['tarawa', 0]], gained = KEY.filter(([b, h]) => !h && held(b)), gone = KEY.filter(([b, h]) => h && !held(b)); // h: in our hands at the end of the real year
  const score = (jp - us - 2) + 1.5 * gained.length - 2 * gone.length, word = score >= 4 ? 'Far better than the year as it really went' : score >= 1.5 ? 'Better than the year as it really went' : score > -1.5 ? 'About as well as the year really went' : score > -5 ? 'Worse than the year as it really went' : 'A far harder year than the real one';
  const names = l => andList(l.map(([b]) => BASE[b].short)), text = `The year is over, Admiral. ${word}. Carriers lost: Japan ${jp}, ours ${us}; in the real 1942 it was 6 and 4. ${gone.length ? `We lost ${names(gone)}, which the real Pacific Fleet held.` : 'We hold everything the real Pacific Fleet held.'}${gained.length ? ` We also hold ${names(gained)}, which it did not.` : ''}`;
  hooks.log('verdict', { us, jp, gained: gained.map(x => x[0]), gone: gone.map(x => x[0]), score }); news.push({ t: T, text: word });
  const m = report('staff', text, [{ label: 'Carry on into 1943', act: () => update(m, `${text}\n${hmNow()} Aye, Admiral. The war goes on.`, {}) }], true, false, { short: `The year is over. ${word}.` });
}
// news from outside the Admiral's own war (the Philippines, the Dutch East Indies, daily raids on Allied outposts): one line a week, in the radio only
const nearHome = b => b.owner === 'us' && !(b.lon > 110 && b.lon < 130) || PLANNED_BASES.has(b.id) || landings.some(l => l.base === b.id);
let elsewhere = { falls: [], raids: {} };
function weekElsewhere() {
  const { falls, raids } = elsewhere, hit = Object.entries(raids).filter(([id]) => BASE[id].owner !== 'jp').sort((a, b) => b[1] - a[1]).slice(0, 4).map(([id]) => BASE[id].short); elsewhere = { falls: [], raids: {} };
  const L = [falls.length ? `${andList(falls)} ${falls.length > 1 ? 'have' : 'has'} fallen.` : '', hit.length ? `Bombed: ${hit.join(', ')}.` : ''].filter(Boolean); if (L.length) report('staff', `The week elsewhere. ${L.join(' ')}`, null, false, true, { quiet: true });
}
function captureBase(b, told) { // told: the fight's own report has said so
  const was = b.owner; b.owner = 'jp'; b.heldT = T; b.sup = 1; b.supSaid = 0; for (const k in b.air) b.air[k] = 0; b.air0 = { patrol: 0, fighter: 0, bomber: 0, dive: 0 }; b.pool.length = 0; setPlaceSide(b); hooks.onBaseOwnerChanged(b); beesLost(b); b.aa = 0;
  const t = `Japanese forces have taken ${b.short}`; news.push({ t: T, text: t }); if (told) return; if (!nearHome(b)) elsewhere.falls.push(b.short); else if (was !== 'neutral' || b.airfield >= 2) report('staff', t + '.', null, false);
}

/* ---------------- the Japanese planner (sim/jplanner.js): operations, itineraries, landings ---------------- */
// the garrison Japan expects at a place: an estimate, off by up to four tenths, steady for a campaign (the planner corrects it once a landing has been beaten there)
const jpExpect = b => { let h = salt >>> 0; for (const c of b.id) h = (h * 31 + c.charCodeAt(0)) >>> 0; return (b.garrison || 0) * (0.6 + 0.5 * ((h >>> 7) % 1000) / 1000); };
function plannerWorld() {
  const seen = b => { const e = jpBook.tracks.find(x => x.ref === 'base:' + b.id)?.est; return e?.port != null ? { airfield: e.airfield, port: e.port, works: e.works, fighters: e.fighters, bombers: (e.bombers || 0) + (e.dive || 0) } : undefined; }; // what their naval intelligence makes of the place
  return { t: T, groups: JP.filter(g => !g.invKey).map(g => ({ id: g.id, lat: g.lat, lon: g.lon, atSea: !!g.atSea || (g.speed || 0) > 1, state: g.state, away: !!g.away,
      carriers: (g.carriers || []).map(k => ({ n: k.n, type: k.type, dmg: k.dmg, ac: k.ac, ac0: k.f0 + k.d0 + k.t0 })) })),
    bases: Object.fromEntries(BASES.map(b => [b.id, { owner: b.owner, fight: !!b.fight, expect: jpExpect(b), seen: friendly(b) ? seen(b) : undefined }])), intel: { sightings: intel.sightingsFor(jpBook, T) } };
}
function planTick() {
  const out = planner.tick(plannerWorld());
  for (const [gid, legs] of Object.entries(out.itineraries)) { const g = JP.find(x => x.id === gid); if (g) { g.itin = legs.map(legOf); g.leg = 0; } }
  landings = out.landings; operations = out.operations;
  for (const l of out.log) hooks.log('planner', { op: l.op, what: l.what, text: l.text });
  hypoFromPlanner(); scheduleInvasions();
  for (const p of out.probes || []) runProbe(p);
  if (out.strategy) hypoStrategy(out.strategy);
}
/* ---------------- what Japan is trying to do, as HYPO comes to read it ---------------- */
const AIM_READ = {
  south: 'the enemy\'s main effort is still the southern advance: New Britain, New Guinea and the Solomons',
  line: 'the enemy is turning against the line to Australia: Samoa, Fiji and New Caledonia',
  decisive: 'the enemy is preparing something in the central Pacific, meant to draw out our carriers',
  perimeter: 'the enemy is looking to its defences: more planes and patrols for the bases it holds',
};
const AIM_SHORT = { south: 'pressing the southern advance', line: 'working against the line to Australia', decisive: 'reaching for our carriers in the central Pacific', perimeter: 'shoring up its perimeter' };
function hypoStrategy(st) {
  if (st.top && st.top !== strat.seen && (!strat.pending || strat.pending.top !== st.top)) strat.pending = { top: st.top, due: T + 1440 * (2 + rnd() * 4) };
  const p = strat.pending; if (!p || T < p.due) return;
  if (rnd() < 0.75) { strat.seen = p.top; strat.aimT = T; strat.pending = null; report('hypo', `Traffic analysis: ${AIM_READ[p.top]}. This is a reading of the pattern, not of any one operation.`, null, false, true); }
  else p.due = T + 1440 * 3; // not readable yet: look again in a few days
}
// a probe: a small action the Japanese staff chose for one of its aims (sim/jplanner.js PROBES); carried out here
function runProbe(p) {
  const b = BASE[p.target]; if (!b) return;
  const fits = strat.seen === p.aim ? ` It fits HYPO's reading that the enemy is ${AIM_SHORT[p.aim]}.` : '';
  if (p.act === 'reinforce') { // our side's view: traffic or a scout may show it
    const add = b.airfield ? { fighter: 9, bomber: b.airfield >= 2 ? 9 : 0, patrol: 3 } : { patrol: 3 }; // no runway: only what lands on the water
    b.air0 = b.air0 || { ...b.air }; for (const k in add) { b.air[k] = (b.air[k] || 0) + add[k]; b.air0[k] = Math.max(b.air0[k] || 0, b.air[k]); }
    b.alertT = T; b.reinforcedT = T; news.push({ t: T, text: `Japanese air reinforcements reach ${b.short}`, minor: true });
    if (rnd() < 0.6) report('hypo', `Traffic shows ${andList([add.fighter && 'fighters', add.bomber && 'bombers', b.airfield ? 'patrol planes' : 'flying boats'].filter(Boolean))} being sent to ${b.short}. The enemy is answering our raids there.`, null, false, true);
    return;
  }
  if (!(b.owner === 'us' || b.owner === 'allied')) return;
  if (p.act === 'airraid') {
    // the staff orders the raid; the air group flies it when it judges it can (decideBase: daylight, crews rested, the odds)
    const f = BASE[p.from]; if (!f || f.owner !== 'jp' || f.dmg >= 2 || (f.air.bomber || 0) < 6) return;
    f.raidOrder = { target: b.id, until: T + 2 * 1440, why: p.why || null };
    decideBase(f, 'orders');
    return;
  }
  // a submarine's shelling or a flying boats' night raid: a ship of ours close by spoils it; fighters on the field may
  const guard = US.find(u => !u.inPort && gdist(u, b) < 150);
  if (p.act === 'shell' && guard) { say(guard, `A Japanese submarine surfaced off ${b.short} last night. Our destroyers drove her under before she could fire.`, true); news.push({ t: T, text: `A submarine was driven off ${b.short}`, minor: true }); return; }
  if (p.act === 'flyingboat' && ((b.air.fighter || 0) >= 4 || guard) && rnd() < 0.5) { report('staff', `Two Japanese flying boats tried for ${b.short} before dawn. ${guard ? `${guard.short}'s` : 'Our'} fighters drove them off and claim one.${fits}`, null, false, true); return; }
  const before = b.dmg || 0; b.dmg = Math.min(2, before + (p.act === 'shell' ? 1 : rnd() < 0.5 ? 1 : 0)); b.dmgT = b.hitT = T;
  let lostP = 0; for (const k of ['patrol', 'fighter', 'bomber']) { const x = Math.min(b.air[k] || 0, Math.floor(rnd() * 2)); b.air[k] -= x; lostP += x; }
  for (const u of US.filter(x => x.inPort === b.id)) sightedByJapan(u, 'flying boat', 30, 0.7); // they have looked into the harbor
  const what = p.act === 'shell' ? `was shelled by a Japanese submarine last night` : `was bombed by two or three Japanese flying boats before dawn`;
  const dmgTxt = b.dmg > before ? (b.dmg >= 2 ? 'The airfield is out of action for some days.' : 'Some damage to the field.') : 'Little damage.';
  const cover = US.some(u => gdist(u, b) < 400) ? '' : ` No ship of ours is within 400 miles of ${b.short}.`;
  // the staff's reading of it, from what we can know: HYPO's picture of their next operation, else the kind of attack it was
  const ahead = p.ahead && operations.find(o => (o.revealed.code || o.code).split(' / ')[0] === p.ahead || o.code === p.ahead);
  const hs = ahead && hypoSeen[ahead.id], aimed = hs?.objective ? (ahead.revealed.objective || []).map(id => BASE[id]).filter(Boolean) : [];
  const near = aimed.filter(x => gdist(x, b) < 1500).map(x => x.short);
  const guess = near.length ? ` Our reading: scouting ahead of ${OPNAME(ahead)}, which HYPO places against ${near.join(' and ')}.`
    : fits ? '' : p.recon ? ` Our reading: a reconnaissance; they wanted a look at ${b.short}${US.some(u => u.inPort === b.id) ? ' and what lies there' : ''}.`
    : ` Our reading: harassment, to keep our outposts on edge. Nothing yet ties it to an operation.`;
  report('staff', `${b.short} ${what}. ${dmgTxt}${lostP ? ` ${lostP === 1 ? 'One plane' : `${lostP} planes`} lost on the ground.` : ''}${cover}${fits}${guess}`, null, false, true);
  news.push({ t: T, text: `${b.short} ${p.act === 'shell' ? 'shelled by a submarine' : 'raided by flying boats'}` });
}
// HYPO reads the planner's traffic a stage at a time: code, objective, dates, forces
const OPNAME = o => (o.revealed.code || o.code).split(' / ')[0];
function hypoFromPlanner() {
  for (const o of operations) {
    if (/^hunt-/.test(o.id)) { hypoHunt(o); continue; } if (/^cover-/.test(o.id)) continue; // (a few cruisers sent at once leave no traffic to read in time)
    const seen = hypoSeen[o.id] || (hypoSeen[o.id] = {}), r = o.revealed, code = r.code;
    if (o.state === 'postponed') { if (seen.code && !seen.postponed) { seen.postponed = T; hypoSay(o.id, `Traffic suggests ${OPNAME(o)} has been put off.`, false); } continue; }
    delete seen.postponed;
    const places = (r.objective || []).map(id => BASE[id]?.short).filter(Boolean);
    const say = { code: () => `We are reading traffic about a new operation, ${[...new Set(code.split(' / '))].join(' / ')}. The objective is not clear yet. This is an estimate, not a sighting.`,
      objective: () => `${OPNAME(o)} appears to be aimed at ${andList(places) || 'a target we cannot place yet'}.`,
      dates: () => due.length ? `Traffic now dates ${OPNAME(o)}. Landings: ${[...new Set(due.map(x => x.d))].map(d => `${andList(due.filter(x => x.d === d).map(x => x.n))}, ${d}`).join('; ')}.` : `Traffic now dates ${OPNAME(o)}: the main effort around ${dateTxt(tOf(r.dates.main))}.`,
      forces: () => { const cv = (r.forces || []).flatMap(f => f.carriers), n = r.forces.length; return n ? `Forces for ${OPNAME(o)}: ${cv.length ? `carriers ${andList(cv)}` : 'no carriers identified'}, ${n} group${n === 1 ? '' : 's'} in all.` : `${OPNAME(o)} looks like a landing force on its own, with no fleet assigned.`; } };
    const due = (r.dates?.landings || []).map((d, i) => ({ d: dateTxt(tOf(d)), n: BASE[r.objective?.[i]]?.short, t: tOf(d) + 360, b: BASE[r.objective?.[i]] })).filter(x => x.n && x.t > T - 1440).sort((a, b) => a.t - b.t);
    const brief = { code: `A new Japanese operation in the traffic: ${OPNAME(o)}.`, objective: places.length ? `${OPNAME(o)} is aimed at ${places.length > 3 ? `${places.slice(0, 2).join(', ')} and ${places.length - 2} more` : andList(places)}.` : null, dates: due.length ? `Landing at ${due[0].n} expected ${due[0].d}.` : r.dates ? `${OPNAME(o)} expected around ${dateTxt(tOf(r.dates.main))}.` : null };
    const asks = r.dates && due.length && !proposals.some(p => !p.done && /^meet:/.test(p.key)) && offerIntercept(o, due); // the question's own card gives the date
    for (const k of ['code', 'objective', 'dates', 'forces']) if (r[k] && !seen[k]) { seen[k] = T; hypoSay(o.id, say[k](), k !== 'code', brief[k], asks && k === 'dates'); }
    if (r.dates) placeForecast(o);
  }
  // an operation HYPO was reading that has dropped out of the traffic
  for (const [id, seen] of Object.entries(hypoSeen)) if (seen.code && !seen.quiet && !seen.postponed && !operations.some(o => o.id === id)) { seen.quiet = T; hypoSay(id, `Traffic about ${id.toUpperCase().replace(/_.*/, '')} has gone quiet. It may be finished, or dropped.`, false); }
}
// HYPO keeps one running message per operation: each new reading is added to it
function hypoSay(id, text, urgent, short, quiet) {
  const h = hypoMsg[id];
  if (h && h.msg) { h.lines.push(`${dateTxt(T)}: ${text}`); update(h.msg, h.lines.join('\n'), { urgent, move: true, short, quiet }); return; }
  hypoMsg[id] = { lines: [`${dateTxt(T)}: ${text}`] }; hypoMsg[id].msg = report('hypo', hypoMsg[id].lines[0], null, urgent, false, { short, quiet });
}
// a forecast contact where HYPO expects the carriers: the striking group's leg, or else the first landing
// carriers sent after a raid of ours: sailing orders in a hurry are often read, a day or two after they have gone; now and then not at all, and the day is off by up to a day and a half
function hypoHunt(o) {
  const seen = hypoSeen[o.id] || (hypoSeen[o.id] = {}), b = BASE[o.id.split('-')[1]]; if (o.state !== 'active' && o.state !== 'planned' || !b) return;
  if (seen.due == null) { if (!JP.some(g => o.groups[g.id] && g.carriers?.length && (g.atSea || g.speed > 1))) return; const r = makeRng((salt * 31 + [...o.id].reduce((a, c) => a * 33 + c.charCodeAt(0) | 0, 7)) >>> 0); /* chances of its own, so that listening in changes nothing else */ seen.due = T + (0.7 + 1.3 * r()) * 1440; seen.miss = r() < HEARD.miss; seen.off = (r() - 0.5) * 2 * HEARD.off * 1440; }
  const gs = JP.filter(g => o.groups[g.id] && !g.away), n = gs.flatMap(g => g.carriers || []).filter(k => k.dmg < 1).length, arr = gs.flatMap(g => g.itin || []).filter(L => L.op === o.id && /striking/.test(L.role || '')).map(L => L.arrT); if (seen.miss || !n || T < seen.due || !seen.told && !arr.some(t => t > T - 1440)) return;
  if (!seen.told) { seen.told = T; seen.t = Math.max(T + 720, Math.min(...arr) + seen.off); const near = T + 2160 > seen.t ? 'within a day or so' : `around ${dateTxt(seen.t)}`; hypoSay(o.id, `${upper(n === 1 ? 'one carrier' : `${NUMS[n] || n} carriers`)} may be heading for ${b.short}, ${near}. They would be coming after the ships that raided it. This is an estimate from their radio traffic, not a sighting.`, true, `${upper(n === 1 ? 'one carrier' : `${NUMS[n] || n} carriers`)} may be heading for ${b.short}, ${near}.`); }
  if (T < seen.t + 1440) placeForecast(o, { at: b, t: seen.t, n });
}
const HEARD = { miss: 0.25, off: 1.5 };
function placeForecast(o, hunt) {
  if (hunt) return putForecast(o.id, { at: hunt.at, t: hunt.t, gref: true, err: 200, n: hunt.n, label: `Carriers expected near ${hunt.at.short} around ${dateTxt(hunt.t)}`, conf: 0.45 });
  let at = null, t = null, gref = null;
  for (const g of JP) for (const L of g.itin || []) if (L.op === o.id && /striking/.test(L.role || '') && L.arrT > T && (t == null || L.arrT < t)) { at = L.pos; t = L.arrT; gref = g.id; }
  if (!at) { const l = (o.landings || []).find(x => x.t > T); if (!l) return; at = BASE[l.base]; t = l.t; }
  if (!at || t < T) return;
  const ncv = (o.revealed.forces || []).reduce((a, f) => a + f.carriers.length, 0);
  putForecast(o.id, { at, t, gref, err: 150, n: ncv, label: `${OPNAME(o)}: ${gref ? 'carriers' : 'a landing'} expected around ${dateTxt(t)}`, conf: 0.25 + 0.35 * (o.confidence || 0), target: (o.revealed.objective || [])[0] });
}
function putForecast(id, { at, t, gref, err, n, label, conf, target }) {
  const ft = intel.forecast(usBook, { key: 'op-' + id, lat: at.lat, lon: at.lon, err, t, until: t + 720, est: n ? { carriers: n } : {}, label, confidence: conf, target: target || null });
  let c = contacts.find(x => x.id === ft.id);
  if (!c) { c = { id: ft.id, ref: 'forecast-' + id, src: 'HYPO', forecast: true }; contacts.push(c); hooks.onContact(c); }
  Object.assign(c, { gref: gref === true ? null : gref, lat: at.lat, lon: at.lon, err, t, until: t + 720, label: `${gref ? 'Carriers' : 'Landing'} expected ${dateTxt(t)}` });
}
function removeJP(g) {
  JP.splice(JP.indexOf(g), 1); hooks.onUnitRemoved(g);
  for (const c of contacts.filter(c => c.ref === g.id)) { hooks.onContactRemoved(c); contacts.splice(contacts.indexOf(c), 1); }
}

/* ---------------- Nimitz's theater priorities and ship assignments ---------------- */
const theArea = a => /^(Hawaii)/.test(a) ? a : 'the ' + a;
const AREAS = {
  'Hawaii and Midway': { c: { lat: 25.5, lon: -169 }, r: 600, station: { lat: 29.5, lon: -175 } },
  'Line to Australia': { c: { lat: -17, lon: 178 }, r: 700, station: { lat: -16, lon: 177 } },
  'Coral Sea': { c: { lat: -13, lon: 154 }, r: 450, station: { lat: -15, lon: 158 } },
  'Solomons': { c: { lat: -8, lon: 159 }, r: 400, station: { lat: -12, lon: 163 } },
  'Central Pacific': { c: { lat: 8, lon: 170 }, r: 700, station: { lat: 14, lon: -177 } },
  'Aleutians': { c: { lat: 52, lon: -175 }, r: 600, station: { lat: 50, lon: -170 } },
};
function checkTransit() {
  for (const tr of transit.slice()) { if (T < tr.t) continue; transit.splice(transit.indexOf(tr), 1); const u = US.find(x => x.id === tr.to); if (!u) { (BASE[tr.from] || HOME).pool.push(tr.ship); continue; } u.shipsArr.push(tr.ship); refitUnit(u); hooks.onUnitChanged(u); news.push({ t: T, text: `${tr.ship.name} joined ${u.short}` }); }
}
const OLD_BB = /Pennsylvania|New Mexico|Colorado|Tennessee|Nevada|California/;
function refitUnit(u) { u.ships = shipList(u.shipsArr); const slow = u.shipsArr.some(s => s.type === 'BB' && OLD_BB.test(s.class || '')); u.cruise = slow ? 14 : 16; u.fast = slow ? 20 : u.carriers.length ? 27 : 26; }
/* ---------------- the calendar: base changes, reinforcements, intelligence, the Monday brief ---------------- */
const TYPENAME = { BB: 'Battleship', CA: 'Heavy cruiser', CL: 'Light cruiser', DD: 'Destroyer', AO: 'Oiler', CVE: 'Escort carrier', AV: 'Seaplane tender' };
function processTimeline() {
  for (const e of deferred.splice(0)) baseChange(e);
  while (tlIdx < W.timeline.length && W.timeline[tlIdx].t <= T) { const e = W.timeline[tlIdx++]; if (e.kind === 'base') baseChange(e); else reinforce(e.r); }
}
function baseChange(e) {
  const b = BASE[e.base], c = e.c;
  if (PLANNED_BASES.has(b.id) && c.owner === 'jp' && b.owner !== 'jp') { if (T - e.t < 60 * 1440) deferred.push(e); return; } // the planner's landings take these; what Japan makes of the place waits until it has it
  e.was = b.owner; if (b.fight) { deferred.push(e); return; } // not while it is being fought over: afterwards, if it still applies
  if (c.owner !== b.owner) {
    if (b.owner === 'jp') return; // taking a base back from Japan takes an operation
    if (c.owner === 'jp') {
      const near = US.find(u => !u.inPort && u.carriers.some(k => k.dmg < 1) && gdist(u, b) < 300);
      if (near) { e.tries = (e.tries || 0) + 1; if (e.tries <= 21) deferred.push(e); else report('staff', `Reports suggest the Japanese have called off their landing at ${b.short}.`, null, false); return; }
      captureBase(b);
    } else { b.owner = c.owner; b.heldT = T; setPlaceSide(b); hooks.onBaseOwnerChanged(b); news.push({ t: T, text: `${b.short}: ${c.note}` }); }
  }
  const kept = friendly(b) && !F.outside(b) && !cutOff(b) && c.owner === e.was; // its garrison comes from the reserve (forcesTick): this date is only the staff's plan
  const ours = friendly(b), built = ours && SEA.KINDS.some(k => c[k] != null); // what we build, the Seabees build (beesTick): the calendar's dates are the staff's plan
  for (const k of ['airfield', 'port', 'repair', 'fuel', 'garrison']) if (c[k] != null && !(ours && SEA.KINDS.includes(k)) && !(k === 'garrison' && kept)) b[k] = k === 'garrison' && ours && !cutOff(b) ? Math.max(b[k] || 0, c[k]) : c[k];
  if (c.owner === b.owner && ours && !built && !(kept && c.garrison != null) && c.note && !news.some(n => n.text.startsWith(b.short + ':') && n.t === T)) news.push({ t: T, text: `${b.short}: ${c.note.replace(/\s*\(.*?\)/g, '')}` });
}
const shipAfloat = n0 => { const n = n0.replace(/\s*\(.*\)/, ''); return US.some(u => u.shipsArr.some(s => s.name === n && !s.sunk) || u.carriers.some(k => k.n === n && k.dmg < 2)) || BASES.some(b => b.pool.some(s => s.name === n)); };
const AG_DEFAULT = { Hornet: { F: 27, D: 37, T: 15 }, Saratoga: { F: 34, D: 37, T: 16 }, Wasp: { F: 29, D: 30, T: 10 } };
function reinforce(r) {
  if (/\((repaired|refit)\)/.test(r.name)) return;
  const at = BASE[r.arrives];
  if (r.side === 'us') {
    if (r.kind === 'ship') {
      if (shipAfloat(r.name) || (W.gone || []).includes(r.name)) return; // a ship that has been sunk does not come out of the yard
      const b = at || HOME, ship = { name: r.name, type: r.type, class: r.class };
      if (r.type === 'CV' || r.type === 'CVL') { newCarrierTF(ship, b); return; }
      b.pool.push(ship); news.push({ t: T, text: `${r.name} arrived at ${b.short}`, minor: true });
      // no weekly brief any more: say so when ships arrive. A battleship or heavy cruiser is news of its own; smaller ships share one note per port and day
      const KIND = { BB: 'battleship', CA: 'heavy cruiser', CVE: 'escort carrier' };
      const what = (kind, cls, name) => cls && cls !== name ? `${/^[AEIOU]/.test(cls) ? 'an' : 'a'} ${cls}-class ${kind}` : `${/^[aeiou]/.test(kind) ? 'an' : 'a'} ${kind}`;
      if (KIND[r.type]) { report('staff', `${r.name}, ${what(KIND[r.type], r.class, r.name)}, has arrived at ${b.short} and is waiting for orders. Shall we give her to a task force or form a new one?`, null, false, true); return; }
      const am = arrivalMsg[b.id], day = Math.floor(T / 1440);
      if (am && am.day === day && am.msg) { am.names.push(r.name); update(am.msg, `${andList(am.names)} have arrived at ${b.short} and are waiting for orders.`); }
      else arrivalMsg[b.id] = { day, names: [r.name], msg: report('staff', `${r.name} has arrived at ${b.short} and is waiting for orders.`, null, false, true) };
    } else if (r.kind === 'airGroup') {
      const cv = r.name.replace(/ Air Group.*/, '').replace(/\s*\(.*/, ''); const a = r.F ? { F: r.F, D: r.D || 0, T: r.T || 0 } : (AG_DEFAULT[cv] || { F: 27, D: 36, T: 15 });
      const k = US.flatMap(u => u.carriers).find(k => k.n === cv && k.dmg < 2);
      if (!k) { pendingAir[cv] = a; return; }
      if (k.pendAir || k.ac < 20) { k.pendAir = false; Object.assign(k, { f0: a.F, d0: a.D, t0: a.T, f: a.F, d: a.D, t: a.T, ac: a.F + a.D + a.T }); news.push({ t: T, text: `${k.n}'s air group aboard: ${a.F} fighters, ${a.D} dive bombers, ${a.T} torpedo planes` }); }
      else Object.assign(k, { f0: a.F, d0: a.D, t0: a.T });
    } else if (r.kind === 'landAir') {
      if (at && r.type !== 'patrol' && !F.outside(at)) return; // these come from the reserve: the date is the staff's plan (forcesPlan)
      let b = at; if (!b || !friendly(b)) b = nearestBase(at || HOME, x => friendly(x) && x.airfield >= 2) || HOME;
      if (b.air[r.type] != null) b.air[r.type] += r.count || 0;
      if ((r.count || 0) >= 10) news.push({ t: T, text: `${r.count} ${AIRNAME[r.type]} to ${b.short}`, minor: true });
    } else if (r.kind === 'admiral') {
      const id = cmdrId(r.name); if (US.some(u => u.cmdr === id)) return; W.spareAdm = W.spareAdm || []; if (!W.spareAdm.includes(id)) W.spareAdm.push(id);
      news.push({ t: T, text: `${r.name.replace(/\s*\(.*/, '')} reported for duty at ${at ? at.short : 'Pearl Harbor'}` });
    }
  } else {
    if (r.kind === 'ship' && JP_JOIN[r.name]) jpPending.push({ name: r.name, type: r.type, class: r.class, gid: JP_JOIN[r.name], base: r.arrives });
    else if (r.kind === 'airGroup') pendingAir['jp:' + r.name.replace(/ Air Group.*/, '')] = { F: r.F || 21, D: r.D || 18, T: r.T || 9 };
    else if (r.kind === 'landAir') { let b = at; if (!b || b.owner !== 'jp') b = nearestBase(at || BASE.truk, x => x.owner === 'jp' && x.airfield >= 2); if (b && b.air[r.type] != null) { b.air[r.type] += r.count || 0; b.air0 = b.air0 || { patrol: 0, fighter: 0, bomber: 0, dive: 0 }; b.air0[r.type] += r.count || 0; } }
  }
}
function checkJPPending() {
  for (const p of jpPending.slice()) {
    const air = pendingAir['jp:' + p.name] || (p.type === 'CVL' ? { F: 12, D: 0, T: 9 } : { F: 21, D: 18, T: 9 });
    let g = JP.find(x => x.id === p.gid);
    if (!g && PLANNED_GROUPS[p.gid]) { const b = BASE[p.base] || BASE.kure; g = { id: p.gid, name: `${p.name} group`, base: b.id, lat: b.lat, lon: b.lon, shipsArr: [{ name: p.name, type: p.type, class: p.class }, { name: 'Destroyers', type: 'DD', class: 'Kagero', count: 2 }], label: 'Carrier force', desc: '1 carrier and 2 destroyers', ships: 3, vis: 0.7, carriers: [], capShare: 0.6, itin: [], leg: 0, state: 'itin', lastSeen: -1e9 }; JP.push(g); }
    if (!g || g.state === 'retire' || gdist(g, BASE[p.base] || BASE.kure) > 700) continue;
    if (!g.carriers) g.carriers = [];
    g.carriers.push(newCarrier({ name: p.name, type: p.type, class: p.class }, air)); if (!g.shipsArr.some(s => s.name === p.name)) g.shipsArr.unshift({ name: p.name, type: p.type, class: p.class });
    const ds = describeShips(g.shipsArr); g.desc = ds.text; g.ships = ds.total; g.label = 'Carrier force';
    jpPending.splice(jpPending.indexOf(p), 1); planner.events({ type: 'reinforced', group: g.id });
  }
}
const ADM_PREF = ['spruance', 'kinkaid', 'fitch', 'noyes', 'murray', 'scott', 'lee', 'callaghan'];
function freeAdmiral() {
  const busyIds = new Set(US.map(u => u.cmdr)); const avail = new Set([...(W.spareAdm || []), ...W.admirals.filter(a => tOf(a.available || '1942-01-01') <= T).map(a => cmdrId(a.name))]);
  return ADM_PREF.find(id => avail.has(id) && !busyIds.has(id)) || [...avail].find(id => !busyIds.has(id) && id !== 'nimitz');
}
function makeCmdr(id, u) {
  const a = W.admirals.find(x => cmdrId(x.name) === id) || { name: id, rank: 'RADM', traits: [] };
  CMDRS[id] = { name: lastName(a.name), full: `${{ ADM: 'Adm.', VADM: 'Vice Adm.', RADM: 'Rear Adm.' }[a.rank] || 'Rear Adm.'} ${a.name}`, init: u.short.replace(' ', ''), unit: u.id, trait: (a.traits || [])[0] || 'steady', traits: a.traits || [], us: 1, kind: 'fleet', role: `commanding ${u.name}`, persona: a.notes || '' };
  hooks.onCommanderAdded(id);
}
function newCarrierTF(ship, b) {
  while (US.some(u => u.id === 'tf' + nextTF)) nextTF++;
  const num = nextTF++, id = 'tf' + num; const air = pendingAir[ship.name] || null; delete pendingAir[ship.name];
  const k = newCarrier(ship, air); if (!air) k.pendAir = true;
  const esc = b.pool.filter(s => s.type === 'CA' || s.type === 'CL').slice(0, 2).concat(b.pool.filter(s => s.type === 'DD').slice(0, 4));
  for (const s of esc) b.pool.splice(b.pool.indexOf(s), 1);
  const shipsArr = [ship, ...esc]; if (!esc.some(s => s.type === 'DD')) shipsArr.push({ name: 'Escort destroyers', type: 'DD', class: 'Sims', count: 4 });
  const u = { id, name: `Task Force ${num}`, short: `TF ${num}`, cmdr: freeAdmiral() || 'spruance', base: b.id, lat: b.lat, lon: b.lon, shipsArr, ships: shipList(shipsArr), carriers: [k], cruise: 16, fast: 30, fuel: 1, capShare: 0.5, order: { posture: 'return', obj: { lat: b.lat, lon: b.lon }, objName: b.short, r: 150, base: b.id } };
  initUS(u); US.push(u); makeCmdr(u.cmdr, u); hooks.onUnitAdded(u);
  news.push({ t: T, text: `${ship.name} formed ${u.short} at ${b.short}` });
  report('staff', `${ship.name}${ship.class && ship.class !== ship.name ? `, a new ${ship.class}-class ${ship.type === 'CVL' ? 'light carrier' : 'carrier'},` : ', a new carrier,'} has arrived at ${b.short}. She forms ${u.name} under ${CMDRS[u.cmdr].full}.`, null, true, true); // a new carrier is big news for the staff too
  report(u.cmdr, `${ship.name} has reached ${b.short} and forms ${u.name} under my command: ${u.ships}.${k.pendAir ? ' Her air group is not aboard yet.' : ''} Awaiting your orders, Admiral.`, null, true);
}
function newSurfaceTF(ships, b) {
  while (US.some(u => u.id === 'tf' + nextTF)) nextTF++;
  const num = nextTF++, id = 'tf' + num;
  const u = { id, name: `Task Force ${num}`, short: `TF ${num}`, cmdr: freeAdmiral() || 'callaghan', base: b.id, lat: (b.sea || b).lat, lon: (b.sea || b).lon, shipsArr: [...ships], carriers: [], fuel: 1, capShare: 0.5, order: { posture: 'return', obj: { lat: b.lat, lon: b.lon }, objName: b.short, r: 150, base: b.id } };
  refitUnit(u); initUS(u); u.inPort = b.id; u.portSince = T; US.push(u); makeCmdr(u.cmdr, u); hooks.onUnitAdded(u);
  post(u.cmdr, 'them', `${u.short} is formed at ${b.short}: ${u.ships}. Awaiting your orders, Admiral.`);
  return u;
}
// what Nimitz's intelligence believes about the Japanese carriers: fresh sightings in the US book, and the operations HYPO
// is reading from the planner's traffic (never where the carriers actually are)
function hypoEstimates(withSightings = true) {
  const out = [];
  if (withSightings) for (const tr of usBook.tracks.filter(x => x.kind === 'carriers' && !x.forecast && T - x.t < 3 * 1440).sort((a, b) => b.t - a.t)) {
    const n = tr.est?.carriers, what = n > 1 ? `${n} carriers` : n === 1 ? 'a carrier' : 'carriers';
    const at = describePos(tr.fix || tr.pos);
    out.push({ group: what, estimate: `sighted ${at} on ${dateTxt(tr.t)}`, confidence: 'sighting', text: `${cap1(what)} sighted ${at} on ${dateTxt(tr.t)}.` });
  }
  for (const o of operations) {
    const r = o.revealed || {}; if (!r.code || /^(hunt|cover)-/.test(o.id) || o.state === 'done' || o.state === 'cancelled') continue;
    const places = (r.objective || []).map(id => BASE[id]?.short).filter(Boolean), cv = (r.forces || []).flatMap(f => f.carriers);
    const bits = [places.length ? `aimed at ${andList(places)}` : 'objective unknown', r.dates?.main ? `main effort around ${dateTxt(tOf(r.dates.main))}` : null, cv.length ? `carriers ${andList(cv)}` : null].filter(Boolean);
    out.push({ group: OPNAME(o), estimate: bits.join('; '), confidence: r.forces ? 'good' : r.dates ? 'moderate' : 'low', text: `${OPNAME(o)}: ${bits.join('; ')}${o.state === 'open' && o.postponedT ? ' (put off)' : ''}.` });
  }
  if (!out.length) out.push({ group: 'Japanese carriers', estimate: 'no fresh fix and no operation in the traffic', confidence: 'low', text: 'No fresh fix on their carriers, and no operation in the traffic.' });
  return out;
}
// the opening brief: a few lines under each heading; task forces with no carrier left are not listed
function mondayBrief(opening) {
  const w = when(); const L = [];
  L.push(opening ? `Opening brief, ${w.day}.` : `Weekly brief, ${w.day}.`);
  const cv = US.filter(u => u.carriers.some(k => k.dmg < 2)).map(u => `${u.short} (${u.carriers.filter(k => k.dmg < 2).map(k => k.n + (k.dmg ? ', damaged' : '')).join(', ')}; ${u.carriers.filter(k => k.dmg < 2).reduce((a, k) => a + k.ac, 0)} planes) ${u.inPort ? 'at ' + BASE[u.inPort].short : describePos(u)}${u.inPort ? '' : `, fuel ${Math.round(u.fuel * 100)}%`}`);
  L.push('Carriers: ' + (cv.join('; ') || 'none left') + '.');
  L.push('Intelligence: ' + hypoEstimates().slice(0, 4).map(e => e.text).join(' '));
  const wk = news.filter(n => n.t > T - 7 * 1440), main = wk.filter(n => !n.minor), minor = wk.filter(n => n.minor);
  const items = [...new Set([...main.slice(-8), ...minor.slice(-Math.max(0, 6 - main.length))].map(n => n.text))].slice(-6);
  if (items.length) L.push('Past week: ' + items.join('; ') + '.');
  const nx = W.timeline.slice(tlIdx).filter(e => e.t < T + 7 * 1440 && e.kind === 'reinf' && e.r.side === 'us' && !/\((repaired|refit)\)/.test(e.r.name) && (e.r.kind === 'ship' && /^CV/.test(e.r.type) || e.r.kind === 'airGroup'))
    .map(e => `${e.r.name} at ${BASE[e.r.arrives] ? BASE[e.r.arrives].short : 'Pearl Harbor'}, ${dateTxt(e.t)}`);
  if (nx.length) L.push('Arriving this week: ' + nx.join('; ') + '.');
  const pools = BASES.filter(b => friendly(b) && b.pool.length).map(b => `${b.pool.length > 3 ? `${b.pool.length} ships` : b.pool.map(s => s.name).join(', ')} at ${b.short}`); if (pools.length) L.push('Waiting for orders: ' + pools.join('; ') + '.');
  report('staff', L.join('\n\n'), null, true);
}
/* ---------------- supply (sim/supply.js): what reaches a base, both sides alike ---------------- */
function supplyDay() {
  for (const b of BASES) { if (b.owner === 'neutral') continue;
    const jp = b.owner === 'jp', mine = x => jp ? x.owner === 'jp' : friendly(x), [own, foe] = jp ? [JP, US] : [US, JP], out = x => !x.inPort && x.state !== 'retire' && !x.away, deck = x => (x.carriers || []).some(k => k.dmg < 1);
    if (b.dock && T - b.dockT > SU.SP.quayDays * 1440) { b.dock--; b.dockT = T; }
    const f = b.flow = SU.flow({ dmg: b.dmg, dock: b.dock, own: own.filter(x => out(x) && deck(x) && gdist(x, b) < SU.SP.guardR).length, cv: foe.filter(x => out(x) && deck(x) && gdist(x, b) < SU.SP.carrierR).length, ships: foe.filter(x => out(x) && !x.carriers?.length && !x.invasion && gdist(x, b) < SU.SP.warshipR).length,
      fighters: b.dmg < 2 ? b.air.fighter || 0 : 0, bombers: BASES.reduce((a, x) => a + (x.owner !== 'neutral' && !mine(x) && gdist(x, b) < SU.SP.bomberR ? (fit(x).bomber || 0) + (fit(x).dive || 0) * 0.5 : 0), 0) });
    const was = b.sup ?? 1; b.sup = SU.next(was, f, b);
    b.air0 = b.air0 || { ...b.air }; const up = strikes.filter(s => s.fromBase === b.id && s.landAir);
    for (const k in b.air) { const have = b.air[k] + up.reduce((n, s) => n + (s.landAir[k] || 0), 0); if (!jp) b.air0[k] = Math.max(b.air0[k] || 0, have); if (b.dmg < 2 && b.airfield && !b.fight) b.air[k] += SU.planes(jp ? 'jp' : 'us', b.air0[k] || 0, have, f, b.sup, Math.floor(T / 1440)); } // planes in place of those lost; those out on a raid are not
    if (b.dmg > 0 && b.sup < SU.SP.short) b.dmgT = Math.min(T, (b.dmgT || 0) + 720); // half pace: no cement, no spare parts
    if (b.sup < SU.SP.empty && !b.fight && b.garrison > SU.SP.least) b.garrison = Math.max(SU.SP.least, +(b.garrison - SU.SP.waste).toFixed(2));
    supplySay(b, was); }
}
/** a base's supplies for its card (sim/supply.js: says); of theirs only what HYPO would hear: short or starving */
export const supplyAt = b => { const s = b.owner === 'neutral' ? null : SU.says(b); return s && (friendly(b) || s.state !== 'ok') ? s : null; };
/** one line when a place that matters runs short, one when it starves, one when it is over */
function supplySay(b, was) {
  if (b.port + b.airfield < 3 || b.dmg == null || !(b.owner === 'jp' ? PLANNED_BASES.has(b.id) || b.raidedT > T - 60 * 1440 : nearHome(b))) return; const now = b.sup, jp = b.owner === 'jp', S = SU.SP;
  const st = now < S.empty ? 2 : now < S.short ? 1 : now > 0.75 ? 0 : b.supSaid || 0; if (st === (b.supSaid || 0)) return; const up = st > (b.supSaid || 0); b.supSaid = st;
  const line = st === 2 ? `${b.short} is starving: no supplies are getting in${jp ? '' : ' and the garrison is wasting away'}.` : st === 1 && up ? `${b.short} is running short: ${jp ? 'their' : 'our'} ships cannot get in.` : st === 0 ? `Supplies are reaching ${b.short} again.` : null; if (!line) return;
  bump('cutOff' + st); news.push({ t: T, text: line.slice(0, -1), minor: true }); report('staff', line + (jp || !st ? '' : ' Carriers near by, fighters on the field, or knocking out their bombers would open the way.'), null, false, true, { short: line, quiet: jp && st === 0 });
}
function daily() {
  garrisonAir(); dailySearchPlan(); planTick(); try { hooks.onDay(); } catch (e) {}
  if (Math.floor(T / 1440) % 7 === 4) weekElsewhere(); // Mondays
  if (!verdict && T >= tOf('1942-12-31')) yearEnd();
  for (const b of BASES) if (b.opens && T >= b.opens) { b.opens = null; if (b.owner !== 'us') continue; b.airfield = Math.max(2, b.airfield); b.fuel = Math.max(1, b.fuel); Object.assign(b.air, { fighter: (b.air.fighter || 0) + 18, dive: (b.air.dive || 0) + 12, patrol: (b.air.patrol || 0) + 3 }); report('staff', `The field at ${b.short} is open. Eighteen Marine fighters and twelve dive bombers have flown in.`, null, false, true); }
  supplyDay();
  for (const b of BASES) if (b.dmg > (b.scar || 0)) { b.scar = b.dmg; b.scarT = T; } else if (b.scar && T - b.scarT > 25 * 1440) { b.scar--; b.scarT = T; } // burnt-out houses stand longer than craters in a runway (view/town.js only)
  for (const b of BASES) if (b.dmg > 0 && T - (b.dmgT || 0) > 3 * 1440) { b.dmg--; b.dmgT = T; }
  checkJPPending();
  intel.forget(usBook, T); intel.forget(jpBook, T); refreshBaseIntel();
  for (const c of contacts.slice()) if (!usBook.tracks.some(x => x.id === c.id) && (c.forecast ? T > c.until : true)) { hooks.onContactRemoved(c); contacts.splice(contacts.indexOf(c), 1); }
}
/* ---------------- saving: a plain object the page can persist (null while strikes are in the air) ---------------- */
const pick = (o, ks) => { const r = {}; for (const k of ks) if (o[k] !== undefined) r[k] = o[k]; return r; };
const US_KEYS = ['todo', 'rest', 'alarm', 'struckBase', 'struckT', 'due', 'zoneSt', 'legs', 'route', 'attackOn', 'id', 'name', 'short', 'cmdr', 'base', 'lat', 'lon', 'shipsArr', 'ships', 'carriers', 'cruise', 'fast', 'fuel', 'capShare', 'order', 'speed', 'hdg', 'lastLaunch', 'auth', 'leash', 'ledger', 'targetRef', 'inPort', 'spottedT', 'raid', 'portSince', 'mission', 'recheck', 'steer', 'hold', 'pendingLaunch', 'attackedAt', 'launchLog', 'support', 'fight', 'of', 'stood', 'tally'];
const JP_KEYS = ['unload', 'post', 'alarm', 'sortie', 'id', 'name', 'commander', 'base', 'lat', 'lon', 'shipsArr', 'label', 'desc', 'ships', 'vis', 'carriers', 'capShare', 'leg', 'state', 'lastSeen', 'retireTo', 'retireUntil', 'station', 'atSea', 'away', 'baseStrike', 'lostShips', 'speed', 'hdg', 'invasion', 'invKey', 'invFrom', 'invT', 'opId', 'invKind', 'troops', 'apN', 'cancelled', 'spottedT', 'attackedAt', 'ledger', 'steer', 'lastLaunch', 'launchLog', 'pendingLaunch', 'fight', 'of', 'stood'];
export const plannerState = () => planner && planner.state(); // read only: the Japanese staff's aims and log, for tests and the playtest log
// strikes in the air: plain data, except each carrier's share, which names its carrier (relinked on load) and the
// page's running-report message (a new one is started after a load)
const saveStrike = s => { const { msg, ...r } = s; return { ...r, share: s.share ? s.share.map(x => ({ n: x.k.n, f: x.f, d: x.d, t: x.t })) : undefined }; };
function loadStrike(s) {
  const r = { ...s }; if (!s.share) return r;
  const decks = [...US, ...JP].find(x => x.id === s.home)?.carriers || [], all = [...US, ...JP].flatMap(x => x.carriers || []);
  r.share = s.share.map(x => ({ k: decks.find(k => k.n === x.n) || all.find(k => k.n === x.n), n: x.n, f: x.f, d: x.d, t: x.t })).filter(x => x.k);
  return r;
}
// open proposals: the option they would carry out (its plain parts), the deadline and the words; chips are rebuilt on load
const saveProposal = p => ({ choices: p.choices, yes: p.yes, no: p.no, short: p.short, u: p.u.id, key: p.key, deadline: p.deadline, lapse: p.lapse, t: p.t, text: p.text, o: JSON.parse(JSON.stringify({ kind: p.o.kind, label: p.o.label, target: p.o.target, do: p.o.do })) });
export function save() {
  return {
    v: 1, T, tlIdx, nextTF, cid, sid, seed: rnd.state(), salt,
    us: US.map(u => pick(u, US_KEYS)), jp: JP.map(g => ({ ...pick(g, JP_KEYS), warned: g.itin.map((L, i) => L.warned ? i : -1).filter(i => i >= 0), itinRaw: g.itin })),
    bases: BASES.map(b => pick(b, ['id', 'owner', 'airfield', 'port', 'repair', 'fuel', 'garrison', 'dmg', 'dmgT', 'hitT', 'heldT', 'scar', 'scarT', 'dock', 'dockT', 'fireT', 'air', 'air0', 'pool', 'cool', 'sectors', 'searchR', 'alertT', 'raidedT', 'fight', 'opens', 'aa', 'sup', 'flow', 'supSaid', 'built', 'jobs', 'part', 'radar', 'camps', 'landT', 'ramp'])),
    contacts: contacts.map(c => pick(c, ['id', 'ref', 'gref', 'lat', 'lon', 'err', 't', 'until', 'label', 'src', 'course', 'spd', 'forecast'])),
    cmdrs: CMDRS, news: news.slice(-80), deferred: deferred.map(e => ({ base: e.base, c: e.c, t: e.t, tries: e.tries })), jpPending, pendingAir, spareAdm: W.spareAdm || [], gone: W.gone || [], garrT: W.garrT,
    usBook: intel.save(usBook), jpBook: intel.save(jpBook), planner: planner.save(), landings, hypoSeen, lossWatch, strat, elsewhere, marines, verdict, forces: { ...forces, msg: undefined }, bees: { units: bees.units.map(({ askMsg, ...u }) => u), sites: bees.sites },
    strikes: strikes.map(saveStrike), proposals: proposals.filter(p => !p.done && !p.msg?.answered).map(saveProposal),
    invSched: [...invSched], tl: W.timeline.map((e, i) => (e.inv || e.cancelled || e.landed) ? [i, e.inv || null, !!e.cancelled, !!e.landed] : null).filter(Boolean), priorities, transit, wrecks, hulks,
  };
}
// rebuild the world from the scenario data and a saved state (the page must rebuild its pieces afterwards)
export function load(state) { init(_data, _nav, { ..._opts, hooks, saved: state }); resume(); }
// after a saved game is loaded and the page is listening: draw the strikes in the air, put the open proposals back with their chips
let _resume = null;
export function resume() {
  const r = _resume; _resume = null; if (!r) return;
  for (const s of strikes) hooks.onStrikeLaunched(s);
  for (const sp of r.proposals) { const u = US.find(x => x.id === sp.u); if (u) postProposal({ u, key: sp.key, done: false, deadline: sp.deadline, lapse: sp.lapse, t: sp.t, text: sp.text, o: sp.o, choices: sp.choices, yes: sp.yes, no: sp.no, short: sp.short }, true); }
}

/* ---------------- the clock: ticks of five minutes at most, cut short at the next event of an attack under way ---------------- */
function nextEvent() { let t = Infinity; for (const s of strikes) if (s.phase === 'attack' && s.battle && s.battle.ei < s.battle.ev.length) t = Math.min(t, s.battle.ev[s.battle.ei].t); return t; }
// a commander told to strike looks at the picture again when the clock next moves (set by orders from the chat)
export function requestStrikeCheck(u) { u.recheck = true; }
export function step(total, stopIf) {
  if (total <= 0) return;
  for (const u of US) if (u.recheck) { delete u.recheck; considerStrike(u); }
  let left = total;
  while (left > 1e-9) {
    const dt = Math.min(5, left, Math.max(1e-4, nextEvent() - T)); left -= dt;
    const h0 = Math.floor(T / 60), d0 = Math.floor(T / 1440); T += dt;
    for (const u of US) usAI(u, dt);
    for (const g of JP) jpAI(g, dt);
    stepStrikes(dt); for (const u of US.slice()) crippleCheck(u, 'us'); for (const g of JP.slice()) crippleCheck(g, 'jp');
    for (const u of US) {
      if (u.pendingLaunch && T >= u.pendingLaunch.at && !fighting(u)) { const p = u.pendingLaunch; u.pendingLaunch = null; if (daylight(u.lon) && u.raid && u.raid.stage === 'strike') launchFor(u, p.L, p.why); }
      if (u.hold && !fighting(u)) holdCheck(u);
    }
    for (const g of JP) if (g.pendingLaunch && T >= g.pendingLaunch.at && !fighting(g)) { const L = g.pendingLaunch.L; g.pendingLaunch = null; if (g.state !== 'retire' && !g.away && daylight(g.lon)) launchJPFor(g, L); }
    checkProposals();
    if (Math.floor(T / 1440) !== d0) daily();
    if (Math.floor(T / 60) !== h0) { processTimeline(); hourly(); const hr = Math.floor(T / 60) % 24; if (hr % 6 === 0) hooks.autosave(); }
    if (stopIf && stopIf()) break;
  }
}
const orderNow = (d, u) => orderPhrase1(d, u) + (u && d.posture === 'return' ? noFuel(u, BASE[d.base]) : '');
function orderPhrase(d, u) { return orderNow(d, u) + (u && u.order === d ? todo.words(u) : ''); } // with what he has ordered to follow
function orderPhrase1(d, u) { const sw = speedWords(d.speed), p = orderPhrase0(d, u) + (sw ? `, ${sw}` : ''), r = u && u.order === d && routeFor(u, transitGoal(u));
  const z = u && u.order === d && u.zoneSt && gdist(u.zoneSt.c, d.obj || u.zoneSt.c) < 20 && u.zoneSt.words !== `at ${d.objName}` ? `, keeping station ${u.zoneSt.words}` : ''; // not the same place said twice
  return r?.words ? `${p}${z}; we will ${r.words}` : z ? p + z : Number.isFinite(d.approach) ? `${p}, coming in from the ${compass(d.approach)}` : p; }
function orderPhrase0(d, u) {
  if (d.mergeInto) { const t = US.find(x => x.id === d.mergeInto); return d.posture === 'screen' ? `join ${t?.name || 'the other task force'}; the staff will merge us into her once we are together`
    : `hold here for ${t?.name || 'the other task force'}, which is already closing with us; the staff will merge us into her once we are together`; }
  const n = d.objName;
  const at = /^\d/.test(n) ? `take station ${n}` : `go to ${n}`;
  // the zone's extent is the commander's own call unless the Admiral named a distance
  const lim = d.rSaid && d.r ? d.r : 0;
  const sea = ALLPLACES[n]?.sea, seaN = sea && !/^the /i.test(n) ? `the ${n}` : n;
  if (d.posture === 'patrol') return (/^\d/.test(n) ? `patrol ${n}` : sea ? `patrol ${seaN}` : `patrol around ${n}`) + (lim ? `, staying within ${lim} miles` : '');
  if (d.posture === 'strike' && d.defend && !d.ambushUntil) return `operate around ${n}${lim ? ` within ${lim} miles` : ''}: I choose our station, search for what is coming, and attack their carriers and landings`;
  if (d.posture === 'strike' && d.hunt && !d.attackOn && !d.ambushUntil) return `${at} and go after ${d.hunt === 'ships' ? 'their ships' : 'their carriers'} the moment we find them`;
  if (d.posture === 'strike' && d.attackOn && d.attackOrdered && !d.ambushUntil) return `go after ${n}: close to within reach and strike`;
  if (d.posture === 'strike' && !d.ambushUntil) return `${at} and strike the enemy ships we find${lim ? ` within ${lim} miles` : ''}`;
  if (d.posture === 'raid') return `raid ${n}: run in at night, strike at dawn, then ${d.ambush ? 'pull back and lie in wait for the carriers they send after us' : d.next ? `put in at ${BASE[d.next].short}` : 'pull out'}${RAID_SIZES[d.size] ? '. ' + RAID_SIZES[d.size] : ''}${RAID_AIMS[d.aim] ? '. ' + RAID_AIMS[d.aim] : ''}${u && u.raid ? ` (now ${RAID_STAGE[u.raid.stage]})` : ''}`;
  if (d.posture === 'strike' && d.ambushUntil) return d.defend ? `wait off ${n} for the carriers they send after our raid: I choose our station out of reach of their bombers, search, and strike them when they come` : `lie in wait ${/^\d/.test(n) ? n : 'at ' + n}: search for the carriers they send after our raid, and strike them when they come`;
  if (d.posture === 'screen') return `stay with ${US.find(x => x.id === d.screenOf)?.name || 'the other task force'}`;
  if (d.posture === 'support') { const t = US.find(x => x.id === d.screenOf), S = u && u.order === d && u.support;
    return `support ${t?.name || 'the other task force'}${S && t ? `, keeping station ${stationWords({ ...S, brg: ((S.axis ?? t.hdg) + S.rel + 360) % 360 }, t.short)}` : ' from a station of our own, close enough to help and far enough apart'}`; }
  return u && u.inPort === d.base ? `stay in port at ${n}` : `put in at ${n}`;
}

/* ---------------- his orders to a force: one, or a list carried out in turn (sim/orders.js) ---------------- */
const todo = createOrders({ get T() { return T; }, get US() { return US; }, get BASE() { return BASE; }, get PLACES() { return PLACES; }, get ALLPLACES() { return ALLPLACES; }, get CMDRS() { return CMDRS; }, get contacts() { return contacts; }, get strikes() { return strikes; }, get usBook() { return usBook; }, get nearestWater() { return nearestWater; },
  DAWN, tOf, dOf, dateTxt, friendly, describePos, returnBase, bestTarget, setOrder, transitKn, pathFor, together: (a, b) => together(a, b), fighting, rangesFor, say, phrase: orderNow });
export const { give: giveOrders, words: todoWords, coming: todoNext, endWords: todoEnds, findPlace, findThing } = todo;

/* ---------------- commands from Nimitz through the staff (the chat's tool calls land here) ---------------- */
export function assignShips(k, o) {
  if (CMDRS[k]?.kind !== 'staff') return { ok: false, error: 'only the staff can move ships' };
  const want = (o.ships || []).map(x => String(x).toLowerCase().trim()).filter(Boolean); const found = [];
  for (const b of BASES) if (friendly(b)) for (const sh of b.pool) { const n = sh.name.toLowerCase(); if (want.some(w => n === w || n.includes(w) || w.includes(n))) found.push({ b, sh }); }
  const waiting = BASES.filter(b => friendly(b) && b.pool.length).map(b => `${b.pool.map(x => x.name).join(', ')} at ${b.short}`).join('; ') || 'none';
  if (!found.length) return { ok: false, error: `no such ships waiting. Waiting now: ${waiting}` };
  for (const { b, sh } of found) b.pool.splice(b.pool.indexOf(sh), 1);
  if (String(o.to).toLowerCase() === 'new') {
    const b = found[0].b; const u = newSurfaceTF(found.filter(f => f.b === b).map(f => f.sh), b);
    for (const f of found.filter(f => f.b !== b)) transit.push({ ship: f.sh, to: u.id, from: f.b.id, t: T + gdist(f.b, b) / 15 * 60 });
    return { ok: true, summary: `form ${u.name} at ${b.short} under ${CMDRS[u.cmdr].full} with ${found.map(f => f.sh.name).join(', ')}` };
  }
  const key = String(o.to || '').toLowerCase().replace(/\s+/g, '');
  const u = US.find(x => x.id === key || x.short.toLowerCase().replace(/\s+/g, '') === key || x.name.toLowerCase().replace(/\s+/g, '') === key);
  if (!u) { for (const { b, sh } of found) b.pool.push(sh); return { ok: false, error: `no task force "${o.to}"; task forces are ${US.map(x => x.short).join(', ')}` }; }
  const now = [], later = [];
  for (const { b, sh } of found) { if (u.inPort === b.id) { u.shipsArr.push(sh); now.push(sh.name); } else { const h = gdist(b, u) / 15; transit.push({ ship: sh, to: u.id, from: b.id, t: T + h * 60 }); later.push(`${sh.name} (about ${Math.max(1, Math.round(h / 24))} days)`); } }
  refitUnit(u); if (now.length) hooks.onUnitChanged(u);
  return { ok: true, summary: `send ${[...now, ...later.map(x => x.split(' (')[0])].join(', ')} to ${u.short}.${now.length ? ` ${now.join(', ')} joined in port.` : ''}${later.length ? ` Sailing to join: ${later.join(', ')}.` : ''}` };
}
/* ---------------- reorganising task forces (Staff actions, not commander decisions) ---------------- */
// form a TF from ships of another, move ships between two TFs, or merge one TF into another. A TF never ends up empty:
// a merge is the only way a number is retired. Ships must be together (same port, or within about 20 nm at sea), and
// no carrier changes hands mid-fight.
const NUMW = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, both: 2 };
const TYPEW = [[/^(fleet )?carriers?$/, ['CV']], [/^escort carriers?$/, ['CVE']], [/^battleships?$/, ['BB']], [/^heavy cruisers?$/, ['CA']], [/^light cruisers?$/, ['CL']],
  [/^cruisers?$/, ['CA', 'CL']], [/^destroyers?$/, ['DD']], [/^(fleet )?oilers?$|^tankers?$/, ['AO']], [/^(seaplane )?tenders?$/, ['AV']], [/^transports?$/, ['AP', 'AK']], [/^ships?$|^everything$/, null]];
const shipsN = u => u.shipsArr.filter(s => !s.sunk).reduce((a, s) => a + (s.count || 1), 0);
const TOGETHER_NM = 20;
const together = (a, b) => (a.inPort && a.inPort === b.inPort) || gdist(a, b) <= TOGETHER_NM;
function findUnit(x) {
  const key = String(x || '').toLowerCase().replace(/^task force\s*/, 'tf').replace(/\s+/g, '');
  return US.find(u => u.id === key || u.short.toLowerCase().replace(/\s+/g, '') === key || u.name.toLowerCase().replace(/\s+/g, '') === key || ('tf' + key) === u.id);
}
function engaged(u) { // no carrier changes hands mid-fight: our strike out, or theirs inbound
  if (strikes.some(s => s.side === 'us' && (s.from === u.id || s.home === u.id))) return `${u.short} has a strike in the air`;
  if (strikes.some(s => s.side === 'jp' && s.target === u.id && s.phase !== 'home')) return `${u.short} is under air attack`;
  return null;
}
// which ships of u the words name: ship names, or a type and count ("four destroyers", "a cruiser", "all the destroyers")
function pickShips(u, words) {
  const live = u.shipsArr.filter(s => !s.sunk), picks = new Map(), bad = [];
  const take = (s, n) => picks.set(s, Math.min(s.count || 1, (picks.get(s) || 0) + n));
  const left = s => (s.count || 1) - (picks.get(s) || 0);
  for (const raw of words) {
    const w = String(raw).toLowerCase().replace(/^(the|uss)\s+/, '').trim(); if (!w) continue;
    const named = live.find(s => s.name.toLowerCase() === w) || live.find(s => w.length >= 4 && (s.name.toLowerCase().includes(w) || w.includes(s.name.toLowerCase())));
    if (named && !/^(\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|all|both)\b/.test(w)) { take(named, named.count || 1); continue; }
    const m = w.match(/^(all of the|all the|all|both|the|\d+|an|a|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)?\s*(?:of\s+)?(?:the\s+)?(.+)$/);
    const tw = TYPEW.find(([rx]) => rx.test(m[2].trim()));
    if (!tw) { bad.push(raw); continue; }
    const types = tw[1], q = m[1] || '', plural = /s$/.test(m[2].trim());
    const n = /^all/.test(q) || ((!q || q === 'the' || q === 'both') && plural && q !== 'both') ? 1e9 : NUMW[q] || +q || 1; // "the destroyers" = all of them
    // undamaged first, then the least valuable
    const pool = live.filter(s => !types || types.includes(s.type)).sort((a, b) => (a.damaged ? 1 : 0) - (b.damaged ? 1 : 0) || (a.hits || 0) - (b.hits || 0));
    let got = 0; for (const s of pool) { if (got >= n) break; const k = Math.min(left(s), n - got); if (k > 0) { take(s, k); got += k; } }
    if (!got || (n < 1e9 && got < n)) bad.push(`${raw}${got ? ` (only ${got})` : ''}`);
  }
  return { picks: [...picks].map(([s, n]) => ({ s, n })), bad };
}
const pickedNames = ps => ps.map(({ s, n }) => s.count > 1 ? `${n} ${s.type === 'DD' ? (n > 1 ? 'destroyers' : 'destroyer') : s.name}` : s.name);
function moveShips(from, to, picks) {
  const shipsBefore = shipsN(to), moved = [];
  for (const { s, n } of picks) {
    if (s.count > 1 && n < s.count) { s.count -= n; to.shipsArr.push({ ...s, count: n }); }
    else { from.shipsArr.splice(from.shipsArr.indexOf(s), 1); to.shipsArr.push(s); const k = from.carriers.find(c => c.n === s.name); if (k) { from.carriers.splice(from.carriers.indexOf(k), 1); to.carriers.push(k); } }
    moved.push(s);
  }
  // fuel: what arrives brings its own bunkers; an oiler counts for three ships' worth
  const w = picks.reduce((a, { s, n }) => a + n * (s.type === 'AO' ? 3 : 1), 0);
  if (shipsBefore + w > 0) to.fuel = Math.min(1, (to.fuel * shipsBefore + from.fuel * w) / (shipsBefore + w));
  refitUnit(from); refitUnit(to); hooks.onUnitChanged(from); hooks.onUnitChanged(to);
  return moved;
}
const slowNote = u => u.carriers.length && u.fast <= 20 ? ` ${u.short} now makes only ${u.fast} knots with the old battleships in company.` : '';
function retireUnit(u, into) {
  US.splice(US.indexOf(u), 1);
  const c = CMDRS[u.cmdr]; if (c) { c.unit = null; c.retiredFrom = u.short; c.role = `ashore at Pearl Harbor, lately commanding ${u.name}`; }
  W.spareAdm = W.spareAdm || []; if (!W.spareAdm.includes(u.cmdr)) W.spareAdm.push(u.cmdr);
  // nothing may point at a number that no longer exists
  for (const x of US) if (x.order.screenOf === u.id) x.order.screenOf = into.id === x.id ? null : into.id; todo.renamed(u.id, into.id);
  for (const tr of transit) if (tr.to === u.id) tr.to = into.id;
  for (const p of proposals) if (p.u === u) p.done = true;
  // the Japanese picture: the two tracks become one, the fresher kept
  const a = jpBook.tracks.find(t => t.ref === u.id && !t.forecast), b = jpBook.tracks.find(t => t.ref === into.id && !t.forecast);
  if (a && b) { if (a.t > b.t) { Object.assign(b, { ...a, id: b.id, ref: into.id }); } jpBook.tracks.splice(jpBook.tracks.indexOf(a), 1); } else if (a) a.ref = into.id;
  for (const t of jpBook.tracks) if (t.ref === u.id) t.ref = into.id;
  hooks.onUSUnitRemoved(u, into);
}
// half of a force: the carriers shared so that both groups have about the same planes, everything else by type; the old battleships stay together, with the flagship's group
function halfOf(u) {
  const live = u.shipsArr.filter(s => !s.sunk), count = (l) => l.reduce((a, s) => a + (s.count || 1), 0), picks = [];
  const pl = k => (k.dmg < 1 ? 1000 : 0) + k.f + k.d + k.t, cvs = u.carriers.filter(k => k.dmg < 2).sort((a, b) => pl(b) - pl(a));
  cvs.forEach((k, i) => { if (i % 4 === 1 || i % 4 === 2) { const s = live.find(s => s.name === k.n); if (s) picks.push({ s, n: 1 }); } });
  let up = false; for (const l of [live.filter(s => s.type === 'BB' && !OLD_BB.test(s.class || '')), live.filter(s => s.type === 'CA'), live.filter(s => s.type === 'CL'), live.filter(s => s.type === 'DD'), live.filter(s => s.type === 'AO')]) {
    const c = count(l); let n = Math.floor(c / 2); if (c % 2 && up) n++; if (c % 2) up = !up; for (const s of l.slice().reverse()) { if (n <= 0) break; const m = Math.min(n, s.count || 1); picks.push({ s, n: m }); n -= m; } }
  return { picks, cv: cvs.length, dd: count(live.filter(s => s.type === 'DD')) };
}
export function reorganize(k, o = {}) {
  const own = CMDRS[k]?.kind === 'fleet' && US.find(x => x.id === CMDRS[k].unit); if (own && o.action === 'split') o = { ...o, from: own.id }; // a task force commander may divide his own force, on the Admiral's word, and nothing else
  else if (CMDRS[k]?.kind !== 'staff') return { ok: false, error: 'only the staff can reorganise task forces' };
  const act = String(o.action || '').toLowerCase();
  const list = () => US.map(x => x.short).join(', ');
  if (act === 'merge') {
    const from = findUnit(o.from), to = findUnit(o.to);
    if (!from || !to) return { ok: false, error: `name two task forces to merge; task forces are ${list()}` };
    if (from === to) return { ok: false, error: 'that is the same task force' };
    if (!together(from, to)) return { ok: false, error: `${from.short} and ${to.short} are ${Math.round(gdist(from, to))} miles apart; they must meet first. Order ${from.short} to join ${to.short}?`, needJoin: { from: from.id, to: to.id } };
    const busy = engaged(from) || engaged(to); if (busy) return { ok: false, error: `not now: ${busy}` };
    const was = from.short, adm = CMDRS[from.cmdr]?.full || from.cmdr;
    const ps = from.shipsArr.filter(s => !s.sunk).map(s => ({ s, n: s.count || 1 }));
    moveShips(from, to, ps); from.shipsArr = from.shipsArr.filter(s => !s.sunk);
    post(from.cmdr, 'them', `${was} is merged into ${to.short}, Admiral. Her ships now sail under ${CMDRS[to.cmdr].full}. I am going ashore at Pearl Harbor and am available for a new command.`);
    retireUnit(from, to); news.push({ t: T, text: `${was} merged into ${to.short}` });
    return { ok: true, summary: `merge ${was} into ${to.short}: ${to.short} is now ${to.ships}. ${adm} goes ashore and is free for a new command.${slowNote(to)}` };
  }
  if (act === 'transfer') {
    const from = findUnit(o.from), to = findUnit(o.to);
    if (!from || !to) return { ok: false, error: `say which task force the ships leave and which they join; task forces are ${list()}` };
    if (from === to) return { ok: false, error: 'that is the same task force' };
    const { picks, bad } = pickShips(from, o.ships || []);
    if (bad.length || !picks.length) return { ok: false, error: `${from.short} has no ${bad.join(', ') || 'such ships'}; she has ${from.ships}` };
    const n = picks.reduce((a, p) => a + p.n, 0);
    if (n >= shipsN(from)) return { ok: false, error: `that would leave ${from.short} with no ships. Merge ${from.short} into ${to.short} instead?`, suggestMerge: { from: from.id, to: to.id } };
    if (!together(from, to)) return { ok: false, error: `${from.short} and ${to.short} are ${Math.round(gdist(from, to))} miles apart; they must meet first. Order ${from.short} to join ${to.short}?`, needJoin: { from: from.id, to: to.id } };
    if (picks.some(p => /^CV/.test(p.s.type))) { const busy = engaged(from) || engaged(to); if (busy) return { ok: false, error: `not now: ${busy}` }; }
    const names = pickedNames(picks); moveShips(from, to, picks);
    post(to.cmdr, 'them', `${andList(names)} ${n > 1 ? 'have' : 'has'} joined us from ${from.short}. ${to.short} is now ${to.ships}.${slowNote(to)}`);
    return { ok: true, summary: `send ${andList(names)} from ${from.short} to ${to.short}. ${from.short} is now ${from.ships}; ${to.short} is now ${to.ships}.${slowNote(to)}` };
  }
  if (act === 'appoint' || act === 'relieve') {
    // who is meant: an admiral by name, or the one commanding a named task force
    const admId = x => { const id = x ? cmdrId(String(x).replace(/^(?:adm(?:iral)?|vice adm(?:iral)?|rear adm(?:iral)?)\.?\s+/i, '')) : null; return id && W.admirals.some(a => cmdrId(a.name) === id) ? id : null; };
    const relieving = act === 'relieve' ? admId(o.admiral) : null;
    const u = findUnit(o.from) || (relieving && US.find(x => x.cmdr === relieving)) || (act === 'relieve' && o.admiral && US.find(x => x.cmdr === cmdrId(String(o.admiral))));
    const nameIn = act === 'appoint' ? o.admiral : o.replacement;
    if (act === 'relieve' && !u) return { ok: false, error: o.admiral && relieving ? `${CMDRS[relieving]?.full || o.admiral} has no command at sea to be relieved of` : `say whom to relieve; the commanders are ${US.map(x => `${CMDRS[x.cmdr].name} (${x.short})`).join(', ')}` };
    if (!u) return { ok: false, error: `say which task force; task forces are ${list()}` };
    let id = null;
    if (nameIn) { id = admId(nameIn); if (!id) return { ok: false, error: `there is no admiral called ${nameIn} in the Pacific Fleet` }; }
    else if (act === 'appoint') return { ok: false, error: `say who should command ${u.short}` };
    else { id = freeAdmiral(); if (!id) return { ok: false, error: `no admiral is free to take ${u.short}; name one who is` }; }
    if (id === 'nimitz') return { ok: false, error: 'you command the Pacific Fleet, Admiral; name an admiral for the task force' };
    const a = W.admirals.find(x => cmdrId(x.name) === id), nm = CMDRS[id]?.full || `${{ ADM: 'Adm.', VADM: 'Vice Adm.', RADM: 'Rear Adm.' }[a.rank] || 'Rear Adm.'} ${a.name}`;
    const day = x => `${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][+x.slice(5, 7) - 1]} ${+x.slice(8, 10)}`;
    if (u.cmdr === id) return { ok: false, error: `${nm} already commands ${u.short}` };
    if (a.available && tOf(a.available) > T && !(W.spareAdm || []).includes(id)) return { ok: false, error: `${nm} is not yet in the Pacific; he reports on ${day(a.available)}` };
    if (a.unavailable && tOf(a.unavailable) <= T) return { ok: false, error: `${nm} has gone to a post ashore and is not available for sea command` };
    const other = US.find(x => x.cmdr === id); if (other) return { ok: false, error: `${nm} commands ${other.short}; relieve him there first, or give ${u.short} to someone else` };
    const busy = engaged(u); if (busy) return { ok: false, error: `not now: ${busy}. Change of command once the strike is over` };
    const old = u.cmdr, oc = CMDRS[old];
    u.cmdr = id; W.spareAdm = (W.spareAdm || []).filter(x => x !== id); if (!W.spareAdm.includes(old)) W.spareAdm.push(old);
    if (oc) { oc.unit = null; oc.retiredFrom = u.short; oc.role = `ashore at Pearl Harbor, lately commanding ${u.name}`; }
    for (const p of proposals) if (p.u === u && !p.done) p.done = true; // a proposal belongs to the admiral who made it
    if (CMDRS[id]) Object.assign(CMDRS[id], { unit: u.id, init: u.short.replace(' ', ''), role: `commanding ${u.name}`, retiredFrom: undefined }); else makeCmdr(id, u);
    hooks.onCommanderAdded(id); hooks.onCommandChanged(u, old, id);
    const where = u.inPort ? `at ${BASE[u.inPort].short}` : describePos(u);
    if (oc) post(old, 'them', `${act === 'relieve' ? 'I have your signal, Admiral.' : 'Understood, Admiral.'} I have handed ${u.short} over to ${nm} and am going ashore at Pearl Harbor.`);
    post(id, 'them', `I have taken command of ${u.short}, Admiral, ${where}. We have ${u.ships}. Present orders: ${orderPhrase(u.order, u)}. I will carry on with them until you say otherwise.`);
    news.push({ t: T, text: `${nm.replace(/^\S+ (?:Adm\. )?/, '')} takes command of ${u.short}${oc ? `, relieving ${oc.name}` : ''}` });
    return { ok: true, summary: `${nm} takes command of ${u.short}${oc ? `; ${oc.full} goes ashore and is free for another command` : ''}.` };
  }
  if (act === 'form' || act === 'new' || act === 'split') {
    const from = findUnit(o.from);
    if (!from) return { ok: false, error: `say which task force the new one is formed from; task forces are ${list()}` };
    const even = !(o.ships || []).length; let picks, bad = [];
    if (even) { const h = halfOf(from); if (h.cv < 2 || h.dd < 4) return { ok: false, error: `${from.short} is too small to divide evenly (${from.ships}); name the ships for the second group` }; picks = h.picks; } else ({ picks, bad } = pickShips(from, o.ships));
    if (bad.length || !picks.length) return { ok: false, error: `${from.short} has no ${bad.join(', ') || 'such ships'}; she has ${from.ships}` };
    if (picks.reduce((a, p) => a + p.n, 0) >= shipsN(from)) return { ok: false, error: `that is all of ${from.short}; she keeps her number. Give the new task force fewer ships.` };
    if (picks.some(p => /^CV/.test(p.s.type))) { const busy = engaged(from); if (busy) return { ok: false, error: `not now: ${busy}` }; }
    let cmdr = null;
    if (o.admiral) { cmdr = cmdrId(String(o.admiral)); if (US.some(x => x.cmdr === cmdr)) return { ok: false, error: `${CMDRS[cmdr]?.full || o.admiral} already has a command` }; if (!W.admirals.some(a => cmdrId(a.name) === cmdr)) return { ok: false, error: `no admiral called ${o.admiral}` }; }
    cmdr = cmdr || freeAdmiral(); if (!cmdr) return { ok: false, error: 'no admiral is free to take a new task force; merge or relieve one first' };
    let num = parseInt(String(o.number || '').replace(/\D/g, ''), 10);
    if (!num || US.some(x => x.id === 'tf' + num)) { while (US.some(u => u.id === 'tf' + nextTF)) nextTF++; num = nextTF++; }
    const id = 'tf' + num;
    const u = { id, name: `Task Force ${num}`, short: `TF ${num}`, cmdr, base: from.base, lat: from.lat, lon: from.lon, shipsArr: [], carriers: [], fuel: from.fuel, capShare: 0.5,
      order: from.inPort ? { posture: 'return', obj: { lat: BASE[from.inPort].lat, lon: BASE[from.inPort].lon }, objName: BASE[from.inPort].short, r: 150, base: from.inPort } : { posture: 'patrol', obj: { lat: from.lat, lon: from.lon }, objName: describePos(from), r: 60 } };
    initUS(u); u.fuel = from.fuel; if (from.inPort) { u.inPort = from.inPort; u.portSince = T; }
    const names = even ? picks.filter(p => /^CV/.test(p.s.type)).map(p => p.s.name) : pickedNames(picks); shift(from, u, picks); refitUnit(from); refitUnit(u); if (from.inPort) { hooks.onUnitChanged(from); hooks.onUnitChanged(u); } else { Object.assign(u, { hdg: from.hdg, speed: from.speed, spottedT: from.spottedT, attackedAt: from.attackedAt }); hooks.onParted(from, u, picks); }
    US.push(u); makeCmdr(cmdr, u); hooks.onUnitAdded(u);
    if (act === 'split' || even) { // two groups on one job: the second keeps a station of its own near the first and strikes what she strikes; the orders the first has stand
      u.auth = from.auth; if (!from.inPort || !['return', 'port'].includes(from.order.posture)) setOrder(u, { posture: 'support', screenOf: from.id, obj: { ...from.order.obj }, objName: from.order.objName }, true);
      news.push({ t: T, text: `${u.short} formed from ${from.short}` });
      post(cmdr, 'them', `I have ${u.short}, Admiral: ${u.ships}. ${u.order.posture === 'support' ? `We ${orderPhrase(u.order, u)}, and will strike alongside when the enemy is in our reach.` : 'Awaiting your orders.'}`);
      return { ok: true, summary: `${from.short} is now two groups. ${from.short} keeps ${from.ships}. ${u.short} under ${CMDRS[cmdr].full} has ${u.ships}${u.order.posture === 'support' ? `; she will ${orderPhrase(u.order, u)}, and strike alongside when the enemy is in her reach` : ''}. ${from.short} carries on: ${orderPhrase(from.order, from)}.${slowNote(u)}` };
    }
    news.push({ t: T, text: `${u.short} formed from ${from.short}` });
    post(cmdr, 'them', `${u.short} is formed ${u.inPort ? `at ${BASE[u.inPort].short}` : `at sea, ${describePos(u)}`}: ${u.ships}. ${u.inPort ? 'Awaiting your orders, Admiral.' : 'Holding here until you give us orders, Admiral.'}`);
    return { ok: true, summary: `form ${u.name} under ${CMDRS[cmdr].full} with ${andList(names)} from ${from.short}. ${from.short} is now ${from.ships}.${slowNote(u)}` };
  }
  return { ok: false, error: 'say form, transfer, merge, appoint or relieve' };
}
export function setPriorities(k, o) {
  if (CMDRS[k]?.kind !== 'staff') return { ok: false, error: 'priorities go through the staff' };
  const names = Object.keys(AREAS), out = [];
  for (const p of (o.priorities || []).slice(0, 4)) {
    const t = String(p.area || '').toLowerCase(); const area = names.find(n => n.toLowerCase() === t) || names.find(n => n.toLowerCase().includes(t) || t.includes(n.toLowerCase().split(' ')[0]));
    if (!area) return { ok: false, error: `unknown area "${p.area}"; areas are ${names.join(', ')}` };
    out.push({ area, aim: p.aim === 'raid' ? 'raid' : 'defend' });
  }
  priorities = out; news.push({ t: T, text: 'New theater priorities: ' + out.map((p, i) => `${i + 1}. ${p.aim} ${p.area}`).join(', ') });
  return { ok: true, summary: out.length ? 'priorities set: ' + out.map((p, i) => `${i + 1}. ${p.aim} ${theArea(p.area)}`).join('; ') : 'priorities cleared' };
}

/* ---------------- what the page reads ---------------- */
export {
  when, dateTxt, dOf, wdOf, localHour, daylight, describePos, friendly, nearestBase, atBase,
  capOf, rangesFor, DUSK, DAWN, backBeforeDark, orderPhrase, orderNow, RAID_STAGE, AREAS, theArea,
  returnBase, setOrder, considerStrike, bestTarget, hypoEstimates, mondayBrief, refitUnit,
  compOf, strikeTgt, strikeHome, raidWarning,
};
