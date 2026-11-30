-- =====================================================================
-- Nueva caja de Arequipa: "BCP - CUENTA PRINCIPAL AQP" (transferencias por BCP, soles).
-- Se usa en pagos (compras, gastos, planilla, adelantos) y en cobros (Ventas › Cobrar).
-- Pegar en Supabase → SQL Editor → Run. Se puede ejecutar varias veces.
-- Requiere supabase/cajas.sql (tabla public.cajas) y supabase/migrations/20261031_cajas_arequipa.sql.
--
-- No borra nada ni cambia ningún pago. Las cuentas bancarias (N° y CCI) se completan luego en cuentas_bancarias
-- cuando Williams las confirme; mientras tanto la caja funciona sin ellas.
-- =====================================================================

do $$
begin
  if to_regclass('public.cajas') is null then
    raise exception 'Falta la tabla public.cajas: ejecute primero supabase/cajas.sql';
  end if;
end $$;

alter table public.cajas add column if not exists descripcion text;
alter table public.cajas add column if not exists cuentas_bancarias jsonb not null default '[]'::jsonb;

-- Sin ON CONFLICT (la base no tiene el índice único por nombre): inserta solo si no existe, y luego la deja ACTIVA
insert into public.cajas (nombre, tipo, descripcion, cuentas_bancarias, estado, orden)
select 'BCP - CUENTA PRINCIPAL AQP', 'BCP', 'Transferencias · BCP cuenta principal Arequipa', '[]'::jsonb, 'ACTIVA', 15
where not exists (
  select 1 from public.cajas where upper(btrim(nombre)) = 'BCP - CUENTA PRINCIPAL AQP'
);

update public.cajas
   set tipo = 'BCP',
       descripcion = 'Transferencias · BCP cuenta principal Arequipa',
       estado = 'ACTIVA',
       orden = 15
 where upper(btrim(nombre)) = 'BCP - CUENTA PRINCIPAL AQP';

notify pgrst, 'reload schema';

-- Verificación: debe salir BCP - CUENTA PRINCIPAL AQP como ACTIVA
select nombre, tipo, estado, orden, descripcion from public.cajas order by estado, orden, nombre;
