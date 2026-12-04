import { supabase } from './supabase'

// Clave pública VAPID (no es secreta). Va en el .env y en Vercel como VITE_VAPID_PUBLIC_KEY
const VAPID_PUBLIC_KEY = import.meta.env.VITE_VAPID_PUBLIC_KEY

export const pushConfigured = () => !!VAPID_PUBLIC_KEY

export const pushSupported = () =>
  typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

export const isIOS = () =>
  /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

// ¿La app está abierta desde el ícono de la pantalla de inicio?
export const isStandalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true

export const permission = () => (pushSupported() ? Notification.permission : 'unsupported')

function urlBase64ToUint8Array(base64) {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4)
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from([...raw].map(c => c.charCodeAt(0)))
}

async function registration() {
  const existing = await navigator.serviceWorker.getRegistration()
  if (!existing) await navigator.serviceWorker.register('/sw.js')
  return navigator.serviceWorker.ready
}

export async function getSubscription() {
  if (!pushSupported()) return null
  const reg = await registration()
  return reg.pushManager.getSubscription()
}

// Pide permiso, suscribe este dispositivo y lo guarda en la base
export async function enablePush() {
  if (!pushSupported()) throw new Error('Este navegador no permite notificaciones')
  if (!pushConfigured()) throw new Error('Falta configurar la clave VAPID en la app')
  const perm = await Notification.requestPermission()
  if (perm !== 'granted') throw new Error('No diste permiso para las notificaciones')

  const reg = await registration()
  let sub = await reg.pushManager.getSubscription()
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
    })
  }
  const json = sub.toJSON()
  const { error } = await supabase.rpc('save_push_subscription', {
    p_endpoint: json.endpoint,
    p_p256dh: json.keys.p256dh,
    p_auth: json.keys.auth,
    p_user_agent: navigator.userAgent.slice(0, 200),
  })
  if (error) throw error
  return sub
}

export async function disablePush() {
  const sub = await getSubscription()
  if (!sub) return
  await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint)
  await sub.unsubscribe()
}

// Manda una notificación de prueba a este usuario
export async function sendTestPush() {
  const { data, error } = await supabase.functions.invoke('notify', { body: { kind: 'test' } })
  if (error) throw error
  return data
}

export const PREF_ITEMS = [
  { key: 'trainings',    label: '📅 Entrenamientos nuevos',            hint: 'Cuando el cuerpo técnico publica un entrenamiento' },
  { key: 'reminders',    label: '⏰ Recordatorio del día anterior',     hint: 'Si todavía no confirmaste si vas (10:00 hs)' },
  { key: 'news',         label: '📰 Novedades',                         hint: 'Avisos y novedades del equipo' },
  { key: 'chat_team',    label: '💬 Chat del equipo',                   hint: 'Cada mensaje nuevo (puede ser mucho)' },
  { key: 'chat_coaches', label: '🔒 Chat de coaches',                   hint: 'Solo para el staff', coachOnly: true },
]
