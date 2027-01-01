// e10-t07 (AC-10.5): the track editor, /kart/editor. Pieces from a library laid end to end (shared/
// kart/editor/), a live map of the road with whatever is wrong marked on it, a 3D look on demand,
// saves in this browser, and a link to share that opens the track on /kart. Its own lazy chunk: the
// lobby never loads it, and three.js comes only with the 3D view or a test run.
//
// 2026-11-23 (docs/ARCHITECTURE.md, "the editor as a workbench"): one fixed screen of panels, as a
// race broadcast's: the piece library on the left, the map and the track check in the middle, the
// pieces and the selected piece on the right; nothing scrolls but inside a panel. Templates to start
// from and a short tour the first time; Undo and Redo, copy, cut and paste, several pieces picked
// at once, a drag to reorder, keyboard shortcuts; a fix offered with each problem; a test run over
// the page that comes back to the edits; the computer's expert driving a lap to find trouble; a
// share card with a QR code; "My tracks" with maps, lengths and best times; an import previewed.
import { lazy, Suspense, type ComponentProps, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Track } from '../../../shared/kart/track.ts'
import styled from 'styled-components'
import { buildSpec, type Problem } from '../../../shared/kart/editor/build.ts'
import { closeLoop } from '../../../shared/kart/editor/close.ts'
import { decodeSpec, encodeSpec } from '../../../shared/kart/editor/codec.ts'
import { customTrack } from '../../../shared/kart/editor/custom.ts'
import {
  LIMITS,
  starterSpec,
  TRACK_THEMES,
  type Bypass,
  type Piece,
  type TrackSpec,
  type TrackTheme,
} from '../../../shared/kart/editor/spec.ts'
import { KART_MESSAGES } from '../../../shared/kart/i18n.ts'
import { KART_EDITOR_MESSAGES } from '../../../shared/kart/i18n.editor.ts'
import { AppShell } from '../../components/AppShell.tsx'
import { Button } from '../../components/Button.tsx'
import { registerMessages } from '../../i18n/t.ts'
import { useT } from '../../i18n/useT.ts'
import { Link } from '../../lib/router.tsx'
import { displayType, monoType } from '../../styles/esports.ts'
import { color, fontSize, space } from '../../styles/tokens.ts'
import { broadcastSolid } from '../ui/broadcast.ts'
import type { BotCheck } from './botCheck.ts'
import {
  amend,
  commit,
  copyPieces,
  insertPieces,
  movePiece,
  range,
  redo as redoHistory,
  removePieces,
  startHistory,
  undo as undoHistory,
  type History,
} from './edits.ts'
import { EditorSheet } from './EditorSheet.tsx'
import type { EditorT } from './editorTypes.ts'
import { fixFor } from './fixes.ts'
import { ImportDialog } from './ImportDialog.tsx'
import { Inline, Inspector } from './Inspector.tsx'
import { codeInAddress } from './link.ts'
import { MapView } from './MapView.tsx'
import { PieceList } from './PieceList.tsx'
import { PRESETS } from './presets.ts'
import { SavesDialog } from './SavesDialog.tsx'
import { deleteTrack, loadSaves, saveTrack, type SavedTrack } from './saves.ts'
import { ShareDialog } from './ShareDialog.tsx'
import { ShortcutsDialog } from './ShortcutsDialog.tsx'
import { StatusPanel, type BotState } from './StatusPanel.tsx'
import { TemplatesDialog } from './TemplatesDialog.tsx'
import { Tour } from './Tour.tsx'
import { markWelcomed, welcomed } from './welcome.ts'

registerMessages(KART_MESSAGES)
// This screen's own strings, in its own chunk: the menu and a race never load them (2026-11-22)
registerMessages(KART_EDITOR_MESSAGES)

const View3D = lazy(() => import('./View3D.tsx'))
// 2026-11-23: the test run brings the race's loop, its HUD and its results: fetched when one starts
const TestRun = lazy(() => import('./TestRun.tsx'))

type Panel = 'welcome' | 'templates' | 'saves' | 'share' | 'import' | 'keys' | null
type Notice = { key: Parameters<EditorT>[0]; params?: Parameters<EditorT>[1] } | null

/** Physics steps the expert check drives at a time, and how long it may keep the page, ms, before
 * it gives a frame back (2026-11-30: the editor stays smooth while the expert drives) */
const BOT_STEPS = 60
const BOT_BUDGET_MS = 8
/** How long the 3D look waits after the last edit before it builds the scene again, ms */
const VIEW_3D_WAIT_MS = 400

/** The 3D look, given the track once the edits pause (the first one at once, as it opens) */
function Settled3D({ track, ...rest }: ComponentProps<typeof View3D>) {
  const [settled, setSettled] = useState(track)
  useEffect(() => {
    if (track === settled) return
    const timer = window.setTimeout(() => setSettled(track), VIEW_3D_WAIT_MS)
    return () => window.clearTimeout(timer)
  }, [track, settled])
  return <View3D track={settled} {...rest} />
}

/** The track the page opens with: the one in its address (`?custom=`), else the starter loop */
function firstSpec(): TrackSpec {
  const code = codeInAddress()
  return (code && decodeSpec(code)) || starterSpec()
}

/** One line for a piece in the list */
function pieceText(t: EditorT, piece: Piece): string {
  if (piece.kind === 'straight') return t('kart.editor.piece.straight', { length: piece.length })
  if (piece.kind === 'slope') {
    return t(piece.rise > 0 ? 'kart.editor.piece.uphill' : 'kart.editor.piece.downhill', {
      length: piece.length,
      rise: Math.abs(piece.rise),
    })
  }
  if (piece.kind === 'jump') {
    return t('kart.editor.piece.jump', { length: piece.length, height: piece.height })
  }
  if (piece.kind === 'overpass') {
    return t(piece.rise > 0 ? 'kart.editor.piece.overpass' : 'kart.editor.piece.underpass', {
      length: piece.length,
      rise: Math.abs(piece.rise),
    })
  }
  if (piece.kind === 'boom') {
    const key =
      piece.span === 'left'
        ? 'kart.editor.piece.boomLeft'
        : piece.span === 'right'
          ? 'kart.editor.piece.boomRight'
          : 'kart.editor.piece.boom'
    return t(key, { length: piece.length, period: piece.period })
  }
  if (piece.kind === 'slider') {
    return t('kart.editor.piece.slider', { length: piece.length, period: piece.period })
  }
  if (piece.bank) {
    return t(piece.angle < 0 ? 'kart.editor.piece.bankedLeft' : 'kart.editor.piece.bankedRight', {
      angle: Math.abs(piece.angle),
      radius: piece.radius,
      bank: piece.bank,
    })
  }
  return t(piece.angle < 0 ? 'kart.editor.piece.left' : 'kart.editor.piece.right', {
    angle: Math.abs(piece.angle),
    radius: piece.radius,
  })
}

/** Whether a key press is someone typing into a box (the shortcuts then wait) */
function typing(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true
  return target instanceof HTMLInputElement && target.type !== 'checkbox'
}

export default function EditorPage() {
  const t: EditorT = useT()
  const [history, setHistory] = useState<History>(() => startHistory(firstSpec()))
  const spec = history.present
  const [selected, setSelected] = useState(0)
  const [chosen, setChosen] = useState<ReadonlySet<number>>(() => new Set([0]))
  const [clipboard, setClipboard] = useState<Piece[]>([])
  const [saveId, setSaveId] = useState<string | null>(null)
  const [saves, setSaves] = useState<readonly SavedTrack[]>(loadSaves)
  const [panel, setPanel] = useState<Panel>(() =>
    !welcomed() && codeInAddress() === null ? 'welcome' : null,
  )
  const [touring, setTouring] = useState(false)
  const [notice, setNotice] = useState<Notice>(null)
  const [view, setView] = useState<'map' | '3d'>('map')
  const [overhead, setOverhead] = useState(false)
  const [bot, setBot] = useState<BotState>(null)
  const [botCode, setBotCode] = useState<string | null>(null)
  const [upright, setUpright] = useState(false)
  const [autopilot] = useState(() => new URLSearchParams(window.location.search).has('autopilot'))
  const botRun = useRef(0)

  // The checks and the map follow the road, not the name: typing a name builds nothing again
  const { theme, pieces: specPieces, bypasses: specBypasses } = spec
  const built = useMemo(
    () => buildSpec({ name: '', theme, pieces: specPieces, ...(specBypasses ? { bypasses: specBypasses } : {}) }),
    [theme, specPieces, specBypasses],
  )
  const code = useMemo(() => encodeSpec(spec), [spec])
  const legal = built.problems.length === 0
  const faulty = useMemo(
    () => new Set(built.problems.flatMap((problem) => problem.pieces)),
    [built],
  )
  const count = spec.pieces.length
  const at = Math.max(0, Math.min(selected, count - 1))
  /** What a copy, a cut or a delete works on: the pieces picked, or the selected one */
  const targets = useMemo(() => {
    const valid = [...chosen].filter((index) => index >= 0 && index < count)
    return valid.length > 0 ? valid.sort((a, b) => a - b) : [at]
  }, [chosen, count, at])
  const width = spec.pieces[at]?.width ?? 36

  /** Selects one piece, alone */
  const selectOne = useCallback((index: number) => {
    setSelected(index)
    setChosen(new Set([index]))
  }, [])

  /** Every change goes through here, so that Undo can take it back; false when there was none */
  const change = (next: TrackSpec | null, select?: number, said: Notice = null): boolean => {
    if (!next) return false
    setHistory((was) => commit(was, next))
    if (select !== undefined) selectOne(Math.max(0, Math.min(select, next.pieces.length - 1)))
    setNotice(said)
    return true
  }

  const undo = () => {
    if (history.past.length === 0) return
    const next = undoHistory(history)
    setHistory(next)
    setSelected((index) => Math.min(index, next.present.pieces.length - 1))
    setChosen(new Set([Math.min(at, next.present.pieces.length - 1)]))
    setNotice({ key: 'kart.editor.undone' })
  }
  const redo = () => {
    if (history.future.length === 0) return
    const next = redoHistory(history)
    setHistory(next)
    setChosen(new Set([Math.min(at, next.present.pieces.length - 1)]))
    setNotice({ key: 'kart.editor.redone' })
  }

  /** `added` put in after piece `after` (the selected one), and the last of them selected */
  const addPieces = (added: readonly Piece[], after = at, said: Notice = null) => {
    const where = count === 0 ? 0 : after + 1
    if (!change(insertPieces(spec, where, added), where + added.length - 1, said)) {
      setNotice({ key: 'kart.editor.full', params: { max: LIMITS.maxPieces } })
    }
  }
  const move = (from: number, to: number) => change(movePiece(spec, from, to), to)
  const remove = () => {
    const done = change(
      removePieces(spec, targets),
      Math.max(0, targets[0]! - 1),
      targets.length > 1 ? { key: 'kart.editor.removedPieces', params: { count: targets.length } } : null,
    )
    if (!done) setNotice({ key: 'kart.editor.keepOne' })
  }
  const copy = () => {
    const pieces = copyPieces(spec, targets)
    setClipboard(pieces)
    setNotice({ key: 'kart.editor.copiedPieces', params: { count: pieces.length } })
  }
  const cut = () => {
    const pieces = copyPieces(spec, targets)
    if (removePieces(spec, targets) === null) {
      setNotice({ key: 'kart.editor.keepOne' })
      return
    }
    setClipboard(pieces)
    remove()
  }
  const paste = () => {
    if (clipboard.length === 0) return
    addPieces(
      clipboard.map((piece) => ({ ...piece })),
      at,
      { key: 'kart.editor.pastedPieces', params: { count: clipboard.length } },
    )
  }
  const duplicate = () => addPieces(copyPieces(spec, targets), targets[targets.length - 1]!)
  const press = (index: number, how: 'one' | 'toggle' | 'range') => {
    if (how === 'one') return selectOne(index)
    if (how === 'range') return setChosen(new Set(range(at, index)))
    const next = new Set(chosen)
    if (next.has(index) && next.size > 1) {
      next.delete(index)
      if (index === at) setSelected([...next][0]!)
    } else {
      next.add(index)
      setSelected(index)
    }
    setChosen(next)
  }

  const close = () => {
    const added = closeLoop(spec)
    if (!added) {
      setNotice({ key: 'kart.editor.closeFailed' })
      return
    }
    change(
      { ...spec, pieces: [...spec.pieces, ...added] },
      count + added.length - 1,
      { key: 'kart.editor.closed', params: { count: added.length } },
    )
  }
  const fix = (problem: Problem) => {
    const apply = fixFor(problem).apply
    const next = apply ? apply(spec) : null
    if (!change(next, problem.pieces[0] ?? at, { key: 'kart.editor.fixed' })) {
      setNotice({ key: 'kart.editor.fixFailed' })
    }
  }

  const save = () => {
    const id = saveTrack(spec, saveId)
    setSaveId(id)
    setSaves(loadSaves())
    setNotice({ key: 'kart.editor.saved' })
  }
  const openSaved = (saved: SavedTrack) => {
    const opened = decodeSpec(saved.code)
    if (!opened) return
    change(opened, 0)
    setSaveId(saved.id)
    setPanel(null)
  }
  const start = (next: TrackSpec) => {
    change(next, 0)
    setSaveId(null)
  }

  const finishWelcome = (tour: boolean) => {
    markWelcomed()
    setPanel(null)
    if (tour) setTouring(true)
  }

  // ── The test run and the expert check ───────────────────────────────────────────────────────
  // The track as a room would get it: decoded, built, checked and parsed again (custom.ts). Made
  // only when a run or the expert check starts, never on an edit
  const raceTrack = (): Track | null => {
    if (!legal) return null
    const result = customTrack(code)
    return result.ok ? result.track : null
  }
  const [runTrack, setRunTrack] = useState<Track | null>(null)
  const startRun = () => {
    const track = raceTrack()
    if (!track) {
      setNotice({ key: 'kart.editor.run.illegal' })
      return
    }
    setPanel(null)
    setRunTrack(track)
  }
  const endRun = useCallback(() => setRunTrack(null), [])
  const testing = runTrack !== null

  const runBot = () => {
    const track = raceTrack()
    if (!track) {
      setNotice({ key: 'kart.editor.run.illegal' })
      return
    }
    const run = ++botRun.current
    const pieceOf = built.laid.pieceOf
    const startedOn = code
    setBot({ state: 'running', percent: 0 })
    setBotCode(startedOn)
    void import('./botCheck.ts').then(({ createBotCheck }) => {
      if (run !== botRun.current) return
      const check: BotCheck = createBotCheck(track, pieceOf)
      const slice = () => {
        if (run !== botRun.current) return
        const until = performance.now() + BOT_BUDGET_MS
        let result = check.advance(BOT_STEPS)
        while (!result && performance.now() < until) result = check.advance(BOT_STEPS)
        if (result) {
          setBot({ state: 'done', result, stale: false })
          return
        }
        setBot({ state: 'running', percent: Math.round(check.progress() * 100) })
        window.setTimeout(slice, 0)
      }
      slice()
    })
  }
  useEffect(
    () => () => {
      botRun.current++
    },
    [],
  )
  const botShown: BotState =
    bot && bot.state === 'done' ? { ...bot, stale: botCode !== code } : bot
  const botResult = bot && bot.state === 'done' && botCode === code ? bot.result : null
  const marks = useMemo(
    () =>
      (botResult?.issues ?? []).map((issue, index) => ({
        x: issue.x,
        z: issue.z,
        label: `${index + 1}. ${t(`kart.editor.bot.${issue.kind}`, { n: issue.piece + 1 })}`,
      })),
    [botResult, t],
  )
  const marked = useMemo(
    () => new Set((botResult?.issues ?? []).map((issue) => issue.piece)),
    [botResult],
  )

  // ── Keyboard shortcuts ──────────────────────────────────────────────────────────────────────
  const keys = useRef<(event: KeyboardEvent) => void>(() => {})
  const onKey = (event: KeyboardEvent) => {
    if (testing || touring || panel !== null) return
    if (typing(event.target)) return
    const mod = event.ctrlKey || event.metaKey
    const key = event.key.toLowerCase()
    let handled = true
    if (mod && key === 'z' && !event.shiftKey) undo()
    else if (mod && (key === 'y' || (key === 'z' && event.shiftKey))) redo()
    else if (mod && key === 'c') copy()
    else if (mod && key === 'x') cut()
    else if (mod && key === 'v') paste()
    else if (mod && key === 'd') duplicate()
    else if (mod && key === 'a') setChosen(new Set(spec.pieces.map((_, index) => index)))
    else if (mod && key === 's') save()
    else if (mod && key === 'enter') startRun()
    else if (!mod && (key === 'delete' || key === 'backspace')) remove()
    else if (!mod && event.key === '?') setPanel('keys')
    else if (!mod && (key === 'arrowup' || key === 'arrowdown')) {
      const step = key === 'arrowup' ? -1 : 1
      const next = Math.max(0, Math.min(count - 1, at + step))
      if (event.altKey) move(at, next)
      else if (event.shiftKey) {
        setChosen(new Set([...chosen, next]))
        setSelected(next)
      } else selectOne(next)
    } else handled = false
    if (handled) event.preventDefault()
  }
  useEffect(() => {
    keys.current = onKey
  })
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => keys.current(event)
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const piece = spec.pieces[at]
  const several = targets.length > 1

  return (
    <Page data-testid="kart-editor">
      {/* One screen, as a room is (#180): the page never scrolls or bounces, a panel scrolls inside */}
      <AppShell />
      <Top>
        <Brand>
          <Link to="/kart">{t('kart.editor.back')}</Link>
          <Title>{t('kart.editor.title')}</Title>
        </Brand>
        <Fields>
          <Inline>
            <span>{t('kart.editor.name')}</span>
            <input
              value={spec.name}
              maxLength={LIMITS.maxName}
              placeholder={t('kart.editor.untitled')}
              onChange={(event) => setHistory((was) => amend(was, { ...was.present, name: event.target.value }))}
              onBlur={() => setHistory((was) => amend(was, { ...was.present, name: was.present.name.trim() }))}
              data-testid="kart-editor-name"
            />
          </Inline>
          <Inline>
            <span>{t('kart.editor.theme')}</span>
            <select
              value={spec.theme}
              onChange={(event) => change({ ...spec, theme: event.target.value as TrackTheme })}
              data-testid="kart-editor-theme"
            >
              {TRACK_THEMES.map((theme) => (
                <option key={theme} value={theme}>
                  {t(`kart.editor.theme.${theme}`)}
                </option>
              ))}
            </select>
          </Inline>
        </Fields>
        <Toolbar role="toolbar" aria-label={t('kart.editor.toolbar')}>
          <Group>
            <Button
              $size="sm"
              $variant="secondary"
              onClick={() => setPanel('templates')}
              data-testid="kart-editor-templates"
              data-tour="templates"
            >
              {t('kart.editor.templates')}
            </Button>
            <Button
              $size="sm"
              $variant="secondary"
              onClick={undo}
              disabled={history.past.length === 0}
              title={t('kart.editor.key.undo')}
              data-testid="kart-editor-undo"
            >
              {t('kart.editor.undo')}
            </Button>
            <Button
              $size="sm"
              $variant="secondary"
              onClick={redo}
              disabled={history.future.length === 0}
              title={t('kart.editor.key.redo')}
              data-testid="kart-editor-redo"
            >
              {t('kart.editor.redo')}
            </Button>
            <Button $size="sm" $variant="secondary" onClick={close} data-testid="kart-editor-close">
              {t('kart.editor.close')}
            </Button>
          </Group>
          <Group data-tour="share">
            <Button $size="sm" $variant="secondary" onClick={save} data-testid="kart-editor-save">
              {t('kart.editor.save')}
            </Button>
            <Button
              $size="sm"
              $variant="secondary"
              aria-haspopup="dialog"
              onClick={() => setPanel('saves')}
              data-testid="kart-editor-saves"
            >
              {t('kart.editor.saves')}
            </Button>
            <Button
              $size="sm"
              $variant="secondary"
              aria-haspopup="dialog"
              onClick={() => setPanel('import')}
              data-testid="kart-editor-import"
            >
              {t('kart.editor.import')}
            </Button>
            <Button
              $size="sm"
              $variant="secondary"
              aria-haspopup="dialog"
              onClick={() => setPanel('share')}
              disabled={!legal}
              data-testid="kart-editor-share"
            >
              {t('kart.editor.share')}
            </Button>
          </Group>
          <Group>
            <Button
              $size="sm"
              $variant="ghost"
              aria-haspopup="dialog"
              onClick={() => setPanel('keys')}
              data-testid="kart-editor-keys"
            >
              {t('kart.editor.shortcuts')}
            </Button>
            <Button
              $size="sm"
              $variant="ghost"
              onClick={() => setTouring(true)}
              data-testid="kart-editor-tour-start"
            >
              {t('kart.editor.tour')}
            </Button>
          </Group>
          <Group data-tour="run">
            <Button
              $size="sm"
              onClick={startRun}
              disabled={!legal}
              title={t('kart.editor.key.testRun')}
              data-testid="kart-editor-test-run"
            >
              {t('kart.editor.testRun')}
            </Button>
            <Button
              $size="sm"
              $variant="secondary"
              onClick={runBot}
              disabled={!legal || bot?.state === 'running'}
              title={t('kart.editor.bot.help')}
              data-testid="kart-editor-bot"
            >
              {t('kart.editor.bot.run')}
            </Button>
            {legal ? (
              <DriveLink to={`/kart?custom=${code}`} data-testid="kart-editor-drive">
                {t('kart.editor.drive')}
              </DriveLink>
            ) : null}
          </Group>
        </Toolbar>
      </Top>

      <Body $upright={upright}>
        <LeftColumn>
          <Panel aria-labelledby="kart-editor-library" data-tour="library">
            <PanelTitle id="kart-editor-library">{t('kart.editor.library')}</PanelTitle>
            <PanelScroll>
              <Note>{t('kart.editor.addHint')}</Note>
              <Palette>
                {PRESETS.map((preset) => (
                  <Button
                    key={preset.id}
                    $size="sm"
                    $variant="secondary"
                    disabled={count >= LIMITS.maxPieces}
                    onClick={() => addPieces(preset.make(width))}
                    data-testid={`kart-editor-add-${preset.id}`}
                  >
                    {t(preset.label)}
                  </Button>
                ))}
              </Palette>
              <Note>{t('kart.editor.rules')}</Note>
            </PanelScroll>
          </Panel>
        </LeftColumn>

        <Center>
          <ViewBar>
            <Button
              $size="sm"
              $variant={view === 'map' ? 'primary' : 'secondary'}
              aria-pressed={view === 'map'}
              onClick={() => setView('map')}
            >
              {t('kart.editor.view2d')}
            </Button>
            <Button
              $size="sm"
              $variant={view === '3d' ? 'primary' : 'secondary'}
              aria-pressed={view === '3d'}
              onClick={() => setView('3d')}
              data-testid="kart-editor-3d"
            >
              {t('kart.editor.view3d')}
            </Button>
            {view === '3d' && (
              <Inline>
                <input
                  type="checkbox"
                  checked={overhead}
                  onChange={(event) => setOverhead(event.target.checked)}
                />
                <span>{t('kart.editor.overhead')}</span>
              </Inline>
            )}
            <Readout>
              {t('kart.editor.saves.length', { length: Math.round(built.length) })} ·{' '}
              {t('kart.editor.pieces', { count })}
            </Readout>
          </ViewBar>
          <Stage data-tour="map">
            {view === 'map' ? (
              <MapView
                built={built}
                selected={at}
                faulty={faulty}
                chosen={chosen}
                marks={marks}
                label={t('kart.editor.map')}
                onSelect={(index, event) =>
                  press(index, event.shiftKey ? 'range' : event.ctrlKey || event.metaKey ? 'toggle' : 'one')
                }
              />
            ) : (
              <Suspense fallback={null}>
                <Settled3D track={built.track} overhead={overhead} t={t} />
              </Suspense>
            )}
          </Stage>
          {notice && (
            <NoticeLine role="status" data-testid="kart-editor-notice">
              {t(notice.key, notice.params)}
            </NoticeLine>
          )}
          <StatusPanel
            t={t}
            built={built}
            count={count}
            bot={botShown}
            onGoTo={selectOne}
            onFix={fix}
            onHideBot={() => {
              botRun.current++
              setBot(null)
            }}
          />
        </Center>

        <RightColumn>
          <Panel aria-labelledby="kart-editor-pieces-title" data-tour="pieces">
            <PanelTitle id="kart-editor-pieces-title">{t('kart.editor.pieces', { count })}</PanelTitle>
            <SelectionBar>
              {several && <Count>{t('kart.editor.selectedCount', { count: targets.length })}</Count>}
              <Button $size="sm" $variant="ghost" onClick={copy} data-testid="kart-editor-copy-pieces">
                {t('kart.editor.copyPieces')}
              </Button>
              <Button $size="sm" $variant="ghost" onClick={cut} data-testid="kart-editor-cut-pieces">
                {t('kart.editor.cutPieces')}
              </Button>
              <Button
                $size="sm"
                $variant="ghost"
                onClick={paste}
                disabled={clipboard.length === 0 || clipboard.length + count > LIMITS.maxPieces}
                data-testid="kart-editor-paste-pieces"
              >
                {t('kart.editor.pasteCount', { count: clipboard.length })}
              </Button>
              <Button
                $size="sm"
                $variant="ghost"
                onClick={() => setChosen(new Set(spec.pieces.map((_, index) => index)))}
              >
                {t('kart.editor.selectAll')}
              </Button>
              {several && (
                <Button $size="sm" $variant="ghost" onClick={() => selectOne(at)}>
                  {t('kart.editor.selectNone')}
                </Button>
              )}
            </SelectionBar>
            <PanelScroll>
              <PieceList
                t={t}
                pieces={spec.pieces}
                at={at}
                chosen={chosen}
                faulty={faulty}
                marked={marked}
                describe={(one) => pieceText(t, one)}
                onPress={press}
                onMove={move}
              />
              <Note>{t('kart.editor.listHint')}</Note>
            </PanelScroll>
          </Panel>
          <Panel aria-labelledby="kart-editor-piece-title" data-tour="inspector" data-testid="kart-editor-piece">
            <PanelTitle id="kart-editor-piece-title">
              {several
                ? t('kart.editor.selectedCount', { count: targets.length })
                : t('kart.editor.piece.number', { n: at + 1 })}
            </PanelTitle>
            <PieceActions>
              <Button $size="sm" $variant="ghost" onClick={() => move(at, at - 1)} disabled={at === 0}>
                {t('kart.editor.up')}
              </Button>
              <Button $size="sm" $variant="ghost" onClick={() => move(at, at + 1)} disabled={at === count - 1}>
                {t('kart.editor.down')}
              </Button>
              <Button
                $size="sm"
                $variant="ghost"
                onClick={duplicate}
                disabled={count + targets.length > LIMITS.maxPieces}
              >
                {t('kart.editor.duplicate')}
              </Button>
              <Button
                $size="sm"
                $variant="danger"
                onClick={remove}
                disabled={count <= targets.length}
                data-testid="kart-editor-remove"
              >
                {several ? t('kart.editor.removePieces', { count: targets.length }) : t('kart.editor.remove')}
              </Button>
            </PieceActions>
            <PanelScroll>
              {piece && (
                <Inspector
                  t={t}
                  spec={spec}
                  at={at}
                  onPiece={(next) =>
                    change({ ...spec, pieces: spec.pieces.map((one, i) => (i === at ? next : one)) })
                  }
                  onBypasses={(bypasses: Bypass[]) => {
                    const { bypasses: _old, ...rest } = spec
                    change(bypasses.length > 0 ? { ...rest, bypasses } : rest)
                  }}
                />
              )}
            </PanelScroll>
          </Panel>
        </RightColumn>
      </Body>

      {!upright && (
        <Rotate role="alert" data-testid="kart-editor-rotate">
          <p>{t('kart.editor.rotate')}</p>
          <Button $size="sm" $variant="secondary" onClick={() => setUpright(true)}>
            {t('kart.editor.rotateAnyway')}
          </Button>
        </Rotate>
      )}

      {(panel === 'welcome' || panel === 'templates') && (
        <TemplatesDialog
          t={t}
          welcome={panel === 'welcome'}
          onPick={(next, tour) => {
            start(next)
            if (panel === 'welcome') finishWelcome(tour)
            else setPanel(null)
          }}
          onClose={(tour) => (panel === 'welcome' ? finishWelcome(tour) : setPanel(null))}
        />
      )}
      {panel === 'saves' && (
        <SavesDialog
          t={t}
          saves={saves}
          current={saveId}
          onOpen={openSaved}
          onDelete={(saved) => {
            deleteTrack(saved.id)
            if (saved.id === saveId) setSaveId(null)
            setSaves(loadSaves())
          }}
          onClose={() => setPanel(null)}
        />
      )}
      {panel === 'share' && legal && (
        <ShareDialog t={t} spec={spec} code={code} onClose={() => setPanel(null)} />
      )}
      {panel === 'import' && (
        <ImportDialog
          t={t}
          onOpen={(next) => {
            start(next)
            setPanel(null)
          }}
          onClose={() => setPanel(null)}
        />
      )}
      {panel === 'keys' && <ShortcutsDialog t={t} onClose={() => setPanel(null)} />}
      {touring && <Tour t={t} onDone={() => setTouring(false)} />}
      {runTrack && (
        <Suspense
          fallback={
            <EditorSheet title={t('kart.editor.testRun')} closeLabel={t('kart.editor.closePanel')} onClose={endRun}>
              <Note>{t('kart.editor.run.kept')}</Note>
            </EditorSheet>
          }
        >
          <TestRun
            t={t}
            track={runTrack}
            name={spec.name.trim() || t('kart.editor.untitled')}
            autopilot={autopilot}
            onExit={endRun}
          />
        </Suspense>
      )}
    </Page>
  )
}

// ── Layout: one screen, panels that scroll inside ─────────────────────────────────────────────

const Page = styled.main`
  position: fixed;
  inset: 0;
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  overflow: hidden;
  background: ${color.bg};
  color: ${color.text};
`

// 2026-12-31 ([prototype], the main menu's style): the bar and the panels' heads bigger, the buttons
// thicker, the magenta frame on the one with the focus (the map itself as it was)
const Top = styled.header`
  display: flex;
  align-items: center;
  gap: ${space.xs}px ${space.md}px;
  min-width: 0;
  min-height: 64px;
  padding: ${space.sm}px ${space.md}px;
  border-bottom: 1px solid ${color.line};
  background: ${color.surface};
  box-shadow: inset 0 3px 0 ${color.accent};

  @media (max-width: 1180px) {
    flex-wrap: wrap;
  }
`

const Brand = styled.div`
  display: grid;
  flex: none;
  font-size: ${fontSize.sm}px;
`

const Title = styled.h1`
  margin: 0;
  ${displayType}
  font-size: clamp(22px, 1.8vw, 32px);
  text-transform: uppercase;
  text-shadow: 0 0 14px color-mix(in srgb, ${color.accent} 40%, transparent);
`

const Fields = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: ${space.xs}px ${space.md}px;
  min-width: 0;

  input:not([type='checkbox']) {
    width: 11em;
  }
`

const Toolbar = styled.div`
  display: flex;
  align-items: center;
  gap: ${space.sm}px;
  min-width: 0;
  margin-left: auto;
  padding-bottom: 2px;
  overflow-x: auto;
  overscroll-behavior-x: contain;
  scrollbar-width: thin;
`

const Group = styled.div`
  display: flex;
  flex: none;
  gap: ${space.xs}px;
  padding-left: ${space.sm}px;
  border-left: 1px solid ${color.line};

  & > button,
  & > a {
    min-height: 40px;
    font-size: ${fontSize.md}px;
  }

  & > button:focus-visible,
  & > a:focus-visible {
    outline: 3px solid ${color.magenta};
    outline-offset: 2px;
  }

  &:first-child {
    padding-left: 0;
    border-left: none;
  }
`

const DriveLink = styled(Link)`
  display: inline-flex;
  align-items: center;
  min-height: 32px;
  padding: 0 ${space.sm}px;
  color: ${color.text};
  font-size: ${fontSize.sm}px;
  white-space: nowrap;
`

const Body = styled.div<{ $upright: boolean }>`
  display: grid;
  grid-template-columns: minmax(200px, 260px) minmax(0, 1fr) minmax(260px, 340px);
  gap: ${space.sm}px;
  min-height: 0;
  padding: ${space.sm}px;

  @media (max-width: 960px) {
    grid-template-columns: minmax(160px, 200px) minmax(0, 1fr) minmax(220px, 260px);
    gap: ${space.xs}px;
    padding: ${space.xs}px;
  }

  /* A phone held upright, by choice: the panels one under another, scrolling inside the page's
     frame (the page itself still does not) */
  @media (orientation: portrait) and (max-width: 700px) {
    grid-template-columns: 1fr;
    grid-auto-rows: max-content;
    overflow-y: ${({ $upright }) => ($upright ? 'auto' : 'hidden')};
  }
`

const LeftColumn = styled.div`
  display: grid;
  min-height: 0;
`

const RightColumn = styled.div`
  display: grid;
  grid-template-rows: minmax(0, 1fr) minmax(0, 1.2fr);
  gap: ${space.sm}px;
  min-height: 0;

  @media (orientation: portrait) and (max-width: 700px) {
    grid-template-rows: auto auto;
  }
`

const Panel = styled.section`
  ${broadcastSolid}
  display: grid;
  grid-template-rows: auto auto minmax(0, 1fr);
  min-height: 0;
  padding: ${space.xs}px 0 0;

  @media (orientation: portrait) and (max-width: 700px) {
    max-height: 70dvh;
  }
`

const PanelTitle = styled.h2`
  margin: 0;
  padding: ${space.sm}px ${space.md}px ${space.xs}px;
  ${displayType}
  color: ${color.accent};
  font-size: clamp(18px, 1.3vw, 24px);
  text-transform: uppercase;
`

const PanelScroll = styled.div`
  display: grid;
  align-content: start;
  gap: ${space.sm}px;
  min-height: 0;
  padding: ${space.xs}px ${space.md}px ${space.md}px;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
`

const Note = styled.p`
  margin: 0;
  color: ${color.muted};
  font-size: ${fontSize.sm}px;
`

const Palette = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(110px, 1fr));
  gap: ${space.sm}px;

  & > button {
    min-height: 48px;
  }

  & > button:focus-visible {
    outline: 3px solid ${color.magenta};
    outline-offset: 2px;
  }
`

const SelectionBar = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px;
  padding: 0 ${space.sm}px;
`

const Count = styled.span`
  ${monoType}
  padding: 0 ${space.xs}px;
  color: ${color.onAccent};
  background: ${color.accent};
  font-size: ${fontSize.sm}px;
`

const PieceActions = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 2px;
  padding: 0 ${space.sm}px;
`

const Center = styled.div`
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto auto;
  gap: ${space.xs}px;
  min-width: 0;
  min-height: 0;

  @media (orientation: portrait) and (max-width: 700px) {
    order: -1;
    grid-template-rows: auto 60vw auto auto;
  }
`

const ViewBar = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: ${space.xs}px ${space.sm}px;
`

const Readout = styled.span`
  margin-left: auto;
  ${monoType}
  color: ${color.muted};
  font-size: ${fontSize.sm}px;
`

const Stage = styled.div`
  position: relative;
  min-height: 0;
  overflow: hidden;
  border: 1px solid ${color.line};
  background: ${color.sunken};
`

const NoticeLine = styled.p`
  margin: 0;
  padding: ${space.xs}px ${space.md}px;
  border-left: 4px solid ${color.accent};
  background: ${color.surface};
  font-size: ${fontSize.sm}px;
`

const Rotate = styled.div`
  display: none;

  @media (orientation: portrait) and (max-width: 700px) {
    position: fixed;
    inset: 0;
    z-index: 20;
    display: grid;
    place-content: center;
    justify-items: center;
    gap: ${space.md}px;
    padding: ${space.xl}px;
    text-align: center;
    background: ${color.bg};
    ${displayType}
    font-size: ${fontSize.lg}px;

    p {
      margin: 0;
    }
  }
`
