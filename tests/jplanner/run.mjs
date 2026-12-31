// Drives the Japanese planner through mocked 1942 years and prints the chosen operations by month.
// usage: node tests/jplanner/run.mjs [scenario] [seed]     (scenarios: historical coral truk midway quiet; default all)
import fs from 'fs';
import { makePlanner, PLANNED_BASES } from '../../sim/jplanner.js';
import { ITIN, tOf, buildWorld } from '../../campaign.js';

const DATA = JSON.parse(fs.readFileSync(new URL('../../1942.json', import.meta.url), 'utf8'));
const DAY = 1440, BASEP = Object.fromEntries(DATA.bases.map(b => [b.id, b]));
const mulberry = s => () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const day = s => tOf(s);
const ds = t => new Date(Date.UTC(1942, 0, 1) + t * 60000).toISOString().slice(5, 10);

/* ---- stand-in battles: fired when an operation's striking force reaches its objective ---- */
const hit = (W, names, dmg, air) => { for (const g of W.groups) for (const k of g.carriers || []) if (names.includes(k.n) && k.dmg < 2) { k.dmg = Math.max(k.dmg, dmg); if (air) k.ac = Math.round(k.ac * air); } };
const deplete = (W, names, f) => hit(W, names, 0, f);
const raids = [['1942-02-01', 'kwajalein', 2], ['1942-02-24', 'wake', 1], ['1942-03-04', 'marcus', 1], ['1942-03-10', 'lae', 2], ['1942-04-18', 'yokosuka', 1]];
const watchtower = { '1942-08-07': W => { for (const b of ['guadalcanal', 'tulagi']) if (W.bases[b].owner === 'jp') W.bases[b].owner = 'us'; } };
const kaBattles = (W, n) => { // Eastern Solomons on the first carrier sortie, Santa Cruz on the fifth
  if (n === 1) { hit(W, ['Ryujo'], 2); return { usClaimed: 1, lat: -6, lon: 163, cv: 2 }; }
  if (n === 5) { hit(W, ['Shokaku', 'Zuiho'], 1); return { usClaimed: 2, lat: -8.5, lon: 166.5, cv: 2 }; }
};
const coralHist = W => { hit(W, ['Shoho'], 2); hit(W, ['Shokaku'], 1); deplete(W, ['Zuikaku'], 0.5); return { usClaimed: 2, lat: -15, lon: 156, cv: 2 }; };
const midwayHist = W => { hit(W, ['Akagi', 'Kaga', 'Soryu', 'Hiryu'], 2); return { usClaimed: 2, lat: 31, lon: -176, cv: 3 }; };
const SCEN = {
  historical: { title: 'Historical year: events follow 1942', raids, dated: watchtower, battles: { mo: coralHist, mi: midwayHist, ka: kaBattles }, repulse: b => b === 'midway' },
  coral: { title: 'Kido Butai loses Shokaku and Zuikaku (and Shoho) at Coral Sea; Midway a costly draw', raids, dated: watchtower,
    battles: { mo: W => { hit(W, ['Shokaku', 'Zuikaku', 'Shoho'], 2); return { usClaimed: 1, lat: -15, lon: 156, cv: 2 }; }, mi: W => { hit(W, ['Akagi', 'Kaga'], 2); return { usClaimed: 2, lat: 31, lon: -176, cv: 3 }; }, ka: kaBattles },
    repulse: b => b === 'midway' },
  truk: { title: 'US carriers raid Truk in February; every landing at Rabaul is thrown back', raids: [...raids, ['1942-02-14', 'truk', 2]], dated: watchtower,
    battles: { mo: coralHist, mi: midwayHist, ka: kaBattles }, repulse: b => b === 'rabaul' || b === 'midway' },
  midway: { title: 'Midway is a Japanese win (three US carriers claimed, Hiryu damaged); no US landing at Guadalcanal', raids, dated: {},
    battles: { mo: coralHist, mi: W => { hit(W, ['Hiryu'], 1); return { usClaimed: 3, lat: 31, lon: -176, cv: 3 }; }, ka: kaBattles }, repulse: () => false },
  quiet: { title: 'Quiet year: the US never raids, fights or lands', raids: [], dated: {}, battles: {}, repulse: () => false },
};

function runYear(key, seed) {
  const sc = SCEN[key], rnd = mulberry(seed), world0 = buildWorld(DATA);
  const W = { t: 0, bases: Object.fromEntries(DATA.bases.map(b => [b.id, { owner: b.owner }])), intel: { sightings: [] },
    groups: world0.JP.map(g => ({ id: g.id, lat: BASEP[g.base].lat, lon: BASEP[g.base].lon, atSea: false, state: 'itin', away: false, carriers: (g.carriers || []).map(k => ({ n: k.n, type: k.type, dmg: 0, ac: k.ac, ac0: k.ac })) })) };
  const legs = {}, planner = makePlanner({ rnd, tOf, bases: DATA.bases, templates: DATA.jp_operations, historical: ITIN });
  const timeline = DATA.bases.flatMap(b => (b.changes || []).filter(c => !PLANNED_BASES.has(b.id) && c.owner === 'jp').map(c => ({ t: day(c.date), base: b.id })));
  const fired = new Set(), kaN = { n: 0 }, out = [], taken = [], hypo = {};
  const addCV = (gid, n, type, ac) => { let g = W.groups.find(x => x.id === gid); if (!g) { const b = BASEP[gid === 'shoho' ? 'truk' : 'kure']; g = { id: gid, lat: b.lat, lon: b.lon, atSea: false, state: 'itin', away: false, carriers: [] }; W.groups.push(g); } g.carriers.push({ n, type, dmg: 0, ac, ac0: ac }); };
  const reinf = [['1942-04-01', () => addCV('shoho', 'Shoho', 'CVL', 18)], ['1942-05-03', () => addCV('cd4', 'Junyo', 'CV', 48)], ['1942-07-31', () => addCV('cd4', 'Hiyo', 'CV', 48)]];
  for (let d = 0; d < 365; d++) {
    const t = d * DAY; W.t = t;
    for (const [s, f] of reinf) if (day(s) === t) f();
    for (const e of timeline) if (e.t === t) W.bases[e.base].owner = 'jp';
    if (sc.dated[ds(t).replace(/^/, '1942-')]) sc.dated['1942-' + ds(t)](W);
    for (const [s, base, cv] of sc.raids) if (day(s) === t) { planner.events({ type: 'raid', base, cv }); }
    // move groups along their legs; striking forces reaching the objective trigger the stand-in battle
    for (const g of W.groups) {
      for (const k of g.carriers) { if (k.dmg === 1) { k.rep = (k.rep || 0) + 1; if (k.rep > 45) { k.dmg = 0; k.rep = 0; k.ac = Math.round(k.ac0 * 0.6); } } else if (k.dmg === 0 && k.ac < k.ac0) k.ac = Math.min(k.ac0, k.ac + Math.ceil(k.ac0 / 40)); }
      const wasRetire = g.state === 'retire';
      g.state = g.carriers.length && !g.carriers.some(k => k.dmg === 0) && g.carriers.some(k => k.dmg === 1) ? 'retire' : 'itin';
      if (g.state === 'retire') { Object.assign(g, { lat: BASEP.kure.lat, lon: BASEP.kure.lon, atSea: false }); continue; }
      if (wasRetire) continue;
      const L = legs[g.id] || []; const cur = L.find(l => l.d <= t && t < l.a); const done = L.filter(l => l.a <= t).at(-1);
      if (done) { const p = Array.isArray(done.to) ? { lat: done.to[0], lon: done.to[1] } : BASEP[done.to]; Object.assign(g, { lat: p.lat, lon: p.lon, atSea: Array.isArray(done.to), away: !!done.away }); }
      if (cur) { const a = done ? { lat: g.lat, lon: g.lon } : { lat: g.lat, lon: g.lon }, b = Array.isArray(cur.to) ? { lat: cur.to[0], lon: cur.to[1] } : BASEP[cur.to], f = (t - cur.d) / (cur.a - cur.d); Object.assign(g, { lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f, atSea: true }); }
      for (const l of L) if (l.role === 'striking' && l.a > t - DAY && l.a <= t) {
        const opk = l.op.split('-')[0], key = opk === 'ka' ? l.op + '@' + l.a : opk; if (fired.has(key) || !sc.battles[opk]) continue; fired.add(key); // each battle once (KA per sortie)
        const r = opk === 'ka' ? sc.battles.ka(W, ++kaN.n) : sc.battles[opk](W); if (!r) continue;
        planner.events({ type: 'carriers_hit' }); planner.events({ type: 'battle', ...r }); out.push({ t, text: `  ** battle (${opk}): Japan claims ${r.usClaimed} US carrier(s); own carriers now ${W.groups.flatMap(g => g.carriers).filter(k => k.dmg >= 1).map(k => k.n + (k.dmg > 1 ? ' sunk' : ' dmg')).join(', ')}` });
      }
    }
    for (const g of W.groups) for (const k of g.carriers) if (k.dmg >= 2) k.ac = 0;
    const res = planner.tick(W);
    for (const [gid, ls] of Object.entries(res.itineraries)) legs[gid] = ls.map(l => ({ ...l, d: tOf(l.dep), a: tOf(l.arr) }));
    for (const l of res.log) out.push(l);
    for (const L of res.landings) if (L.t >= t && L.t < t + DAY) {
      if (sc.repulse(L.base)) planner.events({ type: 'landing_failed', base: L.base, opId: L.opId });
      else { if (L.kind === 'occupy') { W.bases[L.base].owner = 'jp'; taken.push(`${L.base} ${ds(L.t)}`); } planner.events({ type: 'landed', base: L.base, opId: L.opId }); }
    }
    for (const o of res.operations) for (const k of ['code', 'objective', 'dates', 'forces']) if (o.revealed[k] && !(hypo[o.id] || {})[k]) (hypo[o.id] = hypo[o.id] || { D: o.D })[k] = ds(t);
  }
  return { out, taken, hypo, state: planner.state() };
}

const SHOW = new Set(['planned', 'active', 'done', 'postponed', 'failed', 'dropped', 'declined', 'doctrine', 'slipped', 'forces', 'reopened']);
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const which = process.argv[2] && SCEN[process.argv[2]] ? [process.argv[2]] : Object.keys(SCEN), seed = +(process.argv[3] || 1);
for (const key of which) {
  const r = runYear(key, seed);
  console.log(`\n=== ${key}: ${SCEN[key].title} (seed ${seed}) ===`);
  let m = -1;
  for (const l of r.out) {
    if (l.what && !SHOW.has(l.what)) continue;
    const mm = Math.floor(new Date(Date.UTC(1942, 0, 1) + l.t * 60000).getUTCMonth()); if (mm !== m) { m = mm; console.log(MON[m]); }
    console.log('  ' + l.text.replace(/; value .*$/, '').slice(0, 170));
  }
  console.log('Bases taken: ' + (r.taken.join(', ') || 'none'));
  console.log('HYPO decoded (first day each item was readable): ' + Object.entries(r.hypo).filter(([id]) => !/^(hunt|cover)/.test(id)).map(([id, h]) => `${id} D${(h.D || '').slice(5, 10)} code ${h.code || '-'} obj ${h.objective || '-'} dates ${h.dates || '-'} forces ${h.forces || '-'}`).join('; '));
}
