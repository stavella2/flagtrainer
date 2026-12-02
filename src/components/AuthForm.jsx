import { useState } from 'react'
import { supabase } from '../lib/supabase'

// Formulario de ingreso / registro compartido (login general y página de invitación).
// redirectTo: a dónde vuelve el usuario cuando confirma el email.
export default function AuthForm({ onSuccess, redirectTo, defaultMode = 'login', subtitle }) {
  const [mode, setMode] = useState(defaultMode) // 'login' | 'signup'
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [msg, setMsg] = useState('')
  const [loading, setLoading] = useState(false)

  async function handleSubmit(e) {
    e.preventDefault()
    setLoading(true); setMsg('')
    if (mode === 'login') {
      const { error } = await supabase.auth.signInWithPassword({ email, password })
      if (error) setMsg(error.message === 'Invalid login credentials' ? 'Email o contraseña incorrectos' : error.message)
      else onSuccess?.()
    } else {
      const { data, error } = await supabase.auth.signUp({
        email, password,
        options: {
          data: { full_name: name.trim() },
          emailRedirectTo: redirectTo || window.location.origin,
        },
      })
      if (error) setMsg(error.message)
      else if (data.session) onSuccess?.()
      else setMsg('📧 Te mandamos un email para confirmar la cuenta. Abrí el link y vas a volver acá.')
    }
    setLoading(false)
  }

  const input = 'w-full px-4 py-3 rounded-lg bg-slate-800 border border-slate-700 outline-none focus:border-emerald-500'

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <p className="text-sm text-slate-400 text-center">
        {subtitle || (mode === 'login' ? 'Ingresá a tu cuenta' : 'Crear cuenta')}
      </p>
      {mode === 'signup' && (
        <input required placeholder="Tu nombre y apellido" value={name} onChange={e => setName(e.target.value)} className={input} />
      )}
      <input type="email" required placeholder="Email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} className={input} />
      <input
        type="password" required placeholder="Contraseña" minLength={6}
        autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
        value={password} onChange={e => setPassword(e.target.value)} className={input}
      />
      {msg && <p className="text-sm text-amber-400">{msg}</p>}
      <button disabled={loading} className="w-full py-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 font-semibold disabled:opacity-50">
        {loading ? '...' : mode === 'login' ? 'Entrar' : 'Crear cuenta'}
      </button>
      <button type="button" onClick={() => { setMode(mode === 'login' ? 'signup' : 'login'); setMsg('') }} className="w-full text-sm text-slate-400 hover:text-slate-200">
        {mode === 'login' ? '¿No tenés cuenta? Crear una' : '¿Ya tenés cuenta? Ingresar'}
      </button>
    </form>
  )
}
