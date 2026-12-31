// Point Luck: geography shared by the simulation and the renderer.
// Great-circle math in nautical miles, compass words, and the Mercator projection constants of the chart.
// Pure functions only: no THREE, no DOM.

/* ---------------- the chart's projection (the renderer builds world coordinates from these) ---------------- */
export const R = 2000 / (120 * Math.PI / 180), LONC = 169, LON_W = 95, LON_E = 243, LAT_S = -45, LAT_N = 60;
export const mer = lat => Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360));
export const lonE = l => l < 0 ? l + 360 : l;
export const rad = d => d * Math.PI / 180, deg = r => r * 180 / Math.PI;

/* ---------------- great circles, nautical miles ---------------- */
export const NMR = 3440.065;
export function gdist(a, b) { const p1 = rad(a.lat), p2 = rad(b.lat), dp = p2 - p1, dl = rad(b.lon - a.lon); const h = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2; return 2 * NMR * Math.asin(Math.min(1, Math.sqrt(h))); }
export function gbear(a, b) { const p1 = rad(a.lat), p2 = rad(b.lat), dl = rad(b.lon - a.lon); return (deg(Math.atan2(Math.sin(dl) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl))) + 360) % 360; }
export function gdest(a, brg, nm) { const d = nm / NMR, b = rad(brg), p1 = rad(a.lat), l1 = rad(a.lon); const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(b)); const l2 = l1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2)); let lon = deg(l2); lon = ((lon + 540) % 360) - 180; return { lat: deg(p2), lon }; }
export const upn = lat => R * rad(1 / 60) / Math.cos(rad(lat)); // world units per nautical mile at latitude

/* ---------------- words ---------------- */
export const COMPASS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
export const compass = b => COMPASS[Math.round(b / 45) % 8];
// "a, b and c" (oxford: "a, b, and c")
export const andList = (a, oxford = false) => a.length > 1 ? a.slice(0, -1).join(', ') + (oxford && a.length > 2 ? ',' : '') + ' and ' + a.at(-1) : a[0] || '';

/* ---------------- the day and a strike's flight ---------------- */
export const DAWN = 5.6, DUSK = 18.9; // local solar hours of first and last light for flying
export const flightH = d => 2 * d / 140 + 0.6; // hours out to a target d nm away, attack and back at 140 knots

/* ---------------- seeded randomness (mulberry32): a seed makes a run repeatable ---------------- */
export function makeRng(seed) {
  let s = seed >>> 0;
  const rnd = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  rnd.state = () => s; rnd.setState = v => { s = v >>> 0; };
  return rnd;
}
