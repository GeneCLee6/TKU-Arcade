// The site as an installed app (e7-t09, owner 2026-11-13). Chrome and Edge offer to install it
// through `beforeinstallprompt`, which is caught here as early as possible (main.tsx) so the lobby
// can offer its own button; iPhone's Safari has no such event, only Share → Add to Home Screen, so
// the lobby says how instead. The service worker (scripts/pwa/sw.js, built to /sw.js) keeps the
// build's own files and shows an offline page; a new version waits until this page's person says to
// reload (2026-11-21, docs/ARCHITECTURE.md §4.56).
import { useSyncExternalStore } from 'react'
import { readStored, writeStored } from './storage.ts'

/** Chrome's install event; not in the DOM typings */
interface InstallPromptEvent extends Event {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

let deferred: InstallPromptEvent | null = null
const listeners = new Set<() => void>()
const changed = () => {
  for (const listener of listeners) listener()
}

/** Opened from the home screen (installed), not in a browser tab */
export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false
  const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true
  if (iosStandalone || window.matchMedia?.('(display-mode: standalone)').matches === true) return true
  // 2026-11-22: the manifest asks for full screen first (display_override); a page the browser shows
  // full screen through the Fullscreen API matches it too, so that one does not count
  return window.matchMedia?.('(display-mode: fullscreen)').matches === true && !document.fullscreenElement
}

/** An Android phone in a browser tab: a browser without Chrome's install offer has it in its menu */
export function isAndroidBrowser(): boolean {
  if (typeof navigator === 'undefined') return false
  return /Android/.test(navigator.userAgent) && !isStandalone()
}

const HINT_KEY = 'tku-arcade.installHint'

/** The person closed the lobby's install offer: it stays closed on this device */
export function installHintDismissed(): boolean {
  return readStored(HINT_KEY) === 'dismissed'
}

export function dismissInstallHint(): void {
  writeStored(HINT_KEY, 'dismissed')
}

/** iPhone or iPad in a browser tab, where only Safari's Share menu installs the app */
export function isIosBrowser(): boolean {
  if (typeof navigator === 'undefined') return false
  const ios =
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  return ios && !isStandalone()
}

/** Called once at start-up: keeps Chrome's install offer for the lobby's button, and the worker */
export function startInstallSupport(): void {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    deferred = event as InstallPromptEvent
    changed()
  })
  window.addEventListener('appinstalled', () => {
    deferred = null
    changed()
  })
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => void registerWorker())
  }
}

// ── A new version (2026-11-21) ───────────────────────────────────────────────────────────────

/** How long the page waits between two looks for a new version, when it comes back into view */
const UPDATE_CHECK_MS = 10 * 60_000

/** The new version's worker, installed and waiting for this page to say so; null while there is none */
let waiting: ServiceWorker | null = null
/**
 * 2026-12-29 (docs/BOARD-PERF.md §50): another page of the site let a newer version take over, and
 * this page is still the old one: the same offer to reload, which reloads at once
 */
let stale = false
/** This page asked the new worker to take over, and reloads once it has */
let reloading = false
/** Workers already looked at: the waiting one is seen both at register and by its statechange */
let seen = new WeakSet<ServiceWorker>()

/** How long a worker has to say its version; one that does not (an older one) is a new version */
const VERSION_ANSWER_MS = 3000
/**
 * How long the reload waits for the new worker to take over (§50). The browser may hold it back while
 * the old one is busy with another tab (seen on the preview: until the tabs closed); the page reloads
 * anyway, from the network as always, and the worker takes over when the browser lets it
 */
const TAKE_OVER_MS = 3000

let reloaded = false
function reloadOnce(): void {
  if (reloaded) return
  reloaded = true
  window.location.reload()
}

/** This page's build, as the build wrote it into index.html (scripts/pwa/serviceWorker.ts); null in dev */
export function pageVersion(): string | null {
  return document.querySelector<HTMLMetaElement>('meta[name="sw-version"]')?.content || null
}

/** The worker's build (scripts/pwa/sw.js `VERSION`), or null when it does not say in time */
export function workerVersion(worker: ServiceWorker, timeoutMs = VERSION_ANSWER_MS): Promise<string | null> {
  return new Promise((resolve) => {
    const channel = new MessageChannel()
    const timer = setTimeout(() => {
      channel.port1.close()
      resolve(null)
    }, timeoutMs)
    channel.port1.onmessage = (event: MessageEvent) => {
      clearTimeout(timer)
      channel.port1.close()
      resolve(typeof event.data === 'string' ? event.data : null)
    }
    try {
      worker.postMessage({ type: 'version' }, [channel.port2])
    } catch {
      clearTimeout(timer)
      resolve(null)
    }
  })
}

/**
 * A worker installed and waiting. 2026-12-29 (§50): the same build as this page (a deploy, then this
 * page opened: the page came from the network, already the new version) takes over at once, with no
 * offer and no reload. A newer build than this page is offered as before
 */
async function offerUpdate(worker: ServiceWorker | null): Promise<void> {
  // Only a new version: the first worker a browser installs has nothing to replace
  if (worker === null || navigator.serviceWorker.controller === null || seen.has(worker)) return
  seen.add(worker)
  const page = pageVersion()
  if (page !== null && (await workerVersion(worker)) === page) {
    worker.postMessage('skip-waiting')
    return
  }
  waiting = worker
  changed()
}

/** Exported for its test only; startInstallSupport calls it once the page has loaded */
export async function registerWorker(): Promise<void> {
  const container = navigator.serviceWorker
  let registration: ServiceWorkerRegistration | undefined
  try {
    // Never from the HTTP cache: a new deploy's worker is seen at once
    registration = await container.register('/sw.js', { updateViaCache: 'none' })
  } catch (error) {
    console.warn('service worker', error)
    return
  }
  // 2026-12-23: a browser with service workers blocked (Playwright's `serviceWorkers: 'block'`)
  // resolves with nothing rather than refusing: no worker, so nothing to offer or look after
  if (!registration) return
  // A worker found installing, here or later: looked at once installed. §50: also the one already
  // installing when this page registers (this page's own load found it, before this ran), which
  // would otherwise be seen by nobody until the next load
  const watch = (worker: ServiceWorker | null) => {
    worker?.addEventListener('statechange', () => {
      if (worker.state === 'installed') void offerUpdate(worker)
    })
  }
  void offerUpdate(registration.waiting)
  watch(registration.installing)
  registration.addEventListener('updatefound', () => watch(registration.installing))
  container.addEventListener('controllerchange', () => {
    if (reloading) {
      reloadOnce()
      return
    }
    // §50: taken over without this page asking (another page, of a newer build, let it): this page
    // is the old one when the new worker's build is not its own
    const controller = container.controller
    const page = pageVersion()
    if (controller === null || page === null) return
    void workerVersion(controller).then((version) => {
      if (version === page || stale) return
      stale = true
      changed()
    })
  })
  // A phone keeps the app open for days: look again whenever it comes back into view
  let checked = Date.now()
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || Date.now() - checked < UPDATE_CHECK_MS) return
    checked = Date.now()
    registration.update().catch(() => {
      // Offline, or the server is busy: the next look tries again
    })
  })
}

/** Has the waiting version take over; the page reloads into it (`controllerchange`) */
export function applyUpdate(): void {
  // §50: no worker waiting, or the one offered has already taken over (another page let it): the
  // new version is in charge, a reload is all there is left
  if (waiting === null || stale || waiting.state === 'activating' || waiting.state === 'activated') {
    window.location.reload()
    return
  }
  reloading = true
  waiting.postMessage('skip-waiting')
  setTimeout(reloadOnce, TAKE_OVER_MS)
}

/** Exported for the tests only: forgets what this page knew of the workers */
export function resetUpdateForTests(): void {
  waiting = null
  stale = false
  reloading = false
  reloaded = false
  seen = new WeakSet()
}

/** A new version is ready and this page is still the old one */
export function useUpdateReady(): boolean {
  return useSyncExternalStore(subscribe, () => waiting !== null || stale, () => false)
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** True while the browser offers to install; null otherwise */
export function useInstallOffer(): (() => Promise<void>) | null {
  const offer = useSyncExternalStore(subscribe, () => deferred, () => null)
  if (offer === null) return null
  return async () => {
    await offer.prompt()
    await offer.userChoice
    deferred = null
    changed()
  }
}
