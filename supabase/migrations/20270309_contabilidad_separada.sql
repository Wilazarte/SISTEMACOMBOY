-- =====================================================================
-- 20270309: Tesorería, Contabilidad y Planilla separadas (Williams 2026-12-30)
--
-- Correr en Supabase > SQL Editor ANTES de asignar "Contabilidad" en Soporte > Usuarios y accesos.
-- Se puede correr más de una vez. No borra ni cambia datos: solo actualiza 4 funciones.
-- Requiere 20270120_multi_modulo.sql y 20270308_avisos_modulos_adicionales.sql.
--
-- Contabilidad como módulo PRINCIPAL usa el rol "tesoreria" con modulo_asignado = CONTABILIDAD (mismas políticas que ya
-- existen). Como módulo ADICIONAL se guarda "contabilidad" en perfiles.roles_extra, y aquí se le da la misma lectura y
-- escritura en la base que a Tesorería. Qué pantallas abre cada área lo decide el ERP (lib/permisosPlanta.ts).
-- =====================================================================

begin;

-- 1. Guardia de roles_extra: acepta "contabilidad", y conserva "tesoreria" como adicional de quien tiene Contabilidad
--    de principal (las dos comparten rol en la base).
create or replace function public.perfiles_roles_extra_guardia() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(new.roles_extra, '{}') is distinct from coalesce(old.roles_extra, '{}')
     and coalesce(auth.role(), '') <> 'service_role'
     and coalesce(public.mi_rol(), '') not in ('creador', 'soporte')
     and auth.uid() is not null then
    raise exception 'Solo SOPORTE puede asignar módulos adicionales.';
  end if;
  -- creador / soporte / admin / gerencia / sucursal nunca van como extra
  new.roles_extra := array(select distinct r from unnest(coalesce(new.roles_extra, '{}')) r
                           where r in ('ventas', 'logistica', 'produccion', 'tesoreria', 'contabilidad', 'almacen', 'planilla')
                             and (r <> new.rol or (r = 'tesoreria' and upper(coalesce(new.modulo_asignado, '')) = 'CONTABILIDAD')));
  return new;
end $$;

-- 2. Roles del usuario: Contabilidad adicional equivale a "tesoreria" para las políticas de la base
create or replace function public.mis_roles() returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select array[p.rol] || coalesce(p.roles_extra, '{}')
            || case when 'contabilidad' = any (coalesce(p.roles_extra, '{}')) then array['tesoreria'] else '{}'::text[] end
       from public.perfiles p where p.id = auth.uid() limit 1),
    array['sin_rol']);
$$;
revoke execute on function public.mis_roles() from public, anon;
grant execute on function public.mis_roles() to authenticated, service_role;

-- 3. Puente entre módulos y registros (cierre mensual, calendario tributario, presupuesto…): Contabilidad es FINANZAS
create or replace function public.puente_mis_modulos() returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct m) filter (where m is not null), '{}') from (
    select public.puente_mi_modulo() as m
    union all
    select case r when 'ventas' then 'COMERCIAL' when 'logistica' then 'LOGISTICA' when 'almacen' then 'LOGISTICA'
                  when 'produccion' then 'PRODUCCION' when 'tesoreria' then 'FINANZAS' when 'contabilidad' then 'FINANZAS'
                  when 'planilla' then 'FINANZAS' end
      from public.perfiles p, unnest(coalesce(p.roles_extra, '{}')) r where p.id = auth.uid()
  ) x;
$$;
revoke execute on function public.puente_mis_modulos() from public, anon;
grant execute on function public.puente_mis_modulos() to authenticated;

-- 4. Avisos del módulo principal y de los adicionales
create or replace function public.mis_modulos_notif() returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct m) filter (where m is not null), '{}') from (
    select public.mi_modulo_notif() as m
    union all
    select case r when 'logistica' then 'LOGISTICA' when 'produccion' then 'PRODUCCION' when 'almacen' then 'ALMACEN'
                  when 'tesoreria' then 'FINANZAS' when 'finanzas' then 'FINANZAS' when 'contabilidad' then 'FINANZAS'
                  when 'planilla' then 'FINANZAS' when 'ventas' then 'VENTAS' end
      from public.perfiles p, unnest(coalesce(p.roles_extra, '{}')) r
     where p.id = auth.uid()
  ) x;
$$;
revoke execute on function public.mis_modulos_notif() from public, anon;
grant execute on function public.mis_modulos_notif() to authenticated, service_role;

commit;

select 'OK 20270309: Contabilidad separada de Tesorería' as resultado;
