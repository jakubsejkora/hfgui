import { describe, expect, it } from 'vitest'
import { testHooksEnabled } from './testHooks'

describe('testHooksEnabled', () => {
  it('gives a run from source its hooks, whatever the environment says', () => {
    expect(testHooksEnabled(false, {})).toBe(true)
    expect(testHooksEnabled(false, { HFGUI_TEST_HOOKS: '0' })).toBe(true)
  })

  it('keeps them out of a packaged build unless it is asked for them', () => {
    expect(testHooksEnabled(true, {})).toBe(false)
    expect(testHooksEnabled(true, { HFGUI_TEST_HOOKS: 'true' })).toBe(false)
    expect(testHooksEnabled(true, { HFGUI_USER_DATA_DIR: '/tmp/x' })).toBe(false)
    expect(testHooksEnabled(true, { HFGUI_TEST_HOOKS: '1' })).toBe(true)
  })
})
