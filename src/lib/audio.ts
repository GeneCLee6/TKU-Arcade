// 2026-11-30 (ROADMAP Q5, docs/BOARD-PERF.md §3.1): the one AudioContext the site's synthesised sounds
// share (lib/sound.ts, achievements/sound.ts, components/social/sound.ts; the kart has its own).
// Making a context is slow, 80 ms here and far more on a phone or a cold audio service, and it used
// to happen inside the tap that first wanted a sound, three times over (one context each): the tap's
// next frame waited for it. Now a tap only asks for one, made just after that frame is painted; a
// browser that has seen a tap lets a context made after it start. A suspended one (iOS in the
// background, or one made outside a gesture) is woken in the next tap, which costs nothing.

let context: AudioContext | null = null
let asked = false
let installed = false

const supported = () => typeof window !== 'undefined' && typeof window.AudioContext === 'function'

function make(): void {
  asked = false
  if (context !== null || !supported()) return
  try {
    context = new window.AudioContext()
  } catch {
    context = null
  }
}

/**
 * Call from a gesture: wakes the context, or asks for one after this frame. Never makes it there and
 * then, so the tap's own frame is not held up
 */
export function wakeAudio(): void {
  if (!supported()) return
  if (context !== null) {
    // 2026-12-22 (docs/KART-PERF.md §53): any state but playing or closed, not only 'suspended':
    // WebKit's own 'interrupted' (a call, another app's sound) is woken by a tap too
    const state: string = context.state
    if (state !== 'running' && state !== 'closed') void context.resume().catch(() => {})
    return
  }
  if (asked) return
  asked = true
  // After the next paint: requestAnimationFrame runs before it, the timeout after it
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => setTimeout(make, 0))
  else setTimeout(make, 0)
}

/**
 * 2026-12-23 (docs/KART-PERF.md §58): a gesture where a context must not be made then (a race is on:
 * making one is 25-37 ms): wakes the one there is, as `wakeAudio` does, and makes none
 */
export function resumeAudio(): void {
  if (context !== null) wakeAudio()
}

/** The context if it is there and playing, else null (and the next tap brings it) */
export function runningAudio(): AudioContext | null {
  return context?.state === 'running' ? context : null
}

/** Every tap and key on the page wakes the sound, wherever the person is (installed once) */
export function listenForGestures(): void {
  if (installed || typeof window === 'undefined') return
  installed = true
  window.addEventListener('pointerdown', wakeAudio, { capture: true, passive: true })
  window.addEventListener('keydown', wakeAudio, { capture: true, passive: true })
}

/** Tests only: no context, as before any gesture */
export function resetAudioForTest(): void {
  context = null
  asked = false
}
