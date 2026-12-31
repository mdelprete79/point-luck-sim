// Point Luck: the page's clock. Runs the engine at the chosen speed and pauses for questions. The speed changes only when a button
// is pressed, when you come in close (it slows once, and stays there), or when something urgent happens (it slows, never speeds up).
import * as E from '../sim/engine.js';
import { $, S, SPEEDS, SPEED_TXT } from './state.js';
import { glog } from './log.js';

let cut = false; function step(total, force) { cut = false; E.step(total, force ? () => false : () => S.speedIdx === 0 || cut); }
function setSpeed(i) { if (i !== S.speedIdx) glog('speed', { to: SPEED_TXT[i] || 'paused' }); S.speedIdx = i; if (!i) S.rate = 0; if (i) gear = i; for (const b of document.querySelectorAll('#speed button')) { b.classList.toggle('on', +b.dataset.s === i); b.classList.toggle('cur', +b.dataset.s === gear); } }
let gear = 3; // the speed a narrow bar shows, paused or not
const slowTo = i => { if (S.speedIdx > i) { setSpeed(i); return true; } return false; };
/** the same, at once: no sliding down, and the rest of this frame's time is let go. For what would be half over by then (a launch) */
const brake = i => { if (!slowTo(i)) return false; S.rate = Math.min(S.rate, SPEEDS[i]); return cut = true; };
// the rate the clock really runs at slides to the chosen speed over a second or so, so nothing lurches
// while a commander is thinking over the Admiral's words it runs at no more than 1x; a speed button pressed meanwhile is obeyed
function easeRate(dt) { const want = S.asking ? Math.min(SPEEDS[S.speedIdx], SPEEDS[1]) : SPEEDS[S.speedIdx]; if (!want) return S.rate = 0; const from = Math.max(S.rate, Math.min(want, 1 / 60)), k = Math.min(1, dt * 3.2), r = Math.exp(Math.log(from) + (Math.log(want) - Math.log(from)) * k); return S.rate = Math.abs(r / want - 1) < 0.02 ? want : r; }
for (const b of document.querySelectorAll('#speed button')) b.onclick = () => { S.asking = false; const i = +b.dataset.s; if (!i || !NARROW.matches || S.speedIdx !== i) return setSpeed(i); const j = i % 4 + 1; setSpeed(j); S.hint?.(`${SPEED_TXT[j][0].toUpperCase()}${SPEED_TXT[j].slice(1)}`, 2000); };
// a narrow bar has one key for the speed: the speed it is running at, a tap goes to the next, and the hint line says which. The radio's keys move into the bar there, and the sound's, on a phone, to the radio
const NARROW = matchMedia('(max-width:760px)'), PHONE = matchMedia('(max-width:479px)');
function fit() { const n = NARROW.matches; (n ? $('#hud') : document.body).append($('#opener')); if (PHONE.matches) $('#panel header').insertBefore($('#snd'), $('#all')); else $('#hud').insertBefore($('#snd'), $('#bases')); }
if ($('#hud')) { fit(); NARROW.addEventListener('change', fit); PHONE.addEventListener('change', fit); }
document.addEventListener('visibilitychange', () => { if (document.hidden) setSpeed(0); });
export { step, setSpeed, slowTo, brake, easeRate };
