-- =====================================================================
-- 20270310: Puente, avisos y chat por ÁREA (Williams 2026-12-30)
--
-- Logística y Almacén, y Tesorería, Contabilidad y Planilla ya tienen menús separados. Aquí cada área pasa a tener
-- también su propio buzón en el puente, sus avisos y sus solicitudes del chat:
--   COMERCIAL · LOGISTICA · ALMACEN · PRODUCCION · FINANZAS (= Tesorería) · CONTABILIDAD · PLANILLA · GERENCIA
--
-- Correr en Supabase > SQL Editor DESPUÉS de 20270309_contabilidad_separada.sql. Se puede correr más de una vez.
-- No borra envíos, mensajes ni avisos. Los envíos y solicitudes ANTERIORES (area_nueva = false) los siguen viendo y
-- atendiendo los mismos de antes (Logística y Almacén juntos; las tres áreas de Finanzas juntas).
-- Solo cambia datos en: la lista de reglas del puente (configuración) y los avisos SIN LEER de "validar costo", que
-- pasan de Tesorería a Contabilidad.
-- puente_mi_modulo() y puente_mis_modulos() NO cambian: las usan los registros de cada módulo.
-- =====================================================================

begin;

do $$
begin
  if to_regprocedure('public.es_logistica_de_sede()') is null or to_regprocedure('public.chat_atender(uuid)') is null
     or to_regprocedure('public.puede_ver_aviso(text, uuid)') is null then
    raise exception 'Faltan SQL anteriores: corra primero 20270121, 20270127, 20270130 y 20270309.';
  end if;
end $$;

-- 1. Área del usuario ---------------------------------------------------------------------------------------
-- El rol manda en Almacén y Planilla: sus cuentas tienen modulo_asignado LOGISTICA y FINANZAS.
create or replace function public.area_de(p_rol text, p_modulo text, p_admin boolean) returns text
language sql immutable as $$
  select case
    when coalesce(p_admin, false) or p_rol in ('creador', 'soporte') then 'SOPORTE'
    when p_rol = 'gerencia' then 'GERENCIA'
    when p_rol = 'sucursal' then null
    when p_rol = 'almacen' then 'ALMACEN'
    when p_rol = 'planilla' then 'PLANILLA'
    when p_rol = 'contabilidad' or upper(coalesce(p_modulo, '')) = 'CONTABILIDAD' then 'CONTABILIDAD'
    when p_rol = 'ventas' or upper(coalesce(p_modulo, '')) in ('VENTAS', 'COMERCIAL') then 'COMERCIAL'
    when upper(coalesce(p_modulo, '')) = 'ALMACEN' then 'ALMACEN'
    when p_rol = 'logistica' or upper(coalesce(p_modulo, '')) = 'LOGISTICA' then 'LOGISTICA'
    when p_rol = 'produccion' or upper(coalesce(p_modulo, '')) = 'PRODUCCION' then 'PRODUCCION'
    when p_rol in ('tesoreria', 'finanzas') or upper(coalesce(p_modulo, '')) in ('FINANZAS', 'TESORERIA') then 'FINANZAS'
    else null
  end;
$$;

create or replace function public.nombre_area(p_area text) returns text
language sql immutable as $$
  select case p_area when 'COMERCIAL' then 'Comercial' when 'LOGISTICA' then 'Logística' when 'ALMACEN' then 'Almacén'
                     when 'PRODUCCION' then 'Producción' when 'FINANZAS' then 'Tesorería' when 'CONTABILIDAD' then 'Contabilidad'
                     when 'PLANILLA' then 'Planilla' when 'GERENCIA' then 'Gerencia' when 'SOPORTE' then 'Soporte'
                     else initcap(p_area) end;
$$;

create or replace function public.mi_area() returns text
language sql stable security definer set search_path = public as $$
  select public.area_de(p.rol, p.modulo_asignado, p.es_admin) from public.perfiles p where p.id = auth.uid();
$$;
revoke execute on function public.mi_area() from public, anon;
grant execute on function public.mi_area() to authenticated;

-- Principal (primero) y adicionales
create or replace function public.mis_areas() returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_remove(array[public.mi_area()] || array(
    select case r when 'ventas' then 'COMERCIAL' when 'logistica' then 'LOGISTICA' when 'almacen' then 'ALMACEN'
                  when 'produccion' then 'PRODUCCION' when 'tesoreria' then 'FINANZAS' when 'contabilidad' then 'CONTABILIDAD'
                  when 'planilla' then 'PLANILLA' end
      from public.perfiles p, unnest(coalesce(p.roles_extra, '{}')) r where p.id = auth.uid()), null), '{}');
$$;
revoke execute on function public.mis_areas() from public, anon;
grant execute on function public.mis_areas() to authenticated;

-- 2. Puente ---------------------------------------------------------------------------------------------------
alter table public.puente_solicitudes add column if not exists area_nueva boolean not null default false;

-- Lo que cambia de área: se quita la regla anterior y se pone la nueva (matriz igual a lib/puente.ts)
delete from public.puente_reglas where (origen, destino, tipo) in (
  ('COMERCIAL', 'LOGISTICA', 'ORDEN_DESPACHO'), ('COMERCIAL', 'LOGISTICA', 'CONSULTA_STOCK'),
  ('COMERCIAL', 'FINANZAS', 'SOLICITUD_NOTA_CREDITO'),
  ('LOGISTICA', 'COMERCIAL', 'AVISO_STOCK'), ('LOGISTICA', 'COMERCIAL', 'AVISO_DESPACHO'),
  ('LOGISTICA', 'PRODUCCION', 'AVISO_MATERIAL'),
  ('PRODUCCION', 'LOGISTICA', 'REQUERIMIENTO_MATERIAL'), ('PRODUCCION', 'LOGISTICA', 'AVISO_PT_TERMINADO'),
  ('PRODUCCION', 'FINANZAS', 'COSTO_PRODUCCION'), ('FINANZAS', 'PRODUCCION', 'OBSERVACION_COSTO'),
  ('FINANZAS', 'GERENCIA', 'BALANCE'), ('FINANZAS', 'GERENCIA', 'EEFF'));
insert into public.puente_reglas (origen, destino, tipo, etiqueta, exige_referencia) values
  ('COMERCIAL', 'ALMACEN', 'ORDEN_DESPACHO', 'Orden de despacho', true),
  ('COMERCIAL', 'ALMACEN', 'CONSULTA_STOCK', 'Consulta de stock y plazo de entrega', false),
  ('COMERCIAL', 'CONTABILIDAD', 'SOLICITUD_NOTA_CREDITO', 'Solicitud de nota de crédito o devolución', true),
  ('LOGISTICA', 'ALMACEN', 'AVISO_LLEGADA', 'Aviso de llegada de mercadería (OC o guía)', true),
  ('ALMACEN', 'LOGISTICA', 'SOLICITUD_REPOSICION', 'Solicitud de reposición de stock', false),
  ('ALMACEN', 'LOGISTICA', 'DIFERENCIA_RECEPCION', 'Faltante o daño en la recepción', true),
  ('ALMACEN', 'COMERCIAL', 'AVISO_STOCK', 'Aviso de stock disponible', false),
  ('ALMACEN', 'COMERCIAL', 'AVISO_DESPACHO', 'Aviso de despacho listo / entregado', true),
  ('ALMACEN', 'PRODUCCION', 'AVISO_MATERIAL', 'Aviso de material entregado a producción', false),
  ('PRODUCCION', 'ALMACEN', 'REQUERIMIENTO_MATERIAL', 'Requerimiento de materiales', false),
  ('PRODUCCION', 'ALMACEN', 'AVISO_PT_TERMINADO', 'Aviso de producto terminado para almacén', true),
  ('PRODUCCION', 'CONTABILIDAD', 'COSTO_PRODUCCION', 'Costo de producción para validar', true),
  ('CONTABILIDAD', 'PRODUCCION', 'OBSERVACION_COSTO', 'Costo validado u observado', true),
  ('FINANZAS', 'CONTABILIDAD', 'SUSTENTO_PAGO', 'Sustento de pago o cobro para registrar', true),
  ('CONTABILIDAD', 'FINANZAS', 'OBSERVACION_SUSTENTO', 'Observación a un sustento de pago', true),
  ('CONTABILIDAD', 'FINANZAS', 'SOLICITUD_PAGO_IMPUESTO', 'Solicitud de pago de impuestos', true),
  ('PLANILLA', 'FINANZAS', 'SOLICITUD_PAGO_PLANILLA', 'Solicitud de pago de planilla (solo el total del periodo)', true),
  ('FINANZAS', 'PLANILLA', 'AVISO_PAGO_PLANILLA', 'Aviso de planilla pagada', true),
  ('PLANILLA', 'CONTABILIDAD', 'RESUMEN_PLANILLA', 'Resumen de planilla para registrar (solo totales)', true),
  ('CONTABILIDAD', 'GERENCIA', 'BALANCE', 'Balance general', false),
  ('CONTABILIDAD', 'GERENCIA', 'EEFF', 'Estados financieros', false)
on conflict (origen, destino, tipo) do update set etiqueta = excluded.etiqueta, exige_referencia = excluded.exige_referencia;

-- ¿Es de una de mis áreas? Los envíos anteriores se reparten como antes (módulos juntos)
create or replace function public.puente_es_mio(p_area text, p_nueva boolean) returns boolean
language sql stable security definer set search_path = public as $$
  select case when p_nueva then coalesce(p_area = any (public.mis_areas()), false)
              else coalesce(p_area = any (public.puente_mis_modulos()), false) end;
$$;
revoke execute on function public.puente_es_mio(text, boolean) from public, anon;
grant execute on function public.puente_es_mio(text, boolean) to authenticated;

-- Áreas con las que el usuario trabaja en la pantalla del puente (en otra sede, solo Logística)
create or replace function public.puente_mis_areas_sede() returns text[]
language sql stable security definer set search_path = public as $$
  select case when public.sede_usuario() is null then public.mis_areas()
              when public.es_logistica_de_sede() then array['LOGISTICA'] else '{}'::text[] end;
$$;
revoke execute on function public.puente_mis_areas_sede() from public, anon;
grant execute on function public.puente_mis_areas_sede() to authenticated;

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
        and (public.puente_mi_modulo() in ('SOPORTE', 'GERENCIA') or public.puente_es_mio(origen, area_nueva) or public.puente_es_mio(destino, area_nueva))
    end
  );

create or replace function public.puente_enviar(
  p_origen text, p_destino text, p_tipo text, p_asunto text, p_detalle text default null,
  p_referencia text default null, p_adjunto_ref text default null, p_adjunto_nombre text default null,
  p_prioridad text default 'NORMAL'
) returns public.puente_solicitudes
language plpgsql security definer set search_path = public as $$
declare
  m text := public.mi_area();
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
  if not found then raise exception 'No permitido: % no puede enviar "%" a %.', public.nombre_area(p_origen), p_tipo, public.nombre_area(p_destino); end if;

  if propia is not null then
    -- Usuario de Secocha: SOLO Logística Secocha -> Logística Arequipa
    if not public.es_logistica_de_sede() then raise exception 'En Secocha el puente es solo para Logística.'; end if;
    if not regla.entre_sedes then raise exception 'Desde Secocha solo se envía a Logística de Arequipa.'; end if;
    v_sede_o := propia;
    v_sede_d := public.sede_central();
    m := 'LOGISTICA';
  else
    if m is null or m = 'GERENCIA' then raise exception 'Su cuenta no puede enviar por el puente entre módulos.'; end if;
    -- Cada uno envía desde SU módulo; SOPORTE puede enviar a nombre de cualquier área
    if m <> 'SOPORTE' and not (p_origen = any (public.mis_areas())) then
      raise exception 'Solo puede enviar desde sus módulos (%).', array_to_string(public.mis_areas(), ', ');
    end if;
    if m <> 'SOPORTE' then m := p_origen; end if;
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
     sede_origen, sede_destino, sede_origen_nombre, sede_destino_nombre, area_nueva)
  values (
    'PTE-' || lpad(nextval('public.puente_numero_seq')::text, 4, '0') || '-' || to_char(now() at time zone 'America/Lima', 'YYYY'),
    p_origen, p_destino, p_tipo, trim(p_asunto), nullif(trim(coalesce(p_detalle, '')), ''),
    nullif(upper(trim(coalesce(p_referencia, ''))), ''), p_adjunto_ref, p_adjunto_nombre,
    case when p_prioridad = 'URGENTE' then 'URGENTE' else 'NORMAL' end, quien,
    jsonb_build_array(jsonb_build_object('fecha', now(), 'accion', 'ENVIADA', 'persona', quien, 'modulo', m)),
    v_sede_o, v_sede_d, (select nombre from public.sedes where id = v_sede_o), (select nombre from public.sedes where id = v_sede_d), true
  ) returning * into fila;

  -- Aviso en la campana del módulo destino, en la SEDE destino (Comercial usa el módulo VENTAS de notificaciones)
  v_mod_notif := case p_destino when 'COMERCIAL' then 'VENTAS' else p_destino end;
  begin
    insert into public.notificaciones (modulo, tipo, titulo, mensaje, href, datos)
    values (v_mod_notif, 'PUENTE', fila.numero || ' · ' || regla.etiqueta,
            concat_ws(' · ', 'De ' || public.nombre_area(p_origen) || case when regla.entre_sedes then ' ' || coalesce(fila.sede_origen_nombre, '') else '' end,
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

create or replace function public.puente_atender(p_id uuid, p_estado text, p_respuesta text default null)
returns public.puente_solicitudes
language plpgsql security definer set search_path = public as $$
declare
  m text := public.mi_area();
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
    if m is distinct from 'SOPORTE' then
      if not public.puente_es_mio(fila.destino, fila.area_nueva) then
        raise exception 'Solo el área destino (%) puede atender este envío.', public.nombre_area(fila.destino);
      end if;
      if fila.area_nueva then m := fila.destino; end if;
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
              fila.numero || ' ' || lower(p_estado) || ' por ' || public.nombre_area(fila.destino) || case when entre then ' ' || coalesce(fila.sede_destino_nombre, '') else '' end,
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

-- 3. Avisos ---------------------------------------------------------------------------------------------------
-- Cada área recibe los suyos: Almacén ya no recibe los de Logística, ni Contabilidad y Planilla los de Tesorería.
create or replace function public.mis_modulos_notif() returns text[]
language sql stable security definer set search_path = public as $$
  select case when public.mi_modulo_notif() = 'SOPORTE' then array['SOPORTE']
              else array(select distinct case a when 'COMERCIAL' then 'VENTAS' else a end from unnest(public.mis_areas()) a) end;
$$;
revoke execute on function public.mis_modulos_notif() from public, anon;
grant execute on function public.mis_modulos_notif() to authenticated, service_role;

-- Gerencia ve los del puente (sin asignar); los de costos van a cada persona y no se repiten
create or replace function public.puede_ver_aviso(p_modulo text, p_asignado uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(p_asignado = auth.uid(), false)
      or coalesce(p_modulo = any (public.mis_modulos_notif()) and (p_modulo <> 'GERENCIA' or p_asignado is null), false)
      or 'SOPORTE' = any (public.mis_modulos_notif());
$$;
revoke execute on function public.puede_ver_aviso(text, uuid) from public, anon;
grant execute on function public.puede_ver_aviso(text, uuid) to authenticated, service_role;

create or replace function public.pc_notificar(p_modulo text, p_titulo text, p_mensaje text, p_orden uuid)
returns void language plpgsql security definer set search_path = public as $$
declare o record; href text; u record;
begin
  -- El costo lo valida Contabilidad (Williams 2026-12-30); antes el aviso iba a Finanzas
  if p_modulo = 'FINANZAS' then p_modulo := 'CONTABILIDAD'; end if;
  p_mensaje := replace(p_mensaje, 'Tesorería', 'Contabilidad');
  if to_regclass('public.notificaciones') is null then return; end if;
  select codigo, orden_produccion_id into o from public.production_orders where id = p_orden;
  href := case p_modulo when 'CONTABILIDAD' then '/finanzas/costos-produccion' when 'GERENCIA' then '/gerencia/costos-produccion' else '/produccion/costos' end
          || '?hoja=' || o.codigo;
  if p_modulo = 'GERENCIA' then
    for u in select id from public.perfiles where rol = 'gerencia' loop
      insert into public.notificaciones (modulo, tipo, titulo, mensaje, asignado_a, href, datos)
      values ('GERENCIA', 'COSTO_PRODUCCION', p_titulo, p_mensaje, u.id, href, jsonb_build_object('hoja', o.codigo, 'op', o.orden_produccion_id));
    end loop;
  else
    insert into public.notificaciones (modulo, tipo, titulo, mensaje, href, datos)
    values (p_modulo, 'COSTO_PRODUCCION', p_titulo, p_mensaje, href, jsonb_build_object('hoja', o.codigo, 'op', o.orden_produccion_id));
  end if;
exception when others then
  raise warning 'pc_notificar: %', sqlerrm;   -- un aviso nunca bloquea el flujo
end $$;
revoke execute on function public.pc_notificar(text, text, text, uuid) from public, anon, authenticated;

update public.notificaciones set modulo = 'CONTABILIDAD'
 where tipo = 'COSTO_PRODUCCION' and modulo = 'FINANZAS' and not leida;

-- 4. Chat: solicitudes a cada área ------------------------------------------------------------------------------
alter table public.chat_mensajes add column if not exists area_nueva boolean not null default false;

create or replace function public.chat_solicitud_para_mi(p_destino text, p_nueva boolean) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.mi_area() = 'SOPORTE', false)
      or case when p_nueva then coalesce(p_destino = any (public.mis_areas()), false)
              else coalesce(p_destino = any (public.puente_mis_modulos()), false) end;
$$;
revoke execute on function public.chat_solicitud_para_mi(text, boolean) from public, anon;
grant execute on function public.chat_solicitud_para_mi(text, boolean) to authenticated;

create or replace function public.chat_mensajes_alias() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.alias is null then
    select p.alias into new.alias from public.perfiles p where p.id = coalesce(new.user_id, auth.uid());
  end if;
  -- Solicitud nueva: el destino es un área (Almacén, Contabilidad, Planilla…), no el módulo de antes
  new.area_nueva := (new.canal = 'SOLICITUD');
  return new;
end $$;

drop policy if exists chat_leer on public.chat_mensajes;
create policy chat_leer on public.chat_mensajes for select to authenticated using (
  case canal
    when 'LOGISTICA_SEDES' then public.chat_logistica_sedes()
    -- Privado: solo quien lo envía y quien lo recibe
    when 'PRIVADO' then user_id = auth.uid() or destinatario_id = auth.uid()
    -- Solicitud: quien la envía, el módulo destino y SOPORTE
    when 'SOLICITUD' then user_id = auth.uid() or public.chat_solicitud_para_mi(destino_modulo, area_nueva)
    -- General: cada sede su chat; SOPORTE (central) ve también el de Secocha
    else sede_id = public.mi_sede() or (public.sede_usuario() is null and public.puente_mi_modulo() = 'SOPORTE')
  end
);

drop policy if exists chat_escribir on public.chat_mensajes;
create policy chat_escribir on public.chat_mensajes for insert to authenticated with check (
  user_id = auth.uid() and fijado = false and atendida = false
  and case canal
    when 'LOGISTICA_SEDES' then public.chat_logistica_sedes()
    when 'PRIVADO' then destinatario_id is not null and destinatario_id <> auth.uid()
    -- Solicitud: cualquier usuario con módulo le pide algo a OTRO módulo (p. ej. Logística → Finanzas)
    when 'SOLICITUD' then public.mi_area() is not null and destino_modulo <> public.mi_area()
         and destino_modulo in ('COMERCIAL', 'LOGISTICA', 'ALMACEN', 'PRODUCCION', 'FINANZAS', 'CONTABILIDAD', 'PLANILLA', 'GERENCIA')
    else (sede_id = public.mi_sede() or (public.sede_usuario() is null and public.puente_mi_modulo() = 'SOPORTE'))
  end
);

create or replace function public.chat_atender(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  m public.chat_mensajes;
  quien text;
begin
  if auth.uid() is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  select * into m from public.chat_mensajes where id = p_id;
  if not found or m.canal <> 'SOLICITUD' then
    raise exception 'Esa solicitud no existe.';
  end if;
  if m.atendida then return; end if;
  if not public.chat_solicitud_para_mi(m.destino_modulo, m.area_nueva) then
    raise exception 'Solo la atiende el módulo destino.' using errcode = '42501';
  end if;
  select coalesce(nullif(p.nombre_completo, ''), p.alias, auth.uid()::text) into quien
    from public.perfiles p where p.id = auth.uid();
  update public.chat_mensajes set atendida = true, atendida_por = quien, atendida_en = now() where id = p_id;
end $$;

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
  if m.canal = 'PRIVADO' and auth.uid() not in (m.user_id, m.destinatario_id) then raise exception 'Sin acceso a este chat.' using errcode = '42501'; end if;
  if m.canal = 'SOLICITUD' and auth.uid() <> m.user_id and not public.chat_solicitud_para_mi(m.destino_modulo, m.area_nueva) then
    raise exception 'Sin acceso a este chat.' using errcode = '42501';
  end if;
  if m.canal = 'GENERAL' and m.sede_id is distinct from public.mi_sede()
     and not (public.sede_usuario() is null and public.puente_mi_modulo() = 'SOPORTE') then
    raise exception 'Sin acceso a este chat.' using errcode = '42501';
  end if;
  select coalesce(nullif(p.nombre_completo, ''), p.alias, p.email, auth.uid()::text) into quien
    from (select (to_jsonb(x) ->> 'nombre_completo') as nombre_completo, (to_jsonb(x) ->> 'alias') as alias, (to_jsonb(x) ->> 'email') as email
            from public.perfiles x where x.id = auth.uid()) p;
  update public.chat_mensajes
     set fijado = p_fijar,
         fijado_por = case when p_fijar then coalesce(quien, auth.uid()::text) end,
         fijado_en = case when p_fijar then now() end
   where id = p_id;
end $$;

-- Contactos: el área de cada persona, no el módulo antiguo
create or replace function public.chat_contactos()
returns table (id uuid, alias text, nombre text, modulo text)
language sql stable security definer set search_path = public as $$
  select p.id, p.alias, p.nombre_completo, coalesce(public.area_de(p.rol, p.modulo_asignado, p.es_admin), nullif(p.modulo_asignado, ''), p.rol)
    from public.perfiles p
   where auth.uid() is not null and p.alias is not null and p.id <> auth.uid()
   order by p.alias
$$;
revoke execute on function public.chat_contactos() from public, anon;
grant execute on function public.chat_contactos() to authenticated;

commit;

select 'OK 20270310: puente, avisos y chat por área' as resultado;
