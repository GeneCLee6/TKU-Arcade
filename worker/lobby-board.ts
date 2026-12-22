import {
  LOBBY_HEARTBEAT_MS,
  LOBBY_MAX_ROOMS,
  LOBBY_TTL_MS,
  type RoomListing,
} from '../shared/protocol.ts'

/** The one LobbyDO's name (`idFromName`) */
export const LOBBY_NAME = 'lobby'

/** What a room last told the lobby: `key` is the listing as JSON, `at` is when */
export type LobbyReport = { id: string; key: string; at: number }

/** Should a room with `listing` (null: not listed) tell the lobby now? */
export function lobbyReportDue(
  reported: LobbyReport | null,
  listing: RoomListing | null,
  now: number,
): boolean {
  if (listing === null) return reported !== null
  return (
    reported === null ||
    reported.key !== JSON.stringify(listing) ||
    now - reported.at >= LOBBY_HEARTBEAT_MS
  )
}

/**
 * One listed room, with when the room was last heard from. `seq` (2026-12-22): the room's report
 * number, rising for each report the room sends (`nextLobbySeq`); absent for reports from before it
 */
export type LobbyEntry = { listing: RoomListing; heardAt: number; seq?: number }

/**
 * The next report number of a room whose last one was `last` (0: none yet). Rises by at least one
 * and never falls behind the clock, so a room that lost its stored number still counts up from
 * where it was (it reported at most a few per millisecond)
 */
export function nextLobbySeq(last: number, now: number): number {
  return Math.max(last + 1, now)
}

export type LobbyBoardDeps = {
  storage: {
    save(entry: LobbyEntry): void
    drop(id: string): void
  }
  now(): number
  /**
   * 2026-11-23 (the pushed list, worker/lobby-feed.ts): an entry was added, replaced (`before` its
   * old listing) or removed (`after` null). Also for a replacement with the same listing (a room's
   * heartbeat): the feed decides what is worth sending
   */
  changed?(before: RoomListing | null, after: RoomListing | null): void
}

/**
 * The public room list, without Cloudflare (worker/lobby.ts is the glue). Rooms come and go by their
 * own reports (`RoomDO.syncLobby`); one that stops reporting, whose removal got lost or whose object
 * failed, drops off after LOBBY_TTL_MS.
 */
export class LobbyBoard {
  private readonly entries = new Map<string, LobbyEntry>()
  /**
   * 2026-12-22: rooms taken off the list, with the report number that did it, for LOBBY_TTL_MS. A
   * room's reports go out without waiting and may arrive out of order (docs/NETWORK.md §8): a report
   * older than the removal must not put the room back. In memory: reports travel for milliseconds
   */
  private readonly removed = new Map<string, { seq: number; at: number }>()
  private readonly deps: LobbyBoardDeps

  constructor(deps: LobbyBoardDeps) {
    this.deps = deps
  }

  restore(entries: Iterable<LobbyEntry>): void {
    this.entries.clear()
    for (const entry of entries) this.entries.set(entry.listing.id, entry)
  }

  /**
   * What room `id` looks like now (null: not listed). `seq` is the report's number: a report older
   * than the last one taken from that room arrived late and is dropped. Without one (a room running
   * the code from before) the report is taken as it comes
   */
  report(id: string, listing: RoomListing | null, seq?: number): void {
    const now = this.deps.now()
    this.forgetRemoved(now)
    const current = this.entries.get(id)
    if (seq !== undefined) {
      const known = current?.seq ?? this.removed.get(id)?.seq
      if (known !== undefined && seq < known) return
    }
    const before = current?.listing ?? null
    if (listing === null) {
      if (seq !== undefined) this.removed.set(id, { seq, at: now })
      if (this.entries.delete(id)) {
        this.deps.storage.drop(id)
        this.deps.changed?.(before, null)
      }
      return
    }
    this.removed.delete(id)
    if (!current && this.entries.size >= LOBBY_MAX_ROOMS) return
    const entry: LobbyEntry = seq === undefined ? { listing, heardAt: now } : { listing, heardAt: now, seq }
    this.entries.set(id, entry)
    this.deps.storage.save(entry)
    this.deps.changed?.(before, listing)
  }

  /**
   * Every room listed, newest first (at most LOBBY_MAX_ROOMS). Ignores rooms past their time even if
   * the alarm has not removed them yet. What a caller is shown of them is worker/lobby-list.ts
   */
  list(): RoomListing[] {
    const oldest = this.deps.now() - LOBBY_TTL_MS
    return [...this.entries.values()]
      .filter((entry) => entry.heardAt > oldest)
      .map((entry) => entry.listing)
      .sort((a, b) => b.createdAt - a.createdAt)
  }

  private forgetRemoved(now: number): void {
    const oldest = now - LOBBY_TTL_MS
    for (const [id, gone] of this.removed) if (gone.at <= oldest) this.removed.delete(id)
  }

  sweep(): void {
    this.forgetRemoved(this.deps.now())
    const oldest = this.deps.now() - LOBBY_TTL_MS
    for (const [id, entry] of [...this.entries]) {
      if (entry.heardAt <= oldest) {
        this.entries.delete(id)
        this.deps.storage.drop(id)
        this.deps.changed?.(entry.listing, null)
      }
    }
  }

  /** When the next room runs out of time; null for no alarm */
  nextAlarm(): number | null {
    if (this.entries.size === 0) return null
    return Math.min(...[...this.entries.values()].map((entry) => entry.heardAt)) + LOBBY_TTL_MS
  }
}
