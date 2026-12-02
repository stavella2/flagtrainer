import { useEffect, useState } from 'react'
import { Navigate, Outlet } from 'react-router-dom'
import { supabase } from '../lib/supabase'

// Protege las rutas del coach: si no hay sesión iniciada, vuelve al login.
// También reacciona si la sesión se cierra o vence mientras se usa la app.
export default function RequireAuth() {
  const [status, setStatus] = useState('checking') // 'checking' | 'in' | 'out'

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setStatus(data.session ? 'in' : 'out')
    })
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      setStatus(session ? 'in' : 'out')
    })
    return () => sub.subscription.unsubscribe()
  }, [])

  if (status === 'checking') return <div className="p-6 text-slate-400">Cargando…</div>
  if (status === 'out') return <Navigate to="/" replace />
  return <Outlet />
}
