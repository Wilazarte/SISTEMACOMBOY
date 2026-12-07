-- 20270119 · Temas de color: paleta nueva de Williams (2026-12-07)
-- Agrega 'pizarra' (predeterminado), 'petroleo' (Petróleo y cobre) y 'noche' (Azul noche y ámbar) a los temas
-- que se pueden guardar en preferencias_tema. No borra ni cambia ninguna preferencia ya guardada.
-- Sin este SQL los temas igual se ven (el predeterminado no se guarda); solo falla guardar
-- 'pizarra', 'petroleo' o 'noche' como elección en el servidor (queda en el equipo).
do $$
begin
  if to_regclass('public.preferencias_tema') is not null then
    alter table public.preferencias_tema drop constraint if exists preferencias_tema_tema_check;
    alter table public.preferencias_tema add constraint preferencias_tema_tema_check
      check (tema in ('pizarra', 'petroleo', 'noche', 'comboy', 'oscuro', 'claro', 'rosas', 'cielo', 'menta'));
  end if;
end $$;
