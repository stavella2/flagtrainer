-- =====================================================================
-- FlagTrainer · Migración 010: Evolución del jugador
-- Correr completo en Supabase → SQL Editor (después de la 009).
--
-- Hasta ahora cada nota de habilidad pisaba la anterior, así que no había
-- forma de ver cómo cambió un jugador. Desde acá:
--   - Cada vez que un coach pone, cambia o borra una nota, queda registrada
--     en player_rating_history (se llena sola, con un trigger).
--   - Las notas que ya existen se copian como punto de partida.
--   - player_evolution(jugador, meses) arma el resumen mes a mes:
--     asistencia, habilidades (promedio de coaches a fin de cada mes) y quiz.
--
-- Quién ve qué:
--   - Coaches del equipo: todo.
--   - El jugador: su asistencia y su quiz siempre; las habilidades solo si el
--     equipo tiene la visibilidad de habilidades activada (igual que "Mi perfil").
--   - Nadie más.
-- =====================================================================
begin;

create table if not exists public.player_rating_history (
  id          bigserial primary key,
  player_id   uuid not null references public.players(id) on delete cascade,
  coach_id    uuid,
  skill       text not null,
  value       smallint,                 -- null = el coach borró la nota
  recorded_at timestamptz not null default now()
);
create index if not exists rating_history_player_idx on public.player_rating_history (player_id, recorded_at);

-- Sin políticas: solo se lee a través de player_evolution
alter table public.player_rating_history enable row level security;

create or replace function public.log_rating_change()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    insert into player_rating_history (player_id, coach_id, skill, value)
    values (old.player_id, old.coach_id, old.skill, null);
    return old;
  end if;
  if tg_op = 'UPDATE' and new.value is not distinct from old.value then
    return new;
  end if;
  insert into player_rating_history (player_id, coach_id, skill, value)
  values (new.player_id, new.coach_id, new.skill, new.value);
  return new;
end;
$$;

drop trigger if exists trg_log_rating on public.player_ratings;
create trigger trg_log_rating after insert or update or delete on public.player_ratings
  for each row execute function public.log_rating_change();

-- Punto de partida: las notas actuales, con la fecha en que se cargaron
insert into public.player_rating_history (player_id, coach_id, skill, value, recorded_at)
select r.player_id, r.coach_id, r.skill, r.value, r.updated_at
from public.player_ratings r
where not exists (
  select 1 from public.player_rating_history h
  where h.player_id = r.player_id and h.coach_id = r.coach_id and h.skill = r.skill
);

-- ---------------------------------------------------------------------
-- Resumen mes a mes (hora Argentina). p_months: cuántos meses para atrás (1 a 24)
-- ---------------------------------------------------------------------
create or replace function public.player_evolution(p_player uuid, p_months int default 6)
returns json language plpgsql stable security definer set search_path = public as $$
declare
  v_team    uuid := public.player_team(p_player);
  v_coach   boolean := public.is_team_coach(v_team);
  v_me      boolean := public.my_player_id(v_team) = p_player;
  v_skills  boolean;
  v_user    uuid;
  v_today   date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  v_first   date;
  v_result  json;
begin
  if v_team is null or not (v_coach or coalesce(v_me, false)) then
    return null;
  end if;

  v_skills := v_coach or coalesce((select ratings_visibility <> 'none' from teams where id = v_team), false);
  select user_id into v_user from team_members where team_id = v_team and player_id = p_player limit 1;
  p_months := least(greatest(coalesce(p_months, 6), 1), 24);
  v_first := (date_trunc('month', v_today) - make_interval(months => p_months - 1))::date;

  with months as (
    select m::date as m, (m + interval '1 month')::date as m_end
    from generate_series(v_first, date_trunc('month', v_today)::date, interval '1 month') m
  ),
  att as (
    select date_trunc('month', t.date)::date as m,
           count(*) filter (where a.status = 'present') as present,
           count(*) filter (where a.status = 'late')    as late,
           count(*) filter (where a.status = 'absent')  as absent,
           count(*) filter (where a.status = 'injured') as injured
    from attendance a join trainings t on t.id = a.training_id
    where a.player_id = p_player and t.team_id = v_team and t.date >= v_first
    group by 1
  ),
  quiz as (
    select date_trunc('month', (q.created_at at time zone 'America/Argentina/Buenos_Aires'))::date as m,
           max(q.points) as best,
           round(100.0 * sum(q.correct) / nullif(sum(q.total), 0)) as pct,
           count(*) as attempts
    from quiz_attempts q
    where v_user is not null and q.user_id = v_user and q.team_id = v_team
      and q.created_at >= v_first::timestamp at time zone 'America/Argentina/Buenos_Aires'
    group by 1
  ),
  -- Nota vigente de cada coach en cada habilidad al cierre de cada mes
  last_value as (
    select mo.m, x.skill, x.value
    from months mo
    cross join lateral (
      select distinct on (h.coach_id, h.skill) h.skill, h.value
      from player_rating_history h
      where v_skills and h.player_id = p_player
        and h.recorded_at < (least(mo.m_end, v_today + 1)::timestamp at time zone 'America/Argentina/Buenos_Aires')
      order by h.coach_id, h.skill, h.recorded_at desc, h.id desc
    ) x
    where x.value is not null
  ),
  skill_avg as (
    select m, skill, round(avg(value)::numeric, 2) as v from last_value group by m, skill
  )
  select json_build_object(
    'can_see_skills', v_skills,
    'months', coalesce(json_agg(json_build_object(
      'month', mo.m,
      'attendance', json_build_object(
        'present', coalesce(att.present, 0), 'late', coalesce(att.late, 0),
        'absent', coalesce(att.absent, 0), 'injured', coalesce(att.injured, 0)),
      'quiz', case when quiz.m is null then null else json_build_object(
        'best', quiz.best, 'pct', quiz.pct, 'attempts', quiz.attempts) end,
      'skills', (select json_object_agg(s.skill, s.v) from skill_avg s where s.m = mo.m),
      'overall', (select round(avg(s.v), 2) from skill_avg s where s.m = mo.m)
    ) order by mo.m), '[]'::json)
  ) into v_result
  from months mo
  left join att  on att.m = mo.m
  left join quiz on quiz.m = mo.m;

  return v_result;
end;
$$;

grant execute on function public.player_evolution(uuid, int) to authenticated;

commit;
