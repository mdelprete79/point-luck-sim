// Point Luck: a carrier too badly hit to keep up. The combat model says how she was hurt (combat.js); this says what it means for the hours that
// follow: how fast she can go, minute by minute, which her whole force must hold to while she is saved, and, when she is lost, who stays behind with her.
// The close-up view plays her hours from the same record (view/wound.js). Plain data, no dice of the war's own: a hash of her name and the time.
export const KN = { saved: [[0, 28], [4, 21], [9, 6], [12, 0], [70, 0], [78, 5], [92, 12], [112, 19]], towed: [[0, 28], [5, 15], [22, 13], [34, 5], [39, 0], [135, 0], [175, 5], [245, 5], [265, 9], [400, 10], [430, 16]], slowed: [[0, 28], [5, 17], [12, 11], [50, 12], [90, 16], [130, 20]] };
export const LAST = { slowed: 150, saved: 150, towed: 440, lost: 235, burnt: 235, quick: 100 }; // minutes, before the stretch
export const WRECKED = 280;           // minutes a lost carrier's group is kept, at most
const hash = (s, n) => { let h = 7 + n * 977; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); return ((h ^ h >>> 15) >>> 0) / 4294967296; };
export const keys = (K, m) => { if (m <= K[0][0]) return K[0][1]; for (let i = 1; i < K.length; i++) if (m < K[i][0]) { const k = (m - K[i - 1][0]) / (K[i][0] - K[i - 1][0]); return K[i - 1][1] + (K[i][1] - K[i - 1][1]) * k * k * (3 - 2 * k); } return K[K.length - 1][1]; };
const light = k => /CV[LE]/.test(k.type || '');
const on = (k, T) => !!k.wound && k.dmg === 1 && KN[k.wound.k] && (T - k.wound.t) / k.wound.f <= LAST[k.wound.k];
/** what the last hit of an attack has left her with. k: the carrier; h: her entry in the attack's result; o: her force. Most hurt carriers of 1942 kept some way
 *  on or raised steam again within an hour or two; a tow was the last resort (Hornet, Yorktown, Saratoga once), and no force ever had two going at a time */
export function woundOf(k, h, T, o) {
  const id = k.n + Math.round(T), was = on(k, T) ? k.wound : null, v0 = was ? Math.round(Math.min(28, knots(was, T))) : 28, x = hash(id, 3), pts = k.hits || 0, bad = pts >= 7 || h.torps >= 3; let kind = null;
  if (k.dmg >= 2) kind = h.quick || h.torps >= 4 || (light(k) && h.torps >= 2) ? 'quick' : k.torp ? 'lost' : 'burnt';
  else if (k.dmg === 1) {
    const tug = (o.shipsArr || []).some(s => /^C[AL]$|^BB/.test(s.type) && !s.sunk) && !(o.carriers || []).some(c => c !== k && c.n !== k.n && c.wound?.k === 'towed' && on(c, T));
    if (was?.k === 'towed' || (k.crippled && k.torp && tug && x < (bad ? 0.5 : 0.3))) kind = 'towed';
    else if (k.crippled) kind = bad || x < 0.65 ? 'saved' : 'slowed';
    else if (pts >= 3) kind = x < 0.45 ? 'saved' : 'slowed';
    else if (k.torp) kind = x < 0.25 ? 'saved' : x < 0.65 ? 'slowed' : null;
    if (kind === 'slowed' && v0 < 8) kind = 'saved'; // she had stopped already
  }
  return kind && { k: kind, t: T, f: 0.8 + 0.35 * hash(id, 1), side: hash(id, 2) < 0.5 ? 1 : -1, v0 };
}
/** her speed by the minute, from what she was making when she was struck: a ship already stopped does not start again because she is hit */
export function speeds(w, K = KN[w.k]) { const v = w.v0 ?? 28; if (v >= 28) return K; let i = 0; while (i + 1 < K.length && K[i + 1][1] < K[i][1]) i++; return K.map((x, j) => j <= i ? [x[0], Math.min(x[1], v), ...x.slice(2)] : x); }
/** the best speed she can make, in knots; 99 when nothing holds her back */
export const knots = (w, T) => { if (!w || !KN[w.k]) return 99; const m = (T - w.t) / w.f; return m > LAST[w.k] ? 99 : m < 0 ? w.v0 ?? 28 : keys(speeds(w), m); };
/** the fire of a hit that did not stop her flying: high for some twenty minutes, then thinning, out in two hours. m: minutes since */
export const lightFire = m => { if (m < 0) return 0; const k = Math.max(0, Math.min(1, (m - 20) / 110)); return Math.min(1, m * 3) * (1 - k * k * (3 - 2 * k)); };
/** what an attack will do to a force's carriers, by name: the attack is worked out before it begins, so the ships' tracks can be true to it */
export function foresee(b, o) {
  const out = {}, cs = (o.carriers || []).map(k => ({ ...k })), f = { shipsArr: o.shipsArr, carriers: cs };
  for (const e of b.ev.slice(b.ei)) { if (e.k !== 'hit' || !e.last) continue; const h = b.r.hits[e.h], k = h.carrier && cs.find(k => k.n === h.key.n); if (!k || !h.after) continue; Object.assign(k, { dmg: Math.max(k.dmg || 0, h.after.dmg), hits: h.after.hits, torp: !!k.torp || h.after.torp, crippled: h.after.crippled }); const w = woundOf(k, h, e.t, f); if (w) out[k.n] = k.wound = w; }
  return out;
}
/** what a force can make good: it stays with a carrier that is being saved (never quite nought: a drifting ship makes a knot) */
export const holdKn = (o, T) => { let v = 99; if (!o.inPort) for (const k of o.carriers || []) if (k.wound && k.dmg === 1) v = Math.min(v, Math.max(1, knots(k.wound, T))); return v; };
/** who would stay with the carriers that hold a force back, if the rest went on: { hurt, picks: [{ s, n }], H: hours before the slowest is her own ship again, kn: what she
 *  makes meanwhile }. A few destroyers and, where there are cruisers to spare, one of them (a tow needs her); null when nobody is held back or there are not ships enough for both */
export function partyOf(o, T, wrecks = []) {
  const cs = o.carriers || [], hurt = cs.filter(k => on(k, T) && knots(k.wound, T) < 18), sound = cs.filter(k => k.dmg < 1); if (o.inPort || !hurt.length || !sound.length) return null;
  const H = Math.max(...hurt.map(k => (k.wound.t + LAST[k.wound.k] * k.wound.f - T) / 60)); if (H < 0.75) return null;
  const lent = wrecks.filter(x => x.of === o.id && T - x.t < 240).flatMap(x => x.with), free = s => (s.count || 1) - lent.filter(q => q.name === s.name).length, up = (o.shipsArr || []).filter(s => !s.sunk && (/^CV/.test(s.type) || free(s) > 0)), sum = l => l.reduce((a, s) => a + free(s), 0), dd = up.filter(s => s.type === 'DD'), ca = up.filter(s => s.type === 'CA' || s.type === 'CL'), nd = sum(dd), nc = sum(ca), want = Math.min(4, Math.floor(nd / 2), 1 + Math.ceil(nd * 0.25)); if (want < 1 || nd - want < 2) return null;
  const picks = cs.filter(k => hurt.includes(k)).map(k => up.find(s => s.name === k.n && /^CV/.test(s.type))).filter(Boolean).map(s => ({ s, n: 1 })), take = (l, n) => { for (const s of l.slice().reverse()) { if (n <= 0) break; const m = Math.min(n, free(s)); picks.push({ s, n: m }); n -= m; } }; // the last of the list: the ships named first are the flagship's own
  take(dd, want); if (nc > 2 || (nc > 1 && hurt.some(k => k.wound.k === 'towed'))) take(ca, 1);
  return { hurt, sound: sound.length, picks, n: want, H, kn: Math.max(1, holdKn(o, T)) };
}
/** a carrier that will not be saved: she drops out of the force, and a few of its escorts stay with her to the end */
export function wreckOf(k, w, o, side, T, others) {
  const busy = new Set(others.filter(x => x.of === o.id && T - x.t < 240).flatMap(x => x.with.map(q => `${q.name}/${q.j}`))), all = (o.shipsArr || []).filter(s => !s.sunk).flatMap(s => Array.from({ length: s.count ?? 1 }, (_, j) => ({ name: s.name, type: s.type, class: s.class, j }))).filter(q => !busy.has(`${q.name}/${q.j}`));
  const dd = all.filter(q => q.type === 'DD'), ca = all.filter(q => q.type === 'CA' || q.type === 'CL'), n = Math.min(4, Math.ceil(dd.length * 0.5)); // the last of the list first: the ships named first are the flagship's own
  return { id: `${o.id}~${k.n}`, of: o.id, side, n: k.n, type: k.type, cls: k.cls, w, t: w.t, struckAt: k.struckAt || [], deckAt: k.deckAt || null, lat: o.lat, lon: o.lon, hdg: o.hdg ?? 90, with: [...dd.slice(dd.length - n), ...(ca.length > 1 ? ca.slice(-1) : [])] };
}
