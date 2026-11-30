<template>
    <div>
        <move-list :list="move_list" :layout="moveListLayout" />
    </div>
</template>

<script lang="ts">
import { useMetaStore } from "~/stores/metaStore.ts";
import { GameState } from "~/stores/types/GameState";
import { stageModifiersData } from "~/data/stage-modifiers.ts";
import typeEffectiveness from "~/data/type-effectiveness.ts";
import PokeData from "~/logic/PokeData.ts";
import { gen1OhkoFails, isOhkoMove, ohkoPowerText } from "~/core/logic/ohkoAccuracy";
import { capitalize_words, move_name } from "../../methods/text_functions";
import { defineComponent, inject } from "vue";
import { GameHookProperty } from "~/packages/gameHookMapperClient";
import { MoveList, type MoveRow } from "~/core/overlay/player/MoveList";
import { moveListLayout, type MoveListData } from "~/games/gen1/playerPanel";
import { playerMoveDamage } from "~/games/gen1/damage";
import { damageColumnsOf } from "~/core/damage/fields";
import { useOverlaySettingsStore } from "~/stores/useOverlaySettingsStore";

/** Moves whose damage is fixed or stored rather than worked out from power (gen1 data spellings). */
const FIXED_DAMAGE_MOVES = new Set(["Seismic Toss", "Night Shade", "SonicBoom", "Dragon Rage", "Super Fang", "Psywave", "Counter", "Bide"]);

/**
 * Backported species use move slots that the mapper reports as STRUGGLE (or nothing). The raw byte of the move
 * tells which backported move it actually is.
 */
const BACKPORT_MOVE_BYTES: Record<string, Record<number, string>> = {
    "Scream Tail":    { 165: 'Play Rough', 166: 'Struggle' },
    "Testmoth":       { 165: 'Moth-Beam', 166: 'Moth-Bolt', 167: 'Moth-Flame', 168: 'Moth-Blast', 169: 'Struggle' },
    "Alolan Marowak": { 165: 'Shadow Bone' },
    "Mimikyu":        { 165: 'Shadow Claw', 166: 'Play Rough' },
    "Flutter Mane":   { 165: 'Dazzling Gleam', 166: 'Shadow Ball' },
};

/** Moves that always score a critical hit for pokemon with a high enough base speed. */
const HIGH_CRIT_MOVES = ["RAZOR LEAF", "CRABHAMMER", "SLASH", "KARATE CHOP", "AEROBLAST", "SHADOW CLAW"];

/** Status moves that lower a stat, which the target's Mist blocks (pokered MoveHitTest: effects $12-$19 and $3a-$41). */
const MIST_BLOCKED_MOVES = new Set(["Growl", "Tail Whip", "Leer", "String Shot", "Sand-Attack", "SmokeScreen", "Kinesis", "Flash", "Screech"]);

export default defineComponent({
    components: { MoveList },
    setup() {
        return { moveListLayout };
    },
    data() {
        return {
            /** Provided by the `frontend` component. */
            game_properties: inject<Record<string, GameHookProperty>>("game_properties", {}),
            meta: useMetaStore(),
            typeCalcs: true, // Calculates effective power based on the pokemon in battle, if false returns the move's base power with no modifications
            showCritMultiplierInEP: true, // Shows crit multiplier in the effective power if the Pokemon will always score a critical hit with the given move
            pkmnMoves: ["move1", "move2", "move3", "move4"],
        }
    },
    computed: {
        /** The players pokemon: the battle structure while in battle, the party structure otherwise. */
        dynamic_mon(): any {
            var species = ""
            if (this.meta.gameState == 'Battle') {
                const battle_data = this.game_properties?.battle?.yourPokemon
                species = battle_data.species.value
                if (species == null || species == undefined) {
                    species = this.meta.starter
                }
                if (this.game_properties.player.team[0].species.value == "Backport") {
                    species = this.meta.starter
                }
                return {
                    ...battle_data,
                    species: { value: species }
                }
            }
            else if (this.meta.gameState == 'No Pokemon' || this.game_properties?.player?.team[0].species.value == null) {
                const pokedex_data = PokeData.findSpecies(this.meta.starter) ?? { species: this.meta.starter };
                return {
                    ...pokedex_data,
                    species: { value: pokedex_data.species },
                }
            }
            else {
                const party_data = this.game_properties?.player?.team[0]
                species = party_data.species.value
                if (species == null || species == undefined) {
                    species = this.meta.starter
                }
                if (this.game_properties.player.team[0].species.value == "Backport") {
                    species = this.meta.starter
                }
                return {
                    ...party_data,
                    species: { value: species }
                }
            }
        },
        /** True when every move is out of PP, in which case the game only lets the player use Struggle. */
        struggle_check(): boolean {
            if (this.meta.gameState == 'No Pokemon') {
                return false;
            }
            const mon = this.dynamic_mon;
            if (!mon?.move1pp || mon.move1?.value == null) {
                return false;
            }
            return this.pkmnMoves.every(move => (mon[move + "pp"]?.value ?? 0) == 0);
        },
        /** What the move list shows (games/gen1/playerPanel.ts moveListLayout), worked out once per change. */
        move_list(): MoveListData {
            const shown = this.meta.gameState != 'No Pokemon';
            if (!shown) {
                return { shown, struggle: null, rows: [] };
            }
            const enemy = this.game_properties.battle.enemyPokemon;
            if (this.struggle_check) {
                const struggle = playerMoveDamage(this.game_properties, this.meta, ["Struggle"]);
                return { shown, rows: [], damage: !!struggle, columns: damageColumnsOf(useOverlaySettingsStore().left_panel), struggleDamage: struggle?.[0], struggle: {
                    power: this.type_effectiveness(this.dynamic_mon, 'move1', enemy, true) || "-",
                    accuracy: this.accuracy_text(this.moveAccuracyEvasionDynamic('Struggle')),
                } };
            }
            const team0 = this.game_properties.player.team[0];
            // The damage (core/damage, in a battle) of the moves as named here (backported moves mapped).
            const damage = playerMoveDamage(this.game_properties, this.meta, this.pkmnMoves.map((move: string) =>
                team0.level.value > 0 && team0[move].value != null ? this.display_name(this.get_backport_move(move)) : null));
            const rows = this.pkmnMoves.map((move: string, i: number): MoveRow | null => {
                if (!(team0.level.value > 0 && team0[move].value != null)) {
                    return null;
                }
                const backport = this.get_backport_move(move);
                const power = this.type_effectiveness(this.dynamic_mon, move, enemy);
                return {
                    icon: this.moveTypeIcon(backport),
                    name: this.display_name(backport),
                    powerKey: power,
                    power: power || "-",
                    accuracy: this.accuracy_text(this.moveAccuracyEvasionDynamic(backport)),
                    pp: this.move_pp(move),
                    damage: damage?.[i],
                };
            });
            return { shown, struggle: null, rows, damage: !!damage, columns: damageColumnsOf(useOverlaySettingsStore().left_panel) };
        },
    },
    methods: {
        capitalize_words,
        move_name,
        /** Display name of a move, e.g. "THUNDERBOLT" -> "Thunderbolt". */
        display_name(move_name_string: string | null): string {
            return this.move_name(this.capitalize_words(move_name_string ?? ""), this.meta.starter);
        },
        /** Remaining PP of a move slot. In battle the battle structure is used so the value updates live. */
        move_pp(move: string): string | number {
            return this.dynamic_mon?.[move + "pp"]?.value
                ?? this.game_properties.player.team[0][move + "pp"]?.value
                ?? "";
        },
        moveTypeIcon(move_name_string: string | null): string {
            const move = PokeData.findMove(this.move_name(move_name_string, this.meta.starter));
            return `images/elements/type-icons/${(move?.type ?? "Normal").toLowerCase()}.webp`;
        },
        get_backport_move_name(move_name: string | null, starter: string, byte_value: number | undefined): string | null {
            if (move_name == 'STRUGGLE' || move_name == null) {
                const mapped = byte_value != null ? BACKPORT_MOVE_BYTES[starter]?.[byte_value] : undefined;
                return mapped ?? move_name;
            }
            return move_name
        },
        get_backport_move(slot: string): string | null {
            if (!this.dynamic_mon[slot]) {
                return null;
            }
            const move = this.dynamic_mon[slot].value;
            const byte = this.dynamic_mon[slot].bytes?.[0];
            return this.get_backport_move_name(move, this.meta.starter, byte);
        },

        type_effectiveness(pkmnData: any, moveNumber: string, enemyData: any, struggle: boolean = false): string | number {
            if (!struggle && !pkmnData?.[moveNumber]) {
                return "";
            }
            const move_name = struggle
                ? "Struggle"
                : this.get_backport_move_name(pkmnData[moveNumber].value, this.meta.starter, pkmnData[moveNumber].bytes?.[0]);

            if (move_name == null) { return "" } //stop the function if there is no move in that slot
            if (move_name == 'Doom Desire') { return 120 }

            const moveData = PokeData.findMove(this.move_name(move_name, this.meta.starter));
            if (!moveData) { return "-" }
            // Fixed or stored damage skips the damage formula and the type chart (pokered SetDamageEffects,
            // HandleCounterMove, Bide), so there is no power to show
            if (FIXED_DAMAGE_MOVES.has(moveData.move)) { return "-" }
            // One-hit KO moves carry power 1 in the game's data, a placeholder: they show "KO" (core/logic/ohkoAccuracy.ts)
            const ohko = isOhkoMove(moveData.move)
            if (this.typeCalcs != true) {
                if (ohko) { return ohkoPowerText() }
                return this.movePower(move_name) ?? "";
            }

            var move_type = moveData.type
            var move_info = typeEffectiveness.find(x => x.moveType === move_type)
            var move_power = this.movePower(move_name)
            var move_category: string = moveData.category
            var attacker_type1 = pkmnData.type1?.value
            var attacker_type2 = pkmnData.type2?.value
            var defender_type1 = enemyData?.type1?.value
            var defender_type2 = enemyData?.type2?.value
            var multiplier_stab = 1
            var multiplier_type1 = move_info ? (move_info[defender_type1] ?? 1) : 1
            var multiplier_type2 = 1
            var multiplier_type3 = 1
            var screen_reflect = 1
            var screen_lightscreen = 1
            // Explosion and Selfdestruct halve the target's Defense (pokered CalculateDamage), so their power is doubled
            var multiplier_explode = (moveData.move == "Explosion" || moveData.move == "Selfdestruct") ? 2 : 1

            //Pumpkaboo TrickOrTreat
            if (this.meta.starter == 'Pumpkaboo' && move_type == 'Ghost' && this.game_properties.patch?.backport?.prop_2?.value == 8) {
                multiplier_type3 = 2
            }

            //update variables
            if (move_type == attacker_type1 || move_type == attacker_type2) { multiplier_stab = 1.5 }
            if (this.meta.starter == 'Dhelmise' && move_name == 'ANCHOR SHOT') { multiplier_stab = 1.5 }
            if (defender_type1 != defender_type2) {
                multiplier_type2 = move_info ? (move_info[defender_type2] ?? 1) : 1;
            }
            if (move_type == "Normal" || move_type == "Fighting" || move_type == "Flying" || move_type == "Bug" || move_type == "Poison" || move_type == "Ghost" || move_type == "Ground" || move_type == "Rock" || move_type == "Steel") {
                move_category = "Physical"
            }
            if (move_type == "Fire" || move_type == "Water" || move_type == "Grass" || move_type == "Electric" || move_type == "Psychic" || move_type == "Ice" || move_type == "Dragon" || move_type == "Dark") {
                move_category = "Special"
            }
            if (enemyData?.effects?.reflect?.value == true && move_category == "Physical") { screen_reflect = 0.5 }
            if (enemyData?.effects?.lightScreen?.value == true && move_category == "Special") { screen_lightscreen = 0.5 }
            // A critical hit swaps in the unmodified stats, so Reflect and Light Screen do nothing to it
            // (pokered GetDamageVarsForPlayerAttack): a move that always crits ignores them
            if (this.always_crits(move_name)) {
                screen_reflect = 1
                screen_lightscreen = 1
            }

            // return if further updates aren't required
            // "KO", or 0 in battle against a target the type chart makes immune:
            if (ohko) { return ohkoPowerText(this.meta.gameState == GameState.in_battle ? multiplier_type1 * multiplier_type2 : null) }
            // returns "-" if the move has no power:
            if (move_power == null) { return "-" }
            // returns the move's base power if not in battle:
            if (this.meta.gameState != GameState.in_battle) {
                return Math.floor(move_power * multiplier_stab * multiplier_explode)
            }

            //calculate the move's effective power
            return Math.floor(move_power * multiplier_stab * multiplier_type1 * multiplier_type2 * multiplier_type3 * screen_reflect * screen_lightscreen * multiplier_explode)
        },
        movePower(y: string | null): number | null { //y = move1.value
            if (y) {
                const state = this.game_properties.meta.state.value
                const move = PokeData.findMove(this.move_name(y, this.meta.starter));
                if (!move) {
                    return null;
                }
                if (move.power === 0) {
                    return 0;
                }
                if (this.showCritMultiplierInEP == true && HIGH_CRIT_MOVES.includes(y.toUpperCase())) {
                    const level = this.game_properties.player.team[0].level.value
                    const critModifier = (2 * level + 5) / (level + 5) // This part of the function is currently an approximation
                    const power = move.power
                    if (this.always_crits(y) && power) {
                        return power * critModifier
                    }
                    else {
                        return power
                    }
                }
                else if (y.toUpperCase() == "RAGE FIST") {
                    if (state != 'Battle') {
                        return 50
                    }
                    let rage_fist_counter = this.game_properties.patch?.backport?.prop_1?.value ?? 0
                    let rage_fist_power = 50 + (50 * rage_fist_counter)
                    if (rage_fist_power > 350) { return 350 }
                    else { return rage_fist_power }
                }
                return move.power
            }
            return null
        },
        /**
         * Whether a high-crit move is (all but) certain to crit: pokered CriticalHitTest gives it
         * min(255, 8 * floor(base Speed / 2)) / 256, so base Speed 64 and up. Focus Energy / Dire Hit shift right
         * instead of left (a game quirk), which leaves min(255, 4 * floor(base Speed / 4)): never certain. The
         * species is the battle one (wBattleMonSpecies), so it follows Transform.
         */
        always_crits(move_name_string: string | null): boolean {
            if (!move_name_string || !HIGH_CRIT_MOVES.includes(move_name_string.toUpperCase())) {
                return false;
            }
            const species = PokeData.findSpecies(this.meta.currentSpecies) ?? PokeData.findSpecies(this.meta.starter);
            const baseSpeed = species?.base_stats.speed ?? 0;
            const pumped = this.meta.gameState == GameState.in_battle
                && this.game_properties?.battle?.yourPokemon?.effects?.focusEnergy?.value == true;
            return !pumped && baseSpeed >= 64;
        },
        /** The accuracy cell: 0 is a real value (the move cannot hit), an empty value shows "-". */
        accuracy_text(accuracy: string | number): string | number {
            return accuracy === 0 ? 0 : (accuracy || "-");
        },
        moveAccuracyEvasionDynamic(move: string | null): string | number {
            if (!move) {
                return "";
            }
            const moveObject = PokeData.findMove(this.move_name(move, this.meta.starter));
            if (!moveObject) {
                return "";
            }
            if (this.meta.gameState != GameState.in_battle && this.meta.gameState != GameState.from_battle) {
                return moveObject.accuracy ?? "-";
            }
            const accuracyStageMods = stageModifiersData.find(x => x.modType === "accuracy")
            const currentAccuracyModStage = this.game_properties?.battle?.yourPokemon.modStageAccuracy.value
            const evasionStageMods = stageModifiersData.find(x => x.modType === "evasion")
            const currentEvasionModStage = this.game_properties?.battle?.enemyPokemon.modEnemyStageEvasion.value
            // pokered MoveHitTest, in its order. "-" means the move cannot miss, 0 that it cannot hit.
            const user = this.game_properties?.battle?.yourPokemon
            const target = this.game_properties?.battle?.enemyPokemon
            // Dream Eater misses a target that is not asleep (the sleep counter is the low 3 bits of the status)
            if (moveObject.move == "Dream Eater" && target?.statusCondition) {
                const raw = target.statusCondition.bytes?.[0]
                const asleep = raw != null ? (raw & 7) != 0 : /^(asleep|alseep)$/i.test(String(target.statusCondition.value ?? ""))
                if (!asleep) {
                    return 0
                }
            }
            // Swift never misses
            if (moveObject.accuracy === null) {
                return `-`
            }
            // Nothing else reaches a target in the middle of Fly or Dig, X Accuracy included
            if (target?.effects?.invulnerable?.value == true) {
                return 0
            }
            // The target's Mist blocks stat-lowering status moves
            if (MIST_BLOCKED_MOVES.has(moveObject.move) && target?.effects?.mist?.value == true) {
                return 0
            }
            // One-hit KO moves miss outright when the user is slower (core/logic/ohkoAccuracy.ts), X Accuracy or not.
            if (isOhkoMove(moveObject.move) && gen1OhkoFails(
                this.game_properties?.battle?.yourPokemon.speed?.value,
                this.game_properties?.battle?.enemyPokemon.speed?.value,
            )) {
                return 0
            }
            // X Accuracy: the move hits whatever the accuracy and evasion
            if (user?.effects?.xAccuracy?.value == true) {
                return `-`
            }
            if (accuracyStageMods && evasionStageMods) {
                return Math.floor(moveObject.accuracy * accuracyStageMods[currentAccuracyModStage] * evasionStageMods[currentEvasionModStage])
            }
            return moveObject.accuracy
        },
    }
});
</script>
