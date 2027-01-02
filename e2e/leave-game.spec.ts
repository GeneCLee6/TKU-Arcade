import { expect, test, type Page } from '@playwright/test'
import { createRoom, joinRoom, newPerson } from './helpers.ts'

// 2027-01-02 (owner): leaving a table game in play asks first (src/components/LeaveGameDialog.tsx):
// the room's way back to the lobby and the browser's Back. The waiting room goes straight back

const back = (page: Page) => page.getByRole('link', { name: 'Back to the lobby' }).first()

test('in a game the way back asks first: Stay keeps the seat, Leave leaves', async ({ browser }) => {
  const host = await newPerson(browser)
  const guest = await newPerson(browser)
  await createRoom(host, 'Ann')
  await joinRoom(guest, host.url(), 'Bob')
  await host.getByRole('button', { name: 'Start game' }).click()
  await expect(guest.locator('[data-cell]').first()).toBeVisible()
  const room = guest.url()

  // Stay: the focus on it, Esc the same
  await back(guest).click()
  const dialog = guest.getByRole('dialog', { name: 'Leave this game?' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Stay' })).toBeFocused()
  await guest.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await back(guest).click()
  await dialog.getByRole('button', { name: 'Stay' }).click()
  await expect(dialog).toBeHidden()
  expect(guest.url()).toBe(room)

  // The browser's Back asks too, and the page stays. The host came from the lobby inside the site
  // (the guest opened the link itself: a Back off the site is the browser's, not the page's)
  const hostRoom = host.url()
  await host.evaluate(() => window.history.back())
  const hostDialog = host.getByRole('dialog', { name: 'Leave this game?' })
  await expect(hostDialog).toBeVisible()
  expect(host.url()).toBe(hostRoom)
  await hostDialog.getByRole('button', { name: 'Stay' }).click()
  await expect(host.locator('[data-cell]').first()).toBeVisible()
  expect(host.url()).toBe(hostRoom)

  // Leave: to the lobby; the game goes on for the others
  await back(guest).click()
  await dialog.getByRole('button', { name: 'Leave' }).click()
  await guest.waitForURL((url) => url.pathname === '/')
  await expect(host.locator('[data-cell]').first()).toBeVisible()
  await expect(host.getByRole('region', { name: 'Result' })).toHaveCount(0)
  await guest.context().close()
  await host.context().close()
})

test('the waiting room goes straight back', async ({ browser }) => {
  const host = await newPerson(browser)
  await createRoom(host, 'Ann')
  await back(host).click()
  await host.waitForURL((url) => url.pathname === '/')
  await expect(host.getByRole('dialog')).toHaveCount(0)
  await host.context().close()
})
