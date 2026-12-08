/**
 * gen5's enemy team panel (trainer battles) as data for the shared `core/overlay/EnemyTeamPanel.ts`: what the overlay
 * computes (`enemyTeamView`, read exactly as the old template read it, each value once per change) and the elements
 * it draws (`enemyTeamLayout`). Species, level and ability come from the trainer data (`enemy_mon_static`); stats,
 * moves and stat stages from the mapper.
 */
import { enemyDamageOf, enemyMoveCell } from "~/core/overlay/enemyMoveCell";
import type { EnemyMoveView } from "~/core/overlay/enemyTeamView";
import { enemyMoveDamage } from "./damage";
import { gen4MonHiddenPowerType, moveIconType } from "~/core/logic/hiddenPowerType";
import { toDisplayString, type StyleValue } from "vue";
import { SQUEEZED_TYPE_ICON, type EnemyChild, type EnemyNode } from "~/core/overlay/EnemyTeamPanel";
import { ENEMY_STAT_LABELS as L, enemyLevelText, FAINTED_TEXT, rowOf, type EnemySlotView, type EnemyTeamView } from "~/core/overlay/enemyTeamView";
import { speedColorClass, speedLabel, speedOrder } from "~/core/logic/speedLabel";
import { twoTrainerHeader, twoTrainerHeaderStyle } from "~/core/logic/twoTrainerBattle";
import { previewOf, trainerOptions, type PreviewTrainer } from "~/core/logic/trainerPreview";
import { trainers_black } from "./data/trainers_black.js";
import { moveCategoryOf, movePowerOf, orderSlots, predictGen5, SendOutOrderCache, type SendOutMon } from "~/core/logic/sendOutOrder";
import { fitTrainerHeader } from "~/core/logic/trainerHeader";
import type { EnemyRowArt } from "~/core/logic/webcamMode";

/**
 * Where `images/gen5/ui/opponent.svg` draws the rows (outer edges, black outline included) and how far the angled corners reach into a
 * row: Webcam Mode's fitted rows (`core/logic/webcamMode.ts` `webcamRowLayout`) keep those parts at their regular size.
 */
export const ENEMY_ROW_ART: EnemyRowArt = { tops: [68, 234, 401, 567, 734, 901], height: 162, cornerTop: 24, cornerBottom: 24 };

/** The live battle's send-out order, frozen for the battle (the rows never move once the panel is up). */
const liveOrder = new SendOutOrderCache();

/** One Pokémon as gen 5's send-out rule reads it: its moves' type, category and base power (pokebw2 reads only those);
 * the species' types for the player. */
function sendOutMon(vm: any, species: unknown, moves: unknown[]): SendOutMon {
    const entry = vm.g5PokemonData[species as string];
    const type1 = entry?.type_1 ?? "Normal";
    return {
        species: String(species),
        types: [type1, entry?.type_2 ?? type1],
        moves: moves.filter(Boolean).map((name) => {
            const data = vm.black_moves[name as string];
            const power = movePowerOf(data?.power);
            return { name: String(name), type: data?.type ?? "Normal", power, category: moveCategoryOf(data?.category, data?.type, power) };
        }),
    };
}

/**
 * The order the trainer's AI sends its team out in against the player's Pokémon (core/logic/sendOutOrder.ts), as
 * party slots; null when the "Predicted Send-Out Order" setting is off. The player's Pokémon is the one in the party
 * (the species pickers only stand in before there is one). `live` keeps the order for the battle.
 */
function sendOutOrder(vm: any, party: SendOutMon[], live: boolean): number[] | null {
    if (vm.send_out_order != true || !party.length) return null;
    const species = vm.game.properties.player.team[0]?.species?.value ?? (vm.evolution ? vm.selected_evolution_species : vm.starter);
    const player = sendOutMon(vm, species, []);
    const compute = () => predictGen5(party, player);
    return live ? liveOrder.get(party, String(species), compute) : compute();
}

/**
 * The stats in label order (decision 26: HP, Atk., Def. on the left, Spe., SpA., SpD. on the right, tiled like the player's stats): label, side and
 * row (the position classes), and the stat (its modifier hides the label; HP's label always shows).
 */
const STATS: [label: string, side: "Left" | "Right", row: 1 | 2 | 3, stat: string][] = [
    [L.hp, "Left", 1, "hp_max"], [L.attack, "Left", 2, "attack"], [L.defense, "Left", 3, "defense"],
    [L.special_attack, "Right", 2, "special_attack"], [L.special_defense, "Right", 3, "special_defense"], [L.speed, "Right", 1, "speed"],
];

export interface Gen5EnemySlot extends EnemySlotView {
    present: boolean;
    /** The slot's styles: `fade_stats`, `fade_enemy_mon_comparison`, `fade_enemy_mon`, `fade_enemy_mon_text`, `enemyFaint`. */
    styles: { stats: StyleValue; comparison?: StyleValue; mon?: StyleValue; text?: StyleValue; faint: StyleValue };
    types: { src: string; shown: boolean }[];
    /** Each stat label after HP is hidden while that stat has a stage (its badge shows instead). */
    labelsShown: boolean[];
    /** In battle: the stage badges (`modifier_values`). */
    mods: { name: string; text: unknown; shown: boolean }[] | null;
}

export interface Gen5EnemyTeam extends EnemyTeamView<Gen5EnemySlot> {
    /** Two trainers are being fought. */
    double: boolean;
    /** The second trainer's Pokémon, drawn in the rows after the first's. `slot` is the party slot + 6. */
    second: Gen5EnemySlot[];
    overlayColor: unknown;
    /** The "UI saturation" setting, for the coloured row art (as the panel frame and the player side use it). */
    uiSaturation: unknown;
    /** The stats art's colour folder (`ui_type_color_modifier`). */
    statsArt: unknown;
    /** `getTrainerGraphic()`'s art, when it has one. */
    art: string | null;
    secondScreen: boolean;
}

/**
 * A Pokémon of a two-trainer battle. `slot` is the party slot, plus 6 for the second trainer (`getEnemyStat`,
 * `speed_comparison`, `enemy_held_item`, `enemy_form`). `ram` is its battle record: the patched STANDARD/gen5 mappers have one
 * for both trainers. The unpatched stock mappers read the wrong records in these battles and have none for the second trainer, so without
 * one this falls back on the party copy, whose HP only changes when the battle ends: no faints or stage badges during it.
 */
function partySlot(vm: any, team: any, slot: number, row: number, ram: any): Gen5EnemySlot {
    const species = team?.species?.value;
    const entry = vm.g5PokemonData[species];
    const state = vm.game.properties.meta.state.value;
    const hp = (ram ?? team)?.stats?.hp?.value;
    const fainted = (ram ? !(hp > 0) : hp === 0) && state != "To Battle";
    const speed = ram ? vm.speed_comparison(slot, team?.stats?.speed?.value).comparison
        : speedLabel(speedOrder(vm.get_stat().Spe, team?.stats?.speed?.value), "enemy");
    const form = species != null ? vm.enemy_form(slot, species) : "";
    return {
        slot,
        row,
        present: true,
        styles: {
            stats: fainted ? "opacity: .5;" : undefined,
            comparison: fainted ? "opacity: .3; filter: grayscale(100%) drop-shadow(0px 1px 2px #000000);" : undefined,
            mon: fainted ? "filter: grayscale(100%);" : undefined,
            text: fainted ? FAINTED_TEXT : undefined,
            faint: undefined,
        },
        speed: { label: speed, svgClass: vm.svgColorClass(speed, ram ?? team) },
        sprite: {
            src: `images/gen5/pokemon/${vm.speciesSpecialCharacters(team?.species)}${form}.webp`,
            style: { transform: vm.enemyTransformFor(species), filter: `drop-shadow(${vm.getEnemySpriteFlipped(species) ? -1 : 1}px 1px 2px)` },
            species,
            resizing: false,
        },
        types: [
            { src: `images/gen5/type-icons-circular/${entry?.type_1?.toLowerCase()}.webp`, shown: true },
            { src: `images/gen5/type-icons-circular/${entry?.type_2?.toLowerCase()}.webp`, shown: entry?.type_1 != entry?.type_2 },
        ],
        species: team?.species,
        level: team?.level,
        ability: team?.ability,
        labelsShown: STATS.map(([, , , stat], i) => i === 0 || !ram || ram.modifiers?.[stat].value == 0),
        stats: STATS.map(([, , , stat], i) => ({ value: toDisplayString(i === 0 || !ram ? team?.stats?.[stat] : vm.getEnemyStat(stat, team?.stats?.[stat], slot)) })),
        moves: [0, 1, 2, 3].map((i) => {
            const move = team?.moves?.[i]?.move?.value;
            // Hidden Power's type from the Pokémon's IVs in memory (core/logic/hiddenPowerType.ts).
            return { known: move != null, icon: `images/gen5/type-icons-circular/${moveIconType(move, vm.black_moves[move]?.type, gen4MonHiddenPowerType(team))}.webp`, name: move };
        }),
        mods: ram && state == "Battle" ? vm.modifier_values.map((name: string) => ({
            name,
            shown: ram.modifiers?.[name].value != 0,
            text: vm.stage_modifiers(ram.modifiers?.[name].value),
        })) : null,
    };
}

export function enemyTeamView(vm: any): Gen5EnemyTeam {
    const props = vm.game.properties;
    const opponent = props.battle.opponent;
    const secondRecords = props.battle.opponent_2?.pkmn_ram;
    const slots = vm.pkmnSlots.map((x: number): Gen5EnemySlot => {
        // Decision 26: a fainted Pokémon (greyscale, as before) and its art at half opacity (were .3 and .6).
        const stats = vm.fade_stats(x) ? "opacity: .5;" : undefined;
        const faint = vm.enemyFaint(x);
        if (!(x < opponent.team_count.value)) return { slot: x, present: false, styles: { stats, faint } } as Gen5EnemySlot;
        // The upstream mappers' opponent records are the wrong Pokémon in a two-trainer battle.
        if (vm.two_trainer_battle && !secondRecords) return partySlot(vm, opponent.team[x], x, x, null);
        const mon = vm.enemy_mon_static[x];
        const team = opponent.team[x];
        const modifiers = opponent.pkmn_ram[`pokemon_${x}_ram`].modifiers;
        const speed = vm.speed_comparison(x, opponent.team[x]?.stats.speed.value).comparison;
        const species = mon?.species?.value;
        const entry = vm.g5PokemonData[mon?.species];
        const damage = enemyMoveDamage(vm, x, [0, 1, 2, 3].map((i) => team.moves[i].move.value));
        return {
            slot: x,
            present: true,
            styles: { stats, comparison: vm.fade_enemy_mon_comparison(x), mon: vm.fade_enemy_mon(x), text: vm.fade_enemy_mon_text(x) ? FAINTED_TEXT : undefined, faint },
            speed: { label: speed, svgClass: vm.svgColorClass(speed, opponent.team[x]) },
            sprite: {
                src: `images/gen5/pokemon/${vm.speciesSpecialCharacters(mon?.species)}${vm.enemy_form(x, mon?.species.value)}.webp`,
                style: { transform: vm.enemyTransformFor(species), filter: `drop-shadow(${vm.getEnemySpriteFlipped(species) ? -1 : 1}px 1px 2px)` },
                species,
                resizing: vm.enemyResize.slot === x,
            },
            types: [
                { src: `images/gen5/type-icons-circular/${entry?.type_1?.toLowerCase()}.webp`, shown: true },
                { src: `images/gen5/type-icons-circular/${vm.g5PokemonData[mon?.species]?.type_2?.toLowerCase()}.webp`, shown: entry?.type_1 != vm.g5PokemonData[mon?.species]?.type_2 },
            ],
            species: mon?.species,
            level: mon?.level,
            ability: mon?.ability,
            labelsShown: STATS.map(([, , , stat], i) => i === 0 || modifiers?.[stat].value == 0),
            stats: STATS.map(([, , , stat], i) => ({
                value: toDisplayString(i === 0 ? team.stats.hp_max : vm.getEnemyStat(stat, team.stats[stat], x)),
            })),
            moves: [0, 1, 2, 3].map((i) => {
                const move = team.moves[i].move.value;
                return { known: move != null, icon: `images/gen5/type-icons-circular/${moveIconType(move, vm.black_moves[move]?.type, gen4MonHiddenPowerType(team))}.webp`, name: move, damage: enemyDamageOf(damage, i) };
            }),
            mods: props.meta.state.value == "Battle" ? vm.modifier_values.map((name: string) => ({
                name,
                shown: modifiers?.[name].value != 0,
                text: vm.stage_modifiers(modifiers?.[name].value),
            })) : null,
        };
    });
    const firstCount = Math.min(6, opponent.team_count.value ?? 0);
    const second = vm.pkmnSlots.slice(0, vm.second_team_count).map((x: number) =>
        partySlot(vm, vm.enemy_2_mon_static[x], x + 6, firstCount + x, secondRecords?.[`pokemon_${x}_ram`] ?? null));
    const graphic = vm.getTrainerGraphic();
    const double = vm.two_trainer_battle;
    // The order is for a single battle against one trainer.
    const count = double ? 0 : Math.min(6, opponent.team_count.value ?? 0);
    const party = vm.pkmnSlots.slice(0, count).map((x: number) => {
        const team = opponent.team[x];
        return sendOutMon(vm, team?.species?.value, [0, 1, 2, 3].map((i) => team?.moves?.[i]?.move?.value));
    });
    return {
        double,
        trainer: double ? twoTrainerHeader(opponent.trainer.value, props.battle.opponent_2.trainer.value) : toDisplayString(opponent.trainer.value) + "'s Team",
        crop: vm.battlePokemonCrop,
        overlayColor: vm.overlay_color,
        uiSaturation: vm.ui_saturation,
        statsArt: vm.ui_type_color_modifier,
        slots: orderSlots(slots, sendOutOrder(vm, party, true)),
        second,
        // Six rows leave no room for the trainer's art over them.
        art: graphic.state == true && !double ? graphic.graphic : null,
        secondScreen: !!vm.second_screen_check,
    };
}

/** The panel art's height for a team of n (the overlay's `battlePokemonCrop`). */
const HEIGHTS: Record<number, string> = { 1: "233px", 2: "399px", 3: "566px", 4: "733px", 5: "898px", 6: "1080px" };

/** The edition's trainer table: Black and White share one; Black 2 / White 2 have none. */
const trainerTable = (vm: any): Record<string, any> | null =>
    vm.selected_game == "Black" || vm.selected_game == "White" ? trainers_black : null;

/** "a Youngster" + "Jimmy" -> "Youngster Jimmy". */
const trainerName = (t: any) => `${String(t.trainer_class ?? "").replace(/^an? /, "")} ${t.name ?? ""}`.trim();

/** The "Trainer" picker's options (the value is the table's trainer id). */
export function trainerPickerOptions(vm: any) {
    return trainerOptions(trainerTable(vm), trainerName, (t) => t.location, (t) => !!t.party?.length);
}

/** The picked trainer (`examined_trainer`), or null. */
export function previewTrainer(vm: any): PreviewTrainer | null {
    const entry = trainerTable(vm)?.[vm.examined_trainer];
    return previewOf(entry, entry ? trainerName(entry) : undefined);
}

/**
 * The trainer preview (decision 14) in the same panel: the picked trainer's team from the trainer table, with the
 * player's turn-order Speed (`get_stat().Spe`) against the table's Speed.
 */
export function trainerPreviewView(vm: any, trainer: PreviewTrainer): Gen5EnemyTeam {
    const player_speed = vm.get_stat().Spe;
    const slots = trainer.party.map((mon, x): Gen5EnemySlot => {
        const order = speedOrder(player_speed, mon.stats.speed);
        const entry = vm.g5PokemonData[mon.species];
        const stats = mon.stats as unknown as Record<string, unknown>;
        // Only during a battle (a wild one: the party slot is the opponent's); a preview has no battle to read.
        const damage = enemyMoveDamage(vm, x, [0, 1, 2, 3].map((i) => mon.moves[i]));
        return {
            slot: x,
            present: true,
            styles: { stats: undefined, comparison: undefined, mon: undefined, text: undefined, faint: undefined },
            speed: { label: speedLabel(order, "enemy"), svgClass: speedColorClass(order, false) },
            sprite: {
                src: `images/gen5/pokemon/${vm.speciesSpecialCharacters(mon.species)}${mon.artSuffix ?? ""}.webp`,
                style: { transform: vm.enemyTransformFor(mon.species), filter: `drop-shadow(${vm.getEnemySpriteFlipped(mon.species) ? -1 : 1}px 1px 2px)` },
                species: mon.species,
                resizing: false,
            },
            types: [
                { src: `images/gen5/type-icons-circular/${entry?.type_1?.toLowerCase()}.webp`, shown: true },
                { src: `images/gen5/type-icons-circular/${entry?.type_2?.toLowerCase()}.webp`, shown: entry?.type_1 != entry?.type_2 },
            ],
            species: mon.species,
            level: mon.level,
            ability: mon.ability,
            labelsShown: STATS.map(() => true),
            stats: STATS.map(([, , , stat]) => ({ value: stats[stat === "hp_max" ? "hp" : stat] })),
            moves: [0, 1, 2, 3].map((i) => ({
                known: mon.moves[i] != null,
                icon: `images/gen5/type-icons-circular/${moveIconType(mon.moves[i], vm.black_moves[mon.moves[i]]?.type, mon.hiddenPowerType)}.webp`,
                name: mon.moves[i],
                damage: enemyDamageOf(damage, i),
            })),
            mods: null,
        };
    });
    const party = trainer.party.map((mon) => sendOutMon(vm, mon.species, mon.moves));
    return {
        double: false,
        second: [],
        trainer: trainer.header ?? trainer.name + "'s Team",
        crop: `height: ${HEIGHTS[trainer.party.length]}; filter: saturate(${vm.ui_saturation}) drop-shadow(0px 0px 1px #000000)`,
        overlayColor: vm.overlay_color,
        uiSaturation: vm.ui_saturation,
        statsArt: vm.ui_type_color_modifier,
        // The wild panel (a header, no trainer) keeps its order.
        slots: orderSlots(slots, trainer.header ? null : sendOutOrder(vm, party, false)),
        art: null,
        secondScreen: false,
    };
}

/**
 * The wild panel ("Show Wild Battles", decision 30): during a wild battle (state Battle, opponent trainer "--", as
 * `enemy_graphic` tells one), the wild Pokémon from the opponent's party in memory (`battle.opponent.team`, which is
 * `battle.wild` in the mapper), drawn as a trainer preview under a "Wild <species>" header. null otherwise. The speed
 * label is the preview's (the player's `get_stat().Spe` against the wild Pokémon's Speed); no stat stages, no faint.
 */
export function wildPreview(vm: any): PreviewTrainer | null {
    const props = vm.game.properties;
    const opponent = props.battle.opponent;
    if (props.meta.state.value != "Battle" || opponent.trainer?.value != "--") return null;
    const count = opponent.team_count.value ?? 0;
    const party: PreviewTrainer["party"] = [];
    for (let x = 0; x < count && x < 6; x++) {
        const mon = opponent.team[x];
        const species = mon?.species?.value;
        if (species == null) continue;
        party.push({
            species,
            level: mon.level?.value,
            ability: mon.ability?.value,
            artSuffix: vm.enemy_form(x, species),
            moves: [0, 1, 2, 3].map((i) => mon.moves?.[i]?.move?.value).filter(Boolean),
            hiddenPowerType: gen4MonHiddenPowerType(mon),
            stats: {
                hp: mon.stats?.hp_max?.value, attack: mon.stats?.attack?.value, defense: mon.stats?.defense?.value,
                special_attack: mon.stats?.special_attack?.value, special_defense: mon.stats?.special_defense?.value, speed: mon.stats?.speed?.value,
            },
        });
    }
    if (party.length === 0) return null;
    return { name: "", header: "Wild " + party.map((mon) => mon.species).join(" & "), party };
}

function slotNodes(slot: Gen5EnemySlot): EnemyNode {
    const x = slot.slot;
    return {
        class: "eFaintTransition",
        style: slot.styles.faint,
        children: [!slot.present ? null : {
            class: `border slots ePkmnStyle ePkmn${rowOf(slot)}`,
            children: [{
                style: slot.styles.mon,
                class: "eFaintTransition",
                children: [{
                    style: slot.styles.text,
                    class: "eFaintTransition",
                    children: [
                        {
                            tag: "img",
                            class: ["ePkmnSprite", { ePkmnSpriteResizing: slot.sprite.resizing }],
                            attrs: { "data-enemy-slot": x, "data-enemy-species": slot.sprite.species },
                            style: slot.sprite.style,
                            src: slot.sprite.src,
                        },
                        {
                            class: "border ePkmnTyping",
                            // Smaller next to the shorter rows; the group is placed by its right edge (style.css), so
                            // it shrinks towards it.
                            squeezeSize: SQUEEZED_TYPE_ICON,
                            squeezeOrigin: "right bottom",
                            children: [
                                { tag: "img", class: "icons moveIcon", src: slot.types[0].src },
                                { tag: "img", show: slot.types[1].shown, class: "icons moveIcon", src: slot.types[1].src },
                            ],
                        },
                        { class: "ePkmnLvlSpecies", text: slot.species },
                        { class: "ePkmnLevel", style: "opacity: .7;", text: enemyLevelText(slot.level) },
                        { class: "ePkmnAbility", style: "opacity: .7;", text: slot.ability },
                        { class: "speed_comparison", text: slot.speed.label },
                        ...STATS.map(([label, side, row], i): EnemyNode => ({
                            ...(i === 0 ? {} : { show: slot.labelsShown[i] }),
                            class: `enemyStatLabel eStatLabel eLabel${side} eLabel${row}`,
                            text: label,
                        })),
                        ...STATS.map(([, side, row], i): EnemyNode => ({
                            class: `align_right eStatValue eValue${side} eValue${row}`,
                            text: slot.stats[i].value,
                        })),
                        {
                            class: "border ePkmnMoves",
                            children: [{
                                tag: "table",
                                class: "enemyMovesetTable",
                                children: [{
                                    tag: "tbody",
                                    children: slot.moves.map((move): EnemyNode => ({
                                        tag: "tr",
                                        show: move.known,
                                        children: [
                                            { tag: "th", children: [{ tag: "img", class: "icons moveIcon", src: move.icon }] },
                                            enemyMoveNameCell(move),
                                        ],
                                    })),
                                }],
                            }],
                        },
                        slot.mods === null ? null : {
                            class: "ePkmnStats",
                            children: [{
                                class: "enemyStatModTable",
                                children: slot.mods.map((mod): EnemyNode => ({ children: [{ show: mod.shown, class: ["enemyMod", `e_${mod.name}`], text: mod.text }] })),
                            }],
                        },
                    ],
                }],
            }],
        }],
    };
}

/** The panel inside the overlay's enemy team branch. */
/** A move's name cell; in a battle the name over its damage (core/overlay/enemyMoveCell.ts), a table cell here. */
function enemyMoveNameCell(move: EnemyMoveView): EnemyNode {
    const cell = enemyMoveCell("align_left", move, "font-size: 14px;");
    return { ...cell, tag: "th", class: "align_left" };
}

export function enemyTeamLayout(view: Gen5EnemyTeam): EnemyChild[] {
    return [
        { key: view.double ? 1 : 0, class: "trainerLabel", style: view.double ? twoTrainerHeaderStyle(String(view.trainer), 26, 24) : undefined, text: view.double ? view.trainer : fitTrainerHeader(view.trainer, 24) },
        { frame: true, class: "colored-image ds", style: [view.crop, { "--url": "url(images/gen5/ui/opponent.svg)" }] },
        ...[...view.slots, ...view.second].map((slot): EnemyNode => ({
            style: slot.styles.stats,
            children: [!slot.present ? null : {
                children: [
                    { tag: "img", class: ["canvas eFaintTransition", slot.speed.svgClass], style: [slot.styles.comparison, { left: "-1px" }], src: `images/gen5/ui/speed_comp/${rowOf(slot)}.svg` },
                    { class: "colored-image", style: `filter: saturate(${view.uiSaturation}); --overlay-color: ${view.overlayColor}; --url: url(images/gen5/ui/enemy_ui/${rowOf(slot)}.svg)` },
                    { tag: "img", src: `images/gen5/enemy-area/stats/${view.statsArt}/${rowOf(slot)}.svg`, style: slot.styles.mon, class: "enemyPng eFaintTransition" },
                ],
            }],
        })),
        { class: "enemyGraphic", children: [...view.slots, ...view.second].map(slotNodes) },
        view.art === null ? null : { tag: "img", src: view.art, style: "position: absolute; top: 0px;" },
        view.secondScreen ? { tag: "img", class: "canvas", src: "images/gen5/ui/second_screen.webp" } : null,
    ];
}
