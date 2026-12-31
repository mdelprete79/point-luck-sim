// Does Japan go for what we build? The planner alone, 40 years each: January's bases, the growth of the calendar, and one place built up hard.
// usage: node tests/jplanner/growth.mjs [place=canton] [seeds=40]
import fs from 'fs';
import { makePlanner } from '../../sim/jplanner.js';
import { odds, forceFor } from '../../sim/ground.js';
import { planOf } from '../../sim/seabees.js';
import { ITIN, tOf, buildWorld } from '../../campaign.js';
const DATA = JSON.parse(fs.readFileSync(new URL('../../1942.json', import.meta.url), 'utf8')), place = process.argv[2] || 'canton', N = +(process.argv[3] || 40), DAY = 1440;
const rng = s => () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const PLAN = planOf(DATA.bases, tOf), BASEP = Object.fromEntries(DATA.bases.map(b => [b.id, b])), garr = (b, t) => (b.changes || []).filter(c => c.owner !== 'jp' && c.garrison != null && tOf(c.date) <= t).at(-1)?.garrison ?? b.garrison ?? 0;
function year(mode, seed) {
  const rnd = rng(seed), die = rng(seed + 999), J = buildWorld(DATA).JP, legs = {}, P = makePlanner({ rnd, tOf, bases: DATA.bases, templates: DATA.jp_operations, historical: ITIN }), own = Object.fromEntries(DATA.bases.map(b => [b.id, b.owner])), tl = DATA.bases.flatMap(b => (b.changes || []).filter(c => c.owner === 'jp').map(c => [tOf(c.date), b.id]));
  const G = J.map(g => ({ id: g.id, lat: BASEP[g.base].lat, lon: BASEP[g.base].lon, state: 'itin', carriers: (g.carriers || []).map(k => ({ n: k.n, type: k.type, dmg: 0, ac: k.ac, ac0: k.ac })) })), out = { landings: 0, won: 0, at: 0, act: 0 };
  for (let d = 0; d < 365; d++) { const t = d * DAY; for (const [w, b] of tl) if (w === t && b[0] && BASEP[b].lon < 130) own[b] = 'jp';
    const seen = b => { const r = { airfield: b.airfield || 0, port: b.port || 0, works: 0 }; if (mode) for (const x of PLAN) if (x.base === b.id && x.t <= t) Object.assign(r, { airfield: x.want.airfield ?? r.airfield, port: x.want.port ?? r.port }); if (mode === 2 && b.id === place && d > 60) { r.airfield += Math.min(2, Math.floor((d - 40) / 20)); r.port += d > 130 ? 1 : 0; r.works = d < 200 ? 2 : 0; } return r; };
    for (const g of G) { const L = (legs[g.id] || []).filter(l => tOf(l.arr) <= t).at(-1); if (L) { const p = Array.isArray(L.to) ? { lat: L.to[0], lon: L.to[1] } : BASEP[L.to]; g.lat = p.lat; g.lon = p.lon; } }
    const r = P.tick({ t, groups: G, intel: { sightings: [] }, bases: Object.fromEntries(DATA.bases.map(b => [b.id, { owner: own[b.id], expect: garr(b, t), seen: own[b.id] === 'jp' ? undefined : seen(b) }])) }); Object.assign(legs, r.itineraries);
    for (const p of r.probes || []) if (p.target === place) out.act++;
    for (const L of r.landings) if (L.t >= t && L.t < t + DAY && L.kind === 'occupy' && own[L.base] !== 'jp') { out.landings++; if (L.base === place) out.at++; const ok = die() < odds(L.troops || forceFor(garr(BASEP[L.base], t)), garr(BASEP[L.base], t)); if (ok) { own[L.base] = 'jp'; out.won++; } P.events({ type: ok ? 'landed' : 'landing_failed', base: L.base, opId: L.opId, met: garr(BASEP[L.base], t) }); } }
  return out;
}
for (const [mode, name] of ['January\'s bases', 'the calendar\'s growth', `and ${place} built up by two battalions`].entries()) { const Y = Array.from({ length: N }, (_, i) => year(mode, i + 1)), av = k => (Y.reduce((a, y) => a + y[k], 0) / N).toFixed(2); console.log(`${name.padEnd(48)} landings a year ${av('landings')}, won ${av('won')}; landings at ${place} ${av('at')}, small raids on it ${av('act')}`); }
