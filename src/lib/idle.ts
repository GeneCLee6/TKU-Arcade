/**
 * 2026-12-23 (docs/BOARD-PERF.md §20): a task for when the page has nothing else to do, such as
 * fetching the code of the next screen. Returns a way to call it off, for an effect's clean-up
 */
export function whenIdle(task: () => void, timeout = 2000): () => void {
  if (typeof window === 'undefined') return () => {}
  if ('requestIdleCallback' in window) {
    const handle = window.requestIdleCallback(task, { timeout })
    return () => window.cancelIdleCallback(handle)
  }
  const handle = setTimeout(task, 200)
  return () => clearTimeout(handle)
}
