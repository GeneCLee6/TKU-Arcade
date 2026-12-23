import { lazy, Suspense, useEffect, useState } from 'react'
import styled from 'styled-components'
import type { KartView } from '../../../shared/games/kart/types.ts'
import type { Replay } from '../../../shared/kart/replay.ts'
import { DEFAULT_DRIVER, DEFAULT_KART, parseLook } from '../../../shared/kart/karts.ts'
import { raceTime } from './raceTime.ts'
import { whenIdle } from '../../lib/idle.ts'
import { lazyFrom, preload } from '../../lib/preload.ts'
import { fetchAlsoAhead } from '../screenAhead.ts'
import { podiumSeats, type PodiumEntry } from '../../kart/ceremony/podium.ts'
import { podiumCeremony } from '../../kart/ceremony/podiumChunk.ts'
import { useFinishHold } from '../../kart/race/useFinishHold.ts'
import { useMenuMusic } from '../../kart/audio/useMenuMusic.ts'
import { Button } from '../../components/Button.tsx'
import { GameLayout } from '../../components/GameLayout.tsx'
import { useT } from '../../i18n/useT.ts'
import { memberName } from '../../lib/memberName.ts'
import { useMainFlag } from '../../lib/pageFlags.ts'
import { space } from '../../styles/tokens.ts'
import type { GameScreenProps } from '../screens.ts'
import './messages.ts'
import { useRaceRecorder } from './useRaceRecorder.ts'
import { useRoomBots } from './useRoomBots.ts'

// The race itself, three.js and all: the kart's own chunk (docs/ARCHITECTURE.md §4), loaded only
// by someone with a kart in the race. 2026-12-23 (docs/BOARD-PERF.md §20): fetched ahead from the
// waiting room with this screen (prefetchScreen), and then shown without a loading moment
const raceView = preload(() => import('../../kart/race/RaceView.tsx'))
const RaceView = lazyFrom(raceView, (module) => module.default)
// Watching it live and its replay (e9-t10): the same scene, loaded only when asked for. 2026-12-23:
// watching live fetched ahead too, for whoever watches the race or a racer once over the line
const spectateView = preload(() => import('../../kart/watch/SpectateView.tsx'))
const SpectateView = lazyFrom(spectateView, (module) => module.default)
// 2026-12-23 (docs/BOARD-PERF.md §23): the podium too, which the first race's end waited for. §29:
// its preload in a module of its own, which RoomPage fetches for a race already over
fetchAlsoAhead('kart', () => {
  void raceView.load().catch(() => {})
  void spectateView.load().catch(() => {})
  void podiumCeremony.load().catch(() => {})
})
// The replay (e9-t10), loaded only when asked for
const ReplayView = lazy(() => import('../../kart/watch/ReplayView.tsx'))
// 2026-11-17: the waiting room's garage, opened from the results to race the rematch in another kart
const RoomGarage = lazy(() => import('../../kart/roster/RoomGarage.tsx'))
// 2026-11-20 (docs/KART-NETCODE.md §11.4): the replay as a file or a link, a small chunk of its own
const ReplayShare = lazy(() => import('../../kart/watch/ReplayShare.tsx'))
// 2026-11-22 (docs/KART-PERF.md §9): the standings of a race watched without the live view, which the
// race view's chunk has too; not on the room's first screen
const Standings = lazy(() => import('./Standings.tsx').then((module) => ({ default: module.Standings })))
// 2026-11-22 (docs/ARCHITECTURE.md §4.73): the top three on the podium once the race is over, before
// the room's results; its own chunk
const PodiumCeremony = lazyFrom(podiumCeremony, (module) => module.default)

/**
 * The race room's screen (e9-t07, e9-t08, e9-t10). A racer gets the race full screen, from the grid
 * to the finish, and once there can watch the others. Someone without a kart in it (or whose kart
 * dropped out) watches live, following any kart, or closes that for the standings. Once the race is
 * over the room's result panel shows the times, with the host's rematch and the replay this browser
 * recorded.
 */
export default function KartScreen({ room, game }: GameScreenProps) {
  const t = useT()
  const view = game.view as unknown as KartView
  const recording = useRaceRecorder(view, room.realtime)
  // 2026-11-17: the host's browser drives the computer karts, whatever it shows
  useRoomBots(view, room)
  // 2026-11-20 (§4.46): the quiet song between races; a race claims the music over it
  useMenuMusic()
  // 2026-12-23 (docs/BOARD-PERF.md §28): the room's width and body as GameLayout's, whatever this
  // shows. The race, the live view and the podium cover the screen (position: fixed) and raise
  // nothing, so <main> under them went from the game's 1280 px back to 480 the moment one came in:
  // unseen, but a layout shift (0.26 on a cold start, its "Loading…" first). Now it keeps its width
  useMainFlag('wide')
  useMainFlag('body')
  // Watching live: null until chosen, and then the default is whether there is no kart to drive
  const [watchChoice, setWatchChoice] = useState<boolean | null>(null)
  const [replay, setReplay] = useState<Replay | null>(null)
  // 2026-11-23: the replay opened on its highlights (the broadcast's)
  const [highlights, setHighlights] = useState(false)
  const [garage, setGarage] = useState(false)
  // The race as recorded, made once the race is over (for the file)
  const [finished, setFinished] = useState<Replay | null>(null)
  // 2026-11-22: the race (by its start) whose podium has been shown or skipped
  const [podiumShown, setPodiumShown] = useState<number | null>(null)
  const nameOf = (seat: number) => {
    const member = Object.values(room.view.members).find((one) => one.seat === seat)
    return member
      ? memberName(member, room.view.room.gameId)
      : t('room.waiting.seat', { seat: seat + 1 })
  }
  // 2026-11-20: what each seat picked, to draw it on the grid before its frames come
  const lookOf = (seat: number) =>
    parseLook(Object.values(room.view.members).find((one) => one.seat === seat)?.look)
  // 2026-11-23: what each one's driver wears (not in a frame), for watching and the replay
  const outfitOf = (seat: number) => lookOf(seat)?.outfit
  const me = view.racers.find((racer) => racer.seat === view.you)
  // §4.43: the finish's show plays out before the room's results
  const holding = useFinishHold(me?.finishMs != null)
  const watching = watchChoice ?? (!me || me.out)
  const loading = <Loading role="status">{t('games.kart.race.loading')}</Loading>
  // 2026-12-23 (docs/BOARD-PERF.md §26): a race joined under way fetches what it shows (a watcher the
  // live view, never the race view), and the podium only once that is here and the page is idle.
  // From the waiting room all three were fetched ahead already, and this fetches nothing
  const shown = game.over ? null : watching ? (room.realtime ? spectateView : null) : me && !me.out ? raceView : null
  useEffect(() => {
    if (shown === null) return
    let cancel = () => {}
    let gone = false
    void shown.load().then(
      () => {
        if (!gone) cancel = whenIdle(() => void podiumCeremony.load().catch(() => {}))
      },
      () => {},
    )
    return () => {
      gone = true
      cancel()
    }
  }, [shown])
  // 2026-12-23 (docs/BOARD-PERF.md §29): a race over whose podium is still to come (its finish show
  // playing, or the room joined once over, when nothing above fetched it) fetches it at once
  const podium = game.over ? podiumOf(view, nameOf, lookOf) : []
  const podiumDue = game.over && podium.length > 0 && view.goAt !== null && podiumShown !== view.goAt
  useEffect(() => {
    if (podiumDue) void podiumCeremony.load().catch(() => {})
  }, [podiumDue])
  // §29: and whoever has a seat once it is over (a watcher who sat down too) has the race view
  // fetched at idle, for a rematch, which starts the next race with no waiting room in between
  const seated = (room.view.members[room.you]?.seat ?? null) !== null
  const nextRace = game.over && seated
  useEffect(() => (nextRace ? whenIdle(() => void raceView.load().catch(() => {})) : undefined), [nextRace])

  if (!game.over && room.realtime && watching) {
    return (
      <Suspense fallback={loading}>
        <SpectateView
          view={view}
          realtime={room.realtime}
          nameOf={nameOf}
          outfitOf={outfitOf}
          onClose={() => setWatchChoice(false)}
        />
      </Suspense>
    )
  }
  if ((!game.over || holding) && me && !me.out && recording.realtime) {
    return (
      <Suspense fallback={loading}>
        <RaceView
          view={view}
          realtime={recording.realtime}
          act={room.act}
          nameOf={nameOf}
          lookOf={lookOf}
          onWatch={() => setWatchChoice(true)}
          pause={{ canPause: false, onLeave: room.onLeave }}
        />
      </Suspense>
    )
  }
  if (podiumDue && view.goAt !== null) {
    const race = view.goAt
    return (
      <Suspense fallback={loading}>
        <PodiumCeremony entries={podium} onDone={() => setPodiumShown(race)} />
      </Suspense>
    )
  }
  const canReplay = game.over && recording.recorder.hasFrames()
  if (canReplay && !finished) setFinished(recording.recorder.replay())
  if (!game.over && finished) setFinished(null)
  const canChange = game.over && me !== undefined && room.onSetLook !== undefined
  return (
    <>
      <GameLayout
        room={room}
        resultExtra={
          (canReplay || canChange) && (
            <>
              {canReplay && (
                <Button
                  $variant="secondary"
                  onClick={() => {
                    setHighlights(false)
                    setReplay(recording.recorder.replay())
                  }}
                  data-testid="kart-replay-open"
                >
                  {t('games.kart.replay.watch')}
                </Button>
              )}
              {canReplay && (
                <Button
                  $variant="secondary"
                  onClick={() => {
                    setHighlights(true)
                    setReplay(recording.recorder.replay())
                  }}
                  data-testid="kart-highlights-results"
                >
                  {t('games.kart.highlights.watch')}
                </Button>
              )}
              {canReplay && finished && (
                <Suspense fallback={null}>
                  <ReplayShare replay={finished} nameOf={nameOf} you={view.you} outfitOf={outfitOf} />
                </Suspense>
              )}
              {canChange && (
                <Button
                  $variant="secondary"
                  aria-expanded={garage}
                  onClick={() => setGarage((open) => !open)}
                  data-testid="kart-result-garage"
                >
                  {t(garage ? 'games.kart.result.garageClose' : 'games.kart.result.garage')}
                </Button>
              )}
            </>
          )
        }
      >
        {canChange && garage && room.onSetLook && (
          <Suspense fallback={loading}>
            <RoomGarage
              members={room.view.members}
              you={room.you}
              onSetLook={room.onSetLook}
              track={view.track}
            />
          </Suspense>
        )}
        {!game.over && (
          <Watching>
            <p role="status">{t('games.kart.watch.spectating')}</p>
            {room.realtime && (
              <div>
                <Button $size="sm" onClick={() => setWatchChoice(true)}>
                  {t('games.kart.watch.live')}
                </Button>
              </div>
            )}
            <Suspense fallback={null}>
              <Standings view={view} order={view.racers.map((racer) => racer.seat)} nameOf={nameOf} />
            </Suspense>
          </Watching>
        )}
      </GameLayout>
      {game.over && replay && (
        <Suspense fallback={loading}>
          <ReplayView
            replay={replay}
            nameOf={nameOf}
            outfitOf={outfitOf}
            you={view.you}
            onClose={() => setReplay(null)}
            highlights={highlights}
          />
        </Suspense>
      )}
    </>
  )
}

/** The podium's three: the first three home, each in the kart they picked, with their time */
function podiumOf(
  view: KartView,
  nameOf: (seat: number) => string,
  lookOf: (seat: number) => ReturnType<typeof parseLook>,
): PodiumEntry[] {
  const home = view.racers
    .filter((racer) => racer.finishMs !== null)
    .sort((a, b) => (a.finishMs as number) - (b.finishMs as number) || a.seat - b.seat)
  return podiumSeats(home.map((racer, index) => ({ seat: racer.seat, rank: index + 1 }))).map(
    ({ seat, place }) => {
      const look = lookOf(seat)
      const finishMs = home.find((racer) => racer.seat === seat)?.finishMs ?? 0
      return {
        seat,
        place,
        name: nameOf(seat),
        kart: look?.kart ?? DEFAULT_KART,
        driver: look?.driver ?? DEFAULT_DRIVER,
        ...(look ? { outfit: look.outfit } : {}),
        line: raceTime(finishMs),
        you: seat === view.you,
      }
    },
  )
}

const Loading = styled.p`
  margin: 0;
  padding: ${space.lg}px;
`

const Watching = styled.section`
  display: grid;
  gap: ${space.md}px;

  p {
    margin: 0;
  }
`
