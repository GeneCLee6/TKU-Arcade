// 2026-12-22: the host's rematch waits for anyone seated who is offline (the room refuses it with
// `seat_offline`), and says whom it waits for
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { HostEndedActions } from '../../src/components/HostControls.tsx'
import { initLanguage } from '../../src/i18n/t.ts'

beforeEach(() => {
  localStorage.clear()
  initLanguage()
})

const actions = (offline: string[], seated = 3) => {
  const onRematch = vi.fn()
  render(
    <HostEndedActions
      seated={seated}
      minPlayers={2}
      offline={offline}
      onRematch={onRematch}
      onReopen={vi.fn()}
      onDissolve={vi.fn()}
    />,
  )
  return { onRematch, button: screen.getByRole('button', { name: 'Rematch' }) }
}

describe('HostEndedActions', () => {
  it('offers the rematch while everyone seated is online', () => {
    const { onRematch, button } = actions([])
    expect(button).toBeEnabled()
    fireEvent.click(button)
    expect(onRematch).toHaveBeenCalledOnce()
  })

  it('waits for whoever seated is offline, and names them', () => {
    const { button } = actions(['Ou', 'Li'])
    expect(button).toBeDisabled()
    expect(button).toHaveAccessibleDescription(/Waiting for Ou and Li to reconnect/)
  })

  it('says it needs more players first, when too few are seated', () => {
    const { button } = actions(['Ou'], 1)
    expect(button).toHaveAccessibleDescription('Need at least 2 seated players to start')
  })
})
