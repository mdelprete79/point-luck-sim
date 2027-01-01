// Point Luck: supply. One rule for every base of either side: the enemy's carriers, warships and bombers near a place, and damage to its wharves, keep ships
// from bringing in what it needs; its own fighters and carriers keep the way open. What gets in fills its stores or lets them run down, and a base short of stores
// replaces fewer planes, mends and builds more slowly, flies less, and in the end its garrison wastes away. Pure: no state, no engine.
export const SP = {
  carrier: 0.9, carrierR: 300,   // a carrier force with sound decks at sea within so many miles of the place (each, two at most)
  warship: 0.35, warshipR: 120,  // warships without carriers right off it
  bomber: 0.4, bombers: 60, bomberR: 500, // land bombers in reach: the full amount at so many of them
  guard: 0.6, guards: 40, guardR: 300, // what its own fighters take off that, the full amount at so many; and one carrier force of its own within so many miles counts the same
  hurt: [0, 0.15, 0.45, 0.7],    // by its damage: wharves, lighters and dumps
  quay: [0, 0.45, 0.85, 1],       // by what a raid on the wharves themselves has done (b.dock, mended a level every quayDays); the worse of the two counts
  quayDays: 5,
  days: 12, port: 5, tanks: 6,   // days of stores a place holds with nothing coming in, and more for each point of its port, and of fuel beyond the second (a tank farm)
  need: 0.5,                     // the share of the normal traffic that keeps it as it is: more fills the stores, less empties them
  short: 0.5, empty: 0.02,       // stores under this: short (flies less, no new planes); under that: starving
  waste: 0.05, least: 1,         // points of garrison lost a day while starving, down to this many
  turn: { jp: 12, us: 60 },      // days in which lost planes are replaced, with everything getting through. Ours came by ship from California, a few at a time; quicker, and a fleet that never leaves port does well (tests/strategy.cjs)
};
const cl = (x, a, b) => Math.max(a, Math.min(b, x));
/** the share of its traffic that gets through, 0 to 1. s: { cv, ships: enemy forces near; bombers: theirs in reach; own: our carrier forces near; fighters: ours on the field; dmg; dock } */
export const flow = s => cl(1 - Math.max(0, SP.carrier * Math.min(2, s.cv) + SP.warship * Math.min(1, s.ships) + SP.bomber * Math.min(1, s.bombers / SP.bombers) - SP.guard * Math.min(1, s.fighters / SP.guards + s.own)) - Math.max(SP.hurt[Math.min(3, s.dmg || 0)], SP.quay[Math.min(3, s.dock || 0)]), 0, 1);
export const holds = b => SP.days + SP.port * (b.port || 0) + SP.tanks * Math.max(0, (b.fuel || 0) - 2);
/** the stores a day later, 0 to 1 */
export const next = (stores, f, b) => cl(stores + (f - SP.need) / SP.need / holds(b), 0, 1);
/** planes flown in on this day (a number that goes up by one) to make good losses */
export const planes = (side, full, have, f, stores, day) => { const r = Math.max(12 / SP.turn[side], full / SP.turn[side]) * f; return stores < SP.short ? 0 : Math.min(Math.max(0, full - have), r >= 1 ? Math.round(r) : Math.floor((day + 1) * r) - Math.floor(day * r)); };
/** the share of its planes a base has the fuel and bombs to send out */
export const flies = stores => stores >= SP.short ? 1 : 0.4 + 0.6 * stores / SP.short;
/** in words, for the base's card; null when there is nothing to say */
export const says = b => b.sup == null || b.sup >= 0.97 ? null : { days: Math.round(b.sup * holds(b)), cut: (b.flow ?? 1) < SP.need, state: b.sup < SP.empty ? 'starving' : b.sup < SP.short ? 'short' : 'ok' };
