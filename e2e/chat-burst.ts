// 2026-12-23 (docs/BOARD-PERF.md): what a burst of chat costs the page of someone in a game. A board
// game against the computer (Ann, measured, whose turn it waits on, so the board itself holds still)
// and Bob, a spectator, who sends a message a second (CHAT_RATE allows ten in ten seconds). On Ann's
// page, through the DevTools protocol (Performance.getMetrics), the main thread's script, style and
// layout time over the burst, and the long tasks (> 50 ms) in it. Needs the built site on the Worker:
//
//   npm run build && npx vite preview --port 5281
//   npm run perf:chat -- [--base http://localhost:5281] [--games promotion,traders] [--messages 20]
//        [--cpu 1] [--json out.json] [--prefill 200] [--fillers 4]
//
// `--prefill`: the room's chat holds this many messages before the burst (2026-12-23, docs/BOARD-PERF.md
// §24), sent by `--fillers` more people side by side, each within the chat's own limit (CHAT_RATE), while
// Ann is on the page: what a message costs once the history is long
//
// `kart-lobby` among the games: the race room's waiting room (src/kart/lobby/KartLobby.tsx), Ann the
// host with its chat closed behind the Chat button, Bob a racer with it open. Ann asks for less motion,
// so its 3D cards are drawn once and stand still: moving, in a headless browser's software WebGL they
// take some 18 s of the 22 s's script and what a message costs is lost in it
import { writeFileSync } from 'node:fs'
import { chromium, type Browser, type Page } from '@playwright/test'

const args = process.argv.slice(2)
const option = (name: string, fallback: string) => {
  const at = args.indexOf(`--${name}`)
  return at >= 0 && args[at + 1] ? args[at + 1] : fallback
}
const base = option('base', 'http://localhost:5281')
// Not kite: its chat is locked while it is played, and nobody could send (2026-12-23)
const games = option('games', 'promotion,traders').split(',')
const messages = Number(option('messages', '20'))
const cpu = Number(option('cpu', '1'))
const jsonOut = option('json', '')
const prefill = Number(option('prefill', '0'))
const fillers = Number(option('fillers', '4'))

async function person(browser: Browser, name: string, still = false): Promise<Page> {
  const context = await browser.newContext({
    locale: 'en-US',
    viewport: { width: 1280, height: 720 },
    ...(still ? { reducedMotion: 'reduce' as const } : {}),
  })
  await context.addInitScript((value) => localStorage.setItem('tku-arcade.nickname', value), name)
  return context.newPage()
}

type Metrics = Record<string, number>
async function metrics(session: { send(method: 'Performance.getMetrics'): Promise<{ metrics: { name: string; value: number }[] }> }): Promise<Metrics> {
  const { metrics: list } = await session.send('Performance.getMetrics')
  return Object.fromEntries(list.map(({ name, value }) => [name, value]))
}

type Row = { game: string; messages: number; prefill: number; scriptMs: number; styleMs: number; layoutMs: number; longTasks: number; longestTask: number }

async function burst(browser: Browser, gameId: string): Promise<Row> {
  const lobby = gameId === 'kart-lobby'
  const ann = await person(browser, 'Ann', lobby)
  await ann.addInitScript(() => {
    const w = window as unknown as { __longs: number[] }
    w.__longs = []
    new PerformanceObserver((list) => list.getEntries().forEach((entry) => w.__longs.push(entry.duration))).observe({ type: 'longtask' })
  })
  const session = await ann.context().newCDPSession(ann)
  await session.send('Performance.enable')
  if (cpu > 1) await session.send('Emulation.setCPUThrottlingRate', { rate: cpu })
  const response = await ann.request.post(`${base}/api/rooms`, {
    data: lobby ? { gameId: 'kart' } : { gameId, bots: { count: 3, level: 'normal' } },
  })
  if (!response.ok()) throw new Error(`${gameId}: room ${response.status()}`)
  const { id } = (await response.json()) as { id: string }
  await ann.goto(`${base}/r/${id}`)
  await ann.locator(lobby ? '[data-kart-lobby]' : '[data-game-stage]').waitFor({ timeout: 20_000 })
  const bob = await person(browser, 'Bob')
  await bob.goto(`${base}/r/${id}`)
  if (lobby) await bob.getByTestId('kart-lobby-chat').click({ timeout: 20_000 })
  const field = bob.getByRole('textbox', { name: 'Message to the room' })
  await field.waitFor({ timeout: 20_000 })
  if (prefill > 0) {
    const sides = await Promise.all(
      Array.from({ length: fillers }, async (_, index) => {
        const page = await person(browser, `Fill${index + 1}`)
        await page.goto(`${base}/r/${id}`)
        if (lobby) await page.getByTestId('kart-lobby-chat').click({ timeout: 20_000 })
        const box = page.getByRole('textbox', { name: 'Message to the room' })
        await box.waitFor({ timeout: 20_000 })
        return { page, box }
      }),
    )
    await Promise.all(
      sides.map(async ({ page, box }, side) => {
        for (let index = side; index < prefill; index += fillers) {
          await box.fill(`earlier message ${index + 1}`)
          await box.press('Enter')
          await page.waitForTimeout(1050)
        }
      }),
    )
    await ann.getByText(`earlier message ${prefill}`, { exact: true }).waitFor({ timeout: 20_000 })
    for (const { page } of sides) await page.context().close()
  }
  await ann.bringToFront()
  // The computer players' turns done, the game waits for Ann (in the waiting room: its 3D cards up)
  await ann.waitForTimeout(6000)
  await ann.evaluate(() => ((window as unknown as { __longs: number[] }).__longs.length = 0))
  const before = await metrics(session)
  for (let index = 0; index < messages; index++) {
    await field.fill(`message ${index + 1} from the side`)
    await field.press('Enter')
    await bob.waitForTimeout(1050)
  }
  await ann.waitForTimeout(1000)
  const after = await metrics(session)
  const longs = await ann.evaluate(() => (window as unknown as { __longs: number[] }).__longs)
  const seen = lobby
    ? await ann.getByTestId('kart-lobby-chat').getByText(`${messages} new`).count()
    : await ann.getByText(`message ${messages} from the side`).count()
  if (seen === 0) throw new Error(`${gameId}: Ann did not get the last message`)
  const ms = (name: string) => Math.round((after[name]! - before[name]!) * 1000)
  await ann.context().close()
  await bob.context().close()
  return {
    game: gameId,
    messages,
    prefill,
    scriptMs: ms('ScriptDuration'),
    styleMs: ms('RecalcStyleDuration'),
    layoutMs: ms('LayoutDuration'),
    longTasks: longs.length,
    longestTask: Math.round(Math.max(0, ...longs)),
  }
}

const browser = await chromium.launch()
const rows: Row[] = []
for (const game of games) {
  const row = await burst(browser, game)
  rows.push(row)
  console.log(
    `${row.game.padEnd(10)} ${row.messages} messages after ${row.prefill}: script ${(row.scriptMs / row.messages).toFixed(1)} ms each, script ${row.scriptMs} ms, style ${row.styleMs} ms, layout ${row.layoutMs} ms, long tasks ${row.longTasks} (longest ${row.longestTask} ms)`,
  )
}
await browser.close()
if (jsonOut) writeFileSync(jsonOut, JSON.stringify(rows, null, 2))
