// 2026-11-23 (docs/ARCHITECTURE.md §4.98): the one tiny piece of the room's social layer every room
// screen carries. A name anywhere in a room (NameButton) asks for that member's card through here; the
// lazy layer (SocialLayer.tsx) listens. Bubbles find where a member sits on screen by SOCIAL_MEMBER
// (a name, a seat card) or, where a screen only knows seats (the kart's name tags), SOCIAL_SEAT.

/** Put on the element a member's emotes should float by: its value is the member id */
export const SOCIAL_MEMBER = 'data-social-member'
/** The same by seat, for a screen that knows only seats */
export const SOCIAL_SEAT = 'data-social-seat'

const listeners = new Set<(member: string) => void>()

/** Opens `member`'s card (nothing happens until the room's social layer has loaded) */
export function openPlayerCard(member: string): void {
  for (const listener of listeners) listener(member)
}

export function onOpenPlayerCard(listener: (member: string) => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

// 2026-12-05 (docs/KART-PERF.md §33): a race draws its name tags by WebGL, with no element to find by
// SOCIAL_SEAT: the race says where a seat's tag is instead
const seatAnchors = new Set<(seat: number) => DOMRect | null>()

/** Where a seat's name tag is on the page, asked of each screen that knows; returns the way to stop */
export function addSeatAnchor(find: (seat: number) => DOMRect | null): () => void {
  seatAnchors.add(find)
  return () => seatAnchors.delete(find)
}

/** Where `seat`'s name tag is on the page (a race's own tags), null when nowhere */
export function seatAnchor(seat: number): DOMRect | null {
  for (const find of seatAnchors) {
    const rect = find(seat)
    if (rect) return rect
  }
  return null
}
