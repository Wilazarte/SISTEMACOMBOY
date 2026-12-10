-- =====================================================================
-- Cierre de planilla con BONOS Y VIÁTICOS (planilla_conceptos).
-- Recrea public.cerrar_planilla() igual que historial_planilla.sql, más:
--   · cada fila puede traer "conceptos" (bonos/viáticos pagados) y "concepto_ids" (PENDIENTES)
--   · total_pagar = neto + conceptos - adelantos (antes no admitía bonos y la base lo rechazaba)
--   · los bonos pasan a PAGADO con planilla_id en la misma transacción
-- Requiere 20270204_planilla_conceptos.sql. Se puede ejecutar varias veces.
-- =====================================================================

alter table public.planilla_historial add column if not exists total_conceptos numeric(12,2) default 0;
alter table public.planilla_historial_detalle add column if not exists conceptos numeric(12,2) default 0;

create or replace function public.cerrar_planilla(p_periodo text, p_filas jsonb, p_desde date default null, p_hasta date default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  rol text := public.mi_rol();
  per text := upper(regexp_replace(btrim(coalesce(p_periodo, '')), '\s+', ' ', 'g'));
  hid uuid;
  malas int;
begin
  if rol is null or rol not in ('creador', 'planilla', 'tesoreria', 'admin') then
    raise exception 'Su usuario no puede cerrar la planilla' using errcode = '42501';
  end if;
  if per = '' then
    raise exception 'Indique el periodo' using errcode = '22023';
  end if;
  if jsonb_typeof(p_filas) is distinct from 'array' or jsonb_array_length(p_filas) = 0 then
    raise exception 'No hay trabajadores para guardar' using errcode = '22023';
  end if;
  if exists (select 1 from public.planilla_historial where periodo = per) then
    raise exception 'El periodo % ya está cerrado en el historial', per using errcode = '23505';
  end if;

  select count(*) into malas
  from jsonb_to_recordset(p_filas) as f(trabajador_id text, dias numeric, horas numeric, tardanzas numeric, bruto numeric, descuento_afp numeric, neto numeric,
                                        adelantos numeric, conceptos numeric, total_pagar numeric)
  where coalesce(btrim(f.trabajador_id), '') = ''
     or coalesce(f.dias, -1) < 0 or coalesce(f.horas, -1) < 0 or coalesce(f.tardanzas, -1) < 0
     or coalesce(f.bruto, -1) < 0 or coalesce(f.descuento_afp, -1) < 0 or coalesce(f.conceptos, 0) < 0
     or abs(coalesce(f.neto, 0) - (coalesce(f.bruto, 0) - coalesce(f.descuento_afp, 0))) > 0.01
     or coalesce(f.adelantos, 0) < 0 or coalesce(f.adelantos, 0) > coalesce(f.neto, 0) + coalesce(f.conceptos, 0) + 0.01
     or (f.total_pagar is not null and abs(f.total_pagar - (coalesce(f.neto, 0) + coalesce(f.conceptos, 0) - coalesce(f.adelantos, 0))) > 0.01);
  if malas > 0 then
    raise exception 'Hay % fila(s) de planilla inválidas', malas using errcode = '22023';
  end if;

  -- Adelantos a descontar: deben seguir PENDIENTES y sumar lo que se descuenta en cada fila.
  if exists (select 1 from jsonb_array_elements(p_filas) x(fila) where jsonb_array_length(coalesce(x.fila -> 'adelanto_ids', '[]'::jsonb)) > 0) then
    if to_regclass('public.adelantos') is null then
      raise exception 'Falta la tabla adelantos: ejecute supabase/adelantos.sql' using errcode = '42P01';
    end if;
    perform 1 from public.adelantos a
    where a.id::text in (select jsonb_array_elements_text(coalesce(x.fila -> 'adelanto_ids', '[]'::jsonb)) from jsonb_array_elements(p_filas) x(fila))
    for update;
    select count(*) into malas
    from jsonb_array_elements(p_filas) as x(fila)
    cross join lateral (
      select count(*) as pedidos,
             count(a.id) filter (where upper(a.estado) = 'PENDIENTE') as pendientes,
             coalesce(sum(a.monto) filter (where upper(a.estado) = 'PENDIENTE'), 0) as suma
      from jsonb_array_elements_text(coalesce(x.fila -> 'adelanto_ids', '[]'::jsonb)) as i(id)
      left join public.adelantos a on a.id::text = i.id
    ) r
    where r.pedidos <> r.pendientes or abs(r.suma - coalesce((x.fila ->> 'adelantos')::numeric, 0)) > 0.01;
    if malas > 0 then
      raise exception 'Los adelantos cambiaron mientras se preparaba la planilla (ya descontados, editados o eliminados). Vuelva a intentarlo.'
        using errcode = '40001';
    end if;
  end if;

  -- Bonos y viáticos a pagar: deben seguir PENDIENTES y sumar lo que se paga en cada fila.
  if exists (select 1 from jsonb_array_elements(p_filas) x(fila) where jsonb_array_length(coalesce(x.fila -> 'concepto_ids', '[]'::jsonb)) > 0) then
    if to_regclass('public.planilla_conceptos') is null then
      raise exception 'Falta la tabla planilla_conceptos: ejecute supabase/migrations/20270204_planilla_conceptos.sql' using errcode = '42P01';
    end if;
    perform 1 from public.planilla_conceptos c
    where c.id::text in (select jsonb_array_elements_text(coalesce(x.fila -> 'concepto_ids', '[]'::jsonb)) from jsonb_array_elements(p_filas) x(fila))
    for update;
    select count(*) into malas
    from jsonb_array_elements(p_filas) as x(fila)
    cross join lateral (
      select count(*) as pedidos,
             count(c.id) filter (where upper(c.estado) = 'PENDIENTE') as pendientes,
             coalesce(sum(c.monto) filter (where upper(c.estado) = 'PENDIENTE'), 0) as suma
      from jsonb_array_elements_text(coalesce(x.fila -> 'concepto_ids', '[]'::jsonb)) as i(id)
      left join public.planilla_conceptos c on c.id::text = i.id
    ) r
    where r.pedidos <> r.pendientes or abs(r.suma - coalesce((x.fila ->> 'conceptos')::numeric, 0)) > 0.01;
    if malas > 0 then
      raise exception 'Los bonos y viáticos cambiaron mientras se preparaba la planilla (ya pagados o anulados). Vuelva a intentarlo.'
        using errcode = '40001';
    end if;
  end if;

  insert into public.planilla_historial (periodo, total_neto, total_bruto, total_descuento, total_horas, total_adelantos, total_conceptos, total_pagar,
                                         cantidad_trabajadores, creado_por, creado_por_id, asistencia_desde, asistencia_hasta)
  select per, sum(f.neto), sum(f.bruto), sum(f.descuento_afp), sum(f.horas), sum(coalesce(f.adelantos, 0)), sum(coalesce(f.conceptos, 0)),
         sum(f.neto + coalesce(f.conceptos, 0) - coalesce(f.adelantos, 0)), count(*),
         (select coalesce(nullif(p.nombre, ''), p.usuario) from public.perfiles p where p.id = auth.uid()), auth.uid(), p_desde, p_hasta
  from jsonb_to_recordset(p_filas) as f(neto numeric, bruto numeric, descuento_afp numeric, horas numeric, adelantos numeric, conceptos numeric)
  returning id into hid;

  insert into public.planilla_historial_detalle (historial_id, orden, trabajador_id, nombre, dni, cargo, fecha_ingreso, tipo_sueldo, pension, afp_porcentaje,
                                                 sueldo, dias, horas, tardanzas, valor_hora, bruto, descuento_afp, neto, adelantos, conceptos, total_pagar, origen)
  select hid, (x.ord)::int, btrim(f.trabajador_id), f.nombre, f.dni, f.cargo, nullif(f.fecha_ingreso, '')::date, f.tipo_sueldo, f.pension, f.afp_porcentaje,
         f.sueldo, f.dias, f.horas, f.tardanzas, f.valor_hora, f.bruto, f.descuento_afp, f.neto, coalesce(f.adelantos, 0), coalesce(f.conceptos, 0),
         f.neto + coalesce(f.conceptos, 0) - coalesce(f.adelantos, 0), f.origen
  from jsonb_array_elements(p_filas) with ordinality as x(fila, ord)
  cross join lateral jsonb_to_record(x.fila) as f(trabajador_id text, nombre text, dni text, cargo text, fecha_ingreso text, tipo_sueldo text, pension text,
                                                   afp_porcentaje numeric, sueldo numeric, dias numeric, horas numeric, tardanzas numeric,
                                                   valor_hora numeric, bruto numeric, descuento_afp numeric, neto numeric, adelantos numeric, conceptos numeric, origen text);

  -- Adelantos pagados en esta planilla: PENDIENTE -> DESCONTADO con planilla_id
  if to_regclass('public.adelantos') is not null then
    update public.adelantos a set estado = 'DESCONTADO', planilla_id = hid, descontado_en = now()
    where a.id::text in (select jsonb_array_elements_text(coalesce(x.fila -> 'adelanto_ids', '[]'::jsonb)) from jsonb_array_elements(p_filas) x(fila));
  end if;

  -- Bonos y viáticos pagados en esta planilla: PENDIENTE -> PAGADO con planilla_id
  if to_regclass('public.planilla_conceptos') is not null then
    update public.planilla_conceptos c set estado = 'PAGADO', planilla_id = hid, pagado_en = now()
    where c.id::text in (select jsonb_array_elements_text(coalesce(x.fila -> 'concepto_ids', '[]'::jsonb)) from jsonb_array_elements(p_filas) x(fila))
      and upper(c.estado) = 'PENDIENTE';
  end if;
  return hid;
end $$;

revoke all on function public.cerrar_planilla(text, jsonb, date, date) from public, anon;
grant execute on function public.cerrar_planilla(text, jsonb, date, date) to authenticated;
