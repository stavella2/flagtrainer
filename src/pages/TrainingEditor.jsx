import { useEffect, useState, useRef } from 'react'
import { useParams, useNavigate, Navigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useMembership } from '../lib/membership'
import DrillDesigner from '../components/DrillDesigner'
import { getYouTubeEmbedUrl, toLocalDateStr } from '../lib/utils'

const BLOCK_TYPES = [
  { value: 'warmup',    label: '🔥 Calentamiento' },
  { value: 'drill',     label: '🎯 Drills' },
  { value: 'offense',   label: '⚔️ Ofensiva' },
  { value: 'defense',   label: '🛡️ Defensiva' },
  { value: 'scrimmage', label: '🏈 Scrimmage' },
]

export default function TrainingEditor() {
  const { teamId, trainingId } = useParams()
  const nav = useNavigate()
  const membership = useMembership(teamId)
  const [training, setTraining] = useState(null)
  const [blocks, setBlocks] = useState([])
  const [players, setPlayers] = useState([])
  const [rsvps, setRsvps] = useState([])
  const [attendance, setAttendance] = useState([])
  const [loading, setLoading] = useState(true)
  const [showAttendance, setShowAttendance] = useState(false)
  const [saving, setSaving] = useState(false)
  const [activeDiagram, setActiveDiagram] = useState(null)

  const debounceRef = useRef({})

  useEffect(() => { load() }, [trainingId])

  async function load() {
    setLoading(true)
    const [{ data: t }, { data: b }, { data: p }, { data: r }, { data: a }] = await Promise.all([
      supabase.from('trainings').select('*').eq('id', trainingId).single(),
      supabase.from('training_blocks').select('*').eq('training_id', trainingId).order('order_index'),
      supabase.from('players').select('*').eq('team_id', teamId).eq('active', true).order('name'),
      supabase.from('rsvps').select('*, players(name, number)').eq('training_id', trainingId),
      supabase.from('attendance').select('*').eq('training_id', trainingId),
    ])
    setTraining(t); setBlocks(b || []); setPlayers(p || []); setRsvps(r || []); setAttendance(a || [])
    setLoading(false)
  }

  function updateField(field, value) {
    setTraining(t => ({ ...t, [field]: value }))
    if (debounceRef.current[field]) clearTimeout(debounceRef.current[field])
    debounceRef.current[field] = setTimeout(async () => {
      setSaving(true)
      await supabase.from('trainings').update({ [field]: value }).eq('id', trainingId)
      setSaving(false)
    }, 500)
  }

  async function saveTraining(patch) {
    setSaving(true)
    await supabase.from('trainings').update(patch).eq('id', trainingId)
    setTraining(t => ({ ...t, ...patch }))
    setSaving(false)
  }

  async function addBlock() {
    const next = blocks.length
    const { data, error } = await supabase.from('training_blocks').insert({
      training_id: trainingId, type: 'drill', title: 'Nuevo bloque', duration_min: 10, order_index: next,
    }).select().single()
    if (error) return alert(error.message)
    setBlocks([...blocks, data])
  }

  function updateBlockLocal(id, patch) {
    setBlocks(bs => bs.map(b => b.id === id ? { ...b, ...patch } : b))
  }

  function updateBlockDebounced(id, patch, fieldKey) {
    updateBlockLocal(id, patch)
    const key = `block_${id}_${fieldKey}`
    if (debounceRef.current[key]) clearTimeout(debounceRef.current[key])
    debounceRef.current[key] = setTimeout(async () => {
      await supabase.from('training_blocks').update(patch).eq('id', id)
    }, 500)
  }

  async function removeBlock(id) {
    if (!confirm('¿Eliminar bloque?')) return
    await supabase.from('training_blocks').delete().eq('id', id)
    setBlocks(blocks.filter(b => b.id !== id))
  }

  async function moveBlock(id, dir) {
    const idx = blocks.findIndex(b => b.id === id)
    const swap = idx + dir
    if (swap < 0 || swap >= blocks.length) return
    const a = blocks[idx], b = blocks[swap]
    setBlocks(bs => { const c = [...bs]; c[idx] = b; c[swap] = a; return c })
    await Promise.all([
      supabase.from('training_blocks').update({ order_index: swap }).eq('id', a.id),
      supabase.from('training_blocks').update({ order_index: idx }).eq('id', b.id),
    ])
  }

  async function markAttendance(playerId, status) {
    const existing = attendance.find(a => a.player_id === playerId)
    if (existing) {
      await supabase.from('attendance').update({ status }).eq('id', existing.id)
      setAttendance(as => as.map(a => a.player_id === playerId ? { ...a, status } : a))
    } else {
      const { data } = await supabase.from('attendance').insert({
        training_id: trainingId, player_id: playerId, status,
      }).select().single()
      if (data) setAttendance(as => [...as, data])
    }
  }

  async function publish() {
    if (blocks.length === 0) return alert('Agregá al menos un bloque antes de publicar')
    await saveTraining({ status: 'published' })
    alert('Entrenamiento publicado ✅ El equipo ya lo puede ver')
  }

  async function saveAsTemplate() {
    const select = document.getElementById('template-block-select')
    if (!select) return
    const block = blocks[select.value]
    const { data: { user } } = await supabase.auth.getUser()
    
    setSaving(true)
    const { error } = await supabase.from('templates').insert({
      coach_id: user.id,
      title: block.title,
      description: block.description,
      type: block.type,
      duration_min: block.duration_min,
      diagram: block.diagram || {},
      video_url: block.video_url || null,
      status: 'pending'
    })
    setSaving(false)

    if (error) return alert(error.message)
    alert('¡Plantilla guardada! El admin debe aprobarla para que sea pública.')
  }

  // --- DUPLICAR ENTRENAMIENTO ---
  async function duplicateTraining() {
    if (!confirm('¿Duplicar este entrenamiento para la próxima semana? Se creará un borrador nuevo.')) return
    
    const nextWeek = new Date(training.date + 'T00:00')
    nextWeek.setDate(nextWeek.getDate() + 7)
    const nextWeekStr = toLocalDateStr(nextWeek)

    setSaving(true)

    const { data: newTraining, error } = await supabase.from('trainings').insert({
      team_id: teamId,
      date: nextWeekStr,
      start_time: training.start_time,
      location: training.location,
      notes: training.notes,
      status: 'draft'
    }).select().single()

    if (error) {
      setSaving(false)
      return alert('Error al duplicar: ' + error.message)
    }

    if (blocks.length > 0) {
      const newBlocks = blocks.map(b => ({
        training_id: newTraining.id,
        type: b.type,
        title: b.title,
        description: b.description,
        duration_min: b.duration_min,
        diagram: b.diagram,
        video_url: b.video_url,
        order_index: b.order_index
      }))
      await supabase.from('training_blocks').insert(newBlocks)
    }

    setSaving(false)
    alert('¡Entrenamiento duplicado con éxito!')
    nav(`/coach/team/${teamId}/training/${newTraining.id}`)
  }

  // Solo coaches pueden editar entrenamientos
  if (!membership.loading && !membership.isCoach) {
    return <Navigate to={membership.isMember ? `/team/${teamId}` : '/coach'} replace />
  }
  if (loading || membership.loading) return <div className="p-6 text-slate-400">Cargando…</div>
  if (!training) return <div className="p-6 text-red-400">Entrenamiento no encontrado</div>

  const totalMin = blocks.reduce((s, b) => s + (b.duration_min || 0), 0)
  const yesCount = rsvps.filter(r => r.status === 'yes').length

  return (
    <div className="max-w-2xl mx-auto p-6 space-y-5">
      {/* HEADER CON BOTON DUPLICAR */}
      <div className="flex items-center justify-between">
        <button onClick={() => nav(`/coach/team/${teamId}`)} className="text-sm text-slate-400 hover:text-slate-200">← Volver al equipo</button>
        <div className="flex items-center gap-3">
          {saving && <span className="text-xs text-emerald-400">Guardando…</span>}
          <button onClick={duplicateTraining} className="text-xs px-3 py-1.5 bg-slate-800 hover:bg-slate-700 rounded text-slate-300 font-medium transition">
            📑 Duplicar
          </button>
        </div>
      </div>

      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Entrenamiento</h1>
        <span className={`text-xs px-3 py-1 rounded-full ${
          training.status === 'published' ? 'bg-emerald-900 text-emerald-300' :
          training.status === 'done' ? 'bg-slate-700 text-slate-300' :
          'bg-amber-900 text-amber-300'
        }`}>{training.status}</span>
      </div>

      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-xs text-slate-500">Fecha</label>
            <input type="date" value={training.date || ''} onChange={e => updateField('date', e.target.value)} className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700" />
          </div>
          <div>
            <label className="text-xs text-slate-500">Hora inicio</label>
            <input type="time" value={training.start_time?.slice(0,5) || ''} onChange={e => updateField('start_time', e.target.value || null)} className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700" />
          </div>
        </div>
        <div>
          <label className="text-xs text-slate-500">Lugar</label>
          <input type="text" placeholder="Cancha, dirección…" value={training.location || ''} onChange={e => updateField('location', e.target.value)} className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700" />
        </div>
        <div>
          <label className="text-xs text-slate-500">Notas</label>
          <textarea placeholder="Objetivo del entrenamiento, aclaraciones…" rows={2} value={training.notes || ''} onChange={e => updateField('notes', e.target.value)} className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700" />
        </div>
      </div>

      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">Bloques ({blocks.length})</h2>
          <span className="text-xs text-slate-400">Total: {totalMin} min</span>
        </div>

        {blocks.length === 0 && <p className="text-sm text-slate-500 text-center py-4">Todavía no hay bloques. Agregá el primero.</p>}

        {blocks.map((b, idx) => (
          <div key={b.id} className="border border-slate-800 rounded-lg p-3 space-y-2 bg-slate-950">
            <div className="flex items-center gap-2">
              <select value={b.type} onChange={e => updateBlockDebounced(b.id, { type: e.target.value }, 'type')} className="px-2 py-1.5 rounded bg-slate-800 border border-slate-700 text-sm">
                {BLOCK_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
              <input type="number" min={0} value={b.duration_min} onChange={e => updateBlockDebounced(b.id, { duration_min: parseInt(e.target.value) || 0 }, 'duration')} className="w-20 px-2 py-1.5 rounded bg-slate-800 border border-slate-700 text-sm" />
              <span className="text-xs text-slate-500">min</span>
              <div className="ml-auto flex gap-1">
                <button onClick={() => moveBlock(b.id, -1)} disabled={idx === 0} className="px-2 py-1 text-xs bg-slate-800 rounded disabled:opacity-30">↑</button>
                <button onClick={() => moveBlock(b.id, 1)} disabled={idx === blocks.length - 1} className="px-2 py-1 text-xs bg-slate-800 rounded disabled:opacity-30">↓</button>
                <button onClick={() => removeBlock(b.id)} className="px-2 py-1 text-xs bg-rose-900 text-rose-300 rounded">✕</button>
              </div>
            </div>
            <input type="text" placeholder="Título del bloque" value={b.title} onChange={e => updateBlockDebounced(b.id, { title: e.target.value }, 'title')} className="w-full px-2 py-1.5 rounded bg-slate-800 border border-slate-700 text-sm font-medium" />
            <textarea placeholder="Descripción / drills concretos…" rows={2} value={b.description || ''} onChange={e => updateBlockDebounced(b.id, { description: e.target.value }, 'description')} className="w-full px-2 py-1.5 rounded bg-slate-800 border border-slate-700 text-sm" />

            <div className="pt-2">
              <input
                type="text" 
                placeholder="Link de video de YouTube (opcional)" 
                value={b.video_url || ''}
                onChange={e => updateBlockDebounced(b.id, { video_url: e.target.value }, 'video_url')}
                className="w-full px-2 py-1.5 rounded bg-slate-800 border border-slate-700 text-sm"
              />
              {b.video_url && getYouTubeEmbedUrl(b.video_url) && (
                <div className="mt-2 aspect-video w-full rounded-lg overflow-hidden border border-slate-700">
                  <iframe width="100%" height="100%" src={getYouTubeEmbedUrl(b.video_url)} title="Video del ejercicio" frameBorder="0" allowFullScreen></iframe>
                </div>
              )}
            </div>

            <div className="pt-2">
              <button onClick={() => setActiveDiagram(activeDiagram === b.id ? null : b.id)} className="text-xs px-2 py-1.5 bg-slate-800 hover:bg-slate-700 rounded text-emerald-400 font-medium transition">
                {activeDiagram === b.id ? '▲ Ocultar Pizarra' : '🎨 Dibujar Ejercicio'}
              </button>
              {activeDiagram === b.id && (
                <div className="mt-2">
                  <DrillDesigner initialData={b.diagram} onChange={(newDiagram) => updateBlockDebounced(b.id, { diagram: newDiagram }, 'diagram')} />
                </div>
              )}
            </div>
          </div>
        ))}

        <button onClick={addBlock} className="w-full py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-sm font-medium">+ Agregar bloque</button>

        {blocks.length > 0 && (
          <div className="pt-4 mt-2 border-t border-slate-800">
            <p className="text-xs text-slate-500 mb-2">¿Querés reutilizar estos bloques en el futuro?</p>
            <div className="flex gap-2">
              <select id="template-block-select" className="flex-1 px-2 py-1.5 rounded bg-slate-800 border border-slate-700 text-sm">
                {blocks.map((b, i) => <option key={b.id} value={i}>Bloque {i+1}: {b.title}</option>)}
              </select>
              <button onClick={saveAsTemplate} className="px-3 py-1.5 bg-amber-600 hover:bg-amber-500 rounded text-sm font-medium whitespace-nowrap">💾 Guardar como plantilla</button>
            </div>
          </div>
        )}
      </div>

      {training.status === 'draft' && (
        <button onClick={publish} className="w-full py-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 font-semibold">Publicar para el equipo</button>
      )}

      {training.status !== 'draft' && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Confirmaciones</h2>
            <span className="text-sm text-emerald-400">{yesCount} / {players.length} van</span>
          </div>
          <div className="space-y-1 text-sm">
            {players.map(p => {
              const r = rsvps.find(r => r.player_id === p.id)
              const label = !r ? '—' : r.status === 'yes' ? '✅' : r.status === 'maybe' ? '❔' : '❌'
              return <div key={p.id} className="flex justify-between"><span>{p.number && `#${p.number} `}{p.name}</span><span>{label}</span></div>
            })}
          </div>
        </div>
      )}

      {training.status !== 'draft' && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
          <button onClick={() => setShowAttendance(s => !s)} className="w-full flex items-center justify-between font-semibold">
            <span>Marcar asistencia</span>
            <span className="text-slate-400">{showAttendance ? '▲' : '▼'}</span>
          </button>
          {showAttendance && (
            <div className="space-y-2">
              {players.map(p => {
                const a = attendance.find(a => a.player_id === p.id)
                const status = a?.status
                return (
                  <div key={p.id} className="flex items-center justify-between gap-2">
                    <span className="text-sm">{p.number && `#${p.number} `}{p.name}</span>
                    <div className="flex gap-1">
                      {[{ v: 'present', l: '✅' },{ v: 'late', l: '🕐' },{ v: 'absent', l: '❌' },{ v: 'injured', l: '🤕' }].map(opt => (
                        <button key={opt.v} onClick={() => markAttendance(p.id, opt.v)} className={`px-2 py-1 rounded text-sm ${status === opt.v ? 'bg-emerald-600' : 'bg-slate-800'}`}>{opt.l}</button>
                      ))}
                    </div>
                  </div>
                )
              })}
              <button onClick={() => saveTraining({ status: 'done' })} className="w-full mt-2 py-2 rounded-lg bg-slate-700 hover:bg-slate-600 text-sm font-medium">Cerrar entrenamiento (marcar como realizado)</button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}