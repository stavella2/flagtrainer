import { useEffect, useState } from 'react'
import { useParams, useNavigate, Navigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useMembership, canEditSide, canManagePlaybooks } from '../lib/membership'
import PlayViewer from '../components/play/PlayViewer'
import { buildFormation, buildDefense } from '../components/play/presets'
import { emptyDiagram } from '../components/play/field'
import { toast, confirmDialog, promptDialog } from '../lib/ui'
import PlayCaller from '../components/PlayCaller'
import { loadPlayStats, pctCls } from '../lib/playStats'

const SIDES = { offense: '⚔️ Ofensiva', defense: '🛡️ Defensa' }

// Diagrama inicial de una jugada nueva, para no arrancar con la cancha vacía
function starterDiagram(side) {
  const offense = buildFormation('spread')
  if (side === 'offense') return { ...emptyDiagram(), players: offense }
  const def = buildDefense('cover2', offense)
  return { ...emptyDiagram(), players: [...offense, ...def.players], routes: def.routes, zones: def.zones }
}

// Tarjeta de jugada con miniatura (fuera del componente para no re-montarse en cada tecla)
function PlayCard({ p, isCoach, onOpen, children, stat }) {
  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden hover:border-emerald-600 transition">
      <div className="cursor-pointer" onClick={onOpen}>
        <PlayViewer diagram={p.diagram} maxScale={1.2} className="rounded-none border-0" />
        <div className="p-2">
          <p className="text-sm font-semibold leading-tight">{p.name}</p>
          <div className="flex flex-wrap gap-1 mt-1">
            {p.formation && <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">{p.formation}</span>}
            {p.tags.map(t => <span key={t} className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-emerald-300">#{t}</span>)}
            {isCoach && p.shared && <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-900 text-sky-200">👀 jugadores</span>}
            {stat && <span className={`text-[10px] px-1.5 py-0.5 rounded ${pctCls(stat.pct)}`} title={`Salió ${stat.ok} de ${stat.tries} veces`}>📈 {stat.pct}% · {stat.tries}</span>}
          </div>
        </div>
      </div>
      {children}
    </div>
  )
}

// /team/:teamId/playbook — jugadas de ofensiva, de defensa y playbooks.
// Los coaches ven todo; los jugadores, solo lo compartido.
export default function PlaybookPage() {
  const { teamId } = useParams()
  const nav = useNavigate()
  const m = useMembership(teamId)
  const [tab, setTab] = useState('offense')
  const [team, setTeam] = useState(null)
  const [plays, setPlays] = useState([])
  const [playbooks, setPlaybooks] = useState([])
  const [links, setLinks] = useState([])          // playbook_plays
  const [openPlaybook, setOpenPlaybook] = useState(null)
  const [search, setSearch] = useState('')
  const [caller, setCaller] = useState(null)
  const [stats, setStats] = useState({})          // % de éxito por jugada       // id del playbook abierto en el llamador
  const [loading, setLoading] = useState(true)

  useEffect(() => { if (m.isMember) load() }, [m.isMember, teamId])

  async function load() {
    const [{ data: t }, { data: p }, { data: pb }] = await Promise.all([
      supabase.from('teams').select('id, name').eq('id', teamId).single(),
      supabase.from('plays').select('*').eq('team_id', teamId).order('name'),
      supabase.from('playbooks').select('*').eq('team_id', teamId).order('created_at'),
    ])
    const ids = (pb || []).map(x => x.id)
    const { data: l } = ids.length
      ? await supabase.from('playbook_plays').select('*').in('playbook_id', ids).order('order_index')
      : { data: [] }
    setTeam(t); setPlays(p || []); setPlaybooks(pb || []); setLinks(l || [])
    loadPlayStats(teamId).then(setStats)
    setLoading(false)
  }

  async function createPlay(side) {
    const { data, error } = await supabase.from('plays')
      .insert({ team_id: teamId, side, name: side === 'offense' ? 'Nueva jugada' : 'Nueva defensa', diagram: starterDiagram(side) })
      .select('id').single()
    if (error) return toast(error.message)
    nav(`/team/${teamId}/plays/${data.id}`)
  }

  async function createPlaybook() {
    const name = await promptDialog('Nombre del playbook', { placeholder: 'Ej: Partido sábado, Red zone', okText: 'Crear' })
    if (!name?.trim()) return
    const { data, error } = await supabase.from('playbooks').insert({ team_id: teamId, name: name.trim() }).select().single()
    if (error) return toast(error.message)
    await load()
    setOpenPlaybook(data.id)
  }

  async function updatePlaybook(id, patch) {
    setPlaybooks(pbs => pbs.map(pb => pb.id === id ? { ...pb, ...patch } : pb))
    const { error } = await supabase.from('playbooks').update(patch).eq('id', id)
    if (error) toast(error.message)
  }

  async function deletePlaybook(id) {
    if (!await confirmDialog('¿Eliminar este playbook? Las jugadas no se borran.')) return
    const { error } = await supabase.from('playbooks').delete().eq('id', id)
    if (error) return toast(error.message)
    setOpenPlaybook(null)
    load()
  }

  async function togglePlayInPlaybook(pbId, playId) {
    const exists = links.find(l => l.playbook_id === pbId && l.play_id === playId)
    if (exists) {
      const { error } = await supabase.from('playbook_plays').delete().eq('playbook_id', pbId).eq('play_id', playId)
      if (error) return toast('⚠️ No se pudo quitar: ' + error.message)
    } else {
      const order = links.filter(l => l.playbook_id === pbId).length
      const { error } = await supabase.from('playbook_plays').insert({ playbook_id: pbId, play_id: playId, order_index: order })
      if (error) return toast(error.message)
    }
    load()
  }

  async function movePlay(pbId, playId, dir) {
    const list = links.filter(l => l.playbook_id === pbId).sort((a, b) => a.order_index - b.order_index)
    const i = list.findIndex(l => l.play_id === playId), j = i + dir
    if (j < 0 || j >= list.length) return
    ;[list[i], list[j]] = [list[j], list[i]]
    await Promise.all(list.map((l, idx) =>
      supabase.from('playbook_plays').update({ order_index: idx }).eq('playbook_id', pbId).eq('play_id', l.play_id)))
    load()
  }

  if (m.loading) return <div className="p-6 text-slate-400">Cargando…</div>
  if (!m.isMember) return <Navigate to="/coach" replace />
  if (loading) return <div className="p-6 text-slate-400">Cargando playbook…</div>

  const backTo = m.isCoach ? `/coach/team/${teamId}` : `/team/${teamId}`
  const q = search.trim().toLowerCase()
  const filtered = plays
    .filter(p => p.side === tab)
    .filter(p => !q || p.name.toLowerCase().includes(q) || (p.formation || '').toLowerCase().includes(q) || p.tags.some(t => t.toLowerCase().includes(q)))

  const tabBtn = (key, label) => (
    <button onClick={() => { setTab(key); setOpenPlaybook(null) }} className={`flex-1 py-2 rounded-lg text-sm font-medium transition ${tab === key ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`}>{label}</button>
  )

  return (
    <div className="max-w-3xl mx-auto p-5 space-y-4">
      {caller && <PlayCaller teamId={teamId} initialSource={caller} canLog={m.isCoach} onClose={() => { setCaller(null); loadPlayStats(teamId).then(setStats) }} />}
      <button onClick={() => nav(backTo)} className="text-sm text-slate-400 hover:text-slate-200">← Volver</button>
      <div>
        <p className="text-xs text-slate-500 uppercase tracking-wide">{team?.name}</p>
        <h1 className="text-2xl font-bold">📘 Playbook</h1>
      </div>

      <div className="flex gap-2">
        {tabBtn('offense', SIDES.offense)}
        {tabBtn('defense', SIDES.defense)}
        {tabBtn('books', '📚 Playbooks')}
      </div>

      {/* ------------- JUGADAS ------------- */}
      {tab !== 'books' && (
        <>
          {/* Houdini: el generador de jugadas */}
          {tab === 'offense' && canEditSide(m.roles, 'offense') && (
            <button
              onClick={() => nav(`/team/${teamId}/generator`)}
              className="w-full text-left rounded-xl p-4 border border-violet-700 bg-gradient-to-r from-violet-900/70 via-indigo-900/60 to-slate-900 hover:border-violet-400 transition flex items-center gap-3"
            >
              <span className="text-4xl leading-none">🎩</span>
              <span className="flex-1 min-w-0">
                <span className="block font-bold text-lg leading-tight">Houdini</span>
                <span className="block text-xs text-violet-200/80">El mago de las jugadas: elegí la situación y saca 3 jugadas de la galera.</span>
              </span>
              <span className="text-violet-300 text-xl">›</span>
            </button>
          )}

          {/* Quiz del playbook: para todos */}
          {plays.filter(p => p.diagram?.players?.length).length >= 2 && (
            <button
              onClick={() => nav(`/team/${teamId}/quiz`)}
              className="w-full text-left rounded-xl p-3 border border-amber-700/70 bg-gradient-to-r from-amber-900/50 to-slate-900 hover:border-amber-400 transition flex items-center gap-3"
            >
              <span className="text-3xl leading-none">🧠</span>
              <span className="flex-1 min-w-0">
                <span className="block font-bold leading-tight">Quiz del playbook</span>
                <span className="block text-xs text-amber-200/80">¿Te sabés las jugadas? Jugá y subí en el ranking del mes.</span>
              </span>
              <span className="text-amber-300 text-xl">›</span>
            </button>
          )}

          <input
            placeholder="Buscar por nombre, formación o #etiqueta…" value={search} onChange={e => setSearch(e.target.value)}
            className="w-full min-w-0 px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm outline-none focus:border-emerald-500"
          />
          {(canEditSide(m.roles, tab) || filtered.length > 0) && (
            <div className="grid grid-cols-2 gap-2">
              {canEditSide(m.roles, tab) && (
                <button onClick={() => createPlay(tab)} className="py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-sm font-semibold">+ Nueva {tab === 'offense' ? 'jugada' : 'defensa'}</button>
              )}
              {filtered.length > 0 && (
                <button onClick={() => nav(`/team/${teamId}/print?side=${tab}`)} className={`py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sm ${canEditSide(m.roles, tab) ? '' : 'col-span-2'}`}>🖨️ Imprimir / PDF</button>
              )}
            </div>
          )}

          {filtered.length === 0 && (
            <p className="text-sm text-slate-500 text-center py-8">
              {m.isCoach ? 'Todavía no hay jugadas acá.' : 'El cuerpo técnico todavía no compartió jugadas.'}
            </p>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {filtered.map(p => <PlayCard key={p.id} p={p} stat={stats[p.id]} isCoach={m.isCoach} onOpen={() => nav(`/team/${teamId}/plays/${p.id}`)} />)}
          </div>
        </>
      )}

      {/* ------------- PLAYBOOKS ------------- */}
      {tab === 'books' && (
        <>
          {canManagePlaybooks(m.roles) && !openPlaybook && (
            <button onClick={createPlaybook} className="w-full py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-sm font-semibold">+ Nuevo playbook</button>
          )}

          {!openPlaybook && (
            <div className="space-y-2">
              {playbooks.length === 0 && (
                <p className="text-sm text-slate-500 text-center py-8">
                  {m.isCoach ? 'Armá un playbook juntando jugadas (por ejemplo, las del próximo partido).' : 'No hay playbooks compartidos todavía.'}
                </p>
              )}
              {playbooks.map(pb => {
                const count = links.filter(l => l.playbook_id === pb.id).length
                return (
                  <div key={pb.id} onClick={() => setOpenPlaybook(pb.id)} className="bg-slate-900 border border-slate-800 rounded-xl p-4 cursor-pointer hover:border-emerald-600 transition flex items-center justify-between">
                    <div>
                      <p className="font-semibold">{pb.name}</p>
                      <p className="text-xs text-slate-500">{count} jugada{count === 1 ? '' : 's'}</p>
                    </div>
                    {m.isCoach && <span className={`text-[10px] px-2 py-1 rounded-full ${pb.shared ? 'bg-sky-900 text-sky-200' : 'bg-slate-800 text-slate-400'}`}>{pb.shared ? '👀 Compartido' : 'Solo staff'}</span>}
                  </div>
                )
              })}
            </div>
          )}

          {openPlaybook && (() => {
            const pb = playbooks.find(x => x.id === openPlaybook)
            if (!pb) return null
            const editable = canManagePlaybooks(m.roles)
            const inBook = links.filter(l => l.playbook_id === pb.id).sort((a, b) => a.order_index - b.order_index)
              .map(l => plays.find(p => p.id === l.play_id)).filter(Boolean)
            const notIn = plays.filter(p => !inBook.includes(p))
            return (
              <div className="space-y-4">
                <button onClick={() => setOpenPlaybook(null)} className="text-xs text-slate-400 hover:text-slate-200">← Todos los playbooks</button>

                {editable ? (
                  <div className="bg-slate-900 border border-slate-800 rounded-xl p-3 space-y-2">
                    <input value={pb.name} onChange={e => setPlaybooks(pbs => pbs.map(x => x.id === pb.id ? { ...x, name: e.target.value } : x))}
                      onBlur={e => updatePlaybook(pb.id, { name: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 font-semibold" />
                    <div className="flex items-center justify-between gap-2">
                      <label className="flex items-center gap-2 text-sm">
                        <input type="checkbox" checked={pb.shared} onChange={e => updatePlaybook(pb.id, { shared: e.target.checked })} />
                        Compartir con los jugadores
                      </label>
                      <button onClick={() => deletePlaybook(pb.id)} className="text-xs text-rose-400">Eliminar</button>
                    </div>
                  </div>
                ) : (
                  <h2 className="text-xl font-bold">{pb.name}</h2>
                )}

                {inBook.length > 0 && (
                  <div className="grid grid-cols-2 gap-2">
                    <button onClick={() => nav(`/team/${teamId}/print?playbook=${pb.id}`)} className="py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sm font-semibold">
                      🖨️ Imprimir / PDF
                    </button>
                    <button onClick={() => setCaller(pb.id)} className="py-2.5 rounded-lg bg-violet-900/60 hover:bg-violet-800/60 border border-violet-700 text-sm font-semibold">
                      📣 Llamador
                    </button>
                  </div>
                )}

                {inBook.length === 0 && <p className="text-sm text-slate-500 text-center py-4">Este playbook todavía no tiene jugadas.</p>}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {inBook.map((p, i) => (
                    <PlayCard key={p.id} p={p} stat={stats[p.id]} isCoach={m.isCoach} onOpen={() => nav(`/team/${teamId}/plays/${p.id}`)}>
                      {editable && (
                        <div className="flex border-t border-slate-800">
                          <button onClick={() => movePlay(pb.id, p.id, -1)} disabled={i === 0} className="flex-1 py-1.5 text-xs hover:bg-slate-800 disabled:opacity-30">←</button>
                          <button onClick={() => togglePlayInPlaybook(pb.id, p.id)} className="flex-1 py-1.5 text-xs text-rose-400 hover:bg-slate-800">Quitar</button>
                          <button onClick={() => movePlay(pb.id, p.id, 1)} disabled={i === inBook.length - 1} className="flex-1 py-1.5 text-xs hover:bg-slate-800 disabled:opacity-30">→</button>
                        </div>
                      )}
                    </PlayCard>
                  ))}
                </div>

                {editable && notIn.length > 0 && (
                  <div className="bg-slate-900 border border-slate-800 rounded-xl p-3 space-y-1">
                    <p className="text-xs text-slate-400 mb-1">Agregar jugadas:</p>
                    {notIn.map(p => (
                      <button key={p.id} onClick={() => togglePlayInPlaybook(pb.id, p.id)} className="w-full text-left text-sm px-2 py-1.5 rounded hover:bg-slate-800 flex justify-between">
                        <span>{p.name}</span>
                        <span className="text-xs text-slate-500">{p.side === 'offense' ? '⚔️' : '🛡️'} +</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )
          })()}
        </>
      )}
    </div>
  )
}
