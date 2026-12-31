// replay a shipped scenario many times with fresh dice and count what the US carrier strikes do
// usage: node tests/scenario.cjs <scenario> <runs> [days=3] [label]
const { chromium } = require('playwright'); const path = require('path'), fs = require('fs');
const root = path.resolve(path.dirname(require.resolve('three')), '..');
const [name = 'rabaul', runs = 20, days = 3, label = 'run', cmdr = ''] = process.argv.slice(2);
(async () => {
  const srv = await require(path.join(__dirname, 'serve.cjs'))(); const PORT = srv.address().port;
  const b = await chromium.launch({ ...(fs.existsSync('/opt/pw-browsers/chromium') ? { executablePath: '/opt/pw-browsers/chromium' } : {}) });
  const p = await b.newPage();
  p.on('pageerror', e => console.log('PAGEERR', e.message));
  await p.route('**/*', r => { const u = r.request().url(); const m = u.match(/three@0\.160\.0\/(.*)$/); if (m) return r.fulfill({ body: fs.readFileSync(path.join(root, m[1])), contentType: 'application/javascript' }); if (u.startsWith('http://localhost')) return r.continue(); return r.abort(); });
  const all = [];
  for (let i = 1 + +(process.env.FROM || 0); i <= +(process.env.FROM || 0) + +runs; i++) {
    await p.goto(`http://localhost:${PORT}/index.html?sim&scenario=${name}&seed=${i}`); await p.waitForFunction(() => window.__ready, null, { timeout: 120000 });
    const r = await p.evaluate(([days, cmdr]) => {
      const g = window.__g; if (cmdr) g.US[0].cmdr = cmdr; const T0 = g.T, jp0 = g.JP.flatMap(x => x.carriers || []).filter(k => k.dmg < 2).length, us0 = g.US.flatMap(u => u.carriers).filter(k => k.dmg < 2).length;
      const n0 = g.traces.length; g.ff(days * 1440);
      const msgs = Object.values(g.threads).flatMap(t => t.msgs).filter(m => m.from === 'them').map(m => String(m.text)).join('\n');
      const cnt = re => (msgs.match(re) || []).length, sum = re => [...msgs.matchAll(re)].reduce((a, m) => a + +m[1], 0);
      const strikes = g.traces.slice(n0).filter(t => t.actor && /^TF/.test(t.actor.name || '') && /^(strike|launch)/.test(t.chosen || '') && t.authority !== 'pending');
      const pred = strikes.map(t => { const o = (t.options || []).find(o => o.label === t.chosen); return o && o.findP; }).filter(x => x != null);
      return { launches: cnt(/aircraft away toward the enemy/g), torpLaunched: [...msgs.matchAll(/aircraft away toward the enemy[^\n]*/g)].reduce((a, m) => a + +((m[0].match(/(\d+) torpedo planes/) || [0, 0])[1]), 0), found: cnt(/Strike over the enemy/g), missed: cnt(/without finding the enemy|found empty ocean/g),
        ditched: sum(/is back, but we lost (\d+) planes/g), noDeck: cnt(/no deck to land on/g),
        jpAttacks: cnt(/Under attack by enemy carrier planes/g), usCVlost: us0 - g.US.flatMap(u => u.carriers).filter(k => k.dmg < 2).length, jpCVlost: jp0 - g.JP.flatMap(x => x.carriers || []).filter(k => k.dmg < 2).length,
        predFind: pred.length ? +(pred.reduce((a, x) => a + x, 0) / pred.length).toFixed(2) : null, chosen: strikes.map(t => t.chosen.replace('strike the enemy carriers', 'strike')).join('; ') };
    }, [+days, cmdr]);
    all.push(r); console.log(i, JSON.stringify(r));
  }
  const S = k => all.reduce((a, r) => a + (r[k] || 0), 0), pf = all.filter(r => r.predFind != null);
  const tot = { runs: all.length, launches: S('launches'), found: S('found'), missed: S('missed'), findRate: +(S('found') / Math.max(1, S('found') + S('missed'))).toFixed(2),
    predFind: pf.length ? +(pf.reduce((a, r) => a + r.predFind, 0) / pf.length).toFixed(2) : null, torpLaunched: S('torpLaunched'), ditched: S('ditched'), noDeck: S('noDeck'), jpAttacks: S('jpAttacks'), usCVlost: S('usCVlost'), jpCVlost: S('jpCVlost') };
  console.log('TOTAL', JSON.stringify(tot));
  fs.mkdirSync(path.join(__dirname, 'out'), { recursive: true }); fs.writeFileSync(path.join(__dirname, 'out', `scen_${label}.json`), JSON.stringify({ tot, all }, null, 1));
  await b.close(); srv.close();
})();
