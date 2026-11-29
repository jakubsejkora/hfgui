import { describe, expect, it } from 'vitest'
import { devServerUrl } from './devServer'

describe('devServerUrl', () => {
  const env = { ELECTRON_RENDERER_URL: 'http://localhost:5173' }

  it('is the dev server in development', () => {
    expect(devServerUrl(false, env)).toBe('http://localhost:5173')
    expect(devServerUrl(false, {})).toBeNull()
  })

  it('is ignored by a packaged build', () => {
    expect(devServerUrl(true, { ELECTRON_RENDERER_URL: 'https://example.com' })).toBeNull()
  })
})
