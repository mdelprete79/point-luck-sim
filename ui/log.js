// Point Luck: the playtest log. Inside Claude everything that happens goes to the artifact's database for Claude to read. Anywhere else (the public page) nothing is sent: the log stays in this browser,
// the latest part of it also over a crash, until the player exports it himself (ui/about.js, "Export play log").
import { T, US, JP, contacts, priorities, when, orderPhrase } from '../sim/engine.js';
import { SAVED } from './boot.js';
import { mark, beat, died, Q } from './state.js';

const LOG = { sid: new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-'), buf: [], n: 0, db: null, errs: 0 };
function glog(k, data) { try { if (LOG.off) return; LOG.buf.push({ k, gt: Math.round(T), date: when(T, false), ...data }); if (LOG.buf.length >= 150) flushLog(); } catch (e) {} }
/* outside Claude: the log as lines of text, the oldest dropped beyond 2 MB, the last 300 KB kept in the browser (app.js lets that go first when a saved game needs the room) */
const KEPT = 'point-luck-log', lines = []; let size = 0; try { for (const l of (localStorage.getItem(KEPT) || '').split('\n')) if (l) { lines.push(l); size += l.length; } } catch (e) {}
function stash() { for (const e of LOG.buf.splice(0)) { const l = JSON.stringify(e); lines.push(l); size += l.length; } while (size > 2e6) size -= lines.shift().length;
  let i = lines.length, n = 0; while (i && n + lines[i - 1].length < 3e5) n += lines[--i].length + 1; try { localStorage.setItem(KEPT, lines.slice(i).join('\n')); } catch (e) { dropKept(); } }
export const dropKept = () => { try { const had = localStorage.getItem(KEPT); localStorage.removeItem(KEPT); return !!had; } catch (e) { return false; } };
/** all of it, as text; never a Claude key, wherever one might have crept in */
export function logText() { logState(); stash(); return lines.join('\n').replace(/sk-ant-[\w-]+/g, 'sk-ant-…'); }
async function flushLog() {
  if (LOG.away) return stash();
  if (!LOG.db || !LOG.buf.length || LOG.busy) return; LOG.busy = true; const ev = LOG.buf.splice(0, 150);
  try { await LOG.db.doc(`logs/${LOG.sid}/chunks/${String(LOG.n).padStart(4, '0')}`).set({ wall: new Date().toISOString(), events: ev }); LOG.n++; }
  catch (e) { LOG.buf.unshift(...ev); LOG.fail = (LOG.fail || 0) + 1; if (LOG.fail > 5) LOG.off = true; }
  LOG.busy = false;
}
(async () => {
  for (let i = 0; i < 40 && !window.claude; i++) await new Promise(r => setTimeout(r, 250));
  try { LOG.db = window.claude ? await window.claude.use('db') : null; } catch (e) { LOG.db = null; }
  if (!LOG.db && !window.claude && !Q.has('sim')) { LOG.away = true; LOG.buf.unshift({ k: 'visit', wall: new Date().toISOString(), gameStart: when().day + ' ' + when().hm, resumed: !!SAVED, screen: `${innerWidth}x${innerHeight}`, agent: navigator.userAgent.slice(0, 160) }); setInterval(flushLog, 20000); }
  if (!LOG.db) return;
  try { await LOG.db.doc(`logs/${LOG.sid}`).set({ started: new Date().toISOString(), gameStart: when().day + ' ' + when().hm, resumed: !!SAVED, screen: `${innerWidth}x${innerHeight}`, agent: navigator.userAgent.slice(0, 160) }); } catch (e) {}
  flushLog(); setInterval(flushLog, 20000);
})();
addEventListener('error', e => { if (LOG.errs++ < 50) glog('error', { msg: String(e.message).slice(0, 300), at: `${(e.filename || '').split('/').pop()}:${e.lineno}` }); });
addEventListener('unhandledrejection', e => { if (LOG.errs++ < 50) glog('error', { msg: String(e.reason && (e.reason.stack || e.reason.message) || e.reason).slice(0, 400) }); });
function logState() {
  glog('state', {
    us: US.map(u => ({ id: u.id, cmdr: u.cmdr, at: u.inPort ? 'port ' + u.inPort : `${u.lat.toFixed(1)},${u.lon.toFixed(1)}`, order: orderPhrase(u.order, u).slice(0, 120), fuel: Math.round(u.fuel * 100), cv: u.carriers.map(k => `${k.n}:${k.ac}${k.dmg ? (k.dmg > 1 ? ' sunk' : ' dmg') : ''}`) })),
    jp: JP.map(g => ({ id: g.id, at: `${g.lat.toFixed(1)},${g.lon.toFixed(1)}`, st: g.state + (g.away ? ' away' : ''), leg: g.leg, cv: (g.carriers || []).map(k => `${k.n}:${k.ac}${k.dmg ? (k.dmg > 1 ? ' sunk' : ' dmg') : ''}`) })),
    contacts: contacts.filter(c => !c.forecast && T - c.t < 720).length, priorities: priorities.map(p => p.aim + ' ' + p.area),
  });
}
if (died) glog('died', died);
addEventListener('pagehide', () => { mark(''); beat(null); logState(); flushLog(); });
export { LOG, glog, flushLog, logState };
