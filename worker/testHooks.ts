// 2026-12-23: hooks for the browser tests only. `import.meta.env.DEV` is true under the Vite dev
// server (the e2e runs, CI's included) and replaced by false in `vite build`, which then drops this
// whole branch: the deployed Worker has no such path (scripts/check-test-hooks.mjs looks for it in the
// built Worker, and CI fails if it is there). Read as `import.meta.env?.DEV === true`: without Vite
// (plain `wrangler dev`) there is no `import.meta.env`, and that is not the dev server. Answered to
// this machine only, besides: a loopback address, or with none given, a request to localhost itself.
import { clientAddress, isLoopback } from './address.ts'
import { isRoomId } from '../shared/room-id.ts'
import type { Env } from './app.ts'

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

/**
 * 2026-12-23: a loopback address; or, where none is given (the dev server gives none), a request
 * addressed to this machine by name (Host). Anything else, never
 */
export function fromThisMachine(request: Request, url: URL): boolean {
  const address = clientAddress(request)
  if (address !== null) return isLoopback(address)
  return LOCAL_HOSTS.has(url.hostname)
}

/**
 * 2026-12-23: and not sent by a web page elsewhere (any page a developer has open can POST to
 * localhost while the dev server runs): no Origin (the e2e's own requests, curl), or this machine's
 */
export function fromNoOtherPage(request: Request): boolean {
  const origin = request.headers.get('Origin')
  if (origin === null) return true
  try {
    return LOCAL_HOSTS.has(new URL(origin).hostname)
  } catch {
    // `null` (a sandboxed frame, a file) or anything else that is not an address
    return false
  }
}

/** The path's beginning, which the built Worker must not contain */
export const TEST_HOOK_PREFIX = '/api/test-hooks/'

const RESTART_PATH = /^\/api\/test-hooks\/rooms\/([^/]+)\/restart$/

/**
 * POST /api/test-hooks/rooms/<id>/restart: the room's Durable Object starts over as after a deploy:
 * what it held in memory gone, every socket dropped, the next request building it again from storage
 * (RoomDO's `fetch`, at an address no socket comes in on)
 */
export async function handleTestHook(request: Request, env: Env, url: URL): Promise<Response> {
  if (import.meta.env?.DEV !== true || !fromThisMachine(request, url) || !fromNoOtherPage(request)) {
    return new Response('Not found', { status: 404 })
  }
  const match = RESTART_PATH.exec(url.pathname)
  if (request.method !== 'POST' || !match || !isRoomId(match[1])) return new Response('Not found', { status: 404 })
  const room = env.ROOM.get(env.ROOM.idFromName(match[1]))
  try {
    await room.fetch(new Request('https://room/test-hooks/restart', { method: 'POST' }))
  } catch {
    // The object aborting itself fails the call that asked it to: that is the restart
  }
  return new Response(null, { status: 204 })
}
