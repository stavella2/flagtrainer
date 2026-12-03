-- =====================================================================
-- FlagTrainer · Migración 004: ranking de habilidades y puntaje por posición
-- Requiere la 001. Correr completo en Supabase → SQL Editor.
--
--   - Cada coach califica cada habilidad de 1 a 5; la app muestra el promedio.
--   - El puntaje por posición se calcula solo a partir de las habilidades;
--     un coach puede fijarlo a mano (ajuste compartido).
--   - teams.ratings_visibility decide qué ve cada jugador de SÍ MISMO:
--       'none'   → nada
--       'skills' → sus habilidades (promedio)
--       'full'   → habilidades + puntaje por posición
--     Los jugadores nunca ven las notas de otros ni la nota de cada coach.
-- =====================================================================
begin;

alter table public.teams
  add column if not exists ratings_visibility text not null default 'none';
alter table public.teams drop constraint if exists teams_ratings_visibility_check;
alter table public.teams add constraint teams_ratings_visibility_check
  check (ratings_visibility in ('none', 'skills', 'full'));

create table if not exists public.player_ratings (
  player_id  uuid not null references public.players(id) on delete cascade,
  coach_id   uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  skill      text not null check (skill ~ '^[a-z_]{2,30}$'),
  value      smallint not null check (value between 1 and 5),
  updated_at timestamptz not null default now(),
  primary key (player_id, coach_id, skill)
);

create table if not exists public.position_overrides (
  player_id  uuid not null references public.players(id) on delete cascade,
  position   text not null check (position ~ '^[a-z_]{2,30}$'),
  value      numeric(2,1) not null check (value between 1 and 5),
  set_by     uuid references public.profiles(id) on delete set null default auth.uid(),
  updated_at timestamptz not null default now(),
  primary key (player_id, position)
);

create or replace function public.player_team(p_player uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select team_id from players where id = p_player
$$;

alter table public.player_ratings     enable row level security;
alter table public.position_overrides enable row level security;

drop policy if exists ratings_select on public.player_ratings;
drop policy if exists ratings_insert on public.player_ratings;
drop policy if exists ratings_update on public.player_ratings;
drop policy if exists ratings_delete on public.player_ratings;
drop policy if exists overrides_select on public.position_overrides;
drop policy if exists overrides_write on public.position_overrides;

-- Los coaches ven todas las notas del equipo; cada uno solo carga y cambia las suyas
create policy ratings_select on public.player_ratings for select
  using (public.is_team_coach(public.player_team(player_id)));
create policy ratings_insert on public.player_ratings for insert
  with check (coach_id = auth.uid() and public.is_team_coach(public.player_team(player_id)));
create policy ratings_update on public.player_ratings for update
  using (coach_id = auth.uid() and public.is_team_coach(public.player_team(player_id)))
  with check (coach_id = auth.uid() and public.is_team_coach(public.player_team(player_id)));
create policy ratings_delete on public.player_ratings for delete
  using (coach_id = auth.uid());

create policy overrides_select on public.position_overrides for select
  using (public.is_team_coach(public.player_team(player_id)));
create policy overrides_write on public.position_overrides for all
  using (public.is_team_coach(public.player_team(player_id)))
  with check (public.is_team_coach(public.player_team(player_id)));

-- Perfil del jugador que inició sesión, según lo que el equipo permite ver
create or replace function public.get_my_ratings(p_team uuid)
returns json language plpgsql stable security definer set search_path = public as $$
declare
  v_player uuid := public.my_player_id(p_team);
  v_vis text;
begin
  if v_player is null then return json_build_object('visibility', 'none'); end if;
  select ratings_visibility into v_vis from teams where id = p_team;
  if v_vis = 'none' then return json_build_object('visibility', 'none'); end if;

  return json_build_object(
    'visibility', v_vis,
    'skills', coalesce((
      select json_object_agg(skill, avg_value) from (
        select skill, round(avg(value)::numeric, 2) as avg_value
        from player_ratings where player_id = v_player group by skill
      ) s), '{}'::json),
    'overrides', case when v_vis = 'full' then coalesce((
      select json_object_agg(position, value) from position_overrides where player_id = v_player
    ), '{}'::json) else '{}'::json end
  );
end;
$$;

grant execute on function public.get_my_ratings(uuid) to authenticated;

commit;
