-- =====================================================================
-- FlagTrainer · Migración 008: seguridad y limpieza (auditoría)
-- Correr completo en Supabase → SQL Editor.
--
--   1. Plantillas: nadie puede crear una plantilla ya "aprobada" u "oficial";
--      el admin (y el autor, mientras esté pendiente) puede borrarla.
--   2. Logos y fotos: solo usuarios con cuenta suben, solo imágenes y con
--      tamaño máximo; cada uno sube logos con su propio nombre de archivo.
--   3. Se retira el link viejo con PIN (/t/...): funciones y columna pin.
--   4. Asistencia: no puede haber dos marcas para el mismo jugador y entrenamiento.
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- 1. Plantillas
-- ---------------------------------------------------------------------
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from user_roles where user_id = auth.uid() and role = 'admin')
$$;

drop policy if exists "Insert own templates" on public.templates;
drop policy if exists templates_insert on public.templates;
create policy templates_insert on public.templates for insert
  with check (
    public.is_admin()
    or (coach_id = auth.uid() and coalesce(status, 'pending') = 'pending' and coalesce(is_official, false) = false)
  );

drop policy if exists templates_delete on public.templates;
create policy templates_delete on public.templates for delete
  using (public.is_admin() or (coach_id = auth.uid() and status = 'pending'));

-- ---------------------------------------------------------------------
-- 2. Archivos (logos de equipos y fotos de novedades)
-- ---------------------------------------------------------------------
drop policy if exists "insert 1peuqw_0" on storage.objects;
drop policy if exists logos_insert on storage.objects;
create policy logos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'logos' and name like auth.uid()::text || '-%');

-- Solo imágenes comunes (sin SVG, que puede llevar código) y con tamaño máximo
do $$
begin
  update storage.buckets
     set allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp', 'image/gif'],
         file_size_limit = 5 * 1024 * 1024
   where id = 'logos';
  update storage.buckets
     set allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/heic'],
         file_size_limit = 8 * 1024 * 1024
   where id = 'posts';
exception when undefined_column then
  raise notice 'Esta versión de Supabase no tiene límites por bucket; se saltea.';
end $$;

-- ---------------------------------------------------------------------
-- 3. Retirar el link viejo con PIN
-- ---------------------------------------------------------------------
drop function if exists public.get_team_by_token(text);
drop function if exists public.list_rsvps_by_token(text);
drop function if exists public.login_player_by_token(text, text, text);
drop function if exists public.rsvp_by_token(text, uuid, text, text);
drop function if exists public.rsvp_by_token(text, uuid, text);
drop function if exists public.get_player_history_by_token(text, uuid, text);
alter table public.players drop column if exists pin;

-- ---------------------------------------------------------------------
-- 4. Asistencia sin duplicados (primero limpiamos los que ya existan)
-- ---------------------------------------------------------------------
delete from public.attendance a
 using public.attendance b
 where a.training_id = b.training_id
   and a.player_id = b.player_id
   and a.ctid < b.ctid;

create unique index if not exists attendance_training_player_key
  on public.attendance (training_id, player_id);

commit;
