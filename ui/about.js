// Point Luck: the cards behind the date: the menu itself (openMenu), who made what this is built from, where the code is (the license asks for that link wherever the game runs), and the commanders' chat (ui/ownkey.js).
import { opens } from './open.js';
import { hasKey, kept, forgetKey, useKey } from './ownkey.js';
import { logText } from './log.js';

export const SOURCE = 'https://github.com/mdelprete79/point-luck-sim'; // a changed copy that runs somewhere else must link to its own code here
const card = document.createElement('aside'); card.id = 'about'; card.hidden = true; card.setAttribute('aria-label', 'About Point Luck'); document.body.append(card);
let changed = () => {}; /** what to do when a key comes or goes */ export const onKey = f => { changed = f; };
const shut = () => { card.hidden = true; card.replaceChildren(); }; opens('about', () => !card.hidden, shut);
const link = (u, t) => `<a href="${u}" target="_blank" rel="noopener">${t}</a>`;
const head = (h, s) => `<header><div><h2>${h}</h2><span>${s}</span></div><button class="x" data-do="shut" aria-label="Close">×</button></header>`;

const credits = () => head('Point Luck', 'The Pacific War, 1942') + `
  <p>By Mike DelPrete. Free software under the GNU AGPL, version 3, with no warranty: use it, change it, share it on the same terms.</p>
  <p class="go">${link(SOURCE, 'Source code')}${link(SOURCE + '/blob/main/docs/SOURCES.md', 'Historical sources')}${link(SOURCE + '/issues', 'Report a mistake')}</p>
  <h3>Made with</h3><ul>
  <li><b>Heights:</b> Copernicus DEM GLO-30. Produced using Copernicus WorldDEM-30 © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018, provided under COPERNICUS by the European Union and ESA; all rights reserved.</li>
  <li><b>Land and reefs from above:</b> contains modified Copernicus Sentinel data 2019–2026.</li>
  <li><b>Sea floor and relief:</b> ${link('https://www.gmrt.org', 'GMRT')} synthesis, Ryan et al. 2009, ${link('https://creativecommons.org/licenses/by/4.0/', 'CC BY 4.0')}, changed.</li>
  <li><b>Coastlines:</b> ${link('https://www.soest.hawaii.edu/pwessel/gshhg/', 'GSHHG')}, Wessel and Smith, GNU LGPL, changed.</li>
  <li><b>Buildings and quays still standing at Pearl Harbor:</b> © ${link('https://www.openstreetmap.org/copyright', 'OpenStreetMap contributors')}, ODbL.</li>
  <li><b>Sounds:</b> USC Optical Sound Effects Library, archive.org, CC0.</li>
  <li><b>Akagi, Kaga, Soryu and Hiryu:</b> measured in part from Jon Parshall’s plates in <i>Shattered Sword</i> by Jonathan Parshall and Anthony Tully. Mistakes are ours.</li>
  <li><b>Trees and surfaces:</b> scans from ${link('https://polyhaven.com', 'Poly Haven')}, CC0.</li>
  <li><b>Drawing in 3D:</b> ${link('https://threejs.org', 'three.js')}, MIT.</li></ul>`;

const chat = (say = '') => head('Commanders’ chat', hasKey() ? 'Using your Claude key' : 'Using the built-in order reader') + (hasKey() ? `
  <p>Your commanders answer through Claude, and Anthropic bills your account. The key is kept ${kept() ? 'in this browser until you remove it' : 'for this visit only'}.</p><button class="key" data-do="forget">Remove my key</button>` : `
  <p>Without a key, commanders still follow plain orders, one at a time: “TF 8, raid Wake, then return to Pearl.” With your own Claude API key they hold a real conversation.</p>
  <form><label for="ownkey">Claude API key</label><input id="ownkey" type="password" autocomplete="off" spellcheck="false" placeholder="sk-ant-…"><label class="ck"><input type="checkbox"> Keep it in this browser</label><button class="key navy">Use this key</button></form>
  <p class="no" role="status">${say}</p>
  <p>Anthropic bills you, by our estimate 2 to 6 cents a message. ${link('https://platform.claude.com/settings/keys', 'Get a key')} just for this game, and set a spending limit. It is sent only to Anthropic, but any page that holds a key can use it: paste one only into a copy of the game you trust.</p>`);

/* a tester's play log: one text file (what he wrote, the log, the saved game, so that the very moment can be loaded). The page only hands it over; he sends it to whom he likes. A phone gets its share sheet, which can keep or send a file; a computer saves it */
const PHONE = matchMedia('(pointer: coarse)').matches; let saved = () => null; /** the game as it stands now */ export const onSave = f => { saved = f; };
const log = () => head('Export play log', 'One file, to go with a bug report') + `
  <form class="lg"><label for="lgsay">What happened? (optional)</label><textarea id="lgsay" rows="3" placeholder="The bombers never took off…"></textarea><button class="key navy">Export</button></form>
  <p class="no" role="status"></p>
  <p>In the file: your orders and messages, your campaign so far, how fast the game ran, and your browser’s type. The game does not send it anywhere.</p>`;
async function exportLog(say) {
  const G = saved(), name = `point-luck-log-${new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-')}.txt`, text = [`Point Luck play log, ${new Date().toISOString()}`, 'What happened: ' + (say || '(nothing written)'), '== log', logText(), '== saved game', G ? JSON.stringify(G) : 'none'].join('\n'), file = new File([text], name, { type: 'text/plain' }), no = card.querySelector('.no');
  if (PHONE && navigator.canShare?.({ files: [file] })) try { await navigator.share({ files: [file] }); no.textContent = 'Done.'; return; } catch (e) { if (e.name === 'AbortError') return; }
  const a = document.createElement('a'), url = URL.createObjectURL(file); Object.assign(a, { href: url, download: name }).click(); setTimeout(() => URL.revokeObjectURL(url), 60000); no.textContent = `Saved in your downloads as ${name}`;
}

/** the menu under the date: { title, sub, items: [{ label, act }] }. His own, so it closes like all he opens: the x, a click anywhere else, Escape, the date again. Never a question of the staff's: those stay until answered, one more at every click */
export function openMenu({ title, sub, items }) { if (!card.hidden && card.className) return shut(); card.className = 'menu'; card.innerHTML = head(title, sub); for (const i of items) { const b = document.createElement('button'); b.className = 'key'; b.textContent = i.label; b.onclick = e => { e.stopPropagation(); shut(); i.act(); }; card.append(b); } card.hidden = false; card.scrollTop = 0; card.style.top = document.getElementById('hud').getBoundingClientRect().bottom + 8 + 'px'; }
/** what: 'credits', 'chat' or 'log' */
export function openAbout(what) { card.className = ''; card.style.top = ''; card.innerHTML = what === 'chat' ? chat() : what === 'log' ? log() : credits(); card.hidden = false; card.scrollTop = 0; }
card.addEventListener('click', e => { const d = e.target.closest('[data-do]')?.dataset.do; if (d === 'shut') shut(); if (d === 'forget') { forgetKey(); changed(); openAbout('chat'); } });
card.addEventListener('submit', async e => { e.preventDefault(); const f = e.target; if (f.matches('.lg')) return exportLog(f.querySelector('textarea').value.trim()); const no = card.querySelector('.no'), b = f.querySelector('button'); b.disabled = true; no.textContent = 'Checking…';
  const bad = await useKey(f.querySelector('#ownkey').value, f.querySelector('[type=checkbox]').checked); if (!bad) changed(); if (card.hidden) return; if (bad) { b.disabled = false; no.textContent = bad; } else openAbout('chat'); });
card.addEventListener('keydown', e => { if (e.key !== 'Escape') e.stopPropagation(); }); // the chart's keys rest while he types
