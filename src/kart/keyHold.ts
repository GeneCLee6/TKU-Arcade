// 2026-12-23 (docs/KART-PERF.md §69): what a key pressed and a gamepad button pressed do to the
// race's controls, apart from the loop (spikeLoop.ts) so that they can be tested
import {
  isBoundKey,
  padValue,
  PRESS_THRESHOLD,
  type Bindings,
  type KartAction,
  type PadSnapshot,
} from '../../shared/kart/input.ts'

/** What a key-down says about itself */
export interface KeyDownLike {
  readonly code: string
  readonly altKey: boolean
  readonly ctrlKey: boolean
  readonly metaKey: boolean
  readonly target: EventTarget | null
}

/**
 * What a key pressed does:
 * - 'drive': held, and it taps, and the page does nothing else with it.
 * - 'hold': paused, or the controls off (a menu open in a race that cannot pause). The key is only
 *   held: it drives nothing now, and the page and the menu still have it. A key still down when the
 *   race goes on then drives at once, rather than when the system repeats it (about 500 ms on
 *   Windows) or, with two keys down, only when pressed again.
 * - 'ignore': a key that is not for driving, a chord, or a form field's.
 */
export function keyDownRole(
  event: KeyDownLike,
  { bindings, enabled, paused }: { bindings: Bindings; enabled: boolean; paused: boolean },
): 'drive' | 'hold' | 'ignore' {
  // Ctrl itself boosts (ALWAYS_KEYS), and an arrow pressed while Ctrl is held still steers
  const ctrlChord =
    event.ctrlKey && !event.code.startsWith('Control') && !event.code.startsWith('Arrow')
  if (event.altKey || ctrlChord || event.metaKey) return 'ignore'
  // A slider, a list or a text box keeps its keys: the tuning panel is used while the car waits
  if (isField(event.target)) return 'ignore'
  // A driving key must not also press the focused button (Space) or scroll the page (arrows)
  if (!isBoundKey(bindings, event.code) && !event.code.startsWith('Arrow')) return 'ignore'
  return paused || !enabled ? 'hold' : 'drive'
}

/** Form fields that use the keys a car drives with */
export function isField(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLSelectElement ||
    target instanceof HTMLTextAreaElement
  )
}

/** The actions a press between two steps still counts for (a tap), as a key's does */
export const TAP_ACTIONS = ['boost', 'reset', 'item', 'throttle'] as const satisfies readonly KartAction[]
export type TapAction = (typeof TAP_ACTIONS)[number]

/**
 * The gamepad has no events: read every frame, a button that went down since the last reading
 * taps its action (`before` null: the first reading, which taps nothing). A press and release
 * between two drawn frames (the pacer's 30, a slow page) is then not lost
 */
export function padTaps(
  bindings: Bindings,
  pad: PadSnapshot,
  before: ReadonlySet<TapAction> | null,
): { readonly pressed: ReadonlySet<TapAction>; readonly tapped: readonly TapAction[] } {
  const pressed = new Set<TapAction>()
  for (const action of TAP_ACTIONS) {
    let value = 0
    for (const control of bindings.pad[action]) if (control) value = Math.max(value, padValue(control, pad))
    if (value >= PRESS_THRESHOLD) pressed.add(action)
  }
  const tapped = before === null ? [] : [...pressed].filter((action) => !before.has(action))
  return { pressed, tapped }
}
