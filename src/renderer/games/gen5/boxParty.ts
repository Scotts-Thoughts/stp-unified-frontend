import type { BoxPartyReader } from "~/core/box/read";
import { readNdsParty } from "~/core/box/ndsParty";

/** Gen 5's party for the Pokémon box (core/box/), from the STANDARD mappers' paths. */
export const gen5BoxParty: BoxPartyReader = (read, game) => readNdsParty(read, game, 5);
