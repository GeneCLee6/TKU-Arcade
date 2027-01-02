import {
  createElement,
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import '../i18n/roomExtras.ts'
import styled from 'styled-components'
import type { ReplayResponse } from '../../shared/games/replay.ts'
import type { GameProjection } from '../../shared/games/types.ts'
import { applyPatch, type JsonValue } from '../../shared/patch.ts'
import type { RoomMember, RoomView } from '../../shared/protocol.ts'
import { isRoomId } from '../../shared/room-id.ts'
import { Button } from '../components/Button.tsx'
import { BackButton } from '../components/ButtonLink.tsx'
import { LoadingState } from '../components/States.tsx'
import { GameLayout, type RoomParts } from '../components/GameLayout.tsx'
import { TopBar } from '../components/TopBar.tsx'
import { gameScreen } from '../games/screens.ts'
import { useGameDetails } from '../i18n/gameDetails.ts'
import { useT } from '../i18n/useT.ts'
import { useParams } from '../lib/useRouter.ts'
import { monoType } from '../styles/esports.ts'
import { color, fontSize, space } from '../styles/tokens.ts'

/** How long each step stays up while the replay plays itself */
const PLAY_STEP_MS = 1200

type Loaded =
  | { status: 'loading' }
  | { status: 'missing' }
  | { status: 'failed' }
  | { status: 'ready'; replay: ReplayResponse }

async function fetchReplay(id: string, signal: AbortSignal): Promise<Loaded> {
  try {
    const response = await fetch(`/api/rooms/${id}/replay`, { signal })
    if (response.status === 404) return { status: 'missing' }
    if (!response.ok) return { status: 'failed' }
    const replay = (await response.json()) as ReplayResponse
    return Array.isArray(replay?.frames) ? { status: 'ready', replay } : { status: 'failed' }
  } catch {
    return { status: 'failed' }
  }
}

/**
 * A finished game played back step by step (e2-t09), through the game's own screen as a spectator
 * saw it. The room sends the first projection and a patch a step; nothing here can act on the game.
 */
export function ReplayPage() {
  const { id = '' } = useParams()
  const t = useT()
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' })

  useEffect(() => {
    if (!isRoomId(id)) return undefined
    const controller = new AbortController()
    void fetchReplay(id, controller.signal).then((result) => {
      if (!controller.signal.aborted) setLoaded(result)
    })
    return () => controller.abort()
  }, [id])

  return (
    <>
      <TopBar />
      <Main>
        <Title>{t('room.extra.replay.title')}</Title>
        {!isRoomId(id) || loaded.status === 'missing' ? (
          <p>{t('room.extra.replay.missing')}</p>
        ) : loaded.status === 'loading' ? (
          <LoadingState label={t('common.loading')} />
        ) : loaded.status === 'failed' ? (
          <p role="alert">{t('room.extra.replay.failed')}</p>
        ) : (
          <WithGameDetails gameId={loaded.replay.gameId}>
            <Player id={id} replay={loaded.replay} />
          </WithGameDetails>
        )}
        <BackButton to={`/r/${id}`}>{t('room.extra.replay.back')}</BackButton>
      </Main>
    </>
  )
}

/** The game's room strings (its results) before its screen: src/i18n/gameDetails.ts */
function WithGameDetails({ gameId, children }: { gameId: string; children: ReactNode }) {
  const t = useT()
  if (useGameDetails(gameId) === undefined) return <LoadingState label={t('common.loading')} />
  return children
}

function Player({ id, replay }: { id: string; replay: ReplayResponse }) {
  const t = useT()
  // Every step's projection, built once: patches only go forward
  const projections = useMemo(() => {
    const all: GameProjection[] = [replay.start]
    let shown = replay.start as unknown as JsonValue
    for (const frame of replay.frames) {
      shown = applyPatch(shown, frame.ops)
      all.push(shown as unknown as GameProjection)
    }
    return all
  }, [replay])
  const last = projections.length - 1
  const [step, setStep] = useState(0)
  const [playing, setPlaying] = useState(false)
  const wide = useSyncExternalStore(onWide, isWide, () => false)

  // Playing stops by itself at the end: it is only "playing" while there is a next step
  const running = playing && step < last
  useEffect(() => {
    if (!running) return undefined
    const timer = setTimeout(() => setStep((now) => Math.min(now + 1, last)), PLAY_STEP_MS)
    return () => clearTimeout(timer)
  }, [running, step, last])

  const nameOf = (seat: number) =>
    replay.names[String(seat)] ?? t('room.waiting.seat', { seat: seat + 1 })
  const game = projections[step]
  const members: Record<string, RoomMember> = Object.fromEntries(
    Object.keys(replay.names).map((seat) => [
      `seat-${seat}`,
      {
        id: `seat-${seat}`,
        name: replay.names[seat],
        seat: Number(seat),
        ready: false,
        host: false,
        online: true,
        absent: false,
      },
    ]),
  )
  const view: RoomView = {
    room: {
      id,
      gameId: replay.gameId,
      // The result only on the last step, as the room showed it then
      status: step === last ? 'ended' : 'playing',
      options: replay.options,
      minPlayers: 0,
      maxSeats: Object.keys(replay.names).length,
    },
    members,
    game,
    coverable: [],
  }
  const nothing = () => {}
  const parts: RoomParts = {
    view,
    you: '',
    onSit: nothing,
    onCover: nothing,
    onKick: nothing,
    onTransfer: nothing,
    onDissolve: nothing,
    onReopen: nothing,
    onRematch: nothing,
    act: nothing,
    // The chat: none, and locked (components/roomChat.ts, with no provider)
  }
  const Screen = gameScreen(replay.gameId, game.view)
  const actor = step === 0 ? null : replay.frames[step - 1].actor

  return (
    <>
      <Controls aria-label={t('room.extra.replay.controls')}>
        <Button $variant="secondary" $size="sm" disabled={step === 0} onClick={() => setStep(0)}>
          {t('room.extra.replay.first')}
        </Button>
        <Button
          $variant="secondary"
          $size="sm"
          disabled={step === 0}
          onClick={() => setStep(step - 1)}
        >
          {t('room.extra.replay.previous')}
        </Button>
        <Button
          $size="sm"
          disabled={step === last}
          onClick={() => {
            setPlaying(!running)
            // Play from the start again once it has reached the end
            if (!running && step === last) setStep(0)
          }}
        >
          {t(running ? 'room.extra.replay.pause' : 'room.extra.replay.play')}
        </Button>
        <Button
          $variant="secondary"
          $size="sm"
          disabled={step === last}
          onClick={() => setStep(step + 1)}
        >
          {t('room.extra.replay.next')}
        </Button>
        <Button
          $variant="secondary"
          $size="sm"
          disabled={step === last}
          onClick={() => setStep(last)}
        >
          {t('room.extra.replay.last')}
        </Button>
        {wide ? (
          // 2027-01-01: on a wide screen the console's "◀ value ▶" row in place of the slider
          <Suspense>
            <StepRow
              label={t('room.extra.replay.step')}
              aria-label={t('room.extra.replay.step')}
              value={`${step} / ${last}`}
              onStep={(by) => setStep(Math.min(last, Math.max(0, step + by)))}
              range={{
                min: 0,
                max: last,
                now: step,
                text: t('room.extra.replay.stepOf', { step, total: last }),
                onJump: setStep,
              }}
            />
          </Suspense>
        ) : (
          <Slider
            type="range"
            min={0}
            max={last}
            value={step}
            aria-label={t('room.extra.replay.step')}
            aria-valuetext={t('room.extra.replay.stepOf', { step, total: last })}
            onChange={(event) => setStep(Number(event.target.value))}
          />
        )}
        <StepText role="status">
          {t('room.extra.replay.stepOf', { step, total: last })}
          {actor !== null &&
            ` · ${actor === 'system' ? t('room.extra.replay.byRoom') : t('room.extra.replay.by', { name: nameOf(actor) })}`}
        </StepText>
      </Controls>
      {Screen ? (
        <Suspense fallback={<LoadingState label={t('common.loading')} />}>
          {createElement(Screen, { room: parts, game })}
        </Suspense>
      ) : (
        <GameLayout room={parts} />
      )}
    </>
  )
}

const Main = styled.main`
  display: grid;
  gap: ${space.lg}px;
  width: min(1200px, 100%);
  margin: 0 auto;
  padding: ${space.lg}px;
`

const Title = styled.h1`
  margin: 0;
  font-size: ${fontSize.xl}px;
`

const Controls = styled.section`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: ${space.sm}px;
  padding: ${space.md}px;
  background: ${color.sunken};
`

// console/consoleQuery.ts' CONSOLE_QUERY, written again: imported, the room's chunk would export it,
// and every game's first screen would carry the export (tests/components/consoleQueryCopies.test.ts
// holds the copies to it). A touch screen, however wide, keeps the slider it can drag
const wideQuery =
  typeof matchMedia === 'function'
    ? matchMedia(
        '(min-width: 1200px) and (min-height: 760px) and (hover: hover) and (pointer: fine)',
      )
    : null
const isWide = () => wideQuery?.matches === true
const onWide = (changed: () => void) => {
  wideQuery?.addEventListener('change', changed)
  return () => wideQuery?.removeEventListener('change', changed)
}

// Its own chunk (ReplayStepRow.tsx), fetched here once the screen is wide: in this chunk, the room's
// chunk, which opens the replay, would list the console's chunks to fetch with it on every first screen
const replayStepRow = () => import('./ReplayStepRow.tsx')
const StepRow = lazy(replayStepRow)
if (isWide()) void replayStepRow().catch(() => {})

const Slider = styled.input`
  flex: 1 1 200px;
  min-height: 44px;
  accent-color: ${color.accent};
`

const StepText = styled.p`
  ${monoType}
  flex-basis: 100%;
  margin: 0;
  color: ${color.muted};
  font-size: ${fontSize.sm}px;
`
