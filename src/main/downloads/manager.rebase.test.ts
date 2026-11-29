import { createHash } from 'crypto'
import { createServer, type Server } from 'http'
import type { AddressInfo } from 'net'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { dirname, join } from 'path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DownloadJobSnapshot, FileProgress } from '@shared/types'

// File downloads go to the local server too.
const server = vi.hoisted(() => ({ baseUrl: '' }))
vi.mock('./resolve', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./resolve')>()
  return {
    ...actual,
    resolveUrl: (repoId: string, revision: string, path: string) => `${server.baseUrl}/resolve/${repoId}/${revision}/${path}`
  }
})

import { DownloadManager } from './manager'

/*
 * A download pins the revision it started from. When the publisher rewrites
 * the repo's history (NaiveAI/Naive-N0.5-Flash squashed to one commit in Nov
 * 2026, re-uploading every shard at exactly the same size), that revision is
 * gone: each file 404s, and Retry used to fail the same way for ever.
 */
const OLD = '0235b3b'.padEnd(40, '0') // gone from the "Hub"
const NEW = '9c9a11e'.padEnd(40, '0')
const sha256 = (b: Buffer): string => createHash('sha256').update(b).digest('hex')
const gitOid = (b: Buffer): string => createHash('sha1').update(`blob ${b.length}\0`).update(b).digest('hex')

const SHARD = 256 * 1024
const PARTIAL = 100 * 1024
const BEFORE = {
  LICENSE: Buffer.from('MIT'),
  'chat_template.jinja': Buffer.from('{{ old }}'),
  'model-00001.safetensors': Buffer.alloc(SHARD, 1),
  'model-00002.safetensors': Buffer.alloc(SHARD, 2),
  'assets/old-chart.svg': Buffer.from('<svg/>')
}
const NOW: Record<string, Buffer> = {
  LICENSE: BEFORE.LICENSE,
  'chat_template.jinja': Buffer.from('{{ new template }}'),
  'model-00001.safetensors': Buffer.alloc(SHARD, 9), // re-released, same size
  'model-00002.safetensors': BEFORE['model-00002.safetensors'],
  'tokenizer.json': Buffer.from('{"v": 2}')
}
const LFS = new Set(['model-00001.safetensors', 'model-00002.safetensors'])
const GGUF_NOW = Buffer.alloc(64 * 1024, 4)

let http: Server
/** `path@offset` of every file request that got data. */
const fetched: string[] = []
/** File requests answered 404, as `revision/path`. */
const missed: string[] = []
let userDataDir: string
let base: string

beforeAll(async () => {
  http = createServer((req, res) => {
    const url = new URL(req.url!, 'http://x')
    const json = (body: unknown): void => void res.end(JSON.stringify(body))
    if (['/api/models/org/model', '/api/models/org/model-GGUF'].includes(url.pathname)) {
      return json({ sha: NEW, lastModified: '2026-09-27T15:16:00.000Z' })
    }
    if (url.pathname === `/api/models/org/model/tree/${NEW}`) {
      return json([
        { type: 'file', path: '.gitattributes', size: 9, oid: 'ga' },
        ...Object.entries(NOW).map(([path, body]) => ({
          type: 'file',
          path,
          size: body.length,
          oid: LFS.has(path) ? 'pointer' : gitOid(body),
          ...(LFS.has(path) ? { lfs: { oid: sha256(body) } } : {})
        }))
      ])
    }
    if (url.pathname === `/api/models/org/model-GGUF/tree/${NEW}`) {
      return json([{ type: 'file', path: 'm-Q4_K_M-v2.gguf', size: GGUF_NOW.length, oid: 'p', lfs: { oid: sha256(GGUF_NOW) } }])
    }
    const m = url.pathname.match(new RegExp(`^/resolve/org/model/${NEW}/(.+)$`))
    const body = m ? NOW[m[1]] : undefined
    if (body) {
      const from = Number(req.headers.range?.match(/^bytes=(\d+)-$/)?.[1] ?? 0)
      fetched.push(`${m![1]}@${from}`)
      res.writeHead(from > 0 ? 206 : 200, { 'Content-Length': String(body.length - from) })
      return void res.end(body.subarray(from))
    }
    const file = url.pathname.match(/^\/resolve\/org\/[^/]+\/(.+)$/)
    if (file) missed.push(file[1])
    res.writeHead(404)
    res.end()
  })
  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve))
  server.baseUrl = `http://127.0.0.1:${(http.address() as AddressInfo).port}`
})

afterAll(() => {
  http.close()
})

beforeEach(async () => {
  fetched.length = 0
  missed.length = 0
  userDataDir = await mkdtemp(join(tmpdir(), 'hfgui-rebase-data-'))
  base = await mkdtemp(join(tmpdir(), 'hfgui-rebase-models-'))
})

afterEach(async () => {
  await rm(userDataDir, { recursive: true, force: true })
  await rm(base, { recursive: true, force: true })
})

/**
 * What the failed download left: the small files and the first shard done
 * (from the old version), the second shard part-way, the rest not started.
 */
async function seedFailed(over: Partial<DownloadJobSnapshot> = {}): Promise<DownloadJobSnapshot> {
  const dir = join(base, 'org', 'model')
  const files: FileProgress[] = []
  for (const [path, bytes] of Object.entries(BEFORE)) {
    const partial = path === 'model-00002.safetensors'
    await mkdir(dirname(join(dir, path)), { recursive: true })
    await writeFile(join(dir, partial ? `${path}.partial` : path), partial ? bytes.subarray(0, PARTIAL) : bytes)
    files.push({
      path,
      size: bytes.length,
      sha256: LFS.has(path) ? sha256(bytes) : null,
      bytesDone: partial ? PARTIAL : bytes.length,
      state: partial ? 'active' : 'done'
    })
  }
  return {
    jobId: 'job_failed',
    repoId: 'org/model',
    revision: OLD,
    displayName: 'model',
    format: 'other',
    destination: { kind: 'custom', baseDir: base },
    jobDir: dir,
    files,
    state: 'error',
    bytesDone: files.reduce((s, f) => s + f.bytesDone, 0),
    totalBytes: files.reduce((s, f) => s + f.size, 0),
    error: { code: 'not-found', message: 'File not found on Hugging Face' },
    createdAt: 1,
    completedAt: null,
    exoRegistration: null,
    ...over
  }
}

async function start(snaps: DownloadJobSnapshot[]): Promise<DownloadManager> {
  await writeFile(join(userDataDir, 'downloads.json'), JSON.stringify(snaps))
  const mgr = new DownloadManager({
    userDataDir,
    getToken: () => null,
    getMaxConcurrent: () => 2,
    getAutoResume: () => false,
    getSpeedLimit: () => null,
    registerInExo: async () => ({ status: 'registered', message: null }),
    checkDiskSpace: async () => ({ freeBytes: 1e12, totalBytes: 1e12 }),
    volumeIdFor: async () => 1,
    missingVolume: () => null,
    hub: server.baseUrl
  })
  await mgr.init()
  return mgr
}

async function until(check: () => boolean, ms = 5000): Promise<void> {
  const t0 = Date.now()
  while (!check()) {
    if (Date.now() - t0 > ms) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 10))
  }
}

const job = (mgr: DownloadManager, jobId = 'job_failed') => mgr.list().find((j) => j.jobId === jobId)!
const settled = (mgr: DownloadManager, jobId = 'job_failed') => () => ['completed', 'error'].includes(job(mgr, jobId).state)
const exists = (p: string): Promise<boolean> => stat(p).then(() => true, () => false)

describe('retrying a download whose revision is gone from the Hub', () => {
  it('goes on with the latest version, keeping only bytes that are still right', async () => {
    const failed = await seedFailed()
    const dir = failed.jobDir
    const mgr = await start([failed])

    const result = await mgr.resume(failed.jobId)
    expect(result).toEqual({
      ok: true,
      latest: {
        revision: NEW,
        // The old template, the re-released shard, and a file the new version dropped.
        discardedBytes: BEFORE['chat_template.jinja'].length + SHARD + BEFORE['assets/old-chart.svg'].length
      }
    })
    expect(await exists(join(dir, 'assets/old-chart.svg'))).toBe(false)
    await until(settled(mgr))

    const done = job(mgr)
    expect(done).toMatchObject({ state: 'completed', revision: NEW, error: null })
    expect(done.files.map((f) => f.path)).toEqual(Object.keys(NOW))
    // The licence didn't change and wasn't fetched; the unchanged shard picked up where it stopped.
    expect(fetched.sort()).toEqual([
      'chat_template.jinja@0',
      'model-00001.safetensors@0',
      `model-00002.safetensors@${PARTIAL}`,
      'tokenizer.json@0'
    ])
    for (const [path, body] of Object.entries(NOW)) {
      expect((await readFile(join(dir, path))).equals(body), path).toBe(true)
    }
    expect(await mgr.storageReport()).toMatchObject({ leftovers: { files: 0, bytes: 0 }, missing: [] })
    await mgr.shutdown()
  })

  it('moves once however fast Retry is clicked', async () => {
    const mgr = await start([await seedFailed()])
    const results = await Promise.all([1, 2, 3].map(() => mgr.resume('job_failed')))
    expect(results.filter((r) => r.ok && r.latest)).toHaveLength(1)
    expect(results.every((r) => r.ok)).toBe(true)
    await until(settled(mgr))
    expect(job(mgr)).toMatchObject({ state: 'completed', revision: NEW })
    expect(fetched.filter((f) => f.startsWith('model-00001'))).toHaveLength(1)
    await mgr.shutdown()
  })

  it('leaves everything as it was when the repo itself is gone', async () => {
    const failed = await seedFailed({ repoId: 'org/deleted' })
    const mgr = await start([failed])
    expect(await mgr.resume(failed.jobId)).toEqual({ ok: false, message: 'This model is no longer on Hugging Face' })
    expect(job(mgr)).toMatchObject({ state: 'error', revision: OLD })
    expect((await readFile(join(failed.jobDir, 'chat_template.jinja'))).equals(BEFORE['chat_template.jinja'])).toBe(true)
    await mgr.shutdown()
  })

  it('gives up on a GGUF size that was renamed, without deleting anything', async () => {
    const dir = join(base, 'org', 'model-GGUF')
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'm-Q4_K_M.gguf.partial'), Buffer.alloc(1024, 4))
    const failed = await seedFailed({
      repoId: 'org/model-GGUF',
      format: 'gguf',
      jobDir: dir,
      files: [{ path: 'm-Q4_K_M.gguf', size: GGUF_NOW.length, sha256: 'd'.repeat(64), bytesDone: 1024, state: 'active' }]
    })
    const mgr = await start([failed])
    const result = await mgr.resume(failed.jobId)
    expect(result.ok === false && result.message).toMatch(/renamed or removed on Hugging Face/)
    expect(job(mgr)).toMatchObject({ state: 'error', revision: OLD })
    expect(await exists(join(dir, 'm-Q4_K_M.gguf.partial'))).toBe(true)
    await mgr.shutdown()
  })

  it('retries as before when the version it pinned is still the latest', async () => {
    const failed = await seedFailed({ revision: NEW, files: [{ path: 'missing.bin', size: 5, sha256: null, bytesDone: 0, state: 'active' }] })
    const mgr = await start([failed])
    expect(await mgr.resume(failed.jobId)).toEqual({ ok: true })
    await until(() => missed.length > 0 && settled(mgr)())
    expect(missed).toEqual([`${NEW}/missing.bin`])
    expect(job(mgr)).toMatchObject({ state: 'error', revision: NEW, error: { code: 'not-found' } })
    await mgr.shutdown()
  })
})
