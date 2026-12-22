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
  const { context, page } = await fresh(browser)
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

const browser = await chromium.launch()
const rows: Row[] = []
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
