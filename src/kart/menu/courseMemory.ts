// 2027-01-01: the track last chosen on /kart's main menu, kept for the tab's session (sessionStorage),
// not in the address. `?track=` in the address is a link's (a shared one, the leaderboard's), and a
// page opened with it drives at once without the menu (SpikePage's deepLinked): a choice made on the
// menu written there made a reload skip the menu. Kept here, a reload comes back to the menu with the
// track still chosen. Without storage (blocked), only for as long as the page is open
const KEY = 'tku-arcade.kart.menuTrack'

/** The track chosen on the menu this session, if any */
export function rememberedTrack(): string | null {
  try {
    return window.sessionStorage.getItem(KEY)
  } catch {
    return null
  }
}

/** Keeps the menu's choice (null: the default again, as for the custom track of a link) */
export function rememberTrack(track: string | null): void {
  try {
    if (track === null) window.sessionStorage.removeItem(KEY)
    else window.sessionStorage.setItem(KEY, track)
  } catch {
    // Not kept: the choice still holds while the page is open
  }
}

/** The address once a track is chosen on the menu: whatever link's `?track=` it had, gone */
export function addressAfterChoice(href: string): URL {
  const url = new URL(href)
  url.searchParams.delete('track')
  return url
}
