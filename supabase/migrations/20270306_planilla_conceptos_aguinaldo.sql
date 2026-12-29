-- Planilla > Bonos y viáticos: nuevo tipo AGUINALDO (gratificación, régimen pequeña empresa).
-- Ejecutar en Supabase SQL Editor después de 20270204 y 20270205/20270206 (si ya están aplicados).

alter table public.planilla_conceptos drop constraint if exists planilla_conceptos_valores_check;
alter table public.planilla_conceptos add constraint planilla_conceptos_valores_check
  check (coalesce(btrim(trabajador_id), '') <> '' and monto > 0 and upper(tipo) in ('BONO', 'VIATICO', 'AGUINALDO', 'OTRO')
         and upper(estado) in ('PENDIENTE', 'PAGADO', 'ANULADO')
         and (dni is null or dni = '' or dni ~ '^\d{8}$')) not valid;
