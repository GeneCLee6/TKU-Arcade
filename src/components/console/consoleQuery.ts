// 2027-01-01: which screens show the console layouts (the lobby's menu, a table game's waiting room and
// result, the rules, /me): one wide and tall enough, worked by a mouse and a keyboard. A touch screen
// keeps the pages as they were, however big (an iPad Pro or a tablet on its side): the console's menus
// and its hint bar of keys are for the arrows and Enter, and a tablet turned round would swap layouts.
// One string for every part that asks (src/pages/HomePage.tsx, ./useConsoleScreen.ts, ../ResultPanel.tsx),
// so that they cannot disagree
export const CONSOLE_QUERY = '(min-width: 1200px) and (min-height: 760px) and (hover: hover) and (pointer: fine)'
