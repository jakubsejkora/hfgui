import { describe, expect, it } from 'vitest'
import { userDataPath } from './profile'

const installed = '/Users/me/Library/Application Support/hfgui'

describe('userDataPath', () => {
  it('leaves a packaged build where it always was', () => {
    expect(userDataPath(installed, true, {})).toBe(installed)
  })

  it('gives a dev build its own profile', () => {
    expect(userDataPath(installed, false, {})).toBe(`${installed}-dev`)
  })

  it('lets HFGUI_USER_DATA_DIR win', () => {
    expect(userDataPath(installed, false, { HFGUI_USER_DATA_DIR: '/tmp/p' })).toBe('/tmp/p')
    expect(userDataPath(installed, true, { HFGUI_USER_DATA_DIR: '/tmp/p' })).toBe('/tmp/p')
  })
})
