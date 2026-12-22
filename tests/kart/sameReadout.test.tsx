// 2026-12-23 (docs/KART-PERF.md §62): the broadcast's readout, taken five times a second, kept when
// what the overlay shows of it is the same, so that the spectator's or replay's page does not draw
import { act, render } from '@testing-library/react'
import { useEffect, useState } from 'react'
import { describe, expect, it } from 'vitest'
import type { BroadcastReadout } from '../../src/kart/watch/broadcast/broadcastRun.ts'
import { keepSame, sameReadout } from '../../src/kart/watch/broadcast/sameReadout.ts'

const readout = (over: Partial<BroadcastReadout> = {}): BroadcastReadout => ({
  seat: 1,
  shot: 'chase',
  reason: 'battle',
  cuts: 3,
  speed: 120,
  rows: [
    { seat: 0, place: 1, gap: null, lap: 2, finishMs: null, out: false },
    { seat: 1, place: 2, gap: 0.4121, lap: 2, finishMs: null, out: false },
  ],
  captions: [{ id: 4, caption: { kind: 'finalLap', seat: 0 } }],
  ...over,
})
const withGap = (value: number) => readout({ rows: [readout().rows[0]!, { ...readout().rows[1]!, gap: value }] })

describe('the same readout', () => {
  it('is what shows the same, a new object or not', () => {
    expect(sameReadout(readout(), readout())).toBe(true)
    // A gap as it is written: to the millisecond
    expect(sameReadout(readout(), withGap(0.41249))).toBe(true)
    expect(sameReadout(readout(), withGap(0.4131))).toBe(false)
    expect(sameReadout(readout(), readout({ speed: 121 }))).toBe(false)
    expect(sameReadout(readout(), readout({ seat: 0 }))).toBe(false)
    expect(sameReadout(readout(), readout({ cuts: 4 }))).toBe(false)
    expect(sameReadout(readout(), readout({ captions: [] }))).toBe(false)
    expect(sameReadout(readout(), readout({ rows: readout().rows.slice(0, 1) }))).toBe(false)
    expect(sameReadout(readout(), null)).toBe(false)
    expect(sameReadout(null, null)).toBe(true)
  })

  it('draws nothing again when the next readout shows the same', () => {
    let drawn = 0
    const holder: { set(next: BroadcastReadout | null): void } = { set: () => {} }
    // What the views draw from the readout (the overlay, the page under it)
    function Overlay({ readout: shown }: { readout: BroadcastReadout | null }) {
      drawn++
      return <p>{shown?.speed}</p>
    }
    function View() {
      const [shown, setShown] = useState<BroadcastReadout | null>(null)
      useEffect(() => {
        holder.set = (next) => setShown(keepSame(next))
      })
      return <Overlay readout={shown} />
    }
    render(<View />)
    act(() => holder.set(readout()))
    const before = drawn
    act(() => holder.set(readout()))
    act(() => holder.set(withGap(0.41201)))
    expect(drawn).toBe(before)
    act(() => holder.set(readout({ speed: 130 })))
    expect(drawn).toBe(before + 1)
  })
})
