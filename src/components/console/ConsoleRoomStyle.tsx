// 2027-01-01 [prototype]: the frame of a table game's room as a console's screen (A's layout, B's
// neon), on a wide screen only: mounted by the chat (ChatPanel.tsx) and the nickname and password
// forms, all off a game's first screen, and its rules held to the console layouts' query
// (consoleQuery.ts). Only the room's own parts: its bar, the members and the game's side panels, the
// bar of actions under the board, the chat, the dialogs, the nickname and password cards. Nothing
// inside the game's stage ([data-game-stage]: its cards, cells, chips, pieces, boards) but the frame
// of the player's own panel, and nothing of its animations. A thick slab is a solid edge under the
// face; no blur (the panels' glass loses its own here), nothing that moves on its own (the primary
// button's sweep is off)
import { createGlobalStyle } from 'styled-components'
import { displayType, SLANT, slantClip } from '../../styles/esports.ts'
import { color, fontSize, space } from '../../styles/tokens.ts'
import { CONSOLE_QUERY } from './consoleQuery.ts'

// A table game's room: the game's hue is on the page (pageFlags.ts' useGameHue); not the race's
const ROOM = `:root[data-game-hue]:not([data-game-hue='kart'])`
const EDGE = `color-mix(in srgb, ${color.surface} 50%, #000)`

export default createGlobalStyle`
@media ${CONSOLE_QUERY} {
  /* The room's bar: a slab in the game's hue down its left, a solid edge under it */
  ${ROOM} main > [data-game] {
    margin-bottom: 6px;
    padding: ${space.sm}px ${space.lg}px ${space.sm}px ${space.xl}px;
    background: ${color.surface};
    box-shadow:
      inset 8px 0 0 ${color.accent},
      inset 0 0 0 1px ${color.line},
      0 6px 0 ${EDGE};
  }

  ${ROOM} main > [data-game] > h1 {
    font-size: ${fontSize.xxl}px;
  }

  /* Its buttons, the way out first: thick keys (the band below, inside their slant, not a square
     shadow round their box; a drop shadow would double a ghost button's words). The emote button has
     its own, below */
  ${ROOM} main > [data-game] a,
  ${ROOM} main > [data-game] button:not([aria-controls='room-reactions']):not(dialog button) {
    min-height: 44px;
  }

  /* The side column's panels (the members, the game's own, the chat) and the cards before a room is
     joined: a solid panel with the hue down its left, as the console's. Their glass goes: no blur */
  ${ROOM} [data-wide-room] [data-side-panel] section,
  ${ROOM} section[aria-labelledby='join-title'],
  ${ROOM} form[aria-labelledby='room-password-title'] {
    padding: ${space.lg}px ${space.lg}px ${space.lg}px ${space.xl}px;
    box-shadow: 0 6px 0 ${EDGE};

    &::before {
      background: ${color.surface};
      clip-path: none;
      box-shadow:
        inset 6px 0 0 ${color.accent},
        inset 0 0 0 1px ${color.line};
      -webkit-backdrop-filter: none;
      backdrop-filter: none;
    }

    & > h2 {
      font-size: ${fontSize.xl}px;
    }
  }

  /* The members: slabs as the console's menu, each in its seat's colour */
  ${ROOM} [data-side-panel] > div:first-child > section > ul {
    gap: ${space.sm}px;
    padding: 0 ${space.sm}px ${space.xs}px 0;
  }

  ${ROOM} [data-side-panel] > div:first-child > section > ul > li {
    min-height: 52px;
    column-gap: 5px;
    padding: ${space.xs}px 6px ${space.xs}px ${space.md}px;
    background: linear-gradient(
      90deg,
      color-mix(in srgb, var(--seat, transparent) 26%, ${color.sunken}),
      ${color.sunken} 70%
    );
    box-shadow:
      inset 6px 0 0 var(--seat, ${color.line}),
      inset 0 0 0 1px ${color.line},
      0 4px 0 ${EDGE};
    transform: skewX(${SLANT});

    & > * {
      transform: skewX(calc(-1 * ${SLANT}));
    }
  }

  /* The side column 360 px, not 340: a member's row holds its turn mark on one line. Not where the
     board fits itself to the screen (promotion's, main[data-has-fit]): its room is as it was */
  ${ROOM} main:not([data-has-fit]) [data-wide-room][data-wide-room] {
    grid-template-columns: minmax(0, 1fr) 360px;
  }

  /* 2027-01-02: the bar of actions right under the game, not at the window's bottom with an empty band
     between (a game shorter than the screen: most of them at 1920 x 1080). The stage is as tall as the
     game, up to what the bar leaves; a taller game still gets that much and is fitted to it as before
     (fitZoom.ts, unchanged) */
  ${ROOM}[data-app-shell] [data-wide-room] > div:first-child {
    grid-template-rows: minmax(0, max-content) auto;
    align-content: start;
  }

  /* Traders keeps its column of phone-sized cards narrow (640 px, its own): in the middle of the board's
     column, not against its left edge with the rest of a wide screen empty on its right */
  :root[data-game-hue='traders'] [data-game-stage] > div > div {
    justify-self: center;
    width: 100%;
  }

  /* The room as a full-screen game (2027-01-02): from 1600 px wide the board and the side column take
     nearly all the window, the side column a fixed width and the board's column the rest. The board
     fits itself to whatever it is given, as before (fitZoom.ts, a board's own layout) */
  @media (min-width: 1600px) {
    ${ROOM} main[data-has-wide]:not([data-has-fit]) {
      width: min(1840px, 100%);
    }

    ${ROOM} main:not([data-has-fit]) [data-wide-room][data-wide-room] {
      grid-template-columns: minmax(0, 1fr) 400px;
    }
  }

  /* A panel of the player's own under the board (holdem's cards): what it holds on the left, its
     buttons and notes on the right, not a wide panel empty on its right. The cards are as they were */
  ${ROOM} [data-game-stage] [data-testid='your-hand'] {
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    column-gap: ${space.xl}px;

    & > h2 {
      grid-column: 1 / -1;
    }

    & > :nth-child(2) {
      grid-column: 1;
      grid-row: 2 / span 3;
    }

    & > :nth-child(n + 3) {
      grid-column: 2;
      justify-self: end;
      text-align: end;
    }
  }

  /* The emote button (the room bar's, or the one in the corner): a thick key, its glass gone */
  ${ROOM} button[aria-controls='room-reactions'],
  ${ROOM} main > [data-game] button[aria-controls='room-reactions'] {
    background: ${color.surface};
    border: 0;
    clip-path: none;
    box-shadow:
      inset 0 0 0 1px ${color.line},
      inset 0 -4px 0 color-mix(in srgb, #000 30%, transparent),
      0 5px 0 ${EDGE};
    -webkit-backdrop-filter: none;
    backdrop-filter: none;
    transform: skewX(${SLANT});

    & > * {
      transform: skewX(calc(-1 * ${SLANT}));
    }

    &[aria-expanded='true'] {
      background: color-mix(in srgb, ${color.accent} 30%, ${color.surface});
    }

    &:active {
      transform: skewX(${SLANT}) translateY(3px);
      box-shadow:
        inset 0 0 0 1px ${color.line},
        inset 0 -2px 0 color-mix(in srgb, #000 30%, transparent),
        0 2px 0 ${EDGE};
    }
  }

  /* The bar of actions under the board: the console's bottom bar */
  ${ROOM} [data-wide-room] [data-dock] {
    gap: ${space.md}px;
    padding: ${space.md}px ${space.lg}px;
    background: ${color.surface};
    box-shadow:
      inset 0 3px 0 ${color.accent},
      inset 0 0 0 1px ${color.line};
    ${displayType}
    font-size: ${fontSize.md}px;
  }

  /* Buttons outside the board become thick keys: a darker band along the bottom of their slant, pressed
     down. The band is a layer of its own over the fill (::after, where the primary button's sweep was),
     so that each kind keeps its own edge on ::before: ghost's hairline, secondary's, danger's. Not the
     members' rows (their names, kick and host buttons) */
  ${ROOM} main > [data-game] a,
  ${ROOM} main > [data-game] button:not([aria-controls='room-reactions']):not(dialog button),
  ${ROOM} [data-wide-room] [data-dock] button,
  ${ROOM} [data-wide-room] [data-side-panel] button:not(li button),
  ${ROOM} main > [data-game] > dialog button,
  ${ROOM} section[aria-labelledby='join-title'] button,
  ${ROOM} form[aria-labelledby='room-password-title'] button {
    &::after {
      content: '';
      position: absolute;
      inset: 0;
      z-index: -1;
      display: block;
      background: none;
      box-shadow: inset 0 -5px 0 color-mix(in srgb, #000 30%, transparent);
      clip-path: ${slantClip(12)};
      animation: none;
      pointer-events: none;
    }

    &:active:not(:disabled) {
      transform: translateY(3px);
    }

    &:active:not(:disabled)::after {
      box-shadow: inset 0 -2px 0 color-mix(in srgb, #000 30%, transparent);
    }
  }

  ${ROOM} [data-wide-room] [data-dock] button {
    min-height: 56px;
    font-size: ${fontSize.lg}px;
  }

  /* The dialogs a game under way opens (end the game, dissolve the room, leave the game: LeaveGame.tsx,
     a child of the room's bar): a console's panel, thick keys. Not how to play (inside the bar's
     buttons), not a waiting room's, not a board's own */
  ${ROOM} main > [data-game] > dialog,
  ${ROOM} [data-wide-room] [data-side-panel] dialog,
  ${ROOM} [data-wide-room] [data-dock] dialog {
    width: min(560px, calc(100vw - ${space.xxl}px));
    border: 0;
    background: ${color.surface};
    box-shadow:
      inset 8px 0 0 ${color.accent},
      inset 0 0 0 1px ${color.line},
      0 8px 0 ${EDGE},
      0 ${space.xxl}px ${space.xxxl}px ${color.overlay};

    & h2 {
      font-size: ${fontSize.xl}px;
    }

    & button {
      min-height: 52px;
    }
  }

  /* Before a room is joined: a nickname, a password, big as the console's rows */
  ${ROOM} section[aria-labelledby='join-title'] input,
  ${ROOM} form[aria-labelledby='room-password-title'] input {
    min-height: 56px;
    font-size: ${fontSize.lg}px;
  }

  ${ROOM} section[aria-labelledby='join-title'] button[type='submit'],
  ${ROOM} form[aria-labelledby='room-password-title'] button[type='submit'] {
    min-height: 56px;
    font-size: ${fontSize.lg}px;
  }
}
`
