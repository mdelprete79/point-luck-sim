# Point Luck

**The Pacific War, 1942**

![Three American carriers at sea, June 1942](title.webp)

An open source game / simulation of the Pacific War.<br>Command the U.S. fleet as Admiral Nimitz.

**To play:** [click here](https://mdelprete79.github.io/point-luck-sim/play/). Free in your browser. Nothing to install, no account. Films and pictures are on [the website](https://mdelprete79.github.io/point-luck-sim/).

**Come build it with us (me).** Change anything. Add anything. Give this to Claude Code, or any other AI coding tool:

```
I want to help build https://github.com/mdelprete79/point-luck-sim. Set it up, open the game, and help me pick something to improve.
```

## You give the orders. You don't fly the planes.
- **Say it in plain words**: "raid Wake, then return to Pearl", "patrol 70 miles SE of Midway". Your admiral answers and sails.
- **Your admirals and the Japanese both decide for themselves**, from what they know, not from what is true. Scouts miss things. No two campaigns run the same.
- **Ships, planes and bases are modeled from period sources**: Navy plans, recognition manuals, surveys and photographs, listed in [docs/SOURCES.md](docs/SOURCES.md). What we had to guess is marked as a guess.
- **Real ground**: 96 areas of islands and coast from satellite heights and pictures.
- **At true scale**: one chart runs from the whole ocean down to one plane on one deck, all on one clock.

Point Luck was the spot northeast of Midway where Nimitz sent his carriers to wait in June 1942.

## See it move
| [![Into Pearl Harbor](site/media/model-railroad.jpg)](https://mdelprete79.github.io/point-luck-sim/#model-railroad) | [![A strike takes off](site/media/launch.jpg)](https://mdelprete79.github.io/point-luck-sim/#launch) | [![Dive bombers over Akagi](site/media/attack.jpg)](https://mdelprete79.github.io/point-luck-sim/#attack) |
|---|---|---|
| From the whole ocean to one pier | Watch any strike leave | And see it arrive |

Each picture opens its film on the website.

## Talking to your admirals
The game reads plain orders by itself, one at a time.

With your own Claude API key the admirals hold a real conversation and take orders with several parts and conditions. In the game, tap the date, then "Commanders' chat". Anthropic bills you for it, and the key is sent only to Anthropic. Their battle decisions are the same either way: those never come from the chat.

## Help build it
Yes, please: small changes count, and you need not ask first. [CONTRIBUTING.md](CONTRIBUTING.md) has a wanted list and the few house rules. You do not have to write code: if you know a ship, a plane or a base and see something wrong, [say so here](https://github.com/mdelprete79/point-luck-sim/issues/new/choose).

## License
Copyright (C) 2026 Mike DelPrete and contributors. Point Luck is free software under the [GNU Affero General Public License, version 3](LICENSE): use it, change it and pass it on. If you give it to others, or run a changed version on a website, share your changes under the same license and link to them there (`SOURCE` in `ui/about.js`). It comes with no warranty.

Map data, satellite pictures, sounds and textures made by others keep their own terms, and the books we measured from are named: see [CREDITS.md](CREDITS.md).
