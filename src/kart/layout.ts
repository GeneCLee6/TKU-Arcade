// The kart page's top row. Wide screens show every control in one row; below this width (where the
// English row stops fitting) or on a short screen (a phone held sideways), the controls fold into a
// menu, so the row stays one line: the back link and the menu button. Panels then start under it.
export const KART_COMPACT = '(max-width: 1179px), (max-height: 500px)'

/**
 * 2026-12-30: a panel under the top row (the garage, the race against the computer, the Grand Prix,
 * the tuning, the keys) drawn over it on a wide screen. Since #323 the row's buttons are wider and
 * at about 1280 px the row runs onto a second line, over the panel's close button: the panel could
 * not be closed. Not on a compact screen: there the row stays one line, and its drop-down menu must
 * stay over an open panel. Until the menu's new layout (the owner's redesign) puts the row right
 */
export const OVER_TOP_ROW = `
  z-index: 2;

  @media ${KART_COMPACT} {
    z-index: auto;
  }
`
