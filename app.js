// Point Luck: the page. Wires the engine's hooks to the chat and the chart, saves the campaign, opens the game.
// The modules: ui/state (shared state), ui/boot (data, saved game, the engine), ui/log (playtest log), view/chart (renderer,
// map shaders, tiles, camera), view/pieces (blocks, counters, labels, lines), view/fleet (ship miniatures), ui/clock,
// ui/chat (threads, composer, brainCtx), view/frame (the frame loop and interaction).
import * as E from './sim/engine.js';
import { T, US, JP, BASE, BASES, CMDRS, contacts, strikes, news, priorities, when, considerStrike, setOrder, hypoEstimates, findPath, clearPath } from './sim/engine.js';
import { gdist } from './sim/geo.js';
import { Q, $, S, WOUNDED, SAVE_KEY } from './ui/state.js';
import { SAVED, REPLAY } from './ui/boot.js';
import { glog, logState, flushLog, dropKept } from './ui/log.js';
import { camera, controls, toW, flyTo } from './view/chart.js';
import { uVis, air, addUSVisual, addContactVisual, removeContactVisual, addStrikeVisual, removeStrikeVisual, paintBase } from './view/pieces.js';
import { fleetObjs, partFleet } from './view/fleet.js';
import { closeInfo, focusOf } from './view/close.js';
import { step, setSpeed } from './ui/clock.js';
import { hint, threads, saveThreads, loadThreads, address, setPanel, post, report, showThread, updateMsg, drafts, syncComposer, brain, brainCtx } from './ui/chat.js';
import { shipHit, battleOver } from './ui/signals.js';
import { openAbout, onSave } from './ui/about.js';
import { offerWatch, frame } from './view/frame.js';
import { soon } from './view/terrain.js';
import { ride, lookingAt, where, go, attack, pickAt, shipOnScreen, goForce } from './view/look.js';
import { openTitle, straightIn } from './ui/title.js';

/* ---------------- saving: the engine's state plus the page's threads and selection ---------------- */
let noSave = Q.has("scenario") || WOUNDED || !!REPLAY; // a test scenario never overwrites the saved game
function snapshot() {
  const sim = E.save(); if (!sim) return null;
  const asked = new Set(sim.proposals.map(p => p.text)); // open proposals are posted again, with their chips, when the game is loaded
  return { ...sim, selected: S.selected, openThread: S.openThread, threads: saveThreads(m => m.chips && !m.answered && asked.has(m.text)) };
}
function saveGame() {
  if (noSave) return false; const st = snapshot(); if (!st) return false; const put = () => localStorage.setItem(SAVE_KEY, JSON.stringify(st));
  try { put(); return true; } catch (e) { if (dropKept()) try { put(); return true; } catch (e) {} return false; } // no room: the play log goes before the campaign
}
onSave(snapshot);

/* our launches, to be watched again (the owner's wish: the same take-offs exactly, for a film): the last three are kept as they stood when the order was given. The seed alone will not do it: the engine steps with the picture, so another frame rate is another war within hours */
const LAUNCHES = SAVE_KEY + '-launches', launches = () => { try { return JSON.parse(localStorage.getItem(LAUNCHES)) || []; } catch (e) { return []; } };
function keepLaunch(s) {
  if (REPLAY || Q.has('sim') || s.side !== 'us' || !s.share) return; const u = US.find(u => u.id === s.home); if (!u) return; const w = when();
  const q = { at: Math.round(E.T * 60), home: u.id, label: `${u.short}, ${w.day.replace(/^\w+, /, '')}, ${w.hm}`, save: { ...JSON.parse(JSON.stringify(E.save())), selected: u.id, openThread: 'staff', threads: {} } };
  let L = [...launches().filter(x => x.at !== q.at), q].slice(-3); while (L.length) try { localStorage.setItem(LAUNCHES, JSON.stringify(L)); return; } catch (e) { L = L.slice(1); } // no room: the oldest goes
}
const replay = at => { saveGame(); try { sessionStorage.setItem('tp-replay', at); } catch (e) {} straightIn(); location.reload(); };

/* ---------------- wiring: what the engine tells the page ---------------- */
const traces = []; // the latest commanders' decisions (beliefs, options with score parts, choice, why), also sent to the playtest log
E.setHooks({
  report: (k, text, chips, urgent, noPause, o) => report(k, text, chips, urgent, noPause, o),
  post: (k, from, text, chips) => post(k, from, text, chips),
  update: (m, text, o) => updateMsg(m, text, o),
  log: (k, data) => glog(k, data),
  autosave: () => saveGame(),
  onDay: () => logState(),
  onOrderChanged: u => { if (u.order?.posture === 'raid' && u.order.raidBase) soon(u.order.raidBase); if (S.openThread === u.cmdr) syncComposer(); },
  onCommanderAdded: id => { if (!threads[id]) threads[id] = { msgs: [] }; },
  onCommandChanged: (u, was, now) => { if (S.openThread === was) address(now); }, // what the old admiral said stays in the log
  onParted: (from, to, picks) => partFleet(from, to, picks),
  onUnitAdded: u => addUSVisual(u),
  onUnitRemoved: g => { delete fleetObjs[g.id]; },
  onUnitChanged: u => { delete fleetObjs[u.id]; },
  onUSUnitRemoved: (u, into) => {
    const v = uVis[u.id]; if (v) { for (const k of ['g', 'path', 'ring', 'flag']) if (v[k]) v[k].removeFromParent(); for (const k of ['lbl', 'objLbl']) if (v[k]) v[k].remove(); delete uVis[u.id]; }
    delete fleetObjs[u.id];
    delete drafts[u.id]; for (const k in drafts) if (drafts[k].screenOf === u.id) delete drafts[k]; if (S.selected === u.id) S.selected = into.id; // nothing left pointing at the retired number
    if (S.openThread === u.cmdr) address(into.cmdr);
  },
  onContact: c => { addContactVisual(c); },
  onContactRemoved: c => removeContactVisual(c),
  onStrikeLaunched: s => { addStrikeVisual(s); keepLaunch(s); if (s.side === 'us' && s.phase === 'out' && s.target?.startsWith('base:')) soon(s.target.slice(5), true); },
  onStrikeEnded: s => removeStrikeVisual(s),
  onBaseOwnerChanged: b => paintBase(b),
  onAttackEnd: (s, b, short, res) => { if (!Q.has('sim')) battleOver(s, short, res); },
  onShipHit: h => { if (!Q.has('sim')) shipHit(h); glog('hit', h); },
  onAttack: (s, p) => { if (!Q.has('sim')) offerWatch(s, p); },
  onBattle: p => { S.battleHere = p; },
  onDecision: tr => { traces.push(tr); if (traces.length > 500) traces.shift(); glog('decision', { who: tr.actor.name, event: tr.event, beliefs: tr.beliefs, options: tr.options, chosen: tr.chosen, authority: tr.authority, meanwhile: tr.meanwhile, why: tr.why }); },
});

/* ---------------- opening situation ---------------- */
if (SAVED) {
  loadThreads(SAVED.threads);
  for (const c of contacts) addContactVisual(c);
  E.resume(); // strikes in the air are drawn again, open proposals come back with their chips
  post('staff', 'sys', REPLAY ? `A launch played again: ${REPLAY.label}. Tap the date to see it once more or to go back to your campaign.` : `Campaign resumed on ${when().day}. Tap the date to start a new campaign.`);
} else {
  E.begin();
  post('staff', 'sys', 'You are Admiral Nimitz, commanding the Pacific Fleet from Pearl Harbor. Your task force commanders fight on their own; you decide where they go and what they are for. The campaign runs to December 31, 1942, and saves as you play. Tell Staff your theater priorities and idle task forces will propose missions that serve them.');
  E.mondayBrief(true);
  post('hypo', 'them', 'We lost the main Japanese carrier force after it went home from Pearl Harbor. Traffic puts it in the Inland Sea, and we expect it to move south soon, probably to Truk. That is an estimate, not a sighting.');
  const OPEN = {
    tf8: 'in port at Pearl Harbor. Our standing plan is to sail January 11 to cover the Marines going to Samoa.',
    tf11: 'at sea off Oahu, heading in to Pearl for a generator repair. We could sail again about January 7.',
    tf14: 'operating southwest of Oahu.',
    tf17: 'at San Diego. Our standing plan is to sail January 6 escorting the 2nd Marine Brigade to Samoa.',
    tf1: 'at San Francisco. Most of the battleships are still repairing or on their way; we expect to be assembled around April 1. We are too slow to keep up with the carriers.',
  };
  for (const u of US) post(u.cmdr, 'them', `${u.short} is ${OPEN[u.id] || 'in port at ' + BASE[u.base].short + '.'} We have ${u.ships}. Awaiting your orders, Admiral.`);
}
$('#date').style.cursor = 'pointer';
// the date menu: start over, or load a test scenario (a saved game shipped with the page); either replaces the current campaign
const SCENARIOS = [{ label: 'A battle off Rabaul', file: 'scenarios/rabaul.json' }, { label: 'The fight for Guadalcanal', file: 'scenarios/ashore.json' }];
const startOver = () => { noSave = true; try { localStorage.removeItem(SAVE_KEY); sessionStorage.setItem('tp-start', '1'); } catch (e) {} location.reload(); };
async function loadScenario(sc) {
  try { const txt = await (await fetch(sc.file, { cache: 'no-store' })).text(); JSON.parse(txt); noSave = true; localStorage.setItem(SAVE_KEY, txt); straightIn(); location.reload(); }
  catch (e) { report('staff', `Could not load ${sc.label}.`, null, false, true); }
}
$('#date').onclick = () => { if (REPLAY) return report('staff', `A launch played again: ${REPLAY.label}. Your campaign is as you left it.`, [{ label: 'Play it again', act: () => replay(REPLAY.at) }, { label: 'Back to my campaign', act: () => { straightIn(); location.reload(); } }, { label: 'Stay here', act: () => {} }]);
  report('staff', 'What would you like to do? Starting over, or loading a battle, ends the campaign you are playing.', [{ label: 'Start over', act: () => { straightIn(); startOver(); } }, ...SCENARIOS.map(sc => ({ label: sc.label, act: () => { loadScenario(sc); return 'Loading…'; } })), ...launches().reverse().map(q => ({ label: `Watch launch: ${q.label}`, act: () => { replay(q.at); return 'Loading…'; } })), { label: 'Credits and source code', act: () => openAbout('credits') }, ...(window.claude ? [] : [{ label: 'Commanders’ chat', act: () => openAbout('chat') }, { label: 'Export play log', act: () => openAbout('log') }]), { label: 'Keep playing', act: () => {} }]); };
addEventListener('pagehide', () => saveGame());
setInterval(() => { if (S.rate && !document.hidden) saveGame(); }, 30000); // a page the phone closes without a word loses half a minute, not half a day of the war
document.addEventListener('visibilitychange', () => { if (document.hidden) saveGame(); });
if (WOUNDED) import('./ui/wounded.js');
address(SAVED && CMDRS[SAVED.openThread] ? SAVED.openThread : 'staff'); setPanel(false); // the chart comes first; the first reports wait in the radio
setSpeed(0);
openTitle({ day: SAVED ? when().day.replace(/^\w+, /, '') : null, over: startOver, then: () => { if (REPLAY) goForce(REPLAY.home); hint('The clock is paused. Pick a speed when you are ready.' + (matchMedia('(pointer: coarse)').matches ? '' : '  ·  Tab: write to a commander')); setTimeout(() => hint(''), 6000); } });

// the test and regression harness drive the game through this
window.__g = { findPath, clearPath, air, close: closeInfo, focus: focusOf, follow: ride, subject: lookingAt, where, go, attack, pickAt, shipOnScreen, get rate() { return S.rate; }, setSpeed, get speedIdx() { return S.speedIdx; }, view() { return [controls.target.x.toFixed(1), controls.target.z.toFixed(1), camera.position.distanceTo(controls.target).toFixed(1)].join(' '); }, answer(k, label) { const m = threads[k].msgs.filter(m => m.chips && !m.answered).pop(); if (!m) return 'none'; const c = m.chips.find(c => c.label === label); m.answered = label; post(k, 'me', label); c.act(); return 'ok'; }, get T() { return T; }, get US() { return US; }, get JP() { return JP; }, get contacts() { return contacts; }, get strikes() { return strikes; }, gdist, threads, considerStrike, ff(min) { step(min, true); setSpeed(0); }, showThread, setPanel, get BASE() { return BASE; }, get BASES() { return BASES; }, get news() { return news; }, saveGame, mondayBrief: E.mondayBrief, hypoEstimates, step, brainCtx, setOrder, get priorities() { return priorities; }, traces, engine: E };
window.__g.fleets = () => fleetObjs; // test hook
// test hook: a message to a commander or the staff, through the same path as the chat (no AI in tests)
window.__g.ask = (k, text) => brain.ask({ cmdrId: k, text, history: [], ctx: brainCtx }).then(r => r.reply);
// test hook: aim the camera at a place (camera distance in world units)
window.__g.look = (lat, lon, d) => { const p = toW(lat, lon); const off = camera.position.clone().sub(controls.target).setLength(d); controls.target.copy(p); camera.position.copy(p).add(off); controls.update(); return __g.view(); };
// test hook: aim the camera at a place, at a camera distance in world units
window.__g.three = { camera, controls }; // test hook
window.__g.cam = (lat, lon, d) => { const p = toW(lat, lon); const off = camera.position.clone().sub(controls.target).setLength(d); controls.target.copy(p); camera.position.copy(p).add(off); controls.update(); return window.__g.view(); };
window.__ready = true;
{ const n = {}; for (const u of US) if (u.inPort) n[u.inPort] = (n[u.inPort] || 0) + (u.id === S.selected ? 1.5 : 1); const home = Object.keys(n).sort((a, b) => n[b] - n[a])[0]; if (home) soon(home, true); } // where most of his ships lie is where he looks first (view/terrain.js): got ready while the title is up
requestAnimationFrame(frame);
