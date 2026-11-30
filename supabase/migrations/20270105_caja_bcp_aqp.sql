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

insert into public.cajas (nombre, tipo, descripcion, cuentas_bancarias, estado, orden) values
  ('BCP - CUENTA PRINCIPAL AQP', 'BCP', 'Transferencias · BCP cuenta principal Arequipa', '[]'::jsonb, 'ACTIVA', 15)
on conflict ((upper(btrim(nombre)))) do update
  set tipo = excluded.tipo,
      descripcion = excluded.descripcion,
      estado = 'ACTIVA',
      orden = excluded.orden;

notify pgrst, 'reload schema';

-- Verificación: debe salir BCP - CUENTA PRINCIPAL AQP como ACTIVA
select nombre, tipo, estado, orden, descripcion from public.cajas order by estado, orden, nombre;
