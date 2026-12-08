import { reactive } from "vue";
import type { BoxPokemon, BoxState } from "../../../shared/box";
import { clampDvs, clampIvs, IV_MODE } from "../logic/starterIvs";
import { sameFamily } from "../shiny/species";
import { setBoxStyleSource } from "./boxStyle";
import { gen3Shiny } from "./read";

/**
 * "Start a run with this" (the Box window, 2026-12-05). The boxed Pokémon is the run's solo Pokémon:
 *
 *   1. The overlay's own starter settings are filled in from it (species, nature, gender, ability, Manual
 *      IVs or DVs), so the game makes the starter and the overlay's usual starter write gives it those
 *      genes, the starter's level and exp, that level's moves, 0 EVs, recalculated stats and a good
 *      checksum. Each generation does that in `games/genN/boxStart.ts` (`GameModule.boxStart`).
 *   2. That starter write then asks this file for what the settings can't hold: the PID that keeps the
 *      nature, gender and ability slot but has the boxed Pokémon's shininess under the starter's trainer
 *      ID (`boxRunPid`, gens 3-4; gen 5 `boxRunGen5Bytes`), its nickname, and with "Keep original
 *      trainer" its OT name and ID (`boxRunExtras`).
 *
 * The choice lives in main's box settings (`next_run`) and stays until it's cleared, so a reset stamps
 * the same Pokémon again. Pressing the button fills the loaded overlay at once; the overlay's settings
 * panel then shows a "custom starter" banner (BoxRunBanner.vue) whose Unload clears it and puts the
 * starter's previous genes back (`BoxStarterHooks.restore`). For now only a Pokémon from the same generation can start a run; moving
 * between generations is the next step.
 */

export interface BoxRun {
    mon: BoxPokemon;
    keepOt: boolean;
}

/**
 * A generation's side of it (`games/genN/boxStart.ts`, `GameModule.boxStart`). `fill` switches the
 * starter to the boxed species, then returns that species' genes as they were (a plain JSON value)
 * before putting the boxed Pokémon's over them; `restore` puts those back when the custom starter is
 * unloaded, so the run gets a regular Pokémon of that species again.
 */
export interface BoxStarterHooks {
    fill(vm: any, mon: BoxPokemon): Promise<unknown>;
    restore(vm: any, previous: unknown): void;
    /** The overlay's Solo Pokémon species now: the custom starter's own look applies only while it is the boxed one (boxStyle.ts). */
    species(vm: any): string | null;
    /** Shows the look stored for the current Solo Pokémon again (after a custom starter is loaded or unloaded). */
    reloadLook(vm: any): void;
}

export interface BoxRunHost {
    /** The loaded game, or null. */
    session(): { generation: number; game: string } | null;
    /** The mounted overlay component, or null. */
    overlay(): any;
    /** The loaded module's starter hooks, if it has them. */
    boxStart(): BoxStarterHooks | null;
    /**
     * A raw mapper property by its mapper path (`mapper.get`), as the party readers use. The overlay's
     * `game.properties` only holds the paths its mapper profile lists, and those don't include the
     * trainer ID, secret ID, nickname or OT name, so the box reads and writes them here.
     */
    prop(path: string): any;
    /** The mapper's by-bits write (`set-properties-by-bits`), with raw mapper paths. */
    setBits?(list: { path: string; value: unknown; freeze: boolean }[]): Promise<unknown>;
}

/** What the overlay's "custom starter" banner shows (core/box/BoxRunBanner.vue). */
export const boxRunStatus = reactive({
    /** The boxed Pokémon loaded as this game's starter, or null. */
    mon: null as BoxPokemon | null,
    keepOt: false,
});

let host: BoxRunHost | null = null;
/** The PID `boxRunPid` last worked out, written again as bytes by `boxRunExtras` (gens 3-4). */
let stampedPid: number | null = null;
let run: BoxRun | null = null;
let applied = "";
let unsubscribe: (() => void) | null = null;

/** The genes the starter had before the boxed Pokémon's, per game, kept across restarts. */
const PREVIOUS_KEY = "stp-box-run-previous";
interface Previous {
    key: string;
    previous: unknown;
}
function readPrevious(): Previous | null {
    try {
        const value = JSON.parse(window.localStorage.getItem(PREVIOUS_KEY) ?? "null");
        return value && typeof value.key === "string" ? value : null;
    } catch {
        return null;
    }
}
function writePrevious(value: Previous | null): void {
    try {
        if (value) window.localStorage.setItem(PREVIOUS_KEY, JSON.stringify(value));
        else window.localStorage.removeItem(PREVIOUS_KEY);
    } catch {
        // No storage: unloading then leaves the boxed Pokémon's genes in the settings.
    }
}

/** The boxed Pokémon the loaded game's run starts with, or null (none, or another generation's). */
export function boxRunFor(generation: number): BoxRun | null {
    return run && run.mon.origin.generation === generation ? run : null;
}

export function setBoxRunHost(value: BoxRunHost): void {
    host = value;
    unsubscribe?.();
    unsubscribe = window.api?.box?.onChanged?.(() => void refresh()) ?? null;
    void refresh();
}

/** The overlay of a newly loaded game is up: fill its starter settings once its own loading is done. */
export function boxRunOverlayReady(): void {
    applied = "";
    updateStatus();
    setTimeout(() => void applyToOverlay(), 2000);
}

/** The banner's "Unload": back to a regular Pokémon of that species (main broadcasts, `refresh` restores). */
export async function unloadBoxRun(): Promise<void> {
    await window.api?.box?.setSettings?.({ next_run: null });
}

function updateStatus(): void {
    const session = host?.session();
    const loaded = run && session && run.mon.origin.generation === session.generation ? run : null;
    boxRunStatus.mon = loaded?.mon ?? null;
    boxRunStatus.keepOt = loaded?.keepOt ?? false;
}

async function refresh(): Promise<void> {
    try {
        const state = (await window.api?.box?.get?.()) as BoxState | undefined;
        // While the queuer drives the overlay, its queue item names the starter: no custom starter.
        const next = state?.queue_active ? null : state?.settings?.next_run ?? null;
        const mon = next ? state?.pokemon?.[next.id] ?? null : null;
        const was = run;
        run = mon ? { mon, keepOt: next!.keep_ot } : null;
        if (was && was.mon.id !== run?.mon.id) restoreOverlay();
        const current = run;
        setBoxStyleSource(current?.mon ?? null, () => {
            const vm = host?.overlay();
            const hooks = host?.boxStart();
            // The whole evolution family: the starter's species follows the Pokémon when it evolves.
            const species = current && vm && hooks ? hooks.species(vm) : null;
            return !!(current && species && sameFamily(species, current.mon.species));
        });
        if (was && !run) reloadLook();
        updateStatus();
        await applyToOverlay();
    } catch (error) {
        console.warn(`[box] couldn't read the next run's Pokémon: ${message(error)}`);
    }
}

/** Puts back the genes the boxed Pokémon's replaced, in the game they were taken from. */
function restoreOverlay(): void {
    const stored = readPrevious();
    applied = "";
    if (!stored) return;
    const session = host?.session();
    const vm = host?.overlay();
    const hooks = host?.boxStart();
    if (!session || !vm || !hooks || !stored.key.endsWith(`|${session.game}`)) return;
    writePrevious(null);
    try {
        hooks.restore(vm, stored.previous);
        console.log("[box] custom starter unloaded; the starter settings are back to what they were");
    } catch (error) {
        console.warn(`[box] couldn't put the starter settings back: ${message(error)}`);
    }
}

/** The overlay shows the look stored for its Solo Pokémon again. */
function reloadLook(): void {
    const vm = host?.overlay();
    const hooks = host?.boxStart();
    if (!vm || !hooks) return;
    try {
        hooks.reloadLook(vm);
    } catch (error) {
        console.warn(`[box] couldn't reload the look: ${message(error)}`);
    }
}

async function applyToOverlay(): Promise<void> {
    const session = host?.session();
    const vm = host?.overlay();
    const hooks = host?.boxStart();
    if (!run || !session || !vm || !hooks || run.mon.origin.generation !== session.generation) return;
    const key = `${run.mon.id}|${session.game}`;
    if (applied === key) return;
    applied = key;
    try {
        const previous = await hooks.fill(vm, run.mon);
        // After a restart the settings already hold the boxed genes: keep the first snapshot.
        if (readPrevious()?.key !== key) writePrevious({ key, previous });
        reloadLook();
        console.log(`[box] starter settings filled in from ${run.mon.nickname} (${run.mon.species})`);
    } catch (error) {
        console.warn(`[box] couldn't fill in the starter settings: ${message(error)}`);
    }
}

function message(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

/** Waits for Vue's watchers (a starter switch loads that species' stored settings first). */
function tick(): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, 0));
}

type DvSpread = { atk: number; def: number; spe: number; spc: number };

/**
 * Gens 1-2's hooks: species, then Manual DVs from the boxed Pokémon. Its DVs carry its shininess,
 * gender and Hidden Power, so nothing else is needed. `afterSpecies` waits for whatever the generation
 * loads when the species changes (gen 1 reads the species file from disk); `get`/`set` are that
 * generation's DV mode and Manual spread.
 */
export function dvStarterHooks(opts: {
    setSpecies(vm: any, species: string): void;
    species(vm: any): string | null;
    reloadLook(vm: any): void;
    afterSpecies(): Promise<void>;
    get(vm: any): { mode: string; manual: DvSpread };
    set(vm: any, mode: string, manual: DvSpread): void;
}): BoxStarterHooks {
    return {
        async fill(vm, mon) {
            opts.setSpecies(vm, mon.species);
            await tick();
            await opts.afterSpecies();
            const now = opts.get(vm);
            const previous = { mode: now.mode, manual: clampDvs(now.manual) };
            if (mon.dvs) opts.set(vm, IV_MODE.manual, clampDvs(mon.dvs));
            return previous;
        },
        restore(vm, previous: any) {
            if (previous?.mode) opts.set(vm, previous.mode, clampDvs(previous.manual));
        },
        species: (vm) => opts.species(vm),
        reloadLook: (vm) => opts.reloadLook(vm),
    };
}

/**
 * Gens 3-5's hooks: species first (its watcher loads that species' stored nature, ability, gender and
 * IVs), then the boxed Pokémon's over them. `setSpecies` is how the generation switches its starter;
 * `abilities(species)` is that species' ability list in this game.
 */
export function ivStarterHooks(opts: {
    setSpecies(vm: any, species: string): void;
    abilities(vm: any, species: string): unknown[];
    species(vm: any): string | null;
}): BoxStarterHooks {
    return {
        async fill(vm, mon) {
            opts.setSpecies(vm, mon.species);
            await tick();
            await tick();
            const previous = {
                pkmnNature: vm.pkmnNature,
                pkmn_gender: vm.pkmn_gender,
                pkmn_ability: vm.pkmn_ability,
                iv_mode: vm.iv_mode,
                manual_ivs: clampIvs(vm.manual_ivs),
            };
            if (mon.nature) vm.pkmnNature = mon.nature;
            if (mon.gender === "male") vm.pkmn_gender = "Male";
            else if (mon.gender === "female") vm.pkmn_gender = "Female";
            const abilities = (opts.abilities(vm, mon.species) ?? []).filter((a) => typeof a === "string" && a) as string[];
            const want = (mon.ability ?? "").toLowerCase();
            const ability = abilities.find((a) => a.toLowerCase() === want) ?? abilities[0];
            if (ability) vm.pkmn_ability = ability;
            if (mon.ivs) {
                vm.iv_mode = IV_MODE.manual;
                vm.manual_ivs = clampIvs(mon.ivs);
            }
            return previous;
        },
        restore(vm, previous: any) {
            if (!previous) return;
            if (previous.pkmnNature != null) vm.pkmnNature = previous.pkmnNature;
            if (previous.pkmn_gender != null) vm.pkmn_gender = previous.pkmn_gender;
            if (previous.pkmn_ability != null) vm.pkmn_ability = previous.pkmn_ability;
            if (previous.iv_mode != null) vm.iv_mode = previous.iv_mode;
            vm.manual_ivs = clampIvs(previous.manual_ivs);
        },
        species: (vm) => opts.species(vm),
        // Gens 3-5: what their starter watcher does for the look (the line's look with Evolution on).
        reloadLook(vm) {
            const species = opts.species(vm);
            if (!species || typeof vm.loadEvolutionStyle !== "function") return;
            if (vm.evolution) vm.loadEvolutionStyle(vm.selected_evolution_species || species, true);
            else vm.loadEvolutionStyle(species, false);
        },
    };
}

/**
 * Gens 3-4: the starter's PID with the boxed Pokémon's shininess. The overlay works out a PID for the
 * chosen nature (PID % 25), gender (the low byte) and ability slot (bit 0); this keeps all three and
 * changes only the upper bytes, so the Pokémon is shiny under the starter's trainer ID exactly when
 * the boxed one was. Without a boxed Pokémon, or when the PID already agrees, it is returned unchanged.
 */
export async function boxRunPid(generation: 3 | 4, pid: number): Promise<number> {
    const r = boxRunFor(generation);
    pid = pid >>> 0;
    if (!r) return pid;
    const { tid, sid } = await starterTrainerIds(generation);
    const ids = keptIds(r, tid, sid);
    stampedPid = pidWithShininess(pid, ids.tid, ids.sid, r.mon.shiny);
    console.log(`[box] starter PID for ${r.mon.nickname}: trainer ${ids.tid}/${ids.sid}, shiny ${r.mon.shiny}, PID ${stampedPid.toString(16)}`);
    return stampedPid;
}

/**
 * The trainer ID and secret ID the new starter was given. At the moment the overlay's starter write
 * runs (the lead's level turning 5), the party slot's OT fields can still read 0: their update hasn't
 * reached the overlay yet (seen in Platinum, 2026-12-05). So: gen 4's player IDs, which were read
 * long before; otherwise the slot's own, waited for (up to 2 s) until they are not 0.
 */
async function starterTrainerIds(generation: 3 | 4): Promise<{ tid: number; sid: number }> {
    const num = (path: string) => Number(host?.prop(path)?.value ?? 0) || 0;
    if (generation === 4) {
        const tid = num("player.player_id");
        const sid = num("player.secret_id");
        if (tid || sid) return { tid, sid };
    }
    const read = () => {
        if (generation === 3) {
            const full = num("player.team.0.otID") >>> 0;
            return { tid: full & 0xffff, sid: full >>> 16 };
        }
        return { tid: num("player.team.0.ot_id"), sid: num("player.team.0.internals.secret_id") };
    };
    let ids = read();
    for (let i = 0; i < 20 && !ids.tid && !ids.sid; i++) {
        await new Promise((resolve) => setTimeout(resolve, 100));
        ids = read();
    }
    if (!ids.tid && !ids.sid) console.warn("[box] the starter's trainer ID still reads 0/0; shininess is worked out for that");
    return ids;
}

/** The trainer ID the starter ends up with: the boxed Pokémon's own with "Keep original trainer". */
function keptIds(r: BoxRun, tid: number, sid: number): { tid: number; sid: number } {
    if (r.keepOt && r.mon.origin.ot_id != null) return { tid: r.mon.origin.ot_id & 0xffff, sid: (r.mon.origin.ot_secret_id ?? 0) & 0xffff };
    return { tid: tid & 0xffff, sid: sid & 0xffff };
}

/** A PID with the same `% 25` and low byte as `pid`, shiny under tid/sid exactly when `shiny`. */
export function pidWithShininess(pid: number, tid: number, sid: number, shiny: boolean): number {
    pid = pid >>> 0;
    if (gen3Shiny(pid, tid, sid) === shiny) return pid;
    const low = pid & 0xff;
    const nature = pid % 25;
    for (let m = 0; m < 256; m++) {
        const lo = low | (m << 8);
        if (shiny) {
            for (let x = 0; x < 8; x++) {
                const hi = (tid ^ sid ^ lo ^ x) & 0xffff;
                const candidate = ((hi << 16) | lo) >>> 0;
                if (candidate % 25 === nature) return candidate;
            }
        } else {
            for (let hi = 0; hi < 25; hi++) {
                const candidate = (((((pid >>> 16) + hi * 1) & 0xffff) << 16) | lo) >>> 0;
                if (candidate % 25 === nature && !gen3Shiny(candidate, tid, sid)) return candidate;
            }
        }
    }
    return pid;
}

/** The nickname to give the starter, or null to leave the game's own name. */
function nickname(mon: BoxPokemon): string | null {
    const name = (mon.nickname ?? "").trim();
    if (!name || name.toUpperCase() === mon.species.toUpperCase()) return null;
    return name;
}

/**
 * Gens 1-4: after the starter write, the nickname and (with "Keep original trainer") the OT (gens 1-2
 * keep only the ID: their mappers have no OT name, and shininess and gender are in the DVs). Field
 * writes through the mapper; a write the mapper refuses is logged and skipped, never thrown, so the
 * run's own starter write is never undone by this.
 */
export async function boxRunExtras(generation: 1 | 2 | 3 | 4, _vm?: any): Promise<void> {
    const r = boxRunFor(generation);
    if (!r || !host) return;
    const p = "player.team.0.";
    const writes: Promise<unknown>[] = [];
    const name = nickname(r.mon);
    const set = (path: string, value: unknown, label: string) => {
        const prop = host?.prop(p + path);
        if (!prop?.set) {
            console.warn(`[box] couldn't write the ${label}: the mapper has no ${p + path}`);
            return;
        }
        writes.push(
            Promise.resolve(prop.set(value, false))
                .then(() => console.log(`[box] wrote the ${label}`))
                .catch((error: unknown) => console.warn(`[box] couldn't write the ${label}: ${message(error)}`)),
        );
    };
    if (name) {
        set("nickname", name, "nickname");
        if (generation === 4) writes.push(setNicknamedFlagLater());
    }
    // The overlay writes the PID as a value; one with the top bit set (most shiny PIDs) is written
    // again here as its four bytes, so no number conversion on the way can change it.
    if ((generation === 3 || generation === 4) && stampedPid !== null) {
        const path = p + (generation === 3 ? "personalityValue" : "internals.personality_value");
        const pid = stampedPid;
        const prop = host.prop(path);
        if (prop?.setBytes) {
            const bytes = [pid & 0xff, (pid >>> 8) & 0xff, (pid >>> 16) & 0xff, (pid >>> 24) & 0xff];
            writes.push(
                Promise.resolve(prop.setBytes(bytes, false))
                    .then(() => new Promise((resolve) => setTimeout(resolve, 500)))
                    .then(() => {
                        const now = Number(host?.prop(path)?.value ?? NaN) >>> 0;
                        if (now === pid) console.log(`[box] PID ${pid.toString(16)} is in memory`);
                        else console.warn(`[box] PID reads ${now.toString(16)} after writing ${pid.toString(16)}`);
                    })
                    .catch((error: unknown) => console.warn(`[box] couldn't write the PID bytes: ${message(error)}`)),
            );
        }
    }
    if (r.keepOt && r.mon.origin.ot_id != null) {
        const tid = r.mon.origin.ot_id & 0xffff;
        const sid = (r.mon.origin.ot_secret_id ?? 0) & 0xffff;
        if (generation <= 2) {
            set("trainerId", tid, "trainer ID");
            return void (await Promise.all(writes));
        }
        if (generation === 3) set("otID", ((sid << 16) | tid) >>> 0, "trainer ID");
        else {
            set("ot_id", tid, "trainer ID");
            set("internals.secret_id", sid, "secret ID");
        }
        if (r.mon.origin.ot_name) set(generation === 3 ? "otName" : "ot_name", r.mon.origin.ot_name, "trainer name");
    }
    await Promise.all(writes);
}

/**
 * Gen 4's "is nicknamed" bit, 1.5 s after the starter write so the IVs in the same word are settled in
 * PokeAByte's copy of memory first: it is bit 31 of the IV word, and written in or right after the IV
 * write it put the game's original IVs back (PokeAByte rewrote the word from a copy read before the
 * IVs changed; seen twice in Platinum, 2026-12-06). Logs the IVs before and after; if the write
 * changed them, they are written back.
 */
async function setNicknamedFlagLater(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const stats = ["hp", "attack", "defense", "speed", "special_attack", "special_defense"];
    const ivs = () => stats.map((stat) => Number(host?.prop(`player.team.0.ivs.${stat}`)?.value ?? -1));
    const before = ivs();
    try {
        await host?.setBits?.([{ path: "player.team.0.flags.is_nicknamed", value: true, freeze: false }]);
    } catch (error) {
        console.warn(`[box] couldn't write the nicknamed flag: ${message(error)}`);
        return;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
    const after = ivs();
    console.log(`[box] nicknamed flag written; IVs before ${before.join("/")}, after ${after.join("/")}`);
    if (after.some((v, i) => v !== before[i]) && before.every((v) => v >= 0)) {
        console.warn("[box] the flag write changed the IVs: writing them back");
        await host?.setBits?.(stats.map((stat, i) => ({ path: `player.team.0.ivs.${stat}`, value: before[i], freeze: false })));
    }
}

/** Gen 5 text: UTF-16 code units, 0xFFFF ends it; ♂/♀ are the game's own codes. */
function gen5Text(text: string, max: number): number[] {
    const out: number[] = [];
    for (const ch of text) {
        if (out.length >= max - 1) break;
        if (ch === "♂") out.push(0x246e);
        else if (ch === "♀") out.push(0x246d);
        else {
            const code = ch.codePointAt(0) ?? 0;
            if (code > 0 && code < 0xffff) out.push(code);
        }
    }
    out.push(0xffff);
    while (out.length < max) out.push(0xffff);
    return out;
}

function putU16(bytes: { [index: number]: number }, at: number, value: number): void {
    bytes[at] = value & 0xff;
    bytes[at + 1] = (value >>> 8) & 0xff;
}

/**
 * Gen 5: the boxed Pokémon's shininess, nickname and OT, put into the decrypted 220-byte struct the
 * starter write (`write_byte_data`) is about to re-encrypt. The PID keeps byte 0 (gender) and bit 0
 * of byte 2 (ability slot); gen 5's nature is a byte of its own (0x41), so the PID is free otherwise.
 */
export function boxRunGen5Bytes(bytes: { [index: number]: number }): void {
    const r = boxRunFor(5);
    if (r) gen5BoxBytes(bytes, r);
}

/** `boxRunGen5Bytes` for a given run (exported for the self-test). */
export function gen5BoxBytes(bytes: { [index: number]: number }, r: BoxRun): void {
    if (r.keepOt && r.mon.origin.ot_id != null) {
        putU16(bytes, 0x0c, r.mon.origin.ot_id & 0xffff);
        putU16(bytes, 0x0e, (r.mon.origin.ot_secret_id ?? 0) & 0xffff);
        if (r.mon.origin.ot_name) gen5Text(r.mon.origin.ot_name, 8).forEach((c, i) => putU16(bytes, 0x68 + i * 2, c));
    }
    const name = nickname(r.mon);
    if (name) {
        gen5Text(name, 11).forEach((c, i) => putU16(bytes, 0x48 + i * 2, c));
        bytes[0x3b] |= 0x80; // the IV word's "is nicknamed" bit
    }
    const tid = bytes[0x0c] | (bytes[0x0d] << 8);
    const sid = bytes[0x0e] | (bytes[0x0f] << 8);
    const pid = () => (bytes[0] | (bytes[1] << 8) | (bytes[2] << 16) | (bytes[3] << 24)) >>> 0;
    if (gen3Shiny(pid(), tid, sid) === r.mon.shiny) return;
    if (r.mon.shiny) {
        bytes[2] = ((bytes[0] ^ tid ^ sid) & 0xf8) | (bytes[2] & 0x01);
        bytes[3] = (bytes[1] ^ (tid >>> 8) ^ (sid >>> 8)) & 0xff;
    } else {
        bytes[3] ^= 0x80;
    }
}
