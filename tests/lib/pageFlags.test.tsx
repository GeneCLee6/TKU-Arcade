import { cleanup, render } from '@testing-library/react'
import { useState, type ReactNode } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { MainFlagged, mainFlags, MainFlagsProvider, useGameHue, useMainFlag } from '../../src/lib/pageFlags.ts'

// 2026-12-03 (docs/BOARD-PERF.md §11): what the page's styles used to find with :has()

afterEach(cleanup)

function Main({ children }: { children: ReactNode }) {
  const [{ raise, attach }] = useState(mainFlags)
  return (
    <main ref={attach} data-testid="main">
      <MainFlagsProvider value={raise}>{children}</MainFlagsProvider>
    </main>
  )
}

function Part({ wide }: { wide: boolean }) {
  useMainFlag('body')
  useMainFlag('wide', wide)
  return null
}

function Hue({ id }: { id?: string }) {
  useGameHue(id)
  return null
}

describe('main flags', () => {
  it('marks the main from its first paint, and follows the parts', () => {
    const view = render(
      <Main>
        <Part wide={false} />
      </Main>,
    )
    const main = view.getByTestId('main')
    expect(main.hasAttribute('data-has-body')).toBe(true)
    expect(main.hasAttribute('data-has-wide')).toBe(false)
    view.rerender(
      <Main>
        <Part wide />
      </Main>,
    )
    expect(main.hasAttribute('data-has-wide')).toBe(true)
    view.rerender(<Main>{null}</Main>)
    expect(main.hasAttribute('data-has-body')).toBe(false)
    expect(main.hasAttribute('data-has-wide')).toBe(false)
  })

  it('keeps a flag while any part still raises it', () => {
    const view = render(
      <Main>
        <MainFlagged flag="columns" />
        <MainFlagged flag="columns" />
      </Main>,
    )
    const main = view.getByTestId('main')
    view.rerender(
      <Main>
        <MainFlagged flag="columns" />
      </Main>,
    )
    expect(main.hasAttribute('data-has-columns')).toBe(true)
    view.rerender(<Main>{null}</Main>)
    expect(main.hasAttribute('data-has-columns')).toBe(false)
  })

  it('is a no-op outside a room', () => {
    expect(() => render(<Part wide />)).not.toThrow()
  })
})

describe('game hue', () => {
  it('sets the hue on <html> while mounted', () => {
    const root = document.documentElement
    const view = render(<Hue id="promotion" />)
    expect(root.getAttribute('data-game-hue')).toBe('promotion')
    view.rerender(<Hue id="holdem" />)
    expect(root.getAttribute('data-game-hue')).toBe('holdem')
    view.rerender(<Hue />)
    expect(root.hasAttribute('data-game-hue')).toBe(false)
    view.rerender(<Hue id="kite" />)
    view.unmount()
    expect(root.hasAttribute('data-game-hue')).toBe(false)
  })
})
