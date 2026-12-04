import { useNavigate } from 'react-router-dom'

// El link viejo con PIN (/t/...) se retiró: ahora cada jugador entra con su cuenta.
// Esta pantalla queda para quien todavía tenga ese link guardado.
export default function PlayerView() {
  const nav = useNavigate()
  return (
    <div className="min-h-screen flex items-center justify-center p-6">
      <div className="w-full max-w-sm bg-slate-900 rounded-2xl p-6 space-y-4 border border-slate-800 text-center">
        <p className="text-4xl">🏈</p>
        <h1 className="text-xl font-bold">Este link ya no se usa</h1>
        <p className="text-sm text-slate-300">
          Ahora cada jugador entra a FlagTrainer con <strong>su propia cuenta</strong>.
          Pedile a tu coach el <strong>link de invitación</strong> para unirte a tu equipo.
        </p>
        <button onClick={() => nav('/')} className="w-full py-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 font-semibold">
          Ya tengo cuenta, entrar
        </button>
      </div>
    </div>
  )
}
