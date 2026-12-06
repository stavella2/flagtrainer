import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { toast, confirmDialog } from '../lib/ui'
import { fmtMatchDate, MATCH_STATUS, googleCalendarUrl } from '../lib/league'
import { TeamBadge } from './LeaguePage'

const STAT_COLS = 'minmax(0,1fr) repeat(3, 4.25rem)'
const input = 'w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm'
const STATS = [
  { key: 'touchdowns', label: 'TD', icon: '🏈' },
  { key: 'interceptions', label: 'INT', icon: '🧤' },
  { key: 'flags', label: 'Flags', icon: '🚩' },
]

// /liga/:leagueId/partido/:matchId — resultado y estadísticas (la federación lo edita)
export default function MatchPage() {
  const { leagueId, matchId } = useParams()
  const nav = useNavigate()
  const [ov, setOv] = useState(null)
  const [match, setMatch] = useState(null)
  const [detail, setDetail] = useState(null)
  const [edit, setEdit] = useState(false)

  useEffect(() => { load() }, [matchId])

  async function load() {
    const [{ data: o }, { data: m }, { data: d }] = await Promise.all([
      supabase.rpc('league_overview', { p_league: leagueId }),
      supabase.from('matches').select('*').eq('id', matchId).maybeSingle(),
      supabase.rpc('match_detail', { p_match: matchId }),
    ])
    setOv(o); setMatch(m); setDetail(d)
  }

  if (!ov || match === null) return <div className="p-6 text-slate-400">{match === null && ov ? 'No encontramos el partido.' : 'Cargando…'}</div>

  const teams = Object.fromEntries(ov.teams.map(t => [t.id, t]))
  const home = teams[match.home_team_id] || { name: '?' }
  const away = teams[match.away_team_id] || { name: '?' }
  const played = match.status === 'played'
  const cal = googleCalendarUrl({ title: `🏈 ${home.name} vs ${away.name}`, date: match.date, start_time: match.start_time?.slice(0, 5), location: match.place, details: `${ov.league.name}${match.round ? ' · ' + match.round : ''}` })

  return (
    <div className="max-w-xl mx-auto p-4 space-y-4">
      <button onClick={() => nav(`/liga/${leagueId}?tab=fixture`)} className="text-sm text-slate-400 hover:text-slate-200">← {ov.league.name}</button>

      {/* Marcador */}
      <div className="bg-gradient-to-b from-slate-900 to-slate-950 border border-slate-800 rounded-2xl p-4 text-center space-y-3">
        <p className="text-xs text-slate-400">{[match.round, fmtMatchDate(match, { weekday: 'long', day: 'numeric', month: 'long' })].filter(Boolean).join(' · ')}</p>
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
          <TeamSide t={home} />
          <div className="font-black tabular-nums text-4xl">
            {played ? <>{match.home_score}<span className="text-slate-600 mx-1">-</span>{match.away_score}</> : <span className="text-slate-500 text-2xl">vs</span>}
          </div>
          <TeamSide t={away} />
        </div>
        <div className="flex justify-center gap-2 flex-wrap text-xs">
          <span className={`px-2 py-0.5 rounded ${MATCH_STATUS[match.status].cls}`}>{MATCH_STATUS[match.status].label}</span>
          {match.place && <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300">📍 {match.place}</span>}
          {!played && cal && <a href={cal} target="_blank" rel="noreferrer" className="px-2 py-0.5 rounded bg-slate-800 text-slate-300">📅 Agendar</a>}
        </div>
        {detail?.mvp && <p className="text-sm">⭐ MVP: <b>{detail.mvp.number != null && `#${detail.mvp.number} `}{detail.mvp.name}</b> <span className="text-slate-400">({teams[detail.mvp.team_id]?.name})</span></p>}
        {match.notes && <p className="text-xs text-slate-400 whitespace-pre-line">{match.notes}</p>}
      </div>

      {ov.can_edit && !edit && (
        <button onClick={() => setEdit(true)} className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 font-semibold">✏️ Cargar resultado y estadísticas</button>
      )}

      {edit ? (
        <MatchEditor ov={ov} match={match} detail={detail} home={home} away={away}
          onCancel={() => setEdit(false)} onSaved={() => { setEdit(false); load() }}
          onDeleted={() => nav(`/liga/${leagueId}?tab=fixture`, { replace: true })} />
      ) : (
        [home, away].map(t => {
          const rows = (detail?.stats || []).filter(s => s.team_id === t.id)
          if (!rows.length) return null
          return (
            <div key={t.id} className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
              <div className="flex items-center gap-2 px-3 py-2 border-b border-slate-800"><TeamBadge team={t} size="w-6 h-6" /><b className="text-sm">{t.name}</b></div>
              <table className="w-full text-sm tabular-nums">
                <thead className="text-[11px] text-slate-500"><tr><th className="text-left pl-3 py-1">Jugador</th>{STATS.map(s => <th key={s.key} className="w-12">{s.icon}</th>)}</tr></thead>
                <tbody>
                  {rows.map(r => (
                    <tr key={r.player_id} className="border-t border-slate-800/60">
                      <td className="pl-3 py-1.5">{r.number != null && <span className="text-slate-500">#{r.number} </span>}{r.name}</td>
                      {STATS.map(s => <td key={s.key} className={`text-center ${r[s.key] ? 'font-semibold' : 'text-slate-600'}`}>{r[s.key]}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        })
      )}
    </div>
  )
}

function TeamSide({ t }) {
  return (
    <div className="flex flex-col items-center gap-1 min-w-0">
      <TeamBadge team={t} size="w-12 h-12" />
      <span className="text-sm font-semibold leading-tight line-clamp-2">{t.name}</span>
    </div>
  )
}

// ---------------------------------------------------------------------
// Edición (solo federación)
// ---------------------------------------------------------------------
function MatchEditor({ ov, match, detail, home, away, onCancel, onSaved, onDeleted }) {
  const [m, setM] = useState({
    ...match,
    start_time: match.start_time?.slice(0, 5) || '',
    home_score: match.home_score ?? '', away_score: match.away_score ?? '',
  })
  const [rosters, setRosters] = useState({})
  const [stats, setStats] = useState(() => Object.fromEntries((detail?.stats || []).map(s => [s.player_id, s])))
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    Promise.all([home, away].map(t => supabase.rpc('league_team_roster', { p_league: ov.league.id, p_team: t.id })))
      .then(([h, a]) => setRosters({ [home.id]: h.data || [], [away.id]: a.data || [] }))
  }, [])

  const bump = (p, teamId, key, d) => setStats(s => {
    const cur = s[p.id] || { player_id: p.id, team_id: teamId, touchdowns: 0, interceptions: 0, flags: 0 }
    return { ...s, [p.id]: { ...cur, [key]: Math.max(0, (cur[key] || 0) + d) } }
  })

  // Sumar los TD de cada equipo para sugerir el resultado (6 por TD; los extra se ajustan a mano)
  // Si la liga usa habilitaciones, marcamos a los que no están habilitados
  const usesReg = Object.values(rosters).flat().some(p => p.reg)
  const tdTotal = (teamId) => Object.values(stats).filter(s => s.team_id === teamId).reduce((a, s) => a + (s.touchdowns || 0), 0)

  async function save() {
    const hasScore = m.home_score !== '' && m.away_score !== ''
    const status = m.status === 'scheduled' && hasScore ? 'played' : m.status
    if (status === 'played' && !hasScore) return toast('Para marcarlo como jugado cargá el resultado')
    setSaving(true)
    const { error } = await supabase.from('matches').update({
      round: m.round || null, date: m.date || null, start_time: m.start_time || null, place: m.place || null, notes: m.notes || null,
      status, home_score: hasScore ? Number(m.home_score) : null, away_score: hasScore ? Number(m.away_score) : null,
      mvp_player_id: m.mvp_player_id || null,
    }).eq('id', match.id)
    if (error) { setSaving(false); return toast(error.message) }

    const rows = Object.values(stats).map(s => ({ match_id: match.id, player_id: s.player_id, team_id: s.team_id, touchdowns: s.touchdowns || 0, interceptions: s.interceptions || 0, flags: s.flags || 0 }))
    const keep = rows.filter(r => r.touchdowns || r.interceptions || r.flags)
    const drop = rows.filter(r => !(r.touchdowns || r.interceptions || r.flags)).map(r => r.player_id)
    if (keep.length) {
      const { error: e2 } = await supabase.from('match_player_stats').upsert(keep, { onConflict: 'match_id,player_id' })
      if (e2) { setSaving(false); return toast(e2.message) }
    }
    if (drop.length) await supabase.from('match_player_stats').delete().eq('match_id', match.id).in('player_id', drop)
    setSaving(false)
    toast('✅ Partido guardado')
    onSaved()
  }

  async function del() {
    if (!(await confirmDialog('¿Borrar este partido?', { danger: true, okText: 'Borrar' }))) return
    const { error } = await supabase.from('matches').delete().eq('id', match.id)
    if (error) return toast(error.message)
    onDeleted()
  }

  return (
    <div className="space-y-4">
      <div className="bg-slate-900 border border-emerald-900 rounded-xl p-4 space-y-2">
        <p className="text-sm font-semibold">Resultado</p>
        <div className="grid grid-cols-[1fr_auto_1fr] gap-2 items-start">
          {[[home, 'home_score'], null, [away, 'away_score']].map((x, i) => x ? (
            <label key={i} className="text-xs text-slate-400 space-y-1 text-center">
              <span className="block truncate">{x[0].name}</span>
              <input type="number" min="0" inputMode="numeric" value={m[x[1]]} onChange={e => setM({ ...m, [x[1]]: e.target.value })}
                className="w-full px-3 py-3 rounded-lg bg-slate-800 border border-slate-700 text-3xl font-bold text-center text-slate-100" />
              {tdTotal(x[0].id) > 0 && <span className="block text-[10px] text-slate-500">{tdTotal(x[0].id)} TD = {tdTotal(x[0].id) * 6} pts + extras</span>}
            </label>
          ) : <span key={i} className="pt-10 text-slate-500">-</span>)}
        </div>
        <select value={m.status} onChange={e => setM({ ...m, status: e.target.value })} className={input}>
          {Object.entries(MATCH_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </select>
        <select value={m.mvp_player_id || ''} onChange={e => setM({ ...m, mvp_player_id: e.target.value })} className={input}>
          <option value="">⭐ MVP del partido…</option>
          {[home, away].map(t => (
            <optgroup key={t.id} label={t.name}>
              {(rosters[t.id] || []).map(p => <option key={p.id} value={p.id}>{p.number != null ? `#${p.number} ` : ''}{p.name}</option>)}
            </optgroup>
          ))}
        </select>
      </div>

      {[home, away].map(t => (
        <div key={t.id} className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
          <div className="flex items-center gap-2 px-3 py-2 border-b border-slate-800"><TeamBadge team={t} size="w-6 h-6" /><b className="text-sm">{t.name}</b></div>
          {!rosters[t.id] ? <p className="p-3 text-xs text-slate-500">Cargando plantel…</p>
            : rosters[t.id].length === 0 ? <p className="p-3 text-xs text-slate-500">Este equipo no tiene jugadores cargados.</p>
            : (
              <div className="divide-y divide-slate-800/60">
                <div className="grid text-[10px] text-slate-500 px-3 py-1" style={{ gridTemplateColumns: STAT_COLS }}>
                  <span>Jugador</span>{STATS.map(s => <span key={s.key} className="text-center">{s.icon} {s.label}</span>)}
                </div>
                {rosters[t.id].map(p => (
                  <div key={p.id} className="grid items-center px-3 py-1.5 text-sm" style={{ gridTemplateColumns: STAT_COLS }}>
                    <span className="truncate">
                      {p.number != null && <span className="text-slate-500">#{p.number} </span>}{p.name}
                      {usesReg && p.reg !== 'enabled' && <span className="block text-[10px] text-amber-300">⚠️ no habilitado</span>}
                    </span>
                    {STATS.map(s => {
                      const v = stats[p.id]?.[s.key] || 0
                      return (
                        <span key={s.key} className="flex items-center justify-center gap-1">
                          <button type="button" onClick={() => bump(p, t.id, s.key, -1)} disabled={!v} className="w-5 h-7 rounded bg-slate-800 disabled:opacity-30">−</button>
                          <span className={`w-5 text-center tabular-nums ${v ? 'font-bold' : 'text-slate-600'}`}>{v}</span>
                          <button type="button" onClick={() => bump(p, t.id, s.key, 1)} className="w-5 h-7 rounded bg-slate-700">+</button>
                        </span>
                      )
                    })}
                  </div>
                ))}
              </div>
            )}
        </div>
      ))}

      <details className="bg-slate-900 border border-slate-800 rounded-xl">
        <summary className="px-4 py-2.5 text-sm text-slate-300 cursor-pointer">📅 Fecha, hora, cancha y notas</summary>
        <div className="p-3 pt-0 space-y-2">
          <input placeholder="Fecha del torneo" value={m.round || ''} onChange={e => setM({ ...m, round: e.target.value })} className={input} />
          <div className="grid grid-cols-2 gap-2">
            <input type="date" value={m.date || ''} onChange={e => setM({ ...m, date: e.target.value })} className={input} />
            <input type="time" value={m.start_time || ''} onChange={e => setM({ ...m, start_time: e.target.value })} className={input} />
          </div>
          <input placeholder="Cancha" value={m.place || ''} onChange={e => setM({ ...m, place: e.target.value })} className={input} />
          <textarea rows={2} placeholder="Notas" value={m.notes || ''} onChange={e => setM({ ...m, notes: e.target.value })} className={input} />
        </div>
      </details>

      <div className="flex gap-2 sticky bottom-2">
        <button onClick={del} className="px-3 py-3 rounded-xl bg-slate-800 text-rose-300">🗑️</button>
        <button onClick={onCancel} className="flex-1 py-3 rounded-xl bg-slate-800">Cancelar</button>
        <button onClick={save} disabled={saving} className="flex-1 py-3 rounded-xl bg-emerald-600 font-bold disabled:opacity-50">{saving ? 'Guardando…' : '💾 Guardar'}</button>
      </div>
    </div>
  )
}
