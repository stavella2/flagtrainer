import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { toast } from '../lib/ui'
import { MEDICAL_KINDS, uploadDocs, removeDocs } from '../lib/docs'
import { FilePicker } from './Docs'

const input = 'w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm'

// Subir un estudio médico (lo usan el jugador y su coach)
export function MedicalUploadForm({ playerId, onDone, onCancel }) {
  const [kind, setKind] = useState('apto')
  const [issued, setIssued] = useState('')
  const [files, setFiles] = useState([])
  const [busy, setBusy] = useState(false)

  async function submit(e) {
    e.preventDefault()
    if (!files.length) return toast('Agregá al menos una foto o PDF del estudio')
    setBusy(true)
    try {
      const paths = await uploadDocs('medical', playerId, files)
      const { error } = await supabase.from('medical_records').insert({ player_id: playerId, kind, issued_on: issued || null, files: paths })
      if (error) { await removeDocs('medical', paths); throw error }
      toast('✅ Estudio enviado. La federación lo va a revisar.')
      onDone?.()
    } catch (err) { toast('No se pudo subir: ' + err.message) }
    setBusy(false)
  }

  return (
    <form onSubmit={submit} className="bg-slate-950/60 border border-slate-700 rounded-xl p-3 space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <select value={kind} onChange={e => setKind(e.target.value)} className={input}>
          {Object.entries(MEDICAL_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <label className="text-[11px] text-slate-400">
          Fecha del estudio
          <input type="date" value={issued} onChange={e => setIssued(e.target.value)} className={input} />
        </label>
      </div>
      <FilePicker files={files} setFiles={setFiles} />
      <div className="flex gap-2">
        {onCancel && <button type="button" onClick={onCancel} className="flex-1 py-2 rounded-lg bg-slate-800 text-sm">Cancelar</button>}
        <button disabled={busy} className="flex-1 py-2 rounded-lg bg-emerald-600 text-sm font-semibold disabled:opacity-50">{busy ? 'Subiendo…' : 'Enviar estudio'}</button>
      </div>
    </form>
  )
}

// Subir (o volver a subir) el comprobante de una cuota
export function PaymentUploadForm({ fee, playerId, existing, onDone, onCancel }) {
  const [paidOn, setPaidOn] = useState(new Date().toISOString().slice(0, 10))
  const [amount, setAmount] = useState(fee.amount ?? '')
  const [files, setFiles] = useState([])
  const [busy, setBusy] = useState(false)

  async function submit(e) {
    e.preventDefault()
    if (!files.length) return toast('Agregá la foto o el PDF del comprobante')
    setBusy(true)
    try {
      const paths = await uploadDocs('receipts', playerId, files)
      const row = { files: paths, paid_on: paidOn || null, amount_paid: amount === '' ? null : Number(amount), status: 'pending' }
      const { error } = existing
        ? await supabase.from('fee_payments').update(row).eq('id', existing.id)
        : await supabase.from('fee_payments').insert({ ...row, fee_id: fee.id, player_id: playerId })
      if (error) { await removeDocs('receipts', paths); throw error }
      if (existing?.files?.length) removeDocs('receipts', existing.files)   // el comprobante viejo ya no sirve
      toast('✅ Comprobante enviado. La federación lo va a revisar.')
      onDone?.()
    } catch (err) { toast('No se pudo subir: ' + err.message) }
    setBusy(false)
  }

  return (
    <form onSubmit={submit} className="bg-slate-950/60 border border-slate-700 rounded-xl p-3 space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <label className="text-[11px] text-slate-400">
          Fecha de pago
          <input type="date" value={paidOn} onChange={e => setPaidOn(e.target.value)} className={input} />
        </label>
        <label className="text-[11px] text-slate-400">
          Monto pagado
          <input type="number" min="0" step="0.01" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} className={input} />
        </label>
      </div>
      <FilePicker files={files} setFiles={setFiles} label="📷 Foto o PDF del comprobante" />
      <div className="flex gap-2">
        {onCancel && <button type="button" onClick={onCancel} className="flex-1 py-2 rounded-lg bg-slate-800 text-sm">Cancelar</button>}
        <button disabled={busy} className="flex-1 py-2 rounded-lg bg-emerald-600 text-sm font-semibold disabled:opacity-50">{busy ? 'Subiendo…' : 'Enviar comprobante'}</button>
      </div>
    </form>
  )
}
