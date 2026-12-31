import { lazy, Suspense } from 'react'
import { ErrorBoundary } from './components/ErrorBoundary.tsx'
import { LoadingState } from './components/States.tsx'
import { ToastProvider } from './components/Toast.tsx'
import { TopBar } from './components/TopBar.tsx'
import { withLaterStrings } from './i18n/laterStrings.ts'
import { useT } from './i18n/useT.ts'
import { useUpdateReady } from './lib/installApp.ts'
import { lazyFrom } from './lib/preload.ts'
import { roomChunk } from './lib/roomChunk.ts'
import { BrowserRouter, Route, Routes } from './lib/router.tsx'
import { useLocation } from './lib/useRouter.ts'
import { HomePage } from './pages/HomePage.tsx'

// The lobby is what most people see first, so the room's code stays out of its bundle. 2026-12-23
// (docs/BOARD-PERF.md §20): fetched ahead from the lobby, and then shown without a loading moment
const RoomPage = lazyFrom(roomChunk, (module) => module.RoomPage)

// e2-t09: a finished game played back. Through the room's chunk, whose code it shares (the game
// screens, the layout): imported straight from here, it would split that chunk in two
const ReplayPage = lazyFrom(roomChunk, (module) => module.ReplayEntry)

// 2026-12-23 (docs/BOARD-PERF.md §24): an address that is nothing, rare, out of the lobby's first load
const NotFoundPage = lazy(() =>
  withLaterStrings(import('./pages/NotFoundPage.tsx')).then(({ NotFoundPage }) => ({ default: NotFoundPage })),
)

// e12-t07: the owner's daily counts. Nothing links here
const StatsPage = lazy(() =>
  import('./pages/StatsPage.tsx').then(({ StatsPage }) => ({ default: StatsPage })),
)

// e11-t06 (2026-11-23): "My profile", the achievements and stats this browser keeps
const ProfilePage = lazy(() =>
  import('./achievements/profileRoute.ts').then(({ loadProfilePage }) => loadProfilePage()),
)

const RulesPage = lazy(() =>
  withLaterStrings(import('./pages/RulesPage.tsx')).then(({ RulesPage }) => ({ default: RulesPage })),
)

// e8-t01: reached only by typing the address. Nothing links here, and three.js loads with this chunk
// e8-t14: the kart's time trial, the same chunk as the spike without its tools. Not in the lobby
// until the handling is signed off (K3)
// 2026-11-17: with a race against the computer from its menu (src/kart/bots/KartPlay.tsx)
// e10-t07: the track editor. Its own chunk; three.js comes only with its 3D view
// 2026-11-20: a replay from a file or a link (docs/KART-NETCODE.md §11.4)
// 2026-12-23 (docs/BOARD-PERF.md §24): all through src/kart/kartRoutes.ts, so that their lists of
// chunks stay out of the lobby's first load
const kartRoutes = () => import('./kart/kartRoutes.ts')
const KartPlayPage = lazy(() => kartRoutes().then((routes) => routes.kartPlayPage()))
const KartEditorPage = lazy(() => kartRoutes().then((routes) => routes.kartEditorPage()))
const KartReplayFilePage = lazy(() => kartRoutes().then((routes) => routes.kartReplayFilePage()))
const KartSpikePage = lazy(() => kartRoutes().then((routes) => routes.kartSpikePage()))

// 2026-11-21: a new version is out (the service worker has it): only then is its prompt loaded
const UpdatePrompt = lazy(() => import('./components/UpdatePrompt.tsx'))
// 2026-12-30: the site's quiet (BOARD-PERF §48) after the first screen; a chunk that does not come
// (offline, a new deploy) leaves the page as it was, never broken: only the idle rest is missing
const SiteQuiet = lazy(() =>
  import('./lib/useSiteQuiet.ts').then(
    ({ SiteQuiet }) => ({ default: SiteQuiet }),
    () => ({ default: () => null }),
  ),
)

function NewVersion() {
  const ready = useUpdateReady()
  return ready ? (
    <Suspense>
      <UpdatePrompt />
    </Suspense>
  ) : null
}

// 2026-12-23 (docs/BOARD-PERF.md §22, owner's choice): while such a page's code loads, its top bar is
// already there, where the page has it, so that it does not come in a moment later and push the page
// down. The bar has nothing to wait for (no account in it). Every lazy page has it (a room, its
// replay, a game's rules, the stats, my profile) but the kart's
function RouteLoading({ pathname }: { pathname: string }) {
  const t = useT()
  return (
    <>
      {!pathname.startsWith('/kart') && <TopBar />}
      <LoadingState label={t('common.loading')} />
    </>
  )
}

// Routes: the lobby, a room, a game's rules and anything else. The boundary also catches a lazy page that cannot load
function AppRoutes() {
  const { pathname } = useLocation()
  return (
    <ErrorBoundary resetKey={pathname}>
      <Suspense fallback={<RouteLoading pathname={pathname} />}>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/r/:id" element={<RoomPage />} />
          <Route path="/r/:id/replay" element={<ReplayPage />} />
          <Route path="/games/:id/rules" element={<RulesPage />} />
          <Route path="/kart/spike" element={<KartSpikePage />} />
          <Route path="/kart/editor" element={<KartEditorPage />} />
          <Route path="/kart/replay" element={<KartReplayFilePage />} />
          <Route path="/kart" element={<KartPlayPage />} />
          <Route path="/stats" element={<StatsPage />} />
          <Route path="/me" element={<ProfilePage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </Suspense>
    </ErrorBoundary>
  )
}

export function App() {
  return (
    <ToastProvider>
      <Suspense fallback={null}>
        <SiteQuiet />
      </Suspense>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
      <NewVersion />
    </ToastProvider>
  )
}
