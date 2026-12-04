import { useEffect, useRef, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useMembership, canEditSide } from '../lib/membership'
import PlayDesigner from '../components/play/PlayDesigner'
import PlayViewer from '../components/play/PlayViewer'
import { randomCodename } from '../lib/playNames'
import { toast, confirmDialog } from '../lib/ui'

// /team/:teamId/plays/:playId — editor de una jugada (o vista, si no puede editarla)
export default function PlayEditor() {
  const { teamId, playId } = useParams()
  const nav = useNavigate()
  const m = useMembership(teamId)
  const [play, setPlay] = useState(null)
  const [tagsText, setTagsText] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)       // hay cambios sin guardar
  const pending = useRef({})
  const timer = useRef(null)
  const savingId = useRef(playId)   // a qué jugada pertenecen los cambios pendientes

  useEffect(() => { load() }, [playId])

  // Si se sale de la página con cambios sin guardar, los mandamos igual
  useEffect(() => () => { flush() }, [])

  async function load() {
    await flush()
    savingId.current = playId
    setLoading(true)
    const { data } = await supabase.from('plays').select('*').eq('id', playId).maybeSingle()
    setPlay(data)
    setTagsText((data?.tags || []).join(', '))
    setLoading(false)
  }

  async function flush() {
    clearTimeout(timer.current)
    const patch = pending.current
    pending.current = {}
    if (Object.keys(patch).length === 0) return
    setSaving(true)
    const { error } = await supabase.from('plays').update(patch).eq('id', savingId.current)
    setSaving(false)
    if (error) {
      // Devolvemos los cambios a la cola para no perderlos
      pending.current = { ...patch, ...pending.current }
      toast('No se pudo guardar: ' + error.message)
      return false
    }
    if (Object.keys(pending.current).length === 0) setDirty(false)
    return true
  }

  // Botón Guardar: incluye las etiquetas aunque no se haya salido del campo
  async function saveNow() {
    const tags = tagsText.split(',').map(t => t.trim().replace(/^#/, '')).filter(Boolean)
    pending.current = { ...pending.current, tags }
    setPlay(p => ({ ...p, tags }))
    await flush()
  }

  // Guardado automático (agrupa cambios durante 700 ms)
  function update(patch) {
    setPlay(p => ({ ...p, ...patch }))
    setDirty(true)
    pending.current = { ...pending.current, ...patch }
    clearTimeout(timer.current)
    timer.current = setTimeout(flush, 700)
  }

  async function duplicate() {
    await flush()
    const { id, created_at, updated_at, created_by, ...rest } = play
    const { data, error } = await supabase.from('plays').insert({ ...rest, name: `${play.name} (copia)`, shared: false }).select('id').single()
    if (error) return toast(error.message)
    nav(`/team/${teamId}/plays/${data.id}`)
  }

  async function remove() {
    if (!await confirmDialog(`¿Eliminar "${play.name}"? También se quita de los playbooks donde esté.`)) return
    clearTimeout(timer.current); pending.current = {}
    const { error } = await supabase.from('plays').delete().eq('id', playId)
    if (error) return toast(error.message)
    nav(`/team/${teamId}/playbook`, { replace: true })
  }

  async function goBack() {
    await flush()
    nav(`/team/${teamId}/playbook`)
  }

  if (loading || m.loading) return <div className="p-6 text-slate-400">Cargando…</div>
  if (!play) return <div className="p-6 text-red-400">Jugada no encontrada</div>

  const editable = canEditSide(m.roles, play.side)
  const sideLabel = play.side === 'offense' ? '⚔️ Ofensiva' : '🛡️ Defensa'

  // ------------- Solo lectura (jugadores y coaches del otro lado) -------------
  if (!editable) {
    return (
      <div className="max-w-xl mx-auto p-5 space-y-4">
        <div className="flex items-center justify-between">
          <button onClick={() => nav(`/team/${teamId}/playbook`)} className="text-sm text-slate-400 hover:text-slate-200">← Playbook</button>
          <button onClick={() => nav(`/team/${teamId}/print?play=${play.id}&mode=sheets`)} className="text-xs px-3 py-1.5 bg-slate-800 hover:bg-slate-700 rounded">📄 PDF</button>
        </div>
        <div>
          <p className="text-xs text-slate-500">{sideLabel}{play.formation && ` · ${play.formation}`}</p>
          <h1 className="text-2xl font-bold">{play.name}</h1>
          {play.tags.length > 0 && (
            <div className="flex flex-wrap gap-1 mt-1">
              {play.tags.map(t => <span key={t} className="text-xs px-2 py-0.5 rounded bg-slate-800 text-emerald-300">#{t}</span>)}
            </div>
          )}
        </div>
        <PlayViewer diagram={play.diagram} animatable />
        {play.notes && <p className="text-sm text-slate-300 bg-slate-900 border border-slate-800 rounded-lg p-3 whitespace-pre-line">{play.notes}</p>}
      </div>
    )
  }

  // ------------- Editor -------------
  const input = 'w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm outline-none focus:border-emerald-500'

  return (
    <div className="max-w-xl mx-auto p-5 space-y-4">
      <div className="flex items-center justify-between">
        <button onClick={goBack} className="text-sm text-slate-400 hover:text-slate-200">← Playbook</button>
        <div className="flex items-center gap-2">
          <button
            onClick={saveNow} disabled={saving}
            className={`text-xs px-3 py-1.5 rounded font-semibold transition ${dirty ? 'bg-emerald-600 hover:bg-emerald-500 text-white' : 'bg-slate-800 text-emerald-400'}`}
          >
            {saving ? 'Guardando…' : dirty ? '💾 Guardar' : '✓ Guardado'}
          </button>
          <button onClick={async () => { await saveNow(); nav(`/team/${teamId}/print?play=${play.id}&mode=sheets`) }} className="text-xs px-3 py-1.5 bg-slate-800 hover:bg-slate-700 rounded" title="Ficha en PDF con notas">📄</button>
          <button onClick={duplicate} className="text-xs px-3 py-1.5 bg-slate-800 hover:bg-slate-700 rounded">📑 Duplicar</button>
          <button onClick={remove} className="text-xs px-3 py-1.5 bg-slate-800 hover:bg-slate-700 rounded text-rose-400" title="Eliminar jugada" aria-label="Eliminar jugada">🗑️</button>
        </div>
      </div>

      <div className="space-y-2">
        <p className="text-xs text-slate-500">{sideLabel}</p>
        <div className="flex gap-2">
          <input value={play.name} onChange={e => update({ name: e.target.value })} placeholder="Nombre de la jugada" className={`${input} text-lg font-bold`} />
          <button
            type="button" onClick={() => update({ name: randomCodename([play.name]) })}
            className="px-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-lg" title="Sugerir un nombre en clave"
          >🎲</button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <input value={play.formation || ''} onChange={e => update({ formation: e.target.value || null })} placeholder={play.side === 'offense' ? 'Formación (ej: Trips der)' : 'Cobertura (ej: Cover 2)'} className={input} />
          <input
            value={tagsText}
            onChange={e => { setTagsText(e.target.value); setDirty(true) }}
            onBlur={() => update({ tags: tagsText.split(',').map(t => t.trim().replace(/^#/, '')).filter(Boolean) })}
            placeholder="Etiquetas: red zone, 3er down" className={input}
          />
        </div>
      </div>

      <PlayDesigner
        key={play.id}
        initialDiagram={play.diagram}
        side={play.side}
        fileName={play.name}
        onChange={(diagram) => update({ diagram })}
      />

      <textarea
        rows={3} value={play.notes || ''} onChange={e => update({ notes: e.target.value })}
        placeholder="Notas: lecturas del QB, a quién buscar primero, contra qué defensa sirve…"
        className={input}
      />

      <label className="flex items-center gap-2 text-sm bg-slate-900 border border-slate-800 rounded-lg p-3">
        <input type="checkbox" checked={play.shared} onChange={e => update({ shared: e.target.checked })} />
        Mostrarla a los jugadores
        <span className="text-xs text-slate-500">(también la ven si está en un playbook compartido)</span>
      </label>
    </div>
  )
}
