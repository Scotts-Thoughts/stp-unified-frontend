import type { BoxPartyReader } from "~/core/box/read";
import { boxPokemon, dvsWithHp, gen2Shiny, moveList, number, readSlot, text } from "~/core/box/read";

/**
 * Gen 1's party for the Pokémon box (core/box/), from the DEPRECATED mappers' paths. Gen 1 has
 * no gender, ability or nature; shininess is the Gen 2 rule on the DVs, which carry it. The
 * mapper has no OT names, so the OT name is the player's when the OT ID is the player's.
 */
export const gen1BoxParty: BoxPartyReader = (read, game) => {
    const count = Math.min(6, number(read, "player.teamCount") ?? 0);
    const playerId = number(read, "player.playerId");
    const playerName = text(read, "player.name");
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
        const otId = number(read, p + "trainerId");
        return boxPokemon({
            species,
            dex: number(read, p + "pokedexNumber"),
            form: null,
            nickname: text(read, p + "nickname") ?? species,
            shiny: gen2Shiny(dvs),
            gender: null,
            origin: { generation: 1, game, ot_name: otId !== null && otId === playerId ? playerName : null, ot_id: otId, ot_secret_id: null },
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
                spe: number(read, p + "speed") ?? 0,
                spc: number(read, p + "special") ?? 0,
            },
            moves: moveList([1, 2, 3, 4].map((m) => ({
                name: read(`${p}move${m}`)?.value,
                pp: read(`${p}move${m}pp`)?.value,
                pp_ups: read(`${p}move${m}ppUp`)?.value,
            }))),
            held_item: null,
            friendship: null,
            pokerus: null,
        });
    }));
};
