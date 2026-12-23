// 2026-12-23 (docs/BOARD-PERF.md §29): what the race room's screen fetches around a race's end. The
// views stand in here: only which are asked for
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { KartRacer, KartView } from '../../shared/games/kart/types.ts'
import type { GameProjection } from '../../shared/games/types.ts'
import type { RoomMember } from '../../shared/protocol.ts'
import type { RoomParts } from '../../src/components/GameLayout.tsx'
import { setLanguage } from '../../src/i18n/t.ts'

const { asked, hold, view } = vi.hoisted(() => {
  const asked = new Set<string>()
  const view = (name: string) => () => {
    asked.add(name)
    return { default: () => null }
  }
  // The finish's show still playing (useFinishHold)
  return { asked, hold: { on: false }, view }
})

vi.mock('../../src/kart/audio/useMenuMusic.ts', () => ({ useMenuMusic: () => {} }))
vi.mock('../../src/kart/race/useFinishHold.ts', () => ({ useFinishHold: () => hold.on }))
vi.mock('../../src/games/kart/useRoomBots.ts', () => ({ useRoomBots: () => {} }))
vi.mock('../../src/games/kart/useRaceRecorder.ts', () => ({
  useRaceRecorder: (_view: unknown, realtime: unknown) => ({
    realtime,
    recorder: { hasFrames: () => false, replay: () => null },
  }),
}))
vi.mock('../../src/components/GameLayout.tsx', () => ({ GameLayout: () => <p>results</p> }))

const racer = (seat: number, finishMs: number | null): KartRacer =>
  ({ seat, loaded: true, lapMs: [], finishMs, out: false, item: null, shieldUntil: 0 }) as KartRacer

const member = (id: string, seat: number | null): RoomMember => ({
  id,
  name: id,
  seat,
  ready: false,
  host: seat === 0,
  online: true,
  absent: false,
})

/** `you` with `seat` (null: watching), the race over or not, the room's live channel or not */
function props(
  { seat, over, live = true, finished = true }: { seat: number | null; over: boolean; live?: boolean; finished?: boolean },
): { room: RoomParts; game: GameProjection } {
  const kart = {
    track: 'harbour',
    laps: 1,
    phase: over ? 'finished' : 'racing',
    goAt: 1000,
    racers: [racer(0, finished ? 60_000 : null), racer(1, finished ? 61_000 : null)],
    you: seat !== null && seat < 2 ? seat : null,
  } as unknown as KartView
  const game: GameProjection = { view: kart as never, legal: [], over, result: null, chatLocked: false }
  const members = [member('Al', 0), member('Bo', 1), member('Zoe', seat !== null && seat >= 2 ? seat : null)]
  const room: RoomParts = {
    view: {
      room: { id: 'room', gameId: 'kart', status: over ? 'ended' : 'playing', options: {}, minPlayers: 2, maxSeats: 8 },
      members: Object.fromEntries(members.map((one) => [one.id, one])),
      game,
      coverable: [],
    },
    you: seat === null || seat >= 2 ? 'Zoe' : seat === 0 ? 'Al' : 'Bo',
    timers: [],
    onSit: vi.fn(),
    onCover: vi.fn(),
    onKick: vi.fn(),
    onTransfer: vi.fn(),
    onDissolve: vi.fn(),
    onReopen: vi.fn(),
    onRematch: vi.fn(),
    act: vi.fn(),
    ...(live ? { realtime: {} as NonNullable<RoomParts['realtime']> } : {}),
  }
  return { room, game }
}

async function show(at: ReturnType<typeof props>) {
  const { default: KartScreen } = await import('../../src/games/kart/KartScreen.tsx')
  const tree = (next: ReturnType<typeof props>) => <KartScreen room={next.room} game={next.game} />
  const shown = render(tree(at))
  await act(async () => {})
  return { rerender: (next: ReturnType<typeof props>) => shown.rerender(tree(next)) }
}

/** Past whenIdle's wait (jsdom has no requestIdleCallback: 200 ms) */
const idle = () => act(() => new Promise((resolve) => setTimeout(resolve, 300)))

beforeEach(() => {
  setLanguage('en')
  vi.resetModules()
  // Each test's fresh modules fetch the views anew (vi.doMock: their stand-ins made again)
  vi.doMock('../../src/kart/race/RaceView.tsx', view('race-view'))
  vi.doMock('../../src/kart/watch/SpectateView.tsx', view('spectate-view'))
  vi.doMock('../../src/kart/ceremony/PodiumCeremony.tsx', view('podium'))
  asked.clear()
  hold.on = false
})

afterEach(cleanup)

describe('KartScreen around a race’s end (§29)', () => {
  it('fetches the race view at idle for a watcher who sits down once it is over, for a rematch', async () => {
    // Its podium seen already: none finished
    const { rerender } = await show(props({ seat: null, over: true, finished: false }))
    await idle()
    expect(asked.has('race-view')).toBe(false)
    rerender(props({ seat: 2, over: true, finished: false }))
    await idle()
    expect(asked.has('race-view')).toBe(true)
  })

  it('fetches the race view at idle for a racer once it is over', async () => {
    await show(props({ seat: 0, over: true, finished: false }))
    await idle()
    expect(asked.has('race-view')).toBe(true)
  })

  it('fetches the podium at once while the finish’s show still plays', async () => {
    hold.on = true
    await show(props({ seat: 0, over: true }))
    // The race view still up, not the podium: this fetched it, not its drawing
    expect(asked.has('race-view')).toBe(true)
    await vi.waitFor(() => expect(asked.has('podium')).toBe(true))
  })

  it('fetches no podium for a race with nobody home', async () => {
    await show(props({ seat: null, over: true, finished: false }))
    await idle()
    expect(asked.has('podium')).toBe(false)
  })

  it('does not fetch the race view for a watcher mid-race', async () => {
    await show(props({ seat: null, over: false }))
    await idle()
    expect(asked.has('race-view')).toBe(false)
  })
})
