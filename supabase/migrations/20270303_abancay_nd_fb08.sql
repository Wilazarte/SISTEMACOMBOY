-- =====================================================================
-- 20270303 · Abancay: nota de débito de factura FB08 (Williams 2026-12-28)
-- Nubefact registró la sede Abancay con F008, FC08, FB08, B008, BC08, BD08 y T008.
-- Esta versión de siguiente_numero_cpe acepta FB08 además de lo de 20270301. Nada más.
-- Requiere 20270301. Se puede correr más de una vez.
-- =====================================================================
begin;

create or replace function public.siguiente_numero_cpe(serie text) returns integer
language plpgsql security definer set search_path = public as $$
declare
  rol text := public.mi_rol();
  propia uuid := public.sede_usuario();
  cod_sede text;
  n integer;
begin
  if serie not in ('FC01', 'BC01', 'FD01', 'BD01',
                   'FC02', 'BC02', 'FD02', 'BD02',
                   'FC05', 'BC05', 'FD05', 'BD05',
                   'FC06', 'BC06', 'FD06', 'BD06',
                   'FC08', 'BC08', 'FD08', 'BD08', 'FB08') then
    raise exception 'Serie inválida: %', serie using errcode = '22023';
  end if;
  if rol is null or rol not in ('creador', 'soporte', 'tesoreria', 'logistica', 'ventas', 'sucursal') then
    raise exception 'Su usuario no puede emitir notas de crédito ni de débito' using errcode = '42501';
  end if;
  -- Usuario de sede: solo sus series (Secocha 05/02, Abancay 08)
  if propia is not null then
    select codigo into cod_sede from public.sedes where id = propia;
    if cod_sede = 'ABA' and serie !~ '08$' then
      raise exception 'La sede Abancay emite con series FC08, BC08, FD08 y BD08' using errcode = '42501';
    elsif cod_sede is distinct from 'ABA' and serie !~ '(02|05)$' then
      raise exception 'La sede Secocha emite notas con series FC05, BC05, FD05 y BD05' using errcode = '42501';
    end if;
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
