import { describe, expect, it, vi } from 'vitest'
import { handleRequest, type Env } from '../../worker/app.ts'

function env(overrides: Partial<Env> = {}): Env {
  return {
    ASSETS: { fetch: vi.fn(async () => new Response('<html>')) } as unknown as Fetcher,
    ROOM: {} as unknown as Env['ROOM'],
    LOBBY: {} as unknown as Env['LOBBY'],
    DB: {} as unknown as D1Database,
    ASSETS_BUCKET: {} as unknown as R2Bucket,
    ...overrides,
  }
}

describe('worker', () => {
  it('answers the health check with the deployed version', async () => {
    const res = await handleRequest(
      new Request('https://x/api/health'),
      env({ APP_VERSION: 'abc123' }),
    )
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(await res.json()).toEqual({ ok: true, version: 'abc123' })
  })

  it("reports 'local' when no version was set", async () => {
    const res = await handleRequest(new Request('https://x/api/health'), env())
    expect(await res.json()).toEqual({ ok: true, version: 'local' })
  })

  it('answers unknown API and WebSocket paths with 404 instead of the app', async () => {
    const e = env()
    for (const path of ['/api/nope', '/ws/abc']) {
      const res = await handleRequest(new Request(`https://x${path}`), e)
      expect(res.status, path).toBe(404)
      expect(await res.json()).toEqual({ error: 'not_found' })
    }
    expect(e.ASSETS.fetch).not.toHaveBeenCalled()
  })

  it('answers GET /api/lobby from the one LobbyDO, and takes nothing else', async () => {
    const rooms = [{ id: 'abcdefghij', gameId: 'promotion', host: 'A', seated: 1, maxSeats: 6 }]
    const names: string[] = []
    const e = env({
      LOBBY: {
        idFromName: (name: string) => {
          names.push(name)
          return name
        },
        get: () => ({ list: async () => rooms }),
      } as unknown as Env['LOBBY'],
    })
    const res = await handleRequest(new Request('https://x/api/lobby'), e)
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(await res.json()).toEqual({ rooms })
    expect(names).toEqual(['lobby'])
    const post = await handleRequest(new Request('https://x/api/lobby', { method: 'POST' }), e)
    expect(post.status).toBe(405)
  })

  // 2026-12-29 (docs/BOARD-PERF.md §49): /assets/* goes through the Worker first
  describe('a hashed file under /assets/', () => {
    const assets = (response: () => Response) => env({ ASSETS: { fetch: vi.fn(async () => response()) } as unknown as Fetcher })
    const YEAR = 'public, max-age=31536000, immutable'

    it('one that is there: as the assets have it, kept a year', async () => {
      const e = assets(
        () => new Response('chunk', { headers: { 'content-type': 'text/javascript', etag: 'W/"a"', 'cache-control': 'public, max-age=0, must-revalidate' } }),
      )
      const res = await handleRequest(new Request('https://x/assets/KartScreen-Dfoqzc5h.js'), e)
      expect(res.status).toBe(200)
      expect(await res.text()).toBe('chunk')
      expect(res.headers.get('content-type')).toBe('text/javascript')
      expect(res.headers.get('etag')).toBe('W/"a"')
      expect(res.headers.get('cache-control')).toBe(YEAR)
      expect(e.ASSETS.fetch).toHaveBeenCalledOnce()
    })

    it('one asked again: the 304 kept a year too', async () => {
      const e = assets(() => new Response(null, { status: 304, headers: { etag: 'W/"a"' } }))
      const res = await handleRequest(new Request('https://x/assets/index-c.css', { headers: { 'if-none-match': 'W/"a"' } }), e)
      expect(res.status).toBe(304)
      expect(res.headers.get('cache-control')).toBe(YEAR)
    })

    it('one that is not there: a 404 kept by nobody, never the app’s page under a year', async () => {
      // The assets' fallback for a path they do not have: the app's index.html
      for (const fallback of [
        () => new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } }),
        () => new Response('<!doctype html>', { headers: { 'content-type': 'text/html; charset=utf-8' } }),
        () => new Response('missing', { status: 404 }),
        // Asked again with index.html's ETag: the fallback's 304, the page's type on it
        () => new Response(null, { status: 304, headers: { 'content-type': 'text/html', etag: '"page"' } }),
      ]) {
        const res = await handleRequest(new Request('https://x/assets/does-not-exist-zz9.js'), assets(fallback))
        expect(res.status).toBe(404)
        expect(res.headers.get('cache-control')).toBe('no-store')
        expect(res.headers.get('content-type')).not.toContain('text/html')
      }
    })

    it('leaves the app’s own routes to the assets as before', async () => {
      const e = assets(() => new Response('<html>', { headers: { 'content-type': 'text/html' } }))
      for (const path of ['/r/abcdefghij', '/kart', '/assetsnot/x.js']) {
        const res = await handleRequest(new Request(`https://x${path}`), e)
        expect(res.status, path).toBe(200)
        expect(await res.text()).toBe('<html>')
        expect(res.headers.get('cache-control')).toBeNull()
      }
    })
  })

  it('hands every other path to the static assets', async () => {
    const e = env()
    const res = await handleRequest(new Request('https://x/'), e)
    expect(await res.text()).toBe('<html>')
    expect(e.ASSETS.fetch).toHaveBeenCalledOnce()
  })
})
