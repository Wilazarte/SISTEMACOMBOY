-- =====================================================================
-- TABLA GENERAL DE PRECIOS DE COMPRA (pedido de Williams 2026-12-06)
--
-- Una fila por producto comprado, por compra: cantidad, fecha, precio unitario y total.
-- Se llena sola desde todas las compras (OC, gastos con factura/boleta/DJ y compras directas):
-- un trigger sobre public.compras vuelve a armar las filas de cada documento al guardarlo o borrarlo.
--
--   precio_unit y total van SIN IGV (igual que pc_precios_compra_catalogo de 20270111):
--   si el documento tiene precios con IGV (preciosConIgv) se divide entre 1.18.
--   Las compras anteriores al dato preciosConIgv se toman tal como están guardadas.
--
-- Para consultar:  select * from public.precios_compra_historial where nombre ilike '%ZAPATA%' order by fecha desc;
--                  select * from public.precios_compra_ultimo;  -- último precio por producto
--
-- No modifica compras, cajas ni asientos. Es idempotente.
-- Correr DESPUÉS de 20270111_vinculo_compras_catalogo.sql y 20270113_catalogo_articulos_compras.sql.
-- =====================================================================

begin;

create table if not exists public.precios_compra_historial (
  id            bigserial primary key,
  compra_tipo   text not null,            -- orden | factura | compra_directa (compras.tipo)
  compra_id     text not null,            -- compras.id
  linea         int  not null,            -- posición de la línea dentro del documento
  fecha         date,                     -- fecha de la compra
  numero        text,                     -- N° de OC / comprobante / compra
  proveedor     text,
  producto_id   text,                     -- productos_maestro.id si la línea está vinculada al catálogo
  nombre        text not null,
  unidad        text,
  cantidad      numeric(14,4) not null default 0,
  precio_unit   numeric(14,4) not null default 0,  -- sin IGV
  total         numeric(14,2) not null default 0,  -- cantidad × precio_unit, sin IGV
  moneda        text not null default 'PEN',
  actualizado   timestamptz not null default now(),
  unique (compra_tipo, compra_id, linea)
);

create index if not exists precios_compra_historial_nombre_idx on public.precios_compra_historial (upper(nombre));
create index if not exists precios_compra_historial_producto_idx on public.precios_compra_historial (producto_id, fecha desc);
create index if not exists precios_compra_historial_fecha_idx on public.precios_compra_historial (fecha desc);

alter table public.precios_compra_historial enable row level security;

-- Lectura: los mismos perfiles que ven el costo de producción. Nadie escribe directo: lo hace el trigger.
drop policy if exists precios_compra_historial_leer on public.precios_compra_historial;
create policy precios_compra_historial_leer on public.precios_compra_historial
  for select to authenticated using (public.pc_puede_leer());

-- 1. Arma las filas de UN documento (borra las anteriores y vuelve a insertar) ----------------------
create or replace function public.sync_precios_compra(p_tipo text, p_id text) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from public.precios_compra_historial where compra_tipo = p_tipo and compra_id = p_id;
  if p_tipo not in ('orden', 'factura', 'compra_directa') then return; end if;

  insert into public.precios_compra_historial
    (compra_tipo, compra_id, linea, fecha, numero, proveedor, producto_id, nombre, unidad, cantidad, precio_unit, total, moneda, actualizado)
  select p_tipo, p_id, it.ord::int,
         nullif(x.data ->> 'fecha', '')::date,
         coalesce(nullif(x.data ->> 'numero', ''), nullif(x.data ->> 'ordenCompraNumero', '')),
         x.data ->> 'proveedor',
         nullif(it.item ->> 'productoId', ''),
         coalesce(trim(it.item ->> 'nombre'), ''),
         it.item ->> 'unidad',
         coalesce(nullif(it.item ->> 'cantidad', '')::numeric, 0),
         pu.precio,
         round(coalesce(nullif(it.item ->> 'cantidad', '')::numeric, 0) * pu.precio, 2),
         coalesce(nullif(x.data ->> 'moneda', ''), 'PEN'),
         now()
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
  on conflict (compra_tipo, compra_id, linea) do update set
    fecha = excluded.fecha, numero = excluded.numero, proveedor = excluded.proveedor, producto_id = excluded.producto_id,
    nombre = excluded.nombre, unidad = excluded.unidad, cantidad = excluded.cantidad, precio_unit = excluded.precio_unit,
    total = excluded.total, moneda = excluded.moneda, actualizado = now();
end $$;

-- 2. Trigger: cada vez que cambia un documento de compras ------------------------------------------
create or replace function public.trg_sync_precios_compra() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    perform public.sync_precios_compra(old.tipo, old.id);
    return old;
  end if;
  perform public.sync_precios_compra(new.tipo, new.id);
  return new;
end $$;

drop trigger if exists compras_sync_precios_compra on public.compras;
create trigger compras_sync_precios_compra
  after insert or update of data or delete on public.compras
  for each row execute function public.trg_sync_precios_compra();

-- 3. Último precio de compra por producto (para ver el precio vigente) -------------------------------
create or replace view public.precios_compra_ultimo as
select distinct on (coalesce(producto_id, upper(nombre)))
       producto_id, nombre, unidad, fecha, numero, proveedor, cantidad, precio_unit, total, moneda
  from public.precios_compra_historial
 order by coalesce(producto_id, upper(nombre)), fecha desc nulls last, compra_id desc, linea;

-- 4. Carga inicial con todas las compras que ya existen ------------------------------------------
do $$
declare r record;
begin
  for r in select tipo, id from public.compras where tipo in ('orden', 'factura', 'compra_directa') loop
    perform public.sync_precios_compra(r.tipo, r.id);
  end loop;
end $$;

commit;
