// Point Luck: the page's shared state. One small object (S) for the few values that several modules read and write,
// plus the query string, the lite switch and two helpers. No logic lives here.
export const Q = new URLSearchParams(location.search);
// a test copy of the game carries <meta name="tp-test" content="rabaul">: it opens on that scenario and keeps its own save, apart from the real campaign
export const TEST = document.querySelector('meta[name="tp-test"]')?.content || null;
export const WOUNDED = TEST === 'wounded' || Q.has('wounded'); // the wounded carrier prototype (ui/wounded.js): never saves
export const SAVE_KEY = TEST ? 'tabletop-pacific-1942-test-' + TEST : 'tabletop-pacific-1942-v1';
const light = () => { try { return localStorage.getItem('tabletop-pacific-light'); } catch (e) { return null; } }; // set when this machine could not keep up with the full picture
// phones (not merely narrow windows) get the lite assets (half-size maps, fewer island tiles); ?lite forces it on, ?full forces it off
export const LITE = Q.has('lite') || !Q.has('full') && (matchMedia('(pointer: coarse)').matches || !!light());
export const $ = s => document.querySelector(s);
export const vrnd = Math.random; // visual randomness (fleet layouts, smoke, aircraft) never draws from the simulation's seeded stream
export const SPEEDS = [0, 1 / 60, 1 / 6, 5, 120]; // game minutes per real second. Four gears: be there, watch a fight, follow a day, pass the time. It is the same world at every speed
export const X10 = 2, M5 = 3; // ten times real time (the close view, an attack), five minutes a second (coming in, urgent news)
export const SPEED_TXT = ['', 'real time', 'ten times real time', '5 minutes a second', '2 hours a second'];
// shared mutable state: who is selected, the clock speed, the open chat thread...
export const S = { selected: null, speedIdx: 0, openThread: 'staff', simDtMin: 0, rate: 0, placing: false, battleHere: null };
/** the pictures of land every close view needs (view/terrain.js): on their way since the title came up. What can wait lets them go first: the sounds (view/sound.js) */
export const land = {}; land.first = new Promise(r => { land.here = r; });
/** what the page is busy with, kept outside it: a phone that runs out of memory closes the page without a word, and the next one tells the log where the last one died (ui/log.js) */
let doing = '', state = null; const note = () => { try { doing || state ? localStorage.setItem('tp-doing', JSON.stringify({ at: doing || 'nothing', ...state })) : localStorage.removeItem('tp-doing'); } catch (e) {} };
export const mark = s => { doing = s; note(); };
/** every few seconds while the page is in front: where the view is and how much is loaded (view/frame.js); null when it is put away or closed, as that is no crash */
export const beat = o => { state = o; note(); };
export const died = (() => { try { const s = localStorage.getItem('tp-doing'); localStorage.removeItem('tp-doing'); return s && (s[0] === '{' ? JSON.parse(s) : { at: s }); } catch (e) { return null; } })();
