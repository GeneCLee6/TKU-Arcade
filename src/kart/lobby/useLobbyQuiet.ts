// 2026-12-29 (docs/BOARD-PERF.md §42, owner: "the waiting room's CSS stops too when nobody is
// there"): whether the race room's waiting room is quiet, by the one judgement the 3D already used
// (§41, lobbyPacing.ts): no key, pointer, touch, wheel or gamepad for 30 s, nothing new in the room,
// and the tab not just come back to. The page reads `quiet` (its animations stop) and the 3D reads
// `watch` (its frame rate), so that both slow down and come back together.
import { useEffect, useRef, useState } from 'react'
import { createQuietWatch, IDLE_AFTER_MS, padsStirred, type QuietWatch } from './lobbyPacing.ts'

const INPUTS = ['keydown', 'pointerdown', 'pointermove', 'touchstart', 'wheel'] as const

/** The Gamepad API has no events for buttons: looked at this often, ms */
const PAD_EVERY_MS = 250

export function useLobbyQuiet(roomKey: string): { watch: QuietWatch; quiet: boolean } {
  const [watch] = useState(createQuietWatch)
  const [quiet, setQuiet] = useState(false)
  const quietNow = useRef(false)

  useEffect(() => {
    let timer = 0
    // Looks again when the 30 s since the last input would be up; an input in between moves only
    // the watch's time, and the look then waits the rest
    const arm = () => {
      window.clearTimeout(timer)
      const left = IDLE_AFTER_MS - watch.quietMs(performance.now())
      timer = window.setTimeout(() => {
        if (watch.quietMs(performance.now()) >= IDLE_AFTER_MS) {
          quietNow.current = true
          setQuiet(true)
        } else arm()
      }, Math.max(0, left))
    }
    // 2026-12-29 (docs/BOARD-PERF.md §44): whoever wakes the watch (an input here, the 3D when a
    // racer comes, goes, picks or gets ready), the CSS comes back with it
    const stopListening = watch.onWake(() => {
      if (quietNow.current) {
        quietNow.current = false
        setQuiet(false)
        arm()
      }
    })
    const wake = () => watch.wake()
    for (const type of INPUTS) window.addEventListener(type, wake, { capture: true, passive: true })
    const onVisible = () => {
      if (!document.hidden) wake()
    }
    document.addEventListener('visibilitychange', onVisible)
    const axes = new Map<number, readonly number[]>()
    const pads = window.setInterval(() => {
      try {
        if (padsStirred(navigator.getGamepads?.() ?? [], axes)) wake()
      } catch {
        // Blocked by a permissions policy
      }
    }, PAD_EVERY_MS)
    arm()
    return () => {
      stopListening()
      window.clearTimeout(timer)
      window.clearInterval(pads)
      for (const type of INPUTS) window.removeEventListener(type, wake, { capture: true })
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [watch])

  // Something in the room changed: someone came or went, sat, picked, got ready, the options
  useEffect(() => {
    watch.wake()
  }, [watch, roomKey])

  return { watch, quiet }
}
