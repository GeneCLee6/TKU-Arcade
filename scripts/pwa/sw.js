// The installed app's service worker (e7-t09; 2026-11-21, docs/ARCHITECTURE.md §4.56). The build
// fills in VERSION and SHELL (scripts/pwa/serviceWorker.ts) and serves the result at /sw.js, so every
// deploy is a new worker. What it does, and nothing else:
//
// - Pages always come from the network, never from a cache: a new deploy is the page you get the
//   moment you load one. Only when there is no connection at all does a page get the offline page.
// - The build's own files (/assets/*, every name carries a hash of its content, so a name never
//   means two different files) are kept after the first time and served from here: the app's shell,
//   the entry and the language that the page loads first, at install; the rest as it is used.
//   2026-12-29 (docs/BOARD-PERF.md §46): in one cache for every version, so that a new deploy keeps
//   the files it shares with the last one; a new version drops only the files its build no longer
//   has (FILES), and fetches at install only the shell's files not kept already.
// - The API, the room's WebSocket, anything not GET and anything from another site pass straight
//   through: not even looked at.
//
// A new version installs alongside and waits: the page offers to reload (src/lib/installApp.ts) and
// tells it to take over; closing every tab of the app does the same. 2026-12-29 (docs/BOARD-PERF.md
// §50): a page that is already this build (opened after the deploy) asks its version and lets it take
// over at once, without the offer. Taking over drops the files neither this build nor the last one
// has: a tab still on the last build goes on finding the files it had (RECORD).
const VERSION = 'dev'
/** The app's shell: the build's entry, its styles and its language chunks */
const SHELL = []
/** Every file of this build under /assets/ (§46): what the shared cache keeps when this version takes over */
const FILES = []
const OFFLINE = '/offline.html'
/** Small files of our own, outside /assets/, the offline page shows or a phone asks for */
const STATIC = ['/icon-192.png', '/favicon.svg', '/manifest.webmanifest']
const PREFIX = 'tku-arcade-'
/** This version's own: the offline page and the small files outside /assets/ */
const CACHE = `${PREFIX}${VERSION}`
/** The build's hashed files, for every version (§46) */
const ASSETS = `${PREFIX}assets`
/** In this version's cache (§50): its FILES, for the next version to keep the files a tab of this one may still ask for */
const RECORD = '/sw-files.json'

/**
 * The offline page, kept as a plain page of its own. Cloudflare answers /offline.html with a redirect
 * to /offline, and a redirected answer cannot stand in for a page someone navigated to: so it is
 * read through and kept anew, under its own name
 */
async function keepOffline(cache) {
  const response = await fetch(OFFLINE)
  if (!response.ok) throw new Error(`offline page: ${response.status}`)
  // With the site's own security headers (the Content-Security-Policy above all), as it came
  const headers = new Headers(response.headers)
  headers.set('content-type', 'text/html; charset=utf-8')
  const page = new Response(await response.blob(), { headers })
  await cache.put(OFFLINE, page)
}

/** The shell's files not kept already (by the last version, or by this one's pages): fetched now */
async function keepShell() {
  const cache = await caches.open(ASSETS)
  const missing = []
  for (const path of SHELL) if (!(await cache.match(path))) missing.push(path)
  await cache.addAll(missing)
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) =>
        Promise.all([
          keepOffline(cache),
          cache.addAll(STATIC),
          keepShell(),
          cache.put(RECORD, new Response(JSON.stringify(FILES), { headers: { 'content-type': 'application/json' } })),
        ]),
      ),
  )
})

const pathOf = (request) => new URL(request.url).pathname

/**
 * Taking over: the other versions' caches go, but first a file that one of them kept (a worker
 * before §46 kept them in its own cache) moves to the shared one. Then the shared one drops what
 * neither this build nor the last has (§50: the last one's FILES, from its RECORD; a tab of it may
 * still be open). When the last one left no record (a worker before §50), nothing is dropped this time
 */
async function settle() {
  const wanted = new Set(FILES)
  let known = true
  const others = []
  for (const key of await caches.keys()) {
    if (!key.startsWith(PREFIX) || key === CACHE || key === ASSETS) continue
    const old = await caches.open(key)
    others.push([key, old])
    const record = await old.match(RECORD)
    if (record) for (const path of await record.json()) wanted.add(path)
    else known = false
  }
  const assets = await caches.open(ASSETS)
  for (const [key, old] of others) {
    for (const request of await old.keys()) {
      if (!wanted.has(pathOf(request)) || (await assets.match(request))) continue
      const response = await old.match(request)
      if (response) await assets.put(request, response)
    }
    await caches.delete(key)
  }
  if (!known) return
  for (const request of await assets.keys()) {
    if (!wanted.has(pathOf(request))) await assets.delete(request)
  }
}

self.addEventListener('activate', (event) => {
  event.waitUntil(settle().then(() => self.clients.claim()))
})

// From the page: when its person asked for the new version, or (§50) when the page is this build.
// And its question of which build this is, answered on the port it sent
self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') self.skipWaiting()
  else if (event.data?.type === 'version') event.ports?.[0]?.postMessage(VERSION)
})

/** A file of the build's, as the server gave it: never an error, never a page in its place */
function keepable(response) {
  if (!response.ok || response.type !== 'basic') return false
  const type = response.headers.get('content-type') ?? ''
  return !type.startsWith('text/html')
}

async function fromCacheFirst(request) {
  const cache = await caches.open(ASSETS)
  const kept = await cache.match(request)
  if (kept) return kept
  const response = await fetch(request)
  if (keepable(response)) await cache.put(request, response.clone())
  return response
}

async function fromNetworkFirst(request) {
  try {
    return await fetch(request)
  } catch (error) {
    const kept = await caches.match(request, { ignoreSearch: true })
    if (kept) return kept
    throw error
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/ws/')) return
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(() => caches.match(OFFLINE).then((page) => page ?? Response.error())),
    )
  } else if (url.pathname.startsWith('/assets/') && !request.headers.has('range')) {
    event.respondWith(fromCacheFirst(request))
  } else if (STATIC.includes(url.pathname)) {
    event.respondWith(fromNetworkFirst(request))
  }
})
