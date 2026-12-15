-- =====================================================================
-- SECOCHA: series 006 (local SUNAT 0006, asignado en Nubefact)
--
-- Secocha emite F006, B006, FC06, BC06, FD06, BD06 y guía T006 (antes F002/B002/FC02…).
-- Decisión de Williams 2026-12-15: Secocha usa 006 y Arequipa también queda en 006.
-- Aviso: F006/B006/... comparten contador con Arequipa (siguiente_numero es global por serie).
--
-- Correr después de 20270126 y 20261223_series_006. Se puede correr más de una vez.
-- Solo cambia la regla de notas de Secocha: acepta 06 (y 02 para lo ya emitido).
-- =====================================================================

begin;

create or replace function public.siguiente_numero_cpe(serie text) returns integer
language plpgsql security definer set search_path = public as $$
declare
  rol text := public.mi_rol();
  propia uuid := public.sede_usuario();
  n integer;
begin
  if serie not in ('FC01', 'BC01', 'FD01', 'BD01', 'FC02', 'BC02', 'FD02', 'BD02', 'FC05', 'BC05', 'FD05', 'BD05', 'FC06', 'BC06', 'FD06', 'BD06') then
    raise exception 'Serie inválida: %', serie using errcode = '22023';
  end if;
  if rol is null or rol not in ('creador', 'soporte', 'tesoreria', 'logistica', 'ventas', 'sucursal') then
    raise exception 'Su usuario no puede emitir notas de crédito ni de débito' using errcode = '42501';
  end if;
  -- Usuario de sede: solo series de la sucursal (terminan en 06, o 02 lo ya emitido)
  if propia is not null and serie !~ '(02|06)$' then
    raise exception 'La sede Secocha emite notas con series FC06, BC06, FD06 y BD06' using errcode = '42501';
  end if;
  insert into public.compras (tipo, id, data)
  values ('contador', '00000000-0000-0000-0000-000000000001', jsonb_build_object(serie, 1))
  on conflict (tipo, id) do update
    set data = public.compras.data || jsonb_build_object(serie, coalesce((public.compras.data ->> serie)::integer, 0) + 1)
  returning (data ->> serie)::integer into n;
  return n;
end $$;
revoke all on function public.siguiente_numero_cpe(text) from public, anon;
grant execute on function public.siguiente_numero_cpe(text) to authenticated;

commit;
