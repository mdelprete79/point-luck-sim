# Credits

The program, the ship, plane and building models and the game data are Point Luck's own, under the [GNU AGPL, version 3](LICENSE). What follows was made by others and keeps its own terms. The history the game is built on is listed page by page in [docs/SOURCES.md](docs/SOURCES.md).

| What | Where in the game | From | Terms |
|---|---|---|---|
| Ground heights | `land/t_*_h.png`, `t_*_s.webp`, `s_h.png`, `s_s.webp` | Copernicus DEM GLO-30 | Produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA; all rights reserved |
| Satellite pictures: colour of the land, reefs, shores | `land/c_*`, `m_*`, `t_*_r.webp`, `s_c*`, `s_r.webp` | Copernicus Sentinel-2 | Contains modified Copernicus Sentinel data 2019-2026 |
| Sea floor and relief of the whole chart | `relief.webp`, `relief_m.webp` | [Global Multi-Resolution Topography](https://www.gmrt.org), Ryan et al. 2009, [doi:10.1029/2008GC002332](https://doi.org/10.1029/2008GC002332) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); shaded, coloured and packed by us |
| Coastlines | `land/*.bin`, `nav.png` | [GSHHG](https://www.soest.hawaii.edu/pwessel/gshhg/), Paul Wessel and Walter H. F. Smith | GNU LGPL; cut into squares and packed by `tools/bake/land_global.py` |
| Outlines of buildings and quays that still stand | parts of `view/ports.js` | © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/); those outlines stay under it |
| Trees, trodden and paved ground, steel and planks | `land/veg.webp`, `trees*.webp`, `wear.webp` | scans from [Poly Haven](https://polyhaven.com) | CC0 |
| Sounds | `view/sounds.bin` | USC Optical Sound Effects Library, [archive.org](https://archive.org); each one is named in `tools/bake/sounds.py` | CC0 |
| 3D drawing | loaded from jsdelivr | [three.js](https://threejs.org) | MIT |
| Talking to Claude with your own key | `vendor/anthropic.js` | [Anthropic's TypeScript library](https://github.com/anthropics/anthropic-sdk-typescript) and what it contains | Apache 2.0, and MIT, Apache 2.0 and the Unlicense for what it contains: `vendor/LICENSES.txt` |
| Lettering | loaded from Google Fonts | Fraunces, Inter, Oswald, Stardos Stencil | SIL Open Font License |

## Books and drawings we measured from

Nothing from these is copied into this repository or shown in the game: we read positions and sizes off them, and the models are our own.

- **Jonathan Parshall and Anthony Tully, *Shattered Sword: The Untold Story of the Battle of Midway*** (Potomac Books, 2005). The ships' plates in the appendix, drawn by Jon Parshall, gave us the places of much of what stands on Akagi, Kaga, Soryu and Hiryu. The plates are their authors' copyright. Any mistake in the models is ours, not theirs.
- **Mirosław Skwiot, *Shokaku, Zuikaku*** (AJ-Press, 1994): the plans of Shokaku and Zuikaku.
- Every other plan, manual and photograph is named, ship by ship, in [docs/SOURCES.md](docs/SOURCES.md).

Point Luck is not connected with or endorsed by the U.S. Navy, the European Union, ESA, Anthropic, the authors of the books, or anybody else named here.
