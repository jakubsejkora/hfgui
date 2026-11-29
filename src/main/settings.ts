import { safeStorage } from 'electron'
import { chmodSync, existsSync, readFileSync, renameSync } from 'fs'
import { mkdir, rename, unlink, writeFile } from 'fs/promises'
import { homedir } from 'os'
import { dirname, isAbsolute, join } from 'path'
import { DEFAULT_SPEED_LIMIT, clampSpeedLimit } from '@shared/speedLimit'
import type { DestinationKind, Settings, TokenStatus } from '@shared/types'

const DEFAULTS: Settings = {
  lmstudioDir: null,
  exoDir: null,
  customDir: null,
  preferredDestination: null,
  onboarded: false,
  maxConcurrentJobs: 2,
  autoResume: false,
  theme: 'system',
  clipboardWatch: true,
  speedLimitEnabled: false,
  speedLimitBytesPerSec: DEFAULT_SPEED_LIMIT,
  notifications: true,
  autoUpdate: true
}

/**
 * The one validation pass, applied both to what's read from disk and to every
 * patch from the renderer — a hand-edited settings.json gets the same checks.
 */
function normalize(s: Settings): Settings {
  // Only known keys survive: anything else in a patch or a hand edit would be
  // saved and handed back to the renderer for good.
  const known = Object.fromEntries(
    Object.keys(DEFAULTS).map((k) => [k, s[k as keyof Settings]])
  ) as unknown as Settings
  return {
    ...known,
    lmstudioDir: folderOrNull(s.lmstudioDir),
    exoDir: folderOrNull(s.exoDir),
    customDir: folderOrNull(s.customDir),
    autoResume: s.autoResume === true,
    maxConcurrentJobs: Math.min(5, Math.max(1, s.maxConcurrentJobs | 0)),
    theme: ['system', 'light', 'dark'].includes(s.theme) ? s.theme : 'system',
    clipboardWatch: s.clipboardWatch !== false,
    speedLimitEnabled: s.speedLimitEnabled === true,
    speedLimitBytesPerSec: clampSpeedLimit(s.speedLimitBytesPerSec),
    notifications: s.notifications !== false,
    autoUpdate: s.autoUpdate !== false,
    preferredDestination: (['lmstudio', 'exo', 'custom'] as const).includes(
      s.preferredDestination as DestinationKind
    )
      ? s.preferredDestination
      : null,
    onboarded: s.onboarded === true
  }
}

/** A folder is an absolute path; a relative one would resolve against wherever the app was started. */
function folderOrNull(p: unknown): string | null {
  return typeof p === 'string' && isAbsolute(p) ? p : null
}

async function writeAtomic(file: string, data: string, mode?: number): Promise<void> {
  await mkdir(dirname(file), { recursive: true })
  const tmp = `${file}.tmp`
  await writeFile(tmp, data, { encoding: 'utf8', mode })
  await rename(tmp, file)
}

export class SettingsStore {
  private file: string
  private tokenFile: string
  private cache: Settings
  /**
   * Every write goes through this chain. Writes share one `.tmp` path per file,
   * so two overlapping set() calls (a slider dragged across steps) used to race
   * on the rename and reject.
   */
  private writing: Promise<void> = Promise.resolve()
  private tokenFileTightened = false

  constructor(userDataDir: string) {
    this.file = join(userDataDir, 'settings.json')
    this.tokenFile = join(userDataDir, 'hf-token.json')
    this.cache = this.loadSync()
  }

  private loadSync(): Settings {
    let text: string
    try {
      text = readFileSync(this.file, 'utf8')
    } catch {
      return { ...DEFAULTS }
    }
    try {
      const raw: unknown = JSON.parse(text)
      if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
        // A settings file without the flag predates the welcome screen: that
        // install is already set up, so don't greet it as new.
        return normalize({ ...DEFAULTS, onboarded: true, ...raw })
      }
    } catch {
      /* set aside below */
    }
    // The first save would replace the user's settings with defaults for good.
    // Keep the file beside; best-effort.
    console.warn(`[hfgui] could not read ${this.file}; kept it as ${this.file}.unreadable`)
    try {
      renameSync(this.file, `${this.file}.unreadable`)
    } catch {
      /* defaults take over regardless */
    }
    return { ...DEFAULTS }
  }

  get(): Settings {
    return { ...this.cache }
  }

  private enqueue(write: () => Promise<void>): Promise<void> {
    const next = this.writing.catch(() => {}).then(write)
    this.writing = next
    return next
  }

  async set(patch: Partial<Settings>): Promise<Settings> {
    this.cache = normalize({ ...this.cache, ...patch })
    const data = JSON.stringify(this.cache, null, 2)
    await this.enqueue(() => writeAtomic(this.file, data))
    return this.get()
  }

  async setToken(token: string | null): Promise<void> {
    if (!token) {
      await this.enqueue(() => unlink(this.tokenFile).catch(() => {}))
      return
    }
    let payload: { enc: boolean; data: string }
    if (safeStorage.isEncryptionAvailable()) {
      payload = { enc: true, data: safeStorage.encryptString(token).toString('base64') }
    } else {
      payload = { enc: false, data: Buffer.from(token, 'utf8').toString('base64') }
    }
    await this.enqueue(() => writeAtomic(this.tokenFile, JSON.stringify(payload), 0o600))
  }

  private readAppToken(): string | null {
    try {
      const payload = JSON.parse(readFileSync(this.tokenFile, 'utf8'))
      if (!this.tokenFileTightened) {
        this.tokenFileTightened = true
        // Earlier versions saved it readable by everyone. Best-effort: the read goes on regardless.
        try {
          chmodSync(this.tokenFile, 0o600)
        } catch {
          /* not ours to change */
        }
      }
      const buf = Buffer.from(payload.data, 'base64')
      return payload.enc ? safeStorage.decryptString(buf) : buf.toString('utf8')
    } catch {
      return null
    }
  }

  /** Token from ~/.cache/huggingface/token (shared with huggingface-cli and exo). */
  private readHfCliToken(): string | null {
    try {
      const hfHome = process.env.HF_HOME ?? join(homedir(), '.cache', 'huggingface')
      const token = readFileSync(join(hfHome, 'token'), 'utf8').trim()
      return token || null
    } catch {
      return null
    }
  }

  getToken(): string | null {
    return this.readAppToken() ?? this.readHfCliToken()
  }

  async getTokenStatus(): Promise<TokenStatus> {
    const app = this.readAppToken()
    if (app) {
      return { isSet: true, masked: `hf_…${app.slice(-4)}`, source: 'app' }
    }
    const cli = this.readHfCliToken()
    if (cli) {
      return { isSet: true, masked: `hf_…${cli.slice(-4)}`, source: 'huggingface-cli' }
    }
    return { isSet: false, masked: null, source: null }
  }

  hasAppToken(): boolean {
    return existsSync(this.tokenFile)
  }
}
