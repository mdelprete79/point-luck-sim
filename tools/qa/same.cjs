// did a change to one ship touch another? node tools/qa/same.cjs <older copy of the code> [ships, "akagi,ddKagero"; none: every class and carrier]
// Each ship's shapes are added up in both copies, this one and the older, and the triangles of her close and her far model are counted. A worktree at the last good commit will do: git worktree add --detach <folder> <commit>
const { chromium } = require('playwright'), path = require('path'), fs = require('fs'), HERE = path.resolve(__dirname, '../..'), T = path.resolve(path.dirname(require.resolve('three')), '..');
const [, , old, ks] = process.argv;
(async () => {
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const open = async R => { const srv = await require(HERE + '/tests/serve.cjs')(path.resolve(R)), p = await b.newPage(); p.on('pageerror', e => console.log('PAGEERR', R, e.message));
    await p.route('**/*', r => { const u = r.request().url(), m = u.match(/three@0\.160\.0\/(.*)$/); if (m) return r.fulfill({ body: fs.readFileSync(path.join(T, m[1])), contentType: 'application/javascript' }); return u.startsWith('http://localhost') ? r.continue() : r.abort(); });
    const url = `http://localhost:${srv.address().port}/tools/shipyard.html?close&k=launch`; return { srv, p, fresh: async () => { await p.goto(url); await p.waitForFunction(() => window.__ready, null, { timeout: 60000 }); } }; };
  const A = await open(HERE), B = await open(old); await A.fresh();
  const keys = ks ? ks.split(',') : await A.p.evaluate(async () => { const { SHIPS } = await import('../carrier/fleet.js'), { CLASSES } = await import('../carrier/ships.js'); return [...Object.keys(SHIPS), ...Object.keys(CLASSES).filter(k => !SHIPS[k] && !/^(launch|cv)/.test(k))]; });
  const one = async (S, k) => { await S.fresh(); return S.p.evaluate(async k => { const { SHIPS, buildShip, distantShip } = await import('../carrier/fleet.js'), { warship, CLASSES } = await import('../carrier/ships.js'), F = SHIPS[k] ? [() => buildShip(k), () => distantShip(k)] : CLASSES[k] ? [() => warship(CLASSES[k], CLASSES[k].jp ? 'jp' : 'm12')] : null; if (!F) return null;
    return F.map(f => { let n = 0, h = 0; f().traverse(q => { const g = q.geometry, a = g?.attributes?.position; if (!a) return; n += (g.index ? g.index.count : a.count) / 3; for (let i = 0; i < a.array.length; i += 7) h = (h * 31 + Math.round(a.array[i] * 1000)) | 0; }); return { n, h }; }); }, k).catch(e => 'ERR ' + e.message.slice(0, 120)); };
  let bad = 0; for (const k of keys) { const [a, o] = await Promise.all([one(A, k), one(B, k)]); const s = JSON.stringify(a) === JSON.stringify(o); if (!s) bad++; console.log(k.padEnd(14), s ? 'same' : 'DIFFERENT', Array.isArray(a) ? a.map(x => Math.round(x.n)).join(' / ') : a, s ? '' : 'before ' + (Array.isArray(o) ? o.map(x => Math.round(x.n)).join(' / ') : o)); }
  console.log(bad, 'of', keys.length, 'differ'); await b.close(); A.srv.close(); B.srv.close();
})().catch(e => { console.log('FAILED', e.message.slice(0, 300)); process.exit(1); });
