-- =====================================================================
-- 20270125 · Logística puede emitir la OC (Williams 2026-12-07)
-- La política compras_escribir no incluía el rol logistica: al emitir una OC
-- el sistema devolvía "sin autorización". Se agrega logistica SOLO para los tipos
-- de Logística: REQ, cotización, orden de compra y guía. Tesorería, creador y almacén
-- siguen igual. No borra ni modifica datos. Se puede correr varias veces.
-- =====================================================================

drop policy if exists compras_escribir on public.compras;
create policy compras_escribir on public.compras for all to authenticated
  using (
    tipo <> 'contador'
    and (
      tiene_algun_rol(array['creador'::text, 'tesoreria'::text])
      or (tiene_algun_rol(array['almacen'::text]) and tipo = any (array['req_pendiente'::text, 'req_procesado'::text, 'orden'::text, 'guia'::text]))
      or (tiene_algun_rol(array['logistica'::text]) and tipo = any (array['req_pendiente'::text, 'req_procesado'::text, 'cotizacion'::text, 'orden'::text, 'guia'::text]))
    )
  )
  with check (
    tipo <> 'contador'
    and (
      tiene_algun_rol(array['creador'::text, 'tesoreria'::text])
      or (tiene_algun_rol(array['almacen'::text]) and tipo = any (array['req_pendiente'::text, 'req_procesado'::text, 'orden'::text, 'guia'::text]))
      or (tiene_algun_rol(array['logistica'::text]) and tipo = any (array['req_pendiente'::text, 'req_procesado'::text, 'cotizacion'::text, 'orden'::text, 'guia'::text]))
    )
  );
