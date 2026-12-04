// 2026-12-04 (docs/KART-NETCODE.md §29, shared/protocol.ts 22.): the relayed frames for the sockets
// that take them merged. A frame for such a socket waits up to RELAY_BATCH_MS for others to join it;
// then each socket gets what it has as one message (`batchRelayed`). One timer for the whole room:
// the window starts with the first frame held and every socket's go out together at its end.

import { batchRelayed, RELAY_BATCH_MS } from '../shared/relayBatch.ts'

export type RelayBatchDeps = {
  /** Sends one binary message to `conn` (lost if the socket is closing) */
  send(conn: string, data: Uint8Array): void
  /** Runs `flush` once, `ms` from now */
  later(flush: () => void, ms: number): void
}

export class RelayBatcher {
  private readonly held = new Map<string, Uint8Array[]>()
  private waiting = false
  private readonly deps: RelayBatchDeps

  constructor(deps: RelayBatchDeps) {
    this.deps = deps
  }

  /** `relayed` for `conn`, out with whatever else comes for it within the window */
  add(conn: string, relayed: Uint8Array): void {
    const list = this.held.get(conn)
    if (list) list.push(relayed)
    else this.held.set(conn, [relayed])
    if (this.waiting) return
    this.waiting = true
    this.deps.later(() => {
      this.waiting = false
      this.flush()
    }, RELAY_BATCH_MS)
  }

  /** Sends what is held: for `conn` only (before something else goes to it), or for everyone */
  flush(conn?: string): void {
    if (conn !== undefined) {
      const list = this.held.get(conn)
      if (!list) return
      this.held.delete(conn)
      this.deps.send(conn, batchRelayed(list))
      return
    }
    const all = [...this.held]
    this.held.clear()
    for (const [one, list] of all) this.deps.send(one, batchRelayed(list))
  }

  /** Forgets what is held for a socket that closed */
  drop(conn: string): void {
    this.held.delete(conn)
  }
}
