import { OUTFIT_IDS } from '../shared/kart/outfits.ts'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { kartGarage, kartGo, kartMenu, kartMode, kartSettings, kartPick, kartChoices, toKartMenu } from './kartMenu.ts'
import { manualClock, step, stepUntil } from './kartClock.ts'
import { pinTheme } from './helpers.ts'

// e8-t01: the spike at /kart/spike; e8-t02a and e8-t12 add the gauge, boosts, gamepad and remapping;
// e8-t02b, e8-t03 and e8-t08 add walls and the reset, the tuning panel and the HUD. Headless Chromium draws with a software renderer here (the flag
// lets it), so these tests say nothing about speed on a real device.
test.use({ launchOptions: { args: ['--enable-unsafe-swiftshader'] } })

interface KartReading {
  running: boolean
  tick: number
  frames: number
  state: {
    x: number
    z: number
    heading: number
    vx: number
    vz: number
    drifting: boolean
    driftDirection: number
    gauge: number
    storedBoosts: number
    boostSeconds: number
    chain: number
    miniSeconds: number
    releaseWindow: number
    slideDirection: number
    throttleHeld: boolean
  }
  input: { throttle: boolean; brake: boolean; steer: number; drift: boolean; boost: boolean }
  gamepad: string | undefined
  safe: { x: number; z: number; heading: number }
  impact: number
  hits: number
  resets: number
  tuning: Record<string, number> | undefined
}

const reading = (page: Page): Promise<KartReading> =>
  page.evaluate(() => (window as unknown as { __kartSpike: KartReading }).__kartSpike)

/** 0 until the lazy chunk has loaded and started the loop, as just after a reload */
const framesOf = (page: Page): Promise<number> =>
  page.evaluate(() => (window as unknown as { __kartSpike?: KartReading }).__kartSpike?.frames ?? 0)

/**
 * 2026-11-18: the gauge goes by the quality of the drift, and at the yard's speeds (it is 140 m
 * across) a drift in circles fills next to nothing. For the tests that only want a charge to fire,
 * the page starts with numbers of its own, as the tuning panel would store them: a gauge that fills
 * from the first moment of a drift, and quickly
 */
const quickGauge = (page: Page) =>
  page.addInitScript(() => {
    localStorage.setItem(
      'tku-arcade.kart.tuning.8',
      JSON.stringify({
        kind: 'tku-arcade.kart.tuning',
        version: 2,
        tuning: { gaugeFillRate: 60, gaugeLead: 0, gaugeFade: 5 },
      }),
    )
  })

/** Fails the test on anything red in the console or any uncaught error */
function watchConsole(page: Page): string[] {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  return errors
}

async function openSpike(page: Page) {
  // 2026-11-23 (QA follow-up): the race drawing, as long as loading takes on a busy machine (an
  // allowance of its own on top of the test's time), before the canvas
  test.info().setTimeout(test.info().timeout + LOADING_MS)
  await page.goto('/kart/spike?fps=1')
  await expect.poll(() => framesOf(page), { timeout: LOADING_MS }).toBeGreaterThan(5)
  await expect(page.locator('canvas[data-engine]')).toBeVisible()
}

/** What share of the screenshot is the commonest colour, and how many colours there are */
async function screenshotColours(page: Page) {
  const png = (await page.locator('canvas[data-engine]').screenshot()).toString('base64')
  return page.evaluate(async (data) => {
    // Decoded here, not fetched: the site's CSP (connect-src 'self') blocks fetch() of a data: URL
    const blob = new Blob([Uint8Array.from(atob(data), (char) => char.charCodeAt(0))], { type: 'image/png' })
    const bitmap = await createImageBitmap(blob)
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const context = canvas.getContext('2d')!
    context.drawImage(bitmap, 0, 0)
    const pixels = context.getImageData(0, 0, bitmap.width, bitmap.height).data
    const counts = new Map<number, number>()
    for (let i = 0; i < pixels.length; i += 4) {
      const key = (pixels[i]! << 16) | (pixels[i + 1]! << 8) | pixels[i + 2]!
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
    return {
      colours: counts.size,
      commonest: Math.max(...counts.values()) / (pixels.length / 4),
    }
  }, png)
}

const speedOf = async (page: Page) => {
  const { state } = await reading(page)
  return Math.hypot(state.vx, state.vz)
}

const LONG = { timeout: 30_000 }
/** As long as the race's chunks may take to load on a busy machine (as in kart-touch.spec.ts) */
const LOADING_MS = 45_000

async function drive(page: Page) {
  const start = await reading(page)
  expect(start.state.x).toBe(0)
  expect(start.state.z).toBe(0)

  await page.keyboard.down('ArrowUp')
  await expect
    .poll(
      async () => {
        const { state } = await reading(page)
        return Math.hypot(state.vx, state.vz)
      },
      { timeout: 20_000 },
    )
    .toBeGreaterThan(12)
  const moved = await reading(page)
  expect(moved.state.z).toBeLessThan(-1)

  // Z, not Shift: five Shift presses open Windows' Sticky Keys prompt
  await page.keyboard.down('ArrowRight')
  await page.keyboard.down('z')
  await expect
    .poll(async () => (await reading(page)).state.drifting, { timeout: 20_000 })
    .toBe(true)
  await expect
    .poll(
      async () => {
        const { state } = await reading(page)
        const forward = state.vx * Math.sin(state.heading) - state.vz * Math.cos(state.heading)
        const side = state.vx * Math.cos(state.heading) + state.vz * Math.sin(state.heading)
        return Math.abs(Math.atan2(side, forward) * (180 / Math.PI))
      },
      { timeout: 20_000 },
    )
    .toBeGreaterThan(10)
  const drifting = await reading(page)
  expect(drifting.state.driftDirection).toBe(1)
  expect(drifting.state.heading).not.toBe(moved.state.heading)

  await page.keyboard.up('z')
  await expect
    .poll(async () => (await reading(page)).state.drifting, { timeout: 20_000 })
    .toBe(false)
  await page.keyboard.up('ArrowRight')
  await page.keyboard.up('ArrowUp')
}

for (const [name, viewport] of [
  ['desktop', { width: 1280, height: 720 }],
  ['375 px', { width: 375, height: 667 }],
] as const) {
  test.describe(`at ${name}`, () => {
    test.use({ viewport, locale: 'en-US' })

    test('draws a real scene, drives and drifts, with a clean console', async ({ page }) => {
      const errors = watchConsole(page)
      await openSpike(page)

      const scene = await screenshotColours(page)
      expect(scene.colours).toBeGreaterThan(10)
      expect(scene.commonest).toBeLessThan(0.9)
      await expect(page.getByText('Up arrow to accelerate')).toBeVisible()
      await expect(page.getByTestId('kart-hud')).toBeVisible()
      await expect(page.getByTestId('kart-fps')).toHaveText(/^\d+$/)

      const before = (await page.locator('canvas[data-engine]').screenshot()).toString('base64')
      await drive(page)
      const after = (await page.locator('canvas[data-engine]').screenshot()).toString('base64')
      expect(after).not.toBe(before)

      const { scrollWidth, clientWidth } = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }))
      expect(scrollWidth).toBeLessThanOrEqual(clientWidth)
      expect(errors).toEqual([])
    })
  })
}

// 2026-11-23 (docs/ARCHITECTURE.md §4.86): the drivers' skeleton and the kart's motion, on the GPU this
// runs on. Each driver steers, drifts, is stunned and wins (their own win), through the spike's debug
// `pose` and `gesture`; every picture is attached to the report, and the win differs from the drive
test.describe("the drivers' skeleton", () => {
  test.use({ viewport: { width: 960, height: 540 }, locale: 'en-US' })
  for (const driver of ['spade', 'heart', 'diamond', 'club'] as const) {
    test(`${driver} steers, drifts, is stunned and wins, with a clean console`, async ({ page }, info) => {
      const errors = watchConsole(page)
      await page.addInitScript(
        ([who, body]) => {
          localStorage.setItem('tku-arcade.kart.driver', who)
          localStorage.setItem('tku-arcade.kart.body', body)
        },
        [driver, driver === 'club' ? 'comet' : 'tide'],
      )
      await openSpike(page)
      const shots: Record<string, string> = {}
      for (const [name, pose, gesture] of [
        ['drive', { steer: 0, drift: 0, throttle: 1 }, null],
        ['steer', { steer: 1, drift: 0, throttle: 1 }, null],
        ['drift', { steer: 1, drift: 1, throttle: 1 }, null],
        ['daze', { steer: 0, drift: 0, dazed: 1 }, null],
        ['cheer', { steer: 0, drift: 0 }, 'cheer'],
      ] as const) {
        await page.evaluate(
          ([wanted, act]) => {
            const spike = (window as unknown as { __kartSpike: Record<string, unknown> }).__kartSpike
            spike.pose = wanted
            spike.gesture = act
            spike.view = { orbit: 2.4, back: 2.1, up: 1.3 }
          },
          [pose, gesture] as const,
        )
        await page.waitForTimeout(name === 'cheer' ? 1200 : 700)
        const png = await page.locator('canvas[data-engine]').screenshot()
        shots[name] = png.toString('base64')
        await info.attach(`${driver}-${name}`, { body: png, contentType: 'image/png' })
      }
      expect(shots.cheer).not.toBe(shots.drive)
      expect(shots.steer).not.toBe(shots.drive)
      expect(errors).toEqual([])
    })
  }
})

test.describe('on a phone', () => {
  test.use({
    viewport: { width: 375, height: 667 },
    hasTouch: true,
    isMobile: true,
    locale: 'zh-TW',
  })

  // 2026-11-17: touch buttons (e2e/kart-touch.spec.ts); a tap on the race itself drives nothing, and
  // the automatic throttle waits for a button
  test('shows the touch buttons, and a tap on the race does not drive', async ({ page }) => {
    await page.goto('/kart/spike')
    await expect(page.locator('canvas[data-engine]')).toBeVisible()
    await expect(page.getByTestId('kart-touch-gas')).toBeVisible()
    await expect(page.getByText('把手機轉橫')).toBeVisible()

    await page.locator('canvas[data-engine]').tap()
    await expect.poll(() => framesOf(page)).toBeGreaterThan(5)
    const { state } = await reading(page)
    expect(state.x).toBe(0)
    expect(state.z).toBe(0)
  })
})

test.describe('the numbers', () => {
  test.use({ locale: 'en-US', viewport: { width: 1280, height: 720 } })

  test('toggle with F and with the button', async ({ page }) => {
    await page.goto('/kart/spike')
    await expect(page.locator('canvas[data-engine]')).toBeVisible()
    await expect(page.getByTestId('kart-numbers')).toBeHidden()

    await page.keyboard.press('f')
    await expect(page.getByTestId('kart-numbers')).toBeVisible()
    await page.keyboard.press('f')
    await expect(page.getByTestId('kart-numbers')).toBeHidden()

    await page.getByRole('button', { name: 'Show numbers' }).click()
    await expect(page.getByTestId('kart-numbers')).toBeVisible()
  })
})

test.describe('without WebGL', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext = function (
        this: HTMLCanvasElement,
        type: string,
        ...rest: unknown[]
      ) {
        if (type.startsWith('webgl')) return null
        return (original as (...args: unknown[]) => unknown).call(this, type, ...rest)
      } as typeof original
    })
  })

  for (const [locale, message] of [
    ['en-US', "This browser can't run WebGL 2"],
    ['zh-TW', '這個瀏覽器無法執行 WebGL 2'],
  ] as const) {
    test.describe(locale, () => {
      test.use({ locale })

      test('shows a translated message instead of crashing', async ({ page }) => {
        const errors = watchConsole(page)
        await page.goto('/kart/spike')
        await expect(page.getByRole('alert')).toContainText(message)
        await expect(page.locator('canvas[data-engine]')).toHaveCount(0)
        expect(errors).toEqual([])
      })
    })
  }
})

test.describe('leaving the route', () => {
  test.use({ locale: 'en-US' })

  test('stops the loop and gives the graphics context back', async ({ page }) => {
    // Watches from outside the code under test: every context handed out, every frame asked for
    await page.addInitScript(() => {
      const watched = window as unknown as { __contexts: WebGL2RenderingContext[]; __raf: number }
      watched.__contexts = []
      watched.__raf = 0
      const getContext = HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext = function (
        this: HTMLCanvasElement,
        ...args: unknown[]
      ) {
        const context = (getContext as (...a: unknown[]) => unknown).apply(this, args)
        if (context && String(args[0]).startsWith('webgl')) {
          watched.__contexts.push(context as WebGL2RenderingContext)
        }
        return context
      } as typeof getContext
      const requestFrame = window.requestAnimationFrame.bind(window)
      window.requestAnimationFrame = (callback) => {
        watched.__raf++
        return requestFrame(callback)
      }
    })
    const errors = watchConsole(page)
    await openSpike(page)
    await expect(page.locator('canvas[data-engine]')).toHaveCount(1)

    await page.getByRole('link', { name: 'Back to the lobby' }).click()
    await expect(page).toHaveURL(/\/$/)
    await expect(page.locator('canvas[data-engine]')).toHaveCount(0)

    const stopped = await reading(page)
    expect(stopped.running).toBe(false)

    const counts = () => page.evaluate(() => (window as unknown as { __raf: number }).__raf)
    const before = await counts()
    await page.waitForTimeout(600)
    expect(await counts()).toBe(before)
    expect((await reading(page)).tick).toBe(stopped.tick)

    const lost = () =>
      page.evaluate(() =>
        (window as unknown as { __contexts: WebGL2RenderingContext[] }).__contexts.map((context) =>
          context.isContextLost(),
        ),
      )
    expect((await lost()).length).toBeGreaterThan(0)
    // 2026-12-22 (docs/KART-PERF.md §50): its GPU memory goes back a part at a time, the context
    // last, within a second and a half
    await expect.poll(async () => (await lost()).every(Boolean), { timeout: 5_000 }).toBe(true)
    expect(errors).toEqual([])
  })
})

test.describe('the lobby', () => {
  test.use({ locale: 'en-US' })

  test('neither links to the spike nor loads its code', async ({ page }) => {
    const scripts: string[] = []
    page.on('request', (request) => {
      if (request.resourceType() === 'script') scripts.push(request.url())
    })
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await page.waitForLoadState('networkidle')

    // Since 2026-11-14 the kart opens race rooms, and its card still links to the time trial;
    // nothing links to the spike. The link loads nothing of the kart until it is followed
    await expect(page.locator('a[href*="/kart/spike"]')).toHaveCount(0)
    const card = page.getByRole('heading', { level: 3, name: 'Kart', exact: true })
    await expect(card).toBeVisible()
    await expect(
      page.locator('li', { has: card }).getByRole('button', { name: 'New room' }),
    ).toHaveCount(1)
    await expect(page.locator('li', { has: card }).locator('a[href="/kart"]')).toHaveCount(1)
    expect(scripts.length).toBeGreaterThan(0)
    expect(scripts.filter((url) => /SpikePage|three|Scene/i.test(url))).toEqual([])
  })
})

test.describe('the boost gauge', () => {
  test.use({ locale: 'en-US', viewport: { width: 1280, height: 720 } })

  test('fills while drifting, fires a boost on X, and a release boost after the drift', async ({
    page,
  }) => {
    const errors = watchConsole(page)
    // 2026-11-23 (QA follow-up): on the test's clock (kartClock.ts), so that the release window, half
    // a second of race, is not missed between two slow frames of a busy machine's software drawing
    await manualClock(page)
    await quickGauge(page)
    await openSpike(page)
    const stored = page.getByTestId('kart-stored')
    await expect(stored).toHaveAttribute('aria-label', 'Boosts ready: 0 of 2')

    await page.keyboard.down('ArrowUp')
    expect(await stepUntil(page, (state) => Math.hypot(state.vx, state.vz) > 20)).toBe(true)
    await page.keyboard.down('ArrowRight')
    await page.keyboard.down('z')
    expect(await stepUntil(page, (state) => state.drifting)).toBe(true)
    expect(await stepUntil(page, (state) => state.gauge > 20)).toBe(true)
    await expect(page.getByTestId('kart-gauge')).not.toHaveAttribute('aria-valuenow', '0')

    // A few seconds of drifting fill the gauge into a stored boost
    expect(await stepUntil(page, (state) => state.storedBoosts === 1)).toBe(true)
    await expect(stored).toHaveAttribute('aria-label', 'Boosts ready: 1 of 2')

    // Fired while still drifting: a quick press is enough
    await page.keyboard.press('x')
    expect(await stepUntil(page, (state) => state.boostSeconds > 0, 10)).toBe(true)
    const boosted = await reading(page)
    expect(boosted.state.storedBoosts).toBe(0)
    expect(boosted.state.chain).toBe(0)

    await expect(page.getByTestId('kart-boosting')).toBeVisible()
    // The HUD shows the boost running down (2026-11-18: one boost at a time)
    await expect(page.getByTestId('kart-boost-left')).toBeVisible()

    // Let go of the drift and the throttle: the car slides out. Steer the other way to catch it,
    // then press the throttle again in time: a release boost, the first link of a chain, which a
    // callout says
    await page.keyboard.up('ArrowUp')
    await page.keyboard.up('z')
    await page.keyboard.up('ArrowRight')
    expect(await stepUntil(page, (state) => state.slideDirection === 1)).toBe(true)
    await page.keyboard.down('ArrowLeft')
    // The race stands on the first step of the window: the press lands inside it whatever the machine
    expect(await stepUntil(page, (state) => state.releaseWindow > 0 && !state.throttleHeld)).toBe(true)
    await page.keyboard.down('ArrowUp')
    await page.keyboard.up('ArrowLeft')
    // (The yard is small: the wall may come within a moment of the boost and end the chain, so
    // the boost still running counts as well as the chain's first link)
    expect(await stepUntil(page, (state) => state.chain === 1 || state.miniSeconds > 0, 600)).toBe(true)
    // (2026-11-18: pressed once the car has straightened, the instant boost is a late one, and the
    // callout says so)
    await expect(page.getByTestId('kart-callout')).toHaveAttribute('data-kind', 'late')
    // The HUD says so too. (The speed is not read here: the yard is small, and the wall may come
    // before the next reading)
    await expect(page.getByTestId('kart-boosting')).toBeVisible()
    await page.keyboard.up('ArrowUp')
    expect(errors).toEqual([])
  })
})

/** A gamepad the test drives, in place of navigator.getGamepads: headless browsers have no pads */
async function fakeGamepad(page: Page) {
  await page.addInitScript(() => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 }))
    const pad = {
      id: 'Test gamepad (STANDARD GAMEPAD)',
      index: 0,
      connected: true,
      mapping: 'standard',
      timestamp: 0,
      buttons,
      axes: [0, 0, 0, 0],
    }
    ;(window as unknown as { __pad: unknown }).__pad = {
      press(index: number, down: boolean) {
        buttons[index] = { pressed: down, touched: down, value: down ? 1 : 0 }
      },
      axis(index: number, value: number) {
        pad.axes[index] = value
      },
    }
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad] })
  })
}

interface FakePad {
  press(index: number, down: boolean): void
  axis(index: number, value: number): void
}

const padPress = (page: Page, index: number, down: boolean) =>
  page.evaluate(
    ([button, isDown]) =>
      (window as unknown as { __pad: FakePad }).__pad.press(button as number, isDown as boolean),
    [index, down] as const,
  )

const padAxis = (page: Page, index: number, value: number) =>
  page.evaluate(
    ([axis, amount]) => (window as unknown as { __pad: FakePad }).__pad.axis(axis, amount),
    [index, value] as const,
  )

test.describe('a gamepad (simulated: a real pad cannot be tested headless)', () => {
  test.use({ locale: 'en-US', viewport: { width: 1280, height: 720 } })

  test('drives, steers in proportion, drifts and boosts through the standard mapping', async ({
    page,
  }) => {
    const errors = watchConsole(page)
    // 2026-11-23 (QA follow-up): on the test's clock, as the boost gauge's test (kartClock.ts)
    await manualClock(page)
    await fakeGamepad(page)
    await quickGauge(page)
    await openSpike(page)
    await expect(page.getByTestId('kart-gamepad')).toHaveText('Test gamepad (STANDARD GAMEPAD)')

    await padPress(page, 0, true) // A
    expect(await stepUntil(page, (state) => Math.hypot(state.vx, state.vz) > 20)).toBe(true)
    // 0.6 on the stick is half way from the dead zone (0.2) to full
    await padAxis(page, 0, 0.6)
    await step(page, 2)
    expect((await reading(page)).input.steer).toBeCloseTo(0.5, 5)
    await padPress(page, 5, true) // RB
    expect(await stepUntil(page, (state) => state.drifting)).toBe(true)
    expect((await reading(page)).state.driftDirection).toBe(1)
    // The stick all the way into the drift: only a deep drift earns the instant boost (2026-11-18),
    // and half way in it stops just short
    await padAxis(page, 0, 1)
    expect(await stepUntil(page, (state) => state.storedBoosts === 1)).toBe(true)

    await padPress(page, 2, true) // X
    expect(await stepUntil(page, (state) => state.boostSeconds > 0, 10)).toBe(true)
    await padPress(page, 2, false)
    // Drift and throttle let go, the stick the other way to catch the slide-out, the throttle
    // pressed again in time: a release boost
    await padPress(page, 5, false)
    await padPress(page, 0, false)
    await padAxis(page, 0, -0.8)
    expect(await stepUntil(page, (state) => state.releaseWindow > 0 && !state.throttleHeld)).toBe(true)
    await padPress(page, 0, true)
    expect(await stepUntil(page, (state) => state.chain === 1, 120)).toBe(true)
    await padAxis(page, 0, 0)
    await padPress(page, 0, false)
    expect(errors).toEqual([])
  })

  test('can be remapped: Start as the boost', async ({ page }) => {
    await fakeGamepad(page)
    await openSpike(page)
    await page.getByRole('button', { name: 'Controls' }).click()
    await page.getByRole('button', { name: 'Boost, Gamepad 1: X' }).click()
    await expect(page.getByTestId('kart-controls-status')).toContainText('Press a gamepad button')
    await padPress(page, 9, true)
    await expect(page.getByRole('button', { name: 'Boost, Gamepad 1: Start' })).toBeVisible()
    await padPress(page, 9, false)
    await page.getByRole('button', { name: 'Close' }).click()

    await padPress(page, 9, true)
    await expect.poll(async () => (await reading(page)).input.boost, LONG).toBe(true)
    await padPress(page, 9, false)
    // X no longer boosts
    await padPress(page, 2, true)
    await page.waitForTimeout(300)
    expect((await reading(page)).input.boost).toBe(false)
  })
})

test.describe('remapping keys', () => {
  test.use({ locale: 'en-US', viewport: { width: 1280, height: 720 } })

  /**
   * Gets up to speed, holds `key` while steering, and says whether the car drifted within half a
   * second of race. 2026-12-29: on the test's clock (kartClock.ts, `manualClock` before the page
   * loads): half a second of the wall clock was sometimes too few steps on a busy machine
   */
  async function driftsWith(page: Page, key: string) {
    await page.keyboard.down('ArrowUp')
    expect(await stepUntil(page, (state) => Math.hypot(state.vx, state.vz) > 15)).toBe(true)
    await page.keyboard.down('ArrowRight')
    await page.keyboard.down(key)
    const drifting = await stepUntil(page, (state) => state.drifting, 30)
    await page.keyboard.up(key)
    await page.keyboard.up('ArrowRight')
    await page.keyboard.up('ArrowUp')
    // Out of the drift before the next drive: the race stands still between the test's steps
    expect(await stepUntil(page, (state) => !state.drifting, 240)).toBe(true)
    return drifting
  }

  test('a new drift key works at once and after a reload, and the old one stops', async ({
    page,
  }) => {
    // Three drives and two reloads with a software renderer
    test.setTimeout(120_000)
    const errors = watchConsole(page)
    await manualClock(page)
    await openSpike(page)
    await page.getByRole('button', { name: 'Controls' }).click()
    await expect(page.getByRole('heading', { name: 'Controls' })).toBeFocused()
    await page.getByRole('button', { name: 'Drift, Keyboard 1: Z' }).click()
    await page.keyboard.press('q')
    await expect(page.getByRole('button', { name: 'Drift, Keyboard 1: Q' })).toBeVisible()
    // Q was the item key's second key (L4): it moves, and the panel says so
    await expect(page.getByTestId('kart-controls-status')).toHaveText(
      'Drift: Q. It was taken from Use item (item race), Keyboard 2, which now has nothing there.',
    )

    // A key another action has moves, and the panel says where from
    await page.getByRole('button', { name: 'Boost, Keyboard 2: E' }).click()
    await page.keyboard.press('Space')
    await expect(page.getByTestId('kart-controls-status')).toContainText(
      'It was taken from Drift, Keyboard 2',
    )
    await expect(page.getByRole('button', { name: 'Drift, Keyboard 2: None' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('kart-controls')).toBeHidden()
    await expect(page.getByRole('button', { name: 'Controls' })).toBeFocused()
    await expect(page.getByText('Hold Q while steering to drift')).toBeVisible()

    expect(await driftsWith(page, 'q')).toBe(true)
    expect(await driftsWith(page, 'z')).toBe(false)

    await page.reload()
    await expect.poll(() => framesOf(page)).toBeGreaterThan(5)
    await expect(page.getByText('Hold Q while steering to drift')).toBeVisible()
    expect(await driftsWith(page, 'q')).toBe(true)

    await page.getByRole('button', { name: 'Controls' }).click()
    await page.getByRole('button', { name: 'Reset to defaults' }).click()
    await expect(page.getByRole('button', { name: 'Drift, Keyboard 1: Z' })).toBeVisible()
    await page.reload()
    await expect(page.getByText('Hold Z while steering to drift')).toBeVisible()
    expect(errors).toEqual([])
  })

  test('works without localStorage, keeping the change until the page closes', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        configurable: true,
        get() {
          throw new DOMException('blocked', 'SecurityError')
        },
      })
    })
    const errors = watchConsole(page)
    await manualClock(page)
    await openSpike(page)
    await page.getByRole('button', { name: 'Controls' }).click()
    await page.getByRole('button', { name: 'Drift, Keyboard 1: Z' }).click()
    await page.keyboard.press('q')
    await expect(page.getByTestId('kart-controls-status')).toContainText("won't keep the change")
    await expect(page.getByRole('button', { name: 'Drift, Keyboard 1: Q' })).toBeVisible()
    await page.keyboard.press('Escape')
    expect(await driftsWith(page, 'q')).toBe(true)
    expect(errors).toEqual([])
  })

  test('Space drifts instead of pressing the focused button; Enter still presses it', async ({
    page,
  }) => {
    await openSpike(page)
    const hide = page.getByRole('button', { name: 'Hide numbers' })
    await hide.focus()
    await page.keyboard.press('Space')
    await expect(hide).toBeVisible()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('button', { name: 'Show numbers' })).toBeVisible()
  })

  test('the panel works from the keyboard alone', async ({ page }) => {
    await openSpike(page)
    await page.getByRole('link', { name: 'Back to the lobby' }).focus()
    await page.keyboard.press('Tab')
    await expect(page.getByRole('button', { name: 'Controls' })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading', { name: 'Controls' })).toBeFocused()
    await page.keyboard.press('Tab')
    await page.keyboard.press('Tab')
    const accelerate = page.getByRole('button', { name: 'Accelerate, Keyboard 1: Up arrow' })
    await expect(accelerate).toBeFocused()
    await page.keyboard.press('Enter')
    await page.keyboard.press('i')
    await expect(page.getByRole('button', { name: 'Accelerate, Keyboard 1: I' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('kart-controls')).toBeHidden()
  })
})

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`axe, ${scheme} theme`, () => {
    test.use({ colorScheme: scheme, locale: 'en-US', viewport: { width: 375, height: 667 } })

    test('the spike page and its controls panel have no problems', async ({ page }) => {
      await openSpike(page)
      const problems = async () => {
        const { violations } = await new AxeBuilder({ page }).analyze()
        return violations.map(({ id, nodes }) => ({ id, nodes: nodes.map((node) => node.target) }))
      }
      expect(await problems()).toEqual([])
      // At phone width the controls are in the top row's menu, which has no problems either
      await page.getByTestId('kart-menu').click()
      expect(await problems()).toEqual([])
      await page.getByRole('button', { name: 'Controls' }).click()
      await page.getByRole('button', { name: 'Drift, Keyboard 1: Z' }).click()
      expect(await problems()).toEqual([])
      // Nothing sticks out sideways at phone width
      const { scrollWidth, clientWidth } = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }))
      expect(scrollWidth).toBeLessThanOrEqual(clientWidth)
    })
  })
}

test.describe('walls and the reset', () => {
  test.use({ locale: 'en-US', viewport: { width: 1280, height: 720 } })

  test('a wall stops the car without letting it through, and R puts it back at a safe place', async ({
    page,
  }) => {
    const errors = watchConsole(page)
    await openSpike(page)
    // Straight ahead of the start, 120 m away, is a wall across the way
    await page.keyboard.down('ArrowUp')
    await expect.poll(async () => (await reading(page)).hits, LONG).toBeGreaterThan(0)
    await expect(page.getByTestId('kart-wall-flash')).toBeAttached()
    await page.waitForTimeout(500)
    const crashed = await reading(page)
    expect(crashed.state.z).toBeGreaterThan(-120)
    expect(crashed.state.z).toBeLessThan(-115)
    expect(Math.hypot(crashed.state.vx, crashed.state.vz)).toBeLessThan(8)
    await page.keyboard.up('ArrowUp')

    // The safe place is behind, clear of the wall, facing the way the car drove
    const { safe } = crashed
    expect(safe.z).toBeGreaterThan(-116)
    expect(safe.z).toBeLessThan(-10)
    expect(Math.abs(safe.heading)).toBeLessThan(0.01)

    await page.keyboard.press('r')
    await expect.poll(async () => (await reading(page)).resets, LONG).toBe(1)
    const reset = await reading(page)
    expect(reset.state.x).toBeCloseTo(safe.x, 6)
    expect(reset.state.z).toBeCloseTo(safe.z, 6)
    expect(reset.state.heading).toBeCloseTo(safe.heading, 6)
    expect(Math.hypot(reset.state.vx, reset.state.vz)).toBe(0)
    expect(errors).toEqual([])
  })
})

test.describe('the tuning panel', () => {
  test.use({ locale: 'en-US', viewport: { width: 1280, height: 720 } })

  test('switches presets from the keyboard, keeps the choice, and refuses bad JSON', async ({
    page,
  }) => {
    const errors = watchConsole(page)
    await openSpike(page)
    const tuningButton = page.getByRole('button', { name: 'Tuning' })
    await tuningButton.focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading', { name: 'Tuning' })).toBeFocused()

    // 2026-12-31 ([prototype]): the preset a row, ◀ value ▶
    const preset = page.getByTestId('kart-preset')
    await expect(preset).toHaveAttribute('data-value', 'standard')
    await kartPick(page, 'kart-preset', 'planted')
    await expect(page.getByTestId('kart-tuning-status')).toHaveText('Preset: Classic, planted.')
    await expect.poll(async () => (await reading(page)).tuning?.grip).toBe(14)

    // A slider keeps the arrow keys: the car does not move
    const topSpeed = page.getByRole('slider', { name: 'Top speed', exact: true })
    await topSpeed.focus()
    await page.keyboard.press('ArrowRight')
    await expect(topSpeed).toHaveValue('68.5')
    await expect.poll(async () => (await reading(page)).tuning?.topSpeed).toBe(68.5)
    expect((await reading(page)).state.z).toBe(0)
    await expect(preset).toHaveAttribute('data-value', 'custom')

    // Bad JSON changes nothing and says why
    const box = page.getByRole('textbox', { name: /The numbers as JSON/ })
    await box.fill('{"grip": "lots"}')
    await page.getByRole('button', { name: 'Import' }).click()
    await expect(page.getByTestId('kart-tuning-status')).toHaveText(
      'Grip has to be a number from 1 to 30. Nothing changed.',
    )
    await box.fill('not json at all')
    await page.getByRole('button', { name: 'Import' }).click()
    await expect(page.getByTestId('kart-tuning-status')).toContainText("That isn't JSON")
    expect((await reading(page)).tuning?.grip).toBe(14)

    // Good JSON goes in whole
    await box.fill('{"kind": "tku-arcade.kart.tuning", "version": 2, "tuning": {"grip": 7.5}}')
    await page.getByRole('button', { name: 'Import' }).click()
    await expect(page.getByTestId('kart-tuning-status')).toContainText('Imported.')
    await expect.poll(async () => (await reading(page)).tuning?.grip).toBe(7.5)

    // Kept across a reload
    await page.reload()
    await expect.poll(() => framesOf(page)).toBeGreaterThan(5)
    expect((await reading(page)).tuning).toMatchObject({ grip: 7.5, topSpeed: 68.5 })

    await page.getByRole('button', { name: 'Tuning' }).click()
    await page.getByRole('button', { name: 'Back to Classic' }).click()
    await expect(page.getByTestId('kart-preset')).toHaveAttribute('data-value', 'standard')
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('kart-tuning')).toBeHidden()
    await expect(page.getByRole('button', { name: 'Tuning' })).toBeFocused()
    expect(errors).toEqual([])
  })
})

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`axe on the tuning panel and the HUD, ${scheme} theme`, () => {
    test.use({ colorScheme: scheme, locale: 'zh-TW', viewport: { width: 375, height: 667 } })
    // The site is dark until someone picks a theme, whatever the system says
    test.beforeEach(({ context }) => pinTheme(context, scheme))

    test('has no problems, mid-boost and with the panel open', async ({ page }) => {
      await quickGauge(page)
      await openSpike(page)
      const problems = async () => {
        const { violations } = await new AxeBuilder({ page }).analyze()
        return violations.map(({ id, nodes }) => ({ id, nodes: nodes.map((node) => node.target) }))
      }
      // A boost under way, so the HUD's tag and a callout are on screen
      await page.keyboard.down('ArrowUp')
      await expect.poll(() => speedOf(page), LONG).toBeGreaterThan(20)
      await page.keyboard.down('ArrowRight')
      await page.keyboard.down('z')
      await expect.poll(async () => (await reading(page)).state.storedBoosts, LONG).toBe(1)
      await page.keyboard.press('x')
      await expect(page.getByTestId('kart-boosting')).toBeVisible()
      expect(await problems()).toEqual([])
      await page.keyboard.up('z')
      await page.keyboard.up('ArrowRight')
      await page.keyboard.up('ArrowUp')

      await page.getByTestId('kart-menu').click()
      await page.getByRole('button', { name: '調參' }).click()
      await expect(page.getByTestId('kart-tuning')).toBeVisible()
      expect(await problems()).toEqual([])
      const { scrollWidth, clientWidth } = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }))
      expect(scrollWidth).toBeLessThanOrEqual(clientWidth)
    })
  })
}

// e8-t04, e8-t09, e8-t10: the test oval, its laps, minimap and time trial
test('drives the test oval: a countdown, then the minimap follows and the line is crossed', async ({
  page,
}) => {
  const errors = watchConsole(page)
  await page.goto('/kart/spike?track=oval')
  await expect(page.locator('canvas[data-engine]')).toBeVisible()
  await expect.poll(() => framesOf(page)).toBeGreaterThan(5)
  const minimap = page.getByRole('img', { name: 'Track map' })
  await expect(minimap).toBeVisible()
  await expect(page.getByTestId('kart-lap')).toHaveText('Lap 1/3')
  // 3, 2, 1, then GO (on a slow software renderer it may be over already)
  await page.locator('canvas[data-engine]').click()
  await page.keyboard.down('ArrowUp')
  // That the car is held still during it is tests/kart/timeTrial.test.ts's: here the countdown can
  // be over before the key goes down, on a slow software renderer
  await expect(page.getByTestId('kart-countdown')).toHaveCount(0, { timeout: 6000 })
  // The car, drawn on the map's own canvas (2026-12-08, docs/KART-PERF.md §35): the pose it last drew
  const marker = page.getByTestId('kart-minimap-car')
  const pose = () => marker.evaluate((element) => (element as HTMLElement & { kartPose?: string }).kartPose)
  const before = await pose()
  const crossings = () =>
    page.evaluate(
      () => (window as unknown as { __kartSpike: { crossings: number } }).__kartSpike.crossings,
    )
  // The grid is 8 m behind the line: a second of throttle takes the car over it
  await expect.poll(crossings, { timeout: 5000 }).toBe(1)
  await page.keyboard.up('ArrowUp')
  expect(await pose()).not.toBe(before)
  await expect(page.getByTestId('kart-race-clock')).not.toContainText('Time0:00.0')
  // And back to the yard: no minimap, no clock
  await kartPick(page, 'kart-course', 'arena')
  await expect(minimap).toHaveCount(0)
  await expect(page.getByTestId('kart-race-clock')).toHaveCount(0)
  await expect(page).toHaveURL(/\/kart\/spike$/)
  expect(errors).toEqual([])
})

test('the riverside graybox opens from the course picker, with its own minimap', async ({
  page,
}) => {
  const errors = watchConsole(page)
  await openSpike(page)
  await kartPick(page, 'kart-course', 'riverside')
  await expect(page).toHaveURL(/track=riverside/)
  await expect(page.getByRole('img', { name: 'Track map' })).toBeVisible()
  await expect(page.getByTestId('kart-countdown')).toBeVisible()
  expect(errors).toEqual([])
})

// N1 (e10-t02, e10-t03): the second track, picked on the kart page, with its own minimap and trial
test('the harbour track opens from the kart page picker and races', async ({ page }) => {
  // Its scenery is the heaviest yet: a software renderer under parallel tests needs the time
  test.setTimeout(60_000)
  const errors = watchConsole(page)
  await page.goto('/kart')
  await expect(page.locator('canvas[data-engine]')).toBeVisible()
  await kartSettings(page)
  await kartPick(page, 'kart-course', 'harbour')
  // 2027-01-01: the menu's choice is not in the address (src/kart/menu/courseMemory.ts)
  await expect(page).not.toHaveURL(/track=/)
  await kartGo(page)
  await expect(page.getByRole('img', { name: 'Track map' })).toBeVisible()
  // The countdown may be over before a slow renderer shows it: the race clock is there either way
  await expect(page.getByTestId('kart-race-clock')).toBeVisible({ timeout: 15_000 })
  await expect.poll(() => framesOf(page), { timeout: 30_000 }).toBeGreaterThan(10)
  expect(errors).toEqual([])
})

// 2027-01-01: a track chosen on the menu is kept for the session, not as `?track=` in the address; a
// reload comes back to the menu with it chosen. A link's `?track=` still drives at once
test('a track chosen on the menu: a reload keeps it on the menu; a link with ?track= drives', async ({
  page,
}) => {
  test.setTimeout(90_000)
  const errors = watchConsole(page)
  await page.goto('/kart')
  await expect(page.locator('canvas[data-engine]')).toBeVisible()
  await kartSettings(page)
  await kartPick(page, 'kart-course', 'harbour')
  await expect(page).not.toHaveURL(/track=/)
  await page.reload()
  await expect(kartMenu(page)).toBeVisible({ timeout: 60_000 })
  await kartSettings(page)
  await expect(page.getByTestId('kart-course')).toHaveAttribute('data-value', 'harbour')

  await page.goto('/kart?track=riverside')
  await expect(page.locator('canvas[data-engine]')).toBeVisible()
  await expect(page.getByTestId('kart-race-clock')).toBeVisible({ timeout: 30_000 })
  await expect(kartMenu(page)).toHaveCount(0)
  expect(errors).toEqual([])
})

// 2026-11-14: the Tamkang campus track, picked on the kart page, raced in another hover kart that
// the page remembers
test('the Tamkang campus opens from the picker and races in the kart picked', async ({ page }) => {
  // The campus is heavy scenery too: a software renderer under parallel tests needs the time; and
  // ([prototype]) the menu's steps, before the race and again after the reload
  test.setTimeout(120_000)
  const errors = watchConsole(page)
  await page.goto('/kart')
  await expect(page.locator('canvas[data-engine]')).toBeVisible()
  await kartSettings(page)
  await expect(await kartChoices(page, 'kart-body')).toHaveText([
    'Ferry',
    'Agei',
    'Stingray',
    'Fiddler Crab',
    'Egret',
    'Flying Fish',
    // 2026-11-19: eight more karts and three bikes
    'Dolphin',
    'Mudskipper',
    'Mantis Shrimp',
    'Marlin',
    'Eel',
    'Squid',
    'Hermit Crab',
    'Humpback',
    'Swift',
    'Hornet',
    'Petrel',
    // 2026-11-20 (§4.48): the item series
    'Pelican',
    'Otter',
    'Cormorant',
    // 2026-11-21: the first season's flagship
    'Black Kite',
    // 2026-12-05: the second season's
    'Blue Magpie',
  ])
  // e10-t05: the garage picks a driver too, and shows the kart's stats
  await kartGarage(page)
  await expect(page.getByTestId('kart-stats')).toBeVisible()
  await page.getByRole('radio', { name: 'Dee' }).click()
  await page.getByRole('button', { name: 'Close the garage' }).click()
  await kartSettings(page)
  await kartPick(page, 'kart-body', 'ray')
  await kartPick(page, 'kart-course', 'tamkang')
  // 2027-01-01: the menu's choice is not in the address (src/kart/menu/courseMemory.ts)
  await expect(page).not.toHaveURL(/track=/)
  await kartGo(page)
  await expect(page.getByRole('img', { name: 'Track map' })).toBeVisible()
  await expect(page.getByTestId('kart-race-clock')).toBeVisible({ timeout: 15_000 })
  await expect.poll(() => framesOf(page), { timeout: 30_000 }).toBeGreaterThan(10)
  await page.reload()
  await kartSettings(page)
  await expect(page.getByTestId('kart-body')).toHaveAttribute('data-value', 'ray')
  await kartGarage(page)
  await expect(page.getByRole('radio', { name: 'Dee' })).toHaveAttribute('aria-checked', 'true')
  expect(errors).toEqual([])
})

// N2 (e10-t04a, e10-t04b): the item track, the old street night market, picked on the kart page; its
// minimap shows the stall island that splits the temple fork
test('the old street item track opens from the picker, its fork on the map', async ({ page }) => {
  // Night scenery and a few hundred stalls: a software renderer under parallel tests needs the time
  test.setTimeout(60_000)
  const errors = watchConsole(page)
  await page.goto('/kart')
  await expect(page.locator('canvas[data-engine]')).toBeVisible()
  await kartSettings(page)
  await kartPick(page, 'kart-course', 'oldstreet')
  // 2027-01-01: the menu's choice is not in the address (src/kart/menu/courseMemory.ts)
  await expect(page).not.toHaveURL(/track=/)
  await expect(page.getByTestId('kart-course-value')).toHaveText(
    'Lantern Old Street',
  )
  await kartGo(page)
  const map = page.getByRole('img', { name: 'Track map' })
  await expect(map).toBeVisible()
  // The island's walls, drawn over the road
  await expect.poll(() => map.locator('line').count()).toBeGreaterThan(100)
  await expect(page.getByTestId('kart-race-clock')).toBeVisible({ timeout: 15_000 })
  await expect.poll(() => framesOf(page), { timeout: 30_000 }).toBeGreaterThan(10)
  expect(errors).toEqual([])
})

// e8-t14: the kart page itself, a time trial without the spike's tools; e8-t07 its kart and effects
test('the kart page races on Riverside without the tuning tools, and the sound switches', async ({
  page,
}) => {
  const errors = watchConsole(page)
  // 2026-11-23 (QA follow-up): the race and its chunks load first, as long as that takes on a busy
  // machine (an allowance of its own), and the drive is on the test's clock (kartClock.ts)
  test.info().setTimeout(test.info().timeout + LOADING_MS)
  await manualClock(page)
  await page.goto('/kart')
  await expect.poll(() => framesOf(page), { timeout: LOADING_MS }).toBeGreaterThan(5)
  await expect(page.locator('canvas[data-engine]')).toBeVisible()
  await kartSettings(page)
  await expect(page.getByTestId('kart-course')).toHaveAttribute('data-value', 'riverside')
  await expect(await kartChoices(page, 'kart-course')).toHaveText([
    'Test oval',
    'Golden Riverbank',
    "Fisherman's Wharf",
    'Five Tigers Hill',
    'Lantern Old Street',
    'Guanyin Hill Road',
    // 2026-11-18: the four technical tracks
    'Mangrove Channel',
    'Hobe Fort Hill',
    'Danhai Night Circuit',
    'Datun Ridgeline',
    // 2026-11-19: the two to learn by heart
    'Wharf Warehouses',
    'Hillside Lanes',
    // 2026-11-20: the first with real branches
    'Viaduct Works',
    'Zhuwei Flyover',
    // 2026-11-23: the high-platform track
    'Breakwater Roofs',
    // Season 2's two (feat/kart-season-2), marked while it is the season (2026-12-05)
    'Beitou Hot Spring Climb · NEW',
    'Bali Left Bank · NEW',
    // 2026-11-23 (#131): every track the other way round
    'Golden Riverbank (Reverse)',
    "Fisherman's Wharf (Reverse)",
    'Five Tigers Hill (Reverse)',
    'Lantern Old Street (Reverse)',
    'Guanyin Hill Road (Reverse)',
    'Mangrove Channel (Reverse)',
    'Hobe Fort Hill (Reverse)',
    'Danhai Night Circuit (Reverse)',
    'Datun Ridgeline (Reverse)',
    'Wharf Warehouses (Reverse)',
    'Hillside Lanes (Reverse)',
    'Viaduct Works (Reverse)',
    'Zhuwei Flyover (Reverse)',
    'Breakwater Roofs (Reverse)',
    'Beitou Hot Spring Climb (Reverse) · NEW',
    'Bali Left Bank (Reverse) · NEW',
  ])
  await expect(page.getByRole('button', { name: 'Tuning' })).toHaveCount(0)
  const sound = page.getByTestId('kart-sound')
  const before = await sound.textContent()
  await sound.click()
  await expect(sound).not.toHaveText(before ?? '')
  // ([prototype]) Go from the menu: the time trial's own screen
  await kartGo(page)
  await expect(page.getByText('Time trial')).toBeVisible()
  // Drive and drift a moment: the kart, its smoke and its marks run without a complaint
  await step(page, 5 * 60)
  await expect(page.getByTestId('kart-countdown')).toHaveCount(0)
  await page.locator('canvas[data-engine]').click()
  await page.keyboard.down('ArrowUp')
  await step(page, 150)
  await page.keyboard.down('ArrowLeft')
  await page.keyboard.down('KeyZ')
  await step(page, 36)
  await page.keyboard.up('KeyZ')
  await page.keyboard.up('ArrowLeft')
  await page.keyboard.up('ArrowUp')
  expect(errors).toEqual([])
})

// 2026-12-01 (docs/KART-PERF.md §23, shed.ts): the setting that lets a slow processor shed the
// picture's dearer parts: on to start with, kept when turned off; the level the race is at is read
// out (0 here: where the processor draws, nothing is ever shed)
test('the automatic picture setting is on to start with, kept off once turned off', async ({ page }) => {
  test.info().setTimeout(test.info().timeout + LOADING_MS)
  await page.goto('/kart')
  await expect.poll(() => framesOf(page), { timeout: LOADING_MS }).toBeGreaterThan(5)
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { __kartSpike: { render?: { shed: number } } }).__kartSpike.render?.shed,
      ),
    )
    .toBe(0)
  await kartSettings(page)
  await page.getByTestId('kart-settings-open').click()
  const auto = page.getByTestId('kart-settings-auto-quality')
  await expect(auto).toBeChecked()
  await auto.uncheck()
  await expect
    .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('tku-arcade.kart.settings') ?? '{}').autoQuality))
    .toBe(false)
  await page.reload()
  await expect.poll(() => framesOf(page), { timeout: LOADING_MS }).toBeGreaterThan(5)
  await kartSettings(page)
  await page.getByTestId('kart-settings-open').click()
  await expect(page.getByTestId('kart-settings-auto-quality')).not.toBeChecked()
})

// e8-t11: a best run kept in this browser shows as the record, and its ghost races along
test('a kept best run shows as the record, its ghost racing along', async ({ page }) => {
  const errors = watchConsole(page)
  const samples: number[] = []
  for (let step = 0; step <= 3600; step += 3) samples.push(-50, 88 - step * 0.4, 0)
  await page.addInitScript(
    (ghost) => {
      localStorage.setItem('tku-arcade.kart.ghost.test-oval', JSON.stringify(ghost))
      localStorage.setItem('tku-arcade.kart.bestLap.test-oval', '1100')
    },
    { track: 'test-oval', format: 1, total: 3600, laps: [1300, 1200, 1100], samples },
  )
  await page.goto('/kart?track=oval')
  await expect(page.locator('canvas[data-engine]')).toBeVisible()
  // ([prototype]) A link to a track drives at once; the menu shows the track's best too
  await toKartMenu(page)
  await expect(page.getByTestId('kart-main-best')).toContainText('1:00.000')
  await kartGo(page)
  await expect(page.getByTestId('kart-record')).toHaveText('1:00.000')
  // Some frames with the ghost drawn: a slow software renderer manages few
  await expect.poll(() => framesOf(page), { timeout: 15_000 }).toBeGreaterThan(30)
  // 2026-11-20 (§4.40): the ghost localStorage kept has moved to IndexedDB, and is gone from there
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('tku-arcade.kart.ghost.test-oval')))
    .toBeNull()
  expect(
    await page.evaluate(() =>
      JSON.parse(localStorage.getItem('tku-arcade.kart.bestRun.test-oval')!),
    ),
  ).toEqual({ total: 3600 })
  expect(errors).toEqual([])
})

// PR #88 left the top row crowded on a small screen. 2026-12-29 ([prototype]): the top row's
// controls are on the main menu's settings now; every one is in reach at every phone size, without
// the page scrolling sideways
for (const [width, height] of [
  [360, 740],
  [390, 844],
  [480, 320],
  [667, 375],
  [844, 390],
]) {
  test(`the main menu and its settings fit at ${width}×${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.addInitScript(() => localStorage.setItem('tku-arcade.kart.quality', 'low'))
    await page.goto('/kart')
    await expect(page.locator('canvas[data-engine]')).toBeVisible()
    await kartSettings(page)
    // Every control in reach: a click lands on it, not on something drawn over it
    await page.getByTestId('kart-sound').click()
    await kartPick(page, 'kart-course', 'harbour')
    // 2027-01-01: the menu's choice is not in the address (src/kart/menu/courseMemory.ts)
    await expect(page).not.toHaveURL(/track=/)
    await kartPick(page, 'kart-quality', 'low')
    await kartPick(page, 'kart-body', 'comet')
    await page.getByTestId('kart-controls-open').click({ trial: true })
    await kartMode(page, 'bots')
    await page.getByTestId('kart-bots-open').click({ trial: true })
    await kartGarage(page)
    await expect(page.getByTestId('kart-garage')).toBeVisible()
    await page.getByRole('button', { name: 'Close the garage' }).click()
    await kartGo(page)
    await expect(page.getByTestId('kart-help')).not.toHaveAttribute('open')
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    ).toBeLessThanOrEqual(0)
  })
}

// 2026-11-19: seventeen vehicles under tabs, a 3D preview of the pick, and the bikes
test('the garage narrows the vehicles by tab, previews the pick, and a bike races', async ({
  page,
}) => {
  test.setTimeout(90_000)
  const errors = watchConsole(page)
  await page.addInitScript(() => {
    localStorage.setItem('tku-arcade.kart.quality', 'low')
    localStorage.setItem('tku-arcade.kart.body', 'tide')
  })
  await page.goto('/kart?track=oval')
  await expect(page.locator('canvas[data-engine]')).toBeVisible()
  await kartGarage(page)
  const garage = page.getByTestId('kart-garage')
  // 2026-11-20 (§4.48): 20 vehicles with the item series, 2026-11-21 the season flagship, and the
  // drivers; 2026-12-05 the second season's flagship, and the three outfits (2026-11-23, outfits.ts:
  // this count had not been raised for them and failed on main too)
  await expect(garage.getByRole('radio')).toHaveCount(22 + 4 + OUTFIT_IDS.length)
  // The pick, drawn in 3D: its own canvas, and a switch for its N2O shape
  const preview = garage.getByTestId('kart-preview')
  await expect(preview.locator('canvas[data-engine]')).toBeVisible()
  await expect(preview).toHaveAttribute('data-kart', 'tide')
  await preview.getByRole('button', { name: 'N2O shape' }).click()
  await expect(preview).toHaveAttribute('data-open', 'true')
  // The bikes
  await garage.getByRole('tab', { name: 'Bikes' }).click()
  await expect(garage.getByRole('radiogroup').first().getByRole('radio')).toHaveCount(3)
  await garage.getByRole('radio', { name: /Swift/ }).click()
  await expect(preview).toHaveAttribute('data-kart', 'swift')
  await expect(garage.getByTestId('kart-tags')).toContainText('Bike')
  await expect(garage.getByTestId('kart-bike-note')).toBeVisible()
  // A series, then a tier
  await garage.getByRole('tab', { name: 'Reef' }).click()
  await expect(garage.getByRole('radio', { name: /Humpback/ })).toBeVisible()
  await expect(garage.getByRole('radio', { name: /Swift/ })).toHaveCount(0)
  await garage.getByRole('tab', { name: 'Entry' }).click()
  await expect(garage.getByRole('radio', { name: /Swift/ })).toHaveAttribute('aria-checked', 'true')
  await page.getByRole('button', { name: 'Close the garage' }).click()
  // The bike races: the page keeps it, and the scene draws on
  await expect(page.getByTestId('kart-preview')).toHaveCount(0)
  await kartSettings(page)
  await expect(page.getByTestId('kart-body')).toHaveAttribute('data-value', 'swift')
  await kartGo(page)
  await expect(page.getByTestId('kart-countdown')).toBeVisible({ timeout: 15_000 })
  await expect.poll(() => framesOf(page), { timeout: 30_000 }).toBeGreaterThan(10)
  expect(errors).toEqual([])
})

// 2026-11-21 (docs/KART-META.md): the track's quickest three in the menu and the garage, and the
// season flagship, which races
test('the garage recommends the track’s quickest karts, and the season flagship races', async ({
  page,
}) => {
  test.setTimeout(90_000)
  const errors = watchConsole(page)
  await page.addInitScript(() => {
    localStorage.setItem('tku-arcade.kart.quality', 'low')
    localStorage.setItem('tku-arcade.kart.body', 'tide')
  })
  await page.goto('/kart?track=harbour')
  await expect(page.locator('canvas[data-engine]')).toBeVisible()
  await kartSettings(page)
  await expect(page.getByTestId('kart-course-meta')).toContainText('Marlin · Swift · Hornet')
  await kartGarage(page)
  const garage = page.getByTestId('kart-garage')
  const meta = garage.getByTestId('kart-meta')
  await expect(meta).toHaveAttribute('data-track', 'harbour')
  await expect(meta.locator('[data-meta-pick]')).toHaveCount(3)
  await expect(garage.locator('[data-kart="swift"]')).toHaveAttribute('data-pick', 'true')
  // A pick from the three picks that kart
  await meta.locator('[data-meta-pick="hornet"]').click()
  await expect(garage.getByTestId('kart-preview')).toHaveAttribute('data-kart', 'hornet')
  // The garage says the season now (2026-12-05: the second)
  await expect(garage.getByTestId('kart-roster-season')).toHaveText('Season 2')
  // Season 1's flagship is an expert again, no longer marked
  await garage.getByRole('radio', { name: /Black Kite/ }).click()
  await expect(garage.getByTestId('kart-tags')).not.toContainText('Season flagship')
  await expect(garage.getByTestId('kart-flagship-note')).toHaveCount(0)
  // The flagship: its tier, its season, NEW, and what it costs
  await garage.getByRole('radio', { name: /Blue Magpie/ }).click()
  await expect(garage.getByTestId('kart-tags')).toContainText('Season flagship')
  await expect(garage.getByTestId('kart-season')).toHaveText('Season 2')
  await expect(garage.getByTestId('kart-new')).toHaveText('NEW')
  await expect(garage.getByTestId('kart-flagship-note')).toBeVisible()
  await expect(garage.getByTestId('kart-preview').locator('canvas[data-engine]')).toBeVisible()
  await page.getByRole('button', { name: 'Close the garage' }).click()
  await kartSettings(page)
  await expect(page.getByTestId('kart-body')).toHaveAttribute('data-value', 'magpie')
  await kartGo(page)
  await expect(page.getByTestId('kart-countdown')).toBeVisible({ timeout: 15_000 })
  await expect.poll(() => framesOf(page), { timeout: 30_000 }).toBeGreaterThan(10)
  expect(errors).toEqual([])
})

// PR #86 left a new kart restarting the race behind the open garage: the pick now waits for the
// panel to close, and the countdown starts then
test('a kart picked in the garage races once the garage closes', async ({ page }) => {
  test.setTimeout(60_000)
  await page.addInitScript(() => {
    localStorage.setItem('tku-arcade.kart.quality', 'low')
    localStorage.setItem('tku-arcade.kart.body', 'tide')
  })
  await page.goto('/kart?track=oval')
  await expect(page.locator('canvas[data-engine]')).toBeVisible()
  await kartGo(page)
  await expect(page.getByTestId('kart-countdown')).toHaveCount(0, { timeout: 15_000 })
  // ([prototype]) The garage is on the menu: the race goes on behind it, slowly, not restarted
  await kartGarage(page)
  await page.getByRole('radio', { name: 'Agei' }).click()
  await expect(page.getByRole('radio', { name: 'Agei' })).toHaveAttribute('aria-checked', 'true')
  await page.waitForTimeout(1500)
  await page.getByRole('button', { name: 'Close the garage' }).click()
  await kartSettings(page)
  await expect(page.getByTestId('kart-body')).toHaveAttribute('data-value', 'comet')
  await kartGo(page)
  await expect(page.getByTestId('kart-countdown')).toBeVisible({ timeout: 15_000 })
})
