// e9-t10: what watching a race and its replay share: the page over the scene, the panel on the kart
// being watched (its name, place and lap; its item in the race's own slot), the buttons to change kart and view, the keys, and
// the name tags over the other karts.
import type { ReactNode } from 'react'
import styled, { keyframes } from 'styled-components'
import type { ItemId } from '../../../shared/kart/items.ts'
import type { WatchCommand } from '../../../shared/kart/watch.ts'
import type { Translate } from '../../i18n/t.ts'
import { Button } from '../../components/Button.tsx'
import { displayType, monoType } from '../../styles/esports.ts'
import { broadcast, broadcastSolid } from '../ui/broadcast.ts'
import { color, fontSize, space } from '../../styles/tokens.ts'
import { ItemSlot } from '../race/ItemHud.tsx'

export interface WatchedPanelProps {
  t: Translate
  name: string | null
  place: number
  total: number
  /** "Lap 2 / 3", "Finished" or "out", as worked out by the view */
  detail: string
}

/** The kart being watched: whose, its place and how far (what it holds is WatchedItem's) */
export function WatchedPanel({ t, name, place, total, detail }: WatchedPanelProps) {
  return (
    <Panel data-testid="kart-watched">
      <Following>
        {name === null ? t('games.kart.watch.noKarts') : t('games.kart.watch.following', { name })}
      </Following>
      {name !== null && (
        <Line>
          <PlaceNumber aria-label={t('games.kart.race.position')}>
            {t('games.kart.race.place', { place, total })}
          </PlaceNumber>
          <Detail>{detail}</Detail>
        </Line>
      )}
    </Panel>
  )
}

/**
 * The watched kart's item, in an item race (undefined otherwise): the race's own slot, top centre,
 * with no key to press (2026-11-18). A child of the watch page, not of a corner
 */
export function WatchedItem({ t, item }: { t: Translate; item: ItemId | null | undefined }) {
  if (item === undefined) return null
  return (
    <div role="group" aria-label={t('games.kart.watch.item')} data-watched-item="">
      <ItemSlot t={t} item={item} />
    </div>
  )
}

/** Change kart, change view, and whatever a replay adds */
export function WatchControls({
  t,
  overhead,
  broadcast: broadcasting,
  onCommand,
  onClose,
  keys,
  children,
}: {
  t: Translate
  overhead: boolean
  /** 2026-11-23: whether the broadcast directs the camera */
  broadcast: boolean
  onCommand: (command: WatchCommand) => void
  onClose: () => void
  keys: string
  children?: ReactNode
}) {
  return (
    <Controls aria-label={t('games.kart.watch.controls')}>
      {children}
      <Row>
        <Button $variant="secondary" $size="sm" onClick={() => onCommand('previous')}>
          {t('games.kart.watch.previous')}
        </Button>
        <Button $variant="secondary" $size="sm" onClick={() => onCommand('next')}>
          {t('games.kart.watch.next')}
        </Button>
        <Button $variant="secondary" $size="sm" onClick={() => onCommand('view')}>
          {overhead ? t('games.kart.watch.chase') : t('games.kart.watch.overhead')}
        </Button>
        <Button
          $variant={broadcasting ? 'primary' : 'secondary'}
          $size="sm"
          aria-pressed={broadcasting}
          onClick={() => onCommand('broadcast')}
          data-testid="kart-broadcast-toggle"
        >
          {t('games.kart.broadcast.toggle')}
        </Button>
        <Button
          $variant="ghost"
          $size="sm"
          onClick={() => onCommand('clean')}
          data-testid="kart-clean-toggle"
        >
          {t('games.kart.broadcast.clean')}
        </Button>
        <Button $variant="ghost" $size="sm" onClick={onClose} data-testid="kart-watch-close">
          {t('games.kart.watch.close')}
        </Button>
      </Row>
      <Keys>{`${keys} · ${t('games.kart.broadcast.keys')}`}</Keys>
    </Controls>
  )
}

export const WatchPage = styled.main`
  position: fixed;
  inset: 0;
  z-index: 20;
  overflow: hidden;
  background: ${color.bg};

  /* 2026-11-23: the interface hidden, a clean picture to record or project: the scene alone */
  &[data-clean='true'] > :not([data-keep]) {
    display: none;
  }
`

const hintOut = keyframes`
  0%, 70% { opacity: 1; }
  100% { opacity: 0; visibility: hidden; }
`

/** With the interface hidden: how to get it back, for a moment, then nothing over the picture */
export const CleanHint = styled.p`
  ${monoType}
  position: absolute;
  bottom: ${space.lg}px;
  left: 50%;
  margin: 0;
  padding: ${space.xs}px ${space.md}px;
  color: ${color.text};
  background: color-mix(in srgb, ${color.bg} 70%, transparent);
  font-size: ${fontSize.sm}px;
  translate: -50% 0;
  pointer-events: none;
  animation: ${hintOut} 3s ease-out forwards;
`

export const WatchStage = styled.div`
  position: absolute;
  inset: 0;
`

export const TopLeft = styled.div`
  position: absolute;
  top: ${space.sm}px;
  left: ${space.sm}px;
  display: grid;
  justify-items: start;
  gap: ${space.xs}px;
  max-width: calc(100% - 160px);
  pointer-events: none;
`

export const MapCorner = styled.div`
  position: absolute;
  top: ${space.sm}px;
  right: ${space.sm}px;
  pointer-events: none;
`

/**
 * The top of a watch page: whose kart (TopLeft), what it holds (WatchedItem) and the map (MapCorner),
 * in that order. Nothing of its own on a wide screen, where each places itself as before. A phone held
 * upright (2026-11-22, as the race since #140, docs/ARCHITECTURE.md §4.64): one column down the left,
 * the item slot in the middle of the screen under the panel and the map on the left under it, so
 * none of them can cover another however many lines the panel has (a replay's notes, a team race)
 */
export const WatchTop = styled.div`
  display: contents;

  @media (max-width: 560px) and (orientation: portrait) {
    position: absolute;
    top: ${space.sm}px;
    left: ${space.sm}px;
    right: ${space.sm}px;
    display: grid;
    justify-items: start;
    gap: ${space.sm}px;
    pointer-events: none;

    & > * {
      position: static;
      max-width: 100%;
    }

    & > [data-watched-item] {
      justify-self: center;
    }

    & [data-item-dock] {
      position: static;
      translate: none;
    }
  }
`

export const Note = styled.p`
  ${broadcast}
  margin: 0;
  padding: ${space.xs}px ${space.sm}px;
  color: ${color.text};
  font-size: ${fontSize.sm}px;
  font-weight: 700;
`

export const Fallback = styled.section`
  display: grid;
  gap: ${space.md}px;
  justify-items: start;
  padding: ${space.lg}px;

  p {
    margin: 0;
  }
`

const Panel = styled.div`
  ${broadcast}
  display: grid;
  gap: ${space.xs}px;
  padding: ${space.xs}px ${space.md}px;
  min-width: 0;
`

const Following = styled.span`
  overflow: hidden;
  color: ${color.text};
  font-weight: 700;
  text-overflow: ellipsis;
  white-space: nowrap;
`

const Line = styled.span`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: ${space.sm}px;
`

const PlaceNumber = styled.span`
  ${displayType}
  color: ${color.text};
  font-size: ${fontSize.xl}px;
`

const Detail = styled.span`
  ${monoType}
  color: ${color.muted};
  font-size: ${fontSize.sm}px;
`

// 2026-12-31 ([prototype], the main menu's style): a solid bar (no blur over the race), its buttons
// big, the magenta frame on the one with the focus
const Controls = styled.section`
  ${broadcastSolid}
  position: absolute;
  bottom: ${space.sm}px;
  left: 50%;
  display: grid;
  gap: ${space.sm}px;
  justify-items: center;
  width: min(1000px, calc(100% - ${2 * space.sm}px));
  padding: ${space.md}px ${space.lg}px;
  translate: -50% 0;
`

export const Row = styled.div`
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  align-items: center;
  gap: ${space.sm}px;

  & > button {
    min-height: 48px;
    padding: 0 ${space.lg}px;
    font-size: ${fontSize.md}px;
  }

  & > button:focus-visible {
    outline: 3px solid ${color.magenta};
    outline-offset: 2px;
  }

  @media (pointer: coarse), (max-height: 480px) {
    & > button {
      min-height: 44px;
      padding: 0 ${space.md}px;
      font-size: ${fontSize.sm}px;
    }
  }
`

const Keys = styled.p`
  ${monoType}
  margin: 0;
  color: ${color.muted};
  font-size: ${fontSize.sm}px;
  text-align: center;

  /* A phone has no keys to press, and a short screen no room for the list */
  @media (pointer: coarse), (max-height: 480px) {
    display: none;
  }
`
