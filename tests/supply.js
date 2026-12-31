// supply and mission choices: a base with an enemy force parked off it runs down and starves, then recovers; an idle force's question has real answers.
// node tools/tquick.cjs tests/supply.js '?new&sim&seed=2'
(async () => { const E = await import('./sim/engine.js'), g = window.__g, L = [], ok = (n, c, x = '') => L.push((c ? 'ok   ' : 'FAIL ') + n + ' ' + x), B = E.BASE;
  g.brainCtx.setPriorities('staff', { priorities: [{ area: 'Central Pacific', aim: 'raid' }, { area: 'Line to Australia', aim: 'defend' }, { area: 'Hawaii and Midway', aim: 'defend' }] });
  const asked = () => E.proposals.filter(p => !p.done && p.choices); let d = 0; while (!asked().length && d++ < 1400) g.ff(60);
  const p = asked()[0]; ok('an idle force asks where next', !!p, p ? `day ${Math.round(d / 24)}: ${p.short} [${p.choices.map(c => `${c.label} (${c.sub})`)}]` : '');
  if (p) { const k = p.u.cmdr, m = p.msg, n0 = E.proposals.length; const F = (await import('./brain.js')).__internal, L0 = p.choices.map(c => c.label);
    ok('typed answers', F.pendingAnswer('stay and rest', L0) === 'Stay in port' && F.pendingAnswer('yes', L0) === L0[0] && F.pendingAnswer(L0[0].toLowerCase().replace(/^\w+ /, ''), L0) === L0[0]);
    ok('it is saved', JSON.stringify(E.save().proposals).includes('Stay in port')); g.answer(k, 'Stay in port'); const u = p.u; for (let i = 0; i < 6; i++) g.ff(1440);
    ok('rest is respected', u.inPort && !E.proposals.some(q => q !== p && q.u === u && q.choices && q.t > p.t), `${u.short} rest until ${E.dateTxt(u.rest.t)}`); }
  const q = (() => { let n = 0; while (!asked().some(x => x.choices.length > 2) && n++ < 2100) g.ff(60); return asked().find(x => x.choices.length > 2); })();
  if (q) { const c = q.choices[1]; g.answer(q.u.cmdr, c.label); ok('the second choice is carried out', q.u.order.posture === (c.do.mission.kind === 'raid' ? 'raid' : c.do.mission.kind === 'patrol' ? 'patrol' : q.u.order.posture), c.label + ' -> ' + q.u.order.posture); } else ok('a question with two missions', false);
  const b = B.kwajalein, u = E.US.find(x => x.carriers.length), at = { lat: b.lat, lon: b.lon + 2 }, hist = []; b.air.fighter = b.air.bomber = 0; // a carrier force kept off Wotje by hand
  for (let i = 0; i < 40; i++) { Object.assign(u, at, { inPort: null, fuel: 1 }); for (const k of u.carriers) k.dmg = 0; u.raid = null; E.setOrder(u, { posture: 'patrol', obj: at, r: 50 }); g.ff(1440); if (i % 8 === 7) hist.push(`${Math.round(b.sup * 100)}%/${(+b.garrison).toFixed(1)}/${b.air.bomber + b.air.fighter + b.air.patrol}pl`); }
  ok('a base with carriers off it runs down', b.sup < 0.5, hist.join(' ')); Object.assign(u, { lat: 21, lon: -158 }); E.setOrder(u, { posture: 'return' }); for (let i = 0; i < 25; i++) g.ff(1440); ok('and recovers', b.sup > 0.5, Math.round(b.sup * 100) + '%');
  L.push(E.BASES.filter(x => x.sup < 0.9).map(x => `${x.short} ${Math.round(x.sup * 100)}%`).join(', ')); L.push(E.news.filter(n => /supplies|running short|starving/i.test(n.text)).map(n => E.dateTxt(n.t).replace(/, 1942/, '') + ' ' + n.text).join(' | ')); return L.join('\n'); })()
