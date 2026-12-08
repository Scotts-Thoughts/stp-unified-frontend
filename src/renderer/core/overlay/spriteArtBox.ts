/**
 * Where the visible art sits inside a Pokémon picture, as shares of the picture's width and height, for Webcam Mode's
 * shorter enemy rows (`EnemyTeamPanel.ts` `spriteTransform`): a sprite there keeps the size it was styled at when its
 * art fits the shorter row, and shrinks only as much as it has to (Scott, 2026-12-06). Most pictures have empty space
 * above and below a wide Pokémon, so the picture's own height says little about how much room the art needs.
 *
 * Measured once per picture in the page (as `core/shiny/shinyArt.ts` reads pixels: fetch, then a bitmap, so the canvas
 * is never tainted), from a copy at most `SIDE` px across, every pixel more than 1/16 opaque. Reactive: the panel
 * draws a sprite the old way until its box is known, then redraws. `null`: the picture could not be read or is empty.
 */
import { shallowReactive } from "vue";

export interface ArtBox {
    left: number;
    top: number;
    right: number;
    bottom: number;
}

/** The measuring copy's longer side, px: enough for a box within 1% of the picture, cheap for 700 pictures. */
const SIDE = 256;
const ALPHA = 16;

const boxes = shallowReactive(new Map<string, ArtBox | null>());
const pending = new Set<string>();

async function measure(src: string): Promise<ArtBox | null> {
    const response = await fetch(src);
    if (!response.ok) return null;
    const blob = await response.blob();
    const probe = await createImageBitmap(blob);
    const scale = Math.min(1, SIDE / Math.max(probe.width, probe.height));
    const width = Math.max(1, Math.round(probe.width * scale));
    const height = Math.max(1, Math.round(probe.height * scale));
    probe.close();
    const bitmap = await createImageBitmap(blob, { resizeWidth: width, resizeHeight: height, resizeQuality: "medium" });
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    const data = ctx.getImageData(0, 0, width, height).data;
    let left = width, top = height, right = -1, bottom = -1;
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            if (data[(y * width + x) * 4 + 3] > ALPHA) {
                if (x < left) left = x;
                if (x > right) right = x;
                if (y < top) top = y;
                if (y > bottom) bottom = y;
            }
        }
    }
    if (right < 0) return null;
    return { left: left / width, top: top / height, right: (right + 1) / width, bottom: (bottom + 1) / height };
}

/** The picture's art box; `undefined` while it is being measured (asked for the first time, measuring starts). */
export function spriteArtBox(src: string | null | undefined): ArtBox | null | undefined {
    if (!src) return null;
    const known = boxes.get(src); // read first, so a render waiting for this box redraws when it comes
    if (known !== undefined || boxes.has(src)) return known;
    if (!pending.has(src)) {
        pending.add(src);
        measure(src)
            .catch(() => null)
            .then((box) => {
                pending.delete(src);
                boxes.set(src, box);
            });
    }
    return undefined;
}
