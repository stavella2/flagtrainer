-- =====================================================================
-- FlagTrainer · Migración 011: Federaciones, ligas y partidos (etapa 1)
-- Correr completo en Supabase → SQL Editor (después de la 010).
--
--   - Cualquiera puede PEDIR crear una federación; el admin (Seba) la aprueba.
--     Quien la pidió queda como administrador de la federación.
--   - La federación crea ligas, cada una con su sistema de puntos.
--   - Invita equipos que ya existen; el head coach del equipo acepta o rechaza.
--   - Carga partidos: fecha, cancha, resultado, y por jugador TDs,
--     intercepciones y flags sacadas, más el MVP.
--   - La tabla de posiciones, el fixture y los líderes los ve cualquier usuario.
--   - El admin general puede hacer todo en cualquier federación (para cargar
--     datos mientras las federaciones se suman).
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- Tablas
-- ---------------------------------------------------------------------
create table if not exists public.federations (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(trim(name)) between 2 and 80),
  city        text,
  contact     text,                    -- teléfono / mail / instagram, lo que pongan
  notes       text,                    -- lo que escribieron al pedirla
  logo_url    text,
  status      text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_by  uuid references public.profiles(id) on delete set null default auth.uid(),
  reviewed_at timestamptz,
  created_at  timestamptz not null default now()
);

create table if not exists public.federation_members (
  federation_id uuid not null references public.federations(id) on delete cascade,
  user_id       uuid not null references public.profiles(id) on delete cascade,
  role          text not null default 'admin' check (role in ('admin', 'staff')),
  created_at    timestamptz not null default now(),
  primary key (federation_id, user_id)
);

create table if not exists public.leagues (
  id            uuid primary key default gen_random_uuid(),
  federation_id uuid not null references public.federations(id) on delete cascade,
  name          text not null check (length(trim(name)) between 2 and 80),
  season        text,                  -- ej: "2027", "Apertura 2027"
  category      text,                  -- ej: "Masculino", "Femenino", "Mixto", "Sub 17"
  points_win    smallint not null default 3,
  points_draw   smallint not null default 1,
  points_loss   smallint not null default 0,
  status        text not null default 'active' check (status in ('active', 'finished')),
  created_at    timestamptz not null default now()
);

create table if not exists public.league_teams (
  league_id    uuid not null references public.leagues(id) on delete cascade,
  team_id      uuid not null references public.teams(id) on delete cascade,
  status       text not null default 'invited' check (status in ('invited', 'accepted', 'rejected')),
  invited_at   timestamptz not null default now(),
  responded_at timestamptz,
  primary key (league_id, team_id)
);

create table if not exists public.matches (
  id           uuid primary key default gen_random_uuid(),
  league_id    uuid not null references public.leagues(id) on delete cascade,
  round        text,                   -- "Fecha 3", "Semifinal"…
  date         date,
  start_time   time,
  place        text,
  home_team_id uuid not null references public.teams(id) on delete cascade,
  away_team_id uuid not null references public.teams(id) on delete cascade,
  home_score   smallint check (home_score >= 0),
  away_score   smallint check (away_score >= 0),
  status       text not null default 'scheduled' check (status in ('scheduled', 'played', 'postponed', 'cancelled')),
  mvp_player_id uuid references public.players(id) on delete set null,
  notes        text,
  created_at   timestamptz not null default now(),
  check (home_team_id <> away_team_id),
  check (status <> 'played' or (home_score is not null and away_score is not null))
);
create index if not exists matches_league_idx on public.matches (league_id, date);
create index if not exists matches_home_idx on public.matches (home_team_id);
create index if not exists matches_away_idx on public.matches (away_team_id);

create table if not exists public.match_player_stats (
  match_id      uuid not null references public.matches(id) on delete cascade,
  player_id     uuid not null references public.players(id) on delete cascade,
  team_id       uuid not null references public.teams(id) on delete cascade,
  touchdowns    smallint not null default 0 check (touchdowns between 0 and 30),
  interceptions smallint not null default 0 check (interceptions between 0 and 30),
  flags         smallint not null default 0 check (flags between 0 and 60),
  primary key (match_id, player_id)
);

-- ---------------------------------------------------------------------
-- Funciones de permisos
-- ---------------------------------------------------------------------
create or replace function public.is_fed_admin(p_fed uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin() or exists (
    select 1 from federation_members m join federations f on f.id = m.federation_id
    where m.federation_id = p_fed and m.user_id = auth.uid() and f.status = 'approved'
  )
$$;

create or replace function public.league_fed(p_league uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select federation_id from leagues where id = p_league
$$;

create or replace function public.match_league(p_match uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select league_id from matches where id = p_match
$$;

grant execute on function public.is_admin() to authenticated;
grant execute on function public.is_fed_admin(uuid) to authenticated;

-- El estado de una federación (aprobarla / rechazarla) solo lo cambia el admin general
create or replace function public.guard_federation_status()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if not public.is_admin() then
      new.status := 'pending';
      new.created_by := auth.uid();
      new.reviewed_at := null;
    end if;
  elsif new.status is distinct from old.status and not public.is_admin() then
    raise exception 'Solo el administrador puede aprobar federaciones';
  end if;
  return new;
end;
$$;
drop trigger if exists trg_guard_federation on public.federations;
create trigger trg_guard_federation before insert or update on public.federations
  for each row execute function public.guard_federation_status();

-- Los partidos solo pueden ser entre equipos que aceptaron estar en la liga,
-- y las estadísticas solo de jugadores de esos dos equipos
create or replace function public.guard_match()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from league_teams where league_id = new.league_id and team_id = new.home_team_id and status = 'accepted')
     or not exists (select 1 from league_teams where league_id = new.league_id and team_id = new.away_team_id and status = 'accepted') then
    raise exception 'Los dos equipos tienen que estar aceptados en la liga';
  end if;
  if new.mvp_player_id is not null and not exists (
    select 1 from players where id = new.mvp_player_id and team_id in (new.home_team_id, new.away_team_id)) then
    raise exception 'El MVP tiene que ser de uno de los dos equipos';
  end if;
  return new;
end;
$$;
drop trigger if exists trg_guard_match on public.matches;
create trigger trg_guard_match before insert or update on public.matches
  for each row execute function public.guard_match();

create or replace function public.guard_match_stats()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  select team_id into new.team_id from players where id = new.player_id;
  if not exists (select 1 from matches where id = new.match_id and new.team_id in (home_team_id, away_team_id)) then
    raise exception 'El jugador no es de ninguno de los dos equipos';
  end if;
  return new;
end;
$$;
drop trigger if exists trg_guard_match_stats on public.match_player_stats;
create trigger trg_guard_match_stats before insert or update on public.match_player_stats
  for each row execute function public.guard_match_stats();

-- ---------------------------------------------------------------------
-- Seguridad (RLS)
-- ---------------------------------------------------------------------
alter table public.federations        enable row level security;
alter table public.federation_members enable row level security;
alter table public.leagues            enable row level security;
alter table public.league_teams       enable row level security;
alter table public.matches            enable row level security;
alter table public.match_player_stats enable row level security;

do $$ declare p record; begin
  for p in select policyname, tablename from pg_policies where schemaname = 'public'
    and tablename in ('federations','federation_members','leagues','league_teams','matches','match_player_stats')
  loop execute format('drop policy %I on public.%I', p.policyname, p.tablename); end loop;
end $$;

-- Federaciones: las aprobadas las ve cualquiera; las pendientes, quien las pidió y el admin
create policy fed_select on public.federations for select
  using (status = 'approved' or created_by = auth.uid() or public.is_admin());
create policy fed_insert on public.federations for insert to authenticated
  with check (true);   -- el trigger la deja siempre "pendiente" y a nombre de quien la pide
create policy fed_update on public.federations for update
  using (public.is_fed_admin(id) or (created_by = auth.uid() and status = 'pending'))
  with check (public.is_fed_admin(id) or (created_by = auth.uid() and status = 'pending'));
create policy fed_delete on public.federations for delete
  using (public.is_admin() or (created_by = auth.uid() and status <> 'approved'));

create policy fedm_select on public.federation_members for select
  using (user_id = auth.uid() or public.is_fed_admin(federation_id));
create policy fedm_write on public.federation_members for all
  using (public.is_fed_admin(federation_id)) with check (public.is_fed_admin(federation_id));

-- Ligas, equipos de la liga y partidos: info pública; escriben los de la federación
create policy leagues_select on public.leagues for select using (true);
create policy leagues_write on public.leagues for all
  using (public.is_fed_admin(federation_id)) with check (public.is_fed_admin(federation_id));

create policy lt_select on public.league_teams for select using (true);
create policy lt_insert on public.league_teams for insert
  with check (public.is_fed_admin(public.league_fed(league_id)) and status = 'invited');
create policy lt_delete on public.league_teams for delete
  using (public.is_fed_admin(public.league_fed(league_id)));
-- (aceptar o rechazar: con respond_league_invite, solo el head coach)

create policy matches_select on public.matches for select using (true);
create policy matches_write on public.matches for all
  using (public.is_fed_admin(public.league_fed(league_id)))
  with check (public.is_fed_admin(public.league_fed(league_id)));

create policy mps_select on public.match_player_stats for select using (true);
create policy mps_write on public.match_player_stats for all
  using (public.is_fed_admin(public.league_fed(public.match_league(match_id))))
  with check (public.is_fed_admin(public.league_fed(public.match_league(match_id))));

-- ---------------------------------------------------------------------
-- Acciones
-- ---------------------------------------------------------------------

-- El admin aprueba o rechaza un pedido. Al aprobar, quien lo pidió queda como admin de la federación.
create or replace function public.review_federation(p_fed uuid, p_approve boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v_creator uuid;
begin
  if not public.is_admin() then raise exception 'Solo el administrador puede aprobar federaciones'; end if;
  update federations set status = case when p_approve then 'approved' else 'rejected' end, reviewed_at = now()
  where id = p_fed returning created_by into v_creator;
  if p_approve and v_creator is not null then
    insert into federation_members (federation_id, user_id, role) values (p_fed, v_creator, 'admin')
    on conflict do nothing;
  end if;
end;
$$;

-- El head coach acepta o rechaza la invitación de una liga
create or replace function public.respond_league_invite(p_league uuid, p_team uuid, p_accept boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_head_coach(p_team) then raise exception 'Solo el head coach del equipo puede responder'; end if;
  update league_teams set status = case when p_accept then 'accepted' else 'rejected' end, responded_at = now()
  where league_id = p_league and team_id = p_team;
  if not found then raise exception 'No hay invitación para este equipo'; end if;
end;
$$;

-- Buscar equipos para invitar (solo para gente de federaciones)
create or replace function public.search_teams(p_query text)
returns table (id uuid, name text, logo_url text, head_coach text)
language sql stable security definer set search_path = public as $$
  select t.id, t.name, t.logo_url,
         (select p.full_name from team_members tm join profiles p on p.id = tm.user_id
          where tm.team_id = t.id and 'head_coach' = any(tm.roles) limit 1)
  from teams t
  where (public.is_admin() or exists (select 1 from federation_members m join federations f on f.id = m.federation_id
                                       where m.user_id = auth.uid() and f.status = 'approved'))
    and length(trim(coalesce(p_query, ''))) >= 2
    and t.name ilike '%' || trim(p_query) || '%'
  order by t.name
  limit 20
$$;

-- Todo lo público de una liga en una sola llamada: equipos (con nombre y escudo), partidos y líderes
create or replace function public.league_overview(p_league uuid)
returns json language sql stable security definer set search_path = public as $$
  select json_build_object(
    'league', (select row_to_json(l) from leagues l where l.id = p_league),
    'federation', (select json_build_object('id', f.id, 'name', f.name, 'logo_url', f.logo_url)
                   from federations f join leagues l on l.federation_id = f.id where l.id = p_league),
    'can_edit', public.is_fed_admin(public.league_fed(p_league)),
    'teams', coalesce((select json_agg(json_build_object('id', t.id, 'name', t.name, 'logo_url', t.logo_url, 'status', lt.status) order by t.name)
                       from league_teams lt join teams t on t.id = lt.team_id where lt.league_id = p_league), '[]'),
    'matches', coalesce((select json_agg(m order by m.date nulls last, m.start_time nulls last, m.created_at)
                         from matches m where m.league_id = p_league), '[]'),
    'leaders', coalesce((select json_agg(x order by x.touchdowns desc, x.interceptions desc, x.flags desc) from (
        select s.player_id, p.name, p.number, s.team_id,
               sum(s.touchdowns)::int as touchdowns, sum(s.interceptions)::int as interceptions, sum(s.flags)::int as flags,
               (select count(*) from matches m2 where m2.league_id = p_league and m2.mvp_player_id = s.player_id)::int as mvps,
               count(*)::int as games
        from match_player_stats s join matches m on m.id = s.match_id join players p on p.id = s.player_id
        where m.league_id = p_league and m.status = 'played'
        group by s.player_id, p.name, p.number, s.team_id
      ) x), '[]')
  )
  where exists (select 1 from leagues l join federations f on f.id = l.federation_id
                where l.id = p_league and (f.status = 'approved' or public.is_admin()))
$$;

-- Plantel de un equipo de la liga (nombres y números) para cargar las estadísticas
create or replace function public.league_team_roster(p_league uuid, p_team uuid)
returns table (id uuid, name text, number int, pos text)
language sql stable security definer set search_path = public as $$
  select p.id, p.name, p.number, p.position
  from players p
  where p.team_id = p_team and coalesce(p.active, true)
    and exists (select 1 from league_teams lt where lt.league_id = p_league and lt.team_id = p_team and lt.status = 'accepted')
    and (public.is_fed_admin(public.league_fed(p_league)) or public.is_team_member(p_team))
  order by p.number nulls last, p.name
$$;

-- Estadísticas de un partido con nombres (público)
create or replace function public.match_detail(p_match uuid)
returns json language sql stable security definer set search_path = public as $$
  select json_build_object(
    'stats', coalesce((select json_agg(json_build_object('player_id', s.player_id, 'team_id', s.team_id, 'name', p.name, 'number', p.number,
                         'touchdowns', s.touchdowns, 'interceptions', s.interceptions, 'flags', s.flags) order by p.number nulls last, p.name)
                       from match_player_stats s join players p on p.id = s.player_id where s.match_id = p_match), '[]'),
    'mvp', (select json_build_object('id', p.id, 'name', p.name, 'number', p.number, 'team_id', p.team_id)
            from matches m join players p on p.id = m.mvp_player_id where m.id = p_match)
  )
$$;

-- Ligas y partidos de mis equipos (para el calendario y el panel del equipo)
create or replace function public.team_leagues(p_team uuid)
returns json language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(json_build_object(
      'league_id', l.id, 'name', l.name, 'season', l.season, 'category', l.category,
      'federation', f.name, 'status', lt.status, 'league_status', l.status) order by lt.invited_at desc), '[]')
  from league_teams lt join leagues l on l.id = lt.league_id join federations f on f.id = l.federation_id
  where lt.team_id = p_team and lt.status <> 'rejected' and public.is_team_member(p_team)
$$;

create or replace function public.team_matches(p_team uuid)
returns json language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(json_build_object(
      'id', m.id, 'league_id', m.league_id, 'league', l.name, 'round', m.round, 'date', m.date, 'start_time', m.start_time,
      'place', m.place, 'status', m.status, 'home_team_id', m.home_team_id, 'away_team_id', m.away_team_id,
      'home', th.name, 'away', ta.name, 'home_logo', th.logo_url, 'away_logo', ta.logo_url,
      'home_score', m.home_score, 'away_score', m.away_score) order by m.date nulls last, m.start_time nulls last), '[]')
  from matches m join leagues l on l.id = m.league_id
  join teams th on th.id = m.home_team_id join teams ta on ta.id = m.away_team_id
  where (m.home_team_id = p_team or m.away_team_id = p_team) and public.is_team_member(p_team)
$$;

grant execute on function public.review_federation(uuid, boolean) to authenticated;
grant execute on function public.respond_league_invite(uuid, uuid, boolean) to authenticated;
grant execute on function public.search_teams(text) to authenticated;
grant execute on function public.league_overview(uuid) to authenticated;
grant execute on function public.league_team_roster(uuid, uuid) to authenticated;
grant execute on function public.match_detail(uuid) to authenticated;
grant execute on function public.team_leagues(uuid) to authenticated;
grant execute on function public.team_matches(uuid) to authenticated;

commit;
