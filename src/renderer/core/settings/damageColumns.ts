import { DAMAGE_FIELDS, damageField } from "../damage/fields";
import type { SettingControl } from "./types";

/**
 * The three "Damage Column" dropdowns under Show Damage (Toggles group, every generation): what the player's move list
 * shows in each of its three columns in a battle (core/damage/fields.ts). `target()` holds the saved values
 * `damage_field_1..3` (the overlay instance in gens 2-7, gen1's `left_panel` settings) and `show_damage`, and the
 * dropdowns show only while Show Damage is on. Not saved in presets: a streaming choice, not a Pokémon's look.
 * Shortcuts: next/previous per column.
 */
export function damageColumnControls(target: () => any): SettingControl[] {
    return ([0, 1, 2] as const).map((i): SettingControl => ({
        kind: "choice",
        id: `display.damage_column_${i + 1}`,
        label: `Damage Column ${i + 1}`,
        actions: "cycle",
        preset: false,
        title: "In a battle, what this column of your move list shows for each move (Nothing leaves it empty). Hits to KO gives the hits it takes with its chance (\"2HKO 87%\"); KO Chance is the chance one hit KOs now. PP in the last column stays where it is out of a battle.",
        options: DAMAGE_FIELDS.map((f) => ({ value: f.value, label: f.label })),
        visible: () => target()?.show_damage != false,
        get: () => damageField(target()?.[`damage_field_${i + 1}`], i),
        set: (v) => { target()[`damage_field_${i + 1}`] = v; },
    }));
}
