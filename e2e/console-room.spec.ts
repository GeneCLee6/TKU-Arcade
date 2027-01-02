import { expect, test, type Browser, type Locator, type Page } from '@playwright/test'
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

  // Narrow again: the room as it was
  await host.setViewportSize({ width: 1100, height: 800 })
  await expect.poll(width).toBeLessThanOrEqual(1100)
})

// 2027-01-02 (#343's review): the room's frame keeps off a game's own parts. Holdem's "your cards" is
// the only hand laid out in two columns (Wasabi's and Secret Scroll's share its test id, their moves
// under the hand); a game's own buttons (kite's hint pad in the bar under the board) get no thick band
async function wideGame(browser: Browser, gameId: string): Promise<Page> {
  const page = await newPerson(browser, { viewport: { width: 1920, height: 1080 } })
  const response = await page.request.post('/api/rooms', { data: { gameId } })
  const { id } = (await response.json()) as { id: string }
  await joinRoom(page, `/r/${id}`, 'Ann')
  // Computer players until the game can start (Wasabi wants three)
  const start = page.getByRole('button', { name: 'Start game', exact: true })
  for (let i = 0; i < 3 && (await start.isDisabled()); i++) {
    await page.getByTestId('table-bots-add').click()
    await expect
      .poll(() => start.isEnabled(), { timeout: 3000 })
      .toBe(true)
      .catch(() => {})
  }
  await expect(start).toBeEnabled()
  await start.click()
  await expect(page.locator('[data-game-stage]')).toBeVisible()
  // The frame is on (its chunk comes with the chat)
  await expect(page.getByRole('heading', { name: 'Chat' })).toBeVisible()
  await expect
    .poll(() =>
      page
        .locator('[data-side-panel]')
        .evaluate((element) => element.getBoundingClientRect().width),
    )
    .toBe(400)
  return page
}

/** The hand panel's columns, and whether anything in it is pushed to the right */
const handLayout = (hand: Locator) =>
  hand.evaluate((element) => ({
    columns: getComputedStyle(element).gridTemplateColumns.trim().split(/\s+/).length,
    pushed: [...element.children].some((child) => getComputedStyle(child).justifySelf === 'end'),
  }))

for (const gameId of ['wasabi', 'secret-scroll']) {
  test(`${gameId}'s hand keeps its own layout in the console room`, async ({ browser }) => {
    const page = await wideGame(browser, gameId)
    const hand = page.locator('[data-game-stage] [data-testid="your-hand"]')
    await expect(hand).toBeVisible()
    expect(await handLayout(hand)).toEqual({ columns: 1, pushed: false })
    await page.context().close()
  })
}

test("holdem's cards on the left, beside only as many rows as there are on the right", async ({
  browser,
}) => {
  const page = await wideGame(browser, 'holdem')
  const hand = page.locator('[data-game-stage] [data-testid="your-hand"]')
  await expect(hand).toBeVisible()
  expect(await handLayout(hand)).toEqual({ columns: 2, pushed: true })
  const span = await hand.evaluate((element) => ({
    children: element.children.length,
    end: getComputedStyle(element.children[1]).gridRowEnd,
  }))
  expect(span.end).toBe(span.children >= 5 ? 'span 3' : span.children === 4 ? 'span 2' : 'auto')

  // "Leave this game?", from the room's bar, is a console's panel as "End game" is. Asked at once,
  // with the dialog's chunk maybe still on its way (it left unasked, and without `leave`, then)
  await page.getByRole('link', { name: 'Back to the lobby' }).first().click()
  const leave = page.getByRole('dialog', { name: 'Leave this game?' })
  await expect(leave).toBeVisible()
  expect(await leave.evaluate((element) => getComputedStyle(element).borderTopWidth)).toBe('0px')
  const stay = leave.getByRole('button', { name: 'Stay' })
  expect(await stay.evaluate((button) => getComputedStyle(button, '::after').boxShadow)).toContain(
    '-5px',
  )
  await stay.click()
  await expect(leave).toBeHidden()
  await page.context().close()
})

test("kite's hint pad in the bar under the board: no thick band, not pressed down", async ({
  browser,
}) => {
  const page = await wideGame(browser, 'kite')
  await page
    .getByRole('button', { name: /^Pass .+ a note$/ })
    .first()
    .click()
  const pad = page.locator('[data-dock] [data-testid="hint-pad"]')
  await expect(pad).toBeVisible()
  const bands = await pad.evaluate((element) =>
    // The game's own keys; its Cancel is the site's button
    [...element.querySelectorAll('button:not([data-button])')].map(
      (button) => getComputedStyle(button, '::after').content,
    ),
  )
  expect(bands.length).toBeGreaterThan(0)
  expect(new Set(bands)).toEqual(new Set(['none']))
  // The site's buttons in the same bar keep theirs
  const site = page.locator('[data-dock] button[data-button]:not(:disabled)').first()
  expect(await site.evaluate((button) => getComputedStyle(button, '::after').boxShadow)).toContain(
    '-5px',
  )
  // Held down, a pad key stays where it is
  const key = pad.getByRole('button').first()
  const box = (await key.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  expect(await key.evaluate((button) => getComputedStyle(button).transform)).toBe('none')
  await page.mouse.move(5, 5)
  await page.mouse.up()
  await page.context().close()
})
