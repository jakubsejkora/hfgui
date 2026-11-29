import { mkdir, mkdtemp, readFile, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DownloadJobSnapshot } from '@shared/types'
import { Persistence, restoreSnapshot } from './persistence'

let dir: string

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'hfgui-persist-'))
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

function snapshot(overrides: Partial<DownloadJobSnapshot> = {}): DownloadJobSnapshot {
  return {
    jobId: 'job_1',
    repoId: 'org/model',
    revision: 'abc',
    displayName: 'model · Q4_K_M',
    format: 'gguf',
    destination: { kind: 'custom', baseDir: '/tmp/models' },
    jobDir: '/tmp/models/org/model',
    files: [{ path: 'm.gguf', size: 10, sha256: null, bytesDone: 4, state: 'pending' }],
    state: 'paused',
    bytesDone: 4,
    totalBytes: 10,
    error: null,
    createdAt: 1,
    completedAt: null,
    exoRegistration: null,
    ...overrides
  }
}

describe('restoreSnapshot', () => {
  it('keeps a well-formed snapshot intact', () => {
    const snap = snapshot()
    // Fields older versions didn't write come back as explicit nulls.
    expect(restoreSnapshot(snap)).toEqual({ ...snap, update: null, supersededBy: null })
  })

  it('keeps the link between a model’s versions', () => {
    const update = { of: 'job_old', fromRevision: 'abc', pendingMove: null, keepOld: true, aside: null, stage: null }
    expect(restoreSnapshot({ ...snapshot(), update, supersededBy: 'job_newer' })).toMatchObject({
      update,
      supersededBy: 'job_newer'
    })
    expect(restoreSnapshot({ ...snapshot(), update: { of: 42 } })?.update).toBeNull()
  })

  it('rejects entries that would crash the manager on launch', () => {
    expect(restoreSnapshot(null)).toBeNull()
    expect(restoreSnapshot({ ...snapshot(), files: null })).toBeNull()
    expect(restoreSnapshot({ ...snapshot(), files: [null] })).toBeNull()
    expect(restoreSnapshot({ ...snapshot(), state: 'exploded' })).toBeNull()
    expect(restoreSnapshot({ ...snapshot(), destination: { kind: 'ftp', baseDir: '/x' } })).toBeNull()
  })

  it('keeps error codes this build does not know, but repairs a malformed error', () => {
    const foreign = restoreSnapshot({ ...snapshot(), state: 'error', error: { code: 'held-paused', message: 'Held' } })
    expect(foreign?.error).toEqual({ code: 'held-paused', message: 'Held' })
    const broken = restoreSnapshot({ ...snapshot(), state: 'error', error: { message: 42 } })
    expect(broken?.error).toEqual({ code: 'unknown', message: '' })
  })

  it('fills optional fields an older version may not have written', () => {
    const { exoRegistration: _e, completedAt: _c, ...old } = snapshot()
    const restored = restoreSnapshot(old)
    expect(restored?.exoRegistration).toBeNull()
    expect(restored?.completedAt).toBeNull()
  })
})

describe('Persistence', () => {
  it('loads only the usable entries of a damaged file', async () => {
    const file = join(dir, 'downloads.json')
    await writeFile(file, JSON.stringify([snapshot(), null, { jobId: 'x' }]))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const loaded = await new Persistence(file).load()
      expect(loaded.map((s) => s.jobId)).toEqual(['job_1'])
      expect(warn).toHaveBeenCalledTimes(2)
      expect(warn).toHaveBeenCalledWith('[hfgui] skipping an unreadable entry in downloads.json')
    } finally {
      warn.mockRestore()
    }
  })

  it('sets an unreadable file aside rather than saving over it', async () => {
    const file = join(dir, 'downloads.json')
    const torn = JSON.stringify([snapshot()]).slice(0, 40)
    await writeFile(file, torn)
    const p = new Persistence(file)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      expect(await p.load()).toEqual([])
      expect(warn).toHaveBeenCalledWith(`[hfgui] could not read ${file}; kept it as ${file}.unreadable`)
    } finally {
      warn.mockRestore()
    }
    // The next save writes the (empty) list; the user's old one must survive it.
    p.bind(() => [])
    await p.flush()
    expect(await readFile(`${file}.unreadable`, 'utf8')).toBe(torn)
  })

  it('starts empty without setting anything aside when there is no file yet', async () => {
    const file = join(dir, 'downloads.json')
    expect(await new Persistence(file).load()).toEqual([])
    await expect(readFile(`${file}.unreadable`, 'utf8')).rejects.toThrow()
  })

  it('keeps saving after a write fails', async () => {
    // A directory where the file should be makes the rename fail.
    const file = join(dir, 'downloads.json')
    await mkdir(file)
    const p = new Persistence(file)
    p.bind(() => [snapshot()])
    await expect(p.flush()).rejects.toThrow()

    // The obstacle goes away (space freed, say): the next save must land.
    await rm(file, { recursive: true })
    await p.flush()
    expect(JSON.parse(await readFile(file, 'utf8'))).toHaveLength(1)
  })
})
