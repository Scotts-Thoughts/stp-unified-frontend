import { existsSync, mkdirSync, writeFileSync } from "fs";
import { join } from "path";
import { ClipboardItem, clipboard, ipcMain, shell, type BrowserWindow } from "electron";
import { appRoot } from "./paths";

/**
 * The game screenshot's back end (core/screenshot/screenshot.ts does the drawing).
 *
 *   screenshot:capture   the overlay's picture now, drawn at 1920x1080 (captureAt1080p), as a PNG data URL
 *   screenshot:save      PNG bytes + a name -> `<appRoot>/screenshots/<name>.png` (a " (2)" etc. if taken),
 *                        also put on the clipboard; returns the path
 *   screenshot:reveal    opens `<appRoot>/screenshots` in Explorer/Finder, creating it first
 */

/** The renderer's name (core/screenshot `screenshotName`) made safe for a file name on Windows and macOS. */
function fileName(name: unknown): string {
    const cleaned = typeof name === "string"
        ? name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "").trim().replace(/[. ]+$/, "").slice(0, 120)
        : "";
    return cleaned || "screenshot";
}

function freeName(folder: string, base: string): string {
    let candidate = join(folder, `${base}.png`);
    for (let n = 2; existsSync(candidate); n++) candidate = join(folder, `${base} (${n}).png`);
    return candidate;
}

/**
 * The overlay drawn fresh at exactly 1920x1080, whatever the window's size or Windows display scaling.
 * `capturePage` returns the window's own pixels, so a window smaller than 1920x1080 gave a blurry
 * stretched picture. DevTools' `Page.captureScreenshot` re-draws the page at the scale asked for instead:
 * the clip is the page's area in window units (1920x1080 times fitZoom's zoom, top-left), and the output
 * is clip x scale x display scaling, so `scale = 1 / devicePixelRatio` (which is zoom x display scaling)
 * makes it 1920x1080. Tested in Electron 45 at several window sizes and display scalings: always
 * 1920x1080, and the page saw no resize while it ran.
 */
async function captureAt1080p(window: BrowserWindow): Promise<string> {
    const contents = window.webContents;
    const zoom = contents.getZoomFactor();
    const dpr = Number(await contents.executeJavaScript("window.devicePixelRatio"));
    if (!(zoom > 0) || !(dpr > 0)) throw new Error(`odd zoom ${zoom} / devicePixelRatio ${dpr}`);
    const debug = contents.debugger;
    const attachedHere = !debug.isAttached();
    if (attachedHere) debug.attach("1.3");
    try {
        const result = await debug.sendCommand("Page.captureScreenshot", {
            format: "png",
            clip: { x: 0, y: 0, width: 1920 * zoom, height: 1080 * zoom, scale: 1 / dpr },
        });
        return `data:image/png;base64,${result.data}`;
    } finally {
        if (attachedHere) debug.detach();
    }
}

export function registerScreenshotIpc(getWindow: () => BrowserWindow | null): void {
    ipcMain.handle("screenshot:reveal", async () => {
        const folder = join(appRoot(), "screenshots");
        mkdirSync(folder, { recursive: true });
        const error = await shell.openPath(folder);
        if (error) console.warn(`[screenshot] could not open ${folder}: ${error}`);
        return folder;
    });

    ipcMain.handle("screenshot:capture", async () => {
        const window = getWindow();
        if (!window || window.isDestroyed()) throw new Error("No overlay window to capture");
        try {
            return await captureAt1080p(window);
        } catch (error) {
            // Stretched to 1920x1080 by the renderer: soft when the window is smaller, but still a picture.
            console.warn("[screenshot] full-size capture failed, using the window's own size:", error);
            const image = await window.webContents.capturePage();
            return `data:image/png;base64,${image.toPNG().toString("base64")}`;
        }
    });

    ipcMain.handle("screenshot:save", async (_e, png: Uint8Array, name: unknown) => {
        const data = Buffer.from(png);
        if (data.length < 8 || data.readUInt32BE(0) !== 0x89504e47) throw new Error("Not a PNG");
        const folder = join(appRoot(), "screenshots");
        mkdirSync(folder, { recursive: true });
        const file = freeName(folder, fileName(name));
        writeFileSync(file, data);
        try {
            // Electron 45's clipboard is the async W3C-style one (no writeImage).
            await clipboard.write([new ClipboardItem({ "image/png": new Blob([data], { type: "image/png" }) })]);
        } catch (error) {
            console.warn("[screenshot] could not copy to the clipboard:", error);
        }
        return file;
    });
}
