-- =====================================================================
-- 20270128 · Usuarios de Secocha sin sede asignada (Williams 2026-12-08)
-- Síntoma: al entrar sale "Su usuario no tiene sede asignada. El administrador debe registrarlo en usuarios_sedes."
-- Causa: Soporte › Usuarios y accesos crea la cuenta con módulo Secocha (perfiles.rol = 'sucursal',
--        modulos = {/secocha}) pero nunca creaba su fila en usuarios_sedes.
-- Arreglo:
--   1. Asigna la sede Secocha a toda cuenta de Secocha que no tenga sede (ej. patriciac@comboyvid.com).
--   2. Trigger en perfiles: desde ahora, cada cuenta nueva (o cambiada) a Secocha recibe su sede sola.
-- No cambia ninguna fila que ya exista en usuarios_sedes. No borra nada. Se puede correr más de una vez.
-- =====================================================================
begin;

-- Cuenta de Secocha: rol 'sucursal' o solo el módulo /secocha
create or replace function public.es_perfil_secocha(p_rol text, p_modulos text[]) returns boolean
language sql immutable as $$
  select coalesce(p_rol, '') = 'sucursal'
      or (coalesce(array_length(p_modulos, 1), 0) > 0 and p_modulos <@ array['/secocha']::text[])
$$;

-- 1. Cuentas de Secocha que hoy no tienen sede
insert into public.usuarios_sedes (user_id, sede_id, rol)
select p.id, s.id, 'admin_sede'
  from public.perfiles p
  join public.sedes s on s.codigo = 'SEC'
 where public.es_perfil_secocha(p.rol, p.modulos)
   and exists (select 1 from auth.users u where u.id = p.id)
   and not exists (select 1 from public.usuarios_sedes us where us.user_id = p.id)
on conflict (user_id) do nothing;

-- 2. Desde ahora: al crear o cambiar una cuenta a Secocha, su sede se asigna sola
create or replace function public.asignar_sede_secocha() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.es_perfil_secocha(new.rol, new.modulos) then
    insert into public.usuarios_sedes (user_id, sede_id, rol)
    select new.id, s.id, 'admin_sede' from public.sedes s
     where s.codigo = 'SEC' and exists (select 1 from auth.users u where u.id = new.id)
    on conflict (user_id) do nothing;
  end if;
  return new;
end $$;

drop trigger if exists perfiles_asignar_sede_secocha on public.perfiles;
create trigger perfiles_asignar_sede_secocha after insert or update of rol, modulos on public.perfiles
  for each row execute function public.asignar_sede_secocha();

commit;

-- Control: cuentas de Secocha y su sede (todas deben decir Secocha; ninguna "SIN SEDE")
select p.usuario, p.rol, p.modulos, coalesce(s.nombre, 'SIN SEDE') as sede, us.rol as rol_sede
  from public.perfiles p
  left join public.usuarios_sedes us on us.user_id = p.id
  left join public.sedes s on s.id = us.sede_id
 where public.es_perfil_secocha(p.rol, p.modulos)
 order by sede, p.usuario;
