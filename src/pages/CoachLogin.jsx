import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase, openedFromRecoveryLink } from '../lib/supabase'
import AuthForm from '../components/AuthForm'

// Ingreso general (coaches y jugadores). Si ya hay sesión, va directo a "Mis equipos".
export default function CoachLogin() {
  const nav = useNavigate()

  useEffect(() => {
    if (openedFromRecoveryLink) return   // viene del mail de contraseña: lo maneja /reset
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) nav('/coach', { replace: true })
    })
  }, [])

  return (
    <div className="min-h-screen flex items-center justify-center p-6">
      <div className="w-full max-w-sm bg-slate-900 rounded-2xl p-6 space-y-4 border border-slate-800">
        <h1 className="text-2xl font-bold text-center">🏈 FlagTrainer</h1>
        <AuthForm onSuccess={() => nav('/coach')} redirectTo={`${window.location.origin}/coach`} />
        <p className="text-[11px] text-slate-500 text-center">
          ¿Sos jugador? Pedile a tu coach el link de invitación para unirte a tu equipo.
        </p>
      </div>
    </div>
  )
}
