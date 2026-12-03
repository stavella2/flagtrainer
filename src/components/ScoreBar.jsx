import { scoreColor } from '../lib/skills'

// Barra horizontal de 1 a 5 con el número al costado
export default function ScoreBar({ value, small = false }) {
  const pct = value == null ? 0 : Math.max(0, Math.min(100, (value / 5) * 100))
  return (
    <div className="flex items-center gap-2 min-w-0">
      <div className={`flex-1 rounded-full bg-slate-800 overflow-hidden ${small ? 'h-1.5' : 'h-2.5'}`}>
        <div className={`h-full rounded-full ${scoreColor(value)}`} style={{ width: `${pct}%` }} />
      </div>
      <span className={`tabular-nums text-right ${small ? 'text-[11px] w-6' : 'text-sm w-8 font-semibold'} ${value == null ? 'text-slate-600' : 'text-slate-200'}`}>
        {value == null ? '–' : value.toFixed(1)}
      </span>
    </div>
  )
}
