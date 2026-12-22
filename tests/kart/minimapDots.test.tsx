import { act, render } from '@testing-library/react'
import { createRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { KART_MESSAGES } from '../../shared/kart/i18n.ts'
import { raceTrack } from '../../shared/kart/tracks/registry.ts'
import { registerMessages, translate } from '../../src/i18n/t.ts'
import { Minimap, type MinimapHandle } from '../../src/kart/Minimap.tsx'
import { color } from '../../src/styles/tokens.ts'

// 2026-12-22 (docs/KART-PERF.md §52): the minimap's dots are drawn on a canvas, which takes no CSS
// variable (given one it keeps the last colour: every team's dots came out the same). They are drawn
// in the page's own colours, again when the theme changes, and a dot no longer listed is taken off

registerMessages(KART_MESSAGES)
const en = (key: string, params?: Record<string, string | number>) =>
  translate('en', key as `kart.${string}`, params)
const riverside = raceTrack('riverside')!

// The page's colours by theme, as the browser would work them out
const themes: Record<string, Record<string, string>> = {
  dark: { [color.teamRed]: 'rgb(239, 68, 68)', [color.teamBlue]: 'rgb(59, 130, 246)', [color.text]: 'rgb(243, 244, 246)' },
  light: { [color.teamRed]: 'rgb(185, 28, 28)', [color.teamBlue]: 'rgb(29, 78, 216)', [color.text]: 'rgb(17, 24, 39)' },
}

// Each dot drawn: its colour as the canvas took it (a canvas ignores what it cannot read)
let fills: string[] = []
beforeEach(() => {
  fills = []
  const real = window.getComputedStyle.bind(window)
  vi.spyOn(window, 'getComputedStyle').mockImplementation((element: Element) => {
    const asked = (element as HTMLElement).style?.color
    const theme = document.documentElement.dataset.theme ?? 'dark'
    const known = asked ? themes[theme]![asked] : undefined
    return known ? ({ color: known } as CSSStyleDeclaration) : real(element)
  })
  let fillStyle = '#000000'
  const context = {
    setTransform() {},
    clearRect() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    closePath() {},
    stroke() {},
    translate() {},
    rotate() {},
    arc() {},
    fill() {
      fills.push(fillStyle)
    },
    set fillStyle(value: string) {
      if (value.startsWith('#') || value.startsWith('rgb')) fillStyle = value
    },
    get fillStyle() {
      return fillStyle
    },
  }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () => context as unknown as CanvasRenderingContext2D,
  )
  // The canvas's box: 100 CSS pixels square
  vi.stubGlobal(
    'ResizeObserver',
    class {
      readonly callback: ResizeObserverCallback
      constructor(callback: ResizeObserverCallback) {
        this.callback = callback
      }
      observe() {
        this.callback([{ contentRect: { width: 100, height: 100 } } as ResizeObserverEntry], this as never)
      }
      disconnect() {}
    },
  )
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  delete document.documentElement.dataset.theme
})

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 60)))

describe('the minimap and the other karts', () => {
  it("draws each team's dots in the team's colour, and again in a new theme's", async () => {
    const map = createRef<MinimapHandle>()
    render(
      <Minimap
        ref={map}
        t={en}
        road={riverside.road}
        gates={riverside.gates}
        dots={[
          { seat: 1, fill: color.teamRed },
          { seat: 2, fill: color.teamBlue },
        ]}
      />,
    )
    map.current!.others!([
      { seat: 1, x: 0, z: 0 },
      { seat: 2, x: 30, z: 30 },
    ])
    await settle()
    expect(fills.slice(-2)).toEqual([themes.dark![color.teamRed], themes.dark![color.teamBlue]])
    // Light: drawn again at once in the light theme's colours
    fills = []
    document.documentElement.dataset.theme = 'light'
    await settle()
    expect(fills.slice(-2)).toEqual([themes.light![color.teamRed], themes.light![color.teamBlue]])
  })

  it('takes off the dots no longer listed, and those of karts gone from the race', async () => {
    const map = createRef<MinimapHandle>()
    const dots = [
      { seat: 1, fill: color.text },
      { seat: 2, fill: color.text },
      { seat: 3, fill: color.text },
    ]
    const { rerender } = render(<Minimap ref={map} t={en} road={riverside.road} gates={riverside.gates} dots={dots} />)
    const all = [
      { seat: 1, x: 0, z: 0 },
      { seat: 2, x: 30, z: 30 },
      { seat: 3, x: 60, z: 0 },
    ]
    map.current!.others!(all)
    await settle()
    // (Each draw fills the car's arrow too)
    let x = 0
    const dotsDrawn = async () => {
      fills = []
      x += 10
      map.current!.place(x, 1, 0, 0)
      await settle()
      return fills.length - 1
    }
    expect(await dotsDrawn()).toBe(3)
    // Seat 3 left the race (no longer among the others)
    map.current!.others!(all.slice(0, 2))
    await settle()
    expect(await dotsDrawn()).toBe(2)
    // The broadcast's map turned off: no dots listed
    rerender(<Minimap ref={map} t={en} road={riverside.road} gates={riverside.gates} />)
    map.current!.others!(all)
    await settle()
    expect(await dotsDrawn()).toBe(0)
  })

  // 2026-12-23 (docs/KART-PERF.md §62): a render with the same dots keeps the handle (a new one draws
  // everything again and forgets what it last drew)
  it('keeps its handle while the dots are the same list, or none', () => {
    const map = createRef<MinimapHandle>()
    const dots = [{ seat: 1, fill: color.text }]
    const { rerender } = render(<Minimap ref={map} t={en} road={riverside.road} gates={riverside.gates} dots={dots} />)
    const first = map.current
    rerender(<Minimap ref={map} t={en} road={riverside.road} gates={riverside.gates} dots={dots} />)
    expect(map.current).toBe(first)
    rerender(<Minimap ref={map} t={en} road={riverside.road} gates={riverside.gates} dots={[...dots]} />)
    expect(map.current).not.toBe(first)
    // None given: the same empty list each render
    rerender(<Minimap ref={map} t={en} road={riverside.road} gates={riverside.gates} />)
    const bare = map.current
    rerender(<Minimap ref={map} t={en} road={riverside.road} gates={riverside.gates} />)
    expect(map.current).toBe(bare)
  })
})
