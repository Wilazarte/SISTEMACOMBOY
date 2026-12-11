-- =====================================================================
-- 20270209 · Números de NP / OD / OC sin repetir (Williams 2026-12-11)
--
-- Causa: entre el 05/10 y el 07/10/2026 la numeración pasó de la tabla antigua public.contadores
-- (quedó en NP 8, OD 6, OC 5) al contador de public.compras (tipo 'contador'). fix_numeracion.sql buscó el
-- contador viejo en compras con id 'principal' y no lo encontró: el contador nuevo empezó en 0 y se repitieron
-- NP-0001..0008, OD-0004..0006 y OC-2026-0001..0005.
--
-- Este script:
--   1) Da número nuevo al documento MÁS RECIENTE de cada par repetido (14), tomado del contador actual, y
--      cambia ese número en todo lo que lo nombra (cobros, OD, asientos, historial, cotizaciones, REQ, kardex,
--      equipos). Las menciones solo por número (sin id) se asignaron a mano por fecha, proveedor y producto.
--   2) Crea índices únicos por sede: una NP, OD u OC no puede repetir número (protege aunque dos PCs guarden
--      a la vez). La app muestra un aviso claro si pasa (lib/storage.ts, código 23505 *_numero_unico).
--   3) Marca public.contadores como obsoleta (no se borra: la revisa supabase/seguridad/informe_seguridad_produccion.sql).
-- Respaldo previo en *_respaldo_renumeracion_20261211. Todo o nada: si algo falla, no cambia nada.
-- Correr en Supabase › SQL Editor. Si ya se corrió, no vuelve a renumerar (no quedan repetidos).
-- =====================================================================
begin;

create table if not exists ventas_respaldo_renumeracion_20261211 as select * from public.ventas where false;
create table if not exists almacen_respaldo_renumeracion_20261211 as select * from public.almacen where false;
create table if not exists compras_respaldo_renumeracion_20261211 as select * from public.compras where false;
create table if not exists contable_respaldo_renumeracion_20261211 as select * from public.contable where false;
create table if not exists sucursal_respaldo_renumeracion_20261211 as select * from public.sucursal where false;

-- 14 documentos a renumerar (el más reciente de cada par); orden = orden en que toman número
create temp table _m (orden int, serie text, tabla text, tipo text, viejo text, id_nuevo text, nuevo text) on commit drop;
insert into _m (orden, serie, tabla, tipo, viejo, id_nuevo) values
 ( 1, 'NP', 'ventas',  'nota_pedido', 'NP-0001',      '9eff908b-0d66-41a9-9419-8f5c83c3a782'),
 ( 2, 'NP', 'ventas',  'nota_pedido', 'NP-0002',      '1b30a2c8-267e-4e8f-8d58-16a4f84b7ddd'),
 ( 3, 'NP', 'ventas',  'nota_pedido', 'NP-0005',      '88c84346-ab26-42b4-b0e1-a42c992c15a4'),
 ( 4, 'NP', 'ventas',  'nota_pedido', 'NP-0006',      '37dabe32-8c50-4c16-b7d0-57f7f7535d74'),
 ( 5, 'NP', 'ventas',  'nota_pedido', 'NP-0007',      '49abfff3-7a18-491c-9b42-9b0438290c7b'),
 ( 6, 'NP', 'ventas',  'nota_pedido', 'NP-0008',      'ef61cdc4-5a71-4d0f-9d84-f44c1260994e'),
 ( 7, 'OD', 'almacen', 'despacho',    'OD-0004',      'ad83326a-3e08-4beb-9e6c-9f001f911b93'),
 ( 8, 'OD', 'almacen', 'despacho',    'OD-0005',      '2ed27c14-acfd-476a-976f-af1554d5758f'),
 ( 9, 'OD', 'almacen', 'despacho',    'OD-0006',      'de9b0c0b-2c30-4787-bbc3-f2387e388edd'),
 (10, 'OC', 'compras', 'orden',       'OC-2026-0001', 'd8b3d810-41b1-47c3-9561-16293091f06d'),
 (11, 'OC', 'compras', 'orden',       'OC-2026-0002', '5683b5d7-89c5-4d1c-9244-2c25fb2f2e3c'),
 (12, 'OC', 'compras', 'orden',       'OC-2026-0003', '611c485b-33c5-4097-b05b-7e603c1e20ff'),
 (13, 'OC', 'compras', 'orden',       'OC-2026-0004', 'e210fd48-6fa7-47f2-9863-a827acbe587d'),
 (14, 'OC', 'compras', 'orden',       'OC-2026-0005', '923b680b-c8dd-4310-82c9-35f5ab6a9a7c');

-- Menciones solo por número (sin el id del documento), asignadas por fecha / proveedor / producto
create temp table _txt (tabla text, rid text, id_nuevo text) on commit drop;
insert into _txt values
 ('compras', '42a0a9c6-5fa4-40bc-ac24-1f6a2139716f', 'd8b3d810-41b1-47c3-9561-16293091f06d'),
 ('compras', '8ab0a864-dd21-4ff2-8e01-5347b6e7144c', 'd8b3d810-41b1-47c3-9561-16293091f06d'),
 ('compras', 'cc78b01c-f0b0-42a6-8484-c1d5effa88c1', '5683b5d7-89c5-4d1c-9244-2c25fb2f2e3c'),
 ('compras', '71955faf-2c2e-4809-a336-27d9054675a7', '5683b5d7-89c5-4d1c-9244-2c25fb2f2e3c'),
 ('almacen', '0acaff80-598c-4945-af8d-4f1a731707dc', '5683b5d7-89c5-4d1c-9244-2c25fb2f2e3c'),
 ('compras', '47fa4906-5f96-4d49-b1d8-b162545ce9c4', '611c485b-33c5-4097-b05b-7e603c1e20ff'),
 ('compras', 'b36de7db-d968-4914-9c9c-823ccc9837c1', '611c485b-33c5-4097-b05b-7e603c1e20ff'),
 ('almacen', '2855ba59-001f-4275-abc7-7c748b14cc94', '611c485b-33c5-4097-b05b-7e603c1e20ff'),
 ('compras', 'bc05c429-a13e-4edf-b66b-edd8cd95ddc4', 'e210fd48-6fa7-47f2-9863-a827acbe587d'),
 ('compras', '27449c24-8c3d-49ef-8f26-a90e81185a53', 'e210fd48-6fa7-47f2-9863-a827acbe587d'),
 ('compras', '2e7769f5-17c9-44b6-b416-4c2c49ff3f30', '923b680b-c8dd-4310-82c9-35f5ab6a9a7c'),
 ('compras', '4ab986d0-3242-4db6-9854-e67879386726', '923b680b-c8dd-4310-82c9-35f5ab6a9a7c'),
 ('almacen', 'EQ-2026-0007',                         'de9b0c0b-2c30-4787-bbc3-f2387e388edd'),
 ('almacen', 'ee39fd18-0418-4b42-976d-5a65c761de41', 'de9b0c0b-2c30-4787-bbc3-f2387e388edd');

-- Solo si siguen repetidos (si el script ya se corrió, no hace nada)
delete from _m where not exists (
  select 1 from (
    select data->>'numero' n from public.ventas where tipo = 'nota_pedido'
    union all select data->>'numero' from public.almacen where tipo = 'despacho'
    union all select data->>'numero' from public.compras where tipo = 'orden'
  ) x where x.n = _m.viejo group by x.n having count(*) > 1);

-- Números nuevos desde el contador actual (el mismo de siguiente_numero)
do $$
declare r record; n int;
begin
  for r in select * from _m order by orden loop
    update public.compras
       set data = data || jsonb_build_object(r.serie, coalesce((data ->> r.serie)::int, 0) + 1)
     where tipo = 'contador' and id = '00000000-0000-0000-0000-000000000001'
    returning (data ->> r.serie)::int into n;
    if n is null then raise exception 'No se encontró el contador de numeración'; end if;
    update _m set nuevo = case r.serie when 'OC' then 'OC-2026-' else r.serie || '-' end || lpad(n::text, 4, '0') where orden = r.orden;
  end loop;
end $$;

-- Filas a corregir: las que llevan el id del documento renumerado + las menciones solo por número
create temp table _plan on commit drop as
  select 'ventas' as tabla, v.id::text as rid, m.viejo, m.nuevo from public.ventas v join _m m on v.data::text like '%' || m.id_nuevo || '%'
  union select 'almacen', a.id::text, m.viejo, m.nuevo from public.almacen a join _m m on a.data::text like '%' || m.id_nuevo || '%'
  union select 'compras', c.id::text, m.viejo, m.nuevo from public.compras c join _m m on c.data::text like '%' || m.id_nuevo || '%'
  union select 'contable', c.id::text, m.viejo, m.nuevo from public.contable c join _m m on c.data::text like '%' || m.id_nuevo || '%'
  union select 'sucursal', s.id::text, m.viejo, m.nuevo from public.sucursal s join _m m on s.data::text like '%' || m.id_nuevo || '%'
  union select t.tabla, t.rid, m.viejo, m.nuevo from _txt t join _m m on m.id_nuevo = t.id_nuevo;

insert into ventas_respaldo_renumeracion_20261211 select * from public.ventas where id::text in (select rid from _plan where tabla = 'ventas');
insert into almacen_respaldo_renumeracion_20261211 select * from public.almacen where id::text in (select rid from _plan where tabla = 'almacen');
insert into compras_respaldo_renumeracion_20261211 select * from public.compras where id::text in (select rid from _plan where tabla = 'compras');
insert into contable_respaldo_renumeracion_20261211 select * from public.contable where id::text in (select rid from _plan where tabla = 'contable');
insert into sucursal_respaldo_renumeracion_20261211 select * from public.sucursal where id::text in (select rid from _plan where tabla = 'sucursal');

-- Cambio del número (palabra completa: NP-0001 no toca NP-00010 ni PROD-0001)
do $$
declare r record;
begin
  for r in select * from _plan loop
    execute format(
      'update public.%I set data = regexp_replace(data::text, %L, %L, ''g'')::jsonb where id::text = %L',
      r.tabla, '(?<![A-Z0-9])' || r.viejo || '(?![0-9])', r.nuevo, r.rid);
  end loop;
end $$;

-- Constancia en el historial del documento renumerado
update public.ventas v set data = jsonb_set(v.data, '{historial}', coalesce(v.data -> 'historial', '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
  'fecha', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'accion', 'Número corregido', 'usuario', 'SOPORTE',
  'detalle', 'Antes ' || m.viejo || ' (número repetido por el cambio de numeración de octubre)')))
from _m m where m.tabla = 'ventas' and v.id::text = m.id_nuevo;
update public.almacen a set data = jsonb_set(a.data, '{historial}', coalesce(a.data -> 'historial', '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
  'fecha', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'accion', 'Número corregido', 'usuario', 'SOPORTE',
  'detalle', 'Antes ' || m.viejo || ' (número repetido por el cambio de numeración de octubre)')))
from _m m where m.tabla = 'almacen' and a.id = m.id_nuevo;
update public.compras c set data = jsonb_set(c.data, '{historial}', coalesce(c.data -> 'historial', '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
  'fecha', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'accion', 'Número corregido', 'usuario', 'SOPORTE',
  'detalle', 'Antes ' || m.viejo || ' (número repetido por el cambio de numeración de octubre)')))
from _m m where m.tabla = 'compras' and c.id = m.id_nuevo;

-- Protección: número único por sede (falla todo el script si aún quedara algún repetido)
create unique index if not exists ventas_np_numero_unico on public.ventas (sede_id, (data ->> 'numero')) where tipo = 'nota_pedido';
create unique index if not exists almacen_od_numero_unico on public.almacen (sede_id, (data ->> 'numero')) where tipo = 'despacho';
create unique index if not exists compras_oc_numero_unico on public.compras (sede_id, (data ->> 'numero')) where tipo = 'orden';

comment on table public.contadores is
  'OBSOLETA desde 2026-10: la numeración vive en public.compras (tipo contador) vía siguiente_numero(). No usar (20270209).';

commit;

-- Resultado: documentos renumerados (número anterior → número nuevo)
select tabla, antes, ahora from (
  select 'ventas' as tabla, data->>'numero' as ahora, (select h->>'detalle' from jsonb_array_elements(data->'historial') h where h->>'accion' = 'Número corregido' limit 1) as antes
    from public.ventas where tipo = 'nota_pedido' and data->'historial' @> '[{"accion":"Número corregido"}]'
  union all select 'almacen', data->>'numero', (select h->>'detalle' from jsonb_array_elements(data->'historial') h where h->>'accion' = 'Número corregido' limit 1)
    from public.almacen where tipo = 'despacho' and data->'historial' @> '[{"accion":"Número corregido"}]'
  union all select 'compras', data->>'numero', (select h->>'detalle' from jsonb_array_elements(data->'historial') h where h->>'accion' = 'Número corregido' limit 1)
    from public.compras where tipo = 'orden' and data->'historial' @> '[{"accion":"Número corregido"}]'
) r order by 1, 3;
