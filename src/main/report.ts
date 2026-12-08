import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "fs";
import { join, relative } from "path";
import { app, ipcMain, shell, type BrowserWindow } from "electron";
import { appRoot, userDataRoot } from "./paths";
import type { ReportPayload } from "../shared/report";
import { buildZip, type ZipEntry } from "./zip";

/**
 * The "Report" button (core/report/ReportButton.vue): everything someone needs to send
 * Scott about a problem, in one zip under `<appRoot>/reports/`.
 *
 *   report:capture  the window's picture and the log as they are now (held here until save/cancel)
 *   report:save     the user's title, description, drawn-on picture and the overlay's context
 *                   -> `reports/<YYYY-MM-DD> <title>.zip`, shown in Explorer/Finder
 *   report:cancel   drops what capture held
 *
 * The log is collected here from the start (`startReportLog`), through `console-message`
 * on the overlay window and a wrapper around main's own console: nothing is added to or
 * changed in either console's output, which the parity harness compares.
 */

const MAX_LINES = 5000;
const lines: string[] = [];

function push(line: string): void {
    lines.push(line);
    if (lines.length > MAX_LINES) lines.splice(0, lines.length - MAX_LINES);
}

function stamp(): string {
    return new Date().toISOString();
}

function describe(value: unknown): string {
    if (typeof value === "string") return value;
    if (value instanceof Error) return value.stack ?? `${value.name}: ${value.message}`;
    try {
        return JSON.stringify(value);
    } catch {
        return String(value);
    }
}

/** Wraps main's console once; each call still goes to the original method first. */
let mainConsoleWrapped = false;
function wrapMainConsole(): void {
    if (mainConsoleWrapped) return;
    mainConsoleWrapped = true;
    for (const level of ["log", "info", "warn", "error", "debug"] as const) {
        const original = console[level].bind(console);
        console[level] = (...args: unknown[]) => {
            original(...args);
            push(`${stamp()} [main:${level}] ${args.map(describe).join(" ")}`);
        };
    }
}

/** Starts the log for this window: its console, crashes and reloads. Call once per window. */
export function startReportLog(window: BrowserWindow): void {
    wrapMainConsole();
    const contents = window.webContents;
    contents.on("console-message", (event) => {
        const source = event.sourceId ? ` (${event.sourceId.replace(/^.*\/(src|out|node_modules)\//, "$1/")}:${event.lineNumber})` : "";
        push(`${stamp()} [${event.level}] ${event.message}${source}`);
    });
    contents.on("did-navigate", (_event, url) => push(`${stamp()} [page] loaded ${url}`));
    contents.on("render-process-gone", (_event, details) => push(`${stamp()} [page] renderer gone: ${details.reason} (exit ${details.exitCode})`));
    contents.on("unresponsive", () => push(`${stamp()} [page] not responding`));
    contents.on("responsive", () => push(`${stamp()} [page] responding again`));
}

// --- the report -------------------------------------------------------------------

interface Capture {
    when: Date;
    screenshot: Buffer;
    log: string;
}

let pending: Capture | null = null;

/** `YYYY-MM-DD` in local time. */
function localDate(when: Date): string {
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${when.getFullYear()}-${pad(when.getMonth() + 1)}-${pad(when.getDate())}`;
}

/** A title made safe for a file name on Windows and macOS. */
function fileTitle(title: string): string {
    const cleaned = title
        .replace(/[<>:"/\\|?*\u0000-\u001f]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .replace(/[. ]+$/, "")
        .slice(0, 80)
        .trim();
    return cleaned || "Issue";
}

/** A name in `folder` that is not taken yet: `name.zip`, then `name (2).zip`... */
function freeName(folder: string, base: string): string {
    let candidate = join(folder, `${base}.zip`);
    for (let n = 2; existsSync(candidate); n++) candidate = join(folder, `${base} (${n}).zip`);
    return candidate;
}

/**
 * A settings file with its secrets blanked. The user state holds the OBS WebSocket
 * password (`obs_websocket_password`, core/logic/obs.ts), and a report is something
 * the user sends to someone else, so any JSON value whose key looks like a password,
 * token or secret is replaced with "<redacted>". A file that is not JSON is unchanged.
 */
function redactSecrets(name: string, data: Buffer): Buffer {
    if (!name.toLowerCase().endsWith(".json")) return data;
    let changed = false;
    const walk = (value: unknown): unknown => {
        if (Array.isArray(value)) return value.map(walk);
        if (!value || typeof value !== "object") return value;
        const out: Record<string, unknown> = {};
        for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
            if (/password|passwd|secret|token/i.test(key) && typeof inner === "string" && inner !== "") {
                out[key] = "<redacted>";
                changed = true;
            } else {
                out[key] = walk(inner);
            }
        }
        return out;
    };
    try {
        const redacted = walk(JSON.parse(data.toString("utf-8")));
        return changed ? Buffer.from(JSON.stringify(redacted, null, 2), "utf-8") : data;
    } catch {
        return data;
    }
}

/** Every file under the user-data folder (the settings), as `settings/...` entries, secrets blanked. */
function settingsEntries(): ZipEntry[] {
    const root = userDataRoot();
    const entries: ZipEntry[] = [];
    const walk = (folder: string) => {
        if (!existsSync(folder)) return;
        for (const item of readdirSync(folder, { withFileTypes: true })) {
            const full = join(folder, item.name);
            if (item.isDirectory()) walk(full);
            else if (item.isFile() && statSync(full).size <= 20 * 1024 * 1024) {
                entries.push({ name: `settings/${relative(root, full).split("\\").join("/")}`, data: redactSecrets(item.name, readFileSync(full)) });
            }
        }
    };
    try {
        walk(root);
    } catch (error) {
        entries.push({ name: "settings/READ-ERROR.txt", data: Buffer.from(describe(error)) });
    }
    return entries;
}

function reportText(payload: ReportPayload, capture: Capture): string {
    const context = Object.entries(payload.context ?? {})
        .map(([key, value]) => `${key}: ${typeof value === "string" ? value : describe(value)}`)
        .join("\n");
    return [
        `Title: ${payload.title.trim()}`,
        `Date: ${capture.when.toString()}`,
        "",
        "Description:",
        payload.description.trim() || "(none)",
        "",
        "--- App ---",
        `stp-overlay ${app.getVersion()}${app.isPackaged ? "" : " (development)"}`,
        `Electron ${process.versions.electron}, Chrome ${process.versions.chrome}, Node ${process.versions.node}`,
        `System: ${process.platform} ${process.getSystemVersion()} ${process.arch}`,
        "",
        "--- Overlay ---",
        context,
        "",
    ].join("\n");
}

export function registerReportIpc(getWindow: () => BrowserWindow | null): void {
    ipcMain.handle("report:capture", async () => {
        const window = getWindow();
        if (!window || window.isDestroyed()) throw new Error("No overlay window to capture");
        const image = await window.webContents.capturePage();
        pending = { when: new Date(), screenshot: image.toPNG(), log: lines.join("\n") + "\n" };
        return `data:image/png;base64,${pending.screenshot.toString("base64")}`;
    });

    ipcMain.handle("report:cancel", () => {
        pending = null;
    });

    ipcMain.handle("report:save", async (_e, payload: ReportPayload) => {
        const capture = pending;
        if (!capture) throw new Error("Nothing captured; press Report again");
        const entries: ZipEntry[] = [
            { name: "report.txt", data: Buffer.from(reportText(payload, capture), "utf-8") },
            { name: "screenshot.png", data: capture.screenshot },
        ];
        const annotated = /^data:image\/png;base64,(.*)$/.exec(payload.annotated ?? "");
        if (annotated) entries.push({ name: "screenshot-annotated.png", data: Buffer.from(annotated[1], "base64") });
        entries.push({ name: "console.log", data: Buffer.from(capture.log, "utf-8") });
        entries.push(...settingsEntries());

        const folder = join(appRoot(), "reports");
        mkdirSync(folder, { recursive: true });
        const file = freeName(folder, `${localDate(capture.when)} ${fileTitle(payload.title)}`);
        writeFileSync(file, buildZip(entries, capture.when));
        pending = null;
        shell.showItemInFolder(file);
        return file;
    });
}
