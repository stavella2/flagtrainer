import PlayCanvas from './PlayCanvas'
import { useStageScale } from './field'

// Muestra una jugada (solo lectura). Se adapta al ancho disponible.
export default function PlayViewer({ diagram, maxScale = 2.2, className = '' }) {
  const { containerRef, scale } = useStageScale(maxScale)
  const empty = !diagram?.players?.length
  return (
    <div ref={containerRef} className={`w-full flex justify-center rounded-lg overflow-hidden border border-slate-800 bg-[#0b2418] ${className}`}>
      {empty
        ? <div className="py-10 text-xs text-slate-500">Sin dibujo todavía</div>
        : <PlayCanvas diagram={diagram} scale={scale} />}
    </div>
  )
}
