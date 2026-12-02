import { useState } from 'react'
import { getYouTubeEmbedUrl } from '../lib/utils'
import DrillViewer from './DrillViewer'

export const BLOCK_LABELS = {
  warmup: '🔥 Calentamiento', drill: '🎯 Drills', offense: '⚔️ Ofensiva',
  defense: '🛡️ Defensiva', scrimmage: '🏈 Scrimmage',
}

// Lista de bloques de un entrenamiento, desplegables (vista del jugador)
export default function TrainingBlocks({ blocks }) {
  const [openBlock, setOpenBlock] = useState(null)

  return (
    <div className="space-y-2 pt-2">
      {blocks.map(b => {
        const isOpen = openBlock === b.id
        const hasDiagram = b.diagram?.items?.length > 0
        const hasDetails = b.description || b.video_url || hasDiagram
        const embedUrl = b.video_url ? getYouTubeEmbedUrl(b.video_url) : null

        return (
          <div key={b.id} className="border-t border-slate-800 pt-2">
            <div
              onClick={() => hasDetails && setOpenBlock(isOpen ? null : b.id)}
              className={`flex items-start justify-between gap-3 p-1 rounded transition ${hasDetails ? 'cursor-pointer hover:bg-slate-800/50' : ''}`}
            >
              <div>
                <p className="text-sm font-medium">{BLOCK_LABELS[b.type] || b.type}</p>
                <p className="text-xs text-slate-400">{b.title}</p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-400 whitespace-nowrap">{b.duration_min} min</span>
                {hasDetails && <span className="text-xs text-slate-500">{isOpen ? '▲' : '▼'}</span>}
              </div>
            </div>

            {isOpen && (
              <div className="mt-2 pl-1 space-y-3 pb-2">
                {b.description && <p className="text-xs text-slate-300 bg-slate-800/30 p-2 rounded whitespace-pre-line">{b.description}</p>}

                {hasDiagram && (
                  <div>
                    <p className="text-[10px] text-slate-500 uppercase tracking-wide mb-1">Pizarra del ejercicio</p>
                    <DrillViewer data={b.diagram} />
                  </div>
                )}

                {b.video_url && (
                  <div>
                    <p className="text-[10px] text-slate-500 uppercase tracking-wide mb-1">Video de referencia</p>
                    {embedUrl ? (
                      <div className="aspect-video w-full rounded-lg overflow-hidden border border-slate-700 bg-black">
                        <iframe
                          width="100%" height="100%" src={embedUrl} title={b.title} frameBorder="0"
                          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                          allowFullScreen
                        ></iframe>
                      </div>
                    ) : (
                      <a href={b.video_url} target="_blank" rel="noreferrer" className="text-sm text-emerald-400 underline break-all bg-slate-800 p-2 rounded block">
                        🔗 Abrir video externo
                      </a>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
