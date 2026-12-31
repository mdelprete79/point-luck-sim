// Point Luck: navigation around land. A* on the water grid (nav.png, one cell per pixel),
// with the path pulled tight to the turning points that line of sight needs.
// The page decodes the image; this module only sees { W, H, water: Uint8Array (0 = land, 1 = water within a few miles of land, 2 = open sea), step: degrees per cell }.
import { LON_W, LAT_N, lonE, gdist, gbear, gdest } from './geo.js';

export function createNav(NAV) {
  const navCell = p => { const c = Math.floor((lonE(p.lon) - LON_W) / NAV.step), r = Math.floor((LAT_N - p.lat) / NAV.step); return [Math.max(0, Math.min(NAV.W - 1, c)), Math.max(0, Math.min(NAV.H - 1, r))]; };
  const shut = new Uint8Array(NAV.W * NAV.H); // water closed for the path being found (see findPath)
  const navWater = (c, r) => c >= 0 && r >= 0 && c < NAV.W && r < NAV.H && NAV.water[r * NAV.W + c] > 0 && !shut[r * NAV.W + c];
  const cellLL = (c, r) => { let lon = LON_W + (c + 0.5) * NAV.step; if (lon > 180) lon -= 360; return { lat: LAT_N - (r + 0.5) * NAV.step, lon }; };
  // the points of a straight course, every four miles, as grid cells: f(cell) false stops it. The two ends are worked out once, each point between them from those
  const RAD = Math.PI / 180;
  function along(a, b, from, to, f) {
    const d = gdist(a, b), n = Math.max(1, Math.ceil(d / 4)), cv = p => [Math.cos(p.lat * RAD) * Math.cos(p.lon * RAD), Math.cos(p.lat * RAD) * Math.sin(p.lon * RAD), Math.sin(p.lat * RAD)], A = cv(a), B = cv(b), w = Math.acos(Math.max(-1, Math.min(1, A[0] * B[0] + A[1] * B[1] + A[2] * B[2]))), sw = Math.sin(w);
    for (let i = from; i < n + to; i++) { const t = i / n, k = sw > 1e-7 ? Math.sin((1 - t) * w) / sw : 1 - t, m = sw > 1e-7 ? Math.sin(t * w) / sw : t; let lon = Math.atan2(A[1] * k + B[1] * m, A[0] * k + B[0] * m) / RAD; if (lon < LON_W) lon += 360;
      const c = Math.max(0, Math.min(NAV.W - 1, Math.floor((lon - LON_W) / NAV.step))), r = Math.max(0, Math.min(NAV.H - 1, Math.floor((LAT_N - Math.asin(Math.max(-1, Math.min(1, A[2] * k + B[2] * m))) / RAD) / NAV.step))); if (f(r * NAV.W + c, d / n) === false) return false; }
    return true;
  }
  const wet = i => NAV.water[i] > 0 && !shut[i], clearPath = (a, b) => along(a, b, 1, 0, wet);
  // a fleet is miles across: water close to land costs three times as much, so a course keeps off the coast wherever there is room and still goes through a strait
  const COAST = 3, isCoast = i => NAV.water[i] === 1;
  const coastOn = (a, b, most = Infinity) => { let s = 0; along(a, b, 0, 1, (i, l) => { if (isCoast(i)) s += l; return s <= most; }); return s; }; // miles of a straight line that run close to land; no need to go on once past most
  // how many cells of water lie between here and the nearest land (up to SEA + 1)
  const SEA = 4, room = new Uint8Array(NAV.W * NAV.H).fill(SEA + 1); for (let i = 0; i < room.length; i++) if (!NAV.water[i]) room[i] = 0;
  for (let k = 1; k <= SEA; k++) for (let r = 0, i = 0; r < NAV.H; r++) for (let c = 0; c < NAV.W; c++, i++) if (room[i] === k - 1) for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) { const a = c + dc, b = r + dr, j = b * NAV.W + a; if (a >= 0 && b >= 0 && a < NAV.W && b < NAV.H && room[j] > k) room[j] = k; }
  /** sea room: where a force of many ships keeps station, patrols or waits, some thirty miles off any coast; among islands too close for that, the roomiest water near */
  function seaRoom(p) {
    const [c0, r0] = navCell(p), at = (c, r) => navWater(c, r) ? room[r * NAV.W + c] : 0; if (at(c0, r0) >= SEA) return p; let best = null, bs = 1e9;
    for (let dr = -9; dr <= 9; dr++) for (let dc = -9; dc <= 9; dc++) { const k = Math.min(SEA, at(c0 + dc, r0 + dr)); if (!k) continue; const q = cellLL(c0 + dc, r0 + dr), s = gdist(p, q) + (SEA - k) * 25; if (s < bs) { bs = s; best = q; } }
    return best || nearestWater(p);
  }
  /** the nearest open sea, clear of the coast: where a force waits, patrols or launches; where there is none near, the nearest water */
  function openWater(p) {
    const [c0, r0] = navCell(p), open = (c, r) => navWater(c, r) && !isCoast(r * NAV.W + c); if (open(c0, r0)) return p; let best = null, bd = 1e9;
    for (let k = 1; k < 8 && !best; k++) for (let dc = -k; dc <= k; dc++) for (let dr = -k; dr <= k; dr++) if (Math.max(Math.abs(dc), Math.abs(dr)) === k && open(c0 + dc, r0 + dr)) { const q = cellLL(c0 + dc, r0 + dr), d = gdist(p, q); if (d < bd) { bd = d; best = q; } }
    return best || nearestWater(p);
  }
  function nearestWater(p) {
    const [c0, r0] = navCell(p); if (navWater(c0, r0)) return p;
    for (let k = 1; k < 40; k++) for (let dc = -k; dc <= k; dc++) for (const dr of [-k, k]) { if (navWater(c0 + dc, r0 + dr)) return cellLL(c0 + dc, r0 + dr); if (navWater(c0 + dr, r0 + dc)) return cellLL(c0 + dr, r0 + dc); }
    return p;
  }
  const _hk = new Float32Array(NAV.W * NAV.H * 4), _hv = new Int32Array(NAV.W * NAV.H * 4), _g = new Float32Array(NAV.W * NAV.H), _from = new Int32Array(NAV.W * NAV.H), _seen = new Uint32Array(NAV.W * NAV.H), _done = new Uint32Array(NAV.W * NAV.H); let _gen = 0;
  // keep: places to pass no nearer than r miles, [{ lat, lon, r }], as if they were land: less where the start or the goal is itself nearer. Where that leaves no way through, the way without them
  function findPath(a, b, keep) {
    let best = seek(a, b, 400000) || [b]; if (!keep?.length) return best;
    // only the places the way really comes too near are closed, and it is looked for again, a few times at most
    const K = keep.map(k => ({ ...k, r: Math.min(k.r, gdist(k, a) - 3, gdist(k, b) - 3) })).filter(k => k.r >= 8), set = [];
    const near = (k, p, q) => { const L = gdist(p, q), d = gdist(p, k); if (d - L > k.r) return false; const u = (gbear(p, k) - gbear(p, q)) * Math.PI / 180, x = Math.max(0, Math.min(L, d * Math.cos(u))); return gdist(gdest(p, gbear(p, q), x), k) < k.r - 3; };
    try { for (let n = 0; n < 5; n++) {
      const hit = K.filter(k => !k.on && best.some((q, i) => near(k, i ? best[i - 1] : a, q))); if (!hit.length) break;
      for (const k of hit) { k.on = true; const [c0, r0] = navCell(k), h = Math.ceil(k.r / 60 / NAV.step), w = Math.ceil(h / Math.cos(k.lat * Math.PI / 180));
        for (let dr = -h; dr <= h; dr++) for (let dc = -w; dc <= w; dc++) { const c = c0 + dc, q = r0 + dr, i = q * NAV.W + c; if (c < 0 || q < 0 || c >= NAV.W || q >= NAV.H || shut[i] || gdist(k, cellLL(c, q)) > k.r) continue; shut[i] = 1; set.push(i); } }
      const p = seek(a, b, 40000); if (!p) break; best = p;
    } } finally { for (const i of set) shut[i] = 0; }
    return best;
  }
  function seek(a, b, most) {
    a = nearestWater(a); b = nearestWater(b);
    if (clearPath(a, b) && !coastOn(a, b)) return [b];
    const W = NAV.W, [sc, sr] = navCell(a), [ec, er] = navCell(b), start = sr * W + sc, goal = er * W + ec;
    _gen++; let hn = 0; const HK = _hk, HV = _hv;
    const push = (i, f) => { let k = hn++; HK[k] = f; HV[k] = i; while (k > 0) { const p = (k - 1) >> 1; if (HK[p] <= HK[k]) break; const tk = HK[p], tv = HV[p]; HK[p] = HK[k]; HV[p] = HV[k]; HK[k] = tk; HV[k] = tv; k = p; } };
    const pop = () => { const top = HV[0]; hn--; if (hn > 0) { HK[0] = HK[hn]; HV[0] = HV[hn]; let k = 0; for (;;) { const l = 2 * k + 1, r2 = l + 1; let m = k; if (l < hn && HK[l] < HK[m]) m = l; if (r2 < hn && HK[r2] < HK[m]) m = r2; if (m === k) break; const tk = HK[m], tv = HV[m]; HK[m] = HK[k]; HV[m] = HV[k]; HK[k] = tk; HV[k] = tv; k = m; } } return top; };
    const hx = i => { const dc = Math.abs(i % W - ec), dr = Math.abs(((i / W) | 0) - er); return Math.max(dc, dr) + 0.414 * Math.min(dc, dr); };
    _seen[start] = _gen; _g[start] = 0; _from[start] = -1; push(start, hx(start)); let found = false, guard = 0;
    while (hn > 0 && guard++ < most) {
      const i = pop(); if (i === goal) { found = true; break; } if (_done[i] === _gen) continue; _done[i] = _gen; // each cell once
      const c = i % W, r = (i / W) | 0;
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        if (!dc && !dr) continue; const nc = c + dc, nr = r + dr; if (!navWater(nc, nr)) continue;
        if (dc && dr && (!navWater(c + dc, r) || !navWater(c, r + dr))) continue;
        const j = nr * W + nc, g = _g[i] + (dc && dr ? 1.414 : 1) * (isCoast(j) ? COAST : 1);
        if (_done[j] !== _gen && (_seen[j] !== _gen || g < _g[j])) { _seen[j] = _gen; _g[j] = g; _from[j] = i; push(j, g + 1.25 * hx(j)); }
      }
    }
    if (!found) return null;
    const cells = []; for (let i = goal; i !== -1; i = _from[i]) cells.push(i); cells.reverse();
    // pull the string: keep only the turning points that line of sight needs, and cut no corner closer to land than the way itself goes
    const near = [0]; for (let i = 1; i < cells.length; i++) near.push(near[i - 1] + (isCoast(cells[i]) ? gdist(cellLL(cells[i] % W, (cells[i] / W) | 0), cellLL(cells[i - 1] % W, (cells[i - 1] / W) | 0)) : 0));
    const pts = cells.map(i => cellLL(i % W, (i / W) | 0)); const out = []; let k = 0;
    while (k < pts.length - 1) { let j = pts.length - 1; while (j > k + 1 && !(coastOn(pts[k], pts.at(j), near[j] - near[k] + 4) <= near[j] - near[k] + 4 && clearPath(pts[k], pts.at(j)))) j--; out.push(pts.at(j)); k = j; }
    out[out.length - 1] = b; return out;
  }

  return { navCell, navWater, cellLL, clearPath, nearestWater, openWater, seaRoom, findPath };
}
