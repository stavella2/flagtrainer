-- =====================================================================
-- FlagTrainer · Migración 005: jugadas del playbook dentro de los entrenamientos
-- Requiere la 002. Correr completo en Supabase → SQL Editor.
--
--   - Cada bloque de entrenamiento puede tener jugadas del playbook asociadas.
--   - Los jugadores pueden ver esas jugadas cuando el entrenamiento está
--     publicado (aunque la jugada no esté "compartida" en el playbook).
-- =====================================================================
begin;

alter table public.training_blocks
  add column if not exists play_ids uuid[] not null default '{}';

-- ¿La jugada está en algún bloque de un entrenamiento publicado o realizado?
create or replace function public.play_in_visible_training(p_play uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from training_blocks b
    join trainings t on t.id = b.training_id
    where p_play = any(b.play_ids) and t.status <> 'draft'
  )
$$;

drop policy if exists plays_select on public.plays;
create policy plays_select on public.plays for select
  using (public.is_team_coach(team_id)
         or (public.is_team_member(team_id)
             and (shared or public.play_in_shared_playbook(id) or public.play_in_visible_training(id))));

commit;
