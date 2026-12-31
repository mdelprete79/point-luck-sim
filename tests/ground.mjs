// how often a landing succeeds, and how long it takes, by garrison and force: node tests/ground.mjs
import * as G from '../sim/ground.js';
let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
let longest = 0; const run = (att, def, o = {}, n = 3000) => { let won = 0, steps = 0; for (let i = 0; i < n; i++) { const f = G.begin('jp', att, def, 0, rnd); let r = def <= 0 ? 'taken' : null; while (!r && f.n < 1000) r = G.step(f, o, rnd); won += r === 'taken'; steps += f.n; longest = Math.max(longest, f.n / 4); } return [won / n, steps / n / 4]; };
let bad = 0; const line = (what, [w, d], lo, hi, d0 = 0, d1 = 30) => { const ok = w >= lo && w <= hi && d >= d0 && d <= d1; bad += !ok; console.log((ok ? 'ok  ' : 'BAD ') + what.padEnd(56), `${Math.round(w * 100)}%`.padStart(5), `${d.toFixed(1)} days`.padStart(10)); return w; };
const F = G.forceFor, cv = 1.4; // two fit carriers, as the engine counts them
line('a handful of men (0.5)', run(F(0.5), 0.5), 0.95, 1, 0, 1.5);
line('a weak atoll (1), force sized for it', run(F(1), 1), 0.95, 1, 2, 4);
line('Rabaul or Lae (2), force sized for it', run(F(2), 2), 0.85, 1, 4, 8);
const even = line('Port Moresby (3), garrison judged right', run(F(3), 3), 0.45, 0.75, 8, 14);
line('Port Moresby (3), garrison judged a third too small', run(F(2), 3), 0, 0.5);
line('Port Moresby (3), our carriers overhead', run(F(3), 3, { defAir: cv }), 0, 0.25);
line('Port Moresby (3), field out and their carriers overhead', run(F(3), 3, { attAir: cv, bombed: true }), 0.85, 1);
line("Port Moresby (3), both sides' carriers overhead", run(F(3), 3, { attAir: cv, defAir: cv }), even - 0.12, even + 0.12);
line('garrison 3, 36 fighters and 9 bombers of its own', run(F(3), 3, { defField: true, defCover: 36 }), 0, 0.34);
line('garrison 2, 36 fighters of its own and nothing else', run(F(2), 2, { defCover: 36 }), 0.6, 1);
line('garrison 2, fighters and bombers of its own', run(F(2), 2, { defField: true, defCover: 36 }), 0.4, 1);
line('garrison 4, fighters and bombers of its own', run(G.GP.lift, 4, { defField: true, defCover: 36 }), 0, 0.15);
line('garrison 3 with 36 fighters, two carriers against it', run(F(3), 3, { defCover: 36, attAir: cv }), 0.4, 1);
line('Midway reinforced (4), the most Japan can carry', run(G.GP.lift, 4), 0, 0.3);
line('Midway (4), field out and their carriers overhead', run(G.GP.lift, 4, { attAir: cv, bombed: true }), 0.4, 0.8);
line('half the transports sunk on the way to Rabaul (2)', run(F(2) / 2, 2), 0, 0.5);
line('Marines (4) on Guadalcanal (1)', run(4, 1), 0.97, 1);
const ok = longest <= 30; bad += !ok; console.log((ok ? 'ok  ' : 'BAD ') + `the longest of them all: ${longest.toFixed(1)} days`);
// the staff's estimate (odds) against what happens
for (const [a, d] of [[F(1), 1], [F(2), 2], [F(3), 3], [F(2), 3], [5, 4], [2.1, 2], [3, 2], [4, 3]]) { const p = G.odds(a, d), [w] = run(a, d), ok = Math.abs(p - w) < 0.12; bad += !ok; console.log((ok ? 'ok  ' : 'BAD ') + `estimate for ${a.toFixed(1)} against ${d}: ${Math.round(p * 100)}%, in fact ${Math.round(w * 100)}%`); }
// a fight saved before the sky was noted in it still runs, and can be put in words
const old = JSON.parse('{"tilt":1.1,"by":"jp","att":4,"att0":5,"def":2.5,"def0":3,"guns":2.34,"t0":0,"n":3}'), words = G.stands(old, 'def'); G.step(old, {}, rnd); if (!words || !(old.att < 4)) { bad++; console.log('BAD an old saved fight'); } else console.log('ok   an old saved fight goes on: ' + words);
process.exit(bad ? 1 : 0);
