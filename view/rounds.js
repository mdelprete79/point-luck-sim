// Point Luck: things that go to and fro all day: a boat between a ship and the landing, a lorry between a crater and a heap of earth, a ship in from
// the sea. A smooth track, the places along it where one stops, and where one is at any second. From the clock alone; metres and seconds.
import * as THREE from 'three';
/** pts: [[x, z], ...]; returns { len, at(s) → [x, z, heading] } */
export function route(pts, closed = false) { const c = new THREE.CatmullRomCurve3(pts.map(([x, z]) => new THREE.Vector3(x, 0, z)), closed, 'centripetal'); c.arcLengthDivisions = pts.length * 24; const len = c.getLength(), n = Math.max(8, Math.min(900, Math.round(len / 5))), P = c.getSpacedPoints(n).map(p => [p.x, p.z]);
  const pos = s => { let u = s / len * n; if (closed) u = ((u % n) + n) % n; else u = Math.max(0, Math.min(n - 1e-6, u)); const i = Math.floor(u), a = P[i], b = P[i + 1], f = u - i; return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]; };
  return { len, pts: P, near(x, z) { let m = 1e18, k = 0; P.forEach((p, i) => { const d = (p[0] - x) ** 2 + (p[1] - z) ** 2; if (d < m) { m = d; k = i; } }); return k / n * len; },
    at(s, reach = 4) { const a = pos(closed ? s - reach : Math.max(0, s - reach)), b = pos(closed ? s + reach : Math.min(len, s + reach)), p = pos(s); return [p[0], p[1], Math.atan2(b[1] - a[1], b[0] - a[0])]; } }; }
/** a stretch of l metres from standstill to standstill: v the speed under way, r how many seconds she takes to gather it and to lose it */
export function leg(l, v, r) { const w = Math.min(v, l / r), time = l / w + r; return { time, d: t => t <= 0 ? 0 : t >= time ? l : t < r ? w * t * t / (2 * r) : t > time - r ? l - w * (time - t) ** 2 / (2 * r) : w * (t - r / 2), v: t => t <= 0 || t >= time ? 0 : w * Math.min(1, t / r, (time - t) / r) }; }
/** round a closed track for ever: stops: [[where along it, how long]], the first at the start. at(t) → { s, v, stop: which one she lies at, or -1 } */
export function rounds(R, stops, v, r) { const L = stops.map((q, i) => { const e = i + 1 < stops.length ? stops[i + 1][0] : R.len; return { s: q[0], wait: q[1], leg: leg(e - q[0], v, r) }; }), period = L.reduce((a, q) => a + q.wait + q.leg.time, 0);
  return { R, period, at(t) { t = ((t % period) + period) % period; for (let i = 0; i < L.length; i++) { const q = L[i]; if (t < q.wait) return { s: q.s, v: 0, stop: i }; t -= q.wait; if (t < q.leg.time) return { s: q.s + q.leg.d(t), v: q.leg.v(t), stop: -1 }; t -= q.leg.time; } return { s: 0, v: 0, stop: 0 }; } }; }
