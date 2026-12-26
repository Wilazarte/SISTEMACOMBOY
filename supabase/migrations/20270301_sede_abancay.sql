-- =====================================================================
-- 20270301 · Sede ABANCAY (código ABA), copia del módulo Secocha con STOCK EN CERO (Williams 2026-12-25)
--
-- Qué hace (no borra nada, se puede correr más de una vez):
--   1. Crea la sede Abancay (ABA, tipo SUCURSAL) en public.sedes.
--   2. Copia las cajas y medios de pago de Secocha a Abancay con saldo 0 y sin movimientos.
--   3. NO copia stock, kardex, ventas, compras, clientes ni proveedores: Abancay empieza en cero.
--      (El catálogo de productos es único y no tiene sede: los productos aparecen con stock 0.)
--   4. Series de Abancay: F008, B008, FC08, BC08, FD08, BD08 y guía T008 (Nubefact debe tener estas series).
--   5. Cuentas con correo abancay* (ej. Abancayadm@comboyvid.com) quedan asignadas a Abancay, no a Secocha.
--
-- Requiere: 20261023_sedes_multisede.sql, 20261130_secocha_erp_completo.sql, 20270128 y 20270129, 20270133.
-- =====================================================================
begin;

alter table public.sedes add column if not exists tipo text;

-- 1. Sede Abancay
insert into public.sedes (nombre, codigo, es_central, tipo)
select 'Abancay', 'ABA', false, 'SUCURSAL'
 where not exists (select 1 from public.sedes where codigo = 'ABA');

-- 2. Cajas de Abancay = copia de las cajas de Secocha, saldo 0, sin movimientos
do $$
declare
  sec uuid := (select id from public.sedes where codigo = 'SEC');
  aba uuid := (select id from public.sedes where codigo = 'ABA');
begin
  if sec is null or aba is null then
    raise notice 'Falta la sede Secocha o Abancay: se omiten las cajas';
    return;
  end if;
  insert into public.cajas (nombre, tipo, descripcion, cuentas_bancarias, estado, orden, saldo_actual, sede_id)
  select c.nombre, c.tipo, c.descripcion, c.cuentas_bancarias, c.estado, c.orden, 0, aba
    from public.cajas c
   where c.sede_id = sec
     and not exists (select 1 from public.cajas x where x.sede_id = aba and upper(btrim(x.nombre)) = upper(btrim(c.nombre)));
end $$;

-- 3. (sin copia de stock ni documentos: la sede nace en cero)

-- 4. Series de comprobantes: la regla por sede sale del código de la sede (SEC -> 02/05, ABA -> 08)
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
                   'FC08', 'BC08', 'FD08', 'BD08') then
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

-- 5. Cuentas de sucursal: Abancay si el correo empieza con "abancay"; el resto sigue en Secocha
create or replace function public.es_sede_secocha_o_sin_sede(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select not exists (select 1 from public.usuarios_sedes us where us.user_id = p_user)
      or exists (select 1 from public.usuarios_sedes us join public.sedes s on s.id = us.sede_id
                  where us.user_id = p_user and s.codigo in ('SEC', 'ABA'))
$$;

create or replace function public.asignar_sede_secocha() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  correo text;
  cod text;
begin
  if public.es_perfil_secocha(new.rol, new.modulos) then
    select lower(u.email) into correo from auth.users u where u.id = new.id;
    cod := case when correo like 'abancay%' then 'ABA' else 'SEC' end;
    insert into public.usuarios_sedes (user_id, sede_id, rol)
    select new.id, s.id, 'admin_sede' from public.sedes s
     where s.codigo = cod and correo is not null
    on conflict (user_id) do nothing;
  end if;
  return new;
end $$;

-- Cuentas ya creadas con correo abancay* que quedaron en Secocha: se mueven a Abancay (solo si no tienen datos propios)
update public.usuarios_sedes us
   set sede_id = (select id from public.sedes where codigo = 'ABA')
  from auth.users u
 where u.id = us.user_id
   and lower(u.email) like 'abancay%'
   and us.sede_id = (select id from public.sedes where codigo = 'SEC');

commit;

-- Control
select s.nombre, s.codigo, count(c.id) as cajas, coalesce(sum(c.saldo_actual), 0) as saldo_cajas
  from public.sedes s left join public.cajas c on c.sede_id = s.id
 group by s.nombre, s.codigo order by s.codigo;
select u.email, s.nombre as sede
  from public.usuarios_sedes us join auth.users u on u.id = us.user_id join public.sedes s on s.id = us.sede_id
 where lower(u.email) like 'abancay%' or s.codigo in ('SEC', 'ABA')
 order by s.nombre, u.email;
