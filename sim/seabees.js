// Point Luck: the Seabees. Pure arithmetic of building up a base: how long a step takes, how far a place can
// be built, what is built first, and what a place is worth to build at. The engine holds the crews.
import { gdist } from './geo.js';

export const KINDS = ['airfield', 'port', 'fuel'], WHAT = { airfield: 'airfield', port: 'port', fuel: 'fuel tanks', ramp: 'seaplane ramp', radar: 'radar', flak: 'flak' };
/* the Seabees are three crews from the first day on, and any of them works anywhere at once (the owner's choice: nothing to move about and nothing to wait for).
   In fact the first battalion came on 17 February 1942, contractors and Army engineers built before that, and some twenty battalions were out by the end of the year (docs/SOURCES.md) */
export const CREWS = 3;
export const SB = {
  days: { airfield: [0, 7, 13, 40, 60, 90], port: [0, 12, 20, 40, 70, 110], fuel: [0, 8, 20, 40, 60, 80], ramp: [0, 25] }, // one battalion's work to raise a place TO this rating
  worth: { airfield: [0, 3, 3, 2, 1.5, 1], port: [0, 1, 1.5, 3, 1.5, 1], fuel: [0, 1, 3, 1.5, 1, 1], ramp: [0, 1], radar: [0, 1.6], flak: [0, 1.2, 1] },     // what that step is for: a strip for bombers (2), an anchorage (3) and tanks (2) that can serve a task force, then the rest
  slow: 60,          // days of work that take one point off a step's worth
  most: 2, two: 1.7, // battalions one place can use, and the pace of two against one
  half: 0.5, back: 3, // pace on a damaged base (nothing is built on one out of action or fought over); days a raid sets the work back, x its damage
  load: 2, knots: 11, route: 1.2, // days to load and unload, speed of the transports, how much longer the way is than the straight line
  lead: 12, soon: 21, late: 7, // days in hand the staff allows for raids; days further ahead it looks when a crew stands before it; days late at which it sends a second crew
  site: { priority: 1, front: 1.2, near: 2500, danger: 1, bombers: 60, thin: 0.8, men: 2.5, close: 900 }, // siteValue; thin: a point of garrison short of `men` at a place within `close` miles of them (we would be building for Japan)
};
/** the flak: a battery of four 90-mm guns, with its men, reaches the Pacific every so often from the spring on (that they come is sourced, docs/SOURCES.md; how many is the game's) */
export const GUNS = { from: '1942-04-01', every: 14, most: 3, men: 'battery', worth: { front: 1.5, bombers: 1.2, hit: 1, place: 2, has: 1.3, trip: 0.05 } };
/** what a place is worth to send them to: how near the enemy is, his bombers in reach (believed), whether it has been bombed this month, what there is to guard, what it has. s: { from, front, bombers, hit } */
export const gunValue = (b, s) => { const w = GUNS.worth; return w.front * cl(1 - s.front / SB.site.near, 0, 1) + w.bombers * Math.min(1.5, s.bombers / SB.site.bombers) + (s.hit ? w.hit : 0) + w.place * ((b.airfield || 0) + (b.port || 0)) / 8 - w.has * ((b.aa || 0) + (s.due || 0)) - w.trip * tripDays(s.from, b); };
const cl = (x, a, b) => Math.max(a, Math.min(b, x));
/* ---------------- sites: a base he builds himself. Each site is one kind of thing at its own place, built and then built further in steps, by one battalion at a time ---------------- */
/** the steps. k: the kind of site (airfield, port and fuel raise that rating of the base by one: battles know nothing of sites); days: one battalion's (docs/SOURCES.md); act: the order on its key; name, get: what he is told; short: in a line of news */
export const BUILD = {
  runway: { k: 'airfield', days: 25, act: 'Lay the runway', name: 'Runway', get: '18 fighters', done: 'the runway is in use' },
  shelters: { k: 'airfield', days: 45, act: 'Build shelters', name: 'Shelters and taxiways', get: 'Room for {n} planes, few lost on the ground', done: 'the planes have shelters and taxiways' },
  bomber: { k: 'airfield', days: 90, act: 'Build the bomber field', name: 'Bomber field', get: 'Longer runway and hangars: heavy bombers', done: 'the field can take heavy bombers' },
  wharf: { k: 'port', days: 30, act: 'Build the wharf', name: 'Wharf', get: 'More supplies, faster building', done: 'the new wharf is in use' },
  tanks: { k: 'fuel', days: 30, act: 'Build fuel tanks', name: 'Fuel tanks', get: 'Task forces can refuel here', done: 'task forces can refuel here now' },
  farm: { k: 'fuel', days: 70, act: 'Build the tank farm', name: 'Tank farm', get: 'Refuels twice as fast, stores last longer', done: 'the tank farm is full' },
  ramp: { k: 'ramp', days: 25, act: 'Build the ramp', name: 'Seaplane ramp', get: '6 patrol planes', done: 'the seaplane base is in use' },
  radar: { k: 'radar', days: 8, act: 'Set up the radar', name: 'Radar', get: 'Warning before a raid', done: 'the radar is watching the sky' },
  battery: { k: 'flak', days: 5, act: 'Build flak', name: 'Flak battery', get: 'A battery of heavy flak: more raiders shot down', done: '4 new flak guns are in place' },
  batteries: { k: 'flak', days: 10, act: 'Build more flak', name: 'Two more batteries', get: 'Three batteries: raiders lose about twice as many', done: '8 new flak guns are in place' },
};
/** the sites of a base: k: the kind, at: lat, lon, steps: what is built there in turn, has: what was there in January. fields: the airfields of land/terrain.json that are this site. d: the way to the water, len: a wharf's length in tens of metres.
 *  The airfields are where they were (Pekoa, the nearest of Santo's to the town; Eastern Island), Midway's flying boats too. INFERRED: the rest, on open level ground by the town (docs/SOURCES.md) */
export const PLOTS = {
  espiritu_santo: [
    { id: 'field', k: 'airfield', n: 'Airfield', at: [-15.50594, 167.22052], fields: ['Pekoa'], steps: ['runway', 'shelters', 'bomber'] },
    { id: 'wharf', k: 'port', n: 'Wharf', at: [-15.51561, 167.17505], d: .54, len: 14, steps: ['wharf'] },
    { id: 'fuel', k: 'fuel', n: 'Fuel tanks', at: [-15.5124, 167.1758], steps: ['tanks', 'farm'] },
    { id: 'ramp', k: 'ramp', n: 'Seaplanes', at: [-15.51545, 167.1795], d: 1.57, steps: ['ramp'] },
    { id: 'radar', k: 'radar', n: 'Radar', at: [-15.51024, 167.16768], steps: ['radar'] },
    { id: 'flak', k: 'flak', n: 'Flak', at: [-15.5095, 167.2185], steps: ['battery', 'batteries'] },
  ],
  midway: [
    { id: 'field', k: 'airfield', n: 'Airfield', at: [28.21122, -177.33299], fields: ['Eastern Island', 'Eastern Island cross'], has: ['runway', 'bomber'], steps: ['shelters'] },
    { id: 'wharf', k: 'port', n: 'Wharf', at: [28.20965, -177.365], d: -1.571, len: 9, steps: ['wharf'] },
    { id: 'fuel', k: 'fuel', n: 'Fuel tanks', at: [28.21173, -177.36968], has: ['tanks'], steps: ['farm'] },
    { id: 'ramp', k: 'ramp', n: 'Seaplanes', at: [28.2118, -177.3683], d: .2, has: ['ramp'], steps: [] },
    { id: 'radar', k: 'radar', n: 'Radar', at: [28.2125, -177.374], steps: ['radar'] },
    { id: 'flak', k: 'flak', n: 'Flak', at: [28.2141, -177.3722], steps: ['battery', 'batteries'] },
  ],
};
/** what stands on a site: [step, ...], in the order it was built; b.built: how many of its steps are done */
export const stood = (b, p) => [...(p.has || []), ...p.steps.slice(0, b.built?.[p.id] || 0)];
/** does the base have it? (a step of BUILD) */
export const got = (b, step) => !!b.plots?.some(p => stood(b, p).includes(step));
/** the step that comes next on a site, or is being built there; none when it is finished */
export const nextStep = (b, p) => p.steps[b.built?.[p.id] || 0] || null;
/** the site that would take a kind of work today */
export const plotFor = (b, k) => b.plots?.find(p => p.k === k && nextStep(b, p) && !b.jobs?.some(j => j.p === p.id)) || null;
/** can heavy bombers use its airfield? (how many planes it has room for: parks() in sim/combat.js) */
export const heavies = b => b.plots ? got(b, 'bomber') : (b.airfield || 0) >= 2;
/** what the next step of a rating is called, by the rating it has (a base without sites) */
const NEXT = { airfield: ['airstrip', 'bomber field', 'shelters and taxiways', 'second runway', 'major air base'], port: ['jetty', 'wharf', 'harbor works', 'bigger harbor', 'naval base'], fuel: ['fuel dump', 'fuel tanks', 'tank farm', 'bigger tank farm', 'naval fuel depot'] };
export const stepName = (b, k, has = b[k] || 0) => NEXT[k] ? NEXT[k][Math.min(4, has)] : WHAT[k];
/** the 90-mm batteries (b.aa) that stand on a flak site with so many steps done: the only way such a base gets any */
export const DUG = [0, 1, 3];
/** what is built, brought into line with the ratings (they may have grown another way: a save from before there were sites, a base taken back); b.shelter is what battles ask for (P.base.shelter in sim/combat.js) */
export function fitPlots(b, jan = b.jan) { b.built ||= {}; b.jobs ||= []; for (const p of b.plots) { if (KINDS.includes(p.k)) b.built[p.id] = cl(Math.max(b.built[p.id] || 0, (b[p.k] || 0) - (jan?.[p.k] || 0)), 0, p.steps.length); if (p.k === 'flak') { b.built[p.id] = Math.max(b.built[p.id] || 0, b.aa >= 3 ? 2 : b.aa ? 1 : 0); b.aa = Math.max(b.aa || 0, DUG[b.built[p.id]]); } if (!nextStep(b, p)) b.jobs = b.jobs.filter(j => j.p !== p.id); } b.shelter = got(b, 'shelters'); }
/** a save with the nine plots there were before (b.built: { plot: kind }, jobs with a kind): everything of one kind goes to the site of that kind, work in hand keeps its share. Returns the ids of the battalions left with nothing to do */
export function oldPlots(b) {
  const was = b.built || {}, J = b.jobs || [], loose = []; if (![...Object.values(was), ...J.map(j => j.k)].some(k => typeof k === 'string')) return loose; const L = Object.values(was), DAYS = { airfield: 20, port: 30, ramp: 12, radar: 8, fuel: 20, guns: 5 }, site = k => k === 'guns' ? 'flak' : k;
  b.built = {}; b.jobs = []; b.part = {}; delete b.upT; for (const p of b.plots) b.built[p.id] = Math.min(p.steps.length, L.filter(k => site(k) === p.k).length);
  for (const { k, ...j } of J) { const p = plotFor(b, site(k)); if (p) b.jobs.push({ ...j, p: p.id, d: Math.min(1, j.d / DAYS[k]) * BUILD[nextStep(b, p)].days }); else if (j.u) loose.push(j.u); }
  return loose;
}

/** as far as a place can be built in 1942: two steps of airfield and tanks and one of port beyond January, never past the second class, or whatever it did become that year */
export function topOf(b) {
  const best = k => Math.max(b[k] || 0, ...(b.changes || []).map(c => c[k] || 0)), a = b.airfield || 0, p = b.port || 0, f = b.fuel || 0;
  if (b.plots) { const n = k => b.plots.filter(q => q.k === k).reduce((s, q) => s + q.steps.length, 0); return { airfield: a + n('airfield'), port: p + n('port'), fuel: f + n('fuel') }; }
  return { airfield: b.strip === false ? 0 : Math.max(best('airfield'), Math.min(4, a + 2)), ...(b.seaplanes ? { ramp: 1 } : {}), port: Math.max(best('port'), p ? Math.min(4, p + 1) : 1), fuel: Math.max(best('fuel'), Math.min(4, f + 2)) };
}
/** what can be built at a base without sites of its own. A place offers only what its ground has room for (1942.json): "strip": false, no runway anywhere on it; "seaplanes": a seaplane base, whose ramp brings six patrol planes */
export const kindsOf = b => [...KINDS.filter(k => k !== 'airfield' || b.strip !== false), ...(b.seaplanes ? ['ramp'] : [])];
/** the dated growth of our own bases, which is the staff's plan: [{ base, t, want: { airfield, port, fuel } }] by date */
export const planOf = (bases, tOf) => bases.flatMap(b => (b.changes || []).filter(c => c.owner === 'us' || c.owner === 'allied').map(c => ({ base: b.id, t: tOf(c.date), want: Object.fromEntries(KINDS.filter(k => c[k] != null).map(k => [k, c[k]])) }))).filter(x => Object.keys(x.want).length).sort((a, b) => a.t - b.t);
/** the kinds of work still open at a place under a job: { want } a list of ratings, { only } one kind to its limit, or anything it can take */
export const openAt = (b, job) => b.plots ? [...KINDS, 'radar', 'ramp', 'flak'].filter(k => plotFor(b, k) && (job?.want ? rated(b, k) < (job.want[k] ?? 0) : !job?.only || job.only === k)) : kindsOf(b).filter(k => (b[k] || 0) < (job?.want ? job.want[k] ?? 0 : job?.only && job.only !== k ? 0 : b.top[k]));
/** its rating of a kind; a ramp or a radar is there or not */
export const rated = (b, k) => { if (KINDS.includes(k) || !b.plots) return b[k] || 0; const p = b.plots?.find(p => p.k === k); return p ? stood(b, p).length : 0; };
export const stepDays = (b, k) => { if (!b.plots) return SB.days[k][(b[k] || 0) + 1]; const p = b.plots.find(p => p.k === k), q = p && nextStep(b, p); return q ? BUILD[q].days : 99; };
const stepWorth = (b, k) => SB.worth[k][rated(b, k) + 1] - stepDays(b, k) / SB.slow;
/** what is built next: the work in hand, else the most useful step for its days */
export function nextKind(b, job, now) { const L = openAt(b, job); return L.includes(now) ? now : L.sort((x, y) => stepWorth(b, y) - stepWorth(b, x))[0] || null; }
/** each wharf built brings the stores for the next piece of work a quarter faster */
const wharves = b => b.plots ? 1 + .25 * (b.built?.wharf || 0) : 1;
export const pace = (b, n) => n < 1 || b.fight || (b.dmg || 0) >= 2 ? 0 : (n > 1 ? SB.two : 1) * wharves(b) * (b.dmg ? SB.half : 1);
/** one battalion's days of work to do all of a job */
export const jobDays = (b, want, done = {}) => b.plots ? b.plots.reduce((a, p) => { for (let i = b.built[p.id] || 0, n = rated(b, p.k); n < (want[p.k] || 0) && p.steps[i]; i++, n++) a += BUILD[p.steps[i]].days; return a; }, 0) : kindsOf(b).reduce((a, k) => { for (let n = (b[k] || 0) + 1; n <= (want[k] || 0); n++) a += SB.days[k][n]; return a - ((b[k] || 0) < (want[k] || 0) ? done[k] || 0 : 0); }, 0);
/** a transport's way: the flak comes from Pearl Harbor */
export const tripDays = (a, b) => a === b ? 0 : SB.load + gdist(a, b) * SB.route / SB.knots / 24;
/** what a place is worth to build at, in parts. s: { priority: a standing order covers it, front: miles to the nearest Japanese base, bombers: theirs believed in reach }; the garrison is our own */
export function siteValue(b, s) {
  const k = nextKind(b), p = k ? { step: stepWorth(b, k), priority: s.priority ? SB.site.priority : 0, front: SB.site.front * cl(1 - s.front / SB.site.near, 0, 1), danger: -SB.site.danger * Math.min(2, s.bombers / SB.site.bombers), thin: s.front < SB.site.close ? -SB.site.thin * Math.max(0, SB.site.men - (b.garrison || 0)) : 0 } : { step: -9 };
  return { b, k, parts: p, score: Object.values(p).reduce((a, x) => a + x, 0) };
}
