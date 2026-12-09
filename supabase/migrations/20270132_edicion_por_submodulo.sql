-- =====================================================================
-- 20270132 · Edición por submódulo sin depender del módulo principal (Williams 2026-12-09)
--
-- Regla: lo que decide Soporte en Usuarios y accesos (Edición / Solo lectura / Ninguno por submódulo)
-- es la ÚNICA restricción. Un usuario con Edición en un submódulo de un módulo (principal o adicional)
-- puede guardar ahí, sin importar cuál es su módulo principal.
--
-- Qué hace:
--   1. public.puede_editar_modulo(modulo): true si el usuario tiene Edición explícita en algún submódulo
--      de ese módulo (perfiles.permisos_submodulos), o si no hay restricción configurada y su rol principal
--      o adicional pertenece a ese módulo (lo de siempre). Si Soporte puso Solo lectura / Ninguno en el
--      módulo y ningún submódulo quedó en Edición, el rol no basta: manda Soporte.
--   2. siguiente_numero(): GST (códigos de gasto) y OC aceptan puede_editar_modulo; antes solo leían mi_rol()
--      (el rol principal), así que un usuario de Logística con Logística como módulo adicional no podía codificar.
--   3. siguiente_numero_cot_prov(): la cotización de gasto acepta puede_editar_modulo('finanzas' / 'logistica').
--   4. compras_escribir: Logística (con Edición) escribe facturas/gastos, además de sus tipos de siempre.
--
-- No borra ni modifica datos. Se puede correr varias veces. Sede: sede_isolation (restrictiva) sigue aplicando.
-- =====================================================================

create or replace function public.puede_editar_modulo(p_modulo text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  niveles jsonb := coalesce((select permisos_submodulos -> p_modulo from public.perfiles where id = auth.uid()), '{}'::jsonb);
  roles_modulo text[] := case p_modulo
    when 'logistica' then array['logistica', 'almacen']
    when 'almacen' then array['almacen']
    when 'finanzas' then array['tesoreria', 'planilla', 'finanzas']
    when 'produccion' then array['produccion']
    when 'ventas' then array['ventas']
    else array[]::text[] end;
  hay_edicion boolean;
  hay_restriccion boolean;
begin
  select bool_or(v = 'edicion'), bool_or(v in ('lectura', 'ninguno'))
    into hay_edicion, hay_restriccion
    from jsonb_each_text(niveles) as n(k, v);
  if coalesce(hay_edicion, false) then return true; end if;
  if coalesce(hay_restriccion, false) then return false; end if;
  return public.mis_roles() && roles_modulo;
end $$;

revoke all on function public.puede_editar_modulo(text) from public, anon;
grant execute on function public.puede_editar_modulo(text) to authenticated, service_role;

-- 2. Numeración: OC, GST y resto de series como antes, pero con puede_editar_modulo --------------------------
create or replace function public.siguiente_numero(serie text) returns integer
language plpgsql security definer set search_path to 'public' as $function$
declare
  rol text := public.mi_rol();
  n integer;
begin
  if serie = 'REQ' and rol not in ('creador', 'almacen') then
    raise exception 'Su usuario no puede emitir requerimientos' using errcode = '42501';
  elsif serie = 'OC' and not (rol in ('creador', 'tesoreria', 'logistica') or public.puede_editar_modulo('logistica')) then
    raise exception 'Su usuario no puede emitir órdenes de compra' using errcode = '42501';
  elsif serie = 'DJ' and rol is distinct from 'creador' then
    raise exception 'Su usuario no puede aprobar declaraciones juradas' using errcode = '42501';
  elsif serie in ('NP', 'F001', 'B001', 'F005', 'B005', 'T005', 'F006', 'B006', 'T006', 'OD') and rol not in ('ventas', 'creador', 'tesoreria') then
    raise exception 'Su usuario no puede emitir documentos de venta' using errcode = '42501';
  elsif serie = 'GST' and not (rol in ('creador', 'tesoreria') or public.puede_editar_modulo('finanzas') or public.puede_editar_modulo('logistica')) then
    raise exception 'Su usuario no puede codificar gastos' using errcode = '42501';
  elsif (serie in ('BOL', 'RCT') or serie ~ '^BOL_[0-9]{4}$') and rol not in ('creador', 'planilla', 'tesoreria', 'admin') then
    raise exception 'Su usuario no puede emitir boletas ni requerimientos de contratista' using errcode = '42501';
  elsif serie in ('EQ', 'OP', 'VPI') and rol not in ('creador', 'almacen') then
    raise exception 'Su usuario no puede registrar producción ni equipos terminados' using errcode = '42501';
  elsif (serie not in ('REQ', 'OC', 'DJ', 'NP', 'F001', 'B001', 'F005', 'B005', 'T005', 'F006', 'B006', 'T006', 'OD', 'BOL', 'GST', 'RCT', 'EQ', 'OP', 'VPI') and serie !~ '^BOL_[0-9]{4}$') or rol is null then
    raise exception 'Serie inválida: %', serie using errcode = '22023';
  end if;

  insert into public.compras (tipo, id, data)
  values ('contador', '00000000-0000-0000-0000-000000000001', jsonb_build_object(serie, 1))
  on conflict (tipo, id) do update
    set data = public.compras.data || jsonb_build_object(serie, coalesce((public.compras.data ->> serie)::integer, 0) + 1)
  returning (data ->> serie)::integer into n;
  return n;
end $function$;

revoke all on function public.siguiente_numero(text) from public, anon;
grant execute on function public.siguiente_numero(text) to authenticated;

-- 3. Cotización de gasto (COT-PROV) -------------------------------------------------------------------------
create or replace function public.siguiente_numero_cot_prov() returns integer
language plpgsql security definer set search_path = public as $$
declare
  rol text := public.mi_rol();
  clave text := 'COTPROV_' || to_char(now() at time zone 'America/Lima', 'YYYY');
  n integer;
begin
  if not (coalesce(rol, '') in ('creador', 'soporte', 'tesoreria', 'finanzas')
          or public.puede_editar_modulo('finanzas') or public.puede_editar_modulo('logistica')) then
    raise exception 'Su usuario no puede generar códigos de cotización de gastos' using errcode = '42501';
  end if;

  insert into public.compras (tipo, id, data)
  values ('contador', '00000000-0000-0000-0000-000000000001', jsonb_build_object(clave, 1))
  on conflict (tipo, id) do update
    set data = public.compras.data || jsonb_build_object(clave, coalesce((public.compras.data ->> clave)::integer, 0) + 1)
  returning (data ->> clave)::integer into n;
  return n;
end $$;

revoke all on function public.siguiente_numero_cot_prov() from public, anon;
grant execute on function public.siguiente_numero_cot_prov() to authenticated;

-- 4. Escritura de compras: Logística con Edición registra gastos (facturas) además de sus tipos de siempre ----------
drop policy if exists compras_escribir on public.compras;
create policy compras_escribir on public.compras for all to authenticated
  using (
    tipo <> 'contador'
    and (
      tiene_algun_rol(array['creador'::text, 'tesoreria'::text])
      or (tiene_algun_rol(array['almacen'::text]) and tipo = any (array['req_pendiente'::text, 'req_procesado'::text, 'orden'::text, 'guia'::text]))
      or (tiene_algun_rol(array['logistica'::text]) and tipo = any (array['req_pendiente'::text, 'req_procesado'::text, 'cotizacion'::text, 'orden'::text, 'guia'::text]))
      or (public.puede_editar_modulo('logistica') and tipo = any (array['req_pendiente'::text, 'req_procesado'::text, 'cotizacion'::text, 'orden'::text, 'guia'::text, 'factura'::text]))
    )
  )
  with check (
    tipo <> 'contador'
    and (
      tiene_algun_rol(array['creador'::text, 'tesoreria'::text])
      or (tiene_algun_rol(array['almacen'::text]) and tipo = any (array['req_pendiente'::text, 'req_procesado'::text, 'orden'::text, 'guia'::text]))
      or (tiene_algun_rol(array['logistica'::text]) and tipo = any (array['req_pendiente'::text, 'req_procesado'::text, 'cotizacion'::text, 'orden'::text, 'guia'::text]))
      or (public.puede_editar_modulo('logistica') and tipo = any (array['req_pendiente'::text, 'req_procesado'::text, 'cotizacion'::text, 'orden'::text, 'guia'::text, 'factura'::text]))
    )
  );
