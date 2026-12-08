import type { BoxGender, BoxPartySlot } from "../../../shared/box";
import { boxPokemon, gen3Shiny, moveList, named, number, readSlot, text, type PropReader } from "./read";

/**
 * The DS games' party for the Pokémon box: gen4's ST mappers and gen5's STANDARD mappers
 * name the party the same way (`player.team.N.ivs.hp`, `.internals.personality_value`...),
 * so `games/gen4/boxParty.ts` and `games/gen5/boxParty.ts` both read through this.
 *
 * Gen 5 stores the nature on its own (byte 0x41) and has a hidden-ability flag; its gender
 * and form come from the decrypted struct's byte 0x40 (`raw`), because the mapper's
 * `flags.genderless` reads the female bit.
 */
export function readNdsParty(read: PropReader, game: string, generation: 4 | 5): BoxPartySlot[] {
    const count = Math.min(6, number(read, "player.team_count") ?? 0);
    return Array.from({ length: count }, (_, i) => readSlot(i, () => {
        const p = `player.team.${i}.`;
        const species = text(read, p + "species");
        if (!species) return null;
        if (read(p + "flags.is_egg")?.value === true) throw new Error("is an Egg");
        const pid = (number(read, p + "internals.personality_value") ?? 0) >>> 0;
        const tid = number(read, p + "ot_id") ?? 0;
        const sid = number(read, p + "internals.secret_id") ?? 0;

        let gender: BoxGender | null;
        let form: number | null;
        const raw = generation === 5 ? read(p + "raw")?.bytes : null;
        if (raw && raw.length > 0x40) {
            const flags = raw[0x40];
            gender = flags & 4 ? "genderless" : flags & 2 ? "female" : "male";
            form = flags >> 3;
        } else if (generation === 5) {
            gender = read(p + "gender")?.value === true ? "female" : "male";
            form = number(read, p + "flags.alternate_form");
        } else {
            gender = read(p + "flags.gender_unknown")?.value === true ? "genderless" : read(p + "flags.gender")?.value === true ? "female" : "male";
            form = number(read, p + "flags.alternate_forms");
        }

        return boxPokemon({
            species,
            dex: number(read, p + "dex_number"),
            form: form || null,
            nickname: text(read, p + "nickname") ?? species,
            shiny: gen3Shiny(pid, tid, sid),
            gender,
            origin: { generation, game, ot_name: text(read, p + "ot_name"), ot_id: tid, ot_secret_id: sid },
            personality: pid,
            nature: text(read, p + "nature"),
            ability: named(read(p + "ability")?.value),
            hidden_ability: generation === 5 ? read(p + "flags.dream_world_ability")?.value === true : null,
            ivs: {
                hp: number(read, p + "ivs.hp") ?? 0,
                atk: number(read, p + "ivs.attack") ?? 0,
                def: number(read, p + "ivs.defense") ?? 0,
                spa: number(read, p + "ivs.special_attack") ?? 0,
                spd: number(read, p + "ivs.special_defense") ?? 0,
                spe: number(read, p + "ivs.speed") ?? 0,
            },
            dvs: null,
            level: number(read, p + "level") ?? 1,
            exp: number(read, p + "exp"),
            evs: {
                hp: number(read, p + "evs.hp") ?? 0,
                atk: number(read, p + "evs.attack") ?? 0,
                def: number(read, p + "evs.defense") ?? 0,
                spa: number(read, p + "evs.special_attack") ?? 0,
                spd: number(read, p + "evs.special_defense") ?? 0,
                spe: number(read, p + "evs.speed") ?? 0,
            },
            stat_exp: null,
            stats: {
                hp: number(read, p + "stats.hp_max") ?? 0,
                atk: number(read, p + "stats.attack") ?? 0,
                def: number(read, p + "stats.defense") ?? 0,
                spa: number(read, p + "stats.special_attack") ?? 0,
                spd: number(read, p + "stats.special_defense") ?? 0,
                spe: number(read, p + "stats.speed") ?? 0,
            },
            moves: moveList([0, 1, 2, 3].map((m) => ({
                name: read(`${p}moves.${m}.move`)?.value,
                pp: read(`${p}moves.${m}.pp`)?.value,
                pp_ups: read(`${p}moves.${m}.pp_up`)?.value,
            }))),
            held_item: named(read(p + "held_item")?.value),
            friendship: number(read, p + "friendship"),
            pokerus: number(read, p + "pokerus"),
        });
    }));
}
