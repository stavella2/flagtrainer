import PlayCanvas from './PlayCanvas'
import { useStageScale } from './field'
import { useAnimation } from './useAnimation'
import AnimControls from './AnimControls'

// Muestra una jugada (solo lectura). Se adapta al ancho disponible.
// animatable: muestra el botón ▶ para ver la jugada en movimiento.
export default function PlayViewer({ diagram, maxScale = 2.2, className = '', animatable = false, compactControls = false, highlightId = null }) {
  const { containerRef, scale } = useStageScale(maxScale)
  const empty = !diagram?.players?.length

  if (!animatable || empty) {
    return (
      <div ref={containerRef} className={`w-full flex justify-center rounded-lg overflow-hidden border border-slate-800 bg-[#0b2418] ${className}`}>
        {empty
          ? <div className="py-10 text-xs text-slate-500">Sin dibujo todavía</div>
          : <PlayCanvas diagram={diagram} scale={scale} highlightId={highlightId} />}
      </div>
    )
  }
  return <AnimatedViewer diagram={diagram} maxScale={maxScale} className={className} compactControls={compactControls} />
}

function AnimatedViewer({ diagram, maxScale, className, compactControls }) {
  const { containerRef, scale } = useStageScale(maxScale)
  const anim = useAnimation(diagram)
  return (
    <div className={`w-full rounded-lg overflow-hidden border border-slate-800 bg-[#0b2418] ${className}`}>
      <div ref={containerRef} className="relative w-full flex justify-center">
        <PlayCanvas diagram={diagram} scale={scale} positions={anim.positions} />
        {!anim.active && (
          <button
            type="button" onClick={anim.play}
            className="absolute inset-0 flex items-center justify-center bg-black/10 hover:bg-black/20 transition"
            aria-label="Ver la jugada en movimiento"
          >
            <span className={`rounded-full bg-emerald-600/90 shadow-xl flex items-center justify-center ${compactControls ? 'w-10 h-10 text-lg' : 'w-14 h-14 text-2xl'}`}>▶</span>
          </button>
        )}
      </div>
      {anim.active && <AnimControls anim={anim} compact={compactControls} />}
    </div>
  )
}
