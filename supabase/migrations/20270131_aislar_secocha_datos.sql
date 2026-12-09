-- =====================================================================
-- Aislar Secocha de Arequipa (Williams 2026-12-09)
--
-- Regla: los usuarios de Secocha NO ven datos de Arequipa (stock, clientes, proveedores, trabajadores…).
-- Lo único que se comparte entre sedes es el chat, y lo compartido queda en Gestión documental.
--
-- Qué hace:
--   1. Quita la excepción de 20261203_base_proveedores_clientes.sql en sede_isolation de compras y ventas:
--      proveedores y clientes vuelven a ser de la sede que los registró (Secocha solo ve los suyos).
--      Las políticas permisivas de la base compartida siguen existiendo, pero como sede_isolation es
--      RESTRICTIVA, se aplican junto con ella: el resultado es aislamiento por sede.
--   2. ERP central (Arequipa, sin fila en usuarios_sedes) y SOPORTE siguen viendo todo: sede_usuario() is null.
--
-- No borra ni modifica filas. Es idempotente.
-- Nota: las filas de proveedores/clientes que Arequipa registró y que Secocha ya hubiera visto quedan ocultas
-- para Secocha (sede_id = Arequipa). Los clientes importados por Secocha siguen siendo de Secocha.
-- =====================================================================

begin;

do $$
begin
  if to_regclass('public.compras') is not null
     and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'compras' and column_name = 'sede_id') then
    drop policy if exists sede_isolation on public.compras;
    create policy sede_isolation on public.compras as restrictive for all to authenticated
      using ((select public.sede_usuario()) is null or sede_id = (select public.sede_usuario()))
      with check ((select public.sede_usuario()) is null or sede_id = (select public.sede_usuario()));
  end if;

  if to_regclass('public.ventas') is not null
     and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'ventas' and column_name = 'sede_id') then
    drop policy if exists sede_isolation on public.ventas;
    create policy sede_isolation on public.ventas as restrictive for all to authenticated
      using ((select public.sede_usuario()) is null or sede_id = (select public.sede_usuario()))
      with check ((select public.sede_usuario()) is null or sede_id = (select public.sede_usuario()));
  end if;
end $$;

commit;

-- Verificar (debe devolver filas solo de la sede del usuario al entrar con una cuenta de Secocha):
-- select s.nombre as sede, x.tipo, count(*) from (
--   select sede_id, tipo from public.compras where tipo = 'proveedor'
--   union all select sede_id, tipo from public.ventas where tipo in ('cliente', 'clasificacion_cliente')
-- ) x left join public.sedes s on s.id = x.sede_id group by 1, 2 order by 1, 2;
