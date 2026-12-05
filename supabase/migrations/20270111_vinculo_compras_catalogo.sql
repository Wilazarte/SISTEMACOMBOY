-- =====================================================================
-- VINCULAR COMPRAS DE FINANZAS CON EL CATÁLOGO MAESTRO (pedido de Williams 2026-12-05)
--
-- El costo de producción toma el precio de compra de Finanzas. Hasta hoy solo miraba las OC (tipo 'orden').
-- Ahora mira también las compras directas (tipo 'compra_directa') y los gastos con factura (tipo 'factura'),
-- y prefiere la línea ligada al catálogo (productoId) antes que la coincidencia por nombre.
--
--   pc_precio_compra(nombre, producto_id)   precio de compra SIN IGV de la compra más reciente
--   pc_compras_sin_vincular()               líneas de compras que NO tienen productoId y cuyo nombre no coincide
--                                           con el catálogo maestro: para revisar qué falta vincular
--   pc_precios_compra_catalogo()            precio de compra de referencia por producto del catálogo (sin IGV),
--                                           separado de los precios de VENTA (precios_venta)
--
-- Solo lee compras y productos_maestro. No modifica ningún documento.
-- Correr DESPUÉS de 20270107_costo_precio_compra.sql. Es idempotente.
-- =====================================================================

begin;

drop function if exists public.pc_precio_compra(text);

create or replace function public.pc_precio_compra(p_nombre text, p_producto_id text default null) returns numeric
language plpgsql stable security definer set search_path = public as $$
declare r numeric;
begin
  if (p_nombre is null or trim(p_nombre) = '') and p_producto_id is null then return null; end if;
  if to_regclass('public.compras') is null then return null; end if;
  select case when (x.data ->> 'preciosConIgv') = 'true' and coalesce(nullif(x.data ->> 'igv', '')::numeric, 0) > 0
              then round(it.precio / 1.18, 4) else it.precio end
    into r
    from public.compras x
    cross join lateral (select nullif(i ->> 'precioUnit', '')::numeric as precio, i ->> 'nombre' as nom,
                               nullif(i ->> 'productoId', '') as pid
                          from jsonb_array_elements(coalesce(x.data -> 'items', '[]'::jsonb)) i) it
   where x.tipo in ('orden', 'factura', 'compra_directa')
     and coalesce(it.precio, 0) > 0
     and ((p_producto_id is not null and it.pid = p_producto_id)
          or (p_nombre is not null and upper(trim(it.nom)) = upper(trim(p_nombre))))
   order by (it.pid is not null and it.pid = p_producto_id) desc,
            (x.data ->> 'fecha') desc nulls last
   limit 1;
  return r;
end $$;

-- Picker de Almacén (pc_stock / pc_catalogo_stock) siguen llamando con el nombre: funciona igual.

create or replace function public.pc_compras_sin_vincular() returns setof jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.pc_yo() ->> 'perfil' in ('SOPORTE', 'FINANZAS', 'LOGISTICA', 'GERENCIA')) then
    raise exception 'Sin acceso.' using errcode = '42501';
  end if;
  return query
    select jsonb_build_object('nombre', min(it.nom), 'veces', count(*), 'ultimo_documento', max(x.data ->> 'numero'),
                              'tipo', max(x.tipo), 'ultima_fecha', max(x.data ->> 'fecha'))
      from public.compras x
     cross join lateral (select i ->> 'nombre' as nom, nullif(i ->> 'productoId', '') as pid
                           from jsonb_array_elements(coalesce(x.data -> 'items', '[]'::jsonb)) i) it
     where x.tipo in ('factura', 'compra_directa', 'orden')
       and it.pid is null
       and nullif(trim(coalesce(it.nom, '')), '') is not null
       and not exists (select 1 from public.productos_maestro pm where upper(trim(pm.nombre_normalizado)) = upper(trim(it.nom)))
     group by upper(trim(it.nom))
     order by count(*) desc, min(it.nom);
end $$;

create or replace function public.pc_precios_compra_catalogo() returns setof jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.pc_yo() ->> 'perfil' in ('SOPORTE', 'FINANZAS', 'LOGISTICA', 'GERENCIA', 'PRODUCCION')) then
    raise exception 'Sin acceso.' using errcode = '42501';
  end if;
  return query
    select jsonb_build_object('producto_id', pm.id, 'sku', pm.sku, 'nombre', pm.nombre_normalizado,
                              'precio_compra_sin_igv', public.pc_precio_compra(pm.nombre_normalizado, pm.id::text))
      from public.productos_maestro pm
     order by pm.nombre_normalizado;
end $$;

revoke execute on function public.pc_precio_compra(text, text) from public, anon, authenticated;
revoke execute on function public.pc_compras_sin_vincular() from public, anon;
revoke execute on function public.pc_precios_compra_catalogo() from public, anon;
grant execute on function public.pc_compras_sin_vincular() to authenticated;
grant execute on function public.pc_precios_compra_catalogo() to authenticated;

commit;
