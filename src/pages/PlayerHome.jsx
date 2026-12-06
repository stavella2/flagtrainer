import { useEffect, useState } from 'react'
import { useParams, useNavigate, Navigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { getGoogleCalendarUrl, toLocalDateStr } from '../lib/utils'
import { useMembership } from '../lib/membership'
import TrainingBlocks from '../components/TrainingBlocks'
import CommsButtons from '../components/CommsButtons'
import MyProfileCard from '../components/MyProfileCard'
import PlayerEvolution from '../components/PlayerEvolution'
import TeamLeagues from '../components/TeamLeagues'
import PushPrompt from '../components/PushPrompt'

const RSVP_LABEL = { yes: 'SÍ', no: 'NO', maybe: 'TAL VEZ' }
const ATTENDANCE_LABEL = {
  present: { text: '✅ Presente', cls: 'bg-emerald-900 text-emerald-300' },
  late:    { text: '🕐 Tarde',    cls: 'bg-amber-900 text-amber-300' },
  absent:  { text: '❌ Ausente',  cls: 'bg-rose-900 text-rose-300' },
  injured: { text: '🤕 Lesionado', cls: 'bg-slate-700 text-slate-300' },
}

// Vista del jugador que ingresó con su cuenta: /team/:teamId
export default function PlayerHome() {
  const { teamId } = useParams()
  const nav = useNavigate()
  const membership = useMembership(teamId)
  const playerId = membership.playerId

  const [team, setTeam] = useState(null)
  const [player, setPlayer] = useState(null)
  const [next, setNext] = useState(null)
  const [myRsvp, setMyRsvp] = useState(null)
  const [history, setHistory] = useState([])
  const [linkedPlays, setLinkedPlays] = useState({})
  const [loading, setLoading] = useState(true)
  const [msg, setMsg] = useState('')

  useEffect(() => {
    if (playerId) load()
  }, [playerId])

  async function load() {
    const today = toLocalDateStr()
    const [{ data: t }, { data: p }, { data: nextList }, { data: past }] = await Promise.all([
      supabase.from('teams').select('id, name, logo_url').eq('id', teamId).single(),
      supabase.from('players').select('*').eq('id', playerId).single(),
      supabase.from('trainings')
        .select('*, training_blocks(*)')
        .eq('team_id', teamId)
        .in('status', ['published', 'done'])
        .gte('date', today)
        .order('date').order('start_time')
        .limit(1),
      supabase.from('trainings')
        .select('id, date, start_time, location')
        .eq('team_id', teamId)
        .neq('status', 'draft')
        .lt('date', today)
        .order('date', { ascending: false })
        .limit(10),
    ])

    const nextTraining = nextList?.[0] || null
    if (nextTraining) {
      nextTraining.blocks = (nextTraining.training_blocks || []).sort((a, b) => a.order_index - b.order_index)
    }

    // Mis respuestas y mi asistencia real en esos entrenamientos
    const ids = [...(past || []).map(h => h.id), ...(nextTraining ? [nextTraining.id] : [])]
    let rsvps = [], attendance = []
    if (ids.length) {
      const [{ data: r }, { data: a }] = await Promise.all([
        supabase.from('rsvps').select('training_id, status').eq('player_id', playerId).in('training_id', ids),
        supabase.from('attendance').select('training_id, status').eq('player_id', playerId).in('training_id', ids),
      ])
      rsvps = r || []; attendance = a || []
    }

    // Jugadas del playbook asociadas a los bloques del próximo entrenamiento
    const playIds = [...new Set((nextTraining?.blocks || []).flatMap(b => b.play_ids || []))]
    if (playIds.length) {
      const { data: lp } = await supabase.from('plays').select('id, name, diagram').in('id', playIds)
      setLinkedPlays(Object.fromEntries((lp || []).map(x => [x.id, x])))
    }

    setTeam(t)
    setPlayer(p)
    setNext(nextTraining)
    setMyRsvp(nextTraining ? rsvps.find(r => r.training_id === nextTraining.id)?.status || null : null)
    setHistory((past || []).map(h => ({
      ...h,
      my_rsvp: rsvps.find(r => r.training_id === h.id)?.status,
      attendance: attendance.find(a => a.training_id === h.id)?.status,
    })))
    setLoading(false)
  }

  async function confirm(status) {
    setMsg('')
    const { error } = await supabase.from('rsvps').upsert(
      { training_id: next.id, player_id: playerId, status, responded_at: new Date().toISOString() },
      { onConflict: 'training_id,player_id' }
    )
    if (error) return setMsg('No se pudo confirmar: ' + error.message)
    setMyRsvp(status)
    setMsg('✅ Respuesta guardada')
  }

  async function logout() {
    await supabase.auth.signOut()
    nav('/')
  }

  if (membership.loading) return <div className="p-6 text-slate-400">Cargando…</div>
  if (!membership.isMember) return <Navigate to="/coach" replace />
  // Coach que no está anotado como jugador: va al panel de coach
  if (!playerId) return <Navigate to={`/coach/team/${teamId}`} replace />
  if (loading) return <div className="p-6 text-slate-400">Cargando…</div>
  if (!team || !player) return <div className="p-6 text-red-400">No se pudo cargar el equipo</div>

  const isInjured = player.injured_until && player.injured_until >= toLocalDateStr()
  const canRsvp = next?.status === 'published'

  return (
    <div className="max-w-md mx-auto p-5 space-y-5">
      {/* HEADER */}
      <div className="flex justify-between items-center bg-slate-900 border border-slate-800 p-3 rounded-xl">
        <div className="flex items-center gap-3">
          {team.logo_url ? (
            <img src={team.logo_url} alt="Logo" className="w-10 h-10 rounded-full object-cover border border-slate-700" />
          ) : (
            <div className="w-10 h-10 rounded-full bg-slate-800 flex items-center justify-center text-xl border border-slate-700">🏈</div>
          )}
          <div>
            <p className="text-[10px] text-slate-500 uppercase tracking-wide">{team.name}</p>
            <span className="text-sm text-slate-300">
              Hola, <strong className="text-white">{player.name}</strong>
              {player.number != null && <span className="text-slate-500"> #{player.number}</span>}
            </span>
          </div>
        </div>
        <div className="flex gap-1">
          <button onClick={() => nav('/coach')} className="text-xs text-slate-400 hover:text-slate-200 px-2 py-1 bg-slate-800 rounded" title="Mis equipos">🏠</button>
          <button onClick={logout} className="text-xs text-slate-500 hover:text-slate-300 px-2 py-1 bg-slate-800 rounded">Salir</button>
        </div>
      </div>

      <PushPrompt />

      <CommsButtons teamId={teamId} isCoach={membership.isCoach} />

      <div className="grid grid-cols-2 gap-2">
        <button onClick={() => nav(`/team/${teamId}/playbook`)} className="py-3 rounded-xl bg-slate-900 border border-slate-800 hover:border-emerald-600 font-semibold transition">
          📘 Playbook
        </button>
        <button onClick={() => nav(`/team/${teamId}/quiz`)} className="py-3 rounded-xl bg-slate-900 border border-amber-800/70 hover:border-amber-500 font-semibold transition">
          🧠 Quiz
        </button>
        <button onClick={() => nav(`/team/${teamId}/calendario`)} className="col-span-2 py-2.5 rounded-xl bg-slate-900 border border-sky-800/70 hover:border-sky-500 text-sm font-semibold transition">
          📆 Calendario de la temporada
        </button>
      </div>

      <TeamLeagues teamId={teamId} isHead={false} playerId={playerId} />

      <MyProfileCard teamId={teamId} />
      {playerId && <PlayerEvolution playerId={playerId} title="📈 Mi evolución" defaultOpen={false} />}

      {membership.isCoach && (
        <button onClick={() => nav(`/coach/team/${teamId}`)} className="w-full text-xs py-2 rounded-lg bg-slate-900 border border-slate-800 text-slate-400 hover:text-slate-200">
          📋 Ir al panel de coach
        </button>
      )}

      {!next ? (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 text-center text-slate-400">
          No hay entrenamientos programados.
        </div>
      ) : (
        <>
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
            <p className="text-xs text-slate-500 uppercase tracking-wide">Próximo entrenamiento</p>
            <p className="text-lg font-semibold">
              {new Date(next.date + 'T00:00').toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' })}
              {next.start_time && ` · ${next.start_time.slice(0, 5)}`}
            </p>
            <div className="flex flex-wrap items-center gap-3 mb-2">
              {next.location && <p className="text-sm text-slate-400">📍 {next.location}</p>}
              <a
                href={getGoogleCalendarUrl(next, team.name)} target="_blank" rel="noreferrer"
                className="inline-flex items-center gap-2 bg-slate-800 hover:bg-slate-700 text-emerald-400 text-xs px-3 py-1.5 rounded-lg border border-slate-700 transition"
              >
                📅 Agendar
              </a>
            </div>
            {next.notes && <p className="text-xs text-slate-300 bg-slate-800/30 p-2 rounded whitespace-pre-line">{next.notes}</p>}
            <TrainingBlocks blocks={next.blocks} plays={linkedPlays} />
          </div>

          {/* ASISTENCIA Y LESIÓN */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
            <p className="text-xs text-slate-500 uppercase tracking-wide">¿Venís?</p>
            {isInjured ? (
              <div className="bg-rose-950/30 border border-rose-900 p-4 rounded-lg text-center">
                <p className="text-rose-400 font-bold mb-1 text-lg">🤕 Estás en recuperación</p>
                <p className="text-xs text-slate-400">El cuerpo técnico te marcó como lesionado hasta el {new Date(player.injured_until + 'T00:00').toLocaleDateString('es')}. ¡Recuperate pronto!</p>
              </div>
            ) : !canRsvp ? (
              <p className="text-sm text-slate-400 text-center">Este entrenamiento ya está cerrado.</p>
            ) : (
              <>
                {myRsvp && (
                  <p className="text-sm text-center mb-2">
                    Tu respuesta: <span className="font-bold text-emerald-400">{RSVP_LABEL[myRsvp]}</span>
                  </p>
                )}
                <div className="grid grid-cols-3 gap-2">
                  <button onClick={() => confirm('yes')} className={`py-3 rounded-lg font-semibold transition ${myRsvp === 'yes' ? 'bg-emerald-500 ring-2 ring-emerald-300' : 'bg-emerald-700 hover:bg-emerald-600'}`}>Sí</button>
                  <button onClick={() => confirm('maybe')} className={`py-3 rounded-lg font-semibold transition ${myRsvp === 'maybe' ? 'bg-amber-500 ring-2 ring-amber-300' : 'bg-amber-700 hover:bg-amber-600'}`}>Tal vez</button>
                  <button onClick={() => confirm('no')} className={`py-3 rounded-lg font-semibold transition ${myRsvp === 'no' ? 'bg-rose-500 ring-2 ring-rose-300' : 'bg-rose-800 hover:bg-rose-700'}`}>No</button>
                </div>
                {msg && <p className="text-sm text-emerald-400 text-center">{msg}</p>}
              </>
            )}
          </div>
        </>
      )}

      {/* HISTORIAL */}
      {history.length > 0 && (
        <div className="pt-4 space-y-2">
          <p className="text-xs text-slate-500 uppercase tracking-wide font-semibold">Entrenamientos anteriores</p>
          {history.map(h => (
            <div key={h.id} className="bg-slate-900 border border-slate-800 rounded-xl p-3 flex items-center justify-between gap-2">
              <div>
                <p className="text-sm font-medium">
                  {new Date(h.date + 'T00:00').toLocaleDateString('es', { weekday: 'short', day: 'numeric', month: 'short' })}
                  {h.start_time && ` · ${h.start_time.slice(0, 5)}`}
                </p>
                {h.location && <p className="text-xs text-slate-500">📍 {h.location}</p>}
              </div>
              <div className="text-right space-y-1">
                {h.attendance ? (
                  <span className={`text-xs font-semibold px-2 py-1 rounded ${ATTENDANCE_LABEL[h.attendance]?.cls}`}>{ATTENDANCE_LABEL[h.attendance]?.text}</span>
                ) : h.my_rsvp ? (
                  <span className="text-xs text-slate-400">Dijiste: {RSVP_LABEL[h.my_rsvp]}</span>
                ) : (
                  <span className="text-xs text-slate-600">Sin respuesta</span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
