// 2026-12-23 (docs/KART-PERF.md §62): where the race's picture is on the page, for the emotes that
// float by a kart's name tag (components/social/bus.ts seatAnchor). The bubbles follow the tags every
// frame, and each frame read the stage's box from the page again; it changes only when the stage is
// resized or the page scrolls or is resized, so it is read once and again only after one of those.
import { useEffect, useRef, useState, type RefObject } from 'react'

interface Cache {
  element: HTMLElement | null
  rect: DOMRect | null
  observer: ResizeObserver | null
}

/** The stage's box on the page, read again only after it or the page changed */
export function useStageRect(stage: RefObject<HTMLElement | null>): () => DOMRect | null {
  const cache = useRef<Cache>({ element: null, rect: null, observer: null })
  useEffect(() => {
    const now = cache.current
    const stale = () => {
      now.rect = null
    }
    window.addEventListener('resize', stale)
    window.addEventListener('scroll', stale, { capture: true, passive: true })
    return () => {
      window.removeEventListener('resize', stale)
      window.removeEventListener('scroll', stale, { capture: true })
      now.observer?.disconnect()
      Object.assign(now, { element: null, rect: null, observer: null })
    }
  }, [])
  // One reader for the page's life (the scene's anchor is added once)
  const [read] = useState(() => (): DOMRect | null => {
    const now = cache.current
    const element = stage.current
    if (!element) return null
    if (element !== now.element) {
      now.observer?.disconnect()
      now.element = element
      now.rect = null
      now.observer = null
      if (typeof ResizeObserver === 'function') {
        now.observer = new ResizeObserver(() => {
          now.rect = null
        })
        now.observer.observe(element)
      }
    }
    now.rect ??= element.getBoundingClientRect()
    return now.rect
  })
  return read
}
