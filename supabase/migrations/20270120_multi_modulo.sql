-- =====================================================================
-- 20270120 · USUARIOS CON MÁS DE UN MÓDULO (Williams 2026-12-07)
-- "Para establecer módulos a los usuarios, permite que pueda tener acceso a más de un módulo."
--
-- Correr en Supabase > SQL Editor DESPUÉS de 20270108 (accesos), 20270115 (puente) y 20270118 (registros).
-- Se puede correr más de una vez. No borra ni cambia ningún dato.
--
-- Cómo funciona:
--   * Cada persona sigue teniendo UN módulo principal (perfiles.rol / modulo_asignado: su INICIO al entrar).
--   * NUEVO perfiles.roles_extra: roles de los módulos adicionales (ventas, logistica, produccion, tesoreria,
--     almacen, planilla). Lo llena Soporte › Usuarios y accesos (accesos_sistema.modulos_extra).
--   * NUEVO public.mis_roles(): rol principal + roles_extra. public.tiene_algun_rol(array[...]).
--   * Los permisos de la base (políticas RLS y funciones que preguntan "mi_rol() in (...)") pasan a preguntar
--     "¿alguno de mis roles está en la lista?". Para quien no tiene módulos adicionales es EXACTAMENTE lo mismo.
--   * Todo lo que se cambia queda guardado en public.zz_multimodulo_respaldo (definición original y nueva),
--     y 20270120_multi_modulo_rollback.sql lo devuelve como estaba.
--   * Puente y registros de fichas: el usuario ve, envía y atiende desde cualquiera de sus módulos.
-- =====================================================================

-- 1. Columnas nuevas ------------------------------------------------------------------------------------
alter table public.perfiles add column if not exists roles_extra text[] not null default '{}';
comment on column public.perfiles.roles_extra is 'Roles de los módulos adicionales del usuario (además de rol). Los pone Soporte › Usuarios y accesos.';
alter table public.accesos_sistema add column if not exists modulos_extra text[] not null default '{}';
comment on column public.accesos_sistema.modulos_extra is 'Módulos adicionales (claves de lib/accesos.ts MODULOS_ACCESO) además de modulo.';

-- Nadie se pone roles extra a sí mismo: solo SOPORTE (la Edge Function usa service role)
create or replace function public.perfiles_roles_extra_guardia() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(new.roles_extra, '{}') is distinct from coalesce(old.roles_extra, '{}')
     and coalesce(auth.role(), '') <> 'service_role'
     and coalesce(public.mi_rol(), '') not in ('creador', 'soporte')
     and auth.uid() is not null then
    raise exception 'Solo SOPORTE puede asignar módulos adicionales.';
  end if;
  -- creador / soporte / admin / gerencia / sucursal nunca van como extra
  new.roles_extra := array(select distinct r from unnest(coalesce(new.roles_extra, '{}')) r
                           where r in ('ventas', 'logistica', 'produccion', 'tesoreria', 'almacen', 'planilla') and r <> new.rol);
  return new;
end $$;
drop trigger if exists perfiles_roles_extra_guardia on public.perfiles;
create trigger perfiles_roles_extra_guardia before insert or update on public.perfiles
  for each row execute function public.perfiles_roles_extra_guardia();

-- 2. Funciones de roles ----------------------------------------------------------------------------------
create or replace function public.mis_roles() returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select array[p.rol] || coalesce(p.roles_extra, '{}') from public.perfiles p where p.id = auth.uid() limit 1),
    array['sin_rol']);
$$;
revoke execute on function public.mis_roles() from public, anon;
grant execute on function public.mis_roles() to authenticated, service_role;

create or replace function public.tiene_algun_rol(p_roles text[]) returns boolean
language sql stable security definer set search_path = public as $$
  select public.mis_roles() && p_roles;
$$;
revoke execute on function public.tiene_algun_rol(text[]) from public, anon;
grant execute on function public.tiene_algun_rol(text[]) to authenticated, service_role;

-- Módulos del puente (COMERCIAL, LOGISTICA, PRODUCCION, FINANZAS) del usuario: principal + adicionales
create or replace function public.puente_mis_modulos() returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct m) filter (where m is not null), '{}') from (
    select public.puente_mi_modulo() as m
    union all
    select case r when 'ventas' then 'COMERCIAL' when 'logistica' then 'LOGISTICA' when 'almacen' then 'LOGISTICA'
                  when 'produccion' then 'PRODUCCION' when 'tesoreria' then 'FINANZAS' when 'planilla' then 'FINANZAS' end
      from public.perfiles p, unnest(coalesce(p.roles_extra, '{}')) r where p.id = auth.uid()
  ) x;
$$;
revoke execute on function public.puente_mis_modulos() from public, anon;
grant execute on function public.puente_mis_modulos() to authenticated;

-- 3. Respaldo de lo que se cambia ------------------------------------------------------------------------
create table if not exists public.zz_multimodulo_respaldo (
  id bigserial primary key,
  tipo text not null,            -- 'politica' | 'funcion'
  esquema text not null,
  tabla text,
  nombre text not null,
  firma text,                    -- funciones: identidad de argumentos
  original_using text,
  original_check text,
  original_def text,
  nuevo_using text,
  nuevo_check text,
  error text,
  aplicado_at timestamptz not null default now()
);
alter table public.zz_multimodulo_respaldo enable row level security;
revoke all on public.zz_multimodulo_respaldo from anon, authenticated;

-- 4. Políticas RLS: "mi_rol() = ANY (ARRAY[...])" y "mi_rol() = 'x'" → tiene_algun_rol(...) -------------
do $$
declare
  p record;
  u text; c text; nu text; nc text;
  rx_any constant text := '(public\.)?mi_rol\(\) = ANY \(';
  rx_eq constant text := '(public\.)?mi_rol\(\) = (''[a-z_]+''::text)';
begin
  for p in
    select schemaname, tablename, policyname, qual, with_check
      from pg_policies
     where schemaname = 'public'
       and (coalesce(qual, '') ~ 'mi_rol\(\) = (ANY|'')' or coalesce(with_check, '') ~ 'mi_rol\(\) = (ANY|'')')
  loop
    u := p.qual; c := p.with_check;
    nu := case when u is null then null else regexp_replace(regexp_replace(u, rx_any, 'public.tiene_algun_rol(', 'g'), rx_eq, 'public.tiene_algun_rol(ARRAY[\2])', 'g') end;
    nc := case when c is null then null else regexp_replace(regexp_replace(c, rx_any, 'public.tiene_algun_rol(', 'g'), rx_eq, 'public.tiene_algun_rol(ARRAY[\2])', 'g') end;
    begin
      if nu is not null and nc is not null then
        execute format('alter policy %I on %I.%I using (%s) with check (%s)', p.policyname, p.schemaname, p.tablename, nu, nc);
      elsif nu is not null then
        execute format('alter policy %I on %I.%I using (%s)', p.policyname, p.schemaname, p.tablename, nu);
      else
        execute format('alter policy %I on %I.%I with check (%s)', p.policyname, p.schemaname, p.tablename, nc);
      end if;
      insert into public.zz_multimodulo_respaldo (tipo, esquema, tabla, nombre, original_using, original_check, nuevo_using, nuevo_check)
      values ('politica', p.schemaname, p.tablename, p.policyname, u, c, nu, nc);
    exception when others then
      insert into public.zz_multimodulo_respaldo (tipo, esquema, tabla, nombre, original_using, original_check, nuevo_using, nuevo_check, error)
      values ('politica', p.schemaname, p.tablename, p.policyname, u, c, nu, nc, sqlerrm);
    end;
  end loop;
end $$;

-- 5. Funciones que preguntan "mi_rol() in ('a', 'b')" → tiene_algun_rol(array['a', 'b']) ----------------
do $$
declare
  f record;
  d text; nd text;
begin
  for f in
    select p.oid, n.nspname, p.proname, pg_get_function_identity_arguments(p.oid) as args
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prokind = 'f'
       and p.proname not in ('mi_rol', 'mis_roles', 'tiene_algun_rol', 'perfiles_roles_extra_guardia')
       and not exists (select 1 from pg_depend dp where dp.objid = p.oid and dp.deptype = 'e')
       and p.prosrc ~* 'mi_rol\(\)\s+in\s*\('
  loop
    d := pg_get_functiondef(f.oid);
    nd := regexp_replace(d, '(public\.)?mi_rol\(\)\s+in\s*\(([^()]*)\)', 'public.tiene_algun_rol(array[\2])', 'gi');
    if nd = d then continue; end if;
    begin
      execute nd;
      insert into public.zz_multimodulo_respaldo (tipo, esquema, nombre, firma, original_def)
      values ('funcion', f.nspname, f.proname, f.args, d);
    exception when others then
      insert into public.zz_multimodulo_respaldo (tipo, esquema, nombre, firma, original_def, error)
      values ('funcion', f.nspname, f.proname, f.args, d, sqlerrm);
    end;
  end loop;
end $$;

-- 6. Puente y registros de fichas: todos los módulos del usuario --------------------------------------------
drop policy if exists puente_solicitudes_ver on public.puente_solicitudes;
create policy puente_solicitudes_ver on public.puente_solicitudes for select to authenticated
  using (public.puente_mi_modulo() in ('SOPORTE', 'GERENCIA') or origen = any (public.puente_mis_modulos()) or destino = any (public.puente_mis_modulos()));

drop policy if exists registros_modulo_ver on public.registros_modulo;
create policy registros_modulo_ver on public.registros_modulo for select to authenticated
  using (public.puente_mi_modulo() in ('SOPORTE', 'GERENCIA') or modulo = any (public.puente_mis_modulos()));
drop policy if exists registros_modulo_crear on public.registros_modulo;
create policy registros_modulo_crear on public.registros_modulo for insert to authenticated
  with check (public.puente_mi_modulo() = 'SOPORTE' or modulo = any (public.puente_mis_modulos()));
drop policy if exists registros_modulo_editar on public.registros_modulo;
create policy registros_modulo_editar on public.registros_modulo for update to authenticated
  using (public.puente_mi_modulo() = 'SOPORTE' or modulo = any (public.puente_mis_modulos()))
  with check (public.puente_mi_modulo() = 'SOPORTE' or modulo = any (public.puente_mis_modulos()));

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
  if m <> 'SOPORTE' and not (p_origen = any (public.puente_mis_modulos())) then
    raise exception 'Solo puede enviar desde sus módulos (%).', array_to_string(public.puente_mis_modulos(), ', ');
  end if;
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
  if m is distinct from 'SOPORTE' and not (fila.destino = any (public.puente_mis_modulos())) then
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

-- 7. Resultado: qué se cambió (y si algo no se pudo) --------------------------------------------------------
select tipo, count(*) filter (where error is null) as cambiados, count(*) filter (where error is not null) as con_error
  from public.zz_multimodulo_respaldo group by tipo order by tipo;
