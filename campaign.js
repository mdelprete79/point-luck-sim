// Point Luck: builds the 1942 campaign world from data/1942.json.
// Pure data shaping; the simulation in sim/engine.js owns behaviour.

export const T0 = Date.UTC(1942, 0, 1); // game minute 0 = Jan 1 1942 00:00 Pearl Harbor time
export function tOf(s) { const [y, m, d] = s.slice(0, 10).split('-').map(Number); const h = s.length > 10 ? +s.slice(11, 13) || 0 : 0; return (Date.UTC(y, m - 1, d) - T0) / 60000 + h * 60; }

const RANKS = { ADM: 'Adm.', VADM: 'Vice Adm.', RADM: 'Rear Adm.', CAPT: 'Capt.' };
export const shortName = n => n.replace(/\s*\(.*\)\s*/, '').trim();
export const lastName = n => n.replace(/\s+(Jr\.|Sr\.)$/, '').split(/\s+/).pop();
export const cmdrId = n => lastName(n).toLowerCase().replace(/[^a-z]/g, '');

// Japanese carriers for the close-up models
export const JPCV = {
  Akagi: { L: 13.0, island: -1, funnel: 'akagi', mark: 'hinomaru', kana: null }, Kaga: { L: 12.4, island: 1, funnel: 'kaga', mark: 'hinomaru', kana: 'カ' },
  Hiryu: { L: 11.1, island: -1, funnel: 'twin', mark: 'hollow', kana: 'ヒ' }, Soryu: { L: 11.3, island: 1, funnel: 'twin', mark: 'hinomaru', kana: null },
  Shokaku: { L: 12.6, island: 1, funnel: 'twin', mark: 'hinomaru', kana: 'シ' }, Zuikaku: { L: 12.6, island: 1, funnel: 'twin', mark: 'hinomaru', kana: 'ス' },
  Ryujo: { L: 8.6, island: -1, funnel: 'twin', mark: 'hinomaru', kana: null }, Junyo: { L: 10.4, island: 1, funnel: 'twin', mark: 'hinomaru', kana: null },
  Hiyo: { L: 10.4, island: 1, funnel: 'twin', mark: 'hinomaru', kana: null }, Zuiho: { L: 9.0, island: -1, funnel: 'twin', mark: 'hinomaru', kana: null },
  Shoho: { L: 9.0, island: -1, funnel: 'twin', mark: 'hinomaru', kana: null }, Hosho: { L: 7.5, island: 1, funnel: 'twin', mark: 'hinomaru', kana: null },
};

// Japanese movements in 1942, following history until the planner (phase 3) takes over.
// Each leg: depart on dep, arrive by arr at `to` (a base id or [lat, lon]); strike = base hit on arrival; away = out of theater.
const L = (dep, arr, to, x = {}) => ({ dep, arr, to, ...x });
const KB_LATE = [ // carriers that survive Midway follow the Solomons campaign
  L('1942-06-06', '1942-06-14', 'kure'),
  L('1942-08-16', '1942-08-22', 'truk'), L('1942-08-22', '1942-08-24', [-5.5, 163.5]), L('1942-08-26', '1942-08-29', 'truk'),
  L('1942-10-11', '1942-10-26', [-8.5, 166.5]), L('1942-10-28', '1942-11-01', 'truk'), L('1942-11-20', '1942-11-30', 'kure'),
];
export const ITIN = {
  cd1: [
    L('1942-01-05', '1942-01-14', 'truk'), L('1942-01-17', '1942-01-20T06', [-1.6, 151.6], { strike: 'rabaul' }), L('1942-01-22', '1942-01-27', 'truk'),
    L('1942-02-01', '1942-02-08', 'palau'), L('1942-02-15', '1942-02-19T06', [-9.6, 129.4], { strike: 'darwin' }), L('1942-02-19T12', '1942-02-21', 'kendari'),
    L('1942-02-25', '1942-03-01', [-12.5, 109.5]), L('1942-03-04', '1942-03-05T06', [-10.6, 109.4], { strike: 'tjilatjap' }), L('1942-03-06', '1942-03-11', 'kendari'),
    L('1942-03-26', '1942-03-31', [-6.5, 96.0], { away: true }), L('1942-04-11', '1942-04-15', 'singapore'), L('1942-04-16', '1942-04-23', 'kure'),
    L('1942-05-27', '1942-06-04T03', [30.4, -179.2], { strike: 'midway' }), ...KB_LATE,
  ],
  cd2: [
    L('1942-01-12', '1942-01-17', 'palau'), L('1942-01-21', '1942-01-24T06', [-2.6, 128.6], { strike: 'ambon' }), L('1942-01-25', '1942-01-28', 'palau'),
    L('1942-02-15', '1942-02-19T06', [-9.4, 129.6], { strike: 'darwin' }), L('1942-02-19T12', '1942-02-21', 'kendari'),
    L('1942-02-25', '1942-03-01', [-12.8, 110.2]), L('1942-03-04', '1942-03-05T06', [-10.8, 110.0], { strike: 'tjilatjap' }), L('1942-03-06', '1942-03-11', 'kendari'),
    L('1942-03-26', '1942-03-31', [-6.8, 96.2], { away: true }), L('1942-04-11', '1942-04-15', 'singapore'), L('1942-04-16', '1942-04-23', 'kure'),
    L('1942-05-27', '1942-06-04T03', [30.6, -179.5], { strike: 'midway' }), ...KB_LATE,
  ],
  cd5: [
    L('1942-01-05', '1942-01-14', 'truk'), L('1942-01-17', '1942-01-21T06', [-3.2, 149.8], { strike: 'lae' }), L('1942-01-22', '1942-01-27', 'truk'),
    L('1942-02-01', '1942-02-08', 'yokosuka'), L('1942-03-07', '1942-03-20', 'kendari'),
    L('1942-03-26', '1942-03-31', [-6.2, 95.8], { away: true }), L('1942-04-11', '1942-04-18', 'mako'), L('1942-04-20', '1942-04-25', 'truk'),
    L('1942-05-01', '1942-05-07', [-13.0, 157.5]), L('1942-05-09', '1942-05-17', 'kure'),
    L('1942-08-16', '1942-08-21', 'truk'), L('1942-08-21', '1942-08-24', [-5.5, 163.5]), L('1942-08-26', '1942-08-29', 'truk'),
    L('1942-10-11', '1942-10-26', [-8.5, 166.5]), L('1942-10-28', '1942-11-01', 'truk'), L('1942-11-02', '1942-11-08', 'kure'),
  ],
  cd4: [
    L('1942-01-01', '1942-01-05', 'davao'), L('1942-02-10', '1942-02-14T06', [-1.8, 106.6], { strike: 'palembang' }), L('1942-02-16', '1942-02-20', 'singapore'),
    L('1942-03-30', '1942-04-04', [8.0, 95.6], { away: true }), L('1942-04-12', '1942-04-15', 'singapore'), L('1942-04-16', '1942-04-23', 'kure'),
    L('1942-05-26', '1942-06-03T05', [51.5, -168.0], { strike: 'dutch_harbor' }), L('1942-06-05', '1942-06-10', [51.0, 178.0]), L('1942-06-15', '1942-06-24', 'ominato'),
    L('1942-08-16', '1942-08-22', 'truk'), L('1942-08-22', '1942-08-24T10', [-6.8, 161.2], { strike: 'guadalcanal' }), L('1942-08-26', '1942-08-29', 'truk'),
  ],
  main_body: [
    L('1942-05-29', '1942-06-05', [32.0, 171.0]), L('1942-06-06', '1942-06-14', 'kure'),
    L('1942-08-17', '1942-08-28', 'truk'),
  ],
  southern_main: [
    L('1942-02-18', '1942-02-24', 'kendari'), L('1942-02-25', '1942-03-03', [-13.5, 108.0]), L('1942-03-06', '1942-03-11', 'kendari'),
    L('1942-04-10', '1942-04-20', 'kure'), L('1942-05-29', '1942-06-05', [27.5, 172.0]), L('1942-06-06', '1942-06-14', 'kure'),
    L('1942-08-11', '1942-08-17', 'truk'), L('1942-08-21', '1942-08-24', [-4.8, 162.5]), L('1942-08-26', '1942-08-29', 'truk'),
    L('1942-10-11', '1942-10-26', [-7.6, 165.0]), L('1942-10-28', '1942-11-01', 'truk'),
  ],
  third_fleet: [
    L('1942-01-08', '1942-01-11', 'manado'), L('1942-01-20', '1942-01-24', 'kendari'), L('1942-02-06', '1942-02-09', 'makassar'),
    L('1942-02-24', '1942-02-27T16', [-5.6, 112.5]), L('1942-03-01', '1942-03-03', 'makassar'), L('1942-03-20', '1942-04-01', 'kure'),
  ],
  fourth_fleet: [
    L('1942-01-17', '1942-01-23', 'rabaul'), L('1942-03-05', '1942-03-08', [-7.0, 147.6]), L('1942-03-10', '1942-03-12', 'rabaul'),
    L('1942-05-03', '1942-05-07', [-10.4, 152.6]), L('1942-05-08', '1942-05-11', 'rabaul'),
  ],
  fifth_fleet: [L('1942-05-28', '1942-06-06', 'kiska'), L('1942-06-12', '1942-06-20', 'paramushiro')],
  shoho: [
    L('1942-04-10', '1942-04-18', 'truk'), L('1942-04-30', '1942-05-04', [-5.2, 153.8]), L('1942-05-05', '1942-05-07', [-10.6, 152.8]),
    L('1942-05-09', '1942-05-12', 'rabaul'), L('1942-05-14', '1942-05-17', 'truk'),
  ],
};
// new Japanese carriers join these groups when they reach them
export const JP_JOIN = { Junyo: 'cd4', Hiyo: 'cd4', Shoho: 'shoho' };

const TYPE_ORDER = ['CV', 'CVL', 'CVE', 'BB', 'CA', 'CL', 'DD', 'AO', 'AV', 'CM'];
export function describeShips(ships) {
  const n = t => ships.filter(s => s.type === t).reduce((a, s) => a + (s.count || 1), 0);
  const cv = n('CV') + n('CVL'), bb = n('BB'), cr = n('CA') + n('CL'), dd = n('DD');
  const parts = [];
  if (cv) parts.push(`${cv} carrier${cv > 1 ? 's' : ''}`); if (bb) parts.push(`${bb} battleship${bb > 1 ? 's' : ''}`);
  if (cr) parts.push(`${cr} cruiser${cr > 1 ? 's' : ''}`); if (dd) parts.push(`${dd} destroyer${dd > 1 ? 's' : ''}`);
  return { text: parts.length > 1 ? parts.slice(0, -1).join(', ') + ' and ' + parts.at(-1) : parts[0] || 'ships', total: ships.reduce((a, s) => a + (s.count || 1), 0), cv, bb, cr, dd };
}
export function shipList(ships) { // "Enterprise, 3 cruisers, 7 destroyers"
  ships = ships.filter(s => !s.sunk); // the lost are not listed
  const cvs = ships.filter(s => /^CV/.test(s.type)).map(s => s.name);
  const rest = describeShips(ships.filter(s => !/^CV/.test(s.type) && s.type !== 'AO'));
  const ao = ships.filter(s => s.type === 'AO').length;
  return [...cvs, rest.cv || rest.bb || rest.cr || rest.dd ? rest.text : null, ao ? `${ao} oiler${ao > 1 ? 's' : ''}` : null].filter(Boolean).join(', ');
}
function airOf(group, ship) {
  const ag = (group.airGroups || []).find(a => a.carrier === ship.name);
  if (ag) return { F: ag.F || 0, D: ag.D || 0, T: ag.T || 0 };
  if (ship.type === 'CVE') return null;
  return ship.type === 'CVL' ? { F: 12, D: 0, T: 12 } : { F: 18, D: 18, T: 18 };
}
export function carrierOf(ship, air) { const a = air || { F: 0, D: 0, T: 0 }; return { n: ship.name, ac: a.F + a.D + a.T, f: a.F, d0: a.D, t0: a.T, f0: a.F, dmg: 0, type: ship.type, cls: ship.class }; }

export function buildWorld(D) {
  const bases = D.bases.map(b => ({ ...b, short: shortName(b.name), owner0: b.owner, dmg: 0, air: { patrol: 0, fighter: 0, bomber: 0, dive: 0 }, pool: [], pend: 0 }));
  const BASE = Object.fromEntries(bases.map(b => [b.id, b]));
  // home defence and the training groups at the three home yards: INFERRED, a squadron of fighters and one of bombers for each point of their fields
  for (const b of bases) if (b.owner === 'jp' && b.repair >= 3 && b.port >= 5) b.air = { ...b.air, fighter: 9 * b.airfield, bomber: 9 * b.airfield, patrol: 3 * b.port };
  for (const la of [...D.us.landAir, ...D.jp.landAir]) { const b = BASE[la.base]; if (b && b.air[la.type] != null) b.air[la.type] += la.count || 0; }
  // which bombers a Japanese field flies, by its units: [[from the day, type]]; where nothing says Nell they are Bettys (`bigsOf` in sim/engine.js)
  for (const [id, r, day] of [...D.jp.landAir.map(r => [r.base, r, 0]), ...D.reinforcements.filter(r => r.side === 'jp' && r.kind === 'landAir').map(r => [r.arrives, r, (Date.parse(r.date) - Date.UTC(1942, 0, 1)) / 864e5])]) if (BASE[id] && r.type === 'bomber') (BASE[id].bigs ??= []).push([day, /^G3M/.test(r.aircraft || '') ? 'G3M' : 'G4M']);
  const PLACES = {};
  for (const b of bases) {
    const paren = (b.name.match(/\(([^)]+)\)/) || [])[1];
    const alias = [b.id, b.id.replace(/_/g, ' '), ...(paren ? paren.toLowerCase().split(/[\/,]\s*/) : [])].filter(a => a && a !== b.short.toLowerCase());
    PLACES[b.short] = { lat: b.lat, lon: b.lon, side: b.owner === 'jp' ? 'jp' : 'us', major: (b.airfield >= 4 || b.port >= 4) ? 1 : 0, alias, base: b.id };
  }
  PLACES['Pearl Harbor'].alias.push('pearl', 'hawaii', 'oahu'); PLACES['Espiritu Santo']?.alias.push('santo');
  if (PLACES['Dutch Harbor']) PLACES['Dutch Harbor'].alias.push('dutch', 'aleutians');
  const NAMED = { Tokyo: { lat: 35.68, lon: 139.77, side: 'jp', major: 1, alias: [] },
    // sea areas an admiral names in an order ("patrol the Coral Sea"): a centre point to take station on; never used to describe a position
    'Coral Sea': { lat: -15, lon: 155, sea: 1, alias: ['coral sea', 'the coral sea'] },
    'Solomon Sea': { lat: -8, lon: 153, sea: 1, alias: ['solomon sea', 'solomons sea'] },
    'Bismarck Sea': { lat: -3.5, lon: 148, sea: 1, alias: ['bismarck sea'] },
    'Philippine Sea': { lat: 18, lon: 132, sea: 1, alias: ['philippine sea'] },
    'the Marshalls': { lat: 9, lon: 168, sea: 1, alias: ['marshalls', 'marshall islands', 'the marshall islands'] },
    'the Gilberts': { lat: 1, lon: 174, sea: 1, alias: ['gilberts', 'gilbert islands', 'the gilbert islands'] },
    'the South Pacific': { lat: -16, lon: 180, sea: 1, alias: ['line to australia', 'the line to australia', 'south pacific', 'samoa-fiji line'] },
    'the Central Pacific': { lat: 15, lon: -175, sea: 1, alias: ['central pacific', 'the central pacific'] },
  };

  const adm = Object.fromEntries(D.us.admirals.map(a => [cmdrId(a.name), a]));
  const CMDRS = {};
  const mkCmdr = (id, unit) => {
    const a = adm[id] || { name: id, rank: 'RADM', traits: [] };
    CMDRS[id] = { name: lastName(a.name), full: `${RANKS[a.rank] || 'Rear Adm.'} ${a.name}`, init: unit.short.replace(' ', ''), unit: unit.id, trait: (a.traits || [])[0] || 'steady', traits: a.traits || [], us: 1, kind: 'fleet', role: `commanding ${unit.name}`, persona: a.notes || '' };
  };
  const US = [];
  const usGroups = [...D.us.taskForces, ...D.us.surfaceGroups.filter(g => g.id === 'tf1')];
  for (const g of usGroups) {
    const num = (g.name.match(/Task Force (\d+)/) || [])[1];
    const ships = g.ships.map(s => ({ ...s }));
    const u = {
      id: g.id, name: `Task Force ${num}`, short: `TF ${num}`, cmdr: cmdrId(g.commander), base: g.base, lat: g.lat, lon: g.lon, status: g.status,
      shipsArr: ships, ships: shipList(ships), carriers: ships.filter(s => /^CV/.test(s.type)).map(s => carrierOf(s, airOf(g, s))),
      cruise: ships.some(s => s.type === 'BB') ? 14 : 16, fast: ships.some(s => s.type === 'BB') ? 20 : 27, fuel: 1, capShare: 0.5,
      order: { posture: 'return', obj: { lat: g.lat, lon: g.lon }, objName: shortName(BASE[g.base].name), r: 150, base: g.base },
    };
    const away = Math.hypot(g.lat - BASE[g.base].lat, (g.lon - BASE[g.base].lon) * Math.cos(g.lat * Math.PI / 180)) * 60;
    if (away > 20) u.order = g.id === 'tf11' ? { ...u.order, obj: { lat: BASE[g.base].lat, lon: BASE[g.base].lon } } : { posture: 'patrol', obj: { lat: g.lat, lon: g.lon }, objName: 'southwest of Oahu', r: 150 };
    US.push(u); if (!CMDRS[u.cmdr]) mkCmdr(u.cmdr, u);
  }
  CMDRS.staff = { name: 'Staff', full: 'Pacific Fleet staff, Pearl Harbor', init: 'Staff', us: 1, kind: 'staff', role: 'the CINCPAC staff at Pearl Harbor', persona: 'Brisk, factual staff officers. They report patrol-plane sightings from every base, base news, arrivals, and the Monday brief.' };
  CMDRS.hypo = { name: 'HYPO', full: 'Station HYPO, codebreakers at Pearl Harbor', init: 'HYPO', kind: 'intel', role: 'the radio intelligence unit at Pearl Harbor', persona: 'Careful codebreakers. They give estimates from broken Japanese traffic and always say how sure they are.' };

  // Japanese groups. Kido Butai is split by carrier division because the divisions moved separately.
  const kb = D.jp.taskForces.find(g => g.id === 'kido_butai');
  const byName = n => kb.ships.find(s => s.name === n);
  const jpDefs = [
    { id: 'cd1', name: 'Kido Butai (CarDiv 1)', from: kb, ships: ['Akagi', 'Kaga', 'Hiei', 'Kirishima', 'Abukuma'].map(byName).concat([{ name: 'Destroyers', type: 'DD', class: 'Kagero', count: 5 }]) },
    { id: 'cd2', name: 'CarDiv 2', from: kb, ships: ['Soryu', 'Hiryu', 'Tone', 'Chikuma'].map(byName).concat([{ name: 'Destroyers', type: 'DD', class: 'Kagero', count: 4 }]) },
    { id: 'cd5', name: 'CarDiv 5', from: kb, ships: ['Shokaku', 'Zuikaku'].map(byName).concat([{ name: 'Destroyers', type: 'DD', class: 'Kagero', count: 6 }]) },
  ];
  const tfj = id => D.jp.taskForces.find(g => g.id === id) || D.jp.surfaceGroups.find(g => g.id === id);
  const ry = tfj('ryujo_group'); if (ry) jpDefs.push({ id: 'cd4', name: 'CarDiv 4 (Ryujo)', from: ry, ships: ry.ships });
  const mbc = tfj('main_body_cvl'), mb = tfj('main_body');
  // the flagship sails apart from the old battleships, which stayed in home waters all year: Yamato and Mutsu, with a destroyer division
  const FLAG = ['Yamato', 'Mutsu'], dd = mb?.ships.find(s => s.type === 'DD' && (s.count || 1) > 3);
  if (mb) jpDefs.push({ id: 'flag', name: 'Combined Fleet flagship', from: { ...mb, commander: 'Yamamoto' }, ships: [...mb.ships.filter(s => FLAG.includes(s.name)), ...(dd ? [{ name: 'Destroyers', type: 'DD', class: dd.class, count: 3 }] : [])] });
  const old = mb?.ships.filter(s => !FLAG.includes(s.name)).map(s => s === dd ? { ...s, count: s.count - 3 } : s);
  if (mb) jpDefs.push({ id: 'main_body', name: 'Main Body', from: mb, ships: [...old, ...(mbc ? mbc.ships.filter(s => s.name === 'Hosho') : [])], air: mbc });
  const sm = tfj('southern_main'); if (sm) jpDefs.push({ id: 'southern_main', name: 'Second Fleet', from: sm, ships: [...sm.ships, ...(mbc ? mbc.ships.filter(s => s.name === 'Zuiho') : [])], air: mbc });
  for (const id of ['third_fleet', 'fourth_fleet', 'fifth_fleet']) { const g = tfj(id); if (g) jpDefs.push({ id, name: g.name.replace(/\s*\(.*\)/, ''), from: g, ships: g.ships }); }
  const JP = jpDefs.map(def => {
    const ships = def.ships.filter(Boolean); const ds = describeShips(ships);
    const cvs = ships.filter(s => s.type === 'CV' || s.type === 'CVL');
    const g = {
      id: def.id, name: def.name, commander: def.from.commander, base: def.from.base, lat: BASE[def.from.base].lat, lon: BASE[def.from.base].lon,
      shipsArr: ships, label: ds.cv ? 'Carrier force' : ds.bb ? 'Battleship force' : ds.cr ? 'Cruiser force' : 'Enemy ships', desc: ds.text, ships: ds.total,
      vis: ds.cv ? 0.7 : ds.total > 12 ? 0.95 : 0.8, carriers: cvs.length ? cvs.map(s => carrierOf(s, airOf(def.air && def.air.ships.includes(s) ? def.air : def.from, s))) : undefined, capShare: 0.6,
      itin: ITIN[def.id] || [], leg: 0,
    };
    if (def.id === 'cd4') { g.base = 'mako'; g.lat = BASE.mako.lat; g.lon = BASE.mako.lon; }
    return g;
  });
  const timeline = [];
  for (const b of bases) for (const c of b.changes || []) timeline.push({ t: tOf(c.date), kind: 'base', base: b.id, c });
  for (const r of D.reinforcements) timeline.push({ t: tOf(r.date), kind: 'reinf', r });
  timeline.sort((a, b) => a.t - b.t);
  return { bases, BASE, PLACES, NAMED, CMDRS, US, JP, timeline, admirals: D.us.admirals, jpAdmirals: D.jp.admirals, jpOps: D.jp_operations };
}
