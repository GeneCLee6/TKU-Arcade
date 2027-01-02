import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { newPerson, playToResult } from './helpers.ts'

// 2026-12-31 [prototype]: the next pages as a games console's screens on a wide screen (≥ 1200 x 760):
// a table game's result (src/components/console/ConsoleResult.tsx), a game's rules
// (src/pages/ConsoleRules.tsx), /me (src/achievements/ConsoleProfile.tsx); and the problem panel at
// every size (the missing page). A smaller screen keeps the first three as they were

const WIDE = { width: 1920, height: 1080 }

async function noSeriousProblems(page: Page, selector: string) {
  const scan = await new AxeBuilder({ page }).include(selector).analyze()
  expect(
    scan.violations
      .filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
      .map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target).join(' ')}`),
  ).toEqual([])
}

const oneScreen = (page: Page) => page.evaluate(() => document.documentElement.scrollHeight <= innerHeight)

test('the result as a console screen: standings, thick buttons, keys, R for a rematch', async ({ page, browser }) => {
  test.setTimeout(120_000)
  const guest = await newPerson(browser, { reducedMotion: 'reduce' })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  // Played on the smaller screen (the waiting room as it was), then the window made wide
  const panel = await playToResult(page, guest)
  await expect(page.getByTestId('console-result')).toHaveCount(0)
  await page.setViewportSize(WIDE)
  await guest.setViewportSize(WIDE)
  const result = page.getByTestId('console-result')
  await expect(result).toBeVisible()
  await expect(panel).toBeVisible()

  // The winner's row stands out and says so. The dice may tie the two (equal seniority shares the
  // first place, 2027-01-02): every #1 is a winner then, and only a #1 is
  const rows = result.locator('li:has(> [data-place])')
  await expect(rows).toHaveCount(2)
  for (const row of await rows.all()) {
    const first = (await row.locator('[data-place]').innerText()) === '#1'
    if (first) {
      await expect(row).toHaveAttribute('data-top', '')
      await expect(row).toContainText('Winner')
    } else {
      await expect(row).not.toHaveAttribute('data-top')
      await expect(row).not.toContainText('Winner')
    }
  }
  await expect(result.locator('li[data-top]').first()).toBeVisible()
  // 2027-01-02: on the smallest console screen too, each name has room (it went a letter to a line
  // beside Promotion's office); what the game says of a standing takes at most 40% of the row
  await page.setViewportSize({ width: 1280, height: 760 })
  await expect(result).toBeVisible()
  for (const who of await result.locator('[data-who]').all()) {
    expect((await who.boundingBox())!.width).toBeGreaterThan(200)
  }
  await page.setViewportSize(WIDE)
  // The host's thick buttons; the guest has the replay and the way back only
  await expect(result.getByRole('button', { name: 'Rematch' })).toBeEnabled()
  await expect(result.getByRole('button', { name: 'Back to waiting room' })).toBeVisible()
  await expect(result.getByRole('link', { name: 'Watch the replay' })).toBeVisible()
  await expect(result.getByRole('link', { name: 'Back to the lobby' })).toBeVisible()
  const other = guest.getByTestId('console-result')
  await expect(other.getByRole('link', { name: 'Back to the lobby' })).toBeVisible()
  await expect(other.getByRole('button', { name: 'Rematch' })).toHaveCount(0)
  await noSeriousProblems(page, '[data-testid="console-result"]')

  // The arrows go along the buttons
  await page.locator('body').click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('ArrowRight')
  await expect(result.getByRole('button', { name: 'Rematch' })).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(result.getByRole('button', { name: 'Back to waiting room' })).toBeFocused()
  // R: a rematch
  await page.keyboard.press('r')
  await expect(result).toBeHidden()
  await expect(page.getByRole('button', { name: 'Roll', exact: true })).toBeVisible()
  await guest.context().close()
})

test('the rules as a console screen: the editions as the menu, the arrows between them, the text to read', async ({ browser }) => {
  const page = await newPerson(browser, { viewport: WIDE })
  await page.goto('/games/promotion/rules')
  const screen = page.getByTestId('console-rules')
  await expect(screen).toBeVisible()
  await expect(page.getByRole('heading', { level: 1, name: /How to play/ })).toBeVisible()
  expect(await oneScreen(page)).toBe(true)
  const editions = page.getByRole('navigation', { name: 'Editions' })
  await expect(editions.getByRole('link', { name: 'Simple edition' })).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('link', { name: 'Back to the lobby' })).toBeVisible()
  await noSeriousProblems(page, '[data-testid="console-rules"]')
  await page.keyboard.press('ArrowRight')
  await page.waitForURL((url) => url.searchParams.get('edition') === 'full')
  await expect(editions.getByRole('link', { name: 'Full edition' })).toHaveAttribute('aria-current', 'page')

  // A smaller screen: the page as it was
  await page.setViewportSize({ width: 1280, height: 720 })
  await expect(screen).toHaveCount(0)
  await page.context().close()
})

test('/me as a console screen: the title as a row, sharing as a switch, the categories by the arrows', async ({ browser }) => {
  const page = await newPerson(browser, { viewport: WIDE })
  await page.goto('/me')
  const screen = page.getByTestId('console-profile')
  await expect(screen).toBeVisible()
  expect(await oneScreen(page)).toBe(true)
  await expect(screen.locator('select')).toHaveCount(0)
  await expect(screen.getByTestId('achievement-wall').locator('li').first()).toBeVisible()

  // The title steps through its values (no badge won yet: automatic, none)
  const title = screen.getByRole('button', { name: /Title on your card/ })
  await expect(title).toContainText('Automatic')
  await title.click()
  await expect(title).toContainText('No title')
  await title.press('ArrowLeft')
  await expect(title).toContainText('Automatic')

  const share = screen.getByRole('switch', { name: 'Show my card in rooms' })
  await expect(share).toHaveAttribute('aria-checked', 'true')
  await share.click()
  await expect(share).toHaveAttribute('aria-checked', 'false')

  const filters = screen.getByRole('group', { name: 'Show' })
  await expect(filters.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true')
  await page.locator('body').click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('ArrowRight')
  await expect(filters.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'false')
  await noSeriousProblems(page, '[data-testid="console-profile"]')
  await page.context().close()
})

for (const viewport of [WIDE, { width: 390, height: 844 }]) {
  test(`the missing page as the console's problem panel at ${viewport.width} px`, async ({ browser }) => {
    const page = await newPerson(browser, { viewport })
    await page.goto('/no/such/page')
    const panel = page.locator('[data-state="problem"]')
    await expect(panel.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible()
    const home = panel.getByRole('link', { name: 'Back to the lobby' })
    await expect(home).toBeVisible()
    // Inside the screen, edge to edge of the panel's padding
    const box = await panel.boundingBox()
    expect(box!.x).toBeGreaterThanOrEqual(0)
    expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width)
    await noSeriousProblems(page, '[data-state="problem"]')
    await home.click()
    await page.waitForURL((url) => url.pathname === '/')
    await page.context().close()
  })
}
