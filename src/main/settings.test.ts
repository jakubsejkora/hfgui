import { access, chmod, mkdtemp, readFile, rm, stat, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SettingsStore } from './settings'

vi.mock('electron', () => ({
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (s: string) => Buffer.from(`enc:${s}`),
    decryptString: (b: Buffer) => b.toString().slice(4)
  }
}))

let dir: string

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'hfgui-settings-'))
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('SettingsStore', () => {
  it('survives overlapping writes and keeps the last one', async () => {
    const store = new SettingsStore(dir)
    // A slider dragged across steps fires these back to back.
    await Promise.all([1, 2, 3, 4, 5].map((n) => store.set({ maxConcurrentJobs: n })))
    const saved = JSON.parse(await readFile(join(dir, 'settings.json'), 'utf8'))
    expect(saved.maxConcurrentJobs).toBe(5)
    expect(store.get().maxConcurrentJobs).toBe(5)
  })

  it('defaults notifications on and keeps an explicit off', async () => {
    const store = new SettingsStore(dir)
    expect(store.get().notifications).toBe(true)
    await store.set({ notifications: false })
    expect(new SettingsStore(dir).get().notifications).toBe(false)
  })

  it('checks for app updates by default — also for settings saved before the switch existed', async () => {
    await writeFile(join(dir, 'settings.json'), JSON.stringify({ theme: 'dark' }))
    const store = new SettingsStore(dir)
    expect(store.get().autoUpdate).toBe(true)
    await store.set({ autoUpdate: false })
    expect(new SettingsStore(dir).get().autoUpdate).toBe(false)
  })

  it('greets a fresh install, but not one set up before the welcome screen existed', async () => {
    const fresh = new SettingsStore(dir)
    expect(fresh.get().onboarded).toBe(false)
    // Changing a setting midway through the welcome doesn't finish it.
    await fresh.set({ theme: 'dark' })
    expect(new SettingsStore(dir).get().onboarded).toBe(false)

    await writeFile(join(dir, 'settings.json'), JSON.stringify({ customDir: '/Volumes/AI' }))
    expect(new SettingsStore(dir).get().onboarded).toBe(true)
  })

  it('remembers the default destination, and only a real one', async () => {
    const store = new SettingsStore(dir)
    expect(store.get().preferredDestination).toBeNull()
    await store.set({ onboarded: true, preferredDestination: 'custom' })
    expect(new SettingsStore(dir).get().preferredDestination).toBe('custom')
    await store.set({ preferredDestination: 'ftp' as never })
    expect(store.get().preferredDestination).toBeNull()
  })

  it('keeps only known settings, each of the right type', async () => {
    await writeFile(
      join(dir, 'settings.json'),
      JSON.stringify({ lmstudioDir: { a: 1 }, exoDir: 42, customDir: 'models', autoResume: 'yes', junk: 'x' })
    )
    const store = new SettingsStore(dir)
    expect(store.get()).toMatchObject({ lmstudioDir: null, exoDir: null, customDir: null, autoResume: false })
    expect(store.get()).not.toHaveProperty('junk')

    const next = await store.set({ customDir: '/Volumes/AI', exoDir: '' as never, junk: 1 } as never)
    expect(next).toMatchObject({ customDir: '/Volumes/AI', exoDir: null })
    expect(JSON.parse(await readFile(join(dir, 'settings.json'), 'utf8'))).not.toHaveProperty('junk')
  })

  it('saves the token readable by this account only', async () => {
    const store = new SettingsStore(dir)
    await store.setToken('hf_secret1234')
    expect((await stat(join(dir, 'hf-token.json'))).mode & 0o777).toBe(0o600)
    expect(store.getToken()).toBe('hf_secret1234')
  })

  it('tightens a token file saved before it was private', async () => {
    await new SettingsStore(dir).setToken('hf_secret1234')
    const file = join(dir, 'hf-token.json')
    await chmod(file, 0o644)
    expect(new SettingsStore(dir).getToken()).toBe('hf_secret1234')
    expect((await stat(file)).mode & 0o777).toBe(0o600)
  })

  it('keeps a settings file it cannot read beside, rather than saving over it', async () => {
    const torn = '{"customDir": "/Volumes/AI", "onboarded": tr'
    await writeFile(join(dir, 'settings.json'), torn)
    const store = new SettingsStore(dir)
    expect(store.get()).toMatchObject({ customDir: null, onboarded: false })
    expect(await readFile(join(dir, 'settings.json.unreadable'), 'utf8')).toBe(torn)
    await store.set({ theme: 'dark' })
    expect(await readFile(join(dir, 'settings.json.unreadable'), 'utf8')).toBe(torn)

    await writeFile(join(dir, 'settings.json'), '[1, 2]')
    new SettingsStore(dir)
    expect(await readFile(join(dir, 'settings.json.unreadable'), 'utf8')).toBe('[1, 2]')
  })

  it('sets nothing aside on a fresh install', async () => {
    new SettingsStore(dir)
    await expect(access(join(dir, 'settings.json.unreadable'))).rejects.toThrow()
  })
})
