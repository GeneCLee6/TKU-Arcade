// 2027-01-01: the console lobby's offer to install the site as an app: InstallApp.tsx itself (same
// offer, words and controls), dressed from outside as a console panel, a solid edge of the current
// hue down its left and a solid shadow under it, its buttons thick: the site's slanted buttons with
// a solid edge under them (a drop shadow without blur, which follows their slant). Dressed here and
// not changed there: InstallApp is in the phone lobby's first screen, which must not grow
import styled from 'styled-components'
import { displayType } from '../../styles/esports.ts'
import { color, fontSize, space } from '../../styles/tokens.ts'
import { InstallApp } from '../InstallApp.tsx'

export function ConsoleInstall() {
  return (
    <Dress>
      <InstallApp />
    </Dress>
  )
}

const Dress = styled.div`
  display: contents;

  & > section {
    --hue: ${color.accent};
    grid-template-columns: 1fr auto;
    align-items: center;
    column-gap: ${space.md}px;
    max-width: 560px;
    padding: ${space.sm}px ${space.md}px ${space.sm}px ${space.lg}px;
    background: ${color.surface};
    box-shadow:
      inset 6px 0 0 var(--hue),
      inset 0 0 0 1px ${color.line},
      0 6px 0 color-mix(in srgb, ${color.surface} 50%, #000);
  }

  & > section > h2 {
    ${displayType}
  }

  & > section > p {
    grid-column: 1;
    font-size: ${fontSize.xs}px;
  }

  & > section > div {
    grid-column: 2;
    grid-row: 1 / span 2;
    gap: ${space.sm}px;
    padding-bottom: ${space.xs}px;
  }

  & > section button {
    min-height: 40px;
    filter: drop-shadow(0 4px 0 color-mix(in srgb, ${color.sunken} 40%, #000));
  }

  & > section button:active:not(:disabled) {
    filter: drop-shadow(0 1px 0 color-mix(in srgb, ${color.sunken} 40%, #000));
    transform: translateY(3px);
  }

  /* A face to each, so that the edge under it is a slab's and not a hairline's shadow */
  & > section button::before {
    background: ${color.sunken};
  }

  /* The first: install, in the hue, as a console's primary */
  & > section button:first-child:not(:last-child) {
    color: ${color.onAccent};
  }

  & > section button:first-child:not(:last-child)::before {
    background: var(--hue);
    box-shadow: none;
  }
`
