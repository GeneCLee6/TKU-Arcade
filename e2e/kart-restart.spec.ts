import { expect, test, type Page } from '@playwright/test'
import { kartPick } from './kartMenu.ts'
import { joinRoom, newPerson } from './helpers.ts'
import { pacedClock } from './kartClock.ts'

// 2026-12-23 (docs/KART-NETCODE.md §30, §32.1): the room's server restarts in the middle of a race, as
// on a deploy. Two people and a computer kart (driven from the host's browser) race two laps of the
// riverside; well into the race (25 s after GO, past RETIRE_AFTER_MS) the room's Durable Object starts
// over through the dev server's test hook (worker/testHooks.ts): its memory of the race gone, every
// socket dropped. Everyone comes back by themselves, nobody is put out, the laps go on being counted,
// and the race finishes with everyone in it.
test.use({ launchOptions: { args: ['--enable-unsafe-swiftshader'] } })
test.setTimeout(300_000)

interface RoomRacer {
  seat: number
  laps: number
  out: boolean
  finished: boolean
}

interface RaceReading {
  seat: number
  countdown: number | null
  others: number
  received: number
  room?: RoomRacer[]
}

const race = (page: Page): Promise<RaceReading | null> =>
  page.evaluate(() => (window as unknown as { __kartRace?: RaceReading }).__kartRace ?? null)

test('a room restarted 25 s into a race: nobody put out, the laps go on, the race finishes', async ({ browser }) => {
  const viewport = { width: 480, height: 320 }
  const ann = await newPerson(browser, { viewport })
  await pacedClock(ann)
  const bob = await newPerson(browser, { viewport })
  await pacedClock(bob)
  const errors: string[] = []
  // Each page's room sockets: one more each after the restart, the reconnect
  const sockets = new Map<Page, number>()
  for (const page of [ann, bob]) {
    await page.addInitScript(() => localStorage.setItem('tku-arcade.kart.quality', 'low'))
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('websocket', (socket) => {
      if (/\/ws\/[A-Za-z0-9]{10}/.test(socket.url())) sockets.set(page, (sockets.get(page) ?? 0) + 1)
    })
  }
  const response = await ann.request.post('/api/rooms', {
    data: { gameId: 'kart', options: { track: 'riverside', laps: 2, mode: 'race' } },
  })
  const { id } = (await response.json()) as { id: string }
  await joinRoom(ann, `/r/${id}?autopilot`, 'Ann')
  await joinRoom(bob, `/r/${id}?autopilot`, 'Bob')
  await ann.getByTestId('kart-lobby-settings').click()
  await kartPick(ann, 'kart-room-bots-level', 'easy')
  await ann.getByTestId('kart-room-bots-add').click()
  await ann.getByRole('button', { name: 'Close' }).click()
  for (const page of [ann, bob]) await expect(page.getByTestId('bot-member')).toHaveText(/\(CPU\)$/)
  await bob.getByTestId('kart-lobby-ready').click()
  await expect(ann.getByTestId('kart-lobby-waiting')).toHaveText('Everyone is ready')
  await ann.getByRole('button', { name: 'Start game' }).click()

  // Everyone on the road and each seeing the other two
  for (const page of [ann, bob]) {
    await expect.poll(async () => (await race(page))?.others ?? 0, { timeout: 120_000 }).toBe(2)
  }
  // GO, then 25 s of racing
  // (the countdown is not read again once it is out: its last reading is a hair over 0)
  await expect.poll(async () => (await race(ann))?.countdown ?? 1, { timeout: 60_000 }).toBeLessThan(0.1)
  await ann.waitForTimeout(26_000)
  const before = (await race(bob))?.room ?? []
  expect(before).toHaveLength(3)
  expect(before.filter((racer) => racer.out || racer.finished)).toEqual([])

  const opened = new Map(sockets)
  // The restart: the hook answers once the object has thrown its memory away
  const restart = await ann.request.post(`/api/test-hooks/rooms/${id}/restart`)
  expect(restart.status()).toBe(204)
  // Both pages lose the room and come back by themselves (roomConnection's reconnect), and hear the
  // other two again: the computer kart too, through its host's page
  for (const page of [ann, bob]) {
    await expect.poll(() => sockets.get(page) ?? 0, { timeout: 60_000 }).toBeGreaterThan(opened.get(page) ?? 0)
    const received = (await race(page))?.received ?? 0
    await expect.poll(async () => (await race(page))?.received ?? 0, { timeout: 60_000 }).toBeGreaterThan(received + 30)
    await expect.poll(async () => (await race(page))?.others ?? 0, { timeout: 60_000 }).toBe(2)
  }

  // From then until the end: nobody out before anyone finishes (RETIRE_AFTER_MS from the room hearing
  // them again, §30; after the first finish the room's ten seconds may leave the easy computer kart
  // out, as in any race), the laps counted on, and the race over with both people in times
  const laps = new Map(before.map((racer) => [racer.seat, racer.laps]))
  const counted = new Map<number, number>()
  await expect
    .poll(
      async () => {
        const room = (await race(bob))?.room ?? []
        if (!room.some((racer) => racer.finished)) {
          const out = room.filter((racer) => racer.out)
          expect(out, `put out after the restart: ${JSON.stringify(room)}`).toEqual([])
        }
        for (const racer of room) counted.set(racer.seat, Math.max(counted.get(racer.seat) ?? 0, racer.laps))
        return bob.getByText('Race over').isVisible()
      },
      { timeout: 220_000, intervals: [500] },
    )
    .toBe(true)
  // Each person's laps went on being counted after the restart (two laps, so at least one more)
  const seats = { ann: (await race(ann))?.seat, bob: (await race(bob))?.seat }
  for (const seat of [seats.ann, seats.bob]) {
    expect(seat).not.toBeUndefined()
    expect(counted.get(seat!)!, `seat ${seat}'s laps`).toBeGreaterThan(laps.get(seat!)!)
  }

  // The results: both people finished, in times
  await expect(ann.getByText('Race over')).toBeVisible({ timeout: 60_000 })
  const results = bob.getByRole('region', { name: 'Results' })
  // Both people in times; the computer kart in one too, or out on the room's ten seconds
  await expect(results).toBeVisible()
  const finished = await results.getByText(/Finished in \d:\d\d\.\d{3}/).count()
  const notFinished = await results.getByText(/Did not finish/).count()
  expect([finished, notFinished], await results.innerText()).toEqual(finished === 3 ? [3, 0] : [2, 1])
  expect(errors).toEqual([])
})
