import { recolor, type Override } from "./recolor";
import type { ColorPair, PaletteFile } from "./palette";
import type { RecolorJob } from "./recolor.worker";
import RecolorWorker from "./recolor.worker?worker&inline";
import type { ReferenceJob } from "./reference.worker";
import ReferenceWorker from "./reference.worker?worker&inline";
import { referenceTransfer } from "./reference";
import overrides from "./overrides.json";

/**
 * Shiny species art: the overlay's own picture recoloured into the game's shiny colours by Scott's stp-shiny engine
 * (recolor.ts, copied from K:\Programs\stp-shiny). Its colour tables (`palettes/<game>.json`, national dex number ->
 * [normal colour, shiny colour, pixel count] pairs from the game's own sprites) and per-species fixes
 * (`overrides.json`, the project's `overrides/<dex>.json` files in one) are copied from there too. The species' HOME
 * colours (`palettes/home.json`) guide the match, as stp-shiny's own CLI does (the top of recolor.ts).
 *
 * First, though, the official shiny artwork's colours are moved onto the picture (reference.ts), from the 475 px
 * official normal and shiny artwork in `images/shiny-reference/<dex>.webp` and `<dex>-shiny.webp`. The overlay's art
 * is the official artwork, so this gives the real shiny colours at full size, which the recolour only approximates.
 * The recolour runs only where there's no reference picture or the art is a different drawing.
 *
 * The result is a blob URL, made once per picture and game and kept for the session (the last few only).
 */

/** The colour table for an edition (its `game`), or null where the game has no shinies or no table (gen 1, gens 6-7). */
export function shinyPaletteKey(game: string | null | undefined): string | null {
    const g = (game ?? "").toLowerCase();
    if (/heartgold|soulsilver/.test(g)) return "heartgold-soulsilver";
    if (/crystal/.test(g)) return "crystal";
    if (/gold/.test(g)) return "gold"; // "Gold and Silver": the two games' shiny colours are the same
    if (/silver/.test(g)) return "silver";
    if (/emerald/.test(g)) return "emerald";
    if (/fire\s*red|leaf\s*green/.test(g)) return "firered-leafgreen";
    if (/omega|alpha/.test(g)) return null;
    if (/ruby|sapphire/.test(g)) return "ruby-sapphire";
    if (/platinum/.test(g)) return "platinum";
    if (/diamond|pearl/.test(g)) return "diamond-pearl";
    if (/^(black|white)( 2)?$/.test(g.trim())) return "black-white";
    return null;
}

const paletteFiles = import.meta.glob<PaletteFile>("./palettes/*.json", { import: "default" });
const palettes = new Map<string, Promise<PaletteFile | null>>();

function palette(key: string): Promise<PaletteFile | null> {
    let p = palettes.get(key);
    if (!p) {
        const load = paletteFiles[`./palettes/${key}.json`];
        p = load ? load().catch(() => null) : Promise.resolve(null);
        palettes.set(key, p);
    }
    return p;
}

/** overrides.json: { "<dex>": { "default": Override, "<game key>": Override } }; the game's entry wins. */
function overrideFor(dex: number, key: string): Override {
    const o = (overrides as unknown as Record<string, Record<string, Override>>)[String(dex)];
    return o?.[key] ?? o?.default ?? {};
}

// --- the worker -------------------------------------------------------------------------------
let worker: Worker | null | undefined;
let nextJob = 1;
const jobs = new Map<number, { resolve: (data: Uint8ClampedArray) => void; reject: (error: Error) => void }>();

function getWorker(): Worker | null {
    if (worker !== undefined) return worker;
    try {
        worker = new RecolorWorker();
        worker.onmessage = (event: MessageEvent<{ id: number; data?: Uint8ClampedArray; error?: string }>) => {
            const job = jobs.get(event.data.id);
            if (!job) return;
            jobs.delete(event.data.id);
            if (event.data.data) job.resolve(event.data.data);
            else job.reject(new Error(event.data.error ?? "recolour failed"));
        };
        worker.onerror = (event) => {
            // A worker that can't start: fail what's waiting and do the rest on the page's thread.
            console.warn(`[shiny] recolour worker failed (${event.message}); recolouring on the page instead`);
            for (const job of jobs.values()) job.reject(new Error("worker failed"));
            jobs.clear();
            worker?.terminate();
            worker = null;
        };
    } catch {
        worker = null;
    }
    return worker;
}

function recolorPixels(width: number, height: number, data: Uint8ClampedArray, pairs: ColorPair[], override: Override, guide?: ColorPair[]): Promise<Uint8ClampedArray> {
    const onPage = () => recolor({ width, height, data }, pairs, override, guide).image.data;
    const w = getWorker();
    if (!w) return Promise.resolve(onPage());
    return new Promise<Uint8ClampedArray>((resolve, reject) => {
        const id = nextJob++;
        jobs.set(id, { resolve, reject });
        // The worker gets a copy, so the page still has the pixels if the worker fails.
        const copy = data.slice();
        const job: RecolorJob = { id, width, height, data: copy, pairs, override, guide };
        w.postMessage(job, [copy.buffer]);
    }).catch(onPage);
}

// --- the official shiny reference ------------------------------------------------------------
let referenceWorker: Worker | null | undefined;
const referenceJobs = new Map<number, { resolve: (data: Uint8ClampedArray | null) => void; reject: (error: Error) => void }>();

function getReferenceWorker(): Worker | null {
    if (referenceWorker !== undefined) return referenceWorker;
    try {
        referenceWorker = new ReferenceWorker();
        referenceWorker.onmessage = (event: MessageEvent<{ id: number; data?: Uint8ClampedArray; none?: boolean; error?: string }>) => {
            const job = referenceJobs.get(event.data.id);
            if (!job) return;
            referenceJobs.delete(event.data.id);
            if (event.data.data) job.resolve(event.data.data);
            else if (event.data.none) job.resolve(null);
            else job.reject(new Error(event.data.error ?? "transfer failed"));
        };
        referenceWorker.onerror = (event) => {
            console.warn(`[shiny] reference worker failed (${event.message}); working on the page instead`);
            for (const job of referenceJobs.values()) job.reject(new Error("worker failed"));
            referenceJobs.clear();
            referenceWorker?.terminate();
            referenceWorker = null;
        };
    } catch {
        referenceWorker = null;
    }
    return referenceWorker;
}

type Pixels = { width: number; height: number; data: Uint8ClampedArray };

function transferPixels(art: Pixels, normal: Pixels, shiny: Pixels): Promise<Uint8ClampedArray | null> {
    const onPage = () => referenceTransfer(art, normal, shiny)?.data ?? null;
    const w = getReferenceWorker();
    if (!w) return Promise.resolve(onPage());
    return new Promise<Uint8ClampedArray | null>((resolve, reject) => {
        const id = nextJob++;
        referenceJobs.set(id, { resolve, reject });
        const copy = art.data.slice();
        const job: ReferenceJob = { id, width: art.width, height: art.height, data: copy, normal, shiny };
        w.postMessage(job, [copy.buffer]);
    }).catch(onPage);
}

async function readPixels(src: string): Promise<Pixels | null> {
    const response = await fetch(src);
    if (!response.ok) return null;
    const bitmap = await createImageBitmap(await response.blob());
    const { width, height } = bitmap;
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    return { width, height, data: ctx.getImageData(0, 0, width, height).data };
}

/** The official normal and shiny artwork of a species, or null when there's none. */
async function referencePixels(dex: number): Promise<{ normal: Pixels; shiny: Pixels } | null> {
    try {
        const [normal, shiny] = await Promise.all([readPixels(`images/shiny-reference/${dex}.webp`), readPixels(`images/shiny-reference/${dex}-shiny.webp`)]);
        return normal && shiny ? { normal, shiny } : null;
    } catch {
        return null;
    }
}

// --- pictures ---------------------------------------------------------------------------------
const KEEP = 8;
const results = new Map<string, Promise<string | null>>();

async function build(src: string, dex: number, key: string): Promise<string | null> {
    const art = await readPixels(src);
    if (!art) return null;
    const { width, height } = art;
    // The official shiny colours first; the recolour where there's no reference or the drawing differs.
    const reference = await referencePixels(dex);
    let out = reference ? await transferPixels(art, reference.normal, reference.shiny) : null;
    if (!out) {
        const pal = await palette(key);
        const pairs = pal?.species[String(dex)];
        if (!pairs?.length) return null;
        const guide = key === "home" ? undefined : (await palette("home"))?.species[String(dex)];
        out = await recolorPixels(width, height, art.data, pairs, overrideFor(dex, key), guide);
    }
    if (out.length !== width * height * 4) return null;
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.putImageData(new ImageData(new Uint8ClampedArray(out), width, height), 0, 0);
    return URL.createObjectURL(await canvas.convertToBlob({ type: "image/png" }));
}

/**
 * The shiny version of the species picture at `src` (dex number `dex`) in game colour table `key`: a blob URL, or
 * null when there is no colour table for that species or the picture can't be read. Never rejects.
 */
export function shinyArtUrl(src: string, dex: number, key: string): Promise<string | null> {
    const id = `${key}|${dex}|${src}`;
    let result = results.get(id);
    if (result) {
        results.delete(id); // most recently used last
        results.set(id, result);
        return result;
    }
    result = build(src, dex, key).catch((error) => {
        console.warn(`[shiny] couldn't recolour ${src}: ${error instanceof Error ? error.message : String(error)}`);
        return null;
    });
    results.set(id, result);
    while (results.size > KEEP) {
        const [oldest, old] = results.entries().next().value as [string, Promise<string | null>];
        results.delete(oldest);
        void old.then((url) => url && URL.revokeObjectURL(url));
    }
    return result;
}
