import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { toast, confirmDialog } from '../lib/ui'

// /federaciones — mis federaciones, pedir una nueva y (admin) aprobar pedidos
export default function FederationsPage() {
  const nav = useNavigate()
  const [me, setMe] = useState(null)
  const [isAdmin, setIsAdmin] = useState(false)
  const [feds, setFeds] = useState([])        // todas las que puedo ver
  const [mine, setMine] = useState([])        // ids donde soy miembro
  const [loading, setLoading] = useState(true)
  const [form, setForm] = useState(null)      // pedido nuevo
  const [saving, setSaving] = useState(false)

  useEffect(() => { load() }, [])

  async function load() {
    const { data: { session } } = await supabase.auth.getSession()
    const uid = session?.user?.id
    setMe(uid)
    const [{ data: adm }, { data: f }, { data: mem }] = await Promise.all([
      supabase.rpc('is_admin'),
      supabase.from('federations').select('*').order('name'),
      supabase.from('federation_members').select('federation_id').eq('user_id', uid),
    ])
    setIsAdmin(!!adm)
    setFeds(f || [])
    setMine((mem || []).map(x => x.federation_id))
    setLoading(false)
  }

  async function request(e) {
    e.preventDefault()
    if (!form.name?.trim()) return
    setSaving(true)
    const { error } = await supabase.from('federations').insert({
      name: form.name.trim(), city: form.city?.trim() || null, contact: form.contact?.trim() || null, notes: form.notes?.trim() || null,
    })
    setSaving(false)
    if (error) return toast('No se pudo enviar: ' + error.message)
    setForm(null)
    toast('✅ Pedido enviado. Te avisamos cuando esté aprobada.')
    load()
  }

  async function review(f, approve) {
    if (!approve && !(await confirmDialog(`¿Rechazar "${f.name}"?`, { danger: true, okText: 'Rechazar' }))) return
    const { error } = await supabase.rpc('review_federation', { p_fed: f.id, p_approve: approve })
    if (error) return toast(error.message)
    toast(approve ? `✅ ${f.name} aprobada` : 'Pedido rechazado')
    load()
  }

  async function cancelRequest(f) {
    if (!(await confirmDialog(`¿Borrar el pedido "${f.name}"?`, { danger: true, okText: 'Borrar' }))) return
    const { error } = await supabase.from('federations').delete().eq('id', f.id)
    if (error) return toast(error.message)
    load()
  }

  if (loading) return <div className="p-6 text-slate-400">Cargando…</div>

  const pending = feds.filter(f => f.status === 'pending')
  const myRequests = feds.filter(f => f.created_by === me && f.status !== 'approved')
  const myFeds = feds.filter(f => f.status === 'approved' && (mine.includes(f.id)))
  const others = feds.filter(f => f.status === 'approved' && !mine.includes(f.id))
  const input = 'w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm'

  return (
    <div className="max-w-xl mx-auto p-5 space-y-5">
      <button onClick={() => nav('/coach')} className="text-sm text-slate-400 hover:text-slate-200">← Mis equipos</button>
      <h1 className="text-2xl font-bold">🏛️ Federaciones y ligas</h1>

      {isAdmin && pending.length > 0 && (
        <section className="bg-amber-950/40 border border-amber-800 rounded-xl p-4 space-y-3">
          <h2 className="font-semibold">⏳ Pedidos para aprobar ({pending.length})</h2>
          {pending.map(f => (
            <div key={f.id} className="bg-slate-900 rounded-lg p-3 space-y-1">
              <p className="font-semibold">{f.name}</p>
              <p className="text-xs text-slate-400">{[f.city, f.contact].filter(Boolean).join(' · ')}</p>
              {f.notes && <p className="text-xs text-slate-300 whitespace-pre-line">{f.notes}</p>}
              <div className="flex gap-2 pt-1">
                <button onClick={() => review(f, true)} className="flex-1 py-1.5 rounded-lg bg-emerald-600 text-sm font-semibold">✓ Aprobar</button>
                <button onClick={() => review(f, false)} className="px-3 py-1.5 rounded-lg bg-slate-800 text-sm text-rose-300">Rechazar</button>
              </div>
            </div>
          ))}
        </section>
      )}

      {myFeds.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm text-slate-400 uppercase tracking-wide">Mis federaciones</h2>
          {myFeds.map(f => <FedCard key={f.id} f={f} onClick={() => nav(`/federacion/${f.id}`)} badge="Administrás" />)}
        </section>
      )}

      {myRequests.map(f => (
        <div key={f.id} className={`rounded-xl p-3 border text-sm ${f.status === 'rejected' ? 'bg-rose-950/30 border-rose-900' : 'bg-slate-900 border-slate-800'}`}>
          <div className="flex items-center justify-between gap-2">
            <span><b>{f.name}</b> · {f.status === 'pending' ? '⏳ esperando aprobación' : '❌ no fue aprobada'}</span>
            <button onClick={() => cancelRequest(f)} className="text-xs text-slate-400">Borrar</button>
          </div>
        </div>
      ))}

      {form ? (
        <form onSubmit={request} className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-2">
          <h2 className="font-semibold">Pedir crear una federación</h2>
          <p className="text-xs text-slate-400">La revisamos y, cuando se aprueba, quedás como administrador: vas a poder crear ligas, sumar equipos y cargar partidos.</p>
          <input required placeholder="Nombre (ej: Federación Argentina de Flag Football)" value={form.name || ''} onChange={e => setForm({ ...form, name: e.target.value })} className={input} />
          <input placeholder="Ciudad / provincia" value={form.city || ''} onChange={e => setForm({ ...form, city: e.target.value })} className={input} />
          <input placeholder="Contacto (teléfono, mail o Instagram)" value={form.contact || ''} onChange={e => setForm({ ...form, contact: e.target.value })} className={input} />
          <textarea rows={3} placeholder="Contanos un poco: cuántos equipos, qué ligas organizan…" value={form.notes || ''} onChange={e => setForm({ ...form, notes: e.target.value })} className={input} />
          <div className="flex gap-2">
            <button type="button" onClick={() => setForm(null)} className="flex-1 py-2 rounded-lg bg-slate-800 text-sm">Cancelar</button>
            <button disabled={saving} className="flex-1 py-2 rounded-lg bg-emerald-600 text-sm font-semibold disabled:opacity-50">{saving ? 'Enviando…' : 'Enviar pedido'}</button>
          </div>
        </form>
      ) : (
        <button onClick={() => setForm({})} className="w-full py-3 rounded-xl bg-slate-900 border border-dashed border-slate-700 hover:border-emerald-600 text-sm font-semibold">
          ＋ Pedir crear una federación
        </button>
      )}

      {isAdmin && (
        <p className="text-[11px] text-slate-500">Como administrador podés entrar y cargar datos en cualquier federación.</p>
      )}

      {others.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm text-slate-400 uppercase tracking-wide">Otras federaciones</h2>
          {others.map(f => <FedCard key={f.id} f={f} onClick={() => nav(`/federacion/${f.id}`)} badge={isAdmin ? 'Admin' : null} />)}
        </section>
      )}
    </div>
  )
}

function FedCard({ f, onClick, badge }) {
  return (
    <button onClick={onClick} className="w-full text-left bg-slate-900 border border-slate-800 hover:border-emerald-600 rounded-xl p-3 flex items-center gap-3 transition">
      {f.logo_url ? <img src={f.logo_url} alt="" className="w-10 h-10 rounded-lg object-cover" /> : <span className="w-10 h-10 rounded-lg bg-slate-800 flex items-center justify-center text-xl">🏛️</span>}
      <span className="flex-1 min-w-0">
        <span className="block font-semibold truncate">{f.name}</span>
        {f.city && <span className="block text-xs text-slate-400">{f.city}</span>}
      </span>
      {badge && <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-900 text-emerald-300">{badge}</span>}
      <span className="text-slate-500">›</span>
    </button>
  )
}
