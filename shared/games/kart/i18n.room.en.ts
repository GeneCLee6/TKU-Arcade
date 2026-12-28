// The race room's own words in English, the source: what its screen shows before a race view or the
// live view comes (the loading line, the standings' buttons, the results and the room's errors).
// 2026-12-23 (docs/BOARD-PERF.md §32): out of the race screen's and the watch's tables, in the page's
// language only, with the screen's chunk (src/games/kart/roomStrings.ts); the race and the watching
// chunks register them in both languages with the rest (src/games/kart/messages.ts, i18n.room.ts)
export const messages = {
  'games.kart.error.phase': 'Not now: the race is past that.',
  'games.kart.error.badAction': 'That is not something a racer can do.',
  'games.kart.result.won': 'Race over',
  'games.kart.note.time': 'Finished in {time}',
  'games.kart.note.out': 'Did not finish ({laps} laps)',
  'games.kart.race.loading': 'Loading the track…',
  'games.kart.result.garage': 'Change kart or driver',
  'games.kart.result.garageClose': 'Done',
  'games.kart.watch.spectating': 'A race is on. Watch it live, or follow the standings here.',
  'games.kart.watch.live': 'Watch live',
  'games.kart.replay.watch': 'Watch the replay',
  'games.kart.highlights.watch': 'Watch highlights',
}
