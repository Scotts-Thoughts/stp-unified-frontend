/**
 * Reads a generation's per-species style default files (`games/genN/data/style/*.json`) into one
 * table keyed by file name, `index` skipped, in the glob's order.
 *
 * The files are bundled into the generation's own chunk (`import.meta.glob(..., { eager: true })`),
 * so they arrive with the module in one read. They used to be one lazy chunk each: first awaited one
 * by one (2.5 s of gen4's 2.9 s load, 2026-11-02), then all at once, which was fine for 140-390 files
 * but not for the 1,700-2,800 per generation the generated styles (2026-11-25) made: gen4's overlay
 * took ~2.5 s to appear again (measured 2026-11-29), long enough to miss Platinum's new-game flag.
 */
export async function loadStyleFiles(
    files: Record<string, unknown>,
    sourceDir?: string,
): Promise<Record<string, Record<string, unknown>>> {
    const table: Record<string, Record<string, unknown>> = {};
    for (const [path, value] of Object.entries(files)) {
        const name = path.slice(path.lastIndexOf("/") + 1, -".json".length);
        if (name === "index") continue;
        if (value && typeof value === "object") table[name] = value as Record<string, unknown>;
    }
    if (sourceDir) mergeLiveStyleFiles(table, await liveStyleFiles(sourceDir));
    return table;
}

/**
 * In the Cutter editor (src/main/cutter.ts), the style files as they are in the checkout's
 * source now: what the user last styled on their computer, which the build in use may
 * predate. Null anywhere else, or when the main process cannot say.
 */
async function liveStyleFiles(sourceDir: string): Promise<Record<string, unknown> | null> {
    const ask = (window as unknown as { api?: { cutter_style_files?: ((dir: string) => Promise<unknown>) | null } }).api?.cutter_style_files;
    if (!ask) return null;
    try {
        const live = await ask(sourceDir);
        return live && typeof live === "object" ? (live as Record<string, unknown>) : null;
    } catch (e) {
        console.error(`[styleFiles] could not read the live style files of ${sourceDir}:`, e);
        return null;
    }
}

/** The live files over the bundled ones: a file says `null` for a style removed. */
export function mergeLiveStyleFiles(table: Record<string, Record<string, unknown>>, live: Record<string, unknown> | null): void {
    if (!live) return;
    for (const [name, value] of Object.entries(live)) {
        if (value && typeof value === "object") table[name] = value as Record<string, unknown>;
        else if (value === null) delete table[name];
    }
}
