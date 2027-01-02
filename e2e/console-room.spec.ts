import { expect, test } from '@playwright/test'
import { joinRoom, newPerson } from './helpers.ts'

// 2027-01-02 [prototype]: a table game's room around its board as a console's screen on a wide screen
// (src/components/console/ConsoleRoomStyle.tsx). A window that opened narrow and was made wide gets it
// then; from 1600 px wide the room takes nearly all the window; a narrow one keeps the room as it was
test('the console room frame: a window made wide gets it, and the room fills 1920 px', async ({
  browser,
}) => {
  const host = await newPerson(browser, { viewport: { width: 1100, height: 800 } })
  const response = await host.request.post('/api/rooms', { data: { gameId: 'holdem' } })
  const { id } = (await response.json()) as { id: string }
  await joinRoom(host, `/r/${id}`, 'Ann')
  await host.getByTestId('table-bots-add').click()
  await host.getByRole('button', { name: 'Start game', exact: true }).click()
  await expect(host.locator('[data-game-stage]')).toBeVisible()
  await expect(host.getByRole('heading', { name: 'Chat' })).toBeVisible()
  const main = host.locator('main')
  const width = () => main.evaluate((element) => element.getBoundingClientRect().width)
  expect(await width()).toBeLessThanOrEqual(1100)

  // Made wide: the frame comes without a new room or a reload
  await host.setViewportSize({ width: 1920, height: 1080 })
  await expect.poll(width).toBeGreaterThan(1800)
  const side = host.locator('[data-side-panel]')
  await expect
    .poll(() => side.evaluate((element) => element.getBoundingClientRect().width))
    .toBe(400)

  // A thick key keeps its own edge: the secondary button's hairline is still on its fill, the thick
  // band a layer of its own; the dialog it opens is a console's panel and keeps its ghost's hairline
  const endGame = side.getByRole('button', { name: 'End game' })
  const edge = (element: Element, pseudo: string) => getComputedStyle(element, pseudo).boxShadow
  expect(await endGame.evaluate(edge, '::before')).toContain('1px')
  expect(await endGame.evaluate(edge, '::after')).toContain('-5px')
  await endGame.click()
  const dialog = host.locator('dialog[open]')
  await expect(dialog).toBeVisible()
  expect(await dialog.evaluate((element) => getComputedStyle(element).borderTopWidth)).toBe('0px')
  const close = dialog.getByRole('button', { name: 'Close' })
  expect(await close.evaluate(edge, '::before')).toContain('1px')
  await close.click()
  await expect(dialog).toHaveCount(0)

  // Leaving a game in play asks in the same panel (LeaveGame.tsx, a child of the room's bar); the
  // action bar sits right under the game, not at the window's bottom
  await host.getByRole('link', { name: 'Back to the lobby' }).first().click()
  const leave = host.getByRole('dialog', { name: 'Leave this game?' })
  await expect(leave).toBeVisible()
  expect(await leave.evaluate((element) => getComputedStyle(element).borderTopWidth)).toBe('0px')
  await leave.getByRole('button', { name: 'Stay' }).click()
  await expect(leave).toBeHidden()
  const gap = await host.evaluate(() => {
    const stage = document.querySelector('[data-game-stage]')!.getBoundingClientRect()
    const dock = document.querySelector('[data-dock]')!.getBoundingClientRect()
    return dock.top - stage.bottom
  })
  expect(gap).toBeLessThan(24)

  // Narrow again: the room as it was
  await host.setViewportSize({ width: 1100, height: 800 })
  await expect.poll(width).toBeLessThanOrEqual(1100)
})
