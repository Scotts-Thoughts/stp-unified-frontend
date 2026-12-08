# Overlay modes: Solo Challenge, Casual, Nuzlocke

Status: design spec, nothing built yet (2026-12-06). Written for Scott and for the agents who will build it.
Markers follow the project's convention: ✅ checked against the code or mapper today, 🎯 planned, ❓ unknown.

## 1. What we are building

The overlay gets three **modes**. Every game in every generation supports all three.

| # | Mode | What it is |
|---|---|---|
| 1 | **Solo Challenge** | Everything the overlay does today, unchanged. |
| 2 | **Casual** | A regular playthrough. Shows what a normal player wants to see: badges, the party, the lead, encounter tables, the bag, the PC box. No timer. |
| 3 | **Nuzlocke** | Like Casual, plus Nuzlocke bookkeeping: attempts, deaths, level cap, catches per route, dead Pokémon faded and flagged wherever they go, and a type-restricted planner. |

The first step (§9, Phase 1) is only the container: a mode switch, and Casual and Nuzlocke each showing the
Solo Challenge overlay. Scott will describe the visuals in more detail later; §5 and §6 record what he has
asked for so far so the scaffold leaves room for it.

## 2. How the overlay works today (what this builds on)

- ✅ `src/renderer/main.ts` mounts one overlay per detected game: `h(this.overlayComponent, { game, ref: "overlay" })`
  (about line 104). `this.overlayComponent` is the module's `overlay`. That one line is where a mode picks what to mount.
- ✅ gen1 is refactored into small components. gens 2–5 are giant "lifted" `Overlay.vue` files (7k–10k lines) being
  broken up (Phase 6). gen6/7 (3DS) is a new small overlay built from `core/overlay/` pieces.
- ✅ Shared on-stream pieces already exist in `core/overlay/` and `core/overlay/player/`: `Movepool.vue`,
  `EnemyTeamPanel.ts`, `SplitsPanel.vue`, `SpeciesArt`, `TypeBadges`, `BadgeRow`, `StatTiles`, `MoveList`,
  `GameClock`, `backgroundTexture.ts`. Casual and Nuzlocke reuse these.
- ✅ The right panel already has a mode model (`core/overlay/rightPanelMode.ts`, `rightPanelModeMixin`): a saved
  preference (Automatic, Movepool, Splits, Trainers) plus a temporary override. Casual/Nuzlocke extend the same idea
  with new panel kinds (Encounters, Bag, PC Box).
- ✅ Gens 1–5 can already read the **whole party** into one shape: `GameModule.boxParty`
  (`games/genN/boxParty.ts`, built for the Pokémon box). A `BoxPokemon` (`src/shared/box.ts`) has species, nickname,
  level, nature, ability, IVs (DVs in gens 1–2), EVs, stats, moves, held item, personality value (gen 3+), shininess,
  gender. That is exactly what party cards and PC box rows need.
- ✅ Settings live in `<userData>/stp-overlay/data/user_state.json`, one section per generation plus `global`.
  Saved key names are a contract (never rename).
- ✅ Solo-only side effects that a casual or Nuzlocke run must not trigger by accident:
  - the **starter write** (the overlay rewrites the party lead into the Solo Pokémon);
  - **split CSVs** into `splits/`, the `finishes/` copy, and run counters;
  - **OBS chapter markers** and **Super Shuckie bookmarks**;
  - **profile tracking** (router move stats) and the **Box's end-of-run boxing**;
  - ROM-patch writes (catch rate, encounter flags, RNG trips) that only make sense on Scott's patched ROMs.

## 3. The mode container (Phase 1)

### 3.1 Where the mode is chosen and saved

- 🎯 One global setting, `overlay_mode` in the `global` section of `user_state.json`: `"solo"` (default),
  `"casual"`, `"nuzlocke"`. A missing key reads as `"solo"`, so nothing changes for anyone who never touches it.
- 🎯 Picked on the start screen (`components/GameSelect.vue`, next to the profile bar) and at the top of the settings
  panel. A shortcut action `mode.set` (Solo / Casual / Nuzlocke) so a hotkey or voice command can switch.
- 🎯 `/status` gets a **new** field `overlay_mode` (added, nothing renamed) so the queuer can see it.
- 🎯 Switching mode remounts the overlay (the same path a mapper reload takes), so no half-switched state.

### 3.2 What gets mounted

```
main.ts render
  └─ ModeHost (core/modes/ModeHost.ts)        ← new, picks by overlay_mode
       ├─ solo     → module.overlay            (exactly today's tree, no wrapper element)
       ├─ casual   → module.modes?.casual   ?? CasualContainer(module.overlay)
       └─ nuzlocke → module.modes?.nuzlocke ?? NuzlockeContainer(module.overlay)
```

- 🎯 **Solo renders exactly what it renders today**: no extra wrapper element, no new class. The parity harness's
  layout oracle compares every element, so Solo must stay byte-identical. That is the Phase 1 acceptance test.
- 🎯 Phase 1 `CasualContainer` / `NuzlockeContainer` mount the same `module.overlay` inside
  `<div class="stp-mode stp-mode-casual">` (or `-nuzlocke`), and `provide("overlayMode", mode)`. That gives a CSS
  hook and a way for code to ask which mode it is in, without copying any overlay code.
- 🎯 `GameModule` gains an optional `modes?: { casual?: Component; nuzlocke?: Component }`. Unset, the generic
  container is used. Every module answers it in the same change (AGENTS: every generation changes together).
- 🎯 gen6/gen7 get the container too; it costs nothing because it is generic.

### 3.3 Mode capabilities (the safety switch)

One table, `core/modes/capabilities.ts`, says what each mode is allowed to do. The overlays and shared code check it
at the few places that cause side effects, instead of sprinkling `if (mode === …)`.

| Capability | Solo | Casual | Nuzlocke |
|---|---|---|---|
| `starterWrite` (rewrite the lead into the Solo Pokémon) | on | **off** | **off** |
| `romPatchWrites` (catch rate, encounter flags, RNG trips) | on | off | off |
| `splitFiles` (CSV, `finishes/`, run counters) | on | off | off |
| `chapterMarkers` (OBS) and `shuckieBookmarks` | on | off | 🎯 own markers later (deaths) |
| `profileTracking`, `boxFinishedRun` | on | off | off |
| `runTimer` (the 4x timer and its auto start) | on | off | off |

These are **off from Phase 1 on** in Casual and Nuzlocke, even though the screen is otherwise a
copy of Solo. Otherwise loading a casual save in Casual mode would overwrite its party lead and write split files
and markers into the production folders. **Decided by Scott, 2026-12-06: off from the start.**

Where the checks go: each generation's starter-write entry point, `core/persistence/splitFiles.ts`,
`core/logic/obs.ts`, the Shuckie bookmark helper, `core/profile/tracker.ts` and `core/box/party.ts`. A small number of
call sites, all already shared or one-per-generation.

### 3.4 Settings per mode

- 🎯 Solo keeps every existing key where it is.
- 🎯 Casual and Nuzlocke layout preferences go in new sections, `casual` and `nuzlocke`, each with a sub-object per
  generation where a setting is generation-specific (`casual.gen4.right_panel`, say). Shared looks (background
  texture, colours) are read from the Solo settings until a mode has its own.
- 🎯 Nuzlocke run data is **not** a setting; it is its own file (§6.6).

## 4. Game-state signals: what the mappers give us

Casual and Nuzlocke change the screen by **context**: in battle, on a route, in a Mart, in a Pokémon Center, in the
party menu / summary. This is what the mappers Scott uses expose today (checked in
`C:\Users\scott\AppData\Roaming\PokeAByte\Mappers`, 2026-12-06):

Mappers: gen1 `DEPRECATED/gen1`, gen2 `DEPRECATED/gen2`, gen3 `ST/gen3/*_ne`, gen4 `ST/gen4/*_ne`,
gen5 `STANDARD/gen5`, gen6/7 `STANDARD/gen6|gen7`.

| Signal | Gen 1 (RBY) | Gen 2 (GSC) | Gen 3 (E, FRLG) | Gen 4 (DP, Pt, HGSS) | Gen 5 (BW, B2W2) | Gen 6/7 |
|---|---|---|---|---|---|---|
| Current map | ✅ `overworld.map` (named, interiors included: "Viridian City - Mart") | ✅ `mapGroup` + `mapNumber` (exact map); `mapName` is only the town | ✅ `overworld.mapName` (decomp names: `OLDALE_TOWN - MART`, `... - POKEMON_CENTER_1F`) | ✅ `map_index`; `map_name` is vague ("Jubilife City - Map 3") | ✅ `map_index`; `map_name` is the location ("Route 1"), interiors take the town's name | ✅ `map_index`, `map_name` |
| X / Y | ✅ | ✅ | ❌ none | ✅ | ✅ (+ z) | ❓ |
| Surfing | ✅ address 0xD700 is in the mapper as unnamed `backport.prop_1` (wWalkBikeSurfState); needs a name | ✅ `screen.vRamState.surfing` | ✅ `overworld.walkRunState` (gPlayerAvatar flags; the surf bit isn't in its reference list yet) | ❌ | ❌ | ❌ |
| Next to water | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |
| Wild table in memory | ✅ walking (`overworld.encounters.common/uncommon/rare`) | ❌ | ❌ | DP: all methods ✅; Pt: surf + rods only; HGSS: walking only | ✅ all methods (grass, dark grass, shaking, surf, bubbles, fishing) | ❌ |
| In battle | ✅ `battle.type` | ✅ `battle.mode` / `battle.type` | ✅ `battle.type.is_battle` | ✅ `meta.state` | ✅ `meta.state` | ✅ `meta.state` |
| Active battler (party slot) | ✅ `battle.yourPokemon.partyPos` | ✅ `battle.yourPokemon.partyPos` | ✅ `battle.yourPokemon.partyPos` | ✅ `battle.player.party_position` | ✅ `battle.player.party_position` | ✅ `battle.player.party_position` |
| Active battler's stat stages | ✅ (solo overlay already shows them) | ✅ | ✅ | ✅ | ✅ | ✅ |
| Party (all six) | ✅ | ✅ | ✅ | ✅ | ✅ (decrypted) | ✅ |
| Personality value | — (no PV in gens 1–2) | — | ✅ | ✅ | ✅ | ✅ |
| Bag / inventory | ✅ `player.items` | ✅ items, balls, key items, TM/HM flags | ✅ all pockets | ✅ all pockets | ✅ all pockets | ❓ |
| Mart's stock | ✅ `pokemart.items` | ❌ | ❌ | ❌ | ❌ | ❌ |
| Badges | ✅ | ✅ (16) | ✅ | ✅ | ✅ | ✅ |
| Menu open | ~ `screen.menu.currentItem`, `wTextBoxID` | ~ menu cursors incl. `wPartyMenuCursor` | ✅ `pointers.callback2` names "Party Menu", "Bag", "PC", "Mart Menu Opening"; `screen.menu.partyMenu` | ~ `screen.menu.scene` (bottom screen) | ❌ | ✅ `options.menu_open` |
| Summary screen open + which Pokémon | ❌ | ❌ | ❌ (needs the summary callback and its mon index) | ❌ | ❌ | ❌ |
| PC box contents | ✅ current box (`pc.pokemonStorage.currentBox`, with DVs) | ❌ (lives in cartridge SRAM) | ❌ | ❌ | ❌ | ❌ |
| Battle style (Set/Shift) | ✅ `options.battleStyle` | ✅ | ✅ | ❓ | ✅ `options.battle_style` | ✅ |

### 4.1 What's missing, and how to fill it

**Mart and Pokémon Center.** Work these out from the map, not from a mapper flag:
- gen1 and gen3: the map names already say "Mart" / "POKEMON_CENTER_1F" (also catch department stores: Celadon,
  Lilycove, Goldenrod, Veilstone).
- gen2: a table from `mapGroup`/`mapNumber` to kind, generated from pokecrystal/pokegold `maps.asm` names
  (`VioletPokecenter1F`, `VioletMart`).
- gen4: a table from `map_index` to kind and location, generated from the pokeplatinum / pokeheartgold map headers
  (D/P from pokediamond on the Mac; D/P map ids differ from Platinum's).
- gen5: a `map_index` (zone id) table by hand or from a community zone list; there is no decomp yet.
- gen6/7: from `map_name` where it's specific enough, else a zone table.

These tables live in the overlay (`games/genN/data/mapKinds.json`), generated by a script under `tools/modes/`.

**Encounter tables.** Use **data_objects** (`A:\Programs\data_objects\encounters\<game>.js`, plus
`<game>_by_pokemon.js`) as the source for every game. It has every method (walk, surf, each rod, headbutt, rock smash,
gifts, statics, swarms, time of day) with level ranges and percentages, keyed by Bulbapedia location name. The live
tables in memory are partial (above), so they become a check, not the source. A per-game **map → location** table
maps the mapper's map to the data_objects location ("ROUTE_101" → "Route 101"; gen4/5 by `map_index`). A sync script
copies the slices the overlay needs into `core/data/encounters/<game>.json`.

**Surfing.** Name the gen1 property (`overworld.walkBikeSurfState`, 0xD700), add the surf bit to gen3's
`walkRunState` reference, and add gPlayerAvatar-style state to gen4 (ST mapper) and gen5 (STANDARD mapper).
Fallback where it's missing: show the Surf table under the walking one whenever the map has one.

**Next to water (fishing).** No mapper has this. Two ways:
1. 🎯 (recommended, later) Export each map's tile behaviour grid from the decomps with the pokemap pipelines
   (`K:\Programs\pokemap`, gens 1–4) and check the four tiles around the player's X/Y. Gen3's mapper has no X/Y yet,
   so it needs those added. Gen5 has no decomp, so no grid.
2. 🎯 (first version) In Casual, show fishing rows collapsed under the main table only when the bag holds a rod and
   the map has a fishing table. In a Nuzlocke, always list them, because they count for the route's encounter.

**Summary screen and which Pokémon it shows.** Mapper additions:
- gen1: the status-screen flag and `wWhichPokemon`; gen2: the summary-screen state and `wCurPartyMon`.
- gen3: the summary screen's `callback2` address in the callback reference, plus `sMonSummaryScreen->curMonIndex`.
- gen4: the party / summary scene ids and the cursor slot.
- gen5: a menu state and cursor slot (needs RAM research, no decomp).
- Fallback until then: party menu open (where known) shows the lead's movepool; the summary case comes when the
  property exists.

**PC box.** Mapper additions for the current box index and its 30 slots:
- gen2: SRAM box (❓ whether PokeAByte reads Game Boy SRAM; check before planning on it).
- gen3 (ST): through `gPokemonStoragePtr`; Scott's ROMs have encryption disabled, so slots read plainly.
- gen4 (ST): the box data in the save block; again unencrypted on Scott's ROMs.
- gen5 (STANDARD): encrypted, so the mapper's JavaScript decrypts each slot as it does `decrypted_mon_0`.
- gen6/7: later.

**Mapper rules (unchanged):** gen3/gen4 edits go in the `ST` mappers, gen5+ in `STANDARD`. gen1/gen2 use upstream
`DEPRECATED` mappers, so edits there are local only and a PokeAByte mapper update erases them (as with gen2's
`events.key_events` today). Never push to the mappers repo or open a PR on it; tell Scott after each local mapper edit.

## 5. Casual mode

### 5.1 Left column (replaces the timer, the solo art and the solo stats)

From top to bottom:
1. **Badge case** where the timer box is today (gen1's top-left cutout, etc.), styled like the timer area. Reuses
   `BadgeRow`. No 4x timer.
2. **Lead Pokémon** (party slot 1 in the overworld; the Pokémon out in battle): art, background texture, Poké Ball
   floor, types, styled like the solo Pokémon now. Reuses `SpeciesArt`, `TypeBadges`, `backgroundTexture.ts` and the
   per-species style files, so a species looks the same as in Solo.
3. **Party cards** in the space below: one card per party member, the cards growing or shrinking to fit 1–6. Each card:
   art (or the box icon), name, level, HP bar, status, held item. Fed by `boxParty` (already reads all six in every
   generation).

### 5.2 Centre (gen 3 and later)

The ability / held item / move list area shows the **active Pokémon**: the lead in the overworld, the battler in
battle. Gen1 has no centre area; gen2 has a held-item line only.

### 5.3 In battle

- Right: the enemy team, as in Solo (`EnemyTeamPanel`, almost no change).
- Left: the party, with the active Pokémon marked, and that Pokémon's stats and stat-stage badges (reuse
  `StatTiles`, the stage badges, `PopupBox` for accuracy/evasion). Swapping Pokémon follows
  `battle.*.party_position`.

### 5.4 Right panel by context

One resolver decides what the right panel shows, highest priority first:

| Context | Right panel shows |
|---|---|
| Battle | Enemy team |
| Summary screen open (when the signal exists) | That Pokémon's movepool |
| Party menu open | Lead's movepool |
| In a Mart | The bag (every pocket, with counts). Gen1 can add the shop's stock. |
| In a Pokémon Center | The current PC box: species, level, nature, IVs (DVs in gens 1–2) |
| On a map with wild encounters (route, cave, surfing) | The encounter table for this map: species, level range, % |
| Anywhere else | Lead's movepool |

- The operator can still pin a panel by hand (the existing preference model: Automatic follows the context).
- Menus and map changes flicker for a frame (`steadyHeldItem` exists for the same reason), so the resolver waits
  ~300–500 ms before changing panels.
- The movepool for any species needs each generation's `movepoolView` to take a species argument. Today it is a
  computed tied to the solo species inside the lifted overlays, so pulling it out is its own small change per
  generation (a Phase 6-style slice).
- Fishing: §4.1.

## 6. Nuzlocke mode

Same layout as Casual, with these changes.

### 6.1 Top-left box (instead of the badge case or the timer)

- Attempt number, deaths this attempt, current level cap, Pokémon caught. (Badges move into a slimmer row, or into
  the box; Scott to decide when he designs it.)

### 6.2 Deaths

- A party member whose HP hits 0 is **dead**: its art fades, the death counter goes up, and it's flagged dead.
- Gen 3+: tracked by **personality value**, so the flag follows it into the PC, back out, through evolution and
  when the party is reordered.
- Gens 1–2 have no personality value: track by OT ID + DVs (DVs never change; two of your own catches matching is
  about 1 in 65,536), falling back to the nickname to break a tie.
- Caveats to handle: HP 0 during a wipe, Pokémon fainting outside battle (poison in gens 1–4), an HP flicker when a
  battle ends (don't count a death until HP 0 holds for a moment), and resets (a reset must never count a death; reuse
  `confirmReset` from `core/logic/resetGuard.ts`, ARCHITECTURE §9).
- A dead Pokémon shows faded with a mark everywhere it appears: party cards, PC box rows, the lead slot.

### 6.3 Routes and catches

- On a map with wild encounters, the encounter table shows whether this **area's encounter is used**:
  - not used yet: the plain list (Scott suggested showing it on the left; the right panel is the natural place in the
    current layout, to be settled when he designs it);
  - caught: the caught species highlighted, every other species crossed out;
  - used but missed (fled, KO'd, failed catch): every species crossed out, marked "missed".
- How a catch is detected: a wild battle starts on map M (the first one there is the area's encounter), and it ends
  with the battle outcome "caught" or the party/PC gaining a Pokémon with a new personality value. The area is keyed by
  the data_objects location, so the floors of one cave can count as one area if Scott's rules say so.
- Towns with water or fishing spots are areas too: in a Nuzlocke the encounter table shows in towns when it has
  entries (Scott's request).
- Party menu shows the active Pokémon's movepool; the summary screen shows that Pokémon's (same as Casual).

### 6.4 Level caps

- Rule: the cap is the highest level on the next major trainer's team (gym leaders, Elite Four, champion; optional
  rivals and evil-team bosses).
- Data: one file per generation, `games/genN/data/levelCaps.json`:

```json
{
  "Platinum": [
    { "trainer": "Leader Roark", "trainer_ids": [246], "level": 14, "kind": "gym" },
    { "trainer": "Leader Gardenia", "trainer_ids": [247], "level": 22, "kind": "gym" }
  ]
}
```

  `trainer` uses the same names as the split lists (`autosplitter.js` "Simple Splits"), so "beaten" is detected by the
  same win logic the splits use. `level` is generated by a script from the overlay's own trainer tables (which have
  been checked against the decomps), not typed by hand. Black 2/White 2 have no trainer table, so their levels are
  entered by hand.
- Which cap is current: the first entry not yet beaten in this attempt. After a reload it is rebuilt from the badge
  count plus the saved attempt file.
- A party member over the cap gets a warning colour on its card.

Draft caps from the web (aces of gyms, Elite Four, champion), to be checked against the trainer tables by the script.
Source: nuzlockeuniversity.ca "Hardcore Nuzlocke Level Caps by Generation".

| Game | Gyms 1–8 | Elite Four | Champion |
|---|---|---|---|
| Red/Blue | 14, 21, 24, 29, 43, 43, 47, 50 | 56, 58, 60, 62 | 65 |
| Yellow | 12, 21, 28, 32, 50, 50, 54, 55 | 56, 58, 60, 62 | 65 |
| Gold/Silver, Crystal | 9, 16, 20, 25, 30, 35, 31, 40 | 42, 44, 46, 47 | 50 (Kanto gyms 39–58, Red 81) |
| Emerald | 15, 19, 24, 29, 31, 33, 42, 46 | 49, 51, 53, 55 | 58 |
| FireRed/LeafGreen | 14, 21, 24, 29, 43, 43, 47, 50 | 54, 56, 58, 60 | 63 |
| Diamond/Pearl | 14, 22, 30, 30, 36, 39, 42, 49 | 57, 59, 61, 63 | 66 |
| Platinum | 14, 22, 26, 32, 37, 41, 44, 50 | 53, 55, 57, 59 | 62 |
| HeartGold/SoulSilver | 13, 17, 19, 25, 31, 35, 34, 41 | 42, 44, 46, 47 | 50 (Kanto gyms 50–60, Red 88) |
| Black/White | 14, 20, 23, 27, 31, 35, 39, 43 | 50 | N 52, Ghetsis 54 |
| Black 2/White 2 | 13, 18, 24, 30, 33, 39, 48, 51 | 58 | 59 |
| X/Y | 12, 25, 32, 34, 37, 42, 48, 59 | 65 | 68 |
| Omega Ruby/Alpha Sapphire | 14, 16, 21, 28, 30, 35, 45, 46 | 52, 53, 54, 55 | 59 |
| Sun/Moon, Ultra Sun/Ultra Moon | ❓ the source has no Sun/Moon list and marks its USUM list as unchecked | | |

Where a game lets the player choose the gym order, the page picks one (Crystal's Pryce at 31 after Jasmine at 35),
so the data file keeps the game's usual order and the "next cap" is the lowest unbeaten one where order is free
(Kanto in gen 2/HGSS).

### 6.5 Type-restricted Nuzlocke planner

- Setting: "Type restriction: Ground" (or none). Optional second type for dual-type runs.
- In the centre UI area: every Pokémon obtainable in this game with that type (or that evolves into it), with where
  and how (walk, surf, rod, gift, static, trade), its level range, and the encounter %. Sorted by when the player can
  first reach it (lowest encounter level as the first proxy; a per-game area order file later if that's not good
  enough). Areas whose encounter is already used are crossed out, and caught species are ticked.
- Data: data_objects `encounters/<game>_by_pokemon.js` plus the game's pokédex types and evolution data, already in
  the overlay.

### 6.6 Nuzlocke run file

`<userData>/stp-overlay/data/nuzlocke/<game>/<attempt-id>.json`, one per attempt:

```json
{
  "format": 1, "game": "Platinum", "attempt": 3, "started": "2026-12-06T05:00:00Z",
  "rules": { "dupes_clause": true, "shiny_clause": true, "gifts_count": false, "type": null, "level_caps": "gyms+e4" },
  "areas": { "Route 201": { "species": "Starly", "outcome": "caught", "key": "pv:1234567" } },
  "mons": { "pv:1234567": { "species": "Staravia", "nickname": "Bird", "area": "Route 201", "caught_level": 3,
             "status": "dead", "died_level": 21, "died_to": "Leader Gardenia's Roserade", "died_at": "..." } },
  "beaten": ["Leader Roark"]
}
```

- Fields are only ever added (same rule as `.stpmon` box files).
- "New attempt" starts a new file and bumps the attempt number. A new save file on the same game (the existing
  new-game detection) offers it automatically.

### 6.7 More Nuzlocke ideas (Scott asked for suggestions)

Ordered by how much I'd expect viewers to enjoy them for the effort:
1. **Graveyard**: a panel listing the dead with where they were caught, the level they died at and what killed them.
   Good for an end-of-run screen.
2. **Next boss preview**: in a town, the next cap trainer's team (the existing Trainers preview), so the player can plan.
3. **Dupes clause help**: encounter tables mark species (and evolution lines) already caught, so the player knows which
   encounters would be rerolled.
4. **Death markers**: an OBS chapter marker and Super Shuckie bookmark per death, so the editor finds every death in
   the replay. Fits the existing marker pipeline.
5. **Over-cap and rule warnings**: a card glows when a Pokémon passes the cap; a warning if the battle style is Shift
   when the rules say Set (the mappers expose it), or a bag item count drops during a battle (item ban).
6. **Attempt history**: each attempt's badges, deaths and where it ended, on the start screen.
7. **Wipe detection**: all party HP 0 (or a whiteout) ends the attempt and offers "New attempt".
8. **Box the survivors**: at the end of a run, offer the survivors to the Pokémon box (`.stpmon`), reusing the Box.

## 7. Reuse map

| Need | Reuse |
|---|---|
| Party cards, PC rows | `GameModule.boxParty` readers and `BoxPokemon`; `BoxIcon.vue` for small icons |
| Lead art | `SpeciesArt`, per-species style files, `backgroundTexture.ts`, `TypeBadges` |
| Badges | `BadgeRow` |
| Active battler stats | `StatTiles`, stage badges, `PopupBox` |
| Enemy team | `EnemyTeamPanel` + each `enemyPanel.ts` |
| Movepool | `Movepool.vue` + each generation's `movepoolView` (needs a species argument) |
| Panel choice | `rightPanelMode.ts` model (new kinds: Encounters, Bag, PC Box) |
| Reset safety | `core/logic/resetGuard.ts` |
| Next-boss preview | `core/logic/trainerPreview.ts` |
| New code | `core/modes/` (host, capabilities, context resolver, layouts), `games/genN/modeSignals.ts` (each generation's signal reader), `games/genN/data/mapKinds.json`, `levelCaps.json`, `core/data/encounters/` |

Why not build Casual/Nuzlocke inside the lifted `Overlay.vue` files: they are 7k–10k lines and being broken up. Adding
mode branches to each would grow them and fight Phase 6. Instead the new layouts are small components (like the gen6
overlay) that read the same canonical view, and they borrow the solo overlay's enemy panel and movepool through the
shared pieces above.

## 8. Rules that apply

- Every generation (1–5, and 6/7 where the data exists) and every game inside each changes in the same piece of work;
  a generation that can't be done yet goes in the report and in `docs/game-support-gaps.md`.
- No renamed CSS classes, element ids, saved keys, `/status` fields, split columns or marker names. New ones only.
- Solo must stay identical: harness run per generation after Phase 1.
- Game quirks stay: encounter percentages, time-of-day tables and swarm rules come from the game data, not tidied.

## 9. Phases

Each phase is its own change, left uncommitted for Scott to test and commit before the next starts.

| Phase | What | How it's checked |
|---|---|---|
| **1. Mode container** | `overlay_mode` setting, picker on the start screen and settings panel, `mode.set` shortcut, `/status` field, `ModeHost`, generic Casual/Nuzlocke containers showing the Solo overlay, capability table with its checks at the side-effect sites | `npm run typecheck`, `parity:drift`; the harness for gens 1–5 in Solo shows no difference; one fixture per generation replayed in Casual writes no splits, markers, bookmarks or starter writes |
| **2. Signals** | `games/genN/modeSignals.ts` per generation and the context resolver; a dev readout in the settings panel ("context: Mart, map: Jubilife City Mart"); local mapper additions listed in §4.1, reported to Scott | Replay real runs through `tools/markers/memlog.cjs` and check each context switches when it should |
| **3. Data** | Encounter sync from data_objects; map → location and map → kind tables; `levelCaps.json` generated from the trainer tables | A self-test: every map in each game's encounter data resolves, every cap trainer exists in the trainer table |
| **4. Casual layout** | Badge case, lead, party cards, centre active-Pokémon area, battle layout, right panel by context, movepool for any species | Harness captures in each context, per generation; Scott's visual direction |
| **5. Nuzlocke core** | Run file, attempts, deaths and fade, dead flag following the Pokémon, route status, catches, level cap box | Replays with a faint, a catch, a deposit/withdraw and a reset; reset never counts a death |
| **6. Nuzlocke extras** | Type planner, then the §6.7 ideas Scott picks | Per feature |

## 10. Open questions

- ❓ Does PokeAByte read Game Boy cartridge SRAM (needed for gen2's PC box)?
- ❓ Exact RAM for the summary screen's Pokémon in gens 4–5 and the gen5 menu state.
- ❓ Sun/Moon and USUM level caps and trial captains: which count as caps.
- ❓ Whether a cave's floors count as one Nuzlocke area (a rules choice; data_objects names floors separately).
- 🎯 Scott's visual design for the Casual and Nuzlocke left column and the top-left box.
