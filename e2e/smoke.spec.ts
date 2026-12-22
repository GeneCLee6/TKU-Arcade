import { expect, test } from '@playwright/test'

// e12-t01: the app loads at all
test('the home page loads', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveTitle('TKU Arcade')
})

// A link with ?lang= opens the site in that language once and leaves the address; a language picked
// afterwards survives a reload
test('?lang= decides the first load only, then the user choice wins', async ({ page }) => {
  await page.goto('/?lang=en#top')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page).toHaveURL(/\/#top$/)

  await page.getByRole('group', { name: 'Language' }).getByRole('button', { name: '繁中' }).click()
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-TW')

  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-TW')
  await expect(page.getByRole('group', { name: '語言' }).getByRole('button', { name: '繁中' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  expect(await page.evaluate(() => localStorage.getItem('tku-arcade.language'))).toBe('zh-TW')
})
