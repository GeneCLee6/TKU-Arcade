import { useEffect, useState } from 'react'
import type { SpikeHud } from './spikeLoop.ts'

// 2026-11-30 (docs/KART-PERF.md §16, ROADMAP Q3): the HUD the race's loop hands over (several times a
// second: the speed, the gauge, a boost running down) kept outside the race screen's state. Only the
// parts that show it (the HUD, the BOOST button, the veils) read it and draw again; the race screen
// (RaceView), its overlays and their styled-components classes no longer do on every change.

// 2026-12-05 (docs/KART-PERF.md §30): the same holder for any value a loop hands over often (the
// time trial's numbers for `?fps`), read by the one part that shows it

/** A value outside React's state; whoever subscribes is told when it changes */
export interface Store<V> {
  get(): V
  set(value: V): void
  subscribe(listener: () => void): () => void
}

export type HudStore = Store<SpikeHud>

export function createStore<V>(first: V): Store<V> {
  let value = first
  const listeners = new Set<() => void>()
  return {
    get: () => value,
    set(next) {
      if (next === value) return
      value = next
      for (const listener of listeners) listener()
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

export function createHudStore(first: SpikeHud): HudStore {
  return createStore(first)
}

/**
 * What `pick` reads of the store's value, drawn again only when that changes (`same`, else
 * `Object.is`: pick a primitive or the value itself). No store: null
 */
export function useStore<V, T>(
  store: Store<V> | null,
  pick: (value: V) => T,
  same: (a: T, b: T) => boolean = Object.is,
): T | null {
  const [value, setValue] = useState<T | null>(() => (store ? pick(store.get()) : null))
  useEffect(() => {
    if (!store) return
    const read = () => {
      const next = pick(store.get())
      setValue((last) => (last !== null && same(last, next) ? last : next))
    }
    // Anything handed over between the first draw and now
    read()
    return store.subscribe(read)
    // `pick` and `same` are read once: a component picks one thing for its life
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store])
  return value
}

/** What `pick` reads of the store's HUD (`useStore`) */
export function useHud<T>(
  store: HudStore | null,
  pick: (hud: SpikeHud) => T,
  same: (a: T, b: T) => boolean = Object.is,
): T | null {
  return useStore(store, pick, same)
}

/** Whether two HUDs differ in nothing but the speed (a HUD that reads its speed from the store) */
export function sameButSpeed(a: SpikeHud, b: SpikeHud): boolean {
  if (a === b) return true
  const keys = Object.keys(a) as (keyof SpikeHud)[]
  if (keys.length !== Object.keys(b).length) return false
  for (const key of keys) if (key !== 'speed' && a[key] !== b[key]) return false
  return true
}
