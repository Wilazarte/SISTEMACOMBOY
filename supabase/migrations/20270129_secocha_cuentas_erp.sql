-- =====================================================================
-- 20270129 · Cuentas de Secocha creadas en Soporte › Usuarios y accesos (Williams 2026-12-08)
-- Síntoma: la cuenta entra pero ve el DASHBOARD vacío (ej. patriciac@comboyvid.com).
-- Causa: Accesos guardaba perfiles.modulos = {/secocha} (la pantalla antigua /secocha ya no existe). El
--        administrador de Secocha usa el ERP completo en modo Secocha con modulos = {*} (como sucsecocha).
-- Arreglo:
--   1. Las cuentas rol 'sucursal' con solo {/secocha} y sede Secocha pasan a {*}.
--   2. Trigger: si Accesos vuelve a guardar {/secocha} para una cuenta de Secocha, se guarda {*}.
-- Solo cuentas con sede Secocha (o aún sin sede): las antiguas asignadas a Arequipa no se tocan. No borra nada.
-- Correr DESPUÉS de 20270128_secocha_usuarios_sedes.sql. Se puede correr más de una vez.
-- =====================================================================
begin;

create or replace function public.es_sede_secocha_o_sin_sede(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select not exists (select 1 from public.usuarios_sedes us where us.user_id = p_user)
      or exists (select 1 from public.usuarios_sedes us join public.sedes s on s.id = us.sede_id
                  where us.user_id = p_user and s.codigo = 'SEC')
$$;

-- 1. Cuentas ya creadas
update public.perfiles p
   set modulos = array['*']::text[]
 where p.rol = 'sucursal'
   and coalesce(array_length(p.modulos, 1), 0) > 0
   and p.modulos <@ array['/secocha']::text[]
   and exists (select 1 from public.usuarios_sedes us join public.sedes s on s.id = us.sede_id
                where us.user_id = p.id and s.codigo = 'SEC');

-- 2. Desde ahora
create or replace function public.secocha_modulos_erp() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.rol = 'sucursal'
     and coalesce(array_length(new.modulos, 1), 0) > 0
     and new.modulos <@ array['/secocha']::text[]
     and public.es_sede_secocha_o_sin_sede(new.id) then
    new.modulos := array['*']::text[];
  end if;
  return new;
end $$;

drop trigger if exists perfiles_secocha_modulos_erp on public.perfiles;
create trigger perfiles_secocha_modulos_erp before insert or update of rol, modulos on public.perfiles
  for each row execute function public.secocha_modulos_erp();

commit;

-- Control: cuentas de Secocha (deben decir modulos {*} y sede Secocha)
select p.usuario, p.rol, p.modulos, coalesce(s.nombre, 'SIN SEDE') as sede
  from public.perfiles p
  left join public.usuarios_sedes us on us.user_id = p.id
  left join public.sedes s on s.id = us.sede_id
 where p.rol = 'sucursal'
 order by sede, p.usuario;
