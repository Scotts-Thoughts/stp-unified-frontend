/**
 * The 3DS overlay's inputs to the damage calculator (core/damage/calc.ts): gens 6 and 7, one overlay. The player is
 * `vm.solo` (its battle record in battle: raw stats with the stages apart in `modifiers`); each enemy is a battle
 * record from `vm.enemy_team` (Overlay.vue `readBattler`). The 3DS mappers have no types in the battle records, no
 * weather, terrain or screens, and no status for the enemy, so types come from the Pokédex and the field is plain.
 */
import { heldOverFaint, moveDamages, newHeldDamage, type FieldInput, type MonInput, type MoveDamage } from "~/core/damage/calc";
import { damageData } from "~/core/damage/data";
import type { Battler } from "./enemyPanel";
import { dexEntry } from "./logic/species";

function field(vm: any): FieldInput {
    return { game: String(vm.gameName()), gen: vm.module_id === "gen7" ? 7 : 6 };
}

export function damageShown(vm: any): boolean {
    // "Show Damage" off: power, accuracy and PP as before (settingsPanel.ts).
    return vm.show_damage != false && vm.in_battle === true && vm.solo?.inBattle === true;
}

const typesOf = (vm: any, species: unknown): [string | undefined, string | undefined] => {
    const entry = dexEntry(vm.tables, species);
    return [entry?.type_1, entry?.type_2 ?? entry?.type_1];
};

function player(vm: any): MonInput | null {
    const s = vm.solo;
    if (!s?.present || !s.species || !(s.level > 0) || !(s.hpMax > 0)) return null;
    const iv = s.ivs ?? {};
    return {
        isPlayer: true,
        species: s.species,
        level: s.level,
        stats: { hp: s.hpMax, attack: s.stats.attack, defense: s.stats.defense, spattack: s.stats.special_attack, spdefense: s.stats.special_defense, speed: s.stats.speed },
        hp: s.hp,
        types: typesOf(vm, s.species),
        stages: { attack: s.stages.attack, defense: s.stages.defense, spattack: s.stages.special_attack, spdefense: s.stages.special_defense, speed: s.stages.speed, accuracy: s.stages.accuracy, evasion: s.stages.evasion },
        item: s.heldItem,
        ability: s.ability,
        status: s.status,
        friendship: s.friendship,
        ivs: { hp: iv.hp, attack: iv.attack, defense: iv.defense, spattack: iv.special_attack, spdefense: iv.special_defense, speed: iv.speed },
    };
}

function enemy(vm: any, mon: Battler | null | undefined): MonInput | null {
    if (!mon || !(mon.level > 0) || !(mon.hpMax > 0)) return null;
    return {
        isPlayer: false,
        species: mon.species,
        level: mon.level,
        stats: { hp: mon.hpMax, attack: mon.stats.attack, defense: mon.stats.defense, spattack: mon.stats.special_attack, spdefense: mon.stats.special_defense, speed: mon.stats.speed },
        hp: mon.hp,
        types: typesOf(vm, mon.species),
        stages: { attack: mon.stages.attack, defense: mon.stages.defense, spattack: mon.stages.special_attack, spdefense: mon.stages.special_defense, speed: mon.stages.speed, accuracy: mon.stages.accuracy, evasion: mon.stages.evasion },
        item: mon.heldItem,
        ability: mon.ability,
    };
}

/** The list's last damage, held while the enemy out has fainted (calc.ts `heldOverFaint`). */
const held = newHeldDamage();

/** The player's moves against the enemy out, slots 1-4. */
export function playerMoveDamage(vm: any, moves: readonly (string | null | undefined)[]): (MoveDamage | null)[] | null {
    if (!damageShown(vm)) { held.result = null; return null; }
    const f = field(vm);
    const data = damageData(f.game);
    const me = player(vm);
    const them = enemy(vm, vm.active_enemy);
    if (!data || !me) return null;
    return heldOverFaint(held, them, (out) => moveDamages(data, f, me, out, moves));
}

/** One enemy's moves against the player's Pokémon (the enemy panel). */
export function enemyMoveDamage(vm: any, mon: Battler, moves: readonly (string | null | undefined)[]): (MoveDamage | null)[] | null {
    if (!damageShown(vm)) return null;
    const f = field(vm);
    const data = damageData(f.game);
    const me = player(vm);
    const them = enemy(vm, mon);
    if (!data || !me || !them) return null;
    return moveDamages(data, f, them, me, moves);
}
