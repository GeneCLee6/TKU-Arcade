// 2027-01-02: the console's row as a switch (right on, left off) and as a slider (the replay's step:
// its value to a screen reader, Home and End)
import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import { ValueRow } from '../../src/components/console/ValueRow.tsx'

function Switch() {
  const [on, setOn] = useState(true)
  return (
    <ValueRow
      label="Share"
      aria-label="Share"
      value={on ? 'On' : 'Off'}
      checked={on}
      onStep={() => setOn(!on)}
    />
  )
}

function Step({ last }: { last: number }) {
  const [step, setStep] = useState(0)
  return (
    <ValueRow
      label="Step"
      aria-label="Step"
      value={`${step} / ${last}`}
      onStep={(by) => setStep(Math.min(last, Math.max(0, step + by)))}
      range={{ min: 0, max: last, now: step, text: `Step ${step} of ${last}`, onJump: setStep }}
    />
  )
}

describe('ValueRow', () => {
  it('as a switch: right is on and left off, a press flips it', () => {
    render(<Switch />)
    const row = screen.getByRole('switch', { name: 'Share' })
    expect(row).toHaveAttribute('aria-checked', 'true')
    fireEvent.keyDown(row, { key: 'ArrowRight' })
    expect(row).toHaveAttribute('aria-checked', 'true')
    fireEvent.keyDown(row, { key: 'ArrowLeft' })
    expect(row).toHaveAttribute('aria-checked', 'false')
    fireEvent.keyDown(row, { key: 'ArrowLeft' })
    expect(row).toHaveAttribute('aria-checked', 'false')
    fireEvent.click(row)
    expect(row).toHaveAttribute('aria-checked', 'true')
  })

  it('as a slider: its value and ends, the arrows, Home and End', () => {
    render(<Step last={12} />)
    const row = screen.getByRole('slider', { name: 'Step' })
    expect(row.tagName).toBe('DIV')
    expect(row).toHaveAttribute('tabindex', '0')
    expect(row).toHaveAttribute('aria-valuemin', '0')
    expect(row).toHaveAttribute('aria-valuemax', '12')
    expect(row).toHaveAttribute('aria-valuenow', '0')
    expect(row).toHaveAttribute('aria-valuetext', 'Step 0 of 12')
    fireEvent.keyDown(row, { key: 'ArrowRight' })
    fireEvent.keyDown(row, { key: 'ArrowUp' })
    expect(row).toHaveAttribute('aria-valuenow', '2')
    fireEvent.keyDown(row, { key: 'ArrowDown' })
    expect(row).toHaveAttribute('aria-valuenow', '1')
    fireEvent.keyDown(row, { key: 'End' })
    expect(row).toHaveAttribute('aria-valuenow', '12')
    expect(row).toHaveAttribute('aria-valuetext', 'Step 12 of 12')
    fireEvent.keyDown(row, { key: 'Home' })
    expect(row).toHaveAttribute('aria-valuenow', '0')
    fireEvent.click(row)
    expect(row).toHaveAttribute('aria-valuenow', '1')
  })
})
