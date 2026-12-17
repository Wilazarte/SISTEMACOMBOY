-- Registro de trámite (TIVe / placa) para la sede Secocha: datos del vehículo, DUA/ítem de aduanas y boleta enlazada.
-- SOLO AGREGA columnas con valor por defecto ''. No cambia ni borra datos existentes.
-- NO EJECUTAR hasta que Williams lo apruebe (y que la ubicación del formulario esté decidida).

ALTER TABLE "Tramite"
  ADD COLUMN IF NOT EXISTS "sede"            TEXT NOT NULL DEFAULT '',   -- '' (Arequipa) | 'SECOCHA'
  ADD COLUMN IF NOT EXISTS "marcaVehiculo"   TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "modelo"          TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "color"           TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "anioFabricacion" TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "serieChasis"     TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "vin"             TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "dua"             TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "itemAduanas"     TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "boletaNumero"    TEXT NOT NULL DEFAULT '',   -- número de la boleta de venta enlazada (ej. B005-00001234)
  ADD COLUMN IF NOT EXISTS "boletaRef"       TEXT NOT NULL DEFAULT '';   -- id del comprobante en el sistema de ventas

CREATE INDEX IF NOT EXISTS "Tramite_sede_idx" ON "Tramite" ("sede");
