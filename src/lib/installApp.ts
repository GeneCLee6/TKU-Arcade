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
    // 2026-12-30: the chunk not fetched (offline, a deploy in between): tried again when the page is
    // next shown or hidden, not left as an error for the error report
    const start = (): void =>
      void import('./workerUpdate.ts').then(
        ({ registerWorker }) => registerWorker(),
        () => document.addEventListener('visibilitychange', start, { once: true }),
      )
    window.addEventListener('load', start)
  }
}

// ── A new version (2026-11-21) ───────────────────────────────────────────────────────────────
// 2026-12-30: how the worker is registered and a new version offered is in workerUpdate.ts, loaded
// once the page has (it was registered on `load` already): no page's first screen waits for it.
// What it found is kept here, for the hook the app reads at start

/** What workerUpdate.ts found: a new version's worker waiting, or this page left behind (§50) */
export const update: { waiting: ServiceWorker | null; stale: boolean; first: ServiceWorker | null } = {
  waiting: null,
  stale: false,
  // 2026-12-30: the worker in charge when the page started, for workerUpdate.ts to see one that took
  // over before it loaded
  first: globalThis.navigator?.serviceWorker?.controller ?? null,
}

/** workerUpdate.ts: what it found changed */
export function updateChanged(): void {
  changed()
}

/** A new version is ready and this page is still the old one */
export function useUpdateReady(): boolean {
  return useSyncExternalStore(subscribe, () => update.waiting !== null || update.stale, () => false)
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
