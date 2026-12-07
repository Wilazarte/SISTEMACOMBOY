-- =====================================================================
-- FASE 2 DE LOS 4 MÓDULOS: AVISOS ENTRE MÓDULOS (Williams 2026-12-07)
--
-- 1. OC → FINANZAS: cada orden de compra emitida por Logística es una solicitud de pago. Al emitirla llega el aviso
--    "OC-… por pagar" a Finanzas; al pagarla (bancarizada o facturada) ese aviso queda leído y Logística recibe
--    "OC-… pagada". Antes solo avisaban las OC de los expedientes 26W (tabla ordenes_compra).
-- 2. REQ de Almacén → LOGÍSTICA: en la arquitectura de 4 módulos los requerimientos los revisa Logística (antes
--    Tesorería). El trigger compras_req_notificar ahora avisa a LOGISTICA; los avisos no leídos que estaban en
--    FINANZAS pasan a LOGISTICA.
--
-- Lo hace la BASE (triggers): vale para cualquier pantalla o equipo que guarde la OC o el REQ.
-- Un fallo del aviso nunca bloquea la OC ni el REQ. No modifica compras, pagos ni cajas: solo public.notificaciones.
-- Aditivo y re-ejecutable. Requiere 20261107_notificaciones_flujo.sql y 20261117_notificaciones_req_almacen.sql.
-- =====================================================================

do $$
begin
  if to_regclass('public.notificaciones') is null then
    raise exception 'Primero corra supabase/migrations/20261107_notificaciones_flujo.sql';
  end if;
end $$;

-- Titular del módulo (si hay uno solo); si no, el aviso lo ve todo el módulo
create or replace function public.titular_modulo_notif(p_modulo text) returns uuid
language sql stable security definer set search_path = public as $$
  select case when count(*) = 1 then (array_agg(p.id))[1] end
    from public.perfiles p
   where upper(coalesce(p.modulo_asignado, '')) = p_modulo
     and coalesce(p.activo, true) and not coalesce(p.es_admin, false);
$$;
revoke execute on function public.titular_modulo_notif(text) from public, anon, authenticated;

create index if not exists notificaciones_oc_idx on public.notificaciones ((datos ->> 'oc_id')) where tipo in ('OC_POR_PAGAR', 'OC_PAGADA');

-- 1. OC ------------------------------------------------------------------------------------------------
create or replace function public.compras_oc_notificar()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  d jsonb;
  v_antes text;
  v_estado text;
  v_numero text;
  v_proveedor text;
  v_total text;
begin
  if tg_op = 'DELETE' then
    if old.tipo = 'orden' then
      update public.notificaciones set leida = true, leida_at = now(), leida_por = auth.uid()
       where tipo = 'OC_POR_PAGAR' and datos ->> 'oc_id' = old.id and not leida;
    end if;
    return old;
  end if;
  if new.tipo is distinct from 'orden' then return new; end if;

  d := coalesce(new.data, '{}'::jsonb);
  -- La OC de una compra con stock nace APROBADA y ya pagada: no pide pago
  if nullif(d ->> 'compraId', '') is not null then return new; end if;
  v_estado := coalesce(d ->> 'estado', '');
  v_antes := case when tg_op = 'UPDATE' then coalesce(old.data ->> 'estado', '') end;
  v_numero := coalesce(nullif(d ->> 'numero', ''), 'OC');
  v_proveedor := nullif(d ->> 'proveedor', '');
  v_total := case when coalesce(d ->> 'total', '') ~ '^-?[0-9.]+$' then 'S/ ' || to_char((d ->> 'total')::numeric, 'FM999G999G990D00') end;

  -- Emitida (nueva) → Finanzas
  if v_estado = 'EMITIDA' and nullif(d -> 'bancarizacion' ->> 'fecha', '') is null
     and (tg_op = 'INSERT' or v_antes is distinct from 'EMITIDA')
     and not exists (select 1 from public.notificaciones n where n.tipo = 'OC_POR_PAGAR' and n.datos ->> 'oc_id' = new.id and not n.leida) then
    insert into public.notificaciones (modulo, tipo, titulo, mensaje, asignado_a, href, datos)
    values ('FINANZAS', 'OC_POR_PAGAR', v_numero || ' por pagar',
            concat_ws(' · ', v_proveedor, v_total, nullif(d ->> 'formaPago', ''), 'Solicitud de pago de Logística'),
            public.titular_modulo_notif('FINANZAS'), '/finanzas/pagos-oc',
            jsonb_build_object('oc_id', new.id, 'numero', v_numero));
  end if;

  -- Pagada → Logística (y el aviso de Finanzas queda leído)
  if tg_op = 'UPDATE' and v_antes = 'EMITIDA' and v_estado in ('BANCARIZADA', 'FACTURADA', 'EN_GUIA', 'FINALIZADA') then
    update public.notificaciones set leida = true, leida_at = now(), leida_por = auth.uid()
     where tipo = 'OC_POR_PAGAR' and datos ->> 'oc_id' = new.id and not leida;
    insert into public.notificaciones (modulo, tipo, titulo, mensaje, asignado_a, href, datos)
    values ('LOGISTICA', 'OC_PAGADA', v_numero || ' pagada por Finanzas',
            concat_ws(' · ', v_proveedor, v_total,
                      nullif(concat_ws(' ', d -> 'bancarizacion' ->> 'tipo', d -> 'bancarizacion' ->> 'nroOperacion'), ''),
                      nullif(d -> 'bancarizacion' ->> 'caja', '')),
            public.titular_modulo_notif('LOGISTICA'), '/logistica/pagos-oc',
            jsonb_build_object('oc_id', new.id, 'numero', v_numero));
  end if;
  return new;
exception when others then
  raise warning 'compras_oc_notificar: %', sqlerrm;
  return coalesce(new, old);
end $$;

drop trigger if exists compras_oc_notificar on public.compras;
create trigger compras_oc_notificar after insert or update of data or delete on public.compras
  for each row execute function public.compras_oc_notificar();

-- OC que ya esperaban pago antes de este SQL: se avisan una vez
insert into public.notificaciones (modulo, tipo, titulo, mensaje, href, datos)
select 'FINANZAS', 'OC_POR_PAGAR', coalesce(nullif(c.data ->> 'numero', ''), 'OC') || ' por pagar',
       concat_ws(' · ', nullif(c.data ->> 'proveedor', ''), nullif(c.data ->> 'formaPago', ''), 'Solicitud de pago de Logística'),
       '/finanzas/pagos-oc', jsonb_build_object('oc_id', c.id, 'numero', c.data ->> 'numero')
  from public.compras c
 where c.tipo = 'orden'
   and c.data ->> 'estado' = 'EMITIDA'
   and nullif(c.data -> 'bancarizacion' ->> 'fecha', '') is null
   and nullif(c.data ->> 'compraId', '') is null
   and not exists (select 1 from public.notificaciones n where n.tipo = 'OC_POR_PAGAR' and n.datos ->> 'oc_id' = c.id);

-- 2. REQ de Almacén → Logística -------------------------------------------------------------------------
-- Misma función de 20261117, con el módulo destino LOGISTICA.
create or replace function public.compras_req_notificar()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  d jsonb;
  v_id text;
  v_items int;
  v_titulo text;
  v_reenviado boolean;
begin
  if tg_op = 'DELETE' then
    if old.tipo is distinct from 'req_pendiente' then return old; end if;
    update public.notificaciones
       set leida = true, leida_at = now(), leida_por = auth.uid()
     where tipo = 'REQ_ALMACEN' and datos ->> 'req_id' = old.id and not leida;
    return old;
  end if;

  if new.tipo is distinct from 'req_pendiente' then return new; end if;
  if tg_op = 'UPDATE' and new.data is not distinct from old.data then return new; end if;

  d := coalesce(new.data, '{}'::jsonb);
  if d ->> 'origen' = 'SUCURSAL' then return new; end if;
  v_id := new.id;
  v_items := coalesce(jsonb_array_length(case when jsonb_typeof(d -> 'items') = 'array' then d -> 'items' end), 0);
  v_reenviado := tg_op = 'INSERT' and coalesce(d::text like '%reenviado a Tesorer%' or d::text like '%reenviado a Log%', false);
  v_titulo := coalesce(d ->> 'numero', 'REQ') || case
    when tg_op = 'UPDATE' then ' actualizado por Almacén'
    when v_reenviado then ' corregido y reenviado por Almacén'
    else ' de Almacén por revisar'
  end;

  update public.notificaciones
     set leida = true, leida_at = now()
   where tipo = 'REQ_ALMACEN' and datos ->> 'req_id' = v_id and not leida;

  insert into public.notificaciones (modulo, tipo, titulo, mensaje, asignado_a, href, datos)
  values (
    'LOGISTICA', 'REQ_ALMACEN', v_titulo,
    concat_ws(' · ', nullif(d ->> 'sede', ''), nullif(d ->> 'solicitante', ''), v_items || ' producto(s)', nullif(left(d ->> 'motivo', 80), '')),
    public.titular_modulo_notif('LOGISTICA'), '/dashboard/compras',
    jsonb_build_object('req_id', v_id, 'numero', d ->> 'numero', 'evento', case when tg_op = 'UPDATE' then 'EDITADO' when v_reenviado then 'REENVIADO' else 'NUEVO' end)
  );
  return new;
exception when others then
  raise warning 'compras_req_notificar: %', sqlerrm;
  return coalesce(new, old);
end $$;

-- Avisos de REQ aún sin leer que estaban en Finanzas: pasan a Logística
update public.notificaciones
   set modulo = 'LOGISTICA', asignado_a = public.titular_modulo_notif('LOGISTICA')
 where tipo = 'REQ_ALMACEN' and modulo = 'FINANZAS' and not leida;

-- Verificación:
-- select modulo, tipo, titulo, mensaje, leida, created_at from public.notificaciones where tipo in ('OC_POR_PAGAR', 'OC_PAGADA', 'REQ_ALMACEN') order by created_at desc limit 30;
