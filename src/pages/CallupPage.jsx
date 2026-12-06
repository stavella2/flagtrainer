import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams, Navigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useMembership } from '../lib/membership'
import { toast, confirmDialog, promptDialog } from '../lib/ui'
import { toLocalDateStr } from '../lib/utils'
import { fmtMatchDate } from '../lib/league'
import PlayCaller from '../components/PlayCaller'

const CALL_STATUS = {
  called:    { icon: '⏳', label: 'Sin responder', cls: 'bg-slate-800 text-slate-300' },
  confirmed: { icon: '✅', label: 'Va',            cls: 'bg-emerald-900 text-emerald-200' },
  declined:  { icon: '❌', label: 'No puede',      cls: 'bg-rose-900 text-rose-200' },
}

// /team/:teamId/partido/:matchId — convocatoria del equipo para un partido de liga
export default function CallupPage() {
  const { teamId, matchId } = useParams()
  const nav = useNavigate()
  const m = useMembership(teamId)
  const [match, setMatch] = useState(undefined)
  const [list, setList] = useState([])           // convocados (con nombre)
  const [roster, setRoster] = useState([])       // solo coaches: plantel completo
  const [picked, setPicked] = useState(null)     // solo coaches: selección en edición (Set)
  const [saving, setSaving] = useState(false)
  const [caller, setCaller] = useState(false)

  useEffect(() => { if (m.isMember) load() }, [m.isMember, matchId])

  async function load() {
    const [{ data: ms }, { data: cl }] = await Promise.all([
      supabase.rpc('team_matches', { p_team: teamId }),
      supabase.rpc('match_callup_list', { p_match: matchId, p_team: teamId }),
    ])
    const mt = (ms || []).find(x => x.id === matchId) || null
    setMatch(mt)
    setList(cl || [])
    if (m.isCoach && mt) {
      const [{ data: ps }, { data: reg }] = await Promise.all([
        supabase.from('players').select('id, name, number, injured_until').eq('team_id', teamId).eq('active', true).order('number', { nullsFirst: false }).order('name'),
        supabase.rpc('league_team_roster', { p_league: mt.league_id, p_team: teamId }),
      ])
      const regMap = Object.fromEntries((reg || []).map(r => [r.id, r.reg]))
      setRoster((ps || []).map(p => ({ ...p, reg: regMap[p.id] ?? null })))
      setPicked(new Set((cl || []).map(c => c.player_id)))
    }
  }

  const byPlayer = useMemo(() => Object.fromEntries(list.map(c => [c.player_id, c])), [list])
  const usesReg = roster.some(p => p.reg)
  const dirty = picked && (picked.size !== list.length || list.some(c => !picked.has(c.player_id)))

  async function saveCallup() {
    const current = new Set(list.map(c => c.player_id))
    const add = [...picked].filter(id => !current.has(id))
    const remove = [...current].filter(id => !picked.has(id))
    if (remove.length && !(await confirmDialog(`¿Sacar ${remove.length} jugador${remove.length > 1 ? 'es' : ''} de la convocatoria?`, { okText: 'Sí, sacar' }))) return
    setSaving(true)
    if (add.length) {
      const { error } = await supabase.from('match_callups').insert(add.map(player_id => ({ match_id: matchId, player_id, team_id: teamId })))
      if (error) { setSaving(false); return toast(error.message) }
    }
    if (remove.length) {
      const { error } = await supabase.from('match_callups').delete().eq('match_id', matchId).in('player_id', remove)
      if (error) { setSaving(false); return toast(error.message) }
    }
    setSaving(false)
    toast(add.length ? `📣 Convocatoria guardada. Les llegó el aviso a ${add.length} jugador${add.length > 1 ? 'es' : ''}.` : '✅ Convocatoria guardada')
    load()
  }

  async function respond(status) {
    let note = null
    if (status === 'declined') {
      note = await promptDialog('¿Querés avisar por qué? (opcional)', { placeholder: 'Ej: estoy de viaje' })
      if (note === null) return
    }
    const { error } = await supabase.rpc('respond_callup', { p_match: matchId, p_status: status, p_note: note })
    if (error) return toast(error.message)
    toast(status === 'confirmed' ? '💪 ¡Anotado! Nos vemos en la cancha' : 'Gracias por avisar')
    load()
  }

  if (m.loading || match === undefined) return <div className="p-6 text-slate-400">Cargando…</div>
  if (!m.isMember) return <Navigate to="/coach" replace />
  if (!match) return <div className="p-6 text-slate-400">No encontramos el partido.</div>

  const home = match.home_team_id === teamId
  const rival = home ? match.away : match.home
  const past = match.date && match.date < toLocalDateStr()
  const mine = m.playerId ? byPlayer[m.playerId] : null
  const counts = { confirmed: 0, declined: 0, called: 0 }
  list.forEach(c => { counts[c.status]++ })
  const injured = (p) => p.injured_until && p.injured_until >= (match.date || toLocalDateStr())

  return (
    <div className="max-w-xl mx-auto p-5 space-y-4 pb-24">
      {caller && <PlayCaller teamId={teamId} onClose={() => setCaller(false)} canLog matchId={matchId} title={`vs ${rival}`} />}
      <button onClick={() => nav(m.isCoach ? `/coach/team/${teamId}` : `/team/${teamId}`)} className="text-sm text-slate-400 hover:text-slate-200">← Volver</button>

      <div className="bg-gradient-to-b from-sky-950/70 to-slate-900 border border-sky-900 rounded-2xl p-4">
        <p className="text-xs text-sky-300 uppercase tracking-wide">{match.league}{match.round && ` · ${match.round}`}</p>
        <h1 className="text-2xl font-bold">🏈 vs {rival}</h1>
        <p className="text-sm text-slate-300">{fmtMatchDate(match, { weekday: 'long', day: 'numeric', month: 'long' })}{match.place && ` · ${match.place}`}</p>
        <p className="text-xs text-slate-400">{home ? 'Local' : 'Visitante'}</p>
        <div className="flex flex-wrap gap-2 mt-3">
          <button onClick={() => nav(`/liga/${match.league_id}/partido/${match.id}`)} className="text-xs px-3 py-1.5 rounded-lg bg-slate-800">🏆 Ver en la liga</button>
          {m.isCoach && <button onClick={() => setCaller(true)} className="text-xs px-3 py-1.5 rounded-lg bg-violet-800 font-semibold">📣 Llamador del partido</button>}
        </div>
      </div>

      {/* Jugador: su respuesta */}
      {mine && !past && (
        <div className={`rounded-xl p-4 border space-y-3 ${mine.status === 'called' ? 'bg-amber-950/40 border-amber-700' : 'bg-slate-900 border-slate-800'}`}>
          <p className="font-semibold">{mine.status === 'called' ? '📣 ¡Estás convocado! ¿Vas?' : mine.status === 'confirmed' ? '✅ Confirmaste que vas' : '❌ Avisaste que no podés'}</p>
          <div className="grid grid-cols-2 gap-2">
            <button onClick={() => respond('confirmed')} className={`py-2.5 rounded-lg font-semibold ${mine.status === 'confirmed' ? 'bg-emerald-600' : 'bg-slate-800'}`}>💪 Voy</button>
            <button onClick={() => respond('declined')} className={`py-2.5 rounded-lg font-semibold ${mine.status === 'declined' ? 'bg-rose-700' : 'bg-slate-800'}`}>No puedo</button>
          </div>
        </div>
      )}
      {m.playerId && !mine && !m.isCoach && <p className="text-sm text-slate-400 bg-slate-900 border border-slate-800 rounded-xl p-3">Todavía no estás en la convocatoria de este partido.</p>}

      <div className="flex gap-2 text-xs">
        <span className="px-2 py-1 rounded bg-slate-800">👥 {list.length} convocados</span>
        <span className={`px-2 py-1 rounded ${CALL_STATUS.confirmed.cls}`}>✅ {counts.confirmed}</span>
        <span className={`px-2 py-1 rounded ${CALL_STATUS.declined.cls}`}>❌ {counts.declined}</span>
        <span className={`px-2 py-1 rounded ${CALL_STATUS.called.cls}`}>⏳ {counts.called}</span>
      </div>

      {m.isCoach && picked ? (
        <section className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
          <div className="flex items-center justify-between px-3 py-2 border-b border-slate-800">
            <p className="text-sm font-semibold">Elegí a los convocados</p>
            <div className="flex gap-1">
              <button onClick={() => setPicked(new Set(roster.filter(p => !injured(p) && (!usesReg || p.reg === 'enabled')).map(p => p.id)))} className="text-[11px] px-2 py-1 rounded bg-slate-800">Todos los disponibles</button>
              <button onClick={() => setPicked(new Set())} className="text-[11px] px-2 py-1 rounded bg-slate-800">Ninguno</button>
            </div>
          </div>
          <div className="divide-y divide-slate-800/70">
            {roster.map(p => {
              const on = picked.has(p.id)
              const c = byPlayer[p.id]
              return (
                <button key={p.id} onClick={() => setPicked(s => { const n = new Set(s); n.has(p.id) ? n.delete(p.id) : n.add(p.id); return n })}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 text-left ${on ? 'bg-emerald-950/30' : ''}`}>
                  <span className={`w-6 h-6 rounded-md border-2 flex items-center justify-center text-sm ${on ? 'bg-emerald-600 border-emerald-500' : 'border-slate-600'}`}>{on && '✓'}</span>
                  <span className="flex-1 min-w-0">
                    <span className="block truncate">{p.number != null && <span className="text-slate-500">#{p.number} </span>}{p.name}</span>
                    <span className="block text-[11px]">
                      {injured(p) && <span className="text-rose-300 mr-2">🤕 lesionado</span>}
                      {usesReg && p.reg !== 'enabled' && <span className="text-amber-300 mr-2">⚠️ no habilitado</span>}
                      {c?.note && <span className="text-slate-400">“{c.note}”</span>}
                    </span>
                  </span>
                  {c && <span className={`text-[11px] px-1.5 py-0.5 rounded whitespace-nowrap ${CALL_STATUS[c.status].cls}`}>{CALL_STATUS[c.status].icon} {CALL_STATUS[c.status].label}</span>}
                </button>
              )
            })}
          </div>
        </section>
      ) : list.length > 0 && (
        <section className="bg-slate-900 border border-slate-800 rounded-xl divide-y divide-slate-800/70">
          {list.map(c => (
            <div key={c.player_id} className="flex items-center gap-2 px-3 py-2">
              <span className="flex-1 min-w-0 truncate">{c.number != null && <span className="text-slate-500">#{c.number} </span>}{c.name}</span>
              <span className={`text-[11px] px-1.5 py-0.5 rounded ${CALL_STATUS[c.status].cls}`}>{CALL_STATUS[c.status].icon} {CALL_STATUS[c.status].label}</span>
            </div>
          ))}
        </section>
      )}

      {m.isCoach && dirty && (
        <div className="fixed bottom-3 inset-x-3 z-30 flex justify-center">
          <button onClick={saveCallup} disabled={saving} className="max-w-xl w-full py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 font-bold shadow-2xl disabled:opacity-50">
            {saving ? 'Guardando…' : `📣 Guardar convocatoria (${picked.size}) y avisar`}
          </button>
        </div>
      )}
    </div>
  )
}
