// Counts the formatters of a kind made from now until `restore` (the caches of docs/BOARD-PERF.md §24)
export function countIntl(kind: 'DateTimeFormat' | 'NumberFormat'): { made(): number; restore(): void } {
  const real = Intl[kind]
  let made = 0
  const counting = new Proxy(real, {
    construct(target, args: unknown[]) {
      made++
      return Reflect.construct(target, args) as object
    },
  })
  Object.defineProperty(Intl, kind, { value: counting, configurable: true, writable: true })
  return {
    made: () => made,
    restore: () => Object.defineProperty(Intl, kind, { value: real, configurable: true, writable: true }),
  }
}
