// 2027-01-02: the console's screen (console/consoleQuery.ts' CONSOLE_QUERY: wide, tall, a mouse) is
// written again where importing it would cost a chunk (the update prompt, the achievement badge, the
// player card, the replay). Every query of src with a 1200 px width must be it word for word, so that
// a touch screen gets the web pages everywhere, not the console's look in some parts only (#339)
import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { CONSOLE_QUERY } from '../../src/components/console/consoleQuery.ts'

/** Files whose 1200 px query is not the console's, each with why */
const EXCEPTIONS: Readonly<Record<string, string>> = {
  // The query itself
  'src/components/console/consoleQuery.ts': 'the source',
  // The race's waiting room: its own layout at its own height (700 px), not the console's
  'src/kart/lobby/KartLobby.tsx': 'the kart lobby',
  // TEMPORARY: the room's console frame (#338); the design line's PR brings these four to the query
  // and takes them off this list
  'src/components/ChatPanel.tsx': 'design line',
  'src/components/NicknameForm.tsx': 'design line',
  'src/components/PasswordForm.tsx': 'design line',
  'src/components/console/ConsoleRoomStyle.tsx': 'design line',
}

const sources = readdirSync('src', { recursive: true, encoding: 'utf8' })
  .map((file) => `src/${file.replaceAll('\\', '/')}`)
  .filter(
    (file) => /\.tsx?$/.test(file) && readFileSync(file, 'utf8').includes('min-width: 1200px'),
  )

/** Each query with a 1200 px width: matchMedia's argument, or an @media's condition */
function queries(source: string): string[] {
  const found: string[] = []
  for (const match of source.matchAll(/matchMedia\(\s*'([^']*)',?\s*\)|@media\s+([^{]*?)\s*\{/g)) {
    const query = (match[1] ?? match[2] ?? '').trim()
    if (query.includes('min-width: 1200px')) found.push(query)
  }
  return found
}

describe('the console query written again', () => {
  const checked = sources.filter((file) => !(file in EXCEPTIONS))

  it('finds the copies it holds', () => {
    const copies = checked.filter((file) => queries(readFileSync(file, 'utf8')).length > 0)
    for (const file of [
      'src/components/UpdatePrompt.tsx',
      'src/achievements/Popups.tsx',
      'src/components/social/PlayerCard.tsx',
      'src/pages/ReplayPage.tsx',
    ]) {
      expect(copies).toContain(file)
    }
  })

  it.each(checked)('%s', (file) => {
    for (const query of queries(readFileSync(file, 'utf8'))) expect(query).toBe(CONSOLE_QUERY)
  })

  it('has no line of src with a 1200 px width outside a query it reads', () => {
    // A query written some other way (a template, a constant) would slip past the reading above
    const missed = checked.flatMap((file) => {
      const source = readFileSync(file, 'utf8')
      const lines = source.split('\n').filter((line) => line.includes('min-width: 1200px')).length
      return lines === queries(source).length ? [] : [file]
    })
    expect(missed).toEqual([])
  })
})
