import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { toast, confirmDialog } from '../lib/ui'
import { computeStandings, fmtMatchDate, MATCH_STATUS } from '../lib/league'
import { PointsFields } from './FederationPage'
import LeagueRegistry from '../components/LeagueRegistry'

const input = 'w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm'
const LEADER_KINDS = [
  { key: 'touchdowns', label: '🏈 TDs' },
  { key: 'interceptions', label: '🧤 INT' },
  { key: 'flags', label: '🚩 Flags' },
  { key: 'mvps', label: '⭐ MVP' },
]

export function TeamBadge({ team, size = 'w-7 h-7' }) {
  return team?.logo_url
    ? <img src={team.logo_url} alt="" className={`${size} rounded-md object-cover shrink-0`} />
    : <span className={`${size} rounded-md bg-slate-800 flex items-center justify-center text-[11px] font-bold text-slate-300 shrink-0`}>{(team?.name || '?').slice(0, 2).toUpperCase()}</span>
}

// /liga/:leagueId — tabla, fixture, líderes y equipos
export default function LeaguePage() {
  const { leagueId } = useParams()
  const nav = useNavigate()
  const [search, setSearch] = useSearchParams()
  const tab = search.get('tab') || 'tabla'
  const setTab = (t) => setSearch({ tab: t }, { replace: true })
  const [data, setData] = useState(undefined)

  useEffect(() => { load() }, [leagueId])

  async function load() {
    const { data, error } = await supabase.rpc('league_overview', { p_league: leagueId })
    setData(error ? null : data)
  }

  const teamsById = useMemo(() => Object.fromEntries((data?.teams || []).map(t => [t.id, t])), [data])
  const standings = useMemo(() => data ? computeStandings(data.teams, data.matches, data.league) : [], [data])

  if (data === undefined) return <div className="p-6 text-slate-400">Cargando…</div>
  if (!data?.league) return <div className="p-6 text-slate-400">No encontramos esta liga.</div>

  const { league, federation, can_edit: canEdit } = data
  const tabBtn = (key, label) => {
    const [icon, ...rest] = label.split(' ')
    return (
      <button onClick={() => setTab(key)} className={`flex-1 py-1.5 rounded-lg text-[11px] font-semibold leading-tight ${tab === key ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-300'}`}>
        <span className="block text-base leading-none mb-0.5">{icon}</span>{rest.join(' ')}
      </button>
    )
  }

  return (
    <div className="max-w-2xl mx-auto p-4 space-y-4">
      <button onClick={() => window.history.length > 1 ? nav(-1) : nav(`/federacion/${federation.id}`)} className="text-sm text-slate-400 hover:text-slate-200">← Volver</button>
      <div>
        <button onClick={() => nav(`/federacion/${federation.id}`)} className="text-xs text-slate-500 uppercase tracking-wide hover:text-slate-300">🏛️ {federation.name}</button>
        <h1 className="text-2xl font-bold leading-tight">🏆 {league.name}</h1>
        <p className="text-xs text-slate-400">
          {[league.season, league.category].filter(Boolean).join(' · ')}
          {' · '}G {league.points_win} · E {league.points_draw} · P {league.points_loss} pts
          {league.status === 'finished' && ' · Terminada'}
        </p>
      </div>

      <div className="flex gap-1.5">
        {tabBtn('tabla', '📊 Tabla')}
        {tabBtn('fixture', '📅 Fixture')}
        {tabBtn('lideres', '⭐ Líderes')}
        {tabBtn('equipos', '👥 Equipos')}
        {tabBtn('fichas', '🪪 Fichas')}
      </div>

      {tab === 'tabla' && <Standings rows={standings} />}
      {tab === 'fixture' && <Fixture data={data} teamsById={teamsById} canEdit={canEdit} onChange={load} nav={nav} />}
      {tab === 'lideres' && <Leaders leaders={data.leaders} teamsById={teamsById} />}
      {tab === 'equipos' && <Teams data={data} canEdit={canEdit} onChange={load} />}
      {tab === 'equipos' && canEdit && <LeagueSettings league={league} onChange={load} nav={nav} />}
      {tab === 'fichas' && <LeagueRegistry leagueId={league.id} />}
    </div>
  )
}

// ---------------------------------------------------------------------
function Standings({ rows }) {
  if (!rows.length) return <p className="text-sm text-slate-500 bg-slate-900 border border-slate-800 rounded-xl p-4">Todavía no hay equipos aceptados en la liga.</p>
  const lastCls = { G: 'bg-emerald-500', E: 'bg-slate-400', P: 'bg-rose-500' }
  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
      <table className="w-full text-sm tabular-nums">
        <thead className="text-[11px] text-slate-400 bg-slate-950/50">
          <tr>
            <th className="py-2 pl-3 text-left w-6">#</th>
            <th className="text-left">Equipo</th>
            <th className="w-7">PJ</th>
            <th className="w-7 hidden sm:table-cell">G</th>
            <th className="w-7 hidden sm:table-cell">E</th>
            <th className="w-7 hidden sm:table-cell">P</th>
            <th className="w-9">DIF</th>
            <th className="w-9 pr-3 text-right">PTS</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.team.id} className="border-t border-slate-800">
              <td className="py-2 pl-3 text-slate-500">{i + 1}</td>
              <td className="py-2">
                <div className="flex items-center gap-2 min-w-0">
                  <TeamBadge team={r.team} size="w-6 h-6" />
                  <div className="min-w-0">
                    <p className="truncate font-medium">{r.team.name}</p>
                    {r.last.length > 0 && (
                      <div className="flex gap-0.5 mt-0.5">
                        {r.last.map((x, j) => <span key={j} className={`w-1.5 h-1.5 rounded-full ${lastCls[x]}`} title={x} />)}
                      </div>
                    )}
                  </div>
                </div>
              </td>
              <td className="text-center text-slate-300">{r.pj}</td>
              <td className="text-center text-slate-400 hidden sm:table-cell">{r.g}</td>
              <td className="text-center text-slate-400 hidden sm:table-cell">{r.e}</td>
              <td className="text-center text-slate-400 hidden sm:table-cell">{r.p}</td>
              <td className={`text-center ${r.dif > 0 ? 'text-emerald-300' : r.dif < 0 ? 'text-rose-300' : 'text-slate-400'}`}>{r.dif > 0 ? `+${r.dif}` : r.dif}</td>
              <td className="pr-3 text-right font-bold">{r.pts}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-[10px] text-slate-500 px-3 py-2 border-t border-slate-800">Desempate: diferencia de puntos, después puntos a favor. Los puntitos son los últimos 5 partidos (verde ganado, gris empate, rojo perdido).</p>
    </div>
  )
}

// ---------------------------------------------------------------------
export function MatchRow({ m, teamsById, onClick, highlight }) {
  const h = teamsById[m.home_team_id] || { name: m.home, logo_url: m.home_logo }
  const a = teamsById[m.away_team_id] || { name: m.away, logo_url: m.away_logo }
  const played = m.status === 'played'
  const win = (side) => played && (side === 'h' ? m.home_score > m.away_score : m.away_score > m.home_score)
  return (
    <button onClick={onClick} className={`w-full text-left bg-slate-900 border rounded-xl p-3 transition hover:border-emerald-600 ${highlight ? 'border-emerald-800' : 'border-slate-800'}`}>
      <div className="flex items-center justify-between text-[11px] text-slate-400 mb-2">
        <span>{fmtMatchDate(m)}{m.place && ` · ${m.place}`}</span>
        {m.status !== 'scheduled' && m.status !== 'played' && <span className={`px-1.5 py-0.5 rounded ${MATCH_STATUS[m.status].cls}`}>{MATCH_STATUS[m.status].label}</span>}
      </div>
      {[['h', h, m.home_score], ['a', a, m.away_score]].map(([side, t, score]) => (
        <div key={side} className="flex items-center gap-2 py-0.5">
          <TeamBadge team={t} size="w-6 h-6" />
          <span className={`flex-1 truncate ${win(side) ? 'font-bold' : played ? 'text-slate-400' : ''}`}>{t.name}</span>
          <span className={`tabular-nums text-lg ${win(side) ? 'font-bold' : 'text-slate-400'}`}>{played ? score : ''}</span>
        </div>
      ))}
    </button>
  )
}

function Fixture({ data, teamsById, canEdit, onChange, nav }) {
  const [form, setForm] = useState(null)
  const accepted = data.teams.filter(t => t.status === 'accepted')
  // Agrupamos por "fecha" (round) respetando el orden cronológico
  const groups = []
  for (const m of data.matches) {
    const key = m.round || 'Sin fecha asignada'
    let g = groups.find(x => x.key === key)
    if (!g) groups.push(g = { key, items: [] })
    g.items.push(m)
  }
  const lastRound = data.matches.filter(m => m.round).slice(-1)[0]?.round || ''

  async function create(e) {
    e.preventDefault()
    if (form.home_team_id === form.away_team_id) return toast('Elegí dos equipos distintos')
    const { error } = await supabase.from('matches').insert({
      league_id: data.league.id, round: form.round?.trim() || null, date: form.date || null, start_time: form.start_time || null,
      place: form.place?.trim() || null, home_team_id: form.home_team_id, away_team_id: form.away_team_id,
    })
    if (error) return toast(error.message)
    toast('✅ Partido agregado')
    setForm(f => ({ ...f, home_team_id: '', away_team_id: '' }))   // dejamos fecha y cancha para cargar el siguiente
    onChange()
  }

  return (
    <div className="space-y-4">
      {canEdit && (form ? (
        <form onSubmit={create} className="bg-slate-900 border border-emerald-900 rounded-xl p-4 space-y-2">
          <h3 className="font-semibold">Nuevo partido</h3>
          {accepted.length < 2 ? <p className="text-sm text-amber-300">Hacen falta al menos 2 equipos aceptados (pestaña Equipos).</p> : (
            <>
              <input placeholder="Fecha del torneo (ej: Fecha 1, Semifinal)" value={form.round || ''} onChange={e => setForm({ ...form, round: e.target.value })} className={input} />
              <div className="grid grid-cols-2 gap-2">
                <input type="date" value={form.date || ''} onChange={e => setForm({ ...form, date: e.target.value })} className={input} />
                <input type="time" value={form.start_time || ''} onChange={e => setForm({ ...form, start_time: e.target.value })} className={input} />
              </div>
              <input placeholder="Cancha / dirección" value={form.place || ''} onChange={e => setForm({ ...form, place: e.target.value })} className={input} />
              <div className="grid grid-cols-[1fr_auto_1fr] gap-2 items-center">
                <select required value={form.home_team_id || ''} onChange={e => setForm({ ...form, home_team_id: e.target.value })} className={input}>
                  <option value="">Local…</option>
                  {accepted.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
                <span className="text-slate-500 text-sm">vs</span>
                <select required value={form.away_team_id || ''} onChange={e => setForm({ ...form, away_team_id: e.target.value })} className={input}>
                  <option value="">Visitante…</option>
                  {accepted.filter(t => t.id !== form.home_team_id).map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={() => setForm(null)} className="flex-1 py-2 rounded-lg bg-slate-800 text-sm">Cerrar</button>
                <button className="flex-1 py-2 rounded-lg bg-emerald-600 text-sm font-semibold">Agregar</button>
              </div>
            </>
          )}
        </form>
      ) : (
        <button onClick={() => setForm({ round: lastRound })} className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 font-semibold text-sm">＋ Partido</button>
      ))}

      {groups.length === 0 && <p className="text-sm text-slate-500 bg-slate-900 border border-slate-800 rounded-xl p-4">Todavía no hay partidos cargados.</p>}
      {groups.map(g => (
        <section key={g.key} className="space-y-2">
          <h3 className="text-xs text-slate-400 uppercase tracking-wide">{g.key}</h3>
          {g.items.map(m => <MatchRow key={m.id} m={m} teamsById={teamsById} onClick={() => nav(`/liga/${data.league.id}/partido/${m.id}`)} />)}
        </section>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------------
function Leaders({ leaders, teamsById }) {
  const [kind, setKind] = useState('touchdowns')
  const rows = [...leaders].filter(l => l[kind] > 0).sort((a, b) => b[kind] - a[kind] || a.games - b.games).slice(0, 15)
  return (
    <div className="space-y-3">
      <div className="flex gap-1.5 overflow-x-auto">
        {LEADER_KINDS.map(k => (
          <button key={k.key} onClick={() => setKind(k.key)} className={`px-3 py-1.5 rounded-full text-xs whitespace-nowrap ${kind === k.key ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-300'}`}>{k.label}</button>
        ))}
      </div>
      {rows.length === 0 ? <p className="text-sm text-slate-500 bg-slate-900 border border-slate-800 rounded-xl p-4">Todavía no hay estadísticas cargadas.</p> : (
        <ol className="bg-slate-900 border border-slate-800 rounded-xl divide-y divide-slate-800">
          {rows.map((r, i) => (
            <li key={r.player_id} className="flex items-center gap-3 px-3 py-2">
              <span className="w-5 text-center text-slate-500 text-sm">{['🥇', '🥈', '🥉'][i] || i + 1}</span>
              <TeamBadge team={teamsById[r.team_id]} size="w-6 h-6" />
              <span className="flex-1 min-w-0">
                <span className="block truncate font-medium">{r.number != null && <span className="text-slate-500">#{r.number} </span>}{r.name}</span>
                <span className="block text-[11px] text-slate-500 truncate">{teamsById[r.team_id]?.name} · {r.games} PJ</span>
              </span>
              <span className="text-xl font-bold tabular-nums">{r[kind]}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------
function Teams({ data, canEdit, onChange }) {
  const [q, setQ] = useState('')
  const [results, setResults] = useState([])
  const inLeague = new Set(data.teams.map(t => t.id))
  const STATUS = { invited: '⏳ Invitado', accepted: '✅ Confirmado', rejected: '❌ Rechazó' }

  useEffect(() => {
    if (!canEdit || q.trim().length < 2) { setResults([]); return }
    const id = setTimeout(async () => {
      const { data: r } = await supabase.rpc('search_teams', { p_query: q })
      setResults(r || [])
    }, 300)
    return () => clearTimeout(id)
  }, [q, canEdit])

  async function invite(t) {
    const { error } = await supabase.from('league_teams').insert({ league_id: data.league.id, team_id: t.id })
    if (error) return toast(error.message)
    toast(`📨 Invitación enviada a ${t.name}. El head coach la acepta desde su equipo.`)
    setQ(''); onChange()
  }

  async function remove(t) {
    if (!(await confirmDialog(`¿Sacar a ${t.name} de la liga? Se borran también sus partidos de esta liga.`, { danger: true, okText: 'Sacar' }))) return
    await supabase.from('matches').delete().eq('league_id', data.league.id).or(`home_team_id.eq.${t.id},away_team_id.eq.${t.id}`)
    const { error } = await supabase.from('league_teams').delete().eq('league_id', data.league.id).eq('team_id', t.id)
    if (error) return toast(error.message)
    onChange()
  }

  return (
    <div className="space-y-3">
      {canEdit && (
        <div className="bg-slate-900 border border-emerald-900 rounded-xl p-3 space-y-2">
          <p className="text-sm font-semibold">Sumar equipos</p>
          <input placeholder="Buscá el equipo por nombre…" value={q} onChange={e => setQ(e.target.value)} className={input} />
          {results.map(t => (
            <div key={t.id} className="flex items-center gap-2 text-sm">
              <TeamBadge team={t} size="w-6 h-6" />
              <span className="flex-1 min-w-0 truncate">{t.name}{t.head_coach && <span className="text-xs text-slate-500"> · {t.head_coach}</span>}</span>
              {inLeague.has(t.id)
                ? <span className="text-xs text-slate-500">Ya está</span>
                : <button onClick={() => invite(t)} className="text-xs px-3 py-1 rounded-lg bg-emerald-600 font-semibold">Invitar</button>}
            </div>
          ))}
          {q.trim().length >= 2 && results.length === 0 && <p className="text-xs text-slate-500">No encontramos equipos con ese nombre. El equipo tiene que estar creado en FlagTrainer.</p>}
        </div>
      )}
      {data.teams.length === 0 && <p className="text-sm text-slate-500 bg-slate-900 border border-slate-800 rounded-xl p-4">Todavía no hay equipos en la liga.</p>}
      <div className="bg-slate-900 border border-slate-800 rounded-xl divide-y divide-slate-800">
        {data.teams.map(t => (
          <div key={t.id} className="flex items-center gap-3 px-3 py-2.5">
            <TeamBadge team={t} />
            <span className="flex-1 min-w-0 truncate font-medium">{t.name}</span>
            <span className="text-xs text-slate-400">{STATUS[t.status]}</span>
            {canEdit && <button onClick={() => remove(t)} className="text-xs text-slate-500 hover:text-rose-300">✕</button>}
          </div>
        ))}
      </div>
    </div>
  )
}

function LeagueSettings({ league, onChange, nav }) {
  const [form, setForm] = useState(null)
  async function save(e) {
    e.preventDefault()
    const { error } = await supabase.from('leagues').update({
      name: form.name.trim(), season: form.season || null, category: form.category || null, status: form.status,
      points_win: Number(form.points_win), points_draw: Number(form.points_draw), points_loss: Number(form.points_loss),
    }).eq('id', league.id)
    if (error) return toast(error.message)
    setForm(null); onChange()
  }
  async function del() {
    if (!(await confirmDialog(`¿Borrar la liga "${league.name}" con todos sus partidos?`, { danger: true, okText: 'Borrar' }))) return
    const { error } = await supabase.from('leagues').delete().eq('id', league.id)
    if (error) return toast(error.message)
    nav(`/federacion/${league.federation_id}`, { replace: true })
  }
  if (!form) return <button onClick={() => setForm(league)} className="w-full py-2 rounded-lg bg-slate-900 border border-slate-800 text-sm text-slate-300">⚙️ Datos de la liga y sistema de puntos</button>
  return (
    <form onSubmit={save} className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-2">
      <input required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} className={input} />
      <div className="grid grid-cols-2 gap-2">
        <input placeholder="Temporada" value={form.season || ''} onChange={e => setForm({ ...form, season: e.target.value })} className={input} />
        <input placeholder="Categoría" value={form.category || ''} onChange={e => setForm({ ...form, category: e.target.value })} className={input} />
      </div>
      <PointsFields value={form} onChange={setForm} />
      <select value={form.status} onChange={e => setForm({ ...form, status: e.target.value })} className={input}>
        <option value="active">En juego</option>
        <option value="finished">Terminada</option>
      </select>
      <div className="flex gap-2">
        <button type="button" onClick={del} className="px-3 py-2 rounded-lg bg-slate-800 text-sm text-rose-300">🗑️</button>
        <button type="button" onClick={() => setForm(null)} className="flex-1 py-2 rounded-lg bg-slate-800 text-sm">Cancelar</button>
        <button className="flex-1 py-2 rounded-lg bg-emerald-600 text-sm font-semibold">Guardar</button>
      </div>
    </form>
  )
}
