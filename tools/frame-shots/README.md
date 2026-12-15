# frame-shots

What a replay shows on screen, frame by frame, with no window: the Router's headless replay reader
(`A:\pkmn_yellow_xp_router\tools\replay_to_route\worker`, which this copies) plus two options. Used to measure
the post-battle hold (`src/renderer/core/overlay/postBattleHold.ts`, ARCHITECTURE §9).

```
frame-shots --replay <r.replay> --rom <rom> --allow-mismatch --shots <from> <to> <dir> [--every n]
    JPEGs of frames from..to (every n-th) into <dir>, all screens stacked (DS: top above bottom)
frame-shots --replay <r.replay> --rom <rom> --allow-mismatch --diffs --shots <from> <to> ""
    "<frame> <pixels changed since the previous frame>" per frame, on stderr (stdout carries the protocol)
```

Find the frame to start from with `tools/markers/memlog.cjs` (the same frame numbers) or a replay's SPLIT bookmarks
(`tools/markers/bookmarks.mts`). Tile JPEGs for a look with ffmpeg's concat demuxer and `tile=7x3`.

**Build** (Windows; the emulator cores are MinGW archives, as for the Router's worker):

```
PATH="/c/msys64/ucrt64/bin:$PATH" CARGO_TARGET_DIR=<scratch>/target cargo build --release --manifest-path tools/frame-shots/Cargo.toml
```

It needs Super Shuckie's checkout at `A:\Programs\supershuckie`, built once (see `Cargo.toml`). No 3DS: like the
Router's worker it has no 3DS core wired up.
