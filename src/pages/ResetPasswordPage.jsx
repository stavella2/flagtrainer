import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase, recoveryLinkError } from '../lib/supabase'

// /reset — se llega desde el link del mail "recuperar contraseña".
// Supabase ya inició la sesión con ese link; acá se elige la contraseña nueva.
export default function ResetPasswordPage() {
  const nav = useNavigate()
  const [ready, setReady] = useState(false)       // hay sesión de recuperación
  const [failed, setFailed] = useState(recoveryLinkError)
  const [pass, setPass] = useState('')
  const [pass2, setPass2] = useState('')
  const [msg, setMsg] = useState('')
  const [saving, setSaving] = useState(false)
  const [done, setDone] = useState(false)

  useEffect(() => {
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (session && (event === 'PASSWORD_RECOVERY' || event === 'SIGNED_IN' || event === 'INITIAL_SESSION')) setReady(true)
    })
    supabase.auth.getSession().then(({ data }) => { if (data.session) setReady(true) })
    // Si en unos segundos no apareció la sesión, el link no sirvió
    const t = setTimeout(() => setFailed(f => f || 'timeout'), 6000)
    return () => { sub.subscription.unsubscribe(); clearTimeout(t) }
  }, [])

  async function save(e) {
    e.preventDefault()
    if (pass.length < 6) return setMsg('La contraseña tiene que tener al menos 6 caracteres.')
    if (pass !== pass2) return setMsg('Las dos contraseñas no coinciden.')
    setSaving(true); setMsg('')
    const { error } = await supabase.auth.updateUser({ password: pass })
    setSaving(false)
    if (error) {
      setMsg(/different from the old/i.test(error.message) ? 'Tiene que ser distinta a la anterior.' : error.message)
      return
    }
    setDone(true)
    setTimeout(() => nav('/coach', { replace: true }), 1500)
  }

  const input = 'w-full px-4 py-3 rounded-lg bg-slate-800 border border-slate-700 outline-none focus:border-emerald-500'

  return (
    <div className="min-h-screen flex items-center justify-center p-6">
      <div className="w-full max-w-sm bg-slate-900 rounded-2xl p-6 space-y-4 border border-slate-800">
        <h1 className="text-2xl font-bold text-center">🔑 Contraseña nueva</h1>
        {done ? (
          <p className="text-center text-emerald-300">✅ Listo, ya cambiaste la contraseña. Entrando…</p>
        ) : ready ? (
          <form onSubmit={save} className="space-y-3">
            <input type="password" required minLength={6} autoComplete="new-password" placeholder="Contraseña nueva" value={pass} onChange={e => setPass(e.target.value)} className={input} />
            <input type="password" required minLength={6} autoComplete="new-password" placeholder="Repetila" value={pass2} onChange={e => setPass2(e.target.value)} className={input} />
            {msg && <p className="text-sm text-amber-400">{msg}</p>}
            <button disabled={saving} className="w-full py-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 font-semibold disabled:opacity-50">{saving ? 'Guardando…' : 'Guardar contraseña'}</button>
          </form>
        ) : failed ? (
          <div className="space-y-3 text-center">
            <p className="text-sm text-amber-300">Este link ya venció o ya se usó. Pedí uno nuevo desde "¿Olvidaste tu contraseña?".</p>
            <button onClick={() => nav('/', { replace: true })} className="w-full py-3 rounded-lg bg-slate-800 font-semibold">Ir a ingresar</button>
          </div>
        ) : (
          <p className="text-center text-slate-400 text-sm">Verificando el link…</p>
        )}
      </div>
    </div>
  )
}
