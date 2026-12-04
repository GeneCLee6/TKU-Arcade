// 2026-12-03 (docs/BOARD-PERF.md §11): what a node coming into the room costs the page's style. A room
// against the computer, a guest (another browser, not slowed) sends emotes, then chat lines; the
// measured page forces its style the moment React has put each one in (a MutationObserver, before the
// next frame would) and times it. The room's :has() rules made every such node a re-check of all of
// <main> or <html>; without them only what changed is matched again.
//
//   npm run build && npx vite preview --port 5281
//   npm run perf:style -- [promotion,holdem,kart] [--screen phone|desktop] [--count 20]
//        [--base http://localhost:5281]
//
// `kart` is its waiting room (the race is a canvas). `phone` (the default) is 390x844 at 3x, touch,
// the CPU slowed 4x, as in board-taps.ts. Each line: how many, the median and the longest (ms):
//   probe        (`--probe-only`: just these) a bare node put into the room and taken out, style brought up to date (in the page)
//   emote, chat  the style forced right after an arrival came in
//   … all style  all the page's style time (CDP RecalcStyleDuration) in the window after each one
import { chromium, type Browser, type BrowserContext, type CDPSession, type Page } from '@playwright/test'

const args = process.argv.slice(2)
const option = (name: string, fallback: string) => {
  const at = args.indexOf(`--${name}`)
  return at >= 0 && args[at + 1] ? args[at + 1] : fallback
}
const base = option('base', 'http://localhost:5281')
const count = Number(option('count', '20'))
const screen = option('screen', 'phone') as 'phone' | 'desktop'
const plain = args.filter((arg, index) => !arg.startsWith('--') && !args[index - 1]?.startsWith('--'))
const probeOnly = args.includes('--probe-only')
const games = (plain[0] ?? 'promotion,holdem,kart').split(',')

const SCREENS = {
  desktop: { options: { viewport: { width: 1280, height: 720 } }, cpu: 1 },
  phone: {
    options: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
    cpu: 4,
  },
} as const

type Styled = { at: number; ms: number }[]

/** Runs in the measured page: each batch of added nodes, its style forced and timed */
function watch() {
  const w = window as unknown as { __styled: Styled }
  w.__styled = []
  new MutationObserver((records) => {
    const added = records.flatMap((record) => [...record.addedNodes]).find((node) => node instanceof Element)
    if (!added) return
    const start = performance.now()
    // A computed value of the new node: the document's style brought up to date, no layout
    void getComputedStyle(added as Element).color
    w.__styled.push({ at: start, ms: performance.now() - start })
  }).observe(document.body, { childList: true, subtree: true })
}

type Person = { context: BrowserContext; page: Page; cdp: CDPSession | null }

async function person(browser: Browser, name: string, measured: boolean): Promise<Person> {
  const options = measured ? SCREENS[screen].options : SCREENS.desktop.options
  const context = await browser.newContext({ locale: 'en-US', ...options })
  await context.addInitScript((value) => localStorage.setItem('tku-arcade.nickname', value), name)
  const page = await context.newPage()
  if (!measured) return { context, page, cdp: null }
  const cdp = await context.newCDPSession(page)
  await cdp.send('Performance.enable')
  if (SCREENS[screen].cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: SCREENS[screen].cpu })
  return { context, page, cdp }
}

/** The chat in sight: a phone's dock and the kart's lobby keep it behind a button */
async function openChat(page: Page): Promise<void> {
  const input = page.locator('textarea').first()
  await page.waitForTimeout(3000)
  if (!(await input.isVisible())) await page.getByRole('button', { name: /^Chat/ }).first().click({ timeout: 5000 })
  await input.waitFor({ timeout: 10_000 })
  await page.waitForTimeout(1000)
}

const now = (page: Page) => page.evaluate(() => performance.now())

/** The page's style time so far (ms), all of it: what the browser did besides the forced one */
async function styleTime(cdp: CDPSession): Promise<number> {
  const { metrics } = (await cdp.send('Performance.getMetrics')) as { metrics: { name: string; value: number }[] }
  return (metrics.find((one) => one.name === 'RecalcStyleDuration')?.value ?? 0) * 1000
}

/**
 * The same as §10's microbenchmark, in this room: a node put into `where` and taken out again, each
 * time the style brought up to date. Putting it in is where the browser schedules what :has() needs
 * re-checked, so this times both
 */
function probe(where: string): number[] {
  const parent = document.querySelector(where)
  if (!parent) return []
  const times: number[] = []
  for (let round = 0; round < 20; round++) {
    const node =
      parent instanceof SVGElement
        ? document.createElementNS('http://www.w3.org/2000/svg', 'rect')
        : document.createElement('div')
    const start = performance.now()
    parent.append(node)
    void getComputedStyle(node).color
    node.remove()
    void getComputedStyle(parent).color
    times.push(performance.now() - start)
  }
  return times
}

/** The first style forced in the measured page in the 1.5 s after `from`: the arrival */
async function arrival(page: Page, from: number): Promise<number | null> {
  const styled = await page.evaluate(() => (window as unknown as { __styled: Styled }).__styled)
  return styled.find((one) => one.at >= from && one.at < from + 1500)?.ms ?? null
}

function line(game: string, kind: string, list: number[]) {
  list.sort((a, b) => a - b)
  const median = list[Math.floor((list.length - 1) / 2)] ?? 0
  console.log(
    `${screen.padEnd(8)} ${game.padEnd(10)} ${kind.padEnd(22)} n=${String(list.length).padStart(2)}  median ${median.toFixed(1).padStart(5)} ms  max ${(list.at(-1) ?? 0).toFixed(1).padStart(5)} ms`,
  )
}

async function room(browser: Browser, game: string): Promise<void> {
  const host = await person(browser, 'Ann', true)
  const kart = game === 'kart'
  const response = await host.page.request.post(`${base}/api/rooms`, {
    data: kart ? { gameId: 'kart' } : { gameId: game, bots: { count: game === 'holdem' ? 5 : 3, level: 'normal' } },
  })
  const { id } = (await response.json()) as { id: string }
  await host.page.goto(`${base}/r/${id}`)
  await host.page.locator(kart ? '[data-kart-lobby]' : '[data-game-stage]').waitFor({ timeout: 30_000 })
  const guest = await person(browser, 'Bob', false)
  await guest.page.goto(`${base}/r/${id}`)
  await guest.page.getByTestId('emote-toggle').waitFor({ timeout: 20_000 })
  await host.page.bringToFront()
  await host.page.evaluate(watch)
  await host.page.waitForTimeout(2000)

  const cdp = host.cdp!
  line(game, 'probe', await host.page.evaluate(probe, kart ? '[data-kart-lobby]' : '[data-game-stage]'))
  if (game === 'promotion') line(game, 'probe board marks', await host.page.evaluate(probe, '[data-board-marks]'))
  if (probeOnly) {
    await guest.context.close()
    await host.context.close()
    return
  }

  const emotes: number[] = []
  const emoteWindows: number[] = []
  for (let round = 0; round < count; round++) {
    const from = await now(host.page)
    const before = await styleTime(cdp)
    await guest.page.getByTestId('emote-toggle').click({ timeout: 3000 }).catch(() => {})
    await guest.page.locator('#room-reactions button').nth(round % 4).click({ timeout: 3000 }).catch(() => {})
    // Six in ten seconds at most (shared/social.ts)
    await host.page.waitForTimeout(1800)
    emoteWindows.push((await styleTime(cdp)) - before)
    const ms = await arrival(host.page, from)
    if (ms !== null) emotes.push(ms)
  }
  line(game, 'emote', emotes)
  line(game, 'emote all style 1.8 s', emoteWindows)

  // On a phone (and in the kart's lobby) the chat is behind a button: open, its lines come into the room
  await openChat(guest.page)
  await openChat(host.page)
  const chats: number[] = []
  const chatWindows: number[] = []
  const input = guest.page.locator('textarea').first()
  for (let round = 0; round < count; round++) {
    await input.fill(`line ${round + 1}`)
    const from = await now(host.page)
    const before = await styleTime(cdp)
    await input.press('Enter')
    await host.page.waitForTimeout(1200)
    chatWindows.push((await styleTime(cdp)) - before)
    const ms = await arrival(host.page, from)
    if (ms !== null) chats.push(ms)
  }
  line(game, 'chat', chats)
  line(game, 'chat all style 1.2 s', chatWindows)
  await guest.context.close()
  await host.context.close()
}

const browser = await chromium.launch({
  args: ['--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--disable-background-timer-throttling'],
})
for (const game of games) {
  try {
    await room(browser, game)
  } catch (error) {
    console.log(`${screen.padEnd(8)} ${game.padEnd(10)} failed: ${(error as Error).message.split('\n')[0]}`)
  }
}
await browser.close()
