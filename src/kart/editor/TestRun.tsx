// 2026-11-23: the editor's test run. A time trial on the track being edited, over the editor and
// without leaving it: the race's own loop (spikeLoop.ts, fetched as /kart fetches it), its clock,
// HUD and results, and a way back that leaves every edit where it was (the editor stays mounted
// underneath). One lap by default, which keeps no record (a run of other laps never does); the
// track's own three laps keep the record "My tracks" shows. Its own lazy chunk: the editor loads it
// only when a run starts.
import { memo, useEffect, useMemo, useRef, useState, type ComponentProps } from 'react'
import styled from 'styled-components'
import { applyKart } from '../../../shared/kart/karts.ts'
import type { Track } from '../../../shared/kart/track.ts'
import { Button } from '../../components/Button.tsx'
import { displayType } from '../../styles/esports.ts'
import { color, fontSize, space } from '../../styles/tokens.ts'
import { loadBody, loadDriver, loadOutfit } from '../bodies.ts'
import type { Callout } from '../callouts.ts'
import { loadBindings, loadRules, loadTuning } from '../devices.ts'
import { BoostVeil, CalloutText, Hud } from '../Hud.tsx'
import { createHudStore, sameButSpeed, useHud, type HudStore } from '../hudStore.ts'
import { KartLoading } from '../load/KartLoading.tsx'
import { RACE_ENGINE, withWarm } from '../load/kartLoad.ts'
import { useKartLoad } from '../load/useKartLoad.ts'
import { loadQuality } from '../quality.ts'
import { RaceCenter, RaceClock, type RaceClockHandle } from '../RaceOverlay.tsx'
import { createAutopilot } from '../race/autopilot.ts'
import { loadGhostPick } from '../records.ts'
import type { SpikeHud, SpikeTrial } from '../spikeLoop.ts'
import { TouchControls } from '../touch/TouchControls.tsx'
import { useTouchControls } from '../touch/useTouchControls.ts'
import { broadcast } from '../ui/broadcast.ts'
import { SoundTap } from '../ui/SoundTap.tsx'
import { supportsWebGL2 } from '../webgl.ts'
import type { EditorT } from './editorTypes.ts'

const EMPTY_HUD: SpikeHud = { speed: 0, gauge: 0, storedBoosts: 0, boosting: false, chain: 0, hits: 0 }
const CALLOUT_MS = 900

export default function TestRun({
  t,
  track,
  name,
  autopilot,
  onExit,
}: {
  t: EditorT
  /** The editor's track, built and checked (custom.ts) */
  track: Track
  name: string
  /** The browser tests: the run drives itself */
  autopilot: boolean
  onExit: () => void
}) {
  const stage = useRef<HTMLDivElement>(null)
  const clock = useRef<RaceClockHandle>(null)
  const race = useRef<{ restart: () => void } | null>(null)
  const [failed, setFailed] = useState(() => !supportsWebGL2())
  const [trial, setTrial] = useState<SpikeTrial>()
  // The HUD outside this screen's state, as the race keeps it (hudStore.ts): only the parts that
  // show it draw again as the loop hands it over
  const [hudStore] = useState(() => createHudStore(EMPTY_HUD))
  const [callout, setCallout] = useState<{ callout: Callout; id: number }>()
  const [full, setFull] = useState(false)
  const touch = useTouchControls()
  const touchSource = touch.source
  const [setup] = useState(() => {
    const body = loadBody()
    const driver = loadDriver()
    return {
      body,
      driver,
      outfit: loadOutfit(driver),
      quality: loadQuality(),
      ghostPick: loadGhostPick(),
      controls: {
        bindings: loadBindings(),
        rules: loadRules(),
        tuning: applyKart(loadTuning().tuning, body),
        enabled: true,
      },
    }
  })
  const load = useKartLoad(
    { engine: RACE_ENGINE, track, bodies: [setup.body], music: true },
    `editor|${track.id}|${setup.body}`,
  )
  const engine = load.engine
  // 2026-12-01 (docs/KART-PERF.md §20): the scene made ready (every shader compiled) before its
  // first frame, the loading screen up and its bar moving meanwhile
  const [warm, setWarm] = useState(0)
  const pilot = useMemo(
    () => (autopilot ? createAutopilot(track, setup.controls.tuning) : null),
    [autopilot, track, setup],
  )

  useEffect(() => {
    if (!stage.current || !engine || failed) return
    setTrial(undefined)
    setWarm(0)
    hudStore.set(EMPTY_HUD)
    try {
      return engine.startSpikeLoop(stage.current, {
        controls: () => setup.controls,
        onStats: () => {},
        onHud: hudStore.set,
        onCallout: (next) => setCallout((last) => ({ callout: next, id: (last?.id ?? 0) + 1 })),
        onContextLost: () => setFailed(true),
        track,
        quality: setup.quality,
        body: setup.body,
        driver: setup.driver,
        outfit: setup.outfit,
        ghostPick: setup.ghostPick,
        onWarm: setWarm,
        onTrial: setTrial,
        onClock: (total, lap) => clock.current?.set(total, lap),
        onReady: (handle) => {
          race.current = handle
        },
        touch: touchSource,
        ...(full ? {} : { laps: 1 }),
        ...(pilot ? { autopilot: pilot } : {}),
      })
    } catch {
      queueMicrotask(() => setFailed(true))
    }
  }, [engine, failed, track, setup, touchSource, full, pilot, hudStore])

  useEffect(() => {
    if (!callout) return
    const timer = window.setTimeout(() => setCallout(undefined), CALLOUT_MS)
    return () => window.clearTimeout(timer)
  }, [callout])

  // Esc goes back to the editor
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      onExit()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onExit])

  const back = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    back.current?.focus()
  }, [])

  return (
    <Layer role="dialog" aria-modal="true" aria-label={t('kart.editor.run.stage')} data-testid="kart-editor-run">
      <Stage ref={stage} role="img" aria-label={t('kart.editor.run.stage')} />
      {failed && <Failed role="alert">{t('kart.editor.noWebgl')}</Failed>}
      {(!engine || warm < 1) && !failed && (
        <KartLoading
          t={t}
          track={name}
          progress={withWarm(load.progress, !!engine, warm)}
          failed={load.failed}
          onRetry={load.retry}
          bindings={setup.controls.bindings}
          touch={touch.shown}
        />
      )}
      {trial?.phase === 'countdown' && <SoundTap label={t('kart.race.soundTap')} />}
      <Top>
        <Button ref={back} $size="sm" onClick={onExit} data-testid="kart-editor-run-back">
          {t('kart.editor.run.back')}
        </Button>
        <RunTitle>{t('kart.editor.run.title', { name })}</RunTitle>
        <Laps role="group" aria-label={t('kart.editor.run.laps')}>
          <Button
            $size="sm"
            $variant={full ? 'secondary' : 'primary'}
            aria-pressed={!full}
            onClick={() => setFull(false)}
            data-testid="kart-editor-run-one"
          >
            {t('kart.editor.run.oneLap')}
          </Button>
          <Button
            $size="sm"
            $variant={full ? 'primary' : 'secondary'}
            aria-pressed={full}
            onClick={() => setFull(true)}
            data-testid="kart-editor-run-full"
          >
            {t('kart.editor.run.fullRace')}
          </Button>
        </Laps>
        <Kept>{t('kart.editor.run.kept')}</Kept>
      </Top>
      {trial && (
        <ClockCorner>
          <RaceClock ref={clock} t={t} trial={trial} />
        </ClockCorner>
      )}
      <LiveVeil store={hudStore} />
      {callout && <CalloutText key={`callout-${callout.id}`} t={t} callout={callout.callout} />}
      <TouchControls t={t} touch={touch} hud={hudStore} maxStored={setup.controls.tuning.maxStoredBoosts} />
      {trial && (
        <RaceCenter
          t={t}
          trial={trial}
          onRestart={() => race.current?.restart()}
          extra={
            <Button $variant="secondary" onClick={onExit} data-testid="kart-editor-run-done">
              {t('kart.editor.run.back')}
            </Button>
          }
        />
      )}
      <Bottom>
        <LiveHud t={t} store={hudStore} maxStored={setup.controls.tuning.maxStoredBoosts} dense={touch.shown} />
      </Bottom>
    </Layer>
  )
}

/** The HUD as the loop hands it over: draws again by itself, not the whole run */
const LiveHud = memo(function LiveHud({
  store,
  ...rest
}: Omit<ComponentProps<typeof Hud>, 'hud'> & { readonly store: HudStore }) {
  // The speed is read by the HUD's speed alone (§25): the rest draws again only for the rest
  const hud = useHud(store, (one) => one, sameButSpeed) ?? store.get()
  return <Hud {...rest} hud={hud} speedStore={store} />
})

/** The boost's veil while it burns */
const LiveVeil = memo(function LiveVeil({ store }: { readonly store: HudStore }) {
  const boosting = useHud(store, (one) => one.boosting)
  return boosting ? <BoostVeil aria-hidden="true" /> : null
})

const Layer = styled.div`
  position: fixed;
  inset: 0;
  z-index: 30;
  overflow: hidden;
  background: ${color.bg};
`

const Stage = styled.div`
  position: absolute;
  inset: 0;
`

const Failed = styled.p`
  position: absolute;
  inset: auto 0 50% 0;
  margin: 0;
  padding: ${space.lg}px;
  text-align: center;
  font-size: ${fontSize.md}px;
`

const Top = styled.div`
  ${broadcast}
  position: absolute;
  top: ${space.sm}px;
  left: ${space.sm}px;
  right: ${space.sm}px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: ${space.xs}px ${space.md}px;
  padding: ${space.xs}px ${space.md}px;
  color: ${color.text};
  font-size: ${fontSize.sm}px;
`

const RunTitle = styled.h2`
  margin: 0;
  ${displayType}
  font-size: ${fontSize.md}px;
  text-transform: uppercase;
  overflow-wrap: anywhere;
`

const Laps = styled.div`
  display: flex;
  gap: ${space.xs}px;
`

const Kept = styled.p`
  margin: 0 0 0 auto;
  color: ${color.muted};

  @media (max-width: 900px) {
    display: none;
  }
`

const ClockCorner = styled.div`
  position: absolute;
  top: 72px;
  right: ${space.sm}px;
`

const Bottom = styled.div`
  position: absolute;
  left: ${space.sm}px;
  bottom: ${space.sm}px;
`
