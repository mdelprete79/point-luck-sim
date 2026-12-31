// Point Luck: boot. The scenario data, the water grid and a saved campaign are loaded and the engine is built
// before any module that reads its state evaluates (every such module imports this one first).
import * as E from '../sim/engine.js';
import { US } from '../sim/engine.js';
import { LON_W, LON_E } from '../sim/geo.js';
import { Q, S, TEST, WOUNDED, SAVE_KEY } from './state.js';

const DATA = await (await fetch('1942.json')).json();
const NAV = await (async () => { // nav.png: white = open sea, grey = close to land, black = land, one cell per pixel
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = 'nav.png'; });
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d'); x.drawImage(img, 0, 0);
  const d = x.getImageData(0, 0, img.width, img.height).data; const W = img.width, H = img.height, water = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) water[i] = d[i * 4] > 220 ? 2 : d[i * 4] > 127 ? 1 : 0; // 2: open sea, 1: water close to land
  return { W, H, water, step: (LON_E - LON_W) / W };
})();
// a saved campaign picks up where it left off (add ?new to the address to start over)
let SAVED = null; if (!Q.has('new') && !WOUNDED) try { SAVED = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null'); } catch (e) {}
if (SAVED && SAVED.v !== 1) SAVED = null;
// one of our launches, played again from the moment it was ordered (app.js keeps the last three): the campaign waits untouched, and this page saves nothing
let REPLAY = null; try { const i = sessionStorage.getItem('tp-replay'); sessionStorage.removeItem('tp-replay'); if (i != null && (REPLAY = JSON.parse(localStorage.getItem(SAVE_KEY + '-launches'))?.find(q => q.at === +i) || null)) SAVED = REPLAY.save; } catch (e) {}
// tests: ?scenario=rabaul loads a shipped scenario instead of the saved game; with ?seed=N its dice are rolled afresh
let fromStart = false; try { fromStart = !!sessionStorage.getItem('tp-start'); sessionStorage.removeItem('tp-start'); } catch (e) {} // Start over means January 1, on a test page too
const fresh = !REPLAY && ((WOUNDED && 'wounded') || Q.get('scenario') || (!SAVED && !Q.has('new') && !fromStart && TEST)), dice = Q.get('seed') || (Q.get('scenario') ? '' : 1 + Math.floor(Math.random() * 1e6));
if (fresh) try { SAVED = await (await fetch(`scenarios/${fresh}.json`)).json(); if (dice) { SAVED.seed = (+dice * 2654435761) >>> 0; SAVED.salt = +dice; } } catch (e) {}
E.init(DATA, NAV, { seed: (+Q.get('seed') || (Date.now() % 2147483647)) >>> 0, saved: SAVED });
S.selected = US[0].id;
if (SAVED) { S.selected = SAVED.selected; if (!US.some(u => u.id === S.selected)) S.selected = US[0].id; }
export { DATA, NAV, SAVED, REPLAY };
