// Whatever can be built at a base has a place there and shows: every base on the map, every step up to its limit, on its real ground.
//   node tools/tquick.cjs tests/shows.js '?new&sim&seed=1'          (20 s)
(async () => {
  const E = __g.engine, U = await import('./view/upkeep.js'), SEA = await import('./sim/seabees.js'), { planQuays } = await import('./view/quayside.js'), { devOf } = await import('./view/field.js'), PORTS = (await import('./view/ports.js')).default, J = await (await fetch('land/terrain.json')).json(), bad = [], seen = new Set(); let steps = 0;
  const merc = a => Math.log(Math.tan(Math.PI / 4 + a * Math.PI / 360)) * 180 / Math.PI;
  for (const [name, q] of Object.entries(J)) {
    const [lo0, la0, lo1, la1] = q.box, n = q.n, side = (lo1 - lo0) * 111320 * Math.cos((la0 + la1) * Math.PI / 360), y1 = merc(la1), at = v => ({ x: (v[1] - lo0) / (lo1 - lo0) * side, z: (y1 - merc(v[0])) / (y1 - merc(la0)) * side });
    const im = await createImageBitmap(await (await fetch(`land/t_${name}_h.png`)).blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }), c = new OffscreenCanvas(n, n).getContext('2d'); c.drawImage(im, 0, 0); im.close(); const d = c.getImageData(0, 0, n, n).data;
    const get = f => (x, z) => { const u = Math.max(0, Math.min(n - 1.001, x / side * n - .5)), v = Math.max(0, Math.min(n - 1.001, z / side * n - .5)), i = u | 0, j = v | 0, a = u - i, b = v - j, g = (i, j) => f((j * n + i) * 4); return (g(i, j) * (1 - a) + g(i + 1, j) * a) * (1 - b) + (g(i, j + 1) * (1 - a) + g(i + 1, j + 1) * a) * b; }, sd = get(k => (d[k + 2] - 128) * 10), h = get(k => (d[k] * 256 + d[k + 1]) / 2);
    for (const o of q.sites || []) { const b = E.BASES.find(b => b.id === o.base); if (!b) continue; seen.add(b.id); if (b.plots || PORTS[name] && o.base === name) continue; const top = b.top, no = t => bad.push(`${b.id}: ${t}`), was = { port: o.size?.[0] || 0, airfield: o.size?.[1] || 0 }; steps += SEA.kindsOf(b).reduce((s, k) => s + Math.max(0, top[k] - (b[k] || 0)), 0);
      if (!o.town) { no('no town'); continue; }
      // the port: more docks at every step, and a pier that leaves the land
      const lay = p => { const s = { base: b.id, was, dock: U.docks({ ...b, port: p }), quay: (o.piers || []).map(v => ({ ...at(v), d: v[2], len: v[3] })) }; const Q = planQuays([s], { sd, h, coral: q.coral, no: () => false }); return JSON.stringify([s.piers.map(p => [p.len, p.h, p.tw]), Q.map(y => [y.v0, y.v1, y.port])]); };
      for (let p = b.port || 0; p < top.port; p++) { const a = lay(p), z = lay(p + 1); if (a === z) no(`port ${p} to ${p + 1} changes nothing`); if (/^\[\[\]/.test(z)) no(`port ${p + 1} has no pier`); }
      if (U.docks({ ...b, port: 0 })) no('a pier without a port');
      // the tanks: two more at every step up to six, dry and clear of the runways
      if (top.fuel > (b.fuel || 0)) { if (!o.tanks) no('no place for tanks'); else { const strip = (x, z) => o.fields.some(f => { const p = at(f.at), a = x - p.x, e = z - p.z; return Math.abs(a * Math.cos(f.a) + e * Math.sin(f.a)) < f.len / 2 + 30 && Math.abs(-a * Math.sin(f.a) + e * Math.cos(f.a)) < f.wide / 2 + 25; }), t = at(o.tanks); for (const [x, z] of U.tankPlaces(t, sd, strip)) if (sd(x, z) <= 12 || strip(x, z) || Math.hypot(x - t.x, z - t.z) > 420) no('a tank in the water, on a runway or far away'); } for (let f = b.fuel || 0; f < Math.min(3, top.fuel); f++) if (!(U.TANKS[f + 1] > U.TANKS[f])) no(`fuel ${f + 1} changes nothing`); }
      // the airfield: another strip, or more on the one there is
      const air = p => JSON.stringify(o.fields.filter((f, i) => p >= (f.min ?? i + 1)).map(f => devOf(f, { gained: p - was.airfield, held: 0 }).toFixed(2))); for (let p = b.airfield || 0; p < top.airfield; p++) if (air(p) === air(p + 1) && !/^\["1.00"/.test(air(p)) /* a finished station, in Japan */) no(`airfield ${p} to ${p + 1} changes nothing: ${air(p)}`);
      if (b.strip === false && o.fields.length) no('marked as having no room for a runway, but has one'); if (b.seaplanes && !o.slip) no('no place for the seaplane ramp');
    } }
  const lost = E.BASES.filter(b => !seen.has(b.id) && Object.values(b.top).some(v => v)).map(b => b.id); if (lost.length) bad.push('no ground at all: ' + lost.join(', '));
  return `${seen.size} bases, ${steps} steps\n${bad.length ? bad.map(t => 'FAIL ' + t).join('\n') : 'all ok'}`;
})()
