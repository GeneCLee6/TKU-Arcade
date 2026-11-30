// 2026-11-23: the templates (templates.ts) as cards to start from, each with its map, what it shows,
// how hard it drives, its length and pieces. The first time the editor opens it is the welcome too,
// with the offer of a tour once a template is picked.
import { useMemo, useState } from 'react'
import styled from 'styled-components'
import { encodeSpec } from '../../../shared/kart/editor/codec.ts'
import { starterSpec, type TrackSpec } from '../../../shared/kart/editor/spec.ts'
import type { KartEditorKey } from '../../../shared/kart/i18n.editor.ts'
import { displayType, monoType } from '../../styles/esports.ts'
import { color, fontSize, space } from '../../styles/tokens.ts'
import { EditorSheet } from './EditorSheet.tsx'
import { TEMPLATES } from './templates.ts'
import { thumbnailFor, type Thumbnail } from './thumbnail.ts'
import { TrackThumb } from './TrackThumb.tsx'
import type { EditorT } from './editorTypes.ts'

interface Card {
  readonly id: string
  readonly name: KartEditorKey
  readonly about: KartEditorKey
  readonly level: number
  readonly spec: TrackSpec
  readonly thumb: Thumbnail
}

export function TemplatesDialog({
  t,
  welcome,
  onPick,
  onClose,
}: {
  t: EditorT
  /** The first visit: a welcome, and a tour offered once a track is picked */
  welcome: boolean
  onPick: (spec: TrackSpec, tour: boolean) => void
  onClose: (tour: boolean) => void
}) {
  const [tour, setTour] = useState(true)
  // Laid out once as the sheet opens, not on each draw
  const cards: Card[] = useMemo(
    () =>
      [
      ...TEMPLATES.map((one) => ({
        id: one.id,
        name: one.name,
        about: one.about,
        level: one.level,
        spec: one.make(),
      })),
      {
        id: 'blank',
        name: 'kart.editor.template.blank' as const,
        about: 'kart.editor.template.blankAbout' as const,
        level: 1,
        spec: starterSpec(),
      },
      ].map((card) => ({ ...card, thumb: thumbnailFor(encodeSpec(card.spec), card.spec) })),
    [],
  )
  return (
    <EditorSheet
      wide
      title={t(welcome ? 'kart.editor.welcome.title' : 'kart.editor.templates.title')}
      closeLabel={t('kart.editor.closePanel')}
      onClose={() => onClose(welcome && tour)}
      testId="kart-editor-templates-panel"
    >
      <Lead>{t(welcome ? 'kart.editor.welcome.lead' : 'kart.editor.templates.note')}</Lead>
      {welcome && (
        <Tick>
          <input
            type="checkbox"
            checked={tour}
            onChange={(event) => setTour(event.target.checked)}
            data-testid="kart-editor-welcome-tour"
          />
          <span>{t('kart.editor.welcome.tour')}</span>
        </Tick>
      )}
      <Grid>
        {cards.map((card) => {
          const name = t(card.name)
          const thumb = card.thumb
          return (
            <li key={card.id}>
              <CardBox
                type="button"
                onClick={() => onPick({ ...card.spec, name }, welcome && tour)}
                aria-label={t('kart.editor.templates.useNamed', { name })}
                data-testid={`kart-editor-template-${card.id}`}
              >
                <TrackThumb thumb={thumb} label="" size={88} />
                <CardText>
                  <CardName>{name}</CardName>
                  <Level aria-label={t('kart.editor.templates.level', { level: card.level })}>
                    {[1, 2, 3].map((pip) => (
                      <Pip key={pip} $on={pip <= card.level} />
                    ))}
                  </Level>
                  <About>{t(card.about)}</About>
                  <Stats>
                    {t('kart.editor.templates.stats', {
                      length: Math.round(thumb.length),
                      count: card.spec.pieces.length,
                    })}
                  </Stats>
                </CardText>
              </CardBox>
            </li>
          )
        })}
      </Grid>
    </EditorSheet>
  )
}

const Lead = styled.p`
  margin: 0;
  color: ${color.muted};
  font-size: ${fontSize.sm}px;
`

const Tick = styled.label`
  display: inline-flex;
  align-items: center;
  gap: ${space.sm}px;
  font-size: ${fontSize.sm}px;
  font-weight: 600;
`

const Grid = styled.ul`
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: ${space.sm}px;
  margin: 0;
  padding: 0;
  list-style: none;
`

const CardBox = styled.button`
  display: flex;
  gap: ${space.md}px;
  width: 100%;
  height: 100%;
  padding: ${space.sm}px;
  text-align: left;
  color: ${color.text};
  background: ${color.sunken};
  border: 1px solid ${color.line};
  border-left: 3px solid ${color.accent};
  font: inherit;
  cursor: pointer;

  &:hover {
    background: ${color.raisedHover};
  }
`

const CardText = styled.span`
  display: grid;
  align-content: start;
  gap: 2px;
  min-width: 0;
`

const CardName = styled.span`
  ${displayType}
  font-size: ${fontSize.md}px;
`

const Level = styled.span`
  display: inline-flex;
  gap: 3px;
`

const Pip = styled.span<{ $on: boolean }>`
  width: 14px;
  height: 4px;
  transform: skewX(-14deg);
  background: ${({ $on }) => ($on ? color.accent : color.line)};
`

const About = styled.span`
  color: ${color.muted};
  font-size: ${fontSize.sm}px;
`

const Stats = styled.span`
  ${monoType}
  color: ${color.muted};
  font-size: ${fontSize.sm}px;
`
