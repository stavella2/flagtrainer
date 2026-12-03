import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { SKILL_GROUPS, POSITIONS, finalPositionScore } from '../lib/skills'
import ScoreBar from './ScoreBar'

// Perfil del jugador (lo que el cuerpo técnico decidió mostrar).
// Si el equipo tiene la visibilidad en "No ven nada", no muestra nada.
export default function MyProfileCard({ teamId }) {
  const [data, setData] = useState(null)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    supabase.rpc('get_my_ratings', { p_team: teamId }).then(({ data }) => setData(data))
  }, [teamId])

  if (!data || data.visibility === 'none') return null

  const skills = Object.fromEntries(Object.entries(data.skills || {}).map(([k, v]) => [k, Number(v)]))
  const hasAny = Object.keys(skills).length > 0
  const positions = data.visibility === 'full'
    ? POSITIONS.map(p => ({ ...p, score: finalPositionScore(p, skills, data.overrides) }))
        .filter(p => p.score != null).sort((a, b) => b.score - a.score)
    : []

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
      <button onClick={() => setOpen(o => !o)} className="w-full flex items-center justify-between">
        <span className="font-semibold">📊 Mi perfil</span>
        <span className="text-xs text-slate-500">{open ? '▲' : '▼'}</span>
      </button>

      {!hasAny && <p className="text-sm text-slate-500">Todavía no te calificaron.</p>}

      {hasAny && positions.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-[11px] text-slate-500 uppercase tracking-wide">Tus mejores posiciones</p>
          {(open ? positions : positions.slice(0, 3)).map(p => (
            <div key={p.key} className="flex items-center gap-2">
              <span className="w-28 text-sm truncate">{p.label}</span>
              <div className="flex-1"><ScoreBar value={p.score} /></div>
            </div>
          ))}
        </div>
      )}

      {hasAny && open && SKILL_GROUPS.map(g => {
        const rated = g.skills.filter(s => skills[s.key] != null)
        if (!rated.length) return null
        return (
          <div key={g.key} className="space-y-1">
            <p className="text-[11px] text-slate-500 uppercase tracking-wide">{g.label}</p>
            {rated.map(s => (
              <div key={s.key} className="flex items-center gap-2">
                <span className="w-36 text-xs text-slate-300 truncate">{s.label}</span>
                <div className="flex-1"><ScoreBar value={skills[s.key]} small /></div>
              </div>
            ))}
          </div>
        )
      })}

      {hasAny && !open && (
        <button onClick={() => setOpen(true)} className="text-xs text-emerald-400">Ver todas mis habilidades</button>
      )}
    </div>
  )
}
