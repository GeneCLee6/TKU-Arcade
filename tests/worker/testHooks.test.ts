import { describe, expect, it, vi } from 'vitest'
import type { Env } from '../../worker/app.ts'
import { fromNoOtherPage, fromThisMachine, handleTestHook, TEST_HOOK_PREFIX } from '../../worker/testHooks.ts'

// 2026-12-23: the browser tests' restart hook (e2e/kart-restart.spec.ts). Gone from the built Worker
// (scripts/check-test-hooks.mjs, in CI after the build); under the dev server, this machine only
const ROOM = 'AbCdEfGh23'

function envWith(fetch: (request: Request) => Promise<Response>) {
  const stub = { fetch: vi.fn(fetch) }
  const env = {
    ROOM: { idFromName: vi.fn((name: string) => name), get: vi.fn(() => stub) },
  } as unknown as Env
  return { env, stub }
}

const ask = (path: string, init: RequestInit & { address?: string; host?: string } = {}) => {
  const headers = new Headers(init.headers)
  if (init.address) headers.set('cf-connecting-ip', init.address)
  const request = new Request(`http://${init.host ?? 'localhost'}${path}`, { method: init.method ?? 'POST', headers })
  return { request, url: new URL(request.url) }
}

describe('the restart hook for the browser tests', () => {
  it('restarts the room: its object asked at an address no socket comes in on, the abort taken as done', async () => {
    const { env, stub } = envWith(() => Promise.reject(new Error('restarted for a test')))
    const { request, url } = ask(`${TEST_HOOK_PREFIX}rooms/${ROOM}/restart`, { address: '127.0.0.1' })
    const response = await handleTestHook(request, env, url)
    expect(response.status).toBe(204)
    expect(stub.fetch).toHaveBeenCalledOnce()
    expect(new URL(stub.fetch.mock.calls[0]![0].url).pathname).toBe('/test-hooks/restart')
  })

  it('answers no one but this machine', async () => {
    const { env, stub } = envWith(() => Promise.resolve(new Response(null)))
    const { request, url } = ask(`${TEST_HOOK_PREFIX}rooms/${ROOM}/restart`, { address: '203.0.113.9' })
    expect((await handleTestHook(request, env, url)).status).toBe(404)
    expect(stub.fetch).not.toHaveBeenCalled()
  })

  // 2026-12-23: with no address given (the dev server gives none), only a request to this machine by name
  it('answers a request with no address only when it is addressed to this machine', async () => {
    const { env, stub } = envWith(() => Promise.resolve(new Response(null)))
    for (const host of ['tku-arcade-pr-1.example.workers.dev', 'example.com', '192.168.1.20:5173', 'localhost.example.com']) {
      const { request, url } = ask(`${TEST_HOOK_PREFIX}rooms/${ROOM}/restart`, { host })
      expect((await handleTestHook(request, env, url)).status, host).toBe(404)
    }
    expect(stub.fetch).not.toHaveBeenCalled()
    for (const host of ['localhost:5291', '127.0.0.1:5173', '[::1]:5173']) {
      const { request, url } = ask(`${TEST_HOOK_PREFIX}rooms/${ROOM}/restart`, { host })
      expect((await handleTestHook(request, env, url)).status, host).toBe(204)
    }
    expect(stub.fetch).toHaveBeenCalledTimes(3)
  })

  it('goes by the address when there is one, whatever the host', () => {
    const at = (address: string, host: string) => {
      const { request, url } = ask('/', { address, host })
      return fromThisMachine(request, url)
    }
    expect(at('127.0.0.1', 'example.com')).toBe(true)
    expect(at('::1', 'localhost')).toBe(true)
    expect(at('203.0.113.9', 'localhost')).toBe(false)
  })

  // 2026-12-23: a page on another site, open in the developer's browser, cannot restart a room
  it('refuses a request a web page elsewhere sent, by its Origin', async () => {
    const { env, stub } = envWith(() => Promise.resolve(new Response(null)))
    for (const origin of ['https://evil.example', 'http://localhost.example.com', 'null', 'not an address']) {
      const { request, url } = ask(`${TEST_HOOK_PREFIX}rooms/${ROOM}/restart`, { headers: { Origin: origin } })
      expect((await handleTestHook(request, env, url)).status, origin).toBe(404)
    }
    expect(stub.fetch).not.toHaveBeenCalled()
    for (const origin of ['http://localhost:5291', 'http://127.0.0.1:5173', 'http://[::1]:5173']) {
      const { request, url } = ask(`${TEST_HOOK_PREFIX}rooms/${ROOM}/restart`, { headers: { Origin: origin } })
      expect((await handleTestHook(request, env, url)).status, origin).toBe(204)
    }
    expect(stub.fetch).toHaveBeenCalledTimes(3)
    // No Origin at all: the e2e's own request
    expect(fromNoOtherPage(new Request('http://localhost/'))).toBe(true)
  })

  it('takes only a POST for a room id', async () => {
    const { env, stub } = envWith(() => Promise.resolve(new Response(null)))
    for (const [path, method] of [
      [`${TEST_HOOK_PREFIX}rooms/${ROOM}/restart`, 'GET'],
      [`${TEST_HOOK_PREFIX}rooms/not-a-room/restart`, 'POST'],
      [`${TEST_HOOK_PREFIX}rooms/${ROOM}/other`, 'POST'],
    ] as const) {
      const { request, url } = ask(path, { method })
      expect((await handleTestHook(request, env, url)).status).toBe(404)
    }
    expect(stub.fetch).not.toHaveBeenCalled()
  })
})
