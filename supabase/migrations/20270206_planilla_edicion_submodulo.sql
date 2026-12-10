-- =====================================================================
-- 20270206 · Planilla: editar según Soporte › Usuarios y accesos (Williams 2026-12-10)
--
-- Regla: lo que decide Soporte por submódulo (Edición / Solo lectura / Ninguno) es la única restricción.
-- Antes, planilla_escribir y planilla_conceptos leían solo el rol principal (mi_rol()): un usuario con
-- Finanzas/Planilla como módulo adicional, o con Edición explícita, no podía guardar.
--
-- Qué hace:
--   1. public.puede_editar_planilla(): creador (SOPORTE) o puede_editar_modulo('finanzas') (20270132).
--   2. planilla (trabajadores, liquidaciones, boletas, listas, etc.) y planilla_conceptos: escritura con
--      puede_editar_planilla(). La asistencia del reloj (tipo 'asistencia') sigue fuera de planilla_escribir.
--
-- Pendiente en OTRO SQL (no tocado aquí): importar_asistencia y justificar_asistencia (20270104) siguen leyendo
-- solo mi_rol(). No borra datos. Se puede correr varias veces. Sede: sede_isolation sigue aplicando.
-- =====================================================================

create or replace function public.puede_editar_planilla() returns boolean
language sql stable security definer set search_path = public as $$
  select public.mi_rol() = 'creador' or public.puede_editar_modulo('finanzas');
$$;
revoke all on function public.puede_editar_planilla() from public, anon;
grant execute on function public.puede_editar_planilla() to authenticated, service_role;

drop policy if exists planilla_escribir on public.planilla;
create policy planilla_escribir on public.planilla for all to authenticated
  using (tipo <> 'asistencia' and public.puede_editar_planilla())
  with check (tipo <> 'asistencia' and public.puede_editar_planilla());

drop policy if exists planilla_conceptos_insertar on public.planilla_conceptos;
create policy planilla_conceptos_insertar on public.planilla_conceptos for insert to authenticated
  with check (public.puede_editar_planilla());
drop policy if exists planilla_conceptos_actualizar on public.planilla_conceptos;
create policy planilla_conceptos_actualizar on public.planilla_conceptos for update to authenticated
  using (public.puede_editar_planilla())
  with check (public.puede_editar_planilla());
