import { beforeEach, describe, expect, it, vi } from 'vitest'
import { IPC } from '@shared/ipc'
import { registerIpc } from './ipc'

const handlers = new Map<string, (...args: unknown[]) => unknown>()

vi.mock('electron', () => ({
  BrowserWindow: { getAllWindows: () => [] },
  clipboard: {},
  dialog: {},
  nativeTheme: {},
  shell: {},
  ipcMain: { handle: (channel: string, fn: (...args: unknown[]) => unknown) => handlers.set(channel, fn) }
}))

const manager = { onEvent: () => () => {}, start: vi.fn(async () => ({ ok: true, jobId: 'j1' })) }
const settings = { set: vi.fn(async () => ({})), get: () => ({}) }

function start(req: unknown): unknown {
  return handlers.get(IPC.startDownload)!({}, req)
}

const valid = {
  repoId: 'org/repo',
  revision: 'main',
  displayName: 'repo',
  format: 'gguf',
  files: [{ path: 'model.gguf', size: 1 }],
  destination: { kind: 'custom', baseDir: '/Volumes/AI' }
}

beforeEach(() => {
  handlers.clear()
  manager.start.mockClear()
  settings.set.mockClear()
  registerIpc(manager as never, settings as never, {} as never)
})

describe('startDownload', () => {
  it('starts a well-formed request', async () => {
    expect(await start(valid)).toEqual({ ok: true, jobId: 'j1' })
    expect(manager.start).toHaveBeenCalledWith(valid, '/Volumes/AI/org/repo')
    const hashed = {
      ...valid,
      files: [
        { path: 'model.gguf', size: 0, sha256: 'ab'.repeat(32) },
        { path: 'README.md', size: 10, sha256: null }
      ]
    }
    expect(await start(hashed)).toEqual({ ok: true, jobId: 'j1' })
  })

  it.each([
    ['files that are not a list', { ...valid, files: { path: 'model.gguf' } }],
    ['a file without a path', { ...valid, files: [{ size: 1 }] }],
    ['a size that is not a number', { ...valid, files: [{ path: 'model.gguf', size: NaN }] }],
    ['a negative size', { ...valid, files: [{ path: 'model.gguf', size: -1 }] }],
    ['a size given as text', { ...valid, files: [{ path: 'model.gguf', size: '1' }] }],
    ['a file without a size', { ...valid, files: [{ path: 'model.gguf' }] }],
    ['a sha256 that is not text', { ...valid, files: [{ path: 'model.gguf', size: 1, sha256: 42 }] }],
    ['a repo id that is not a string', { ...valid, repoId: 42 }],
    ['a relative folder', { ...valid, destination: { kind: 'custom', baseDir: 'models' } }],
    ['a folder that is not a string', { ...valid, destination: { kind: 'custom', baseDir: ['/tmp'] } }],
    ['an unknown destination', { ...valid, destination: { kind: 'constructor', baseDir: '/tmp' } }],
    ['no destination', { ...valid, destination: undefined }]
  ])('refuses %s, and saves nothing', async (_name, req) => {
    expect(await start(req)).toMatchObject({ ok: false, code: 'invalid' })
    expect(manager.start).not.toHaveBeenCalled()
    expect(settings.set).not.toHaveBeenCalled()
  })
})
