-- =====================================================================
-- Avisos de la campana: solo los del MÓDULO PRINCIPAL de cada usuario (Williams, 2026-12-07:
-- "si un usuario tiene acceso a más de un módulo pero está como principal Finanzas, que solo le aparezcan
--  las notificaciones de Finanzas").
--
-- Cambia solo public.mis_modulos_notif() (SQL 20270121): antes sumaba los módulos adicionales (roles_extra),
-- ahora devuelve únicamente el módulo principal (perfiles.modulo_asignado o su rol). Con eso:
--   * la campana y el INICIO muestran solo los avisos del módulo principal;
--   * SOPORTE sigue viendo todos;
--   * el registro de quién abrió cada aviso (notificaciones_aperturas, audit_log) sigue igual;
--   * los módulos adicionales se siguen pudiendo abrir y usar (eso lo dan los permisos de 20270120, no los avisos).
-- No borra ni cambia ningún aviso. Requiere 20270121_avisos_modulo_aperturas.sql. Re-ejecutable.
-- =====================================================================

do $$
begin
  if to_regprocedure('public.mis_modulos_notif()') is null then
    raise exception 'Primero corra supabase/migrations/20270121_avisos_modulo_aperturas.sql';
  end if;
end $$;

create or replace function public.mis_modulos_notif() returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_remove(array[public.mi_modulo_notif()], null), '{}');
$$;
revoke execute on function public.mis_modulos_notif() from public, anon;
grant execute on function public.mis_modulos_notif() to authenticated, service_role;

-- Verificación (como el usuario conectado): select public.mis_modulos_notif();
select 'OK 20270122: cada usuario ve solo los avisos de su módulo principal' as resultado;
