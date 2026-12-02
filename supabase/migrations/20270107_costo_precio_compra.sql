-- Costo de producción: si Almacén no tiene costo del artículo (costoUnit = 0, p. ej. stock importado o
-- ingresado sin precio), usar el precio de compra declarado en la última OC que lo incluye (Compras/Finanzas).
-- Sin IGV, igual que el costo de Almacén (OC con precios con IGV: se divide entre 1.18).
-- Williams 2026-12-02. Correr después de 20261204_costo_produccion.sql y 20261205_costo_por_modelo.sql.

create or replace function public.pc_precio_compra(p_nombre text) returns numeric language plpgsql stable security definer set search_path = public as $$
declare r numeric;
begin
  if p_nombre is null or trim(p_nombre) = '' or to_regclass('public.compras') is null then return null; end if;
  select case when (x.data ->> 'preciosConIgv') = 'true' and coalesce(nullif(x.data ->> 'igv', '')::numeric, 0) > 0
              then round(it.precio / 1.18, 4) else it.precio end
    into r
    from public.compras x
    cross join lateral (select nullif(i ->> 'precioUnit', '')::numeric as precio, i ->> 'nombre' as nom
                          from jsonb_array_elements(coalesce(x.data -> 'items', '[]'::jsonb)) i) it
   where x.tipo = 'orden' and upper(trim(it.nom)) = upper(trim(p_nombre)) and coalesce(it.precio, 0) > 0
   order by x.data ->> 'fecha' desc nulls last
   limit 1;
  return r;
end $$;

-- pc_stock: el costo de Almacén (costoUnit) pasa a ser el precio de compra cuando Almacén no lo tiene.
create or replace function public.pc_stock(p_stock_id text) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if p_stock_id is null or to_regclass('public.almacen') is null then return null; end if;
  select a.data || jsonb_build_object('id', a.id) into r from public.almacen a where a.tipo = 'stock' and (a.id = p_stock_id or a.data ->> 'id' = p_stock_id) limit 1;
  if r is not null and coalesce(nullif(r ->> 'costoUnit', '')::numeric, 0) = 0 then
    r := r || jsonb_build_object('costoUnit', coalesce(public.pc_precio_compra(r ->> 'nombre'), 0));
  end if;
  return r;
end $$;

-- Picker de materiales: mismo criterio.
create or replace function public.pc_catalogo_stock(p_q text default '') returns setof jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.pc_puede_leer() or to_regclass('public.almacen') is null then return; end if;
  return query
    select jsonb_build_object('id', a.id, 'nombre', a.data ->> 'nombre', 'unidad', a.data ->> 'unidad', 'sede', a.data ->> 'sede',
                              'sku', a.data ->> 'sku', 'cantidad', coalesce(nullif(a.data ->> 'cantidad', '')::numeric, 0),
                              'costo', case when coalesce(nullif(a.data ->> 'costoUnit', '')::numeric, 0) > 0
                                            then nullif(a.data ->> 'costoUnit', '')::numeric
                                            else coalesce(public.pc_precio_compra(a.data ->> 'nombre'), 0) end)
      from public.almacen a
     where a.tipo = 'stock' and (coalesce(p_q, '') = '' or (a.data ->> 'nombre') ilike '%' || p_q || '%' or (a.data ->> 'sku') ilike '%' || p_q || '%')
     order by a.data ->> 'nombre' limit 400;
end $$;

revoke execute on function public.pc_precio_compra(text) from public, anon, authenticated;
