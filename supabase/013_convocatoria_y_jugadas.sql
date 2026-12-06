-- =====================================================================
-- FlagTrainer · Migración 013: Convocatoria y % de éxito por jugada
-- Correr completo en Supabase → SQL Editor (después de la 012).
--
--   - Convocatoria: el coach elige quiénes van a cada partido de liga.
--     A cada convocado le llega una notificación y responde "Voy" / "No puedo".
--   - Resultado de jugadas: desde el llamador, el coach marca si cada jugada
--     "salió" o "no salió" (en partidos o entrenamientos). Con eso la app
--     calcula el % de éxito de cada jugada y Houdini prioriza lo que funciona.
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- Convocatoria
-- ---------------------------------------------------------------------
create table if not exists public.match_callups (
  match_id     uuid not null references public.matches(id) on delete cascade,
  player_id    uuid not null references public.players(id) on delete cascade,
  team_id      uuid not null references public.teams(id) on delete cascade,
  status       text not null default 'called' check (status in ('called', 'confirmed', 'declined')),
  note         text,
  created_at   timestamptz not null default now(),
  responded_at timestamptz,
  primary key (match_id, player_id)
);
create index if not exists callups_team_idx on public.match_callups (team_id);

create or replace function public.guard_callup()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  select team_id into new.team_id from players where id = new.player_id;
  if not exists (select 1 from matches m where m.id = new.match_id and new.team_id in (m.home_team_id, m.away_team_id)) then
    raise exception 'El jugador no es de ninguno de los dos equipos del partido';
  end if;
  return new;
end;
$$;
drop trigger if exists trg_guard_callup on public.match_callups;
create trigger trg_guard_callup before insert or update on public.match_callups
  for each row execute function public.guard_callup();

alter table public.match_callups enable row level security;
drop policy if exists callups_select on public.match_callups;
drop policy if exists callups_write on public.match_callups;
create policy callups_select on public.match_callups for select using (public.is_team_member(team_id));
create policy callups_write on public.match_callups for all
  using (public.is_team_coach(team_id)) with check (public.is_team_coach(team_id));

-- El jugador responde su convocatoria
create or replace function public.respond_callup(p_match uuid, p_status text, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_status not in ('confirmed', 'declined') then raise exception 'Respuesta inválida'; end if;
  update match_callups c set status = p_status, note = nullif(trim(coalesce(p_note, '')), ''), responded_at = now()
  where c.match_id = p_match and c.player_id = public.my_player_id(c.team_id);
  if not found then raise exception 'No estás convocado a este partido'; end if;
end;
$$;
grant execute on function public.respond_callup(uuid, text, text) to authenticated;

-- Lista de convocados con nombres (la ve todo el equipo)
create or replace function public.match_callup_list(p_match uuid, p_team uuid)
returns table (player_id uuid, name text, number int, status text, note text)
language sql stable security definer set search_path = public as $$
  select c.player_id, p.name, p.number, c.status, c.note
  from match_callups c join players p on p.id = c.player_id
  where c.match_id = p_match and c.team_id = p_team and public.is_team_member(p_team)
  order by p.number nulls last, p.name
$$;
grant execute on function public.match_callup_list(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------
-- Resultado de cada jugada
-- ---------------------------------------------------------------------
create table if not exists public.play_results (
  id          uuid primary key default gen_random_uuid(),
  team_id     uuid not null references public.teams(id) on delete cascade,
  play_id     uuid not null references public.plays(id) on delete cascade,
  match_id    uuid references public.matches(id) on delete set null,
  training_id uuid references public.trainings(id) on delete set null,
  success     boolean not null,
  created_by  uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now()
);
create index if not exists play_results_play_idx on public.play_results (play_id);
create index if not exists play_results_team_idx on public.play_results (team_id, created_at desc);

create or replace function public.guard_play_result()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  select team_id into new.team_id from plays where id = new.play_id;
  new.created_by := auth.uid();
  return new;
end;
$$;
drop trigger if exists trg_guard_play_result on public.play_results;
create trigger trg_guard_play_result before insert on public.play_results
  for each row execute function public.guard_play_result();

alter table public.play_results enable row level security;
drop policy if exists pr_select on public.play_results;
drop policy if exists pr_insert on public.play_results;
drop policy if exists pr_delete on public.play_results;
create policy pr_select on public.play_results for select using (public.is_team_coach(team_id));
create policy pr_insert on public.play_results for insert with check (public.is_team_coach(public.play_team(play_id)));
create policy pr_delete on public.play_results for delete using (public.is_team_coach(team_id));

-- % de éxito por jugada (todo el equipo lo puede ver; los registros sueltos solo el staff)
create or replace function public.play_stats(p_team uuid)
returns table (play_id uuid, tries bigint, ok bigint, match_tries bigint, match_ok bigint, last_at timestamptz)
language sql stable security definer set search_path = public as $$
  select r.play_id, count(*), count(*) filter (where r.success),
         count(*) filter (where r.match_id is not null),
         count(*) filter (where r.match_id is not null and r.success),
         max(r.created_at)
  from play_results r
  where r.team_id = p_team and public.is_team_member(p_team)
  group by r.play_id
$$;
grant execute on function public.play_stats(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- Aviso al celular de cada convocado
-- (envolvemos la función de avisos de la 007 sin tocarla)
-- ---------------------------------------------------------------------
do $$ begin
  if to_regprocedure('public.push_targets_base(text, jsonb, jsonb)') is null then
    alter function public.push_targets(text, jsonb, jsonb) rename to push_targets_base;
  end if;
end $$;

create or replace function public.push_targets(p_kind text, p_record jsonb, p_old jsonb)
returns table (subscription_id uuid, endpoint text, p256dh text, auth text,
               title text, body text, url text, tag text)
language plpgsql stable security definer set search_path = public as $$
declare
  v_days text[] := '{Dom,Lun,Mar,Mié,Jue,Vie,Sáb}';
begin
  if p_kind = 'match_callups' then
    return query
      select s.id, s.endpoint, s.p256dh, s.auth,
             '📣 ¡Estás convocado! · ' || t.name,
             'vs ' || (case when m.home_team_id = t.id then ta.name else th.name end)
               || coalesce(' · ' || v_days[extract(dow from m.date)::int + 1] || ' ' || to_char(m.date, 'DD/MM'), '')
               || coalesce(' ' || left(m.start_time::text, 5), '')
               || coalesce(' · ' || nullif(m.place, ''), '')
               || '. Confirmá si vas 🙌',
             '/team/' || t.id, 'callup-' || m.id
      from matches m
      join teams t on t.id = (p_record->>'team_id')::uuid
      join teams th on th.id = m.home_team_id
      join teams ta on ta.id = m.away_team_id
      join team_members tm on tm.team_id = t.id and tm.player_id = (p_record->>'player_id')::uuid
      join push_subscriptions s on s.user_id = tm.user_id
      where m.id = (p_record->>'match_id')::uuid;
  else
    return query select * from public.push_targets_base(p_kind, p_record, p_old);
  end if;
end;
$$;
revoke execute on function public.push_targets(text, jsonb, jsonb) from public, anon, authenticated;
revoke execute on function public.push_targets_base(text, jsonb, jsonb) from public, anon, authenticated;
do $$ begin
  grant execute on function public.push_targets(text, jsonb, jsonb) to service_role;
  grant execute on function public.push_targets_base(text, jsonb, jsonb) to service_role;
exception when undefined_object then null;
end $$;

drop trigger if exists trg_push_callups on public.match_callups;
create trigger trg_push_callups after insert on public.match_callups
  for each row execute function public.on_push_event();

commit;
