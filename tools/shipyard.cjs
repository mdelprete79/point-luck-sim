// render ship models from tools/shipyard.html: node tools/shipyard.cjs out.png 'k=bbNC,bbSD&v=q' [width height]
const { chromium } = require('playwright'); const path = require('path'), fs = require('fs');
const root = path.resolve(path.dirname(require.resolve('three')), '..');
(async () => {
  const srv = await require(path.join(__dirname, '..', 'tests', 'serve.cjs'))(); const PORT = srv.address().port;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: +(process.argv[4] || 1000), height: +(process.argv[5] || 600) } });
  p.on('pageerror', e => e.message !== 'done' && console.log('PAGEERR', e.message));
  p.on('console', m => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 300)); });
  await p.route('**/*', r => { const u = r.request().url(); const m = u.match(/three@0\.160\.0\/(.*)$/); if (m) return r.fulfill({ body: fs.readFileSync(path.join(root, m[1])), contentType: 'application/javascript' }); if (u.startsWith('http://localhost')) return r.continue(); return r.abort(); });
  await p.goto(`http://localhost:${PORT}/tools/${process.env.PAGE || "shipyard"}.html?` + (process.argv[3] || ''));
  await p.waitForFunction(() => window.__ready, null, { timeout: 120000 });
  console.log(JSON.stringify(await p.evaluate(() => window.__info)));
  await p.screenshot({ path: process.argv[2], omitBackground: !!process.env.CLEAR });
  await b.close(); srv.close();
})();
