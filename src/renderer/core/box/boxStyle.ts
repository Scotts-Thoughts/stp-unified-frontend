import type { BoxPokemon } from "../../../shared/box";
import { hasStyle } from "../overlay/evolutionStyleFallback";
import { sameFamily } from "../shiny/species";

/**
 * A custom starter's own look (2026-12-06). While a boxed Pokémon is loaded as the run's starter
 * (startRun.ts) and the overlay's Solo Pokémon is its species, the overlay's style fields (background,
 * art offset/scale/flip/rotation/saturation, overlay colour, UI saturation, frame) are kept on that
 * Pokémon instead of the species: they are saved into its `.stpmon` (`overlay_style`, through main's
 * `box:set-style`), so it carries its look when shared, and the species' own look is left as it was.
 *
 * Gens 2-5 save every species value through their `MyStorage` proxy (`games/genN/storage.ts`), which
 * calls `boxStyleGet`/`boxStyleSet` for its style keys: reads get the boxed look laid over the species
 * value, writes send the style fields here and keep the species' own. Run counters, splits, nature and
 * IVs in the same value stay with the species. Gen 1 keeps its look in the species file's `styling`
 * (`stores/useGameSpeciesData.ts`), which calls `boxStyleGen1Load`/`boxStyleGen1Save`.
 *
 * The look covers the boxed Pokémon's whole evolution family (2026-12-06): the overlay's starter follows the Pokémon
 * when it evolves, so a Ponyta that becomes Rapidash keeps its look. Each family member (and each evolution-mode key)
 * keeps its own entry; one that has none yet shows its species' art position with the boxed look's colours,
 * background and frame (`familyLook`), until it's styled.
 *
 * Nothing here is ever written to the shipped style files under `games/genN/data/style/`.
 */

/** The look fields, from the generations' `stylePropertyKeys` less the genes and evolution choices. */
export const BOX_STYLE_FIELDS: ReadonlySet<string> = new Set([
    "overlay_color", "ui_saturation",
    "imageXOffset", "imageYOffset", "imageScale", "imageFlip", "imageSat", "imageRotation",
    "backgroundTexture", "backgroundBlur", "backgroundHue", "backgroundScale", "backgroundUrl",
    "backgroundFlip", "backgroundXFlip", "use_custom_background", "backgroundXOffset", "backgroundYOffset",
    "backgroundBrightness", "backgroundContrast", "backgroundSaturation", "frame",
]);

interface Source {
    id: string;
    generation: number;
    species: string;
    styles: Record<string, Record<string, unknown>>;
}

let source: Source | null = null;
/** Is the overlay's Solo Pokémon the boxed species right now (startRun.ts asks the generation)? */
let soloIsBoxed: () => boolean = () => false;
let saveTimer: ReturnType<typeof setTimeout> | null = null;

/** startRun.ts: the loaded custom starter (or null), whenever it changes. */
export function setBoxStyleSource(mon: BoxPokemon | null, isSolo: () => boolean): void {
    if (source && (!mon || mon.id !== source.id)) flushBoxStyle();
    soloIsBoxed = isSolo;
    if (!mon) {
        source = null;
        return;
    }
    if (source?.id === mon.id) return;
    source = { id: mon.id, generation: mon.origin.generation, species: mon.species, styles: clone(mon.overlay_style ?? {}) };
}

function clone<T>(value: T): T {
    return JSON.parse(JSON.stringify(value));
}

function active(generation: number): Source | null {
    if (!source || source.generation !== generation) return null;
    try {
        return soloIsBoxed() ? source : null;
    } catch {
        return null;
    }
}

function lookOf(value: unknown): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    if (!value || typeof value !== "object") return out;
    for (const [field, v] of Object.entries(value as Record<string, unknown>)) if (BOX_STYLE_FIELDS.has(field)) out[field] = v;
    return out;
}

function scheduleSave(): void {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(flushBoxStyle, 500);
}

export function flushBoxStyle(): void {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = null;
    const s = source;
    if (!s) return;
    void window.api?.box?.setStyle?.(s.id, clone(s.styles))?.catch?.((error: unknown) => console.warn(`[box] couldn't save the custom starter's look: ${String(error)}`));
}

/** What a family member with no look of its own takes from the boxed look: everything but the art's placement. */
const SHARED_LOOK_FIELDS = [...BOX_STYLE_FIELDS].filter((field) => !field.startsWith("image"));

/**
 * The boxed look another key of the same game has, for a key with none yet: the boxed species' own entry
 * (`<Game>_<...>-line-<Species>` first, then `<Game>_<Species>`), else any. Only the shared fields.
 */
function familyLook(s: Source, key: string): Record<string, unknown> | null {
    const game = key.slice(0, key.indexOf("_") + 1);
    if (!game) return null;
    const keys = Object.keys(s.styles).filter((k) => k.startsWith(game) && hasStyle(s.styles[k]));
    const pick =
        keys.find((k) => k.endsWith(`-line-${s.species}`)) ??
        keys.find((k) => k === `${game}${s.species}`) ??
        keys[0];
    if (!pick) return null;
    const out: Record<string, unknown> = {};
    for (const field of SHARED_LOOK_FIELDS) if (s.styles[pick][field] !== undefined) out[field] = s.styles[pick][field];
    return Object.keys(out).length ? out : null;
}

/** Gens 2-5's `MyStorage` read of a style key: the boxed look over the species value. */
export function boxStyleGet(generation: number, key: string, value: unknown): unknown {
    const s = active(generation);
    if (!s) return value;
    let look: Record<string, unknown> | null | undefined = s.styles[key];
    if (!look) {
        // An evolution-mode entry with no look of its own is skipped for the species' own one
        // (evolutionStyleFallback.ts), so the fallback goes there and the species' art position is kept.
        if (key.includes("-line-") && !hasStyle(value)) return value;
        look = familyLook(s, key);
    }
    if (!look) return value;
    return { ...(value && typeof value === "object" ? (value as Record<string, unknown>) : {}), ...look };
}

/**
 * Gens 2-5's `MyStorage` write of a style key: the look fields go to the boxed Pokémon, and what is
 * returned (for the species) keeps the species' own look fields as `stored()` has them.
 */
export function boxStyleSet(generation: number, key: string, value: unknown, stored: () => unknown): unknown {
    const s = active(generation);
    if (!s || !value || typeof value !== "object") return value;
    const look = lookOf(value);
    if (Object.keys(look).length === 0) return value;
    s.styles[key] = { ...(s.styles[key] ?? {}), ...look };
    scheduleSave();
    const out: Record<string, unknown> = {};
    for (const [field, v] of Object.entries(value as Record<string, unknown>)) if (!BOX_STYLE_FIELDS.has(field)) out[field] = v;
    Object.assign(out, lookOf(stored()));
    return out;
}

/** Gen 1's species `styling` as last read from its file, per `<game>_<species>`, to write back unchanged. */
const gen1SpeciesStyling = new Map<string, unknown>();

/** Gen 1, after its species file is read: the boxed look (if it has one) instead of the species'. */
export function boxStyleGen1Load<T>(game: string, starter: string, styling: T): T {
    const key = `${game}_${starter}`;
    gen1SpeciesStyling.set(key, clone(styling));
    const s = active(1);
    if (!s || !sameFamily(s.species, starter)) return styling;
    const look = s.styles[`gen1:${key}`];
    return look ? (clone(look) as T) : styling;
}

/** Gen 1, before its species file is written: the look goes to the boxed Pokémon, the file keeps the species'. */
export function boxStyleGen1Save<T extends { styling: unknown }>(game: string, starter: string, state: T): T {
    const s = active(1);
    if (!s || !sameFamily(s.species, starter)) return state;
    const key = `${game}_${starter}`;
    s.styles[`gen1:${key}`] = clone(state.styling) as Record<string, unknown>;
    scheduleSave();
    return gen1SpeciesStyling.has(key) ? { ...state, styling: clone(gen1SpeciesStyling.get(key)) } : state;
}
