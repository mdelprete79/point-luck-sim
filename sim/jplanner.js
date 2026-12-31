// Point Luck: the Japanese operational planner (restructure step 6).
// Small and deterministic: no search, no learning. Each week (or after a major event) the staff scores a short list
// of candidate operations, picks what it can man, assigns groups to roles and writes dated legs for them.
// It starts on the real 1942 plan (a strong head start inside each historical window) and improvises as events diverge.
//
// ─── INTERFACE ───────────────────────────────────────────────────────────────────────────────────────────────
//   import { makePlanner, PLANNED_BASES } from './sim/jplanner.js';
//   const planner = makePlanner({ rnd, tOf, bases: DATA.bases, templates: DATA.jp_operations, historical: ITIN });
//   planner.events(evt)            queue an event (below); the next tick replans
//   const out = planner.tick(world) call once a game day (cheap); replans every WEIGHTS.replan days or after an event
//   planner.save() / planner.load(s)  plain JSON state for the save file
//
//   out.itineraries  { groupId: legs }  ONLY groups whose plan changed this tick. Replace g.itin with mkItin-style legs
//                    and set g.leg = 0. Legs are in the shape jpAI follows: { to: baseId | [lat, lon], dep, arr,
//                    strike?, warn?, away? } with dep/arr 'YYYY-MM-DDTHH', plus op/role tags jpAI can ignore. Legs that
//                    are already over are dropped; the first leg may be the one the group is sailing now.
//   out.landings     [{ id, base, t, opId, kind: 'occupy'|'reinforce', from }] every landing still planned, t in game
//                    minutes. Sail an invasion force so it arrives at t (from = suggested port). A landing that
//                    disappears from the list before it happens is cancelled: turn its force back.
//   out.operations   [{ id, code, name, state: 'planned'|'active'|'postponed'|'cancelled', D, groups: {gid: role},
//                    landings, confidence 0..1, score, why, revealed }] for HYPO. `revealed` holds only what traffic
//                    analysis has broken so far, in order: code (op code + target designator), objective, dates, forces.
//   out.log          new decision lines [{ t, op, what, text }] (planned, active, postponed, cancelled, done, failed...)
//
// ─── WHAT THE ENGINE PROVIDES EACH TICK (world, read only, plain data) ─────────────────────────────────────────
//   world.t        game minutes (tOf scale)
//   world.groups   [{ id, lat, lon, atSea (not moored at a base), state ('itin'|'retire'|...), away,
//                     carriers: [{ n, type 'CV'|'CVL', dmg 0 ok | 1 damaged | 2 sunk, ac, ac0 (full air group) }] }]
//                  Only ids in GROUPS are planned; invasion forces and others are ignored.
//   world.bases    { baseId: { owner: 'jp'|'us'|'allied'|'neutral', expect?, fight?, seen?: { airfield, port, works, fighters, bombers } } } seen: what naval
//                  intelligence reports of a base of ours: its ratings, the construction battalions at work there and the planes on it
//   world.intel    { sightings: [{ lat, lon, t, err, cv }] } what JAPAN believes: its scouts' and flying boats'
//                  reports of US forces (position with error, age, carriers reported). Never ground truth.
// ─── EVENTS (planner.events) ──────────────────────────────────────────────────────────────────────────────────
//   { type: 'raid', base, lat?, lon?, cv? }        US carrier raid on a Japanese base (starts a hunt and a cover)
//   { type: 'carriers_hit', group }                 Japanese carriers sunk or damaged (world shows the details)
//   { type: 'battle', usClaimed, lat, lon, cv? }    a carrier battle as Japan saw it: US carriers it claims sunk
//   { type: 'base_lost', base }                     (also detected from world.bases)
//   { type: 'landed' | 'landing_failed', base, opId }
//   { type: 'sighting', lat, lon, cv, err }         optional; same as an entry in world.intel.sightings
// ─── INTEGRATION ──────────────────────────────────────────────────────────────────────────────────────────────
//   ITIN: only the planner reads it now (background legs). Groups start with empty itineraries; the first tick fills them.
//   Timeline: skip ownership flips to 'jp' for PLANNED_BASES (landings come from out.landings instead) and apply
//   attribute-only upgrades (airfield, port...) for those bases only while Japan actually holds them.
//   scheduleInvasions: iterate out.landings (sail when t - transit is within a day; key on landing.id); invasionArrived
//   and the turn-back branch report 'landed' / 'landing_failed'; kind 'reinforce' delivers troops and never flips owner.
//   hypoWarnings: drive HYPO from out.operations[].revealed (code → objective → dates → forces) instead of reading legs.

import { gdist } from './geo.js';
import { forceFor, odds } from './ground.js';
const DAY = 1440, HOUR = 60;

/* ─── tuning: every weight in one place ─── */
export const WEIGHTS = {
  accept: 3,        // minimum score to run an operation
  hist: 4,          // head start for the historical plan inside its window...
  histFade: 21,     // ...fading with this many days outside it
  inertia: 1.5,     // keeps an accepted plan stable week to week
  active: 6,        // an operation under way is dropped only by an adapt rule
  fail: 2.5,        // per landing turned back
  threat: 1.5,      // per believed US carrier near the objective beyond what our carriers can take on
  adv: 1.2,         // per doubling of our carrier strength over the believed US strength
  jitter: 0.8,      // seeded noise
  horizon: 45,      // days ahead the staff plans
  replan: 7,        // days between routine replans
  background: 7,    // score of a historical background commitment; only reactions that beat it may pre-empt it
  postpone: 21, retry: 14, // days an operation slips when postponed / after a failed landing
  rest: 7,          // days a reaction must leave free before a group's next planned operation
  thin: 4.5,        // off for a place of its own choosing where the landing might fail (x the chance): so a base that is seen to be stripped draws one
  ground: 4,        // off for a landing the staff doubts it can win ashore (x the chance of losing)
  own: 26, reach: 750, // an operation of the staff's own making: days to prepare it, miles from an airfield we hold
  built: 0.25, works: 0.3, // what a US base is worth to raid or take beyond January, by what is reported of it: a point of airfield or port gained since, a construction battalion at work
  air: 0.5, airF: 36, airB: 18, airR: 300, airMost: 3, // planes believed on US fields within airR miles of an objective weigh like carriers near it: so much of one for every airF fighters and for every airB bombers
  airMore: [0.3, 0.6], airLead: 14, // so much of it, beyond what the plan was drawn up against, and the landing does not go in without a carrier; so much, and it takes one carrier more; days of getting them together for each whole one
  lifts: 3,         // landing operations that can overlap (transport shipping)
  stay: 10,         // days past the plan that covering forces stay off a landing still being fought for
  speed: 14, route: 1.25, // knots and routing factor for leg timing
};
export const HYPO = { rate: 0.3, lag: 2, stages: ['code', 'objective', 'dates', 'forces'] }; // per day at full confidence
// personality: Yamamoto (Combined Fleet) wants the decisive battle; the Navy General Staff wants the south and the perimeter
export const DOCTRINE = {
  yamamoto: { decisive: 1.4, south: 0.8, perimeter: 0.7, reaction: 1.2, line: 0.9 },
  ngs: { decisive: 0.6, south: 1.3, perimeter: 1.2, reaction: 0.9, line: 1.2 },
};
// The staff's strategy: a few aims with weights that move slowly with events. Every operation, raid and probe serves one
// of them and is scored by how much the staff now cares about it, so what Japan does follows what it is trying to do.
export const AIMS = {
  names: { south: 'the southern advance', line: 'the line to Australia', decisive: 'drawing out the US carriers', perimeter: 'holding the perimeter' },
  // the 1942 plan as it stood: take the south, then the decisive battle, then cut the line; hold what was won throughout
  phases: [['1942-01-01', { south: 0.55, perimeter: 0.3, decisive: 0.1, line: 0.05 }], ['1942-03-15', { south: 0.45, decisive: 0.25, line: 0.15, perimeter: 0.15 }],
    ['1942-04-20', { decisive: 0.45, south: 0.25, line: 0.15, perimeter: 0.15 }], ['1942-06-10', { line: 0.4, perimeter: 0.3, south: 0.2, decisive: 0.1 }],
    ['1942-08-10', { perimeter: 0.45, decisive: 0.3, line: 0.15, south: 0.1 }]],
  smooth: 0.35,       // share of the way to the new target each replan (about weekly): strategy turns slowly
  raid: 0.08, raidMax: 0.3, // per US carrier raid on our bases in the last 30 days, toward holding the perimeter
  landRaid: 0.25,     // a raid by land bombers counts this much of one: a nuisance to be met with fighters, not a fleet to be hunted
  quiet: 0.3,         // the US carriers stay away: toward the line to Australia, and half as much toward the decisive battle (take what they must come out for)
  loss: 0.25,         // per unit of caution (carriers lost), toward the perimeter and away from the decisive battle
  claim: 0.1,         // per US carrier claimed sunk in the last 60 days, toward the decisive battle and the line
  bigOp: 0.8,         // a major operation's value is scaled by 0.8 + this x its aim's weight
  probe: 4,           // a probe's value is scaled by 0.5 + this x its aim's weight
  probeGap: 6,        // days between probes (submarines and flying boats are few)
  recon: 1.5,         // a probe that scouts ahead of a planned operation with the same aim
};
// Probes: small actions a submarine, a flying boat or a bomber group can carry out, each for a stated aim. No forces are
// planned for them (the engine carries them out); they are chosen like operations, by score, never at random.
//   act: 'shell' (a submarine surfaces and shells the place), 'flyingboat' (a night raid by two or three flying boats),
//   'airraid' (land bombers from `from`), 'reinforce' (fighters, bombers and patrol planes moved into one of our bases)
export const PROBES = [
  { id: 'sub_midway', act: 'shell', target: 'midway', aim: 'perimeter', value: 2.4, repeat: 21, recon: true, why: 'to keep watch on Midway' },
  { id: 'sub_johnston', act: 'shell', target: 'johnston', aim: 'perimeter', value: 2.3, repeat: 28, why: 'to keep the US outposts off balance' },
  { id: 'sub_palmyra', act: 'shell', target: 'palmyra', aim: 'perimeter', value: 2.1, repeat: 30, why: 'to keep the US outposts off balance' },
  { id: 'sub_samoa', act: 'shell', target: 'samoa', aim: 'line', value: 2.4, repeat: 28, recon: true, why: 'against the line to Australia' },
  { id: 'sub_suva', act: 'shell', target: 'suva', aim: 'line', value: 2, repeat: 30, recon: true, why: 'against the line to Australia' },
  { id: 'sub_canton', act: 'shell', target: 'canton', aim: 'line', value: 1.8, repeat: 30, why: 'against the line to Australia' },
  { id: 'fb_johnston', act: 'flyingboat', from: 'wotje', target: 'johnston', aim: 'decisive', value: 2.2, repeat: 21, recon: true, needs: { own: ['wotje'] }, why: 'to scout toward Hawaii' },
  { id: 'k_pearl', act: 'flyingboat', from: 'wotje', target: 'pearl', aim: 'decisive', value: 2.6, repeat: 45, recon: true, needs: { own: ['wotje'] }, why: 'to see what is in Pearl Harbor' },
  { id: 'fb_canton', act: 'flyingboat', from: 'makin', target: 'canton', aim: 'line', value: 1.8, repeat: 21, needs: { own: ['makin'] }, why: 'against the line to Australia' },
  { id: 'fb_noumea', act: 'flyingboat', from: 'tulagi', target: 'noumea', aim: 'line', value: 2.2, repeat: 21, recon: true, needs: { own: ['tulagi'] }, why: 'to scout New Caledonia' },
  { id: 'air_moresby', act: 'airraid', from: 'rabaul', target: 'port_moresby', aim: 'south', value: 2.2, repeat: 10, needs: { own: ['rabaul'] }, why: 'to wear down Port Moresby' },
].map(p => ({ ...p, kind: 'probe', tag: p.aim, code: p.id.toUpperCase(), name: p.why, lead: p.act === 'shell' ? 5 : 2, D: null, anchor: p.target, landings: [], roles: [] }));
export const INFLUENCE = { raidHome: 0.15, raidTruk: 0.1, heavyLoss: 0.15 }; // shifts toward yamamoto / ngs
const HOME = ['kure', 'yokosuka', 'sasebo', 'ominato'];
export const BELIEF = { // what Japan thinks the US has: expected carriers minus what it claims to have sunk
  usCarriers: [['1942-01-01', 4], ['1942-04-18', 5], ['1942-07-01', 6], ['1942-12-01', 7]], // Hornet seen at Tokyo; Wasp expected from the Atlantic; new construction late in the year
  floor: 1.5, sightingDays: 4, near: 600, caution: 0.4, cautionDecay: 0.9, // caution per own fleet carrier lost, decay per 30 days
  quiet: [30, 90], quietCut: 0.5, // no US carrier seen anywhere for this many days (from, to): the staff stops counting up to this share of them. A fleet kept in harbour is no threat
};
export const GROUPS = { // reserve groups are used only where an operation names them
  // upkeep: what it costs in fuel and stores to keep her far from home (BASING); without it a group has a station of its own and does not move its base:
  // the old battleships never left home waters in 1942, the 4th Fleet belonged to the islands, the 5th to the north
  cd1: { cv: true, upkeep: 1 }, cd2: { cv: true, upkeep: 1 }, cd5: { cv: true, upkeep: 0.9 }, cd4: { cv: true, upkeep: 0.7 }, shoho: { cv: true, upkeep: 0.6 },
  flag: { reserve: true, upkeep: 2.6 }, main_body: { reserve: true }, southern_main: { upkeep: 1.2 }, third_fleet: { reserve: true, upkeep: 1 }, fourth_fleet: {}, fifth_fleet: {},
};
// Where a group with nothing planned makes its home. Every week each major port is weighed: how near it lies to the war (the staff's aims, landings planned and being
// fought for, raids, US carriers seen), what it costs to keep ships there, and how safe it is. No dates: in 1942 the fleet went to Truk when Guadalcanal was
// invaded, and here it goes when, and if, the war gives it a reason to
export const BASING = {
  reach: 3000,      // miles: a port this far from a place is of no use to it
  aims: 2, at: { south: 'rabaul', line: 'suva', decisive: 'midway', perimeter: 'kwajalein' }, // the staff's aims, and where each would be fought out
  fight: 1.6, plan: 0.7, raid: 0.7, landRaid: 0.2, seen: 0.4, seenMax: 1.2, // a landing being fought for, one planned, a raid by carriers or bombers this month, a US carrier seen
  small: 1.2,       // a port below the first class: no room, tanks or repair ship for a fleet (Kwajalein and Rabaul served squadrons, Truk the fleet)
  haul: 1900,       // miles from home at which the full upkeep is paid
  struck: 1.5, struckLand: 0.4, field: 0.8, fieldAt: 700, // danger: raids on the port itself, an airfield in US hands within bomber range
  shun: 2,          // danger from raids at which operations gather somewhere else: two carrier raids in a few weeks
  trip: 0.3,        // per thousand miles to get there
  move: 0.5,        // how much better another port must be before a group shifts
  stay: 14,         // days in port before it is asked again
  taste: 0.5,       // each campaign's own leanings, fixed at its start
};
// Southern advance, Darwin and the Indian Ocean stay historical: these groups follow ITIN inside these windows.
export const BACKGROUND = [{ id: 'south', groups: {
  cd1: ['1942-02-01', '1942-04-22'], cd2: ['1942-01-12', '1942-04-22'], cd5: ['1942-03-07', '1942-04-20'],
  cd4: ['1942-01-01', '1942-04-22'], third_fleet: ['1942-01-01', '1942-03-31'], southern_main: ['1942-02-18', '1942-04-10'] } }];
// Planned operations (ids match jp_operations templates, which supply names and historical windows).
// D = historical main day (landing or strike); landings [base, dayOffset, kind]; role off/hold in days from D.
// Designators: AF, AH and RZP are the real ones HYPO broke; the others are game stand-ins.
export const OPS = [
  { id: 'r', code: 'R', des: 'RR', tag: 'south', value: 6, lead: 14, D: '1942-01-23', landings: [['rabaul', 0], ['kavieng', 0]], roles: [
    { role: 'striking', kind: 'cv', prefer: ['cd1', 'cd5'], want: 4, min: 1.5, stage: 'truk', at: [-1.6, 151.6], off: -3, hold: 3, ret: 'truk', strike: 'rabaul' },
    { role: 'cover', prefer: ['fourth_fleet'], stage: 'truk', at: 'rabaul', off: 0, hold: 2, ret: 'truk', optional: true }] },
  { id: 'sr', code: 'SR', des: 'RS', tag: 'south', value: 5, lead: 14, D: '1942-03-08', needs: { own: ['rabaul'] },
    landings: [['lae', 0], ['salamaua', 0], ['finschhafen', 2], ['buka', 22], ['shortland', 23], ['manus', 31]], roles: [
    { role: 'cover', prefer: ['fourth_fleet'], stage: 'rabaul', at: [-7.0, 147.6], off: 0, hold: 2, ret: 'rabaul', optional: true }] },
  { id: 'mo', code: 'MO', des: 'RZP', tag: 'south', value: 7, lead: 21, D: '1942-05-10', needs: { own: ['rabaul'], ownAny: ['lae', 'salamaua'], minAdv: 0 },
    landings: [['tulagi', -7], ['port_moresby', 0]], roles: [
    { role: 'striking', kind: 'cv', prefer: ['cd5', 'cd2', 'cd1'], want: 2, min: 1.5, stage: 'truk', at: [-13.0, 157.5], off: -3, hold: 4, ret: 'truk' },
    { role: 'support', kind: 'cv', prefer: ['shoho'], only: true, want: 0.5, min: 0, stage: 'truk', at: [-10.6, 152.8], off: -3, hold: 4, ret: 'truk' },
    { role: 'cover', prefer: ['fourth_fleet'], stage: 'rabaul', at: [-10.4, 152.6], off: -3, hold: 4, ret: 'rabaul', optional: true }] },
  { id: 'mi', code: 'MI', des: 'AF', tag: 'decisive', value: 8, lead: 30, D: '1942-06-04', needs: { minAdv: 0.5 }, landings: [['midway', 2]], roles: [
    { role: 'striking', kind: 'cv', prefer: ['cd1', 'cd2', 'cd5'], want: 4, min: 3, at: [30.4, -179.2], off: 0, hold: 3, ret: 'kure', strike: 'midway' },
    { role: 'main body', prefer: ['main_body'], at: [32.0, 171.0], off: 1, hold: 1, ret: 'kure', optional: true },
    { role: 'flagship', prefer: ['flag'], at: [31.6, 172.0], off: 1, hold: 1, ret: 'kure', optional: true },
    { role: 'invasion cover', prefer: ['southern_main'], at: [27.5, 172.0], off: 1, hold: 1, ret: 'kure', optional: true }] },
  { id: 'al', code: 'AL', des: 'AO', tag: 'perimeter', value: 4, lead: 21, D: '1942-06-03', link: { op: 'mi', bonus: 3 }, landings: [['kiska', 3], ['attu', 4]], roles: [
    { role: 'striking', kind: 'cv', prefer: ['cd4'], only: true, want: 1.5, min: 0.5, at: [51.5, -168.0], off: 0, hold: 3, ret: 'ominato', strike: 'dutch_harbor' },
    { role: 'northern force', prefer: ['fifth_fleet'], at: 'kiska', off: 3, hold: 3, ret: 'paramushiro', optional: true }] },
  { id: 'fs', code: 'FS', des: 'RXN', tag: 'south', value: 6, lead: 30, D: '1942-07-20', needs: { ownAny: ['tulagi', 'guadalcanal', 'port_moresby'], minAdv: 0.5 },
    landings: [['noumea', 0], ['suva', 14], ['nandi', 14], ['samoa', 28], ['apia', 28]], roles: [
    { role: 'striking', kind: 'cv', prefer: ['cd5', 'cd1', 'cd2', 'cd4'], want: 4, min: 2, stage: 'truk', off: -2, hold: 6, ret: 'truk', strike: 'noumea' },
    { role: 'cover', prefer: ['southern_main'], stage: 'truk', at: 'noumea', off: 0, hold: 4, ret: 'truk', optional: true }] },
  { id: 'rxi_guadalcanal', code: 'RXI', des: 'RXI', tag: 'perimeter', value: 5, lead: 10, D: '1942-07-06', needs: { own: ['tulagi'] }, landings: [['guadalcanal', 0]], roles: [] },
  { id: 'ri', code: 'RI', des: 'RZQ', tag: 'south', value: 3, lead: 14, D: '1942-07-21', needs: { ownAny: ['lae', 'salamaua'], notOwn: ['port_moresby'] }, landings: [['buna', 0]], roles: [] },
  { id: 'ry2', code: 'RY', des: 'RYN', tag: 'perimeter', value: 3, lead: 10, D: '1942-08-29', landings: [['nauru', 0], ['ocean_island', 1], ['abemama', 2], ['tarawa', 17]], roles: [] },
  { id: 'ka', code: 'KA', des: 'RXI', tag: 'decisive', value: 9, lead: 7, D: '1942-08-18', repeat: 14, needs: { lost: ['guadalcanal', 'tulagi'] },
    landings: [['guadalcanal', 0, 'reinforce']], roles: [
    { role: 'striking', kind: 'cv', prefer: ['cd5', 'cd1', 'cd2', 'cd4'], want: 3, min: 0, stage: 'truk', at: [-5.5, 163.5], off: 6, hold: 3, ret: 'truk' },
    { role: 'support', prefer: ['southern_main'], every: 2, stage: 'truk', at: [-7.6, 165.0], off: 6, hold: 3, ret: 'truk', optional: true },
    { role: 'cover', prefer: ['fourth_fleet'], at: 'shortland', off: -1, hold: 3, ret: 'rabaul', optional: true }] },
  // escalation, from the MI variant "strike Pearl/Johnston first" and the Eastern Operation talk after a Midway win
  { id: 'hawaii', code: 'MI-2', des: 'AH', name: 'Eastern Operation (strike Pearl Harbor, take Johnston)', tag: 'decisive', value: 7, lead: 21, needs: { own: ['midway'], minAdv: 1 },
    landings: [['johnston', 2]], roles: [
    { role: 'striking', kind: 'cv', prefer: ['cd1', 'cd2', 'cd5'], want: 4, min: 3, stage: 'midway', at: [25.0, -160.5], off: 0, hold: 2, ret: 'kwajalein', strike: 'pearl' }] },
];
// carrier raids for an aim: a division hits one place and goes home (the Indian Ocean raid pattern, aimed at the US)
OPS.push(
  { id: 'cvraid_line', code: 'RL', des: 'RL', name: 'Carrier raid on the line to Australia', tag: 'line', aim: 'line', value: 4, lead: 14, repeat: 35, minAim: 0.22, needs: { own: ['rabaul'], minAdv: 0 }, landings: [], anchor: 'suva', roles: [
    { role: 'striking', kind: 'cv', prefer: ['cd5', 'cd2', 'cd1', 'cd4'], want: 1, min: 1, stage: 'truk', at: [-15.5, 175.5], off: 0, hold: 2, ret: 'truk', strike: 'suva' }] },
  { id: 'cvraid_midway', code: 'RM', des: 'RM', name: 'Carrier raid on Midway', tag: 'decisive', aim: 'decisive', value: 3.6, lead: 14, repeat: 35, minAim: 0.25, needs: { own: ['wotje'], minAdv: 0.3, notOwn: ['midway'] }, landings: [], anchor: 'midway', roles: [
    { role: 'striking', kind: 'cv', prefer: ['cd2', 'cd1', 'cd5'], want: 1, min: 1, stage: 'kwajalein', at: [25.5, -175.5], off: 0, hold: 2, ret: 'kwajalein', strike: 'midway' }] },
);
OPS.push(...PROBES);
export const REACTIONS = {
  hunt: { name: 'Hunt the US carriers that raided', value: 5, perBase: 0.3, expire: 2, hold: [3, 5], role: { role: 'striking', kind: 'cv', want: 2, min: 0.5, range: 2000, off: 0 } },
  cover: { name: 'Cover', value: 3, perBase: 0.2, expire: 3, hold: [5, 8], ignoreThreat: true, role: { role: 'cover', kind: 'surface', want: 1, range: 1500, off: 0 } },
  reinforce: { name: 'Reinforce the air at', value: 2.4, perRaid: 1, expire: 6 }, // a probe: fighters, bombers and patrol planes moved in
};
const RAID_NEAR = 1000; // nm: raids this close together count as the same campaign against us
export const PLANNED_BASES = new Set(OPS.flatMap(o => o.landings.map(l => l[0]))); // (probes and carrier raids land nobody) // the engine stops taking these from the timeline

/* ─── helpers ─── */
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const cvW = k => k.type === 'CV' ? 1 : k.type === 'CVL' ? 0.5 : 0;
const fit = g => !g || g.state === 'retire' ? 0 : (g.carriers || []).reduce((a, k) => a + (k.dmg === 0 ? cvW(k) * clamp(k.ac0 ? k.ac / k.ac0 : 1, 0.3, 1) : 0), 0);

export function makePlanner({ rnd, tOf, bases, templates = [], historical = {}, weights = {} }) {
  const WT = { ...WEIGHTS, ...weights }, T0 = tOf('1942-01-01');
  const BASE = Object.fromEntries(bases.map(b => [b.id, b])), TPL = Object.fromEntries(templates.map(t => [t.id, t]));
  const DEF = Object.fromEntries(OPS.map(d => [d.id, { ...d, name: d.name || TPL[d.id]?.name || d.id, win: TPL[d.id]?.historical_dates?.map(tOf) }]));
  const dstr = t => new Date(Date.UTC(1942, 0, 1) + (t - T0) * 60000).toISOString().slice(0, 13);
  const P = x => Array.isArray(x) ? { lat: x[0], lon: x[1] } : typeof x === 'string' ? BASE[x] : x;
  const mins = (a, b) => Math.max(12 * HOUR, gdist(P(a), P(b)) * WT.route / WT.speed * HOUR);
  const BG = BACKGROUND.flatMap(bg => Object.entries(bg.groups).map(([gid, [a, b]]) => {
    const legs = (historical[gid] || []).filter(L => tOf(L.dep) >= tOf(a) && tOf(L.dep) < tOf(b) + DAY).map(L => ({ ...L, d: tOf(L.dep), a: tOf(L.arr), bg: bg.id }));
    return legs.length && { gid, bg: true, s: legs[0].d, e: legs.at(-1).a, end: legs.at(-1).to, legs };
  }).filter(Boolean));

  let S = { ops: OPS.map(d => ({ id: d.id, state: 'open', fails: 0, cycle: 0 })), queue: [], dirty: true, next: 0, lastT: null,
    infl: { yamamoto: 0.5, ngs: 0.5 }, claims: 0, caution: 0, aims: null, top: null, aimLog: [], raids: [], claimLog: [], lastProbeT: null, probesOut: [], lostCV: {}, sightings: [], owners: {}, lost: {}, sig: {}, idle: {}, log: [], logged: 0 };
  let W = null, G = {};
  const def = o => o.dyn || DEF[o.id];
  const log = (t, o, what, text) => S.log.push({ t, op: o && o.id, what, text: `${dstr(t).slice(0, 10)} ${o ? def(o).code + ': ' : ''}${text}` });
  const owner = b => W.bases[b]?.owner;
  const expect = b => Math.max(W.bases[b]?.expect ?? BASE[b]?.garrison ?? 1, S.met?.[b] || 0); // the garrison the staff expects: its estimate, or what a landing there ran into

  const rated = b => ((x) => (x.airfield || 0) + (x.port || 0))(W.bases[b]?.seen || BASE[b]), works = b => Math.min(2, W.bases[b]?.seen?.works || 0);
  const growth = b => BASE[b] && owner(b) !== 'jp' ? WT.built * (rated(b) - (BASE[b].airfield || 0) - (BASE[b].port || 0)) + WT.works * works(b) : 0;
  const targetsOf = d => [d.target, ...(d.landings || []).filter(l => l[2] !== 'reinforce').map(l => l[0]), ...(d.roles || []).map(r => r.strike)].filter(Boolean);
  const grew = d => d.own ? 0 /* its value was reckoned from the same reports */ : Math.max(0, ...targetsOf(d).map(growth));

  /* ─── beliefs: only what Japan has seen or claimed ─── */
  const usBelief = t => { let n = 0; for (const [d, v] of BELIEF.usCarriers) if (t >= tOf(d)) n = v; return Math.max(BELIEF.floor, n - S.claims); };
  const sightings = t => [...(W.intel?.sightings || []), ...S.sightings].filter(s => t - s.t < 4 * BELIEF.sightingDays * DAY);
  function threatAt(pt, t) {
    let x = 0; for (const s of sightings(t)) if (gdist(s, pt) < BELIEF.near + (s.err || 0)) x += (s.cv ?? 1) * Math.exp(-(t - s.t) / (BELIEF.sightingDays * DAY));
    return Math.min(usBelief(t), x);
  }
  // land planes near a place, counted as carriers; and of them, what the plan did not know of when it was drawn up (the real operations were planned against January's bases)
  const airAt = pt => Math.min(WT.airMost, bases.reduce((a, b) => { const e = W.bases[b.id]?.seen; return e && gdist(b, pt) < WT.airR ? a + WT.air * ((e.fighters || 0) / WT.airF + (e.bombers || 0) / WT.airB) : a; }, 0));
  const airOver = d => { const id = d.landings?.find(([b, , k]) => k !== 'reinforce' && owner(b) !== 'jp')?.[0] || d.roles?.find(r => r.strike)?.strike; return id ? Math.max(0, airAt(BASE[id]) - (d.own ? 0 : S.air0?.[id] || 0)) : 0; };
  const ownCV = () => W.groups.reduce((a, g) => a + fit(g), 0);
  // how long the US carriers have kept out of sight (0 to 1): nothing seen of them, no raid by them, no battle
  const quiet = t => clamp(((t - (S.lastCV ?? T0)) / DAY - BELIEF.quiet[0]) / (BELIEF.quiet[1] - BELIEF.quiet[0]), 0, 1);
  const advantage = t => Math.log2((ownCV() + 0.5) / ((usBelief(t) * (1 - BELIEF.quietCut * quiet(t)) + 0.5) * (1 + S.caution)));
  function updateBeliefs(t) {
    if (S.lastT != null) S.caution *= BELIEF.cautionDecay ** ((t - S.lastT) / (30 * DAY));
    for (const s of W.intel?.sightings || []) if ((s.cv ?? 0) > 0 && s.t > (S.lastCV ?? T0)) S.lastCV = s.t;
    let fresh = 0;
    for (const g of W.groups) for (const k of g.carriers || []) if (k.dmg >= 2 && !S.lostCV[k.n]) { S.lostCV[k.n] = t; S.caution += BELIEF.caution * cvW(k); fresh += cvW(k); S.dirty = true; }
    if (fresh >= 2) shift('ngs', INFLUENCE.heavyLoss, t, `${fresh} carriers lost: the Naval General Staff's caution gains ground`);
    for (const [b, x] of Object.entries(W.bases)) { // a base we held (or neutral ground) now in US hands counts as lost
      const was = S.owners[b]; if (was && was !== x.owner && (x.owner === 'us' || x.owner === 'allied') && (was === 'jp' || was === 'neutral')) { S.lost[b] = t; S.dirty = true; if (!OPS.some(d => d.needs?.lost?.includes(b))) for (const o of S.ops) if (o.state === 'done' && def(o).landings?.some(l => l[0] === b)) { o.state = 'open'; o.lostBase = true; o.again = (o.again || 0) + 1; log(t, o, 'reopened', `${BASE[b].name} lost`); } }
      S.owners[b] = x.owner;
    }
  }
  function shift(who, d, t, why) { const o = who === 'ngs' ? 'yamamoto' : 'ngs'; S.infl[who] = clamp(S.infl[who] + d, 0.2, 0.8); S.infl[o] = 1 - S.infl[who]; log(t, null, 'doctrine', why); }

  /* ─── strategy: what the staff is trying to do this month ─── */
  const AIMK = ['south', 'line', 'decisive', 'perimeter'];
  const aimOf = d => d.aim || (d.tag === 'reaction' ? 'perimeter' : d.tag);
  function updateAims(t) {
    let base = AIMS.phases[0][1]; for (const [d, w] of AIMS.phases) if (t >= tOf(d)) base = w;
    const tg = { ...base }, why = [];
    const raids = S.raids.filter(r => t - r.t < 30 * DAY), nR = raids.reduce((a, r) => a + (r.land ? AIMS.landRaid : 1), 0);
    if (raids.length) { const x = Math.min(AIMS.raidMax, AIMS.raid * nR); tg.perimeter += x; why.push({ x, text: `${raids.length === 1 ? 'a US raid' : `${raids.length} US raids`} on our bases this month` }); }
    const q = quiet(t); if (q > 0) { const x = AIMS.quiet * q; tg.line += x; tg.decisive += x / 2; why.push({ x, text: `no US carrier seen for ${Math.round((t - (S.lastCV ?? T0)) / DAY / 7)} weeks: press on while they stay away` }); }
    if (raids.some(r => HOME.includes(r.base) || r.base === 'truk')) { tg.decisive += 0.1; why.push({ x: 0.1, text: 'a raid on Truk or the homeland: the US carriers must be destroyed' }); }
    if (S.caution > 0.05) { const x = Math.min(0.3, AIMS.loss * S.caution); tg.perimeter += x; tg.decisive = Math.max(0.02, tg.decisive - x / 2); why.push({ x, text: 'our carrier losses' }); }
    const claims = S.claimLog.filter(c => t - c.t < 60 * DAY).reduce((a, c) => a + c.n, 0);
    if (claims) { tg.decisive += AIMS.claim * claims; tg.line += AIMS.claim * claims / 2; why.push({ x: AIMS.claim * claims, text: `${claims} US carrier${claims > 1 ? 's' : ''} claimed sunk: press the advantage` }); }
    tg.decisive *= 0.6 + 0.8 * S.infl.yamamoto; tg.south *= 0.6 + 0.8 * S.infl.ngs; tg.line *= 0.6 + 0.8 * S.infl.ngs;
    const sum = AIMK.reduce((a, k) => a + tg[k], 0); for (const k of AIMK) tg[k] /= sum;
    const prev = S.aims; S.aims = prev ? Object.fromEntries(AIMK.map(k => [k, prev[k] + (tg[k] - prev[k]) * AIMS.smooth])) : tg;
    const top = AIMK.reduce((a, k) => S.aims[k] > S.aims[a] ? k : a, AIMK[0]);
    if (top !== S.top) {
      const reason = why.sort((a, b) => b.x - a.x)[0]?.text || (base !== AIMS.phases[0][1] ? 'the war plan moves on' : 'the war plan');
      log(t, null, 'strategy', `main aim now ${AIMS.names[top]} (${Math.round(S.aims[top] * 100)}%): ${reason}`); S.top = top; S.topT = t; S.topWhy = reason;
    }
    S.aimLog.push({ t, top, aims: Object.fromEntries(AIMK.map(k => [k, +S.aims[k].toFixed(2)])) }); if (S.aimLog.length > 80) S.aimLog.shift();
  }

  /* ─── events ─── */
  function handle(e, t) {
    if (e.type === 'sighting') { S.sightings.push({ ...e, t: e.t ?? t }); if ((e.cv ?? 1) > 0) S.lastCV = Math.max(S.lastCV ?? T0, e.t ?? t); return; }
    S.dirty = true;
    if (e.type === 'raid' && e.land) { // land bombers: no carriers to hunt; fighters for the field, and a reason to take the field they fly from (ownIdeas counts the raids near a place)
      const b = BASE[e.base]; S.raids.push({ base: e.base, lat: b.lat, lon: b.lon, t, land: true }); addReaction('reinforce', e, t);
    } else if (e.type === 'raid') {
      const b = BASE[e.base]; S.lastCV = Math.max(S.lastCV ?? T0, t); S.sightings.push({ lat: e.lat ?? b.lat, lon: e.lon ?? b.lon, t, cv: e.cv ?? 1, err: 120 });
      if (HOME.includes(e.base)) shift('yamamoto', INFLUENCE.raidHome, t, `raid on ${b.name}: Combined Fleet's case for a decisive battle wins support`);
      else if (e.base === 'truk') shift('yamamoto', INFLUENCE.raidTruk, t, 'raid on Truk: Combined Fleet wants the US carriers destroyed');
      S.raids.push({ base: e.base, lat: b.lat, lon: b.lon, t });
      addReaction('hunt', e, t); addReaction('cover', e, t); addReaction('reinforce', e, t);
    } else if (e.type === 'battle') { S.lastCV = Math.max(S.lastCV ?? T0, t); S.claims += e.usClaimed || 0; if (e.usClaimed) S.claimLog.push({ t, n: e.usClaimed }); if (e.lat != null) S.sightings.push({ lat: e.lat, lon: e.lon, t, cv: e.cv ?? 1, err: 60 }); }
    else if (e.type === 'base_lost') S.lost[e.base] = t;
    else if (e.type === 'landed' || e.type === 'landing_failed') {
  const o = S.ops.find(x => x.id === e.opId); const L = o?.landings?.find(l => l.base === e.base && l.status === 'planned'); if (!L) return;
      L.status = e.type === 'landed' ? 'landed' : 'failed';
      if (e.met) (S.met = S.met || {})[e.base] = e.met;
      if (L.status === 'failed') { o.fails++; log(t, o, 'failed', `landing at ${BASE[e.base].name} beaten`); }
    }
  }
  const raidsNear = (pt, t, days = 30, land) => S.raids.filter(r => (land || !r.land) && t - r.t < days * DAY && gdist(r, pt) < RAID_NEAR).length; // carrier raids; with land, every raid
  function addReaction(kind, e, t) {
    const R = REACTIONS[kind], b = BASE[e.base], id = `${kind}-${e.base}-${Math.floor(t / DAY)}`;
    if (S.ops.some(o => o.id === id)) return;
    const n = Math.max(1, raidsNear(b, t, 30, kind === 'reinforce')); // the same campaign of raids, counted: each repeat makes the answer more worth the trouble
    if (kind === 'reinforce') {
      if (S.ops.some(o => o.dyn?.act === 'reinforce' && o.dyn.target === e.base && t - o.D0 < 14 * DAY)) return;
      S.ops.push({ id, state: 'open', fails: 0, cycle: 0, expire: t + R.expire * DAY, D0: t,
        dyn: { id, kind: 'probe', act: 'reinforce', target: e.base, anchor: e.base, aim: 'perimeter', tag: 'perimeter', code: 'reinforce', des: '-', name: `${R.name} ${b.name.replace(/\s*\(.*/, '')}`,
          value: R.value + R.perRaid * (n - 1), lead: 2, repeat: 14, why: `to answer ${n > 1 ? `${n} US raids in the area, the latest` : 'the raid'} on ${b.name.replace(/\s*\(.*/, '')}`, landings: [], roles: [], ignoreThreat: true } });
      return;
    }
    const hold = R.hold[0] + Math.floor(rnd() * (R.hold[1] - R.hold[0] + 1)) + (kind === 'hunt' ? Math.min(9, 3 * (n - 1)) : 0), at = [e.lat ?? b.lat, e.lon ?? b.lon];
    S.ops.push({ id, state: 'open', fails: 0, cycle: 0, expire: t + R.expire * DAY, D0: t,
      dyn: { id, code: kind, des: '-', name: `${R.name} ${b.name.replace(/\s*\(.*/, '')}`, tag: 'reaction', aim: 'perimeter', value: R.value + R.perBase * ((b.airfield || 0) + (b.port || 0)) + (kind === 'hunt' ? 1.2 * Math.max(0, n - 1) : 0), lead: 0, anchor: at, ignoreThreat: R.ignoreThreat, landings: [], roles: [{ ...R.role, at, hold }] } });
  }

  /* ─── forces and legs ─── */
  const nearestPort = pt => bases.filter(b => b.port >= 4 && owner(b.id) === 'jp').sort((a, b) => gdist(pt, a) - gdist(pt, b))[0]?.id || 'kure';
  const struckAt = (id, t) => S.raids.filter(r => r.base === id).reduce((a, r) => a + (r.land ? BASING.struckLand : BASING.struck) * Math.exp(-(t - r.t) / (30 * DAY)), 0); // how badly a port has been raided of late
  const calm = id => { const b = BASE[id]; if (!b || struckAt(id, W.t) < BASING.shun) return id; // an operation gathers at, and goes home to, the port it names, or another when that one is being raided
    return bases.filter(q => q.port >= 4 && owner(q.id) === 'jp' && struckAt(q.id, W.t) < BASING.shun).sort((p, q) => gdist(b, p) - gdist(b, q))[0]?.id || id; };
  function rolePoint(r, d) {
    if (r.at) return P(r.at);
    const o = P(d.landings[0]?.[0] || r.strike), s = P(r.stage || 'truk'), f = Math.min(1, 250 / Math.max(1, gdist(o, s)));
    return { lat: o.lat + (s.lat - o.lat) * f, lon: o.lon + (s.lon - o.lon) * f };
  }
  function roleLegs(r, D, d, opId, start) {
    const pt = rolePoint(r, d), to = r.at ?? [+pt.lat.toFixed(2), +pt.lon.toFixed(2)], arrive = D + (r.off || 0) * DAY + 6 * HOUR, legs = [];
    let from = start.pos, ready = start.t; const sp = r.stage && calm(r.stage);
    const stage = sp && gdist(from, P(sp)) > 30 ? sp : null, depFinal = arrive - mins(stage || from, pt), tag = { op: opId, role: r.role };
    if (stage) { const arrS = depFinal - DAY, a = Math.max(arrS, ready + mins(from, stage)); legs.push({ to: stage, d: Math.max(ready, a - mins(from, stage)), a, ...tag }); ready = a; from = P(stage); }
    const a = Math.max(arrive, ready + mins(from, pt)), warn = r.kind === 'cv' && !r.strike && d.landings[0] ? d.landings.at(-1)[0] : undefined;
    legs.push({ to, d: Math.max(depFinal, ready), a, ...tag, ...(r.strike ? { strike: r.strike } : {}), ...(warn ? { warn } : {}) });
    const ret = r.ret ? calm(r.ret) : nearestPort(pt), dep = a + (r.hold ?? 2) * DAY;
    legs.push({ to: ret, d: dep, a: dep + mins(pt, ret), ...tag });
    return { legs, s: legs[0].d, e: legs.at(-1).a, late: a - arrive, end: ret };
  }
  function startFor(res, gid, s, t) { // where a group will be, and from when, before a task starting about s
    const g = G[gid]; let pos = g, at = t;
    for (const r of res[gid] || []) if (r.e <= s && r.e >= at) { pos = P(r.end); at = r.e; }
    return { pos, t: at };
  }
  const freeAt = (res, gid, s, e, reaction, score) => (res[gid] || []).every(r => s >= r.e || (e + (reaction && !r.bg ? WT.rest * DAY : 0)) <= r.s || (r.bg && reaction && score > WT.background));
  function candidates(r, pt, res, t) {
    const busy = id => (res[id] || []).some(x => x.bg && x.s <= t + 3 * DAY && x.e > t) ? 3000 : 0;
    const near = (a, b) => gdist(G[a], pt) + busy(a) - gdist(G[b], pt) - busy(b);
    const pref = (r.prefer || []).filter(id => G[id]);
    if (r.only || (r.kind !== 'cv' && pref.length)) return pref;
    const pool = Object.keys(GROUPS).filter(id => G[id] && !pref.includes(id) && !GROUPS[id].reserve && !!GROUPS[id].cv === (r.kind === 'cv')).sort(near);
    return [...pref, ...pool];
  }
  function assign(o, d, D, t, res, score, air = 0) {
    const reaction = d.tag === 'reaction', [one, more] = d.landings.length ? WT.airMore.map(x => +(air >= x)) : [0, 0];
    for (let pass = 0; pass < 2; pass++) {
      const picks = [], used = new Set(); let cv = 0, late = 0;
      for (const r of d.roles) {
        if (r.every && o.cycle % r.every) continue;
        const pt = rolePoint(r, d), lead = r.kind === 'cv' && !r.only, want = (r.want ?? 1) + (lead ? more : 0); let got = 0;
        for (const gid of candidates(r, pt, res, t)) {
          const g = G[gid]; if (got >= want - 1e-9) break;
          if (used.has(gid) || g.state === 'retire' || (reaction && g.away) || (r.range && gdist(g, pt) > r.range)) continue;
          if (r.kind === 'cv' && fit(g) < 0.4) continue;
          const p = roleLegs(r, D, d, o.id, startFor(res, gid, D + (r.off || 0) * DAY - 2 * DAY, t));
          if (!freeAt(res, gid, p.s, p.e, reaction, score)) continue;
          used.add(gid); picks.push({ gid, role: r.role, p }); got += r.kind === 'cv' ? fit(g) : 1; late = Math.max(late, p.late);
        }
        const min = Math.max(r.min ?? (r.optional ? 0 : 1), lead ? one + more : 0);
        if (got < min) return { ok: false, why: r.kind === 'cv' ? `${r.role} force: ${got.toFixed(1)} of ${min} carriers fit and free` : `no group free for ${r.role}` };
        if (r.kind === 'cv') cv += got;
      }
      if (late <= 6 * HOUR || pass === 1) return { ok: true, D, picks, cv };
      D += Math.ceil(late / DAY) * DAY; // slip to when the forces can be there
    }
  }
  function needsOk(n = {}) {
    const own = b => owner(b) === 'jp';
    if (n.own && !n.own.every(own)) return 'needs ' + n.own.join(' and ');
    if (n.ownAny && !n.ownAny.some(own)) return 'needs one of ' + n.ownAny.join(', ');
    if (n.notOwn && n.notOwn.some(own)) return 'no longer needed';
    if (n.lost && !n.lost.some(b => S.lost[b] && owner(b) !== 'jp')) return 'not triggered';
    return null;
  }
  function landingsFor(o, d, D) {
    return d.landings.filter(([b, , k]) => k === 'reinforce' || owner(b) !== 'jp').map(([b, off, k]) => ({ id: `${o.id}:${b}:${o.cycle}${o.again ? '.' + o.again : ''}`, base: b, t: D + off * DAY + 6 * HOUR, opId: o.id, kind: k || 'occupy', troops: +forceFor(expect(b)).toFixed(1), from: nearestPort(BASE[b]), status: 'planned' }));
  }

  /* ─── scoring ─── */
  function evaluate(o, t, res, jit) {
    const d = def(o), why = needsOk(d.needs); if (why) return { o, why };
    const aw = S.aims?.[aimOf(d)] ?? 0.25;
    if (d.minAim && aw < d.minAim) return { o, why: `${AIMS.names[aimOf(d)]} not a priority now (${Math.round(aw * 100)}%)` };
    if (d.kind === 'probe') { // a small action: no forces planned; worth what its aim is worth to the staff now
      const tgtOwn = owner(d.target), mine = d.act === 'reinforce';
      if (mine ? tgtOwn !== 'jp' : !(tgtOwn === 'us' || tgtOwn === 'allied')) return { o, why: 'target not suitable' };
      if (d.from && owner(d.from) !== 'jp') return { o, why: `needs ${d.from}` };
      if (o.notBefore && o.notBefore > t + DAY) return { o, why: 'not again yet' }; // the same boat or flying boats rest between sorties
      const D = t + d.lead * DAY;
      if (D - t > WT.horizon * DAY) return { o, why: 'beyond the planning horizon', far: true };
      // scouting ahead: an operation we have planned for the coming weeks whose objective lies within reach of this target
      const near = x => { const dx = def(x), pt = dx.anchor ? P(dx.anchor) : dx.landings[0] ? P(dx.landings[0][0]) : dx.roles[0]?.strike ? P(dx.roles[0].strike) : null; return pt && gdist(pt, P(d.target)) < 1500; };
      const ahead = d.recon ? S.ops.find(x => x !== o && !def(x).kind && (x.state === 'planned' || x.state === 'active') && x.D != null && x.D - t < 45 * DAY && x.D > t && near(x)) : null;
      const thr = mine ? 0 : threatAt(P(d.target), t), thrW = d.act === 'airraid' ? WT.threat : d.act === 'shell' ? 0.15 : 0.3; // a submarine or two flying boats hardly fear carriers
      const score = d.value * (0.5 + AIMS.probe * aw) + (ahead ? AIMS.recon : 0) + grew(d) + (jit - 0.5) * WT.jitter - thrW * thr + (o.state === 'planned' ? WT.inertia : 0);
      return { o, d, D, a: { ok: true, D, picks: [], cv: 0 }, score, probe: true, ahead: ahead ? def(ahead).code : null, why: `${d.why}; serves ${AIMS.names[aimOf(d)]} (${Math.round(aw * 100)}%)${ahead ? `, scouting ahead of ${def(ahead).code}` : ''}${thr > 0.3 ? `, US carriers believed near (${thr.toFixed(1)})` : ''}` };
    }
    const left = d.landings.filter(([b, , k]) => k === 'reinforce' || owner(b) !== 'jp');
    if (d.landings.length && !left.length) return { o, done: true };
    const hist = d.D && tOf(d.D);
    const air = airOver(d), late = air - (o.D == null ? 0 : o.air || 0); // new planes there since the plan was made
    let D = o.D ?? (o.D0 ?? (hist && hist >= t + 2 * DAY && !o.fails && !o.cycle ? hist : o.nextD ?? t + d.lead * DAY));
    if (o.notBefore) D = Math.max(D, o.notBefore);
    if (d.landings.length && late >= WT.airMore[0]) D += Math.round(WT.airLead * late) * DAY;
    if (D - t > WT.horizon * DAY) return { o, why: 'beyond the planning horizon', far: true };
    const doct = DOCTRINE.yamamoto[d.tag] * S.infl.yamamoto + DOCTRINE.ngs[d.tag] * S.infl.ngs;
    const gap = d.win ? Math.max(0, d.win[0] - D, D - d.win[1]) / DAY : null;
    const link = d.link && S.ops.find(x => x.id === d.link.op && (x.state === 'planned' || x.state === 'active') && Math.abs(x.D - D) < 7 * DAY) ? d.link.bonus : 0;
    let score = d.value * (0.8 + AIMS.bigOp * aw) * doct * (d.landings.length ? 0.5 + 0.5 * left.length / d.landings.length : 1) * (o.lostBase ? 1.2 : 1)
      + (gap == null ? 0 : WT.hist * Math.exp(-gap / WT.histFade)) + link + grew(d) - o.fails * WT.fail + (jit - 0.5) * WT.jitter
      + (o.state === 'planned' ? WT.inertia : 0);
    const a = assign(o, d, D, t, res, score, air); if (!a.ok) return { o, score, why: a.why };
    const adv = advantage(t);
    if (d.needs?.minAdv != null && adv < d.needs.minAdv) return { o, score, why: `carrier balance too poor (${adv.toFixed(1)} < ${d.needs.minAdv})` };
    const thr = threatAt(d.anchor ? P(d.anchor) : P(d.landings[0]?.[0] || d.roles[0].at), t) + air;
    score += (a.cv > 0 ? WT.adv * clamp(adv, -2, 2) : 0) - (d.ignoreThreat ? 0 : WT.threat * Math.max(0, thr - a.cv * 0.75));
    const doubt = left.length ? Math.max(...left.map(([b]) => 1 - odds(forceFor(expect(b)), expect(b)))) : 0; score -= WT.ground * doubt;
    return { o, d, D: a.D, a, score, thr, air, why: `aim ${AIMS.names[aimOf(d)]} (${Math.round(aw * 100)}%), value ${d.value}, doctrine ${doct.toFixed(2)}, window ${gap == null ? '-' : Math.round(gap) + 'd'}, threat ${thr.toFixed(1)}${air > 0.2 ? ` (${air.toFixed(1)} of it planes on their fields)` : ''}, balance ${adv.toFixed(1)}${doubt > 0.2 ? `, garrison may be too strong (${Math.round(doubt * 100)}%)` : ''}` };
  }
  // the staff's own ideas: beyond the operations of the real year, any place in reach of a field we hold may be worth taking,
  // for what is there and for what it brings within reach. The best two go into the same competition as everything else.
  function ownIdeas(t) {
    const taken = new Set(S.ops.filter(o => o.state !== 'done').flatMap(o => def(o).landings?.map(l => l[0]) || [])), fields = bases.filter(b => owner(b.id) === 'jp' && (b.airfield || 0) >= 1);
    const open = S.ops.filter(o => o.dyn?.own && o.state !== 'done').length; if (open >= 2 || t < tOf('1942-02-15')) return;
    const L = bases.filter(b => ['us', 'allied'].includes(owner(b.id)) && !taken.has(b.id) && !(S.gaveUp?.[b.id] > t) && b.id !== 'pearl' && rated(b.id) + works(b.id) >= 1 && b.lat > -24 && (b.lon > 142 || b.lon < -150) && b.id !== 'townsville').map(b => {
      const d = Math.min(...fields.map(f => gdist(f, b)), 9999), opens = bases.filter(x => ['us', 'allied'].includes(owner(x.id)) && x !== b && gdist(x, b) < 600).length, raids = Math.min(4, S.raids.filter(r => t - r.t < 45 * DAY && gdist(r, b) < RAID_NEAR).reduce((a, r) => a + (r.land ? AIMS.landRaid : 1), 0));
      return { b, d, v: 1.6 + 0.6 * rated(b.id) + WT.works * works(b.id) + 0.35 * opens + 0.4 * raids - d / 500 - WT.threat * airAt(b) - WT.thin * (1 - odds(forceFor(expect(b.id)), expect(b.id))) };
    }).filter(x => x.d < WT.reach && x.v > 1.5).sort((x, y) => y.v - x.v).slice(0, 2 - open);
    for (const { b, v } of L) {
      const n = S.ownN = (S.ownN || 0) + 1, code = ['SN', 'KE', 'TO', 'HA', 'FU', 'NA', 'YU', 'IK'][(n - 1) % 8] + (n > 8 ? '-2' : ''), aim = b.lat > 15 || b.lon < -165 && b.lat > -5 ? 'decisive' : b.lon > 163 || b.lon < 0 ? 'line' : 'south', short = b.name.replace(/\s*\(.*/, '');
      S.ops.push({ id: `own-${b.id}-${n}`, state: 'open', fails: 0, cycle: 0, expire: t + 45 * DAY, dyn: { own: true, id: `own-${b.id}-${n}`, code, des: code, name: `Take ${short}`, tag: aim, aim, value: +Math.min(6, v + 1.5).toFixed(1), lead: WT.own, needs: {}, landings: [[b.id, 0]], roles: [
        { role: 'striking', kind: 'cv', prefer: ['cd5', 'cd2', 'cd1', 'cd4'], want: expect(b.id) >= 2.5 ? 2 : 1, min: threatAt(b, t) > 0.3 || expect(b.id) >= 2.5 ? 1 : 0, stage: 'truk', off: -2, hold: 4, ret: 'truk', strike: b.id },
        { role: 'cover', prefer: ['fourth_fleet'], stage: 'truk', at: b.id, off: 0, hold: 2, ret: 'truk', optional: true }] } });
      log(t, S.ops.at(-1), 'idea', `${short} is in reach and worth ${v.toFixed(1)}`);
    }
  }
  const reserve = (res, o, picks, until = 0) => { for (const { gid, p } of picks) (res[gid] = res[gid] || []).push({ s: p.s, e: Math.max(p.e, until), end: p.end, legs: p.legs, op: o.id }); };
  const lifts = (o, acc) => !o.landings?.length || acc.filter(x => x.landings?.length && x.landings[0].t - 10 * DAY < o.landings.at(-1).t && x.landings.at(-1).t > o.landings[0].t - 10 * DAY).length < WT.lifts;
  function activate(o, t) { // an operation is under way once its first group sails or its first landing force is about to
    if (o.state !== 'planned' || Math.min(...Object.values(o.legs).map(x => x[0].d), ...o.landings.map(l => l.t - 7 * DAY)) > t + DAY) return;
    o.state = 'active'; o.notBefore = null; log(t, o, 'active', 'forces sailing');
  }
  const afresh = o => { o.again = (o.again || 0) + 1; }; // the next attempt is a new one, with convoys of its own: the engine sends one convoy a landing id
  function postpone(o, t, why, days = WT.postpone) {
    afresh(o); o.state = 'open'; o.notBefore = t + days * DAY; o.D = null; o.legs = null; o.landings = null; o.postponedT = t; log(t, o, 'postponed', `postponed ${days} days: ${why}`);
  }

  function replan(t) {
    updateAims(t);
    const res = {}; for (const b of BG) (res[b.gid] = res[b.gid] || []).push(b);
    const accepted = [];
    ownIdeas(t);
    // 1. operations under way: finish, adapt or keep
    for (const o of S.ops.filter(x => x.state === 'active')) {
      const d = def(o), end = Math.max(...Object.values(o.legs).map(L => L.at(-1).a), ...o.landings.map(l => l.t + DAY), t - 1);
      if (o.landings.some(l => W.bases[l.base]?.fight)) { // still being fought for: the forces sent with it stay while the men are ashore, unless the carriers are hurt
        const st = d.roles.find(r => r.kind === 'cv' && r.min > 0), fitNow = Object.entries(o.groups).filter(([, r]) => st && r === st.role).reduce((x, [g]) => x + fit(G[g]), 0), hurt = st && fitNow < 0.75 * st.min;
        for (const L of Object.values(o.legs)) { const r = L.at(-1), late = t + 3 * DAY - r.d; if (!hurt && r.d > t && late > 0 && (o.stayed || 0) + late <= WT.stay * DAY * Object.keys(o.legs).length) { o.stayed = (o.stayed || 0) + late; r.d += late; r.a += late; } }
        accepted.push(o); for (const [gid, L] of Object.entries(o.legs)) (res[gid] = res[gid] || []).push({ s: L[0].d, e: L.at(-1).a, end: L.at(-1).to, legs: L, op: o.id }); continue; }
      if (t > end) {
        const failed = o.landings.filter(l => l.status === 'failed' || (l.kind === 'occupy' && owner(l.base) !== 'jp'));
        o.legs = null; if (d.repeat) { o.cycle++; o.nextD = o.D + d.repeat * DAY; o.state = 'open'; o.D = null; log(t, o, 'done', `cycle ${o.cycle} complete`); }
        else if (failed.length) { if (!failed.some(l => l.status === 'failed')) o.fails++; o.state = 'open'; o.D = null; o.notBefore = t + WT.retry * DAY; afresh(o); log(t, o, 'failed', `objectives not taken (${failed.map(l => l.base).join(', ')}); will try again`); }
        else { o.state = 'done'; o.D = null; log(t, o, 'done', 'complete'); }
        if (d.own && o.fails > 1) { o.state = 'done'; (S.gaveUp = S.gaveUp || {})[d.landings[0][0]] = t + 90 * DAY; log(t, o, 'dropped', 'beaten twice: given up'); }
        continue;
      }
      const lastLanding = Math.max(...o.landings.map(l => l.t), -1e9), striking = d.roles.find(r => r.kind === 'cv' && r.min > 0);
      const sGroups = Object.entries(o.groups).filter(([, r]) => striking && r === striking.role).map(([g]) => G[g]);
      const sFit = sGroups.reduce((x, g) => x + fit(g), 0), cvAll = Object.keys(o.groups).reduce((x, g) => x + (GROUPS[g]?.cv ? fit(G[g]) : 0), 0);
      const thr = threatAt(d.anchor ? P(d.anchor) : P(d.landings[0]?.[0] || d.roles[0].at), t);
      if (striking && t < lastLanding && sFit < 0.75 * striking.min) { o.fails++; postpone(o, t, `${striking.role} force hurt (${sFit.toFixed(1)} carriers fit of ${striking.min} needed)`); continue; }
      if (t < lastLanding && thr > cvAll * 1.2 + 0.5) { postpone(o, t, `US carriers believed near (${thr.toFixed(1)}) and too few of ours`, 14); continue; }
      const onCall = d.repeat ? o.D + 2 * d.repeat * DAY : 0; // a recurring campaign keeps its forces on call for the next cycle
      for (const [gid, L] of Object.entries(o.legs)) (res[gid] = res[gid] || []).push({ s: L[0].d, e: Math.max(L.at(-1).a, onCall), end: L.at(-1).to, legs: L, op: o.id });
      accepted.push(o);
    }
    // 2. everything else competes; greedy by score
    const jit = Object.fromEntries(S.ops.map(o => [o.id, rnd()]));
    S.ops = S.ops.filter(o => !(o.dyn && o.state === 'open' && t > o.expire));
    const pool = S.ops.filter(o => o.state === 'open' || o.state === 'planned');
    const evals = pool.map(o => evaluate(o, t, res, jit[o.id]));
    for (const e of evals.filter(e => e.done)) { e.o.state = 'done'; log(t, e.o, 'done', 'objectives already held'); }
    const ranked = evals.filter(e => e.a).sort((a, b) => b.score - a.score);
    const chosen = new Set(); let probeTaken = false;
    for (const e0 of ranked) {
      if (e0.score < WT.accept) break;
      if (e0.probe && ['shell', 'flyingboat'].includes(def(e0.o).act)) { // submarines and flying boats: one probe at a time, a few days apart
        if (e0.o.state !== 'planned' && (probeTaken || (S.lastProbeT != null && t - S.lastProbeT < AIMS.probeGap * DAY))) continue;
        probeTaken = true;
      }
      const e = evaluate(e0.o, t, res, jit[e0.o.id]); if (!e.a || e.score < WT.accept) continue;
      const o = e.o, d = e.d, L = landingsFor(o, d, e.D);
      if (!lifts({ landings: L }, accepted.filter(x => x.landings))) continue;
      reserve(res, o, e.a.picks, d.repeat ? e.D + 2 * d.repeat * DAY : 0); chosen.add(o);
      if (o.state !== 'planned') { o.selT = t; log(t, o, 'planned', `${d.name}: D ${dstr(e.D).slice(0, 10)}, ${e.a.picks.map(p => `${p.gid} (${p.role})`).join(', ') || 'landing forces only'}; ${e.why}`); }
      else { if (o.D !== e.D) log(t, o, 'slipped', `D now ${dstr(e.D).slice(0, 10)}`); const f = e.a.picks.map(p => p.gid).join(','); if (f !== Object.keys(o.groups || {}).join(',')) log(t, o, 'forces', `forces now ${e.a.picks.map(p => `${p.gid} (${p.role})`).join(', ') || 'landing forces only'}`); }
      Object.assign(o, { state: 'planned', air: +Math.max(e.air || 0, o.state === 'planned' ? o.air || 0 : 0).toFixed(2), D: e.D, score: +e.score.toFixed(1), why: e.why, ahead: e.ahead || null, groups: Object.fromEntries(e.a.picks.map(p => [p.gid, p.role])), legs: Object.fromEntries(e.a.picks.map(p => [p.gid, p.p.legs])), landings: L });
      accepted.push(o); activate(o, t);
    }
    for (const e of evals) if (e.o.state === 'planned' && !chosen.has(e.o)) {
      const why = e.a ? (x => x.a ? `outranked (score ${x.score.toFixed(1)})` : x.why)(evaluate(e.o, t, res, jit[e.o.id])) : e.why;
      e.o.state = 'open'; e.o.D = null; e.o.legs = null; e.o.landings = null; afresh(e.o); log(t, e.o, 'dropped', `dropped from the plan: ${why}`);
    }
    for (const e of ranked) if (!chosen.has(e.o) && e.o.dyn && e.o.state === 'open' && !e.o.noted) { e.o.noted = true; log(t, e.o, 'declined', `not ordered (score ${e.score.toFixed(1)}): forces committed elsewhere`); }
    for (const e of evals) if (!e.a && e.o.dyn && !e.o.noted) { e.o.noted = true; log(t, e.o, 'declined', `not possible: ${e.why}`); }
    return res;
  }

  /* ─── where the fleet is based ─── */
  const ports = () => bases.filter(b => b.port >= 4 && owner(b.id) === 'jp');
  function fronts(t) { // where the war is, as the staff sees it: places and how much each matters
    const L = AIMK.map(k => ({ at: P(BASING.at[k]), w: BASING.aims * (S.aims?.[k] || 0), text: AIMS.names[k] }));
    for (const [b, x] of Object.entries(W.bases)) if (x.fight) L.push({ at: BASE[b], w: BASING.fight, text: `the fight for ${BASE[b].name}` });
    for (const o of S.ops) if (o.state === 'planned' || o.state === 'active') for (const l of (o.landings || []).slice(0, 1)) if (l.status === 'planned') L.push({ at: BASE[l.base], w: BASING.plan, text: `the landing at ${BASE[l.base].name}` });
    for (const r of S.raids) if (t - r.t < 30 * DAY) L.push({ at: r, w: r.land ? BASING.landRaid : BASING.raid, text: `the raid on ${BASE[r.base]?.name}` });
    const seen = sightings(t).filter(s => (s.cv ?? 0) > 0).map(s => ({ at: s, w: BASING.seen * Math.exp(-(t - s.t) / (BELIEF.sightingDays * DAY)), text: 'US carriers seen' })), sum = seen.reduce((a, s) => a + s.w, 0);
    for (const s of seen) L.push({ ...s, w: s.w * Math.min(1, BASING.seenMax / Math.max(1e-6, sum)) });
    return L;
  }
  function portScore(gid, b, t, F) {
    const taste = (S.taste ??= {})[`${gid}:${b.id}`] ??= (rnd() - 0.5) * 2 * BASING.taste, parts = [];
    let war = 0, top = null; for (const f of F) { const x = f.w * clamp(1 - gdist(b, f.at) / BASING.reach, 0, 1); war += x; if (!top || x > top.x) top = { x, text: f.text }; }
    parts.push({ x: war, text: `near ${top?.text || 'the war'}` });
    parts.push({ x: -(GROUPS[gid].upkeep || 0) * Math.min(1.5, Math.min(...HOME.map(h => gdist(b, BASE[h]))) / BASING.haul), text: 'fuel and stores so far from home' });
    if (b.port < 5) parts.push({ x: -BASING.small, text: 'little room and few stores' });
    const hit = struckAt(b.id, t); if (hit > 0.05) parts.push({ x: -hit, text: `raids on ${b.name}` });
    if (bases.some(q => (q.airfield || 0) >= 2 && ['us', 'allied'].includes(owner(q.id)) && gdist(q, b) < BASING.fieldAt)) parts.push({ x: -BASING.field, text: 'within reach of US bombers' });
    parts.push({ x: -BASING.trip * gdist(G[gid], b) / 1000, text: 'the passage' }, { x: taste, text: 'habit' });
    return { b, parts, score: parts.reduce((a, p) => a + p.x, 0) };
  }
  function homeFor(gid, t, F) { // the port to go to now, or null to stay
    const g = G[gid], all = ports().map(b => portScore(gid, b, t, F)).sort((a, b) => b.score - a.score), best = all[0]; if (!best) return null;
    const here = all.find(p => gdist(p.b, g) < 40); if (here && (best === here || best.score < here.score + BASING.move)) return null;
    const why = best.parts.map(p => ({ ...p, d: p.x - (here?.parts.find(q => q.text === p.text)?.x ?? (p === best.parts[0] ? here?.parts[0].x : 0) ?? 0) })).sort((a, b) => b.d - a.d)[0], push = here?.parts.filter(p => p.x < -0.3 && /raids|bombers/.test(p.text)).sort((a, b) => a.x - b.x)[0];
    if (here) log(t, null, 'basing', `${gid} moves from ${here.b.name} to ${best.b.name} (${here.score.toFixed(1)} → ${best.score.toFixed(1)}): ${push ? push.text : why.text}`);
    return best.b.id;
  }

  /* ─── itineraries, HYPO, output ─── */
  function itineraries(res, t) {
    const out = {}, F = fronts(t);
    for (const gid of Object.keys(GROUPS)) {
      const g = G[gid]; if (!g) continue;
      const own = (res[gid] || []).filter(r => !r.bg);
      const bgl = (res[gid] || []).filter(r => r.bg).flatMap(r => r.legs).filter(L => !own.some(r => L.d < r.e && L.a > r.s));
      let legs = [...own.flatMap(r => r.legs), ...bgl].sort((a, b) => a.d - b.d);
      if (legs.some(L => L.a > t)) { delete S.idle[gid]; if (S.inPort) delete S.inPort[gid]; }
      else if (g.state !== 'retire') { // nothing planned: on the way to a port, in one, or to choose one
        const w = S.idle[gid], in0 = (S.inPort ??= {}); if (g.atSea) delete in0[gid]; else in0[gid] ??= t;
        const to = w && g.atSea && owner(w.to) === 'jp' ? w.to : g.atSea ? (GROUPS[gid].upkeep && homeFor(gid, t, F)) || nearestPort(g) : GROUPS[gid].upkeep && !g.away && t - in0[gid] >= BASING.stay * DAY ? homeFor(gid, t, F) : null;
        if (to && !(w && w.to === to && w.a > t)) S.idle[gid] = { to, d: t, a: t + mins(g, to) }; else if (!to && !(w && w.a > t)) delete S.idle[gid];
        if (S.idle[gid]) { legs = [S.idle[gid]]; if (!g.atSea && S.idle[gid].d < t) in0[gid] = t; }
      }
      const sig = JSON.stringify(legs.map(L => [L.to, L.d, L.a, L.strike]));
      if (sig === S.sig[gid]) continue; S.sig[gid] = sig;
      out[gid] = legs.filter(L => L.a > t).map(L => ({ to: L.to, dep: dstr(L.d), arr: dstr(L.a), ...(L.strike ? { strike: L.strike } : {}), ...(L.warn ? { warn: L.warn } : {}), ...(L.away ? { away: true } : {}), ...(L.op ? { op: L.op, role: L.role } : {}) }));
    }
    return out;
  }
  const confidence = (o, t) => o.state === 'active' ? 1 : clamp((t - o.selT) / Math.max(DAY, o.D - 7 * DAY - o.selT), 0.05, 1);
  function hypoTick(t, dt) {
    for (const o of S.ops) {
      if (o.state !== 'planned' && o.state !== 'active') continue;
      const h = o.hypo || (o.hypo = { stage: 0, t: o.selT });
      if (h.stage >= HYPO.stages.length || t - h.t < HYPO.lag * DAY) continue;
      if (rnd() < 1 - Math.exp(-HYPO.rate * confidence(o, t) * dt)) { h.stage++; h.t = t; }
    }
  }
  function revealed(o) {
    const d = def(o), n = o.hypo?.stage || 0, r = {};
    if (n >= 1) r.code = `${d.code} / ${d.des}`;
    if (n >= 2) r.objective = (o.landings?.length ? o.landings.map(l => l.base) : d.roles.map(x => x.strike).filter(Boolean));
    if (n >= 3 && o.D != null) r.dates = { main: dstr(o.D).slice(0, 10), landings: (o.landings || []).map(l => dstr(l.t).slice(0, 10)) };
    if (n >= 4) r.forces = Object.entries(o.groups || {}).map(([gid, role]) => ({ gid, role, carriers: (G[gid]?.carriers || []).filter(k => k.dmg < 2).map(k => k.n) }));
    return r;
  }

  function tick(world) {
    W = world; G = Object.fromEntries(world.groups.map(g => [g.id, g])); const t = world.t;
    const dt = S.lastT == null ? 1 : (t - S.lastT) / DAY;
    for (const e of S.queue.splice(0)) handle(e, t);
    updateBeliefs(t); S.lastT = t; if (!S.air0 && Object.values(W.bases).some(b => b.seen)) S.air0 = Object.fromEntries(bases.map(b => [b.id, +airAt(b).toFixed(2)]).filter(x => x[1]));
    S.sightings = S.sightings.filter(s => t - s.t < 4 * BELIEF.sightingDays * DAY);
    let its = {};
    if (S.dirty || t >= S.next) { const res = replan(t); its = itineraries(res, t); S.dirty = false; S.next = t + (S.ops.some(o => o.state === 'active' && o.landings?.some(l => W.bases[l.base]?.fight)) ? 2 : WT.replan) * DAY; } // a fight ashore is watched every other day
    for (const o of S.ops) activate(o, t);
    const probes = [];
    for (const o of S.ops) { const d = def(o); if (d.kind !== 'probe' || o.state !== 'planned' || o.D == null || t < o.D) continue;
      probes.push({ id: o.id, act: d.act, from: d.from, target: d.target, aim: aimOf(d), aimName: AIMS.names[aimOf(d)], why: o.why || d.why, recon: !!d.recon, ahead: o.ahead || null });
      log(t, o, 'done', `${d.act} on ${BASE[d.target]?.name || d.target}: ${o.why || d.why}`);
      if (o.dyn) o.state = 'done'; else { o.state = 'open'; o.notBefore = t + (d.repeat || 21) * DAY; o.D = null; } if (['shell', 'flyingboat'].includes(d.act)) S.lastProbeT = t; }
    hypoTick(t, dt);
    const landings = S.ops.filter(o => o.state === 'planned' || o.state === 'active').flatMap(o => o.landings || []).filter(l => l.status === 'planned' && l.t > t - DAY).map(({ status, ...l }) => l);
    const operations = S.ops.filter(o => def(o).kind !== 'probe' && (o.state === 'planned' || o.state === 'active' || (o.postponedT && t - o.postponedT < 7 * DAY))).map(o => ({
      id: o.id, code: def(o).code, name: def(o).name, state: o.state === 'open' ? 'postponed' : o.state, D: o.D != null ? dstr(o.D) : null, groups: o.groups || {},
      landings: (o.landings || []).map(l => ({ base: l.base, t: l.t, status: l.status })), confidence: o.selT != null && o.D != null ? +confidence(o, t).toFixed(2) : 0, score: o.score, why: o.why, revealed: revealed(o) }));
    const fresh = S.log.slice(S.logged); S.logged = S.log.length;
    return { itineraries: its, landings, operations, log: fresh, probes, strategy: S.aims && { aims: S.aims, top: S.top, topName: AIMS.names[S.top], since: S.topT, why: S.topWhy } };
  }
  return {
    tick, events: e => { S.queue.push(e); },
    save: () => JSON.parse(JSON.stringify(S)), load: s => { S = JSON.parse(JSON.stringify(s)); },
    state: () => S, // read-only peek for tests and the playtest log
  };
}
