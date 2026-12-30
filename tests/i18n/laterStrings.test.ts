import { describe, expect, it } from 'vitest'
import { laterEn } from '../../src/i18n/later.en.ts'
import { laterZhTW } from '../../src/i18n/later.zh-TW.ts'
import { en } from '../../src/i18n/en.ts'
import { loadLaterStrings, withLaterStrings } from '../../src/i18n/laterStrings.ts'
import { translate } from '../../src/i18n/t.ts'

// docs/BOARD-PERF.md §52: the words only later parts say, out of every first load
describe('laterStrings', () => {
  it('are not in the site catalog that every first load has', () => {
    for (const key of Object.keys(laterEn)) expect(key in en).toBe(false)
  })

  it('arrive with the part that says them', async () => {
    const part = await withLaterStrings(Promise.resolve('part'))
    expect(part).toBe('part')
    await loadLaterStrings()
    expect(translate('en', 'lobby.quick.title')).toBe(laterEn['lobby.quick.title'])
    expect(translate('zh-TW', 'nickname.label')).toBe(laterZhTW['nickname.label'])
  })
})
