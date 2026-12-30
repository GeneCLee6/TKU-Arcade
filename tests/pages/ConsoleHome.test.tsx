import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { initLanguage } from '../../src/i18n/t.ts'
import { MemoryRouter } from '../../src/lib/router.tsx'
import ConsoleHome from '../../src/pages/ConsoleHome.tsx'
import { LOBBY_GAMES } from '../../shared/games/lobby.ts'

// 2026-12-30 [prototype]: the console lobby's keys and buttons (the wide screen's, src/pages/ConsoleHome.tsx)
beforeAll(async () => {
  await initLanguage()
  Element.prototype.scrollIntoView = () => {}
})
afterEach(cleanup)

function renderConsole(onNewRoom = vi.fn(), paused: readonly string[] = []) {
  render(
    <MemoryRouter initialEntries={['/']}>
      <ConsoleHome
        creating={false}
        paused={paused}
        listPublicly={false}
        onListPublicly={() => {}}
        onNewRoom={onNewRoom}
        accountName={null}
        nickname={null}
        onChangeNickname={() => {}}
        joinKey={0}
      />
    </MemoryRouter>,
  )
  return onNewRoom
}

const item = (id: string) =>
  screen.getByRole('navigation', { name: 'Games' }).querySelector<HTMLElement>(`[data-console-game="${id}"]`)!
const chosen = () => screen.getByRole('navigation', { name: 'Games' }).querySelector('[aria-current]')

describe('the console lobby', () => {
  it('the arrow keys choose a game; Enter on it opens its room, a click only chooses', () => {
    const onNewRoom = renderConsole()
    const [first, second] = LOBBY_GAMES
    expect(chosen()?.getAttribute('data-console-game')).toBe(first?.id)
    fireEvent.keyDown(document.body, { key: 'ArrowDown' })
    expect(chosen()?.getAttribute('data-console-game')).toBe(second?.id)
    // Round from the first to the last
    fireEvent.keyDown(document.body, { key: 'ArrowUp' })
    fireEvent.keyDown(document.body, { key: 'ArrowUp' })
    expect(chosen()?.getAttribute('data-console-game')).toBe(LOBBY_GAMES.at(-1)?.id)
    fireEvent.click(item('holdem'))
    expect(onNewRoom).not.toHaveBeenCalled()
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe("Texas Hold'em")
    fireEvent.keyDown(chosen()!, { key: 'Enter' })
    expect(onNewRoom).toHaveBeenCalledWith('holdem')
  })

  it('the stage: New room, Play the computer with a table of computer players, how to play', () => {
    const onNewRoom = renderConsole()
    fireEvent.click(item('holdem'))
    fireEvent.click(screen.getByRole('button', { name: 'New room' }))
    expect(onNewRoom).toHaveBeenLastCalledWith('holdem')
    fireEvent.click(screen.getByRole('button', { name: 'Play the computer' }))
    expect(onNewRoom).toHaveBeenLastCalledWith('holdem', expect.objectContaining({ count: expect.any(Number) }))
    expect(screen.getByRole('link', { name: "How to play Texas Hold'em" }).getAttribute('href')).toBe('/games/holdem/rules')
  })

  it('the listing is a switch, its hint on the hint bar', () => {
    const onListPublicly = vi.fn()
    render(
      <MemoryRouter initialEntries={['/']}>
        <ConsoleHome
          creating={false}
          paused={[]}
          listPublicly={false}
          onListPublicly={onListPublicly}
          onNewRoom={() => {}}
          accountName={null}
          nickname={null}
          onChangeNickname={() => {}}
          joinKey={0}
        />
      </MemoryRouter>,
    )
    const listed = screen.getByRole('switch', { name: /Public room/ })
    expect(listed.getAttribute('aria-checked')).toBe('false')
    expect(listed.textContent).toContain('Not listed')
    expect(document.getElementById('console-listed-hint')?.textContent).toBe(
      'Not listed: only people with the link can come in',
    )
    fireEvent.click(listed)
    expect(onListPublicly).toHaveBeenLastCalledWith(true)
    fireEvent.keyDown(listed, { key: 'ArrowRight' })
    expect(onListPublicly).toHaveBeenCalledTimes(2)
  })

  it('a paused game cannot be opened', () => {
    const onNewRoom = renderConsole(vi.fn(), ['holdem'])
    fireEvent.click(item('holdem'))
    expect(screen.getByRole('button', { name: 'New room' }).hasAttribute('disabled')).toBe(true)
    fireEvent.keyDown(chosen()!, { key: 'Enter' })
    expect(onNewRoom).not.toHaveBeenCalled()
  })

  it('the other panels are tabs, and Esc comes back', () => {
    renderConsole()
    const tabs = screen.getByRole('tablist')
    fireEvent.click(within(tabs).getByRole('tab', { name: 'Join a room' }))
    expect(screen.getByRole('button', { name: 'Join' })).toBeTruthy()
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(screen.getByRole('button', { name: 'New room' })).toBeTruthy()
  })

  it('Enter from the page itself opens nothing; up and down on another tab leave it be', () => {
    const onNewRoom = renderConsole()
    fireEvent.keyDown(document.body, { key: 'Enter' })
    expect(onNewRoom).not.toHaveBeenCalled()
    const first = chosen()?.getAttribute('data-console-game')
    fireEvent.click(within(screen.getByRole('tablist')).getByRole('tab', { name: 'Public rooms' }))
    fireEvent.keyDown(document.body, { key: 'ArrowDown' })
    expect(chosen()?.getAttribute('data-console-game')).toBe(first)
    expect(screen.getByRole('tab', { name: 'Public rooms' }).getAttribute('aria-selected')).toBe('true')
  })

  it('Join a room puts the focus in the number box; Esc is the page\'s, not the top bar\'s', async () => {
    renderConsole()
    fireEvent.click(screen.getByRole('button', { name: 'Join a room' }))
    await new Promise((done) => requestAnimationFrame(() => done(null)))
    expect(document.activeElement?.tagName).toBe('INPUT')
    const outside = document.createElement('button')
    document.body.append(outside)
    fireEvent.keyDown(outside, { key: 'Escape' })
    expect(screen.getByRole('tab', { name: 'Join a room' }).getAttribute('aria-selected')).toBe('true')
    outside.remove()
  })

  it('a screen reader hears the players as words', () => {
    renderConsole()
    const holdem = item('holdem')
    const meta = LOBBY_GAMES.find((one) => one.id === 'holdem')!.meta
    expect(holdem.textContent).toContain(`${meta.minPlayers} to ${meta.maxPlayers} players`)
  })
})
