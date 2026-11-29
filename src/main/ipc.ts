import { BrowserWindow, clipboard, dialog, ipcMain, nativeTheme, shell } from 'electron'
import { isAbsolute } from 'path'
import { IPC } from '@shared/ipc'
import { parseModelRef } from '@shared/modelRef'
import type { DownloadRequest, Settings } from '@shared/types'
import type { AppUpdates } from './appUpdater'
import { adapters, getDestinations } from './destinations'
import type { DownloadManager } from './downloads/manager'
import { isSafeRelPath, isValidRepoId } from './pathSafety'
import type { SettingsStore } from './settings'
import { checkDiskSpace, getSystemInfo } from './system'

/** The request crosses the bridge untyped; check its shape before anything trusts it. */
function isWellFormed(req: DownloadRequest): boolean {
  const dest = req?.destination
  return (
    typeof req?.repoId === 'string' &&
    isValidRepoId(req.repoId) &&
    typeof dest?.kind === 'string' &&
    Object.hasOwn(adapters, dest.kind) &&
    // Relative, it would land wherever the app happened to be started from.
    typeof dest.baseDir === 'string' &&
    isAbsolute(dest.baseDir) &&
    Array.isArray(req.files) &&
    req.files.every(
      (f) =>
        typeof f?.path === 'string' &&
        isSafeRelPath(f.path) &&
        // A NaN or negative size would poison every total it is added to.
        Number.isFinite(f.size) &&
        f.size >= 0 &&
        (f.sha256 == null || typeof f.sha256 === 'string')
    )
  )
}

export function registerIpc(manager: DownloadManager, settings: SettingsStore, appUpdates: AppUpdates): void {
  const broadcast = manager.onEvent((ev) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send(IPC.downloadEvent, ev)
    }
  })
  void broadcast // unsubscribed on app quit implicitly

  ipcMain.handle(IPC.startDownload, async (_e, req: DownloadRequest) => {
    if (!isWellFormed(req)) {
      return { ok: false, code: 'invalid', message: 'Invalid download request' }
    }
    const adapter = adapters[req.destination.kind]
    if (req.destination.kind === 'custom') {
      // Remembering the folder is a convenience; failing to save it (a full
      // disk, say) must not turn into a rejected start with no message.
      await settings
        .set({ customDir: req.destination.baseDir })
        .catch((e) => console.error('[hfgui] could not remember the custom folder:', e))
    }
    try {
      const jobDir = adapter.resolveJobDir(req.repoId, req.destination.baseDir)
      return await manager.start(req, jobDir)
    } catch (e) {
      return { ok: false, code: 'invalid', message: (e as Error).message }
    }
  })

  ipcMain.handle(IPC.pauseDownload, (_e, jobId: string) => manager.pause(jobId))
  ipcMain.handle(IPC.resumeDownload, (_e, jobId: string) => manager.resume(jobId))
  ipcMain.handle(IPC.cancelDownload, (_e, jobId: string, opts?: { deletePartial?: boolean }) =>
    manager.cancel(jobId, opts?.deletePartial ?? true)
  )
  ipcMain.handle(IPC.removeDownload, (_e, jobId: string) => manager.remove(jobId))
  ipcMain.handle(IPC.retryExoRegistration, (_e, jobId: string) =>
    manager.retryExoRegistration(jobId)
  )
  ipcMain.handle(IPC.listDownloads, () => manager.list())
  ipcMain.handle(IPC.deleteDownload, (_e, jobId: string) => manager.deleteDownload(jobId))
  ipcMain.handle(IPC.getStorageReport, () => manager.storageReport())
  ipcMain.handle(IPC.cleanLeftovers, () => manager.cleanLeftovers())
  ipcMain.handle(IPC.getUpdates, () => manager.getUpdates())
  ipcMain.handle(IPC.checkForUpdates, () => manager.checkUpdates())
  ipcMain.handle(IPC.updateDownload, (_e, jobId: string, opts?: { keepOld?: unknown }) =>
    typeof jobId === 'string'
      ? manager.update(jobId, { keepOld: opts?.keepOld !== false })
      : { ok: false, message: 'Unknown download' }
  )

  ipcMain.handle(IPC.getSettings, () => settings.get())
  ipcMain.handle(IPC.setSettings, async (_e, patch: Partial<Settings>) => {
    const next = await settings.set(patch)
    if (patch.theme !== undefined) nativeTheme.themeSource = next.theme
    manager.settingsChanged()
    // Switched on: look now rather than at the next scheduled check, hours away.
    if (patch.autoUpdate === true) void appUpdates.check()
    return next
  })
  ipcMain.handle(IPC.setHfToken, (_e, token: string | null) => settings.setToken(token))
  ipcMain.handle(IPC.getHfTokenStatus, () => settings.getTokenStatus())

  ipcMain.handle(IPC.getDestinations, () => getDestinations(settings.get()))

  ipcMain.handle(
    IPC.pickDirectory,
    async (e, opts?: { title?: string; defaultPath?: string }) => {
      const win = BrowserWindow.fromWebContents(e.sender)
      const result = await dialog.showOpenDialog(win!, {
        title: opts?.title ?? 'Choose a folder',
        defaultPath: opts?.defaultPath,
        properties: ['openDirectory', 'createDirectory']
      })
      return result.canceled || !result.filePaths.length ? null : result.filePaths[0]
    }
  )

  ipcMain.handle(IPC.revealPath, (_e, absPath: string) => {
    shell.showItemInFolder(absPath)
  })
  ipcMain.handle(IPC.checkDiskSpace, (_e, dir: string) => checkDiskSpace(dir))
  ipcMain.handle(IPC.getSystemInfo, () => getSystemInfo())
  ipcMain.handle(IPC.openExternal, (_e, url: string) => {
    if (/^https?:\/\//i.test(url)) return shell.openExternal(url)
    return Promise.resolve()
  })
  // Parsed here rather than in the renderer so the clipboard's actual contents
  // — which may be a password or anything else — never cross the bridge.
  ipcMain.handle(IPC.readClipboardModelRef, async () => {
    if (!settings.get().clipboardWatch) return null
    return parseModelRef((await clipboard.readText()).slice(0, 2048))
  })

  ipcMain.handle(IPC.getAppUpdate, () => appUpdates.get())
  ipcMain.handle(IPC.checkAppUpdate, () => appUpdates.check())
  ipcMain.handle(IPC.installAppUpdate, () => appUpdates.install())

  // Same deep link HF's "Use this model" button emits; launches or focuses LM Studio.
  ipcMain.handle(IPC.openInLmStudio, (_e, repoId: string) => {
    if (!isValidRepoId(repoId)) return Promise.resolve()
    return shell.openExternal(`lmstudio://open_from_hf?model=${repoId}`)
  })
}
