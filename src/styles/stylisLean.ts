// What styled-components takes from stylis, less the vendor prefixer (vite.config.ts, leanStylis;
// docs/BOARD-PERF.md §52). styled-components imports the whole of stylis as one namespace, which
// keeps all of it, and uses the prefixer only under <StyleSheetManager enableVendorPrefixes>, which
// this site never sets: it was 1.3 kB of gzip on every first screen that never ran.
export { compile, middleware, rulesheet, RULESET, serialize, stringify } from 'stylis'

/** Never called while nothing turns vendor prefixes on; says so loudly if something does */
export function prefixer(): never {
  throw new Error('stylisLean: vendor prefixes are left out of the build (vite.config.ts, leanStylis)')
}
