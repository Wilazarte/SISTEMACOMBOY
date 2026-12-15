-- =====================================================================
-- SECOCHA: series 005 (local SUNAT 0006, asignado en Nubefact)
--
-- Secocha emite F005, B005, FC05, BC05, FD05, BD05 y guía T005 (según Nubefact, última imagen).
-- Decisión de Williams 2026-12-15: Nubefact queda con Secocha 005 y Local Principal (Arequipa) 006.
-- AVISO: F005/B005 tienen correlativo compartido con documentos de Arequipa emitidos antes; revisar.
--
-- Correr después de 20270126, 20261218 y 20261223_series_006. Se puede correr más de una vez.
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
  -- Usuario de sede: solo series de la sucursal (terminan en 05, o 02 lo ya emitido)
  if propia is not null and serie !~ '(02|05)$' then
    raise exception 'La sede Secocha emite notas con series FC05, BC05, FD05 y BD05' using errcode = '42501';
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
