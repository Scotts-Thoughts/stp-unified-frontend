import { dvStarterHooks } from "~/core/box/startRun";
import { useGameSpeciesData } from "~/stores/useGameSpeciesData";
import { useOverlaySettingsStore } from "~/stores/useOverlaySettingsStore";
import { useSettingsStore } from "~/stores/useSettingsStore";

/**
 * "Start a run with this" for gen 1 (core/box/startRun.ts): the boxed Pokémon becomes the Solo
 * Pokémon, and its DVs that species file's Manual DVs. A new species' file is read from disk
 * first, so the DVs wait for that load to finish rather than being overwritten by it.
 */
export const gen1BoxStart = dvStarterHooks({
    setSpecies(_vm, species) {
        useOverlaySettingsStore().starter = species;
    },
    async afterSpecies() {
        const settings = useSettingsStore();
        for (let i = 0; i < 100; i++) {
            await new Promise((resolve) => setTimeout(resolve, 50));
            if (!settings.loading) break;
        }
    },
    species: () => useOverlaySettingsStore().starter ?? null,
    reloadLook() {
        const settings = useOverlaySettingsStore();
        void useGameSpeciesData().reloadStyle(settings.game, settings.starter);
    },
    get() {
        const dvs = useGameSpeciesData().config.dvs;
        return { mode: dvs.mode, manual: dvs.manual as any };
    },
    set(_vm, mode, manual) {
        const dvs = useGameSpeciesData().config.dvs;
        dvs.mode = mode as typeof dvs.mode;
        dvs.manual = { ...manual };
    },
});
