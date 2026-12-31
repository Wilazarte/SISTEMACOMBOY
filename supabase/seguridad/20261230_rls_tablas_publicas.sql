-- 2026-12-30: cerrar tablas públicas sin RLS (alerta Supabase rls_disabled_in_public)
-- Proyecto: wfhoczkoixmobxbwrfva (sistemacomboy)
-- Seguro de correr: idempotente. Las tablas que usa el ERP por Prisma (servidor, rol postgres)
-- no se afectan. Las que usa el navegador con supabase-js reciben una política para authenticated.

begin;

-- 1) Tablas que el navegador lee con supabase-js: dar acceso a usuarios logueados
do $$
declare t text;
begin
  foreach t in array array['production_orders','production_cost_items']
  loop
    if to_regclass('public.'||t) is not null then
      execute format('alter table public.%I enable row level security', t);
      if not exists (select 1 from pg_policies where schemaname='public' and tablename=t) then
        execute format('create policy "%s_logueados" on public.%I for all to authenticated using (true) with check (true)', t, t);
      end if;
    end if;
  end loop;
end $$;

-- 2) Todas las demás tablas base de public sin RLS: activar RLS (anon queda bloqueado)
do $$
declare r record;
begin
  for r in
    select c.relname
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r','p') and not c.relrowsecurity
  loop
    execute format('alter table public.%I enable row level security', r.relname);
    raise notice 'RLS activado: %', r.relname;
  end loop;
end $$;

commit;

-- 3) Verificación: debe devolver 0 filas
select c.relname as tabla_sin_rls
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind in ('r','p') and not c.relrowsecurity
order by 1;
