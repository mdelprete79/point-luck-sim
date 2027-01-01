# Every ship and plane model: where it stands

As of 1 January 2027. Update a row in the same commit that changes its model. How a model is rebuilt: the skill `.claude/skills/rebuild-model/`; the faults in detail: `docs/MODEL-QA.md`; the sources: `docs/SOURCES.md`. Keys are those of `carrier/plans.js` and `carrier/fleet.js`.

"Rebuilt" means measured again from sources and passed by somebody who did not build it. "Looked at" means one picture of each on this date (`tools/qa/view.cjs`), by eye, not measured.

## Rebuilt

| Model | Status |
|---|---|
| Akagi, Kaga, Soryu, Hiryu, Shokaku, Zuikaku | Good |
| Junyo (also Hiyo), Shoho (also Zuiho) | Good; gaps filled by assumption, listed in `SOURCES.md` |
| Ryujo (also Hosho) | Good, but there is no plan of her in 1942: partly assumed |
| `ddKagero` | Good; worn by every Japanese destroyer (fine with the owner for now) |

## First: Japanese battleships

| Model | Status |
|---|---|
| `bbYamato` (also Musashi) | Main turrets good. MEASURED wrong: forward deck 5 ft high at turret 1, turrets 1 and 2 stand 1 to 2 ft high, funnel top 5 ft too far aft, no bulb, stock 15.5 cm houses. Looked at, not checked: tower is a stack of drums where hers was one smooth tapering tower, straight wedge bow without curve or crest, deck edge too flat, bare amidships |
| `bbNagato`, `bbKongo`, `bbFuso`, `bbIse` | Side guns and turrets good (December 2026); wedge bows, no crest; towers and hulls never checked |

## Second: Japanese cruisers

| Model | Status |
|---|---|
| `caTakao`, `caChokai`, `caMyoko`, `caMogami`, `caTone`, `caAoba` | Turrets good. MEASURED wrong: bows 4 to 7 ft too pointed a side from above, after bodies 3 to 6 ft too broad, anchor gear 10 to 15 ft too far aft; singly: `MODEL-QA.md`. No crest |
| `clNagara` | Wedge bow; worn by every light cruiser (fine with the owner for now) |

All Japanese battleships and cruisers seem to share one simple bow shape: solve it on Yamato in a way the others can use.

## Third: American and Allied warships

From the Navy's Booklets of General Plans, looked at and decent; most never checked a second time.

| Model | Status |
|---|---|
| `enterprise` (also Yorktown), `hornet`, `lexington`, `saratoga`, `wasp`, `ranger` | Good; light guns not checked; Wasp may have a hole at a deck corner |
| `bbPenn` (also Arizona) | Turret 4 perhaps 10 ft too far aft |
| `bbTennessee`, `bbColorado`, `bbNewMexico`, `bbNC`, `bbSD` | Look fine |
| `caNewOrleans`, `caNorthampton`, `caPensacola`, `clBrooklyn`, `clAtlanta`, `clOmaha` | Look fine, a bit plain |
| `ddUS1`, `ddUS`, `ddBagley`, `ddMahan`, `ddFarragut`, `ddPorter`, `ddFlush` | Look fine, a bit plain |
| `caCounty`, `clLeander` | Plain |

## Last: support ships

| Model | Status |
|---|---|
| `tender` (repair ship, also tenders at Pearl) | MEASURED wrong: counter stern missing, after deck 7 ft low, forecastle 5 ft low |
| `arAkashi`, `asHeian`, `avLangley`, `cveLong` | Recent, each from her own plan; good |
| `transport`, `transportUS`, the freighters and steamers, `oiler`, `oilerUS`, `subUS`, `subJP`, `avJP`, `avMaru`, `cveUS`, `cveJP`, `cmJP`, `hospital` | Fine at normal distance; never checked a second time |

## Planes

All but the Avenger have a sheet in `tools/sheets/`. Not looked at again on this date.

| Model | Status |
|---|---|
| F4F-3, F4F-4, SBD, TBD, A6M, D3A, B-17, B-26, PBY, G4M, G3M, H6K, SOC, OS2U, F1M2, E13A1 | Good, checked against drawings; fin of the A6M a little tall |
| B5N (Kate) | Good; canopy about 10 cm high, fin a little tall |
| TBF (Avenger) | Built from the Navy's drawings, never laid over them: no sheet |
| P-40, P-39, Buffalo | No model of their own: drawn as Wildcats (fine with the owner for now) |
| Vindicator, A5M (Claude) | No model of their own: drawn as SBD and A6M |
