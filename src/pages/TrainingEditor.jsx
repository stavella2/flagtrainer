import { useEffect, useState, useRef } from 'react'
import { useParams, useNavigate, Navigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useMembership } from '../lib/membership'
import DrillDesigner from '../components/DrillDesigner'
import PlayViewer from '../components/play/PlayViewer'
import { getYouTubeEmbedUrl, toLocalDateStr, TRAINING_STATUS, addMinutes, formatTrainingDate } from '../lib/utils'
import { toast, confirmDialog } from '../lib/ui'

const BLOCK_TYPES = [
  { value: 'talk',      label: '🗣️ Charla' },
  { value: 'warmup',    label: '🔥 Calentamiento' },
  { value: 'drill',     label: '🎯 Drills' },
  { value: 'offense',   label: '⚔️ Ofensiva' },
  { value: 'defense',   label: '🛡️ Defensiva' },
  { value: 'scrimmage', label: '🏈 Scrimmage' },
  { value: 'cooldown',  label: '🧘 Vuelta a la calma' },
]
// Qué jugadas del playbook se pueden asociar según el tipo de bloque
const PLAY_SIDES = { offense: ['offense'], defense: ['defense'], scrimmage: ['offense', 'defense'] }

const ATTENDANCE_OPTS = [
  { v: 'present', l: '✅', t: 'Presente' },
  { v: 'late',    l: '🕐', t: 'Tarde' },
  { v: 'absent',  l: '❌', t: 'Ausente' },
  { v: 'injured', l: '🤕', t: 'Lesionado' },
]

export default function TrainingEditor() {
  const { teamId, trainingId } = useParams()
  const nav = useNavigate()
  const membership = useMembership(teamId)
  const [team, setTeam] = useState(null)
  const [training, setTraining] = useState(null)
  const [blocks, setBlocks] = useState([])
  const [players, setPlayers] = useState([])
  const [rsvps, setRsvps] = useState([])
  const [attendance, setAttendance] = useState([])
  const [teamPlays, setTeamPlays] = useState([])
  const [templates, setTemplates] = useState(null)   // null = no cargadas todavía
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  const [collapsed, setCollapsed] = useState({})        // bloques plegados
  const [activeDiagram, setActiveDiagram] = useState(null)
  const [pickingPlays, setPickingPlays] = useState(null) // id del bloque que está eligiendo jugadas
  const [showTemplates, setShowTemplates] = useState(false)
  const [publishing, setPublishing] = useState(false)    // panel de confirmación de publicación
  const [notifyNews, setNotifyNews] = useState(true)

  const debounceRef = useRef({})

  useEffect(() => { load() }, [trainingId])

  async function load() {
    setLoading(true)
    const [{ data: tm }, { data: t }, { data: b }, { data: p }, { data: r }, { data: a }, { data: pl }] = await Promise.all([
      supabase.from('teams').select('id, name').eq('id', teamId).single(),
      supabase.from('trainings').select('*').eq('id', trainingId).single(),
      supabase.from('training_blocks').select('*').eq('training_id', trainingId).order('order_index'),
      supabase.from('players').select('*').eq('team_id', teamId).eq('active', true).order('name'),
      supabase.from('rsvps').select('*').eq('training_id', trainingId),
      supabase.from('attendance').select('*').eq('training_id', trainingId),
      supabase.from('plays').select('id, name, side, formation, diagram').eq('team_id', teamId).order('name'),
    ])
    setTeam(tm); setTraining(t); setBlocks(b || []); setPlayers(p || []); setRsvps(r || []); setAttendance(a || []); setTeamPlays(pl || [])
    // Si hay muchos bloques, arrancan plegados para que la página no sea eterna
    if ((b || []).length > 3) setCollapsed(Object.fromEntries(b.map(x => [x.id, true])))
    setLoading(false)
  }

  const notify = (text) => toast(text)

  // ---------------- Datos del entrenamiento ----------------
  function updateField(field, value) {
    setTraining(t => ({ ...t, [field]: value }))
    clearTimeout(debounceRef.current[field])
    debounceRef.current[field] = setTimeout(async () => {
      setSaving(true)
      const { error } = await supabase.from('trainings').update({ [field]: value }).eq('id', trainingId)
      setSaving(false)
      if (error) notify('⚠️ No se pudo guardar: ' + error.message)
    }, 500)
  }

  async function saveTraining(patch) {
    setSaving(true)
    const { error } = await supabase.from('trainings').update(patch).eq('id', trainingId)
    setSaving(false)
    if (error) { notify('⚠️ ' + error.message); return false }
    setTraining(t => ({ ...t, ...patch }))
    return true
  }

  async function publish() {
    if (blocks.length === 0) return notify('Agregá al menos un bloque antes de publicar')
    if (!(await saveTraining({ status: 'published' }))) return
    setPublishing(false)
    if (notifyNews) {
      const when = `${formatTrainingDate(training.date)}${training.start_time ? ` a las ${training.start_time.slice(0, 5)}` : ''}`
      const { error } = await supabase.from('posts').insert({
        team_id: teamId, author_id: membership.userId,
        body: `📅 Nuevo entrenamiento: ${when}${training.location ? ` en ${training.location}` : ''}.\n¡Entrá a la app y confirmá si venís!`,
      })
      if (error) toast('⚠️ Se publicó, pero no se pudo avisar en Novedades: ' + error.message)
    }
    notify('✅ Publicado. El equipo ya lo puede ver.')
  }

  async function changeStatus(status) {
    if (status === training.status) return
    if (status === 'published' && training.status === 'draft') return setPublishing(true)
    if (status === 'draft' && !await confirmDialog('¿Volver a borrador? Los jugadores dejan de verlo.')) return
    if (await saveTraining({ status })) notify(`Estado: ${TRAINING_STATUS[status].label}`)
  }

  async function deleteTraining() {
    if (!await confirmDialog('¿Eliminar este entrenamiento? Se borran sus bloques, confirmaciones y asistencia. No se puede deshacer.')) return
    const { error } = await supabase.from('trainings').delete().eq('id', trainingId)
    if (error) return notify('⚠️ ' + error.message)
    nav(`/coach/team/${teamId}`, { replace: true })
  }

  async function duplicateTraining() {
    if (!await confirmDialog('¿Duplicar este entrenamiento para la semana siguiente? Se crea un borrador nuevo.')) return
    const nextWeek = new Date(training.date + 'T00:00')
    nextWeek.setDate(nextWeek.getDate() + 7)
    setSaving(true)
    const { data: nt, error } = await supabase.from('trainings').insert({
      team_id: teamId, date: toLocalDateStr(nextWeek), start_time: training.start_time,
      location: training.location, notes: training.notes, status: 'draft',
    }).select().single()
    if (error) { setSaving(false); return notify('⚠️ ' + error.message) }
    if (blocks.length) {
      const { error: bErr } = await supabase.from('training_blocks').insert(blocks.map((b, i) => ({
        training_id: nt.id, type: b.type, title: b.title, description: b.description,
        duration_min: b.duration_min, diagram: b.diagram, video_url: b.video_url,
        play_ids: b.play_ids || [], order_index: i,
      })))
      if (bErr) toast('⚠️ Se creó el entrenamiento, pero no se copiaron los bloques: ' + bErr.message)
    }
    setSaving(false)
    nav(`/coach/team/${teamId}/training/${nt.id}`)
    notify('📑 Duplicado. Estás editando el nuevo borrador.')
  }

  // ---------------- Bloques ----------------
  const nextOrder = () => blocks.reduce((m, b) => Math.max(m, b.order_index ?? 0), -1) + 1

  async function addBlock(fields = {}) {
    const { data, error } = await supabase.from('training_blocks').insert({
      training_id: trainingId, type: 'drill', title: 'Nuevo bloque', duration_min: 10, order_index: nextOrder(), ...fields,
    }).select().single()
    if (error) return notify('⚠️ ' + error.message)
    setBlocks(bs => [...bs, data])
    setCollapsed(c => ({ ...c, [data.id]: false }))
  }

  function updateBlockDebounced(id, patch, fieldKey) {
    setBlocks(bs => bs.map(b => b.id === id ? { ...b, ...patch } : b))
    const key = `block_${id}_${fieldKey}`
    clearTimeout(debounceRef.current[key])
    debounceRef.current[key] = setTimeout(async () => {
      const { error } = await supabase.from('training_blocks').update(patch).eq('id', id)
      if (error) notify('⚠️ No se pudo guardar el bloque: ' + error.message)
    }, 500)
  }

  async function removeBlock(id) {
    if (!await confirmDialog('¿Eliminar este bloque?')) return
    const { error } = await supabase.from('training_blocks').delete().eq('id', id)
    if (error) return notify('⚠️ ' + error.message)
    setBlocks(bs => bs.filter(b => b.id !== id))
  }

  async function moveBlock(id, dir) {
    const idx = blocks.findIndex(b => b.id === id)
    const swap = idx + dir
    if (swap < 0 || swap >= blocks.length) return
    const next = [...blocks]
    ;[next[idx], next[swap]] = [next[swap], next[idx]]
    setBlocks(next.map((b, i) => ({ ...b, order_index: i })))
    // Renumeramos todos para que el orden quede prolijo
    await Promise.all(next.map((b, i) => supabase.from('training_blocks').update({ order_index: i }).eq('id', b.id)))
  }

  function togglePlay(block, playId) {
    const ids = block.play_ids || []
    const play_ids = ids.includes(playId) ? ids.filter(x => x !== playId) : [...ids, playId]
    updateBlockDebounced(block.id, { play_ids }, 'play_ids')
  }

  async function saveAsTemplate(block) {
    setSaving(true)
    const { error } = await supabase.from('templates').insert({
      coach_id: membership.userId, title: block.title, description: block.description,
      type: block.type, duration_min: block.duration_min, diagram: block.diagram || {},
      video_url: block.video_url || null, status: 'pending',
    })
    setSaving(false)
    if (error) return notify('⚠️ ' + error.message)
    notify('💾 Plantilla guardada. Queda pendiente hasta que la apruebe el admin.')
  }

  async function openTemplates() {
    setShowTemplates(s => !s)
    if (templates) return
    const { data } = await supabase.from('templates').select('*').order('title')
    setTemplates((data || []).filter(t => t.status === 'approved' || t.coach_id === membership.userId))
  }

  async function addFromTemplate(t) {
    await addBlock({
      type: t.type || 'drill', title: t.title, description: t.description,
      duration_min: t.duration_min || 10, diagram: t.diagram || {}, video_url: t.video_url,
    })
    setShowTemplates(false)
    notify(`📚 "${t.title}" agregado`)
  }

  // ---------------- Asistencia ----------------
  async function markAttendance(playerId, status) {
    const before = attendance
    const existing = attendance.find(a => a.player_id === playerId)
    if (existing && existing.status === status) {
      // Tocar de nuevo el mismo estado lo borra
      setAttendance(as => as.filter(a => a.player_id !== playerId))
      const { error } = await supabase.from('attendance').delete().eq('id', existing.id)
      if (error) { setAttendance(before); notify('⚠️ No se pudo borrar la marca: ' + error.message) }
      return
    }
    // upsert: si por un doble toque ya existía, la actualiza en vez de duplicarla
    setAttendance(as => existing ? as.map(a => a.player_id === playerId ? { ...a, status } : a) : [...as, { player_id: playerId, status, training_id: trainingId }])
    const { data, error } = await supabase.from('attendance')
      .upsert({ training_id: trainingId, player_id: playerId, status }, { onConflict: 'training_id,player_id' })
      .select().single()
    if (error) { setAttendance(before); return notify('⚠️ No se pudo guardar la asistencia: ' + error.message) }
    setAttendance(as => as.map(a => a.player_id === playerId ? data : a))
  }

  // Completa solo a los que todavía no tienen marca
  async function bulkAttendance(rule) {
    const rows = []
    for (const p of players) {
      if (attendance.some(a => a.player_id === p.id)) continue
      const status = rule(p)
      if (status) rows.push({ training_id: trainingId, player_id: p.id, status })
    }
    if (!rows.length) return notify('No hay jugadores sin marcar para completar')
    const { data, error } = await supabase.from('attendance')
      .upsert(rows, { onConflict: 'training_id,player_id', ignoreDuplicates: true }).select()
    if (error) return notify('⚠️ ' + error.message)
    setAttendance(as => [...as, ...(data || [])])
    notify(`✅ ${rows.length} jugador${rows.length === 1 ? '' : 'es'} marcado${rows.length === 1 ? '' : 's'}`)
  }

  const isInjured = (p) => p.injured_until && p.injured_until >= training.date

  function fillFromRsvps() {
    bulkAttendance(p => {
      if (isInjured(p)) return 'injured'
      const r = rsvps.find(x => x.player_id === p.id)?.status
      return r === 'yes' ? 'present' : r === 'no' ? 'absent' : null
    })
  }

  async function remindPending() {
    const pending = players.filter(p => !rsvps.some(r => r.player_id === p.id) && !isInjured(p))
    if (!pending.length) return notify('Ya respondieron todos 🙌')
    const when = `${formatTrainingDate(training.date, { weekday: 'long', day: 'numeric' })}${training.start_time ? ` ${training.start_time.slice(0, 5)}` : ''}`
    const body = `📣 Falta que confirmen para el entrenamiento del ${when}: ${pending.map(p => p.name).join(', ')}. ¡Entren a la app y respondan! 🙏`
    const { error } = await supabase.from('messages').insert({ team_id: teamId, channel: 'team', author_id: membership.userId, body })
    if (error) return notify('⚠️ ' + error.message)
    notify('📣 Recordatorio enviado al chat del equipo')
  }

  // ---------------- Render ----------------
  if (!membership.loading && !membership.isCoach) {
    return <Navigate to={membership.isMember ? `/team/${teamId}` : '/coach'} replace />
  }
  if (loading || membership.loading) return <div className="p-6 text-slate-400">Cargando…</div>
  if (!training) return <div className="p-6 text-red-400">Entrenamiento no encontrado</div>

  const totalMin = blocks.reduce((s, b) => s + (b.duration_min || 0), 0)
  const start = training.start_time?.slice(0, 5)
  let elapsed = 0
  const schedule = blocks.map(b => { const from = elapsed; elapsed += b.duration_min || 0; return from })

  const rsvpOf = (p) => rsvps.find(r => r.player_id === p.id)?.status
  const groups = {
    yes:     players.filter(p => rsvpOf(p) === 'yes'),
    maybe:   players.filter(p => rsvpOf(p) === 'maybe'),
    no:      players.filter(p => rsvpOf(p) === 'no'),
    pending: players.filter(p => !rsvpOf(p)),
  }
  const attCount = (v) => attendance.filter(a => a.status === v).length
  const playsById = Object.fromEntries(teamPlays.map(p => [p.id, p]))
  const input = 'w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700'

  return (
    <div className="max-w-2xl mx-auto p-5 space-y-5">
      {/* ENCABEZADO */}
      <div className="flex items-center justify-between gap-2">
        <button onClick={() => nav(`/coach/team/${teamId}`)} className="text-sm text-slate-400 hover:text-slate-200">← Volver</button>
        <div className="flex items-center gap-1.5">
          {saving && <span className="text-xs text-emerald-400">Guardando…</span>}
          <button onClick={duplicateTraining} className="text-xs px-3 py-1.5 bg-slate-800 hover:bg-slate-700 rounded">📑 Duplicar</button>
          <button onClick={deleteTraining} className="text-xs px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 rounded text-rose-400" title="Eliminar entrenamiento">🗑️</button>
        </div>
      </div>

      <div>
        <h1 className="text-2xl font-bold">{training.date ? formatTrainingDate(training.date) : 'Entrenamiento'}</h1>
        <p className="text-xs text-slate-500">{team?.name}{start && ` · ${start} a ${addMinutes(start, totalMin)}`} · {totalMin} min</p>
      </div>

      {blocks.length > 0 && (
        <button onClick={() => nav(`/coach/team/${teamId}/training/${trainingId}/live`)} className="w-full py-3 rounded-xl bg-emerald-700 hover:bg-emerald-600 font-semibold">
          ▶️ Modo cancha
        </button>
      )}

      {/* ESTADO */}
      <div className="grid grid-cols-3 gap-1 bg-slate-900 border border-slate-800 rounded-xl p-1">
        {Object.entries(TRAINING_STATUS).map(([k, s]) => (
          <button key={k} onClick={() => changeStatus(k)} className={`py-2 rounded-lg text-sm font-medium transition ${training.status === k ? s.cls : 'text-slate-400 hover:bg-slate-800'}`}>{s.label}</button>
        ))}
      </div>

      {publishing && (
        <div className="bg-emerald-950/40 border border-emerald-700 rounded-xl p-4 space-y-3">
          <p className="font-semibold">¿Publicar el entrenamiento?</p>
          <p className="text-sm text-slate-300">Los jugadores lo van a ver y van a poder confirmar si van.</p>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={notifyNews} onChange={e => setNotifyNews(e.target.checked)} /> 📰 Avisar en Novedades</label>
          <div className="flex gap-2">
            <button onClick={() => setPublishing(false)} className="flex-1 py-2 rounded-lg bg-slate-800 text-sm">Cancelar</button>
            <button onClick={publish} className="flex-1 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-sm font-semibold">Publicar</button>
          </div>
        </div>
      )}

      {/* DATOS */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-xs text-slate-500">Fecha</label>
            <input type="date" value={training.date || ''} onChange={e => updateField('date', e.target.value)} className={input} />
          </div>
          <div>
            <label className="text-xs text-slate-500">Hora de inicio</label>
            <input type="time" value={start || ''} onChange={e => updateField('start_time', e.target.value || null)} className={input} />
          </div>
        </div>
        <div>
          <label className="text-xs text-slate-500">Lugar</label>
          <input type="text" placeholder="Cancha, dirección…" value={training.location || ''} onChange={e => updateField('location', e.target.value)} className={input} />
        </div>
        <div>
          <label className="text-xs text-slate-500">Notas para el equipo</label>
          <textarea placeholder="Objetivo del entrenamiento, qué traer, aclaraciones…" rows={2} value={training.notes || ''} onChange={e => updateField('notes', e.target.value)} className={input} />
        </div>
      </div>

      {/* BLOQUES */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">Bloques ({blocks.length})</h2>
          <span className="text-xs text-slate-400">Total: {totalMin} min</span>
        </div>

        {blocks.length === 0 && <p className="text-sm text-slate-500 text-center py-4">Todavía no hay bloques. Agregá el primero o traelo de una plantilla.</p>}

        {blocks.map((b, idx) => {
          const isCollapsed = collapsed[b.id]
          const sides = PLAY_SIDES[b.type]
          const linked = (b.play_ids || []).map(id => playsById[id]).filter(Boolean)
          const range = start ? `${addMinutes(start, schedule[idx])}–${addMinutes(start, schedule[idx] + (b.duration_min || 0))}` : null
          return (
            <div key={b.id} className="border border-slate-800 rounded-lg bg-slate-950">
              {/* Encabezado del bloque */}
              <div className="flex items-center gap-2 p-2.5">
                <button onClick={() => setCollapsed(c => ({ ...c, [b.id]: !isCollapsed }))} className="flex-1 text-left min-w-0">
                  <p className="text-sm font-medium truncate">
                    <span className="text-slate-500 text-xs mr-1">{range || `${b.duration_min} min`}</span>
                    {BLOCK_TYPES.find(t => t.value === b.type)?.label.split(' ')[0]} {b.title}
                  </p>
                  {isCollapsed && linked.length > 0 && <p className="text-[11px] text-sky-300 truncate">📘 {linked.map(p => p.name).join(', ')}</p>}
                </button>
                <div className="flex gap-1 shrink-0">
                  <button onClick={() => moveBlock(b.id, -1)} disabled={idx === 0} className="px-2 py-1 text-xs bg-slate-800 rounded disabled:opacity-30">↑</button>
                  <button onClick={() => moveBlock(b.id, 1)} disabled={idx === blocks.length - 1} className="px-2 py-1 text-xs bg-slate-800 rounded disabled:opacity-30">↓</button>
                  <button onClick={() => setCollapsed(c => ({ ...c, [b.id]: !isCollapsed }))} className="px-2 py-1 text-xs bg-slate-800 rounded">{isCollapsed ? '▼' : '▲'}</button>
                </div>
              </div>

              {!isCollapsed && (
                <div className="px-3 pb-3 space-y-2 border-t border-slate-800 pt-3">
                  <div className="flex items-center gap-2">
                    <select value={b.type} onChange={e => updateBlockDebounced(b.id, { type: e.target.value }, 'type')} className="px-2 py-1.5 rounded bg-slate-800 border border-slate-700 text-sm">
                      {BLOCK_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                    </select>
                    <input type="number" min={0} value={b.duration_min} onChange={e => updateBlockDebounced(b.id, { duration_min: parseInt(e.target.value) || 0 }, 'duration')} className="w-16 px-2 py-1.5 rounded bg-slate-800 border border-slate-700 text-sm" />
                    <span className="text-xs text-slate-500">min</span>
                  </div>
                  <input type="text" placeholder="Título del bloque" value={b.title} onChange={e => updateBlockDebounced(b.id, { title: e.target.value }, 'title')} className="w-full px-2 py-1.5 rounded bg-slate-800 border border-slate-700 text-sm font-medium" />
                  <textarea placeholder="Descripción / drills concretos…" rows={2} value={b.description || ''} onChange={e => updateBlockDebounced(b.id, { description: e.target.value }, 'description')} className="w-full px-2 py-1.5 rounded bg-slate-800 border border-slate-700 text-sm" />

                  {/* Jugadas del playbook */}
                  {sides && (
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs text-slate-400">📘 Jugadas:</span>
                        {linked.map(p => (
                          <span key={p.id} className="text-xs px-2 py-1 rounded-full bg-sky-900/60 text-sky-200 flex items-center gap-1">
                            {p.name}
                            <button onClick={() => togglePlay(b, p.id)} className="text-sky-300 hover:text-white">✕</button>
                          </span>
                        ))}
                        <button onClick={() => setPickingPlays(pickingPlays === b.id ? null : b.id)} className="text-xs px-2 py-1 rounded-full bg-slate-800 hover:bg-slate-700 text-sky-300">
                          {pickingPlays === b.id ? 'Listo' : '+ Agregar del playbook'}
                        </button>
                      </div>
                      {pickingPlays === b.id && (
                        <div className="bg-slate-900 border border-slate-800 rounded-lg p-2 max-h-56 overflow-y-auto space-y-0.5">
                          {teamPlays.filter(p => sides.includes(p.side)).length === 0 && (
                            <p className="text-xs text-slate-500 p-2">No hay jugadas de este tipo en el playbook todavía.</p>
                          )}
                          {teamPlays.filter(p => sides.includes(p.side)).map(p => (
                            <label key={p.id} className="flex items-center gap-2 text-sm px-2 py-1.5 rounded hover:bg-slate-800 cursor-pointer">
                              <input type="checkbox" checked={(b.play_ids || []).includes(p.id)} onChange={() => togglePlay(b, p.id)} />
                              <span className="flex-1 truncate">{p.name}</span>
                              <span className="text-[10px] text-slate-500">{p.side === 'offense' ? '⚔️' : '🛡️'} {p.formation}</span>
                            </label>
                          ))}
                        </div>
                      )}
                      {linked.length > 0 && pickingPlays !== b.id && (
                        <div className="grid grid-cols-3 gap-1.5">
                          {linked.map(p => (
                            <div key={p.id} className="rounded overflow-hidden border border-slate-800">
                              <PlayViewer diagram={p.diagram} maxScale={0.8} className="rounded-none border-0" />
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  <input
                    type="text" placeholder="Link de video de YouTube (opcional)" value={b.video_url || ''}
                    onChange={e => updateBlockDebounced(b.id, { video_url: e.target.value }, 'video_url')}
                    className="w-full px-2 py-1.5 rounded bg-slate-800 border border-slate-700 text-sm"
                  />
                  {b.video_url && getYouTubeEmbedUrl(b.video_url) && (
                    <div className="aspect-video w-full rounded-lg overflow-hidden border border-slate-700">
                      <iframe width="100%" height="100%" src={getYouTubeEmbedUrl(b.video_url)} title="Video del ejercicio" frameBorder="0" allowFullScreen></iframe>
                    </div>
                  )}

                  <div className="flex flex-wrap gap-1.5 pt-1">
                    <button onClick={() => setActiveDiagram(activeDiagram === b.id ? null : b.id)} className="text-xs px-2 py-1.5 bg-slate-800 hover:bg-slate-700 rounded text-emerald-400 font-medium">
                      {activeDiagram === b.id ? '▲ Ocultar pizarra' : b.diagram?.items?.length ? '🎨 Editar dibujo' : '🎨 Dibujar ejercicio'}
                    </button>
                    <button onClick={() => saveAsTemplate(b)} className="text-xs px-2 py-1.5 bg-slate-800 hover:bg-slate-700 rounded text-amber-400">💾 Guardar como plantilla</button>
                    <button onClick={() => removeBlock(b.id)} className="text-xs px-2 py-1.5 bg-slate-800 hover:bg-slate-700 rounded text-rose-400 ml-auto">🗑️ Eliminar bloque</button>
                  </div>
                  {activeDiagram === b.id && (
                    <DrillDesigner initialData={b.diagram} onChange={(d) => updateBlockDebounced(b.id, { diagram: d }, 'diagram')} />
                  )}
                </div>
              )}
            </div>
          )
        })}

        <div className="grid grid-cols-2 gap-2">
          <button onClick={() => addBlock()} className="py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-sm font-medium">+ Bloque nuevo</button>
          <button onClick={openTemplates} className="py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-sm font-medium">📚 Desde plantilla</button>
        </div>

        {showTemplates && (
          <div className="bg-slate-950 border border-slate-800 rounded-lg p-2 max-h-72 overflow-y-auto space-y-1">
            {!templates && <p className="text-xs text-slate-500 p-2">Cargando…</p>}
            {templates?.length === 0 && <p className="text-xs text-slate-500 p-2">No hay plantillas disponibles todavía.</p>}
            {templates?.map(t => (
              <button key={t.id} onClick={() => addFromTemplate(t)} className="w-full text-left px-2 py-2 rounded hover:bg-slate-800">
                <p className="text-sm">{BLOCK_TYPES.find(x => x.value === t.type)?.label.split(' ')[0]} {t.title} <span className="text-xs text-slate-500">· {t.duration_min} min</span></p>
                {t.description && <p className="text-[11px] text-slate-500 truncate">{t.description}</p>}
              </button>
            ))}
          </div>
        )}
      </div>

      {training.status === 'draft' && !publishing && (
        <button onClick={() => setPublishing(true)} className="w-full py-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 font-semibold">Publicar para el equipo</button>
      )}

      {/* CONFIRMACIONES */}
      {training.status !== 'draft' && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Confirmaciones</h2>
            <span className="text-sm text-emerald-400">{groups.yes.length} / {players.length} van</span>
          </div>
          <div className="grid grid-cols-4 gap-1.5 text-center text-xs">
            <div className="bg-emerald-950/50 rounded p-1.5"><p className="text-lg font-bold">{groups.yes.length}</p>✅ Van</div>
            <div className="bg-amber-950/50 rounded p-1.5"><p className="text-lg font-bold">{groups.maybe.length}</p>❔ Tal vez</div>
            <div className="bg-rose-950/50 rounded p-1.5"><p className="text-lg font-bold">{groups.no.length}</p>❌ No</div>
            <div className="bg-slate-800 rounded p-1.5"><p className="text-lg font-bold">{groups.pending.length}</p>Sin responder</div>
          </div>
          {[['yes', '✅ Van'], ['maybe', '❔ Tal vez'], ['no', '❌ No van'], ['pending', '⏳ Sin responder']].map(([k, label]) => groups[k].length > 0 && (
            <div key={k}>
              <p className="text-[11px] text-slate-500 mb-0.5">{label}</p>
              <p className="text-sm text-slate-300">
                {groups[k].map(p => `${p.number != null ? `#${p.number} ` : ''}${p.name}${isInjured(p) ? ' 🤕' : ''}`).join(' · ')}
              </p>
            </div>
          ))}
          {groups.pending.length > 0 && training.status === 'published' && (
            <button onClick={remindPending} className="w-full py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-sm">📣 Recordar en el chat a los que no respondieron</button>
          )}
        </div>
      )}

      {/* ASISTENCIA */}
      {training.status !== 'draft' && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Asistencia</h2>
            <span className="text-xs text-slate-400">✅ {attCount('present')} · 🕐 {attCount('late')} · ❌ {attCount('absent')} · 🤕 {attCount('injured')}</span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button onClick={fillFromRsvps} className="py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs">⚡ Completar con las confirmaciones</button>
            <button onClick={() => bulkAttendance(p => (isInjured(p) ? 'injured' : 'present'))} className="py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs">✅ Resto presentes</button>
          </div>
          <p className="text-[11px] text-slate-500">Los atajos solo completan a los que no tienen marca. Tocá de nuevo una marca para borrarla.</p>
          <div className="space-y-1.5">
            {players.map(p => {
              const status = attendance.find(a => a.player_id === p.id)?.status
              const r = rsvpOf(p)
              return (
                <div key={p.id} className="flex items-center justify-between gap-2">
                  <span className="text-sm truncate">
                    {p.number != null && <span className="text-slate-500">#{p.number} </span>}{p.name}
                    <span className="text-[10px] text-slate-500 ml-1">{r === 'yes' ? '(dijo sí)' : r === 'no' ? '(dijo no)' : r === 'maybe' ? '(tal vez)' : ''}{isInjured(p) ? ' 🤕' : ''}</span>
                  </span>
                  <div className="flex gap-1 shrink-0">
                    {ATTENDANCE_OPTS.map(opt => (
                      <button key={opt.v} title={opt.t} onClick={() => markAttendance(p.id, opt.v)} className={`w-9 h-8 rounded text-sm ${status === opt.v ? 'bg-emerald-600 ring-2 ring-emerald-300' : 'bg-slate-800 opacity-60 hover:opacity-100'}`}>{opt.l}</button>
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
          {training.status === 'published' && (
            <button onClick={() => changeStatus('done')} className="w-full mt-1 py-2 rounded-lg bg-slate-700 hover:bg-slate-600 text-sm font-medium">🏁 Cerrar entrenamiento (marcar como realizado)</button>
          )}
        </div>
      )}
    </div>
  )
}
