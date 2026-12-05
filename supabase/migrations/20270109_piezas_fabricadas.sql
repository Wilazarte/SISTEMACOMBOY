-- =====================================================================
-- PIEZAS FABRICADAS PROPIAS (Williams 2026-12-05)
-- "Esa categoría de productos es para las piezas que fabricamos (tanque de agua, catalizador, etc.).
--  Deben ir a Costos de fabricación para calcular su costo, y ese costo sirve para estimar el precio de
--  los equipos. Estas piezas NO son comerciales: no aparecen en Precios de venta ni en Ventas."
--
-- Correr DESPUÉS de 20261203_categorias_productos.sql, 20261205_costo_por_modelo.sql,
-- 20270107_costo_precio_compra.sql. Idempotente (se puede correr varias veces).
-- No toca stock, kardex ni Tesorería. Solo:
--   * crea la categoría "Piezas de fabricación propia" en la lista de categorías (si la tabla existe);
--   * production_orders.origen admite 'PIEZA' (orden_produccion_id = nombre normalizado del producto);
--   * una hoja ABIERTA por pieza; empieza vacía como la hoja por modelo;
--   * la hoja APROBADA de la pieza da su costo unitario (pc_costo_pieza), y ese costo aparece en el
--     picker de materiales de los equipos como "PIEZA:<NOMBRE>" (pc_catalogo_stock / pc_stock).
--     Igual que Almacén, si el costo cambia se sincroniza con pc_sincronizar.
-- =====================================================================

-- 1. Categoría en la lista (sin palabras clave: nunca se sugiere sola por el nombre)
do $$
begin
  if to_regclass('public.productos_categorias') is not null then
    insert into public.productos_categorias (nombre, descripcion, palabras, orden, activo, clave)
    values ('Piezas de fabricación propia', 'Piezas que fabricamos para usar en los equipos (no son comerciales): costo en Costos de fabricación', '{}', 250, true, 'PIEZAS_PROPIAS')
    on conflict do nothing;
  end if;
end $$;

-- 2. Origen PIEZA en la hoja de costo
alter table public.production_orders drop constraint if exists production_orders_origen_check;
alter table public.production_orders add constraint production_orders_origen_check check (origen in ('OP', 'LOTE', 'MODELO', 'PIEZA'));

drop index if exists public.production_orders_op_uidx;
create unique index if not exists production_orders_op_uidx
  on public.production_orders (orden_produccion_id, coalesce(equipo_id, '')) where estado <> 'ANULADO' and origen not in ('MODELO', 'PIEZA');
create unique index if not exists production_orders_modelo_uidx
  on public.production_orders (orden_produccion_id) where origen = 'MODELO' and estado not in ('ANULADO', 'CERRADO');
create unique index if not exists production_orders_pieza_uidx
  on public.production_orders (orden_produccion_id) where origen = 'PIEZA' and estado not in ('ANULADO', 'CERRADO');

-- 3. Piezas del catálogo en la categoría de piezas fabricadas
create or replace function public.pc_piezas_disponibles() returns setof jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.pc_puede_leer() or to_regclass('public.productos_maestro') is null then return; end if;
  return query
    select jsonb_build_object('origen', 'PIEZA', 'codigo', m.nombre_normalizado, 'equipo_id', null, 'tipo_equipo', 'PIEZA FABRICADA', 'modelo', null,
                              'cantidad', 1, 'fecha', null, 'estado', null, 'cliente', null, 'ops', '[]'::jsonb,
                              'detalle', m.sku || ' · ' || m.unidad, 'nombre', m.nombre_display, 'sku', m.sku, 'unidad', m.unidad)
      from public.productos_maestro m
     where m.activo and m.categoria = 'Piezas de fabricación propia'
     order by m.nombre_display;
end $$;

-- 4. Costo unitario de la pieza: su hoja APROBADA o CERRADA más reciente (0 si todavía no tiene)
create or replace function public.pc_costo_pieza(p_nombre text) returns numeric language sql stable security definer set search_path = public as $$
  select pc.costo_unitario
    from public.production_orders o
    join public.production_costs pc on pc.orden_id = o.id
   where o.origen = 'PIEZA' and o.orden_produccion_id = public.normalizar_producto(p_nombre) and o.estado in ('APROBADO', 'CERRADO')
   order by o.updated_at desc nulls last
   limit 1;
$$;

-- 5. pc_stock: para "PIEZA:<NOMBRE>" devuelve la pieza con su costo; el resto igual que antes
create or replace function public.pc_stock(p_stock_id text) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if p_stock_id is null then return null; end if;
  if p_stock_id like 'PIEZA:%' then
    if to_regclass('public.productos_maestro') is null then return null; end if;
    select jsonb_build_object('id', p_stock_id, 'nombre', m.nombre_display, 'sku', m.sku, 'unidad', m.unidad, 'sede', 'PIEZA',
                              'costoUnit', coalesce(public.pc_costo_pieza(m.nombre_normalizado), 0))
      into r
      from public.productos_maestro m
     where m.nombre_normalizado = substr(p_stock_id, 7) and m.activo and m.categoria = 'Piezas de fabricación propia'
     limit 1;
    return r;
  end if;
  if to_regclass('public.almacen') is null then return null; end if;
  select a.data || jsonb_build_object('id', a.id) into r from public.almacen a where a.tipo = 'stock' and (a.id = p_stock_id or a.data ->> 'id' = p_stock_id) limit 1;
  if r is not null and coalesce(nullif(r ->> 'costoUnit', '')::numeric, 0) = 0 then
    r := r || jsonb_build_object('costoUnit', coalesce(public.pc_precio_compra(r ->> 'nombre'), 0));
  end if;
  return r;
end $$;

-- 6. Picker de materiales: Almacén (igual que antes) + las piezas fabricadas con su costo
create or replace function public.pc_catalogo_stock(p_q text default '') returns setof jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.pc_puede_leer() or to_regclass('public.almacen') is null then return; end if;
  return query
    select t.x from (
      select jsonb_build_object('id', a.id, 'nombre', a.data ->> 'nombre', 'unidad', a.data ->> 'unidad', 'sede', a.data ->> 'sede',
                                'sku', a.data ->> 'sku', 'cantidad', coalesce(nullif(a.data ->> 'cantidad', '')::numeric, 0),
                                'costo', case when coalesce(nullif(a.data ->> 'costoUnit', '')::numeric, 0) > 0
                                              then nullif(a.data ->> 'costoUnit', '')::numeric
                                              else coalesce(public.pc_precio_compra(a.data ->> 'nombre'), 0) end) as x,
             a.data ->> 'nombre' as nom
        from public.almacen a
       where a.tipo = 'stock' and (coalesce(p_q, '') = '' or (a.data ->> 'nombre') ilike '%' || p_q || '%' or (a.data ->> 'sku') ilike '%' || p_q || '%')
      union all
      select jsonb_build_object('id', 'PIEZA:' || m.nombre_normalizado, 'nombre', m.nombre_display, 'unidad', m.unidad, 'sede', 'PIEZA',
                                'sku', m.sku, 'cantidad', 0, 'costo', coalesce(public.pc_costo_pieza(m.nombre_normalizado), 0)) as x,
             m.nombre_display as nom
        from public.productos_maestro m
       where m.activo and m.categoria = 'Piezas de fabricación propia' and to_regclass('public.productos_maestro') is not null
         and (coalesce(p_q, '') = '' or m.nombre_display ilike '%' || p_q || '%' or m.sku ilike '%' || p_q || '%')
    ) t
    order by t.nom limit 400;
end $$;

-- 7. pc_crear_orden: además de OP y MODELO, abre la hoja de una PIEZA (vacía, como la de modelo)
create or replace function public.pc_crear_orden(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare yo jsonb; op jsonb; cfg public.production_cost_config; o public.production_orders; n int; cant numeric; b record; st jsonb; ing jsonb; it public.production_cost_items; k int := 0;
begin
  yo := public.pc_exigir(array['PRODUCCION', 'SOPORTE', 'LOGISTICA']);
  perform set_config('pc.rpc', 'on', true);
  if coalesce(p ->> 'origen', '') = 'PIEZA' then
    -- Costo de una pieza fabricada propia (catálogo, categoría "Piezas de fabricación propia")
    select x into op from public.pc_piezas_disponibles() x where x ->> 'codigo' = public.normalizar_producto(p ->> 'orden_produccion_id') limit 1;
    if op is null then raise exception 'La pieza % no está en la categoría "Piezas de fabricación propia" del catálogo.', p ->> 'orden_produccion_id'; end if;
    if exists (select 1 from public.production_orders where origen = 'PIEZA' and orden_produccion_id = op ->> 'codigo' and estado not in ('ANULADO', 'CERRADO')) then
      raise exception 'La pieza % ya tiene una hoja de costo abierta: ábrala desde la lista.', op ->> 'codigo';
    end if;
  elsif coalesce(p ->> 'origen', '') = 'MODELO' then
    -- Costo por MODELO de equipo (Williams 2026-11-17): una hoja general por modelo, calculada desde cero
    select x into op from public.pc_modelos_disponibles() x where x ->> 'codigo' = upper(trim(p ->> 'orden_produccion_id')) limit 1;
    if op is null then raise exception 'Modelo % no reconocido. Use ECO-MINE 3000, ECO-MINE PRO 3500, Coche minero o Eléctrico.', p ->> 'orden_produccion_id'; end if;
    if exists (select 1 from public.production_orders where origen = 'MODELO' and orden_produccion_id = op ->> 'codigo' and estado not in ('ANULADO', 'CERRADO')) then
      raise exception 'El modelo % ya tiene una hoja de costo abierta: ábrala desde la lista.', op ->> 'codigo';
    end if;
  else
    select x into op from public.pc_ops_disponibles() x
     where x ->> 'codigo' = p ->> 'orden_produccion_id' and coalesce(x ->> 'equipo_id', '') = coalesce(p ->> 'equipo_id', '') limit 1;
    if op is null then raise exception 'La OP % no existe o está anulada: la hoja de costo debe enlazarse a una OP real.', p ->> 'orden_produccion_id'; end if;
    if exists (select 1 from public.production_orders where orden_produccion_id = op ->> 'codigo' and coalesce(equipo_id, '') = coalesce(op ->> 'equipo_id', '') and estado <> 'ANULADO') then
      raise exception 'La OP % ya tiene hoja de costo.', op ->> 'codigo';
    end if;
  end if;
  cant := coalesce(nullif(p ->> 'cantidad', '')::numeric, (op ->> 'cantidad')::numeric, 1);
  if cant <= 0 then raise exception 'La cantidad debe ser mayor a 0.'; end if;
  if coalesce(trim(p ->> 'tipo_equipo'), '') = '' and coalesce(op ->> 'tipo_equipo', '') = '' then raise exception 'Seleccione el equipo a fabricar.'; end if;
  select * into cfg from public.production_cost_config where id = 1;
  perform pg_advisory_xact_lock(77100422);
  select coalesce(max(nullif(regexp_replace(codigo, '^CP-\d{4}-', ''), '')::int), 0) + 1 into n
    from public.production_orders where codigo like 'CP-' || to_char(now(), 'YYYY') || '-%';
  insert into public.production_orders (codigo, origen, orden_produccion_id, equipo_id, tipo_equipo, modelo, cantidad, cliente_proyecto, responsable,
                                        fecha_inicio, fecha_fin_estimada, created_by, created_usuario)
  values ('CP-' || to_char(now(), 'YYYY') || '-' || lpad(n::text, 4, '0'), op ->> 'origen', op ->> 'codigo', op ->> 'equipo_id',
          upper(coalesce(nullif(trim(p ->> 'tipo_equipo'), ''), op ->> 'tipo_equipo')), upper(coalesce(nullif(trim(p ->> 'modelo'), ''), op ->> 'modelo')), cant,
          coalesce(nullif(trim(p ->> 'cliente_proyecto'), ''), op ->> 'cliente'), nullif(trim(p ->> 'responsable'), ''),
          nullif(p ->> 'fecha_inicio', '')::date, nullif(p ->> 'fecha_fin_estimada', '')::date, auth.uid(), yo ->> 'usuario')
  returning * into o;
  insert into public.production_costs (orden_id, margen_deseado, margen_minimo, merma_maxima, precio_venta)
  values (o.id, coalesce(nullif(p ->> 'margen_deseado', '')::numeric, cfg.margen_deseado), cfg.margen_minimo, cfg.merma_maxima,
          coalesce(nullif(p ->> 'precio_venta', '')::numeric, 0));
  perform public.pc_auditar(o.id, null, 'CREAR', null, to_jsonb(o) - 'updated_at',
    case when o.origen = 'MODELO' then 'Hoja de costo por modelo abierta para '
         when o.origen = 'PIEZA' then 'Hoja de costo de pieza fabricada abierta para '
         else 'Hoja de costo abierta para ' end || o.orden_produccion_id);

  -- Materiales de la lista (BOM) del modelo × cantidad, con el último costo de Almacén
  -- Hoja por MODELO y por PIEZA: empieza vacía (los materiales, cantidades y costos se escriben desde cero)
  if o.origen not in ('MODELO', 'PIEZA') and to_regclass('public.bom_modelos') is not null and o.modelo is not null then
    for b in select * from public.bom_modelos where modelo = o.modelo order by material loop
      st := coalesce(public.pc_stock(b.stock_id),
                     (select x from public.pc_catalogo_stock(b.material) x where upper(x ->> 'nombre') = upper(b.material) limit 1));
      ing := public.pc_ultimo_ingreso(st ->> 'id');
      k := k + 1;
      it := null;
      it.id := gen_random_uuid(); it.orden_id := o.id; it.seccion := 'MATERIAL'; it.codigo := st ->> 'sku'; it.descripcion := b.material; it.unidad := b.unidad;
      it.stock_id := st ->> 'id'; it.requerimiento_id := ing ->> 'req'; it.documento_origen := ing ->> 'documento'; it.proveedor := ing ->> 'proveedor';
      it.cantidad := b.cantidad * cant; it.costo_origen := coalesce((st ->> 'costo')::numeric, (st ->> 'costoUnit')::numeric);
      it.costo_unitario := coalesce(it.costo_origen, 0); it.origen_costo := case when st is null then 'MANUAL' else 'ALMACEN' end;
      it.manual := false; it.motivo_manual := case when st is null then 'Material de la BOM sin stock en Almacén: costo pendiente' end;
      it.estado := 'ACTIVO'; it.orden := k; it.created_usuario := yo ->> 'usuario'; it.created_at := now(); it.updated_at := now();
      it.hash := public.pc_hash_item(it);
      insert into public.production_cost_items (id, orden_id, seccion, codigo, descripcion, unidad, stock_id, requerimiento_id, documento_origen, proveedor,
             cantidad, costo_unitario, costo_origen, origen_costo, manual, motivo_manual, estado, orden, created_usuario, hash)
      values (it.id, it.orden_id, it.seccion, it.codigo, it.descripcion, it.unidad, it.stock_id, it.requerimiento_id, it.documento_origen, it.proveedor,
             it.cantidad, it.costo_unitario, it.costo_origen, it.origen_costo, it.manual, it.motivo_manual, it.estado, it.orden, it.created_usuario, it.hash);
      perform public.pc_auditar(o.id, it.id, 'EDITAR_COSTO', null, public.pc_item_json(it), 'Línea cargada de la lista de materiales (BOM) del modelo ' || o.modelo);
      perform public.pc_snapshot_precio(it.stock_id, it.descripcion, it.costo_unitario, o.id);
    end loop;
  end if;
  perform public.pc_nueva_version(o.id, 'BORRADOR', 'Hoja creada');
  perform public.pc_notificar('PRODUCCION', 'Hoja de costo ' || o.codigo, 'Se abrió la hoja de costo de ' || o.orden_produccion_id || ' (' || o.tipo_equipo || ').', o.id);
  return jsonb_build_object('id', o.id, 'codigo', o.codigo, 'materiales_bom', k);
end $$;

-- 8. Permisos: solo lo que llama la app o las propias funciones pc_*
revoke execute on function public.pc_piezas_disponibles() from public, anon;
revoke execute on function public.pc_costo_pieza(text) from public, anon, authenticated;
revoke execute on function public.pc_crear_orden(jsonb) from public, anon;
