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
