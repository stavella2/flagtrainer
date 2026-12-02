import { useEffect, useMemo, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import PlaySvg from '../components/play/PlaySvg'

// Tamaños habituales de la tarjeta de muñequera (ancho × alto, en cm).
// Son aproximados: medí la ventanita de tu muñequera y usá "Personalizado".
const SIZES = [
  { key: 'chica',   label: 'Chica (9 × 5,5 cm)',   w: 9,  h: 5.5 },
  { key: 'mediana', label: 'Mediana (11 × 7 cm)',  w: 11, h: 7 },
  { key: 'grande',  label: 'Grande (13 × 8 cm)',   w: 13, h: 8 },
  { key: 'custom',  label: 'Personalizado',         w: null, h: null },
]
const PER_CARD = 9

const chunk = (arr, n) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n))

// /team/:teamId/playbook/:playbookId/wristband — tarjetas para la muñequera, listas para imprimir o guardar como PDF
export default function WristbandPage() {
  const { teamId, playbookId } = useParams()
  const nav = useNavigate()
  const [playbook, setPlaybook] = useState(null)
  const [plays, setPlays] = useState([])          // en el orden del playbook
  const [selected, setSelected] = useState([])    // ids elegidos
  const [sizeKey, setSizeKey] = useState('mediana')
  const [customW, setCustomW] = useState(11)
  const [customH, setCustomH] = useState(7)
  const [copies, setCopies] = useState(1)
  const [showNames, setShowNames] = useState(true)
  const [coachSheet, setCoachSheet] = useState(true)
  const [loading, setLoading] = useState(true)

  useEffect(() => { load() }, [playbookId])

  async function load() {
    const [{ data: pb }, { data: links }] = await Promise.all([
      supabase.from('playbooks').select('*').eq('id', playbookId).single(),
      supabase.from('playbook_plays').select('play_id, order_index').eq('playbook_id', playbookId).order('order_index'),
    ])
    const ids = (links || []).map(l => l.play_id)
    const { data: ps } = ids.length ? await supabase.from('plays').select('*').in('id', ids) : { data: [] }
    const ordered = ids.map(id => (ps || []).find(p => p.id === id)).filter(Boolean)
    setPlaybook(pb)
    setPlays(ordered)
    setSelected(ordered.slice(0, PER_CARD).map(p => p.id))
    setLoading(false)
  }

  const size = SIZES.find(s => s.key === sizeKey)
  const w = size.w ?? (parseFloat(customW) || 11)
  const h = size.h ?? (parseFloat(customH) || 7)

  // Las jugadas elegidas, numeradas en orden; cada 9 se arma una tarjeta nueva
  const numbered = useMemo(
    () => plays.filter(p => selected.includes(p.id)).map((p, i) => ({ ...p, num: i + 1 })),
    [plays, selected]
  )
  const cards = chunk(numbered, PER_CARD)

  function toggle(id) {
    setSelected(s => s.includes(id) ? s.filter(x => x !== id) : [...s, id])
  }

  if (loading) return <div className="p-6 text-slate-400">Cargando…</div>
  if (!playbook) return <div className="p-6 text-red-400">Playbook no encontrado</div>

  const input = 'px-2 py-1.5 rounded bg-slate-800 border border-slate-700 text-sm'

  return (
    <div className="wristband-root">
      {/* Estilos de impresión: hoja A4, fondo blanco, sin controles */}
      <style>{`
        @page { size: A4; margin: 8mm; }
        @media print {
          body { background: #fff !important; }
          .no-print { display: none !important; }
          .print-area { padding: 0 !important; background: #fff !important; }
          .wb-card, .coach-sheet { break-inside: avoid; }
        }
        .wristband-root * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      `}</style>

      {/* ---------- CONTROLES ---------- */}
      <div className="no-print max-w-3xl mx-auto p-5 space-y-4">
        <button onClick={() => nav(`/team/${teamId}/playbook`)} className="text-sm text-slate-400 hover:text-slate-200">← Playbook</button>
        <div>
          <p className="text-xs text-slate-500 uppercase tracking-wide">Muñequera</p>
          <h1 className="text-2xl font-bold">{playbook.name}</h1>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-xs text-slate-400 space-y-1">
              <span className="block">Tamaño de la tarjeta</span>
              <select value={sizeKey} onChange={e => setSizeKey(e.target.value)} className={input}>
                {SIZES.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
              </select>
            </label>
            {sizeKey === 'custom' && (
              <>
                <label className="text-xs text-slate-400 space-y-1">
                  <span className="block">Ancho (cm)</span>
                  <input type="number" step="0.1" min="4" max="19" value={customW} onChange={e => setCustomW(e.target.value)} className={`${input} w-20`} />
                </label>
                <label className="text-xs text-slate-400 space-y-1">
                  <span className="block">Alto (cm)</span>
                  <input type="number" step="0.1" min="3" max="27" value={customH} onChange={e => setCustomH(e.target.value)} className={`${input} w-20`} />
                </label>
              </>
            )}
            <label className="text-xs text-slate-400 space-y-1">
              <span className="block">Copias de cada tarjeta</span>
              <select value={copies} onChange={e => setCopies(parseInt(e.target.value))} className={input}>
                {[1, 2, 3, 4, 6, 8].map(n => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
          </div>
          <div className="flex flex-wrap gap-4 text-sm">
            <label className="flex items-center gap-2"><input type="checkbox" checked={showNames} onChange={e => setShowNames(e.target.checked)} /> Mostrar nombres</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={coachSheet} onChange={e => setCoachSheet(e.target.checked)} /> Agregar hoja del coach (número → jugada)</label>
          </div>
          <p className="text-[11px] text-slate-500">
            Al imprimir, elegí <strong>escala 100% / tamaño real</strong> (no "ajustar a la página") para que la tarjeta salga con la medida exacta.
            Para PDF, elegí "Guardar como PDF" como impresora.
          </p>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-sm font-medium">Jugadas ({selected.length} elegidas · {cards.length} tarjeta{cards.length === 1 ? '' : 's'} de 9)</p>
            <div className="flex gap-2 text-xs">
              <button onClick={() => setSelected(plays.map(p => p.id))} className="text-emerald-400">Todas</button>
              <button onClick={() => setSelected([])} className="text-slate-400">Ninguna</button>
            </div>
          </div>
          {plays.length === 0 && <p className="text-sm text-slate-500">Este playbook no tiene jugadas.</p>}
          <div className="grid sm:grid-cols-2 gap-1">
            {plays.map(p => {
              const n = numbered.find(x => x.id === p.id)?.num
              return (
                <label key={p.id} className="flex items-center gap-2 text-sm px-2 py-1.5 rounded hover:bg-slate-800 cursor-pointer">
                  <input type="checkbox" checked={selected.includes(p.id)} onChange={() => toggle(p.id)} />
                  <span className="w-6 text-right text-xs text-slate-500">{n ?? ''}</span>
                  <span className="flex-1 truncate">{p.name}</span>
                  <span className="text-xs">{p.side === 'offense' ? '⚔️' : '🛡️'}</span>
                </label>
              )
            })}
          </div>
          <p className="text-[11px] text-slate-500">El orden y los números siguen el orden del playbook. Para cambiarlo, reordená las jugadas en el playbook.</p>
        </div>

        <button onClick={() => window.print()} disabled={!numbered.length} className="w-full py-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 font-semibold disabled:opacity-40">
          🖨️ Imprimir / Guardar PDF
        </button>
        <p className="text-xs text-slate-500 text-center">Vista previa ↓</p>
      </div>

      {/* ---------- HOJA IMPRIMIBLE ---------- */}
      <div className="print-area bg-white text-black p-4 mx-auto" style={{ maxWidth: '21cm', color: '#000', background: '#fff' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '3mm' }}>
          {cards.flatMap((card, ci) => Array.from({ length: copies }, (_, k) => (
            <div
              key={`${ci}-${k}`} className="wb-card"
              style={{
                width: `${w}cm`, height: `${h}cm`, border: '1px dashed #9ca3af', boxSizing: 'border-box',
                display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gridTemplateRows: 'repeat(3, 1fr)',
              }}
            >
              {Array.from({ length: PER_CARD }, (_, i) => {
                const p = card[i]
                return (
                  <div key={i} style={{ border: '0.5px solid #d1d5db', position: 'relative', overflow: 'hidden', display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: 0 }}>
                    {p && (
                      <>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '1mm', padding: '0.4mm 0.8mm', lineHeight: 1 }}>
                          <span style={{ fontWeight: 800, fontSize: `${Math.max(6, h * 1.2)}pt`, fontFamily: 'Arial, sans-serif' }}>{p.num}</span>
                          {showNames && (
                            <span style={{ fontSize: `${Math.max(4.5, h * 0.7)}pt`, fontFamily: 'Arial, sans-serif', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.name}</span>
                          )}
                        </div>
                        <div style={{ flex: 1, minHeight: 0 }}>
                          <PlaySvg diagram={p.diagram} style={{ width: '100%', height: '100%', display: 'block' }} />
                        </div>
                      </>
                    )}
                  </div>
                )
              })}
            </div>
          )))}
        </div>

        {coachSheet && numbered.length > 0 && (
          <div className="coach-sheet" style={{ marginTop: '6mm', fontFamily: 'Arial, sans-serif', fontSize: '10pt' }}>
            <p style={{ fontWeight: 800, fontSize: '12pt', marginBottom: '2mm' }}>{playbook.name} — hoja del coach</p>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <tbody>
                {numbered.map(p => (
                  <tr key={p.id} style={{ borderBottom: '1px solid #e5e7eb' }}>
                    <td style={{ width: '10mm', fontWeight: 800, padding: '1mm' }}>{p.num}</td>
                    <td style={{ padding: '1mm' }}>{p.name}</td>
                    <td style={{ padding: '1mm', color: '#4b5563' }}>{p.side === 'offense' ? 'Ofensiva' : 'Defensa'}{p.formation ? ` · ${p.formation}` : ''}</td>
                    <td style={{ padding: '1mm', color: '#6b7280' }}>{p.tags.map(t => `#${t}`).join(' ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
