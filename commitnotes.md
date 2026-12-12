## Agent working and commit rules

- AGENTS.md: agents work in this one folder (no worktrees, copies or branches), append notes here when they
  finish, never ask about committing, and on Scott's say-so ask which next version he wants (major, minor or
  patch bump), bump once, use these notes as the commit description and empty this file.
- Added this `commitnotes.md`.
- Docs only; nothing to build or test.

### Pokémon box (stopping point 1 of "start a run with a caught Pokémon")
- New Pokémon Box window (box button in the settings panel's and start screen's top row; its own window, so it never shows on stream). Boxes of 30 in a Gen 3 PC style, as many boxes as you like, rename by double-clicking the name, change wallpaper, drag to move, click a Pokémon for its details (OT, game, nature, ability, Hidden Power, IVs/DVs, EVs/stat exp, stats, moves).
- Each Pokémon is its own `.stpmon` file in `<userData>/data/box/pokemon/`. Export one to share it, import files from others, "Export all boxes" to one zip and import that zip back (boxes come back as new boxes; a Pokémon already in the box is skipped).
- "Import from party": reads the party of the game loaded in the overlay (gens 1-5, through each generation's new `boxParty.ts` reader) and adds the slot you pick. Eggs are refused. Gen 6/7 say importing isn't available yet.
- "Add my Pokémon to the box when I finish a run" switch (off by default): at the end of a run (not test runs, not while re-filming) the run's Pokémon is boxed at its finishing level with all its stats. Hooked in gen1 `hooks.ts` and the `run_complete` watcher in `overlayCommonMixin` (gens 2-5).
- Main process: `src/main/box.ts` (all box files and the window), `src/main/zip.ts` (the zip writer moved out of `report.ts`, plus a reader). File format and rules: `src/shared/box.ts`. ARCHITECTURE §2 and §7 updated.
- Verified: `npm run typecheck` passes; `npm run parity:box` (new, 34 checks: file format, layout, zip round trip, shininess/gender rules, every generation's reader against fake mapper values) passes; `electron-vite build` passes (run on a Linux copy of this tree); the Box window was rendered with sample data and looked at.
- Not verified: the real app on Windows (window opening, dialogs, the party read from a live game, the end-of-run boxing). The harness wasn't run: expect one new button in the settings panel and start screen layouts in every generation. `npm run parity:drift` fails on `methods.load_all_settings` in gen5, which is already the case at HEAD (commit a7c4ef53), not from this change.

## Pokémon box: overlay look around an Emerald-style box

- The Box window now uses the settings panel's look (cards, buttons, selects, switch) for everything around the box.
- The box itself is Emerald's PC box: the 16 real wallpapers, the box-name banner with white shadowed text, the scroll arrows and the hand cursor (grab hand while dragging), placed at the game's pixel positions and scaled by whole numbers so pixels stay sharp. Images were rendered from pokeemerald `graphics/pokemon_storage/` into `public/images/gen3/box/` (lossless webp).
- The wallpaper is now picked from a list under the box (16 choices instead of 4 colours). Older saved layouts keep their wallpaper numbers.
- Verified: typecheck, `npm run parity:box` (all passed, run in a Linux copy because the Windows esbuild can't run in the VM), a built preview with screenshots. Not verified: the real Windows app.

## Pokémon box: Solodex-style icons

- Box slots and the Import from party picker now show small icons like Solodex: the Pokémon HOME sprites with Solodex's black outline. Shiny Pokémon get the shiny sprite, and Deoxys, Wormadam, Rotom, Giratina, Shaymin, Basculin and the Therian forms get their form's sprite.
- 1,331 sprites (dex 1-649, normal and shiny, 128px webp, about 11 MB) were downloaded from PokeAPI's sprite repo into `public/images/box-icons/`. If one is missing, the overlay art is shown instead.
- The side panel portrait still uses the overlay art.
- Verified: typecheck, built preview screenshots. Not verified: the real Windows app.

## Pokémon box: start a run with a boxed Pokémon (stopping point 2)

- The Box window's side panel has "Start a run with this" and a "Keep original trainer" switch. The choice is saved in the box settings (`next_run`) and stays until "Stop using it", so resets keep using it.
- How it works: the overlay fills in its own starter settings from the boxed Pokémon (species, nature, gender, ability and Manual IVs in gens 3-5; species and Manual DVs in gens 1-2, where the DVs carry shininess and gender). The game makes the starter and the overlay's existing starter write gives it the right genes, level, moves, exp and stats.
- The starter writes now also add what the settings can't hold: gens 3-4 pick a PID that keeps nature, gender and ability slot but matches the boxed Pokémon's shininess under the starter's trainer ID; gen 5 does the same inside `write_byte_data` before re-encrypting. All gens write the nickname (when it isn't just the species name), and with "Keep original trainer" the OT ID (and OT name in gens 3-5).
- Only a Pokémon from the same generation as the loaded game is used for now; moving between generations is stopping point 3.
- Verified: typecheck, `npm run parity:box` (new PID and gen 5 byte checks pass, run in a Linux copy), `npm run parity:drift` (only the gen5 `load_all_settings` failure that is already at HEAD), electron-vite build, preview screenshot of the new side panel.
- Not verified: any of it in a real game. The nickname and OT writes in gens 1-4 go through the mapper's string properties, which I haven't seen written before in this repo; if the mapper refuses one, it's logged as `[box] couldn't write the ...` and the rest of the starter write is unaffected.

## Pokémon box: custom starter card and unload

- "Start a run with this" now fills the overlay's starter settings right away when a game of that generation is loaded, and brings the overlay window forward so Evolution and the other settings can be set straight after.
- The overlay's settings panel shows a "Custom starter loaded" card above Solo Pokemon (`core/box/BoxRunBanner.vue`) with the Pokémon's icon, name and what it carries over, and an "Unload: get a regular <species>" button. The Box window's button is now "Unload this starter" too.
- Unloading puts back the nature, gender, ability and IVs (gens 3-5) or DV mode and DVs (gens 1-2) the starter had before the boxed Pokémon's replaced them; the species stays. The snapshot survives a restart (localStorage `stp-box-run-previous`).
- The per-generation hooks are now `{ fill, restore }` objects (`ivStarterHooks` / `dvStarterHooks` in `startRun.ts`).
- Verified: typecheck, `npm run parity:box`, electron-vite build, a screenshot of the card. Not verified: in the real app with a game loaded (the focus, the immediate fill and the restore).
- Fix: the "Custom starter loaded" card was a `.stp-group`, whose rule gives every child `flex: 1 1 100%`. In the overlay's tall settings column that stretched the name row to the card's whole height and pushed the text and the Unload button out of sight. It's now its own card with its own layout.
- Fix: a shiny boxed Pokémon came out not shiny in Platinum (and would have in gen 3). The shiny PID was worked out against trainer ID 0/0, because the overlay's `game.properties` only has the paths its mapper profile lists and the trainer/secret ID aren't among them; the nickname and OT writes looked in the same place and found nothing. `startRun.ts` now reads and writes those through raw mapper paths (`BoxRunHost.prop`), and logs the trainer ID it used and each extra write.

## Overlay modes spec (Solo Challenge, Casual, Nuzlocke)
- Added `docs/overlay-modes-spec.md`: the design for three overlay modes, written before any code. It covers the mode container (Phase 1: a global `overlay_mode` setting, Casual and Nuzlocke showing the Solo overlay, with solo-only side effects switched off), which game signals each generation's mappers give (map, surfing, battle, active battler, menus, PC box, bag) and what's missing, the encounter data source (data_objects), level caps, Nuzlocke death/catch tracking, a type-restricted planner, extra Nuzlocke ideas, and a six-phase plan.
- Docs only; no code changed, nothing to verify.
- Fix (from Scott's report log): at the moment of the starter write the new starter's OT fields still read 0 ("trainer 0/0"), so the shiny PID was still for the wrong ID. Gen 4 now uses the player's own `player.player_id` / `player.secret_id`; otherwise (gen 3) the party slot's OT ID is waited for, up to 2 s, until it isn't 0. `boxRunPid` is async now (awaited in gen3 `setStartingAttributes` and gen4 `setStartingStats`).
- Fix attempt: with the right trainer ID the Platinum starter was still not shiny. A shiny PID for most trainer IDs has the top bit set (above 2^31), unlike the overlay's usual small PIDs, and goes through PokeAByte's value conversion. `boxRunExtras` now writes the PID again as its four bytes and logs whether memory holds it 0.5 s later (`[box] PID … is in memory` or `PID reads … after writing …`). Not confirmed in game yet.
- Shiny now works in Platinum (the PID bytes write did it). Fix: the gen 4 "is nicknamed" bit shares its 32-bit word with the IVs; written on its own it rewrote the word from a stale copy and put the game's original IVs back. It now goes into the starter write's IV `setBits` call (`boxRunIvBits`, one spread line in gen4 `setStartingStats`). Not confirmed in game yet.
- Correction: putting the flag in the IV `setBits` call still gave random IVs, so that's undone (gen4 Overlay.vue is back to its own IV write plus `boxRunPid`/`boxRunExtras`). The flag is now written by itself 1.5 s after the starter write, through a raw `setBits` (`BoxRunHost.setBits`); the IVs are logged before and after, and written back if the flag write changed them.

## Box: each custom starter keeps its own look
- While a boxed Pokémon is loaded as the starter and is the Solo Pokémon, changing the background, art position/scale/flip/rotation/saturation, overlay colour, UI saturation or frame changes that Pokémon's look only. It's saved inside its `.stpmon` file (`overlay_style`) in the box folder in AppData, so it also travels with an exported Pokémon. The species' own look is left alone, and comes back on Unload.
- New `core/box/boxStyle.ts`; hooked into gens 2-5's `MyStorage` proxy (style keys only) and gen 1's `useGameSpeciesData` load/reloadStyle/save. Main gets `box:set-style` (preload `box.setStyle`). Run counts, IV/nature settings and evolution choices still save to the species as before.
- Verified: typecheck, `npm run parity:box` (new look checks), electron-vite build, parity:drift (only the old gen5 `load_all_settings` failure that's also at HEAD). Not verified in the real app: editing a boxed starter's look, then Unload showing the species' look.

## Shiny Pokémon get shiny-coloured overlay art
- When the solo Pokémon is shiny, its overlay art is swapped for a recolour in that game's shiny colours, using Scott's stp-shiny recolour engine and colour tables (copied unchanged into `src/renderer/core/shiny/`, with stp-shiny's overrides folded into `overrides.json`). Done once in the shared `SpeciesArt` component, so gens 2-5 all get it with no edits to the Overlay.vue files; gen 1 has no shinies, and gens 6-7 have no party reader yet.
- Shininess comes from the Pokémon box's party readers (`boxParty`), read once a second while art is on screen; `box/party.ts` gained `boxSession()` for that. A shiny custom starter loaded from the box shows shiny before it's received.
- The recolour runs in a Web Worker (0.5-2 s the first time per picture), then cross-fades in; results are cached for the session.
- Verified: typecheck; electron-vite build; harness run of the Platinum smoke fixture with Turtwig's PID made shiny (shiny-coloured Turtwig on screen, no console errors from it); a small check of the art-to-party matching (Porygon2 vs Porygon, Nidoran♀, boxed starter before/after it's received). The recolour itself was tried on Ponyta (with its ear override), Charizard, Gyarados, Torchic and Infernape art.
- Not verified: the boxed-shiny-starter-before-receipt case in the real app, gens 2, 3 and 5 in the real app, a packaged build, and parity:drift (no gen2-5 files changed). Form pictures (Origin Giratina, etc.) use the base species' colours.
- Colour fixes (same day, after Scott saw wrong colours): in stp-shiny, the palette builder now leaves out gen 2 sprites' opaque white background (Gold/Silver/Crystal tables rebuilt), and `recolor()` takes the species' HOME colours as an optional guide for the match (the CLI and the overlay both pass it; the overlay now ships `palettes/home.json`). Scored by recolouring all 649 official artworks against the official shiny art: badly-off species (average colour error over 25) went from 56 to 31 with Black/White's colours and from 65 to 39 with Emerald's; Gyarados (Crystal) and Torchic (Emerald) now come out right. Gen 2 is still the weakest (e.g. Typhlosion's flames, Tyranitar). Verified with typecheck and the scoring/visual sheets; not re-run in the real app, because Scott was using the overlay at the time.
- Better colours (second pass): in stp-shiny's `recolor()`, each HOME colour pair now goes to the game pair whose colour *change* matches best (not just the nearest normal colour), and big colour changes are pulled back a quarter so they don't come out over-saturated. Badly-off species now 29 (was 56) with Black/White, 25 (was 54) with Platinum, 35 (was 65) with Emerald. stp-shiny gained `npm run score -- --game <game>` to measure this. The overlay's `recolor.ts` is a fresh copy.
- Evolution family: when the starter is shiny and the Evolution setting shows another family member (gens 3-5), that art is recoloured too, with its own species' colours. Families come from gen 5's dex (`shiny/families.json`); `shinyMonForArt` falls back to a same-family party member, or the shiny boxed starter before it's received.
- Verified: typecheck; build and harness run of the Platinum fixture with a shiny Turtwig (shiny art on screen, now using the new engine); a stubbed test of the family matching (Grotle/Torterra art with a shiny Turtwig in the party, non-family art left alone). Not verified: the evolution-family case in the real app.

## UI saturation now reaches the enemy team's row art (gens 3-6)
- The "UI saturation" slider tinted the enemy panel's frame but not the coloured row art under each enemy (level, ability and move areas), so those stayed at full colour. The row art (`enemy_ui` / `enemy_moves` SVGs) now gets `filter: saturate(ui_saturation)` like the frame and the player side.
- Changed in each `enemyPanel.ts` for gens 3, 4, 5 and 6 (new `uiSaturation` field on the view, set in the live and preview builders), plus the leftover template copies in gen3/gen4/gen5 `Overlay.vue` (style mode and gen3's wild panel).
- Gens 1 and 2 aren't affected: their enemy rows are plain images with no overlay colour.
- At the default saturation (0.6) the enemy rows now look a bit less vivid than before, matching the player side.
- Verified: `npm run typecheck` passes. Not run: `npm run parity:drift` (couldn't run from the Linux shell, esbuild in node_modules is the Windows build) and the harness; not checked on screen.

## A custom starter keeps its look when it evolves
- Scott's boxed shiny Ponyta lost its overlay colour and background when it evolved into Rapidash, and Ponyta's look seemed reset too. The custom starter's look only applied while the overlay's starter was exactly the boxed species, and the starter follows the Pokémon when it evolves, so after evolving every family member fell back to the plain species looks.
- The look now covers the boxed Pokémon's whole evolution family (`sameFamily`, new `core/shiny/species.ts`, which also holds the name/dex/family helpers `shinyParty.ts` used). Each member keeps its own entry; one with no look yet (Rapidash here) shows its species' art position with the boxed look's overlay colour, UI saturation, background and frame until Scott styles it. Gen 1 gets the family rule but not that colour carry-over.
- Ponyta's own boxed look was not lost (it lives in the `.stpmon` and was only hidden), unless it was re-styled after the evolution, in which case those edits went to the species instead.
- Verified: typecheck; a small test of the look lookup (Ponyta's entry, Rapidash taking its colours and background with its own art position, a Rapidash edit staying on Rapidash, other species untouched). Not verified in the real app or with the harness.


## Faint lines across the enemy team rows in Webcam Mode
- Scott saw thin horizontal lines across every enemy row (Platinum, Elite Four Bertha), one near the name and one lower down. They were the seams between the three slices each row's frame art is drawn in when Webcam Mode fits the rows (`EnemyTeamPanel.ts` `drawFitted`). When the window's zoom or Windows scaling makes a canvas pixel not a whole screen pixel, the cut lands mid-pixel and the background shows through. All gens 1-5 share this code, so the fix covers every generation.
- The scaled middle slice now reaches one pixel under the top and bottom corner slices, and all frame slices sit in one `.stp-webcam-frames` group that carries the frames' 0.9 opacity (frames inside it drawn at 1), so the overlap is invisible.
- Verified: typecheck; a standalone Chromium reproduction of the gen4 frame slices at device scales 0.75-1.5 (lines of ~25-30 brightness levels before, none after; no change at scale 1). Not verified in the real app or with the harness (no Webcam Mode fixture).

## Hidden Power shows its real type icon in the move lists
- Gen 4's player move list showed Hidden Power with the Normal icon: `getMoveType` read the move table's type for everything but Natural Gift. It now sends Hidden Power through `moveType`, which works the type out from the lead's IVs (as the power column already did).
- Checked every generation's player and enemy move lists. Gen 1 has no Hidden Power. Gens 2, 3 and 5's player lists were already right.
- Enemy lists were wrong in gens 2, 3 and 5 (always Normal) and fragile in gen 4. All now use the new `core/logic/hiddenPowerType.ts`, which reads the enemy Pokémon's IVs (DVs in gen 2) from memory. That covers the trainer team panels (both trainers in gens 4-5 double battles), gen 3's single-enemy panel, and the gen 4-5 wild panels. Every mapper the overlay uses (gen 2 deprecated, gen 3/4 ST, gen 5 standard) has the enemy party's IVs/DVs.
- Not covered: the trainer-picker preview before a battle (the trainer tables have no IVs, so Hidden Power stays Normal there) and gen 2 wild battles (the mapper has no DVs for the wild Pokémon). Gen 4's send-out order prediction now also gets the IV-based type for a wild Pokémon.
- Gen 4's Weather Ball icon still shows Normal in the player list (gen 5 shows the weather's type); left as it was.
- Drift allowlist: re-reviewed `methods.getMoveType` (gen4 changed) with a reason. ARCHITECTURE §4 has a short note on where Hidden Power's icon type comes from.
- Verified: `npm run typecheck` passes; `parity:drift` (run on a copy, since esbuild here is the Windows build) passes for my changes. It still fails on `methods.load_all_settings` (gen5), which another change in the tree touched, not this one. A small test of the new helper's type maths. Not verified in the real app or with the harness.

## Shiny art from the official shiny artwork
- Shiny species art now uses the official shiny artwork's colours where it can (`core/shiny/reference.ts`, `reference.worker.ts`, wired into `shinyArt.ts`). The recolour only approximated them from the game sprites (Platinum Charizard came out purple, Lucario blotchy).
- New `public/images/shiny-reference/` (1,606 pictures, 46 MB): PokeAPI's official normal and shiny artwork for dex 1-809, made by `tools/shiny/build-shiny-reference.py`. Its download cache `tools/shiny/.cache/` is gitignored.
- When the art isn't the same drawing as the reference, it falls back to the recolour as before.
- Verified: the shiny module type-checks on its own (the full `npm run typecheck` ran out of memory where I could run it). Ran the real `shinyArt.ts` in a browser on Charizard, Lucario and Gyarados (0.25-0.75 s each); Lucario's art against Riolu's reference was correctly rejected. Not verified: the overlay itself on stream with a shiny party member.
- The same idea is used in the tier list generator (stp-website), which ships the official shiny thumbnails directly.


## Game screenshots always rendered at 1920x1080
- The overlay part of a game screenshot used to be the window's own pixels (`capturePage`), stretched to 1920x1080, so a window smaller than full size gave a blurry picture. `screenshot:capture` (src/main/screenshot.ts) now re-draws the page at exactly 1920x1080 through the DevTools protocol (`Page.captureScreenshot`, clip = 1920x1080 x zoom, scale = 1/devicePixelRatio), whatever the window size or Windows display scaling. It falls back to the old capture if that fails. All generations use this one back end.
- Verified in a stand-alone Electron 45 test (same version as the app) at window sizes 960x540 to 2560x1440 and display scaling 100/125/150%: always exactly 1920x1080, sharp, and the page saw no resize during the capture. The new function type-checks against Electron 45's types.
- Not verified: `npm run build` and `npm run typecheck` (couldn't run on this machine's shell), a real screenshot in the app, and whether OBS sees any flicker while it captures (the test page saw none).
- ARCHITECTURE.md §2 and the `screenshot/` row updated.

## Enemy sprites keep their styled size in Webcam Mode's shorter rows
- In Webcam Mode's shortened enemy rows every sprite was shrunk by the rows' scale (about 81% for a five-Pokémon team), so wide Pokémon with empty space above and below them in their picture (Rhyperior, Hippowdon, Whiscash) looked far too small. Now each sprite keeps the size Scott styled when its art fits the shortened box, and shrinks only as much as it needs to, never below the old size. The regular layout (bottom screen off) is unchanged.
- The art's box inside each picture is measured in the overlay once per picture (new `core/overlay/spriteArtBox.ts`), so it covers every generation, forms, shiny and custom art without a table to keep up to date. Shared code (`EnemyTeamPanel.ts` `spriteTransform`), so gens 1-5 all get it.
- Verified: typecheck; a standalone Chromium mock of gen4's Bertha rows (regular / old / new), measuring the real pictures with the same code. Not verified in the real app or the harness (no Webcam Mode fixture). Horizontal centring is unchanged: in Scott's screenshot the sprites and names were already centred to within a pixel.

## Item markers for every pickup (gens 3 and 5)
- Emerald wrote "Item - Rare Candy" only for the first candy: the check compared item names, so a second copy of something already in the bag looked like nothing new. Gen 5 had the same code. Both now count copies (bag plus held items), as gens 1, 2 and 4 already did. New `core/logic/itemMarkers.ts`, `games/gen3/itemMarkers.ts` and `games/gen5/itemMarkers.ts`; the old inline code is gone from both overlays.
- Some items could never be marked because the list spelled them differently from the mapper: BlackGlasses, SilverPowder, TwistedSpoon, BrightPowder and King's Rock in gen 3 (Item and Held Item markers), BrightPowder and Thunderstone in gen 5. Spacing and punctuation no longer matter.
- Gen 3: switching the party order no longer silences item markers for 2 seconds.
- A second copy of a TM you already own still writes nothing (the rule in every generation but gen 4).
- Verified by playing back real runs and running the new code on their memory: Emerald nidoqueen-2, nidoking-1 and torchic-2, FireRed articuno-1, White 2 kyurem-white-1. Every gain of a listed item got one marker, and resets and giving items to hold wrote none. Rare Candy markers: 2 -> 15, 2 -> 15, 3 -> 16 in the Emerald runs. Typecheck passes; `parity:drift` fails only on gen5 `load_all_settings`, which another change touched.
- Not verified: the app itself, live or in the harness. Gens 6-7 write no Item markers at all; that is still to do.
- `tools/markers/run-wiring.ts` has a new `--fn` option.

## Queuer: a boxed custom starter no longer overrides the queue item
- Scott's queue stopped on a Platinum Hippowdon item: `/set-ability` was refused ("Hippowdon has: Sand Stream"). Cause: a boxed Pokémon picked with "Start a run with this" (Scott's shiny Ponyta) stays loaded until unloaded, and every time the queuer reloads the overlay, `startRun.ts` switched the Solo Pokémon to it again 2 s later. The overlay then wrote that Pokémon into the replay, the queuer's Auto ability read its ability, and the overlay (set to Hippowdon by then) refused it. It would also have put the boxed Pokémon into recordings.
- Fix: the first control-server request marks the queuer as driving (`ControlServer` `onRequest` → `box.ts` `markQueueActive`, lasts until the app quits). `BoxState.queue_active` tells the overlay, and `startRun.ts` treats the custom starter as not loaded while it's set (an already-filled overlay puts the starter settings back, as Unload does). Restart the overlay to use the custom starter again; the Box window's setting itself is left alone.
- Queuer side (its `main.js`, uncommitted): it now calls `/set-starter` before reading Hidden Power / Nature / Ability from the replay, so the reading is always of the item's own species, not whatever the overlay last had.
- Verified: `npm run typecheck` passes; `tsc` on `src/main/control-server.ts` and `src/main/box.ts` shows no errors; `node --check` on the queuer's `main.js`. Not verified: a real queue run (needs Super Shuckie, PokeAByte and OBS).

## Red line beside the game screen when the Pokémon is damaged (gens 2-6)
- Cause: the HP colour is a colour-blend layer masked by the whole game-area picture, so it also tinted the picture's black edge. Gen 3's edge was Illustrator's almost-black `#231f20`, which turned dark red (about rgb(93, 6, 4), the same value as in Scott's screenshot) when damaged. Pure black can't be tinted by a colour blend.
- Fix: gen 3's `game_area.svg` edge is now pure black. In every game-area SVG (gen2 `gamearea.svg`, gen3/4/5/6 `game_area.svg`, gen6 `second_screen_game_area.svg`) the green fill now sits exactly inside the edge on whole pixels instead of reaching half or one pixel under it, so no tint can mix into the edge pixels if the overlay is ever drawn scaled. Gen4/5's second-screen SVGs were already right. Gen 1 has no HP colour.
- ARCHITECTURE §2 (code map, `logic/` row, healthTracker) notes the rule: game-area edges stay `#000`, fills never under the edge.
- Verified: rendered gen3's box with the damaged red in Chromium using the overlay's CSS: the edge pixel was rgb(93, 6, 3) before and rgb(4, 2, 0) after; the fill inside is unchanged. Not verified: the full app or the harness (only SVG pictures changed, no code), so no typecheck/parity run needed for it.

## Gen 3: a picked overlay colour is kept after a refresh (Emerald Nidoqueen)
- Cause: gen3's `starterString` watcher set the overlay colour from the plain `Nidoqueen` key, which has no colour, so it got the Poison type colour, and the style watcher saved that over `Emerald_Nidoqueen` before the species' look was loaded. The starter always changes on load (from the built-in default to the saved one), so every refresh, and every species change, put the type colour back. All gen3 species were affected, not only Nidoqueen; other style fields were not.
- Fix: removed that one line; `loadEvolutionStyle`, which the same watcher runs right after, already sets the colour from the right key. Logged as known-legacy-bugs #196.
- Verified: confirmed from Scott's saved data that `Emerald_Nidoqueen` (and `Emerald_Nidoking`, `Emerald_Mudkip`) held exactly the type colour, rewritten at the moment of the refresh. Not run: `npm run typecheck` (ran out of memory on the machine used) and `parity:drift` (Windows esbuild binary under Linux); the change only deletes one assignment, and only gen3 has a `starterString` watcher, so the drift check doesn't compare it.
- Not verified: the running app. A colour lost before this fix has to be picked again once.

## Gen 2: say when the picked gender can't go with the Hidden Power type
- Cause: in Gen 2 a 12.5%-female species (Eevee line, starters, etc.) is female only at Attack DV 0-1, and the Hidden Power type fixes the Attack DV's low two bits, so female only allows Fighting through Steel. With Female + Hidden Power Dark (Scott's Vaporeon), Automatic quietly fell back to the male 15/15 spread. That's a game rule (pokecrystal GetGender / HiddenPowerDamage), so the fallback stays.
- Fix: `getHiddenPowerDVs` now flags that fallback, and the DVs section in Automatic shows "Gender from Atk DV: Male/Female" plus an orange note when the picked gender can't happen, naming the Hidden Power types a female can have. Also notes when Female is picked for an always-male species.
- Verified: `npm run typecheck` passes. `parity:drift` run on a clean clone with this file: the only failure (`load_all_settings`, gen5) is there without this change too; the members changed are gen2-only.
- Then, at Scott's request: the Hidden Power list now leaves out types the picked gender can't have (`hiddenPowerOptions`; Female on a 12.5%-female species shows Fighting through Steel only). If the saved type isn't allowed (on load, on a gender or starter change, or from a shortcut or preset), it switches to Steel (`keepHpTypeValid`). The orange note stays as a fallback and now mostly shows only for Female on an always-male species.
- Not verified: the running app (no harness run). Gen 1 has no gender and gens 3-5 pick gender from the PID, so nothing to port.

## Gen 2 Events panel: Machine Part flags
- New "Machine Part" and "Part Returned" pills in gen 2's Events panel (settings), next to Radio Card / Expn Card. Green once picked up in Cerulean Gym / given back at the Power Plant.
- Both local DEPRECATED gen 2 mappers (Crystal, Gold/Silver) got three new `events.key_events` flags: `met_power_plant_manager`, `found_machine_part`, `returned_machine_part` (addresses from pret's `event_flags.asm`, checked against the existing slowpoketail/Dratini addresses). A mapper reinstall drops them; `docs/mapper-matrix.md` says how to put them back.
- The game sets the "found Machine Part" flag at new game and clears it when you meet the manager, so "picked up" = met the manager and the flag set again (`machinePartStatusClass`).
- Checked: `npm run typecheck` passes. `parity:drift` fails on `watch.starter` (gen2) and `load_all_settings` (gen5), both from other uncommitted edits, not this one. Not checked in a running game or the harness.

## Gen 4 Shaymin: one species with Land and Sky forms
- Gen 4 called Land Forme "Shaymin (Land)". Now it's plain "Shaymin" in the Diamond/Pearl, Platinum and HG/SS dexes (and the enemy sprite scales, the old Platinum table, the bundled style files `Platinum_Shaymin.json` / `HeartGold and SoulSilver_Shaymin.json`, and `tools/pokemon-style/data/dex.json`, rebuilt with `dump-dex.ts`).
- Shaymin is now in gen 4's `forms.js` like Wormadam: "Shaymin" = form 0, "Shaymin (Sky)" = form 1. Picking either in the Solo Pokemon dropdown writes the form byte to the game, and the evolution toggle can switch between them, since both are in Shaymin's family list. A bare "Shaymin" from the mapper follows the form the game holds.
- Gen 4 had no art for either name; added `images/gen4/pokemon/Shaymin (Sky).webp` (same file as "Shaymin - Sky"). Land uses the existing `Shaymin.webp`.
- Logged as known-legacy-bugs #197. Gen 5 (and gens 6/7) already did it this way; gens 1-3 have no Shaymin.
- Checked: `npm run typecheck` passes; a script confirmed the form table and each dex's Shaymin keys and family lists. `parity:drift` fails only on `watch.starter` (gen2) and `load_all_settings` (gen5), both other edits. Not checked: the harness (no recording has a Shaymin) or a real game.
- Not done: a "user_" style override saved under the old "Shaymin (Land)" name in the app's storage won't carry over (the bundled files were empty). Sky Forme reverts to Land at night or when frozen in the real game; the overlay may write Sky back when Shaymin next shows up as the lead, as it does for the picked Wormadam cloak.
- Then, at Scott's request: gen 4 now has gen 5's **Form** dropdown in Settings (after Evolution), for Shaymin (Land Forme / Sky Forme) and Wormadam (Plant / Sandy / Trash Cloak). Picking a form moves the Solo Pokémon to that form, so each form keeps its own style, and the form is written to the game. Sky Forme shows a note that it reverts at night or when frozen. Labels are in gen 4's `forms.js` (`POKEMON_FORM_LABELS`); the shortcut action id is `form`, as in gen 5.
- The three new gen 4 members (`form_base_species`, `pokemon_form_options`, `pokemon_form_note`) differ slightly from gen 5's, so they're in `tools/parity/drift-allowlist.json` with reasons (added by hand, not with `--update`, so the two failures from other edits weren't blessed). Typecheck passes; drift check shows only those same two other failures. Not checked in the running app.

## Gens 4-5: never write an empty ability onto the starter
- Scott's Giratina re-film failed in the Queuer ("missing: ability"). Played `p-giratina-3-13311.replay` (Platinum, 2026-12-09) back headlessly with `tools/markers/memlog.cjs`: Giratina arrives with Pressure at frame 16121, and at 16125 the overlay's starter write (Hardy, all IVs 31) leaves the ability at id 0, which has no name. The empty ability is now in the replay itself, so every re-film of it reads it.
- The Queuer window that failed had been open since 12-09 23:10, before its `main.js` got the empty-ability fallback (12-10 13:02), so it ran the old code; its message matches that old code. The current Queuer source (and its 12-10 14:28 `dist/win-unpacked` build) uses the Pokédex's Pressure with a warning instead. No Queuer change from me.
- Overlay guard: gen4 `setStartingStats` writes the species' first ability when none is picked; gen5 `write_byte_data` does the same when the ability id has no name (its `pkmn_ability` watcher stores 0 for a name it can't find). Both log a `[starter]` warning.
- Not found: how the overlay had an empty ability in that run. Every load path falls back to the species' first ability, Giratina's data is fine everywhere, it wasn't a box run, and Chimchar's run (`p-infernape-line-3`) kept Blaze through the same write.
- Checked: `npm run typecheck` passes; `parity:drift` only shows the two failures from other edits (`write_byte_data` is gen5-only). Not checked: the harness, the running app, or a re-film.
