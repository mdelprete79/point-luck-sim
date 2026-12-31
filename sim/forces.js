// Point Luck: the reserve. Troops, fighters, bombers and flak reach the Pacific through the year and wait in one pool, for the Admiral to say at which base they are
// needed; what he leaves the staff places. Pure: who comes when, how big a unit is, what a field has room for, and what a place is worth to send one to. The engine holds
// the units (sendForce, recallForce, forcesTick). What they are good for is in sim/ground.js, combat.js and jplanner.js; they are not another kind of score.
import { gdist } from './geo.js';
import { parks, landPlanes } from './combat.js';
import { tripDays, heavies } from './seabees.js';
import { odds, skyOf } from './ground.js';

const CV = 0.7; // what one carrier overhead counts for ashore (groundTick in the engine)
export const HIS = ['troops', 'fighters', 'bombers'] /* what he sends; flak he only builds (sim/seabees.js), and what the calendar brings the staff puts at the places that have no plots */, FORCES = [...HIS, 'flak'], WORD = { troops: 'troops', fighters: 'fighters', bombers: 'bombers', flak: 'flak' };
export const FP = {
  men: 1500, fighters: 18, heavy: 9, dive: 18, guns: 4,  // one unit: a point of garrison (sim/ground.js), a squadron, a squadron of heavy or of dive bombers, a battery of 90-mm guns
  garrison: 5, flak: 3,    // the most of them one place can use
  runway: 2,               // the airfield rating a heavy bomber needs; at a base he builds himself, his bomber field; the rest want any field, and room on it
  fly: 2,                  // days for planes to come; troops and guns go by ship from the nearest depot (tripDays in sim/seabees.js)
  unload: [12, 6, 3, 2, 1, 0], // by the rating of the port: days from one shipload of troops ashore to the next. Over an open beach from boats, over one jetty, over real wharves (INFERRED; docs/SOURCES.md). So the wharf decides how fast a place can be filled
  answer: 2,               // days a unit waits for his word before the staff places it
  half: 0.5,               // a squadron worn down below this share of its strength is not moved
  lead: 35,                // days ahead the staff looks in its plan
  reach: 1200,             // miles from the nearest Japanese base beyond which nobody expects a landing: no strength is shown there. Japan's own ideas go 750 from its fields (WT.reach in sim/jplanner.js)
  refit: 14,               // days a unit he takes back is out of use, besides the way: moving a garrison is a decision, not a shuffle
  landing: { men: 5, cv: 1 }, // the landing every place is measured against: what Japan sends to a place it wants, and a carrier
  level: [0.25, 0.67],     // weak below the first chance of holding, strong from the second
  keep: { troops: 1, fighters: 0, bombers: 0, flak: 0 }, pearl: { troops: 5, fighters: 72, bombers: 9, flak: 0 }, oahu: 60000, // men on Oahu, for the card: a department of its own, none of it his to send (docs/SOURCES.md); what may not be taken away: a place is not given up, and Pearl Harbor has the fleet to guard
  near: 2500, bombers: 60, // as for the Seabees (SB.site): the distance at which the front counts for nothing, and the bombers in reach that count in full
  // forceValue, a weight for each part and kind. `has` is taken off for every unit there or on its way
  close: 900, few: 3,      // and thin: a point of garrison short of `few` within so many miles of them, where what is sent would soon be Japan's
  worth: { plan: 2.5, front: 2, place: 2.5, trip: 0.05, thin: 1,
    threat: { troops: 3, fighters: 2, bombers: 1.5, flak: 1 }, raids: { troops: 0, fighters: 1, bombers: 0, flak: 1.2 }, hit: { troops: 0, fighters: 0.7, bombers: -0.5, flak: 1 },
    targets: { troops: 0, fighters: 0, bombers: 1.5, flak: 0 }, has: { troops: 0.9, fighters: 1.1, bombers: 1.3, flak: 1.3 } },
};
/* what comes, and when. The totals follow 1942 (some 240 fighters, 110 bombers, and men for the islands outside Alaska and MacArthur's command, less the Marine divisions,
   which land on their own account; the first fighters by March, and the Army's troops for Guadalcanal in the autumn: docs/SOURCES.md); that they come in units like these, on these fifteen days, is the game's. bombers: h a squadron of heavies, d of dive bombers */
export const ROSTER = [
  ['1942-01-12', { troops: 2 }], ['1942-02-02', { fighters: 1 }], ['1942-03-09', { troops: 3, fighters: 2 }], ['1942-04-06', { fighters: 1, flak: 1 }], ['1942-04-27', { troops: 2, fighters: 1, flak: 1 }], ['1942-05-18', { fighters: 1, bombers: 'dhh', flak: 1 }],
  ['1942-06-08', { fighters: 1, flak: 1 }], ['1942-06-29', { troops: 1, fighters: 1, flak: 1 }], ['1942-07-20', { bombers: 'hh', flak: 1 }], ['1942-08-10', { fighters: 1, bombers: 'd', flak: 1 }], ['1942-08-31', { troops: 1, fighters: 1, bombers: 'd', flak: 1 }],
  ['1942-09-21', { troops: 2, fighters: 1, bombers: 'd', flak: 1 }], ['1942-10-12', { troops: 2, flak: 1 }], ['1942-11-02', { troops: 2, flak: 1 }], ['1942-11-23', { troops: 1, flak: 1 }],
];
/** the units of one arrival: { k, n: planes, or 1; a: 'bomber' or 'dive' } */
export const unitsOf = L => FORCES.flatMap(k => k === 'bombers' ? [...(L.bombers || '')].map(c => c === 'h' ? { k, a: 'bomber', n: FP.heavy } : { k, a: 'dive', n: FP.dive }) : Array.from({ length: L[k] || 0 }, () => ({ k, n: k === 'fighters' ? FP.fighters : 1 })));
/** how many a full unit of its kind is, in men, planes or guns */
export const full = u => u.k === 'troops' ? FP.men : u.k === 'flak' ? FP.guns : u.k === 'fighters' ? FP.fighters : u.a === 'dive' ? FP.dive : FP.heavy;
/** what a unit is, in men, planes or guns */
export const count = u => u.k === 'troops' ? u.n * FP.men : u.k === 'flak' ? FP.guns : u.n;
/** what a crowd of units is, in words: "3,000 men, 18 fighters and 9 heavy bombers" */
export const tell = L => { const n = f => L.filter(f).reduce((a, u) => a + count(u), 0), of = [[n(u => u.k === 'troops'), 'men'], [n(u => u.k === 'fighters'), 'fighters'], [n(u => u.a === 'bomber'), 'heavy bombers'], [n(u => u.a === 'dive'), 'dive bombers'], [n(u => u.k === 'flak'), 'flak guns']].filter(x => x[0]).map(([x, w]) => `${x.toLocaleString('en-US')} ${w}`); return of.length > 1 ? `${of.slice(0, -1).join(', ')} and ${of.at(-1)}` : of[0] || ''; };
/** places that are not his to send to or take from: MacArthur's and Australia's (New Guinea and the Bismarcks too, until our Marines hold them), New Zealand, the west coast, the Indies */
const THEIRS = new Set(['brisbane', 'sydney', 'melbourne', 'townsville', 'darwin', 'fremantle', 'milne_bay', 'auckland', 'wellington']);
export const theirs = b => THEIRS.has(b.id) || (b.lon > -150 && b.lon < -100) || (b.lon > 95 && b.lon < 140) || (b.owner === 'allied' && b.lon < 162 && b.lat > -12 && b.lat < 0);
/** and those the calendar goes on supplying, and the staff leaves to it: Alaska too, where he may send more */
export const outside = b => theirs(b) || b.lat > 48;
/** the dated growth of our garrisons and squadrons in the real year, which is the staff's plan: [{ base, k, t, n }], n: the men (in points) or planes that are to be there by then. bases: as they were in January */
export function planOf(bases, reinforcements, tOf) {
  const out = [], sum = {};
  for (const b of bases) if (!outside(b)) for (const c of b.changes || []) if ((c.owner === 'us' || c.owner === 'allied') && c.garrison) out.push({ base: b.id, k: 'troops', t: tOf(c.date), n: c.garrison });
  const K = { fighter: 'fighters', bomber: 'bombers', dive: 'bombers' };
  for (const r of reinforcements) { const b = r.side === 'us' && r.kind === 'landAir' && K[r.type] && bases.find(x => x.id === r.arrives); if (!b || outside(b) || /aggregate/.test(r.name)) continue; const k = K[r.type], id = b.id + k; out.push({ base: b.id, k, t: tOf(r.date), n: sum[id] = (sum[id] ?? hasOf(b, k)) + r.count }); }
  return out.sort((a, b) => a.t - b.t);
}
/** what is there of a kind: points of garrison, planes, batteries that came later */
export const hasOf = (b, k) => k === 'troops' ? b.garrison || 0 : k === 'fighters' ? b.air.fighter || 0 : k === 'bombers' ? (b.air.bomber || 0) + (b.air.dive || 0) : b.aa || 0;
const cl = (x, a, b) => Math.max(a, Math.min(b, x));
/** why a unit cannot be used there, or null. due: the units already on their way to it */
export function refuses(b, u, due) {
  const k = u.k, n = due.filter(x => x.k === k).length; if (u.k === 'troops') return Math.ceil(b.garrison || 0) + n >= FP.garrison ? `${b.short} has all the troops it can use` : null;
  if (u.k === 'flak') return b.plots ? `${b.short} gets its flak from the Seabees` : hasOf(b, k) + n >= FP.flak ? `${b.short} has all the flak it can use` : !b.airfield && !b.port ? `there is nothing at ${b.short} to guard yet` : null;
  if (!b.airfield) return `${b.short} has no airfield`; if (b.strip === false) return `${b.short} has only seaplanes, no runway`; if (u.a === 'bomber' && (b.plots ? !heavies(b) : b.airfield < FP.runway)) return `the runway at ${b.short} is too short for heavy bombers`;
  return landPlanes(b.air) + due.reduce((a, x) => a + (x.k === 'fighters' || x.k === 'bombers' ? x.n : 0), 0) + u.n > parks(b.airfield) ? `the field at ${b.short} is full` : null;
}
/** what a place is worth to send a unit to, in parts. s: { from: the depot, due: units on their way there, plan: what the staff's plan wants there of this kind and has not got,
    front: miles to the nearest Japanese base, bombers: theirs believed in reach, hit: bombed this month, threat: a landing dated or in progress there (0 to 1), targets: their bases in reach of these bombers } */
export function forceValue(b, u, s) {
  const w = FP.worth, k = u.k, n = s.due.filter(x => x.k === k).length + (k === 'troops' || k === 'flak' ? hasOf(b, k) : hasOf(b, k) / full(u));
  const use = ((b.airfield || 0) + (b.port || 0)) / 8, men = (b.garrison || 0) + s.due.filter(x => x.k === 'troops').length + (k === 'troops' ? 1 : 0);
  const parts = { plan: w.plan * Math.min(1, s.plan), front: w.front * cl(1 - s.front / FP.near, 0, 1) * Math.min(1, use * 2), place: w.place * use, thin: s.front < FP.close ? -w.thin * Math.max(0, FP.few - men) : 0, threat: w.threat[k] * s.threat, raids: w.raids[k] * Math.min(1.5, s.bombers / FP.bombers), hit: s.hit ? w.hit[k] : 0, targets: w.targets[k] * Math.min(1, s.targets / 3), has: -w.has[k] * n, trip: -w.trip * daysTo(s.from, b, k) };
  return { b, parts, score: Object.values(parts).reduce((a, x) => a + x, 0) };
}
/** troops go ashore one shipload after another, as fast as the port takes them: sets `eta` of each. L: the units of troops on their way to b, each with `sea`, the minute it could be there */
export function queue(b, L) { let free = b.landT == null ? -1e9 : b.landT + FP.unload[b.port || 0] * 1440; for (const u of L.sort((x, y) => x.sea - y.sea)) { u.eta = Math.max(u.sea, free); free = u.eta + FP.unload[b.port || 0] * 1440; } }
export const daysTo = (from, b, k) => k === 'troops' || k === 'flak' ? tripDays(from, b) : FP.fly;

/* ---------------- would it hold? ---------------- */
/** the chance that a place of ours beats off a landing: the same one for every place (FP.landing), so that a man, a fighter or a bomber more never makes it look weaker; with as many carriers as HYPO has counted
    when one is dated. o: { def: garrison, fighters, field: bombers that can help, bombed, hungry, cv } */
export function holds(o) { return o.def <= 0 ? 0 : 1 - odds(FP.landing.men, o.def, skyOf({ attAir: CV * (o.cv ?? FP.landing.cv), defCover: o.fighters, defField: o.field, bombed: o.bombed, hungry: o.hungry })); }
export const levelOf = p => p < FP.level[0] ? 0 : p < FP.level[1] ? 1 : 2;
