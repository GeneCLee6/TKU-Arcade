import { expect, test } from '@playwright/test'
import { joinRoom, newPerson } from './helpers.ts'

// 2026-12-04 (docs/NETWORK.md §7): the home page's public rooms are pushed by the LobbyDO, not polled
// every 15 s. A visitor watches the home page first; a public room opened afterwards shows up there
// within 2 s of its host being in it, and a second player taking a seat within 2 s too, without
// reloading and well inside the old poll
test('the home page lists a new public room, and its seats, within 2 seconds, pushed', async ({
  browser,
}) => {
  const visitor = await newPerson(browser)
  const errors: string[] = []
  visitor.on('pageerror', (error) => errors.push(error.message))
  await visitor.goto('/')
  await expect(visitor.getByTestId('public-rooms')).toHaveAttribute('data-live', 'true', {
    timeout: 30_000,
  })

  const host = await newPerson(browser)
  const response = await host.request.post('/api/rooms', { data: { gameId: 'bluff', public: true } })
  const { id } = (await response.json()) as { id: string }
  await joinRoom(host, `/r/${id}`, 'Hostess')
  let since = Date.now()
  const join = visitor.getByRole('button', { name: "Join Hostess's room" })
  await expect(join).toBeVisible({ timeout: 10_000 })
  expect(Date.now() - since).toBeLessThan(2_000)
  const row = visitor.getByRole('listitem').filter({ has: join })
  await expect(row).toContainText('1/')

  const guest = await newPerson(browser)
  await joinRoom(guest, `/r/${id}`, 'Guest')
  since = Date.now()
  await expect(row).toContainText('2/', { timeout: 10_000 })
  expect(Date.now() - since).toBeLessThan(2_000)
  await expect(visitor.getByTestId('public-rooms')).toHaveAttribute('data-live', 'true')
  expect(errors).toEqual([])
  await Promise.all([visitor, host, guest].map((page) => page.context().close()))
})
