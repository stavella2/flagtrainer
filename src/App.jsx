import { lazy, Suspense } from 'react'
import { Routes, Route } from 'react-router-dom'
import CoachLogin from './pages/CoachLogin'
import CoachDashboard from './pages/CoachDashboard'
import RequireAuth from './components/RequireAuth'
import { UIHost } from './lib/ui'

// Cada pantalla se descarga recién cuando se abre: la app arranca mucho más rápido en el celular.
// (Login y "Mis equipos" van incluidas porque son lo primero que se ve.)
const TeamDetail = lazy(() => import('./pages/TeamDetail'))
const TrainingEditor = lazy(() => import('./pages/TrainingEditor'))
const TrainingLive = lazy(() => import('./pages/TrainingLive'))
const PlayerView = lazy(() => import('./pages/PlayerView'))
const PlayerHome = lazy(() => import('./pages/PlayerHome'))
const JoinPage = lazy(() => import('./pages/JoinPage'))
const Templates = lazy(() => import('./pages/Templates'))
const PlaybookPage = lazy(() => import('./pages/PlaybookPage'))
const PlayEditor = lazy(() => import('./pages/PlayEditor'))
const WristbandPage = lazy(() => import('./pages/WristbandPage'))
const NewsPage = lazy(() => import('./pages/NewsPage'))
const ChatPage = lazy(() => import('./pages/ChatPage'))
const RatingsPage = lazy(() => import('./pages/RatingsPage'))
const PlayerRatingsPage = lazy(() => import('./pages/PlayerRatingsPage'))
const GeneratorPage = lazy(() => import('./pages/GeneratorPage'))
const PrintPage = lazy(() => import('./pages/PrintPage'))
const NotificationsPage = lazy(() => import('./pages/NotificationsPage'))

function Loading() {
  return <div className="p-6 text-slate-400">Cargando…</div>
}

export default function App() {
  return (
    <>
      <UIHost />
      <Suspense fallback={<Loading />}>
        <Routes>
          <Route path="/" element={<CoachLogin />} />
          <Route path="/join/:code" element={<JoinPage />} />
          {/* Link viejo con PIN: ya no funciona, muestra un aviso */}
          <Route path="/t/:token" element={<PlayerView />} />

          {/* Requieren sesión iniciada */}
          <Route element={<RequireAuth />}>
            <Route path="/coach" element={<CoachDashboard />} />
            <Route path="/notificaciones" element={<NotificationsPage />} />
            <Route path="/coach/team/:teamId" element={<TeamDetail />} />
            <Route path="/coach/team/:teamId/training/:trainingId" element={<TrainingEditor />} />
            <Route path="/coach/team/:teamId/training/:trainingId/live" element={<TrainingLive />} />
            <Route path="/coach/templates" element={<Templates />} />
            <Route path="/coach/team/:teamId/ratings" element={<RatingsPage />} />
            <Route path="/coach/team/:teamId/ratings/:playerId" element={<PlayerRatingsPage />} />
            <Route path="/team/:teamId" element={<PlayerHome />} />
            <Route path="/team/:teamId/playbook" element={<PlaybookPage />} />
            <Route path="/team/:teamId/plays/:playId" element={<PlayEditor />} />
            <Route path="/team/:teamId/generator" element={<GeneratorPage />} />
            <Route path="/team/:teamId/print" element={<PrintPage />} />
            <Route path="/team/:teamId/playbook/:playbookId/wristband" element={<WristbandPage />} />
            <Route path="/team/:teamId/news" element={<NewsPage />} />
            <Route path="/team/:teamId/chat/:channel" element={<ChatPage />} />
          </Route>
        </Routes>
      </Suspense>
    </>
  )
}
