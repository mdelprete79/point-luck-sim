// The yardstick for strategy: whole years played several ways, scored like the verdict of December 31 (yearEnd).
// A year with the fleet in port should score clearly worst; an engaged Admiral should be able to beat the real year.
// usage: node tests/strategy.cjs [label] [seeds=4] [strategies=port,none,default,meet,south,raid]
const { chromium } = require('playwright'); const path = require('path'), fs = require('fs');
const root = path.resolve(path.dirname(require.resolve('three')), '..');
const label = process.argv[2] || 'run', N = +(process.argv[3] || 4), WHICH = (process.argv[4] || 'port,none,default,meet,south,raid').split(',');
const SCRIPT = `(async v => {
  const E = await import('./sim/engine.js'), g = window.__g; let err = null;
  const D = [['Hawaii and Midway', 'defend'], ['Central Pacific', 'raid'], ['Line to Australia', 'defend'], ['Coral Sea', 'defend']];
  const P = { default: D, meet: D, raid: [['Central Pacific', 'raid'], ['Coral Sea', 'raid'], ['Solomons', 'raid'], ['Line to Australia', 'defend']], south: [['Coral Sea', 'defend'], ['Solomons', 'defend'], ['Line to Australia', 'defend'], ['Hawaii and Midway', 'defend']] }[v];
  if (P) g.brainCtx.setPriorities('staff', { priorities: P.map(([area, aim]) => ({ area, aim })) });
  const lost = [], seen = new Set(), day = () => E.dateTxt(E.T).replace(/, 1942/, '').replace(/^\\w+, /, '');
  try { for (let d = 0; d < 364; d++) {
    if (v === 'port') for (const u of E.US) { u.leash = 'tight'; if (!u.inPort && u.order.posture !== 'return') E.setOrder(u, { posture: 'return' }); } // the fleet stays in harbour all year
    if (v === 'meet' || v === 'south' || v === 'raid') for (const [k, th] of Object.entries(g.threads)) for (const m of th.msgs) if (m.chips && !m.answered) g.answer(k, m.chips[0].label); // an engaged Admiral: yes to what his commanders and staff propose
    g.ff(1440);
    for (const x of [...E.US, ...E.JP]) for (const k of x.carriers || []) if (k.dmg >= 2 && !seen.has(k.n)) { seen.add(k.n); lost.push(day() + ' ' + k.n); }
  } } catch (e) { err = String(e.stack || e).slice(0, 300); }
  const sunk = l => l.flatMap(x => x.carriers || []).filter(k => k.dmg >= 2).length, us = sunk(E.US), jp = sunk(E.JP), held = b => E.friendly(E.BASE[b]);
  const KEY = [['midway', 1], ['port_moresby', 1], ['guadalcanal', 1], ['noumea', 1], ['suva', 1], ['samoa', 1], ['rabaul', 0], ['lae', 0], ['kiska', 0], ['tarawa', 0]], gained = KEY.filter(([b, h]) => !h && held(b)).map(x => x[0]), gone = KEY.filter(([b, h]) => h && !held(b)).map(x => x[0]);
  const S = E.stats, n = k => S[k] || 0;
  return JSON.stringify({ v, err, score: (jp - us - 2) + 1.5 * gained.length - 2 * gone.length, us, jp, gone, gained, lost, cvFights: n('jpStrikesOnUS') + n('hit:usC:carriers'), jpOnUS: n('jpStrikesOnUS'), usOnCV: n('hit:usC:carriers'), raids: n('raids'),
    turnedBack: n('landingsTurnedBack'), beaten: n('landingsBeaten'), byLand: E.news.filter(x => /sunk by .* bombers/.test(x.text)).length, msgs: Object.values(g.threads).reduce((a, th) => a + th.msgs.length, 0), jpLandings: n('jpLandings'), taken: E.news.filter(x => /Japanese forces have taken/.test(x.text)).length, usTaken: E.BASES.filter(b => b.owner === 'us').length });
})`;
(async () => {
  const srv = await require(path.join(__dirname, 'serve.cjs'))(), PORT = srv.address().port;
  const b = await chromium.launch({ ...(fs.existsSync('/opt/pw-browsers/chromium') ? { executablePath: '/opt/pw-browsers/chromium' } : {}), args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const jobs = WHICH.flatMap(v => Array.from({ length: N }, (_, i) => ({ v, seed: i + 1 }))), rows = [];
  const one = async j => {
    const p = await b.newPage({ viewport: { width: 800, height: 600 } }); p.on('pageerror', e => console.log('PAGEERR', j.v, j.seed, e.message));
    await p.route('**/*', r => { const u = r.request().url(), m = u.match(/three@0\.160\.0\/(.*)$/); if (m) return r.fulfill({ body: fs.readFileSync(path.join(root, m[1])), contentType: 'application/javascript' }); if (u.startsWith('http://localhost')) return r.continue(); return r.abort(); });
    await p.goto(`http://localhost:${PORT}/index.html?new&sim&seed=${j.seed}`); await p.waitForFunction(() => window.__ready, null, { timeout: 120000 });
    rows.push({ seed: j.seed, ...JSON.parse(await p.evaluate(`${SCRIPT}(${JSON.stringify(j.v)})`)) }); await p.close();
  };
  let next = 0; await Promise.all(Array.from({ length: 4 }, async () => { while (next < jobs.length) await one(jobs[next++]); }));
  await b.close(); srv.close();
  const avg = (r, f) => (r.reduce((a, x) => a + f(x), 0) / r.length).toFixed(1).padStart(6);
  console.log(`${label}: ${N} seeds a strategy\nstrategy   score  USlost  JPlost   gone  fights turned beaten  taken byLand   scores by seed`);
  for (const v of WHICH) { const r = rows.filter(x => x.v === v).sort((a, b) => a.seed - b.seed); if (!r.length) continue;
    console.log(v.padEnd(8), avg(r, x => x.score), avg(r, x => x.us), avg(r, x => x.jp), avg(r, x => x.gone.length), avg(r, x => x.cvFights), avg(r, x => x.turnedBack), avg(r, x => x.beaten || 0), avg(r, x => x.taken), avg(r, x => x.byLand || 0), '  ', r.map(x => String(x.score).padStart(5)).join(''), '  gone:', r.map(x => x.gone.map(s => s.slice(0, 4)).join('+') || '-').join(' | ')); }
  const errs = rows.filter(r => r.err); if (errs.length) console.log('ERRORS', errs.map(r => `${r.v} ${r.seed}: ${r.err}`));
  fs.mkdirSync(path.join(__dirname, 'out'), { recursive: true }); fs.writeFileSync(path.join(__dirname, 'out', `strategy-${label}.json`), JSON.stringify(rows, null, 1));
})();
