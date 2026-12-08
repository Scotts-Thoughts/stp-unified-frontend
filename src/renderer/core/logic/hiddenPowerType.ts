/**
 * Hidden Power's type for a Pokémon read from the mapper, for the move lists' type icons (2026-12-06). The games work
 * it out from the DVs (gen2 `HiddenPowerDamage`, pokecrystal engine/battle/hidden_power.asm) or the IVs (gen3+
 * `Cmd_hiddenpowercalc` / pokeplatinum `Move_CalcVariableType`), so the move table's own type (Normal) is wrong for it.
 * The formulas are `gen2HiddenPower` / `gen3HiddenPower` (starterIvs.ts).
 */
import { gen2HiddenPower, gen3HiddenPower } from "./starterIvs";

/** True for Hidden Power, however the table or the mapper spells it ("Hidden Power", "HIDDEN POWER", "HiddenPower"). */
export function isHiddenPower(move: unknown): boolean {
    return typeof move == "string" && move.replace(/[\s_-]/g, "").toLowerCase() == "hiddenpower";
}

/** A mapper property's number, or null while it has none (a slot not loaded yet). */
function numberOf(node: any): number | null {
    const value = node?.value ?? node;
    return typeof value == "number" && Number.isFinite(value) ? value : null;
}

/** Gen2: the type from a Pokémon's DVs (mapper `dvAttack`, `dvDefense`); null when they can't be read. */
export function hiddenPowerTypeFromDvs(mon: any): string | null {
    const atk = numberOf(mon?.dvAttack);
    const def = numberOf(mon?.dvDefense);
    if (atk == null || def == null) return null;
    return gen2HiddenPower({ atk, def, spe: 0, spc: 0 }).type;
}

/**
 * Gen3+: the type from a Pokémon's IVs; null when any can't be read. `ivs` holds each IV's mapper property (or number):
 * gen3's `ivHp`… properties or gen4/5's `ivs.hp`….
 */
export function hiddenPowerTypeFromIvs(ivs: { hp: unknown; atk: unknown; def: unknown; spa: unknown; spd: unknown; spe: unknown } | null | undefined): string | null {
    if (!ivs) return null;
    const values = [ivs.hp, ivs.atk, ivs.def, ivs.spa, ivs.spd, ivs.spe].map(numberOf);
    if (values.some((v) => v == null)) return null;
    const [hp, atk, def, spa, spd, spe] = values as number[];
    return gen3HiddenPower({ hp, atk, def, spa, spd, spe }).type;
}

/** Gen3's mapper Pokémon (`ivHp`, `ivAttack`, …). */
export function gen3MonHiddenPowerType(mon: any): string | null {
    return mon ? hiddenPowerTypeFromIvs({ hp: mon.ivHp, atk: mon.ivAttack, def: mon.ivDefense, spa: mon.ivSpecialAttack, spd: mon.ivSpecialDefense, spe: mon.ivSpeed }) : null;
}

/** Gen4/5's mapper Pokémon (`ivs.hp`, `ivs.attack`, …). */
export function gen4MonHiddenPowerType(mon: any): string | null {
    const ivs = mon?.ivs;
    return ivs ? hiddenPowerTypeFromIvs({ hp: ivs.hp, atk: ivs.attack, def: ivs.defense, spa: ivs.special_attack, spd: ivs.special_defense, spe: ivs.speed }) : null;
}

/**
 * The type a move list shows for `move`: Hidden Power's from `hiddenPowerType` when it is known, otherwise the table's
 * `tableType`. Lower case, for the icon file names.
 */
export function moveIconType(move: unknown, tableType: unknown, hiddenPowerType: string | null | undefined): string | undefined {
    if (isHiddenPower(move) && hiddenPowerType) return hiddenPowerType.toLowerCase();
    return typeof tableType == "string" ? tableType.toLowerCase() : undefined;
}
