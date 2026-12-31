// node tests/combat/calibrate.mjs [runs] — fights each engagement many times and compares with 1942
import * as C from '../../sim/combat.js';

const N = +process.argv[2] || 1000;
let seed = 12345;
const rnd = () => { seed = (seed + 0x6D2B79F5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const at = (m, d, h = 10) => (new Date(Date.UTC(1942, m - 1, d)) - Date.UTC(1942, 0, 1)) / 60000 + h * 60;
const cv = (n, f, d = 0, t = 0, type = 'CV', busy = false) => ({ n, type, f, d, t, f0: f, d0: d, t0: t, dmg: 0, hits: 0, arming: busy });
const ships = (...xs) => xs.map(([name, type, count]) => count ? { name, type, class: name, count } : { name, type, class: name });
const P = (type, n, src, extra) => ({ type, n, src, ...extra });

// each scenario returns { a } (one attack) or { seq: [a, ...] } against the same target, plus the history line
const S = {
  'Coral Sea 7 May, US on Shoho': { hist: 'Shoho sunk (11-13 bombs, 5-7 torpedoes); 3 US planes lost',
    a: () => ({ side: 'us', t: at(5, 7, 11), planes: [P('SBD', 53, 'Lexington'), P('TBD', 22, 'Yorktown'), P('F4F', 18, 'Lexington')],
      target: { kind: 'fleet', carriers: [cv('Shoho', 8, 0, 6, 'CVL')], ships: ships(['Aoba', 'CA'], ['Kako', 'CA'], ['Kinugasa', 'CA'], ['Furutaka', 'CA'], ['Sazanami', 'DD']) } }) },
  'Coral Sea 8 May, US on Shokaku and Zuikaku': { hist: 'Shokaku 3 bombs, out of action, not sunk; about 10-13 US planes lost',
    a: () => ({ side: 'us', t: at(5, 8, 11), planes: [P('SBD', 24, 'Yorktown'), P('TBD', 9, 'Yorktown'), P('F4F', 6, 'Yorktown'), P('SBD', 4, 'Lexington'), P('TBD', 11, 'Lexington'), P('F4F', 6, 'Lexington')],
      target: { kind: 'fleet', carriers: [cv('Shokaku', 17), cv('Zuikaku', 16)], ships: ships(['Myoko', 'CA'], ['Haguro', 'CA'], ['Destroyers', 'DD', 6]) } }) },
  'Coral Sea 8 May, Japanese on Lexington and Yorktown': { hist: 'Lexington 2 torpedoes + 2 bombs (lost later to fire), Yorktown 1 bomb; about 20-25 Japanese lost',
    a: () => ({ side: 'jp', t: at(5, 8, 11), planes: [P('D3A', 33, 'Shokaku'), P('B5N', 18, 'Zuikaku'), P('A6M', 18, 'Shokaku')],
      target: { kind: 'fleet', carriers: [cv('Lexington', 15, 0, 0), cv('Yorktown', 13, 0, 0)], cap: 24, ships: ships(['Minneapolis', 'CA'], ['New Orleans', 'CA'], ['Astoria', 'CA'], ['Chester', 'CA'], ['Portland', 'CA'], ['Destroyers', 'DD', 7]) } }), later: 'us' },
  'Midway 4 Jun, land-based attacks (TBF+B-26, Marine SBD+SB2U, B-17)': { hist: '0 hits; TBF 5/6, B-26 2/4, SBD 8/16, SB2U 3/11, B-17 0/15 lost',
    seq: () => [
      { side: 'us', land: true, t: at(6, 4, 7.2), planes: [P('TBF', 6, 'midway'), P('B26', 4, 'midway2', { role: 'torpedo' })] },
      { side: 'us', land: true, t: at(6, 4, 7.9), planes: [P('SBD', 16, 'midway')] },
      { side: 'us', land: true, t: at(6, 4, 8.1), planes: [P('B17', 15, 'midway')] },
      { side: 'us', land: true, t: at(6, 4, 8.4), planes: [P('SB2U', 11, 'midway')] }],
    target: () => ({ kind: 'fleet', carriers: ['Akagi', 'Kaga', 'Hiryu', 'Soryu'].map(n => cv(n, 21, 18, 18)), ships: ships(['Haruna', 'BB'], ['Kirishima', 'BB'], ['Tone', 'CA'], ['Chikuma', 'CA'], ['Nagara', 'CL'], ['Destroyers', 'DD', 11]) }) },
  'Midway 4 Jun, US carrier strike on Kido Butai (decks busy)': { hist: 'Akagi, Kaga, Soryu sunk (about 9 bomb hits, 0 torpedoes); TBD 35/41 lost, SBD about 8 shot down (more ditched)',
    a: () => ({ side: 'us', t: at(6, 4, 10.3), planes: [P('TBD', 15, 'Hornet'), P('TBD', 14, 'Enterprise'), P('SBD', 33, 'Enterprise'), P('TBD', 12, 'Yorktown'), P('SBD', 17, 'Yorktown'), P('F4F', 6, 'Yorktown')],
      target: { kind: 'fleet', carriers: ['Akagi', 'Kaga', 'Soryu', 'Hiryu'].map(n => cv(n, 21, 18, 18, 'CV', true)), ships: ships(['Haruna', 'BB'], ['Kirishima', 'BB'], ['Tone', 'CA'], ['Chikuma', 'CA'], ['Nagara', 'CL'], ['Destroyers', 'DD', 11]) } }) },
  'Midway 4 Jun, Hiryu strikes on Yorktown': { hist: '1st: 3 bombs, 13 D3A + 3 A6M lost, deck patched; 2nd: 2 torpedoes, 5 B5N lost; Yorktown lost',
    seq: () => [{ side: 'jp', t: at(6, 4, 12), planes: [P('D3A', 18, 'Hiryu'), P('A6M', 6, 'Hiryu')] }, { side: 'jp', t: at(6, 4, 14.7), planes: [P('B5N', 10, 'Hiryu'), P('A6M', 6, 'Hiryu')] }],
    target: () => ({ kind: 'fleet', carriers: [cv('Yorktown', 20, 0, 0)], cap: 16, ships: ships(['Astoria', 'CA'], ['Portland', 'CA'], ['Destroyers', 'DD', 5]) }), later: 'us' },
  'Midway 4 Jun, US dive bombers on Hiryu': { hist: 'Hiryu 4 bombs, sunk; 3 SBD lost',
    a: () => ({ side: 'us', t: at(6, 4, 17), planes: [P('SBD', 14, 'Enterprise'), P('SBD', 10, 'Yorktown')],
      target: { kind: 'fleet', carriers: [cv('Hiryu', 13, 0, 0, 'CV', true)], ships: ships(['Haruna', 'BB'], ['Tone', 'CA'], ['Destroyers', 'DD', 6]) } }) },
  'Eastern Solomons 24 Aug, US on Ryujo': { hist: 'Ryujo sunk (3-4 bombs, 1 torpedo); no US planes lost over the target',
    a: () => ({ side: 'us', t: at(8, 24, 15.8), planes: [P('SBD', 30, 'Saratoga'), P('TBF', 8, 'Saratoga')],
      target: { kind: 'fleet', carriers: [cv('Ryujo', 9, 0, 0, 'CVL')], ships: ships(['Tone', 'CA'], ['Destroyers', 'DD', 2]) } }) },
  'Eastern Solomons 24 Aug, Japanese on Enterprise and Saratoga': { hist: 'Enterprise 3 bombs, damaged (about 2 months); about 18 D3A + 6 A6M lost',
    a: () => ({ side: 'jp', t: at(8, 24, 16.5), planes: [P('D3A', 27, 'Shokaku'), P('A6M', 10, 'Shokaku')],
      target: { kind: 'fleet', carriers: [cv('Enterprise', 36), cv('Saratoga', 34)], ships: ships(['North Carolina', 'BB'], ['Portland', 'CA'], ['Atlanta', 'CL'], ['Destroyers', 'DD', 12]) } }), later: 'us' },
  'Santa Cruz 26 Oct, US on Shokaku group': { hist: 'Shokaku 3-6 bombs (out 9 months), Chikuma hit; about 15-20 US planes lost',
    a: () => ({ side: 'us', t: at(10, 26, 9.3), planes: [P('SBD', 15, 'Hornet'), P('TBF', 6, 'Hornet'), P('F4F', 8, 'Hornet'), P('SBD', 3, 'Enterprise'), P('TBF', 8, 'Enterprise'), P('F4F', 8, 'Enterprise'), P('SBD', 9, 'Hornet2'), P('TBF', 9, 'Hornet2', { role: 'level' }), P('F4F', 7, 'Hornet2')],
      target: { kind: 'fleet', carriers: [cv('Shokaku', 20), cv('Zuikaku', 20)], ships: ships(['Kumano', 'CA'], ['Chikuma', 'CA'], ['Destroyers', 'DD', 8]) } }) },
  'Santa Cruz 26 Oct, Japanese on Hornet (1st wave)': { hist: 'Hornet 3 bombs + 2 torpedoes (+2 crashes), crippled and later sunk; about 25 of 41 attackers lost',
    a: () => ({ side: 'jp', t: at(10, 26, 9.2), planes: [P('D3A', 21, 'Shokaku'), P('B5N', 20, 'Zuikaku'), P('A6M', 21, 'Zuiho')],
      target: { kind: 'fleet', carriers: [cv('Hornet', 32)], cap: 28, ships: ships(['Northampton', 'CA'], ['Pensacola', 'CA'], ['San Diego', 'CL'], ['Juneau', 'CL'], ['Destroyers', 'DD', 6]) } }), later: 'us' },
  'Santa Cruz 26 Oct, Japanese 2nd wave + Junyo on Enterprise': { hist: 'Enterprise 2 bombs (kept flying), South Dakota and San Juan 1 bomb each; about 30 of 52 attackers lost',
    seq: () => [{ side: 'jp', t: at(10, 26, 10.1), planes: [P('D3A', 19, 'Shokaku'), P('B5N', 16, 'Zuikaku'), P('A6M', 5, 'Zuikaku')] }, { side: 'jp', t: at(10, 26, 11.3), planes: [P('D3A', 17, 'Junyo'), P('A6M', 12, 'Junyo')] }],
    target: () => ({ kind: 'fleet', carriers: [cv('Enterprise', 38)], ships: ships(['South Dakota', 'BB'], ['Portland', 'CA'], ['San Juan', 'CL'], ['Destroyers', 'DD', 8]) }), later: 'us' },
  '20 Feb, 17 G4M on Lexington (unescorted)': { hist: '0 hits; 15 of 17 lost',
    a: () => ({ side: 'jp', land: true, t: at(2, 20, 16), planes: [P('G4M', 17, 'rabaul')],
      target: { kind: 'fleet', carriers: [cv('Lexington', 18)], cap: 16, ships: ships(['Minneapolis', 'CA'], ['Indianapolis', 'CA'], ['Pensacola', 'CA'], ['San Francisco', 'CA'], ['Destroyers', 'DD', 10]) } }) },
  '7 Aug, 27 G4M + 17 A6M on Guadalcanal transports': { hist: '0 hits; 5 G4M and 2 A6M lost, about 9 F4F lost',
    a: () => ({ side: 'jp', land: true, t: at(8, 7, 13.3), planes: [P('G4M', 27, 'rabaul'), P('A6M', 17, 'rabaul')],
      target: { kind: 'fleet', cap: 18, moving: false, ships: ships(['Transports', 'AP', 15], ['Cruisers', 'CA', 5], ['Destroyers', 'DD', 9]) } }) },
  '8 Aug, 23 G4M torpedo attack on transports': { hist: '1 transport lost, 1 destroyer torpedoed; 17-18 G4M lost',
    a: () => ({ side: 'jp', land: true, t: at(8, 8, 12), planes: [P('G4M', 23, 'rabaul', { role: 'torpedo' }), P('A6M', 6, 'rabaul')],
      target: { kind: 'fleet', cap: 10, ships: ships(['Transports', 'AP', 15], ['Cruisers', 'CA', 5], ['Destroyers', 'DD', 9]) } }) },
  '3 Jun, 9 B-17 on the Midway transport group': { hist: '0 hits, 0 lost',
    a: () => ({ side: 'us', land: true, t: at(6, 3, 16.4), planes: [P('B17', 9, 'midway')],
      target: { kind: 'fleet', ships: ships(['Transports', 'AP', 12], ['Jintsu', 'CL'], ['Destroyers', 'DD', 10]) } }) },
  '1 Feb, Enterprise on Kwajalein/Roi (surprised)': { hist: '1 transport sunk, several ships damaged (Katori); about 10-15 planes destroyed; about 5 US lost',
    a: () => ({ side: 'us', t: at(2, 1, 7), planes: [P('SBD', 36, 'Enterprise'), P('TBD', 9, 'Enterprise')],
      target: { kind: 'base', warned: false, base: { id: 'kwajalein', airfield: 3, dmg: 0, air: { fighter: 9, bomber: 18, dive: 0, patrol: 9 } },
        anchored: [{ ships: ships(['Katori', 'CL'], ['Transports', 'AP', 6], ['Submarines', 'SS', 3], ['Destroyers', 'DD', 2]) }] } }) },
  '1 Feb, Enterprise on Taroa (warned, fighters up)': { hist: 'some planes destroyed; about 4 SBD lost',
    a: () => ({ side: 'us', t: at(2, 1, 8), planes: [P('SBD', 18, 'Enterprise')],
      target: { kind: 'base', warned: true, base: { id: 'maloelap', airfield: 3, dmg: 0, air: { fighter: 15, bomber: 9, dive: 0, patrol: 0 } } } }) },
  '1 Feb, G3M counterattack on Enterprise': { hist: '0 hits (near miss), 2 of 5 lost',
    a: () => ({ side: 'jp', land: true, t: at(2, 1, 13.6), planes: [P('G3M', 5, 'maloelap')],
      target: { kind: 'fleet', carriers: [cv('Enterprise', 16)], ships: ships(['Destroyers', 'DD', 4]) } }) },
  '24 Feb, Enterprise on Wake': { hist: '3 flying boats destroyed; 1 SBD lost',
    a: () => ({ side: 'us', t: at(2, 24, 7), planes: [P('SBD', 36, 'Enterprise'), P('TBD', 9, 'Enterprise'), P('F4F', 6, 'Enterprise')],
      target: { kind: 'base', warned: false, base: { id: 'wake', airfield: 2, dmg: 0, air: { fighter: 0, bomber: 0, dive: 0, patrol: 3 } } } }) },
  '4 Jun, Japanese on Midway island (warned)': { hist: 'about 11 Japanese lost; 17 of 26 US fighters lost; heavy facility damage, runway usable',
    a: () => ({ side: 'jp', t: at(6, 4, 6.5), planes: [P('D3A', 36, 'Hiryu'), P('B5N', 36, 'Akagi'), P('A6M', 36, 'Kaga')],
      target: { kind: 'base', warned: true, capType: 'F2A', cap: 26, base: { id: 'midway', airfield: 3, dmg: 0, air: { fighter: 26, bomber: 0, dive: 0, patrol: 10 } } } }) },
};

const target0 = sc => sc.seq ? sc.target() : sc.a().target;
const fmt = x => (Math.round(x * 10) / 10).toString();
for (const [name, sc] of Object.entries(S)) {
  const agg = { bombs: 0, torps: 0, cvSunk: 0, cvOut: 0, shipsSunk: 0, shipsHit: 0, lost: { F: 0, D: 0, T: 0, B: 0 }, sent: { F: 0, D: 0, T: 0, B: 0 }, pre: 0, capLost: 0, coord: 0, n: 0, laterSunk: 0, ground: 0, facility: 0, dist: [0, 0, 0, 0, 0], byC: { true: [0, 0], false: [0, 0] } };
  for (let i = 0; i < N; i++) {
    let atks, target;
    if (sc.seq) { target = sc.target(); atks = sc.seq().map(a => ({ ...a, target, rnd })); } else { const a = sc.a(); target = a.target; atks = [{ ...a, rnd }]; }
    let lowT = null;
    for (const a of atks) {
      a.target.capLowT = lowT;
      const r = C.attack(a); lowT = r.capLowT; agg.n++;
      agg.coord += r.coordinated; agg.pre += r.lostPre; agg.capLost += r.cap.lost;
      const sentAll = Object.values(r.sent).reduce((x, y) => x + y, 0), lostAll = Object.values(r.lost).reduce((x, y) => x + y, 0); agg.byC[r.coordinated][0] += sentAll; agg.byC[r.coordinated][1] += lostAll;
      for (const k in r.lost) { agg.lost[k] += r.lost[k]; agg.sent[k] += r.sent[k]; }
      for (const h of r.hits) { agg.bombs += h.bombs; agg.torps += h.torps; if (!h.carrier) { agg.shipsHit++; if (h.severity === 'sunk') agg.shipsSunk++; } }
      if (r.base) { agg.ground += r.base.destroyedTotal; agg.facility += r.base.after; }
      if (sc.later) for (const k of target.carriers || []) if (k.dmg === 1 && !k.settled && C.afterAction(k, sc.later, rnd) === 'sank') agg.laterSunk++;
      if (i === 0 && a === atks[atks.length - 1]) sc.example = C.summary(r, a.side === 'us' ? 'attacker' : 'defender');
    }
    let sk = 0; for (const k of target.carriers || []) { if (k.dmg >= 2) { agg.cvSunk++; sk++; } else if (k.dmg === 1) agg.cvOut++; } agg.dist[Math.min(4, sk)]++;
  }
  const per = x => fmt(x / N), lostTxt = Object.keys(agg.lost).filter(k => agg.sent[k]).map(k => `${k} ${per(agg.lost[k])}/${per(agg.sent[k])}`).join(', ');
  console.log(`\n${name}\n  history: ${sc.hist}\n  model:   hits ${per(agg.bombs)} bombs ${per(agg.torps)} torps | carriers sunk ${per(agg.cvSunk)} (later fire/sinking ${per(agg.laterSunk)}) out ${per(agg.cvOut)} | other ships hit ${per(agg.shipsHit)} sunk ${per(agg.shipsSunk)}` +
    `\n           lost ${lostTxt} (before drop ${per(agg.pre)}) | CAP lost ${per(agg.capLost)} | coordinated ${Math.round(100 * agg.coord / agg.n)}%` + (agg.ground || agg.facility ? ` | ground kills ${per(agg.ground)}, facility level ${per(agg.facility)}` : '') +
    ((target0(sc).carriers || []).length > 1 ? `\n           carriers sunk 0/1/2/3/4: ${agg.dist.map(x => Math.round(100 * x / N) + '%').join(' ')}` : '') +
    (agg.coord < agg.n ? `\n           attacker loss rate coordinated ${Math.round(100 * agg.byC.true[1] / Math.max(1, agg.byC.true[0]))}%, uncoordinated ${Math.round(100 * agg.byC.false[1] / Math.max(1, agg.byC.false[0]))}%` : '') +
    `\n  e.g.     ${sc.example}`);
}
