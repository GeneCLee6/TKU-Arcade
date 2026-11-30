// 2026-11-23: a track brought in from a link or a code someone pasted (link.ts reads either), shown
// before it replaces anything: its little map, name, length and whether it is ready to race (the
// same checks as the server's, build.ts). Opening it is one more edit, so Undo brings back the
// track that was there.
import { useMemo, useState } from 'react'
import styled from 'styled-components'
import { buildSpec } from '../../../shared/kart/editor/build.ts'
import { decodeSpec } from '../../../shared/kart/editor/codec.ts'
import type { TrackSpec } from '../../../shared/kart/editor/spec.ts'
import { Button } from '../../components/Button.tsx'
import { displayType, monoType } from '../../styles/esports.ts'
import { color, fontSize, space } from '../../styles/tokens.ts'
import { EditorSheet } from './EditorSheet.tsx'
import type { EditorT } from './editorTypes.ts'
import { codeFromText } from './link.ts'
import { thumbnailFor } from './thumbnail.ts'
import { TrackThumb } from './TrackThumb.tsx'

export function ImportDialog({
  t,
  onOpen,
  onClose,
}: {
  t: EditorT
  onOpen: (spec: TrackSpec) => void
  onClose: () => void
}) {
  const [text, setText] = useState('')
  const preview = useMemo(() => {
    if (text.trim() === '') return null
    const code = codeFromText(text)
    const spec = code ? decodeSpec(code) : null
    if (!code || !spec) return 'bad' as const
    const built = buildSpec(spec)
    return { spec, thumb: thumbnailFor(code, spec), legal: built.problems.length === 0 }
  }, [text])
  return (
    <EditorSheet
      title={t('kart.editor.import.title')}
      closeLabel={t('kart.editor.closePanel')}
      onClose={onClose}
      testId="kart-editor-import-panel"
    >
      <Field>
        <span>{t('kart.editor.import.label')}</span>
        <textarea
          value={text}
          rows={3}
          onChange={(event) => setText(event.target.value)}
          data-testid="kart-editor-import-text"
        />
      </Field>
      {preview === 'bad' && (
        <Bad role="alert" data-testid="kart-editor-import-bad">
          {t('kart.editor.import.bad')}
        </Bad>
      )}
      {preview && preview !== 'bad' && (
        <Preview data-testid="kart-editor-import-preview">
          <TrackThumb
            thumb={preview.thumb}
            label={t('kart.editor.share.thumb', {
              name: preview.spec.name || t('kart.editor.untitled'),
            })}
            size={120}
          />
          <div>
            <Name>{preview.spec.name || t('kart.editor.untitled')}</Name>
            <Stats>
              {t('kart.editor.share.stats', {
                length: Math.round(preview.thumb.length),
                count: preview.spec.pieces.length,
                theme: t(`kart.editor.theme.${preview.spec.theme}`),
              })}
            </Stats>
            <State $ok={preview.legal} role="status">
              {t(preview.legal ? 'kart.editor.import.ok' : 'kart.editor.import.problems')}
            </State>
            <Button
              $size="sm"
              onClick={() => onOpen(preview.spec)}
              data-testid="kart-editor-import-open"
            >
              {t('kart.editor.import.open')}
            </Button>
          </div>
        </Preview>
      )}
    </EditorSheet>
  )
}

const Field = styled.label`
  display: grid;
  gap: ${space.xs}px;
  font-size: ${fontSize.sm}px;
  font-weight: 600;

  textarea {
    width: 100%;
    padding: ${space.xs}px ${space.sm}px;
    color: ${color.text};
    background: ${color.sunken};
    border: 1px solid ${color.border};
    ${monoType}
    font-size: ${fontSize.sm}px;
    resize: vertical;
  }
`

const Bad = styled.p`
  margin: 0;
  color: ${color.danger};
  font-size: ${fontSize.sm}px;
`

const Preview = styled.div`
  display: flex;
  gap: ${space.md}px;
  align-items: start;

  & > div {
    display: grid;
    gap: ${space.xs}px;
    justify-items: start;
    min-width: 0;
  }
`

const Name = styled.p`
  margin: 0;
  ${displayType}
  font-size: ${fontSize.lg}px;
  overflow-wrap: anywhere;
`

const Stats = styled.p`
  margin: 0;
  ${monoType}
  color: ${color.muted};
  font-size: ${fontSize.sm}px;
`

const State = styled.p<{ $ok: boolean }>`
  margin: 0;
  padding-left: ${space.sm}px;
  border-left: 3px solid ${({ $ok }) => ($ok ? color.success : color.warning)};
  font-size: ${fontSize.sm}px;
`
