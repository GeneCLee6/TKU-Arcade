// 2026-12-29 ([prototype], src/kart/menu/KartMainMenu.tsx): /kart opens on its main menu. The modes
// down the left, Go on the right; the old top row's controls are in its settings, and the race has
// only a way back to the menu, the pause and full screen.
import { expect, type Locator, type Page } from '@playwright/test'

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
export async function kartPick(root: Page | Locator, id: string, value: string): Promise<void> {
  const row = root.getByTestId(id)
  // /kart/spike keeps the old top row's drop-downs
  if ((await row.evaluate((element) => element.tagName)) === 'SELECT') {
    await row.selectOption(value)
    return
  }
  if ((await row.getAttribute('data-value')) === value) return
  // 2026-12-31: a row with a list (data-list) opens it; else ◀ value ▶ steps to it
  if ((await row.getAttribute('data-list')) !== null) {
    await root.getByTestId(`${id}-value`).click()
    await root.getByTestId(`${id}-choices`).locator(`[data-value="${value}"]`).click()
  } else {
    for (let step = 0; step < 40 && (await row.getAttribute('data-value')) !== value; step += 1) {
      await root.getByTestId(`${id}-next`).click()
    }
  }
  await expect(row).toHaveAttribute('data-value', value)
}

/** A settings row's whole list, opened: its choices' names in order */
export async function kartChoices(root: Page | Locator, id: string) {
  await root.getByTestId(`${id}-value`).click()
  return root.getByTestId(`${id}-choices`).locator('[data-choice]')
}

/** A stepping row's (◀ value ▶) names in order, from its value round to it again */
export async function kartRowLabels(root: Page | Locator, id: string): Promise<string[]> {
  const row = root.getByTestId(id)
  const start = await row.getAttribute('data-value')
  const labels: string[] = []
  for (let step = 0; step < 40; step += 1) {
    labels.push(((await root.getByTestId(`${id}-value`).textContent()) ?? '').trim())
    await root.getByTestId(`${id}-next`).click()
    if ((await row.getAttribute('data-value')) === start) break
  }
  return labels
}
