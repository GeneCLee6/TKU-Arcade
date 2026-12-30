// 2026-12-29 ([prototype], src/kart/menu/KartMainMenu.tsx): /kart opens on its main menu. The modes
// down the left, Go on the right; the old top row's controls are in its settings, and the race has
// only a way back to the menu, the pause and full screen.
import { expect, type Page } from '@playwright/test'

export const kartMenu = (page: Page) => page.getByTestId('kart-main-menu')

/** Back on the menu, from the race if need be */
export async function toKartMenu(page: Page): Promise<void> {
  // The page may still be coming: wait for either the menu or the race's way back to it
  const back = page.getByTestId('kart-main-menu-open')
  await expect(kartMenu(page).or(back)).toBeVisible({ timeout: 60_000 })
  if (!(await kartMenu(page).isVisible())) await back.click()
  await expect(kartMenu(page)).toBeVisible()
}

/** A mode picked on the menu */
export async function kartMode(
  page: Page,
  mode: 'trial' | 'bots' | 'online' | 'cup' | 'school' | 'challenge' | 'garage' | 'settings',
): Promise<void> {
  await toKartMenu(page)
  await page.getByTestId(`kart-mode-${mode}`).click()
}

/** The menu's settings: the course, the kart, the picture, the sound, the keys and the rest */
export const kartSettings = (page: Page): Promise<void> => kartMode(page, 'settings')

/** The time trial started from the menu */
export async function kartGo(page: Page): Promise<void> {
  await kartMode(page, 'trial')
  await page.getByTestId('kart-go').click()
  await expect(kartMenu(page)).toHaveCount(0)
}

/** The garage opened from the menu */
export async function kartGarage(page: Page): Promise<void> {
  await kartMode(page, 'garage')
  await page.getByTestId('kart-go').click()
}

/** The race against the computer's full settings opened from the menu */
export async function kartBots(page: Page): Promise<void> {
  await kartMode(page, 'bots')
  await page.getByTestId('kart-bots-open').click()
}
