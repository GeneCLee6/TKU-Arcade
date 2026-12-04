import { createGlobalStyle } from 'styled-components'

/**
 * 2026-12-04 (docs/KART-PERF.md §28): while a race covers the whole screen, the page's own backdrop
 * (GlobalStyle's `body::before` glow and `body::after` perspective grid, each a layer of its own
 * under the race: fixed, the grid turned in 3D and masked) is not drawn. Nothing of it shows through
 * the race's opaque page; each frame the compositor still had the two layers to place and draw
 */
export const RaceBackdropOff = createGlobalStyle`
  body::before,
  body::after {
    display: none;
  }
`
