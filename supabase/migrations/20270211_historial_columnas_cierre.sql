-- =====================================================================
-- Arregla "column total_adelantos of relation planilla_historial does not exist" (42703)
-- al pagar y cerrar la planilla. La función cerrar_planilla() (20270206) escribe en
-- columnas que en la base de producción pueden no existir si nunca se corrió
-- supabase/historial_planilla.sql completo. Este script agrega SOLO las columnas que faltan.
-- No borra ni cambia datos. Se puede ejecutar varias veces. Correr ANTES de 20270206
-- (o después; ambos son idempotentes).
-- =====================================================================

alter table public.planilla_historial
  add column if not exists cantidad_trabajadores int,
  add column if not exists creado_por text,
  add column if not exists creado_por_id uuid,
  add column if not exists total_descuento numeric(10,2),
  add column if not exists total_adelantos numeric(10,2) default 0,
  add column if not exists total_conceptos numeric(12,2) default 0,
  add column if not exists total_pagar numeric(10,2),
  add column if not exists total_horas numeric(10,2),
  add column if not exists asistencia_desde date,
  add column if not exists asistencia_hasta date,
  add column if not exists caja_nombre text;

alter table public.planilla_historial_detalle
  add column if not exists orden int,
  add column if not exists dni text,
  add column if not exists cargo text,
  add column if not exists fecha_ingreso date,
  add column if not exists tipo_sueldo text,
  add column if not exists pension text,
  add column if not exists afp_porcentaje numeric(6,2),
  add column if not exists valor_hora numeric(12,4),
  add column if not exists descuento_afp numeric(10,2),
  add column if not exists origen text,
  add column if not exists adelantos numeric(10,2) default 0,
  add column if not exists conceptos numeric(12,2) default 0,
  add column if not exists total_pagar numeric(10,2);

-- Refresca el caché de PostgREST para que la API vea las columnas nuevas de inmediato
notify pgrst, 'reload schema';
