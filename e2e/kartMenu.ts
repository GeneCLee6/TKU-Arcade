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

/** A settings row's value picked: from its whole list (the course, the kart), or stepped to (the rest) */
export async function kartPick(page: Page, id: string, value: string): Promise<void> {
  const row = page.getByTestId(id)
  // /kart/spike keeps the old top row's drop-downs
  if ((await row.evaluate((element) => element.tagName)) === 'SELECT') {
    await row.selectOption(value)
    return
  }
  if ((await row.getAttribute('data-value')) === value) return
  if (id === 'kart-course' || id === 'kart-body') {
    await page.getByTestId(`${id}-value`).click()
    await page.getByTestId(`${id}-choices`).locator(`[data-value="${value}"]`).click()
  } else {
    for (let step = 0; step < 8 && (await row.getAttribute('data-value')) !== value; step += 1) {
      await page.getByTestId(`${id}-next`).click()
    }
  }
  await expect(row).toHaveAttribute('data-value', value)
}

/** A settings row's whole list, opened: its choices' names in order */
export async function kartChoices(page: Page, id: string) {
  await page.getByTestId(`${id}-value`).click()
  return page.getByTestId(`${id}-choices`).locator('[data-choice]')
}
