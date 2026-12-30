// 2026-12-30 (docs/KART-PERF.md §82.5): the touch buttons' settings open, then a key or a gamepad
// takes over: the buttons and their panel go, and the race is as ever again (it stayed at 15 fps)
import { act, fireEvent, render, screen } from '@testing-library/react'
import { useEffect, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TouchControls } from '../../src/kart/touch/TouchControls.tsx'
import { useTouchControls, type TouchControlsState } from '../../src/kart/touch/useTouchControls.ts'
import { useMenuPace } from '../../src/kart/useMenuPace.ts'

const t = (key: string) => key

describe('the touch buttons’ settings and the race’s pace', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('open, then another device: no panel any more, the pace as ever', () => {
    const seen: { touch?: TouchControlsState; pace?: () => string } = {}
    function Page() {
      const touch = useTouchControls()
      const [panel, setPanel] = useState(false)
      const { pace } = useMenuPace(panel ? 'panel' : 'plain', { get: () => ({ speed: 0 }) })
      useEffect(() => {
        seen.touch = touch
        seen.pace = pace
      })
      return <TouchControls t={t as never} touch={touch} onPanel={setPanel} />
    }
    render(<Page />)
    // The first touch shows the buttons
    act(() => void window.dispatchEvent(Object.assign(new Event('pointerdown'), { pointerType: 'touch' })))
    expect(seen.pace!()).toBe('full')
    fireEvent.click(screen.getByTestId('kart-touch-settings'))
    expect(seen.pace!()).toBe('low')
    // A driving key: the race loop tells the source, which hides the buttons
    act(() => seen.touch!.source.otherDevice())
    expect(screen.queryByTestId('kart-touch-settings')).toBeNull()
    expect(seen.pace!()).toBe('full')
  })

})
