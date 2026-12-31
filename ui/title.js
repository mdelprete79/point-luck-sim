// Point Luck: the title. A picture taken in the game itself (tools/title.cjs: Hornet, Enterprise and Yorktown at Point Luck, June 1942), the name set like a place name on the chart,
// and one or two keys. Its markup and look are in index.html, so that it stands before anything else has loaded: it is the loading screen too. The game behind it is ready, and paused, when the keys come up.
// index.html leaves it out for an address with one of the tests' words in it, but not for ?title; after "start over" or a scenario it stays up only until the game has loaded.

import { SOURCE } from './about.js';
const T = document.querySelector('#title'), say = document.querySelector('#tsay'), keys = document.querySelector('#tkeys'), go = (() => { try { const g = sessionStorage.getItem('tp-go'); sessionStorage.removeItem('tp-go'); return !!g; } catch (e) { return false; } })();
/** the next page goes straight into the game */
export const straightIn = () => { try { sessionStorage.setItem('tp-go', '1'); } catch (e) {} };
/** the game is ready. day: the date a saved campaign stands at, or null; over(): throw it away and begin again; then(): he is in */
export function openTitle({ day, over, then }) {
  if (!T) return then(); let gone = false;
  const enter = () => { if (gone) return; gone = true; removeEventListener('keydown', key, true); T.classList.add('off'); setTimeout(() => T.remove(), 1500); then(); };
  if (T.hidden) { T.remove(); return then(); }
  const show = (text, L) => { say.textContent = text; keys.replaceChildren(...L.map(([name, small, act], i) => { const b = document.createElement('button'); b.className = i ? '' : 'main'; b.append(name); if (small) { const s = document.createElement('small'); s.textContent = small; b.append(s); } b.onclick = act; return b; })); };
  const first = () => show('', day ? [['Continue', day, enter], ['New campaign', 'January 1, 1942', sure]] : [['Begin', 'January 1, 1942', enter]]);
  const sure = () => show(`Your campaign of ${day} will be lost.`, [['Keep it', '', first], ['Start over', '', () => { keys.replaceChildren(); say.textContent = 'Loading…'; straightIn(); over(); }]]);
  // the keys of the chart (Tab for the radio, the arrows) rest while the title is up; Enter takes the main key
  const key = e => { if (e.metaKey || e.ctrlKey || e.altKey) return; e.stopImmediatePropagation(); const L = [...keys.children], i = L.indexOf(document.activeElement); if (e.key === 'Tab' || e.key.startsWith('Arrow')) { e.preventDefault(); const back = e.shiftKey || e.key === 'ArrowLeft' || e.key === 'ArrowUp'; L.at(i < 0 ? back ? -1 : 0 : (i + (back ? -1 : 1)) % L.length)?.focus(); } else if (e.key === 'Enter' && i < 0) { e.preventDefault(); L[0]?.click(); } else if (e.key === 'Escape' && say.textContent) first(); };
  const more = document.createElement('a'); more.id = 'tmore'; more.textContent = 'Credits and source code'; more.href = SOURCE; more.target = '_blank'; more.rel = 'noopener'; keys.after(more); // the license asks for this link where anybody can see it
  if (go) return enter(); addEventListener('keydown', key, true); first();
}
