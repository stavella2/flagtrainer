-- =====================================================================
-- FlagTrainer · Migración 001: cuentas de jugadores, varios coaches con roles
-- Correr completo en Supabase → SQL Editor. Es una sola transacción:
-- si algo falla, no se aplica nada.
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- 0. Seguridad: existía una versión vieja de rsvp_by_token SIN PIN.
--    Con el link del equipo cualquiera podía confirmar por otro jugador.
-- ---------------------------------------------------------------------
drop function if exists public.rsvp_by_token(text, uuid, text);

-- ---------------------------------------------------------------------
-- 1. Perfiles (nombre visible de cada usuario: coaches y jugadores)
-- ---------------------------------------------------------------------
create table if not exists public.profiles (
  id         uuid primary key references auth.users(id) on delete cascade,
  full_name  text,
  created_at timestamptz not null default now()
);

-- Usuarios que ya existen: usamos la parte del email antes de la @
insert into public.profiles (id, full_name)
select u.id, coalesce(u.raw_user_meta_data->>'full_name', split_part(u.email, '@', 1))
from auth.users u
on conflict (id) do nothing;

-- Al registrarse: rol global (como antes) + perfil con el nombre que cargó
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.user_roles (user_id, role) values (new.id, 'coach');
  insert into public.profiles (id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- 2. Miembros del equipo
--    roles: roles de coach (vacío = no es coach)
--    player_id: si está vinculado a un jugador del plantel
--    Una persona puede ser coach y jugador a la vez.
-- ---------------------------------------------------------------------
create table if not exists public.team_members (
  id         uuid primary key default gen_random_uuid(),
  team_id    uuid not null references public.teams(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  roles      text[] not null default '{}',
  player_id  uuid unique references public.players(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (team_id, user_id),
  constraint team_members_valid_roles check (
    roles <@ array['head_coach','coach_training','coach_offense','coach_defense']::text[]
  )
);

-- Los creadores actuales de cada equipo pasan a ser Head Coach
insert into public.team_members (team_id, user_id, roles)
select t.id, t.coach_id, array['head_coach']
from public.teams t
where t.coach_id is not null
  and exists (select 1 from public.profiles p where p.id = t.coach_id)
on conflict (team_id, user_id) do nothing;

-- Quien crea un equipo nuevo queda como Head Coach automáticamente
create or replace function public.add_creator_as_head_coach()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.coach_id is not null then
    insert into public.team_members (team_id, user_id, roles)
    values (new.id, new.coach_id, array['head_coach'])
    on conflict (team_id, user_id) do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_team_creator_head_coach on public.teams;
create trigger trg_team_creator_head_coach
after insert on public.teams
for each row execute function public.add_creator_as_head_coach();

-- ---------------------------------------------------------------------
-- 3. Invitaciones (link /join/<code>)
--    - Para jugador: player_id cargado, vincula la cuenta a ese jugador
--    - Para coach: roles cargados
-- ---------------------------------------------------------------------
create table if not exists public.team_invites (
  id         uuid primary key default gen_random_uuid(),
  code       text not null unique default encode(gen_random_bytes(9), 'hex'),
  team_id    uuid not null references public.teams(id) on delete cascade,
  roles      text[] not null default '{}',
  player_id  uuid references public.players(id) on delete cascade,
  created_by uuid references auth.users(id) default auth.uid(),
  expires_at timestamptz not null default now() + interval '7 days',
  used_by    uuid references auth.users(id),
  used_at    timestamptz,
  created_at timestamptz not null default now(),
  constraint team_invites_has_purpose check (cardinality(roles) > 0 or player_id is not null),
  constraint team_invites_valid_roles check (
    roles <@ array['head_coach','coach_training','coach_offense','coach_defense']::text[]
  )
);

-- ---------------------------------------------------------------------
-- 4. Funciones auxiliares para los permisos (security definer evita recursión de RLS)
-- ---------------------------------------------------------------------
create or replace function public.is_team_member(p_team uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from team_members where team_id = p_team and user_id = auth.uid())
$$;

create or replace function public.is_team_coach(p_team uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from team_members
                 where team_id = p_team and user_id = auth.uid() and cardinality(roles) > 0)
$$;

create or replace function public.is_head_coach(p_team uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from team_members
                 where team_id = p_team and user_id = auth.uid() and 'head_coach' = any(roles))
$$;

create or replace function public.my_player_id(p_team uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select player_id from team_members where team_id = p_team and user_id = auth.uid()
$$;

create or replace function public.shares_team_with(p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from team_members a
    join team_members b on a.team_id = b.team_id
    where a.user_id = auth.uid() and b.user_id = p_user
  )
$$;

-- ---------------------------------------------------------------------
-- 5. Permisos (RLS). Borramos las políticas anteriores de estas tablas y
--    las reemplazamos por unas basadas en team_members.
--    (templates, user_roles y storage no se tocan)
-- ---------------------------------------------------------------------
do $$
declare r record;
begin
  for r in
    select policyname, tablename from pg_policies
    where schemaname = 'public'
      and tablename in ('teams','players','trainings','training_blocks','attendance',
                        'rsvps','team_members','team_invites','profiles')
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

alter table public.teams           enable row level security;
alter table public.players         enable row level security;
alter table public.trainings       enable row level security;
alter table public.training_blocks enable row level security;
alter table public.attendance      enable row level security;
alter table public.rsvps           enable row level security;
alter table public.team_members    enable row level security;
alter table public.team_invites    enable row level security;
alter table public.profiles        enable row level security;

-- PROFILES: ves tu perfil y el de quienes comparten equipo con vos
create policy profiles_select on public.profiles for select
  using (id = auth.uid() or public.shares_team_with(id));
create policy profiles_insert on public.profiles for insert
  with check (id = auth.uid());
create policy profiles_update on public.profiles for update
  using (id = auth.uid()) with check (id = auth.uid());

-- TEAMS
create policy teams_select on public.teams for select
  using (public.is_team_member(id));
create policy teams_insert on public.teams for insert
  with check (coach_id = auth.uid());
create policy teams_update on public.teams for update
  using (public.is_head_coach(id)) with check (public.is_head_coach(id));
create policy teams_delete on public.teams for delete
  using (public.is_head_coach(id));

-- PLAYERS: los coaches ven todo el plantel (incluido el PIN);
-- un jugador solo ve su propia ficha (así nadie ve el PIN de otro)
create policy players_select on public.players for select
  using (public.is_team_coach(team_id) or id = public.my_player_id(team_id));
create policy players_insert on public.players for insert
  with check (public.is_team_coach(team_id));
create policy players_update on public.players for update
  using (public.is_team_coach(team_id)) with check (public.is_team_coach(team_id));
create policy players_delete on public.players for delete
  using (public.is_team_coach(team_id));

-- TRAININGS: coaches todo; jugadores solo lo publicado / realizado
create policy trainings_select on public.trainings for select
  using (public.is_team_coach(team_id)
         or (public.is_team_member(team_id) and status <> 'draft'));
create policy trainings_insert on public.trainings for insert
  with check (public.is_team_coach(team_id));
create policy trainings_update on public.trainings for update
  using (public.is_team_coach(team_id)) with check (public.is_team_coach(team_id));
create policy trainings_delete on public.trainings for delete
  using (public.is_team_coach(team_id));

-- TRAINING BLOCKS: se ven si se ve el entrenamiento; los editan los coaches
create policy blocks_select on public.training_blocks for select
  using (exists (select 1 from public.trainings t where t.id = training_id));
create policy blocks_write on public.training_blocks for all
  using (exists (select 1 from public.trainings t
                 where t.id = training_id and public.is_team_coach(t.team_id)))
  with check (exists (select 1 from public.trainings t
                      where t.id = training_id and public.is_team_coach(t.team_id)));

-- ATTENDANCE: coaches todo; cada jugador ve la suya
create policy attendance_select on public.attendance for select
  using (exists (select 1 from public.trainings t where t.id = training_id
                 and (public.is_team_coach(t.team_id) or player_id = public.my_player_id(t.team_id))));
create policy attendance_write on public.attendance for all
  using (exists (select 1 from public.trainings t
                 where t.id = training_id and public.is_team_coach(t.team_id)))
  with check (exists (select 1 from public.trainings t
                      where t.id = training_id and public.is_team_coach(t.team_id)));

-- RSVPS: coaches ven todo; cada jugador ve y responde lo suyo,
-- solo en entrenamientos publicados
create policy rsvps_select on public.rsvps for select
  using (exists (select 1 from public.trainings t where t.id = training_id
                 and (public.is_team_coach(t.team_id) or player_id = public.my_player_id(t.team_id))));
create policy rsvps_insert on public.rsvps for insert
  with check (exists (select 1 from public.trainings t where t.id = training_id
                      and t.status = 'published' and player_id = public.my_player_id(t.team_id)));
create policy rsvps_update on public.rsvps for update
  using (exists (select 1 from public.trainings t where t.id = training_id
                 and t.status = 'published' and player_id = public.my_player_id(t.team_id)))
  with check (exists (select 1 from public.trainings t where t.id = training_id
                      and t.status = 'published' and player_id = public.my_player_id(t.team_id)));
create policy rsvps_delete on public.rsvps for delete
  using (exists (select 1 from public.trainings t
                 where t.id = training_id and public.is_team_coach(t.team_id)));

-- TEAM MEMBERS: los miembros ven quién está en el equipo.
-- Se entra solo por invitación (función accept_invite).
-- El Head Coach cambia roles y saca gente; cualquiera puede irse.
create policy members_select on public.team_members for select
  using (public.is_team_member(team_id));
create policy members_update on public.team_members for update
  using (public.is_head_coach(team_id)) with check (public.is_head_coach(team_id));
create policy members_delete on public.team_members for delete
  using (public.is_head_coach(team_id) or user_id = auth.uid());

-- TEAM INVITES: cualquier coach invita jugadores; solo el Head Coach invita coaches
create policy invites_select on public.team_invites for select
  using (public.is_team_coach(team_id));
create policy invites_insert on public.team_invites for insert
  with check ((cardinality(roles) = 0 and public.is_team_coach(team_id))
              or public.is_head_coach(team_id));
create policy invites_delete on public.team_invites for delete
  using (public.is_team_coach(team_id));

-- ---------------------------------------------------------------------
-- 6. Funciones de invitación
-- ---------------------------------------------------------------------

-- Vista previa del link (se puede ver sin haber iniciado sesión)
create or replace function public.get_invite(p_code text)
returns json language plpgsql stable security definer set search_path = public as $$
declare
  v team_invites;
  v_team teams;
  v_player players;
begin
  select * into v from team_invites where code = p_code;
  if not found then return json_build_object('error', 'Invitación inválida'); end if;
  select * into v_team from teams where id = v.team_id;
  if v.player_id is not null then
    select * into v_player from players where id = v.player_id;
  end if;
  return json_build_object(
    'team', json_build_object('id', v_team.id, 'name', v_team.name, 'logo_url', v_team.logo_url),
    'roles', v.roles,
    'player', case when v_player.id is null then null
              else json_build_object('name', v_player.name, 'number', v_player.number) end,
    'expired', v.expires_at < now(),
    'used', v.used_at is not null
  );
end;
$$;

-- Aceptar la invitación con la cuenta actual
create or replace function public.accept_invite(p_code text)
returns json language plpgsql security definer set search_path = public as $$
declare
  v team_invites;
  v_uid uuid := auth.uid();
begin
  if v_uid is null then return json_build_object('error', 'Tenés que iniciar sesión'); end if;

  select * into v from team_invites where code = p_code for update;
  if not found then return json_build_object('error', 'Invitación inválida'); end if;
  if v.used_at is not null and v.used_by is distinct from v_uid then
    return json_build_object('error', 'Esta invitación ya fue usada');
  end if;
  if v.expires_at < now() then
    return json_build_object('error', 'La invitación venció. Pedile al coach una nueva.');
  end if;
  if v.player_id is not null and exists (
    select 1 from team_members where player_id = v.player_id and user_id <> v_uid
  ) then
    return json_build_object('error', 'Ese jugador ya tiene una cuenta vinculada');
  end if;

  -- Por si el perfil no existe (cuentas muy viejas)
  insert into profiles (id, full_name)
  select v_uid, split_part(email, '@', 1) from auth.users where id = v_uid
  on conflict (id) do nothing;

  insert into team_members (team_id, user_id, roles, player_id)
  values (v.team_id, v_uid, v.roles, v.player_id)
  on conflict (team_id, user_id) do update set
    roles = array(select distinct unnest(team_members.roles || excluded.roles)),
    player_id = coalesce(excluded.player_id, team_members.player_id);

  update team_invites set used_by = v_uid, used_at = now() where id = v.id;

  return json_build_object('ok', true, 'team_id', v.team_id, 'is_coach', cardinality(v.roles) > 0);
end;
$$;

grant execute on function public.get_invite(text) to anon, authenticated;
grant execute on function public.accept_invite(text) to authenticated;

commit;
