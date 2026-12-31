// fast test: load the game in sim mode, run a script, print the result
const { chromium } = require('playwright'); const path = require('path'), fs = require('fs');
const root = require('path').resolve(require('path').dirname(require.resolve('three')), '..');
(async () => {
  const srv = await require(require('path').join(__dirname, '..', 'tests', 'serve.cjs'))(); const PORT = srv.address().port;
  const t0 = Date.now();
  const b = await chromium.launch({ ...(require('fs').existsSync('/opt/pw-browsers/chromium') ? { executablePath: '/opt/pw-browsers/chromium' } : {}), args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 800, height: 600 } });
  p.on('pageerror', e => console.log('PAGEERR', e.message, (e.stack || '').split('\n').slice(0, 5).join(' | ')));
  p.on('console', m => { if (m.type() === 'error' && !/ERR_FAILED/.test(m.text())) console.log('CONSOLE', m.text().slice(0, 300)); });
  await p.route('**/*', r => { const u = r.request().url(); const m = u.match(/three@0\.160\.0\/(.*)$/); if (m) return r.fulfill({ body: fs.readFileSync(path.join(root, m[1])), contentType: 'application/javascript' }); if (u.startsWith('http://localhost')) return r.continue(); return r.abort(); });
  await p.goto(`http://localhost:${PORT}/index.html` + (process.argv[3] || '?new&sim'));
  await p.waitForFunction(() => window.__ready, null, { timeout: 120000 });
  const t1 = Date.now();
  const code = process.argv[2] ? (fs.existsSync(process.argv[2]) ? fs.readFileSync(process.argv[2], 'utf8') : process.argv[2]) : '"loaded"';
  console.log(await p.evaluate(code));
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT, timeout: 240000 }); // SHOT=file.png to keep a picture
  console.log(`load ${((t1 - t0) / 1000).toFixed(1)}s, run ${((Date.now() - t1) / 1000).toFixed(1)}s`);
  await b.close(); if (srv) srv.close();
})();
