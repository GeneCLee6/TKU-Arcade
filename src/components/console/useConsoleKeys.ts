// 2026-12-30 [prototype]: the console layouts' keys, from anywhere on the page but a field or a
// dialog (or with a modifier held, or a key something nearer already took). One listener while
// mounted; it always calls the latest handler, so that a render does not take it off and put it back
import { useEffect, useRef } from 'react'

export type ConsoleKeyHandler = (event: KeyboardEvent, target: HTMLElement | null) => void

export function useConsoleKeys(handler: ConsoleKeyHandler) {
  const latest = useRef(handler)
  useEffect(() => {
    latest.current = handler
  })
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return
      const target = event.target instanceof HTMLElement ? event.target : null
      if (target?.closest('input, textarea, select, [contenteditable="true"], dialog')) return
      latest.current(event, target)
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [])
}

/** The next of `list` from `from` (left or up: -1), held at the ends; -1 when it would go before the first */
export function stepIn(list: readonly HTMLElement[], from: HTMLElement | null, by: number): number {
  const at = from === null ? -1 : list.indexOf(from)
  const next = at + by
  if (next < 0) return -1
  return Math.min(next, list.length - 1)
}
