import { useState } from 'react'
import { supabase } from '../lib/supabase'

// Formulario de ingreso / registro compartido (login general y página de invitación).
// redirectTo: a dónde vuelve el usuario cuando confirma el email.
export default function AuthForm({ onSuccess, redirectTo, defaultMode = 'login', subtitle }) {
  const [mode, setMode] = useState(defaultMode) // 'login' | 'signup' | 'forgot'
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [msg, setMsg] = useState('')
  const [loading, setLoading] = useState(false)

  async function handleSubmit(e) {
    e.preventDefault()
    setLoading(true); setMsg('')
    if (mode === 'forgot') {
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: `${window.location.origin}/reset`,
      })
      // Mismo mensaje exista o no la cuenta, para no revelar qué emails están registrados
      if (error && /rate|too many|seconds/i.test(error.message)) setMsg('⏳ Pediste muchos mails seguidos. Esperá unos minutos y probá de nuevo.')
      else if (error) setMsg(error.message)
      else setMsg('📧 Si hay una cuenta con ese email, te llegó un mail con un link para elegir una contraseña nueva. Mirá también en spam.')
    } else if (mode === 'login') {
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
        {mode === 'forgot' ? 'Recuperar contraseña' : subtitle || (mode === 'login' ? 'Ingresá a tu cuenta' : 'Crear cuenta')}
      </p>
      {mode === 'signup' && (
        <input required placeholder="Tu nombre y apellido" value={name} onChange={e => setName(e.target.value)} className={input} />
      )}
      <input type="email" required placeholder="Email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} className={input} />
      {mode !== 'forgot' && (
        <input
          type="password" required placeholder="Contraseña" minLength={6}
          autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
          value={password} onChange={e => setPassword(e.target.value)} className={input}
        />
      )}
      {mode === 'login' && (
        <button type="button" onClick={() => { setMode('forgot'); setMsg('') }} className="-mt-2 block ml-auto text-xs text-slate-400 hover:text-emerald-300">
          ¿Olvidaste tu contraseña?
        </button>
      )}
      {mode === 'forgot' && <p className="text-xs text-slate-400">Poné el email de tu cuenta y te mandamos un link para elegir una contraseña nueva.</p>}
      {msg && <p className="text-sm text-amber-400">{msg}</p>}
      <button disabled={loading} className="w-full py-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 font-semibold disabled:opacity-50">
        {loading ? '...' : mode === 'login' ? 'Entrar' : mode === 'signup' ? 'Crear cuenta' : 'Mandarme el link'}
      </button>
      <button type="button" onClick={() => { setMode(mode === 'login' ? 'signup' : 'login'); setMsg('') }} className="w-full text-sm text-slate-400 hover:text-slate-200">
        {mode === 'login' ? '¿No tenés cuenta? Crear una' : mode === 'forgot' ? '← Volver a ingresar' : '¿Ya tenés cuenta? Ingresar'}
      </button>
    </form>
  )
}
