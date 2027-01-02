import { expect, test, type Locator, type Page } from '@playwright/test'
import { newPerson, playToResult } from './helpers.ts'

// 2027-01-01: the site's last web-page controls in the console's style on a wide screen (≥ 1200 x
// 760): the achievement badge's way to the profile a thick button, the install offer and the "new
// version" prompt console panels with thick buttons, the player card's sharing a switch row, the
// replay's step a "◀ value ▶" row. A phone keeps each as it was

const WIDE = { width: 1920, height: 1080 }
const PHONE = { width: 390, height: 844 }

/** The browser's install offer and a new version, as the dev server can have them */
async function offerBoth(page: Page) {
  await page.evaluate(async () => {
    const event = new Event('beforeinstallprompt') as Event & {
      prompt(): Promise<void>
      userChoice: Promise<unknown>
    }
    event.prompt = async () => {}
    event.userChoice = Promise.resolve({ outcome: 'dismissed' })
    window.dispatchEvent(event)
    const install = await import('/src/lib/installApp.ts' as string)
    install.update.stale = true
    install.updateChanged()
  })
}

/** A slanted thick button: skewed, with a solid edge (a shadow or a drop shadow without blur) */
const looksThick = (button: Locator) =>
  button.evaluate((element) => {
    const style = getComputedStyle(element)
    const solid = /0px \d+px 0px\)/.test(style.filter) || /0px \d+px 0px/.test(style.boxShadow)
    return {
      skewed: style.transform !== 'none',
      solid,
      blur: /blur\(/.test(style.backdropFilter + style.filter),
    }
  })

test('the lobby: the new version prompt and the install offer as console panels', async ({
  browser,
}) => {
  const page = await newPerson(browser, { viewport: WIDE })
  await page.goto('/')
  await expect(page.getByTestId('console-home')).toBeVisible()
  await offerBoth(page)
  const prompt = page.getByTestId('update-prompt')
  await expect(prompt).toBeVisible()
  const reload = prompt.getByRole('button', { name: 'Reload' })
  expect(await looksThick(reload)).toEqual({ skewed: true, solid: true, blur: false })
  const offer = page.getByTestId('install-app')
  await expect(offer.getByRole('button', { name: 'Install' })).toBeVisible()
  expect((await looksThick(offer.getByRole('button', { name: 'Install' }))).solid).toBe(true)
  await prompt.getByRole('button', { name: 'Later' }).click()
  await expect(prompt).toHaveCount(0)
  await offer.getByRole('button', { name: 'Not now' }).click()
  await expect(offer).toHaveCount(0)
  await page.context().close()
})

// 2027-01-02 (console/consoleQuery.ts): a big touch screen (an iPad Pro on its side) is no console
// either: the prompt stays the bar, as the lobby under it stays the web page
test('a big touch screen keeps the prompt as a bar with the small buttons', async ({ browser }) => {
  const page = await newPerson(browser, {
    viewport: { width: 1366, height: 1024 },
    hasTouch: true,
    isMobile: true,
  })
  await page.goto('/')
  await expect(page.getByTestId('console-home')).toHaveCount(0)
  await offerBoth(page)
  const reload = page.getByTestId('update-prompt').getByRole('button', { name: 'Reload' })
  await expect(reload).toBeVisible()
  expect((await looksThick(reload)).skewed).toBe(false)
  await page.context().close()
})

test('a phone keeps the prompt as a bar with the small buttons', async ({ browser }) => {
  const page = await newPerson(browser, { viewport: PHONE })
  await page.goto('/')
  await offerBoth(page)
  const reload = page.getByTestId('update-prompt').getByRole('button', { name: 'Reload' })
  await expect(reload).toBeVisible()
  expect((await looksThick(reload)).skewed).toBe(false)
  await page.context().close()
})

test('after a game: the badge, the player card and the replay as console controls', async ({
  browser,
}) => {
  test.setTimeout(150_000)
  const host = await newPerson(browser, { reducedMotion: 'reduce' })
  const guest = await newPerson(browser, { reducedMotion: 'reduce' })
  await playToResult(host, guest)
  await host.setViewportSize(WIDE)

  // The badge's way to the profile: a thick button
  const badge = host.getByTestId('achievement-popup')
  await expect(badge).toBeVisible({ timeout: 15_000 })
  await badge.hover()
  expect(await looksThick(badge.getByRole('link', { name: 'Open my profile' }))).toEqual({
    skewed: true,
    solid: true,
    blur: false,
  })
  // Every badge put away (a win may bring a second), so that none is over the names
  for (let shown = 0; shown < 5 && (await badge.isVisible()); shown++) {
    await badge.getByRole('button', { name: 'Dismiss' }).click()
    await host.waitForTimeout(300)
  }

  // One's own player card: sharing is a switch row, the profile a thick button
  await host.locator('button[data-social-member]:visible').first().click()
  const card = host.getByRole('dialog')
  await expect(card.getByRole('checkbox')).toHaveCount(0)
  const share = card.getByRole('switch', { name: 'Show my card to rooms' })
  await expect(share).toHaveAttribute('aria-checked', 'true')
  await share.click()
  await expect(share).toHaveAttribute('aria-checked', 'false')
  // Left is off and right on, not a toggle either way
  await share.press('ArrowLeft')
  await expect(share).toHaveAttribute('aria-checked', 'false')
  await share.press('ArrowRight')
  await expect(share).toHaveAttribute('aria-checked', 'true')
  await share.press('ArrowRight')
  await expect(share).toHaveAttribute('aria-checked', 'true')
  await expect(card.getByRole('link', { name: 'My profile' })).toBeVisible()
  await card.getByRole('button', { name: 'Close' }).click()

  // The replay: the step as a row
  await host.getByRole('link', { name: 'Watch the replay' }).first().click()
  await expect(host.getByRole('heading', { name: 'Replay' })).toBeVisible()
  await expect(host.locator('input[type="range"]')).toHaveCount(0)
  // A slider to a screen reader: its value, its ends, Home and End
  const step = host.getByRole('slider', { name: 'Step' })
  await expect(step).toHaveAttribute('data-console-row', '')
  await expect(step).toHaveAttribute('aria-valuemin', '0')
  await expect(step).toHaveAttribute('aria-valuenow', '0')
  await expect(step).toHaveAttribute('aria-valuetext', /^Step 0 of /)
  const last = await step.getAttribute('aria-valuemax')
  expect(Number(last)).toBeGreaterThan(1)
  await step.press('ArrowRight')
  await expect(step).toHaveAttribute('aria-valuenow', '1')
  await expect(step).toBeFocused()
  await step.press('ArrowLeft')
  await expect(step).toHaveAttribute('aria-valuenow', '0')
  await step.press('End')
  await expect(step).toHaveAttribute('aria-valuenow', String(last))
  await step.press('Home')
  await expect(step).toHaveAttribute('aria-valuenow', '0')

  // A phone: the slider again
  await host.setViewportSize(PHONE)
  await expect(host.locator('input[type="range"]')).toBeVisible()
  await expect(host.getByRole('slider', { name: 'Step' })).toBeVisible()
  await guest.context().close()
  await host.context().close()
})
