// 2026-12-29 (docs/BOARD-PERF.md §50): a new worker of the page's own build (a deploy, then the page
// opened: it came from the network, already new) takes over at once, with no offer and no reload. A
// newer build than the page is offered as before; a page left behind by another page's update is
// offered a reload.
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { update, useUpdateReady } from '../../src/lib/installApp.ts'
import { applyUpdate, registerWorker, resetUpdateForTests, workerVersion } from '../../src/lib/workerUpdate.ts'

const original = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker')
const originalLocation = window.location

/** A worker that says `version` when asked (null: an older worker, which does not answer) */
function stubWorker(version: string | null, state: ServiceWorkerState = 'installed') {
  return {
    state,
    addEventListener: vi.fn(),
    postMessage: vi.fn((data: unknown, ports?: MessagePort[]) => {
      if ((data as { type?: string } | null)?.type === 'version' && version !== null) ports?.[0]?.postMessage(version)
    }),
  }
}
type Worker = ReturnType<typeof stubWorker>

function setUp({
  page,
  waiting,
  controller,
  installing = null,
}: {
  page: string | null
  waiting: Worker | null
  controller: Worker | null
  installing?: Worker | null
}) {
  document.head.querySelector('meta[name="sw-version"]')?.remove()
  if (page !== null) {
    const meta = document.createElement('meta')
    meta.name = 'sw-version'
    meta.content = page
    document.head.append(meta)
  }
  const listeners = new Map<string, () => void>()
  const container = {
    controller,
    register: vi.fn(async () => ({ waiting, installing, addEventListener: vi.fn(), update: vi.fn() })),
    addEventListener: vi.fn((type: string, listener: () => void) => listeners.set(type, listener)),
  }
  Object.defineProperty(navigator, 'serviceWorker', { value: container, configurable: true })
  // The worker in charge when the page started (installApp.ts reads it as it loads)
  update.first = controller as unknown as ServiceWorker | null
  const reload = vi.fn()
  Object.defineProperty(window, 'location', { value: { ...originalLocation, reload }, configurable: true })
  const ready = renderHook(() => useUpdateReady())
  return { container, listeners, reload, ready }
}

/** Lets the worker's answer come back (a MessageChannel delivers on a task of its own) */
const answered = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)))

beforeEach(() => resetUpdateForTests())

afterEach(() => {
  if (original) Object.defineProperty(navigator, 'serviceWorker', original)
  else delete (navigator as unknown as { serviceWorker?: unknown }).serviceWorker
  Object.defineProperty(window, 'location', { value: originalLocation, configurable: true })
  document.head.querySelector('meta[name="sw-version"]')?.remove()
})

describe('a new worker', () => {
  it('of the page’s own build takes over at once: no offer, and no reload when it has', async () => {
    const waiting = stubWorker('v2')
    const { container, listeners, reload, ready } = setUp({ page: 'v2', waiting, controller: stubWorker('v1', 'activated') })
    await act(() => registerWorker())
    await answered()
    expect(waiting.postMessage).toHaveBeenCalledWith('skip-waiting')
    expect(ready.result.current).toBe(false)
    // It has taken over: the page is already this build, so it stays as it is
    container.controller = { ...waiting, state: 'activated' }
    act(() => listeners.get('controllerchange')!())
    await answered()
    expect(reload).not.toHaveBeenCalled()
    expect(ready.result.current).toBe(false)
  })

  it('already installing when the page registers is looked at once installed', async () => {
    const installing = stubWorker('v2', 'installing')
    const { ready } = setUp({ page: 'v2', waiting: null, installing, controller: stubWorker('v1', 'activated') })
    await act(() => registerWorker())
    expect(installing.addEventListener).toHaveBeenCalledWith('statechange', expect.any(Function))
    installing.state = 'installed'
    const changed = installing.addEventListener.mock.calls[0]![1] as () => void
    act(() => changed())
    await answered()
    expect(installing.postMessage).toHaveBeenCalledWith('skip-waiting')
    expect(ready.result.current).toBe(false)
  })

  it('of a newer build than the page is offered, and taken over and reloaded into only when asked', async () => {
    const waiting = stubWorker('v3')
    const { container, listeners, reload, ready } = setUp({ page: 'v2', waiting, controller: stubWorker('v2', 'activated') })
    await act(() => registerWorker())
    await answered()
    expect(waiting.postMessage).not.toHaveBeenCalledWith('skip-waiting')
    expect(ready.result.current).toBe(true)
    act(() => applyUpdate())
    expect(waiting.postMessage).toHaveBeenCalledWith('skip-waiting')
    container.controller = { ...waiting, state: 'activated' }
    act(() => listeners.get('controllerchange')!())
    expect(reload).toHaveBeenCalledOnce()
  })

  it('that does not say its build (a worker from before) is offered as before', async () => {
    const waiting = stubWorker(null)
    const { ready } = setUp({ page: 'v2', waiting, controller: stubWorker(null, 'activated') })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      await act(() => registerWorker())
      await act(() => vi.advanceTimersByTimeAsync(3_100))
    } finally {
      vi.useRealTimers()
    }
    expect(waiting.postMessage).not.toHaveBeenCalledWith('skip-waiting')
    expect(ready.result.current).toBe(true)
  })

  it('without a build of the page’s own (the dev server) is offered as before', async () => {
    const waiting = stubWorker('v2')
    const { ready } = setUp({ page: null, waiting, controller: stubWorker('v1', 'activated') })
    await act(() => registerWorker())
    await answered()
    expect(waiting.postMessage).not.toHaveBeenCalled()
    expect(ready.result.current).toBe(true)
  })

  it('is nothing to offer when it is the first the browser has', async () => {
    const waiting = stubWorker('v2')
    const { ready } = setUp({ page: 'v1', waiting, controller: null })
    await act(() => registerWorker())
    await answered()
    expect(ready.result.current).toBe(false)
  })

  it('reloads anyway when the browser holds the new worker back after it was asked to take over', async () => {
    const waiting = stubWorker('v3')
    const { reload, ready } = setUp({ page: 'v2', waiting, controller: stubWorker('v2', 'activated') })
    await act(() => registerWorker())
    await answered()
    expect(ready.result.current).toBe(true)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      act(() => applyUpdate())
      expect(waiting.postMessage).toHaveBeenCalledWith('skip-waiting')
      expect(reload).not.toHaveBeenCalled()
      // No controllerchange: the browser keeps the old worker on
      act(() => void vi.advanceTimersByTime(3_100))
      expect(reload).toHaveBeenCalledOnce()
    } finally {
      vi.useRealTimers()
    }
  })

  it('reloads once when the new worker takes over before the wait is up', async () => {
    const waiting = stubWorker('v3')
    const { container, listeners, reload } = setUp({ page: 'v2', waiting, controller: stubWorker('v2', 'activated') })
    await act(() => registerWorker())
    await answered()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      act(() => applyUpdate())
      container.controller = { ...waiting, state: 'activated' }
      act(() => listeners.get('controllerchange')!())
      act(() => void vi.advanceTimersByTime(3_100))
      expect(reload).toHaveBeenCalledOnce()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('a page left behind', () => {
  it('when another page’s update takes over is offered a reload, which reloads at once', async () => {
    const { container, listeners, reload, ready } = setUp({ page: 'v2', waiting: null, controller: stubWorker('v2', 'activated') })
    await act(() => registerWorker())
    expect(ready.result.current).toBe(false)
    container.controller = stubWorker('v3', 'activated')
    act(() => listeners.get('controllerchange')!())
    await answered()
    expect(reload).not.toHaveBeenCalled()
    expect(ready.result.current).toBe(true)
    act(() => applyUpdate())
    expect(reload).toHaveBeenCalledOnce()
  })

  it('whose offered worker another page already let take over reloads at once', async () => {
    const waiting = stubWorker('v3')
    const { reload, ready } = setUp({ page: 'v2', waiting, controller: stubWorker('v2', 'activated') })
    await act(() => registerWorker())
    await answered()
    expect(ready.result.current).toBe(true)
    waiting.state = 'activated'
    act(() => applyUpdate())
    expect(reload).toHaveBeenCalledOnce()
    expect(waiting.postMessage).not.toHaveBeenCalledWith('skip-waiting')
  })
})

describe('a worker that took over before workerUpdate.ts loaded', () => {
  // 2026-12-30: between the page's start and the chunk, another page let a new build take over;
  // no `controllerchange` was heard, the chunk was not there yet
  it('of another build: the page is offered a reload', async () => {
    const { container, ready } = setUp({ page: 'v2', waiting: null, controller: stubWorker('v2', 'activated') })
    container.controller = stubWorker('v3', 'activated')
    await act(() => registerWorker())
    await answered()
    expect(ready.result.current).toBe(true)
  })

  it('of the page’s own build: nothing to offer', async () => {
    const { container, ready } = setUp({ page: 'v2', waiting: null, controller: stubWorker('v1', 'activated') })
    container.controller = stubWorker('v2', 'activated')
    await act(() => registerWorker())
    await answered()
    expect(ready.result.current).toBe(false)
  })

  it('none: the worker in charge from the start, older than a page fresh from a deploy, offers nothing', async () => {
    const { ready } = setUp({ page: 'v2', waiting: null, controller: stubWorker('v1', 'activated') })
    await act(() => registerWorker())
    await answered()
    expect(ready.result.current).toBe(false)
  })
})

describe('workerVersion', () => {
  it('is null for a worker that does not answer in time', async () => {
    expect(await workerVersion(stubWorker(null) as unknown as ServiceWorker, 10)).toBeNull()
    expect(await workerVersion(stubWorker('v9') as unknown as ServiceWorker, 1000)).toBe('v9')
  })
})
