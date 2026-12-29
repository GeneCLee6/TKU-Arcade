// 2026-12-29 (docs/KART-PERF.md §78): what wakes a quiet watch (lobbyPacing.ts): a key, a pointer,
// a touch, the wheel, a gamepad, or coming back to the tab. The waiting room listens once for its
// whole life (useLobbyQuiet.ts); the garage's 3D preview listens for itself where there is no
// waiting room around it (previewStage.ts).
import { padsStirred, type QuietWatch } from './lobbyPacing.ts'

const INPUTS = ['keydown', 'pointerdown', 'pointermove', 'touchstart', 'wheel'] as const

/** The Gamepad API has no events for buttons: looked at this often, ms */
const PAD_EVERY_MS = 250

/** Wakes `watch` at every input from now; returns how to stop */
export function wakeOnInput(watch: QuietWatch): () => void {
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
  return () => {
    window.clearInterval(pads)
    for (const type of INPUTS) window.removeEventListener(type, wake, { capture: true })
    document.removeEventListener('visibilitychange', onVisible)
  }
}
