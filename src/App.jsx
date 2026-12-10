import { lazy as reactLazy, Suspense, useEffect } from 'react'
import { Routes, Route, useNavigate, useLocation } from 'react-router-dom'
import { supabase, openedFromRecoveryLink, recoveryLinkError } from './lib/supabase'
import CoachLogin from './pages/CoachLogin'
import CoachDashboard from './pages/CoachDashboard'
import RequireAuth from './components/RequireAuth'
import { UIHost } from './lib/ui'
import UpdateBanner from './components/UpdateBanner'

// Si después de publicar una versión nueva alguien tenía la app abierta, al entrar a una
// pantalla puede pedir un archivo que ya no existe. En ese caso recargamos (una sola vez).
const lazy = (load) => reactLazy(() => load().catch((err) => {
  const last = Number(sessionStorage.getItem('ft_chunk_reload') || 0)
  if (Date.now() - last > 30000) {
    sessionStorage.setItem('ft_chunk_reload', String(Date.now()))
    window.location.reload()
    return new Promise(() => {})
  }
  throw err
}))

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
const QuizPage = lazy(() => import('./pages/QuizPage'))
const PrintPage = lazy(() => import('./pages/PrintPage'))
const NotificationsPage = lazy(() => import('./pages/NotificationsPage'))
const FederationsPage = lazy(() => import('./pages/FederationsPage'))
const FederationPage = lazy(() => import('./pages/FederationPage'))
const LeaguePage = lazy(() => import('./pages/LeaguePage'))
const MatchPage = lazy(() => import('./pages/MatchPage'))
const CalendarPage = lazy(() => import('./pages/CalendarPage'))
const MyDocsPage = lazy(() => import('./pages/MyDocsPage'))
const CallupPage = lazy(() => import('./pages/CallupPage'))
const ResetPasswordPage = lazy(() => import('./pages/ResetPasswordPage'))

function Loading() {
  return <div className="p-6 text-slate-400">Cargando…</div>
}

export default function App() {
  const nav = useNavigate()
  const loc = useLocation()

  // Link de "recuperar contraseña": siempre a la pantalla de contraseña nueva
  // (aunque Supabase lo haya mandado a la página principal)
  useEffect(() => {
    if ((openedFromRecoveryLink || recoveryLinkError) && loc.pathname !== '/reset') nav('/reset', { replace: true })
    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY' && window.location.pathname !== '/reset') nav('/reset', { replace: true })
    })
    return () => sub.subscription.unsubscribe()
  }, [])

  return (
    <>
      <UIHost />
      <UpdateBanner />
      <Suspense fallback={<Loading />}>
        <Routes>
          <Route path="/" element={<CoachLogin />} />
          <Route path="/join/:code" element={<JoinPage />} />
          <Route path="/reset" element={<ResetPasswordPage />} />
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
            <Route path="/team/:teamId/quiz" element={<QuizPage />} />
            <Route path="/team/:teamId/print" element={<PrintPage />} />
            <Route path="/team/:teamId/playbook/:playbookId/wristband" element={<WristbandPage />} />
            <Route path="/team/:teamId/news" element={<NewsPage />} />
            <Route path="/team/:teamId/chat/:channel" element={<ChatPage />} />
            <Route path="/team/:teamId/calendario" element={<CalendarPage />} />
            <Route path="/team/:teamId/habilitacion" element={<MyDocsPage />} />
            <Route path="/team/:teamId/partido/:matchId" element={<CallupPage />} />
            <Route path="/federaciones" element={<FederationsPage />} />
            <Route path="/federacion/:fedId" element={<FederationPage />} />
            <Route path="/liga/:leagueId" element={<LeaguePage />} />
            <Route path="/liga/:leagueId/partido/:matchId" element={<MatchPage />} />
          </Route>
        </Routes>
      </Suspense>
    </>
  )
}
