import { createContext, useContext, useLayoutEffect } from 'react'

// 2026-12-03 (docs/BOARD-PERF.md §11): what the page's styles used to learn with :has(). A :has()
// rule on <html> or the room's <main> makes the browser re-check it whenever any node under them
// comes or goes (a chat line, an emote, a card, a mark on the board): 5-15 ms a time on a phone.
// Now the parts that need them say so once, as they mount, with an attribute on that element.

/**
 * While mounted, a room or a rules page gives the whole page its game's hue: `<html
 * data-game-hue>`, GlobalStyle's `:root[data-game-hue=…]`
 */
export function useGameHue(gameId: string | undefined) {
  useLayoutEffect(() => {
    if (gameId === undefined) return
    const root = document.documentElement
    root.setAttribute('data-game-hue', gameId)
    return () => {
      if (root.getAttribute('data-game-hue') === gameId) root.removeAttribute('data-game-hue')
    }
  }, [gameId])
}

/**
 * What the room's <main> (RoomPage) holds, for its width and padding: the waiting room's columns,
 * a game's wide layout, a board that fits itself to the screen, a body that scrolls on its own
 */
export type MainFlag = 'columns' | 'wide' | 'fit' | 'body'

type Raise = (flag: MainFlag) => () => void

const MainFlags = createContext<Raise>(() => () => {})
export const MainFlagsProvider = MainFlags.Provider

/** While mounted (and `on`), `<main data-has-{flag}>` */
export function useMainFlag(flag: MainFlag, on = true) {
  const raise = useContext(MainFlags)
  useLayoutEffect(() => (on ? raise(flag) : undefined), [raise, flag, on])
}

/** The same as a component, beside one that loads late: raised once that one is in (Suspense) */
export function MainFlagged({ flag }: { flag: MainFlag }) {
  useMainFlag(flag)
  return null
}

/**
 * Counts each flag, since a part can come before the one it replaces is gone (a Suspense fallback).
 * The element's ref is set after its children's layout effects: `attach` writes what is raised so far
 */
export function mainFlags(): { raise: Raise; attach: (element: HTMLElement | null) => void } {
  const counts = new Map<MainFlag, number>()
  let target: HTMLElement | null = null
  const write = (flag: MainFlag) => {
    if ((counts.get(flag) ?? 0) > 0) target?.setAttribute(`data-has-${flag}`, '')
    else target?.removeAttribute(`data-has-${flag}`)
  }
  return {
    raise(flag) {
      counts.set(flag, (counts.get(flag) ?? 0) + 1)
      write(flag)
      return () => {
        counts.set(flag, (counts.get(flag) ?? 1) - 1)
        write(flag)
      }
    },
    attach(element) {
      target = element
      for (const flag of counts.keys()) write(flag)
    },
  }
}
