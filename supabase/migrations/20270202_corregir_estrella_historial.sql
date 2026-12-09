-- 20270202: corrige el correo viejo "estrellaa@comboyvid.com" en cuentas y en el historial.
-- Datos confirmados por Williams (lista de Usuarios y accesos, 2026-12-09):
--   estrellag@comboyvid.com = GONZALES POMIER ESTRELLA ARACELY (Finanzas, practicante)
--   aracelyc@comboyvid.com  = AHUMADA QUISPE ARACELY CRISTEL (Logística y Almacén)
--   estrellaa@comboyvid.com NO existe en la lista: es el correo viejo.
-- PASO 1 (solo lectura): confirme que el id del perfil viejo es el mismo de estrellag antes de correr el PASO 2.

-- PASO 1: ids
select 'auth' as origen, u.id, u.email from auth.users u where lower(u.email) in ('estrellaa@comboyvid.com','estrellag@comboyvid.com','aracelyc@comboyvid.com')
union all
select 'perfil', p.id, p.usuario from perfiles p where lower(p.usuario) in ('estrellaa@comboyvid.com','estrellag@comboyvid.com','aracelyc@comboyvid.com');

-- PASO 2: solo si el id de estrellaa es el de estrellag (o estrellaa ya no existe en auth).
-- Cuenta de Estrella: correo, usuario y nombre
update perfiles p
set usuario = 'estrellag@comboyvid.com', nombre = 'GONZALES POMIER ESTRELLA ARACELY', nombre_completo = 'GONZALES POMIER ESTRELLA ARACELY'
where p.id = (select user_id from accesos_sistema where lower(correo) = 'estrellag@comboyvid.com' limit 1);

-- Historial: reemplaza el correo viejo por el nombre real en cada documento (solo texto dentro de data; no borra filas).
do $$
declare
  t record;
  n int;
begin
  for t in
    select table_name from information_schema.columns
    where table_schema = 'public' and column_name = 'data' and data_type = 'jsonb'
  loop
    execute format(
      'update public.%I set data = replace(data::text, %L, %L)::jsonb where data::text like %L',
      t.table_name,
      '"estrellaa@comboyvid.com"', '"GONZALES POMIER ESTRELLA ARACELY"',
      '%estrellaa@comboyvid.com%'
    );
    get diagnostics n = row_count;
    if n > 0 then raise notice '% : % filas corregidas', t.table_name, n; end if;
  end loop;
end $$;

-- Revisión final: no debe quedar ningún dato con el correo viejo
-- (si quedan filas, revisar la tabla indicada antes de cerrar)
