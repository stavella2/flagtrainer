import { useEffect, useState } from 'react'
import { useParams, useNavigate, Navigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useMembership } from '../lib/membership'
import { toLocalDateStr } from '../lib/utils'
import {
  POSITIONS, ALL_SKILLS, VISIBILITY, aggregateRatings, avgsOnly,
  finalPositionScore, positionCoverage,
} from '../lib/skills'
import ScoreBar from '../components/ScoreBar'
import { toast } from '../lib/ui'

// /coach/team/:teamId/ratings — ranking por posición y estado de las calificaciones
export default function RatingsPage() {
  const { teamId } = useParams()
  const nav = useNavigate()
  const m = useMembership(teamId)
  const [team, setTeam] = useState(null)
  const [players, setPlayers] = useState([])
  const [agg, setAgg] = useState({})            // { player_id: { skill: {avg, n} } }
  const [myCount, setMyCount] = useState({})    // { player_id: cuántas habilidades califiqué yo }
  const [overrides, setOverrides] = useState({})// { player_id: { position: value } }
  const [tab, setTab] = useState('positions')
  const [pos, setPos] = useState('qb')
  const [loading, setLoading] = useState(true)

  useEffect(() => { if (m.isCoach) load() }, [m.isCoach, teamId])

  async function load() {
    const [{ data: t }, { data: ps }] = await Promise.all([
      supabase.from('teams').select('id, name, ratings_visibility').eq('id', teamId).single(),
      supabase.from('players').select('id, name, number, position, injured_until').eq('team_id', teamId).eq('active', true).order('name'),
    ])
    const ids = (ps || []).map(p => p.id)
    const [{ data: rows }, { data: ov }] = ids.length
      ? await Promise.all([
          supabase.from('player_ratings').select('player_id, coach_id, skill, value').in('player_id', ids),
          supabase.from('position_overrides').select('player_id, position, value').in('player_id', ids),
        ])
      : [{ data: [] }, { data: [] }]

    const mine = {}
    for (const r of rows || []) if (r.coach_id === m.userId) mine[r.player_id] = (mine[r.player_id] || 0) + 1
    const ovMap = {}
    for (const o of ov || []) (ovMap[o.player_id] ||= {})[o.position] = Number(o.value)

    setTeam(t); setPlayers(ps || []); setAgg(aggregateRatings(rows || [])); setMyCount(mine); setOverrides(ovMap)
    setLoading(false)
  }

  async function setVisibility(value) {
    setTeam(t => ({ ...t, ratings_visibility: value }))
    const { error } = await supabase.from('teams').update({ ratings_visibility: value }).eq('id', teamId)
    if (error) { toast(error.message); load() }
  }

  if (m.loading) return <div className="p-6 text-slate-400">Cargando…</div>
  if (!m.isCoach) return <Navigate to={m.isMember ? `/team/${teamId}` : '/coach'} replace />
  if (loading) return <div className="p-6 text-slate-400">Cargando ranking…</div>

  const today = toLocalDateStr()
  const position = POSITIONS.find(p => p.key === pos)
  const ranked = players
    .map(p => {
      const avgs = avgsOnly(agg[p.id])
      return {
        ...p,
        score: finalPositionScore(position, avgs, overrides[p.id]),
        manual: overrides[p.id]?.[position.key] != null,
        coverage: positionCoverage(position, avgs),
      }
    })
    .sort((a, b) => (b.score ?? -1) - (a.score ?? -1))

  const chip = (p) => (
    <button key={p.key} onClick={() => setPos(p.key)} className={`px-3 py-1.5 rounded-full text-xs font-medium transition ${pos === p.key ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`}>{p.label}</button>
  )

  return (
    <div className="max-w-2xl mx-auto p-5 space-y-4">
      <button onClick={() => nav(`/coach/team/${teamId}`)} className="text-sm text-slate-400 hover:text-slate-200">← Volver</button>
      <div>
        <p className="text-xs text-slate-500 uppercase tracking-wide">{team?.name}</p>
        <h1 className="text-2xl font-bold">📊 Habilidades y ranking</h1>
      </div>

      {/* Qué ven los jugadores */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-3 flex flex-wrap items-center gap-2">
        <span className="text-sm text-slate-300">👀 Los jugadores:</span>
        {m.isHead ? (
          <select value={team.ratings_visibility} onChange={e => setVisibility(e.target.value)} className="px-2 py-1.5 rounded bg-slate-800 border border-slate-700 text-sm">
            {VISIBILITY.map(v => <option key={v.value} value={v.value}>{v.label}</option>)}
          </select>
        ) : (
          <span className="text-sm font-medium">{VISIBILITY.find(v => v.value === team.ratings_visibility)?.label}</span>
        )}
        <span className="text-[11px] text-slate-500 w-full">Cada jugador ve solo lo suyo y el promedio, nunca la nota de cada coach ni la de sus compañeros.{!m.isHead && ' Lo cambia el Head Coach.'}</span>
      </div>

      <div className="flex gap-2">
        <button onClick={() => setTab('positions')} className={`flex-1 py-2 rounded-lg text-sm font-medium ${tab === 'positions' ? 'bg-emerald-600' : 'bg-slate-800 text-slate-300'}`}>🏆 Por posición</button>
        <button onClick={() => setTab('roster')} className={`flex-1 py-2 rounded-lg text-sm font-medium ${tab === 'roster' ? 'bg-emerald-600' : 'bg-slate-800 text-slate-300'}`}>👥 Calificar plantel</button>
      </div>

      {players.length === 0 && <p className="text-sm text-slate-500 text-center py-8">No hay jugadores activos en el plantel.</p>}

      {/* ---------- RANKING POR POSICIÓN ---------- */}
      {tab === 'positions' && players.length > 0 && (
        <>
          <div className="space-y-2">
            <div className="flex flex-wrap gap-1.5 items-center"><span className="text-[11px] text-slate-500 w-16">Ofensiva</span>{POSITIONS.filter(p => p.side === 'offense').map(chip)}</div>
            <div className="flex flex-wrap gap-1.5 items-center"><span className="text-[11px] text-slate-500 w-16">Defensa</span>{POSITIONS.filter(p => p.side === 'defense').map(chip)}</div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-xl divide-y divide-slate-800">
            {ranked.map((p, i) => {
              const injured = p.injured_until && p.injured_until >= today
              return (
                <button key={p.id} onClick={() => nav(`/coach/team/${teamId}/ratings/${p.id}`)} className="w-full flex items-center gap-3 px-3 py-2.5 hover:bg-slate-800/60 text-left">
                  <span className={`w-6 text-center text-sm font-bold ${i < 3 && p.score != null ? 'text-amber-400' : 'text-slate-500'}`}>{p.score == null ? '·' : i + 1}</span>
                  <div className="w-36 sm:w-48 min-w-0">
                    <p className="text-sm font-medium truncate">
                      {p.number != null && <span className="text-slate-500">#{p.number} </span>}{p.name}
                      {injured && <span title="Lesionado"> 🤕</span>}
                    </p>
                    <p className="text-[10px] text-slate-500">
                      {p.manual ? '✋ ajustado a mano' : p.score == null ? 'sin notas' : p.coverage < 0.6 ? '⚠️ pocas notas' : 'sugerido'}
                    </p>
                  </div>
                  <div className="flex-1"><ScoreBar value={p.score} /></div>
                </button>
              )
            })}
          </div>
          <p className="text-[11px] text-slate-500">
            {position.label}: se calcula con {Object.keys(position.weights).map(k => ALL_SKILLS.find(s => s.key === k)?.label).join(', ')}.
          </p>
        </>
      )}

      {/* ---------- PLANTEL ---------- */}
      {tab === 'roster' && players.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs text-slate-400">Tocá un jugador para calificarlo. Tu progreso: habilidades que calificaste vos.</p>
          {players.map(p => {
            const done = myCount[p.id] || 0
            // Cantidad de coaches que lo calificaron (el máximo entre sus habilidades)
            const maxN = Math.max(0, ...Object.values(agg[p.id] || {}).map(s => s.n))
            const avgs = avgsOnly(agg[p.id])
            const best = POSITIONS
              .map(po => ({ po, s: finalPositionScore(po, avgs, overrides[p.id]) }))
              .filter(x => x.s != null)
              .sort((a, b) => b.s - a.s)
              .slice(0, 2)
            return (
              <button key={p.id} onClick={() => nav(`/coach/team/${teamId}/ratings/${p.id}`)} className="w-full bg-slate-900 border border-slate-800 rounded-xl p-3 hover:border-emerald-600 text-left space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-medium">{p.number != null && <span className="text-slate-500">#{p.number} </span>}{p.name}</p>
                  <span className={`text-[11px] px-2 py-0.5 rounded-full ${done >= ALL_SKILLS.length ? 'bg-emerald-900 text-emerald-300' : done > 0 ? 'bg-amber-900 text-amber-300' : 'bg-slate-800 text-slate-400'}`}>
                    {done}/{ALL_SKILLS.length}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5 text-[11px] text-slate-400">
                  {best.length > 0
                    ? best.map(({ po, s }) => <span key={po.key} className="px-2 py-0.5 rounded bg-slate-800">{po.label} <strong className="text-slate-200">{s.toFixed(1)}</strong></span>)
                    : <span>Sin calificar</span>}
                  {maxN > 0 && <span className="ml-auto">{maxN} coach{maxN > 1 ? 'es' : ''}</span>}
                </div>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
