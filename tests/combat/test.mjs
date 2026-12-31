// node tests/combat/test.mjs — interface checks for sim/combat.js
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as C from '../../sim/combat.js';

const mk = s => () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const day = d => d * 1440 + 600;
let n = 0; const ok = (name, f) => { f(); n++; console.log('ok', name); };

ok('no Math.random in the module', () => assert(!/Math\.random\(/.test(readFileSync(new URL('../../sim/combat.js', import.meta.url), 'utf8'))));

ok('types and ranges change with the date', () => {
  assert.equal(C.typesFor('us', day(100)).T, 'TBD'); assert.equal(C.typesFor('us', day(200)).T, 'TBF');
  assert.equal(C.rangesFor('us', day(100)).T, 175); assert.equal(C.rangesFor('us', day(200)).T, 210);
  assert.deepEqual([C.rangesFor('us', day(1)).F, C.rangesFor('us', day(1)).D], [175, 240]);
  assert.deepEqual([C.rangesFor('jp', day(1)).F, C.rangesFor('jp', day(1)).D, C.rangesFor('jp', day(1)).T], [260, 250, 240]);
  assert.equal(C.rangesFor('jp', day(150)).landF, 250); assert.equal(C.rangesFor('jp', day(230)).landF, 330);
});

ok('old carriers convert, strikes go out and come back', () => {
  const k = C.normalizeCarrier({ n: 'Enterprise', ac: 66, f: 18, f0: 18, d0: 36, t0: 18, dmg: 0 });
  assert.deepEqual([k.f, k.d, k.t, k.ac], [18, 32, 16, 66]);
  const y = C.normalizeCarrier({ n: 'Yorktown', ac: 72, f: 18, f0: 18, d0: 36, t0: 18, dmg: 1 });
  const share = C.takeStrike([k, y], { F: 0.4, D: 1, T: 1 });
  assert.equal(share.length, 1, 'damaged deck launches nothing');
  assert.deepEqual([share[0].f, share[0].d, share[0].t, k.ac], [7, 32, 16, 11]);
  const pl = C.strikePlanes(share, 'us', day(100));
  assert.deepEqual(pl.map(p => p.type), ['F4F', 'SBD', 'TBD']);
  const ditched = C.landStrike(share, { F: 1, D: 0.5, T: 0 }, [k, y]);
  assert.equal(ditched, 0); assert.deepEqual([k.f, k.d, k.t], [18, 16, 0]);
  k.dmg = 1; const s2 = [{ k, n: k.n, f: 2, d: 2, t: 0 }];
  assert.equal(C.landStrike(s2, { F: 1, D: 1, T: 1 }, [k, y]), 4, 'no working deck: all ditch');
});

const fleet = () => ({ kind: 'fleet', carriers: ['Akagi', 'Kaga'].map(n => C.normalizeCarrier({ n, type: 'CV', f: 21, d: 18, t: 18, f0: 21, d0: 18, t0: 18, dmg: 0 })),
  ships: [{ name: 'Kirishima', type: 'BB', class: 'Kongo' }, { name: 'Destroyers', type: 'DD', class: 'Kagero', count: 6 }] });
const strike = (rnd, target) => ({ rnd, t: day(155), side: 'us', planes: [{ type: 'SBD', n: 40, src: 'Enterprise' }, { type: 'TBD', n: 20, src: 'Hornet' }, { type: 'F4F', n: 8, src: 'Enterprise' }], target });

ok('same seed, same result; resolve does not mutate', () => {
  const t1 = fleet(), t2 = fleet(), before = JSON.stringify(t1);
  const r1 = C.resolveAttack(strike(mk(9), t1)), r2 = C.resolveAttack(strike(mk(9), t2));
  assert.equal(JSON.stringify(t1), before);
  const strip = r => JSON.stringify({ ...r, hits: r.hits.map(({ ref, group, ...h }) => h) });
  assert.equal(strip(r1), strip(r2));
});

ok('result shape and bookkeeping', () => {
  for (let s = 1; s < 200; s++) {
    const tg = fleet(), a = strike(mk(s), tg), r = C.attack(a);
    for (const k of ['F', 'D', 'T', 'B']) assert(r.lost[k] >= 0 && r.lost[k] <= r.sent[k], `losses within sent (${k})`);
    assert.equal(r.lostPre + r.lostPost, r.lost.D + r.lost.T + r.lost.B);
    assert(r.dropped.D + r.lost.D >= r.sent.D - 0 && r.dropped.D <= r.sent.D);
    for (const h of r.hits) { assert(h.bombs + h.torps > 0); assert(['light', 'damaged', 'crippled', 'sunk'].includes(h.severity)); }
    for (const k of tg.carriers) assert(k.ac === k.f + k.d + k.t && k.f >= 0);
    for (const h of r.hits.filter(h => h.carrier)) assert.equal(h.ref.dmg, h.after.dmg);
    assert.equal(typeof C.summary(r), 'string'); assert.equal(typeof C.summary(r, 'defender'), 'string');
  }
});

ok('busy decks burn more often', () => {
  const rate = busy => { let cat = 0, hit = 0; for (let s = 1; s < 1500; s++) { const tg = fleet(); for (const k of tg.carriers) k.arming = busy; const r = C.resolveAttack(strike(mk(s), tg)); for (const h of r.hits) if (h.carrier && h.bombs) { hit++; cat += h.catastrophic; } } return cat / hit; };
  const b = rate(true), c = rate(false);
  assert(Math.abs(b - C.P.dmg.catBusy) < 0.1 && b > c + 0.4, `busy ${b}`); assert(c > 0.1 && c < 0.2, `calm ${c}`);
});

ok('coordination odds by side and date', () => {
  const frac = (side, d) => { let u = 0; for (let s = 1; s < 3000; s++) u += !C.resolveAttack({ ...strike(mk(s), fleet()), side, t: day(d) }).coordinated; return u / 3000; };
  const e = frac('us', 100), l = frac('us', 300), j = frac('jp', 100);
  assert(Math.abs(e - 0.5) < 0.04, `us early ${e}`); assert(Math.abs(l - 0.25) < 0.04, `us late ${l}`); assert(Math.abs(j - 0.15) < 0.03, `jp ${j}`);
});

ok('base raid: ground losses, facility damage, ships at anchor', () => {
  const b = { id: 'kwajalein', airfield: 3, dmg: 0, air: { fighter: 9, bomber: 18, dive: 0, patrol: 9 } };
  const anch = { ships: [{ name: 'Katori', type: 'CL', class: 'Katori' }, { name: 'Transports', type: 'AP', class: 'Maru', count: 6 }] };
  let ground = 0, shipHits = 0, torps = 0;
  for (let s = 1; s < 300; s++) {
    const r = C.resolveAttack({ rnd: mk(s), t: day(31), side: 'us', planes: [{ type: 'SBD', n: 36, src: 'Enterprise' }, { type: 'TBD', n: 9, src: 'Enterprise' }], target: { kind: 'base', warned: false, base: b, anchored: [anch] } });
    ground += r.base.destroyedTotal; shipHits += r.hits.length; torps += r.hits.reduce((x, h) => x + h.torps, 0);
    assert(r.base.after >= r.base.before && r.base.repairDays === r.base.after * 3);
    if (r.hits.length) assert(r.hits.every(h => h.group === anch));
  }
  assert(ground > 0 && shipHits > 0 && torps > 0, 'torpedo planes torpedo ships at anchor');
  const r = C.attack({ rnd: mk(3), t: day(31), side: 'us', planes: [{ type: 'TBD', n: 9, src: 'Enterprise' }], target: { kind: 'base', warned: true, base: b } });
  assert.equal(r.sent.B, 9, 'with no ships in port, torpedo planes bomb level');
});

ok('after action and repair tiers', () => {
  const k = { n: 'Yorktown', type: 'CV', f: 10, d: 10, t: 10, f0: 18, d0: 36, t0: 15, dmg: 1, hits: 1, torp: false, repair: 'light' };
  const out = C.afterAction(k, 'us', () => 0.5); assert.equal(out, 'patched'); assert.equal(k.dmg, 0);
  assert.equal(C.afterAction(k, 'us', () => 0), 'holding', 'only once, and only for dmg 1');
  const d = C.repairDays({ repair: 'light' }, 'us', () => 0.5); assert(d >= 10 && d <= 14);
  const h = C.repairDays({ repair: 'heavy' }, 'jp', () => 1); assert.equal(h, 120);
  assert.equal(C.repairDays({ repair: 'heavy' }, 'us', () => 0, 'forward'), null);
  const sink = { dmg: 1, crippled: true }; assert.equal(C.afterAction(sink, 'jp', () => 0.3), 'sank');
});

console.log(`\n${n} checks passed`);
