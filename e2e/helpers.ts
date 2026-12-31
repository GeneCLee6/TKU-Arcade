import {
  expect,
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
  type Locator,
  type Page,
} from '@playwright/test'

/** A person with their own browser profile, so that the room sees them as somebody new */
export async function newPerson(
  browser: Browser,
  options: BrowserContextOptions = {},
): Promise<Page> {
  const context = await browser.newContext({ locale: 'en-US', ...options })
  if (options.colorScheme === 'light' || options.colorScheme === 'dark') {
    await pinTheme(context, options.colorScheme)
  }
  return context.newPage()
}

/**
 * The site is dark until someone picks otherwise (E1), whatever the system says: a test of a theme
 * picks it the way a person would, by the stored choice the theme switch writes
 */
export async function pinTheme(context: BrowserContext, theme: 'light' | 'dark'): Promise<void> {
  await context.addInitScript((value) => {
    localStorage.setItem('tku-arcade.theme', value)
  }, theme)
}

/** From the lobby to a new room's waiting room; the room's address is then in `page.url()` */
export async function createRoom(page: Page, nickname: string): Promise<void> {
  await page.goto('/')
  await page.getByRole('button', { name: 'New room' }).first().click()
  await page.getByRole('textbox', { name: 'Nickname' }).fill(nickname)
  await page.getByRole('textbox', { name: 'Nickname' }).press('Enter')
  await page.waitForURL(/\/r\//)
  await expect(page.getByRole('heading', { name: 'Seats' })).toBeVisible()
}

/** Into someone else's room through its link, and seated: the room seats whoever joins */
export async function joinRoom(page: Page, url: string, nickname: string): Promise<void> {
  await page.goto(url)
  await page.getByRole('textbox', { name: 'Nickname' }).fill(nickname)
  await page.getByRole('textbox', { name: 'Nickname' }).press('Enter')
  // The race room's waiting room has its own (src/kart/lobby/KartLobby.tsx)
  await expect(page.getByRole('heading', { name: /^(Seats|Starting line-up)$/ })).toBeVisible()
}

/** A running game of two, as seen by the host. Starts by clicking: other specs test the keyboard */
export async function startGame(host: Page, guest: Page): Promise<void> {
  await createRoom(host, 'Ann')
  await joinRoom(guest, host.url(), 'Bob')
  await host.getByRole('button', { name: 'Start game' }).click()
  await expect(host.locator('[data-cell]').first()).toBeVisible()
}

/** Silent Table's rooms come from the API (it was unlisted when these were written; listed 2026-11-12) */
export async function createSilentTableRoom(page: Page, nickname: string): Promise<void> {
  const response = await page.request.post('/api/rooms', { data: { gameId: 'silent-table' } })
  const { id } = (await response.json()) as { id: string }
  await joinRoom(page, `/r/${id}`, nickname)
}

/** Three of the same room's seats, for Silent Table's minimum game, up to the host pressing start */
export async function silentTablePlayers(
  browser: Browser,
  names: readonly string[],
  options: BrowserContextOptions = {},
): Promise<Page[]> {
  const people: Page[] = []
  for (const name of names) {
    const person = await newPerson(browser, options)
    if (people.length === 0) await createSilentTableRoom(person, name)
    else await joinRoom(person, people[0].url(), name)
    people.push(person)
  }
  return people
}

/**
 * A host's change of option, once a guest can see it. The form sends all the options each time, from
 * what the room last said: a second change before the first comes back would undo the first.
 */
export async function setRoomOption(
  host: Page,
  guest: Page,
  label: string,
  change: (host: Page) => Promise<void>,
  shown: string,
): Promise<void> {
  await withSetup(host, () => change(host))
  await withSetup(guest, async () =>
    (await onConsole(guest))
      ? expect(consoleRow(guest, label).locator('[data-console-value]')).toHaveText(shown)
      : expect(guest.locator('dl > div', { hasText: label }).locator('dd')).toHaveText(shown),
  )
}

/**
 * 2026-12-30 [prototype]: a wide screen's waiting room is a console's screen (ConsoleWaiting.tsx),
 * its rules "label < value >" rows (ValueRow.tsx) in place of the form's fields
 */
export const onConsole = (page: Page) => page.getByTestId('console-waiting').isVisible()

/** The console's row for a setting, by its label */
export const consoleRow = (page: Page, label: string) =>
  page.getByTestId('console-waiting').locator('[data-console-row]').filter({ hasText: label }).first()

/** The row's value, without its arrows */
const rowValue = async (row: Locator) =>
  ((await row.locator('[data-console-value]').textContent()) ?? '').replace(/[◀▶]/g, '').trim()

/**
 * Steps a console row with its arrow keys until it shows `shown`: up for a number below it (`target`
 * a number), else on round its values. Each step waits for the room's answer
 */
export async function stepConsoleRow(page: Page, label: string, shown: string, target?: number): Promise<void> {
  const row = consoleRow(page, label)
  for (let step = 0; step < 60; step++) {
    const now = await rowValue(row)
    if (now === shown) return
    const key = target !== undefined && Number(now) > target ? 'ArrowLeft' : 'ArrowRight'
    await row.focus()
    await page.keyboard.press(key)
    await expect.poll(() => rowValue(row)).not.toBe(now)
  }
  await expect(row.locator('[data-console-value]')).toHaveText(shown)
}

/**
 * A game's panel (GameLayout's `panels`: a log, the scores), wherever it is: in the side column of a
 * wide screen, behind the dock's button on a phone (2026-11-23, the app shell), opened for `act`
 */
export async function inPanel<T>(page: Page, label: string, act: () => Promise<T>): Promise<T> {
  const button = page.locator('[data-dock]').getByRole('button', { name: label, exact: true })
  if (!(await button.isVisible())) return act()
  await button.click()
  const sheet = page.getByRole('dialog')
  await expect(sheet).toBeVisible()
  try {
    return await act()
  } finally {
    await page.keyboard.press('Escape')
    await expect(sheet).toBeHidden()
  }
}

/**
 * The waiting room's setup, wherever it is: in the right-hand column of a wide screen, behind the
 * dock's Settings button on a phone (2026-11-23, the app shell), opened for `act` and closed after
 */
export async function withSetup<T>(page: Page, act: () => Promise<T>): Promise<T> {
  const button = page.locator('[data-dock]').getByRole('button', { name: /^(Settings|房間設定)$/ })
  if (!(await button.isVisible())) return act()
  await button.click()
  const sheet = page.getByRole('dialog')
  await expect(sheet).toBeVisible()
  try {
    return await act()
  } finally {
    await page.keyboard.press('Escape')
    await expect(sheet).toBeHidden()
  }
}

export const setIntOption = (host: Page, guest: Page, label: string, value: string) =>
  setRoomOption(
    host,
    guest,
    label,
    async (page) => {
      if (await onConsole(page)) return stepConsoleRow(page, label, value, Number(value))
      const field = page.getByRole('spinbutton', { name: label })
      await field.fill(value)
      await field.press('Enter')
    },
    value,
  )

export const setSelectOption = (host: Page, guest: Page, label: string, value: string, shown: string) =>
  setRoomOption(
    host,
    guest,
    label,
    async (page) => {
      if (await onConsole(page)) return stepConsoleRow(page, label, shown)
      await page.getByRole('combobox', { name: label }).selectOption(value)
    },
    shown,
  )

/** What Silent Table's chips and button are called, so that a walkthrough in Chinese plays the same way */
export interface SilentTableLabels {
  /** A chip on the table this person may take */
  take: RegExp
  /** The chip in this person's hand */
  yours: RegExp
  ready: string
}

export const SILENT_TABLE_EN: SilentTableLabels = {
  take: /^Take chip \d+$/,
  yours: /you hold it$/,
  ready: 'Ready',
}

/**
 * Takes the first chip on the table, once this person's own screen shows the table as it is: nothing
 * in their hand and `free` chips left on it. Their own screen, not the host's: one that still showed
 * an earlier move, or the round before, would press a chip that has since changed hands. Everyone
 * acts in turn, so nothing moves under the press once that is so.
 */
export async function takeFirstChip(
  person: Page,
  free: number,
  labels: SilentTableLabels = SILENT_TABLE_EN,
): Promise<void> {
  const onTable = person.getByRole('button', { name: labels.take })
  const mine = person.getByRole('button', { name: labels.yours })
  await expect(mine).toHaveCount(0)
  await expect(onTable).toHaveCount(free)
  await onTable.first().click()
  await expect(mine).toBeVisible()
}

/**
 * Everyone says ready, each once their own button can be pressed: a press on a held-back button is
 * dropped without a word, so pressing it blind would leave the round waiting
 */
export async function everyoneReady(
  people: readonly Page[],
  labels: SilentTableLabels = SILENT_TABLE_EN,
): Promise<void> {
  for (const person of people) {
    const ready = person.getByRole('button', { name: labels.ready, exact: true })
    await expect(ready).toHaveAttribute('aria-disabled', 'false')
    await ready.click()
    // Held back again, or gone: the room has this seat ready, or has moved on to what comes next
    await expect(ready.and(person.locator('[aria-disabled="false"]'))).toHaveCount(0)
  }
}

/** Everyone in turn takes the first chip on the table and says ready: one round of Silent Table */
export async function playSilentRound(
  people: readonly Page[],
  labels: SilentTableLabels = SILENT_TABLE_EN,
): Promise<void> {
  for (const [index, person] of people.entries()) {
    await takeFirstChip(person, people.length - index, labels)
  }
  await everyoneReady(people, labels)
}

/**
 * A whole game of two, the shortest there is, up to the result on the host's screen. Give both
 * people `reducedMotion: 'reduce'`, or it takes as long as a game does.
 */
export async function playToResult(host: Page, guest: Page): Promise<Locator> {
  await createRoom(host, 'Ann')
  await joinRoom(guest, host.url(), 'Bob')
  await withSetup(host, async () => {
    const limit = host.getByRole('spinbutton', { name: 'Round limit' })
    await limit.fill('10')
    await limit.press('Enter')
  })
  await withSetup(guest, () => expect(guest.getByText('10', { exact: true })).toBeVisible())
  await host.getByRole('button', { name: 'Start game' }).click()
  await expect(host.locator('[data-cell]').first()).toBeVisible()

  const result = host.getByRole('region', { name: 'Result' })
  // 2026-12-29: a roll button found, then gone before it was read (the turn passed) used to hang
  // `getAttribute` until the test's end. Now only an enabled button is looked for, each read gives up
  // at once, and in between it waits for the next thing to do rather than a fixed 150 ms
  const enabledRoll = (page: Page) =>
    page.getByRole('button', { name: 'Roll', exact: true }).and(page.locator('[aria-disabled="false"]'))
  const nextMove = async () =>
    (await result.isVisible()) || (await enabledRoll(host).count()) + (await enabledRoll(guest).count()) > 0
  for (let turn = 0; turn < 80; turn++) {
    await expect.poll(nextMove, { timeout: 15_000, intervals: [25, 50, 100] }).toBe(true)
    if (await result.isVisible()) break
    for (const page of [host, guest]) {
      const roll = enabledRoll(page)
      if ((await roll.count()) === 0) continue
      await roll.click({ timeout: 1_000 }).catch(() => {})
      // Taken: held back (or gone) until the room has the roll; a roll again soon is the next turn's
      await expect
        .poll(async () => (await roll.count()) === 0 || (await result.isVisible()), { timeout: 2_000, intervals: [25, 50] })
        .toBe(true)
        .catch(() => {})
    }
  }
  await expect(result).toBeVisible({ timeout: 10_000 })
  return result
}
