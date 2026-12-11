import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { readReplayFile } from '../shared/kart/replayFile.ts'
import { pacedClock } from './kartClock.ts'

// Racing the computer (owner 2026-11-17; docs/ARCHITECTURE.md §4.20): /kart's menu starts an item
// race against a computer kart, run by the race room's own rules in this browser. The player drives
// with the test autopilot (`?autopilot`); the race counts down, the bot's kart is drawn from its
// frames, both pick up boxes, and the results come up with both names. Headless Chromium draws with
// a software renderer (the flag lets it): slow, but the physics keeps time.
test.use({ launchOptions: { args: ['--enable-unsafe-swiftshader'] } })

// 2026-12-01: the race keeps up with the wall clock however slowly the page draws (kartClock.ts)
test.beforeEach(({ context }) => pacedClock(context))
test.setTimeout(240_000)

interface RaceReading {
  counted: boolean
  countdown: number | null
  others: number
  crossings: number
  pickups: number
}

const race = (page: Page): Promise<RaceReading | null> =>
  page.evaluate(() => (window as unknown as { __kartRace?: RaceReading }).__kartRace ?? null)

test('one person races a computer kart in an item race, from the menu to the results', async ({
  page,
}, testInfo) => {
  test.setTimeout(240_000)
  await page.setViewportSize({ width: 960, height: 600 })
  await page.addInitScript(() => {
    localStorage.setItem('tku-arcade.kart.quality', 'low')
    localStorage.setItem('tku-arcade.language', 'en')
    // 2026-11-23 (§4.97): in street wear, kept in the replay's file
    localStorage.setItem('tku-arcade.kart.driver', 'heart')
    localStorage.setItem('tku-arcade.kart.outfit.heart', 'street')
  })
  await page.goto('/kart?autopilot')
  // Below 1180 px the top row's controls are in its menu
  await page.getByTestId('kart-menu').click()
  await page.getByTestId('kart-bots-open').click()
  const setup = page.getByTestId('kart-bots-setup')
  await expect(setup).toBeVisible()
  await setup.getByTestId('kart-bots-track').selectOption('riverside')
  await setup.getByTestId('kart-bots-count').selectOption('1')
  // 2026-11-20 (§4.40): four levels, the expert the fourth
  await expect(setup.getByTestId('kart-bots-difficulty').locator('option')).toHaveText([
    'Easy',
    'Normal',
    'Hard',
    'Expert',
  ])
  await setup.getByTestId('kart-bots-difficulty').selectOption('easy')
  await setup.getByTestId('kart-bots-mode').selectOption('items')
  await setup.getByTestId('kart-bots-laps').selectOption('1')
  // 2026-12-11: the race's seed (BotRaceView.tsx) fixed: it draws the computer's kart and its line. The
  // autopilot drives through the middle box of each row, and a box taken is back only after 3 s: with
  // some seeds the computer drove that same line a second or two ahead, and left it none all race
  await page.evaluate(() => {
    const random = Math.random
    Math.random = () => 0.4
    Object.assign(window, { __random: () => (Math.random = random) })
  })
  await setup.getByTestId('kart-bots-start').click()

  await expect(page.getByTestId('kart-race')).toBeVisible({ timeout: 30_000 })
  await page.evaluate(() => void (window as unknown as { __random: () => unknown }).__random())
  // 2026-11-23 (owner: "one shot with everyone in it"): one group shot of the grid under the track's
  // card, skipped by a key. And the sound is on already, no key pressed: the click on the menu's
  // Race woke it (owner: "no sound when you first get in, only once you start driving")
  const card = page.getByTestId('kart-intro')
  await expect(card).toBeVisible({ timeout: 30_000 })
  await expect(card).toContainText('Golden Riverbank')
  await expect(page.getByTestId('kart-driver-card')).toHaveCount(0)
  const sound = () =>
    page.evaluate(
      () =>
        (window as unknown as { __kartSpike?: { sound?: { state: string; steps: number; beeps: number } } })
          .__kartSpike?.sound ?? null,
    )
  await expect.poll(async () => (await sound())?.state, { timeout: 10_000 }).toBe('running')
  await expect.poll(async () => (await sound())?.steps ?? 0, { timeout: 10_000 }).toBeGreaterThan(0)
  await expect(page.getByTestId('kart-sound-tap')).toHaveCount(0)
  await page.keyboard.press('KeyM')
  await expect(card).toBeHidden()
  // The 3, 2, 1 and GO heard (a beep sounds only on a running context)
  await expect.poll(async () => (await sound())?.beeps ?? 0, { timeout: 30_000 }).toBeGreaterThanOrEqual(3)
  await expect
    .poll(async () => (await race(page))?.counted ?? false, { timeout: 30_000 })
    .toBe(true)
  // 2026-11-20: on its place on the grid and drawn there during the countdown, before GO
  await expect
    .poll(
      async () => {
        const reading = await race(page)
        return (reading?.countdown ?? 0) > 0 ? (reading?.others ?? 0) : -1
      },
      { timeout: 30_000 },
    )
    .toBe(1)
  // The bot's kart, drawn from the frames it sends the room
  await expect.poll(async () => (await race(page))?.others ?? 0, { timeout: 30_000 }).toBe(1)
  await expect(page.getByTestId('kart-item')).toBeVisible()
  // The item slot is at the top of the screen, in the middle (owner 2026-11-18), clear of the place
  // and of the pause button (2026-11-22, in place of the one that left the race)
  const slot = (await page.getByTestId('kart-item').boundingBox())!
  expect(Math.abs(slot.x + slot.width / 2 - 480)).toBeLessThan(8)
  expect(slot.y + slot.height).toBeLessThan(150)
  expect(slot.width).toBeGreaterThan(120)
  const place = (await page.getByTestId('kart-place').boundingBox())!
  const quit = (await page.getByRole('button', { name: 'Pause (Esc)' }).boundingBox())!
  expect(place.x + place.width).toBeLessThanOrEqual(quit.x)
  expect(quit.x + quit.width).toBeLessThan(slot.x)
  await expect
    .poll(async () => (await race(page))?.pickups ?? 0, { timeout: 90_000 })
    .toBeGreaterThan(0)
  // 2026-11-22 (§4.73): Esc pauses: the menu, and the race stands still (no physics step, the room's
  // clock with it), then goes on where it was
  const ticks = () =>
    page.evaluate(() => (window as unknown as { __kartSpike?: { tick: number } }).__kartSpike?.tick ?? 0)
  await page.keyboard.press('Escape')
  const menu = page.getByTestId('kart-pause')
  await expect(menu).toBeVisible()
  await expect(menu).toHaveAttribute('data-paused', 'true')
  await expect(menu.getByTestId('kart-pause-restart')).toBeVisible()
  await expect(menu.getByTestId('kart-pause-menu')).toBeVisible()
  await expect(menu.getByTestId('kart-pause-lobby')).toBeVisible()
  const held = await ticks()
  await page.waitForTimeout(1_500)
  expect(await ticks()).toBe(held)
  // The settings, and back
  await menu.getByTestId('kart-pause-settings').click()
  await expect(menu.getByTestId('kart-settings')).toBeVisible()
  await expect(menu.getByTestId('kart-volume-ambience')).toBeVisible()
  await menu.getByTestId('kart-settings-done').click()
  await menu.getByTestId('kart-pause-resume').click()
  await expect(menu).toBeHidden()
  await expect.poll(ticks, { timeout: 10_000 }).toBeGreaterThan(held)
  // One lap: its time as the line is crossed (2026-11-23), the finish's show (the place, the
  // confetti), the podium, then the results with both karts
  await expect(page.getByTestId('kart-lap-split')).toContainText(/Lap 1\s*\d:\d\d\.\d{3}/, { timeout: 180_000 })
  await expect(page.getByTestId('kart-celebration')).toBeVisible({ timeout: 180_000 })
  const podium = page.getByTestId('kart-podium')
  await expect(podium).toBeVisible({ timeout: 180_000 })
  await expect(podium.getByTestId('kart-podium-1')).toBeVisible()
  const results = page.getByTestId('kart-bots-results')
  // It ends by itself (about seven seconds)
  await expect(results).toBeVisible({ timeout: 30_000 })
  await expect(podium).toBeHidden()
  await expect(results.getByTestId('kart-standings').locator('li')).toHaveCount(2)
  await expect(results).toContainText('(CPU)')
  await expect(results.getByTestId('kart-bots-again')).toBeVisible()

  // 2026-11-20 (docs/KART-NETCODE.md §11.4): the race kept as a file, and opened again from it
  const save = results.getByTestId('kart-replay-download')
  await expect(save).toBeEnabled()
  const [download] = await Promise.all([page.waitForEvent('download'), save.click()])
  expect(download.suggestedFilename()).toMatch(/^tku-kart-riverside-\d{8}-\d{4}\.tkureplay$/)
  const file = testInfo.outputPath('race.tkureplay')
  await download.saveAs(file)
  // 2026-11-23 (§4.97): what each driver wore is in the file's header (a frame has no room for it):
  // the player's street wear (the player is the last seat); the computer's own draw, unless the suit
  const saved = await readReplayFile(new Uint8Array(readFileSync(file)))
  expect(saved.ok && saved.file.outfits).toContainEqual({ seat: 1, outfit: 'street' })
  await page.goto('/kart/replay')
  const picker = page.getByTestId('kart-replay-file')
  await picker.getByTestId('kart-replay-file-input').setInputFiles({
    name: 'nonsense.tkureplay',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from('not a replay at all'),
  })
  await expect(picker.getByTestId('kart-replay-problem')).toHaveAttribute('data-problem', 'notReplay')
  await picker.getByTestId('kart-replay-file-input').setInputFiles(file)
  await expect(page.getByTestId('kart-replay')).toBeVisible({ timeout: 60_000 })
  // Both karts by name. 2026-12-10: the name over a kart is drawn by the scene now (art/nameTags.ts,
  // docs/KART-PERF.md §34), so the computer's is read where the page says who is followed
  const replay = page.getByTestId('kart-replay')
  await expect(replay).toContainText('Watching You')
  await replay.getByRole('button', { name: 'Next kart' }).click()
  await expect(replay).toContainText(/Watching .*\(CPU\)/)
  await expect(page.getByTestId('kart-replay-notice')).toHaveCount(0)
})
