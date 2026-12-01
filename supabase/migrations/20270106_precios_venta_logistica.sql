-- Precios de venta pasa a Logística (Williams, 2026-12-01).
-- Logística puede guardar precios. Ventas, Finanzas, Tesorería y Soporte siguen con el mismo permiso.
-- Idempotente: se puede correr más de una vez.

create or replace function public.pv_puede_editar() returns boolean language sql stable security definer set search_path = public as $$
  select public.mi_rol() in ('creador', 'soporte', 'admin', 'logistica', 'ventas', 'tesoreria', 'finanzas')
     and not coalesce((select (to_jsonb(p) ->> 'solo_lectura')::boolean from public.perfiles p where p.id = auth.uid()), false);
$$;

revoke execute on function public.pv_puede_editar() from public, anon;
grant execute on function public.pv_puede_editar() to authenticated;
