// Pull real commander decisions out of ordinary simulated campaigns (no staged situations).
// usage: node tests/traces.cjs <dir> <seed> [days=365]
const { chromium } = require('playwright'); const path = require('path'), fs = require('fs');
const root = require('path').resolve(require('path').dirname(require.resolve('three')), '..');
const dir = process.argv[2] || require('path').join(__dirname, '..'), seed = +(process.argv[3] || 1), days = +(process.argv[4] || 365);
(async () => {
  const srv = await require(require('path').join(__dirname, '..', 'tests', 'serve.cjs'))(dir); const PORT = srv.address().port;
  const b = await chromium.launch({ ...(require('fs').existsSync('/opt/pw-browsers/chromium') ? { executablePath: '/opt/pw-browsers/chromium' } : {}), args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 800, height: 600 } });
  p.on('pageerror', e => console.log('PAGEERR', e.message));
  await p.route('**/*', r => { const u = r.request().url(); const m = u.match(/three@0\.160\.0\/(.*)$/); if (m) return r.fulfill({ body: fs.readFileSync(path.join(root, m[1])), contentType: 'application/javascript' }); if (u.startsWith('http://localhost')) return r.continue(); return r.abort(); });
  await p.goto(`http://localhost:${PORT}/index.html?new&sim&seed=${seed}`);
  await p.waitForFunction(() => window.__g && window.__g.traces, null, { timeout: 120000 });
  const out = await p.evaluate(async (days) => {
    const g = window.__g, all = [], seen = new Set();
    g.brainCtx.setPriorities('staff', { priorities: [{ area: 'Hawaii and Midway', aim: 'defend' }, { area: 'Central Pacific', aim: 'raid' }, { area: 'Line to Australia', aim: 'defend' }, { area: 'Coral Sea', aim: 'defend' }] });
    const grab = () => { for (const t of g.traces) if (!seen.has(t)) { seen.add(t); all.push(JSON.parse(JSON.stringify(t))); } };
    for (let d = 0; d < days; d++) { g.ff(1440); grab(); }
    return all;
  }, days);
  fs.mkdirSync(require('path').join(__dirname, '..', 'tests', 'out'), { recursive: true });
  fs.writeFileSync(require('path').join(__dirname, '..', 'tests', 'out', `traces_s${seed}.json`), JSON.stringify(out, null, 1));
  const by = {}; for (const t of out) { const k = `${t.actor && t.actor.side}/${t.actor && t.actor.type}/${t.event}/${t.chosen && (t.chosen.kind || t.chosen.name || t.chosen)}`; by[k] = (by[k] || 0) + 1; }
  console.log(`seed ${seed}: ${out.length} decisions`); console.log(Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, v]) => `${v}\t${k}`).join('\n'));
  await b.close(); srv.close();
})();
