-- =====================================================================
-- PRECIOS DE VENTA POR TIPO DE CLIENTE (pedido de Williams 2026-12-05)
--
-- Cada producto o equipo de Precios de venta tiene un precio por cada tipo de cliente:
--   Distribuidor · Minera corporativa · Cliente final (los nombres son editables; se pueden agregar o quitar tipos).
-- El tipo se asigna en la ficha del cliente (campo tipoPrecio en Ventas › Clientes).
-- La Nota de pedido y el Comprobante proponen el precio de ese tipo. Si el tipo no tiene precio, usa el precio general
-- de precios_venta.precio (así no se rompe nada de lo que ya existe).
--
--   tipos_cliente             codigo (DISTRIBUIDOR, MINERA_CORPORATIVA, CLIENTE_FINAL…), nombre editable, orden, activo
--   precios_venta_niveles     precio con IGV por (precio de venta, tipo de cliente). Historial en precios_venta_historial.
--
-- Escritura: pv_puede_editar() (Ventas, Finanzas, Tesorería, Logística y Soporte, igual que hoy).
-- Lectura: todos los usuarios con sesión.
-- Correr DESPUÉS de 20261225_precios_venta.sql y 20270106_precios_venta_logistica.sql. Es idempotente.
-- =====================================================================

begin;

create table if not exists public.tipos_cliente (
  codigo text primary key check (codigo ~ '^[A-Z0-9_]+$'),
  nombre text not null check (length(trim(nombre)) > 0),
  orden smallint not null default 0,
  activo boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_usuario text
);

insert into public.tipos_cliente (codigo, nombre, orden) values
  ('DISTRIBUIDOR', 'Distribuidor', 1),
  ('MINERA_CORPORATIVA', 'Minera corporativa', 2),
  ('CLIENTE_FINAL', 'Cliente final', 3)
on conflict (codigo) do nothing;

create table if not exists public.precios_venta_niveles (
  precio_id uuid not null references public.precios_venta (id) on delete cascade,
  tipo_codigo text not null references public.tipos_cliente (codigo),
  precio numeric(14, 2) not null check (precio >= 0),          -- S/ con IGV incluido, unitario
  updated_at timestamptz not null default now(),
  updated_usuario text,
  primary key (precio_id, tipo_codigo)
);

alter table public.tipos_cliente enable row level security;
alter table public.precios_venta_niveles enable row level security;

drop policy if exists tipos_cliente_leer on public.tipos_cliente;
create policy tipos_cliente_leer on public.tipos_cliente for select to authenticated using (true);
drop policy if exists precios_venta_niveles_leer on public.precios_venta_niveles;
create policy precios_venta_niveles_leer on public.precios_venta_niveles for select to authenticated using (true);

revoke insert, update, delete, truncate on public.tipos_cliente from authenticated, anon;
revoke insert, update, delete, truncate on public.precios_venta_niveles from authenticated, anon;
grant select on public.tipos_cliente to authenticated;
grant select on public.precios_venta_niveles to authenticated;

-- Guardar el precio de un tipo para un producto / equipo (historial automático)
create or replace function public.pv_nivel_guardar(p_precio_id uuid, p_tipo text, p_precio numeric) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pv public.precios_venta; ant numeric; nombre_tipo text; usr text := public.pv_usuario();
begin
  if not public.pv_puede_editar() then raise exception 'Su perfil no puede cambiar precios de venta.' using errcode = '42501'; end if;
  if p_precio is null or p_precio < 0 then raise exception 'El precio debe ser cero o mayor.'; end if;
  select * into pv from public.precios_venta where id = p_precio_id;
  if not found then raise exception 'El precio de venta no existe.'; end if;
  select nombre into nombre_tipo from public.tipos_cliente where codigo = p_tipo and activo;
  if nombre_tipo is null then raise exception 'Tipo de cliente no válido.'; end if;
  select precio into ant from public.precios_venta_niveles where precio_id = p_precio_id and tipo_codigo = p_tipo;
  insert into public.precios_venta_niveles (precio_id, tipo_codigo, precio, updated_at, updated_usuario)
  values (p_precio_id, p_tipo, round(p_precio, 2), now(), usr)
  on conflict (precio_id, tipo_codigo) do update set precio = excluded.precio, updated_at = now(), updated_usuario = excluded.updated_usuario;
  insert into public.precios_venta_historial (precio_id, tipo, clave, nombre, precio_anterior, precio_nuevo, origen, hoja_costo, costo_unitario, margen, observacion, usuario)
  values (pv.id, pv.tipo, pv.clave, pv.nombre || ' · ' || nombre_tipo, ant, round(p_precio, 2), pv.origen, pv.hoja_costo, pv.costo_unitario, pv.margen,
          'Precio por tipo de cliente: ' || nombre_tipo, usr);
  return jsonb_build_object('precio_id', p_precio_id, 'tipo', p_tipo, 'precio', round(p_precio, 2));
end $$;

-- Quitar el precio de un tipo (vuelve al precio general)
create or replace function public.pv_nivel_quitar(p_precio_id uuid, p_tipo text) returns void
language plpgsql security definer set search_path = public as $$
declare pv public.precios_venta; ant numeric; usr text := public.pv_usuario();
begin
  if not public.pv_puede_editar() then raise exception 'Su perfil no puede cambiar precios de venta.' using errcode = '42501'; end if;
  select * into pv from public.precios_venta where id = p_precio_id;
  select precio into ant from public.precios_venta_niveles where precio_id = p_precio_id and tipo_codigo = p_tipo;
  if ant is null then return; end if;
  delete from public.precios_venta_niveles where precio_id = p_precio_id and tipo_codigo = p_tipo;
  insert into public.precios_venta_historial (precio_id, tipo, clave, nombre, precio_anterior, precio_nuevo, origen, hoja_costo, costo_unitario, margen, observacion, usuario)
  values (pv.id, pv.tipo, pv.clave, pv.nombre, ant, pv.precio, pv.origen, pv.hoja_costo, pv.costo_unitario, pv.margen,
          'Precio por tipo de cliente quitado: ' || p_tipo, usr);
end $$;

-- Nombre de un tipo (editable por Ventas y administración)
create or replace function public.pv_tipo_cliente_guardar(p_codigo text, p_nombre text, p_activo boolean default true) returns jsonb
language plpgsql security definer set search_path = public as $$
declare codigo text := upper(regexp_replace(trim(coalesce(p_codigo, '')), '\s+', '_', 'g')); r public.tipos_cliente;
begin
  if not public.pv_puede_editar() then raise exception 'Su perfil no puede cambiar los tipos de cliente.' using errcode = '42501'; end if;
  if length(trim(coalesce(p_nombre, ''))) < 2 then raise exception 'Escriba el nombre del tipo de cliente.'; end if;
  if codigo !~ '^[A-Z0-9_]+$' then raise exception 'El código solo admite letras, números y guion bajo.'; end if;
  insert into public.tipos_cliente (codigo, nombre, orden, activo, updated_at, updated_usuario)
  values (codigo, trim(p_nombre), (select coalesce(max(orden), 0) + 1 from public.tipos_cliente), coalesce(p_activo, true), now(), public.pv_usuario())
  on conflict (codigo) do update set nombre = excluded.nombre, activo = excluded.activo, updated_at = now(), updated_usuario = excluded.updated_usuario
  returning * into r;
  return to_jsonb(r);
end $$;

-- Ventas usa el COSTO TOTAL (costo de producción + gastos operativos) para el precio sugerido.
-- Se redefine pv_costos_modelos de 20261225: 'costo_unitario' pasa a ser el costo unitario total;
-- 'costo_produccion' queda como referencia (MD + MOD + CIF + otros).
create or replace function public.pv_costos_modelos() returns setof jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or to_regclass('public.production_orders') is null or to_regclass('public.production_costs') is null then
    return;
  end if;
  return query execute $q$
    with h as (
      select o.codigo, o.origen, o.orden_produccion_id, o.tipo_equipo, o.modelo, o.estado, o.aprobado_at, o.cerrado_at, o.created_at,
             c.costo_unitario, c.costo_unitario_completo, c.margen_deseado, c.precio_sugerido, c.precio_venta,
             case when o.origen = 'MODELO' then o.orden_produccion_id
                  else coalesce(public.pc_modelo_familia(concat_ws(' ', o.tipo_equipo, o.modelo)), upper(concat_ws(' ', o.tipo_equipo, o.modelo))) end as familia,
             o.estado in ('APROBADO', 'CERRADO') as completa
        from public.production_orders o
        join public.production_costs c on c.orden_id = o.id
       where o.estado not in ('ANULADO', 'RECHAZADO')
    ), r as (
      select h.*, row_number() over (partition by familia
                                      order by completa desc, (origen = 'MODELO') desc,
                                               coalesce(aprobado_at, cerrado_at, created_at) desc) as n
        from h where familia is not null
    )
    select jsonb_build_object('modelo', familia, 'hoja', codigo, 'origen', origen, 'estado', estado, 'completa', completa,
                              'costo_unitario', case when costo_unitario_completo > 0 then costo_unitario_completo else costo_unitario end,
                              'costo_produccion', costo_unitario,
                              'margen', margen_deseado, 'precio_sugerido', precio_sugerido,
                              'precio_venta', precio_venta, 'fecha', coalesce(aprobado_at, cerrado_at, created_at))
      from r where n = 1 order by familia
  $q$);
exception when undefined_function or undefined_table or undefined_column then
  return;
end $$;

revoke execute on function public.pv_nivel_guardar(uuid, text, numeric) from public, anon;
revoke execute on function public.pv_nivel_quitar(uuid, text) from public, anon;
revoke execute on function public.pv_tipo_cliente_guardar(text, text, boolean) from public, anon;
grant execute on function public.pv_nivel_guardar(uuid, text, numeric) to authenticated;
grant execute on function public.pv_nivel_quitar(uuid, text) to authenticated;
grant execute on function public.pv_tipo_cliente_guardar(text, text, boolean) to authenticated;

commit;
