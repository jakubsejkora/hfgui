import { useEffect } from 'react'
import { VIEWS, useUiStore } from './uiStore'

/** Focus the omnibox; if the model sheet is open, close it first. */
export function focusSearch(): void {
  const ui = useUiStore.getState()
  const focus = (): void => {
    const input = document.querySelector<HTMLInputElement>('[data-testid="search-input"]')
    input?.focus()
    input?.select()
  }
  if (ui.selectedModelId) {
    ui.closeModel()
    // The sheet hands focus back to where it came from as it unmounts (~200 ms);
    // take it after that.
    setTimeout(focus, 260)
  } else {
    focus()
  }
}

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)
}

/**
 * An open dialog or alert dialog: switching pages would leave it standing over
 * a page it doesn't belong to. The model sheet (`sheet-content`) is not one of
 * these — a page shortcut closes it and moves on, as it always has.
 */
export const BLOCKING_DIALOG =
  '[data-slot="dialog-content"][data-state="open"], [data-slot="alert-dialog-content"][data-state="open"]'

/**
 * ⌘K or / → search · ⌘1–7 → pages · ⌘, → Settings. (⌘B, the sidebar, is handled
 * by SidebarProvider.) "/" is ignored while typing: repo ids contain slashes.
 */
export function onGlobalKeyDown(e: KeyboardEvent): void {
  const mod = e.metaKey || e.ctrlKey
  if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    focusSearch()
    return
  }
  if (!mod && e.key === '/' && !isTyping(e.target)) {
    e.preventDefault()
    focusSearch()
    return
  }
  if (mod && (e.key === ',' || /^[1-7]$/.test(e.key))) {
    if (document.querySelector(BLOCKING_DIALOG)) return
    e.preventDefault()
    const ui = useUiStore.getState()
    if (ui.selectedModelId) ui.closeModel()
    ui.setView(e.key === ',' ? 'settings' : VIEWS[Number(e.key) - 1])
  }
}

export function useGlobalShortcuts(): void {
  useEffect(() => {
    window.addEventListener('keydown', onGlobalKeyDown)
    return () => window.removeEventListener('keydown', onGlobalKeyDown)
  }, [])
}
