// The site's later words (later.en.ts, later.zh-TW.ts), in the page's language only: out of every
// first load (docs/BOARD-PERF.md §52), fetched alongside the code of the parts that say them, so that
// none of them shows without its words
import { registerLanguageParts } from './t.ts'

export const loadLaterStrings = (): Promise<void> =>
  registerLanguageParts('later', {
    en: () => import('./later.en.ts').then((module) => module.laterEn),
    'zh-TW': () => import('./later.zh-TW.ts').then((module) => module.laterZhTW),
  })

/** A lazy part's import, with the later words beside it: settles when both are here */
export const withLaterStrings = <M>(module: Promise<M>): Promise<M> =>
  Promise.all([module, loadLaterStrings()]).then(([loaded]) => loaded)
