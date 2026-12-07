-- =====================================================================
-- REGISTROS POR MÓDULO (Williams 2026-12-07: programar las fichas "en preparación")
--
-- Una sola tabla para los registros nuevos de cada módulo (flota, combustible, mantenimiento, no conformidades,
-- estudio de mercado, postventa, presupuesto, cierre mensual, etc.). Cada fila: módulo, tipo (la ficha), datos
-- (jsonb), estado, y quién la creó y la cambió por NOMBRE de persona, con historial. NUNCA se borra: se anula.
--
-- RLS: cada módulo ve y escribe solo lo suyo (COMERCIAL, LOGISTICA, PRODUCCION, FINANZAS); SOPORTE todo;
-- GERENCIA solo lee. El módulo del usuario sale de puente_mi_modulo() (SQL 20270115).
-- No toca compras, ventas, cajas ni ningún dato existente. Es idempotente.
-- Correr DESPUÉS de 20270115_puente_modulos.sql.
-- =====================================================================

begin;

do $$
begin
  if to_regprocedure('public.puente_mi_modulo()') is null then
    raise exception 'Falta correr primero 20270115_puente_modulos.sql';
  end if;
end $$;

create table if not exists public.registros_modulo (
  id            uuid primary key default gen_random_uuid(),
  modulo        text not null check (modulo in ('COMERCIAL', 'LOGISTICA', 'PRODUCCION', 'FINANZAS')),
  tipo          text not null,               -- slug de la ficha: flota, combustible, no-conformidades…
  data          jsonb not null default '{}'::jsonb,
  estado        text not null default 'ACTIVO',
  creado_por    uuid default auth.uid(),
  creado_por_nombre text,
  creado_en     timestamptz not null default now(),
  actualizado_por_nombre text,
  actualizado_en timestamptz,
  historial     jsonb not null default '[]'::jsonb
);
create index if not exists registros_modulo_tipo_idx on public.registros_modulo (modulo, tipo, creado_en desc);

alter table public.registros_modulo enable row level security;

drop policy if exists registros_modulo_ver on public.registros_modulo;
create policy registros_modulo_ver on public.registros_modulo for select to authenticated
  using (public.puente_mi_modulo() in ('SOPORTE', 'GERENCIA') or modulo = public.puente_mi_modulo());

drop policy if exists registros_modulo_crear on public.registros_modulo;
create policy registros_modulo_crear on public.registros_modulo for insert to authenticated
  with check (public.puente_mi_modulo() = 'SOPORTE' or modulo = public.puente_mi_modulo());

drop policy if exists registros_modulo_editar on public.registros_modulo;
create policy registros_modulo_editar on public.registros_modulo for update to authenticated
  using (public.puente_mi_modulo() = 'SOPORTE' or modulo = public.puente_mi_modulo())
  with check (public.puente_mi_modulo() = 'SOPORTE' or modulo = public.puente_mi_modulo());
-- Sin política de DELETE: nadie borra (se anula con estado = 'ANULADO').

-- Quién y cuándo: lo pone la base (no se puede falsear desde el navegador)
create or replace function public.registros_modulo_sellar() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  quien text := coalesce(public.puente_mi_nombre(), 'Sistema');
begin
  if tg_op = 'INSERT' then
    new.creado_por := auth.uid();
    new.creado_por_nombre := quien;
    new.creado_en := now();
    new.historial := jsonb_build_array(jsonb_build_object('fecha', now(), 'accion', 'CREADO', 'persona', quien));
  else
    new.creado_por := old.creado_por;
    new.creado_por_nombre := old.creado_por_nombre;
    new.creado_en := old.creado_en;
    new.modulo := old.modulo;
    new.tipo := old.tipo;
    new.actualizado_por_nombre := quien;
    new.actualizado_en := now();
    new.historial := old.historial || jsonb_build_array(jsonb_build_object(
      'fecha', now(), 'persona', quien,
      'accion', case when new.estado is distinct from old.estado then 'ESTADO ' || new.estado else 'EDITADO' end));
  end if;
  return new;
end $$;

drop trigger if exists registros_modulo_sellar on public.registros_modulo;
create trigger registros_modulo_sellar before insert or update on public.registros_modulo
  for each row execute function public.registros_modulo_sellar();

-- Tiempo real
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'registros_modulo') then
    alter publication supabase_realtime add table public.registros_modulo;
  end if;
end $$;

commit;

-- Revisar:
-- select modulo, tipo, count(*) from public.registros_modulo group by 1, 2 order by 1, 2;
