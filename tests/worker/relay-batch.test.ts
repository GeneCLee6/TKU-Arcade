// 2026-12-04 (shared/protocol.ts 22., docs/KART-NETCODE.md §29): relayed frames merged for a page
// that asks, held for one short window and split again in the same order.
import { describe, expect, it } from 'vitest'
import { batchRelayed, eachRelayed, RELAY_BATCH, RELAY_BATCH_MS } from '../../shared/relayBatch.ts'
import { RelayBatcher } from '../../worker/relay-batch.ts'

const frame = (seat: number, fill: number, length = 33) => {
  const bytes = new Uint8Array(length).fill(fill)
  bytes[0] = seat
  return bytes
}
const split = (data: Uint8Array) => {
  const out: number[][] = []
  eachRelayed(data, (one) => out.push([...one]))
  return out
}

describe('batchRelayed and eachRelayed', () => {
  it('sends a lone frame as it is and splits a batch back in order', () => {
    const one = frame(3, 7)
    expect(batchRelayed([one])).toBe(one)
    expect(split(one)).toEqual([[...one]])
    const parts = [frame(0, 1), frame(5, 2), frame(1, 3, 11)]
    const merged = batchRelayed(parts)
    expect(merged[0]).toBe(RELAY_BATCH)
    expect(merged.byteLength).toBe(1 + 34 + 34 + 12)
    expect(split(merged)).toEqual(parts.map((part) => [...part]))
  })

  it('gives the whole frames of a cut-off batch and nothing past the cut', () => {
    const merged = batchRelayed([frame(0, 1), frame(2, 2)])
    expect(split(merged.subarray(0, merged.byteLength - 5))).toEqual([[...frame(0, 1)]])
    expect(split(new Uint8Array([RELAY_BATCH, 0, 1, 2]))).toEqual([])
  })
})

describe('RelayBatcher', () => {
  function batcher() {
    const sent: [string, Uint8Array][] = []
    const timers: { run: () => void; ms: number }[] = []
    const relay = new RelayBatcher({
      send: (conn, data) => sent.push([conn, data]),
      later: (run, ms) => timers.push({ run, ms }),
    })
    return { relay, sent, timers }
  }

  it('holds the frames of one window, with one timer, and sends each socket one message', () => {
    const { relay, sent, timers } = batcher()
    relay.add('a', frame(1, 1))
    relay.add('b', frame(1, 1))
    relay.add('a', frame(2, 2))
    relay.add('a', frame(3, 3))
    expect(sent).toEqual([])
    expect(timers.map((one) => one.ms)).toEqual([RELAY_BATCH_MS])
    timers[0]!.run()
    expect(sent.map(([conn, data]) => [conn, split(data).map((one) => one[0])])).toEqual([
      ['a', [1, 2, 3]],
      ['b', [1]],
    ])
    expect(sent[1]![1].byteLength).toBe(33)
    // The next frame opens a new window
    relay.add('b', frame(4, 4))
    expect(timers).toHaveLength(2)
  })

  it('lets one socket’s frames go early (before a JSON message) and forgets a closed one’s', () => {
    const { relay, sent, timers } = batcher()
    relay.add('a', frame(1, 1))
    relay.add('b', frame(1, 1))
    relay.flush('a')
    relay.flush('a')
    expect(sent.map(([conn]) => conn)).toEqual(['a'])
    relay.drop('b')
    timers[0]!.run()
    expect(sent.map(([conn]) => conn)).toEqual(['a'])
  })
})
