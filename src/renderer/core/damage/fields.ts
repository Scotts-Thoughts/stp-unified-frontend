/**
 * The player's move list in a battle shows three pieces of information per move, which the user picks (the
 * "Damage Column 1/2/3" dropdowns beside Show Damage, every generation). This file is the list of pieces, the
 * default, and the check that turns a saved value back into a known piece. Pure: no Vue.
 *
 * Saved per generation as three plain strings: `damage_field_1..3` (gens 2-7), gen1 `left_panel.damage_field_1..3`.
 * The values are persisted: never rename one.
 */
export const DAMAGE_FIELDS = [
    { value: "pct", label: "Damage %", header: "%" },
    { value: "hp", label: "Damage (HP)", header: "Dmg." },
    { value: "ko", label: "Hits to KO", header: "KO" },
    { value: "ko_chance", label: "KO Chance", header: "KO%" },
    { value: "accuracy", label: "Accuracy", header: "Acc." },
    { value: "pp", label: "PP", header: "PP" },
    { value: "power", label: "Power", header: "Pwr." },
] as const;

export type DamageField = (typeof DAMAGE_FIELDS)[number]["value"];

/** Percent damage, hits to KO with its chance, PP (Scott, 2026-11-30). */
export const DEFAULT_DAMAGE_FIELDS: readonly [DamageField, DamageField, DamageField] = ["pct", "ko", "pp"];

const KNOWN = new Set<string>(DAMAGE_FIELDS.map((f) => f.value));

/** A saved column value, or the default for that column when it is missing or unknown. */
export function damageField(saved: unknown, column: 0 | 1 | 2): DamageField {
    return typeof saved === "string" && KNOWN.has(saved) ? (saved as DamageField) : DEFAULT_DAMAGE_FIELDS[column];
}

/** The three columns from the three saved values. */
export function damageFields(a: unknown, b: unknown, c: unknown): [DamageField, DamageField, DamageField] {
    return [damageField(a, 0), damageField(b, 1), damageField(c, 2)];
}

/** The column header the move list shows over a piece ("%", "KO", "PP", ...). */
export function damageFieldHeader(field: DamageField): string {
    return DAMAGE_FIELDS.find((f) => f.value === field)?.header ?? "";
}

/** The three columns saved on `target` (`damage_field_1..3`: the overlay instance, or gen1's `left_panel` settings). */
export function damageColumnsOf(target: any): [DamageField, DamageField, DamageField] {
    return damageFields(target?.damage_field_1, target?.damage_field_2, target?.damage_field_3);
}
