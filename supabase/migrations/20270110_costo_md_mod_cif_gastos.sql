-- =====================================================================
-- COSTO DE PRODUCCIÓN · ESTRUCTURA MD / MOD / CIF / GASTOS OPERATIVOS (pedido de Williams 2026-12-05)
--
-- Hoja de costo en tres niveles:
--   MD  Materiales directos ........ materiales + merma (sección MATERIAL, piezas fabricadas incluidas)
--   MOD Mano de obra directa ....... sueldos y cargas sociales del personal que fabrica (sección MANO_OBRA)
--   CIF Costos indirectos de fab. .. energía, mantenimiento, depreciación de taller, insumos, supervisión (sección CIF)
--   Otros costos de producción ..... transporte y tercerización (sección ADICIONAL)
--   COSTO DE PRODUCCIÓN = MD + MOD + CIF + otros costos de producción  →  production_costs.costo_total (sin cambio)
--   GASTOS OPERATIVOS ............. administración, ventas, marketing y gestión del período, prorrateados al equipo
--   COSTO TOTAL = costo de producción + gastos operativos  →  production_costs.costo_total_completo
--
-- Base de prorrateo (parámetro production_cost_config.base_reparto):
--   UNIDADES     : gastos del período ÷ unidades fabricadas en el período × cantidad de la hoja
--   PORCENTAJE   : costo de producción × pct_gastos_operativos
--
-- Gastos del período: tabla production_gastos_periodo (se ingresan por mes y categoría; quedan en auditoría).
-- Quién ingresa gastos: SOPORTE y FINANZAS. Quién cambia la base: SOPORTE y FINANZAS (con motivo).
--
-- Precio sugerido y margen real ahora se calculan sobre el COSTO TOTAL (con gastos operativos).
-- El hash de la hoja (pc_hash_costo) NO cambia: los campos nuevos quedan fuera del hash para no invalidar
-- las hojas ya firmadas. Las hojas aprobadas o cerradas no se recalculan automáticamente.
--
-- Correr DESPUÉS de 20261204_costo_produccion.sql y 20261205_costo_por_modelo.sql. Es idempotente.
-- =====================================================================

begin;

-- 1. Parámetros nuevos -----------------------------------------------------------------------------
alter table public.production_cost_config add column if not exists base_reparto text not null default 'UNIDADES';
alter table public.production_cost_config add column if not exists pct_gastos_operativos numeric(6, 4) not null default 0;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'production_cost_config_base_reparto_chk') then
    alter table public.production_cost_config add constraint production_cost_config_base_reparto_chk check (base_reparto in ('UNIDADES', 'PORCENTAJE'));
  end if;
end $$;

-- 2. Gastos operativos del período -------------------------------------------------------------------
create table if not exists public.production_gastos_periodo (
  id uuid primary key default gen_random_uuid(),
  periodo text not null check (periodo ~ '^[0-9]{4}-[0-9]{2}$'),          -- 2026-12
  categoria text not null default 'ADMINISTRACION'
    check (categoria in ('ADMINISTRACION', 'VENTAS', 'MARKETING', 'GESTION', 'OTROS')),
  descripcion text not null,
  monto numeric(14, 2) not null check (monto >= 0),                        -- S/ del período, sin IGV
  referencia text,                                                         -- N° de factura / planilla / recibo
  activo boolean not null default true,
  created_usuario text,
  created_at timestamptz not null default now(),
  updated_usuario text,
  updated_at timestamptz not null default now()
);
create index if not exists production_gastos_periodo_idx on public.production_gastos_periodo (periodo) where activo;

-- Solo se escribe con las funciones pc_* (igual que el resto del submódulo)
drop trigger if exists production_gastos_periodo_solo_rpc on public.production_gastos_periodo;
create trigger production_gastos_periodo_solo_rpc before insert or update or delete on public.production_gastos_periodo
  for each row execute function public.pc_solo_rpc();

-- 3. Columnas nuevas en la hoja (no entran en el hash) -----------------------------------------------
alter table public.production_costs add column if not exists gastos_operativos numeric(14, 2) not null default 0;
alter table public.production_costs add column if not exists costo_total_completo numeric(14, 2) not null default 0;
alter table public.production_costs add column if not exists costo_unitario_completo numeric(14, 2) not null default 0;
alter table public.production_costs add column if not exists gastos_base text;
alter table public.production_costs add column if not exists gastos_periodo text;

-- 4. Lectura y escritura de gastos ---------------------------------------------------------------------
create or replace function public.pc_gastos_periodo_listar(p_periodo text default null) returns setof jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.pc_puede_leer() then raise exception 'Sin acceso.' using errcode = '42501'; end if;
  return query
    select jsonb_build_object('id', g.id, 'periodo', g.periodo, 'categoria', g.categoria, 'descripcion', g.descripcion,
                              'monto', g.monto, 'referencia', g.referencia, 'created_usuario', g.created_usuario, 'created_at', g.created_at)
      from public.production_gastos_periodo g
     where g.activo and (p_periodo is null or g.periodo = p_periodo)
     order by g.periodo desc, g.categoria, g.created_at;
end $$;

-- Total del período por categoría (para la pantalla de gastos y el prorrateo)
create or replace function public.pc_gastos_periodo_resumen() returns setof jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.pc_puede_leer() then raise exception 'Sin acceso.' using errcode = '42501'; end if;
  return query
    select jsonb_build_object('periodo', g.periodo, 'categoria', g.categoria, 'total', sum(g.monto))
      from public.production_gastos_periodo g where g.activo
     group by g.periodo, g.categoria order by g.periodo desc, g.categoria;
end $$;

-- Crear, editar o quitar un gasto. p: {id?, periodo, categoria, descripcion, monto, referencia?, quitar?: true}
create or replace function public.pc_gasto_periodo_guardar(p jsonb, p_motivo text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare yo jsonb; ant public.production_gastos_periodo; nuevo public.production_gastos_periodo; r public.production_orders; v_id uuid;
begin
  yo := public.pc_exigir(array['SOPORTE', 'FINANZAS']);
  if length(trim(coalesce(p_motivo, ''))) < 10 then raise exception 'Escriba el motivo del cambio (mínimo 10 caracteres).'; end if;
  perform set_config('pc.rpc', 'on', true);

  if nullif(p ->> 'id', '') is not null then
    v_id := (p ->> 'id')::uuid;
    select * into ant from public.production_gastos_periodo where id = v_id;
    if not found then raise exception 'El gasto no existe.'; end if;
  end if;

  if coalesce((p ->> 'quitar')::boolean, false) then
    if ant.id is null then raise exception 'Indique el gasto que quita.'; end if;
    update public.production_gastos_periodo set activo = false, updated_usuario = yo ->> 'usuario', updated_at = now() where id = v_id returning * into nuevo;
    perform public.pc_auditar(null, null, 'CONFIGURAR', to_jsonb(ant) - 'updated_at', to_jsonb(nuevo) - 'updated_at', 'Gasto del período quitado · ' || trim(p_motivo));
    return to_jsonb(nuevo);
  end if;

  if nullif(trim(coalesce(p ->> 'descripcion', '')), '') is null then raise exception 'Escriba la descripción del gasto.'; end if;
  if coalesce(nullif(p ->> 'monto', '')::numeric, -1) < 0 then raise exception 'El monto debe ser cero o mayor.'; end if;
  if (p ->> 'periodo') !~ '^[0-9]{4}-[0-9]{2}$' then raise exception 'El período debe tener la forma AAAA-MM (ej. 2026-12).'; end if;

  if ant.id is null then
    insert into public.production_gastos_periodo (periodo, categoria, descripcion, monto, referencia, created_usuario, updated_usuario)
    values (p ->> 'periodo', coalesce(nullif(p ->> 'categoria', ''), 'ADMINISTRACION'), trim(p ->> 'descripcion'), (p ->> 'monto')::numeric,
            nullif(trim(coalesce(p ->> 'referencia', '')), ''), yo ->> 'usuario', yo ->> 'usuario')
    returning * into nuevo;
  else
    update public.production_gastos_periodo set periodo = p ->> 'periodo', categoria = coalesce(nullif(p ->> 'categoria', ''), ant.categoria),
           descripcion = trim(p ->> 'descripcion'), monto = (p ->> 'monto')::numeric,
           referencia = nullif(trim(coalesce(p ->> 'referencia', '')), ''), updated_usuario = yo ->> 'usuario', updated_at = now()
     where id = v_id returning * into nuevo;
  end if;

  perform public.pc_auditar(null, null, 'CONFIGURAR', to_jsonb(ant) - 'updated_at', to_jsonb(nuevo) - 'updated_at', 'Gasto del período · ' || trim(p_motivo));

  -- Recalcula las hojas abiertas del período (las aprobadas o cerradas no cambian)
  for r in select * from public.production_orders
            where estado in ('BORRADOR', 'EN_REVISION', 'REVISADO', 'VALIDADO', 'RECHAZADO')
              and to_char(coalesce(fecha_inicio, created_at::date), 'YYYY-MM') = nuevo.periodo loop
    perform public.pc_recalcular(r.id);
  end loop;
  return to_jsonb(nuevo);
end $$;

-- 5. Recalcular: MD + MOD + CIF + otros, y gastos operativos prorrateados -------------------------------
create or replace function public.pc_recalcular(p_orden uuid) returns public.production_costs language plpgsql security definer set search_path = public as $$
declare c public.production_costs; o public.production_orders; cfg public.production_cost_config; s record;
        cant numeric; v_periodo text; total_periodo numeric := 0; unidades_periodo numeric := 0;
begin
  perform set_config('pc.rpc', 'on', true);
  select * into o from public.production_orders where id = p_orden;
  cant := o.cantidad;
  select * into cfg from public.production_cost_config where id = 1;
  select
    coalesce(sum(subtotal) filter (where seccion = 'MATERIAL'), 0) as mat,
    coalesce(sum(subtotal) filter (where seccion = 'MANO_OBRA'), 0) as mo,
    coalesce(sum(subtotal) filter (where seccion = 'CIF'), 0) as cif,
    coalesce(sum(subtotal) filter (where seccion = 'ADICIONAL' and subtipo = 'TRANSPORTE'), 0) as tr,
    coalesce(sum(subtotal) filter (where seccion = 'ADICIONAL' and coalesce(subtipo, 'TERCERIZACION') <> 'TRANSPORTE'), 0) as te
  into s from public.production_cost_items where orden_id = p_orden and estado = 'ACTIVO';
  select * into c from public.production_costs where orden_id = p_orden for update;
  c.materiales := s.mat;
  c.mano_obra := s.mo;
  c.cif := s.cif;
  c.transporte := s.tr;
  c.tercerizacion := s.te;
  c.merma_monto := round(s.mat * c.merma_pct, 2);                 -- merma sobre la materia prima (parte de MD)
  c.adicionales := round(s.tr + s.te + c.merma_monto, 2);
  c.costo_total := round(c.materiales + c.mano_obra + c.cif + c.adicionales, 2);   -- COSTO DE PRODUCCIÓN
  c.costo_unitario := round(c.costo_total / cant, 2);

  -- Gastos operativos del período (base configurable)
  v_periodo := to_char(coalesce(o.fecha_inicio, o.created_at::date), 'YYYY-MM');
  if cfg.base_reparto = 'PORCENTAJE' then
    c.gastos_operativos := round(c.costo_total * cfg.pct_gastos_operativos, 2);
  else
    select coalesce(sum(g.monto), 0) into total_periodo from public.production_gastos_periodo g where g.activo and g.periodo = v_periodo;
    select coalesce(sum(x.cantidad), 0) into unidades_periodo from public.production_orders x
     where x.estado not in ('ANULADO', 'RECHAZADO') and to_char(coalesce(x.fecha_inicio, x.created_at::date), 'YYYY-MM') = v_periodo;
    c.gastos_operativos := case when unidades_periodo > 0 then round(total_periodo / unidades_periodo * cant, 2) else 0 end;
  end if;
  c.gastos_base := cfg.base_reparto;
  c.gastos_periodo := v_periodo;
  c.costo_total_completo := round(c.costo_total + c.gastos_operativos, 2);      -- COSTO TOTAL
  c.costo_unitario_completo := round(c.costo_total_completo / cant, 2);

  c.precio_sugerido := case when c.margen_deseado < 1 then round(c.costo_unitario_completo / (1 - c.margen_deseado), 2) else 0 end;
  c.margen_real := case when c.precio_venta > 0 then round((c.precio_venta - c.costo_unitario_completo) / c.precio_venta, 4) end;
  c.alerta_margen := c.margen_real is not null and c.margen_real < c.margen_minimo;
  c.alerta_merma := c.merma_pct > c.merma_maxima;
  c.hash := public.pc_hash_costo(c);
  c.updated_at := now();
  c.updated_usuario := public.pc_yo() ->> 'usuario';
  update public.production_costs set
    materiales = c.materiales, mano_obra = c.mano_obra, cif = c.cif, transporte = c.transporte, tercerizacion = c.tercerizacion,
    merma_monto = c.merma_monto, adicionales = c.adicionales, costo_total = c.costo_total, costo_unitario = c.costo_unitario,
    gastos_operativos = c.gastos_operativos, costo_total_completo = c.costo_total_completo, costo_unitario_completo = c.costo_unitario_completo,
    gastos_base = c.gastos_base, gastos_periodo = c.gastos_periodo,
    precio_sugerido = c.precio_sugerido, margen_real = c.margen_real, alerta_margen = c.alerta_margen, alerta_merma = c.alerta_merma,
    hash = c.hash, updated_at = c.updated_at, updated_usuario = c.updated_usuario
  where orden_id = p_orden;
  return c;
end $$;

-- 6. Parámetros: suma la base de prorrateo y el porcentaje ----------------------------------------------
create or replace function public.pc_guardar_config(p jsonb, p_motivo text) returns jsonb language plpgsql security definer set search_path = public as $$
declare yo jsonb; ant public.production_cost_config; nuevo public.production_cost_config; r public.production_orders;
begin
  yo := public.pc_exigir(array['SOPORTE', 'FINANZAS']);
  if length(trim(coalesce(p_motivo, ''))) < 10 then raise exception 'Escriba el motivo del cambio de parámetros (mínimo 10 caracteres).'; end if;
  perform set_config('pc.rpc', 'on', true);
  select * into ant from public.production_cost_config where id = 1;
  nuevo := ant;
  nuevo.margen_minimo := coalesce(nullif(p ->> 'margen_minimo', '')::numeric, ant.margen_minimo);
  nuevo.margen_deseado := coalesce(nullif(p ->> 'margen_deseado', '')::numeric, ant.margen_deseado);
  nuevo.merma_maxima := coalesce(nullif(p ->> 'merma_maxima', '')::numeric, ant.merma_maxima);
  nuevo.alza_material := coalesce(nullif(p ->> 'alza_material', '')::numeric, ant.alza_material);
  nuevo.horas_jornada := coalesce(nullif(p ->> 'horas_jornada', '')::numeric, ant.horas_jornada);
  nuevo.horas_maquina_mes := coalesce(nullif(p ->> 'horas_maquina_mes', '')::numeric, ant.horas_maquina_mes);
  nuevo.tarifa_kwh := coalesce(nullif(p ->> 'tarifa_kwh', '')::numeric, ant.tarifa_kwh);
  nuevo.cargas_sociales := coalesce(nullif(p ->> 'cargas_sociales', '')::numeric, ant.cargas_sociales);
  nuevo.base_reparto := coalesce(nullif(p ->> 'base_reparto', ''), ant.base_reparto);
  nuevo.pct_gastos_operativos := coalesce(nullif(p ->> 'pct_gastos_operativos', '')::numeric, ant.pct_gastos_operativos);
  if nuevo.margen_minimo not between 0 and 0.95 or nuevo.margen_deseado not between 0 and 0.95 or nuevo.merma_maxima not between 0 and 0.95
     or nuevo.alza_material not between 0 and 5 or nuevo.horas_jornada <= 0 or nuevo.horas_maquina_mes <= 0 or nuevo.tarifa_kwh < 0 or nuevo.cargas_sociales not between 0 and 1
     or nuevo.pct_gastos_operativos not between 0 and 1 or nuevo.base_reparto not in ('UNIDADES', 'PORCENTAJE') then
    raise exception 'Parámetros fuera de rango (los porcentajes van como fracción: 20 %% = 0.20).';
  end if;
  update public.production_cost_config set margen_minimo = nuevo.margen_minimo, margen_deseado = nuevo.margen_deseado, merma_maxima = nuevo.merma_maxima,
         alza_material = nuevo.alza_material, horas_jornada = nuevo.horas_jornada, horas_maquina_mes = nuevo.horas_maquina_mes, tarifa_kwh = nuevo.tarifa_kwh,
         cargas_sociales = nuevo.cargas_sociales, base_reparto = nuevo.base_reparto, pct_gastos_operativos = nuevo.pct_gastos_operativos,
         updated_at = now(), updated_by = yo ->> 'usuario' where id = 1;
  -- Las hojas en borrador toman el nuevo margen mínimo / merma máxima (las enviadas conservan el suyo)
  update public.production_costs pc set margen_minimo = nuevo.margen_minimo, merma_maxima = nuevo.merma_maxima
    from public.production_orders o where o.id = pc.orden_id and o.estado in ('BORRADOR', 'RECHAZADO');
  -- Y recalculan los gastos operativos de las hojas abiertas
  for r in select * from public.production_orders where estado in ('BORRADOR', 'EN_REVISION', 'REVISADO', 'VALIDADO', 'RECHAZADO') loop
    perform public.pc_recalcular(r.id);
  end loop;
  perform public.pc_auditar(null, null, 'CONFIGURAR', to_jsonb(ant) - 'updated_at' - 'updated_by', to_jsonb(nuevo) - 'updated_at' - 'updated_by', trim(p_motivo));
  return to_jsonb(nuevo);
end $$;

-- 6b. Puesta al día de las hojas existentes ------------------------------------------------------------
-- Las abiertas se recalculan (con el prorrateo de su mes). Las aprobadas o cerradas conservan su costo
-- de producción y quedan con gastos = 0 hasta que se ingresen (no se reabren).
do $$
declare r record;
begin
  perform set_config('pc.rpc', 'on', true);
  for r in select id from public.production_orders where estado in ('BORRADOR', 'EN_REVISION', 'REVISADO', 'VALIDADO', 'RECHAZADO') loop
    perform public.pc_recalcular(r.id);
  end loop;
  update public.production_costs set costo_total_completo = costo_total, costo_unitario_completo = costo_unitario
   where costo_total_completo = 0 and costo_total > 0;
end $$;

-- 7. Permisos -----------------------------------------------------------------------------------------
alter table public.production_gastos_periodo enable row level security;
revoke all on public.production_gastos_periodo from anon;
revoke insert, update, delete, truncate on public.production_gastos_periodo from authenticated;
grant select on public.production_gastos_periodo to authenticated;
drop policy if exists production_gastos_periodo_leer on public.production_gastos_periodo;
create policy production_gastos_periodo_leer on public.production_gastos_periodo for select to authenticated using ((select public.pc_puede_leer()));

revoke execute on function public.pc_gastos_periodo_listar(text) from public, anon;
revoke execute on function public.pc_gastos_periodo_resumen() from public, anon;
revoke execute on function public.pc_gasto_periodo_guardar(jsonb, text) from public, anon;
grant execute on function public.pc_gastos_periodo_listar(text) to authenticated;
grant execute on function public.pc_gastos_periodo_resumen() to authenticated;
grant execute on function public.pc_gasto_periodo_guardar(jsonb, text) to authenticated;

commit;
