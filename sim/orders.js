// Point Luck: the Admiral's orders to a task force, in the plain form the chat gives them (brain.js: { posture, objective, target, ... }):
// one order made into the engine's own, and a list of them carried out one after the other, each with its date or its end, with
// what to do if something happens on the way. No decision is taken here: every order runs through decide() like any other, and what
// is watched for is only what the force itself believes (its contacts, its fuel, its damage, that it has been found).
// The engine gives itself as X; the list is kept on the force as u.todo and saved with her:
//   { t, cur: the order being carried out | null (waiting for the next one's day), list: [orders to come], ifs: [{ when, do, place, fuel, resume, t }] }
import { gdist, gdest, compass, andList } from './geo.js';

const DIRS = { north: 0, northeast: 45, east: 90, southeast: 135, south: 180, southwest: 225, west: 270, northwest: 315 };
const OPEN = ['patrol', 'strike', 'screen', 'support']; // these have no end of their own
/** days an order without an end lasts when another is to follow and he gave neither; hours in hand for a date; fuel to sail with, and the least when a date presses; hours after a strike with nobody left to hit; days before he is told that we still wait for a friend */
export const P = { stay: 3, hunt: 5, early: 8, way: 1.15, fuel: 0.9, least: 0.5, quiet: 12, reach: 400, wait: 7 };

/** what a raid may be sent for, and how large it may be, in the words of the order itself */
export const RAID_AIMS = { ships: 'The ships in port are the target, the field second', field: 'The airfield and the planes on it are the target', port: 'The docks are the target', fuel: 'Their fuel and stores are the target' };
export const RAID_SIZES = { light: 'A light raid: about half our bombers go, the rest stay ready for their carriers', heavy: 'A heavy raid: everything goes, and goes again the same day if it can' };

export function createOrders(X) {
  const escort = p => p === 'screen' || p === 'support', baseOf = p => p && X.BASE[X.PLACES[p.name]?.base];
  function findPlace(name) {
    if (!name) return null; const t = String(name).toLowerCase().trim(), L = Object.entries(X.ALLPLACES), at = ([n, p]) => ({ name: n, lat: p.lat, lon: p.lon });
    const e = L.find(([n, p]) => n.toLowerCase() === t || (p.alias || []).includes(t)) || L.find(([n, p]) => t.includes(n.toLowerCase()) || n.toLowerCase().includes(t) || (p.alias || []).some(a => t.includes(a))); return e ? at(e) : null;
  }
  function findThing(name) {
    const t = String(name || '').toLowerCase().replace(/\s+/g, '');
    for (const u of X.US) if (t.includes(u.id) || t.includes(u.short.toLowerCase().replace(/\s+/g, '')) || t.includes(X.CMDRS[u.cmdr].name.toLowerCase())) return { name: u.name, lat: u.lat, lon: u.lon };
    const fresh = X.contacts.filter(c => !c.forecast && X.T - c.t < 1440).sort((a, b) => b.t - a.t); if (/enemy|carrier|kidobutai|japanese/.test(t)) { const c = freshestCarriers() || fresh[0]; if (c) return { name: c.label, lat: c.lat, lon: c.lon }; }
    for (const c of fresh) if (t.includes(c.label.toLowerCase().replace(/[\s?]/g, ''))) return { name: c.label, lat: c.lat, lon: c.lon };
    return findPlace(name);
  }
  const freshestCarriers = () => X.contacts.filter(c => !c.forecast && /carrier/i.test(c.label || '') && X.T - c.t < 24 * 60).sort((a, b) => b.t - a.t)[0] || null; // our belief, not the truth
  const fail = error => ({ ok: false, error });
  /** one order in the chat's form made into the engine's, for this force as things stand: { ok, d } or { ok: false, error } */
  function toOrder(u, o) {
    const T = X.T, d = JSON.parse(JSON.stringify(u.order)), ob = o.objective; /* note: what of it he cannot do as said */ let note = null; d.posture = o.posture === 'port' ? 'return' : o.posture;
    if (!o.merge) delete d.mergeInto; // any new order replaces a pending merge
    delete d.notBefore; if (o.speed != null && o.speed !== '') d.speed = o.speed; else delete d.speed; // an ordered passage speed holds for this order only
    if (d.posture === 'return') {
      let b = null;
      if (ob && (ob.place || ob.name)) { b = baseOf(findPlace(ob.place || ob.name)); if (!b) return fail(`unknown base "${ob.place || ob.name}"`); if (!X.friendly(b)) return fail(`${b.short} is not in friendly hands`); }
      else if (o.posture === 'port') return fail('port needs a named base');
      b = b || X.returnBase(u); d.base = b.id; d.obj = { lat: b.lat, lon: b.lon }; d.objName = b.short; delete d.screenOf;
    } else if (d.posture === 'raid') {
      const nm = ob && (ob.place || ob.name), b = baseOf(findPlace(nm));
      if (!b) return fail(nm ? `unknown base "${nm}"` : 'a raid needs a target base');
      if (b.owner !== 'jp') return fail(`${b.short} is not held by the Japanese`);
      if (!u.carriers.length) return fail(`${u.short} has no carriers, and a raid is flown from carriers`);
      d.raidBase = b.id; d.obj = { lat: b.lat, lon: b.lon }; d.objName = b.short; d.r = 0; if (u.inPort) d.home = u.inPort; delete d.screenOf;
      const nb = baseOf(findPlace(o.then)); if (nb && X.friendly(nb)) d.next = nb.id; else delete d.next; // the port he wants us in afterwards
      if (RAID_AIMS[o.target]) d.aim = o.target; else delete d.aim; // what he wants hit there
      if (RAID_SIZES[o.size]) d.size = o.size; else delete d.size;
      if (d.aim === 'field' && !b.airfield || d.aim === 'port' && !b.port) { note = `There ${d.aim === 'field' ? 'is no runway' : 'are no docks'} at ${b.short}, so we hit what there is.`; delete d.aim; }
      if (o.ambush || !d.next && (d.ambush || d.ambushUntil)) d.ambush = true; else delete d.ambush; // after the raid, lie in wait for the carriers they send after us: once it is her job it stays so for the next raid too, unless he names a port for afterwards
      if (o.on != null) d.notBefore = o.on; // the morning he named: the run in waits for it (raidAI)
    } else if (escort(d.posture)) {
      const others = X.US.filter(x => x !== u).sort((a, b) => gdist(u, a) - gdist(u, b)), t = others.find(x => x.id === o.screenOf) || (!o.screenOf && others[0]); if (!t) return fail(o.screenOf ? `there is no task force ${o.screenOf} any more` : `no other task force to ${d.posture}`); d.screenOf = t.id;
      // "combine with TF x": close with her, and the staff merges the two once together; if she is already closing on us, we wait for her rather than the two chasing each other
      if (o.merge) { d.mergeInto = d.screenOf; if (escort(t.order.posture) && t.order.screenOf === u.id) { d.posture = 'patrol'; d.obj = { lat: u.lat, lon: u.lon }; d.objName = X.describePos(u); d.r = 30; delete d.screenOf; } } else delete d.mergeInto;
    } else {
      delete d.screenOf;
      // "strike the enemy carriers": go for the freshest carrier track we hold, close and launch; the track is named in the order, so the commander's decisions weigh it as an attack the Admiral ordered
      delete d.attackOn; delete d.attackOrdered; delete d.hunt; delete d.near; delete d.defend;
      if (d.posture === 'strike' && (o.target === 'carriers' || (!ob && u.order.posture !== 'strike'))) {
        const bt = X.bestTarget({ ...u, targetRef: null }), c = freshestCarriers();
        if (bt && bt.g.carriers) { d.obj = { lat: bt.c.lat, lon: bt.c.lon }; d.objName = 'the enemy carriers'; d.attackOn = bt.c.id; d.attackOrdered = true; }
        else if (c) { d.obj = { lat: c.lat, lon: c.lon }; d.objName = c.label.replace(/\?$/, ''); }
        else if (!ob) { const keep = u.order.obj && !u.inPort ? u.order : null; d.obj = keep ? { ...keep.obj } : { lat: u.lat, lon: u.lon }; d.objName = keep?.objName || X.describePos(d.obj); }
        if (o.target === 'carriers' && !d.attackOn) d.hunt = true; // a standing order: whatever carriers turn up next are the ones he ordered us to attack (bound when they are found)
      }
      if (ob && o.target !== 'carriers') {
        if (ob.relative) { const p = /^(here|present position|our (present )?position|current position)$/i.test(String(ob.relative.place).trim()) ? { lat: u.lat, lon: u.lon, here: true } : findPlace(ob.relative.place); if (!p) return fail(`unknown place "${ob.relative.place}"`); d.obj = gdest(p, ob.relative.bearing, ob.relative.miles); if (p.here) d.obj = X.nearestWater(d.obj); d.objName = p.here ? X.describePos(d.obj) : `${Math.round(ob.relative.miles)} miles ${compass(ob.relative.bearing)} of ${p.name}`; }
        else if (/^here$/i.test(ob.place || '')) { d.obj = { lat: u.lat, lon: u.lon }; d.objName = X.describePos(u); }
        else if (ob.place && !isFinite(ob.lat)) { const p = findPlace(ob.place) || findThing(ob.place); if (!p) return fail(`unknown place "${ob.place}"`); d.obj = { lat: p.lat, lon: p.lon }; d.objName = p.name; }
        else if (isFinite(ob.lat) && isFinite(ob.lon)) { d.obj = { lat: +ob.lat, lon: +ob.lon }; d.objName = ob.name || X.describePos(d.obj); }
      } else if (u.inPort && d.obj && gdist(d.obj, u) < 30) { d.obj = gdest(u, 0, 0); d.objName = X.describePos(u); }
      if (o.radiusMiles) { d.r = Math.max(50, Math.min(400, Math.round(o.radiusMiles))); d.rSaid = true; } else delete d.rSaid;
      // "attack the cruiser force", "strike the ships near Truk": whatever ships of theirs are at sea, nearest the place he named (bound to a track in the engine)
      if (o.target === 'surface' && d.posture === 'strike') { d.hunt = 'ships'; if (ob) d.near = { ...d.obj }; else if (!d.obj) { d.obj = { lat: u.lat, lon: u.lon }; d.objName = X.describePos(u); } }
      // an intent for a place ("stop the landing at Rabaul", "defend Port Moresby"): the area is his, and so are the station, the hunt and the strikes
      if (o.defend && d.posture === 'strike' && ob) { d.defend = true; d.hunt = true; if (!o.radiusMiles) d.r = 300; }
      if (!d.r) d.r = 150;
      if (d.posture === 'strike' && !ob && !d.hunt) { const bt = X.bestTarget({ ...u, targetRef: null }); if (bt) { d.obj = { lat: bt.c.lat, lon: bt.c.lon }; d.objName = bt.g.carriers ? 'the enemy carriers' : 'the ' + bt.g.label.toLowerCase(); } }
    }
    // the way in, as ordered: a bearing from the objective we come in from, and/or a place to go by
    delete d.approach; delete d.via; if (escort(d.posture)) return { ok: true, d, note };
    const ab = o.approach == null || o.approach === '' ? null : isFinite(+o.approach) ? ((+o.approach % 360) + 360) % 360 : DIRS[String(o.approach).toLowerCase().replace(/[^a-z]/g, '')]; if (ab != null) d.approach = ab;
    if (o.via) { const p = findPlace(o.via); if (!p) return fail(`unknown place "${o.via}"`); d.via = { name: p.name, lat: p.lat, lon: p.lon }; }
    return { ok: true, d, note };
  }
  /** is it the order she has already? */
  const same = (a, b) => ['posture', 'mergeInto', 'speed', 'r', 'screenOf', 'approach', 'aim', 'size', 'next', 'raidBase', 'notBefore'].every(k => (a[k] ?? null) === (b[k] ?? null)) && ['ambush', 'defend'].every(k => !!a[k] === !!b[k]) && a.via?.name === b.via?.name && (a.hunt || '') === (b.hunt || '') && (a.attackOn || null) === (b.attackOn || null) && !!a.obj === !!b.obj && (!a.obj || gdist(a.obj, b.obj) <= 3);

  /* ---------------- dates ---------------- */
  const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  /** midnight at the start of the day he named: "1942-02-03", "February 3", "the 3rd", "tomorrow", "in 4 days" */
  function dayOf(s) {
    if (s == null || s === '') return null; const t = String(s).toLowerCase().trim(), today = Math.floor(X.T / 1440) * 1440; let m;
    if (/^today|tonight/.test(t)) return today; if (/^tomorrow/.test(t)) return today + 1440; if ((m = t.match(/^in (\d+) days?/))) return today + m[1] * 1440;
    const at = (mo, d) => mo >= 0 && mo < 12 && d >= 1 && d <= 31 ? X.tOf(`1942-${String(mo + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`) : null;
    if ((m = t.match(/^\d{4}-(\d\d?)-(\d\d?)/))) return at(m[1] - 1, +m[2]);
    if ((m = t.match(/\b([a-z]{3})[a-z]*\.?\s+(\d\d?)/)) && MON.includes(m[1])) return at(MON.indexOf(m[1]), +m[2]); if ((m = t.match(/\b(\d\d?)(?:st|nd|rd|th)?\s+(?:of\s+)?([a-z]{3})/)) && MON.includes(m[2])) return at(MON.indexOf(m[2]), +m[1]);
    if ((m = t.match(/^(?:the\s+)?(\d\d?)(?:st|nd|rd|th)?$/))) { const now = X.dOf(X.T), d = +m[1]; return at(now.getUTCMonth() + (d < now.getUTCDate() ? 1 : 0), d); }
    return null;
  }
  /** the steps as they are kept: dates as minutes, a force to wait for as its id; or an error */
  function read(u, o, n) {
    const s = { ...o }, e = m => ({ error: n > 1 ? `order ${n}: ${m}` : m });
    for (const k of ['on', 'until']) if (o[k] != null && o[k] !== '') { const t = dayOf(o[k]); if (t == null) return e(`I cannot read the date "${o[k]}"`); if (t < Math.floor(X.T / 1440) * 1440) return e(`${X.dateTxt(t)} is past`); s[k] = k === 'until' ? t + 720 : t; } else delete s[k];
    if (+o.days > 0) s.days = Math.min(90, +o.days); else delete s.days; if (!s.meet) delete s.meet;
    const r = toOrder(u, s); return r.ok ? { s } : e(r.error);
  }

  /* ---------------- how long, and when to leave ---------------- */
  const goalOf = (u, s) => { const r = toOrder(u, s), d = r.d; return !r.ok ? null : escort(d.posture) ? X.US.find(x => x.id === d.screenOf) : d.obj; };
  const wayH = (u, to, less = 0) => { let a = u, n = 0; for (const p of [...X.pathFor(true, u, to), to]) { n += gdist(a, p); a = p; } return Math.max(0, n - less) * P.way / X.transitKn(u, { posture: 'patrol' }); };
  /** the first dawn over a place on the day he named */
  const dawnOn = (t, lon) => t + ((X.DAWN - ((t / 60 + (((lon + 360) % 360) - 202.5) / 15) % 24 + 24) % 24) + 24) % 24 * 60;
  /** when she has to sail to keep a date; for a raid, to be at the edge of the night run the evening before */
  function leaveAt(u, s) { const to = goalOf(u, s); if (!to) return s.on; return s.posture === 'raid' ? dawnOn(s.on, to.lon) - (240 / Math.max(10, u.fast - 3) + 3 + P.early + wayH(u, to, 380)) * 60 : s.on - (P.early + wayH(u, to)) * 60; }
  const hurt = u => u.carriers.filter(k => k.dmg === 1), aloft = u => X.strikes.some(s => s.home === u.id && s.side === 'us') || !!u.pendingLaunch;
  /** in port, filled up and mended; dated: her date presses, so half full will do */
  function fit(u, dated) {
    const b = X.BASE[u.inPort]; if (!b) return false;
    if (hurt(u).length) { const td = u.todo; if (!td.told) { td.told = true; X.say(u, `${andList(hurt(u).map(k => k.n))} must be mended first. The rest of your orders waits for that.`); } return false; }
    return u.fuel >= (dated ? P.least : P.fuel) || b.fuel < 2;
  }

  /* ---------------- in words ---------------- */
  const tf = id => X.US.find(x => x.id === id)?.short || String(id).replace(/^tf/i, 'TF ');
  /** an order to come, in a few words */
  function brief(u, s, dates = true) {
    const ob = s.objective, n = ob?.relative ? `${Math.round(ob.relative.miles)} miles ${compass(ob.relative.bearing)} of ${findPlace(ob.relative.place)?.name || 'here'}` : ob?.place ? /^here$/i.test(ob.place) ? 'here' : findPlace(ob.place)?.name || ob.place : ob?.name || (isFinite(ob?.lat) ? X.describePos(ob) : '');
    const p = s.posture, w = p === 'raid' ? `raid ${n}${s.target === 'ships' ? ', for the ships in port' : ''}` : p === 'port' || p === 'return' ? `put in at ${n || 'the nearest port with oil'}` : p === 'patrol' ? n === 'here' ? 'hold here' : `patrol ${/^\d/.test(n) ? n : 'around ' + n}`
      : p === 'screen' ? s.merge ? `join ${tf(s.screenOf)} and merge` : `stay with ${tf(s.screenOf)}` : p === 'support' ? `support ${tf(s.screenOf)}` : s.target === 'carriers' ? 'go after their carriers' : s.target === 'surface' ? `go after their ships${n ? ' near ' + n : ''}` : s.defend ? `operate around ${n}` : `strike the enemy${n ? ' near ' + n : ''}`;
    return w + (dates ? when(s) : '');
  }
  const ends = s => s.until ? `, until ${X.dateTxt(s.until)}` : s.days ? `, for ${s.days} day${s.days > 1 ? 's' : ''}` : '';
  const when = s => `${s.meet ? `, once ${tf(s.meet)} is with us` : ''}${s.on != null ? s.posture === 'raid' ? ` at dawn on ${X.dateTxt(s.on)}` : `, there by ${X.dateTxt(s.on)}` : ''}${ends(s)}`;
  const IF = { carriers: 'their carriers are found', spotted: 'we are found', damaged: 'a carrier is hit', fuel: 'fuel is down' };
  const ifWords = i => `If ${i.when === 'fuel' ? `fuel falls to ${i.fuel}%` : IF[i.when]}: ${i.do === 'attack' ? `go for them${i.resume ? ', then carry on' : ''}` : i.do === 'next' ? 'go on to the next order' : `put in at ${findPlace(i.place)?.name || 'the nearest port with oil'}`}`;
  /** what comes after her present order: ". Then ...; then .... If ...: ..." or nothing */
  function words(u) {
    const td = u.todo; if (!td) return ''; return (td.cur ? ends(td.cur) : '') + coming(u);
  }
  function coming(u) {
    const td = u.todo; if (!td) return ''; const L = td.list.slice(), same1 = td.cur?.posture === 'raid' && td.cur.then && L[0] && ['port', 'return'].includes(L[0].posture) && u.order.posture === 'raid'; if (same1) L.shift(); // the raid's own words have it
    return `${L.length ? `. Then ${L.map(s => brief(u, s)).join('; then ')}` : ''}${td.ifs.length ? '. ' + td.ifs.map(ifWords).join('. ') : ''}`;
  }

  /* ---------------- giving them ---------------- */
  const keep = u => { const td = u.todo; if (td && !td.list.length && !td.ifs.length && !(td.cur && (td.cur.until || td.cur.days || escort(td.cur.posture)))) u.todo = null; }; // (staying with a friend holds for as long as he says nothing else: see over)
  /** the order at the head of the list is taken up. Her todo is put back after setOrder, which clears it for every other order of his */
  function start(u, s, rest, ifs) {
    const L = rest, nx = L[0], step = { ...s, t0: X.T };
    if (s.posture === 'raid' && !s.then && !s.ambush && nx && nx.on == null && ['port', 'return'].includes(nx.posture)) step.then = nx.objective?.place || nx.objective?.name || undefined; // where she goes when it is over, so that she reckons her fuel by it
    if (OPEN.includes(s.posture) && L.length && L[0].on == null && !s.merge && !s.until && !s.days) step.days = s.posture === 'strike' && s.target ? P.hunt : P.stay;
    const r = toOrder(u, step); if (!r.ok) return r; if (escort(s.posture)) step.screenOf = r.d.screenOf || r.d.mergeInto || s.screenOf; const changed = !same(r.d, u.order);
    if (changed) X.setOrder(u, r.d, true); u.todo = { t: u.todo?.t ?? X.T, cur: step, list: L, ifs }; keep(u); return { ok: true, changed, note: r.note };
  }
  /** his orders to one force: { orders: [..], add: after what she has, ifs: [..] }. { ok, changed, waits: she sails later, late: a date she cannot keep } or an error, and then nothing is changed */
  function give(u, plan) {
    const steps = [], notes = [], had = u.todo; let n = 0;
    for (const o of plan.orders || []) { const r = read(u, o, (plan.orders.length > 1 || plan.add) ? ++n : 1); if (r.error) return fail(r.error); if (r.s.meet && !X.US.some(x => x.id === r.s.meet && x !== u)) return fail(`no task force called "${r.s.meet}" to wait for`); steps.push(r.s); }
    for (let i = 1; i < steps.length; i++) if (steps[i].on != null && steps[i - 1].on != null && steps[i].on < steps[i - 1].on) return fail('the dates are not in order');
    const ifs = []; for (const i of plan.ifs || []) { if (!IF[i.when] || !['attack', 'home', 'next'].includes(i.do)) return fail('I cannot watch for that: only enemy carriers found, being found ourselves, a carrier hit, or fuel'); if (i.do === 'home' && i.place) { const b = baseOf(findPlace(i.place)); if (!b || !X.friendly(b)) return fail(`${i.place} is no port of ours`); } ifs.push({ ...i, fuel: i.when === 'fuel' ? Math.max(20, Math.min(90, Math.round(+i.fuel || 50))) : undefined, t: X.T }); }
    if (!steps.length && !ifs.length) return fail('no order given');
    if (plan.add || !steps.length) {
      const o = u.order, cur = had ? had.cur : { posture: o.posture, t0: u.portSince ?? X.T, own: true }; if (cur && OPEN.includes(cur.posture) && steps.length && !cur.until && !cur.days && steps[0].on == null) { cur.days = P.stay; }
      u.todo = { t: X.T, cur, list: [...(had?.list || []), ...steps], ifs: [...(had?.ifs || []).filter(x => !ifs.some(y => y.when === x.when)), ...ifs] }; late(u, steps, notes); return { ok: true, changed: false, added: true, notes };
    }
    if (steps.some((s, i) => s.merge && i < steps.length - 1)) return fail('once merged we are part of the other force: what is to follow must be given to her');
    for (const s of steps) { const x = s.meet && X.US.find(x => x.id === s.meet); if (x && !here(u, s.meet) && !(escort(x.order.posture) && x.order.screenOf === u.id) && !(x.todo?.list || []).some(y => y.screenOf === u.id || y.meet === u.id)) notes.push(`${tf(s.meet)} has no order to join us yet`); }
    late(u, steps, notes); const s = steps[0], rest = steps.slice(1);
    if (s.on != null && X.T < leaveAt(u, s) || s.meet && !here(u, s.meet)) { // not yet: she stays in port, or carries on at sea, until it is time to go; for a force to join her she waits where she is
      if (!u.inPort && s.meet && u.order.posture !== 'return') start(u, { posture: 'patrol', objective: { place: 'here' }, radiusMiles: 50 }, [], []); else { X.setOrder(u, u.order, true); }
      u.todo = { t: X.T, cur: null, list: steps, ifs }; return { ok: true, changed: true, waits: s.meet ? null : leaveAt(u, s), notes };
    }
    u.todo = null; const g = start(u, s, rest, ifs); if (g.note) notes.push(g.note); return { ...g, notes };
  }
  function late(u, steps, notes) { const s = steps.find(s => s.on != null); if (!s || s !== steps[0]) return; const by = leaveAt(u, s) + P.early * 60; if (by < X.T) notes.push(`We cannot be there by ${X.dateTxt(s.on)}; about ${X.dateTxt(s.on + (X.T - by))} is the best we can do.`); }
  const here = (u, id) => { const x = X.US.find(x => x.id === id); return !x || X.together(u, x); }; // a force that is no more has been merged into us

  /* ---------------- carrying them out ---------------- */
  /** is the present order over? 'back': she broke it off herself and is in port again, ready for sea */
  function over(u) {
    const td = u.todo, c = td.cur, o = u.order, nx = td.list[0], T = X.T; if (!c) return 'over';
    if (c.posture === 'raid') return o.posture === 'raid' || o.ambushUntil ? null : 'over'; // a raid is over when it is over
    if (c.until && T >= c.until || nx?.on != null && T >= leaveAt(u, nx)) return 'over';
    if (c.posture === 'port' || c.posture === 'return') { if (u.inPort !== o.base) return null; c.at ??= Math.max(c.t0, u.portSince ?? T); return c.until ? null : (!c.days || T >= c.at + c.days * 1440) && fit(u) ? 'over' : null; }
    const f = escort(c.posture) && X.US.find(x => x.id === c.screenOf && x !== u); if (escort(c.posture) && !f) return 'over'; // the force we were with is no more
    if (f?.inPort) { c.at ??= T; if (c.days && T >= c.at + c.days * 1440) return 'over'; } // time in port with her counts
    if (o.posture === 'return') return (f ? !f.inPort && u.inPort && fit(u) : fit(u)) ? 'back' : null; // she followed her friend into port, and out again
    if (c.target && u.lastLaunch > c.t0 && !aloft(u) && !o.attackOn && T - u.lastLaunch > P.quiet * 60) return 'over'; // struck, and nobody left to go for
    if (c.at == null && (escort(c.posture) ? gdist(u, goalOf(u, c) || u) < 60 : !o.obj || gdist(u, o.obj) <= Math.max(o.r || 150, 180) || c.target)) c.at = T; // on station
    return c.days && c.at != null && T >= c.at + c.days * 1440 ? 'over' : null;
  }
  /** once an hour, every force with orders still to come */
  function tick() { for (const u of X.US.slice()) if (u.todo && !X.fighting(u) && !aloft(u)) step(u); }
  function step(u) {
    const td = u.todo, how = over(u); if (!how) return; const c = td.cur, T = X.T;
    if (how === 'back' && (c.until || c.days || escort(c.posture))) return go(u, { ...c, t0: undefined, at: undefined, on: undefined }, td.list, 'Ready for sea again. Back to your orders'); // the time he gave for it is not up
    td.cur = null; td.told = false; const s = td.list[0]; if (!s) { if (['patrol', 'strike'].includes(c?.posture) && !u.inPort && u.order.posture !== 'return') return go(u, { posture: 'return' }, [], 'Our time here is up'); u.todo = null; return; }
    if (s.meet && !here(u, s.meet)) { td.wait ??= T; if (!td.said && T - td.wait > P.wait * 1440) { td.said = true; X.say(u, `Still waiting for ${tf(s.meet)} before we ${brief(u, s, false)}.`, true); } return; }
    if (s.on != null && T < leaveAt(u, s)) return; if (u.inPort && !fit(u, s.on != null)) return;
    go(u, s, td.list.slice(1), c ? 'Next, as you ordered' : 'As you ordered');
  }
  function go(u, s, list, why) {
    const ifs = u.todo.ifs, r = start(u, s, list, ifs);
    if (!r.ok) { X.say(u, `I cannot carry out your order to ${brief(u, s, false)}: ${r.error}.`, true); u.todo = { ...u.todo, cur: null, list }; if (!list.length) u.todo = null; return; }
    if (r.changed) X.say(u, `${why}: ${X.phrase(u.order, u)}.`, false, false, { short: `${why}: ${brief(u, s, false)}.` });
  }
  /** what he told her to do if something happens: looked at whenever she decides (decideUS). True when it changed her orders */
  function watch(u) {
    const td = u.todo; if (!td?.ifs.length || u.inPort) return false; const T = X.T, reach = X.rangesFor('us').D + P.reach, c = td.cur;
    const hit = { carriers: () => X.usBook.tracks.some(x => x.kind === 'carriers' && (x.est?.carriers ?? 1) > 0 && !x.forecast && T - x.t < 360 && gdist(u, x.pos) < reach), spotted: () => u.spottedT > td.t && !u.raid?.strikes, damaged: () => hurt(u).some(k => (k.dmgT ?? -1) > td.t), fuel: i => u.fuel * 100 <= i.fuel };
    for (const i of td.ifs.slice()) { if (!hit[i.when](i) || i.do !== 'attack' && aloft(u)) continue; td.ifs.splice(td.ifs.indexOf(i), 1);
      const why = { carriers: 'Their carriers are found', spotted: 'We have been found', damaged: `${andList(hurt(u).map(k => k.n))} is damaged`, fuel: `Fuel is down to ${Math.round(u.fuel * 100)}%` }[i.when] + '. As you ordered';
      if (i.do === 'attack') { if (c?.target === 'carriers' || !u.carriers.some(k => k.dmg < 1)) continue; const { t0, at, on, then, ...was } = c || {}; go(u, { posture: 'strike', target: 'carriers' }, i.resume && c && !c.own && !(u.raid?.strikes) ? [was, ...td.list] : td.list, why); }
      else if (i.do === 'next' && td.list.length) { const s = td.list[0]; td.cur = null; if (s.on == null || T >= leaveAt(u, s)) go(u, s, td.list.slice(1), why); }
      else if (u.order.posture !== 'return') { td.ifs = []; go(u, { posture: 'return', ...(i.place ? { objective: { place: i.place } } : {}) }, [], why); }
      return true; }
    keep(u); return false;
  }
  /** a force merged into another: whoever was to stay with her or wait for her now means the other */
  function renamed(a, b) { for (const u of X.US) if (u.todo) for (const s of [u.todo.cur, ...u.todo.list]) if (s) { if (s.screenOf === a) s.screenOf = b; if (s.meet === a) s.meet = b === u.id ? undefined : b; } }
  return { renamed, give, tick, watch, words, coming, endWords: u => u.todo?.cur ? ends(u.todo.cur) : '', findPlace, findThing, toOrder };
}
