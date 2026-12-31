// What styled-components takes from stylis, less the vendor prefixer (vite.config.ts, leanStylis;
// docs/BOARD-PERF.md §53). styled-components imports the whole of stylis as one namespace, which
// keeps all of it, but its default instance runs no prefixer (v6: only under <StyleSheetManager
// enableVendorPrefixes>, which this site never sets; the prefixes it needs are written by hand, as
// `-webkit-backdrop-filter` is): about 1.4 kB of gzip on every first screen that never ran. The rules
// it writes are the same text with and without it (§53).
export { compile, middleware, rulesheet, RULESET, serialize, stringify } from 'stylis'

/** Never called while nothing turns vendor prefixes on; says so loudly if something does */
export function prefixer(): never {
  throw new Error('stylisLean: vendor prefixes are left out of the build (vite.config.ts, leanStylis)')
}
