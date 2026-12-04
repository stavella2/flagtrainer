-- =====================================================================
-- FlagTrainer · Migración 006: un coach que también juega
-- Requiere la 001. Correr completo en Supabase → SQL Editor.
--
-- Un coach vincula SU cuenta con una ficha del plantel ("🙋 Soy yo"),
-- sin necesitar una segunda cuenta ni un link de invitación.
-- =====================================================================
begin;

create or replace function public.link_self_to_player(p_player uuid)
returns json language plpgsql security definer set search_path = public as $$
declare
  v_team uuid;
  v_uid uuid := auth.uid();
begin
  select team_id into v_team from players where id = p_player;
  if v_team is null then return json_build_object('error', 'Jugador no encontrado'); end if;
  if not public.is_team_coach(v_team) then
    return json_build_object('error', 'Solo un coach del equipo puede hacer esto');
  end if;
  if exists (select 1 from team_members where team_id = v_team and user_id = v_uid and player_id is not null) then
    return json_build_object('error', 'Tu cuenta ya está vinculada a un jugador');
  end if;
  if exists (select 1 from team_members where player_id = p_player) then
    return json_build_object('error', 'Ese jugador ya tiene una cuenta vinculada');
  end if;

  update team_members set player_id = p_player where team_id = v_team and user_id = v_uid;
  return json_build_object('ok', true);
end;
$$;

grant execute on function public.link_self_to_player(uuid) to authenticated;

commit;
