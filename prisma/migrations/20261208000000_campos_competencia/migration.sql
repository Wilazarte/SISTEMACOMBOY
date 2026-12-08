-- Campos para el análisis frente a la competencia (2026-12-08). Solo agrega columnas con valor por defecto; no borra ni cambia datos.
ALTER TABLE "Competidor" ADD COLUMN "estrategia" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Competidor" ADD COLUMN "condicionesComerciales" TEXT NOT NULL DEFAULT '';
ALTER TABLE "ProductoCompetencia" ADD COLUMN "fuentePrecio" TEXT NOT NULL DEFAULT '';
