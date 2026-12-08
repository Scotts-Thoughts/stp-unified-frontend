import type { BoxPartyReader } from "~/core/box/read";
import { boxPokemon, dvsWithHp, gen2Shiny, moveList, named, number, readSlot, text } from "~/core/box/read";
import { gen2Gender } from "~/core/logic/starterIvs";
import { dexDataCrystal } from "./data/pokemon_crystal.js";

/**
 * Gen 2's party for the Pokémon box (core/box/), from the DEPRECATED mappers' paths. Gender
 * and shininess come from the DVs, as in the game. The mapper has no OT names, so the OT name
 * is the player's when the OT ID is the player's.
 */
export const gen2BoxParty: BoxPartyReader = (read, game) => {
    const count = Math.min(6, number(read, "player.teamCount") ?? 0);
    const playerId = number(read, "player.playerId");
    const playerName = text(read, "player.name");
    const dex = dexDataCrystal as Record<string, { gender_ratio?: string }>;
    return Array.from({ length: count }, (_, i) => readSlot(i, () => {
        const p = `player.team.${i}.`;
        const species = text(read, p + "species");
        if (!species) return null;
        const dvs = dvsWithHp(
            number(read, p + "dvAttack") ?? 0,
            number(read, p + "dvDefense") ?? 0,
            number(read, p + "dvSpeed") ?? 0,
            number(read, p + "dvSpecial") ?? 0,
        );
        const ratio = dex[species]?.gender_ratio ?? null;
        const gender = ratio ? ({ Male: "male", Female: "female", Unknown: "genderless" } as const)[gen2Gender(dvs.atk, ratio)] : null;
        const otId = number(read, p + "trainerId");
        return boxPokemon({
            species,
            dex: number(read, p + "pokedexNumber"),
            form: null,
            nickname: text(read, p + "nickname") ?? species,
            shiny: gen2Shiny(dvs),
            gender,
            origin: { generation: 2, game, ot_name: otId !== null && otId === playerId ? playerName : null, ot_id: otId, ot_secret_id: null },
            personality: null,
            nature: null,
            ability: null,
            hidden_ability: null,
            ivs: null,
            dvs,
            level: number(read, p + "level") ?? 1,
            exp: number(read, p + "expPoints"),
            evs: null,
            stat_exp: {
                hp: number(read, p + "statExpHp") ?? 0,
                atk: number(read, p + "statExpAttack") ?? 0,
                def: number(read, p + "statExpDefense") ?? 0,
                spe: number(read, p + "statExpSpeed") ?? 0,
                spc: number(read, p + "statExpSpecial") ?? 0,
            },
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
            held_item: named(read(p + "heldItem")?.value),
            friendship: number(read, p + "friendship"),
            pokerus: number(read, p + "pokerus"),
        });
    }));
};
