import { useEffect, useRef, useState } from 'react'
import { signedUrls } from '../lib/docs'

export function Badge({ s, children, className = '' }) {
  return <span className={`inline-flex items-center gap-1 text-[11px] px-1.5 py-0.5 rounded whitespace-nowrap ${s.cls} ${className}`}>{s.icon} {children ?? s.label}</span>
}

// Elegir fotos o PDF (en el celu ofrece la cámara)
export function FilePicker({ files, setFiles, label = '📷 Agregar foto o PDF' }) {
  const ref = useRef(null)
  return (
    <div className="space-y-1.5">
      <input ref={ref} type="file" accept="image/*,application/pdf" multiple className="hidden"
        onChange={e => { setFiles([...files, ...Array.from(e.target.files || [])].slice(0, 6)); e.target.value = '' }} />
      <button type="button" onClick={() => ref.current?.click()} className="w-full py-2.5 rounded-lg bg-slate-800 border border-dashed border-slate-600 hover:border-emerald-500 text-sm">
        {label}
      </button>
      {files.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {files.map((f, i) => (
            <span key={i} className="text-xs px-2 py-1 rounded bg-slate-800 flex items-center gap-1 max-w-full">
              <span className="truncate max-w-[10rem]">{f.type === 'application/pdf' ? '📄' : '🖼️'} {f.name}</span>
              <button type="button" onClick={() => setFiles(files.filter((_, j) => j !== i))} className="text-slate-400">✕</button>
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

// Miniaturas de archivos privados; tocás y se abren en grande
export function DocFiles({ bucket, paths }) {
  const [items, setItems] = useState(null)
  useEffect(() => {
    let alive = true
    signedUrls(bucket, paths).then(x => alive && setItems(x))
    return () => { alive = false }
  }, [bucket, (paths || []).join('|')])
  if (!paths?.length) return <p className="text-xs text-slate-500">Sin archivos.</p>
  if (!items) return <p className="text-xs text-slate-500">Cargando archivos…</p>
  return (
    <div className="flex flex-wrap gap-2">
      {items.map(it => (
        <a key={it.path} href={it.url} target="_blank" rel="noreferrer"
          className="w-20 h-20 rounded-lg overflow-hidden bg-slate-800 border border-slate-700 flex items-center justify-center hover:border-emerald-500">
          {it.pdf || !it.url ? <span className="text-xs text-slate-300">📄 PDF</span>
            : <img src={it.url} alt="" className="w-full h-full object-cover" />}
        </a>
      ))}
    </div>
  )
}
