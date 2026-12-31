// The planes on the deck of a carrier that has been knocked out: who was wrecked, who burns, who only stands there. Pure: from the time, the place of each bomb (`sites` in view/fx.js: the hole, the
// flames and the smoke are there) and where each plane stood. What is kept with the ship is `held`: { th: when she was struck, now: last looked at, L: the planes }, so that a second bomb changes only what it reaches.
// INFERRED: how far a fire reaches along a deck (about 15 m from the edge of the hole) and how long a plane burns (three to seven minutes). On average as many are lost as the engine takes off her (P.dmg.lostAboard)
import { sites, burning } from './fx.js';
const cl = (x, a, b) => Math.max(a, Math.min(b, x)), sm = (x, a, b) => { const t = cl((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }, hh = (a, b = 0) => { const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return x - Math.floor(x); };
/** the planes as they stood: whoever was rolling stops where she is, whoever was on a lift is below; a strike already starting is not held (armed) */
export const hold = (deck, rest) => deck.filter(q => !q.armed && q.y > -.35).map(q => ({ ...q, y: 0, pitch: 1, mode: q.mode === 'roll' ? rest : q.mode, lit: null, out: null }));
/** who has been reached by now. s: the ship, with her fires */
export function burnDeck(W, s, now) { const [N, H] = burning(s); for (const [i, p] of sites(s).slice(0, N).entries()) { const t0 = Math.max(W.th, s.hits?.[i] ?? s.lit ?? W.th); if (t0 > now) continue; const r = (.95 + p[2] * .7) * H;
    for (const [j, q] of W.L.entries()) { const m = Math.hypot(Math.max(0, Math.abs(q.x - p[0]) - .35) / (1.3 * r), Math.max(0, Math.abs(q.z - p[1]) - .3) / r); if (m > 1.25) continue; const hit = m < .5, t = Math.max(W.now, t0 + (hit ? 0 : (m - .5) * 420 * (.6 + .8 * hh(j, 3)))); if (!hit && s.wd && s.wd.fire(i, t) < .15) continue;
      if (q.lit == null || t < q.lit) q.lit = t; const out = hit ? t : q.lit + 170 + 240 * hh(j, 5); if (q.out == null || out < q.out) q.out = out; } } W.now = now; }
/** how plane i stands now: { wreck, fire, y, z }, or null when she is gone. The burnt ones go over the side when the fires are out, the sound ones below, hours later; on a ship lying far over (lean) everything slides to the low side and off */
export function fateOf(q, i, W, now, lean, dw) { const h = (now - W.th) / 3600, burnt = q.out != null && now >= q.out; if (h > (q.lit != null ? 3 + 4 * hh(i, 7) : 10 + 12 * hh(i, 7))) return null;
  const a = Math.abs(lean) - (.42 + .14 * hh(i, 9)), z = a > 0 ? Math.sign(lean) * a * 70 : 0, off = Math.abs(q.z + z) - dw; if (off > .9) return null;
  return { wreck: burnt, fire: q.lit == null || now < q.lit ? 0 : sm(now, q.lit, q.lit + 25) * (burnt ? 1 - .75 * sm(now, q.out, q.out + 240) : 1) * (1 - sm(now, q.lit + 900, q.lit + 2400)), z, y: off > 0 ? -1.8 * off : 0 }; }
