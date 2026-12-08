import {
    BOX_POKEMON_FORMAT,
    BOX_POKEMON_VERSION,
    newBoxPokemonId,
    type BoxDvs,
    type BoxGender,
    type BoxMove,
    type BoxPartySlot,
    type BoxPokemon,
} from "../../../shared/box";
import { hpDv } from "../logic/starterIvs";

/**
 * Helpers for the generations' party readers (`games/genN/boxParty.ts`): each reads its own
 * mapper's paths and builds `BoxPokemon`s with these, so the traits are worked out the same
 * way everywhere. The reader is handed raw mapper properties, not the canonical view.
 */

/** A mapper property by its raw path (`player.team.0.species`), as the client holds it. */
export type PropReader = (path: string) => { value: any; bytes?: number[] | null } | null | undefined;

/** What a generation's module provides (`GameModule.boxParty`). */
export type BoxPartyReader = (read: PropReader, game: string) => BoxPartySlot[];

export const value = (read: PropReader, path: string): any => read(path)?.value ?? null;
export const number = (read: PropReader, path: string): number | null => {
    const v = read(path)?.value;
    return typeof v === "number" && Number.isFinite(v) ? v : null;
};
export const text = (read: PropReader, path: string): string | null => {
    const v = read(path)?.value;
    if (typeof v !== "string") return null;
    const trimmed = v.replace(/\u0000/g, "").trim();
    return trimmed === "" ? null : trimmed;
};

/** A held item or move name, or null for the games' "nothing" values. */
export function named(v: unknown): string | null {
    if (typeof v !== "string") return null;
    const s = v.trim();
    if (s === "" || /^(none|nothing|no item|no_item|-+|\?+|0)$/i.test(s)) return null;
    return s;
}

export function moveList(entries: { name: unknown; pp?: unknown; pp_ups?: unknown }[]): BoxMove[] {
    const out: BoxMove[] = [];
    for (const entry of entries) {
        const name = named(entry.name);
        if (!name) continue;
        out.push({
            name,
            pp: typeof entry.pp === "number" ? entry.pp : null,
            pp_ups: typeof entry.pp_ups === "number" ? entry.pp_ups : null,
        });
    }
    return out;
}

/** Gen 2's shininess rule on the DVs (pokecrystal `CheckShininess`): Def, Spe and Spc 10, Atk 2/3/6/7/10/11/14/15. */
export function gen2Shiny(dvs: { atk: number; def: number; spe: number; spc: number }): boolean {
    return dvs.def === 10 && dvs.spe === 10 && dvs.spc === 10 && (dvs.atk & 2) === 2;
}

/** Gen 3+ shininess: (TID xor SID xor PID-high xor PID-low) below 8. */
export function gen3Shiny(pid: number, tid: number, sid: number): boolean {
    return ((tid ^ sid ^ (pid >>> 16) ^ (pid & 0xffff)) & 0xffff) < 8;
}

/** Gen 1-2 DVs with the HP DV the games derive from the other four. */
export function dvsWithHp(atk: number, def: number, spe: number, spc: number): BoxDvs {
    return { hp: hpDv({ atk, def, spe, spc }), atk, def, spe, spc };
}

/**
 * Gen 3's gender from the PID and the species' ratio as the gen3 dex data spells it
 * ("Percent Female(12.5)", "Mon Male", "Mon Female", "Mon Genderless"). Female when the PID's
 * low byte is below the ratio byte (pokeemerald `GetGenderFromSpeciesAndPersonality`).
 */
export function gen3Gender(pid: number, ratio: string | null | undefined): BoxGender | null {
    if (!ratio) return null;
    if (/genderless/i.test(ratio)) return "genderless";
    if (/mon male/i.test(ratio)) return "male";
    if (/mon female/i.test(ratio)) return "female";
    const percent = Number(/\(([\d.]+)\)/.exec(ratio)?.[1]);
    const threshold = ({ 12.5: 31, 25: 63, 50: 127, 75: 191 } as Record<number, number>)[percent];
    if (threshold === undefined) return null;
    return (pid & 0xff) < threshold ? "female" : "male";
}

/** Fills the parts every reader shares. */
export function boxPokemon(fields: Omit<BoxPokemon, "format" | "version" | "id" | "added_at" | "source" | "run">): BoxPokemon {
    return {
        format: BOX_POKEMON_FORMAT,
        version: BOX_POKEMON_VERSION,
        id: newBoxPokemonId(),
        ...fields,
        added_at: new Date().toISOString(),
        source: "party",
        run: null,
    };
}

/** Runs one slot's reader, turning a throw into the slot's error. */
export function readSlot(slot: number, build: () => BoxPokemon | null): BoxPartySlot {
    try {
        const pokemon = build();
        return pokemon ? { slot, pokemon } : { slot, pokemon: null, error: "empty" };
    } catch (error) {
        return { slot, pokemon: null, error: error instanceof Error ? error.message : String(error) };
    }
}
