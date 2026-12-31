// Situations as plain data, decided by sim/decide.js, with their traces. Then a randomized sweep.
// usage: node tests/decide/run.mjs [scenario|sweep|all] [--json]
import fs from 'fs';
import { decide, planMissions, personalityOf, styleOf, W } from '../../sim/decide.js';
import * as intel from '../../sim/intel.js';
import { makeRng, gdest, gdist } from '../../sim/geo.js';

const DATA = JSON.parse(fs.readFileSync(new URL('../../1942.json', import.meta.url), 'utf8'));
const BASE = Object.fromEntries(DATA.bases.map(b => [b.id, b]));
const ADM = Object.fromEntries([...DATA.us.admirals, ...DATA.jp.admirals].map(a => [a.name.split(' ').filter(w => !/^(Jr\.|[A-Z]\.)$/.test(w)).at(-1).toLowerCase(), a]));
const tOf = s => { const [y, m, d] = s.slice(0, 10).split('-').map(Number); return (Date.UTC(y, m - 1, d) - Date.UTC(1942, 0, 1)) / 60000 + (+s.slice(11, 13) || 0) * 60; };
const pos = id => ({ lat: BASE[id].lat, lon: BASE[id].lon });
const who = (name, side = 'us') => ({ cmdr: name, side, personality: personalityOf(ADM[name].traits) });
const args = process.argv.slice(2), which = args.find(a => !a.startsWith('--')) || 'all', JSONOUT = args.includes('--json');

// a carrier task force's own forces (known to its commander)
const TF16 = () => ({ carriers: [{ n: 'Enterprise', type: 'CV', f: 27, d: 36, t: 14, dmg: 0 }, { n: 'Yorktown', type: 'CV', f: 25, d: 37, t: 13, dmg: 0 }],
  ships: [{ type: 'CA', count: 4 }, { type: 'DD', count: 8 }], fuel: 0.8, fast: 30, cruise: 16, airborne: false });
// build a side's beliefs through intel.js, exactly as the engine will
function book(side, t, reports) { const b = intel.makeBook(side); for (const r of reports) r.forecast ? intel.forecast(b, r) : intel.sight(b, r); intel.age(b, t); return b; }

function show(title, d) {
  const tr = d.trace;
  if (JSONOUT) { console.log(JSON.stringify({ title, trace: tr })); return; }
  console.log(`\n--- ${title}`);
  console.log(`    ${tr.actor.name} (${tr.actor.cmdr}, ${tr.actor.style}; a${tr.actor.personality?.aggression.toFixed(2)} c${tr.actor.personality?.caution.toFixed(2)} i${tr.actor.personality?.initiative.toFixed(2)}), mission ${tr.actor.mission}, leash ${tr.actor.leash}, event ${tr.event}`);
  for (const b of tr.beliefs) console.log(`    believes: ${b}`);
  for (const o of tr.options) console.log(`    ${o.label === tr.chosen ? '>' : ' '} ${o.score.toFixed(2).padStart(6)}  ${o.label.padEnd(54)} ${o.inside ? 'in ' : 'OUT'} u${(o.urgency ?? 0).toFixed(2)}  ${Object.entries(o.parts).map(([k, v]) => `${k} ${v}`).join(', ')}`);
  console.log(`    authority: ${tr.authority}${tr.meanwhile ? ` (meanwhile: ${tr.meanwhile})` : ''}`);
  console.log(`    "${tr.why}"`);
}

const SC = {};

/* 1-2. dawn contact at 200 nm, torpedo planes (TBD, 150 nm) out of range: bold vs careful, spotted vs not, dawn vs afternoon */
SC.contact = () => {
  for (const [hour, when] of [[6.2, 'dawn'], [16.1, 'late afternoon']]) for (const spotted of [false, true]) for (const name of ['halsey', 'fletcher']) {
    const t = tOf('1942-05-08') + 6 * 60, me = { lat: -15.5, lon: 157 }, them = gdest(me, 15, 200);
    const b = book('us', t, [{ ref: 'kido5', kind: 'carriers', lat: them.lat, lon: them.lon, err: 20, t: t - 30, course: 200, spd: 18, est: { carriers: 2, fighters: 40, bombers: 80, ships: 9 }, label: 'Carrier force', src: 'Enterprise scouts', confidence: 0.85 }]);
    const actor = { id: 'tf16', type: 'tf', name: 'TF 16', ...who(name), leash: 'judgment', mission: { kind: 'patrol', target: { ...me }, r: 250 } };
    const view = { t, hour, pos: me, tracks: intel.view(b, me, t), own: TF16(), home: { pos: pos('noumea'), name: 'Noumea' }, spotted: spotted ? t - 40 : null };
    show(`contact 200 nm, ${when}, ${spotted ? 'SPOTTED' : 'unspotted'}, ${name}`, decide(actor, view, { rnd: makeRng(7), event: 'contact' }));
  }
};

/* 3. a raid spotted on approach: a warned base holding 18 bombers vs an empty one */
SC.raidSpotted = () => {
  for (const [label, est, holds] of [['18 bombers', { fighters: 9, bombers: 18, dive: 0, patrol: 6, airfield: 3, warned: true }, 0], ['empty', { fighters: 3, bombers: 0, dive: 0, patrol: 4, airfield: 3, warned: true }, 0],
    ['18 bombers, spotted again after holding a day', { fighters: 9, bombers: 18, dive: 0, patrol: 6, airfield: 3, warned: true }, 1]])
    for (const name of ['halsey', 'spruance', 'brown']) {
      const t = tOf('1942-02-01') - 8 * 60, tgt = pos('kwajalein'), me = gdest(tgt, 60, 400);
      const b = book('us', t, [{ ref: 'base:kwajalein', kind: 'base', lat: tgt.lat, lon: tgt.lon, err: 0, t: t - 24 * 60, est, label: 'Kwajalein', src: 'HYPO', confidence: 0.6 }]);
      const actor = { id: 'tf8', type: 'tf', name: 'TF 8', ...who(name), leash: 'judgment', mission: { kind: 'raid', target: 'kwajalein', home: 'pearl' } };
      const view = { t, hour: 15, pos: me, tracks: intel.view(b, me, t), own: { ...TF16(), carriers: [TF16().carriers[0]] }, home: { pos: pos('pearl'), name: 'Pearl Harbor' }, spotted: t - 10, raid: { stage: 'approach', strikes: 0, holds } };
      show(`raid on Kwajalein spotted at 400 nm, base ${label}, ${name}`, decide(actor, view, { rnd: makeRng(3), event: 'spotted' }));
    }
};

/* 4. the first strike on the base is back: well (light losses, many destroyed) vs badly; second strike? */
SC.raidStruck = () => {
  for (const [label, last, est] of [['went well', { sent: 60, lost: 3, destroyed: 24 }, { fighters: 2, bombers: 9, dive: 0, patrol: 2, airfield: 3, warned: true }],
    ['went badly', { sent: 60, lost: 17, destroyed: 3 }, { fighters: 14, bombers: 16, dive: 0, patrol: 5, airfield: 3, warned: true }]])
    for (const name of ['halsey', 'spruance', 'brown']) {
      const t = tOf('1942-02-01') + 9 * 60, tgt = pos('kwajalein'), me = gdest(tgt, 60, 140);
      const b = book('us', t, [{ ref: 'base:kwajalein', kind: 'base', lat: tgt.lat, lon: tgt.lon, err: 0, t: t - 60, est, label: 'Kwajalein', src: 'strike report', confidence: 0.8 }]);
      const actor = { id: 'tf8', type: 'tf', name: 'TF 8', ...who(name), leash: 'judgment', mission: { kind: 'raid', target: 'kwajalein', home: 'pearl' } };
      const view = { t, hour: 9.5, pos: me, tracks: intel.view(b, me, t), own: { ...TF16(), carriers: [TF16().carriers[0]] }, home: { pos: pos('pearl'), name: 'Pearl Harbor' }, spotted: t - 60, raid: { stage: 'strike', strikes: 1, last } };
      show(`raid strike ${label}, ${name}`, decide(actor, view, { rnd: makeRng(5), event: 'struck' }));
    }
};

/* 5. a Japanese carrier group after a US raid nearby: Nagumo vs Yamaguchi */
SC.jpAfterRaid = () => {
  for (const name of ['nagumo', 'yamaguchi']) for (const dist of [230, 330]) {
    const t = tOf('1942-02-01') + 12 * 60, me = gdest(pos('kwajalein'), 280, 500), us = gdest(me, 80, dist);
    const b = book('jp', t, [{ ref: 'tf8', kind: 'carriers', lat: us.lat, lon: us.lon, err: 50, t: t - 150, course: 60, spd: 22, est: { carriers: 1, fighters: 18, bombers: 50, ships: 8 }, label: 'American carrier force', src: 'returning strike', confidence: 0.6 },
      { ref: 'base:midway', kind: 'base', lat: 28.21, lon: -177.38, err: 0, t: t - 1440, est: { bombers: 0, fighters: 20 }, label: 'Midway', confidence: 0.5 }]);
    const actor = { id: 'cd2', type: 'tf', name: 'Carrier Division 2', ...who(name, 'jp'), leash: 'free', mission: { kind: 'patrol', target: { ...me }, r: 200 } };
    const own = { carriers: [{ n: 'Soryu', type: 'CV', f: 21, d: 18, t: 18, dmg: 0 }, { n: 'Hiryu', type: 'CV', f: 21, d: 18, t: 18, dmg: 0 }], ships: [{ type: 'CA', count: 2 }, { type: 'DD', count: 4 }], fuel: 0.7, fast: 30, cruise: 16 };
    const view = { t, hour: 10.5, pos: me, tracks: intel.view(b, me, t), own, home: { pos: pos('truk'), name: 'Truk' }, spotted: null };
    show(`Japanese carriers after a US raid, US force ${dist} nm off, ${name}`, decide(actor, view, { rnd: makeRng(11), event: 'contact' }));
  }
};

/* 6. a Japanese base: patrol found a US force at 420 nm; 20 bombers and 6 fighters (A5M, 250 nm) */
SC.jpBase = () => {
  for (const [name, traits] of [['tsukahara', null], ['inoue', null], ['kakuta', null]]) {
    const t = tOf('1942-02-20') + 10 * 60, me = pos('truk'), us = gdest(me, 100, 420);
    const b = book('jp', t, [{ ref: 'tf11', kind: 'carriers', lat: us.lat, lon: us.lon, err: 25, t: t - 30, course: 270, spd: 20, est: { carriers: 1, fighters: 20, bombers: 50, ships: 9 }, label: 'American carrier force', src: 'flying boat', confidence: 0.85 }]);
    const actor = { id: 'base:rabaul', type: 'base', name: 'Rabaul air group', ...who(name, 'jp'), leash: 'free', mission: { kind: 'patrol' } };
    const view = { t, hour: 10, pos: me, tracks: intel.view(b, me, t), own: { air: { fighter: 6, bomber: 20, dive: 0, patrol: 6 }, dmg: 0, airfield: 2 }, home: { pos: me, name: 'Rabaul' } };
    show(`Japanese base, US carriers at 420 nm, ${name}`, decide(actor, view, { rnd: makeRng(13), event: 'contact' }));
  }
};

/* 7. a task force at 25% fuel, far from home, nothing in sight; then with a carrier contact */
SC.fuel = () => {
  for (const contact of [false, true]) for (const name of ['halsey', 'fletcher']) {
    const t = tOf('1942-03-10') + 8 * 60, me = gdest(pos('pearl'), 235, 1900);
    const reps = contact ? [{ ref: 'g', kind: 'surface', lat: gdest(me, 300, 180).lat, lon: gdest(me, 300, 180).lon, err: 30, t: t - 40, course: 120, spd: 14, est: { ships: 6 }, label: 'Cruiser force', confidence: 0.8 }] : [];
    const actor = { id: 'tf17', type: 'tf', name: 'TF 17', ...who(name), leash: 'judgment', mission: { kind: 'patrol', target: { ...me }, r: 250 } };
    const view = { t, hour: 8, pos: me, tracks: intel.view(book('us', t, reps), me, t), own: { ...TF16(), fuel: 0.25 }, home: { pos: pos('pearl'), name: 'Pearl Harbor' } };
    show(`fuel at 25%, 1900 nm from Pearl, ${contact ? 'cruisers 180 nm off' : 'nothing in sight'}, ${name}`, decide(actor, view, { rnd: makeRng(17), event: 'hourly' }));
  }
};

/* 8. idle task forces with theater priorities, with and without a HYPO forecast of an operation against Midway */
const AREAS = {
  'Hawaii and Midway': { c: { lat: 25.5, lon: -169 }, r: 600, station: { lat: 29.5, lon: -175 }, stationName: 'north of Midway' },
  'Central Pacific': { c: { lat: 8, lon: 170 }, r: 700, station: { lat: 14, lon: -177 } },
  'Coral Sea': { c: { lat: -13, lon: 154 }, r: 450, station: { lat: -15, lon: 158 } },
};
SC.plan = () => {
  for (const hypo of [false, true]) {
    const t = tOf('1942-05-26') + 9 * 60;
    const fc = hypo ? [{ id: 'f1', kind: 'carriers', forecast: true, pos: pos('midway'), t: tOf('1942-06-04'), confidence: 0.45, label: 'carriers off Midway around June 4', target: 'midway' }] : [];
    const bases = ['kwajalein', 'wake', 'maloelap', 'jaluit'].map(id => ({ id, short: BASE[id].name.split(' ')[0], pos: pos(id), est: { fighters: 10, bombers: id === 'kwajalein' ? 18 : 9, patrol: 6, airfield: BASE[id].airfield } }));
    const units = ['halsey', 'fletcher'].map((name, i) => ({ actor: { id: 'tf' + (16 + i), name: `TF ${16 + i}`, type: 'tf', ...who(name === 'halsey' ? 'spruance' : name), leash: 'judgment' },
      view: { pos: pos('pearl'), hour: 12, own: TF16(), home: { pos: pos('pearl'), name: 'Pearl Harbor' } } }));
    const res = planMissions(units, [{ area: 'Central Pacific', aim: 'raid' }, { area: 'Hawaii and Midway', aim: 'defend' }], { t, areas: AREAS, bases, forecasts: fc }, { rnd: makeRng(19) });
    for (const r of res) show(`idle task force, priorities raid Central Pacific then defend Hawaii, ${hypo ? 'HYPO predicts Midway June 4' : 'no forecast'}`, r);
  }
};

/* 9. the leash: closing on transports beyond reach, outside the patrol area, under tight, judgment and free leashes; then Nimitz holds it */
SC.leash = () => {
  const t = tOf('1942-08-24') + 6 * 60, me = { lat: -10, lon: 163 }, them = gdest(me, 300, 310), center = gdest(me, 120, 90);
  const b = book('us', t, [{ ref: 'tg', kind: 'transports', lat: them.lat, lon: them.lon, err: 20, t: t - 30, course: 120, spd: 12, est: { ships: 10, transports: 5 }, label: 'Transport group', confidence: 0.85 }]);
  const view = { t, hour: 7, pos: me, tracks: intel.view(b, me, t), own: TF16(), home: { pos: pos('noumea'), name: 'Noumea' } };
  for (const leash of ['tight', 'judgment', 'free']) {
    const actor = { id: 'tf61', type: 'tf', name: 'TF 61', ...who('fletcher'), leash, mission: { kind: 'patrol', target: center, r: 60 } };
    show(`transports 310 nm off, beyond reach and outside the patrol box, leash ${leash}`, decide(actor, view, { rnd: makeRng(23), event: 'contact' }));
  }
  const actor = { id: 'tf61', type: 'tf', name: 'TF 61', ...who('fletcher'), leash: 'judgment', mission: { kind: 'patrol', target: center, r: 60 } };
  const d = decide(actor, view, { rnd: makeRng(23), event: 'contact' });
  if (d.authority.mode === 'propose' || d.authority.mode === 'ask') { const L = actor.ledger = {}; (L.declined = {})[d.authority.key] = t; }
  show('same, an hour after Nimitz said hold present orders', decide(actor, { ...view, t: t + 60 }, { rnd: makeRng(23), event: 'hourly' }));
};

/* 10. a friend has lost his carriers 250 nm away and Japanese carriers are about */
SC.cover = () => {
  for (const name of ['spruance', 'fletcher']) {
    const t = tOf('1942-06-04') + 14 * 60, me = { lat: 31.5, lon: -175 }, fr = gdest(me, 250, 250), jp = gdest(fr, 290, 280);
    const b = book('us', t, [{ ref: 'kb', kind: 'carriers', lat: jp.lat, lon: jp.lon, err: 60, t: t - 180, course: 300, spd: 20, est: { carriers: 1, fighters: 12, bombers: 15 }, label: 'Carrier force', confidence: 0.6 }]);
    const actor = { id: 'tf16', type: 'tf', name: 'TF 16', ...who(name), leash: 'judgment', mission: { kind: 'patrol', target: { ...me }, r: 150 } };
    const view = { t, hour: 14, pos: me, tracks: intel.view(b, me, t), own: TF16(), home: { pos: pos('pearl'), name: 'Pearl Harbor' }, friends: [{ id: 'tf17', name: 'TF 17', pos: fr, carriers: 0, value: 3 }] };
    show(`TF 17 has lost its carriers 250 nm away, ${name}`, decide(actor, view, { rnd: makeRng(29), event: 'hourly' }));
  }
};

/* 11. old 'nocv' and 'bbnight': decks knocked out with enemy carriers about; enemy battleships close at night */
SC.damage = () => {
  const t = tOf('1942-05-08') + 13 * 60, me = { lat: -15.5, lon: 157 }, jp = gdest(me, 10, 260), bb = gdest(me, 330, 110);
  const own = TF16(); own.carriers = own.carriers.map(k => ({ ...k, dmg: 1 }));
  const b = book('us', t, [{ ref: 'kb', kind: 'carriers', lat: jp.lat, lon: jp.lon, err: 30, t: t - 60, course: 190, spd: 20, est: { carriers: 1, fighters: 15, bombers: 30 }, label: 'Carrier force', confidence: 0.8 }]);
  const actor = { id: 'tf17', type: 'tf', name: 'TF 17', ...who('fletcher'), leash: 'judgment', mission: { kind: 'patrol', target: { ...me }, r: 200 } };
  show('both carriers cannot operate aircraft, enemy carrier 260 nm off', decide(actor, { t, hour: 13, pos: me, tracks: intel.view(b, me, t), own, home: { pos: pos('noumea'), name: 'Noumea' }, spotted: t - 60 }, { rnd: makeRng(31) }));
  const b2 = book('us', t, [{ ref: 'bb', kind: 'surface', lat: bb.lat, lon: bb.lon, err: 20, t: t - 90, course: 150, spd: 18, est: { ships: 8, bb: 2 }, label: 'Battleship force', confidence: 0.8 }]);
  for (const name of ['halsey', 'fletcher']) {
    const a2 = { id: 'tf16', type: 'tf', name: 'TF 16', ...who(name), leash: 'free', mission: { kind: 'patrol', target: { ...me }, r: 200 } };
    show(`battleships 110 nm off at night, ${name}`, decide(a2, { t, hour: 21, pos: me, tracks: intel.view(b2, me, t), own: TF16(), home: { pos: pos('noumea'), name: 'Noumea' } }, { rnd: makeRng(37) }));
  }
};

/* intel.js: sightings merge by force, dead reckoning, error growth, misidentification, forgetting, forecasts */
SC.intel = () => {
  const rnd = makeRng(41), t = tOf('1942-06-03') + 9 * 60, b = intel.makeBook('us');
  const kb = { id: 'kido_butai', lat: 30, lon: -179, hdg: 135, speed: 24, kind: 'carriers', est: { carriers: 4, fighters: 84, bombers: 150, ships: 20 }, label: 'Carrier force' };
  const a = intel.sight(b, intel.observe(kb, { rnd, t, src: 'PBY from Midway', err: 40, misid: 0 }));
  intel.sight(b, intel.observe({ ...kb, lat: 30.2 }, { rnd, t: t + 60, src: 'PBY', err: 25, misid: 0 }));
  console.log(`\n--- intel: two reports of one force -> ${b.tracks.length} track (${a.id}), fix err ${a.fix.err} nm`);
  for (const h of [0, 2, 6]) { intel.age(b, t + 60 + h * 60); console.log(`    +${h}h  err ${Math.round(a.err)} nm, moved ${Math.round(gdist(a.fix, a.pos))} nm along course ${a.course}`); }
  let wrong = 0, kinds = {}; for (let i = 0; i < 400; i++) { const s = intel.observe(kb, { rnd, t, src: 'x', err: 30 }); if (s.misidentified) wrong++; kinds[s.kind] = (kinds[s.kind] || 0) + 1; }
  console.log(`    400 reports of the carriers: ${wrong} misidentified, reported as ${JSON.stringify(kinds)}`);
  intel.forecast(b, { key: 'mi', lat: 28.2, lon: -177.4, t: t + 1440, until: t + 2880, est: { carriers: 4 }, label: 'carriers off Midway', confidence: 0.4 });
  const v = intel.view(b, { lat: 28.2, lon: -177.4 }, t + 7 * 60);
  console.log(`    view from Midway: ${v.map(x => `${x.kind}${x.forecast ? ' (forecast)' : ''} ${Math.round(x.d)} nm conf ${x.confidence.toFixed(2)} ref ${x.ref}`).join('; ')}`);
  console.log(`    planner sightings: ${JSON.stringify(intel.sightingsFor(b, t))}`);
  intel.forget(b, t + 40 * 60); console.log(`    after 40h: ${b.tracks.length} tracks left (${b.tracks.map(x => x.forecast ? 'forecast' : x.kind).join(', ')})`);
};

/* randomized sweep: many generated situations, option frequencies by personality style */
SC.sweep = () => {
  const rnd = makeRng(2024), pick = a => a[Math.floor(rnd() * a.length)], U = (a, b) => a + (b - a) * rnd();
  const names = Object.keys(ADM).filter(n => n !== 'nimitz' && n !== 'yamamoto');
  const freq = {}, inr = {}, absurd = [], N = 3000; let n = 0;
  for (let i = 0; i < N; i++) {
    const name = pick(names), side = DATA.jp.admirals.some(a => a.name.toLowerCase().includes(name)) ? 'jp' : 'us';
    const pers = personalityOf(ADM[name].traits), style = styleOf(pers);
    const t = tOf(pick(['1942-02-15', '1942-05-08', '1942-06-04', '1942-08-24', '1942-10-26'])), hour = pick([U(5.7, 8), U(8, 13), U(13, 18.8), U(19, 29) % 24]);
    const me = { lat: U(-20, 30), lon: U(150, 190) > 180 ? U(150, 190) - 360 : U(150, 185) };
    const reps = [], kinds = ['carriers', 'carriers', 'surface', 'transports', 'none'];
    const k = pick(kinds), d = U(60, 450), them = gdest(me, U(0, 360), d);
    if (k !== 'none') reps.push({ ref: 'x', kind: k, lat: them.lat, lon: them.lon, err: U(10, 80), t: t - U(0, 240), course: U(0, 360), spd: U(0, 24),
      est: k === 'carriers' ? { carriers: 1 + Math.floor(rnd() * 4), fighters: Math.round(U(10, 80)), bombers: Math.round(U(30, 150)), ships: 10 } : k === 'surface' ? { ships: 8, bb: rnd() < 0.4 ? 2 : 0 } : { ships: 10, transports: 6 }, confidence: U(0.4, 0.95) });
    if (rnd() < 0.3) { const bp = gdest(me, U(0, 360), U(200, 600)); reps.push({ ref: 'base:b', kind: 'base', lat: bp.lat, lon: bp.lon, err: 0, t: t - 1440, est: { bombers: Math.round(U(0, 40)), fighters: Math.round(U(0, 30)) }, label: 'their base', confidence: 0.6 }); }
    const fuel = rnd() < 0.2 ? U(0.12, 0.35) : U(0.4, 1), dmgd = rnd() < 0.12;
    const own = { carriers: [{ n: 'A', type: 'CV', f: 27, d: 36, t: 14, dmg: dmgd ? 1 : 0 }, ...(rnd() < 0.5 ? [{ n: 'B', type: 'CV', f: 25, d: 36, t: 13, dmg: 0 }] : [])].map(c => side === 'jp' ? { ...c, f: 21, d: 18, t: 18 } : c),
      ships: [{ type: 'CA', count: 3 }, { type: 'DD', count: 7 }], fuel, fast: 30, cruise: 16 };
    const actor = { id: 'u', type: 'tf', name: 'TF', cmdr: name, side, personality: pers, leash: pick(['tight', 'judgment', 'free']), mission: { kind: pick(['patrol', 'patrol', 'strike', 'return']), target: { ...me }, r: 250 } };
    const homeP = gdest(me, U(0, 360), U(300, 2500)), spotted = rnd() < 0.35 ? t - U(10, 300) : null;
    const view = { t, hour, pos: me, tracks: intel.view(book(side, t, reps), me, t), own, home: { pos: homeP, name: 'home' }, spotted };
    const dcs = decide(actor, view, { rnd, event: 'hourly' }), o = dcs.option; n++;
    const f = freq[style] = freq[style] || { _n: 0 }; f._n++; f[o.kind] = (f[o.kind] || 0) + 1;
    // absurd: going home fresh and unthreatened; a strike expected to cost more than it achieves by a wide margin;
    // carrying on with no working deck while spotted by carriers in range; any launch at night
    const ctxThreat = view.tracks.some(x => x.kind === 'carriers' && x.d < 350) || view.tracks.some(x => x.kind === 'base' && (x.est.bombers || 0) >= 6 && x.d < 600);
    if (o.kind === 'withdraw_home' && fuel > 0.6 && !dmgd && !ctxThreat && actor.mission.kind !== 'return') absurd.push(['home for no reason', dcs.trace.why]);
    if (o.expected && o.do.launch && o.expected.value < 0.3 * o.expected.lost * W.value.ownPlane[side]) absurd.push(['pointless strike', dcs.trace.why]);
    if (o.do?.launch && !(hour >= 5.6 && hour < 18.9)) absurd.push(['night launch', dcs.trace.why]);
    const inReach = view.tracks.some(x => x.kind === 'carriers' && x.d < 230 && x.confidence > 0.6) && hour > 6 && hour < 14 && !dmgd;
    if (inReach) { const g = inr[style] = inr[style] || { n: 0 }; g.n++; g[o.kind] = (g[o.kind] || 0) + 1; }
  }
  console.log(`\n=== sweep: ${n} generated situations (random admiral, date, hour, target kind/distance/strength, land bombers, fuel, damage, spotted, leash, mission)`);
  const kinds = [...new Set(Object.values(freq).flatMap(f => Object.keys(f)).filter(k => k !== '_n'))].sort();
  console.log('    ' + 'style'.padEnd(16) + kinds.map(k => k.padStart(14)).join(''));
  for (const [s, f] of Object.entries(freq)) console.log('    ' + `${s} (${f._n})`.padEnd(16) + kinds.map(k => (((f[k] || 0) / f._n * 100).toFixed(1) + '%').padStart(14)).join(''));
  console.log('    enemy carriers believed within 230 nm, morning, decks working:');
  for (const [s, g] of Object.entries(inr)) console.log(`      ${s.padEnd(9)} (${g.n}) ` + Object.entries(g).filter(([k]) => k !== 'n').sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${(v / g.n * 100).toFixed(0)}%`).join(', '));
  console.log(`    absurd choices flagged: ${absurd.length}`); for (const a of absurd.slice(0, 6)) console.log(`      ${a[0]}: ${a[1]}`);
};

const t0 = Date.now();
for (const k of Object.keys(SC)) if (which === 'all' || which === k) SC[k]();
if (!JSONOUT) console.log(`\n(${Date.now() - t0} ms)`);
