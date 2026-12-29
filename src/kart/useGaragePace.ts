// 2026-12-29 (docs/KART-PERF.md §80, owner approved): /kart's garage open, the race behind it drawn
// 15 a second, and not at all once the garage has been left alone 30 s (framePace.ts); closed, as
// ever at once. One judgement of quiet for the race and the garage's 3D preview (PreviewQuiet,
// previewLoop.ts), listening for input only while the garage is open.
import { useEffect, useRef, useState } from 'react'
import { createQuietWatch, type QuietWatch } from './lobby/lobbyPacing.ts'
import { wakeOnInput } from './lobby/quietInputs.ts'
import { garagePace, type FramePace } from './framePace.ts'

export function useGaragePace(garageOpen: boolean): { watch: QuietWatch; pace: () => FramePace } {
  const [watch] = useState(() => createQuietWatch())
  const open = useRef(garageOpen)
  // Read by the race loop every frame: the same function for the page's life, so the loop never restarts
  const [pace] = useState(() => () => garagePace(open.current, watch.quietMs(performance.now())))
  useEffect(() => {
    open.current = garageOpen
    if (!garageOpen) return
    watch.wake()
    return wakeOnInput(watch)
  }, [garageOpen, watch])
  return { watch, pace }
}
