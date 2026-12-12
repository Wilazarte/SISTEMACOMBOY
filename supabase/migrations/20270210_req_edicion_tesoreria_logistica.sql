-- =====================================================================
-- 20270210 · Edición de REQ de Almacén por Tesorería y Logística (Williams 2026-12-12)
--
-- Antes: solo quien tenía el permiso individual 'req.editar_almacen' (Lizbeth) podía editar desde Tesorería.
-- Ahora: cualquier usuario con acceso al módulo de Tesorería/Finanzas o de Logística edita los REQ de Almacén
-- PENDIENTES. La única restricción es la de Soporte (Usuarios y accesos): si el usuario es de solo lectura,
-- o tiene Solo lectura / Ninguno en esos módulos (sin ningún submódulo en Edición), no puede editar.
-- Lo decide public.puede_editar_modulo (20270132), el mismo espejo que usa el ERP (lib/permisos.ts).
--
-- La auditoría (req_ediciones) sigue igual, y el aviso a Almacén ahora dice si editó Tesorería o Logística.
-- No borra ni modifica datos. Se puede correr varias veces.
-- =====================================================================

create or replace function public.compras_req_permiso_editar()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_rol text := public.mi_rol();
begin
  if old.tipo = 'req_pendiente' and new.tipo = 'req_pendiente'
     and coalesce(new.data ->> 'origen', '') <> 'SUCURSAL'
     and public.req_contenido(coalesce(old.data, '{}')) is distinct from public.req_contenido(coalesce(new.data, '{}'))
     and coalesce(v_rol, '') not in ('creador', 'almacen')
     and (
       coalesce((select pf.solo_lectura from public.perfiles pf where pf.id = auth.uid()), false)
       or not (public.puede_editar_modulo('finanzas') or public.puede_editar_modulo('logistica'))
     ) then
    raise exception 'Su usuario no tiene permiso para editar requerimientos de Almacén (Soporte lo dejó en solo lectura).'
      using errcode = '42501';
  end if;
  return new;
end $$;

create or replace function public.compras_req_zz_auditar_edicion()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_antes jsonb := public.req_contenido(coalesce(old.data, '{}'));
  v_despues jsonb := public.req_contenido(coalesce(new.data, '{}'));
  v_rol text := public.mi_rol();
  v_usuario text;
  v_nombre text;
  v_numero text := coalesce(new.data ->> 'numero', 'REQ');
  v_area text;
begin
  if old.tipo is distinct from 'req_pendiente' or new.tipo is distinct from 'req_pendiente' then return new; end if;
  if v_antes is not distinct from v_despues then return new; end if;

  select pf.usuario, coalesce(nullif(pf.nombre_completo, ''), pf.nombre)
    into v_usuario, v_nombre
    from public.perfiles pf where pf.id = auth.uid();

  -- Quién editó, si no fue Almacén ni Soporte: Tesorería (finanzas) o Logística
  v_area := case
    when coalesce(v_rol, '') in ('creador', 'almacen') then null
    when v_rol in ('tesoreria', 'planilla', 'finanzas') then 'Tesorería'
    when v_rol = 'logistica' then 'Logística'
    when public.puede_editar_modulo('finanzas') then 'Tesorería'
    when public.puede_editar_modulo('logistica') then 'Logística'
  end;

  insert into public.req_ediciones (req_id, numero, usuario, nombre, rol, con_permiso, antes, despues)
  values (new.id, v_numero, v_usuario, v_nombre, v_rol,
          case v_area when 'Tesorería' then 'modulo.finanzas' when 'Logística' then 'modulo.logistica' end,
          v_antes, v_despues);

  -- Editó Tesorería o Logística: el aviso de FINANZAS no debe decir "por Almacén", y Almacén se entera
  if v_area is not null and coalesce(new.data ->> 'origen', '') <> 'SUCURSAL' and to_regclass('public.notificaciones') is not null then
    begin
      update public.notificaciones
         set titulo = v_numero || ' editado por ' || v_area || ' (' || coalesce(v_nombre, v_area) || ')'
       where tipo = 'REQ_ALMACEN' and datos ->> 'req_id' = new.id and not leida and created_at = now();

      insert into public.notificaciones (modulo, tipo, titulo, mensaje, href, datos)
      values ('ALMACEN',
              case v_area when 'Tesorería' then 'REQ_EDITADO_TESORERIA' else 'REQ_EDITADO_LOGISTICA' end,
              v_numero || ' editado por ' || v_area || ' (' || coalesce(v_nombre, v_area) || ')',
              concat_ws(' · ', nullif(new.data ->> 'sede', ''),
                        coalesce(jsonb_array_length(case when jsonb_typeof(new.data -> 'items') = 'array' then new.data -> 'items' end), 0) || ' producto(s)',
                        nullif(left(new.data ->> 'motivo', 80), '')),
              '/dashboard/almacen',
              jsonb_build_object('req_id', new.id, 'numero', v_numero,
                                 'evento', case v_area when 'Tesorería' then 'EDITADO_TESORERIA' else 'EDITADO_LOGISTICA' end));
    exception when others then
      raise warning 'compras_req_zz_auditar_edicion (aviso): %', sqlerrm;
    end;
  end if;
  return new;
end $$;

-- Los triggers ya existen (20261206); create or replace de las funciones basta.
