import type { DamageField } from "~/core/damage/fields";
import { createCommentVNode, defineComponent, h, toDisplayString, vShow, withDirectives, type PropType, type VNode } from "vue";

/**
 * One of the player's moves as the move list shows it (C3 of docs/ui-audit/C-onstream-player.md): plain values,
 * worked out once per change by the overlay's computed (`games/genN/playerPanel.ts` `playerMoveList`), not by the
 * template on every render of the whole overlay.
 */
export interface MoveRow {
    /** The move's name as shown. */
    name: unknown;
    /** The type icon's picture. */
    icon?: string | null;
    power?: unknown;
    /** The power cell's key (gens 1-2): a new value makes a new element, as the old template's `:key` did. */
    powerKey?: unknown;
    accuracy?: unknown;
    pp?: unknown;
    /** The damage-class icon's picture (gens 4-5). */
    category?: string | null;
    /**
     * In a battle: the damage against the enemy out (core/damage/calc.ts), shown in place of power, accuracy and PP.
     * Null for a move the calculator doesn't know.
     */
    damage?: MoveDamageText | null;
}

/** A move's damage as the move list draws it (core/damage/calc.ts `MoveDamage`). */
export interface MoveDamageText {
    /** HP: "23–28". */
    hp: string;
    /** Percent of the target's max HP: "41–49%" ("0%" when immune). */
    pct: string;
    /** "2HKO" or "2HKO 56%": `koParts` splits off the chance, which is drawn smaller. */
    ko: string;
    /** The chance one hit KOs: "37%". */
    koChance?: string;
    /** Average uses to KO, accuracy counted (core/damage/calc.ts `expectedUsesToKo`): picks the best move. */
    expectedUses?: number | null;
    /** Average damage of a use that lands: breaks a tie between moves that take as many uses. */
    meanDamage?: number;
}

/** A move's power, accuracy and PP as the generation draws them out of a battle (a damage column can show them). */
export interface PlainMoveCells {
    power: MoveChild[];
    accuracy: MoveChild[];
    pp: MoveChild[];
}

/**
 * What one of the three damage columns shows for a move (the user's pick, core/damage/fields.ts). The power, accuracy
 * and PP come from the generation, which draws them as it does out of a battle.
 */
export function damageColumnChildren(field: DamageField, damage: MoveDamageText | null | undefined, plain: PlainMoveCells): MoveChild[] {
    switch (field) {
        case "none": return [];
        case "hp": return [damage?.hp ?? "—"];
        case "pct": return [damage?.pct ?? "—"];
        case "ko": return koChildren(damage?.ko || "—");
        case "ko_chance": return [damage?.koChance ?? "—"];
        case "accuracy": return plain.accuracy;
        case "pp": return plain.pp;
        case "power": return plain.power;
    }
}

/** Where a generation's move-row background (its artwork's pill or bar) is, in the move list's coordinates. */
export interface MoveRowBox {
    left: number;
    top: number;
    width: number;
    height: number;
    radius: number;
}

/**
 * The best move's glow (core/damage/fields.ts `bestMoveIndex`): a soft green fill over the move's row background,
 * drawn before the move's cells so the text stays on top. The rows are artwork, not elements, so each generation
 * gives the box it measured, in the coordinates of the element the glow is drawn in (`position: absolute`, never
 * `fixed`: a fixed box ignores where the panel really is, and any ancestor's filter or transform moves it). Looks in
 * core/styles/player.css.
 */
export function bestMoveGlow(box: MoveRowBox | null | undefined): MoveChild {
    if (!box) return null;
    return { key: "bestMoveGlow", class: "bestMoveGlow", fade: true, style:
        `position: absolute; left: ${box.left}px; top: ${box.top}px; width: ${box.width}px; height: ${box.height}px; border-radius: ${box.radius}px;` };
}

/** A damage column cell's key: a new pick makes a new element (and never meets an out-of-battle cell's key). */
export const damageColumnKey = (column: number, field: DamageField): string => `dmg${column}-${field}`;

/** "2HKO 56%" → ["2HKO", "56%"]; "2HKO" → ["2HKO", null]. */
export function koParts(ko: string | null | undefined): [string, string | null] {
    const [count, chance] = String(ko ?? "").split(" ");
    return [count ?? "", chance ?? null];
}

/** The move list's KO cell: "2HKO - 56%", the chance the same size as the count (Scott, 2026-11-30). */
export function koChildren(ko: string | null | undefined): MoveChild[] {
    const [count, chance] = koParts(ko);
    return chance ? [`${count} - ${chance}`] : [count];
}

/**
 * One element of a generation's move list. Strings in `children` are text; `null` is nothing (an empty `v-if`).
 */
export interface MoveNode {
    /** Default `div`. */
    tag?: string;
    /** The element a template `v-if` branch or `:key` would be: a different key makes a new element. */
    key?: string | number | symbol | null;
    class?: string;
    id?: string;
    style?: string | Readonly<Record<string, string>>;
    /** `<img>`'s picture. */
    src?: string | null;
    /** `v-show`; omitted: always shown. */
    show?: boolean;
    /** The element's only content, shown as an interpolation shows it (`null` and `undefined` as ""). */
    text?: unknown;
    children?: readonly MoveChild[];
    /**
     * Fades out and back in when the list goes into or out of a battle's damage columns (`MoveList`): the cells whose
     * content changes (power, accuracy, the damage columns, their headers, the highlight). Everything else (icons,
     * names, a PP that stays put) is left still.
     */
    fade?: boolean;
}
export type MoveChild = MoveNode | string | null;

function draw(child: MoveChild, fade?: Readonly<Record<string, string>>): VNode | string {
    if (child === null) return createCommentVNode("v-if", true);
    if (typeof child === "string") return child;
    const props: Record<string, unknown> = {};
    if (child.key !== undefined && child.key !== null) props.key = child.key;
    if (child.class !== undefined) props.class = child.class;
    if (child.id !== undefined) props.id = child.id;
    const fadeHere = child.fade ? fade : undefined;
    if (child.style !== undefined || fadeHere) props.style = fadeHere ? [child.style, fadeHere] : child.style;
    if (child.src !== undefined) props.src = child.src;
    const content = "text" in child ? toDisplayString(child.text) : child.children?.map((c) => draw(c, fade));
    const vnode = h(child.tag ?? "div", props, content);
    return child.show === undefined ? vnode : withDirectives(vnode, [[vShow, child.show]]);
}

/**
 * The player's move list and its column headers, in every generation.
 *
 * The five generations draw it with different element trees (gen1 and gen3 a block of `<div>`s, gen2 a table with a
 * battle and an overworld copy of each cell, gens 4-5 one table per move slot), and the harness compares every
 * element, so each generation's `layout` (in `games/genN/playerPanel.ts`) turns the plain `list` its overlay computed
 * into elements. No generation's rule lives here. The component re-renders only when `list` changes.
 */
export const MoveList = defineComponent({
    name: "MoveList",
    props: {
        /** What the generation's computed worked out: its rows, and anything its layout needs (state, toggles). */
        list: { type: Object, required: true },
        /** The generation's element tree for `list`. */
        layout: { type: Function as PropType<(list: any) => readonly MoveChild[]>, required: true },
    },
    data: () => ({
        /** While fading out: the list as it was before the switch, drawn until the swap. */
        held: null as Record<string, any> | null,
        /** "out": the old list fading out; "in": the new list fading in; "shown": normal. */
        phase: "shown" as "out" | "in" | "shown",
        timer: 0 as ReturnType<typeof setTimeout> | 0,
    }),
    watch: {
        /**
         * Into or out of a battle's damage columns (`list.damage`) the cells marked `fade` fade out, the list swaps,
         * and they fade back in, instead of snapping from power/accuracy to damage; the move names and icons stay
         * still (Scott, 2026-12-01). Other changes draw at once.
         */
        list(now: Record<string, any> | null, before: Record<string, any> | null) {
            if (!now || !before || !!now.damage === !!before.damage || this.phase === "out") return;
            this.held = before;
            this.phase = "out";
            clearTimeout(this.timer);
            this.timer = setTimeout(() => {
                this.held = null;
                this.phase = "in";
                this.timer = setTimeout(() => { this.phase = "shown"; this.timer = 0; }, MOVE_LIST_FADE_MS);
            }, MOVE_LIST_FADE_MS);
        },
    },
    beforeUnmount() {
        clearTimeout(this.timer);
    },
    render() {
        // Keyframe animations (core/styles/player.css), not an inline opacity: they fade from and back to each
        // element's own opacity (gen 3's headers are 0.72), and leave nothing behind once shown.
        const fade = this.phase === "out" ? { animation: `stpMoveListOut ${MOVE_LIST_FADE_MS}ms ease forwards` }
            : this.phase === "in" ? { animation: `stpMoveListIn ${MOVE_LIST_FADE_MS}ms ease` } : undefined;
        return this.layout(this.held ?? this.list).map((child) => draw(child, fade));
    },
});

/** How long the move list takes to fade out, and again to fade in, when a battle's damage columns come or go. */
export const MOVE_LIST_FADE_MS = 200;
