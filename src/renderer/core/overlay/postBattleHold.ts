/**
 * The post-battle hold: when a trainer battle is won, the right panel keeps the enemy team up until the victory
 * text ("Player defeated ...!") is complete and the trainer has slid back in, plus 4 frames, and only then fades to
 * the post-battle Splits or back to the movepool. Without it the fade started with the text, so no frame of the end
 * of a battle had a clean right panel to freeze on (Scott, 2026-12-13, HeartGold's Red).
 *
 * Every generation's moment ("the battle is won", the memory change the overlay already reacts to) comes before
 * the text on screen by a fixed number of frames, measured from Scott's replays (2026-12-13, frame by frame through
 * the headless replay reader; ARCHITECTURE §9 "Post-battle hold"):
 *
 * | generation | the moment | trainer in place, frames after it | hold |
 * |---|---|---|---|
 * | 1 (Red/Blue)   | `battle.lowHealthAlarm` turns "Disabled" | 95-106 | 108 |
 * | 2 (Crystal)    | `battle.info.lowHealthAlarm` turns "Disabled" | 80-84 | 88 |
 * | 3 (FireRed)    | `battleOutcome` turns WON (1) | 92-97 | 95 |
 * | 3 (Emerald)    | the trainer's sprite is created after WON (`screen.enemy_sprite.battlerSpriteIndex.enemyL`) | 48 | 52 |
 * | 4 (Pt, HG/SS)  | `meta.state` turns "From Battle" | 79-87 | 91 |
 * | 5 (Black)      | `meta.state` turns "From Battle" | 50-54 | 58 |
 *
 * Emerald's WON can come before the EXP messages, which wait for the player, so it waits for the trainer's sprite
 * instead (`wait()`, then `start()` from the sprite). FireRed's mapper reads that sprite at Emerald's address, so
 * FireRed counts from WON. Games without a replay of their own use their engine's number: Yellow as Red/Blue,
 * Gold/Silver as Crystal, Diamond/Pearl as Platinum, White and Black 2/White 2 as Black. Gen 6 changes the panel
 * only when the battle is over (`in_battle` off), after the text, and has no hold.
 *
 * The hold is counted in real time, at the handhelds' ~59.73 frames per second, so it is right for a run recorded at
 * normal speed (re-films are).
 */
import { reactive } from "vue";

export const POST_BATTLE_HOLD_FRAMES = {
    gen1: 108,
    gen2: 88,
    gen3FireRed: 95,
    /** Counted from the trainer's sprite, not from WON. */
    gen3EmeraldFromSprite: 52,
    gen4: 91,
    gen5: 58,
} as const;

/** The Game Boy's, the GBA's and (within 0.2%) the DS's frame length. */
const FRAME_MS = 1000 / 59.7275;

export interface PostBattleHold {
    /** The enemy team stays up; a post-battle Splits waits. */
    readonly active: boolean;
    /** Hold for `frames` from now (a hold already running is restarted). */
    start(frames: number): void;
    /** Hold with no end yet: `start()` gives it one, `end()` or `cancel()` ends it. */
    wait(): void;
    /** End it now: the panel fades, and a post-battle Splits that waited is shown. */
    end(): void;
    /** End it and drop a waiting Splits (the next battle started, or the operator picked a mode). */
    cancel(): void;
    /** A post-battle Splits asked for while holding: shown by `onSplits` when the hold ends. */
    deferSplits(): void;
    readonly splitsWaiting: boolean;
}

/** `onSplits` puts the post-battle Splits up (the generation's own override). */
export function createPostBattleHold(onSplits: () => void): PostBattleHold {
    const state = reactive({ active: false, splitsWaiting: false });
    let timer: ReturnType<typeof setTimeout> | null = null;
    const stopTimer = () => {
        if (timer !== null) clearTimeout(timer);
        timer = null;
    };
    const hold: PostBattleHold = {
        get active() { return state.active; },
        get splitsWaiting() { return state.splitsWaiting; },
        start(frames) {
            stopTimer();
            if (!(frames > 0)) {
                hold.end();
                return;
            }
            state.active = true;
            timer = setTimeout(() => hold.end(), Math.round(frames * FRAME_MS));
        },
        wait() {
            stopTimer();
            state.active = true;
        },
        end() {
            stopTimer();
            state.active = false;
            if (state.splitsWaiting) {
                state.splitsWaiting = false;
                onSplits();
            }
        },
        cancel() {
            stopTimer();
            state.active = false;
            state.splitsWaiting = false;
        },
        deferSplits() {
            state.splitsWaiting = true;
        },
    };
    return hold;
}
