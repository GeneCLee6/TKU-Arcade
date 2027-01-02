import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLanguage } from '../../src/i18n/t.ts'
import { RouterContext, type Navigate } from '../../src/lib/useRouter.ts'
import ConsoleRules from '../../src/pages/ConsoleRules.tsx'
import type { RulesEdition } from '../../src/lib/rulesList.ts'
import { stubDialog } from '../lib/stubDialog.ts'

// 2027-01-01: the console rules page's left and right (src/pages/ConsoleRules.tsx): the other edition
// in place of this one, and nothing on the one already shown, so that Back still leaves the rules
beforeAll(() => stubDialog())
beforeEach(() => setLanguage('en'))
afterEach(cleanup)

function open(edition: RulesEdition) {
  const navigate = vi.fn<Navigate>()
  const search = edition === 'full' ? '?edition=full' : ''
  render(
    <RouterContext value={{ location: { pathname: '/games/promotion/rules', search, hash: '' }, navigate }}>
      <ConsoleRules id="promotion" edition={edition} two />
    </RouterContext>,
  )
  return navigate
}

describe('the console rules page', () => {
  it('left and right go to the other edition in place of this one', () => {
    const navigate = open('simple')
    fireEvent.keyDown(document.body, { key: 'ArrowRight' })
    expect(navigate).toHaveBeenCalledTimes(1)
    expect(navigate).toHaveBeenLastCalledWith('/games/promotion/rules?edition=full', { replace: true })
  })

  it('the arrow to the edition already shown does nothing', () => {
    const simple = open('simple')
    fireEvent.keyDown(document.body, { key: 'ArrowLeft' })
    expect(simple).not.toHaveBeenCalled()
    cleanup()
    const full = open('full')
    fireEvent.keyDown(document.body, { key: 'ArrowRight' })
    expect(full).not.toHaveBeenCalled()
    fireEvent.keyDown(document.body, { key: 'ArrowLeft' })
    expect(full).toHaveBeenLastCalledWith('/games/promotion/rules', { replace: true })
  })
})
