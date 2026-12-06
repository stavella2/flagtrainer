import { useEffect, useState } from 'react'
import { useNavigate, useParams, Navigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useMembership } from '../lib/membership'
import { toast, confirmDialog } from '../lib/ui'
import { MEDICAL_KINDS, REVIEW_STATUS, REG_STATUS, medicalState, fmtDate, fmtMoney, removeDocs } from '../lib/docs'
import { Badge, DocFiles } from '../components/Docs'
import { MedicalUploadForm, PaymentUploadForm } from '../components/DocForms'

// /team/:teamId/habilitacion — lo que el jugador tiene que presentar en la liga
export default function MyDocsPage() {
  const { teamId } = useParams()
  const nav = useNavigate()
  const m = useMembership(teamId)
  const [data, setData] = useState(undefined)
  const [uploadMed, setUploadMed] = useState(false)
  const [payFor, setPayFor] = useState(null)       // id de la cuota que se está pagando
  const [openMed, setOpenMed] = useState(null)

  useEffect(() => { if (m.isMember) load() }, [m.isMember, teamId])

  async function load() {
    const { data, error } = await supabase.rpc('my_league_docs', { p_team: teamId })
    setData(error ? null : data)
  }

  async function delMedical(r) {
    if (!(await confirmDialog('¿Borrar este estudio?', { danger: true, okText: 'Borrar' }))) return
    const { error } = await supabase.from('medical_records').delete().eq('id', r.id)
    if (error) return toast(error.message)
    removeDocs('medical', r.files)
    load()
  }

  if (m.loading || data === undefined) return <div className="p-6 text-slate-400">Cargando…</div>
  if (!m.isMember) return <Navigate to="/coach" replace />
  const back = () => nav(m.isCoach ? `/coach/team/${teamId}` : `/team/${teamId}`)
  if (!data) return (
    <div className="max-w-xl mx-auto p-5 space-y-3">
      <button onClick={back} className="text-sm text-slate-400">← Volver</button>
      <p className="text-sm text-slate-400 bg-slate-900 border border-slate-800 rounded-xl p-4">Esta pantalla es para los jugadores. Si también jugás, vinculate como jugador con el botón 🙋 "Soy yo" del equipo.</p>
    </div>
  )

  const latestApto = data.medical.find(r => r.status === 'approved') || data.medical[0]
  const ms = medicalState(latestApto)

  return (
    <div className="max-w-xl mx-auto p-5 space-y-5">
      <button onClick={back} className="text-sm text-slate-400 hover:text-slate-200">← Volver</button>
      <h1 className="text-2xl font-bold">🪪 Mi habilitación</h1>

      {data.leagues.length === 0 ? (
        <p className="text-sm text-slate-400 bg-slate-900 border border-slate-800 rounded-xl p-4">Tu equipo todavía no está en ninguna liga. Igual podés ir subiendo tu apto médico.</p>
      ) : (
        <section className="space-y-2">
          {data.leagues.map(l => (
            <div key={l.id} className="bg-slate-900 border border-slate-800 rounded-xl p-3 flex items-center gap-3">
              <span className="text-2xl">🏆</span>
              <div className="flex-1 min-w-0">
                <p className="font-semibold truncate">{l.name}{l.season && ` ${l.season}`}</p>
                <p className="text-xs text-slate-400 truncate">{l.federation}</p>
              </div>
              {l.reg ? <Badge s={REG_STATUS[l.reg]}>{REG_STATUS[l.reg].short}</Badge> : <span className="text-[11px] text-slate-400 text-right">Sin inscribir<br />(lo hace tu coach)</span>}
            </div>
          ))}
        </section>
      )}

      {/* Estudios médicos */}
      <section className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold">🩺 Apto médico</h2>
          <Badge s={ms} />
        </div>
        {uploadMed ? (
          <MedicalUploadForm playerId={data.player_id} onCancel={() => setUploadMed(false)} onDone={() => { setUploadMed(false); load() }} />
        ) : (
          <button onClick={() => setUploadMed(true)} className="w-full py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-sm font-semibold">＋ Subir estudio</button>
        )}
        {data.medical.map(r => (
          <div key={r.id} className="border-t border-slate-800 pt-2">
            <button onClick={() => setOpenMed(openMed === r.id ? null : r.id)} className="w-full flex items-center gap-2 text-left">
              <span className="flex-1 min-w-0 text-sm">
                {MEDICAL_KINDS[r.kind]}{r.issued_on && <span className="text-slate-400"> · {fmtDate(r.issued_on)}</span>}
                {r.status === 'approved' && r.expires_on && <span className="block text-[11px] text-slate-400">Vence {fmtDate(r.expires_on)}</span>}
              </span>
              <Badge s={REVIEW_STATUS[r.status]} />
            </button>
            {r.status === 'rejected' && r.review_note && <p className="text-xs text-rose-300 mt-1">Motivo: {r.review_note}</p>}
            {openMed === r.id && (
              <div className="mt-2 space-y-2">
                <DocFiles bucket="medical" paths={r.files} />
                {r.status !== 'approved' && <button onClick={() => delMedical(r)} className="text-xs text-rose-300">🗑️ Borrar</button>}
              </div>
            )}
          </div>
        ))}
        <p className="text-[11px] text-slate-500">Lo ven solo vos, los coaches de tu equipo y la federación.</p>
      </section>

      {/* Cuotas */}
      {data.leagues.some(l => l.fees.length) && (
        <section className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
          <h2 className="font-semibold">💰 Cuotas</h2>
          {data.leagues.flatMap(l => l.fees.map(f => ({ ...f, league: l.name }))).map(f => {
            const p = f.payment
            const overdue = !p && f.due_date && f.due_date < new Date().toISOString().slice(0, 10)
            return (
              <div key={f.id} className="border-t border-slate-800 pt-2 space-y-2 first:border-0 first:pt-0">
                <div className="flex items-start gap-2">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium">{f.name} <span className="text-slate-300">{fmtMoney(f.amount)}</span></p>
                    <p className="text-[11px] text-slate-400">{f.league}{f.due_date && ` · vence ${fmtDate(f.due_date)}`}</p>
                  </div>
                  {p ? <Badge s={REVIEW_STATUS[p.status]} /> : <Badge s={overdue ? { icon: '⚠️', label: 'Vencida', cls: 'bg-rose-900/70 text-rose-200' } : { icon: '—', label: 'Sin pagar', cls: 'bg-slate-800 text-slate-300' }} />}
                </div>
                {f.notes && <p className="text-xs text-slate-300 bg-slate-950/50 rounded-lg p-2 whitespace-pre-line">{f.notes}</p>}
                {p?.status === 'rejected' && p.review_note && <p className="text-xs text-rose-300">Motivo: {p.review_note}</p>}
                {payFor === f.id ? (
                  <PaymentUploadForm fee={f} playerId={data.player_id} existing={p} onCancel={() => setPayFor(null)} onDone={() => { setPayFor(null); load() }} />
                ) : p?.status !== 'approved' && (
                  <button onClick={() => setPayFor(f.id)} className="w-full py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-sm font-semibold">
                    {p ? '🔁 Volver a subir el comprobante' : '📎 Subir comprobante'}
                  </button>
                )}
              </div>
            )
          })}
        </section>
      )}
    </div>
  )
}
