# Point Luck

**The Pacific War, 1942**

![Three American carriers at sea, June 1942](title.webp)

You are Admiral Nimitz at Pearl Harbor, from January to December 1942. You tell your admirals where to go and what for; they fight their own battles. The board is one 3D chart of the Pacific that zooms from the whole theater down to a single plane on a single deck. Point Luck was the spot northeast of Midway where Nimitz sent his carriers to wait in June 1942.

**[Play it in your browser](https://mdelprete79.github.io/point-luck-sim/play/)**. It is free, there is nothing to install and no account, and your campaign is saved in your browser.

- **Your admirals and the Japanese both decide for themselves**, from what they know, not from what is true. Scouts miss things. No two campaigns run the same.
- **Ships, planes and bases are modeled from period sources**: Navy plans, recognition manuals, surveys and photographs, listed in [docs/SOURCES.md](docs/SOURCES.md). What is inferred is marked so.
- **Real ground**: 96 areas of islands and coast from satellite heights and pictures.

## See it move
| [![Into Pearl Harbor](site/media/model-railroad.jpg)](https://mdelprete79.github.io/point-luck-sim/#model-railroad) | [![A strike takes off](site/media/launch.jpg)](https://mdelprete79.github.io/point-luck-sim/#launch) | [![Dive bombers over Akagi](site/media/attack.jpg)](https://mdelprete79.github.io/point-luck-sim/#attack) |
|---|---|---|
| From the whole ocean to one pier | A strike takes off | Dive bombers over Akagi |

Each picture opens its film on the website, which says what was staged for it.

## Talking to your admirals
Type orders as you would say them: "raid Wake, then return to Pearl", "patrol 70 miles SE of Midway". The game reads plain orders by itself, one at a time.

With your own Claude API key the admirals hold a real conversation and take orders with several parts and conditions. In the game, tap the date, then "Commanders' chat". Anthropic bills you for it, and the key is sent only to Anthropic. Their battle decisions are the same either way: those never come from the chat.

## Change the game
To play you need no copy: use the link at the top. To change something, the easiest way is an AI coding tool such as [Claude Code](https://claude.com/claude-code). Tell it what you want, in your own words:

> Copy https://github.com/mdelprete79/point-luck-sim to my computer, run it and open it in my browser. Then make Halsey more cautious.

It does the technical part. The repository has a guide to the code that such tools read first ([CLAUDE.md](CLAUDE.md)), so it knows where things are and what the house rules are. If the change is good, ask it to offer it to this project as a pull request.

<details>
<summary>By hand, without an AI tool</summary>

You need [Python 3](https://www.python.org), or any other plain web server:

```
git clone --depth 1 https://github.com/mdelprete79/point-luck-sim
cd point-luck-sim
python3 -m http.server 8765
```

Open http://localhost:8765/. There is no build step: change a file, reload, and you see it. Add `?new` for a fresh campaign, `?seed=N` for one you can repeat.

</details>

## Help build it
Yes, please. [CONTRIBUTING.md](CONTRIBUTING.md) has the house rules, a first change to try, and a wanted list. You do not have to write code: if you know a ship, a plane or a base and see something wrong, [say so here](https://github.com/mdelprete79/point-luck-sim/issues/new/choose).

## License
Copyright (C) 2026 Mike DelPrete and contributors. Point Luck is free software under the [GNU Affero General Public License, version 3](LICENSE): use it, change it and pass it on. If you give it to others, or run a changed version on a website, share your changes under the same license and link to them there (`SOURCE` in `ui/about.js`). It comes with no warranty.

Map data, satellite pictures, sounds and textures made by others keep their own terms: see [CREDITS.md](CREDITS.md).
