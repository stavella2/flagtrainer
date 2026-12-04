import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { getMyMemberships, isCoachRoles } from '../lib/membership'
import {
  pushSupported, pushConfigured, isIOS, isStandalone, permission,
  getSubscription, enablePush, disablePush, sendTestPush, PREF_ITEMS,
} from '../lib/push'

const DEFAULT_PREFS = { trainings: true, reminders: true, news: true, chat_team: true, chat_coaches: true }

// /notificaciones — activar las notificaciones en este dispositivo y elegir qué avisos recibir
export default function NotificationsPage() {
  const nav = useNavigate()
  const [userId, setUserId] = useState(null)
  const [isCoach, setIsCoach] = useState(false)
  const [subscribed, setSubscribed] = useState(false)
  const [perm, setPerm] = useState(permission())
  const [prefs, setPrefs] = useState(DEFAULT_PREFS)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => { load() }, [])

  async function load() {
    const { user, memberships } = await getMyMemberships()
    setUserId(user?.id)
    setIsCoach(memberships.some(m => isCoachRoles(m.roles)))
    const { data } = await supabase.from('notification_prefs').select('*').eq('user_id', user?.id).maybeSingle()
    if (data) setPrefs({ ...DEFAULT_PREFS, ...data })
    try { setSubscribed(!!(await getSubscription())) } catch { setSubscribed(false) }
    setLoading(false)
  }

  async function turnOn() {
    setBusy(true); setMsg('')
    try {
      await enablePush()
      setSubscribed(true)
      setMsg('✅ Listo, las notificaciones quedaron activadas en este dispositivo.')
    } catch (e) {
      setMsg('⚠️ ' + (e.message || 'No se pudieron activar'))
    }
    setPerm(permission())
    setBusy(false)
  }

  async function turnOff() {
    setBusy(true); setMsg('')
    try { await disablePush(); setSubscribed(false); setMsg('Notificaciones desactivadas en este dispositivo.') }
    catch (e) { setMsg('⚠️ ' + e.message) }
    setBusy(false)
  }

  async function test() {
    setBusy(true); setMsg('')
    try {
      const r = await sendTestPush()
      setMsg(r?.sent ? '📨 Enviada. Debería llegarte en unos segundos.' : '⚠️ No se encontró este dispositivo. Desactivá y volvé a activar.')
    } catch (e) {
      setMsg('⚠️ No se pudo enviar la prueba. ¿Está publicada la función "notify" en Supabase? (' + (e.message || e) + ')')
    }
    setBusy(false)
  }

  async function togglePref(key) {
    const next = { ...prefs, [key]: !prefs[key] }
    setPrefs(next)
    const { error } = await supabase.from('notification_prefs').upsert({
      user_id: userId, ...Object.fromEntries(Object.keys(DEFAULT_PREFS).map(k => [k, next[k]])),
      updated_at: new Date().toISOString(),
    })
    if (error) { setMsg('⚠️ ' + error.message); setPrefs(prefs) }
  }

  if (loading) return <div className="p-6 text-slate-400">Cargando…</div>

  const supported = pushSupported()
  const iosNeedsInstall = isIOS() && !isStandalone()

  return (
    <div className="max-w-xl mx-auto p-5 space-y-4">
      <button onClick={() => nav(-1)} className="text-sm text-slate-400 hover:text-slate-200">← Volver</button>
      <h1 className="text-2xl font-bold">🔔 Notificaciones</h1>

      {/* ---------- ESTE DISPOSITIVO ---------- */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
        <p className="text-xs text-slate-500 uppercase tracking-wide">En este dispositivo</p>

        {!pushConfigured() ? (
          <p className="text-sm text-amber-300">Las notificaciones todavía no están configuradas en la app (falta la clave VAPID). Avisale al administrador.</p>
        ) : iosNeedsInstall ? (
          <div className="space-y-2 text-sm">
            <p className="text-amber-300 font-medium">En iPhone, primero hay que instalar la app:</p>
            <ol className="list-decimal list-inside space-y-1 text-slate-300">
              <li>Abrí FlagTrainer en <strong>Safari</strong>.</li>
              <li>Tocá el botón <strong>Compartir</strong> (el cuadrado con la flecha ⬆️).</li>
              <li>Elegí <strong>"Agregar a inicio"</strong>.</li>
              <li>Abrí la app desde el ícono nuevo y volvé a esta pantalla.</li>
            </ol>
            <p className="text-[11px] text-slate-500">Necesita iOS 16.4 o más nuevo. Es una regla de Apple para las apps web.</p>
          </div>
        ) : !supported ? (
          <p className="text-sm text-amber-300">Este navegador no permite notificaciones. Probá con Chrome (Android o compu) o con la app instalada.</p>
        ) : perm === 'denied' ? (
          <div className="text-sm space-y-1">
            <p className="text-amber-300">Bloqueaste las notificaciones para este sitio.</p>
            <p className="text-slate-400">Para habilitarlas: tocá el candado 🔒 al lado de la dirección (o los ajustes de la app en el celular) → Notificaciones → Permitir. Después recargá esta página.</p>
          </div>
        ) : subscribed ? (
          <div className="space-y-3">
            <p className="text-sm text-emerald-400 font-medium">✅ Activadas en este dispositivo</p>
            <div className="grid grid-cols-2 gap-2">
              <button onClick={test} disabled={busy} className="py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-sm disabled:opacity-50">📨 Mandarme una prueba</button>
              <button onClick={turnOff} disabled={busy} className="py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-sm text-rose-300 disabled:opacity-50">Desactivar</button>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            <p className="text-sm text-slate-300">Recibí avisos en el celular aunque tengas la app cerrada.</p>
            <button onClick={turnOn} disabled={busy} className="w-full py-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 font-semibold disabled:opacity-50">
              {busy ? 'Activando…' : '🔔 Activar notificaciones'}
            </button>
          </div>
        )}
        {msg && <p className="text-sm text-slate-300">{msg}</p>}
      </div>

      {/* ---------- QUÉ AVISOS ---------- */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-1">
        <p className="text-xs text-slate-500 uppercase tracking-wide mb-2">Qué avisos querés recibir</p>
        {PREF_ITEMS.filter(i => !i.coachOnly || isCoach).map(i => (
          <button key={i.key} onClick={() => togglePref(i.key)} className="w-full flex items-center justify-between gap-3 py-2.5 text-left">
            <span>
              <span className="block text-sm">{i.label}</span>
              <span className="block text-[11px] text-slate-500">{i.hint}</span>
            </span>
            <span className={`w-11 h-6 rounded-full p-0.5 transition shrink-0 ${prefs[i.key] ? 'bg-emerald-600' : 'bg-slate-700'}`}>
              <span className={`block w-5 h-5 rounded-full bg-white transition ${prefs[i.key] ? 'translate-x-5' : ''}`} />
            </span>
          </button>
        ))}
        <p className="text-[11px] text-slate-500 pt-2">Aplica a todos tus dispositivos y equipos.</p>
      </div>
    </div>
  )
}
