-- =====================================================================
-- 20270123 · PERMISOS POR SUBMÓDULO (Williams 2026-12-07)
-- "Más opciones de acceso a los usuarios, más específicos, de cada módulo seleccionado: lectura o edición
--  en los submódulos o funciones, editable por usuario según los módulos seleccionados."
--
-- Correr en Supabase > SQL Editor DESPUÉS de 20270120_multi_modulo.sql. Idempotente. No borra ni cambia datos.
--
-- Formato (jsonb): { "<módulo de acceso>": { "<slug del submódulo>": "edicion" | "lectura" | "ninguno" } }
--   * Sin registro para un submódulo = "edicion" (así siguen igual los usuarios que ya existen).
--   * "ninguno" = el botón no aparece en su INICIO.
--   * "lectura" = ve la pantalla pero no puede cambiar nada (el INICIO lo marca; bloqueo en cada pantalla
--     pendiente, ver la nota de la entrega).
-- =====================================================================

alter table public.accesos_sistema add column if not exists permisos_submodulos jsonb not null default '{}'::jsonb;
comment on column public.accesos_sistema.permisos_submodulos is 'Nivel por submódulo de cada módulo asignado (edicion | lectura | ninguno). Lo pone Soporte › Usuarios y accesos.';

alter table public.perfiles add column if not exists permisos_submodulos jsonb not null default '{}'::jsonb;
comment on column public.perfiles.permisos_submodulos is 'Nivel por submódulo de cada módulo del usuario (edicion | lectura | ninguno). Lo lee la sesión al entrar.';
