import { referenceTransfer } from "./reference";

/**
 * Runs the official-shiny colour transfer (reference.ts) off the page's thread, as recolor.worker.ts does for the
 * recolour: about a second for a 1280 px picture. Sends back the new pixels, or `none` when the art isn't the
 * reference's drawing.
 */
export interface ReferenceJob {
    id: number;
    width: number;
    height: number;
    data: Uint8ClampedArray;
    normal: { width: number; height: number; data: Uint8ClampedArray };
    shiny: { width: number; height: number; data: Uint8ClampedArray };
}

self.onmessage = (event: MessageEvent<ReferenceJob>) => {
    const { id, width, height, data, normal, shiny } = event.data;
    try {
        const out = referenceTransfer({ width, height, data }, normal, shiny);
        if (!out) (self as unknown as Worker).postMessage({ id, none: true });
        else (self as unknown as Worker).postMessage({ id, data: out.data }, [out.data.buffer]);
    } catch (error) {
        (self as unknown as Worker).postMessage({ id, error: error instanceof Error ? error.message : String(error) });
    }
};
