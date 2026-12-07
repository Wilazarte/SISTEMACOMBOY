-- =====================================================================
-- PUENTE ENTRE MÓDULOS (pedido de Williams 2026-12-07)
--
-- Canal único por donde Comercial, Logística (con Almacén), Producción y Finanzas se envían solicitudes,
-- órdenes y avisos, CON LÍMITES: cada pareja origen → destino solo puede enviar los tipos de documento
-- de la tabla puente_reglas. Ejemplo pedido: Finanzas NO envía estados de cuenta, balances ni EEFF a
-- Producción ni a Logística (solo a Gerencia).
--
--   puente_reglas       matriz de lo permitido (la misma lista está en lib/puente.ts para la pantalla)
--   puente_solicitudes  cada envío, con quién lo envió y quién lo atendió (nombre de la PERSONA, no el rol)
--   puente_enviar()     valida el módulo del usuario y la regla, numera PTE-0001-2026 y avisa al destino
--   puente_atender()    solo el módulo destino (o SOPORTE) marca RECIBIDA / ATENDIDA / RECHAZADA
--
-- Nadie escribe ni borra directo en las tablas: todo pasa por las funciones. Nunca se borra un envío.
-- No modifica compras, cajas, ventas ni ningún dato existente. Es idempotente.
-- Correr después de 20261127_modulo_ventas.sql (tabla notificaciones con modulo VENTAS).
-- =====================================================================

begin;

-- 1. Módulo del usuario conectado (los 4 de la arquitectura + SOPORTE y GERENCIA) ----------------------
create or replace function public.puente_mi_modulo() returns text
language sql stable security definer set search_path = public as $$
  select case
    when p.es_admin or p.rol in ('creador', 'soporte') then 'SOPORTE'
    when p.rol = 'gerencia' then 'GERENCIA'
    when p.rol = 'sucursal' then null
    when upper(coalesce(p.modulo_asignado, '')) in ('VENTAS', 'COMERCIAL') or p.rol = 'ventas' then 'COMERCIAL'
    when upper(coalesce(p.modulo_asignado, '')) in ('LOGISTICA', 'ALMACEN') or p.rol in ('logistica', 'almacen') then 'LOGISTICA'
    when upper(coalesce(p.modulo_asignado, '')) = 'PRODUCCION' or p.rol = 'produccion' then 'PRODUCCION'
    when upper(coalesce(p.modulo_asignado, '')) = 'FINANZAS' or p.rol in ('tesoreria', 'finanzas', 'planilla') then 'FINANZAS'
    else null
  end
  from public.perfiles p where p.id = auth.uid();
$$;
revoke execute on function public.puente_mi_modulo() from public, anon;
grant execute on function public.puente_mi_modulo() to authenticated;

create or replace function public.puente_mi_nombre() returns text
language sql stable security definer set search_path = public as $$
  select coalesce(nullif(p.nombre_completo, ''), nullif(p.nombre, ''), p.usuario, 'Usuario')
    from public.perfiles p where p.id = auth.uid();
$$;
revoke execute on function public.puente_mi_nombre() from public, anon;

-- 2. Matriz de límites -------------------------------------------------------------------------------
create table if not exists public.puente_reglas (
  origen   text not null,
  destino  text not null,
  tipo     text not null,
  etiqueta text not null,
  exige_referencia boolean not null default false,  -- p. ej. la solicitud de pago exige el N° de OC
  primary key (origen, destino, tipo)
);
alter table public.puente_reglas enable row level security;
drop policy if exists puente_reglas_leer on public.puente_reglas;
create policy puente_reglas_leer on public.puente_reglas for select to authenticated using (true);

-- Se recarga entera cada vez que se corre este archivo (es una lista de configuración, no datos de negocio)
delete from public.puente_reglas;
insert into public.puente_reglas (origen, destino, tipo, etiqueta, exige_referencia) values
  -- Comercial
  ('COMERCIAL', 'LOGISTICA',  'ORDEN_DESPACHO',          'Orden de despacho', true),
  ('COMERCIAL', 'LOGISTICA',  'SOLICITUD_PRODUCTO',      'Solicitud de producto o equipo nuevo', false),
  ('COMERCIAL', 'LOGISTICA',  'CONSULTA_STOCK',          'Consulta de stock y plazo de entrega', false),
  ('COMERCIAL', 'LOGISTICA',  'CONSULTA_PRECIO_COMPRA',  'Consulta de precio de compra con flete', false),
  ('COMERCIAL', 'PRODUCCION', 'PEDIDO_FABRICACION',      'Pedido de fabricación (nota de pedido aprobada)', true),
  ('COMERCIAL', 'PRODUCCION', 'CONSULTA_PLAZO',          'Consulta de plazo de fabricación', false),
  ('COMERCIAL', 'FINANZAS',   'AVISO_VENTA_CREDITO',     'Aviso de venta al crédito', true),
  ('COMERCIAL', 'FINANZAS',   'SOLICITUD_NOTA_CREDITO',  'Solicitud de nota de crédito o devolución', true),
  -- Logística (con Almacén)
  ('LOGISTICA', 'FINANZAS',   'SOLICITUD_PAGO_OC',       'Solicitud de pago (orden de compra)', true),
  ('LOGISTICA', 'FINANZAS',   'SOLICITUD_PAGO_FLETE',    'Solicitud de pago de flete / transporte', true),
  ('LOGISTICA', 'FINANZAS',   'RENDICION_CAJA_CHICA',    'Rendición de caja chica', false),
  ('LOGISTICA', 'COMERCIAL',  'AVISO_STOCK',             'Aviso de stock disponible', false),
  ('LOGISTICA', 'COMERCIAL',  'AVISO_DESPACHO',          'Aviso de despacho listo / entregado', true),
  ('LOGISTICA', 'COMERCIAL',  'RESPUESTA_PRECIO_COMPRA', 'Precio de compra con flete', false),
  ('LOGISTICA', 'PRODUCCION', 'AVISO_MATERIAL',          'Aviso de material entregado a producción', false),
  -- Producción
  ('PRODUCCION', 'LOGISTICA', 'REQUERIMIENTO_MATERIAL',  'Requerimiento de materiales', false),
  ('PRODUCCION', 'LOGISTICA', 'AVISO_PT_TERMINADO',      'Aviso de producto terminado para almacén', true),
  ('PRODUCCION', 'COMERCIAL', 'AVISO_PT_TERMINADO',      'Aviso de producto terminado', true),
  ('PRODUCCION', 'COMERCIAL', 'FICHA_TECNICA',           'Ficha técnica del equipo', false),
  ('PRODUCCION', 'FINANZAS',  'COSTO_PRODUCCION',        'Costo de producción para validar', true),
  -- Finanzas: solo avisos operativos a las áreas. Estados de cuenta, balances y EEFF van SOLO a Gerencia.
  ('FINANZAS', 'LOGISTICA',   'AVISO_PAGO',              'Aviso de pago realizado', true),
  ('FINANZAS', 'LOGISTICA',   'OBSERVACION_OC',          'Observación a una orden de compra', true),
  ('FINANZAS', 'COMERCIAL',   'AVISO_COBRO',             'Aviso de cobro registrado', true),
  ('FINANZAS', 'COMERCIAL',   'ALERTA_CLIENTE_DEUDA',    'Alerta de cliente con deuda vencida', false),
  ('FINANZAS', 'PRODUCCION',  'OBSERVACION_COSTO',       'Costo validado u observado', true),
  ('FINANZAS', 'GERENCIA',    'ESTADO_CUENTA',           'Estado de cuenta', false),
  ('FINANZAS', 'GERENCIA',    'BALANCE',                 'Balance general', false),
  ('FINANZAS', 'GERENCIA',    'EEFF',                    'Estados financieros', false);

-- 3. Envíos ------------------------------------------------------------------------------------------
create sequence if not exists public.puente_numero_seq;

create table if not exists public.puente_solicitudes (
  id            uuid primary key default gen_random_uuid(),
  numero        text not null unique,
  origen        text not null,
  destino       text not null,
  tipo          text not null,
  asunto        text not null,
  detalle       text,
  referencia    text,              -- N° de OC, NP, OD, OP, factura… del documento que se envía
  adjunto_ref   text,              -- archivo (Storage tesoreria o base64), opcional
  adjunto_nombre text,
  prioridad     text not null default 'NORMAL' check (prioridad in ('NORMAL', 'URGENTE')),
  estado        text not null default 'ENVIADA' check (estado in ('ENVIADA', 'RECIBIDA', 'ATENDIDA', 'RECHAZADA')),
  respuesta     text,
  creado_por    uuid default auth.uid(),
  creado_por_nombre text,
  creado_en     timestamptz not null default now(),
  atendido_por  uuid,
  atendido_por_nombre text,
  atendido_en   timestamptz,
  historial     jsonb not null default '[]'::jsonb
);
create index if not exists puente_solicitudes_destino_idx on public.puente_solicitudes (destino, estado, creado_en desc);
create index if not exists puente_solicitudes_origen_idx on public.puente_solicitudes (origen, creado_en desc);

alter table public.puente_solicitudes enable row level security;
-- Cada módulo ve lo que envió y lo que recibió; SOPORTE ve todo; GERENCIA ve todo (solo lectura)
drop policy if exists puente_solicitudes_ver on public.puente_solicitudes;
create policy puente_solicitudes_ver on public.puente_solicitudes for select to authenticated
  using (public.puente_mi_modulo() in ('SOPORTE', 'GERENCIA') or origen = public.puente_mi_modulo() or destino = public.puente_mi_modulo());
-- Sin políticas de insert/update/delete: solo las funciones de abajo escriben, y nadie borra.

-- 4. Enviar ------------------------------------------------------------------------------------------
create or replace function public.puente_enviar(
  p_origen text, p_destino text, p_tipo text, p_asunto text, p_detalle text default null,
  p_referencia text default null, p_adjunto_ref text default null, p_adjunto_nombre text default null,
  p_prioridad text default 'NORMAL'
) returns public.puente_solicitudes
language plpgsql security definer set search_path = public as $$
declare
  m text := public.puente_mi_modulo();
  regla public.puente_reglas;
  fila public.puente_solicitudes;
  quien text := public.puente_mi_nombre();
  v_mod_notif text;
begin
  if m is null or m = 'GERENCIA' then raise exception 'Su cuenta no puede enviar por el puente entre módulos.'; end if;
  -- Cada uno envía desde SU módulo; SOPORTE puede enviar a nombre de cualquiera de los 4
  if m <> 'SOPORTE' and p_origen <> m then raise exception 'Solo puede enviar desde su módulo (%).', m; end if;
  select * into regla from public.puente_reglas where origen = p_origen and destino = p_destino and tipo = p_tipo;
  if not found then raise exception 'No permitido: % no puede enviar "%" a %.', p_origen, p_tipo, p_destino; end if;
  if trim(coalesce(p_asunto, '')) = '' then raise exception 'Escriba el asunto.'; end if;
  if regla.exige_referencia and trim(coalesce(p_referencia, '')) = '' then
    raise exception '"%" exige el N° del documento (OC, NP, OD, OP o comprobante).', regla.etiqueta;
  end if;

  insert into public.puente_solicitudes
    (numero, origen, destino, tipo, asunto, detalle, referencia, adjunto_ref, adjunto_nombre, prioridad, creado_por_nombre, historial)
  values (
    'PTE-' || lpad(nextval('public.puente_numero_seq')::text, 4, '0') || '-' || to_char(now() at time zone 'America/Lima', 'YYYY'),
    p_origen, p_destino, p_tipo, trim(p_asunto), nullif(trim(coalesce(p_detalle, '')), ''),
    nullif(upper(trim(coalesce(p_referencia, ''))), ''), p_adjunto_ref, p_adjunto_nombre,
    case when p_prioridad = 'URGENTE' then 'URGENTE' else 'NORMAL' end, quien,
    jsonb_build_array(jsonb_build_object('fecha', now(), 'accion', 'ENVIADA', 'persona', quien, 'modulo', m))
  ) returning * into fila;

  -- Aviso en la campana del módulo destino (Comercial usa el módulo VENTAS de notificaciones)
  v_mod_notif := case p_destino when 'COMERCIAL' then 'VENTAS' else p_destino end;
  begin
    insert into public.notificaciones (modulo, tipo, titulo, mensaje, href, datos)
    values (v_mod_notif, 'PUENTE', fila.numero || ' · ' || regla.etiqueta,
            concat_ws(' · ', 'De ' || initcap(p_origen), quien, fila.referencia, left(fila.asunto, 80)),
            '/puente?id=' || fila.id, jsonb_build_object('puente_id', fila.id, 'numero', fila.numero));
  exception when others then
    raise warning 'puente_enviar: no se pudo crear el aviso (%)', sqlerrm;
  end;
  return fila;
end $$;
revoke execute on function public.puente_enviar(text, text, text, text, text, text, text, text, text) from public, anon;
grant execute on function public.puente_enviar(text, text, text, text, text, text, text, text, text) to authenticated;

-- 5. Atender (solo el destino o SOPORTE) ----------------------------------------------------------------
create or replace function public.puente_atender(p_id uuid, p_estado text, p_respuesta text default null)
returns public.puente_solicitudes
language plpgsql security definer set search_path = public as $$
declare
  m text := public.puente_mi_modulo();
  fila public.puente_solicitudes;
  quien text := public.puente_mi_nombre();
begin
  if p_estado not in ('RECIBIDA', 'ATENDIDA', 'RECHAZADA') then raise exception 'Estado no válido.'; end if;
  select * into fila from public.puente_solicitudes where id = p_id for update;
  if not found then raise exception 'Envío no encontrado.'; end if;
  if m is distinct from 'SOPORTE' and m is distinct from fila.destino then
    raise exception 'Solo el módulo destino (%) puede atender este envío.', fila.destino;
  end if;
  if fila.estado in ('ATENDIDA', 'RECHAZADA') then raise exception 'El envío % ya está cerrado (%).', fila.numero, fila.estado; end if;
  if p_estado = 'RECHAZADA' and trim(coalesce(p_respuesta, '')) = '' then raise exception 'Indique el motivo del rechazo.'; end if;

  update public.puente_solicitudes set
    estado = p_estado,
    respuesta = coalesce(nullif(trim(coalesce(p_respuesta, '')), ''), respuesta),
    atendido_por = case when p_estado <> 'RECIBIDA' then auth.uid() else atendido_por end,
    atendido_por_nombre = case when p_estado <> 'RECIBIDA' then quien else atendido_por_nombre end,
    atendido_en = case when p_estado <> 'RECIBIDA' then now() else atendido_en end,
    historial = historial || jsonb_build_array(jsonb_build_object('fecha', now(), 'accion', p_estado, 'persona', quien, 'modulo', m, 'detalle', nullif(trim(coalesce(p_respuesta, '')), '')))
  where id = p_id returning * into fila;

  -- Aviso de vuelta al módulo que envió, cuando se cierra
  if p_estado <> 'RECIBIDA' then
    begin
      insert into public.notificaciones (modulo, tipo, titulo, mensaje, href, datos)
      values (case fila.origen when 'COMERCIAL' then 'VENTAS' else fila.origen end, 'PUENTE',
              fila.numero || ' ' || lower(p_estado) || ' por ' || initcap(fila.destino),
              concat_ws(' · ', quien, left(fila.respuesta, 100)),
              '/puente?id=' || fila.id, jsonb_build_object('puente_id', fila.id, 'numero', fila.numero));
    exception when others then
      raise warning 'puente_atender: no se pudo crear el aviso (%)', sqlerrm;
    end;
  end if;
  return fila;
end $$;
revoke execute on function public.puente_atender(uuid, text, text) from public, anon;
grant execute on function public.puente_atender(uuid, text, text) to authenticated;

-- 6. Tiempo real: la bandeja se actualiza sola
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'puente_solicitudes') then
    alter publication supabase_realtime add table public.puente_solicitudes;
  end if;
end $$;

commit;

-- Revisar:
-- select public.puente_mi_modulo();
-- select origen, destino, count(*) from public.puente_reglas group by 1, 2 order by 1, 2;
-- select numero, origen, destino, tipo, estado, creado_por_nombre, atendido_por_nombre from public.puente_solicitudes order by creado_en desc;
