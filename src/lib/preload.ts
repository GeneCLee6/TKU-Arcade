import { lazy, type ComponentType, type LazyExoticComponent } from 'react'

/**
 * 2026-12-23 (docs/BOARD-PERF.md §20): a chunk that can be fetched ahead (`load`, once, tried again
 * after a failure) and asked whether it is here (`peek`)
 */
export interface Preload<M> {
  load(): Promise<M>
  peek(): M | null
}

export function preload<M>(importer: () => Promise<M>): Preload<M> {
  let value: M | null = null
  let loading: Promise<M> | null = null
  return {
    load: () =>
      (loading ??= importer().then(
        (loaded) => (value = loaded),
        (error: unknown) => {
          loading = null
          throw error
        },
      )),
    peek: () => value,
  }
}

/**
 * A lazy component from a chunk that may already be here. React's own `lazy` suspends the first time
 * it renders even then, and a boundary that showed its fallback keeps it for at least 300 ms (React's
 * throttle): a screen fetched ahead still showed "Loading…" that long. Here, a chunk already loaded
 * answers at once (a thenable that calls back before React looks), and nothing suspends
 */
export function lazyFrom<M, P extends object>(
  chunk: Preload<M>,
  pick: (module: M) => ComponentType<P>,
): LazyExoticComponent<ComponentType<P>> {
  return lazy(() => {
    const here = chunk.peek()
    if (here === null) return chunk.load().then((module) => ({ default: pick(module) }))
    const done = { default: pick(here) }
    return { then: (resolve: (value: typeof done) => void) => resolve(done) } as Promise<typeof done>
  })
}
