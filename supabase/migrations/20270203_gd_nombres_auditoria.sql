-- 20270203: Gestión Documentaria · auditoría de nombres (Williams 2026-12-09)
-- Problemas que corrige:
--  1) gd_nombre_de caía al campo perfiles.usuario, que puede ser un CORREO (cuentas cambiadas de correo).
--     Ahora nunca devuelve un correo: nombre_completo → nombre → "Usuario sin nombre registrado (ROL)".
--  2) audit_log guarda usuario_nombre al momento del hecho. No se puede corregir (audit_log es inmutable y
--     forma una cadena de hash). Por eso la consulta RESUELVE el nombre por usuario_id: el registro sigue
--     intacto y muestra el nombre real de esa cuenta.
--  3) El filtro "Usuario" de la búsqueda ahora también encuentra por el nombre resuelto.
-- No modifica ni borra ninguna fila de audit_log. Idempotente.

create or replace function public.gd_nombre_de(p_uid uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce(
    nullif(trim(to_jsonb(p) ->> 'nombre_completo'), ''),
    nullif(trim(p.nombre), ''),
    'Usuario sin nombre registrado (' || coalesce(p.rol, 'sin rol') || ')'
  )
  from public.perfiles p where p.id = p_uid;
$$;

-- Nombre a mostrar para una fila de auditoría: por usuario_id (cuenta actual); si no hay cuenta, el guardado si no es correo.
create or replace function public.gd_nombre_audit(a public.audit_log)
returns text language sql stable security definer set search_path = public as $$
  select coalesce(
    case when a.usuario_id is not null then public.gd_nombre_de(a.usuario_id) end,
    case when a.usuario_nombre is not null and a.usuario_nombre not like '%@%' then a.usuario_nombre end,
    case when a.usuario_id is null then 'SISTEMA' end,
    'Usuario sin nombre registrado'
  );
$$;

create or replace function public.gd_auditoria_documento(p_doc uuid)
returns setof public.audit_log language plpgsql security definer set search_path = public as $$
declare
  r text := public.gd_rol_de(auth.uid());
begin
  if not (r in ('Gerencia', 'Soporte') or public.gd_nivel(p_doc, auth.uid()) >= 5) then
    raise exception 'Solo el dueño, Control Total, Gerencia o SOPORTE ven la auditoría.';
  end if;
  -- AUDITORÍA: consultar la auditoría también deja huella
  perform public.gd_log(p_doc, auth.uid(), 'CONSULTAR_AUDITORIA', 'Abrió la pestaña Auditoría', null, null);
  return query
    select (jsonb_populate_record(null::public.audit_log,
             to_jsonb(a) || jsonb_build_object('usuario_nombre', public.gd_nombre_audit(a)))).*
      from public.audit_log a
     where a.document_id = p_doc
     order by a.secuencia desc;
end $$;

create or replace function public.gd_auditoria_buscar(p_usuario text default null, p_documento text default null, p_desde date default null, p_hasta date default null,
                                                      p_acciones text[] default null, p_solo_confidencial boolean default false, p_limite integer default 2000)
returns setof public.audit_log language plpgsql stable security definer set search_path = public as $$
begin
  if public.gd_rol_de(auth.uid()) not in ('Gerencia', 'Soporte') then raise exception 'Solo Gerencia o SOPORTE.'; end if;
  return query
    select (jsonb_populate_record(null::public.audit_log,
             to_jsonb(a) || jsonb_build_object('usuario_nombre', public.gd_nombre_audit(a)))).*
      from public.audit_log a
     where (p_usuario is null or public.gd_nombre_audit(a) ilike '%' || p_usuario || '%')
       and (p_documento is null or a.codigo_documento ilike '%' || p_documento || '%' or a.nombre_documento ilike '%' || p_documento || '%')
       and (p_desde is null or (a.fecha_hora at time zone 'America/Lima')::date >= p_desde)
       and (p_hasta is null or (a.fecha_hora at time zone 'America/Lima')::date <= p_hasta)
       and (p_acciones is null or a.accion = any (p_acciones))
       and (not coalesce(p_solo_confidencial, false) or a.confidencial)
     order by a.secuencia desc
     limit greatest(1, least(coalesce(p_limite, 2000), 10000));
end $$;


-- =====================================================================
-- Módulos adicionales en Gestión Documental (Williams 2026-12-09: "Sí, principal y adicionales")
-- gd_rol_de sigue siendo el rol PRINCIPAL (Soporte, Gerencia, sede). gd_roles_de = principal + adicionales
-- (perfiles.roles_extra, SQL 20270120). Permisos, subida, aprobación, avisos y pendientes usan todos.
-- =====================================================================

create or replace function public.gd_mapear_rol(p text)
returns text language sql immutable as $$
  select case
    when p in ('creador', 'soporte') then 'Soporte'
    when p = 'gerencia' then 'Gerencia'
    when p = 'ingenieria' then 'Ingenieria'
    when p = 'produccion' then 'Produccion'
    when p = 'almacen' then 'Almacen'
    when p in ('tesoreria', 'finanzas', 'planilla') then 'Tesoreria'
    when p = 'ventas' then 'Ventas'
    when p = 'logistica' then 'Logistica'
    when p = 'sucursal' then 'Secocha'
    else null
  end;
$$;

create or replace function public.gd_roles_de(p_uid uuid)
returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct x) filter (where x is not null), '{}')
    from public.perfiles p
    cross join lateral unnest(array[p.rol::text] || coalesce(
      (select array_agg(e) from jsonb_array_elements_text(coalesce(to_jsonb(p) -> 'roles_extra', '[]'::jsonb)) e), '{}')) r
    cross join lateral (select public.gd_mapear_rol(r)) m(x)
   where p.id = p_uid and coalesce((to_jsonb(p) ->> 'activo')::boolean, true);
$$;

-- Nivel = el mayor permiso entre todos sus módulos
create or replace function public.gd_nivel(p_doc uuid, p_uid uuid)
returns integer language plpgsql stable security definer set search_path = public as $$
declare
  r text := public.gd_rol_de(p_uid);
  rs text[] := public.gd_roles_de(p_uid);
  d record;
  n integer;
begin
  if p_uid is null or r is null then return 0; end if;
  select estado, dueno_id into d from public.documents where id = p_doc;
  if not found then return 0; end if;
  select max(public.gd_nivel_permiso(permiso)) into n from public.document_permissions where document_id = p_doc and rol = any (rs);
  n := coalesce(n, 0);
  if d.estado = 'Archivado' then
    return case when r = 'Soporte' then 5 when 'Gerencia' = any (rs) then greatest(n, 1) else 0 end;
  end if;
  if r = 'Soporte' or d.dueno_id = p_uid then return 5; end if;
  return n;
end $$;

-- Avisos a un rol: también a quien lo tiene como módulo adicional
create or replace function public.gd_notificar_rol(p_rol text, p_tipo text, p_titulo text, p_mensaje text, p_doc uuid, p_excepto uuid default null)
returns void language plpgsql security definer set search_path = public as $$
declare u uuid;
begin
  for u in select p.id from public.perfiles p where p_rol = any (public.gd_roles_de(p.id)) and p.id is distinct from p_excepto loop
    perform public.gd_notificar_usuario(u, p_tipo, p_titulo, p_mensaje, p_doc);
  end loop;
end $$;

create or replace function public.gd_registrar_documento(
  p_id uuid, p_usuario uuid, p_ip text, p_dispositivo text,
  p_nombre text, p_descripcion text, p_modulo text, p_categoria text, p_fecha_vencimiento date,
  p_confidencial boolean, p_referencia text,
  p_archivo_url text, p_hash text, p_archivo_nombre text, p_archivo_tipo text, p_archivo_bytes bigint,
  p_permisos jsonb, p_aprobadores text[], p_enviar boolean default true)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r text := public.gd_rol_de(p_usuario);
  v_codigo text;
  v_sede text := case when r = 'Secocha' then 'SECOCHA' else 'AREQUIPA' end;
  v_perm jsonb;
  v_aprob jsonb;
  v_estado text := case when coalesce(p_enviar, true) then 'En Revision' else 'Borrador' end;
  x jsonb;
begin
  if r is null then
    return jsonb_build_object('ok', false, 'error', 'Su usuario no tiene un rol habilitado para Gestión Documentaria.');
  end if;
  if not exists (select 1 from unnest(public.gd_roles_de(p_usuario)) x where public.gd_puede_subir_en(x, p_modulo)) then
    -- AUDITORÍA: intento de subir en un módulo ajeno
    perform public.gd_log(null, p_usuario, 'ACCESO_DENEGADO', 'Intentó subir un documento al módulo ' || p_modulo || ' (su rol: ' || r || ')',
                          null, jsonb_build_object('modulo', p_modulo, 'nombre', p_nombre), p_ip, p_dispositivo, null);
    return jsonb_build_object('ok', false, 'error', 'Solo puede subir documentos de sus módulos (' || array_to_string(public.gd_roles_de(p_usuario), ', ') || ').');
  end if;
  if p_hash !~ '^[0-9a-f]{64}$' then raise exception 'Hash SHA-256 inválido'; end if;

  v_codigo := public.gd_siguiente_codigo(p_categoria);
  insert into public.documents (id, codigo_unico, nombre, descripcion, modulo, categoria, estado, version_actual, dueno_id, fecha_vencimiento,
                                archivo_url, hash_sha256, es_confidencial, referencia_externa, sede, archivo_nombre, archivo_tipo, archivo_bytes)
  values (p_id, v_codigo, trim(p_nombre), nullif(trim(coalesce(p_descripcion, '')), ''), p_modulo, p_categoria, v_estado, 'v1.0', p_usuario, p_fecha_vencimiento,
          p_archivo_url, p_hash, coalesce(p_confidencial, false), nullif(upper(trim(coalesce(p_referencia, ''))), ''), v_sede, p_archivo_nombre, p_archivo_tipo, p_archivo_bytes);

  insert into public.document_versions (document_id, version, archivo_url, hash_sha256, cambiado_por, motivo_cambio, archivo_nombre, archivo_tipo, archivo_bytes)
  values (p_id, 'v1.0', p_archivo_url, p_hash, p_usuario, 'Versión inicial', p_archivo_nombre, p_archivo_tipo, p_archivo_bytes);

  -- Permisos explícitos elegidos al subir (los no listados = Sin Acceso)
  for x in select * from jsonb_array_elements(coalesce(p_permisos, '[]'::jsonb)) loop
    if coalesce(x ->> 'permiso', 'Sin Acceso') <> 'Sin Acceso' then
      insert into public.document_permissions (document_id, rol, permiso, otorgado_por)
      values (p_id, x ->> 'rol', x ->> 'permiso', p_usuario)
      on conflict (document_id, rol) do update set permiso = excluded.permiso;
    end if;
  end loop;
  v_aprob := public.gd_asegurar_aprobadores(p_id, p_aprobadores, p_usuario);
  select coalesce(jsonb_agg(jsonb_build_object('rol', rol, 'permiso', permiso) order by rol), '[]'::jsonb) into v_perm
    from public.document_permissions where document_id = p_id;

  -- AUDITORÍA: CREAR (valor_nuevo = documento completo, permisos y ruta de aprobación)
  perform public.gd_log(p_id, p_usuario, 'CREAR', 'Subió ' || coalesce(p_archivo_nombre, 'archivo') || ' como ' || v_codigo || ' v1.0',
                        null, public.gd_foto(p_id) || jsonb_build_object('permisos', v_perm, 'aprobadores', to_jsonb(p_aprobadores), 'permisos_por_aprobacion', v_aprob, 'sede', v_sede),
                        p_ip, p_dispositivo, 'v1.0');

  if v_estado = 'En Revision' then
    perform public.gd_crear_ronda(p_id, 'v1.0', p_aprobadores);
    -- AUDITORÍA: ENVIAR_REVISION
    perform public.gd_log(p_id, p_usuario, 'ENVIAR_REVISION', 'Enviado a revisión: ' || array_to_string(coalesce(p_aprobadores, array['Gerencia']), ' → '),
                          jsonb_build_object('estado', 'Borrador'), jsonb_build_object('estado', 'En Revision'), p_ip, p_dispositivo, 'v1.0');
    perform public.gd_notificar_rol(coalesce(p_aprobadores[1], 'Gerencia'), 'GD_POR_APROBAR', v_codigo || ' · documento por aprobar',
                                    trim(p_nombre) || ' · subido por ' || coalesce(public.gd_nombre_de(p_usuario), ''), p_id, p_usuario);
  end if;
  return jsonb_build_object('ok', true, 'id', p_id, 'codigo', v_codigo, 'estado', v_estado);
end $$;

create or replace function public.gd_resolver(p_doc uuid, p_decision text, p_comentario text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  r text := public.gd_rol_de(auth.uid());
  d record;
  w record;
  sig record;
  v_estado text;
begin
  select * into d from public.documents where id = p_doc for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'Documento no encontrado.'); end if;
  if d.estado not in ('En Revision', 'Pendiente') then
    return jsonb_build_object('ok', false, 'error', 'El documento no está esperando aprobación (estado ' || d.estado || ').');
  end if;
  select * into w from public.approval_workflow
   where document_id = p_doc and version = d.version_actual and estado = 'Pendiente' order by paso limit 1 for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'No hay un paso de aprobación pendiente.'); end if;

  if r is null or (r <> 'Soporte' and not (w.aprobador_rol = any (public.gd_roles_de(uid)))) or public.gd_nivel(p_doc, uid) < 4 then
    -- AUDITORÍA: intento de aprobar/rechazar sin ser el aprobador del paso
    perform public.gd_log(p_doc, uid, 'ACCESO_DENEGADO', 'Intentó ' || lower(p_decision) || ' sin ser el aprobador del paso ' || w.paso || ' (' || w.aprobador_rol || ')',
                          null, null, null, null, d.version_actual);
    return jsonb_build_object('ok', false, 'error', 'Este paso lo aprueba ' || w.aprobador_rol || '.');
  end if;
  if d.dueno_id = uid then
    -- Segregación de funciones: nadie aprueba su propio documento
    perform public.gd_log(p_doc, uid, 'ACCESO_DENEGADO', 'Intentó ' || lower(p_decision) || ' su propio documento', null, null, null, null, d.version_actual);
    return jsonb_build_object('ok', false, 'error', 'No puede aprobar ni rechazar un documento propio (segregación de funciones).');
  end if;

  if p_decision = 'RECHAZAR' then
    if length(trim(coalesce(p_comentario, ''))) < 5 then raise exception 'Para rechazar el comentario es obligatorio (mínimo 5 caracteres).'; end if;
    update public.approval_workflow set estado = 'Rechazado', aprobador_id = uid, comentario_obligatorio_si_rechaza = trim(p_comentario), fecha_aprobacion = now() where id = w.id;
    update public.approval_workflow set estado = 'Anulado' where document_id = p_doc and version = d.version_actual and estado = 'En Espera';
    v_estado := 'Rechazado';
  elsif p_decision = 'APROBAR' then
    update public.approval_workflow set estado = 'Aprobado', aprobador_id = uid, comentario_obligatorio_si_rechaza = nullif(trim(coalesce(p_comentario, '')), ''), fecha_aprobacion = now() where id = w.id;
    select * into sig from public.approval_workflow where document_id = p_doc and version = d.version_actual and estado = 'En Espera' order by paso limit 1;
    if found then
      update public.approval_workflow set estado = 'Pendiente' where id = sig.id;
      v_estado := 'Pendiente';
    else
      v_estado := 'Aprobado';
    end if;
  else
    raise exception 'Decisión no válida: %', p_decision;
  end if;

  update public.documents set estado = v_estado where id = p_doc;
  -- AUDITORÍA: APROBAR / RECHAZAR (quién, cuándo, IP, estado anterior y nuevo)
  perform public.gd_log(p_doc, uid, case when p_decision = 'RECHAZAR' then 'RECHAZAR' else 'APROBAR' end,
                        'Paso ' || w.paso || ' (' || w.aprobador_rol || ')' || coalesce(' · ' || nullif(trim(coalesce(p_comentario, '')), ''), ''),
                        jsonb_build_object('estado', d.estado, 'paso', w.paso),
                        jsonb_build_object('estado', v_estado, 'paso', w.paso, 'comentario', nullif(trim(coalesce(p_comentario, '')), '')),
                        null, null, d.version_actual);

  perform public.gd_notificar_usuario(d.dueno_id, case when v_estado = 'Rechazado' then 'GD_RECHAZADO' else 'GD_APROBADO' end,
                                      d.codigo_unico || ' ' || d.version_actual || ' · ' || case when v_estado = 'Rechazado' then 'RECHAZADO' when v_estado = 'Aprobado' then 'APROBADO' else 'aprobado paso ' || w.paso end,
                                      coalesce(public.gd_nombre_de(uid), '') || coalesce(': ' || nullif(trim(coalesce(p_comentario, '')), ''), ''), p_doc);
  if v_estado = 'Pendiente' then
    perform public.gd_notificar_rol(sig.aprobador_rol, 'GD_POR_APROBAR', d.codigo_unico || ' · documento por aprobar (paso ' || sig.paso || ')', d.nombre, p_doc, d.dueno_id);
  end if;
  return jsonb_build_object('ok', true, 'estado', v_estado);
end $$;

create or replace function public.gd_mis_pendientes()
returns table (id uuid, codigo_unico text, nombre text, version text, paso integer, aprobador_rol text, desde timestamptz)
language sql stable security definer set search_path = public as $$
  select d.id, d.codigo_unico, d.nombre, d.version_actual, w.paso, w.aprobador_rol, coalesce(w.creado_at, d.actualizado_at)
    from public.documents d
    join public.approval_workflow w on w.document_id = d.id and w.version = d.version_actual and w.estado = 'Pendiente'
   where d.estado in ('En Revision', 'Pendiente')
     and d.dueno_id <> auth.uid()
     and (public.gd_rol_de(auth.uid()) = 'Soporte' or w.aprobador_rol = any (public.gd_roles_de(auth.uid())))
     and public.gd_nivel(d.id, auth.uid()) >= 4
   order by w.creado_at;
$$;
