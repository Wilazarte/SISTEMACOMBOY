-- =====================================================================
-- SECOCHA: productos con ficha, datos separados, puente y chat de Logística entre sedes
-- (pedido de Williams 2026-12-08)
--
-- 1. En Secocha cualquier usuario crea productos SIN pedir permiso, pero llena una ficha obligatoria:
--    fecha de creación, precio de compra, precio de venta, motivo y factura de compra (proveedor y archivo
--    opcionales). El producto entra al catálogo maestro único; la ficha queda en productos_altas_sede con la sede.
--    crear_producto_sede() hace todo en una transacción. Arequipa sigue igual (permiso de catálogo o solicitud).
-- 2. Datos separados: el puente y el chat ahora llevan sede. Secocha no ve los envíos ni el chat de Arequipa,
--    ni Arequipa el chat general de Secocha.
-- 3. El ÚNICO puente entre sedes es Logística Arequipa <-> Logística Secocha (tipos con entre_sedes = true).
--    Los usuarios de Secocha solo pueden usar ese camino. El puente interno de Arequipa entre sus 4 módulos no cambia.
-- 4. Chat de Logística entre sedes: canal LOGISTICA_SEDES de chat_mensajes, solo para Logística de las dos
--    sedes (y SOPORTE). El chat general queda por sede.
-- 5. Precios de venta por sede: Arequipa y Secocha tienen cada una su lista (lo existente queda como Arequipa).
--    El precio de venta de la ficha de Secocha entra a la lista de Secocha.
--
-- No borra ni modifica datos existentes (los envíos y mensajes de antes quedan como de Arequipa).
-- Idempotente: se puede correr varias veces. Correr después de 20270120_multi_modulo.sql.
-- =====================================================================

begin;

-- 0. Quién es "Logística" de una sede (no central) -----------------------------------------------------------
-- El administrador de Secocha (rol sucursal) cuenta como Logística de Secocha; también quien tenga Logística o
-- Almacén como módulo (principal o adicional) y esté asignado a Secocha en usuarios_sedes.
create or replace function public.es_logistica_de_sede() returns boolean
language sql stable security definer set search_path = public as $$
  select public.sede_usuario() is not null
     and exists (select 1 from public.perfiles p where p.id = auth.uid()
                  and (p.rol = 'sucursal' or 'LOGISTICA' = any (public.puente_mis_modulos())))
$$;
revoke execute on function public.es_logistica_de_sede() from public, anon;
grant execute on function public.es_logistica_de_sede() to authenticated;

-- Logística de Arequipa (central): su módulo principal o adicional es Logística / Almacén
create or replace function public.es_logistica_central() returns boolean
language sql stable security definer set search_path = public as $$
  select public.sede_usuario() is null and 'LOGISTICA' = any (public.puente_mis_modulos())
$$;
revoke execute on function public.es_logistica_central() from public, anon;
grant execute on function public.es_logistica_central() to authenticated;

-- La sucursal (hoy solo Secocha): la primera sede que no es la central
create or replace function public.sede_sucursal_principal() returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.sedes where not es_central order by created_at limit 1
$$;
grant execute on function public.sede_sucursal_principal() to authenticated;

-- =====================================================================
-- 1. PRODUCTOS CREADOS EN SECOCHA CON FICHA
-- =====================================================================
create table if not exists public.productos_altas_sede (
  id              uuid primary key default gen_random_uuid(),
  sede_id         uuid not null references public.sedes(id),
  producto_id     text not null,                 -- productos_maestro.id
  sku             text,
  nombre          text not null,
  unidad          text,
  fecha           date not null,                 -- fecha de creación que indica el usuario
  moneda          text not null default 'PEN' check (moneda in ('PEN', 'USD')),
  precio_compra   numeric(14, 2) not null check (precio_compra > 0),
  precio_venta    numeric(14, 2) not null check (precio_venta > 0),
  motivo          text not null,
  factura         text not null,                 -- N° de factura de compra
  proveedor_ruc   text,
  proveedor       text,
  adjunto_ref     text,                          -- archivo de la factura (Storage), opcional
  adjunto_nombre  text,
  creado_por      uuid default auth.uid(),
  creado_por_nombre text,
  creado_en       timestamptz not null default now()
);
create index if not exists productos_altas_sede_sede_idx on public.productos_altas_sede (sede_id, creado_en desc);

-- Nombre de la sede para la pantalla
alter table public.productos_altas_sede add column if not exists sede_nombre text;

alter table public.productos_altas_sede enable row level security;
-- Cada sede ve sus fichas; Arequipa (central) y SOPORTE ven todas. Nadie escribe directo ni borra.
drop policy if exists productos_altas_sede_ver on public.productos_altas_sede;
create policy productos_altas_sede_ver on public.productos_altas_sede for select to authenticated
  using (public.sede_usuario() is null or sede_id = public.sede_usuario());
grant select on public.productos_altas_sede to authenticated;
revoke insert, update, delete on public.productos_altas_sede from authenticated, anon;

create or replace function public.crear_producto_sede(
  p_nombre text, p_unidad text, p_marca text, p_categoria text, p_descripcion text,
  p_fecha date, p_moneda text, p_precio_compra numeric, p_precio_venta numeric,
  p_motivo text, p_factura text, p_proveedor_ruc text default null, p_proveedor text default null,
  p_adjunto_ref text default null, p_adjunto_nombre text default null, p_sede uuid default null
) returns public.productos_maestro
language plpgsql security definer set search_path = public as $$
declare
  norm text := public.normalizar_producto(p_nombre);
  propia uuid := public.sede_usuario();
  v_sede uuid;
  existente public.productos_maestro;
  nuevo public.productos_maestro;
  quien text := public.puente_mi_nombre();
  hoy_pe date := (now() at time zone 'America/Lima')::date;
begin
  if auth.uid() is null then raise exception 'Sin sesión.' using errcode = '42501'; end if;
  if exists (select 1 from public.perfiles where id = auth.uid() and coalesce(solo_lectura, false)) then
    raise exception 'Su cuenta es de solo lectura.' using errcode = '42501';
  end if;
  -- Usuario de Secocha: siempre su sede. Central (SOPORTE trabajando en modo Secocha): la sede que manda, si no es la central.
  if propia is not null then
    v_sede := propia;
  elsif p_sede is not null and p_sede <> public.sede_central() and public.es_admin_productos() then
    v_sede := p_sede;
  else
    raise exception 'La ficha de creación es para Secocha. En Arequipa cree el producto con permiso de catálogo o envíe una solicitud.' using errcode = '42501';
  end if;

  if norm = '' then raise exception 'Ingrese el nombre del producto.' using errcode = '22023'; end if;
  if p_fecha is null then raise exception 'Indique la fecha de creación.' using errcode = '22023'; end if;
  if p_fecha > hoy_pe then raise exception 'La fecha de creación no puede ser futura.' using errcode = '22023'; end if;
  if coalesce(p_precio_compra, 0) <= 0 then raise exception 'Indique el precio de compra.' using errcode = '22023'; end if;
  if coalesce(p_precio_venta, 0) <= 0 then raise exception 'Indique el precio de venta.' using errcode = '22023'; end if;
  if length(trim(coalesce(p_motivo, ''))) < 5 then raise exception 'Explique el motivo de creación.' using errcode = '22023'; end if;
  if trim(coalesce(p_factura, '')) = '' then raise exception 'Indique el N° de la factura de compra.' using errcode = '22023'; end if;
  if nullif(trim(coalesce(p_proveedor_ruc, '')), '') is not null and trim(p_proveedor_ruc) !~ '^\d{11}$' then
    raise exception 'El RUC del proveedor debe tener 11 dígitos.' using errcode = '22023';
  end if;

  select p.* into existente from public.productos_maestro p where p.id = public.producto_de_nombre(norm);
  if found then
    raise exception 'PRODUCTO_YA_EXISTE: Ya existe como % (%). Use ese producto.', existente.nombre_display, existente.sku using errcode = '23505';
  end if;

  insert into public.productos_maestro (nombre_normalizado, nombre_display, unidad, marca, categoria, descripcion)
  values (norm, btrim(regexp_replace(p_nombre, '\s+', ' ', 'g')), coalesce(nullif(btrim(p_unidad), ''), 'UND'),
          nullif(btrim(p_marca), ''), nullif(btrim(p_categoria), ''), nullif(btrim(p_descripcion), ''))
  returning * into nuevo;

  insert into public.productos_altas_sede
    (sede_id, sede_nombre, producto_id, sku, nombre, unidad, fecha, moneda, precio_compra, precio_venta, motivo, factura,
     proveedor_ruc, proveedor, adjunto_ref, adjunto_nombre, creado_por_nombre)
  values (v_sede, (select nombre from public.sedes where id = v_sede), nuevo.id::text, nuevo.sku, nuevo.nombre_display, nuevo.unidad,
          p_fecha, case when p_moneda = 'USD' then 'USD' else 'PEN' end, round(p_precio_compra, 2), round(p_precio_venta, 2),
          trim(p_motivo), upper(trim(p_factura)), nullif(trim(coalesce(p_proveedor_ruc, '')), ''),
          nullif(trim(coalesce(p_proveedor, '')), ''), p_adjunto_ref, p_adjunto_nombre, quien);

  -- Precio de venta de la ficha -> lista de precios de ESA sede (la lista está en soles con IGV;
  -- si la ficha está en dólares no se copia: se pone a mano en Precios de venta)
  if p_moneda is distinct from 'USD' and to_regclass('public.precios_venta') is not null then
    begin
      insert into public.precios_venta (sede_id, tipo, clave, producto_id, sku, nombre, unidad, precio, origen, observacion)
      values (v_sede, 'PRODUCTO', upper(regexp_replace(trim(nuevo.nombre_display), '\s+', ' ', 'g')), nuevo.id::text, nuevo.sku,
              nuevo.nombre_display, nuevo.unidad, round(p_precio_venta, 2), 'MANUAL', 'Ficha de creación · ' || upper(trim(p_factura)))
      on conflict (sede_id, tipo, clave) do nothing;
    exception when others then
      raise warning 'crear_producto_sede: no se pudo guardar el precio de venta (%)', sqlerrm;
    end;
  end if;
  return nuevo;
end $$;
revoke execute on function public.crear_producto_sede(text, text, text, text, text, date, text, numeric, numeric, text, text, text, text, text, text, uuid) from public, anon;
grant execute on function public.crear_producto_sede(text, text, text, text, text, date, text, numeric, numeric, text, text, text, text, text, text, uuid) to authenticated;

-- =====================================================================
-- 2. PUENTE: sede de cada envío y único camino entre sedes Logística <-> Logística
-- =====================================================================
alter table public.puente_reglas add column if not exists entre_sedes boolean not null default false;
insert into public.puente_reglas (origen, destino, tipo, etiqueta, exige_referencia, entre_sedes) values
  ('LOGISTICA', 'LOGISTICA', 'REQ_ENTRE_SEDES',      'Requerimiento de mercadería a la otra sede', false, true),
  ('LOGISTICA', 'LOGISTICA', 'ENVIO_MERCADERIA',     'Envío / traslado de mercadería (guía)',     true,  true),
  ('LOGISTICA', 'LOGISTICA', 'CONFIRMA_RECEPCION',   'Confirmación de recepción de mercadería',  true,  true),
  ('LOGISTICA', 'LOGISTICA', 'CONSULTA_STOCK_SEDE',  'Consulta de stock en la otra sede',        false, true),
  ('LOGISTICA', 'LOGISTICA', 'CONSULTA_PROVEEDOR',   'Consulta de proveedor o precio de compra', false, true)
on conflict (origen, destino, tipo) do update set etiqueta = excluded.etiqueta, exige_referencia = excluded.exige_referencia, entre_sedes = true;

alter table public.puente_solicitudes add column if not exists sede_origen uuid references public.sedes(id);
alter table public.puente_solicitudes add column if not exists sede_destino uuid references public.sedes(id);
alter table public.puente_solicitudes add column if not exists sede_origen_nombre text;
alter table public.puente_solicitudes add column if not exists sede_destino_nombre text;
-- Lo enviado antes de esto era todo de Arequipa
update public.puente_solicitudes set sede_origen = public.sede_central() where sede_origen is null;
update public.puente_solicitudes set sede_destino = public.sede_central() where sede_destino is null;
update public.puente_solicitudes s set sede_origen_nombre = (select nombre from public.sedes where id = s.sede_origen) where sede_origen_nombre is null;
update public.puente_solicitudes s set sede_destino_nombre = (select nombre from public.sedes where id = s.sede_destino) where sede_destino_nombre is null;

-- Módulo para la pantalla del puente: en Secocha solo Logística (si le corresponde); en Arequipa, como antes
create or replace function public.puente_mi_modulo_sede() returns text
language sql stable security definer set search_path = public as $$
  select case
    when public.sede_usuario() is null then public.puente_mi_modulo()
    when public.es_logistica_de_sede() then 'LOGISTICA'
    else null
  end
$$;
revoke execute on function public.puente_mi_modulo_sede() from public, anon;
grant execute on function public.puente_mi_modulo_sede() to authenticated;

drop policy if exists puente_solicitudes_ver on public.puente_solicitudes;
create policy puente_solicitudes_ver on public.puente_solicitudes for select to authenticated
  using (
    case
      -- Entre sedes: Logística de cualquiera de las dos sedes involucradas, SOPORTE y GERENCIA
      when sede_origen is distinct from sede_destino then
        (public.sede_usuario() is null and (public.puente_mi_modulo() in ('SOPORTE', 'GERENCIA') or public.es_logistica_central()))
        or (public.sede_usuario() in (sede_origen, sede_destino) and public.es_logistica_de_sede())
      -- Dentro de una sede: solo usuarios de esa sede (Arequipa = central), con las reglas de módulos de siempre
      else
        (case when public.sede_usuario() is null then coalesce(sede_origen, public.sede_central()) = public.sede_central()
              else sede_origen = public.sede_usuario() end)
        and (public.puente_mi_modulo() in ('SOPORTE', 'GERENCIA') or origen = any (public.puente_mis_modulos()) or destino = any (public.puente_mis_modulos()))
    end
  );

create or replace function public.puente_enviar(
  p_origen text, p_destino text, p_tipo text, p_asunto text, p_detalle text default null,
  p_referencia text default null, p_adjunto_ref text default null, p_adjunto_nombre text default null,
  p_prioridad text default 'NORMAL'
) returns public.puente_solicitudes
language plpgsql security definer set search_path = public as $$
declare
  m text := public.puente_mi_modulo();
  propia uuid := public.sede_usuario();
  regla public.puente_reglas;
  fila public.puente_solicitudes;
  quien text := public.puente_mi_nombre();
  v_mod_notif text;
  v_sede_o uuid;
  v_sede_d uuid;
  v_notif uuid;
begin
  select * into regla from public.puente_reglas where origen = p_origen and destino = p_destino and tipo = p_tipo;
  if not found then raise exception 'No permitido: % no puede enviar "%" a %.', p_origen, p_tipo, p_destino; end if;

  if propia is not null then
    -- Usuario de Secocha: SOLO Logística Secocha -> Logística Arequipa
    if not public.es_logistica_de_sede() then raise exception 'En Secocha el puente es solo para Logística.'; end if;
    if not regla.entre_sedes then raise exception 'Desde Secocha solo se envía a Logística de Arequipa.'; end if;
    v_sede_o := propia;
    v_sede_d := public.sede_central();
    m := 'LOGISTICA';
  else
    if m is null or m = 'GERENCIA' then raise exception 'Su cuenta no puede enviar por el puente entre módulos.'; end if;
    -- Cada uno envía desde SU módulo; SOPORTE puede enviar a nombre de cualquiera de los 4
    if m <> 'SOPORTE' and not (p_origen = any (public.puente_mis_modulos())) then
      raise exception 'Solo puede enviar desde sus módulos (%).', array_to_string(public.puente_mis_modulos(), ', ');
    end if;
    v_sede_o := public.sede_central();
    v_sede_d := case when regla.entre_sedes then public.sede_sucursal_principal() else public.sede_central() end;
    if v_sede_d is null then raise exception 'No hay sede Secocha registrada.'; end if;
  end if;

  if trim(coalesce(p_asunto, '')) = '' then raise exception 'Escriba el asunto.'; end if;
  if regla.exige_referencia and trim(coalesce(p_referencia, '')) = '' then
    raise exception '"%" exige el N° del documento (OC, NP, OD, OP, guía o comprobante).', regla.etiqueta;
  end if;

  insert into public.puente_solicitudes
    (numero, origen, destino, tipo, asunto, detalle, referencia, adjunto_ref, adjunto_nombre, prioridad, creado_por_nombre, historial,
     sede_origen, sede_destino, sede_origen_nombre, sede_destino_nombre)
  values (
    'PTE-' || lpad(nextval('public.puente_numero_seq')::text, 4, '0') || '-' || to_char(now() at time zone 'America/Lima', 'YYYY'),
    p_origen, p_destino, p_tipo, trim(p_asunto), nullif(trim(coalesce(p_detalle, '')), ''),
    nullif(upper(trim(coalesce(p_referencia, ''))), ''), p_adjunto_ref, p_adjunto_nombre,
    case when p_prioridad = 'URGENTE' then 'URGENTE' else 'NORMAL' end, quien,
    jsonb_build_array(jsonb_build_object('fecha', now(), 'accion', 'ENVIADA', 'persona', quien, 'modulo', m)),
    v_sede_o, v_sede_d, (select nombre from public.sedes where id = v_sede_o), (select nombre from public.sedes where id = v_sede_d)
  ) returning * into fila;

  -- Aviso en la campana del módulo destino, en la SEDE destino (Comercial usa el módulo VENTAS de notificaciones)
  v_mod_notif := case p_destino when 'COMERCIAL' then 'VENTAS' else p_destino end;
  begin
    insert into public.notificaciones (modulo, tipo, titulo, mensaje, href, datos)
    values (v_mod_notif, 'PUENTE', fila.numero || ' · ' || regla.etiqueta,
            concat_ws(' · ', 'De ' || initcap(p_origen) || case when regla.entre_sedes then ' ' || coalesce(fila.sede_origen_nombre, '') else '' end,
                      quien, fila.referencia, left(fila.asunto, 80)),
            '/puente?id=' || fila.id, jsonb_build_object('puente_id', fila.id, 'numero', fila.numero))
    returning id into v_notif;
    -- El trigger asignar_sede pone la sede de quien envía; el aviso va a la sede destino
    update public.notificaciones set sede_id = v_sede_d where id = v_notif;
  exception when others then
    raise warning 'puente_enviar: no se pudo crear el aviso (%)', sqlerrm;
  end;
  return fila;
end $$;
revoke execute on function public.puente_enviar(text, text, text, text, text, text, text, text, text) from public, anon;
grant execute on function public.puente_enviar(text, text, text, text, text, text, text, text, text) to authenticated;

create or replace function public.puente_atender(p_id uuid, p_estado text, p_respuesta text default null)
returns public.puente_solicitudes
language plpgsql security definer set search_path = public as $$
declare
  m text := public.puente_mi_modulo();
  propia uuid := public.sede_usuario();
  fila public.puente_solicitudes;
  quien text := public.puente_mi_nombre();
  entre boolean;
  v_notif uuid;
begin
  if p_estado not in ('RECIBIDA', 'ATENDIDA', 'RECHAZADA') then raise exception 'Estado no válido.'; end if;
  select * into fila from public.puente_solicitudes where id = p_id for update;
  if not found then raise exception 'Envío no encontrado.'; end if;
  entre := fila.sede_origen is distinct from fila.sede_destino;

  if entre then
    -- Atiende la Logística de la sede que recibe (o SOPORTE)
    if propia is not null then
      if not (public.es_logistica_de_sede() and propia = fila.sede_destino) then
        raise exception 'Solo Logística de % atiende este envío.', coalesce(fila.sede_destino_nombre, 'la sede destino');
      end if;
      m := 'LOGISTICA';
    elsif m is distinct from 'SOPORTE' and not (public.es_logistica_central() and fila.sede_destino = public.sede_central()) then
      raise exception 'Solo Logística de % atiende este envío.', coalesce(fila.sede_destino_nombre, 'la sede destino');
    end if;
  else
    if propia is not null and propia is distinct from fila.sede_destino then raise exception 'Envío de otra sede.'; end if;
    if m is distinct from 'SOPORTE' and not (fila.destino = any (public.puente_mis_modulos())) then
      raise exception 'Solo el módulo destino (%) puede atender este envío.', fila.destino;
    end if;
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

  -- Aviso de vuelta al módulo (y sede) que envió, cuando se cierra
  if p_estado <> 'RECIBIDA' then
    begin
      insert into public.notificaciones (modulo, tipo, titulo, mensaje, href, datos)
      values (case fila.origen when 'COMERCIAL' then 'VENTAS' else fila.origen end, 'PUENTE',
              fila.numero || ' ' || lower(p_estado) || ' por ' || initcap(fila.destino) || case when entre then ' ' || coalesce(fila.sede_destino_nombre, '') else '' end,
              concat_ws(' · ', quien, left(fila.respuesta, 100)),
              '/puente?id=' || fila.id, jsonb_build_object('puente_id', fila.id, 'numero', fila.numero))
      returning id into v_notif;
      update public.notificaciones set sede_id = coalesce(fila.sede_origen, public.sede_central()) where id = v_notif;
    exception when others then
      raise warning 'puente_atender: no se pudo crear el aviso (%)', sqlerrm;
    end;
  end if;
  return fila;
end $$;
revoke execute on function public.puente_atender(uuid, text, text) from public, anon;
grant execute on function public.puente_atender(uuid, text, text) to authenticated;

-- =====================================================================
-- 3. CHAT: general por sede + canal de Logística entre sedes
-- =====================================================================
alter table public.chat_mensajes add column if not exists sede_id uuid references public.sedes(id);
alter table public.chat_mensajes add column if not exists canal text not null default 'GENERAL';
alter table public.chat_mensajes drop constraint if exists chat_mensajes_canal_chk;
alter table public.chat_mensajes add constraint chat_mensajes_canal_chk check (canal in ('GENERAL', 'LOGISTICA_SEDES'));
-- Lo escrito antes era del chat de Arequipa
update public.chat_mensajes set sede_id = public.sede_central() where sede_id is null;
alter table public.chat_mensajes alter column sede_id set default public.mi_sede();
create index if not exists chat_mensajes_canal_idx on public.chat_mensajes (canal, sede_id, creado desc);

-- ¿Puede leer / escribir en el chat de Logística entre sedes?
create or replace function public.chat_logistica_sedes() returns boolean
language sql stable security definer set search_path = public as $$
  select public.es_logistica_de_sede() or public.es_logistica_central()
      or (public.sede_usuario() is null and public.puente_mi_modulo() = 'SOPORTE')
$$;
revoke execute on function public.chat_logistica_sedes() from public, anon;
grant execute on function public.chat_logistica_sedes() to authenticated;

drop policy if exists chat_leer on public.chat_mensajes;
create policy chat_leer on public.chat_mensajes for select to authenticated using (
  case canal
    when 'LOGISTICA_SEDES' then public.chat_logistica_sedes()
    -- General: cada sede su chat; SOPORTE (central) ve también el de Secocha
    else sede_id = public.mi_sede() or (public.sede_usuario() is null and public.puente_mi_modulo() = 'SOPORTE')
  end
);

drop policy if exists chat_escribir on public.chat_mensajes;
create policy chat_escribir on public.chat_mensajes for insert to authenticated with check (
  user_id = auth.uid() and fijado = false
  and (sede_id = public.mi_sede() or (public.sede_usuario() is null and public.puente_mi_modulo() = 'SOPORTE'))
  and (canal = 'GENERAL' or (canal = 'LOGISTICA_SEDES' and public.chat_logistica_sedes()))
);

-- Fijar solo mensajes que uno puede ver
create or replace function public.chat_fijar(p_id uuid, p_fijar boolean)
returns void language plpgsql security definer set search_path = public as $$
declare
  quien text;
  m public.chat_mensajes;
begin
  if auth.uid() is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  select * into m from public.chat_mensajes where id = p_id;
  if not found then return; end if;
  if m.canal = 'LOGISTICA_SEDES' and not public.chat_logistica_sedes() then raise exception 'Sin acceso a este chat.' using errcode = '42501'; end if;
  if m.canal = 'GENERAL' and m.sede_id is distinct from public.mi_sede()
     and not (public.sede_usuario() is null and public.puente_mi_modulo() = 'SOPORTE') then
    raise exception 'Sin acceso a este chat.' using errcode = '42501';
  end if;
  select coalesce(nullif(p.nombre_completo, ''), p.nombre, p.email, auth.uid()::text) into quien
    from (select (to_jsonb(x) ->> 'nombre_completo') as nombre_completo, (to_jsonb(x) ->> 'nombre') as nombre, (to_jsonb(x) ->> 'email') as email
            from public.perfiles x where x.id = auth.uid()) p;
  update public.chat_mensajes
     set fijado = p_fijar,
         fijado_por = case when p_fijar then coalesce(quien, auth.uid()::text) end,
         fijado_en = case when p_fijar then now() end
   where id = p_id;
end $$;
revoke all on function public.chat_fijar(uuid, boolean) from public;
grant execute on function public.chat_fijar(uuid, boolean) to authenticated;

-- =====================================================================
-- 4. PRECIOS DE VENTA POR SEDE (Williams 2026-12-08: "el precio es distinto en ambas sedes")
--    Cada sede tiene su propia lista: la misma clave (producto o equipo) puede tener un precio en Arequipa y otro
--    en Secocha. Lo que ya existe queda como lista de Arequipa. Secocha solo ve y edita la suya.
-- =====================================================================
alter table public.precios_venta add column if not exists sede_id uuid references public.sedes(id);
update public.precios_venta set sede_id = public.sede_central() where sede_id is null;
alter table public.precios_venta alter column sede_id set default public.mi_sede();
alter table public.precios_venta alter column sede_id set not null;

-- La clave única pasa de (tipo, clave) a (sede, tipo, clave)
do $$
declare c text;
begin
  for c in select conname from pg_constraint
            where conrelid = 'public.precios_venta'::regclass and contype = 'u'
              and pg_get_constraintdef(oid) ilike 'UNIQUE (tipo, clave)' loop
    execute format('alter table public.precios_venta drop constraint %I', c);
  end loop;
end $$;
create unique index if not exists precios_venta_sede_tipo_clave on public.precios_venta (sede_id, tipo, clave);

-- Un usuario de Secocha siempre graba en su sede
drop trigger if exists asignar_sede on public.precios_venta;
create trigger asignar_sede before insert or update on public.precios_venta for each row execute function public.asignar_sede('columna');

drop policy if exists sede_isolation on public.precios_venta;
create policy sede_isolation on public.precios_venta as restrictive for all to authenticated
  using ((select public.sede_usuario()) is null or sede_id = (select public.sede_usuario()))
  with check ((select public.sede_usuario()) is null or sede_id = (select public.sede_usuario()));

-- Historial y precios por tipo de cliente: solo los de precios que el usuario ve
do $$
begin
  if to_regclass('public.precios_venta_historial') is not null then
    drop policy if exists sede_isolation on public.precios_venta_historial;
    create policy sede_isolation on public.precios_venta_historial as restrictive for select to authenticated
      using (exists (select 1 from public.precios_venta p where p.id = precio_id));
  end if;
  if to_regclass('public.precios_venta_niveles') is not null then
    drop policy if exists sede_isolation on public.precios_venta_niveles;
    create policy sede_isolation on public.precios_venta_niveles as restrictive for select to authenticated
      using (exists (select 1 from public.precios_venta p where p.id = precio_id));
  end if;
end $$;

-- El administrador de Secocha también guarda los precios de su sede
create or replace function public.pv_puede_editar() returns boolean language sql stable security definer set search_path = public as $$
  select public.mi_rol() in ('creador', 'soporte', 'admin', 'logistica', 'ventas', 'tesoreria', 'finanzas', 'sucursal')
     and not coalesce((select (to_jsonb(p) ->> 'solo_lectura')::boolean from public.perfiles p where p.id = auth.uid()), false);
$$;
revoke execute on function public.pv_puede_editar() from public, anon;
grant execute on function public.pv_puede_editar() to authenticated;

-- Precio por tipo de cliente: solo sobre precios de la propia sede
do $$
begin
  if to_regclass('public.precios_venta_niveles') is null then return; end if;
  execute $f$
create or replace function public.pv_nivel_guardar(p_precio_id uuid, p_tipo text, p_precio numeric) returns jsonb
language plpgsql security definer set search_path = public as $b$
declare pv public.precios_venta; ant numeric; nombre_tipo text; usr text := public.pv_usuario();
begin
  if not public.pv_puede_editar() then raise exception 'Su perfil no puede cambiar precios de venta.' using errcode = '42501'; end if;
  if p_precio is null or p_precio < 0 then raise exception 'El precio debe ser cero o mayor.'; end if;
  select * into pv from public.precios_venta where id = p_precio_id;
  if not found then raise exception 'El precio de venta no existe.'; end if;
  if not public.puede_ver_sede(pv.sede_id) then raise exception 'Ese precio es de otra sede.' using errcode = '42501'; end if;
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
end $b$;$f$;
  execute $f$
create or replace function public.pv_nivel_quitar(p_precio_id uuid, p_tipo text) returns void
language plpgsql security definer set search_path = public as $b$
declare pv public.precios_venta; ant numeric; usr text := public.pv_usuario();
begin
  if not public.pv_puede_editar() then raise exception 'Su perfil no puede cambiar precios de venta.' using errcode = '42501'; end if;
  select * into pv from public.precios_venta where id = p_precio_id;
  if not found then return; end if;
  if not public.puede_ver_sede(pv.sede_id) then raise exception 'Ese precio es de otra sede.' using errcode = '42501'; end if;
  select precio into ant from public.precios_venta_niveles where precio_id = p_precio_id and tipo_codigo = p_tipo;
  if ant is null then return; end if;
  delete from public.precios_venta_niveles where precio_id = p_precio_id and tipo_codigo = p_tipo;
  insert into public.precios_venta_historial (precio_id, tipo, clave, nombre, precio_anterior, precio_nuevo, origen, hoja_costo, costo_unitario, margen, observacion, usuario)
  values (pv.id, pv.tipo, pv.clave, pv.nombre, ant, pv.precio, pv.origen, pv.hoja_costo, pv.costo_unitario, pv.margen,
          'Precio por tipo de cliente quitado: ' || p_tipo, usr);
end $b$;$f$;
end $$;

commit;

-- Control (solo lectura): reglas entre sedes y columnas nuevas
select origen, destino, tipo, etiqueta, entre_sedes from public.puente_reglas where entre_sedes order by tipo;
select canal, count(*) as mensajes from public.chat_mensajes group by canal;
select (select nombre from public.sedes s where s.id = p.sede_id) as sede, count(*) as precios from public.precios_venta p group by 1;
