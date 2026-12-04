// Controles de la animación: ▶/⏸, volver al inicio, barra de tiempo y velocidad
const SPEEDS = [
  { v: 0.5, l: '🐢 Lenta' },
  { v: 1, l: '1x' },
  { v: 1.5, l: '⚡ Rápida' },
]

export default function AnimControls({ anim, compact = false }) {
  const { t, duration, snap, playing, play, pause, reset, seek, speed, setSpeed } = anim
  const btn = 'rounded-lg bg-slate-800 hover:bg-slate-700 flex items-center justify-center shrink-0'

  return (
    <div className={`flex items-center gap-2 ${compact ? 'px-2 py-1.5' : 'p-2'} bg-slate-900/90`}>
      <button type="button" onClick={playing ? pause : play} className={`${btn} ${compact ? 'w-8 h-8 text-sm' : 'w-10 h-10 text-lg'} bg-emerald-600 hover:bg-emerald-500`} aria-label={playing ? 'Pausar' : 'Reproducir'}>
        {playing ? '⏸' : '▶'}
      </button>
      <button type="button" onClick={reset} className={`${btn} ${compact ? 'w-8 h-8 text-xs' : 'w-10 h-10 text-sm'}`} aria-label="Volver al inicio" title="Volver al inicio">↺</button>
      <div className="flex-1 relative">
        <input
          type="range" min={0} max={duration} step={0.01} value={t}
          onChange={e => seek(parseFloat(e.target.value))}
          className="w-full accent-emerald-500" aria-label="Momento de la jugada"
        />
        {snap > 0 && !compact && (
          <span className="absolute -top-3 text-[9px] text-amber-300" style={{ left: `${(snap / duration) * 100}%` }}>snap</span>
        )}
      </div>
      {!compact && (
        <div className="flex gap-1">
          {SPEEDS.map(s => (
            <button key={s.v} type="button" onClick={() => setSpeed(s.v)} className={`px-2 py-1 rounded text-[11px] ${speed === s.v ? 'bg-emerald-700 text-white' : 'bg-slate-800 text-slate-400'}`}>{s.l}</button>
          ))}
        </div>
      )}
      {compact && (
        <button type="button" onClick={() => setSpeed(speed === 1 ? 0.5 : 1)} className={`px-2 py-1 rounded text-[11px] ${speed !== 1 ? 'bg-emerald-700' : 'bg-slate-800 text-slate-400'}`} title="Cámara lenta">🐢</button>
      )}
    </div>
  )
}
