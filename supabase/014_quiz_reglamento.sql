-- =====================================================================
-- FlagTrainer · Migración 014: Quiz del reglamento IFAF
--
--   - Banco de preguntas del reglamento (rules_questions). Lo leen todos;
--     lo edita solo el admin, así se puede actualizar cuando IFAF cambie reglas.
--   - quiz_attempts.mode: 'playbook' o 'rules' (cada uno con su ranking).
--   - Preguntas iniciales basadas en las IFAF Flag Football Rules (5 vs 5),
--     edición 2023. Revisar contra la edición vigente del reglamento.
-- =====================================================================
begin;

create table if not exists public.rules_questions (
  id          uuid primary key default gen_random_uuid(),
  question    text not null,
  options     text[] not null check (cardinality(options) between 2 and 6),
  answer      smallint not null,               -- índice (0..n-1) de la opción correcta
  explanation text,
  rule_ref    text,                            -- ej: "Regla 8"
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  check (answer >= 0 and answer < cardinality(options))
);

alter table public.rules_questions enable row level security;
drop policy if exists rq_select on public.rules_questions;
drop policy if exists rq_write on public.rules_questions;
create policy rq_select on public.rules_questions for select to authenticated using (true);
create policy rq_write on public.rules_questions for all using (public.is_admin()) with check (public.is_admin());

-- Modo del intento
alter table public.quiz_attempts add column if not exists mode text not null default 'playbook';
do $$ begin
  alter table public.quiz_attempts add constraint quiz_mode_check check (mode in ('playbook', 'rules'));
exception when duplicate_object then null; end $$;

-- Ranking por modo
drop function if exists public.quiz_ranking(uuid, date);
create or replace function public.quiz_ranking(p_team uuid, p_month date default null, p_mode text default 'playbook')
returns table (user_id uuid, full_name text, is_coach boolean, points integer,
               correct integer, total integer, duration_ms integer, attempts bigint)
language sql stable security definer set search_path = public as $$
  with bounds as (
    select date_trunc('month', coalesce(p_month, (now() at time zone 'America/Argentina/Buenos_Aires')::date))::date as m
  ),
  mine as (
    select a.*
    from quiz_attempts a, bounds b
    where a.team_id = p_team and a.mode = coalesce(p_mode, 'playbook')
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
grant execute on function public.quiz_ranking(uuid, date, text) to authenticated;

-- Preguntas iniciales (solo si el banco está vacío)
insert into public.rules_questions (question, options, answer, explanation, rule_ref)
select * from (values
  ('¿Cuántos jugadores por equipo hay en la cancha en flag 5 vs 5?',
   array['4','5','6','7'], 1, 'Cada equipo juega con 5 jugadores en el campo.', 'Regla 1'),
  ('¿Cuánto mide el campo de juego (sin contar las zonas de anotación)?',
   array['50 x 25 yardas','60 x 30 yardas','70 x 25 yardas','40 x 20 yardas'], 0, 'El campo mide 50 yardas de largo por 25 de ancho, más dos zonas de anotación de 10 yardas.', 'Regla 1 · Dimensiones'),
  ('¿Cuánto miden las zonas de anotación (end zones)?',
   array['5 yardas','7 yardas','10 yardas','12 yardas'], 2, 'Cada end zone mide 10 yardas de profundidad.', 'Regla 1 · Dimensiones'),
  ('¿Dónde están las zonas de "no correr" (no-running zones)?',
   array['En las 5 yardas antes de cada línea de gol','En las 10 yardas antes de cada línea de gol','En la mitad de la cancha','No existen en 5 vs 5'], 0, 'Son las 5 yardas antes de cada línea de gol.', 'Regla 2-1'),
  ('Si el ataque está dentro de la zona de "no correr" yendo hacia la end zone rival, ¿qué tiene que hacer?',
   array['Puede correr o pasar','Tiene que pasar','Tiene que entregar la pelota (handoff)','Tiene que patear'], 1, 'Dentro de esa zona, yendo hacia la end zone rival, el ataque está obligado a pasar.', 'Regla 7-1'),
  ('¿Cuál es la línea a ganar para conseguir una nueva serie de downs?',
   array['10 yardas desde donde arrancó la serie','La mitad de la cancha','La línea de 5 yardas rival','No hay primer down: se tiene una sola serie hasta anotar'], 1, 'La línea a ganar es la mitad de la cancha, y se consigue una sola vez por serie.', 'Regla 2-1 · Regla 5-1'),
  ('¿Cuántos downs tiene una serie?',
   array['3','4','5','6'], 1, 'Una serie son 4 downs consecutivos.', 'Regla 5-1'),
  ('Si el ataque no consigue avanzar en el 4.° down, ¿dónde arranca la defensa su ataque?',
   array['Donde quedó la pelota','En su propia yarda 5','En la mitad de la cancha','En su propia yarda 10'], 1, 'Tras un 4.° down fallido, la defensa pone la pelota en juego en su propia yarda 5.', 'Regla 5-1'),
  ('¿Cuánto dura un partido?',
   array['2 tiempos de 20 minutos','4 cuartos de 10 minutos','2 tiempos de 25 minutos','2 tiempos de 15 minutos'], 0, 'Son dos tiempos de 20 minutos (40 minutos en total).', 'Regla 3-2'),
  ('¿Cuántos tiempos muertos tiene cada equipo?',
   array['1 por partido','2 por tiempo','3 por tiempo','2 por partido'], 1, 'Dos tiempos muertos por tiempo, de hasta 60 segundos cada uno, y no se acumulan.', 'Regla 3-3'),
  ('¿Se pueden pasar al segundo tiempo los tiempos muertos que no se usaron en el primero?',
   array['Sí, todos','Sí, solo uno','No, no se acumulan','Solo si el partido está empatado'], 2, 'Los tiempos muertos no usados no se pasan al otro tiempo.', 'Regla 3-3'),
  ('¿Cuántos segundos tiene el ataque para poner la pelota en juego desde que el árbitro la declara lista?',
   array['15','20','25','30'], 2, 'El reloj de juego es de 25 segundos.', 'Regla 7-1'),
  ('¿Cuánto vale un touchdown?',
   array['5 puntos','6 puntos','7 puntos','3 puntos'], 1, 'El touchdown vale 6 puntos.', 'Regla 8'),
  ('Después de un touchdown, ¿cuánto vale la conversión desde la yarda 5?',
   array['1 punto','2 puntos','3 puntos','No se puede intentar desde la 5'], 0, 'Desde la yarda 5 vale 1 punto; desde la yarda 10 vale 2.', 'Regla 8'),
  ('¿Cuánto vale la conversión desde la yarda 10?',
   array['1 punto','2 puntos','3 puntos','6 puntos'], 1, 'Desde la yarda 10 vale 2 puntos.', 'Regla 8'),
  ('Si la defensa intercepta en un intento de conversión y anota, ¿cuántos puntos suma?',
   array['1','2','3','6'], 1, 'Si la defensa anota durante una conversión, suma 2 puntos.', 'Regla 8'),
  ('¿Cuánto vale un safety (durante el juego normal, no en una conversión)?',
   array['1 punto','2 puntos','3 puntos','6 puntos'], 1, 'El safety vale 2 puntos para el rival (1 si ocurre en una conversión).', 'Regla 8'),
  ('Después de un touchdown y su conversión, ¿dónde pone la pelota en juego el otro equipo?',
   array['En su yarda 5','En la mitad de la cancha','En su yarda 10','Se hace un kickoff'], 0, 'El rival arranca en su propia yarda 5. No hay patadas de salida.', 'Regla 8'),
  ('¿Puede el quarterback correr con la pelota más allá de la línea de scrimmage?',
   array['Sí, siempre','No, salvo que otro jugador haya tenido la pelota y se la haya devuelto (o la haya tocado un defensor)','Solo en 4.° down','Solo fuera de la zona de no correr'], 1, 'El QB no puede cruzar la línea corriendo, salvo que otro jugador haya tenido la pelota y se la devuelva, o que un defensor la haya tocado en el aire.', 'Regla 7-1'),
  ('¿Cuántos pases hacia adelante se pueden hacer por jugada?',
   array['Ninguno','Uno, desde detrás de la línea de scrimmage','Dos','Los que se quieran'], 1, 'Se permite un solo pase hacia adelante por down, lanzado desde detrás de la línea de scrimmage.', 'Regla 7-3'),
  ('¿Están permitidos los handoffs y los pases hacia atrás?',
   array['No, nunca','Sí, detrás de la línea de scrimmage','Sí, en cualquier parte de la cancha','Solo el QB puede recibirlos'], 1, 'Se permiten detrás de la línea de scrimmage, antes de que la pelota la cruce.', 'Regla 7-1 · 7-2'),
  ('¿Puede el center (snapper) recibir un handoff hacia adelante?',
   array['Sí','No','Solo en la conversión','Solo si es el QB'], 1, 'El snapper no puede recibir un handoff hacia adelante.', 'Regla 7-1'),
  ('¿A qué distancia de la línea de scrimmage tiene que estar un defensor en el snap para poder rushear (ir al QB) directamente?',
   array['A más de 5 yardas','A más de 7 yardas','A más de 10 yardas','Puede rushear desde cualquier lugar'], 1, 'Los defensores a más de 7 yardas en el snap pueden rushear. Los que están más cerca tienen que esperar un handoff, una finta o un pase.', 'Regla 7-1'),
  ('¿Cuántos flags lleva cada jugador en el cinturón?',
   array['1','2','3','4'], 1, 'Cada jugador lleva un cinturón con 2 flags iguales.', 'Regla 1-3'),
  ('Un corredor tapa sus flags con la mano para que no se los saquen. ¿Cómo se llama y cuál es la sanción?',
   array['Flag guarding: 5 yardas y pérdida de down','Holding: 10 yardas','Es legal','Interferencia: 10 yardas'], 0, 'Es flag guarding (proteger el flag): 5 yardas y pérdida de down.', 'Regla 9-2'),
  ('¿Puede el portador de la pelota tirarse en palomita (diving) para ganar yardas?',
   array['Sí, siempre','No, es ilegal: 5 yardas y pérdida de down','Solo para anotar','Solo dentro de la end zone'], 1, 'Tirarse (diving) y saltar (jumping) son ilegales: 5 yardas y pérdida de down.', 'Regla 9-2'),
  ('¿Es legal girar (spin) con la pelota?',
   array['Nunca','Sí, si los flags no se levantan de forma significativa','Solo el QB','Solo fuera de la zona de no correr'], 1, 'El giro es legal mientras los flags no se levanten de forma significativa.', 'Regla 2-12'),
  ('Si la pelota se cae (fumble) y toca el piso, ¿qué pasa?',
   array['La recupera quien la agarre','Se termina la jugada donde el jugador la perdió','Es pase incompleto y se repite el down','Es touchback'], 1, 'La pelota queda muerta en el lugar donde el jugador perdió la posesión.', 'Regla 7-2'),
  ('¿De cuántas yardas es la penalidad por offside?',
   array['5 yardas','10 yardas','15 yardas','Medio campo'], 0, 'El offside se sanciona con 5 yardas.', 'Regla 7-1'),
  ('¿De cuánto es la penalidad por interferencia de pase de la defensa?',
   array['5 yardas','10 yardas y primer down automático','15 yardas','Se repite el down'], 1, 'Interferencia de pase de la defensa: 10 yardas y primer down automático.', 'Regla 7-3'),
  ('Una conducta antideportiva se sanciona con…',
   array['5 yardas','10 yardas','15 yardas','Solo una advertencia'], 1, 'Los actos antideportivos se sancionan con 10 yardas.', 'Regla 9-2'),
  ('En el alargue, ¿desde dónde arranca cada equipo su serie?',
   array['Desde su yarda 5','Desde la mitad de la cancha','Desde la yarda 10 rival','Se define con una sola conversión'], 1, 'En el tiempo extra, cada equipo tiene una serie desde la mitad de la cancha.', 'Regla 3-2'),
  ('¿Qué pasa con el reloj cuando la diferencia de puntos llega a 30 o más?',
   array['Se termina el partido','El reloj corre y solo se detiene como fuera de los últimos 2 minutos','Se juega a muerte súbita','No pasa nada'], 1, 'Con 30 o más de diferencia, el reloj sigue corriendo como si no fueran los últimos 2 minutos.', 'Regla 3-2')
) as v(question, options, answer, explanation, rule_ref)
where not exists (select 1 from public.rules_questions);

commit;
