import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams, Navigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useMembership } from '../lib/membership'
import { toLocalDateStr } from '../lib/utils'
import { googleCalendarUrl, downloadIcs } from '../lib/league'

// /team/:teamId/calendario — temporada del equipo: entrenamientos + partidos de liga
export default function CalendarPage() {
  const { teamId } = useParams()
  const nav = useNavigate()
  const m = useMembership(teamId)
  const [team, setTeam] = useState(null)
  const [events, setEvents] = useState(null)
  const [showPast, setShowPast] = useState(false)
  const [filter, setFilter] = useState('all')   // all | trainings | matches

  useEffect(() => { if (m.isMember) load() }, [m.isMember, teamId])

  async function load() {
    const [{ data: t }, { data: tr }, { data: ms }] = await Promise.all([
      supabase.from('teams').select('id, name').eq('id', teamId).single(),
      supabase.from('trainings').select('id, date, start_time, location, notes, status').eq('team_id', teamId).neq('status', 'draft'),
      supabase.rpc('team_matches', { p_team: teamId }),
    ])
    setTeam(t)
    const name = t?.name || 'Equipo'
    const list = [
      ...(tr || []).map(x => ({
        id: `t-${x.id}`, kind: 'training', raw: x, date: x.date, start_time: x.start_time?.slice(0, 5),
        title: `🏃 Entrenamiento · ${name}`, short: 'Entrenamiento', location: x.location, details: x.notes || '', minutes: 90,
      })),
      ...(ms || []).filter(x => x.status !== 'cancelled').map(x => {
        const home = x.home_team_id === teamId
        const rival = home ? x.away : x.home
        const played = x.status === 'played'
        const mine = home ? x.home_score : x.away_score, theirs = home ? x.away_score : x.home_score
        return {
          id: `m-${x.id}`, kind: 'match', raw: x, date: x.date, start_time: x.start_time?.slice(0, 5),
          title: `🏈 ${name} vs ${rival}`, short: `vs ${rival}`, location: x.place, minutes: 120,
          details: `${x.league}${x.round ? ' · ' + x.round : ''}${home ? ' · Local' : ' · Visitante'}`,
          result: played ? { mine, theirs, r: mine > theirs ? 'G' : mine < theirs ? 'P' : 'E' } : null,
          postponed: x.status === 'postponed',
        }
      }),
    ].sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999') || (a.start_time || '').localeCompare(b.start_time || ''))
    setEvents(list)
  }

  const today = toLocalDateStr()
  const visible = useMemo(() => (events || [])
    .filter(e => filter === 'all' || (filter === 'matches' ? e.kind === 'match' : e.kind === 'training'))
    .filter(e => showPast ? (e.date && e.date < today) : (!e.date || e.date >= today)), [events, filter, showPast, today])
  const upcoming = (events || []).filter(e => e.date && e.date >= today)

  // Agrupado por mes
  const months = []
  for (const e of (showPast ? [...visible].reverse() : visible)) {
    const key = e.date ? e.date.slice(0, 7) : 'sin-fecha'
    let g = months.find(x => x.key === key)
    if (!g) months.push(g = { key, items: [] })
    g.items.push(e)
  }
  const monthName = (key) => {
    if (key === 'sin-fecha') return 'Fecha a confirmar'
    const t = new Date(key + '-15T12:00').toLocaleDateString('es-AR', { month: 'long', year: 'numeric' })
    return t.charAt(0).toUpperCase() + t.slice(1)
  }

  if (m.loading) return <div className="p-6 text-slate-400">Cargando…</div>
  if (!m.isMember) return <Navigate to="/coach" replace />
  if (!events) return <div className="p-6 text-slate-400">Armando el calendario…</div>

  const chip = (key, label) => (
    <button onClick={() => setFilter(key)} className={`px-3 py-1.5 rounded-full text-xs ${filter === key ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-300'}`}>{label}</button>
  )

  return (
    <div className="max-w-xl mx-auto p-5 space-y-4">
      <button onClick={() => nav(m.isCoach ? `/coach/team/${teamId}` : `/team/${teamId}`)} className="text-sm text-slate-400 hover:text-slate-200">← {team?.name}</button>
      <h1 className="text-2xl font-bold">📆 Calendario de la temporada</h1>

      <button onClick={() => downloadIcs(upcoming, `${(team?.name || 'equipo').replace(/\W+/g, '_')}.ics`, `FlagTrainer · ${team?.name}`)}
        disabled={!upcoming.length}
        className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 font-semibold disabled:opacity-40">
        📲 Agregar todo al calendario del celu ({upcoming.length})
      </button>
      <p className="text-[11px] text-slate-500 -mt-2">Baja un archivo con todos los próximos entrenamientos y partidos: abrilo y tu celular te ofrece agregarlos. Si después cambia algo, volvé a bajarlo (no se duplican).</p>

      <div className="flex gap-1.5 flex-wrap items-center">
        {chip('all', 'Todo')}
        {chip('matches', '🏈 Partidos')}
        {chip('trainings', '🏃 Entrenamientos')}
        <button onClick={() => setShowPast(p => !p)} className="ml-auto text-xs text-slate-400">{showPast ? '⏩ Ver próximos' : '⏪ Ver anteriores'}</button>
      </div>

      {months.length === 0 && (
        <p className="text-sm text-slate-500 bg-slate-900 border border-slate-800 rounded-xl p-4">
          {showPast ? 'No hay nada anterior.' : 'No hay nada programado todavía.'}
        </p>
      )}

      {months.map(g => (
        <section key={g.key} className="space-y-2">
          <h2 className="text-xs text-slate-400 uppercase tracking-wide">{monthName(g.key)}</h2>
          {g.items.map(e => <EventRow key={e.id} e={e} teamId={teamId} isCoach={m.isCoach} nav={nav} past={showPast} />)}
        </section>
      ))}
    </div>
  )
}

function EventRow({ e, teamId, isCoach, nav, past }) {
  const d = e.date ? new Date(e.date + 'T12:00') : null
  const isMatch = e.kind === 'match'
  const open = () => {
    if (isMatch) nav(`/liga/${e.raw.league_id}/partido/${e.raw.id}`)
    else if (isCoach) nav(`/coach/team/${teamId}/training/${e.raw.id}`)
  }
  const cal = !past && googleCalendarUrl(e)
  const res = e.result
  return (
    <div className={`flex items-stretch gap-3 rounded-xl border p-2.5 ${isMatch ? 'bg-sky-950/30 border-sky-900' : 'bg-slate-900 border-slate-800'}`}>
      <button onClick={open} className="flex items-stretch gap-3 flex-1 min-w-0 text-left">
        <div className={`w-12 shrink-0 rounded-lg flex flex-col items-center justify-center ${isMatch ? 'bg-sky-900/60' : 'bg-slate-800'}`}>
          {d ? <>
            <span className="text-[10px] uppercase text-slate-400 leading-none">{d.toLocaleDateString('es-AR', { weekday: 'short' }).replace('.', '')}</span>
            <span className="text-xl font-bold leading-tight">{d.getDate()}</span>
          </> : <span className="text-lg">?</span>}
        </div>
        <div className="min-w-0 flex-1 py-0.5">
          <p className="font-semibold truncate">{isMatch ? `🏈 ${e.short}` : '🏃 Entrenamiento'}</p>
          <p className="text-xs text-slate-400 truncate">
            {[e.start_time, e.location].filter(Boolean).join(' · ') || 'Horario a confirmar'}
          </p>
          {isMatch && <p className="text-[11px] text-slate-500 truncate">{e.details}{e.postponed && ' · ⚠️ Postergado'}</p>}
        </div>
      </button>
      {res ? (
        <span className={`self-center text-sm font-bold px-2 py-1 rounded-lg tabular-nums ${res.r === 'G' ? 'bg-emerald-900 text-emerald-300' : res.r === 'P' ? 'bg-rose-900 text-rose-300' : 'bg-slate-700 text-slate-200'}`}>
          {res.r} {res.mine}-{res.theirs}
        </span>
      ) : cal && (
        <a href={cal} target="_blank" rel="noreferrer" title="Agregar a Google Calendar" className="self-center text-lg px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700">📅</a>
      )}
    </div>
  )
}
