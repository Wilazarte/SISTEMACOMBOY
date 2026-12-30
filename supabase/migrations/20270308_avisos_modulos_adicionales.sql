-- =====================================================================
-- Avisos de TODOS los módulos del usuario (decisión de Williams 2026-12-30).
-- Vuelve a incluir los módulos adicionales (perfiles.roles_extra) en mis_modulos_notif(), como en 20270121.
-- 20270122 los había quitado: la campana solo mostraba el módulo principal. Ahora solicitudes de pago,
-- avisos de Tesorería (FINANZAS), Almacén y Logística llegan a quien tenga ese módulo como adicional.
-- No borra ni cambia ningún aviso. Re-ejecutable. Requiere 20270121 y 20270122.
-- =====================================================================

create or replace function public.mis_modulos_notif() returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct m) filter (where m is not null), '{}') from (
    select public.mi_modulo_notif() as m
    union all
    select case r when 'logistica' then 'LOGISTICA' when 'produccion' then 'PRODUCCION' when 'almacen' then 'ALMACEN'
                  when 'tesoreria' then 'FINANZAS' when 'finanzas' then 'FINANZAS' when 'planilla' then 'FINANZAS'
                  when 'ventas' then 'VENTAS' end
      from public.perfiles p, unnest(coalesce(p.roles_extra, '{}')) r
     where p.id = auth.uid()
  ) x;
$$;
revoke execute on function public.mis_modulos_notif() from public, anon;
grant execute on function public.mis_modulos_notif() to authenticated, service_role;

-- Verificación (como el usuario conectado, p. ej. Lizeth): select public.mis_modulos_notif();
select 'OK 20270308: avisos de módulo principal y adicionales' as resultado;
