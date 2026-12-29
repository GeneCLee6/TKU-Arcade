// 2026-12-28 (docs/BOARD-PERF.md §36): every board game's commonest taps, each timed. board-inp.ts
// clicks at random and reports a game's worst; this one groups the taps by what was tapped (a card, a
// cell, a named button: the element's test id, label or text with its numbers taken out) and taps
// each kind the page offers in turn, the kind with the fewest taps so far first, so that every kind a
// game shows often gets five or more. Per tap: the interaction's longest event (Event Timing, input to
// the next paint, under 16 ms not reported), and the long tasks and frames over 33 ms until the next.
// The room is made as in board-idle.ts and board-inp.ts (computer players where the game has them,
// otherwise the fewest people it takes, the others playing random legal moves through their sockets).
// Taps that do not make a move are fine; after two rounds with no move, a legal move is sent for the
// page's own seat so that the game goes on.
//
//   npm run build && npx vite preview --port 5281
//   npm run perf:census -- [--games promotion,holdem] [--cache cold|warm] [--taps 30] [--screen fhd]
//        [--base http://localhost:5281] [--json out.json]
//
// `--cache warm` opens a room of the same game once in the same browser context first (scripts,
// styles, fonts and images cached, the same as a second game); `cold` (the default) starts with an
// empty cache. Real GPU (ANGLE D3D11), the CPU not slowed, animations on.
import { writeFileSync } from 'node:fs'
import { chromium, type Browser, type BrowserContext, type Page } from '@playwright/test'
import { Seat, seeded } from './sweep.ts'

const args = process.argv.slice(2)
const option = (name: string, fallback: string) => {
  const at = args.indexOf(`--${name}`)
  return at >= 0 && args[at + 1] ? args[at + 1] : fallback
}
const base = option('base', 'http://localhost:5281')
const taps = Number(option('taps', '30'))
const cache = option('cache', 'cold')
const jsonOut = option('json', '')

/** As board-inp.ts */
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
const games = option('games', Object.keys(GAMES).join(',')).split(',')

const SCREENS = {
  fhd: { viewport: { width: 1920, height: 1080 } },
  desktop: { viewport: { width: 1280, height: 720 } },
} as const
const screen = option('screen', 'fhd') as keyof typeof SCREENS

/** Runs in the measured page before anything else: everything marked with the tap it came after */
function measure() {
  const w = window as unknown as {
    __mark: string
    __perf: {
      events: { id: number; ms: number; mark: string }[]
      longs: { ms: number; mark: string }[]
      loafs: { ms: number; script: number; layout: number; mark: string; scripts: string[] }[]
      frames: { ms: number; mark: string }[]
      zooms: { zoom: string; mark: string }[]
    }
  }
  w.__mark = 'load'
  w.__perf = { events: [], longs: [], loafs: [], frames: [], zooms: [] }
  // (The game drawn smaller to fit the stage, GameLayout's fitZoom: each change, after which tap)
  new MutationObserver((list) => {
    for (const change of list) {
      const element = change.target as HTMLElement
      const stage = element.parentElement
      if (!stage?.hasAttribute('data-game-stage')) continue
      // --sizes: the stage and the game's height right after (a layout of its own: not for timing runs)
      const size = (window as unknown as { __zoomSizes?: boolean }).__zoomSizes
        ? ` stage ${stage.clientWidth}x${stage.clientHeight} game ${Math.round(element.getBoundingClientRect().height)} [${[
            ...new Set([...element.querySelectorAll('[data-testid], section, h2, h3')].map((one) => one.getAttribute('data-testid') ?? `${one.tagName.toLowerCase()} ${Math.round(one.getBoundingClientRect().height)}`)),
          ].join(' ')}]`
        : ''
      w.__perf.zooms.push({ zoom: (element.style.zoom || '1') + size, mark: w.__mark })
    }
  }).observe(document, { attributes: true, attributeFilter: ['style'], subtree: true })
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
      if (event.interactionId) w.__perf.events.push({ id: event.interactionId, ms: event.duration, mark: w.__mark })
    },
    { durationThreshold: 16 },
  )
  observe('longtask', (entry) => w.__perf.longs.push({ ms: entry.duration, mark: w.__mark }))
  observe('long-animation-frame', (entry) => {
    const frame = entry as PerformanceEntry & {
      styleAndLayoutStart: number
      scripts: { sourceURL: string; sourceFunctionName: string; invoker: string; duration: number }[]
    }
    w.__perf.loafs.push({
      ms: frame.duration,
      script: frame.scripts.reduce((sum, script) => sum + script.duration, 0),
      layout: frame.startTime + frame.duration - frame.styleAndLayoutStart,
      mark: w.__mark,
      scripts: frame.scripts
        .filter((script) => script.duration > 10)
        .map((script) => `${script.invoker} ${script.sourceFunctionName || '?'}@${script.sourceURL.replace(/^.*\//, '')} ${Math.round(script.duration)}ms`),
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
  zooms: { zoom: string; mark: string }[]
  events: { id: number; ms: number; mark: string }[]
  longs: { ms: number; mark: string }[]
  loafs: { ms: number; script: number; layout: number; mark: string; scripts: string[] }[]
  frames: { ms: number; mark: string }[]
}

const mark = (page: Page, what: string) => page.evaluate((value) => ((window as unknown as { __mark: string }).__mark = value), what)

/**
 * Buttons a person would press in a game: not the ones that leave or end the room, nor the screen's
 * own (sound, zoom, sitting out, a player's card)
 */
const AWAY =
  /leave|dissolve|lobby|end (the )?game|new game|restart|close the room|full ?screen|report|copy|share|rules|emote|chat|sound|music|zoom|^fit$|sit out|stop after|i'm back|keep playing|\(cpu\)|^.?.?(ann|bob|cy|dee)$|settings|help|how to play/i

/** What can be tapped on a game's screen: buttons and their kin, and focusable cells and cards */
const TAPPABLE =
  'button, [role="button"], [role="radio"], [role="option"], [role="tab"], [role="checkbox"], input[type="checkbox"], [data-cell][tabindex="0"], [tabindex="0"]:not(div[data-game-stage]), input[type="text"], input:not([type]), textarea'

/**
 * What kind of thing an element is: its own test id or data-cell, else its label or text with the
 * numbers and names taken out, under the nearest test id around it
 */
function kindOf(element: Element): string {
  const tidy = (text: string) =>
    text
      .replace(/\s+/g, ' ')
      .replace(/“[^”]*”/g, '“*”')
      .replace(/[\d.,:]+/g, '#')
      .replace(/\b(Ann|Bob|Cy|Dee)\b/g, '@')
      .trim()
      .slice(0, 24)
  const role = element.getAttribute('role') ?? element.tagName.toLowerCase()
  const own = element.getAttribute('data-testid')
  if (own) return `${role} [${tidy(own)}]`
  if (element.hasAttribute('data-cell')) return `${role} [cell]`
  const around = element.parentElement?.closest('[data-testid]')?.getAttribute('data-testid')
  const label = element.getAttribute('aria-label') ?? element.textContent ?? ''
  // (A word of the game's own, a card's or a cell's: one kind, whatever the word)
  const text = element.tagName === 'INPUT' || element.tagName === 'TEXTAREA' ? 'text field' : /[A-Za-z]/.test(label) ? tidy(label) : '*'
  return `${around ? `${tidy(around)} > ` : ''}${role} "${text}"`
}

type Tap = { kind: string; ms: number; longs: number; longest: number; janky: number; script: number; scripts: string[] }

async function person(browser: Browser, name: string, measured: boolean): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ locale: 'en-US', ...(measured ? SCREENS[screen] : SCREENS.desktop) })
  await context.addInitScript((value) => localStorage.setItem('tku-arcade.nickname', value), name)
  if (measured) {
    if (args.includes('--sizes')) await context.addInitScript('window.__zoomSizes = true')
    await context.addInitScript(measure)
    await context.addInitScript(`window.__kindOf = ${kindOf.toString()}`)
  }
  return { context, page: await context.newPage() }
}

async function newRoom(page: Page, gameId: string): Promise<string> {
  const spec = GAMES[gameId]
  const request = 'bots' in spec ? { gameId, bots: { count: spec.bots, level: 'normal' } } : { gameId }
  const response = await page.request.post(`${base}/api/rooms`, { data: request })
  if (!response.ok()) throw new Error(`${gameId}: room ${response.status()}`)
  return ((await response.json()) as { id: string }).id
}

let shots = 0
async function census(browser: Browser, gameId: string, pick: (n: number) => number) {
  const spec = GAMES[gameId]
  const people: { context: BrowserContext; page: Page }[] = []
  const host = await person(browser, 'Ann', true)
  people.push(host)
  if (cache === 'warm') {
    // The same game once, then left: its code and art are in the cache
    const warm = await newRoom(host.page, gameId)
    await host.page.goto(`${base}/r/${warm}`)
    await host.page.getByRole('heading', { name: 'Seats' }).or(host.page.locator('[data-game-stage]')).first().waitFor({ timeout: 20_000 })
    await host.page.waitForTimeout(1500)
    await host.page.goto(`${base}/`)
  }
  const hostSeat = new Seat(host.page, 'Ann')
  await hostSeat.relay()
  const seats = [hostSeat]
  const id = await newRoom(host.page, gameId)
  await host.page.goto(`${base}/r/${id}`)
  if ('people' in spec) {
    for (let index = 1; index < spec.people; index++) {
      const name = ['Bob', 'Cy', 'Dee'][index - 1]
      const other = await person(browser, name, false)
      const seat = new Seat(other.page, name)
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
  await host.page.waitForTimeout(2500)
  // --shot <prefix>: the screen as the game first shows it, and the zoom it was drawn at
  const shot = option('shot', '')
  let start = ''
  if (shot !== '') {
    await host.page.screenshot({ path: `${shot}-${gameId}-${++shots}.png` })
    start = await host.page.evaluate(() => {
      const box = document.querySelector('[data-game-stage] > *') as HTMLElement | null
      const rect = box?.getBoundingClientRect()
      return `zoom ${box?.style.zoom || '1'} game ${Math.round(rect?.width ?? 0)}x${Math.round(rect?.height ?? 0)}`
    })
  }
  const counts = new Map<string, number>()
  const marks: string[] = []
  let stuck = 0
  // Up to `taps` taps, or 75 s: waiting for the page's own turn when nothing can be tapped
  const until = Date.now() + 75_000
  let lastRev = hostSeat.rev
  for (let n = 0; marks.length < taps && Date.now() < until; n++) {
    // A game over before its taps are done: a rematch (the people's games end fast)
    if (hostSeat.view?.game?.over) {
      await mark(host.page, 'rematch')
      const again = host.page.getByRole('button', { name: /rematch|play again/i }).first()
      if (!(await again.click({ timeout: 3000 }).then(() => true, () => false))) break
      await host.page.waitForTimeout(3000)
      continue
    }
    // What can be tapped now, by kind
    // (On the game's screen and its dock, and in a dialog it opened: a sheet, a picker)
    const found = await host.page.evaluate(([away, tappable]) => {
      document.querySelectorAll('[data-census]').forEach((one) => one.removeAttribute('data-census'))
      const shown = (one: Element) => {
        const box = one.getBoundingClientRect()
        return box.width > 0 && box.height > 0 && box.right > 0 && box.left < innerWidth && box.bottom > 0 && box.top < innerHeight && one.checkVisibility({ opacityProperty: true, visibilityProperty: true })
      }
      // (A modal one: what is under it cannot be tapped)
      const modal = [...document.querySelectorAll('[role="dialog"][aria-modal="true"], dialog[open]')].filter(shown)
      const stage = document.querySelector('[data-game-stage]')
      const sheets = [...document.querySelectorAll('[role="dialog"]')].filter((one) => shown(one) && !stage?.contains(one))
      // (The dock under the game holds some games' main buttons: holdem's bets)
      const dock = document.querySelector('[data-dock]')
      const scopes = modal.length > 0 ? modal : [stage, dock, ...sheets].filter(Boolean)
      const out: { at: number; kind: string }[] = []
      let at = 0
      for (const scope of scopes as Element[]) {
        for (const element of scope.querySelectorAll(tappable)) {
          if ((element as HTMLButtonElement).disabled || element.getAttribute('aria-disabled') === 'true') continue
          const box = element.getBoundingClientRect()
          if (box.width < 2 || box.height < 2 || box.bottom < 0 || box.top > innerHeight) continue
          const text = element.getAttribute('aria-label') ?? element.textContent ?? ''
          if (new RegExp(away, 'i').test(text)) continue
          element.setAttribute('data-census', String(at))
          out.push({ at: at++, kind: (window as unknown as { __kindOf: (e: Element) => string }).__kindOf(element) })
        }
      }
      return out
    }, [AWAY.source, TAPPABLE])
    if (args.includes('--debug')) console.log(`  [${n}] rev ${hostSeat.rev} legal ${hostSeat.legal.length} status ${hostSeat.view?.room.status} found ${found.map((one) => one.kind).join(' | ').slice(0, 200)}`)
    if (found.length > 0) {
      const fewest = Math.min(...found.map((one) => counts.get(one.kind) ?? 0))
      const choices = found.filter((one) => (counts.get(one.kind) ?? 0) === fewest)
      const chosen = choices[pick(choices.length)]
      const label = `tap#${n}#${chosen.kind}`
      marks.push(label)
      await mark(host.page, label)
      const target = host.page.locator(`[data-census="${chosen.at}"]`)
      // (A text field: a word typed and sent, each key an interaction)
      const clicked = chosen.kind.endsWith('"text field"')
        ? await target
            .click({ timeout: 1500 })
            .then(async () => {
              await host.page.keyboard.type('river', { delay: 80 })
              await host.page.keyboard.press('Enter')
              return true
            })
            .catch(() => false)
        : await target
            .click({ timeout: 1500 })
            .then(() => true)
            .catch(() => false)
      if (clicked) counts.set(chosen.kind, (counts.get(chosen.kind) ?? 0) + 1)
      else marks.pop()
      await host.page.waitForTimeout(450)
    }
    await mark(host.page, 'between')
    // (Taps that made no move for a while, with a move to make: one is sent, and the game goes on)
    if (hostSeat.rev !== lastRev) {
      lastRev = hostSeat.rev
      stuck = 0
    } else if (hostSeat.legal.length > 0 && ++stuck >= 10) {
      hostSeat.send(hostSeat.legal[pick(hostSeat.legal.length)])
      stuck = 0
    }
    await host.page.waitForTimeout(found.length > 0 ? 250 : 500)
  }
  playing = false
  await others
  const perf = (await host.page.evaluate(() => (window as unknown as { __perf: Perf }).__perf)) as Perf
  const tapsDone: Tap[] = marks.map((label) => {
    const events = perf.events.filter((one) => one.mark === label)
    const longs = perf.longs.filter((one) => one.mark === label)
    const loafs = perf.loafs.filter((one) => one.mark === label)
    return {
      kind: label.split('#').slice(2).join('#'),
      ms: Math.round(Math.max(0, ...events.map((one) => one.ms))),
      longs: longs.length,
      longest: Math.round(Math.max(0, ...longs.map((one) => one.ms))),
      janky: perf.frames.filter((one) => one.mark === label && one.ms > 33.4).length,
      script: Math.round(Math.max(0, ...loafs.map((one) => one.script))),
      scripts: loafs.flatMap((one) => one.scripts),
    }
  })
  // Over the whole game screen (from the first tap): INP, long tasks, frames over 33 ms
  const inGame = (one: { mark: string }) => one.mark !== 'load'
  const byId = new Map<number, number>()
  for (const event of perf.events.filter(inGame)) byId.set(event.id, Math.max(byId.get(event.id) ?? 0, event.ms))
  const frames = perf.frames.filter(inGame)
  const row = {
    game: gameId,
    cache,
    screen,
    inp: Math.round(Math.max(0, ...byId.values())),
    interactions: byId.size,
    over100: tapsDone.filter((one) => one.ms > 100).length,
    longTasks: perf.longs.filter(inGame).length,
    longestTask: Math.round(Math.max(0, ...perf.longs.filter(inGame).map((one) => one.ms))),
    frames: frames.length,
    janky: frames.filter((one) => one.ms > 33.4).length,
    longestFrame: Math.round(Math.max(0, ...frames.map((one) => one.ms))),
    // (Where the long tasks and the frames over 50 ms fell: after which tap, or between taps)
    longAt: perf.longs.filter(inGame).map((one) => `${Math.round(one.ms)} ${one.mark}`),
    framesAt: frames.filter((one) => one.ms > 50).map((one) => `${Math.round(one.ms)} ${one.mark}`),
    start,
    zoomsAt: perf.zooms.filter(inGame).map((one) => `${one.zoom} ${one.mark}`),
    loafsAt: perf.loafs.filter((one) => inGame(one) && one.ms > 50).map((one) => `${Math.round(one.ms)} ${one.mark} ${one.scripts.join(', ')}`),
    kinds: [...new Set(tapsDone.map((one) => one.kind))]
      .map((kind) => {
        const these = tapsDone.filter((one) => one.kind === kind)
        const sorted = these.map((one) => one.ms).sort((a, b) => a - b)
        return {
          kind,
          n: these.length,
          median: sorted[Math.floor(sorted.length / 2)],
          max: sorted.at(-1) ?? 0,
          longs: these.reduce((sum, one) => sum + one.longs, 0),
          janky: these.reduce((sum, one) => sum + one.janky, 0),
        }
      })
      .sort((a, b) => b.n - a.n),
    slowest: tapsDone
      .filter((one) => one.ms > 100 || one.longs > 0)
      .map((one) => ({ kind: one.kind, ms: one.ms, longest: one.longest, script: one.script, scripts: one.scripts.slice(0, 4) })),
  }
  for (const one of people) await one.context.close()
  return row
}

const browser = await chromium.launch({
  args: [
    '--use-angle=d3d11',
    '--enable-gpu',
    '--ignore-gpu-blocklist',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
    '--disable-background-timer-throttling',
  ],
})
const rows = []
for (const game of games) {
  const pick = seeded(game.length * 977 + (cache === 'warm' ? 1 : 0))
  try {
    const row = await census(browser, game, pick)
    rows.push(row)
    console.log(
      `${row.game.padEnd(14)} ${row.cache} INP ${String(row.inp).padStart(4)} ms over ${row.interactions}, taps >100 ms ${row.over100}, long tasks ${row.longTasks} (max ${row.longestTask}), frames >33 ms ${row.janky}/${row.frames} (max ${row.longestFrame})`,
    )
    for (const kind of row.kinds) {
      console.log(`    ${kind.kind.padEnd(40)} n ${kind.n} median ${kind.median} max ${kind.max} long tasks ${kind.longs} >33 ${kind.janky}`)
    }
    for (const slow of row.slowest) console.log(`    slow: ${JSON.stringify(slow)}`)
    if (jsonOut) writeFileSync(jsonOut, JSON.stringify(rows, null, 2))
  } catch (error) {
    console.log(`${game.padEnd(14)} failed: ${(error as Error).message.split('\n')[0]}`)
  }
}
await browser.close()
