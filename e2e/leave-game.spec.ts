import { expect, test, type Page } from '@playwright/test'
import { createRoom, joinRoom, newPerson } from './helpers.ts'

// 2027-01-02 (owner): leaving a table game in play asks first (src/components/LeaveGame.tsx):
// every way off the room (its way back, the logo, the player card's profile, the browser's Back and
// Forward), Leave going where that way went. The waiting room goes straight back

const back = (page: Page) => page.getByRole('link', { name: 'Back to the lobby' }).first()

test('in a game the way back asks first: Stay keeps the seat, Leave leaves', async ({
  browser,
}) => {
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

// 2027-01-02 (#341's review): Back and Forward ask, and Leave goes where each was going: behind the
// room for a Back, ahead of it for a Forward (it went back to the room's own entry before)
test('Back and Forward ask; Leave goes on to where each was going', async ({ browser }) => {
  const host = await newPerson(browser)
  const guest = await newPerson(browser)
  await createRoom(host, 'Ann')
  await joinRoom(guest, host.url(), 'Bob')
  // Before the game (nothing asked): the host with an entry of the site ahead, the guest with the
  // lobby behind (it opened the link itself, whose Back would be off the site)
  await host.evaluate(async () => {
    const popped = new Promise((done) => addEventListener('popstate', done, { once: true }))
    // As the site's router makes an entry: its place one on (src/lib/router.tsx)
    window.history.pushState({ at: (window.history.state as { at: number }).at + 1 }, '', '/me')
    window.history.back()
    await popped
  })
  await guest.evaluate(() => {
    const room = location.pathname
    window.history.replaceState(null, '', '/')
    window.history.pushState(null, '', room)
  })
  await host.getByRole('button', { name: 'Start game' }).click()
  await expect(guest.locator('[data-cell]').first()).toBeVisible()
  const hostRoom = host.url()
  const guestRoom = guest.url()

  // Forward: asked, the page where it was; Stay, still there, the entry ahead kept (asked again below)
  await host.evaluate(() => window.history.forward())
  const hostDialog = host.getByRole('dialog', { name: 'Leave this game?' })
  await expect(hostDialog).toBeVisible()
  expect(host.url()).toBe(hostRoom)
  await hostDialog.getByRole('button', { name: 'Stay' }).click()
  await expect(hostDialog).toBeHidden()
  expect(host.url()).toBe(hostRoom)

  // Back, then Leave: behind the room, the lobby; the game goes on for the host
  await guest.evaluate(() => window.history.back())
  const guestDialog = guest.getByRole('dialog', { name: 'Leave this game?' })
  await expect(guestDialog).toBeVisible()
  expect(guest.url()).toBe(guestRoom)
  await guestDialog.getByRole('button', { name: 'Leave' }).click()
  await guest.waitForURL((url) => url.pathname === '/')
  await expect(guest.getByRole('button', { name: 'New room' }).first()).toBeVisible()
  await expect(host.locator('[data-cell]').first()).toBeVisible()

  // Forward again, then Leave: ahead of the room, the profile, and not the room again
  await host.evaluate(() => window.history.forward())
  await expect(hostDialog).toBeVisible()
  await hostDialog.getByRole('button', { name: 'Leave' }).click()
  await host.waitForURL((url) => url.pathname === '/me')
  await expect(host.getByRole('dialog', { name: 'Leave this game?' })).toHaveCount(0)
  await guest.context().close()
  await host.context().close()
})

test("the logo and the player card's profile ask too", async ({ browser }) => {
  const host = await newPerson(browser)
  const guest = await newPerson(browser)
  await createRoom(host, 'Ann')
  await joinRoom(guest, host.url(), 'Bob')
  await host.getByRole('button', { name: 'Start game' }).click()
  await expect(guest.locator('[data-cell]').first()).toBeVisible()
  const room = guest.url()
  const dialog = guest.getByRole('dialog', { name: 'Leave this game?' })

  await guest.getByRole('link', { name: 'TKU Arcade' }).click()
  await expect(dialog).toBeVisible()
  expect(guest.url()).toBe(room)
  await dialog.getByRole('button', { name: 'Stay' }).click()
  await expect(dialog).toBeHidden()

  // One's own card: its way to the profile
  const mine = guest.locator('button[data-social-member]:visible', { hasText: 'Bob' }).first()
  await mine.click()
  await guest.getByTestId('player-card').getByRole('link', { name: 'My profile' }).click()
  await expect(dialog).toBeVisible()
  expect(guest.url()).toBe(room)
  await dialog.getByRole('button', { name: 'Leave' }).click()
  await guest.waitForURL((url) => url.pathname === '/me')
  await expect(host.locator('[data-cell]').first()).toBeVisible()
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
