export type ModelFormat = 'gguf' | 'mlx' | 'other'
export type DestinationKind = 'lmstudio' | 'exo' | 'custom'
export type Theme = 'system' | 'light' | 'dark'

export interface TreeFile {
  path: string
  size: number
  /** sha256 from HF LFS metadata; null for small non-LFS files (git sha1 only). */
  sha256?: string | null
}

export interface DownloadDestination {
  kind: DestinationKind
  baseDir: string
}

export interface DownloadRequest {
  repoId: string
  /** Commit sha pinned at job creation (falls back to 'main' if unknown). */
  revision: string
  displayName: string
  format: ModelFormat
  files: TreeFile[]
  destination: DownloadDestination
}

export type JobState =
  | 'queued'
  | 'downloading'
  | 'verifying'
  | 'completed'
  | 'paused'
  | 'cancelled'
  | 'error'

export type ExoRegistrationStatus = 'registered' | 'already-listed' | 'exo-offline' | 'failed'

/**
 * Outcome of registering a completed download in exo's model list. exo only
 * shows models that have a model card, so arbitrary HF repos placed in its
 * models dir stay invisible until added via its API.
 */
export interface ExoRegistration {
  status: ExoRegistrationStatus
  message: string | null
}

export type DownloadErrorCode =
  | 'auth-required'
  | 'not-found'
  | 'disk-full'
  | 'network'
  | 'size-mismatch'
  | 'checksum-mismatch'
  | 'http'
  /** The folder can't be written to (EACCES / EPERM / EROFS). */
  | 'permission'
  /** The folder vanished mid-download — deleted, or its drive disconnected. */
  | 'folder-unavailable'
  | 'unknown'

export interface FileProgress {
  path: string
  size: number
  /** sha256 from HF LFS metadata; null/absent = size-only verification. */
  sha256?: string | null
  bytesDone: number
  state: 'pending' | 'active' | 'done'
}

export interface DownloadJobSnapshot {
  jobId: string
  repoId: string
  revision: string
  displayName: string
  format: ModelFormat
  destination: DownloadDestination
  /** Resolved absolute directory the files land in. */
  jobDir: string
  files: FileProgress[]
  state: JobState
  bytesDone: number
  totalBytes: number
  error: { code: DownloadErrorCode; message: string } | null
  createdAt: number
  completedAt: number | null
  /** Set after a completed exo download is (auto-)registered with exo. */
  exoRegistration: ExoRegistration | null
  /**
   * Paused by the user, as opposed to by quitting mid-download. "Resume on
   * launch" only picks up the latter. Absent in snapshots from older versions.
   */
  pausedByUser?: boolean
  /** Set on a download that updates an older one (see UpdateLink). */
  update?: UpdateLink | null
  /** A newer version of this model was downloaded; this one is kept alongside it. */
  supersededBy?: string | null
}

/**
 * A download that is a newer version of another. It is built in its own
 * folder, sharing unchanged files with the old one (copy-on-write clones), and
 * moves into the model's folder once complete — file by file, so other
 * downloads sharing that folder (other GGUF sizes) are left alone. The old
 * version's files move aside to `<folder>@<its short revision>`, or are
 * replaced.
 */
export interface UpdateLink {
  /** The older download. */
  of: string
  /** Its revision — names the folder it moves to when kept. */
  fromRevision: string
  /** The folder this version moves into once complete; null once it has. */
  pendingMove: string | null
  /** Keep the old version beside this one, or let this one replace it. Absent (older updates): kept. */
  keepOld?: boolean
  /** Where the old version's files go when kept; fixed once chosen, so a stop can't pick another. */
  aside?: string | null
  /** How far moving into place got, so a stop part-way resumes where it was. */
  stage?: 'aside' | 'place' | 'drop' | null
}

/** What hfgui knows about a newer version of a finished download. */
export type UpdateStatus =
  | { status: 'current'; checkedAt: number }
  | {
      status: 'available'
      checkedAt: number
      revision: string
      /** When the newer version was published (the repo's last change). */
      lastModified: string | null
      /** Files that differ or are new, by path. */
      changed: string[]
      /** What has to be downloaded; unchanged files are shared, not copied. */
      fetchBytes: number
    }
  /** The files this download has are gone from the latest version (renamed or removed). */
  | { status: 'gone'; checkedAt: number }
  | { status: 'failed'; checkedAt: number; message: string }

export type DownloadEvent =
  | { type: 'state'; jobId: string; snapshot: DownloadJobSnapshot }
  | { type: 'removed'; jobId: string }
  /** Update checks have new results: ask for them again. */
  | { type: 'updates' }
  | {
      type: 'progress'
      jobId: string
      bytesDone: number
      totalBytes: number
      bytesPerSec: number
      etaSec: number | null
      currentFile: string | null
      /** While a resumed file is checked against its checksum: bytes checked so far, of total. */
      verifying?: { done: number; total: number }
    }

export interface Settings {
  /** null = auto-detect */
  lmstudioDir: string | null
  exoDir: string | null
  /** The models folder: hfgui's own destination, for any app that reads plain files. */
  customDir: string | null
  /** Where new downloads go unless one picks another place; null = hfgui's own order. */
  preferredDestination: DestinationKind | null
  /** The first-run welcome is done. Installs from before it existed count as done. */
  onboarded: boolean
  maxConcurrentJobs: number
  autoResume: boolean
  theme: Theme
  /** Offer to open a Hugging Face link when one is on the clipboard. */
  clipboardWatch: boolean
  /** Cap the combined speed of all downloads at speedLimitBytesPerSec. */
  speedLimitEnabled: boolean
  /** Remembered separately from the switch, so turning the cap off and on keeps it. */
  speedLimitBytesPerSec: number
  /** Native notification when a download finishes or fails while hfgui is in the background. */
  notifications: boolean
  /** Look for new versions of hfgui on GitHub and download them in the background. */
  autoUpdate: boolean
}

/**
 * hfgui's own updates — new releases on GitHub, not a model's newer revision
 * (that's UpdateStatus). Found and downloaded in the background; installed on
 * quit, or straight away with a restart.
 */
export type AppUpdateStatus =
  /** This copy can't update itself; `reason` says why, in plain words. */
  | { status: 'unavailable'; reason: string }
  /** Up to date as of checkedAt; null = not checked yet this session. */
  | { status: 'idle'; checkedAt: number | null }
  | { status: 'checking'; checkedAt: number | null }
  | { status: 'downloading'; version: string; percent: number; checkedAt: number }
  /** Downloaded and verified; installs when hfgui quits. */
  | { status: 'ready'; version: string; checkedAt: number }
  | { status: 'error'; message: string; checkedAt: number | null }

export interface DestinationInfo {
  kind: DestinationKind
  label: string
  /** Resolved models base dir (override or detected), null if unavailable. */
  path: string | null
  /** True when the target app looks installed on this machine. */
  detected: boolean
  source: 'override' | 'detected' | 'none'
}

export interface SystemInfo {
  totalMemoryBytes: number
  platform: string
  arch: string
  /** macOS version, e.g. "15.6.1" — for bug reports. */
  osVersion: string
  /** e.g. "Apple M3 Pro" — for bug reports. */
  cpuModel: string
  /** Suggested models folder for people who haven't chosen one (~/Models). */
  defaultModelsDir: string
}

export interface DiskSpace {
  freeBytes: number
  totalBytes: number
}

export interface TokenStatus {
  isSet: boolean
  masked: string | null
  source: 'app' | 'huggingface-cli' | null
}

export type StartDownloadResult =
  | { ok: true; jobId: string }
  | { ok: false; code: 'duplicate' | 'disk-full' | 'invalid'; message: string }

/** Outcome of a job action that can be refused (e.g. resume). */
export type ActionResult = { ok: true } | { ok: false; message: string }

/** Outcome of resuming or retrying a download. */
export type ResumeResult =
  | {
      ok: true
      /**
       * Set when the version it started from had gone from Hugging Face, so it
       * goes on with the latest version: what it had of files that changed
       * since was deleted, to download again.
       */
      latest?: { revision: string; discardedBytes: number }
    }
  | { ok: false; message: string }

/** Outcome of deleting a download's data from disk. */
export type DeleteResult =
  | {
      ok: true
      freedBytes: number
      /** Files left in place because another download in the list uses them too. */
      keptShared: number
    }
  | { ok: false; message: string }

/** Where hfgui's downloads are using disk space, for the cleanup UI. */
export interface StorageReport {
  /** Bytes on disk per unfinished download: partial files plus files it already finished. */
  held: Record<string, number>
  /**
   * Data from downloads that never finished and are no longer in the list —
   * dead space hfgui wrote and can safely delete. Never other apps' files.
   */
  leftovers: { files: number; bytes: number }
  /** Finished downloads whose files were moved, deleted or truncated outside hfgui. */
  missing: string[]
}
