import { ElectronAPI } from '@electron-toolkit/preload'
import type { SplitComparison } from '../main/splitComparison'
import type { ShortcutCatalog, ShortcutEdit } from '../shared/shortcuts'
import type { ReportPayload } from '../shared/report'
import type { UpdatePrefsChange, UpdateState } from '../shared/updates'
import type { BoxImportResult, BoxPartyReply, BoxPokemon, BoxSettings, BoxState } from '../shared/box'
import type { VoiceEvent } from '../shared/voiceCommands'

/** One entry of a directory listing returned by the splits/data IPC helpers. */
export interface DirectoryEntry {
  name: string
  directory: boolean
}

/** What the control server sends the renderer for one queuer call. */
export type ControlHandler = (
  route: string,
  query: Record<string, string>,
) => Promise<Record<string, unknown>> | Record<string, unknown>


declare global {
  interface Window {
    electron: ElectronAPI
    api: {
      /** Outstanding main-process calls; used by the parity harness, not by the app. */
      __pendingIpc: () => number,
      /** The clock page's URL (src/main/timer-frame-server.ts), or null when the frame is off. */
      timerFrameUrl: string | null,
      settings_dir: () => Promise<string>,
      app_root: () => Promise<string>,
      is_packaged: () => Promise<boolean>,
      /** Resolves once the overlay window is on screen; rejects in Cutter mode. */
      window_shown: () => Promise<void>,
      /** A file under resources/icons/, or "" to put the portrait back. */
      set_game_icon: (relative: string) => void,
      send_virtual_key: (keyName: string | number) => void,
      splits: {
        write: (relative: string, contents: string, append?: boolean) => Promise<string>,
        read: (relative: string) => Promise<string | null>,
        exists: (relative: string) => Promise<boolean>,
        list: (relative: string) => Promise<DirectoryEntry[]>,
        copy: (from: string, to: string) => Promise<string>,
        mkdir: (relative: string) => Promise<string>,
        reveal: (relative: string) => Promise<string>,
        pickComparison: () => Promise<SplitComparison | null>,
        loadComparison: (file: string) => Promise<SplitComparison>,
      },
      data: {
        read: (relative: string) => Promise<string | null>,
        write: (relative: string, contents: string) => Promise<string>,
        list: (relative: string) => Promise<DirectoryEntry[]>,
      },
      router: {
        /** `GET <path>` on the router's move-stats server (127.0.0.1:30161 unless `port`). */
        get: (path: "/status" | "/move-stats", port?: number) => Promise<{ ok: boolean, status: number, body: unknown, error?: string }>,
      },
      profiles: {
        remove: (id: string) => Promise<void>,
      },
      presets: {
        pick: (relative: string) => Promise<{ name: string, contents: string } | null>,
        remove: (relative: string) => Promise<void>,
      },
      storage: {
        read: (relative: string) => Promise<string | null>,
        write: (relative: string, contents: string) => Promise<string>,
      },
      source: {
        write: (relative: string, contents: string) => Promise<string>,
      },
      report: {
        capture: () => Promise<string>,
        save: (payload: ReportPayload) => Promise<string>,
        cancel: () => Promise<void>,
      },
      screenshot: {
        capture: () => Promise<string>,
        save: (png: Uint8Array, name: string) => Promise<string>,
        reveal: () => Promise<string>,
      },
      voice: {
        start: () => Promise<void>,
        stop: () => Promise<void>,
        audio: (samples: Float32Array, sampleRate: number) => void,
        onEvent: (handler: (event: VoiceEvent) => void) => () => void,
      },
      updates: {
        getState: () => Promise<UpdateState>,
        check: () => Promise<UpdateState>,
        install: (version: string) => Promise<UpdateState>,
        rollback: () => Promise<UpdateState>,
        restart: () => Promise<UpdateState>,
        setPrefs: (change: UpdatePrefsChange) => Promise<UpdateState>,
        cancel: () => void,
        openWindow: () => void,
        openPage: (url: string) => void,
        onState: (handler: (state: UpdateState) => void) => () => void,
      },
      box: {
        openWindow: () => void,
        get: () => Promise<BoxState>,
        party: () => Promise<BoxPartyReply>,
        add: (pokemon: BoxPokemon, fromBox?: number) => Promise<BoxImportResult>,
        move: (from: { box: number, slot: number }, to: { box: number, slot: number }) => Promise<boolean>,
        release: (id: string) => Promise<boolean>,
        renameBox: (index: number, name: string) => Promise<boolean>,
        setWallpaper: (index: number, wallpaper: number) => Promise<boolean>,
        addBox: () => Promise<number>,
        setSettings: (change: Partial<BoxSettings>) => Promise<BoxSettings>,
        exportOne: (id: string) => Promise<string | null>,
        exportAll: () => Promise<string | null>,
        importFiles: (fromBox?: number) => Promise<BoxImportResult>,
        reveal: () => Promise<string>,
        finishedRun: (pokemon: BoxPokemon) => Promise<BoxImportResult & { skipped?: boolean }>,
        setStyle: (id: string, style: Record<string, Record<string, unknown>>) => Promise<boolean>,
        onPartyRequest: (handler: () => Promise<BoxPartyReply> | BoxPartyReply) => () => void,
        onChanged: (handler: () => void) => () => void,
      },
      obsAuth: (password: string, salt: string, challenge: string) => Promise<string>,
      onControlRequest: (handler: ControlHandler) => () => void,
      shortcuts: {
        register: (accelerators: string[]) => void,
        onPressed: (handler: (accelerator: string) => void) => () => void,
        publishCatalog: (catalog: ShortcutCatalog) => void,
        onEdit: (handler: (edit: ShortcutEdit) => void) => () => void,
        onRefresh: (handler: () => void) => () => void,
        openMenu: () => void,
        getCatalog: () => Promise<ShortcutCatalog | null>,
        onCatalog: (handler: (catalog: ShortcutCatalog) => void) => () => void,
        edit: (edit: ShortcutEdit) => void,
        refresh: () => void,
        suspend: () => void,
        resume: () => void,
      },
    }
  }
}
