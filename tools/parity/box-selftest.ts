/**
 * Self-test for the Pokémon box (src/shared/box.ts, src/main/zip.ts, core/box/): the file format,
 * the box layout rules, the trait rules (shininess, gender, HP DV) and every generation's party
 * reader against fake mapper properties named exactly as the mappers name them.
 *
 *   npm run parity:box
 */
import { gen5BoxBytes, pidWithShininess } from "../../src/renderer/core/box/startRun";
import { boxStyleGet, boxStyleSet, setBoxStyleSource } from "../../src/renderer/core/box/boxStyle";
import {
    BOX_SLOTS, DEFAULT_BOX_COUNT, boxFileName, findInLayout, newLayout, normaliseBoxPokemon, normaliseLayout,
    placeInFirstFree, repairLayout, type BoxPokemon,
} from "../../src/shared/box.ts";
import { buildZip, readZip } from "../../src/main/zip.ts";
import { dvsWithHp, gen2Shiny, gen3Gender, gen3Shiny, type PropReader } from "../../src/renderer/core/box/read.ts";
import { gen1BoxParty } from "../../src/renderer/games/gen1/boxParty.ts";
import { gen2BoxParty } from "../../src/renderer/games/gen2/boxParty.ts";
import { gen3BoxParty } from "../../src/renderer/games/gen3/boxParty.ts";
import { gen4BoxParty } from "../../src/renderer/games/gen4/boxParty.ts";
import { gen5BoxParty } from "../../src/renderer/games/gen5/boxParty.ts";

let failures = 0;
function check(label: string, actual: unknown, expected: unknown): void {
    const a = JSON.stringify(actual);
    const e = JSON.stringify(expected);
    const ok = a === e;
    if (!ok) failures++;
    console.log(`${ok ? "ok  " : "FAIL"} ${label}: ${a}${ok ? "" : ` (expected ${e})`}`);
}
function throws(label: string, fn: () => unknown): void {
    let threw = false;
    try { fn(); } catch { threw = true; }
    check(label, threw, true);
}
const props = (values: Record<string, unknown>, bytes: Record<string, number[]> = {}): PropReader =>
    (path) => (path in values || path in bytes ? { value: values[path] ?? null, bytes: bytes[path] ?? null } : undefined);

// ---- traits ----
check("gen2 shiny DVs (atk 10, 10/10/10)", gen2Shiny({ atk: 10, def: 10, spe: 10, spc: 10 }), true);
check("gen2 shiny needs atk bit 1 (atk 8)", gen2Shiny({ atk: 8, def: 10, spe: 10, spc: 10 }), false);
check("gen2 not shiny (def 11)", gen2Shiny({ atk: 10, def: 11, spe: 10, spc: 10 }), false);
check("HP DV from the low bits", dvsWithHp(15, 14, 13, 12).hp, 0b1010);
// A known shiny: TID 0, SID 0, PID 0x00000007 -> 7 < 8.
check("gen3 shiny (xor 7)", gen3Shiny(7, 0, 0), true);
check("gen3 not shiny (xor 8)", gen3Shiny(8, 0, 0), false);
check("gen3 shiny with TID/SID", gen3Shiny(0x12345678 >>> 0, 0x1234, 0x5678 ^ 3), true);
check("gen3 gender 12.5% female, low byte 30", gen3Gender(30, "Percent Female(12.5)"), "female");
check("gen3 gender 12.5% female, low byte 31", gen3Gender(31, "Percent Female(12.5)"), "male");
check("gen3 genderless", gen3Gender(5, "Mon Genderless"), "genderless");
check("gen3 all male", gen3Gender(0, "Mon Male"), "male");

// ---- file format ----
throws("rejects a non-Pokémon file", () => normaliseBoxPokemon({ hello: 1 }));
throws("rejects a file with no species", () => normaliseBoxPokemon({ format: "stp-pokemon", origin: { generation: 3 } }));
const minimal = normaliseBoxPokemon({ format: "stp-pokemon", species: "Mudkip", origin: { generation: 3 }, extra_from_newer_version: 42 });
check("fills defaults", [minimal.nickname, minimal.level, minimal.shiny, minimal.moves.length, minimal.source], ["Mudkip", 1, false, 0, "file"]);
check("keeps unknown fields", (minimal as any).extra_from_newer_version, 42);
check("gives an id", typeof minimal.id === "string" && minimal.id.length === 16, true);
check("file name", boxFileName({ ...minimal, nickname: 'Sir: "Kip"?', shiny: true }), "Sir Kip (Mudkip) shiny.stpmon");
check("file name without nickname", boxFileName(minimal), "Mudkip.stpmon");

// ---- layout ----
const layout = newLayout();
check("new layout", [layout.boxes.length, layout.boxes[0].slots.length], [DEFAULT_BOX_COUNT, BOX_SLOTS]);
for (let i = 0; i < DEFAULT_BOX_COUNT * BOX_SLOTS; i++) placeInFirstFree(layout, `id${i}`);
check("full boxes add a box", placeInFirstFree(layout, "extra"), { box: DEFAULT_BOX_COUNT, slot: 0 });
check("find", findInLayout(layout, "id31"), { box: 1, slot: 1 });
const small = newLayout();
small.boxes[0].slots[3] = "gone";
small.boxes[1].slots[0] = "kept";
small.boxes[1].slots[1] = "kept";
check("repair changes", repairLayout(small, ["kept", "new"]), true);
check("repair drops missing + duplicate, places new", [small.boxes[0].slots[3], small.boxes[1].slots[1], findInLayout(small, "new")], [null, null, { box: 0, slot: 0 }]);
check("layout parse pads slots", normaliseLayout({ format: "stp-box-layout", boxes: [{ name: "A", slots: ["x"] }] })?.boxes[0].slots.length, BOX_SLOTS);
check("layout parse rejects junk", normaliseLayout({ boxes: [] }), null);

// ---- zip round trip ----
const zip = buildZip([
    { name: "boxes.json", data: Buffer.from(JSON.stringify(layout)) },
    { name: "pokemon/abcd1234.stpmon", data: Buffer.from(JSON.stringify(minimal)) },
], new Date(2026, 11, 5, 12, 0, 0));
const entries = readZip(zip);
check("zip entries", entries.map((e) => e.name), ["boxes.json", "pokemon/abcd1234.stpmon"]);
check("zip content", normaliseBoxPokemon(JSON.parse(entries[1].data.toString("utf-8"))).species, "Mudkip");
throws("not a zip", () => readZip(Buffer.from("hello world, this is not a zip file at all")));

// ---- party readers (raw mapper paths) ----
const g1 = gen1BoxParty(props({
    "player.teamCount": 1, "player.playerId": 12345, "player.name": "SCOTT",
    "player.team.0.species": "Pikachu", "player.team.0.pokedexNumber": 25, "player.team.0.nickname": "SPARKY",
    "player.team.0.level": 5, "player.team.0.expPoints": 135, "player.team.0.trainerId": 12345,
    "player.team.0.dvAttack": 10, "player.team.0.dvDefense": 10, "player.team.0.dvSpeed": 10, "player.team.0.dvSpecial": 10,
    "player.team.0.move1": "Thundershock", "player.team.0.move1pp": 30, "player.team.0.move2": "Growl",
    "player.team.0.maxHp": 20, "player.team.0.special": 11,
}), "Yellow");
const p1 = g1[0].pokemon as BoxPokemon;
check("gen1 reader", [p1.species, p1.nickname, p1.shiny, p1.gender, p1.origin.ot_name, p1.dvs?.hp, p1.moves.map((m) => m.name), p1.stats?.spc], ["Pikachu", "SPARKY", true, null, "SCOTT", 0, ["Thundershock", "Growl"], 11]);

const g2 = gen2BoxParty(props({
    "player.teamCount": 2, "player.playerId": 1, "player.name": "GOLD",
    "player.team.0.species": "Chikorita", "player.team.0.trainerId": 2, "player.team.0.level": 5,
    "player.team.0.dvAttack": 1, "player.team.0.dvDefense": 0, "player.team.0.dvSpeed": 0, "player.team.0.dvSpecial": 0,
    "player.team.0.heldItem": "Berry", "player.team.0.friendship": 70,
    "player.team.1.species": null,
}), "Crystal");
const p2 = g2[0].pokemon as BoxPokemon;
check("gen2 reader", [p2.gender, p2.shiny, p2.held_item, p2.origin.ot_name, g2[1].error], ["female", false, "Berry", null, "empty"]);

const g3 = gen3BoxParty(props({
    "player.teamCount": 1,
    "player.team.0.species": "Treecko", "player.team.0.personalityValue": 0x0000001e, "player.team.0.otID": (0x0001 << 16) | 0x0002,
    "player.team.0.otName": "MAY", "player.team.0.nature": "Hardy", "player.team.0.int_ability": 0,
    "player.team.0.ivHp": 31, "player.team.0.evSpeed": 252, "player.team.0.level": 50, "player.team.0.itemHeld": "None",
    "player.team.0.move1": "Pound", "player.team.0.isEgg": false,
}), "Pokemon Emerald");
const p3 = g3[0].pokemon as BoxPokemon;
check("gen3 reader", [p3.ability, p3.gender, p3.origin.ot_id, p3.origin.ot_secret_id, p3.ivs?.hp, p3.evs?.spe, p3.held_item], ["Overgrow", "female", 2, 1, 31, 252, null]);
check("gen3 egg refused", gen3BoxParty(props({ "player.teamCount": 1, "player.team.0.species": "Treecko", "player.team.0.isEgg": true }), "Pokemon Emerald")[0].error, "is an Egg");

const nds = {
    "player.team_count": 1,
    "player.team.0.species": "Piplup", "player.team.0.dex_number": 393, "player.team.0.nickname": "Pip", "player.team.0.ot_name": "Lucas",
    "player.team.0.ot_id": 100, "player.team.0.internals.secret_id": 200, "player.team.0.internals.personality_value": 0xdeadbeef,
    "player.team.0.ability": "Torrent", "player.team.0.nature": "Modest", "player.team.0.level": 62,
    "player.team.0.ivs.speed": 30, "player.team.0.evs.special_attack": 100, "player.team.0.stats.hp_max": 180,
    "player.team.0.moves.0.move": "Surf", "player.team.0.moves.0.pp": 15, "player.team.0.moves.0.pp_up": 0,
    "player.team.0.flags.gender": true, "player.team.0.flags.gender_unknown": false, "player.team.0.flags.alternate_forms": 0,
};
const p4 = gen4BoxParty(props(nds), "Platinum")[0].pokemon as BoxPokemon;
check("gen4 reader", [p4.dex, p4.gender, p4.ability, p4.ivs?.spe, p4.stats?.hp, p4.moves[0], p4.origin.ot_secret_id, p4.hidden_ability], [393, "female", "Torrent", 30, 180, { name: "Surf", pp: 15, pp_ups: 0 }, 200, null]);
const raw = new Array(220).fill(0);
raw[0x40] = 4 | (2 << 3); // genderless, form 2
const p5 = gen5BoxParty(props({ ...nds, "player.team.0.flags.dream_world_ability": true }, { "player.team.0.raw": raw }), "Black")[0].pokemon as BoxPokemon;
check("gen5 reader (raw byte 0x40)", [p5.gender, p5.form, p5.hidden_ability], ["genderless", 2, true]);

// "Start a run with this": the PID keeps nature (% 25), gender (low byte) and ability bit, and takes the boxed shininess.
{
    const tid = 12345, sid = 54321;
    for (const pid of [70400 + 3, 70400 + 225 + 11, 0x12345678, 0xfffffff0]) {
        for (const shiny of [true, false]) {
            const out = pidWithShininess(pid, tid, sid, shiny);
            check(`pid ${pid.toString(16)} shiny=${shiny}`, [out % 25, out & 0xff, gen3Shiny(out, tid, sid)], [(pid >>> 0) % 25, pid & 0xff, shiny]);
        }
    }
    const bytes = new Array(220).fill(0);
    bytes[0] = 254; bytes[1] = 0x37; bytes[2] = 1; bytes[3] = 0x99; // male, ability slot 1
    bytes[0x0c] = 0x39; bytes[0x0d] = 0x30; bytes[0x0e] = 0x31; bytes[0x0f] = 0xd4;
    const mon5 = { ...p5, nickname: "Kip", species: "Mudkip", shiny: true, origin: { ...p5.origin, ot_id: 777, ot_secret_id: 888, ot_name: "Scott" } } as BoxPokemon;
    gen5BoxBytes(bytes, { mon: mon5, keepOt: true });
    const pid5 = (bytes[0] | (bytes[1] << 8) | (bytes[2] << 16) | (bytes[3] << 24)) >>> 0;
    const tid5 = bytes[0x0c] | (bytes[0x0d] << 8), sid5 = bytes[0x0e] | (bytes[0x0f] << 8);
    check("gen5 bytes: OT kept, shiny, gender and ability slot kept", [tid5, sid5, gen3Shiny(pid5, tid5, sid5), bytes[0], bytes[2] & 1], [777, 888, true, 254, 1]);
    check("gen5 bytes: nickname and flag", [bytes[0x48], bytes[0x4a], bytes[0x4c], bytes[0x4e] | (bytes[0x4f] << 8), bytes[0x3b] & 0x80], [75, 105, 112, 0xffff, 0x80]);
}

// A custom starter's own look: look fields go to the boxed Pokémon, the species keeps its own.
{
    const saved: unknown[] = [];
    (globalThis as any).window = { api: { box: { setStyle: async (_id: string, style: unknown) => { saved.push(style); } } } };
    let solo = true;
    const mon = { ...p4, id: "abc", species: "Ponyta", origin: { ...p4.origin, generation: 4 } } as BoxPokemon;
    setBoxStyleSource(mon, () => solo);
    const species = { imageScale: 1, backgroundUrl: "a.png", runs: 3 };
    const toSpecies = boxStyleSet(4, "Platinum_Ponyta", { imageScale: 2, backgroundUrl: "b.png", runs: 4 }, () => species) as Record<string, unknown>;
    check("box look: species keeps its look, takes the rest", [toSpecies.imageScale, toSpecies.backgroundUrl, toSpecies.runs], [1, "a.png", 4]);
    const read = boxStyleGet(4, "Platinum_Ponyta", { ...species, runs: 4 }) as Record<string, unknown>;
    check("box look: read shows the boxed look", [read.imageScale, read.backgroundUrl, read.runs], [2, "b.png", 4]);
    check("box look: other generations untouched", [boxStyleGet(3, "Platinum_Ponyta", species)], [species]);
    solo = false;
    check("box look: not the solo species, species look", [(boxStyleGet(4, "Platinum_Ponyta", species) as any).imageScale], [1]);
    solo = true;
    setBoxStyleSource(null, () => false);
    check("box look: saved on unload", [(saved.at(-1) as any)?.Platinum_Ponyta?.imageScale], [2]);
    check("box look: unloaded, species look", [(boxStyleGet(4, "Platinum_Ponyta", species) as any).imageScale], [1]);
}

console.log(failures ? `\n${failures} check(s) failed` : "\nall box checks passed");
process.exit(failures ? 1 : 0);
