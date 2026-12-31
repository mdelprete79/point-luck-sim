# Helping with Point Luck

Welcome. Plenty is missing, some of it is wrong, and small changes count. You need not write code yourself, and you need not know everything about 1942.

## Know something we got wrong?
[Open an issue](https://github.com/mdelprete79/point-luck-sim/issues/new/choose) and pick "Something is wrong". Say what, and where you know it from. A plan, a photograph's archive number or a page in a book is worth more than anything else here. Please link to pictures rather than posting scans from books still in copyright.

## Your first change
1. Get the game running on your computer. Tell your AI coding tool the line in the [README](README.md), or do it by hand with [Python 3](https://www.python.org) and then open http://localhost:8765/:
   ```
   git clone --depth 1 https://github.com/mdelprete79/point-luck-sim
   cd point-luck-sim
   python3 -m http.server 8765
   ```
   There is no build step: change a file, reload, and you see it. `?new` starts a fresh campaign, `?seed=N` one you can repeat.
2. Open `view/look.js` or `1942.json`, change something small, reload.
3. Fork the repository, commit to a branch of your own, open a pull request against `main` (your AI tool can do all of this; you need a free GitHub account). Say what you changed and show a picture if it can be seen.

`CLAUDE.md` is the map of the code and the memory of what went wrong before. It is long because it is written for AI coding tools, which many of us use here; it reads just as well for people. Code written with such a tool is welcome if you have run it and stand behind it.

## House rules
1. **No model without an accurate source.** Find the plan, drawing or period photograph first, measure from it, name it in `docs/SOURCES.md`, and lay the finished model beside it. Say what is inferred. `docs/MODEL-QA.md` tells how, and why.
2. **Fun and grounded, not perfect.** Believable for the date and the place beats exact and dull.
3. **Every commander decides the same way**, through `decide()` in `sim/decide.js`, and from what his side believes. Odd behaviour is cured in the weights or the choices he is offered, never by a special case.
4. **The AI chat never decides a battle.** It turns words into orders and writes replies.
5. **Nothing owed to somebody else's copyright.** Pictures, sounds and data need terms that let everybody use them; add them to [CREDITS.md](CREDITS.md).
6. **It must still run on a phone.** `node tools/mem.cjs . truk,pearl` after adding pictures or large models.

For anything large, open an issue first, so that nobody builds what somebody else is building.

## Checks
`npm install` once, and `npx playwright install chromium` if you have no browser for it. Then the ones that fit your change:

| Changed | Run | Takes |
|---|---|---|
| anything | `node tools/ownkey.cjs` (loads the game, gives orders, tries the chat) | under a minute |
| orders and the chat | `node tools/tquick.cjs tests/orders.js '?new&sim&seed=1'` | seconds |
| battles and strategy | `node tests/regress.cjs 1 mine` | minutes |
| ships | `node tools/clip.cjs` | seconds |
| carrier planes | `node tools/noses.mjs` | seconds |
| ship handling | `node tools/collide.cjs '?new&sim&scenario=rabaul&seed=1&truth' 60` | a minute |

## Wanted
Each of these needs a source first; finding one is a contribution by itself.

- **Planes:** P-40, P-39 and Buffalo of their own (they are drawn as Wildcats today); the E8N2 "Dave" that many Japanese ships still carried early in 1942; the Walrus of the Australian and New Zealand cruisers.
- **Ships:** a second and third class of Japanese destroyer and light cruiser (one model serves for all); Japanese tugs, patrol boats and seaplane tenders; bow crests for the Japanese battleships and cruisers; light anti-aircraft positions on the American carriers, month by month.
- **Places:** the airfields and harbors we only know by type. Start with one you know: plans, dates, photographs.
- **People:** the admirals. How did they really decide, and what did they really sound like?
- **The plain order reader** in `brain.js`: orders it misreads. Send us the words you typed.

## Terms
What you send in is offered under the project's license, the GNU AGPL version 3, and you confirm that it is yours to give. There is nothing to sign.

Be kind, argue from sources, and remember that real people died in these battles.
