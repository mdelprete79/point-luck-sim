// Regression baseline: a full year with theater priorities across several seeds, counting what happened.
// usage: node tests/regress.cjs [seeds=5] [label]
const { chromium } = require('playwright'); const path = require('path'), fs = require('fs');
const root = require('path').resolve(require('path').dirname(require.resolve('three')), '..');
const N = +(process.argv[2] || 5), label = process.argv[3] || 'run';
const SCRIPT = `(async () => {
  const g = window.__g; let err = null; const invs = new Set();
  g.brainCtx.setPriorities('staff', { priorities: [{ area: 'Hawaii and Midway', aim: 'defend' }, { area: 'Central Pacific', aim: 'raid' }, { area: 'Line to Australia', aim: 'defend' }, { area: 'Coral Sea', aim: 'defend' }] });
  let saves = 0, saveTries = 0;
  try { for (let d = 0; d < 364; d++) { g.ff(1440); for (const x of g.JP) if (x.id.startsWith('inv-')) invs.add(x.id); if (d % 7 === 6) { saveTries++; if (g.saveGame()) saves++; } } } catch (e) { err = String(e.stack || e).slice(0, 300); }
  const msgs = Object.entries(g.threads).flatMap(([k, t]) => t.msgs.filter(m => m.from === 'them').map(m => ({ k, t: m.t, t0: m.t0 ?? m.t, x: m.text })));
  const c = re => msgs.filter(m => re.test(m.x)).length, S = g.engine && g.engine.stats; // engine counts when present (messages are folded since step 5)
  const ups = Object.values(g.threads).flatMap(t => t.msgs.filter(m => m.from === 'them').flatMap(m => m.ups || []));
  const nw = Array(53).fill(0); for (const m of msgs) nw[Math.min(52, Math.floor(m.t0 / (7 * 1440)))]++; for (const t of ups) nw[Math.min(52, Math.floor(t / (7 * 1440)))]++;
  const byK = {}; for (const m of msgs) byK[m.k] = (byK[m.k] || 0) + 1;
  const weeks = Array(53).fill(0); for (const m of msgs) weeks[Math.min(52, Math.floor(m.t0 / (7 * 1440)))]++;
  return JSON.stringify({ err,
    usCVsunk: g.US.flatMap(u => u.carriers).filter(k => k.dmg >= 2).length, jpCVsunk: g.JP.flatMap(x => x.carriers || []).filter(k => k.dmg >= 2).length,
    usStrikes: S ? S.usStrikes || 0 : c(/aircraft away toward/), jpStrikesOnUS: S ? S.jpStrikesOnUS || 0 : c(/Under attack by/), raids: S ? S.raids || 0 : c(/^Strike over (?!the enemy)/), raidSorties: S ? S.raidSorties || 0 : '-', landStrikesUS: S ? S.landStrikesUS || 0 : c(/have taken off from/),
    basesTaken: g.news.filter(n => /Japanese forces have taken/.test(n.text)).length, landingsTurnedBack: S ? S.landingsTurnedBack || 0 : c(/landing force bound for .* turned back/), invasionGroups: invs.size,
    autoProceeded: S ? S.autoProceeded || 0 : c(/No word from you/), proposals: S ? S.proposals || 0 : c(/Recommend we|Request permission/), messages: msgs.length, maxWeek: Math.max(...weeks.slice(0, 52)), medianWeek: weeks.slice(0, 52).sort((a, b) => a - b)[26],
    notifMedian: nw.slice(0, 52).sort((a, b) => a - b)[26], notifMax: Math.max(...nw.slice(0, 52)), perThreadWeek: Object.entries(byK).sort((a, b) => b[1] - a[1]).map(([k, v]) => k + ':' + (v / 52).toFixed(1)).join(' '),
    shadowed: S ? S.shadowed || 0 : c(/shadowed us|scout plane found us/), saves: saves + '/' + saveTries,
    fuel0: g.US.filter(u => u.fuel < 0.05 && !u.inPort).length,
    struck: S ? Object.entries(S).filter(([k]) => k.startsWith('hit:')).sort().map(([k, v]) => k.slice(4) + '=' + v).join(' ') : '' });
})()`;
(async () => {
  const srv = await require(require('path').join(__dirname, '..', 'tests', 'serve.cjs'))(); const PORT = srv.address().port;
  const b = await chromium.launch({ ...(require('fs').existsSync('/opt/pw-browsers/chromium') ? { executablePath: '/opt/pw-browsers/chromium' } : {}), args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const rows = [];
  for (let seed = +(process.env.FROM || 1); seed < +(process.env.FROM || 1) + N; seed++) {
    const p = await b.newPage({ viewport: { width: 800, height: 600 } });
    p.on('pageerror', e => console.log('PAGEERR', seed, e.message));
    await p.route('**/*', r => { const u = r.request().url(); const m = u.match(/three@0\.160\.0\/(.*)$/); if (m) return r.fulfill({ body: fs.readFileSync(path.join(root, m[1])), contentType: 'application/javascript' }); if (u.startsWith('http://localhost')) return r.continue(); return r.abort(); });
    await p.goto(`http://localhost:${PORT}/index.html?new&sim&seed=${seed}`);
    await p.waitForFunction(() => window.__ready, null, { timeout: 120000 });
    const r = JSON.parse(await p.evaluate(SCRIPT)); rows.push(r); await p.close();
  }
  await b.close(); if (srv) srv.close();
  const keys = Object.keys(rows[0]).filter(k => k !== 'err' && k !== 'perThreadWeek' && k !== 'struck');
  console.log(`${label}: ${N} seeds`);
  for (const k of keys) console.log(k.padEnd(20), rows.map(r => String(r[k]).padStart(6)).join(''));
  rows.forEach((r, i) => { if (r.struck) console.log(`attacks by target kind, seed ${i + 1}: ${r.struck}`); });
  rows.forEach((r, i) => { if (r.perThreadWeek) console.log(`messages/week by thread, seed ${i + 1}: ${r.perThreadWeek}`); });
  const errs = rows.map(r => r.err).filter(Boolean); if (errs.length) console.log('ERRORS', errs);
  fs.mkdirSync(require('path').join(__dirname, '..', 'tests', 'out'), { recursive: true }); fs.writeFileSync(require('path').join(__dirname, '..', 'tests', 'out', `${label}.json`), JSON.stringify(rows, null, 1));
})();
