// pictures of the close-up view: load the drawn game, run steps, keep a screenshot after each
// usage: node tools/look.cjs <out prefix> '<query>' <steps.js>   (steps.js: module.exports = [{ name, run: 'script', frames: 3 }, ...]); SIZE=1000x600, PHONE=1
const { chromium, devices } = require('playwright'); const path = require('path'), fs = require('fs');
const root = path.resolve(path.dirname(require.resolve('three')), '..');
(async () => {
  const [, , out, q = '?new&scenario=rabaul&seed=1', file] = process.argv, steps = require(path.resolve(file)), [w, h] = (process.env.SIZE || '1000x600').split('x').map(Number);
  const srv = await require(path.join(__dirname, '..', 'tests', 'serve.cjs'))(), PORT = srv.address().port, t0 = Date.now(), log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(0) + 's', ...a);
  const b = await chromium.launch({ ...(fs.existsSync('/opt/pw-browsers/chromium') ? { executablePath: '/opt/pw-browsers/chromium' } : {}), args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage(process.env.PHONE ? { ...devices['iPhone 13'], deviceScaleFactor: 1 } : { viewport: { width: w, height: h } });
  p.on('pageerror', e => log('PAGEERR', e.message, (e.stack || '').split('\n')[1])); const seen = new Set(); p.on('console', m => { const t = m.text().slice(0, 900); if ((m.type() === 'error' || /THREE/.test(t)) && !/ERR_FAILED|ReadPixels|404/.test(t) && !seen.has(t)) { seen.add(t); log('CONSOLE', t); } });
  await p.route('**/*', r => { const u = r.request().url(), m = u.match(/three@0\.160\.0\/(.*)$/); if (m) return r.fulfill({ body: fs.readFileSync(path.join(root, m[1])), contentType: 'application/javascript' }); if (u.startsWith('http://localhost')) return r.continue(); return r.abort(); });
  await p.goto(`http://localhost:${PORT}/index.html${q}`); await p.waitForFunction(() => window.__ready, null, { timeout: 120000 }); log('ready');
  await p.evaluate(() => { document.querySelector('#opener')?.style.setProperty('display', 'none'); window.__fr = 0; const f = () => { window.__fr++; requestAnimationFrame(f); }; f(); });
  const go = async steps => { for (const s of steps) { const r = s.run ? await p.evaluate(s.run) : null; const n = await p.evaluate(() => window.__fr); if (s.until) await p.waitForFunction(s.until, null, { timeout: 170000 }); await p.waitForFunction(k => window.__fr >= k, n + (s.frames || 3), { timeout: 170000 }); if (s.shot !== false) await p.screenshot({ path: `${out}${s.name}.png`, timeout: 120000 }); log(s.name, r == null ? '' : JSON.stringify(r).slice(0, 1500)); }
  }; await go(steps);
  // HOT=1: the game stays open; every time the steps file is written anew its steps are run (seconds instead of minutes), until it holds none
  for (let m = fs.statSync(file).mtimeMs; process.env.HOT;) { await new Promise(r => setTimeout(r, 300)); const n = fs.statSync(file).mtimeMs; if (n === m) continue; m = n; delete require.cache[path.resolve(file)]; let L; try { L = require(path.resolve(file)); } catch (e) { log('STEPS', e.message); continue; } if (!L.length) break; await go(L).catch(e => log('FAILED', e.message)); log('done'); }
  if (process.env.OUT) fs.writeFileSync(process.env.OUT, JSON.stringify(await p.evaluate(() => window.__out)));
  await b.close(); srv.close();
})().catch(e => { console.log('FAILED', e.message); process.exit(1); });
