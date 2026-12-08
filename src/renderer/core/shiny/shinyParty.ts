import { shallowRef } from "vue";
import { boxSession } from "../box/party";
import { boxRunStatus } from "../box/startRun";
import { shinyPaletteKey } from "./shinyArt";
import { dexOf, familyOf, normalSpecies } from "./species";

export { dexOf, familyOf, normalSpecies };

/**
 * Which of the party is shiny, for the shiny species art (SpeciesArt.ts). Shininess is the Pokémon box's own reading
 * (each generation's `boxParty` reader, core/box/read.ts: gen 2's DV rule, gens 3-5's PID/trainer ID rule), from raw
 * mapper paths, which aren't reactive: so the party is read once a second while any species art is on screen, and at
 * once when the art's picture changes. Before the starter is received, a shiny custom starter picked in the Pokémon
 * box ("Start a run with this", core/box/startRun.ts `boxRunStatus`) makes its art shiny already, and with the
 * Evolution setting on, every picture of the shiny Pokémon's evolution family is shiny too. Gen 1 has no
 * shinies; gens 6-7 have no party reader yet.
 */
export interface ShinyMon {
    species: string;
    dex: number | null;
    shiny: boolean;
}

export interface ShinyParty {
    /** The colour table for the loaded game (shinyArt.ts). */
    paletteKey: string;
    mons: ShinyMon[];
}

export const shinyParty = shallowRef<ShinyParty | null>(null);

function readShinyParty(): ShinyParty | null {
    try {
        const session = boxSession();
        if (!session || session.generation < 2 || !session.reader) return null;
        const paletteKey = shinyPaletteKey(session.game);
        if (!paletteKey) return null;
        const mons: ShinyMon[] = [];
        for (const slot of session.reader(session.read, session.game)) {
            const p = slot.pokemon;
            if (p) mons.push({ species: p.species, dex: p.dex != null && p.dex > 0 ? p.dex : dexOf(p.species), shiny: p.shiny === true });
        }
        return { paletteKey, mons };
    } catch {
        return null;
    }
}

function same(a: ShinyParty | null, b: ShinyParty | null): boolean {
    if (!a || !b) return a === b;
    return a.paletteKey === b.paletteKey && a.mons.length === b.mons.length
        && a.mons.every((m, i) => m.species === b.mons[i].species && m.dex === b.mons[i].dex && m.shiny === b.mons[i].shiny);
}

export function refreshShinyParty(): void {
    const next = readShinyParty();
    if (!same(next, shinyParty.value)) shinyParty.value = next;
}

let users = 0;
let timer: ReturnType<typeof setInterval> | null = null;

/** Starts the once-a-second read (shared by every species art on screen); call the returned function to stop. */
export function watchShinyParty(): () => void {
    users++;
    if (users === 1) {
        refreshShinyParty();
        timer = setInterval(refreshShinyParty, 1000);
    }
    let stopped = false;
    return () => {
        if (stopped) return;
        stopped = true;
        users--;
        if (users === 0 && timer) {
            clearInterval(timer);
            timer = null;
            shinyParty.value = null;
        }
    };
}

/**
 * The party member a species picture shows, if it is shiny: matched by the picture's file name ("Ponyta.webp",
 * "Nidoran F.webp", form pictures "487-origin.webp" and "-Basculin-blue-striped.webp" by their number or first word).
 * When no party member is that species, a party member of the same evolution family counts (gens 3-5's Evolution
 * setting shows the family member picked in the settings), and the picture is recoloured as its own species.
 * When the party has none of the family either (the starter isn't received yet), the custom starter loaded from the
 * box counts in the same way, so a shiny one shows shiny from the start of the run.
 */
export function shinyMonForArt(src: string, party: ShinyParty | null): { dex: number; paletteKey: string } | null {
    if (!party) return null;
    const file = decodeURIComponent(src.split(/[\\/]/).pop() ?? "").replace(/\.[a-z]+$/i, "");
    const whole = normalSpecies(file);
    const first = file.replace(/^[-_\s]+/, "").split(/[-_\s]/)[0] ?? "";
    const firstNorm = normalSpecies(first);
    const exact = (m: { species: string }) => normalSpecies(m.species) === whole;
    const loose = (m: { species: string }, dex: number | null) => normalSpecies(m.species) === firstNorm || (dex != null && String(dex) === first);
    const artFamily = familyOf(file) ?? familyOf(first);
    const sameFamily = (m: { species: string }) => artFamily != null && familyOf(m.species) === artFamily;
    // The picture's own dex number: its name, else (a form picture) the matched Pokémon's.
    const artDex = (fallback: number | null) => dexOf(file) ?? (/^\d+$/.test(first) ? Number(first) : dexOf(first)) ?? fallback;

    // An exact name first, so "Porygon2.webp" is never taken for a Porygon.
    const mon = party.mons.find(exact) ?? party.mons.find((m) => loose(m, m.dex));
    if (mon) return mon.shiny && mon.dex != null ? { dex: mon.dex, paletteKey: party.paletteKey } : null;
    const relative = party.mons.find(sameFamily);
    if (relative) {
        const dex = artDex(null);
        return relative.shiny && dex != null ? { dex, paletteKey: party.paletteKey } : null;
    }
    const boxed = boxRunStatus.mon;
    if (!boxed?.shiny) return null;
    const boxedDex = boxed.dex != null && boxed.dex > 0 ? boxed.dex : dexOf(boxed.species);
    if (exact(boxed) || loose(boxed, boxedDex)) return boxedDex != null ? { dex: boxedDex, paletteKey: party.paletteKey } : null;
    if (sameFamily(boxed)) {
        const dex = artDex(null);
        return dex != null ? { dex, paletteKey: party.paletteKey } : null;
    }
    return null;
}
