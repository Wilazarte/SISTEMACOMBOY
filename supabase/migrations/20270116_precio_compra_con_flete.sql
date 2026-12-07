-- =====================================================================
-- PRECIO DE COMPRA CON FLETE PARA COMERCIAL (pedido de Williams 2026-12-07)
--
-- "Área comercial debe tener acceso a precios de compra de cada producto; ese precio debe estar incluido con su
-- flete de transporte." El flete sale de la guía de transporte que Logística registra en cada compra de fuera de
-- Arequipa (Logística › Seguimiento › Guías de transporte; se guarda en compras.data -> 'transporte').
--
--   flete_unit    = costo del envío SIN IGV, repartido entre las líneas según su valor, dividido entre la cantidad
--   costo_puesto  = precio_unit (sin IGV) + flete_unit  →  costo del producto puesto en Arequipa
--
-- AMPLÍA la tabla precios_compra_historial de 20270114 (PR #177): agrega 2 columnas, vuelve a definir
-- sync_precios_compra() con el flete y la vista precios_compra_ultimo con las columnas nuevas al final.
-- Comercial lee con la función precios_compra_comercial() (solo producto, fecha y costos: sin proveedor ni pagos).
--
-- No modifica compras, cajas ni asientos. Es idempotente.
-- Correr DESPUÉS de 20270114_precios_compra_historial.sql.
-- =====================================================================

begin;

do $$
begin
  if to_regclass('public.precios_compra_historial') is null then
    raise exception 'Falta correr primero 20270114_precios_compra_historial.sql';
  end if;
end $$;

alter table public.precios_compra_historial
  add column if not exists flete_unit   numeric(14,4) not null default 0,   -- sin IGV
  add column if not exists costo_puesto numeric(14,4) not null default 0;   -- precio_unit + flete_unit, sin IGV

-- 1. Arma las filas de UN documento, ahora con el flete prorrateado ---------------------------------------
create or replace function public.sync_precios_compra(p_tipo text, p_id text) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from public.precios_compra_historial where compra_tipo = p_tipo and compra_id = p_id;
  if p_tipo not in ('orden', 'factura', 'compra_directa') then return; end if;

  insert into public.precios_compra_historial
    (compra_tipo, compra_id, linea, fecha, numero, proveedor, producto_id, nombre, unidad, cantidad, precio_unit, total, moneda,
     flete_unit, costo_puesto, actualizado)
  select l.tipo, l.id, l.ord::int, l.fecha, l.numero, l.proveedor, l.producto_id, l.nombre, l.unidad, l.cantidad, l.precio,
         round(l.cantidad * l.precio, 2), l.moneda,
         fl.unit, l.precio + fl.unit, now()
    from (
      select p_tipo as tipo, p_id as id, it.ord,
             nullif(x.data ->> 'fecha', '')::date as fecha,
             coalesce(nullif(x.data ->> 'numero', ''), nullif(x.data ->> 'ordenCompraNumero', '')) as numero,
             x.data ->> 'proveedor' as proveedor,
             nullif(it.item ->> 'productoId', '') as producto_id,
             coalesce(trim(it.item ->> 'nombre'), '') as nombre,
             it.item ->> 'unidad' as unidad,
             coalesce(nullif(it.item ->> 'cantidad', '')::numeric, 0) as cantidad,
             pu.precio,
             coalesce(nullif(x.data ->> 'moneda', ''), 'PEN') as moneda,
             -- Flete del documento sin IGV (la guía guarda el costo pagado y si incluye IGV)
             case when (x.data -> 'transporte' ->> 'conIgv') = 'false'
                  then coalesce(nullif(x.data -> 'transporte' ->> 'costo', '')::numeric, 0)
                  else round(coalesce(nullif(x.data -> 'transporte' ->> 'costo', '')::numeric, 0) / 1.18, 4) end as flete_doc,
             coalesce(nullif(it.item ->> 'cantidad', '')::numeric, 0) * pu.precio as valor_linea,
             sum(coalesce(nullif(it.item ->> 'cantidad', '')::numeric, 0) * pu.precio) over () as valor_doc
        from public.compras x
        cross join lateral jsonb_array_elements(coalesce(x.data -> 'items', '[]'::jsonb)) with ordinality as it(item, ord)
        cross join lateral (
          select case when (x.data ->> 'preciosConIgv') = 'true' and coalesce(nullif(x.data ->> 'igv', '')::numeric, 0) > 0
                      then round(coalesce(nullif(it.item ->> 'precioUnit', '')::numeric, 0) / 1.18, 4)
                      else round(coalesce(nullif(it.item ->> 'precioUnit', '')::numeric, 0), 4) end as precio
        ) pu
       where x.tipo = p_tipo and x.id = p_id
         and coalesce(x.data ->> 'tipo', '') <> 'DECLARACION_JURADA'
         and trim(coalesce(it.item ->> 'nombre', '')) <> ''
    ) l
    cross join lateral (
      select case when l.flete_doc > 0 and l.valor_doc > 0 and l.cantidad > 0
                  then round(l.flete_doc * (l.valor_linea / l.valor_doc) / l.cantidad, 4)
                  else 0 end as unit
    ) fl
  on conflict (compra_tipo, compra_id, linea) do update set
    fecha = excluded.fecha, numero = excluded.numero, proveedor = excluded.proveedor, producto_id = excluded.producto_id,
    nombre = excluded.nombre, unidad = excluded.unidad, cantidad = excluded.cantidad, precio_unit = excluded.precio_unit,
    total = excluded.total, moneda = excluded.moneda, flete_unit = excluded.flete_unit, costo_puesto = excluded.costo_puesto,
    actualizado = now();
end $$;

-- 2. Último precio por producto, con el flete (columnas nuevas al final para no romper la vista anterior) -----
create or replace view public.precios_compra_ultimo as
select distinct on (coalesce(producto_id, upper(nombre)))
       producto_id, nombre, unidad, fecha, numero, proveedor, cantidad, precio_unit, total, moneda, flete_unit, costo_puesto
  from public.precios_compra_historial
 order by coalesce(producto_id, upper(nombre)), fecha desc nulls last, compra_id desc, linea;
-- La vista respeta el RLS de la tabla (sin esto, cualquier usuario conectado la leería entera)
alter view public.precios_compra_ultimo set (security_invoker = true);

-- 3. Lectura para Comercial: solo producto, fecha y costos (sin proveedor, N° de compra ni pagos) ------------
create or replace function public.precios_compra_comercial()
returns table (producto_id text, nombre text, unidad text, fecha date, precio_unit numeric, flete_unit numeric,
               costo_puesto numeric, costo_puesto_igv numeric, compras int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (
    select 1 from public.perfiles p
     where p.id = auth.uid()
       and (p.es_admin or p.rol in ('creador', 'soporte', 'ventas', 'logistica', 'gerencia')
            or upper(coalesce(p.modulo_asignado, '')) in ('VENTAS', 'COMERCIAL', 'LOGISTICA'))
  ) then
    raise exception 'Solo Comercial, Logística, Gerencia y Soporte ven los precios de compra.';
  end if;
  return query
    select u.producto_id, u.nombre, u.unidad, u.fecha, u.precio_unit, u.flete_unit, u.costo_puesto,
           round(u.costo_puesto * 1.18, 2), c.n::int
      from (
        select distinct on (coalesce(h.producto_id, upper(h.nombre))) h.*
          from public.precios_compra_historial h
         order by coalesce(h.producto_id, upper(h.nombre)), h.fecha desc nulls last, h.compra_id desc, h.linea
      ) u
      join lateral (
        select count(*) as n from public.precios_compra_historial h2
         where coalesce(h2.producto_id, upper(h2.nombre)) = coalesce(u.producto_id, upper(u.nombre))
      ) c on true
     order by u.nombre;
end $$;
revoke execute on function public.precios_compra_comercial() from public, anon;
grant execute on function public.precios_compra_comercial() to authenticated;

-- 4. Recalcula todas las compras ya cargadas con el flete (no cambia las compras: solo esta tabla de consulta) --
do $$
declare r record;
begin
  for r in select tipo, id from public.compras where tipo in ('orden', 'factura', 'compra_directa') loop
    perform public.sync_precios_compra(r.tipo, r.id);
  end loop;
end $$;

commit;

-- Revisar:
-- select nombre, fecha, precio_unit, flete_unit, costo_puesto from public.precios_compra_ultimo where flete_unit > 0;
-- select * from public.precios_compra_comercial() limit 20;
