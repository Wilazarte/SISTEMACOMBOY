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
import { createClient } from "./supabase/client";

export type ModuloPuente = "COMERCIAL" | "LOGISTICA" | "PRODUCCION" | "FINANZAS" | "GERENCIA";
export type MiModuloPuente = ModuloPuente | "SOPORTE";
export type EstadoPuente = "ENVIADA" | "RECIBIDA" | "ATENDIDA" | "RECHAZADA";

export const NOMBRE_MODULO_PUENTE: Record<MiModuloPuente, string> = {
  COMERCIAL: "Comercial",
  LOGISTICA: "Logística y Almacén",
  PRODUCCION: "Producción",
  FINANZAS: "Finanzas",
  GERENCIA: "Gerencia",
  SOPORTE: "Soporte",
};

/** Módulos que envían (Gerencia solo recibe de Finanzas y mira). */
export const MODULOS_ORIGEN: ModuloPuente[] = ["COMERCIAL", "LOGISTICA", "PRODUCCION", "FINANZAS"];

export interface ReglaPuente {
  origen: ModuloPuente;
  destino: ModuloPuente;
  tipo: string;
  etiqueta: string;
  /** Exige el N° del documento que se envía (OC, NP, OD, OP, comprobante). */
  exigeReferencia: boolean;
}

const r = (origen: ModuloPuente, destino: ModuloPuente, tipo: string, etiqueta: string, exigeReferencia = false): ReglaPuente => ({ origen, destino, tipo, etiqueta, exigeReferencia });

/** Matriz de límites. Mantener igual a puente_reglas (SQL 20270115). */
export const REGLAS: ReglaPuente[] = [
  r("COMERCIAL", "LOGISTICA", "ORDEN_DESPACHO", "Orden de despacho", true),
  r("COMERCIAL", "LOGISTICA", "SOLICITUD_PRODUCTO", "Solicitud de producto o equipo nuevo"),
  r("COMERCIAL", "LOGISTICA", "CONSULTA_STOCK", "Consulta de stock y plazo de entrega"),
  r("COMERCIAL", "LOGISTICA", "CONSULTA_PRECIO_COMPRA", "Consulta de precio de compra con flete"),
  r("COMERCIAL", "PRODUCCION", "PEDIDO_FABRICACION", "Pedido de fabricación (nota de pedido aprobada)", true),
  r("COMERCIAL", "PRODUCCION", "CONSULTA_PLAZO", "Consulta de plazo de fabricación"),
  r("COMERCIAL", "FINANZAS", "AVISO_VENTA_CREDITO", "Aviso de venta al crédito", true),
  r("COMERCIAL", "FINANZAS", "SOLICITUD_NOTA_CREDITO", "Solicitud de nota de crédito o devolución", true),
  r("LOGISTICA", "FINANZAS", "SOLICITUD_PAGO_OC", "Solicitud de pago (orden de compra)", true),
  r("LOGISTICA", "FINANZAS", "SOLICITUD_PAGO_FLETE", "Solicitud de pago de flete / transporte", true),
  r("LOGISTICA", "FINANZAS", "RENDICION_CAJA_CHICA", "Rendición de caja chica"),
  r("LOGISTICA", "COMERCIAL", "AVISO_STOCK", "Aviso de stock disponible"),
  r("LOGISTICA", "COMERCIAL", "AVISO_DESPACHO", "Aviso de despacho listo / entregado", true),
  r("LOGISTICA", "COMERCIAL", "RESPUESTA_PRECIO_COMPRA", "Precio de compra con flete"),
  r("LOGISTICA", "PRODUCCION", "AVISO_MATERIAL", "Aviso de material entregado a producción"),
  r("PRODUCCION", "LOGISTICA", "REQUERIMIENTO_MATERIAL", "Requerimiento de materiales"),
  r("PRODUCCION", "LOGISTICA", "AVISO_PT_TERMINADO", "Aviso de producto terminado para almacén", true),
  r("PRODUCCION", "COMERCIAL", "AVISO_PT_TERMINADO", "Aviso de producto terminado", true),
  r("PRODUCCION", "COMERCIAL", "FICHA_TECNICA", "Ficha técnica del equipo"),
  r("PRODUCCION", "FINANZAS", "COSTO_PRODUCCION", "Costo de producción para validar", true),
  r("FINANZAS", "LOGISTICA", "AVISO_PAGO", "Aviso de pago realizado", true),
  r("FINANZAS", "LOGISTICA", "OBSERVACION_OC", "Observación a una orden de compra", true),
  r("FINANZAS", "COMERCIAL", "AVISO_COBRO", "Aviso de cobro registrado", true),
  r("FINANZAS", "COMERCIAL", "ALERTA_CLIENTE_DEUDA", "Alerta de cliente con deuda vencida"),
  r("FINANZAS", "PRODUCCION", "OBSERVACION_COSTO", "Costo validado u observado", true),
  r("FINANZAS", "GERENCIA", "ESTADO_CUENTA", "Estado de cuenta"),
  r("FINANZAS", "GERENCIA", "BALANCE", "Balance general"),
  r("FINANZAS", "GERENCIA", "EEFF", "Estados financieros"),
];

/** Límites explícitos que se muestran en pantalla (lo que NO pasa por el puente). */
export const LIMITES: string[] = [
  "Finanzas no envía estados de cuenta, balances ni estados financieros a Producción, Logística ni Comercial: solo a Gerencia.",
  "Ningún módulo envía a otro planilla, sueldos ni datos personales de trabajadores.",
  "Comercial ve el precio de compra con flete, pero no el proveedor, los pagos ni las cuentas de Finanzas.",
  "Cada usuario envía solo desde su módulo; Soporte puede enviar a nombre de cualquiera y ve todo. Gerencia solo mira.",
  "Una solicitud de pago a Finanzas exige el N° de la orden de compra: sin OC no hay pago.",
];

export const destinosDe = (origen: ModuloPuente): ModuloPuente[] => [...new Set(REGLAS.filter((x) => x.origen === origen).map((x) => x.destino))];
export const tiposDe = (origen: ModuloPuente, destino: ModuloPuente): ReglaPuente[] => REGLAS.filter((x) => x.origen === origen && x.destino === destino);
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

const FALTA_SQL = "El puente entre módulos aún no está activo: falta correr en Supabase el SQL 20270115_puente_modulos.sql.";
const sinFuncion = (code?: string) => code === "42883" || code === "PGRST202" || code === "42P01" || code === "PGRST205";

/** Valida en el navegador con la misma matriz (la base vuelve a validar). */
export function validarEnvio(e: NuevoEnvio): string | null {
  const regla = REGLAS.find((x) => x.origen === e.origen && x.destino === e.destino && x.tipo === e.tipo);
  if (!regla) return `No permitido: ${NOMBRE_MODULO_PUENTE[e.origen]} no puede enviar ese documento a ${NOMBRE_MODULO_PUENTE[e.destino]}.`;
  if (!e.asunto.trim()) return "Escriba el asunto.";
  if (regla.exigeReferencia && !e.referencia?.trim()) return `"${regla.etiqueta}" exige el N° del documento (OC, NP, OD, OP o comprobante).`;
  return null;
}

export async function enviarPorPuente(e: NuevoEnvio): Promise<EnvioPuente> {
  const err = validarEnvio(e);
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
  envios: EnvioPuente[];
  cargando: boolean;
  error: string | null;
  recargar: () => void;
}

/** Módulo del usuario y los envíos que RLS le deja ver (los suyos y los que recibe; Soporte y Gerencia, todos). */
export function usePuente(): EstadoPuenteHook {
  const [modulo, setModulo] = useState<MiModuloPuente | null>(null);
  const [envios, setEnvios] = useState<EnvioPuente[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const recargar = useCallback(async () => {
    const sb = createClient();
    const [m, l] = await Promise.all([
      sb.rpc("puente_mi_modulo"),
      sb.from("puente_solicitudes").select("*").order("creado_en", { ascending: false }).limit(300),
    ]);
    const e = m.error ?? l.error;
    if (e) setError(sinFuncion(e.code) ? FALTA_SQL : e.message);
    else {
      setError(null);
      setModulo((m.data as MiModuloPuente | null) ?? null);
      setEnvios((l.data ?? []) as EnvioPuente[]);
    }
    setCargando(false);
  }, []);

  useEffect(() => {
    void recargar();
    const sb = createClient();
    const canal = sb
      .channel("erp-puente")
      .on("postgres_changes", { event: "*", schema: "public", table: "puente_solicitudes" }, () => void recargar())
      .subscribe();
    return () => {
      void sb.removeChannel(canal);
    };
  }, [recargar]);

  return { modulo, envios, cargando, error, recargar: () => void recargar() };
}
