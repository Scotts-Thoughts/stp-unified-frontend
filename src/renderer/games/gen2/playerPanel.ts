/**
 * gen2's on-stream player pieces as data for the shared components in core/overlay/player/.
 */
import { toDisplayString } from "vue";
import type { FaultsNode } from "~/core/overlay/player/FaultsBox";
import { toDisplayString as moveText } from "vue";
import { damageColumnChildren, damageColumnKey, type MoveDamageText, type MoveChild, type MoveNode, bestMoveGlow } from "~/core/overlay/player/MoveList";
import { bestMoveIndex, DEFAULT_DAMAGE_FIELDS, damageColumnsOf, damageFieldHeader, ppLast, type DamageField } from "~/core/damage/fields";
import { playerMoveDamage } from "./damage";
import type { PopupBoxLayout, PopupBoxProps } from "~/core/overlay/player/PopupBox";
import { allMovesOutOfPp } from "~/core/logic/struggle";
import { formatStage } from "~/core/logic/statFormat";
import { weatherTurns } from "~/core/overlay/player/weatherBox";
import { statsHeaderNames } from "~/core/logic/statFormat";
import type { ExpBarLayout, ExpBarTiming } from "~/core/overlay/player/ExpBar";
import type { TypeBadgesLayout } from "~/core/overlay/player/TypeBadges";
import type { StatChild, StatNode } from "~/core/overlay/player/StatTiles";
import { statEvGauge, type EvGaugeLayout } from "~/core/overlay/player/evGauge";
import { evGaugeState } from "~/core/logic/evGauge";

const frame = (picture: string): FaultsNode => ({
    class: "colored-image ds",
    style: { "--url": `url(images/gen2/ui/${picture})` },
    frame: true,
});

/**
 * The faults box, in three places in the overlay: the frames among the panel pictures, the labels with the move
 * headers, and the counts with the battle pop-ups.
 */
const frames: readonly FaultsNode[] = [
    { ...frame("timer_2.svg"), show: ["None"] },
    { ...frame("timer_2.svg"), show: ["Blackouts"] },
    { ...frame("timer_2.svg"), show: ["Resets"] },
    { ...frame("timer.svg"), show: ["Both"] },
];

const labels: readonly FaultsNode[] = [
    { show: ["None"], children: [{ class: "genericLabels resetsLabel_1", text: "faults" }] },
    { show: ["Resets"], children: [{ class: "genericLabels resetsLabel_1", text: "resets" }] },
    { show: ["Blackouts"], children: [{ class: "genericLabels blackoutLabel_1", text: "blackouts" }] },
    { show: ["Both"], children: [
        { class: "genericLabels resetsLabel", text: "resets" },
        { class: "genericLabels blackoutLabel", text: "blackouts" },
    ] },
];

const resetsSingle: FaultsNode = { class: "faults_style resets_1", sizeBy: "resets", children: [{ id: "reset_counter", count: "resets" }] };

const counts: readonly FaultsNode[] = [{
    children: [
        { show: ["None"], children: [resetsSingle] },
        { show: ["Resets"], children: [resetsSingle] },
        { show: ["Blackouts"], children: [{ class: "faults_style blackouts_1", id: "reset_counter", sizeBy: "blackouts", count: "blackouts" }] },
        { show: ["Both"], children: [
            { class: "faults_style resets", children: [{ id: "reset_counter", sizeBy: "resets", count: "resets" }] },
            { class: "faults_style blackouts", id: "reset_counter", sizeBy: "blackouts", count: "blackouts" },
        ] },
    ],
}];

export const faultsLayout = { frames, labels, counts };

/** The faults count's font size by digit count (core/logic/faultMode.ts faultFontSize): gen1's, the box being gen1's. */
export const faultsFontSizes = [75, 65, 44] as const;

/** Where the coloured stat tiles are, for the EV gauge (core/overlay/player/evGauge.ts). */
export const evGaugeLayout: EvGaugeLayout = { left: [15, 198], top: [72, 134, 196], width: 177, height: 59, side: 6 };

/**
 * The stat tiles (core/overlay/player/StatTiles.ts), one `<div>` per stat: the stage modifier in battle, the label
 * (the vitamin's name in Vitamins mode) and the mode's value cells. `vm` is the overlay; every value is read the
 * way its template did, once per stat.
 */
export function statTiles(vm: any): StatChild[] {
    const mode = vm.stats_setting;
    const arrangement = vm.ui_stat_arrangement_modifier;
    const opacity = vm.statLabelOpacity();
    const team0 = vm.game.properties.player.team[0];
    const hiddenPower = mode == "Hidden Power"
        ? [60, 70, 80].map((level) => vm.calculate_stat(vm.starter, level))
        : [];
    return vm.stat_object.map((stat: any): StatNode => {
        const cells: StatChild[] = [];
        if (stat.name != "Hp" && vm.g2stateVariable == "Battle") {
            cells.push({ key: "mod", children: [{
                class: `mod_style ${arrangement}mod_${stat.mod_abrv}`,
                style: "font-family: play;",
                text: vm.stageModifiers(vm.batp()[`modStage${stat.mod_path}`]),
            }] });
        }
        const labelClass = `stat_label_style stat_row_${stat[`${arrangement}label_row`]} stat_column_${stat.label_column}`;
        cells.push(mode != "Vitamins"
            ? { key: "label", style: { opacity: opacity[stat.name] }, class: labelClass, text: stat.label }
            : { key: "vitamin", style: { opacity: opacity[stat.name] }, class: labelClass, text: stat.vitamin });

        const row = stat[`${arrangement}value_row`];
        const value = (key: string, extra: string, text: unknown): StatNode =>
            ({ key, class: `stat_value_style stat_row_${row} stat_column_${stat.value_column}${extra}`, text });
        const detailed = (key: string, extra: string, text: string): StatNode =>
            ({ key, class: `stat_value_style detailed_ev_stat_row_${row} stat_column_${stat.value_column} ${extra}`, text });
        const statExp = () => team0[`statExp${stat.name_stat_exp}`].value;
        const show = toDisplayString;
        // The stat experience gauge under each tile in the regular stats view (core/logic/evGauge.ts).
        const gauge = mode == "Automatic" && vm.show_ev_gauge != false && String(vm.stats_header).startsWith("Level");
        switch (mode) {
            case "Base Stats": cells.push(value("base", " stat_value_large", vm.dexDataCrystal[vm.starter][stat.base_stat_path])); break;
            case "DVs":        cells.push(value("dv", " dv", show(vm.get_dv(`${stat.name}`)) + "/15")); break;
            case "EVs":        cells.push(value("ev", " evs", statExp())); break;
            case "Vitamins":   cells.push(value("vitamins", " evs", vm.statExp(statExp()))); break;
            case "Automatic":
                cells.push(value("auto", " stat_value_large", vm.get_stat(`${stat.name}`)));
                if (gauge) cells.push(statEvGauge(evGaugeState(statExp(), "statExp"), evGaugeLayout, stat.value_column, row));
                break;
            case "Hidden Power":
                cells.push(
                    detailed("hp60", "devs", "Lv60: " + show(hiddenPower[0][stat.abrv])),
                    detailed("hp70", "percentage_evs", "Lv70: " + show(hiddenPower[1][stat.abrv])),
                    detailed("hp80", "ev_stats_gained", "Lv80: " + show(hiddenPower[2][stat.abrv])),
                );
                break;
            case "Detailed EVs": {
                const exp = statExp();
                cells.push(
                    detailed("dev1", "devs", show(exp) + "/65535"),
                    detailed("dev2", "percentage_evs", show(vm.decimalToPercentage(exp / 65535)) + "%"),
                    detailed("dev3", "ev_stats_gained", "Stats: " + show(Math.floor(Math.sqrt(exp) / 4))),
                );
                break;
            }
            case "Badge Boosts":
                cells.push(
                    detailed("bb1", "devs", "Stat: " + show(team0[stat.path].value)),
                    detailed("bb2", "percentage_evs", "Boost: " + show(vm.get_bb_stat(`${stat.name}`))),
                    detailed("bb3", "ev_stats_gained", "Result: " + show(vm.get_stat(`${stat.name}`))),
                );
                break;
        }
        return { children: cells };
    });
}

/** The two exp bars: the 2024 style's in the stats panel, the 2023 style's under the move list. */
export const expBarLayouts: Record<"y2024" | "y2023", ExpBarLayout> = {
    y2024: { wrapper: "expBar", label: "posAbs exp_label_2024", outer: "posAbs expMeterStyle expMeterOuter_2024", inner: "expMeterStyle expMeterInner_2024" },
    y2023: { wrapper: "expBar", label: "posAbs exp_label", outer: "posAbs expMeterOuter", inner: "expMeterInner" },
};
export const expBarTiming: ExpBarTiming = { maxDuration: 650, levelUpWait: 250 };

/** The 2024 bar's label: "Exp:" in every state, as in every generation (decision 22; it showed "37%" outside Base Stats). */
export function expBarLabel(_vm: any): string {
    return "Exp:";
}

/** The badge rows (core/overlay/player/BadgeRow.ts): Johto's and Kanto's eight, shown with `v-show`. */
export function badgeRow(vm: any) {
    const row = (names: readonly string[]) => ({
        mode: "show" as const,
        imgClass: "canvas",
        badges: names.map((badge) => ({
            owned: vm.game.properties.player.badges[badge].value == true,
            src: `images/gen2/badges/progress bar/${badge}.webp`,
        })),
    });
    return { johto: row(vm.progressBadges), kanto: row(vm.progressBadges2) };
}

/** The stats header's shared names (core/logic/statFormat.ts). */
export const statHeaders = statsHeaderNames("DVs", "Stat Experience");

/* ---- The player's move list and the pop-up boxes (core/overlay/player/MoveList.ts, PopupBox.ts) ---- */

/** One move slot: a battle and an overworld copy of the type icon (`v-show`), and the copy of each cell on screen. */
interface MoveSlot {
    battle: boolean;
    overworldIcon: string | null;
    overworldIconShown: boolean;
    battleIcon: string | null;
    /** `undefined`: the cell is empty (neither of its `v-if` branches). */
    name: unknown;
    /** The power cell: its `:key` and text. */
    powerKey: unknown;
    power: unknown;
    accuracy: unknown;
    pp: unknown;
    /** In a battle: the damage against the enemy out (core/damage). */
    damage?: MoveDamageText | null;
}

export interface MoveListData {
    /**
     * In a battle with "Show Damage" on, once the calculator (core/damage) has an answer: damage, percent and hits to
     * KO instead of power, accuracy and PP. (It replaced the legacy app's hidden "damage ranges" mode and its own
     * formula, `damage_calculation`, removed 2026-11-27.)
     */
    damage?: boolean;
    /** What the three columns show in a battle (core/damage/fields.ts); default percent, hits to KO, PP. */
    columns?: readonly DamageField[];
    /** move1..move4; `null`: no move in the slot (`s1[move].value` is empty). Out of PP: Struggle, then three `null`s. */
    rows: readonly (MoveSlot | null)[];
}

/**
 * Struggle's type icon: pokecrystal's table lists it as Normal, but BattleCommand_Stab returns early for STRUGGLE, and
 * that command is where gen2 applies STAB, the type chart, weather and badge type boosts, so it hits every type at 1x
 * with power 50: the "???" icon, as gen3's row.
 */
const struggleIcon = "images/gen2/type-icons-circular/curse.webp";

/** The Struggle row (every move out of PP): power 50, PP "-". */
function struggleSlot(vm: any, battle: boolean): MoveSlot {
    return {
        battle, overworldIcon: struggleIcon, overworldIconShown: !battle, battleIcon: struggleIcon, name: "Struggle",
        powerKey: 50, power: 50, accuracy: `${moveText(vm.moveAccuracyEvasionDynamic("Struggle"))}%`, pp: "-",
    };
}

/**
 * The move list (the overlay's `player_move_list`): each value worked out once per change. The old template ran
 * `typeEffectiveness` twice per cell (`:key` and text).
 */
export function playerMoveList(vm: any): MoveListData {
    const state = vm.g2stateVariable;
    const s1 = vm.s1;
    const battleMon = vm.game.properties.battle.yourPokemon;
    const battle = state == "Battle";
    // Every move out of PP (core/logic/struggle.ts): the PP the list shows, the battle copy's in battle
    const known = vm.pkmnMoves.filter((move: string) => s1[move].value);
    const pps = known.map((move: string) => battle
        ? (battleMon[move].value != null ? battleMon[move + "pp"].value : null)
        : s1[move + "pp"].value);
    if (allMovesOutOfPp(pps)) {
        const struggle = playerMoveDamage(vm, ["Struggle"]);
        return { damage: !!struggle, columns: damageColumnsOf(vm), rows: [{ ...struggleSlot(vm, battle), damage: struggle?.[0] }, null, null, null] };
    }
    const engine = playerMoveDamage(vm, vm.pkmnMoves.map((move: string) => battleMon[move].value != null ? vm.move_name(vm.camelCase(battleMon[move].value)) : null));
    const rows = vm.pkmnMoves.map((move: string): MoveSlot | null => {
        if (!s1[move].value) return null;
        const overworldIcon = vm.moveTypeIcon(s1[move].value);
        const slot: MoveSlot = {
            battle,
            overworldIcon,
            overworldIconShown: !battle && overworldIcon != null,
            battleIcon: vm.moveTypeIcon(vm.batp()[move].value),
            name: undefined, powerKey: undefined, power: undefined, accuracy: undefined, pp: undefined,
        };
        const battleMove = battleMon[move].value;
        if (!battle && s1[move].value != null) slot.name = vm.move_name(vm.camelCase(s1[move].value));
        else if (battle && battleMove != null) slot.name = vm.move_name(vm.camelCase(battleMove));
        slot.powerKey = slot.power = vm.typeEffectiveness(battle ? battleMove : s1[move].value);
        if (!battle && s1[move].value != null) {
            slot.accuracy = `${moveText(vm.moveAccuracyEvasionDynamic(s1[move].value))}%`;
            slot.pp = s1[move + "pp"].value;
        } else if (battle && battleMove != null) {
            slot.accuracy = `${moveText(vm.moveAccuracyEvasionDynamic(battleMove))}%`;
            slot.pp = battleMon[move.toString() + "pp"].value;
        }
        slot.damage = engine?.[vm.pkmnMoves.indexOf(move)];
        return slot;
    });
    return { damage: !!engine, columns: damageColumnsOf(vm), rows };
}

/** The damage columns' cells (style.css sizes them). With PP last (`ppLast`) the last cell is the plain PP cell, as out
 *  of a battle, and `damageAroundPP` resizes the other two so the PP keeps its place. */
const DAMAGE_CELLS = ["movesetDamage", "movesetDamagePercent", "movesetKo"] as const;
const damageCellClass = (i: number, columns: readonly DamageField[]): string =>
    i == 2 && ppLast(columns) ? "movesetPP" : ppLast(columns) ? `${DAMAGE_CELLS[i]} damageAroundPP` : DAMAGE_CELLS[i]!;
/**
 * Each header right-aligned over its column: the column's right edge in the headers' coordinates (the cells' edges
 * plus ~63 px of icon column, measured off the out-of-battle Pwr./Acc. headers; `timerTitle` pads 25 px on the left).
 * With PP last the PP header is the out-of-battle one (left 328 px).
 */
const DAMAGE_HEADER_RIGHT = [235, 307, 361] as const;
// With PP last the second column ends where the PP column starts (x 335 on screen, whatever the cells hold); its
// header measured to end there in a capture of the Crystal recording.
const DAMAGE_HEADER_RIGHT_PP = [260, 360] as const;
const HEADER_WIDTH = 60;
const damageHeaderStyle = (i: number, columns: readonly DamageField[]): string => {
    if (i == 2 && ppLast(columns)) return "left: 328px;";
    const right = (ppLast(columns) ? DAMAGE_HEADER_RIGHT_PP : DAMAGE_HEADER_RIGHT)[i]!;
    return `left: ${right - HEADER_WIDTH - 25}px; width: ${HEADER_WIDTH}px; text-align: right; white-space: nowrap;`;
};

/** The cell on screen: the overworld copy is the `v-if` branch (key 0), the battle copy the `v-else(-if)` (key 1). */
const shownCopy = (row: MoveSlot, text: unknown): MoveChild =>
    text === undefined ? null : { key: row.battle ? 1 : 0, text };

export const moveListLayout = {
    /** The column headers (Title Case like the movepool's), in `.resetsContainer` beside the faults labels. */
    headers: (list: MoveListData): MoveChild[] => list.damage ? [
        { class: "timerTitle moves_header", text: "Move" },
        { key: "damage", children: [0, 1, 2].map((i): MoveNode => ({
            class: "timerTitle moves_header", style: damageHeaderStyle(i, list.columns ?? DEFAULT_DAMAGE_FIELDS),
            fade: !(i == 2 && ppLast(list.columns ?? DEFAULT_DAMAGE_FIELDS)),
            text: damageFieldHeader((list.columns ?? DEFAULT_DAMAGE_FIELDS)[i]!),
        })) },
    ] : [
        { class: "timerTitle moves_header", text: "Move" },
        { children: [
            { class: "timerTitle moves_header", style: "left: 208px;", fade: true, text: "Pwr." },
            { class: "timerTitle moves_header", style: "left: 278px;", fade: true, text: "Acc." },
            { class: "timerTitle moves_header", style: "left: 328px;", fade: !ppLast(list.columns ?? DEFAULT_DAMAGE_FIELDS), text: "PP" },
        ] },
    ],
    /** The moves: one `<tr>` per slot in `.movesetContainer`. */
    moves: (list: MoveListData): MoveChild[] => {
    // The best move (fewest uses to KO, accuracy counted) glows over its row's bar (MoveList.ts `bestMoveGlow`; bars
    // measured off a capture: 41 px apart, x 23-374 on screen; the
    // glow is placed inside `movesetContainer`, whose padding box starts at 3, 654).
    const best = list.damage ? bestMoveIndex(list.rows.map((r) => r?.damage), list.rows.map((r) => Number(r?.pp) !== 0)) : null;
    return [best === null ? null : bestMoveGlow({ left: 20, top: 30 + best * 41, width: 352, height: 38, radius: 9 }),
        // Positioned, so its text paints over the glow instead of under it.
        { tag: "table", ...(best === null ? {} : { style: "position: relative;" }), children: [{ tag: "tbody", children: list.rows.map((row, i): MoveNode => {
        if (!row) return { tag: "tr", children: [] };
        if (list.damage) return { tag: "tr", children: [
            { tag: "th", children: [
                { tag: "img", show: row.overworldIconShown, class: "movesetIcon", src: row.overworldIcon },
                { tag: "img", show: row.battle, class: "movesetIcon", src: row.battleIcon },
            ] },
            { tag: "th", class: "movesetName damageName", children: [shownCopy(row, row.name)] },
            // The three columns the user picked (core/damage/fields.ts), in the same three cells whatever they hold.
            ...DAMAGE_CELLS.map((_, i): MoveNode => {
                const columns = list.columns ?? DEFAULT_DAMAGE_FIELDS;
                const field = columns[i]!;
                return { tag: "th", key: damageColumnKey(i, field), class: damageCellClass(i, columns), fade: !(i == 2 && ppLast(columns)), children: damageColumnChildren(field, row.damage, {
                    power: [moveText(row.power)], accuracy: [moveText(row.accuracy)], pp: [moveText(row.pp)],
                }) };
            }),
        ] };
        const power = (cls: string): MoveNode => ({ key: row.powerKey as MoveNode["key"], class: cls, text: row.power });
        return { tag: "tr", children: [
            { tag: "th", children: [
                { tag: "img", show: row.overworldIconShown, class: "movesetIcon", src: row.overworldIcon },
                { tag: "img", show: row.battle, class: "movesetIcon", src: row.battleIcon },
            ] },
            { tag: "th", class: "movesetName", children: [shownCopy(row, row.name)] },
            { tag: "th", fade: true, children: [power("movesetPower")] },
            { tag: "th", class: "movesetAccuracy", fade: true, children: [shownCopy(row, row.accuracy)] },
            { tag: "th", class: "movesetPP", fade: !ppLast(list.columns ?? DEFAULT_DAMAGE_FIELDS), children: [shownCopy(row, row.pp)] },
        ] };
    }) }] }];
    },
};

const popupFrame = (picture: string) => `images/gen2/ui/${picture}`;

/**
 * The pop-up boxes (`battle_popups`). Accuracy, evasion, field (Reflect, Light Screen, Safeguard) and weather are inside
 * the Battle Pop Ups toggle; bonks and repel follow only their own toggles. Captions lowercase with no colon, stages signed (decision 20).
 */
export const popupBoxes = {
    accuracy: { transition: "fade2", id: "accuracy", frameClass: "colored-image ds", frame: popupFrame("accuracy.svg"),
        labelClass: "accEvaStyle accEvaLabel accuracyLabel", label: "accuracy", valueClass: "accEvaStyle accEvaMod accuracyMod" },
    bonks: { transition: "fade2", lazy: true, id: "bonks", frameClass: "colored-image", frame: popupFrame("bonks.svg"),
        labelClass: "genericLabels bonksLabel", label: "bonks", valueClass: "popUpsStyle bonksValue" },
    bonksBesideBoth: { transition: "fade2", lazy: true, frameClass: "colored-image", frame: popupFrame("bonks_2.svg"),
        labelClass: "genericLabels bonksLabel_1", label: "bonks", valueClass: "popUpsStyle bonksValue_1" },
    repel: { transition: "fade2", lazy: true, frameClass: "colored-image", frame: popupFrame("repel.svg"),
        labelClass: "genericLabels repelLabel", label: "repel steps", valueClass: "popUpsStyle repelSteps" },
    repelBesideBoth: { transition: "fade2", lazy: true, frameClass: "colored-image", frame: popupFrame("repel_2.svg"),
        labelClass: "genericLabels repelLabel_1", label: "repel steps", valueClass: "popUpsStyle repelSteps_1" },
    evasion: { transition: "fade2", id: "evasion", frameClass: "colored-image ds", frame: popupFrame("evasion.svg"),
        labelClass: "accEvaStyle accEvaLabel evasionLabel", label: "evasion", valueClass: "accEvaStyle accEvaMod evasionMod" },
    field: { transition: "fade2", frameClass: "colored-image ds", frame: popupFrame("screens.svg"),
        labelClass: "accEvaStyle accEvaLabel screenLabel", label: "field", valueClass: "accEvaStyle accEvaMod screenTurns" },
    /** The weather's name over its turns left (core/overlay/player/weatherBox.ts). */
    weather: { transition: "fade2", id: "weather", frameClass: "colored-image ds", frame: popupFrame("weather.svg"),
        labelClass: "accEvaStyle accEvaLabel weatherLabel", label: "weather", valueClass: "accEvaStyle accEvaMod weatherTurns" },
} satisfies Record<string, PopupBoxLayout>;

/** Each pop-up box's props (the overlay's `battle_popups`): when it shows and its value, worked out once per change. */
export function battlePopups(vm: any): Record<keyof typeof popupBoxes, PopupBoxProps> {
    const state = vm.g2stateVariable;
    const inBattle = state == "Battle" || state == "From Battle";
    const mon = vm.batt.yourPokemon;
    const stagesRead = mon?.modStageAccuracy?.bytes < 0x0E;
    const tint = `filter: saturate(${vm.ui_saturation})`;
    const shadowTint = `${tint} drop-shadow(0px 0px 1px #000000)`;
    const both = vm.blackouts_resets == "Both";
    const bonk = vm.bonk == true && state == "Overworld";
    const bonks = () => vm.game.properties.patch.steps.bonks.value;
    const repel = vm.repel_counter == true && state == "Overworld" && vm.game.properties.squidgyExtras.repelStepsRemaining?.value > 0;
    const repelSteps = () => vm.game.properties.squidgyExtras.repelStepsRemaining.value;
    const expiring = vm.field_effect_first_expiring;
    const weather = weatherTurns(vm.batt.field?.weather?.value, vm.batt.field?.weatherCount?.value);
    return {
        accuracy: { ...popupBoxes.accuracy, frameStyle: shadowTint, value: formatStage(mon?.modStageAccuracy?.value),
            shown: Boolean(vm.battle_fade == true && mon?.modStageAccuracy?.value != 0 && inBattle && stagesRead) },
        bonks: { ...popupBoxes.bonks, frameStyle: tint, shown: bonk && !both, value: bonk && !both ? bonks() : null },
        bonksBesideBoth: { ...popupBoxes.bonksBesideBoth, frameStyle: tint, shown: bonk && both, value: bonk && both ? bonks() : null },
        repel: { ...popupBoxes.repel, frameStyle: tint, shown: repel && !both, value: repel && !both ? repelSteps() : null },
        repelBesideBoth: { ...popupBoxes.repelBesideBoth, frameStyle: tint, shown: repel && both, value: repel && both ? repelSteps() : null },
        evasion: { ...popupBoxes.evasion, frameStyle: shadowTint, value: formatStage(mon?.modStageEvasion?.value),
            shown: Boolean(vm.battle_fade == true && mon?.modStageEvasion?.value != 0 && inBattle && stagesRead) },
        field: { ...popupBoxes.field, frameStyle: shadowTint, shown: Boolean(inBattle && expiring[2] != 0 && stagesRead),
            value: `${moveText(expiring[0])}: ${moveText(expiring[2])}` },
        weather: { ...popupBoxes.weather, frameStyle: shadowTint, ...weather, shown: inBattle && stagesRead && weather.shown },
    };
}

/** The type badges, both pictures hidden with the type icons toggle and the second for a single type. */
export const typeBadgesLayout: TypeBadgesLayout = {
    wrappers: ["typeIconContainer"],
    imgs: [{ type: 1, class: "type1", show: "any" }, { type: 2, class: "type1", show: "dual" }],
};

/** The type badges' pictures (core/overlay/player/TypeBadges.ts): the battle types in battle, else the species'. */
export function typeBadges(vm: any) {
    const type1 = vm.type1();
    const type2 = vm.type2();
    return {
        layout: typeBadgesLayout,
        src1: `images/gen2/type-icons/${vm.ui_type_icons_modifier}${type1.toLowerCase()}.webp`,
        src2: `images/gen2/type-icons/${vm.ui_type_icons_modifier}${type2.toLowerCase()}.webp`,
        dual: type1 != type2,
        shown: vm.typeIcons == true,
    };
}
