import { expect, test, type Page } from '@playwright/test'
import { kartGo, kartSettings, kartPick } from './kartMenu.ts'
import { raceTrack } from '../shared/kart/tracks/registry.ts'
import { pacedClock } from './kartClock.ts'

// 2026-11-22 (docs/ARCHITECTURE.md §4.66): the technical showcase, a road over a road. It opens from
// /kart's course picker with the viaduct drawn over the underpass on its minimap; the autopilot
// drives it through the underpass and then over the viaduct, the same place on the plan, each at
// its own height; and the editor offers the viaduct, the underpass and the banked bends.
// Headless Chromium draws with a software renderer (the flag lets it).
test.use({ launchOptions: { args: ['--enable-unsafe-swiftshader'] } })

// 2026-12-01: the race keeps up with the wall clock however slowly the page draws (kartClock.ts)
test.beforeEach(({ context }) => pacedClock(context))
test.setTimeout(240_000)

interface SpikeReading {
  frames: number
  state?: { x: number; z: number; y?: number }
}

const spike = (page: Page): Promise<SpikeReading | null> =>
  page.evaluate(() => (window as unknown as { __kartSpike?: SpikeReading }).__kartSpike ?? null)

const prepare = async (page: Page) => {
  await page.addInitScript(() => {
    localStorage.setItem('tku-arcade.kart.quality', 'low')
    localStorage.setItem('tku-arcade.language', 'en')
  })
}

test('the Zhuwei Flyover opens from the course picker, its viaduct drawn over the underpass on the map', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await prepare(page)
  await page.goto('/kart')
  await expect(page.locator('canvas[data-engine]')).toBeVisible()
  await kartSettings(page)
  await kartPick(page, 'kart-course', 'zhuwei')
  // 2027-01-01: the menu's choice is not in the address (src/kart/menu/courseMemory.ts)
  await expect(page).not.toHaveURL(/track=/)
  await expect(page.getByTestId('kart-course-value')).toHaveText(
    'Zhuwei Flyover',
  )
  await kartGo(page)
  await expect(page.getByTestId('kart-minimap-overpass')).toHaveCount(1)
  await expect
    .poll(async () => (await spike(page))?.frames ?? 0, { timeout: 40_000 })
    .toBeGreaterThan(10)
  expect(errors).toEqual([])
})

test('the autopilot goes through the underpass and over the viaduct, the same place at two heights', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await prepare(page)
  const crossing = raceTrack('zhuwei')!.crossings![0]!
  await page.goto('/kart/spike?track=zhuwei&autopilot')
  const heights: number[] = []
  // Under first (the underpass comes before the viaduct in a lap), then over
  for (const want of ['under', 'over'] as const) {
    await expect
      .poll(
        async () => {
          const state = (await spike(page))?.state
          if (!state || Math.hypot(state.x - crossing.x, state.z - crossing.z) > 12) return 'away'
          heights.push(state.y ?? 0)
          return (state.y ?? 0) < -3 ? 'under' : (state.y ?? 0) > 3 ? 'over' : 'between'
        },
        { timeout: 120_000, intervals: [50] },
      )
      .toBe(want)
  }
  expect(Math.min(...heights)).toBeLessThan(-4)
  expect(Math.max(...heights)).toBeGreaterThan(4)
  expect(errors).toEqual([])
})

test('the editor offers the viaduct, the underpass and the banked bends', async ({ page }) => {
  await prepare(page)
  // Welcomed already (kart-editor.spec.ts, since 2026-11-30): no templates over the piece library
  await page.addInitScript(() => localStorage.setItem('tku-arcade.kart.editor.welcomed', '1'))
  await page.goto('/kart/editor')
  for (const id of ['overpass', 'underpass', 'bankedLeft', 'bankedRight']) {
    await expect(page.getByTestId(`kart-editor-add-${id}`)).toBeVisible()
  }
  await page.getByTestId('kart-editor-add-bankedRight').click()
  await expect(page.getByTestId('kart-editor-bank')).toBeVisible()
  await page.getByTestId('kart-editor-add-overpass').click()
  await expect(page.getByTestId('kart-editor-overpass-rise')).toBeVisible()
})
