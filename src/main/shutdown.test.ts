import { afterEach, describe, expect, it, vi } from 'vitest'
import { settleWithin } from './shutdown'

afterEach(() => {
  vi.useRealTimers()
})

describe('settleWithin', () => {
  it('lets a hung save go after the grace period', async () => {
    vi.useFakeTimers()
    let settled = false
    void settleWithin(new Promise(() => {}), 10_000).then(() => (settled = true))
    await vi.advanceTimersByTimeAsync(9_999)
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(settled).toBe(true)
  })

  it('goes as soon as the save is done, and leaves no timer behind', async () => {
    vi.useFakeTimers()
    await settleWithin(Promise.resolve(), 10_000)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('never rejects', async () => {
    await expect(settleWithin(Promise.reject(new Error('disk full')), 10_000)).resolves.toBeUndefined()
  })
})
