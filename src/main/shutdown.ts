/** Quit waits this long for downloads to pause and save, then goes anyway. */
export const SHUTDOWN_GRACE_MS = 10_000

/**
 * Settles when `work` does or after `ms`, whichever comes first, and never
 * rejects: a save that hangs or fails mustn't keep hfgui from quitting.
 */
export function settleWithin(work: Promise<unknown>, ms: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, ms)
  })
  return Promise.race([work.then(() => {}, () => {}), deadline]).finally(() => clearTimeout(timer))
}
