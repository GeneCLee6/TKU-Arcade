// 2026-12-30: workerUpdate.ts not fetched once the page has loaded (offline, a deploy in between):
// no unhandled rejection for the error report, and tried again when the page is next shown or hidden
import { afterEach, describe, expect, it, vi } from 'vitest'

const original = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker')

afterEach(() => {
  vi.unstubAllEnvs()
  vi.doUnmock('../../src/lib/workerUpdate.ts')
  vi.resetModules()
  if (original) Object.defineProperty(navigator, 'serviceWorker', original)
  else delete (navigator as unknown as { serviceWorker?: unknown }).serviceWorker
})

const settle = () => new Promise((resolve) => setTimeout(resolve, 20))

describe('startInstallSupport', () => {
  it('a failed fetch of workerUpdate.ts is tried again at the next visibilitychange', async () => {
    vi.stubEnv('PROD', true)
    Object.defineProperty(navigator, 'serviceWorker', { value: { controller: null }, configurable: true })
    const registerWorker = vi.fn(async () => {})
    let fail = true
    vi.doMock('../../src/lib/workerUpdate.ts', () => {
      if (fail) throw new Error('Failed to fetch dynamically imported module')
      return { registerWorker }
    })
    const unhandled = vi.fn()
    process.on('unhandledRejection', unhandled)
    try {
      const { startInstallSupport } = await import('../../src/lib/installApp.ts')
      startInstallSupport()
      window.dispatchEvent(new Event('load'))
      await settle()
      expect(registerWorker).not.toHaveBeenCalled()
      fail = false
      vi.resetModules()
      document.dispatchEvent(new Event('visibilitychange'))
      await settle()
      expect(registerWorker).toHaveBeenCalledOnce()
      // Once only: the next change does not register again
      document.dispatchEvent(new Event('visibilitychange'))
      await settle()
      expect(registerWorker).toHaveBeenCalledOnce()
      expect(unhandled).not.toHaveBeenCalled()
    } finally {
      process.off('unhandledRejection', unhandled)
    }
  })
})
