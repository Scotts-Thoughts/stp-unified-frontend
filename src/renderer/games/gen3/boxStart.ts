import { ivStarterHooks } from "~/core/box/startRun";

/** "Start a run with this" for gen 3: the boxed Pokémon's species and genes into the starter settings (core/box/startRun.ts). */
export const gen3BoxStart = ivStarterHooks({
    setSpecies(vm, species) {
        vm.starterString = species;
        vm.update_rom_starter_and_intro_mon?.();
    },
    species: (vm) => vm.starterString ?? null,
    abilities: (vm, species) => vm.game_data?.dexData?.[species]?.abilities ?? vm.dexDataRubySapphireEmerald?.[species]?.abilities ?? [],
});
