---
name: rebuild-model
description: Rebuild or check a ship, aircraft, gun or building model in Point Luck against real sources, the way the nine Japanese carriers were redone. Use when asked to rebuild, upgrade, fix, check or QA a model, "do the same for <ship>", or when a model "looks plain", "looks wrong" or "is the gun the right length".
---

# Rebuilding a model

What worked on Akagi, Kaga, Soryu, Hiryu, Shokaku, Zuikaku, Junyo, Shoho and Ryujo, after many passes that did not. The reasons and the rules are in `docs/MODEL-QA.md`: read it first, it is short. This file is the order of work; the three briefs beside it are what each helper gets.

The point of it all: **find sources, measure everything before building anything, build, let somebody else measure it anew, put right what he finds, look at it in the game.** Every step skipped so far came back as a fault the owner found himself.

## The steps

1. **Say what it takes** in one line, and which ships wear the model (`CVKEY`, `US_CLS`, `JP_CLS` in `view/fleet.js`). Lay ours over whatever source `docs/SOURCES.md` names already: that shows in a minute how bad it is.
2. **Sources** (`briefs/sources.md`, one helper, 30 minutes). Ends with a folder of pictures, a list of what each is good for, and a verdict: plan, photographs only, or not enough. Not enough: tell the owner what is missing and ask; he may say "fill the gaps" (he did for three carriers), and then every filling is listed.
3. **Build** (`briefs/build.md`, one helper a ship, side by side, each in a copy of his own: `git worktree add --detach <folder> HEAD`, with a link to `node_modules`). He measures the whole ship first, writes the sheet, then builds.
4. **Check** (`briefs/check.md`, a fresh helper who did not build her). He takes his own readings before he sees the builder's. In nine ships out of nine he found something: hollow columns, a bow too blunt, a bridge 5 ft out, guns in the air.
5. **Put right**: the builder gets the list and answers each point: changed, or why not. If the biggest shapes were wrong, the checker looks once more.
6. **Put together** in the main copy, one ship at a time, and run on the joined code:
   - `node tools/qa/same.cjs <worktree at the last good commit>`: only the ships meant to change may differ. Shared code changed on purpose: look at every ship that wears it, from dead ahead and dead astern too.
   - `node tools/clip.cjs`, `node tools/shimmer.cjs <out> <ship>`; a carrier also `node tools/spot.mjs <ship>` and `node tools/takeoff.cjs`.
   - a heavier model: `node tools/mem.cjs . truk` (phone, under 420 MB). A ship there are many of at once (destroyers) must stay near the triangles she had.
7. **Look at her in the game itself**, two views, with `tools/look.cjs`. In the yard everything looks better than it is.
8. **Write it down**: `docs/SOURCES.md` (each source and what it gave, what is INFERRED, what is open), the sheet in `tools/sheets/ships/`, her row in `docs/MODELS.md`, new terms in `CLAUDE.md`, the list at the end of `docs/MODEL-QA.md`.
9. **Show the owner**: before and now from one place, ours beside the source, and in a few plain lines what was wrong, what is assumed, what is still in doubt, in feet. Nothing goes live until he says so.
10. **Learn**: a fault the checker or the owner found that these briefs would not have caught gets a line in the brief it belongs to, in the same commit. That is how this file stays worth having.

## Kept tools

| For | Tool |
|---|---|
| ours flat, side, port or top, at a scale | `node tools/shipyard.cjs out.png 'close&k=<class>&elev=4' 1800 560` (`&flat=port`, `&flat=top`) |
| ours over the source with a grid, and the named points | `python3 -I tools/qa/lay.py tools/sheets/ships/<class>.json <pictures> <renders> <out>` |
| a piece of the source with a foot grid, to read numbers off | `python3 -I tools/qa/grid.py <sheet> side 60 120 0 50 3 out.png --pictures <folder>` |
| ours from any place, to set beside a photograph | `node tools/qa/view.cjs <out> '[["<class>","name",[x,y,z],[x,y,z],30,1400,800]]'` (`~akagi`: a carrier's far model; `ROOT=` another copy) |
| who else changed, and triangles | `node tools/qa/same.cjs <older copy> [ships]` |
| a curved book page made flat | `tools/qa/flatten_plate.py` |
| aircraft | `tools/sheet.py` with `tools/sheets/<TYPE>.json` |

## How much is enough

Limit 3 ft for a ship, half a foot for an aircraft. Silhouette first, then what people know her by, then the rest; what nobody can see from a few hundred metres is left out. Not perfect, just never dumb. A point that will not settle in ten minutes is chosen, written down and left.
