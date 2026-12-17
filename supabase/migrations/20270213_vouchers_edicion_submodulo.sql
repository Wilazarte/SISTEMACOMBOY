-- =====================================================================
-- 20270213 · Voucher de bancarización con permiso de edición por submódulo
--
-- Problema: al registrar un gasto pagado en Logística (AQ, con Edición en Logística por submódulo),
-- el voucher no se subía: Storage respondía "Su usuario no puede subir bauchers". La política
-- tesoreria_vouchers_insert (supabase/fix_vouchers.sql) solo dejaba subir a mi_rol() creador / tesoreria.
--
-- Regla (Williams 2026-12-09): lo que decide Soporte por submódulo (Edición / Solo lectura) es la
-- ÚNICA restricción. Quien puede editar Finanzas o Logística (puede_editar_modulo, 20270132) sube vouchers.
--
-- Qué hace (solo políticas de Storage del bucket "tesoreria", carpeta vouchers/):
--   1. INSERT: creador, tesoreria, o quien puede editar finanzas / logistica, y no es de solo lectura.
--   2. SELECT: además de Compras / Almacén, quien puede editar finanzas / logistica (para ver el voucher).
--   DELETE sin cambios. No borra ni modifica datos. Se puede correr varias veces.
-- =====================================================================

drop policy if exists tesoreria_vouchers_insert on storage.objects;
create policy tesoreria_vouchers_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'tesoreria'
    and name like 'vouchers/%'
    and not coalesce((select p.solo_lectura from public.perfiles p where p.id = auth.uid()), false)
    and (
      public.mi_rol() in ('creador', 'tesoreria')
      or public.puede_editar_modulo('finanzas')
      or public.puede_editar_modulo('logistica')
    )
  );

drop policy if exists tesoreria_vouchers_select on storage.objects;
create policy tesoreria_vouchers_select on storage.objects for select to authenticated
  using (
    bucket_id = 'tesoreria'
    and (
      public.puede_ver('/dashboard/compras')
      or public.puede_ver('/dashboard/almacen')
      or public.puede_editar_modulo('finanzas')
      or public.puede_editar_modulo('logistica')
    )
  );
