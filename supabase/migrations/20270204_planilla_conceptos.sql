-- =====================================================================
-- Planilla › Bonos y viáticos (conceptos que SUMAN al sueldo del periodo).
-- Pegar en Supabase → SQL Editor → Run. Se puede ejecutar varias veces.
-- Requiere public.mi_rol(), public.puede_ver() y planilla_historial.
-- Los conceptos no se borran: se anulan (ANULADO). Al pagar la planilla pasan a PAGADO.
-- =====================================================================

create table if not exists public.planilla_conceptos (
  id uuid primary key default gen_random_uuid()
);
alter table public.planilla_conceptos
  add column if not exists trabajador_id text,
  add column if not exists trabajador_nombre text,
  add column if not exists dni text,
  add column if not exists periodo text,                -- "SEMANA 41 - OCTUBRE 2026" / "MENSUAL - DICIEMBRE 2026"
  add column if not exists tipo text not null default 'BONO', -- BONO | VIATICO | OTRO
  add column if not exists concepto text,
  add column if not exists fecha date not null default current_date,
  add column if not exists monto numeric(10,2) not null default 0,
  add column if not exists estado text not null default 'PENDIENTE', -- PENDIENTE | PAGADO | ANULADO
  add column if not exists sede text,
  add column if not exists planilla_id uuid,            -- planilla_historial.id donde se pagó
  add column if not exists pagado_en timestamptz,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now(),
  add column if not exists updated_by uuid default auth.uid();

alter table public.planilla_conceptos drop constraint if exists planilla_conceptos_valores_check;
alter table public.planilla_conceptos add constraint planilla_conceptos_valores_check
  check (coalesce(btrim(trabajador_id), '') <> '' and monto > 0 and upper(tipo) in ('BONO', 'VIATICO', 'OTRO')
         and upper(estado) in ('PENDIENTE', 'PAGADO', 'ANULADO')
         and (dni is null or dni = '' or dni ~ '^\d{8}$')) not valid;

do $$
begin
  if to_regclass('public.planilla_historial') is not null
     and not exists (select 1 from pg_constraint where conname = 'planilla_conceptos_planilla_id_fkey') then
    alter table public.planilla_conceptos add constraint planilla_conceptos_planilla_id_fkey
      foreign key (planilla_id) references public.planilla_historial (id) on delete set null not valid;
  end if;
end $$;
create index if not exists planilla_conceptos_pendientes_idx on public.planilla_conceptos (upper(estado), periodo, trabajador_id);

-- Un concepto PAGADO no se modifica ni se borra. PAGADO solo lo pone el cierre de planilla (con planilla_id).
create or replace function public.planilla_conceptos_actualizado() returns trigger
language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Los bonos y viáticos no se eliminan: anúlelos' using errcode = '55000';
  end if;
  if upper(old.estado) = 'PAGADO' then
    raise exception 'El concepto ya fue pagado en planilla: no se puede modificar' using errcode = '55000';
  end if;
  if upper(new.estado) = 'PAGADO' and new.planilla_id is null then
    raise exception 'Un concepto solo se marca PAGADO al pagar la planilla' using errcode = '55000';
  end if;
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end $$;
drop trigger if exists planilla_conceptos_actualizado on public.planilla_conceptos;
create trigger planilla_conceptos_actualizado before update or delete on public.planilla_conceptos
  for each row execute function public.planilla_conceptos_actualizado();

-- RLS: lo ven quienes entran a Planilla (incluida gerencia); lo registran y anulan planilla, tesorería, creador y admin.
-- Sin política de DELETE: nadie borra conceptos.
alter table public.planilla_conceptos enable row level security;
drop policy if exists planilla_conceptos_select on public.planilla_conceptos;
drop policy if exists planilla_conceptos_escribir on public.planilla_conceptos;
drop policy if exists planilla_conceptos_insertar on public.planilla_conceptos;
drop policy if exists planilla_conceptos_actualizar on public.planilla_conceptos;
create policy planilla_conceptos_select on public.planilla_conceptos for select to authenticated
  using (public.puede_ver('/dashboard/planilla'));
create policy planilla_conceptos_insertar on public.planilla_conceptos for insert to authenticated
  with check (public.mi_rol() in ('creador', 'planilla', 'tesoreria', 'admin'));
create policy planilla_conceptos_actualizar on public.planilla_conceptos for update to authenticated
  using (public.mi_rol() in ('creador', 'planilla', 'tesoreria', 'admin'))
  with check (public.mi_rol() in ('creador', 'planilla', 'tesoreria', 'admin'));
revoke all on public.planilla_conceptos from anon;
grant select, insert, update on public.planilla_conceptos to authenticated;

-- Totales y detalle por trabajador en el historial (si faltan, la app guarda sin ellas)
alter table public.planilla_historial add column if not exists total_conceptos numeric(12,2) default 0;
alter table public.planilla_historial_detalle add column if not exists conceptos numeric(12,2) default 0;

-- Realtime: un concepto registrado en una PC aparece al instante en las demás
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'planilla_conceptos') then
    alter publication supabase_realtime add table public.planilla_conceptos;
  end if;
exception when undefined_object then null;
end $$;
