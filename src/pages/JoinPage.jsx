import { useEffect, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { roleInfo } from '../lib/membership'
import AuthForm from '../components/AuthForm'

// Página del link de invitación: /join/:code
export default function JoinPage() {
  const { code } = useParams()
  const nav = useNavigate()
  const [invite, setInvite] = useState(null)
  const [session, setSession] = useState(null)
  const [loading, setLoading] = useState(true)
  const [joining, setJoining] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    ;(async () => {
      const [{ data: inv }, { data: s }] = await Promise.all([
        supabase.rpc('get_invite', { p_code: code }),
        supabase.auth.getSession(),
      ])
      setInvite(inv)
      setSession(s.session)
      setLoading(false)
    })()
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => sub.subscription.unsubscribe()
  }, [code])

  async function join() {
    setJoining(true); setError('')
    const { data, error: rpcError } = await supabase.rpc('accept_invite', { p_code: code })
    setJoining(false)
    if (rpcError) return setError(rpcError.message)
    if (data?.error) return setError(data.error)
    nav(data.is_coach ? `/coach/team/${data.team_id}` : `/team/${data.team_id}`, { replace: true })
  }

  if (loading) return <div className="p-6 text-slate-400">Cargando…</div>

  const invalid = !invite || invite.error
  const isCoachInvite = invite?.roles?.length > 0

  return (
    <div className="min-h-screen flex items-center justify-center p-6">
      <div className="w-full max-w-sm bg-slate-900 rounded-2xl p-6 space-y-5 border border-slate-800">
        {invalid ? (
          <div className="text-center space-y-2">
            <p className="text-3xl">🤔</p>
            <p className="font-semibold">Invitación inválida</p>
            <p className="text-sm text-slate-400">Revisá el link o pedile uno nuevo a tu coach.</p>
          </div>
        ) : (
          <>
            <div className="text-center flex flex-col items-center gap-2">
              {invite.team.logo_url ? (
                <img src={invite.team.logo_url} alt="Logo" className="w-20 h-20 rounded-full object-cover border-2 border-slate-700" />
              ) : (
                <div className="w-20 h-20 rounded-full bg-slate-800 flex items-center justify-center text-3xl border-2 border-slate-700">🏈</div>
              )}
              <p className="text-xs text-slate-500 uppercase tracking-wide">Te invitaron a</p>
              <h1 className="text-2xl font-bold">{invite.team.name}</h1>
              {invite.player && (
                <p className="text-sm text-slate-300">
                  como jugador: <strong>{invite.player.number != null && `#${invite.player.number} `}{invite.player.name}</strong>
                </p>
              )}
              {isCoachInvite && (
                <div className="flex flex-wrap justify-center gap-1">
                  {invite.roles.map(r => (
                    <span key={r} className={`text-xs px-2 py-0.5 rounded-full ${roleInfo(r).color}`}>{roleInfo(r).label}</span>
                  ))}
                </div>
              )}
            </div>

            {invite.expired ? (
              <p className="text-sm text-amber-400 text-center">Esta invitación venció. Pedile al coach una nueva.</p>
            ) : invite.used && !session ? (
              <p className="text-sm text-amber-400 text-center">Esta invitación ya fue usada. Si fuiste vos, iniciá sesión.</p>
            ) : null}

            {!invite.expired && (
              session ? (
                <div className="space-y-3">
                  <button onClick={join} disabled={joining} className="w-full py-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 font-semibold disabled:opacity-50">
                    {joining ? 'Uniéndome…' : 'Unirme al equipo'}
                  </button>
                  <p className="text-xs text-slate-500 text-center">Ingresaste como {session.user.email}</p>
                  <button onClick={() => supabase.auth.signOut()} className="w-full text-xs text-slate-400 hover:text-slate-200">
                    No soy yo, usar otra cuenta
                  </button>
                </div>
              ) : (
                <AuthForm
                  defaultMode="signup"
                  subtitle="Creá tu cuenta (o ingresá) para unirte"
                  redirectTo={window.location.href}
                  onSuccess={() => {}}
                />
              )
            )}

            {error && <p className="text-sm text-rose-400 text-center">{error}</p>}
          </>
        )}
      </div>
    </div>
  )
}
