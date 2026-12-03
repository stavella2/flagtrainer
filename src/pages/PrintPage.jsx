import { useEffect, useMemo, useState } from 'react'
import { useParams, useNavigate, useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import PlaySvg from '../components/play/PlaySvg'

// Imprimir jugadas (o guardarlas como PDF), en dos formatos:
//   - Muñequera: tarjetas de 9 jugadas numeradas, a la medida de la muñequera
//   - Fichas: cada jugada grande, con nombre, formación, etiquetas y notas
//
// Rutas:
//   /team/:teamId/print?playbook=<id>     jugadas de un playbook (en su orden)
//   /team/:teamId/print?side=offense      todas las de ofensiva (o defense / all)
//   /team/:teamId/print?play=<id>         una sola jugada
//   &mode=wristband | sheets              formato inicial
//   /team/:teamId/playbook/:playbookId/wristband   (ruta vieja, sigue andando)

const SIZES = [
  { key: 'chica',   label: 'Chica (9 × 5,5 cm)',   w: 9,  h: 5.5 },
  { key: 'mediana', label: 'Mediana (11 × 7 cm)',  w: 11, h: 7 },
  { key: 'grande',  label: 'Grande (13 × 8 cm)',   w: 13, h: 8 },
  { key: 'custom',  label: 'Personalizado',         w: null, h: null },
]
const PER_CARD = 9
// Fichas por hoja A4 → alto de cada ficha (mm) y columnas
const SHEET_LAYOUTS = {
  1: { cols: 1, h: 272 },
  2: { cols: 1, h: 134 },
  4: { cols: 2, h: 134 },
}
const SIDE_LABEL = { offense: 'Ofensiva', defense: 'Defensa' }

const chunk = (arr, n) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n))

export default function PrintPage() {
  const { teamId, playbookId: playbookParam } = useParams()
  const [search] = useSearchParams()
  const nav = useNavigate()
  const playbookId = playbookParam || search.get('playbook')
  const side = search.get('side')
  const playId = search.get('play')

  const [mode, setMode] = useState(search.get('mode') === 'sheets' || playId ? 'sheets' : 'wristband')
  const [title, setTitle] = useState('')
  const [plays, setPlays] = useState([])
  const [selected, setSelected] = useState([])
  const [loading, setLoading] = useState(true)

  // Muñequera
  const [sizeKey, setSizeKey] = useState('mediana')
  const [customW, setCustomW] = useState(11)
  const [customH, setCustomH] = useState(7)
  const [copies, setCopies] = useState(1)
  const [showNames, setShowNames] = useState(true)
  const [coachSheet, setCoachSheet] = useState(true)

  // Fichas
  const [perPage, setPerPage] = useState(2)
  const [showNotes, setShowNotes] = useState(true)

  useEffect(() => { load() }, [teamId, playbookId, side, playId])

  async function load() {
    setLoading(true)
    let list = []
    if (playbookId) {
      const [{ data: pb }, { data: links }] = await Promise.all([
        supabase.from('playbooks').select('name').eq('id', playbookId).single(),
        supabase.from('playbook_plays').select('play_id, order_index').eq('playbook_id', playbookId).order('order_index'),
      ])
      const ids = (links || []).map(l => l.play_id)
      const { data: ps } = ids.length ? await supabase.from('plays').select('*').in('id', ids) : { data: [] }
      list = ids.map(id => (ps || []).find(p => p.id === id)).filter(Boolean)
      setTitle(pb?.name || 'Playbook')
    } else if (playId) {
      const { data } = await supabase.from('plays').select('*').eq('id', playId).maybeSingle()
      list = data ? [data] : []
      setTitle(data?.name || 'Jugada')
    } else {
      let q = supabase.from('plays').select('*').eq('team_id', teamId).order('side', { ascending: false }).order('name')
      if (side === 'offense' || side === 'defense') q = q.eq('side', side)
      const { data } = await q
      list = data || []
      setTitle(side === 'offense' ? 'Jugadas de ofensiva' : side === 'defense' ? 'Defensas' : 'Todas las jugadas')
    }
    setPlays(list)
    setSelected(list.slice(0, playId ? 1 : PER_CARD).map(p => p.id))
    setLoading(false)
  }

  const size = SIZES.find(s => s.key === sizeKey)
  const w = size.w ?? (parseFloat(customW) || 11)
  const h = size.h ?? (parseFloat(customH) || 7)

  const numbered = useMemo(
    () => plays.filter(p => selected.includes(p.id)).map((p, i) => ({ ...p, num: i + 1 })),
    [plays, selected]
  )
  const cards = chunk(numbered, PER_CARD)
  const layout = SHEET_LAYOUTS[perPage]

  const toggle = (id) => setSelected(s => s.includes(id) ? s.filter(x => x !== id) : [...s, id])
  const back = () => (playId ? nav(`/team/${teamId}/plays/${playId}`) : nav(`/team/${teamId}/playbook`))

  if (loading) return <div className="p-6 text-slate-400">Cargando…</div>

  const input = 'px-2 py-1.5 rounded bg-slate-800 border border-slate-700 text-sm'
  const tabBtn = (key, label) => (
    <button onClick={() => setMode(key)} className={`flex-1 py-2 rounded-lg text-sm font-medium ${mode === key ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-300'}`}>{label}</button>
  )

  return (
    <div className="print-root">
      <style>{`
        @page { size: A4; margin: 8mm; }
        @media print {
          body { background: #fff !important; }
          .no-print { display: none !important; }
          .print-area { padding: 0 !important; max-width: none !important; }
          .wb-card, .coach-sheet, .play-sheet { break-inside: avoid; }
        }
        .print-root * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      `}</style>

      {/* ---------- CONTROLES ---------- */}
      <div className="no-print max-w-3xl mx-auto p-5 space-y-4">
        <button onClick={back} className="text-sm text-slate-400 hover:text-slate-200">← Volver</button>
        <div>
          <p className="text-xs text-slate-500 uppercase tracking-wide">Imprimir / PDF</p>
          <h1 className="text-2xl font-bold">{title}</h1>
        </div>

        <div className="flex gap-2">
          {tabBtn('wristband', '⌚ Muñequera')}
          {tabBtn('sheets', '📄 Fichas con notas')}
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
          {mode === 'wristband' ? (
            <>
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
                <label className="flex items-center gap-2"><input type="checkbox" checked={coachSheet} onChange={e => setCoachSheet(e.target.checked)} /> Hoja del coach (número → jugada)</label>
              </div>
            </>
          ) : (
            <div className="flex flex-wrap items-end gap-4">
              <label className="text-xs text-slate-400 space-y-1">
                <span className="block">Jugadas por hoja</span>
                <select value={perPage} onChange={e => setPerPage(parseInt(e.target.value))} className={input}>
                  <option value={1}>1 (grande)</option>
                  <option value={2}>2</option>
                  <option value={4}>4</option>
                </select>
              </label>
              <label className="flex items-center gap-2 text-sm pb-1.5"><input type="checkbox" checked={showNotes} onChange={e => setShowNotes(e.target.checked)} /> Incluir notas y comentarios</label>
            </div>
          )}
          <p className="text-[11px] text-slate-500">
            Al imprimir, elegí <strong>escala 100% / tamaño real</strong>. Para PDF, elegí "Guardar como PDF" como impresora.
          </p>
        </div>

        {plays.length > 1 && (
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium">
                Jugadas ({selected.length} elegidas{mode === 'wristband' && ` · ${cards.length} tarjeta${cards.length === 1 ? '' : 's'} de 9`})
              </p>
              <div className="flex gap-2 text-xs">
                <button onClick={() => setSelected(plays.map(p => p.id))} className="text-emerald-400">Todas</button>
                <button onClick={() => setSelected([])} className="text-slate-400">Ninguna</button>
              </div>
            </div>
            <div className="grid sm:grid-cols-2 gap-1 max-h-72 overflow-y-auto">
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
          </div>
        )}
        {plays.length === 0 && <p className="text-sm text-slate-500">No hay jugadas para imprimir.</p>}

        <button onClick={() => window.print()} disabled={!numbered.length} className="w-full py-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 font-semibold disabled:opacity-40">
          🖨️ Imprimir / Guardar PDF
        </button>
        <p className="text-xs text-slate-500 text-center">Vista previa ↓</p>
      </div>

      {/* ---------- HOJA IMPRIMIBLE ---------- */}
      <div className="print-area p-4 mx-auto" style={{ maxWidth: '21cm', background: '#fff', color: '#000', fontFamily: 'Arial, sans-serif' }}>
        {mode === 'wristband' && (
          <>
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
                      <div key={i} style={{ border: '0.5px solid #d1d5db', overflow: 'hidden', display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: 0 }}>
                        {p && (
                          <>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '1mm', padding: '0.4mm 0.8mm', lineHeight: 1 }}>
                              <span style={{ fontWeight: 800, fontSize: `${Math.max(6, h * 1.2)}pt` }}>{p.num}</span>
                              {showNames && (
                                <span style={{ fontSize: `${Math.max(4.5, h * 0.7)}pt`, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.name}</span>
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
              <div className="coach-sheet" style={{ marginTop: '6mm', fontSize: '10pt' }}>
                <p style={{ fontWeight: 800, fontSize: '12pt', marginBottom: '2mm' }}>{title} — hoja del coach</p>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <tbody>
                    {numbered.map(p => (
                      <tr key={p.id} style={{ borderBottom: '1px solid #e5e7eb' }}>
                        <td style={{ width: '10mm', fontWeight: 800, padding: '1mm' }}>{p.num}</td>
                        <td style={{ padding: '1mm' }}>{p.name}</td>
                        <td style={{ padding: '1mm', color: '#4b5563' }}>{SIDE_LABEL[p.side]}{p.formation ? ` · ${p.formation}` : ''}</td>
                        <td style={{ padding: '1mm', color: '#6b7280' }}>{p.tags.map(t => `#${t}`).join(' ')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}

        {mode === 'sheets' && (
          <div style={{ display: 'grid', gridTemplateColumns: `repeat(${layout.cols}, 1fr)`, gap: '3mm' }}>
            {numbered.map(p => (
              <div
                key={p.id} className="play-sheet"
                style={{ height: `${layout.h}mm`, border: '1px solid #d1d5db', borderRadius: '2mm', padding: '3mm', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: '1.5mm', overflow: 'hidden' }}
              >
                <div style={{ display: 'flex', alignItems: 'baseline', gap: '2mm' }}>
                  <span style={{ fontWeight: 800, fontSize: perPage === 4 ? '11pt' : '14pt', color: '#6b7280' }}>{p.num}</span>
                  <span style={{ fontWeight: 800, fontSize: perPage === 4 ? '11pt' : '15pt', flex: 1 }}>{p.name}</span>
                  <span style={{ fontSize: '8pt', padding: '0.5mm 2mm', borderRadius: '2mm', background: p.side === 'offense' ? '#dbeafe' : '#fee2e2', color: p.side === 'offense' ? '#1e40af' : '#991b1b' }}>
                    {SIDE_LABEL[p.side]}
                  </span>
                </div>
                {(p.formation || p.tags.length > 0) && (
                  <div style={{ fontSize: '8.5pt', color: '#4b5563', display: 'flex', flexWrap: 'wrap', gap: '2mm' }}>
                    {p.formation && <span><strong>{p.side === 'offense' ? 'Formación' : 'Cobertura'}:</strong> {p.formation}</span>}
                    {p.tags.length > 0 && <span><strong>Situación:</strong> {p.tags.join(', ')}</span>}
                  </div>
                )}
                <div style={{ flex: 1, minHeight: 0, border: '0.5px solid #e5e7eb', borderRadius: '1.5mm' }}>
                  <PlaySvg diagram={p.diagram} style={{ width: '100%', height: '100%', display: 'block' }} />
                </div>
                {showNotes && p.notes && (
                  <div style={{ fontSize: perPage === 4 ? '7.5pt' : '9pt', lineHeight: 1.3, whiteSpace: 'pre-line', maxHeight: perPage === 1 ? '60mm' : '32mm', overflow: 'hidden', color: '#1f2937' }}>
                    {p.notes}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
