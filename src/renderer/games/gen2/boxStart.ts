import { dvStarterHooks } from "~/core/box/startRun";

/** "Start a run with this" for gen 2 (core/box/startRun.ts): species, then Manual DVs (they carry shininess and gender). */
export const gen2BoxStart = dvStarterHooks({
    setSpecies(vm, species) {
        vm.starter = species;
    },
    async afterSpecies() {
        await new Promise((resolve) => setTimeout(resolve, 0));
    },
    species: (vm) => vm.starter ?? null,
    reloadLook(vm) {
        if (vm.starter) vm.load_pokemon_sprite_settings?.(vm.starter);
    },
    get: (vm) => ({ mode: vm.dv_mode, manual: vm.manual_dvs }),
    set(vm, mode, manual) {
        vm.dv_mode = mode;
        vm.manual_dvs = { ...manual };
    },
});
