// docs/KART-PERF.md §69: keys held through a pause drive when it ends; a gamepad's quick press taps
import { describe, expect, it } from 'vitest'
import { startRun, stepRun, type Course } from '../../shared/kart/course.ts'
import { DEFAULT_BINDINGS, readInput, type PadSnapshot } from '../../shared/kart/input.ts'
import { NO_INPUT } from '../../shared/kart/physics.ts'
import { keyDownRole, padTaps, type TapAction } from '../../src/kart/keyHold.ts'

const key = (code: string, more: Partial<{ altKey: boolean; ctrlKey: boolean; metaKey: boolean; target: EventTarget | null }> = {}) => ({
  code,
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  target: null,
  ...more,
})
const live = { bindings: DEFAULT_BINDINGS, enabled: true, paused: false }

describe('keyDownRole (§69)', () => {
  it('drives while the race runs', () => {
    expect(keyDownRole(key('KeyW'), live)).toBe('drive')
    expect(keyDownRole(key('ArrowLeft'), live)).toBe('drive')
  })

  it('holds, without driving, while paused or with the controls off', () => {
    expect(keyDownRole(key('KeyW'), { ...live, paused: true })).toBe('hold')
    expect(keyDownRole(key('KeyW'), { ...live, enabled: false })).toBe('hold')
  })

  it('leaves a form field its keys, chords and keys not for driving, paused or not', () => {
    const field = document.createElement('input')
    for (const state of [live, { ...live, paused: true }, { ...live, enabled: false }]) {
      expect(keyDownRole(key('KeyW', { target: field }), state)).toBe('ignore')
      expect(keyDownRole(key('KeyW', { altKey: true }), state)).toBe('ignore')
      expect(keyDownRole(key('KeyW', { ctrlKey: true }), state)).toBe('ignore')
      expect(keyDownRole(key('KeyP'), state)).toBe('ignore')
    }
    // Ctrl with an arrow still steers
    expect(keyDownRole(key('ArrowLeft', { ctrlKey: true }), live)).toBe('drive')
  })

  it('a throttle held through the pause has the next physics step on the throttle', () => {
    const held = new Set<string>()
    // Pressed while paused: held, nothing driven
    if (keyDownRole(key('KeyW'), { ...live, paused: true }) !== 'ignore') held.add('KeyW')
    // ... and a second key too, held together
    if (keyDownRole(key('KeyA'), { ...live, paused: true }) !== 'ignore') held.add('KeyA')
    // The pause ends: the very next step reads both, with no key-down repeated
    const input = readInput(DEFAULT_BINDINGS, { held })
    expect(input.throttle).toBe(true)
    expect(input.steer).toBe(-1)
    const course: Course = { walls: [], start: { x: 0, z: 0, heading: 0 } }
    const run = startRun(course)
    const driven = stepRun(run, input, course)
    const idle = stepRun(run, NO_INPUT, course)
    expect(Math.hypot(driven.kart.vx, driven.kart.vz)).toBeGreaterThan(Math.hypot(idle.kart.vx, idle.kart.vz))
  })
})

/** A standard pad with the given buttons down (0 A: throttle, 2 X: boost, 12 up: item, 8 Back: reset) */
const pad = (...down: number[]): PadSnapshot => ({
  buttons: Array.from({ length: 17 }, (_, index) => (down.includes(index) ? 1 : 0)),
  axes: [0, 0, 0, 0],
})

describe('padTaps (§69)', () => {
  it('the first reading taps nothing, whatever is down', () => {
    expect(padTaps(DEFAULT_BINDINGS, pad(0, 2), null).tapped).toEqual([])
  })

  it('a button that went down taps once; held, it does not tap again', () => {
    let before: ReadonlySet<TapAction> | null = padTaps(DEFAULT_BINDINGS, pad(), null).pressed
    const down = padTaps(DEFAULT_BINDINGS, pad(2), before)
    expect(down.tapped).toEqual(['boost'])
    before = down.pressed
    expect(padTaps(DEFAULT_BINDINGS, pad(2), before).tapped).toEqual([])
  })

  it('each tap action by its own button', () => {
    const before = padTaps(DEFAULT_BINDINGS, pad(), null).pressed
    const { tapped } = padTaps(DEFAULT_BINDINGS, pad(0, 2, 8, 12), before)
    expect([...tapped].sort()).toEqual(['boost', 'item', 'reset', 'throttle'])
  })

  it('a press and release between two drawn frames is still a boost at the next step', () => {
    // Read every frame: released, pressed (a frame the pacer left), released again (the drawn frame)
    let before: ReadonlySet<TapAction> | null = null
    let boostTapped = false
    for (const reading of [pad(), pad(2), pad()]) {
      const read = padTaps(DEFAULT_BINDINGS, reading, before)
      before = read.pressed
      if (read.tapped.includes('boost')) boostTapped = true
    }
    // The drawn frame's own reading has the button up: only the tap remembers it
    expect(readInput(DEFAULT_BINDINGS, { held: new Set(), pad: pad() }).boost).toBe(false)
    expect(readInput(DEFAULT_BINDINGS, { held: new Set(), pad: pad(), boostTapped }).boost).toBe(true)
  })
})
