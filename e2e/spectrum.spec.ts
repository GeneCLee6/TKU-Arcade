import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Browser, type BrowserContextOptions, type Page } from '@playwright/test'
import { joinRoom, newPerson, setSelectOption } from './helpers.ts'

// e5-t05, e5-t07: four players through the real room, every round to the result. Its room comes
// from the API, as Silent Table's does (both were unlisted until the owner listed them, 2026-11-12).

const NAMES = ['Ann', 'Bob', 'Cy', 'Dee'] as const
/** No digits: the room refuses those */
const ANSWERS = ['cold rice', 'a warm bowl of soup', 'street food', 'a feast']

const close = (people: readonly Page[]) =>
  Promise.all(people.map((person) => person.context().close()))

// Most tests here pick the largest and the smallest; the whole order, the default since 2026-11-13,
// has its own test that picks it in the waiting room
async function createSpectrumRoom(page: Page, nickname: string): Promise<void> {
  const response = await page.request.post('/api/rooms', {
    data: { gameId: 'spectrum', options: { mode: 'extremes' } },
  })
  const { id } = (await response.json()) as { id: string }
  await joinRoom(page, `/r/${id}`, nickname)
}

async function spectrumPlayers(
  browser: Browser,
  options: BrowserContextOptions = {},
): Promise<Page[]> {
  const people: Page[] = []
  for (const name of NAMES) {
    const person = await newPerson(browser, options)
    if (people.length === 0) await createSpectrumRoom(person, name)
    else await joinRoom(person, people[0].url(), name)
    people.push(person)
  }
  return people
}

const youGuess = (page: Page) => page.getByRole('heading', { name: 'This round you are the guesser' })

const askButtons = (page: Page) => page.getByRole('button', { name: /Ask this one$/ })

/** The guesser asks the first topic on the round's card; returns its text */
async function chooseTopic(people: readonly Page[]): Promise<string> {
  let chooser: Page | null = null
  await expect(async () => {
    for (const person of people) {
      if ((await askButtons(person).count()) > 0) chooser = person
    }
    expect(chooser).not.toBeNull()
  }).toPass({ timeout: 15_000 })
  const page = chooser as unknown as Page
  await expect(askButtons(page)).toHaveCount(4)
  for (const person of people) {
    if (person !== page) await expect(askButtons(person)).toHaveCount(0)
  }
  const first = askButtons(page).first()
  const text = (await first.textContent()) ?? ''
  await first.click()
  return text
}

/** The guesser chooses a topic; then whoever's screen says they guess this round, and the others */
async function rolesOf(people: readonly Page[]): Promise<{ guesser: Page; answerers: Page[] }> {
  await chooseTopic(people)
  let guesser: Page | null = null
  await expect(async () => {
    for (const person of people) {
      if (await youGuess(person).isVisible()) guesser = person
    }
    expect(guesser).not.toBeNull()
  }).toPass({ timeout: 15_000 })
  const found = guesser as unknown as Page
  return { guesser: found, answerers: people.filter((person) => person !== found) }
}

async function sendAnswer(page: Page, text: string): Promise<void> {
  const input = page.getByRole('textbox', { name: 'Your answer' })
  await input.fill(text)
  await page.getByRole('button', { name: /^(Send|Change) answer$/ }).click()
  await expect(page.getByRole('status').filter({ hasText: `Sent: “${text}”` })).toBeVisible()
}

test('four players play every round to the result', async ({ browser }) => {
  test.setTimeout(180_000)
  const people = await spectrumPlayers(browser, { reducedMotion: 'reduce' })
  const [host] = people
  await host.getByRole('button', { name: 'Start game' }).click()

  for (let round = 1; round <= NAMES.length; round++) {
    await expect(host.getByText(`Round ${round}/${NAMES.length}`).first()).toBeVisible()
    const { guesser, answerers } = await rolesOf(people)
    const topic = await host.getByTestId('topic-card').getByRole('heading').textContent()
    for (const person of people) {
      await expect(person.getByTestId('topic-card').getByRole('heading')).toHaveText(topic ?? '')
    }

    // Answering: the clock runs, chat is closed, and only answerers hold a number
    await expect(host.getByRole('timer')).toBeVisible()
    await expect(host.getByRole('textbox', { name: 'Message to the room' })).toBeDisabled()
    await expect(host.getByText('Chat is closed until the numbers are revealed.')).toBeVisible()
    await expect(guesser.getByTestId('secret-number')).toHaveCount(0)
    await expect(guesser.getByRole('textbox', { name: 'Your answer' })).toHaveCount(0)
    for (const answerer of answerers) {
      await expect(answerer.getByTestId('secret-number')).toHaveText(/^([1-9]|10)$/)
    }

    if (round === 1) {
      // A number in the answer: warned while typing, and refused by the room in its own words
      const first = answerers[0]
      await first.getByRole('textbox', { name: 'Your answer' }).fill('7 cats')
      const refusal = 'No numbers in the answer: say it with a thing or a word.'
      await expect(first.getByRole('alert').filter({ hasText: refusal })).toBeVisible()
      await first.getByRole('button', { name: 'Send answer' }).click()
      await expect(first.getByText(refusal).last()).toBeVisible()
      await expect(guesser.getByText('0/3 in')).toBeVisible()

      // Hide the number from the person beside you, and back
      await first.getByRole('button', { name: 'Hide my number' }).click()
      await expect(first.getByTestId('secret-number')).toHaveText('Hidden')
      await first.getByRole('button', { name: 'Show my number' }).click()
      await expect(first.getByTestId('secret-number')).toHaveText(/^([1-9]|10)$/)
    }

    // Who has answered shows, what they answered does not
    await sendAnswer(answerers[0], ANSWERS[0])
    await expect(guesser.getByText('1/3 in')).toBeVisible()
    await expect(guesser.getByText(ANSWERS[0])).toHaveCount(0)
    await expect(answerers[1].getByText(ANSWERS[0])).toHaveCount(0)
    await sendAnswer(answerers[1], ANSWERS[1])
    // The last answer locks them all
    await answerers[2].getByRole('textbox', { name: 'Your answer' }).fill(ANSWERS[2])
    await answerers[2].getByRole('button', { name: 'Send answer' }).click()

    // Guessing: everyone sees every answer; only the guesser picks
    for (const person of people) {
      for (const text of ANSWERS.slice(0, 3)) {
        await expect(person.getByText(text, { exact: true })).toBeVisible()
      }
    }
    await expect(answerers[0].getByText(/is picking the largest and the smallest\.$/)).toBeVisible()
    await expect(answerers[0].getByRole('button', { name: /^Largest:/ })).toHaveCount(0)
    const confirm = guesser.getByRole('button', { name: 'Confirm guess' })
    await expect(confirm).toBeDisabled()
    const largest = guesser.getByRole('button', { name: /^Largest:/ })
    const smallest = guesser.getByRole('button', { name: /^Smallest:/ })
    await expect(largest).toHaveCount(3)
    await largest.nth(0).click()
    await smallest.nth(1).click()
    await expect(largest.nth(0)).toHaveAttribute('aria-pressed', 'true')
    if (round === 1) {
      // 2026-12-23 (docs/BOARD-PERF.md §33): the reveal and the full order are chunks of their own,
      // here on every screen before the reveal, so that it comes without a moment of nothing
      for (const person of people) {
        const fetched = await person.evaluate(() =>
          ['RoundReveal', 'OrderList'].map((name) =>
            performance.getEntriesByType('resource').some((entry) => entry.name.includes(name)),
          ),
        )
        expect(fetched).toEqual([true, true])
      }
    }
    await confirm.click()

    // The reveal: every number on the line, right or wrong, chat open again
    const reveal = host.getByTestId('round-reveal')
    await expect(reveal).toBeVisible()
    await expect(reveal.getByRole('listitem').filter({ hasText: /(Largest|Smallest): .+\. Guessed (right|wrong)$/ })).toHaveCount(2)
    await expect(host.getByRole('textbox', { name: 'Message to the room' })).toBeEnabled()
    for (const person of people) {
      await expect(person.getByTestId(/^mark-/)).toHaveCount(3)
    }
    if (round < NAMES.length) {
      await expect(answerers[0].getByRole('button', { name: 'Next round' })).toHaveCount(0)
      await guesser.getByRole('button', { name: 'Next round' }).click()
    }
  }

  // Everyone guessed once: the result, with each player's points
  const result = host.getByRole('region', { name: 'Result' })
  await expect(result).toBeVisible()
  await expect(result.getByText(/as the guesser, \d+ as an answerer\.$/)).toHaveCount(4)
  await expect(host.getByText('Game over')).toBeVisible()
  await close(people)
})

test('the guesser puts every answer in order in the full-order mode', async ({ browser }) => {
  test.setTimeout(120_000)
  const people = await spectrumPlayers(browser, { reducedMotion: 'reduce' })
  const [host, guest] = people
  await setSelectOption(host, guest, 'The guesser picks', 'order', 'Everyone in order')
  await host.getByRole('button', { name: 'Start game' }).click()
  await expect(host.getByTestId('topic-choice')).toBeVisible()
  await host.getByTestId('topic-choice').screenshot({ path: test.info().outputPath('spectrum-card.png') })

  const { guesser, answerers } = await rolesOf(people)
  await sendAnswer(answerers[0], ANSWERS[0])
  await sendAnswer(answerers[1], ANSWERS[1])
  await answerers[2].getByRole('textbox', { name: 'Your answer' }).fill(ANSWERS[2])
  await answerers[2].getByRole('button', { name: 'Send answer' }).click()

  const order = guesser.getByRole('list', { name: 'Your order, smallest number first' })
  await expect(order.getByRole('listitem')).toHaveCount(3)
  const first = await order.getByRole('listitem').first().textContent()
  await order.getByRole('button', { name: /: move towards 10$/ }).first().click()
  const moved = ANSWERS.slice(0, 3).find((text) => first?.includes(text)) ?? ''
  await expect(order.getByRole('listitem').nth(1)).toContainText(moved)
  await expect(answerers[0].getByText(/is putting the answers in order\.$/)).toBeVisible()
  await guesser.getByRole('button', { name: 'Confirm guess' }).click()
  // 2026-11-14: an answer in its place scores two, one place off scores one
  await expect(host.getByText(/^Of 3: \d in the right place \(2 points each\), \d one place off \(1 point each\)\.$/)).toBeVisible()
  await host.getByTestId('round-reveal').screenshot({ path: test.info().outputPath('spectrum-reveal.png') })
  await close(people)
})

test('the lobby links to the rules, and the room has them too', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('link', { name: 'How to play Spectrum' })).toBeVisible()
  await page.goto('/games/spectrum/rules')
  await expect(page.getByRole('heading', { name: 'One round' })).toBeVisible()
  await createSpectrumRoom(page, 'Ann')
  await page.getByRole('button', { name: 'How to play' }).click()
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Scoring' })).toBeVisible()
})

/** Everyone answers; the last answer locks them */
async function answerAll(answerers: readonly Page[]): Promise<void> {
  await sendAnswer(answerers[0], ANSWERS[0])
  await sendAnswer(answerers[1], ANSWERS[1])
  await answerers[2].getByRole('textbox', { name: 'Your answer' }).fill(ANSWERS[2])
  await answerers[2].getByRole('button', { name: 'Send answer' }).click()
  await expect(answerers[0].getByText(ANSWERS[2], { exact: true })).toBeVisible()
}

// DESIGN §6: no serious or critical problems, in both themes, at every step of a round (AC-7.6)
const BLOCKING = new Set(['serious', 'critical'])

/**
 * The page as tall as its content while axe looks: otherwise text that happens to sit behind the
 * sticky dock is measured against the dock (seen once on the preview, for the topic's category tag)
 */
async function expectNoSeriousProblems(page: Page, step: string) {
  const size = page.viewportSize() ?? { width: 1280, height: 720 }
  const height = await page.evaluate(() => document.documentElement.scrollHeight)
  await page.setViewportSize({ width: size.width, height: Math.max(height, size.height) })
  // The dock sticks to the bottom of the window and covers whatever scrolls under it, which axe then
  // measures against the dock: let it sit in the page's flow while axe looks (2026-11-14)
  const unstick = await page.addStyleTag({ content: '[data-dock] { position: static !important; }' })
  const blockingNow = async () =>
    (await new AxeBuilder({ page }).analyze()).violations.filter((violation) => BLOCKING.has(violation.impact ?? ''))
  let blocking = await blockingNow()
  // #119 of docs/NEXT.md §5, as the sweep does (e2e/sweep.ts, #125): the round's steps can re-render
  // while axe reads them, and it then pairs the new text colour with the old fill ("4 Reveal" dark on
  // dark, seen at the result 3 times in 16 dark runs; a pair never drawn). A real one stays: look
  // again once the page is still and keep what both passes saw on the same element
  if (blocking.length > 0) {
    await page.waitForTimeout(400)
    const again = new Set(
      (await blockingNow()).flatMap(({ id, nodes }) => nodes.map((node) => `${id} ${node.target.join(' ')}`)),
    )
    blocking = blocking
      .map((violation) => ({
        ...violation,
        nodes: violation.nodes.filter((node) => again.has(`${violation.id} ${node.target.join(' ')}`)),
      }))
      .filter((violation) => violation.nodes.length > 0)
  }
  await unstick.evaluate((tag) => (tag as Element).remove())
  await page.setViewportSize(size)
  const found = blocking.map(({ id, nodes }) => ({
    id,
    nodes: nodes.map((node) => `${node.target.join(' ')} ${node.html.slice(0, 80)} ${node.failureSummary ?? ''}`),
  }))
  expect(found, step).toEqual([])
}

for (const scheme of ['light', 'dark'] as const) {
  test(`axe, ${scheme} theme: every step of a round, the result and the rules`, async ({ browser }) => {
    test.setTimeout(180_000)
    const people = await spectrumPlayers(browser, { colorScheme: scheme, reducedMotion: 'reduce' })
    const [host] = people
    await host.getByRole('button', { name: 'Start game' }).click()
    for (let round = 1; round <= NAMES.length; round++) {
      await expect(host.getByText(`Round ${round}/${NAMES.length}`).first()).toBeVisible()
      if (round === 1) {
        await expect(host.getByTestId('topic-choice')).toBeVisible()
        await expectNoSeriousProblems(host, 'choosing the topic')
      }
      const { guesser, answerers } = await rolesOf(people)
      if (round === 1) {
        await expectNoSeriousProblems(answerers[0], 'answering, an answerer')
        await expectNoSeriousProblems(guesser, 'answering, the guesser')
      }
      await answerAll(answerers)
      await guesser.getByRole('button', { name: /^Largest:/ }).first().click()
      await guesser.getByRole('button', { name: /^Smallest:/ }).nth(1).click()
      if (round === 1) {
        await expectNoSeriousProblems(guesser, 'guessing, the guesser')
        await expectNoSeriousProblems(answerers[0], 'guessing, an answerer')
      }
      await guesser.getByRole('button', { name: 'Confirm guess' }).click()
      await expect(host.getByTestId('round-reveal')).toBeVisible()
      if (round === 1) await expectNoSeriousProblems(answerers[0], 'the reveal')
      if (round < NAMES.length) await guesser.getByRole('button', { name: 'Next round' }).click()
    }
    await expect(host.getByRole('region', { name: 'Result' })).toBeVisible()
    await expectNoSeriousProblems(host, 'the result')
    await host.goto('/games/spectrum/rules')
    await expect(host.getByRole('heading', { name: 'One round' })).toBeVisible()
    await expectNoSeriousProblems(host, 'the rules')
    await close(people)
  })
}

test('an answer and a guess with the keyboard alone', async ({ browser }) => {
  test.setTimeout(120_000)
  const people = await spectrumPlayers(browser, { reducedMotion: 'reduce' })
  const [host] = people
  await host.getByRole('button', { name: 'Start game' }).click()
  const { guesser, answerers } = await rolesOf(people)

  // Into the answer, typed, sent with Enter
  const first = answerers[0]
  const input = first.getByRole('textbox', { name: 'Your answer' })
  await tabTo(first, input)
  await first.keyboard.type(ANSWERS[0])
  await first.keyboard.press('Enter')
  await expect(first.getByText(`Sent: “${ANSWERS[0]}”`, { exact: false })).toBeVisible()
  await sendAnswer(answerers[1], ANSWERS[1])
  await answerers[2].getByRole('textbox', { name: 'Your answer' }).fill(ANSWERS[2])
  await answerers[2].keyboard.press('Enter')

  // The picks and the confirmation, each a stop on the way
  const largest = guesser.getByRole('button', { name: /^Largest:/ }).first()
  await tabTo(guesser, largest)
  await guesser.keyboard.press('Space')
  await expect(largest).toHaveAttribute('aria-pressed', 'true')
  const smallest = guesser.getByRole('button', { name: /^Smallest:/ }).nth(1)
  await tabTo(guesser, smallest)
  await guesser.keyboard.press('Enter')
  const confirm = guesser.getByRole('button', { name: 'Confirm guess' })
  await tabTo(guesser, confirm)
  await guesser.keyboard.press('Enter')
  await expect(guesser.getByTestId('round-reveal')).toBeVisible()
  await close(people)
})

test('a phone at 360 px: nothing sideways, every button a finger high', async ({ browser }) => {
  test.setTimeout(120_000)
  const phone = { viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true }
  const people = await spectrumPlayers(browser, { ...phone, reducedMotion: 'reduce' })
  const [host] = people
  await host.getByRole('button', { name: 'Start game' }).click()
  const { guesser, answerers } = await rolesOf(people)
  await expectFits(answerers[0], [/^Send answer$/, 'Hide my number'])
  await answerAll(answerers)
  await expectFits(guesser, [/^Largest:/, /^Smallest:/, 'Confirm guess'])
  await guesser.getByRole('button', { name: /^Largest:/ }).first().click()
  await guesser.getByRole('button', { name: /^Smallest:/ }).nth(1).click()
  await guesser.getByRole('button', { name: 'Confirm guess' }).click()
  await expect(guesser.getByTestId('round-reveal')).toBeVisible()
  await expectFits(guesser, ['Next round'])
  // Too narrow for a whole answer on each mark, so the list under the line shows them
  await expect(guesser.getByTestId('round-reveal').getByRole('listitem').first()).toBeVisible()
  await close(people)
})

async function expectFits(page: Page, buttons: (string | RegExp)[]) {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }))
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth)
  for (const name of buttons) {
    const box = await page.getByRole('button', { name }).first().boundingBox()
    expect(box?.height, String(name)).toBeGreaterThanOrEqual(44)
  }
}

/** Presses Tab until `target` has the focus: it must be reachable, and in a sane number of stops */
async function tabTo(page: Page, target: ReturnType<Page['locator']>, limit = 60) {
  for (let stop = 0; stop < limit; stop++) {
    await page.keyboard.press('Tab')
    if (await target.evaluate((element) => element === document.activeElement)) return
  }
  throw new Error(`Not reached in ${limit} presses of Tab`)
}
