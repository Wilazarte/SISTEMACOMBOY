-- =====================================================================
-- 20270302 · Gestión documental por sede: ABANCAY (Williams 2026-12-25)
-- Cada sede usa sus propios nombres. Abancay nace sin documentos (ver 20270301).
-- Qué cambia:
--   1. documents.sede admite 'ABANCAY' (además de AREQUIPA y SECOCHA).
--   2. gd_registrar_documento: un usuario de la sucursal Abancay (usuarios_sedes, código ABA) guarda sede ABANCAY.
--      El resto de la función es igual a 20270204_gd_registrar_documento_fix.sql.
-- Requiere 20270204 y 20270301. Se puede correr más de una vez.
-- =====================================================================
begin;

alter table public.documents drop constraint if exists documents_sede_check;
alter table public.documents add constraint documents_sede_check check (sede in ('AREQUIPA', 'SECOCHA', 'ABANCAY'));

-- Corrige 'column reference "x" is ambiguous' al subir documento: la variable plpgsql x
-- chocaba con la columna del alias unnest(...) x. Solo se reemplaza gd_registrar_documento.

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
  v_sede text := case when r = 'Secocha' then coalesce((select case s.codigo when 'ABA' then 'ABANCAY' else 'SECOCHA' end
      from public.usuarios_sedes us join public.sedes s on s.id = us.sede_id where us.user_id = p_usuario limit 1), 'SECOCHA') else 'AREQUIPA' end;
  v_perm jsonb;
  v_aprob jsonb;
  v_estado text := case when coalesce(p_enviar, true) then 'En Revision' else 'Borrador' end;
  x jsonb;
begin
  if r is null then
    return jsonb_build_object('ok', false, 'error', 'Su usuario no tiene un rol habilitado para Gestión Documentaria.');
  end if;
  if not exists (select 1 from unnest(public.gd_roles_de(p_usuario)) as rr(rol) where public.gd_puede_subir_en(rr.rol, p_modulo)) then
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

commit;
