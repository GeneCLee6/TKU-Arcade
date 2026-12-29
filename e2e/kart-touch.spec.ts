import AxeBuilder from '@axe-core/playwright'
import { expect, test, type CDPSession, type Page } from '@playwright/test'
import { manualClock, step, stepUntil } from './kartClock.ts'

// Touch controls (owner 2026-11-17; docs/ARCHITECTURE.md §4.25): a phone drives with buttons on the
// screen. Real touches through the Chrome DevTools Protocol, several fingers at once, on two phone
// sizes held sideways: a whole time trial on the test oval by touch alone, the buttons in reach and
// clear of the HUD, the page never scrolling or zooming, the drift gesture, the settings, and the
// buttons giving way to a keyboard. Headless Chromium draws with a software renderer (the flag lets
// it): slow, but the physics keeps time.
test.use({ launchOptions: { args: ['--enable-unsafe-swiftshader'] } })

interface Reading {
  frames: number
  crossings: number
  state: {
    x: number
    z: number
    heading: number
    vx: number
    vz: number
    drifting: boolean
    miniSeconds: number
    releaseWindow: number
    burstReady: boolean
    slideDirection: number
  }
  input: { throttle: boolean; brake: boolean; steer: number; drift: boolean; boost: boolean }
}

const reading = (page: Page): Promise<Reading> =>
  page.evaluate(() => (window as unknown as { __kartSpike: Reading }).__kartSpike)

interface Point {
  x: number
  y: number
}

/** Fingers on the touch screen, each with its own id, through the DevTools Protocol */
class Fingers {
  private readonly on = new Map<number, Point>()
  private readonly client: CDPSession
  constructor(client: CDPSession) {
    this.client = client
  }

  private points() {
    return [...this.on].map(([id, at]) => ({ ...at, id }))
  }

  async down(id: number, at: Point) {
    this.on.set(id, at)
    await this.client.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: this.points(),
    })
  }

  async move(id: number, at: Point) {
    this.on.set(id, at)
    await this.client.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: this.points(),
    })
  }

  async up(id: number) {
    const at = this.on.get(id)
    if (!at) return
    this.on.delete(id)
    await this.client.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: [{ ...at, id }],
    })
  }

  async tap(id: number, at: Point) {
    await this.down(id, at)
    await this.up(id)
  }

  has(id: number) {
    return this.on.has(id)
  }
}

async function centre(page: Page, testId: string): Promise<Point> {
  const box = await page.getByTestId(testId).boundingBox()
  if (!box) throw new Error(`${testId} is not on the screen`)
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

type Box = { x: number; y: number; width: number; height: number }
const overlap = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

/** The test oval's centre line (shared/kart/tracks/testOval.ts), to steer at */
function ovalLine(): Point[] {
  const points: { x: number; z: number }[] = []
  const radius = 50
  const half = 80
  const arcSteps = Math.round((Math.PI * radius) / 8)
  for (let z = half; z > -half; z -= 8) points.push({ x: -radius, z })
  for (let i = 0; i < arcSteps; i++) {
    const angle = Math.PI - (Math.PI * i) / arcSteps
    points.push({ x: radius * Math.cos(angle), z: -half - radius * Math.sin(angle) })
  }
  for (let z = -half; z < half; z += 8) points.push({ x: radius, z })
  for (let i = 0; i < arcSteps; i++) {
    const angle = (Math.PI * i) / arcSteps
    points.push({ x: radius * Math.cos(angle), z: half + radius * Math.sin(angle) })
  }
  return points.map(({ x, z }) => ({ x, y: z }))
}

const wrap = (angle: number) => angle - 2 * Math.PI * Math.round(angle / (2 * Math.PI))

/** As long as the loading screen may take on a busy machine; the page shows its progress meanwhile */
const LOADING_MS = 45_000

async function openTrial(
  page: Page,
  locale: 'en' | 'zh-TW',
  settings?: object,
  path = '/kart?track=oval',
) {
  await page.addInitScript(
    ({ locale, settings }) => {
      localStorage.setItem('tku-arcade.kart.quality', 'low')
      localStorage.setItem('tku-arcade.language', locale)
      if (settings) localStorage.setItem('tku-arcade.kart.touch', JSON.stringify(settings))
    },
    { locale, settings },
  )
  // Loading is not the test's own work: it gets its own allowance on top of the test's time
  test.info().setTimeout(test.info().timeout + LOADING_MS)
  await page.goto(path)
  // 2026-11-22 (#131): the race's chunks load behind a loading screen first (#128), and only then is
  // there a canvas. That takes about 2 s on an idle machine and several times that on a busy one (the
  // whole suite in one go, other work on the machine): what to wait for is the race drawing, as long
  // as loading takes, not a canvas within the default 5 s
  await drawing(page)
  await expect(page.locator('canvas[data-engine]')).toBeVisible()
  await expect(page.getByTestId('kart-touch')).toBeVisible()
}

/** Waits for the race to draw: its loop, and the keys it listens to, have started */
async function drawing(page: Page) {
  await expect
    .poll(() => page.evaluate(() => (window as { __kartSpike?: Reading }).__kartSpike?.frames ?? 0), {
      timeout: LOADING_MS,
    })
    .toBeGreaterThan(5)
}

const noScroll = (page: Page) =>
  page.evaluate(() => ({
    x: window.scrollX,
    y: window.scrollY,
    wide: document.documentElement.scrollWidth - window.innerWidth,
    tall: document.documentElement.scrollHeight - window.innerHeight,
    zoom: window.visualViewport?.scale ?? 1,
  }))

for (const [width, height] of [
  [844, 390],
  [667, 375],
]) {
  test.describe(`a phone held sideways, ${width}×${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch: true, isMobile: true })

    test('the buttons are in reach, at least 48 px, clear of the HUD and the map', async ({
      page,
    }, testInfo) => {
      await openTrial(page, 'en')
      const ids = [
        'kart-touch-left',
        'kart-touch-right',
        'kart-touch-gas',
        'kart-touch-brake',
        'kart-touch-drift',
        'kart-touch-boost',
        'kart-touch-reset',
        'kart-touch-settings',
      ]
      const hud = (await page.getByTestId('kart-hud').boundingBox())!
      const map = (await page.getByRole('img', { name: 'Track map' }).boundingBox())!
      const clock = (await page.getByTestId('kart-race-clock').boundingBox())!
      for (const id of ids) {
        const box = (await page.getByTestId(id).boundingBox())!
        expect(box.width, id).toBeGreaterThanOrEqual(48)
        expect(box.height, id).toBeGreaterThanOrEqual(48)
        expect(box.x, id).toBeGreaterThanOrEqual(0)
        expect(box.y, id).toBeGreaterThanOrEqual(0)
        expect(box.x + box.width, id).toBeLessThanOrEqual(width)
        expect(box.y + box.height, id).toBeLessThanOrEqual(height)
        expect(overlap(box, hud), `${id} over the HUD`).toBe(false)
        expect(overlap(box, map), `${id} over the map`).toBe(false)
        expect(overlap(box, clock), `${id} over the clock`).toBe(false)
      }
      // Time trials have no items
      await expect(page.getByTestId('kart-touch-item')).toHaveCount(0)
      // Nothing for axe, with the buttons and with their settings open
      // The buttons and their panel are what this is about: axe over the whole page under a running
      // race (software WebGL drawing every frame) took most of the test's 30 s on a busy machine
      const problems = async () => {
        const { violations } = await new AxeBuilder({ page })
          .include('[data-testid="kart-touch"]')
          .include('[data-testid="kart-touch-panel"]')
          .analyze()
        return violations.map(({ id, nodes }) => ({ id, nodes: nodes.map((node) => node.target) }))
      }
      expect(await problems()).toEqual([])
      await page.getByTestId('kart-touch-settings').tap()
      await expect(page.getByTestId('kart-touch-panel')).toBeVisible()
      expect(await problems()).toEqual([])
      await page.getByTestId('kart-touch-panel').getByRole('button', { name: 'Close' }).tap()
      await testInfo.attach(`touch-${width}-en`, {
        body: await page.screenshot(),
        contentType: 'image/png',
      })
    })

    test('several fingers at once: drift, steer and gas; the page never scrolls or zooms', async ({
      page,
    }) => {
      await openTrial(page, 'en', { autoThrottle: false })
      const fingers = new Fingers(await page.context().newCDPSession(page))
      await fingers.down(1, await centre(page, 'kart-touch-gas'))
      await fingers.down(2, await centre(page, 'kart-touch-left'))
      await fingers.down(3, await centre(page, 'kart-touch-drift'))
      await expect
        .poll(async () => (await reading(page)).input)
        .toMatchObject({ throttle: true, drift: true, steer: -1 })
      await expect(page.locator('[data-pressed="true"]')).toHaveCount(3)
      // The steering thumb slides over to the right button: it steers right without lifting
      await fingers.move(2, await centre(page, 'kart-touch-right'))
      await expect.poll(async () => (await reading(page)).input.steer).toBe(1)
      await fingers.up(2)
      await fingers.up(3)
      await expect
        .poll(async () => (await reading(page)).input)
        .toMatchObject({ throttle: true, drift: false, steer: 0 })
      await fingers.up(1)
      await expect.poll(async () => (await reading(page)).input.throttle).toBe(false)

      // Swipes and double taps on the race and on the buttons: no scroll, no zoom
      const middle = { x: width / 2, y: height / 3 }
      for (const at of [middle, await centre(page, 'kart-touch-boost')]) {
        await fingers.down(4, at)
        await fingers.move(4, { x: at.x, y: at.y - 120 })
        await fingers.move(4, { x: at.x - 120, y: at.y + 60 })
        await fingers.up(4)
        await fingers.tap(4, at)
        await fingers.tap(4, at)
      }
      // A long press on a button: no text picked, no menu
      await fingers.down(5, await centre(page, 'kart-touch-gas'))
      await page.waitForTimeout(900)
      await fingers.up(5)
      expect(await page.evaluate(() => window.getSelection()?.toString() ?? '')).toBe('')
      expect(await noScroll(page)).toEqual({ x: 0, y: 0, wide: 0, tall: 0, zoom: 1 })
    })
  })
}

test.describe('a whole time trial by touch', () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true })

  test('three laps of the oval: steering buttons and gas, no keys', async ({ page }) => {
    test.setTimeout(240_000)
    await openTrial(page, 'en', { autoThrottle: false })
    const fingers = new Fingers(await page.context().newCDPSession(page))
    const at = {
      left: await centre(page, 'kart-touch-left'),
      right: await centre(page, 'kart-touch-right'),
      gas: await centre(page, 'kart-touch-gas'),
    }
    const line = ovalLine()
    const STEER = 1
    const GAS = 2
    let steering: 'left' | 'right' | null = null
    const deadline = Date.now() + 200_000
    while (Date.now() < deadline) {
      if (await page.getByTestId('kart-results').isVisible()) break
      const { state } = await reading(page)
      let nearest = 0
      let best = Infinity
      line.forEach((point, index) => {
        const distance = Math.hypot(point.x - state.x, point.y - state.z)
        if (distance < best) {
          best = distance
          nearest = index
        }
      })
      const target = line[(nearest + 4) % line.length]!
      const turn = wrap(Math.atan2(target.x - state.x, -(target.y - state.z)) - state.heading)
      const speed = Math.hypot(state.vx, state.vz)
      const want = turn > 0.06 ? 'right' : turn < -0.06 ? 'left' : null
      if (want !== steering) {
        if (want === null) await fingers.up(STEER)
        else if (steering === null) await fingers.down(STEER, at[want])
        // Slid across, as a thumb would
        else await fingers.move(STEER, at[want])
        steering = want
      }
      const gas = speed < (Math.abs(turn) > 0.3 ? 20 : 32)
      if (gas && !fingers.has(GAS)) await fingers.down(GAS, at.gas)
      if (!gas && fingers.has(GAS)) await fingers.up(GAS)
      await page.waitForTimeout(30)
    }
    await expect(page.getByTestId('kart-results')).toBeVisible()
    expect((await reading(page)).crossings).toBeGreaterThanOrEqual(4)
    expect(await noScroll(page)).toEqual({ x: 0, y: 0, wide: 0, tall: 0, zoom: 1 })
  })
})

test.describe('the drift by touch, the settings and the keyboard', () => {
  test.use({ viewport: { width: 667, height: 375 }, hasTouch: true, isMobile: true })

  test('hold drift and steer, let go, steer back, tap gas: an instant boost', async ({ page }) => {
    test.setTimeout(90_000)
    // The test yard, room to drift in circles. The automatic throttle: the engine runs once a button
    // has been pressed. 2026-12-29: on the test's clock (kartClock.ts): the drift held 700 ms of the
    // wall clock was sometimes not deep enough on a busy machine, and the slide-out's window is half
    // a second of race. Each step now is the race's own, however slowly the page draws
    await manualClock(page)
    await openTrial(page, 'en', undefined, '/kart/spike')
    const fingers = new Fingers(await page.context().newCDPSession(page))
    // A press and a release a few steps apart: both seen by the race, as a finger's tap is
    const tap = async (id: number, at: Point) => {
      await fingers.down(id, at)
      await step(page, 3)
      await fingers.up(id)
    }
    await tap(1, await centre(page, 'kart-touch-gas'))
    expect(await stepUntil(page, (state) => Math.hypot(state.vx, state.vz) > 20)).toBe(true)
    // Hold DRIFT with the steering: the right thumb holds no gas, the drift keeps it on
    await fingers.down(2, await centre(page, 'kart-touch-right'))
    await fingers.down(3, await centre(page, 'kart-touch-drift'))
    expect(await stepUntil(page, (state) => state.drifting)).toBe(true)
    // Deep enough: the HUD says the instant boost is earned, and nothing has fired
    expect(await stepUntil(page, (state) => state.burstReady === true)).toBe(true)
    await step(page, 1)
    await expect(page.getByTestId('kart-dash')).toHaveAttribute('data-state', '1')
    expect((await reading(page)).state.miniSeconds).toBe(0)
    const gas = await centre(page, 'kart-touch-gas')
    const left = await centre(page, 'kart-touch-left')
    // Let go of DRIFT: the kart slides out
    await fingers.up(3)
    expect(await stepUntil(page, (state) => state.slideDirection === 1, 60)).toBe(true)
    // The steering thumb slides across: the counter-steer, which only pulls the kart straight
    // (owner, 2026-11-17: it must not boost by itself). The automatic throttle lets go while the
    // instant boost waits, the HUD says to tap, and a tap of GAS is the fresh press that fires it
    await fingers.move(2, left)
    await step(page, 2)
    await tap(4, gas)
    expect(await stepUntil(page, (state) => state.miniSeconds > 0, 30)).toBe(true)
    // 2026-11-18: the callout goes by the timing of the tap: good (an instant boost), or perfect if
    // the fingers were quick, or late if the kart had straightened first
    await step(page, 1)
    await expect(page.getByTestId('kart-callout')).toHaveAttribute(
      'data-kind',
      /^(release|perfect|late)$/,
    )
    await fingers.up(2)
  })

  test('the settings: slider steering, left-handed, kept after a reload; keys hide the buttons', async ({
    page,
  }, testInfo) => {
    await openTrial(page, 'zh-TW')
    await page.getByTestId('kart-touch-settings').tap()
    const panel = page.getByTestId('kart-touch-panel')
    await expect(panel).toBeVisible()
    await expect(panel).toContainText('觸控怎麼開')
    await testInfo.attach('touch-settings-zh', {
      body: await page.screenshot(),
      contentType: 'image/png',
    })
    await panel.getByTestId('kart-touch-steer-slider').tap()
    await panel.getByTestId('kart-touch-lefty').tap()
    await panel.getByRole('button', { name: '關閉' }).tap()
    await expect(panel).toHaveCount(0)
    const slider = page.getByTestId('kart-touch-slider')
    await expect(slider).toBeVisible()
    // Left-handed: the steering on the right, the gas on the left
    expect((await slider.boundingBox())!.x).toBeGreaterThan(667 / 2)
    expect((await page.getByTestId('kart-touch-gas').boundingBox())!.x).toBeLessThan(667 / 2)
    // Dragging the slider steers in proportion
    const fingers = new Fingers(await page.context().newCDPSession(page))
    const start = await centre(page, 'kart-touch-slider')
    await fingers.down(1, start)
    await fingers.move(1, { x: start.x - 40, y: start.y })
    await expect.poll(async () => (await reading(page)).input.steer).toBeLessThan(-0.3)
    await expect.poll(async () => (await reading(page)).input.steer).toBeGreaterThan(-1)
    await fingers.up(1)
    await expect.poll(async () => (await reading(page)).input.steer).toBe(0)
    await testInfo.attach('touch-lefty-slider-zh', {
      body: await page.screenshot(),
      contentType: 'image/png',
    })

    // The reload loads the race again: its own allowance, as the first load (openTrial)
    test.info().setTimeout(test.info().timeout + LOADING_MS)
    await page.reload()
    await expect(page.getByTestId('kart-touch-slider')).toBeVisible()
    const stored = await page.evaluate(() => localStorage.getItem('tku-arcade.kart.touch'))
    expect(JSON.parse(stored!)).toMatchObject({ steer: 'slider', leftHanded: true })
    // The buttons show before the race has loaded; a key is heard once the race's loop runs (a key
    // pressed while it still loads went nowhere, and the buttons stayed)
    await drawing(page)

    // A driving key: this player has a keyboard, the buttons go; a touch brings them back
    await page.keyboard.press('ArrowUp')
    await expect(page.getByTestId('kart-touch')).toHaveCount(0)
    await page.locator('canvas[data-engine]').tap()
    await expect(page.getByTestId('kart-touch')).toBeVisible()
  })
})

// 2026-11-23 (QA follow-up of docs/QA-SWEEP-2026-11-23.md): the first time on /kart, the driving
// school's invite. Held sideways it sits in the top row, between the back link (and "Online") and
// the menu button: under none of them, nor the HUD, the map, the clock or the touch buttons, both
// ways round and in both languages
for (const [width, height] of [
  [844, 390],
  [667, 375],
  [915, 412],
]) {
  for (const leftHanded of [false, true]) {
    test.describe(`the driving school's invite, ${width}×${height}${leftHanded ? ', left-handed' : ''}`, () => {
      test.use({ viewport: { width, height }, hasTouch: true, isMobile: true })

      for (const locale of ['en', 'zh-TW'] as const) {
        test(`clear of the top row and the HUD (${locale})`, async ({ page }, testInfo) => {
          await openTrial(page, locale, {
            steer: 'buttons',
            autoThrottle: true,
            scale: 1,
            opacity: 0.6,
            leftHanded,
            vibrate: true,
          })
          const invite = page.getByTestId('kart-school-invite')
          await expect(invite).toBeVisible()
          const box = (await invite.boundingBox())!
          expect(box.x).toBeGreaterThanOrEqual(0)
          expect(box.y).toBeGreaterThanOrEqual(0)
          expect(box.x + box.width).toBeLessThanOrEqual(width)
          expect(box.y + box.height).toBeLessThanOrEqual(height)
          // Wide enough to read: the text in a few lines, not a column of words
          expect(box.width).toBeGreaterThanOrEqual(200)
          const others: [string, Box | null][] = [
            [
              'the back link',
              await page
                .getByRole('link', { name: locale === 'en' ? 'Back to the lobby' : '回大廳' })
                .boundingBox(),
            ],
            ['the online link', await page.getByTestId('kart-online-open').boundingBox()],
            ['the menu button', await page.getByTestId('kart-menu').boundingBox()],
            ['the HUD', await page.getByTestId('kart-hud').boundingBox()],
            [
              'the map',
              await page
                .getByRole('img', { name: locale === 'en' ? 'Track map' : '賽道小地圖' })
                .boundingBox(),
            ],
            ['the clock', await page.getByTestId('kart-race-clock').boundingBox()],
          ]
          for (const id of [
            'kart-touch-left',
            'kart-touch-right',
            'kart-touch-gas',
            'kart-touch-brake',
            'kart-touch-drift',
            'kart-touch-boost',
            'kart-touch-reset',
            'kart-touch-settings',
          ]) {
            others.push([id, await page.getByTestId(id).boundingBox()])
          }
          await testInfo.attach(`invite-${width}-${leftHanded ? 'lefty' : 'right'}-${locale}`, {
            body: await page.screenshot(),
            contentType: 'image/png',
          })
          for (const [name, other] of others) {
            expect(other, `${name} is on the screen`).not.toBeNull()
            expect(overlap(box, other!), `the invite over ${name}`).toBe(false)
          }
          // The menu opens over the invite, and its links that leave /kart are there
          await page.getByTestId('kart-menu').tap()
          await expect(page.getByTestId('kart-menu-editor-link')).toBeVisible()
          await expect(page.getByTestId('kart-menu-replay-file-link')).toBeVisible()
          await expect(page.getByTestId('kart-editor-link')).toBeHidden()
          // Answering it puts it away for good
          await page.getByTestId('kart-menu').tap()
          await invite.getByTestId('kart-school-invite-no').tap()
          await expect(invite).toHaveCount(0)
        })
      }
    })
  }
}

test.describe('a mouse and keyboard', () => {
  test.use({ viewport: { width: 1280, height: 720 } })

  test('show no buttons', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('tku-arcade.kart.quality', 'low'))
    await page.goto('/kart?track=oval')
    await expect(page.locator('canvas[data-engine]')).toBeVisible()
    await page.locator('canvas[data-engine]').click()
    await expect(page.getByTestId('kart-touch')).toHaveCount(0)
  })
})
