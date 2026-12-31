// node tests/combat/capspread.mjs [runs] — a full Japanese deck-load strike on a four-carrier US force with 40 fighters up
// (Rabaul, January 1942): the spread of what the fighters shoot down
import * as C from '../../sim/combat.js';
const N = +process.argv[2] || 2000;
let seed = 777; const rnd = () => { seed = (seed + 0x6D2B79F5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const cv = (n, f) => ({ n, type: 'CV', f, d: 0, t: 0, f0: f, d0: 0, t0: 0, dmg: 0, hits: 0 });
for (const [label, day] of [['20 Jan', 19], ['20 Oct', 292]]) {
  const kills = [], lost = [];
  for (let i = 0; i < N; i++) {
    const a = { side: 'jp', t: day * 1440 + 600, rnd, planes: [{ type: 'D3A', n: 36, src: 'Shokaku' }, { type: 'B5N', n: 40, src: 'Zuikaku' }, { type: 'A6M', n: 22, src: 'Shokaku' }],
      target: { kind: 'fleet', carriers: ['Lexington', 'Saratoga', 'Yorktown', 'Enterprise'].map(n => cv(n, 17)), cap: 40,
        ships: [{ name: 'Chester', type: 'CA', class: 'Northampton' }, { name: 'Portland', type: 'CA', class: 'Portland' }, { name: 'Astoria', type: 'CA', class: 'New Orleans' }, { name: 'Minneapolis', type: 'CA', class: 'New Orleans' }, { name: 'Destroyers', type: 'DD', class: 'Porter', count: 10 }] } };
    const r = C.resolveAttack(a);
    const l = Object.values(r.lost).reduce((x, y) => x + y, 0); lost.push(l); kills.push(r.cap?.kills ?? r.capKills ?? NaN);
  }
  const q = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(p * (s.length - 1))]; };
  console.log(`${label}: fighters' kills median ${q(kills, 0.5)}, 90th ${q(kills, 0.9)}, max ${q(kills, 1)} | all attackers lost median ${q(lost, 0.5)}, 90th ${q(lost, 0.9)}, max ${q(lost, 1)} of 98`);
}
