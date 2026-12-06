import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { toast, confirmDialog, promptDialog } from '../lib/ui'
import { MEDICAL_KINDS, REVIEW_STATUS, REG_STATUS, medicalState, fmtDate, fmtMoney } from '../lib/docs'
import { Badge, DocFiles } from './Docs'
import { MedicalUploadForm, PaymentUploadForm } from './DocForms'
import { TeamBadge } from '../pages/LeaguePage'

const input = 'w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm'
const NO_REG = { icon: '·', label: 'Sin inscribir', cls: 'bg-slate-800 text-slate-400' }
const NO_PAY = { icon: '—', label: 'Sin pagar', cls: 'bg-slate-800 text-slate-400' }

// Pestaña "🪪 Jugadores" de la liga: inscripción, aptos y cuotas.
// La federación ve y revisa todo; cada coach ve y carga lo de su equipo.
export default function LeagueRegistry({ leagueId }) {
  const [data, setData] = useState(undefined)
  const [filter, setFilter] = useState('all')       // all | review
  const [open, setOpen] = useState(null)            // { player, team }
  const [feeForm, setFeeForm] = useState(null)

  useEffect(() => { load() }, [leagueId])

  async function load() {
    const { data, error } = await supabase.rpc('league_registry', { p_league: leagueId })
    setData(error ? null : data)
  }

  const isFed = !!data?.is_fed
  const fees = data?.fees || []

  // ¿Este jugador tiene algo para que la federación revise?
  const needsReview = (p) => p.reg?.status === 'pending' || !!p.medical_review
    || Object.values(p.payments || {}).some(x => x.status === 'pending')

  const teams = useMemo(() => (data?.teams || []).map(t => ({
    ...t, shown: filter === 'review' ? t.players.filter(needsReview) : t.players,
  })), [data, filter])
  const reviewCount = (data?.teams || []).reduce((n, t) => n + t.players.filter(needsReview).length, 0)

  // Al recargar, actualizamos también el jugador abierto
  useEffect(() => {
    if (!open || !data) return
    const t = data.teams.find(x => x.id === open.team.id)
    const p = t?.players.find(x => x.id === open.player.id)
    if (p) setOpen({ team: t, player: p })
  }, [data])

  async function enrollAll(t) {
    const rows = t.players.filter(p => !p.reg).map(p => ({ league_id: leagueId, player_id: p.id, team_id: t.id, ...(isFed ? { status: 'enabled' } : {}) }))
    if (!rows.length) return toast('Ya están todos inscriptos')
    const { error } = await supabase.from('league_players').insert(rows)
    if (error) return toast(error.message)
    toast(isFed ? `✅ ${rows.length} jugadores habilitados` : `📨 ${rows.length} jugadores inscriptos. Falta que la federación los habilite.`)
    load()
  }

  async function createFee(e) {
    e.preventDefault()
    const { error } = await supabase.from('league_fees').insert({
      league_id: leagueId, name: feeForm.name.trim(), amount: feeForm.amount === '' ? null : Number(feeForm.amount),
      due_date: feeForm.due_date || null, notes: feeForm.notes?.trim() || null,
    })
    if (error) return toast(error.message)
    setFeeForm(null); load()
  }

  async function deleteFee(f) {
    if (!(await confirmDialog(`¿Borrar la cuota "${f.name}"? Se borran también los comprobantes cargados.`, { danger: true, okText: 'Borrar' }))) return
    const { error } = await supabase.from('league_fees').delete().eq('id', f.id)
    if (error) return toast(error.message)
    load()
  }

  if (data === undefined) return <p className="text-sm text-slate-400">Cargando…</p>
  if (!data || (!isFed && !data.teams.length)) {
    return <p className="text-sm text-slate-500 bg-slate-900 border border-slate-800 rounded-xl p-4">Esta parte la ven la federación y los coaches de los equipos de la liga.</p>
  }

  return (
    <div className="space-y-4">
      {/* Cuotas de la liga */}
      <section className="bg-slate-900 border border-slate-800 rounded-xl p-3 space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-sm">💰 Cuotas</h3>
          {isFed && !feeForm && <button onClick={() => setFeeForm({ name: '', amount: '', due_date: '', notes: '' })} className="text-xs px-2.5 py-1 rounded-lg bg-emerald-600 font-semibold">＋ Cuota</button>}
        </div>
        {feeForm && (
          <form onSubmit={createFee} className="space-y-2">
            <input required placeholder="Nombre (ej: Inscripción 2027, Cuota marzo)" value={feeForm.name} onChange={e => setFeeForm({ ...feeForm, name: e.target.value })} className={input} />
            <div className="grid grid-cols-2 gap-2">
              <input type="number" min="0" step="0.01" placeholder="Monto $" value={feeForm.amount} onChange={e => setFeeForm({ ...feeForm, amount: e.target.value })} className={input} />
              <input type="date" value={feeForm.due_date} onChange={e => setFeeForm({ ...feeForm, due_date: e.target.value })} className={input} title="Vencimiento" />
            </div>
            <textarea rows={2} placeholder="Cómo pagar (alias, CBU, a quién)…" value={feeForm.notes} onChange={e => setFeeForm({ ...feeForm, notes: e.target.value })} className={input} />
            <div className="flex gap-2">
              <button type="button" onClick={() => setFeeForm(null)} className="flex-1 py-2 rounded-lg bg-slate-800 text-sm">Cancelar</button>
              <button className="flex-1 py-2 rounded-lg bg-emerald-600 text-sm font-semibold">Crear cuota</button>
            </div>
          </form>
        )}
        {fees.length === 0 && !feeForm && <p className="text-xs text-slate-500">No hay cuotas cargadas.</p>}
        {fees.map((f, i) => (
          <div key={f.id} className="flex items-center gap-2 text-sm">
            <span className="w-5 h-5 rounded bg-slate-800 text-[10px] flex items-center justify-center text-slate-300">{i + 1}</span>
            <span className="flex-1 min-w-0 truncate">{f.name} <span className="text-slate-400">{fmtMoney(f.amount)}{f.due_date && ` · vence ${fmtDate(f.due_date)}`}</span></span>
            {isFed && <button onClick={() => deleteFee(f)} className="text-xs text-slate-500 hover:text-rose-300">✕</button>}
          </div>
        ))}
      </section>

      {isFed && (
        <div className="flex gap-1.5">
          <button onClick={() => setFilter('all')} className={`px-3 py-1.5 rounded-full text-xs ${filter === 'all' ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-300'}`}>Todos</button>
          <button onClick={() => setFilter('review')} className={`px-3 py-1.5 rounded-full text-xs ${filter === 'review' ? 'bg-amber-600 text-white' : 'bg-slate-800 text-slate-300'}`}>⏳ Para revisar ({reviewCount})</button>
        </div>
      )}

      {teams.map(t => {
        const enabled = t.players.filter(p => p.reg?.status === 'enabled').length
        const aptos = t.players.filter(p => medicalState(p.medical).key === 'ok').length
        if (filter === 'review' && !t.shown.length) return null
        return (
          <section key={t.id} className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
            <div className="flex items-center gap-2 px-3 py-2 border-b border-slate-800">
              <TeamBadge team={t} size="w-6 h-6" />
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-sm truncate">{t.name}</p>
                <p className="text-[11px] text-slate-400">✅ {enabled}/{t.players.length} habilitados · 🩺 {aptos} aptos</p>
              </div>
              {t.players.some(p => !p.reg) && (
                <button onClick={() => enrollAll(t)} className="text-[11px] px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 whitespace-nowrap">
                  {isFed ? '✅ Habilitar a todos' : '📝 Inscribir a todos'}
                </button>
              )}
            </div>
            {t.shown.length === 0 ? <p className="p-3 text-xs text-slate-500">El equipo no tiene jugadores cargados.</p> : (
              <div className="divide-y divide-slate-800/70">
                {t.shown.map(p => {
                  const ms = medicalState(p.medical)
                  return (
                    <button key={p.id} onClick={() => setOpen({ team: t, player: p })} className="w-full text-left px-3 py-2 hover:bg-slate-800/40 flex items-center gap-2">
                      <span className="flex-1 min-w-0">
                        <span className="block text-sm truncate">{p.number != null && <span className="text-slate-500">#{p.number} </span>}{p.name}{needsReview(p) && isFed && <span className="text-amber-300"> •</span>}</span>
                        <span className="flex flex-wrap gap-1 mt-0.5">
                          <Badge s={p.reg ? REG_STATUS[p.reg.status] : NO_REG}>{p.reg ? REG_STATUS[p.reg.status].short : 'Sin inscribir'}</Badge>
                          <Badge s={p.medical_review && ms.key !== 'ok' ? REVIEW_STATUS.pending : ms}>Apto</Badge>
                          {fees.map((f, i) => {
                            const pay = p.payments?.[f.id]
                            return <Badge key={f.id} s={pay ? REVIEW_STATUS[pay.status] : NO_PAY}>${i + 1}</Badge>
                          })}
                        </span>
                      </span>
                      <span className="text-slate-500">›</span>
                    </button>
                  )
                })}
              </div>
            )}
          </section>
        )
      })}

      {open && <PlayerSheet leagueId={leagueId} isFed={isFed} fees={fees} team={open.team} player={open.player} onClose={() => setOpen(null)} onChange={load} />}
    </div>
  )
}

// ---------------------------------------------------------------------
// Ficha de un jugador: inscripción, apto y cuotas
// ---------------------------------------------------------------------
function PlayerSheet({ leagueId, isFed, fees, team, player: p, onClose, onChange }) {
  const [expires, setExpires] = useState(() => {
    const d = new Date(); d.setFullYear(d.getFullYear() + 1)
    return d.toISOString().slice(0, 10)
  })
  const [uploadMed, setUploadMed] = useState(false)
  const [payFor, setPayFor] = useState(null)
  const ms = medicalState(p.medical)
  const toReview = p.medical_review

  async function setReg(status) {
    let note = null
    if (status === 'rejected') {
      note = await promptDialog('¿Por qué no se habilita? (lo ve el coach)', { placeholder: 'Ej: falta apto médico' })
      if (note === null) return
    }
    const { error } = p.reg
      ? await supabase.from('league_players').update({ status, note }).eq('league_id', leagueId).eq('player_id', p.id)
      : await supabase.from('league_players').insert({ league_id: leagueId, player_id: p.id, team_id: team.id, ...(isFed ? { status } : {}) })
    if (error) return toast(error.message)
    onChange()
  }

  async function unenroll() {
    const { error } = await supabase.from('league_players').delete().eq('league_id', leagueId).eq('player_id', p.id)
    if (error) return toast(error.message)
    onChange()
  }

  async function reviewMedical(rec, approve) {
    let note = null
    if (!approve) {
      note = await promptDialog('¿Qué está mal? (lo ve el jugador)', { placeholder: 'Ej: no se lee la firma del médico' })
      if (note === null) return
    }
    const { error } = await supabase.from('medical_records')
      .update(approve ? { status: 'approved', expires_on: expires || null } : { status: 'rejected', review_note: note || 'Rechazado' })
      .eq('id', rec.id)
    if (error) return toast(error.message)
    toast(approve ? '✅ Apto aprobado' : 'Estudio rechazado')
    onChange()
  }

  async function reviewPayment(pay, approve) {
    let note = null
    if (!approve) {
      note = await promptDialog('¿Qué está mal? (lo ve el jugador)', { placeholder: 'Ej: el monto no coincide' })
      if (note === null) return
    }
    const { error } = await supabase.from('fee_payments')
      .update(approve ? { status: 'approved' } : { status: 'rejected', review_note: note || 'Rechazado' }).eq('id', pay.id)
    if (error) return toast(error.message)
    onChange()
  }

  return (
    <div className="fixed inset-0 z-40 bg-black/70 flex items-end sm:items-center justify-center" onClick={onClose}>
      <div className="bg-slate-900 border border-slate-700 rounded-t-2xl sm:rounded-2xl w-full max-w-lg max-h-[92vh] overflow-y-auto p-4 space-y-4" onClick={e => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-xs text-slate-400">{team.name}</p>
            <h2 className="text-xl font-bold">{p.number != null && <span className="text-slate-500">#{p.number} </span>}{p.name}</h2>
          </div>
          <button onClick={onClose} className="text-slate-400 text-lg px-2">✕</button>
        </div>

        {/* Inscripción */}
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">📝 Inscripción</h3>
            <Badge s={p.reg ? REG_STATUS[p.reg.status] : NO_REG} />
          </div>
          {p.reg?.note && <p className="text-xs text-rose-300">Nota: {p.reg.note}</p>}
          <div className="flex gap-2 flex-wrap">
            {isFed ? (
              <>
                {p.reg?.status !== 'enabled' && <button onClick={() => setReg('enabled')} className="flex-1 py-2 rounded-lg bg-emerald-600 text-sm font-semibold">✅ Habilitar</button>}
                {p.reg?.status !== 'rejected' && <button onClick={() => setReg('rejected')} className="px-3 py-2 rounded-lg bg-slate-800 text-sm text-rose-300">No habilitar</button>}
                {p.reg && <button onClick={unenroll} className="px-3 py-2 rounded-lg bg-slate-800 text-sm text-slate-400">Quitar</button>}
              </>
            ) : !p.reg ? (
              <button onClick={() => setReg('pending')} className="flex-1 py-2 rounded-lg bg-emerald-600 text-sm font-semibold">📝 Inscribir en la liga</button>
            ) : p.reg.status === 'pending' && (
              <button onClick={unenroll} className="px-3 py-2 rounded-lg bg-slate-800 text-sm text-slate-400">Quitar inscripción</button>
            )}
          </div>
        </section>

        {/* Apto médico */}
        <section className="space-y-2 border-t border-slate-800 pt-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">🩺 Apto médico</h3>
            <Badge s={ms} />
          </div>
          {p.medical && p.medical.status === 'approved' && (
            <div className="space-y-1">
              <p className="text-xs text-slate-400">{MEDICAL_KINDS[p.medical.kind]}{p.medical.issued_on && ` del ${fmtDate(p.medical.issued_on)}`}</p>
              <DocFiles bucket="medical" paths={p.medical.files} />
            </div>
          )}
          {p.medical?.status === 'rejected' && !toReview && <p className="text-xs text-rose-300">Último estudio rechazado{p.medical.review_note && `: ${p.medical.review_note}`}</p>}
          {toReview && (
            <div className="bg-amber-950/30 border border-amber-900 rounded-lg p-2.5 space-y-2">
              <p className="text-xs text-amber-200">⏳ Nuevo estudio para revisar: {MEDICAL_KINDS[toReview.kind]}{toReview.issued_on && ` del ${fmtDate(toReview.issued_on)}`}</p>
              <DocFiles bucket="medical" paths={toReview.files} />
              {isFed && (
                <div className="space-y-2">
                  <label className="text-[11px] text-slate-400 block">
                    Vence el
                    <input type="date" value={expires} onChange={e => setExpires(e.target.value)} className={input} />
                  </label>
                  <div className="flex gap-2">
                    <button onClick={() => reviewMedical(toReview, true)} className="flex-1 py-2 rounded-lg bg-emerald-600 text-sm font-semibold">✅ Aprobar</button>
                    <button onClick={() => reviewMedical(toReview, false)} className="px-3 py-2 rounded-lg bg-slate-800 text-sm text-rose-300">Rechazar</button>
                  </div>
                </div>
              )}
            </div>
          )}
          {uploadMed ? (
            <MedicalUploadForm playerId={p.id} onCancel={() => setUploadMed(false)} onDone={() => { setUploadMed(false); onChange() }} />
          ) : (
            <button onClick={() => setUploadMed(true)} className="text-xs text-emerald-300">＋ Subir estudio por el jugador</button>
          )}
        </section>

        {/* Cuotas */}
        {fees.length > 0 && (
          <section className="space-y-3 border-t border-slate-800 pt-3">
            <h3 className="text-sm font-semibold">💰 Cuotas</h3>
            {fees.map(f => {
              const pay = p.payments?.[f.id]
              return (
                <div key={f.id} className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm">{f.name} <span className="text-slate-400">{fmtMoney(f.amount)}</span></span>
                    <Badge s={pay ? REVIEW_STATUS[pay.status] : NO_PAY} />
                  </div>
                  {pay && (
                    <div className="space-y-1.5">
                      <p className="text-[11px] text-slate-400">{pay.paid_on && `Pagó el ${fmtDate(pay.paid_on)}`}{pay.amount_paid != null && ` · ${fmtMoney(pay.amount_paid)}`}</p>
                      {pay.review_note && pay.status === 'rejected' && <p className="text-xs text-rose-300">Motivo: {pay.review_note}</p>}
                      <DocFiles bucket="receipts" paths={pay.files} />
                      {isFed && pay.status !== 'approved' && (
                        <div className="flex gap-2">
                          <button onClick={() => reviewPayment(pay, true)} className="flex-1 py-1.5 rounded-lg bg-emerald-600 text-sm font-semibold">✅ OK, pagado</button>
                          {pay.status === 'pending' && <button onClick={() => reviewPayment(pay, false)} className="px-3 py-1.5 rounded-lg bg-slate-800 text-sm text-rose-300">Rechazar</button>}
                        </div>
                      )}
                    </div>
                  )}
                  {payFor === f.id ? (
                    <PaymentUploadForm fee={f} playerId={p.id} existing={pay} onCancel={() => setPayFor(null)} onDone={() => { setPayFor(null); onChange() }} />
                  ) : pay?.status !== 'approved' && (
                    <button onClick={() => setPayFor(f.id)} className="text-xs text-emerald-300">📎 Subir comprobante{pay ? ' nuevo' : ''} por el jugador</button>
                  )}
                </div>
              )
            })}
          </section>
        )}
      </div>
    </div>
  )
}
