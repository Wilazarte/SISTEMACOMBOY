"use client";

// =====================================================================
// PUENTE ENTRE MÓDULOS (Williams, 2026-12-07): "un puente entre los módulos, por donde se envíen solicitudes,
// órdenes, etc., pero estableciendo límites; ej. Tesorería no puede pasar estados de cuenta ni balances a
// Producción o Logística".
//
// La base manda (SQL 20270115_puente_modulos.sql): tabla puente_reglas con lo permitido por origen → destino,
// y las funciones puente_enviar / puente_atender validan el módulo de quien envía y guardan su NOMBRE (no el rol).
// La lista REGLAS de abajo es la misma: sirve para armar los formularios y mostrar los límites en pantalla.
// =====================================================================

import { useCallback, useEffect, useState } from "react";
import { AREAS_ERP, nombreArea, type AreaERP } from "./areas";
import { createClient } from "./supabase/client";

/** Cada área con su propio buzón (Williams 2026-12-30): Almacén aparte de Logística; Tesorería, Contabilidad y Planilla. */
export type ModuloPuente = AreaERP;
export type MiModuloPuente = ModuloPuente | "SOPORTE";
export type EstadoPuente = "ENVIADA" | "RECIBIDA" | "ATENDIDA" | "RECHAZADA";

export const NOMBRE_MODULO_PUENTE = Object.fromEntries([...AREAS_ERP, "SOPORTE"].map((a) => [a, nombreArea(a)])) as Record<MiModuloPuente, string>;

/** Áreas que envían (Gerencia solo recibe y mira). */
export const MODULOS_ORIGEN: ModuloPuente[] = AREAS_ERP.filter((a) => a !== "GERENCIA");

export interface ReglaPuente {
  origen: ModuloPuente;
  destino: ModuloPuente;
  tipo: string;
  etiqueta: string;
  /** Exige el N° del documento que se envía (OC, NP, OD, OP, comprobante). */
  exigeReferencia: boolean;
  /** Único camino entre sedes (Williams 2026-12-08): Logística Arequipa <-> Logística Secocha. */
  entreSedes?: boolean;
}

const r = (origen: ModuloPuente, destino: ModuloPuente, tipo: string, etiqueta: string, exigeReferencia = false): ReglaPuente => ({ origen, destino, tipo, etiqueta, exigeReferencia });

/** Matriz de límites. Mantener igual a puente_reglas (SQL 20270115 y 20270310). */
export const REGLAS: ReglaPuente[] = [
  r("COMERCIAL", "ALMACEN", "ORDEN_DESPACHO", "Orden de despacho", true),
  r("COMERCIAL", "ALMACEN", "CONSULTA_STOCK", "Consulta de stock y plazo de entrega"),
  r("COMERCIAL", "LOGISTICA", "SOLICITUD_PRODUCTO", "Solicitud de producto o equipo nuevo"),
  r("COMERCIAL", "LOGISTICA", "CONSULTA_PRECIO_COMPRA", "Consulta de precio de compra con flete"),
  r("COMERCIAL", "PRODUCCION", "PEDIDO_FABRICACION", "Pedido de fabricación (nota de pedido aprobada)", true),
  r("COMERCIAL", "PRODUCCION", "CONSULTA_PLAZO", "Consulta de plazo de fabricación"),
  r("COMERCIAL", "FINANZAS", "AVISO_VENTA_CREDITO", "Aviso de venta al crédito", true),
  r("COMERCIAL", "CONTABILIDAD", "SOLICITUD_NOTA_CREDITO", "Solicitud de nota de crédito o devolución", true),
  r("LOGISTICA", "FINANZAS", "SOLICITUD_PAGO_OC", "Solicitud de pago (orden de compra)", true),
  r("LOGISTICA", "FINANZAS", "SOLICITUD_PAGO_FLETE", "Solicitud de pago de flete / transporte", true),
  r("LOGISTICA", "FINANZAS", "RENDICION_CAJA_CHICA", "Rendición de caja chica"),
  r("LOGISTICA", "ALMACEN", "AVISO_LLEGADA", "Aviso de llegada de mercadería (OC o guía)", true),
  r("LOGISTICA", "COMERCIAL", "RESPUESTA_PRECIO_COMPRA", "Precio de compra con flete"),
  r("ALMACEN", "LOGISTICA", "SOLICITUD_REPOSICION", "Solicitud de reposición de stock"),
  r("ALMACEN", "LOGISTICA", "DIFERENCIA_RECEPCION", "Faltante o daño en la recepción", true),
  r("ALMACEN", "COMERCIAL", "AVISO_STOCK", "Aviso de stock disponible"),
  r("ALMACEN", "COMERCIAL", "AVISO_DESPACHO", "Aviso de despacho listo / entregado", true),
  r("ALMACEN", "PRODUCCION", "AVISO_MATERIAL", "Aviso de material entregado a producción"),
  r("PRODUCCION", "ALMACEN", "REQUERIMIENTO_MATERIAL", "Requerimiento de materiales"),
  r("PRODUCCION", "ALMACEN", "AVISO_PT_TERMINADO", "Aviso de producto terminado para almacén", true),
  r("PRODUCCION", "COMERCIAL", "AVISO_PT_TERMINADO", "Aviso de producto terminado", true),
  r("PRODUCCION", "COMERCIAL", "FICHA_TECNICA", "Ficha técnica del equipo"),
  r("PRODUCCION", "CONTABILIDAD", "COSTO_PRODUCCION", "Costo de producción para validar", true),
  r("FINANZAS", "LOGISTICA", "AVISO_PAGO", "Aviso de pago realizado", true),
  r("FINANZAS", "LOGISTICA", "OBSERVACION_OC", "Observación a una orden de compra", true),
  r("FINANZAS", "COMERCIAL", "AVISO_COBRO", "Aviso de cobro registrado", true),
  r("FINANZAS", "COMERCIAL", "ALERTA_CLIENTE_DEUDA", "Alerta de cliente con deuda vencida"),
  r("FINANZAS", "CONTABILIDAD", "SUSTENTO_PAGO", "Sustento de pago o cobro para registrar", true),
  r("FINANZAS", "PLANILLA", "AVISO_PAGO_PLANILLA", "Aviso de planilla pagada", true),
  r("FINANZAS", "GERENCIA", "ESTADO_CUENTA", "Estado de cuenta"),
  r("CONTABILIDAD", "FINANZAS", "OBSERVACION_SUSTENTO", "Observación a un sustento de pago", true),
  r("CONTABILIDAD", "FINANZAS", "SOLICITUD_PAGO_IMPUESTO", "Solicitud de pago de impuestos", true),
  r("CONTABILIDAD", "PRODUCCION", "OBSERVACION_COSTO", "Costo validado u observado", true),
  r("CONTABILIDAD", "GERENCIA", "BALANCE", "Balance general"),
  r("CONTABILIDAD", "GERENCIA", "EEFF", "Estados financieros"),
  r("PLANILLA", "FINANZAS", "SOLICITUD_PAGO_PLANILLA", "Solicitud de pago de planilla (solo el total del periodo)", true),
  r("PLANILLA", "CONTABILIDAD", "RESUMEN_PLANILLA", "Resumen de planilla para registrar (solo totales)", true),
  // Entre sedes (SQL 20270127): Logística Arequipa <-> Logística Secocha. Es lo único que cruza de una sede a otra.
  { ...r("LOGISTICA", "LOGISTICA", "REQ_ENTRE_SEDES", "Requerimiento de mercadería a la otra sede"), entreSedes: true },
  { ...r("LOGISTICA", "LOGISTICA", "ENVIO_MERCADERIA", "Envío / traslado de mercadería (guía)", true), entreSedes: true },
  { ...r("LOGISTICA", "LOGISTICA", "CONFIRMA_RECEPCION", "Confirmación de recepción de mercadería", true), entreSedes: true },
  { ...r("LOGISTICA", "LOGISTICA", "CONSULTA_STOCK_SEDE", "Consulta de stock en la otra sede"), entreSedes: true },
  { ...r("LOGISTICA", "LOGISTICA", "CONSULTA_PROVEEDOR", "Consulta de proveedor o precio de compra"), entreSedes: true },
];

/** Reglas que puede usar el usuario. Williams 2026-12-09: Secocha no recibe datos de Arequipa; entre sedes solo va el chat, así que en Secocha no hay reglas de puente. */
export const reglasPara = (enSede: boolean): ReglaPuente[] => (enSede ? [] : REGLAS);

/** Límites explícitos que se muestran en pantalla (lo que NO pasa por el puente). */
export const LIMITES: string[] = [
  "Tesorería (estados de cuenta) y Contabilidad (balances y estados financieros) los envían solo a Gerencia, a ninguna otra área.",
  "Planilla envía solo totales del periodo, a Tesorería para el pago y a Contabilidad para el registro. Nunca sueldos ni datos personales de trabajadores.",
  "Comercial ve el precio de compra con flete, pero no el proveedor, los pagos ni las cuentas de Tesorería.",
  "Cada usuario envía solo desde sus áreas; Soporte puede enviar a nombre de cualquiera y ve todo. Gerencia solo mira.",
  "Una solicitud de pago de Logística a Tesorería exige el N° de la orden de compra: sin OC no hay pago.",
  "Arequipa y Secocha tienen sus datos separados. Entre sedes solo se comunican por el chat, que queda registrado en Gestión documental.",
];

export const destinosDe = (origen: ModuloPuente, enSede = false): ModuloPuente[] => [...new Set(reglasPara(enSede).filter((x) => x.origen === origen).map((x) => x.destino))];
export const tiposDe = (origen: ModuloPuente, destino: ModuloPuente, enSede = false): ReglaPuente[] => reglasPara(enSede).filter((x) => x.origen === origen && x.destino === destino);
/** Nombre del destino en el formulario: Logística → Logística es la otra sede. */
export const nombreDestino = (origen: ModuloPuente, destino: ModuloPuente, enSede: boolean): string =>
  origen === "LOGISTICA" && destino === "LOGISTICA" ? (enSede ? "Logística Arequipa" : "Logística Secocha") : NOMBRE_MODULO_PUENTE[destino];
/** "Logística · Secocha" cuando el envío cruza de sede. */
export const ladoEnvio = (e: EnvioPuente, lado: "origen" | "destino"): string => {
  const base = NOMBRE_MODULO_PUENTE[e[lado]];
  const entre = e.sede_origen && e.sede_destino && e.sede_origen !== e.sede_destino;
  const sede = lado === "origen" ? e.sede_origen_nombre : e.sede_destino_nombre;
  return entre && sede ? `${base} · ${sede}` : base;
};
export const etiquetaTipo = (tipo: string): string => REGLAS.find((x) => x.tipo === tipo)?.etiqueta ?? tipo;

export interface EventoPuente {
  fecha: string;
  accion: string;
  persona: string;
  modulo: string;
  detalle?: string | null;
}

export interface EnvioPuente {
  id: string;
  numero: string;
  origen: ModuloPuente;
  destino: ModuloPuente;
  tipo: string;
  asunto: string;
  detalle: string | null;
  referencia: string | null;
  adjunto_ref: string | null;
  adjunto_nombre: string | null;
  prioridad: "NORMAL" | "URGENTE";
  estado: EstadoPuente;
  respuesta: string | null;
  creado_por_nombre: string | null;
  creado_en: string;
  atendido_por_nombre: string | null;
  atendido_en: string | null;
  historial: EventoPuente[];
  /** true = enviado por áreas (SQL 20270310); los anteriores se reparten por el módulo de antes. */
  area_nueva?: boolean | null;
  /** SQL 20270127: sede que envía y que recibe (distintas = Logística entre sedes). */
  sede_origen?: string | null;
  sede_destino?: string | null;
  sede_origen_nombre?: string | null;
  sede_destino_nombre?: string | null;
}

export interface NuevoEnvio {
  origen: ModuloPuente;
  destino: ModuloPuente;
  tipo: string;
  asunto: string;
  detalle?: string;
  referencia?: string;
  adjuntoRef?: string;
  adjuntoNombre?: string;
  prioridad?: "NORMAL" | "URGENTE";
}

const FALTA_SQL_AREAS = "Falta correr en Supabase el SQL 20270310_areas_puente_avisos_chat.sql: hasta entonces el puente no reconoce Almacén, Contabilidad ni Planilla.";
const FALTA_SQL = "El puente entre módulos aún no está activo: falta correr en Supabase el SQL 20270115_puente_modulos.sql.";
const sinFuncion = (code?: string) => code === "42883" || code === "PGRST202" || code === "42P01" || code === "PGRST205";

/** Valida en el navegador con la misma matriz (la base vuelve a validar). */
export function validarEnvio(e: NuevoEnvio, enSede = false): string | null {
  const regla = reglasPara(enSede).find((x) => x.origen === e.origen && x.destino === e.destino && x.tipo === e.tipo);
  if (!regla) return `No permitido: ${NOMBRE_MODULO_PUENTE[e.origen]} no puede enviar ese documento a ${NOMBRE_MODULO_PUENTE[e.destino]}.`;
  if (!e.asunto.trim()) return "Escriba el asunto.";
  if (regla.exigeReferencia && !e.referencia?.trim()) return `"${regla.etiqueta}" exige el N° del documento (OC, NP, OD, OP o comprobante).`;
  return null;
}

export async function enviarPorPuente(e: NuevoEnvio, enSede = false): Promise<EnvioPuente> {
  const err = validarEnvio(e, enSede);
  if (err) throw new Error(err);
  const { data, error } = await createClient().rpc("puente_enviar", {
    p_origen: e.origen,
    p_destino: e.destino,
    p_tipo: e.tipo,
    p_asunto: e.asunto.trim(),
    p_detalle: e.detalle?.trim() || null,
    p_referencia: e.referencia?.trim() || null,
    p_adjunto_ref: e.adjuntoRef ?? null,
    p_adjunto_nombre: e.adjuntoNombre ?? null,
    p_prioridad: e.prioridad ?? "NORMAL",
  });
  if (error) throw new Error(sinFuncion(error.code) ? FALTA_SQL : error.message);
  return data as EnvioPuente;
}

export async function atenderEnvio(id: string, estado: Exclude<EstadoPuente, "ENVIADA">, respuesta?: string): Promise<EnvioPuente> {
  const { data, error } = await createClient().rpc("puente_atender", { p_id: id, p_estado: estado, p_respuesta: respuesta?.trim() || null });
  if (error) throw new Error(sinFuncion(error.code) ? FALTA_SQL : error.message);
  return data as EnvioPuente;
}

interface EstadoPuenteHook {
  modulo: MiModuloPuente | null;
  /** Todas las áreas del usuario: principal (primera) y adicionales. */
  areas: MiModuloPuente[];
  envios: EnvioPuente[];
  cargando: boolean;
  error: string | null;
  recargar: () => void;
}

/** Módulo del usuario y los envíos que RLS le deja ver (los suyos y los que recibe; Soporte y Gerencia, todos). */
export function usePuente(): EstadoPuenteHook {
  const [areas, setAreas] = useState<MiModuloPuente[]>([]);
  const [envios, setEnvios] = useState<EnvioPuente[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const recargar = useCallback(async () => {
    const sb = createClient();
    // puente_mis_areas_sede (SQL 20270310): en otra sede solo Logística; si aún no existe, el módulo de antes
    const porArea = await sb.rpc("puente_mis_areas_sede");
    const faltaAreas = sinFuncion(porArea.error?.code);
    const [m, l] = await Promise.all([
      faltaAreas ? sb.rpc("puente_mi_modulo_sede") : Promise.resolve(porArea),
      sb.from("puente_solicitudes").select("*").order("creado_en", { ascending: false }).limit(300),
    ]);
    const e = m.error ?? l.error;
    if (e) setError(sinFuncion(e.code) ? FALTA_SQL : e.message);
    else {
      setError(faltaAreas ? FALTA_SQL_AREAS : null);
      setAreas([...new Set(([] as (MiModuloPuente | null)[]).concat(m.data as MiModuloPuente | MiModuloPuente[] | null).filter((a): a is MiModuloPuente => !!a))]);
      setEnvios((l.data ?? []) as EnvioPuente[]);
    }
    setCargando(false);
  }, []);

  useEffect(() => {
    void recargar();
    const sb = createClient();
    const canal = sb
      .channel(`erp-puente-${Math.random().toString(36).slice(2)}`) // único: lo usan el Puente y las tarjetas de Soporte
      .on("postgres_changes", { event: "*", schema: "public", table: "puente_solicitudes" }, () => void recargar())
      .subscribe();
    return () => {
      void sb.removeChannel(canal);
    };
  }, [recargar]);

  return { modulo: areas[0] ?? null, areas, envios, cargando, error, recargar: () => void recargar() };
}
