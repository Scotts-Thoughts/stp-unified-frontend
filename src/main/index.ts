// Modules to control application life and create native browser window
import { electronApp, optimizer, is } from '@electron-toolkit/utils';
import { app, ipcMain, shell, BrowserWindow, screen, type BrowserWindow as BrowserWindowType } from 'electron'
import path from "path";
import fs from "fs";
import { ControlServer } from "./control-server";
import { TimerFrameServer } from "./timer-frame-server";
import { registerIpc } from "./ipc";
import { registerRouterIpc } from "./routerClient";
import { appRoot } from "./paths";
import { clearHotkeysForReload, startHotkeys, stopHotkeys } from "./hotkeys";
import { ensureImagePool, importLegacyLocalStorage, importLegacyUserData } from "./importLegacy";
import { cutterArgs, runCutter } from "./cutter";
import { registerReportIpc, startReportLog } from "./report";
import { registerScreenshotIpc } from "./screenshot";
import { markQueueActive, registerBoxIpc } from "./box";
import { startUpdater } from "./updater";
import { registerVoiceIpc, stopVoice } from "./voice";

/**
 * Started by the Cutter editor (`--cutter-frame-server` / `--cutter-configure`,
 * src/main/cutter.ts): none of the ordinary app below runs — no control server,
 * no hotkeys, no legacy import, no window of the usual kind.
 */
const cutter = cutterArgs();

// Greyscale text antialiasing everywhere, as composited layers already draw it: with the art flips
// as 2D transforms (SpeciesArt.ts, backgroundTexture.ts) less of the page is composited, and that text
// would otherwise switch to coloured subpixel edges (docs/performance-followups.md, fifth pass).
app.commandLine.appendSwitch('disable-lcd-text');

/**
 * The one overlay window. The control server (port 30159) and the hotkey forwarder
 * both need it, and both outlive a renderer reload, so it is held here rather than
 * passed around.
 */
let mainWindow: BrowserWindowType | null = null;
// Any control-server request means the queuer is driving: a boxed custom starter stands aside (box.ts).
const controlServer = new ControlServer(() => mainWindow, () => markQueueActive());
/** The out-of-process clock page (port 30160); its URL reaches the renderer as `--timer-frame-url=`. */
const timerFrame = new TimerFrameServer();
let timerFrameUrl: string | null = null;

/**
 * `window:shown` (preload's `window_shown`): resolves once the overlay window has been
 * shown, at once if it already has (a reload). The page waits for it before connecting
 * to the memory tool: SignalR's connect `require`s ~37 Node files synchronously
 * (docs/performance-followups.md, "Start-up"), and before the first paint that held
 * `ready-to-show` back by 250-700 ms on a cold launch. Never waits more than 2 s.
 */
let windowShown = false;
let shownWaiters: (() => void)[] = [];
function markWindowShown(): void {
    windowShown = true;
    const waiters = shownWaiters;
    shownWaiters = [];
    for (const resolve of waiters) resolve();
}

const devStateFile = () => path.join(app.getPath('userData'), 'dev-window-state.json')

function loadDevWindowState() {
    try {
        return JSON.parse(fs.readFileSync(devStateFile(), 'utf-8'))
    } catch {
        return null
    }
}

function saveDevWindowState(state) {
    try {
        fs.writeFileSync(devStateFile(), JSON.stringify(state))
    } catch (e) {
        console.error('Failed to save dev window state', e)
    }
}

function boundsOnScreen(bounds) {
    if (!bounds) return false
    return screen.getAllDisplays().some((d) => {
        const b = d.bounds
        return (
            bounds.x < b.x + b.width &&
            bounds.x + bounds.width > b.x &&
            bounds.y < b.y + b.height &&
            bounds.y + bounds.height > b.y
        )
    })
}

/**
 * Zooms the overlay page so its 1920x1080 design fits the window's content area: the
 * smaller of the two ratios, so a window that is not 16:9 (maximised, full screen on
 * another shape of display) shows all of it. The page's CSS viewport stays 1920x1080
 * whatever the window's size. A minimised window is left alone: Windows reports a tiny
 * size for it, and OBS keeps capturing it.
 */
function fitZoom() {
    if (!mainWindow || mainWindow.isDestroyed() || mainWindow.isMinimized()) return;
    const [width, height] = mainWindow.getContentSize();
    const zoomFactor = Math.min(width / 1920, height / 1080);
    if (zoomFactor > 0 && zoomFactor !== mainWindow.webContents.getZoomFactor()) {
        mainWindow.webContents.setZoomFactor(zoomFactor);
    }
}

function createWindow() {
    // The queuer pre-writes this file with the display it wants the overlay on (plan
    // 3.5: honoured in dev as today and, additively, in a packaged build).
    const savedState = loadDevWindowState()
    const useSaved = !!(savedState && boundsOnScreen(savedState.bounds))

    const windowOptions = {
        width: 1920,
        height: 1080,
        show: false,
        autoHideMenuBar: true,
        // The portrait, until a mapper loads and the shell swaps in that game's cartridge.
        // Set here so Windows has a window icon to replace; a window created without one
        // keeps the Electron icon in the taskbar. This file ships in resources/ (extraFiles);
        // the repo-root icon.png is only what electron-builder stamps on the exe.
        icon: path.join(appRoot(), "resources", "icons", "default.png"),
        webPreferences: {
            preload: path.join(__dirname, '../preload/index.js'),
            sandbox: false,
            contextIsolation: false,
            nodeIntegration: true,
            // OBS captures this window, and it may sit behind others or minimised. With
            // throttling on, Chromium treats a covered window as hidden: requestAnimationFrame
            // stops (the clocks and the mapper client's debounce loop with it) and timers
            // slow to once a second, so the capture freezes.
            backgroundThrottling: false,
            // The renderer sees none of the app's command line unless it is passed on:
            // `--tool-url=` is the one switch the preload reads in the ordinary app, and
            // `--timer-frame-url=` is how it learns where the clock page is served.
            additionalArguments: [
                ...process.argv.filter((a) => a.startsWith('--tool-url=')),
                ...(timerFrameUrl ? [`--timer-frame-url=${timerFrameUrl}`] : []),
            ],
        },
    };
    if (useSaved) {
        Object.assign(windowOptions, savedState.bounds)
    }

    // Create the browser window.
    mainWindow = new BrowserWindow(windowOptions);
    // The Report button's log (src/main/report.ts), from before the page's first line runs.
    startReportLog(mainWindow);

    if (useSaved && savedState.isFullScreen) {
        mainWindow.setFullScreen(true)
    }

    if (!useSaved) {
        const contentBounds = mainWindow.getContentBounds();
        const titleBarHeight = 1080 - contentBounds.height;
        const borderWidth = (1920 - contentBounds.width) / 2;
        if (titleBarHeight > 0 && borderWidth > 0)
            mainWindow.setSize(1920 + borderWidth * 2, 1080 + titleBarHeight);
    }

    // The page is laid out at 1920x1080 and zoomed to fit the window (fitZoom), so the
    // user can resize it freely: a drag keeps the content area 16:9 and the zoom follows.
    // macOS holds the content area to the ratio. Windows holds the whole window, title
    // bar and borders included, ignores setAspectRatio's `extraSize`, and resizes the
    // window as soon as a ratio is set. So there the ratio given is the window's own at
    // its current, 16:9-content size: a no-op when set, and a drag drifts a few pixels
    // from 16:9 (the frame does not scale), which `resized` -- the end of a user resize,
    // never a programmatic one -- takes back before setting the ratio again.
    // Only a normal window is measured: a full-screen one (the queuer starts it so) has
    // no frame, and a maximised one hides part of it.
    const isNormal = () => !mainWindow.isFullScreen() && !mainWindow.isMaximized() && !mainWindow.isMinimized();
    const snapTo16x9 = () => {
        if (!isNormal()) return;
        const [width, height] = mainWindow.getContentSize();
        const wanted = Math.round(width * 9 / 16);
        if (Math.abs(height - wanted) > 1) mainWindow.setContentSize(width, wanted);
    };
    const lockAspect = () => {
        if (!isNormal()) return;
        snapTo16x9();
        const [outerWidth, outerHeight] = mainWindow.getSize();
        const [contentWidth, contentHeight] = mainWindow.getContentSize();
        mainWindow.setAspectRatio(process.platform === 'darwin' ? 16 / 9 : outerWidth / outerHeight);
        // Chromium will not zoom below 0.25, so a smaller window would crop the overlay.
        mainWindow.setMinimumSize(480 + outerWidth - contentWidth, 270 + outerHeight - contentHeight);
    };
    lockAspect();

    mainWindow.on('resized', lockAspect);
    // Back from full screen the window has its old bounds again (the legacy code here
    // assumed they were 1920x1080, and made any other size enormous).
    mainWindow.on('leave-full-screen', lockAspect);
    mainWindow.on('unmaximize', lockAspect);
    mainWindow.on('resize', fitZoom);
    mainWindow.on('restore', fitZoom);

    mainWindow.on('close', () => {
        saveDevWindowState({
            bounds: mainWindow.getNormalBounds(),
            isFullScreen: mainWindow.isFullScreen(),
        })
    })

    // A reload replaces the page that owns the shortcut bindings; the new page sends its
    // own once a generation mounts (src/main/hotkeys.ts).
    // Voice control's thread stops with the page that owned the microphone (src/main/voice/).
    mainWindow.webContents.on('did-navigate', () => { clearHotkeysForReload(); stopVoice(); });

    mainWindow.on('closed', () => {
        // The Keyboard Shortcuts window must not keep the app alive without its overlay.
        stopHotkeys();
        stopVoice();
        mainWindow = null;
        markWindowShown();
    })

    mainWindow.on('ready-to-show', () => {
        //zoom the window appropriately before showing
        fitZoom();
        mainWindow.show();
        markWindowShown();
        // mainWindow.webContents.openDevTools()
    })

    mainWindow.webContents.setWindowOpenHandler((details) => {
        // Only web links leave the app. `openExternal` on a file: or custom-scheme URL
        // would start whatever program owns it.
        if (/^https?:\/\//i.test(details.url)) shell.openExternal(details.url);
        return { action: 'deny' };
    });

    // HMR for renderer base on electron-vite cli.
    // Load the remote URL for development or the local html file for production.
    if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
        mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL']);
    } else {
        mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
    }
}

if (cutter) runCutter(cutter);

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
if (!cutter) app.whenReady().then(() => {
    if (is.dev) {
        const { default: installExtension, VUEJS_DEVTOOLS } = require('electron-devtools-installer');
        installExtension(VUEJS_DEVTOOLS)
            .then((ext) => console.log(`Added Extension:    ${JSON.stringify(ext.name)}`))
            .catch((err) => console.log('An error occurred: ', err));
    }
        // Set app user model id for windows
    electronApp.setAppUserModelId('com.electron');

    importLegacyUserData();
    importLegacyLocalStorage();
    ensureImagePool();
    registerIpc(() => mainWindow);
    registerRouterIpc();
    registerReportIpc(() => mainWindow);
    registerScreenshotIpc(() => mainWindow);
    // The Pokémon box (src/main/box.ts): its files, its window, and the party read through the overlay.
    registerBoxIpc(() => mainWindow);
    // Voice control (src/main/voice/): nothing loads until the overlay switches it on.
    registerVoiceIpc(() => mainWindow);
    ipcMain.handle('window:shown', () => windowShown ? undefined : new Promise<void>((resolve) => {
        shownWaiters.push(resolve);
        setTimeout(resolve, 2000);
    }));
    controlServer.start();

    // Default open or close DevTools by F12 in development
    // and ignore CommandOrControl + R in production.
    // see https://github.com/alex8088/electron-toolkit/tree/master/packages/utils
    app.on('browser-window-created', (_, window) => {
        optimizer.watchWindowShortcuts(window);
        window._userData = app.getPath('userData');
    });
    timerFrameUrl = timerFrame.start();
    createWindow();
    // Shortcut IPC (src/main/hotkeys.ts); it looks the window up per message, and the page
    // cannot send anything before this line has run.
    startHotkeys(() => mainWindow);
    // The updater (src/main/updater/, docs/updates.md): IPC for the Updates window, and in a
    // packaged Windows build a check for a newer release a few seconds after start-up.
    startUpdater(() => mainWindow);
})

if (!cutter) app.on('will-quit', () => {
    controlServer.stop();
    timerFrame.stop();
    stopHotkeys();
    stopVoice();
})

// In this file you can include the rest of your app's specific main process
// code. You can also put them in separate files and require them here.
