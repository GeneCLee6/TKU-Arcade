// 2026-12-23: hooks for the browser tests only. `import.meta.env.DEV` is true under the Vite dev
// server (the e2e runs, CI's included) and replaced by false in `vite build`, which then drops this
// whole branch: the deployed Worker has no such path (scripts/check-test-hooks.mjs looks for it in the
// built Worker, and CI fails if it is there). Answered to this machine only, besides.
import { clientAddress, isLoopback } from './address.ts'
import { isRoomId } from '../shared/room-id.ts'
import type { Env } from './app.ts'

/** The path's beginning, which the built Worker must not contain */
export const TEST_HOOK_PREFIX = '/api/test-hooks/'

const RESTART_PATH = /^\/api\/test-hooks\/rooms\/([^/]+)\/restart$/

/**
 * POST /api/test-hooks/rooms/<id>/restart: the room's Durable Object starts over as after a deploy:
 * what it held in memory gone, every socket dropped, the next request building it again from storage
 * (RoomDO's `fetch`, at an address no socket comes in on)
 */
export async function handleTestHook(request: Request, env: Env, url: URL): Promise<Response> {
  const address = clientAddress(request)
  if (!import.meta.env.DEV || (address !== null && !isLoopback(address))) {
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
