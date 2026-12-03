import { useState, useSyncExternalStore, type ReactNode } from 'react'

/**
 * 2026-11-30 (ROADMAP Q5, docs/BOARD-PERF.md §6): the cell someone asked about, out of the game's
 * screen. Held in the screen's state, opening a cell's sheet rendered the whole room again (the
 * dock, the members, the chat, the board's every prop) for a phone's 150 to 550 ms; held here, only
 * what shows it (`Selected`: the board's outline, the seat chips, the sheet) renders.
 */
export class CellSelection {
  private cell: string | null = null
  private readonly listeners = new Set<() => void>()

  readonly get = (): string | null => this.cell

  readonly set = (cell: string | null): void => {
    if (cell === this.cell) return
    this.cell = cell
    for (const listener of this.listeners) listener()
  }

  /** The same cell again closes it */
  readonly toggle = (cell: string): void => this.set(this.cell === cell ? null : cell)

  readonly clear = (): void => this.set(null)

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
}

/** One for the life of the screen */
export function useCellSelection(): CellSelection {
  const [selection] = useState(() => new CellSelection())
  return selection
}

/** Renders `children` with the selected cell, again only when it changes */
export function Selected({
  selection,
  children,
}: {
  selection: CellSelection
  children(selected: string | null): ReactNode
}) {
  const selected = useSyncExternalStore(selection.subscribe, selection.get, selection.get)
  return children(selected)
}
