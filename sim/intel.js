/* sim/intel.js — what each side believes about the other. Pure ES module: no engine globals, no Math.random.
   Decisions (sim/decide.js) read only these beliefs, never ground truth.

   A book holds one side's tracks:
     book = makeBook('us' | 'jp')
     track = { id, ref, side, kind, pos:{lat,lon}, err, t, course, spd, est, label, src, confidence, forecast?, until?, fix }
       ref        hidden truth id (a group id, 'base:<id>'). Only the engine reads it, to merge reports of the same force.
       side       the side the tracked force belongs to (the enemy, for every track in a book)
       kind       'carriers' | 'surface' | 'transports' | 'base'
       pos, err   believed position now and its error radius in nm (dead reckoned from the last fix by age())
       t          time of the last report (engine minutes); course/spd as reported (null when unknown)
       est        believed strength { carriers, fighters, bombers, dive, ships, bb, transports } (missing = unknown)
                  for a base: { fighters, bombers, dive, patrol, airfield, port, works (battalions building there), warned }
       confidence 0..1, how much the side trusts the report (a fresh carrier-scout fix ~0.9, a HYPO forecast 0.2-0.4)
       fix        { lat, lon, err, t } the last report itself; pos/err are derived from it
   The engine adds reports with sight() (built from the truth with observe(), which adds position error and, sometimes,
   misidentification), calls age(book, T) each hour and forget(book, T) each day, and queries with view().

   API
     makeBook(side)                       -> { side, tracks: [], seq }
     observe(force, o)                    -> sighting from a truth force (engine side only). o = { rnd, t, src, err, misid, kind }
     sight(book, s)                       add or merge a sighting; returns the track
     forecast(book, f)                    a HYPO estimate or prediction: a low-confidence track (forecast: true, until)
     age(book, t)                         dead-reckon every track to time t; error grows with time and speed
     forget(book, t)                      drop stale tracks (TTL by kind) and expired forecasts
     view(book, p, t, r)                  aged copies of the tracks within r of p, for decide()'s view.tracks (fleet refs removed)
     sightingsFor(book, t)                the planner's world.intel.sightings ([{lat, lon, t, err, cv}])
     identity(track)                      what a fleet report may really be: [{ kind, p }] (misidentification odds)
     describe(track, from)                short plain text ('two carriers, about 200 miles west')
     save(book) / load(obj)               plain JSON */
import { gdist, gbear, gdest, compass } from './geo.js';

export const INTEL = {
  growth: { known: 0.5, unknown: 0.8, drift: 2, defaultSpd: 14, can: { carriers: 24, surface: 22, transports: 12 }, floor: 0.6 }, // nm of error per hour: share of speed
            // if course known/unknown, plus drift; the speed reckoned is at least floor x what the kind can make (a force that knows it was
            // seen turns and runs: a report's age costs more than its last course and speed suggest)
  ttl: { carriers: 30, surface: 24, transports: 24, base: 24 * 21 }, // hours before a track is dropped
  decay: { carriers: 0.03, surface: 0.03, transports: 0.03, base: 0 }, // confidence lost per hour of age (forecasts excepted); a base does not move
            // and its strength changes slowly, so its confidence is that of the estimate itself until a fresher one replaces it
  merge: 120,               // nm: an unnamed report this close to a track of the same kind updates it
  misid: { p: 0.12, swap: { surface: 'carriers', transports: 'surface', carriers: 'surface' }, count: 0.35 }, // misidentification odds and count noise
};

export const makeBook = side => ({ side, tracks: [], seq: 0 });
const cl = (x, a, b) => Math.max(a, Math.min(b, x));

// Engine side: turn a truth force into a report. force = { id|ref, lat, lon, hdg, speed, kind, est, label }.
// err is the position error the searcher makes (nm); misid the chance the type or the counts come out wrong.
export function observe(force, o) {
  const { rnd, t, src, err = 30, misid = INTEL.misid.p } = o;
  const p = gdest(force, rnd() * 360, rnd() * err);
  let kind = o.kind || force.kind, est = { ...(force.est || {}) }, wrong = false;
  if (rnd() < misid) {
    wrong = true;
    if (rnd() < 0.5 && INTEL.misid.swap[kind]) { kind = INTEL.misid.swap[kind]; if (kind === 'carriers' && !est.carriers) est.carriers = 1; if (kind !== 'carriers') { est.ships = (est.ships || 0) + (est.carriers || 0); delete est.carriers; delete est.fighters; delete est.bombers; } }
    else for (const k of Object.keys(est)) if (typeof est[k] === 'number' && !['airfield', 'port', 'works'].includes(k)) est[k] = Math.max(k === 'carriers' && kind === 'carriers' ? 1 : 0, Math.round(est[k] * (1 + (rnd() * 2 - 1) * INTEL.misid.count)));
  }
  return { ref: force.ref || force.id, kind, lat: p.lat, lon: p.lon, err, t, course: force.hdg != null ? Math.round(force.hdg) : null, spd: force.speed != null ? Math.round(force.speed) : null,
    est, label: force.label, src, confidence: o.confidence ?? 0.85, misidentified: wrong };
}

export function sight(book, s) {
  let tr = s.ref && book.tracks.find(x => x.ref === s.ref && !x.forecast);
  if (!tr && !s.ref) tr = book.tracks.find(x => !x.forecast && x.kind === s.kind && gdist(x.pos, s) < INTEL.merge);
  if (!tr) { tr = { id: book.side + 'k' + (++book.seq), ref: s.ref || null, side: s.side || (book.side === 'us' ? 'jp' : 'us') }; book.tracks.push(tr); }
  const fix = { lat: s.lat, lon: s.lon, err: s.err ?? 30, t: s.t };
  // a fresher report replaces the fix; an older one only fills gaps
  if (tr.fix && tr.fix.t > s.t) { tr.est = { ...(s.est || {}), ...tr.est }; return tr; }
  tr.n = tr.kind === (s.kind || tr.kind) ? (tr.n || 0) + 1 : 1; // reports in a row that agree on what the force is
  Object.assign(tr, { kind: s.kind || tr.kind, fix, pos: { lat: fix.lat, lon: fix.lon }, err: fix.err, t: s.t, course: s.course ?? null, spd: s.spd ?? null,
    est: { ...(tr.est || {}), ...(s.est || {}) }, label: s.label || tr.label, src: s.src, confidence: s.confidence ?? 0.8, forecast: false });
  delete tr.until;
  return tr;
}

// HYPO: an estimate ("traffic places Kido Butai near Truk") or a prediction ("carriers expected off Midway June 4").
export function forecast(book, f) {
  const key = f.key || f.ref;
  let tr = key && book.tracks.find(x => x.forecast && x.key === key);
  if (!tr) { tr = { id: book.side + 'k' + (++book.seq), key, ref: f.ref || null, side: book.side === 'us' ? 'jp' : 'us', forecast: true }; book.tracks.push(tr); }
  Object.assign(tr, { kind: f.kind || 'carriers', fix: { lat: f.lat, lon: f.lon, err: f.err ?? 150, t: f.t }, pos: { lat: f.lat, lon: f.lon }, err: f.err ?? 150, t: f.t,
    until: f.until ?? f.t + 720, course: null, spd: null, est: f.est || {}, label: f.label, src: f.src || 'HYPO', confidence: f.confidence ?? 0.3, target: f.target || null });
  return tr;
}

// dead reckoning: position moves along the reported course; error grows with age and with speed
export function ageTrack(tr, t) {
  if (tr.forecast || tr.kind === 'base' || !tr.fix) return tr;
  const h = Math.max(0, (t - tr.fix.t) / 60), G = INTEL.growth;
  const spd = tr.spd ?? G.defaultSpd, known = tr.course != null && tr.spd != null;
  tr.pos = known && spd > 0 ? gdest(tr.fix, tr.course, spd * h) : { lat: tr.fix.lat, lon: tr.fix.lon };
  const vEff = Math.max(spd, (G.can[tr.kind] ?? 18) * G.floor);
  tr.err = tr.fix.err + h * (vEff * (known ? G.known : G.unknown) + G.drift);
  tr.ageH = h;
  return tr;
}
export function age(book, t) { for (const tr of book.tracks) ageTrack(tr, t); return book; }

export function forget(book, t) {
  book.tracks = book.tracks.filter(tr => tr.forecast ? t <= tr.until : (t - tr.t) / 60 <= (INTEL.ttl[tr.kind] ?? 24));
  return book;
}

// what a fleet report may really be: [{ kind, p }]. Searchers sometimes report one kind as another (INTEL.misid.swap); each
// further report that agrees halves the doubt. A base is what it is.
const SWAP_FROM = k => Object.keys(INTEL.misid.swap).filter(x => INTEL.misid.swap[x] === k);
export function identity(tr) {
  if (tr.kind === 'base' || tr.forecast) return [{ kind: tr.kind, p: 1 }];
  const q = INTEL.misid.p * 0.5 * 0.5 ** Math.max(0, (tr.n || 1) - 1), alt = SWAP_FROM(tr.kind);
  return [{ kind: tr.kind, p: 1 - q * alt.length }, ...alt.map(kind => ({ kind, p: q }))];
}

const conf = (tr, t) => tr.forecast ? tr.confidence : cl(tr.confidence - (INTEL.decay[tr.kind] ?? 0.03) * Math.max(0, (t - tr.t) / 60), 0.05, 1);

// aged copies for a decision (decide() may annotate them freely)
export function view(book, p, t, r = 1200) {
  // the truth id stays in the book: a decision sees a fleet only as a track (a base's identity is public)
  // book positions are aged every hour, so a track more than r + 300 nm away now cannot be inside r: skip copying it
  return book.tracks.filter(tr => !tr.pos || gdist(p, tr.pos) <= r + 300).map(tr => ageTrack({ ...tr, ref: tr.kind === 'base' ? tr.ref : undefined, est: { ...tr.est }, fix: tr.fix && { ...tr.fix } }, t))
    .map(tr => Object.assign(tr, { d: gdist(p, tr.pos), brg: gbear(p, tr.pos), confidence: conf(tr, t) })).filter(tr => tr.d <= r).sort((a, b) => a.d - b.d);
}

// believed forces that could strike p: enemy carriers within their strike radius plus a margin, land bombers within theirs
export function sightingsFor(book, t) {
  return book.tracks.filter(tr => !tr.forecast && tr.kind !== 'base').map(tr => ({ lat: tr.fix.lat, lon: tr.fix.lon, t: tr.t, err: tr.fix.err, cv: tr.est.carriers || 0 }));
}

const NUM = ['no', 'one', 'two', 'three', 'four', 'five', 'six'];
const num = n => NUM[n] ?? String(n);
export function describe(tr, from) {
  const e = tr.est || {};
  const what = tr.kind === 'carriers' ? (e.carriers ? `${num(e.carriers)} carrier${e.carriers > 1 ? 's' : ''}` : 'carriers')
    : tr.kind === 'base' ? (tr.label || 'the base') : tr.kind === 'transports' ? 'a transport group' : (e.bb ? 'battleships' : 'a surface force');
  if (!from || tr.kind === 'base') return what;
  const d = Math.round(gdist(from, tr.pos) / 10) * 10;
  return `${what}, about ${d} miles ${compass(gbear(from, tr.pos))}`;
}

export const save = book => JSON.parse(JSON.stringify(book));
export const load = o => ({ side: o.side, tracks: o.tracks || [], seq: o.seq || 0 });
