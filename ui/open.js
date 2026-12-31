// Point Luck: whatever he has opened himself closes at a click anywhere else on the map: one rule, for every card, list and bar. It is asked from one place for the chart (the click in
// view/frame.js), one for the labels on it (the same file) and one for Escape (ui/chat.js). Whatever opens says so here once (opens); the cards on the chart need not: they are open while their label
// carries .open. News that came up by itself is not his (ui/signals.js): it fades, and a question stays until it is answered.
import { S } from './state.js';

const things = [];
/** name: what it is; up(): is it open; shut(): put it away */
export const opens = (name, up, shut) => { things.push({ name, up, shut }); };
/** close it all. keep: the label clicked, whose own card is its own affair; radio: false leaves the radio and the bar he writes in (a force clicked meanwhile is the one he writes to). but: the name of a thing whose own key was clicked: that is its affair too. What was closed: labels and names */
export function closeOpen({ keep = null, radio = true, but = null } = {}) {
  const out = []; for (const l of document.querySelectorAll('.lbl.open')) if (l !== keep) { l.classList.remove('open'); out.push(l); }
  for (const t of things) if ((radio || t.name !== 'radio') && t.name !== but && t.up()) { t.shut(); out.push(t.name); } return out;
}
S.closeOpen = closeOpen;
