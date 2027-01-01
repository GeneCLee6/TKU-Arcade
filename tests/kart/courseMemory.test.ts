import { afterEach, describe, expect, it, vi } from 'vitest'
import { addressAfterChoice, rememberedTrack, rememberTrack } from '../../src/kart/menu/courseMemory.ts'

// 2027-01-01: the main menu's track, kept for the session rather than as `?track=` in the address
// (src/kart/menu/courseMemory.ts), which is a link's and drives at once without the menu
afterEach(() => {
  sessionStorage.clear()
  vi.restoreAllMocks()
})

describe('the menu’s track', () => {
  it('is kept for the session, and forgotten for the default', () => {
    expect(rememberedTrack()).toBeNull()
    rememberTrack('harbour')
    expect(rememberedTrack()).toBe('harbour')
    rememberTrack(null)
    expect(rememberedTrack()).toBeNull()
  })

  it('takes a link’s ?track= out of the address, and leaves the rest', () => {
    const url = addressAfterChoice('https://example.test/kart?track=riverside&fps=1#x')
    expect(url.searchParams.has('track')).toBe(false)
    expect(url.searchParams.get('fps')).toBe('1')
    expect(url.hash).toBe('#x')
    expect(addressAfterChoice('https://example.test/kart').search).toBe('')
  })

  it('without storage, neither fails', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    expect(() => rememberTrack('harbour')).not.toThrow()
    expect(rememberedTrack()).toBeNull()
  })
})
