import type { BoxPartyReader } from "~/core/box/read";
import { readNdsParty } from "~/core/box/ndsParty";

/** Gen 4's party for the Pokémon box (core/box/), from the ST mappers' paths. */
export const gen4BoxParty: BoxPartyReader = (read, game) => readNdsParty(read, game, 4);
