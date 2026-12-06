import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DownloadJobSnapshot } from '@shared/types'
import { useDownloadsStore } from './downloadsStore'

const snap = (jobId: string): DownloadJobSnapshot =>
  ({ jobId, repoId: 'org/model', state: 'completed', bytesDone: 1, totalBytes: 1 }) as DownloadJobSnapshot

describe('downloads hydration', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('does not bring back a job removed while the first list was in flight', async () => {
    let answer!: (list: DownloadJobSnapshot[]) => void
    const listDownloads = vi.fn(() => new Promise<DownloadJobSnapshot[]>((r) => (answer = r)))
    vi.stubGlobal('window', { hfgui: { listDownloads } })

    const hydrating = useDownloadsStore.getState().hydrate()
    useDownloadsStore.getState().applyEvent({ type: 'removed', jobId: 'old' })
    answer([snap('old'), snap('kept')])
    await hydrating

    expect(Object.keys(useDownloadsStore.getState().jobs)).toEqual(['kept'])
  })
})
