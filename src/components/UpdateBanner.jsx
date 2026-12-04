import { useEffect, useState } from 'react'

// Avisa cuando hay una versión nueva de la app publicada.
// En el celular la app instalada suele quedar abierta en segundo plano días enteros,
// así que nunca se "recarga" sola: acá comparamos el archivo principal que tenemos
// cargado con el que está publicado ahora y, si cambió, ofrecemos actualizar.

const CHECK_EVERY_MS = 5 * 60 * 1000

// El archivo JS principal de la versión que está corriendo (ej: /assets/index-E5YduAl8.js)
function runningEntry() {
  const s = document.querySelector('script[type="module"][src*="/assets/"]')
  return s ? new URL(s.src, location.origin).pathname : null
}

async function publishedEntry() {
  // cache: 'no-store' + parámetro para saltear cualquier copia guardada
  const res = await fetch(`/index.html?check=${Date.now()}`, { cache: 'no-store' })
  if (!res.ok) return null
  const html = await res.text()
  const m = html.match(/src="(\/assets\/[^"]+\.js)"/)
  return m ? m[1] : null
}

export default function UpdateBanner() {
  const [hasUpdate, setHasUpdate] = useState(false)

  useEffect(() => {
    const mine = runningEntry()
    if (!mine) return   // en desarrollo (vite dev) no hay archivos con hash
    let stop = false
    const check = async () => {
      if (stop || document.visibilityState !== 'visible') return
      try {
        const latest = await publishedEntry()
        if (latest && latest !== mine) setHasUpdate(true)
        navigator.serviceWorker?.getRegistration().then(r => r?.update()).catch(() => {})
      } catch { /* sin señal: probamos más tarde */ }
    }
    check()
    const id = setInterval(check, CHECK_EVERY_MS)
    document.addEventListener('visibilitychange', check)
    return () => { stop = true; clearInterval(id); document.removeEventListener('visibilitychange', check) }
  }, [])

  if (!hasUpdate) return null
  return (
    <div className="fixed bottom-3 inset-x-3 z-50 flex justify-center pointer-events-none">
      <div className="pointer-events-auto max-w-md w-full flex items-center gap-3 rounded-xl bg-emerald-700 border border-emerald-400 shadow-2xl px-4 py-3">
        <span className="text-xl">✨</span>
        <span className="flex-1 text-sm leading-tight">
          <b>Hay una versión nueva de FlagTrainer</b>
          <span className="block text-xs text-emerald-100/90">Guardá lo que estés editando y actualizá.</span>
        </span>
        <button onClick={() => location.reload()} className="px-3 py-2 rounded-lg bg-white text-emerald-800 text-sm font-bold">
          Actualizar
        </button>
      </div>
    </div>
  )
}
