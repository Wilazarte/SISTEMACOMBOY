-- Revierte RLS solo en las tablas que el ERP lee con supabase-js. Las demás tablas
-- quedan con RLS activado (no conviene volver a dejarlas abiertas a anon).
begin;
drop policy if exists "production_orders_logueados" on public.production_orders;
drop policy if exists "production_cost_items_logueados" on public.production_cost_items;
alter table if exists public.production_orders disable row level security;
alter table if exists public.production_cost_items disable row level security;
commit;
