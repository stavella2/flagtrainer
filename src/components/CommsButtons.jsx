import { useNavigate } from 'react-router-dom'
import { useUnread } from '../lib/comms'

function Badge({ n }) {
  if (!n) return null
  return (
    <span className="absolute -top-1.5 -right-1.5 min-w-[20px] h-5 px-1 rounded-full bg-rose-600 text-white text-[11px] font-bold flex items-center justify-center border-2 border-slate-950">
      {n > 99 ? '99+' : n}
    </span>
  )
}

// Accesos a Novedades y chats, con el número de mensajes sin leer
export default function CommsButtons({ teamId, isCoach }) {
  const nav = useNavigate()
  const { counts } = useUnread(teamId)

  const item = (to, icon, label, n) => (
    <button onClick={() => nav(to)} className="relative flex-1 py-3 rounded-xl bg-slate-900 border border-slate-800 hover:border-emerald-600 transition flex flex-col items-center gap-0.5">
      <span className="text-xl leading-none">{icon}</span>
      <span className="text-[11px] text-slate-300">{label}</span>
      <Badge n={n} />
    </button>
  )

  return (
    <div className="flex gap-2">
      {item(`/team/${teamId}/news`, '📰', 'Novedades', counts.news)}
      {item(`/team/${teamId}/chat/team`, '💬', 'Chat equipo', counts.team)}
      {isCoach && item(`/team/${teamId}/chat/coaches`, '🔒', 'Chat coaches', counts.coaches)}
    </div>
  )
}
