// 2026-12-29 (docs/KART-PERF.md §78): the waiting room's judgement of quiet (useLobbyQuiet.ts), for
// the garage's 3D preview opened there, so that the room and its garage go quiet and wake together.
// Elsewhere (the /kart garage, the results, the Grand Prix) there is none and the preview keeps its own.
import { createContext } from 'react'
import type { QuietWatch } from '../lobby/lobbyPacing.ts'

export const PreviewQuiet = createContext<QuietWatch | null>(null)
