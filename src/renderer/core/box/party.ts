import type { BoxPartyReply, BoxPokemon } from "../../../shared/box";
import type { BoxPartyReader, PropReader } from "./read";

/**
 * The overlay's side of the Pokémon box (core/box/): reading the party of the loaded game for
 * the Box window's "Import from party", and boxing the solo Pokémon when a run is finished.
 * `core/` never imports the shell or a generation, so main.ts registers what is loaded.
 */
export interface BoxContext {
    /** The loaded game, or null on the box-art screen. */
    session(): { generation: number; game: string; reader: BoxPartyReader | null; read: PropReader } | null;
}

let context: BoxContext | null = null;
let unsubscribe: (() => void) | null = null;

export function setBoxContext(value: BoxContext): void {
    context = value;
    unsubscribe?.();
    unsubscribe = window.api?.box?.onPartyRequest?.(() => readParty()) ?? null;
}

/** The loaded game as the box sees it (generation, edition, party reader, raw reads), or null. Also used by the shiny
 * species art (core/shiny/shinyParty.ts). */
export function boxSession(): ReturnType<BoxContext["session"]> {
    return context?.session() ?? null;
}

export function readParty(): BoxPartyReply {
    const session = context?.session();
    if (!session) return { ok: false, error: "No game is loaded in the overlay. Load the game in Super Shuckie first." };
    if (!session.reader) return { ok: false, error: `Importing isn't available for this game yet (Gen ${session.generation}).`, game: session.game, generation: session.generation };
    try {
        const party = session.reader(session.read, session.game);
        for (const slot of party) {
            if (slot.pokemon) {
                slot.pokemon.origin.generation = session.generation;
                slot.pokemon.origin.game = slot.pokemon.origin.game || session.game;
            }
        }
        return { ok: true, game: session.game, generation: session.generation, party };
    } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error), game: session.game, generation: session.generation };
    }
}

/**
 * A run was finished (gen1 `hooks.ts`, gens 2-5's `run_complete` watcher). Picks the party
 * member that is the run's Pokémon (its species, else the lead) and hands it to main, which
 * boxes it only when "Add my Pokémon to the box when I finish a run" is on. Never throws:
 * a box problem must not touch the run's own end-of-run work.
 */
export function boxFinishedRun(species: string | null | undefined): void {
    try {
        const reply = readParty();
        if (!reply.ok || !reply.party) return;
        const mons = reply.party.map((slot) => slot.pokemon).filter((p): p is BoxPokemon => !!p);
        if (mons.length === 0) return;
        const wanted = (species ?? "").toLowerCase();
        const mon = (wanted && mons.find((p) => p.species.toLowerCase() === wanted)) || mons[0];
        const finished: BoxPokemon = {
            ...mon,
            source: "finished-run",
            run: { game: reply.game ?? mon.origin.game, finished_at: new Date().toISOString() },
        };
        void window.api?.box?.finishedRun?.(finished)?.catch?.(() => undefined);
    } catch (error) {
        console.warn(`[box] couldn't read the finished run's Pokémon: ${error instanceof Error ? error.message : String(error)}`);
    }
}
