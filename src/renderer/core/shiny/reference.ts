import { labToRgb, rgbToLab, type Lab } from "./color";
import type { RGBAImage } from "./recolor";

/**
 * Shiny art from the official shiny artwork (shinyArt.ts tries this before the recolour).
 *
 * The overlay's species art is the official artwork at 1280 px. PokeAPI has the official artwork
 * and the official shiny artwork of the same drawing at 475 px (`public/images/shiny-reference/`:
 * `<dex>.webp` and `<dex>-shiny.webp`, both cropped to the normal picture's box; made by
 * `tools/shiny/build-shiny-reference.py`). The shiny's colours are moved onto the full-size art:
 * each pixel of the art gets the Lab change (shiny minus normal) of the reference pixels around
 * it, weighted by how close they are and how alike their normal colour is to the art pixel's
 * (a joint bilateral upsample). The colour weight keeps the change of the body off the black line
 * art and the other way round, so the full-size art keeps its own lines and shading while its
 * colours are the official shiny's.
 *
 * Returns null when the art isn't the same drawing as the reference (a different pose or
 * framing), so the caller can fall back to the recolour.
 */

const ALPHA_EDGE = 24;
const RADIUS = 3;
/** Lab distance at which a reference pixel's weight falls to e^-1/2. */
const COLOR_SIGMA = 12;
const MIN_OVERLAP = 0.9;

function opaqueBox(img: RGBAImage): [number, number, number, number] | null {
    const { width, height, data } = img;
    let x0 = width, y0 = height, x1 = -1, y1 = -1;
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            if (data[(y * width + x) * 4 + 3] > ALPHA_EDGE) {
                if (x < x0) x0 = x;
                if (x > x1) x1 = x;
                if (y < y0) y0 = y;
                if (y > y1) y1 = y;
            }
        }
    }
    return x1 < 0 ? null : [x0, y0, x1 + 1, y1 + 1];
}

export function referenceTransfer(art: RGBAImage, normal: RGBAImage, shiny: RGBAImage): RGBAImage | null {
    if (normal.width !== shiny.width || normal.height !== shiny.height) return null;
    const box = opaqueBox(art);
    if (!box) return null;
    const [bx0, by0, bx1, by1] = box;
    const rw = bx1 - bx0, rh = by1 - by0;
    const w = normal.width, h = normal.height;
    // The reference pictures are cropped to the drawing's box, so the boxes must have the same shape.
    if (Math.abs(rw / rh - w / h) > 0.06 * Math.max(1, w / h)) return null;

    // Reference colours in Lab, and the shiny change.
    const n = w * h;
    const normalLab = new Float32Array(n * 3);
    const change = new Float32Array(n * 3);
    const valid = new Uint8Array(n);
    const lab: Lab = [0, 0, 0];
    for (let i = 0; i < n; i++) {
        const p = i * 4;
        valid[i] = normal.data[p + 3] > 128 && shiny.data[p + 3] > 128 ? 1 : 0;
        rgbToLab(normal.data[p], normal.data[p + 1], normal.data[p + 2], lab);
        normalLab[i * 3] = lab[0]; normalLab[i * 3 + 1] = lab[1]; normalLab[i * 3 + 2] = lab[2];
        rgbToLab(shiny.data[p], shiny.data[p + 1], shiny.data[p + 2], lab);
        change[i * 3] = lab[0] - normalLab[i * 3];
        change[i * 3 + 1] = lab[1] - normalLab[i * 3 + 1];
        change[i * 3 + 2] = lab[2] - normalLab[i * 3 + 2];
    }

    // Same drawing? The art's silhouette against the reference's, sampled on the art's grid.
    const sx = w / rw, sy = h / rh;
    let both = 0, either = 0;
    for (let y = 0; y < rh; y += 2) {
        const ry = Math.min(h - 1, Math.floor((y + 0.5) * sy));
        for (let x = 0; x < rw; x += 2) {
            const rx = Math.min(w - 1, Math.floor((x + 0.5) * sx));
            const a = art.data[((by0 + y) * art.width + bx0 + x) * 4 + 3] > 128;
            const b = normal.data[(ry * w + rx) * 4 + 3] > 128;
            if (a && b) both++;
            if (a || b) either++;
        }
    }
    if (!either || both / either < MIN_OVERLAP) return null;

    const spatial: number[] = [];
    for (let dy = -RADIUS; dy <= RADIUS; dy++) for (let dx = -RADIUS; dx <= RADIUS; dx++) spatial.push(Math.exp(-(dx * dx + dy * dy) / 2));
    // exp(-d²/2σ²) for squared Lab distances 0..LUT_MAX, in steps of 1.
    const LUT_MAX = Math.ceil(COLOR_SIGMA * COLOR_SIGMA * 2 * 12);
    const colorWeight = new Float32Array(LUT_MAX + 1);
    for (let i = 0; i <= LUT_MAX; i++) colorWeight[i] = Math.exp(-i / (2 * COLOR_SIGMA * COLOR_SIGMA));

    const out = new Uint8ClampedArray(art.data);
    for (let y = 0; y < rh; y++) {
        const cy = Math.round((y + 0.5) * sy - 0.5);
        for (let x = 0; x < rw; x++) {
            const p = ((by0 + y) * art.width + bx0 + x) * 4;
            if (art.data[p + 3] === 0) continue;
            rgbToLab(art.data[p], art.data[p + 1], art.data[p + 2], lab);
            const cx = Math.round((x + 0.5) * sx - 0.5);
            let wSum = 0, dL = 0, dA = 0, dB = 0;
            let sSum = 0, sL = 0, sA = 0, sB = 0;
            let k = 0;
            for (let dy = -RADIUS; dy <= RADIUS; dy++) {
                const yy = cy + dy;
                for (let dx = -RADIUS; dx <= RADIUS; dx++, k++) {
                    const xx = cx + dx;
                    if (yy < 0 || yy >= h || xx < 0 || xx >= w) continue;
                    const i = yy * w + xx;
                    if (!valid[i]) continue;
                    const ws = spatial[k];
                    const c = i * 3;
                    sSum += ws; sL += ws * change[c]; sA += ws * change[c + 1]; sB += ws * change[c + 2];
                    const e0 = lab[0] - normalLab[c], e1 = lab[1] - normalLab[c + 1], e2 = lab[2] - normalLab[c + 2];
                    const d2 = e0 * e0 + e1 * e1 + e2 * e2;
                    if (d2 >= LUT_MAX) continue;
                    const wt = ws * colorWeight[d2 | 0];
                    wSum += wt; dL += wt * change[c]; dA += wt * change[c + 1]; dB += wt * change[c + 2];
                }
            }
            // No reference colour like this one nearby (the anti-aliased rim): take the plain average.
            if (wSum < 1e-4) {
                if (sSum < 1e-6) continue;
                wSum = sSum; dL = sL; dA = sA; dB = sB;
            }
            const [r, g, b] = labToRgb(lab[0] + dL / wSum, lab[1] + dA / wSum, lab[2] + dB / wSum);
            out[p] = r; out[p + 1] = g; out[p + 2] = b;
        }
    }
    return { width: art.width, height: art.height, data: out };
}
