-- =====================================================================
-- Chat con alias, mensajes privados, solicitudes entre módulos y avisos (pedido de Williams, 2026-12-08).
--
-- 1. ALIAS por cuenta: nombre (3 primeras letras) + apellido (3 primeras) + "_" + módulo. Ej.: LizCah_Finanzas.
--    Se genera solo al crear o cambiar la cuenta; si hay repetidos, se agrega un número (LizCah_Finanzas2).
--    SOPORTE puede corregirlo editando perfiles.alias.
-- 2. CONTACTOS: cada alias aparece como contacto en el chat (función chat_contactos).
-- 3. MENSAJES PRIVADOS (canal PRIVADO): solo los ven quien lo envía y quien lo recibe.
-- 4. SOLICITUDES entre módulos (canal SOLICITUD): por ejemplo, Logística pide pago a Finanzas. Llega a todos los
--    usuarios del módulo destino y queda con alerta hasta que alguien la atiende (chat_atender).
-- 5. Cada mensaje guarda el alias de quien lo escribió.
--
-- Solo AGREGA columnas, funciones y políticas. No borra ni modifica mensajes, avisos ni cuentas existentes.
-- Se puede correr más de una vez. Correr DESPUÉS de 20270127_secocha_productos_puente_chat.sql
-- (usa chat_logistica_sedes, puente_mi_modulo y mi_sede).
-- =====================================================================

-- 1. ALIAS en perfiles ------------------------------------------------
alter table public.perfiles add column if not exists alias text;
create unique index if not exists perfiles_alias_unico on public.perfiles (alias) where alias is not null;

-- nombre_completo viene como "NOMBRES APELLIDO_PATERNO APELLIDO_MATERNO" (gestionar-acceso).
-- Alias = 3 letras del nombre + 3 letras del PRIMER apellido (Williams 2026-12-08) + módulo o cargo.
-- Primer apellido = penúltima palabra si hay 3 o más; si son 2, la segunda.
create or replace function public.alias_base(p_nombre_completo text, p_modulo text) returns text
language plpgsql immutable as $$
declare
  partes text[];
  n int;
  nom text;
  ape text;
  mod text;
begin
  partes := regexp_split_to_array(btrim(coalesce(p_nombre_completo, '')), '\s+');
  n := coalesce(array_length(partes, 1), 0);
  if n = 0 then return null; end if;
  nom := partes[1];
  ape := case when n >= 3 then partes[n - 1] when n = 2 then partes[2] else partes[1] end;
  -- Solo letras: sin tildes ni símbolos
  nom := regexp_replace(translate(nom, 'ÁÉÍÓÚÜÑáéíóúüñ', 'AEIOUUNaeiouun'), '[^A-Za-z]', '', 'g');
  ape := regexp_replace(translate(ape, 'ÁÉÍÓÚÜÑáéíóúüñ', 'AEIOUUNaeiouun'), '[^A-Za-z]', '', 'g');
  mod := regexp_replace(translate(coalesce(p_modulo, ''), 'ÁÉÍÓÚÜÑáéíóúüñ', 'AEIOUUNaeiouun'), '[^A-Za-z]', '', 'g');
  return initcap(lower(left(nom, 3))) || initcap(lower(left(ape, 3))) || '_' || initcap(lower(mod));
end $$;

create or replace function public.perfiles_alias() returns trigger
language plpgsql as $$
declare
  base text;
  cand text;
  k int := 1;
begin
  if new.nombre_completo is null or btrim(new.nombre_completo) = '' then return new; end if;
  -- Un alias ya puesto (o editado por SOPORTE) se respeta si no cambió el nombre ni el módulo
  if tg_op = 'UPDATE' and new.alias is not null
     and new.nombre_completo is not distinct from old.nombre_completo
     and new.modulo_asignado is not distinct from old.modulo_asignado
     and new.rol is not distinct from old.rol then
    return new;
  end if;
  base := public.alias_base(new.nombre_completo, coalesce(nullif(new.modulo_asignado, ''), case when new.rol = 'sucursal' then 'Secocha' else new.rol end));
  if base is null then return new; end if;
  cand := base;
  while exists (select 1 from public.perfiles p where p.alias = cand and p.id is distinct from new.id) loop
    k := k + 1;
    cand := base || k::text;
  end loop;
  new.alias := cand;
  return new;
end $$;

drop trigger if exists perfiles_alias_tr on public.perfiles;
create trigger perfiles_alias_tr before insert or update on public.perfiles
  for each row execute function public.perfiles_alias();

-- Cuentas que ya existen: reciben su alias (el trigger lo genera al actualizar la fila)
update public.perfiles set nombre_completo = nombre_completo where alias is null and nombre_completo is not null and btrim(nombre_completo) <> '';

-- 2. Contactos: alias de todos los usuarios (sin correos ni datos sensibles) -----------
create or replace function public.chat_contactos()
returns table (id uuid, alias text, nombre text, modulo text)
language sql stable security definer set search_path = public as $$
  select p.id, p.alias, p.nombre_completo, coalesce(nullif(p.modulo_asignado, ''), p.rol)
    from public.perfiles p
   where auth.uid() is not null and p.alias is not null and p.id <> auth.uid()
   order by p.alias
$$;
revoke execute on function public.chat_contactos() from public, anon;
grant execute on function public.chat_contactos() to authenticated;

-- 3-4. Columnas nuevas del chat ---------------------------------------
alter table public.chat_mensajes add column if not exists alias text;
alter table public.chat_mensajes add column if not exists destinatario_id uuid;
alter table public.chat_mensajes add column if not exists destino_modulo text;
alter table public.chat_mensajes add column if not exists atendida boolean not null default false;
alter table public.chat_mensajes add column if not exists atendida_por text;
alter table public.chat_mensajes add column if not exists atendida_en timestamptz;

alter table public.chat_mensajes drop constraint if exists chat_mensajes_canal_chk;
alter table public.chat_mensajes add constraint chat_mensajes_canal_chk check (canal in ('GENERAL', 'LOGISTICA_SEDES', 'PRIVADO', 'SOLICITUD'));
alter table public.chat_mensajes drop constraint if exists chat_mensajes_destino_chk;
alter table public.chat_mensajes add constraint chat_mensajes_destino_chk check (
  (canal <> 'PRIVADO' or destinatario_id is not null)
  and (canal <> 'SOLICITUD' or destino_modulo is not null)
);
create index if not exists chat_mensajes_privado_idx on public.chat_mensajes (destinatario_id, user_id, creado desc) where canal = 'PRIVADO';
create index if not exists chat_mensajes_solicitud_idx on public.chat_mensajes (destino_modulo, atendida, creado desc) where canal = 'SOLICITUD';

-- El alias de quien escribe se pone solo al insertar (no se confía en el navegador)
create or replace function public.chat_mensajes_alias() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.alias is null then
    select p.alias into new.alias from public.perfiles p where p.id = coalesce(new.user_id, auth.uid());
  end if;
  return new;
end $$;

drop trigger if exists chat_mensajes_alias_tr on public.chat_mensajes;
create trigger chat_mensajes_alias_tr before insert on public.chat_mensajes
  for each row execute function public.chat_mensajes_alias();

-- 3-4. Políticas: cada canal con su regla -----------------------------
drop policy if exists chat_leer on public.chat_mensajes;
create policy chat_leer on public.chat_mensajes for select to authenticated using (
  case canal
    when 'LOGISTICA_SEDES' then public.chat_logistica_sedes()
    -- Privado: solo quien lo envía y quien lo recibe
    when 'PRIVADO' then user_id = auth.uid() or destinatario_id = auth.uid()
    -- Solicitud: quien la envía, el módulo destino y SOPORTE
    when 'SOLICITUD' then user_id = auth.uid() or public.puente_mi_modulo() in (destino_modulo, 'SOPORTE')
    -- General: cada sede su chat; SOPORTE (central) ve también el de Secocha
    else sede_id = public.mi_sede() or (public.sede_usuario() is null and public.puente_mi_modulo() = 'SOPORTE')
  end
);

drop policy if exists chat_escribir on public.chat_mensajes;
create policy chat_escribir on public.chat_mensajes for insert to authenticated with check (
  user_id = auth.uid() and fijado = false and atendida = false
  and case canal
    when 'LOGISTICA_SEDES' then public.chat_logistica_sedes()
    when 'PRIVADO' then destinatario_id is not null and destinatario_id <> auth.uid()
    -- Solicitud: cualquier usuario con módulo le pide algo a OTRO módulo (p. ej. Logística → Finanzas)
    when 'SOLICITUD' then public.puente_mi_modulo() is not null and destino_modulo <> coalesce(public.puente_mi_modulo(), '')
    else (sede_id = public.mi_sede() or (public.sede_usuario() is null and public.puente_mi_modulo() = 'SOPORTE'))
  end
);

-- Atender una solicitud: lo hace el módulo destino (o SOPORTE). Queda quién y cuándo.
create or replace function public.chat_atender(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  m public.chat_mensajes;
  quien text;
begin
  if auth.uid() is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  select * into m from public.chat_mensajes where id = p_id;
  if not found or m.canal <> 'SOLICITUD' then
    raise exception 'Esa solicitud no existe.';
  end if;
  if m.atendida then return; end if;
  if coalesce(public.puente_mi_modulo(), '') not in (m.destino_modulo, 'SOPORTE') then
    raise exception 'Solo la atiende el módulo destino.' using errcode = '42501';
  end if;
  select coalesce(nullif(p.nombre_completo, ''), p.alias, auth.uid()::text) into quien
    from public.perfiles p where p.id = auth.uid();
  update public.chat_mensajes set atendida = true, atendida_por = quien, atendida_en = now() where id = p_id;
end $$;
revoke all on function public.chat_atender(uuid) from public;
grant execute on function public.chat_atender(uuid) to authenticated;

-- Fijar: también los privados y las solicitudes solo los puede fijar quien los ve
create or replace function public.chat_fijar(p_id uuid, p_fijar boolean)
returns void language plpgsql security definer set search_path = public as $$
declare
  quien text;
  m public.chat_mensajes;
begin
  if auth.uid() is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  select * into m from public.chat_mensajes where id = p_id;
  if not found then return; end if;
  if m.canal = 'LOGISTICA_SEDES' and not public.chat_logistica_sedes() then raise exception 'Sin acceso a este chat.' using errcode = '42501'; end if;
  if m.canal = 'PRIVADO' and auth.uid() not in (m.user_id, m.destinatario_id) then raise exception 'Sin acceso a este chat.' using errcode = '42501'; end if;
  if m.canal = 'SOLICITUD' and auth.uid() <> m.user_id and coalesce(public.puente_mi_modulo(), '') not in (m.destino_modulo, 'SOPORTE') then
    raise exception 'Sin acceso a este chat.' using errcode = '42501';
  end if;
  if m.canal = 'GENERAL' and m.sede_id is distinct from public.mi_sede()
     and not (public.sede_usuario() is null and public.puente_mi_modulo() = 'SOPORTE') then
    raise exception 'Sin acceso a este chat.' using errcode = '42501';
  end if;
  select coalesce(nullif(p.nombre_completo, ''), p.alias, p.email, auth.uid()::text) into quien
    from (select (to_jsonb(x) ->> 'nombre_completo') as nombre_completo, (to_jsonb(x) ->> 'alias') as alias, (to_jsonb(x) ->> 'email') as email
            from public.perfiles x where x.id = auth.uid()) p;
  update public.chat_mensajes
     set fijado = p_fijar,
         fijado_por = case when p_fijar then coalesce(quien, auth.uid()::text) end,
         fijado_en = case when p_fijar then now() end
   where id = p_id;
end $$;
revoke all on function public.chat_fijar(uuid, boolean) from public;
grant execute on function public.chat_fijar(uuid, boolean) to authenticated;
