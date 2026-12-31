// Point Luck: the sounds and how loud each is beside the others. All are real recordings, cut out by tools/bake/sounds.py (which names every
// one) from the USC Optical Sound Effects Library, public domain, into view/sounds.bin: 22,050 a second, a byte each (mu-law), about 4 MB.
// view/sound.js plays them. `node tools/sound.cjs` measures every one. INFERRED: the levels, set by measuring.
export const SR = 22050;
/** lv: how loud, close by; max: how many of a kind at once; gap: seconds between two; loop: goes on and on. The first are wanted first */
export const TONES = {
  flak: { lv: 0.8, max: 5, gap: 0.07 },
  gun: { lv: 0.75, max: 4, gap: 0.06 },
  rattle: { lv: 0.3, max: 3, gap: 0.12 },
  boom: { lv: 1.3, max: 4, gap: 0.09 },
  water: { lv: 0.9, max: 3, gap: 0.12 },
  hit: { lv: 1.7, max: 3, gap: 0.1, own: 1 }, // own: a ship struck. Voices of its own, it comes with the flash, carries across the whole battle, and the guns give way to it
  deep: { lv: 1.3, max: 2, gap: 0.3, own: 1 },
  big: { lv: 1.1, max: 2, gap: 0.12 },
  mg: { lv: 0.2, max: 2, gap: 0.2 },
  one: { lv: 0.17, loop: 1 },
  many: { lv: 0.068, loop: 1 },
  ship: { lv: 0.13, loop: 1 },
  fire: { lv: 0.3, loop: 1 },
  dozer: { lv: 0.18, loop: 1 }, // the Seabees' machines
  hammer: { lv: 0.3, max: 1, gap: 2.6 },
  sea: { lv: 0.075, loop: 1 },
  wind: { lv: 0.035, loop: 1 },
};
/** a piece as numbers between -1 and 1 */
export function piece(bytes, [at, n]) { const d = new Float32Array(n), q = new Int8Array(bytes, at, n); for (let i = 0; i < n; i++) d[i] = TABLE[q[i] + 128]; return d; }
const TABLE = Float32Array.from({ length: 256 }, (_, i) => { const v = (i - 128) / 127; return Math.sign(v) * (256 ** Math.abs(v) - 1) / 255; });
