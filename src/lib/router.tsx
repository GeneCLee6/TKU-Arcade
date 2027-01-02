// The site's router: the few pieces of react-router-dom it used (BrowserRouter, Routes, Route, Link,
// and MemoryRouter for tests; the hooks are in useRouter.ts), with the same behaviour for how they
// are used here. react-router-dom cost about 12 kB gzip of every first load (D4, docs/NEXT.md);
// this is well under 1 kB. What it does the same way as react-router-dom 7:
//
// - a path matches without regard to case and with any number of trailing slashes; `:name` takes
//   one segment, decoded; `*` is the fallback whatever its place among the routes;
// - a navigation updates in a transition, so a lazy page keeps the old one on screen while it loads
//   instead of flashing the Suspense fallback;
// - a link handles only a plain left click without a target, and a link to where you are replaces
//   the history entry instead of adding one.
import {
  Children,
  isValidElement,
  startTransition,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  type AnchorHTMLAttributes,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
  type Ref,
} from 'react'
import {
  createPath,
  matchPath,
  ParamsContext,
  parsePath,
  RouterContext,
  useLocation,
  useRouter,
  type Location,
  type Navigate,
} from './useRouter.ts'

const readWindow = (): Location => {
  const { pathname, search, hash } = window.location
  return { pathname, search, hash }
}

// 2027-01-02: a page that holds every way off it (useLeaveGuard: a table game in play asks before
// leaving). The router asks the guard before it moves anywhere: a link or `navigate`, the browser's
// Back or Forward, and a part outside React asking for an address (`goTo`). The guard gets where to
// and the move itself; true holds the move (a Back or Forward has its address put back) for the page
// to ask its person and then make it, or not. The move it is given goes past the guard. Here and not
// in the page: a page's own `popstate` listener comes after this router's, whose move to the address
// before would already be on its way
export type LeaveGuard = (to: string, proceed: () => void) => boolean

let leaveGuard: LeaveGuard | null = null
// The address shown, for a Back or Forward held where the entries have no place (below)
let shown = ''
// A Back or Forward made by a move the guard was given: not asked again
let passPop = false
// The undoing of a held Back or Forward, on its way: nothing to do when it comes
let undoing = false
/**
 * Each entry this router makes has its place in the tab's history (`history.state.at`), so that a
 * Back or Forward is known by how far it went: held, it is undone as far the other way, and the
 * entries ahead and behind stay as they were; made after all, it goes as far again. An entry without
 * a place (made before this code, or by the browser) is held the old way: the address pushed back,
 * which drops what was ahead, and the move a Back to the entry it came to
 */
let at: number | null = null
const placeOf = (state: unknown): number | null => {
  const place = (state as { at?: unknown } | null)?.at
  return typeof place === 'number' ? place : null
}
const stateAt = (place: number | null) => ({
  ...(window.history.state as object | null),
  at: place,
})
// BrowserRouter's navigate, for goTo
let routerNavigate: Navigate | null = null

/** While `guard` is given, every move off the page asks it first (LeaveGuard) */
export function useLeaveGuard(guard: LeaveGuard | null): void {
  useEffect(() => {
    if (!guard) return
    leaveGuard = guard
    return () => {
      if (leaveGuard === guard) leaveGuard = null
    }
  }, [guard])
}

/**
 * To an address through the site's router, from a part outside its React tree (the achievement
 * badge's own root): a link's move, held by a guard as one is. Without a router, a page load
 */
export function goTo(to: string): void {
  if (routerNavigate) routerNavigate(to)
  else window.location.assign(to)
}

/** `navigate` asking the guard first, if any */
const guarded =
  (move: Navigate): Navigate =>
  (to, options) => {
    if (leaveGuard?.(to, () => move(to, options))) return
    move(to, options)
  }

/** The address bar's router */
export function BrowserRouter({ children }: { children?: ReactNode }) {
  const [location, setLocation] = useState(readWindow)
  shown = createPath(location)

  useLayoutEffect(() => {
    // This entry's place: kept from before a reload, or the first
    at = placeOf(window.history.state)
    if (at === null) {
      at = 0
      window.history.replaceState(stateAt(at), '')
    }
    const onPop = (event: PopStateEvent) => {
      if (undoing) {
        undoing = false
        at = placeOf(event.state) ?? at
        return
      }
      const to = placeOf(event.state)
      const from = at
      const by = to !== null && from !== null ? to - from : null
      const held =
        !passPop &&
        leaveGuard?.(createPath(readWindow()), () => {
          passPop = true
          if (by !== null && by !== 0) window.history.go(by)
          // Pushed back in place of the entry it came to, which is behind it now
          else window.history.back()
        })
      passPop = false
      if (held) {
        if (by !== null && by !== 0) {
          undoing = true
          return window.history.go(-by)
        }
        at = (from ?? 0) + 1
        return window.history.pushState(stateAt(at), '', shown)
      }
      at = to
      startTransition(() => setLocation(readWindow()))
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  const navigate = useMemo(
    () =>
      guarded((to, options) => {
        try {
          if (options?.replace) window.history.replaceState(stateAt(at), '', to)
          else {
            const next = at === null ? null : at + 1
            window.history.pushState(stateAt(next), '', to)
            at = next
          }
        } catch {
          // Safari limits how many entries a page may push; the browser can still go there itself
          window.location.assign(to)
          return
        }
        startTransition(() => setLocation(readWindow()))
      }),
    [],
  )
  useLayoutEffect(() => {
    routerNavigate = navigate
    return () => {
      if (routerNavigate === navigate) routerNavigate = null
    }
  }, [navigate])

  const value = useMemo(() => ({ location, navigate }), [location, navigate])
  return <RouterContext value={value}>{children}</RouterContext>
}

/** A router with its history in memory, for tests */
export function MemoryRouter({
  initialEntries = ['/'],
  children,
}: {
  initialEntries?: readonly string[]
  children?: ReactNode
}) {
  const [history, setHistory] = useState(() => ({
    entries: initialEntries.length > 0 ? [...initialEntries] : ['/'],
    index: Math.max(initialEntries.length - 1, 0),
  }))

  const navigate = useMemo(
    () =>
      guarded((to, options) => {
        startTransition(() =>
          setHistory(({ entries, index }) =>
            options?.replace
              ? { entries: entries.map((entry, at) => (at === index ? to : entry)), index }
              : { entries: [...entries.slice(0, index + 1), to], index: index + 1 },
          ),
        )
      }),
    [],
  )

  const path = history.entries[history.index] ?? '/'
  const location = useMemo(() => parsePath(path), [path])
  const value = useMemo(() => ({ location, navigate }), [location, navigate])
  return <RouterContext value={value}>{children}</RouterContext>
}

interface RouteProps {
  path: string
  element: ReactNode
}

/** One route of `Routes`; it draws nothing itself */
export function Route(_props: RouteProps): null {
  return null
}

/** Draws the first route whose path matches the address, or the `*` route if none does */
export function Routes({ children }: { children?: ReactNode }) {
  const { pathname } = useLocation()
  const routes = Children.toArray(children).filter(
    (child): child is ReactElement<RouteProps> => isValidElement(child) && child.type === Route,
  )
  let element: ReactNode = null
  let params: Record<string, string> | null = null
  for (const route of routes) {
    if (route.props.path === '*') continue
    params = matchPath(route.props.path, pathname)
    if (params) {
      element = route.props.element
      break
    }
  }
  if (!params) {
    const fallback = routes.find((route) => route.props.path === '*')
    if (!fallback) return null
    params = {}
    element = fallback.props.element
  }
  return <ParamsContext value={params}>{element}</ParamsContext>
}

export type LinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & {
  to: string
  ref?: Ref<HTMLAnchorElement>
}

const isModified = (event: MouseEvent) =>
  event.metaKey || event.altKey || event.ctrlKey || event.shiftKey

/**
 * A plain click (the main button, no modifier key): the one a link follows in this tab. Ctrl, Cmd or
 * Shift opens it in another tab or window, and this page stays as it was: no leaving a room for it
 */
export const isPlainClick = (event: MouseEvent): boolean => event.button === 0 && !isModified(event)

/** A link inside the site: a real `<a href>` that a plain click follows without reloading */
export function Link({ to, onClick, target, ...rest }: LinkProps) {
  const { location, navigate } = useRouter()
  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event)
    if (event.defaultPrevented || event.button !== 0 || (target && target !== '_self')) return
    if (isModified(event)) return
    event.preventDefault()
    navigate(to, { replace: createPath(location) === createPath(parsePath(to)) })
  }
  return <a {...rest} href={to} target={target} onClick={handleClick} />
}
