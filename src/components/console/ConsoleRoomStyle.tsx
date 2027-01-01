// 2027-01-01 [prototype]: the frame of a table game's room as a console's screen (A's layout, B's
// neon), on a wide screen only: mounted by the chat (ChatPanel.tsx) and the nickname and password
// forms, all off a game's first screen, and its rules held to useConsoleScreen.ts' query. Only the
// room's own parts: its bar, the members and the game's side panels, the bar of actions under the
// board, the chat, the dialogs, the nickname and password cards. Nothing inside the game's stage ([data-game-stage]: its cards, cells,
// chips, pieces, boards) and nothing of its animations. A thick slab is a solid edge under the face;
// no blur (the panels' glass loses its own here), nothing that moves on its own (the primary
// button's sweep is off)
import { createGlobalStyle } from 'styled-components'
import { displayType, SLANT } from '../../styles/esports.ts'
import { color, fontSize, space } from '../../styles/tokens.ts'

// A table game's room: the game's hue is on the page (pageFlags.ts' useGameHue); not the race's
const ROOM = `:root[data-game-hue]:not([data-game-hue='kart'])`
const EDGE = `color-mix(in srgb, ${color.surface} 50%, #000)`

export default createGlobalStyle`
@media (min-width: 1200px) and (min-height: 760px) {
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

  /* Its buttons, the way out first: thick keys */
  ${ROOM} main > [data-game] a,
  ${ROOM} main > [data-game] button {
    min-height: 44px;
    box-shadow: 0 4px 0 ${EDGE};
  }

  ${ROOM} main > [data-game] a:active,
  ${ROOM} main > [data-game] button:active:not(:disabled) {
    transform: translateY(3px);
    box-shadow: 0 1px 0 ${EDGE};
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
    padding: 0 ${space.md}px ${space.xs}px ${space.xs}px;
  }

  ${ROOM} [data-side-panel] > div:first-child > section > ul > li {
    min-height: 52px;
    padding: ${space.xs}px ${space.sm}px ${space.xs}px ${space.lg}px;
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

  /* Buttons outside the board become thick keys: the fill's lower edge darker, pressed down */
  ${ROOM} [data-wide-room] [data-dock] button,
  ${ROOM} [data-wide-room] [data-side-panel] button,
  ${ROOM} dialog button,
  ${ROOM} section[aria-labelledby='join-title'] button,
  ${ROOM} form[aria-labelledby='room-password-title'] button {
    &::before {
      box-shadow: inset 0 -5px 0 color-mix(in srgb, #000 30%, transparent);
    }

    &::after {
      animation: none;
      display: none;
    }

    &:active:not(:disabled) {
      transform: translateY(3px);
    }

    &:active:not(:disabled)::before {
      box-shadow: inset 0 -2px 0 color-mix(in srgb, #000 30%, transparent);
    }
  }

  ${ROOM} [data-wide-room] [data-dock] button {
    min-height: 56px;
    font-size: ${fontSize.lg}px;
  }

  /* The dialogs (end the game, dissolve the room, a password): a console's panel, thick keys */
  ${ROOM} dialog {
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
