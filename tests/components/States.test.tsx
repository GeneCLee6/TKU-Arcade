import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { BackButton, ButtonAnchor, ButtonLink } from '../../src/components/ButtonLink.tsx'
import { IconButton, ICONS } from '../../src/components/IconButton.tsx'
import { EmptyState } from '../../src/components/EmptyState.tsx'
import { LoadingState, ProblemState } from '../../src/components/States.tsx'
import { MemoryRouter } from '../../src/lib/router.tsx'

// 2026-12-29 (owner: "links that are a line of text"): the site's look for links that are actions,
// picture-only buttons, and the empty, loading and problem panels

describe('ButtonLink and BackButton', () => {
  it('are links, named by their words', () => {
    render(
      <MemoryRouter initialEntries={["/r/abc"]}>
        <ButtonLink to="/games/holdem/rules" $variant="secondary">How to play</ButtonLink>
        <BackButton to="/" compact>Back to the lobby</BackButton>
        <ButtonAnchor href="/auth/sign-in">Sign in</ButtonAnchor>
      </MemoryRouter>,
    )
    expect(screen.getByRole('link', { name: 'How to play' })).toHaveAttribute('href', '/games/holdem/rules')
    // The arrow is only a picture: the name is the words, also where only the arrow shows
    expect(screen.getByRole('link', { name: 'Back to the lobby' })).toHaveAttribute('href', '/')
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/auth/sign-in')
  })

  it('a click runs its handler (leaving the room on the way)', () => {
    const leave = vi.fn()
    render(
      <MemoryRouter initialEntries={["/r/abc"]}>
        <BackButton to="/" onClick={leave}>Back to the lobby</BackButton>
      </MemoryRouter>,
    )
    fireEvent.click(screen.getByRole('link', { name: 'Back to the lobby' }))
    expect(leave).toHaveBeenCalledOnce()
  })

  // #323's review: Ctrl, Cmd or Shift opens the lobby in another tab; this tab stays in the room
  it('a modified click leaves it to the browser and does not leave the room', () => {
    const leave = vi.fn()
    render(
      <MemoryRouter initialEntries={["/r/abc"]}>
        <BackButton to="/" onClick={leave}>Back to the lobby</BackButton>
      </MemoryRouter>,
    )
    const link = screen.getByRole('link', { name: 'Back to the lobby' })
    for (const modifier of ['ctrlKey', 'metaKey', 'shiftKey'] as const) {
      // true: not prevented, the browser opens it where it opens such a click
      expect(fireEvent.click(link, { [modifier]: true })).toBe(true)
    }
    expect(leave).not.toHaveBeenCalled()
  })
})

describe('IconButton', () => {
  it('is a button named by its label, the label its tooltip too', () => {
    const close = vi.fn()
    render(<IconButton label="Close" d={ICONS.close} onClick={close} />)
    const button = screen.getByRole('button', { name: 'Close' })
    expect(button).toHaveAttribute('title', 'Close')
    expect(button).toHaveAttribute('type', 'button')
    fireEvent.click(button)
    expect(close).toHaveBeenCalledOnce()
  })
})

describe('the state panels', () => {
  it('loading is a status, as a panel or a line', () => {
    const { rerender } = render(<LoadingState label="Loading…" />)
    expect(screen.getByRole('status')).toHaveTextContent('Loading…')
    rerender(<LoadingState inline label="Loading…" />)
    expect(screen.getByRole('status')).toHaveTextContent('Loading…')
  })

  it('a problem has its heading and its ways on; an alert when it happened while here', () => {
    render(
      <ProblemState alert level={2} title="This room is full." actions={<button type="button">Try again</button>} />,
    )
    expect(screen.getByRole('heading', { level: 2, name: 'This room is full.' })).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('This room is full.')
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })

  it('a missing page is a first heading and no alert', () => {
    render(<ProblemState title="Page not found" message="There's nothing at this address." />)
    expect(screen.getByRole('heading', { level: 1, name: 'Page not found' })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByText("There's nothing at this address.")).toBeInTheDocument()
  })

  it('empty says so, a status only where asked', () => {
    const { rerender } = render(<EmptyState message="No public rooms are waiting right now." />)
    expect(screen.getByText('No public rooms are waiting right now.')).toBeInTheDocument()
    expect(screen.queryByRole('status')).toBeNull()
    rerender(<EmptyState status icon="lost" message="Couldn't load the public rooms." />)
    expect(screen.getByRole('status')).toHaveTextContent("Couldn't load the public rooms.")
  })
})
