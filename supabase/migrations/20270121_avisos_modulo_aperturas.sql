-- =====================================================================
-- Avisos de la campana: llegan al MÓDULO en general y queda registrado QUIÉN los abrió
-- (Williams, 2026-12-07: "debe llegar al modulo en general y debe registrarse quien abrio el aviso
--  para la gestion documentaria").
--
-- Qué cambia:
--   1. Los avisos ya no se asignan a una sola persona (el "titular" del módulo): van al módulo y los ve
--      TODO usuario de ese módulo, sea su módulo principal o uno adicional (perfiles.roles_extra, SQL 20270120).
--   2. Cada vez que alguien abre un aviso (o lo marca como leído) queda una fila en public.notificaciones_aperturas:
--      persona, cuenta, rol, módulos, fecha y hora, dispositivo. Esa tabla no se puede editar ni borrar.
--   3. El aviso guarda quién lo abrió primero (leida_por_nombre) para que el resto del módulo lo vea en la campana.
--   4. Gestión Documentaria: cada apertura entra también en audit_log (acciones ABRIR_AVISO y MARCAR_AVISO_LEIDO),
--      en la misma cadena de hashes; se consulta en /documentos › ¿Quién descargó qué? › Avisos abiertos.
--
-- No borra ni cambia ningún aviso existente (solo agrega columnas y la tabla nueva).
-- Requiere: 20261107_notificaciones_flujo.sql y 20270120_multi_modulo.sql. Re-ejecutable.
-- =====================================================================

do $$
begin
  if to_regclass('public.notificaciones') is null then
    raise exception 'Primero corra supabase/migrations/20261107_notificaciones_flujo.sql';
  end if;
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'perfiles' and column_name = 'roles_extra') then
    raise exception 'Primero corra supabase/migrations/20270120_multi_modulo.sql (módulos adicionales)';
  end if;
end $$;

-- 1. Módulos de avisos del usuario: principal + adicionales -----------------------------------------------
create or replace function public.mis_modulos_notif() returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct m) filter (where m is not null), '{}') from (
    select public.mi_modulo_notif() as m
    union all
    select case r when 'logistica' then 'LOGISTICA' when 'produccion' then 'PRODUCCION' when 'almacen' then 'ALMACEN'
                  when 'tesoreria' then 'FINANZAS' when 'finanzas' then 'FINANZAS' when 'planilla' then 'FINANZAS'
                  when 'ventas' then 'VENTAS' end
      from public.perfiles p, unnest(coalesce(p.roles_extra, '{}')) r
     where p.id = auth.uid()
  ) x;
$$;
revoke execute on function public.mis_modulos_notif() from public, anon;
grant execute on function public.mis_modulos_notif() to authenticated, service_role;

-- Ve el aviso: el destinatario personal (avisos de Gestión Documentaria), cualquiera de sus módulos, o SOPORTE
create or replace function public.puede_ver_aviso(p_modulo text, p_asignado uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(p_asignado = auth.uid(), false)
      or coalesce(p_modulo = any (public.mis_modulos_notif()), false)
      or 'SOPORTE' = any (public.mis_modulos_notif());
$$;
revoke execute on function public.puede_ver_aviso(text, uuid) from public, anon;
grant execute on function public.puede_ver_aviso(text, uuid) to authenticated, service_role;

drop policy if exists notificaciones_ver_flujo on public.notificaciones;
create policy notificaciones_ver_flujo on public.notificaciones for select to authenticated
  using (public.puede_ver_aviso(modulo, asignado_a));

-- 2. Avisos al módulo en general (ya no a un "titular") -----------------------------------------------------
-- Los triggers de OC y REQ (20270117) usan esta función: al devolver null el aviso queda para todo el módulo.
create or replace function public.titular_modulo_notif(p_modulo text) returns uuid
language sql stable security definer set search_path = public as $$
  select null::uuid;
$$;
revoke execute on function public.titular_modulo_notif(text) from public, anon, authenticated;

-- Avisos del flujo 26W (20261107): igual que antes, sin asignado_a
create or replace function public.notificar_flujo(p_modulo text, p_tipo text, p_titulo text, p_mensaje text, p_exp_id uuid, p_codigo text, p_fase smallint, p_datos jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.notificaciones (modulo, tipo, titulo, mensaje, asignado_a, expediente_id, codigo_expediente, fase, href, datos)
  values (p_modulo, p_tipo, p_titulo, p_mensaje, null, p_exp_id, p_codigo, p_fase, '/erp/expediente/' || p_codigo, coalesce(p_datos, '{}'::jsonb));
exception when others then
  raise warning 'notificar_flujo(%, %): %', p_modulo, p_tipo, sqlerrm;
end $$;
revoke execute on function public.notificar_flujo(text, text, text, text, uuid, text, smallint, jsonb) from public, anon, authenticated;

-- 3. Quién abrió ----------------------------------------------------------------------------------------
alter table public.notificaciones add column if not exists leida_por_nombre text;

create table if not exists public.notificaciones_aperturas (
  id bigint generated always as identity primary key,
  notificacion_id uuid references public.notificaciones (id) on delete set null,
  clave text,                       -- avisos calculados en pantalla (no tienen fila en notificaciones)
  modulo text,
  tipo text,
  titulo text,
  referencia text,                  -- N° de OC / REQ / expediente, si lo tiene
  accion text not null check (accion in ('ABRIO', 'MARCO_LEIDO')),
  usuario_id uuid not null,
  persona text,
  cuenta text,
  rol text,
  modulos_usuario text[],
  dispositivo text,
  abierta_at timestamptz not null default now()
);
create index if not exists notif_aperturas_notif_idx on public.notificaciones_aperturas (notificacion_id, abierta_at desc);
create index if not exists notif_aperturas_fecha_idx on public.notificaciones_aperturas (abierta_at desc);
comment on table public.notificaciones_aperturas is 'Registro de quién abrió cada aviso de la campana (gestión documentaria). Solo inserción.';

-- Nadie edita ni borra el registro
create or replace function public.notif_aperturas_inmutable() returns trigger
language plpgsql as $$
begin
  raise exception 'El registro de avisos abiertos no se puede modificar ni borrar.';
end $$;
drop trigger if exists notif_aperturas_inmutable on public.notificaciones_aperturas;
create trigger notif_aperturas_inmutable before update or delete on public.notificaciones_aperturas
  for each row execute function public.notif_aperturas_inmutable();

alter table public.notificaciones_aperturas enable row level security;
drop policy if exists notif_aperturas_ver on public.notificaciones_aperturas;
create policy notif_aperturas_ver on public.notificaciones_aperturas for select to authenticated
  using (usuario_id = auth.uid() or modulo = any (public.mis_modulos_notif()) or 'SOPORTE' = any (public.mis_modulos_notif())
         or public.mi_rol() = 'gerencia');
revoke insert, update, delete on public.notificaciones_aperturas from anon, authenticated;
grant select on public.notificaciones_aperturas to authenticated;

-- Nombre de la persona de la cuenta (ficha de Usuarios y accesos; si no, su perfil)
create or replace function public.nombre_persona_cuenta(p_uid uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select nullif(trim(a.nombre_completo), '') from public.accesos_sistema a
      where a.user_id = p_uid order by (a.estado = 'activa') desc, a.modificado_at desc limit 1),
    (select coalesce(nullif(trim(to_jsonb(p) ->> 'nombre_completo'), ''), nullif(trim(to_jsonb(p) ->> 'nombre'), ''), p.usuario)
       from public.perfiles p where p.id = p_uid));
$$;
revoke execute on function public.nombre_persona_cuenta(uuid) from public, anon, authenticated;

-- Agregar la acción al audit_log de Gestión Documentaria (se reemplaza el CHECK con la lista completa)
do $$
declare
  c text;
begin
  if to_regclass('public.audit_log') is null then
    raise notice 'Sin Gestión Documentaria (audit_log): las aperturas quedan solo en notificaciones_aperturas';
    return;
  end if;
  for c in
    select conname from pg_constraint
     where conrelid = 'public.audit_log'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%accion%'
  loop
    execute format('alter table public.audit_log drop constraint %I', c);
  end loop;
  alter table public.audit_log add constraint audit_log_accion_check check (accion in (
    'CREAR', 'VER', 'DESCARGAR', 'SUBIR_VERSION', 'APROBAR', 'RECHAZAR', 'EDITAR_PERMISO', 'ELIMINAR_LOGICA', 'RESTAURAR_VERSION',
    'ENVIAR_REVISION', 'EDITAR_DATOS', 'RESTAURAR_ARCHIVO', 'ACCESO_DENEGADO', 'DESCARGA_BLOQUEADA',
    'ALERTA_INTEGRIDAD', 'VERIFICAR_INTEGRIDAD', 'VENCER', 'CONSULTAR_AUDITORIA', 'EXPORTAR_REPORTE',
    'CONSULTAR_HISTORIA', 'ABRIR_AVISO', 'MARCAR_AVISO_LEIDO'));
end $$;

-- Escribe la apertura (tabla propia + audit_log). Uso interno.
create or replace function public.aviso_registrar_apertura_interna(
  p_notif uuid, p_clave text, p_modulo text, p_tipo text, p_titulo text, p_ref text, p_accion text)
returns void language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  v_persona text := public.nombre_persona_cuenta(uid);
  v_cuenta text;
  v_rol text;
  v_disp text;
  h json;
begin
  select p.usuario, p.rol into v_cuenta, v_rol from public.perfiles p where p.id = uid;
  begin
    h := nullif(current_setting('request.headers', true), '')::json;
    v_disp := left(h ->> 'user-agent', 300);
  exception when others then v_disp := null;
  end;
  insert into public.notificaciones_aperturas (notificacion_id, clave, modulo, tipo, titulo, referencia, accion, usuario_id, persona, cuenta, rol, modulos_usuario, dispositivo)
  values (p_notif, p_clave, p_modulo, p_tipo, left(p_titulo, 300), p_ref, p_accion, uid, v_persona, v_cuenta, v_rol, public.mis_modulos_notif(), v_disp);

  if to_regclass('public.audit_log') is not null then
    begin
      execute 'insert into public.audit_log (usuario_id, usuario_nombre, accion, dispositivo, detalle, valor_nuevo, codigo_documento, nombre_documento)
               values ($1, $2, $3, $4, $5, $6, $7, $8)'
        using uid, coalesce(v_persona, v_cuenta), case p_accion when 'ABRIO' then 'ABRIR_AVISO' else 'MARCAR_AVISO_LEIDO' end, v_disp,
              left(concat_ws(' · ', 'Aviso de ' || coalesce(p_modulo, '—'), p_titulo, 'cuenta ' || v_cuenta), 500),
              jsonb_build_object('notificacion_id', p_notif, 'clave', p_clave, 'modulo', p_modulo, 'tipo', p_tipo, 'cuenta', v_cuenta, 'rol', v_rol),
              coalesce(p_ref, p_clave, 'AVISO'), left(p_titulo, 300);
    exception when others then
      raise warning 'audit_log (aviso): %', sqlerrm;
    end;
  end if;
end $$;
revoke execute on function public.aviso_registrar_apertura_interna(uuid, text, text, text, text, text, text) from public, anon, authenticated;

-- 4. Funciones que llama la pantalla --------------------------------------------------------------------
-- Abrir un aviso. p_id: aviso de la tabla notificaciones. Sin p_id: aviso calculado en pantalla (p_clave, p_titulo, p_modulo).
create or replace function public.registrar_apertura_aviso(p_id uuid default null, p_clave text default null, p_titulo text default null, p_modulo text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  n public.notificaciones;
  uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Sin sesión'; end if;
  if p_id is not null then
    select * into n from public.notificaciones where id = p_id;
    if not found or not public.puede_ver_aviso(n.modulo, n.asignado_a) then return; end if;
    if not n.leida then
      update public.notificaciones
         set leida = true, leida_at = now(), leida_por = uid, leida_por_nombre = public.nombre_persona_cuenta(uid)
       where id = p_id and not leida;
    end if;
    perform public.aviso_registrar_apertura_interna(n.id, null, n.modulo, n.tipo, n.titulo,
      coalesce(nullif(n.datos ->> 'numero', ''), n.codigo_expediente, nullif(n.datos ->> 'codigo', '')), 'ABRIO');
  elsif nullif(trim(coalesce(p_clave, '')), '') is not null then
    perform public.aviso_registrar_apertura_interna(null, left(p_clave, 200), upper(left(p_modulo, 60)), 'CALCULADO', coalesce(p_titulo, p_clave), null, 'ABRIO');
  end if;
end $$;
revoke execute on function public.registrar_apertura_aviso(uuid, text, text, text) from public, anon;
grant execute on function public.registrar_apertura_aviso(uuid, text, text, text) to authenticated;

-- "Marcar todo como leído": cualquier módulo del usuario y queda quién lo hizo
create or replace function public.marcar_notificaciones_leidas(p_ids uuid[])
returns integer language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  v_nombre text := public.nombre_persona_cuenta(auth.uid());
  r public.notificaciones;
  k integer := 0;
begin
  for r in
    update public.notificaciones
       set leida = true, leida_at = now(), leida_por = uid, leida_por_nombre = v_nombre
     where id = any (p_ids) and not leida and public.puede_ver_aviso(modulo, asignado_a)
    returning *
  loop
    k := k + 1;
    perform public.aviso_registrar_apertura_interna(r.id, null, r.modulo, r.tipo, r.titulo,
      coalesce(nullif(r.datos ->> 'numero', ''), r.codigo_expediente, nullif(r.datos ->> 'codigo', '')), 'MARCO_LEIDO');
  end loop;
  return k;
end $$;
revoke execute on function public.marcar_notificaciones_leidas(uuid[]) from public, anon;
grant execute on function public.marcar_notificaciones_leidas(uuid[]) to authenticated;

-- Verificación:
-- select public.mis_modulos_notif();
-- select persona, cuenta, modulo, titulo, accion, abierta_at from public.notificaciones_aperturas order by id desc limit 20;
-- select accion, usuario_nombre, nombre_documento, fecha_hora from public.audit_log where accion in ('ABRIR_AVISO', 'MARCAR_AVISO_LEIDO') order by id desc limit 20;
select 'OK 20270121: avisos al módulo en general y registro de aperturas' as resultado;
