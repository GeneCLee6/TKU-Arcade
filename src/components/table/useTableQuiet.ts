// 2026-12-29 (docs/BOARD-PERF.md §47, owner: the board games' idle animations): while a board game
// is played, `<html data-table-quiet>` once nothing has happened for 30 s: no key, pointer, touch or
// wheel, and no change in the game (a move, the next one's turn). `turnGlow` (tableKit.ts) stops its
// pulse there, on its plain outline and faint glow; anything that happens brings it back. The
// judgement is the kart's waiting room's (createQuietWatch, IDLE_AFTER_MS, lobbyPacing.ts), until
// the site has one idle hook of its own. An attribute, not React state: nothing renders for it.
import { useEffect, useState } from 'react'
import { createQuietWatch, IDLE_AFTER_MS } from '../../kart/lobby/lobbyPacing.ts'

export const TABLE_QUIET = 'data-table-quiet'

const INPUTS = ['keydown', 'pointerdown', 'pointermove', 'touchstart', 'wheel'] as const

/** `on`: a board game under way. `changed`: anything new in it (a new value wakes it) */
export function useTableQuiet(on: boolean, changed: unknown): void {
  const [watch] = useState(createQuietWatch)

  useEffect(() => {
    if (!on) return
    const root = document.documentElement
    let timer = 0
    let quiet = false
    // Looks again when the 30 s since the last wake would be up; a wake in between moves only the
    // watch's time, and the look then waits the rest
    const arm = () => {
      window.clearTimeout(timer)
      const left = IDLE_AFTER_MS - watch.quietMs(performance.now())
      timer = window.setTimeout(() => {
        if (watch.quietMs(performance.now()) >= IDLE_AFTER_MS) {
          quiet = true
          root.setAttribute(TABLE_QUIET, '')
        } else arm()
      }, Math.max(0, left))
    }
    const stopListening = watch.onWake(() => {
      if (!quiet) return
      quiet = false
      root.removeAttribute(TABLE_QUIET)
      arm()
    })
    const wake = () => watch.wake()
    for (const type of INPUTS) window.addEventListener(type, wake, { capture: true, passive: true })
    const onVisible = () => {
      if (!document.hidden) wake()
    }
    document.addEventListener('visibilitychange', onVisible)
    watch.wake()
    arm()
    return () => {
      stopListening()
      window.clearTimeout(timer)
      for (const type of INPUTS) window.removeEventListener(type, wake, { capture: true })
      document.removeEventListener('visibilitychange', onVisible)
      root.removeAttribute(TABLE_QUIET)
    }
  }, [on, watch])

  useEffect(() => {
    watch.wake()
  }, [watch, changed])
}
