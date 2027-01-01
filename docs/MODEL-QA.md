# Making and checking models: the instructions

Nothing here is built as a system yet (the owner, 31 December 2026: "at some point in the future we need to nail down model creation and QA, so just remember or save all of this"). When that day comes, start here. Until then, read it before making or changing any ship, plane, gun or building. The second half is a brief that can be handed to a checking agent as it stands.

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

## Brief for a checking agent

> You check models you did not build. You change nothing.
> For each class: find the source named in `carrier/plans.js`, `carrier/topside.js`, `carrier/planes.js` or `docs/SOURCES.md`. If it cannot be found, report "unverified" and stop there.
> Render ours flat: ships `node tools/shipyard.cjs out.png "close&k=<class>&elev=<px a foot>"`, with `&flat=top` or `&flat=port` for the other views; aircraft `python3 -I tools/sheet.py tools/sheets/<TYPE>.json out.png`.
> Lay ours over the source at one scale, lined up on two far points that are not the parts in question (the two ends of the hull). `tools/qa/overlay.py` does it for a ship's side view.
> List at least 15 named points a class: where it is in the source, where in ours, the difference in feet. Do not stop at the part you were asked about.
> Then look at the whole picture for what no point would catch: wrong shapes, missing things, things that are not in the source.
> Report every difference over the limit, worst first, how sure you are of each reading, and what could not be judged (no top view, hidden, blurred). Give the overlay's path. Never write "matches" without the numbers.

## What the kept tool should do

Extend `tools/sheet.py` to ships: `tools/sheets/<class>.json` with the drawing, its scale points and about 15 named points for side and top. The script draws the overlay, prints every difference and fails above the limit. Order: battleships and carriers, then auxiliaries and merchantmen, American cruisers and destroyers, Japanese cruisers. It still cannot catch errors in the drawing itself, shapes on neither view, colours, or a wrong date. Aircraft have their sheets already (except the Avenger).

## Known or suspected, not put right

- **Pennsylvania and Arizona:** turret 4 about 10 ft too far aft (a strong reading, not settled).
- **Repair ship** (Vestal, also used for tenders at Pearl): counter stern missing, after deck about 7 ft low, forecastle about 5 ft low.
- **Junyo:** guns and island read off photographs as Akagi's were; very likely the same fault. Shokaku and Zuikaku had it (lifts up to 106 ft out, guns 14 to 39, island 14 to 22) and were rebuilt whole in January 2027, then passed by somebody else after seven corrections.
- **Yamato:** turret houses done (December 2026). Still wrong by more than 3 ft: forward deck about 5 ft too high at turret 1 (so turrets 1 and 2 stand 1 to 2 ft too high), funnel top about 5 ft too far aft, no bulb at the bow, stock houses on the 15.5 cm triples.
- **Japanese heavy cruisers:** turret houses done. Still wrong: bows seen from above 4 to 7 ft too pointed each side, after bodies 3 to 6 ft too broad, anchor gear 10 to 15 ft too far aft; Aoba's after deck 3 ft high; Chokai's foremast legs too narrow; Tone's 5-inch mounts 4 ft too far forward, and she wears Mogami's houses.
- **Not looked at in the blind check:** every other class, all views from above, light guns.
- **Aircraft:** the Kate's canopy about 10 cm high, fins of Zero and Kate a little tall, no sheet for the Avenger.
- **Akagi, Kaga, Soryu, Hiryu:** the PLACES of guns, islands, funnels, lifts and markings were set right after *Shattered Sword*, to about 5 ft (`tools/qa/flatten_plate.py` is how the plates were flattened). The islands themselves were never measured then: all four wore one stock shape, 6 to 11 ft too low, and this line said "good to about 5 ft" all the same: the fault of rule 6. What is known of each is in `docs/CARRIERS-JP.md`. Akagi has since been rebuilt whole and passed by somebody who did not build her (1 January 2027; `docs/SOURCES.md` says what is open). The same check found her hull 6 to 16 ft too high and her hangar 12 ft a side too wide, so the hulls of the other three were suspect too: the anchor's place, the flat front of the hangar, the black squares in its sides and the grey steel at the bow come from rules they share. Kaga, Soryu and Hiryu followed (January 2027): each built by one reader and measured anew by another, who found faults in all three (two islands 4 to 6 ft out, deck ends planked that were steel, posts with a side missing, a deck house that was an open platform): a builder's own "all checks pass" means only that nothing clips or flickers. What no source settles is at each ship in `docs/SOURCES.md`. A barrel is checked against the gun's published length and a photograph, never against a small plate alone (the 20 cm of Akagi and Kaga went from 24 ft to 15 and back to 18.5).
