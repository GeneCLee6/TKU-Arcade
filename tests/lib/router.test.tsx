import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  BrowserRouter,
  goTo,
  Link,
  MemoryRouter,
  Route,
  Routes,
  useLeaveGuard,
  type LeaveGuard,
} from '../../src/lib/router.tsx'
import {
  matchPath,
  parsePath,
  useLocation,
  useNavigate,
  useParams,
} from '../../src/lib/useRouter.ts'

afterEach(() => {
  cleanup()
  window.history.replaceState(null, '', '/')
})

function Where() {
  const { pathname, search, hash } = useLocation()
  return <output data-testid="where">{pathname + search + hash}</output>
}

function Room() {
  const { id } = useParams()
  return <output data-testid="room">{id}</output>
}

const routes = (
  <Routes>
    <Route path="*" element={<p>Not found</p>} />
    <Route path="/" element={<Link to="/r/abc">Room</Link>} />
    <Route path="/r/:id" element={<Room />} />
    <Route path="/games/:id/rules" element={<p>Rules</p>} />
  </Routes>
)

describe('matchPath', () => {
  it('matches the way react-router does: any case, trailing slashes, one decoded segment', () => {
    expect(matchPath('/', '/')).toEqual({})
    expect(matchPath('/', '/r')).toBeNull()
    expect(matchPath('/r/:id', '/r/abc')).toEqual({ id: 'abc' })
    expect(matchPath('/r/:id', '/R/abc//')).toEqual({ id: 'abc' })
    expect(matchPath('/r/:id', '/r/a%20b')).toEqual({ id: 'a b' })
    expect(matchPath('/r/:id', '/r/%E0%A4%A')).toEqual({ id: '%E0%A4%A' })
    expect(matchPath('/r/:id', '/r')).toBeNull()
    expect(matchPath('/r/:id', '/r/abc/more')).toBeNull()
    expect(matchPath('/games/:id/rules', '/games/promotion/rules')).toEqual({ id: 'promotion' })
    expect(matchPath('/kart/spike', '/kart/spikes')).toBeNull()
  })

  it('splits a path into its parts', () => {
    expect(parsePath('/r/abc?x=1#y')).toEqual({ pathname: '/r/abc', search: '?x=1', hash: '#y' })
    expect(parsePath('?x=1')).toEqual({ pathname: '/', search: '?x=1', hash: '' })
  })
})

describe('Routes', () => {
  it('draws the matching route with its params, and `*` wherever it is listed when none matches', () => {
    render(<MemoryRouter initialEntries={['/r/xyz']}>{routes}</MemoryRouter>)
    expect(screen.getByTestId('room').textContent).toBe('xyz')
    cleanup()
    render(<MemoryRouter initialEntries={['/nowhere']}>{routes}</MemoryRouter>)
    expect(screen.getByText('Not found')).toBeTruthy()
  })
})

describe('Link and navigate', () => {
  it('a plain click goes there without a reload; a modified or middle click is left to the browser', async () => {
    render(<MemoryRouter>{routes}</MemoryRouter>)
    const link = screen.getByRole('link', { name: 'Room' })
    expect(link.getAttribute('href')).toBe('/r/abc')
    expect(fireEvent.click(link, { ctrlKey: true })).toBe(true)
    expect(fireEvent.click(link, { button: 1 })).toBe(true)
    expect(screen.queryByTestId('room')).toBeNull()
    await act(async () => {
      expect(fireEvent.click(link)).toBe(false)
    })
    expect(screen.getByTestId('room').textContent).toBe('abc')
  })

  it('moves the address bar, and follows back and forward', async () => {
    window.history.replaceState(null, '', '/')
    function Buttons() {
      const navigate = useNavigate()
      return (
        <>
          <button onClick={() => navigate('/r/abc?x=1')}>Push</button>
          <button onClick={() => navigate('/games/promotion/rules', { replace: true })}>
            Replace
          </button>
        </>
      )
    }
    render(
      <BrowserRouter>
        <Buttons />
        <Where />
      </BrowserRouter>,
    )
    const press = (name: string) =>
      act(async () => {
        fireEvent.click(screen.getByRole('button', { name }))
      })
    const length = window.history.length
    await press('Push')
    expect(window.location.pathname).toBe('/r/abc')
    expect(screen.getByTestId('where').textContent).toBe('/r/abc?x=1')
    expect(window.history.length).toBe(length + 1)

    await press('Replace')
    expect(window.history.length).toBe(length + 1)
    expect(screen.getByTestId('where').textContent).toBe('/games/promotion/rules')

    await act(async () => {
      window.history.replaceState(null, '', '/elsewhere')
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    expect(screen.getByTestId('where').textContent).toBe('/elsewhere')
  })

  it('a link to where you already are replaces the entry instead of adding one', async () => {
    window.history.replaceState(null, '', '/')
    render(
      <BrowserRouter>
        <Link to="/">Home</Link>
      </BrowserRouter>,
    )
    const length = window.history.length
    await act(async () => {
      fireEvent.click(screen.getByRole('link', { name: 'Home' }))
    })
    expect(window.history.length).toBe(length)
  })
})

// 2027-01-02: a page can hold every way off it (a table game in play asks before leaving): a link, the
// browser's Back or Forward, a part outside React (goTo); the move it is given goes past it
describe('useLeaveGuard', () => {
  function Guarded({ guard }: { guard: LeaveGuard | null }) {
    useLeaveGuard(guard)
    return (
      <>
        <p>Guarded</p>
        <Link to="/">Lobby link</Link>
        <Link to="/r/abc?x=1">Same room</Link>
      </>
    )
  }

  const page = (guard: LeaveGuard | null) => (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<p>Lobby</p>} />
        <Route path="/me" element={<p>Profile</p>} />
        <Route path="/r/:id" element={<Guarded guard={guard} />} />
      </Routes>
    </BrowserRouter>
  )

  // Back (or Forward): the browser is at the other address when it says so
  const pop = (to: string) => {
    window.history.replaceState(null, '', to)
    return act(async () => {
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
  }

  /** A guard that holds every move to another room's address and keeps what it was given */
  function holding() {
    const asked: string[] = []
    let proceed: (() => void) | null = null
    const guard: LeaveGuard = (to, move) => {
      asked.push(to)
      if (to.startsWith('/r/abc')) return false
      proceed = move
      return true
    }
    return { guard, asked, proceed: () => act(async () => proceed?.()) }
  }

  it('holds a Back, its address put back; the move it gave goes back past the guard', async () => {
    const held = holding()
    window.history.replaceState(null, '', '/r/abc')
    render(page(held.guard))
    const length = window.history.length
    await pop('/')
    expect(held.asked).toEqual(['/'])
    expect(screen.getByText('Guarded')).toBeInTheDocument()
    expect(window.location.pathname).toBe('/r/abc')
    // Put back in place of the entry it came to: one entry, not one more each time
    expect(window.history.length).toBe(length + 1)

    const back = vi.spyOn(window.history, 'back').mockImplementation(() => {})
    await held.proceed()
    expect(back).toHaveBeenCalledTimes(1)
    back.mockRestore()
    // The Back it made: not asked again
    await pop('/')
    expect(held.asked).toEqual(['/'])
    expect(await screen.findByText('Lobby')).toBeInTheDocument()
  })

  it('undoes a Back or Forward as far as it went, and makes it as far again', async () => {
    const held = holding()
    window.history.replaceState(null, '', '/r/abc')
    render(page(held.guard))
    // The entry's place, given on mount
    expect(window.history.state).toMatchObject({ at: 0 })
    const go = vi.spyOn(window.history, 'go').mockImplementation(() => {})
    const length = window.history.length
    // Two entries ahead (a Forward to there): undone two back, nothing pushed
    window.history.replaceState({ at: 2 }, '', '/me')
    await act(async () => {
      window.dispatchEvent(new PopStateEvent('popstate', { state: { at: 2 } }))
    })
    expect(held.asked).toEqual(['/me'])
    expect(go).toHaveBeenLastCalledWith(-2)
    expect(window.history.length).toBe(length)
    // The undoing arrives: nothing asked, nothing drawn
    window.history.replaceState({ at: 0 }, '', '/r/abc')
    await act(async () => {
      window.dispatchEvent(new PopStateEvent('popstate', { state: { at: 0 } }))
    })
    expect(held.asked).toEqual(['/me'])
    expect(screen.getByText('Guarded')).toBeInTheDocument()
    // Leave: two ahead again, past the guard
    await held.proceed()
    expect(go).toHaveBeenLastCalledWith(2)
    go.mockRestore()
    window.history.replaceState({ at: 2 }, '', '/me')
    await act(async () => {
      window.dispatchEvent(new PopStateEvent('popstate', { state: { at: 2 } }))
    })
    expect(held.asked).toEqual(['/me'])
    expect(await screen.findByText('Profile')).toBeInTheDocument()
  })

  it('holds a link until the move it gave is made', async () => {
    const held = holding()
    window.history.replaceState(null, '', '/r/abc')
    render(page(held.guard))
    fireEvent.click(screen.getByRole('link', { name: 'Lobby link' }))
    expect(held.asked).toEqual(['/'])
    expect(screen.getByText('Guarded')).toBeInTheDocument()
    expect(window.location.pathname).toBe('/r/abc')
    await held.proceed()
    expect(await screen.findByText('Lobby')).toBeInTheDocument()
    expect(window.location.pathname).toBe('/')
  })

  it('lets a move the guard says false to go at once', async () => {
    const held = holding()
    window.history.replaceState(null, '', '/r/abc')
    render(page(held.guard))
    fireEvent.click(screen.getByRole('link', { name: 'Same room' }))
    expect(held.asked).toEqual(['/r/abc?x=1'])
    await act(async () => {})
    expect(window.location.search).toBe('?x=1')
  })

  it('holds goTo, a move from outside the router, as a link', async () => {
    const held = holding()
    window.history.replaceState(null, '', '/r/abc')
    render(page(held.guard))
    const length = window.history.length
    act(() => goTo('/me'))
    expect(held.asked).toEqual(['/me'])
    // Nothing pushed before it is answered
    expect(window.history.length).toBe(length)
    expect(window.location.pathname).toBe('/r/abc')
    await held.proceed()
    expect(await screen.findByText('Profile')).toBeInTheDocument()
  })

  it('asks nothing without a guard', async () => {
    window.history.replaceState(null, '', '/r/abc')
    render(page(null))
    await pop('/')
    expect(await screen.findByText('Lobby')).toBeInTheDocument()
    act(() => goTo('/me'))
    expect(await screen.findByText('Profile')).toBeInTheDocument()
  })
})
