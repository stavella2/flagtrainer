import { Routes, Route } from 'react-router-dom'
import CoachLogin from './pages/CoachLogin'
import CoachDashboard from './pages/CoachDashboard'
import TeamDetail from './pages/TeamDetail'
import TrainingEditor from './pages/TrainingEditor'
import PlayerView from './pages/PlayerView'
import PlayerHome from './pages/PlayerHome'
import JoinPage from './pages/JoinPage'
import Templates from './pages/Templates'
import PlaybookPage from './pages/PlaybookPage'
import PlayEditor from './pages/PlayEditor'
import WristbandPage from './pages/WristbandPage'
import NewsPage from './pages/NewsPage'
import ChatPage from './pages/ChatPage'
import RatingsPage from './pages/RatingsPage'
import PlayerRatingsPage from './pages/PlayerRatingsPage'
import GeneratorPage from './pages/GeneratorPage'
import PrintPage from './pages/PrintPage'
import TrainingLive from './pages/TrainingLive'
import NotificationsPage from './pages/NotificationsPage'
import RequireAuth from './components/RequireAuth'

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<CoachLogin />} />
      <Route path="/join/:code" element={<JoinPage />} />
      {/* Link viejo con PIN (se mantiene mientras los jugadores pasan a tener cuenta) */}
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
  )
}
