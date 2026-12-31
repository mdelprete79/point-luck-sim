// Point Luck: a base under air attack, seen from close by. The engine settles it and times it (sim/battle.js) as it does for a force at
// sea; this gives the raid (view/raid.js) something to aim at: the airfields, the wharves and the water off them, on the real ground where there
// is any (view/terrain.js), with batteries round them and fighters that come up off the field. What the record leaves open, which plane bombs
// which field and when, is drawn from the raid's own number, so it is the same however often it is worked out. Units: 10 m and seconds, x east,
// z south, about the base. Craters, fires and parked planes are the engine's, through view/terrain.js.
import { T, BASE, strikes, strikeHome } from '../sim/engine.js';
import { gdist, makeRng } from '../sim/geo.js';
import { P, flak } from '../sim/combat.js';
import { FALL, SEC } from '../sim/battle.js';
import { toW, fromW, isLand } from './chart.js';
import { frameOf, setHush, setAim } from './terrain.js';
import { kOf, fleetObjs, gunsOf } from './fleet.js';
import { makeRaid, formOf } from './raid.js';

const P_AA = P.aa.port, sm = (x, a, b) => { const k = Math.max(0, Math.min(1, (x - a) / (b - a))); return k * k * (3 - 2 * k); }, NEAR = 850; // how far from the middle of a base its planes will look for something to bomb
/** where a strike is seen, on the chart and close to. The engine sends a strike against a base to the open sea off it, ten miles out at some of
    them; it is shown closing on the base itself over its last 75 miles in, and the first 75 on the way home */
export function overOf(st) { const w = toW(st.lat, st.lon), b = st.target?.startsWith('base:') && BASE[st.target.slice(5)]; if (!b?.sea) return w; const d = gdist(st, b.sea), h = strikeHome(st), far = Math.max(24, Math.min(75, h ? gdist(h, b.sea) * 0.8 : 75)); if (d >= far) return w; const p = toW(b.lat, b.lon), q = toW(b.sea.lat, b.sea.lon), k = 1 - sm(d, 18, far); w.x += (p.x - q.x) * k; w.z += (p.z - q.z) * k; return w; }

class Struck {
  constructor(b) { this.key = 'base:' + b.id; this.o = b; this.raids = {}; this.grp = { position: { x: 0, z: 0 } }; const w = toW(b.lat, b.lon); this.O = { x: w.x, z: w.z }; this.K = kOf(b.lat); }
  // the ground: its height, and whether it is dry
  m(x, z) { const A = this.G.A; return [(this.O.x + x / this.K - A.x0) / A.w * A.side, (this.O.z + z / this.K - A.z0) / A.d * A.side]; }
  un(p) { const A = this.G.A; return [(A.x0 + p.x / A.side * A.w - this.O.x) * this.K, (A.z0 + p.z / A.side * A.d - this.O.z) * this.K]; }
  sd(x, z) { if (this.G) return this.G.sd(...this.m(x, z)); const p = fromW(this.O.x + x / this.K, this.O.z + z / this.K); return isLand(p.lat, p.lon) ? 100 : -600; }
  h(x, z) { return this.G ? Math.max(0, this.G.h(...this.m(x, z))) / 10 : 0; }
  soil(x, z) { return this.sd(x, z) > 0 ? this.h(x, z) : null; }
  // no plane flies through a hill: the lowest she may be there, met smoothly
  floor([x, y, z]) { if (!this.G) return y; const g = Math.max(this.h(x, z), this.h(x + 9, z), this.h(x - 9, z), this.h(x, z + 9), this.h(x, z - 9)), s = Math.max(0.01, Math.min(3, g)), f = g + Math.min(4, g * 1.5), u = (y - f) / s; return u > 30 ? y : f + s * Math.log1p(Math.exp(u)); }
  // what there is to bomb: the open airfields near the base, the wharves (or the town), and the anchorage off them
  aims() { const F = frameOf(), b = this.o, at = F && F.m(b.lat, b.lon), G = at && at[0] > 0 && at[1] > 0 && at[0] < F.A.side && at[1] < F.A.side ? F : null, k = G ? G.name + (G.A.rated || '') : '-'; if (this.at === k) return; this.at = k; this.G = G; this.raids = {};
    const o = G?.A.sites.find(o => o.base === b.id), put = (x, z, th, L, hb) => ({ ground: true, x, z, y: this.h(x, z), th, v: 0, L, hb }), far = q => Math.hypot(q.x, q.z), near = (l, n) => { l.sort((a, c) => far(a) - far(c)); return l.filter((q, i) => far(q) < (i ? NEAR : 2 * NEAR)).slice(0, n); };
    this.fields = near((o?.fields || []).map(f => put(...this.un(f), f.a, f.len / 20, 26)), 3); this.port = near([o?.piers?.[0], o?.tank, o?.town].filter(Boolean).slice(0, 1).map(p => put(...this.un(p), 0, 16, 24)), 1)[0]; if (!this.fields.length) this.fields.push(this.port || put(0, 0, 0, 30, 30));
    let best = null, bv = 1e9; const c = this.port || { x: 0, z: 0 }; for (let r = 40; r <= 480; r += 40) for (let i = 0; i < 24; i++) { const a = i / 24 * 6.2832, x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r, v = r + Math.max(0, this.sd(x, z) + 500) * 2; if (v < bv) { bv = v; best = [x, z]; } } this.roads = put(...best, 0, 12, 4); this.list = [...this.fields, ...(this.port && !this.fields.includes(this.port) ? [this.port] : [])];
    const rnd = makeRng(b.id.length * 977 + Math.round(b.lat * 100)); this.guns = (o?.guns?.() || []).map(([x, z, L]) => { const [a, c] = this.un({ x, z }); return { ...put(a, c, 0, 2, 2), y: this.h(a, c) - 0.85, p1: rnd(), pits: L.map(g => { const [x, z] = this.un(g); return [x, this.h(x, z), z]; }) }; }).filter(q => far(q) < 2 * NEAR); /* the batteries that stand there (makeGuns in view/upkeep.js); where none are drawn, six places about the fields and wharves */ if (!this.guns.length) for (let i = 0; i < 6; i++) { const q = this.list[i % this.list.length], u = (rnd() - 0.5) * 2.2 * q.L, w = (i % 2 ? 1 : -1) * (q.hb + 8 + rnd() * 14), x = q.x + u * Math.cos(q.th) - w * Math.sin(q.th), z = q.z + u * Math.sin(q.th) + w * Math.cos(q.th); this.guns.push({ ...put(x, z, 0, 2, 2), p1: rnd(), wet: this.sd(x, z) < 0 }); } }
  // what fighters come down to strafe: the parked planes, line by line; with no field, the guns and the wharves
  rakes() { const A = this.G?.A, L = []; for (const f of A?.fields || []) { const S = f.plan?.stands || []; for (let i = 2; i < S.length; i += 5) { const [x, z] = this.un(S[i]); if (Math.hypot(x, z) < 2 * NEAR) L.push({ ground: true, x, z, y: this.h(x, z), th: f.a }); } } return L.length ? L : [...this.guns, ...this.list]; }
  // the record says when the ships at anchor are bombed; the planes that go for the field itself are given their targets here, a flight at a time, so that the last bomb is down as the engine counts the damage
  fill(p) { const rnd = makeRng((p.seed ^ 0x2f6e2b1) >>> 0); let down = p.tLast; const els = p.els.map((e, i) => { const shots = e.shots.slice(), left = e.drop - shots.reduce((a, s) => a + s.n, 0); if (left <= 0 || e.kind === 'T') return { ...e, shots };
      const B = e.kind === 'B', by = B ? 9 : 6, n = Math.ceil(left / by), t0 = p.tW + (B ? 3 : rnd() * 12) * SEC; for (let j = 0; j < n; j++) { const m = Math.min(by, left - j * by), gap = (B ? 0.25 : 2.6 * (0.8 + rnd() * 0.4)) * SEC, t = t0 + j * Math.min(B ? 5 : 13, 40 / n) * SEC, r = B || !j ? 1 : rnd(), k = r < 0.25 ? this.list.length - 1 : (i + (r < 0.5 ? 1 : 0)) % this.fields.length, hits = []; if (!B) for (let q = 0; q < m; q++) if (rnd() < 0.72) hits.push(q); shots.push({ h: { at: k }, n: m, t, gap, hits }); down = Math.max(down, t + gap * (m - 1) + FALL[e.kind]); } return { ...e, shots }; });
    return { ...p, els, tDown: down }; }
  // a ship at anchor, if she lies near enough for the same planes to reach; else her bombs go into the anchorage
  find(k) { if (k.at != null) return this.list[k.at]; const F = fleetObjs[k.g], s = F?.O && F.find(k); if (!s?.hist) return null; const p = this.shipAt(s, 0, F); if (Math.hypot(p.x, p.z) > 2 * NEAR) return null; this.of.set(s, F); return s; }
  shipAt(s, t, F = this.of.get(s)) { if (s.ground) return s; const q = F.tabAt(s, t); return { ...q, x: (F.O.x + q.x / F.K - this.O.x) * this.K, z: (F.O.z + q.z / F.K - this.O.z) * this.K }; }
  // the middle of the planes still coming in or over it, for the guns to follow, on the area's ground; they swing round to it as the first are made out
  aim() { const t = T * 60; if (!this.G) return null; for (const R of Object.values(this.raids)) { if (!R) continue; const u = t - R.t0; if (u < R.tW - 150 || u > R.tL + 40) continue; let n = 0, x = 0, z = 0; for (const q of R.planes) { if (q.cap || u < q.t0 || u > q.t1 || q.td != null && u > q.td || n >= 9) continue; const w = q.at(u), d = Math.hypot(w[0], w[2]); if (d > 1100) continue; x += w[0]; z += w[2]; n++; } if (!n) continue; this.mid = [x / n, z / n]; const [a, c] = this.m(x / n, z / n); return { x: a, z: c, k: sm(u, R.tW - 150, R.tW - 120) * (1 - sm(u, R.tL + 10, R.tL + 40)) }; } return null; }
  // the ships at anchor near enough to fire over it
  lying() { const l = []; for (const k in fleetObjs) { const F = fleetObjs[k]; if (F.side !== this.side || !F.berth || F.berth.port.id !== this.o.id || !F.O) continue; for (const s of F.ships) { if (!s.hist || s.sinkT != null || s.gone) continue; const p = this.shipAt(s, T * 60, F); if (Math.hypot(p.x, p.z) < 2 * NEAR) l.push({ s, F }); } } return l; }
  // its fighters: up off the field as the raid comes in, in pairs at three heights, and down again when it has gone
  patrol(k, t, tIn, tE) { const f = this.fields[0], j = k >> 1, d = j % 2 ? -1 : 1, lv = j % 3, R = [150, 215, 300][lv] + (j - lv) * 22, a = d * t * 5.6 / R + j * 2.1 + (k & 1) * -0.022 * d, x = f.x + Math.cos(a) * (R + (k & 1) * 4), z = f.z + Math.sin(a) * (R + (k & 1) * 4), up = sm(t, tIn - 30, tIn + 190) * (1 - sm(t, tE - 110, tE)); return [x, this.floor([x, f.y + 2 + ([92, 185, 300][lv] + (j - lv) * 5 + (k & 1) * 1.2) * up, z]), z]; }
  step() { this.side = this.o.owner; this.aims(); if (this.aim()) for (const g of this.guns) g.az = Math.atan2(this.mid[1] - g.z, this.mid[0] - g.x); const now = T * 60, us = this.side === 'us', gun = (us ? 1 : 0.65) * (1.5 + 1.5 * flak(this.o)) / Math.max(1, this.guns.length);
    for (const st of strikes) { const b = st.battle; if (!b?.base || st.target !== this.key) continue; for (let i = 0; i <= b.now; i++) { const p = b.passes[i], id = b.id + ':' + i; if (T > p.tEnd || T < p.tIn || this.raids[id] !== undefined) continue; const t0 = b.t0 * 60, tIn = p.tIn * 60 - t0, tE = p.tEnd * 60 - t0, prev = Object.values(this.raids).filter(R => R && R.t0 + R.tE > p.tIn * 60).sort((a, c) => c.t0 + c.tE - a.t0 - a.tE)[0]; this.of ||= new WeakMap(); const crews = P_AA[i || b.r.base.warned ? 1 : 0]; /* ships caught by surprise need time to get to their guns */
        try { const R = this.raids[id] = makeRaid({ ...b, passes: b.passes.map((q, j) => j === i ? this.fill(q) : q) }, i, { guide: () => [0, 0], rakes: () => this.rakes(), shipAt: (s, t) => this.shipAt(s, t0 + t), find: k => this.find(k), any: () => this.roads, hitNo: () => 0, doomed: () => false, soil: (x, z) => this.soil(x, z), h: (x, z) => this.h(x, z), floor: p => this.floor(p), form: formOf(st), patrol: (k, t) => this.patrol(k, t, tIn, tE), prev, dt0: prev ? t0 - prev.t0 : 0, planes: i ? st.planes.filter(x => p.els.some(e => e.type === x.type && (e.src ?? null) === (x.src ?? null))) : st.planes, guns: [...this.guns.filter(s => !s.wet).map(s => ({ s, g: gun })), ...this.lying().map(({ s, F }) => { this.of.set(s, F); return { s, g: gunsOf(s, F.side) * crews }; })] }); R.t0 = t0; } catch (e) { console.error(e); this.raids[id] = null; } } }
    for (const id in this.raids) { const R = this.raids[id]; if (!R) continue; for (const e of R.fx) if (e.ship && !e.seen && now >= R.t0 + e.t) { e.seen = 1; if (e.ship.isCV) e.ship.lit ??= R.t0 + e.t; else e.ship.bad = R.t0 + e.t; } if (now > R.t0 + R.tE + 160) delete this.raids[id]; } }
}
const all = {};
/** every base near the view with an attack on it, or the smoke of one */
export function updateStruck(x, z, reach) { const on = []; for (const st of strikes) if (st.battle?.base) { const id = st.target.slice(5); if (!all[id] && BASE[id]) all[id] = new Struck(BASE[id]); }
  for (const id in all) { const F = all[id]; if (Math.hypot(F.O.x - x, F.O.z - z) > reach) { delete all[id]; continue; } F.step(); if (Object.keys(F.raids).length) on.push(F); else delete all[id]; } return on; }
/** the middle of where the bombs fall on a base (chart units), from its latest raid; now: only while there is one going on */
/** the attack on a base that is going on, or the last of them: its planes, and where they are measured from */
export const raidOver = id => { const F = all[id], t = T * 60, l = F ? Object.values(F.raids).filter(Boolean) : [], R = l.find(R => t <= R.t0 + R.tL + 45); return R ? { F, R } : null; };
export function baseFight(id, now) { const F = all[id], l = F ? Object.entries(F.raids).filter(([, R]) => R) : []; if (!l.length) return null; const t = T * 60; if (now) return l.some(([, R]) => t >= R.t0 + R.tIn - 1 && t <= R.t0 + R.tE); const [k, R] = l.find(([, R]) => t <= R.t0 + R.tL + 60) || l[l.length - 1];
  if (!R.mid) { const p = R.fx.filter(e => ['ground', 'hit', 'miss', 'torp'].includes(e.k)), w = e => e.k === 'ground' ? 1 : 1.6, near = c => p.filter(e => Math.hypot(e.x - c.x, e.z - c.z) < 230); let best = [], bv = 0; for (const c of p) { const l = near(c), v = l.reduce((a, e) => a + w(e), 0); if (v > bv) { bv = v; best = l; } } // the thickest of it, ships before runways
    const f = F.port || F.fields[0], m = j => best.length ? best.reduce((a, e) => a + e[j], 0) / best.length : f[j]; R.mid = { x: F.O.x + m('x') / F.K, z: F.O.z + m('z') / F.K, key: k }; } return R.mid; }
setAim(id => all[id]?.aim() || null);
setHush(id => { const q = raidOver(id); return !!q && T * 60 - q.R.t0 > q.R.tW - 300; });
