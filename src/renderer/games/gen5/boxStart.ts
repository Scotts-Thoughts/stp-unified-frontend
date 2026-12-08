import { ivStarterHooks } from "~/core/box/startRun";

/** "Start a run with this" for gen 5: the boxed Pokémon's species and genes into the starter settings (core/box/startRun.ts). */
export const gen5BoxStart = ivStarterHooks({
    setSpecies(vm, species) {
        vm.starter = species;
    },
    species: (vm) => vm.starter ?? null,
    abilities: (vm, species) => vm.g5PokemonData?.[species]?.abilities ?? [],
});
