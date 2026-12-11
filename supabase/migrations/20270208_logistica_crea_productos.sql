-- =====================================================================
-- 20270208 · Logística crea productos sin solicitud (Williams 2026-12-11)
-- Todo usuario de Logística (rol principal 'logistica', modulo_asignado LOGISTICA o 'logistica' en
-- roles_extra) crea productos al instante: ya no manda "Solicitar nuevo producto" a administración.
-- Se mantiene lo de 20270124 (creador/admin o edición en Catálogo de productos). Solo lectura no crea.
-- Misma regla en la app: lib/productos-modelos.ts → puedeCrearProductos().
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
        p.rol in ('creador', 'admin', 'logistica')
        or upper(coalesce(p.modulo_asignado, '')) = 'LOGISTICA'
        or 'logistica' = any(coalesce(p.roles_extra, '{}'::text[]))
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
  'Puede crear, aprobar y unificar productos: creador/admin, usuarios de Logística o edición en Catálogo de productos (20270208).';
