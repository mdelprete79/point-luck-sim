// Point Luck: an air attack as a record of what happens and when. The combat model (combat.js) settles the whole attack as
// the first group begins its run; this module lays that result out in time: when the fighters meet, when each plane lets go, when
// each bomb and torpedo arrives. The engine applies each event as the clock reaches it, and the close-up view draws the same
// record, so there is only one attack and one clock. Plain data throughout (ships by name), so a game can be saved in the middle.
import { makeRng } from './geo.js';

export const RUN_NM = 17;            // where the attack run begins
export const RUN_KN = 140;
export const RUN_MIN = RUN_NM / RUN_KN * 60; // the run in, in minutes
export const SEC = 1 / 60;
export const FALL = { D: 5 * SEC, B: 24 * SEC };    // release to impact
export const TORP = { us: { run: 900, ms: 17.2 }, jp: { run: 900, ms: 21.6 } }; // metres run and metres a second (Mark 13, Type 91)
export const LINGER = 1.6;           // minutes the strike waits near the target for its planes to collect
export const EGRESS = 4.2;           // minutes from the last impact until the group has re-formed and is on its way
const key = h => ({ n: h.ref.n || h.ref.name, type: h.type, cls: h.cls, many: h.idx != null, i: h.idx ?? null, cv: !!h.carrier, g: h.grp?.g?.id ?? h.group?.g?.id ?? null });

/** r: resolveAttack()'s result; o: { id, key, base, side, land, t, brg (bearing from the target to the attackers), seed } */
export function plan(r, o) {
  const rnd = makeRng(o.seed >>> 0), tp = TORP[o.side], fall = k => k === 'T' ? tp.run / tp.ms * SEC : FALL[k], ev = [], passes = [], hits = r.hits.map(h => ({ ...key(h), group: undefined }));
  const same = (a, h) => a.ref === h.ref && a.idx === h.idx, tally = r.hits.map(() => 0), arrivals = [];
  const capAll = r.waves.reduce((a, w) => a + w.capLost, 0) || 1, escAll = r.waves.reduce((a, w) => a + w.escLost, 0) || 1; let capLeft = r.cap.lost, escLeft = r.lost.F;
  const sw = r.strafe && r.waves.reduce((b, w, i) => (!r.base && !w.els.some(e => e.kind === 'T') ? b : b < 0 || w.esc > r.waves[b].esc ? i : b), -1); if (r.strafe) escLeft -= r.strafe.lost; // the group whose escort goes down to strafe
  r.waves.forEach((w, i) => {
    const was = passes[i - 1], tIn = was ? Math.max(was.tLast + 1 - RUN_MIN, was.tIn + 4.5) + Math.min(2.5, w.at / 10) /* one turn, then in: over the force as soon as the last group's bombs are down */ : o.t + w.at, tW = tIn + RUN_MIN, last = i === r.waves.length - 1; let end = tW;
    const capLost = last ? capLeft : Math.min(capLeft, Math.round(r.cap.lost * w.capLost / capAll)), escLost = (last ? Math.max(0, escLeft) : Math.min(escLeft, Math.round((r.lost.F - (r.strafe?.lost || 0)) * w.escLost / escAll))) + (i === sw ? r.strafe.lost : 0); capLeft -= capLost; escLeft -= escLost - (i === sw ? r.strafe.lost : 0);
    const els = w.els.map(e => {
      // dive bombers go down one after another, a flight at a time; torpedo planes run in together low down; level bombers let go as one
      const gap = e.kind === 'D' ? 2.6 : e.kind === 'T' ? 1.1 : 0.25, flightGap = e.kind === 'D' ? 14 + rnd() * 8 : e.kind === 'T' ? 26 + rnd() * 14 : 40; let t = tW + (e.kind === 'D' ? rnd() * 25 : e.kind === 'T' ? 10 + rnd() * 35 : 5) * SEC;
      const shots = e.shots.map(s => { const q = { h: s.h ? key(s.h) : null, n: s.n, t, gap: gap * (0.8 + rnd() * 0.5) * SEC, hits: [] }; t += Math.max(q.gap * s.n * 0.55, 0) + flightGap * SEC;
        const slots = [...Array(s.n).keys()]; for (let k = 0; k < s.hits; k++) q.hits.push(slots.splice(Math.floor(rnd() * slots.length), 1)[0]); q.hits.sort((a, b) => a - b);
        end = Math.max(end, q.t + q.gap * (s.n - 1) + fall(e.kind));
        const hi = s.h ? r.hits.findIndex(h => same(h, s.h)) : -1; for (const k of q.hits) if (hi >= 0) arrivals.push({ t: q.t + q.gap * k + fall(e.kind), h: hi, torp: e.kind === 'T' }); return q; });
      return { type: e.type, src: e.src ?? null, kind: e.kind, n: e.n, drop: e.drop, pre: e.n - e.drop, post: e.lost - (e.n - e.drop), shots };
    });
    const p = { tIn, tW, tEnd: end + EGRESS, tLast: end, els, esc: Math.round(w.esc), escLost, cap: Math.round(w.cap0), capLost, seed: Math.floor(rnd() * 2 ** 31), guide: null, ...(i === sw ? { strafe: { ...r.strafe, n: Math.min(r.strafe.n, Math.round(w.esc)) } } : {}) }; passes.push(p);
    ev.push({ t: tIn, k: 'pass', i }); if (capLost) ev.push({ t: tW - 1, k: 'cap', n: capLost });
    if (r.base && last) ev.push({ t: tW + 1.2, k: 'base' });
    ev.push({ t: p.tEnd, k: last ? 'end' : 'part', i });
  });
  arrivals.sort((a, b) => a.t - b.t); const total = r.hits.map((h, i) => arrivals.filter(a => a.h === i).length);
  for (const a of arrivals) { tally[a.h]++; ev.push({ t: a.t, k: 'hit', h: a.h, torp: a.torp, first: tally[a.h] === 1, last: tally[a.h] === total[a.h] }); }
  ev.sort((a, b) => a.t - b.t);
  const { hits: H, ...rest } = r, plain = { ...rest, waves: undefined, hits: H.map((h, i) => { const { ref, group, grp, ...q } = h; return { ...q, key: hits[i] }; }) };
  return { id: o.id, key: o.key, base: !!o.base, side: o.side, land: !!o.land, t0: o.t, brg: o.brg, seed: o.seed >>> 0, r: plain, passes, ev, ei: 0, now: -1 };
}
/** put off everything still to come (another group is already going in) */
export function delay(b, i, m) { for (let k = b.ei; k < b.ev.length; k++) b.ev[k].t += m; for (const p of b.passes.slice(i)) { p.tIn += m; p.tW += m; p.tEnd += m; p.tLast += m; for (const e of p.els) for (const s of e.shots) s.t += m; } }
/** the ship a hit names, in the forces as they are now */
export function shipOf(k, tg, unit) {
  if (k.g && unit) tg = unit(k.g); if (!tg) return null; const ships = tg.shipsArr || tg.ships || [];
  if (k.cv) return (tg.carriers || []).find(c => c.n === k.n) || null;
  return ships.find(s => !s.sunk && s.type === k.type && (k.many ? s.count != null && (s.class || '') === (k.cls || '') && (s.name === k.n || !k.n) : s.count == null && s.name === k.n)) || null;
}
