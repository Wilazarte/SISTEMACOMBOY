-- =====================================================================
-- Arregla 'column "planilla_id" of relation "adelantos" does not exist' (42703)
-- al pagar y cerrar la planilla. El cierre (cerrar_planilla) marca los adelantos
-- DESCONTADO con planilla_id y descontado_en. En producción esas columnas pueden no
-- existir si nunca se corrió supabase/adelantos.sql completo.
-- Solo agrega columnas que falten. No borra ni cambia datos. Se puede ejecutar varias veces.
-- =====================================================================

alter table public.adelantos
  add column if not exists trabajador_nombre text,
  add column if not exists dni text,
  add column if not exists fecha date not null default current_date,
  add column if not exists monto numeric(10,2) not null default 0,
  add column if not exists motivo text,
  add column if not exists estado text not null default 'PENDIENTE',
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now(),
  add column if not exists updated_by uuid default auth.uid(),
  add column if not exists planilla_id uuid,
  add column if not exists descontado_en timestamptz;

notify pgrst, 'reload schema';
