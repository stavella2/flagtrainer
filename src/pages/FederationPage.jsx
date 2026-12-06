import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { toast } from '../lib/ui'

const input = 'w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm'
const EMPTY_LEAGUE = { name: '', season: String(new Date().getFullYear()), category: '', points_win: 3, points_draw: 1, points_loss: 0 }

// /federacion/:fedId — ligas de la federación
export default function FederationPage() {
  const { fedId } = useParams()
  const nav = useNavigate()
  const [fed, setFed] = useState(null)
  const [leagues, setLeagues] = useState([])
  const [canEdit, setCanEdit] = useState(false)
  const [loading, setLoading] = useState(true)
  const [form, setForm] = useState(null)
  const [editInfo, setEditInfo] = useState(null)

  useEffect(() => { load() }, [fedId])

  async function load() {
    const [{ data: f }, { data: l }, { data: can }] = await Promise.all([
      supabase.from('federations').select('*').eq('id', fedId).maybeSingle(),
      supabase.from('leagues').select('*').eq('federation_id', fedId).order('created_at', { ascending: false }),
      supabase.rpc('is_fed_admin', { p_fed: fedId }),
    ])
    setFed(f); setLeagues(l || []); setCanEdit(!!can); setLoading(false)
  }

  async function createLeague(e) {
    e.preventDefault()
    const { data, error } = await supabase.from('leagues').insert({
      federation_id: fedId, name: form.name.trim(), season: form.season?.trim() || null, category: form.category?.trim() || null,
      points_win: Number(form.points_win), points_draw: Number(form.points_draw), points_loss: Number(form.points_loss),
    }).select().single()
    if (error) return toast(error.message)
    nav(`/liga/${data.id}`)
  }

  async function saveInfo(e) {
    e.preventDefault()
    const { error } = await supabase.from('federations').update({
      name: editInfo.name.trim(), city: editInfo.city || null, contact: editInfo.contact || null,
    }).eq('id', fedId)
    if (error) return toast(error.message)
    setEditInfo(null); load()
  }

  if (loading) return <div className="p-6 text-slate-400">Cargando…</div>
  if (!fed) return <div className="p-6 text-slate-400">No encontramos esta federación.</div>

  const active = leagues.filter(l => l.status === 'active')
  const finished = leagues.filter(l => l.status !== 'active')

  return (
    <div className="max-w-xl mx-auto p-5 space-y-5">
      <button onClick={() => nav('/federaciones')} className="text-sm text-slate-400 hover:text-slate-200">← Federaciones</button>

      {editInfo ? (
        <form onSubmit={saveInfo} className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-2">
          <input required value={editInfo.name} onChange={e => setEditInfo({ ...editInfo, name: e.target.value })} className={input} />
          <input placeholder="Ciudad" value={editInfo.city || ''} onChange={e => setEditInfo({ ...editInfo, city: e.target.value })} className={input} />
          <input placeholder="Contacto" value={editInfo.contact || ''} onChange={e => setEditInfo({ ...editInfo, contact: e.target.value })} className={input} />
          <div className="flex gap-2">
            <button type="button" onClick={() => setEditInfo(null)} className="flex-1 py-2 rounded-lg bg-slate-800 text-sm">Cancelar</button>
            <button className="flex-1 py-2 rounded-lg bg-emerald-600 text-sm font-semibold">Guardar</button>
          </div>
        </form>
      ) : (
        <div className="flex items-start gap-3">
          <span className="w-12 h-12 rounded-xl bg-slate-800 flex items-center justify-center text-2xl shrink-0">🏛️</span>
          <div className="flex-1 min-w-0">
            <h1 className="text-2xl font-bold leading-tight">{fed.name}</h1>
            <p className="text-xs text-slate-400">{[fed.city, fed.contact].filter(Boolean).join(' · ')}</p>
            {fed.status !== 'approved' && <p className="text-xs text-amber-300 mt-1">⏳ Esperando aprobación</p>}
          </div>
          {canEdit && <button onClick={() => setEditInfo(fed)} className="text-xs px-2 py-1.5 rounded-lg bg-slate-800">✏️</button>}
        </div>
      )}

      <section className="space-y-2">
        <h2 className="text-sm text-slate-400 uppercase tracking-wide">Ligas</h2>
        {active.length === 0 && !canEdit && <p className="text-sm text-slate-500">Todavía no hay ligas.</p>}
        {active.map(l => <LeagueCard key={l.id} l={l} onClick={() => nav(`/liga/${l.id}`)} />)}

        {canEdit && (form ? (
          <form onSubmit={createLeague} className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-2">
            <h3 className="font-semibold">Nueva liga</h3>
            <input required placeholder="Nombre (ej: Liga Metropolitana)" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} className={input} />
            <div className="grid grid-cols-2 gap-2">
              <input placeholder="Temporada (ej: 2027)" value={form.season} onChange={e => setForm({ ...form, season: e.target.value })} className={input} />
              <input placeholder="Categoría (ej: Mixto)" value={form.category} onChange={e => setForm({ ...form, category: e.target.value })} className={input} />
            </div>
            <PointsFields value={form} onChange={setForm} />
            <div className="flex gap-2">
              <button type="button" onClick={() => setForm(null)} className="flex-1 py-2 rounded-lg bg-slate-800 text-sm">Cancelar</button>
              <button className="flex-1 py-2 rounded-lg bg-emerald-600 text-sm font-semibold">Crear liga</button>
            </div>
          </form>
        ) : (
          <button onClick={() => setForm(EMPTY_LEAGUE)} className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 font-semibold">＋ Nueva liga</button>
        ))}
      </section>

      {finished.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm text-slate-400 uppercase tracking-wide">Terminadas</h2>
          {finished.map(l => <LeagueCard key={l.id} l={l} onClick={() => nav(`/liga/${l.id}`)} />)}
        </section>
      )}
    </div>
  )
}

function LeagueCard({ l, onClick }) {
  return (
    <button onClick={onClick} className="w-full text-left bg-slate-900 border border-slate-800 hover:border-emerald-600 rounded-xl p-3 flex items-center gap-3 transition">
      <span className="text-2xl">🏆</span>
      <span className="flex-1 min-w-0">
        <span className="block font-semibold truncate">{l.name}</span>
        <span className="block text-xs text-slate-400">{[l.season, l.category].filter(Boolean).join(' · ') || ' '}</span>
      </span>
      <span className="text-slate-500">›</span>
    </button>
  )
}

// Sistema de puntos de la liga (lo usa también la pantalla de la liga)
export function PointsFields({ value, onChange }) {
  const field = (key, label) => (
    <label className="text-xs text-slate-400 space-y-1">
      <span>{label}</span>
      <input type="number" min="0" max="10" value={value[key]} onChange={e => onChange({ ...value, [key]: e.target.value })}
        className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm text-slate-100" />
    </label>
  )
  return (
    <div>
      <p className="text-xs text-slate-400 mb-1">Puntos por partido</p>
      <div className="grid grid-cols-3 gap-2">
        {field('points_win', 'Ganado')}
        {field('points_draw', 'Empatado')}
        {field('points_loss', 'Perdido')}
      </div>
    </div>
  )
}
