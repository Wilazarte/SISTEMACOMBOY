-- =====================================================================
-- Arequipa: la CAJA GENERAL pasa a llamarse CAJA SECUNDARIA AQP y su cuenta es BCP soles
-- (N° 2158065289080, titular INVERSIONES GLOBAL COMPANY ROUSVID S.A.C.). Ya no se usa la cuenta Interbank.
-- Pegar en Supabase → SQL Editor → Run. Se puede ejecutar varias veces.
--
-- No borra nada ni cambia pagos: los pagos guardan el NOMBRE de la caja como texto, así que los que dicen
-- "CAJA GENERAL" se siguen leyendo (el código los reconoce como nombre anterior). Las cajas de Secocha no se tocan.
-- =====================================================================

do $$
declare
  con_sede boolean := exists (select 1 from information_schema.columns
                               where table_schema = 'public' and table_name = 'cajas' and column_name = 'sede_id')
                      and to_regprocedure('public.sede_central()') is not null;
begin
  if con_sede then
    update public.cajas
       set nombre = 'CAJA SECUNDARIA AQP',
           tipo = 'BCP',
           descripcion = 'Transferencias · BCP cuenta en soles',
           cuentas_bancarias = '[{"banco":"BCP","producto":"Cuenta en soles","moneda":"PEN","numero":"2158065289080","cci":""}]'::jsonb
     where upper(btrim(nombre)) = 'CAJA GENERAL' and sede_id = public.sede_central();
  else
    update public.cajas
       set nombre = 'CAJA SECUNDARIA AQP',
           tipo = 'BCP',
           descripcion = 'Transferencias · BCP cuenta en soles',
           cuentas_bancarias = '[{"banco":"BCP","producto":"Cuenta en soles","moneda":"PEN","numero":"2158065289080","cci":""}]'::jsonb
     where upper(btrim(nombre)) = 'CAJA GENERAL';
  end if;
end $$;

notify pgrst, 'reload schema';

-- Verificación: debe salir CAJA SECUNDARIA AQP con la cuenta BCP 2158065289080
select nombre, tipo, estado, descripcion, cuentas_bancarias from public.cajas where upper(btrim(nombre)) in ('CAJA SECUNDARIA AQP', 'CAJA GENERAL') order by nombre;
