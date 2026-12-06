import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { skillLabel } from '../lib/skills'

// 📈 Evolución del jugador mes a mes: habilidades, asistencia y quiz.
// Lo usan el coach (ficha del jugador) y el propio jugador (su inicio).
// Los datos salen de player_evolution (migración 010), que ya decide qué puede ver cada uno.

const RANGES = [3, 6, 12]
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const monthLabel = (iso) => MONTHS[Number(iso.slice(5, 7)) - 1]
const monthLong = (iso) => {
  const t = new Date(iso + 'T12:00').toLocaleDateString('es-AR', { month: 'long', year: 'numeric' })
  return t.charAt(0).toUpperCase() + t.slice(1)
}

const attPct = (a) => {
  const counted = a.present + a.late + a.absent           // las lesiones no cuentan en contra
  return counted ? Math.round(((a.present + a.late) / counted) * 100) : null
}

export default function PlayerEvolution({ playerId, title = '📈 Evolución', defaultOpen = true }) {
  const [months, setMonths] = useState(6)
  const [data, setData] = useState(undefined)   // undefined = cargando, null = sin acceso / sin migración
  const [sel, setSel] = useState(null)          // mes tocado (índice)
  const [open, setOpen] = useState(defaultOpen)

  useEffect(() => {
    if (!open) return
    let alive = true
    setData(undefined)
    supabase.rpc('player_evolution', { p_player: playerId, p_months: months }).then(({ data, error }) => {
      if (!alive) return
      setData(error ? null : data)
      setSel(null)
    })
    return () => { alive = false }
  }, [playerId, months, open])

  const rows = useMemo(() => (data?.months || []).map(m => ({
    ...m,
    att: attPct(m.attendance),
    overall: m.overall != null ? Number(m.overall) : null,
    quizPct: m.quiz ? Number(m.quiz.pct) : null,
  })), [data])

  // Qué habilidades cambiaron más entre el primer y el último mes con notas
  const changes = useMemo(() => {
    const withSkills = rows.filter(r => r.skills)
    if (withSkills.length < 2) return []
    const first = withSkills[0].skills, last = withSkills[withSkills.length - 1].skills
    return Object.keys(last)
      .filter(k => first[k] != null && Number(last[k]) !== Number(first[k]))
      .map(k => ({ key: k, from: Number(first[k]), to: Number(last[k]), diff: Number(last[k]) - Number(first[k]) }))
      .sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff))
      .slice(0, 4)
  }, [rows])

  const hasSkills = rows.some(r => r.overall != null)
  const hasAtt = rows.some(r => r.att != null)
  const hasQuiz = rows.some(r => r.quizPct != null)
  const s = sel != null ? rows[sel] : null

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <button onClick={() => setOpen(o => !o)} className="font-semibold text-left">{title} <span className="text-xs text-slate-500">{open ? '▲' : '▼'}</span></button>
        {open && (
          <div className="flex gap-1">
            {RANGES.map(r => (
              <button key={r} onClick={() => setMonths(r)} className={`px-2 py-0.5 rounded text-xs ${months === r ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-400'}`}>{r}m</button>
            ))}
          </div>
        )}
      </div>

      {open && (data === undefined ? <p className="text-sm text-slate-500">Cargando…</p>
        : data === null ? <p className="text-sm text-slate-500">No se pudo cargar la evolución.</p>
        : !hasSkills && !hasAtt && !hasQuiz ? <p className="text-sm text-slate-500">Todavía no hay datos de estos meses. A medida que haya asistencias, notas y quiz, acá se va a ver la evolución.</p>
        : (
          <>
            {data.can_see_skills && (
              <Chart
                label="Habilidades" hint="promedio de los coaches, de 1 a 5"
                rows={rows} value={r => r.overall} min={1} max={5} fmt={v => v.toFixed(1)}
                kind="line" sel={sel} onSel={setSel} empty="Sin notas todavía"
              />
            )}
            <Chart
              label="Asistencia" hint="% de entrenamientos (las lesiones no cuentan)"
              rows={rows} value={r => r.att} min={0} max={100} fmt={v => `${v}%`}
              kind="bar" sel={sel} onSel={setSel} empty="Sin entrenamientos registrados"
            />
            {hasQuiz && (
              <Chart
                label="Quiz del playbook" hint="% de respuestas correctas"
                rows={rows} value={r => r.quizPct} min={0} max={100} fmt={v => `${v}%`}
                kind="bar" sel={sel} onSel={setSel} empty=""
              />
            )}

            {/* Detalle del mes tocado */}
            {s ? (
              <div className="rounded-lg bg-slate-950/60 border border-slate-800 p-3 text-sm space-y-1">
                <div className="flex justify-between">
                  <b>{monthLong(s.month)}</b>
                  <button onClick={() => setSel(null)} className="text-xs text-slate-500">✕</button>
                </div>
                <p className="text-slate-300">
                  ✅ {s.attendance.present} · 🕐 {s.attendance.late} · ❌ {s.attendance.absent}{s.attendance.injured > 0 && ` · 🤕 ${s.attendance.injured}`}
                  {s.att != null && <span className="text-slate-400"> → {s.att}%</span>}
                </p>
                {s.quiz && <p className="text-slate-300">🧠 {s.quiz.attempts} quiz · mejor {s.quiz.best} pts · {s.quiz.pct}% bien</p>}
                {data.can_see_skills && s.skills && (
                  <div className="flex flex-wrap gap-1 pt-1">
                    {Object.entries(s.skills).sort((a, b) => b[1] - a[1]).map(([k, v]) => (
                      <span key={k} className="text-[11px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">{skillLabel(k)} <b>{Number(v).toFixed(1)}</b></span>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <p className="text-[11px] text-slate-500">Tocá un mes para ver el detalle.</p>
            )}

            {data.can_see_skills && changes.length > 0 && (
              <div>
                <p className="text-[11px] text-slate-500 uppercase tracking-wide mb-1">Lo que más cambió</p>
                <div className="space-y-0.5">
                  {changes.map(c => (
                    <p key={c.key} className="text-sm flex justify-between">
                      <span>{c.diff > 0 ? '⬆️' : '⬇️'} {skillLabel(c.key)}</span>
                      <span className="text-slate-400 tabular-nums">{c.from.toFixed(1)} → <b className="text-slate-100">{c.to.toFixed(1)}</b></span>
                    </p>
                  ))}
                </div>
              </div>
            )}
          </>
        ))}
    </div>
  )
}

// ---------------------------------------------------------------------
// Gráfico chico de una serie: línea (habilidades) o barras (porcentajes)
// ---------------------------------------------------------------------
const VW = 320, VH = 96, PAD_L = 4, PAD_R = 4, PAD_T = 16, PAD_B = 18

function Chart({ label, hint, rows, value, min, max, fmt, kind, sel, onSel, empty }) {
  const n = rows.length
  const vals = rows.map(value)
  const any = vals.some(v => v != null)
  const step = (VW - PAD_L - PAD_R) / Math.max(n, 1)
  const cx = (i) => PAD_L + step * (i + 0.5)
  const y = (v) => PAD_T + (1 - (v - min) / (max - min)) * (VH - PAD_T - PAD_B)
  const base = VH - PAD_B
  const lastIdx = vals.map((v, i) => v != null ? i : -1).filter(i => i >= 0).pop()
  const color = '#34d399'

  // Línea: tramos solo entre meses con dato consecutivo
  const segments = []
  if (kind === 'line') {
    let cur = []
    vals.forEach((v, i) => {
      if (v == null) { if (cur.length) segments.push(cur); cur = [] } else cur.push([cx(i), y(v)])
    })
    if (cur.length) segments.push(cur)
  }

  return (
    <div>
      <div className="flex items-baseline justify-between">
        <p className="text-sm font-medium">{label}</p>
        <p className="text-[10px] text-slate-500">{hint}</p>
      </div>
      {!any ? <p className="text-xs text-slate-600 py-2">{empty}</p> : (
        <svg viewBox={`0 0 ${VW} ${VH}`} className="w-full h-auto select-none" role="img" aria-label={`${label} por mes`}>
          {/* Guías */}
          <line x1={PAD_L} x2={VW - PAD_R} y1={base} y2={base} stroke="#334155" strokeWidth="1" />
          <line x1={PAD_L} x2={VW - PAD_R} y1={y((min + max) / 2)} y2={y((min + max) / 2)} stroke="#1e293b" strokeWidth="1" strokeDasharray="3 3" />

          {/* Mes seleccionado */}
          {sel != null && <rect x={cx(sel) - step / 2} y={0} width={step} height={VH - PAD_B + 2} fill="#ffffff" opacity="0.05" rx="4" />}

          {kind === 'bar' && vals.map((v, i) => v != null && (
            <path key={i}
              d={roundedTop(cx(i) - Math.min(14, step * 0.28), y(Math.max(v, min + (max - min) * 0.02)), Math.min(28, step * 0.56), base - y(Math.max(v, min + (max - min) * 0.02)), 4)}
              fill={color} opacity={sel == null || sel === i ? 1 : 0.45} />
          ))}

          {kind === 'line' && segments.map((seg, k) => (
            <polyline key={k} points={seg.map(p => p.join(',')).join(' ')} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
          ))}
          {kind === 'line' && vals.map((v, i) => v != null && (
            <circle key={i} cx={cx(i)} cy={y(v)} r={sel === i ? 5 : 4} fill={color} stroke="#0f172a" strokeWidth="2" />
          ))}

          {/* Etiqueta directa: último valor y el mes tocado */}
          {[...new Set([lastIdx, sel])].filter(i => i != null && vals[i] != null).map(i => (
            <text key={i} x={cx(i)} y={y(vals[i]) - 6} textAnchor="middle" fontSize="10" fontWeight="700" fill="#e2e8f0">{fmt(vals[i])}</text>
          ))}

          {/* Meses */}
          {rows.map((r, i) => (
            <text key={r.month} x={cx(i)} y={VH - 4} textAnchor="middle" fontSize="9" fill={sel === i ? '#e2e8f0' : '#64748b'}>{monthLabel(r.month)}</text>
          ))}

          {/* Zonas táctiles (más grandes que las marcas) */}
          {rows.map((r, i) => (
            <rect key={`h${i}`} x={cx(i) - step / 2} y={0} width={step} height={VH} fill="transparent" style={{ cursor: 'pointer' }}
              onClick={() => onSel(sel === i ? null : i)}>
              <title>{monthLong(r.month)}: {vals[i] != null ? fmt(vals[i]) : 'sin datos'}</title>
            </rect>
          ))}
        </svg>
      )}
    </div>
  )
}

// Barra con las puntas de arriba redondeadas y apoyada en la base
function roundedTop(x, yTop, w, h, r) {
  const rr = Math.min(r, w / 2, h)
  return `M${x},${yTop + h} V${yTop + rr} Q${x},${yTop} ${x + rr},${yTop} H${x + w - rr} Q${x + w},${yTop} ${x + w},${yTop + rr} V${yTop + h} Z`
}
