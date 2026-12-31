// Where Japan bases its fleet (BASING in sim/jplanner.js): the same quiet weeks, then a war in the south, then Truk raided. node tests/jplanner/basing.mjs (a second)
import fs from 'fs';
import { makePlanner, GROUPS } from '../../sim/jplanner.js';
import { ITIN, tOf, buildWorld } from '../../campaign.js';
const DATA = JSON.parse(fs.readFileSync(new URL('../../1942.json', import.meta.url), 'utf8')), DAY = 1440, B = Object.fromEntries(DATA.bases.map(b => [b.id, b]));
const rng = s => () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const W0 = buildWorld(DATA), start = tOf('1942-09-01'), HELD = ['truk', 'rabaul', 'kavieng', 'lae', 'buka', 'shortland', 'tulagi', 'guadalcanal', 'kwajalein', 'palau'];
function run(seed, { fight, raids = [] }) {
  const p = makePlanner({ rnd: rng(seed), tOf, bases: DATA.bases, templates: [], historical: ITIN }), s = p.state(); for (const o of s.ops) o.state = 'done'; s.gaveUp = Object.fromEntries(DATA.bases.map(b => [b.id, 1e9])); // no operations: only the choice of a port
  const W = { t: start, bases: Object.fromEntries(DATA.bases.map(b => [b.id, { owner: HELD.includes(b.id) ? 'jp' : b.owner, fight: b.id === fight }])), intel: { sightings: [] },
    groups: W0.JP.map(g => ({ id: g.id, lat: B.kure.lat, lon: B.kure.lon, atSea: false, state: 'itin', away: false, carriers: (g.carriers || []).map(k => ({ n: k.n, type: k.type, dmg: 0, ac: k.ac, ac0: k.ac })) })) }, at = {}, days = {};
  for (let d = 0; d < 120; d++) { W.t = start + d * DAY; if (raids.includes(d)) p.events({ type: 'raid', base: 'truk', cv: 2 });
    for (const o of s.ops) if (o.dyn) o.state = 'done';
    for (const [g, l] of Object.entries(p.tick(W).itineraries)) if (l[0]) { const q = W.groups.find(x => x.id === g), to = l[0].to; if (typeof to === 'string') { q.lat = B[to].lat; q.lon = B[to].lon; at[g] = to; } }
    for (const g of W.groups) if (GROUPS[g.id].upkeep && at[g.id] === 'truk') days[g.id] = (days[g.id] || 0) + 1; }
  return days;
}
const mean = o => { const t = {}; for (let s = 1; s <= 12; s++) for (const [g, n] of Object.entries(run(s, o))) t[g] = (t[g] || 0) + n / 12; return t; }, ids = Object.keys(GROUPS).filter(g => GROUPS[g].upkeep);
const rows = { 'quiet': mean({}), 'fight at Guadalcanal': mean({ fight: 'guadalcanal' }), '...and Truk raided four times': mean({ fight: 'guadalcanal', raids: [30, 38, 46, 54] }) }, sum = r => ids.reduce((a, g) => a + (r[g] || 0), 0);
console.log('days of 120 at Truk, mean of 12 campaigns'.padEnd(44), ids.map(g => g.slice(0, 8).padStart(9)).join('')); for (const [k, r] of Object.entries(rows)) console.log(k.padEnd(44), ids.map(g => (r[g] || 0).toFixed(0).padStart(9)).join(''));
const [q, f, x] = Object.values(rows).map(sum); console.log(f > q * 1.2 && x < f * 0.8 ? 'ok' : 'FAIL: a war in the south must draw the fleet to Truk, and raids must drive it out'); process.exitCode = f > q * 1.2 && x < f * 0.8 ? 0 : 1;
