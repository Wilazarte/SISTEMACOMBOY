-- =====================================================================
-- ARTÍCULOS REGISTRADOS EN COMPRAS → CATÁLOGO MAESTRO (pedido de Williams 2026-12-05)
--
-- Los artículos de OC, facturas y compras directas que no están en el catálogo maestro se dan de alta en
-- productos_maestro, SIN stock y con la categoría "Original". Así Costo de Producción puede jalar esas
-- materias primas con su nombre técnico real y su precio de compra.
--
-- Reglas:
--   * El nombre se normaliza igual que canonizar() (public.normalizar_producto): MAYÚSCULAS, espacios simples.
--   * Un nombre igual a uno del catálogo NO se crea de nuevo: las compras se vinculan a ese producto.
--   * Un nombre muy parecido a uno del catálogo (similitud >= 0.70) NO se crea: queda en
--     compras_articulos_revision para que Williams decida si es el mismo producto o uno nuevo.
--   * Solo se agregan productoId y sku a las líneas de compra. No se cambian nombre, unidad, cantidades ni precios
--     de los documentos históricos.
--   * No crea filas de stock (Almacén) ni toca kardex.
--
-- Es idempotente: se puede correr de nuevo sin duplicar nada. Correr DESPUÉS de 20270111_vinculo_compras_catalogo.sql
-- (la lista de categorías, 20261203_categorias_productos.sql, es opcional para esta migración, pero conviene correrla antes).
-- =====================================================================

begin;

-- 1. Categoría "Original" ----------------------------------------------------------------------------
-- Si la lista de categorías aún no existe (20261203_categorias_productos.sql no se corrió), se omite:
-- la categoría Original igual se usa en el catálogo, y se agrega cuando se corra esa lista.
do $$
begin
  if to_regclass('public.productos_categorias') is not null then
    insert into public.productos_categorias (clave, nombre, descripcion, orden, palabras)
    values ('original', 'Original', 'Artículos registrados en compras sin stock (materias primas con nombre técnico)', 255, '{}')
    on conflict do nothing;
  else
    raise notice 'productos_categorias no existe: corra primero 20261203_categorias_productos.sql';
  end if;
end $$;

-- 2. Revisión de parecidos (no se crean; Williams decide) --------------------------------------------
create table if not exists public.compras_articulos_revision (
  nombre text primary key,               -- nombre normalizado de la compra
  similar_a text not null,               -- producto del catálogo que se parece
  similitud numeric(5, 4) not null,
  creado_at timestamptz not null default now()
);

-- 3. Artículos de compras que faltan en el catálogo --------------------------------------------------
drop table if exists _articulos_compra;
create temp table _articulos_compra on commit drop as
select nom, coalesce(mode() within group (order by uni), 'UND') as unidad
  from (
    select public.normalizar_producto(i ->> 'nombre') as nom,
           nullif(upper(btrim(i ->> 'unidad')), '') as uni
      from public.compras x
     cross join lateral jsonb_array_elements(coalesce(x.data -> 'items', '[]'::jsonb)) i
     where x.tipo in ('orden', 'factura', 'compra_directa')
       and coalesce(nullif(btrim(i ->> 'productoId'), ''), '') = ''
       and nullif(public.normalizar_producto(i ->> 'nombre'), '') is not null
  ) s
 where not exists (select 1 from public.productos_maestro pm where pm.nombre_normalizado = s.nom)
 group by nom;

-- 3a. Los parecidos van a revisión y no se crean
insert into public.compras_articulos_revision (nombre, similar_a, similitud)
select distinct on (a.nom) a.nom, pm.nombre_normalizado, round(public.similarity(a.nom, pm.nombre_normalizado)::numeric, 4)
  from _articulos_compra a
  join public.productos_maestro pm on public.similarity(a.nom, pm.nombre_normalizado) >= 0.70
 order by a.nom, public.similarity(a.nom, pm.nombre_normalizado) desc
on conflict (nombre) do nothing;

-- 3b. Alta en el catálogo: sin stock, categoría Original, unidad de la compra
insert into public.productos_maestro (nombre_normalizado, nombre_display, unidad, categoria, activo)
select a.nom, a.nom, a.unidad, 'Original', true
  from _articulos_compra a
 where not exists (select 1 from public.compras_articulos_revision r where r.nombre = a.nom)
   and not exists (select 1 from public.productos_maestro pm where pm.nombre_normalizado = a.nom)
on conflict (nombre_normalizado) do nothing;

-- 4. Vincular las líneas de compra a su producto (productoId y sku) -----------------------------------
update public.compras x
   set data = jsonb_set(x.data, '{items}', (
         select coalesce(jsonb_agg(
                  case when pm.id is null or coalesce(nullif(btrim(t.i ->> 'productoId'), ''), '') <> ''
                       then t.i
                       else t.i || jsonb_build_object('productoId', pm.id::text, 'sku', pm.sku)
                  end order by t.ord), '[]'::jsonb)
           from jsonb_array_elements(x.data -> 'items') with ordinality as t(i, ord)
           left join public.productos_maestro pm
             on pm.nombre_normalizado = public.normalizar_producto(t.i ->> 'nombre') and pm.activo
       ))
 where x.tipo in ('orden', 'factura', 'compra_directa')
   and jsonb_typeof(x.data -> 'items') = 'array'
   and exists (select 1 from jsonb_array_elements(x.data -> 'items') i
                where coalesce(nullif(btrim(i ->> 'productoId'), ''), '') = '');

commit;
