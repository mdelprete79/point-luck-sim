// Point Luck: the ground war, kept abstract. Troops are counted in points of about 1,500 men, the same scale as a base's garrison (0 to 5).
// A landing is a fight over days, not a coin toss: every six hours each side loses in proportion to what the other still has, the defenders
// have the beach and (from a proper garrison up) guns and dug-in positions, and planes and carriers near by weigh in. Pure: no state, no engine.
export const GP = {
  men: 1500, ship: 0.5,       // men a point; points a transport carries (5 transports: about 3,700 men)
  rate: 0.0195,               // share of the other side's strength lost each six hours: an even fight against a dug-in garrison lasts about twelve days
  beach: 1.3, fort: 1.8,      // the defender's advantage; and on top of it, for a garrison of 3 or more
  bombed: 0.85,               // a field knocked out by strikes: the defence is shaken
  hungry: 0.8,                // a garrison cut off from supply (sim/supply.js)
  air: 0.45, field: 0.3,      // more losses for the enemy: a carrier force overhead (it decides an even fight), own bombers on the field
  cover: 0.6, covers: 36,      // and own fighters over the beach: the full amount at so many. They keep the enemy's planes off the men and his boats off the beach; they do not hold ground
  luck: 0.48,                 // no two landings go alike (leaders, surf, a lost battalion): how far a fight's own fortune can tilt it, either way
  broken: 0.3, spent: 0.3,    // a side gives way when this share of its strength is left
  few: 0.35, remnant: 0.1,    // or when no more points than this are left, however few it began with: defenders, attackers
  stay: 40,                   // hours a convoy lies off the beach, unloading: the first two ashore take the men, the rest their guns, food and shells (Lae and Salamaua: still there two days on)
  sure: 4.5,                  // how sharply a staff's estimate turns on the balance of strength (fitted to what step does)
  lift: 5, spare: 1.6, least: 1, // what Japan can carry to one landing; it sends least + spare x the garrison it expects
};
/** what a landing force needs against the garrison expected there, in points, and the transports to carry it */
export const forceFor = expect => Math.min(GP.lift, GP.least + GP.spare * Math.max(0, expect));
export const shipsFor = pts => Math.max(2, Math.ceil(pts / GP.ship));
export const men = pts => { const n = pts * GP.men; return n >= 950 ? `${(Math.round(n / 500) * 500).toLocaleString('en-US')} men` : `${Math.max(100, Math.round(n / 100) * 100)} men`; };
/** a new fight: att and def in points; by = who is landing ('jp' or 'us') */
export const begin = (by, att, def, t, rnd) => ({ tilt: 1 + GP.luck * (rnd() + rnd() - 1), by, att, att0: att, def, def0: def, guns: def >= 3 ? GP.beach * GP.fort : def > 0 ? GP.beach : 1, t0: t, n: 0 });
/** more men ashore for one side */
export function join(f, side, pts) { if (side === f.by) { f.att += pts; f.att0 = Math.max(f.att0, f.att); } else { f.def += pts; f.def0 = Math.max(f.def0, f.def); } }
const breaks = def0 => Math.max(GP.few, GP.broken * def0), spent = att0 => Math.max(GP.remnant, GP.spent * att0);
/** how much more one side costs the other for its planes: carrier forces overhead, own bombers in reach (yes or no), own fighters over the beach */
export const boost = (air, field, cover) => 1 + GP.air * Math.min(2, air || 0) + (field ? GP.field : 0) + GP.cover * Math.min(1, (cover || 0) / GP.covers);
/** who has the sky: the attackers' planes against the defenders', and what bombs and hunger take off the defence. o as for step() */
export const skyOf = o => boost(o.attAir, o.attField, o.attCover) / boost(o.defAir, o.defField, o.defCover) / (o.bombed ? GP.bombed : 1) / (o.hungry ? GP.hungry : 1);
/** six hours of it. o: { attAir, defAir: carrier forces overhead (0 to 2), attField, defField: own bombers in reach, attCover, defCover: own fighters in reach, bombed, hungry }. Returns null, 'taken' or 'thrown back' */
export function step(f, o, rnd) {
  const luck = () => 0.65 + 0.7 * rnd(); f.sky = skyOf(o); // who has the sky, for stands
  const dug = f.guns > GP.beach ? GP.fort : 1; // men in dug-in positions are hard to kill: the same odds, but a slower fight
  const a = f.def * GP.rate * f.guns / dug * (o.bombed ? GP.bombed : 1) * (o.hungry ? GP.hungry : 1) * boost(o.defAir, o.defField, o.defCover) / f.tilt * luck(), d = f.att * GP.rate / dug * boost(o.attAir, o.attField, o.attCover) * f.tilt * luck();
  f.att = Math.max(0, f.att - a); f.def = Math.max(0, f.def - d); f.n++;
  if (f.def <= breaks(f.def0)) return 'taken'; if (f.att <= spent(f.att0)) return 'thrown back'; return null;
}
// the chance that the attackers outlast the defenders, from what each can still lose before it gives way
const chance = (att, att0, def, def0, guns) => { const a = att * att - spent(att0) ** 2, d = guns * (def * def - breaks(def0) ** 2); if (a <= 0) return 0; if (d <= 0) return 1; const r = (a / d) ** GP.sure; return r / (r + 1); };
/** the chance of taking a place, for a staff that must judge beforehand; sky: skyOf() of the planes expected on either side */
export const odds = (att, def, sky = 1) => chance(att, att, def, def, (def >= 3 ? GP.beach * GP.fort : GP.beach) / sky);
/** how it stands, in words, for the side that asks: the men left on each side and who has had the sky */
export const stands = (f, side) => { const p = chance(f.att, f.att0, f.def, f.def0, f.guns / (f.sky || 1)), r = side === f.by ? p : 1 - p; return r > 0.65 ? 'gaining the upper hand' : r < 0.35 ? 'losing ground' : 'evenly matched'; };
