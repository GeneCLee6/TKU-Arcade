// e10-t07, 2026-11-23: "My tracks", the tracks saved in this browser (saves.ts), each with its little
// map, its length round and the best time driven on it here (records.ts, by the track's hash: the
// same layout keeps its records whatever it is called). Cloud saves wait for accounts (F1).
import { useMemo } from 'react'
import styled from 'styled-components'
import { decodeSpec } from '../../../shared/kart/editor/codec.ts'
import { formatTime } from '../../../shared/kart/timeTrial.ts'
import { Button } from '../../components/Button.tsx'
import { displayType, monoType } from '../../styles/esports.ts'
import { color, fontSize, space } from '../../styles/tokens.ts'
import { EditorSheet } from './EditorSheet.tsx'
import type { EditorT } from './editorTypes.ts'
import type { SavedTrack } from './saves.ts'
import { bestSecondsOf, thumbnailFor } from './thumbnail.ts'
import { TrackThumb } from './TrackThumb.tsx'

export function SavesDialog({
  t,
  saves,
  current,
  onOpen,
  onDelete,
  onClose,
}: {
  t: EditorT
  saves: readonly SavedTrack[]
  /** The save open in the editor now, if any */
  current: string | null
  onOpen: (saved: SavedTrack) => void
  onDelete: (saved: SavedTrack) => void
  onClose: () => void
}) {
  const rows = useMemo(
    () =>
      saves.flatMap((saved) => {
        const spec = decodeSpec(saved.code)
        if (!spec) return []
        return [{ saved, spec, thumb: thumbnailFor(saved.code, spec), best: bestSecondsOf(spec) }]
      }),
    [saves],
  )
  return (
    <EditorSheet
      wide
      title={t('kart.editor.saves')}
      closeLabel={t('kart.editor.closePanel')}
      onClose={onClose}
      testId="kart-editor-saves-panel"
    >
      <Note>{t('kart.editor.savesNote')}</Note>
      <Note data-testid="kart-editor-cloud-note">{t('kart.editor.saves.cloud')}</Note>
      {rows.length === 0 ? (
        <Note>{t('kart.editor.savesEmpty')}</Note>
      ) : (
        <List>
          {rows.map(({ saved, spec, thumb, best }) => {
            const name = spec.name || t('kart.editor.untitled')
            return (
              <Row key={saved.id} data-testid="kart-editor-save-row">
                <TrackThumb thumb={thumb} label={t('kart.editor.share.thumb', { name })} size={72} />
                <Text>
                  <Name>
                    {name}
                    {saved.id === current && <Now>{t('kart.editor.saves.current')}</Now>}
                  </Name>
                  <Stats>
                    <span>{t('kart.editor.saves.length', { length: Math.round(thumb.length) })}</span>
                    <span data-testid="kart-editor-save-best">
                      {best === null
                        ? t('kart.editor.saves.noBest')
                        : t('kart.editor.saves.best', { time: formatTime(best) })}
                    </span>
                  </Stats>
                </Text>
                <Buttons>
                  <Button
                    $size="sm"
                    $variant="secondary"
                    aria-label={t('kart.editor.loadNamed', { name })}
                    onClick={() => onOpen(saved)}
                  >
                    {t('kart.editor.load')}
                  </Button>
                  <Button
                    $size="sm"
                    $variant="ghost"
                    aria-label={t('kart.editor.deleteNamed', { name })}
                    onClick={() => onDelete(saved)}
                  >
                    {t('kart.editor.delete')}
                  </Button>
                </Buttons>
              </Row>
            )
          })}
        </List>
      )}
    </EditorSheet>
  )
}

const Note = styled.p`
  margin: 0;
  color: ${color.muted};
  font-size: ${fontSize.sm}px;
`

const List = styled.ul`
  display: grid;
  gap: ${space.xs}px;
  margin: 0;
  padding: 0;
  list-style: none;
`

const Row = styled.li`
  display: flex;
  align-items: center;
  gap: ${space.md}px;
  padding: ${space.xs}px;
  background: ${color.sunken};
  border: 1px solid ${color.line};
`

const Text = styled.div`
  display: grid;
  gap: 2px;
  flex: 1;
  min-width: 0;
`

const Name = styled.span`
  ${displayType}
  font-size: ${fontSize.md}px;
  overflow-wrap: anywhere;
`

const Now = styled.span`
  margin-left: ${space.sm}px;
  padding: 0 ${space.xs}px;
  color: ${color.onAccent};
  background: ${color.accent};
  font-size: ${fontSize.sm}px;
  font-style: normal;
`

const Stats = styled.span`
  display: flex;
  flex-wrap: wrap;
  gap: ${space.md}px;
  ${monoType}
  color: ${color.muted};
  font-size: ${fontSize.sm}px;
`

const Buttons = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: ${space.xs}px;
`
