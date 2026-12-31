import { render } from '@testing-library/react'
import styled from 'styled-components'
import { describe, expect, it } from 'vitest'
import * as lean from '../../src/styles/stylisLean.ts'

// docs/BOARD-PERF.md §53: styled-components gets stylis without the vendor prefixer (vite.config.ts,
// leanStylis), here as in the build
describe('stylisLean', () => {
  it('says so loudly if something turns vendor prefixes on', () => {
    expect(() => lean.prefixer()).toThrow(/vendor prefixes/)
  })

  it('still compiles a component\'s rules, nesting and all', () => {
    const Box = styled.div`
      display: flex;
      &:hover {
        color: red;
      }
    `
    const { container } = render(<Box />)
    const rules = [...document.styleSheets].flatMap((sheet) => [...sheet.cssRules].map((rule) => rule.cssText))
    const name = (container.firstChild as HTMLElement).className.split(' ').at(-1)
    expect(rules.some((rule) => rule.includes(`.${name}`) && rule.includes('display: flex'))).toBe(true)
    expect(rules.some((rule) => rule.includes(`.${name}:hover`) && rule.includes('color: red'))).toBe(true)
  })
})
