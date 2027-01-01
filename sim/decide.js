/* sim/decide.js — one decision model for every commander: US task forces, Japanese carrier groups and air bases.
   Pure ES module. Reads only what a side believes (intel tracks) plus its own forces; no randomness of its own.

   decide(actor, view, opts) -> { option, authority, meanwhile, trace }
     Generates the options open to the actor (by actor type), scores each one with ONE function (value minus risk, in
     explainable parts, weighted by personality, plus a small steady hunch), picks the best, decides whether it needs
     Nimitz (the leash) and writes a trace with a plain-English reason.

   actor = { id, side:'us'|'jp', type:'tf'|'base', name, cmdr, personality:{aggression,caution,initiative},
             leash:'tight'|'judgment'|'free', mission:{ kind, target, r, home, until, source }, ledger }
     mission.kind  patrol | strike | raid | screen | support | return | cover | invade | escort
     mission.target  a position {lat,lon} (patrol, strike), a track id (strike), a base id (raid), a friend id (screen, cover)
     ledger        { declined:{key:t}, done:{key:t}, open:{key:t}, briefed:{key:t} } kept by the engine (see note())
   view = what that side believes, never ground truth:
     t, hour (local solar hour at the actor), dawn, dusk (defaults 5.6 / 18.9), pos {lat,lon},
     tracks     intel.view(book, pos, t) (aged copies: pos, err, est, kind, confidence, forecast)
     own        tf:   { carriers:[{n,type,f,d,t,dmg}], ships:[{type,count?}], fuel 0..1, fast, cruise, airborne:bool, lastLaunchH, launches12 }
                base: { air:{fighter,bomber,dive,patrol}, dmg, airfield, coolH }
     home       { pos, name }      where the actor goes to refuel or repair
     spotted    t when the actor last believed itself found by an enemy search (null if never)
     hitH       hours since the actor was last attacked (null)
     doing      the manoeuvre the force is in the middle of (an option kind: withdraw_away, close, run_in...), null when on its way
     friends    [{ id, name, pos, carriers (operational count), ships, value,
                  force: { carriers, ready (can launch now), plan, apart } }]  force: a carrier force that may fight alongside us (apart: going
                  home or away on a raid, so not to be counted on or joined)
     raid       (raid missions) { stage, strikes, holds, last:{ sent, lost, destroyed } }
     route      (a long transit, when a plan is due) { goal {lat,lon}, goalName, A (nm: the approach point off the goal), kind ('raid'|'strike'|
                'patrol'|'return'), approach (ordered: the true bearing from the goal we come in from) | null, via {name,pos} | null,
                current { key, wps, brg } | null, nav(a,b) -> water path points (sim/nav.js), describe(p) -> place words, tracks (believed, wider) }
     zone       (strike and patrol zones holding an enemy base or believed enemy forces, when a look is due) { c, r, name,
                current { key, pos } | null, tracks (believed, around the zone), describe(p) }: where inside the zone to keep station
     keeps      the station the force goes back to when it carries on (null: about where it is)
     support    (support missions) { friend:{ id, name, pos, hdg, value }, current:{ rel, d, axis } | null }: the force we support and the
                station we keep off it (rel degrees off the axis, d nm; axis a true bearing toward the threat, or null = the friend's heading)
     base       (raid missions) the believed target base track, if not already in tracks
   opts = { salt (a number per campaign: the commanders' hunches, see hunch()), event:'hourly'|'contact'|'spotted'|'struck'|'attacked',
            only (option kinds to weigh, e.g. ['route', 'carry_on'] when a new order only asks which way to go) }
     No randomness is drawn from the engine: a commander's small hunch about a choice is a hash of who, what, when (in
     W.hunchH-hour steps) and the salt, so the same picture gets the same call hour after hour.
   Expected effects come from combat.resolveAttack itself (W.samples runs on a private stream per target, so estimates are
   deterministic and never disturb the game's random sequence). tune(overrides) changes the weights table.

   option = { kind, label, target (track id), inside, urgency, score, parts:{...}, do:{ launch|move|mission|raid|wait } }
     do.launch  { target, aim, mix:{F,D,T} (fractions, as combat.takeStrike), hold:'T'|null, runIn:knots, planes (bases) }
     do.move    { to, kn, hours }   do.mission { new mission }   do.raid 'press'|'hold'|'abort'|'again'|'out'   do.wait 'dawn'
   authority = { mode:'act'|'act_report'|'propose'|'ask'|'brief'|'pending', deadline?, key }
     act         inside the mission: just do it
     act_report  changing the mission, free hand (or urgent under judgment): do it and tell Nimitz
     propose     judgment: recommend, go ahead at `deadline` unless Nimitz holds
     ask         tight leash: request permission, carry on with `meanwhile` until answered
     brief       non-urgent change: mentioned in one quiet line (no question), carry on with `meanwhile`
     pending     a proposal for this is already open or queued: carry on with `meanwhile`
   note(actor, key, 'declined'|'done'|'open'|'briefed'|'approved', t)   record what Nimitz did with a proposal (keys come from authority.key)
   planMissions(units, priorities, view, opts) proposes missions for idle US task forces with the same scoring.
   personalityOf(traits) / styleOf(p)   traits from 1942.json -> { aggression, caution, initiative } -> 'bold'|'measured'|'careful' */
import { P as CP, rangesFor, typesFor, resolveAttack, capOf } from './combat.js';
import { gdist, gbear, gdest, compass, makeRng, andList, DAWN, DUSK, flightH } from './geo.js';
import { describe, identity } from './intel.js';

/* ================= every weight in one table ================= */
export const W = {
  value: { cvSunk: 6, cvOut: 3.5, cvLight: 0.6, cvl: 0.5, ship: 0.6, plane: 0.06, bomber: 0.1, field: 0.3, stores: 0.9, // stores: all of a base's stores burnt; a level of damage to its wharves counts like one to its field
            works: 0.1, // enemy losses; works: added to a step of damage for each construction battalion believed at work there (a raid sets it back)
           ownCV: { us: 7, jp: 6 }, ownCVout: 0.5, ownShip: 0.5, ownPlane: { us: 0.08, jp: 0.07 },      // our losses
           patrol: 0.3, raid: 0.5, invade: 0.9, cover: 2 }, // cover: a carrier force covering its own side's landing (a third of a carrier: the operation rides on it)          // being on station; a raid carried out (beyond what it destroys); a landing force pressing on to its beach
  recover: { share: 0.3, soft: 15 }, // planes aloft: share of a strike lost when it comes back past its fuel; nm over which that softens
  doctrine: { split: 1.6 }, // cost of sending dive bombers alone while the torpedo planes sit aboard, x aggression (scaled by caution instead, careful men stopped striking at all)
  findCal: 0.88, // the odds a strike finds its target, as reckoned, times this = as it turns out (Rabaul replays, 20 at a time, swing between 0.6 and 0.77 found: a middle value, not chased)
  ditchMiss: 0.2, // share of a strike that ditches when it misses: it searches on to the end of its fuel (the engine loses 30% that way)
  pers: { value: [0.6, 1.4], risk: [0.6, 1.6], wait: [0.6, 1.4] }, // aggression scales value, caution risk and losses, initiative the cost of waiting
  find: { perH: 0.1, near: 200, nearMult: 1.6, spottedPerH: 0.45, night: 0.01, already: 0.4, window: 6 }, // enemy search odds per hour
  firstStrike: 0.8,         // share of a threat removed, in proportion to the carriers we expect to knock out first
  persist: 0.25,            // the same threat tomorrow: odds that carriers we leave untouched get a strike at us within the next day (wherever we
                            // go short of home); only a strike that cripples them takes it away, so every option carries it but a strike's part is smaller
  delay: { tau: 10, spottedTau: 5 },                      // hours for a target's value to fade while we wait
  wave2: 0.55,              // a held second wave's effect, discounted (it may not get in; no coordination)
  holdMargin: 2.5,          // hours of daylight to spare, beyond which a held second wave is reckoned sure to get in; none, and it is worth nothing
  runIn: { kn: 25, credit: 0.45, miss: 0.06 },             // reach gained per nm closed during the flight; planes lost at the moving rendezvous
  margin: 5,                // nm inside a radius
  closeIn: 60,              // nm inside the torpedo/escort radius a 'close the range' option runs to before launching
  night: 0.27,              // share of returning planes lost landing after dark
  dawnFind: 0.55,           // chance of finding the target again at first light
  keep: { base: 0.2, cv: 0.3, land: 0.15, caution: 0.15, max: 0.6 }, // fighters kept over the fleet when striking
  launch: 0.9,              // share of the planes aboard that are ready to go
  fuel: { margin: 0.15, burn: 0.00011, short: 25, horizon: 24, bingo: 0.5 }, // reserve margin, burn per knot-hour, penalty per unit short;
            // bingo: below this share of a day's sustain (see context) going home to refuel is part of the mission (act and report)
  repair: 1.2,              // per damaged carrier kept at sea
  attrition: { zero: 0.3, full: 0.7, caution: 0.15, refit: 1.5 }, // air group strength (share of full groups) at which a force can no longer / still fully do its job; a careful man's threshold is higher; refit: worth of going home to re-equip, x what is missing
  surfaceNight: 0.35,       // share of our carriers' value at risk from battleships within 150 nm at night
  fit: { carry: 0.3, change: 0.9, attack: { tight: 12, judgment: 6, free: 3 } }, // attack: the weight of an attack the Admiral ordered on a target he named (by leash)                        // carrying on; leaving the mission (x 1.3 - initiative)
  turn: 0.15,               // changing what the force is doing (turning toward, away, back to station): orders, signals and time lost
  temper: 0.45,             // temperament: a bold man leans toward going in, a careful one toward holding back (x (aggression - caution) x FORWARD)
  onStation: 0.6,           // share of a station's worth a force keeps when it leaves it to go after them, and comes back
  meek: 0.35,               // how much of that temperament is left against ships that cannot strike back at us (no carriers, no bombers)
  noise: 0.1,               // a commander's hunch: the same for the same choice over a few hours (hunchH), so he does not flip-flop
  hunchH: 6,
  belief: { level: 4, torpShare: { us: 0.25, jp: 0 }, strike: { us: 1, jp: 1.4 } },
            // level: level bombers' hit rate against ships at sea as airmen of 1942 believed it (prewar doctrine, inflated claims),
            // about four times what they got; torpShare: the share of the enemy's land bombers a side expects to come at its ships
            // with torpedoes before they really do (W.landTorp): US admirals remembered Prince of Wales and Repulse (December 1941);
            // strike: what a side's admirals expected a carrier strike on carriers to do, x the real odds (Japanese doctrine: the first
            // blow decides; their airmen's claims after Pearl Harbor and the Indian Ocean ran far ahead of results)
  ready: { base: 0.1, cv: 0.8, reach: 300 },
  drift: { speed: 18, run: 24, out: 0.92, pers: [1.25, 0.75], sight: 45, floor: 0.15 }, // run: kn a force that knows it was found makes; out: engine SEARCH_OUT
            // a moving target's expected drift (knots when the report gives none) over the report's age and the flight; pers: how
            // a careful (first) or bold (second) man reckons it; sight: nm the strike sees at the aim; search: share of the spare
            // radius it can spend searching beyond the aim; floor: the odds of finding them never fall below this
            // committing the strike group: a small cost always, plus the value of keeping it for believed enemy carriers that
            // are not the target and could come within reach (reach: nm beyond our radius) while it is away
  hunt: { search: 250, find: 0.8, strike: 0.75, far: 900 },
            // closing overnight on carriers we expect (a forecast) or saw too long ago or too far off to strike: our dawn search
            // covers about search nm, finds them at best find (x confidence, less the wider their error); strike: the odds the strike
            // that follows finds them in turn; far: nm beyond which they are not worth the steaming
  initiative: { raid: 0.6, reach: 500, hour: [7, 9] },
            // a commander at sea planning his own raid on an enemy base within reach nm (x W.plan.raid, as the in-port planner),
            // looked at once a morning (local hours); it is outside his orders, so his leash decides whether he asks, proposes or goes
  transport: 1.5,           // loaded transports: sinking them stops a landing, worth more than the hulls alone
  urgency: { gain: 3, actNow: 0.85, propose: 0.4, brief: 0.25 },
  deadline: [120, 30],      // minutes before a judgment proposal goes ahead, at low and high urgency
  cooldown: { declined: 12, approved: 12, done: 72, briefed: 24 * 7, open: 6 }, // hours
  raid: { size: { light: 0.5, heavy: 1 }, idle: 0.25, resurprise: 0.6, patrolSee: 20, hold: 24, holdCost: 0.25, learn: 0.6, standoff: 60, launchAt: 140, chances: 0.8, window: 6 },
            // resurprise: odds a second approach goes unseen, falling with the base's search planes (x exp(-patrol / patrolSee));
            // holdCost: share of the value lost by a day's delay; learn: weight of the last strike's real losses; standoff: nm beyond the
            // base's bomber radius to wait out a hold; chances: attacks a raider expects on the day of its strike (the run in, perhaps the pull out; measured: bombers find her in six or seven raids on a major base in ten); window: hours of daylight
            // inside the base's bomber radius that give it one more chance at us (a raider found early in the day, far out)
  base: { searchAgeH: 10, own: 0.3, prey: 1.4, defend: 3, clear: 0.8, frac: 0.85, maxB: 27, maxD: 24, escort: 0.7, maxF: 18 },
            // prey: the worth of enemy carriers to an air base, which keeps its bombers for them; defend: of those close enough to strike it (it fights for its life); clear: planes in the air are not caught on the ground: how much of the danger to the field each one sent escapes;
            // an air base's strikes: searchAgeH = oldest report on ships still worth a strike that searches beyond it (the odds fall
            // with its error and drift, see baseOptions); own = the value of striking an enemy airfield unordered (the bombers are
            // kept for ships; an ordered raid counts in full); frac = share of the bombers sent (up to maxB, maxD); escort = share of fighters (up to maxF)
  cripple: { guard: 1.2, wait: 0.3, again: 0.45, half: 2.5, lone: 1.4, lent: 0.12, run: 60 },
            // a carrier that cannot keep up, with sound ones beside her. guard: worth of the sound carriers' fighters over her, x the odds of another attack
            // (at least half); wait: per hour the sound carriers are held out of the war (up to 8); again: odds that whoever struck us today does it again
            // while daylight lasts, whether or not we know where he is; half: hours held at which half of that has come; lone: how much worse an attack is
            // for her alone; lent: per ship left with her; run: nm the sound carriers open in the next hours
  raided: { again: [0.3, 0.65], half: 5, ship: 0.16, sea: 0.4, slow: 0.25, leave: 0.35, most: 14 },
            // a force bombed in port. again: odds of another attack within a day, with no US carriers believed near and with them; half: daylight hours in which half
            // of that has come; ship: what an attack costs per ship lying there (up to most); sea: how much of that is left at sea, under way and hard to find; slow: more
            // of it per share of the ships hurt; leave: what is lost by breaking off work in port (x initiative the other way)
  crippled: 3,              // exposure weighs this many times more for a carrier force with no deck working (no fighters of its own)
  cover: 0.6,
  route: { time: 0.35, surprise: 1.0, attack: 0.6, searchR: 550, floatR: 250, boats: 2, prior: 1.5, found: 1.2, cvSearch: 250, outer: 400, offsets: [0, 50, -50, 100, -100], maxStretch: 1.8,
           swing: [150, 300, 450], viaStretch: 1.35, viaMax: 6, leg: 0.15, dmgDay: 0.5, foundK: 0.25,
           order: { tight: 4, judgment: 1.5, free: 0.7 }, via: 60 },
            // routes for long transits: time per day at sea (x initiative), surprise kept (raids and strikes, x the share of routes no
            // believed search covers), attack: odds a found force is struck; searchR: a patrol-plane base's search radius (nm);
            // searchR: flying boats' reach (a base believed to hold boats or more patrol planes), floatR: floatplanes'; prior: patrol
            // planes assumed at a believed base for what we do not know of it (x 1 - confidence); found: being found by day costs this
            // (a strike later, surprise gone), x caution; swing: mid-route detours (nm off the straight line); via: routes by way of
            // friendly bases roughly between start and goal (no longer than viaStretch x the straight route, at most viaMax)
            // outer: a dog-leg point this far beyond the approach point; offsets: approach bearings off the direct one; maxStretch: longest route
            // as a multiple of the direct one; order: the weight of an ordered approach by leash (strong, never absolute)
  zone: { fracs: [0.5, 0.85, 1], cover: 1.2, intel: 1.2, scout: 250, hours: 12, nightNear: 0.6, nightNm: 150, centre: 0.5, inshore: 2.5, standOff: 100, order: { tight: 3, judgment: 1.5, free: 0.8 } },
            // inshore: what lying right off the place itself costs, nothing from standOff miles out: planes reach the beach from there as well, and
            // nobody finds her by looking where the fight is
            // a station inside a zone: cover = share of the zone inside our strike reach (0.6) and scouting range (0.4); hours of a day
            // on station their searches have at us; nightNear: per carrier, for lying within nightNm of an enemy base after dark
  support: { mutual: 0.4, split: 0.35, search: 0.35, quiet: 0.6, rels: [0, 45, -45, 90, -90, 180], dists: [20, 40, 60, 80], capNm: 35, strikeNm: 100 },
            // keeping station off a friend we support: mutual = close enough to lend fighters (capNm) and strike together (strikeNm), x the
            // friend's value; split = far enough apart that one search does not find both (x quiet when no threat is believed);
            // search = extra sea our scouts cover, most toward the threat (or on the flanks when none is known)
  company: { near: 120, need: 400, lead: 72, reach: 700, area: 450, gap: 30, hours: 6, half: 24, value: 1, same: 60, meet: 0.5, form: 0.15 },
            // same: nm between two aims that are one target; meet: hours apart at which two strikes still arrive together; form: hours a strike takes to join up
            // friendly carrier forces fighting alongside. near: nm within which their planes count with ours against one target; being close
            // enough to lend fighters and strike together is worth what it is to a supporting force (W.support mutual, capNm, strikeNm),
            // x value x how likely their carriers are to come within need nm beyond their strike radius (forecasts count from lead hours
            // before their date); reach: how far off a friend is still worth closing on; area: how far
            // outside our own mission's waters joining him is still part of it; gap: how close to come; hours: how far ahead an option's
            // effect on the distance between us is looked at; half: hours of steaming to him at which joining is worth half
  posted: 0.25,             // a forecast's danger to a force whose own mission is to be where it points: it was sent there to meet them, so
                            // only a sighting makes it think again; x the usual exposure
  plan: { defend: 2.0, quiet: 0.5, raid: 0.75, rank: [1, 0.7, 0.5, 0.35], covered: 0.4, absence: 6, horizon: 14, urgency: [0.4, 0.8], standing: 21, relief: 6, hotMax: 1.5, match: 2, worth: 0.3, risky: [[0.6, 'some risk'], [1.5, 'dangerous']] },
            // relief: a place is worth sailing for if we can be there within this many days of the landing (the garrison holds about that long). A threatened place counts by its worth to us (threat.worth, from the engine); one worth less than `worth` is not sailed for.
            // covered discounts a quiet area as soon as one force is there, a threatened one only when as many of our decks are bound there as carriers are expected with the landing (match when HYPO has not counted them)
            // defend: value of covering an area (x quiet when no threat is forecast, + 2 per unit of forecast confidence); covered: an area another force already covers
            // urgency: a mission in line with standing priorities is always at least proposed (it carries out Nimitz's own orders), never left for the brief
            // standing: days an approval of a mission for an area holds, so the same force is not asked about the same area every sortie
  samples: 32,              // combat.js runs per expected-effect estimate (private stream seeded per target, deterministic; cached across decisions)
  fatigue: 0.4,             // per strike already flown in the last 12 hours, squared: aircrews, decks and ordnance give out after two a day
  forecastLead: 24,         // hours before its date that a HYPO forecast starts to count as a threat (before that it shapes planning only)
  landTorp: 212 * 1440,     // Japanese land bombers carry torpedoes against ships from this day (Guadalcanal, August); bombs before
};
// tuning from outside (tests, a difficulty setting): merges into the table above and persists
export function tune(over) { for (const k in over) if (typeof over[k] === 'object' && !Array.isArray(over[k])) Object.assign(W[k], over[k]); else W[k] = over[k]; return W; }
const AIR = { jp: { F: 21, D: 18, T: 18 }, us: { F: 27, D: 36, T: 13 } }; // a carrier's air group when the report gives no counts

/* ================= personality ================= */
export const TRAITS = {
  aggressive: { a: 0.35, c: -0.1 }, 'offensive-minded': { a: 0.2, i: 0.1 }, impulsive: { i: 0.2, c: -0.1 }, 'accepts calculated risk': { a: 0.1 },
  'calculated risk': { a: 0.05 }, measured: { c: 0.05 }, methodical: { c: 0.05, i: -0.05 }, 'cool under pressure': { c: -0.05, i: 0.1 },
  cautious: { a: -0.15, c: 0.3 }, 'fuel-conscious': { c: 0.1 }, 'carrier-preserving': { a: -0.05, c: 0.15 }, conservative: { a: -0.1, c: 0.2, i: -0.1 },
  elderly: { i: -0.1 }, pessimistic: { a: -0.15, c: 0.25 }, 'overly cautious': { c: 0.35 }, administrator: { i: -0.1 }, remote: { i: -0.1 },
  gambler: { a: 0.3, c: -0.15 }, 'decisive-battle seeker': { a: 0.1 }, 'hesitant under ambiguity': { i: -0.25 }, 'by-the-book': { i: -0.15 },
  decisive: { i: 0.2 }, 'pushes superiors': { i: 0.15 }, 'risk-taking': { a: 0.25, c: -0.15 }, 'hard-driving': { a: 0.1, i: 0.1 },
  innovative: { i: 0.1 }, 'air-minded': { a: 0.05 }, 'cautious operationally': { c: 0.25 }, 'bold in plan': { a: 0.1 },
  'cautious in exploitation': { c: 0.15 }, persistent: { a: 0.1 }, tenacious: { a: 0.1 }, driving: { i: 0.1 }, deliberate: { i: -0.05 },
  brave: { a: 0.1 }, calm: { c: -0.05 }, dependable: {}, steady: {}, 'aggressive at night': { a: 0.1 },
};
export function personalityOf(traits = [], over = {}) {
  const p = { aggression: 0.5, caution: 0.5, initiative: 0.5 };
  for (const t of traits) { const m = TRAITS[String(t).toLowerCase()]; if (!m) continue; p.aggression += m.a || 0; p.caution += m.c || 0; p.initiative += m.i || 0; }
  for (const k in p) p[k] = cl(over[k] ?? p[k], 0.05, 0.95);
  return p;
}
export const styleOf = p => p.aggression - p.caution > 0.25 ? 'bold' : p.caution - p.aggression > 0.25 ? 'careful' : 'measured';

/* ================= small helpers ================= */
const cl = (x, a, b) => Math.max(a, Math.min(b, x));
const lerp = ([a, b], x) => a + (b - a) * cl(x, 0, 1);
const sig = x => 1 / (1 + Math.exp(-x));
const r1 = x => Math.round(x * 100) / 100;
const hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
const NUM = ['no', 'one', 'two', 'three', 'four', 'five', 'six'];
const num = n => NUM[n] ?? String(n);
const flight = flightH; // hours out, attack and back at 140 knots

/* ================= expected effects, from combat.js itself ================= */
// a believed force as a combat.js target (anchored: believed fleets lying at the base, as fleet targets)
function targetOf(tr, def, warned, anchored = [], aim) {
  const e = tr.est || {};
  if (tr.kind === 'base') return { kind: 'base', warned, ...(aim ? { aim } : {}), anchored: anchored.map(f => ({ carriers: f.carriers, ships: f.ships })),
    base: { air: { fighter: e.fighters || 0, bomber: e.bombers || 0, dive: e.dive || 0, patrol: e.patrol || 0 }, dmg: e.dmg || 0, airfield: e.airfield ?? 2, port: e.port ?? 2, fuel: 1 } };
  const n = tr.kind === 'carriers' ? Math.max(1, e.carriers ?? 1) : 0, A = AIR[def];
  const fPer = e.fighters != null ? e.fighters / n : A.F, bPer = e.bombers != null ? e.bombers / n : A.D + A.T, dShare = A.D / (A.D + A.T);
  const carriers = Array.from({ length: n }, (_, i) => ({ n: 'cv' + i, type: 'CV', f: Math.round(fPer), d: Math.round(bPer * dShare), t: Math.round(bPer * (1 - dShare)), dmg: 0, hits: 0 }));
  const ships = Math.max(0, (e.ships ?? (n ? n * 3 : 6)) - n), bb = Math.min(ships, e.bb || 0);
  const ap = tr.kind === 'transports' ? Math.min(ships, e.transports ?? Math.round(ships * 0.6)) : 0, ca = Math.round((ships - bb - ap) * 0.3);
  return { kind: 'fleet', moving: (tr.spd ?? 10) >= 1, carriers, ships: [{ type: 'BB', count: bb }, { type: 'AP', count: ap }, { type: 'CA', count: ca }, { type: 'DD', count: ships - bb - ap - ca }].filter(s => s.count > 0) };
}
// what a report may really be: the reported kind, or a kind that searchers sometimes report as it (intel.identity)
function asKind(tr, kind) {
  if (kind === tr.kind) return tr;
  const e = { ...tr.est }; if (kind === 'carriers') e.carriers = 1; else { delete e.carriers; delete e.fighters; delete e.bombers; }
  return { ...tr, kind, est: e };
}
function enemyValue(r) {
  const V = W.value; let v = 0, out = 0, ships = 0;
  for (const h of r.hits) {
    if (h.carrier) { const m = h.type === 'CVL' ? V.cvl : 1; v += m * (h.severity === 'sunk' ? V.cvSunk : h.severity === 'light' ? V.cvLight : V.cvOut); if (h.severity !== 'light') out++; }
    else { v += V.ship * (CP.target.value[h.type] || 1) * (/^A[PK]/.test(h.type) ? W.transport : 1) * (h.severity === 'sunk' ? 1 : h.severity === 'damaged' ? 0.4 : 0.1); if (h.severity !== 'light') ships++; }
  }
  if (r.base) { const d = r.base.destroyed; v += (d.bomber + d.dive) * V.bomber + (d.fighter + d.patrol) * V.plane + (r.base.after - r.base.before + (r.base.dock || 0) - (r.base.dock0 || 0)) * V.field + (r.base.burnt || 0) * V.stores; }
  return { v, out, ships, destroyed: r.base ? r.base.destroyedTotal : 0 };
}
// the planes of a raid of the size he was told: a light one sends about half and keeps the rest ready for carriers (to any other target he sends what he likes)
const partOf = (ctx, tr) => ctx.mission.kind === 'raid' && tr?.ref === 'base:' + ctx.mission.target ? W.raid.size[ctx.mission.size] ?? 1 : 1;
const sized = (ctx, tr, mix) => { const k = partOf(ctx, tr); return k === 1 ? mix : { F: mix.F * k, D: mix.D * k, T: mix.T * k }; };
// planes as the attacker's commander expects them to perform: level bombing against ships at sea at the doctrine rate
const believedPlanes = (planes, target) => target.kind === 'fleet' || (target.anchored || []).length
  ? planes.map(p => (CP.types[p.type]?.kind === 'B' && p.role !== 'torpedo') ? { ...p, skill: (p.skill ?? 1) * W.belief.level } : p) : planes;
function ownValue(r, side) {
  const V = W.value; let v = 0;
  for (const h of r.hits) {
    if (h.carrier) v += (h.type === 'CVL' ? 0.5 : 1) * V.ownCV[side] * (h.severity === 'sunk' ? 1 : h.severity === 'light' ? 0.05 : V.ownCVout);
    else v += V.ownShip * (CP.target.value[h.type] || 1) * (h.severity === 'sunk' ? 1 : 0.3);
  }
  if (r.base) v += r.base.destroyedTotal * V.ownPlane[side] + (r.base.after - r.base.before) * V.field;
  return v;
}
// average of W.samples combat.js runs on a private stream seeded by the question, so the same question gets the same answer
// answers are kept across decisions (the same commander asks the same question hour after hour); the key carries the
// time bucket, so the store is simply emptied when it grows large
const CACHE = new Map();
export const clearCache = () => CACHE.clear();
function expect(ctx, key, a, judge, seedKey = key) {
  if (CACHE.has(key)) return CACHE.get(key);
  if (CACHE.size > 4000) CACHE.clear();
  const rnd = makeRng(hash(seedKey)), acc = {}; // the same stream for every question about one target (common random numbers)
  for (let i = 0; i < W.samples; i++) { const o = judge(resolveAttack({ ...a, rnd })); for (const k in o) acc[k] = (acc[k] || 0) + o[k] / W.samples; }
  CACHE.set(key, acc); return acc;
}
// our strike on a track: { v value, lost planes, out carriers knocked out, destroyed planes on the ground, sent }
// a fleet report is weighed over what it may really be (intel.identity: mostly what was reported, sometimes a kind searchers
// mistake for it); a base with believed ships lying at it is worth those ships as well
// joint: planes of other strikes of ours that get there with these, per plane of these (combat.js shares the guns out among them)
function strikeEffect(ctx, tr, planes, warned, joint = 0) {
  const sent = planes.reduce((s, p) => s + p.n, 0);
  if (!sent) return { v: 0, lost: 0, out: 0, ships: 0, destroyed: 0, sent: 0 };
  const anchored = tr.kind === 'base' ? ctx.tracks.filter(x => !x.forecast && x.kind !== 'base' && (x.spd ?? 10) < 1 && gdist(x.pos, tr.pos) <= 30 + (x.err || 0) * 0.5) : [];
  const acc = { v: 0, lost: 0, out: 0, ships: 0, destroyed: 0, sent, kinds: {} };
  for (const { kind, p } of tr.kind === 'base' ? [{ kind: 'base', p: 1 }] : identity(tr)) {
    const t2 = asKind(tr, kind), target = targetOf(t2, ctx.enemy, warned, anchored.map(x => targetOf(x, ctx.enemy, false)), tr.ref === 'base:' + ctx.mission.target ? ctx.mission.aim : null);
    const key = `s|${ctx.side}|${ctx.t >> 10}|${tr.id}|${kind}|${JSON.stringify(t2.est)}|${(t2.spd ?? 10) >= 1}|${anchored.map(x => x.id + x.kind).join(',')}|${warned}${ctx.mission.aim || ''}${joint ? 'j' + r1(joint) : ''}|${planes.map(p => p.type + p.n + (p.role || '')).join(',')}`;
    const e = expect(ctx, key, { t: ctx.t, side: ctx.side, land: ctx.land, joint, planes: believedPlanes(planes, target), target },
      r => { const ev = enemyValue(r); return { v: ev.v + (r.base ? (r.base.after - r.base.before) * W.value.works * (t2.est?.works || 0) : 0), out: ev.out, ships: ev.ships, destroyed: ev.destroyed, lost: r.lost.F + r.lost.D + r.lost.T + r.lost.B }; }, `s|${tr.id}|${kind}|${warned}`);
    for (const k of ['v', 'lost', 'out', 'ships', 'destroyed']) acc[k] += p * (e[k] || 0);
    acc.kinds[kind] = p;
  }
  return acc;
}
// a believed threat striking us: expected value we lose (capScale = share of our fighters left over the fleet)
function threatLoss(ctx, tr, capScale, lent = 0) {
  const en = ctx.enemy, ty = typesFor(en, ctx.t), e = tr.est || {}, Re = ctx.Re;
  let planes, land = false;
  if (tr.kind === 'carriers') {
    const n = Math.max(1, e.carriers ?? 1), A = AIR[en], f = e.fighters ?? A.F * n, b = e.bombers ?? (A.D + A.T) * n, ds = A.D / (A.D + A.T);
    planes = [{ type: ty.F, n: Math.round(f * 0.5) }, { type: ty.D, n: Math.round(b * ds * W.launch) }, { type: ty.T, n: Math.round(b * (1 - ds) * W.launch) }];
  } else {
    land = true; const d = tr.d ?? 0;
    const nB = Math.round(Math.min(e.bombers || 0, W.base.maxB) * W.base.frac); // what we expect them to carry against ships
    const torp = ctx.actorType === 'base' || en !== 'jp' ? 0 : ctx.t >= W.landTorp ? 1 : W.belief.torpShare[ctx.side] || 0, nT = Math.round(nB * torp);
    planes = [{ type: ty.landB, n: nT, role: 'torpedo' }, { type: ty.landB, n: nB - nT },
      { type: ty.landF, n: d <= Re.landF ? Math.round(Math.min(e.fighters || 0, W.base.maxF) * W.base.escort) : 0 }];
  }
  planes = planes.filter(p => p.n > 0);
  if (!planes.length) return 0;
  const tg = ctx.ownTarget(capScale, lent);
  const key = `t|${ctx.side}|${ctx.t >> 10}|${tr.id}|${JSON.stringify(e)}|${r1(capScale)}|${planes.map(p => p.type + p.n + (p.role || '')).join(',')}|${tg.sig}`;
  return expect(ctx, key, { t: ctx.t, side: en, land, planes: believedPlanes(planes, tg.target), target: tg.target }, r => ({ v: ownValue(r, ctx.side) }), `t|${tr.id}`).v;
}

/* ================= the situation as the actor sees it ================= */
function context(actor, view) {
  const side = actor.side, enemy = side === 'us' ? 'jp' : 'us', t = view.t, pos = view.pos;
  const R = rangesFor(side, t), Re = rangesFor(enemy, t), ty = typesFor(side, t);
  const dawn = view.dawn ?? DAWN, dusk = view.dusk ?? DUSK, hour = view.hour;
  const daylight = hour >= dawn && hour < dusk, toDawn = ((dawn - hour) % 24 + 24) % 24;
  const own = view.own || {}, carriers = own.carriers || [], ops = carriers.filter(k => k.dmg < 1);
  const air = { F: 0, D: 0, T: 0 }; for (const k of ops) { air.F += k.f || 0; air.D += k.d || 0; air.T += k.t || 0; }
  const tracks = (view.tracks || []).map(tr => ({ ...tr, d: gdist(pos, tr.pos), brg: gbear(pos, tr.pos) }));
  if (view.base && !tracks.some(x => x.id === view.base.id)) tracks.push({ ...view.base, d: gdist(pos, view.base.pos), brg: gbear(pos, view.base.pos) });
  const spottedH = view.spotted != null ? (t - view.spotted) / 60 : null, spotted = spottedH != null && spottedH < 8;
  // a forecast weeks ahead shapes planning, not evasion; and once carriers have been found near where it expected them, the
  // sightings replace it (it stood for forces we had not found, not for more of them)
  const sighted = tracks.filter(x => !x.forecast && x.kind === 'carriers' && t - x.t < 24 * 60);
  const live = tr => !tr.forecast || (t >= tr.t - W.forecastLead * 60 && t <= (tr.until ?? tr.t + 720) && !sighted.some(x => gdist(x.pos, tr.pos) <= (tr.err || 150) + 250));
  // (the base a mission takes us to counts however far away it is now: the options weigh where they will take us)
  const m = actor.mission || {}, goal = m.kind === 'raid' ? 'base:' + m.target : typeof m.target === 'string' && m.target.startsWith('base:') ? m.target : null;
  const threats = tracks.filter(tr => live(tr)).filter(tr => tr.kind === 'carriers' && (tr.est.carriers ?? 1) > 0 && tr.d <= Re.D + 200
    || tr.kind === 'base' && (tr.est.bombers || 0) >= 6 && tr.d <= Re.landB + 60);
  const exposed = [...threats, ...tracks.filter(tr => tr.ref === goal && tr.kind === 'base' && (tr.est.bombers || 0) >= 6 && !threats.includes(tr))];
  const isBase = actor.type === 'base';
  // friendly carrier forces that can be counted on, nearest first, and how far off each is
  const mates = isBase || !ops.length ? [] : (view.friends || []).filter(f => f.carriers && f.force && !f.force.apart).map(f => ({ ...f, d: gdist(pos, f.pos) })).sort((a, b) => a.d - b.d);
  // a mission to be where the enemy is expected: what is only forecast there is what the force was sent to meet
  const post = m.kind === 'support' ? view.support?.friend?.pos : ['patrol', 'strike', 'cover'].includes(m.kind) && m.target && typeof m.target === 'object' ? m.target : null;
  const weigh = tr => tr.forecast && post && gdist(post, tr.pos) <= (m.r || 150) + Re.D + 200 ? W.posted : 1;
  const shipsSig = JSON.stringify(own.ships || []) + carriers.map(k => `${k.n}${k.f}${k.d}${k.t}${k.dmg}`).join('');
  const ownTarget = (capScale, lent = 0) => isBase
    ? { target: { kind: 'base', warned: true, base: { air: { ...own.air }, dmg: own.dmg || 0, airfield: own.airfield ?? 2 } }, sig: JSON.stringify(own.air) }
    : { target: { kind: 'fleet', moving: true, carriers: carriers.filter(k => k.dmg < 2).map(k => ({ ...k, hits: k.hits || 0 })), ships: own.ships || [],
        cap: Math.round(capOf(carriers, side) * capScale + lent) }, sig: shipsSig + '+' + Math.round(lent) };
  // fighters kept over the fleet when we strike: more when their carriers or bombers are about, more for a careful man
  const cvThreat = threats.some(x => x.kind === 'carriers'), landThreat = threats.some(x => x.kind === 'base');
  const keep = cl((cvThreat ? W.keep.cv : landThreat ? W.keep.land : 0) + W.keep.base + W.keep.caution * (actor.personality.caution - 0.5) * 2, 0.1, W.keep.max);
  const home = view.home || { pos, name: 'base' };
  // how much of the next day the force can stay out before it eats into the fuel it needs to get home
  const sustain = isBase || own.fuel == null ? 1 : cl((own.fuel - gdist(pos, home.pos) * W.fuel.burn - W.fuel.margin) / (W.fuel.burn * 12 * W.fuel.horizon), 0, 1);
  // able: whether the force can still do its job; a carrier task force with no carrier working cannot (a surface force always can)
  // air strength: the planes the working carriers have left against their full groups. A force worn down below about two-thirds is
  // less and less able to do its job (a careful man reckons so sooner), and going home to re-equip is worth more
  const full = ops.reduce((a, k) => a + (k.f0 ?? k.f ?? 0) + (k.d0 ?? k.d ?? 0) + (k.t0 ?? k.t ?? 0), 0), have = ops.reduce((a, k) => a + (k.f || 0) + (k.d || 0) + (k.t || 0), 0) + (own.aloft || []).reduce((a, s) => a + (s.n || 0), 0); // planes away on a strike are still ours
  const airShare = full ? have / full : 1, strength = cl((airShare - W.attrition.zero - W.attrition.caution * ((actor.personality?.caution ?? 0.5) - 0.5)) / (W.attrition.full - W.attrition.zero), 0, 1);
  const able = isBase || !carriers.length ? 1 : ops.length ? strength : 0;
  return { actor, view, side, enemy, t, pos, R, Re, ty, dawn, dusk, hour, daylight, toDawn, own, carriers, ops, air, tracks, spotted, spottedH, sustain, able, airShare, plan: view.plan || null,
    threats, exposed, live, keep, home, land: isBase, mates, weigh, excluded: [], actorType: actor.type, ownTarget, mission: actor.mission || { kind: 'patrol' } };
}

// close enough to a friend to lend fighters (capNm) and to strike together (strikeNm)
export const lendNm = d => sig((W.support.capNm - d) / 8), jointNm = d => sig((W.support.strikeNm - d) / 15);
const mutual = d => 0.4 * lendNm(d) + 0.6 * jointNm(d);
// the friendly carrier forces around us, at the distances an option leaves them (where they are now by default): our share of what
// their strikes do (they fall on one force or another) and the fighters the others can lend
function companyOf(ctx, dist = f => f.d) {
  let n = 0, lent = 0; for (const f of ctx.mates) { const d = dist(f); n += jointNm(d); lent += lendNm(d) * capOf(f.force.carriers, ctx.side); }
  return { share: 1 / (1 + n), lent };
}
// n: how likely their carriers are to come where we or this friend could be fighting them (0 to 1): sightings, and forecasts drawing near;
// fore: whether he is the one nearer to them (1) or we are (0): the force farther off closes on the one at the front
function companyNeed(ctx, f) {
  let n = 0, fore = 0.5; for (const tr of ctx.tracks) {
    if (tr.kind !== 'carriers' || !((tr.est?.carriers ?? 1) > 0) || !(ctx.live(tr) || tr.forecast && tr.t > ctx.t && tr.t - ctx.t < W.company.lead * 60)) continue;
    const his = gdist(f.pos, tr.pos), x = (tr.confidence ?? 0.8) * sig((ctx.Re.D + W.company.need - Math.min(tr.d, his)) / 60);
    if (x > n) { n = x; fore = sig((tr.d - his) / 60); }
  }
  return { n, fore };
}

/* exposure to every believed threat over the next hours, for a given way of acting:
   o.dist(tr) where we will be relative to it, o.H hours before our strike goes in (0 = now), o.supp(tr) share of it we
   expect to knock out first, o.capScale fighters left over the fleet, o.times attacks a bomber base gets at us,
   o.unseen a later approach they have not found, o.mates(f) how far a friendly carrier force will be from us: in company their
   strike falls on one of the forces, and fighters close by are shared */
function exposure(ctx, o) {
  const F = W.find; let risk = 0; const worst = [];
  const day = ctx.daylight || o.dawn; // waiting for dawn: both sides search at first light
  const hEff = o.dawn ? F.window : ctx.daylight ? Math.max(1, Math.min(F.window, ctx.dusk - ctx.hour)) : F.window * 0.5;
  const { share, lent } = companyOf(ctx, o.mates);
  for (const tr of ctx.exposed) {
    const d = o.dist ? o.dist(tr) : tr.d, soon = o.soon ? o.soon(tr) : d, isCV = tr.kind === 'carriers';
    const inR = x => isCV ? sig((ctx.Re.D + 30 - x) / 30) : sig((ctx.Re.landB - x) / 40);
    const known = ctx.spotted && !o.unseen; // o.unseen: a later approach they have not found (yet)
    const ph = !day ? F.night : known ? F.spottedPerH : F.perH * (d < F.near ? F.nearMult : 1);
    // our own strike in the air at them (the plan under way) knocks out part of the threat whatever we do meanwhile
    // (a friend's strike in the air at them does the same)
    const planSupp = Math.max(0, ...[ctx.plan, ...ctx.mates.map(f => f.force.plan)].map(pl => pl && pl.pending && pl.target === tr.id ? pl.supp || 0 : 0));
    const pf = h => 1 - (1 - ph) ** h, already = known ? F.already : 0, supp = Math.max(o.supp ? o.supp(tr) : 0, planSupp), H = o.H || 0;
    // a strike that may already be on its way finds us where we will be soon; later ones where the option takes us
    const p = already * inR(soon) + (1 - already) * (pf(H) + (1 - pf(H)) * pf(hEff) * (1 - supp)) * inR(d);
    const loss = threatLoss(ctx, tr, o.capScale ?? 1, lent) * share * ctx.weigh(tr);
    // a force with no fighters of its own is struck again and again while daylight lasts (their losses over it are small)
    const again = isCV && !ctx.ops.length && ctx.actorType !== 'base' ? 1 + Math.min(1.5, hEff / 4) : 1;
    const r = loss * p * (tr.confidence ?? 0.8) * (tr.kind === 'base' ? o.times ?? 1 : again);
    risk += r; if (r > 0.05) worst.push({ tr, r });
    // tomorrow: carriers left untouched are still there (one horizon for every option: dodging today does not remove them)
    if (isCV) risk += threatLoss(ctx, tr, 1, lent) * share * ctx.weigh(tr) * W.persist * (tr.confidence ?? 0.8) * (1 - supp);
  }
  // battleships close by at night
  if (ctx.actor.type !== 'base' && ctx.carriers.length) for (const tr of ctx.tracks) if (tr.kind === 'surface' && (tr.est.bb || 0) > 0 && !ctx.daylight) {
    const d = o.dist ? o.dist(tr) : tr.d; if (d < 150) { const r = W.surfaceNight * W.value.ownCV[ctx.side] * ctx.carriers.filter(k => k.dmg < 2).length * (d < 100 ? 1 : 0.4) * (tr.confidence ?? 0.8); risk += r; worst.push({ tr, r }); }
  }
  worst.sort((a, b) => b.r - a.r);
  return { risk, worst: worst.map(x => x.tr) };
}

/* ================= option generators (one per actor type) ================= */
const WHAT = tr => tr.kind === 'carriers' ? (tr.est?.carriers === 1 ? 'the enemy carrier' : 'the enemy carriers') : tr.kind === 'base' ? (tr.label || 'the base') : tr.kind === 'transports' ? 'the transports' : 'the enemy force';
const TARGET_VALUE = tr => tr.kind === 'carriers' ? 3 : tr.kind === 'transports' ? 2 : tr.kind === 'base' ? 1.5 : 1;

// planes a carrier force sends with a mix, as combat.js planes; against ships (tr given) with those of the friendly carrier forces
// alongside that can reach them too, now or (later) once we have closed the range together
function cvPlanes(ctx, mix, tr, later) {
  const out = [], decks = ctx.ops.map(k => [k, mix]);
  if (tr && tr.kind !== 'base') for (const f of ctx.mates) if (f.d <= W.company.near && f.force.ready) {
    const rc = later ? { F: 1, D: 1, T: 1 } : reachOf(ctx, gdist(f.pos, tr.pos)), mx = { F: rc.F ? mix.F : 0, D: rc.D ? mix.D : 0, T: rc.T ? mix.T : 0 };
    if (mx.D || mx.T) for (const k of f.force.carriers) if (k.dmg < 1) decks.push([k, mx]);
  }
  for (const [k, mix] of decks) for (const [key, kind] of [['f', 'F'], ['d', 'D'], ['t', 'T']]) {
    const n = Math.round((k[key] || 0) * (mix[kind] || 0) * (kind === 'F' ? 1 : W.launch));
    if (n) out.push({ type: ctx.ty[kind], n, src: k.n });
  }
  return out;
}
// going in together: the friends' planes counted with ours (cvPlanes), and a friend's strike already on its way to the same ships that ours would meet over them
function together(ctx, tr, planes, d) {
  const own = planes.filter(p => ctx.ops.some(k => k.n === p.src)).reduce((a, p) => a + p.n, 0), all = planes.reduce((a, p) => a + p.n, 0); let n = 0, f = null; if (!own) return { ratio: 0 };
  if (d != null) for (const m of ctx.mates) for (const s of m.force.out || []) if (gdist(s.aim, tr.pos) < W.company.same && Math.abs(s.eta - W.company.form - d / 140) < W.company.meet) { n += s.n; f = m; }
  return { ratio: (all - own + n) / own, n, f };
}
const reachOf = (ctx, d, extra = 0) => ({ F: d <= ctx.R.F + extra - W.margin, D: d <= ctx.R.D + extra - W.margin, T: d <= ctx.R.T + extra - W.margin });

function strikeOptions(ctx, tr) {
  const out = [], d = tr.d, hour = ctx.hour;
  const warned = tr.kind === 'base' ? !!tr.est.warned || ctx.spotted : false;
  const escortNeeded = tr.kind === 'carriers' || (tr.kind === 'base' && (tr.est.fighters || 0) > 4);
  const findP = tr.kind === 'base' ? 1 : cl(1 - (tr.err || 0) / 200, 0.35, 1) * Math.sqrt(tr.confidence ?? 0.8); // a base is where the chart has it
  const toward = tr.spd && tr.course != null ? tr.spd * Math.cos((tr.course - (tr.brg + 180)) * Math.PI / 180) : 0;
  const closing = Math.max(6, (ctx.own.fast || 27) - 3 + toward);
  // the first strike of a raid is the raid: it earns what carrying one out is worth, as every option on the way in counted it
  const job = ctx.mission.kind === 'raid' && tr.ref === 'base:' + ctx.mission.target && ctx.view.raid && !ctx.view.raid.strikes;
  const base = { target: tr.id, tr, warned, findP, ...(job ? { raidV: W.value.raid } : {}) };
  // the target moves while the report ages and the strike flies; the strike can search beyond the aim only as far as the
  // fuel left over allows (its longest-legged bombers: shorter ones turn back alone). A thin margin cuts the odds of finding
  // them, so closing first wins near the edge of range; a bold man reckons the drift smaller
  // when they know where we are (we believe we were found), their carriers run: reckon the drift at what they can make
  const ageH = tr.ageH ?? Math.max(0, (ctx.t - tr.t) / 60), spd0 = tr.spd != null ? Math.max(tr.spd, 6) : tr.kind === 'base' ? 0 : W.drift.speed;
  const spd = spd0 && tr.kind === 'carriers' && ctx.spotted ? Math.max(spd0, W.drift.run) : spd0;
  const optimism = lerp(W.drift.pers, ctx.actor.personality?.aggression ?? 0.5);
  const reachFind = (mix, from, H = 0, credit = 0) => {
    if (!spd) return 1;
    // the search the engine flies: only if the strike reaches the aim before (SEARCH_OUT - 0.1) of its radius, then legs of
    // 0.45 of what is left to SEARCH_OUT, at most 70 nm (engine.js startSearch)
    const R = (mix.D ? ctx.R.D : mix.T ? ctx.R.T : ctx.R.F) + credit, left = W.drift.out * R - from;
    const drift = spd * (ageH + H + from / 140) * optimism, look = W.drift.sight + (from < (W.drift.out - 0.1) * R ? Math.min(70, 0.45 * left) : 0);
    return cl(look / Math.max(look, W.drift.sight + drift), W.drift.floor, 1);
  };
  const mk = (kind, mix, extra = {}) => {
    mix = sized(ctx, tr, mix); const planes = cvPlanes(ctx, mix, tr, extra.closeTo != null), J = tr.kind === 'base' ? { ratio: 0 } : together(ctx, tr, planes, extra.closeTo == null ? d : null), eff = strikeEffect(ctx, tr, planes, warned, J.ratio);
    if (J.n) extra = { ...extra, beside: J.f, spares: Math.max(0, strikeEffect(ctx, tr, planes, warned).lost - eff.lost) * Math.min(2, J.n / Math.max(1, eff.sent)) }; // what our going in saves of his planes
    const rf = reachFind(mix, extra.closeTo ?? d, extra.H || 0, extra.closeNm ? W.runIn.kn * flight(d) * W.runIn.credit : 0);
    return { kind, ...base, findP: tr.kind === 'base' ? 1 : findP * rf * W.findCal, reachFind: r1(rf), mix, planes, eff, d, ...extra };
  };
  const reach = reachOf(ctx, d), canAttack = ctx.daylight && hour + d / 140 < ctx.dusk - 0.3;
  const F = keepMix => reach.F ? 1 - keepMix : 0;
  if (canAttack && reach.D && reach.T) out.push(mk('strike', { F: F(ctx.keep), D: 1, T: 1 }));
  if (canAttack && reach.D && !reach.T && ctx.air.T) {
    out.push(mk('strike_dive', { F: F(ctx.keep), D: 1, T: 0 }));
    const closeT = ctx.R.T - W.margin, H2 = Math.max(0, d - closeT) / closing;
    const holdP = cl((ctx.dusk - (hour + H2 + flight(closeT))) / W.holdMargin, 0, 1); // the odds the torpedo planes really get in: thin when the day is nearly used up
    if (holdP > 0) out.push(mk('strike_hold', { F: F(ctx.keep), D: 1, T: 0 }, { hold: 'T', H2, closeT, holdP, wave2: strikeEffect(ctx, tr, cvPlanes(ctx, { T: 1 }, tr, true), warned) }));
  }
  // launch now and run in toward them: the return leg is shorter, so the reach grows
  if (canAttack && !(reach.D && reach.T && (reach.F || !escortNeeded))) {
    const c = W.runIn.kn * flight(d) * W.runIn.credit, rr = reachOf(ctx, d, c);
    if (rr.D && (rr.T && !reach.T || rr.F && !reach.F)) out.push(mk('run_in', { F: rr.F ? 1 - ctx.keep : 0, D: 1, T: rr.T ? 1 : 0 }, { closeNm: W.runIn.kn * flight(d) }));
  }
  // close the range first, then send everything
  const need = escortNeeded ? Math.min(ctx.R.F, ctx.R.T) : ctx.R.T, closeTo = need - W.closeIn; // well inside: the drift since the report eats the edge of range
  if (d > closeTo && d < closeTo + 400) {
    const H = (d - closeTo) / closing, all = mk('close', { F: 1 - ctx.keep, D: 1, T: 1 }, { closeTo, H });
    if (ctx.daylight && hour + H + flight(closeTo) <= ctx.dusk) out.push(all);
    else if (d - closeTo < closing * (ctx.toDawn + 0.5) || !ctx.daylight) out.push({ ...all, kind: 'wait_dawn', H: ctx.daylight ? ctx.toDawn : ctx.toDawn, closeTo: Math.max(closeTo, d - closing * ctx.toDawn) });
  } else if (!canAttack && d <= closeTo + 400) out.push({ ...mk('wait_dawn', { F: 1 - ctx.keep, D: 1, T: 1 }), H: ctx.toDawn, closeTo: d });
  // or close only as far as the dive bombers need: a partial strike hours sooner (the torpedo planes and fighters may not reach)
  const closeD = ctx.R.D - W.margin;
  if (ctx.daylight && closeD > closeTo + 20 && d > closeD && d < closeD + 400) {
    const H = (d - closeD) / closing; if (hour + H + flight(closeD) <= ctx.dusk) out.push(mk('close', { F: 0, D: 1, T: 0 }, { closeTo: closeD, H, partial: true }));
  }
  return out;
}

/* a raid's timing as its commander sees it: when the strike can go in, and how many chances the base's bombers get at us
   before and around it. H hours to launch (at the next dawn unless we are already close in daylight); press = attacks we face
   pressing on: the run in and the pull out, plus a share of one more for the daylight we spend inside their bomber radius
   before launching (found far out early in the day: a long day under their search); now = the same share for the time it
   takes to pull back out of their radius in daylight (found close in: pulling out costs nearly as much as going on);
   resurprise = odds a second approach goes unseen (lower when the base has many search planes) */
function raidTiming(ctx, bt, R) {
  const d = bt.d, fast = (ctx.own.fast || 27) - 3, cruise = ctx.own.cruise || 16, landB = ctx.Re.landB, Wr = W.raid;
  const dayLeft = ctx.daylight ? ctx.dusk - ctx.hour : 0;
  const closeIn = R?.stage === 'strike' || (ctx.daylight && d <= 180);
  const H = closeIn ? Math.max(0, d - Wr.launchAt) / fast : ctx.toDawn;
  const tIn = Math.max(0, d - landB) / cruise;
  const extra = H > dayLeft ? cl((dayLeft - tIn) / Wr.window, 0, 1) : 0;
  const tOut = Math.max(0, landB + 30 - d) / cruise;
  const now = cl(Math.min(dayLeft, tOut) / Wr.window, 0, 1);
  const resurprise = Wr.resurprise * Math.exp(-(bt.est.patrol || 0) / Wr.patrolSee);
  return { H, press: Wr.chances + extra, extra, now, resurprise, dayLeft };
}

// a station off the friend we support: toward the believed threat (carriers first, then bomber bases that could reach the friend), or
// off the friend's heading when none is believed; at { rel, d } (keeps a chosen axis while it is still the threat's)
function stationOpt(ctx, S, at) {
  const f = S.friend, Re = ctx.Re;
  const th = ctx.tracks.filter(x => ctx.live(x) && (x.kind === 'carriers' && (x.est.carriers ?? 1) > 0 && gdist(f.pos, x.pos) <= Re.D + 400
    || x.kind === 'base' && (x.est.bombers || 0) >= 6 && gdist(f.pos, x.pos) <= Re.landB + 200))
    .sort((a, b) => (b.kind === 'carriers') - (a.kind === 'carriers') || gdist(f.pos, a.pos) - gdist(f.pos, b.pos))[0] || null;
  // no threat believed: the axis points at the nearest enemy base we know of (a steady 'enemy side'), else the friend's heading
  const side = th ? null : ctx.tracks.filter(x => x.kind === 'base' && !x.forecast).sort((a, b) => gdist(f.pos, a.pos) - gdist(f.pos, b.pos))[0];
  // the station we hold keeps the axis it was chosen on (the engine steers by it); new candidates take today's
  const now = th ? gbear(f.pos, th.pos) : side ? gbear(f.pos, side.pos) : (f.hdg ?? 0), axis = at.axis != null ? at.axis : now, brg = (axis + at.rel + 360) % 360;
  // relNow: where the station lies against today's picture (what it is worth is judged on that, whatever axis it was chosen on)
  const relNow = ((brg - now + 540) % 360) - 180;
  return { friend: f, rel: at.rel, relNow, d: at.d, axis, enemySide: !!(th || side), threatTr: th, brg, pos: gdest(f.pos, brg, at.d), target: `${f.id}@${at.rel}/${at.d}` };
}
// a station in a commander's words: 'about 40 miles north of TF 8, between them and the enemy'
export function stationWords(st, friendName) {
  const a = Math.abs((((st.relNow ?? st.rel) % 360) + 540) % 360 - 180), threat = st.enemySide ?? st.threat;
  const why = threat ? (a < 30 ? 'between them and the enemy' : a > 150 ? 'on the far side from the enemy' : 'on their flank') : (a < 30 ? 'ahead of them' : a > 150 ? 'astern of them' : 'on their flank');
  return `about ${Math.round(st.d / 5) * 5} miles ${compass(st.brg)} of ${friendName}, ${why}`;
}

// candidate routes to a far goal: straight in, or in from another bearing by way of an approach point (and perhaps a dog-leg
// further out); each leg is a water path from sim/nav.js
function routeOpts(ctx, Rt) {
  const pos = ctx.pos, goal = Rt.goal, A = Rt.A, direct = gbear(goal, pos), out = [], seen = new Set();
  const brgs = W.route.offsets.map(o => (direct + o + 360) % 360);
  if (Rt.approach != null) brgs.push(Rt.approach);
  const walk = pts => { let L = 0, a = pos; const P = [pos]; for (const q of pts) { L += gdist(a, q); P.push(q); a = q; } return { L, P }; };
  const legs = wps => { const pts = []; let a = pos; for (const w of [...wps, goal]) { pts.push(...Rt.nav(a, w)); a = w; } return pts; };
  const mk = (key, wps, brg) => { if (seen.has(key)) return; seen.add(key); const { L, P } = walk(legs(wps)); out.push({ key, wps, brg, L, P }); };
  if (Rt.current) mk(Rt.current.key, Rt.current.wps || [], Rt.current.brg ?? direct); // the route we hold, from where we are now
  mk('direct', [], direct);
  for (const b of brgs) {
    const ap = gdest(goal, b, A), outer = gdest(goal, b, A + W.route.outer), k = Math.round(b / 5) * 5;
    if (Math.abs(((b - direct + 540) % 360) - 180) > 8) mk(`ap${k}`, [ap], b);
    if (gdist(pos, goal) > A + W.route.outer * 0.8) mk(`wide${k}`, [outer, ap], b);
  }
  if (Rt.via) mk('via', [Rt.via.pos], gbear(goal, Rt.via.pos));
  // around the danger in mid-passage: one point off the middle of the straight line, or two off its thirds, either side
  const D = gdist(pos, goal), mid = f => gdest(pos, gbear(pos, goal), D * f);
  if (D > 900) for (const side of [90, -90]) for (const off of W.route.swing) {
    const a = mid(0.5), b1 = gdest(a, (gbear(a, goal) + side + 360) % 360, off); mk(`swing${side > 0 ? 'R' : 'L'}${off}`, [b1], gbear(goal, b1));
    const p1 = mid(0.33), p2 = mid(0.66), q1 = gdest(p1, (gbear(p1, goal) + side + 360) % 360, off), q2 = gdest(p2, (gbear(p2, goal) + side + 360) % 360, off);
    mk(`swing2${side > 0 ? 'R' : 'L'}${off}`, [q1, q2], gbear(goal, q2));
  }
  // by way of our own bases between here and there (the 1942 way to the South Pacific: Palmyra or Christmas, Samoa, Fiji, New Caledonia)
  const ports = (Rt.ports || []).filter(b => gdist(pos, b.pos) > 150 && gdist(b.pos, goal) > 150 && gdist(pos, b.pos) + gdist(b.pos, goal) <= D * W.route.viaStretch)
    .sort((a, b) => gdist(pos, a.pos) + gdist(a.pos, goal) - gdist(pos, b.pos) - gdist(b.pos, goal)).slice(0, W.route.viaMax);
  for (const b of ports) mk(`by:${b.name}`, [b.pos], gbear(goal, b.pos));
  for (const a of ports) for (const b of ports) if (a !== b && gdist(pos, a.pos) < gdist(pos, b.pos) && gdist(a.pos, goal) > gdist(b.pos, goal)
    && gdist(pos, a.pos) + gdist(a.pos, b.pos) + gdist(b.pos, goal) <= D * W.route.viaStretch) mk(`by:${a.name}+${b.name}`, [a.pos, b.pos], gbear(goal, b.pos));
  const Ld = out.find(r => r.key === 'direct').L;
  return out.filter(r => r.L <= Ld * W.route.maxStretch + 50 || r.key === Rt.current?.key);
}
// a route's exposure to believed enemy search and strike, hour by hour along it
// a believed source of search: flying boats out to searchR, floatplanes (or only what we do not know of the base) to floatR, a
// carrier's scouts to cvSearch; hourly odds of a sighting by day, thinning toward the edge of the arcs (more sea per plane)
function searcher(ctx, tr) {
  const base = tr.kind === 'base', cv = tr.kind === 'carriers' && (tr.est.carriers ?? 1) > 0; if (!base && !cv) return null;
  const conf = tr.confidence ?? 0.8, planes = base ? (tr.est.patrol || 0) + W.route.prior * (1 - conf) * (1 + (tr.est.airfield ?? 1)) : 0; // what we do not know of a base, by the size of its field
  const sR = base ? (planes >= W.route.boats ? W.route.searchR : planes > 0 ? W.route.floatR : 0) : W.route.cvSearch;
  if (!sR) return null;
  const reach = base ? ((tr.est.bombers || 0) >= 6 ? ctx.Re.landB : 0) : ctx.Re.D + 30;
  return { sR, reach, conf, ph: dd => dd > sR ? 0 : W.find.perH * (base ? 0.5 + planes / 8 : 1) * 0.55 * 2 * (1 - dd / sR) }; // searches fly by day
}
// a route's exposure to believed enemy search and strike, hour by hour along it: found is the chance some search sees us
// (a strike may follow from anywhere, and surprise is gone); risk is the strikes that could reach us where we are seen
function routeExposure(ctx, Rt, P) {
  const cruise = ctx.own.cruise || 16, tracks = (Rt.tracks || ctx.tracks).filter(x => ctx.live(x));
  let risk = 0, H = 0; const worst = [];
  for (const tr of tracks) {
    const S = searcher(ctx, tr); if (!S) continue;
    let hs = 0, hr = 0;
    for (let i = 1; i < P.length; i++) { const a = P[i - 1], b = P[i], d = gdist(a, b), n = Math.max(1, Math.ceil(d / 40)), br = gbear(a, b);
      for (let k = 0; k < n; k++) { const q = gdest(a, br, d * (k + 0.5) / n), dd = gdist(q, tr.pos), h = d / n / cruise, x = S.ph(dd) * h; hs += x; if (dd <= S.reach) hr += x; } }
    if (!hs) continue;
    H += hs * S.conf;
    if (hr) { const r = (1 - Math.exp(-hr)) * W.route.attack * S.conf * ctx.weigh(tr) * threatLoss(ctx, tr, 1); risk += r; if (r > 0.05) worst.push({ tr, r }); }
    else if (hs * S.conf > 0.1) worst.push({ tr, r: hs * S.conf * 0.1 });
  }
  worst.sort((a, b) => b.r - a.r);
  const unseen = Math.exp(-H);
  return { risk, unseen, found: 1 - unseen, H, worst: worst.map(x => x.tr) };
}
const routeOpt = (ctx, Rt, r, cur) => ({ route: { ...r, goalName: Rt.goalName, kind: Rt.kind }, rKey: r.key, brg: r.brg, replan: !!cur, target: `route:${r.key}`, ...routeExposure(ctx, Rt, r.P) });
// a route in a commander's words: 'swing wide by way of 300 miles east of Rabaul and come in from the east'
export function routeWords(r, describe) {
  const from = `from the ${compass(r.brg)}`;
  if (r.key === 'direct' || !r.wps?.length) return `make straight for ${r.goalName}, coming in ${from}`;
  if (r.key === 'via') return `go by way of ${describe(r.wps[0])} and come in ${from}`;
  if (r.key.startsWith('by:')) return `go by way of ${r.key.slice(3).split('+').join(' and ')}, well clear of their bases, and come in ${from}`;
  if (r.key.startsWith('swing')) return `swing ${compass(gbear(r.P?.[0] || r.wps[0], r.wps[0]))} by way of ${describe(r.wps[0])} to keep clear of their bases, and come in ${from}`;
  return `${r.wps.length > 1 ? 'swing wide by way of' : 'come round by way of'} ${describe(r.wps[0])} and come in ${from}`;
}

// stations inside a zone: its centre, and points toward its rim on eight bearings
function zoneOpt(ctx, Z, pos, key) {
  if (Z.sea) pos = Z.sea(pos); // with sea room all round
  // the centre (the base or force the zone is about) counts for W.zone.centre of it, the rim for the rest
  const rim = [0, 45, 90, 135, 180, 225, 270, 315].map(b => gdest(Z.c, b, Z.r)), Wc = W.zone.centre;
  const cov = R => (gdist(pos, Z.c) <= R ? Wc : 0) + (1 - Wc) * rim.filter(q => gdist(pos, q) <= R).length / rim.length;
  const covS = cov(ctx.R.D - 20), covF = cov(W.zone.scout);
  // what intel says is coming: believed or forecast carriers and landings whose expected position this station puts in strike reach
  let icpt = 0;
  for (const tr of Z.tracks) if (ctx.live(tr) && (tr.kind === 'carriers' && (tr.est?.carriers ?? 1) > 0 || tr.kind === 'transports'))
    icpt += (tr.confidence ?? 0.5) * (tr.kind === 'carriers' ? 1 : 0.7) * sig((ctx.R.D - 20 - gdist(pos, tr.pos)) / ((tr.err || 50) * 0.5 + 20));
  return { zone: true, key, pos, covS, covF, icpt, ...stationExposure(ctx, Z.tracks, pos), target: `zone:${key}`, words: key === 'c0' ? `off ${Z.name}` : /^\d/.test(Z.name || '') && Z.describe ? Z.describe(pos) : `about ${Math.round(gdist(Z.c, pos) / 10) * 10} miles ${compass(gbear(Z.c, pos))} of ${Z.name}` }; // never 'N miles of M miles northeast of X'
}
// a day on a station: their searches and strikes from bases and believed forces around it, battleships close by, and their harbour at night
function stationExposure(ctx, tracks, pos) {
  let risk = 0, found = 0; const worst = [], ops = ctx.carriers.filter(k => k.dmg < 2).length || 1;
  for (const tr of tracks.filter(x => ctx.live(x))) {
    const dd = gdist(pos, tr.pos), base = tr.kind === 'base', cv = tr.kind === 'carriers' && (tr.est.carriers ?? 1) > 0, conf = tr.confidence ?? 0.8;
    let r = 0;
    if (base || cv) {
      const S = searcher(ctx, tr), x = S ? S.ph(dd) * W.zone.hours : 0;
      if (x) { found += x * conf; if (dd <= S.reach) r += (1 - Math.exp(-x)) * W.route.attack * conf * ctx.weigh(tr) * threatLoss(ctx, tr, 1); }
      if (base && dd < W.zone.nightNm) r += W.zone.nightNear * ops * (1 - dd / W.zone.nightNm) * conf; // their harbour, its guns and boats, after dark
    }
    if (tr.kind === 'surface' && (tr.est.bb || 0) > 0 && dd < 150) r += W.surfaceNight * W.value.ownCV[ctx.side] * ops * (dd < 100 ? 1 : 0.4) * conf * 0.5;
    risk += r; if (r > 0.05) worst.push({ tr, r });
  }
  worst.sort((a, b) => b.r - a.r);
  return { risk, found: 1 - Math.exp(-found), worst: worst.map(x => x.tr) };
}

function tfOptions(ctx) {
  if (ctx.view.event === 'raided') return ['stay_port', 'sortie'].map(kind => ({ kind, Y: ctx.view.raided, target: ctx.view.raided.name })); // bombed in port: stay there, or get out?
  if (ctx.view.event === 'crippled') return ['stay_by', 'part'].map(kind => ({ kind, X: ctx.view.cripple, target: ctx.view.cripple.name })); // one question only: does the force stay with her?
  const m = ctx.mission, out = [], ev = ctx.view.event;
  const fast = ctx.own.fast || 27, cruise = ctx.own.cruise || 16;
  const S = m.kind === 'support' ? ctx.view.support : null;
  if (!S || S.current) out.push({ kind: 'carry_on', d: 0, ...(S ? stationOpt(ctx, S, S.current) : {}) });
  if (S) for (const rel of W.support.rels) for (const d of W.support.dists) {
    const o = stationOpt(ctx, S, { rel, d }); const c = S.current;
    if (c && c.rel === rel && c.d === d && Math.abs(((c.axis ?? 0) - o.axis + 540) % 360 - 180) < 20) continue; // that is where we are
    out.push({ kind: 'station', ...o });
  }
  // close on another carrier force to fight alongside it, when their carriers are about or expected
  if (ctx.ops.length && !['raid', 'return', 'support', 'screen'].includes(m.kind)) for (const f of ctx.mates.filter(f => f.d > W.support.capNm + 10 && f.d < W.company.reach).slice(0, 2)) {
    const q = companyNeed(ctx, f); if (q.n > 0.1) out.push({ kind: 'join', friend: f, d: f.d, fore: q.fore, kn: ctx.threats.some(x => !x.forecast) ? fast - 3 : cruise + 4 });
  }
  // a zone holding the enemy: where inside it to keep station (carrying on is the station held, or the centre)
  const Z = ctx.view.zone;
  if (Z) {
    const co = out.find(o => o.kind === 'carry_on'), cur = Z.current;
    for (const o of out) if (o.kind === 'join') { const { covS, covF, icpt } = zoneOpt(ctx, Z, o.friend.pos, 'join'); Object.assign(o, { covers: true, covS, covF, icpt }); } // what of the zone we still cover from there
    if (co) Object.assign(co, zoneOpt(ctx, Z, cur ? cur.pos : Z.c, cur ? cur.key : 'c0'), { target: undefined, replan: !!cur });
    if (cur) out.push({ kind: 'zone', ...zoneOpt(ctx, Z, Z.c, 'c0'), replan: true });
    for (const b of [0, 45, 90, 135, 180, 225, 270, 315]) for (const f of W.zone.fracs) {
      const key = `${b}/${f}`; if (cur && cur.key === key) continue;
      out.push({ kind: 'zone', ...zoneOpt(ctx, Z, gdest(Z.c, b, Z.r * f), key), replan: !!cur });
    }
  }
  // a long transit with a route plan due: the routes in (straight in is carrying on unless a route is already held)
  const Rt = ctx.view.route;
  if (Rt) {
    const rs = routeOpts(ctx, Rt), cur = Rt.current, co = out.find(o => o.kind === 'carry_on');
    ctx._fastestH = Math.min(...rs.map(r => r.L)) / (ctx.own.cruise || 16);
    const held = cur && rs.find(r => r.key === cur.key) || (cur ? null : rs.find(r => r.key === 'direct'));
    if (co && held) Object.assign(co, routeOpt(ctx, Rt, held, cur), { target: undefined, rKey: held.key, held: true });
    const ways = rs.filter(r => r !== held).map(r => ({ kind: 'route', ...routeOpt(ctx, Rt, r, cur) })); out.push(...ways); ctx._quietH = Math.min(co && held ? co.H : 1e9, ...ways.map(w => w.H));
  }
  // targets: fresh, believed, not forecasts; carriers first
  if (ctx.ops.length && !ctx.own.airborne && !((ctx.own.lastLaunchH ?? 99) < 3)) {
    const targets = ctx.tracks.filter(tr => !tr.forecast && (tr.confidence ?? 1) >= 0.3 && tr.kind !== 'base' && tr.d < ctx.R.D + 400
      && !(m.kind === 'raid' && tr.kind !== 'carriers')) // raiders only turn aside for carriers
      .sort((a, b) => TARGET_VALUE(b) - TARGET_VALUE(a) || a.d - b.d).slice(0, 2);
    if (m.kind === 'raid' || (m.kind === 'strike' && typeof m.target === 'string' && m.target.startsWith('base:'))) {
      const bt = ctx.tracks.find(tr => tr.kind === 'base' && tr.ref === (m.kind === 'raid' ? 'base:' + m.target : m.target));
      if (bt && (m.kind !== 'raid' || ctx.view.raid?.stage === 'strike')) targets.push(bt);
    }
    for (const tr of targets) out.push(...strikeOptions(ctx, tr));
  }
  // hunting: carriers we expect (a forecast) or last saw too long ago or too far off to strike: close overnight (or now) to
  // be in reach of where they should be, search at first light, and strike what the search finds
  if (ctx.ops.length && !ctx.own.airborne && m.kind !== 'raid' && m.kind !== 'return' && ctx.actor.type !== 'base') {
    const H_ = W.hunt, standoff = ctx.R.D - 40, closing = Math.max(6, fast - 3);
    const hunted = ctx.tracks.filter(tr => tr.kind === 'carriers' && (tr.est.carriers ?? 1) > 0 && ctx.live(tr) && tr.d > standoff + 30 && tr.d < standoff + H_.far
      && (tr.forecast || ctx.t - tr.t > 360 || tr.d > ctx.R.D + 400)).sort((a, b) => (b.confidence ?? 0.5) - (a.confidence ?? 0.5)).slice(0, 1);
    for (const tr of hunted) {
      const H = (tr.d - standoff) / closing, mix = { F: 1 - ctx.keep, D: 1, T: 1 };
      const findP = H_.find * cl(H_.search / ((tr.err || 50) + H_.search * 0.5), 0, 1) * (tr.confidence ?? 0.5) * H_.strike;
      const eff = strikeEffect(ctx, { ...tr, d: standoff }, cvPlanes(ctx, mix, tr, true), false);
      out.push({ kind: 'hunt', tr, target: tr.id, d: tr.d, closeTo: standoff, H, eff, findP, mix });
    }
  }
  // his own raid: an enemy base within reach, looked at once a morning when nothing of theirs is about (his leash decides
  // whether he asks, proposes or goes ahead and reports)
  if (ctx.ops.length && ev === 'hourly' && ctx.hour >= W.initiative.hour[0] && ctx.hour < W.initiative.hour[1] && !ctx.threats.some(x => x.kind === 'carriers' && !x.forecast)
    && ['patrol', 'strike'].includes(m.kind) && !m.ordered && !m.lying && ctx.actor.type !== 'base' && ctx.sustain > 0.4 && !ctx.carriers.some(k => k.dmg > 0)) {
    const cands = ctx.tracks.filter(tr => tr.kind === 'base' && !tr.forecast && tr.d < W.initiative.reach && (tr.est.airfield ?? 1) + (tr.est.port ?? 1) >= 1).map(tr => {
      const trc = { ...tr, d: W.raid.launchAt }, eff = strikeEffect(ctx, trc, cvPlanes(ctx, { F: 1 - ctx.keep, D: 1, T: 1 }), false);
      return { tr: trc, eff, v: eff.v + W.value.raid };
    }).sort((a, b) => b.v - a.v);
    const best = cands[0];
    if (best) out.push({ kind: 'mission', aim: 'raid', own: true, b: { short: best.tr.label || 'the base' }, tr: best.tr, target: best.tr.id, eff: best.eff, findP: 1, raidV: W.value.raid,
      weight: W.plan.raid * W.initiative.raid, pos: best.tr.pos, area: m.area || 'our area', label: `raid ${best.tr.label || 'the base'}`,
      mission: { kind: 'raid', target: best.tr.ref.slice(5), home: ctx.home.name, source: 'commander' } });
  }
  // raid decisions at their moments
  const R = ctx.view.raid;
  if (m.kind === 'raid' && R) {
    const bt = ctx.tracks.find(tr => tr.kind === 'base' && tr.ref === 'base:' + m.target);
    if (ev === 'spotted' && !R.strikes && bt) {
      out.length = 0;
      const now = strikeEffect(ctx, bt, cvPlanes(ctx, sized(ctx, bt, { F: 1 - ctx.keep, D: 1, T: 1 })), true), tm = raidTiming(ctx, bt, R);
      out.push({ kind: 'press_on', target: bt.id, tr: bt, eff: now, findP: 1, raidV: W.value.raid, timing: tm });
      if (!(R.holds > 0)) { const later = strikeEffect(ctx, bt, cvPlanes(ctx, sized(ctx, bt, { F: 1 - ctx.keep, D: 1, T: 1 })), false), q = tm.resurprise, mix = k => now[k] + (later[k] - now[k]) * q;
        out.push({ kind: 'hold_day', target: bt.id, tr: bt, eff: { v: mix('v'), lost: mix('lost'), out: 0, ships: mix('ships'), destroyed: mix('destroyed'), sent: now.sent, warnedD: now.destroyed, surpriseD: later.destroyed }, findP: 1, raidV: W.value.raid, H: W.raid.hold, timing: tm }); }
      out.push({ kind: 'abort', target: bt.id, tr: bt, timing: tm });
    }
    if (ev === 'struck' && bt) {
      out.length = 0;
      // the second strike sends only what can reach: planes past their radius stay aboard
      const rc = reachOf(ctx, bt.d), mix2 = sized(ctx, bt, { F: rc.F ? 1 - ctx.keep : 0, D: rc.D ? 1 : 0, T: rc.T ? 1 : 0 });
      const again = strikeEffect(ctx, bt, cvPlanes(ctx, mix2), true), last = R.last || {};
      const seenRate = last.sent ? last.lost / last.sent : null;
      if (seenRate != null) again.lost = again.lost * (1 - W.raid.learn) + seenRate * again.sent * W.raid.learn; // what the last strike actually cost
      const timeOk = ctx.daylight && ctx.hour + flight(bt.d) + 1.5 <= ctx.dusk; // rearming takes an hour and a half
      if (timeOk && ctx.ops.length && (mix2.D || mix2.T) && m.size !== 'light') out.push({ kind: 'strike_again', target: bt.id, tr: bt, eff: again, findP: 1, d: bt.d, mix: mix2, H: 1.5 });
      out.push({ kind: 'pull_out', target: bt.id, tr: bt });
    }
  }
  // pull back from the worst threat, or head home (a raid's own moments already carry these choices)
  if (['spotted', 'struck'].includes(ev) && m.kind === 'raid' && R) return out;
  // on the way in, carrying on means carrying out the raid: it is worth what the dawn strike is expected to do, at the risk of
  // being found close in (the same terms the raid was planned on, so the hourly look only changes course on new information)
  if (m.kind === 'raid' && R && !R.strikes && ['approach', 'hold', 'night'].includes(R.stage)) {
    const bt = ctx.tracks.find(tr => tr.kind === 'base' && tr.ref === 'base:' + m.target), co = out.find(o => o.kind === 'carry_on');
    if (bt && co && ctx.ops.length) Object.assign(co, { tr: bt, target: bt.id, raidPlan: true, findP: 1, raidV: W.value.raid, timing: raidTiming(ctx, bt, R),
      eff: strikeEffect(ctx, bt, cvPlanes(ctx, sized(ctx, bt, { F: 1 - ctx.keep, D: 1, T: 1 })), !!bt.est.warned || ctx.spotted) });
  }
  if ((ctx.threats.length && exposure(ctx, {}).risk > 0.1) || ctx.tracks.some(tr => tr.kind === 'surface' && tr.est.bb && tr.d < 200)) {
    const th = [...ctx.threats, ...ctx.tracks.filter(tr => tr.kind === 'surface' && tr.est.bb)].sort((a, b) => a.d - b.d)[0];
    out.push({ kind: 'withdraw_away', from: th, brg: (th.brg + 180) % 360, kn: fast - 4, H: 6 });
  }
  if (m.kind !== 'return' && !['abort', 'pull_out'].some(k => out.some(o => o.kind === k))) out.push({ kind: 'withdraw_home', kn: ctx.threats.length ? fast - 4 : cruise });
  // cover a friend without air cover (one carrier force is enough for that: a second keeps to its own work)
  for (const f of ctx.view.friends || []) if (!f.carriers && !f.covered && f.of !== ctx.actor.id && ctx.ops.length && !((m.kind === 'screen' || m.kind === 'support') && m.target === f.id)) {
    const d = gdist(ctx.pos, f.pos); if (d < 400 && d > 40) out.push({ kind: 'cover', friend: f, d });
  }
  return out;
}

function baseOptions(ctx) {
  const out = [{ kind: 'hold' }], a = ctx.own.air || {}, R = ctx.R;
  // launches that cannot be flown are listed in the trace with the reason, so a quiet base is explainable
  const not = !ctx.daylight ? 'it is dark' : (ctx.own.dmg || 0) >= 2 ? 'the field is out of action' : (ctx.own.coolH || 0) > 0 ? `the crews need another ${Math.ceil(ctx.own.coolH)}h` : null;
  // an enemy base in reach can be struck like a ship (what it holds is believed, it does not move); ships are found by search:
  // an older report is still worth a strike that searches beyond it, at falling odds (see find below)
  for (const tr of ctx.tracks) {
    if (tr.forecast || tr.d > R.landB + 200 || tr.kind === 'base' && (tr.d > R.landB || !(tr.est.airfield ?? 1))) continue;
    const d = tr.d, ageH = tr.kind === 'base' ? 0 : tr.ageH ?? (ctx.t - tr.t) / 60, skip = reason => ctx.excluded.push({ label: `launch at ${WHAT(tr)} (${Math.round(d)} nm)`, reason });
    if (not) { skip(not); continue; }
    if (ageH > W.base.searchAgeH) { skip(`the report is ${Math.round(ageH)}h old`); continue; }
    const nB = d <= R.landB - W.margin ? Math.round(Math.min(a.bomber || 0, W.base.maxB) * W.base.frac) : 0;
    const nD = d <= R.landD - W.margin ? Math.round(Math.min(a.dive || 0, W.base.maxD) * W.base.frac) : 0;
    if (nB < 4 && nD < 6) { skip(d > R.landB - W.margin ? `beyond bomber range (${R.landB} nm)` : (a.bomber || 0) >= 5 ? `beyond dive-bomber range and too few bombers` : 'too few bombers'); continue; }
    if (ctx.hour + flight(d) * 0.8 > ctx.dusk) { skip(`the bombers could not be back before dark (${Math.round(flight(d))}h round trip, ${(ctx.dusk - ctx.hour).toFixed(1)}h of light left)`); continue; }
    const nF = d <= R.landF - W.margin ? Math.round(Math.min(a.fighter || 0, W.base.maxF) * W.base.escort) : 0;
    const role = ctx.side === 'jp' && ctx.t >= W.landTorp ? 'torpedo' : undefined;
    const planes = [{ type: ctx.ty.landB, n: nB, role }, { type: ctx.ty.landD, n: nD }, { type: ctx.ty.landF, n: nF }].filter(p => p.n > 0);
    // finding them: the report's error, and how far they can have moved since it was made against the fuel the bombers have
    // left to search beyond the aim (as for a carrier strike: a bold man reckons the drift smaller)
    let find = 1;
    if (tr.kind !== 'base') {
      const spd = tr.spd != null ? Math.max(tr.spd, 6) : W.drift.speed, RR = nB ? R.landB : R.landD;
      const drift = spd * (ageH + d / 140) * lerp(W.drift.pers, ctx.actor.personality?.aggression ?? 0.5), look = W.drift.sight + (d < (W.drift.out - 0.1) * RR ? Math.min(70, 0.45 * (W.drift.out * RR - d)) : 0);
      find = cl(look / Math.max(look, W.drift.sight + drift), W.drift.floor, 1) * W.findCal;
    }
    const findP = cl(1 - (tr.err || 0) / 200, 0.35, 1) * Math.sqrt(tr.confidence ?? 0.8) * find;
    // an airfield struck on the air group's own initiative is worth less than one its staff ordered: the bombers are kept for ships
    const ordered = ctx.mission.kind === 'strike' && ctx.mission.ordered && ctx.mission.target === tr.id;
    out.push({ kind: 'launch', target: tr.id, tr, d, planes, eff: strikeEffect(ctx, tr, planes, tr.kind === 'base' && !!tr.est.warned), findP, ageH: r1(ageH), nB, nD, nF,
      ...(tr.kind === 'base' && !ordered ? { weight: W.base.own } : tr.kind === 'carriers' ? { weight: d <= ctx.Re.D + 60 ? W.base.defend : W.base.prey } : {}) });
  }
  return out;
}

/* ================= the one scoring function ================= */
// what keeping the strike group in hand is worth: a little always, more for each believed enemy carrier force that is not the
// target and could come within reach while it is away (a strike on lesser ships is easy when no carriers are about)
function readiness(ctx, tr) {
  const reach = (ctx.actorType === 'base' ? ctx.R.landB : ctx.R.D) + W.ready.reach, prize = tr?.kind === 'carriers'; // what the group is being kept for: with carriers in reach, others farther off are no reason to wait
  let r = W.ready.base;
  for (const x of ctx.tracks) if (x.id !== tr?.id && x.kind === 'carriers' && (x.est.carriers ?? 1) > 0 && ctx.live(x) && !(prize && x.d >= tr.d))
    r += W.ready.cv * (x.confidence ?? 0.8) * sig((reach - x.d) / 80);
  return Math.min(r, 2);
}
// a commander's hunch about one choice: steady for W.hunchH hours, different in every campaign (salt)
const hunch = (ctx, o, salt) => hash(`${salt}|${ctx.actor.id}|${o.kind}|${o.target || o.friend?.id || o.area || ''}|${Math.floor(ctx.t / (W.hunchH * 60))}`) / 2147483648 - 1;
// where an option takes the force: what turning costs is weighed against the manoeuvre it is already in (view.doing)
const COURSE = { zone: 'zone', route: 'route', carry_on: 'stay', withdraw_away: 'away', close: 'toward', hunt: 'toward', run_in: 'toward', strike_hold: 'toward', cover: 'cover', join: 'join', station: 'station' };
const courseOf = o => o.kind === 'wait_dawn' ? (o.closeTo < o.d - 20 ? 'toward' : 'stay') : COURSE[o.kind] ?? null;
// what an option amounts to: the ways of attacking now are one choice, closing or waiting for dawn another, and so on
const FAMILY = { strike: 'attack', strike_dive: 'attack', strike_hold: 'attack', run_in: 'attack', launch: 'attack', strike_again: 'attack', press_on: 'attack',
  close: 'approach', wait_dawn: 'approach', hunt: 'approach', carry_on: 'stay', station: 'station', hold: 'stay', withdraw_away: 'away', withdraw_home: 'home', abort: 'home', pull_out: 'home', hold_day: 'hold_day' };
const family = o => o.kind === 'mission' ? o.label : o.zone ? 'zone:' + o.key : o.rKey && o.kind === 'route' ? 'route' : FAMILY[o.kind] || o.kind; // routes in from the same way are one choice
// how far forward an option leans (for temperament): going in +1, holding back -1
const FORWARD = { press_on: 1, strike: 1, strike_dive: 1, strike_hold: 1, run_in: 1, close: 1, strike_again: 1, launch: 1, wait_dawn: 0.5, hunt: 0.7,
  hold_day: -1, abort: -1, pull_out: -1, withdraw_away: -1, hold: -1, withdraw_home: -0.5, stay: -0.5 };
const COMMITS = new Set(['strike', 'strike_dive', 'strike_hold', 'run_in', 'close', 'wait_dawn', 'launch']); // options that commit the strike group
// where an option takes the force (bearing and knots), or null for staying about where it is
function motionOf(o, ctx) {
  const fast = ctx.own.fast || 27, cruise = ctx.own.cruise || 16;
  if (o.kind === 'withdraw_away') return { brg: o.brg, kn: o.kn || fast - 4 };
  if (o.kind === 'hunt') return { brg: gbear(ctx.pos, o.tr.pos), kn: fast - 3 };
  if (o.kind === 'carry_on' && ctx.plan?.to) return gdist(ctx.pos, ctx.plan.to) > 20 ? { brg: gbear(ctx.pos, ctx.plan.to), kn: ctx.plan.kn || fast - 3 } : null;
  if (o.kind === 'withdraw_home' || o.kind === 'abort') return ctx.home?.pos ? { brg: gbear(ctx.pos, ctx.home.pos), kn: o.kn || cruise } : null;
  const to = o.kind === 'close' || o.kind === 'run_in' ? o.tr?.pos : o.pos || o.friend?.pos || o.route?.wps?.[0] || null;
  return to && gdist(ctx.pos, to) > 20 ? { brg: gbear(ctx.pos, to), kn: o.kind === 'close' || o.kind === 'run_in' ? fast - 3 : cruise } : null;
}
// how far a friendly carrier force will be from us some hours into an option (it is reckoned to stay about where it is)
function gapAfter(o, ctx, f) {
  const H = W.company.hours;
  if (o.kind === 'join' && o.friend.id === f.id) return Math.max(W.company.gap, f.d - o.kn * H);
  const m = ctx.mission, post = o.pos || (o.kind !== 'carry_on' || ctx.plan?.to ? null : ctx.view.keeps || (m.target && typeof m.target === 'object' && gdist(ctx.pos, m.target) > (m.r || 150) ? m.target : null));
  const mv = post ? { brg: gbear(ctx.pos, post), kn: Math.min(ctx.own.cruise || 16, gdist(ctx.pos, post) / H) } : motionOf(o, ctx);
  return mv ? gdist(gdest(ctx.pos, mv.brg, mv.kn * H), f.pos) : f.d;
}
// planes expected to ditch coming home if we take option o: each strike flies back to where we will be when it arrives;
// past its fuel, the engine loses W.recover.share of it (softened over W.recover.soft nm)
function recoveryLoss(ctx, o) {
  const mv = motionOf(o, ctx); let lost = 0;
  for (const a of ctx.own.aloft) {
    const Q = a.out && a.aim ? a.aim : a.pos, pre = a.out && a.aim ? gdist(a.pos, a.aim) : 0;
    let F = ctx.pos; for (let i = 0; i < 2; i++) { const H = (pre + gdist(Q, F)) / 140; F = mv ? gdest(ctx.pos, mv.brg, mv.kn * H) : ctx.pos; }
    const short = pre + gdist(Q, F) - a.left;
    lost += a.n * W.recover.share / (1 + Math.exp(-short / W.recover.soft));
  }
  return lost;
}
function score(o, ctx, pers, salt) {
  const p = {}, V = W.value, m = ctx.mission;
  const A = lerp(W.pers.value, pers.aggression), C = lerp(W.pers.risk, pers.caution), I = lerp(W.pers.wait, pers.initiative);
  const ownPlane = V.ownPlane[ctx.side], tr = o.tr;
  o.inside = insideMission(o, ctx);
  if (o.Y) { // bombed in port: stationary targets, and whoever did it may come again while the light lasts
    const Y = o.Y, Q = W.raided, near = ctx.tracks.some(t => t.kind === 'carriers' && !t.forecast && t.d < 350 && ctx.t - t.t < 1440), left = ctx.daylight ? Math.max(0, ctx.dusk - ctx.hour) : 0, odds = Q.again[near ? 1 : 0] * (0.4 + 0.6 * (1 - 0.5 ** (left / Q.half))) * (1 + 0.3 * (Y.raids - 1)), loss = Q.ship * Math.min(Q.most, Y.ships);
    if (o.kind === 'stay_port') p.risk = -odds * loss * C; else { p.risk = -odds * loss * Math.min(1, Q.sea + Q.slow * Y.hurt / Math.max(1, Y.ships) * 4) * C; p.delay = -Q.leave * (1.5 - pers.initiative); }
    p.noise = hunch(ctx, o, salt) * W.noise; o.parts = Object.fromEntries(Object.entries(p).map(([k, v]) => [k, r1(v)])); o.score = r1(Object.values(p).reduce((a, b) => a + b, 0)); return o;
  }
  if (o.X) { // a crippled carrier: the whole force held to her speed, or the sound carriers clear of it and she alone with a few escorts
    const X = o.X, Q = W.cripple, own = V.ownCV[ctx.side], left = ctx.daylight ? Math.max(0, ctx.dusk - ctx.hour) : 0, h = Math.min(X.H, left), struck = ctx.view.hitH != null && ctx.view.hitH < 12;
    const odds = struck ? Q.again * (1 - 0.5 ** (h / Q.half)) * Math.min(1, left / 3) : 0, seen = exposure(ctx, {}), away = exposure(ctx, { dist: x => x.d + Q.run, soon: x => x.d + Q.run * 0.4 }), n = X.sound, all = n + X.hurt * 0.6, her = X.hurt * 0.6 / all;
    if (o.kind === 'stay_by') { p.risk = -(seen.risk * (1 + 0.5 * h / 6) + odds * own * 0.5 * all) * C; p.guard = Q.guard * X.hurt * (0.5 + 0.5 * Math.min(1, odds * 2 + seen.risk / 3)); p.time = -Q.wait * Math.min(8, X.H) * I; }
    else { p.risk = -(seen.risk * her * Q.lone + away.risk * (1 - her) + odds * own * 0.5 * (X.hurt * 0.6 * Q.lone + n * 0.25)) * C; p.lent = -Q.lent * X.n; }
    o.worst = seen.worst; p.noise = hunch(ctx, o, salt) * W.noise; o.parts = Object.fromEntries(Object.entries(p).map(([k, v]) => [k, r1(v)])); o.score = r1(Object.values(p).reduce((a, b) => a + b, 0)); return o;
  }
  const strikeLike = ['strike', 'strike_dive', 'strike_hold', 'run_in', 'close', 'wait_dawn', 'launch', 'press_on', 'hold_day', 'strike_again'].includes(o.kind);
  // what it achieves
  const bel = tr?.kind === 'carriers' ? W.belief.strike[ctx.side] ?? 1 : 1;
  if (o.eff) {
    let v = o.eff.v * o.findP * bel;
    if (o.kind === 'strike_hold') v += o.wave2.v * W.wave2 * o.findP * o.holdP;
    if (o.kind === 'wait_dawn' && tr.kind !== 'base') v *= W.dawnFind; // a base will still be there at first light
    // (hunt: findP already holds the dawn search finding them and the strike that follows finding them in turn)
    if (o.raidV) v += o.raidV;
    p.value = v * (o.weight ?? 1) * A;
    let lost = o.eff.lost * (o.findP ?? 1) + (o.kind === 'strike_hold' ? o.wave2.lost * W.wave2 * o.holdP : 0);
    // a strike that does not find them searches on to the end of its fuel, and some of it ditches coming home
    if (o.planes && o.findP != null) lost += (1 - o.findP) * W.ditchMiss * o.planes.reduce((a, x) => a + x.n, 0);
    p.loss = -lost * ownPlane * C;
    if (o.spares) p.joint = o.spares * (o.findP ?? 1) * ownPlane * C; // the friend's strike has fewer guns to itself
  }
  if (o.kind === 'cover') { // worth most when something believed could reach the friend
    const near = ctx.tracks.some(x => !x.forecast && (x.kind === 'carriers' && gdist(o.friend.pos, x.pos) <= ctx.Re.D + 200 || x.kind === 'base' && (x.est.bombers || 0) >= 6 && gdist(o.friend.pos, x.pos) <= ctx.Re.landB));
    p.value = W.cover * (o.friend.value ?? 2) * (near ? 1 : 0.3) * A;
  }
  if (o.zone || o.covers) { // a station in the zone (or beside a friend): how much of the zone we cover, and whether what is expected is in reach
    p.cover = W.zone.cover * (0.6 * o.covS + 0.4 * o.covF) * A;
    if (o.icpt > 0.02) p.intercept = W.zone.intel * Math.min(2, o.icpt) * A;
  }
  if (o.zone) { // ...how long to get there, keeping to the zone ordered
    const Z = ctx.view.zone, lw = W.zone.order[ctx.actor.leash || 'judgment'] ?? W.zone.order.judgment;
    p.found = -W.route.found * 0.5 * o.found * C; // a day on station inside their search arcs (half: we are there to be near them)
    p.time = -W.route.time * gdist(ctx.pos, o.pos) / (ctx.own.cruise || 16) / 24 * I;
    if (Z.ashore) p.inshore = -W.zone.inshore * Math.max(0, 1 - gdist(o.pos, Z.c) / W.zone.standOff);
    const out = gdist(o.pos, Z.c) - Z.r; if (out > 5) p.ordered = -lw * out / Z.r;
  }
  if (o.route) { // a route: the days it takes, the surprise it keeps, the ordered approach
    const Rt = ctx.view.route, hrs = o.route.L / (ctx.own.cruise || 16);
    const dmgd = ctx.carriers.filter(k => k.dmg === 1).length + (ctx.ops.length ? 0 : ctx.carriers.filter(k => k.dmg >= 2).length);
    p.time = -W.route.time * Math.max(0, hrs - (ctx._fastestH ?? hrs)) / 24 * I * (1 + W.route.dmgDay * dmgd) - W.route.leg * (o.route.wps?.length || 0); // time is priced against the fastest route in (the passage itself is the job, and going home pays no time either); damaged carriers: every extra day at sea counts more; each dog-leg is a cost of its own (a plain course is easier to keep, to fuel for and to be found on by our own side)
    p.found = -W.route.found * (Math.exp(-(Rt.kind === 'return' ? Math.min(o.H, ctx._quietH ?? 0) : 0) * W.route.foundK) - Math.exp(-o.H * W.route.foundK)) * C; // (the way home has to be made now or later, so it too is priced against the quietest there is: putting it off must not look free) // expected sightings, softly capped: a long run past many bases is not 'found once' like a short one
    if (Rt.kind === 'raid' || Rt.kind === 'strike') p.surprise = W.route.surprise * o.unseen * A;
    const lw = W.route.order[ctx.actor.leash || 'judgment'] ?? W.route.order.judgment;
    if (Rt.approach != null) p.ordered = -lw * Math.sqrt((1 - Math.cos((o.brg - Rt.approach) * Math.PI / 180)) / 2); // 30 degrees off already counts
    if (Rt.via) p.ordered = (p.ordered || 0) - (o.route.P.some(q => gdist(q, Rt.via.pos) <= W.route.via) || o.route.wps.some(q => gdist(q, Rt.via.pos) <= W.route.via) ? 0 : lw * 0.6);
  }
  if (o.friend && o.rel != null) { // a support station: near enough to help, far enough apart, and widening the search
    const S = W.support, fv = o.friend.value ?? 2, d = o.d, threat = !!o.threatTr, rr = (o.relNow ?? o.rel) * Math.PI / 180;
    p.mutual = S.mutual * fv * mutual(d) * A;
    p.split = S.split * fv * sig((d - 25) / 6) * (threat ? 1 : S.quiet) * A;
    p.search = S.search * Math.min(1, d / 80) * (threat ? 0.5 + 0.5 * Math.cos(rr) : 0.6 + 0.4 * Math.abs(Math.sin(rr))) * A;
  }
  // carrier forces that can fight side by side: what an option leaves of it (a force under a support order weighs its own friend above)
  const gaps = new Map(ctx.mates.map(f => [f.id, gapAfter(o, ctx, f)]));
  if (o.rel == null && !['raid', 'return'].includes(m.kind) && ctx.actorType !== 'base' && o.kind !== 'mission' && o.kind !== 'stay') {
    let v = 0; for (const f of ctx.mates) if (f.d < W.company.reach) {
      const joins = o.kind === 'join' && o.friend.id === f.id, near = joins ? mutual(W.company.gap) * 0.5 ** ((f.d - W.company.gap) / o.kn / W.company.half) * (0.5 + 0.5 * o.fore) : mutual(gaps.get(f.id));
      if (near > 0.01) v = Math.max(v, W.support.mutual * (f.value ?? 2) * W.company.value * near * companyNeed(ctx, f).n);
    }
    if (v > 0.02) p.mutual = v * A;
  }
  const stationValue = (m.value != null ? m.value : m.kind === 'patrol' || m.kind === 'screen' || m.kind === 'support' || m.kind === 'cover' ? V.patrol : m.kind === 'raid' ? V.raid * 0.5 : m.kind === 'invade' ? V.invade : 0.1) * A * ctx.able;
  if ((o.kind === 'carry_on' && !o.raidPlan) || o.kind === 'station' || o.kind === 'route') p.value = stationValue * ctx.sustain; // every route does the job
  // a raid at its launch point earns nothing by waiting: the raid is the strike. Holding on there costs the day, and with it the surprise and the fuel
  if (o.kind === 'carry_on' && m.kind === 'raid' && ctx.view.raid?.stage === 'strike' && ctx.ops.length) { p.value = 0; p.delay = -W.raid.idle; }
  if (o.kind === 'mission' && !o.eff) p.value = o.value * A;   // the planner: being where a defended area needs us
  if (o.kind === 'stay') p.value = 0;
  // the plan under way: carrying on keeps the held second wave coming (anything else gives it up)
  if (o.kind === 'carry_on' && ctx.plan?.v2) p.plan = ctx.plan.v2 * A;
  // risk to our own carriers (or to the base's planes on the ground)
  const fast = ctx.own.fast || 27;
  const ex = {
    strike: { supp: x => x === tr && x.kind === 'carriers' ? Math.min(0.95, W.firstStrike * o.eff.out * bel / Math.max(1, x.est.carriers ?? 1)) : 0, capScale: 1 - (o.mix?.F || 0) },
    close: { H: o.H, dist: x => x === tr ? o.closeTo : Math.max(30, x.d - (o.d - (o.closeTo || o.d))), supp: x => x === tr && x.kind === 'carriers' ? Math.min(0.95, W.firstStrike * o.eff.out * bel / Math.max(1, x.est.carriers ?? 1)) : 0, capScale: 1 - (o.mix?.F || 0) },
    stay: {},
  };
  let how = ex.stay;
  if (['strike', 'strike_dive', 'strike_hold', 'launch', 'strike_again'].includes(o.kind)) how = ex.strike;
  if (o.kind === 'run_in') how = { ...ex.strike, dist: x => Math.max(30, x.d - o.closeNm * 0.5) };
  if (o.kind === 'close') how = ex.close;
  if (o.kind === 'wait_dawn') how = { ...ex.close, H: 1, dawn: true, soon: x => x.d, supp: x => ex.close.supp(x) * 0.5 }; // a race at first light
  if (o.kind === 'hunt') how = { ...ex.close, H: Math.min(o.H, 6), dawn: !ctx.daylight, soon: x => x.d, supp: x => ex.close.supp(x) * o.findP }; // in their reach at first light, a race if both searches find
  if (o.kind === 'mission' && o.tr) how = { dist: x => x === tr ? W.raid.launchAt : x.d, H: 0, times: W.raid.chances };
  // pressing on (or carrying on with the approach): the dawn strike's exposure, with one more chance for the base for the
  // daylight we will spend inside its bomber radius before launching (o.timing, see raidTiming)
  if (o.kind === 'press_on' || o.raidPlan) how = { dist: x => x === tr ? W.raid.launchAt : x.d, soon: x => x.d, H: 0, times: o.timing.press, dawn: !ctx.daylight };
  if (o.kind === 'withdraw_away' || o.kind === 'withdraw_home' || o.kind === 'abort' || o.kind === 'pull_out' || o.kind === 'hold_day') {
    const away = o.kind === 'withdraw_away' ? o.brg : o.kind === 'withdraw_home' ? gbear(ctx.pos, ctx.home.pos) : tr ? (tr.brg + 180) % 360 : 0;
    const open = x => (o.kn || fast - 4) * Math.max(-0.3, Math.cos((away - (x.brg + 180)) * Math.PI / 180));
    how = { dist: x => x.d + open(x) * 6, soon: x => x.d + open(x) * 1.5 };
    // holding a day: first the pull back, inside their radius in daylight for o.timing.now of a chance
    if (o.kind === 'hold_day') how = { dist: x => x.kind === 'base' ? x.d : Math.max(x.d, ctx.Re.landB + W.raid.standoff), soon: x => x.d, times: o.timing.now };
  }
  if (o.kind === 'join') { const mv = motionOf(o, ctx), at = H => gdest(ctx.pos, mv.brg, Math.min(mv.kn * H, Math.max(0, o.d - W.company.gap))), p6 = at(6), p1 = at(1.5); how = { dist: x => gdist(p6, x.pos), soon: x => gdist(p1, x.pos) }; }
  if (o.kind === 'cover') how = { dist: x => Math.min(x.d, gdist(o.friend.pos, x.pos)) };
  if (o.pos && o.rel != null) how = { dist: x => gdist(o.pos, x.pos), soon: x => x.d };
  const e = o.route || o.zone ? { risk: o.risk, worst: o.worst } : exposure(ctx, { ...how, mates: f => gaps.get(f.id) });
  if (o.kind === 'hold_day') { // ...then the second approach, found again or not
    const ap = { dist: x => x === tr ? W.raid.launchAt : x.d, soon: x => x === tr ? W.raid.launchAt : x.d, times: W.raid.chances, dawn: true }, q = o.timing.resurprise;
    const seen = exposure(ctx, ap), unseen = exposure(ctx, { ...ap, unseen: true });
    e.risk += seen.risk * (1 - q) + unseen.risk * q; e.worst = e.worst.length ? e.worst : seen.worst;
  }
  // a force that cannot put up fighters has no defence of its own: being found, and being struck, weigh far more
  const crippled = ctx.actorType !== 'base' && ctx.carriers.length && !ctx.ops.length ? W.crippled : 1;
  const air = o.kind === 'launch' && ctx.own.air, aloft = air ? cl(((o.nB || 0) + (o.nD || 0) + (o.nF || 0)) / Math.max(1, (air.fighter || 0) + (air.bomber || 0) + (air.dive || 0) + (air.patrol || 0)), 0, 1) * W.base.clear : 0;
  p.risk = -e.risk * C * crippled * (1 - aloft); o.worst = e.worst;
  if (p.found) p.found *= crippled;
  // waiting: the target fades as the fix ages
  const H = o.kind === 'strike_again' || o.kind === 'wait_dawn' ? 0 : o.H || 0; // waiting for dawn is priced by W.dawnFind
  if (o.eff && H > 0) p.delay = -(p.value || 0) * I * (tr?.kind === 'base' ? W.raid.holdCost * H / 24 : 1 - Math.exp(-H / (ctx.spotted ? W.delay.spottedTau : W.delay.tau))); // a base does not slip away
  // daylight: coming back after dark costs planes
  if (o.eff && o.d != null && strikeLike && !['close', 'wait_dawn', 'press_on', 'hold_day'].includes(o.kind)) {
    const back = ctx.hour + flight(o.kind === 'run_in' ? o.d - o.closeNm * 0.5 : o.d) + (o.kind === 'strike_again' ? 1.5 : 0);
    if (back > ctx.dusk) p.daylight = -(o.eff.sent - o.eff.lost) * W.night * ownPlane * C;
  }
  if (o.kind === 'run_in') p.rendezvous = -o.eff.sent * W.runIn.miss * ownPlane * C;
  // committing the strike group gives up keeping it for something better; striking from where we are keeps us on the job
  const commits = COMMITS.has(o.kind), onJob = commits && o.inside && ctx.actor.type !== 'base';
  if (commits) p.ready = -readiness(ctx, tr) * A;
  if (onJob) p.station = stationValue * ctx.sustain;
  const n12 = ctx.own.launches12 || 0;
  if (n12 && ['strike', 'strike_dive', 'strike_hold', 'run_in', 'close', 'strike_again'].includes(o.kind)) p.fatigue = -W.fatigue * n12 * n12 * C;
  // fuel and damage: everything but going home burns into the reserve
  if (o.kind === 'join' && o.inside) p.value = stationValue * ctx.sustain; // still on the job, side by side
  if (o.kind === 'withdraw_away' && o.inside) p.value = stationValue * 0.5; // a temporary pull-back keeps us roughly on station
  if (o.absence) p.absence = -o.absence * C;
  if (o.kind === 'withdraw_home' && ctx.ops.length && ctx.able < 1 && ctx.actor.type !== 'base') p.refit = W.attrition.refit * (1 - ctx.able); // a worn-down air group goes home to be made up
  if (o.kind === 'mission' && o.own) p.fit = -W.fit.change * (1.3 - pers.initiative) * ctx.able; // his own raid takes him off the job he was given
  if (ctx.actor.type !== 'base' && ctx.own.fuel != null && o.kind !== 'mission' && o.kind !== 'stay') {
    // every route home is going home: what damage costs on the way is priced by its days at sea (p.time), not as a penalty on all but one
    const homeward = ['withdraw_home', 'abort', 'pull_out'].includes(o.kind) || m.kind === 'return' && (o.kind === 'carry_on' || o.kind === 'route');
    const kn = ['strike', 'strike_dive', 'strike_hold', 'launch', 'carry_on'].includes(o.kind) ? 12 : fast - 3;
    const extra = o.kind === 'hold_day' ? W.raid.hold * (ctx.own.cruise || 16) * W.fuel.burn : 0;
    const after = ctx.own.fuel - W.fuel.burn * kn * W.fuel.horizon - extra;
    const reserve = gdist(ctx.pos, ctx.home.pos) * W.fuel.burn + W.fuel.margin;
    if (!homeward && after < reserve) p.fuel = -(reserve - after) * W.fuel.short;
    const dmgd = ctx.carriers.filter(k => k.dmg === 1).length;
    const lost = ctx.ops.length ? 0 : ctx.carriers.filter(k => k.dmg >= 2).length; // a carrier force without its carriers goes back to be re-formed
    if (!homeward && !(m.kind === 'return' && o.kind === 'withdraw_away') && dmgd + lost) p.repair = -(dmgd + lost) * W.repair * (ctx.ops.length ? 0.5 : 1);
  }
  // doctrine: one coordinated strike with every plane (the torpedo planes split and drag down their fighters for the dive bombers);
  // sending the dive bombers alone while torpedo planes sit aboard goes against it, the more so for a careful man
  // (holding them for a second wave is a plan to close and send them in: no cost)
  if (o.kind === 'strike_dive' && tr?.kind === 'carriers' && ctx.air?.T > 0) p.doctrine = -W.doctrine.split * pers.aggression; // a bold man throws everything in; a careful one may keep his torpedo squadrons back but still strikes
  // our planes in the air come home to where we will be: moving away lengthens their way back past their fuel (they ditch)
  if (ctx.own.aloft?.length && ctx.actor.type !== 'base') { const lost = recoveryLoss(ctx, o); if (lost > 0.05) p.recover = -lost * ownPlane * C; }
  // mission fit, then a little noise
  // (a mission the fuel cannot sustain is ending anyway: staying earns less, and going home leaves less of it behind)
  if (o.kind === 'carry_on' || onJob || o.kind === 'join' && o.inside || ((o.kind === 'route' || o.kind === 'zone') && !o.replan)) p.fit = W.fit.carry * ctx.sustain * ctx.able; // with no route held yet every route starts level
  const course = ctx.actor.type === 'base' ? null : courseOf(o), now = ctx.view.doing ? courseOf({ kind: ctx.view.doing, closeTo: 0, d: 99 }) ?? 'stay' : 'stay';
  if (course && course !== now && !((o.kind === 'route' || o.kind === 'zone') && !o.replan)) p.turn = -W.turn;
  const fwd = o.kind === 'mission' ? (o.aim === 'raid' ? 0.5 : 0) : o.kind === 'station' ? Math.cos((o.relNow ?? o.rel) * Math.PI / 180) * Math.min(1, o.d / 60) * (o.threatTr ? 1 : 0.3) : FORWARD[o.kind] || 0;
  const meek = tr && tr.kind !== 'carriers' && !(tr.kind === 'base' && (tr.est?.bombers || 0) >= 6) ? W.meek : 1; // caution is about what can hit back
  if (fwd) p.temper = W.temper * (pers.aggression - pers.caution) * fwd * meek;
  if (!o.inside && o.kind !== 'mission') p.fit = -W.fit.change * (1.3 - pers.initiative) * (o.kind === 'withdraw_home' ? ctx.sustain : 1) * ctx.able; // an idle force has no mission to leave
  // an attack the Admiral ordered: going in is what he asked for, anything else is not doing it (strong, never absolute: the odds still count)
  if (m.kind === 'strike' && m.ordered && typeof m.target === 'string' && (ctx.actor.type === 'base' || ctx.ops.length)) { // (a force that can no longer fly is released from it)
    const aw = W.fit.attack[ctx.actor.leash || 'judgment'] ?? W.fit.attack.judgment;
    if (FAMILY[o.kind] === 'attack' && o.target === m.target) p.orders = aw;
    else if (FAMILY[o.kind] === 'approach' && o.target === m.target) p.orders = aw * 0.7; // closing to reach them is carrying out the order too
    else if (o.kind !== 'mission') p.orders = -aw * 0.5;
  }
  // a heavy raid is one strike after another as long as the day and the losses allow: the second weighs as an order
  if (m.kind === 'raid' && m.size === 'heavy' && ctx.view.raid?.strikes === 1 && o.kind === 'strike_again') p.orders = W.fit.attack[ctx.actor.leash || 'judgment'] ?? W.fit.attack.judgment;
  // told to go back to a base he has just raided: the same weight, for the strike and for whatever brings it on
  if (m.kind === 'raid' && m.ordered && ctx.ops.length) {
    const aw = W.fit.attack[ctx.actor.leash || 'judgment'] ?? W.fit.attack.judgment, on = o.tr?.ref === 'base:' + m.target;
    p.orders = o.raidPlan || on && (FAMILY[o.kind] === 'attack' || o.kind === 'press_on') ? aw : on && (FAMILY[o.kind] === 'approach' || o.kind === 'wait_dawn' || o.kind === 'hold_day') ? aw * 0.7 : -aw * 0.5;
  }
  p.noise = hunch(ctx, o, salt) * W.noise;
  o.parts = Object.fromEntries(Object.entries(p).map(([k, v]) => [k, r1(v)]));
  o.score = r1(Object.values(p).reduce((a, b) => a + b, 0));
  return o;
}

function insideMission(o, ctx) {
  const m = ctx.mission, R = ctx.R, center = m.target && typeof m.target === 'object' ? m.target : null;
  if (ctx.actor.type === 'base') return true;
  if (o.X) return true; // how he sails his ships is a commander's own affair
  if (['carry_on', 'wait_dawn', 'press_on', 'hold_day', 'strike_again', 'pull_out', 'stay'].includes(o.kind)) return true;
  if (o.kind === 'mission') return false;
  // going home to refuel when the fuel will not stretch any further is part of every mission
  if (o.kind === 'withdraw_home' || o.kind === 'abort') return m.kind === 'return' || o.kind === 'withdraw_home' && ctx.sustain < W.fuel.bingo;
  if (o.kind === 'join') return !center || gdist(o.friend.pos, center) <= (m.r || 150) + W.company.area; // in the same waters: how the two keep together is their own affair
  if (o.kind === 'cover') return (m.kind === 'screen' || m.kind === 'support' || m.kind === 'cover') && m.target === o.friend.id;
  if (o.kind === 'station' || o.kind === 'route' || o.kind === 'zone') return true;
  if (o.kind === 'withdraw_away' && m.kind === 'strike' && m.nimitz) return false; // the Admiral ordered this attack: breaking off is his to approve
  if (o.kind === 'withdraw_away') return m.kind === 'return' || !center || gdist(gdest(ctx.pos, o.brg, (o.kn || 23) * 6), center) <= (m.r || 150) + 150;
  // strikes and closing: self-defence against carriers in reach is always allowed; otherwise the target must be in the mission's area
  const tr = o.tr; if (!tr) return true;
  if (tr.kind === 'carriers' && tr.d <= R.D + 30 && o.kind !== 'close') return true;
  if (m.kind === 'return') return false;
  if (m.kind === 'strike') return true;
  if (m.kind === 'raid') return tr.kind === 'base' || tr.kind === 'carriers' && o.kind !== 'close';
  if (center) return gdist(tr.pos, center) <= (m.r || 150) + R.D;
  return o.kind !== 'close';
}

/* ================= reasons, in a commander's voice ================= */
// Nimitz's commanders speak to him; a Japanese commander's reasons go to the log in his own terms
const voice = (c, us, jp) => c.side === 'us' ? us : jp;
// when a report is from, or (a forecast) when it is for
const ageWords = (tr, c) => { const h = (c.t - tr.t) / 60; if (!tr.forecast) return `${Math.round(tr.ageH ?? h)}h old`; return h >= -2 ? 'expected about now' : h > -36 ? `expected in about ${Math.round(-h)}h` : `expected in about ${Math.round(-h / 24)} days`; };
function hourWords(c) {
  if (!c.daylight) return 'at night';
  const h = c.hour; return h < c.dawn + 1.5 ? 'just after dawn' : h < 11 ? 'in the morning' : h < 14 ? 'around midday' : h < c.dusk - 3.2 ? 'in the afternoon' : 'late in the day';
}
const kindsWords = (mix, c) => { const k = [mix.D && 'dive bombers', mix.T && 'torpedo planes', mix.F && 'fighters'].filter(Boolean); return c.actorType === 'base' ? '' : andList(k); };
function doing(o, c) {
  const what = o.tr ? WHAT(o.tr) : '', m = c.mission, esc = o.mix?.F ? ' with fighter escort' : ' without escort';
  switch (o.kind) {
    case 'sortie': return 'I am taking the ships to sea before they come again';
    case 'stay_port': return 'we are staying in port';
    case 'part': return `I am leaving ${o.X.name} with a few escorts to make for ${c.home.name}`;
    case 'stay_by': return `we are staying with ${o.X.name} until she can move`;
    case 'zone': return `I am taking station ${o.words}`;
    case 'route': return `we will ${routeWords(o.route, c.view.route.describe)}`;
    case 'station': return `I am taking station ${stationWords(o, o.friend.name)}`;
    case 'carry_on': return o.zone ? `we keep our station ${o.words}` : o.route ? `we will ${routeWords(o.route, c.view.route.describe)}` : m.kind === 'support' && o.friend ? `we keep our station ${stationWords(o, o.friend.name)}` : m.kind === 'patrol' ? 'I am staying on patrol' : m.kind === 'raid' ? 'we carry on with the raid' : m.kind === 'return' ? `we keep on for ${c.home.name}` : m.kind === 'screen' || m.kind === 'cover' ? 'we stay with the force we are covering' : 'we carry on as ordered';
    case 'strike': return `I am launching ${partOf(c, o.tr) < 1 ? 'about half our bombers' : 'everything we have'} at ${what}${partOf(c, o.tr) < 1 ? ' and keeping the rest ready for their carriers' : ''}${o.mix.F ? '' : ', the bombers going without escort'}`;
    case 'strike_dive': return `I am sending the dive bombers${esc} now and keeping the torpedo planes aboard`;
    case 'strike_hold': return `I am launching the dive bombers${esc} now and will send the torpedo planes in once we close to their range`;
    case 'run_in': return `I am launching the ${kindsWords(o.mix, c)} now and running in toward them at ${W.runIn.kn} knots to shorten the flight home`;
    case 'close': return `I am closing to about ${Math.round(o.closeTo / 5) * 5} miles so ${o.partial ? 'the dive bombers can reach them' : 'everything can go'}, launching in about ${Math.max(1, Math.round(o.H))} hour${Math.round(o.H) > 1 ? 's' : ''}`;
    case 'wait_dawn': return `we will strike at first light${o.closeTo < o.d - 20 ? ' and close the range overnight' : ''}`;
    case 'hunt': return `I am closing on where ${o.tr.forecast ? 'HYPO expects' : 'we last had'} ${what}, to about ${Math.round(o.closeTo / 10) * 10} miles${c.daylight ? '' : ' by first light'}, to search for them and strike what we find`;
    case 'withdraw_away': return `I am opening the range to the ${compass(o.brg)} for now`;
    case 'withdraw_home': return `we are heading for ${c.home.name}`;
    case 'cover': return `I am closing on ${o.friend.name} to put our fighters over them`;
    case 'join': return `I am closing on ${o.friend.name} so we can fight together`;
    case 'press_on': return `we are pressing on to ${what}`;
    case 'hold_day': return 'I am pulling back for a day and will come in again from another direction';
    case 'abort': return `I am calling off the raid on ${what}`;
    case 'strike_again': return `I am rearming for a second strike on ${what}`;
    case 'pull_out': return c.mission.lure ? `that is enough for this raid, and we are pulling back from ${what} to lie in wait for their carriers` : `that is enough for this raid, and we are withdrawing from ${what}`;
    case 'launch': return `${o.nB ? `${o.nB} bombers` : `${o.nD} dive bombers`}${o.nB && o.nD ? ` and ${o.nD} dive bombers` : ''} are taking off to attack ${what}${o.nF ? `, with ${o.nF} fighters as escort` : ', without fighter escort'}`;
    case 'mission': return o.own ? `I would like to ${o.label}: a night run in, a strike at dawn, then home` : `I recommend we ${o.label.replace(/ \(.*\)$/, '')}, in line with your priority for ${o.area}`;
    case 'stay': return 'I recommend we stay in port for now';
    case 'hold': return 'we are keeping our bombers on the ground for now';
  }
  return o.kind;
}
const GERUND = { sortie: 'putting to sea', stay_port: 'staying in port', part: 'leaving her', stay_by: 'staying with her', carry_on: 'carrying on', strike: 'launching everything now', strike_dive: 'sending the dive bombers alone', strike_hold: 'a partial strike now',
  run_in: 'running in', close: 'closing first', wait_dawn: 'waiting for dawn', hunt: 'going after them', withdraw_away: 'pulling back', withdraw_home: 'going home', cover: 'covering them', join: 'joining them',
  zone: 'another station', route: 'another route', station: 'another station', press_on: 'pressing on', hold_day: 'holding off a day', abort: 'calling it off', strike_again: 'another strike', pull_out: 'pulling out', launch: 'launching', hold: 'holding', stay: 'staying in port' };
const gerund = o => o.kind === 'mission' ? (o.aim === 'raid' ? `raiding ${o.b.short}` : `covering ${o.area}`) : GERUND[o.kind] || o.kind;
const threatWords = (o, c) => { const t = (o.worst || [])[0] || o.from; if (!t) return 'attack'; return t.kind === 'carriers' ? 'their carriers' : t.kind === 'base' ? `the bombers at ${t.label || 'their base'}` : 'their battleships tonight'; };
// how many, in words: 'about two', 'one', 'a few'
const about = n => n >= 1.5 ? `about ${num(Math.round(n))}` : n >= 0.7 ? 'one' : 'perhaps one';
const planesWord = n => `${n >= 8 ? 'around ' + (Math.round(n / 5) * 5 || Math.round(n)) : about(n)} plane${Math.round(n) === 1 ? '' : 's'}`;
const pct = x => `${Math.round(x * 10) * 10} percent`;
const AIMED = { port: 'wreck the docks, so that little gets in', fuel: 'burn a good part of their fuel and stores' };
function pro(part, o, c, r) {
  const e = o.eff, tr = o.tr, tm = o.timing;
  switch (part) {
    case 'value':
      if (o.kind === 'cover') return `${o.friend.name} has no air cover`;
      if (o.kind === 'mission' && !o.eff) return o.hot ? 'it puts us where HYPO expects the fight' : `${o.area} is on your list and needs covering`;
      if (o.kind === 'carry_on' && !e) return voice(c, 'it is the job you gave us', 'it is our assigned task');
      if (!e) return null;
      if (o.kind === 'hold_day') return `a second approach has about a ${pct(tm.resurprise)} chance of catching them unready${e.surpriseD >= 3 ? `, with ${planesWord(e.surpriseD)} on the ground instead of ${planesWord(e.warnedD).replace('around ', '')}` : ''}`;
      if (tr?.kind === 'carriers' && e.out >= 0.4) return `there is a fair chance of putting ${e.out >= 1.5 ? num(Math.round(e.out)) : 'one'} of their carriers out of action`;
      if (tr?.kind === 'base') {
        // a handful of planes is not a reason worth giving; below that the airfield itself is the prize
        const what = [e.destroyed >= 6 && `catch ${planesWord(e.destroyed)} on the ground`, e.ships >= 0.5 && `hit ${about(e.ships)} of the ships lying there`].filter(Boolean);
        const A = c.mission.kind === 'raid' && tr.ref === 'base:' + c.mission.target && AIMED[c.mission.aim]; if (A) return `we can ${A}${o.kind === 'press_on' || o.warned ? ', even with them warned' : ''}`;
        return what.length ? `we should ${what.join(' and ')}${o.kind === 'press_on' || o.warned ? ', even with them warned' : ''}` : `we can wreck the ${tr.est.airfield === 0 ? 'wharves and stores there' : 'airfield and what is parked on it'}${o.kind === 'press_on' || o.warned ? ', even with them warned' : ''}`;
      }
      if (e.ships >= 0.5) return `we should sink or cripple ${about(e.ships)} of ${tr.kind === 'transports' ? 'the transports and their escort' : 'their ships'}`;
      if (tr?.kind === 'carriers') return 'even a few hits will slow their carriers down';
      return `nothing better is in reach and ${WHAT(tr)} is worth a try`;
    case 'guard': return 'our fighters are all the cover she has';
    case 'absence': return null;
    case 'plan': return 'it keeps the second wave coming, as planned';
    case 'refit': return `our air group is down to ${pct(c.airShare)} of its strength and needs making up`;
    case 'time': return o.X ? 'the rest of us are wanted elsewhere' : 'it is the quickest way there';
    case 'found': return `it keeps us clear of their search planes${(o.worst || [])[0]?.kind === 'base' ? ` from ${o.worst[0].label}` : ''}`;
    case 'cover': return `it keeps ${c.view.zone?.name || 'the area'} inside our strike range`;
    case 'surprise': return 'it keeps us clear of their search planes, so we have the best chance of surprise';
    case 'ordered': return Number.isFinite(c.view.route?.approach) ? `it brings us in from the ${compass(c.view.route.approach)} as you ordered` : 'it goes the way you ordered';
    case 'orders': return o.parts.orders > 0 ? 'you ordered the attack' : null;
    case 'mutual': { const f = o.friend || c.mates[0]; return `we ${o.kind === 'join' ? 'will be' : 'stay'} close enough to help ${f.name} with fighters and strikes`; }
    case 'split': return `one search plane will not find us both`;
    case 'search': return `it widens the sea our scouts cover${o.threatTr ? ' toward the enemy' : ''}`;
    case 'joint': return `we go in with ${o.beside.name}, and their guns cannot fire at both of us`;
    case 'fit': return voice(c, 'it is what you sent us to do', 'it is what the operation calls for');
    case 'risk':
      if (['strike', 'strike_hold', 'strike_dive', 'run_in', 'launch'].includes(o.kind) && tr?.kind === 'carriers') return 'hitting their carriers first is the best protection for ours';
      if (o.kind === 'press_on' && tm) return tm.H < 4 ? `we can launch within ${Math.max(1, Math.round(tm.H))} hour${Math.round(tm.H) > 1 ? 's' : ''}, and pulling back would leave us under ${threatWords(o, c)} for most of the day anyway` : `pulling back would not get us out of reach of ${threatWords(o, c)} any sooner`;
      if (FAMILY[o.kind] === 'attack' && r && FAMILY[r.kind] === 'approach') return `it does not take us any closer to ${threatWords(r, c)}`;
      if (o.kind === 'hold_day' && tm) return tm.extra > 0.3 ? `pressing on would keep us inside the range of ${threatWords(o, c)} all day while they know where we are` : `it gives ${threatWords(o, c)} fewer chances at us while they are looking for us`;
      if (o.kind === 'sortie') return 'ships at anchor are easy targets if they come again';
      if (o.kind === 'stay_port') return 'there is work to finish here';
      if (o.kind === 'part') return `the sound carrier${o.X.sound > 1 ? 's' : ''} would be hit as well if they come again`;
      if (o.kind === 'stay_by') return 'she would not last alone';
      return `it keeps us out of reach of ${threatWords(o, c)}`;
    case 'ready': return c.tracks.some(x => x.kind === 'carriers' && c.live(x)) ? `it keeps our ${c.actorType === 'base' ? 'bombers' : 'air group'} ready for their carriers` : null;
    case 'loss': return o.kind === 'hold_day' ? 'catching them unready would cost us fewer planes' : 'it keeps our losses down';
    case 'delay': return o.kind === 'press_on' ? `the strike can go in ${tm && tm.H < 4 ? 'within hours' : 'at first light'} instead of a day later${(tr.est.bombers || 0) < 6 ? `, and ${WHAT(tr)} has few bombers to hit back with` : (o.parts.risk || 0) > -0.3 ? ', and the bombers there are not much of a threat to us' : ''}` : `we can hit them now${r?.H >= 1 ? ` instead of in about ${num(Math.round(r.H))} hour${Math.round(r.H) > 1 ? 's' : ''}` : ''}`;
    case 'repair': return c.ops.length ? 'the damaged carriers need a yard' : 'we cannot fight without our carriers and need a yard';
    case 'temper': return o.parts.temper > 0 ? (FORWARD[o.kind] > 0 ? voice(c, 'I would rather keep the initiative', 'the initiative is ours to keep') : 'I would rather not take the chance') : null;
  }
  return null;
}
function con(part, o, c) {
  const tm = o.timing;
  switch (part) {
    case 'value': return o.eff ? `would do too little to ${WHAT(o.tr)} to be worth it` : 'would give up the chance to hurt them';
    case 'loss': return `would cost us about ${Math.round(o.eff?.lost || 0)} planes${o.mix && !o.mix.F && o.tr?.kind === 'carriers' ? ' going in without fighters' : ''}`;
    case 'risk':
      if (o.kind === 'mission') return `would put us under ${threatWords(o, c)}`;
      if (o.kind === 'press_on' && tm?.extra > 0.3) return `would keep us inside the range of ${threatWords(o, c)} for the rest of the day, and they already know where we are`;
      return `would leave us open to ${threatWords(o, c)}${c.spotted ? ', and they already know where we are' : ''}`;
    case 'delay': return o.tr?.kind === 'base' ? (o.kind === 'hold_day' ? `would cost us a day, and they may find us again` : 'would cost us time and give them time to get ready') : `would give them time to slip away${c.spotted && c.threats.length ? ' or find us first' : ''}`;
    case 'daylight': return 'would bring the planes back after dark';
    case 'fuel': return 'would run our fuel too low';
    case 'repair': return c.ops.length || c.carriers.some(k => k.dmg === 1) ? 'would keep damaged carriers at sea' : 'would keep the force at sea without its carrier';
    case 'fit': return voice(c, 'would take us off the mission you gave us', 'would take us off our assigned task');
    case 'rendezvous': return 'would risk planes missing the moving rendezvous';
    case 'fatigue': return `would send tired crews out again (${num(c.own.launches12 || 0)} strike${(c.own.launches12 || 0) === 1 ? '' : 's'} flown since this morning)`;
    case 'absence': return `would leave us too far away if HYPO is right about ${o.absWhere || 'their next move'}`;
    case 'ready': return c.tracks.some(x => x.kind === 'carriers' && x.id !== o.tr?.id && c.live(x) && !(o.tr?.kind === 'carriers' && x.d >= o.tr.d)) ? `would tie up our ${c.actorType === 'base' ? 'bombers' : 'air group'} while their carriers may still turn up` : `would tie up our ${c.actorType === 'base' ? 'bombers' : 'air group'} for too little`;
    case 'turn': return 'would mean another change of course';
    case 'found': return `would take us through the search arcs of ${(o.worst || [])[0]?.kind === 'base' ? `their flying boats at ${o.worst[0].label}` : 'their search planes'}`;
    case 'lent': return 'would cost us part of our screen';
    case 'time': { if (o.X) return `would hold us here for about ${num(Math.round(o.X.H))} hours`; if (!o.route) return null; const h = Math.max(1, Math.round(o.route.L / (c.own.cruise || 16) - (c._fastestH || 0))); return `would take about ${h} hour${h === 1 ? '' : 's'} longer`; } // only a route's length is worth saying
    case 'ordered': return Number.isFinite(c.view.route?.approach) ? `would not bring us in from the ${compass(c.view.route.approach)} as you ordered` : 'would not go the way you ordered';
    case 'orders': return 'would not carry out the attack you ordered';
  }
  return null;
}
function lead(c, o) {
  const ev = c.view.event, R = c.view.raid;
  if (c.actorType === 'tf' && c.mission.kind === 'raid' && ev === 'spotted' && o.tr) return `A Japanese search plane has found us about ${Math.round(o.tr.d / 10) * 10} miles from ${WHAT(o.tr)}${o.tr.est.bombers ? `, which we believe holds about ${o.tr.est.bombers} bombers` : ''}, ${hourWords(c)}.`;
  if (ev === 'struck' && R?.last) return `The strike is back. About ${R.last.destroyed} of their planes destroyed for ${R.last.lost} of ours.`;
  if (o.route || o.zone) return ''; // which way to go, or where to keep station: the choice explains itself
  const tr = o.tr || o.from || (o.worst || [])[0] || c.tracks.find(x => !x.forecast && x.kind !== 'base');
  const fuel = c.own.fuel != null && c.own.fuel < 0.35 && o.kind !== 'withdraw_home' ? ' Fuel is low.' : '';
  if (!tr) return fuel.trim() || (c.ops.length || c.actorType === 'base' ? '' : 'Our carriers cannot operate aircraft.');
  if (tr.kind === 'base') { const n = tr.est?.bombers || 0; return `We are about ${Math.round(tr.d / 10) * 10} miles from ${tr.label || 'their base'}${n >= 6 ? `, which we believe holds about ${n} bombers` : ''}, ${hourWords(c)}.${c.spotted ? ' They have spotted us.' : ''}${fuel}`; }
  const ageH = Math.round(tr.ageH ?? (c.t - tr.t) / 60), what = describe(tr, c.pos).replace(', about', ' about');
  const s = c.actorType === 'base' && ageH < 2 ? `Our patrol has found ${what}` : tr.forecast ? `The codebreakers expect ${what}, ${ageWords(tr, c)}` : ageH >= 2 ? `A report ${num(ageH)} hours old puts ${what}` : `We have a report of ${what}`;
  return `${s}, ${hourWords(c)}.${c.spotted ? ' They have spotted us.' : ''}${fuel}`;
}
const NEGATIVE = new Set(['found', 'time', 'ordered', 'risk', 'loss', 'delay', 'daylight', 'fuel', 'repair', 'rendezvous', 'absence', 'fatigue', 'ready', 'turn']);
const ASKING = { ask: 'With your permission, ', propose: 'Unless you say otherwise, ', brief: 'If you agree, ' };
function why(c, chosen, runner, leadText, mode, bodyOnly) {
  const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s, d = doing(chosen, c);
  let text = [bodyOnly ? null : leadText ?? lead(c, chosen), ASKING[mode] && !d.startsWith('I recommend') ? ASKING[mode] + d : cap(d)].filter(Boolean).join(' ');
  if (!runner) return text + '.';
  // the parts that decided it, largest first; what an option achieves is judged net of the waiting it needs
  const P = (o, k) => k === 'value' ? (o.parts.value || 0) + (o.parts.delay || 0) : o.parts[k] || 0;
  const diffs = Object.keys({ ...chosen.parts, ...runner.parts }).filter(k => k !== 'noise')
    .map(k => ({ k, d: P(chosen, k) - P(runner, k) })).filter(x => x.d > 0.05).sort((a, b) => b.d - a.d);
  const ok = x => NEGATIVE.has(x.k) ? ['risk', 'loss', 'delay', 'ready', 'time', 'ordered', 'found', 'repair'].includes(x.k) : P(chosen, x.k) > 0.05;
  // (when nothing stands out, the smallest real edge, and failing that the commander's temperament, carries it)
  const small = Object.keys(chosen.parts).filter(k => k !== 'noise' && k !== 'temper').map(k => ({ k, d: P(chosen, k) - P(runner, k) })).filter(x => x.d > 0).sort((a, b) => b.d - a.d);
  const p = diffs.find(x => ok(x) && x.k !== 'temper' && pro(x.k, chosen, c, runner)) || small.find(x => ok(x) && pro(x.k, chosen, c, runner)) || ((chosen.parts.temper || 0) - (runner.parts.temper || 0) > 0.03 ? { k: 'temper' } : null);
  const ns = diffs.filter(x => x.k !== p?.k && (runner.parts[x.k] || 0) < -0.05 && con(x.k, runner, c)), n = ns[0], n2 = ns[1] && ns[1].d >= 0.5 * n.d ? ns[1] : null;
  // going home because the fuel will not stretch: that is the reason, whatever else spoke for it
  const dry = ['withdraw_home', 'abort'].includes(chosen.kind) && diffs[0] && (c.sustain < W.fuel.bingo || n?.k === 'fuel'), pw = dry ? 'fuel is low' : p && pro(p.k, chosen, c, runner); if (pw) text += `, because ${pw}`; // never 'because null'
  text += '.';
  if (n && !dry && chosen.score - runner.score < 2) { // the alternative's drawback only when it was a real contender
    const K = ', and they already know where we are'; let a = con(n.k, runner, c), b = n2 ? con(n2.k, runner, c) : '';
    if (b && (a.includes(K) || b.includes(K))) { a = a.replace(K, ''); b = b.replace(K, '') + K; }
    text += ` ${cap(gerund(runner))} ${a}${b ? ' and ' + b : ''}.`;
  }
  return text;
}

/* ================= leash, proposals and the decision ================= */
const HOMEWARD = { abort: 1, withdraw_home: 1 }; // breaking off for home is one idea however it comes up: a no to calling off a raid is a no to turning back for fuel an hour later
const keyOf = (actor, o) => HOMEWARD[o.kind] ? `${actor.id}|home|` : `${actor.id}|${o.kind}|${o.target || o.friend?.id || ''}`;
export function note(actor, key, what, t) { const L = actor.ledger = actor.ledger || {}; (L[what] = L[what] || {})[key] = t; if (what !== 'open') delete (L.open || {})[key]; }
const recent = (actor, what, key, t, hours) => { const x = actor.ledger?.[what]?.[key]; return x != null && t - x < hours * 60; };
function authority(actor, o, t) {
  const key = keyOf(actor, o);
  if (o.inside) return { mode: o.kind === 'withdraw_home' ? 'act_report' : 'act', key }; // giving up the mission for fuel is his to decide, and he says so
  const leash = actor.leash || 'judgment', u = o.urgency;
  const escalate = leash === 'free' || u >= (leash === 'judgment' ? W.urgency.propose : W.urgency.brief); // urgent enough to go past the weekly brief
  if (recent(actor, 'open', key, t, W.cooldown.open) || (!escalate && recent(actor, 'briefed', key, t, W.cooldown.briefed))) return { mode: 'pending', key };
  if (leash === 'free' || (leash === 'judgment' && recent(actor, 'approved', key, t, W.cooldown.approved))) return { mode: 'act_report', key }; // a yes holds for a while, like a no: the same move again is reported, not asked again
  if (leash === 'judgment') return u >= W.urgency.actNow ? { mode: 'act_report', key } : u >= W.urgency.propose ? { mode: 'propose', key, deadline: t + Math.round(lerp(W.deadline, (u - W.urgency.propose) / (W.urgency.actNow - W.urgency.propose))) } : { mode: 'brief', key };
  return u >= W.urgency.brief ? { mode: 'ask', key } : { mode: 'brief', key };
}
const TIME_CRITICAL = { hunt: 0.5, strike: 1, strike_dive: 1, strike_hold: 1, run_in: 1, launch: 1, close: 0.8, cover: 0.7, withdraw_away: 0.8, abort: 0.9, wait_dawn: 0.5, mission: 0.3 };
function urgencyOf(o, base, c) {
  let tc = TIME_CRITICAL[o.kind] ?? 0.4;
  if (o.kind === 'withdraw_home') tc = Math.max(c.ops.length ? 0.3 : 0.8, cl(-(base.parts.fuel || 0) / 2, 0, 1), 1 - c.sustain, c.threats.length ? 0.6 : 0);
  const gain = cl((o.score - base.score) / W.urgency.gain, 0, 1);
  return r1(cl(tc * (0.6 + 0.4 * gain), 0, 1));
}
function doOf(o, c) {
  const m = c.mission;
  switch (o.kind) {
    case 'strike': case 'strike_dive': case 'strike_hold': case 'run_in': case 'strike_again':
      return { launch: { target: o.target, aim: o.tr.pos, mix: o.mix, hold: o.hold || null, runIn: o.kind === 'run_in' ? W.runIn.kn : 0,
        commit: { supp: o.tr.kind === 'carriers' && o.eff ? r1(W.firstStrike * o.eff.out / Math.max(1, o.tr.est.carriers ?? 1) * (o.findP ?? 1)) : 0,
          v2: o.kind === 'strike_hold' ? r1(o.wave2.v * W.wave2 * o.findP * o.holdP) : 0 } }, ...(o.kind === 'strike_again' ? { raid: 'again' } : {}) };
    case 'launch': return { launch: { target: o.target, aim: o.tr.pos, planes: { B: o.nB, D: o.nD, F: o.nF } } };
    case 'close': return { move: { to: o.tr.pos, kn: (c.own.fast || 27) - 3, hours: o.H, closeTo: o.closeTo, target: o.target }, ...(o.inside ? {} : { mission: { kind: 'strike', target: o.target, r: 150, source: 'commander' } }) };
    case 'hunt': return { move: { to: o.tr.pos, kn: (c.own.fast || 27) - 3, hours: Math.max(2, o.H + 1), closeTo: o.closeTo, target: o.target } };
    case 'wait_dawn': return { wait: 'dawn', move: o.closeTo < o.d - 20 ? { to: o.tr.pos, kn: (c.own.cruise || 16), closeTo: o.closeTo, target: o.target } : null };
    case 'withdraw_away': return { move: { to: gdest(c.pos, o.brg, (o.kn || 23) * (o.H || 6)), kn: o.kn, hours: o.H } };
    case 'withdraw_home': case 'abort': return { mission: { kind: 'return', target: c.home.pos, home: c.home.name, source: 'commander' }, ...(o.kind === 'abort' ? { raid: 'abort' } : {}) };
    case 'join': return { move: { to: o.friend.pos, kn: o.kn, hours: 2, closeTo: W.company.gap } };
    case 'cover': return { mission: { kind: 'screen', target: o.friend.id, source: 'commander' } };
    case 'station': return { support: { rel: o.rel, d: o.d, axis: o.axis, brg: o.brg, enemySide: o.enemySide } };
    case 'zone': return { zone: { key: o.key, pos: o.pos, c: c.view.zone.c, r: c.view.zone.r, words: o.words } };
    case 'route': return { route: { key: o.rKey, wps: o.route.wps, brg: o.brg, goal: c.view.route.goal, words: routeWords(o.route, c.view.route.describe) } };
    case 'part': return { part: true };
    case 'sortie': return { sortie: true };
    case 'press_on': return { raid: 'press' };
    case 'hold_day': return { raid: 'hold' };
    case 'pull_out': return { raid: 'out' };
    case 'mission': return { mission: o.mission };
  }
  return {};
}
const LABEL = o => {
  if (o.Y) return o.kind === 'sortie' ? 'put to sea' : 'stay in port';
  if (o.X) return o.kind === 'part' ? `leave ${o.X.name} with escorts` : `stay by ${o.X.name}`;
  const t = o.tr ? ' ' + WHAT(o.tr) : '';
  switch (o.kind) {
    case 'strike': return `strike${t} with everything`; case 'strike_dive': return `strike${t}, dive bombers only`; case 'strike_hold': return `strike${t}, torpedo planes held for a second wave`;
    case 'run_in': return `launch and run in on${t}`; case 'close': return `close on${t} to ${Math.round(o.closeTo)} nm`; case 'hunt': return `hunt for${t}${o.tr?.forecast ? ' (forecast)' : ''}`; case 'wait_dawn': return `wait for dawn, then strike${t}`;
    case 'withdraw_away': return `open the range to the ${compass(o.brg)}`; case 'station': return `station ${Math.round(o.d)} nm ${compass(o.brg)} of ${o.friend.name}`; case 'zone': return `station ${o.words}`; case 'route': return `route ${o.rKey} (in from the ${compass(o.brg)}, ${Math.round(o.route.L)} nm)`; case 'withdraw_home': return 'withdraw home'; case 'cover': return `cover ${o.friend.name}`; case 'join': return `join ${o.friend.name} (${Math.round(o.d)} nm)`;
    case 'launch': return `launch at ${o.tr ? WHAT(o.tr) : 'target'}`; case 'mission': return o.label; case 'stay': return 'stay in port and rest';
  }
  return o.kind.replace('_', ' ') + t;
};
function beliefs(c) {
  const b = c.tracks.filter(x => x.kind !== 'base' || x.ref === 'base:' + c.mission.target || (x.est.bombers || 0) >= 6).slice(0, 5)
    .map(tr => `${describe(tr, c.pos)}${tr.forecast ? ' (forecast)' : ''}, ${ageWords(tr, c)}, error ${Math.round(tr.err || 0)} nm, confidence ${r1(tr.confidence ?? 0.8)}`);
  if (c.actorType === 'base') { const a = c.own.air || {}; b.push(`own air: ${a.fighter || 0} fighters, ${a.bomber || 0} bombers, ${a.dive || 0} dive bombers`); }
  else b.push(`own: ${c.ops.length}/${c.carriers.length} carriers operating, ${c.air.F} fighters, ${c.air.D} dive bombers, ${c.air.T} torpedo planes, fuel ${Math.round((c.own.fuel ?? 1) * 100)}%`);
  b.push(`${c.daylight ? 'daylight' : 'night'}, local ${c.hour.toFixed(1)}h${c.spotted ? `, spotted ${c.spottedH.toFixed(1)}h ago` : ', not believed spotted'}`);
  return b;
}

// what holding a station is worth (the sea it covers, the friend it helps) is not given up by launching from it: a strike keeps all of it, going after
// them the share W.onStation (the force comes back to it afterwards)
const FROM_HERE = new Set(['strike', 'strike_dive', 'strike_hold', 'strike_again', 'launch']);
function keepStation(options, ctx) {
  const co = options.find(o => o.kind === 'carry_on'); if (!co || ctx.actor.type === 'base' || !(co.zone || co.covers || co.rel != null)) return;
  for (const o of options) if (COMMITS.has(o.kind) && o.inside) {
    const k = FROM_HERE.has(o.kind) ? 1 : W.onStation;
    for (const x of ['cover', 'intercept', 'mutual', 'split', 'search']) { const v = r1((co.parts[x] || 0) * k), was = o.parts[x] || 0; if (v > was) { o.parts[x] = v; o.score = r1(o.score + v - was); } }
  }
}

// what a raid on a base is likely to bring down on the raider, from his own picture: the share of a carrier he may lose. view: as he would be, off the base
export function raidDanger(actor, view, id) {
  const ctx = context({ ...actor, mission: { kind: 'raid', target: id } }, view), e = exposure(ctx, { times: 1 });
  return { risk: e.risk / W.value.ownCV[ctx.side], worst: e.worst };
}
export function decide(actor, view, opts = {}) {
  const salt = opts.salt ?? 0;
  view = { ...view, event: opts.event || view.event || 'hourly' };
  const c = context(actor, view);
  const pers = actor.personality || personalityOf();
  const options = (actor.type === 'base' ? baseOptions(c) : tfOptions(c)).filter(o => !opts.only || opts.only.includes(o.kind)).map(o => score(o, c, pers, salt));
  keepStation(options, c);
  const base = options.find(o => o.kind === 'carry_on' || o.kind === 'hold' || o.kind === 'press_on' || o.kind === 'pull_out' || o.kind === 'stay_by' || o.kind === 'stay_port') || options[0];
  for (const o of options) { o.urgency = o.inside ? 0 : urgencyOf(o, base, c); o.label = LABEL(o); }
  const held = options.filter(o => o.kind !== 'carry_on' && recent(actor, 'declined', keyOf(actor, o), c.t, W.cooldown.declined)); // what the Admiral turned down stays down for a while, inside the mission or not
  const live = options.filter(o => !held.includes(o)).sort((a, b) => b.score - a.score);
  const chosen = live[0], rival = live.find(o => family(o) !== family(chosen)) || live[1]; // the reasons weigh the best real alternative
  const auth = authority(actor, chosen, c.t);
  const meanwhile = auth.mode === 'act' || auth.mode === 'act_report' ? null : live.find(o => o.inside) || base;
  chosen.do = doOf(chosen, c); if (meanwhile) meanwhile.do = doOf(meanwhile, c);
  // the reasons are written only when someone reads them (most hourly decisions are routine and never shown)
  const memo = {}, lazy = (k, f) => memo[k] ?? (memo[k] = f());
  const trace = {
    actor: { id: actor.id, type: actor.type, name: actor.name, admiral: actor.admiral, cmdr: actor.cmdr, side: actor.side, style: styleOf(pers), personality: pers, mission: actor.mission?.kind, leash: actor.leash },
    time: c.t, event: view.event, get beliefs() { return lazy('b', () => beliefs(c)); },
    options: live.map(o => ({ kind: o.kind, label: o.label, target: o.target || null, score: o.score, parts: o.parts, inside: o.inside, urgency: o.urgency, ...(o.findP != null ? { findP: r1(o.findP) } : {}) })),
    threat: (chosen.from || (chosen.worst || [])[0])?.id || null, held: held.map(o => o.label), ...(c.excluded.length ? { excluded: c.excluded } : {}), chosen: chosen.label, authority: auth.mode, meanwhile: meanwhile?.label || null,
    get why() { return lazy('w', () => why(c, chosen, rival, undefined, auth.mode)); }, get whyBody() { return lazy('wb', () => why(c, chosen, rival, undefined, auth.mode, true)); }, routine: chosen === base && view.event === 'hourly' && live.length <= 2,
  };
  return { option: strip(chosen), authority: auth, meanwhile: meanwhile && strip(meanwhile), trace };
}
const riskWord = o => { const r = -(o.parts.risk || 0) - (o.parts.loss || 0); return W.plan.risky.reduce((w, [x, s]) => r >= x ? s : w, 'little risk'); }; // for the Admiral's buttons
const strip = o => ({ kind: o.kind, label: o.label, target: o.target || o.friend?.id || null, inside: o.inside, urgency: o.urgency, score: o.score, parts: o.parts, do: o.do,
  expected: o.eff ? { value: r1(o.eff.v), lost: r1(o.eff.lost), carriersOut: r1(o.eff.out), destroyed: r1(o.eff.destroyed), sent: o.eff.sent } : null });

/* ================= the US planner: missions for idle task forces ================= */
// units: [{ actor, view }] ready task forces (in port, fuelled, undamaged); view as for decide() (pos = the port)
// priorities: [{ area, aim:'defend'|'raid' }] in Nimitz's order
// pview = { t, areas:{ name:{ c, r, station, stationName } }, bases:[{ id, short, pos, est, raidedT }] (raid targets; or base tracks
//           in pview.tracks with ref 'base:<id>'), tracks (believed enemy, incl. land-bomber bases), forecasts (HYPO tracks), covered:{ area:true } }
// Every candidate mission is scored by score() at the place it would take the force; returns one decision per unit.
export function planMissions(units, priorities, pview, opts = {}) {
  const salt = opts.salt ?? 0, out = [], covered = new Map(Object.entries(pview.covered || {})), t = pview.t;
  const baseTracks = (pview.bases || []).map(b => b.track || { id: 'b:' + b.id, ref: 'base:' + b.id, kind: 'base', pos: b.pos, est: b.est || {}, label: b.short, confidence: 0.6, t: t - 1440 });
  const tracks = [...(pview.tracks || []).filter(x => !x.forecast && !baseTracks.some(b => b.ref === x.ref)), ...baseTracks];
  const fc = (pview.forecasts || []).filter(f => f.t > t - 720 && f.t < t + W.plan.horizon * 1440);
  for (const { actor, view } of units) {
    const pers = actor.personality || personalityOf(), cruise = view.own?.cruise || 16;
    const at = (p, hour = 7) => context(actor, { ...view, t, hour, pos: p, tracks, event: 'plan', spotted: null });
    const c0 = at(view.pos, 12), options = [score({ kind: 'stay' }, c0, pers, salt)];
    priorities.forEach((P, i) => {
      const area = pview.areas[P.area]; if (!area) return;
      const rank = W.plan.rank[i] ?? 0.3, cov = covered.get(P.area) ? W.plan.covered : 1, weight = rank * cov;
      let o, c;
      if (P.aim === 'raid') {
        const cands = baseTracks.filter(b => gdist(b.pos, area.c) <= area.r).map(tr => {
          const cb = at(tr.pos), trc = cb.tracks.find(x => x.id === tr.id); trc.d = W.raid.launchAt;
          const eff = strikeEffect(cb, trc, cvPlanes(cb, { F: 1 - cb.keep, D: 1, T: 1 }), false);
          const b = (pview.bases || []).find(x => 'base:' + x.id === tr.ref) || { short: tr.label };
          const fresh = t - (b.raidedT ?? -1e9) < 21 * 1440 ? 0.3 : 1;
          return { tr: trc, cb, b, eff, v: (eff.v + W.value.raid) * fresh, fresh };
        }).sort((x, y) => y.v - x.v);
        const best = cands[0]; if (!best) return;
        c = best.cb;
        o = { kind: 'mission', aim: 'raid', area: P.area, b: best.b, tr: best.tr, eff: best.eff, findP: best.fresh, raidV: W.value.raid * best.fresh, weight: W.plan.raid * weight,
          days: 2 * gdist(view.pos, best.tr.pos) / cruise / 24 + 2, pos: best.tr.pos, short: `Raid ${best.b.short}`, label: `raid ${best.b.short} (${P.area})`,
          mission: { kind: 'raid', target: best.tr.ref.slice(5), home: view.home?.name, source: 'priorities', area: P.area } };
      } else {
        // a landing HYPO has dated, or one already ashore, in this area: the station is that beach, on that day (the soonest we can still be in time for)
        const inA = x => gdist(x.pos, area.c) <= area.r + 300, ths = (pview.threats || []).filter(inA);
        const th = ths.filter(x => x.worth >= W.plan.worth && t + gdist(view.pos, x.pos) * 1.15 / cruise * 60 < x.t + W.plan.relief * 1440).sort((a, b) => b.conf * b.worth - a.conf * a.worth || a.t - b.t)[0];
        const decks = covered.get(P.area) || 0, enough = decks >= Math.max(...ths.map(x => x.cv ?? W.plan.match), 1) ? W.plan.covered : 1;
        const hot = Math.min(W.plan.hotMax, (th ? 0 : fc.filter(inA).reduce((s2, f) => s2 + (f.confidence ?? 0.3), 0)) + ths.reduce((s2, x) => s2 + x.conf * x.worth, 0));
        const pos = th ? th.pos : area.station; c = at(pos);
        o = { kind: 'mission', aim: 'defend', area: P.area, hot, value: W.plan.defend * rank * (W.plan.quiet * cov + 2 * hot * enough), days: 0, pos, short: th ? `${th.fight ? 'Help' : 'Cover'} ${th.label}` : `Cover ${P.area}`,
          label: th ? `${th.ours ? (th.fight ? 'support the Marines at' : 'cover the Marines landing at') : th.fight ? 'go to the help of' : 'meet the landing at'} ${th.label} (${P.area})` : `cover ${P.area} from ${area.stationName || 'its station'}`,
          mission: th ? { kind: 'defend', target: th.base, due: th.fight ? null : th.t, source: 'priorities', area: P.area, ours: th.ours } : { kind: 'patrol', target: area.station, r: 250, source: 'priorities', area: P.area } };
      }
      // absence: HYPO expects an operation against a defended place we would be too far from to help
      let absence = 0;
      for (const f of fc) {
        if (gdist(f.pos, o.pos) < 700) continue;
        const defended = priorities.some(P2 => P2.aim === 'defend' && pview.areas[P2.area] && gdist(f.pos, pview.areas[P2.area].c) <= pview.areas[P2.area].r + 300);
        const daysTo = (f.t - t) / 1440, back = o.days + gdist(o.pos, f.pos) / cruise / 24;
        if (defended && back > daysTo) { absence += W.plan.absence * (f.confidence ?? 0.3) * cl(1 - daysTo / W.plan.horizon, 0.2, 1); o.absWhere = f.label || f.target; }
      }
      o.absence = absence;
      options.push(Object.assign(score(o, c, pers, salt), { ctx: c }));
    });
    options.sort((a, b) => b.score - a.score);
    const chosen = options[0], runner = options[1], stay = options.find(o => o.kind === 'stay');
    const hot = fc.length ? Math.max(...fc.map(f => (f.confidence ?? 0.3) * cl(1 - (f.t - t) / 1440 / W.plan.horizon, 0, 1))) : 0;
    chosen.urgency = chosen.kind === 'stay' ? 0 : r1(lerp(W.plan.urgency, hot + (chosen.score - stay.score) / 6));
    for (const o of options) o.label = LABEL(o);
    let auth = chosen.kind === 'stay' ? { mode: 'act', key: keyOf(actor, chosen) } : authority(actor, { ...chosen, target: chosen.area }, t);
    if (auth.mode === 'propose' && recent(actor, 'approved', auth.key, t, W.plan.standing * 24)) auth = { mode: 'act_report', key: auth.key }; // a standing approval: Nimitz said yes to this lately, so it is sailed again and reported, not asked again
    // what the Admiral may choose from when he is asked: this, the best thing of another sort, or rest
    const other = options.find(o => o.kind === 'mission' && o !== chosen && o.aim !== chosen.aim) || options.find(o => o.kind === 'mission' && o !== chosen);
    const choices = chosen.kind === 'mission' ? [chosen, other].filter(Boolean).map(o => ({ label: o.short, sub: `${Math.max(1, Math.round(gdist(view.pos, o.pos) / cruise / 24))} days out, ${riskWord(o)}${o.hot > 0.3 ? ', landing expected' : ''}`, area: o.area, do: { mission: o.mission } })) : null;
    if (chosen.kind === 'mission') covered.set(chosen.area, (covered.get(chosen.area) || 0) + Math.max(1, (view.own?.carriers || []).length));
    const leadText = `${actor.name} is rested, fuelled and without orders.${fc.length ? ` HYPO expects ${andList(fc.map(f => f.label || 'an operation'))}.` : ''}`;
    const trace = { actor: { id: actor.id, type: actor.type, name: actor.name, cmdr: actor.cmdr, side: actor.side, style: styleOf(pers), personality: pers, mission: 'none (in port)', leash: actor.leash },
      time: t, event: 'plan', beliefs: [...fc.map(f => `forecast: ${f.label} (confidence ${f.confidence})`), `priorities: ${priorities.map((p, i) => `${i + 1}. ${p.aim} ${p.area}`).join(', ')}`],
      options: options.map(o => ({ kind: o.kind, label: o.label, score: o.score, parts: o.parts, inside: o.inside, urgency: o.urgency ?? 0 })), chosen: chosen.label, authority: auth.mode,
      why: why(chosen.ctx || c0, chosen, runner, leadText) };
    out.push({ unit: actor.id, option: { kind: chosen.kind, label: chosen.label, urgency: chosen.urgency, score: chosen.score, parts: chosen.parts, do: chosen.mission ? { mission: chosen.mission } : {} }, choices, authority: auth, trace });
  }
  return out;
}
