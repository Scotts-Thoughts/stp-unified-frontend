import type { BoxPartyReader } from "~/core/box/read";
import { boxPokemon, gen3Gender, gen3Shiny, moveList, named, number, readSlot, text } from "~/core/box/read";
import { dexDataRubySapphireEmerald } from "./data/dexDataRubySapphireEmerald.js";
import { dexDataFireRedLeafGreen } from "./data/dexDataFireRedLeafGreen.js";

type Dex = Record<string, { abilities?: string[]; gender_ratio?: string }>;

/**
 * Gen 3's party for the Pokémon box (core/box/), from the ST mappers (decryption-disabled
 * ROMs, so the fields sit at fixed offsets). The ability is the species' ability in the slot
 * the ability bit picks; gender is the PID against the species' ratio, as in the game.
 */
export const gen3BoxParty: BoxPartyReader = (read, game) => {
    const count = Math.min(6, number(read, "player.teamCount") ?? 0);
    const dex = (/fire|leaf/i.test(game) ? dexDataFireRedLeafGreen : dexDataRubySapphireEmerald) as Dex;
    return Array.from({ length: count }, (_, i) => readSlot(i, () => {
        const p = `player.team.${i}.`;
        const species = text(read, p + "species");
        if (!species) return null;
        if (read(p + "isEgg")?.value === true) throw new Error("is an Egg");
        const pid = (number(read, p + "personalityValue") ?? 0) >>> 0;
        const otFull = (number(read, p + "otID") ?? 0) >>> 0;
        const tid = otFull & 0xffff;
        const sid = otFull >>> 16;
        const abilities = dex[species]?.abilities ?? [];
        const slot = number(read, p + "int_ability") ?? 0;
        return boxPokemon({
            species,
            dex: null,
            form: null,
            nickname: text(read, p + "nickname") ?? species,
            shiny: gen3Shiny(pid, tid, sid),
            gender: gen3Gender(pid, dex[species]?.gender_ratio),
            origin: { generation: 3, game, ot_name: text(read, p + "otName"), ot_id: tid, ot_secret_id: sid },
            personality: pid,
            nature: text(read, p + "nature"),
            ability: abilities[slot] ?? abilities[0] ?? null,
            hidden_ability: null,
            ivs: {
                hp: number(read, p + "ivHp") ?? 0,
                atk: number(read, p + "ivAttack") ?? 0,
                def: number(read, p + "ivDefense") ?? 0,
                spa: number(read, p + "ivSpecialAttack") ?? 0,
                spd: number(read, p + "ivSpecialDefense") ?? 0,
                spe: number(read, p + "ivSpeed") ?? 0,
            },
            dvs: null,
            level: number(read, p + "level") ?? 1,
            exp: number(read, p + "expPoints"),
            evs: {
                hp: number(read, p + "evHp") ?? 0,
                atk: number(read, p + "evAttack") ?? 0,
                def: number(read, p + "evDefense") ?? 0,
                spa: number(read, p + "evSpecialAttack") ?? 0,
                spd: number(read, p + "evSpecialDefense") ?? 0,
                spe: number(read, p + "evSpeed") ?? 0,
            },
            stat_exp: null,
            stats: {
                hp: number(read, p + "maxHp") ?? 0,
                atk: number(read, p + "attack") ?? 0,
                def: number(read, p + "defense") ?? 0,
                spa: number(read, p + "specialAttack") ?? 0,
                spd: number(read, p + "specialDefense") ?? 0,
                spe: number(read, p + "speed") ?? 0,
            },
            moves: moveList([1, 2, 3, 4].map((m) => ({
                name: read(`${p}move${m}`)?.value,
                pp: read(`${p}move${m}pp`)?.value,
                pp_ups: read(`${p}move${m}ppUp`)?.value,
            }))),
            held_item: named(read(p + "itemHeld")?.value),
            friendship: number(read, p + "friendship"),
            pokerus: number(read, p + "pokerus"),
        });
    }));
};
