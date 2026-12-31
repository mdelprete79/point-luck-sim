// Point Luck: everything that moves when forces are sent, travel and arrive: one function an event, called by ui/bases.js with nothing else to decide. A counter hops from its pile to Pearl Harbor,
// goes to the base along a dashed line by the game's clock, and is tucked in under the shield, which bumps; when the colour changes, the new chevron is stamped in with one brass ring. Transforms and
// opacity only, nothing loops; with reduced motion all of it is instant.
import * as THREE from 'three';
import { toW, camera } from '../view/chart.js';
import { bVis, labelsEl } from '../view/pieces.js';
import { sym } from './forces.js';

const RM = matchMedia('(prefers-reduced-motion: reduce)'), D = ms => RM.matches ? 1 : ms, THUD = 'cubic-bezier(.5,0,.8,.4)', mid = e => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; };
const mk = (cls, h = '') => { const e = document.createElement('span'); e.className = cls; e.innerHTML = h; return e; }, v = new THREE.Vector3();
/** a place on the chart, on the screen; null when it is behind the eye */
const at = w => { v.set(w.x, 0, w.z).project(camera); return v.z > 1 ? null : [(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight]; };
let hopT = 0;
/** a counter in the air from one point of the screen to another */
function hop(k, a, z) {
  if (RM.matches || !a) return; const e = mk('fly', `<span class="pc">${sym(k)}</span>`), t = { duration: 380, easing: 'cubic-bezier(.3,.6,.4,1)', fill: 'forwards' }, far = Math.min(46, 20 + Math.hypot(z[0] - a[0], z[1] - a[1]) / 8); document.body.append(e); hopT = performance.now();
  e.animate([{ transform: `translate(${a[0] - 22}px,${a[1] - 22}px)` }, { transform: `translate(${z[0] - 22}px,${z[1] - 22}px) scale(.64)` }], t).onfinish = () => e.remove();
  e.firstChild.animate([{ transform: 'none' }, { transform: `translateY(${-far}px)`, easing: 'ease-in' }, { transform: 'none' }], { duration: 380, easing: 'ease-out' });
}
const trips = new Map(); // id -> { el, line, u, a, z: ends in the chart's own units }
export const fx = {
  /** o: { base, k, from: its pile } */
  send(o) { const p = at(toW(bVis.pearl.b.lat, bVis.pearl.b.lon)) || [innerWidth, 70]; hop(o.k, o.from && mid(o.from), [Math.max(14, Math.min(innerWidth - 14, p[0])), Math.max(70, Math.min(innerHeight - 14, p[1]))]); },
  /** something was there and is here now: the shield bumps */
  arrive(el) { el.querySelector('.shd')?.animate([{ transform: 'none' }, { transform: 'scale(1.18)', offset: .45 }, { transform: 'none' }], { duration: D(320), delay: D(160), easing: 'ease-out' }); },
  /** a new colour; upwards the new chevron comes down and one ring goes out, downwards the colour only fades over */
  level(el, from, to) {
    const s = el.querySelector('.shd'); if (!s) return; const c = l => getComputedStyle(document.documentElement).getPropertyValue(['--weak', '--thin', '--strong'][l]); s.querySelector('.f').animate([{ fill: c(from) }, { fill: c(to) }], { duration: D(260) });
    if (to < from) return; s.querySelector('.c' + (to + 1)).animate([{ transform: 'scale(2.4)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: D(200), delay: D(260), easing: THUD, fill: 'backwards' });
    const r = mk('ringfx'); el.append(r); r.animate([{ transform: 'scale(.5)', opacity: .9 }, { transform: 'scale(2)', opacity: 0 }], { duration: D(460), delay: D(440), easing: 'ease-out' }).onfinish = () => r.remove();
  },
  /** a number that has changed comes up into its place */
  roll(e) { e.animate([{ transform: 'translateY(55%)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: D(160), easing: 'ease-out' }); },
  /** nothing there to send */
  shake(e) { e?.animate([{ transform: 'translateX(-3px)' }, { transform: 'translateX(3px)' }, { transform: 'translateX(-2px)' }, { transform: 'none' }], { duration: D(200) }); },
  /** every frame: the counters on their way (L from onTheWay in ui/forces.js), each with its line, where they are by the game's clock (T, minutes) */
  travel(L, T) {
    const live = new Set(L.map(u => u.id)); for (const [id, t] of trips) if (!live.has(id)) { trips.delete(id); t.line.remove(); if (T >= t.u.eta - 1 && !RM.matches) t.el.firstChild.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.3)' }], { duration: 200, easing: 'ease-in' }).onfinish = () => t.el.remove(); else t.el.remove(); }
    for (const u of L) {
      let t = trips.get(u.id); if (!t) { t = { u, el: mk('trv', `<span class="pc mini">${sym(u.k)}</span>`), line: mk('ln'), a: toW(u.from.lat, u.from.lon), z: toW(u.to.lat, u.to.lon) }; if (performance.now() - hopT < 700) for (const e of [t.el, t.line]) e.classList.add('late'); trips.set(u.id, t); labelsEl.prepend(t.line, t.el); }
      const q = Math.max(0, Math.min(1, (T - u.t0) / Math.max(1, u.eta - u.t0))), a = at(t.a), z = at(t.z), m = at({ x: t.a.x + (t.z.x - t.a.x) * q, z: t.a.z + (t.z.z - t.a.z) * q }), on = a && z && m; t.el.style.display = t.line.style.display = on ? '' : 'none'; if (!on) continue;
      t.el.style.transform = `translate(${m[0].toFixed(1)}px,${m[1].toFixed(1)}px)`; const dx = z[0] - a[0], dy = z[1] - a[1]; t.line.style.width = Math.hypot(dx, dy).toFixed(1) + 'px'; t.line.style.transform = `translate(${a[0].toFixed(1)}px,${a[1].toFixed(1)}px) rotate(${Math.atan2(dy, dx).toFixed(4)}rad)`;
    }
  },
};
