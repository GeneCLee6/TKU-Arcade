// 2026-12-04 (shared/protocol.ts 22., docs/KART-NETCODE.md §29): a real-time game's relayed frames,
// merged into one message for a page that asks. On its own, with nothing to import, so the race and
// the room computer karts' worker read it without the rest of the protocol.

/**
 * Relayed frames merged into one message: RELAY_BATCH, then for each frame its relayed length (one
 * byte) and the relayed frame (the seat, then the frame as it came). Not a seat (0 to 63),
 * CLOCK_FRAME (255) nor PROXY_FRAME (254), so the first byte still tells them all apart
 */
export const RELAY_BATCH = 253
/** The socket's query parameter that asks for merged relays */
export const BATCH_PARAM = 'batch'
/**
 * How long the room holds a relayed frame for others to join it. The host's computer karts' frames
 * come in back to back and all make it; 4 ms (tried first) cost 7 ms on the relay's p50 locally
 */
export const RELAY_BATCH_MS = 1

/** `relayed` frames as one message; a single one as it is */
export function batchRelayed(relayed: readonly Uint8Array[]): Uint8Array {
  if (relayed.length === 1) return relayed[0]!
  let size = 1
  for (const one of relayed) size += one.byteLength + 1
  const bytes = new Uint8Array(size)
  bytes[0] = RELAY_BATCH
  let at = 1
  for (const one of relayed) {
    bytes[at] = one.byteLength
    bytes.set(one, at + 1)
    at += one.byteLength + 1
  }
  return bytes
}

/**
 * Each relayed frame in `data`, in order: the frames of a RELAY_BATCH (views, not copies), or
 * `data` itself when it is anything else (a single relayed frame, a clock answer). A cut-off batch
 * gives the frames before the cut
 */
export function eachRelayed(data: Uint8Array, visit: (relayed: Uint8Array) => void): void {
  if (data[0] !== RELAY_BATCH) return visit(data)
  let at = 1
  while (at < data.byteLength) {
    const length = data[at]!
    const end = at + 1 + length
    if (length === 0 || end > data.byteLength) return
    visit(data.subarray(at + 1, end))
    at = end
  }
}
