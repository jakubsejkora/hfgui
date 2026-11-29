import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BLOCKING_DIALOG, onGlobalKeyDown } from './useGlobalShortcuts'
import { useUiStore } from './uiStore'

type Attrs = Record<string, string>

/** Just enough of querySelector for a list of `[attr="value"]` selectors. */
function fakeDocument(open: Attrs[]): Pick<Document, 'querySelector'> {
  const matches = (selector: string, el: Attrs): boolean =>
    [...selector.matchAll(/\[([\w-]+)="([^"]*)"\]/g)].every(([, name, value]) => el[name] === value)
  return {
    querySelector: ((selectors: string) =>
      open.find((el) => selectors.split(',').some((s) => matches(s, el))) ?? null) as Document['querySelector']
  }
}

const press = (key: string): KeyboardEvent =>
  ({ key, metaKey: true, ctrlKey: false, shiftKey: false, altKey: false, target: null, preventDefault: vi.fn() }) as unknown as KeyboardEvent

const dialog = { 'data-slot': 'dialog-content', 'data-state': 'open', role: 'dialog' }
const alertDialog = { 'data-slot': 'alert-dialog-content', 'data-state': 'open', role: 'alertdialog' }
const sheet = { 'data-slot': 'sheet-content', 'data-state': 'open', role: 'dialog' }

describe('page shortcuts', () => {
  beforeEach(() => useUiStore.setState({ view: 'overview', selectedModelId: null }))
  afterEach(() => vi.unstubAllGlobals())

  it('switch pages when nothing is open', () => {
    vi.stubGlobal('document', fakeDocument([]))
    onGlobalKeyDown(press('3'))
    expect(useUiStore.getState().view).toBe('browse')
  })

  it('leave the page alone behind an open dialog or alert dialog', () => {
    for (const open of [dialog, alertDialog]) {
      vi.stubGlobal('document', fakeDocument([open]))
      onGlobalKeyDown(press('3'))
      onGlobalKeyDown(press(','))
      expect(useUiStore.getState().view).toBe('overview')
    }
  })

  it('still close the model sheet and move on', () => {
    useUiStore.setState({ selectedModelId: 'org/model' })
    vi.stubGlobal('document', fakeDocument([sheet]))
    onGlobalKeyDown(press('4'))
    expect(useUiStore.getState()).toMatchObject({ view: 'downloads', selectedModelId: null })
  })

  it('ignore a dialog that is closing', () => {
    vi.stubGlobal('document', fakeDocument([{ ...dialog, 'data-state': 'closed' }]))
    onGlobalKeyDown(press('2'))
    expect(useUiStore.getState().view).toBe('discover')
  })

  it('match dialogs by the markers the shadcn components render', () => {
    expect(BLOCKING_DIALOG).toContain('[data-slot="dialog-content"]')
    expect(BLOCKING_DIALOG).toContain('[data-slot="alert-dialog-content"]')
  })
})
