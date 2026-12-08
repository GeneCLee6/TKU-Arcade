// 2026-11-30 (ROADMAP Q5, second round, docs/BOARD-PERF.md §6): the few slowest taps of the board
// games and the lobby, each repeated, so that a change to one of them can be measured before and after
// without the noise of board-inp.ts's random clicks. Each tap is an interaction (Event Timing: the
// longest event of it, input to the next paint); a scenario reports the median and the longest of
// each kind of tap, and the script time of the frames around them (long animation frames).
//
//   cell        promotion (simple edition) against 3 computer players: tap a cell, its sheet opens; Esc
//   cell-full   the same in the full edition
//   emote       a waiting room with a guest: open the emotes, send one
//   quick       the lobby: open and close "Play the computer"
//   members     bluff with 3 people: the phone dock's "Members", then Esc
//
//   npm run build && npx vite preview --port 5281
//   npm run perf:taps -- [cell,cell-full,emote,quick,members] [--screen phone|desktop|fhd] [--rounds 8]
//        [--base http://localhost:5281]
//
// `phone` (the default) is 390x844 at 3x, touch, the CPU slowed 4x, as in board-inp.ts.
import { chromium, type Browser, type BrowserContext, type Page } from '@playwright/test'
import { Seat, seeded } from './sweep.ts'

const args = process.argv.slice(2)
const option = (name: string, fallback: string) => {
  const at = args.indexOf(`--${name}`)
  return at >= 0 && args[at + 1] ? args[at + 1] : fallback
}
const base = option('base', 'http://localhost:5281')
const rounds = Number(option('rounds', '8'))
const screen = option('screen', 'phone') as 'phone' | 'desktop' | 'fhd'
const plain = args.filter((arg, index) => !arg.startsWith('--') && !args[index - 1]?.startsWith('--'))
const scenarios = (plain[0] ?? 'cell,cell-full,emote,quick,members').split(',')

const SCREENS = {
  desktop: { options: { viewport: { width: 1280, height: 720 } }, cpu: 1 },
  // 2026-12-08 (docs/BOARD-PERF.md): a full HD desktop, the owner's own screen
  fhd: { options: { viewport: { width: 1920, height: 1080 } }, cpu: 1 },
  phone: {
    options: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
    cpu: 4,
  },
} as const

type Taps = { events: { id: number; ms: number; mark: string }[]; loafs: { script: number; mark: string }[] }

/** Runs in the measured page before anything else */
function measure() {
  const w = window as unknown as { __mark: string; __taps: Taps }
  w.__mark = 'load'
  w.__taps = { events: [], loafs: [] }
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const event = entry as PerformanceEventTiming & { interactionId?: number }
        if (event.interactionId) w.__taps.events.push({ id: event.interactionId, ms: event.duration, mark: w.__mark })
      }
    }).observe({ type: 'event', buffered: true, durationThreshold: 16 } as PerformanceObserverInit)
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const frame = entry as PerformanceEntry & { scripts: { duration: number }[] }
        w.__taps.loafs.push({ script: frame.scripts.reduce((sum, one) => sum + one.duration, 0), mark: w.__mark })
      }
    }).observe({ type: 'long-animation-frame', buffered: true })
  } catch {
    // Not in this browser
  }
}

async function person(browser: Browser, name: string, measured: boolean): Promise<{ context: BrowserContext; page: Page }> {
  const options = measured ? SCREENS[screen].options : SCREENS.desktop.options
  const context = await browser.newContext({ locale: 'en-US', ...options })
  await context.addInitScript((value) => localStorage.setItem('tku-arcade.nickname', value), name)
  if (measured) await context.addInitScript(measure)
  const page = await context.newPage()
  if (measured && SCREENS[screen].cpu > 1) {
    const cdp = await context.newCDPSession(page)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: SCREENS[screen].cpu })
  }
  return { context, page }
}

const mark = (page: Page, what: string) => page.evaluate((value) => ((window as unknown as { __mark: string }).__mark = value), what)

/** Each kind of tap: how many, the median and the longest, and the most script in a frame */
async function report(name: string, page: Page): Promise<void> {
  const taps = await page.evaluate(() => (window as unknown as { __taps: Taps }).__taps)
  const byId = new Map<number, { ms: number; mark: string }>()
  for (const event of taps.events) {
    const was = byId.get(event.id)
    if (!was || event.ms > was.ms) byId.set(event.id, { ms: event.ms, mark: event.mark })
  }
  const kinds = new Map<string, number[]>()
  for (const { ms, mark: kind } of byId.values()) {
    if (kind === 'load' || kind === 'wait') continue
    kinds.set(kind, [...(kinds.get(kind) ?? []), ms])
  }
  for (const [kind, list] of kinds) {
    list.sort((a, b) => a - b)
    const median = list[Math.floor((list.length - 1) / 2)]
    const script = Math.max(0, ...taps.loafs.filter((one) => one.mark === kind).map((one) => one.script))
    console.log(
      `${screen.padEnd(8)} ${name.padEnd(10)} ${kind.padEnd(9)} n=${String(list.length).padStart(2)}  median ${String(Math.round(median)).padStart(4)} ms  max ${String(Math.round(list.at(-1) ?? 0)).padStart(4)} ms  frame script max ${Math.round(script)} ms`,
    )
  }
}

async function botRoom(browser: Browser, options?: Record<string, unknown>) {
  const host = await person(browser, 'Ann', true)
  const response = await host.page.request.post(`${base}/api/rooms`, {
    data: { gameId: 'promotion', bots: { count: 3, level: 'normal' }, ...(options ? { options } : {}) },
  })
  const { id } = (await response.json()) as { id: string }
  await host.page.goto(`${base}/r/${id}`)
  await host.page.locator('[data-game-stage]').waitFor({ timeout: 20_000 })
  return host
}

async function cell(browser: Browser, name: string, options?: Record<string, unknown>): Promise<void> {
  const { context, page } = await botRoom(browser, options)
  const pick = seeded(31)
  // The full edition's board comes in after its first screen
  await page.locator('[data-cell]').first().waitFor({ timeout: 20_000 })
  await page.waitForTimeout(2500)
  const cells = page.locator('[data-cell]')
  const total = await cells.count()
  for (let round = 0; round < rounds; round++) {
    await mark(page, 'open')
    await cells.nth(pick(total)).click({ timeout: 3000, force: true }).catch(() => {})
    await page.waitForTimeout(700)
    await mark(page, 'close')
    await page.keyboard.press('Escape')
    await page.waitForTimeout(600)
    await mark(page, 'wait')
  }
  await report(name, page)
  await context.close()
}

async function emote(browser: Browser): Promise<void> {
  const { context, page } = await person(browser, 'Ann', true)
  const response = await page.request.post(`${base}/api/rooms`, { data: { gameId: 'promotion' } })
  const { id } = (await response.json()) as { id: string }
  await page.goto(`${base}/r/${id}`)
  await page.getByRole('heading', { name: 'Seats' }).waitFor()
  const guest = await person(browser, 'Bob', false)
  await guest.page.goto(`${base}/r/${id}`)
  await page.bringToFront()
  await page.waitForTimeout(1500)
  for (let round = 0; round < rounds; round++) {
    await mark(page, 'open')
    await page.getByTestId('emote-toggle').click({ timeout: 3000 }).catch(() => {})
    await page.waitForTimeout(500)
    await mark(page, 'send')
    await page.locator('#room-reactions button').nth(round % 4).click({ timeout: 3000 }).catch(() => {})
    // The room allows one every so often; and the bubble floats away meanwhile
    await page.waitForTimeout(2600)
    await mark(page, 'wait')
  }
  await report('emote', page)
  await guest.context.close()
  await context.close()
}

async function quick(browser: Browser): Promise<void> {
  const { context, page } = await person(browser, 'Ann', true)
  await page.goto(`${base}/`)
  await page.getByRole('button', { name: 'New room' }).first().waitFor()
  await page.waitForTimeout(2000)
  const toggle = page.locator('[data-quick-toggle]')
  for (let round = 0; round < rounds * 2; round++) {
    const open = (await toggle.getAttribute('aria-expanded')) === 'true'
    await mark(page, open ? 'collapse' : 'expand')
    await toggle.click({ timeout: 3000 }).catch(() => {})
    await page.waitForTimeout(700)
    await mark(page, 'wait')
  }
  await report('quick', page)
  await context.close()
}

async function members(browser: Browser): Promise<void> {
  const host = await person(browser, 'Ann', true)
  const hostSeat = new Seat(host.page, 'Ann')
  await hostSeat.relay()
  const response = await host.page.request.post(`${base}/api/rooms`, { data: { gameId: 'bluff' } })
  const { id } = (await response.json()) as { id: string }
  await host.page.goto(`${base}/r/${id}`)
  // The first in is the host: the measured page, before the others
  await host.page.getByRole('heading', { name: 'Seats' }).waitFor()
  const others: { context: BrowserContext; page: Page }[] = []
  for (const name of ['Bob', 'Cy']) {
    const other = await person(browser, name, false)
    await other.page.goto(`${base}/r/${id}`)
    others.push(other)
  }
  const seated = () => Object.values(hostSeat.view?.members ?? {}).filter((member) => member.seat !== null).length
  for (let wait = 0; wait < 60 && seated() < 3; wait++) await host.page.waitForTimeout(250)
  await host.page.waitForTimeout(500)
  await host.page.getByRole('button', { name: 'Start game' }).click({ timeout: 15_000 })
  await host.page.locator('[data-game-stage]').waitFor({ timeout: 20_000 })
  await host.page.bringToFront()
  await host.page.waitForTimeout(2000)
  const button = host.page.locator('[data-dock] [aria-haspopup="dialog"]', { hasText: 'Members' })
  for (let round = 0; round < rounds; round++) {
    await mark(host.page, 'open')
    await button.click({ timeout: 3000 }).catch(() => {})
    await host.page.waitForTimeout(700)
    await mark(host.page, 'close')
    await host.page.keyboard.press('Escape')
    await host.page.waitForTimeout(600)
    await mark(host.page, 'wait')
  }
  await report('members', host.page)
  for (const one of others) await one.context.close()
  await host.context.close()
}

const browser = await chromium.launch({
  args: ['--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--disable-background-timer-throttling'],
})
for (const scenario of scenarios) {
  try {
    if (scenario === 'cell') await cell(browser, 'cell')
    else if (scenario === 'cell-full') await cell(browser, 'cell-full', { edition: 'full' })
    else if (scenario === 'emote') await emote(browser)
    else if (scenario === 'quick') await quick(browser)
    else if (scenario === 'members') await members(browser)
    else console.log(`unknown scenario: ${scenario}`)
  } catch (error) {
    console.log(`${screen.padEnd(8)} ${scenario.padEnd(10)} failed: ${(error as Error).message.split('\n')[0]}`)
  }
}
await browser.close()
