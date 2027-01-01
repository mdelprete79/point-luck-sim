// brain.js -- turns the Admiral's chat messages into in-character replies from AI commanders.
// Plain ES module; its only import is the shared geography (sim/geo.js). Scenario-agnostic: everything about who is speaking and what
// they know comes from ctx.snapshot(cmdrId). See createBrain() at the bottom for the public API.

import { gdist, gbear, andList } from './sim/geo.js';
const AI_TIMEOUT_MS = 90000; // the model thinks before it writes, and an order is two or three rounds
const RATE_LIMIT_COOLDOWN_MS = 20000;
const HISTORY_TURNS = 14;
const PEARL = { lat: 21.35, lon: -157.95, name: 'Pearl Harbor' };
const RAID_AIMS = ['ships', 'field', 'port', 'fuel'], RAID_SIZES = ['light', 'heavy'];
const POSTURES = ['patrol', 'strike', 'raid', 'screen', 'support', 'return', 'port'];
const AIMS = ['defend', 'raid'];
const MAX_PRIORITIES = 4;

/* ---------------- commanders (read from the snapshot) ---------------- */
const KIND_DEFAULTS = {
  fleet: {
    full: 'the task force commander', role: 'commanding a carrier task force',
    persona: 'A steady, professional carrier admiral. Brief, practical, and to the point.',
  },
  staff: {
    full: 'the CINCPAC staff duty officer', role: 'speaking for the Pacific Fleet staff at Pearl Harbor',
    persona: 'A crisp, efficient staff officer who keeps track of every base, patrol plane, reinforcement, and piece of news across the Pacific.',
  },
  intel: {
    full: 'Station HYPO', role: 'the codebreakers of the Combat Intelligence Unit at Pearl Harbor, speaking in the voice of Commander Joseph Rochefort',
    persona: 'Sharp, rumpled, plain-spoken intelligence officer. Gives intelligence and forecasts only, always hedged ("we believe", "our best estimate").',
  },
};
// Optional flavor, used only when the snapshot gives no persona.
const VOICES = {
  halsey: 'Aggressive, blunt, and salty. Itching to hit the enemy. Short, punchy sentences.',
  spruance: 'Calm, measured, methodical, and terse. Few words, no flourish. Weighs the odds quietly, then acts decisively.',
  fletcher: 'Experienced, steady, and cautious. Always mindful of fuel and of exposing his carriers. Obeys orders but may voice a brief concern, usually about fuel.',
};

function cmdrInfo(cmdrId, snap) {
  const s = snap || {}, c = s.commander || {}, u = s.unit || null;
  const id = String(c.id || cmdrId || '');
  let kind = c.kind;
  if (!KIND_DEFAULTS[kind]) kind = u ? 'fleet' : /hypo|intel/i.test(id) ? 'intel' : 'staff';
  const D = KIND_DEFAULTS[kind];
  const unitName = c.unitName || (u && u.name) || null;
  const full = c.full || c.name || D.full;
  const trait = String(c.trait || '');
  return {
    id, kind, full, trait,
    name: c.name || full,
    role: c.role || (kind === 'fleet' && unitName ? `commanding ${unitName}` : D.role),
    persona: c.persona || VOICES[id.toLowerCase()] || D.persona,
    cautious: /cautious/i.test(trait),
    unitId: c.unitId || (u && u.id) || null,
    unitName: kind === 'fleet' ? (unitName || 'our task force') : null,
    hasShips: kind === 'fleet' && !!u,
  };
}

/* ---------------- small helpers ---------------- */
const COMPASS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
const compass = b => COMPASS[Math.round((((+b || 0) % 360) + 360) % 360 / 45) % 8];
const DIRS = { n: 0, north: 0, ne: 45, northeast: 45, e: 90, east: 90, se: 135, southeast: 135, s: 180, south: 180, sw: 225, southwest: 225, w: 270, west: 270, nw: 315, northwest: 315 };
/** a point the Admiral gave by distance and direction, in his own words: "70 miles SE of Wake", "move closer to Wake, 70 miles southeast".
    The place is the one named after "of" or "from", else the first one in the message. The numbers are his, so they are read here and not left to the model. */
function relOf(text, snap) {
  const t = String(text || '').toLowerCase(), m = t.match(/(\d{2,4})\s*(?:nm|nautical miles?|miles?|mi)?\s+(?:to the\s+)?(northeast|northwest|southeast|southwest|north|south|east|west|ne|nw|se|sw|n|e|s|w)\b(?:\s+(?:of|from)\s+(.+))?/);
  if (!m || !/\b(nm|miles?|mi)\b/.test(m[0]) && !m[3]) return null;
  const hit = (m[3] && findHits(m[3], snap).find(h => h.type === 'place')) || findHits(t, snap).find(h => h.type === 'place');
  return hit ? { place: hit.n, miles: +m[1], bearing: DIRS[m[2]] } : null;
}
const r10 = x => Math.round(x / 10) * 10;
const fmtMiles = d => (d < 100 ? Math.round(d / 5) * 5 : d < 1000 ? r10(d) : Math.round(d / 50) * 50).toLocaleString('en-US');
const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s;
const stripQ = s => String(s || '').replace(/\?+$/, '').trim();
const errText = e => (e && (e.message || e.error)) ? String(e.message || e.error) : String(e);
const hasPos = p => p && isFinite(p.lat) && isFinite(p.lon) && p.lat !== null && p.lon !== null;
const lastName = s => String(s || '').replace(/[^A-Za-z' -]/g, ' ').trim().split(/\s+/).pop() || '';
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const listJoin = a => andList(a, true);
const sentence = s => { s = String(s || '').trim(); return !s ? '' : /[.!?]$/.test(s) ? s : s + '.'; };
const noDot = s => String(s || '').trim().replace(/[.]+$/, '');
const placeName = p => (p && typeof p === 'object') ? p.name : p;
const OWNER_WORD = { us: 'ours', allied: 'in Allied hands', jp: 'Japanese-held', neutral: 'neutral' };
const OWNER_TAG = { allied: 'Allied', jp: 'Japanese', neutral: 'neutral' };

// Round floats and drop empty values so the snapshot stays small in the prompt.
function compact(v, depth = 0) {
  if (v == null) return undefined;
  if (typeof v === 'number') return Number.isInteger(v) ? v : Math.round(v * 10) / 10;
  if (typeof v === 'function') return undefined;
  if (Array.isArray(v)) return v.map(x => compact(x, depth + 1)).filter(x => x !== undefined);
  if (typeof v === 'object') {
    const o = {};
    for (const [k, x] of Object.entries(v)) { const c = compact(x, depth + 1); if (c !== undefined && !(Array.isArray(c) && !c.length)) o[k] = c; }
    return o;
  }
  return v;
}
function promptSnapshot(snap) {
  const s = compact(snap) || {};
  delete s.commander; // already in the briefing
  // Names (with owner when not ours) only; distances come from the tool.
  if (Array.isArray(s.places)) s.places = s.places.map(p => (p && typeof p === 'object') ? `${p.name}${OWNER_TAG[p.owner] ? ` (${OWNER_TAG[p.owner]})` : ''}` : p);
  return s;
}

// Clean model text: no markdown, no emoji, no lists.
function sanitize(t) {
  return String(t || '')
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, '')
    .replace(/```[\s\S]*?```/g, '')
    .replace(/^\s*(?:[-*•]|\d+[.)])\s+/gm, '')
    .replace(/^#+\s*/gm, '')
    .replace(/[*_`]+/g, '')
    .replace(/\s*\n+\s*/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/* ---------------- history -> messages ---------------- */
// history: [{from:'me'|'them'|'sys', text}] oldest first. Returns [{role, content}] that starts with
// a user turn, alternates, has at most HISTORY_TURNS prior turns, and ends with the new user message.
export function toMessages(history, text, preamble = '') {
  const items = (Array.isArray(history) ? history : []).filter(m => m && (m.from === 'me' || m.from === 'them') && String(m.text || '').trim());
  // The game usually posts the player's message to the thread before asking; don't send it twice.
  const last = items[items.length - 1];
  if (last && last.from === 'me' && String(last.text).trim() === String(text).trim()) items.pop();
  const turns = [];
  for (const m of items) {
    const role = m.from === 'me' ? 'user' : 'assistant', content = String(m.text).trim();
    if (turns.length && turns[turns.length - 1].role === role) turns[turns.length - 1].content += '\n' + content;
    else turns.push({ role, content });
  }
  let kept = turns.slice(-HISTORY_TURNS);
  while (kept.length && kept[0].role !== 'user') kept.shift();
  let carry = '';
  if (kept.length && kept[kept.length - 1].role === 'user') carry = kept.pop().content; // unanswered earlier message(s)
  const said = (carry ? `(Earlier, unanswered) ${carry}\n` : '') + String(text).trim();
  const content = preamble ? `${preamble}\n\nAdmiral Nimitz now says: ${said}` : said;
  return [...kept, { role: 'user', content }];
}

/* ---------------- system prompt (sent in the final user turn; sample is memoryless) ---------------- */
function otherUnitList(snap) {
  return ((snap && snap.otherUnits) || []).filter(o => o && o.id).map(o => `${o.id} = ${o.name || o.id}${o.commander ? ` (${o.commander})` : ''}`).join(', ');
}
// how his words become orders: the same for a commander and for the staff, who can pass an order to anyone
function orderRules(s, P, ctx) {
  const others = otherUnitList(s), own = P.hasShips, L = [];
  L.push(`Reading him: he types on a phone, several things in one message, with slips ("pott" for "port", "kwajalien"): read what he plainly means. First list for yourself everything he wants: orders to ${own ? 'you' : 'one force'}, orders to others, ships or bases, questions. Do EVERY part with the tools (calls that do not depend on each other in one go), look at each result, put right what was refused if his meaning allows it, then answer. Do the clear parts even when one part needs a question. The tool results are what happened: never say something is done that no tool did. What no tool or field can carry out, say so plainly in a few words, and what you did instead.`);
  L.push(`Orders: call issue_order once for each task force he gives an order to (${own ? 'force left out = your own; another only when his words are for that force or its admiral' : 'force = its id'}${others ? `: ${others}` : ''}). An admiral, "Enterprise" or "the big E" stands for the task force that has him or her. The commander of another force acknowledges by himself. The orders are a LIST, carried out in turn: "raid Kwajalein, then refuel at Pearl and cover Midway from the 3rd" = [raid Kwajalein; port Pearl Harbor; strike defend Midway with on]. Each begins when the one before is over: a raid when it is flown, a port when the force is in, fuelled and mended. A patrol, strike, screen or support has no end of its own: when something follows, give it days or until if he did (else it lasts three days). on = the day he wants it (a raid strikes that dawn; for the rest she is there by that day; she waits, then sails in time), so "patrol off Midway and hit Wake on the 10th" needs no until. meet = wait until that force has joined before starting (order that force to come, or to stay with this one, FIRST). Dates as YYYY-MM-DD in 1942; "the 3rd" is the next 3rd to come.`);
  L.push(`Present orders and what is to follow are in ${own ? 'unit.order and ' : ''}otherUnits[].orders. A new list REPLACES all of it. "No, make that Truk", "skip Midway": send the whole list again as it should now be. "After that...", "when you are done there...": add true, with only what comes after. No call for a mere question or a repeat of present orders.`);
  L.push(`If: ifs is for what may happen on the way: "if you find carriers go for them" = when carriers, do attack (resume true if he wants the rest carried on where it was left: "go for them first"); "if they spot you, call it off" = spotted, home; "come home if anyone is hit" = damaged, home; "come home at half fuel" = fuel with fuel 50, home. "Search off Wake three days, if nothing turns up hit Marcus" is a list: strike with days 3, then the raid. ifs alone, without orders, leaves present orders as they are. No other condition can be watched for: say so. Unless he says otherwise commanders already launch at what they find, break off when the odds are bad and turn home for fuel; do not add that.`);
  L.push(`Postures. raid: "raid", "hit", "strike", "bomb" a named ENEMY base (in there by night, strike at dawn, out again); needs that base. target = what there he wants hit, only if he says: ships = those lying in that port ("sink the ships at Truk"; no port named: the base raided last), field = airstrip, hangars, planes on the ground, port = docks and wharves, fuel = tanks, dumps, stores. size light = about half the bombers, one strike, the rest kept for carriers ("light raid", "just enough to draw them out"); heavy = everything, twice if the day allows. One target a raid; guns, troops or a radio station cannot be a target: say so. ambush true = afterwards lie in wait for the carriers they send ("raid X, then set a trap"); once it is his job it stays so for the next raid, unless a port is named for afterwards. strike: enemy ships at sea. target carriers = their carriers, no objective; target surface = other ships ("the cruiser force", "that convoy", "the ships near X"), never a patrol. strike with defend true and a place = an intent for it: "cover", "defend", "stop the landing at", "keep them off", "your call around" X. patrol: "patrol", "search", "hold at", "wait at" a place. screen: "stay with", "join", "escort", "meet" a force (screenOf); with merge true "combine with", "merge with" her. support: "support", "back up", "cover" a FORCE from a station near it. return: home, or to the friendly base named ("go to X", "somewhere safe", "come back"; no objective = the nearest port with oil). port: "put in at", "refuel at", "stay at" X, a friendly base.`);
  L.push(`Places: any in SITUATION.places, or a reported contact's lat/lon. By distance and direction ("70 miles SE of Wake") = place with miles and bearing (north 0, east 90, south 180, west 270). "Pull back east", "retire 200 miles north" = patrol with place "here", miles and bearing (200 miles if he gives none). approach and via only if he names them.`);
  L.push(`Tactics are the commander's: when to launch, what with, the route. If he orders those ("send only the dive bombers"), say it is the commander's call. "Ask me first" = initiative ask (he asks before anything outside his orders, but not before launching within them: say so); "use your own judgment" = free.`);
  return L;
}
const passRule = (P, ctx) => `For somebody else: ${P.kind === 'staff' ? 'a question for the codebreakers' : P.kind === 'intel' ? 'an order to ships, or anything about our own bases and forces' : 'anything for the staff (Seabees, guns, building, Marines, ships waiting in port, new task forces or transfers, priorities, who commands) or a question for the codebreakers'} = pass_on with his words; ${P.kind === 'staff' ? 'they answer' : 'whoever gets it answers'} him directly. Say in a few words that you passed it on.`;
function buildPreamble(cmdrId, snap, ctx, to) {
  const s = snap || {};
  const P = cmdrInfo(cmdrId, s);
  const lines = [
    `[Briefing for your reply, not spoken aloud] You are ${P.full}, ${P.role}. You are exchanging radio messages with Admiral Chester Nimitz (CINCPAC) at Pearl Harbor during the 1942 Pacific campaign.${s.time ? ` It is now ${s.time}.` : ''} Stay fully in character.`,
    `Character: ${P.persona}${P.trait ? ` Trait: ${P.trait}.` : ''}`,
    'Reply rules: plain, brief 1940s naval officer speech in plain English, one or two short sentences: he reads on a phone. After orders, one line: what happens now, in order, with the days; leave out the route. Address him as "Admiral". No emoji, no markdown, no lists. Never mention being an AI, tools, functions, data, JSON, a game, or a screen.',
    'Facts: state facts only from SITUATION or tool results. If it is not there, say you have no word on it. Never invent enemy positions, numbers, or sightings; the only enemy locations are the reported contacts (which may be stale or wrong; note their age and uncertainty) and, for the codebreakers, their estimates. Miles are nautical; bearings in degrees or compass points; times 24-hour.',
  ];
  if (P.kind === 'fleet' && P.hasShips) {
    lines.push(...orderRules(s, P, ctx), 'If a result carries a warning, give it too, in one short sentence of your own; you still carry out the order. If your present orders carry raidStage, say where the raid stands when asked.');
    if (!ctx || typeof ctx.reorganize === 'function') lines.push('Dividing your force: "split the force", "divide into two groups", "make two task forces and attack together" = call split_force once. It is his word that gives you the authority, so do it; do not ask where the second group should go or who gets which ships. You share the ships out evenly unless he names some; the second group gets a number and an admiral of its own, keeps a station near you, and strikes the same targets, and your own orders stand for both. If he wants the second group elsewhere, call issue_order for its number once you have the result. Then say in a sentence or two who has which carriers and how you will work together. If it is refused, give the reason.');
    if (P.cautious) lines.push('Being cautious, you may briefly mention fuel when it is low or a long run is ordered, but you obey.');
  } else if (P.kind === 'staff') {
    lines.push('You are the Pacific Fleet staff at Pearl Harbor. If he gives you an order for a task force, pass it to its commander with issue_order; you never plan it for him. You can report anything in SITUATION: the bases and their patrol planes, fighters and bombers, patrol-plane sightings from every base, reinforcements, ships waiting in port (SITUATION.pools), the standing priorities, base news, recent events, and the weekly picture. Sightings are reports, not certainties: give their age and source.');
    if (!ctx || typeof ctx.issueOrder === 'function') lines.push(...orderRules(s, P, ctx));
    const ids = ((s.otherUnits) || []).filter(o => o && o.id).map(o => `${o.id} = ${o.name || o.id}`).join(', ');
    if (!ctx || typeof ctx.assignShips === 'function') lines.push(`Ships: if the Admiral tells you to send, assign, or attach ships waiting in port to a task force, or to form a new task force, call assign_ships with the ship names exactly as listed in SITUATION.pools and to = the task force id${ids ? ` (${ids})` : ''} or "new". Then confirm using the returned summary. If a ship is not waiting in port or the task force is unclear, ask one short question.`);
    if (!ctx || typeof ctx.reorganize === 'function') lines.push(`Task forces: you can reorganise them on the Admiral's word with reorganize_task_forces, one call for each change. action "split" divides one task force into two even groups that work together ("split TF 8 in two": from = TF 8, no ships). action "form" makes a new task force from some ships of another ("form TF 18 from Hornet, Atlanta and four destroyers out of TF 16": from = that task force, ships = names or a type and count such as "four destroyers", "a cruiser", "the oiler"; admiral and number only if he names them). action "transfer" moves ships between two task forces ("send two destroyers from TF 8 to TF 11"). action "merge" folds one task force into another ("merge TF 11 into TF 8": from = TF 11, to = TF 8); the merged number is retired and its admiral goes ashore. Each task force's ships are in SITUATION.otherUnits[].shipTypes. Ships must be together (same port or within about 20 miles); if not, the result says so: when he wants them combined all the same, issue_order screen with merge true to the one that joins (the staff merges them when they meet), and give what is to follow to the one that remains, with meet. A task force can never be left with no ships: suggest a merge instead. A new task force has its number in the result: orders for it go there. Confirm with the returned summary; if refused, give the reason in one sentence.`);
    if (!ctx || typeof ctx.reorganize === 'function') lines.push('Commanders: the Admiral appoints and relieves task force commanders through you, with reorganize_task_forces. "Put Halsey in command of TF 16" or "give TF 16 to Halsey" = action "appoint", from = that task force, admiral = Halsey. "Relieve Brown" = action "relieve", admiral = Brown (or from = the task force), replacement = only if he names one; otherwise the staff picks a free admiral. An admiral not yet in the Pacific, or already in command elsewhere, is refused, and the result says why: pass that on.');
    if (!ctx || typeof ctx.landMarines === 'function') lines.push('Marines: from August 1942 the Admiral can take bases back. SITUATION.marines says which Marine divisions are ready, waiting or at sea, and where men are fighting ashore. If he tells you to land them at, or take, a named base, call land_marines once; the result gives the date, or says why not. Remind him that they need carriers near by that day.');
    if (!ctx || typeof ctx.sendSeabees === 'function') lines.push('Seabees: three crews build up our bases, a step of airfield, port or fuel tanks at a time over weeks. Any crew works anywhere at once: never speak of their moving, arriving or waiting. SITUATION.seabees says what is being built and how many crews are free for a new order. If he tells you to build something at, or send them to, a named base, call send_seabees once for each piece of work. Crews he has no work for build by the staff\'s own plan. Flak (anti-aircraft guns) is not sent anywhere: it is built, at Espiritu Santo and Midway, by send_seabees with that place and build "guns"; for any other base the call answers why not. Always say flak, not guns. Those two are built piece by piece: build there may also be "ramp" (seaplanes) or "radar"; a second call for a second piece. "ramp" is also there for the seaplane bases Tulagi, Jaluit and Rekata Bay, which have no room for a runway.');
    if (!ctx || typeof ctx.setPriorities === 'function') lines.push(`Priorities: the standing theater priorities are what commanders follow when they have no specific orders. If the Admiral sets them, call set_priorities once with the full list, most important first, at most ${MAX_PRIORITIES}, each { area, aim } where aim is "defend" or "raid" and area is the nearest name from SITUATION.areas${Array.isArray(s.areas) && s.areas.length ? ` (${s.areas.join('; ')})` : ''}. Map his words to those names (Pearl or Oahu = Hawaii and Midway; Samoa, Fiji, or the supply route = Line to Australia; Port Moresby or New Guinea = Coral Sea; Guadalcanal or Tulagi = Solomons; the Marshalls, Gilberts, Wake, or Truk = Central Pacific; Dutch Harbor, Kiska, or Alaska = Aleutians). "Hold", "protect", "guard" = defend; "hit", "harass", "strike" = raid. If he adds to the present list, include the existing ones he did not drop. Then confirm using the returned summary.`);
  } else if (P.kind === 'intel') {
    lines.push('You are the codebreakers. You command no ships and take no orders. Speak only to intelligence on the Japanese: their fleet whereabouts, movements, and intentions. Everything in SITUATION.intel is an estimate from radio traffic, not a sighting; always say so ("our best estimate", "we believe") and give the confidence. You may mention reported contacts, but keep them clearly separate from your estimates. If asked about our own forces or bases, say that is for the fleet staff.');
  } else lines.push('You command no ships and take no fleet orders. If the Admiral asks for something you cannot do, acknowledge and say what you can do.');
  lines.push(passRule(P, ctx)); if (to && to.length > 1) lines.push(`He is saying this to ${to.join(' and ')}, and each answers for himself: carry out only your own part, and give no orders to the others.`);
  const pq = s.unit && s.unit.pendingQuestion;
  if (pq && Array.isArray(pq.choices) && pq.choices.length) lines.push(`You have asked the Admiral: "${pq.text}" Choices: ${pq.choices.join(' | ')}. If his words answer it, call answer_question with the matching choice, then acknowledge in a few words.`);
  lines.push(`SITUATION (as reported by US forces, campaign ${s.campaign || 'Pacific, 1942'}): ${JSON.stringify(promptSnapshot(s))}`);
  return lines.join('\n');
}

/* ---------------- order normalisation ---------------- */
const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
function tfNum(s) { const m = String(s || '').match(/(?:\btf|task\s*force)\s*-?\s*(\d+)/i); return m ? m[1] : null; }
function normScreen(s, snap) {
  const others = [snap && snap.unit, ...((snap && snap.otherUnits) || [])].filter(o => o && o.id);
  const k = norm(s);
  if (k) {
    const kt = norm(String(s).replace(/task\s*force/i, 'tf'));
    for (const o of others) {
      const names = [o.id, o.name, lastName(o.commander), tfNum(o.name) && 'tf' + tfNum(o.name), ...(o.ships || []), ...(o.carriers || []).map(c => c && c.name)].map(norm).filter(Boolean);
      if (names.includes(k) || names.includes(kt)) return o.id;
    }
    return undefined;
  }
  const near = others.filter(o => o !== snap.unit).sort((a, b) => (a.distanceMiles ?? 1e9) - (b.distanceMiles ?? 1e9))[0];
  return near ? near.id : undefined;
}
const FRIENDLY_OWNERS = new Set(['us', 'allied']);
// A place object from the snapshot by name, alias, or a name inside a longer phrase ("the airfield at Rabaul").
function resolvePlace(name, snap) {
  const places = ((snap && snap.places) || []).filter(p => p && typeof p === 'object' && p.name);
  const k = String(name || '').toLowerCase().trim();
  if (!k) return null;
  const byName = n => places.find(p => p.name === n) || null;
  const exact = nameIndex(snap || {}).find(([key, , type]) => type === 'place' && key === k);
  if (exact) return byName(exact[1]);
  const hit = findHits(k, { places: snap && snap.places }).find(h => h.type === 'place');
  return hit ? byName(hit.n) : null;
}
function normBearing(b) { if (typeof b === 'number') return ((b % 360) + 360) % 360; const k = String(b || '').toLowerCase().replace(/[^a-z]/g, ''); return k in DIRS ? DIRS[k] : (isFinite(+b) && String(b).trim() !== '' ? +b : undefined); }
function normOrder(input, snap) {
  let i = input || {};
  if (!i.objective && (i.place || isFinite(i.lat) && isFinite(i.lon) && i.lat != null)) i = { ...i, objective: i.place && i.miles && i.bearing != null ? { relative: { place: i.place, miles: i.miles, bearing: i.bearing } } : { ...(i.place ? { place: i.place } : {}), ...(i.lat != null && i.lon != null ? { lat: i.lat, lon: i.lon } : {}) } }; // the tool is flat: the runtime refuses, whole call and all, a schema nested deeper than 8
  let posture = String(i.posture || '').toLowerCase();
  if (RAID_AIMS.includes(i.target) && posture === 'strike') posture = 'raid'; // what lies in a port is attacked by a raid on the port
  if (RAID_AIMS.includes(i.target) && posture === 'raid' && !(i.objective && (i.objective.place || i.objective.name)) && snap?.unit?.lastRaid) i = { ...i, objective: { place: snap.unit.lastRaid } };
  if (!POSTURES.includes(posture)) throw new Error('posture must be patrol, strike, raid, screen, support, return or port');
  const o = { posture };
  if (i.objective && posture !== 'screen' && posture !== 'support') {
    const ob = {}, src = i.objective;
    if (src.place) ob.place = String(src.place);
    if (isFinite(src.lat) && isFinite(src.lon) && src.lat !== null && src.lon !== null) { ob.lat = +src.lat; ob.lon = +src.lon; }
    if (src.name) ob.name = String(src.name);
    if (src.relative && src.relative.place) {
      const bearing = normBearing(src.relative.bearing);
      if (bearing === undefined || !isFinite(src.relative.miles)) throw new Error('relative needs place, miles and bearing');
      ob.relative = { place: String(src.relative.place), miles: +src.relative.miles, bearing };
    }
    if (Object.keys(ob).length) o.objective = ob;
  }
  if (posture === 'port' && !(o.objective && (o.objective.place || hasPos(o.objective)))) throw new Error('port needs a named base as place');
  if (posture === 'raid') {
    const want = (o.objective && (o.objective.place || o.objective.name)) || '';
    if (!want) throw new Error('a raid needs a named enemy base as place');
    const p = resolvePlace(want, snap);
    if (p && FRIENDLY_OWNERS.has(p.owner)) throw new Error(`${p.name} is in friendly hands; a raid needs an enemy base`);
    if (!p && (snap && Array.isArray(snap.places) && snap.places.length)) throw new Error(`unknown base "${want}"`);
    o.objective = { place: p ? p.name : String(want) };
  }
  if (posture === 'raid' && i.ambush) o.ambush = true;
  if (posture === 'raid' && i.then) { const p = resolvePlace(i.then, snap); if (p && FRIENDLY_OWNERS.has(p.owner)) o.then = p.name; }
  if (posture === 'raid' && RAID_AIMS.includes(i.target)) o.target = i.target;
  if (posture === 'raid' && RAID_SIZES.includes(i.size)) o.size = i.size;
  if (posture === 'strike' && i.target === 'surface') o.target = 'surface';
  else if (posture === 'strike' && i.defend && o.objective) o.defend = true;
  else if (posture === 'strike' && (i.target === 'carriers' || (o.objective && /\b(carriers?|enemy|kido|contact|force)\b/i.test(String(o.objective.name || o.objective.place || ''))))) { o.target = 'carriers'; delete o.objective; }
  if (posture !== 'raid' && i.radiusMiles != null && isFinite(i.radiusMiles)) o.radiusMiles = Math.max(50, Math.min(400, Math.round(+i.radiusMiles)));
  if (posture === 'screen' || posture === 'support') {
    o.screenOf = normScreen(i.screenOf, snap);
    if (posture === 'screen' && i.merge) o.merge = true;
    if (!o.screenOf) throw new Error(i.screenOf ? `no task force called "${i.screenOf}"` : `no other task force to ${posture}`);
  }
  if (i.approach != null && i.approach !== '' && posture !== 'screen' && posture !== 'support') { const b = normBearing(i.approach); if (b !== undefined && isFinite(b)) o.approach = b; }
  if (i.via && posture !== 'screen' && posture !== 'support') o.via = String(i.via);
  for (const k of ['on', 'until']) if (i[k] != null && i[k] !== '') o[k] = String(i[k]); if (+i.days > 0) o.days = +i.days;
  if (i.meet) { o.meet = normScreen(i.meet, snap, true); if (!o.meet) throw new Error(`no task force called "${i.meet}"`); }
  if (i.speed != null && i.speed !== '') { const sp = String(i.speed).toLowerCase(); const n = parseFloat(sp); o.speed = /fast|best|max|flank|full/.test(sp) ? 'fast' : /econ|slow/.test(sp) ? 'economy' : /cruis/.test(sp) ? 'cruise' : isFinite(n) ? Math.max(6, Math.min(34, Math.round(n))) : undefined; if (o.speed === undefined) delete o.speed; }
  return o;
}

/** what the model sent to issue_order: a list of orders, or one laid flat; and what to watch for */
function normPlan(input, snap) {
  const i = input || {}, L = Array.isArray(i.orders) ? i.orders : i.orders && typeof i.orders === 'object' ? [i.orders] : i.posture ? [i] : [], p = { orders: [] };
  if (L.length > 8) throw new Error('no more than eight orders at a time');
  L.forEach((o, n) => { try { p.orders.push(normOrder(o, snap)); } catch (e) { throw new Error(L.length > 1 ? `order ${n + 1}: ${errText(e)}` : errText(e)); } });
  const F = Array.isArray(i.ifs) ? i.ifs : i.ifs && typeof i.ifs === 'object' ? [i.ifs] : [];
  if (F.length) p.ifs = F.map(f => { const w = String(f.when || '').toLowerCase(), d = String(f.do || '').toLowerCase(); return { when: w, do: d, ...(f.place ? { place: (resolvePlace(f.place, snap) || { name: String(f.place) }).name } : {}), ...(w === 'fuel' ? { fuel: +f.fuel || 50 } : {}), ...(f.resume ? { resume: true } : {}) }; });
  if (i.add) p.add = true; if (['ask', 'propose', 'free'].includes(i.initiative)) p.initiative = i.initiative;
  if (!p.orders.length && !p.ifs && !p.initiative) throw new Error('give at least one order'); return p;
}
function matchChoice(choice, choices) {
  const c = String(choice || '').trim().toLowerCase();
  return choices.find(x => x.toLowerCase() === c) || choices.find(x => x.toLowerCase().startsWith(c) || c.startsWith(x.toLowerCase())) || choices.find(x => c && x.toLowerCase().includes(c));
}

/* ---------------- tools for the model ---------------- */
function buildTools(cmdrId, ctx, state) {
  const snap = state.snap || {};
  const P = cmdrInfo(cmdrId, snap);
  const fromDefault = P.hasShips ? String(snap.unit.id || snap.unit.name) : 'Pearl Harbor';
  const safeSnap = async () => { try { return await ctx.snapshot(cmdrId); } catch (e) { return null; } };
  const tools = [
    {
      name: 'get_status',
      description: 'Fresh situation report: time, your unit, other US units, reported enemy contacts, bases, intelligence, recent news. Use after an order or if you need current numbers.',
      inputSchema: { type: 'object', properties: {} },
      async execute() { try { return promptSnapshot(await ctx.snapshot(cmdrId)); } catch (e) { return { error: errText(e) }; } },
    },
    {
      name: 'distance_between',
      description: 'Distance in nautical miles and bearing between two named points: places (e.g. "Pearl Harbor", "Midway", "Truk"), task forces (e.g. "TF 8" or its id), or reported contact labels.',
      inputSchema: { type: 'object', properties: { from: { type: 'string', description: `Defaults to ${P.hasShips ? 'your task force' : 'Pearl Harbor'}` }, to: { type: 'string' } }, required: ['to'] },
      async execute(input) {
        try {
          const r = await ctx.distance(String((input && input.from) || fromDefault), String((input && input.to) || ''));
          if (!r || r.error) return { error: (r && r.error) || 'unknown point' };
          return { miles: Math.round(r.miles), bearingDeg: Math.round(r.bearingDeg), direction: compass(r.bearingDeg) };
        } catch (e) { return { error: errText(e) }; }
      },
    },
  ];
  const once = async (call, key, run) => { // one thing at a time, in the order he said them, each only once, a dozen calls at most
    const go = state.queue.then(async () => { if (state.keys.has(key)) return { error: 'already done with this message' }; if (++state.calls > 12) return { error: 'too many attempts' }; state.snap = (await safeSnap()) || state.snap; const r = await run(state.snap); if (r && r.ok) state.keys.add(key); return r; });
    state.queue = go.catch(() => {}); try { return await go; } catch (e) { return { ok: false, error: errText(e) }; }
  };
  const act = (name, input, args, call, built) => once(name, name + JSON.stringify(input || {}), async sn => { let a; try { a = args(sn); } catch (e) { state.actionError = errText(e); return { ok: false, error: state.actionError }; } return runStaffAction(state, () => call(a), built(a, sn)); });
  if ((P.hasShips || P.kind === 'staff') && typeof ctx.issueOrder === 'function') {
    tools.push({
      name: 'issue_order',
      description: `Give a task force its orders: a list carried out in turn, and what to do if something happens on the way. Replaces its present orders unless add is true. Call once for each task force, only for what the Admiral clearly ordered. Returns what the force will now do, with its dates, or why not. Postures: patrol (search or hold around a place), strike (enemy ships at sea, or with defend an intent for a place), raid (hit-and-run on an enemy base, then withdraw), screen (stay with another force), support (help another force from a station near it), return (home, or the friendly base named), port (put in at the base named and fuel).`,
      inputSchema: {
        type: 'object',
        properties: {
          force: { type: 'string', description: P.hasShips ? 'task force id; leave out for your own' : 'task force id, or its admiral' },
          orders: { type: 'array', maxItems: 8, items: { type: 'object', properties: {
            posture: { type: 'string', enum: POSTURES },
            place: { type: 'string', description: 'where: a name from SITUATION.places, or "here"; raid and port need it' },
            miles: { type: 'number', description: 'with bearing: a point this far from place' }, bearing: { type: 'number', description: 'degrees true from place' },
            lat: { type: 'number', description: 'lat and lon instead of place' }, lon: { type: 'number' },
            on: { type: 'string', description: 'YYYY-MM-DD: the dawn a raid strikes; otherwise the day to be there' },
            until: { type: 'string', description: 'YYYY-MM-DD: when it ends' },
            days: { type: 'number', description: 'how long, from arrival' },
            meet: { type: 'string', description: 'id of a task force to wait for before starting' },
            target: { type: 'string', enum: ['carriers', 'surface', ...RAID_AIMS], description: 'strike: carriers (no objective) or surface (other ships at sea); raid, if he names one: ships (in that port), field, port (docks), fuel' },
            size: { type: 'string', enum: RAID_SIZES, description: 'raid, if he says so' },
            defend: { type: 'boolean', description: 'strike at a place: his intent for it, the station is the commander\'s' },
            ambush: { type: 'boolean', description: 'raid: then lie in wait for their carriers' },
            screenOf: { type: 'string', description: 'screen, support: id of the other task force' },
            merge: { type: 'boolean', description: 'screen: combine with her for good' },
            radiusMiles: { type: 'number', description: 'only a limit he names' },
            approach: { type: 'string', description: 'compass word to come in FROM, if he names one' },
            via: { type: 'string', description: 'place to go by, if he names one' },
            speed: { type: 'string', description: 'if he names one: fast, economy or knots' },
          }, required: ['posture'] } },
          add: { type: 'boolean', description: 'true: keep present orders, these come after them' },
          ifs: { type: 'array', maxItems: 4, items: { type: 'object', properties: {
            when: { type: 'string', enum: ['carriers', 'spotted', 'damaged', 'fuel'], description: 'their carriers found; we are found; a carrier of ours hit; fuel low' },
            do: { type: 'string', enum: ['attack', 'home', 'next'], description: 'attack those carriers; put in at place or the nearest port; skip to the next order' },
            place: { type: 'string', description: 'home: the port, if he names one' }, fuel: { type: 'number', description: 'percent' },
            resume: { type: 'boolean', description: 'attack: afterwards carry on with the order broken off' },
          }, required: ['when', 'do'] } },
          initiative: { type: 'string', enum: ['ask', 'propose', 'free'], description: 'only if he says how much to ask him' },
        },
      },
      async execute(input) {
        return once('issue_order', 'order' + JSON.stringify(input || {}), async sn => {
          const own = sn.unit && sn.unit.id, id = input && input.force ? normScreen(input.force, sn) : own; if (!id) return { error: input && input.force ? `no task force called "${input.force}"; there are ${otherUnitList(sn)}` : 'say which task force' };
          if (state.orders.some(o => o.id === id) && !(input && input.add)) return { error: `${id} already has its orders with this message: send what is to follow with add true` };
          let plan; /* read as that force sees it */ try { plan = normPlan(input, id === own ? sn : { ...sn, unit: { ...(sn.otherUnits || []).find(o => o.id === id), lastRaid: undefined }, otherUnits: [sn.unit, ...(sn.otherUnits || [])].filter(o => o && o.id !== id) }); } catch (e) { state.orderError = errText(e); return { ok: false, error: state.orderError }; }
          // "70 miles SE of Wake" sent on as the place alone would be an order for the place itself: the point is his, so it stands
          const rel = relOf(state.said, sn), at = rel && resolvePlace(rel.place, sn), fits = at ? plan.orders.filter(o => ['patrol', 'strike'].includes(o.posture) && !o.defend && o.objective && o.objective.place && !o.objective.relative && !hasPos(o.objective) && resolvePlace(o.objective.place, sn) === at) : [];
          if (fits.length === 1 && !plan.orders.some(o => o.objective && o.objective.relative)) fits[0].objective = { relative: rel };
          const r = (await ctx.issueOrder(cmdrId, plan, id === own ? undefined : id)) || {};
          if (!r.ok) { state.orderError = r.error || 'refused'; return { ok: false, error: state.orderError }; }
          state.orders.push({ id, own: id === own, summary: r.summary || 'orders received', order: plan.orders[0], name: id === own ? null : otherUnitName(sn, id) || id });
          return { ok: true, summary: r.summary || 'orders received', ...(r.answers ? { answers: r.answers } : {}), ...(r.warning ? { warning: r.warning } : {}) };
        });
      },
    });
  }
  if (typeof ctx.issueOrder === 'function') {
    const who = P.kind === 'staff' ? ['hypo'] : P.kind === 'intel' ? ['staff'] : ['staff', 'hypo'];
    tools.push({
      name: 'pass_on', description: 'Pass a part of what the Admiral said to someone it is for: the staff (bases, building, Marines, forming task forces, priorities, orders to ships) or the codebreakers (what the enemy is doing). They get his words after your answer, act on them and answer him themselves.',
      inputSchema: { type: 'object', properties: { to: { type: 'string', enum: who }, words: { type: 'string', description: 'that part of his message, complete in itself, in his words' } }, required: ['to', 'words'] },
      async execute(input) { const to = String(input && input.to || ''), words = String(input && input.words || '').trim(); if (!who.includes(to) || !words) return { error: `to must be ${who.join(' or ')}, with his words` }; if (state.pass.some(p => p.to === to)) return { error: 'already passed on' }; state.pass.push({ to, words: words.slice(0, 500) }); return { ok: true, summary: `passed to ${to === 'hypo' ? 'the codebreakers' : 'the staff'}, who will answer him` }; },
    });
  }
  if (P.hasShips && typeof ctx.issueOrder === 'function') {
    const pq = snap.unit.pendingQuestion;
    if (pq && Array.isArray(pq.choices) && pq.choices.length && typeof ctx.answerPending === 'function') {
      const choices = pq.choices;
      tools.push({
        name: 'answer_question',
        description: `Record the Admiral's answer to your pending question. Free. Choices: ${choices.join(' | ')}`,
        inputSchema: { type: 'object', properties: { choice: { type: 'string', enum: choices } }, required: ['choice'] },
        async execute(input) {
          if (state.answered) return { error: 'already answered' };
          const fresh = await safeSnap(); const fq = fresh && fresh.unit && fresh.unit.pendingQuestion;
          if (!fq) return { error: 'no question pending' };
          const label = matchChoice(input && input.choice, fq.choices || []);
          if (!label) return { error: 'choice must be one of: ' + (fq.choices || []).join(' | ') };
          try {
            const r = (await ctx.answerPending(cmdrId, label)) || {};
            if (r.ok) { state.answered = label; return { ok: true, choice: label }; }
            return { ok: false, error: r.error || 'refused' };
          } catch (e) { return { ok: false, error: errText(e) }; }
        },
      });
    }
  }
  if (P.kind === 'fleet' && P.hasShips && typeof ctx.reorganize === 'function') tools.push({
    name: 'split_force', description: 'Divide your own task force into two groups that work together. Call once, only when the Admiral tells you to split or divide the force.',
    inputSchema: { type: 'object', properties: { ships: { type: 'array', items: { type: 'string' }, description: 'only if the Admiral names the ships for the second group: ship names, or a type and count ("four destroyers"); omit to divide evenly' }, admiral: { type: 'string', description: 'only if the Admiral names who commands the second group' } } },
    async execute(input) { return act('split', {}, sn => normReorg({ ...input, action: 'split', from: sn.unit && sn.unit.id }, sn), a => ctx.reorganize(cmdrId, a), () => 'the force is divided into two groups'); },
  });
  if (P.kind === 'staff' && typeof ctx.assignShips === 'function') {
    const pool = poolShips(snap);
    const ids = ((snap.otherUnits) || []).map(o => o && o.id).filter(Boolean);
    const names = [...new Set(pool.map(s => s.name))];
    tools.push({
      name: 'assign_ships',
      description: 'Move ships waiting in port (SITUATION.pools) into an existing task force, or form a new task force from them. One call for each change, only on a clear instruction from the Admiral.',
      inputSchema: {
        type: 'object',
        properties: {
          ships: { type: 'array', minItems: 1, items: names.length && names.length <= 60 ? { type: 'string', enum: names } : { type: 'string' }, description: 'ship names exactly as listed in SITUATION.pools' },
          to: { type: 'string', description: `a task force id${ids.length ? ` (${otherUnitList(snap)})` : ''}, or "new" to form a new task force` },
        },
        required: ['ships', 'to'],
      },
      async execute(input) {
        return act('assign', input, sn => normAssign(input, sn), a => ctx.assignShips(cmdrId, a), assignBuilt);
      },
    });
  }
  if (P.kind === 'staff' && typeof ctx.reorganize === 'function') {
    tools.push({
      name: 'reorganize_task_forces',
      description: 'Form a new task force from ships of another, transfer ships between two task forces, merge one task force into another, or change who commands a task force (appoint, relieve). One call for each change, only on a clear instruction from the Admiral.',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['form', 'split', 'transfer', 'merge', 'appoint', 'relieve'] },
          from: { type: 'string', description: `the task force ships leave, or the one merged away${(snap.otherUnits || []).length ? ` (${otherUnitList(snap)})` : ''}` },
          to: { type: 'string', description: 'transfer: the task force the ships join; merge: the task force that remains' },
          ships: { type: 'array', items: { type: 'string' }, description: 'form/transfer: ship names, or a type and count ("four destroyers", "a cruiser", "the oiler")' },
          admiral: { type: 'string', description: 'form: only if the Admiral names who commands the new task force; appoint: who takes command; relieve: the admiral relieved' },
          replacement: { type: 'string', description: 'relieve: who takes over, only if the Admiral names him' },
          number: { type: 'string', description: 'form: only if the Admiral names its number' },
        },
        required: ['action', 'from'],
      },
      async execute(input) {
        return act('reorganize', input, sn => normReorg(input, sn), a => ctx.reorganize(cmdrId, a), reorgBuilt);
      },
    });
  }
  if (P.kind === 'staff' && typeof ctx.landMarines === 'function') tools.push({
    name: 'land_marines', description: 'Send the waiting Marines to take a base Japan holds. Call once, only on a clear instruction from the Admiral that names the place.',
    inputSchema: { type: 'object', properties: { place: { type: 'string', description: 'the base to take, as named in SITUATION.places' } }, required: ['place'] },
    async execute(input) { return act('marines', input, () => String((input && input.place) || ''), place => ctx.landMarines(place), place => `the Marines will land at ${place}`); },
  });
  if (P.kind === 'staff' && typeof ctx.sendSeabees === 'function') tools.push({
    name: 'send_seabees', description: 'Have a Seabee crew build at a base we hold. Call once a piece of work, only on a clear instruction from the Admiral that names the place.',
    inputSchema: { type: 'object', properties: { place: { type: 'string', description: 'the base to build up, as named in SITUATION.places' }, build: { type: 'string', enum: ['airfield', 'port', 'fuel', 'guns', 'ramp', 'radar'], description: 'what to build, only if he says; guns: a flak battery' }, from: { type: 'string', description: 'the base whose work is to stop for it, only if he says' } }, required: ['place'] },
    async execute(input) { const i = input || {}; return act('seabees', { ...i, again: state.done.length }, () => String(i.place || ''), place => ctx.sendSeabees({ to: place, what: i.build, from: i.from }), place => i.build === 'guns' ? `flak will be built at ${place}` : `the Seabees will build up ${place}`); },
  });
  if (P.kind === 'staff' && typeof ctx.setPriorities === 'function') {
    const areas = areaList(snap);
    tools.push({
      name: 'set_priorities',
      description: `Set the standing theater priorities that commanders follow when they have no specific orders. Replaces the whole list. Most important first, at most ${MAX_PRIORITIES}. Call once, only on a clear instruction from the Admiral.`,
      inputSchema: {
        type: 'object',
        properties: {
          priorities: {
            type: 'array', minItems: 1, maxItems: MAX_PRIORITIES,
            items: { type: 'object', properties: { area: areas.length ? { type: 'string', enum: areas } : { type: 'string' }, aim: { type: 'string', enum: AIMS } }, required: ['area', 'aim'] },
          },
        },
        required: ['priorities'],
      },
      async execute(input) {
        return act('priorities', input, sn => normPriorities(input, sn), a => ctx.setPriorities(cmdrId, a), a => prioritiesBuilt(a.priorities));
      },
    });
  }
  return tools;
}
async function runStaffAction(state, call, built) {
  try {
    const r = (await call()) || {};
    if (r.ok) { state.done.push(r.summary || built); return { ok: true, summary: r.summary || built }; }
    state.actionError = r.error || 'refused';
    return { ok: false, error: state.actionError };
  } catch (e) { state.actionError = errText(e); return { ok: false, error: state.actionError }; }
}

/* ---------------- staff: ships waiting in port, standing priorities ---------------- */
const unUSS = s => String(s || '').replace(/^\s*u\.?s\.?s\.?\s+/i, '').trim();
function poolShips(snap) {
  const out = [];
  for (const p of (snap && snap.pools) || []) for (const s of (p && p.ships) || []) {
    const name = typeof s === 'string' ? s : s && s.name;
    if (name) out.push({ name: String(name), type: (s && s.type) || '', base: p.base || '' });
  }
  return out;
}
function matchShip(name, pool) {
  const k = norm(unUSS(name));
  if (!k) return null;
  const exact = pool.find(s => norm(unUSS(s.name)) === k);
  if (exact) return exact.name;
  const part = pool.filter(s => { const n = norm(unUSS(s.name)); return n.includes(k) || k.includes(n); });
  return part.length === 1 ? part[0].name : null;
}
function normTarget(to, snap) {
  const t = String(to || '').trim();
  if (!t) return undefined;
  if (/^(new|a new|new (task force|tf|group)|form( a)? new)\b/i.test(t) || /\bnew\b/i.test(t)) return 'new';
  const others = ((snap && snap.otherUnits) || []).filter(o => o && o.id);
  const direct = others.find(o => o.id === t || norm(o.id) === norm(t));
  if (direct) return direct.id;
  const num = tfNum(t) || (/^\d+$/.test(t) ? t : null);
  if (num) { const o = others.find(x => tfNum(x.name) === num || tfNum(x.id) === num || norm(x.id) === 'tf' + num); if (o) return o.id; }
  return normScreen(t, snap);
}
function normAssign(input, snap) {
  const i = input || {};
  const raw = (Array.isArray(i.ships) ? i.ships : typeof i.ships === 'string' ? i.ships.split(/\s*,\s*|\s+and\s+/) : []).map(String).filter(s => s.trim());
  if (!raw.length) throw new Error('name the ships to assign');
  const pool = poolShips(snap);
  let ships = raw;
  if (pool.length) {
    const bad = raw.filter(s => !matchShip(s, pool));
    if (bad.length) throw new Error(`not waiting in port: ${listJoin(bad)}. Waiting: ${listJoin([...new Set(pool.map(s => s.name))])}`);
    ships = [...new Set(raw.map(s => matchShip(s, pool)))];
  }
  const to = normTarget(i.to, snap);
  if (!to) {
    const ids = ((snap && snap.otherUnits) || []).filter(o => o && o.id).map(o => o.id);
    throw new Error(i.to ? `no task force called "${i.to}"${ids.length ? `; use ${listJoin(ids)} or "new"` : '; use "new"'}` : 'say which task force, or "new"');
  }
  return { ships, to };
}
function assignBuilt(args, snap) {
  const tn = args.to === 'new' ? 'form a new task force' : `join ${otherUnitName(snap, args.to) || args.to}`;
  return `${listJoin(args.ships)} will ${tn}`;
}

const AREA_STOP = new Set(['and', 'to', 'the', 'of', 'sea', 'pacific', 'islands', 'island', 'area', 'theater']);
const AREA_ALIASES = [
  [/hawaii|midway/i, ['hawaii', 'hawaiian islands', 'oahu', 'pearl', 'pearl harbor', 'midway', 'johnston', 'home waters']],
  [/australia/i, ['australia', 'supply line', 'supply route', 'sea lane', 'sea lanes', 'lifeline', 'samoa', 'fiji', 'new caledonia', 'noumea', 'palmyra', 'christmas island', 'canton', 'tonga', 'efate', 'south pacific']],
  [/coral/i, ['port moresby', 'moresby', 'new guinea', 'papua', 'lae', 'salamaua']],
  [/solomon/i, ['solomon', 'guadalcanal', 'tulagi', 'bougainville', 'rabaul', 'espiritu santo']],
  [/central/i, ['marshalls', 'marshall islands', 'gilberts', 'gilbert islands', 'wake', 'truk', 'kwajalein', 'marcus', 'tarawa', 'makin', 'carolines', 'mandates', 'nauru']],
  [/aleutian/i, ['aleutian', 'alaska', 'dutch harbor', 'kiska', 'attu', 'adak', 'north pacific']],
];
function areaList(snap) { return ((snap && snap.areas) || []).map(a => typeof a === 'string' ? a : a && (a.name || a.area)).filter(Boolean).map(String); }
function areaKeys(areas) { // [key, area, viaName]
  const keys = [];
  for (const a of areas) {
    keys.push([a.toLowerCase(), a, true]);
    for (const w of a.toLowerCase().split(/[^a-z]+/)) if (w.length >= 4 && !AREA_STOP.has(w)) keys.push([w, a, true]);
    for (const [rx, al] of AREA_ALIASES) if (rx.test(a)) for (const k of al) keys.push([k, a, false]);
  }
  return keys;
}
// Areas named in free text, in order of appearance: [{area, i, end, viaName}]
function findAreas(t, areas) {
  const raw = [];
  for (const [k, a, viaName] of areaKeys(areas)) {
    const rx = new RegExp(`(?<![a-z])${escRx(k)}s?(?![a-z])`, 'g');
    let m; while ((m = rx.exec(t))) raw.push({ i: m.index, end: m.index + m[0].length, area: a, viaName });
  }
  raw.sort((a, b) => (b.end - b.i) - (a.end - a.i) || a.i - b.i);
  const kept = [];
  for (const h of raw) if (!kept.some(k => h.i < k.end && k.i < h.end)) kept.push(h);
  return kept.sort((a, b) => a.i - b.i);
}
function matchArea(s, areas) {
  if (!areas.length) return String(s || '').trim() || null;
  const k = norm(s);
  const exact = areas.find(a => norm(a) === k);
  if (exact) return exact;
  const h = findAreas(String(s || '').toLowerCase(), areas)[0];
  return h ? h.area : null;
}
function normPriorities(input, snap) {
  const list = Array.isArray(input && input.priorities) ? input.priorities : [];
  if (!list.length) throw new Error('give at least one priority');
  const areas = areaList(snap), out = [], bad = [];
  for (const p of list) {
    const area = matchArea(p && p.area, areas);
    const aimRaw = String((p && p.aim) || '').toLowerCase();
    const aim = AIMS.includes(aimRaw) ? aimRaw : /raid|hit|strike|attack|harass|offen/.test(aimRaw) ? 'raid' : /defen|hold|protect|guard|cover|secure/.test(aimRaw) ? 'defend' : null;
    if (!area || !aim) { bad.push(String((p && p.area) || '?')); continue; }
    if (!out.some(x => x.area === area)) out.push({ area, aim });
  }
  if (bad.length) throw new Error(`cannot place ${listJoin(bad)}${areas.length ? `. Areas: ${areas.join('; ')}` : ''}; aim must be defend or raid`);
  return { priorities: out.slice(0, MAX_PRIORITIES) };
}
const areaPhrase = a => /^(the )/i.test(a) || /^(hawaii|australia|midway)/i.test(a) ? a : (/^(line|coral|solomons|central|aleutians)/i.test(a) ? 'the ' + a : a);
function prioritiesBuilt(ps) {
  if (!ps || !ps.length) return 'no standing priorities';
  return 'Standing priorities: ' + ps.map((p, n) => `${n === 0 ? '' : 'then '}${p.aim} ${areaPhrase(p.area)}`).join(', ');
}

/* ---------------- name index (built from the snapshot) ---------------- */
const GENERIC_TAIL = /^(island|islands|harbor|harbour|atoll|bay|point|field|base|station|strait|sound|lagoon|roads|anchorage)$/i;
const NAME_STOP = new Set(['case', 'hull', 'long', 'ward', 'king', 'page', 'pope', 'ford', 'john', 'paul', 'fox', 'new', 'port', 'fort', 'san', 'cape', 'mount', 'saint', 'the', 'us', 'our', 'them', 'home']);
const ENEMY_RX = /\b(enemy|japs?|japanese|them|kido butai|carriers?|their fleet|nips?)\b/;

function nameIndex(snap) {
  const idx = []; // [key(lowercase), canonical name, type]
  const add = (k, n, type) => { k = String(k || '').toLowerCase().trim(); if (k.length >= 3 && n && !NAME_STOP.has(k)) idx.push([k, n, type]); };
  const places = snap.places || [];
  const placeNames = new Set();
  for (const p of places) {
    const n = placeName(p); if (!n) continue; placeNames.add(n);
    add(n, n, 'place');
    const words = String(n).split(/\s+/);
    if (words.length > 1 && GENERIC_TAIL.test(words[words.length - 1])) add(words.slice(0, -1).join(' '), n, 'place');
    for (const a of [].concat((p && (p.aliases || p.alias)) || [])) add(a, n, 'place');
  }
  const findPlace = rx => [...placeNames].find(n => rx.test(n));
  const pearl = findPlace(/^pearl/i);
  if (pearl) { add('pearl', pearl, 'place'); add('oahu', pearl, 'place'); add('hawaii', pearl, 'place'); }
  const units = [snap.unit, ...(snap.otherUnits || [])].filter(u => u && (u.name || u.id));
  for (const u of units) {
    const n = u.name || u.id;
    add(n, n, 'unit'); add(u.id, n, 'unit');
    const num = tfNum(u.name) || tfNum(u.id);
    if (num) for (const k of [`tf ${num}`, `tf${num}`, `tf-${num}`, `task force ${num}`, `taskforce ${num}`]) add(k, n, 'unit');
    if (u.commander) add(lastName(u.commander), n, 'unit');
    for (const c of u.carriers || []) if (c && c.name) { add(c.name, n, 'unit'); add(String(c.name).replace(/^uss\s+/i, ''), n, 'unit'); }
    for (const s of u.ships || []) { add(s, n, 'unit'); add(String(s).replace(/^uss\s+/i, ''), n, 'unit'); }
  }
  for (const c of snap.contacts || []) if (c && c.label) add(stripQ(c.label), c.label, 'contact');
  return idx;
}
const escRx = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Returns [{n, type, i}] in order of appearance; longer keys win over overlapping shorter ones.
function findHits(t, snap) {
  const raw = [];
  for (const [k, n, type] of nameIndex(snap)) {
    const rx = new RegExp(`(?<![a-z0-9])${escRx(k)}(?![a-z0-9])`, 'g');
    let m; while ((m = rx.exec(t))) raw.push({ i: m.index, end: m.index + k.length, n, type });
  }
  raw.sort((a, b) => (b.end - b.i) - (a.end - a.i) || a.i - b.i);
  const kept = [];
  for (const h of raw) if (!kept.some(k => h.i < k.end && k.i < h.end) && !kept.some(k => k.n === h.n)) kept.push(h);
  const hasContact = kept.some(h => h.type === 'contact');
  if (ENEMY_RX.test(t) && !hasContact) {
    const cs = (snap.contacts || []).filter(c => c && c.label).slice().sort((a, b) => (/carrier/i.test(b.label) - /carrier/i.test(a.label)) || ((a.ageHours ?? 99) - (b.ageHours ?? 99)));
    kept.push({ i: t.search(ENEMY_RX), n: cs.length ? cs[0].label : '__enemy_unknown', type: cs.length ? 'contact' : 'enemy' });
  }
  return kept.sort((a, b) => a.i - b.i);
}
const findNames = (t, snap) => findHits(t, snap).map(h => h.n);

/* ---------------- local fallback (no AI) ---------------- */
const QUESTION_RX = /\?|^\s*(what|what's|whats|how|where|where's|wheres|when|who|why|which|are|is|do|does|did|can|could|any|anything|have|has|got|status|report|sitrep|update|tell me|give me)\b/i;

function refPoint(snap) {
  const u = snap.unit;
  if (u && hasPos(u.position)) return { lat: u.position.lat, lon: u.position.lon, name: u.name || 'us', self: true };
  const ph = (snap.places || []).find(p => p && /^pearl/i.test(p.name || '') && hasPos(p));
  return ph ? { lat: ph.lat, lon: ph.lon, name: ph.name } : PEARL;
}
function relText(target, snap) { // "about 300 miles to our northwest" / "about 300 miles northwest of Pearl Harbor"
  if (!hasPos(target)) return '';
  const ref = refPoint(snap), d = gdist(ref, target), b = gbear(ref, target);
  if (d < 15) return ref.self ? 'close aboard' : `right at ${ref.name}`;
  return ref.self ? `about ${fmtMiles(d)} miles to our ${compass(b)}` : `about ${fmtMiles(d)} miles ${compass(b)} of ${ref.name}`;
}
function otherUnitName(snap, id) { const o = (snap.otherUnits || []).find(x => x && x.id === id); return o ? (o.name || o.id) : null; }

function unitPhrase(o, snap) {
  if (!o || !o.posture) return 'hold to no particular orders';
  if (o.described) return noDot(o.described).replace(/^(we will|we'll|to)\s+/i, '');
  const n = o.objectiveName || 'our station', r = o.radiusMiles;
  if (o.posture === 'raid') return `raid ${o.objectiveName || 'the enemy base'}, strike at dawn, and withdraw${snap && snap.unit && snap.unit.homeBase ? ' to ' + snap.unit.homeBase : ''}`;
  const within = r ? `, staying within ${r} miles` : '';
  if (o.posture === 'patrol') return /^\d/.test(n) ? `patrol ${n}${within}` : `patrol around ${n}${within}`;
  if (o.posture === 'strike' && o.target === 'surface') return `go after ${o.objectiveName || 'their ships'} and strike`;
  if (o.posture === 'strike') return `${/^\d/.test(n) ? 'take station ' + n : 'go to ' + n} and strike the enemy ships we find${r ? ` within ${r} miles` : ''}`;
  if (o.posture === 'screen') return `stay with ${otherUnitName(snap, o.screenOf) || 'the other task force'}`;
  if (o.posture === 'support') return `support ${otherUnitName(snap, o.screenOf) || 'the other task force'} from a station of our own`;
  if (o.posture === 'port') return o.objectiveName ? `go into ${o.objectiveName} and stay in port` : 'stay in port';
  return o.objectiveName ? `return to ${o.objectiveName}` : 'return to the nearest friendly base';
}

// "closing in" -> "We are closing in."; "night run" -> "We are on the night run."
function stageText(o) {
  const st = noDot(o && o.posture === 'raid' && o.raidStage);
  if (!st) return '';
  if (/^(we|the raid|our)\b/i.test(st)) return sentence(cap(st));
  if (/^[a-z]+ing\b/i.test(st)) return `We are ${st.toLowerCase()}.`;
  return `We are on the ${st.toLowerCase().replace(/^(the|a|an)\s+/, '')}.`;
}
function carrierLine(cs, who) {
  cs = (cs || []).filter(c => c && c.name);
  if (!cs.length) return who ? `${who} has no carriers, Admiral.` : 'We have no carriers with us, Admiral.';
  const parts = cs.map(c => c.status === 'sunk' ? `${c.name} is lost` : `${c.name} has ${c.aircraft ?? 'an unknown number of'} aircraft${isFinite(c.fighters) && c.status !== 'sunk' ? `, ${c.fighters} of them fighters` : ''}${c.status === 'damaged' ? ', though she is damaged' : ''}`);
  return cap((who ? `With ${who}, ` : '') + listJoin(parts)) + ', Admiral.';
}
function contactLine(c, snap) {
  let where = '';
  if (snap.unit && isFinite(c.distanceMiles) && c.distanceMiles !== null) where = `${fmtMiles(c.distanceMiles)} miles to our ${compass(c.bearingDeg)}`;
  else if (hasPos(c)) where = relText(c, snap);
  else if (isFinite(c.distanceMiles) && c.distanceMiles !== null) where = `${fmtMiles(c.distanceMiles)} miles out`;
  const age = isFinite(c.ageHours) && c.ageHours !== null ? (c.ageHours < 1 ? 'within the hour' : `${Math.round(c.ageHours)} hour${Math.round(c.ageHours) === 1 ? '' : 's'} ago`) : '';
  const unc = isFinite(c.uncertaintyMiles) && c.uncertaintyMiles !== null ? `, give or take ${r10(c.uncertaintyMiles) || 10} miles` : '';
  const note = c.note ? ` (${noDot(c.note)})` : '';
  return `${stripQ(c.label)}${note}${c.source ? ' reported by ' + c.source : ''}${age ? ' ' + age : ''}${where ? ', ' + where : ''}${unc}`;
}
function placeLine(p, snap) {
  const own = OWNER_WORD[p.owner];
  const fac = [p.airfield && 'an airfield', p.port && 'an anchorage'].filter(Boolean);
  const where = relText(p, snap);
  const bits = [own, fac.length ? `with ${listJoin(fac)}` : '', where].filter(Boolean);
  return bits.length ? `${p.name} is ${bits.join(', ')}, Admiral.` : `I have no particulars on ${p.name}, Admiral.`;
}
function confText(c) {
  if (c == null || c === '') return '';
  if (typeof c === 'number') return `${Math.round(c <= 1 ? c * 100 : c)} percent confidence`;
  return /confiden/i.test(c) ? String(c) : `${c} confidence`;
}

function intelAnswer(t, snap, hits) {
  let items = (snap.intel || []).filter(i => i && (i.group || i.estimate));
  const narrow = rx => { const f = items.filter(i => rx.test(`${i.group || ''} ${i.estimate || ''}`)); if (f.length) items = f; };
  const named = (hits || []).filter(h => h.type === 'place').map(h => h.n);
  if (named.length) narrow(new RegExp(named.map(escRx).join('|'), 'i'));
  if (/\bcarriers?|kido butai|striking force|flattops?\b/.test(t)) narrow(/carrier|kido|striking|cardiv|flattop/i);
  else if (/\bbattleships?|main body\b/.test(t)) narrow(/battleship|main body|batdiv/i);
  else if (/\btransports?|invasion|occupation|landing\b/.test(t)) narrow(/transport|invasion|occupation|landing/i);
  const sightings = (snap.contacts || []).filter(c => c && c.label && !/forecast|estimate/i.test(c.note || '')).sort((a, b) => (a.ageHours ?? 99) - (b.ageHours ?? 99));
  let s;
  if (!items.length) s = 'Nothing firm from the traffic just now, Admiral. We will pass it along the moment we have something.';
  else {
    const line = i => `${i.group ? i.group + ', ' : ''}${noDot(i.estimate || 'whereabouts unknown')}${confText(i.confidence) ? ` (${confText(i.confidence)})` : ''}`;
    s = `Our best estimates from the traffic, Admiral, and they are estimates, not sightings: ${items.slice(0, 3).map(line).join('; ')}.`;
  }
  if (sightings.length) s += ` Separately, the latest sighting: ${contactLine(sightings[0], snap)}.`;
  return s;
}

function baseLine(b, patrolFirst) {
  const n = k => (isFinite(b[k]) && b[k] !== null ? +b[k] : null);
  const pp = n('patrolPlanes'), f = n('fighters'), bo = n('bombers');
  const rest = [f != null && plural(f, 'fighter'), bo != null && plural(bo, 'bomber')].filter(Boolean);
  if (pp == null && !rest.length) return `I have no aircraft count for ${b.name}.`;
  if (!pp && !f && !bo) return `${b.name} has no aircraft based there just now.`;
  if (patrolFirst && pp != null) return `${b.name} has ${plural(pp, 'patrol plane')}${rest.length ? `, along with ${listJoin(rest)}` : ''}.`;
  return `${b.name} has ${listJoin([pp != null && plural(pp, 'patrol plane'), ...rest].filter(Boolean))}.`;
}
function basesAnswer(t, snap, hits) {
  const bases = (snap.bases || []).filter(b => b && b.name);
  const patrolFirst = /\b(pbys?|patrol|catalinas?|search planes?|flying boats?|scouts?)\b/.test(t);
  const placeHits = (hits || []).filter(h => h.type === 'place');
  if (!bases.length) return 'I have no aircraft figures from the bases just now, Admiral.';
  const named = placeHits.map(h => bases.find(b => b.name === h.n)).filter(Boolean);
  if (named.length) return named.slice(0, 3).map(b => baseLine(b, patrolFirst)).join(' ').replace(/\.$/, ', Admiral.');
  if (placeHits.length) return `I have no aircraft listed at ${placeHits[0].n}, Admiral.`;
  const ours = bases.filter(b => b.owner !== 'jp');
  const sum = k => ours.reduce((a, b) => a + (+b[k] || 0), 0);
  if (patrolFirst) {
    const withP = ours.filter(b => +b.patrolPlanes > 0).sort((a, b) => b.patrolPlanes - a.patrolPlanes);
    if (!withP.length) return 'We have no patrol planes at any base just now, Admiral.';
    return `We have ${plural(sum('patrolPlanes'), 'patrol plane')} at ${plural(withP.length, 'base')}, Admiral. The most are at ${listJoin(withP.slice(0, 3).map(b => `${b.name} (${b.patrolPlanes})`))}.`;
  }
  return `Across ${plural(ours.length, 'base')} we have ${plural(sum('patrolPlanes'), 'patrol plane')}, ${plural(sum('fighters'), 'fighter')}, and ${plural(sum('bombers'), 'bomber')}, Admiral. Name a base and I will give you its numbers.`;
}
function recentAnswer(snap, n = 3) {
  const r = (snap.recent || []).filter(Boolean).map(String);
  if (!r.length) return 'Nothing new to report, Admiral.';
  return `Latest news, Admiral: ${r.slice(-n).map(noDot).join('; ')}.`;
}

async function answerDistance(t, snap, ctx, P) {
  const selfName = P.hasShips ? (snap.unit.name || snap.unit.id) : null;
  const names = findNames(t, snap).filter(n => n !== selfName);
  if (!names.length) return 'Distance to where, Admiral?';
  if (names.includes('__enemy_unknown')) return 'We have no fix on the enemy, Admiral, so I cannot give you a range.';
  const selfKey = P.hasShips ? String(snap.unit.id || snap.unit.name) : 'Pearl Harbor';
  let from = selfKey, to = names[0];
  if (names.length >= 2) { from = names[0]; to = names[1]; }
  if (from === to) return 'Say again, Admiral. Distance from where to where?';
  let r = null;
  try { r = await ctx.distance(from, to); } catch (e) { r = null; }
  if (!r || r.error || !isFinite(r.miles)) { // work it out locally from what the snapshot knows
    const pos = n => { if (n === selfKey) return refPoint(snap); const p = (snap.places || []).find(x => x && x.name === n); if (hasPos(p)) return p; const c = (snap.contacts || []).find(x => x && x.label === n); return hasPos(c) ? c : null; };
    const a = pos(from), b = pos(to);
    if (a && b) r = { miles: gdist(a, b), bearingDeg: gbear(a, b) };
    else { const c = (snap.contacts || []).find(c => c.label === to); if (c && snap.unit && from === selfKey && isFinite(c.distanceMiles)) r = { miles: c.distanceMiles, bearingDeg: c.bearingDeg }; }
  }
  if (!r || !isFinite(r.miles)) return `I can't work out the range to ${stripQ(to)}, Admiral.`;
  const fromTxt = from === selfKey ? (P.hasShips ? 'us' : 'Pearl') : stripQ(from);
  const isContact = (snap.contacts || []).some(c => c.label === to);
  return `${cap(stripQ(to))}${isContact ? ', as last reported,' : ''} is about ${fmtMiles(r.miles)} miles from ${fromTxt}, bearing ${String(Math.round(r.bearingDeg)).padStart(3, '0')}, Admiral.`;
}

function ownPosition(u) {
  const mov = u.speedKnots > 0.5 ? `, making ${Math.round(u.speedKnots)} knots on course ${String(Math.round(u.headingDeg || 0)).padStart(3, '0')}` : ', lying to';
  return `We are ${(u.position && u.position.described) || 'at sea'}${mov}, Admiral.`;
}
function whereAnswer(h, snap, P) {
  if (h.type === 'enemy') return P.kind === 'intel' ? intelAnswer('carriers', snap, []) : 'We have no fix on the enemy, Admiral.';
  if (h.type === 'contact') { const c = (snap.contacts || []).find(x => x.label === h.n); return c ? `${cap(contactLine(c, snap))}, Admiral.` : NO_INFO; }
  if (h.type === 'unit') {
    if (P.hasShips && (h.n === snap.unit.name || h.n === snap.unit.id)) return ownPosition(snap.unit);
    const o = (snap.otherUnits || []).find(x => x && (x.name === h.n || x.id === h.n));
    if (!o) return NO_INFO;
    const rel = P.hasShips && isFinite(o.distanceMiles) && o.distanceMiles !== null ? `, ${fmtMiles(o.distanceMiles)} miles to our ${compass(o.bearingDeg)}` : '';
    return `${o.name || o.id}${o.commander ? ` (${o.commander})` : ''} is ${o.described || 'at sea'}${rel}, Admiral.${o.orders ? ` Their orders are to ${noDot(o.orders)}.` : ''}`;
  }
  const p = (snap.places || []).find(x => x && x.name === h.n);
  return p ? placeLine(p, snap) : NO_INFO;
}

function sitrep(snap, P) {
  const u = snap.unit;
  if (P.hasShips) {
    const cs = (u.carriers || []).filter(c => c && c.name);
    const ok = cs.filter(c => c.status !== 'sunk');
    let s = ownPosition(u) + (u.order && u.order.posture ? ` Our orders are to ${unitPhrase(u.order, snap)}.` : ' We have no standing orders.');
    const stg = stageText(u.order); if (stg) s += ' ' + stg;
    if (cs.length) s += ` ${listJoin(ok.map(c => `${c.name}${c.status === 'damaged' ? ' (damaged)' : ''}`)) || 'No carriers'}${ok.length ? ` with ${ok.reduce((a, c) => a + (+c.aircraft || 0), 0)} aircraft` : ''}.`;
    if (isFinite(u.fuelPct) && u.fuelPct !== null) s += ` Fuel ${Math.round(u.fuelPct)} percent.`;
    if (P.cautious && u.fuelPct < 60) s += ' I would like to fuel before long.';
    return s;
  }
  if (P.kind === 'intel') return intelAnswer('', snap, []);
  const bits = [];
  if (snap.time) bits.push(`It is ${noDot(snap.time)}.`);
  const r = (snap.recent || []).filter(Boolean);
  if (r.length) bits.push(`Latest: ${r.slice(-2).map(noDot).join('; ')}.`);
  const cs = (snap.contacts || []).filter(c => c && c.label);
  bits.push(cs.length ? `${plural(cs.length, 'enemy contact')} reported; the freshest is ${contactLine(cs.slice().sort((a, b) => (a.ageHours ?? 99) - (b.ageHours ?? 99))[0], snap)}.` : 'No enemy contacts reported.');
  return bits.join(' ').replace(/\.$/, ', Admiral.');
}

async function statusAnswer(cmdrId, t, snap, ctx) {
  const P = cmdrInfo(cmdrId, snap);
  const u = P.hasShips ? snap.unit : null;
  const hits = findHits(t, snap);
  const enemyQ = /\b(enemy|japs?|japanese|their|nips?)\b/.test(t);
  if (/^\s*(status|sitrep|report|situation|update)( report| please| update)?\s*\??$/.test(t) || /\b(sitrep|status report|situation report)\b/.test(t)) return sitrep(snap, P);
  if (/\b(how far|distance|range to|how many miles)\b/.test(t)) return answerDistance(t, snap, ctx, P);
  if (u && /\braid\b/.test(t) && !enemyQ) {
    if (!u.order || u.order.posture !== 'raid') return `We are not on a raid, Admiral. Our orders are to ${unitPhrase(u.order, snap)}.`;
    return `Our orders are to ${unitPhrase(u.order, snap)}, Admiral.${stageText(u.order) ? ' ' + stageText(u.order) : ''}`;
  }
  if (P.kind === 'staff') { const a = staffStatus(t, snap); if (a) return a; }
  // "where is X"
  if (/\b(where are you|where you|your position|your location|where is your|where's your|your posit)\b/.test(t)) {
    if (u) return ownPosition(u);
    return P.kind === 'fleet' ? 'I have no position for you just now, Admiral.' : 'We are at Pearl, Admiral, same as you.';
  }
  const whereQ = /\b(where|whereabouts|location of|position of)\b/.test(t);
  if (whereQ && hits.length) return whereAnswer(hits[0], snap, P);
  // aircraft
  if (/\b(planes?|aircraft|air ?groups?|squadrons?|fighters|bombers|pbys?|catalinas?|flying boats?)\b/.test(t)) {
    if (P.kind === 'staff') return basesAnswer(t, snap, hits);
    if (P.kind === 'intel') return /\b(enemy|japs?|japanese|their|carriers?)\b/.test(t) ? intelAnswer(t, snap, hits) : 'Our own aircraft are for the fleet staff, Admiral. We follow the Japanese.';
    const ou = hits.find(h => h.type === 'unit' && (!u || (h.n !== u.name && h.n !== u.id)));
    const o = ou && (snap.otherUnits || []).find(x => x.name === ou.n || x.id === ou.n);
    if (o) return carrierLine(o.carriers, o.name || o.id);
    if (u) { let s = carrierLine(u.carriers); if (isFinite(u.fightersOnPatrol) && u.fightersOnPatrol > 0) s += ` ${u.fightersOnPatrol} fighters are up on patrol.`; return s; }
    return 'I have no aircraft figures for you, Admiral.';
  }
  if (/\b(fuel|oil|tankers?|oilers?|bunkers?)\b/.test(t)) {
    if (!u) return P.kind === 'staff' ? 'I have no fuel figures for the bases, Admiral. Ask each task force for its own.' : 'We have nothing on fuel here, Admiral.';
    if (!isFinite(u.fuelPct) || u.fuelPct === null) return 'I have no fuel figure for you just now, Admiral.';
    let s = `Fuel is at ${Math.round(u.fuelPct)} percent, Admiral.`;
    if (P.cautious && u.fuelPct < 75) s += ' I would rather not run far without an oiler.';
    return s;
  }
  // another unit by name
  const ouHit = hits.find(h => h.type === 'unit' && (!u || (h.n !== u.name && h.n !== u.id)));
  if (ouHit && /\b(doing|position|up to|status|how is|how's|orders?|about)\b/.test(t)) return whereAnswer(ouHit, snap, P);
  // a place by name, any question about it ("what about Truk", "tell me about Wake")
  const placeHit = hits.find(h => h.type === 'place');
  if (placeHit && /\b(about|know|tell me|what is|what's|ours|theirs|held|hold)\b/.test(t) && !/\b(planes?|aircraft)\b/.test(t)) {
    if (P.kind === 'intel') return intelAnswer(t, snap, hits);
    return whereAnswer(placeHit, snap, P);
  }
  if (/\b(news|reinforcements?|brief|briefing|happening|going on|anything new|what's new|whats new)\b/.test(t) && P.kind !== 'intel') return recentAnswer(snap);
  if (/\b(damage|damaged|hurt|condition|ships?|sunk|casualt|losses|status|shape)\b/.test(t) && !enemyQ) {
    if (!u) return P.kind === 'staff' ? recentAnswer(snap) : 'No word of damage here, Admiral.';
    const cs = (u.carriers || []).filter(c => c && c.name);
    const bad = cs.filter(c => c.status && c.status !== 'ok');
    const ships = Array.isArray(u.ships) && u.ships.length ? ` With us: ${listJoin(u.ships.slice(0, 8))}${u.ships.length > 8 ? ', and others' : ''}.` : (u.escorts ? ` ${typeof u.escorts === 'number' ? u.escorts + ' escorts with us' : 'Escorts: ' + noDot(u.escorts)}.` : '');
    return (bad.length ? cap(cs.map(c => `${c.name} ${c.status === 'sunk' ? 'is lost' : c.status === 'damaged' ? 'is damaged' : 'is sound'}`).join(', ')) + ', Admiral.' : `All ships sound, Admiral${cs.length ? `, ${listJoin(cs.map(c => c.name))} ready` : ''}.`) + ships;
  }
  if (/\b(orders?|doing|mission|plan|heading|eta|arrive|get there)\b/.test(t) && !enemyQ) {
    if (!u) return P.kind === 'intel' ? 'Reading their traffic and passing on everything we get, Admiral.' : 'Tracking the bases, the patrol reports, and the reinforcements, and passing it all to you, Admiral.';
    if (!u.order || !u.order.posture) return 'We have no standing orders, Admiral.';
    let s = `Our orders are to ${unitPhrase(u.order, snap)}, Admiral.`;
    const stg = stageText(u.order); if (stg) s += ' ' + stg;
    if (u.etaText && !(u.order.posture === 'raid' && /withdraw/i.test(u.order.raidStage || ''))) s += ' ' + sentence(u.etaText);
    return s;
  }
  if (/\b(strikes?|in the air|airborne|attack(s)? (going|under ?way))\b/.test(t)) {
    const st = (snap.strikes || (u && u.strikesAirborne) || []).filter(Boolean);
    if (!st.length) return 'No strikes in the air, Admiral.';
    return cap(st.slice(0, 3).map(s => `${s.name}${s.side ? ` (${/^us$/i.test(s.side) ? 'ours' : 'theirs'})` : ''}, ${s.phase}`).join('; ')) + ', Admiral.';
  }
  if (/\b(enemy|japs?|japanese|nips?|contacts?|sightings?|kido butai|their (carriers|fleet)|carriers|know|intel|intelligence|scouts?|seen|spotted|find|estimates?)\b/.test(t)) {
    if (P.kind === 'intel') return intelAnswer(t, snap, hits);
    const cs = (snap.contacts || []).filter(c => c && c.label).sort((a, b) => (a.ageHours ?? 99) - (b.ageHours ?? 99));
    if (!cs.length) return P.kind === 'staff' ? 'No patrol plane has reported the enemy, Admiral.' : 'No reports of the enemy yet, Admiral.';
    return (P.kind === 'staff' ? 'Latest patrol reports, Admiral: ' : 'Latest reports, Admiral: ') + cs.slice(0, 3).map(c => contactLine(c, snap)).join('; ') + '.';
  }
  if (/\b(time|clock|date|day|daylight|dark|sunrise|sunset)\b/.test(t)) {
    const lt = snap.localTimeAtUnit || snap.time;
    return lt ? `It is ${noDot(lt)} here, Admiral${snap.daylight === false ? ', and still dark' : ''}.` : 'I have no time check for you, Admiral.';
  }
  if (whereQ) return hits.length ? NO_INFO : 'I have no position for that, Admiral.';
  return null;
}

function pendingAnswer(t, choices) {
  const has = rx => choices.find(c => rx.test(c.toLowerCase()));
  const direct = choices.find(c => t.includes(c.toLowerCase()));
  if (direct) return direct;
  const stay = choices.find(c => /^(stay|hold|leave)/i.test(c)); // "Wake", "yes", "no, rest them": an answer by the place alone, or in a word
  if (stay && t.split(/\s+/).length <= 5) {
    const at = choices.find(c => c !== stay && t.includes(c.toLowerCase().replace(/^\w+ /, ''))); if (at) return at;
    if (/\b(no|rest|stay|hold|wait|not yet|negative)\b/.test(t)) return stay;
    if (/^(yes|yep|aye|ok|okay|approved?|agreed|go ahead|proceed|do it|affirmative)\b/.test(t)) return choices[0];
  }
  if (/\b(your call|you decide|up to you|your (judgment|judgement|discretion)|use your)\b/.test(t)) return has(/your call/);
  if (/\b(hold|wait|no|negative|stay|not yet|belay)\b/.test(t)) return has(/hold|wait/);
  if (/\b(close|closer|range|get nearer|move in)\b/.test(t)) return has(/close/);
  if (/\b(yes|aye|launch|go|now|attack|strike|hit|do it|affirmative)\b/.test(t)) return has(/launch|attack/) || has(/close/);
  return undefined;
}

// "attack the cruiser force", "strike the ships near Truk", "hit that convoy": ships at sea that are not carriers
function surfaceParse(t, snap) {
  if (!/\b(strike|attack|hit|bomb|sink|go after)\b[^.]*\b(cruisers?|destroyers?|battleships?|transports?|convoys?|ships?|surface (force|group|ships?))\b/.test(t) || /\bcarriers?\b/.test(t)) return null;
  const at = findHits(t, snap).find(h => h.type === 'place'); return { posture: 'strike', target: 'surface', ...(at ? { objective: { place: at.n } } : {}) };
}

// slips of the thumb in a place's name ("maleolap", "truck", "rabual"): a word one letter out (two in a long name) is read as the place, unless it is a word of its own
const WORDS = new Set('making midday cannon canto panel water there their where these those north south enemy force fleet ships strike marine marines station target patrol search attack carrier carriers cruiser cruisers battle planes return support launch island islands harbor harbour point ocean might night fight right after other under until while about again small little order orders close closer withdraw wait would could should before trucks'.split(' '));
function slips(a, b) { // letters wrong, missing, too many or swapped
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]); for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) { d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] !== b[j - 1])); if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1); }
  return d[a.length][b.length];
}
export function spell(t, snap) {
  const idx = nameIndex(snap || {}), known = new Set(idx.flatMap(([k]) => k.split(/[^a-z0-9]+/))), names = [...new Set(idx.filter(([k, , type]) => type === 'place' && k.length >= 4 && /^[a-z]+$/.test(k)).map(([k]) => k))];
  return t.replace(/[a-z]{5,}/gi, w0 => { const w = w0.toLowerCase(); if (known.has(w) || WORDS.has(w)) return w0;
    const best = names.map(k => [slips(w, k), k]).filter(([d, k]) => k[0] === w[0] && d <= (k.length >= 8 ? 2 : 1)).sort((a, b) => a[0] - b[0]); return best.length && !(best[1] && best[1][0] === best[0][0]) ? best[0][1] : w0; });
}
// "raid X, then return to Pearl": the raid is the order; the port is where he wants us afterwards
const THEN_RX = /[,.;]?\s*\b(?:and\s+)?(?:then|afterwards?|after that)\b\s*,?\s*(?:to\s+)?(?:return|go|head|come|get|back|retire|withdraw|put in|sail|steam|proceed)\b([^.;,]*)/;
// Minimal order parser used when the game's own parser returns nothing. Conservative: needs an order verb.
// "attack the ships in port", "sink the ships at Truk": a raid on that port, or the last one raided, for the ships lying there
function shipsParse(t, snap) {
  if (!/\b(strike|attack|hit|raid|bomb|sink|get|go after|target)\b[^]*\b(ships?|shipping|anchorage)\b/.test(t)) return null;
  if (/\b(near|off|around|outside|(north|south|east|west)\w* of)\b/.test(t)) return null; // at sea, not in the harbour
  const at = findHits(t, snap).find(h => h.type === 'place'), p = at && (snap.places || []).find(p => p && p.name === at.n), last = snap.unit && snap.unit.lastRaid;
  if (p ? FRIENDLY_OWNERS.has(p.owner) || !p.owner || p.owner === 'neutral' : !last || !/\b(port|harbou?r|anchorage)\b/.test(t)) return null;
  return { posture: 'raid', objective: { place: p ? p.name : last }, target: 'ships' };
}
// how large a raid, and what in the place to hit: sets them on the order, and returns what he said that cannot be followed, in the commander's words
const AIM_WORDS = { ships: /\b(ships?|shipping|anchorage|harbou?r(?! facilities))\b/, port: /\b(docks?|dockyards?|whar(f|ves)|piers?|jett(y|ies)|cranes|the port|(port|harbou?r) facilities)\b/, fuel: /\b(fuel (dumps?|tanks?|depots?|stores|supply|supplies)|(the|their) fuel(?! (is|gets|falls|runs|drops))|oil( tanks?)?|tank farm|tanks|dumps?|depots?|stores|supplies)\b/, field: /\b(air ?fields?|air ?strips?|runways?|hangars?|air ?base|aerodromes?|(planes|aircraft|bombers|fighters) on the (ground|field)|parked (planes|aircraft)|seaplanes|flying boats)\b/ }, AIM_NAMES = { ships: 'the ships', port: 'the docks', fuel: 'the fuel', field: 'the airfield' };
function raidWords(t, order) {
  const said = Object.entries(AIM_WORDS).map(([k, rx]) => [k, t.search(rx)]).filter(x => x[1] >= 0).sort((a, b) => a[1] - b[1]).map(x => x[0]), no = t.match(/\b(troops?|garrison|barracks|guns?|batter(y|ies)|radar|radio( station)?|headquarters|hq|town)\b/), out = [];
  if (said[0]) order.target = said[0];
  if (/\b(light(ly)?|small|limited|partial|half|just enough)\b|\b(hold|keep) (some|the rest|half|most)\b/.test(t)) order.size = 'light'; else if (/\b(heavy|heavily|full|all[- ]out|maximum|max|everything|all (your|our|the) (planes|bombers)|with all)\b/.test(t)) order.size = 'heavy';
  if (said[1]) out.push(`I can give the crews one main target, so it is ${AIM_NAMES[said[0]]}.`);
  if (no && !said[0]) out.push(`I cannot send them for the ${no[1]} alone: it is a raid on the whole base.`);
  if (/\b(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sep(t|tember)?|oct(ober)?|nov(ember)?|dec(ember)?) \d|\b(tomorrow|tonight|(mon|tues|wednes|thurs|fri|satur|sun)day)\b/.test(t)) out.push('I cannot promise the day: we go in at the first dawn we can.');
  return out.join(' ');
}
function localParse(t, snap) {
  const hits = findHits(t, snap).filter(h => h.type !== 'enemy');
  const u = snap.unit || {};
  const notSelf = h => h.n !== u.name && h.n !== u.id;
  const placeOf = n => (snap.places || []).find(p => p && p.name === n);
  const firstPlace = hits.find(h => h.type === 'place');
  const firstUnit = hits.find(h => h.type === 'unit' && notSelf(h));
  const firstContact = hits.find(h => h.type === 'contact');
  let posture = null;
  // "retire to the east", "pull back 200 miles north": stand off at sea that way, unless a friendly port is named
  const pb = t.match(/\b(retire|withdraw|pull back|pull out|fall back|fall off|draw off|back off|open the range|clear out|move off)\b[^.]*?\b(northeast|northwest|southeast|southwest|north|south|east|west)\b/);
  const port = firstPlace && placeOf(firstPlace.n), portFriendly = port && (port.owner === 'us' || port.owner === 'allied');
  if (pb && !portFriendly && !/\b\d{2,4}\s*(?:nm|nautical miles?|miles?|mi)?\s+(?:north|south|east|west)\w*\s+of\b/.test(t)) {
    const mi = t.match(/(\d{2,4})\s*(?:nm|nautical miles?|miles?|mi)\b/);
    return { posture: 'patrol', objective: { relative: { place: 'here', bearing: DIRS[pb[2]], miles: mi ? Math.max(50, Math.min(600, +mi[1])) : 200 } } };
  }
  if (/\b(into port|in port|put in|put into|dock|refit|stay (in|at) port|go into)\b/.test(t)) posture = 'port';
  else if (/\b(return|head home|go home|come home|come back|withdraw|retire|fall back|back to)\b/.test(t)) posture = 'return';
  else if (/\b(combine|merge|amalgamate)\b/.test(t) && firstUnit) { const sc = normScreen(firstUnit.n, snap); return sc ? { posture: 'screen', screenOf: sc, merge: true } : null; }
  else if (/\b(screen|join|stay with|escort|rendezvous with|keep company with)\b/.test(t)) posture = 'screen';
  else if (/\b(support|back up|backup)\b/.test(t) || (/\bcover\b/.test(t) && firstUnit && !firstPlace)) posture = 'support';
  else if (/\b(strike|attack|hit|raid|bomb|go after)\b/.test(t)) posture = 'strike';
  else if (/\b(patrol|search|scout|hold|wait|loiter|cruise|guard|cover|watch|take station|station)\b/.test(t)) posture = 'patrol';
  else if (/\b(head|go|proceed|move|make for|sail|steam|get over|get to|set course)\b/.test(t) && (firstPlace || firstContact)) {
    const p = firstPlace && placeOf(firstPlace.n);
    posture = p && (p.owner === 'us' || p.owner === 'allied') && !/\b\d+\s*(nm|miles?|mi)\b/.test(t) ? 'return' : 'patrol';
  }
  if (!posture) return null;
  const o = { posture };
  if (posture === 'screen' || posture === 'support') { o.screenOf = normScreen(firstUnit ? firstUnit.n : '', snap); return o.screenOf ? o : null; }
  const rel = relOf(t, snap); if (rel) o.objective = { relative: rel };
  if (!o.objective) {
    if (firstPlace) o.objective = { place: firstPlace.n };
    else if (firstContact && posture !== 'return' && posture !== 'port') { const c = (snap.contacts || []).find(x => x.label === firstContact.n); if (hasPos(c)) o.objective = { lat: c.lat, lon: c.lon, name: stripQ(c.label) }; }
  }
  const radM = t.match(/\b(?:within|radius(?: of)?)\s+(\d{2,3})\b/);
  if (radM) o.radiusMiles = Math.max(50, Math.min(400, +radM[1]));
  if (posture === 'port' && !o.objective) return { needPlace: true, posture };
  return o;
}

// "raid Truk", "hit Wake", "bomb the airfield at Rabaul" -> raid; aimed at ships or no place -> null (strike path).
const RAID_VERB_RX = /\b(raid(s|ing)?|hit|strike|attack|bomb(s|ing)?|bombard|shell)\b/;
const SHIP_TARGET_RX = /\b(carriers?|flattops?|ships?|fleet|battleships?|cruisers?|destroyers?|transports?|convoys?|kido butai|striking force|invasion force|enemy force|their force|anything|whatever|any enemy)\b/;
// "approach from the east", "come in from the north", "via Howland": the way in, as ordered
const APPROACH_RX = /\b(?:approach(?:ing)?|come in|coming in|run in|close|go in|attack(?:ing)?|strike|hit (?:it|them))\s+(?:from|out of)\s+(?:the\s+)?(north(?:east|west)?|south(?:east|west)?|east|west)\b/;
function approachParse(t, snap) {
  const o = {}, a = t.match(APPROACH_RX) || t.match(/\bfrom the (north(?:east|west)?|south(?:east|west)?|east|west)\b/);
  if (a) o.approach = a[1];
  const v = t.match(/\b(?:via|by way of|going by|passing)\s+(.+?)(?:[,.;]|\band\b|$)/);
  if (v) { const h = findHits(v[1], snap).find(x => x.type === 'place'); if (h) o.via = h.n; }
  return o;
}
function raidParse(t, snap) {
  if (!RAID_VERB_RX.test(t)) return null;
  const explicit = /\braid(s|ing)?\b/.test(t);
  if (/\b\d{2,4}\s*(nm|nautical miles?|miles?|mi)\b/.test(t)) return null; // a position, not a base
  const hits = findHits(t, snap);
  if (!explicit && SHIP_TARGET_RX.test(t) || hits.some(h => h.type === 'contact')) return null; // "raid X, target the ships" is a raid on X, and the ships there are what he wants hit
  const places = hits.filter(h => h.type === 'place').map(h => (snap.places || []).find(p => p && p.name === h.n)).filter(Boolean);
  const enemy = places.find(p => !FRIENDLY_OWNERS.has(p.owner));
  if (enemy) return { posture: 'raid', objective: { place: enemy.name } };
  if (explicit && places.length) return { raidFriendly: places[0].name };
  if (explicit) return { needPlace: true, posture: 'raid' };
  return null;
}

function staffOkReply(summary) { return `Aye, Admiral. ${sentence(cap(noDot(summary || 'done')))}`; }
function staffErrReply(err) { return `Admiral, I can't do that. ${sentence(cap(noDot(err || 'it was refused')))}`; }
function poolsLine(snap) {
  const pools = ((snap && snap.pools) || []).filter(p => p && (p.ships || []).length);
  if (!pools.length) return 'No ships are waiting in port, Admiral.';
  const ship = s => typeof s === 'string' ? s : `${s.name}${s.type ? ` (${s.type})` : ''}`;
  return `Waiting in port, Admiral: ${pools.map(p => `${listJoin(p.ships.map(ship))} at ${p.base}`).join('; ')}.`;
}
function staffStatus(t, snap) {
  if (/\bpriorit/.test(t)) {
    const ps = (snap.priorities || []).filter(p => p && p.area);
    if (!ps.length) return 'We have no standing priorities set, Admiral. Give me up to four areas, and whether to defend or raid each.';
    return `${prioritiesBuilt(ps)}, Admiral.`;
  }
  if (/\b(waiting|in port|pools?|available|spare|unassigned|idle|reinforcements?)\b/.test(t) && /\b(ships?|carriers?|cruisers?|destroyers?|waiting|pools?|anything|what)\b/.test(t) && Array.isArray(snap.pools)) return poolsLine(snap);
  if (/\bareas?\b/.test(t) && areaList(snap).length) return `The areas are ${listJoin(areaList(snap))}, Admiral.`;
  return null;
}

// "send Hornet and Atlanta to TF 16", "form a new task force with Hornet", "assign everything waiting at Pearl to TF 17"
function parseAssign(t, snap) {
  const pool = poolShips(snap);
  if (!pool.length) return null;
  const isNew = /\b(form|create|make|organi[sz]e|stand up|set up|build)\b[^.]*\b(task force|tf|group)\b/.test(t) || /\bnew (task force|tf|group)\b/.test(t);
  const verb = /\b(send|assign|attach|add|put|transfer|move|give|detach|join|reinforce)\b/.test(t);
  if (!isNew && !verb) return null;
  const toIdx = t.lastIndexOf(' to ');
  const shipPart = !isNew && toIdx > 0 ? t.slice(0, toIdx) : t;
  const found = [];
  for (const s of pool) {
    for (const k of new Set([s.name.toLowerCase(), unUSS(s.name).toLowerCase()])) {
      if (k.length < 3) continue;
      const m = new RegExp(`(?<![a-z0-9])${escRx(k)}(?![a-z0-9])`).exec(shipPart);
      if (m) { found.push({ i: m.index, name: s.name }); break; }
    }
  }
  let ships = [...new Set(found.sort((a, b) => a.i - b.i).map(f => f.name))];
  if (!ships.length && /\b(all|everything|every ship|the lot|whatever is waiting)\b/.test(shipPart)) {
    const bh = findHits(shipPart, { places: snap.places }).filter(h => h.type === 'place').map(h => h.n);
    ships = [...new Set(pool.filter(s => !bh.length || bh.some(b => norm(b) === norm(s.base) || norm(s.base).includes(norm(b)) || norm(b).includes(norm(s.base)))).map(s => s.name))];
  }
  if (!ships.length) return isNew ? { needShips: true } : null;
  if (isNew) return { ships, to: 'new' };
  const tail = toIdx > 0 ? t.slice(toIdx + 4) : '';
  let to = tail ? normTarget(tail.replace(/^(the|join)\s+/, '').replace(/[.!]+$/, ''), snap) : undefined;
  if (!to) { const num = tfNum(t); if (num) to = normTarget(`tf${num}`, snap); }
  if (!to && tail) { const uh = findHits(tail, snap).find(h => h.type === 'unit'); if (uh) to = normTarget(uh.n, snap); }
  return to ? { ships, to } : { needTarget: true, ships };
}

// task force reorganisation, by tool or by the fallback parser
function unitRef(x, snap) { const n = tfNum(x) || (/^\s*\d+\s*$/.test(String(x || '')) ? String(x).trim() : null); return n ? `tf${n}` : normTarget(String(x || ''), snap) || String(x || ''); }
function normReorg(i, snap) {
  const ships = (Array.isArray(i.ships) ? i.ships : typeof i.ships === 'string' ? i.ships.split(/\s*,\s*|\s+and\s+/) : []).map(String).map(x => x.trim()).filter(Boolean);
  return { action: String(i.action || '').toLowerCase(), from: unitRef(i.from, snap), to: i.to ? unitRef(i.to, snap) : undefined, ships, admiral: i.admiral || undefined, replacement: i.replacement || undefined, number: i.number || undefined };
}
function reorgBuilt(a) {
  const T = x => String(x || '').replace(/^tf/, 'TF ');
  if (a.action === 'appoint') return `${a.admiral} takes command of ${T(a.from)}`;
  if (a.action === 'relieve') return `${a.admiral || 'the commander of ' + T(a.from)} is relieved${a.replacement ? ` by ${a.replacement}` : ''}`;
  if (a.action === 'split') return `${T(a.from)} divides into two groups`;
  return a.action === 'merge' ? `${T(a.from)} merges into ${T(a.to)}` : a.action === 'transfer' ? `${listJoin(a.ships)} move from ${T(a.from)} to ${T(a.to)}` : `a new task force forms from ${listJoin(a.ships)} out of ${T(a.from)}`;
}
const SPLIT_SHIPS = s => s.replace(/[.!?]+$/, '').split(/\s*,\s*(?:and\s+)?|\s+and\s+/).map(x => x.trim()).filter(Boolean);
function parseReorg(t) {
  const TF = '(?:tf|task force)\\s*-?\\s*(\\d+)';
  let m = t.match(new RegExp(`\\b(?:merge|combine|fold|amalgamate)\\s+${TF}\\s+(?:into|with|and)\\s+${TF}`));
  if (m) return { action: 'merge', from: 'tf' + m[1], to: 'tf' + m[2] };
  m = t.match(new RegExp(`\\b(?:split|divide)\\s+(?:up\\s+)?${TF}`)); if (m) return { action: 'split', from: 'tf' + m[1], ships: [] };
  m = t.match(new RegExp(`\\b(?:send|transfer|move|detach|shift|give|switch)\\s+(.+?)\\s+from\\s+${TF}\\s+to\\s+${TF}`));
  if (m) return { action: 'transfer', ships: SPLIT_SHIPS(m[1]), from: 'tf' + m[2], to: 'tf' + m[3] };
  m = t.match(new RegExp(`\\b(?:form|create|make|stand up|set up|split off|detach)\\b(?:\\s+a)?(?:\\s+new)?(?:\\s+(?:task force|tf)(?:\\s*-?\\s*(\\d+))?)?\\s+(?:from|with|of|using)\\s+(.+?)\\s+(?:out of|from)\\s+${TF}`));
  if (m) { const adm = t.match(/\bunder\s+(?:admiral\s+)?([a-z]+)\b/); return { action: 'form', number: m[1], ships: SPLIT_SHIPS(m[2].replace(/\s+under\s+.*$/, '')), from: 'tf' + m[3], admiral: adm ? adm[1] : undefined }; }
  // command: "put Halsey in command of TF 11", "give TF 16 to Spruance", "relieve Brown", "replace Brown with Fitch"
  const ADM = '(?:(?:vice |rear )?admiral\\s+|adm\\.?\\s+)?([a-z]+)';
  m = t.match(new RegExp(`\\b(?:put|place|appoint|install|make)\\s+${ADM}\\s+(?:in (?:command|charge) of|as commander of|commander of|to command|over|on)\\s+(?:the\\s+)?${TF}`))
    || t.match(new RegExp(`\\b${ADM}\\s+(?:takes?|to take|should take|will take|gets?|take)\\s+(?:over\\s+|command of\\s+)?${TF}`));
  if (m) return { action: 'appoint', admiral: m[1], from: 'tf' + m[2] };
  m = t.match(new RegExp(`\\b(?:give|hand|turn)\\s+${TF}\\s+(?:over\\s+)?to\\s+${ADM}`));
  if (m) return { action: 'appoint', admiral: m[2], from: 'tf' + m[1] };
  m = t.match(new RegExp(`\\breplace\\s+${ADM}\\s+(?:with|by)\\s+${ADM}`));
  if (m) return { action: 'relieve', admiral: m[1], replacement: m[2] };
  m = t.match(new RegExp(`\\brelieve\\s+(?:the commander of\\s+)?${TF}(?:'?s commander)?(?:\\s+(?:with|and put|and give (?:it|her) to|by)\\s+${ADM})?`));
  if (m) return { action: 'relieve', from: 'tf' + m[1], replacement: m[2] };
  m = t.match(new RegExp(`\\brelieve\\s+${ADM}(?:\\s+(?:of|from)\\s+(?:command(?: of)?\\s+)?(?:${TF}))?(?:\\s+(?:with|and put|and give (?:it|her|the task force) to|by)\\s+${ADM})?`));
  if (m && !/^(the|him|her|them|tf|task)$/.test(m[1])) return { action: 'relieve', admiral: m[1], from: m[2] ? 'tf' + m[2] : undefined, replacement: m[3] };
  return null;
}

// "priorities: defend Hawaii and Midway, then raid the Central Pacific"
const DEFEND_RX = /\b(defend|defense of|defence of|protect|hold|guard|secure|safeguard|cover)\b/g;
const RAIDAIM_RX = /\b(raid|raids|raiding|hit|harass|strike|attack|go after)\b/g;
function parsePriorities(t, snap) {
  const areas = areaList(snap);
  if (!areas.length) return null;
  const keyword = /\b(priorit\w*|focus|concentrate|emphasis|standing orders)\b/.test(t);
  const verbs = [];
  for (const [rx, aim] of [[DEFEND_RX, 'defend'], [RAIDAIM_RX, 'raid']]) { rx.lastIndex = 0; let m; while ((m = rx.exec(t))) verbs.push({ i: m.index, end: m.index + m[0].length, aim }); }
  verbs.sort((a, b) => a.i - b.i);
  const found = findAreas(t, areas);
  if (!verbs.length || !found.length) return keyword ? { sayAgain: true } : null;
  if (!keyword && found.some(f => !f.viaName)) return null; // "raid Truk" to the staff is not a priority list
  const out = [];
  for (const f of found) {
    const v = verbs.filter(x => x.end <= f.i).pop();
    if (!v) continue;
    if (!out.some(x => x.area === f.area)) out.push({ area: f.area, aim: v.aim });
  }
  if (!out.length) return keyword ? { sayAgain: true } : null;
  if (!keyword) return { confirm: true };
  return { priorities: out.slice(0, MAX_PRIORITIES), dropped: out.slice(MAX_PRIORITIES).map(x => x.area) };
}

// "send the Seabees to Espiritu Santo", "move the 7th Seabees from Efate to Suva", "have the Seabees build an airfield at Canton"
export function parseSeabees(t) {
  const aa = /\b(send|put|give|move|place|get|ship|need|want|build|add)\b.*\b(anti-?aircraft|heavy|aa|flak|90[- ]?mm)( aa)? (guns?|batter(y|ies))\b|\b(send|put|give|move|place|get|ship|need|want|build|add|dig in)\b.*\b(flak|anti-?aircraft)\b/i.test(t); if (!aa && !/\b(sea ?bees?|construction battalions?|bobcats?)\b/i.test(t)) return null;
  const s = t.toLowerCase().replace(/[.!?]+$/, '').replace(/[’']s\b/g, ''), what = aa ? 'guns' : /\b(airfield|air ?strip|strip|runway|field)\b/.test(s) ? 'airfield' : /\b(fuel|oil|tanks?|tank farm)\b/.test(s) ? 'fuel' : /\b(ports?|harbou?r|wharf|wharves|docks?|piers?|anchorage)\b(?! moresby)/.test(s.replace(/\b(pearl|dutch) harbou?r\b/g, '')) ? 'port' : null;
  const end = '(?=\\s+(?:from|to|and|first|now|at once|please|for|with|as)\\b|[,;]|$)', at = k => (s.match(new RegExp(`\\b${k}\\s+(?:the\\s+)?((?!build|work|expand|improve|start|base\\b)[a-z][a-z .-]*?)${end}`)) || [])[1];
  const from = at('from');
  const there = at('to'), here = there && (s.match(/\bat\s+(?:the\s+)?([a-z][a-z .-]*?)\s+to\s+(?!build|work|expand|improve|start\b)/) || [])[1]; // "the Seabees at Suva to Midway"
  const to = here ? there : at('at') || there || at('on') || (s.match(new RegExp(`\\b(?:build up|expand|improve|develop)\\s+(?:the\\s+)?([a-z][a-z .-]*?)${end}`)) || [])[1];
  return { to: to && to.trim(), what, from: from || here };
}
const seabeesLine = s => { const x = s?.seabees || {}, L = x.building || []; return `${L.length ? L.map(q => q.replace(/ \(.*/, '')).join('; ') : 'The Seabees are building nothing just now'}. ${x.freeForNewWork ? `Crews free for new work: ${x.freeForNewWork} of ${x.crews}.` : 'All the crews are at work for you.'}`; };

async function staffAction(cmdrId, t, snap, ctx) {
  const sb = typeof ctx.sendSeabees === 'function' && parseSeabees(t);
  if (sb) { if (!sb.to) return `Where do you want them to build, Admiral? ${seabeesLine(snap)}`; try { const r = (await ctx.sendSeabees(sb)) || {}; return r.ok ? staffOkReply(r.summary) : staffErrReply(r.error); } catch (e) { return staffErrReply(errText(e)); } }
  if (typeof ctx.reorganize === 'function') {
    const a = parseReorg(t);
    if (a) {
      try { const r = (await ctx.reorganize(cmdrId, normReorg(a, snap))) || {}; return r.ok ? staffOkReply(r.summary || reorgBuilt(a)) : staffErrReply(r.error); }
      catch (e) { return staffErrReply(errText(e)); }
    }
  }
  if (typeof ctx.assignShips === 'function') {
    const a = parseAssign(t, snap);
    if (a) {
      const waiting = listJoin([...new Set(poolShips(snap).map(s => s.name))]);
      if (a.needShips) return `Which ships, Admiral? Waiting in port: ${waiting}.`;
      if (a.needTarget) return `Which task force should ${listJoin(a.ships)} join, Admiral? Or shall I form a new one?`;
      let args; try { args = normAssign(a, snap); } catch (e) { return staffErrReply(errText(e)); }
      try { const r = (await ctx.assignShips(cmdrId, args)) || {}; return r.ok ? staffOkReply(r.summary || assignBuilt(args, snap)) : staffErrReply(r.error); }
      catch (e) { return staffErrReply(errText(e)); }
    }
  }
  const ml = typeof ctx.landMarines === 'function' && /\bmarines?\b/i.test(t) && t.match(/\b(?:at|on|to|take|retake|against|for)\s+(?:the\s+marines\s+(?:at|on|to)\s+)?([a-z][a-z' .-]{2,})/i);
  if (ml) { try { const r = (await ctx.landMarines(ml[1].replace(/[.!?]+$/, '').trim())) || {}; return r.ok ? staffOkReply(r.summary) : staffErrReply(r.error); } catch (e) { return staffErrReply(errText(e)); } }
  if (typeof ctx.setPriorities === 'function') {
    const p = parsePriorities(t, snap);
    if (p) {
      if (p.confirm) return 'Shall I make that a standing priority, Admiral? Give me the whole list in order, most important first, starting with the word priorities.';
      if (p.sayAgain) return `Say again, Admiral. Give me up to ${MAX_PRIORITIES} areas in order, and whether to defend or raid each. The areas are ${listJoin(areaList(snap))}.`;
      let args; try { args = normPriorities(p, snap); } catch (e) { return staffErrReply(errText(e)); }
      const extra = p.dropped && p.dropped.length ? ` We can keep only ${MAX_PRIORITIES}, so ${listJoin(p.dropped)} is off the list.` : '';
      try { const r = (await ctx.setPriorities(cmdrId, args)) || {}; return r.ok ? staffOkReply(r.summary || prioritiesBuilt(args.priorities)) + extra : staffErrReply(r.error); }
      catch (e) { return staffErrReply(errText(e)); }
    }
  }
  return null;
}

const SMALLTALK = {
  fleet: { hi: 'Admiral.', thanks: 'Thank you, Admiral.', luck: 'Thank you, Admiral. We will do our best.' },
  staff: { hi: 'Staff here, Admiral.', thanks: 'Thank you, Admiral. I will pass that along.', luck: 'Thank you, Admiral.' },
  intel: { hi: 'HYPO here, Admiral.', thanks: 'Thank you, Admiral. The basement appreciates it.', luck: 'Thank you, Admiral. We hope we have read it right.' },
};
const SAY_AGAIN = {
  fleet: 'Say again, Admiral. I need a place and what you want done there.',
  staff: 'Say again, Admiral? I can give you the bases, the patrol reports, and the latest news.',
  intel: 'Say again, Admiral. We can give you what we know of the enemy, nothing more.',
};
const NO_INFO = 'I have no word on that, Admiral.';

/** what was done, in the order it was done, when the model could not say it itself */
function doneReply(cmdrId, state, snap) {
  const own = state.orders.find(o => o.own), L = [];
  if (own) L.push(orderReply(cmdrId, own, snap, own.order)); if (state.answered) L.push(`Aye, Admiral. ${sentence(state.answered)}`);
  for (const o of state.orders) if (!o.own) L.push(`${o.name} has your order.`);
  for (const d of state.done) L.push(sentence(cap(noDot(d)))); return L.join(' ');
}
/** a message with several things in it: two forces, a condition, a sequence, a date, several clauses, or simply long. A mere question is not */
const HARD_RX = /\b(if|unless|otherwise|then|until|till|after(wards)?|before|while|meanwhile|once|when|instead|but|except|also|and|both|together|same (day|time|morning)|the \d{1,2}(st|nd|rd|th)|(jan|feb|mar|apr|may|june?|july?|aug|sept?|oct|nov|dec)[a-z]* \d{1,2})\b|[,.;:]\s+\w/;
const DO_RX = /\b(go|goto|send|take|put|move|raid|hit|strike|attack|bomb|patrol|cover|defend|join|merge|combine|split|return|come|stay|hold|wait|meet|build|make|give|relieve|pull|get|escort|guard|sail|head)\b/;
function isHard(text, snap) {
  const t = String(text || '').toLowerCase().trim(), n = t.split(/\s+/).filter(Boolean).length; if (t.endsWith('?') && !DO_RX.test(t)) return false;
  return n >= 14 || n >= 8 && HARD_RX.test(t) || n >= 6 && new Set(findHits(t, snap).filter(h => h.type === 'unit').map(h => h.n)).size >= 2;
}
function orderReply(cmdrId, r, snap, order) {
  const P = cmdrInfo(cmdrId, snap);
  let s = `Understood, Admiral. We'll ${noDot(String(r.summary || 'carry out your orders').replace(/;\s*ETA\s*/i, '. ETA '))}.`.replace(/\.\./g, '.');
  const u = snap && snap.unit;
  if (P.cautious && u && u.fuelPct < 70 && order && order.posture !== 'return' && order.posture !== 'port') s += ` We have used a good part of our fuel, so I would rather not run far.`;
  return s;
}
function refusalReply(err) {
  if (/friendly hands|not (an )?enemy|is ours/i.test(err || '')) { const m = String(err).match(/^(.+?) is in friendly hands/i); return `Admiral, ${m ? m[1] : 'that base'} is in our hands. Which enemy base do you want raided?`; }
  if (/raid needs/i.test(err || '')) return 'Which enemy base do you want raided, Admiral?';
  if (/unknown place|don't know where/i.test(err || '')) return 'Admiral, I don\'t know that place. Can you name a base or give me a position?';
  return 'Admiral, I cannot carry that out as given. Can you give me a clearer objective?';
}

async function fallback(cmdrId, text, ctx, fallbackParse) {
  let snap = {};
  try { snap = (await ctx.snapshot(cmdrId)) || {}; } catch (e) { snap = {}; }
  const P = cmdrInfo(cmdrId, snap);
  text = spell(String(text || ''), snap);
  let t = text.toLowerCase().replace(/[’‘]/g, "'").trim(), next = null;
  if (P.hasShips && RAID_VERB_RX.test(t)) { const m = t.match(THEN_RX), h = m && t.slice(0, m.index).trim() && findHits(m[1], snap).find(x => x.type === 'place'), p = h && (snap.places || []).find(x => x && x.name === h.n); if (m && RAID_VERB_RX.test(t.slice(0, m.index)) && (!h || p && FRIENDLY_OWNERS.has(p.owner))) { next = p ? p.name : null; t = (t.slice(0, m.index) + t.slice(m.index + m[0].length)).trim(); text = t; } }
  const u = P.hasShips ? snap.unit : null;
  const isQ = QUESTION_RX.test(t) || t.split(/\s+/).length <= 2;

  // 1. answer a pending question
  const pq = u && u.pendingQuestion;
  if (pq && Array.isArray(pq.choices) && pq.choices.length && !t.includes('?')) {
    const label = pendingAnswer(t, pq.choices);
    if (label) {
      try { const r = (await ctx.answerPending(cmdrId, label)) || {}; if (r.ok) return /your call/i.test(label) ? 'Very well, Admiral. I will use my judgment.' : `Aye, Admiral. ${sentence(label)}`; } catch (e) { /* fall through */ }
    }
  }
  // 2. small talk
  const ST = SMALLTALK[P.kind] || SMALLTALK.fleet;
  if (/^(hi|hello|hey|morning|good (morning|evening|afternoon))\b/.test(t)) return ST.hi;
  if (/\b(good luck|godspeed|good hunting)\b/.test(t)) {
    const flag = P.kind === 'fleet' && u && (u.carriers || []).find(c => c && c.name && c.status !== 'sunk');
    return flag ? `Thank you, Admiral. ${flag.name} is ready.` : ST.luck;
  }
  if (/^(thanks|thank you|well done|good work|nice work|great job|bravo)\b/.test(t)) return ST.thanks;
  // 3a. staff actions and raids: an instruction, even a polite "can you..." one, but not a real question
  const realQ = /\?/.test(t) && !/^(can|could|would|will) you\b/.test(t) || /^(what|what's|whats|how|where|where's|wheres|when|who|why|which|are|is|do|does|did|any|have(?! the sea ?bees)|has)\b/.test(t);
  if (P.kind === 'staff' && realQ && snap.seabees && /\bsea ?bees?\b/.test(t)) return seabeesLine(snap);
  if (P.kind === 'staff' && !realQ) { try { const a = await staffAction(cmdrId, t, snap, ctx); if (a) return a; } catch (e) { /* fall through */ } }
  if (P.kind === 'fleet' && P.hasShips && !realQ && typeof ctx.reorganize === 'function' && /\b(split|divide)\b.*\b(force|forces|group|groups|two|half|fleet|up)\b/.test(t)) {
    try { const r = (await ctx.reorganize(cmdrId, { action: 'split', from: u.id, ships: [] })) || {}; if (!r.ok) return staffErrReply(r.error);
      if (/\b(attack|strike|hit|go after)\b.*\bcarriers?\b/.test(t) && typeof ctx.issueOrder === 'function') await ctx.issueOrder(cmdrId, { posture: 'strike', target: 'carriers' });
      return `Aye, Admiral. ${sentence(r.summary)}`; } catch (e) { /* fall through */ }
  }
  let raid = null;
  if (P.hasShips && typeof ctx.issueOrder === 'function' && !realQ) raid = shipsParse(t, snap) || surfaceParse(t, snap) || raidParse(t, snap);
  if (raid && raid.needPlace) return 'Which enemy base do you want raided, Admiral?';
  if (raid && raid.raidFriendly) return `${raid.raidFriendly} is in our hands, Admiral. Which enemy base do you want raided?`;
  // 3. status questions
  if (isQ && !raid) { try { const a = await statusAnswer(cmdrId, t, snap, ctx); if (a) return a; } catch (e) { /* fall through */ } }
  // two-leg courses ("head due east, then north to Pearl"): one destination at a time; the commander picks the track
  if (P.hasShips && !isQ && /\bthen\b/.test(t) && /\b(north|south|east|west|northeast|northwest|southeast|southwest)\b[^.]*\bthen\b/.test(t)) return 'One destination at a time, Admiral. Tell me where you want us to end up, and anything to keep clear of or come in from, and I will choose the track.';
  // 4. orders
  if (P.hasShips && typeof ctx.issueOrder === 'function') {
    let order = raid;
    if (!order && typeof fallbackParse === 'function') {
      let d = null;
      try { d = fallbackParse(text, u.id || P.unitId); } catch (e) { d = null; }
      if (d && d.needPlace) return d.noCarriers ? 'We have no fresh report of their carriers, Admiral. Tell me where to search for them and we will patrol there.' : 'Where do you want us to patrol, Admiral?';
      if (d && d.posture && POSTURES.includes(d.posture)) {
        order = { posture: d.posture };
        if (d.posture !== 'screen' && d.posture !== 'support' && d.obj && hasPos(d.obj)) order.objective = { lat: d.obj.lat, lon: d.obj.lon, ...(d.objName ? { name: d.objName, place: d.objName } : {}) };
        else if (d.posture !== 'screen' && d.posture !== 'support' && d.objName) order.objective = { place: d.objName };
        if (d.r && d.rSaid) order.radiusMiles = Math.max(50, Math.min(400, d.r)); // a limit only when the Admiral named one
        if (d.posture === 'screen' || d.posture === 'support') order.screenOf = normScreen(d.screenOf, snap) || d.screenOf || normScreen('', snap);
        if (d.posture === 'screen' && d.merge) order.merge = true;
        if (d.speed != null) order.speed = d.speed;
        if (d.target === 'carriers') { order.target = 'carriers'; delete order.objective; }
        if (order.objective && order.objective.place && hasPos(order.objective)) delete order.objective.place; // lat/lon is authoritative
        if (d.posture === 'raid') order = d.objName ? { posture: 'raid', objective: { place: d.objName } } : { needPlace: true, posture: 'raid' };
      }
    }
    if (!order) order = localParse(t, snap); let odd = '';
    if (order && order.needPlace) return order.posture === 'raid' ? 'Which enemy base do you want raided, Admiral?' : 'Which base, Admiral?';
    if (order && ['raid', 'strike', 'patrol', 'return'].includes(order.posture)) Object.assign(order, approachParse(t, snap));
    if (order && order.speed == null && order.posture) { const k = t.match(/\b(\d{1,2})\s*(?:knots|kts?|kn)\b/); const sp = k ? +k[1] : /\b(max(imum)? speed|best speed|top speed|flank|full speed|all speed|full steam)\b/.test(t) ? 'fast' : /\b(economical|economy|slow(ly)?|save fuel)\b/.test(t) ? 'economy' : null; if (sp != null) order.speed = sp; }
    if (order && order.posture === 'raid') { try { const sp = order.speed, am = /\b(trap|ambush|draw (them|their carriers|the enemy)|lure|lie in wait|wait for (their|the enemy) carriers)\b/.test(t); order = normOrder(order, snap); if (sp != null && order.speed == null) order.speed = sp; if (am) order.ambush = true; odd = raidWords(t, order); if (next) order.then = next; } catch (e) { return refusalReply(errText(e)); } }
    if (order) {
      try {
        const r = (await ctx.issueOrder(cmdrId, order)) || {};
        return r.ok ? orderReply(cmdrId, r, snap, order) + (odd ? ' ' + odd : '') : refusalReply(r.error);
      } catch (e) { return refusalReply(errText(e)); }
    }
  }
  if (!P.hasShips && /\b(go|move|head|take|strike|attack|raid|hit|bomb|patrol|return|launch|send|screen|search)\b/.test(t) && !realQ) {
    if (P.kind === 'intel') return 'We don\'t command ships, Admiral, but we will pass along everything we break.';
    if (P.kind === 'staff') return 'That order should go to the task force commander directly, Admiral. I can tell you what the bases and patrol planes are reporting.';
    return 'I have no ships under me just now, Admiral.';
  }
  // 5. last try: a statement that still names something we can talk about
  if (!isQ) { try { const a = await statusAnswer(cmdrId, t, snap, ctx); if (a) return a; } catch (e) { /* ignore */ } }
  if (QUESTION_RX.test(t)) return NO_INFO;
  return SAY_AGAIN[P.kind] || 'Say again, Admiral?';
}

/* ---------------- public API ---------------- */
export function createBrain({ getSample, fallbackParse, onTyping, timeoutMs = AI_TIMEOUT_MS } = {}) {
  let disabled = false;           // set on not_granted or a null sample namespace: no AI for the session
  let cooldownUntil = 0;          // rate_limited: skip AI for a short while
  let samplePromise = null;

  async function loadSample() {
    if (disabled || typeof getSample !== 'function') return null;
    if (!samplePromise) samplePromise = Promise.resolve().then(getSample).catch(() => { samplePromise = null; return undefined; });
    const s = await samplePromise;
    if (s === null) { disabled = 'not offered here'; return null; }       // platform says unavailable
    return typeof s === 'function' ? s : null;
  }

  async function ask({ cmdrId, text, history, ctx, to }) { // to: the names he put in front, when there are several; { passed: true }: sent on by someone else
    const local = async why => { // why: the reason the model did not answer, for the playtest log
      let did = false; // the plain reader takes one order from a message: after a longer one he is told so
      try { const reply = await fallback(cmdrId, text, { ...ctx, issueOrder: ctx.issueOrder && ((...a) => { did = true; return ctx.issueOrder(...a); }) }, fallbackParse); return { reply: reply + (did && isHard(text, {}) ? ' If you wanted more than that, send it one order at a time.' : ''), usedAI: false, why }; }
      catch (e) { return { reply: 'Say again, Admiral?', usedAI: false, why }; }
    };
    if (!ctx || !String(text || '').trim()) return { reply: 'Say again, Admiral?', usedAI: false };
    if (disabled || Date.now() < cooldownUntil) return local(disabled || 'cooling down');
    const sample = await loadSample();
    if (!sample) return local('no sample');

    let snap = null;
    try { snap = await ctx.snapshot(cmdrId); } catch (e) { snap = null; }
    const state = { snap: snap || {}, said: text, orders: [], done: [], pass: [], keys: new Set(), calls: 0, queue: Promise.resolve(), orderError: null, answered: null, actionError: null };
    const messages = toMessages(history, text, buildPreamble(cmdrId, snap || {}, ctx, Array.isArray(to) ? to : null));
    const tools = buildTools(cmdrId, ctx, state).filter(t => !(to && to.passed && t.name === 'pass_on')), hard = isHard(text, snap || {}), acted = () => state.orders.length || state.answered || state.done.length;
    // he waits for this with the clock at 1x: a plain order goes to the everyday model with little thought (2 to 6 seconds in the playtest logs), a many-sided one to the most capable
    const call = async (modelTier, ms) => { const ac = new AbortController(), timer = setTimeout(() => ac.abort(), ms); try { return await sample(messages, { modelTier, effort: 'low', cache: false, signal: ac.signal, tools,
      onText: ({ text: whole }) => { if (onTyping) { try { onTyping(cmdrId, sanitize(whole)); } catch (e) { /* ignore UI errors */ } } } }); } finally { clearTimeout(timer); } };
    let out;
    try {
      try { out = await (hard ? call('complex', timeoutMs * 4 / 3) : call('default', timeoutMs)); }
      catch (err) { if (!hard || acted() || state.pass.length || !['upstream_error', 'empty_completion', 'invalid_request'].includes(err && err.code)) throw err; state.keys.clear(); state.calls = 0; out = await call('default', timeoutMs / 2); } // once, and never after something has been done
    } catch (err) {
      const code = err && err.code;
      if (code === 'not_granted' || code === 'bad_key') disabled = code;
      else if (code === 'rate_limited') cooldownUntil = Date.now() + RATE_LIMIT_COOLDOWN_MS;
      // Never repeat an action the model already took during the failed call: say what was done.
      if (acted()) return { reply: doneReply(cmdrId, state, snap || {}), usedAI: false, pass: state.pass, hard, why: `${code || 'error'} after acting` };
      return local(`${code || 'error'}: ${String(err && err.message || err).slice(0, 200)}`);
    }

    let reply = sanitize(out && out.text);
    if (!reply) {
      if (acted()) reply = doneReply(cmdrId, state, snap || {});
      else if (state.orderError) reply = refusalReply(state.orderError);
      else if (state.actionError) reply = staffErrReply(state.actionError);
      else return local('empty answer');
    }
    if (reply.length > 600) reply = reply.slice(0, 600).replace(/\s+\S*$/, '') + '.';
    return { reply, usedAI: true, tier: out.modelTierApplied, hard, pass: state.pass, order: [...state.orders.map(o => (o.name ? o.name + ': ' : '') + o.summary), ...state.done, ...(state.orderError ? ['refused: ' + state.orderError] : []), ...(state.actionError ? ['refused: ' + state.actionError] : [])].join(' | ') || null };
  }

  return { ask, reset() { disabled = false; cooldownUntil = 0; samplePromise = null; } }; // reset: he has given a key of his own, or taken it back
}

export const __internal = { isHard, normPlan, spell, parseReorg, normReorg, fallback, buildPreamble, buildTools, sanitize, normOrder, pendingAnswer, cmdrInfo, nameIndex, findHits, localParse, statusAnswer, raidParse, parseAssign, parsePriorities, normAssign, normPriorities, matchArea };
