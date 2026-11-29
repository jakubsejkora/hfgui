import { createHash } from 'crypto'
import { createServer, type IncomingHttpHeaders, type Server } from 'http'
import type { AddressInfo } from 'net'
import { mkdtemp, readFile, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { downloadFile } from './fileDownloader'

// The token goes to huggingface.co and must never follow the redirect to the
// CDN, which is another origin (fileDownloader.ts relies on fetch stripping
// Authorization there). Two loopback servers on different ports are two
// origins: `hub` plays huggingface.co, `cdn` plays the file host.

const TOKEN = 'test-token-for-the-redirect-check'
const CONTENT = Buffer.from('hfgui redirect test payload | '.repeat(512))
const SHA256 = createHash('sha256').update(CONTENT).digest('hex')

let hub: Server
let cdn: Server
let hubBase: string
let cdnBase: string
let hubSaw: IncomingHttpHeaders[] = []
let cdnSaw: IncomingHttpHeaders[] = []
let dir: string

function serveContent(req: { headers: IncomingHttpHeaders }, res: import('http').ServerResponse): void {
  const m = /bytes=(\d+)-/.exec(req.headers.range ?? '')
  if (m) {
    const start = parseInt(m[1], 10)
    res.writeHead(206, { 'Content-Length': String(CONTENT.length - start) })
    res.end(CONTENT.subarray(start))
  } else {
    res.writeHead(200, { 'Content-Length': String(CONTENT.length) })
    res.end(CONTENT)
  }
}

beforeAll(async () => {
  cdn = createServer((req, res) => {
    cdnSaw.push(req.headers)
    serveContent(req, res)
  })
  await new Promise<void>((resolve) => cdn.listen(0, '127.0.0.1', resolve))
  cdnBase = `http://127.0.0.1:${(cdn.address() as AddressInfo).port}`

  hub = createServer((req, res) => {
    hubSaw.push(req.headers)
    if (req.url === '/repo/resolve/main/model.gguf') {
      // What the Hub does for LFS files: 302 to a signed URL on another host.
      res.writeHead(302, { Location: `${cdnBase}/signed/model.gguf?X-Amz-Signature=abc` })
      res.end()
    } else if (req.url === '/old-name/resolve/main/model.gguf') {
      // A renamed repo: same-origin redirect to its new name.
      res.writeHead(307, { Location: '/new-name/resolve/main/model.gguf' })
      res.end()
    } else if (req.url === '/new-name/resolve/main/model.gguf') {
      serveContent(req, res)
    } else {
      res.writeHead(404)
      res.end()
    }
  })
  await new Promise<void>((resolve) => hub.listen(0, '127.0.0.1', resolve))
  hubBase = `http://127.0.0.1:${(hub.address() as AddressInfo).port}`
})

afterAll(() => {
  hub.close()
  cdn.close()
})

beforeEach(async () => {
  hubSaw = []
  cdnSaw = []
  dir = await mkdtemp(join(tmpdir(), 'hfgui-redirect-'))
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

function run(url: string, destPath: string): Promise<void> {
  return downloadFile({
    url,
    destPath,
    expectedSize: CONTENT.length,
    sha256: SHA256,
    token: TOKEN,
    signal: new AbortController().signal,
    onProgress: () => {}
  })
}

describe('downloadFile redirects', () => {
  it('sends the token to the Hub but not past its redirect to another origin', async () => {
    const dest = join(dir, 'model.gguf')
    await run(`${hubBase}/repo/resolve/main/model.gguf`, dest)

    expect(hubSaw).toHaveLength(1)
    expect(hubSaw[0].authorization).toBe(`Bearer ${TOKEN}`)
    expect(cdnSaw).toHaveLength(1)
    expect(cdnSaw[0].authorization).toBeUndefined()
    expect(JSON.stringify(cdnSaw[0])).not.toContain(TOKEN)
    expect(await readFile(dest)).toEqual(CONTENT)
  })

  it('resumes through the redirect: the Range reaches the other origin, the token does not', async () => {
    const dest = join(dir, 'model.gguf')
    await writeFile(`${dest}.partial`, CONTENT.subarray(0, 1000))
    await run(`${hubBase}/repo/resolve/main/model.gguf`, dest)

    expect(hubSaw[0].authorization).toBe(`Bearer ${TOKEN}`)
    expect(cdnSaw).toHaveLength(1)
    expect(cdnSaw[0].range).toBe('bytes=1000-')
    expect(cdnSaw[0].authorization).toBeUndefined()
    expect(await readFile(dest)).toEqual(CONTENT)
  })

  it('keeps the token on a same-origin redirect, so renamed gated repos still download', async () => {
    const dest = join(dir, 'model.gguf')
    await run(`${hubBase}/old-name/resolve/main/model.gguf`, dest)

    expect(hubSaw).toHaveLength(2)
    expect(hubSaw.map((h) => h.authorization)).toEqual([`Bearer ${TOKEN}`, `Bearer ${TOKEN}`])
    expect(cdnSaw).toHaveLength(0)
    expect(await readFile(dest)).toEqual(CONTENT)
  })
})
