// 2026-12-29 (docs/BOARD-PERF.md §48, owner: "the primary button's sheen stops when nobody is
// there"): the whole site's judgement of quiet, the race room's own (§41, useLobbyQuiet.ts) without
// a room to watch: no key, pointer, touch, wheel or gamepad for 30 s, and the tab not just come back
// to. It is put on <html> as `data-idle`, which a page's CSS can read to stop what only loops for
// the eye. Not `data-quiet`: that is the race room's waiting room's (KartLobby.tsx), whose ancestors
// these are, and which also wakes when someone comes into the room.
import { useEffect } from 'react'
import { useLobbyQuiet } from '../kart/lobby/useLobbyQuiet.ts'

export function useSiteQuiet(): void {
  const { quiet } = useLobbyQuiet('site')
  useEffect(() => {
    const root = document.documentElement
    if (quiet) root.dataset.idle = ''
    else delete root.dataset.idle
    return () => {
      delete root.dataset.idle
    }
  }, [quiet])
}

/**
 * 2026-12-30: the same, as a component App loads after its first screen (lazy): the watch and its
 * inputs (useLobbyQuiet.ts, quietInputs.ts) are out of the entry, which every page waits for. Quiet
 * comes 30 s after the last input either way; it starts counting a moment later
 */
export function SiteQuiet(): null {
  useSiteQuiet()
  return null
}
