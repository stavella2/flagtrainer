import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { toast } from '../lib/ui'
import { fmtMatchDate } from '../lib/league'
import { toLocalDateStr } from '../lib/utils'

// Ligas del equipo: invitaciones (el head coach las acepta), ligas y próximo partido.
// No muestra nada si el equipo no está en ninguna liga.
export default function TeamLeagues({ teamId, isHead, isCoach = false, playerId = null }) {
  const nav = useNavigate()
  const [leagues, setLeagues] = useState(null)
  const [next, setNext] = useState(null)
  const [last, setLast] = useState(null)
  const [callups, setCallups] = useState([])   // convocatoria del próximo partido

  useEffect(() => { load() }, [teamId])

  async function load() {
    const [{ data: l }, { data: ms }] = await Promise.all([
      supabase.rpc('team_leagues', { p_team: teamId }),
      supabase.rpc('team_matches', { p_team: teamId }),
    ])
    setLeagues(l || [])
    const today = toLocalDateStr()
    const list = (ms || []).filter(x => x.status !== 'cancelled')
    const nx = list.find(x => x.status !== 'played' && x.date && x.date >= today) || null
    setNext(nx)
    if (nx) supabase.rpc('match_callup_list', { p_match: nx.id, p_team: teamId }).then(({ data }) => setCallups(data || []))
    setLast([...list].reverse().find(x => x.status === 'played') || null)
  }

  async function respond(l, accept) {
    const { error } = await supabase.rpc('respond_league_invite', { p_league: l.league_id, p_team: teamId, p_accept: accept })
    if (error) return toast(error.message)
    toast(accept ? `✅ Ya están en ${l.name}` : 'Invitación rechazada')
    load()
  }

  if (!leagues || !leagues.length) return null
  const invites = leagues.filter(l => l.status === 'invited')
  const mine = leagues.filter(l => l.status === 'accepted')

  const rival = (mt) => mt.home_team_id === teamId ? mt.away : mt.home
  const res = last && (() => {
    const home = last.home_team_id === teamId
    const a = home ? last.home_score : last.away_score, b = home ? last.away_score : last.home_score
    return { a, b, r: a > b ? 'Ganamos' : a < b ? 'Perdimos' : 'Empatamos' }
  })()

  return (
    <div className="space-y-2">
      {invites.map(l => (
        <div key={l.league_id} className="bg-amber-950/40 border border-amber-800 rounded-xl p-3 space-y-2">
          <p className="text-sm">📨 <b>{l.federation}</b> invitó al equipo a <b>{l.name}</b>{l.season && ` (${l.season})`}</p>
          {isHead ? (
            <div className="flex gap-2">
              <button onClick={() => respond(l, true)} className="flex-1 py-1.5 rounded-lg bg-emerald-600 text-sm font-semibold">✓ Aceptar</button>
              <button onClick={() => respond(l, false)} className="px-3 py-1.5 rounded-lg bg-slate-800 text-sm text-slate-300">Rechazar</button>
            </div>
          ) : <p className="text-xs text-slate-400">La tiene que aceptar el head coach.</p>}
        </div>
      ))}

      {mine.length > 0 && (
        <div className="bg-slate-900 border border-sky-900 rounded-xl p-3 space-y-2">
          {next && (() => {
            const mine = playerId && callups.find(c => c.player_id === playerId)
            const ok = callups.filter(c => c.status === 'confirmed').length
            return (
              <button onClick={() => nav(`/team/${teamId}/partido/${next.id}`)} className="w-full text-left">
                <p className="text-[11px] text-sky-300 uppercase tracking-wide">Próximo partido</p>
                <p className="font-semibold">🏈 vs {rival(next)}</p>
                <p className="text-xs text-slate-400">{fmtMatchDate(next)}{next.place && ` · ${next.place}`}</p>
                {mine?.status === 'called' && <p className="mt-1.5 text-sm px-2 py-1.5 rounded-lg bg-amber-900/60 text-amber-100 font-semibold">📣 ¡Estás convocado! Tocá para confirmar</p>}
                {mine?.status === 'confirmed' && <p className="mt-1 text-xs text-emerald-300">✅ Confirmaste que vas</p>}
                {mine?.status === 'declined' && <p className="mt-1 text-xs text-rose-300">❌ Avisaste que no podés</p>}
                {isCoach && (
                  <p className="mt-1 text-xs text-slate-300">
                    {callups.length ? `📣 ${callups.length} convocados · ✅ ${ok} confirmaron` : '📣 Armá la convocatoria ›'}
                  </p>
                )}
              </button>
            )
          })()}
          {res && (
            <button onClick={() => nav(`/liga/${last.league_id}/partido/${last.id}`)} className="w-full text-left text-xs text-slate-400">
              Último: {res.r} {res.a}-{res.b} vs {rival(last)}
            </button>
          )}
          <div className="flex flex-wrap gap-1.5">
            {mine.map(l => (
              <button key={l.league_id} onClick={() => nav(`/liga/${l.league_id}`)} className="text-xs px-2.5 py-1.5 rounded-lg bg-sky-900/60 hover:bg-sky-800/60 text-sky-100">
                🏆 {l.name}{l.season && ` ${l.season}`} ›
              </button>
            ))}
          </div>
          {isCoach ? (
            <div className="flex flex-wrap gap-1.5">
              {mine.map(l => (
                <button key={l.league_id} onClick={() => nav(`/liga/${l.league_id}?tab=fichas`)} className="text-xs px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700">
                  🪪 Fichas{mine.length > 1 ? ` · ${l.name}` : ''}: inscripción, aptos y cuotas ›
                </button>
              ))}
            </div>
          ) : (
            <button onClick={() => nav(`/team/${teamId}/habilitacion`)} className="w-full text-left text-sm px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700">
              🪪 Mi habilitación: apto médico y cuotas ›
            </button>
          )}
        </div>
      )}
    </div>
  )
}
