import { describe, expect, it } from 'vitest'
import { wantsHubToken } from './hubAuth'

describe('wantsHubToken', () => {
  it('goes with reads of the Hub API', () => {
    expect(wantsHubToken('https://huggingface.co/api/models?search=qwen', 'GET')).toBe(true)
    expect(wantsHubToken('https://huggingface.co/api/whoami-v2', 'HEAD')).toBe(true)
  })

  it.each(['POST', 'PUT', 'DELETE', 'PATCH'])('stays off %s', (method) => {
    expect(wantsHubToken('https://huggingface.co/api/repos/create', method)).toBe(false)
  })

  it('stays off every other host and path', () => {
    expect(wantsHubToken('https://huggingface.co.evil.example/api/models', 'GET')).toBe(false)
    expect(wantsHubToken('https://cdn-lfs.huggingface.co/api/x', 'GET')).toBe(false)
    expect(wantsHubToken('http://huggingface.co/api/models', 'GET')).toBe(false)
    expect(wantsHubToken('https://huggingface.co/org/repo/resolve/main/model.gguf', 'GET')).toBe(false)
    expect(wantsHubToken('not a url', 'GET')).toBe(false)
  })
})
