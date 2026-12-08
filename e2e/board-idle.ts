// 2026-11-30 (ROADMAP Q5, docs/BOARD-PERF.md §2.2): what a board game's screen costs the main thread
// while nobody touches it: its animations (whose turn it is, a live dot, a button's sheen) and the
// computer players' moves. On a phone (390x844 at 3x, CPU slowed 4x) in a room against three computer
// players, 400 frames are counted, with the main thread's busy time in that span (DevTools'
// Performance.getMetrics: TaskDuration, and of it layout, style and script). A busy main thread is
// one a tap waits behind. `no-anim` measures the same screen with every animation and transition off:
// the difference is what the animations cost. Needs the built site on the Worker (see board-inp.ts).
//
//   npm run perf:idle -- promotion,kite [as-is,no-anim] [--base http://localhost:5281] [--screen fhd]
//
// 2026-12-08 (docs/BOARD-PERF.md): `--screen fhd` a full HD desktop (1920x1080, mouse, CPU not slowed)
import { chromium } from '@playwright/test'

const args = process.argv.slice(2)
const at = args.indexOf('--base')
const base = at >= 0 ? args[at + 1] : 'http://localhost:5281'
const desktop = args[args.indexOf('--screen') + 1] === 'fhd' && args.includes('--screen')
const plain = args.filter((arg, index) => !arg.startsWith('--') && args[index - 1] !== '--base' && args[index - 1] !== '--screen')
const games = (plain[0] ?? 'promotion').split(',')
const variants = (plain[1] ?? 'as-is,no-anim').split(',')

type Metrics = { metrics: { name: string; value: number }[] }
const metric = (from: Metrics, name: string) => from.metrics.find((one) => one.name === name)?.value ?? 0

const browser = await chromium.launch()
for (const game of games) {
  for (const variant of variants) {
    const context = await browser.newContext({
      locale: 'en-US',
      ...(desktop
        ? { viewport: { width: 1920, height: 1080 } }
        : { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true }),
    })
    await context.addInitScript(() => localStorage.setItem('tku-arcade.nickname', 'Ann'))
    const page = await context.newPage()
    const cdp = await context.newCDPSession(page)
    if (!desktop) await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
    const response = await page.request.post(`${base}/api/rooms`, {
      data: { gameId: game, bots: { count: 3, level: 'normal' } },
    })
    const { id } = (await response.json()) as { id: string }
    await page.goto(`${base}/r/${id}`)
    await page.locator('[data-game-stage]').waitFor()
    await page.waitForTimeout(3000)
    if (variant === 'no-anim') {
      await page.addStyleTag({
        content: '*, *::before, *::after { animation: none !important; transition: none !important }',
      })
    }
    await cdp.send('Performance.enable')
    const before = (await cdp.send('Performance.getMetrics')) as Metrics
    const frames = await page.evaluate(
      () =>
        new Promise<number[]>((resolve) => {
          const out: number[] = []
          let last = 0
          const tick = (now: number) => {
            if (last) out.push(now - last)
            last = now
            if (out.length < 400) requestAnimationFrame(tick)
            else resolve(out)
          }
          requestAnimationFrame(tick)
        }),
    )
    const after = (await cdp.send('Performance.getMetrics')) as Metrics
    const busy = (name: string) => Math.round((metric(after, name) - metric(before, name)) * 1000)
    const span = frames.reduce((sum, frame) => sum + frame, 0)
    console.log(
      `${game.padEnd(14)} ${variant.padEnd(8)} ${frames.length} frames in ${Math.round(span)} ms, >33 ms ${frames.filter((frame) => frame > 33.4).length}, busy ${busy('TaskDuration')} ms (${Math.round((busy('TaskDuration') / span) * 100)}%): layout ${busy('LayoutDuration')}, style ${busy('RecalcStyleDuration')}, script ${busy('ScriptDuration')}`,
    )
    await context.close()
  }
}
await browser.close()
