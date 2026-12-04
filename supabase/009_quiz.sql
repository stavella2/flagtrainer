-- =====================================================================
-- FlagTrainer · Migración 009: Quiz del playbook
-- Correr completo en Supabase → SQL Editor (después de la 008).
--
-- Cada vez que alguien termina un quiz se guarda un intento con su puntaje
-- y el detalle de cada respuesta (qué jugada, si acertó).
--   - Cada uno inserta y ve sus propios intentos
--   - El ranking del mes lo ve todo el equipo (función quiz_ranking)
--   - Las jugadas que más se erran las ven solo los coaches (quiz_play_stats)
-- =====================================================================
begin;

create table if not exists public.quiz_attempts (
  id          uuid primary key default gen_random_uuid(),
  team_id     uuid not null references public.teams(id) on delete cascade,
  user_id     uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  points      integer not null default 0,
  correct     integer not null default 0 check (correct >= 0),
  total       integer not null default 0 check (total > 0 and total <= 50 and correct <= total),
  duration_ms integer,
  answers     jsonb not null default '[]',   -- [{play_id, kind, ok}]
  created_at  timestamptz not null default now(),
  -- 150 puntos como máximo por pregunta (100 + bonus por rapidez)
  constraint quiz_points_range check (points >= 0 and points <= total * 150)
);
create index if not exists quiz_attempts_team_idx on public.quiz_attempts (team_id, created_at desc);

alter table public.quiz_attempts enable row level security;

drop policy if exists quiz_select on public.quiz_attempts;
drop policy if exists quiz_insert on public.quiz_attempts;

create policy quiz_select on public.quiz_attempts for select
  using (user_id = auth.uid() or public.is_team_coach(team_id));
create policy quiz_insert on public.quiz_attempts for insert
  with check (user_id = auth.uid() and public.is_team_member(team_id));
-- Sin update ni delete: los intentos no se tocan.

-- ---------------------------------------------------------------------
-- Ranking del mes: el mejor intento de cada uno (más puntos; si empatan, más rápido)
-- p_month: cualquier fecha del mes (por defecto, el mes actual, hora Argentina)
-- ---------------------------------------------------------------------
create or replace function public.quiz_ranking(p_team uuid, p_month date default null)
returns table (user_id uuid, full_name text, is_coach boolean, points integer,
               correct integer, total integer, duration_ms integer, attempts bigint)
language sql stable security definer set search_path = public as $$
  with bounds as (
    select date_trunc('month', coalesce(p_month, (now() at time zone 'America/Argentina/Buenos_Aires')::date))::date as m
  ),
  mine as (
    select a.*
    from quiz_attempts a, bounds b
    where a.team_id = p_team
      and (a.created_at at time zone 'America/Argentina/Buenos_Aires')::date >= b.m
      and (a.created_at at time zone 'America/Argentina/Buenos_Aires')::date < (b.m + interval '1 month')::date
  ),
  best as (
    select distinct on (user_id) user_id, points, correct, total, duration_ms
    from mine
    order by user_id, points desc, duration_ms asc nulls last
  )
  select b.user_id, p.full_name, coalesce(cardinality(tm.roles) > 0, false),
         b.points, b.correct, b.total, b.duration_ms,
         (select count(*) from mine x where x.user_id = b.user_id)
  from best b
  join profiles p on p.id = b.user_id
  left join team_members tm on tm.team_id = p_team and tm.user_id = b.user_id
  where public.is_team_member(p_team)
  order by b.points desc, b.duration_ms asc nulls last
$$;

-- ---------------------------------------------------------------------
-- Para los coaches: % de acierto por jugada (últimos 90 días)
-- ---------------------------------------------------------------------
create or replace function public.quiz_play_stats(p_team uuid)
returns table (play_id uuid, asked bigint, ok bigint)
language sql stable security definer set search_path = public as $$
  select (x->>'play_id')::uuid, count(*), count(*) filter (where (x->>'ok')::boolean)
  from quiz_attempts a, jsonb_array_elements(a.answers) x
  where a.team_id = p_team
    and a.created_at > now() - interval '90 days'
    and public.is_team_coach(p_team)
    and x ? 'play_id'
  group by 1
$$;

grant execute on function public.quiz_ranking(uuid, date) to authenticated;
grant execute on function public.quiz_play_stats(uuid) to authenticated;

commit;
