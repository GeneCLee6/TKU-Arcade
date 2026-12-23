import { afterEach, describe, expect, it, vi } from 'vitest'
import type { MessageKey } from '../../src/i18n/en.ts'
import { registerMessages, translate } from '../../src/i18n/t.ts'
import { countIntl } from '../lib/intlCount.ts'

// A catalog pair with a key zh-TW lacks and keys with placeholders. The compile-time check makes
// this impossible in the real catalogs, so the fallback can only be reached with made-up keys.
registerMessages({
  en: {
    'only.english': 'Only in English',
    'with.name': 'Hello {name}',
    'with.count': '{count} players',
    'with.price': 'Costs {amount}',
  },
  'zh-TW': { 'with.name': '哈囉 {name}', 'with.count': '{count} 位玩家' },
})

const key = (name: string) => name as MessageKey

afterEach(() => {
  vi.restoreAllMocks()
})

describe('translate', () => {
  it('falls back to English and warns when a translation is missing', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(translate('zh-TW', key('only.english'))).toBe('Only in English')
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('only.english'))
  })

  it('does not warn when the translation exists', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(translate('zh-TW', key('with.name'), { name: 'Gene' })).toBe('哈囉 Gene')
    expect(warn).not.toHaveBeenCalled()
  })

  it('returns the key itself when no catalog has it', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(translate('en', key('no.such.key'))).toBe('no.such.key')
  })

  it('fills string params as they are, without special replacement patterns', () => {
    expect(translate('en', key('with.name'), { name: '$& <b>' })).toBe('Hello $& <b>')
  })

  it('formats number params with Intl for the language', () => {
    expect(translate('en', key('with.count'), { count: 1234 })).toBe('1,234 players')
    expect(translate('zh-TW', key('with.count'), { count: 1234 })).toBe('1,234 位玩家')
  })

  it('leaves a placeholder visible when its param is missing', () => {
    expect(translate('en', key('with.price'), {})).toBe('Costs {amount}')
  })
})

describe('number formatters (docs/BOARD-PERF.md §24)', () => {
  it('makes one per language, and another for the other language', async () => {
    vi.resetModules()
    const counter = countIntl('NumberFormat')
    try {
      const fresh = await import('../../src/i18n/t.ts')
      fresh.registerMessages({
        en: { 'with.count': '{count} players' },
        'zh-TW': { 'with.count': '{count} 位玩家' },
      })
      expect([1, 2, 12345].map((count) => fresh.translate('en', key('with.count'), { count }))).toEqual([
        '1 players',
        '2 players',
        '12,345 players',
      ])
      expect(counter.made()).toBe(1)
      expect(fresh.translate('zh-TW', key('with.count'), { count: 12345 })).toBe('12,345 位玩家')
      expect(counter.made()).toBe(2)
      expect(fresh.translate('en', key('with.count'), { count: 3 })).toBe('3 players')
      expect(counter.made()).toBe(2)
    } finally {
      counter.restore()
    }
  })
})
