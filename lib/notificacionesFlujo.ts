"use client";

// =====================================================================
// Avisos del flujo v3.0 (OP → Expediente 26W) guardados en public.notificaciones.
// Los crea la base en cada paso (supabase/migrations/20261107_notificaciones_flujo.sql);
// aquí solo se leen (RLS: los asignados al usuario o a su módulo; SOPORTE ve todos) y se marcan leídos.
// =====================================================================

import { useEffect, useState } from "react";
import { createClient } from "./supabase/client";
import { getVistaSede } from "./storage";
import { getSesion } from "./auth";
import { puedeVer } from "./permisos";
import { esRutaExpediente, veExpedientes } from "./modulosERP";

export const MODULOS_NOTIF = ["LOGISTICA", "PRODUCCION", "ALMACEN", "FINANZAS", "VENTAS"] as const;
export type ModuloNotif = (typeof MODULOS_NOTIF)[number];
export const NOMBRE_MODULO_NOTIF: Record<string, string> = { LOGISTICA: "Logística", PRODUCCION: "Producción", ALMACEN: "Almacén", FINANZAS: "Finanzas", VENTAS: "Comercial", DOCUMENTOS: "Gestión documentaria" };

export interface NotifFlujo {
  id: string;
  created_at: string;
  modulo: string;
  tipo: string;
  titulo: string;
  mensaje: string | null;
  asignado_a: string | null;
  codigo_expediente: string | null;
  fase: number | null;
  href: string | null;
  leida: boolean;
  /** REQ_ALMACEN: { req_id, numero, evento } (SQL 20261117). */
  datos?: Record<string, unknown> | null;
  /** Sede del aviso (SQL 20261201_secocha_fase2.sql); sin la columna, undefined. */
  sede_id?: string | null;
  /** Quién lo abrió primero y cuándo (SQL 20270121); sin la columna, undefined. */
  leida_por_nombre?: string | null;
  leida_at?: string | null;
}

interface Estado {
  items: NotifFlujo[];
  /** El SQL 20261107_notificaciones_flujo.sql ya se corrió (si no, la campana usa los avisos calculados). */
  disponible: boolean;
}

const LIMITE = 100;
let estado: Estado = { items: [], disponible: false };
const oyentes = new Set<(e: Estado) => void>();
let iniciado = false;

const avisar = () => oyentes.forEach((f) => f(estado));

const COLUMNAS = "id,created_at,modulo,tipo,titulo,mensaje,asignado_a,codigo_expediente,fase,href,leida,datos";
let conSede = true;
/** Columnas de "quién lo abrió" (SQL 20270121). */
let conApertura = true;

async function recargar(): Promise<void> {
  const consulta = (cols: string) =>
    createClient().from("notificaciones").select(cols).not("tipo", "is", null).order("created_at", { ascending: false }).limit(LIMITE);
  const columnas = () => [COLUMNAS, conSede && "sede_id", conApertura && "leida_por_nombre,leida_at"].filter(Boolean).join(",");
  let { data, error } = await consulta(columnas());
  // Sin la columna sede_id (falta 20261201_secocha_fase2.sql) o sin leida_por_nombre (falta 20270121): se lee como antes
  for (let i = 0; i < 2 && error && error.code === "42703"; i++) {
    if (conApertura && /leida_por_nombre|leida_at/i.test(error.message)) conApertura = false;
    else if (conSede && /sede_id/i.test(error.message)) conSede = false;
    else break;
    ({ data, error } = await consulta(columnas()));
  }
  // REQ de Almacén: abren Tesorería > NUEVOS REQ (el SQL 20261117 guarda solo /dashboard/compras)
  const items = ((data ?? []) as unknown as NotifFlujo[]).map((n) => {
    // Quien no ve Compras (p. ej. solo Almacén) abre sus REQ en Almacén › Requerimientos emitidos, no en un enlace cortado
    if (n.tipo === "REQ_ALMACEN") return { ...n, href: puedeVer(getSesion(), "/dashboard/compras") ? "/dashboard/compras?tab=nuevos" : "/dashboard/almacen?tab=lista" };
    // OC por pagar: abre la OC directo en Compras › Órdenes, con el registro de bancarización (Williams 2026-12-15)
    const ocId = (n.datos as { oc_id?: string } | null)?.oc_id;
    if (n.tipo === "OC_POR_PAGAR" && ocId) return { ...n, href: `/dashboard/compras?tab=ordenes&pestana=finanzas&oc=${encodeURIComponent(ocId)}` };
    return n;
  });
  estado = error ? { items: [], disponible: false } : { items, disponible: true };
  avisar();
}

function iniciar(): void {
  if (iniciado || typeof window === "undefined") return;
  iniciado = true;
  void recargar();
  let t: ReturnType<typeof setTimeout> | undefined;
  createClient()
    .channel("erp-notificaciones")
    .on("postgres_changes", { event: "*", schema: "public", table: "notificaciones" }, () => {
      clearTimeout(t);
      t = setTimeout(() => void recargar(), 300);
    })
    .subscribe();
}

/** Avisos de la sede en pantalla: Arequipa no ve los de Secocha y Secocha solo los suyos (la base ya lo filtra). */
function deLaSede(e: Estado): Estado {
  const v = getVistaSede();
  if (!v) return e;
  const items = e.items.filter((n) => (v.modo === "sucursal" ? !n.sede_id || n.sede_id === v.propia : !n.sede_id || !v.ajenas.includes(n.sede_id)));
  return items.length === e.items.length ? e : { ...e, items };
}

/** Expediente 26W oculto (Williams 2026-12-30): sus avisos solo los ve SOPORTE. Siguen guardados en la base. */
function sinExpedientes(e: Estado): Estado {
  if (veExpedientes(getSesion())) return e;
  const items = e.items.filter((n) => !n.href || !esRutaExpediente(n.href));
  return items.length === e.items.length ? e : { ...e, items };
}

/** Avisos del flujo que RLS deja ver a este usuario, en vivo. `activo = false`: no descarga nada. */
export function useNotifFlujo(activo: boolean): Estado {
  const [e, setE] = useState<Estado>(estado);
  const [, setVista] = useState(0);
  useEffect(() => {
    if (!activo) return;
    iniciar();
    setE(estado);
    oyentes.add(setE);
    const onVista = () => setVista((n) => n + 1);
    window.addEventListener("erp:vista-sede", onVista);
    return () => {
      oyentes.delete(setE);
      window.removeEventListener("erp:vista-sede", onVista);
    };
  }, [activo]);
  return sinExpedientes(deLaSede(e));
}

/** Ids de los REQ de Almacén que ya tienen aviso en la tabla (SQL 20261117): la campana no los repite. */
export const reqsConAviso = (items: NotifFlujo[]): Set<string> =>
  new Set(items.filter((n) => n.tipo === "REQ_ALMACEN").map((n) => String(n.datos?.req_id ?? "")));

export async function marcarLeidas(ids: string[]): Promise<void> {
  if (!ids.length) return;
  // Se marca en pantalla al instante; la base confirma (y desde el SQL 20270121 registra quién lo hizo) y Realtime recarga
  const set = new Set(ids);
  estado = { ...estado, items: estado.items.map((n) => (set.has(n.id) ? { ...n, leida: true } : n)) };
  avisar();
  const { error } = await createClient().rpc("marcar_notificaciones_leidas", { p_ids: ids });
  if (error) void recargar();
}

/**
 * Abrir un aviso de la tabla: lo deja leído para todo el módulo y registra QUIÉN lo abrió (persona, cuenta,
 * fecha y hora) en notificaciones_aperturas y en el audit_log de Gestión Documentaria (SQL 20270121).
 * Cada apertura queda registrada, también si el aviso ya lo había abierto otra persona.
 * Sin ese SQL, solo se marca como leído (como antes).
 */
export async function abrirAviso(n: NotifFlujo): Promise<void> {
  if (!n.leida) {
    estado = { ...estado, items: estado.items.map((x) => (x.id === n.id ? { ...x, leida: true } : x)) };
    avisar();
  }
  const { error } = await createClient().rpc("registrar_apertura_aviso", { p_id: n.id });
  if (error) {
    if (!n.leida) await marcarLeidas([n.id]);
    else console.warn("No se registró la apertura del aviso (¿falta correr 20270121_avisos_modulo_aperturas.sql?)", error.message);
  }
}

/** Abrir un aviso calculado en pantalla (stock, facturas, REQ…): solo registra quién lo abrió (SQL 20270121). */
export async function abrirAvisoCalculado(clave: string, titulo: string, modulo: string): Promise<void> {
  const { error } = await createClient().rpc("registrar_apertura_aviso", { p_clave: clave, p_titulo: titulo, p_modulo: modulo });
  if (error) console.warn("No se registró la apertura del aviso (¿falta correr 20270121_avisos_modulo_aperturas.sql?)", error.message);
}

/** "Abierto por Ana Pérez · 07/12 09:50" para avisos ya leídos (SQL 20270121). */
export const abiertoPor = (n: NotifFlujo): string =>
  n.leida && n.leida_por_nombre
    ? `Abierto por ${n.leida_por_nombre}${n.leida_at ? ` · ${new Date(n.leida_at).toLocaleString("es-PE", { timeZone: "America/Lima", dateStyle: "short", timeStyle: "short" })}` : ""}`
    : "";
