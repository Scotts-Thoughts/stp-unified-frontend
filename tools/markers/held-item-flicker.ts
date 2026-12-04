/**
 * Held-item flicker check: plays a memory log (memlog.cjs) through each generation's rule for the player panel's
 * held item, then through `createSteadyItem` (core/overlay/steadyHeldItem.ts) on the replay's clock, and prints
 * every flicker (the drawn item changes and comes back within --window ms) before and after.
 *
 *   npx tsx --tsconfig tsconfig.web.json tools/markers/held-item-flicker.ts --gen gen4 --mem h.mem.csv [--window 1000] [--verbose]
 *
 * The rules copy each overlay's code (gen2 `get_held_item`, gen3's template, gens 4-5 `heldItem`, gen6 `solo`);
 * keep them in step if those change. The log is per frame, which is finer than PokeAByte serves live, so a blank
 * one frame long here can be a poll or two long on stream.
 */
import { readFileSync } from "node:fs";

const args: Record<string, string> = {};
for (let i = 2; i < process.argv.length; i++) {
    const a = process.argv[i];
    if (a.startsWith("--")) args[a.slice(2)] = process.argv[i + 1]?.startsWith("--") || i + 1 >= process.argv.length ? "1" : process.argv[++i];
}
const gen = args.gen;
const windowMs = Number(args.window ?? 1000);

// Fake timers on the replay clock, so createSteadyItem runs unchanged.
let clock = 0;
let nextId = 1;
const timers = new Map<number, { at: number; fn: () => void }>();
(globalThis as any).setTimeout = (fn: () => void, ms: number) => { const id = nextId++; timers.set(id, { at: clock + ms, fn }); return id; };
(globalThis as any).clearTimeout = (id: number) => { timers.delete(id); };
function advance(to: number) {
    for (;;) {
        let best: [number, { at: number; fn: () => void }] | null = null;
        for (const e of timers) if (e[1].at <= to && (!best || e[1].at < best[1].at)) best = e;
        if (!best) break;
        timers.delete(best[0]);
        clock = best[1].at;
        best[1].fn();
    }
    clock = to;
}

const { createSteadyItem, BLANK_HOLD_MS } = await import("../../src/renderer/core/overlay/steadyHeldItem.ts");

const mem = new Map<string, unknown>();
const v = (p: string) => mem.get(p) ?? null;

// gen3's camelCase/nullToSpace (formattersMixin) only change the spelling; a blank is " ".
const gen3Text = (x: unknown) => (x == null ? " " : String(x));
let gen5Fix: unknown = "";
let prevState: unknown = null;

const rules: Record<string, () => unknown> = {
    gen2: () => v("player.team.0.heldItem") ?? "",
    gen3: () => gen3Text(v("player.team.0.itemHeld")),
    gen4: () => {
        const state = v("meta.state");
        if (v("player.team.0.held_item") == "Never-Melt Ice") return "NeverMeltIce";
        if (state == "Battle" || state == "From Battle") return v("battle.player.active_pokemon.held_item") || null;
        return v("player.team.0.held_item") || null;
    },
    gen5: () => {
        const state = v("meta.state");
        if (state == "From Battle") return gen5Fix;
        if (state == "Battle") return v("battle.player.active_pokemon.held_item");
        if (state == "To Battle" || state == "Overworld") return v("player.team.0.held_item");
        return v("battle.player.active_pokemon.held_item");
    },
    gen6: () => {
        // A log made without memlog's --snapshot has no line for a value that never changed (the 3DS logs never
        // list the lead's species or team_count), so a path the log never mentions counts as a lead being there.
        const has = (p: string) => !mem.has(p) || v(p) != null;
        const present = has("player.team.0.species") && (!mem.has("player.team_count") || (Number(v("player.team_count")) || 0) > 0);
        if (!present) return null;
        const inBattle = v("battle.in_battle") === true && v("battle.player_team.0.species") != null;
        return (inBattle ? v("battle.player_team.0.held_item") : v("player.team.0.held_item")) ?? null;
    },
};
rules.gen7 = rules.gen6;
const rule = rules[gen];
if (!rule) throw new Error("--gen gen2..gen7");

type Draw = { ms: number; frame: number; item: unknown; state: unknown };
const raw: Draw[] = [];
const steady: Draw[] = [];
let frame = 0;
const item = createSteadyItem((x) => steady.push({ ms: clock, frame, item: x, state: v("meta.state") }), BLANK_HOLD_MS);

const lines = readFileSync(args.mem, "utf8").split(/\r?\n/);
let curKey = "";
const flush = () => {
    const x = rule();
    if (!raw.length || !Object.is(raw[raw.length - 1].item, x)) raw.push({ ms: clock, frame, item: x, state: v("meta.state") });
    item.update(x);
};
for (const line of lines) {
    if (!line) continue;
    const c1 = line.indexOf(","), c2 = line.indexOf(",", c1 + 1);
    const [f, ms] = line.slice(0, c1).split("@").map(Number);
    const path = line.slice(c1 + 1, c2);
    let value: unknown;
    try { value = JSON.parse(line.slice(c2 + 1)); } catch { value = line.slice(c2 + 1); }
    const key = f + "@" + ms;
    if (key !== curKey) { if (curKey) flush(); advance(ms); frame = f; curKey = key; }
    if (path == "meta.state") {
        // gen5's update_buffer_moves on Battle -> From Battle
        if (gen == "gen5" && value == "From Battle" && prevState == "Battle") gen5Fix = v("battle.player.pkmn_ram.pokemon_0_ram.held_item");
        prevState = value;
    }
    mem.set(path, value);
}
flush();
advance(clock + 10_000);

function flickers(draws: Draw[]) {
    const out: string[] = [];
    for (let i = 1; i + 1 < draws.length; i++) {
        const a = draws[i - 1], b = draws[i], c = draws[i + 1];
        if (Object.is(a.item, c.item) && c.ms - b.ms <= windowMs)
            out.push(`frame ${b.frame} (${(b.ms / 1000).toFixed(2)} s, ${b.state}): ${JSON.stringify(a.item)} -> ${JSON.stringify(b.item)} for ${c.ms - b.ms} ms -> ${JSON.stringify(c.item)}`);
    }
    return out;
}
const before = flickers(raw), after = flickers(steady);
const items = [...new Set(raw.map((d) => d.item).filter((x) => x != null && String(x).trim() !== ""))];
console.log(`${gen} ${args.mem}: items seen ${JSON.stringify(items)}; drawn changes ${raw.length - 1} before, ${steady.length - 1} after`);
console.log(`  flickers before: ${before.length}`);
for (const l of before.slice(0, Number(args.max ?? 15))) console.log("    " + l);
console.log(`  flickers after: ${after.length}`);
for (const l of after) console.log("    " + l);
if (args.verbose) for (const d of steady) console.log(`  drawn @${d.frame} ${(d.ms / 1000).toFixed(2)}s ${d.state}: ${JSON.stringify(d.item)}`);
