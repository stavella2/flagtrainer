-- =====================================================================
-- FlagTrainer · Migración 003: novedades, chat del equipo, chat de coaches
-- Requiere la 001. Correr completo en Supabase → SQL Editor.
--
-- Permisos:
--   - Novedades: publican los coaches; leen y reaccionan todos los miembros.
--     Borra/edita el autor o el Head Coach. Fijar: cualquier coach.
--   - Chat del equipo ('team'): escriben y leen todos los miembros.
--   - Chat de coaches ('coaches'): solo el staff (los jugadores no lo ven).
--   - Cada uno borra sus mensajes; el Head Coach puede borrar cualquiera.
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- 1. Tablas
-- ---------------------------------------------------------------------
create table if not exists public.posts (
  id         uuid primary key default gen_random_uuid(),
  team_id    uuid not null references public.teams(id) on delete cascade,
  author_id  uuid references public.profiles(id) on delete set null default auth.uid(),
  body       text not null check (char_length(body) between 1 and 5000),
  image_url  text,
  pinned     boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists posts_team_idx on public.posts (team_id, created_at desc);

create table if not exists public.post_reactions (
  post_id    uuid not null references public.posts(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  emoji      text not null check (emoji in ('👍', '🔥')),
  created_at timestamptz not null default now(),
  primary key (post_id, user_id, emoji)
);

create table if not exists public.messages (
  id         uuid primary key default gen_random_uuid(),
  team_id    uuid not null references public.teams(id) on delete cascade,
  channel    text not null check (channel in ('team', 'coaches')),
  author_id  uuid references public.profiles(id) on delete set null default auth.uid(),
  body       text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists messages_team_channel_idx on public.messages (team_id, channel, created_at desc);

-- Hasta cuándo leyó cada usuario cada sección (para los contadores de no leídos)
create table if not exists public.channel_reads (
  team_id      uuid not null references public.teams(id) on delete cascade,
  user_id      uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  channel      text not null check (channel in ('news', 'team', 'coaches')),
  last_read_at timestamptz not null default now(),
  primary key (team_id, user_id, channel)
);

-- ---------------------------------------------------------------------
-- 2. Auxiliares
-- ---------------------------------------------------------------------
create or replace function public.post_team(p_post uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select team_id from posts where id = p_post
$$;

-- Puede leer/escribir en un canal de chat
create or replace function public.can_use_channel(p_team uuid, p_channel text)
returns boolean language sql stable security definer set search_path = public as $$
  select case p_channel
    when 'team'    then public.is_team_member(p_team)
    when 'coaches' then public.is_team_coach(p_team)
    else false end
$$;

-- ---------------------------------------------------------------------
-- 3. RLS
-- ---------------------------------------------------------------------
alter table public.posts          enable row level security;
alter table public.post_reactions enable row level security;
alter table public.messages       enable row level security;
alter table public.channel_reads  enable row level security;

drop policy if exists posts_select on public.posts;
drop policy if exists posts_insert on public.posts;
drop policy if exists posts_update on public.posts;
drop policy if exists posts_delete on public.posts;
drop policy if exists reactions_select on public.post_reactions;
drop policy if exists reactions_insert on public.post_reactions;
drop policy if exists reactions_delete on public.post_reactions;
drop policy if exists messages_select on public.messages;
drop policy if exists messages_insert on public.messages;
drop policy if exists messages_delete on public.messages;
drop policy if exists reads_all on public.channel_reads;

create policy posts_select on public.posts for select
  using (public.is_team_member(team_id));
create policy posts_insert on public.posts for insert
  with check (public.is_team_coach(team_id) and author_id = auth.uid());
-- Cualquier coach puede editar (para fijar/desfijar); el contenido lo cuida la app
create policy posts_update on public.posts for update
  using (public.is_team_coach(team_id)) with check (public.is_team_coach(team_id));
create policy posts_delete on public.posts for delete
  using (author_id = auth.uid() or public.is_head_coach(team_id));

create policy reactions_select on public.post_reactions for select
  using (public.is_team_member(public.post_team(post_id)));
create policy reactions_insert on public.post_reactions for insert
  with check (user_id = auth.uid() and public.is_team_member(public.post_team(post_id)));
create policy reactions_delete on public.post_reactions for delete
  using (user_id = auth.uid());

create policy messages_select on public.messages for select
  using (public.can_use_channel(team_id, channel));
create policy messages_insert on public.messages for insert
  with check (author_id = auth.uid() and public.can_use_channel(team_id, channel));
create policy messages_delete on public.messages for delete
  using (author_id = auth.uid() or public.is_head_coach(team_id));

create policy reads_all on public.channel_reads for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ---------------------------------------------------------------------
-- 4. Contadores de no leídos (sin contar lo que escribí yo)
-- ---------------------------------------------------------------------
create or replace function public.get_unread_counts(p_team uuid)
returns json language sql stable security invoker set search_path = public as $$
  with r as (
    select channel, last_read_at from channel_reads
    where team_id = p_team and user_id = auth.uid()
  ),
  since as (
    select
      coalesce((select last_read_at from r where channel = 'news'),    '-infinity'::timestamptz) as news,
      coalesce((select last_read_at from r where channel = 'team'),    '-infinity'::timestamptz) as team,
      coalesce((select last_read_at from r where channel = 'coaches'), '-infinity'::timestamptz) as coaches
  )
  select json_build_object(
    'news', (select count(*) from posts p, since s
             where p.team_id = p_team and p.created_at > s.news and p.author_id is distinct from auth.uid()),
    'team', (select count(*) from messages m, since s
             where m.team_id = p_team and m.channel = 'team' and m.created_at > s.team and m.author_id is distinct from auth.uid()),
    'coaches', (select count(*) from messages m, since s
                where m.team_id = p_team and m.channel = 'coaches' and m.created_at > s.coaches and m.author_id is distinct from auth.uid())
  )
$$;

create or replace function public.mark_read(p_team uuid, p_channel text)
returns void language sql security invoker set search_path = public as $$
  insert into channel_reads (team_id, user_id, channel, last_read_at)
  values (p_team, auth.uid(), p_channel, now())
  on conflict (team_id, user_id, channel) do update set last_read_at = excluded.last_read_at
$$;

grant execute on function public.get_unread_counts(uuid) to authenticated;
grant execute on function public.mark_read(uuid, text) to authenticated;

-- ---------------------------------------------------------------------
-- 5. Tiempo real: los mensajes y novedades nuevos llegan sin recargar
-- ---------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'messages') then
      alter publication supabase_realtime add table public.messages;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'posts') then
      alter publication supabase_realtime add table public.posts;
    end if;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 6. Fotos de las novedades (bucket público "posts").
--    Solo los coaches del equipo pueden subir, en la carpeta <team_id>/...
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('posts', 'posts', true)
on conflict (id) do nothing;

drop policy if exists "posts_images_insert" on storage.objects;
drop policy if exists "posts_images_delete" on storage.objects;

create policy "posts_images_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'posts'
              and public.is_team_coach(((storage.foldername(name))[1])::uuid));
create policy "posts_images_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'posts'
         and public.is_team_coach(((storage.foldername(name))[1])::uuid));

commit;
