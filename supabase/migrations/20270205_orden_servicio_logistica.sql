-- =====================================================================
-- 20270205 · Órdenes de servicio (OS) en Logística (Williams 2026-12-10)
-- Igual que la OC (20270125, 20270126, 20270132): quien tenga Logística emite la OS
-- sin restricciones extra. Solo cambia permisos y numeración; no borra ni modifica datos.
--   1) siguiente_numero_os(): acepta creador, tesorería y logística (rol o Edición de Logística).
--   2) compras_escribir: Logística (rol o Edición) puede insertar/editar tipo 'orden_servicio'.
-- Requiere 20261030 (función y contador) y 20270132 (puede_editar_modulo). Se puede correr varias veces.
-- =====================================================================

-- 1) Numeración OS-001-2026 -----------------------------------------
create or replace function public.siguiente_numero_os() returns integer
language plpgsql security definer set search_path = public as $$
declare
  clave text := 'OS_' || to_char(now() at time zone 'America/Lima', 'YYYY');
  n integer;
begin
  if not (
    tiene_algun_rol(array['creador'::text, 'tesoreria'::text, 'logistica'::text])
    or public.puede_editar_modulo('logistica')
  ) then
    raise exception 'Su usuario no puede emitir órdenes de servicio' using errcode = '42501';
  end if;

  insert into public.compras (tipo, id, data)
  values ('contador', '00000000-0000-0000-0000-000000000001', jsonb_build_object(clave, 1))
  on conflict (tipo, id) do update
    set data = public.compras.data || jsonb_build_object(clave, coalesce((public.compras.data ->> clave)::integer, 0) + 1)
  returning (data ->> clave)::integer into n;
  return n;
end $$;

revoke all on function public.siguiente_numero_os() from public, anon;
grant execute on function public.siguiente_numero_os() to authenticated;

-- 2) Escritura: OS para Logística (rol o Edición) ---------------------
drop policy if exists compras_escribir on public.compras;
create policy compras_escribir on public.compras for all to authenticated
  using (
    tipo <> 'contador'
    and (
      tiene_algun_rol(array['creador'::text, 'tesoreria'::text])
      or (tiene_algun_rol(array['almacen'::text]) and tipo = any (array['req_pendiente'::text, 'req_procesado'::text, 'orden'::text, 'guia'::text]))
      or (tiene_algun_rol(array['logistica'::text]) and tipo = any (array['req_pendiente'::text, 'req_procesado'::text, 'cotizacion'::text, 'orden'::text, 'orden_servicio'::text, 'guia'::text]))
      or (public.puede_editar_modulo('logistica') and tipo = any (array['req_pendiente'::text, 'req_procesado'::text, 'cotizacion'::text, 'orden'::text, 'orden_servicio'::text, 'guia'::text, 'factura'::text]))
    )
  )
  with check (
    tipo <> 'contador'
    and (
      tiene_algun_rol(array['creador'::text, 'tesoreria'::text])
      or (tiene_algun_rol(array['almacen'::text]) and tipo = any (array['req_pendiente'::text, 'req_procesado'::text, 'orden'::text, 'guia'::text]))
      or (tiene_algun_rol(array['logistica'::text]) and tipo = any (array['req_pendiente'::text, 'req_procesado'::text, 'cotizacion'::text, 'orden'::text, 'orden_servicio'::text, 'guia'::text]))
      or (public.puede_editar_modulo('logistica') and tipo = any (array['req_pendiente'::text, 'req_procesado'::text, 'cotizacion'::text, 'orden'::text, 'orden_servicio'::text, 'guia'::text, 'factura'::text]))
    )
  );

-- Verificación: deben dar true.
select position('logistica' in pg_get_functiondef('public.siguiente_numero_os()'::regprocedure)) > 0 as os_logistica_ok;
