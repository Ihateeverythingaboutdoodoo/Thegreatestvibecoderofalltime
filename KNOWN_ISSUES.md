# Known issues and next-up notes (from playtesting)

## Decisions
- Old saves no longer need migrating. Do not spend effort on legacy-save compatibility.
- Test quest: any quest named "Iloveclaudexox" (case-insensitive) is detected, set to 5,000,000,000,000 XP, Very Hard, and pays XP on every click. It is excluded from the rings and has no missed-quest damage.

## Done in Sections 13-14
- Waypoints, minimap, trail dots and the "Next" readout are gone. The world is a 2400x1600 open map with a camp at its centre; contracts are taken at the board, clues are ground marks you stumble across, lairs are places you walk to.

## Done in Sections 15-20
- Monster Hunter-style parts: Head/Body/Tail plus Wings or Arms, per-monster hitzones, breakable parts that disable attacks, and part drops that craft gear.
- Combat: new cards (charged, counter, dodge, shield, parry, battle cry), monster cards, weapon skill cards, rarity, full combat screen.

## Still open
- Two of the example monsters (cave insect queen, armoured mountain beast) are not built; their journal entries stay silhouettes.
- "Defeat a legendary monster" achievement waits for a legendary monster.
- Brief examples not yet implemented: barren caves and abandoned-settlement maps as separate areas, pixel art.

## Old playtest notes (kept for reference)
4. Combat should be more like Monster Hunter, with per-monster parts:
   - Common parts: Head, Tail, Body. Flying monsters add Wings.
   - Species parts and drops, e.g. Rathalos: shell (head), webbing (wings), scale (body), tail; Diablos: twisted horn (head); Kulu-Ya-Ku: beak and plume.
   - Hitzones vary per monster. Head is usually best, but some have better targets (e.g. arms on Barroth, wings on Lunastra).
5. "Combat better" in general: more depth and more distinct card behaviour.

## Brief gaps (groundwork to add)
See the status review in the chat. Biggest: Hunter's Journal page, statistics charts, bad-habit fields (description, severity, weekly target, custom effects), settings (difficulty, quest XP scaling, boss damage, combat difficulty, theme), more achievements, more equipment slots and categories, boss phases and boss choice, shop cosmetics.

## Deferred by design
- The "Defeat a legendary monster" achievement is not listed yet: no monster is Legendary. Add it when one exists.
- Equipment effects exist for sword/greatsword/dagger/axe/spear/hammer, light/medium/heavy/magical armour, amulets, charms and talismans. Off-hand shields only add defence.

## Visuals (Section 25)
- The hunting world is drawn at 320x180 and scaled up for a pixel look, but it is still simple shapes, not hand-drawn pixel sprites.
- Creature art is one SVG per monster; no animation.
- Layouts have only been checked against the CSS rules, not on real tablets or phones.

## Playtest round 1 (fixed)
- Walking was far too fast: now 75 px/s (setting: 20-150), 55% slower near interactables, Shift to sprint, bigger interaction zones.
- Pixel art was only the old vector shapes blurred: replaced with an original sprite library (71 hand-built sprites: terrain tiles, hunter with walk frames, six villagers, props, buildings, lairs, 15 clue marks, three monsters).
