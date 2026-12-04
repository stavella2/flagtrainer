# 🔔 Cómo activar las notificaciones de FlagTrainer

Se hace una sola vez. Son 6 pasos y lleva unos 15 minutos.
Todos los comandos se corren en una terminal abierta en `C:\Seba\Flagtrainer`.

---

## 1. Correr la migración

En **Supabase → SQL Editor**, abrí `supabase/007_notificaciones.sql` y corrélo completo.

> Si la parte del recordatorio diario (`pg_cron`) da error: andá a
> **Database → Extensions**, buscá **pg_cron**, activala y volvé a correr solo
> la sección 5 del archivo (el `create extension` y el `cron.schedule`).

## 2. Generar las claves VAPID

Son las claves que identifican a tu app ante Google y Apple para mandar avisos.

```
npx web-push generate-vapid-keys
```

Te muestra una **Public Key** y una **Private Key**. Guardalas en un lugar seguro.
⚠️ La **Private Key** es secreta: no la subas a GitHub ni la mandes por chat.

## 3. Poner la clave pública en la app

En el archivo `.env` (el que ya tiene las claves de Supabase), agregá una línea:

```
VITE_VAPID_PUBLIC_KEY=la-public-key-del-paso-2
```

Y lo mismo en **Vercel → tu proyecto → Settings → Environment Variables**
(nombre `VITE_VAPID_PUBLIC_KEY`, valor la Public Key). Después hacé un **Redeploy**
en Vercel para que la tome.

## 4. Inventar la clave compartida

Es una contraseña entre tu base de datos y la función que manda los avisos.
Generá una al azar con:

```
node -e "console.log(crypto.randomUUID())"
```

Anotala: la vas a usar en los pasos 5 y 6 (tiene que ser la misma en los dos).

## 5. Publicar la función "notify"

Necesitás el **código de tu proyecto**: es la parte de tu URL de Supabase antes de
`.supabase.co` (por ejemplo, si tu URL es `https://abcdxyz.supabase.co`, el código es
`abcdxyz`). Está en tu `.env` como `VITE_SUPABASE_URL`.

```
npx supabase login
npx supabase link --project-ref TU-CODIGO
npx supabase secrets set VAPID_PUBLIC_KEY=tu-public-key VAPID_PRIVATE_KEY=tu-private-key VAPID_SUBJECT=mailto:tu@email.com WEBHOOK_SECRET=tu-clave-del-paso-4
npx supabase functions deploy notify --no-verify-jwt
```

- `login` abre el navegador para que entres con tu cuenta de Supabase.
- `--no-verify-jwt` es necesario: la función se protege sola con la clave compartida.

## 6. Conectar la base con la función

En **Supabase → SQL Editor**, corré esto reemplazando `TU-CODIGO` y `TU-CLAVE` (la del paso 4):

```sql
insert into private.config (key, value) values
  ('notify_url',     'https://TU-CODIGO.supabase.co/functions/v1/notify'),
  ('webhook_secret', 'TU-CLAVE')
on conflict (key) do update set value = excluded.value;
```

---

## ✅ Probar

1. Abrí la app (en el celular, la versión de Vercel).
2. En **Mis equipos**, tocá la campanita **🔔** → **Activar notificaciones** → aceptá el permiso.
3. Tocá **📨 Mandarme una prueba**. En unos segundos te tiene que llegar "🔔 ¡Funciona!".
4. Pedile a alguien que escriba en el chat del equipo, o publicá una novedad desde otra cuenta.

### En iPhone
Solo funcionan con la app **instalada**: en Safari → botón Compartir ⬆️ →
**Agregar a inicio**, y abrirla desde ese ícono. Necesita iOS 16.4 o más nuevo.

---

## ¿Qué avisos se mandan?

| Evento | A quién |
|---|---|
| 📅 Se publica un entrenamiento | Todo el equipo |
| ⏰ Recordatorio (10:00 del día anterior) | Jugadores que no confirmaron y no están lesionados |
| 📰 Novedad nueva | Todo el equipo, menos quien la publicó |
| 💬 Mensaje en el chat del equipo | Todo el equipo, menos quien lo escribió |
| 🔒 Mensaje en el chat de coaches | Solo el staff, menos quien lo escribió |

Cada persona elige cuáles recibir en **🔔 → Qué avisos querés recibir**.

## Si algo no anda

- **No llega la prueba:** en Supabase → Edge Functions → notify → **Logs** se ve el error.
- **"No se encontró este dispositivo":** en 🔔, tocá Desactivar y volvé a Activar.
- **Llegan las pruebas pero no los avisos del equipo:** revisá el paso 6 (la URL y la clave).
  Podés ver los intentos en SQL Editor con: `select * from net._http_response order by created desc limit 10;`
- **Cambiar la hora del recordatorio:** en SQL Editor,
  `select cron.schedule('flagtrainer-recordatorios', '0 13 * * *', $$ select public.send_push_event('reminders', null, null) $$);`
  (el `13` es la hora en UTC: 13 UTC = 10:00 de Argentina).
