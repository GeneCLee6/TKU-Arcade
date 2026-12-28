// The race room's own words in English, the source: what its screen shows before a race view or the
// live view comes (the loading line, the standings' buttons, the results and the room's errors).
// 2026-12-23 (docs/BOARD-PERF.md §33): out of the race screen's and the watch's tables, in the page's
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
  // 2026-12-28 (docs/BOARD-PERF.md §34): the team result's, which the server sends (rules.ts) and
  // the result panel shows to one who comes in after the race, with no race chunk to bring them
  'games.kart.result.redWon': 'Sunset wins, {red} to {blue}',
  'games.kart.result.blueWon': 'Estuary wins, {blue} to {red}',
  'games.kart.result.teamDraw': 'Nobody finished: neither team wins',
  'games.kart.note.redTime': 'Sunset · finished in {time}',
  'games.kart.note.blueTime': 'Estuary · finished in {time}',
  'games.kart.note.redOut': 'Sunset · did not finish ({laps} laps)',
  'games.kart.note.blueOut': 'Estuary · did not finish ({laps} laps)',
}
