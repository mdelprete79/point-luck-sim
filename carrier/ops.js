// Flight operations, worked out in the ship's own frame (x forward, z starboard, 1 unit = 10 m, seconds are real seconds).
// The ship steams into the wind, so a plane that is flying at airspeed Va moves over the deck at Va minus the wind over the deck.
// One cycle: launch a deck load, recover the patrol and the strike that are up, push the deck load aft again, repeat.
import { Vector3 as V3, CatmullRomCurve3 } from 'three';
export const DECK = 1.68, WIND = 1.9;            // deck height; wind over the deck (19 m/s: 25 knots of ship, 12 of wind)
const V = (x, y, z) => new V3(x, y, z), cl = (x, a, b) => Math.max(a, Math.min(b, x)), sm = (a, b, x) => { const t = cl((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }, mix = (a, b, t) => a + (b - a) * t;
const RUN = { F4F: [0.27, 1.75], SBD: [0.21, 1.95], TBD: [0.2, 2.0], A6M: [0.29, 1.65], D3A: [0.22, 1.85], B5N: [0.21, 1.9] }; // acceleration on the deck run, speed over the deck at lift-off
export const SPAN = { F4F: 0.58, SBD: 0.635, TBD: 0.762, A6M: 0.6, D3A: 0.718, B5N: 0.776 }, FIGHTER = { F4F: 1, A6M: 1 }; // half the wing span
export const US_LOAD = ['F4F', 'F4F', 'F4F', 'F4F', 'SBD', 'SBD', 'SBD', 'SBD', 'SBD', 'SBD', 'TBD', 'TBD', 'TBD'], JP_LOAD = ['A6M', 'A6M', 'A6M', 'A6M', 'D3A', 'D3A', 'D3A', 'D3A', 'D3A', 'B5N', 'B5N', 'B5N', 'B5N'];
export const YORKTOWN = { A: -12.42, B: 11.98, load: US_LOAD, isl: [-1.9, 3.05, 1] };
// one ship's flying: her deck from the ramp (A) to the bow (B), her deck load, and where the island stands (from, to, side: +1 starboard, 0 none)
export function flightOps({ A, B, load: LOAD, isl: [IA, IB, IS] } = YORKTOWN) {
const N = LOAD.length, NF = LOAD.filter(t => FIGHTER[t]).length, DIVE = LOAD[NF], TORP = LOAD[N - 1];
const park = (x, z) => IS && z * IS > 0 && x > IA - 0.6 && x < IB + 0.7 ? IS * 0.25 : z; // no wing tip near the island
const aft = i => { const x = A + 2.48 + (N - 1 - i) * 0.62; return [x, park(x, i % 2 ? 0.6 : -0.62)]; }, fwd = i => { const x = B - 1.28 - i * 0.62; return [x, park(x, i % 2 ? 0.58 : -0.62)]; };
const wheelY = p => DECK + 0.165 * Math.cos(p) - 0.115 * Math.sin(p), SIT = 0.17;

// ---- the landing circuit: an orbit round the ship, then the pattern: up the starboard side, left across the bow, down the port side,
// a continuous left turn into the groove, over the ramp and into the wires. Tabulated backwards in time from the moment of touchdown.
const R0 = 78, H0 = 14, orbit = a => V(R0 * Math.sin(a), H0, R0 * Math.cos(a)), TD = A + 2.82;
const pattern = new CatmullRomCurve3([orbit(-2.15), orbit(-1.98), orbit(-1.82), V(-69, 13.2, -2), V(-56, 12, 9.5), V(-30, 10.4, 12.5), V(0, 9.2, 12), V(23, 8.6, 9.5), V(40, 8.3, 0), V(47, 8.1, -14), V(42, 7.8, -29), V(24, 7.4, -38), V(0, 7, -40), V(-22, 6.4, -38), V(-40, 5.4, -29), V(-47, 4.5, -16), V(-42, 3.7, -6), V(-31, 3.05, -1.2), V(TD - 11.4, 2.5, -0.15), V(TD - 3.4, 2.08, -0.05), V(TD, wheelY(0.13), -0.05)], false, 'centripetal');
const rel = (T, va) => -WIND * T.x + Math.sqrt(Math.max(0.05, va * va - WIND * WIND * (1 - T.x * T.x))); // speed over the ship along T at airspeed va
const DT = 0.05; const LAND = []; let lapN = 0, LAP = 0;
{ const M = 4000, pts = pattern.getSpacedPoints(M), len = pattern.getLength(), T = V(0, 0, 0); let s = len;
  while (s > 0) { const f = s / len * M, i = Math.min(M - 1, Math.floor(f)); LAND.push(pts[i].clone().lerp(pts[i + 1], f - i)); T.copy(pts[i + 1]).sub(pts[i]).normalize(); const left = len - s, va = mix(3.72, 5, sm(15, 150, left)); s -= rel(T, va) * DT; }
  let a = -2.15, turned = 0; while (turned < 2 * Math.PI) { LAND.push(orbit(a)); const v = rel(T.set(Math.cos(a), 0, -Math.sin(a)), 5); a -= v / R0 * DT; turned += v / R0 * DT; lapN++; } LAP = lapN * DT; }
const at = (A, tau, out) => { const f = Math.min(tau / DT, A.length - 1), i = Math.floor(f); return out.copy(A[i]).lerp(A[Math.min(i + 1, A.length - 1)], f - i); };
const GAP = LAP / 4;                      // one plane down every quarter lap (about 25 s, as in practice)
const PATT = LAND.length - lapN;
function circuit(tau, out) { const n = tau / DT; if (n > PATT) tau = (PATT + (n - PATT) % lapN) * DT; return at(LAND, tau, out); }
// a strike coming home: straight in from beyond sight, then onto the orbit
const HOME = LAND.slice(0, PATT); { let a = -2.15; while (a > -2.15 - 1.75 * Math.PI) { HOME.push(orbit(a)); a -= rel(V(Math.cos(a), 0, -Math.sin(a)), 5) / R0 * DT; } const p = orbit(a), T = V(Math.cos(a), 0, -Math.sin(a)); for (let d = 0; d < 520;) { HOME.push(V(p.x - T.x * d, H0 + 26 * sm(0, 420, d), p.z - T.z * d)); d += rel(T, 5.4) * DT; } }
const HOMETIME = (HOME.length - 2) * DT;

// ---- timetable of a cycle
const T0 = 4, STEP = 12.5, CAP0 = T0 + N * STEP + 34, STR0 = CAP0 + NF * GAP + 6, PUSH0 = STR0 + (N - NF - 1) * GAP + 46, CYCLE = PUSH0 + (N - 1) * 6.5 + 62 + 24;
const trapT = i => i < NF ? CAP0 + i * GAP : STR0 + (i - NF) * GAP;

class Leader { // an unseen formation leader: flies at set airspeed with a limited rate of turn, orbiting or heading out
  constructor(r, h) { this.r = r; this.h = h; this.p = V(38, 6, 12); this.y = 0.05; this.v = V(3, 0, 0); this.out = null; this.on = false; }
  step(dt) { if (!this.on) return; const d = Math.hypot(this.p.x, this.p.z) || 1; let want;
    if (this.out != null) want = this.out; else { const t = Math.atan2(this.p.x, this.p.z); want = t + cl((d - this.r) / 45, -0.9, 0.9); } // heading measured to port from ahead; tangent of a left-hand orbit
    let e = want - this.y; e = Math.atan2(Math.sin(e), Math.cos(e)); this.y += cl(e, -0.12 * dt, 0.12 * dt);
    const T = V(Math.cos(this.y), 0, -Math.sin(this.y)), s = rel(T, this.out != null ? 5.6 : 4.7); this.v.copy(T).multiplyScalar(s); this.p.addScaledVector(this.v, dt); this.p.y += cl(this.h - this.p.y, -0.25, 0.25) * dt; }
}
const SLOT = [[0, 0, 0], [-1.9, -0.15, 2.1], [-1.9, -0.15, -2.1], [-6, -0.7, 2.6], [-7.9, -0.85, 4.7], [-7.9, -0.85, 0.5]];

class Ops {
  constructor() { this.t = 0; this.cycle = 0; this.sets = [0, 1].map(s => LOAD.map((type, i) => ({ type, i, s, st: 'gone', p: V(0, -50, 0), v: V(0, 0, 0), yaw: 0, pitch: 0, roll: 0, prop: 0, gear: 1, hook: 0, vis: false, a: V(0, 0, 0), tt: 0 })));
    this.planes = this.sets.flat(); this.sets[0].forEach(q => this.park(q, aft(q.i), 'aft', 1)); this.sets[1].forEach(q => { q.st = 'land'; q.trap = trapT(q.i); }); this.lead = { [DIVE]: new Leader(96, 23), ...(TORP !== DIVE && { [TORP]: new Leader(84, 17) }) }; this.barrier = 0; this.wave = 0; this.go = null; this.trap = null; }
  park(q, [x, z], st, prop) { q.st = st; q.p.set(x, wheelY(SIT), z); q.v.set(0, 0, 0); q.yaw = (q.i % 2 ? 1 : -1) * 0.05; q.pitch = SIT; q.roll = 0; q.prop = prop; q.gear = 1; q.vis = true; }
  get up() { return this.sets[this.cycle % 2]; } get down() { return this.sets[(this.cycle + 1) % 2]; }
  step(dt) {
    this.t += dt; const t = this.t; this.go = null; this.trap = null; let bar = t > CAP0 - 20 && t < PUSH0 - 20 ? 1 : 0;
    for (const k in this.lead) this.lead[k].step(dt);
    if (t > T0 + N * STEP + 40) for (const k in this.lead) this.lead[k].out ??= k === DIVE ? 0.9 : 1.0;
    for (const q of this.up) this.launch(q, t - T0 - q.i * STEP, dt);
    for (const q of this.down) { this.recover(q, t, dt); if (q.st === 'taxi' && q.p.x > A + 4.4 && q.p.x < A + 8.4) bar = 0; }
    this.barrier += cl(bar - this.barrier, -dt * 0.8, dt * 0.8);
    if (t >= CYCLE) { this.t -= CYCLE; this.cycle++; this.lead = { [DIVE]: new Leader(96, 23), ...(TORP !== DIVE && { [TORP]: new Leader(84, 17) }) }; for (const q of this.up) q.st = 'aft'; for (const q of this.down) { q.st = 'land'; q.trap = trapT(q.i); if (!FIGHTER[q.type]) q.vis = false; q.join = FIGHTER[q.type] ? 1 : 0; } }
  }
  launch(q, k, dt) { // k: seconds since her turn came
    if (k < 0) { q.prop = Math.min(1, q.prop + dt * 0.3); return; }
    const [xs, zs] = aft(q.i), xl = xs + 1.7, [acc, vlo] = RUN[q.type];
    if (k < 5) { const u = sm(0, 1, k / 5), e = 0.02; const z = mix(zs, -0.1, u * u * (3 - 2 * u)), u2 = sm(0, 1, k / 5 + e), z2 = mix(zs, -0.1, u2 * u2 * (3 - 2 * u2)); q.p.set(mix(xs, xl, u), wheelY(SIT), z); const w = mix(1, 0, sm(3.6, 5, k)); const ty = -Math.atan2(z2 - z, Math.max(0.02, (u2 - u) * 1.7)) * w * 0.7; q.yaw += cl(ty - q.yaw, -dt * 0.5, dt * 0.5); q.st = 'line'; this.go = q; return; }
    if (k < 6.8) { q.st = 'hold'; q.yaw *= 1 - dt * 3; this.go = q; return; }
    if (q.st === 'hold' || q.st === 'run') { q.st = 'run'; this.go = q; q.v.x += acc * dt; q.p.x += q.v.x * dt; const sp = q.v.x / vlo; q.pitch = mix(SIT, 0.03, sm(0.35, 0.75, sp)) + 0.09 * sm(0.92, 1, sp); q.p.y = wheelY(q.pitch); q.yaw *= 1 - dt * 2; if (sp >= 1 || q.p.x > B - 0.08) { q.st = 'fly'; q.tt = 0; const L = this.lead[q.type]; if (L && !L.on && !FIGHTER[q.type]) L.wait = true; } return; }
    q.tt += dt; const L = this.lead[q.type]; if (L && L.wait && q.tt > 8) { L.on = true; L.wait = false; L.p.copy(q.p).add(V(4, 0.3, 0)); L.y = 0.05; }
    if (q.tt < 8 || L && !L.on) { // clear of the bow: settle, wheels up, ease right out of the slipstream, climb straight out
      const ax = V(0.3 * (q.v.x < 2.6 ? 1 : 0.1), (q.tt < 1.2 ? -0.05 : 0.12) * (q.v.y < 0.24 ? 1 : 0), (q.tt < 3 ? 0.07 : q.tt < 7 ? -0.05 : 0)); if (q.p.y < DECK + 0.12 && q.p.x < B + 0.22) ax.y = Math.max(ax.y, 0.04); this.fly(q, ax, dt); }
    else if (FIGHTER[q.type]) { q.trapNext ??= 0; circuit(CYCLE + trapT(q.i) - this.t, _a); circuit(CYCLE + trapT(q.i) - this.t - 0.1, _b).sub(_a).multiplyScalar(10); this.chase(q, _a, _b, dt); }
    else { const n = q.i - LOAD.indexOf(q.type), o = SLOT[n], T = _c.copy(L.v).setY(0).normalize(); _a.copy(L.p).addScaledVector(T, o[0]).add(_d.set(-T.z * o[2], o[1], T.x * o[2])); this.chase(q, _a, L.v, dt); if (L.out && Math.hypot(q.p.x, q.p.z) > 480) { q.vis = false; q.st = 'gone'; } }
    q.gear = Math.max(0, q.gear - dt * 0.14 * (q.tt > 1.5 ? 1 : 0));
  }
  // close on a moving point as a pilot would: match its speed, close the gap at a sensible rate, never over-bank, never stall
  chase(q, P, vel, dt) { if (q.st === 'gone') return; const e = _e.copy(P).sub(q.p), d = e.length(), want = _f.copy(vel).addScaledVector(e.multiplyScalar(1 / (d || 1)), Math.min(2.2, d * 0.22)); want.y = cl(want.y, -0.3, 0.3); const a = want.sub(q.v).multiplyScalar(0.7), m = a.length(), lim = 0.5; if (m > lim) a.multiplyScalar(lim / m); this.fly(q, a, dt); }
  fly(q, a, dt) { q.v.addScaledVector(a, dt); const ax = q.v.x + WIND, s = Math.hypot(ax, q.v.y, q.v.z), lo = q.tt < 6 ? 0 : 3.5, hi = 7.2; if (s < lo || s > hi) { const k = cl(s, lo, hi) / s; q.v.set(ax * k - WIND, q.v.y * k, q.v.z * k); } q.p.addScaledVector(q.v, dt); this.pose(q, a, dt); }
  pose(q, a, dt) { // nose along the airflow, wings banked to the turn
    const ax = q.v.x + WIND, h = Math.hypot(ax, q.v.z), yaw = -Math.atan2(q.v.z, ax), side = a.x * Math.sin(yaw) + a.z * Math.cos(yaw), va = Math.hypot(h, q.v.y), aoa = mix(0.14, 0.03, sm(3.6, 5, va)); const k = Math.min(1, dt * 2.2);
    let e = yaw - q.yaw; e = Math.atan2(Math.sin(e), Math.cos(e)); q.yaw += cl(e * Math.min(1, dt * 5), -0.8 * dt, 0.8 * dt); if (q.yaw > Math.PI) q.yaw -= 2 * Math.PI; else if (q.yaw < -Math.PI) q.yaw += 2 * Math.PI; q.roll += cl((cl(Math.atan2(side, 0.981), -0.9, 0.9) - q.roll) * k, -0.9 * dt, 0.9 * dt); q.pitch += (Math.atan2(q.v.y, h) + aoa - q.pitch) * k; }
  recover(q, t, dt) {
    const tau = q.trap - t;
    if (q.st === 'land' && tau > 0) { q.prop = 1; const home = !FIGHTER[q.type]; if (home && tau > HOMETIME) return; const first = !q.vis; q.vis = true;
      const get = (u, o) => home ? at(HOME, Math.max(0, u), o) : circuit(Math.max(0, u), o); get(tau, _a); get(tau - 0.1, _b); get(tau + 0.1, _c);
      const v = _d.copy(_b).sub(_c).multiplyScalar(5), a = _e.copy(_b).add(_c).addScaledVector(_a, -2).multiplyScalar(100); if (tau < 0.15) { a.set(0, 0, 0); v.set(Math.max(1.8, q.v.x), Math.min(q.v.y, -0.05), 0); }
      if (q.join) { q.tt = 9; const w = q.p.distanceTo(_a); if (w > 0.4 && tau > 45) { this.chase(q, _a, v, dt); return; } q.join = 0; q.off = q.p.clone().sub(_a); q.p.copy(_a); }
      q.p.copy(_a); if (q.off) { q.off.multiplyScalar(1 - dt * 0.6); q.p.add(q.off); } q.v.copy(v); if (first) q.yaw = -Math.atan2(v.z, v.x + WIND); this.pose(q, a, dt); if (tau < 1.2) q.roll *= 1 - dt * 5; q.gear = cl(q.gear + (tau < 34 ? dt * 0.12 : -dt * 0.12), 0, 1); q.hook = tau < 30 ? 1 : 0; if (tau < 24) this.trap = q; return; }
    if (q.st === 'land') { q.st = 'trap'; q.tt = 0; q.v.set(Math.max(1.6, q.v.x), 0, 0); q.gear = 1; q.off = null; this.hit = (this.hit || 0) + 1; }
    if (q.st === 'trap') { this.trap = q; q.tt += dt; q.v.x = Math.max(0, q.v.x - (q.tt < 0.25 ? 0.3 : 1.15) * dt); q.p.x += q.v.x * dt; q.pitch += (SIT - q.pitch) * Math.min(1, dt * 2.6); q.p.y = wheelY(q.pitch); q.roll *= 1 - dt * 6; q.yaw *= 1 - dt * 4; if (q.v.x === 0 && q.tt < 4.5) q.p.x -= 0.05 * dt * (q.tt > 2.4 && q.tt < 3.6 ? 1 : 0); if (q.tt > 6) { q.st = 'taxi'; q.hook = 0; q.x0 = q.p.x; q.z0 = q.p.z; } return; }
    const [fx, fz] = fwd(q.i);
    if (q.st === 'taxi') { const d = fx - q.p.x, vmax = Math.min(0.75, Math.sqrt(2 * 0.12 * Math.max(0, d)) + 0.02); q.v.x += cl(vmax - q.v.x, -dt * 0.3, dt * 0.16); q.p.x += q.v.x * dt; const past = IS && fz * IS > 0 && q.p.x > IA - 1 ? sm(IB - 0.15, IB + 0.6, q.p.x) : 1, zt = mix(-0.08, mix(fz * IS > 0.2 ? IS * 0.2 : fz, fz, past), sm(-4.2, -0.6, -d)), pz = q.p.z; q.p.z += cl(zt - q.p.z, -dt * 0.4, dt * 0.4); q.p.y = wheelY(SIT); q.pitch = SIT; const ty = -Math.atan2((q.p.z - pz) / dt, Math.max(0.2, q.v.x)); q.yaw += cl(ty - q.yaw, -dt * 0.5, dt * 0.5); if (d < 0.03) { q.st = 'fwd'; q.tt = 0; } return; }
    if (q.st === 'fwd') { q.tt += dt; if (q.tt > 3) q.prop = Math.max(0, q.prop - dt * 0.22); if (t > PUSH0 + (N - 1 - q.i) * 6.5) { q.st = 'push'; q.v.x = 0; } return; }
    if (q.st === 'push') { const [xa, za] = aft(q.i), d = q.p.x - xa, vm = Math.min(IS && q.p.z * IS + SPAN[q.type] > 0.9 && q.p.x > IA && q.p.x < IB + 1.1 ? Math.max(0.05, 0.12 * (q.p.x - IB)) : 0.27, Math.sqrt(2 * 0.03 * Math.max(0, d)) + 0.01); q.v.x += cl(-vm - q.v.x, -dt * 0.06, dt * 0.06); q.p.x += q.v.x * dt; const near = IS ? sm(IB + 1.95, IB + 0.55, q.p.x) * sm(IA - 1.5, IA - 0.4, q.p.x) : 0, side = IS || 1; let zt = mix(q.p.x > (IS ? IB + 0.55 : 0) ? fz : za, side * Math.min((za * side > 0 ? za : fz) * side, 0.12), za * side > 0 || fz * side > 0 ? near : 0) , pz = q.p.z; zt = mix(zt, za, sm(1.0, 0.1, d)); q.p.z += cl(zt - q.p.z, -dt * 0.12, dt * 0.12); const ty = -Math.atan2((q.p.z - pz) / dt, q.v.x || -0.01) ; let e = Math.atan2(Math.sin(ty + Math.PI), Math.cos(ty + Math.PI)); q.yaw += cl(cl(e, -0.35, 0.35) - q.yaw, -dt * 0.12, dt * 0.12); q.p.y = wheelY(SIT); if (d < 0.02) { q.st = 'aft'; q.v.x = 0; } return; }
    if (q.st === 'aft') { if (t > CYCLE - 26) q.prop = Math.min(1, q.prop + dt * 0.12); q.yaw += ((q.i % 2 ? 1 : -1) * 0.05 - q.yaw) * dt; const za = aft(q.i)[1]; q.p.z += cl(za - q.p.z, -dt * 0.08, dt * 0.08); }
  }
}
return { Ops, circuit, TD, PATTERN: PATT * DT, LAP, TAU0: 125, LAND, GAP, CYCLE, CAP0, STR0, PUSH0, HOMETIME, T0, STEP, N, aft, fwd };
}
const _a = V(0, 0, 0), _b = V(0, 0, 0), _c = V(0, 0, 0), _d = V(0, 0, 0), _e = V(0, 0, 0), _f = V(0, 0, 0);
