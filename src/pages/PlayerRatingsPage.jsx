import { useEffect, useState } from 'react'
import { useParams, useNavigate, Navigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useMembership } from '../lib/membership'
import { SKILL_GROUPS, POSITIONS, aggregateRatings, avgsOnly, positionScore } from '../lib/skills'
import ScoreBar from '../components/ScoreBar'
import PlayerEvolution from '../components/PlayerEvolution'
import { toast } from '../lib/ui'

const OVERRIDE_VALUES = [1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5]

// /coach/team/:teamId/ratings/:playerId — calificar a un jugador
export default function PlayerRatingsPage() {
  const { teamId, playerId } = useParams()
  const nav = useNavigate()
  const m = useMembership(teamId)
  const [roster, setRoster] = useState([])        // para pasar al anterior / siguiente
  const [rows, setRows] = useState([])            // notas crudas de todos los coaches
  const [overrides, setOverrides] = useState({})  // { position: value }
  const [loading, setLoading] = useState(true)

  useEffect(() => { if (m.isCoach) load() }, [m.isCoach, playerId])

  async function load() {
    const [{ data: ps }, { data: r }, { data: ov }] = await Promise.all([
      supabase.from('players').select('id, name, number, position').eq('team_id', teamId).eq('active', true).order('name'),
      supabase.from('player_ratings').select('coach_id, skill, value').eq('player_id', playerId),
      supabase.from('position_overrides').select('position, value').eq('player_id', playerId),
    ])
    setRoster(ps || [])
    setRows((r || []).map(x => ({ ...x, player_id: playerId })))
    setOverrides(Object.fromEntries((ov || []).map(o => [o.position, Number(o.value)])))
    setLoading(false)
  }

  async function rate(skill, value) {
    const current = rows.find(r => r.coach_id === m.userId && r.skill === skill)?.value
    const others = rows.filter(r => !(r.coach_id === m.userId && r.skill === skill))
    if (current === value) {
      // Tocar la misma nota la borra
      setRows(others)
      const { error } = await supabase.from('player_ratings').delete().eq('player_id', playerId).eq('coach_id', m.userId).eq('skill', skill)
      if (error) { toast(error.message); load() }
      return
    }
    setRows([...others, { player_id: playerId, coach_id: m.userId, skill, value }])
    const { error } = await supabase.from('player_ratings').upsert(
      { player_id: playerId, coach_id: m.userId, skill, value, updated_at: new Date().toISOString() },
      { onConflict: 'player_id,coach_id,skill' }
    )
    if (error) { toast(error.message); load() }
  }

  async function setOverride(position, value) {
    if (value === '') {
      setOverrides(o => { const n = { ...o }; delete n[position]; return n })
      const { error } = await supabase.from('position_overrides').delete().eq('player_id', playerId).eq('position', position)
      if (error) { toast(error.message); load() }
      return
    }
    const v = Number(value)
    setOverrides(o => ({ ...o, [position]: v }))
    const { error } = await supabase.from('position_overrides').upsert(
      { player_id: playerId, position, value: v, set_by: m.userId, updated_at: new Date().toISOString() },
      { onConflict: 'player_id,position' }
    )
    if (error) { toast(error.message); load() }
  }

  if (m.loading) return <div className="p-6 text-slate-400">Cargando…</div>
  if (!m.isCoach) return <Navigate to={m.isMember ? `/team/${teamId}` : '/coach'} replace />
  if (loading) return <div className="p-6 text-slate-400">Cargando…</div>

  const idx = roster.findIndex(p => p.id === playerId)
  const player = roster[idx]
  if (!player) return <div className="p-6 text-red-400">Jugador no encontrado</div>
  const prev = roster[idx - 1], next = roster[idx + 1]

  const agg = aggregateRatings(rows)[playerId] || {}
  const avgs = avgsOnly(agg)
  const mine = Object.fromEntries(rows.filter(r => r.coach_id === m.userId).map(r => [r.skill, r.value]))

  return (
    <div className="max-w-xl mx-auto p-5 space-y-5">
      <div className="flex items-center justify-between">
        <button onClick={() => nav(`/coach/team/${teamId}/ratings`)} className="text-sm text-slate-400 hover:text-slate-200">← Ranking</button>
        <div className="flex gap-1">
          <button disabled={!prev} onClick={() => nav(`/coach/team/${teamId}/ratings/${prev.id}`, { replace: true })} className="text-xs px-3 py-1.5 rounded bg-slate-800 disabled:opacity-30">‹ Anterior</button>
          <button disabled={!next} onClick={() => nav(`/coach/team/${teamId}/ratings/${next.id}`, { replace: true })} className="text-xs px-3 py-1.5 rounded bg-slate-800 disabled:opacity-30">Siguiente ›</button>
        </div>
      </div>

      <div>
        <h1 className="text-2xl font-bold">{player.number != null && <span className="text-slate-500">#{player.number} </span>}{player.name}</h1>
        <p className="text-xs text-slate-500">Tus notas de 1 a 5. Tocá de nuevo la misma nota para borrarla. "Prom" es el promedio de todos los coaches.</p>
      </div>

      <PlayerEvolution key={playerId} playerId={playerId} defaultOpen={false} title="📈 Evolución mes a mes" />

      {SKILL_GROUPS.map(g => (
        <section key={g.key} className="bg-slate-900 border border-slate-800 rounded-xl p-3 space-y-3">
          <h2 className="text-sm font-semibold">{g.label}</h2>
          {g.skills.map(s => {
            const a = agg[s.key]
            return (
              <div key={s.key} className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm">{s.label}</p>
                    <p className="text-[10px] text-slate-500 truncate">{s.hint}</p>
                  </div>
                  <span className="text-[11px] text-slate-400 whitespace-nowrap">
                    {a ? <>Prom <strong className="text-slate-200">{a.avg.toFixed(1)}</strong> ({a.n})</> : 'Sin notas'}
                  </span>
                </div>
                <div className="grid grid-cols-5 gap-1.5">
                  {[1, 2, 3, 4, 5].map(v => (
                    <button
                      key={v} onClick={() => rate(s.key, v)}
                      className={`h-10 rounded-lg text-sm font-bold transition ${mine[s.key] === v
                        ? 'bg-emerald-600 text-white ring-2 ring-emerald-300'
                        : mine[s.key] != null && v < mine[s.key] ? 'bg-emerald-900/60 text-emerald-200' : 'bg-slate-800 text-slate-400 hover:bg-slate-700'}`}
                    >{v}</button>
                  ))}
                </div>
              </div>
            )
          })}
        </section>
      ))}

      <section className="bg-slate-900 border border-slate-800 rounded-xl p-3 space-y-3">
        <div>
          <h2 className="text-sm font-semibold">🎯 Puntaje por posición</h2>
          <p className="text-[11px] text-slate-500">Se sugiere solo con las habilidades. Si querés, ajustalo a mano: el ajuste lo comparten todos los coaches.</p>
        </div>
        {['offense', 'defense'].map(side => (
          <div key={side} className="space-y-2">
            <p className="text-[11px] text-slate-500 uppercase tracking-wide">{side === 'offense' ? 'Ofensiva' : 'Defensa'}</p>
            {POSITIONS.filter(p => p.side === side).map(p => {
              const suggested = positionScore(p, avgs)
              const manual = overrides[p.key]
              return (
                <div key={p.key} className="flex items-center gap-2">
                  <span className="w-28 text-sm truncate">{p.label}</span>
                  <div className="flex-1"><ScoreBar value={manual ?? suggested} /></div>
                  <select
                    value={manual ?? ''} onChange={e => setOverride(p.key, e.target.value)}
                    className={`w-20 px-1 py-1 rounded text-xs border ${manual != null ? 'bg-amber-900/40 border-amber-700 text-amber-200' : 'bg-slate-800 border-slate-700 text-slate-400'}`}
                    title={suggested != null ? `Sugerido: ${suggested.toFixed(1)}` : 'Sin notas'}
                  >
                    <option value="">Auto</option>
                    {OVERRIDE_VALUES.map(v => <option key={v} value={v}>✋ {v.toFixed(1)}</option>)}
                  </select>
                </div>
              )
            })}
          </div>
        ))}
      </section>

      {next && (
        <button onClick={() => nav(`/coach/team/${teamId}/ratings/${next.id}`, { replace: true })} className="w-full py-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 font-semibold">
          Siguiente: {next.name} ›
        </button>
      )}
    </div>
  )
}
