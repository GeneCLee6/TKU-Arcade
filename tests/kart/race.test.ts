import { describe, expect, it } from 'vitest'
import { INITIAL_KART } from '../../shared/kart/physics.ts'
import type { KartFrame } from '../../shared/kart/net.ts'
import {
  bumpKart,
  CATCH_UP_REACH,
  gatesPassed,
  gridSpot,
  judgeFrame,
  lapsDone,
  MAX_RACERS,
  raceProgress,
  RESYNC_AFTER_MS,
  SPEED_CAP,
  startTracking,
  type JudgeContext,
  type Tracked,
} from '../../shared/kart/race.ts'
import { ALL_RACE_TRACK_IDS, RACE_TRACK_IDS } from '../../shared/kart/tracks/list.ts'
import { raceTrack } from '../../shared/kart/tracks/registry.ts'
import { KART_RADIUS } from '../../shared/kart/walls.ts'
import { driveFrames } from './raceDriver.ts'

const track = raceTrack('riverside')!
const GO = 100_000
const count = track.gates.length

const context = (laps = 0, now = GO + 600_000, slot = 0): JudgeContext => ({
  track,
  slot,
  now,
  goAt: GO,
  laps,
})

/** Drives `frames` frames from the grid through the judge, the server's clock in step with the ticks */
function drive(frames: number, slot = 0) {
  let tracked: Tracked = startTracking(track, slot)
  const laps: number[] = []
  const source = driveFrames(track, slot)
  for (let i = 0; i < frames; i++) {
    const frame = source.next().value as KartFrame
    const now = GO + (frame.tick / 60) * 1000
    const verdict = judgeFrame(tracked, frame, context(laps.length, now, slot))
    expect(verdict.kind).toBe('taken')
    tracked = verdict.tracked
    if (verdict.kind === 'taken' && verdict.lapAt !== null) laps.push(verdict.lapAt)
  }
  return { tracked, laps }
}

const middle = (gate: (typeof track.gates)[number]) => ({
  x: (gate.ax + gate.bx) / 2,
  z: (gate.az + gate.bz) / 2,
})

describe('the race registry', () => {
  it('has every track it lists, and they all parse', () => {
    for (const id of RACE_TRACK_IDS) expect(raceTrack(id)?.id).toBe(id)
    expect(raceTrack('nope')).toBeNull()
    expect(raceTrack('__proto__')).toBeNull()
  })
})

describe('the grid (e9-t07)', () => {
  it.each(RACE_TRACK_IDS)('%s seats eight, none on top of another', (id) => {
    const one = raceTrack(id)!
    const spots = Array.from({ length: MAX_RACERS }, (_, slot) => gridSpot(one, slot))
    for (let a = 0; a < spots.length; a++) {
      for (let b = a + 1; b < spots.length; b++) {
        const gap = Math.hypot(spots[a]!.x - spots[b]!.x, spots[a]!.z - spots[b]!.z)
        expect(gap, `${a} and ${b}`).toBeGreaterThan(KART_RADIUS * 2)
      }
    }
    expect(spots.slice(0, one.grid.length)).toEqual(one.grid)
  })
})

describe('how far round', () => {
  it('counts gates from the first crossing of the line', () => {
    expect(gatesPassed(0, 0, 10)).toBe(0)
    expect(gatesPassed(1, 1, 10)).toBe(1)
    expect(gatesPassed(1, 0, 10)).toBe(10)
    expect(gatesPassed(2, 1, 10)).toBe(11)
    expect(lapsDone(0)).toBe(0)
    expect(lapsDone(3)).toBe(2)
  })

  it('grows as a kart closes on the next gate', () => {
    const near = middle(track.gates[3]!)
    const far = middle(track.gates[2]!)
    const closer = raceProgress(track, 1, 3, near.x, near.z)
    const further = raceProgress(track, 1, 3, far.x, far.z)
    expect(closer).toBeGreaterThan(further)
    expect(Math.floor(closer)).toBe(3)
  })
})

describe('judging frames on the server (e9-t02)', () => {
  it('counts laps from the gates passed in order', () => {
    // A lap is about 2.5 km; at 50 m/s three laps and the run-up fit in 4 000 frames
    const { tracked, laps } = drive(4000)
    expect(laps.length).toBeGreaterThanOrEqual(3)
    expect(lapsDone(tracked.crossings)).toBe(laps.length)
    for (let i = 1; i < laps.length; i++) expect(laps[i]).toBeGreaterThan(laps[i - 1]!)
    expect((laps[1]! - laps[0]!) / 1000).toBeGreaterThan(30)
  })

  it('refuses a kart faster than any boost', () => {
    const frame = driveFrames(track, 0).next().value as KartFrame
    const verdict = judgeFrame(
      startTracking(track, 0),
      { ...frame, vx: SPEED_CAP + 1, vz: 0 },
      context(),
    )
    expect(verdict).toMatchObject({ kind: 'refused', why: 'speed' })
  })

  it('refuses a tick ahead of the clock', () => {
    const frame = driveFrames(track, 0).next().value as KartFrame
    const ahead = judgeFrame(
      startTracking(track, 0),
      { ...frame, tick: 600 },
      context(0, GO + 1000),
    )
    expect(ahead).toMatchObject({ kind: 'refused', why: 'tick' })
    // Before GO is set, nothing past zero
    const early = judgeFrame(
      startTracking(track, 0),
      { ...frame, tick: 120 },
      { ...context(), goAt: null },
    )
    expect(early).toMatchObject({ kind: 'refused', why: 'tick' })
  })

  it('refuses a jump that is not a reset, and a reset that lands nowhere', () => {
    const { tracked } = drive(100)
    const last = tracked.last!
    const now = GO + ((last.tick + 3) / 60) * 1000
    const jump = { ...last, tick: last.tick + 3, x: last.x + 500 }
    expect(judgeFrame(tracked, jump, context(0, now))).toMatchObject({
      kind: 'refused',
      why: 'jump',
    })
    const nowhere = { ...jump, reset: true }
    expect(judgeFrame(tracked, nowhere, context(0, now))).toMatchObject({
      kind: 'refused',
      why: 'reset',
    })
    const respawn = track.respawns[1]!
    const reset = { ...jump, reset: true, x: respawn.x, z: respawn.z }
    expect(judgeFrame(tracked, reset, context(0, now)).kind).toBe('taken')
  })

  it('takes a kart where it is after a second of refusals, counting no gates on the way', () => {
    const { tracked } = drive(100)
    const last = tracked.last!
    const now = GO + ((last.tick + 3) / 60) * 1000
    const far = { ...last, tick: last.tick + 3, x: last.x + 300 }
    const refused = judgeFrame(tracked, far, context(0, now))
    expect(refused.kind).toBe('refused')
    const later = { ...far, tick: far.tick + 60 }
    const taken = judgeFrame(refused.tracked, later, context(0, now + RESYNC_AFTER_MS))
    expect(taken.kind).toBe('taken')
    expect(taken.tracked.nextGate).toBe(tracked.nextGate)
  })

  it('refuses frames older than the last', () => {
    const { tracked } = drive(10)
    const old = { ...tracked.last!, tick: tracked.last!.tick - 6 }
    expect(judgeFrame(tracked, old, context())).toMatchObject({ kind: 'refused', why: 'old' })
  })

  it('believes the kart one gate ahead when it is right past that gate, but not two ahead', () => {
    const { tracked } = drive(200)
    const next = tracked.nextGate
    // Standing right past the gate the server waits for (a lost frame hid the crossing)
    const at = middle(track.gates[next]!)
    const here = { ...tracked.last!, x: at.x, z: at.z }
    const missed: Tracked = { ...tracked, last: here }
    const claim = {
      ...here,
      tick: here.tick + 3,
      crossings: tracked.crossings,
      nextGate: (next + 1) % count,
    }
    expect(judgeFrame(missed, claim, context()).tracked.nextGate).toBe((next + 1) % count)
    const twoAhead = { ...claim, nextGate: (next + 2) % count }
    expect(judgeFrame(missed, twoAhead, context()).tracked.nextGate).toBe(next)
    // Far from that gate, not even one
    const elsewhere = middle(track.gates[(next + 5) % count]!)
    const far: Tracked = { ...tracked, last: { ...here, x: elsewhere.x, z: elsewhere.z } }
    const farClaim = { ...claim, x: elsewhere.x, z: elsewhere.z }
    expect(judgeFrame(far, farClaim, context()).tracked.nextGate).toBe(next)
  })

  // 2026-12-23: the room's server restarted mid-race: its count of this kart starts again from
  // nothing. The kart's own count is taken once a frame of it is near the gate it says it passed,
  // not only on its first frame; within the laps the game has, or one more just over the line, and
  // that only once the room knows it forgot (`restored`)
  it('catches up with a kart it forgot, from a later frame near the gate it passed', () => {
    const { tracked: known } = drive(400)
    const laps = lapsDone(known.crossings)
    const forgotten = startTracking(track, 0)
    // First frame after: far from the last gate passed (the gate 5 on from the next one)
    const far = middle(track.gates[(known.nextGate + 5) % count]!)
    const claim = { ...known.last!, tick: known.last!.tick + 3, x: far.x, z: far.z, crossings: known.crossings, nextGate: known.nextGate }
    const first = judgeFrame(forgotten, claim, context(laps))
    expect(first.tracked.nextGate).toBe(0)
    // Then right past a gate, saying so: taken, though it is not the first frame
    const gate = (known.nextGate + 6) % count
    const at = middle(track.gates[gate]!)
    // (seconds on, driven there)
    const near = { ...claim, tick: claim.tick + 600, x: at.x, z: at.z, nextGate: (gate + 1) % count }
    const caught = judgeFrame(first.tracked, near, context(laps))
    expect(caught.tracked.nextGate).toBe((gate + 1) % count)
    expect(caught.tracked.crossings).toBe(known.crossings)
    expect(caught.kind === 'taken' && caught.lapAt).toBe(null)
    // In step now: a claim two gates on is not believed
    const on = middle(track.gates[(gate + 2) % count]!)
    const skip = { ...near, tick: near.tick + 600, x: on.x, z: on.z, nextGate: (gate + 3) % count }
    expect(judgeFrame(caught.tracked, skip, context(laps)).tracked.nextGate).toBe((gate + 1) % count)
    // Nor more laps than the game has
    const more = { ...near, crossings: known.crossings + 1 }
    expect(judgeFrame(first.tracked, more, context(laps)).tracked.nextGate).toBe(0)
  })

  it('counts the lap of a kart it forgot that went over the line meanwhile, only once it knows it forgot', () => {
    const { tracked: known } = drive(400)
    const laps = lapsDone(known.crossings)
    const line = middle(track.gates[0]!)
    const over = { ...known.last!, tick: known.last!.tick + 3, x: line.x, z: line.z, crossings: known.crossings + 1, nextGate: 1 }
    const restored = judgeFrame(startTracking(track, 0), over, { ...context(laps), restored: true })
    expect(restored.tracked.crossings).toBe(known.crossings + 1)
    expect(restored.kind === 'taken' && restored.lapAt).toBe(Math.round((over.tick / 60) * 1000))
    // At the start (nothing forgotten), a kart on the line saying it has done a lap is not believed
    const start = judgeFrame(startTracking(track, 0), over, context(laps))
    expect(start.kind === 'taken' && start.lapAt).toBe(null)
    expect(start.tracked.crossings).not.toBe(known.crossings + 1)
  })

  // 2026-12-22: after a restart the server counts again from nothing, waiting for the line. Its own
  // count reaching the line first must not end the catching up (the laps would then be off for the
  // rest of the race), and a kart heard again well past the line, or past gate 1, still gets the lap
  // it finished while the room was down
  describe('after a restart, with the kart driving on meanwhile', () => {
    type Sent = { frame: KartFrame; now: number; lapAt: number | null }
    const on = (t: typeof track, laps: number, now: number): JudgeContext => ({ track: t, slot: 0, now, goAt: GO, laps })
    /** What the kart sends, with its own count (a judge that forgot nothing), and the laps it made */
    function driven(t: typeof track, frames: number): Sent[] {
      let own: Tracked = startTracking(t, 0)
      let laps = 0
      const source = driveFrames(t, 0)
      const sent: Sent[] = []
      for (let i = 0; i < frames; i++) {
        const frame = source.next().value as KartFrame
        const now = GO + (frame.tick / 60) * 1000
        const verdict = judgeFrame(own, frame, on(t, laps, now))
        own = verdict.tracked
        const lapAt = verdict.kind === 'taken' ? verdict.lapAt : null
        if (lapAt !== null) laps++
        sent.push({ frame: { ...frame, crossings: own.crossings, nextGate: own.nextGate }, now, lapAt })
      }
      return sent
    }
    /** The room restarts before frame `from` and hears the kart again from frame `back` on */
    function replay(t: typeof track, sent: Sent[], from: number, back: number) {
      const laps = sent.slice(0, from).filter((one) => one.lapAt !== null).map((one) => one.lapAt!)
      let tracked = startTracking(t, 0)
      for (const one of sent.slice(back)) {
        const verdict = judgeFrame(tracked, one.frame, {
          ...on(t, laps.length, one.now),
          restored: true,
          lastLapAt: laps.at(-1) ?? 0,
        })
        tracked = verdict.tracked
        if (verdict.kind === 'taken' && verdict.lapAt !== null) laps.push(...(verdict.missedLaps ?? []), verdict.lapAt)
      }
      return { laps, tracked }
    }
    const lapsOf = (sent: Sent[]) => sent.filter((one) => one.lapAt !== null).map((one) => one.lapAt!)
    /** The frame that finished the second lap */
    const secondLap = (sent: Sent[]) =>
      sent.findIndex((one, i) => one.lapAt !== null && sent.slice(0, i).some((two) => two.lapAt !== null))
    const roadLength = (t: typeof track) =>
      t.road.reduce((sum, point, i) => {
        const next = t.road[(i + 1) % t.road.length]!
        return sum + Math.hypot(next.x - point.x, next.z - point.z)
      }, 0)

    it('takes the lap finished while it was down, from a kart heard again well past the line', () => {
      const sent = driven(track, Math.ceil(roadLength(track) / 2.5) * 5)
      const all = lapsOf(sent)
      const second = secondLap(sent)
      const line = middle(track.gates[0]!)
      expect(second).toBeGreaterThan(0)
      // Down from 10 frames before the line until well past it (and past gate 1)
      let back = second + 1
      while (Math.hypot(sent[back]!.frame.x - line.x, sent[back]!.frame.z - line.z) <= CATCH_UP_REACH * 1.5) back++
      while (sent[back]!.frame.nextGate < 2) back++
      const { laps, tracked } = replay(track, sent, second - 10, back)
      const last = sent.at(-1)!.frame
      expect(laps).toHaveLength(all.length)
      expect([tracked.crossings, tracked.nextGate]).toEqual([last.crossings, last.nextGate])
      // Every lap after the one it was down for, to the moment
      expect(laps.slice(2)).toEqual(all.slice(2))
    })

    // 2026-12-22: down long enough (or a short enough track) for more than one lap meanwhile
    it('takes every lap finished while it was down, three of them, spread no closer than they could be', () => {
      const sent = driven(track, Math.ceil(roadLength(track) / 2.5) * 7)
      const all = lapsOf(sent)
      const ends = sent.flatMap((one, i) => (one.lapAt !== null ? [i] : []))
      expect(ends.length).toBeGreaterThanOrEqual(6)
      // Down from just before the 2nd lap's end until after the 4th's: three laps it does not hear
      const { laps, tracked } = replay(track, sent, ends[1]! - 5, ends[3]! + 30)
      const last = sent.at(-1)!.frame
      expect(laps).toHaveLength(all.length)
      expect([tracked.crossings, tracked.nextGate]).toEqual([last.crossings, last.nextGate])
      // The laps after, to the moment; the missed ones in order, after the last known
      expect(laps.slice(5)).toEqual(all.slice(5))
      for (let i = 1; i < laps.length; i++) expect(laps[i]!).toBeGreaterThan(laps[i - 1]!)
      expect(laps[1]!).toBeGreaterThan(all[0]!)
    })

    // 2026-12-22: no more laps than fit since the game's last, at the fastest a lap can go
    it('does not take laps claimed after a restart that the kart could not have driven', () => {
      const sent = driven(track, Math.ceil(roadLength(track) / 2.5) * 3)
      const ends = sent.flatMap((one, i) => (one.lapAt !== null ? [i] : []))
      // Heard again right after the game counted lap 1, saying it has done three more
      const at = sent[ends[0]! + 20]!
      const lastLapAt = at.now - GO - 1500
      const near = { ...at.frame, crossings: at.frame.crossings + 3 }
      const verdict = judgeFrame(startTracking(track, 0), near, {
        ...on(track, 1, at.now),
        restored: true,
        lastLapAt,
      })
      expect(verdict.tracked.crossings).toBe(0)
      expect(verdict.kind === 'taken' && verdict.lapAt).toBe(null)
      // Nor one more, a second and a half after the last: no lap is that quick
      const one = judgeFrame(startTracking(track, 0), { ...at.frame, crossings: at.frame.crossings + 1 }, {
        ...on(track, 1, at.now),
        restored: true,
        lastLapAt,
      })
      expect(one.tracked.crossings).toBe(0)
    })

    it('is not put out of step by its own count reaching the line first', () => {
      // Every real track has its last gate within 60 m of the line; this one has the last few taken
      // out, so the last stretch is out of reach of the gate before it
      const keep = (_: unknown, i: number) => i < track.gates.length - 4
      const sparse = { ...track, gates: track.gates.filter(keep), respawns: track.respawns.filter(keep) }
      const n = sparse.gates.length
      const sent = driven(sparse, Math.ceil(roadLength(sparse) / 2.5) * 5)
      const all = lapsOf(sent)
      const second = secondLap(sent)
      const lastGate = middle(sparse.gates[n - 1]!)
      const line = middle(sparse.gates[0]!)
      expect(Math.hypot(lastGate.x - line.x, lastGate.z - line.z)).toBeGreaterThan(CATCH_UP_REACH * 2)
      // Heard again on the last stretch, out of reach of the last gate and of the line
      let from = second - 1
      const far = (i: number) =>
        Math.hypot(sent[i]!.frame.x - lastGate.x, sent[i]!.frame.z - lastGate.z) > CATCH_UP_REACH &&
        Math.hypot(sent[i]!.frame.x - line.x, sent[i]!.frame.z - line.z) > CATCH_UP_REACH
      while (!far(from)) from--
      expect(sent[from]!.frame.nextGate).toBe(0)
      expect(from).toBeGreaterThan(sent.findIndex((one) => one.lapAt !== null))
      const { laps, tracked } = replay(sparse, sent, from, from)
      const last = sent.at(-1)!.frame
      expect(laps).toEqual(all)
      expect([tracked.crossings, tracked.nextGate]).toEqual([last.crossings, last.nextGate])
    })
  })

  // 2026-12-22: the kart's own count is believed only over the gate's line, not up to 60 m short of it
  // (a lap's worth of seconds to a changed client), and in a race the room did not forget only as far
  // as the kart could have driven since GO
  describe('what a changed client cannot claim', () => {
    /** The kart's frames with its own count (a judge that missed nothing), on `t` */
    function honest(t: typeof track, frames: number) {
      let own: Tracked = startTracking(t, 0)
      const source = driveFrames(t, 0)
      const out: { frame: KartFrame; now: number; before: Tracked; after: Tracked }[] = []
      let laps = 0
      for (let i = 0; i < frames; i++) {
        const frame = source.next().value as KartFrame
        const now = GO + (frame.tick / 60) * 1000
        const verdict = judgeFrame(own, frame, { track: t, slot: 0, now, goAt: GO, laps })
        if (verdict.kind === 'taken' && verdict.lapAt !== null) laps++
        out.push({ frame: { ...frame, crossings: verdict.tracked.crossings, nextGate: verdict.tracked.nextGate }, now, before: own, after: verdict.tracked })
        own = verdict.tracked
      }
      return out
    }
    const passed = (t: typeof track, one: Tracked) => gatesPassed(one.crossings, one.nextGate, t.gates.length)

    it('still believes an honest kart one gate ahead, right over the gate, on every track both ways', () => {
      for (const id of ALL_RACE_TRACK_IDS) {
        const t = raceTrack(id)!
        const frames = honest(t, 900)
        let checked = 0
        frames.forEach(({ before }, i) => {
          if (passed(t, frames[i]!.after) !== passed(t, before) + 1) return
          // Every frame from the crossing to CATCH_UP_REACH on, as if the frame that crossed was lost
          const gate = middle(t.gates[before.nextGate]!)
          for (let j = i; j < frames.length; j++) {
            const { frame, now, after } = frames[j]!
            if (passed(t, after) !== passed(t, before) + 1) break
            if (Math.hypot(frame.x - gate.x, frame.z - gate.z) > CATCH_UP_REACH) break
            const missed: Tracked = { ...before, last: { ...frame, tick: frame.tick - 3 }, lastAt: now - 50 }
            const verdict = judgeFrame(missed, frame, { track: t, slot: 0, now, goAt: GO, laps: lapsDone(before.crossings) })
            // The driver goes through moving obstacles, which a kart cannot: not a claim to judge
            if (verdict.kind === 'refused') continue
            expect([id, j, verdict.tracked.crossings, verdict.tracked.nextGate]).toEqual([id, j, after.crossings, after.nextGate])
            checked++
          }
        })
        expect(checked).toBeGreaterThan(50)
      }
    })

    it('does not believe a gate claimed from short of it, the line or any other', () => {
      const frames = honest(track, 1200)
      let checked = 0
      for (const { frame, now, after } of frames) {
        if (after.crossings < 1) continue
        const gate = middle(track.gates[after.nextGate]!)
        const away = Math.hypot(frame.x - gate.x, frame.z - gate.z)
        // Still to reach the gate it waits for, 10 to 55 m off: within the old 60 m
        if (away < 10 || away > 55) continue
        const next = (after.nextGate + 1) % count
        const claim = { ...frame, tick: frame.tick + 3, crossings: after.crossings + (after.nextGate === 0 ? 1 : 0), nextGate: next }
        const verdict = judgeFrame(after, claim, { track, slot: 0, now: now + 50, goAt: GO, laps: lapsDone(after.crossings) })
        expect([verdict.tracked.crossings, verdict.tracked.nextGate]).toEqual([after.crossings, after.nextGate])
        expect(verdict.kind === 'taken' && verdict.lapAt).toBe(null)
        checked++
      }
      expect(checked).toBeGreaterThan(100)
    })

    it('does not believe a lap claimed a second after GO from beside the last gate', () => {
      const lastGate = middle(track.gates[count - 1]!)
      const line = middle(track.gates[0]!)
      const spot = { x: (lastGate.x + line.x) / 2, z: (lastGate.z + line.z) / 2 }
      const first = { ...driveFrames(track, 0).next().value as KartFrame, tick: 60, ...spot, crossings: 1, nextGate: 0 }
      const verdict = judgeFrame(startTracking(track, 0), first, { track, slot: 0, now: GO + 1000, goAt: GO, laps: 0 })
      expect([verdict.tracked.crossings, verdict.tracked.nextGate]).toEqual([0, 0])
    })

    it('still picks up the count of a kart first heard seconds after GO, on every track both ways', () => {
      for (const id of ALL_RACE_TRACK_IDS) {
        const t = raceTrack(id)!
        const frames = honest(t, 200)
        // Its first 6 seconds lost on the way: caught up with near the next gate it passes
        expect(passed(t, frames[120]!.after)).toBeGreaterThan(1)
        let tracked = startTracking(t, 0)
        for (const { frame, now } of frames.slice(120)) {
          tracked = judgeFrame(tracked, frame, { track: t, slot: 0, now, goAt: GO, laps: 0 }).tracked
        }
        const last = frames.at(-1)!.after
        expect([id, tracked.crossings, tracked.nextGate]).toEqual([id, last.crossings, last.nextGate])
      }
    })
  })

  it('undoes a gate driven back over', () => {
    const { tracked } = drive(200)
    const before = gatesPassed(tracked.crossings, tracked.nextGate, count)
    const behind = track.gates[(tracked.nextGate - 1 + count) % count]!
    const at = middle(behind)
    // Across the gate's line against the way it is passed: a to b is the driver's left to right
    const ux = behind.bx - behind.ax
    const uz = behind.bz - behind.az
    const length = Math.hypot(ux, uz)
    // The road's forward direction is the gate's line turned a quarter: (uz, -ux) / length
    const fx = uz / length
    const fz = -ux / length
    const ahead = { x: at.x + fx * 2, z: at.z + fz * 2 }
    const back = { x: at.x - fx * 2, z: at.z - fz * 2 }
    const last = { ...tracked.last!, ...ahead }
    const frame = { ...last, tick: last.tick + 3, ...back }
    const stepped = judgeFrame({ ...tracked, last }, frame, context())
    expect(stepped.kind).toBe('taken')
    expect(gatesPassed(stepped.tracked.crossings, stepped.tracked.nextGate, count)).toBe(before - 1)
  })
})

describe('karts bumping (e9-t09)', () => {
  it('pushes this kart out of another and takes the speed into it', () => {
    const kart = { ...INITIAL_KART, x: 0, z: 0, vx: 20, vz: 0 }
    const { kart: pushed, hit } = bumpKart(kart, [{ x: 1.5, z: 0, vx: 0, vz: 0 }])
    expect(pushed.x).toBeLessThan(0)
    expect(pushed.vx).toBeLessThan(20)
    expect(hit).toBe(20)
  })

  it('leaves a kart alone when nobody is near', () => {
    const kart = { ...INITIAL_KART, vx: 20 }
    const result = bumpKart(kart, [{ x: 10, z: 0, vx: 0, vz: 0 }])
    expect(result.kart).toBe(kart)
    expect(result.hit).toBe(0)
  })
})
