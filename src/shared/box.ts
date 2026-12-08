/**
 * The Pokémon box (2026-12-05): Pokémon kept from earlier runs, one file each, in boxes of 30.
 *
 * Pure data and rules shared by the main process (src/main/box.ts, which owns the files) and
 * the renderer (core/box/: the Box window and the overlay's party reader). Everything here is
 * a file format other people's copies of the overlay read, so a field is only ever added,
 * never renamed: a shared `.stpmon` file has to open in an older or newer overlay.
 *
 * On disk, under `<userData>/data/box/`:
 *   pokemon/<id>.stpmon   one Pokémon (`BoxPokemon`, JSON)
 *   boxes.json            which Pokémon sits in which box and slot (`BoxLayout`)
 *   settings.json         the Box window's switches (`BoxSettings`)
 * "Export all boxes" zips exactly those (without settings.json).
 */

export const BOX_POKEMON_FORMAT = "stp-pokemon";
export const BOX_POKEMON_VERSION = 1;
export const BOX_LAYOUT_FORMAT = "stp-box-layout";
export const BOX_FILE_EXTENSION = "stpmon";
/** Slots in one box: 6 columns by 5 rows, as in the Gen 3 PC. */
export const BOX_COLUMNS = 6;
export const BOX_ROWS = 5;
export const BOX_SLOTS = BOX_COLUMNS * BOX_ROWS;
/** Boxes a new layout starts with; more are added on demand, with no limit. */
export const DEFAULT_BOX_COUNT = 8;
/**
 * Emerald's PC wallpapers, in the game's order (pokeemerald `src/data/wallpapers.h`), drawn from
 * `images/gen3/box/wallpaper-<name>.webp`. A box's `wallpaper` is an index into this list.
 */
export const BOX_WALLPAPER_NAMES = [
    "forest", "city", "desert", "savanna", "crag", "volcano", "snow", "cave",
    "beach", "seafloor", "river", "sky", "polkadot", "pokecenter", "machine", "plain",
] as const;
export const BOX_WALLPAPERS = BOX_WALLPAPER_NAMES.length;
/** New boxes cycle through the first four, as the game's own boxes do (MAX_DEFAULT_WALLPAPER). */
const DEFAULT_WALLPAPERS = 4;

export type BoxGender = "male" | "female" | "genderless";

/** Gen 3+ six-stat block (IVs, EVs). */
export interface SixStats {
    hp: number;
    atk: number;
    def: number;
    spa: number;
    spd: number;
    spe: number;
}

/** Gen 1-2 DVs. `hp` is not stored by the games; it is made from the low bits of the other four. */
export interface BoxDvs {
    hp: number;
    atk: number;
    def: number;
    spe: number;
    spc: number;
}

/** Gen 1-2 stat experience. */
export interface BoxStatExp {
    hp: number;
    atk: number;
    def: number;
    spe: number;
    spc: number;
}

export interface BoxMove {
    name: string;
    pp?: number | null;
    pp_ups?: number | null;
}

export interface BoxOrigin {
    /** The generation the Pokémon was read from (1-5). */
    generation: number;
    /** The mapper's game name ("Emerald", "Platinum", "Red and Blue"...). */
    game: string;
    ot_name: string | null;
    ot_id: number | null;
    /** Gen 3+ only. */
    ot_secret_id: number | null;
}

export interface BoxRun {
    game: string;
    finished_at: string;
}

/**
 * One Pokémon. The "core" traits (species, nickname, shininess, IVs/DVs, ability, nature,
 * gender, form, personality value) are what a new run keeps; the rest is how it was when it
 * was boxed (level, moves, EVs, stats...), shown in the Box window.
 */
export interface BoxPokemon {
    format: typeof BOX_POKEMON_FORMAT;
    version: number;
    /** Random, never reused; a file imported twice is the same Pokémon. */
    id: string;
    species: string;
    /** National Dex number, when the game told us. */
    dex: number | null;
    /** Alternate form number (gens 4-5), else null. */
    form: number | null;
    nickname: string;
    /** In gens 1-2 this is the Gen 2 rule on the DVs (Gen 1 shows no shininess, but the DVs carry it). */
    shiny: boolean;
    /** Null where the generation has no gender (Gen 1). */
    gender: BoxGender | null;
    origin: BoxOrigin;
    /** Gen 3+ personality value (PID). */
    personality: number | null;
    nature: string | null;
    ability: string | null;
    /** Gen 5's hidden-ability flag. */
    hidden_ability: boolean | null;
    /** Gen 3+. */
    ivs: SixStats | null;
    /** Gens 1-2. */
    dvs: BoxDvs | null;
    level: number;
    exp: number | null;
    /** Gen 3+. */
    evs: SixStats | null;
    /** Gens 1-2. */
    stat_exp: BoxStatExp | null;
    /** The stats as the summary screen showed them: hp (max), atk, def, spe and spa/spd (gens 2+) or spc (Gen 1). */
    stats: Record<string, number> | null;
    moves: BoxMove[];
    held_item: string | null;
    friendship: number | null;
    pokerus: number | null;
    added_at: string;
    /** How it got into the box. */
    source: "party" | "finished-run" | "file";
    /** Set when it was boxed at the end of a run. */
    run: BoxRun | null;
    /**
     * This Pokémon's own overlay look while it is a run's custom starter (core/box/boxStyle.ts): the
     * style fields of each storage key the overlay saved during its runs (`Platinum_Ponyta`, an
     * evolution-line key, gen 1's `gen1:<game>_<species>`). Absent until it is first styled.
     */
    overlay_style?: Record<string, Record<string, unknown>>;
}

export interface BoxEntry {
    name: string;
    wallpaper: number;
    /** BOX_SLOTS entries: a Pokémon id or null. */
    slots: (string | null)[];
}

export interface BoxLayout {
    format: typeof BOX_LAYOUT_FORMAT;
    version: number;
    boxes: BoxEntry[];
}

export interface BoxSettings {
    /** Box the solo Pokémon automatically when a run is finished (not on test runs or while re-filming). */
    auto_add_finished_runs: boolean;
    /**
     * The boxed Pokémon the next run starts with ("Start a run with this"), or null. The overlay
     * fills in its starter settings from it and stamps its shininess, nickname and (when
     * `keep_ot`) its original trainer on the starter (core/box/startRun.ts).
     */
    next_run: BoxNextRun | null;
}

export interface BoxNextRun {
    id: string;
    /** Keep the Pokémon's original trainer name and ID; off gives it to the new game's player. */
    keep_ot: boolean;
}

export const DEFAULT_BOX_SETTINGS: Readonly<BoxSettings> = Object.freeze({ auto_add_finished_runs: false, next_run: null });

/** A stored `overlay_style`, or null when it isn't one (plain objects of plain values only). */
export function normaliseOverlayStyle(value: unknown): Record<string, Record<string, unknown>> | null {
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const out: Record<string, Record<string, unknown>> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
        if (key.length > 200 || !entry || typeof entry !== "object" || Array.isArray(entry)) continue;
        out[key] = JSON.parse(JSON.stringify(entry));
    }
    return out;
}

/** A stored `next_run`, or null when it isn't one. */
export function normaliseNextRun(value: unknown): BoxNextRun | null {
    if (!value || typeof value !== "object") return null;
    const id = (value as any).id;
    if (typeof id !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) return null;
    return { id, keep_ot: (value as any).keep_ot === true };
}

/** Everything the Box window shows. */
export interface BoxState {
    layout: BoxLayout;
    pokemon: Record<string, BoxPokemon>;
    settings: BoxSettings;
    /** Where the box folder is, for the "Open box folder" button's tooltip. */
    folder: string;
    /**
     * The recording queuer is driving this overlay (it has called the control server since the app
     * started). While it is, `next_run` is not applied: the queue item names its own starter, nature and
     * ability, and a boxed custom starter would replace them (2026-12-07, Hippowdon queue stopped by a
     * boxed Ponyta). Restart the overlay to use the custom starter again.
     */
    queue_active?: boolean;
}

/** What an import or a party pick did, for the Box window to say. */
export interface BoxImportResult {
    added: string[];
    duplicates: string[];
    failed: string[];
    cancelled?: boolean;
}

/** One party slot as the overlay reads it: the Pokémon, or why it can't be boxed. */
export interface BoxPartySlot {
    slot: number;
    pokemon: BoxPokemon | null;
    error?: string;
}

export interface BoxPartyReply {
    ok: boolean;
    /** Why there is no party: no game loaded, a generation without a reader... */
    error?: string;
    game?: string;
    generation?: number;
    party?: BoxPartySlot[];
}

// ---------------------------------------------------------------------------------------------

export function newBoxPokemonId(): string {
    const bytes = new Uint8Array(8);
    globalThis.crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function emptyBox(index: number): BoxEntry {
    return { name: `BOX ${index + 1}`, wallpaper: index % DEFAULT_WALLPAPERS, slots: new Array(BOX_SLOTS).fill(null) };
}

export function newLayout(): BoxLayout {
    return { format: BOX_LAYOUT_FORMAT, version: 1, boxes: Array.from({ length: DEFAULT_BOX_COUNT }, (_, i) => emptyBox(i)) };
}

const isObject = (value: unknown): value is Record<string, any> => typeof value === "object" && value !== null && !Array.isArray(value);
const num = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);
const str = (value: unknown): string | null => (typeof value === "string" ? value : null);
const bool = (value: unknown): boolean | null => (typeof value === "boolean" ? value : null);

function block<T extends string>(value: unknown, keys: readonly T[]): Record<T, number> | null {
    if (!isObject(value)) return null;
    const out = {} as Record<T, number>;
    for (const key of keys) {
        const n = num(value[key]);
        if (n === null) return null;
        out[key] = n;
    }
    return out;
}

const SIX = ["hp", "atk", "def", "spa", "spd", "spe"] as const;
const FIVE = ["hp", "atk", "def", "spe", "spc"] as const;

/**
 * Checks a parsed `.stpmon` file and fills what an older file may lack. Throws a message for
 * the user when it is not a Pokémon file. Unknown fields are kept, so a file from a newer
 * overlay keeps what this one does not understand.
 */
export function normaliseBoxPokemon(value: unknown): BoxPokemon {
    if (!isObject(value) || value.format !== BOX_POKEMON_FORMAT) throw new Error("not an STP Pokémon file");
    const version = num(value.version) ?? 1;
    const species = str(value.species);
    if (!species) throw new Error("the file names no species");
    const originIn = isObject(value.origin) ? value.origin : {};
    const generation = num(originIn.generation);
    if (generation === null || generation < 1) throw new Error("the file doesn't say which generation it came from");
    const gender = value.gender === "male" || value.gender === "female" || value.gender === "genderless" ? value.gender : null;
    const source = value.source === "party" || value.source === "finished-run" || value.source === "file" ? value.source : "file";
    const id = typeof value.id === "string" && /^[0-9a-zA-Z_-]{4,64}$/.test(value.id) ? value.id : newBoxPokemonId();
    const moves = Array.isArray(value.moves)
        ? value.moves.filter((m: unknown) => isObject(m) && typeof m.name === "string").map((m: any) => ({ name: m.name, pp: num(m.pp), pp_ups: num(m.pp_ups) }))
        : [];
    let stats: Record<string, number> | null = null;
    if (isObject(value.stats)) {
        stats = {};
        for (const [key, n] of Object.entries(value.stats)) if (typeof n === "number" && Number.isFinite(n)) stats[key] = n;
    }
    const run = isObject(value.run) && typeof value.run.game === "string" ? { game: value.run.game, finished_at: str(value.run.finished_at) ?? "" } : null;
    return {
        ...value,
        format: BOX_POKEMON_FORMAT,
        version,
        id,
        species,
        dex: num(value.dex),
        form: num(value.form),
        nickname: str(value.nickname) ?? species,
        shiny: value.shiny === true,
        gender,
        origin: {
            generation,
            game: str(originIn.game) ?? "",
            ot_name: str(originIn.ot_name),
            ot_id: num(originIn.ot_id),
            ot_secret_id: num(originIn.ot_secret_id),
        },
        personality: num(value.personality),
        nature: str(value.nature),
        ability: str(value.ability),
        hidden_ability: bool(value.hidden_ability),
        ivs: block(value.ivs, SIX),
        dvs: block(value.dvs, FIVE),
        level: Math.max(1, Math.min(100, Math.round(num(value.level) ?? 1))),
        exp: num(value.exp),
        evs: block(value.evs, SIX),
        stat_exp: block(value.stat_exp, FIVE),
        stats,
        moves,
        held_item: str(value.held_item),
        friendship: num(value.friendship),
        pokerus: num(value.pokerus),
        added_at: str(value.added_at) ?? new Date().toISOString(),
        source,
        run,
    } as BoxPokemon;
}

/** Parses a layout file, or returns null when it is not one. */
export function normaliseLayout(value: unknown): BoxLayout | null {
    if (!isObject(value) || value.format !== BOX_LAYOUT_FORMAT || !Array.isArray(value.boxes)) return null;
    const boxes = value.boxes.map((box: unknown, i: number): BoxEntry => {
        const entry = isObject(box) ? box : {};
        const slots = Array.isArray(entry.slots) ? entry.slots.slice(0, BOX_SLOTS).map((s: unknown) => (typeof s === "string" ? s : null)) : [];
        while (slots.length < BOX_SLOTS) slots.push(null);
        const wallpaper = num(entry.wallpaper);
        return {
            name: (str(entry.name) ?? `BOX ${i + 1}`).slice(0, 16),
            wallpaper: wallpaper !== null && wallpaper >= 0 && wallpaper < BOX_WALLPAPERS ? Math.floor(wallpaper) : i % DEFAULT_WALLPAPERS,
            slots,
        };
    });
    return { format: BOX_LAYOUT_FORMAT, version: 1, boxes: boxes.length ? boxes : newLayout().boxes };
}

/** The first empty slot at or after box `fromBox` (wrapping), adding a box when every box is full. */
export function placeInFirstFree(layout: BoxLayout, id: string, fromBox = 0): { box: number; slot: number } {
    const count = layout.boxes.length;
    for (let step = 0; step < count; step++) {
        const b = (fromBox + step) % count;
        const slot = layout.boxes[b].slots.indexOf(null);
        if (slot >= 0) {
            layout.boxes[b].slots[slot] = id;
            return { box: b, slot };
        }
    }
    const box = emptyBox(count);
    box.slots[0] = id;
    layout.boxes.push(box);
    return { box: count, slot: 0 };
}

/**
 * Makes the layout agree with the files: drops ids with no file and duplicates, and places
 * any file the layout doesn't list. Returns true when it changed something.
 */
export function repairLayout(layout: BoxLayout, ids: Iterable<string>): boolean {
    const known = new Set(ids);
    const seen = new Set<string>();
    let changed = false;
    for (const box of layout.boxes) {
        box.slots = box.slots.map((id) => {
            if (id === null) return null;
            if (!known.has(id) || seen.has(id)) {
                changed = true;
                return null;
            }
            seen.add(id);
            return id;
        });
    }
    for (const id of known) {
        if (!seen.has(id)) {
            placeInFirstFree(layout, id);
            changed = true;
        }
    }
    return changed;
}

export function findInLayout(layout: BoxLayout, id: string): { box: number; slot: number } | null {
    for (let b = 0; b < layout.boxes.length; b++) {
        const slot = layout.boxes[b].slots.indexOf(id);
        if (slot >= 0) return { box: b, slot };
    }
    return null;
}

/** A file name for an exported Pokémon: `Nickname (Species).stpmon`, safe on Windows and the Mac. */
export function boxFileName(mon: BoxPokemon): string {
    const clean = (s: string) => s.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "").replace(/\s+/g, " ").trim().replace(/[. ]+$/, "");
    const nick = clean(mon.nickname || mon.species);
    const species = clean(mon.species);
    const base = nick && nick.toLowerCase() !== species.toLowerCase() ? `${nick} (${species})` : species || "Pokemon";
    return `${base}${mon.shiny ? " shiny" : ""}.${BOX_FILE_EXTENSION}`;
}
