// 2026-12-29 (docs/KART-PERF.md §80, §82, owner approved): how often /kart's race is drawn, by what
// the page shows (framePace.ts's `menuPace`): a panel open or the results, 15 a second, not at all
// once nobody has touched anything for 30 s; the plain page as ever, but 15 a second once the kart
// has stood 30 s with nobody at the keys. Any input, any change of screen, and it comes back at once.
// One judgement of quiet for the race and the garage's 3D preview (PreviewQuiet, previewLoop.ts).
import { useEffect, useRef, useState } from 'react'
import { createQuietWatch, type QuietWatch } from './lobby/lobbyPacing.ts'
import { wakeOnInput } from './lobby/quietInputs.ts'
import { menuPace, type FramePace, type MenuScreen } from './framePace.ts'

/** What `useMenuPace` reads of the race's HUD (hudStore.ts): its speed, km/h */
export interface SpeedSource {
  get(): { readonly speed: number }
}

/**
 * `screen`: what the page shows now; `hud`: the race's HUD, read every frame (the kart moves while
 * its speed is not 0). Returns the watch (for the garage's preview) and the pace for the race loop,
 * the same function for the page's life so that the loop never restarts
 */
export function useMenuPace(screen: MenuScreen, hud: SpeedSource): { watch: QuietWatch; pace: () => FramePace } {
  const [watch] = useState(() => createQuietWatch())
  const shown = useRef(screen)
  const [pace] = useState(() => () => menuPace(shown.current, watch.quietMs(performance.now()), hud.get().speed !== 0))
  // Every input, for the page's life
  useEffect(() => wakeOnInput(watch), [watch])
  // A panel opened or closed, the results come: the 30 s start again
  useEffect(() => {
    shown.current = screen
    watch.wake()
  }, [screen, watch])
  return { watch, pace }
}
