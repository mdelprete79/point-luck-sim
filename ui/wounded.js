// The wounded carrier prototype: one hit carrier, three ways it can go, and a slider through the hours. Loaded only by its own page
// (<meta name="tp-test" content="wounded">, or ?wounded). The war itself is kept out of it: the force is held where it is and the messages are put away.
import * as E from '../sim/engine.js';
import { S } from './state.js';
import { setSpeed } from './clock.js';
import { STORIES, wounds, sayAt } from '../view/wound.js';
import { fleetObjs } from '../view/fleet.js';
import { go } from '../view/look.js';
import { camera, controls, toW } from '../view/chart.js';
const u = E.US.find(x => x.id === 'tf8'), at = { lat: u.lat, lon: u.lon }, NAME = 'Yorktown', W = wounds.tf8 = { story: 'saved', name: NAME, t0: E.T * 60 - 60 };
document.body.classList.add('wounded'); const css = document.createElement('style'); css.textContent = `
body.wounded :is(#panel,#opener,#sig,#hint,#date){display:none!important}
#tale{position:fixed;right:12px;top:12px;width:min(430px,calc(100vw - 24px));box-sizing:border-box;padding:12px 14px;border-radius:14px;background:rgba(16,22,26,.82);backdrop-filter:blur(8px);color:var(--paper);box-shadow:0 4px 18px rgba(0,0,0,.35);z-index:5;font:500 14px/1.45 Inter,sans-serif}
#tale .r{display:flex;gap:6px;margin-bottom:10px} #tale .r button{flex:1;min-height:40px;padding:6px 8px;border:0;border-radius:9px;background:rgba(255,255,255,.1);color:inherit;font:600 13px Inter,sans-serif;cursor:pointer} #tale .r button.on{background:#c9a35b;color:#1a1c1a}
#tale button:focus-visible,#tale input:focus-visible{outline:2px solid #fff;outline-offset:2px}
#tale input{width:100%;margin:0;height:28px;accent-color:#c9a35b;cursor:pointer} #tale .t{display:flex;justify-content:space-between;font-variant-numeric:tabular-nums;font-size:12.5px;opacity:.8;margin-top:2px} #tale p{margin:6px 0 0;min-height:2.9em}
@media (max-width:759px){#tale{left:8px;right:auto;top:104px;width:calc(100vw - 16px)}}`; document.head.append(css);
const el = document.createElement('div'); el.id = 'tale'; el.innerHTML = `<div class="r">${Object.entries(STORIES).map(([k, s]) => `<button data-k="${k}">${s.name}</button>`).join('')}</div><input type="range" min="0" step="10" aria-label="Time since she was hit"><div class="t"><span></span><span></span></div><p></p>`; document.body.append(el);
const bar = el.querySelector('input'), [now, end] = el.querySelectorAll('.t span'), say = el.querySelector('p'), hm = m => `${Math.floor(m / 60)}:${String(Math.floor(m % 60)).padStart(2, '0')}`, time = () => E.T * 60 - W.t0;
const seek = s => { W.t0 = E.T * 60 - s; }, her = () => fleetObjs.tf8?.ships.find(s => s.name === NAME);
const look = d => go({ k: 'ship', id: 'tf8', ship: ((s) => s && `${s.name}/${s.j}/${s.src?.type || s.cv}`)(her()) }, d);
function tell(k) { W.story = k; seek(60); for (const b of el.querySelectorAll('.r button')) { const on = b.dataset.k === k; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); } bar.max = STORIES[k].end * 60; end.textContent = `${hm(STORIES[k].end)} hours`; }
el.querySelector('.r').onclick = ev => { const k = ev.target.dataset.k; if (k) { tell(k); if (!S.speedIdx) setSpeed(2); } }; bar.oninput = () => seek(+bar.value);
tell('saved'); const p0 = toW(at.lat, at.lon); controls.target.copy(p0); camera.position.copy(p0).add({ x: 0.35, y: 0.3, z: 0.5 }); controls.update();
let started = 0; (function tick() { requestAnimationFrame(tick); u.lat = at.lat; u.lon = at.lon; const st = STORIES[W.story]; let t = time(); if (t >= st.end * 60) { seek(st.end * 60); t = st.end * 60; if (S.speedIdx) setSpeed(0); }
  if (!started && window.__g?.close().state === 'on' && her()?.hist) { started = 1; look(62); setSpeed(2); }
  if (document.activeElement !== bar || !bar.matches(':active')) bar.value = t; now.textContent = `${hm(t / 60)} after the hit`; const tx = sayAt(st, t / 60)[2]; if (say.textContent !== tx) say.textContent = tx; })();
window.__w = { W, seek, tell, look, her, time };
