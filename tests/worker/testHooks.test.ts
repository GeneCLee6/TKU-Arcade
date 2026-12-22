import { describe, expect, it, vi } from 'vitest'
import type { Env } from '../../worker/app.ts'
import { handleTestHook, TEST_HOOK_PREFIX } from '../../worker/testHooks.ts'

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

const ask = (path: string, init: RequestInit & { address?: string } = {}) => {
  const headers = new Headers(init.headers)
  if (init.address) headers.set('cf-connecting-ip', init.address)
  const request = new Request(`http://localhost${path}`, { method: init.method ?? 'POST', headers })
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
