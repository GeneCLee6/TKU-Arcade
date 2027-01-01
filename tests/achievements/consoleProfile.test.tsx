import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetEngine } from '../../src/achievements/engine.ts'
import { ProfilePage } from '../../src/achievements/ProfilePage.tsx'
import { MemoryRouter } from '../../src/lib/router.tsx'

// 2027-01-01: /me as the console's screen (src/achievements/ConsoleProfile.tsx): left and right step
// through the categories, and the focus goes with them to the category shown
vi.mock('../../src/achievements/popupsRoot.tsx', () => ({ mountPopups: vi.fn() }))
vi.mock('../../src/components/console/useConsoleScreen.ts', () => ({
  useConsoleScreen: () => true,
  isConsoleScreen: () => true,
}))

beforeEach(() => {
  localStorage.clear()
  resetEngine()
})
afterEach(() => {
  cleanup()
  localStorage.clear()
})

const filter = (name: string) => screen.getByRole('button', { name })

describe('the console profile', () => {
  it('left and right change the category, and the focus follows to its button', () => {
    render(
      <MemoryRouter initialEntries={['/me']}>
        <ProfilePage />
      </MemoryRouter>,
    )
    expect(screen.getByTestId('console-profile')).toBeInTheDocument()
    filter('All').focus()
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' })
    expect(filter('Kart')).toHaveAttribute('aria-pressed', 'true')
    expect(filter('Kart')).toHaveFocus()
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' })
    expect(filter('Board games')).toHaveAttribute('aria-pressed', 'true')
    expect(filter('Board games')).toHaveFocus()
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' })
    expect(filter('Kart')).toHaveFocus()
    // From the page itself too
    filter('Kart').blur()
    fireEvent.keyDown(document.body, { key: 'ArrowLeft' })
    expect(filter('All')).toHaveAttribute('aria-pressed', 'true')
    expect(filter('All')).toHaveFocus()
  })
})
