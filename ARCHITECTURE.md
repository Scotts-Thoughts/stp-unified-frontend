# Architecture

This is the map of the codebase: what lives where, how the pieces connect, and the rules that hold everywhere.
It describes things that change rarely. For the history of how the code got here, see
`docs/IMPLEMENTATION_PLAN.md` (§13 below says which parts of it are still live).

Names are given as symbols and paths so you can search for them. Sections are numbered so `AGENTS.md` can point at them.

**Reading one section.** Run `grep -n '^## ' ARCHITECTURE.md` to get each section's starting line, then read
only that range.

**Keep it current.** This file is the shared memory for agents on every machine. When you learn something lasting,
add it to the matching section, keeping it short.

- If the fact is specific to one machine, say which machine.
- If a new section is needed, add it at the end, so the existing numbers `AGENTS.md` points at stay the same.

## 1. Bird's-eye view

The STP overlay is one Electron app that draws a stream overlay for Scott's Thoughts Pokémon runs. It covers
five generations: gen1 (Yellow, Red & Blue), gen2 (Crystal, Gold & Silver), gen3 (Emerald, FireRed & LeafGreen),
gen4 (Platinum, Diamond & Pearl, HeartGold & SoulSilver) and gen5 (Black, White, Black 2, White 2). A first pass of
the 3DS games was added 2026-11-26: gen6 (X/Y, Omega Ruby/Alpha Sapphire) and gen7 (Sun/Moon, Ultra Sun/Ultra
Moon), two modules that share one new overlay (§4, "The 3DS overlay").

It reads live game memory from a memory tool: PokeAByte by default, or GameHook. The memory tool exposes a
*mapper*, a tree of named game properties such as party, enemy and bag. The overlay:

- picks the generation that matches the loaded mapper;
- renders that generation's overlay;
- writes split CSVs;
- sends chapter markers to OBS and bookmarks to Super Shuckie;
- answers a recording queuer over a local HTTP control server.

The code came from five separate legacy apps, one per generation. **gen1 has been refactored** into small Vue
components and Pinia stores. **gen2–5 are "lifted"**: each is its legacy app's giant component, brought in
verbatim with only the plumbing swapped. Breaking the lifted overlays up is the current long-running job
(Phase 6, §5).

Correctness is measured, not eyeballed. The **parity harness** (§12) replays a recorded game session into the
app and compares nine things against a baseline: pixels, layout, split files, saved state, writes, markers,
and more. A refactor is done when the harness shows no difference.

## 2. Code map

```
src/main/         Electron main process (Node). Window, file IPC, control server, shortcuts, cutter mode.
src/preload/      index.js defines window.api, the renderer's entire view of main. Types: src/renderer/index.d.ts
src/shared/       Pure TS used by both sides: user-state file format, split/replay bookmark formats.
src/renderer/
  main.ts         The shell: boot, mapper client, game detection, module load/unload. See §3.
  core/           Shared by every generation. Never imports games/ (§10).
  games/          registry.ts, profiles.ts, and one folder per generation (gen1..gen5).
  packages/       gameHookMapperClient.ts: the one memory-tool client (PokeAByte or GameHook).
  components/ stores/ logic/ autosplitter/ methods/ utils/ data/
                  gen1's own code, despite the generic names (§4). Exception: components/GameSelect.vue
                  is the shared box-art screen shown before a mapper loads.
  public/images/  Image pool: gen1 at the root, others under images/genN/. Lossless WebP.
  fonts/
tools/            Dev tooling, not shipped. See §12 and §13.
docs/             Reference docs. See §13.
```

### src/main

- `index.ts`: window creation, first-launch legacy imports, IPC registration, control server, then the shortcut
  IPC (after the window, which it sends presses to). The window has `backgroundThrottling: false`: OBS
  captures it while it may be covered or minimised, and a throttled window stops `requestAnimationFrame`.
  - **Window size.** The page always lays out at 1920x1080 CSS px; main sets the Chromium zoom factor to
    `min(contentWidth/1920, contentHeight/1080)` on every `resize` (`fitZoom`), so every generation scales,
    gen3 included (it has no `scaleToFit`). The user can resize the window; it is held to 16:9 content, and its
    minimum is 480x270 content, because Chromium won't zoom below 0.25.
  - Trap: on Windows, Electron 37's `setAspectRatio` holds the *outer* window (title bar included) to the
    ratio, ignores `extraSize`, and resizes the window as soon as it's called. So the ratio passed is the
    window's own outer ratio at a 16:9-content size, and `resized` (end of a user drag) snaps the height back
    to 16:9. Programmatic `setSize`/`setContentSize` (the harness) bypass all of it.
  - Trap: zoom is shared per host. In `npm run dev` the Keyboard Shortcuts window (same `localhost` origin)
    takes the overlay's zoom; in a packaged build each `file://` page keeps its own.
- `paths.ts`: `appRoot()`, `splitsRoot()`, `userDataRoot()`, etc. `resolveInside()` guards every IPC path.
- `ipc.ts`: all file IPC. Writes to `storage/` and source files are refused in a packaged build.
- `control-server.ts`: `ControlServer` on `127.0.0.1:30159` (`STP_CONTROL_PORT` overrides it).
  - A request whose `Sec-Fetch-Site` header is `cross-site` gets a 403 (2026-10-29): that header is what a
    browser puts on a request a web page makes to 127.0.0.1, and such a page could otherwise quit the overlay
    or point `/load-split-file` at any file. The queuer (Node) sends no such header, and a page served from
    localhost is same-site, so neither is touched. Don't drop the check to make a browser client work; serve
    that client from localhost instead.
  - A request whose `Host` header is not `127.0.0.1`, `localhost` or `[::1]` with the server's port also gets a
    403, and no `Access-Control-Allow-Origin` is sent (2026-11-11). This closes DNS rebinding, where a web page
    points its own domain at 127.0.0.1 and the browser stops marking the request cross-site. A client must ask
    for `http://127.0.0.1:30159` (or `localhost`), not a machine name or LAN address.
  - `/quit`, `/reload` and `/load-split-file` are answered in main.
  - Every other route is forwarded to the renderer (`control-request` / `control-reply`, 5 s timeout).
- `hotkeys.ts`: keyboard shortcuts and the Keyboard Shortcuts window (§4 "Shortcuts").
  - Watches every key press through the `uiohook-napi` keyboard hook (an npm package with prebuilt native files;
    not on Linux), matches it exactly against the accelerators the overlay sends (`hotkeys:set`) and sends each
    match back (`hotkeys:pressed`). The hook starts the first time something is bound. It is `require`d inside a
    try, so a broken native file costs the shortcuts, not the app; it then logs one `[hotkeys]` line.
  - A key-down of a key already down is an auto-repeat and is ignored, so a held key fires once (a key silent for
    1 s counts as released, in case a key-up was missed).
  - Opens the window (`shortcuts.html`, a second renderer page) and relays between it and the overlay: the
    catalog one way (with the keys main can't listen for added), edits the other.
  - `hotkeys:suspend`/`resume` stop presses running actions while the window records a key.
  - A reload of the overlay page (`did-navigate`) drops its bindings; closing the overlay closes the window.
- `timer-frame-server.ts`: serves `timer-frame.html`, the clock page, on `127.0.0.1:30160` (§8). The page and
  its two fonts are bundled with the main process (`?raw` and electron-vite's `?asset` imports). `STP_TIMER_FRAME=off`
  skips it; the URL reaches the renderer as `--timer-frame-url=` (`window.api.timerFrameUrl`).
- `importLegacy.ts`, `leveldb.ts`, `localStorageImport.ts`: the one-time seeding from the legacy apps' profiles.
- `splitComparison.ts`, `replayFile.ts`: read split comparisons from `.replay` bookmarks or legacy CSVs.
- `cutter.ts`: the air_cutter editor modes (`--cutter-*` flags), which replace the normal boot.
- `routerFetch.ts`, `routerClient.ts`: `router:get` asks the router's move-stats server (`127.0.0.1:30161`, §8)
  for `/status` or `/move-stats`. It runs here because the router sends no CORS headers on purpose. The preload
  calls it with a plain `ipcRenderer.invoke`, not the counted `invoke`, so a poll waiting on a router that isn't
  running never holds the harness's IPC barrier. `profiles:remove` deletes one profile file (only under
  `data/profiles/`).
- `updater/`: the self-updater, on only in a packaged Windows build. It checks GitHub releases at start-up, downloads
  only the files that changed, and swaps them in with `apply.ps1` while the app is closed. The replaced files stay
  in `<install>/updates/previous/` for one local rollback. Its window is `updates.html` (`core/updates/`), opened by
  the Updates button beside the Report button, which only shows when updating is on. Releases are made by
  `.github/workflows/release.yml` from a `vX.Y.Z` commit summary. Everything is in `docs/updates.md`. Traps:
  - Don't turn electron-builder's exe editing back on, or every update re-downloads the 197 MB exe.
  - The pool's hard-linked duplicates go stale when an image changes, so the swap deletes them.
- `report.ts`: the Report button's back end (`core/report/ReportButton.vue`, in the settings panel's and the start
  screen's top right). From window creation it keeps the last 5,000 log lines: the page's `console-message`s plus
  main's own console, wrapped so the output itself is unchanged (the harness compares console output). `report:capture`
  takes `webContents.capturePage()` (the window only, not the desktop) and freezes the log; `report:save` writes
  `<appRoot>/reports/<YYYY-MM-DD> <title>.zip` (report.txt, screenshot.png, screenshot-annotated.png if drawn on,
  console.log, and the whole user-data folder as `settings/`) with its own small zip writer, then shows it in the
  file manager. The renderer side flushes pending settings writes first and gets its facts from the shell
  (`core/report/context.ts`, registered in main.ts). Keyboard shortcuts are suspended while the report is open.
  The settings copy has its secrets blanked (`redactSecrets`): any JSON value under a key that looks like a
  password, token or secret (today the OBS WebSocket password, `obs_websocket_password`) is `<redacted>`,
  because a report is something the user sends to someone else.
- `screenshot.ts`: the **game screenshot**'s back end (2026-11-24). `screenshot:capture` re-draws the page at exactly
  1920x1080 through the DevTools protocol (`Page.captureScreenshot`, clip = 1920x1080 x zoom, scale = 1/devicePixelRatio),
  so the window's size and Windows display scaling don't matter; it falls back to `capturePage` (the window's own pixels) on error; `screenshot:save` writes `<appRoot>/screenshots/<name>.png` and puts it on the clipboard; `screenshot:reveal` opens that folder (creating it), for the settings panel's "Open Screenshots
  Folder" button. The name is the renderer's `screenshotName`: `YYYYMMDD-HHMMSS-<species>-<Finished Runs>-<H><MM><SS of the run clock>`
  (Scott's format, e.g. `20261124-213659-Yanmega-1-21334`). Trap: Electron 45's `clipboard` is the async W3C-style one (`write([new ClipboardItem(...)])`);
  `writeImage`/`readImage` are gone.
- `box.ts`: the **Pokémon box** (2026-12-05): Pokémon kept from runs, one `.stpmon` file each, and the Box window
  (`box.html`, `core/box/BoxWindow.vue`, its own window so it never shows on stream). Main is the only writer of
  `<userData>/data/box/` (format and rules in `src/shared/box.ts`): the Box window and the overlay both ask over `box:*`
  IPC and every change is broadcast as `box:changed`. "Import from party" is relayed to the overlay (`box:party-request`
  / `box:party-reply`, 5 s timeout), which reads the party through the active module's `boxParty` reader. A run's end
  calls `box:finished-run`, which boxes the Pokémon only when the window's switch is on (off by default, so the harness
  writes nothing). `zip.ts` is the zip writer (shared with `report.ts`) and reader ("Export all boxes" and its import).
  Format rule: `.stpmon` files are shared between users, so fields are only ever added; `normaliseBoxPokemon` keeps
  unknown fields so a file from a newer overlay survives an older one.
- `voice/`: **voice control** (2026-10-31). Say "Hey Rotom", then within 5 s a command ("show IVs" or "show DVs",
  "show EVs", "show regular stats", "show base stats", "reset right panel", "show splits"), and the overlay runs that
  setting's shortcut action. IVs, EVs and DVs are said as words ("eye-vees", "ee-vees", "dee-vees"), as the community
  says them. The pieces:
  - The microphone button sits left of the Report button (`core/voice/VoiceButton.vue`); its colour shows the state
    and its tooltip what it last did. On/off is the global key `voice_control`, off by default, so the harness never
    opens a microphone. The shell starts it at boot if it was left on (`startVoiceIfEnabled` in `main.ts`).
  - The overlay (`core/voice/voice.ts`) captures the mic with an AudioWorklet (from a Blob URL) at 16 kHz and sends
    ~100 ms chunks over `voice:audio`. A worker thread (`src/main/voice/worker.ts`, built as its own file through
    `?modulePath`) runs a **sherpa-onnx speech recognizer**: the npm `sherpa-onnx` WebAssembly build (no native files,
    works on the Mac), and the 20M streaming English model in `resources/voice/` (43 MB, Apache-2.0). It writes down
    what it hears; `findVoiceKeywords` in `src/shared/voiceCommands.ts` searches that text once it has stood still for
    0.5 s, or at the end of an utterance, and sends each thing found as a `heard` event. The text stays in the worker
    and is thrown away. About 5% of one core.
  - It runs actions through `runShortcutAction` (`core/shortcuts/engine.ts`): the first id in
    `core/voice/commands.ts` that the bound generation has and can do, so a command is exactly a key press.
    Nothing runs on the box-art screen. A command without the wake phrase just before it is ignored.
  - Adding a phrase: write its pattern from what the model really writes, not from the spelling, and add those
    spellings to `HEARD_EXAMPLES` in `tools/parity/voice-selftest.ts`. What it wrote for Scott: "eye-vees" is SHOW IVIES,
    IVIZ or IVISE; "ee-vees" is SHOWY VIZ, SHOWY VS or SHOW YEVIZ; "Rotom" is RHODOM, RHODEM or WROTE HIM. Spellings
    that could be two commands (SHOEVIZ, heard for both IVs and EVs) match nothing: a wrong command is worse than a
    missed one. The wake phrase can be loose, because on its own it changes nothing.
  - Why not the small keyword spotter (the first version, 5 MB, sherpa-onnx `createKws`)? It matches written word
    pieces, so no spelling could make it hear "eye-vees": it passed text-to-speech clips at 6/10 and never heard a real
    voice. Text-to-speech clips predict a real voice poorly, which is why the self-test also plays `scott-takes.wav`.
  - Run the recognizer as one continuous stream: a fresh stream per clip loses the opening words.
  - Restart the app after changing a pattern: a rebuild alone leaves the running app on the old ones.
  - One real voice has been tried (Scott, 2026-11-05: 8/10 IVs, 9/10 EVs, no wrong commands). "dee-vees" and other
    people's voices have not, so `show DVs` rests on text-to-speech clips only.
  - Checks: `npm run parity:voice` (self-test, after a build) and `tools/parity/voice-app.ts`. The second drives the
    real app with Chromium's fake microphone playing a fixture clip and checks that the Stats dropdown changes. (§12)

### src/renderer/core

| Folder | What it holds |
|---|---|
| `mapper/` | `MapperProfile` (plain data: path patterns, identity rule, read/write tables); `MapperAdapter.ts` (`buildCanonicalView`, `matchesPath`, `matchesIdentity`) |
| `game/` | `GameModule`, `Edition`, `ModuleManifest`, and `active.ts` (the active module and namespace) |
| `persistence/` | `userState.ts` (debounced JSON store), `styleSettings.ts` (layered style defaults), `splitFiles.ts` (serial queue over the splits IPC) |
| `stores/` | `useEmulatorStatsStore` (Super Shuckie poll), `useReplaySplitsStore` |
| `control/` | `registerControlServer`: turns forwarded requests into per-generation route calls and builds `/status` |
| `shortcuts/` | The shortcut engine (`bindShortcuts`), the action builders, accelerator spelling, the shell's binder (`Shortcuts.vue`) and the Keyboard Shortcuts window (`ShortcutsMenu.vue`). §4 "Shortcuts" |
| `overlay/` | Mixins shared by the lifted gen2–5 overlays (§5), `LiveText`, and `ClockFrame` (the clock in its own process, below). `overlay/player/`: on-stream player pieces used by all five generations (`FaultsBox`, `GameClock`, `StatTiles`, `ExpBar`, `BadgeRow`, `MoveList`, `PopupBox`, `SpeciesArt`, `TypeBadges`, `InfoRow`), each fed by `games/genN/playerPanel.ts`. `SpeciesArt` is the solo Pokémon's art `<img>` and its slider transform/outline filter (gens 2–5 hand it `overlayCommonMixin.species_art_look`); a new picture cross-fades in all five (the generation's `transition` name; the key is the picture's path unless `art-key` is given). At run end (`run_complete`) gens 2–5 hide the type badges and show the "gametime" box in their place: the last split's in-game time, `simple_data[7]` (`gametimeSplit`, h:mm from the mapper's `gameTime.*` in gens 2–3, `game_time.*` in gens 4–5). It is set at the final battle in Gen2, Emerald, HG/SS and gen5, at the Hall of Fame in FRLG (there it is the time the game prints: the `hall_of_fame_4` watch fires when the player picture appears, 192 frames before the print, and the clock keeps running, so the handler adds those frames); never in Platinum or D/P, whose Hall of Fame shows the time. `newRun` clears it. `TypeBadges` draws the type pictures from the generation's `typeBadgesLayout`; which types show stays the generation's rule (`typeBadges(vm)`, gen1's `get_type`). `InfoRow` is a caption and value pair (gens 4–5's Nature and Friendship/Total rows); gen2's Held Item and gen3's rows keep their markup, because gen3's captions sit apart from their values in the DOM. `MoveList` is the player's move list and its column headers: the generation's `moveListLayout` draws the plain rows its overlay's `player_move_list` computed once per change (`playerMoveList(vm)`; gen1 `move_set.vue`'s `move_list`). Headers are Title Case like the movepool's. A Struggle row replaces the moves when every move's PP is 0 (`core/logic/struggle.ts`; gen1 and gen3 keep their own copy of that rule): Normal type and the usual power maths in gen1, "???" icon and power 50 from gen2 on, because the engines skip STAB and the type chart for Struggle. `PopupBox` is one pop-up box (fade, frame, caption, value): accuracy, evasion, field/screens, repel, bonks, Vs. Seeker. Each generation's `popupBoxes` holds the captions (lowercase, no colon) and classes, and its `battle_popups` computed works out when each box shows and its value (stages signed with `formatStage`). A wrapper that hides several boxes stays in the overlay's markup. `StatTiles` draws an element tree that the generation's `statTiles(vm)` builds in one computed (`stat_tiles`), each value worked out once per change; a `key` on a node stands for a template `v-if` branch, so a mode switch makes new elements as before. In the Automatic (regular stats) mode, while the stats header reads "Level N" (not Base Stats or IVs), each generation adds an EV gauge node to every tile (`overlay/player/evGauge.ts`, fills and colours in `core/logic/evGauge.ts`, looks in `core/styles/player.css`, switch `show_ev_gauge`, gen1 `left_panel.stats.show_ev_gauge`). The big numbers (Automatic, Base Stats, gen1/gen3 averages) carry `stat_value_large`, one size in every mode (each `style.css`: 50 px, gen3 45 px, lifted 1 px to centre), so the number doesn't change size when the gauge comes and goes. The coloured tiles are background artwork, not elements, so each generation's `evGaugeLayout` holds the tiles' measured positions in the labels' coordinates: re-measure it from a harness capture if the artwork or the `stat_row`/`stat_column` positions move. gen5's cut corners need 16 px side padding instead of 6. Gen 1 and 2 count a stat as maxed at 63,002 stat experience (the first value with the last stat point, pokered `CalcStat`). `ExpBar` owns the fill element and the level-up animation (`animate`, timed per generation); the generation's watchers decide when it moves, through `this.$refs.expBar.setWidth / setTransition / animate`, never the fill's `style`. The exp curves are `core/logic/expCurve.ts` (one copy for gens 1-5, both growth-rate spellings). `BadgeRow`'s fade (`badge-fade`) is `core/styles/player.css`, one rule for all five; the stats header's shared mode names are `statsHeaderNames` in `core/logic/statFormat.ts` (each generation's `statHeaders`). `FaultsBox` draws an element tree the generation describes as data, because the five trees differ and the layout oracle compares every element. The faults rule (`core/logic/faultMode.ts`) and the count's shrink at 3/4 digits are the same in all five; nothing else may set the count's font size. `backgroundTexture.ts`: the background texture's filter and transform for all five generations (gen1's `graphics.vue`, gen2–5 via `overlayCommonMixin.background_texture_style`). It draws the scale no smaller than what covers 1920×1080 once the X/Y offset and 3× the blur (a CSS blur fades the image's own border) are taken off; saved values are untouched. `textureLooks.ts`: each texture's default brightness/contrast/saturation/blur, keyed by image file because the generations name one picture differently (gen5 "Water" = gen3 "Dark Water"). A background whose four filters are all plain (100/100/100/0) gets its texture's look on load and reset (`apply_texture_look` in gen2–5, `applyTextureLook` in gen1's `useGameSpeciesData`), and when the texture is changed if the filters are plain or still the old texture's look. A hand-styled background is never changed. Edit a row there to change a texture's default in every generation. `steadyHeldItem.ts`: the Held Item text in gens 2–6 waits 500 ms before showing no item, because the reads go blank for a frame at battle ends (and in gen 5 at random), which flickered on stream; other changes show at once |
| `logic/` | Cross-generation helpers: OBS (`obs.ts`), Shuckie bookmarks, split comparison, enemy sprite scales, starter IVs, move reminder, battle mechanics (speed, accuracy, move power, OHKO; §4), and `healthTracker.ts`: the game-area box's colour in gens 2–5 (`hp_tracker_style`), first match of Pokérus (an infection, low nibble of `player.team.0.pokerus`; purple-pink), damaged in the overworld, status, else green. Gen 1 has no Pokérus and no tracker The tint is a `mix-blend-mode: color` layer masked by the whole SVG, so it also colours the box's black edge unless that edge is pure `#000` (colour on black stays black). Keep every game-area SVG's edge `#000` and its green rect on whole pixels inside the edge, never under it: gen3's Illustrator black `#231f20` showed as a dark red line beside the game screen when damaged (fixed 2026-12-08). |
| `window/` | `scaleToFit`, virtual keys |
| `report/` | The Report button and its drawing/details screens (teleported to `<body>`); the back end is `src/main/report.ts` (§2) |
| `screenshot/` | The game screenshot (2026-11-24): the camera button left of the microphone (settings panel only) and the `screenshot.game` shortcut every generation lists, which the button runs. It takes Super Shuckie's `GET /screenshot` (raw screens at console size, a DS's two stacked; docs/external-contracts.md §3), draws the overlay's own picture at 1920x1080, then each screen into its gameplay box with sharp pixels, covering what the overlay draws there, as OBS does. The boxes are `SCREEN_BOXES`, read off each generation's game-area SVG: Game Boy 1120x1008 at (400,36), GBA 1200x800 at (360,19), DS top 1024x768 at (448,19), the DS touch-screen box 420x315 at (1486,747), drawn in gens 4-5 when `second_screen_mode` (Right Panel Layout: Secondary Screen) is on. The overlay is re-drawn at 1920x1080 whatever the window's size (src/main/screenshot.ts), so it's sharp in a small window too. The file name comes from each generation's `screenshotFacts` (second argument of `screenshotAction`): the species on screen (`vm.starter` in gens 2-5, which follows evolutions in gens 3-5; gen1 `meta.currentSpecies`), the Finished Runs counter, and the run clock (Super Shuckie's when the Shuckie timer is on). After a finish the counter is already this finish's number and the clock has stopped at the finish time. Above the button a note shows where the file went or why it failed, for a few seconds. Back end `src/main/screenshot.ts` (§2) |
| `box/` | The Pokémon box (2026-12-05): the Box window (`BoxWindow.vue`, `box.css`: the settings panel's look around it, and inside the box Emerald's own PC graphics at the game's pixel positions, scaled by whole numbers; the wallpapers, hand cursor and arrows in `public/images/gen3/box/` were rendered from pokeemerald `graphics/pokemon_storage/`, and are referenced as inline `images/...` styles so Vite doesn't bundle them). Box slots and the party picker show `BoxIcon.vue` (`icon.ts`): the Pokémon HOME sprites Solodex uses, downloaded from PokeAPI `sprites/pokemon/other/home` (and `home/shiny`) at 128px into `public/images/box-icons/`, dex 1-649 plus the gen 4-5 forms with their own sprite; the side panel keeps the overlay art (`BoxArt.vue`), the Box button in the `.stp-top-buttons` row, and the overlay's side (`party.ts`: `setBoxContext` from main.ts, `boxFinishedRun` from gen1's `hooks.ts` and the `run_complete` watcher in `overlayCommonMixin`, skipped on test runs and while re-filming). Each generation's party reader is `games/genN/boxParty.ts` (`GameModule.boxParty`), built with `read.ts` (shininess, gender, HP DV rules) from raw mapper paths, not the canonical view; gens 4-5 share `ndsParty.ts`. Gen 5's gender and form come from the decrypted struct's byte 0x40 (`raw`), because the STANDARD mapper's `flags.genderless` reads the female bit. Gen 1-2 mappers have no OT names, so the OT name is the player's when the OT ID matches. "Start a run with this" is `startRun.ts`: main's box settings hold `next_run` ({id, keep_ot}); the overlay fills its own starter settings from that Pokémon (`GameModule.boxStart`, `games/genN/boxStart.ts`: species, then nature/gender/ability/Manual IVs, or Manual DVs in gens 1-2, which carry shininess and gender), so the existing starter write gives it the starter's level, moves, exp and stats. The starter writes then call in for what settings can't hold: gens 3-4 `boxRunPid` (keeps PID % 25, the low byte and bit 0, sets shininess under the starter's trainer ID) and `boxRunExtras` (nickname, OT), gen 5 `boxRunGen5Bytes` inside `write_byte_data` before re-encryption, gens 1-2 `boxRunExtras` after the Manual DV write. Pressing the button fills the loaded overlay at once (main broadcasts `box:changed` and focuses the overlay); the settings panel shows `BoxRunBanner.vue` above the Solo Pokemon group, whose Unload clears `next_run` and puts back the genes the fill replaced (`BoxStarterHooks.restore`; the snapshot is kept in localStorage `stp-box-run-previous` so a restart doesn't snapshot the boxed genes). Trap: the overlay's `game.properties` holds only its mapper profile's paths, which lack the trainer ID, secret ID, nickname and OT name, so `startRun.ts` reads and writes those as raw mapper paths (`BoxRunHost.prop`, `mapper.get`), like the party readers. While a custom starter is loaded and the Solo Pokémon is its species or another member of its evolution family (the starter follows the Pokémon when it evolves; `sameFamily` in `shiny/species.ts`), the overlay's look (background, art position/scale/flip/rotation/saturation, overlay colour, UI saturation, frame) belongs to that Pokémon, not the species: `boxStyle.ts` keeps it in the `.stpmon` (`overlay_style`, main's `box:set-style`), hooked into gens 2-5's `MyStorage` proxy for style keys (`boxStyleGet`/`boxStyleSet`; run counts, genes and evolution choices in the same value stay with the species) and gen 1's `useGameSpeciesData` load/reloadStyle/save (`boxStyleGen1Load`/`boxStyleGen1Save`). A family member (or evolution-mode key) with no boxed look yet shows its species' art position with the boxed look's colours, background and frame (`familyLook`, gens 2-5; gen 1 shows the species' look). It never reaches the shipped `games/genN/data/style/` files. Same generation only for now. Self-test: `npm run parity:box` |
| `shiny/` | Shiny species art (2026-12-06): when the Pokémon the solo art shows is shiny, `SpeciesArt` swaps the picture for a recolour in that game's shiny colours, in every generation with shinies (gens 2-5) with no change to the overlays. The engine (`recolor.ts`, `color.ts`, `palette.ts`), the colour tables (`palettes/<game>.json`: national dex -> [normal colour, shiny colour, pixel count] from the game's own sprites) and the per-species fixes (`overrides.json`, one file for stp-shiny's `overrides/<dex>.json`) are copied unchanged from Scott's stp-shiny project (`K:\Programs\stp-shiny`); change them there and copy them back. The species' HOME pairs (`palettes/home.json`, 1.2 MB, loaded on first use) are passed to `recolor()` as its guide: the art is matched to HOME's shaded colours, then each HOME pair is swapped for the nearest game pair, which stops a sprite's tiny colours (eye glints, white background of gen 2 sprites) taking over big parts of the art. Gen 2 stays the weakest (two colours per sprite), so some gen 2 species can still get a part wrong. `shinyArt.ts` picks the table from the edition name (Gold and Silver use `gold`, B2/W2 use `black-white`), recolours in a Web Worker (`recolor.worker.ts`, inlined as a blob, 0.5-2 s for a 1280 px picture) and keeps the last 8 results as blob URLs; until a recolour is ready the picture on screen stays, then the shiny one cross-fades in. `shinyParty.ts` reads shininess the Pokémon box's way (each generation's `boxParty` reader, through `box/party.ts` `boxSession()`) once a second while art is on screen and at once when the art's picture changes, and matches the party member to the art by the picture's file name. If no party member matches, a same-family member counts (`families.json`, name -> family root, from gen 5's dex), so with a shiny starter the Evolution setting's other family members show shiny too. In `recolor()` each HOME pair goes to the game pair with the closest colour change (normal and shiny cost plus the change vector), and the guided gain is scaled by 0.75 so big shifts don't over-saturate; stp-shiny's `npm run score -- --game <game>` measures any engine change against the official shiny art. Before the starter is received, a shiny custom starter loaded from the box (`boxRunStatus.mon`) counts. Traps: the party readers' `dex` can be 0 or null (gen 3's always is, the smoke fixtures' are 0), so the dex number falls back to `dexNumbers.json` (by name, from gen 5's dex). Base forms only: a form picture is recoloured with its base species' table. Gen 1 has no shinies; gens 6-7 have no party reader, so no shiny art yet. Official shiny colours first (2026-12-06): the overlay's art is the official artwork, so `shinyArt.ts` first tries `reference.ts` (in `reference.worker.ts`): PokeAPI's 475 px official normal and shiny artwork of the species (`public/images/shiny-reference/<dex>.webp`, `<dex>-shiny.webp`, dex 1-809, built by `tools/shiny/build-shiny-reference.py`) and moves the shiny's Lab change onto the 1280 px art by a joint bilateral upsample (each art pixel takes the change of the reference pixels near it whose normal colour is like its own, so line art and body don't bleed). It returns null when the art's silhouette overlaps the reference's under 90% (a different drawing), and only then does the recolour run. These are the official shiny colours, not each game's sprite colours. |
| `voice/` | Voice control: the microphone button, mic capture and the wake/command logic, and which shortcut action each command runs; the back end is `src/main/voice/` (§2) |
| `profile/` | Player profiles and move stats (spec `move-stats/spec.md` §4). `ProfileBar.vue` is the bar at the top of the start screen (`components/GameSelect.vue`): picture, switch/new/rename/delete, the router dot (green: recording the picked game; amber: another game; grey: not recording) and the "Move stats" button, which opens `MoveStatsScreen.vue` over the start screen. `tracker.ts` asks the router while a game is loaded: `main.ts` calls `startProfileTracking(bucket)` on mapper load and `stopProfileTracking()` on unload; each generation calls `setProfileSkip(() => test run or re-filming on)` in its mounted code and `onBattleEnded()` where it sees a battle end (gen1 `hooks.ts` and gens 4–5 on `meta.state` "From Battle", gen2 on `lowHealthAlarm` "Disabled", gen3 on `battleOutcome`); a 30 s poll is the backstop. `merge.ts` folds a reply into a profile (pure, tested by `npm run parity:profiles`). `buckets.ts` is the only file that knows games: a bucket is the edition's `game` ("Red and Blue"), and the router's single-version names map onto it. `counts.ts` adds counts and gives the luck labels |
| `styles/base.css` | The document reset only. Each generation's look is in `games/genN/style.css` |

### Dependencies

- **Every package in `package.json` is imported somewhere.** On 2026-10-29 six were not (`vite-plugin-electron`,
  `vite-plugin-electron-renderer`, `vite-plugin-static-copy`, `vite-plugin-vue-devtools`, `@vue/devtools`,
  `pinia-plugin-watch`) and were removed; `git grep` the name before adding one back. The build tool is
  `electron-vite`, not `vite-plugin-electron`.
- **`node-key-sender` is gone** (gen5's second-screen key, `send-virtual-key` in `ipc.ts`): a critical,
  unfixable command-injection advisory, no release since 2022, and it needed Java. The IPC channel stays and
  logs once. If the feature is ever wanted, `uiohook-napi` (already a dependency) has `keyTap`, but it takes
  libuiohook keycodes, not the Windows `0x83`/`0x84` the legacy code sent.
- **`rcedit` is marked deprecated on npm** (every version; the GitHub project is electron/node-rcedit). It is
  used only by `tools/build/after-pack.mjs`, at build time, on our own exe, and it stays pinned at 4.0.1 because
  nothing newer exists. The pure-JS `resedit` package is the replacement candidate when someone has time to
  rewrite `stampExe` and check the stamped exe.
- **Electron is 45** (Chromium 156, Node 24) since 2026-11-11; it was 37. Upgrade it in its own change: capture all
  five generations with the harness on the old version (`parity:run … --control`), bump, `npm run build`, capture
  again, `parity:diff`. Across a Chromium change the diff's styles and pixels oracles drown in new default CSS
  properties and anti-aliasing, so compare each capture's `styles.json` yourself: same elements, same `text`, same
  `rect`. Oracles 3-9 must still match exactly. What 37 to 45 needed:
  - A customizable select (`appearance: base-select`, the Hidden Power spread dropdown) gained a 24px minimum
    height and pushed the gens 3-5 settings panel down 2px; `settings.css` sets `min-block-size: 0` on it.
  - Since Electron 42 `npm install` no longer downloads the Electron program. The first `require("electron")`
    (dev, the harness) fetches it; `npx install-electron` does it by hand. electron-builder fetches its own.
  - Not rechecked on 45: dragging the window edge with the mouse (§2's `setAspectRatio` trap; the snap to 16:9
    was checked programmatically), `parity:shortcuts-app` (it needs the keyboard focus), and the Cutter frame
    server (`cutter.ts` reads `toBitmap`, which Electron 43 changed to always return sRGB).
- **`vite` 8 / `electron-vite` 6, `pinia` 4 and TypeScript 7** (the native port) are majors with no security need
  behind them. Each is its own change with the same before/after harness run.
- **`@types/node` follows Electron's Node**, not npm's latest (Electron 45 ships Node 24).
- `npm audit` after `npm update` should report only electron-builder's build-time dependencies (moderate; its
  suggested fix is a downgrade to electron-builder 24, don't take it); anything else is new.

## 3. How a game gets on screen

All of this is in `src/renderer/main.ts`.

1. **Startup.** It loads env, user state and legacy storage. It styles the pre-mapper screen with gen1's module
   (gen1 is imported eagerly; gen2–5 are lazy chunks). It creates `GameHookMapperClient` and connects once main
   says the window is shown (`window_shown`, IPC `window:shown`): SignalR's connect reads ~37 Node files
   synchronously, which otherwise delays the first paint and so the window. Don't wait on a page timer instead:
   the harness pauses the page clock, and a boot that waits on it stalls its warm-up barrier.
2. **Mapper loads.**
   - `detect()` in `games/registry.ts` walks every manifest's `MapperProfile`s. It tries the path pattern
     first, then the identity rule.
   - If nothing matches, `GameSelect` shows "unsupported mapper". Hack mappers are deliberately unsupported.
3. **Module loads.**
   - `loadModule(manifest)` imports `games/genN/index.ts`.
   - The module's `prepare()` runs, and its stylesheet goes into `<style id="stp-gen-style">`, scoped under `.gen-N`.
     Gens 2-6's `prepare()` reads their per-species style files (`data/style/*.json`) through `loadStyleFiles`
     (`core/persistence/styleFiles.ts`). They are bundled into the generation's chunk (`import.meta.glob` with
     `eager: true`): as one lazy chunk each, the 1,700-2,800 files per generation took gen4's load to ~2.5 s
     (docs/performance-followups.md, eighth pass). Keep them eager.
   - **A slow load is a missed trigger.** Everything an overlay does on a property's *change* misses a change that
     happened before it mounted. gen4's and gen5's new-game flags turn on under a second after power-on and stay on, so
     gens 4-6 also check for a new game under way once at mount (known-legacy-bugs #192). A new start trigger needs the same mount-time check.
   - The active module and user-state namespace are set, then `activate()` runs.
4. **Overlay mounts.** `module.overlay` is mounted with a `game` prop: `{module, profile, game, properties, meta, setBits}`.
   - `properties` is the profile's **canonical view** (`buildCanonicalView`). Its leaves are the client's live
     property objects.
   - The view is rebuilt when the client replaces its tree, which happens every 60 s.
5. **Mapper unloads.** Subscriptions are cleared, `deactivate()` runs, and gen1 styling is restored. The shell
   returns to `GameSelect`.
6. **Window icon.** As soon as the overlay for a detected game is up, the shell sets the taskbar icon to that
   game's cartridge (`Edition.icon`, a file under `resources/icons/`). Red and Blue are one mapper, so that
   icon follows the edition. A pair shares the first game's cartridge (Gold for Gold & Silver, and the same
   for FireRed, Diamond and HeartGold). With no mapper loaded the icon is the portrait,
   `resources/icons/default.png` (the same picture electron-builder stamps on the exe). Clicking
   a tile on the pre-mapper screen sets that tile's cartridge until a mapper loads.

A `loadSequence` counter discards stale loads when mappers change quickly.

## 4. The generations

Every `games/genN/` has:

- `manifest.ts`: mapper profiles and editions, known before the module loads;
- `index.ts`: the `GameModule`;
- `mappers/`: `MapperProfile`s and the `*-paths.ts` read/write tables;
- `style.css`. Gens 3–5 load `core/styles/shared-gen345.css` (gens 4–5 also `shared-gen45.css`) before it, in one
  `<style>` (`core/styles/joinStyleSheets.ts` swaps their `.gen-N` for the generation's class): the rules the sheets had
  verbatim, moved by `tools/css/share-css.ts` only where the earlier position can't change a winner. Edit a shared
  rule there (all those generations change), or override it in one `style.css`; re-run the tool (`npm run css:share`)
  after editing the sheets, and remember `css:dead` reads only `style.css`;
- `data/`.

**gen1 (refactored).**
- `games/gen1/` holds the module, `hooks.ts`, `state.ts`, `actions.ts`, `control.ts`, `markers.ts` and the
  split tables. What the settings buttons do lives in `components/settings/commands.ts`, shared by the panels
  and the shortcut actions.
- The overlay itself is `src/renderer/components/Overlay.vue` (~200 lines), built from `components/left_panel/`,
  `right_panel/` and `settings/`, with the Pinia stores in `src/renderer/stores/`.
- gen1's data layer is `logic/PokeData.ts` over `data/`.
- The `game_properties` injection is a **ref**, though it is typed as a plain record. Templates and Options-API
  `this.game_properties` unwrap it; `<script setup>` code (a `computed`, a watcher) must use
  `unref(game_properties)`, or it reads `.player` of the ref and the render throws, freezing the overlay. Also
  in `<script setup>`, a tag like `<badge-row>` resolves to *any* binding named `badgeRow`, data included:
  import a layout object under a different name.
- The ROM starter (`patch.hChosenStarter`, HRAM `$FFDF`) is reset by the patch's `Init` on every soft reset
  and power-on: stp-pokered writes `$FF` (default starters), stp-pokeyellow `SPECIES_STARTER` (Backport, or Mew
  without backports). `components/settings/interface_2.vue` watches the byte and writes the solo Pokemon again,
  once per reset. Any other write to it must expect that.
- The encounter flags (`patch.encounter_flags.*`, the forced HM-user encounters): stp-pokered's rival battle in
  Oak's Lab turns Spearow, Geodude and the Cut user on itself. `components/settings/encounters.vue` overwrites
  every flag with the run's settings when the player leaves the lab before the Pokedex (`set_encounters`), and
  writes a single flag when its checkbox changes. Mt Moon checks Geodude before Paras, so a Geodude flag left on
  wins. The patch clears a flag when that species is caught. The gen1 smoke fixture never takes this path.
  Defaults apply only to a game and species with no saved value yet: everything off, except Red and Blue,
  which starts with No Moon, Geodude, Paras and Doduo on. Guaranteed Catches defaults to on, once per install.
- Guaranteed catches (`patch.hStpCatchRate`) is HRAM `$FFFC` in Red/Blue (`$FFF2` in Yellow). After a hard
  reset the stack pointer is still the boot ROM's `$FFFE` until `Init` reaches `ld sp, wStack`, so `call
  DisableLCD` puts its return address on `$FFFC`. Writing the byte in that window crashes the game to a white
  screen. `encounters.vue` therefore answers changes of the byte one second late (2026-10-21; before that, a
  hard reset with the setting off crashed every time). Never write HRAM near `$FFFE` the instant it changes.

**gen2–5 (lifted).**
- `games/genN/Overlay.vue` is a single Options-API component of 7,000–10,000 lines. Around it sit:
  - `actions.ts` (`genNActions(vm)`), the shortcut actions, bound by the overlay's own `mounted`;
  - `control.ts` (`genNControlRoutes(vm)`);
  - `storage.ts` (`MyStorage`, style defaults);
  - `splits.js` (split CSV writing);
  - `data/`.
- Per-generation extras:
  - gen2: `backports.js` and `backportOverrides.ts`;
  - gen3 and gen5: `logic/Timer.js` and `PubSub.js`, and a small `components/` folder (`Timer.js`);
  - gen4 and gen5: `forms.js`;
  - gen2–5: `enemySprites.ts`.
- The seams where the legacy code was re-plumbed (`this.game.*` instead of `this.mapper.*`, the IPC in place of
  `fs`, and so on) are listed in a comment block at the top of each overlay's `<script>`.

**Move power in battle (gen4, gen5).**
- The power shown for the player's moves comes from `typeEffectiveness` in each overlay.
- `in_battle_calc` says whether the in-battle calculation (type matchup included) is used. It is false out of
  battle, once gen4's enemy state is `Battle Finished`, in a gen5 double battle, and with `typeCalcs` off.
  Then the plain power is shown.
- It reads the enemy's defensive abilities (Levitate, Filter, Flash Fire and so on) through `target_ability`.
  That is `null` when:
  - the player's ability is Mold Breaker, or in gen5 also Teravolt or Turboblaze, because those ignore the
    target's ability (pokeplatinum `Battler_IgnorableAbility`);
  - `in_battle_calc` is false, because the enemy data in memory is then left over from the last battle.
- A new defensive-ability check must read `target_ability`, not the enemy's ability directly.
- `enemy_effective_power` (the enemy's moves) never shows a number: gen4's first line always returns, and
  gen5 never calls it (known-legacy-bugs #49).

**Battle mechanics shared across generations (2026-10-13 audit).**
- The rules live in `core/logic/`, each read from the decompilations and covered by a `tsx` self-test:
  `battleSpeed.ts` (gens 4-5 turn-order Speed and who moves first, `parity:speed`), `moveAccuracy.ts`
  (gens 3-5 accuracy, `parity:accuracy`; out of battle every overlay uses its `moveAccuracyPreview`, never its own maths), `movePower.ts` (Flail/Reversal, Gyro Ball, Wring Out, Trump Card,
  Punishment, and gen5's Stored Power, Electro Ball and Heavy Slam, `parity:move-power`),
  `ohkoAccuracy.ts` (`parity:ohko`), `sendOutOrder.ts` (trainer AI send-out order, with gen 3/4 AI damage
  formulas; `parity:send-order`). `typeMatchups.ts` is the ROM's own type chart in ROM order, for code that must
  repeat the engine's integer steps. Add a mechanic there, not as another copy in each overlay.
- **One-hit KO moves show "KO" in the power column** (Scott's rule, all five generations): `ohkoPowerText` in
  `ohkoAccuracy.ts`, or 0 in battle when the type chart (or Levitate, Wonder Guard...) leaves them no effect.
  gen1's data gives them power 1, the game's own placeholder, which used to show as 1.
- **One place per effect (Scott's rule).** An effect on a stat (Choice Band, Huge Power, Light Ball in gen5)
  shows in the stats panel; an effect on the move or the target's side (type items, screens, Explosion
  halving Defense) shows in the power column. Never both, or the number counts it twice.
- The speed label compares the Speed the game uses for turn order (stages, items, paralysis, Tailwind,
  Unburden) and, under Trick Room, says who moves first.
- Battle flags (Unburden, Tailwind, Trick Room, screens, Foresight, Flash Fire...) are `battle.flags.*` in the
  Platinum and HG/SS `_ne` mappers and the gen3 ST mappers. D/P and gen5 have none, so those effects do
  nothing there. HG/SS names the Unburden flag `knock_off_flag` (pokeheartgold `unk88.knockOffFlag`).
- gen5's `battle.opponent.active_pokemon` is pinned to party slot 0; the enemy that is out is
  `battle.opponent.pkmn_ram[pokemon_<party_position>_ram]` (`activeOpponent()`).
- gen5 weather is switched off in `typeEffectiveness` (known-legacy-bugs #58), so gen5's accuracy leaves
  weather out too.
- **Weather is a bit field in gens 3 and 4.** Each weather has a temporary bit and a permanent bit (Drizzle,
  Drought, Sand Stream, Snow Warning, overworld weather), so a glossary on the raw value must list every
  combination. In gen4 the same bytes also hold Uproar and Gravity, so gen4 reads the bits instead:
  `battleWeather()` (what is on the field, for display) and `effectiveWeather()` (empty under Cloud Nine or Air
  Lock, for every damage, speed and accuracy rule). Don't read `battle.field.weather` directly in gen4.
- **The weather turn box** (gens 2-5) is `core/overlay/player/weatherBox.ts` plus a `weather` entry in each
  `playerPanel.ts`'s `battlePopups`. It shows only while a move's weather counts down (1-8 turns): permanent weather
  never ticks and leaves a stale counter, so gens 3 and 4 hide it on the `battle.flags.field.*_permanent` bits
  (D/P has none); gen5's counter reads 255 at battle start. Weather is not part of the field box
  (`field_effect_array`) any more, so the field box only picks among Reflect, Light Screen and Safeguard.
- Simple differs by generation: gen4 doubles the stored stage when it is used, gen5 doubles each change as it
  is applied (the stored stage already counts it), so only gen4 code may double a stage for Simple.
- A move's in-battle power that depends on the target or on earlier turns (Brine, Rollout, Trump Card...) is
  gen4's `battleMovePower`; gen4 works out a battler's gender from its personality value
  (`battlerGender`), because the battle structure's gender is not mapped.

**Damage calculator (gens 1-7: gens 1-5 2026-11-26, the 3DS overlay 2026-11-28).** In a battle the player's move list shows each move's damage
to the enemy out (HP range, percent of its max HP, hits to KO) instead of power, accuracy and PP, and each enemy move
in the enemy panel (trainer, wild, gen1's wild panel) shows its percent range and hits to KO against the player's
Pokémon on a small line under its name. Out of a battle both look as before.
- **The numbers come from `stp-damage-calc`**, Scott's shared engine (also Solodex and Matchup Planner), the git
  submodule in `damage-calc/`, imported as `@stp/damage-calc` (aliases in `electron.vite.config.js` and
  `tsconfig.web.json`). Never copy a formula into the overlay: fix it in `A:\Programs\stp-damage-calc`, push, then
  `git -C damage-calc pull` here and commit the new submodule commit. A fresh clone needs `git submodule update --init`
  (the Mac too); the release workflow checks it out with the `DAMAGE_CALC_TOKEN` secret, because the repo is private.
- **Data**: `core/damage/data/<game>.json` (moves without descriptions, species types/base stats/weight/can-evolve),
  built from data_objects by `node tools/damage/build-data.mjs [path]` (default Solodex's `data_objects-main`). The
  frontend's own move tables can't feed the engine (gens 2 and 4 have no move effects). Names are matched loosely
  (`calc.ts` `looseKey`, plus the old spellings in `MOVE_ALIASES`), so "ThunderPunch" and "Faint Attack" still find
  their move. A species missing from data_objects (the challenge replacements) shows no damage.
- **`core/damage/calc.ts`** is pure (no Vue, no mapper): `MonInput` / `FieldInput` in, `MoveDamage` texts out, with a
  256-entry cache because the overlays recompute their panels on any mapper change. `data.ts` loads a game's file on
  first use (a reactive map, so a computed re-runs when it arrives). `mapperMon.ts` reads gen 3-5 mapper Pokémon and
  trainer table entries. Each generation's inputs are `games/genN/damage.ts`; `parity:damage` tests the glue.
- **Hits to KO** count hits that land, without critical hits, from the target's current HP, and include a healing berry
  it holds (Oran, Sitrus, Berry, Gold Berry, Berry Juice, Figy family, counted by the engine when eaten). The count shown
  is the first with at least a 10% chance (`KO_SHOWN_FROM`), with its chance when under 99.5% ("2HKO 56%"; the chance
  is the smaller `koChance` span): "3HKO 1%" read as three hits when four were what it took. Nothing within 9 hits: "—".
  An immune move is "0%" in the move lists ("Immune" doesn't fit), "Immune" in the enemy panel.
- **Trap, gens 1-2: never feed the battle struct's stats.** pokered/pokecrystal keep wBattleMon / wEnemyMon stats with
  the stat stages, badge boosts and burn/paralysis already applied (pokecrystal `CalcPlayerStats`), and the engine
  applies all of those again. The party structs (`player.team.0`, `battle.trainer.team.N`) are raw; only the stages,
  types and HP come from the battle struct. A gen 1 wild Pokémon is worked out from base stats + DVs + level; a gen 2
  wild one (no DVs in the mapper) uses its battle stats with no stages, which is exact unless it is burned/paralysed.
  Gens 3-5 battle structs are raw (stages apart), so they go in as they are.
- **Per-generation sources**: gen3 the live battler for the enemy out, else the trainer table (`enemyTrainer`) at its
  HP now; gen4 the live battler, else `battle.opponent.team.N`, else the trainer table; gen5 `pkmn_ram.pokemon_N_ram`
  (ability in force is `ability_temp`) with the party member's status and IVs. Screens: gens 1-4 read them (gen4 from
  `battle.flags.player_side` / `enemy_side`); **the gen 5 mapper has no screen flags**, so gen 5 never counts them.
  gen3's `weatherDenial` is a computed, not a method: calling it crashes the overlay in a battle.
- **The move list's three columns are the user's pick** (2026-11-30): `core/damage/fields.ts` lists the pieces (Nothing,
  Damage %, Damage (HP), Hits to KO, KO Chance, Accuracy, PP, Power; default Nothing, Hits to KO, PP) and their headers;
  with PP in the last column (`ppLast`) every generation draws that cell as its out-of-battle PP cell (gen 4-7's
  `pp_last` keeps the cells adding up to the out-of-battle widths, because the table stretches them), so the PP never
  moves when a battle starts. Damage cells never wrap (`white-space: nowrap`). The
  "Damage Column 1/2/3" dropdowns under Show Damage are `core/settings/damageColumns.ts` (shown only while Show Damage
  is on, next/previous shortcuts, not in presets). Saved as three plain strings, `damage_field_1..3` (gen1
  `left_panel.damage_field_1..3`); an unknown value reads as that column's default. Each generation's `playerMoveList`
  passes them as `list.columns`, and `MoveList.ts` `damageColumnChildren` fills a cell; the power, accuracy and PP
  come from the generation, drawn as out of a battle. KO Chance is `koChanceText`: one hit that lands, no crit, from
  the target's current HP. A cell's key is `damageColumnKey` (column + piece), so a new pick makes a new element.
  Hits to KO reads "2HKO - 56%" in one size (the move list; the enemy line keeps its small `koChance` span).
- **Best move highlight** (2026-11-30): `calc.ts` `expectedUsesToKo` is the average number of uses to KO, counting
  misses (accuracy) and crits, over 9 uses; `fields.ts` `bestMoveIndex` picks the lowest among moves with PP left, and
  none on a tie or when nothing can KO. A move whose Hits to KO is blank (no KO in 9 plain hits) never counts, even
  if crits could. So of two 3HKO moves the less accurate one loses. Gens 1, 3 and 4-7 draw
  Every generation draws `MoveList.ts` `bestMoveGlow` (`.bestMoveGlow` in `core/styles/player.css`, soft green) over
  that move's pill/bar, at a box measured from captures in each `playerPanel.ts` (pixel scans of the artwork's edges,
  not guesses): gens 1-2 x 23-374, rows 684 + 41n, 38 high; gens 4-5 pills y 919/989. The glow is always
  `position: absolute` in the coordinates of the element it is drawn in (gen 2: inside `movesetContainer`), never
  `fixed`, which ignores where the panel is and is moved by any ancestor's filter or transform. **The 3DS overlay uses
  gen 5's numbers**: its zones scale gen 5's coordinates and art together (`layout.ts` `zoneStyle`), so a box measured
  on the 3DS screen is wrong there. Gen 2's table gets `position: relative` so its text paints over the glow. Gen 2
  battles can be checked with `tools/fixtures/raw/Pokemon Crystal - Deprecated Mapper` (a real recording); there is no
  3DS recording, so hand-made fixtures are the only check there.
- **Hits to KO's chance counts misses and crits** (`koText`): the count is the hits needed when every hit lands, the
  chance is of a KO in that many uses as they really go, always shown ("3HKO 100%"; gen 1's 1/256 miss makes "99%").
- **Held over a faint** (`calc.ts` `heldOverFaint`): each generation's `playerMoveDamage` keeps its last result while
  the enemy out is missing or at 0 HP, so the numbers and highlight stay until the next enemy is out.
- **The move list's changing cells fade** out and back in when its damage columns come or go (`MoveList.ts`
  `MOVE_LIST_FADE_MS`, keyframes `stpMoveListOut/In` in `core/styles/player.css`: animations, not inline opacity, so
  gen 3's 0.72 headers keep their own opacity). Only nodes a layout marks `fade: true` animate (power, accuracy, the
  damage columns, their headers, the glow); icons, names and a PP that stays put never fade. A new cell in any
  generation's layout that changes between battle and overworld needs `fade: true`.
- **Best-move ties** go to the move with more average damage (`MoveDamage.meanDamage`), then the first; a tie used to
  show no highlight, which made it vanish once several moves became sure KOs.
- KO column room: a first column set to Nothing is an empty cell, and `:empty` rules give its width to the KO column
  (gens 1, 4-7), so "5HKO - 100%" never runs into the PP. Gen 5's `align_right` really centres; its damage columns are
  right-aligned by a `damage_mode` rule.
- Layout: gens 4-7 show Type, Move and the three columns, with no damage class cell in a battle (`damage_mode` shares
  its width out); gens 1 and 3 reuse the power/accuracy/PP
  cells with `damageCell`; gen2 swaps in `movesetDamage` / `movesetDamagePercent` / `movesetKo` (by position, whatever
  they hold) and ignores its old "damage ranges" setting in battle (that setting's own formula, `damage_calculation`, still drives it elsewhere). The
  enemy line is `core/overlay/enemyMoveCell.ts`; each `style.css` sets `.ePkmnMoveStyle.withDamage`'s height to its row.
- **The 3DS overlay (gens 6-7)**: `games/gen6/damage.ts` reads `vm.solo` (the player's battle record in battle) and the
  `vm.enemy_team` battle records (`readBattler`); the engine's gen is 7 when `module_id` is `gen7`. The 3DS mappers
  have no types in the battle records (the Pokédex's are used), no weather, terrain or screens and no enemy status, so
  the field is always plain there. Its move list and enemy cells are gen 5's (`damage_mode`, the table-cell enemy line),
  which its sheet takes over with gen 5's style.css. The engine supports gens 6-7 since 2026-11-28
  (damage-calc `gen6.ts`, checked against @smogon/calc: its docs/gen6_damage_reference.md §8).
- **Show Damage** (Toggles group, after Show EV Gauge, every generation, on by default, not in presets) turns all of it
  off: `damageShown` in each `damage.ts` checks it (gen1 `left_panel.show_damage`, the others `show_damage`).
- Not done: the second trainer's team in a two-trainer battle (gens 3-5) shows no enemy damage; double battles count as
  singles (no spread reduction).

**The clock in its own process (all five generations, 2026-10-01).** After the gen2 legacy app's "timer fix"
(its commit `1ab51d8`). The overlay's own clock is a `requestAnimationFrame` loop on the page, so a long script or
a heavy repaint stalls it. Now `core/overlay/ClockFrame.ts` draws an `<iframe>` over the clock, showing
`src/main/timer-frame.html` from `127.0.0.1:30160`; the address differs from the overlay's (`file://` packaged,
`localhost` in dev), so Chromium gives the frame its own renderer process, and the page computes the time itself
from the state the overlay posts (start, pause, Super Shuckie's time, the clock's colour).
- Each generation keeps its clock markup and hides it (`visibility: hidden`) while the frame is live; with no
  frame URL (the harness, the Cutter chain, port 30160 in use) nothing changes. The frame's box is the
  `.gen-N .gametimeFrame` rule in each `style.css`; the page copies each generation's `.gametime*` geometry and
  loads the generation's `oseb` font (gen1/2 and gen3-5 ship different files).
- Each parent `provide`s the state as a computed (`clockState`, like `liveText`), so its own render never
  depends on the timer fields or the Shuckie polls. gen2/gen4 build it from their `timer_*` data; gen3/gen5 from
  `MyStorage` on `Timer.onChange` (their storage
  proxy is not reactive, and must not be read through the reactive `timer`, whose Symbol-key probes its get trap
  cannot take); gen1 from `useSpeciesMetricsStore().timer`.
- While the frame is live, the overlay's own timer loop is **off** (all five; docs/performance-followups.md, sixth
  pass), so the per-frame timer values go stale. Code that reads the time at an event must get it fresh: gen3/gen5
  read `timer.formatted_time` (a getter that works the time out while the frame is live); gen2/gen4 call
  `if (this.timer_frame_live) this.updateTime()` before reading `time_*` / `timer_formatted_time`; gen1 reads
  `useSpeciesMetricsStore().getTime()`, never `Timer.formatted_time`.
- Checked on the Mac with the page frozen for 2 s: the frame's worst gap was 10-12 ms in every generation, the
  page's own clock 2 s. The Shuckie-timer mode shows the last posted emulator time, so it still stalls with the page.

**Shortcuts (all five generations, 2026-10-14; `docs/shortcuts-menu-plan.md`).**
- Every generation lists its shortcut actions in `games/genN/actions.ts`: first the F-keys it shipped with
  (group "Original F-keys", bound by default, bodies and `console.log` text unchanged, quirks included), then one
  action per settings control, unbound by default, derived from the settings panel's description
  (`panelActions(genNSettingsPanel(...))`, below). gen1's list is `GameModule.shortcuts`, bound by the shell
  (`core/shortcuts/Shortcuts.vue`, on the box-art screen too); gen2–5 bind theirs from the overlay's `mounted`.
- Build actions with `core/shortcuts/build.ts`: `toggle` for a checkbox, `press` for a button, `choice` for a short
  fixed dropdown (one action per option, plus next and previous), `cycle` for a dropdown fed by data. `run` must do
  what the control does (assign the same field, call the same `@change` handler or `@click` method), so watchers
  and saving behave as for a click. `available` greys out a control that does nothing in this game or for this
  species; "Show Advanced Settings" is not a gate.
- **Action ids are persisted** (`shortcuts` in each generation's section of `user_state.json`, changes from the
  defaults only, `null` = default cleared). Renaming an id silently drops a user's key, and voice commands run
  actions by id too (`core/voice/commands.ts`; `npm run parity:voice` checks them in every generation).
- **A settings control gets its action from the panel description**: add the control to
  `games/genN/settingsPanel.ts` and its action exists; `noAction: true` for the ones left out below. After a change
  to a description, `npm run parity:action-ids -- --compare=<list from before>` must show no missing id.
- Left out on purpose: text and number fields, styling sliders, the starter and edition pickers, dev-only and
  Style Mode tools, the ROM-writing debug editors, and colour pickers (the browser opens one only from a click).
- The Keyboard Shortcuts window is a separate `BrowserWindow`, so it never shows in the OBS capture. Every
  overlay's first settings column has a "Keyboard Shortcuts" button for it (gen2–5 through
  `overlayCommonMixin.open_shortcuts_menu`); gen4 and gen5's button used to open a static help popup.
- A typing key (letters, digits, Space, arrows…) with no modifier, or with only Shift, is refused: it would
  fire every time it was typed, in any program. `npm run parity:shortcuts` tests the engine;
  `npm run parity:shortcuts-app` (Windows, after a build) drives the window and presses real keys in every generation.
- **`parity:shortcuts-app` presses real, global keys and takes focus for minutes.** Never run it while Scott is
  using the machine (an emulator in front once got its keys); ask first. It brings its own window to the front
  before each press and sends nothing if that fails. Injected keys carry no scan code, so the page sees an empty
  `KeyboardEvent.code` (check `key`).

**The settings panel (all five generations, 2026-10-14; `docs/ui-uniformity-plan.md` stages 3-4).**
- One shared panel, `core/settings/SettingsPanel.vue`, in four columns: Software · Run · Pokémon · Style. Each
  generation describes its controls as data in `games/genN/settingsPanel.ts` (`core/settings/types.ts`: toggle,
  button, choice, counter, slider, text, readout, statGrid, component, slot, actions), every `get`/`set`/`run`
  touching the same field or method the old template control did. gens 2-5 render it from the overlay
  (`settingsPanel()` computed, `markRaw`, built once); gen1 from `components/game_area.vue`, where the old
  `components/settings/interface_1/2`, `metrics` and `encounters` components still mount first but draw nothing:
  they keep their watchers and subscriptions (ROM starter, Oak's Lab encounter writes, comparison) in the old order.
- Being a child component, the panel re-renders only when something it shows changes, not on every overlay update.
- **Layout traps** (`core/styles/settings.css`). A rule on the panel root with one class loses to gens 4-5's
  `.gen-N div { margin: 0; padding: 0 }` (`shared-gen45.css`), so the root's padding uses `.stp-settings.stp-settings`.
  The Updates, microphone and Report buttons share one `.stp-top-buttons` row (`core/report/report.css`), in the
  panel's own grid strip under column 1, so never position one of them by itself: they would cover controls again.
  Counters are a joined stepper; its rules need three classes to beat gens 2, 4 and 5's `.increment` colours.
- **Slots** (`kind: "slot"`) are the few pieces that stay as the generation's markup inside `<settings-panel>`: the
  DV/IV readout and manual fields (`tools/parity/manual-ivs-check.ts` finds `manual_iv_input`/`manual_dv_input` and
  the "Hidden Power: X (Y)" text; the DV/IV mode must stay the only Automatic/Manual `<select>`), the nature grid,
  the Pokemon Editor, dev tools, gen2's Rare Candies and backport importer.
- A button with `icon` (`ButtonControl`) shows as a small icon at the top right of its group's heading, and is still
  a normal control for its shortcut action. A choice with `inHeading` sits there too. Stat readouts take their colour
  from a `stp-stat-<stat>` class.
- A group with a heading collapses from its title. Which ones are collapsed is the per-generation
  `settings_collapsed_groups` user-state key (group titles), and the rows stay mounted while hidden.
- The hidden power spread dropdown (`StatSpreadSelect.ts`) is a Chrome customizable select. `<selectedcontent>` does not
  follow edits to the chosen option (checked on Electron 37), so it is rebuilt whenever its list changes.
- Dropdown option values are the saved values as text (`select.value = "Manual"` works); a relabelled option pins
  its old shortcut id part with `slug`.
- The look is `core/styles/settings.css` (tokens; dark glass is the only look, and an old saved
  `settings_panel_theme` value is ignored). Each `style.css` only places `.gen-N .stp-settings` inside its game-capture
  area: the panel must never reach the filmed part of the overlay.
- Shared pickers: `SpeciesPicker.vue` (type to filter, case/space/punctuation-insensitive; list opens in place,
  emits `change` only on a user pick) and `EditionPicker.vue` (the start screen's box art from `manifest.editions`).
- gen5 mapper notes found on the way: the Black patch block's variables start at game variable 0x4030, not 0x4000;
  the Black 2 mapper has `encounter_psyduck`/`encounter_pidove` commented out (known-legacy-bugs #113).

**Hidden Power's move icon (gens 2-5, 2026-12-06).** A move table lists Hidden Power as Normal; the icon must use
the Pokémon's own type from its DVs (gen2) or IVs (gen3+). The player move lists do it in each overlay's `moveType` /
`moveTypeIcon` (from `player.team[0]`). The enemy panels use `core/logic/hiddenPowerType.ts` (`moveIconType` with
`hiddenPowerTypeFromDvs` / `gen3MonHiddenPowerType` / `gen4MonHiddenPowerType`) on the trainer's party in memory, which
every mapper the overlay uses has IVs/DVs for. A wild panel sets `PreviewPokemon.hiddenPowerType` from memory (gens 4-5;
gen2's mapper has no DVs for the wild Pokémon). The trainer-picker preview tables have no IVs, so there it stays Normal.

**The movepool (all five generations, 2026-10-15; `docs/ui-uniformity-plan.md` step 5.1).**
- One table, `core/overlay/Movepool.vue`, fed a plain `view` (`core/overlay/movepoolView.ts`) by one computed per
  generation: gen1's `components/right_panel/move_pool.vue`, gens 2-5's `movepoolView` in the overlay. Each
  generation's game rules (Hidden Power type, Return power, Curse "???", forms, damage class) stay in that computed;
  the art behind the table is the component's slot.
- Fit (`core/logic/movepoolFit.ts`, decision 28): a list that fits keeps the generation's normal row height with space
  below; a longer one shrinks its rows to fill the panel. The per-generation numbers are in each view's `fit`.
- Cross-out (`core/logic/unobtainableMoves.ts`): the "Unobtainable Moves" setting decides when; each generation's
  `movepoolStruck` computed builds the sets once per change. Run-rule bans (`Banned`) and the first-run Hidden Power
  are struck in every row group, an edition's unobtainable TMs only in TM/HM and tutor rows. An edition with no list
  strikes nothing. gen1's list (Double Team) is `games/gen1/data/unobtainable_moves.ts`.
- The cross-out is an inline style, not a class, on purpose: the harness keys elements by their class list.

**Webcam Mode (all five generations, 2026-11-17; `core/logic/webcamMode.ts`).** A "Webcam Mode" toggle (Toggles group,
action `display.webcam_mode`, not in presets) keeps the right panel above the bottom right corner for the streamer's
webcam. Saved as `webcam_mode` (gens 2-5, via each `auto_save_settings`; gen3's own key list) and
`right_panel.webcam_mode` (gen1). Off, every element tree is what it was.
- Movepool: the view's `webcam` (`frameBottom` of the art, the table's `style.css` height) shortens the table and fits
  the rows into what is left, with the font held to the row (gen3's never shrinks otherwise); the art is drawn twice and
  cut like the Splits frame (`core/overlay/ArtPiece.ts`). The movepool SVGs' `frameBottom`: gens 1-2 1037, gen3 1058,
  gens 4-5 1055. Tutor rows (gens 2-5) and gen5's Form rows are left out; each tutor switch keeps its own value.
- Splits: the view's `webcam` caps the frame's bottom border at `WEBCAM_FRAME_BOTTOM` (730) and shrinks the icons to fit.
- Enemy team / Trainers: `EnemyTeamPanel`'s `webcam` prop squeezes a team whose art (`view.crop`'s height) runs past
  740: the full width stays, the rows are `scaleY`'d to fit, and each text node and type/move icon gets a CSS `scale`
  (its own property) that keeps it upright: text and move icons at a little under their size. Text is scaled from the
  side it is aligned to (`alignUpright`). A sprite instead gets its own transform rewritten (`spriteTransform`): its
  size shrunk across to match the rows, its per-species `translate` X kept whole. A `scale` property shrank that offset
  too and pulled every sprite right of where it was placed (Scott, 2026-11-17). Type icons keep their regular size and spacing (Scott, 2026-11-17), anchored at their bottom
  left: gens 4-5's group of icons as one (`isIconGroup`), gens 1-3's `ePkmnTypeIcons` one by one. Which images are art
  (squeezed), sprites (`sprite` in the class) or icons (`icon`/`type`) is read from their classes, so a new picture
  in a layout needs a class that says which it is. Up to four Pokémon keep their size; wild panels always fit.
- Only the rows are squeezed (Scott, 2026-11-17): the trainer's header, with its angled cutout, and the panel's top
  edge (level with the top of the game area) stay at their regular size. The panel is drawn twice: once as it is, cut
  off below `webcamHeader` (the y where the header ends: gens 1-2 81, gens 3-5 66, between the header's bottom border
  and the first row in each enemy-panel SVG), and once squeezed from that line down, cut off above it. A squeeze of the
  whole panel from the canvas top shrank the top margin and changed the cutout's angle.
- Fitted rows (Scott, 2026-11-25; all five generations pass `webcamRows`, so the block squeeze above is now only the
  fallback for a layout without them): each generation's `ENEMY_ROW_ART` (`games/genN/enemyPanel.ts`: every row's
  outer top, the row height, how far the corners reach in) feeds `webcamRowLayout`, which gives a team too tall for the
  line (five or six Pokémon; four never change) whole-pixel rows with one gap everywhere: between rows and between the
  last row and `WEBCAM_ROWS_LINE` (746, the outer edge of the DS second-screen area). The gap is the art's smallest gap
  between two rows. `drawFitted` draws the header box, then per row: the `frame: true` node (the panel art) in three
  slices, top and bottom corners at their regular size and only the straight middle scaled, so gen5's 45° corners
  keep their angle; and the rest of the panel in its own box, cut to the row and half a gap each side, scaled with it.
  Each cut is made outside the transform (`band`), on canvas pixels. Canvas pixels are not screen pixels when the
  window is zoomed or Windows scales the screen, so a cut can fall inside a screen pixel and two slices that only
  touch leave a faint dark line across every row: the middle slice reaches one pixel under each corner slice, and
  all frame slices sit in one `.stp-webcam-frames` group that carries the frames' 0.9 opacity (`enemyPanel.css`) so
  the overlap doesn't show as a lighter line. Test a change here at a device scale like 1.25, not only at 1.
- Sprites in a squeezed/fitted team (`spriteTransform`, Scott 2026-12-06): each keeps its styled size when its visible
  art fits the sprite box shortened by the rows' scale, and shrinks only as much as needed, never below the rows' scale
  (the old rule for every sprite). The art's share of the picture comes from `core/overlay/spriteArtBox.ts`, measured
  in the page once per picture (fetch + bitmap, as `core/shiny/shinyArt.ts`, since a file: page taints a canvas drawn
  from an `<img>`); until it is known the sprite is drawn at the rows' scale. The regular layout is untouched.
- gen5's type icon group shrinks to `SQUEEZED_TYPE_ICON` (0.75) in a squeezed/fitted team (`squeezeSize`, from its
  right edge via `squeezeOrigin`); other generations keep their type icons at regular size.
- Trap (verifying): at a zoom factor that isn't exactly 1 (the window's content a pixel short of 1920×1080, as under
  xvfb), the slice cuts land between pixels and show faint lines in the frames. Set the window's content size to
  1920×1080 before a capture.
- A layout can make a crowded text smaller in the squeeze with `squeezeText` on its node (its size as a share of the
  rows' scale; default 1.2). gen1's stat numbers and stage badges use 1.02, as they collided in the shorter stat tiles
  (Scott, 2026-11-17).
- Move-row type icons are drawn at about the rows' scale (a little over), not the text's: at the text's size they
  were too tall for the shorter move rows (Scott, 2026-11-17).
- Trainer pictures (the full-canvas art of a gym leader or rival: `view.art` in gens 1, 4, 5, drawn by the panel;
  `specialTrainerGraphics()` in gens 2-3, drawn by the overlay with `webcam_trainer_art_style`) keep their shape and
  never cover the team (Scott, 2026-11-17): `webcamArtStyle` scales the picture evenly into the space between the
  team's last row and 740, its bottom right corner kept across, and hides it when there is under 120px of room (teams
  of four or more). It needs the picture's visible box from `core/logic/trainerArtBoxes.json`; **run
  `npx tsx tools/assets/trainer-art-boxes.ts` after adding a trainer picture**, or it is hidden in Webcam Mode. In the
  squeezed panel the picture is drawn outside both boxes, so the squeeze never stretches it.
- Checked with staged fixtures (Webcam Mode on before the replay, harness checkpoint captures): enemy stat stages in a
  squeezed six-Pokémon battle (gens 1, 4, 5) sit where they do in the regular panel. The smoke fixtures have no stage
  changes; the staging copied a fixture, set the stage values at the battle's start, pointed gen4/5's opponent id at a
  six-Pokémon trainer (their teams come from the trainer table) and added a level change to force a capture.
- Trap: each squeeze box must be the full 1920×1080 canvas, not zero-size. It becomes the containing block of the
  `position: fixed` art, and gen4's speed bar is sized in % of it (it drew 0 px tall in a zero-size box). The box takes
  no clicks itself (`core/styles/enemyPanel.css`).
- Trap: a slot passed on to a child (`<art-piece><slot></slot></art-piece>`) arrives as a Fragment, which takes no style.

**Right Panel Layout: Secondary Screen (gens 4-5 only, 2026-11-24; `core/logic/secondScreen.ts`).** In the DS
generations the Webcam Mode switch is a "Right Panel Layout" dropdown (`core/settings/rightPanelLayout.ts`, action
`display.right_panel_layout`): Historical, Webcam or Secondary Screen. Gens 1-3 keep the plain Webcam Mode switch.
- Saved as two switches, so no key was renamed: `webcam_mode` and `second_screen_mode` (gen5's old Second Screen Mode
  key, reused; added to gen4's `auto_save_settings`). The dropdown never sets both; both on reads as Secondary Screen.
  The old switches' shortcut actions keep their persisted ids (`display.webcam_mode`, gen5 `advanced.second_screen_mode`)
  as an `actions` control.
- Secondary Screen shortens every right panel exactly as Webcam Mode does (each overlay's `right_panel_shortened`
  feeds the views' and `EnemyTeamPanel`'s `webcam`) and draws `images/genN/ui/second_screen_game_area.svg` under it:
  the game area's green, inner edge x 1486, y 747, 420×315: the DS's 256×192 at 1.640625x on whole pixels (Scott, 2026-11-25: the first art, 419×314.25 from y 747.75, showed a pixel short). Its 1px black edge sits 1px left of the move pool frame's. Both draw it as a `colored-image` with
  `hp_tracker_style`, like their game areas, so it takes the same HP/status/Pokérus tint. Other code that needs the box (the game
  screenshot) checks `second_screen_mode`.
- Movepool in Secondary Screen (Scott, 2026-11-24), unlike Webcam Mode: tutor rows show while the whole list is 45
  rows or fewer; gen5's Form rows stay, with the level-up rows. Over 75 level-up (+Form) and TM/HM rows, only one list
  shows: level-up while the lead (`player.team.0.level`) is at a level it learns a move at or one below one, else TM/HM;
  the title says which ("Level-Up Moves" / "TM/HM Moves"). Only Mew, Mewtwo, Arceus and Gallade pass 75; Mew's
  TM/HM list alone is ~100 rows, so it is still very small.
- gen5's old Second Screen Mode (Splits over a game area, enemy panels hidden; advanced tier) was removed (Scott,
  2026-11-24). The separate `second_screen_toggle` (feature `secondScreen`, the DS screen-swap key, decision 9) stays.

**Trainer header too long (all five generations, 2026-11-17; `core/logic/trainerHeader.ts`).** In every mode, a
one-trainer header longer than its generation's header holds (by character count: gen1 20, gen2 23, gen3 20, gens 4-5
24) drops the trainer class and keeps the name: "Pokemon Trainer Bianca's Team" reads "Bianca's Team". It is applied
in each `enemyTeamLayout`, so `view.trainer` (and anything else reading it) keeps the full name. Two-trainer headers
are shrunk instead (`twoTrainerHeaderStyle`).

**The Splits panel (all five generations, 2026-10-15; `docs/ui-uniformity-plan.md` step 5.3).**
- One component, `core/overlay/SplitsPanel.vue`, fed a plain `view` (`core/overlay/splitsView.ts`) by one computed
  per generation: gen1's `splitsView` in `components/right_panel.vue`, gens 2-5's `splitsView` in the overlay (gen5
  also `secondScreenSplitsView`). Which trainers, their order, names and icons stay in that computed (and its
  `compare_splits`); the generation hands over only its table and icon classes. The overlay keeps the panel's
  wrappers and (gens 1, 2, 5) its title.
- One look (decision 29), inline in the component: rows at natural height (`display: block` on the table, so rows
  never stretch over the box `style.css` gives it), underlined header with a 1px outline, 16px text, the name
  column takes what the times leave. Each `style.css` still places and sizes the table and the icons.
- The frame is drawn to the rows (2026-10-17): each view's `art.frameBottom` is the y of the inner edge of the frame's
  bottom border in its full-canvas SVG. The panel measures the lowest row body and draws the art twice: the top cut
  just under the rows, and the bottom border moved up to meet it, so only the straight sides get shorter. The tables
  are `height: auto` inline, so their white background ends there too. A new splits SVG needs its `frameBottom`.
- A list too long for its frame shrinks its icons, and so its rows, until the last row ends at `frameBottom`
  (`fitIcons`, 2026-10-26); a list that fits keeps the icon size its `style.css` gives. Without it, gen3 (19 rows),
  gen4 Platinum (13) and gen5 (14) ran past the frame once the icon cells got 3px above and below. The icons are
  `display: block` so no line gap under them changes with their size; mind `box-sizing` (gen3's is border-box, so
  its `max-height` takes the image's padding in).
- A new run clears `current_splits` where the timer starts on its own (gen1 new-run hook, gen2 new player id, gen3
  `newRun()`, gen4/gen5 new-game flags, Super Shuckie start included), so a forgotten New Run press leaves no old times.
- The **manual** New Run (button, F23, `/new-run`) goes through `core/logic/newRunGuard.ts` in every generation and
  does nothing while the Shuckie timer is on and Super Shuckie's `/stats` says `is_recording` (it logs
  `[new run] <source> ignored`; `/new-run` answers `{ ok: true, ignored: true }`). A stray New Run mid-run wiped every
  split and made the next reload count as a new run. New trigger sites must call it, not `newRun()` directly.
- Followup + Summary exists only in gens 1-2: only their patches record the battle statistics it shows
  (`patch.battle_info.*`); gens 3-5's mappers have none.
- The difference colour is `splitDiffColor` in `splitsView.ts` (the mixin's `split_diff_color` is gone).
- **In the Cutter editor** (2026-11-17) the stand-in for Super Shuckie adds `splits` to its `/bookmarks` reply: the
  rows of the splits CSV chosen for the recording, each with the frame it shows from (air_cutter
  `extensions/stp-overlay/lib/splits.js`). `useReplaySplitsStore` then shows exactly those rows up to the frame, in
  their order, with no per-trainer dedupe, and polls every 50 ms. Without the field it reads the SPLIT bookmarks as
  before.

**The enemy team panel (all five generations, 2026-10-15; `docs/ui-uniformity-plan.md` step 5.4).**
- One render-function component, `core/overlay/EnemyTeamPanel.ts`, fed a plain `view` (`core/overlay/enemyTeamView.ts`)
  by one computed per generation (gen1's `enemy_team_view` in `components/right_panel/enemy_graphic.vue`, gens 2-5's
  `enemy_team_view` in the overlay) and drawn by the generation's `layout`; both are in `games/genN/enemyPanel.ts`. The
  trees differ (gen1/gen2, gen3 and gens 4-5 have three designs), and the harness compares every element, so the tree
  is data, as for `MoveList`. Each value (above all the speed label, which calls `get_stat` in gens 4-5) is worked
  out once per change; the overlay keeps the branch that decides when the panel shows.
- The speed label's words and its picture's colour are `core/logic/speedLabel.ts` (`speedLabel(order, wording)`,
  `speedColorClass`); who moves first stays in each generation's `speed_comparison`. All five say it of the enemy
  (decision 16): "Outsped" when the player moves first. gen4's Payback reads the order back with `speedLabelOrder`.
- One wording and faint look (decision 26): `ENEMY_STAT_LABELS`, `enemyLevelText` ("Lv:12"), `FAINTED_TEXT` /
  `FAINTED_PICTURE` in `enemyTeamView.ts`. The column order HP/Atk./Def. | SpA./SpD./Spe. is each `style.css`'s
  positions (gen4 by stat class, gen5 by `eLabel1-3`, plus the `e_<stat>` stage badges).
- **Trainers** (decision 14), a right-panel option in all five: outside a trainer battle the panel previews the team
  of the trainer picked in the "Trainers" settings group (search + "Trainer", saved as `examined_trainer`, gen1
  `right_panel.trainer.examined`); a trainer battle shows the live panel as Automatic would.
  `core/logic/trainerPreview.ts` reads the trainer tables into one shape; each `enemyPanel.ts` has
  `trainerPreviewView`. gen5's table (`games/gen5/data/trainers_black.js`, from the legacy app) covers Black and
  White only; Black 2 / White 2 have no trainer data, so their picker is empty.
- gen2's header is the trainer's class and name ("Schoolboy Chad", `trainerHeader` in `games/gen2/enemyPanel.ts`, from
  `crystal_trainers`' names minus their rematch numbers and M/F; grunts are "Rocket Grunt", rivals "Rival"), 26px as gens 4-5.
- The sprite keeps `ePkmnSprite`, `ePkmnSpriteResizing`, `data-enemy-slot` and `data-enemy-species`: the sprite resize
  tool finds the sprite by them.
- **Two-trainer battles** (gens 3-5, 2026-11-04; `core/logic/twoTrainerBattle.ts`, `npm run parity:two-trainer`): tag and
  multi battles such as Mars and Jupiter. The first trainer's team is drawn, then the second's in the rows after it, under
  a "Mars and Jupiter" header (a long one shrinks to one line); the trainer art is hidden, since six rows leave it no room.
  A double against one trainer (twins, Alf & Fred) is one team and goes the normal way. Found by reading real memory:
  - **A second id alone proves nothing.** It is 0 outside these battles in gens 4-5, but gen3's `opponentBId` stays in memory
    after the battle, so Emerald must also check `battle.type.two_opponents`. That bit is the ghost-battle flag in FireRed,
    which has no second id at all (its doubles are one trainer's table entry). The games can also pass one id twice.
  - **Gen4:** the team comes from the trainer table by `battle.opponent_2.id`. Platinum's `opponent_2.team_count` is a wrong
    address (68 at Spear Pillar), and `.trainer.bytes` is an array, not an id. HG/SS's `opponent_2.active_pokemon` is
    Platinum's offset, so HG/SS shows no stage badges for the second trainer; Platinum does.
  - **Gen3 (Emerald):** the game caps each trainer at 3 and puts the second at party slot 3 even when the first has fewer,
    so `slot` and `row` can differ. The Pokémon that is out for the second trainer is `battle.enemySecondPokemon`.
  - **Gen5:** there are no Black 2 / White 2 tables, so the team is `battle.opponent_2.team` from memory, and
    `opponent_2.team_count` is junk outside these battles. Use the patched `STANDARD/gen5` mappers (`docs/mapper-matrix.md`):
    only they have correct battle records in these battles. `partySlot` takes a second-trainer slot as 6+ (`getEnemyStat`,
    `speed_comparison`, `enemy_held_item`, `enemy_form`). On an unpatched stock `STANDARD/gen5` mapper it falls back on the party
    copy, whose HP only changes when the battle ends. `single_battle` lists Black's four two-trainer ids, for the move-power
    calculation; `enemy_graphic` lets them through.
  - **Gens 4-5 set no limit on the two teams together.** Only the first six rows are drawn (`secondTeamRows`).
  - Super Shuckie replays can check this kind of thing against real memory: see `docs/parity-harness.md` "Real game states".
- **Send-out order** (gens 2-5, 2026-10-15; `docs/send-out-order.md`): the slots are listed in the order the trainer's
  AI will send them out against the player's Pokémon (`core/logic/sendOutOrder.ts`, from the decompilations; gen1's
  order is party order). A slot's `slot` is its party slot (its data, `data-enemy-slot`, stages, faints); its `row`
  (`rowOf`) is where it is drawn, so a layout puts the row, never the slot, in an `ePkmnN` class or a numbered
  position picture (`stats/N.svg`, `speed_comp/N.svg`...: full-canvas art placed by its number). The order is frozen
  for the battle; "Predicted Send-Out Order" (Display, `send_out_order`, on by default) turns it off.

**The right panel's mode (all five generations, 2026-10-15; `docs/ui-uniformity-plan.md` step 5.2).**
- One model, gen1's (`core/overlay/rightPanelMode.ts`): a saved **preference** (Automatic, Movepool, Splits, Trainers,
  that order everywhere) and a **post-battle Splits override** that is never saved. gen1 keeps it in its settings store
  (`mode` / `mode_override`); gens 2-5 use `rightPanelModeMixin(key)` on their saved field (`right_panel` gens 2-3,
  `right_ui` gens 4-5), and their templates test `right_panel_mode` (override, else preference).
- Never write the saved field from code that isn't the operator: an operator pick goes through `set_right_panel(v)`
  (settings panel, shortcuts, `/set-right-panel`; it maps old values and ends the override), the post-battle switch
  through `show_post_battle_splits()`, its end through `clear_right_panel_override()`. Where the override ends is each
  generation's old moment: gen1/gen2 the next trainer To Battle (gen2 also the north of Ilex Forest), gen3 the next
  To Battle with a panel (trainer, or wild with the wild panel on), gen4 the next Battle, gen5 when the next trainer's
  panel comes up. gens 4-5 show the enemy team by the *preference*, so a gym leader's team stays up through From Battle
  and the splits follow, as before.
- Old saved values are read through `readRightPanelMode`: "Battle Graphic", "Inventory", "Movepool+" = Automatic,
  "Wild" = Automatic with "Show Wild Battles" on. gen2/gen3's `/status` still report Automatic as "Battle Graphic"
  (the queuer sets and checks that name); `right_panel_active` in every generation is what shows now.
- "Show Wild Battles" (`display.wild_battles`, decision 30, off by default): gen1 `right_panel/wild_pokemon.vue`, gen3
  its own wild block; gens 2, 4, 5 draw the wild Pokémon with the trainer preview (`wildPreview` in each
  `enemyPanel.ts`: the battle's copy in gen2, the opponent party in memory in gens 4-5, header "Wild <species>"), so
  it has no stat stages and the preview's speed label.
- Form art on the enemy panel: the trainer tables have no forms, so the art's form comes from the party in memory
  (`flags.alternate_forms`). gen5: `enemy_form` (trainer and wild rows); gen4: `enemyFormArt` in `enemyPanel.ts`
  (East Sea Shellos/Gastrodon only; plain `Shellos.webp` is West). The wild preview carries it as `PreviewPokemon.artSuffix`.
  The ST D/P and HG/SS mappers read `alternate_forms` from 1.7.0; Platinum always did. Trap: D/P trainer data has no
  form, so a D/P trainer's Shellos is always West; Platinum's trainer data can set one.

**RNG Trips (gen4 Platinum and HG/SS, gen5 White 2).** The patched ROMs read a gift NPC's next item from a
`patch.*` value. gen4's `rng_npcs` lists each NPC with its `game` (meta.game_name), map, bag pocket and property.
`rng_npcs_here` is the current game's NPCs. A new run writes trip 1. When that pocket's total grows on the NPC's map,
the overlay writes the next trip, then 0 once the trips run out. 0 is the game's own behaviour: random for the
Platinum NPCs, the plates in order for the HG/SS S.S. Aqua Captain. The Captain (stp-pokeheartgold v7,
`scr_seq_0157_P01R0302.s`, script command 854) takes 1-16 = Flame…Iron and 17 = random. It gives one plate per visit
to his cabin (a map-temporary flag), not one a day as in the real game, and still needs the Earth Badge.
- Trap: on HG/SS builds before v7 the mapper points `patch.stpCaptainPlate` at the starter-species value, so writes go
  through `rng_write_patch_value`, which skips an NPC whose `supportedProp` (`patch.stpCaptainPlateSupported`) isn't true.
- Saved `rng_config` is merged over the defaults, so an NPC added later gets its default trip.

**The 3DS overlay (gen6 and gen7, first pass 2026-11-26).**

- `games/gen6/` is **not a lifted legacy component**: it is a new, small Options-API `Overlay.vue` built from the
  `core/overlay/` pieces, with the per-topic code beside it (`playerPanel.ts`, `enemyPanel.ts`, `splits.ts`,
  `chapterMarkers.ts`, `control.ts`, `settingsPanel.ts`, `actions.ts`, `storage.ts`). It is not in the drift check.
- `gen6` and `gen7` are two manifests and two user-state sections with one overlay: `games/gen7/manifest.ts` loads
  `games/gen6/index.ts`'s `gen7` export. The four game pairs' facts (badges, split lists, final battle) are
  `games/gen6/games.ts`; the detected pair's tables load in `prepare(game)` (`data/index.ts`), a new optional
  `GameModule` hook that `main.ts` awaits before mounting.
- It wears gen 5's art and CSS: the module's style is the shared sheets plus gen 5's `style.css` with `.gen-5` swapped
  for `.gen-6`/`.gen-7`, then its own `style.css`. Gen 5's panels are drawn at their own sizes inside full-canvas
  "zones" that are moved and scaled as one (`layout.ts`: `ZONES`, `zoneStyle`), because the 3DS top screen
  (1200x720 at 360,19) leaves 332 px side columns, not gen 5's 420. A CSS change to a gen 5 panel therefore shows
  in the 3DS overlay too. The movepool, splits and enemy panels take the zone's line limits through optional
  parameters (`webcamMode.ts` `PanelLines`); the defaults are gens 1-5's.
- Its frame pictures are its own, not gen 5's: `images/gen6/ui/` (and `images/gen6/enemy-area/stats/current_/`) are
  gen 5's frames with every cut corner made round and every pointed end made a pill, generated by
  `tools/gen6/make-rounded-ui.py`. Edit a gen 5 frame, then run the script to carry the change over; never hand-edit
  the gen 6 copies. The exp bar's pill ends are CSS (`games/gen6/style.css`). Move backgrounds, the Poke Ball and
  type icons are still gen 5's files.
- Gen 7 (Sun/Moon, Ultra Sun/Ultra Moon) has its own set in `images/gen7/`, from the same script ("soft" style):
  gen 5's angled cuts kept, every join between edges a short curve, like Alola's menus. The overlay picks the set
  from the game (`games.ts` `frames`; `frame()` / `frame_url()` in Overlay.vue, `view.frames` in enemyPanel.ts), so
  a new frame picture must go through those, never a hard-coded `images/gen6/...` path. The badge-box variants
  (`make-badge-boxes.py`) are gen 6 only; gen 7 uses the plain timer box.
- The stats panel mirrors the bottom screen's slot (408x307, `layout.ts` `STATS_*`), so it is taller than gen 5's:
  the script's `MAPS` raise the frame's top and move the exp, nature and stat-tile pictures (and the nature arrows,
  copied unrounded) to new rows; `games/gen6/style.css` ("The stats panel's rows") and `playerPanel.ts`
  `evGaugeLayout` move the text and EV bars to the same rows. A change to one must change the other two.
- Its Splits panel uses the movepool's frame (`movepool.svg`; `splits.svg` is the same frame cut short) with
  `SplitsView.fill`, so it always ends on the movepool's bottom line, however few rows, and its rows stretch evenly
  to fill it. The split icons are face
  crops of the official artwork (`images/gen6|gen7/split_images/<name>.webp`, made by `tools/gen6/make-split-icons.py`
  from `libraries/trainer art/gen6|gen7/`), framed by hand on the eyes and face width and flipped to look right; a new
  split trainer in `games.ts` needs its art there and a `FACES` entry in the script. Gen 7's are framed to gens 3-5's
  measured proportions (face centred, cheeks 0.52 of the square, eyes-to-chin midpoint 0.54 down; the script's
  `face7`) and shown at 69px, filling its 11 stretched rows (`.gen-7 .splitIcon` in `games/gen6/style.css`; gen 6
  keeps gen 5's 43.8px). The right zone is drawn at ~0.79 scale, so on-screen px are smaller than CSS px.
- **A split is a name in `games.ts` `splits`, matched to a won battle by `splitFor`.** Usually the name is the
  trainer's own, but gen 7 fights some trainers more than once: `splitRules` gives such a split the trainer it stands
  for (`"Hala (E4)"` is `Hala`) and `afterAny`, the splits one of which must already be in the run. The latest
  matching split not yet done wins, so Hala before Lusamine is the kahuna and after it the Elite Four. USUM's Hau is
  the rival all game: only a Hau win after an Elite Four split is the champion split. The split's name is what the
  panel, the CSV's `trainer_name` and the bookmark carry; the face icon is the split's name less a `" (E4)"`-style
  tag (`splitIcon`). Names are compared without case or spaces and with a pair's two names in either order. OR/AS's
  Mossdeep pair is **"Leaders Liza & Tate"** in battle memory (class `Leaders`, not `Leader`), kept as the split
  `Tate&Liza` through a `splitRules` entry. The class lists (`splitClasses`) hold only names seen in a replay or on
  Bulbapedia; gen 7's is empty because its kahuna/E4/champion class names have not been read from a replay.
- The overlay's one write to game memory is the starter (`starterWrite.ts`, crypto in `logic/pk6.ts`): the party's
  lead is decrypted, made the Solo Pokémon (species, moves for its level, exp curve, name) with the chosen nature,
  ability, gender and IVs, re-encrypted with its checksum and written back whole through the mapper's
  `player.encrypted_mon_0` / `_stats` (0.2.0 on), only out of battle, because a battle writes its own copy of the party back
  when it ends and undoes it. `tools/gen6/starter-write-test.ts` checks a write inside a replay's emulator. What the
  overlay reads, how it tells a win, a blackout and a reset, the mapper edits it needs and what is not built yet:
  `docs/gen6-inventory.md`.

**Adding a mapper or edition.**
- A new `games/genN/mappers/<x>.ts` profile, listed in that generation's `manifest.ts`.
- An `editions` entry (box art, split folder, icon).
- Then run `npx tsx tools/parity/profile-check.ts` and a harness run.

## 5. Lifted overlays, shared mixins, drift, and Phase 6

**Mixins.** Code that the four lifted overlays share lives in `core/overlay/*Mixin.ts`. Most are verbatim legacy
JS under `@ts-nocheck`. Editing a mixin changes several generations at once:

| Mixin | Used by |
|---|---|
| `overlayCommonMixin`, `battleMathMixin`, `formattersMixin`, `enemySpriteStyleMixin` | gen2–5 |
| `naturesMixin`, `manualIvsMixin`, `speciesArtMixin` | gen3–5 |
| `dsPairMixin` | gen4–5 |

**Drift check.** Methods that share a name across the gen2–5 overlays but have different bodies must be listed
in `tools/parity/drift-allowlist.json`. `npm run parity:drift` fails otherwise.
- Changing one copy of such a method means you either change all copies (a cross-generation fix) or
  re-review the allowlist entry.
- It is a 3-second static check, so run it after any gen2–5 edit.

**Render traps in the lifted overlays** (docs/performance-followups.md lists what was fixed).
- A method the template calls must not write `data()` that the template reads. Vue queues the render again and
  loops until the value settles, all before the first paint (gen4's stat countdown ran 43 renders per battle
  exit, known-legacy-bugs #80). Existing writers: `get_stat` (`stat_fix_*`), gen5 `typeEffectiveness`.
- A render-function component that copies a template's `<transition>` around a `v-show` child must leave out
  `persisted`. Only the dev template compiler adds it (compiler-dom's `transformTransition` is dev-only), so the
  built app has none (`PopupBox`, `BadgeRow`).
- Each template is over a thousand lines and re-renders on any mapper value it reads. Something that changes
  often (per frame, per poll, per step) belongs in a small child or a computed (`LiveText`, `on_starter_spot`),
  and a lookup the template repeats belongs in an index (`core/logic/firstMatchIndex.ts`,
  `caseInsensitiveLookup.ts`), not a `find` over a table.

**Phase 6** is breaking each lifted overlay down to a ~200-line composition root like gen1's.
- The plan is the last section of `docs/IMPLEMENTATION_PLAN.md`, "Phase 6 plan". Its §5 "The recipe" and §6
  "Rules" are the parts to follow.
- The status table is §7g of the same document.
- The order is set by decision 27: gen2 pilots, then gen4, gen5, gen3.
- Each slice lands one shared piece in all four generations.
- Rules:
  - A move and a rewrite never share a commit.
  - CSS classes and element ids do not change.
  - A difference between generations becomes data or a variant component, never an `if (gen === …)` in `core/`.
  - Making the generations look and behave alike is a goal, not a breach (decision 26, a guideline since
    2026-10-14): fewer lines, better performance, one user experience, with every control as clear as before and
    doing the same thing. Do it in its own commit, never inside a move. The audit and order of work:
    `docs/ui-uniformity-plan.md`.

## 6. Data files

- Pokédex, trainer, move and evolution tables live per generation in `games/genN/data/`, and gen1's in
  `src/renderer/data/`.
- They were ported once from the legacy apps and are now hand-edited. The port scripts cannot be re-run (§12).

**Do not read these whole.** Search them with grep, or read a slice.

The rule: **run `wc -l` on any file under a `data/` folder before reading it.** If it is over about 2,000 lines,
don't read it whole. The list below is a guide, not a complete list.

Tables of 20,000 to 118,000 lines:
- everything in `games/genN/data/pokedex/`, `data/trainers/` and `data/evolution_family_data/`;
- every `*trainers*`, `dexData*` and `cross_generation_moves.js` file;
- gen2's `g2trainers-short.js` (the largest), `crystal_trainers.js`, `crystal-trainers-otto.js` and
  `pokemon_crystal.js`;
- gen3's `data/firered_leafgreen.js`; gen4's `g4PokemonDataPlat.js`;
- everything under `src/renderer/data/pokedex/` and `src/renderer/data/trainers/`.

Files of 5,000 to 14,000 lines:
- the four lifted `Overlay.vue` files;
- the move tables (`moves.js`, `platinum_moves.js`, `generation_3_moves.js`, `g4MoveData.js`, gen5's
  `moves/black.js`, `src/renderer/data/moves/*`);
- gen3's `gen3data.js`;
- `games/gen2/style.css`.

**Dead copies were deleted (2026-10-14).** Seventeen data files nothing imported (about 365,000 lines) are gone.
They were the eight other-generation dexes in `src/renderer/data/pokedex/`, `data/moves/gen2–4.js`, gen3's
`gen1data*.js`/`gen1moves.js`, gen4/gen5's `natureDefinitions.js` and gen2's `battle_summary_properties.js`.
The build output was byte-identical before and after. Get one back from git history if a generation ever
moves onto gen1's data layer. Before deleting a "dead" file, check for imports written with a `.js` suffix:
`data/trainers/trainers.ts` imports `./YellowTrainers.js`, which resolves to the `.ts` file.

**Near-duplicates.**
- `cross_generation_moves.js` exists in gen2–5. gen2, gen3 and gen5 are identical; gen4 differs.
- gen3 imports both `pokedex/firered_leafgreen.js` and `firered_leafgreen.js`.
- gen4 imports both `moves.js` and `platinum_moves.js`.
- A data fix may belong in more than one file. Check with grep.
- Field names differ between generations. gen3's `dexData*` entries keep their base stats flat (`base_hp`,
  `base_atk`, …; the overlay's `stat_object[].base_stat_path`) and have no `base_stats` object as gens 4–5 do.
  Code that reads `base_stats` there gets nothing: until 2026-10-26 gen3's "Total:" row always showed 0. gen3's
  `get_base_stat_total` and `calculate_ev_benefit` still read it, and nothing calls either one.

**HG/SS trainer Pokémon carry overrides.** A personality comes from difficulty + level + species + trainer id, rolled
once per trainer class index, then shifted left 8 and added to `pidGender` (0x78 for a female class, else 0x88). An ability or
gender override changes `pidGender` for that Pokémon **and every one after it** (pokeheartgold `src/trainer_data.c`), so
keep this in mind when editing `data/trainers/heartgold_soulsilver.js` by hand. Platinum has no such override. `data_objects` (`generate_heartgold_soulsilver_trainers.py`) has modelled this since 2026-05 and is the reference: the frontend's table had drifted from it, so compare against it before hand-fixing a trainer table.

**Checking a table against `data_objects`.** Compare field by field and settle disagreements with the decomp or ROM; neither side wins by default. Never copy a `data_objects` file over a frontend table:
- the frontend tables hold species `data_objects` does not (the challenge replacements such as Slither Wing, Mega Froslass, Testmoth) and keep older spellings (`Faint Attack`, `ThunderPunch`) that the move tables are keyed on;
- `rom_id` means different things (the frontend's is the game's internal id in gens 1 and 3), and `evolution_family` and `egg_moves` are laid out differently, so raw differences there are not errors;
- the overlay does not read `rare_item`, `common_item` or `base_experience` in gens 3-5, or `catch_rate` from a Pokédex table, so differences there do not reach the screen.

**gen4's `g4PokemonData` is a computed, not the table of that name.** `Overlay.vue` still imports it from `data/g4PokemonDataPlat.js`, but `this.g4PokemonData` and `vm.g4PokemonData` return `pokedex_dp`, `pokedex_plat` or `pokedex_hgss` by edition, so nothing reads the imported table and its learnsets are stale. Fix `data/pokedex/*.js`. `crystal-trainers-otto.js`, `g2trainers-short.js` and gen4's `g4MoveData.js` numbers are unread too (`g4MoveData` supplies move types only, and its power and PP are from later games).

**Stats that look wrong but are real, Platinum trainers.** A trainer's form is set after the Pokémon is built, with no stat recalculation (pokeplatinum `src/trainer_data.c`), so Beauty Devon's Sandy and Trash Wormadam battle with Plant stats. Volkner's Electivire has difficulty 2500, which overflows into the random-IV path, so its IVs are not all equal. `data_objects` models both.

**Style defaults.**
- `games/genN/data/style/*.json` are per-species layout defaults. A dev-mode edit in the running app rewrites
  them through `source.write`.
- File naming differs by generation:
  - gen2: `<Species>.json`
  - gen3: `<Game>_<number>.json`
  - gen4 and gen5: `<Game>_<Species>.json`
- `enemy_sprite_scales.json` works the same way.
- The dev server must not hot-update these files: a hot update re-mounts the overlay mid-edit, which is how
  Style Mode once lost its resize handle after the first Enter. The `SELF_WRITTEN` pattern in
  `electron.vite.config.js` drops their updates; a new written-back data file needs adding there too.
- **Don't use `server.watch.ignored` for this.** An unwatched file is never invalidated in Vite's cache, so
  every window reload until the dev server restarts gets the table as it was at startup (edits look "lost"),
  and the next sprite commit writes that stale table back over the file, wiping the session's edits.
- **Generated defaults** (2026-11-25). Every species Scott had not styled got a generated look (about 4,900 entries
  across gens 1-5; gen1's are `style` presets in `storage/Storage.json`). Rules: art centred on its body's weight
  (thin tails, wings and arms count less; eyes centred instead only for tall narrow art), feet on the Poké Ball
  line just behind the type icons, size by evolution stage then nudged by real height and base stat total, never
  drawn above the art's own resolution (upscaling blurs), floating species lifted, art mirrored where needed so it
  looks toward the game area (judged by eye, per family), overlay colour = the art's dominant colour unless it
  blends into the type background, then its next colour. They are ordinary defaults: editing one overwrites it.
- **`/pokemon-style`** (`tools/pokemon-style/`, skill in `.claude/skills/pokemon-style/`) holds the generator.
  `data/known.json` records every look it wrote and every look of Scott's it has learned from; `style.py diff`
  lists looks that match neither (his new edits), `generate --write` only rewrites looks still exactly as
  generated, and `LESSONS.md` keeps what each edit taught. Change the rules there, not by hand-editing style files.

**File names with spaces.** gen4 and gen5 have `data/type effectiveness array.js`, which needs quoting in shell commands.

## 7. Persistence

| What | Where | Owner |
|---|---|---|
| Per-generation and global settings (what the legacy apps kept in `localStorage`) | `<userData>/stp-overlay/data/user_state.json`, sections `gen1`…`gen5` and `global` | `core/persistence/userState.ts`; format in `src/shared/userStateFormat.ts` |
| gen1 overlay settings; per-species settings and metrics | `<userData>/stp-overlay/data/overlay_settings.json`, `data/<game>/<species>/` | `src/renderer/stores/*` via `stores/helper/files.ts` |
| gen2–5 user overrides | `user_*` keys in `user_state.json` | `games/genN/storage.ts` |
| Keyboard shortcut bindings (changes from the defaults) | `shortcuts` in each generation's section of `user_state.json` | `core/shortcuts/engine.ts` |
| Shipped style defaults | `games/genN/data/style/*.json` (§6) | `core/persistence/styleSettings.ts` (gen3 has its own manager) |
| Split CSVs | `<appRoot>/splits/` (folder names kept from the five legacy apps) | `core/persistence/splitFiles.ts` + `games/genN/splits.js` |
| Per-Pokémon presets (gen4 so far) | `<userData>/stp-overlay/data/presets/<game>/<species>/<name>.json`, one file each | `core/presets/presets.ts`, `core/settings/SoloPicker.vue`, `games/genN/presets.ts` |
| Legacy gen1 presets (read-only) | `<appRoot>/storage/Storage.json` | `logic/Storage.ts` |
| Pokémon box: one file per Pokémon, the box layout, the Box window's switches | `<userData>/stp-overlay/data/box/pokemon/<id>.stpmon`, `box/boxes.json`, `box/settings.json` | `src/main/box.ts` only (format `src/shared/box.ts`) |
| Player profiles (move stats from the router) | `<userData>/stp-overlay/data/profiles/<id>.json`, one file each; the active one is `active_profile` in the `global` section of `user_state.json` | `core/profile/profiles.ts`, `core/profile/merge.ts` |

`<userData>` is `%APPDATA%` on Windows and `~/Library/Application Support` on a Mac.

**Species looks, solo and evolution line** (gens 3-5). A species' look is stored twice: `<Game>_<Species>` (its solo look,
used while Evolution is off) and `<Game>_<FullyEvolved>-line-<Species>` (its look inside its evolution line, used while
Evolution is on); `<Game>_<FullyEvolved>-line` holds what the family shares (ability, nature, gender, Hidden Power).
"Copy Solo Style" (`core/overlay/soloStyleCopyMixin.ts`) copies the first into the second for the picked family member,
going through `loadEvolutionStyle` so the generation's defaults fill whatever the solo entry doesn't store. A solo
entry with no look fields (only `selected_evolution_species`, say) counts as no style, and the button stays hidden.
Since 2026-11-25 a line entry with no look fields falls back to the solo look when loaded
(`core/overlay/evolutionStyleFallback.ts`), and the first style edit in evolution mode copies the solo look into the
line entry before the edit lands, so the rest of the look survives.

**Presets** (2026-11-05). A preset belongs to one game + species, like the style storage, and a file for another game is refused.
- What it holds is the panel: every toggle, choice and slider by control id, unless the control says `preset: false`. A new control is saved without further work; mark it `preset: false` if it isn't about the run or the look (counters aren't saved because they aren't those kinds). `preset: "always"` keeps a value while `available` is false. What has no plain control is the generation's `PresetHost` (`games/genN/presets.ts`).
- Loading runs the controls' own `set`, in panel order, so a dependent control must come after the one it depends on (Hidden Power type before spread, texture before its sliders). The species' save watchers do the rest: a load replaces what the species has stored.
- `settle()` after each change is load-bearing. Those watchers skip while `is_loading_evolution_style` is true, so a value set during a species load shows but is never saved. Likewise a texture change resets plain filters set in the same tick. `npm run parity:presets` tests this against a fake overlay.
- With Evolution on, each family member has its own stored look, so the host carries them all (`family_looks`). Otherwise a refilm would change look at the first evolution.
- Trap: in a build run from source, the style store keeps only `GEN4_STYLE_PROPERTIES` of a species value (any other field written there is silently dropped; `selected_evolution_species` was, until #189). It lacks `iv_mode` and `manual_ivs`, so those two are not remembered across species changes there (they are in an installed build). A preset still restores them when loaded.

**Mid-run evolution** (gens 4-5, `core/overlay/leadEvolutionMixin.ts`, 2026-11-24). With Evolution on, the Solo
Pokemon follows the party lead when the lead is the run's own Pokemon (one of its personality values, `evolution_lead_pvs`,
recorded while the lead was the Solo Pokemon; a list because gen4 debounces the species and not the value, so a reset's
garbage value can be recorded next to the real one) and is now another member of the family. The check reads the party as
it is now and runs from the lead's species and personality-value handlers and on every `meta.state` change; don't
move it back to depending on the species event's old value or on the game state, which is how a HeartGold Rare
Candy evolution (Yanma to Yanmega) was missed. The Evolution flags are stored per Solo Pokemon (gen4
`evoState_<Game>_<Species>`, gen5 `<Game>_<Species>`), so the evolution writes them for the evolved species too;
before that, a `/refresh` or restart after any evolution turned Evolution off. Gen3 has its own handler (its
starter stays the base species).
Trap: the starter watcher draws the family member stored under the new starter's key (`<Game>_<Species>`
`selected_evolution_species`) when there is one, so the evolution writes the evolved species there first. A stale
choice (Yanma stored under Yanmega) left the old art on screen after "Evolving to: Yanmega" (2026-11-25). Check a
change here with `tools/markers/lead-evolution-wiring.ts` over a real memory log, and in the real app with
`tools/markers/mem-to-scenario.ts` -> `make-fixture.ts` -> `run.ts` (`tools/markers/README.md`).

**Form changes in play** (gens 4-7, 2026-12-12). Shaymin's Gracidea and night revert, Rotom's appliances, Giratina's
Griseous Orb, the Reveal Glass, DNA Splicers, Oricorio's nectar change only the party's form byte (gen4
`flags.alternate_forms`, gen5-7 `flags.alternate_form`), never the species, so no species event fires. Gens 4-5 watch
the byte and `checkLeadFormChange` (`leadEvolutionMixin.ts`) moves the Solo Pokemon to the form the game holds, as the
Form dropdown does, for the run's own Pokemon only. Trap: when the starter is handed over the byte still holds the
default form until the overlay stamps the picked one, so the check waits until the same personality value has led for
1.5 s; otherwise the hand-over would undo the user's pick. `resolveIncomingSpecies` still lets the pick win for a bare
species name (that's the hand-over rule). The 3DS overlay reads the byte through `partySpecies` (`gen6/logic/species.ts`).

**Player profiles** (2026-11-24). A profile file is `{ format: 1, id, name, picture, created, buckets }`. Each
bucket (one per game pair, `core/profile/buckets.ts`) holds the summed `player`/`enemy`/`other` counts and its
`runs`. A run keeps the battle ids it added (`battle_ids`) and the ones it only marked as handled
(`skipped_battle_ids`: seen while re-filming or on a test run, or after "Remove from profile"), plus the sum of what
it added (`counts`), so removing it subtracts exactly that. A removed run stays in the file with `removed: true`,
or the next reply would add its battles again. Nothing is written until a profile is made or the router reports a
battle; the first reported battle makes "Player 1" if there is no profile.

**Persisted key names are a contract.** Renaming one silently loses a user's settings, and harness oracle 4
flags it.

## 8. External systems

| System | Address | Code that talks to it |
|---|---|---|
| PokeAByte (memory tool) | `http://localhost:8085`, REST plus SignalR `/updates` | `packages/gameHookMapperClient.ts` |
| GameHook (alternative) | `http://127.0.0.1:61358/instances/0` | same client, auto-detected. Set with `STP_TOOL_URL` or `--tool-url` |
| Recording queuer | calls our control server on `:30159` | `src/main/control-server.ts`, `core/control/`, `games/genN/control.ts` |
| Super Shuckie (emulator) | `http://127.0.0.1:30158` | `core/stores/useEmulatorStatsStore.ts`, `core/logic/shuckieBookmarks.ts` |
| OBS | `ws://localhost:4455` | `core/logic/obs.ts` |
| Keyboard shortcuts | `uiohook-napi` keyboard hook (Windows and Mac) | `src/main/hotkeys.ts`, then `core/shortcuts/engine.ts` |
| Microphone (voice control) | `getUserMedia`, only while the mic button is on | `core/voice/voice.ts`, then `src/main/voice/` (§2) |
| air_cutter (video tool) | launches the app with `--cutter-*` | `src/main/cutter.ts`, `tools/cutter/` |
| The clock page (our own) | `http://127.0.0.1:30160/timer` | `src/main/timer-frame-server.ts`, `core/overlay/ClockFrame.ts` |
| pkmn_yellow_xp_router (move stats) | `http://127.0.0.1:30161`, only while it records | `src/main/routerFetch.ts` (asked from main: no CORS), `core/profile/tracker.ts`, `core/profile/ProfileBar.vue` |

`docs/external-contracts.md` specifies exactly what each of these sends and expects:
- control routes and `/status` fields;
- the split CSV format;
- OBS marker names.

Treat those as fixed interfaces. Another program depends on each one.

**Writes the game undoes.** Per-map data (gen5's `overworld.encounters_enabled`, Platinum's
`overworld.encounter_rates.walking`) is reloaded by the game as the player enters a map, often a few frames after
the map number changes, so a value written on the map change is overwritten. Write it on the map change *and* again
from a `.change` on the value itself (gen5 `encounter_toggle_here`, gen4 Platinum in `mounted`). Patch flags
(gen3 `overworld.encounters.*`, HG/SS `patch.stpEncounterRate`) are not reloaded.

**Debounced paths apply late.** gens 4-5 hold each path under `debouncePaths` for 10-15 animation frames, each on its
own timer, so values that arrive together can apply frames apart (a team count before its species). A value that
must show at once goes in `debounceExcept` (gen5's held item). The enemy team panel hides each picture until it
loads (`core/styles/enemyPanel.css`), so a picture named from a value not yet applied (`null.webp`) never shows.

**Shortcuts share their keys.** The keyboard hook only watches, as `keyhook.exe` did: every key still reaches
the program in front, so F24 pauses both the overlay's timer and the emulator, and OBS or a second overlay can use
the same keys. Electron's `globalShortcut` (Win32 `RegisterHotKey`), used for one day in 2026-10, took bound keys
from every other program and stopped the emulator pausing; don't go back to it. On the Mac the hook needs the
Accessibility permission: the first launch asks, every shortcut stays off with one `[hotkeys]` line, and they
work after a restart once it is allowed. The
app no longer uses `keyhook.exe` (until 2026-10 it did; `docs/hotkeys-without-keyhook-plan.md` says why). Only
the legacy apps in the parity sandbox still need the exe, as `resources/keyhook.exe`. `build.extraFiles` leaves
it out of the package.

**Building the Windows package.** `npm run build:win`, or `npm run build:unpack` and then
`npx electron-builder --win --prepackaged dist/win-unpacked` to zip a tree you already have.
**Scott runs the overlay from `dist\win-unpacked\stp-overlay.exe`** (2026-11-17): a build made for him to use must
leave the exe there (both commands above do). Close that exe before building, since the pack replaces the folder.
The zip is compressed (`build.compression: "normal"`, since 2026-10-14; it was `store`). The images are
already compressed and stay their size, but Electron and the code drop from about 308 MB to about 121 MB.

The package ships each image once. About half the pool is byte-identical copies across the `genN/` folders
(1.4 GB of 2.7 GB in 2026-10), which the renderer addresses per generation, so the source tree keeps them all.
`tools/build/after-pack.mjs` (`build.afterPack`) deletes the copies from the packed tree and lists each group,
kept file first, in `resources/image-copies.json`. On every launch, `ensureImagePool()` recreates any missing
copy as a hard link, or as a plain copy on a drive without hard links. This is safe only because nothing writes
into the pool at runtime: a write through one hard link would change every copy. `--prepackaged` skips the hook.
The app writes into its own folder on first launch (the copies, the junction below), so it needs a writable
install folder. The Windows zip has one; a read-only AppImage or a signed macOS bundle would not.

The app has to work wherever a user puts it, and two things depend on that (both from user reports, 2026-11):

- **The image junction can't be relied on.** It holds an absolute path, so moving or renaming the folder, or a new
  drive letter, leaves a dead link; junctions also exist only on NTFS, so a portable exFAT drive can't have one.
  `ensureImagePool()` replaces a stale junction on every launch. If there can't be one, or a real folder is in the
  way, it redirects `out/renderer/images/...` requests to the pool with `webRequest.onBeforeRequest`. The pool
  can't simply move to `out/renderer/images`: every update manifest lists it at `resources/images`. Delete a
  junction with `unlinkSync`, never `rm -r`. If images are still missing, the user gets an error box.
- **Image paths are case-sensitive under `npm run dev`, even on Windows.** Vite serves `public/` from a list of the real
  filenames, so `Fire.webp` is a 404 when the file is `fire.webp`, while the same path loads in a packaged build
  through `file://`. Type icon filenames are lowercase: lowercase a type name before building a path from it.
- **Font `url()`s must be quoted in the source CSS.** A `?inline` stylesheet gets each asset's absolute `file://`
  address, and `.href` leaves `(`, `)` and `'` as they are. Unquoted, a folder like `... (1)` or `Kyle's Games`
  ends the `url()` early: Chromium drops the rule and the text falls back to serif, while images, which use relative
  URLs, still load. `after-pack.mjs` fails the build on an unquoted one.

`npm run packaged:probe` covers both: `--exe=` a build moved after a first launch into a folder with those
characters, and `--no-junction` with an empty real folder at `out/renderer/images` to reach the redirect.

Make the zip **before** launching the packaged app, or run `packaged:probe` only after zipping. On first launch
the app restores the duplicate images and creates the `resources/app/out/renderer/images` junction. The zip
step stores the restored copies in full and follows the junction, storing the pool twice. If that junction is
already there, remove it with
`[System.IO.Directory]::Delete(path, $false)`, which deletes only the link; `rm -rf` would follow it. The
`!out/renderer/images` entry in `build.files` keeps the dev build's junction, which points into
`src/renderer/public/images`, out of the package. Before that entry was added, the package worked only on the
machine that built it.

## 9. Chapter markers, bookmarks and splits

- **Sending markers.**
  - `core/logic/shuckieBookmarks.ts` `sendChapterMarker` sends an OBS chapter plus a Super Shuckie bookmark.
  - `addSplitBookmark` handles split bookmarks.
  - Name formats are in `src/shared/splitBookmarks.ts`.
- **Marker names.**
  - gen1 keeps them in `games/gen1/markers.ts`.
  - gen2 hard-codes them inline in `Overlay.vue` (grep `sendChapterMarker`). gens 3–5 keep the battle markers in
    `games/genN/chapterMarkers.ts` (below) and the rest inline.
  - gen5 also writes `Level Up - <n>` / `Battle Level Up` (battle only, as gen2) and `Held Item - <name>`.
    It has no `Text Box` or `Turn`: the gen5 mappers expose no property for either. No `OUT - Wild` is written
    in any generation: Cutter closes a wild fight on `Enemy Fainted`, and an `OUT - Wild` would pair as a trainer OUT.
- **Battle markers are written only for a battle the game confirms** (2026-11-07 audit of 113 recordings: phantom
  trainer pairs outnumbered real battles 2.4 to 1 in Platinum and White 2, and Cutter cut fake battles up to 98
  minutes long). The opponent slot each generation reads is memory the game reuses between battles, so a value
  there is only a candidate:
  - **gen4** (`games/gen4/chapterMarkers.ts`): `battle.opponent.trainer` is BattleSystem.trainerIDs[1]. Its
    leftovers ("Dragon Tamer Geoffrey" 557, "Ninja Boy Joel" 70, HG/SS "Ace Trainer Gaven") come with a garbage
    `battle.opponent.team_count`; a real battle's is 1–6 within 4 frames. `meta.state` is no gate: it compares the
    battle's active Pokémon with party slot 0, so a switch reads Overworld. In-battle markers need the IN written and
    `battle.other.outcome_flags` ≠ 1.
  - **gen5** (`games/gen5/chapterMarkers.ts`): `battle.other.battle` is 21828 from battle setup to teardown; the
    leftover "Jude" / "Jaden" comes back in the frame it drops to 0. A trainer id the mapper's table lacks (White 2
    2103–2105) reads null and is written `IN - Trainer <id>`. Wild = no trainer written since the flag came on.
    `Enemy Fainted` watches all six `opponent.pkmn_ram` records (`active_pokemon` is slot 0 only).
  - **gen3** (`games/gen3/chapterMarkers.ts`): `pointers.sStpCallback1` is `BattleMainCB1` exactly while the battle
    screen runs (callback2, which the old markers followed, changes on every warp and menu). No more
    `IN/OUT - NOT_MAJOR_BATTLE`; RESET is written on `CB2_InitCopyrightScreenAfterBootup`.
  - gens 1–2 read battle state the game only sets in battle and had no phantoms.
  - `core/logic/battleMarkers.ts` `BattleMarkerTracker`: one battle open at a time; IN held 250 ms (gens 4–5, the
    delay Cutter's offsets are tuned to) and written only if the generation's check passes then; OUT once, under
    the IN's name, only for a written IN; an end inside the hold drops both. `SettleWindow` is the "memory is
    reloading" guard the Item markers use after resets, loads and party-size changes.
  - Timing of every marker that was right before is unchanged (same frame within PokeAByte's polling).
  - **Checking a change:** `tools/markers/` runs a generation's real wiring over a Super Shuckie replay's memory
    and compares it with the markers the overlay wrote into that replay (README there).
- **Item markers** ("Item - <name>") count copies (bag plus held), so every pickup or purchase writes one, not only the
  first. Gens 3 and 5: `games/genN/itemMarkers.ts` over `core/logic/itemMarkers.ts`; gen1 `markerHooks.ts`, gen2 inline,
  gen4 `chapterMarkers.ts`. A TM is marked only when none was owned. Gen 4 marks every item, the others a list. Gens 6-7
  write no Item markers yet.
  - The specs for the "Item" and "New Move" markers are `docs/CRITICAL_ITEM_CHAPTER_MARKER.md` and
    `docs/NEW_MOVE_CHAPTER_MARKER.md`. They cite legacy `app/frontend.js`, which is now gen2's `Overlay.vue`.
- **Autosplitting.**
  - gen1: `src/renderer/autosplitter/` with its tables in `games/gen1/data/`.
  - gen2–5: `games/genN/splits.js` plus `data/autosplitter*.js`.
  - Only the simple CSV is written (2026-10-14). Its name has no `-simple`, which makes it the name the old
    deprecated CSV had in gens 1–3. File names per generation: `docs/external-contracts.md` §5.
  - The `-simple` and `-full` files still in a `splits/` folder are from before that date. Nothing deletes them,
    so an old run in `finishes/` shows three files. That is not the app writing three today.
- **The battle-won handlers do several jobs in a row, with no error catching between them.** The split row, the
  post-battle panel, the Hall of Fame flag, the run end and the `finishes/` copy all run in order, so one thrown
  error silently skips everything after it (known-legacy-bugs.md #165).
- **Post-battle hold** (`core/overlay/postBattleHold.ts`, 2026-12-13). After a won trainer battle the right panel
  keeps the enemy team up until "Player defeated ...!" is complete and the trainer has slid back in, plus 4 frames,
  so the end of every battle has a frame with a clean right panel to freeze on. Only then does it fade to the
  post-battle Splits (`show_post_battle_splits()` waits for it) or back to the movepool. Each generation starts it
  where it sees the win; the frame counts per game are in that file. Leaving the battle (overworld), the next
  battle, or the operator picking a mode ends it.
  - The counts were measured from replays: the moment the overlay reacts was found with `memlog.cjs`, and the
    frames after it with `tools/frame-shots/` (screenshots, or per-frame screen changes, of a replay range). After
    the text and the slide-in the screen stands still until the next message, which is what to look for.
  - **Emerald's WON can come at "Foe fainted!", before the EXP messages**, which wait for the player, so a fixed
    count from it is wrong; Emerald waits for the trainer's sprite id (`screen.enemy_sprite.battlerSpriteIndex.enemyL`)
    instead. FireRed's WON comes right before "Player defeated", and its mapper reads that sprite at Emerald's
    address (nothing changes there), so it counts from WON.
- **gen1 repeated rival splits.** A rival fight can be seen where there is none (a replay had a phantom
  `RIVAL1` battle overlapping the Mt Moon Rocket after a reset, which logged a second "Rival1-Lab"). Comparisons
  keep the last split per trainer, so that overwrote the real Lab time. `games/gen1/hooks.ts` now skips a rival
  split already logged this run unless it is the latest split. The phantom battle's IN/OUT chapter markers
  still appear.
- **Replays and resets.** Super Shuckie attaches a replay and seeks to frame 0 before it goes to the resume point, so for a
  moment the game memory is the replay's start. That looks like a reset to every generation's detection. `/stats` is
  answered on Super Shuckie's frontend thread, so it can't report that window while a resume is running, but a request
  sent during it only returns when the resume is over. `confirmReset` (`core/logic/resetGuard.ts`) uses that: it waits,
  reads `/stats`, and drops the reset if the save data came back or Super Shuckie stayed busy. Each generation supplies
  what a reset empties: `playerId` (gens 1-2), the lead's `personalityValue` (gen3), `player.name` (gen5). Gen4 supplies
  nothing (`saveDataNeverTells`): Platinum, D/P and HG/SS read the whole save into memory at boot (decomps' `main.c`),
  so the save data is back within moments of a real reset too, and checking it dropped every real reset (HG/SS, found
  2026-11-08). Gen4 instead passes `before`, a reading of Super Shuckie's emulated clock (`total_elapsed_time`) at
  least 1.5 s old, from the readings its `/stats` poll records (`noteEmulatorClock`). The clock runs on through a
  reset the game does itself, and loading a replay moves it to the replay's position, so a jump (backwards, or more
  than 8x fast-forward explains) drops the reset. Needs the poll, so Shuckie Timer or Shuckie Counters on. A real reset counts about half a second late. Don't drop resets because a replay is *playing*
  (`is_playing_back`): the overlay is run against played-back replays, and the harness's Shuckie stand-in always says one is.
- **The champion's reset.** Beating the champion ends in a reset (the game's own after the credits, pokeheartgold
  `game_clear.c` `OS_ResetSystem`, or the runner's to skip them), which isn't counted. Where the champion isn't the
  last battle (HG/SS's two Champion Lance wins, Emerald's Wallace) the run goes on, so only that reset may be let
  through. One reset can trip detection more than once, so the exemption is a window (`isHallOfFameReset` in
  `core/logic/resetGuard.ts`, gens 3-4): the first reset after the champion opens it, and every reset in the next
  15 s is the same one. It used to be one-shot, and HG/SS's Hall of Fame room check cleared it without blocking, so
  a second trip counted (both Lance wins of h-pidgeot-line-2, 2026-11-15). The champion check is armed before the
  battle-won handler's split code, which can throw (known-legacy-bugs.md #165).
- **Comparing against a previous run.** `core/logic/splitComparison.ts` and `core/stores/useReplaySplitsStore.ts`.

## 10. Invariants

These hold across the codebase. Breaking one is a bug even if nothing visibly fails.

- **`core/` never imports from `games/`**, and gen2–5 never import gen1's top-level folders (`components/`,
  `stores/`, `logic/` and so on). No tool enforces this. Grep before you add an import.
- **The renderer does not use Node APIs** (`fs`, `path`, `child_process`, `crypto`). Files go through
  `window.api`. `nodeIntegration` is still on, so nothing stops you except this rule.
- **No `localStorage`.** All persistence is file-based (§7). The storage origin differs between dev and a
  packaged build, which is why it was retired.
- **Profiles are plain data.** `games/profiles.ts` and `mappers/*.ts` import no Vue, so the harness can load them
  under `tsx`. Every mapper write must be declared in the profile, or oracle 5 fails.
- **Unchanged means unchanged.** These are all compared by the harness or read by another program:
  - CSS classes and element ids;
  - persisted key names;
  - `/status` field names;
  - split CSV bytes;
  - marker names;
  - `console` output.
- **Some `GameModule` fields do nothing yet.**
  - Nothing in the shell reads `features`, `components`, `hooks`, `chapterMarkers` or `logCopyVariant`.
  - gen2–5 have no `shortcuts`; each overlay binds its own actions (§4 "Shortcuts").
  - Wiring new behaviour into these fields for gen2–5 does nothing until Phase 6 connects them.
- **The generated-code headers are out of date.** Files headed "generated by lift-genN.py, do not edit" are
  edited by hand now. The lift can't be re-run (§12).

## 11. Legacy quirks: keep the game's, fix the code's

This is decision 25 of the plan. The ledger is `docs/known-legacy-bugs.md`.

- **Game quirks** mirror the real game: its mechanics, its code, or how it presents information. **Keep them
  exactly.** Check the decompilation before touching one (paths in `AGENTS.md`).
  - Example: gen2 boosts Special Defense from badges only when the unboosted Special Attack is 206–432 or 661+.
  - That comes from pokecrystal's `BadgeStatBoosts`, and no other generation has it.
- **Code quirks** exist only because five apps were written at different times. Examples: a typo'd storage key,
  a guard present in one generation but not another, drifted copies of one helper. **Fix them**, in this order:
  1. Move the code verbatim first.
  2. Fix the quirk in its own separate change.
  3. Verify both with the harness.
  4. Record the fix in `docs/known-legacy-bugs.md`.
- **If you can't tell which kind a quirk is,** the decompilation decides: if the game does it, keep it.
- **A missing `.value` is not automatically a bug.** Mapper property objects define `toString()` (the value as
  text), so `prop == 3`, `prop < 206` and `prop / other` coerce to the number and work. `===`, `switch`, `+`
  (string concatenation) and a `null` value do not. Test the expression before logging it as a bug.

## 12. Verifying a change

From cheapest to most expensive:

| Check | Command | Cost | When |
|---|---|---|---|
| Typecheck | `npm run typecheck` | ~15 s | Always. Covers renderer, shared and preload, but **not** `src/main` |
| Drift | `npm run parity:drift` | ~3 s | Any gen2–5 overlay or mixin edit |
| Self-tests | `parity:selftest`, `parity:gamehook`, `parity:adapter`, `parity:bookmarks`, `parity:replay-splits`, `parity:reset-guard`, `parity:profiles`, `parity:debounce`, `parity:shortcuts`, `import:selftest` | seconds each, no build | When touching the client, bookmarks, splits, resets, shortcuts, import or player-profile code |
| Presets | `npm run parity:presets` | seconds | `core/presets/`; the fake overlay does not cover a real `PresetHost` (§7) |
| Voice | `npm run parity:voice` (needs a build); `npx tsx --tsconfig tsconfig.web.json tools/parity/voice-app.ts --gen=N` | ~1 min; ~2 min | Voice control, its phrases, or the shortcut action ids it uses (§2 `voice/`) |
| Action ids | `npm run parity:action-ids -- --out=<file>` before, `-- --compare=<file>` after | seconds, no build | When a change rebuilds a generation's shortcut actions (settings panel descriptors): no persisted id may go missing |
| Dead CSS | `npm run css:dead` (report), `-- --gen=N --write` | seconds, no build | After a change that stops using classes; the harness must then show no pixel/layout difference |
| Shared CSS | `npm run css:share` (report), `-- --write` | seconds, no build | After editing gens 3-5's `style.css` or `core/styles/shared-gen*.css`: moves rules identical in gens 3-5 (or 4-5) to the shared sheets only where the cascade can't change |
| Art-layer cost | `npm run parity:art-layers -- [--only=genN] [--target=unified@<dir>]` | minutes per generation, built app | Measuring paint/GPU cost of the full-screen art layers and the C10 side-by-side (`docs/ui-uniformity-plan.md` 5.7) |
| Harness, one generation | `npm run build`, then `npm run parity:all -- --only=genN` | ~2 min per fixture | Anything that changes what an overlay shows, writes or sends |

There are no unit tests and no linter; the self-tests and the harness are the tests.

**`src/main` has no typecheck.** `npx tsc --noEmit -p tsconfig.node.json --composite false` runs, but reports
errors that are already there (`mainWindow` possibly null, and others), so it can't be used as pass or fail. The
build does not check types. To check a main-process edit, compare that command's output before and after.

**Harness facts** (full reference: `docs/parity-harness.md`):
- It always runs the built app in `out/`, so run `npm run build` first.
- Harness runs must go one at a time.
- `STP_PARITY_DISPLAY_AT=x,y` (desktop coordinates of any point on a display) puts the harness window on that
  display instead of the primary one, so a run stays off the monitor Scott is working at. It must fit 1920x1080
  content at 100% scaling. Never make a test window always-on-top.
- The harness is no good for CPU/GPU numbers: its fake clock and CDP traffic cost more than the app. Measure the
  built app against the mock PokeAByte on another port (`--tool-url=`), with a visible window (Windows stops
  drawing a covered one; launch with `--disable-features=CalculateNativeWinOcclusion` so it can't). Compare
  **trace** totals (ms of thread work per second, per process) rather than OS CPU samples: on a busy machine the same
  state sampled 1-60% of a core, while traces repeat within a few percent. The smoke fixtures are synthetic (~4
  value changes/s); the gen2 recording is real play (~270/s median, ~950 peak). How, and the numbers:
  docs/performance-followups.md, fifth and sixth passes.
- The harness runs the app with `STP_TIMER_FRAME=off` (`run.ts`), so the overlay draws its own clock and the
  oracles compare what they always did; the clock frame (§2 `core/overlay`) never appears in a capture.
- Fixtures live in `tools/fixtures/genN/`. There is one synthetic smoke fixture each for gen1, gen3, gen4 and
  gen5. **gen2 has no committed fixture**; its one real recording is in the gitignored `tools/fixtures/raw/`.
- Baselines (`tools/baselines/`) are local and gitignored, so a machine may have none. `parity:all` then
  prints `NOBASE`.
- **Pixel noise (seen on the Mac).** gen4's faded box-art pictures in the settings panel (`.gameToggleImg`)
  can differ between two runs of the same build: the same ~100 pixels in every capture, pixels oracle only.
  If a diff shows only that, run each side again and compare the pairings before blaming the change.
  A second signature (2026-10-01): the blurred grass background behind gen4's species art rasterises in one
  of two states per run (up to 11 levels, ~1,900-2,800 pixels in every capture, pixels oracle only); two runs of
  one build landed in different states, so repeats of both sides are the only way to tell it from a change.
- The portable way to get a baseline:
  1. Build a `git worktree` of `HEAD` (before your change).
  2. Run it as target `unified@<dir>`.
  3. Run `unified` on your change.
  4. `npx tsx tools/parity/diff.ts <before> <after>`.

  If the worktree's `node_modules` is a junction to the repo's, delete the junction **before** removing the
  worktree: `git worktree remove --force` follows it and empties the real `node_modules`. From PowerShell,
  `[System.IO.Directory]::Delete("<worktree>\node_modules", $false)` removes only the link (a `cmd /c rmdir`
  from PowerShell can fail silently); check it is gone before deleting the folder.

  A `git archive` of `HEAD` built in a scratch folder works too. Leave the images out of the archive, and
  symlink `node_modules` and `src/renderer/public/images` (and, once built, `out/renderer/images`) back to the
  repo's copies.
- Capturing baselines from the legacy apps (`legacy:genN@25/@37`) and `packaged:probe` work **only on the
  Windows machine**. They need `A:\Programs\genN-stp-frontend`.

**Mac setup.** electron-vite 4 needs Node ≥ 22.12 (or 20.19+). With an older Node, `build` and `dev` fail,
but `typecheck` and the `tsx` self-tests still work. If `node_modules` is missing, run `npm ci` under Node 22
(about 10 s). If no Node 22 is installed, `npx -y node@22 -p process.execPath` fetches one into the npx cache
and prints its path; put that folder first on `PATH` for `build` and the harness. The harness runs on the Mac: `targets.ts` finds Electron through `require("electron")`, and a
1920×1080 content window fits the display.

**Old-Chromium comparisons.** The legacy apps ran Electron 25 (Chromium 114). To check a difference that only
shows under the old renderer, such as the synthetic-bold drift in known-legacy-bugs #40, run Electron 25 through
`npx`. On the Mac it is already in the npx cache (`~/.npm/_npx/*/node_modules/electron`).

**Tools you should not re-run.** These are one-time historical scripts, and they read `A:\Programs\...`:
- `tools/port/*` (except `check-undefined.ts`)
- `tools/assets/merge.ts`
- `tools/splits/consolidate.ts`

Re-running them would overwrite months of hand edits.

**Still in use.** `tools/assets/to-webp.ts` converts any new PNG to WebP. `tools/cutter/` is still in use.
`tools/build/after-pack.mjs` runs inside every electron-builder pack (§8, "Building the Windows package").

## 13. Documents, and which parts are live

| Document | Read it when |
|---|---|
| `docs/external-contracts.md` | Touching control routes, `/status`, split CSVs, markers or persistence |
| `docs/parity-harness.md` | Running or changing the harness. §1 covers the oracles, §7 the scripts, §9 the determinism fixes |
| `docs/known-legacy-bugs.md` | Anything that looks like a bug in gen2–5; recording a quirk fix |
| `docs/mapper-matrix.md`, `docs/genN-inventory.md` | Mapper, profile or detection work. The inventories list every property each generation reads and writes |
| `docs/game-support-gaps.md` | Adding or fixing support for a game or edition |
| `docs/performance-followups.md` | Performance work. It records what four passes did and what is still open |
| `docs/themes-plan.md` | Themes (per-generation looks). A proposed plan, not built yet |
| `docs/gen6-3ds-overlay-plan.md`, `docs/gen6-inventory.md` | Gen 6 / gen 7 (3DS) support. The plan (a first pass was built 2026-11-26; the chosen layout is `docs/gen6/mockup-a.png`) and the inventory: mapper edits, what the overlay reads, what is not built yet, how to log a 3DS replay |
| `docs/ui-uniformity-plan.md` | Making the generations look and behave alike, cutting CSS and template lines (decision 26 as a guideline). The order of work and Scott's open questions; `docs/ui-audit/A-E` hold the 2026-10-14 audit with file:line detail |
| `docs/ui-uniformity-log.md` | The uniformity work step by step (2026-10-14/15): a git tree snapshot per step and what the harness showed against the step before; for reviewing or committing the steps one at a time |
| `docs/shortcuts-menu-plan.md` | Shortcuts or the settings controls. The plan behind the Keyboard Shortcuts window and the per-generation action lists (built 2026-10-14), with an inventory of each generation's controls and the old F-key quirks |
| `docs/hotkeys-without-keyhook-plan.md` | Hotkeys. The plan that replaced `keyhook.exe`: Electron global shortcuts first (2026-10-13), then the `uiohook-napi` hook (2026-10-14) because global shortcuts took the keys from the emulator |
| `docs/updates.md` | Releases, the self-updater, packs and the manifest, rollback, and their tests |
| `docs/CRITICAL_ITEM_CHAPTER_MARKER.md`, `docs/NEW_MOVE_CHAPTER_MARKER.md` | OBS marker logic |
| `docs/inputs.lock.md`, `docs/queuer-unified.patch`, `docs/battle-timing-notes.animations.css` | Rarely. These are port inputs, the queuer-side patch, and timing notes |

**`docs/IMPLEMENTATION_PLAN.md` is mostly history.** The live parts:
- §2 target architecture. Its rules hold, though its file tree is dated.
- §4 CSS rules.
- **§5 Decisions.** Numbered 1–29. Cite them by number.
- §6 risks.
- §7g Phase 6 status.
- "Cross-generation drift" (how the allowlist works).
- "The image pool as lossless WebP".
- **"Phase 6 plan"** (the final section).

Everything else is a dated log: §1, Phases 0–5, §7–§7f, §8 and the dated feature sections. Read that part only
when you need to know *why* something was done.
