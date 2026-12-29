-- =====================================================================
-- Una sola sesión abierta por cuenta (pedido de Williams, 2026-12-29).
-- Un usuario no puede iniciar sesión en un segundo dispositivo mientras el
-- primero siga activo (latido cada 60 s; sin latido 3 min se considera cerrado).
-- Además: "Cerrar sesión en todos los dispositivos" revoca la cuenta en todos.
-- Solo AGREGA una tabla y 4 funciones: no toca datos existentes.
-- Se puede correr varias veces.
-- =====================================================================

create table if not exists public.sesion_unica (
  usuario_id uuid primary key references auth.users(id) on delete cascade,
  clave text not null,                     -- clave aleatoria del equipo que tiene la sesión
  latido timestamptz not null default now()
);

-- Nadie la lee ni la escribe directo: solo las funciones de abajo
alter table public.sesion_unica enable row level security;
revoke all on public.sesion_unica from anon, authenticated;

-- Abre la sesión en este equipo. Falso si otro equipo la tiene activa (latido en los últimos 3 min).
create or replace function public.reclamar_sesion(p_clave text) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  r public.sesion_unica;
begin
  if uid is null or coalesce(p_clave, '') = '' then return false; end if;
  select * into r from public.sesion_unica where usuario_id = uid;
  if found and r.clave <> p_clave and r.latido > now() - interval '3 minutes' then
    return false;
  end if;
  insert into public.sesion_unica (usuario_id, clave, latido) values (uid, p_clave, now())
  on conflict (usuario_id) do update set clave = excluded.clave, latido = now();
  return true;
end $$;

-- Latido del equipo que tiene la sesión. Falso si ya no es suya (la cerraron en otro equipo o en todos).
create or replace function public.latir_sesion(p_clave text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  update public.sesion_unica set latido = now()
  where usuario_id = auth.uid() and clave = p_clave;
  return found;
end $$;

-- Cierre normal en este equipo: libera la sesión solo si es la suya
create or replace function public.liberar_sesion(p_clave text) returns void
language sql security definer set search_path = public as $$
  delete from public.sesion_unica where usuario_id = auth.uid() and clave = p_clave
$$;

-- "Cerrar sesión en todos los dispositivos": borra la sesión de la cuenta.
-- Los demás equipos se cierran en su siguiente latido.
create or replace function public.cerrar_sesiones_todas() returns void
language sql security definer set search_path = public as $$
  delete from public.sesion_unica where usuario_id = auth.uid()
$$;

revoke execute on function public.reclamar_sesion(text), public.latir_sesion(text), public.liberar_sesion(text), public.cerrar_sesiones_todas() from public, anon;
grant execute on function public.reclamar_sesion(text), public.latir_sesion(text), public.liberar_sesion(text), public.cerrar_sesiones_todas() to authenticated;
