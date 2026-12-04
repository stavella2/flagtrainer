import { useEffect, useRef, useState } from 'react'

// Avisos y confirmaciones con el diseño de la app (en lugar de alert/confirm/prompt del navegador).
//   toast('Guardado')                         → aviso abajo que se va solo
//   await confirmDialog('¿Borrar?', { danger: true })  → true / false
//   await promptDialog('Nombre', { defaultValue })      → texto o null
// <UIHost /> tiene que estar montado una vez (en App).

let listener = null
let queue = []
const emit = (item) => (listener ? listener(item) : queue.push(item))

export function toast(message, { type } = {}) {
  const text = String(message ?? '')
  const kind = type || (/^⚠️|error|no se pudo/i.test(text) ? 'error' : 'info')
  emit({ kind: 'toast', id: Math.random(), text, type: kind })
}

export function confirmDialog(message, opts = {}) {
  return new Promise(resolve => emit({ kind: 'confirm', message, opts, resolve }))
}

export function promptDialog(message, opts = {}) {
  return new Promise(resolve => emit({ kind: 'prompt', message, opts, resolve }))
}

const DANGER = /eliminar|borrar|quitar|rechazar|limpiar/i

export function UIHost() {
  const [toasts, setToasts] = useState([])
  const [dialog, setDialog] = useState(null)
  const [value, setValue] = useState('')
  const inputRef = useRef(null)
  const pending = useRef([])
  const current = useRef(null)   // diálogo abierto (ref para no depender del render)

  useEffect(() => {
    const handle = (item) => {
      if (item.kind === 'toast') {
        setToasts(t => [...t.slice(-2), item])
        setTimeout(() => setToasts(t => t.filter(x => x.id !== item.id)), item.type === 'error' ? 5000 : 2800)
      } else {
        // Si ya hay un diálogo abierto, el nuevo espera su turno
        if (current.current) { pending.current.push(item); return }
        current.current = item
        setValue(item.opts?.defaultValue ?? '')
        setDialog(item)
      }
    }
    listener = handle
    queue.forEach(handle); queue = []
    return () => { listener = null }
  }, [])

  useEffect(() => {
    if (dialog?.kind === 'prompt') setTimeout(() => inputRef.current?.select(), 50)
  }, [dialog])

  function close(result) {
    dialog.resolve(result)
    const next = pending.current.shift() || null
    current.current = next
    setValue(next?.opts?.defaultValue ?? '')
    setDialog(next)
  }

  const danger = dialog && (dialog.opts?.danger ?? DANGER.test(dialog.message))

  return (
    <>
      {dialog && (
        <div className="fixed inset-0 z-[100] bg-black/60 flex items-end sm:items-center justify-center p-4" onClick={() => close(dialog.kind === 'prompt' ? null : false)}>
          <div className="w-full max-w-sm bg-slate-900 border border-slate-700 rounded-2xl p-5 space-y-4 shadow-2xl" onClick={e => e.stopPropagation()}>
            {dialog.opts?.title && <p className="font-bold">{dialog.opts.title}</p>}
            <p className="text-sm text-slate-200 whitespace-pre-line">{dialog.message}</p>
            {dialog.kind === 'prompt' && (
              <input
                ref={inputRef} value={value} onChange={e => setValue(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') close(value) }}
                placeholder={dialog.opts?.placeholder}
                className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm outline-none focus:border-emerald-500"
              />
            )}
            <div className="flex gap-2">
              <button onClick={() => close(dialog.kind === 'prompt' ? null : false)} className="flex-1 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-sm">
                {dialog.opts?.cancelText || 'Cancelar'}
              </button>
              <button
                autoFocus={dialog.kind === 'confirm'}
                onClick={() => close(dialog.kind === 'prompt' ? value : true)}
                className={`flex-1 py-2.5 rounded-lg text-sm font-semibold ${danger ? 'bg-rose-600 hover:bg-rose-500' : 'bg-emerald-600 hover:bg-emerald-500'}`}
              >
                {dialog.opts?.okText || (danger ? 'Sí, seguro' : 'Aceptar')}
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[110] flex flex-col items-center gap-2 w-[92vw] max-w-md pointer-events-none">
        {toasts.map(t => (
          <div key={t.id} className={`pointer-events-auto text-sm px-4 py-2.5 rounded-xl shadow-xl border text-center ${t.type === 'error' ? 'bg-rose-950 border-rose-700 text-rose-100' : 'bg-slate-800 border-slate-700 text-slate-100'}`}>
            {t.text}
          </div>
        ))}
      </div>
    </>
  )
}
