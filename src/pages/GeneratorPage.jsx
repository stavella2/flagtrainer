import { useEffect, useState } from 'react'
import { useParams, useNavigate, Navigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useMembership, canEditSide } from '../lib/membership'
import { toLocalDateStr } from '../lib/utils'
import { OFFENSE_FORMATIONS, DEFENSE_SETS } from '../components/play/presets'
import { generatePlays, suggestLineup, SITUATIONS, VS_DEFENSE } from '../lib/playGenerator'
import { randomCodename, newSeed } from '../lib/playNames'
import { aggregateRatings, avgsOnly } from '../lib/skills'
import PlayViewer from '../components/play/PlayViewer'
import { toast } from '../lib/ui'
import { loadPlayStats, conceptStats, pctCls } from '../lib/playStats'

const MODES = [
  { key: 'situation', label: '🎯 Situación' },
  { key: 'defense',   label: '🛡️ Contra defensa' },
  { key: 'free',      label: '🎲 Libre' },
]

// /team/:teamId/generator — genera jugadas ofensivas y las guarda en el playbook
export default function GeneratorPage() {
  const { teamId } = useParams()
  const nav = useNavigate()
  const m = useMembership(teamId)

  const [formation, setFormation] = useState('trips_r')
  const [mode, setMode] = useState('situation')
  const [situation, setSituation] = useState('corto')
  const [defense, setDefense] = useState('cover2')
  const [showDefense, setShowDefense] = useState(true)
  const [useRoster, setUseRoster] = useState(true)

  const [options, setOptions] = useState([])   // jugadas generadas
  const [names, setNames] = useState({})       // nombre elegido por opción
  const [saved, setSaved] = useState({})       // opción → id de la jugada guardada
  const [savingKey, setSavingKey] = useState(null)

  const [usedNames, setUsedNames] = useState([])
  const [roster, setRoster] = useState([])
  const [ratings, setRatings] = useState({})
  const [overrides, setOverrides] = useState({})
  const [teamPlays, setTeamPlays] = useState([])   // para el % de éxito
  const [stats, setStats] = useState({})

  useEffect(() => { if (m.isCoach) loadContext() }, [m.isCoach, teamId])

  async function loadContext() {
    const today = toLocalDateStr()
    const [{ data: plays }, { data: ps }, st] = await Promise.all([
      supabase.from('plays').select('id, name, tags, side').eq('team_id', teamId),
      supabase.from('players').select('id, name, number, injured_until').eq('team_id', teamId).eq('active', true),
      loadPlayStats(teamId),
    ])
    setUsedNames((plays || []).map(p => p.name))
    setTeamPlays(plays || [])
    setStats(st)
    const healthy = (ps || []).filter(p => !(p.injured_until && p.injured_until >= today))
    setRoster(healthy)
    const ids = healthy.map(p => p.id)
    if (!ids.length) return
    const [{ data: rows }, { data: ov }] = await Promise.all([
      supabase.from('player_ratings').select('player_id, skill, value').in('player_id', ids),
      supabase.from('position_overrides').select('player_id, position, value').in('player_id', ids),
    ])
    const agg = aggregateRatings(rows || [])
    setRatings(Object.fromEntries(Object.entries(agg).map(([pid, s]) => [pid, avgsOnly(s)])))
    const ovMap = {}
    for (const o of ov || []) (ovMap[o.player_id] ||= {})[o.position] = Number(o.value)
    setOverrides(ovMap)
  }

  const byConcept = conceptStats(teamPlays, stats)
  const best = teamPlays
    .filter(p => p.side === 'offense' && stats[p.id]?.tries >= 3)
    .sort((a, b) => stats[b.id].pct - stats[a.id].pct || stats[b.id].tries - stats[a.id].tries)
    .slice(0, 3)

  function generate() {
    const recentConcepts = options.map(o => o.conceptKey).filter(Boolean)
    const opts = generatePlays({ formation, mode, situation, defense, showDefense, seed: newSeed(), usedNames, conceptWeights: byConcept, recentConcepts }, 3)
    setOptions(opts)
    setNames(Object.fromEntries(opts.map(o => [o.key, o.descriptive])))
    setSaved({})
  }

  function anotherCodename(o) {
    const taken = [...usedNames, ...options.map(x => x.codename), ...Object.values(names)]
    const c = randomCodename(taken)
    setOptions(os => os.map(x => x.key === o.key ? { ...x, codename: c } : x))
    setNames(n => ({ ...n, [o.key]: c }))
  }

  async function save(o, lineup) {
    const name = (names[o.key] || o.descriptive).trim()
    setSavingKey(o.key)
    const lines = [
      o.conceptKey ? `Concepto ${o.conceptName}: ${o.why}` : o.why,
      `Lectura del QB: ${o.reads.map((r, i) => `${i + 1}) ${r.label} ${r.route}`).join('  ')}`,
    ]
    if (o.ballSteps) lines.push(`Pelota: ${o.ballSteps.join(' · ')}`)
    if (lineup) {
      lines.push('Sugerencia de plantel: ' + Object.entries(lineup)
        .filter(([, p]) => p)
        .map(([label, p]) => `${label}: ${p.name}${p.number != null ? ` #${p.number}` : ''}`).join(', '))
    }
    const tags = [o.conceptName.toLowerCase()]
    if (mode === 'situation') tags.push(SITUATIONS.find(s => s.key === situation)?.label.toLowerCase())
    if (mode === 'defense') tags.push(`vs ${defense.replace('cover', 'cover ')}`)

    const { data, error } = await supabase.from('plays').insert({
      team_id: teamId, side: 'offense', name, formation: o.formationName,
      tags: tags.filter(Boolean), notes: lines.join('\n'), diagram: o.diagram,
    }).select('id').single()
    setSavingKey(null)
    if (error) return toast(error.message)
    setSaved(s => ({ ...s, [o.key]: data.id }))
    setUsedNames(u => [...u, name])
  }

  if (m.loading) return <div className="p-6 text-slate-400">Cargando…</div>
  if (!canEditSide(m.roles, 'offense')) return <Navigate to={`/team/${teamId}/playbook`} replace />

  const chip = (active) => `px-3 py-1.5 rounded-full text-xs font-medium transition ${active ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`
  const hasRatings = Object.keys(ratings).length > 0

  return (
    <div className="max-w-3xl mx-auto p-5 space-y-4">
      <button onClick={() => nav(`/team/${teamId}/playbook`)} className="text-sm text-slate-400 hover:text-slate-200">← Playbook</button>
      <div className="flex items-center gap-3">
        <span className="text-4xl">🎩</span>
        <div>
          <h1 className="text-2xl font-bold leading-tight">Houdini</h1>
          <p className="text-xs text-violet-300">El mago de las jugadas · generador</p>
        </div>
      </div>

      {/* ---------- OPCIONES ---------- */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-4">
        <label className="block space-y-1">
          <span className="text-xs text-slate-400">Formación</span>
          <select value={formation} onChange={e => setFormation(e.target.value)} className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm">
            {OFFENSE_FORMATIONS.map(f => <option key={f.key} value={f.key}>{f.name}</option>)}
          </select>
        </label>

        <div className="grid grid-cols-3 gap-1.5">
          {MODES.map(md => (
            <button key={md.key} onClick={() => setMode(md.key)} className={`py-2 rounded-lg text-xs sm:text-sm font-medium ${mode === md.key ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-300'}`}>{md.label}</button>
          ))}
        </div>

        {mode === 'situation' && (
          <div className="flex flex-wrap gap-1.5">
            {SITUATIONS.map(s => <button key={s.key} onClick={() => setSituation(s.key)} className={chip(situation === s.key)}>{s.label}</button>)}
          </div>
        )}

        {mode === 'defense' && (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-1.5">
              {DEFENSE_SETS.map(d => <button key={d.key} onClick={() => setDefense(d.key)} className={chip(defense === d.key)}>{d.name}</button>)}
            </div>
            <p className="text-xs text-slate-400">💡 {VS_DEFENSE[defense]?.tip}</p>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={showDefense} onChange={e => setShowDefense(e.target.checked)} /> Dibujar la defensa en la jugada</label>
          </div>
        )}

        {mode === 'free' && (
          <p className="text-xs text-slate-400">Combina rutas al azar con reglas: siempre una profunda y una corta, sin dos receptores terminando en el mismo lugar.</p>
        )}

        <label className={`flex items-center gap-2 text-sm ${hasRatings ? '' : 'opacity-50'}`}>
          <input type="checkbox" checked={useRoster && hasRatings} disabled={!hasRatings} onChange={e => setUseRoster(e.target.checked)} />
          Sugerir jugadores según el ranking
          {!hasRatings && <span className="text-[11px] text-slate-500">(calificá el plantel en 📊 Habilidades)</span>}
        </label>

        <button onClick={generate} className="w-full py-3 rounded-lg bg-violet-600 hover:bg-violet-500 font-semibold">
          {options.length ? '🎩 Sacar otras 3 de la galera' : '🎩 ¡Abracadabra! Generar 3 jugadas'}
        </button>
      </div>

      {best.length > 0 && (
        <div className="bg-slate-900 border border-emerald-900 rounded-xl p-3">
          <p className="text-sm font-semibold">🔥 Las que mejor te funcionan</p>
          <p className="text-[11px] text-slate-500 mb-1.5">Según lo que marcaste en el llamador. Houdini prioriza estos conceptos.</p>
          {best.map(p => (
            <button key={p.id} onClick={() => nav(`/team/${teamId}/plays/${p.id}`)} className="w-full flex items-center justify-between text-sm py-1 hover:text-emerald-300">
              <span className="truncate">{p.name}</span>
              <span className={`text-[11px] px-1.5 py-0.5 rounded ${pctCls(stats[p.id].pct)}`}>{stats[p.id].pct}% · {stats[p.id].tries}</span>
            </button>
          ))}
        </div>
      )}

      {/* ---------- RESULTADOS ---------- */}
      <div className="grid sm:grid-cols-3 gap-3">
        {options.map(o => {
          const lineup = useRoster && hasRatings ? suggestLineup(o.reads, roster, ratings, overrides) : null
          const savedId = saved[o.key]
          return (
            <div key={o.key} className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden flex flex-col">
              <PlayViewer diagram={o.diagram} maxScale={1.4} className="rounded-none border-0" animatable compactControls />
              <div className="p-3 space-y-2 flex-1 flex flex-col">
                <div className="flex flex-wrap gap-1">
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-900 text-emerald-300">{o.conceptName}</span>
                  {byConcept[o.conceptKey]?.tries >= 3 && (
                    <span className={`text-[10px] px-2 py-0.5 rounded-full ${pctCls(byConcept[o.conceptKey].pct)}`} title="Cuánto te salen las jugadas de este concepto">
                      📈 {byConcept[o.conceptKey].pct}% en tus jugadas ({byConcept[o.conceptKey].tries})
                    </span>
                  )}
                </div>

                {/* Nombre: descriptivo, en clave o el que quieras */}
                <input
                  value={names[o.key] ?? ''} onChange={e => setNames(n => ({ ...n, [o.key]: e.target.value }))}
                  className="w-full px-2 py-1.5 rounded bg-slate-800 border border-slate-700 text-sm font-semibold"
                />
                <div className="flex flex-wrap gap-1">
                  <button onClick={() => setNames(n => ({ ...n, [o.key]: o.descriptive }))} className="text-[11px] px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300">{o.descriptive}</button>
                  <button onClick={() => setNames(n => ({ ...n, [o.key]: o.codename }))} className="text-[11px] px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-amber-300">🔑 {o.codename}</button>
                  <button onClick={() => anotherCodename(o)} className="text-[11px] px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700" title="Otro nombre en clave">🎲</button>
                </div>

                <p className="text-xs text-slate-400">{o.why}</p>

                <div className="text-xs">
                  {o.ballSteps && (
                    <p className="text-amber-200 mb-1">🏈 {o.ballSteps.join(' · ')}</p>
                  )}
                  <p className="text-slate-500 mb-0.5">{o.ballSteps ? 'Rutas:' : 'Lectura del QB:'}</p>
                  <ol className="space-y-0.5">
                    {o.reads.map((r, i) => (
                      <li key={i} className="text-slate-300">
                        <span className="text-slate-500">{i + 1}.</span> <strong>{r.label}</strong> {r.route}
                        {lineup?.[r.label] && <span className="text-emerald-300"> · {lineup[r.label].name}{lineup[r.label].number != null && ` #${lineup[r.label].number}`}</span>}
                      </li>
                    ))}
                  </ol>
                  {lineup?.QB && <p className="text-slate-300 mt-1"><strong>QB</strong> <span className="text-emerald-300">· {lineup.QB.name}{lineup.QB.number != null && ` #${lineup.QB.number}`}</span></p>}
                </div>

                <div className="mt-auto pt-2">
                  {savedId ? (
                    <button onClick={() => nav(`/team/${teamId}/plays/${savedId}`)} className="w-full py-2 rounded-lg bg-slate-800 text-emerald-400 text-sm font-semibold">✓ Guardada · Abrir</button>
                  ) : (
                    <button onClick={() => save(o, lineup)} disabled={savingKey === o.key || !(names[o.key] || '').trim()} className="w-full py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-sm font-semibold disabled:opacity-50">
                      {savingKey === o.key ? 'Guardando…' : '💾 Guardar en el playbook'}
                    </button>
                  )}
                </div>
              </div>
            </div>
          )
        })}
      </div>

      {options.length > 0 && (
        <p className="text-[11px] text-slate-500 text-center">Al guardarla queda en Ofensiva con su explicación, la lectura y la sugerencia de plantel en las notas. Después la podés retocar en la pizarra.</p>
      )}
    </div>
  )
}
