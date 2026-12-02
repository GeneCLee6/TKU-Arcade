import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  isSoundOn,
  playCue,
  resetSoundForTest,
  setSoundOn,
  unlockSound,
  type SoundCue,
} from '../../src/lib/sound.ts'

let oscillators: number
let contexts: number
let resumed: number
let state: AudioContextState

class FakeAudioContext {
  constructor() {
    contexts++
  }
  currentTime = 0
  destination = {}
  get state() {
    return state
  }
  resume() {
    resumed++
    return Promise.resolve()
  }
  createOscillator() {
    oscillators++
    return {
      type: 'sine',
      frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    }
  }
  createGain() {
    return {
      gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
      connect: vi.fn(),
    }
  }
}

beforeEach(() => {
  oscillators = 0
  contexts = 0
  resumed = 0
  state = 'running'
  localStorage.clear()
  resetSoundForTest()
  vi.stubGlobal('AudioContext', FakeAudioContext)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

/**
 * A gesture, then the frame after it: the context is made once that frame is painted (lib/audio.ts).
 * (2026-12-01: until it is made, not a fixed 50 ms, which a busy machine's frame outlasted)
 */
async function unlocked(): Promise<void> {
  unlockSound()
  await vi.waitFor(() => expect(contexts).toBeGreaterThan(0))
}

describe('sound', () => {
  it('stays silent until a gesture has unlocked it', async () => {
    playCue('land')
    expect(oscillators).toBe(0)
    unlockSound()
    // Not inside the gesture itself: that would hold up its frame
    playCue('land')
    expect(oscillators).toBe(0)
    await unlocked()
    playCue('land')
    expect(oscillators).toBe(1)
  })

  it.each<SoundCue>(['roll', 'move', 'land', 'demote', 'turn', 'win'])(
    'can play %s without a sound file',
    async (cue) => {
      await unlocked()
      playCue(cue)
      expect(oscillators).toBeGreaterThan(0)
    },
  )

  it('is on by default; muting silences it and is remembered', async () => {
    expect(isSoundOn()).toBe(true)
    await unlocked()
    setSoundOn(false)
    expect(isSoundOn()).toBe(false)
    playCue('land')
    expect(oscillators).toBe(0)
    expect(localStorage.getItem('tku-arcade.sound')).toBe('off')

    setSoundOn(true)
    playCue('land')
    expect(oscillators).toBe(1)
  })

  it('wakes a context the browser has suspended, and is silent until it wakes', async () => {
    state = 'suspended'
    await unlocked()
    unlockSound()
    expect(resumed).toBe(1)
    playCue('land')
    expect(oscillators).toBe(0)
  })

  it('does nothing in a browser with no WebAudio', () => {
    vi.stubGlobal('AudioContext', undefined)
    expect(() => {
      unlockSound()
      playCue('land')
    }).not.toThrow()
  })
})
