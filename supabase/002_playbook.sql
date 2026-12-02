-- =====================================================================
-- FlagTrainer · Migración 002: jugadas (ofensiva / defensa) y playbooks
-- Requiere haber corrido la 001. Correr completo en Supabase → SQL Editor.
--
-- Permisos:
--   - Jugadas de ofensiva: las editan el Head Coach y el Coach de ofensiva
--   - Jugadas de defensa:  las editan el Head Coach y el Coach de defensa
--   - Playbooks: los arman Head Coach, Coach de ofensiva y Coach de defensa
--   - Todos los coaches ven todo
--   - Los jugadores ven las jugadas marcadas como "compartidas" y los
--     playbooks compartidos (con sus jugadas)
-- =====================================================================
begin;

create table if not exists public.plays (
  id         uuid primary key default gen_random_uuid(),
  team_id    uuid not null references public.teams(id) on delete cascade,
  side       text not null check (side in ('offense', 'defense')),
  name       text not null default 'Nueva jugada',
  formation  text,
  tags       text[] not null default '{}',
  notes      text,
  diagram    jsonb not null default '{}',
  shared     boolean not null default false,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists plays_team_side_idx on public.plays (team_id, side);

create table if not exists public.playbooks (
  id          uuid primary key default gen_random_uuid(),
  team_id     uuid not null references public.teams(id) on delete cascade,
  name        text not null default 'Nuevo playbook',
  description text,
  shared      boolean not null default false,
  created_by  uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now()
);

create table if not exists public.playbook_plays (
  playbook_id uuid not null references public.playbooks(id) on delete cascade,
  play_id     uuid not null references public.plays(id) on delete cascade,
  order_index integer not null default 0,
  primary key (playbook_id, play_id)
);

-- updated_at automático
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end;
$$;
drop trigger if exists trg_plays_updated_at on public.plays;
create trigger trg_plays_updated_at before update on public.plays
for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------
-- Auxiliares (security definer para no encadenar políticas entre tablas)
-- ---------------------------------------------------------------------
create or replace function public.can_edit_side(p_team uuid, p_side text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from team_members
    where team_id = p_team and user_id = auth.uid()
      and roles && array['head_coach',
                         case p_side when 'offense' then 'coach_offense' else 'coach_defense' end]
  )
$$;

create or replace function public.can_manage_playbooks(p_team uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from team_members
    where team_id = p_team and user_id = auth.uid()
      and roles && array['head_coach','coach_offense','coach_defense']
  )
$$;

create or replace function public.play_in_shared_playbook(p_play uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from playbook_plays pp join playbooks pb on pb.id = pp.playbook_id
    where pp.play_id = p_play and pb.shared
  )
$$;

create or replace function public.play_team(p_play uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select team_id from plays where id = p_play
$$;

create or replace function public.playbook_team(p_playbook uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select team_id from playbooks where id = p_playbook
$$;

-- ---------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------
alter table public.plays          enable row level security;
alter table public.playbooks      enable row level security;
alter table public.playbook_plays enable row level security;

drop policy if exists plays_select on public.plays;
drop policy if exists plays_insert on public.plays;
drop policy if exists plays_update on public.plays;
drop policy if exists plays_delete on public.plays;
drop policy if exists playbooks_select on public.playbooks;
drop policy if exists playbooks_write on public.playbooks;
drop policy if exists pbp_select on public.playbook_plays;
drop policy if exists pbp_write on public.playbook_plays;

create policy plays_select on public.plays for select
  using (public.is_team_coach(team_id)
         or (public.is_team_member(team_id) and (shared or public.play_in_shared_playbook(id))));
create policy plays_insert on public.plays for insert
  with check (public.can_edit_side(team_id, side));
create policy plays_update on public.plays for update
  using (public.can_edit_side(team_id, side))
  with check (public.can_edit_side(team_id, side));
create policy plays_delete on public.plays for delete
  using (public.can_edit_side(team_id, side));

create policy playbooks_select on public.playbooks for select
  using (public.is_team_coach(team_id) or (public.is_team_member(team_id) and shared));
create policy playbooks_write on public.playbooks for all
  using (public.can_manage_playbooks(team_id))
  with check (public.can_manage_playbooks(team_id));

create policy pbp_select on public.playbook_plays for select
  using (public.is_team_coach(public.playbook_team(playbook_id))
         or exists (select 1 from public.playbooks pb where pb.id = playbook_id));
create policy pbp_write on public.playbook_plays for all
  using (public.can_manage_playbooks(public.playbook_team(playbook_id)))
  with check (public.can_manage_playbooks(public.playbook_team(playbook_id))
              and public.play_team(play_id) = public.playbook_team(playbook_id));

commit;
