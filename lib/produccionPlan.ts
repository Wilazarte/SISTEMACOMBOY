"use client";

// =====================================================================
// PRODUCCIÓN · fase 4 de los 4 módulos (Williams 2026-12-07):
//   1. Programación de producción: prioridad, fecha comprometida y responsable de cada OP.
//   2. Tiempo estándar vs real: horas estándar por etapa (se copian de la última OP del mismo modelo) y horas reales.
//   3. Merma y retrabajo: material perdido y trabajo repetido, con su costo.
// Todo se guarda dentro de la misma OP (tabla almacen, tipo ORDEN_PRODUCCION): sin SQL nuevo. No cambia el QC ni el
// ingreso del equipo a Almacén.
// =====================================================================

import { getSesion } from "./auth";
import { getOrdenesProduccion, type IncidenciaOP, type OrdenProduccion } from "./produccion";
import { ErpError, KEYS, escribir, getStock, hoy, personaActual, r2, uid } from "./storage";

export const ETAPAS_PRODUCCION = ["CORTE", "SOLDADURA", "MAQUINADO", "ARMADO", "PINTURA", "PRUEBAS"] as const;
export const PRIORIDADES: Record<1 | 2 | 3, string> = { 1: "Urgente", 2: "Normal", 3: "Baja" };

const rolActual = () => (getSesion()?.rol as string | undefined) ?? "";
const esProduccion = () => ["produccion", "creador", "soporte"].includes(rolActual());

function cambiarOP(id: string, fn: (o: OrdenProduccion) => OrdenProduccion): void {
  const ops = getOrdenesProduccion();
  const i = ops.findIndex((o) => o.id === id);
  if (i < 0) throw new ErpError("Orden de producción no encontrada.");
  if (ops[i].estado === "ANULADA") throw new ErpError(`La ${id} está anulada.`);
  ops[i] = fn(ops[i]);
  escribir(KEYS.PRODUCCION, ops);
}

// ------------------------------------------------------------ 1. Programación

/** Producción o Logística (quien emite la OP) fija prioridad, fecha comprometida y responsable. */
export function programarOP(id: string, d: { prioridad: 1 | 2 | 3; fechaComprometida?: string; responsable?: string }): void {
  if (!esProduccion() && rolActual() !== "logistica") throw new ErpError("Solo Producción o Logística programan las OP.");
  if (d.fechaComprometida && !/^\d{4}-\d{2}-\d{2}$/.test(d.fechaComprometida)) throw new ErpError("Fecha comprometida inválida.");
  cambiarOP(id, (o) => ({
    ...o,
    prioridad: d.prioridad,
    ...(d.fechaComprometida ? { fechaComprometida: d.fechaComprometida } : {}),
    ...(d.responsable?.trim() ? { responsable: d.responsable.trim().toUpperCase() } : {}),
  }));
}

/** Días hasta la fecha comprometida (negativo = atrasada). */
export const diasParaEntrega = (o: OrdenProduccion): number | null => {
  if (!o.fechaComprometida) return null;
  return Math.round((Date.parse(`${o.fechaComprometida}T12:00:00`) - Date.parse(`${hoy()}T12:00:00`)) / 86_400_000);
};

/** Cola de producción: abiertas, por prioridad y fecha comprometida (sin fecha al final). */
export const colaProduccion = (ops: OrdenProduccion[]): OrdenProduccion[] =>
  ops
    .filter((o) => o.estado === "EN_FABRICACION")
    .sort((a, b) => (a.prioridad ?? 2) - (b.prioridad ?? 2) || (a.fechaComprometida ?? "9999").localeCompare(b.fechaComprometida ?? "9999") || a.fecha.localeCompare(b.fecha));

// ------------------------------------------------------------ 2. Tiempos

/** Estándar sugerido: el de la última OP del mismo modelo que lo tenga. */
export function estandarSugerido(modelo: string, ops: OrdenProduccion[] = getOrdenesProduccion()): { etapa: string; horas: number }[] {
  const previa = ops.filter((o) => o.modelo === modelo && o.estandar?.length).sort((a, b) => b.fecha.localeCompare(a.fecha))[0];
  return previa?.estandar ?? [];
}

export function fijarEstandarOP(id: string, estandar: { etapa: string; horas: number }[]): void {
  if (!esProduccion()) throw new ErpError("Solo Producción fija el tiempo estándar.");
  const limpio = estandar.filter((e) => e.etapa && e.horas > 0).map((e) => ({ etapa: e.etapa, horas: r2(e.horas) }));
  cambiarOP(id, (o) => ({ ...o, estandar: limpio }));
}

export function reportarHorasOP(id: string, d: { etapa: string; horas: number; fecha: string; nota?: string }): void {
  if (!esProduccion()) throw new ErpError("Solo Producción reporta horas.");
  if (!d.etapa) throw new ErpError("Elija la etapa.");
  if (!(d.horas > 0 && d.horas <= 24)) throw new ErpError("Horas entre 0 y 24 por registro.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.fecha) || d.fecha > hoy()) throw new ErpError("Fecha inválida.");
  const { persona } = personaActual();
  cambiarOP(id, (o) => ({
    ...o,
    horasReales: [...(o.horasReales ?? []), { id: uid(), etapa: d.etapa, horas: r2(d.horas), fecha: d.fecha, ...(persona ? { persona } : {}), ...(d.nota?.trim() ? { nota: d.nota.trim() } : {}) }],
  }));
}

export interface FilaTiempo {
  etapa: string;
  estandar: number;
  real: number;
  diferencia: number;
  /** real / estándar en %, null sin estándar. */
  avance: number | null;
}

/** Estándar vs real por etapa (incluye etapas con horas reales sin estándar). */
export function tiemposOP(o: OrdenProduccion): { filas: FilaTiempo[]; estandar: number; real: number } {
  const etapas = Array.from(new Set([...(o.estandar ?? []).map((e) => e.etapa), ...(o.horasReales ?? []).map((h) => h.etapa)]));
  const filas = etapas.map((etapa) => {
    const estandar = r2((o.estandar ?? []).filter((e) => e.etapa === etapa).reduce((s, e) => s + e.horas, 0));
    const real = r2((o.horasReales ?? []).filter((h) => h.etapa === etapa).reduce((s, h) => s + h.horas, 0));
    return { etapa, estandar, real, diferencia: r2(real - estandar), avance: estandar > 0 ? Math.round((real / estandar) * 100) : null };
  });
  return { filas, estandar: r2(filas.reduce((s, f) => s + f.estandar, 0)), real: r2(filas.reduce((s, f) => s + f.real, 0)) };
}

// ------------------------------------------------------------ 3. Merma y retrabajo

/** Último costo unitario del material en el stock (para valorizar la merma). */
export const costoMaterial = (nombre: string): number => {
  const n = nombre.trim().toUpperCase();
  const s = getStock()
    .filter((x) => x.nombre === n && x.costoUnit > 0)
    .sort((a, b) => b.actualizado.localeCompare(a.actualizado))[0];
  return s?.costoUnit ?? 0;
};

export function registrarIncidenciaOP(id: string, d: Omit<IncidenciaOP, "id" | "persona">): void {
  if (!esProduccion()) throw new ErpError("Solo Producción registra merma o retrabajo.");
  if (!d.descripcion.trim()) throw new ErpError("Describa qué pasó.");
  if (!d.etapa) throw new ErpError("Elija la etapa.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.fecha) || d.fecha > hoy()) throw new ErpError("Fecha inválida.");
  if (d.tipo === "MERMA" && (!d.material?.trim() || !((d.cantidad ?? 0) > 0))) throw new ErpError("Indique el material y la cantidad perdida.");
  if (d.tipo === "RETRABAJO" && !((d.horas ?? 0) > 0)) throw new ErpError("Indique las horas de retrabajo.");
  if (!(d.costo >= 0)) throw new ErpError("Indique el costo (0 si no tiene).");
  const { persona } = personaActual();
  cambiarOP(id, (o) => ({
    ...o,
    incidencias: [
      ...(o.incidencias ?? []),
      {
        ...d,
        id: uid(),
        descripcion: d.descripcion.trim(),
        ...(d.material ? { material: d.material.trim().toUpperCase() } : {}),
        costo: r2(d.costo),
        ...(persona ? { persona } : {}),
      },
    ],
  }));
}

export const costoIncidencias = (o: OrdenProduccion, tipo?: IncidenciaOP["tipo"]): number =>
  r2((o.incidencias ?? []).filter((i) => !tipo || i.tipo === tipo).reduce((s, i) => s + i.costo, 0));
