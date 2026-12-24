-- =====================================================================
-- Planilla › Gratificación (medio sueldo) como concepto de Bonos y viáticos.
-- Pegar en Supabase → SQL Editor → Run. Se puede ejecutar varias veces.
-- Requiere 20270204_planilla_conceptos.sql. Solo amplía los tipos permitidos.
-- =====================================================================

alter table public.planilla_conceptos drop constraint if exists planilla_conceptos_valores_check;
alter table public.planilla_conceptos add constraint planilla_conceptos_valores_check
  check (coalesce(btrim(trabajador_id), '') <> '' and monto > 0
         and upper(tipo) in ('BONO', 'VIATICO', 'GRATIFICACION', 'OTRO')
         and upper(estado) in ('PENDIENTE', 'PAGADO', 'ANULADO')
         and (dni is null or dni = '' or dni ~ '^\d{8}$')) not valid;
