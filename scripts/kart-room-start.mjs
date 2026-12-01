// 2026-12-01 (docs/KART-NETCODE.md §28, ROADMAP Q4): a race room's start with two people, one of them
// on a slow phone, after the scene is made ready behind the loading screen (docs/KART-PERF.md §18):
// whether the room waits for the slow one, when each screen counts GO, and how smooth the opening
// is on the slow one. Needs the Worker (`npm run build` then `npm run preview -- --port 5263`).
//
//   node scripts/kart-room-start.mjs [--base http://localhost:5263] [--cpu 4] [--net 100,30]
//        [--bots 6] [--track riverside] [--quality medium] [--runs 2] [--watch]
//
// Ann hosts on a desktop-sized page at full speed; Bob joins on a phone-sized page (844x390@3) with
// the processor slowed `--cpu` times (CDP), both behind `--net` (round trip, jitter, ms; each
// WebSocket message each way half the round trip late plus up to the jitter, in order). The room
// gets `--bots` computer karts (run by Ann), an item race of one lap. Both pages and the room run on
// this machine, so Date.now() is one clock for all three: each screen's GO is put on it, and also
// read through the page's own reckoning of the room's clock (performance.now() + its offset).
import { chromium } from '@playwright/test'

const args = process.argv.slice(2)
const option = (name, fallback) => {
  const at = args.indexOf(`--${name}`)
  return at >= 0 && args[at + 1] ? args[at + 1] : fallback
}
const base = option('base', 'http://localhost:5263')
const cpuRate = Number(option('cpu', '4'))
const [netRtt, netJitter] = option('net', '0,0').split(',').map(Number)
const bots = Number(option('bots', '6'))
const track = option('track', 'riverside')
const quality = option('quality', 'medium')
const runs = Number(option('runs', '2'))
// `--watch`: a third page (a phone, as slow as Bob's) comes in 2 s after GO and watches the race
const watching = args.includes('--watch')

const browser = await chromium.launch({
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'],
})

/** Runs in the page: when the loading screen went, when "loaded" was sent, every frame's gap */
function watchStart([rtt, jitter]) {
  const marks = { loadedSent: null, loadingGone: null, loadingSeen: null }
  window.__startMarks = marks
  const Native = window.WebSocket
  const later = () => {
    let last = 0
    return (run) => {
      if (rtt <= 0 && jitter <= 0) return run()
      const at = Math.max(last, performance.now() + rtt / 2 + Math.random() * jitter)
      last = at
      setTimeout(run, at - performance.now())
    }
  }
  class Watched extends Native {
    constructor(...rest) {
      super(...rest)
      const out = later()
      const into = later()
      const send = this.send.bind(this)
      this.send = (data) => {
        // The last one: the host also sends its computer karts' (at once), then its own
        if (typeof data === 'string' && data.includes('"loaded"')) {
          marks.loadedSent = Date.now()
        }
        if (this.readyState !== 1) return send(data)
        out(() => {
          if (this.readyState === 1) send(data)
        })
      }
      let handler = null
      super.onmessage = (event) => into(() => handler?.call(this, event))
      Object.defineProperty(this, 'onmessage', {
        get: () => handler,
        set: (value) => {
          handler = value
        },
      })
    }
  }
  window.WebSocket = Watched
  new MutationObserver(() => {
    const cover = document.querySelector('[data-testid="kart-loading"]')
    if (cover && marks.loadingSeen === null) marks.loadingSeen = Date.now()
    if (!cover && marks.loadingSeen !== null && marks.loadingGone === null) marks.loadingGone = Date.now()
  }).observe(document, { subtree: true, childList: true })
}

async function newPage(screen, slow) {
  const context = await browser.newContext({
    viewport: screen === 'phone' ? { width: 844, height: 390 } : { width: 1280, height: 720 },
    deviceScaleFactor: screen === 'phone' ? 3 : 1,
    hasTouch: screen === 'phone',
    locale: 'en-US',
  })
  await context.addInitScript(watchStart, [netRtt, netJitter])
  await context.addInitScript((level) => {
    localStorage.setItem('tku-arcade.kart.quality', level)
    localStorage.setItem('tku-arcade.language', 'en')
    window.__kartJank = true
  }, quality)
  const page = await context.newPage()
  if (slow && cpuRate > 1) {
    const cdp = await context.newCDPSession(page)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpuRate })
  }
  return { context, page }
}

async function join(page, id, name) {
  await page.goto(`${base}/r/${id}?autopilot`)
  await page.getByRole('textbox', { name: 'Nickname' }).fill(name)
  await page.getByRole('textbox', { name: 'Nickname' }).press('Enter')
  await page.getByTestId('kart-lobby').waitFor({ timeout: 90_000 })
}

async function waitRacing(page) {
  await page.waitForFunction(() => window.__kartSpike?.jank?.go != null, undefined, {
    timeout: 120_000,
    polling: 100,
  })
}

/** What one page saw of the start, on Date.now()'s clock (ms) */
async function readStart(page) {
  return page.evaluate(() => {
    const log = window.__kartSpike.jank
    const race = window.__kartRace
    const origin = performance.timeOrigin
    const n = Math.min(log.count, log.gaps.length)
    const at = log.count - n
    const gaps = Array.from({ length: n }, (_, i) => log.gaps[(at + i) % log.gaps.length])
    const phases = Array.from({ length: n }, (_, i) => log.phases[(at + i) % log.phases.length])
    const goPerf = log.started + log.go
    return {
      marks: window.__startMarks,
      warmMs: window.__kartSpike.warmMs ?? null,
      // GO as this page counted it: on the wall's clock, and on its reckoning of the room's
      goWall: origin + goPerf,
      goRoom: race?.offset != null ? goPerf + race.offset : null,
      // The GO the room set (its clock, which is this machine's Date.now())
      goAt: race?.goAt ?? null,
      offsetError: race?.offset != null ? performance.now() + race.offset - Date.now() : null,
      revealWall: log.warmed != null ? origin + log.started + log.warmed : null,
      gaps,
      phases,
      long: log.long.map((frame) => ({ from: frame.from, gap: frame.gap, work: frame.work, draw: frame.draw, marks: frame.marks, phase: frame.phase })),
      tasks: log.tasks,
      warmed: log.warmed,
      go: log.go,
    }
  })
}

const PHASES = ['free', 'intro', 'countdown', 'racing', 'finished']
const round = (n) => (n === null || n === undefined ? null : Math.round(n))

function summarize(name, got) {
  const opening = got.gaps.filter((_, i) => ['intro', 'countdown'].includes(PHASES[got.phases[i]]))
  const nearGo = got.long.filter((frame) => Math.abs(frame.from - got.go) <= 2000)
  // The start boost's window: the last second before GO and a quarter after (shared/kart/timeTrial.ts)
  const inWindow = got.long.filter((frame) => frame.from + frame.gap >= got.go - 1000 && frame.from <= got.go + 250)
  return {
    name,
    warmMs: round(got.warmMs),
    loadingGone: got.marks.loadingGone,
    loadedSent: got.marks.loadedSent,
    goWall: got.goWall,
    goRoom: got.goRoom,
    goAt: got.goAt,
    // The first frame that drew the race after the room's GO, ms later (a frame's length at most)
    goLate: got.goRoom && got.goAt ? round(got.goRoom - got.goAt) : null,
    offsetError: round(got.offsetError),
    revealToGo: got.revealWall ? round(got.goWall - got.revealWall) : null,
    openingMax: round(Math.max(0, ...opening)),
    openingOver50: opening.filter((gap) => gap > 50).length,
    nearGoMax: round(Math.max(0, ...nearGo.map((frame) => frame.gap))),
    windowMax: round(Math.max(0, ...inWindow.map((frame) => frame.gap))),
  }
}

for (let run = 1; run <= runs; run++) {
  const ann = await newPage('desktop', false)
  const bob = await newPage('phone', true)
  const response = await ann.page.request.post(`${base}/api/rooms`, {
    data: { gameId: 'kart', options: { track, laps: 1, mode: 'items' } },
  })
  const { id } = await response.json()
  await join(ann.page, id, 'Ann')
  await join(bob.page, id, 'Bob')
  for (let count = 3; count <= bots + 2; count++) {
    await ann.page.getByTestId('kart-lobby-add-bot').click()
    await ann.page.getByTestId('kart-lobby-count').filter({ hasText: `${count}/8` }).waitFor()
  }
  await bob.page.getByTestId('kart-lobby-ready').click()
  await ann.page.getByRole('button', { name: 'Start game' }).waitFor()
  await ann.page.waitForTimeout(500)
  const startAt = Date.now()
  await ann.page.getByRole('button', { name: 'Start game' }).click()
  await Promise.all([waitRacing(ann.page), waitRacing(bob.page)])
  const [a, b] = await Promise.all([readStart(ann.page), readStart(bob.page)])
  const rows = [summarize('Ann (host, 1x)', a), summarize(`Bob (phone, cpu ${cpuRate}x)`, b)]
  const rel = (wall) => (wall ? `${((wall - startAt) / 1000).toFixed(2)} s` : '-')
  console.log(`\nrun ${run}: ${track} ${quality}, ${bots} bots, net ${netRtt},${netJitter}`)
  for (const row of rows) {
    console.log(
      `  ${row.name}: warm ${row.warmMs} ms, loading gone ${rel(row.loadingGone)}, loaded sent ${rel(row.loadedSent)},`,
      `GO frame ${rel(row.goWall)} (room clock ${row.goRoom ? rel(row.goRoom) : '-'}, ${row.goLate} ms after the room's GO),`,
      `clock off ${row.offsetError} ms;`,
      `reveal to GO ${row.revealToGo} ms; opening max ${row.openingMax} ms, >50 ${row.openingOver50};`,
      `GO±2s max ${row.nearGoMax} ms; start window max ${row.windowMax} ms`,
    )
  }
  const lastLoaded = Math.max(rows[0].loadedSent ?? 0, rows[1].loadedSent ?? 0)
  console.log(
    `  room GO ${rel(rows[0].goAt)}, ${Math.round(rows[0].goAt - lastLoaded)} ms after the last "loaded";`,
    `GO frames apart: wall ${Math.round(Math.abs(rows[0].goWall - rows[1].goWall))} ms,`,
    `room clock ${rows[0].goRoom && rows[1].goRoom ? Math.round(Math.abs(rows[0].goRoom - rows[1].goRoom)) : '-'} ms;`,
    `clocks apart ${Math.abs((rows[0].offsetError ?? 0) - (rows[1].offsetError ?? 0))} ms`,
  )
  if (args.includes('--verbose')) {
    // The slow page's long frames from the loading screen's going to just after GO
    const from = b.warmed
    console.log('  Bob long frames (ms from reveal: gap/work/draw phase marks):')
    for (const frame of b.long.filter((one) => one.from >= from - 100 && one.from <= b.go + 2500)) {
      console.log(
        `    ${Math.round(frame.from - from)}: ${Math.round(frame.gap)}/${Math.round(frame.work)}/${Math.round(frame.draw)}`,
        `${frame.phase} ${frame.marks.join(',')}`,
      )
    }
    const tasks = b.tasks.filter((task) => task.start >= from - 100 && task.start <= b.go + 2500)
    console.log('  Bob long tasks:', tasks.map((task) => `${Math.round(task.start - from)}+${Math.round(task.duration)}`).join(' '))
  }
  if (watching) {
    // Someone who comes in during the race: from the nickname to the race on screen (the loading
    // screen gone), while the room races on without waiting for this page
    const cara = await newPage('phone', true)
    await cara.page.waitForTimeout(Math.max(0, rows[0].goAt + 2000 - Date.now()))
    await cara.page.goto(`${base}/r/${id}`)
    await cara.page.getByRole('textbox', { name: 'Nickname' }).fill('Cara')
    const joined = Date.now()
    await cara.page.getByRole('textbox', { name: 'Nickname' }).press('Enter')
    await cara.page.getByTestId('kart-spectate').waitFor({ timeout: 120_000 })
    const spectating = Date.now()
    await cara.page.waitForFunction(() => window.__startMarks.loadingGone !== null, undefined, { timeout: 120_000 })
    const shown = await cara.page.evaluate(() => window.__startMarks.loadingGone)
    console.log(
      `  Cara (watching, phone, cpu ${cpuRate}x) came in ${((joined - rows[0].goAt) / 1000).toFixed(1)} s after GO:`,
      `watch screen in ${spectating - joined} ms, race on screen in ${shown - joined} ms`,
    )
    await cara.context.close()
  }
  await ann.context.close()
  await bob.context.close()
}
await browser.close()
