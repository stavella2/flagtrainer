-- =====================================================================
-- FlagTrainer · Migración 012: Habilitaciones, estudios médicos y cuotas
-- Correr completo en Supabase → SQL Editor (después de la 011).
--
--   - Inscripción a la liga: el coach del equipo inscribe a sus jugadores
--     (quedan "pendientes") y la federación los habilita o rechaza.
--     La federación también puede inscribirlos y habilitarlos directo.
--   - Estudios médicos: el jugador (o su coach) sube las fotos o el PDF.
--     Los ven el jugador, los coaches del equipo y las federaciones donde
--     juega el equipo. La federación los aprueba con fecha de vencimiento.
--   - Cuotas: la federación crea cuotas por liga (nombre, monto, vencimiento).
--     El jugador sube el comprobante y la federación lo marca como OK.
--   - Los archivos van a dos carpetas privadas ("medical" y "receipts"):
--     nadie las puede ver con un link público.
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- Tablas
-- ---------------------------------------------------------------------
create table if not exists public.league_players (
  league_id   uuid not null references public.leagues(id) on delete cascade,
  player_id   uuid not null references public.players(id) on delete cascade,
  team_id     uuid not null references public.teams(id) on delete cascade,
  status      text not null default 'pending' check (status in ('pending', 'enabled', 'rejected')),
  note        text,
  created_at  timestamptz not null default now(),
  reviewed_at timestamptz,
  primary key (league_id, player_id)
);
create index if not exists league_players_team_idx on public.league_players (team_id);

create table if not exists public.medical_records (
  id          uuid primary key default gen_random_uuid(),
  player_id   uuid not null references public.players(id) on delete cascade,
  kind        text not null default 'apto' check (kind in ('apto', 'electro', 'ergometria', 'laboratorio', 'otro')),
  issued_on   date,
  expires_on  date,
  files       text[] not null default '{}',      -- rutas dentro del bucket "medical"
  status      text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  review_note text,
  uploaded_by uuid references public.profiles(id) on delete set null default auth.uid(),
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists medical_player_idx on public.medical_records (player_id, created_at desc);

create table if not exists public.league_fees (
  id         uuid primary key default gen_random_uuid(),
  league_id  uuid not null references public.leagues(id) on delete cascade,
  name       text not null check (length(trim(name)) between 2 and 80),
  amount     numeric(12, 2) check (amount >= 0),
  due_date   date,
  notes      text,                 -- ej: datos para transferir (alias / CBU)
  created_at timestamptz not null default now()
);

create table if not exists public.fee_payments (
  id          uuid primary key default gen_random_uuid(),
  fee_id      uuid not null references public.league_fees(id) on delete cascade,
  player_id   uuid not null references public.players(id) on delete cascade,
  files       text[] not null default '{}',       -- rutas dentro del bucket "receipts"
  paid_on     date,
  amount_paid numeric(12, 2),
  status      text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  review_note text,
  uploaded_by uuid references public.profiles(id) on delete set null default auth.uid(),
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  created_at  timestamptz not null default now(),
  unique (fee_id, player_id)
);

-- ---------------------------------------------------------------------
-- Funciones de permisos
-- ---------------------------------------------------------------------
-- ¿Soy de una federación donde juega (aceptado) el equipo de este jugador?
create or replace function public.is_fed_admin_for_player(p_player uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin() or exists (
    select 1 from league_teams lt join leagues l on l.id = lt.league_id
    where lt.team_id = public.player_team(p_player) and lt.status = 'accepted'
      and public.is_fed_admin(l.federation_id)
  )
$$;

-- Ver documentos del jugador: él mismo, sus coaches y su(s) federación(es)
create or replace function public.can_see_player_docs(p_player uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.my_player_id(public.player_team(p_player)) = p_player
      or public.is_team_coach(public.player_team(p_player))
      or public.is_fed_admin_for_player(p_player)
$$;

-- Subir documentos: él mismo o sus coaches
create or replace function public.can_upload_player_docs(p_player uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.my_player_id(public.player_team(p_player)) = p_player
      or public.is_team_coach(public.player_team(p_player))
$$;

create or replace function public.fee_fed(p_fee uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select l.federation_id from league_fees f join leagues l on l.id = f.league_id where f.id = p_fee
$$;

-- Rutas de archivos: "<player_id>/<archivo>"; el primer tramo dice de quién es
create or replace function public.path_player(p_name text)
returns uuid language sql immutable as $$
  select case when split_part(p_name, '/', 1) ~ '^[0-9a-f-]{36}$' then split_part(p_name, '/', 1)::uuid end
$$;

-- ---------------------------------------------------------------------
-- Reglas automáticas
-- ---------------------------------------------------------------------
-- Inscripción: el equipo sale del jugador, tiene que estar aceptado en la liga,
-- y solo la federación puede habilitar o rechazar
create or replace function public.guard_league_player()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_fed boolean := public.is_fed_admin(public.league_fed(new.league_id));
begin
  select team_id into new.team_id from players where id = new.player_id;
  if not exists (select 1 from league_teams where league_id = new.league_id and team_id = new.team_id and status = 'accepted') then
    raise exception 'El equipo del jugador no está aceptado en esta liga';
  end if;
  if tg_op = 'INSERT' then
    if not v_fed then new.status := 'pending'; new.reviewed_at := null; end if;
  elsif new.status is distinct from old.status then
    if not v_fed then raise exception 'Solo la federación habilita jugadores'; end if;
    new.reviewed_at := now();
  end if;
  if tg_op = 'INSERT' and v_fed and new.status <> 'pending' then new.reviewed_at := now(); end if;
  return new;
end;
$$;
drop trigger if exists trg_guard_league_player on public.league_players;
create trigger trg_guard_league_player before insert or update on public.league_players
  for each row execute function public.guard_league_player();

-- Estudios y comprobantes: el que sube no se los puede aprobar solo
-- (salvo que sea de la federación); los archivos tienen que ser del jugador
create or replace function public.guard_review()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_reviewer boolean;
  f text;
begin
  if tg_table_name = 'medical_records' then
    v_reviewer := public.is_fed_admin_for_player(new.player_id);
  else
    v_reviewer := public.is_fed_admin(public.fee_fed(new.fee_id));
  end if;

  foreach f in array new.files loop
    if public.path_player(f) is distinct from new.player_id then
      raise exception 'Archivo inválido';
    end if;
  end loop;

  if tg_op = 'INSERT' then
    new.uploaded_by := auth.uid();
    if not v_reviewer then
      new.status := 'pending'; new.reviewed_by := null; new.reviewed_at := null; new.review_note := null;
    end if;
  elsif new.status is distinct from old.status or new.review_note is distinct from old.review_note then
    if not v_reviewer then
      -- Quien lo subió puede volver a mandarlo (vuelve a quedar pendiente), pero no aprobarlo
      if new.status <> 'pending' then raise exception 'Solo la federación puede revisar esto'; end if;
      new.review_note := null;
    end if;
  end if;
  if new.status is distinct from coalesce(old.status, 'pending') and new.status <> 'pending' then
    new.reviewed_by := auth.uid(); new.reviewed_at := now();
  end if;
  return new;
end;
$$;
drop trigger if exists trg_guard_medical on public.medical_records;
create trigger trg_guard_medical before insert or update on public.medical_records
  for each row execute function public.guard_review();
drop trigger if exists trg_guard_payment on public.fee_payments;
create trigger trg_guard_payment before insert or update on public.fee_payments
  for each row execute function public.guard_review();

-- ---------------------------------------------------------------------
-- Seguridad (RLS)
-- ---------------------------------------------------------------------
alter table public.league_players  enable row level security;
alter table public.medical_records enable row level security;
alter table public.league_fees     enable row level security;
alter table public.fee_payments    enable row level security;

do $$ declare p record; begin
  for p in select policyname, tablename from pg_policies where schemaname = 'public'
    and tablename in ('league_players','medical_records','league_fees','fee_payments')
  loop execute format('drop policy %I on public.%I', p.policyname, p.tablename); end loop;
end $$;

create policy lp_select on public.league_players for select
  using (public.is_team_member(team_id) or public.is_fed_admin(public.league_fed(league_id)));
create policy lp_insert on public.league_players for insert
  with check (public.is_team_coach(public.player_team(player_id)) or public.is_fed_admin(public.league_fed(league_id)));
create policy lp_update on public.league_players for update
  using (public.is_fed_admin(public.league_fed(league_id)))
  with check (public.is_fed_admin(public.league_fed(league_id)));
create policy lp_delete on public.league_players for delete
  using (public.is_fed_admin(public.league_fed(league_id))
         or (status = 'pending' and public.is_team_coach(team_id)));

create policy med_select on public.medical_records for select
  using (public.can_see_player_docs(player_id));
create policy med_insert on public.medical_records for insert
  with check (public.can_upload_player_docs(player_id) or public.is_fed_admin_for_player(player_id));
create policy med_update on public.medical_records for update
  using (public.is_fed_admin_for_player(player_id) or (status <> 'approved' and public.can_upload_player_docs(player_id)))
  with check (public.can_see_player_docs(player_id));
create policy med_delete on public.medical_records for delete
  using (public.is_fed_admin_for_player(player_id) or (status <> 'approved' and public.can_upload_player_docs(player_id)));

create policy fees_select on public.league_fees for select
  using (public.is_fed_admin(public.league_fed(league_id))
         or exists (select 1 from league_teams lt where lt.league_id = league_fees.league_id
                    and lt.status = 'accepted' and public.is_team_member(lt.team_id)));
create policy fees_write on public.league_fees for all
  using (public.is_fed_admin(public.league_fed(league_id)))
  with check (public.is_fed_admin(public.league_fed(league_id)));

create policy pay_select on public.fee_payments for select
  using (public.can_see_player_docs(player_id) or public.is_fed_admin(public.fee_fed(fee_id)));
create policy pay_insert on public.fee_payments for insert
  with check (public.can_upload_player_docs(player_id) or public.is_fed_admin(public.fee_fed(fee_id)));
create policy pay_update on public.fee_payments for update
  using (public.is_fed_admin(public.fee_fed(fee_id)) or (status <> 'approved' and public.can_upload_player_docs(player_id)))
  with check (public.can_see_player_docs(player_id) or public.is_fed_admin(public.fee_fed(fee_id)));
create policy pay_delete on public.fee_payments for delete
  using (public.is_fed_admin(public.fee_fed(fee_id)) or (status <> 'approved' and public.can_upload_player_docs(player_id)));

-- ---------------------------------------------------------------------
-- Archivos privados: "medical" (estudios) y "receipts" (comprobantes)
-- Ruta: <player_id>/<archivo>. Ven: el jugador, sus coaches y su federación.
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public) values ('medical', 'medical', false) on conflict (id) do nothing;
insert into storage.buckets (id, name, public) values ('receipts', 'receipts', false) on conflict (id) do nothing;
do $$
begin
  update storage.buckets
     set public = false,
         allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp', 'image/heic', 'application/pdf'],
         file_size_limit = 10 * 1024 * 1024
   where id in ('medical', 'receipts');
exception when undefined_column then
  raise notice 'Esta versión de Supabase no tiene límites por bucket; se saltea.';
end $$;

drop policy if exists docs_select on storage.objects;
drop policy if exists docs_insert on storage.objects;
drop policy if exists docs_delete on storage.objects;
create policy docs_select on storage.objects for select to authenticated
  using (bucket_id in ('medical', 'receipts') and public.can_see_player_docs(public.path_player(name)));
create policy docs_insert on storage.objects for insert to authenticated
  with check (bucket_id in ('medical', 'receipts')
              and (public.can_upload_player_docs(public.path_player(name)) or public.is_fed_admin_for_player(public.path_player(name))));
create policy docs_delete on storage.objects for delete to authenticated
  using (bucket_id in ('medical', 'receipts')
         and (public.can_upload_player_docs(public.path_player(name)) or public.is_fed_admin_for_player(public.path_player(name))));

-- ---------------------------------------------------------------------
-- Vistas armadas
-- ---------------------------------------------------------------------
-- Planilla de la liga: por equipo, cada jugador con inscripción, último apto y cuotas.
-- La federación ve todos los equipos; un coach, solo el suyo.
create or replace function public.league_registry(p_league uuid)
returns json language sql stable security definer set search_path = public as $$
  with lg as (select public.is_fed_admin(public.league_fed(p_league)) as fed),
  teams_ok as (
    select t.id, t.name, t.logo_url
    from league_teams lt join teams t on t.id = lt.team_id, lg
    where lt.league_id = p_league and lt.status = 'accepted'
      and (lg.fed or public.is_team_coach(t.id))
  )
  select json_build_object(
    'is_fed', (select fed from lg),
    'fees', coalesce((select json_agg(f order by f.due_date nulls last, f.created_at) from league_fees f where f.league_id = p_league), '[]'),
    'teams', coalesce((select json_agg(json_build_object(
      'id', t.id, 'name', t.name, 'logo_url', t.logo_url,
      'players', coalesce((select json_agg(json_build_object(
          'id', p.id, 'name', p.name, 'number', p.number,
          'reg', (select json_build_object('status', lp.status, 'note', lp.note) from league_players lp where lp.league_id = p_league and lp.player_id = p.id),
          'medical', (select json_build_object('id', m.id, 'kind', m.kind, 'status', m.status, 'expires_on', m.expires_on, 'issued_on', m.issued_on,
                                               'files', m.files, 'review_note', m.review_note, 'created_at', m.created_at)
                      from medical_records m where m.player_id = p.id
                      order by (m.status = 'approved') desc, m.created_at desc limit 1),
          'medical_review', (select json_build_object('id', m.id, 'kind', m.kind, 'status', m.status, 'issued_on', m.issued_on,
                                                      'files', m.files, 'created_at', m.created_at)
                             from medical_records m where m.player_id = p.id and m.status = 'pending'
                             order by m.created_at desc limit 1),
          'payments', coalesce((select json_object_agg(fp.fee_id, json_build_object('id', fp.id, 'status', fp.status, 'files', fp.files,
                                   'paid_on', fp.paid_on, 'amount_paid', fp.amount_paid, 'review_note', fp.review_note))
                                from fee_payments fp join league_fees lf on lf.id = fp.fee_id
                                where lf.league_id = p_league and fp.player_id = p.id), '{}')
        ) order by p.number nulls last, p.name)
        from players p where p.team_id = t.id and coalesce(p.active, true)), '[]')
    ) order by t.name) from teams_ok t), '[]')
  )
$$;

-- Lo del jugador que inició sesión: sus ligas, su inscripción, sus estudios y sus cuotas
create or replace function public.my_league_docs(p_team uuid)
returns json language sql stable security definer set search_path = public as $$
  with me as (select public.my_player_id(p_team) as pid)
  select case when (select pid from me) is null then null else json_build_object(
    'player_id', (select pid from me),
    'leagues', coalesce((select json_agg(json_build_object(
        'id', l.id, 'name', l.name, 'season', l.season, 'federation', f.name,
        'reg', (select lp.status from league_players lp where lp.league_id = l.id and lp.player_id = (select pid from me)),
        'fees', coalesce((select json_agg(json_build_object(
            'id', lf.id, 'name', lf.name, 'amount', lf.amount, 'due_date', lf.due_date, 'notes', lf.notes,
            'payment', (select json_build_object('id', fp.id, 'status', fp.status, 'files', fp.files, 'review_note', fp.review_note, 'paid_on', fp.paid_on)
                        from fee_payments fp where fp.fee_id = lf.id and fp.player_id = (select pid from me))
          ) order by lf.due_date nulls last, lf.created_at) from league_fees lf where lf.league_id = l.id), '[]')
      ) order by l.created_at desc)
      from league_teams lt join leagues l on l.id = lt.league_id join federations f on f.id = l.federation_id
      where lt.team_id = p_team and lt.status = 'accepted' and l.status = 'active'), '[]'),
    'medical', coalesce((select json_agg(json_build_object('id', m.id, 'kind', m.kind, 'status', m.status, 'issued_on', m.issued_on,
                           'expires_on', m.expires_on, 'files', m.files, 'review_note', m.review_note, 'created_at', m.created_at)
                         order by m.created_at desc)
                         from medical_records m where m.player_id = (select pid from me)), '[]')
  ) end
$$;

-- Para cargar estadísticas: el plantel ahora dice quién está habilitado
drop function if exists public.league_team_roster(uuid, uuid);
create or replace function public.league_team_roster(p_league uuid, p_team uuid)
returns table (id uuid, name text, number int, pos text, reg text)
language sql stable security definer set search_path = public as $$
  select p.id, p.name, p.number, p.position,
         (select lp.status from league_players lp where lp.league_id = p_league and lp.player_id = p.id)
  from players p
  where p.team_id = p_team and coalesce(p.active, true)
    and exists (select 1 from league_teams lt where lt.league_id = p_league and lt.team_id = p_team and lt.status = 'accepted')
    and (public.is_fed_admin(public.league_fed(p_league)) or public.is_team_member(p_team))
  order by p.number nulls last, p.name
$$;

grant execute on function public.league_registry(uuid) to authenticated;
grant execute on function public.my_league_docs(uuid) to authenticated;
grant execute on function public.league_team_roster(uuid, uuid) to authenticated;
grant execute on function public.path_player(text) to authenticated;

commit;
