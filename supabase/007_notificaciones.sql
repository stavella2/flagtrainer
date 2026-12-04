-- =====================================================================
-- FlagTrainer · Migración 007: notificaciones push
-- Requiere 001 a 003. Correr completo en Supabase → SQL Editor.
--
-- Cómo funciona:
--   1. Cada celular que activa las notificaciones queda en push_subscriptions.
--   2. Cuando pasa algo (novedad, mensaje, entrenamiento publicado), un
--      disparador llama a la función "notify" de Supabase (Edge Function).
--   3. La función pregunta a push_targets() a quién avisar y manda el aviso.
--   4. Todos los días a las 10:00 (Argentina) se manda el recordatorio a los
--      que no confirmaron el entrenamiento de mañana.
--
-- Mientras no completes el paso de configuración (al final de este archivo
-- o en la guía), la app funciona igual: simplemente no se mandan avisos.
-- =====================================================================
begin;

create extension if not exists pg_net with schema extensions;

-- ---------------------------------------------------------------------
-- 1. Suscripciones (una por celular/navegador) y preferencias (una por persona)
-- ---------------------------------------------------------------------
create table if not exists public.push_subscriptions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade,
  endpoint   text not null unique,
  p256dh     text not null,
  auth       text not null,
  user_agent text,
  created_at timestamptz not null default now()
);

create table if not exists public.notification_prefs (
  user_id      uuid primary key references public.profiles(id) on delete cascade default auth.uid(),
  trainings    boolean not null default true,   -- se publica un entrenamiento
  reminders    boolean not null default true,   -- recordatorio del día anterior
  news         boolean not null default true,   -- novedades
  chat_team    boolean not null default true,   -- chat del equipo
  chat_coaches boolean not null default true,   -- chat de coaches
  updated_at   timestamptz not null default now()
);

alter table public.push_subscriptions enable row level security;
alter table public.notification_prefs enable row level security;

drop policy if exists subs_own on public.push_subscriptions;
drop policy if exists prefs_own on public.notification_prefs;
create policy subs_own on public.push_subscriptions for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy prefs_own on public.notification_prefs for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Guardar la suscripción de este dispositivo (si el celular era de otra
-- cuenta, pasa a la cuenta actual)
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Tenés que iniciar sesión'; end if;
  insert into profiles (id, full_name)
  select auth.uid(), split_part(email, '@', 1) from auth.users where id = auth.uid()
  on conflict (id) do nothing;
  insert into push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth, p_user_agent)
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, user_agent = excluded.user_agent;
end;
$$;
grant execute on function public.save_push_subscription(text, text, text, text) to authenticated;

-- ---------------------------------------------------------------------
-- 2. Configuración privada (URL de la función y clave compartida).
--    No la puede leer nadie desde la app.
-- ---------------------------------------------------------------------
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create table if not exists private.config (
  key   text primary key,
  value text not null
);

-- ---------------------------------------------------------------------
-- 3. ¿A quién avisar y qué decir? (la usa la función "notify")
-- ---------------------------------------------------------------------
create or replace function public.push_targets(p_kind text, p_record jsonb, p_old jsonb)
returns table (subscription_id uuid, endpoint text, p256dh text, auth text,
               title text, body text, url text, tag text)
language plpgsql stable security definer set search_path = public as $$
declare
  v_team uuid := nullif(p_record->>'team_id', '')::uuid;
  v_team_name text;
  v_author uuid := nullif(p_record->>'author_id', '')::uuid;
  v_author_name text;
  v_days text[] := '{Domingo,Lunes,Martes,Miércoles,Jueves,Viernes,Sábado}';
  v_tomorrow date := (now() at time zone 'America/Argentina/Buenos_Aires')::date + 1;
begin
  if v_team is not null then select name into v_team_name from teams where id = v_team; end if;
  if v_author is not null then select full_name into v_author_name from profiles where id = v_author; end if;

  -- Novedad nueva → todos los miembros menos quien la publicó
  if p_kind = 'posts' then
    return query
      select s.id, s.endpoint, s.p256dh, s.auth,
             '📰 Novedad · ' || v_team_name, left(p_record->>'body', 160),
             '/team/' || v_team || '/news', 'news-' || v_team
      from team_members m
      join push_subscriptions s on s.user_id = m.user_id
      left join notification_prefs np on np.user_id = m.user_id
      where m.team_id = v_team and m.user_id is distinct from v_author
        and coalesce(np.news, true);

  -- Mensaje de chat → los que pueden ver ese chat, menos el autor
  elsif p_kind = 'messages' then
    return query
      select s.id, s.endpoint, s.p256dh, s.auth,
             case when p_record->>'channel' = 'coaches' then '🔒 ' else '💬 ' end
               || coalesce(v_author_name, 'Alguien') || ' · ' || v_team_name,
             left(p_record->>'body', 160),
             '/team/' || v_team || '/chat/' || (p_record->>'channel'),
             'chat-' || v_team || '-' || (p_record->>'channel')
      from team_members m
      join push_subscriptions s on s.user_id = m.user_id
      left join notification_prefs np on np.user_id = m.user_id
      where m.team_id = v_team and m.user_id is distinct from v_author
        and case when p_record->>'channel' = 'coaches'
                 then cardinality(m.roles) > 0 and coalesce(np.chat_coaches, true)
                 else coalesce(np.chat_team, true) end;

  -- Entrenamiento que pasa de borrador a publicado → todos los miembros
  elsif p_kind = 'trainings' then
    if coalesce(p_old->>'status', '') = 'draft' and p_record->>'status' = 'published' then
      return query
        select s.id, s.endpoint, s.p256dh, s.auth,
               '📅 Nuevo entrenamiento · ' || v_team_name,
               v_days[extract(dow from (p_record->>'date')::date)::int + 1] || ' '
                 || to_char((p_record->>'date')::date, 'DD/MM')
                 || coalesce(' · ' || left(p_record->>'start_time', 5), '')
                 || coalesce(' · ' || nullif(p_record->>'location', ''), '')
                 || '. ¡Confirmá si venís!',
               '/team/' || v_team, 'training-' || (p_record->>'id')
        from team_members m
        join push_subscriptions s on s.user_id = m.user_id
        left join notification_prefs np on np.user_id = m.user_id
        where m.team_id = v_team and coalesce(np.trainings, true);
    end if;

  -- Recordatorio diario: entrenamientos de mañana, jugadores que no respondieron
  elsif p_kind = 'reminders' then
    return query
      select s.id, s.endpoint, s.p256dh, s.auth,
             '⏰ ¿Venís mañana? · ' || t2.name,
             v_days[extract(dow from tr.date)::int + 1]
               || coalesce(' ' || left(tr.start_time::text, 5), '')
               || coalesce(' · ' || nullif(tr.location, ''), '')
               || '. Confirmá en la app 🙏',
             '/team/' || tr.team_id, 'reminder-' || tr.id
      from trainings tr
      join teams t2 on t2.id = tr.team_id
      join team_members m on m.team_id = tr.team_id and m.player_id is not null
      join players p on p.id = m.player_id and p.active
      join push_subscriptions s on s.user_id = m.user_id
      left join notification_prefs np on np.user_id = m.user_id
      where tr.status = 'published' and tr.date = v_tomorrow
        and (p.injured_until is null or p.injured_until < tr.date)
        and not exists (select 1 from rsvps r where r.training_id = tr.id and r.player_id = m.player_id)
        and coalesce(np.reminders, true);

  -- Prueba: solo a los dispositivos de quien la pidió
  elsif p_kind = 'test' then
    return query
      select s.id, s.endpoint, s.p256dh, s.auth,
             '🔔 ¡Funciona!', 'Así te van a llegar los avisos de FlagTrainer.', '/coach', 'test'
      from push_subscriptions s
      where s.user_id = nullif(p_record->>'user_id', '')::uuid;
  end if;
end;
$$;

-- Solo la usa la función del servidor (no se puede llamar desde la app)
revoke execute on function public.push_targets(text, jsonb, jsonb) from public, anon, authenticated;
do $$ begin
  grant execute on function public.push_targets(text, jsonb, jsonb) to service_role;
exception when undefined_object then null; end $$;

-- ---------------------------------------------------------------------
-- 4. Disparadores: llaman a la función "notify"
-- ---------------------------------------------------------------------
create or replace function public.send_push_event(p_kind text, p_record jsonb, p_old jsonb)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare
  v_url text;
  v_secret text;
begin
  select value into v_url from private.config where key = 'notify_url';
  select value into v_secret from private.config where key = 'webhook_secret';
  if v_url is null or v_secret is null then return; end if;   -- todavía sin configurar
  perform net.http_post(
    url := v_url,
    body := jsonb_build_object('kind', p_kind, 'record', p_record, 'old', p_old),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', v_secret),
    timeout_milliseconds := 8000
  );
exception when others then
  -- Un problema con los avisos nunca tiene que impedir guardar un mensaje o una novedad
  raise warning 'No se pudo disparar la notificación: %', sqlerrm;
end;
$$;
revoke execute on function public.send_push_event(text, jsonb, jsonb) from public, anon, authenticated;

create or replace function public.on_push_event()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.send_push_event(
    tg_table_name, to_jsonb(new),
    case when tg_op = 'UPDATE' then to_jsonb(old) end
  );
  return new;
end;
$$;

drop trigger if exists trg_push_posts on public.posts;
create trigger trg_push_posts after insert on public.posts
  for each row execute function public.on_push_event();

drop trigger if exists trg_push_messages on public.messages;
create trigger trg_push_messages after insert on public.messages
  for each row execute function public.on_push_event();

drop trigger if exists trg_push_trainings on public.trainings;
create trigger trg_push_trainings after update of status on public.trainings
  for each row when (old.status = 'draft' and new.status = 'published')
  execute function public.on_push_event();

commit;

-- ---------------------------------------------------------------------
-- 5. Recordatorio diario a las 10:00 de Argentina (13:00 UTC).
--    Si da error, activá "pg_cron" en Database → Extensions y corré solo esto.
-- ---------------------------------------------------------------------
create extension if not exists pg_cron;
select cron.schedule(
  'flagtrainer-recordatorios',
  '0 13 * * *',
  $$ select public.send_push_event('reminders', null, null) $$
);

-- ---------------------------------------------------------------------
-- 6. CONFIGURACIÓN (completar y correr DESPUÉS de publicar la función "notify")
--    Reemplazá TU-PROYECTO y TU-CLAVE-SECRETA (la misma que pusiste como
--    WEBHOOK_SECRET en la función). Ver la guía paso a paso.
-- ---------------------------------------------------------------------
-- insert into private.config (key, value) values
--   ('notify_url',     'https://TU-PROYECTO.supabase.co/functions/v1/notify'),
--   ('webhook_secret', 'TU-CLAVE-SECRETA')
-- on conflict (key) do update set value = excluded.value;
