/* sim/combat.js — Point Luck air-combat model. One resolver for every air attack in 1942:
   carrier strikes on fleets, land-based raids on fleets, and raids on bases (with ships at anchor).
   Pure ES module: no DOM, no engine globals, no Math.random. Randomness comes from an injected rnd().

   INTERFACE
   Time `t` is engine time: minutes since 1 Jan 1942 00:00 (the engine's T).

   Carrier air groups (shape proposed for the engine; replaces ac/f/d0/t0/f0):
     k = { n, type:'CV'|'CVL', f, d, t,  f0, d0, t0,  dmg, hits, torp, repair, deckT, arming }
     f/d/t are fighters, dive bombers and torpedo planes aboard now; f0/d0/t0 the establishment.
     k.ac is kept in sync by every helper here for old code; prefer planes(k).
     dmg 0 flying, 1 cannot operate aircraft, 2 sunk (same meaning as today). hits = damage points
     since last repair, torp = took a torpedo, repair = 'light'|'heavy' (yard tier needed).
     deckT = minute of the carrier's last recovery (rearming follows), launchT = of its last launch, arming = strike being armed or fuelled
     on deck. Either makes the deck "busy", which raises the chance of catastrophic fires.
   normalizeCarrier(k)            convert an old {ac,f,d0,t0,f0} carrier in place (splits ac-f by d0:t0)
   planes(k)                      aircraft aboard
   typesFor(side, t)              aircraft types in service: { F, D, T, landF, landB, landD }
   rangesFor(side, t)             strike radii in nm: { F, D, T, landF, landB, landD }
   capOf(carriers, side)          fighters flying CAP over a carrier force (operational decks only)
   baseCap(base, warned)          fighters a base gets up
   takeStrike(carriers, mix)      takes planes off operational decks. mix = { F, D, T } fractions 0..1.
                                  Returns share = [{ k, n, f, d, t }]
   strikePlanes(share, side, t)   share -> planes list for resolveAttack
   landStrike(share, surv, decks) returns survivors (surv = result.survFrac) to their carriers, or to
                                  another operational deck in `decks`; returns how many ditched
   loseFighters(carriers, n)      remove n fighters round-robin (CAP losses)

   resolveAttack(a) -> result     (does not mutate anything)
     a = { rnd, t, side:'us'|'jp' (attacker), land: bool (land-based attackers),
           planes: [{ type:'SBD', n, src:'Enterprise', role?:'level'|'torpedo', skill?:1 }],
           target: fleet { kind:'fleet', carriers:[k], ships: shipsArr, cap?, capType?, capLowT?,
                           moving?: true, aa?: 1 (multiplier) }
                   base  { kind:'base', base: b (air, dmg, airfield), warned, cap?, capType?,
                           anchored: [{ carriers, ships }] } }
     Escorts are the planes whose type is a fighter. Torpedo planes attacking a base torpedo the ships at
     anchor if there are any, otherwise bomb the field level (role:'level' forces level bombing).
   applyAttack(result, a)         writes the result onto carriers, ships and the base; returns result
   attack(a)                      resolve + apply
   afterAction(k, side, rnd)      call some hours after a carrier is damaged (replaces damageControl):
                                  -> 'sank' | 'patched' (flying again, still needs a yard) | 'holding'
   repairDays(k, side, rnd, yard) yard days at Pearl Harbor (us) or a home yard in Japan (jp); yard 'forward'
                                  allows light repairs only (x1.5) and returns null for heavy damage
   clearDamage(k)                 when the yard is done
   summary(result, view)          one to three plain sentences, view 'attacker' | 'defender'

   result = { side, kind, t, coordinated, waves:[{ kinds, escorted, tired, sent, lostPre, lostPost }],
     sent:{F,D,T,B}, lost:{F,D,T,B}, dropped:{D,T,B}, lostPre, lostPost, lostAA,
     cap:{ up, lost, kills, tired, wentLow }, capLowT, survFrac:{F,D,T,B},
     hits:[{ name, type, cls, carrier, bombs, torps, severity:'light'|'damaged'|'crippled'|'sunk',
             catastrophic, deckOut, repair, lostAboard, after:{...}, ref, idx, group }], sunk:[names],
     base:{ id, warned, destroyed:{fighter,bomber,dive,patrol}, destroyedTotal, before, after, repairDays,
       aim: what they were sent for, if anything, dock0, dock: levels of damage to the wharves (port), burnt: share of the stores (fuel) } }

   Hits are modelled one for one (each plane that drops rolls its own hit) with severity points, not
   clustered "game hits": a bomb is 1 point, a torpedo 2, and the after-action report can name the
   real number of bombs and torpedoes each ship took. */
import { andList } from './geo.js';

export const P = {
  day: { tbf: 161, landA6M: 212, fdo: 212, late: 273, mm90: 91 },        // Jun 10, Aug 1, Aug 1, Oct 1, Apr 1 (day of 1942)
  range: { us: { F: 175, D: 240, TBD: 175, TBF: 210, landF: 180, landB: 600, landD: 220 },
           jp: { F: 260, D: 250, T: 240, landA5M: 250, landA6M: 330, landB: 560, landD: 250 } },
  // q fighter quality; hit per plane that drops on a moving warship; vuln to fighters; aav to AA (big twin-engined bombers, default 1); w bomb weight vs bases
  types: {
    F4F: { kind: 'F', q: 1.0 }, P40: { kind: 'F', q: 0.85 }, P39: { kind: 'F', q: 0.8 }, F2A: { kind: 'F', q: 0.55 },
    A6M: { kind: 'F', q: 1.45 }, A5M: { kind: 'F', q: 0.9 },
    SBD: { kind: 'D', hit: 0.16, vuln: 0.8, w: 1, gun: 0.02 }, SB2U: { kind: 'D', hit: 0.06, vuln: 1.4, w: 1, gun: 0.01 },
    D3A: { kind: 'D', hit: 0.14, vuln: 1.8, w: 0.6, gun: 0.01 },
    TBD: { kind: 'T', hit: 0.03, vuln: 2.0, level: 0.004, w: 0.8, gun: 0.01 }, TBF: { kind: 'T', hit: 0.08, vuln: 1.0, level: 0.005, w: 1.2, gun: 0.03 },
    B5N: { kind: 'T', hit: 0.18, vuln: 1.6, level: 0.005, w: 1, gun: 0.01 },
    B17: { kind: 'B', level: 0.005, vuln: 0.05, w: 3, gun: 0.12 }, B26: { kind: 'B', level: 0.005, torp: 0.05, vuln: 0.7, w: 2, gun: 0.05 },
    G4M: { kind: 'B', level: 0.005, torp: 0.10, vuln: 2.2, aav: 1.8, w: 1.5, gun: 0.03 }, G3M: { kind: 'B', level: 0.005, torp: 0.09, vuln: 2.0, aav: 1.8, w: 1.3, gun: 0.02 },
  },
  hitMult: { stationary: { D: 1.5, T: 1.5, B: 3 }, transport: { D: 1.3, T: 1.3, B: 3 } },
  cap: {
    up: { us: 0.6, jp: 0.5 }, /* base: the share of its fighters that get up; field: so many at most for each point of its airfield */ base: { radar: 0.85, warned: 0.6, surprised: 0.15, field: 16 },
    vs: { us: { D: [0.95, 1.15], T: 1.3, B: [0.8, 1.0] }, jp: { D: 0.22, T: 1.0, B: 0.45 } }, // [before, after] fighter direction
    a: 2.0, kmax: [0.27, 0.35], maxKill: 0.9, pre: { D: 0.35, T: 0.7, B: 0.6 }, leak: 0.25, tie: 1.0, dogfight: 0.22, tired: 0.35, jpLow: 0.85, swamped: 0.7, escLow: 0.8,
  },
  // a fleet's AA: each ship's points (by type, at 1 Jan / 1 Jun / 7 Oct: 20mm through the spring, 40mm from the autumn refits),
  // summed with diminishing returns: rate = base x (points / ref)^exp, at most max. Several carriers in one force each keep their own
  // ring, so the points a carrier under attack sees are divided by (carriers)^ring. A typical early US task force (1 CV, 3 CA, 7 DD,
  // about 25 points) gives 8%; Kido Butai (2 CV, 2 BB, 2 CA, 9 DD) 5%. Damaged ships count half; old battleships cannot keep up with carriers manoeuvring under
  // attack (oldFast). Japanese AA does not get the US upgrades (jpGrow instead). kind: by attacker; spoil: aim spoiled per unit.
  aa: { pts: { BBnew: [10, 12, 16], CLAA: [9, 10, 12], CV: [4, 5.5, 7.5], CVL: [2.5, 3, 4], CVE: [2, 2.5, 3], BB: [3, 4, 5], CA: [3.5, 5, 7], CL: [3.5, 5, 7],
        DD: [1.5, 2, 3], AO: [0.5, 0.6, 0.8], AV: [1, 1.2, 1.5], AP: [0.3, 0.4, 0.5], AK: [0.3, 0.4, 0.5] }, at: [0, 151, 279],
        newBB: ['North Carolina', 'South Dakota', 'Iowa'], aaCL: ['Atlanta'], base: { us: 0.11, jp: 0.05 }, ref: { us: 25, jp: 20 }, exp: 0.9, max: 0.25, ring: 0.6,
        oldFast: 1 / 3, jpGrow: [1, 1.1], kind: { D: 1, T: 2.5, B: 0.3 }, pre: 0.5, spoil: 1.5, field: 0.012, warned: 1.5, port: [0.3, 0.75], joint: [0.5, 1.5] }, // joint: guns shared out among strikes that arrive together (another strike's planes per plane of this one, up to the second number)
        // guns: a base's heavy guns count in batteries of four (batteries(), by who and what is there), light ones by the size of its field; field is what one point of it all takes. big: a battery of our new 90-mm guns against one of the old kind
  guns: { light: 0.4, heavy: 0.7, big: 3.5, three: 1.75, most: 4 },
        // port: what ships at anchor add to a field's guns, before and after they are at their guns
  skill: { landUS: [0.2, 0.8] },                              // US land-based crews before/after Aug (Midway Marines vs Cactus)
  coord: { us: [0.5, 0.25], jp: 0.15, land: 0.7, gapMax: 25, window: 30, escStray: 0.3 },
  dmg: { bomb: 1, torp: 2, catBusy: 0.9, catCalm: 0.15, usDC: 0.55, busy: 90, launchBusy: 20, sinkCV: 8, crippleCV: 5, sinkCVL: 4, deckPerBomb: 0.35, deckPerTorp: 0.6,
         lostAboard: { busy: 8, calm: 3 }, hp: { CV: 7, CVL: 4, BB: 8, CA: 4, CL: 3, DD: 2, AP: 1, AK: 1, AO: 3, AV: 3, SS: 1 } },
  later: { jp: 0.15, us: 0.10, crippled: 3, patch: { us: 0.6, jp: 0.3 } },
  repair: { us: { light: [10, 14], heavy: [35, 50] }, jp: { light: [30, 45], heavy: [60, 120] } },
  // dmg: bomb weight for each level of damage at a base with one field; spread: how much more it takes for every further field (rating) it has,
  // so one strike shuts a small field but only part of a major base; open: the least share of the planes that still fly from a damaged one
  // shelter: what is left of those losses where every plane stands behind a bank of earth (b.shelter, built by the Seabees: BUILD in sim/seabees.js)
  // park: planes a field has places for, times its rating squared; any more stand in the open, and are caught twice as easily
  base: { park: 18, expo: { radar: 0.04, warned: 0.08, surprised: 0.45 }, shelter: 0.35, power: 40, dmg: [10, 30, 70], spread: 0.5, open: 0.5, repairDays: 3, shipShare: 0.5,
    // what the raid was told to go for (target.aim): the share of the bombs for ships lying there, and of the rest the share for the wharves (port) or the stores (fuel); everything else falls on the field.
    // quay: bomb weight for each level of damage to the wharves, more for a bigger port (each further point of it), dump: [the most of a base's stores one raid can burn, the bomb weight that gets two thirds of that, more of it for each point of fuel]
    aims: { ships: { ships: 0.85 }, field: { ships: 0.1 }, port: { ships: 0.15, works: 0.85 }, fuel: { ships: 0.1, works: 0.85 } }, quay: [6, 18, 42], quayPort: 0.2, dump: [0.75, 22, 0.25] },
  // strafing: the escorts nobody is left to fight go down with their guns. free: the share of them that does; quiet: what each takes off the guns' fire
  // (a field's; the screen's, for the torpedo planes behind them), at most hush; planes: how many each burns on a field [warned, surprised], at most
  // share of those standing there; risk: their own chance of being hit, against what a torpedo plane's is
  strafe: { free: 0.75, least: 2, quiet: { base: 0.03, fleet: 0.02 }, hush: 0.4, planes: [0.15, 0.45], share: 0.5, risk: 0.45 },
  deckPark: 24,                                             // planes a working deck takes beyond its own air group when a sister's planes come aboard
  // one flight in ten takes another ship for a carrier, or cannot get at one; now and then the last section of a flight breaks off after a ship
  // of the screen (stray); and once a carrier has been hit past saving, some look for something else (done: the share, past so many points)
  target: { cvPref: 0.9, flight: 9, stray: 0.25, section: 3, done: [0.4, 5], value: { BB: 4, CA: 3, CL: 2, AP: 3, AK: 3, AO: 1.5, AV: 2, DD: 1, SS: 0.5 } },
};

const T = P.types, day = t => t / 1440, cl = (x, a, b) => Math.max(a, Math.min(b, x));
const ramp = ([v0, v1], d, d0, d1) => v0 + (v1 - v0) * cl((d - d0) / (d1 - d0), 0, 1);
const binom = (n, p, rnd) => { let k = 0; p = cl(p, 0, 1); for (let i = 0; i < n; i++) if (rnd() < p) k++; return k; };
const KINDS = ['F', 'D', 'T', 'B'], zero = () => ({ F: 0, D: 0, T: 0, B: 0 });
const isCV = s => /^CV/.test(s.type || '') || s.f0 != null;

/* ---------- aircraft, ranges, decks ---------- */
export function typesFor(side, t) {
  const d = day(t);
  return side === 'us' ? { F: 'F4F', D: 'SBD', T: d < P.day.tbf ? 'TBD' : 'TBF', landF: 'P40', landB: 'B17', landD: 'SBD' }
    : { F: 'A6M', D: 'D3A', T: 'B5N', landF: d < P.day.landA6M ? 'A5M' : 'A6M', landB: 'G4M', landD: 'D3A' };
}
export function rangesFor(side, t) {
  const ty = typesFor(side, t), R = P.range[side];
  return side === 'us' ? { F: R.F, D: R.D, T: R[ty.T], landF: R.landF, landB: R.landB, landD: R.landD }
    : { F: R.F, D: R.D, T: R.T, landF: R['land' + ty.landF], landB: R.landB, landD: R.landD };
}
export const planes = k => (k.f || 0) + (k.d || 0) + (k.t || 0);
const sync = k => { k.ac = planes(k); return k; };
export function normalizeCarrier(k) {
  if (k.d == null) { const b = Math.max(0, (k.ac ?? k.f0 + k.d0 + k.t0) - k.f), tot = (k.d0 + k.t0) || 1; k.d = Math.round(b * k.d0 / tot); k.t = b - k.d; }
  k.hits = k.hits || 0; return sync(k);
}
// fighters already aloft over a carrier whose deck is knocked out keep flying, at half value (no relief, no rearming)
export const capOf = (carriers, side) => Math.round((carriers || []).filter(k => k.dmg < 2).reduce((a, k) => a + (k.f || 0) * (k.dmg >= 1 ? 0.5 : 1), 0) * P.cap.up[side]);
export const baseCap = (b, warned) => Math.round(Math.min(b.air.fighter || 0, P.cap.base.field * (b.airfield ?? 2)) * (!warned ? P.cap.base.surprised : b.radar ? P.cap.base.radar : P.cap.base.warned));
export function takeStrike(carriers, mix) {
  const share = [];
  for (const k of carriers) {
    if (k.dmg >= 1) continue;
    const f = Math.round(k.f * (mix.F || 0)), d = Math.round(k.d * (mix.D || 0)), t = Math.round(k.t * (mix.T || 0));
    if (!(f + d + t)) continue;
    k.f -= f; k.d -= d; k.t -= t; sync(k); share.push({ k, n: k.n, f, d, t });
  }
  return share;
}
export function strikePlanes(share, side, t) {
  const ty = typesFor(side, t), out = [];
  for (const s of share) for (const [key, kind] of [['f', 'F'], ['d', 'D'], ['t', 'T']]) if (s[key]) out.push({ type: ty[kind], n: s[key], src: s.n });
  return out;
}
export function landStrike(share, surv, decks = []) {
  let ditched = 0;
  for (const s of share) {
    const back = { f: Math.round(s.f * (surv.F ?? 1)), d: Math.round(s.d * (surv.D ?? 1)), t: Math.round(s.t * (surv.T ?? 1)) };
    const n = back.f + back.d + back.t;
    if (s.k.dmg < 1) { s.k.f += back.f; s.k.d += back.d; s.k.t += back.t; sync(s.k); continue; } // her own deck
    // her deck is out: the planes spread over every working deck nearby, as far as room allows (a crowded deck park takes P.deckPark more: Enterprise flew Yorktown's planes after Midway)
    let left = { ...back };
    for (const k of decks) {
      if (k.dmg >= 1) continue; let room = Math.max(0, k.f0 + k.d0 + k.t0 + P.deckPark - planes(k));
      for (const key of ['f', 'd', 't']) { const x = Math.min(room, left[key]); k[key] += x; left[key] -= x; room -= x; } sync(k);
    }
    ditched += left.f + left.d + left.t;
  }
  return ditched;
}
export function loseFighters(carriers, n) {
  const ks = (carriers || []).filter(k => k.dmg < 2 && k.f > 0);
  while (n > 0 && ks.some(k => k.f > 0)) for (const k of ks) if (n > 0 && k.f > 0) { k.f--; n--; sync(k); }
}

/* ---------- the air battle over the target ---------- */
const capVs = (def, kind, d) => { const v = P.cap.vs[def][kind]; return Array.isArray(v) ? (d < P.day.fdo ? v[0] : v[1]) : v; };
const warship = s => /^(BB|CA|CL|CV)/.test(s.type || '');
/** the planes a field has places for (any kind but flying boats), and the share of those there that has none */
export const parks = airfield => Math.round(P.base.park * (airfield || 0) ** 1.6);
export const landPlanes = air => (air.fighter || 0) + (air.bomber || 0) + (air.dive || 0);
const crowd = b => { const n = landPlanes(b.air); return n ? Math.max(0, 1 - parks(b.airfield ?? 2) / n) : 0; };
/** a base's own heavy guns, in batteries of four: more where there is more to guard and more men to serve them. The batteries built or sent out in the war (b.aa) are not in it: 3-inch guns until the 90-mm ones reach the Pacific and take their place (P.day.mm90) */
export const batteries = b => { const a = b.airfield ?? 2, g = b.garrison ?? a; return Math.max(0, Math.min(P.guns.most, Math.round((g + Math.max(a, b.port || 0)) / 2 - 0.5))); };
export const mm90 = d => d >= P.day.mm90;
export const flak = (b, d) => { const G = P.guns; return G.light * (b.airfield ?? 2) + G.heavy * (batteries(b) + (mm90(d) ? G.big : G.three) * (b.aa || 0)); };
function aaRate(a, def, d, later) { // later: a second group finds everybody awake
  const tg = a.target, A = P.aa, of = t => { const pts = fleetAA(t, def, d); return Math.min(A.max, A.base[def] * Math.pow(pts / A.ref[def], A.exp)); };
  if (tg.kind === 'base') { const l = tg.anchored || [], up = tg.warned || later, ships = l.length ? of({ carriers: l.flatMap(g => g.carriers || []), ships: l.flatMap(g => g.ships || []), moving: false }) : 0;
    return Math.min(A.max, A.field * flak(tg.base, d) * (up ? A.warned : 1) + ships * A.port[up ? 1 : 0]); }
  return of(tg) * (tg.aa ?? 1) / (1 + A.joint[0] * Math.min(A.joint[1], a.joint || 0));
}
// a fleet's AA points (see P.aa)
export function fleetAA(tg, side, d) {
  const A = P.aa, at = A.at, us = side === 'us';
  const pt = key => { const v = A.pts[key] || A.pts.DD; if (!us) return v[0] * ramp(A.jpGrow, d, at[1], at[2]);
    return d <= at[1] ? v[0] + (v[1] - v[0]) * cl(d / at[1], 0, 1) : v[1] + (v[2] - v[1]) * cl((d - at[1]) / (at[2] - at[1]), 0, 1); };
  const fast = (tg.carriers || []).some(k => k.dmg < 2) && tg.moving !== false;
  let p = 0;
  for (const k of tg.carriers || []) if (k.dmg < 2) p += pt(k.type === 'CVL' || k.type === 'CVE' ? k.type : 'CV') * (k.dmg >= 1 ? 0.5 : 1);
  for (const s of tg.ships || []) {
    if (isCV(s) || s.sunk) continue;
    const cls = s.class || s.cls, key = s.type === 'BB' && A.newBB.includes(cls) ? 'BBnew' : s.type === 'CL' && A.aaCL.includes(cls) ? 'CLAA' : s.type;
    const n = s.count ?? 1, hurt = s.count != null ? Math.min(n, s.damaged || 0) : s.damaged ? 1 : 0;
    p += pt(key) * (n - hurt * 0.5) * (key === 'BB' && fast ? A.oldFast : 1);
  }
  const nCV = (tg.carriers || []).filter(k => k.dmg < 2).length;
  return p / (tg.moving === false ? 1 : Math.pow(Math.max(1, nCV), A.ring)); // at anchor there are no rings: every gun in the harbour covers everybody
}
// one arrival over the target: bombers in one or two bands, escorts, CAP
function fightWave(w, st, ctx) {
  const { rnd, def, d, qC, aa } = ctx, C = P.cap, was = [0, st.capLost, st.escLost], out = { at: w.at, els: w.els, esc: w.esc, cap0: st.cap, capLost: 0, escLost: 0, kinds: [...new Set(w.els.map(e => e.kind))], escorted: w.esc > 0, tired: false, sent: zero(), lostPre: zero(), lostPost: zero() };
  const nAll = w.els.reduce((a, e) => a + e.n, 0) || 1;
  for (const band of ['low', 'high']) {
    const els = w.els.filter(e => (e.kind === 'T') === (band === 'low')); if (!els.length) continue;
    const n = els.reduce((a, e) => a + e.n, 0), both = w.els.length > els.length;
    let cap = st.cap * (both ? C.swamped * (def === 'jp' ? (band === 'low' ? C.jpLow : 1 - C.jpLow) : n / nAll) : 1);
    if (band === 'high' && st.tiredUntil != null && w.at < st.tiredUntil) { cap *= C.tired; out.tired = st.capTired = true; }
    const esc = w.esc * (both ? (band === 'low' ? C.escLow : 1 - C.escLow) : 1), pairs = Math.min(esc, cap);
    const free = Math.max(cap * C.leak, cap - esc * C.tie); // an escort ties up a defender whatever the types; quality decides the dogfight
    st.capLost += pairs * C.dogfight * w.qE / qC; st.escLost += pairs * C.dogfight * qC / w.qE;
    if (band === 'low' && free > 0.5) st.wentLowAt = w.at;
    for (const e of els) {
      const room = Math.min(1, free * (d < P.day.fdo ? C.kmax[0] : C.kmax[1]) * qC * e.ty.vuln / n); // a fighter can only shoot down so many in one fight, fewer of a rugged type
      const x = free * qC * capVs(def, e.kind, d) * e.ty.vuln / n;
      const kf = Math.min(0.97, room, C.maxKill * (1 - Math.exp(-C.a * x))) * (0.75 + 0.5 * rnd()), pre = C.pre[e.kind]; // kmax: before fighter direction (Aug 1942) a CAP got fewer of its fighters into the bombers
      const aaP = aa * P.aa.kind[e.kind] * (e.ty.aav ?? 1) * (ctx.isBase || e.kind === 'T' ? ctx.hush : 1);
      const cPre = binom(e.n, kf * pre, rnd), aPre = binom(e.n - cPre, aaP * P.aa.pre, rnd);
      e.drop = e.n - cPre - aPre;
      const cPost = binom(e.drop, kf * (1 - pre) / (1 - kf * pre), rnd), aPost = binom(e.drop - cPost, aaP * (1 - P.aa.pre), rnd);
      e.lost = cPre + aPre + cPost + aPost; st.capKills += cPre + cPost; st.aaKills += aPre + aPost;
      st.capLost += e.drop * (e.ty.gun || 0) * Math.min(1, free / n);
      out.sent[e.kind] += e.n; out.lostPre[e.kind] += cPre + aPre; out.lostPost[e.kind] += cPost + aPost;
    }
  }
  st.cap = Math.max(0, st.cap - st.capLost + st.capLostSeen); st.capLostSeen = st.capLost; out.capLost = st.capLost - was[1]; out.escLost = st.escLost - was[2]; // each group's share, for the timed record (battle.js)
  return out;
}

/* ---------- targets and damage ---------- */
const HULL = { BB: 'battleship', CA: 'heavy cruiser', CL: 'light cruiser', DD: 'destroyer', AP: 'transport', AK: 'cargo ship', AO: 'oiler', AV: 'seaplane tender', SS: 'submarine' };
function hulls(tg) { // every ship that can be aimed at, counted entries expanded into hulls
  const list = [];
  for (const k of tg.carriers || []) if (k.dmg < 2) list.push({ ref: k, name: k.n, type: k.type || 'CV', cls: k.cls, carrier: true });
  for (const s of tg.ships || []) {
    if (isCV(s) || s.sunk) continue;
    const c = s.count ?? 1; for (let i = 0; i < c; i++) list.push({ ref: s, idx: s.count != null ? i : null, name: s.count != null ? `a ${HULL[s.type] || 'ship'}` : s.name, type: s.type, cls: s.class });
  }
  return list;
}
function pick(list, rnd) {
  const cvs = list.filter(h => h.carrier);
  if (cvs.length && rnd() < P.target.cvPref) return cvs[Math.floor(rnd() * cvs.length)];
  return other(list, rnd);
}
function other(list, rnd) {
  const rest = list.filter(h => !h.carrier).length ? list.filter(h => !h.carrier) : list;
  const wt = h => P.target.value[h.type] || 1, tot = rest.reduce((a, h) => a + wt(h), 0);
  let r = rnd() * tot; for (const h of rest) if ((r -= wt(h)) <= 0) return h; return rest[rest.length - 1];
}
function bombTargets(els, list, moving, rnd, tally, aim) {
  for (const e of els) {
    let left = e.drop, part = 0;
    while (left > 0 && list.length) {
      let n = part || Math.min(left, P.target.flight), h = part ? other(list, rnd) : pick(list, rnd); const q = P.target, screen = h.carrier && !part && list.some(x => !x.carrier); part = 0;
      if (screen) { const got = tally.get(h); if (got && got.bombs + 2 * got.torps >= q.done[1] && rnd() < q.done[0]) h = other(list, rnd); else if (n >= 2 * q.section && rnd() < q.stray) { n -= q.section; part = q.section; } } left -= n;
      const torp = e.kind === 'T', base = e.role === 'torpedo' ? e.ty.torp : e.kind === 'B' ? e.ty.level : e.ty.hit;
      const kind = e.kind, transport = /^A[PK]/.test(h.type);
      const m = Math.max(moving ? 1 : P.hitMult.stationary[kind], transport ? P.hitMult.transport[kind] : 1);
      const hits = binom(n, base * m * (e.skill ?? 1) * aim, rnd); e.shots?.push({ h, n, hits }); if (!hits) continue;
      const rec = tally.get(h) || { bombs: 0, torps: 0 }; if (torp) rec.torps += hits; else rec.bombs += hits; tally.set(h, rec);
    }
  }
}
function carrierHit(k, b, tp, busy, def, rnd) {
  const D = P.dmg, light = k.type === 'CVL' || k.type === 'CVE', pts = (k.hits || 0) + b * D.bomb + tp * D.torp, torp = !!k.torp || tp > 0;
  const catastrophic = b > 0 && rnd() < (busy ? D.catBusy : D.catCalm) * (def === 'us' ? D.usDC : 1);
  const sunk = catastrophic || pts >= (light ? D.sinkCVL : D.sinkCV);
  const crippled = !sunk && pts >= (light ? D.sinkCVL - 1 : D.crippleCV);
  const deckOut = sunk || crippled || k.dmg >= 1 || light || (tp > 0 && rnd() < 1 - (1 - D.deckPerTorp) ** tp) || rnd() < b * D.deckPerBomb; // Lexington flew again after her torpedoes at Coral Sea
  const repair = torp || pts >= 2 ? 'heavy' : 'light';
  const lostAboard = sunk ? planes(k) : Math.min(planes(k), Math.round((b + tp) * (busy ? D.lostAboard.busy : D.lostAboard.calm) * (0.5 + rnd())));
  return { catastrophic, deckOut, repair, severity: sunk ? 'sunk' : crippled ? 'crippled' : deckOut ? 'damaged' : 'light', lostAboard,
    after: { dmg: sunk ? 2 : deckOut ? 1 : Math.min(k.dmg, 1), hits: pts, torp, repair, crippled } };
}
function shipHit(h, b, tp) {
  const hp = P.dmg.hp[h.type] || 3, pts = (h.idx == null ? h.ref.hits || 0 : 0) + b * P.dmg.bomb + tp * P.dmg.torp;
  return { severity: pts >= hp ? 'sunk' : pts * 2 >= hp ? 'damaged' : 'light', after: { hits: pts } };
}

/* ---------- the resolver ---------- */
export function resolveAttack(a) {
  const { rnd, t, side } = a, d = day(t), def = side === 'us' ? 'jp' : 'us', tg = a.target, isBase = tg.kind === 'base';
  const dty = typesFor(def, t), capType = tg.capType || (isBase ? dty.landF : dty.F), qC = T[capType].q;
  const shipsInPort = isBase && (tg.anchored || []).some(g => hulls(g).length);
  const els = a.planes.filter(p => p.n > 0).map(p => {
    const ty = T[p.type]; let kind = ty.kind;
    if (p.role === 'level' || (isBase && kind === 'T' && (!shipsInPort || tg.aim && tg.aim !== 'ships'))) kind = 'B'; // torpedo planes carry bombs unless there are ships to torpedo and nothing ashore is what they were sent for
    if (p.role === 'torpedo' && kind === 'B') kind = 'T';
    const skill = p.skill ?? (a.land && side === 'us' && kind !== 'B' ? (d < P.day.fdo ? P.skill.landUS[0] : P.skill.landUS[1]) : 1);
    return { ...p, ty, kind, skill, role: p.role || (kind === 'B' && ty.kind === 'T' ? 'level' : ty.kind === 'B' && kind === 'T' ? 'torpedo' : null), shots: [] }; // shots: who went for which ship, and how many hit
  });
  const escEls = els.filter(e => e.kind === 'F'), bombers = els.filter(e => e.kind !== 'F');
  const escN = escEls.reduce((s, e) => s + e.n, 0), qE = escN ? escEls.reduce((s, e) => s + e.n * e.ty.q, 0) / escN : 1;
  // coordination: torpedo and dive elements (or groups from different decks) may arrive apart
  const low = bombers.filter(e => e.kind === 'T'), high = bombers.filter(e => e.kind !== 'T');
  const multi = (low.length && high.length) || new Set(bombers.map(e => e.src)).size > 1;
  const pU = a.land ? P.coord.land : side === 'us' ? ramp(P.coord.us, d, P.day.fdo, P.day.late) : P.coord.jp;
  const coordinated = !multi || rnd() >= pU || !!a.whole; // (a strike already divided between two forces goes in as one)
  let waves;
  if (coordinated) waves = [{ els: bombers, esc: escN, qE, at: 0 }];
  else {
    let A = low, B = high;
    if (!low.length || !high.length) { const srcs = [...new Set(bombers.map(e => e.src))]; const first = srcs.slice(0, Math.ceil(srcs.length / 2)); A = bombers.filter(e => first.includes(e.src)); B = bombers.filter(e => !first.includes(e.src)); } // half the decks, then the other half
    if (rnd() < 0.5) [A, B] = [B, A];
    // the escorts split between the groups: low/high as in a coordinated wave, or by numbers between decks;
    // P.coord.escStray of the time they all end up with one group (they lost the others, or climbed above the wrong one)
    const nb = es => es.reduce((s, e) => s + e.n, 0), aLow = A.some(e => e.kind === 'T'), bLow = B.some(e => e.kind === 'T');
    let sA = aLow !== bLow ? (aLow ? P.cap.escLow : 1 - P.cap.escLow) : nb(A) / (nb(A) + nb(B) || 1);
    if (rnd() < P.coord.escStray) sA = rnd() < 0.5 ? 1 : 0;
    waves = [{ els: A, esc: escN * sA, qE, at: 0 }, { els: B, esc: escN * (1 - sA), qE, at: Math.round(rnd() * P.coord.gapMax) }];
  }
  const cap0 = tg.cap ?? (isBase ? baseCap(tg.base, tg.warned) : capOf(tg.carriers, def));
  const st = { cap: cap0, capLost: 0, capLostSeen: 0, escLost: 0, capKills: 0, aaKills: 0, wentLowAt: null, capTired: false,
    tiredUntil: tg.capLowT != null && t - tg.capLowT < P.coord.window ? (tg.capLowT - t) + P.coord.window : null };
  const X = P.strafe, spare = Math.round(Math.max(0, escN - cap0) * X.free), n0 = spare >= X.least && (isBase || low.length) ? spare : 0, hush = 1 - Math.min(X.hush, n0 * (isBase ? X.quiet.base : X.quiet.fleet)); // strafers: against ships only to cover torpedo planes
  const ctx = { rnd, def, d, qC, hush, isBase, aa: aaRate(a, def, d) }, aa2 = isBase ? aaRate(a, def, d, true) : ctx.aa, wout = [];
  for (const w of waves) {
    if (st.wentLowAt != null) st.tiredUntil = Math.max(st.tiredUntil ?? -1e9, st.wentLowAt + P.coord.window);
    wout.push(fightWave(w, st, w === waves[0] ? ctx : { ...ctx, aa: aa2 }));
  }
  // bombs away: ships (moving fleet, or ships at anchor), then the base itself
  const tally = new Map(); let toBase = bombers;
  const aim = 1 - ctx.aa * P.aa.spoil; // heavy flak spoils aim as well as shooting planes down
  if (!isBase) bombTargets(bombers, hulls(tg), tg.moving !== false, rnd, tally, aim);
  else if ((tg.anchored || []).length) {
    const list = tg.anchored.flatMap(g => hulls(g).map(h => ({ ...h, grp: g })));
    if (list.length) {
      const share = P.base.aims[tg.aim]?.ships ?? P.base.shipShare;
      const atShips = bombers.map(e => ({ ...e, drop: e.kind === 'T' ? e.drop : Math.round(e.drop * share) }));
      toBase = bombers.map((e, i) => ({ ...e, drop: e.drop - atShips[i].drop }));
      bombTargets(atShips, list, false, rnd, tally, aim);
    }
  }
  const busyOf = k => !!k.arming || (k.deckT != null && t - k.deckT <= P.dmg.busy) || (k.launchT != null && t - k.launchT <= P.dmg.launchBusy); // recovering and rearming is the danger, a launch only while it lasts
  const hits = [...tally].map(([h, r]) => {
    const base = { name: h.ref.n || h.name, type: h.type, cls: h.cls, carrier: !!h.carrier, bombs: r.bombs, torps: r.torps, idx: h.idx, ref: h.ref, group: h.grp || null };
    return Object.assign(base, h.carrier ? carrierHit(h.ref, r.bombs, r.torps, busyOf(h.ref), def, rnd) : shipHit(h, r.bombs, r.torps));
  }).sort((x, y) => y.carrier - x.carrier || (y.bombs + 2 * y.torps) - (x.bombs + 2 * x.torps));
  // the strafers' own losses, and (below) what they burn
  const strafe = n0 ? { n: n0, lost: binom(n0, Math.min(.3, ctx.aa * P.aa.kind.T * X.risk), rnd), planes: 0 } : null;
  // base damage and aircraft caught on the ground
  let baseRes = null;
  if (isBase) {
    const b = tg.base, all = toBase.reduce((s, e) => s + e.drop * (e.ty.w || 1), 0), works = P.base.aims[tg.aim]?.works || 0, on = all * works, W = all - on, power = Math.min(1, W / P.base.power);
    const expo = (!tg.warned ? P.base.expo.surprised : b.radar ? P.base.expo.radar : P.base.expo.warned) * (1 + crowd(b)), bank = b.shelter ? P.base.shelter : 1, destroyed = {}; let tot = 0;
    for (const k of ['fighter', 'bomber', 'dive', 'patrol']) {
      const onGround = Math.max(0, (b.air[k] || 0) - (k === 'fighter' ? cap0 : 0));
      destroyed[k] = Math.min(onGround, Math.round(onGround * expo * bank * power * (0.6 + 0.8 * rnd()))); tot += destroyed[k];
    }
    if (strafe && b.airfield) { // what the bombs leave standing on the field
      const left = {}; let all = 0; for (const k in destroyed) all += left[k] = Math.max(0, (b.air[k] || 0) - (k === 'fighter' ? cap0 : 0) - destroyed[k]); let q = Math.min(Math.round(all * X.share), Math.round(n0 * X.planes[tg.warned ? 0 : 1] * bank * (0.6 + 0.8 * rnd()))); strafe.planes = q; tot += q;
      for (const k in left) { const m = Math.min(left[k], q, Math.ceil(q * left[k] / (all || 1))); destroyed[k] += m; q -= m; } }
    const add = P.base.dmg.filter(x => W >= x * (1 + P.base.spread * Math.max(0, (b.airfield || 0) - 1))).length, after = Math.min(3, (b.dmg || 0) + add);
    baseRes = { id: b.id, warned: !!tg.warned, weight: Math.round(W), destroyed, destroyedTotal: tot, before: b.dmg || 0, after, repairDays: after * P.base.repairDays };
    if (tg.aim) baseRes.aim = tg.aim;
    if (tg.aim === 'port') { baseRes.dock0 = b.dock || 0; baseRes.dock = Math.min(3, baseRes.dock0 + P.base.quay.filter(x => on >= x * (1 + P.base.quayPort * Math.max(0, (b.port || 0) - 1))).length); } // the wharves, cranes and lighters: what comes in by sea (flow in sim/supply.js)
    if (tg.aim === 'fuel') { const [most, half, more] = P.base.dump; baseRes.burnt = Math.min(0.95, most * (1 - Math.exp(-on / (half * (1 + more * (b.fuel || 0))))) * (0.75 + 0.5 * rnd())); } // the share of its stores
  }
  // totals
  const sent = zero(), lost = zero(), dropped = zero(); let lostPre = 0, lostPost = 0;
  for (const w of wout) for (const k of KINDS) { sent[k] += w.sent[k]; lost[k] += w.lostPre[k] + w.lostPost[k]; lostPre += w.lostPre[k]; lostPost += w.lostPost[k]; }
  for (const e of bombers) dropped[e.kind] += e.drop;
  sent.F = escN; lost.F = Math.min(escN, Math.round(st.escLost * (0.7 + 0.6 * rnd())) + (strafe?.lost || 0));
  const capLost = Math.min(cap0, Math.round(st.capLost * (0.7 + 0.6 * rnd())));
  const by = { F: [escN, lost.F], D: [0, 0], T: [0, 0], B: [0, 0] }; // survivors by airframe kind (a B5N bombing a base still lands as a T)
  for (const e of bombers) { by[e.ty.kind][0] += e.n; by[e.ty.kind][1] += e.lost; }
  const survFrac = Object.fromEntries(KINDS.map(k => [k, by[k][0] ? 1 - by[k][1] / by[k][0] : 1]));
  return {
    side, kind: isBase ? 'base' : 'fleet', t, coordinated, waves: wout, sent, lost, dropped, lostPre, lostPost, lostAA: st.aaKills,
    cap: { up: cap0, type: capType, lost: capLost, kills: st.capKills, tired: st.capTired, wentLow: st.wentLowAt != null },
    capLowT: st.wentLowAt != null ? t + st.wentLowAt : tg.capLowT ?? null, survFrac,
    strafe, hits, sunk: hits.filter(h => h.severity === 'sunk').map(h => h.name), base: baseRes,
  };
}

// one ship's damage from an attack. A carrier hit more than once is hurt by the first hit (last = false: fires, and her deck out if
// that is where it ends) and takes the full result with the last.
export function applyHit(s, h, t, keep = 0, last = true) {
  if (h.carrier) {
    if (!last) { if (h.after.dmg >= 1 && s.dmg < 1) Object.assign(s, { dmg: 1, dmgT: t, settled: false, repair: h.after.repair }); return; }
    Object.assign(s, { dmg: Math.max(s.dmg || 0, h.after.dmg), hits: (s.hits || 0) + h.bombs * P.dmg.bomb + h.torps * P.dmg.torp, torp: !!s.torp || h.after.torp, repair: h.after.repair, crippled: h.after.crippled, dmgT: t, settled: false, yardAt: null, yardDays: null });
    let n = h.lostAboard;
    for (const key of ['t', 'd', 'f']) { const x = Math.min(Math.max(0, (s[key] || 0) - (key === 'f' ? keep : 0)), n); s[key] -= x; n -= x; } sync(s);
  } else if (!last) return;
  else if (h.idx == null) { s.hits = h.after.hits; if (h.severity === 'sunk') s.sunk = true; else s.damaged = h.severity; }
  else if (h.severity === 'sunk') { s.count = Math.max(0, s.count - 1); s.lost = (s.lost || 0) + 1; }
  else s.damaged = (s.damaged || 0) + 1;
}
export const aloftKeep = (k, side) => Math.round((k.f || 0) * P.cap.up[side]);
// the share of a base's planes that can fly from what is left of its fields
export const flying = (dmg, airfield) => dmg >= 2 ? 0 : dmg ? Math.max(P.base.open, 1 - 1 / Math.max(1, airfield || 1)) : 1;
export function applyBase(b, res) { for (const k in res.destroyed) b.air[k] = Math.max(0, b.air[k] - res.destroyed[k]); b.dmg = Math.max(b.dmg || 0, res.after); }
export function applyAttack(r, a) {
  const tg = a.target;
  if (tg.kind === 'base') tg.base.air.fighter = Math.max(0, tg.base.air.fighter - r.cap.lost); else loseFighters(tg.carriers, r.cap.lost);
  // the fighters flying CAP are in the air, not aboard: bombs on their deck do not touch them
  const def = a.side === 'us' ? 'jp' : 'us', aloft = new Map((tg.carriers || []).map(k => [k, Math.round((k.f || 0) * P.cap.up[def])]));
  for (const h of r.hits) applyHit(h.ref, h, r.t, aloft.get(h.ref) || 0);
  if (r.base) applyBase(tg.base, r.base);
  if (tg.kind !== 'base') crossDeck(tg.carriers);
  return r;
}
// a carrier that can no longer work aircraft: her planes in the air (her CAP) land on a sister deck that can, as far as room allows
export function crossDeck(carriers) {
  const ok = (carriers || []).filter(k => k.dmg === 0);
  for (const k of carriers || []) {
    if (k.dmg === 0 || !(k.f > 0)) continue;
    let n = k.dmg >= 2 ? k.f : Math.round(k.f * 0.5); // sunk: all her fighters were aloft or gone; out of action: those aloft
    for (const o of ok) { const room = Math.max(0, (o.f0 + o.d0 + o.t0) - planes(o)); const x = Math.min(room, n); if (x > 0) { o.f += x; k.f -= x; n -= x; sync(o); sync(k); } }
  }
}
export const attack = a => applyAttack(resolveAttack(a), a);

/* ---------- after the battle ---------- */
// fires below may still take her: a carrier whose deck is out, or one with a torpedo in her that flies on
export const inDanger = k => !k.settled && (k.dmg === 1 || (k.dmg === 0 && !!k.torp));
export const needsYard = k => k.dmg === 1 || (k.dmg === 0 && (k.hits || 0) > 0);
export function afterAction(k, side, rnd) {
  if (!inDanger(k)) return 'holding';
  k.settled = true;
  if (rnd() < P.later[side] * (k.crippled ? P.later.crippled : 1)) { k.dmg = 2; return 'sank'; }
  if (k.dmg === 1 && !k.torp && !k.crippled && (k.hits || 0) <= 3 && rnd() < P.later.patch[side]) { k.dmg = 0; return 'patched'; }
  return 'holding';
}
export function repairDays(k, side, rnd, yard = 'home') { // 'forward' (Noumea, Truk): light repairs only, half again as long
  if (yard === 'forward' && k.repair === 'heavy') return null;
  const [lo, hi] = P.repair[side][k.repair || 'light'];
  return Math.round((lo + (hi - lo) * rnd()) * (yard === 'forward' ? 1.5 : 1));
}
export function clearDamage(k) { Object.assign(k, { dmg: 0, hits: 0, torp: false, repair: null, crippled: false, settled: false, struckAt: null, torpAt: null, wound: null, deckAt: null }); }

/* ---------- plain English ---------- */
/** what the strafers did to a base, in a sentence */
export const strafed = (r, who) => !r.strafe || !r.base ? '' : r.strafe.planes ? ` ${who} strafed the field and burned ${pl(r.strafe.planes, 'plane')} of those.` : ` ${who} went down to strafe the guns.`;
const NOUN = { D: 'dive bombers', T: 'torpedo planes', B: 'bombers', F: 'fighters' };
const pl = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`, cap1 = x => x.charAt(0).toUpperCase() + x.slice(1);
const list = xs => andList(xs, true);
const fate = h => h.severity === 'sunk' ? (h.catastrophic ? 'is burning out of control' : 'is sinking') : h.severity === 'crippled' ? 'is badly hurt' : h.severity === 'damaged' ? (h.carrier ? 'cannot operate aircraft' : 'is damaged') : h.carrier && h.torps ? 'can still operate aircraft' : 'took light damage';
const what = h => [h.bombs ? pl(h.bombs, 'bomb') : '', h.torps ? `${h.torps} torpedo${h.torps > 1 ? 'es' : ''}` : ''].filter(Boolean).join(' and ');
export function summary(r, view = 'attacker') {
  const att = ['D', 'T', 'B'].filter(k => r.sent[k]).map(k => `${r.sent[k]} ${NOUN[k]}`);
  const lostAll = KINDS.reduce((s, k) => s + r.lost[k], 0), worst = ['D', 'T', 'B'].sort((x, y) => r.lost[y] - r.lost[x])[0];
  const out = [];
  if (view === 'attacker') out.push(`${list(att)}${r.sent.F ? ` with ${r.sent.F} fighters` : ''} attacked${r.coordinated ? '' : ', but the attack was not coordinated'}${r.cap.up ? ` against ${r.cap.up} defending fighters` : ''}.`);
  else out.push(`About ${KINDS.reduce((s, k) => s + r.sent[k], 0)} enemy planes attacked.${r.cap.up ? ` Our ${r.cap.up} fighters shot down ${r.cap.kills + r.lost.F} and lost ${r.cap.lost}.` : ' We had no fighters up.'}${r.lostAA ? ` Our guns shot down ${r.lostAA}.` : ''}`);
  const named = r.hits.filter(h => h.carrier || h.severity !== 'light').slice(0, 3);
  if (named.length) out.push(cap1(named.map(h => `${h.name} took ${what(h)} and ${fate(h)}`).join('; ')) + '.');
  else if (r.base) out.push(r.base.destroyedTotal ? `${pl(r.base.destroyedTotal, 'plane')} destroyed on the ground${r.base.after > r.base.before ? ' and the field damaged' : ''}.` : r.base.after > r.base.before ? 'The field was damaged but no planes were caught on the ground.' : 'Little damage.');
  else out.push('No hits.');
  out.push(view === 'attacker' ? `We lost ${pl(lostAll, 'plane')}${lostAll > 3 && r.lost[worst] > lostAll / 2 ? `, most of them ${NOUN[worst]}` : ''}.` : `The enemy lost about ${pl(lostAll, 'plane')}.`);
  return out.join(' ');
}
