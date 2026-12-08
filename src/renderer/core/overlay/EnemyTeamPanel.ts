import { createCommentVNode, defineComponent, h, toDisplayString, Transition, vShow, withDirectives, type PropType, type StyleValue, type VNode } from "vue";
import "../styles/enemyPanel.css";
import { spriteArtBox, type ArtBox } from "./spriteArtBox";
import { cropHeight, rowCount, WEBCAM_PANEL_BOTTOM, webcamArtStyleOrHidden, webcamPanelScale, webcamRowLayout, type EnemyRowArt, type FittedRows, type PanelLines } from "../logic/webcamMode";

/**
 * One element of a generation's enemy team panel (`games/genN/enemyPanel.ts`). Strings in `children` are text;
 * `null` is nothing (an empty `v-if`).
 */
export interface EnemyNode {
    /** Default `div`. */
    tag?: string;
    /** The element a template `v-if` branch or `:key` would be: a different key makes a new element. */
    key?: string | number;
    /** As a template's `class` / `:class` (a string, an array or an object). */
    class?: unknown;
    id?: string;
    style?: StyleValue;
    /** `<img>`'s picture. */
    src?: string | null;
    /** Other attributes (the sprite resize tool's `data-enemy-slot` / `data-enemy-species`). */
    attrs?: Readonly<Record<string, unknown>>;
    /** `v-show`; omitted: always shown. */
    show?: boolean;
    /** A `<transition>` of this name around the element (its fade is in each `style.css`). */
    transition?: string;
    /** The element's only content, shown as an interpolation shows it (`null` and `undefined` as ""). */
    text?: unknown;
    children?: readonly EnemyChild[];
    /**
     * Webcam Mode's squeeze only: this text's size as a share of the rows' scale (default 1.2, a little over the rows),
     * for text that is crowded in the shorter rows (gen1's stat numbers and stage badges).
     */
    squeezeText?: number;
    /**
     * The panel art that holds the rows' frames (gens 1-5: the element with the team's `crop`). When the rows are fitted
     * above the webcam (`EnemyTeamPanel`'s `webcamRows`) it is drawn in slices, so each frame's corners keep their shape
     * and only its straight sides get shorter.
     */
    frame?: boolean;
    /** Webcam Mode only: the point a group of type icons is scaled from (default `left bottom`, its corner of the row). */
    squeezeOrigin?: string;
    /**
     * Webcam Mode only: a group of type icons' size in a squeezed or fitted team, as a share of its regular size
     * (default 1). gen5's are `SQUEEZED_TYPE_ICON`.
     */
    squeezeSize?: number;
}
export type EnemyChild = EnemyNode | string | null;

/**
 * A picture named from a value the mapper has not sent yet: `images/gen5/pokemon/null.webp`, a type icon's
 * `undefined.webp`. The team count can arrive a few frames before the species (gens 4-5 debounce each path on its
 * own), and such a picture showed the broken-image icon until the species came.
 */
const MISSING_PICTURE = /(^|\/)(null|undefined)([-.][^/]*)?$/;

/** The load state `core/styles/enemyPanel.css` reads: a picture is hidden until it has loaded, then fades in. */
const STATE = "data-stp-state";
function onPictureLoad(event: Event) {
    (event.target as HTMLElement).setAttribute(STATE, "loaded");
}
function onPictureError(event: Event) {
    (event.target as HTMLElement).setAttribute(STATE, "error");
}
/** A missing picture forgets it had loaded, so the real one fades in when it comes instead of popping in. */
function forgetLoad(vnode: VNode) {
    if (vnode.props?.["data-stp-missing"] !== undefined) (vnode.el as HTMLElement | null)?.removeAttribute(STATE);
}

/** Props an `<img>` of the panel gets on top of its own (see `onPictureLoad`). */
function pictureProps(src: string | null | undefined): Record<string, unknown> {
    const missing = !src || MISSING_PICTURE.test(src);
    return {
        src: missing ? null : src,
        "data-stp-fade": "",
        "data-stp-missing": missing ? "" : undefined,
        onLoad: onPictureLoad,
        onError: onPictureError,
        onVnodeMounted: forgetLoad,
        onVnodeUpdated: forgetLoad,
    };
}

/**
 * Webcam Mode's squeeze (`EnemyTeamPanel`'s `webcam`): the whole panel is drawn `rows` times its height, full width, so
 * the frames and boxes get shorter; text and icons are scaled back up to `text` times their own shape (never squashed),
 * and sprites to `rows` times their size in both directions.
 */
interface Squeeze {
    rows: number;
    text: number;
}

/**
 * gen5's type icons in a squeezed or fitted team, as a share of their regular size (Scott, 2026-11-25: at their regular
 * size they looked about a third too big next to the shorter rows). A layout opts in with `squeezeSize`.
 */
export const SQUEEZED_TYPE_ICON = 0.75;

/** A node's classes as one string (a template class may be a string, an array or an object). */
function classText(value: unknown): string {
    if (typeof value === "string") return value;
    if (Array.isArray(value)) return value.map(classText).join(" ");
    if (value && typeof value === "object") return Object.entries(value).filter(([, on]) => on).map(([name]) => name).join(" ");
    return "";
}

const isIcon = (child: EnemyChild): boolean =>
    child !== null && typeof child === "object" && child.tag === "img" && /icon|type/i.test(classText(child.class));

/**
 * A row of icons on their own (the Pokémon's type icons): drawn as one group, upright at its regular size (or its
 * `squeezeSize`), from the group's bottom left (or its `squeezeOrigin`) so they keep their place in their area.
 */
const isIconGroup = (child: EnemyNode): boolean =>
    child.tag !== "th" && child.tag !== "td" && !!child.children?.length
    && child.children.every((c) => c === null || isIcon(c)) && child.children.some(isIcon);

/** The `transform` in a node's style (an object, a `prop: value;` string, or an array of either), if any. */
function styleTransform(style: unknown): string | undefined {
    if (Array.isArray(style)) return style.map(styleTransform).filter((t) => t !== undefined).pop();
    if (typeof style === "string") return /(?:^|;)\s*transform\s*:\s*([^;]+)/.exec(style)?.[1].trim();
    if (style && typeof style === "object") {
        const value = (style as Record<string, unknown>).transform;
        return typeof value === "string" ? value : undefined;
    }
    return undefined;
}

/**
 * A sprite's transform in the squeeze. The row already takes it to `rows` of its height; across, it is drawn `fit` times
 * the size its sprite settings give it, and that again down, so it keeps its shape. `fit` (Scott, 2026-12-06): the
 * styled size when the art fits in the shorter box, otherwise only as much smaller as it needs (never smaller than
 * `rows`, the old rule, which shrank every sprite with its row, so a wide Pokémon with empty space above and below it,
 * like Rhyperior, came out far smaller than it had to). The box the art has to fit is the sprite's own picture height
 * times `rows`, and the art's share of it comes from `spriteArtBox`; until that is known, `rows`. The sideways offset
 * its sprite settings give it is kept whole, so it sits as far from the centre of its area as it does in the regular
 * layout. (A `scale` property would shrink that offset too and pull every sprite towards its box's centre, right of
 * where it was placed.) Every generation writes `translate(Xpx, Ypx) scale(sx, s)` or `none`.
 */
export function spriteTransform(transform: string | undefined, rows: number, art?: ArtBox | null): string {
    const match = transform && /translate\(\s*([-\d.e]+)px\s*,\s*([-\d.e]+)px\s*\)\s*scale\(\s*([-\d.e]+)\s*,\s*([-\d.e]+)\s*\)/.exec(transform);
    const [x, y, sx, sy] = match ? match.slice(1).map(Number) : [0, 0, 1, 1];
    const tall = art ? (art.bottom - art.top) * Math.abs(sy) : 0;
    const fit = tall > 0 ? Math.min(1, Math.max(rows, rows / tall)) : rows;
    if (!match) return `scale(${fit}, ${fit / rows})`;
    return `translate(${x}px, ${y}px) scale(${sx * fit}, ${(sy * fit) / rows})`;
}

/** The `scale` (a CSS property of its own, so it composes with a sprite's `transform`) that undoes the squeeze. */
function unsqueeze(child: EnemyNode, squeeze: Squeeze | null): Record<string, string> | null {
    if (!squeeze) return null;
    const { rows, text } = squeeze;
    if ("text" in child) {
        const size = child.squeezeText === undefined ? text : Math.min(1, rows * child.squeezeText);
        return { scale: `${size} ${size / rows}` };
    }
    if (isIconGroup(child)) {
        const size = child.squeezeSize ?? 1;
        return { scale: `${size} ${size / rows}`, "transform-origin": child.squeezeOrigin ?? "left bottom" };
    }
    if (child.tag !== "img") return null;
    const cls = classText(child.class);
    if (/sprite/i.test(cls)) return { transform: spriteTransform(styleTransform(child.style), rows, spriteArtBox(child.src)) };
    // A type icon placed on its own (gens 1-3: `ePkmnTypeIcons`, each at its own `left`): regular size, from its bottom
    // left, so the icons keep their size, the distance between them and their place in the corner of their area.
    if (/typeicon/i.test(cls)) return { scale: `1 ${1 / rows}`, "transform-origin": "left bottom" };
    // A lone icon (a move's type) keeps its place in its cell: scaled from its centre, whatever origin its style.css has,
    // and a little smaller than the text, so it sits inside the shorter move row (at the text's size it was too tall).
    if (isIcon(child)) {
        const icon = Math.min(1, rows * 1.05);
        return { scale: `${icon} ${icon / rows}`, "transform-origin": "center" };
    }
    return null; // full-canvas art: squeezed with its row
}

/** The trainer picture in Webcam Mode: its `src` and the style that places it under the team (`webcamArtStyle`). */
interface ArtPlace {
    src: string;
    style: Record<string, string>;
}

const isArt = (child: EnemyChild, art: ArtPlace | null): boolean =>
    art !== null && child !== null && typeof child === "object" && child.tag === "img" && child.src === art.src;

/** The node holds the trainer picture somewhere inside it. */
const holdsArt = (child: EnemyChild, art: ArtPlace | null): boolean =>
    art !== null && child !== null && typeof child === "object" && (isArt(child, art) || !!child.children?.some((c) => holdsArt(c, art)));

function draw(child: EnemyChild, squeeze: Squeeze | null = null, art: ArtPlace | null = null): VNode | string {
    if (child === null) return createCommentVNode("v-if", true);
    if (typeof child === "string") return child;
    const props: Record<string, unknown> = { ...child.attrs };
    if (child.key !== undefined) props.key = child.key;
    if (child.class !== undefined) props.class = child.class;
    if (child.id !== undefined) props.id = child.id;
    if (child.style !== undefined) props.style = child.style;
    if (isArt(child, art)) props.style = child.style === undefined ? art!.style : [child.style, art!.style];
    const upright = unsqueeze(child, squeeze);
    if (upright) {
        props.style = child.style === undefined ? upright : [child.style, upright];
        if ("text" in child) props["data-stp-upright"] = "";
    }
    if (child.tag === "img") Object.assign(props, pictureProps(child.src));
    else if (child.src !== undefined) props.src = child.src;
    // An icon group's icons are scaled with it, not one by one.
    const inner = squeeze && isIconGroup(child) ? null : squeeze;
    const content = "text" in child ? toDisplayString(child.text) : child.children?.map((c) => draw(c, inner, art));
    const element = h(child.tag ?? "div", props, content);
    const vnode = child.show === undefined ? element : withDirectives(element, [[vShow, child.show]]);
    // No `persisted` on a v-show child: only the dev template compiler adds it (see core/overlay/player/PopupBox.ts).
    return child.transition === undefined ? vnode : h(Transition, { name: child.transition }, () => vnode);
}

/** A full-canvas box (see `render`): the containing block of everything it holds. */
const CANVAS_BOX = { position: "absolute", left: "0", top: "0", width: "1920px", height: "1080px" };

/**
 * A box holding `children` drawn with `transform` (from canvas y `origin`), showing only canvas y `from` to `to` of the
 * result. The cut is made outside the transform, on whole pixels of the canvas, so a scaled slice has hard edges where
 * it meets the next one (cut inside the transform, its edge rows came out half see-through: a faint line).
 */
function band(children: (VNode | string)[], from: number, to: number, transform: string, origin: number): VNode {
    return h("div", {
        class: "stp-webcam-fit stp-webcam-band",
        style: { ...CANVAS_BOX, "clip-path": `inset(${from}px 0 ${1080 - to}px 0)` },
    }, [h("div", { class: "stp-webcam-fit stp-webcam-band", style: { ...CANVAS_BOX, transform, "transform-origin": `0 ${origin}px` } }, children)]);
}

/**
 * The fitted team (`webcamRowLayout`): the header as it is, then each row moved to its new place and scaled to its new
 * height. The frame art is drawn in three slices per row: the top corners and the bottom corners at their regular
 * size, only the straight part between them scaled, so the corners keep their angle (as the header keeps its shape).
 * Each row's box holds the whole panel, cut to that row and half the gap on each side of it, so every piece keeps its
 * place; text and icons are kept upright as in the squeeze.
 */
function drawFitted(layout: readonly EnemyChild[], fit: FittedRows, art: EnemyRowArt, cut: number, picture: ArtPlace | null): (VNode | string)[] {
    const rows = layout.filter((child) => !holdsArt(child, picture));
    const pictures = layout.filter((child) => holdsArt(child, picture));
    const isFrame = (child: EnemyChild) => child !== null && typeof child === "object" && child.frame === true;
    const frames = () => rows.filter(isFrame).map((child) => draw(child, null));
    const content = rows.filter((child) => !isFrame(child));
    const out: (VNode | string)[] = [band(rows.map((child) => draw(child, null)), 0, cut, "scaleY(1)", 0)];
    // The frames' shadows reach a little past their edges: each slice keeps up to half the gap beyond them.
    const reach = Math.floor(fit.gap / 2);
    const last = fit.rows.length - 1;
    // The frame slices, all in one see-through group (`.stp-webcam-frames`, core/styles/enemyPanel.css), the art in it
    // drawn solid. When the window is zoomed (main/index.ts fits it with a zoom factor) or Windows scales the screen, a
    // canvas pixel is not a screen pixel, so the cut between two slices falls inside a screen pixel and both slices
    // cover it only partly: the background showed through as a faint line across every row (Scott, 2026-12-06). So
    // the scaled middle slice reaches one pixel under each corner slice, which is drawn over it; with the art solid
    // inside the group, the overlap looks the same as one slice.
    const frameBands: VNode[] = [];
    fit.rows.forEach((row, k) => {
        const top = row.from;
        const bottom = top + art.height;
        const shift = row.to - top;
        const end = row.to + row.height;
        const middle = (row.height - art.cornerTop - art.cornerBottom) / (art.height - art.cornerTop - art.cornerBottom);
        frameBands.push(
            band(frames(), row.to + art.cornerTop - 1, end - art.cornerBottom + 1, `translateY(${shift}px) scaleY(${middle})`, top + art.cornerTop),
            band(frames(), k === 0 ? Math.min(cut, row.to) : row.to - reach, row.to + art.cornerTop, `translateY(${shift}px)`, 0),
            band(frames(), end - art.cornerBottom, end + reach, `translateY(${end - bottom}px)`, 0),
        );
        // The row's box reaches halfway to the next row (and from the header, and to the bottom of the canvas for the last).
        const from = k === 0 ? cut : row.to - fit.gap / 2;
        const to = k === last ? 1080 : end + fit.gap / 2;
        const squeeze = { rows: row.scale, text: Math.min(1, row.scale * 1.2) };
        out.push(band(content.map((child) => draw(child, squeeze)), from, to, `translateY(${shift}px) scaleY(${row.scale})`, top));
    });
    // Under the rows' content, as when each row pushed its own slices first.
    out.splice(1, 0, h("div", { class: "stp-webcam-fit stp-webcam-band stp-webcam-frames", style: CANVAS_BOX }, frameBands));
    out.push(...pictures.map((child) => draw(child, null, picture)));
    return out;
}

/**
 * The enemy team panel on the right side in trainer battles, in all five generations (D9 of
 * docs/ui-audit/D-onstream-right-battle.md, docs/ui-uniformity-plan.md step 5.4): the trainer's name, the panel art,
 * and per Pokémon its sprite, types, moves, stats, stat stages and the speed label.
 *
 * The generations draw it with different element trees and art (gen1/gen2 one design, gen3 another, gens 4-5 a
 * third), and the harness compares every element, so each generation's `layout` turns the plain `view` its overlay
 * computed (`enemyTeamView.ts`) into elements. No generation's rule lives here. The component re-renders only when
 * `view` changes, not with every render of the whole overlay.
 */
export const EnemyTeamPanel = defineComponent({
    name: "EnemyTeamPanel",
    props: {
        /** What the generation's computed worked out (`EnemyTeamView` and the generation's extras). */
        view: { type: Object, required: true },
        /** The generation's element tree for `view`. */
        layout: { type: Function as PropType<(view: any) => readonly EnemyChild[]>, required: true },
        /**
         * Webcam Mode (`core/logic/webcamMode.ts`): a team whose art (`view.crop`'s height) runs past the webcam line is
         * squeezed to fit: the same width, each row shorter, text and icons upright and a little smaller, sprites
         * shrunk evenly (`Squeeze`). With it off, or a team that fits, the element tree is what it was.
         */
        webcam: { type: Boolean, default: false },
        /**
         * The y in the panel art where the trainer's header ends and the first Pokémon's row begins (gens 1-2: 81,
         * gens 3-5: 66). Everything above it, the header with its angled cutout and the panel's top edge level with the
         * game area, is drawn at its regular size; only the rows below it are squeezed.
         */
        webcamHeader: { type: Number, default: 0 },
        /**
         * Where the generation's art draws its rows (`EnemyRowArt`). With it, a team too tall for Webcam Mode or
         * Secondary Screen is fitted row by row instead of squeezed as one block (`webcamRowLayout`): one gap between
         * every row and under the last, and each frame's corners at their regular shape (`frame` nodes are drawn in
         * slices). Without it, the old squeeze.
         */
        webcamRows: { type: Object as PropType<EnemyRowArt | null>, default: null },
        /** The generation's own lines for a shortened panel, where they aren't the shared ones (the 3DS overlay). */
        webcamLines: { type: Object as PropType<PanelLines | null>, default: null },
    },
    computed: {
        /**
         * Webcam Mode's place for the trainer picture (`view.art`, gens 1, 4 and 5): its own shape, under the team's last
         * row (`webcamArtStyle`), or hidden when there is no room. `null` with Webcam Mode off or no picture.
         */
        artPlace(): ArtPlace | null {
            const src = (this.view as { art?: unknown }).art;
            if (!this.webcam || typeof src !== "string") return null;
            const crop = cropHeight((this.view as { crop?: unknown }).crop);
            const panelBottom = this.webcamLines?.panelBottom ?? WEBCAM_PANEL_BOTTOM;
            return { src, style: webcamArtStyleOrHidden(src, this.squeeze || this.fitted ? panelBottom : crop, panelBottom) };
        },
        /** The fitted rows (`webcamRows`), or null when the team fits as it is or the generation gives no rows. */
        fitted(): FittedRows | null {
            const art = this.webcamRows;
            if (!this.webcam || !art) return null;
            return webcamRowLayout(art, rowCount(art, cropHeight((this.view as { crop?: unknown }).crop)), this.webcamLines?.rowsLine);
        },
        squeeze(): Squeeze | null {
            if (this.webcamRows) return null;
            const rows = this.webcam ? webcamPanelScale(cropHeight((this.view as { crop?: unknown }).crop), this.webcamHeader, this.webcamLines?.panelBottom) : 1;
            return rows === 1 ? null : { rows, text: Math.min(1, rows * 1.2) };
        },
    },
    mounted() {
        this.alignUpright();
    },
    updated() {
        this.alignUpright();
    },
    methods: {
        /**
         * Scales each upright text from the side its text is aligned to, so a left-aligned move name stays at the left
         * of its box and a centred stat stays centred.
         */
        alignUpright(): void {
            const parent = (this.$el as Node | null)?.parentElement;
            if (!parent) return;
            for (const el of parent.querySelectorAll<HTMLElement>(".stp-webcam-fit [data-stp-upright]")) {
                const align = getComputedStyle(el).textAlign;
                const side = align === "left" || align === "start" ? "left" : align === "right" || align === "end" ? "right" : "center";
                if (el.style.transformOrigin !== `${side} center`) el.style.transformOrigin = `${side} center`;
            }
        },
    },
    render() {
        const squeeze = this.squeeze;
        const art = this.artPlace;
        const layout = this.layout(this.view);
        const fitted = this.fitted;
        if (fitted) return drawFitted(layout, fitted, this.webcamRows!, this.webcamHeader, art);
        if (!squeeze) return layout.map((child) => draw(child, null, art));
        const cut = this.webcamHeader;
        // The trainer picture is drawn once, outside both boxes, so it keeps its shape (`artPlace` puts it under the team).
        const rows = layout.filter((child) => !holdsArt(child, art));
        const pictures = layout.filter((child) => holdsArt(child, art));
        // Two boxes over the whole 1920x1080 canvas, each holding the whole panel: the first drawn as it is and cut off
        // below the header, the second squeezed from the header's bottom down and cut off above it. Each becomes the
        // containing block of the art (fixed, sized in % of the window: gen4's speed bar) and of every absolutely placed
        // piece (a transform makes it one), so they keep their places and sizes. Clicks go through their empty parts
        // (core/styles/enemyPanel.css gives what they hold its pointer events back).
        const box = { position: "absolute", left: "0", top: "0", width: "1920px", height: "1080px" };
        return [
            h("div", {
                class: "stp-webcam-fit",
                style: { ...box, transform: "scaleY(1)", "clip-path": `inset(0 0 ${1080 - cut}px 0)` },
            }, rows.map((child) => draw(child, null))),
            h("div", {
                class: "stp-webcam-fit",
                style: { ...box, transform: `scaleY(${squeeze.rows})`, "transform-origin": `0 ${cut}px`, "clip-path": `inset(${cut}px 0 0 0)` },
            }, rows.map((child) => draw(child, squeeze))),
            ...pictures.map((child) => draw(child, null, art)),
        ];
    },
});
