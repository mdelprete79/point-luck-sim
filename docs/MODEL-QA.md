# Making and checking models: the instructions

**The order of work and the briefs for helpers are the skill `.claude/skills/rebuild-model/`** (January 2027, after nine Japanese carriers were redone that way). This page is why, the rules, and what is known to be wrong. A new fault of a kind nobody looked for goes into the brief it belongs to, so that the next ship does not have it.

## Why models kept coming out wrong

An independent review, 31 December 2026. The sources were mostly fine. The checking was not:

1. **Each pass measured one thing.** The day spent on gun barrels measured barrels. The turret houses behind them were a shared generic shape, about 3 ft wrong on Kongo, and the check's own picture showed it.
2. **The builder judged his own work, by eye, once.** "Match to within a few feet" was decided after seeing the result, not before.
3. **The check was thrown away.** Every pass was a new script, deleted afterwards, so nothing guarded what had been put right and nobody could see what had never been looked at.
4. **Generic parts filled gaps silently.** When the review was made, 23 ship classes shared a stock gun house.
5. **Photographs taken at a slant were read as if square on.** Akagi's island stood about 40 ft wrong for it. The notes said "good to about 20 ft", and the owner was not told of the doubt.
6. **Lists of "what is left" came from the catalogues, not from looking.** Shapes written straight into the drawing code (the floating dock at Pearl) were missed for months.

A blind check of six classes (Pennsylvania, Myoko, Pensacola, Tone, Kagero, the repair ship), side view only, found 6 of 53 features wrong.

## The rules

1. **Source first.** Builder's plan; then an official recognition drawing; then a scaled plate in a good book; then a square-on photograph. No source: do not build it, say so.
2. **A slanted photograph** may be used only after its perspective is worked out from known lengths, and is then checked against a second source.
3. **Lay the WHOLE thing over its source**, side and top, at one scale, before measuring any single part. For a ship: hull ends, decks, every turret (house, ring, barrel, muzzle), bridge, funnels, masts, guns, boats, lifts. For an aircraft: all three views.
4. **The limit is set beforehand:** 3 ft for a ship, half a foot for an aircraft. More than that fails.
5. **The overlay is kept.** One sheet a class, able to be made again by a script. The source pictures themselves stay out of the repository where they are copyright; the sheet names them.
6. **A shared or generic part needs a measured row for each class that wears it,** or the class is not verified.
7. **Whoever built it does not pass it.**
8. **No sheet: "unverified".** Nothing else may be said about it. Measured, inferred and open are kept apart.
9. **The owner is shown the overlay,** and told of any doubt in plain words, in feet, when it arises.
10. **Date it.** Ships were refitted and repainted: say which month the source shows and which months we draw.
11. **Use common sense at the end:** does it look like the photograph? Does anything float, clip, gape or repeat? (`tools/clip.cjs`, `tools/shimmer.cjs`, `tools/spot.mjs`)

## The sheets

`tools/sheets/ships/<class>.json` for a ship (drawn and checked by `tools/qa/lay.py`, which fails above the limit), `tools/sheets/<TYPE>.json` for an aircraft (`tools/sheet.py`). One is made whenever a model is rebuilt; no campaign to make them all (the owner, 31 December 2026). Order if it ever comes: battleships and carriers, then auxiliaries and merchantmen, American cruisers and destroyers, Japanese cruisers. A sheet cannot catch errors in the drawing itself, shapes on neither view, colours, or a wrong date.

## Known or suspected, not put right

- **Pennsylvania and Arizona:** turret 4 about 10 ft too far aft (a strong reading, not settled).
- **Repair ship** (Vestal, also used for tenders at Pearl): counter stern missing, after deck about 7 ft low, forecastle about 5 ft low.
- **Shokaku, Zuikaku, Junyo, Shoho, Ryujo:** rebuilt whole in January 2027 (lifts had been up to 106 ft out, guns 14 to 39, islands 14 to 22), each checked by somebody else and corrected. What is assumed is at each in `docs/SOURCES.md`; Ryujo has no plan at all.
- **Yamato:** turret houses done (December 2026). Still wrong by more than 3 ft: forward deck about 5 ft too high at turret 1 (so turrets 1 and 2 stand 1 to 2 ft too high), funnel top about 5 ft too far aft, no bulb at the bow, stock houses on the 15.5 cm triples.
- **Japanese heavy cruisers:** turret houses done. Still wrong: bows seen from above 4 to 7 ft too pointed each side, after bodies 3 to 6 ft too broad, anchor gear 10 to 15 ft too far aft; Aoba's after deck 3 ft high; Chokai's foremast legs too narrow; Tone's 5-inch mounts 4 ft too far forward, and she wears Mogami's houses.
- **Not looked at in the blind check:** every other class, all views from above, light guns.
- **Aircraft:** the Kate's canopy about 10 cm high, fins of Zero and Kate a little tall, no sheet for the Avenger.
- **Akagi, Kaga, Soryu, Hiryu:** the PLACES of guns, islands, funnels, lifts and markings were set right after *Shattered Sword*, to about 5 ft (`tools/qa/flatten_plate.py` is how the plates were flattened). The islands themselves were never measured then: all four wore one stock shape, 6 to 11 ft too low, and this line said "good to about 5 ft" all the same: the fault of rule 6. What is known of each is in `docs/CARRIERS-JP.md`. Akagi has since been rebuilt whole and passed by somebody who did not build her (1 January 2027; `docs/SOURCES.md` says what is open). The same check found her hull 6 to 16 ft too high and her hangar 12 ft a side too wide, so the hulls of the other three were suspect too: the anchor's place, the flat front of the hangar, the black squares in its sides and the grey steel at the bow come from rules they share. Kaga, Soryu and Hiryu followed (January 2027): each built by one reader and measured anew by another, who found faults in all three (two islands 4 to 6 ft out, deck ends planked that were steel, posts with a side missing, a deck house that was an open platform): a builder's own "all checks pass" means only that nothing clips or flickers. What no source settles is at each ship in `docs/SOURCES.md`. A barrel is checked against the gun's published length and a photograph, never against a small plate alone (the 20 cm of Akagi and Kaga went from 24 ft to 15 and back to 18.5).
