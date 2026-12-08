import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "fs";
import { basename, extname, join } from "path";
import { is } from "@electron-toolkit/utils";
import { BrowserWindow, dialog, ipcMain, shell } from "electron";
import { appRoot, userDataRoot } from "./paths";
import { MAX_TOTAL, buildZip, readZip, type ZipEntry } from "./zip";
import {
    BOX_FILE_EXTENSION,
    BOX_SLOTS,
    BOX_WALLPAPERS,
    DEFAULT_BOX_SETTINGS,
    boxFileName,
    emptyBox,
    findInLayout,
    newLayout,
    normaliseBoxPokemon,
    normaliseLayout,
    placeInFirstFree,
    repairLayout,
    type BoxImportResult,
    type BoxLayout,
    type BoxPartyReply,
    type BoxPokemon,
    normaliseNextRun,
    normaliseOverlayStyle,
    type BoxSettings,
    type BoxState,
} from "../shared/box";

/**
 * The Pokémon box's files and its window (2026-12-05). Main is the only writer of the box
 * folder: the Box window and the overlay (a finished run) both ask over IPC, so two windows
 * never write `boxes.json` over each other. Every change is broadcast as `box:changed`.
 * Format and folder layout: src/shared/box.ts.
 */

const root = () => join(userDataRoot(), "box");
const pokemonDir = () => join(root(), "pokemon");
const layoutFile = () => join(root(), "boxes.json");
const settingsFile = () => join(root(), "settings.json");
const ID_FILE = /^[0-9a-zA-Z_-]{4,64}$/;

let getOverlay: () => BrowserWindow | null = () => null;
let boxWindow: BrowserWindow | null = null;

// ---- files -----------------------------------------------------------------------------------

function readJson(file: string): unknown {
    try {
        return JSON.parse(readFileSync(file, "utf-8"));
    } catch {
        return null;
    }
}

function writeJson(file: string, value: unknown): void {
    mkdirSync(join(file, ".."), { recursive: true });
    writeFileSync(file, JSON.stringify(value, null, 2) + "\n");
}

function readAllPokemon(): Record<string, BoxPokemon> {
    const out: Record<string, BoxPokemon> = {};
    if (!existsSync(pokemonDir())) return out;
    for (const name of readdirSync(pokemonDir())) {
        if (extname(name) !== `.${BOX_FILE_EXTENSION}`) continue;
        const id = basename(name, `.${BOX_FILE_EXTENSION}`);
        if (!ID_FILE.test(id)) continue;
        try {
            const mon = normaliseBoxPokemon(readJson(join(pokemonDir(), name)));
            mon.id = id; // the file name is the id
            out[id] = mon;
        } catch (error) {
            console.warn(`[box] skipping ${name}: ${error instanceof Error ? error.message : String(error)}`);
        }
    }
    return out;
}

function readSettings(): BoxSettings {
    const stored = readJson(settingsFile());
    const out: BoxSettings = { ...DEFAULT_BOX_SETTINGS };
    if (stored && typeof stored === "object" && typeof (stored as any).auto_add_finished_runs === "boolean") {
        out.auto_add_finished_runs = (stored as any).auto_add_finished_runs;
    }
    if (stored && typeof stored === "object") out.next_run = normaliseNextRun((stored as any).next_run);
    return out;
}

/** The whole box, with the layout repaired to match the files on disk. */
function loadState(): BoxState {
    const pokemon = readAllPokemon();
    const layout = normaliseLayout(readJson(layoutFile())) ?? newLayout();
    if (repairLayout(layout, Object.keys(pokemon)) || !existsSync(layoutFile())) {
        if (Object.keys(pokemon).length > 0 || existsSync(layoutFile())) writeJson(layoutFile(), layout);
    }
    return { layout, pokemon, settings: readSettings(), folder: root(), queue_active: queueActive };
}

/** Set once the queuer has talked to the control server; lasts until the app quits. */
let queueActive = false;

/**
 * The control server got a request (src/main/control-server.ts): the queuer is driving this overlay,
 * so a boxed custom starter stands aside (see `BoxState.queue_active`). The overlay is told at once,
 * and puts the starter settings the boxed Pokémon replaced back.
 */
export function markQueueActive(): void {
    if (queueActive) return;
    queueActive = true;
    console.log("[box] the queuer is driving the overlay: the custom starter is not used until the overlay restarts");
    broadcast();
}

function savePokemon(mon: BoxPokemon): void {
    writeJson(join(pokemonDir(), `${mon.id}.${BOX_FILE_EXTENSION}`), mon);
}

function saveLayout(layout: BoxLayout): void {
    writeJson(layoutFile(), layout);
}

function broadcast(): void {
    for (const window of BrowserWindow.getAllWindows()) {
        if (!window.isDestroyed()) window.webContents.send("box:changed");
    }
}

/**
 * Adds Pokémon to the box. One whose id is already there is the same Pokémon (a file
 * imported twice) and is skipped. `boxes` (from a zip) are appended as new boxes holding
 * the Pokémon that were added, in their old slots.
 */
function addPokemon(mons: BoxPokemon[], fromBox = 0, boxes?: BoxLayout["boxes"]): BoxImportResult {
    const state = loadState();
    const result: BoxImportResult = { added: [], duplicates: [], failed: [] };
    const added = new Set<string>();
    for (const mon of mons) {
        if (state.pokemon[mon.id]) {
            result.duplicates.push(`${mon.nickname} (${mon.species})`);
            continue;
        }
        savePokemon(mon);
        state.pokemon[mon.id] = mon;
        added.add(mon.id);
        result.added.push(mon.id);
    }
    if (boxes && boxes.length) {
        for (const box of boxes) {
            const slots = box.slots.map((id) => (id && added.has(id) ? id : null));
            if (slots.every((s) => s === null)) continue;
            const index = state.layout.boxes.length;
            state.layout.boxes.push({ name: box.name, wallpaper: box.wallpaper ?? index % 4, slots });
            slots.forEach((id) => id && added.delete(id));
        }
    }
    for (const id of added) placeInFirstFree(state.layout, id, fromBox);
    if (result.added.length) {
        saveLayout(state.layout);
        broadcast();
    }
    return result;
}

function importFile(file: string, fromBox: number): BoxImportResult {
    const name = basename(file);
    if (extname(file).toLowerCase() === ".zip") {
        const entries = readZip(readFileSync(file));
        const mons: BoxPokemon[] = [];
        const failed: string[] = [];
        let boxes: BoxLayout["boxes"] | undefined;
        for (const entry of entries) {
            if (entry.name.toLowerCase().endsWith(`.${BOX_FILE_EXTENSION}`)) {
                try {
                    const mon = normaliseBoxPokemon(JSON.parse(entry.data.toString("utf-8")));
                    const id = basename(entry.name, `.${BOX_FILE_EXTENSION}`);
                    if (ID_FILE.test(id) && mon.id !== id) mon.id = id;
                    mons.push(mon);
                } catch (error) {
                    failed.push(`${entry.name}: ${error instanceof Error ? error.message : String(error)}`);
                }
            } else if (basename(entry.name) === "boxes.json") {
                try {
                    boxes = normaliseLayout(JSON.parse(entry.data.toString("utf-8")))?.boxes;
                } catch {
                    // no layout: the Pokémon go into free slots
                }
            }
        }
        if (mons.length === 0 && failed.length === 0) failed.push(`${name}: no Pokémon files in it`);
        const result = addPokemon(mons, fromBox, boxes);
        result.failed.push(...failed);
        return result;
    }
    try {
        const mon = normaliseBoxPokemon(JSON.parse(readFileSync(file, "utf-8")));
        return addPokemon([{ ...mon, source: mon.source ?? "file" }], fromBox);
    } catch (error) {
        return { added: [], duplicates: [], failed: [`${name}: ${error instanceof Error ? error.message : String(error)}`] };
    }
}

function localDate(when: Date): string {
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${when.getFullYear()}-${pad(when.getMonth() + 1)}-${pad(when.getDate())}`;
}

// ---- the party, from the overlay -------------------------------------------------------------

let partyRequestId = 0;
const partyWaiters = new Map<number, (reply: BoxPartyReply) => void>();

/** Asks the overlay window to read the party of the game that is loaded (core/box/party.ts). */
function requestParty(): Promise<BoxPartyReply> {
    const overlay = getOverlay();
    if (!overlay || overlay.isDestroyed()) return Promise.resolve({ ok: false, error: "The overlay window isn't open." });
    const id = ++partyRequestId;
    return new Promise((resolve) => {
        const timer = setTimeout(() => {
            partyWaiters.delete(id);
            resolve({ ok: false, error: "The overlay didn't answer. Is a game loaded?" });
        }, 5000);
        partyWaiters.set(id, (reply) => {
            clearTimeout(timer);
            partyWaiters.delete(id);
            resolve(reply);
        });
        overlay.webContents.send("box:party-request", id);
    });
}

// ---- the window ------------------------------------------------------------------------------

export function openBoxWindow(): void {
    if (boxWindow && !boxWindow.isDestroyed()) {
        if (boxWindow.isMinimized()) boxWindow.restore();
        boxWindow.focus();
        return;
    }
    boxWindow = new BrowserWindow({
        width: 1100,
        height: 760,
        minWidth: 900,
        minHeight: 620,
        title: "Pokémon Box",
        autoHideMenuBar: true,
        backgroundColor: "#1d2a3a",
        icon: join(appRoot(), "resources", "icons", "default.png"),
        webPreferences: {
            preload: join(__dirname, "../preload/index.js"),
            sandbox: false,
            contextIsolation: false,
            nodeIntegration: true,
        },
    });
    boxWindow.on("closed", () => {
        boxWindow = null;
    });
    boxWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    if (is.dev && process.env["ELECTRON_RENDERER_URL"]) boxWindow.loadURL(`${process.env["ELECTRON_RENDERER_URL"]}/box.html`);
    else boxWindow.loadFile(join(__dirname, "../renderer/box.html"));
}

const dialogParent = (event: Electron.IpcMainInvokeEvent) => BrowserWindow.fromWebContents(event.sender) ?? undefined;

export function registerBoxIpc(getWindow: () => BrowserWindow | null): void {
    getOverlay = getWindow;

    ipcMain.on("box:open-window", () => openBoxWindow());
    ipcMain.handle("box:get", () => loadState());
    ipcMain.handle("box:party", () => requestParty());
    ipcMain.on("box:party-reply", (_event, message: { id: number; reply: BoxPartyReply }) => {
        partyWaiters.get(message?.id)?.(message.reply ?? { ok: false, error: "no reply" });
    });

    /** The Box window's "Import from party": the Pokémon the overlay read, into the box shown. */
    ipcMain.handle("box:add", (_event, mon: unknown, fromBox: number = 0) => {
        try {
            return addPokemon([normaliseBoxPokemon(mon)], Number(fromBox) || 0);
        } catch (error) {
            return { added: [], duplicates: [], failed: [error instanceof Error ? error.message : String(error)] };
        }
    });

    /** The overlay: a custom starter's own look (core/box/boxStyle.ts), saved into its file. Not broadcast. */
    ipcMain.handle("box:set-style", (_event, id: string, style: unknown) => {
        const mon = loadState().pokemon[typeof id === "string" ? id : ""];
        const value = normaliseOverlayStyle(style);
        if (!mon || !value) return false;
        savePokemon({ ...mon, overlay_style: value });
        return true;
    });

    /** The overlay at the end of a run: boxed only when the switch is on. */
    ipcMain.handle("box:finished-run", (_event, mon: unknown) => {
        if (!readSettings().auto_add_finished_runs) return { added: [], duplicates: [], failed: [], skipped: true };
        try {
            const result = addPokemon([normaliseBoxPokemon(mon)]);
            console.log(`[box] finished run boxed: ${(mon as any)?.nickname} (${(mon as any)?.species})`);
            return result;
        } catch (error) {
            console.warn(`[box] finished run not boxed: ${error instanceof Error ? error.message : String(error)}`);
            return { added: [], duplicates: [], failed: [String(error)] };
        }
    });

    ipcMain.handle("box:move", (_event, from: { box: number; slot: number }, to: { box: number; slot: number }) => {
        const state = loadState();
        const boxes = state.layout.boxes;
        const ok = (p: { box: number; slot: number }) => p && boxes[p.box] && p.slot >= 0 && p.slot < BOX_SLOTS;
        if (!ok(from) || !ok(to)) return false;
        const moving = boxes[from.box].slots[from.slot];
        boxes[from.box].slots[from.slot] = boxes[to.box].slots[to.slot];
        boxes[to.box].slots[to.slot] = moving;
        saveLayout(state.layout);
        broadcast();
        return true;
    });

    ipcMain.handle("box:release", async (event, id: string) => {
        const state = loadState();
        const mon = state.pokemon[id];
        if (!mon) return false;
        const answer = await dialog.showMessageBox(dialogParent(event)!, {
            type: "warning",
            buttons: ["Release", "Cancel"],
            defaultId: 1,
            cancelId: 1,
            title: "Release Pokémon",
            message: `Release ${mon.nickname} (${mon.species})?`,
            detail: "Its file is deleted from the box. Export it first if you might want it back.",
        });
        if (answer.response !== 0) return false;
        rmSync(join(pokemonDir(), `${id}.${BOX_FILE_EXTENSION}`), { force: true });
        const at = findInLayout(state.layout, id);
        if (at) state.layout.boxes[at.box].slots[at.slot] = null;
        saveLayout(state.layout);
        if (state.settings.next_run?.id === id) writeJson(settingsFile(), { ...state.settings, next_run: null });
        broadcast();
        return true;
    });

    ipcMain.handle("box:rename-box", (_event, index: number, name: string) => {
        const state = loadState();
        const box = state.layout.boxes[index];
        if (!box || typeof name !== "string") return false;
        box.name = name.trim().slice(0, 16) || `BOX ${index + 1}`;
        saveLayout(state.layout);
        broadcast();
        return true;
    });

    ipcMain.handle("box:set-wallpaper", (_event, index: number, wallpaper: number) => {
        const state = loadState();
        const box = state.layout.boxes[index];
        if (!box) return false;
        box.wallpaper = ((Math.floor(Number(wallpaper)) % BOX_WALLPAPERS) + BOX_WALLPAPERS) % BOX_WALLPAPERS;
        saveLayout(state.layout);
        broadcast();
        return true;
    });

    ipcMain.handle("box:add-box", () => {
        const state = loadState();
        state.layout.boxes.push(emptyBox(state.layout.boxes.length));
        saveLayout(state.layout);
        broadcast();
        return state.layout.boxes.length - 1;
    });

    ipcMain.handle("box:set-settings", (_event, change: Partial<BoxSettings>) => {
        const settings = readSettings();
        if (typeof change?.auto_add_finished_runs === "boolean") settings.auto_add_finished_runs = change.auto_add_finished_runs;
        if (change && "next_run" in change) settings.next_run = normaliseNextRun(change.next_run);
        // "Start a run with this" fills the overlay's starter settings at once: bring it forward so
        // its "Custom starter loaded" card (and Evolution etc.) is right there.
        const started = settings.next_run && settings.next_run.id !== readSettings().next_run?.id;
        writeJson(settingsFile(), settings);
        broadcast();
        const overlay = getOverlay?.();
        if (started && overlay && !overlay.isDestroyed()) {
            if (overlay.isMinimized()) overlay.restore();
            overlay.focus();
        }
        return settings;
    });

    ipcMain.handle("box:export-one", async (event, id: string) => {
        const mon = loadState().pokemon[id];
        if (!mon) return null;
        const picked = await dialog.showSaveDialog(dialogParent(event)!, {
            title: "Export Pokémon",
            defaultPath: boxFileName(mon),
            filters: [{ name: "STP Pokémon", extensions: [BOX_FILE_EXTENSION] }],
        });
        if (picked.canceled || !picked.filePath) return null;
        writeJson(picked.filePath, mon);
        return picked.filePath;
    });

    ipcMain.handle("box:export-all", async (event) => {
        const state = loadState();
        const picked = await dialog.showSaveDialog(dialogParent(event)!, {
            title: "Save all boxes",
            defaultPath: `STP Pokemon Boxes ${localDate(new Date())}.zip`,
            filters: [{ name: "Zip archive", extensions: ["zip"] }],
        });
        if (picked.canceled || !picked.filePath) return null;
        const entries: ZipEntry[] = [{ name: "boxes.json", data: Buffer.from(JSON.stringify(state.layout, null, 2) + "\n") }];
        for (const mon of Object.values(state.pokemon)) {
            entries.push({ name: `pokemon/${mon.id}.${BOX_FILE_EXTENSION}`, data: Buffer.from(JSON.stringify(mon, null, 2) + "\n") });
        }
        writeFileSync(picked.filePath, buildZip(entries, new Date()));
        return picked.filePath;
    });

    ipcMain.handle("box:import", async (event, fromBox: number = 0): Promise<BoxImportResult> => {
        const picked = await dialog.showOpenDialog(dialogParent(event)!, {
            title: "Import Pokémon",
            properties: ["openFile", "multiSelections"],
            filters: [
                { name: "STP Pokémon and box backups", extensions: [BOX_FILE_EXTENSION, "zip"] },
                { name: "STP Pokémon", extensions: [BOX_FILE_EXTENSION] },
                { name: "Box backups", extensions: ["zip"] },
            ],
        });
        if (picked.canceled || picked.filePaths.length === 0) return { added: [], duplicates: [], failed: [], cancelled: true };
        const total: BoxImportResult = { added: [], duplicates: [], failed: [] };
        for (const file of picked.filePaths) {
            try {
                if (statSync(file).size > MAX_TOTAL) throw new Error("the file is too big");
                const result = importFile(file, Number(fromBox) || 0);
                total.added.push(...result.added);
                total.duplicates.push(...result.duplicates);
                total.failed.push(...result.failed);
            } catch (error) {
                total.failed.push(`${basename(file)}: ${error instanceof Error ? error.message : String(error)}`);
            }
        }
        return total;
    });

    ipcMain.handle("box:reveal", async () => {
        mkdirSync(pokemonDir(), { recursive: true });
        await shell.openPath(root());
        return root();
    });
}
