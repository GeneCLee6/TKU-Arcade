// 2026-12-23 (docs/BOARD-PERF.md §24): the kart's pages, through this small module. A dynamic import
// carries the list of every chunk its page needs (to fetch them side by side), and the kart's pages
// need some ninety: written in App, that list sat in the lobby's first load. Here it comes with the
// kart's pages only, one small file ahead of them
import type { ComponentType } from 'react'

type Page = Promise<{ default: ComponentType }>

export const kartPlayPage = (): Page =>
  import('./bots/KartPlay.tsx').then(({ KartPlay }) => ({ default: KartPlay }))

export const kartEditorPage = (): Page => import('./editor/EditorPage.tsx')

export const kartReplayFilePage = (): Page => import('./watch/ReplayFilePage.tsx')

export const kartSpikePage = (): Page =>
  import('./SpikePage.tsx').then(({ SpikePage }) => ({ default: SpikePage }))
