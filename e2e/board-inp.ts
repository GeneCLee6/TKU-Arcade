// 2026-11-30 (ROADMAP Q5, docs/BOARD-PERF.md): how fast the board games and the lobby answer a
// click. Each of the 16 board games gets a room (one against the computer where the game has computer
// players, otherwise the fewest people it takes, the others playing random legal moves through their
// sockets), and the measured page does what a person does: clicks the game's buttons, opens the
// emotes and a panel, types in the chat. The page itself counts, through PerformanceObserver:
//   - interactions (`event` entries, durationThreshold 16): the longest is the page's INP here
//   - long tasks (> 50 ms) and long animation frames, with the scripts the frame spent its time in
//   - frames from requestAnimationFrame: how many took longer than two frames (33 ms)
// Then the lobby's home page and a waiting room. Needs the built site on the Worker:
//
//   npm run build && npx vite preview --port 5281
//   npm run perf:board -- [--base http://localhost:5281]
//        [--games promotion,holdem] [--screens desktop,fhd,phone] [--rounds 10] [--json out.json]
//
// `desktop` is 1280x720; `phone` is 390x844 at 3x, touch, with the CPU slowed 4x (DevTools'
// Emulation.setCPUThrottlingRate). Animations are left on (no reduced motion).
import { writeFileSync } from 'node:fs'
import { chromium, type Browser, type BrowserContext, type Page } from '@playwright/test'
import { Seat, seeded } from './sweep.ts'

const args = process.argv.slice(2)
const option = (name: string, fallback: string) => {
  const at = args.indexOf(`--${name}`)
  return at >= 0 && args[at + 1] ? args[at + 1] : fallback
}
const base = option('base', 'http://localhost:5281')
const rounds = Number(option('rounds', '10'))
const jsonOut = option('json', '')

/** Every listed board game; `people` for the ones without computer players */
const GAMES: Record<string, { bots: number } | { people: number }> = {
  promotion: { bots: 3 },
  'silent-table': { bots: 3 },
  spectrum: { people: 4 },
  bluff: { people: 3 },
  'odd-word': { people: 3 },
  lantern: { bots: 3 },
  tiles: { bots: 3 },
  kite: { bots: 3 },
  traders: { bots: 3 },
  'secret-scroll': { bots: 3 },
  wasabi: { bots: 3 },
  palace: { bots: 3 },
  holdem: { bots: 5 },
  misery: { bots: 3 },
  'word-bridge': { people: 2 },
  'clue-clash': { people: 3 },
}
const games = option('games', ['lobby', 'waiting', ...Object.keys(GAMES)].join(',')).split(',')

const SCREENS = {
  desktop: { options: { viewport: { width: 1280, height: 720 } }, cpu: 1 },
  // 2026-12-08 (docs/BOARD-PERF.md): a full HD desktop, the owner's own screen
  fhd: { options: { viewport: { width: 1920, height: 1080 } }, cpu: 1 },
  phone: {
    options: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
    cpu: 4,
  },
} as const
type ScreenName = keyof typeof SCREENS
const screens = option('screens', 'desktop,phone').split(',') as ScreenName[]

/** Runs in the measured page before anything else */
function measure() {
  type Mark = { mark: string }
  const w = window as unknown as {
    __mark: string
    __perf: {
      events: (Mark & { id: number; name: string; ms: number; target: string })[]
      longs: (Mark & { ms: number })[]
      loafs: (Mark & { ms: number; block: number; layout: number; script: number; scripts: string[] })[]
      frames: (Mark & { ms: number })[]
    }
  }
  w.__mark = 'load'
  w.__perf = { events: [], longs: [], loafs: [], frames: [] }
  const describe = (node: unknown) => {
    if (!(node instanceof Element)) return ''
    const label = node.getAttribute('aria-label') ?? node.textContent ?? ''
    return `${node.tagName.toLowerCase()} "${label.trim().slice(0, 24)}"`
  }
  const observe = (type: string, take: (entry: PerformanceEntry) => void, extra = {}) => {
    try {
      new PerformanceObserver((list) => list.getEntries().forEach(take)).observe({ type, buffered: true, ...extra })
    } catch {
      // Not in this browser
    }
  }
  observe(
    'event',
    (entry) => {
      const event = entry as PerformanceEventTiming & { interactionId?: number }
      if (!event.interactionId) return
      w.__perf.events.push({
        id: event.interactionId,
        name: event.name,
        ms: event.duration,
        target: describe(event.target),
        mark: w.__mark,
      })
    },
    { durationThreshold: 16 },
  )
  observe('longtask', (entry) => w.__perf.longs.push({ ms: entry.duration, mark: w.__mark }))
  observe('long-animation-frame', (entry) => {
    const frame = entry as PerformanceEntry & {
      blockingDuration: number
      styleAndLayoutStart: number
      scripts: { sourceURL: string; sourceFunctionName: string; invoker: string; duration: number }[]
    }
    w.__perf.loafs.push({
      ms: frame.duration,
      block: frame.blockingDuration,
      // The frame's style, layout and the rest of its rendering, after its scripts
      layout: frame.startTime + frame.duration - frame.styleAndLayoutStart,
      script: frame.scripts.reduce((sum, script) => sum + script.duration, 0),
      mark: w.__mark,
      scripts: frame.scripts
        .filter((script) => script.duration > 10)
        .map(
          (script) =>
            `${script.invoker} ${script.sourceFunctionName || '?'}@${script.sourceURL.replace(/^.*\//, '')} ${Math.round(script.duration)}ms`,
        ),
    })
  })
  let last = 0
  const tick = (now: number) => {
    if (last && document.visibilityState === 'visible') w.__perf.frames.push({ ms: now - last, mark: w.__mark })
    last = now
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}

type Perf = {
  events: { id: number; name: string; ms: number; target: string; mark: string }[]
  longs: { ms: number; mark: string }[]
  loafs: { ms: number; block: number; layout: number; script: number; mark: string; scripts: string[] }[]
  frames: { ms: number; mark: string }[]
}

type Row = {
  game: string
  screen: string
  interactions: number
  inp: number
  inpWhat: string
  slow: number
  longTasks: number
  longestTask: number
  frames: number
  janky: number
  longestFrame: number
  /** Of the long animation frames: the most script, and the most style and layout, in one */
  frameScript: number
  frameLayout: number
  scripts: string[]
}

async function person(browser: Browser, screen: ScreenName, name: string): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ locale: 'en-US', ...SCREENS[screen].options })
  await context.addInitScript((value) => localStorage.setItem('tku-arcade.nickname', value), name)
  const page = await context.newPage()
  return { context, page }
}

async function measured(browser: Browser, screen: ScreenName): Promise<{ context: BrowserContext; page: Page }> {
  const one = await person(browser, screen, 'Ann')
  await one.context.addInitScript(measure)
  const cpu = SCREENS[screen].cpu
  if (cpu > 1) {
    const session = await one.context.newCDPSession(one.page)
    await session.send('Emulation.setCPUThrottlingRate', { rate: cpu })
  }
  return one
}

const mark = (page: Page, what: string) => page.evaluate((value) => ((window as unknown as { __mark: string }).__mark = value), what)

/** Buttons a person would press, not the ones that leave or end the room */
const AWAY = /leave|dissolve|lobby|end the game|close the room|full ?screen|report|copy|share|rules/i

async function clickSome(page: Page, scope: string, count: number, pick: (n: number) => number, label: string): Promise<number> {
  let done = 0
  for (let at = 0; at < count; at++) {
    const buttons = page.locator(
      `${scope} button:not([disabled]):not([aria-disabled="true"]), ${scope} [role="button"]:not([aria-disabled="true"]), ${scope} [role="radio"], ${scope} input[type="checkbox"]`,
    )
    const visible: number[] = []
    const total = await buttons.count()
    for (let index = 0; index < total; index++) {
      const button = buttons.nth(index)
      if (!(await button.isVisible().catch(() => false))) continue
      const text = ((await button.getAttribute('aria-label').catch(() => null)) ?? (await button.textContent().catch(() => '')) ?? '').trim()
      if (AWAY.test(text)) continue
      visible.push(index)
    }
    if (visible.length === 0) return done
    await mark(page, label)
    await buttons
      .nth(visible[pick(visible.length)])
      .click({ timeout: 1500 })
      .then(() => done++)
      .catch(() => {})
    await page.waitForTimeout(350)
  }
  return done
}

async function openEmotes(page: Page): Promise<void> {
  const toggle = page.getByTestId('emote-toggle')
  if (!(await toggle.isVisible().catch(() => false))) return
  await mark(page, 'emotes')
  await toggle.click({ timeout: 1500 }).catch(() => {})
  await page.waitForTimeout(400)
  await mark(page, 'emotes')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(300)
}

/** The phone's dock panels, one after another; on a wide screen there is none */
async function openPanels(page: Page): Promise<void> {
  const buttons = page.locator('[data-dock] [aria-haspopup="dialog"]')
  const total = Math.min(3, await buttons.count())
  for (let index = 0; index < total; index++) {
    if (!(await buttons.nth(index).isVisible().catch(() => false))) continue
    await mark(page, 'panel')
    await buttons.nth(index).click({ timeout: 1500 }).catch(() => {})
    await page.waitForTimeout(500)
    await mark(page, 'panel')
    await page.keyboard.press('Escape')
    await page.waitForTimeout(400)
  }
}

async function chat(page: Page): Promise<void> {
  let field = page.getByRole('textbox', { name: 'Message to the room' })
  let drawer = false
  if (!(await field.isVisible().catch(() => false))) {
    const open = page.locator('[data-dock] [aria-haspopup="dialog"]').last()
    if (!(await open.isVisible().catch(() => false))) return
    await mark(page, 'panel')
    await open.click({ timeout: 1500 }).catch(() => {})
    drawer = true
    await page.waitForTimeout(400)
    field = page.getByRole('textbox', { name: 'Message to the room' })
  }
  if (!(await field.isVisible().catch(() => false))) return
  await mark(page, 'chat')
  await field.click({ timeout: 1500 }).catch(() => {})
  await page.keyboard.type('good game all', { delay: 60 })
  await page.keyboard.press('Enter')
  await page.waitForTimeout(500)
  if (drawer) {
    await mark(page, 'panel')
    await page.keyboard.press('Escape')
    await page.waitForTimeout(300)
  }
}

function summarize(game: string, screen: string, perf: Perf): Row {
  const byId = new Map<number, { ms: number; what: string }>()
  for (const event of perf.events) {
    const was = byId.get(event.id)
    if (!was || event.ms > was.ms) byId.set(event.id, { ms: event.ms, what: `${event.mark}: ${event.name} ${event.target}` })
  }
  const interactions = [...byId.values()].sort((a, b) => b.ms - a.ms)
  const frames = perf.frames.filter((frame) => frame.mark !== 'load')
  const scripts = new Map<string, number>()
  for (const frame of perf.loafs) {
    if (frame.mark === 'load') continue
    for (const script of frame.scripts) {
      const key = script.replace(/ \d+ms$/, '')
      scripts.set(key, Math.max(scripts.get(key) ?? 0, Number(script.match(/(\d+)ms$/)?.[1] ?? 0)))
    }
  }
  return {
    game,
    screen,
    interactions: interactions.length,
    inp: Math.round(interactions[0]?.ms ?? 0),
    inpWhat: interactions[0]?.what ?? '',
    slow: interactions.filter((one) => one.ms > 200).length,
    longTasks: perf.longs.filter((one) => one.mark !== 'load').length,
    longestTask: Math.round(Math.max(0, ...perf.longs.filter((one) => one.mark !== 'load').map((one) => one.ms))),
    frames: frames.length,
    janky: frames.filter((frame) => frame.ms > 33.4).length,
    longestFrame: Math.round(Math.max(0, ...frames.map((frame) => frame.ms))),
    frameScript: Math.round(Math.max(0, ...perf.loafs.filter((one) => one.mark !== 'load').map((one) => one.script))),
    frameLayout: Math.round(Math.max(0, ...perf.loafs.filter((one) => one.mark !== 'load').map((one) => one.layout))),
    scripts: [...scripts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([key, ms]) => `${key} ${ms}ms`),
  }
}

const perfOf = (page: Page) => page.evaluate(() => (window as unknown as { __perf: Perf }).__perf)

async function lobby(browser: Browser, screen: ScreenName, pick: (n: number) => number): Promise<Row> {
  const { context, page } = await measured(browser, screen)
  await page.goto(`${base}/`)
  await page.getByRole('button', { name: 'New room' }).first().waitFor()
  await page.waitForTimeout(1500)
  await mark(page, 'quick')
  await page.locator('[data-quick-toggle]').click({ timeout: 1500 }).catch(() => {})
  await page.waitForTimeout(500)
  await clickSome(page, '[data-testid="quick-play"]', 4, pick, 'quick')
  await mark(page, 'filters')
  const code = page.getByRole('textbox').first()
  if (await code.isVisible().catch(() => false)) {
    await code.click().catch(() => {})
    await page.keyboard.type('1234', { delay: 60 })
  }
  await mark(page, 'theme')
  await page.getByRole('button', { name: /theme|light|dark/i }).first().click({ timeout: 1500 }).catch(() => {})
  await page.waitForTimeout(400)
  await mark(page, 'scroll')
  await page.mouse.wheel(0, 1500)
  await page.waitForTimeout(800)
  await page.mouse.wheel(0, -1500)
  await page.waitForTimeout(800)
  const row = summarize('lobby', screen, await perfOf(page))
  await context.close()
  return row
}

async function waiting(browser: Browser, screen: ScreenName, pick: (n: number) => number): Promise<Row> {
  const { context, page } = await measured(browser, screen)
  const response = await page.request.post(`${base}/api/rooms`, { data: { gameId: 'promotion' } })
  const { id } = (await response.json()) as { id: string }
  await page.goto(`${base}/r/${id}`)
  await page.getByRole('heading', { name: 'Seats' }).waitFor()
  await page.waitForTimeout(1500)
  const guest = await person(browser, 'desktop', 'Bob')
  await guest.page.goto(`${base}/r/${id}`)
  await page.bringToFront()
  await page.waitForTimeout(800)
  // The setup: in the right-hand column, or behind the dock's buttons on a phone
  const dock = page.locator('[data-dock] [aria-haspopup="dialog"]')
  if (screen === 'phone' && (await dock.count()) > 0) {
    await openPanels(page)
    await mark(page, 'panel')
    await dock.first().click({ timeout: 1500 }).catch(() => {})
    await page.waitForTimeout(500)
    await clickSome(page, '[role="dialog"]', 6, pick, 'options')
    await page.keyboard.press('Escape')
  } else {
    await clickSome(page, 'form', 6, pick, 'options')
  }
  await openEmotes(page)
  await chat(page)
  const row = summarize('waiting', screen, await perfOf(page))
  await guest.context.close()
  await context.close()
  return row
}

async function board(browser: Browser, gameId: string, screen: ScreenName, pick: (n: number) => number): Promise<Row> {
  const spec = GAMES[gameId]
  const people: { context: BrowserContext; page: Page }[] = []
  const host = await measured(browser, screen)
  people.push(host)
  const hostSeat = new Seat(host.page, 'Ann')
  await hostSeat.relay()
  const seats = [hostSeat]
  const request =
    'bots' in spec ? { gameId, bots: { count: spec.bots, level: 'normal' } } : { gameId }
  const response = await host.page.request.post(`${base}/api/rooms`, { data: request })
  if (!response.ok()) throw new Error(`${gameId}: room ${response.status()}`)
  const { id } = (await response.json()) as { id: string }
  await host.page.goto(`${base}/r/${id}`)
  if ('people' in spec) {
    for (let index = 1; index < spec.people; index++) {
      const other = await person(browser, 'desktop', ['Bob', 'Cy', 'Dee'][index - 1])
      const seat = new Seat(other.page, ['Bob', 'Cy', 'Dee'][index - 1])
      await seat.relay()
      await other.page.goto(`${base}/r/${id}`)
      people.push(other)
      seats.push(seat)
    }
    const seated = () => Object.values(hostSeat.view?.members ?? {}).filter((member) => member.seat !== null).length
    for (let wait = 0; wait < 60 && seated() < spec.people; wait++) await host.page.waitForTimeout(250)
    await host.page.waitForTimeout(500)
    await host.page.getByRole('button', { name: 'Start game' }).click({ timeout: 15_000 })
  }
  await host.page.locator('[data-game-stage]').waitFor({ timeout: 20_000 })
  await host.page.bringToFront()
  // The others play on their own
  let playing = true
  const others = (async () => {
    while (playing) {
      for (const seat of seats.slice(1)) {
        const legal = seat.legal
        if (legal.length > 0) seat.send(legal[pick(legal.length)])
      }
      await host.page.waitForTimeout(700).catch(() => {})
    }
  })()
  await host.page.waitForTimeout(2000)
  await mark(host.page, 'idle')
  await host.page.waitForTimeout(1500)
  let stuck = 0
  for (let round = 0; round < rounds && !hostSeat.view?.game?.over; round++) {
    const rev = hostSeat.rev
    await clickSome(host.page, '[data-game-stage]', 2, pick, 'board')
    if (hostSeat.rev === rev && hostSeat.legal.length > 0 && ++stuck >= 2) {
      // Clicking alone did not make a move (a choice of several steps): keep the game going
      await mark(host.page, 'patch')
      hostSeat.send(hostSeat.legal[pick(hostSeat.legal.length)])
      stuck = 0
    }
    await mark(host.page, 'patch')
    await host.page.waitForTimeout(500)
    if (round === 3) await openEmotes(host.page)
    if (round === 5) await openPanels(host.page)
    if (round === 7) await chat(host.page)
  }
  playing = false
  await others
  const row = summarize(gameId, screen, await perfOf(host.page))
  for (const one of people) await one.context.close()
  return row
}

// The measured page stays a foreground page while the others open in windows of their own
const browser = await chromium.launch({
  args: ['--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--disable-background-timer-throttling'],
})
const rows: Row[] = []
for (const screen of screens) {
  for (const game of games) {
    const pick = seeded(game.length * 977 + screen.length)
    try {
      const row =
        game === 'lobby' ? await lobby(browser, screen, pick) : game === 'waiting' ? await waiting(browser, screen, pick) : await board(browser, game, screen, pick)
      rows.push(row)
      console.log(
        `${row.screen.padEnd(8)} ${row.game.padEnd(14)} INP ${String(row.inp).padStart(4)} ms (${row.inpWhat.slice(0, 60)})  >200ms ${row.slow}/${row.interactions}  long tasks ${row.longTasks} (max ${row.longestTask})  frames >33ms ${row.janky}/${row.frames} (max ${row.longestFrame})  LoAF script ${row.frameScript} layout ${row.frameLayout}`,
      )
      if (row.scripts.length > 0) console.log(`         ${row.scripts.join(' | ')}`)
    } catch (error) {
      console.log(`${screen.padEnd(8)} ${game.padEnd(14)} failed: ${(error as Error).message.split('\n')[0]}`)
    }
  }
}
await browser.close()
if (jsonOut) writeFileSync(jsonOut, JSON.stringify(rows, null, 2))
