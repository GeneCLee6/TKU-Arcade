// 2026-11-21 (docs/ARCHITECTURE.md §4.56): a new version of the site is out and installed alongside
// (the service worker), and this page is still the old one. Says so on every page, with a reload,
// until its person reloads or puts it off; a game in a room comes back after the reload (the seat's
// token). Its own lazy chunk, loaded only once there is a new version.
import { useState } from 'react'
import styled from 'styled-components'
import { useT } from '../i18n/useT.ts'
import { applyUpdate } from '../lib/workerUpdate.ts'
import { displayType, SLANT } from '../styles/esports.ts'
import { color, fontSize, space } from '../styles/tokens.ts'
import { Button } from './Button.tsx'

export default function UpdatePrompt() {
  const t = useT()
  const [later, setLater] = useState(false)
  if (later) return null
  return (
    <Bar role="status" data-testid="update-prompt" data-inert-keep="">
      <span>{t('update.ready')}</span>
      <Actions>
        <Act $size="sm" data-primary="" onClick={applyUpdate}>
          <span>{t('update.reload')}</span>
        </Act>
        <Act $variant="ghost" $size="sm" onClick={() => setLater(true)}>
          <span>{t('update.later')}</span>
        </Act>
      </Actions>
    </Bar>
  )
}

const Bar = styled.div`
  position: fixed;
  top: calc(${space.sm}px + env(safe-area-inset-top));
  left: 50%;
  z-index: 11;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: ${space.sm}px ${space.md}px;
  width: min(520px, calc(100% - ${space.lg * 2}px));
  padding: ${space.sm}px ${space.md}px;
  translate: -50% 0;
  background: ${color.surface};
  color: ${color.text};
  border: 1px solid ${color.border};
  border-left: ${space.xs}px solid ${color.brand};
  box-shadow: 0 ${space.xs}px ${space.lg}px ${color.overlay};
  font-size: ${fontSize.sm}px;
  font-weight: 700;

  /* 2027-01-01: on a wide screen with a mouse (console/consoleQuery.ts) a console's panel: the brand's
     solid edge down its left and a solid shadow under it, no blur. The console's look is written
     again here and not imported from console/slab.ts: this chunk is in the offline shell with
     everything it imports (scripts/pwa/serviceWorker.ts, BOARD-PERF §50), and its words stay in
     the site's catalog. A phone keeps the bar */
  @media (min-width: 1200px) and (min-height: 760px) and (hover: hover) and (pointer: fine) {
    gap: ${space.md}px ${space.lg}px;
    width: min(640px, calc(100% - ${space.lg * 2}px));
    padding: ${space.md}px ${space.lg}px ${space.md}px ${space.xl}px;
    border: 0;
    box-shadow:
      inset 6px 0 0 ${color.brand},
      inset 0 0 0 1px ${color.line},
      0 8px 0 color-mix(in srgb, ${color.surface} 50%, #000);
    ${displayType}
    font-size: ${fontSize.md}px;
  }
`

const Actions = styled.div`
  display: flex;
  gap: ${space.xs}px;

  @media (min-width: 1200px) and (min-height: 760px) and (hover: hover) and (pointer: fine) {
    gap: ${space.md}px;
    padding-bottom: ${space.xs}px;
  }
`

// A phone: the site's small buttons. A wide screen: the console's thick slanted ones (slab.ts's
// thick), a solid edge under the face, pressed down when pressed; the primary without its sheen
const Act = styled(Button)`
  @media (min-width: 1200px) and (min-height: 760px) and (hover: hover) and (pointer: fine) {
    --face: ${color.sunken};
    --edge: color-mix(in srgb, var(--face) 55%, #000);
    min-height: 44px;
    padding: 0 ${space.lg}px;
    overflow: visible;
    background: var(--face);
    color: ${color.text};
    box-shadow:
      inset 0 0 0 1px ${color.line},
      0 5px 0 var(--edge);
    transform: skewX(${SLANT});
    transition:
      transform 90ms ease-out,
      box-shadow 90ms ease-out;

    &[data-primary] {
      --face: ${color.brand};
      color: ${color.onAccent};
    }

    &::before,
    &::after {
      display: none;
    }

    & > span {
      transform: skewX(calc(-1 * ${SLANT}));
    }

    &:hover:not(:disabled) {
      --face: color-mix(in srgb, ${color.sunken} 70%, ${color.brand});
      transform: skewX(${SLANT});
    }

    &[data-primary]:hover:not(:disabled) {
      /* 2027-01-02: toward the text's colour, away from onAccent's in either theme (darker under the
       light theme's white words, lighter under the dark theme's dark ones): white made the light
       theme's hover 4.4:1 */
      --face: color-mix(in srgb, ${color.brand} 85%, ${color.text});
    }

    &:active:not(:disabled) {
      transform: skewX(${SLANT}) translateY(3px);
      box-shadow:
        inset 0 0 0 1px ${color.line},
        0 2px 0 var(--edge);
    }

    &:focus-visible {
      outline: 3px solid ${color.text};
      outline-offset: 3px;
    }

    @media (prefers-reduced-motion: reduce) {
      transition: none;
    }
  }
`
