import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { createRoom, joinRoom, newPerson } from './helpers.ts'

// 2026-12-30 [prototype]: a table game's waiting room as a games console's screen on a wide screen
// (src/components/console/ConsoleWaiting.tsx); a smaller one keeps the waiting room as it was
test('the console waiting room at 1920 x 1080: seats, keys, rules as rows, Start', async ({ browser }) => {
  const host = await newPerson(browser, { viewport: { width: 1920, height: 1080 } })
  const guest = await newPerson(browser, { viewport: { width: 1280, height: 720 } })
  await createRoom(host, 'Ann')
  const room = host.getByTestId('console-waiting')
  await expect(room).toBeVisible()
  // The smaller screen's guest gets the waiting room as it was
  await joinRoom(guest, host.url(), 'Bob')
  await expect(guest.getByTestId('console-waiting')).toHaveCount(0)

  // One screen
  expect(await host.evaluate(() => document.documentElement.scrollHeight <= innerHeight)).toBe(true)
  await expect(room.locator('[data-console-seat]:not([data-free])')).toHaveCount(2)

  // The host's own seat is chosen first; the arrows move to Bob's, whose bar has the host's actions
  const chosen = room.locator('[data-console-seat][aria-current]')
  await expect(chosen).toHaveAttribute('data-console-seat', '0')
  await chosen.focus()
  await host.keyboard.press('ArrowRight')
  await expect(chosen).toHaveAttribute('data-console-seat', '1')
  await expect(chosen).toBeFocused()
  await expect(room.getByRole('button', { name: 'Kick Bob' })).toBeVisible()
  await expect(room.getByRole('button', { name: 'Make host: Bob' })).toBeVisible()
  // A free seat: Sit
  await host.keyboard.press('ArrowRight')
  await expect(room.getByRole('button', { name: 'Sit in seat 3' })).toBeVisible()
  await expect(room.getByRole('button', { name: 'Kick Bob' })).toHaveCount(0)

  // The listing is a switch row, not a button and a sentence
  const listed = room.getByRole('switch', { name: /Public room/ })
  const was = await listed.getAttribute('aria-checked')
  await listed.click()
  await expect(listed).not.toHaveAttribute('aria-checked', was ?? '')
  await expect(room.locator('select')).toHaveCount(0)
  // Its meaning in the hint bar while it is chosen
  await listed.focus()
  await expect(room.locator('footer')).toContainText(/Public:|Private:/)

  // The password is a row too; the host's press opens a small panel to set it
  const password = room.getByTestId('console-password')
  await expect(password).toContainText('None')
  await expect(room.locator('input')).toHaveCount(0)
  await password.click()
  const panel = host.getByRole('dialog', { name: 'Room password' })
  await panel.getByRole('textbox').fill('tea')
  await panel.getByRole('button', { name: 'Set password' }).click()
  await expect(panel).toBeHidden()
  await expect(password).toContainText('Set')
  await expect(room.locator('footer')).toContainText('newcomers type it')

  // No serious accessibility problem
  const scan = await new AxeBuilder({ page: host }).include('[data-testid="console-waiting"]').analyze()
  expect(
    scan.violations
      .filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
      .map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target).join(' ')}`),
  ).toEqual([])

  // R is Ready, S starts
  await host.keyboard.press('Escape')
  await host.keyboard.press('r')
  await expect(room.locator('[data-console-seat="0"]')).toContainText('Ready')
  await host.keyboard.press('s')
  await expect(host.getByTestId('console-waiting')).toHaveCount(0)
  await guest.context().close()
  await host.context().close()
})
