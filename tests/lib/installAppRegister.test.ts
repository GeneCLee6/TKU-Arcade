// 2026-12-23: a browser with service workers blocked (Playwright's `serviceWorkers: 'block'`)
// resolves register() with nothing; the page goes on without a worker and without an error
import { afterEach, describe, expect, it, vi } from 'vitest'
import { registerWorker } from '../../src/lib/workerUpdate.ts'

const original = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker')

function stubContainer(register: () => Promise<unknown>) {
  const container = { register: vi.fn(register), controller: null, addEventListener: vi.fn() }
  Object.defineProperty(navigator, 'serviceWorker', { value: container, configurable: true })
  return container
}

afterEach(() => {
  if (original) Object.defineProperty(navigator, 'serviceWorker', original)
  else delete (navigator as unknown as { serviceWorker?: unknown }).serviceWorker
})

describe('registerWorker', () => {
  it('does not throw when register resolves with nothing', async () => {
    const container = stubContainer(() => Promise.resolve(undefined))
    await expect(registerWorker()).resolves.toBeUndefined()
    expect(container.register).toHaveBeenCalledWith('/sw.js', { updateViaCache: 'none' })
    // Nothing to look after without a worker
    expect(container.addEventListener).not.toHaveBeenCalled()
  })

  it('still looks after a worker it got', async () => {
    const registration = { waiting: null, installing: null, addEventListener: vi.fn(), update: vi.fn() }
    const container = stubContainer(() => Promise.resolve(registration))
    await registerWorker()
    expect(registration.addEventListener).toHaveBeenCalledWith('updatefound', expect.any(Function))
    expect(container.addEventListener).toHaveBeenCalledWith('controllerchange', expect.any(Function))
  })
})
