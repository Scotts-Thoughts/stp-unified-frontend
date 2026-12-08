import { ivStarterHooks } from "~/core/box/startRun";

/** "Start a run with this" for gen 4: the boxed Pokémon's species and genes into the starter settings (core/box/startRun.ts). */
export const gen4BoxStart = ivStarterHooks({
    setSpecies(vm, species) {
        vm.starter = vm.normalizeSpeciesName ? vm.normalizeSpeciesName(species) : species;
    },
    species: (vm) => vm.starter ?? null,
    abilities: (vm, species) => vm.g4PokemonData?.[species]?.abilities ?? [],
});
