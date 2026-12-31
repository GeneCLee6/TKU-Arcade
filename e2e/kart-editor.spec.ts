import { expect, test } from '@playwright/test'
import { kartGo, kartSettings, toKartMenu } from './kartMenu.ts'
import { joinRoom, newPerson } from './helpers.ts'
import { pacedClock } from './kartClock.ts'

// e10-t07, e10-t08: the track editor. A simple track laid from the piece library and closed with
// "Close the loop", its link shared and opened for a time trial the autopilot drives to the end
// (the record kept under the track's own hash); then the same link pasted into a race room, where
// two people race a lap on it, the room judging the laps. Headless Chromium draws with a software
// renderer (the flag lets it): slow, but the physics keeps time.
test.use({ launchOptions: { args: ['--enable-unsafe-swiftshader'] } })

// 2026-12-01: the race keeps up with the wall clock however slowly the page draws (kartClock.ts)
test.beforeEach(({ context }) => pacedClock(context))
test.setTimeout(300_000)

// 2026-11-30: the first visit opens the templates and the tour; these tests start from the starter
// loop, so the browser has been welcomed already (the workbench test below goes through the welcome)
test.beforeEach(async ({ context }, info) => {
  if (info.title.startsWith('the workbench')) return
  await context.addInitScript(() => localStorage.setItem('tku-arcade.kart.editor.welcomed', '1'))
})

/** Lays a short track in the editor and returns its share link */
async function layTrack(page: import('@playwright/test').Page): Promise<string> {
  // Welcomed already: no templates or tour over the starter loop
  await page.addInitScript(() => localStorage.setItem('tku-arcade.kart.editor.welcomed', '1'))
  await page.goto('/kart/editor')
  const editor = page.getByTestId('kart-editor')
  await expect(editor).toBeVisible()
  // The starter loop is legal; take it down to its first straight
  await expect(page.getByTestId('kart-editor-ok')).toBeVisible()
  const pieces = page.getByTestId('kart-editor-pieces').locator('li')
  await pieces.last().getByRole('button').click()
  while ((await pieces.count()) > 1) await page.getByTestId('kart-editor-remove').click()
  await expect(page.getByTestId('kart-editor-problems')).toBeVisible()
  // A hairpin, the back straight, then the editor closes the loop
  await page.getByTestId('kart-editor-add-hairpinRight').click()
  await page.getByTestId('kart-editor-add-straightLong').click()
  await expect(page.getByTestId('kart-editor-problems')).toContainText('not closed')
  await page.getByTestId('kart-editor-close').click()
  await expect(page.getByTestId('kart-editor-ok')).toBeVisible()
  await page.getByTestId('kart-editor-name').fill('Test Loop')
  await page.getByTestId('kart-editor-save').click()
  await page.getByTestId('kart-editor-share').click()
  const link = await page.getByTestId('kart-editor-link').inputValue()
  expect(link).toMatch(/\/kart\?custom=[A-Za-z0-9_-]+$/)
  // The share card is a sheet over the editor (2026-11-30): closed again
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('kart-editor-share-panel')).toBeHidden()
  return link
}

test('a track laid in the editor, shared and driven in a time trial', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.addInitScript(() => {
    localStorage.setItem('tku-arcade.kart.quality', 'low')
    localStorage.setItem('tku-arcade.language', 'en')
  })
  const link = await layTrack(page)
  // The save is in the list
  await page.getByTestId('kart-editor-saves').click()
  await expect(page.getByTestId('kart-editor-saves-panel')).toContainText('Test Loop')

  // A friend opens the link: the time trial is on that track, and the autopilot drives it
  await page.goto(`${new URL(link).pathname}${new URL(link).search}&autopilot`)
  // ([prototype]) A shared track's link drives at once; the menu has it as its track
  await toKartMenu(page)
  await expect(page.getByTestId('kart-main-track-value')).toHaveText('Test Loop')
  await kartSettings(page)
  await expect(page.getByTestId('kart-course')).toHaveAttribute('data-value', 'custom')
  await expect(page.getByTestId('kart-course-value')).toHaveText('Test Loop')
  await kartGo(page)
  await expect(page.getByTestId('kart-minimap')).toBeVisible()
  await expect(page.getByTestId('kart-results')).toBeVisible({ timeout: 240_000 })
  // The best run is kept under the track's hash and the physics' revision (CUSTOM_REVISION). Since
  // §4.40 localStorage keeps the record and IndexedDB the ghost
  const keys = await page.evaluate(() => Object.keys(localStorage))
  expect(keys.some((key) => /^tku-arcade\.kart\.bestRun\.custom-[a-z0-9]+@\d+$/.test(key))).toBe(true)
})

test('a race room on a track from the editor: pasted by the host, raced by two', async ({
  browser,
}) => {
  const viewport = { width: 1024, height: 700 }
  const ann = await newPerson(browser, { viewport })
  await pacedClock(ann)
  const bob = await newPerson(browser, { viewport })
  await pacedClock(bob)
  for (const page of [ann, bob]) {
    await page.addInitScript(() => localStorage.setItem('tku-arcade.kart.quality', 'low'))
  }
  const link = await layTrack(ann)
  const response = await ann.request.post('/api/rooms', {
    data: { gameId: 'kart', options: { track: 'riverside', laps: 1, mode: 'race' } },
  })
  const { id } = (await response.json()) as { id: string }
  await joinRoom(ann, `/r/${id}?autopilot`, 'Ann')
  await joinRoom(bob, `/r/${id}?autopilot`, 'Bob')
  // The host picks a custom track and pastes the link; a bad one is refused on the spot
  // (2026-11-22: the room's options are in the waiting room's Room settings)
  await ann.getByTestId('kart-lobby-settings').click()
  await bob.getByTestId('kart-lobby-settings').click()
  await ann.getByRole('combobox', { name: 'Track' }).selectOption('custom')
  await ann.getByTestId('kart-custom-paste').fill('https://example.com/kart?custom=nope')
  await ann.getByTestId('kart-custom-use').click()
  await expect(ann.getByText('That is not a working track link.')).toBeVisible()
  await ann.getByTestId('kart-custom-paste').fill(link)
  await ann.getByTestId('kart-custom-use').click()
  // Everyone sees which track it is
  for (const page of [ann, bob]) {
    await expect(page.getByTestId('kart-custom-summary').first()).toContainText('Test Loop')
    await page.getByRole('button', { name: 'Close' }).click()
  }
  // 2026-11-21: the race waits for everyone to be ready (shared/protocol.ts 8.)
  await bob.getByTestId('kart-lobby-ready').click()
  await expect(ann.getByTestId('kart-lobby-waiting')).toHaveText('Everyone is ready')
  await ann.getByRole('button', { name: 'Start game' }).click()
  for (const page of [ann, bob]) await expect(page.getByTestId('kart-race')).toBeVisible()
  for (const page of [ann, bob]) {
    await expect(page.getByText('Race over')).toBeVisible({ timeout: 180_000 })
  }
  // The room judged both laps on the custom track
  await expect(
    ann.getByRole('region', { name: 'Results' }).getByText(/Finished in \d:\d\d\.\d{3}/),
  ).toHaveCount(2)
})

// 2026-11-23 (#150): the moving obstacles in the editor: a barrier and a sliding container added
// from the library, their cycle set, drawn on the map, and refused at the start
test('barriers and sliding containers from the library, on the map, kept off the start', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.addInitScript(() => localStorage.setItem('tku-arcade.language', 'en'))
  await page.goto('/kart/editor')
  await expect(page.getByTestId('kart-editor-ok')).toBeVisible()
  const pieces = page.getByTestId('kart-editor-pieces').locator('li')
  // The back straight (piece 5) selected: a barrier goes in after it, then a container
  await pieces.nth(4).getByRole('button').click()
  await page.getByTestId('kart-editor-add-boomHalf').click()
  await expect(page.getByTestId('kart-editor-span')).toHaveValue('left')
  await page.getByTestId('kart-editor-period').fill('5')
  await page.getByTestId('kart-editor-period').press('Tab')
  await expect(pieces.nth(5)).toContainText('Barrier on the left, 80 m, every 5 s')
  await page.getByTestId('kart-editor-add-slider').click()
  await expect(pieces.nth(6)).toContainText('Sliding container')
  // The loop is open now; the editor closes it again
  await page.getByTestId('kart-editor-close').click()
  await expect(page.getByTestId('kart-editor-ok')).toBeVisible()
  await expect(page.getByTestId('kart-editor-obstacle')).toHaveCount(2)
  // One before the first piece, at the start line: refused, and the piece named
  await pieces.nth(5).getByRole('button').click()
  for (let step = 0; step < 5; step++) await page.getByRole('button', { name: 'Move up', exact: true }).click()
  await expect(pieces.first()).toContainText('Barrier')
  await expect(page.getByTestId('kart-editor-problems')).toContainText('start')
})

// 2026-11-30 (ROADMAP Q6): the workbench. The welcome's templates, two edits and Undo, a test run
// over the editor that comes back to the edits, and the share card with its map and QR code
test('the workbench: a template, two edits, Undo, a test run and the share card', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.addInitScript(() => {
    localStorage.setItem('tku-arcade.kart.quality', 'low')
    localStorage.setItem('tku-arcade.language', 'en')
  })
  await page.goto('/kart/editor?autopilot')
  // The first visit: the templates, the tour offered
  await expect(page.getByTestId('kart-editor-templates-panel')).toBeVisible()
  await page.getByTestId('kart-editor-welcome-tour').uncheck()
  await page.getByTestId('kart-editor-template-ring').click()
  await expect(page.getByTestId('kart-editor-templates-panel')).toBeHidden()
  await expect(page.getByTestId('kart-editor-tour')).toBeHidden()
  await expect(page.getByTestId('kart-editor-ok')).toBeVisible()
  const rows = page.getByTestId('kart-editor-piece-row')
  const before = await rows.count()

  // Two edits: a straight added, then taken out; Undo brings it back and Redo takes it out again
  await rows.first().getByRole('button').click()
  await page.getByTestId('kart-editor-add-straightLong').click()
  await expect(rows).toHaveCount(before + 1)
  await page.getByTestId('kart-editor-remove').click()
  await expect(rows).toHaveCount(before)
  await page.getByTestId('kart-editor-undo').click()
  await expect(rows).toHaveCount(before + 1)
  await page.getByTestId('kart-editor-redo').click()
  await expect(rows).toHaveCount(before)
  await expect(page.getByTestId('kart-editor-ok')).toBeVisible()
  await page.getByTestId('kart-editor-name').fill('Workbench Ring')

  // The tour again from its button, a step on and skipped; the shortcuts' table with "?"
  await page.getByTestId('kart-editor-tour-start').click()
  await page.getByTestId('kart-editor-tour-next').click()
  await page.getByTestId('kart-editor-tour-skip').click()
  await expect(page.getByTestId('kart-editor-tour')).toBeHidden()
  await page.getByTestId('kart-editor-undo').focus()
  await page.keyboard.press('?')
  await expect(page.getByTestId('kart-editor-keys-panel')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('kart-editor-keys-panel')).toBeHidden()

  // A test run, one lap, driven by the autopilot; back to the editor with the edits kept
  await page.getByTestId('kart-editor-test-run').click()
  await expect(page.getByTestId('kart-editor-run')).toBeVisible()
  await expect(page.getByTestId('kart-editor-run-done')).toBeVisible({ timeout: 240_000 })
  await page.getByTestId('kart-editor-run-done').click()
  await expect(page.getByTestId('kart-editor-run')).toBeHidden()
  await expect(rows).toHaveCount(before)
  await expect(page.getByTestId('kart-editor-name')).toHaveValue('Workbench Ring')

  // The share card: the map, the QR code and the link
  await page.getByTestId('kart-editor-share').click()
  await expect(page.getByTestId('kart-editor-share-thumb')).toBeVisible()
  await expect(page.getByTestId('kart-editor-share-qr').locator('svg, canvas')).toBeVisible()
  await expect(page.getByTestId('kart-editor-link')).toHaveValue(/\/kart\?custom=[A-Za-z0-9_-]+$/)

  // The page itself never scrolls: the panels do
  const scroll = await page.evaluate(() => ({
    page: document.scrollingElement!.scrollHeight - window.innerHeight,
  }))
  expect(scroll.page).toBeLessThanOrEqual(1)
})
