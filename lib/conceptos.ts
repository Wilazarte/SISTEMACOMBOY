// Planilla › Bonos y viáticos: conceptos que SUMAN al sueldo del periodo y aparecen en la boleta.
// Tabla public.planilla_conceptos (ver supabase/migrations/20270204_planilla_conceptos.sql).
// Pendiente -> al pagar la planilla pasa a PAGADO con planilla_id. Nunca se borra: se anula.

import { ErpError, r2 } from "./storage";
import type { Trabajador } from "./types";
import { createClient } from "./supabase/client";

export type TipoConcepto = "BONO" | "VIATICO" | "AGUINALDO" | "OTRO";
export const TIPOS_CONCEPTO: { value: TipoConcepto; label: string }[] = [
  { value: "BONO", label: "Bono" },
  { value: "VIATICO", label: "Viático" },
  { value: "AGUINALDO", label: "Aguinaldo (gratificación)" },
  { value: "OTRO", label: "Otro" },
];
export const etiquetaTipo = (t: string): string => TIPOS_CONCEPTO.find((x) => x.value === String(t).toUpperCase())?.label ?? String(t);

export type EstadoConcepto = "PENDIENTE" | "PAGADO" | "ANULADO";

export interface Concepto {
  id: string;
  trabajador_id: string;
  trabajador_nombre: string;
  dni: string | null;
  periodo: string; // periodo normalizado de la planilla donde se paga
  tipo: TipoConcepto;
  concepto: string | null;
  fecha: string; // YYYY-MM-DD
  monto: number;
  estado: EstadoConcepto;
  sede: string | null;
  planilla_id: string | null;
  pagado_en: string | null;
}

export type DatosConcepto = Pick<Concepto, "trabajador_id" | "trabajador_nombre" | "dni" | "periodo" | "tipo" | "concepto" | "fecha" | "monto" | "sede">;

const MSG_FALTA_TABLA = "Falta la tabla planilla_conceptos en Supabase: ejecute supabase/migrations/20270204_planilla_conceptos.sql en el SQL Editor.";

function errorConceptos(e: { code?: string; message?: string }): ErpError {
  if (e.code === "42P01" || e.code === "PGRST205") return new ErpError(MSG_FALTA_TABLA);
  if (e.code === "42501") return new ErpError("Su usuario no puede registrar bonos y viáticos (solo Planilla, Finanzas y Creador).");
  if (e.code === "23514") return new ErpError("Datos inválidos: revise el trabajador, DNI (8 dígitos) y monto (mayor a 0).");
  if (e.code === "55000") return new ErpError(e.message ?? "El concepto ya fue pagado en planilla.");
  return new ErpError(`Bonos y viáticos: ${e.message || "error de conexión"}${e.code ? ` (${e.code})` : ""}`);
}

const aConcepto = (r: Record<string, unknown>): Concepto => ({
  id: String(r.id),
  trabajador_id: String(r.trabajador_id ?? ""),
  trabajador_nombre: String(r.trabajador_nombre ?? ""),
  dni: (r.dni as string | null) || null,
  periodo: String(r.periodo ?? ""),
  tipo: String(r.tipo ?? "BONO").toUpperCase() as TipoConcepto,
  concepto: (r.concepto as string | null) || null,
  fecha: String(r.fecha ?? "").slice(0, 10),
  monto: Number(r.monto) || 0,
  estado: String(r.estado ?? "PENDIENTE").toUpperCase() as EstadoConcepto,
  sede: (r.sede as string | null) || null,
  planilla_id: (r.planilla_id as string | null) ?? null,
  pagado_en: (r.pagado_en as string | null) ?? null,
});

/** Valida y limpia antes de guardar (la base también lo valida). */
function preparar(d: DatosConcepto): DatosConcepto {
  const monto = r2(Number(d.monto));
  if (!d.trabajador_id?.trim()) throw new ErpError("Indique el trabajador.");
  if (!d.periodo?.trim()) throw new ErpError("Indique el periodo de la planilla.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.fecha)) throw new ErpError("Indique la fecha.");
  if (!(monto > 0)) throw new ErpError("El monto debe ser mayor a 0.");
  const dni = (d.dni ?? "").trim();
  if (dni && !/^\d{8}$/.test(dni)) throw new ErpError("DNI inválido (8 dígitos).");
  return {
    trabajador_id: d.trabajador_id.trim(),
    trabajador_nombre: d.trabajador_nombre.trim().toUpperCase(),
    dni: dni || null,
    periodo: d.periodo.trim(),
    tipo: (String(d.tipo).toUpperCase() as TipoConcepto) || "BONO",
    concepto: d.concepto?.trim() || null,
    fecha: d.fecha,
    monto,
    sede: d.sede?.trim() || null,
  };
}

/** Todos los conceptos PENDIENTES (de cualquier periodo). */
export async function listarConceptosPendientes(): Promise<Concepto[]> {
  const { data, error } = await createClient()
    .from("planilla_conceptos")
    .select("*")
    .ilike("estado", "pendiente")
    .order("fecha", { ascending: true })
    .order("created_at", { ascending: true });
  if (error) throw errorConceptos(error);
  return (data ?? []).map(aConcepto);
}

export async function crearConcepto(d: DatosConcepto): Promise<Concepto> {
  const { data, error } = await createClient().from("planilla_conceptos").insert({ ...preparar(d), estado: "PENDIENTE" }).select("*").single();
  if (error) throw errorConceptos(error);
  return aConcepto(data);
}

/** Solo si sigue PENDIENTE (la base también bloquea los pagados). */
export async function editarConcepto(id: string, d: DatosConcepto): Promise<Concepto> {
  const { data, error } = await createClient()
    .from("planilla_conceptos")
    .update(preparar(d))
    .eq("id", id)
    .ilike("estado", "pendiente")
    .select("*");
  if (error) throw errorConceptos(error);
  if (!data?.length) throw new ErpError("No se pudo actualizar: el concepto ya fue pagado, no existe o su usuario no tiene permiso.");
  return aConcepto(data[0]);
}

/** No se borra: pasa a ANULADO y deja de sumarse a la planilla. */
export async function anularConcepto(id: string): Promise<void> {
  const { data, error } = await createClient().from("planilla_conceptos").update({ estado: "ANULADO" }).eq("id", id).ilike("estado", "pendiente").select("id");
  if (error) throw errorConceptos(error);
  if (!data?.length) throw new ErpError("No se pudo anular: el concepto ya fue pagado, no existe o su usuario no tiene permiso.");
}

/** Conceptos PENDIENTES de un trabajador para un periodo (del más antiguo al más reciente). */
export function conceptosDe(t: { id: string }, periodo: string, lista: Concepto[]): Concepto[] {
  return lista
    .filter((c) => c.estado === "PENDIENTE" && c.trabajador_id === t.id && c.periodo === periodo)
    .sort((a, b) => a.fecha.localeCompare(b.fecha));
}

/** Conceptos PAGADOS en una planilla cerrada (planilla_historial.id), para la boleta del historial. */
export async function conceptosPagadosEn(planillaId: string): Promise<Concepto[]> {
  const { data, error } = await createClient()
    .from("planilla_conceptos")
    .select("*")
    .eq("planilla_id", planillaId)
    .order("fecha", { ascending: true })
    .order("created_at", { ascending: true });
  if (error) throw errorConceptos(error);
  return (data ?? []).map(aConcepto);
}

/** Marca como PAGADO los conceptos de esta planilla (lo llama el cierre de planilla). */
export async function marcarConceptosPagados(ids: string[], planillaId: string): Promise<string | null> {
  if (!ids.length) return null;
  const { error } = await createClient()
    .from("planilla_conceptos")
    .update({ estado: "PAGADO", planilla_id: planillaId, pagado_en: new Date().toISOString() })
    .in("id", ids)
    .ilike("estado", "pendiente");
  return error ? (error.code === "42P01" || error.code === "PGRST205" ? null : error.message) : null;
}

/* ---------- Aguinaldo (gratificación) · régimen de pequeña empresa ----------
 * Julio (Fiestas Patrias) cubre ene-jun; Diciembre (Navidad) cubre jul-dic.
 * Pequeña empresa: media remuneración mensual por semestre completo (15 días), proporcional a los meses laborados (1/6 por mes).
 * Un mes cuenta si el trabajador laboró 15 días o más en ese mes. Confirmar con el asesor laboral antes de pagar. */

export type SemestreGratificacion = { anio: number; semestre: 1 | 2 }; // 1 = Julio (ene-jun), 2 = Diciembre (jul-dic)

export const etiquetaSemestre = (s: SemestreGratificacion): string => `${s.semestre === 2 ? "Diciembre" : "Julio"} ${s.anio}`;

const diaUTC = (f: string): number => {
  const [y, m, d] = f.slice(0, 10).split("-").map(Number);
  return Date.UTC(y, m - 1, d);
};

/** Meses del semestre en que el trabajador laboró 15 días o más (máximo 6). */
export function mesesComputablesAguinaldo(t: Pick<Trabajador, "fechaIngreso" | "fechaFinContrato">, s: SemestreGratificacion): number {
  const primerMes = s.semestre === 2 ? 7 : 1;
  const ingreso = t.fechaIngreso ? diaUTC(t.fechaIngreso) : -Infinity;
  const fin = t.fechaFinContrato ? diaUTC(t.fechaFinContrato) : Infinity;
  let meses = 0;
  for (let m = primerMes; m < primerMes + 6; m++) {
    const inicioMes = Date.UTC(s.anio, m - 1, 1);
    const finMes = Date.UTC(s.anio, m, 0); // último día del mes
    const desde = Math.max(inicioMes, ingreso);
    const hasta = Math.min(finMes, fin);
    const dias = hasta >= desde ? Math.round((hasta - desde) / 86400000) + 1 : 0;
    if (dias >= 15) meses++;
  }
  return meses;
}

/** Remuneración mensual para el aguinaldo. null = tipo de sueldo sin base mensual (ingresar el monto a mano). */
export function remuneracionMensualAguinaldo(t: Pick<Trabajador, "tipoSueldo" | "sueldo">): number | null {
  const sueldo = Number(t.sueldo) || 0;
  switch (t.tipoSueldo) {
    case "MENSUAL":
      return r2(sueldo);
    case "QUINCENAL":
      return r2(sueldo * 2);
    case "SEMANAL":
      return r2((sueldo * 30) / 7);
    case "DIARIO":
      return r2(sueldo * 30);
    default:
      return null;
  }
}

/** Pequeña empresa: media remuneración x meses laborados / 6. */
export function aguinaldoPequenaEmpresa(remuneracionMensual: number, meses: number): number {
  return r2((remuneracionMensual / 2) * (Math.min(6, Math.max(0, meses)) / 6));
}
