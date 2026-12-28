// 2026-12-23 (docs/BOARD-PERF.md §13): the site's own pages on a desktop, as they load and as a
// person goes from one to the next: the home page's first screen (as it is, and by `?lang=`), a new
// room made from the home page (the button, the nickname, the room), and a room's link opened and
// joined. Each `--runs` times in a fresh browser context, 1920x1080, mouse, CPU not slowed. The page
// counts, through PerformanceObserver: first contentful and largest contentful paint, layout shifts
// (all, and those not right after an input, which is what CLS counts), long tasks (> 50 ms) and the
// interactions' durations (the longest is the page's INP here). Needs the built site on the Worker:
//
//   npm run build && npx vite preview --port 5281
//   npm run perf:loads -- [--base http://localhost:5281] [--runs 5] [--json out.json]
//
// 2026-12-23 (docs/BOARD-PERF.md §18): from a step to what it opens, as the person sees it: `--scenes`
// j-create (the home page's New room to the waiting room, all of it), j-board:<game> (the waiting
// room's Start game to the board), j-kart (a race room's Start game to the loading screen with its
// bar), j-invite (a room's link opened to the room, with the top bar, the shifts and a screencast).
// `--cache cold` (default: a fresh profile, no service worker) or `warm` (the same journey made once
// in the same profile first, the service worker in control). Each says when each "loading" layer came
// and went, from the step; `--frames <dir>` keeps j-invite's and j-kart's screencast frames there
// (2026-12-23, §35: and j-board's; j-board:promotion-full the full edition)
import { writeFileSync } from 'node:fs'
import { chromium, type Browser, type Page } from '@playwright/test'

const args = process.argv.slice(2)
const option = (name: string, fallback: string) => {
  const at = args.indexOf(`--${name}`)
  return at >= 0 && args[at + 1] ? args[at + 1] : fallback
}
const base = option('base', 'http://localhost:5281')
const runs = Number(option('runs', '5'))
const jsonOut = option('json', '')
const only = option('scenes', 'home,home-en,create,enter').split(',')
const cache = option('cache', 'cold')
const framesDir = option('frames', '')
const showNet = args.includes('--net')
const traceStart = args.includes('--trace-start')

type Perf = {
  fcp: number | null
  lcp: number | null
  shifts: { value: number; input: boolean; at: number; what: string }[]
  longs: { ms: number; at: number }[]
  events: { id: number; ms: number; at: number; name: string }[]
}

/** Runs in the page before anything else */
function measure() {
  const w = window as unknown as { __perf: Perf }
  w.__perf = { fcp: null, lcp: null, shifts: [], longs: [], events: [] }
  const observe = (type: string, take: (entry: PerformanceEntry) => void, extra = {}) => {
    try {
      new PerformanceObserver((list) => list.getEntries().forEach(take)).observe({ type, buffered: true, ...extra })
    } catch {
      // Not in this browser
    }
  }
  observe('paint', (entry) => {
    if (entry.name === 'first-contentful-paint') w.__perf.fcp = entry.startTime
  })
  observe('largest-contentful-paint', (entry) => {
    w.__perf.lcp = entry.startTime
  })
  observe('layout-shift', (entry) => {
    const shift = entry as PerformanceEntry & { value: number; hadRecentInput: boolean; sources?: { node?: Node }[] }
    const what = (shift.sources ?? [])
      .map(({ node }) => {
        const element = node instanceof Element ? node : node?.parentElement
        if (!element) return '?'
        const label = element.getAttribute('data-testid') ?? element.getAttribute('aria-label') ?? element.textContent?.trim().slice(0, 24)
        return `${element.tagName.toLowerCase()}${element.id ? `#${element.id}` : ''} "${label ?? ''}"`
      })
      .join(', ')
    w.__perf.shifts.push({ value: shift.value, input: shift.hadRecentInput, at: shift.startTime, what })
  })
  observe('longtask', (entry) => w.__perf.longs.push({ ms: entry.duration, at: entry.startTime }))
  // §19: the room's WebSocket messages (in and out, the time, the size, how they begin) and the files
  // fetched (scripts and data: when asked for, when in), for the journeys' breakdown
  const net = ((w as unknown as { __net: { at: number; what: string }[] }).__net = [] as { at: number; what: string }[])
  observe('resource', (entry) => {
    const one = entry as PerformanceResourceTiming
    if (!/\.(js|json)(\?|$)/.test(one.name)) return
    const file = one.name.split('/').pop()?.replace(/-[\w-]{8}\.js$/, '.js') ?? one.name
    net.push({ at: one.startTime, what: `file ${file} asked` })
    net.push({ at: one.responseEnd, what: `file ${file} in (${one.transferSize > 0 ? `${Math.round(one.transferSize / 1024)} kB` : 'cache'})` })
  })
  const Socket = window.WebSocket
  window.WebSocket = class extends Socket {
    constructor(url: string | URL, protocols?: string | string[]) {
      super(url, protocols)
      this.addEventListener('message', (event) => {
        const text = typeof event.data === 'string' ? event.data : '(binary)'
        net.push({ at: performance.now(), what: `ws in ${text.length} B ${text.slice(0, 60)}` })
      })
    }
    send(data: Parameters<WebSocket["send"]>[0]) {
      const text = typeof data === 'string' ? data : '(binary)'
      net.push({ at: performance.now(), what: `ws out ${text.slice(0, 60)}` })
      super.send(data)
    }
  } as typeof WebSocket
  // §17: each frame, what is on screen: the address, the "loading" layers (a status that says so, the
  // race's loading screen), the top bar; a change noted with its time. And the step's time: the first
  // click or Enter after `__arm`
  const seen: { at: number; what: string; on: boolean }[] = []
  ;(w as unknown as { __seen: typeof seen }).__seen = seen
  const state = new Map<string, boolean>()
  const note = (what: string, on: boolean) => {
    if ((state.get(what) ?? false) === on) return
    state.set(what, on)
    seen.push({ at: performance.now(), what, on })
  }
  const LOADING = /loading|joining|載入|加入中/i
  const look = () => {
    note(`path ${location.pathname.replace(/\/r\/[^/]+/, '/r/:id')}`, true)
    for (const [key] of state) if (key.startsWith('path ') && key !== `path ${location.pathname.replace(/\/r\/[^/]+/, '/r/:id')}`) note(key, false)
    const layers = new Set<string>()
    for (const element of document.querySelectorAll('[role="status"]')) {
      const text = element.textContent?.trim() ?? ''
      // (A count that moves, "Loading… 25%", is one layer)
      if (LOADING.test(text) && (element as HTMLElement).offsetParent !== null) layers.add(`status "${text.replace(/\d+/g, 'n').slice(0, 30)}"`)
    }
    const kart = document.querySelector('[data-testid="kart-loading"]')
    if (kart) layers.add(`kart-loading${Number(kart.getAttribute('data-percent') ?? 0) > 0 ? ' (bar moving)' : ''}`)
    for (const key of layers) note(key, true)
    for (const [key, on] of state) if (on && (key.startsWith('status ') || key.startsWith('kart-loading')) && !layers.has(key)) note(key, false)
    note('top bar', document.querySelector('header') !== null)
    // §35: when the promotion boards' brush face first was in
    const brush = w as unknown as { __brushAt?: number }
    if (brush.__brushAt === undefined && [...document.fonts].some((one) => /LXGW/.test(one.family) && one.status === 'loaded')) brush.__brushAt = performance.now()
    requestAnimationFrame(look)
  }
  requestAnimationFrame(look)
  const step = (event: Event) => {
    const armed = w as unknown as { __arm?: boolean; __step?: number }
    if (!armed.__arm) return
    if (event.type === 'keydown' && (event as KeyboardEvent).key !== 'Enter') return
    armed.__arm = false
    armed.__step = event.timeStamp
  }
  addEventListener('click', step, true)
  addEventListener('keydown', step, true)
  observe(
    'event',
    (entry) => {
      const event = entry as PerformanceEventTiming & { interactionId?: number }
      if (event.interactionId) w.__perf.events.push({ id: event.interactionId, ms: event.duration, at: event.startTime, name: event.name })
    },
    { durationThreshold: 16 },
  )
}

type Row = {
  scene: string
  run: number
  fcp: number | null
  lcp: number | null
  /** Layout shifts not right after an input (CLS's), all of them */
  cls: number
  shiftsAll: number
  longTasks: number
  longestTask: number
  longTotal: number
  inp: number
  inpWhat: string
  /** The shifts CLS counts, what moved */
  shiftWhat: string[]
}

const round = (value: number | null, digits = 0) => (value === null ? null : Number(value.toFixed(digits)))

async function fresh(browser: Browser) {
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, locale: 'en-US' })
  await context.addInitScript(measure)
  const page = await context.newPage()
  return { context, page }
}

/** What the page counted from `from` (its clock) on */
async function rowOf(page: Page, scene: string, run: number, from = 0): Promise<Row> {
  const perf = await page.evaluate(() => (window as unknown as { __perf: Perf }).__perf)
  const shifts = perf.shifts.filter((one) => one.at >= from)
  const longs = perf.longs.filter((one) => one.at >= from)
  const byId = new Map<number, { ms: number; name: string }>()
  for (const event of perf.events.filter((one) => one.at >= from)) {
    const was = byId.get(event.id)
    if (!was || event.ms > was.ms) byId.set(event.id, { ms: event.ms, name: event.name })
  }
  const worst = [...byId.values()].sort((a, b) => b.ms - a.ms)[0]
  return {
    scene,
    run,
    fcp: from === 0 ? round(perf.fcp) : null,
    lcp: from === 0 ? round(perf.lcp) : null,
    cls: Number(shifts.filter((one) => !one.input).reduce((sum, one) => sum + one.value, 0).toFixed(4)),
    shiftsAll: Number(shifts.reduce((sum, one) => sum + one.value, 0).toFixed(4)),
    longTasks: longs.length,
    longestTask: Math.round(Math.max(0, ...longs.map((one) => one.ms))),
    longTotal: Math.round(longs.reduce((sum, one) => sum + one.ms, 0)),
    inp: Math.round(worst?.ms ?? 0),
    inpWhat: worst?.name ?? '',
    shiftWhat: shifts.filter((one) => !one.input && one.value >= 0.001).map((one) => `${one.value.toFixed(4)} at ${Math.round(one.at)} ms: ${one.what}`),
  }
}

async function home(browser: Browser, run: number, query: string, scene: string): Promise<Row> {
  const { context, page: first } = await fresh(browser)
  let page = first
  // 2026-12-23 (§35): `--cache warm`, the page seen once in the same profile first, the service
  // worker in control
  if (cache === 'warm') {
    await first.goto(`${base}/${query}`)
    await first.getByRole('button', { name: /New room|開新房間|開房/ }).first().waitFor()
    await first.evaluate(() => navigator.serviceWorker?.ready.then(() => true)).catch(() => {})
    await first.waitForTimeout(1500)
    page = await context.newPage()
    await first.close()
  }
  await page.goto(`${base}/${query}`)
  await page.getByRole('button', { name: /New room|開新房間|開房/ }).first().waitFor()
  await page.waitForTimeout(2500)
  const row = await rowOf(page, scene, run)
  await context.close()
  return row
}

async function create(browser: Browser, run: number): Promise<Row> {
  const { context, page } = await fresh(browser)
  await page.goto(`${base}/`)
  await page.getByRole('button', { name: 'New room' }).first().waitFor()
  await page.waitForTimeout(1500)
  const from = await page.evaluate(() => performance.now())
  await page.getByRole('button', { name: 'New room' }).first().click()
  await page.getByRole('textbox', { name: 'Nickname' }).fill('Ann')
  await page.getByRole('textbox', { name: 'Nickname' }).press('Enter')
  await page.waitForURL(/\/r\//)
  await page.getByRole('heading', { name: 'Seats' }).waitFor()
  await page.waitForTimeout(2000)
  const row = await rowOf(page, 'create', run, from)
  await context.close()
  return row
}

async function enter(browser: Browser, run: number): Promise<Row> {
  const { context, page } = await fresh(browser)
  const response = await page.request.post(`${base}/api/rooms`, { data: { gameId: 'promotion' } })
  const { id } = (await response.json()) as { id: string }
  await page.goto(`${base}/r/${id}`)
  await page.getByRole('textbox', { name: 'Nickname' }).fill('Bob')
  await page.getByRole('textbox', { name: 'Nickname' }).press('Enter')
  await page.getByRole('heading', { name: 'Seats' }).waitFor()
  await page.waitForTimeout(2000)
  const row = await rowOf(page, 'enter', run)
  await context.close()
  return row
}

// ---- §17: journeys ----

type Journey = {
  scene: string
  run: number
  cache: string
  /** ms from the step: the address changed, the target came, the top bar first there */
  moved: number | null
  done: number | null
  topBar: number | null
  /** Each loading layer: [what, from, to] ms from the step (to null: still there at the end) */
  layers: [string, number, number | null][]
  cls: number
  shifts: number
  shiftWhat: string[]
  lcp: number | null
  longTasks: number
  longestTask: number
  /** Each long task: [from, ms] from the step */
  longAt: [number, number][]
  /** §19: the messages and files from the step to 1.5 s on: [ms from the step, what] */
  net: [number, string][]
}

/** A context for the journey: fresh, or (warm) one that made the same journey once already */
async function journeyContext(browser: Browser, prime: (page: Page) => Promise<void>) {
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, locale: 'en-US' })
  await context.addInitScript(measure)
  if (cache === 'warm') {
    const first = await context.newPage()
    await prime(first)
    // The service worker in control of the next page
    await first.evaluate(() => navigator.serviceWorker?.ready.then(() => true)).catch(() => {})
    await first.close()
  }
  const page = await context.newPage()
  return { context, page }
}

/** A nickname asked for (a fresh profile; a warm one remembers it): given */
async function nickname(page: Page, name: string) {
  const box = page.getByRole('textbox', { name: 'Nickname' })
  const asked = await box.waitFor({ timeout: 4000 }).then(() => true, () => false)
  if (!asked) return
  await box.fill(name)
  await box.press('Enter')
}

async function arm(page: Page) {
  await page.evaluate(() => ((window as unknown as { __arm: boolean }).__arm = true))
}

/** What the page saw from its step (its time; `fromZero`: the page's start) to `doneAt` */
async function journeyOf(page: Page, scene: string, run: number, doneAt: number | null, fromZero = false): Promise<Journey> {
  const got = await page.evaluate(() => {
    const w = window as unknown as { __perf: Perf; __seen: { at: number; what: string; on: boolean }[]; __step?: number }
    return { perf: w.__perf, seen: w.__seen, step: w.__step ?? null, net: (window as unknown as { __net: { at: number; what: string }[] }).__net }
  })
  const from = fromZero ? 0 : (got.step ?? 0)
  const at = (value: number) => Math.round(value - from)
  const after = got.seen.filter((one) => one.at >= from - 1)
  const layers: [string, number, number | null][] = []
  for (const one of after) {
    if (!(one.what.startsWith('status ') || one.what.startsWith('kart-loading'))) continue
    if (one.on) layers.push([one.what, at(one.at), null])
    else {
      const open = [...layers].reverse().find(([what, , to]) => what === one.what && to === null)
      if (open) open[2] = at(one.at)
    }
  }
  // A layer already up at the step
  for (const one of got.seen.filter((x) => x.at < from - 1 && (x.what.startsWith('status ') || x.what.startsWith('kart-loading')))) {
    const last = [...got.seen].filter((x) => x.what === one.what && x.at < from - 1).at(-1)
    if (last?.on && !layers.some(([what]) => what === one.what)) layers.unshift([one.what, 0, after.find((x) => x.what === one.what && !x.on) ? at(after.find((x) => x.what === one.what && !x.on)!.at) : null])
  }
  const firstPath = got.seen.find((one) => one.what.startsWith('path ') && one.on)?.what
  const moved = after.find((one) => one.what.startsWith('path ') && one.on && one.what !== firstPath)
  const top = got.seen.find((one) => one.what === 'top bar' && one.on)
  const shifts = got.perf.shifts.filter((one) => one.at >= from)
  const longs = got.perf.longs.filter((one) => one.at >= from)
  return {
    scene,
    run,
    cache,
    moved: moved ? at(moved.at) : null,
    done: doneAt === null ? null : at(doneAt),
    topBar: top ? at(top.at) : null,
    layers,
    cls: Number(shifts.filter((one) => !one.input).reduce((sum, one) => sum + one.value, 0).toFixed(4)),
    shifts: shifts.length,
    shiftWhat: shifts.filter((one) => one.value >= 0.001).map((one) => `${one.value.toFixed(4)} at ${at(one.at)} ms${one.input ? ' (after input)' : ''}: ${one.what}`),
    lcp: fromZero ? round(got.perf.lcp) : null,
    longTasks: longs.length,
    longestTask: Math.round(Math.max(0, ...longs.map((one) => one.ms))),
    longAt: longs.map((one) => [at(one.at), Math.round(one.ms)]),
    net: got.net.filter((one) => one.at >= from - 1 && one.at < from + 1500).sort((a, b) => a.at - b.at).map((one) => [at(one.at), one.what]),
  }
}

/** The page's time when `locator` is first visible */
async function when(page: Page, selector: string, timeout = 30_000): Promise<number | null> {
  return page
    .waitForFunction((css) => {
      const element = document.querySelector(css) as HTMLElement | null
      return element && element.offsetParent !== null ? performance.now() : false
    }, selector, { timeout, polling: 'raf' })
    .then((handle) => handle.jsonValue() as Promise<number>, () => null)
}

/** The waiting room all there: its Seats heading, no loading layer; the page's time */
async function seated(page: Page, timeout = 30_000): Promise<number | null> {
  return page
    .waitForFunction(() => {
      const seats = [...document.querySelectorAll('h1, h2, h3')].some((one) => one.textContent?.trim() === 'Seats')
      const loading = [...document.querySelectorAll('[role="status"]')].some((one) => /loading|joining/i.test(one.textContent ?? '') && (one as HTMLElement).offsetParent !== null)
      return seats && !loading ? performance.now() : false
    }, undefined, { timeout, polling: 'raf' })
    .then((handle) => handle.jsonValue() as Promise<number>, () => null)
}

/** The home page's New room to the waiting room, all of it (its seats and no loading layer) */
async function jCreate(browser: Browser, run: number): Promise<Journey> {
  const make = async (page: Page) => {
    await page.goto(`${base}/`)
    await page.getByRole('button', { name: 'New room' }).first().waitFor()
    await page.waitForTimeout(1500)
    await arm(page)
    await page.getByRole('button', { name: 'New room' }).first().click()
    // (Watched from the click: a warm profile goes straight in, no nickname asked)
    const done = page.waitForURL(/\/r\//).then(() => seated(page))
    await nickname(page, 'Ann')
    return done
  }
  const { context, page } = await journeyContext(browser, async (first) => void (await make(first)))
  const done = await make(page)
  await page.waitForTimeout(1500)
  const row = await journeyOf(page, 'j-create', run, done)
  await context.close()
  return row
}

/** A room of `gameId` made, joined, a computer player added: the waiting room, ready to start */
async function waitingRoom(page: Page, gameId: string, options?: Record<string, unknown>) {
  const response = await page.request.post(`${base}/api/rooms`, { data: { gameId, ...(options ? { options } : {}) } })
  const { id } = (await response.json()) as { id: string }
  await page.goto(`${base}/r/${id}`)
  await nickname(page, 'Ann')
}

/**
 * The waiting room's Start game to the board (`board`: the board's own element). 2026-12-23 (§35):
 * `promotion-full`, the full edition; for promotion, `brush`: whether the boards' brush face was in
 * when the board came, else when it came, ms after the board (till then the board draws in the
 * system's kai); `--frames` keeps a screencast of the step
 */
async function jBoard(browser: Browser, run: number, scene: string): Promise<Journey> {
  const full = scene === 'promotion-full'
  const gameId = full ? 'promotion' : scene
  const BOARD: Record<string, string> = {
    promotion: full ? '[data-full-board] [data-cell]' : '[data-cell]',
    traders: '[data-testid="market"]',
  }
  const make = async (page: Page, cast = false) => {
    await waitingRoom(page, gameId, full ? { edition: 'full' } : undefined)
    await page.getByRole('heading', { name: 'Seats' }).waitFor()
    await page.getByRole('button', { name: 'Add a computer player' }).first().click()
    await page.getByText('(CPU)').first().waitFor()
    await page.waitForTimeout(1000)
    const stopCast = cast ? await screencast(page, `board-${scene}-${cache}-${run}`) : async () => {}
    await arm(page)
    await page.getByRole('button', { name: 'Start game' }).click()
    const stage = await when(page, '[data-game-stage]')
    const board = await when(page, BOARD[gameId] ?? '[data-game-stage]')
    let brush: string | undefined
    if (gameId === 'promotion') {
      const face = await page
        .waitForFunction(() => (window as unknown as { __brushAt?: number }).__brushAt ?? false, undefined, { timeout: 10_000, polling: 'raf' })
        .then((handle) => handle.jsonValue() as Promise<number>, () => null)
      brush = face === null ? 'never' : board !== null && face <= board ? `in already (${Math.round(board - face)} ms before)` : `${Math.round(face - (board ?? 0))} ms after`
    }
    await page.waitForTimeout(cast ? 1500 : 0)
    await stopCast()
    return { stage, board, brush }
  }
  const { context, page } = await journeyContext(browser, async (first) => void (await make(first)))
  const { stage, board, brush } = await make(page, true)
  await page.waitForTimeout(1500)
  const row = await journeyOf(page, `j-board:${scene}`, run, board)
  const step = await page.evaluate(() => (window as unknown as { __step?: number }).__step ?? 0)
  const extra = row as Journey & { stage?: number | null; brush?: string }
  extra.stage = stage === null ? null : Math.round(stage - step)
  if (brush !== undefined) extra.brush = brush
  await context.close()
  return row
}

/** A race room's Start game to the loading screen with its bar */
async function jKart(browser: Browser, run: number): Promise<Journey> {
  const make = async (page: Page, toTheEnd: boolean) => {
    await page.addInitScript(() => localStorage.setItem('tku-arcade.kart.quality', 'high'))
    await waitingRoom(page, 'kart', { track: 'riverside', laps: 1, mode: 'items' })
    await page.getByTestId('kart-lobby').waitFor({ timeout: 30_000 })
    await page.getByTestId('kart-lobby-add-bot').click()
    await page.getByTestId('bot-member').first().waitFor()
    await page.waitForTimeout(1000)
    // §67: `--trace-start` traces the measured step to 400 ms after the loading screen
    const stopTracing = !toTheEnd && traceStart ? await startTracing(page) : null
    if (stopTracing) await page.evaluate(() => performance.mark('j-step'))
    await arm(page)
    const stopCast = toTheEnd ? async () => {} : await screencast(page, `kart-${cache}-${run}`)
    await page.getByRole('button', { name: 'Start game' }).click()
    const shown = await when(page, '[data-testid="kart-loading"]')
    if (stopTracing) {
      await page.waitForTimeout(400)
      for (const line of tasksApart(await stopTracing())) console.log(`           ${line}`)
    }
    const moving = await page
      .waitForFunction(() => Number(document.querySelector('[data-testid="kart-loading"]')?.getAttribute('data-percent') ?? 0) > 0 ? performance.now() : false, undefined, { timeout: 30_000, polling: 'raf' })
      .then((handle) => handle.jsonValue() as Promise<number>, () => null)
    // (Warm: the race loaded to its end once, all it fetches kept)
    if (toTheEnd) await page.getByTestId('kart-loading').waitFor({ state: 'detached', timeout: 90_000 }).catch(() => {})
    await stopCast()
    return { shown, moving }
  }
  const { context, page } = await journeyContext(browser, async (first) => void (await make(first, true)))
  const { shown, moving } = await make(page, false)
  await page.waitForTimeout(1000)
  const row = await journeyOf(page, 'j-kart', run, shown)
  const step = await page.evaluate(() => (window as unknown as { __step?: number }).__step ?? 0)
  ;(row as Journey & { barMoving?: number | null }).barMoving = moving === null ? null : Math.round(moving - step)
  await context.close()
  return row
}

// ---- KART-PERF §67: the long tasks of a step, taken apart from a trace ----

type TraceEvent = { name: string; ph: string; ts: number; dur?: number; pid: number; tid: number; id?: string; cat?: string; args?: Record<string, unknown> & { data?: Record<string, unknown>; name?: string } }

/** Tracing the page (main thread tasks, JS samples, user marks); the returned function ends it */
async function startTracing(page: Page) {
  const cdp = await page.context().newCDPSession(page)
  const events: TraceEvent[] = []
  cdp.on('Tracing.dataCollected', ({ value }) => events.push(...(value as unknown as TraceEvent[])))
  await cdp.send('Tracing.start', {
    transferMode: 'ReportEvents',
    traceConfig: {
      recordMode: 'recordContinuously',
      includedCategories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'toplevel', 'v8', 'v8.execute', 'disabled-by-default-v8.cpu_profiler', 'blink.user_timing', 'disabled-by-default-v8.gc', 'blink', 'loading'],
    },
  })
  return async () => {
    const done = new Promise((resolve) => cdp.once('Tracing.tracingComplete', resolve))
    await cdp.send('Tracing.end')
    await done
    await cdp.detach()
    return events
  }
}

/** Each main-thread task over `least` ms after the `j-step` mark: its spans and its JS by function */
function tasksApart(events: TraceEvent[], least = 40): string[] {
  const mark = events.find((one) => one.name === 'j-step' && one.cat?.includes('user_timing'))
  if (!mark) return ['(no j-step mark in the trace)']
  const { pid, tid } = mark
  // From the click itself (the mark is set a little before Playwright clicks)
  const click = events.find((one) => one.pid === pid && one.tid === tid && one.name === 'EventDispatch' && one.ts >= mark.ts && (one.args?.data as { type?: string } | undefined)?.type === 'click')
  const origin = click?.ts ?? mark.ts
  const fileOf = (url: unknown) => String(url ?? '').split('/').pop()?.replace(/-[\w-]{8}\.js$/, '.js') ?? ''
  const mine = events.filter((one) => one.pid === pid && one.tid === tid && one.ph === 'X' && one.ts >= origin)
  const tasks = mine.filter((one) => one.name === 'ThreadControllerImpl::RunTask' && (one.dur ?? 0) > least * 1000)
  // The JS samples of this thread
  const nodes = new Map<number, { callFrame: { functionName: string; url: string; lineNumber: number }; parent?: number }>()
  const samples: [number, number][] = []
  // (The main thread's own profile: the page's workers have theirs in the same process)
  const profile = events.find((x) => x.pid === pid && x.tid === tid && x.name === 'Profile')
  const profileStart = Number((profile?.args?.data as { startTime?: number } | undefined)?.startTime ?? profile?.ts ?? 0)
  for (const one of events.filter((x) => x.pid === pid && x.id === profile?.id)) {
    if (one.name !== 'ProfileChunk') continue
    const data = one.args?.data as { cpuProfile?: { nodes?: { id: number; callFrame: { functionName: string; url: string; lineNumber: number }; parent?: number }[]; samples?: number[] }; timeDeltas?: number[] }
    for (const node of data.cpuProfile?.nodes ?? []) nodes.set(node.id, node)
    let time = samples.length ? samples.at(-1)![0] : profileStart
    const deltas = data.timeDeltas ?? []
    ;(data.cpuProfile?.samples ?? []).forEach((id, index) => {
      time += deltas[index] ?? 0
      samples.push([time, id])
    })
  }
  const out: string[] = []
  // §67: the frames the main thread handed over (Commit) before the first such task, and when: the
  // loading screen is on the screen from the first one after it was put in
  const commits = mine.filter((one) => one.name === 'Commit').map((one) => Math.round((one.ts - origin) / 1000))
  out.push(`frames committed (ms after the ${click ? 'click' : 'mark'}): ${commits.slice(0, 20).join(', ')}`)
  for (const task of tasks) {
    const from = task.ts
    const to = task.ts + (task.dur ?? 0)
    out.push(`a task of ${Math.round((task.dur ?? 0) / 1000)} ms, ${Math.round((from - origin) / 1000)} ms after the ${click ? 'click' : 'mark'}`)
    const spans = mine
      .filter((one) => one !== task && one.ts >= from && one.ts + (one.dur ?? 0) <= to + 1 && (one.dur ?? 0) >= 2000)
      .map((one) => {
        const data = (one.args?.data ?? {}) as { functionName?: string; url?: string; type?: string; lineNumber?: number }
        const what =
          one.name === 'FunctionCall' ? `${data.functionName || '(anonymous)'} ${fileOf(data.url)}:${data.lineNumber ?? ''}`
          : one.name === 'EventDispatch' ? String(data.type ?? '')
          : /compile|EvaluateScript|evaluateModule/i.test(one.name) ? fileOf(data.url ?? (one.args as { fileName?: string })?.fileName)
          : ''
        return `${one.name}${what ? ` (${what})` : ''} ${(Math.round((one.dur ?? 0) / 100) / 10)}`
      })
    out.push(`  spans (ms, 2 ms or more): ${spans.slice(0, 30).join('; ')}`)
    const byTop = new Map<string, number>()
    const byApp = new Map<string, number>()
    for (let index = 0; index < samples.length; index++) {
      const [time, id] = samples[index]!
      if (time < from || time >= to) continue
      const next = (samples[index + 1]?.[0] ?? time) - time
      const stack: { functionName: string; url: string; lineNumber: number }[] = []
      for (let at = nodes.get(id); at; at = at.parent === undefined ? undefined : nodes.get(at.parent)) if (at.callFrame.functionName !== '(root)') stack.push(at.callFrame)
      const top = stack[0]
      const keyTop = top ? `${top.functionName || '(anonymous)'} ${fileOf(top.url)}:${top.lineNumber}` : '(idle)'
      byTop.set(keyTop, (byTop.get(keyTop) ?? 0) + next)
      // The outermost frame of the app's own code: what the work was for
      const app = [...stack].reverse().find((frame) => /\/assets\//.test(frame.url) && !/vendor|react|three/i.test(frame.url))
      const appInner = stack.find((frame) => /\/assets\//.test(frame.url) && !/vendor|react-dom|three/i.test(frame.url))
      const keyApp = app ? `${app.functionName || '(anonymous)'} ${fileOf(app.url)} > ${appInner ? `${appInner.functionName || '(anonymous)'} ${fileOf(appInner.url)}:${appInner.lineNumber}` : '-'}` : '(no app frame)'
      byApp.set(keyApp, (byApp.get(keyApp) ?? 0) + next)
    }
    const ranked = (map: Map<string, number>) => [...map].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([key, us]) => `${key} ${Math.round(us / 100) / 10}`)
    out.push(`  JS by top frame (ms): ${ranked(byTop).join('; ')}`)
    out.push(`  JS by the app's outer > inner frame (ms): ${ranked(byApp).join('; ')}`)
  }
  return out
}

/**
 * A screencast of `page` from now, each frame with its time from now; `stop` writes them to
 * `${framesDir}/${name}` (nothing without --frames). j-invite's, and since 2026-12-23 j-kart's too
 * (docs/BOARD-PERF.md §28), from its Start game
 */
async function screencast(page: Page, name: string): Promise<() => Promise<void>> {
  if (!framesDir) return async () => {}
  const frames: { at: number; data: string }[] = []
  const cdp = await page.context().newCDPSession(page)
  cdp.on('Page.screencastFrame', (frame) => {
    frames.push({ at: frame.metadata.timestamp ?? Date.now() / 1000, data: frame.data })
    void cdp.send('Page.screencastFrameAck', { sessionId: frame.sessionId }).catch(() => {})
  })
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 60, maxWidth: 960, maxHeight: 540, everyNthFrame: 1 })
  const started = Date.now() / 1000
  return async () => {
    await cdp.send('Page.stopScreencast').catch(() => {})
    const { mkdirSync } = await import('node:fs')
    const dir = `${framesDir}/${name}`
    mkdirSync(dir, { recursive: true })
    for (const frame of frames) writeFileSync(`${dir}/${String(Math.round((frame.at - started) * 1000)).padStart(5, '0')}.jpg`, Buffer.from(frame.data, 'base64'))
  }
}

/** A room's link opened: to the room (its nickname box), the top bar, the shifts, a screencast */
async function jInvite(browser: Browser, run: number): Promise<Journey> {
  const open = async (page: Page) => {
    const response = await page.request.post(`${base}/api/rooms`, { data: { gameId: 'promotion' } })
    const { id } = (await response.json()) as { id: string }
    return id
  }
  const { context, page } = await journeyContext(browser, async (first) => {
    await first.goto(`${base}/r/${await open(first)}`)
    await nickname(first, 'Bob')
    await first.getByRole('heading', { name: 'Seats' }).waitFor()
  })
  const id = await open(page)
  // A screencast of the first seconds, each frame with its time
  const stopCast = await screencast(page, `${cache}-${run}`)
  await page.goto(`${base}/r/${id}`)
  // A fresh profile: the nickname box; a warm one: the room joined straight away
  const room = await page
    .waitForFunction(() => {
      const box = [...document.querySelectorAll('input')].find((one) => one.getAttribute('aria-label') === 'Nickname' || (one.labels?.[0]?.textContent ?? '').includes('Nickname'))
      const seats = [...document.querySelectorAll('h2, h3')].find((one) => one.textContent?.trim() === 'Seats')
      return box || seats ? performance.now() : false
    }, undefined, { timeout: 30_000, polling: 'raf' })
    .then((handle) => handle.jsonValue() as Promise<number>, () => null)
  await page.waitForTimeout(2500)
  await stopCast()
  const row = await journeyOf(page, 'j-invite', run, room, true)
  await context.close()
  return row
}

function printJourney(row: Journey & { stage?: number | null; barMoving?: number | null; brush?: string }) {
  const layers = row.layers.map(([what, from, to]) => `${what} ${from}–${to ?? 'end'}`).join('; ') || 'none'
  console.log(
    `${row.scene.padEnd(18)} ${row.cache} #${row.run}  moved ${row.moved ?? '-'}  ${row.stage !== undefined ? `stage ${row.stage}  ` : ''}${row.barMoving !== undefined ? `bar moving ${row.barMoving}  ` : ''}done ${row.done ?? '-'}  top bar ${row.topBar === null ? '-' : row.topBar < 0 ? 'already' : row.topBar}  LCP ${row.lcp ?? '-'}  CLS ${row.cls} (shifts ${row.shifts})  long tasks ${row.longTasks} (max ${row.longestTask})  loading layers: ${layers}${row.brush !== undefined ? `  brush face ${row.brush}` : ''}`,
  )
  for (const shift of row.shiftWhat) console.log(`           shift ${shift}`)
  if (row.longAt.length > 0) console.log(`           long tasks (from, ms): ${JSON.stringify(row.longAt)}`)
  if (showNet) for (const [at, what] of row.net) console.log(`           ${String(at).padStart(5)}  ${what}`)
}

const browser = await chromium.launch()
const rows: Row[] = []
const journeys: Journey[] = []
if (only.every((scene) => scene.startsWith('j-'))) {
  for (let run = 1; run <= runs; run++) {
    for (const scene of only) {
      const row =
        scene === 'j-create'
          ? await jCreate(browser, run)
          : scene.startsWith('j-board:')
            ? await jBoard(browser, run, scene.slice('j-board:'.length))
            : scene === 'j-kart'
              ? await jKart(browser, run)
              : await jInvite(browser, run)
      journeys.push(row)
      printJourney(row)
      if (jsonOut) writeFileSync(jsonOut, JSON.stringify(journeys, null, 2))
    }
  }
  await browser.close()
  process.exit(0)
}
for (let run = 1; run <= runs; run++) {
  for (const scene of only) {
    const row =
      scene === 'home'
        ? await home(browser, run, '', 'home')
        : scene === 'home-en'
          ? await home(browser, run, '?lang=en', 'home-en')
          : scene === 'create'
            ? await create(browser, run)
            : await enter(browser, run)
    rows.push(row)
    console.log(
      `${row.scene.padEnd(8)} #${run}  FCP ${row.fcp ?? '-'}  LCP ${row.lcp ?? '-'}  CLS ${row.cls} (all ${row.shiftsAll})  long tasks ${row.longTasks} (max ${row.longestTask}, total ${row.longTotal})  INP ${row.inp} ${row.inpWhat}`,
    )
    for (const shift of row.shiftWhat) console.log(`           shift ${shift}`)
  }
}
await browser.close()
const median = (list: number[]) => {
  const sorted = [...list].sort((a, b) => a - b)
  return sorted.length ? sorted[Math.floor(sorted.length / 2)] : null
}
for (const scene of only) {
  const of = rows.filter((row) => row.scene === scene)
  const pick = (key: keyof Row) => of.map((row) => row[key]).filter((value): value is number => typeof value === 'number')
  console.log(
    `median ${scene.padEnd(8)} FCP ${median(pick('fcp'))}  LCP ${median(pick('lcp'))}  CLS max ${Math.max(...pick('cls'))}  long tasks max ${Math.max(...pick('longTasks'))} (longest ${Math.max(...pick('longestTask'))})  INP max ${Math.max(...pick('inp'))}`,
  )
}
if (jsonOut) writeFileSync(jsonOut, JSON.stringify(rows, null, 2))
