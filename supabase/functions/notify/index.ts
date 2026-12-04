// FlagTrainer · Función "notify" (Supabase Edge Function)
// Recibe un evento (novedad, mensaje, entrenamiento, recordatorio o prueba),
// pregunta a la base a quién avisar (push_targets) y manda las notificaciones.
//
// Secretos que necesita (Supabase → Edge Functions → Secrets):
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (ej: mailto:vos@mail.com),
//   WEBHOOK_SECRET (una clave inventada, la misma que va en private.config)
// SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY ya vienen cargados por Supabase.

import webpush from 'npm:web-push@3.6.7'
import { createClient } from 'npm:@supabase/supabase-js@2'

const supabase = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
)

webpush.setVapidDetails(
  Deno.env.get('VAPID_SUBJECT') ?? 'mailto:admin@flagtrainer.app',
  Deno.env.get('VAPID_PUBLIC_KEY')!,
  Deno.env.get('VAPID_PRIVATE_KEY')!,
)

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-webhook-secret',
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })

  let payload: { kind?: string; record?: Record<string, unknown> | null; old?: Record<string, unknown> | null }
  try {
    payload = await req.json()
  } catch {
    return new Response('JSON inválido', { status: 400, headers: cors })
  }
  const kind = payload.kind ?? ''
  let record = payload.record ?? null

  if (kind === 'test') {
    // La prueba la pide un usuario desde la app: validamos su sesión y solo le avisamos a él
    const token = (req.headers.get('Authorization') ?? '').replace('Bearer ', '')
    const { data, error } = await supabase.auth.getUser(token)
    if (error || !data.user) return new Response('No autorizado', { status: 401, headers: cors })
    record = { user_id: data.user.id }
  } else if (req.headers.get('x-webhook-secret') !== Deno.env.get('WEBHOOK_SECRET')) {
    // El resto de los eventos solo los puede mandar la base de datos
    return new Response('No autorizado', { status: 403, headers: cors })
  }

  const { data: targets, error } = await supabase.rpc('push_targets', {
    p_kind: kind, p_record: record, p_old: payload.old ?? null,
  })
  if (error) {
    console.error('push_targets', error)
    return new Response(error.message, { status: 500, headers: cors })
  }

  const gone: string[] = []
  let sent = 0
  await Promise.all((targets ?? []).map(async (t: {
    subscription_id: string; endpoint: string; p256dh: string; auth: string
    title: string; body: string; url: string; tag: string
  }) => {
    try {
      await webpush.sendNotification(
        { endpoint: t.endpoint, keys: { p256dh: t.p256dh, auth: t.auth } },
        JSON.stringify({ title: t.title, body: t.body, url: t.url, tag: t.tag }),
        { TTL: 60 * 60 * 12, urgency: kind === 'messages' ? 'normal' : 'high' },
      )
      sent++
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode
      // 404/410: el celular desinstaló la app o revocó el permiso → borramos la suscripción
      if (status === 404 || status === 410) gone.push(t.subscription_id)
      else console.error('webpush', status, (e as { body?: string }).body ?? e)
    }
  }))

  if (gone.length) await supabase.from('push_subscriptions').delete().in('id', gone)

  return new Response(JSON.stringify({ kind, sent, removed: gone.length }), {
    headers: { ...cors, 'Content-Type': 'application/json' },
  })
})
