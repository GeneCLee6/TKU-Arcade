import { expect, test, type Page } from '@playwright/test'
import { kartBots, kartChoices, kartGo, kartPick, kartSettings } from './kartMenu.ts'
import { pacedClock } from './kartClock.ts'

// 2026-11-19 (docs/ARCHITECTURE.md §4.38, docs/KART-FEEL.md §11): the two tracks to learn by heart.
// Each opens from /kart's course picker as a time trial with its minimap (its walls on it) and draws
// without a complaint; the race against the computer and the Grand Prix offer them (the Backstreet
// Cup); the driver who knows the wharf (`?autopilot=master`) lands a drift jump on it; and the rules
// page explains the techniques.
// Headless Chromium draws with a software renderer (the flag lets it).
test.use({ launchOptions: { args: ['--enable-unsafe-swiftshader'] } })

// 2026-12-01: the race keeps up with the wall clock however slowly the page draws (kartClock.ts)
test.beforeEach(({ context }) => pacedClock(context))
test.setTimeout(240_000)

interface SpikeReading {
  frames: number
  state: { driftJumps?: number }
}

const spike = (page: Page): Promise<SpikeReading | null> =>
  page.evaluate(() => (window as unknown as { __kartSpike?: SpikeReading }).__kartSpike ?? null)

const TRACKS = [
  ['wharf', 'Wharf Warehouses'],
  ['lanes', 'Hillside Lanes'],
  // 2026-11-20: the first with real branches (shared/kart/branches.ts)
  ['works', 'Viaduct Works'],
] as const

const prepare = async (page: Page, small = true) => {
  if (small) await page.setViewportSize({ width: 960, height: 600 })
  await page.addInitScript(() => {
    localStorage.setItem('tku-arcade.kart.quality', 'low')
    localStorage.setItem('tku-arcade.language', 'en')
  })
}

for (const [id, name] of TRACKS) {
  test(`${name} opens from the course picker as a time trial, its walls on the map`, async ({
    page,
  }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await prepare(page, false)
    await page.goto('/kart')
    await expect(page.locator('canvas[data-engine]')).toBeVisible()
    await kartSettings(page)
    await kartPick(page, 'kart-course', id)
    // 2027-01-01: the menu's choice is not in the address (src/kart/menu/courseMemory.ts)
    await expect(page).not.toHaveURL(/track=/)
    await expect(page.getByTestId('kart-course-value')).toHaveText(name)
    await kartGo(page)
    const map = page.getByRole('img', { name: 'Track map' })
    await expect(map).toBeVisible()
    // The sheds, the rows and the fences are drawn on the map, over the road
    // (the works has fewer walls, and its branches drawn as roads of their own)
    await expect.poll(() => map.locator('line').count()).toBeGreaterThan(id === 'works' ? 8 : 40)
    // 2026-11-23: and the long shed's roof, a high platform, a fourth
    if (id === 'works') await expect(page.getByTestId('kart-minimap-branch')).toHaveCount(4)
    await expect(page.getByTestId('kart-race-clock')).toBeVisible({ timeout: 20_000 })
    await expect
      .poll(async () => (await spike(page))?.frames ?? 0, { timeout: 40_000 })
      .toBeGreaterThan(10)
    expect(errors).toEqual([])
  })
}

test('the race against the computer and the Backstreet Cup offer the two tracks', async ({
  page,
}) => {
  await prepare(page)
  await page.goto('/kart')
  await kartBots(page)
  const setup = page.getByTestId('kart-bots-setup')
  await expect(setup).toBeVisible()
  const tracks = await kartChoices(setup, 'kart-bots-track')
  for (const [id, name] of TRACKS) {
    await expect(tracks.and(setup.locator(`[data-value="${id}"]`))).toHaveText(name)
  }
  await setup.getByTestId('kart-bots-track-value').click()
  await page.getByTestId('kart-cup-open').click()
  const cup = page.getByTestId('kart-cup-setup')
  await expect(cup).toBeVisible()
  await kartPick(cup, 'kart-cup-cup', 'backstreet')
  await expect(cup.getByRole('listitem')).toHaveText([
    'Danhai Night Circuit',
    'Wharf Warehouses',
    'Hillside Lanes',
    'Viaduct Works',
    'Zhuwei Flyover',
    'Breakwater Roofs',
  ])
})

test('the driver who knows the wharf lands a drift jump on it', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await prepare(page)
  await page.goto('/kart/spike?track=wharf&autopilot=master')
  await expect(page.locator('canvas[data-engine]')).toBeVisible()
  // The loading ramp is ten seconds or so from GO; a slow machine drives the same steps, later
  await expect
    .poll(async () => (await spike(page))?.state.driftJumps ?? 0, { timeout: 150_000 })
    .toBeGreaterThanOrEqual(1)
  expect(errors).toEqual([])
})

test('the driver who knows the works takes its branches: the map draws them, the laps count', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await prepare(page)
  await page.goto('/kart/spike?track=works&autopilot=master')
  await expect(page.locator('canvas[data-engine]')).toBeVisible()
  // Three branches on the map, each a road of its own, and the long shed's roof (2026-11-23)
  await expect(page.getByTestId('kart-minimap-branch')).toHaveCount(4)
  // The loading deck is entered by a drift jump off the first ramp, a few seconds from GO
  await expect
    .poll(async () => (await spike(page))?.state.driftJumps ?? 0, { timeout: 150_000 })
    .toBeGreaterThanOrEqual(1)
  expect(errors).toEqual([])
})

test('the rules explain the advanced techniques', async ({ page }) => {
  await prepare(page)
  await page.goto('/games/kart/rules')
  await expect(page.getByRole('heading', { name: 'Advanced techniques' })).toBeVisible()
  await expect(page.getByText('Drift jump', { exact: true })).toBeVisible()
  await expect(page.getByText('Through the slot', { exact: true })).toBeVisible()
})
