-- 20270120 · ROLLBACK de "usuarios con más de un módulo". Devuelve políticas y funciones como estaban.
-- No borra perfiles.roles_extra ni accesos_sistema.modulos_extra (quedan sin efecto). No borra datos.
do $$
declare r record;
begin
  for r in select * from public.zz_multimodulo_respaldo where error is null and tipo = 'politica' order by id desc loop
    begin
      if r.original_using is not null and r.original_check is not null then
        execute format('alter policy %I on %I.%I using (%s) with check (%s)', r.nombre, r.esquema, r.tabla, r.original_using, r.original_check);
      elsif r.original_using is not null then
        execute format('alter policy %I on %I.%I using (%s)', r.nombre, r.esquema, r.tabla, r.original_using);
      else
        execute format('alter policy %I on %I.%I with check (%s)', r.nombre, r.esquema, r.tabla, r.original_check);
      end if;
    exception when others then raise warning 'rollback política %.%: %', r.tabla, r.nombre, sqlerrm;
    end;
  end loop;
  for r in select * from public.zz_multimodulo_respaldo where error is null and tipo = 'funcion' order by id desc loop
    begin execute r.original_def;
    exception when others then raise warning 'rollback función %: %', r.nombre, sqlerrm;
    end;
  end loop;
  delete from public.zz_multimodulo_respaldo;  -- solo el registro técnico de este cambio
end $$;

drop policy if exists puente_solicitudes_ver on public.puente_solicitudes;
create policy puente_solicitudes_ver on public.puente_solicitudes for select to authenticated
  using (public.puente_mi_modulo() in ('SOPORTE', 'GERENCIA') or origen = public.puente_mi_modulo() or destino = public.puente_mi_modulo());

drop policy if exists registros_modulo_ver on public.registros_modulo;
create policy registros_modulo_ver on public.registros_modulo for select to authenticated
  using (public.puente_mi_modulo() in ('SOPORTE', 'GERENCIA') or modulo = public.puente_mi_modulo());

drop policy if exists registros_modulo_crear on public.registros_modulo;
create policy registros_modulo_crear on public.registros_modulo for insert to authenticated
  with check (public.puente_mi_modulo() = 'SOPORTE' or modulo = public.puente_mi_modulo());

drop policy if exists registros_modulo_editar on public.registros_modulo;
create policy registros_modulo_editar on public.registros_modulo for update to authenticated
  using (public.puente_mi_modulo() = 'SOPORTE' or modulo = public.puente_mi_modulo())
  with check (public.puente_mi_modulo() = 'SOPORTE' or modulo = public.puente_mi_modulo());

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
