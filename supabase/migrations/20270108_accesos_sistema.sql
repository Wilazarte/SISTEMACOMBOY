-- =====================================================================
-- Panel de accesos al sistema (Williams, 2026-12-05)
-- Una cuenta por persona, ligada a su DNI verificado (Decolecta) y a su trabajador de Planilla.
-- Correr DESPUÉS de 20261106_perfiles_asignacion.sql y 20261224_dni_validados.sql. Idempotente.
--
-- Login: correo + contraseña personal (la app ya acepta el correo en login()).
-- Estados: pendiente_firma · activa · suspendida · cesada. Nunca se borra una cuenta: se conserva el historial.
-- Escritura: solo por la Edge Function gestionar-acceso (service role). El SQL solo da lectura a SOPORTE.
-- =====================================================================

alter table public.perfiles add column if not exists correo text;
alter table public.perfiles add column if not exists es_admin boolean not null default false;
alter table public.perfiles add column if not exists activo boolean not null default true;

create table if not exists public.accesos_sistema (
  id uuid primary key default gen_random_uuid(),
  trabajador_id text,                                  -- N° de huella del trabajador de Planilla (opcional)
  nombre_completo text not null,
  dni text not null check (dni ~ '^\d{8}$'),
  celular text not null default '',                    -- WhatsApp: 9 dígitos
  correo text not null,
  puesto text not null default '',
  fecha_inicio date not null,
  fecha_cese date,                                     -- al llegar, la cuenta pasa a cesada sola
  modulo text not null,                                -- clave de lib/accesos.ts (MODULOS_ACCESO)
  estado text not null default 'pendiente_firma'
    check (estado in ('pendiente_firma', 'activa', 'suspendida', 'cesada')),
  user_id uuid references auth.users (id),
  firma_at timestamptz,
  firma_registrada_por text,
  politicas_version text not null default 'v1-2026-12',
  creado_por text not null default '',
  creado_at timestamptz not null default now(),
  modificado_por text not null default '',
  modificado_at timestamptz not null default now()
);
create unique index if not exists accesos_sistema_correo_unico on public.accesos_sistema (lower(correo));
create index if not exists accesos_sistema_dni_idx on public.accesos_sistema (dni);

create table if not exists public.accesos_bitacora (
  id bigserial primary key,
  acceso_id uuid references public.accesos_sistema (id),
  accion text not null,                                -- crear · actualizar · firma · suspender · reactivar · cesar · cese_automatico · enlace
  detalle text not null default '',
  usuario text not null default '',                    -- quién lo hizo (usuario de perfiles)
  created_at timestamptz not null default now()
);
create index if not exists accesos_bitacora_acceso_idx on public.accesos_bitacora (acceso_id, id desc);

alter table public.accesos_sistema enable row level security;
alter table public.accesos_bitacora enable row level security;

drop policy if exists accesos_sistema_leer on public.accesos_sistema;
create policy accesos_sistema_leer on public.accesos_sistema for select to authenticated
  using (public.mi_rol() in ('creador', 'soporte'));

drop policy if exists accesos_bitacora_leer on public.accesos_bitacora;
create policy accesos_bitacora_leer on public.accesos_bitacora for select to authenticated
  using (public.mi_rol() in ('creador', 'soporte'));
-- Sin políticas de insert / update / delete: solo la Edge Function (service role) escribe.

-- Cese automático: las cuentas con fecha de cese vencida pasan a "cesada" y se desactivan.
-- Se llama desde la Edge Function al listar y desde pg_cron (si la extensión está disponible).
create or replace function public.accesos_aplicar_cese() returns int
language plpgsql security definer set search_path = public as $$
declare
  n int;
begin
  with cesados as (
    update public.accesos_sistema a
       set estado = 'cesada', modificado_por = 'sistema (cese automático)', modificado_at = now()
     where a.estado in ('activa', 'suspendida')
       and a.fecha_cese is not null
       and a.fecha_cese <= (now() at time zone 'America/Lima')::date
    returning a.id, a.user_id
  ), desactivados as (
    update public.perfiles p set activo = false
      from cesados c where p.id = c.user_id
    returning p.id
  ), bitacora as (
    insert into public.accesos_bitacora (acceso_id, accion, detalle, usuario)
    select c.id, 'cese_automatico', 'Fecha de cese cumplida: cuenta desactivada', 'sistema'
      from cesados c
    returning 1
  )
  select count(*) into n from cesados;
  return n;
end $$;
revoke all on function public.accesos_aplicar_cese() from public;
grant execute on function public.accesos_aplicar_cese() to service_role;

-- Programación diaria a las 00:05 hora Lima (05:05 UTC). Si pg_cron no está activo, no pasa nada:
-- la Edge Function también aplica el cese cada vez que alguien abre el panel.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'accesos_cese_diario') then
      perform cron.unschedule('accesos_cese_diario');
    end if;
    perform cron.schedule('accesos_cese_diario', '5 5 * * *', 'select public.accesos_aplicar_cese();');
  end if;
end $$;
