// e10-t07, 2026-11-23: sharing a track: its card (the little map, its name, length, pieces and
// scenery), the link, and a QR code of the link for a phone across the table. The code is drawn in
// the page (QrCode.tsx), so no other site sees the link.
import { useState } from 'react'
import styled from 'styled-components'
import type { TrackSpec } from '../../../shared/kart/editor/spec.ts'
import { Button } from '../../components/Button.tsx'
import { QrCode } from '../../components/QrCode.tsx'
import { displayType, monoType } from '../../styles/esports.ts'
import { color, fontSize, space } from '../../styles/tokens.ts'
import { EditorSheet } from './EditorSheet.tsx'
import type { EditorT } from './editorTypes.ts'
import { shareLink } from './link.ts'
import { thumbnailFor } from './thumbnail.ts'
import { TrackThumb } from './TrackThumb.tsx'

export function ShareDialog({
  t,
  spec,
  code,
  onClose,
}: {
  t: EditorT
  spec: TrackSpec
  code: string
  onClose: () => void
}) {
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null)
  const link = shareLink(code)
  const name = spec.name.trim() || t('kart.editor.untitled')
  const thumb = thumbnailFor(code, spec)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link)
      setCopied('yes')
    } catch {
      setCopied('no')
    }
  }
  return (
    <EditorSheet
      wide
      title={t('kart.editor.shareTitle')}
      closeLabel={t('kart.editor.closePanel')}
      onClose={onClose}
      testId="kart-editor-share-panel"
    >
      <Card>
        <TrackThumb
          thumb={thumb}
          label={t('kart.editor.share.thumb', { name })}
          size={160}
          testId="kart-editor-share-thumb"
        />
        <Info>
          <Name>{name}</Name>
          <Stats>
            {t('kart.editor.share.stats', {
              length: Math.round(thumb.length),
              count: spec.pieces.length,
              theme: t(`kart.editor.theme.${spec.theme}`),
            })}
          </Stats>
          <Note>{t('kart.editor.shareNote')}</Note>
        </Info>
        <Qr data-testid="kart-editor-share-qr">
          <QrCode text={link} label={t('kart.editor.share.qr')} />
        </Qr>
      </Card>
      <LinkBox
        readOnly
        value={link}
        onFocus={(event) => event.currentTarget.select()}
        aria-label={t('kart.editor.shareTitle')}
        data-testid="kart-editor-link"
      />
      <Row>
        <Button $size="sm" onClick={() => void copy()} data-testid="kart-editor-copy">
          {t('kart.editor.copy')}
        </Button>
        {copied && (
          <span role="status">{t(copied === 'yes' ? 'kart.editor.copied' : 'kart.editor.copyFailed')}</span>
        )}
      </Row>
    </EditorSheet>
  )
}

const Card = styled.div`
  display: grid;
  grid-template-columns: auto 1fr auto;
  align-items: start;
  gap: ${space.md}px;

  @media (max-width: 640px) {
    grid-template-columns: auto 1fr;
  }
`

const Info = styled.div`
  display: grid;
  gap: ${space.xs}px;
  min-width: 0;
`

const Name = styled.p`
  margin: 0;
  ${displayType}
  font-size: ${fontSize.xl}px;
  overflow-wrap: anywhere;
`

const Stats = styled.p`
  margin: 0;
  ${monoType}
  color: ${color.muted};
  font-size: ${fontSize.sm}px;
`

const Note = styled.p`
  margin: 0;
  color: ${color.muted};
  font-size: ${fontSize.sm}px;
`

const Qr = styled.div`
  width: 160px;
`

const LinkBox = styled.input`
  width: 100%;
  min-height: 36px;
  padding: 0 ${space.sm}px;
  color: ${color.text};
  background: ${color.sunken};
  border: 1px solid ${color.border};
  ${monoType}
  font-size: ${fontSize.sm}px;
`

const Row = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: ${space.sm}px;
  font-size: ${fontSize.sm}px;
`
