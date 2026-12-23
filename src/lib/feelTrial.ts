// 2026-12-23 (docs/KART-PERF.md §68): the owner's kart trial `?feel=snappy`, kept for the tab's
// session. Read by each race as it starts (src/kart/snappyPose.ts; /kart's screens keep the address's
// other parameters), and taken from the address as the room's chunk comes in (RoomPage.tsx; the lobby
// fetches it when idle), before the router leaves the address. Not in the first load: its budget is full

const FEEL_KEY = 'tku-arcade.kart.feel'

/**
 * Whether the trial is on: `?feel=snappy` turns it on for the rest of the tab's session (kept in
 * sessionStorage, since the address loses it on the next page), `?feel=off` (or any other value)
 * turns it off again; no parameter leaves it as it was
 */
export function snappyFeel(search: string = typeof location === 'undefined' ? '' : location.search): boolean {
  const asked = new URLSearchParams(search).get('feel')
  try {
    if (asked === 'snappy') window.sessionStorage.setItem(FEEL_KEY, 'snappy')
    else if (asked !== null) window.sessionStorage.removeItem(FEEL_KEY)
    return window.sessionStorage.getItem(FEEL_KEY) === 'snappy'
  } catch {
    // No storage (blocked): only while the address says so
    return asked === 'snappy'
  }
}
