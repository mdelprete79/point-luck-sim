// save in the middle of an air attack, load, and check that both runs end with the same ships hurt and the same planes left.
// (Positions are not compared: routes at sea are worked out afresh after a load.) usage: node tests/midattack.cjs [seed]
const { chromium } = require('playwright'); const path = require('path'), fs = require('fs');
const root = path.resolve(path.dirname(require.resolve('three')), '..'), seed = process.argv[2] || 3;
(async () => {
  const srv = await require(path.join(__dirname, 'serve.cjs'))(), PORT = srv.address().port, b = await chromium.launch({ ...(fs.existsSync('/opt/pw-browsers/chromium') ? { executablePath: '/opt/pw-browsers/chromium' } : {}) }), p = await b.newPage();
  p.on('pageerror', e => console.log('PAGEERR', e.message));
  await p.route('**/*', r => { const u = r.request().url(), m = u.match(/three@0\.160\.0\/(.*)$/); if (m) return r.fulfill({ body: fs.readFileSync(path.join(root, m[1])), contentType: 'application/javascript' }); return u.startsWith('http://localhost') ? r.continue() : r.abort(); });
  await p.goto(`http://localhost:${PORT}/index.html?sim&scenario=rabaul&seed=${seed}`); await p.waitForFunction(() => window.__ready, null, { timeout: 60000 });
  const out = await p.evaluate(async () => {
    const E = await import('./sim/engine.js'), res = [];
    for (let i = 0; i < 40000 && res.length < 6; i++) {
      E.step(1.7); const s = E.strikes.find(s => s.phase === 'attack' && s.battle.ei > 2 && s.battle.r.hits.length); if (!s || res.some(r => r.id === s.id)) continue;
      const b = s.battle, key = b.key || s.target, end = b.ev.at(-1).t - E.T + 0.01, unit = () => { const u = [...E.US, ...E.JP].find(x => x.id === key) || E.BASE[key.slice(5)], q = E.strikes.find(x => x.id === s.id);
        return JSON.stringify([(u.carriers || []).map(k => [k.n, k.dmg, k.f, k.d, k.t, k.hits, k.repair]), (u.shipsArr || []).map(x => [x.name, x.type, x.sunk, x.count, x.damaged]), u.air, u.dmg, q && [q.phase, q.n]]); };
      const left = b.ev.length - b.ei, snap = JSON.stringify(E.save()), before = unit(); E.step(end); const A = unit(); E.load(JSON.parse(snap)); const again = unit(); E.step(end); const B = unit();
      res.push({ id: s.id, key, eventsLeft: left, groups: b.passes.length, loadsSame: again === before, changedAfter: A !== before, same: A === B, ...(A === B ? {} : { A, B }) });
    }
    return res;
  });
  console.log(JSON.stringify(out)); await b.close(); srv.close(); process.exit(out.length && out.every(x => x.same) ? 0 : 1);
})();
