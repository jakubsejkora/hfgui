import { describe, expect, it } from 'vitest'
import { HfApiError } from './hfApi'
import { queryClient, shouldRetry } from './queryClient'

describe('query retries', () => {
  it('retries a network failure or a 5xx once', () => {
    expect(shouldRetry(0, new HfApiError(0, 'offline'))).toBe(true)
    expect(shouldRetry(0, new HfApiError(503, 'down'))).toBe(true)
    expect(shouldRetry(1, new HfApiError(503, 'down'))).toBe(false)
  })

  it('does not retry answers that will not change: missing, private, rate-limited', () => {
    for (const status of [401, 403, 404, 429]) {
      expect(shouldRetry(0, new HfApiError(status, 'no'))).toBe(false)
    }
  })

  it('is the default for every query', () => {
    expect(queryClient.getDefaultOptions().queries?.retry).toBe(shouldRetry)
  })
})
