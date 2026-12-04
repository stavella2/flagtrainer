import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { pushSupported, pushConfigured, isIOS, isStandalone, permission, getSubscription } from '../lib/push'

const KEY = 'ft_push_prompt_dismissed'

// Cartelito para invitar a activar las notificaciones (se puede cerrar)
export default function PushPrompt() {
  const nav = useNavigate()
  const [show, setShow] = useState(false)

  useEffect(() => {
    let dismissed = false
    try { dismissed = localStorage.getItem(KEY) === '1' } catch { /* sin storage */ }
    if (dismissed || !pushConfigured()) return
    // En iPhone sin instalar igual lo mostramos: la pantalla explica cómo instalar
    if (isIOS() && !isStandalone()) { setShow(true); return }
    if (!pushSupported() || permission() === 'denied') return
    getSubscription().then(sub => setShow(!sub)).catch(() => {})
  }, [])

  if (!show) return null

  function dismiss() {
    try { localStorage.setItem(KEY, '1') } catch { /* sin storage */ }
    setShow(false)
  }

  return (
    <div className="bg-indigo-950/50 border border-indigo-800 rounded-xl p-3 flex items-center gap-3">
      <span className="text-2xl">🔔</span>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium">Activá las notificaciones</p>
        <p className="text-[11px] text-slate-400">Enterate de entrenamientos, novedades y mensajes.</p>
      </div>
      <button onClick={() => nav('/notificaciones')} className="text-xs px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 font-semibold shrink-0">Activar</button>
      <button onClick={dismiss} className="text-slate-500 hover:text-slate-300 text-sm px-1" title="No mostrar más">✕</button>
    </div>
  )
}
