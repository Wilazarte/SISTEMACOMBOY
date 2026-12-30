"use client";

import { PIN_ERP } from "./pin";
import { getSucursalActual, sufijoSerieSucursal } from "./sucursalActual";
import { TOPE_OPERACION_SOLES, errorOperacionObligatoria, normalizarOperacion, requiereOperacion } from "./operacion";

// =====================================================================
// Capa de datos (Supabase + Realtime). Toda la lógica de negocio pasa por
// aquí; las páginas solo usan useStore / get* / las acciones exportadas.
// =====================================================================

import { useEffect, useMemo, useState } from "react";
import type { RealtimeChannel, RealtimePostgresChangesPayload } from "@supabase/supabase-js";
import { esSoporte, getSesion, rolNegocio } from "./auth";
import { puedeEditarAlmacen, rolesDe } from "./permisos";
import { createClient } from "./supabase/client";
import { errorCaja, nombreCaja } from "./cajas";
import type {
  NotaGasto,
  AliasHuellas,
  ArchivoGasto,
  ConcesionContratista,
  ComprobanteGasto,
  TipoGasto,
  ServicioContratista,
  CondicionPago,
  EstadoCivil,
  FrecuenciaPago,
  CuentaOrigenPago,
  AdjuntoOperacion,
  Bancarizacion,
  CobroVenta,
  ComprobanteVenta,
  NotaPedido,
  ItemPrecio,
  TipoBancarizacion,
  Compra,
  Cotizacion,
  EventoHistorial,
  Factura,
  MovimientoCajaManual,
  Guia,
  ItemCompra,
  OrdenAGenerar,
  OrdenCompra,
  PagoCompra,
  OrdenServicio,
  ItemServicio,
  TransporteCompra,
  RecepcionOC,
  Proveedor,
  Requerimiento,
  EstadoReq,
  Rol,
  StockItem,
  MovimientoKardex,
  TipoKardex,
  ValeProduccion,
  TipoAfp,
  TipoSueldo,
  Trabajador,
  VistoBueno,
} from "./types";
import { generarCodigo } from "./utils/codigos";
import { clavesDeModulos } from "./storage.por-modulo";
import { buscarProducto, canonizarItems, canonizarItemsLibre, catalogoDisponible } from "./productos";
import { normalizarNombre } from "./productos-modelos";
import { sedeNormalizada } from "./constantes";
import { esDigitalizacion } from "./digitalizacion";
import { exigirRucSunat } from "./ruc";
import { esErrorDeRed, enLinea } from "./offline/red";
import {
  correlativoReservado,
  encolarCambios,
  guardarCopiaClave,
  leerCopia,
  offlineActivo,
  prepararPendientes,
  reservarCorrelativos,
  superponerPendientes,
} from "./offline/storageOffline";
import {
  COMPROBANTES,
  EJEMPLO_NUMERO,
  NUM_COMPROBANTE,
  PORC_RETENCION_RHE,
  TOPE_DJ_MOVILIDAD_DIA,
  TOPE_RETENCION_RHE,
  numeroAutomatico,
  numeroSinComprobante,
  retencionRHE,
  esProveedorVarios,
  PROVEEDOR_VARIOS,
  RUC_VARIOS,
  PROVEEDOR_VARIOS_ID,
  errorDocProveedor,
  proveedorVarios,
} from "./comprobantes";

export const KEYS = {
  REQS_PENDIENTES: "reqs_almacen_pendientes",
  REQS_PROCESADOS: "reqs_procesados_compras",
  COTIZACIONES: "cotizaciones",
  /** Listas de pedido por proveedor: REQ de Almacén unificados por proveedor (lib/listasProveedor.ts). */
  LISTAS_PROVEEDOR: "listas_proveedor",
  ORDENES: "ordenes_compra",
  ORDENES_SERVICIO: "ordenes_servicio",
  FACTURAS: "facturas",
  GUIAS: "guias",
  CONTADORES: "erp_contadores",
  OBSERVACIONES: "observaciones_gerencia",
  TRABAJADORES: "CV_TRABAJADORES_V2",
  PROVEEDORES: "proveedores",
  COMPRAS: "compras_directas",
  STOCK: "almacen_stock",
  ASISTENCIA: "planilla_asistencia",
  CLIENTES: "ventas_clientes",
  CLASIF_CLIENTES: "ventas_clasif_clientes",
  COND_PAGO: "ventas_condiciones_pago",
  NOTAS_PEDIDO: "ventas_notas_pedido",
  COTIZACIONES_SEC: "ventas_cotizaciones_sec",
  MANTENIMIENTOS_SEC: "ventas_mantenimientos_sec",
  /** Servicio técnico de Comercial Arequipa (beta, Williams 2026-12-16): mantenimiento, garantía y post venta. */
  SERVICIOS_TEC: "ventas_servicios_tecnicos",
  COMPROBANTES: "ventas_comprobantes",
  GUIAS_REMISION: "ventas_guias_remision",
  COBROS: "ventas_cobros",
  ASIENTOS: "ventas_asientos",
  DESPACHOS: "almacen_despachos",
  /** REQ de Secocha dirigidos al Almacén de Arequipa (Williams 2026-11-22): almacen tipo req_secocha. */
  REQS_SECOCHA_AQP: "almacen_reqs_secocha",
  /** REQ de Arequipa al Almacén de Secocha (Williams 2026-12-17): almacen tipo req_aqp_secocha, sede Secocha. */
  REQS_AQP_SECOCHA: "almacen_reqs_aqp_secocha",
  // Planilla (nuevas)
  LIQUIDACIONES: "planilla_liquidaciones",
  CONTRATISTAS: "planilla_contratistas",
  HUELLAS_ALIAS: "planilla_huellas_alias",
  BOLETAS: "planilla_boletas",
  LISTAS_SEMANA: "planilla_listas_semana", // lista manual de quién se paga cada semana
  EQUIPOS: "almacen_equipos_terminados",
  PRODUCCION: "almacen_ordenes_produccion",
  MOVIMIENTOS: "almacen_movimientos",
  KARDEX: "almacen_kardex",
  VALES_PRODUCCION: "almacen_vales_produccion",
  // Contable (tabla contable)
  CONTABLE_ASIENTOS: "contable_asientos",
  CONTABLE_PLAN: "contable_plan_cuentas",
  CONTABLE_CIERRES: "contable_cierres",
  MOV_CAJA: "contable_mov_caja", // movimientos manuales de caja (Estados de cuenta)
  ACTIVOS: "contable_activos", // registro de activos de la empresa (lib/activos.ts)
  CONTABLE_DATOS_EEFF: "contable_datos_eeff", // datos de apertura y ajustes de los estados financieros (lib/estadosFinancieros.ts)
  // Sucursal Beta (tabla sucursal, ver supabase/migrations/20261022_sucursal_beta.sql y lib/sucursal.ts)
  SUC_SUCURSALES: "sucursal_sucursales",
  SUC_VENTAS: "sucursal_ventas",
  SUC_TRASLADOS: "sucursal_traslados",
  SUC_DERIVACIONES: "sucursal_derivaciones",
  SUC_REQS: "sucursal_reqs",
  SUC_CAJA: "sucursal_caja",
  SUC_CIERRES: "sucursal_cierres",
  SUC_STOCK: "sucursal_stock",
  SUC_CLIENTES: "sucursal_clientes",
} as const;

export type StoreKey = (typeof KEYS)[keyof typeof KEYS];

const EVENTO = "erp:update";

export const IGV = 0.18;

/**
 * Precios con IGV incluido (Williams 2026-11-14): en todo el ERP el precio se ingresa CON IGV. Los documentos nuevos
 * llevan `preciosConIgv: true` y sus líneas guardan el precio con IGV; los anteriores (sin la marca) guardaron el
 * valor sin IGV y se siguen calculando igual, para no alterar históricos.
 *
 * Desglose de un total con IGV: base imponible = total / 1.18, IGV = total − base (siempre cuadra al céntimo).
 * `afecto = false` (recibo, DJ, ticket, sin comprobante, boleta inafecta): no hay desglose, todo es base.
 */
export function desglosarIgv(totalConIgv: number, afecto = true): { subtotal: number; igv: number; total: number } {
  const total = Math.round((Number(totalConIgv) || 0) * 100) / 100;
  if (!afecto) return { subtotal: total, igv: 0, total };
  const subtotal = Math.round((total / (1 + IGV)) * 100) / 100;
  return { subtotal, igv: Math.round((total - subtotal) * 100) / 100, total };
}

/**
 * Totales de líneas (cantidad × precio). `preciosConIgv`: los precios ya incluyen IGV (se desglosa); si no (documentos
 * anteriores), son valores sin IGV y se suma el 18 %. `afecto = false`: sin IGV.
 */
export function totalesLineas(
  items: { cantidad: number; precioUnit: number }[],
  afecto: boolean,
  preciosConIgv: boolean
): { subtotal: number; igv: number; total: number } {
  const suma = Math.round(items.reduce((a, i) => a + (Number(i.cantidad) || 0) * (Number(i.precioUnit) || 0), 0) * 100) / 100;
  if (!afecto || preciosConIgv) return desglosarIgv(suma, afecto);
  const igv = Math.round(suma * IGV * 100) / 100;
  return { subtotal: suma, igv, total: Math.round((suma + igv) * 100) / 100 };
}

/** Valor sin IGV de un precio con IGV (sin redondear: para costos de almacén y líneas de OC/OS). */
export const sinIgv = (precioConIgv: number): number => (Number(precioConIgv) || 0) / (1 + IGV);

/**
 * Costo de almacén de una línea: sin IGV cuando hay crédito fiscal (factura / OC afecta con precios con IGV incluido:
 * se divide entre 1.18, a 4 decimales); si no, el precio tal cual.
 */
const costoAlmacen = (precio: number, quitarIgv: boolean): number => (quitarIgv ? Math.round(sinIgv(precio) * 10000) / 10000 : precio);

/** Líneas de OC con su costo de almacén (sin IGV). */
const itemsCostoOC = <T extends { precioUnit: number }>(oc: Pick<OrdenCompra, "preciosConIgv" | "igv">, items: T[]): T[] =>
  items.map((i) => ({ ...i, precioUnit: costoAlmacen(i.precioUnit, oc.preciosConIgv === true && oc.igv > 0) }));

/** Líneas de la compra con su costo de almacén: la factura con IGV incluido ingresa sin IGV; la boleta, con IGV (sin crédito fiscal). */
const itemsCostoCompra = (c: Pick<Compra, "tipoComprobante" | "preciosConIgv" | "items">): ItemCompra[] =>
  c.items.map((i) => ({ ...i, precioUnit: costoAlmacen(i.precioUnit, c.tipoComprobante === "FACTURA" && c.preciosConIgv === true) }));
/** Tope para compras con Declaración Jurada (sin comprobante). Ajustable. */
export const TOPE_DJ = 700;

// ---------------------------------------------------------------------
// Utilidades base
// ---------------------------------------------------------------------

export const r2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

export const uid = (): string =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/** Fecha de hoy (YYYY-MM-DD) en Perú (America/Lima), aunque la PC tenga otra zona horaria. */
export const hoy = (): string => {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  } catch {
    const d = new Date();
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  }
};

/** Fecha (YYYY-MM-DD) en Perú de un timestamp (ej. fecha_cierre de la planilla). Inválido -> null. */
export function fechaLocal(ts: string | null | undefined): string | null {
  const f = new Date(String(ts ?? ""));
  if (!ts || isNaN(f.getTime())) return null;
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" }).format(f);
  } catch {
    return f.toISOString().slice(0, 10);
  }
}

/**
 * Fecha (YYYY-MM-DD) + d días, sin romper nunca: acepta "YYYY-MM-DD", "DD/MM/YYYY", ISO con hora o Date.
 * Fecha vacía / inválida -> se usa hoy. Días no numéricos (undefined, NaN) -> 0.
 */
export function sumarDias(fecha: string | Date | null | undefined, d: number | null | undefined): string {
  const base = aFechaSegura(fecha);
  const dias = Number.isFinite(Number(d)) ? Math.trunc(Number(d)) : 0;
  const f = new Date(`${base}T12:00:00`);
  f.setDate(f.getDate() + dias);
  return isNaN(f.getTime()) ? hoy() : f.toISOString().slice(0, 10);
}

/** Normaliza a YYYY-MM-DD (vacío o inválido -> hoy). */
export function aFechaSegura(fecha: string | Date | null | undefined): string {
  if (fecha instanceof Date) return isNaN(fecha.getTime()) ? hoy() : fecha.toISOString().slice(0, 10);
  const t = String(fecha ?? "").trim();
  if (!t) return hoy();
  let y: number, m: number, dd: number;
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t);
  const pe = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t);
  if (iso) [y, m, dd] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else if (pe) [y, m, dd] = [Number(pe[3]), Number(pe[2]), Number(pe[1])];
  else return hoy();
  const f = new Date(Date.UTC(y, m - 1, dd, 12));
  // 31/09 o 30/02 no existen: Date los "corre" de mes, se rechazan
  if (isNaN(f.getTime()) || f.getUTCFullYear() !== y || f.getUTCMonth() !== m - 1 || f.getUTCDate() !== dd) return hoy();
  return f.toISOString().slice(0, 10);
}

export const soles = (n: number): string =>
  `S/ ${n.toLocaleString("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const fechaPE = (iso: string): string => {
  if (!iso) return "-";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
};

/** "DD/MM/YYYY" -> "YYYY-MM-DD", o "" si la fecha no existe (ej. 31/02/2026). */
export const parseFechaPE = (txt: string): string => {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(txt.trim());
  if (!m) return "";
  const [, d, mo, y] = m;
  const f = new Date(Number(y), Number(mo) - 1, Number(d));
  if (f.getFullYear() !== Number(y) || f.getMonth() !== Number(mo) - 1 || f.getDate() !== Number(d)) return "";
  return `${y}-${mo}-${d}`;
};

export class ErpError extends Error {}

// ---------------------------------------------------------------------
// Persistencia en Supabase + Realtime
//
// La lógica de negocio sigue siendo síncrona: lee de una caché en memoria
// (cargada al iniciar sesión) y, al escribir, se envían a Supabase solo las
// filas que cambiaron (upsert / delete). Realtime aplica en la caché lo que
// hacen las otras PCs y refresca la pantalla al instante.
// ---------------------------------------------------------------------

type TablaDoc = "compras" | "almacen" | "planilla" | "ventas" | "contable" | "sucursal";
type Destino =
  | { tabla: TablaDoc; tipo: string; forma: "lista" | "objeto" }
  | { tabla: "observaciones"; forma: "observaciones" }
  | { tabla: "condiciones_pago"; forma: "condiciones" }; // tabla con columnas propias

const DESTINOS: Record<StoreKey, Destino> = {
  [KEYS.REQS_PENDIENTES]: { tabla: "compras", tipo: "req_pendiente", forma: "lista" },
  [KEYS.REQS_PROCESADOS]: { tabla: "compras", tipo: "req_procesado", forma: "lista" },
  [KEYS.COTIZACIONES]: { tabla: "compras", tipo: "cotizacion", forma: "lista" },
  [KEYS.LISTAS_PROVEEDOR]: { tabla: "compras", tipo: "lista_proveedor", forma: "lista" },
  [KEYS.ORDENES]: { tabla: "compras", tipo: "orden", forma: "lista" },
  [KEYS.ORDENES_SERVICIO]: { tabla: "compras", tipo: "orden_servicio", forma: "lista" },
  [KEYS.FACTURAS]: { tabla: "compras", tipo: "factura", forma: "lista" },
  [KEYS.GUIAS]: { tabla: "compras", tipo: "guia", forma: "lista" },
  [KEYS.PROVEEDORES]: { tabla: "compras", tipo: "proveedor", forma: "lista" },
  [KEYS.COMPRAS]: { tabla: "compras", tipo: "compra_directa", forma: "lista" },
  [KEYS.CONTADORES]: { tabla: "compras", tipo: "contador", forma: "objeto" },
  [KEYS.STOCK]: { tabla: "almacen", tipo: "stock", forma: "lista" },
  [KEYS.TRABAJADORES]: { tabla: "planilla", tipo: "trabajador", forma: "lista" },
  [KEYS.ASISTENCIA]: { tabla: "planilla", tipo: "asistencia", forma: "lista" },
  [KEYS.CLIENTES]: { tabla: "ventas", tipo: "cliente", forma: "lista" },
  [KEYS.CLASIF_CLIENTES]: { tabla: "ventas", tipo: "clasificacion_cliente", forma: "lista" },
  [KEYS.COND_PAGO]: { tabla: "condiciones_pago", forma: "condiciones" },
  [KEYS.NOTAS_PEDIDO]: { tabla: "ventas", tipo: "nota_pedido", forma: "lista" },
  [KEYS.COTIZACIONES_SEC]: { tabla: "ventas", tipo: "cotizacion_sec", forma: "lista" },
  [KEYS.MANTENIMIENTOS_SEC]: { tabla: "ventas", tipo: "mantenimiento_sec", forma: "lista" },
  [KEYS.SERVICIOS_TEC]: { tabla: "ventas", tipo: "servicio_tecnico", forma: "lista" },
  [KEYS.COMPROBANTES]: { tabla: "ventas", tipo: "comprobante", forma: "lista" },
  [KEYS.GUIAS_REMISION]: { tabla: "ventas", tipo: "guia_remision", forma: "lista" },
  [KEYS.COBROS]: { tabla: "ventas", tipo: "cobro", forma: "lista" },
  [KEYS.ASIENTOS]: { tabla: "ventas", tipo: "asiento", forma: "lista" },
  [KEYS.DESPACHOS]: { tabla: "almacen", tipo: "despacho", forma: "lista" },
  [KEYS.REQS_SECOCHA_AQP]: { tabla: "almacen", tipo: "req_secocha", forma: "lista" },
  [KEYS.REQS_AQP_SECOCHA]: { tabla: "almacen", tipo: "req_aqp_secocha", forma: "lista" },
  [KEYS.LIQUIDACIONES]: { tabla: "planilla", tipo: "liquidacion", forma: "lista" },
  [KEYS.CONTRATISTAS]: { tabla: "planilla", tipo: "contratista", forma: "lista" },
  [KEYS.HUELLAS_ALIAS]: { tabla: "planilla", tipo: "huella_alias", forma: "objeto" },
  [KEYS.BOLETAS]: { tabla: "planilla", tipo: "boleta", forma: "lista" },
  [KEYS.LISTAS_SEMANA]: { tabla: "planilla", tipo: "lista_semana", forma: "lista" },
  [KEYS.EQUIPOS]: { tabla: "almacen", tipo: "EQUIPO_TERMINADO", forma: "lista" },
  [KEYS.PRODUCCION]: { tabla: "almacen", tipo: "ORDEN_PRODUCCION", forma: "lista" },
  [KEYS.MOVIMIENTOS]: { tabla: "almacen", tipo: "MOVIMIENTO_ALMACEN", forma: "lista" },
  [KEYS.KARDEX]: { tabla: "almacen", tipo: "KARDEX", forma: "lista" },
  [KEYS.VALES_PRODUCCION]: { tabla: "almacen", tipo: "VALE_PRODUCCION", forma: "lista" },
  [KEYS.CONTABLE_ASIENTOS]: { tabla: "contable", tipo: "ASIENTO_DIARIO", forma: "lista" },
  [KEYS.CONTABLE_PLAN]: { tabla: "contable", tipo: "PLAN_CUENTAS", forma: "lista" },
  [KEYS.CONTABLE_CIERRES]: { tabla: "contable", tipo: "CIERRE_MENSUAL", forma: "lista" },
  [KEYS.MOV_CAJA]: { tabla: "contable", tipo: "MOVIMIENTO_CAJA", forma: "lista" },
  [KEYS.ACTIVOS]: { tabla: "contable", tipo: "ACTIVO_FIJO", forma: "lista" },
  [KEYS.CONTABLE_DATOS_EEFF]: { tabla: "contable", tipo: "DATOS_EEFF", forma: "lista" },
  [KEYS.OBSERVACIONES]: { tabla: "observaciones", forma: "observaciones" },
  [KEYS.SUC_SUCURSALES]: { tabla: "sucursal", tipo: "sucursal", forma: "lista" },
  [KEYS.SUC_VENTAS]: { tabla: "sucursal", tipo: "venta", forma: "lista" },
  [KEYS.SUC_TRASLADOS]: { tabla: "sucursal", tipo: "traslado", forma: "lista" },
  [KEYS.SUC_DERIVACIONES]: { tabla: "sucursal", tipo: "derivacion", forma: "lista" },
  [KEYS.SUC_REQS]: { tabla: "sucursal", tipo: "req", forma: "lista" },
  [KEYS.SUC_CAJA]: { tabla: "sucursal", tipo: "caja", forma: "lista" },
  [KEYS.SUC_CIERRES]: { tabla: "sucursal", tipo: "cierre", forma: "lista" },
  [KEYS.SUC_STOCK]: { tabla: "sucursal", tipo: "stock", forma: "lista" },
  [KEYS.SUC_CLIENTES]: { tabla: "sucursal", tipo: "cliente", forma: "lista" },
};
const TABLAS = ["compras", "almacen", "planilla", "ventas", "observaciones", "condiciones_pago", "contable"] as const;
/**
 * Fila única de las claves tipo "objeto" (contadores). Es un UUID fijo para que funcione
 * aunque la columna id de la tabla sea de tipo uuid (antes era "principal").
 */
const ID_OBJETO = "00000000-0000-0000-0000-000000000001";

type Fila = Record<string, unknown> & { id: string };
interface FilaObs {
  id: string;
  modulo: string;
  texto: string;
  usuario: string;
  fecha: string;
}

const cache = new Map<StoreKey, unknown>();
/** Última versión conocida en el servidor: clave -> (id -> JSON de la fila). */
const servidor = new Map<StoreKey, Map<string, string>>();
const pendientes = new Map<StoreKey, number>(); // escrituras en curso por clave
const sucias = new Set<StoreKey>(); // recibieron Realtime mientras se escribía: recargar al terminar
let cola: Promise<void> = Promise.resolve();
let canal: RealtimeChannel | null = null;
let canalSucursal: RealtimeChannel | null = null;
let carga: Promise<void> | null = null;
/** Claves ya descargadas del servidor (las del módulo al entrar; el resto, cuando una pantalla las pide). */
const cargadas = new Set<StoreKey>();
/** true cuando la clave ya se bajó del servidor (para no decidir con datos a medio cargar). */
export const claveCargada = (key: StoreKey): boolean => cargadas.has(key);
const cargando = new Map<StoreKey, Promise<void>>();
/** Claves que está bajando iniciarDatos: no se piden dos veces. */
const enCargaInicial = new Set<StoreKey>();

const clonar = <T,>(v: T): T => (typeof structuredClone === "function" ? structuredClone(v) : JSON.parse(JSON.stringify(v)));
const avisar = (key: StoreKey) => window.dispatchEvent(new CustomEvent(EVENTO, { detail: key }));
const avisarError = (msg: string) => window.dispatchEvent(new CustomEvent("erp:toast", { detail: { msg, tipo: "error" } }));

// ---------------------------------------------------------------------
// Vista por sede (Secocha con submódulos, 2026-11-16)
// Las tablas de datos tienen sede_id (20261023_sedes_multisede.sql). Un usuario de Secocha ya recibe solo
// lo suyo por RLS; el ERP central recibe TODO. Aquí se decide qué ve cada pantalla:
//   central  : ERP de Arequipa (Planta Principal) -> oculta las filas de las sucursales.
//   sucursal : app /secocha -> solo las filas de Secocha; lo nuevo se graba con data.sedeId = Secocha.
// Al guardar, las filas ocultas se conservan (no se borran del servidor).
// ---------------------------------------------------------------------

export type VistaSede = { modo: "central"; ajenas: string[]; /** Sede de Secocha (dueña del almacén Sucursal Secocha). */ secocha?: string } | { modo: "sucursal"; propia: string };
const TABLAS_POR_SEDE = new Set<string>(["compras", "almacen", "planilla", "ventas", "contable"]);
let vistaSede: VistaSede | null = null;

/**
 * Stock y kardex: el almacén es físico. Arequipa sigue viendo sus DOS almacenes (Taller Principal y Sucursal Secocha)
 * como siempre; Secocha ve solo el suyo. Las filas del almacén Sucursal Secocha son de la sede Secocha (sede_id).
 */
// Activos de la empresa: igual que el almacén, Arequipa ve los de las dos sedes y Secocha solo los suyos (campo sede).
const COMPARTIDAS_ALMACEN = new Set<string>([KEYS.STOCK, KEYS.KARDEX, KEYS.ACTIVOS]);
const esAlmacenSecocha = (x: unknown): boolean => /secocha/i.test(String((x as { sede?: unknown } | null)?.sede ?? ""));

/**
 * Base de proveedores y clientes (Williams 2026-11-17): UNA sola para Arequipa y Secocha. No se filtran por sede:
 * las dos sedes ven y editan los mismos registros (la base lo permite con 20261203_base_proveedores_clientes.sql;
 * sin ese SQL Secocha sigue viendo solo los suyos). Cada fila conserva la sede que la registró.
 */
const COMPARTIDAS_SEDES = new Set<string>([KEYS.PROVEEDORES, KEYS.CLIENTES, KEYS.CLASIF_CLIENTES]);

/**
 * REQ de Secocha al Almacén de Arequipa (Williams 2026-11-22): son filas de la sede Secocha, pero Arequipa (ERP central)
 * las ve para atenderlas. Secocha ve solo las suyas (RLS).
 */
const VISIBLES_EN_CENTRAL = new Set<string>([KEYS.REQS_SECOCHA_AQP, KEYS.REQS_AQP_SECOCHA]);

/**
 * Williams 2026-12-09: Secocha NO ve datos de Arequipa (stock, clientes, proveedores, trabajadores…).
 * La base compartida solo aplica al ERP central; en modo Secocha proveedores y clientes se filtran por sede.
 */
const filtraSede = (key: StoreKey): boolean => {
  const d = DESTINOS[key];
  if (!vistaSede || d.forma !== "lista" || !TABLAS_POR_SEDE.has(d.tabla)) return false;
  if (vistaSede.modo === "central" && COMPARTIDAS_SEDES.has(key)) return false;
  if (vistaSede.modo === "central" && VISIBLES_EN_CENTRAL.has(key)) return false;
  return !(vistaSede.modo === "central" && COMPARTIDAS_ALMACEN.has(key));
};
const visibleEnSede = (x: unknown): boolean => {
  const sede = (x as { sedeId?: string } | null)?.sedeId;
  if (!vistaSede) return true;
  if (vistaSede.modo === "sucursal") return sede === vistaSede.propia;
  return !sede || !vistaSede.ajenas.includes(sede);
};

/** Fija la sede de las pantallas (la llama lib/sedes al cargar las sedes) y refresca las listas abiertas. */
export function fijarVistaSede(v: VistaSede | null): void {
  vistaSede = v;
  if (typeof window === "undefined") return;
  (Object.keys(DESTINOS) as StoreKey[]).filter((k) => cache.has(k) && DESTINOS[k].forma === "lista" && TABLAS_POR_SEDE.has(DESTINOS[k].tabla)).forEach(avisar);
  window.dispatchEvent(new Event("erp:vista-sede"));
}
export const getVistaSede = (): VistaSede | null => vistaSede;
/** Las pantallas trabajan para una sucursal (Secocha): numeración y series propias. */
export const enSucursal = (): boolean => vistaSede?.modo === "sucursal";

/** Serie de comprobante de la sede: Secocha (local SUNAT 0006) emite F005 / B005 (y FC05, BC05, FD05, BD05, T005). Arequipa usa 006. */
export function serieSede<S extends string>(serie: S): S {
  if (!enSucursal()) return serie;
  const m = serie.match(/^([A-Z]{1,2})(\d)(\d)(\d)$|^([A-Z]{2})(\d{2})$/);
  if (!m) return serie;
  const suf = sufijoSerieSucursal();
  if (m[1]) return `${m[1]}${m[2]}${m[3]}${suf}` as S; // F006 -> F005 (Secocha) / F008 (Abancay), T006 -> T005
  return `${m[5]}${suf}` as S; // FC06 -> FC05, BD06 -> BD05
}

/** Número formateado de la sucursal: NP-0001 -> NP-SEC-0001, F006-0001 -> F005-0001, REQ-ALM-001 -> REQ-SEC-001. */
function marcarSede(texto: string): string {
  if (!enSucursal()) return texto;
  const f = texto.match(/^([A-Z]{1,2}\d{3}|[A-Z]{2}\d{2})-(.*)$/);
  if (f) return `${serieSede(f[1])}-${f[2]}`;
  return texto.replace(/^([A-Z]+)-(?:ALM-)?/, `$1-${getSucursalActual().codigo.toUpperCase()}-`);
}

/** Fila de public.condiciones_pago <-> CondicionPago. */
// Acepta tablas creadas a mano: nombre/descripcion, tipo en minúsculas, dias/dias_credito, activo/estado...
function condicionDeFila(f: Fila): CondicionPago {
  const texto = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
  const nombre = texto(f.nombre ?? f.name ?? f.descripcion ?? f.condicion) || texto(f.codigo) || String(f.id);
  const dias = Math.max(0, Math.round(Number(f.dias ?? f.dias_credito ?? f.plazo ?? f.plazo_dias) || 0));
  const tipoTxt = texto(f.tipo).toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const tipo: CondicionPago["tipo"] =
    tipoTxt.startsWith("CRED") || (!tipoTxt && /cr[eé]dito/i.test(nombre)) || (!tipoTxt && dias > 0)
      ? "CREDITO"
      : tipoTxt.startsWith("PERSONAL") || (!tipoTxt && /personaliz/i.test(nombre))
        ? "PERSONALIZADO"
        : "CONTADO";
  const activo = f.activo === undefined || f.activo === null ? !/^(INACTIV|ANULAD|0|FALSE)/i.test(texto(f.estado)) : f.activo !== false && f.activo !== "false";
  return {
    id: String(f.id),
    codigo: texto(f.codigo) || nombre.toUpperCase().replace(/[^A-Z0-9]+/g, "").slice(0, 20),
    nombre,
    tipo,
    ...(f.medio ? { medio: String(f.medio) } : {}),
    // Crédito sin días en la tabla: se toman del nombre ("Crédito 30 días")
    dias: tipo === "CREDITO" && dias === 0 ? Number(/(\d+)\s*d/i.exec(nombre)?.[1] ?? 0) : dias,
    porcentajeInicial: Number(f.porcentaje_inicial) || 0,
    contraentrega: f.contraentrega === true,
    activo,
    orden: Number(f.orden ?? 100),
  };
}

/**
 * Carga las condiciones de pago directo de Supabase (no espera al inicio de sesión) y las deja en la caché
 * que usan la nota de pedido, los comprobantes y los clientes.
 */
export async function cargarCondicionesPago(): Promise<{ total: number; error?: string }> {
  const { data, error } = await createClient().from("condiciones_pago").select("*").order("nombre");
  if (error) {
    const falta = error.code === "42P01" || error.code === "PGRST205";
    return { total: 0, error: falta ? "No existe la tabla condiciones_pago en Supabase: ejecute supabase/condiciones_pago.sql." : `condiciones_pago: ${error.message} (${error.code ?? "?"})` };
  }
  if (pendientes.get(KEYS.COND_PAGO)) return { total: (leer<CondicionPago[]>(KEYS.COND_PAGO, [])).length }; // no pisar un guardado en curso
  fijarDesdeServidor(KEYS.COND_PAGO, (data ?? []) as Fila[]);
  return { total: data?.length ?? 0 };
}
const filaDeCondicion = (c: CondicionPago): Fila => ({
  id: c.id,
  codigo: c.codigo,
  nombre: c.nombre,
  tipo: c.tipo,
  medio: c.medio ?? null,
  dias: c.dias,
  porcentaje_inicial: c.porcentajeInicial,
  contraentrega: c.contraentrega,
  activo: c.activo,
  orden: c.orden ?? 100,
});

/** Valor de la app -> filas de la tabla. */
function aFilas(key: StoreKey, valor: unknown): Fila[] {
  const d = DESTINOS[key];
  if (d.forma === "condiciones") return ((valor ?? []) as CondicionPago[]).map(filaDeCondicion);
  if (d.forma === "observaciones") {
    return Object.entries((valor ?? {}) as Record<string, Omit<FilaObs, "modulo">[]>).flatMap(([modulo, lista]) =>
      lista.map((o) => ({ id: o.id, modulo, texto: o.texto, usuario: o.usuario, fecha: o.fecha }))
    );
  }
  if (d.forma === "objeto") return [{ tipo: d.tipo, id: ID_OBJETO, data: valor ?? {} }];
  return ((valor ?? []) as { id: string }[]).map((item) => ({ tipo: d.tipo, id: String(item.id), data: item }));
}

/** Filas de la tabla (más nuevas primero) -> valor de la app. */
function deFilas(key: StoreKey, filas: Fila[]): unknown {
  const d = DESTINOS[key];
  if (d.forma === "condiciones")
    // Por nombre ("Crédito 7 días" antes que "Crédito 15 días")
    return filas.map(condicionDeFila).sort((a, b) => a.nombre.localeCompare(b.nombre, "es", { numeric: true, sensitivity: "base" }));
  if (d.forma === "observaciones") {
    const r: Record<string, Omit<FilaObs, "modulo">[]> = {};
    [...(filas as unknown as FilaObs[])]
      .sort((a, b) => b.fecha.localeCompare(a.fecha))
      .forEach(({ modulo, ...o }) => (r[modulo] ??= []).push(o));
    return r;
  }
  if (d.forma === "objeto") {
    // Si quedara también la fila antigua ("principal"), se toma el número más alto de cada serie
    const r: Record<string, unknown> = {};
    filas.forEach((f) =>
      Object.entries((f.data ?? {}) as Record<string, unknown>).forEach(([k, v]) => {
        r[k] = typeof v === "number" && typeof r[k] === "number" ? Math.max(v, r[k] as number) : r[k] ?? v;
      })
    );
    return r;
  }
  // Filas creadas a mano en Supabase pueden no traer "id" dentro de data: se toma el de la columna id
  return filas.map((f) => {
    const dato = (f.data ?? {}) as Record<string, unknown>;
    return dato.id ? dato : { ...dato, id: String(f.id) };
  });
}

/** Claves ordenadas: jsonb no conserva el orden original y no debe contar como cambio. */
const ordenar = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(ordenar)
    : v && typeof v === "object"
      ? Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, ordenar((v as Record<string, unknown>)[k])]))
      : v;
const firma = (f: Fila) => JSON.stringify(ordenar(f));

function claveDeFila(tabla: string, tipo: unknown): StoreKey | undefined {
  return (Object.keys(DESTINOS) as StoreKey[]).find((k) => {
    const d = DESTINOS[k];
    return d.tabla === tabla && (d.forma === "observaciones" || d.forma === "condiciones" || d.tipo === tipo);
  });
}

const COLUMNAS_SERVIDOR = ["created_at", "updated_at", "updated_by", "created_by"];

function fijarDesdeServidor(key: StoreKey, filas: Fila[]): void {
  const limpias = filas.map((f) => {
    const r = Object.fromEntries(Object.entries(f).filter(([k]) => !COLUMNAS_SERVIDOR.includes(k))) as Fila;
    // timestamptz vuelve como "+00:00": se deja en el mismo formato ISO que genera la app
    if (typeof r.fecha === "string" && DESTINOS[key].forma === "observaciones") r.fecha = new Date(r.fecha).toISOString();
    return r;
  });
  // App Windows / Android: copia local para abrir sin señal
  guardarCopiaClave(key, () => limpias);
  // Cambios hechos sin señal que aún no suben: siguen en pantalla
  const conLocales = offlineActivo() ? superponerPendientes(key, limpias) : limpias;
  cache.set(key, deFilas(key, conLocales));
  servidor.set(key, new Map(aFilas(key, cache.get(key)).map((f) => [f.id, firma(f)])));
  cargadas.add(key);
  avisar(key);
}

/** Descarga una clave; sin señal (solo en las apps) usa la copia local del equipo. */
async function descargarOCopia(key: StoreKey): Promise<Fila[]> {
  try {
    return await descargar(key);
  } catch (e) {
    if (!offlineActivo() || !esErrorDeRed(e)) throw e;
    const copia = await leerCopia(key);
    if (!copia) throw e;
    modoSinSenal = true;
    return copia as Fila[];
  }
}

/** true si los datos en pantalla salen de la copia local (se recargan al volver la señal). */
let modoSinSenal = false;
export const estaSinSenal = (): boolean => modoSinSenal;

/**
 * App Windows / Android: tras subir la cola, vuelve a leer del servidor las claves en uso y reserva
 * números para emitir sin señal. La llama useSync() (hooks/useSync.ts).
 */
export async function trasSincronizar(claves: string[] = []): Promise<void> {
  const todas = modoSinSenal ? Array.from(cargadas) : (claves.filter((k) => cargadas.has(k as StoreKey)) as StoreKey[]);
  modoSinSenal = false;
  await Promise.all(todas.map((k) => recargar(k)));
  await reservarCorrelativos(async (serie) => {
    const { data, error } = await createClient().rpc("siguiente_numero", { serie });
    if (error) throw error;
    return Number(data);
  });
}

/** Descarga todas las filas de una clave (paginado: PostgREST devuelve máx. 1000 por consulta). */
async function descargar(key: StoreKey): Promise<Fila[]> {
  const d = DESTINOS[key];
  const sb = createClient();
  const filas: Fila[] = [];
  // Tablas de documentos: solo id, tipo y data (lo único que lee deFilas); observaciones y condiciones usan sus columnas
  const columnas: string = d.forma === "lista" || d.forma === "objeto" ? "id,tipo,data" : "*";
  for (let desde = 0; ; desde += 1000) {
    let q = sb.from(d.tabla).select(columnas);
    q =
      d.forma === "observaciones"
        ? q.order("fecha", { ascending: false })
        : d.forma === "condiciones"
          ? q.order("nombre")
          : q.eq("tipo", d.tipo).order("created_at", { ascending: false });
    const { data, error } = await q.range(desde, desde + 999);
    if (error) throw error;
    filas.push(...((data ?? []) as unknown as Fila[]));
    if (!data || data.length < 1000) return filas;
  }
}

/** Vuelve a leer del servidor (tras una operación hecha en Supabase, ej. retiro para producción). */
export const recargarDatos = (...keys: StoreKey[]) => Promise.all(keys.map((k) => recargar(k)));

/** Vuelve a leer todas las claves que esta pantalla usa (p. ej. tras resolver un conflicto). */
export const recargarTodo = () => Promise.all(Array.from(cargadas).map((k) => recargar(k)));

async function recargar(key: StoreKey): Promise<void> {
  try {
    fijarDesdeServidor(key, await descargar(key));
  } catch (e) {
    avisarError(`No se pudo actualizar desde el servidor: ${(e as Error).message}`);
  }
}

/** Aplica un cambio de Realtime (de otra PC o el eco de uno propio). */
async function aplicarCambio(tabla: string, p: RealtimePostgresChangesPayload<Fila>): Promise<void> {
  const nuevo = p.new as Partial<Fila>;
  const viejo = p.old as Partial<Fila>;
  const id = String(nuevo?.id ?? viejo?.id ?? "");
  let key = claveDeFila(tabla, nuevo?.tipo ?? viejo?.tipo);
  // DELETE solo trae la llave primaria: se busca la clave que tenía ese id
  if (!key && p.eventType === "DELETE" && id)
    key = (Object.keys(DESTINOS) as StoreKey[]).find((k) => DESTINOS[k].tabla === tabla && servidor.get(k)?.has(id));
  if (!key || !cargadas.has(key)) return; // clave que esta PC no usa: se leerá fresca si la pide
  if ((pendientes.get(key) ?? 0) > 0) {
    sucias.add(key); // hay escrituras propias en curso: se recarga al terminar
    return;
  }
  // Se aplica solo la fila que cambió; si no se puede (forma no lista, mensaje recortado), se relee la clave
  if (!aplicarFila(key, p, id)) await recargar(key);
}

/** INSERT / UPDATE / DELETE de una fila en una clave tipo lista. Devuelve false si hay que recargar la clave. */
function aplicarFila(key: StoreKey, p: RealtimePostgresChangesPayload<Fila>, id: string): boolean {
  if (DESTINOS[key].forma !== "lista" || !id) return false;
  if ((p as { errors?: unknown }).errors) return false; // Realtime recortó el mensaje (fila muy grande)
  const lista = (cache.get(key) ?? []) as { id: string }[];
  const srv = new Map(servidor.get(key) ?? []);
  if (p.eventType === "DELETE") {
    cache.set(key, lista.filter((x) => String(x.id) !== id));
    srv.delete(id);
  } else {
    const nuevo = p.new as Partial<Fila>;
    if (!nuevo || nuevo.data === undefined) return false;
    const fila = Object.fromEntries(Object.entries(nuevo).filter(([k]) => !COLUMNAS_SERVIDOR.includes(k))) as Fila;
    const [item] = deFilas(key, [fila]) as { id: string }[];
    const i = lista.findIndex((x) => String(x.id) === String(item.id));
    // Nuevo: arriba (las listas van de más nuevo a más antiguo); modificado: en su lugar
    cache.set(key, i >= 0 ? lista.map((x, j) => (j === i ? item : x)) : [item, ...lista]);
    srv.set(String(item.id), firma(aFilas(key, [item])[0]));
  }
  servidor.set(key, srv);
  avisar(key);
  return true;
}

/** Descarga una clave que no se bajó al entrar (la pide una pantalla de otro módulo). */
export function cargarClave(key: StoreKey): Promise<void> {
  if (cargadas.has(key) || !carga) return Promise.resolve();
  if (enCargaInicial.has(key)) return carga.catch(() => undefined);
  let p = cargando.get(key);
  if (!p) {
    p = descargarOCopia(key)
      .catch((e) => {
        if (TABLAS_OPCIONALES.includes(DESTINOS[key].tabla) && esTablaFaltante(e)) return [] as Fila[];
        throw e;
      })
      .then((filas) => {
        if (!cargadas.has(key) && !(pendientes.get(key) ?? 0)) fijarDesdeServidor(key, filas);
      })
      .catch((e) => {
        avisarError(`No se pudieron cargar los datos: ${(e as Error).message}`);
      })
      .finally(() => {
        cargando.delete(key);
      });
    cargando.set(key, p);
  }
  return p;
}

/** Tablas de módulos nuevos: si aún no existen en Supabase, su módulo queda vacío en vez de bloquear todo. */
const TABLAS_OPCIONALES: string[] = ["ventas", "condiciones_pago", "contable", "sucursal"];

/** Tablas opcionales que no existen en Supabase (p. ej. contable antes de correr contable_tables.sql). */
const tablasFaltantes = new Set<string>();
export const tablaDisponible = (tabla: string): boolean => !tablasFaltantes.has(tabla);

const esTablaFaltante = (e: unknown): boolean => {
  const err = e as { code?: string; message?: string };
  return err?.code === "42P01" || err?.code === "PGRST205" || /does not exist|schema cache/i.test(err?.message ?? "");
};

/**
 * Carga los datos de los módulos del usuario (perfiles.modulos, ver lib/storage.por-modulo.ts) y se suscribe
 * a Realtime. Las demás claves se descargan cuando una pantalla las pide (cargarClave).
 */
export function iniciarDatos(modulos: string[] = getSesion()?.modulos ?? ["*"]): Promise<void> {
  carga ??= (async () => {
    const claves = clavesDeModulos(modulos, Object.keys(DESTINOS) as StoreKey[]);
    await prepararPendientes();
    console.time("iniciarDatos");
    claves.forEach((k) => enCargaInicial.add(k));
    // Una tabla opcional que aún no existe (ej. ventas antes de correr fix_ventas.sql) no bloquea el resto del ERP
    const faltantes = new Set<string>();
    const resultados = await Promise.all(
      claves.map((k) =>
        descargarOCopia(k)
          .catch((e) => {
            const tabla = DESTINOS[k].tabla;
            if (TABLAS_OPCIONALES.includes(tabla) && esTablaFaltante(e)) {
              faltantes.add(tabla);
              return [] as Fila[];
            }
            throw e;
          })
          .then((f) => [k, f] as const)
      )
    );
    resultados.forEach(([k, f]) => fijarDesdeServidor(k, f));
    enCargaInicial.clear();
    console.timeEnd("iniciarDatos");
    console.info(`iniciarDatos: ${claves.length} de ${Object.keys(DESTINOS).length} claves, ${resultados.reduce((n, [, f]) => n + f.length, 0)} filas`);
    tablasFaltantes.clear();
    faltantes.forEach((t) => tablasFaltantes.add(t));
    if (faltantes.has("contable") && getSesion()?.modulos.some((m) => m === "*" || m === "/dashboard/contable"))
      avisarError("Falta la tabla contable en Supabase: ejecute supabase/contable_tables.sql. El resto del ERP funciona normal.");
    if (faltantes.has("ventas")) avisarError("Falta la tabla de Ventas en Supabase: ejecute supabase/fix_ventas.sql. El resto del ERP funciona normal.");
    if (faltantes.has("condiciones_pago"))
      avisarError("Falta la tabla condiciones_pago en Supabase: ejecute supabase/condiciones_pago.sql. El resto del ERP funciona normal.");

    const sb = createClient();
    let primera = true;
    canal = TABLAS.filter((t) => !faltantes.has(t)).reduce(
      (c, tabla) => c.on("postgres_changes", { event: "*", schema: "public", table: tabla }, (p) => void aplicarCambio(tabla, p as RealtimePostgresChangesPayload<Fila>)),
      sb.channel("erp_changes")
    ).subscribe((estado) => {
      if (estado !== "SUBSCRIBED") return;
      // Al reconectar se recargan las claves en uso por si se perdieron cambios sin conexión
      if (!primera) cargadas.forEach((k) => void recargar(k));
      primera = false;
    });
    // Sucursal Beta en su propio canal: si la tabla aún no existe en Supabase, no corta el Realtime del resto
    if (!faltantes.has("sucursal"))
      canalSucursal = sb
        .channel("erp-sucursal")
        .on("postgres_changes", { event: "*", schema: "public", table: "sucursal" }, (p) => void aplicarCambio("sucursal", p as RealtimePostgresChangesPayload<Fila>))
        .subscribe();
  })().catch((e) => {
    carga = null;
    const err = e as { code?: string; message?: string };
    if (esTablaFaltante(err)) throw new ErpError("Faltan las tablas en Supabase: ejecute supabase_tables.sql en el SQL Editor.");
    throw new ErpError(`No se pudo conectar con Supabase: ${err.message ?? e}`);
  });
  return carga;
}

/** Al cerrar sesión: corta Realtime y vacía la caché. */
export async function detenerDatos(): Promise<void> {
  if (canal) await createClient().removeChannel(canal);
  if (canalSucursal) await createClient().removeChannel(canalSucursal);
  canal = null;
  canalSucursal = null;
  carga = null;
  cache.clear();
  servidor.clear();
  sucias.clear();
  cargadas.clear();
  cargando.clear();
  enCargaInicial.clear();
}

/** Hook del layout: carga los datos cuando hay sesión. */
export function useDatos(activo: boolean): { listo: boolean; error: string } {
  const [estado, setEstado] = useState({ listo: false, error: "" });
  const [intento, setIntento] = useState(0);
  useEffect(() => {
    if (!activo) return;
    let vivo = true;
    setEstado({ listo: false, error: "" });
    iniciarDatos()
      .then(() => vivo && setEstado({ listo: true, error: "" }))
      .catch((e) => vivo && setEstado({ listo: false, error: (e as Error).message }));
    return () => {
      vivo = false;
    };
  }, [activo, intento]);
  useEffect(() => {
    const reintentar = () => setIntento((n) => n + 1);
    window.addEventListener("erp:reintentar", reintentar);
    return () => window.removeEventListener("erp:reintentar", reintentar);
  }, []);
  return estado;
}

export function leer<T>(key: StoreKey, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  if (!cargadas.has(key)) void cargarClave(key); // de otro módulo: se baja ahora y la pantalla se refresca
  if (!cache.has(key)) return fallback;
  const v = cache.get(key);
  if (filtraSede(key) && Array.isArray(v)) return clonar(v.filter(visibleEnSede)) as T;
  return clonar(v as T);
}

/**
 * Guarda en la caché (la pantalla se actualiza al instante) y envía a Supabase
 * solo las filas nuevas, modificadas o eliminadas.
 */
export function escribir<T>(key: StoreKey, value: T): void {
  if (typeof window === "undefined") return;
  // DÍAS / TARD.: nunca se escriben directo (la base también lo rechaza con RLS)
  if (key === KEYS.ASISTENCIA) throw new ErpError(MSG_ASISTENCIA_BLOQUEADA);
  const d = DESTINOS[key];
  // Clave aún no descargada: un objeto (contadores, alias) se pisaría entero; una lista solo agrega/actualiza
  // (no borra nada del servidor) y se relee al terminar de guardar.
  const sinCargar = !cargadas.has(key);
  if (sinCargar && d.forma !== "lista") {
    void cargarClave(key);
    throw new ErpError("Cargando datos del servidor. Intente de nuevo en unos segundos.");
  }
  if (filtraSede(key) && Array.isArray(value)) {
    // Lo nuevo de la sucursal lleva su sede; las filas de otras sedes (ocultas en pantalla) se conservan
    const propia = vistaSede!.modo === "sucursal" ? vistaSede!.propia : "";
    const visibles = (value as { sedeId?: string }[])
      .map((x) => (propia && x && !x.sedeId ? { ...x, sedeId: propia } : x))
      // Secocha solo tiene su almacén: el stock y el kardex que mueve son del almacén Sucursal Secocha
      .map((x) => (propia && x && COMPARTIDAS_ALMACEN.has(key) && !esAlmacenSecocha(x) ? { ...x, sede: "Sucursal Secocha" } : x));
    const ids = new Set(visibles.map((x) => String((x as { id?: unknown }).id)));
    const ocultas = ((cache.get(key) ?? []) as { id: string }[]).filter((x) => !visibleEnSede(x) && !ids.has(String(x.id)));
    value = [...visibles, ...ocultas] as T;
  }
  if (vistaSede?.modo === "central" && vistaSede.secocha && COMPARTIDAS_ALMACEN.has(key) && Array.isArray(value)) {
    // Arequipa mueve stock al almacén Sucursal Secocha (traslado): esa fila es de la sede Secocha
    const sec = vistaSede.secocha;
    value = (value as { sedeId?: string }[]).map((x) => (x && !x.sedeId && esAlmacenSecocha(x) ? { ...x, sedeId: sec } : x)) as T;
  }
  const filas = aFilas(key, value);
  const antes = servidor.get(key) ?? new Map<string, string>();
  const cambios = filas.filter((f) => antes.get(f.id) !== firma(f));
  const ids = new Set(filas.map((f) => f.id));
  const borrados = Array.from(antes.keys()).filter((id) => !ids.has(id));

  cache.set(key, clonar(value));
  servidor.set(key, new Map(filas.map((f) => [f.id, firma(f)])));
  avisar(key);
  if (cambios.length === 0 && borrados.length === 0) return;

  // App Windows / Android: copia local al día y, sin señal, el cambio va a la cola (sync_status = 'pending')
  const enCola = () => {
    // Base de cada fila = última versión conocida (la del servidor, o la del cambio anterior aún en cola):
    // al subir en orden, si el servidor ya no coincide es que otro equipo la cambió -> conflicto
    const tipo = d.forma === "lista" || d.forma === "objeto" ? d.tipo : undefined;
    return encolarCambios(key, d.tabla, cambios, borrados.map((id) => ({ id, tipo })), (id) => antes.get(id) ?? null);
  };
  if (offlineActivo()) {
    guardarCopiaClave(key, () => aFilas(key, cache.get(key)));
    if (!enLinea()) {
      cola = cola.then(() =>
        enCola().catch((e) => {
          avisarError(`No se pudo guardar en esta PC: ${(e as Error).message}`);
        })
      );
      return;
    }
  }

  pendientes.set(key, (pendientes.get(key) ?? 0) + 1);
  if (sinCargar) sucias.add(key);
  cola = cola.then(async () => {
    const sb = createClient();
    try {
      if (cambios.length) {
        const conflicto = d.forma === "observaciones" || d.forma === "condiciones" ? "id" : "tipo,id";
        const { error } = await sb.from(d.tabla).upsert(cambios, { onConflict: conflicto });
        // 42P10: la tabla no tiene el índice único (tipo, id) -> se guarda fila por fila sin ON CONFLICT
        if (error?.code === "42P10") await guardarSinIndice(d, cambios);
        else if (error) throw error;
      }
      if (borrados.length) {
        let q = sb.from(d.tabla).delete().in("id", borrados);
        if (d.forma !== "observaciones" && d.forma !== "condiciones") q = q.eq("tipo", d.tipo);
        const { error } = await q;
        if (error) throw error;
      }
    } catch (e) {
      // Se cayó la señal a mitad de camino: el cambio queda en la cola local, no se revierte
      if (offlineActivo() && esErrorDeRed(e)) {
        await enCola().catch((e2) => avisarError(`No se pudo guardar en esta PC: ${(e2 as Error).message}`));
        return;
      }
      const err = e as { code?: string; message?: string };
      errorEscritura ??= err.message ?? String(e);
      avisarError(
        err.code === "42501"
          ? "Su usuario no tiene permiso para guardar este cambio."
          : err.code === "23505" && /almacen_stock_producto_sede/.test(err.message ?? "")
            ? "No se guardó el stock: ese producto ya tiene una fila en ese almacén (otro usuario lo registró al mismo tiempo). La pantalla se actualizó; avise a Soporte antes de repetir el registro."
            : err.code === "23505" && /_numero_unico/.test(err.message ?? "")
              ? // Williams 2026-12-11: NP / OD / OC no pueden repetir número en la misma sede (SQL 20270209_numeracion_unica)
                "No se guardó: ese número de documento ya existe. La numeración se desfasó; avise a Soporte antes de volver a intentarlo."
              : `No se guardó en el servidor: ${err.message ?? e}`
      );
      sucias.add(key); // se vuelve a lo que realmente hay en el servidor
    } finally {
      const n = (pendientes.get(key) ?? 1) - 1;
      pendientes.set(key, n);
      if (n === 0 && sucias.delete(key)) await recargar(key);
    }
  });
}

/**
 * Guardado sin ON CONFLICT (tablas creadas a mano sin índice único en tipo + id):
 * se actualiza la fila por su clave y, si no existía, se inserta.
 */
async function guardarSinIndice(d: Destino, filas: Fila[]): Promise<void> {
  const sb = createClient();
  for (const f of filas) {
    let q = sb.from(d.tabla).update(f).eq("id", f.id);
    if (d.forma === "lista" || d.forma === "objeto") q = q.eq("tipo", d.tipo);
    const { data, error } = await q.select("id");
    if (error) throw error;
    if (data && data.length > 0) continue;
    const ins = await sb.from(d.tabla).insert(f);
    if (ins.error) throw ins.error;
  }
}

let errorEscritura: string | undefined;

/** Espera a que Supabase confirme las escrituras en curso. Devuelve el primer error desde la última llamada. */
export async function esperarGuardado(): Promise<string | undefined> {
  await cola;
  const e = errorEscritura;
  errorEscritura = undefined;
  return e;
}

/**
 * Hook reactivo: se actualiza cuando se escribe la clave en esta PC o llega un cambio de otra.
 * `activa = false`: el usuario no usa esa clave (otro módulo); no se descarga y devuelve el fallback.
 */
export function useStore<T>(key: StoreKey, fallback: T, activa = true): T {
  const [value, setValue] = useState<T>(() => (activa ? leer<T>(key, fallback) : fallback));
  useEffect(() => {
    if (!activa) return;
    const cargar = () => setValue(leer<T>(key, fallback));
    cargar();
    const onCambio = (e: Event) => {
      if ((e as CustomEvent<string>).detail === key) cargar();
    };
    window.addEventListener(EVENTO, onCambio);
    return () => window.removeEventListener(EVENTO, onCambio);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, activa]);
  return activa ? value : fallback;
}

/** Persona conectada (nombre completo de su cuenta) para el historial: "quién hizo qué" (fase 2, 2026-12-07). */
export function personaActual(): { persona?: string; cuenta?: string } {
  const s = getSesion();
  if (!s) return {};
  // Nunca un correo como nombre (Williams 2026-12-09): si falta el nombre, se guarda solo la cuenta.
  const nombre = (s.nombreCompleto || s.nombre || "").trim();
  const persona = nombre && !nombre.includes("@") ? nombre : "";
  return { ...(persona ? { persona } : {}), ...(s.usuario ? { cuenta: s.usuario } : {}) };
}

function evento(usuario: Rol, accion: string, detalle?: string): EventoHistorial {
  return { fecha: new Date().toISOString(), usuario, accion, detalle, ...personaActual() };
}
export const nuevoEvento = evento;

/** Series con correlativo atómico en Supabase (siguiente_numero). */
export type Serie = "REQ" | "OC" | "DJ" | "NP" | "COT" | "F001" | "B001" | "F005" | "B005" | "T005" | "F006" | "B006" | "T006" | "OD" | "BOL" | "GST" | "RCT" | "EQ" | "OP" | "OM" | `BOL_${number}`;

/** Actualiza la caché de contadores sin enviarla: el servidor ya tiene el valor. */
function fijarContador(serie: Serie, n: number): void {
  const c = leer<Record<string, number>>(KEYS.CONTADORES, {});
  if ((c[serie] ?? 0) >= n) return;
  const nuevo = { ...c, [serie]: n };
  cache.set(KEYS.CONTADORES, nuevo);
  servidor.set(KEYS.CONTADORES, new Map(aFilas(KEYS.CONTADORES, nuevo).map((f) => [f.id, firma(f)])));
  avisar(KEYS.CONTADORES);
}

/**
 * Siguiente correlativo, reservado en Supabase con siguiente_numero() (atómico):
 * dos PCs emitiendo a la vez nunca reciben el mismo número.
 */
async function siguiente(serie: Serie): Promise<number> {
  if (vistaSede?.modo === "sucursal") return siguienteSede(serie, vistaSede.propia);
  const { data, error } = await createClient().rpc("siguiente_numero", { serie });
  if (error && offlineActivo() && esErrorDeRed(error)) {
    // Sin señal: número reservado en esta PC cuando había conexión (ver lib/offline/storageOffline.ts)
    const n = await correlativoReservado(serie);
    if (n === null) throw new ErpError(`Sin señal: esta PC no tiene números ${serie} reservados. Conéctese una vez para reservar.`);
    fijarContador(serie, n);
    return n;
  }
  if (error) {
    if (error.code === "42501") throw new ErpError(error.message);
    if (error.code === "PGRST202" || /could not find the function/i.test(error.message))
      throw new ErpError("Falta la función de numeración en Supabase: vuelva a ejecutar supabase_tables.sql.");
    throw new ErpError(`No se pudo obtener el número: ${error.message}`);
  }
  const n = Number(data);
  fijarContador(serie, n);
  return n;
}

/** Correlativos propios de la sucursal (public.contadores_sede, 20261129_secocha_submodulos.sql). */
const contadoresSede = new Map<string, number>();
async function siguienteSede(serie: Serie, sede: string): Promise<number> {
  const { data, error } = await createClient().rpc("siguiente_numero_sede", { p_serie: serie, p_sede: sede });
  if (error) {
    if (error.code === "42501") throw new ErpError(error.message);
    if (error.code === "PGRST202" || /could not find the function/i.test(error.message))
      throw new ErpError("Falta la numeración de Secocha en Supabase: ejecute supabase/migrations/20261129_secocha_submodulos.sql.");
    throw new ErpError(`No se pudo obtener el número: ${error.message}`);
  }
  const n = Number(data);
  contadoresSede.set(serie, Math.max(n, contadoresSede.get(serie) ?? 0));
  return n;
}

/** Sube un contador a un mínimo (migración de datos antiguos). Nunca lo baja. */
export async function asegurarNumeroMinimo(serie: Serie, minimo: number): Promise<void> {
  const { data, error } = await createClient().rpc("asegurar_numero_minimo", { serie, minimo });
  if (error) throw new ErpError(`No se pudo ajustar la numeración ${serie}: ${error.message}`);
  fijarContador(serie, Number(data));
}

/** Número probable (referencial): el definitivo lo asigna Supabase al guardar. */
export function previewNumero(serie: Serie): string {
  if (enSucursal()) return marcarSede(formatear(serie, (contadoresSede.get(serie) ?? 0) + 1));
  const c = leer<Record<string, number>>(KEYS.CONTADORES, {});
  return formatear(serie, (c[serie] ?? 0) + 1);
}

function formatear(serie: Serie, n: number): string {
  if (serie === "REQ") return `REQ-ALM-${String(n).padStart(3, "0")}`;
  if (serie === "OC") return `OC-${new Date().getFullYear()}-${String(n).padStart(4, "0")}`;
  if (serie === "EQ" || serie === "OP") return `${serie}-${new Date().getFullYear()}-${String(n).padStart(4, "0")}`;
  if (serie === "DJ") return `DJ-${String(n).padStart(3, "0")}`;
  return `${serie}-${String(n).padStart(4, "0")}`; // NP-0001, F001-0001, B001-0001, OD-0001
}

/**
 * Código global BOL / GST / RCT (BOL-002-2026). Lo reserva Supabase (siguiente_numero): si falta la serie
 * en la función, avisa que se corra supabase/codigos_documentos.sql.
 */
async function reservarCodigo(tipo: "BOL" | "GST" | "RCT"): Promise<{ codigo: string; correlativo: number; anio: number }> {
  let n: number;
  try {
    n = await siguiente(tipo);
  } catch (e) {
    if (/serie inv/i.test((e as Error).message))
      throw new ErpError(`Falta habilitar la serie ${tipo} en Supabase: ejecute supabase/codigos_documentos.sql en el SQL Editor.`);
    throw e;
  }
  const anio = new Date().getFullYear();
  return { codigo: marcarSede(generarCodigo(tipo, n, anio)), correlativo: n, anio };
}

/** Boleta de pago emitida: un código por trabajador y periodo (al volver a descargarla se reutiliza). */
export interface BoletaEmitida {
  id: string; // `BOL|${periodo}|${trabajadorId}` (antes: `${periodo}|${trabajadorId}`)
  codigo: string;
  correlativo: number;
  anio: number;
  periodo: string;
  trabajadorId: string;
  nombre: string;
  totalPagar: number;
  fecha: string;
}

export const getBoletas = () => leer<BoletaEmitida[]>(KEYS.BOLETAS, []);

export async function codigoBoleta(periodoTexto: string, trabajadorId: string, nombre: string, totalPagar: number): Promise<string> {
  // Misma clave desde la planilla y desde el historial: el historial guarda "SEMANA 14 - ABRIL 2026 · TODOS" (o
  // "· OBREROS"); sin quitar ese sufijo, al reimprimir desde el historial se reservaba OTRO número (saltos y dos
  // códigos para la misma boleta).
  const periodo = periodoBoleta(periodoTexto);
  // "BOL|<periodo>|<N°>": el id "<periodo>|<N°>" es el mismo de la asistencia del trabajador y, si la tabla planilla
  // conserva una clave primaria solo por id (instalaciones antiguas), chocaba: duplicate key … "planilla_pkey".
  const id = `BOL|${periodo}|${trabajadorId}`;
  const anterior = `${periodo}|${trabajadorId}`; // boletas emitidas antes de este cambio
  // También reconoce las emitidas antes con el sufijo del cierre en el periodo (se reutiliza el código más bajo)
  const previa =
    getBoletas().find((b) => b.id === id || (b.id === anterior && b.periodo === periodo && b.trabajadorId === trabajadorId)) ??
    getBoletas()
      .filter((b) => b.trabajadorId === trabajadorId && periodoBoleta(b.periodo) === periodo)
      .sort((a, b) => a.anio - b.anio || a.correlativo - b.correlativo)[0];
  if (previa) {
    if (previa.totalPagar !== totalPagar) escribir(KEYS.BOLETAS, getBoletas().map((b) => (b.id === previa.id ? { ...b, totalPagar, nombre } : b)));
    return previa.codigo;
  }
  // Doble clic en "Boleta" o "todas las boletas": una sola reserva por trabajador y periodo (sin saltos)
  const pendiente = boletasEnCurso.get(id);
  if (pendiente) return pendiente;
  const tarea = (async () => {
    const c = await reservarBoletaAnual(periodo);
    escribir(KEYS.BOLETAS, [...getBoletas(), { id, ...c, periodo, trabajadorId, nombre, totalPagar, fecha: new Date().toISOString() }]);
    return c.codigo;
  })().finally(() => boletasEnCurso.delete(id));
  boletasEnCurso.set(id, tarea);
  return tarea;
}
const boletasEnCurso = new Map<string, Promise<string>>();

/** Periodo de la boleta sin el grupo del cierre (" · TODOS", " · OBREROS"…), en mayúsculas y sin espacios dobles. */
export const periodoBoleta = (p: string): string => normalizarPeriodo(p.split(" · ")[0]);

/** Año de la boleta: el del periodo ("SEMANA 14 - ABRIL 2026" -> 2026); sin año, el actual. */
export function anioDePeriodo(periodo: string): number {
  const m = periodo.match(/\b(20\d{2})\b/);
  return m ? Number(m[1]) : new Date().getFullYear();
}

/**
 * Correlativo de boleta que se REINICIA cada año: contador BOL_2026, BOL_2027… en Supabase (atómico y
 * compartido entre PCs). Un año nuevo no tiene contador -> empieza en 0 y la primera boleta sale BOL-001-AAAA.
 * Si aún no se ejecutó supabase/boleta_anual.sql, usa el contador global BOL (como antes) para no bloquear la boleta.
 */
async function reservarBoletaAnual(periodo: string): Promise<{ codigo: string; correlativo: number; anio: number }> {
  // Candado contra números repetidos (Williams 2026-11-19: la boleta de Darwin salió con el N° de la anterior).
  // Si el contador de Supabase quedó atrasado (p. ej. un SQL recreó siguiente_numero sin BOL_AAAA y se usó el
  // contador global BOL, o al revés), se sigue pidiendo número hasta pasar los códigos ya emitidos.
  const usados = new Set(getBoletas().map((b) => b.codigo));
  for (let intentos = 0; intentos < 500; intentos++) {
    const c = await reservarBoletaAnualUnaVez(periodo);
    if (!usados.has(c.codigo)) return c;
  }
  throw new ErpError("La numeración de boletas está muy atrasada: ejecute supabase/migrations/20261220_boletas_numeracion.sql en Supabase.");
}

async function reservarBoletaAnualUnaVez(periodo: string): Promise<{ codigo: string; correlativo: number; anio: number }> {
  const anio = anioDePeriodo(periodo);
  let n: number;
  try {
    n = await siguiente(`BOL_${anio}`);
  } catch (e) {
    if (!/serie inv/i.test((e as Error).message)) throw e;
    const g = await reservarCodigo("BOL");
    return { codigo: marcarSede(generarCodigo("BOL", g.correlativo, anio)), correlativo: g.correlativo, anio };
  }
  return { codigo: marcarSede(generarCodigo("BOL", n, anio)), correlativo: n, anio };
}

/** Código GST del gasto de Tesorería (se asigna una sola vez). */
export async function codigoGasto(facturaId: string): Promise<string> {
  const f = getFacturas().find((x) => x.id === facturaId);
  if (!f) throw new ErpError("Gasto no encontrado.");
  if (f.codigo) return f.codigo;
  const { codigo } = await reservarCodigo("GST");
  escribir(KEYS.FACTURAS, getFacturas().map((x) => (x.id === facturaId ? { ...x, codigo } : x)));
  return codigo;
}

/** Código RCT del contratista / concesión (se asigna una sola vez). */
export async function codigoContratista(id: string): Promise<string> {
  const lista = leer<ConcesionContratista[]>(KEYS.CONTRATISTAS, []);
  const c = lista.find((x) => x.id === id);
  if (!c) throw new ErpError("Contratista no encontrado.");
  if (c.codigo) return c.codigo;
  const { codigo } = await reservarCodigo("RCT");
  escribir(KEYS.CONTRATISTAS, leer<ConcesionContratista[]>(KEYS.CONTRATISTAS, []).map((x) => (x.id === id ? { ...x, codigo } : x)));
  return codigo;
}

/** Número formateado reservado en Supabase (para ventas y despachos). */
export async function siguienteNumero(serie: Serie): Promise<string> {
  return marcarSede(formatear(serie, await siguiente(serie)));
}

// ---------------------------------------------------------------------
// Lectores
// ---------------------------------------------------------------------

export const getPendientes = () => leer<Requerimiento[]>(KEYS.REQS_PENDIENTES, []);
export const getProcesados = () => leer<Requerimiento[]>(KEYS.REQS_PROCESADOS, []);
export const getCotizaciones = () => leer<Cotizacion[]>(KEYS.COTIZACIONES, []);
export const getOrdenes = () => leer<OrdenCompra[]>(KEYS.ORDENES, []);
export const getFacturas = () => leer<Factura[]>(KEYS.FACTURAS, []);
export const getGuias = () => leer<Guia[]>(KEYS.GUIAS, []);

export function buscarReq(id: string): Requerimiento | undefined {
  return getPendientes().find((r) => r.id === id) ?? getProcesados().find((r) => r.id === id);
}

function actualizarProcesado(id: string, fn: (r: Requerimiento) => Requerimiento): void {
  const lista = getProcesados();
  const i = lista.findIndex((r) => r.id === id);
  if (i < 0) throw new ErpError("Requerimiento no encontrado en la lista de procesados.");
  lista[i] = fn(lista[i]);
  escribir(KEYS.REQS_PROCESADOS, lista);
}

function actualizarOC(id: string, fn: (o: OrdenCompra) => OrdenCompra): void {
  const lista = getOrdenes();
  const i = lista.findIndex((o) => o.id === id);
  if (i < 0) throw new ErpError("Orden de compra no encontrada.");
  lista[i] = fn(lista[i]);
  escribir(KEYS.ORDENES, lista);
}

// ---------------------------------------------------------------------
// 1. ALMACÉN: crea requerimiento
// ---------------------------------------------------------------------

/** Ítems del REQ: los de BIEN se canonizan con el catálogo maestro; los de SERVICIO son descripciones libres. */
function itemsDeReq<T extends { nombre: string }>(tipo: Requerimiento["tipo"], items: T[]): (T & { productoId?: string; sku?: string })[] {
  const conNombre = items.filter((i) => i.nombre.trim());
  return tipo === "SERVICIO" ? conNombre.map((i) => ({ ...i, nombre: i.nombre.trim() })) : canonizarItems(conNombre);
}

export async function crearRequerimiento(
  data: Omit<Requerimiento, "id" | "numero" | "estado" | "historial">,
  rol: Rol
): Promise<Requerimiento> {
  if (!data.sede.trim()) throw new ErpError("Seleccione la sede.");
  if (!data.solicitante.trim()) throw new ErpError("Ingrese el solicitante.");
  if (!data.motivo.trim()) throw new ErpError("Ingrese el motivo del requerimiento.");
  // Catálogo maestro: el mismo producto con el mismo nombre en todos los almacenes
  const items = itemsDeReq(data.tipo, data.items);
  if (items.length === 0) throw new ErpError("Agregue al menos un producto.");
  if (items.some((i) => !(i.cantidad > 0))) throw new ErpError("Todas las cantidades deben ser mayores a 0.");

  const req: Requerimiento = {
    ...data,
    items,
    id: uid(),
    // Secocha: REQ-SEC-001 (numeración propia de la sede); Arequipa: REQ-ALM-001
    numero: marcarSede(formatear("REQ", await siguiente("REQ"))),
    estado: "PENDIENTE",
    creadoPor: usuarioActual(),
    ...(enSucursal() ? { destino: DESTINO_ADM_SECOCHA } : {}),
    historial: [evento(rol, "Requerimiento emitido", `${items.length} producto(s) · Sede ${data.sede}`)],
  };
  escribir(KEYS.REQS_PENDIENTES, [req, ...getPendientes()]);
  return req;
}

// ---------------------------------------------------------------------
// REQ DE SECOCHA AL ALMACÉN DE AREQUIPA (Williams 2026-11-22)
// En Secocha › Almacén el requerimiento elige destino: ADM Secocha (la Tesorería de la sede, flujo de compras normal)
// o el Almacén del Taller Principal en Arequipa (lo atiende con su stock: aceptar, observar, atender / enviar).
// ---------------------------------------------------------------------

/** Nombre de la Tesorería de Secocha (Williams 2026-11-22). */
export const DESTINO_ADM_SECOCHA = "ADM Secocha";
export const DESTINO_ALMACEN_AQP = "Almacén Taller Principal (Arequipa)";

export const getReqsSecochaAqp = () => leer<Requerimiento[]>(KEYS.REQS_SECOCHA_AQP, []);

export async function crearReqAlmacenAqp(data: Omit<Requerimiento, "id" | "numero" | "estado" | "historial">, rol: Rol): Promise<Requerimiento> {
  if (!enSucursal() || vistaSede?.modo !== "sucursal") throw new ErpError("Solo Secocha envía requerimientos al Almacén de Arequipa.");
  if (!data.sede.trim()) throw new ErpError("Seleccione la sede.");
  if (!data.solicitante.trim()) throw new ErpError("Ingrese el solicitante.");
  if (!data.motivo.trim()) throw new ErpError("Ingrese el motivo del requerimiento.");
  const items = itemsDeReq("BIEN", data.items);
  if (items.length === 0) throw new ErpError("Agregue al menos un producto.");
  if (items.some((i) => !(i.cantidad > 0))) throw new ErpError("Todas las cantidades deben ser mayores a 0.");
  const req: Requerimiento = {
    ...data,
    tipo: "BIEN", // el Almacén atiende bienes; los servicios van a ADM Secocha (Orden de Servicio)
    items,
    id: uid(),
    numero: marcarSede(formatear("REQ", await siguiente("REQ"))),
    estado: "PENDIENTE",
    destino: DESTINO_ALMACEN_AQP,
    sedeId: vistaSede.propia,
    creadoPor: usuarioActual(),
    historial: [evento(rol, "Requerimiento emitido al Almacén de Arequipa", `${items.length} producto(s) · Sede ${data.sede}`)],
  };
  escribir(KEYS.REQS_SECOCHA_AQP, [req, ...getReqsSecochaAqp()]);
  return req;
}

export type AccionReqAqp = "ACEPTAR" | "OBSERVAR" | "ATENDER";

/** Respuesta de un almacén a un REQ recibido: aceptar (en atención), observar (la sede corrige) o atender (enviado). */
function responderReqEn(key: StoreKey, quien: string, id: string, accion: AccionReqAqp, nota: string, rol: Rol): void {
  const lista = leer<Requerimiento[]>(key, []);
  const req = lista.find((r) => r.id === id);
  if (!req) throw new ErpError("El requerimiento ya no existe.");
  const texto = nota.trim();
  if (accion === "OBSERVAR" && !texto) throw new ErpError("Indique el motivo de la observación.");
  if (accion === "ATENDER" && !texto) throw new ErpError("Indique cómo se atendió (guía, traslado u orden de despacho).");
  if (req.estado === "FINALIZADO") throw new ErpError("El requerimiento ya fue atendido.");
  const estado: EstadoReq = accion === "ACEPTAR" ? "ACEPTADO" : accion === "OBSERVAR" ? "OBSERVADO" : "FINALIZADO";
  const accionTxt = accion === "ACEPTAR" ? `Aceptado por ${quien}` : accion === "OBSERVAR" ? `Observado por ${quien}` : `Atendido por ${quien}`;
  const actualizado: Requerimiento = {
    ...req,
    estado,
    observacion: accion === "OBSERVAR" ? texto : accion === "ATENDER" ? texto : undefined,
    historial: [...req.historial, evento(rol, accionTxt, texto || undefined)],
  };
  escribir(key, lista.map((r) => (r.id === id ? actualizado : r)));
}

/** Anula un REQ que el destinatario aún no atiende (pendiente u observado). */
function anularReqEn(key: StoreKey, id: string): void {
  const lista = leer<Requerimiento[]>(key, []);
  const req = lista.find((r) => r.id === id);
  if (!req) return;
  if (req.estado !== "PENDIENTE" && req.estado !== "OBSERVADO") throw new ErpError("Ya está en atención: no se puede anular.");
  escribir(key, lista.filter((r) => r.id !== id));
}

/** Almacén de Arequipa responde un REQ de Secocha. */
export function responderReqSecocha(id: string, accion: AccionReqAqp, nota: string, rol: Rol): void {
  responderReqEn(KEYS.REQS_SECOCHA_AQP, "Almacén Arequipa", id, accion, nota, rol);
}

/** Secocha anula un REQ que Arequipa aún no atiende (pendiente u observado). */
export function anularReqSecocha(id: string): void {
  anularReqEn(KEYS.REQS_SECOCHA_AQP, id);
}

// ---------------------------------------------------------------------
// REQ DE AREQUIPA AL ALMACÉN DE SECOCHA (Williams 2026-12-17)
// Desde Logística/Almacén › Nuevo requerimiento, Arequipa elige "Almacén de Secocha". La fila es de la sede Secocha:
// Arequipa la ve en su lista; Secocha la ve en Almacén › REQ de Arequipa y la atiende (aceptar, observar, atendido).
// Solo bienes. Secocha sigue sin ver ningún otro dato de Arequipa.
// ---------------------------------------------------------------------

export const DESTINO_ALMACEN_SEC = "Almacén de Secocha";

export const getReqsAqpSecocha = () => leer<Requerimiento[]>(KEYS.REQS_AQP_SECOCHA, []);

export async function crearReqAqpSecocha(data: Omit<Requerimiento, "id" | "numero" | "estado" | "historial">, rol: Rol): Promise<Requerimiento> {
  const sede = vistaSede?.modo === "central" ? vistaSede.secocha : undefined;
  if (enSucursal() || !sede) throw new ErpError("Solo Arequipa envía requerimientos al Almacén de Secocha.");
  if (!data.solicitante.trim()) throw new ErpError("Ingrese el solicitante.");
  if (!data.motivo.trim()) throw new ErpError("Ingrese el motivo del requerimiento.");
  const items = itemsDeReq("BIEN", data.items);
  if (items.length === 0) throw new ErpError("Agregue al menos un producto.");
  if (items.some((i) => !(i.cantidad > 0))) throw new ErpError("Todas las cantidades deben ser mayores a 0.");
  const req: Requerimiento = {
    ...data,
    tipo: "BIEN",
    items,
    id: uid(),
    numero: formatear("REQ", await siguiente("REQ")),
    estado: "PENDIENTE",
    destino: DESTINO_ALMACEN_SEC,
    sedeId: sede,
    creadoPor: usuarioActual(),
    historial: [evento(rol, "Requerimiento emitido al Almacén de Secocha", `${items.length} producto(s) · Sede ${data.sede}`)],
  };
  escribir(KEYS.REQS_AQP_SECOCHA, [req, ...getReqsAqpSecocha()]);
  return req;
}

/** Almacén de Secocha responde un REQ de Arequipa. */
export function responderReqAqpSecocha(id: string, accion: AccionReqAqp, nota: string, rol: Rol): void {
  responderReqEn(KEYS.REQS_AQP_SECOCHA, "Almacén Secocha", id, accion, nota, rol);
}

/** Arequipa anula su REQ al Almacén de Secocha mientras Secocha no lo atiende. */
export function anularReqAqpSecocha(id: string): void {
  anularReqEn(KEYS.REQS_AQP_SECOCHA, id);
}

/**
 * Edita un REQ que Tesorería aún no revisó (PENDIENTE). Se cambia solo esa fila (escribir envía el cambio
 * y la caché se ve al instante). Un REQ OBSERVADO se corrige con reenviarRequerimiento.
 */
export function editarRequerimiento(
  id: string,
  cambios: Pick<Requerimiento, "items" | "motivo" | "sede" | "solicitante" | "fecha">,
  rol: Rol
): void {
  const lista = getPendientes();
  const req = lista.find((r) => r.id === id);
  if (!req) throw new ErpError("Documento ya procesado: el requerimiento ya no está pendiente.");
  if (!cambios.sede.trim()) throw new ErpError("Seleccione la sede.");
  if (!cambios.solicitante.trim()) throw new ErpError("Ingrese el solicitante.");
  if (!cambios.motivo.trim()) throw new ErpError("Ingrese el motivo del requerimiento.");
  const items = itemsDeReq(req.tipo, cambios.items);
  if (items.length === 0) throw new ErpError("Agregue al menos un producto.");
  if (items.some((i) => !(i.cantidad > 0))) throw new ErpError("Todas las cantidades deben ser mayores a 0.");
  const editado: Requerimiento = {
    ...req,
    ...cambios,
    items,
    editadoPor: usuarioActual(),
    editadoEn: new Date().toISOString(),
    // Quién editó con nombre: Tesorería (Lizbeth) también puede editar los REQ de Almacén con permiso individual
    historial: [
      ...req.historial,
      evento(rol, rol === "TESORERIA" ? "Editado por Tesorería antes de la revisión" : "Editado antes de la revisión", `${items.length} producto(s) · Sede ${cambios.sede} · por ${nombreActual()}`),
    ],
  };
  escribir(KEYS.REQS_PENDIENTES, lista.map((r) => (r.id === id ? editado : r)));
}

/** Almacén corrige un REQ observado y lo reenvía a Tesorería. */
export function reenviarRequerimiento(
  id: string,
  cambios: Pick<Requerimiento, "items" | "motivo" | "sede" | "solicitante">,
  rol: Rol
): void {
  const lista = getProcesados();
  const req = lista.find((r) => r.id === id);
  if (!req || req.estado !== "OBSERVADO") throw new ErpError("Solo se pueden reenviar requerimientos OBSERVADOS.");
  const items = itemsDeReq(req.tipo, cambios.items);
  if (items.length === 0) throw new ErpError("Agregue al menos un producto.");
  const actualizado: Requerimiento = {
    ...req,
    ...cambios,
    items,
    estado: "PENDIENTE",
    historial: [...req.historial, evento(rol, "Corregido y reenviado a Tesorería")],
  };
  escribir(KEYS.REQS_PROCESADOS, lista.filter((r) => r.id !== id));
  escribir(KEYS.REQS_PENDIENTES, [actualizado, ...getPendientes()]);
}

// ---------------------------------------------------------------------
// 2. TESORERÍA: revisa notificaciones
//    ACEPTAR  -> sale de notificaciones, QUEDA en lista con ACEPTADO
//    RECHAZAR -> se borra de TODO el sistema
//    OBSERVAR -> sale de notificaciones, queda en lista OBSERVADO (Almacén corrige)
// ---------------------------------------------------------------------

function sacarDePendientes(id: string): Requerimiento {
  const pend = getPendientes();
  const req = pend.find((r) => r.id === id);
  if (!req) throw new ErpError("El requerimiento ya no está pendiente (quizá fue procesado en otra pestaña).");
  escribir(KEYS.REQS_PENDIENTES, pend.filter((r) => r.id !== id));
  return req;
}

export function aceptarRequerimiento(id: string, rol: Rol): void {
  const req = sacarDePendientes(id);
  const aceptado: Requerimiento = {
    ...req,
    estado: "ACEPTADO",
    observacion: undefined,
    historial: [...req.historial, evento(rol, "Aceptado por Tesorería")],
  };
  escribir(KEYS.REQS_PROCESADOS, [aceptado, ...getProcesados().filter((r) => r.id !== id)]);
}

/** Acepta varios REQ pendientes a la vez: un solo guardado por lista (pendientes y procesados). Devuelve cuántos. */
export function aceptarMultiple(ids: string[], rol: Rol): number {
  const pend = getPendientes();
  const elegidos = pend.filter((r) => ids.includes(r.id));
  if (elegidos.length === 0) throw new ErpError("Seleccione al menos un requerimiento pendiente.");
  const aceptados: Requerimiento[] = elegidos.map((req) => ({
    ...req,
    estado: "ACEPTADO",
    observacion: undefined,
    historial: [...req.historial, evento(rol, "Aceptado por Tesorería")],
  }));
  const set = new Set(elegidos.map((r) => r.id));
  escribir(KEYS.REQS_PENDIENTES, pend.filter((r) => !set.has(r.id)));
  escribir(KEYS.REQS_PROCESADOS, [...aceptados, ...getProcesados().filter((r) => !set.has(r.id))]);
  return aceptados.length;
}

/** Rechaza (elimina) varios REQ a la vez. */
export function rechazarMultiple(ids: string[]): number {
  const set = new Set(ids);
  const n = getPendientes().filter((r) => set.has(r.id)).length;
  if (n === 0) throw new ErpError("Seleccione al menos un requerimiento pendiente.");
  escribir(KEYS.REQS_PENDIENTES, getPendientes().filter((r) => !set.has(r.id)));
  escribir(KEYS.REQS_PROCESADOS, getProcesados().filter((r) => !set.has(r.id)));
  return n;
}

export function rechazarRequerimiento(id: string): void {
  // Borrado total: notificaciones + lista de procesados
  escribir(KEYS.REQS_PENDIENTES, getPendientes().filter((r) => r.id !== id));
  escribir(KEYS.REQS_PROCESADOS, getProcesados().filter((r) => r.id !== id));
}

export function observarRequerimiento(id: string, motivo: string, rol: Rol): void {
  if (!motivo.trim()) throw new ErpError("Indique el motivo de la observación.");
  const req = sacarDePendientes(id);
  const obs: Requerimiento = {
    ...req,
    estado: "OBSERVADO",
    observacion: motivo.trim(),
    historial: [...req.historial, evento(rol, "Observado por Tesorería", motivo.trim())],
  };
  escribir(KEYS.REQS_PROCESADOS, [obs, ...getProcesados().filter((r) => r.id !== id)]);
}

// ---------------------------------------------------------------------
// 3. COTIZACIÓN (vinculada a REQ aceptado)
// ---------------------------------------------------------------------

export const rucValido = (ruc: string): boolean => {
  if (!/^(10|15|16|17|20)\d{9}$/.test(ruc)) return false;
  const f = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const s = f.reduce((a, w, i) => a + w * Number(ruc[i]), 0);
  const d = 11 - (s % 11);
  const dv = d === 10 ? 0 : d === 11 ? 1 : d;
  return dv === Number(ruc[10]);
};

export function crearCotizacion(
  data: Pick<Cotizacion, "numero" | "fechaEmision" | "reqId" | "proveedor" | "ruc" | "items"> &
    Partial<Pick<Cotizacion, "archivos" | "listaId" | "listaNumero" | "proveedorId" | "asesorVentas">>,
  rol: Rol
): Cotizacion {
  // Sin requerimiento (Williams 2026-12-07): la cotización se registra igual, con sus propios productos
  const req = data.reqId ? getProcesados().find((r) => r.id === data.reqId) : undefined;
  if (data.reqId && !req) throw new ErpError("Seleccione un requerimiento válido.");
  if (req && req.estado !== "ACEPTADO" && req.estado !== "COTIZADO")
    throw new ErpError(`El ${req.numero} está ${req.estado}; solo se cotizan REQ aceptados.`);
  if (!data.items.length) throw new ErpError("Agregue al menos un producto con su precio.");
  if (!data.proveedor.trim()) throw new ErpError("Ingrese el proveedor.");
  if (!rucValido(data.ruc)) throw new ErpError("RUC inválido (11 dígitos con dígito verificador correcto).");
  exigirRucSunat(data.ruc, "del proveedor");
  if (!data.numero.trim()) throw new ErpError("Ingrese el Nro de cotización.");
  // Una cotización de una lista por proveedor cubre varios REQ: el mismo N° se guarda una vez por REQ
  if (getCotizaciones().some((c) => c.numero === data.numero.trim() && c.ruc === data.ruc && (!data.listaId || c.reqId === data.reqId)))
    throw new ErpError("Esa cotización ya fue registrada para este proveedor.");
  if (data.items.some((i) => !(i.precioUnit > 0))) throw new ErpError("Ingrese precio unitario > 0 en todos los productos.");

  // Precios con IGV incluido: el total es la suma de las líneas y se desglosa base e IGV
  const items = data.items.map((i) => ({ ...i, subtotal: r2(i.cantidad * i.precioUnit) }));
  const { subtotal, igv, total } = totalesLineas(items, true, true);
  const coti: Cotizacion = {
    ...data,
    numero: data.numero.trim(),
    proveedor: data.proveedor.trim().toUpperCase(),
    items,
    preciosConIgv: true,
    id: uid(),
    reqNumero: req?.numero ?? "",
    subtotal,
    igv,
    total,
    estado: "REGISTRADA",
    historial: [evento(rol, "Cotización registrada", `${data.proveedor}${req ? ` · ${req.numero}` : " · sin requerimiento"}`)],
  };
  escribir(KEYS.COTIZACIONES, [coti, ...getCotizaciones()]);
  if (req && req.estado === "ACEPTADO") {
    actualizarProcesado(req.id, (r) => ({
      ...r,
      estado: "COTIZADO",
      historial: [...r.historial, evento(rol, "Cotizado", `Cot. ${coti.numero} · ${coti.proveedor}`)],
    }));
  }
  return coti;
}

// ---------------------------------------------------------------------
// 4. ORDEN DE COMPRA (vinculada a COTIZACIÓN)
// ---------------------------------------------------------------------

// ---------------------------------------------------------------------
// Comprobante de pago y origen de la OC (baucher en Supabase Storage)
// ---------------------------------------------------------------------

export const CUENTAS_ORIGEN_PAGO: Record<CuentaOrigenPago, string> = {
  caja_general: "CAJA GENERAL",
  caja_chica: "CAJA CHICA",
  fondo_reserva: "FONDO DE RESERVA",
  prestamo: "PRÉSTAMO",
  credito: "CRÉDITO",
  otros: "OTROS",
};

/** Bucket privado de Storage y carpeta de los bauchers (equivale a /uploads/tesoreria/vouchers/). */
export const BUCKET_TESORERIA = "tesoreria";
export const MAX_VOUCHER = 5 * 1024 * 1024;
export const TIPOS_VOUCHER: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "application/pdf": "pdf" };

export function validarVoucher(file: File): void {
  if (!TIPOS_VOUCHER[file.type]) throw new ErpError("Formato no permitido: suba JPG, PNG o PDF.");
  if (file.size > MAX_VOUCHER) throw new ErpError(`El baucher pesa ${(file.size / 1048576).toFixed(1)} MB. Máximo 5 MB.`);
}

function validarPagoOC(data: Partial<Pick<OrdenCompra, "cuentaOrigenPago" | "voucherMonto" | "caja">>): void {
  // La OC se emite sin datos de pago (Williams 2026-12-07): la cuenta y el baucher los pone Finanzas al pagar
  if (data.cuentaOrigenPago !== undefined && !(data.cuentaOrigenPago in CUENTAS_ORIGEN_PAGO)) throw new ErpError("Seleccione de qué cuenta se realiza el pago.");
  const errCaja = data.caja !== undefined ? errorCaja(data.caja) : null;
  if (errCaja) throw new ErpError(errCaja);
  if (data.voucherMonto !== undefined && !(data.voucherMonto >= 0)) throw new ErpError("El monto del baucher no puede ser negativo.");
}

/** Sube el baucher a Storage (tesoreria/vouchers/<id>.<ext>) y devuelve su ruta. */
async function subirVoucher(file: File): Promise<string> {
  validarVoucher(file);
  const ruta = `vouchers/${uid()}.${TIPOS_VOUCHER[file.type]}`;
  const { error } = await createClient().storage.from(BUCKET_TESORERIA).upload(ruta, file, { contentType: file.type, upsert: false });
  if (error) {
    if (/bucket not found/i.test(error.message)) throw new ErpError("Falta el almacenamiento de bauchers en Supabase: ejecute supabase/fix_vouchers.sql.");
    if (/row-level security|unauthorized|403/i.test(error.message)) throw new ErpError("Su usuario no puede subir bauchers.");
    throw new ErpError(`No se pudo subir el baucher: ${error.message}`);
  }
  return ruta;
}

// ---------------------------------------------------------------------
// Adjuntos en Storage (en vez de base64 dentro de data jsonb)
// El campo del documento guarda "sb:tesoreria/<ruta>"; los antiguos siguen siendo "data:..." y se muestran igual.
// ---------------------------------------------------------------------
const PREFIJO_SB = `sb:${BUCKET_TESORERIA}/`;
/** Comprobantes de gasto escaneados con OCR (Registrar gasto › Escanear factura): "sb:gastos-comprobantes/<ruta>". */
export const BUCKET_GASTOS_COMPROBANTES = "gastos-comprobantes";
const PREFIJO_SB_GASTOS = `sb:${BUCKET_GASTOS_COMPROBANTES}/`;
const EXT_ARCHIVO: Record<string, string> = { ...TIPOS_VOUCHER, "image/webp": "webp" };
export const esArchivoStorage = (ref?: string): boolean => !!ref && (ref.startsWith(PREFIJO_SB) || ref.startsWith(PREFIJO_SB_GASTOS));

const leerComoDataUrl = (archivo: Blob): Promise<string> =>
  new Promise((ok, mal) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result));
    r.onerror = () => mal(new ErpError("No se pudo leer el archivo."));
    r.readAsDataURL(archivo);
  });

/**
 * Sube un adjunto (baucher, guía, foto) al bucket privado como {tipo}/{id}/{timestamp}.{ext} y devuelve
 * la referencia a guardar en el documento y una URL firmada para mostrarlo ya.
 * Si Storage lo rechaza (su rol no puede subir, formato no permitido en el bucket, sin conexión a Storage),
 * vuelve al base64 de siempre para no perder el adjunto.
 */
export async function subirBaucher(archivo: Blob, tipo: string): Promise<{ ref: string; url: string; enStorage: boolean }> {
  const ext = EXT_ARCHIVO[archivo.type];
  if (ext && archivo.size <= MAX_VOUCHER) {
    const ruta = `${tipo}/${uid()}/${Date.now()}.${ext}`;
    const sb = createClient().storage.from(BUCKET_TESORERIA);
    const { error } = await sb.upload(ruta, archivo, { contentType: archivo.type, upsert: false });
    if (!error) {
      const ref = PREFIJO_SB + ruta;
      return { ref, url: await urlArchivo(ref).catch(() => ""), enStorage: true };
    }
    console.warn(`subirBaucher: Storage rechazó ${ruta} (${error.message}); se guarda en base64`);
  }
  const dataUrl = await leerComoDataUrl(archivo);
  return { ref: dataUrl, url: dataUrl, enStorage: false };
}

const urlsFirmadas = new Map<string, { url: string; vence: number }>();

/** URL para mostrar un adjunto: firmada (5 min, en caché 4 min) si está en Storage; el base64 antiguo tal cual. */
export async function urlArchivo(ref: string): Promise<string> {
  if (!esArchivoStorage(ref)) return ref;
  const guardada = urlsFirmadas.get(ref);
  if (guardada && guardada.vence > Date.now()) return guardada.url;
  const url = ref.startsWith(PREFIJO_SB_GASTOS) ? await urlComprobanteGasto(ref.slice(PREFIJO_SB_GASTOS.length)) : await urlVoucher(ref.slice(PREFIJO_SB.length));
  urlsFirmadas.set(ref, { url, vence: Date.now() + 240_000 });
  return url;
}

/** Hook: URL lista para <img>/<iframe> de un adjunto ("" mientras se firma). */
export function useUrlArchivo(ref?: string): string {
  const [url, setUrl] = useState(() => (ref && !esArchivoStorage(ref) ? ref : ""));
  useEffect(() => {
    let vivo = true;
    if (!ref) setUrl("");
    else if (!esArchivoStorage(ref)) setUrl(ref);
    else urlArchivo(ref).then((u) => vivo && setUrl(u)).catch(() => vivo && setUrl(""));
    return () => {
      vivo = false;
    };
  }, [ref]);
  return url;
}

/** Abre un adjunto en otra pestaña (Storage o base64 antiguo). */
export function abrirArchivo(ref: string): void {
  const w = window.open("", "_blank");
  if (!w) return;
  if (!esArchivoStorage(ref)) {
    // Chrome no navega a data: en una pestaña nueva: se muestra dentro de un iframe
    w.document.write(`<iframe src="${ref}" style="border:0;width:100%;height:100vh"></iframe>`);
    return;
  }
  urlArchivo(ref)
    .then((u) => (w.location.href = u))
    .catch((e) => {
      w.close();
      avisarError((e as Error).message);
    });
}

async function urlComprobanteGasto(ruta: string): Promise<string> {
  const { data, error } = await createClient().storage.from(BUCKET_GASTOS_COMPROBANTES).createSignedUrl(ruta, 300);
  if (error || !data) throw new ErpError(`No se pudo abrir el comprobante: ${error?.message ?? "sin respuesta"}`);
  return data.signedUrl;
}

/**
 * Sube la imagen o PDF de un comprobante escaneado al bucket privado gastos-comprobantes como
 * <AAAA-MM>/<id>.<ext> y devuelve la referencia para ArchivoGasto.dataUrl.
 * Si el bucket aún no existe (falta correr supabase/migrations/20261227_bucket_gastos_comprobantes.sql) o su rol no
 * puede subir, se guarda como cualquier adjunto de gasto (subirBaucher → tesoreria o base64): no se pierde.
 */
export async function subirComprobanteGasto(archivo: Blob): Promise<{ ref: string; enBucket: boolean }> {
  const ext = EXT_ARCHIVO[archivo.type];
  if (ext && archivo.size <= MAX_VOUCHER) {
    const ruta = `${hoy().slice(0, 7)}/${uid()}.${ext}`;
    const { error } = await createClient().storage.from(BUCKET_GASTOS_COMPROBANTES).upload(ruta, archivo, { contentType: archivo.type, upsert: false });
    if (!error) return { ref: PREFIJO_SB_GASTOS + ruta, enBucket: true };
    console.warn(`subirComprobanteGasto: ${BUCKET_GASTOS_COMPROBANTES} rechazó ${ruta} (${error.message}); se usa el adjunto de siempre`);
  }
  const { ref } = await subirBaucher(archivo, "gasto-factura");
  return { ref, enBucket: false };
}

/** URL temporal (5 min) para ver un baucher privado. */
export async function urlVoucher(ruta: string): Promise<string> {
  const { data, error } = await createClient().storage.from(BUCKET_TESORERIA).createSignedUrl(ruta, 300);
  if (error || !data) throw new ErpError(`No se pudo abrir el baucher: ${error?.message ?? "sin respuesta"}`);
  return data.signedUrl;
}

/**
 * Emitir OC con cuenta de origen y baucher opcional: valida, sube el archivo y crea la OC.
 * Si la OC falla, el archivo subido se elimina (no quedan bauchers huérfanos).
 */
export async function emitirOrdenCompra(
  data: Pick<OrdenCompra, "fecha" | "cotizacionId" | "formaPago" | "tiempoEntrega" | "lugarEntrega" | "cuentaOrigenPago" | "voucherMonto"> &
    Partial<Pick<OrdenCompra, "almacenIngreso" | "caja" | "archivos">>,
  voucher: File | null,
  rol: Rol
): Promise<OrdenCompra> {
  validarOrdenCompra(data);
  validarPagoOC(data);
  if (!voucher) return crearOrdenCompra({ ...data, voucherMonto: undefined }, rol);
  const ruta = await subirVoucher(voucher);
  try {
    return await crearOrdenCompra({ ...data, voucherUrl: ruta, voucherNombre: voucher.name, voucherTipo: voucher.type }, rol);
  } catch (e) {
    await createClient().storage.from(BUCKET_TESORERIA).remove([ruta]);
    throw e;
  }
}

function validarOrdenCompra(data: Pick<OrdenCompra, "cotizacionId" | "tiempoEntrega">): Cotizacion {
  const coti = getCotizaciones().find((c) => c.id === data.cotizacionId);
  if (!coti) throw new ErpError("Seleccione una cotización.");
  exigirRucSunat(coti.ruc, "del proveedor");
  if (coti.estado === "CON_OC") throw new ErpError("Esta cotización ya tiene Orden de Compra.");
  // Cotización sin REQ (Williams 2026-12-07): varias pueden no tener REQ; solo se compara si el REQ existe
  if (coti.reqId && getOrdenes().some((o) => o.reqId === coti.reqId))
    throw new ErpError(`El ${coti.reqNumero} ya tiene una Orden de Compra emitida con otra cotización.`);
  if (!data.tiempoEntrega.trim()) throw new ErpError("Indique el tiempo de entrega.");
  return coti;
}

/** Motivo por el que una OC ya no se puede editar (factura o pago registrado), o null si se puede. */
export function motivoNoEditableOC(o: OrdenCompra, facturas: Factura[] = getFacturas()): string | null {
  const conFactura = o.gastoId || facturas.some((f) => f.ocId === o.id);
  const conPago = !!o.bancarizacion || !!o.voucherUrl || o.estado !== "EMITIDA";
  return conFactura || conPago ? "No se puede editar: ya tiene factura/pago registrado" : null;
}

export type EdicionOC = Pick<OrdenCompra, "fecha" | "proveedor" | "ruc" | "formaPago" | "tiempoEntrega" | "lugarEntrega" | "cotizacionId" | "items">;

/**
 * Edita una OC sin factura ni pago. Si cambia la cotización, el REQ sale de la nueva cotización.
 * Además de data, sincroniza la columna fecha de la fila (puede venir desfasada de registros antiguos).
 */
export async function editarOrdenCompra(id: string, d: EdicionOC, rol: Rol): Promise<OrdenCompra> {
  if (!puedeEmitirCompras(rol)) throw new ErpError("Solo Logística o Tesorería puede editar órdenes de compra.");
  const actual = getOrdenes().find((o) => o.id === id);
  if (!actual) throw new ErpError("Orden de compra no encontrada.");
  const motivo = motivoNoEditableOC(actual);
  if (motivo) throw new ErpError(motivo);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.fecha)) throw new ErpError("Fecha inválida.");
  if (!d.proveedor.trim()) throw new ErpError("Ingrese el proveedor.");
  if (d.ruc.trim() && !rucValido(d.ruc.trim())) throw new ErpError("RUC inválido (11 dígitos con dígito verificador correcto).");
  exigirRucSunat(d.ruc, "del proveedor");
  if (!d.tiempoEntrega.trim()) throw new ErpError("Indique el tiempo de entrega.");
  const filas = d.items.filter((i) => i.nombre.trim());
  if (!filas.length) throw new ErpError("La OC debe tener al menos un producto.");
  if (filas.some((i) => !(i.cantidad > 0) || !(i.precioUnit > 0))) throw new ErpError("Cantidad y precio unitario deben ser mayores a 0.");

  let coti: Cotizacion | undefined;
  if (d.cotizacionId !== actual.cotizacionId) {
    coti = getCotizaciones().find((c) => c.id === d.cotizacionId);
    if (!coti) throw new ErpError("Seleccione una cotización.");
    if (coti.estado === "CON_OC") throw new ErpError("Esa cotización ya tiene Orden de Compra.");
    if (getOrdenes().some((o) => o.id !== id && o.reqId === coti!.reqId))
      throw new ErpError(`El ${coti.reqNumero} ya tiene otra Orden de Compra.`);
  }

  const items = filas.map((i) => ({ ...i, nombre: i.nombre.trim(), subtotal: r2(i.cantidad * i.precioUnit) }));
  // Mismo criterio de precios que la OC (o que la nueva cotización): las nuevas, con IGV incluido; las anteriores, sin IGV (+18 %)
  const preciosConIgv = coti ? coti.preciosConIgv === true : actual.preciosConIgv === true;
  const { subtotal, igv, total } = totalesLineas(items, coti ? true : actual.igv > 0, preciosConIgv);
  const cambios = [
    d.fecha !== actual.fecha && `fecha ${actual.fecha} → ${d.fecha}`,
    total !== actual.total && `total ${actual.total.toFixed(2)} → ${total.toFixed(2)}`,
    coti && `cotización ${actual.cotizacionNumero} → ${coti.numero}`,
  ].filter(Boolean);
  const oc: OrdenCompra & { fecha_emision: string } = {
    ...actual,
    fecha: d.fecha,
    // Se guarda también como fecha_emision: lo leen consultas / reportes hechos directo sobre data
    fecha_emision: d.fecha,
    proveedor: d.proveedor.trim().toUpperCase(),
    ruc: d.ruc.trim(),
    formaPago: d.formaPago,
    tiempoEntrega: d.tiempoEntrega.trim(),
    lugarEntrega: d.lugarEntrega,
    ...(coti ? { cotizacionId: coti.id, cotizacionNumero: coti.numero, reqId: coti.reqId, reqNumero: coti.reqNumero } : {}),
    items,
    preciosConIgv,
    subtotal,
    igv,
    total,
    historial: [...actual.historial, evento(rol, "Orden de compra editada", cambios.join(" · ") || "Datos actualizados")],
  };
  escribir(KEYS.ORDENES, getOrdenes().map((o) => (o.id === id ? oc : o)));
  if (coti)
    escribir(
      KEYS.COTIZACIONES,
      getCotizaciones().map((c) =>
        c.id === coti!.id
          ? { ...c, estado: "CON_OC" as const, historial: [...c.historial, evento(rol, "Adjudicada", oc.numero)] }
          : c.id === actual.cotizacionId
            ? { ...c, estado: "REGISTRADA" as const, historial: [...c.historial, evento(rol, "Liberada", `${oc.numero} pasó a Cot. ${coti!.numero}`)] }
            : c
      )
    );
  const error = await esperarGuardado();
  if (error) throw new ErpError(`No se guardó la OC: ${error}`);

  // Columna fecha + updated_at de la fila (data ya quedó guardada arriba)
  const sb = createClient();
  const r = await sb.from("compras").update({ fecha: d.fecha, updated_at: new Date().toISOString() }).eq("tipo", "orden").eq("id", id);
  // Tabla sin columna fecha (42703 / PGRST204): no hay nada que sincronizar
  if (r.error && r.error.code !== "42703" && r.error.code !== "PGRST204") throw new ErpError(`OC guardada, pero no se pudo actualizar la columna fecha: ${r.error.message}`);
  await recargarDatos(KEYS.ORDENES);
  return oc;
}

export async function crearOrdenCompra(
  data: Pick<OrdenCompra, "fecha" | "cotizacionId" | "formaPago" | "tiempoEntrega" | "lugarEntrega"> &
    Partial<Pick<OrdenCompra, "cuentaOrigenPago" | "voucherUrl" | "voucherNombre" | "voucherTipo" | "voucherMonto" | "almacenIngreso" | "caja" | "archivos">>,
  rol: Rol
): Promise<OrdenCompra> {
  validarOrdenCompra(data);
  validarPagoOC(data);
  const numero = formatear("OC", await siguiente("OC"));
  // Se revalida con los datos al día: otra PC pudo emitir OC para el mismo REQ mientras tanto
  const coti = validarOrdenCompra(data);

  const oc: OrdenCompra = {
    ...data,
    id: uid(),
    numero,
    cotizacionNumero: coti.numero,
    reqId: coti.reqId,
    reqNumero: coti.reqNumero,
    proveedor: coti.proveedor,
    ruc: coti.ruc,
    items: coti.items,
    preciosConIgv: coti.preciosConIgv === true,
    subtotal: coti.subtotal,
    igv: coti.igv,
    total: coti.total,
    estado: "EMITIDA",
    cuentaOrigenPago: data.cuentaOrigenPago ?? "caja_general",
    historial: [
      evento(
        rol,
        "Orden de compra emitida",
        `Desde Cot. ${coti.numero} · Pago desde ${data.caja || CUENTAS_ORIGEN_PAGO[data.cuentaOrigenPago ?? "caja_general"]}${data.voucherUrl ? " · con baucher" : ""}`
      ),
    ],
  };
  escribir(KEYS.ORDENES, [oc, ...getOrdenes()]);
  escribir(
    KEYS.COTIZACIONES,
    getCotizaciones().map((c) =>
      c.id === coti.id
        ? { ...c, estado: "CON_OC" as const, historial: [...c.historial, evento(rol, "Adjudicada", oc.numero)] }
        : c
    )
  );
  if (coti.reqId)
    actualizarProcesado(coti.reqId, (r) => ({
      ...r,
      estado: "COMPRADO",
      historial: [...r.historial, evento(rol, "Orden de compra emitida", `${oc.numero} · ${oc.proveedor}`)],
    }));
  return oc;
}

// ---------------------------------------------------------------------
// 5. FACTURA (vinculada a OC)  |  8. DECLARACIÓN JURADA (excepción)
// ---------------------------------------------------------------------

// ---------------------------------------------------------------------
// BANCARIZACIÓN: OC -> BANCARIZACIÓN -> FACTURA
// ---------------------------------------------------------------------

/** Todos los tipos válidos (los pagos antiguos pueden tener BCP, BBVA o Yape). */
export const TIPOS_BANCARIZACION: TipoBancarizacion[] = ["EFECTIVO", "DEPÓSITO A CUENTA", "TRANSFERENCIA", "DETRACCIÓN", "INTERBANK", "TRANSFERENCIA BCP", "YAPE", "BBVA"];
/** Los que se ofrecen en un pago nuevo: efectivo (Caja Chica, Fondo de Reserva), depósito o transferencia (Caja General / BCP cuenta principal AQP), detracción. */
export const TIPOS_BANCARIZACION_ACTUALES: TipoBancarizacion[] = ["EFECTIVO", "DEPÓSITO A CUENTA", "TRANSFERENCIA", "DETRACCIÓN"];
/** Monto desde el que el pago debe bancarizarse. */
export const TOPE_BANCARIZACION = 2000;

/** Obligatoria si el total pasa S/ 2,000 o el proveedor tiene RUC. */
export const requiereBancarizacion = (total: number, ruc: string) => total > TOPE_BANCARIZACION || /^\d{11}$/.test((ruc ?? "").trim());

/**
 * Registros (pagos y cobros) que ya usan un N° de operación: nro normalizado -> dónde está.
 * `excluirIds`: el propio documento al editarlo (no cuenta como repetido).
 */
export function operacionesRegistradas(excluirIds: string[] = []): Map<string, string> {
  const mapa = new Map<string, string>();
  const agregar = (id: string, nro: string | undefined, donde: string) => {
    const n = normalizarOperacion(nro);
    if (n && !excluirIds.includes(id) && !mapa.has(n)) mapa.set(n, donde);
  };
  for (const o of getOrdenes()) agregar(o.compraId ?? o.id, o.bancarizacion?.nroOperacion, `OC ${o.numero} (${o.fecha}, ${o.estado})`);
  for (const f of getFacturas()) agregar(f.id, f.bancarizacion?.nroOperacion, `factura/gasto ${f.numero} (${f.fecha}, ${f.estadoPago ?? "-"})`);
  for (const c of getCompras()) agregar(c.id, c.pago?.bancarizacion?.nroOperacion, `compra ${c.numero} (${c.fecha})`);
  // Un cobro de un comprobante o NP anulados ya no cuenta: anular no borra sus cobros, pero el N° quedaría bloqueado sin motivo
  const anulados = new Set<string>([
    ...leer<ComprobanteVenta[]>(KEYS.COMPROBANTES, []).filter((c) => c.estado === "ANULADO").map((c) => c.id),
    ...leer<NotaPedido[]>(KEYS.NOTAS_PEDIDO, []).filter((n) => n.estado === "ANULADA").map((n) => n.id),
  ]);
  for (const k of leer<CobroVenta[]>(KEYS.COBROS, [])) {
    if ((k.comprobanteId && anulados.has(k.comprobanteId)) || (k.npId && anulados.has(k.npId))) continue;
    agregar(k.id, k.referencia, `cobro de ${k.npNumero ?? k.comprobanteNumero} (${k.fecha}, S/ ${k.monto.toFixed(2)}, ${k.cuenta})`);
  }
  return mapa;
}

/** Un N° de operación no puede repetirse en ningún pago ni cobro del sistema. */
export function exigirOperacionUnica(nroOperacion: string | undefined, excluirIds: string[] = []): void {
  const n = normalizarOperacion(nroOperacion);
  if (!n) return;
  const donde = operacionesRegistradas(excluirIds).get(n);
  if (donde) throw new ErpError(`El N° de operación ${n} ya está registrado en: ${donde}. Cada operación bancaria se registra una sola vez.`);
}

/**
 * Valida una bancarización. `monto` y `enDolares` son del documento (pago) o de la cuenta (cobro):
 * si supera S/ 2,000 o US$ 500, exige N° de operación y adjunto. Sin `monto`, solo valida el resto.
 */
function validarBancarizacion(b: Bancarizacion, monto?: number, enDolares = false, excluirIds: string[] = []): Bancarizacion {
  if (!TIPOS_BANCARIZACION.includes(b.tipo)) throw new ErpError("Seleccione el tipo de bancarización.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(b.fecha)) throw new ErpError("Indique la fecha de pago.");
  if (b.fecha > hoy()) throw new ErpError("La fecha de pago no puede ser futura.");
  const errCaja = errorCaja(b.caja);
  if (errCaja) throw new ErpError(errCaja);
  const nro = normalizarOperacion(b.nroOperacion);
  if (monto !== undefined) {
    const obligatoria = requiereOperacion(monto, enDolares);
    if (obligatoria && b.tipo === "EFECTIVO") throw new ErpError(`Desde ${enDolares ? "US$ 500" : `S/ ${TOPE_OPERACION_SOLES.toLocaleString("es-PE")}`} el pago debe hacerse por el sistema financiero (Ley 28194).`);
    const errOp = errorOperacionObligatoria(monto, enDolares, { nroOperacion: nro, adjunto: b.adjunto });
    if (errOp) throw new ErpError(errOp);
  }
  exigirOperacionUnica(nro, excluirIds);
  return {
    tipo: b.tipo,
    fecha: b.fecha,
    caja: b.caja.trim(),
    ...(nro ? { nroOperacion: nro } : {}),
    ...(b.adjunto ? { adjunto: b.adjunto } : {}),
  };
}

/** Sube el voucher o constancia de una bancarización (mismo bucket que los bauchers de OC). */
export async function subirAdjuntoOperacion(file: File): Promise<AdjuntoOperacion> {
  const ruta = await subirVoucher(file);
  return { ruta, nombre: file.name, tipo: file.type };
}

/** Moneda y monto de un documento para la regla de bancarización (la misma que muestra el sistema). */
export function montoDocumento(total: number, moneda?: "PEN" | "USD", tipoCambio?: number, totalUsd?: number): { monto: number; enDolares: boolean } {
  if (moneda === "USD") return { monto: totalUsd ?? (tipoCambio ? r2(total / tipoCambio) : total), enDolares: true };
  return { monto: total, enDolares: false };
}

const textoBancarizacion = (b: Bancarizacion) => `${b.tipo}${b.nroOperacion ? ` N° ${b.nroOperacion}` : ""} · ${fechaPE(b.fecha)} · ${b.caja}`;

/** Registra el pago (bancarización) de una OC EMITIDA: queda BANCARIZADA y lista para la factura. */
export function bancarizarOC(ocId: string, b: Bancarizacion, rol: Rol): OrdenCompra {
  const oc = getOrdenes().find((o) => o.id === ocId);
  if (!oc) throw new ErpError("OC no encontrada.");
  if (oc.estado !== "EMITIDA") throw new ErpError(`La ${oc.numero} ya está ${oc.estado === "BANCARIZADA" ? "bancarizada" : "facturada"}.`);
  const limpio = validarBancarizacion(b, oc.total, false, [oc.id, oc.compraId ?? oc.id]);
  actualizarOC(ocId, (o) => ({
    ...o,
    estado: "BANCARIZADA",
    bancarizacion: limpio,
    caja: limpio.caja,
    cuentaOrigenPago: cuentaOrigenDeCaja(limpio.caja),
    historial: [...o.historial, evento(rol, "Bancarizada", textoBancarizacion(limpio))],
  }));
  return getOrdenes().find((o) => o.id === ocId)!;
}

// ---------------------------------------------------------------------
// Programación de pagos (fase 3, Williams 2026-12-07): fecha en que Finanzas pagará cada OC
// ---------------------------------------------------------------------

const DIAS_FORMA_PAGO: Record<string, number> = { CONTADO: 0, "ADELANTO 50%": 0, "CREDITO 15 DIAS": 15, "CREDITO 30 DIAS": 30, "CREDITO 60 DIAS": 60 };

/** Vencimiento según la forma de pago de la OC (contado = el día de la OC). */
export const vencimientoOC = (oc: OrdenCompra): string => sumarDias(oc.fecha, DIAS_FORMA_PAGO[String(oc.formaPago)] ?? 0);

/** Fecha en que se pagará: la que programó Finanzas o, si no, el vencimiento por forma de pago. */
export const fechaPagoOC = (oc: OrdenCompra): string => oc.pagoProgramado?.fecha ?? vencimientoOC(oc);

/** Finanzas programa (o reprograma) el pago de una OC por pagar. No paga ni mueve cajas. */
export function programarPagoOC(ocId: string, fecha: string, nota: string, rol: Rol): void {
  if (!puede(rol, "fac.pagar")) throw new ErpError("Solo Finanzas programa los pagos.");
  const oc = getOrdenes().find((o) => o.id === ocId);
  if (!oc) throw new ErpError("OC no encontrada.");
  if (oc.estado !== "EMITIDA" || oc.bancarizacion) throw new ErpError(`La ${oc.numero} ya está pagada.`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) throw new ErpError("Indique la fecha de pago.");
  const { persona } = personaActual();
  actualizarOC(ocId, (o) => ({
    ...o,
    pagoProgramado: { fecha, ...(nota.trim() ? { nota: nota.trim() } : {}), ...(persona ? { persona } : {}) },
    historial: [...o.historial, evento(rol, o.pagoProgramado ? "Pago reprogramado" : "Pago programado", `${fechaPE(fecha)}${nota.trim() ? ` · ${nota.trim()}` : ""}`)],
  }));
}

// ---------------------------------------------------------------------
// Guía de transporte de compras de fuera de Arequipa (Logística › Seguimiento, Williams 2026-12-07)
// ---------------------------------------------------------------------

/** Ciudad base de la empresa: lo que llega de otra ciudad exige guía de la agencia de transporte. */
export const CIUDAD_BASE = "AREQUIPA";

/**
 * ¿La compra viene de fuera de Arequipa? Lo decide Logística (transporte.fueraArequipa). Mientras no lo haya marcado,
 * se sugiere por la dirección del proveedor (si tiene dirección y no dice Arequipa) o el lugar de entrega.
 */
export function origenSugeridoOC(oc: OrdenCompra, proveedores: Proveedor[] = getProveedores()): "FUERA" | "LOCAL" | "SIN_DATO" {
  if (oc.transporte) return oc.transporte.fueraArequipa ? "FUERA" : "LOCAL";
  const prov = proveedores.find((p) => p.ruc && p.ruc === oc.ruc);
  const dir = (prov?.direccion ?? "").toUpperCase();
  if (dir) return dir.includes(CIUDAD_BASE) ? "LOCAL" : "FUERA";
  return "SIN_DATO";
}

/** La compra está marcada de fuera de Arequipa y aún no tiene su guía completa. */
export const faltaGuiaTransporte = (oc: OrdenCompra): boolean => !!oc.transporte?.fueraArequipa && !guiaTransporteCompleta(oc.transporte);

export const guiaTransporteCompleta = (t?: TransporteCompra): boolean =>
  !!t && (!!t.codigoGuia?.trim() || !!t.archivo) && !!t.empresa?.trim() && !!t.fechaEnvio && (t.pesoKg ?? 0) > 0 && (t.paquetes ?? 0) > 0 && (t.costo ?? -1) >= 0;

/**
 * Registra (o corrige) el origen y la guía de transporte de una OC. Compra local: solo marca fueraArequipa = false.
 * De fuera: exige guía (código o archivo), peso, n° de paquetes, empresa, fecha de envío y costo. No toca pagos ni stock.
 */
export function registrarTransporteOC(ocId: string, t: TransporteCompra, rol: Rol): OrdenCompra {
  if (!puedeEmitirCompras(rol)) throw new ErpError("Solo Logística registra la guía de transporte de una compra.");
  const oc = getOrdenes().find((o) => o.id === ocId);
  if (!oc) throw new ErpError("OC no encontrada.");
  const sesion = getSesion();
  const persona = sesion?.nombreCompleto || sesion?.nombre || "";
  let limpio: TransporteCompra;
  if (!t.fueraArequipa) {
    limpio = { fueraArequipa: false, registradoPor: persona, registradoEn: new Date().toISOString() };
  } else {
    const codigo = t.codigoGuia?.trim().toUpperCase();
    if (!codigo && !t.archivo) throw new ErpError("Adjunte la guía o escriba su código.");
    if (!t.empresa?.trim()) throw new ErpError("Indique la empresa de transporte.");
    if (!t.fechaEnvio || !/^\d{4}-\d{2}-\d{2}$/.test(t.fechaEnvio)) throw new ErpError("Indique la fecha de envío.");
    if (t.fechaEnvio > hoy()) throw new ErpError("La fecha de envío no puede ser futura.");
    if (!((t.pesoKg ?? 0) > 0)) throw new ErpError("Indique el peso (kg).");
    if (!Number.isInteger(t.paquetes) || !((t.paquetes ?? 0) > 0)) throw new ErpError("Indique el número de paquetes.");
    if (!(Number.isFinite(t.costo) && (t.costo ?? -1) >= 0)) throw new ErpError("Indique el costo del envío (0 si lo pagó el proveedor).");
    limpio = {
      fueraArequipa: true,
      ...(t.origen?.trim() ? { origen: t.origen.trim().toUpperCase() } : {}),
      ...(codigo ? { codigoGuia: codigo } : {}),
      ...(t.archivo ? { archivo: t.archivo, archivoNombre: t.archivoNombre } : {}),
      pesoKg: Number(t.pesoKg),
      paquetes: Number(t.paquetes),
      ...(t.detalle?.trim() ? { detalle: t.detalle.trim() } : {}),
      empresa: t.empresa.trim().toUpperCase(),
      fechaEnvio: t.fechaEnvio,
      costo: Math.round(Number(t.costo) * 100) / 100,
      conIgv: t.conIgv !== false,
      registradoPor: persona,
      registradoEn: new Date().toISOString(),
    };
  }
  const detalle = limpio.fueraArequipa
    ? `${limpio.empresa} · guía ${limpio.codigoGuia ?? "adjunta"} · ${limpio.paquetes} paquete(s) · ${limpio.pesoKg} kg · S/ ${limpio.costo?.toFixed(2)}${persona ? ` · ${persona}` : ""}`
    : `Compra local (Arequipa)${persona ? ` · ${persona}` : ""}`;
  actualizarOC(ocId, (o) => ({
    ...o,
    transporte: limpio,
    historial: [...o.historial, evento(rol, oc.transporte ? "Guía de transporte corregida" : limpio.fueraArequipa ? "Guía de transporte registrada" : "Compra marcada local", detalle)],
  }));
  return getOrdenes().find((o) => o.id === ocId)!;
}

/** La factura (o DJ) cierra el proceso: OC FACTURADA y requerimiento FINALIZADO. Ya no hay guía ni V°B° de almacén. */
function cerrarProcesoOC(oc: OrdenCompra, comprobante: string, rol: Rol): void {
  actualizarOC(oc.id, (o) => ({
    ...o,
    estado: "FACTURADA",
    historial: [...o.historial, evento(rol, "Facturada · proceso de compra finalizado", comprobante)],
  }));
  if (oc.reqId)
    actualizarProcesado(oc.reqId, (r) => ({
      ...r,
      estado: "FINALIZADO",
      historial: [...r.historial, evento(rol, "FINALIZADO · Factura registrada", `${oc.numero} · ${comprobante}`)],
    }));
}

/** La OC puede recibir factura: bancarizada, o EMITIDA si no requiere bancarización. */
function validarOCParaComprobante(oc: OrdenCompra): void {
  if (oc.estado !== "EMITIDA" && oc.estado !== "BANCARIZADA") throw new ErpError(`La ${oc.numero} ya tiene comprobante.`);
  if (oc.estado === "EMITIDA" && requiereBancarizacion(oc.total, oc.ruc))
    throw new ErpError(`La ${oc.numero} aún no está pagada: Finanzas la paga (bancarización) y recién ahí se registra la factura (total mayor a S/ ${TOPE_BANCARIZACION} o proveedor con RUC).`);
}

/** Datos de pago que la factura hereda de la OC bancarizada. */
const pagoDesdeOC = (oc: OrdenCompra): Partial<Factura> =>
  oc.bancarizacion ? { estadoPago: "PAGADA", caja: oc.bancarizacion.caja, bancarizacion: oc.bancarizacion } : {};

export function crearFactura(
  data: Pick<Factura, "numero" | "fecha" | "fechaVencimiento" | "ocId" | "total"> & Partial<Pick<Factura, "archivos">>,
  rol: Rol
): Factura {
  const oc = getOrdenes().find((o) => o.id === data.ocId);
  if (!oc) throw new ErpError("Seleccione una Orden de Compra.");
  validarOCParaComprobante(oc);
  exigirRucSunat(oc.ruc, "del proveedor");
  const num = data.numero.trim().toUpperCase();
  if (!/^[EF][A-Z0-9]{3}-\d{1,8}$/.test(num)) throw new ErpError("Formato de factura inválido. Ej: F001-00001234 / E001-123");
  if (getFacturas().some((f) => f.numero === num && f.ruc === oc.ruc)) throw new ErpError("Factura duplicada para este proveedor.");
  // El total se ingresa con IGV incluido: base = total / 1.18, IGV = total − base
  if (!(data.total > 0)) throw new ErpError("El total de la factura debe ser mayor a 0.");
  const { subtotal, igv, total } = desglosarIgv(data.total);
  // Sin adjunto propio: la factura escaneada al emitir la OC pasa a la factura
  const archivos = data.archivos?.length ? data.archivos : oc.archivos?.filter((a) => a.tipo !== "COTIZACION");
  const fac: Factura = {
    ...data,
    ...(archivos?.length ? { archivos } : {}),
    tipo: "FACTURA",
    numero: num,
    subtotal,
    igv,
    total,
    ocNumero: oc.numero,
    reqId: oc.reqId,
    reqNumero: oc.reqNumero,
    proveedor: oc.proveedor,
    ruc: oc.ruc,
    estadoPago: "POR_PAGAR",
    ...pagoDesdeOC(oc),
    id: uid(),
    historial: [evento(rol, "Factura registrada", `${num} · ${oc.numero}${oc.bancarizacion ? ` · pagada (${textoBancarizacion(oc.bancarizacion)})` : ""}`)],
  };
  escribir(KEYS.FACTURAS, [fac, ...getFacturas()]);
  cerrarProcesoOC(oc, num, rol);
  return fac;
}

export async function crearDeclaracionJurada(
  data: Pick<Factura, "fecha" | "ocId" | "motivoSinComprobante" | "aprobadoPor"> & { dniVendedor: string; nombreVendedor: string },
  rol: Rol
): Promise<Factura> {
  // Finanzas / Tesorería la genera y aprueba sola, sin pedir autorización a Gerencia (Williams 2026-11-27)
  if (!puede(rol, "dj.generar")) throw new ErpError("Solo Finanzas / Tesorería (o Soporte) puede generar una Declaración Jurada.");
  const oc = getOrdenes().find((o) => o.id === data.ocId);
  if (!oc) throw new ErpError("Seleccione una Orden de Compra.");
  if (oc.estado !== "EMITIDA" && oc.estado !== "BANCARIZADA") throw new ErpError(`La ${oc.numero} ya tiene comprobante.`);
  if (oc.subtotal > TOPE_DJ) throw new ErpError(`El monto (${soles(oc.subtotal)}) supera el tope de DJ (${soles(TOPE_DJ)}).`);
  if (!/^\d{8}$/.test(data.dniVendedor)) throw new ErpError("DNI del vendedor inválido (8 dígitos).");
  if (!data.nombreVendedor.trim()) throw new ErpError("Ingrese el nombre del vendedor.");
  if (!data.motivoSinComprobante?.trim()) throw new ErpError("Indique por qué no hay comprobante.");
  const aprobadoPor = data.aprobadoPor?.trim() || nombreActual();

  const dj: Factura = {
    id: uid(),
    tipo: "DECLARACION_JURADA",
    numero: formatear("DJ", await siguiente("DJ")),
    fecha: data.fecha,
    fechaVencimiento: data.fecha,
    ocId: oc.id,
    ocNumero: oc.numero,
    reqId: oc.reqId,
    reqNumero: oc.reqNumero,
    proveedor: data.nombreVendedor.trim().toUpperCase(),
    ruc: data.dniVendedor,
    subtotal: oc.subtotal,
    igv: 0,
    total: oc.subtotal,
    estadoPago: "POR_PAGAR",
    ...pagoDesdeOC(oc),
    motivoSinComprobante: data.motivoSinComprobante.trim(),
    djEstado: "APROBADA",
    aprobadoPor,
    historial: [evento(rol, "Declaración jurada aprobada", aprobadoPor)],
  };
  escribir(KEYS.FACTURAS, [dj, ...getFacturas()]);
  cerrarProcesoOC(oc, `DJ ${dj.numero}`, rol);
  return dj;
}

/** Origen de la OC según la fuente elegida (Caja General, Caja Chica, Fondo de Reserva, Préstamo, Crédito, Otros). */
export const cuentaOrigenDeCaja = (caja: string): CuentaOrigenPago => {
  switch (nombreCaja(caja)) {
    case "CAJA CHICA":
      return "caja_chica";
    case "FONDO DE RESERVA":
      return "fondo_reserva";
    case "PRÉSTAMO":
      return "prestamo";
    case "CRÉDITO":
      return "credito";
    case "OTROS":
      return "otros";
    default:
      return /chica/i.test(caja) ? "caja_chica" : /reserva/i.test(caja) ? "fondo_reserva" : "caja_general";
  }
};

/**
 * Marcar PAGADA pide la caja de la que salió el dinero y, si el total pasa S/ 2,000 o el proveedor tiene RUC,
 * la bancarización. Revertir a POR PAGAR la quita.
 */
export function marcarPago(id: string, pagada: boolean, rol: Rol, caja?: string, bancarizacion?: Bancarizacion): void {
  const errCaja = pagada ? errorCaja(caja) : null;
  if (errCaja) throw new ErpError(errCaja);
  const fac = getFacturas().find((f) => f.id === id);
  const doc = fac ? montoDocumento(fac.netoPagar ?? fac.total, fac.moneda, fac.tipoCambio, fac.totalUsd) : undefined;
  const b = pagada && bancarizacion ? validarBancarizacion({ ...bancarizacion, caja: caja ?? "" }, doc?.monto, doc?.enDolares ?? false, [id]) : undefined;
  if (pagada && fac && !b && requiereBancarizacion(fac.netoPagar ?? fac.total, fac.ruc))
    throw new ErpError(`Registre la bancarización: el pago supera S/ ${TOPE_BANCARIZACION} o el proveedor tiene RUC.`);
  escribir(
    KEYS.FACTURAS,
    getFacturas().map((f) =>
      f.id === id
        ? {
            ...f,
            estadoPago: pagada ? ("PAGADA" as const) : ("POR_PAGAR" as const),
            caja: pagada ? caja?.trim() : undefined,
            bancarizacion: b,
            historial: [...f.historial, evento(rol, pagada ? "Marcada como PAGADA" : "Revertida a POR PAGAR", pagada ? (b ? textoBancarizacion(b) : `Desde ${caja?.trim()}`) : undefined)],
          }
        : f
    )
  );
}

// ---------------------------------------------------------------------
// 6. GUÍA DE REMISIÓN (archivo vinculado a FACTURA / OC)
// ---------------------------------------------------------------------

export const MAX_ARCHIVO = 1.5 * 1024 * 1024;

export function crearGuia(
  data: Pick<Guia, "numero" | "fecha" | "facturaId" | "archivoNombre" | "archivoTipo" | "archivoDataUrl">,
  rol: Rol
): Guia {
  const fac = getFacturas().find((f) => f.id === data.facturaId);
  if (!fac || fac.tipo !== "FACTURA") throw new ErpError("Seleccione una factura.");
  const previa = getGuias().find((g) => g.facturaId === fac.id);
  if (previa && previa.estado !== "OBSERVADA") throw new ErpError("Esta factura ya tiene guía.");
  if (!data.numero.trim()) throw new ErpError("Ingrese el Nro de guía de remisión.");
  if (!data.archivoDataUrl) throw new ErpError("Adjunte la guía escaneada (PDF o imagen).");
  const guia: Guia = {
    ...data,
    numero: data.numero.trim().toUpperCase(),
    id: uid(),
    facturaNumero: fac.numero,
    ocId: fac.ocId,
    ocNumero: fac.ocNumero,
    reqId: fac.reqId,
    estado: "PENDIENTE_VB",
    historial: [
      ...(previa ? previa.historial : []),
      evento(rol, previa ? "Guía reemplazada tras observación" : "Guía de remisión cargada", data.archivoNombre),
    ],
  };
  escribir(KEYS.GUIAS, [guia, ...getGuias().filter((g) => g.id !== previa?.id)]);
  actualizarOC(fac.ocId, (o) => ({
    ...o,
    estado: "EN_GUIA",
    historial: [...o.historial, evento(rol, "Guía de remisión cargada", guia.numero)],
  }));
  return guia;
}

// ---------------------------------------------------------------------
// 7. ALMACÉN: VISTO BUENO FINAL
// ---------------------------------------------------------------------

export function darVistoBueno(ocId: string, vb: Omit<VistoBueno, "fecha">, rol: Rol): void {
  if (rol !== "ALMACEN" && rol !== "GERENCIA") throw new ErpError("Solo ALMACÉN puede dar el visto bueno de ingreso.");
  if (!vb.recibidoPor.trim()) throw new ErpError("Indique quién recibió la mercadería.");
  const oc = getOrdenes().find((o) => o.id === ocId);
  if (!oc || oc.estado !== "EN_GUIA") throw new ErpError("La OC no está lista para visto bueno.");
  const ahora = new Date().toISOString();
  const sede = sedeIngresoOC(oc);
  actualizarOC(ocId, (o) => ({
    ...o,
    estado: "FINALIZADA",
    vistoBueno: { ...vb, fecha: ahora },
    historial: [...o.historial, evento(rol, "Visto bueno de ingreso a almacén", `${vb.recibidoPor} · stock de ${sede}`)],
  }));
  const guia = getGuias().find((g) => g.ocId === ocId);
  ingresarStock(sede, itemsCostoOC(oc, oc.items), { tipo: "INGRESO", documento: [oc.numero, guia?.facturaNumero ?? "", guia ? `GR ${guia.numero}` : ""].filter(Boolean).join(" · ") });
  escribir(
    KEYS.GUIAS,
    getGuias().map((g) =>
      g.ocId === ocId
        ? { ...g, estado: "CONFORME" as const, historial: [...g.historial, evento(rol, "Conforme en almacén")] }
        : g
    )
  );
  actualizarProcesado(oc.reqId, (r) => ({
    ...r,
    estado: "FINALIZADO",
    historial: [...r.historial, evento(rol, "FINALIZADO · Ingreso a almacén conforme", vb.observaciones || undefined)],
  }));
}

export function observarIngreso(ocId: string, motivo: string, rol: Rol): void {
  if (!motivo.trim()) throw new ErpError("Indique el motivo de la observación.");
  const oc = getOrdenes().find((o) => o.id === ocId);
  if (!oc) throw new ErpError("OC no encontrada.");
  actualizarOC(ocId, (o) => ({
    ...o,
    historial: [...o.historial, evento(rol, "Ingreso observado por Almacén", motivo)],
  }));
  escribir(
    KEYS.GUIAS,
    getGuias().map((g) =>
      g.ocId === ocId
        ? { ...g, estado: "OBSERVADA" as const, historial: [...g.historial, evento(rol, "Observada", motivo)] }
        : g
    )
  );
}

// ---------------------------------------------------------------------
// PLANILLA: maestro de trabajadores
// ---------------------------------------------------------------------

export const TIPOS_SUELDO: Record<TipoSueldo, { label: string; divisor: number }> = {
  DIARIO: { label: "Diario", divisor: 1 },
  SEMANAL: { label: "Semanal", divisor: 6 }, // 6 días laborables
  QUINCENAL: { label: "Quincenal", divisor: 13 }, // 13 días laborables
  MENSUAL: { label: "Mensual", divisor: 26 }, // 26 días laborables
  POR_HORA: { label: "Por hora", divisor: 1 / 8 }, // sueldo = S/ por hora; diario = hora × jornada (la planilla usa la jornada del periodo)
  POR_CONTRATO: { label: "Por contrato", divisor: 30 }, // contratistas: no entran a la planilla del periodo
};

/**
 * Frecuencia de pago = la del tipo de sueldo (regla Williams 2026-11-19): sueldo MENSUAL se paga en la planilla
 * del mes; diario, semanal, quincenal y por hora, en la planilla de la semana. Ya no se elige aparte en la ficha,
 * así no se contradicen (antes un sueldo diario podía quedar con pago mensual).
 */
export const frecuenciaPagoDe = (t: Pick<Trabajador, "tipoSueldo">): FrecuenciaPago => (t.tipoSueldo === "MENSUAL" ? "MENSUAL" : "SEMANAL");

/** Planilla MENSUAL (frecuencia de pago mensual): el mes son 27 días (sueldo diario = mensual / 27). */
export const DIAS_PERIODO_MENSUAL = 27;

/** Divisor del sueldo diario: sueldo mensual (pago mensual) = 27 días; el resto, el de su tipo de sueldo. */
export const divisorSueldo = (t: Pick<Trabajador, "tipoSueldo">): number =>
  frecuenciaPagoDe(t) === "MENSUAL" ? DIAS_PERIODO_MENSUAL : (TIPOS_SUELDO[t.tipoSueldo] ?? TIPOS_SUELDO.DIARIO).divisor;

export const AFP_OPTIONS: Record<TipoAfp, { label: string; porc: number }> = {
  AFP_INTEGRA: { label: "AFP Integra", porc: 10 },
  AFP_PRIMA: { label: "AFP Prima", porc: 10 },
  AFP_HABITAT: { label: "AFP Habitat", porc: 10 },
  AFP_PROFUTURO: { label: "AFP Profuturo", porc: 10 },
  ONP: { label: "ONP", porc: 10 },
  SIN: { label: "Sin descuento / Recibo por Honorarios", porc: 0 },
};

export const trabajadorVacio = (): Trabajador => ({
  id: "",
  nombre: "",
  dni: "",
  cargo: "Operario",
  fechaIngreso: hoy(),
  sueldo: 80,
  tipoSueldo: "DIARIO",
  afpTipo: "AFP_INTEGRA",
  afpPorcentaje: AFP_OPTIONS.AFP_INTEGRA.porc,
  activo: true,
});

const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Completa registros antiguos (sin fechaIngreso / afpTipo / tipoSueldo) para que no rompan la UI. */
function normalizarTrabajador(t: Partial<Trabajador>): Trabajador {
  const base = trabajadorVacio();
  const tipoSueldo = t.tipoSueldo && t.tipoSueldo in TIPOS_SUELDO ? t.tipoSueldo : base.tipoSueldo;
  const afpTipo = t.afpTipo && t.afpTipo in AFP_OPTIONS ? t.afpTipo : base.afpTipo;
  const afpPorcentaje = Number(t.afpPorcentaje);
  const sueldo = Number(t.sueldo);
  return {
    id: String(t.id ?? "").trim(),
    nombre: String(t.nombre ?? "").trim(),
    dni: String(t.dni ?? "").trim(),
    cargo: String(t.cargo ?? "").trim() || base.cargo,
    fechaIngreso: typeof t.fechaIngreso === "string" && FECHA_RE.test(t.fechaIngreso) ? t.fechaIngreso : "",
    sueldo: Number.isFinite(sueldo) && sueldo >= 0 ? sueldo : base.sueldo,
    tipoSueldo,
    frecuenciaPago: tipoSueldo === "MENSUAL" ? "MENSUAL" : "SEMANAL", // siempre igual al tipo de sueldo
    afpTipo,
    afpPorcentaje: Number.isFinite(afpPorcentaje) && afpPorcentaje >= 0 ? afpPorcentaje : AFP_OPTIONS[afpTipo].porc,
    activo: t.activo !== false,
    ...fichaOpcional(t),
  };
}

const CAMPOS_FICHA_TEXTO = [
  "sede",
  "areaTrabajo",
  "nroAfiliacion",
  "direccion",
  "celular",
  "email",
  "emergenciaNombre",
  "emergenciaParentesco",
  "emergenciaCelular",
  "observacionesMedicas",
  "motivoBaja",
  "empresa",
  "formaPagoContrato",
  "bancoNombre",
  "bancoNumeroCuenta",
  "bancoCci",
  "bancoTitular",
  "nombres",
  "apellidoPaterno",
  "apellidoMaterno",
  "dniVerificadoAt",
] as const;
export const SERVICIOS_CONTRATISTA: Record<ServicioContratista, string> = {
  ASESORIA: "Asesoría",
  TRAMITE: "Trámite",
  CONSTRUCCION: "Construcción",
  IMPLEMENTACION: "Implementación",
  OTRO: "Otro",
};
export const FORMAS_PAGO_CONTRATISTA = ["AL CONTADO", "ADELANTO + SALDO", "POR AVANCE", "MENSUAL", "AL TÉRMINO"];
export const ESTADOS_CIVILES: EstadoCivil[] = ["SOLTERO", "CASADO", "CONVIVIENTE", "DIVORCIADO", "VIUDO"];

/** Campos opcionales de la ficha: se conservan solo si tienen valor (los registros antiguos no los tienen). */
function fichaOpcional(t: Partial<Trabajador>): Partial<Trabajador> {
  const r: Partial<Trabajador> = {};
  CAMPOS_FICHA_TEXTO.forEach((k) => {
    const v = typeof t[k] === "string" ? (t[k] as string).trim() : "";
    if (v) r[k] = v;
  });
  if (typeof t.fechaNacimiento === "string" && FECHA_RE.test(t.fechaNacimiento)) r.fechaNacimiento = t.fechaNacimiento;
  if (typeof t.fechaBaja === "string" && FECHA_RE.test(t.fechaBaja)) r.fechaBaja = t.fechaBaja;
  if (t.estadoCivil && ESTADOS_CIVILES.includes(t.estadoCivil)) r.estadoCivil = t.estadoCivil;
  if (t.esContratista === true) r.esContratista = true;
  if (t.bancoNombre && (t.bancoTipoCuenta === "Ahorros" || t.bancoTipoCuenta === "Corriente")) r.bancoTipoCuenta = t.bancoTipoCuenta;
  if (typeof t.ruc === "string" && /^\d{11}$/.test(t.ruc.trim())) r.ruc = t.ruc.trim();
  if (t.tipoServicio && t.tipoServicio in SERVICIOS_CONTRATISTA) r.tipoServicio = t.tipoServicio;
  if (typeof t.fechaFinContrato === "string" && FECHA_RE.test(t.fechaFinContrato)) r.fechaFinContrato = t.fechaFinContrato;
  const hijos = Number(t.nroHijos);
  if (t.nroHijos !== undefined && t.nroHijos !== null && Number.isInteger(hijos) && hijos >= 0) r.nroHijos = hijos;
  return r;
}

/** Edad en años cumplidos a la fecha de hoy. */
export function edad(fechaNacimiento?: string): number | null {
  if (!fechaNacimiento || !FECHA_RE.test(fechaNacimiento)) return null;
  const [y, m, d] = fechaNacimiento.split("-").map(Number);
  const [hy, hm, hd] = hoy().split("-").map(Number);
  const e = hy - y - (hm < m || (hm === m && hd < d) ? 1 : 0);
  return e >= 0 ? e : null;
}

export const BANCOS = ["BCP", "BBVA", "Interbank", "Scotiabank", "Banco de la Nación", "Caja Arequipa", "Caja Cusco", "Mibanco", "BanBif", "Otro"];

/** "BCP · Ahorros · N° 21512345678 · CCI 00221500… · Titular X" (boletas y planilla). */
export const cuentaBancariaTxt = (t: Pick<Trabajador, "bancoNombre" | "bancoTipoCuenta" | "bancoNumeroCuenta" | "bancoCci" | "bancoTitular"> | undefined): string =>
  t?.bancoNombre
    ? [t.bancoNombre, t.bancoTipoCuenta ?? "Ahorros", t.bancoNumeroCuenta && `N° ${t.bancoNumeroCuenta}`, t.bancoCci && `CCI ${t.bancoCci}`, t.bancoTitular && `Titular: ${t.bancoTitular}`].filter(Boolean).join(" · ")
    : "";

export const getTrabajadores = (): Trabajador[] =>
  leer<Partial<Trabajador>[]>(KEYS.TRABAJADORES, []).map(normalizarTrabajador).filter((t) => t.id);

/** Hook reactivo del maestro de trabajadores, siempre normalizado. */
export function useTrabajadores(): Trabajador[] {
  const raw = useStore<Partial<Trabajador>[]>(KEYS.TRABAJADORES, []);
  return useMemo(() => raw.map(normalizarTrabajador).filter((t) => t.id), [raw]);
}

function validarTrabajador(t: Trabajador): void {
  if (!t.id) throw new ErpError("Ingrese el N° de huella.");
  if (!t.nombre) throw new ErpError("Ingrese el nombre completo.");
  if (t.dni && !/^\d{8}$/.test(t.dni)) throw new ErpError("El DNI debe tener 8 dígitos.");
  if (t.bancoNumeroCuenta && !/^\d{6,20}$/.test(t.bancoNumeroCuenta)) throw new ErpError("N° de cuenta inválido: solo números (sin guiones).");
  if (t.bancoCci && !/^\d{20}$/.test(t.bancoCci)) throw new ErpError("El CCI debe tener 20 dígitos (solo números).");
  if ((t.bancoNumeroCuenta || t.bancoCci) && !t.bancoNombre) throw new ErpError("Seleccione el banco de la cuenta.");
  if (!t.fechaIngreso || !FECHA_RE.test(t.fechaIngreso)) throw new ErpError("Ingrese la fecha de ingreso.");
  if (t.fechaIngreso > hoy() && !esContratista(t)) throw new ErpError("La fecha de ingreso no puede ser futura."); // un contrato puede empezar después
  if (!(t.tipoSueldo in TIPOS_SUELDO)) throw new ErpError("Seleccione el tipo de sueldo.");
  if (!(t.sueldo > 0)) throw new ErpError("El sueldo debe ser mayor a 0.");
  if (!(t.afpTipo in AFP_OPTIONS)) throw new ErpError("Seleccione el sistema de pensiones.");
  if (!(t.afpPorcentaje >= 0 && t.afpPorcentaje <= 100)) throw new ErpError("El % de descuento debe estar entre 0 y 100.");
  if (t.fechaNacimiento && t.fechaNacimiento >= hoy()) throw new ErpError("La fecha de nacimiento debe ser pasada.");
  const e = edad(t.fechaNacimiento);
  if (t.fechaNacimiento && (e === null || e < 14 || e > 100)) throw new ErpError("Revise la fecha de nacimiento (edad entre 14 y 100 años).");
  if (t.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t.email)) throw new ErpError("Correo electrónico inválido.");
  if (t.celular && !/^\+?\d[\d\s-]{6,14}$/.test(t.celular)) throw new ErpError("Celular inválido.");
  if (t.emergenciaCelular && !/^\+?\d[\d\s-]{6,14}$/.test(t.emergenciaCelular)) throw new ErpError("Celular de emergencia inválido.");
}

/**
 * Crea o actualiza un trabajador. `idOriginal` es el N° de huella antes de editar
 * (permite corregirlo sin duplicar el registro).
 */
export function guardarTrabajador(data: Trabajador, idOriginal?: string): Trabajador {
  const t = normalizarTrabajador({ ...data, nombre: data.nombre.toUpperCase() });
  if (t.afpTipo === "SIN") t.afpPorcentaje = 0;
  validarTrabajador(t);
  const lista = getTrabajadores();
  const otros = lista.filter((x) => x.id !== (idOriginal ?? t.id));
  if (otros.some((x) => x.id === t.id)) throw new ErpError(`El N° de huella ${t.id} ya está asignado a otro trabajador.`);
  const mismoDni = t.dni ? otros.find((x) => x.dni === t.dni) : undefined;
  if (mismoDni) throw new ErpError(`Este DNI ya está registrado como ${mismoDni.nombre}.`);
  const i = lista.findIndex((x) => x.id === (idOriginal ?? t.id));
  if (i >= 0) lista[i] = t;
  else lista.push(t);
  escribir(KEYS.TRABAJADORES, lista);
  return t;
}

/**
 * Alta / baja sin revalidar el resto de datos (permite dar de baja a un trabajador incompleto).
 * Al dar de baja se guardan fecha y motivo; al reactivar se limpian.
 */
export function cambiarEstadoTrabajador(id: string, activo: boolean, baja?: { fecha: string; motivo: string }): void {
  const lista = getTrabajadores();
  if (!lista.some((t) => t.id === id)) throw new ErpError("Trabajador no encontrado.");
  if (!activo && baja) {
    if (!FECHA_RE.test(baja.fecha)) throw new ErpError("Indique la fecha de baja.");
    if (!baja.motivo.trim()) throw new ErpError("Indique el motivo de la baja.");
  }
  escribir(
    KEYS.TRABAJADORES,
    lista.map((t) => {
      if (t.id !== id) return t;
      if (activo) {
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { fechaBaja, motivoBaja, ...resto } = t;
        return { ...resto, activo: true };
      }
      return { ...t, activo: false, ...(baja ? { fechaBaja: baja.fecha, motivoBaja: baja.motivo.trim() } : {}) };
    })
  );
}

export function eliminarTrabajador(id: string): void {
  escribir(KEYS.TRABAJADORES, getTrabajadores().filter((t) => t.id !== id));
}

// ---------------------------------------------------------------------
// Contratistas en el maestro (no entran a la planilla diaria)
// ---------------------------------------------------------------------

/** Contratista: marcado como tal, con cargo "Contratista" o pago POR CONTRATO. */
export const esContratista = (t: Pick<Trabajador, "esContratista" | "cargo" | "tipoSueldo">): boolean =>
  t.esContratista === true || (t.cargo ?? "").trim().toUpperCase() === "CONTRATISTA" || t.tipoSueldo === "POR_CONTRATO";

/** Siguiente N° para un contratista nuevo: C1, C2... (no choca con las huellas del reloj). */
export function siguienteIdContratista(lista: Trabajador[] = getTrabajadores()): string {
  const max = lista.reduce((m, t) => Math.max(m, /^C(\d+)$/i.test(t.id) ? Number(t.id.slice(1)) : 0), 0);
  return `C${max + 1}`;
}

export interface DatosContratista {
  nombre: string;
  documento: string; // DNI (8) o RUC (11)
  tipoServicio: ServicioContratista;
  empresa: string;
  monto: number;
  sede: string;
  fechaInicio: string;
  fechaFin: string;
  formaPago: string;
}

/** Registra o edita un contratista en el mismo maestro de trabajadores (esContratista = true). */
export function guardarContratista(d: DatosContratista, idOriginal?: string): Trabajador {
  const doc = d.documento.trim();
  if (!d.nombre.trim()) throw new ErpError("Ingrese el nombre del contratista.");
  if (doc && !/^\d{8}$/.test(doc) && !/^\d{11}$/.test(doc)) throw new ErpError("DNI (8 dígitos) o RUC (11 dígitos) inválido.");
  if (doc.length === 11 && !rucValido(doc)) throw new ErpError("RUC inválido (dígito verificador).");
  exigirRucSunat(doc, "del contratista");
  if (!(d.tipoServicio in SERVICIOS_CONTRATISTA)) throw new ErpError("Seleccione el tipo de servicio.");
  if (!(Number(d.monto) > 0)) throw new ErpError("El monto contratado debe ser mayor a 0.");
  if (!FECHA_RE.test(d.fechaInicio)) throw new ErpError("Indique la fecha de inicio.");
  if (d.fechaFin && (!FECHA_RE.test(d.fechaFin) || d.fechaFin < d.fechaInicio)) throw new ErpError("La fecha de fin debe ser posterior al inicio.");
  const lista = getTrabajadores();
  const anterior = idOriginal ? lista.find((t) => t.id === idOriginal) : undefined;
  const base: Trabajador = anterior ?? { ...trabajadorVacio(), id: siguienteIdContratista(lista), afpTipo: "SIN", afpPorcentaje: 0 };
  return guardarTrabajador(
    {
      ...base,
      nombre: d.nombre,
      dni: doc.length === 8 ? doc : doc ? "" : base.dni,
      ruc: doc.length === 11 ? doc : undefined,
      cargo: "Contratista",
      esContratista: true,
      tipoServicio: d.tipoServicio,
      empresa: d.empresa.trim() || undefined,
      sueldo: Math.round(Number(d.monto) * 100) / 100,
      tipoSueldo: "POR_CONTRATO",
      sede: d.sede || undefined,
      fechaIngreso: d.fechaInicio,
      fechaFinContrato: d.fechaFin || undefined,
      formaPagoContrato: d.formaPago || undefined,
    },
    idOriginal
  );
}

// ---------------------------------------------------------------------
// Duplicados del reloj (ej. "LIZBETH CAHUANA 1" creado con otra huella)
// ---------------------------------------------------------------------

export const getAliasHuellas = (): AliasHuellas => leer<AliasHuellas>(KEYS.HUELLAS_ALIAS, {});

const nombreBase = (n: string) =>
  n
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/\s+\d+$/, "")
    .replace(/\s+/g, " ")
    .trim();

export interface Duplicado {
  duplicado: Trabajador; // el que sobra
  original: Trabajador; // el que se conserva
  motivo: string;
}

/**
 * Posibles duplicados: mismo DNI, o mismo nombre sin el número final ("LIZBETH CAHUANA 1" = "LIZBETH CAHUANA").
 * Se propone conservar el registro completo (con fecha de ingreso) y quitar el incompleto.
 */
export function detectarDuplicados(lista: Trabajador[]): Duplicado[] {
  const r: Duplicado[] = [];
  const vistos = new Set<string>();
  const peso = (t: Trabajador) => (t.fechaIngreso ? 2 : 0) + (t.dni ? 1 : 0) + (/\s\d+$/.test(t.nombre) ? 0 : 1);
  lista.forEach((a, i) =>
    lista.slice(i + 1).forEach((b) => {
      const mismoDni = !!a.dni && a.dni === b.dni;
      const mismoNombre = nombreBase(a.nombre) === nombreBase(b.nombre) && nombreBase(a.nombre) !== "";
      if (!mismoDni && !mismoNombre) return;
      const [original, duplicado] = peso(a) >= peso(b) ? [a, b] : [b, a];
      if (vistos.has(duplicado.id)) return;
      vistos.add(duplicado.id);
      r.push({ duplicado, original, motivo: mismoDni ? `mismo DNI ${a.dni}` : "mismo nombre" });
    })
  );
  // Creado desde el reloj con nombre corto ("DARWIN 27") y sin ficha: si sus palabras están en el nombre de UN solo
  // trabajador con ficha ("DARWIN MIGUEL DIAZ ARAPA"), es la misma persona con otra huella.
  const palabras = (n: string) => nombreBase(n).replace(/[^A-Z ]/g, " ").split(/\s+/).filter((w) => w.length >= 3);
  lista
    .filter((a) => !a.fechaIngreso && !vistos.has(a.id) && palabras(a.nombre).length > 0)
    .forEach((a) => {
      const pa = palabras(a.nombre);
      const cands = lista.filter((b) => b.id !== a.id && !!b.fechaIngreso && pa.every((w) => palabras(b.nombre).includes(w)));
      if (cands.length !== 1 || vistos.has(cands[0].id)) return;
      vistos.add(a.id);
      r.push({ duplicado: a, original: cands[0], motivo: `"${a.nombre}" (reloj) está en "${cands[0].nombre}"` });
    });
  return r;
}

/**
 * Quita el duplicado y recuerda que su huella es del trabajador original: las próximas importaciones
 * del reloj suman esa huella al original en vez de volver a crear el duplicado.
 */
export function unirDuplicado(duplicadoId: string, originalId: string): void {
  const lista = getTrabajadores();
  if (!lista.some((t) => t.id === duplicadoId) || !lista.some((t) => t.id === originalId)) throw new ErpError("Trabajador no encontrado.");
  if (duplicadoId === originalId) throw new ErpError("Elija dos trabajadores distintos.");
  const alias = getAliasHuellas();
  // Si otras huellas apuntaban al duplicado, ahora apuntan al original
  const nuevo: AliasHuellas = Object.fromEntries(Object.entries(alias).map(([h, t]) => [h, t === duplicadoId ? originalId : t]));
  nuevo[duplicadoId] = originalId;
  escribir(KEYS.HUELLAS_ALIAS, nuevo);
  escribir(KEYS.TRABAJADORES, lista.filter((t) => t.id !== duplicadoId));
}

/** Importar asistencia › "Vincular": la huella del reloj es de este trabajador (se recuerda para las próximas importaciones). */
export function vincularHuella(huella: string, trabajadorId: string): void {
  if (!getTrabajadores().some((t) => t.id === trabajadorId)) throw new ErpError("Trabajador no encontrado.");
  if (!huella.trim()) throw new ErpError("Huella inválida.");
  escribir(KEYS.HUELLAS_ALIAS, { ...getAliasHuellas(), [huella.trim()]: trabajadorId });
}

/** Quita el vínculo guardado de una huella (vuelve a unirse por N° de huella o por nombre). */
export function desvincularHuella(huella: string): void {
  const alias = { ...getAliasHuellas() };
  delete alias[huella];
  escribir(KEYS.HUELLAS_ALIAS, alias);
}

/** Registra en bloque los N° de huella que llegan del reloj y aún no existen. Devuelve cuántos se crearon. */
export function registrarDesdeAsistencia(nuevos: { id: string; nombre: string }[]): number {
  const lista = getTrabajadores();
  const alias = getAliasHuellas();
  let n = 0;
  nuevos.forEach(({ id, nombre }) => {
    if (!id || alias[id] || lista.some((t) => t.id === id)) return; // huella unida a otro trabajador: no se recrea
    // fechaIngreso vacía: se completa al editar el trabajador
    lista.push({ ...trabajadorVacio(), id, nombre: nombre.toUpperCase() || `TRABAJADOR ${id}`, fechaIngreso: "" });
    n++;
  });
  if (n > 0) escribir(KEYS.TRABAJADORES, lista);
  return n;
}

// ---------------------------------------------------------------------
// PLANILLA: asistencia por periodo (DÍAS / TARD.)
// Solo se modifica con dos funciones de Supabase (security definer):
//   importar_asistencia()        -> origen_edicion = 'RELOJ'   (Importar asistencia)
//   editar_asistencia_creador()  -> origen_edicion = 'CREADOR' (Módulo Creador, rol creador/admin)
// Escribir la tabla directamente está bloqueado por RLS (error 42501).
// ---------------------------------------------------------------------

export const MSG_ASISTENCIA_BLOQUEADA = "Solo editable desde Módulo Creador / Importar Asistencia";

/** "  semana 14 -  abril 2026 " -> "SEMANA 14 - ABRIL 2026" (igual que en SQL). */
export const normalizarPeriodo = (p: string): string => p.trim().replace(/\s+/g, " ").toUpperCase();

export const idAsistencia = (periodo: string, trabajador: string): string => `${normalizarPeriodo(periodo)}|${trabajador.trim()}`;

function errorAsistencia(error: { code?: string; message: string }): ErpError {
  if (error.code === "PGRST202" || /could not find the function/i.test(error.message))
    return new ErpError("Falta la función de asistencia en Supabase: ejecute supabase/fix_asistencia.sql.");
  return new ErpError(error.message);
}

/** Importar asistencia (reloj): guarda DÍAS, HORAS y TARD. del periodo con origen RELOJ. */
export async function importarAsistenciaReloj(
  periodo: string,
  filas: { trabajador: string; dias: number; horas: number; tardanzas: number; detalle?: Record<string, string[]> }[]
): Promise<number> {
  const p = normalizarPeriodo(periodo);
  if (!p) throw new ErpError("Indique el periodo antes de importar.");
  if (filas.length === 0) throw new ErpError("No hay asistencia para guardar.");
  const { data, error } = await createClient().rpc("importar_asistencia", { p_periodo: p, p_filas: filas });
  if (error) throw errorAsistencia(error);
  await recargar(KEYS.ASISTENCIA);
  return Number(data);
}

/** Contraseña para agregar días justificados (la base la vuelve a validar). */
export const CLAVE_JUSTIFICAR = PIN_ERP;

/**
 * Asistencia importada › agregar días JUSTIFICADOS (solo agrega, nunca quita). Cada día justificado
 * cuenta como día asistido en el sueldo. Función justificar_asistencia (SQL 20270104_asistencia_justificados.sql).
 */
export async function justificarAsistencia(periodo: string, trabajador: string, fechas: string[], motivo: string, clave: string): Promise<number> {
  const p = normalizarPeriodo(periodo);
  if (!p) throw new ErpError("Indique el periodo.");
  if (clave !== CLAVE_JUSTIFICAR) throw new ErpError("Contraseña de edición incorrecta.");
  if (!fechas.length) throw new ErpError("Marque al menos un día para justificar.");
  if (!motivo.trim()) throw new ErpError("Escriba el motivo de la justificación.");
  const { data, error } = await createClient().rpc("justificar_asistencia", {
    p_periodo: p,
    p_trabajador: trabajador,
    p_fechas: fechas,
    p_motivo: motivo.trim(),
    p_clave: clave,
  });
  if (error) {
    if (error.code === "PGRST202" || /could not find the function/i.test(error.message))
      throw new ErpError("Falta la función en Supabase: ejecute supabase/migrations/20270104_asistencia_justificados.sql.");
    throw new ErpError(error.message);
  }
  await recargar(KEYS.ASISTENCIA);
  return Number(data);
}

/** Módulo Creador: edición manual de DÍAS y TARD. (la base valida que el rol sea creador / admin). */
export async function editarAsistenciaCreador(periodo: string, trabajador: string, dias: number, tardanzas: number): Promise<void> {
  const p = normalizarPeriodo(periodo);
  if (!p) throw new ErpError("Indique el periodo.");
  if (!Number.isInteger(dias) || dias < 0 || dias > 31) throw new ErpError("Días debe ser un entero entre 0 y 31.");
  if (!Number.isInteger(tardanzas) || tardanzas < 0 || tardanzas > dias) throw new ErpError("Tardanzas debe ser un entero entre 0 y los días trabajados.");
  const { error } = await createClient().rpc("editar_asistencia_creador", {
    p_periodo: p,
    p_trabajador: trabajador,
    p_dias: dias,
    p_tardanzas: tardanzas,
  });
  if (error) throw errorAsistencia(error);
  await recargar(KEYS.ASISTENCIA);
}

// ---------------------------------------------------------------------
// COMPRAS DIRECTAS -> ingreso a STOCK de almacén
// ---------------------------------------------------------------------

export const getProveedores = () => leer<Proveedor[]>(KEYS.PROVEEDORES, []);
export const getCompras = () => leer<Compra[]>(KEYS.COMPRAS, []);
export const getStock = () => leer<StockItem[]>(KEYS.STOCK, []);

export function crearProveedor(data: Pick<Proveedor, "razonSocial" | "ruc"> & Partial<Pick<Proveedor, "tipoDoc" | "nombres" | "apellidoPaterno" | "apellidoMaterno" | "dniVerificadoAt">>): Proveedor {
  const razonSocial = data.razonSocial.trim().toUpperCase();
  const ruc = data.ruc.trim();
  // 8 dígitos = persona natural con DNI (verificado en RENIEC o a mano); si no, RUC validado en SUNAT
  const esDni = data.tipoDoc === "DNI" || (!data.tipoDoc && /^\d{8}$/.test(ruc));
  if (!razonSocial) throw new ErpError(esDni ? "Ingrese los nombres y apellidos del proveedor." : "Ingrese la razón social del proveedor.");
  if (esDni) {
    if (!/^\d{8}$/.test(ruc)) throw new ErpError("El DNI debe tener 8 dígitos.");
  } else {
    if (!rucValido(ruc)) throw new ErpError("RUC inválido (11 dígitos con dígito verificador correcto).");
    exigirRucSunat(ruc, "del proveedor");
  }
  const lista = getProveedores();
  const dup = lista.find((p) => p.ruc === ruc);
  if (dup) throw new ErpError(esDni ? `Este DNI ya está registrado como ${dup.razonSocial}.` : `El RUC ${ruc} ya está registrado.`);
  const prov: Proveedor = esDni
    ? {
        id: uid(),
        razonSocial,
        ruc,
        tipoDoc: "DNI",
        nombres: data.nombres?.trim().toUpperCase() || undefined,
        apellidoPaterno: data.apellidoPaterno?.trim().toUpperCase() || undefined,
        apellidoMaterno: data.apellidoMaterno?.trim().toUpperCase() || undefined,
        dniVerificadoAt: data.dniVerificadoAt || undefined,
      }
    : { id: uid(), razonSocial, ruc };
  escribir(KEYS.PROVEEDORES, [...lista, prov].sort((a, b) => a.razonSocial.localeCompare(b.razonSocial)));
  return prov;
}

/**
 * Almacén según el índice único de la base (idx_almacen_stock_producto_sede_unico): todo lo que diga "Aqp" o
 * "Arequipa" es Taller Principal Aqp y todo lo que diga "Secocha" es Sucursal Secocha.
 */
const almacenIndice = (sede: string): string => {
  const s = (sede ?? "").trim();
  if (/aqp|arequipa|taller principal/i.test(s)) return "Taller Principal Aqp";
  if (/secocha/i.test(s)) return "Sucursal Secocha";
  if (/abancay/i.test(s)) return "Sucursal Abancay";
  return sedeNormalizada(s);
};

/**
 * Clave de producto en stock: mismo almacén + mismo nombre (sin mayúsculas/espacios extra). La unidad NO entra:
 * la base solo admite UNA fila por producto y almacén (aunque la factura traiga "NIU" o "PZA" y el stock "UND");
 * si entrara la unidad se crearía una segunda fila y el servidor la rechaza (duplicate key).
 */
const claveStock = (sede: string, nombre: string, _unidad?: string): string => `${almacenIndice(sede)}|${normalizarNombre(nombre)}`;

// ---------------------------------------------------------------------
// KARDEX: cada movimiento de stock (ingreso por V°B°, salida por venta / producción, transferencia)
// ---------------------------------------------------------------------

export const getKardex = () => leer<MovimientoKardex[]>(KEYS.KARDEX, []);
export const getValesProduccion = () => leer<ValeProduccion[]>(KEYS.VALES_PRODUCCION, []);

/** Referencia del movimiento para el kardex. */
export type RefKardex = { tipo: TipoKardex; documento: string; chasis?: string; motivo?: string };

const usuarioActual = () => getSesion()?.usuario ?? "sistema";
/** Nombre real del usuario (para el historial): nombre completo, si no el nombre, si no el usuario. */
const nombreActual = () => {
  const s = getSesion();
  const nombre = s?.nombreCompleto || s?.nombre || "";
  return nombre && !nombre.includes("@") ? nombre : s?.usuario && !s.usuario.includes("@") ? s.usuario : "sistema";
};

function anotarKardex(movs: Omit<MovimientoKardex, "id" | "fecha" | "usuario">[]): void {
  if (!movs.length) return;
  const fecha = new Date().toISOString();
  const usuario = usuarioActual();
  escribir(KEYS.KARDEX, [...movs.map((m) => ({ ...m, id: uid(), fecha, usuario })), ...getKardex()]);
}

/** ¿El producto llegó a su stock mínimo? Solo los que tienen mínimo definido. */
export const bajoMinimo = (s: StockItem): boolean => typeof s.minimo === "number" && s.minimo > 0 && s.cantidad <= s.minimo;

/** Logística o Almacén fija (o quita, con 0) el stock mínimo de un producto en su sede. No cambia la cantidad. */
export function fijarStockMinimo(stockId: string, minimo: number): void {
  const rol = getSesion()?.rol as string | undefined;
  if (!rol || !["almacen", "logistica", "creador", "soporte"].includes(rol)) throw new ErpError("Solo Logística o Almacén fijan el stock mínimo.");
  if (!(Number.isFinite(minimo) && minimo >= 0)) throw new ErpError("El mínimo debe ser 0 o más.");
  const stock = getStock();
  const s = stock.find((x) => x.id === stockId);
  if (!s) throw new ErpError("Producto no encontrado en el stock.");
  if (minimo > 0) s.minimo = r2(minimo);
  else delete s.minimo;
  escribir(KEYS.STOCK, stock);
}

/**
 * Corrección de cantidad (conteo físico): Logística, Almacén o SOPORTE fijan la cantidad real de un producto en su sede.
 * Queda en el kardex como AJUSTE con su motivo y el usuario. No borra la fila ni el historial.
 */
export function ajustarCantidadStock(stockId: string, nueva: number, motivo: string): void {
  if (!puedeEditarAlmacen(getSesion())) throw new ErpError("Su usuario no puede corregir las cantidades del almacén.");
  if (!(Number.isFinite(nueva) && nueva >= 0)) throw new ErpError("La cantidad debe ser 0 o más.");
  const texto = motivo.trim();
  if (!texto) throw new ErpError("Escriba el motivo del ajuste (ej.: conteo físico, error de ingreso).");
  const stock = getStock();
  const e = stock.find((x) => x.id === stockId);
  if (!e) throw new ErpError("Producto no encontrado en el stock.");
  const antes = e.cantidad;
  const cantidad = r2(nueva);
  if (cantidad === antes) throw new ErpError("La cantidad no cambió.");
  e.cantidad = cantidad;
  e.actualizado = new Date().toISOString();
  escribir(KEYS.STOCK, stock);
  anotarKardex([{ sede: e.sede, stock_id: e.id, producto: e.nombre, unidad: e.unidad, tipo_movimiento: "AJUSTE", documento: "AJUSTE DE CANTIDAD", motivo: texto, cantidad: r2(cantidad - antes), saldo: cantidad }]);
}

/** Suma cantidades al stock de la sede (mismo producto + unidad) y actualiza el último costo sin IGV. */
function ingresarStock(sede: string, items: { nombre: string; unidad: string; cantidad: number; precioUnit: number }[], ref?: RefKardex): void {
  const ahora = new Date().toISOString();
  const stock = getStock();
  const movs: Omit<MovimientoKardex, "id" | "fecha" | "usuario">[] = [];
  // Solo productos del catálogo maestro (con su nombre oficial): valida todo antes de mover nada
  const oficiales = canonizarItems(items);
  oficiales.forEach((i) => {
    const nombre = i.nombre;
    const k = claveStock(sede, nombre, i.unidad);
    let existente = stock.find((s) => claveStock(s.sede, s.nombre, s.unidad) === k);
    if (existente) {
      // Misma fila aunque la unidad venga escrita distinto. Con producto del catálogo, la unidad es la del catálogo.
      existente.cantidad = r2(existente.cantidad + i.cantidad);
      if (i.productoId) existente.unidad = i.unidad;
      existente.costoUnit = i.precioUnit;
      existente.actualizado = ahora;
      if (i.productoId) Object.assign(existente, { productoId: i.productoId, sku: i.sku });
    } else {
      existente = { id: uid(), sede: sedeNormalizada(sede), nombre, unidad: i.unidad, cantidad: i.cantidad, costoUnit: i.precioUnit, actualizado: ahora, ...(i.productoId ? { productoId: i.productoId, sku: i.sku } : {}) };
      stock.push(existente);
    }
    if (ref) movs.push({ sede, stock_id: existente.id, producto: nombre, unidad: existente.unidad, tipo_movimiento: ref.tipo, documento: ref.documento, chasis: ref.chasis, motivo: ref.motivo, cantidad: i.cantidad, saldo: existente.cantidad });
  });
  escribir(KEYS.STOCK, stock);
  anotarKardex(movs);
}

/**
 * Importa saldos de almacén (Excel "Current Balances"): si el producto ya existe en la sede se SUMA la cantidad
 * (no se duplica) y se conserva su último costo; si es nuevo entra con costo 0 ("Sin valorizar").
 * Cada producto deja un movimiento SALDO_INICIAL en el kardex. El mismo archivo no se puede importar dos veces.
 */
export function importarSaldosStock(productos: { nombre: string; unidad: string; sede: string; cantidad: number }[], documento: string): { nuevos: number; actualizados: number } {
  if (!productos.length) throw new ErpError("No hay productos para importar.");
  if (getKardex().some((k) => k.tipo_movimiento === "SALDO_INICIAL" && k.documento === documento))
    throw new ErpError(`El archivo "${documento}" ya fue importado: volver a importarlo duplicaría las cantidades.`);
  const ahora = new Date().toISOString();
  const stock = getStock();
  const movs: Omit<MovimientoKardex, "id" | "fecha" | "usuario">[] = [];
  let nuevos = 0;
  let actualizados = 0;
  // Todos los productos del archivo deben estar en el catálogo maestro (se avisa con la lista de los que faltan)
  canonizarItems(productos).forEach((p) => {
    const nombre = p.nombre;
    const cantidad = Math.max(0, Math.round(p.cantidad));
    let e = stock.find((s) => claveStock(s.sede, s.nombre, s.unidad) === claveStock(p.sede, nombre, p.unidad));
    if (e) {
      e.cantidad = r2(e.cantidad + cantidad);
      e.actualizado = ahora;
      actualizados++;
    } else {
      e = { id: uid(), sede: p.sede, nombre, unidad: p.unidad, cantidad, costoUnit: 0, actualizado: ahora };
      stock.push(e);
      nuevos++;
    }
    movs.push({ sede: p.sede, stock_id: e.id, producto: nombre, unidad: e.unidad, tipo_movimiento: "SALDO_INICIAL", documento, cantidad, saldo: e.cantidad });
  });
  escribir(KEYS.STOCK, stock);
  anotarKardex(movs);
  return { nuevos, actualizados };
}

/**
 * Catálogo › Importar Excel (Secocha, Williams 2026-12-14): los productos del Excel (ya creados en el catálogo) entran
 * al almacén con su cantidad. Costo = precio de compra de la factura sin IGV. Kardex: INGRESO con el nombre del archivo.
 * El mismo archivo no se ingresa dos veces (duplicaría las cantidades).
 */
export function ingresarCatalogoImportado(sede: string, items: { nombre: string; unidad: string; cantidad: number; precioCompraConIgv: number }[], documento: string): number {
  const filas = items.filter((i) => i.nombre.trim() && i.cantidad > 0);
  if (!filas.length) return 0;
  if (getKardex().some((k) => k.tipo_movimiento === "INGRESO" && k.documento === documento))
    throw new ErpError(`El archivo "${documento.replace(/^CATALOGO /, "")}" ya ingresó al almacén: volver a importarlo duplicaría las cantidades.`);
  ingresarStock(
    sede,
    filas.map((i) => ({ nombre: i.nombre, unidad: i.unidad, cantidad: r2(i.cantidad), precioUnit: costoAlmacen(i.precioCompraConIgv, true) })),
    { tipo: "INGRESO", documento, motivo: `Importación de catálogo desde Excel por ${usuarioActual()}` },
  );
  return filas.length;
}

/** Qué haría "Reemplazar todo el stock" con un Excel (vista previa, no escribe nada). */
export interface PlanReemplazo {
  /** Productos del Excel que quedan con su cantidad (existentes o nuevos). */
  aplicar: { nombre: string; unidad: string; sede: string; cantidad: number; costoUnit?: number; existente?: StockItem; antes: number }[];
  /** Registros de stock que no están en el Excel: quedan en 0. */
  aCero: StockItem[];
  /** Productos del Excel que no están en el catálogo maestro: no se importan. */
  omitidos: string[];
  /** Filas del Excel de otro almacén (cuando se reemplaza un solo almacén). */
  fueraDeAlcance: number;
  nuevos: number;
  cambian: number;
}

/**
 * Plan para reemplazar el stock por el de un Excel (Williams, 2026-11-17). alcance = almacén a reemplazar ("" = todos).
 * El mismo producto en el mismo almacén se reconoce por nombre (sin importar la unidad, que toma la del Excel).
 */
export function planReemplazoStock(productos: { nombre: string; unidad: string; sede: string; cantidad: number; costoUnit?: number }[], alcance = ""): PlanReemplazo {
  const enAlcance = (sede: string) => !alcance || almacenIndice(sede) === almacenIndice(alcance);
  const stock = getStock().filter((s) => enAlcance(s.sede));
  const usados = new Set<string>();
  const omitidos: string[] = [];
  const aplicar: PlanReemplazo["aplicar"] = [];
  let fueraDeAlcance = 0;
  // Si el Excel trae el mismo producto dos veces en un almacén (otra unidad), se suman
  const porClave = new Map<string, PlanReemplazo["aplicar"][number]>();
  for (const p of productos) {
    if (!enAlcance(p.sede)) {
      fueraDeAlcance++;
      continue;
    }
    const oficial = buscarProducto(p.nombre);
    if (catalogoDisponible() && !oficial) {
      omitidos.push(p.nombre);
      continue;
    }
    const nombre = oficial?.nombre_normalizado ?? normalizarNombre(p.nombre);
    const sede = sedeNormalizada(p.sede);
    const k = claveStock(sede, nombre);
    const previo = porClave.get(k);
    if (previo) {
      previo.cantidad = r2(previo.cantidad + p.cantidad);
      continue;
    }
    const candidatos = stock.filter((s) => !usados.has(s.id) && claveStock(s.sede, s.nombre) === k);
    const existente = candidatos.find((s) => s.unidad === p.unidad) ?? [...candidatos].sort((a, b) => b.cantidad - a.cantidad)[0];
    if (existente) usados.add(existente.id);
    const fila = { nombre, unidad: oficial?.unidad?.trim().toUpperCase() || p.unidad, sede, cantidad: r2(Math.max(0, p.cantidad)), ...(p.costoUnit ? { costoUnit: p.costoUnit } : {}), existente, antes: existente?.cantidad ?? 0 };
    porClave.set(k, fila);
    aplicar.push(fila);
  }
  const aCero = stock.filter((s) => !usados.has(s.id) && s.cantidad !== 0);
  return {
    aplicar,
    aCero,
    omitidos,
    fueraDeAlcance,
    nuevos: aplicar.filter((a) => !a.existente).length,
    cambian: aplicar.filter((a) => a.existente && (a.antes !== a.cantidad || a.existente.unidad !== a.unidad)).length,
  };
}

/**
 * Reemplaza el stock por el del Excel: cada producto queda con la cantidad del archivo, los que no están quedan en 0
 * (el registro y su kardex se conservan) y cada diferencia queda en el kardex como AJUSTE. El costo se toma del Excel si trae uno.
 */
export function reemplazarStock(plan: PlanReemplazo, documento: string): { cambiados: number; nuevos: number; enCero: number } {
  if (!plan.aplicar.length) throw new ErpError("El Excel no tiene productos para este almacén.");
  const ahora = new Date().toISOString();
  const stock = getStock();
  const porId = new Map(stock.map((s) => [s.id, s]));
  const movs: Omit<MovimientoKardex, "id" | "fecha" | "usuario">[] = [];
  const motivo = `Reemplazo de stock desde Excel por ${usuarioActual()}`;
  let cambiados = 0;
  let nuevos = 0;
  for (const a of plan.aplicar) {
    const e = a.existente ? porId.get(a.existente.id) : undefined;
    if (e) {
      const antes = e.cantidad;
      if (antes === a.cantidad && e.unidad === a.unidad && !(a.costoUnit && a.costoUnit !== e.costoUnit)) continue;
      e.cantidad = a.cantidad;
      e.unidad = a.unidad;
      e.sede = a.sede;
      if (a.costoUnit) e.costoUnit = a.costoUnit;
      e.actualizado = ahora;
      cambiados++;
      if (antes !== a.cantidad) movs.push({ sede: e.sede, stock_id: e.id, producto: e.nombre, unidad: e.unidad, tipo_movimiento: "AJUSTE", documento, motivo, cantidad: r2(a.cantidad - antes), saldo: e.cantidad });
    } else {
      const n: StockItem = { id: uid(), sede: a.sede, nombre: a.nombre, unidad: a.unidad, cantidad: a.cantidad, costoUnit: a.costoUnit ?? 0, actualizado: ahora };
      stock.push(n);
      nuevos++;
      movs.push({ sede: n.sede, stock_id: n.id, producto: n.nombre, unidad: n.unidad, tipo_movimiento: "AJUSTE", documento, motivo, cantidad: n.cantidad, saldo: n.cantidad });
    }
  }
  for (const z of plan.aCero) {
    const e = porId.get(z.id);
    if (!e || e.cantidad === 0) continue;
    movs.push({ sede: e.sede, stock_id: e.id, producto: e.nombre, unidad: e.unidad, tipo_movimiento: "AJUSTE", documento, motivo: `${motivo} (no está en el Excel)`, cantidad: -e.cantidad, saldo: 0 });
    e.cantidad = 0;
    e.actualizado = ahora;
  }
  escribir(KEYS.STOCK, stock);
  anotarKardex(movs);
  return { cambiados, nuevos, enCero: plan.aCero.length };
}

/** Cantidad disponible de un producto en una sede. */
export function stockDisponible(sede: string, nombre: string, unidad: string): number {
  const k = claveStock(sede, nombre, unidad);
  return getStock().find((s) => claveStock(s.sede, s.nombre, s.unidad) === k)?.cantidad ?? 0;
}

/** Salida de stock (despacho). Valida todo antes de escribir: si falta stock no descuenta nada. */
export function descontarStock(sede: string, items: { nombre: string; unidad: string; cantidad: number }[], ref?: RefKardex): void {
  const stock = getStock();
  const ahora = new Date().toISOString();
  for (const i of items) {
    const k = claveStock(sede, i.nombre, i.unidad);
    const existente = stock.find((s) => claveStock(s.sede, s.nombre, s.unidad) === k);
    const disp = existente?.cantidad ?? 0;
    if (disp + 1e-9 < i.cantidad)
      throw new ErpError(`Stock insuficiente de ${i.nombre} (${i.unidad}) en ${sede}: hay ${disp}, se requiere ${i.cantidad}.`);
  }
  items.forEach((i) => {
    const k = claveStock(sede, i.nombre, i.unidad);
    const existente = stock.find((s) => claveStock(s.sede, s.nombre, s.unidad) === k)!;
    existente.cantidad = r2(existente.cantidad - i.cantidad);
    existente.actualizado = ahora;
  });
  escribir(KEYS.STOCK, stock);
  if (ref)
    anotarKardex(
      items.map((i) => {
        const e = stock.find((s) => claveStock(s.sede, s.nombre, s.unidad) === claveStock(sede, i.nombre, i.unidad))!;
        return { sede, stock_id: e.id, producto: e.nombre, unidad: e.unidad, tipo_movimiento: ref.tipo, documento: ref.documento, chasis: ref.chasis, motivo: ref.motivo, cantidad: -i.cantidad, saldo: e.cantidad };
      })
    );
}

/** Entrada de stock: reversa de una salida anulada (NP de Secocha). Suma a la sede; si no existe el producto allí, lo crea. */
export function devolverStock(sede: string, items: { nombre: string; unidad: string; cantidad: number }[], ref: RefKardex): void {
  if (!sede || !items.length) return;
  const stock = getStock();
  const ahora = new Date().toISOString();
  const tocados: StockItem[] = items.map((i) => {
    const k = claveStock(sede, i.nombre, i.unidad);
    const existente = stock.find((s) => claveStock(s.sede, s.nombre, s.unidad) === k);
    if (existente) {
      existente.cantidad = r2(existente.cantidad + i.cantidad);
      existente.actualizado = ahora;
      return existente;
    }
    const nuevo: StockItem = { id: uid(), sede, nombre: i.nombre, unidad: i.unidad, cantidad: i.cantidad, costoUnit: 0, actualizado: ahora };
    stock.push(nuevo);
    return nuevo;
  });
  escribir(KEYS.STOCK, stock);
  anotarKardex(
    items.map((i, n) => ({
      sede,
      stock_id: tocados[n]!.id,
      producto: i.nombre,
      unidad: i.unidad,
      tipo_movimiento: "INGRESO",
      documento: ref.documento,
      motivo: ref.motivo,
      cantidad: i.cantidad,
      saldo: tocados[n]!.cantidad,
    }))
  );
}

/** Sede donde ingresa la mercadería de una OC: la del REQ; si no existe, el lugar de entrega. */
// ---------------------------------------------------------------------
// Recepción contra la OC (fase 3, Williams 2026-12-07): lo pedido vs lo recibido, en una o varias entregas.
// ---------------------------------------------------------------------

export interface LineaRecepcion {
  nombre: string;
  unidad: string;
  productoId?: string;
  pedido: number;
  recibido: number;
  pendiente: number;
}

const mismaLinea = (a: { nombre: string; productoId?: string }, b: { nombre: string; productoId?: string }) =>
  (!!a.productoId && a.productoId === b.productoId) || normalizarNombre(a.nombre) === normalizarNombre(b.nombre);

/** Por cada línea de la OC: pedido, recibido (suma de las recepciones) y pendiente. */
export function lineasRecepcionOC(oc: OrdenCompra): LineaRecepcion[] {
  return oc.items.map((i) => {
    const recibido = r2((oc.recepciones ?? []).flatMap((r) => r.items).filter((x) => mismaLinea(x, i)).reduce((s, x) => s + x.cantidad, 0));
    return { nombre: i.nombre, unidad: i.unidad, productoId: i.productoId, pedido: i.cantidad, recibido, pendiente: Math.max(0, r2(i.cantidad - recibido)) };
  });
}

export type EstadoRecepcion = "SIN_RECEPCION" | "PARCIAL" | "COMPLETA" | "CERRADA_CON_FALTANTE";

export function estadoRecepcionOC(oc: OrdenCompra): EstadoRecepcion {
  if (oc.recepcionCerrada) return "CERRADA_CON_FALTANTE";
  if (!oc.recepciones?.length) return oc.ingresadaAlmacen ? "COMPLETA" : "SIN_RECEPCION";
  return lineasRecepcionOC(oc).every((l) => l.pendiente <= 0) ? "COMPLETA" : "PARCIAL";
}

/** Almacén cierra una recepción parcial: lo que falta ya no se espera (queda el motivo y la persona). */
export function cerrarRecepcionOC(ocId: string, motivo: string, rol: Rol): void {
  if (!puede(rol, "vb.dar")) throw new ErpError("Solo ALMACÉN cierra la recepción de una OC.");
  const oc = getOrdenes().find((o) => o.id === ocId);
  if (!oc) throw new ErpError("OC no encontrada.");
  if (estadoRecepcionOC(oc) !== "PARCIAL") throw new ErpError(`La ${oc.numero} no tiene una recepción parcial abierta.`);
  if (motivo.trim().length < 5) throw new ErpError("Escriba el motivo (qué faltó y por qué).");
  const faltan = lineasRecepcionOC(oc).filter((l) => l.pendiente > 0).map((l) => `${l.pendiente} ${l.unidad} ${l.nombre}`).join(" · ");
  const { persona } = personaActual();
  actualizarOC(ocId, (o) => ({
    ...o,
    ingresadaAlmacen: true,
    recepcionCerrada: { fecha: new Date().toISOString(), motivo: motivo.trim(), ...(persona ? { persona } : {}) },
    historial: [...o.historial, evento(rol, "Recepción cerrada con faltante", `${faltan} · ${motivo.trim()}`)],
  }));
}

/** Producto que entra al almacén: del stock (base de datos) o de la OC. */
export type ItemIngreso = { nombre: string; unidad: string; cantidad: number; costoUnit?: number };

/**
 * Almacén › Ingresos: suma productos al stock de la sede y deja el movimiento INGRESO en el kardex
 * (documento = OC y lote; motivo = observaciones; usuario = quien registra). Reemplaza al V°B° de la compra.
 */
export function registrarIngresoAlmacen(d: { sede: string; ocId?: string; lote?: string; observaciones?: string; items: ItemIngreso[] }, rol: Rol): number {
  if (!puede(rol, "vb.dar")) throw new ErpError("Solo ALMACÉN puede registrar ingresos.");
  if (!d.sede.trim()) throw new ErpError("Seleccione el almacén.");
  const filas = d.items.filter((i) => i.nombre.trim());
  if (!filas.length) throw new ErpError("Agregue al menos un producto.");
  if (filas.some((i) => !(i.cantidad > 0))) throw new ErpError("Todas las cantidades deben ser mayores a 0.");
  const oc = d.ocId ? getOrdenes().find((o) => o.id === d.ocId) : undefined;
  if (d.ocId && !oc) throw new ErpError("OC no encontrada.");
  // Compra de fuera de Arequipa: no entra a almacén sin su guía de transporte (Williams 2026-12-07)
  if (oc && faltaGuiaTransporte(oc))
    throw new ErpError(`La ${oc.numero} viene de fuera de Arequipa: Logística debe registrar primero su guía de transporte (Logística › Seguimiento › Guías de transporte).`);
  const stock = getStock();
  const canonizados = canonizarItems(filas);
  const items = canonizados.map((i) => {
    const nombre = i.nombre;
    const enStock = stock.find((s) => claveStock(s.sede, s.nombre, s.unidad) === claveStock(d.sede, nombre, i.unidad));
    const deOC = oc?.items.find((x) => normalizarNombre(x.nombre) === nombre || (!!i.productoId && x.productoId === i.productoId));
    // Costo: el de la OC; si no, el último del stock
    const costoOC = oc && deOC ? itemsCostoOC(oc, [deOC])[0].precioUnit : undefined;
    return { nombre, unidad: i.unidad, cantidad: i.cantidad, precioUnit: i.costoUnit ?? costoOC ?? enStock?.costoUnit ?? 0 };
  });
  const lote = d.lote?.trim().toUpperCase();
  // Recepción contra la OC: no se recibe más de lo pendiente ni productos que la OC no tiene
  const lineas = oc ? lineasRecepcionOC(oc) : [];
  // Línea de la OC de cada fila: por producto del catálogo, nombre del catálogo o nombre escrito (OC antiguas)
  const lineaDe = (ls: LineaRecepcion[], k: number, nombre: string) =>
    ls.find((x) => mismaLinea(x, { nombre, productoId: canonizados[k]?.productoId })) ?? ls.find((x) => mismaLinea(x, { nombre: filas[k]?.nombre ?? "" }));
  if (oc) {
    for (const [k, it] of items.entries()) {
      const l = lineaDe(lineas, k, it.nombre);
      if (!l) throw new ErpError(`${it.nombre} no está en la ${oc.numero}. Regístrelo en un ingreso aparte (sin OC).`);
      if (it.cantidad > l.pendiente + 1e-9)
        throw new ErpError(`${it.nombre}: llegan ${it.cantidad} ${l.unidad} pero la ${oc.numero} solo tiene ${l.pendiente} pendiente(s) (pedido ${l.pedido}, recibido ${l.recibido}).`);
    }
  }
  const documento = [oc?.numero, lote ? `Lote ${lote}` : ""].filter(Boolean).join(" · ") || "Ingreso a almacén";
  ingresarStock(d.sede, items, { tipo: "INGRESO", documento, motivo: d.observaciones?.trim() || undefined });
  if (oc) {
    const { persona } = personaActual();
    const recepcion: RecepcionOC = {
      fecha: new Date().toISOString(),
      sede: d.sede,
      ...(lote ? { lote } : {}),
      ...(persona ? { persona } : {}),
      // Se guarda con el nombre de la línea de la OC (así cuadra aunque el catálogo haya cambiado el nombre)
      items: items.map((it, k) => {
        const l = lineaDe(lineas, k, it.nombre)!;
        return { nombre: l.nombre, unidad: it.unidad, cantidad: it.cantidad, ...(l.productoId ? { productoId: l.productoId } : {}) };
      }),
    };
    const ocNueva = { ...oc, recepciones: [...(oc.recepciones ?? []), recepcion] };
    const completa = lineasRecepcionOC(ocNueva).every((l) => l.pendiente <= 0);
    const faltan = completa ? "" : lineasRecepcionOC(ocNueva).filter((l) => l.pendiente > 0).map((l) => `${l.pendiente} ${l.unidad} ${l.nombre}`).join(" · ");
    actualizarOC(oc.id, (o) => ({
      ...o,
      recepciones: [...(o.recepciones ?? []), recepcion],
      ingresadaAlmacen: completa,
      historial: [
        ...o.historial,
        evento(rol, completa ? "Ingreso a almacén registrado (recepción completa)" : "Ingreso parcial a almacén", `${items.length} producto(s) · ${d.sede}${lote ? ` · lote ${lote}` : ""}${faltan ? ` · falta: ${faltan}` : ""}`),
      ],
    }));
  }
  return items.length;
}

export const sedeIngresoOC = (oc: OrdenCompra): string => oc.almacenIngreso || buscarReq(oc.reqId)?.sede || oc.lugarEntrega;

/** Traslado de un repuesto entre sedes (botón "Transferir desde…" del despacho). */
export function transferirStock(nombre: string, unidad: string, cantidad: number, deSede: string, aSede: string): void {
  if (deSede === aSede) throw new ErpError("Elija una sede distinta.");
  if (!(cantidad > 0)) throw new ErpError("Cantidad inválida.");
  const costo = getStock().find((s) => claveStock(s.sede, s.nombre, s.unidad) === claveStock(deSede, nombre, unidad))?.costoUnit ?? 0;
  descontarStock(deSede, [{ nombre, unidad, cantidad }], { tipo: "TRANSFERENCIA", documento: `A ${aSede}` });
  ingresarStock(aSede, [{ nombre, unidad, cantidad, precioUnit: costo }], { tipo: "TRANSFERENCIA", documento: `DE ${deSede}` });
}

/**
 * Totales de una compra (ver totalesCompra): factura y boleta con precios con IGV incluido (el total es la suma
 * de filas y se desglosa la base); las facturas anteriores, sin IGV (se suma 18 %).
 */
// ---------------------------------------------------------------------
// GASTOS / SERVICIOS DE TESORERÍA (sin requerimiento, OC ni ingreso a stock)
// Se guardan como comprobante en "Facturas" (tabla compras, tipo factura) con esGastoTesoreria = true.
// ---------------------------------------------------------------------

export const TIPOS_GASTO: Record<TipoGasto, string> = {
  REPRESENTACION: "Almuerzo ejecutivo / Representación",
  SERVICIO_BASICO: "Servicios Públicos (Luz, Agua, Internet, Teléfono)",
  TRANSPORTE: "Servicios de Transporte / Agencia / Flete",
  COMPRA_SIN_REQ: "Compra sin requerimiento",
  SERV_PROFESIONALES: "Servicios Profesionales / Recibo por Honorarios (4ta Categoría)",
  SERV_TERCEROS: "Servicios de Terceros / Locación de Servicios",
  MANO_OBRA: "Mano de obra / Personal por recibo",
  ALQUILER: "Alquiler de bienes muebles / inmuebles",
  MANTENIMIENTO: "Mantenimiento y Reparación",
  OTROS: "Otros Servicios",
  PLANILLA: "Planilla semanal (sueldos)",
};

export const COMPROBANTES_GASTO = COMPROBANTES;

/** % de detracción sugerido según el servicio (transporte de carga 4 %, servicios en general 12 %, otros 10 %). */
export const DETRACCION_SUGERIDA: Record<TipoGasto, number> = {
  REPRESENTACION: 10,
  SERVICIO_BASICO: 12,
  TRANSPORTE: 4,
  COMPRA_SIN_REQ: 10,
  SERV_PROFESIONALES: 12,
  SERV_TERCEROS: 12,
  MANO_OBRA: 12,
  ALQUILER: 10,
  MANTENIMIENTO: 12,
  OTROS: 12,
  PLANILLA: 0,
};
export const PORCENTAJES_DETRACCION = [4, 10, 12];

export interface DatosGasto {
  fecha: string;
  tipoGasto: TipoGasto;
  descripcion: string;
  importe: number; // total del comprobante (con IGV si es factura)
  comprobante: ComprobanteGasto;
  numero: string;
  proveedor: string;
  ruc: string;
  detraccion: boolean;
  detraccionPorc: number;
  archivos: ArchivoGasto[];
  /** RHE por más de S/ 1,500: aplicar la retención de 4ta categoría (8 %). Por defecto sí. */
  retencion?: boolean;
  /** Recibo de servicios públicos: N° de suministro. */
  suministro?: string;
  /** N° de la cotización emitida por el proveedor. Vacío: se genera COT-PROV-0001-2026 al guardar. */
  cotizacion?: string;
  /** Comprobante en dólares: `importeUsd` × `tipoCambio` = `importe` (soles, con el que se registra todo). */
  moneda?: "PEN" | "USD";
  tipoCambio?: number;
  importeUsd?: number;
}

/** Tipo de cambio razonable (S/ por US$) para validar lo que se escribe. */
export const TC_MIN = 2;
export const TC_MAX = 8;

/** Gasto en dólares → importe en soles. */
export const solesDeUsd = (usd: number, tc: number): number => r2((Number(usd) || 0) * (Number(tc) || 0));

/** Detracción y neto a pagar: ej. agencia S/ 100 con 4 % -> detracción S/ 4, neto S/ 96. */
export function calcularDetraccion(importe: number, aplica: boolean, porc: number): { monto: number; neto: number } {
  const total = r2(Number(importe) || 0);
  const monto = aplica ? r2((total * (Number(porc) || 0)) / 100) : 0;
  return { monto, neto: r2(total - monto) };
}

const NUM_GASTO = NUM_COMPROBANTE;

const DJ_AUTO = "DJ-AUTO";

/** Siguiente N° de declaración jurada de gasto: correlativo atómico en Supabase (tabla correlativos, next_correlativo). */
async function siguienteDJ(): Promise<string> {
  // Secocha: DJ-SEC-001 (numeración propia de la sede)
  if (vistaSede?.modo === "sucursal") return `DJ-SEC-${String(await siguienteSede("DJ", vistaSede.propia)).padStart(3, "0")}`;
  const { data, error } = await createClient().rpc("next_correlativo", { t: "DJ" });
  if (error) {
    if (error.code === "42501") throw new ErpError("Su usuario no puede emitir declaraciones juradas.");
    if (error.code === "PGRST202" || /could not find the function/i.test(error.message))
      throw new ErpError("Falta la numeración de DJ en Supabase: ejecute supabase/migrations/20261021_correlativo_dj.sql.");
    throw new ErpError(`No se pudo numerar la declaración jurada: ${error.message}`);
  }
  return `DJ-${data}`;
}

/**
 * DJ automática (Williams 2026-11-13): solo la lleva el gasto marcado "Sin comprobante". Si se registró factura, boleta,
 * recibo u otro comprobante, no hay DJ (una DJ vieja guardada en un gasto con comprobante se ignora).
 */
export const tieneDJAutomatica = (f: Factura): boolean => !!f.djNumero && f.comprobanteGasto === "SIN_COMPROBANTE";

/** Declaraciones juradas de gasto: comprobante DJ (las de la OC también son DJ) o DJ automática de un gasto sin comprobante. */
export const esDeclaracionJurada = (f: Factura): boolean => (f.esGastoTesoreria && f.comprobanteGasto === "DJ") || f.tipo === "DECLARACION_JURADA" || tieneDJAutomatica(f);

/** N° de la declaración jurada del documento (DJ-0042): el comprobante mismo o la DJ automática de sustento. */
export const numeroDJ = (f: Factura): string => (tieneDJAutomatica(f) ? f.djNumero! : f.numero);

/** true: la DJ es la automática de sustento (gasto marcado "Sin comprobante"). */
export const esDJAutomatica = tieneDJAutomatica;

/**
 * Gasto de Tesorería que debe llevar DJ automática (Williams 2026-11-13): marcado "Sin comprobante", que no sea planilla
 * y sin DJ asignada todavía. Con factura, boleta u otro comprobante no se genera DJ.
 */
export const requiereDJAutomatica = (f: Factura): boolean =>
  !!f.esGastoTesoreria && f.tipoGasto !== "PLANILLA" && f.comprobanteGasto === "SIN_COMPROBANTE" && !f.djNumero;

/** Compra con ingreso a stock marcada "Sin comprobante" que aún no tiene su DJ automática. */
export const requiereDJCompra = (c: Compra): boolean => c.tipoComprobante === "SIN_COMPROBANTE" && !c.djNumero;

/**
 * DJ de una compra con ingreso a stock vista como gasto, para listarla en Declaraciones y armar su PDF con el mismo
 * formato. No se guarda: la DJ vive en la compra (djNumero / djEstado).
 */
export function djDeCompra(c: Compra): Factura {
  return {
    id: c.id,
    tipo: "FACTURA",
    numero: c.numero,
    fecha: c.fecha,
    fechaVencimiento: c.pago?.fechaVencimiento ?? c.fecha,
    ocId: c.ordenCompraId ?? "",
    ocNumero: c.ordenCompraNumero ?? "",
    reqId: "",
    reqNumero: "",
    proveedor: c.proveedor,
    ruc: c.ruc,
    subtotal: c.subtotal,
    igv: c.igv,
    total: c.total,
    estadoPago: c.pago && c.pago.estado !== "PAGADO" ? "POR_PAGAR" : "PAGADA",
    caja: c.caja,
    aprobadoPor: c.aprobadoPor,
    historial: c.historial,
    descripcion: `Compra con ingreso a ${c.sede}: ${c.items.map((i) => `${i.cantidad} ${i.unidad} ${i.nombre}`).join(", ")}`,
    comprobanteGasto: "SIN_COMPROBANTE",
    djNumero: c.djNumero,
    djEstado: c.djEstado,
    compraDirecta: true,
  };
}

/** DJ de las compras con ingreso a stock (solo las que ya tienen su N°). */
export const djsDeCompras = (compras: Compra[]): Factura[] => compras.filter((c) => c.tipoComprobante === "SIN_COMPROBANTE" && c.djNumero).map(djDeCompra);

/** Pone la DJ automática a una compra "Sin comprobante" (al registrarla o al editarla). Si falla, se genera luego. */
async function ponerDJCompra(c: Compra, rol: Rol): Promise<void> {
  if (!requiereDJCompra(c)) return;
  try {
    c.djNumero = await siguienteDJ();
    c.djEstado = "PENDIENTE";
    c.historial = [...c.historial, evento(rol, "Declaración jurada generada", `${c.djNumero} (compra sin comprobante)`)];
  } catch {
    /* se genera luego al abrir Registro de gastos (generarDJsPendientes) */
  }
}

/**
 * Genera la DJ automática (correlativo DJ-0001 del servidor) de los gastos y compras con ingreso a stock ya
 * registrados que la necesitan. Uno por uno, releyendo el registro antes de escribir para no numerar dos veces.
 * Devuelve cuántas generó.
 */
export async function generarDJsPendientes(rol: Rol): Promise<number> {
  if (!claveCargada(KEYS.FACTURAS) || !claveCargada(KEYS.COMPRAS)) return 0;
  let n = 0;
  const compras = getCompras()
    .filter(requiereDJCompra)
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || a.numero.localeCompare(b.numero));
  for (const p of compras) {
    if (!requiereDJCompra(getCompras().find((x) => x.id === p.id) ?? { ...p, djNumero: "x" })) continue;
    const numero = await siguienteDJ();
    const lista = getCompras();
    const c = lista.find((x) => x.id === p.id);
    if (!c || c.djNumero) continue;
    const nueva: Compra = {
      ...c,
      djNumero: numero,
      djEstado: c.djEstado ?? "PENDIENTE",
      historial: [...c.historial, evento(rol, "Declaración jurada generada", `${numero} (compra sin comprobante)`)],
    };
    escribir(KEYS.COMPRAS, lista.map((x) => (x.id === c.id ? nueva : x)));
    n++;
  }
  const pendientes = getFacturas()
    .filter((f) => requiereDJAutomatica(f))
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || (a.codigo ?? a.numero).localeCompare(b.codigo ?? b.numero));
  for (const p of pendientes) {
    if (!requiereDJAutomatica(getFacturas().find((x) => x.id === p.id) ?? { ...p, djNumero: "x" })) continue;
    const numero = await siguienteDJ();
    const lista = getFacturas();
    const f = lista.find((x) => x.id === p.id);
    if (!f || f.djNumero) continue;
    const nueva: Factura = {
      ...f,
      djNumero: numero,
      djEstado: f.djEstado ?? "PENDIENTE",
      historial: [...f.historial, evento(rol, "Declaración jurada generada", `${numero} (gasto sin comprobante)`)],
    };
    escribir(KEYS.FACTURAS, lista.map((x) => (x.id === f.id ? nueva : x)));
    n++;
  }
  return n;
}

/** PENDIENTE -> ENVIADA (a Gerencia) -> APROBADA (creador / Gerencia). Deja rastro en el historial. */
export function cambiarEstadoDJ(id: string, estado: "ENVIADA" | "APROBADA", rol: Rol): Factura {
  const lista = getFacturas();
  const f = lista.find((x) => x.id === id);
  // DJ de una compra con ingreso a stock: el estado se guarda en la compra
  const compra = f ? undefined : getCompras().find((x) => x.id === id && x.tipoComprobante === "SIN_COMPROBANTE" && x.djNumero);
  if (compra) {
    const actual = compra.djEstado ?? "PENDIENTE";
    if (estado === "ENVIADA" && actual !== "PENDIENTE") throw new ErpError(`La ${compra.djNumero} ya fue ${actual === "APROBADA" ? "aprobada" : "enviada"}.`);
    if (estado === "APROBADA" && actual === "APROBADA") throw new ErpError(`La ${compra.djNumero} ya está aprobada.`);
    const nueva: Compra = {
      ...compra,
      djEstado: estado,
      ...(estado === "APROBADA" ? { aprobadoPor: usuarioActual() } : {}),
      historial: [...compra.historial, evento(rol, estado === "ENVIADA" ? "Declaración jurada enviada a aprobar" : "Declaración jurada aprobada")],
    };
    escribir(KEYS.COMPRAS, getCompras().map((x) => (x.id === id ? nueva : x)));
    return djDeCompra(nueva);
  }
  if (!f || !esDeclaracionJurada(f)) throw new ErpError("Declaración jurada no encontrada.");
  const actual = f.djEstado ?? "PENDIENTE";
  if (estado === "ENVIADA" && actual !== "PENDIENTE") throw new ErpError(`La ${numeroDJ(f)} ya fue ${actual === "APROBADA" ? "aprobada" : "enviada"}.`);
  if (estado === "APROBADA" && actual === "APROBADA") throw new ErpError(`La ${numeroDJ(f)} ya está aprobada.`);
  const nueva: Factura = {
    ...f,
    djEstado: estado,
    ...(estado === "APROBADA" ? { aprobadoPor: usuarioActual() } : {}),
    historial: [...f.historial, evento(rol, estado === "ENVIADA" ? "Declaración jurada enviada a aprobar" : "Declaración jurada aprobada")],
  };
  escribir(KEYS.FACTURAS, lista.map((x) => (x.id === id ? nueva : x)));
  return nueva;
}

/** Saldo inicial, reposición o transferencia de una caja (Reportes › Estados de cuenta). */
export function registrarMovimientoCaja(d: Pick<MovimientoCajaManual, "cuenta" | "fecha" | "tipo" | "concepto" | "documento" | "proveedor" | "monto">): MovimientoCajaManual {
  if (!d.cuenta) throw new ErpError("Seleccione la cuenta.");
  if (!FECHA_RE.test(d.fecha)) throw new ErpError("Fecha inválida.");
  if (!d.concepto.trim()) throw new ErpError("Ingrese el concepto.");
  const monto = r2(Number(d.monto));
  if (!(monto > 0)) throw new ErpError("El monto debe ser mayor a 0.");
  const m: MovimientoCajaManual = {
    id: uid(),
    cuenta: d.cuenta,
    fecha: d.fecha,
    tipo: d.tipo,
    concepto: d.concepto.trim(),
    ...(d.documento?.trim() ? { documento: d.documento.trim().toUpperCase() } : {}),
    ...(d.proveedor?.trim() ? { proveedor: d.proveedor.trim().toUpperCase() } : {}),
    monto,
    usuario: usuarioActual(),
    creado: new Date().toISOString(),
  };
  escribir(KEYS.MOV_CAJA, [m, ...leer<MovimientoCajaManual[]>(KEYS.MOV_CAJA, [])]);
  return m;
}

/** Editar o eliminar movimientos del Estado de cuenta: solo el creador, con la clave PIN_ERP (012810). */
function exigirCreadorConPin(pin: string): void {
  const s = getSesion();
  if (!s || s.rol !== "creador" || s.soloLectura) throw new ErpError("Solo el creador puede editar o eliminar movimientos de caja.");
  if (pin.trim() !== PIN_ERP) throw new ErpError("PIN de validación incorrecto.");
}

export interface EdicionMovimientoCaja {
  cuenta: string;
  fecha: string;
  tipo: "INGRESO" | "EGRESO";
  concepto: string;
  documento: string;
  proveedor: string;
  monto: number;
}

/** Movimiento manual (ingreso / egreso / ajuste) del Estado de cuenta. Deja rastro de quién lo editó y cómo era antes. */
export function editarMovimientoCaja(id: string, d: EdicionMovimientoCaja, pin: string): MovimientoCajaManual {
  exigirCreadorConPin(pin);
  const lista = leer<MovimientoCajaManual[]>(KEYS.MOV_CAJA, []);
  const m = lista.find((x) => x.id === id);
  if (!m) throw new ErpError("Movimiento no encontrado.");
  if (!d.cuenta) throw new ErpError("Seleccione la caja.");
  if (!FECHA_RE.test(d.fecha) || d.fecha > hoy()) throw new ErpError("Fecha inválida (no puede ser futura).");
  if (!d.concepto.trim()) throw new ErpError("Ingrese el concepto.");
  const monto = r2(Number(d.monto));
  if (!(monto > 0)) throw new ErpError("El monto debe ser mayor a 0.");
  const antes = `${m.cuenta} · ${fechaPE(m.fecha)} · ${m.tipo} · ${soles(m.monto)} · ${m.proveedor ?? "-"} · ${m.documento ?? "-"}`;
  const editado: MovimientoCajaManual = {
    ...m,
    cuenta: d.cuenta,
    fecha: d.fecha,
    tipo: d.tipo,
    concepto: d.concepto.trim(),
    documento: d.documento.trim().toUpperCase() || undefined,
    proveedor: d.proveedor.trim().toUpperCase() || undefined,
    monto,
    editadoPor: usuarioActual(),
    editadoEn: new Date().toISOString(),
    antes,
  };
  escribir(KEYS.MOV_CAJA, lista.map((x) => (x.id === id ? editado : x)));
  return editado;
}

export interface EdicionDocumentoCaja {
  numero: string;
  proveedor: string;
  /** Fecha de pago (la que usa el Estado de cuenta). */
  fecha: string;
  caja: string;
  monto: number;
}

/**
 * Corrige los datos de pago de un gasto/factura pagada o de una compra (N°, proveedor, fecha de pago, caja, monto).
 * No toca el stock ni las OC: solo los campos del documento que el Estado de cuenta muestra.
 */
export function editarDocumentoCaja(origen: "FACTURA" | "GASTO" | "COMPRA", id: string, d: EdicionDocumentoCaja, pin: string): void {
  exigirCreadorConPin(pin);
  const rol = (getSesion()?.rol ?? "creador") as Rol;
  if (!FECHA_RE.test(d.fecha) || d.fecha > hoy()) throw new ErpError("Fecha inválida (no puede ser futura).");
  const total = r2(Number(d.monto));
  if (!(total > 0)) throw new ErpError("El monto debe ser mayor a 0.");
  const proveedor = d.proveedor.trim().toUpperCase();
  if (!proveedor) throw new ErpError("Indique el proveedor.");
  const numero = d.numero.trim().toUpperCase();
  if (!numero) throw new ErpError("Indique el N° del documento.");

  if (origen === "COMPRA") {
    const lista = getCompras();
    const c = lista.find((x) => x.id === id);
    if (!c) throw new ErpError("Compra no encontrada.");
    if (esDigitalizacion(d.fecha)) throw new ErpError("Fecha dentro del corte de digitalización: no movería ninguna caja.");
    const caja = nombreCaja(c.caja) === d.caja ? (c.caja as string) : d.caja;
    if (errorCaja(caja)) throw new ErpError(errorCaja(caja) as string);
    if (lista.some((x) => x.id !== id && x.numero === numero && x.proveedor === proveedor)) throw new ErpError(`El comprobante ${numero} de ${proveedor} ya está registrado.`);
    const antes = `${c.numero} · ${c.proveedor} · ${fechaPE(c.fecha)} · ${c.caja ?? "-"} · ${soles(c.total)}`;
    const editada = marcarEditado({ ...c, numero, proveedor, fecha: d.fecha, caja, total }, rol, "Edición desde Estado de cuenta", `antes: ${antes}`);
    escribir(KEYS.COMPRAS, lista.map((x) => (x.id === id ? editada : x)));
    return;
  }

  const lista = getFacturas();
  const f = lista.find((x) => x.id === id);
  if (!f) throw new ErpError("Documento no encontrado.");
  if (esDigitalizacion(d.fecha)) throw new ErpError("Fecha dentro del corte de digitalización: no movería ninguna caja.");
  const caja = nombreCaja(f.caja) === d.caja ? (f.caja as string) : d.caja;
  if (errorCaja(caja)) throw new ErpError(errorCaja(caja) as string);
  const numeroFinal = f.comprobanteGasto && numeroAutomatico(f.comprobanteGasto) ? f.numero : numero;
  if (lista.some((x) => x.id !== id && x.numero === numeroFinal && x.proveedor === proveedor)) throw new ErpError(`El comprobante ${numeroFinal} de ${proveedor} ya está registrado.`);
  // Se mantienen detracción y retención: el neto se recalcula con el nuevo total
  const comp = f.comprobanteGasto ?? "FACTURA";
  const subtotal = comp === "FACTURA" ? r2(total / (1 + IGV)) : total;
  const { monto: detMonto, neto: netoDetraccion } = calcularDetraccion(total, !!f.detraccionPorc, f.detraccionPorc ?? 0);
  const antes = `${f.numero} · ${f.proveedor} · ${fechaPE(f.bancarizacion?.fecha ?? f.fecha)} · ${f.caja ?? "-"} · ${soles(f.total)}`;
  const editada = marcarEditado(
    {
      ...f,
      numero: numeroFinal,
      proveedor,
      caja,
      total,
      subtotal,
      ...(f.detraccionPorc ? { detraccionMonto: detMonto } : {}),
      ...(f.netoPagar !== undefined ? { netoPagar: r2(netoDetraccion - (f.retencionMonto ?? 0)) } : {}),
      // La fecha que cuenta para el Estado de cuenta es la de pago (bancarización); sin ella, la del documento
      fecha: f.bancarizacion ? f.fecha : d.fecha,
      bancarizacion: f.bancarizacion ? { ...f.bancarizacion, fecha: d.fecha, caja } : f.bancarizacion,
    },
    rol,
    "Edición desde Estado de cuenta",
    `antes: ${antes}`
  );
  escribir(KEYS.FACTURAS, lista.map((x) => (x.id === id ? editada : x)));
}

export function eliminarMovimientoCaja(id: string, pin: string): void {
  exigirCreadorConPin(pin);
  escribir(KEYS.MOV_CAJA, leer<MovimientoCajaManual[]>(KEYS.MOV_CAJA, []).filter((m) => m.id !== id));
}

/** Línea de la OS del gasto: servicio en texto libre (no es producto del catálogo ni pasa por almacén). */
export type ServicioOSGasto = { descripcion: string; cantidad: number; unidad: string; precioUnit: number };

/**
 * OS del gasto con servicios en texto libre: sin catálogo ni kardex. Precios con IGV incluido si es factura (como el
 * importe). Con una sola línea toma el importe del gasto; con varias, su total debe coincidir con el importe.
 */
async function osDeGasto(f: Factura, d: DatosGasto, servicios: ServicioOSGasto[], rol: Rol): Promise<OrdenServicio> {
  const lineas = servicios
    .map((s) => ({ ...s, descripcion: s.descripcion.trim() || (servicios.length === 1 ? d.descripcion.trim() : "") }))
    .filter((s) => s.descripcion);
  if (!lineas.length) throw new ErpError("Describa el servicio de la orden de servicio.");
  if (lineas.some((s) => !(s.cantidad > 0))) throw new ErpError("Cada servicio de la OS necesita una cantidad mayor a 0.");
  const una = lineas.length === 1;
  if (!una && lineas.some((s) => !(s.precioUnit > 0))) throw new ErpError("Cada servicio de la OS necesita precio mayor a 0.");
  const items: ItemPrecio[] = lineas.map((s) => {
    const subtotal = una ? f.total : r2(s.cantidad * s.precioUnit);
    return {
      itemReqId: uid(),
      nombre: s.descripcion,
      cantidad: s.cantidad,
      unidad: s.unidad || "SERVICIO",
      marca: "",
      precioUnit: una ? r2(subtotal / s.cantidad) : r2(s.precioUnit),
      subtotal,
    };
  });
  const afecto = f.igv > 0;
  const { subtotal, igv, total } = una ? { subtotal: f.subtotal, igv: f.igv, total: f.total } : totalesLineas(items, afecto, true);
  if (Math.abs(total - f.total) > 0.05)
    throw new ErpError(`El total de la OS (${soles(total)}) no coincide con el importe del gasto (${soles(f.total)}). Revise cantidades y precios${afecto ? " (con IGV incluido)" : ""}.`);
  // El N° se reserva cuando todo ya validó
  const os = osDirecta(
    { fecha: d.fecha, proveedor: f.proveedor, ruc: f.ruc, concepto: d.descripcion.trim(), origen: "GASTO", gastoId: f.id, gastoNumero: f.numero, items, preciosConIgv: afecto, subtotal, igv, total },
    await reservarNumeroOS(),
    rol,
    `${COMPROBANTES_GASTO[d.comprobante]} ${f.numero}`
  );
  // Servicio libre: no es del catálogo maestro
  os.items = os.items.map((i) => ({ ...i, esCatalogo: false }));
  return os;
}

/** Ítems de la OC opcional del gasto (productos del almacén o escritos a mano). */
export type ItemOCGasto = { nombre: string; unidad: string; cantidad: number; precioUnit: number };

/**
 * "Registrar gasto / compra" con OC opcional y bancarización:
 * - con `items`: emite además una OC (sin cotización) vinculada al gasto; su total debe coincidir con el importe.
 * - con `bancarizacion`: el gasto queda PAGADO desde esa cuenta ("Registrar y pagar"); sin ella queda POR PAGAR.
 *   Pagar requiere bancarización si el total pasa S/ 2,000 o el proveedor tiene RUC (se valida en el formulario).
 */
export async function registrarGastoCompleto(
  d: DatosGasto,
  /** `items`: OC del gasto (productos del catálogo). `servicios`: OS del gasto (texto libre). Solo una de las dos. */
  opc: { items?: ItemOCGasto[]; servicios?: ServicioOSGasto[]; bancarizacion?: Bancarizacion },
  rol: Rol
): Promise<{ gasto: Factura; oc?: OrdenCompra; os?: OrdenServicio; avisoCotizacion?: string }> {
  // Declaración jurada: el N° lo pone el servidor (DJ-0001, DJ-0002…) al final, cuando todo lo demás ya validó
  const esDJ = d.comprobante === "DJ";
  const f = prepararGasto(esDJ ? { ...d, numero: DJ_AUTO } : d.comprobante === "SIN_COMPROBANTE" ? { ...d, numero: numeroSinComprobante() } : d, rol);
  const docGasto = montoDocumento(f.total, f.moneda, f.tipoCambio, f.totalUsd);
  const b = opc.bancarizacion ? validarBancarizacion(opc.bancarizacion, docGasto.monto, docGasto.enDolares, [f.id]) : undefined;
  let oc: OrdenCompra | undefined;
  let os: OrdenServicio | undefined;
  if (opc.items && opc.servicios) throw new ErpError("Elija una sola orden: OC u OS.");
  if (opc.servicios) os = await osDeGasto(f, d, opc.servicios, rol);
  if (opc.items) {
    const filas = opc.items.filter((i) => i.nombre.trim());
    if (!filas.length) throw new ErpError("Agregue al menos un producto a la orden de compra.");
    if (filas.some((i) => !(i.cantidad > 0) || !(i.precioUnit > 0))) throw new ErpError("Cada producto de la OC necesita cantidad y precio mayores a 0.");
    // Gasto sin stock: no exige el catálogo maestro (el producto nuevo se registra recién al ingresar a almacén)
    const items: ItemPrecio[] = canonizarItemsLibre(filas).map((i) => ({
      itemReqId: uid(),
      nombre: i.nombre,
      ...(i.productoId ? { productoId: i.productoId, sku: i.sku } : {}),
      cantidad: i.cantidad,
      unidad: i.unidad || "UND",
      marca: "",
      precioUnit: r2(i.precioUnit),
      subtotal: r2(i.cantidad * i.precioUnit),
    }));
    // Mismo criterio que el gasto: precios con IGV incluido; la factura desglosa el IGV, boleta / recibo / DJ no
    const afecto = f.igv > 0;
    // El total de la OC es el importe del comprobante (lo que se paga): si las líneas difieren por céntimos o redondeo,
    // no se bloquea el registro. Las líneas quedan como se digitaron.
    const { subtotal, igv, total } = desglosarIgv(f.total, afecto);
    const numero = formatear("OC", await siguiente("OC"));
    oc = {
      id: uid(),
      numero,
      fecha: d.fecha,
      cotizacionId: "",
      cotizacionNumero: "-",
      reqId: "",
      reqNumero: "-",
      proveedor: f.proveedor,
      ruc: f.ruc,
      formaPago: "CONTADO",
      tiempoEntrega: "Inmediato",
      lugarEntrega: "-",
      items,
      preciosConIgv: afecto,
      subtotal,
      igv,
      total,
      // El gasto ya trae su comprobante: la OC nace con factura (fin del flujo)
      estado: "FACTURADA",
      gastoId: f.id,
      ...(b ? { bancarizacion: b, caja: b.caja, cuentaOrigenPago: cuentaOrigenDeCaja(b.caja) } : {}),
      historial: [evento(rol, "Orden de compra emitida desde Registrar gasto", `${COMPROBANTES_GASTO[d.comprobante]} ${f.numero}`)],
    };
    f.ocId = oc.id;
    f.ocNumero = numero;
  }
  if (esDJ) {
    const numero = await siguienteDJ();
    const poner = (h: EventoHistorial[]) => h.map((e) => (e.detalle ? { ...e, detalle: e.detalle.replace(DJ_AUTO, numero) } : e));
    f.numero = numero;
    f.djEstado = "PENDIENTE";
    f.historial = poner(f.historial);
    if (oc) oc.historial = poner(oc.historial);
    if (os) {
      os.gastoNumero = numero;
      os.historial = poner(os.historial);
    }
  }
  if (b) {
    f.estadoPago = "PAGADA";
    f.caja = b.caja;
    f.bancarizacion = b;
    f.historial = [...f.historial, evento(rol, "Marcada como PAGADA", textoBancarizacion(b))];
  }
  // Cotización del proveedor: sin N° del proveedor, el sistema reserva COT-PROV-0001-2026 (al final, cuando todo validó).
  // Si la numeración aún no está en Supabase, el gasto se guarda igual y el código se asigna después (al abrir su PDF).
  let avisoCotizacion: string | undefined;
  if (!f.cotizacionProveedor) {
    try {
      f.cotizacionProveedor = await reservarCotizacionProveedor();
      f.cotizacionAuto = true;
    } catch (e) {
      avisoCotizacion = (e as Error).message;
    }
  }
  if (f.cotizacionProveedor) {
    const texto = `Cotización ${f.cotizacionProveedor}${f.cotizacionAuto ? " (generada: el proveedor no entregó cotización)" : " del proveedor"}`;
    f.historial = [...f.historial, evento(rol, "Cotización registrada", texto)];
  }
  // Gasto marcado "Sin comprobante": se le genera su declaración jurada de sustento (DJ-0042). Con factura, boleta u
  // otro comprobante no. Si la numeración falla, el gasto se guarda igual y la DJ se genera después al abrir el
  // Registro de gastos (generarDJsPendientes).
  if (requiereDJAutomatica(f)) {
    try {
      f.djNumero = await siguienteDJ();
      f.djEstado = "PENDIENTE";
      f.historial = [...f.historial, evento(rol, "Declaración jurada generada", `${f.djNumero} (gasto sin comprobante)`)];
    } catch {
      /* se genera luego */
    }
  }
  if (oc) escribir(KEYS.ORDENES, [oc, ...getOrdenes()]);
  if (os) escribir(KEYS.ORDENES_SERVICIO, [os, ...getOrdenesServicio()]);
  escribir(KEYS.FACTURAS, [f, ...getFacturas()]);
  return { gasto: f, oc, os, avisoCotizacion };
}

/**
 * Reserva el siguiente código de cotización interna del año en Supabase (atómico): COT-PROV-0001-2026.
 * Se usa cuando el proveedor no entregó cotización (supabase/migrations/20261118_cotizacion_proveedor_gasto.sql).
 */
async function reservarCotizacionProveedor(): Promise<string> {
  if (vistaSede?.modo === "sucursal") {
    const anio = Number(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric" }).format(new Date()));
    const n = await siguienteSede(`COTPROV_${anio}` as Serie, vistaSede.propia);
    return `COT-PROV-SEC-${String(n).padStart(4, "0")}-${anio}`;
  }
  const { data, error } = await createClient().rpc("siguiente_numero_cot_prov");
  if (error) {
    if (error.code === "42501") throw new ErpError(error.message);
    if (error.code === "PGRST202" || /could not find the function/i.test(error.message))
      throw new ErpError("Falta la numeración de cotizaciones en Supabase: ejecute supabase/migrations/20261118_cotizacion_proveedor_gasto.sql.");
    throw new ErpError(`No se pudo generar el código de cotización: ${error.message}`);
  }
  const anio = Number(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric" }).format(new Date()));
  return `COT-PROV-${String(Number(data)).padStart(4, "0")}-${anio}`;
}

/** Gasto antiguo o guardado sin código de cotización: le asigna COT-PROV-xxxx-AAAA una sola vez. */
export async function cotizacionGasto(facturaId: string): Promise<Factura> {
  const f = getFacturas().find((x) => x.id === facturaId);
  if (!f) throw new ErpError("Gasto no encontrado.");
  if (f.cotizacionProveedor || !f.esGastoTesoreria || f.tipoGasto === "PLANILLA") return f;
  const cotizacionProveedor = await reservarCotizacionProveedor();
  const nuevo: Factura = {
    ...f,
    cotizacionProveedor,
    cotizacionAuto: true,
    historial: [...f.historial, evento("TESORERIA", "Cotización registrada", `Cotización ${cotizacionProveedor} (generada: el proveedor no entregó cotización)`)],
  };
  escribir(KEYS.FACTURAS, getFacturas().map((x) => (x.id === facturaId ? nuevo : x)));
  return nuevo;
}

/** Valida el gasto y arma la fila de Facturas (sin guardar). */
function prepararGasto(d: DatosGasto, rol: Rol): Factura {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.fecha)) throw new ErpError("Fecha del gasto inválida. Use DD/MM/AAAA.");
  if (d.fecha > hoy()) throw new ErpError("La fecha del gasto no puede ser futura.");
  if (!(d.tipoGasto in TIPOS_GASTO)) throw new ErpError("Seleccione el tipo de gasto.");
  if (!d.descripcion.trim()) throw new ErpError("Describa el gasto.");
  const enUsd = d.moneda === "USD";
  if (enUsd) {
    if (!(Number(d.importeUsd) > 0)) throw new ErpError("Ingrese el importe total en dólares (US$).");
    if (!(Number(d.tipoCambio) >= TC_MIN && Number(d.tipoCambio) <= TC_MAX))
      throw new ErpError(`Ingrese el tipo de cambio del día (S/ por US$, entre ${TC_MIN} y ${TC_MAX}).`);
  }
  // En dólares, el importe en soles sale siempre de US$ × tipo de cambio
  const total = enUsd ? solesDeUsd(d.importeUsd as number, d.tipoCambio as number) : r2(Number(d.importe));
  if (!(total > 0)) throw new ErpError("El importe total debe ser mayor a 0.");
  if (!(d.comprobante in COMPROBANTES_GASTO)) throw new ErpError("Seleccione el tipo de comprobante.");
  const numero = d.numero.trim().toUpperCase();
  if (!numero) throw new ErpError(`Ingrese el N° de ${COMPROBANTES_GASTO[d.comprobante].toLowerCase()}.`);
  const re = NUM_GASTO[d.comprobante];
  if (re && !re.test(numero)) throw new ErpError(`N° de ${COMPROBANTES[d.comprobante].toLowerCase()} inválido. Ej: ${EJEMPLO_NUMERO[d.comprobante]}`);
  const proveedor = d.proveedor.trim().toUpperCase();
  if (!proveedor) throw new ErpError(d.comprobante === "DJ" ? "Indique el nombre de quien declara." : "Indique el proveedor o agencia.");
  const ruc = d.ruc.trim();
  // 010101: documento ficticio de VARIOS/SIN DATOS, solo con ese proveedor
  if (ruc === RUC_VARIOS && !esProveedorVarios(proveedor)) throw new ErpError(`El N° ${RUC_VARIOS} es solo para el proveedor ${PROVEEDOR_VARIOS}.`);
  if (ruc && ruc !== RUC_VARIOS && !/^\d{8}$/.test(ruc) && !/^\d{11}$/.test(ruc)) throw new ErpError("RUC (11 dígitos) o DNI (8 dígitos) inválido.");
  // VARIOS/SIN DATOS (010101) se acepta con cualquier comprobante salvo DJ / RHE, también con factura
  if (d.comprobante === "FACTURA" && ruc.length !== 11 && !(esProveedorVarios(proveedor) && ruc === RUC_VARIOS))
    throw new ErpError("La factura requiere el RUC del proveedor.");
  if (esProveedorVarios(proveedor) && ruc && ruc !== RUC_VARIOS)
    throw new ErpError(`Con RUC el gasto va a nombre de la razón social de SUNAT, no de ${PROVEEDOR_VARIOS}. Valide el RUC y se completa solo.`);
  if (esProveedorVarios(proveedor) && (d.comprobante === "DJ" || d.comprobante === "RXH"))
    throw new ErpError(d.comprobante === "DJ" ? "Indique el nombre de quien declara." : "Indique la persona que emite el recibo por honorarios.");
  if (d.comprobante === "RXH" && !ruc) throw new ErpError("El recibo por honorarios requiere el RUC (10…) o DNI de la persona.");
  if (d.comprobante === "DJ" && !/^\d{8}$/.test(ruc)) throw new ErpError("La declaración jurada solo lleva el DNI (8 dígitos) de quien declara.");
  if (d.comprobante === "DJ" && total > TOPE_DJ_MOVILIDAD_DIA)
    throw new ErpError(`La declaración jurada de movilidad tiene un tope de ${soles(TOPE_DJ_MOVILIDAD_DIA)} por día (SUNAT). Registre un día por declaración.`);
  if (ruc.length === 11 && !rucValido(ruc)) throw new ErpError("RUC inválido (dígito verificador).");
  exigirRucSunat(ruc, "del proveedor");
  // Con VARIOS/SIN DATOS (010101) ni el nombre ni el documento distinguen a nadie: no se busca duplicado.
  const generico = esProveedorVarios(proveedor);
  if (!generico && (getFacturas().some((f) => f.numero === numero && (ruc ? f.ruc === ruc : f.proveedor === proveedor)) || (ruc && getCompras().some((c) => c.numero === numero && c.ruc === ruc))))
    throw new ErpError(`El comprobante ${numero} de ${proveedor} ya fue registrado.`);
  if (d.detraccion && !(d.detraccionPorc > 0 && d.detraccionPorc <= 100)) throw new ErpError("Indique el % de detracción.");
  if (d.archivos.some((a) => a.dataUrl.length > MAX_ARCHIVO * 1.4)) throw new ErpError("Cada archivo debe pesar como máximo 1.5 MB.");

  // Factura: el importe incluye IGV (crédito fiscal). Boleta / DJ / recibo: sin IGV separado.
  const subtotal = d.comprobante === "FACTURA" ? r2(total / (1 + IGV)) : total;
  const { monto, neto: netoDetraccion } = calcularDetraccion(total, d.detraccion, d.detraccionPorc);
  // RHE por más de S/ 1,500: se retiene el 8 % (4ta categoría) y se paga el neto
  const retencion = d.comprobante === "RXH" ? retencionRHE(total, d.retencion ?? true) : 0;
  const neto = r2(netoDetraccion - retencion);
  const suministro = d.comprobante === "SERVICIO_PUBLICO" ? d.suministro?.trim().toUpperCase() : undefined;
  const cotizacion = (d.cotizacion ?? "").trim().toUpperCase();
  if (cotizacion.length > 40) throw new ErpError("El N° de cotización del proveedor es demasiado largo (máx. 40 caracteres).");
  if (/^COT-PROV-/.test(cotizacion)) throw new ErpError("COT-PROV-… es el código que genera el sistema. Deje el campo vacío para generarlo.");
  const f: Factura = {
    id: uid(),
    tipo: d.comprobante === "DJ" ? "DECLARACION_JURADA" : "FACTURA",
    numero,
    fecha: d.fecha,
    fechaVencimiento: d.fecha,
    ocId: "",
    ocNumero: "-",
    reqId: "",
    reqNumero: "-",
    proveedor,
    ruc,
    subtotal,
    igv: r2(total - subtotal),
    total,
    estadoPago: "POR_PAGAR",
    historial: [evento(rol, "Gasto de Tesorería registrado", `${TIPOS_GASTO[d.tipoGasto]} · ${COMPROBANTES_GASTO[d.comprobante]} ${numero}${monto ? ` · detracción ${d.detraccionPorc}% S/ ${monto.toFixed(2)}` : ""}${retencion ? ` · retención 4ta ${PORC_RETENCION_RHE}% S/ ${retencion.toFixed(2)}` : ""}${enUsd ? ` · US$ ${r2(Number(d.importeUsd)).toFixed(2)} × T.C. ${Number(d.tipoCambio).toFixed(3)} = S/ ${total.toFixed(2)}` : ""}`)],
    esGastoTesoreria: true,
    ...(enUsd ? { moneda: "USD" as const, tipoCambio: Number(d.tipoCambio), totalUsd: r2(Number(d.importeUsd)) } : {}),
    tipoGasto: d.tipoGasto,
    descripcion: d.descripcion.trim(),
    comprobanteGasto: d.comprobante,
    ...(d.detraccion ? { detraccionPorc: d.detraccionPorc, detraccionMonto: monto } : {}),
    ...(retencion ? { retencionPorc: PORC_RETENCION_RHE, retencionMonto: retencion } : {}),
    ...(suministro ? { suministro } : {}),
    ...(cotizacion ? { cotizacionProveedor: cotizacion, cotizacionAuto: false } : {}),
    netoPagar: neto,
    ...(d.archivos.length ? { archivos: d.archivos } : {}),
    creadoPor: usuarioActual(),
  };
  return f;
}

/** Campos que se pueden corregir en un gasto POR PAGAR (el tipo de comprobante y la OC no cambian). */
export type EdicionGasto = Pick<Factura, "numero" | "fecha" | "proveedor" | "ruc" | "descripcion"> & { tipoGasto: TipoGasto; importe: number; cotizacion?: string };

/**
 * Quién puede editar un gasto: solo gastos de Tesorería POR PAGAR (no los egresos de planilla),
 * y solo quien lo registró o el creador. Los antiguos sin autor los edita el rol Tesorería.
 */
export function permisoEditarGasto(f: Factura, sesion: { usuario: string; rol: string; soloLectura: boolean } | null): { ok: boolean; motivo: string } {
  if (!f.esGastoTesoreria || f.tipoGasto === "PLANILLA") return { ok: false, motivo: "Solo se editan gastos registrados en Tesorería" };
  if (f.estadoPago !== "POR_PAGAR") return { ok: false, motivo: "Documento ya procesado" };
  if (!sesion || sesion.soloLectura) return { ok: false, motivo: "Su usuario es de solo lectura" };
  if (sesion.rol === "creador") return { ok: true, motivo: "" };
  // Williams (2026-12-08): cualquier usuario con acceso a Finanzas (Tesorería y Planilla) edita los gastos por pagar
  if (sesion.rol === "tesoreria" || sesion.rol === "planilla") return { ok: true, motivo: "" };
  const esAutor = f.creadoPor ? f.creadoPor === sesion.usuario : false;
  return esAutor ? { ok: true, motivo: "" } : { ok: false, motivo: "Solo quien lo registró puede editarlo" };
}

/** Corrige un gasto POR PAGAR. Con OC vinculada el importe no cambia (debe coincidir con la OC). */
/**
 * Nota de crédito (resta) o de débito (suma) del proveedor vinculada a un gasto registrado: ajusta su total,
 * IGV, detracción, retención y neto a pagar, y deja la nota en su historial. Gasto en US$: el monto de la nota
 * viene en dólares y se pasa a soles con el tipo de cambio del gasto.
 */
export function aplicarNotaAGasto(
  gastoId: string,
  n: { tipo: "CREDITO" | "DEBITO"; numero: string; fecha: string; monto: number; motivo?: string; archivo?: ArchivoGasto; ruc?: string },
  rol: Rol
): Factura {
  const lista = getFacturas();
  const f = lista.find((x) => x.id === gastoId);
  if (!f || !f.esGastoTesoreria) throw new ErpError("Gasto no encontrado.");
  const numero = n.numero.trim().toUpperCase();
  if (!/^[A-Z0-9]{4}-\d{1,8}$/.test(numero)) throw new ErpError("N° de la nota inválido. Ej: FC01-45");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(n.fecha) || n.fecha > hoy()) throw new ErpError("Fecha de la nota inválida (no puede ser futura).");
  if (n.fecha < f.fecha) throw new ErpError("La nota no puede ser anterior al comprobante que modifica.");
  if (n.ruc && f.ruc && f.ruc !== RUC_VARIOS && n.ruc !== f.ruc) throw new ErpError(`La nota es del RUC ${n.ruc} y el gasto del RUC ${f.ruc}: vincúlela al comprobante del mismo proveedor.`);
  if (lista.some((x) => (x.notas ?? []).some((y) => y.numero === numero && x.ruc === f.ruc))) throw new ErpError(`La nota ${numero} ya fue aplicada.`);
  const enUsd = f.moneda === "USD" && !!f.tipoCambio;
  const montoUsd = enUsd ? r2(Number(n.monto)) : undefined;
  const monto = enUsd ? solesDeUsd(Number(n.monto), f.tipoCambio as number) : r2(Number(n.monto));
  if (!(monto > 0)) throw new ErpError("El monto de la nota debe ser mayor a 0.");
  const signo = n.tipo === "CREDITO" ? -1 : 1;
  const total = r2(f.total + signo * monto);
  if (total < 0) throw new ErpError(`La nota de crédito (${soles(monto)}) supera el total del gasto (${soles(f.total)}).`);
  const comp = f.comprobanteGasto ?? "FACTURA";
  const subtotal = comp === "FACTURA" ? r2(total / (1 + IGV)) : total;
  const { monto: detr, neto: netoDetraccion } = calcularDetraccion(total, !!f.detraccionPorc, f.detraccionPorc ?? 0);
  const retencion = comp === "RXH" ? retencionRHE(total, f.retencionPorc !== undefined || f.total <= TOPE_RETENCION_RHE) : 0;
  const nombre = n.tipo === "CREDITO" ? "Nota de crédito" : "Nota de débito";
  const pagado = f.estadoPago === "PAGADA";
  const nota: NotaGasto = {
    tipo: n.tipo,
    numero,
    fecha: n.fecha,
    monto,
    ...(montoUsd !== undefined ? { montoUsd } : {}),
    ...(n.motivo?.trim() ? { motivo: n.motivo.trim().slice(0, 200) } : {}),
    ...(n.archivo ? { archivo: n.archivo } : {}),
    registradoPor: usuarioActual(),
    registradoEn: new Date().toISOString(),
  };
  const detalle = [
    `${nombre} ${numero} ${signo < 0 ? "−" : "+"}${soles(monto)}${montoUsd !== undefined ? ` (US$ ${montoUsd.toFixed(2)})` : ""}`,
    `total ${soles(f.total)} → ${soles(total)}`,
    pagado && (signo < 0 ? `ya pagado: saldo a favor ${soles(monto)} por cobrar al proveedor` : `ya pagado: falta pagar ${soles(monto)}`),
  ]
    .filter(Boolean)
    .join(" · ");
  const actualizado: Factura = {
    ...f,
    totalOriginal: f.totalOriginal ?? f.total,
    subtotal,
    igv: r2(total - subtotal),
    total,
    ...(enUsd ? { totalUsd: r2((f.totalUsd ?? 0) + signo * (montoUsd as number)) } : {}),
    ...(f.detraccionPorc ? { detraccionMonto: detr } : {}),
    retencionPorc: retencion ? PORC_RETENCION_RHE : f.retencionPorc,
    retencionMonto: retencion || undefined,
    netoPagar: r2(netoDetraccion - retencion),
    notas: [...(f.notas ?? []), nota],
    historial: [...f.historial, evento(rol, `${nombre} vinculada`, detalle)],
  };
  escribir(KEYS.FACTURAS, lista.map((x) => (x.id === gastoId ? actualizado : x)));
  return actualizado;
}

/** "F001-00004521" y "F001-4521" son el mismo comprobante. */
export const mismoComprobante = (a: string, b: string): boolean => {
  const n = (s: string) => {
    const m = /^([A-Z0-9]{4})-0*(\d+)$/.exec(s.trim().toUpperCase());
    return m ? `${m[1]}-${m[2]}` : s.trim().toUpperCase();
  };
  return n(a) === n(b);
};

export function editarGasto(id: string, c: EdicionGasto, rol: Rol): Factura {
  const lista = getFacturas();
  const f = lista.find((x) => x.id === id);
  if (!f || !f.esGastoTesoreria) throw new ErpError("Gasto no encontrado.");
  if (f.estadoPago !== "POR_PAGAR") throw new ErpError("Documento ya procesado: el gasto ya fue pagado.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(c.fecha) || c.fecha > hoy()) throw new ErpError("Fecha del gasto inválida (no puede ser futura).");
  if (!(c.tipoGasto in TIPOS_GASTO)) throw new ErpError("Seleccione el tipo de gasto.");
  if (!c.descripcion?.trim()) throw new ErpError("Describa el gasto.");
  const comp = f.comprobanteGasto ?? "FACTURA";
  const numero = numeroAutomatico(comp) ? f.numero : c.numero.trim().toUpperCase(); // DJ / sin comprobante: N° del sistema, no se edita
  const re = NUM_GASTO[comp];
  if (!numero || (re && !re.test(numero))) throw new ErpError(`N° de ${COMPROBANTES_GASTO[comp].toLowerCase()} inválido.`);
  const proveedor = c.proveedor.trim().toUpperCase();
  if (!proveedor) throw new ErpError("Indique el proveedor o agencia.");
  const ruc = c.ruc.trim();
  // 010101: documento ficticio de VARIOS/SIN DATOS, solo con ese proveedor
  if (ruc === RUC_VARIOS && !esProveedorVarios(proveedor)) throw new ErpError(`El N° ${RUC_VARIOS} es solo para el proveedor ${PROVEEDOR_VARIOS}.`);
  if (ruc && ruc !== RUC_VARIOS && !/^\d{8}$/.test(ruc) && !/^\d{11}$/.test(ruc)) throw new ErpError("RUC (11 dígitos) o DNI (8 dígitos) inválido.");
  if (comp === "FACTURA" && ruc.length !== 11 && !(esProveedorVarios(proveedor) && ruc === RUC_VARIOS))
    throw new ErpError("La factura requiere el RUC del proveedor.");
  if (ruc.length === 11 && !rucValido(ruc)) throw new ErpError("RUC inválido (dígito verificador).");
  exigirRucSunat(ruc, "del proveedor");
  if (!esProveedorVarios(proveedor) && lista.some((x) => x.id !== id && x.numero === numero && (ruc ? x.ruc === ruc : x.proveedor === proveedor)))
    throw new ErpError(`El comprobante ${numero} de ${proveedor} ya fue registrado.`);
  const total = f.ocId ? f.total : r2(Number(c.importe));
  if (!(total > 0)) throw new ErpError("El importe total debe ser mayor a 0.");
  if (comp === "DJ" && total > TOPE_DJ_MOVILIDAD_DIA) throw new ErpError(`La declaración jurada de movilidad tiene un tope de ${soles(TOPE_DJ_MOVILIDAD_DIA)} por día (SUNAT).`);
  const subtotal = comp === "FACTURA" ? r2(total / (1 + IGV)) : total;
  const { monto, neto: netoDetraccion } = calcularDetraccion(total, !!f.detraccionPorc, f.detraccionPorc ?? 0);
  // RHE: la retención sigue la decisión del registro (si se quitó con un importe > S/ 1,500, sigue sin retención)
  const retencion = comp === "RXH" ? retencionRHE(total, f.retencionPorc !== undefined || f.total <= TOPE_RETENCION_RHE) : 0;
  const neto = r2(netoDetraccion - retencion);
  // Cotización: si llega la del proveedor, reemplaza al código generado; vacío conserva el actual
  const cot = (c.cotizacion ?? "").trim().toUpperCase();
  if (cot.length > 40) throw new ErpError("El N° de cotización del proveedor es demasiado largo (máx. 40 caracteres).");
  if (cot && /^COT-PROV-/.test(cot) && cot !== f.cotizacionProveedor) throw new ErpError("COT-PROV-… es el código que genera el sistema; no se escribe a mano.");
  const cambiaCot = !!cot && cot !== f.cotizacionProveedor;
  const cambios = [
    numero !== f.numero && `N° ${f.numero} → ${numero}`,
    total !== f.total && `importe ${soles(f.total)} → ${soles(total)}`,
    cambiaCot && `cotización ${f.cotizacionProveedor ?? "-"} → ${cot}`,
  ]
    .filter(Boolean)
    .join(" · ");
  const editado: Factura = {
    ...f,
    numero,
    fecha: c.fecha,
    fechaVencimiento: f.fechaVencimiento === f.fecha ? c.fecha : f.fechaVencimiento,
    proveedor,
    ruc,
    descripcion: c.descripcion.trim(),
    tipoGasto: c.tipoGasto,
    subtotal,
    igv: r2(total - subtotal),
    total,
    ...(f.detraccionPorc ? { detraccionMonto: monto } : {}),
    retencionPorc: retencion ? PORC_RETENCION_RHE : undefined,
    retencionMonto: retencion || undefined,
    netoPagar: neto,
    ...(cambiaCot ? { cotizacionProveedor: cot, cotizacionAuto: false } : {}),
    // Gasto en dólares: los US$ del comprobante no cambian; el nuevo importe en soles ajusta el tipo de cambio
    ...(f.moneda === "USD" && f.totalUsd && total !== f.total ? { tipoCambio: Math.round((total / f.totalUsd) * 10000) / 10000 } : {}),
    editadoPor: usuarioActual(),
    editadoEn: new Date().toISOString(),
    historial: [...f.historial, evento(rol, "Gasto editado", cambios || undefined)],
  };
  escribir(KEYS.FACTURAS, lista.map((x) => (x.id === id ? editado : x)));
  return editado;
}

/**
 * EGRESO de Tesorería por el pago de una planilla semanal (ej. solo trabajadores con sueldo diario).
 * Queda en Facturas como gasto de Tesorería tipo PLANILLA, ya PAGADA (no lleva comprobante de proveedor).
 */
export function registrarEgresoPlanilla(
  d: { periodo: string; grupo: string; desde: string; hasta: string; total: number; trabajadores: number; historialId: string; caja?: string },
  rol: Rol
): Factura {
  const total = r2(d.total);
  if (!(total > 0)) throw new ErpError("El total a pagar debe ser mayor a 0.");
  const numero = `PLLA ${d.periodo} ${d.grupo}`.toUpperCase();
  if (getFacturas().some((f) => f.tipoGasto === "PLANILLA" && f.numero === numero)) throw new ErpError(`El egreso ${numero} ya está registrado en Tesorería.`);
  const fecha = hoy();
  const rango = d.desde && d.hasta ? ` · del ${fechaPE(d.desde)} al ${fechaPE(d.hasta)}` : "";
  const f: Factura = {
    id: uid(),
    tipo: "FACTURA",
    numero,
    fecha,
    fechaVencimiento: fecha,
    ocId: "",
    ocNumero: "-",
    reqId: "",
    reqNumero: "-",
    proveedor: "PLANILLA DE TRABAJADORES",
    ruc: "",
    subtotal: total,
    igv: 0,
    total,
    estadoPago: "PAGADA",
    historial: [evento(rol, "Egreso por planilla semanal", `${d.periodo} · ${d.grupo} · ${d.trabajadores} trabajador(es)${rango} · historial ${d.historialId}`)],
    esGastoTesoreria: true,
    tipoGasto: "PLANILLA",
    descripcion: `Pago planilla ${d.periodo} - ${d.grupo} (${d.trabajadores} trabajadores)${rango}`,
    comprobanteGasto: "RECIBO",
    netoPagar: total,
    ...(d.caja ? { caja: d.caja } : {}),
  };
  escribir(KEYS.FACTURAS, [f, ...getFacturas()]);
  return f;
}

/**
 * IGV de la compra. Factura y boleta: precios con IGV incluido (se desglosa base = total / 1.18). Recibos, DJ, ticket y
 * sin comprobante: sin IGV. Compras con factura anteriores (`preciosConIgv = false`): precios sin IGV (+18 %).
 */
export function totalesCompra(tipo: Compra["tipoComprobante"], items: { cantidad: number; precioUnit: number }[], preciosConIgv = true) {
  const suma = r2(items.reduce((a, i) => a + r2((i.cantidad || 0) * (i.precioUnit || 0)), 0));
  if (tipo === "BOLETA" || (tipo === "FACTURA" && preciosConIgv)) {
    const subtotal = r2(suma / (1 + IGV));
    return { subtotal, igv: r2(suma - subtotal), total: suma };
  }
  if (tipo !== "FACTURA") return { subtotal: suma, igv: 0, total: suma };
  const igv = r2(suma * IGV);
  return { subtotal: suma, igv, total: r2(suma + igv) };
}

/** Registra la compra y suma las cantidades al stock de la sede. Valida todo antes de escribir. */
export type DatosCompra = Pick<Compra, "fecha" | "proveedorId" | "tipoComprobante" | "numero" | "sede"> &
  Partial<Pick<Compra, "caja" | "pago" | "preciosConIgv" | "archivos" | "moneda" | "tipoCambio">> & { items: Omit<ItemCompra, "subtotal">[]; /** "Generar Orden de Compra OC / de Servicio OS" */ generarOrden?: OrdenAGenerar };

export const docCompra = (c: Pick<Compra, "tipoComprobante" | "numero">) => `${COMPROBANTES[c.tipoComprobante] ?? "Factura"} ${c.numero}`;

/**
 * OC de una compra con ingreso a stock: nace APROBADA (ya tiene comprobante y la mercadería ya entró),
 * marcada como ingresada para que Almacén no la vuelva a ingresar. `previa`: la OC ya vinculada (al editar).
 */
function ocDeCompra(c: Compra, numero: string, rol: Rol, previa?: OrdenCompra): OrdenCompra {
  const items: ItemPrecio[] = (c.items as (ItemCompra & { productoId?: string; sku?: string })[]).map((i) => ({
    itemReqId: i.id,
    nombre: i.nombre,
    ...(i.productoId ? { productoId: i.productoId, sku: i.sku } : {}),
    cantidad: i.cantidad,
    unidad: i.unidad || "UND",
    marca: "",
    precioUnit: i.precioUnit,
    subtotal: i.subtotal,
  }));
  const b = c.pago?.bancarizacion;
  const base: OrdenCompra = previa ?? {
    id: uid(),
    numero,
    fecha: c.fecha,
    cotizacionId: "",
    cotizacionNumero: "-",
    reqId: "",
    reqNumero: "-",
    proveedor: c.proveedor,
    ruc: c.ruc,
    formaPago: "CONTADO",
    tiempoEntrega: "Inmediato",
    lugarEntrega: c.sede,
    items: [],
    subtotal: 0,
    igv: 0,
    total: 0,
    estado: "APROBADA",
    historial: [evento(rol, "Orden de compra generada desde Compra con ingreso a stock", docCompra(c))],
  };
  const caja = b?.caja ?? c.caja;
  return {
    ...base,
    fecha: c.fecha,
    proveedor: c.proveedor,
    ruc: c.ruc,
    formaPago: c.pago?.formaPago === "CREDITO" ? "CREDITO 30 DIAS" : "CONTADO",
    almacenIngreso: c.sede,
    lugarEntrega: c.sede,
    items,
    // Mismos precios que la compra: con IGV incluido (factura nueva o boleta)
    preciosConIgv: c.tipoComprobante === "BOLETA" || (c.tipoComprobante === "FACTURA" && c.preciosConIgv === true),
    subtotal: c.subtotal,
    igv: c.igv,
    total: c.total,
    compraId: c.id,
    ingresadaAlmacen: true,
    // Pago pendiente: sin bancarización (se quita la de antes si la compra pasó a PENDIENTE)
    bancarizacion: b,
    caja,
    cuentaOrigenPago: caja ? cuentaOrigenDeCaja(caja) : undefined,
    historial: previa ? [...previa.historial, evento(rol, "Actualizada por edición de la compra", `${docCompra(c)} · ${soles(c.total)}`)] : base.historial,
  };
}

/**
 * OS de una compra con ingreso a stock: nace APROBADA con los mismos productos y precios que la compra (con IGV
 * incluido si la compra lo tiene); los totales son los de la compra. `previa`: la OS ya vinculada (al editar).
 */
function osDeCompra(c: Compra, numero: string, rol: Rol, previa?: OrdenServicio): OrdenServicio {
  // Líneas con IGV incluido (como la compra) cuando hay IGV; las compras con factura anteriores, sin IGV
  const conIgvIncluido = c.igv > 0 && (c.tipoComprobante === "BOLETA" || c.preciosConIgv === true);
  const items: ItemPrecio[] = (c.items as (ItemCompra & { productoId?: string; sku?: string })[]).map((i) => ({
    itemReqId: i.id,
    nombre: i.nombre,
    ...(i.productoId ? { productoId: i.productoId, sku: i.sku } : {}),
    cantidad: i.cantidad,
    unidad: i.unidad || "UND",
    marca: "",
    precioUnit: i.precioUnit,
    subtotal: i.subtotal,
  }));
  const datos = {
    fecha: c.fecha,
    proveedor: c.proveedor,
    ruc: c.ruc,
    concepto: `Compra ${docCompra(c)}`,
    origen: "COMPRA" as const,
    compraId: c.id,
    compraNumero: c.numero,
    items,
    preciosConIgv: conIgvIncluido,
    subtotal: c.subtotal,
    igv: c.igv,
    total: c.total,
    formaPago: c.pago?.formaPago === "CREDITO" ? ("CREDITO 30 DIAS" as const) : ("CONTADO" as const),
    lugarServicio: c.sede,
  };
  if (!previa) return osDirecta(datos, numero, rol, docCompra(c));
  const nueva = osDirecta(datos, previa.numero, rol, docCompra(c));
  // Conserva id, estado (una OS anulada sigue anulada) y quién la aprobó
  return { ...previa, ...nueva, id: previa.id, estado: previa.estado, aprobadoPor: previa.aprobadoPor, creadoPor: previa.creadoPor, historial: [...previa.historial, evento(rol, "Actualizada por edición de la compra", `${docCompra(c)} · ${soles(c.total)}`)] };
}

/** Orden (OC u OS) que la compra ya tiene vinculada; una compra lleva solo una. */
function ordenesDeCompra(c?: Compra): { oc?: OrdenCompra; os?: OrdenServicio } {
  if (!c) return {};
  return {
    oc: c.ordenCompraId ? getOrdenes().find((o) => o.id === c.ordenCompraId) : undefined,
    os: c.ordenServicioId ? getOrdenesServicio().find((o) => o.id === c.ordenServicioId) : undefined,
  };
}

/**
 * Genera o actualiza la OC / OS de la compra. Reserva el N° antes de tocar el stock; si la compra ya tiene una
 * orden, se actualiza esa y no se crea otra. Devuelve lo que hay que escribir al final.
 */
async function prepararOrdenCompra(quiere: OrdenAGenerar | undefined, rol: Rol, vieja?: Compra) {
  const previa = ordenesDeCompra(vieja);
  const tipo: OrdenAGenerar = previa.oc ? "OC" : previa.os ? "OS" : quiere ?? "NINGUNA";
  const numero = tipo === "OC" && !previa.oc ? formatear("OC", await siguiente("OC")) : tipo === "OS" && !previa.os ? await reservarNumeroOS() : undefined;
  return {
    /** Se llama con la compra ya corregida (al editar), justo antes de guardar. */
    armar(c: Compra): { oc?: OrdenCompra; os?: OrdenServicio } {
      if (tipo === "OC") {
        const oc = ocDeCompra(c, numero ?? previa.oc!.numero, rol, previa.oc);
        c.ordenCompraId = oc.id;
        c.ordenCompraNumero = oc.numero;
        const ordenes = getOrdenes();
        escribir(KEYS.ORDENES, previa.oc ? ordenes.map((o) => (o.id === oc.id ? oc : o)) : [oc, ...ordenes]);
        return { oc };
      }
      if (tipo === "OS") {
        const os = osDeCompra(c, numero ?? previa.os!.numero, rol, previa.os);
        c.ordenServicioId = os.id;
        c.ordenServicioNumero = os.numero;
        const lista = getOrdenesServicio();
        escribir(KEYS.ORDENES_SERVICIO, previa.os ? lista.map((o) => (o.id === os.id ? os : o)) : [os, ...lista]);
        return { os };
      }
      return {};
    },
  };
}

/** N° de una compra con DJ (correlativo del servidor) o sin comprobante; al editar sin cambiar el tipo se conserva. */
async function numeroCompraAuto(tipo: Compra["tipoComprobante"], vieja?: Compra): Promise<string | undefined> {
  if (!numeroAutomatico(tipo)) return undefined;
  if (vieja?.tipoComprobante === tipo) return vieja.numero;
  return tipo === "DJ" ? siguienteDJ() : numeroSinComprobante();
}

export async function registrarCompra(data: DatosCompra, rol: Rol): Promise<{ compra: Compra; oc?: OrdenCompra; os?: OrdenServicio }> {
  const compra: Compra = { ...prepararCompra(data), id: uid(), creadoPor: usuarioActual(), historial: [] };
  compra.numero = (await numeroCompraAuto(compra.tipoComprobante)) ?? compra.numero;
  const orden = await prepararOrdenCompra(data.generarOrden, rol);
  ingresarStock(compra.sede, itemsCostoCompra(compra), { tipo: "INGRESO", documento: docCompra(compra) });
  const { oc, os } = orden.armar(compra);
  const n = oc?.numero ?? os?.numero;
  compra.historial = [evento(rol, "Compra registrada", `${compra.numero} · ${compra.proveedor} · ingreso a ${compra.sede} · ${textoPagoCompra(compra)}${n ? ` · ${n}` : ""}`)];
  await ponerDJCompra(compra, rol);
  escribir(KEYS.COMPRAS, [compra, ...getCompras()]);
  return { compra, oc, os };
}

/**
 * Corrige una compra registrada: devuelve al almacén (AJUSTE en el kardex) lo que ingresó y vuelve a ingresar
 * lo corregido. Si esos productos ya se usaron (no alcanza el stock), no se puede editar: se avisa antes de tocar nada.
 * Si la compra tiene OC u OS, se actualiza con los datos corregidos; si no tenía y se elige una, se crea.
 */
export async function editarCompra(id: string, data: DatosCompra, rol: Rol): Promise<{ compra: Compra; oc?: OrdenCompra; os?: OrdenServicio }> {
  const lista = getCompras();
  const vieja = lista.find((c) => c.id === id);
  if (!vieja) throw new ErpError("Compra no encontrada.");
  const nueva = prepararCompra(data, id);
  nueva.numero = (await numeroCompraAuto(nueva.tipoComprobante, vieja)) ?? nueva.numero;
  const orden = await prepararOrdenCompra(data.generarOrden, rol, vieja);
  const doc = `Edición ${docCompra(vieja).toLowerCase()}`;
  descontarStock(vieja.sede, vieja.items, { tipo: "AJUSTE", documento: doc, motivo: "Se revierte el ingreso para corregir la compra" });
  ingresarStock(nueva.sede, itemsCostoCompra(nueva), { tipo: "INGRESO", documento: `${docCompra(nueva)} (corregida)` });
  const editada = marcarEditado({ ...vieja, ...nueva }, rol, "Compra editada", `${vieja.numero} · ${soles(vieja.total)} → ${nueva.numero} · ${soles(nueva.total)} · ${textoPagoCompra(nueva)}`);
  const { oc, os } = orden.armar(editada);
  await ponerDJCompra(editada, rol);
  escribir(KEYS.COMPRAS, lista.map((c) => (c.id === id ? editada : c)));
  return { compra: editada, oc, os };
}

/** "PAGADO desde CAJA GENERAL" / "PENDIENTE (crédito, vence 30/10/2026)" para el historial. */
function textoPagoCompra(c: Pick<Compra, "caja" | "pago">): string {
  const p = c.pago;
  if (!p) return `pagado desde ${c.caja}`;
  if (p.estado === "PAGADO") return `PAGADO desde ${c.caja}${p.bancarizacion ? ` (${textoBancarizacion(p.bancarizacion)})` : ""}`;
  return `PENDIENTE (${p.formaPago === "CREDITO" ? "crédito" : "contado"}, vence ${fechaPE(p.fechaVencimiento)}) · cuenta ${c.caja}`;
}

/**
 * Elimina una compra registrada y saca del almacén lo que ingresó (AJUSTE en el kardex).
 * Williams 2026-12-10: solo SOPORTE, con la clave PIN_ERP (012810).
 */
export function eliminarCompra(id: string, rol: Rol, pin: string): void {
  const sesion = getSesion();
  if (!esSoporte(sesion)) throw new ErpError("Solo SOPORTE puede eliminar compras.");
  if (pin.trim() !== PIN_ERP) throw new ErpError("PIN de validación incorrecto.");
  const c = getCompras().find((x) => x.id === id);
  if (!c) throw new ErpError("Compra no encontrada.");
  descontarStock(c.sede, c.items, { tipo: "AJUSTE", documento: `Anulación ${c.numero}`, motivo: `Compra eliminada por ${usuarioActual()} (${rol})` });
  escribir(KEYS.COMPRAS, getCompras().filter((x) => x.id !== id));
}

/** Quién puede editar o eliminar una compra registrada: quien la registró o el creador (las antiguas, el rol Tesorería). */
export function permisoEditarCompra(c: Compra, sesion: { usuario: string; rol: string; soloLectura: boolean } | null): { ok: boolean; motivo: string } {
  if (!sesion || sesion.soloLectura) return { ok: false, motivo: "Su usuario es de solo lectura" };
  if (sesion.rol === "creador") return { ok: true, motivo: "" };
  const esAutor = c.creadoPor ? c.creadoPor === sesion.usuario : sesion.rol === "tesoreria";
  return esAutor ? { ok: true, motivo: "" } : { ok: false, motivo: "Solo quien la registró puede editarla" };
}

/** Deja rastro de una edición en el documento: quién, cuándo y una línea en el historial. */
export function marcarEditado<T extends { historial: EventoHistorial[] }>(doc: T, rol: Rol, accion: string, detalle?: string): T & { editadoPor: string; editadoEn: string } {
  return { ...doc, editadoPor: usuarioActual(), editadoEn: new Date().toISOString(), historial: [...doc.historial, evento(rol, accion, detalle)] };
}

/** Valida y arma la compra (sin id ni historial). `excluirId`: la propia compra al editar (no cuenta como duplicada). */
function prepararCompra(data: DatosCompra, excluirId?: string): Omit<Compra, "id" | "historial"> {
  // VARIOS/SIN DATOS (010101): proveedor genérico fijo, no está en la tabla de proveedores
  const generico = data.proveedorId === PROVEEDOR_VARIOS_ID;
  const prov = generico ? proveedorVarios() : getProveedores().find((p) => p.id === data.proveedorId);
  if (!prov) throw new ErpError("Seleccione el proveedor.");
  exigirRucSunat(prov.ruc, `de ${prov.razonSocial}`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data.fecha)) throw new ErpError("Fecha de compra inválida. Use DD/MM/AAAA.");
  if (data.fecha > hoy()) throw new ErpError("La fecha de compra no puede ser futura.");
  if (!data.sede.trim()) throw new ErpError("Seleccione la sede / almacén de ingreso.");
  if (!data.caja?.trim()) throw new ErpError("Seleccione de qué cuenta se realiza el pago.");
  if (!(data.tipoComprobante in COMPROBANTES)) throw new ErpError("Seleccione el tipo de comprobante.");
  // DJ / sin comprobante: el N° lo pone el sistema al guardar (numeroCompraAuto)
  const auto = numeroAutomatico(data.tipoComprobante);
  const numero = auto ? data.numero.trim().toUpperCase() || DJ_AUTO : data.numero.trim().toUpperCase();
  const re = NUM_COMPROBANTE[data.tipoComprobante];
  if (!auto && (!numero || (re && !re.test(numero))))
    throw new ErpError(`N° de ${COMPROBANTES[data.tipoComprobante].toLowerCase()} inválido.${re ? ` Ej: ${data.tipoComprobante === "FACTURA" ? "F001-00001234" : "B001-00000456"}` : ""}`);
  if (!auto && !generico && (getCompras().some((c) => c.id !== excluirId && c.numero === numero && c.ruc === prov.ruc) || getFacturas().some((f) => f.numero === numero && f.ruc === prov.ruc)))
    throw new ErpError(`El comprobante ${numero} de ${prov.razonSocial} ya fue registrado.`);

  const filas = data.items.filter((i) => i.nombre.trim());
  if (filas.length === 0) throw new ErpError("Agregue al menos un producto.");
  if (filas.some((i) => !(i.cantidad > 0))) throw new ErpError("Todas las cantidades deben ser mayores a 0.");
  if (filas.some((i) => !(i.precioUnit > 0))) throw new ErpError("Ingrese precio unitario > 0 en todos los productos.");

  // Catálogo maestro: se valida aquí, antes de guardar la compra (luego ingresa al stock con el mismo nombre)
  const items: ItemCompra[] = canonizarItems(filas).map((i) => ({
    ...i,
    subtotal: r2(i.cantidad * i.precioUnit),
  }));
  // Precios con IGV incluido (por defecto); false solo al editar una compra con factura anterior (precios sin IGV)
  const preciosConIgv = data.preciosConIgv !== false;
  const { subtotal, igv, total } = totalesCompra(data.tipoComprobante, items, preciosConIgv);
  const enDolares = data.moneda === "USD" && !!data.tipoCambio;
  // El pago se valida con el total ya calculado (regla de N° de operación y adjunto desde S/ 2,000 o US$ 500)
  const pago = data.pago ? validarPagoCompra(data.pago, data.fecha, data.caja.trim(), montoDocumento(total, enDolares ? "USD" : "PEN", data.tipoCambio), excluirId) : undefined;
  return {
    fecha: data.fecha,
    preciosConIgv,
    proveedorId: prov.id,
    proveedor: prov.razonSocial,
    ruc: prov.ruc,
    tipoComprobante: data.tipoComprobante,
    numero,
    sede: data.sede,
    caja: data.caja.trim(),
    ...(pago ? { pago } : {}),
    ...(data.archivos?.length ? { archivos: data.archivos } : {}),
    ...(data.moneda === "USD" && data.tipoCambio ? { moneda: "USD" as const, tipoCambio: data.tipoCambio } : {}),
    items,
    subtotal,
    igv,
    total,
  };
}

/** Comprobante de pago y origen de la compra: la cuenta es la de la compra; la bancarización solo si está PAGADO. */
function validarPagoCompra(p: PagoCompra, fechaCompra: string, caja: string, doc: { monto: number; enDolares: boolean }, excluirId?: string): PagoCompra {
  if (p.formaPago !== "CONTADO" && p.formaPago !== "CREDITO") throw new ErpError("Seleccione la forma de pago.");
  if (p.estado !== "PAGADO" && p.estado !== "PENDIENTE") throw new ErpError("Seleccione el estado de pago.");
  const venc = p.fechaVencimiento || fechaCompra;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(venc)) throw new ErpError("Fecha de vencimiento inválida.");
  if (venc < fechaCompra) throw new ErpError("La fecha de vencimiento no puede ser anterior a la fecha de compra.");
  const obs = p.observaciones?.trim();
  const pagoValidado = p.estado === "PAGADO" ? validarBancarizacion({ ...(p.bancarizacion ?? { tipo: TIPOS_BANCARIZACION[0], fecha: hoy() }), caja }, doc.monto, doc.enDolares, excluirId ? [excluirId] : []) : undefined;
  return {
    formaPago: p.formaPago,
    estado: p.estado,
    fechaVencimiento: venc,
    ...(pagoValidado ? { bancarizacion: pagoValidado } : {}),
    ...(obs ? { observaciones: obs } : {}),
  };
}

// ---------------------------------------------------------------------
// ÓRDENES DE SERVICIO (OS-001-2026): mismos datos que la OC, sin tocar su flujo.
// Tabla compras, tipo 'orden_servicio'. Se generan desde un REQ tipo SERVICIO, un gasto de Tesorería o a mano.
// PENDIENTE -> APROBADA (Gerencia) | ANULADA. Correlativo propio por año: siguiente_numero_os()
// (supabase/migrations/20261030_orden_servicio.sql).
// ---------------------------------------------------------------------

export const getOrdenesServicio = () => leer<OrdenServicio[]>(KEYS.ORDENES_SERVICIO, []);

/** Reserva el siguiente N° de OS del año en Supabase (atómico): OS-001-2026. */
async function reservarNumeroOS(): Promise<string> {
  if (vistaSede?.modo === "sucursal") {
    const anio = Number(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric" }).format(new Date()));
    const n = await siguienteSede(`OS_${anio}` as Serie, vistaSede.propia);
    return `OS-SEC-${String(n).padStart(3, "0")}-${anio}`;
  }
  const { data, error } = await createClient().rpc("siguiente_numero_os");
  if (error) {
    if (error.code === "42501") throw new ErpError(error.message);
    if (error.code === "PGRST202" || /could not find the function/i.test(error.message))
      throw new ErpError("Falta la numeración de Órdenes de Servicio en Supabase: ejecute supabase/migrations/20261030_orden_servicio.sql y 20270205_orden_servicio_logistica.sql.");
    throw new ErpError(`No se pudo obtener el número de la OS: ${error.message}`);
  }
  const anio = Number(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric" }).format(new Date()));
  return `OS-${String(Number(data)).padStart(3, "0")}-${anio}`;
}

export type DatosOrdenServicio = Pick<
  OrdenServicio,
  "fecha" | "proveedor" | "ruc" | "concepto" | "formaPago" | "lugarServicio" | "plazo" | "origen" | "reqId" | "reqNumero" | "gastoId" | "gastoNumero" | "observacion"
> & { items: Omit<ItemServicio, "subtotal">[]; conIgv: boolean };

/**
 * Subtotal, IGV y total de las líneas. Precios CON IGV incluido (se desglosa base = total / 1.18);
 * `conIgv = false` para recibos por honorarios, etc. (precio final, sin IGV).
 */
export function totalesOS(items: Pick<ItemServicio, "cantidad" | "precioUnit">[], conIgv = true): { subtotal: number; igv: number; total: number } {
  return totalesLineas(items, conIgv, true);
}

/**
 * Quién emite OC y OS (Williams 2026-12-10): quien tenga oc.crear (Tesorería / Creador) o cualquier usuario
 * con Logística que no esté en solo lectura. Mismo criterio que la OC (PR #195). No hay otro límite.
 */
export function puedeEmitirCompras(rol: Rol): boolean {
  const s = getSesion();
  return puede(rol, "oc.crear") || (!!s && !s.soloLectura && rolesDe(s).includes("logistica"));
}

/** Emite la OS (Logística, Tesorería o Creador). El adjunto es opcional y va a Storage (tesoreria/ordenes_servicio/…). */
export async function emitirOrdenServicio(data: DatosOrdenServicio, adjunto: File | null, rol: Rol): Promise<OrdenServicio> {
  if (!puedeEmitirCompras(rol)) throw new ErpError("Su usuario no puede emitir órdenes de servicio (solo Logística, Tesorería o Creador).");
  if (!data.proveedor.trim()) throw new ErpError("Ingrese el proveedor.");
  const errDoc = errorDocProveedor(data.proveedor, data.ruc);
  if (errDoc) throw new ErpError(errDoc);
  exigirRucSunat(data.ruc, "del proveedor");
  if (!data.concepto.trim()) throw new ErpError("Ingrese el concepto del servicio.");
  const items: ItemServicio[] = data.items
    .filter((i) => i.descripcion.trim())
    .map((i) => ({ ...i, descripcion: i.descripcion.trim(), subtotal: r2((i.cantidad || 0) * (i.precioUnit || 0)) }));
  if (items.length === 0) throw new ErpError("Agregue al menos una línea de detalle.");
  if (items.some((i) => !(i.cantidad > 0))) throw new ErpError("Todas las cantidades deben ser mayores a 0.");
  if (items.some((i) => !(i.precioUnit >= 0))) throw new ErpError("Los precios no pueden ser negativos.");
  if (data.origen === "REQUERIMIENTO" && !data.reqId) throw new ErpError("Seleccione el requerimiento de origen.");
  if (data.origen === "GASTO" && !data.gastoId) throw new ErpError("Seleccione el gasto de origen.");
  const { conIgv, ...resto } = data;
  const { subtotal, igv, total } = totalesOS(items, conIgv);
  if (!(total > 0)) throw new ErpError("El total de la orden de servicio debe ser mayor a 0.");
  if (adjunto) validarVoucher(adjunto);

  const numero = await reservarNumeroOS();
  const archivo = adjunto ? await subirBaucher(adjunto, "ordenes_servicio") : null;
  const os: OrdenServicio = {
    ...resto,
    id: uid(),
    numero,
    proveedor: data.proveedor.trim(),
    ruc: data.ruc.trim(),
    concepto: data.concepto.trim(),
    items,
    preciosConIgv: true,
    subtotal,
    igv,
    total,
    estado: "PENDIENTE",
    ...(archivo && adjunto ? { adjunto: archivo.ref, adjuntoNombre: adjunto.name } : {}),
    creadoPor: usuarioActual(),
    historial: [
      evento(
        rol,
        "Orden de servicio emitida",
        data.origen === "REQUERIMIENTO" ? `Desde ${data.reqNumero}` : data.origen === "GASTO" ? `Desde gasto ${data.gastoNumero}` : "Registro manual"
      ),
    ],
  };
  escribir(KEYS.ORDENES_SERVICIO, [os, ...getOrdenesServicio()]);
  return os;
}

/**
 * OS emitida junto con un gasto o una compra de "Registrar gasto": el registro ya trae su comprobante, así que
 * nace APROBADA (no pasa por la aprobación de Gerencia). Líneas con el criterio de precios de `preciosConIgv`.
 */
function osDirecta(
  d: Pick<OrdenServicio, "fecha" | "proveedor" | "ruc" | "concepto" | "origen" | "gastoId" | "gastoNumero" | "compraId" | "compraNumero" | "subtotal" | "igv" | "total"> &
    Partial<Pick<OrdenServicio, "formaPago" | "lugarServicio" | "preciosConIgv">> & { items: ItemPrecio[] },
  numero: string,
  rol: Rol,
  documento: string
): OrdenServicio {
  const { items, ...resto } = d;
  return {
    formaPago: "CONTADO",
    ...resto,
    id: uid(),
    numero,
    items: items.map((i) => ({
      id: i.itemReqId || uid(),
      descripcion: i.nombre,
      cantidad: i.cantidad,
      unidad: i.unidad,
      precioUnit: i.precioUnit,
      subtotal: i.subtotal,
      ...(i.productoId ? { productoId: i.productoId, sku: i.sku } : {}),
    })),
    estado: "APROBADA",
    aprobadoPor: usuarioActual(),
    creadoPor: usuarioActual(),
    historial: [evento(rol, `Orden de servicio emitida desde Registrar ${d.origen === "COMPRA" ? "compra" : "gasto"} (APROBADA)`, documento)],
  };
}

function actualizarOS(id: string, fn: (o: OrdenServicio) => OrdenServicio): OrdenServicio {
  const lista = getOrdenesServicio();
  const i = lista.findIndex((o) => o.id === id);
  if (i < 0) throw new ErpError("Orden de servicio no encontrada.");
  lista[i] = fn(lista[i]);
  escribir(KEYS.ORDENES_SERVICIO, lista);
  return lista[i];
}

/** Gerencia aprueba la OS PENDIENTE. */
export function aprobarOrdenServicio(id: string, rol: Rol): OrdenServicio {
  if (!puede(rol, "dj.aprobar")) throw new ErpError("Solo Gerencia aprueba órdenes de servicio.");
  return actualizarOS(id, (o) => {
    if (o.estado !== "PENDIENTE") throw new ErpError(`La ${o.numero} ya está ${o.estado}.`);
    return { ...o, estado: "APROBADA", aprobadoPor: usuarioActual(), historial: [...o.historial, evento(rol, "Orden de servicio aprobada")] };
  });
}

/** Anula la OS: Gerencia siempre; quien la emite (Logística / Tesorería) solo mientras está PENDIENTE. */
export function anularOrdenServicio(id: string, motivo: string, rol: Rol): OrdenServicio {
  if (!motivo.trim()) throw new ErpError("Indique el motivo de la anulación.");
  return actualizarOS(id, (o) => {
    if (o.estado === "ANULADA") throw new ErpError(`La ${o.numero} ya está anulada.`);
    if (!puede(rol, "dj.aprobar") && !(puedeEmitirCompras(rol) && o.estado === "PENDIENTE"))
      throw new ErpError("Solo Gerencia puede anular una orden de servicio aprobada.");
    return { ...o, estado: "ANULADA", motivoAnulacion: motivo.trim(), historial: [...o.historial, evento(rol, "Orden de servicio anulada", motivo.trim())] };
  });
}

// ---------------------------------------------------------------------
// Rol activo (según el usuario logueado)
// ---------------------------------------------------------------------

export const PERMISOS: Record<Rol, { label: string; puede: string[] }> = {
  ALMACEN: { label: "Almacén", puede: ["req.crear", "req.reenviar", "vb.dar", "despacho.dar"] },
  TESORERIA: {
    label: "Tesorería / Compras",
    puede: ["compra.crear", "req.revisar", "coti.crear", "oc.crear", "fac.crear", "guia.crear", "fac.pagar", "dj.generar", "venta.gestionar", "venta.cobrar"],
  },
  GERENCIA: {
    label: "Gerencia (admin)",
    puede: [
      "compra.crear", "req.crear", "req.reenviar", "req.revisar", "coti.crear", "oc.crear", "fac.crear", "guia.crear", "fac.pagar", "dj.aprobar", "dj.generar", "vb.dar",
      "venta.gestionar", "venta.cobrar", "despacho.dar",
    ],
  },
  CONTADOR: { label: "Contador (lectura)", puede: [] },
  // Módulo Ventas (2026-11-16): notas de pedido, comprobantes, clientes y cobranza; no compra ni paga
  VENTAS: { label: "Ventas", puede: ["venta.gestionar", "venta.cobrar"] },
};

export const puede = (rol: Rol, permiso: string): boolean => PERMISOS[rol].puede.includes(permiso);

/** Rol de negocio del usuario logueado (ver lib/auth.ts). */
export function useRol(): [Rol] {
  return [rolNegocio(getSesion())];
}
