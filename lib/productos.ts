"use client";

// =====================================================================
// Catálogo maestro único (tablas productos_maestro / productos_alias / productos_solicitudes).
// Se carga una vez al iniciar sesión y se mantiene al día con Realtime.
// Todo producto que entra al stock, a un REQ, a una OC o a la sucursal pasa por canonizar():
// el mismo producto físico tiene un solo nombre (y SKU) en todos los almacenes.
// =====================================================================

import { useEffect, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { createClient } from "./supabase/client";
import { ProductoError, UMBRAL_SUGERENCIA, normalizarNombre, similitud, type AliasProducto, type AltaSede, type ProductoMaestro, type SolicitudProducto } from "./productos-modelos";
import { CATEGORIAS_BASE, categoriaOficial, sugerirCategoria, type CategoriaProducto } from "./categorias-productos";
import { buscarFuncionSimilar, type DatosFuncion, type ResultadoComparacion } from "./productos-funcion";

export * from "./productos-modelos";
export * from "./categorias-productos";
export * from "./productos-funcion";

interface Estado {
  productos: ProductoMaestro[];
  alias: AliasProducto[];
  solicitudes: SolicitudProducto[];
  /** Lista de categorías (tabla productos_categorias); sin la migración 20261203, la lista base. */
  categorias: CategoriaProducto[];
  /** La tabla productos_categorias existe (se puede editar la lista). */
  categoriasEnBD: boolean;
  /** Ya se consultó Supabase. */
  listo: boolean;
  /** Las tablas existen (se corrió la migración). Si no, nada se bloquea. */
  disponible: boolean;
}

const EVENTO = "erp:catalogo";
const VACIO: Estado = { productos: [], alias: [], solicitudes: [], categorias: CATEGORIAS_BASE, categoriasEnBD: false, listo: false, disponible: false };
let estado: Estado = VACIO;
let porNombre = new Map<string, ProductoMaestro>();
let canal: RealtimeChannel | null = null;
let carga: Promise<void> | null = null;
let espera: ReturnType<typeof setTimeout> | null = null;
/** La última lectura falló por red o sesión (no porque falten las tablas). */
let fallo = false;

const faltaTabla = (e: { code?: string; message?: string } | null) => !!e && (e.code === "42P01" || e.code === "PGRST205" || /does not exist|schema cache/i.test(e.message ?? ""));

async function todas<T>(tabla: string, orden: string): Promise<{ data: T[]; error: { code?: string; message?: string } | null }> {
  const sb = createClient();
  const out: T[] = [];
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await sb.from(tabla).select("*").order(orden).range(desde, desde + 999);
    if (error) return { data: out, error };
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < 1000) return { data: out, error: null };
  }
}

function fijar(e: Estado): void {
  estado = e;
  porNombre = new Map(e.productos.map((p) => [p.nombre_normalizado, p]));
  const porId = new Map(e.productos.map((p) => [p.id, p]));
  for (const a of e.alias) {
    const p = porId.get(a.producto_id);
    if (p && !porNombre.has(a.alias_normalizado)) porNombre.set(a.alias_normalizado, p);
  }
  window.dispatchEvent(new Event(EVENTO));
}

/**
 * Fila de productos_solicitudes -> modelo de la app. En producción la tabla usa nombre_solicitado,
 * categoria_sugerida y estado en MAYÚSCULAS (PENDIENTE / APROBADA / RECHAZADA); filas antiguas usan nombre / categoria.
 */
function leerSolicitud(r: SolicitudProducto & { nombre_solicitado?: string | null; categoria_sugerida?: string | null }): SolicitudProducto {
  return {
    ...r,
    nombre: r.nombre_solicitado || r.nombre || "",
    categoria: r.categoria_sugerida ?? r.categoria ?? null,
    estado: (String(r.estado ?? "pendiente").toLowerCase() as SolicitudProducto["estado"]),
  };
}

async function leerCatalogo(): Promise<void> {
  const [p, a, s, c] = await Promise.all([
    todas<ProductoMaestro>("productos_maestro", "nombre_normalizado"),
    todas<AliasProducto>("productos_alias", "alias_normalizado"),
    todas<SolicitudProducto>("productos_solicitudes", "created_at"),
    todas<CategoriaProducto>("productos_categorias", "orden"),
  ]);
  // Sin la tabla de categorías (falta correr 20261203_categorias_productos.sql) se usa la lista base
  const cats = !c.error && c.data.length ? c.data.map((x) => ({ ...x, palabras: x.palabras ?? [] })) : CATEGORIAS_BASE;
  const catsEnBD = !c.error;
  fallo = !!p.error && !faltaTabla(p.error);
  if (faltaTabla(p.error)) return fijar({ ...VACIO, categorias: cats, categoriasEnBD: catsEnBD, listo: true });
  if (p.error) {
    console.warn("Catálogo de productos:", p.error.message);
    return fijar({ ...estado, listo: true });
  }
  fijar({ productos: p.data, alias: a.data, solicitudes: [...s.data].reverse().map(leerSolicitud), categorias: cats, categoriasEnBD: catsEnBD, listo: true, disponible: true });
}

const TABLAS_CATALOGO = ["productos_maestro", "productos_alias", "productos_solicitudes", "productos_categorias"];
/** Respaldo si Realtime no avisa (publicación sin las tablas, red que corta el WebSocket, PC suspendida). */
const CADA_MS = 20_000;
let sondeo: ReturnType<typeof setInterval> | null = null;
let reintento: ReturnType<typeof setTimeout> | null = null;
let firma = "";
let quitarEventos: (() => void) | null = null;

function programarLectura(ms = 400): void {
  if (espera) clearTimeout(espera);
  espera = setTimeout(() => void leerCatalogo().catch(() => undefined), ms);
}

/**
 * Huella barata del catálogo: cuántos productos/alias hay y el estado de las últimas solicitudes.
 * Si cambia, se vuelve a leer todo. Así una solicitud nueva o un producto aprobado aparecen sin F5
 * aunque Realtime no llegue.
 */
async function huella(): Promise<string | null> {
  const sb = createClient();
  const [p, a, s] = await Promise.all([
    sb.from("productos_maestro").select("*", { count: "exact", head: true }),
    sb.from("productos_alias").select("*", { count: "exact", head: true }),
    sb.from("productos_solicitudes").select("id,estado").order("created_at", { ascending: false }).limit(100),
  ]);
  if (p.error || s.error) return null;
  return `${p.count ?? 0}|${a.count ?? 0}|${(s.data ?? []).map((x: { id: string; estado: string }) => `${x.id}:${x.estado}`).join(",")}`;
}

async function revisar(): Promise<void> {
  if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
  const h = await huella().catch(() => null);
  if (h === null) return;
  if (firma && h !== firma) programarLectura(0);
  firma = h;
}

function suscribir(): void {
  const sb = createClient();
  let primera = true;
  canal = TABLAS_CATALOGO.reduce(
    (c, t) => c.on("postgres_changes", { event: "*", schema: "public", table: t }, () => programarLectura()),
    sb.channel(`erp-productos-${Math.random().toString(36).slice(2)}`)
  ).subscribe((st) => {
    if (st === "SUBSCRIBED") {
      // Al reconectar se recarga por si hubo cambios mientras estaba cortado
      if (!primera) programarLectura(0);
      primera = false;
      return;
    }
    if (st === "CHANNEL_ERROR" || st === "TIMED_OUT" || st === "CLOSED") {
      if (!carga || reintento) return; // sesión cerrada o ya se está reintentando
      const viejo = canal;
      canal = null;
      reintento = setTimeout(() => {
        reintento = null;
        if (!carga) return;
        if (viejo) void sb.removeChannel(viejo);
        suscribir();
      }, 5000);
    }
  });
}

/** Al iniciar sesión: descarga el catálogo y escucha los cambios de las otras PCs. */
export function iniciarCatalogo(): Promise<void> {
  carga ??= leerCatalogo()
    .then(() => {
      if (!estado.disponible) {
        // Error pasajero de red/sesión (no falta de tablas): se vuelve a intentar en la próxima pantalla que lo pida
        if (fallo) carga = null;
        return;
      }
      if (canal) return;
      suscribir();
      void revisar();
      sondeo ??= setInterval(() => void revisar(), CADA_MS);
      if (typeof window !== "undefined" && !quitarEventos) {
        const alVolver = () => {
          if (document.visibilityState === "visible") programarLectura(0);
        };
        window.addEventListener("focus", alVolver);
        document.addEventListener("visibilitychange", alVolver);
        window.addEventListener("online", alVolver);
        quitarEventos = () => {
          window.removeEventListener("focus", alVolver);
          document.removeEventListener("visibilitychange", alVolver);
          window.removeEventListener("online", alVolver);
        };
      }
    })
    .catch((e) => {
      console.warn("Catálogo de productos:", (e as Error).message);
      carga = null;
    });
  return carga;
}

export async function detenerCatalogo(): Promise<void> {
  const c = canal;
  canal = null;
  carga = null;
  if (sondeo) clearInterval(sondeo);
  if (reintento) clearTimeout(reintento);
  if (espera) clearTimeout(espera);
  sondeo = reintento = espera = null;
  quitarEventos?.();
  quitarEventos = null;
  firma = "";
  if (c) await createClient().removeChannel(c);
  estado = VACIO;
  porNombre = new Map();
}

export function useCatalogo(): Estado {
  const [e, setE] = useState<Estado>(estado);
  useEffect(() => {
    const on = () => setE(estado);
    on();
    void iniciarCatalogo();
    window.addEventListener(EVENTO, on);
    return () => window.removeEventListener(EVENTO, on);
  }, []);
  return e;
}

/** Producto oficial de un nombre (exacto, normalizado o alias). */
/** ¿Se cargó el catálogo maestro? (sin él no se puede validar nombres). */
export const catalogoDisponible = (): boolean => estado.disponible;

export const buscarProducto = (nombre: string): ProductoMaestro | undefined => porNombre.get(normalizarNombre(nombre));

/** Categoría del producto del catálogo con ese nombre (stock, REQ, Secocha…); "" si no tiene. */
export const categoriaDe = (nombre: string): string => porNombre.get(normalizarNombre(nombre))?.categoria?.trim() || "";

/** Categoría sugerida por el nombre con la lista vigente (palabras clave). */
export const sugerirCategoriaVigente = (nombre: string): string | null => sugerirCategoria(nombre, estado.categorias);

/** Texto para el usuario cuando el producto ya existe con otro nombre. */
export function mensajeEquivalente(p: { nombre_display: string; sku: string }, motivos: string[] = []): string {
  return `No se crea: ya existe ${p.nombre_display} (${p.sku}) con la misma función${motivos.length > 1 ? ` (${motivos.slice(1).join("; ")})` : ""}. Use ese producto; no se registra el mismo artículo con otro nombre.`;
}

/**
 * Misma función y mismas medidas que un producto del catálogo, con OTRO nombre (Williams 2026-12-28).
 * Ese producto ya existe: no se puede crear ni solicitar de nuevo. Se usa en el formulario, al solicitar y al aprobar.
 */
export function equivalentesDe(d: DatosFuncion): { producto: ProductoMaestro; resultado: ResultadoComparacion }[] {
  if (!estado.disponible || !d.nombre?.trim()) return [];
  return buscarFuncionSimilar(d, estado.productos).filter((x) => x.resultado.nivel === "EQUIVALENTE");
}

/** Productos parecidos (para "¿Quisiste decir…?"). */
export function sugerencias(nombre: string, n = 3, umbral = UMBRAL_SUGERENCIA): { p: ProductoMaestro; sim: number }[] {
  const t = normalizarNombre(nombre);
  if (t.length < 3) return [];
  return estado.productos
    .filter((p) => p.activo)
    .map((p) => ({ p, sim: Math.max(similitud(t, p.nombre_normalizado), p.nombre_normalizado.includes(t) ? 0.6 : 0) }))
    .filter((x) => x.sim >= umbral)
    .sort((a, b) => b.sim - a.sim)
    .slice(0, n);
}

export interface Canonico {
  nombre: string;
  productoId?: string;
  sku?: string;
  unidad?: string;
}

/**
 * Nombre oficial del producto. Con el catálogo activo, un nombre que no está en el catálogo
 * se rechaza (con sugerencia): no se puede registrar el mismo producto con otro nombre.
 */
export function canonizar(nombre: string): Canonico {
  const norm = normalizarNombre(nombre);
  if (!estado.disponible) return { nombre: norm };
  const p = porNombre.get(norm);
  if (p) return { nombre: p.nombre_normalizado, productoId: p.id, sku: p.sku, unidad: p.unidad };
  const s = sugerencias(norm, 1)[0];
  throw new ProductoError(
    `"${nombre.trim()}" no está en el catálogo maestro.${s ? ` ¿Quisiste decir ${s.p.nombre_normalizado} (${s.p.sku})?` : ""} Elija un producto del catálogo o use "Solicitar nuevo producto".`
  );
}

/** Canoniza una lista de ítems con `nombre` (lanza con todos los que faltan). */
export function canonizarItems<T extends { nombre: string }>(items: T[]): (T & { productoId?: string; sku?: string })[] {
  if (!estado.disponible) return items.map((i) => ({ ...i, nombre: normalizarNombre(i.nombre) }));
  const faltan = items.filter((i) => i.nombre.trim() && !buscarProducto(i.nombre)).map((i) => i.nombre.trim());
  if (faltan.length === 1) canonizar(faltan[0]);
  if (faltan.length > 1) throw new ProductoError(`${faltan.length} productos no están en el catálogo maestro: ${faltan.slice(0, 5).join(", ")}${faltan.length > 5 ? "…" : ""}. Elíjalos del catálogo o solicítelos.`);
  return items.map((i) => {
    const c = canonizar(i.nombre);
    // La unidad es la del catálogo maestro (Williams 2026-11-25): otra unidad sería otro producto
    const unidad = "unidad" in i && c.unidad ? { unidad: c.unidad.trim().toUpperCase() } : {};
    return { ...i, nombre: c.nombre, productoId: c.productoId, sku: c.sku, ...unidad };
  });
}

/**
 * Como canonizarItems, pero sin exigir el catálogo: el producto que está en el catálogo toma su nombre oficial, SKU
 * y unidad; el que no está se guarda con el nombre escrito (normalizado). Para gastos de Tesorería, que no ingresan
 * a stock: el producto nuevo se registra recién cuando va al almacén (ingresarStock / ingreso de OC sí lo exigen).
 */
export function canonizarItemsLibre<T extends { nombre: string }>(items: T[]): (T & { productoId?: string; sku?: string })[] {
  return items.map((i) => {
    const norm = normalizarNombre(i.nombre);
    const p = estado.disponible ? porNombre.get(norm) : undefined;
    if (!p) return { ...i, nombre: norm };
    const unidad = "unidad" in i && p.unidad ? { unidad: p.unidad.trim().toUpperCase() } : {};
    return { ...i, nombre: p.nombre_normalizado, productoId: p.id, sku: p.sku, ...unidad };
  });
}

export const esAdminProductos =(rol?: string): boolean => rol === "creador" || rol === "admin";

// ---------------------------------------------------------------------
// Escritura
// ---------------------------------------------------------------------

export interface DatosProducto {
  nombre: string;
  unidad: string;
  marca?: string;
  categoria?: string;
  descripcion?: string;
}

export type RespuestaCrear =
  | { ok: true; producto: ProductoMaestro }
  | { ok: false; error: string; mensaje: string; sugerencia?: Pick<ProductoMaestro, "id" | "sku" | "nombre_display" | "nombre_normalizado"> & { similitud?: number } };

/** Alta en el catálogo (solo administrador): POST /api/productos. `forzar` = crear aunque haya uno parecido. */
/**
 * Alta de producto. `opc.alta` = ficha de Secocha (fecha, precios, motivo, factura): crea el producto sin pedir
 * permiso de catálogo y guarda la ficha con la sede (SQL 20270127, crear_producto_sede).
 */
export async function crearProducto(
  d: DatosProducto,
  { recargar = true, ...opc }: { forzar?: boolean; solicitudId?: string; alta?: AltaSede; sedeId?: string; recargar?: boolean } = {},
): Promise<RespuestaCrear> {
  const r = await fetch("/api/productos", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...d, ...opc }) });
  const j = await r.json().catch(() => ({}));
  if (r.ok && j.producto) {
    // recargar: false = alta en lote (importación de Excel): se relee el catálogo una sola vez al final
    if (recargar) await leerCatalogo();
    return { ok: true, producto: j.producto };
  }
  return { ok: false, error: j.error ?? "ERROR", mensaje: j.mensaje ?? `No se pudo crear (${r.status}).`, sugerencia: j.sugerencia };
}

/** Relee el catálogo maestro (tras un alta en lote con recargar: false). */
export const recargarCatalogo = (): Promise<void> => leerCatalogo();

export async function solicitarProducto(d: DatosProducto & { motivo?: string; modulo?: string; usuario?: string }): Promise<void> {
  const norm = normalizarNombre(d.nombre);
  if (!norm) throw new ProductoError("Ingrese el nombre del producto.");
  const existe = buscarProducto(norm);
  if (existe) throw new ProductoError(`Ya existe como ${existe.nombre_normalizado} (${existe.sku}). Elíjalo del catálogo.`);
  const igual = equivalentesDe({ nombre: d.nombre, unidad: d.unidad, marca: d.marca, categoria: d.categoria, descripcion: d.descripcion });
  if (igual[0]) throw new ProductoError(mensajeEquivalente(igual[0].producto, igual[0].resultado.motivos));
  if (estado.solicitudes.some((s) => s.estado === "pendiente" && normalizarNombre(s.nombre) === norm)) throw new ProductoError("Ese producto ya está solicitado y espera aprobación.");
  const sb = createClient();
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) throw new ProductoError("Su sesión expiró. Vuelva a ingresar.");
  // Columnas reales de productos_solicitudes (nombre_solicitado y nombre_norm son NOT NULL en producción)
  const { error } = await sb.from("productos_solicitudes").insert({
    nombre_solicitado: d.nombre.trim().replace(/\s+/g, " ").toUpperCase(),
    nombre_norm: norm,
    marca: d.marca?.trim() || null,
    unidad: d.unidad || "UND",
    categoria_sugerida: d.categoria?.trim() || null,
    motivo: d.motivo?.trim() || null,
    estado: "PENDIENTE",
    solicitante_id: user.id,
    modulo: d.modulo ?? null,
    solicitado_usuario: d.usuario ?? null,
  });
  if (error) throw new ProductoError(faltaTabla(error) ? "Falta el catálogo en Supabase: ejecute supabase/migrations/20261022_unificar_productos.sql." : `No se pudo enviar la solicitud: ${error.message}`);
  await leerCatalogo();
}

/**
 * Aprueba una solicitud (solo creador / admin): el RPC aprobar_solicitud_producto crea el producto con su SKU
 * (o la enlaza al que ya existe) y la deja APROBADA. Se vuelve a leer el catálogo para que el producto salga
 * al instante en los selectores (Requerimiento de Compra, etc.); las otras PCs lo reciben por Realtime.
 */
export async function aprobarSolicitud(id: string): Promise<ProductoMaestro> {
  const sol = estado.solicitudes.find((x) => x.id === id);
  const igual = sol ? equivalentesDe({ nombre: sol.nombre, unidad: sol.unidad, marca: sol.marca, categoria: sol.categoria }) : [];
  if (igual[0]) throw new ProductoError(mensajeEquivalente(igual[0].producto, igual[0].resultado.motivos));
  const { data, error } = await createClient().rpc("aprobar_solicitud_producto", { p_solicitud_id: id });
  if (error)
    throw new ProductoError(
      error.code === "PGRST202" || /could not find the function/i.test(error.message)
        ? "Falta la función en Supabase: ejecute supabase/migrations/20261026_aprobar_solicitud.sql."
        : error.code === "42501"
          ? "Solo el administrador (creador) aprueba productos nuevos."
          : error.message
    );
  await leerCatalogo();
  return data as ProductoMaestro;
}

export async function rechazarSolicitud(id: string, respuesta: string): Promise<void> {
  const { error } = await createClient().from("productos_solicitudes").update({ estado: "RECHAZADA", respuesta: respuesta.trim() || null, resuelto_at: new Date().toISOString() }).eq("id", id);
  if (error) throw new ProductoError(error.message);
  await leerCatalogo();
}

/** Asigna una solicitud a un producto que ya existe (era un duplicado). */
export async function resolverSolicitudCon(id: string, producto: ProductoMaestro): Promise<void> {
  const { error } = await createClient()
    .from("productos_solicitudes")
    .update({ estado: "APROBADA", producto_id: producto.id, respuesta: `Ya existe como ${producto.nombre_normalizado} (${producto.sku})`, resuelto_at: new Date().toISOString() })
    .eq("id", id);
  if (error) throw new ProductoError(error.message);
  await leerCatalogo();
}

export async function editarProducto(id: string, cambios: Partial<Pick<ProductoMaestro, "nombre_display" | "unidad" | "marca" | "categoria" | "descripcion" | "activo">>): Promise<void> {
  const { error } = await createClient().from("productos_maestro").update(cambios).eq("id", id);
  if (error) throw new ProductoError(error.code === "42501" ? "Solo el administrador edita el catálogo." : error.message);
  await leerCatalogo();
}

/** "origen" pasa a ser alias de "destino" y su stock se suma al producto oficial en cada almacén. */
export async function unificarProductos(origenId: string, destinoId: string): Promise<{ destino: string; origen: string; filas_stock: number }> {
  const { data, error } = await createClient().rpc("unificar_productos", { p_origen: origenId, p_destino: destinoId });
  if (error) throw new ProductoError(error.message);
  await leerCatalogo();
  return data as { destino: string; origen: string; filas_stock: number };
}

// ---------------------------------------------------------------------
// Categorías (solo administrador: creador / admin)
// ---------------------------------------------------------------------

const FALTA_CATEGORIAS = "Falta la lista de categorías en Supabase: ejecute supabase/migrations/20261203_categorias_productos.sql.";

function errorCategoria(e: { code?: string; message?: string }): ProductoError {
  if (faltaTabla(e)) return new ProductoError(FALTA_CATEGORIAS);
  if (e.code === "42501") return new ProductoError("Solo el administrador cambia las categorías.");
  if (e.code === "23505") return new ProductoError("Ya existe una categoría con ese nombre.");
  return new ProductoError(e.message ?? "No se pudo guardar.");
}

/** Crea o edita una categoría. Al renombrarla, la base pasa sus productos al nombre nuevo. */
export async function guardarCategoria(d: Pick<CategoriaProducto, "nombre" | "descripcion" | "palabras" | "orden" | "activo"> & { id?: string }): Promise<void> {
  const nombre = d.nombre.trim().replace(/\s+/g, " ");
  if (!nombre) throw new ProductoError("Ingrese el nombre de la categoría.");
  const otra = estado.categorias.find((c) => c.id !== d.id && categoriaOficial(nombre, [c]));
  if (otra) throw new ProductoError(`Ya existe la categoría ${otra.nombre}.`);
  const fila = { nombre, descripcion: d.descripcion?.trim() || null, palabras: d.palabras.map((p) => p.trim().toUpperCase()).filter(Boolean), orden: d.orden, activo: d.activo };
  const sb = createClient();
  const { error } = d.id ? await sb.from("productos_categorias").update(fila).eq("id", d.id) : await sb.from("productos_categorias").insert(fila);
  if (error) throw errorCategoria(error);
  await leerCatalogo();
}

/** Asigna la categoría a varios productos a la vez ("" = quitarla). No toca stock ni nombres. */
export async function asignarCategoria(ids: string[], categoria: string): Promise<number> {
  if (!ids.length) return 0;
  const sb = createClient();
  for (let i = 0; i < ids.length; i += 200) {
    const { error } = await sb.from("productos_maestro").update({ categoria: categoria || null }).in("id", ids.slice(i, i + 200));
    if (error) throw new ProductoError(error.code === "42501" ? "Solo el administrador edita el catálogo." : error.message);
  }
  await leerCatalogo();
  return ids.length;
}

/** Aplica la categoría sugerida a cada producto (por nombre). Devuelve cuántos cambió. */
export async function aplicarSugerencias(pares: { id: string; categoria: string }[]): Promise<number> {
  const porCat = new Map<string, string[]>();
  pares.forEach((p) => porCat.set(p.categoria, [...(porCat.get(p.categoria) ?? []), p.id]));
  const sb = createClient();
  for (const [cat, ids] of Array.from(porCat.entries()))
    for (let i = 0; i < ids.length; i += 200) {
      const { error } = await sb.from("productos_maestro").update({ categoria: cat }).in("id", ids.slice(i, i + 200));
      if (error) throw new ProductoError(error.code === "42501" ? "Solo el administrador edita el catálogo." : error.message);
    }
  await leerCatalogo();
  return pares.length;
}
