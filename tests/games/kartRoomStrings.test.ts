// 2026-12-23 (docs/BOARD-PERF.md §33): the race room's screen waits for its own few words only, in the
// page's language (src/games/kart/roomStrings.ts); the race's and the watching's come with their chunks
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { messages as en } from '../../shared/games/kart/i18n.room.en.ts'
import { messages as zhTW } from '../../shared/games/kart/i18n.room.zh-TW.ts'
import { TEAM_NAMES } from '../../shared/kart/team.ts'

const source = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')
const keysIn = (text: string) => new Set([...text.matchAll(/'(games\.kart\.[\w.]+)'/g)].map((match) => match[1]))

describe('the race room’s own words', () => {
  it('has every word the room’s screen reads, and no import of the race’s', () => {
    const screen = source('src/games/kart/KartScreen.tsx')
    for (const key of keysIn(screen)) expect(Object.keys(en), key).toContain(key)
    expect(screen).not.toMatch(/import '\.\/messages\.ts'/)
  })

  // 2026-12-28 (docs/BOARD-PERF.md §34): what the server sends for the result panel (the summary and
  // each line's note), which one who comes in after a race sees with no race chunk loaded. Literal
  // keys, and those built from a team's name (`games.kart.note.${side}Time`) for each team
  it('has every word the server sends (the rules), for every team', () => {
    const rules = source('shared/games/kart/rules.ts')
    const sent = new Set(keysIn(rules))
    for (const match of rules.matchAll(/`(games\.kart\.[\w.]*)\$\{[^}]+\}(\w*)`/g)) {
      for (const team of TEAM_NAMES) sent.add(`${match[1]}${team}${match[2]}`)
    }
    expect(sent).toContain('games.kart.note.redTime')
    expect(sent).toContain('games.kart.result.blueWon')
    for (const key of sent) expect(Object.keys(en), key).toContain(key)
  })

  it('has both languages, key for key', () => {
    expect(Object.keys(zhTW).sort()).toEqual(Object.keys(en).sort())
  })

  it('loads in the page’s language with the screen', async () => {
    const { setLanguage, translate } = await import('../../src/i18n/t.ts')
    const { loadKartRoomStrings } = await import('../../src/games/kart/roomStrings.ts')
    setLanguage('en')
    await loadKartRoomStrings()
    expect(translate('en', 'games.kart.race.loading')).toBe('Loading the track…')
    expect(translate('en', 'games.kart.watch.live')).toBe('Watch live')
    // and in Chinese once the page switches (the words as they were in i18n.screen/i18n.watch)
    setLanguage('zh-TW')
    await loadKartRoomStrings()
    expect(translate('zh-TW', 'games.kart.race.loading')).toBe('賽道載入中…')
    expect(translate('zh-TW', 'games.kart.watch.spectating')).toBe('比賽進行中。可以即時觀戰，或在這裡看名次。')
    expect(translate('zh-TW', 'games.kart.note.out', { laps: 3 })).toBe('未完賽（3 圈）')
    setLanguage('en')
  })
})
