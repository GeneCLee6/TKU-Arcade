import { expect, test, type Page } from '@playwright/test'
import { trackLedges } from '../shared/kart/ledges.ts'
import { raceTrack } from '../shared/kart/tracks/registry.ts'

// Season 2's two tracks (docs/KART-WORLD.md §4.5): each opens from /kart's course picker and draws;
// on the Bali Left Bank the master driver (`?autopilot=master`) flies off the first ramp onto the observation deck.
// Headless Chromium draws with a software renderer (the flag lets it).
test.use({ launchOptions: { args: ['--enable-unsafe-swiftshader'] } })
test.setTimeout(360_000)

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

test('the two season 2 tracks open from the course picker', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await prepare(page)
  await page.goto('/kart')
  await expect(page.locator('canvas')).toBeVisible()
  const picker = page.getByTestId('kart-course')
  for (const [id, name] of [
    ['beitou', 'Beitou Hot Spring Climb'],
    ['bali', 'Bali Left Bank'],
  ] as const) {
    await picker.selectOption(id)
    await expect(page).toHaveURL(new RegExp(`track=${id}`))
    await expect(picker.locator('option:checked')).toHaveText(name)
    await expect
      .poll(async () => (await spike(page))?.frames ?? 0, { timeout: 40_000 })
      .toBeGreaterThan(10)
  }
  expect(errors).toEqual([])
})

test('on the Bali Left Bank the master flies onto the observation deck', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await prepare(page)
  const track = raceTrack('bali')!
  const [deck] = trackLedges(track)
  const fork = track.forks![deck!.fork]!
  // In the fastest kart there is but the flagship (the egret, speed +2)
  await page.addInitScript(() => localStorage.setItem('tku-arcade.kart.body', 'heron'))
  const high = fork.path.filter((point, index) => index >= fork.rise! && (point.y ?? 0) >= deck!.top - 0.1)
  const middle = high[Math.floor(high.length / 2)]!
  await page.goto('/kart/spike?track=bali&autopilot=master')
  await expect
    .poll(
      async () => {
        const state = (await spike(page))?.state
        if (!state || Math.hypot(state.x - middle.x, state.z - middle.z) > 14) return false
        return (state.y ?? 0) > deck!.top - 1
      },
      { timeout: 180_000, intervals: [50] },
    )
    .toBe(true)
  expect(errors).toEqual([])
})
