// The site's words that only its later parts say, in English, the source (then later.zh-TW.ts): the
// lobby's "Play the computer" and public rooms, the nickname form's, the rules' and the unknown address (not the update prompt's: an
// old tab asks for its chunk from the offline shell, scripts/pwa/serviceWorker.ts). Out of the
// first load of every page, lobby and rooms alike (docs/BOARD-PERF.md §52): they load in the page's
// language alongside those parts' own chunks (src/i18n/laterStrings.ts). Keys name the meaning.
export const laterEn = {
  'lobby.quick.title': 'Play the computer',
  'lobby.quick.hint':
    'Nobody around? One tap opens a private room with computer players and starts the game. Friends can still come in by its link to watch.',
  'lobby.quick.show': '{count} ways',
  'lobby.quick.hide': 'Hide',
  'lobby.quick.level': 'Computer level',
  'lobby.quick.level.easy': 'Easy',
  'lobby.quick.level.normal': 'Normal',
  'lobby.quick.level.each': 'Pick each',
  'lobby.quick.fewer': 'One computer player fewer: {game}',
  'lobby.quick.more': 'One computer player more: {game}',
  'lobby.quick.minus': '−',
  'lobby.quick.plus': '+',
  'lobby.quick.botLevel': 'Computer player {n} in {game}: {level}. Tap for the next level',
  'lobby.quick.botChip': '{n} {level}',
  'lobby.quick.versusOne': 'You and 1 computer player',
  'lobby.quick.versus': 'You and {count} computer players',
  'lobby.quick.play': 'Play now',
  'lobby.quick.playNamed': 'Play now: {game} against the computer',
  'lobby.quick.kartRace': 'Kart: race the computer',
  'lobby.quick.kartRaceHint': 'On this device, pick a track',
  'lobby.quick.kartSchool': 'Kart: driving school',
  'lobby.quick.kartSchoolHint': 'Eleven short lessons, one move each',
  'lobby.quick.school': 'Start a lesson',
  'lobby.publicRooms.detail': 'Host: {host} · {seated}/{max} seated',
  'lobby.publicRooms.empty': 'No public rooms are waiting right now.',
  'lobby.publicRooms.failed': "Couldn't load the public rooms. Trying again soon.",
  'lobby.publicRooms.heading': 'Public rooms',
  'lobby.publicRooms.join': 'Join',
  'lobby.publicRooms.noneMatch': 'No public room matches. Try another game, or fewer free seats.',
  'lobby.publicRooms.joinNamed': "Join {host}'s room",
  'notFound.title': 'Page not found',
  'notFound.hint': "There's nothing at this address.",
  'notFound.home': 'Back to the lobby',
  'nickname.invalid': 'Use 1 to {max} characters.',
  'nickname.reserved': 'That name looks like the site or a host. Pick another.',
  'nickname.blocked': 'Please pick a friendlier name.',
  'nickname.label': 'Nickname',
  'nickname.submit': 'Continue',
  'rules.editions': 'Editions',
  'rules.edition.simple': 'Simple edition',
  'rules.edition.full': 'Full edition',
  'rules.loadFailed': "Couldn't load the rules. Check your connection and try again.",
} as const

export type LaterMessageKey = keyof typeof laterEn
