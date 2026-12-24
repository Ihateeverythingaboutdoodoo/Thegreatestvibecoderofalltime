# Hunter's Ledger

A single-player RPG habit tracker with a monster-hunting game. Pure HTML, CSS and vanilla JavaScript. No build step, no installation, no backend.

## Run it
Open `index.html` in a browser. That's it.

Two browser quirks to know about:
- **Private/incognito windows delete your save when closed.** Use Settings → Export JSON to back up, and Import JSON to restore.
- Some browsers restrict `localStorage` for `file://` pages. If the app warns that saving is blocked, serve the folder locally instead (still no backend code involved): run `python3 -m http.server` in this folder and open `http://localhost:8000`.

## Files
- `index.html` the page shell
- `style.css` all styling
- `script.js` all game and habit logic (architecture notes are at the top of the file)
- `KNOWN_ISSUES.md` playtest notes and planned work

## Data model
Everything lives in one object `S`, saved to `localStorage` under the key `hunters-ledger` and versioned so future updates can migrate it. The habit tracker, character, health, inventory, hunts, journal and combat all read and write this same object, so there is only one XP total, one health pool and one inventory.

## Testing aid
A quest named exactly `Iloveclaudexox` is a test quest: it pays 5,000,000,000,000 XP on every click.

## Tests
`node tests/sections-3-5.js` (34 checks: quests, XP, levelling, health) and `node tests/sections-6-10.js` (92 checks: bad habits, daily bonus, achievements, skill tree, equipment and their combat effects) and `node tests/sections-11-14.js` (87 checks: reward shop, boss board, open world, investigations) and `node tests/sections-15-20.js` (112 checks: habit effects, weekly prep, card combat, monster parts, journal) and `node tests/sections-21-25.js` (69 checks: crafting, hunter's journal, statistics, navigation, visual design) and `node tests/playtest-1.js` (33 checks: walking speed and the 16-bit sprite art) run without a browser. They stub the page, so they do not replace trying the app in a real browser.
