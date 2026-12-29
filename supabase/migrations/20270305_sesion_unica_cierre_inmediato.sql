-- =====================================================================
-- Sesión única: la cuenta queda libre apenas se cierra la sesión (Williams, 2026-12-29).
-- Requiere 20270304_sesion_unica.sql.
-- Falla corregida: tras "Cerrar sesión en todos los dispositivos", un equipo que recargaba
-- la página volvía a tomar la cuenta con su token viejo y bloqueaba a los demás.
-- Ahora se revisa en auth.sessions si la sesión sigue abierta de verdad:
--   * una sesión cerrada ya no bloquea a nadie ni puede volver a tomar la cuenta;
--   * sin latido (navegador cerrado sin salir) se libera a los 90 s (antes 3 min).
-- Al final libera los bloqueos actuales. No toca datos del negocio. Se puede correr varias veces.
-- =====================================================================

alter table public.sesion_unica add column if not exists sesion_id uuid; -- auth.sessions.id del equipo que la tiene

-- Sesión de Supabase Auth de quien llama (null si el token no la trae)
create or replace function public.sesion_auth_actual() returns uuid
language sql stable set search_path = public as $$
  select nullif(auth.jwt() ->> 'session_id', '')::uuid
$$;

-- La sesión sigue abierta en Supabase Auth (al cerrar sesión, Auth borra su fila)
create or replace function public.sesion_auth_abierta(p_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p_id is null or exists (select 1 from auth.sessions s where s.id = p_id)
$$;

create or replace function public.reclamar_sesion(p_clave text) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  sid uuid := public.sesion_auth_actual();
begin
  if uid is null or coalesce(p_clave, '') = '' then return false; end if;
  -- Token de una sesión ya cerrada: no puede volver a tomar la cuenta
  if not public.sesion_auth_abierta(sid) then return false; end if;
  -- En un solo paso: dos equipos que entran a la vez no pueden tomarla ambos
  insert into public.sesion_unica as su (usuario_id, clave, sesion_id, latido) values (uid, p_clave, sid, now())
  on conflict (usuario_id) do update set clave = excluded.clave, sesion_id = excluded.sesion_id, latido = now()
  where su.clave = excluded.clave
     or su.latido <= now() - interval '90 seconds'
     or not public.sesion_auth_abierta(su.sesion_id);
  return found;
end $$;

create or replace function public.latir_sesion(p_clave text) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  sid uuid := public.sesion_auth_actual();
begin
  if not public.sesion_auth_abierta(sid) then return false; end if;
  update public.sesion_unica set latido = now(), sesion_id = sid
  where usuario_id = auth.uid() and clave = p_clave;
  return found;
end $$;

revoke execute on function public.sesion_auth_actual(), public.sesion_auth_abierta(uuid) from public, anon, authenticated;
revoke execute on function public.reclamar_sesion(text), public.latir_sesion(text) from public, anon;
grant execute on function public.reclamar_sesion(text), public.latir_sesion(text) to authenticated;

-- Libera lo que haya quedado trabado: solo filas sin latido o de cuentas sin ninguna sesión abierta
delete from public.sesion_unica su
where su.latido <= now() - interval '90 seconds'
   or not exists (select 1 from auth.sessions s where s.user_id = su.usuario_id);
