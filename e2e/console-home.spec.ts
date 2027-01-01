import { expect, test } from '@playwright/test'

// 2026-12-30 [prototype]: the lobby as a games console's menu on a wide screen (src/pages/ConsoleHome.tsx)
test.describe('the console lobby at 1920 x 1080', () => {
  test.use({ viewport: { width: 1920, height: 1080 } })

  test('one screen; the keys choose a game, Enter opens its room', async ({ page }) => {
    await page.goto('/')
    const home = page.getByTestId('console-home')
    await expect(home).toBeVisible()
    // Nothing past the window
    expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight)).toBe(true)

    const games = home.getByRole('navigation', { name: 'Games' })
    const chosen = games.locator('[aria-current]')
    await expect(chosen).toHaveCount(1)
    const first = await chosen.getAttribute('data-console-game')

    await page.keyboard.press('ArrowDown')
    await expect(chosen).not.toHaveAttribute('data-console-game', first ?? '')
    await expect(chosen).toBeFocused()
    const name = (await chosen.locator('span').first().textContent()) ?? ''
    await expect(home.getByRole('heading', { level: 2 })).toHaveText(name)
    await page.keyboard.press('ArrowUp')
    await expect(chosen).toHaveAttribute('data-console-game', first ?? '')

    // A click only chooses
    await games.locator('[data-console-game="holdem"]').click()
    await expect(home.getByRole('heading', { level: 2 })).toHaveText("Texas Hold'em")
    await expect(page).toHaveURL(/\/$/)

    // The other panels are tabs, and Esc comes back
    await home.getByRole('tab', { name: 'Public rooms' }).click()
    await expect(page.getByTestId('public-rooms')).toBeVisible()
    await home.getByRole('tab', { name: 'Play the computer' }).click()
    await expect(page.getByTestId('quick-play')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(home.getByRole('heading', { level: 2 })).toHaveText("Texas Hold'em")
    await expect(games.locator('[aria-current]')).toBeFocused()

    // Enter from the page itself makes no room; on the chosen game it does (after the nickname)
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await page.keyboard.press('Enter')
    await expect(page.getByRole('textbox', { name: 'Nickname' })).toHaveCount(0)
    await games.locator('[aria-current]').focus()
    await page.keyboard.press('Enter')
    await page.getByRole('textbox', { name: 'Nickname' }).fill('Ann')
    await page.getByRole('textbox', { name: 'Nickname' }).press('Enter')
    await page.waitForURL(/\/r\//)
    await expect(page.getByRole('heading', { name: 'Seats' })).toBeVisible()
  })

  test('right goes to the buttons; join by number has its own tab', async ({ page }) => {
    await page.goto('/')
    const home = page.getByTestId('console-home')
    await home.locator('[aria-current]').focus()
    await page.keyboard.press('ArrowRight')
    await expect(home.getByRole('button', { name: 'New room', exact: true })).toBeFocused()
    await page.keyboard.press('ArrowLeft')
    await expect(home.locator('[aria-current]')).toBeFocused()
    await home.getByRole('button', { name: 'Join a room' }).click()
    await expect(home.getByRole('tab', { name: 'Join a room' })).toHaveAttribute('aria-selected', 'true')
    // The focus goes on to the number's box
    await expect(home.getByRole('textbox')).toBeFocused()
    await expect(home.getByRole('button', { name: 'Join', exact: true })).toBeVisible()
  })
})

test('a smaller screen keeps the lobby as it was', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'New room' }).first()).toBeVisible()
  await expect(page.getByTestId('console-home')).toHaveCount(0)
})

// 2027-01-01 (src/components/console/consoleQuery.ts): a touch screen keeps the lobby as it was,
// however big: an iPad Pro on its side (1366 x 1024), as Playwright's touch device emulates it
test('a big touch screen keeps the lobby as it was', async ({ browser }) => {
  const context = await browser.newContext({
    locale: 'en-US',
    viewport: { width: 1366, height: 1024 },
    hasTouch: true,
    isMobile: true,
  })
  const page = await context.newPage()
  await page.goto('/')
  expect(await page.evaluate(() => matchMedia('(pointer: fine)').matches)).toBe(false)
  await expect(page.getByRole('button', { name: 'New room' }).first()).toBeVisible()
  await expect(page.getByTestId('console-home')).toHaveCount(0)
  await context.close()
})
