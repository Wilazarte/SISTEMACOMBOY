-- =====================================================================
-- 20270124 · Crear productos según permisos (Williams 2026-12-07)
-- Quien tiene permiso de EDICIÓN en el submódulo "Catálogo de productos" (Soporte › Usuarios y accesos,
-- perfiles.permisos_submodulos) crea el producto al instante. Creador / admin también.
-- Los demás usuarios con acceso mandan "Solicitar nuevo producto", y lo aprueba alguien con permiso
-- (pantalla Logística › Solicitudes de productos, aviso en la campana).
--
-- Se cambia SOLO la función es_admin_productos(): la usan las políticas RLS de productos_maestro /
-- productos_alias / productos_solicitudes, crear_producto_maestro(), aprobar_solicitud_producto() y
-- unificar_productos(). Así la regla queda igual en la base y en la app (lib/productos-modelos.ts).
-- No borra ni modifica datos. Se puede correr varias veces.
-- =====================================================================

create or replace function public.es_admin_productos() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.perfiles p
    where p.id = auth.uid()
      and not coalesce(p.solo_lectura, false)
      and (
        p.rol in ('creador', 'admin')
        or exists (
          select 1
          from jsonb_each(coalesce(p.permisos_submodulos, '{}'::jsonb)) as m(modulo, slugs)
          where jsonb_typeof(m.slugs) = 'object'
            and m.slugs ->> 'catalogo-productos' = 'edicion'
        )
      )
  )
$$;

comment on function public.es_admin_productos() is
  'Puede crear, aprobar y unificar productos: creador/admin o permiso de edición en Catálogo de productos (20270124).';
