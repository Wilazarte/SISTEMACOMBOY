// Historial de planilla: snapshots permanentes por periodo en Supabase
// (tablas planilla_historial / planilla_historial_detalle; ver supabase/historial_planilla.sql).
// Se lee directo de Supabase (no pasa por la caché de lib/storage.ts) y se escribe solo con la
// función cerrar_planilla(), que guarda cabecera + detalle en una sola transacción.

import { getSesion } from "@/lib/auth";
import { createClient } from "@/lib/supabase/client";
import { ErpError, getTrabajadores, normalizarPeriodo, r2 } from "@/lib/storage";
import { marcarConceptosPagados } from "@/lib/conceptos";

export interface HistorialPlanilla {
  id: string;
  periodo: string;
  fecha_cierre: string;
  total_neto: number;
  total_adelantos: number;
  total_pagar: number;
  total_bruto: number;
  total_descuento: number;
  total_horas: number;
  cantidad_trabajadores: number;
  creado_por: string | null;
  asistencia_desde: string | null;
  asistencia_hasta: string | null;
  caja?: string | null; // de qué caja salió el pago (supabase/cajas.sql)
}

export interface HistorialDetalle {
  id: string;
  historial_id: string;
  orden: number | null;
  trabajador_id: string;
  nombre: string;
  dni: string | null;
  cargo: string | null;
  fecha_ingreso: string | null;
  tipo_sueldo: string | null;
  pension: string | null;
  afp_porcentaje: number;
  sueldo: number;
  dias: number;
  horas: number;
  tardanzas: number;
  valor_hora: number;
  bruto: number;
  descuento_afp: number;
  neto: number;
  adelantos: number; // adelantos descontados
  conceptos?: number; // bonos y viáticos pagados (supabase/migrations/20270204_planilla_conceptos.sql)
  total_pagar: number; // neto + bonos y viáticos - adelantos
  origen: string | null;
}

/** Una fila de la planilla tal como se ve en pantalla al cerrar la semana. */
export type FilaCierre = Omit<HistorialDetalle, "id" | "historial_id" | "orden"> & {
  adelanto_ids: string[]; // adelantos PENDIENTES que pasan a DESCONTADO con este pago
  concepto_ids?: string[]; // bonos y viáticos PENDIENTES que pasan a PAGADO con este pago
};

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

type ErrorSb = { code?: string; message?: string; details?: string | null; hint?: string | null };

/** Muestra el error real de Supabase (código + mensaje) para saber qué pasó. */
function errorHistorial(e: ErrorSb): ErpError {
  if (e.code === "23505") return new ErpError(/cerrado/i.test(e.message ?? "") ? e.message! : "Este periodo ya está guardado en el historial.");
  const extra = [e.details, e.hint].filter(Boolean).join(" · ");
  return new ErpError(`Historial: ${e.message || "error de conexión"}${e.code ? ` (${e.code})` : ""}${extra ? ` — ${extra}` : ""}`);
}

// La función cerrar_planilla() no existe (o PostgREST aún no la ve) -> se inserta directo en las tablas
const sinFuncion = (e: ErrorSb) => e.code === "PGRST202" || e.code === "42883" || /could not find the function|function .* does not exist/i.test(e.message ?? "");
// La tabla no tiene alguna columna extra (se creó solo con las columnas básicas)
const sinColumna = (e: ErrorSb) => e.code === "PGRST204" || e.code === "42703";

const aCabecera = (r: Record<string, unknown>): HistorialPlanilla => ({
  id: String(r.id),
  periodo: String(r.periodo ?? ""),
  fecha_cierre: String(r.fecha_cierre ?? ""),
  total_neto: num(r.total_neto),
  total_adelantos: num(r.total_adelantos),
  total_pagar: r.total_pagar == null ? num(r.total_neto) - num(r.total_adelantos) : num(r.total_pagar),
  total_bruto: num(r.total_bruto),
  total_descuento: num(r.total_descuento),
  total_horas: num(r.total_horas),
  cantidad_trabajadores: num(r.cantidad_trabajadores),
  creado_por: (r.creado_por as string | null) ?? null,
  asistencia_desde: (r.asistencia_desde as string | null) ?? null,
  asistencia_hasta: (r.asistencia_hasta as string | null) ?? null,
  caja: (r.caja_nombre as string | null) ?? null,
});

const aDetalle = (r: Record<string, unknown>): HistorialDetalle => ({
  id: String(r.id),
  historial_id: String(r.historial_id),
  orden: r.orden == null ? null : num(r.orden),
  trabajador_id: String(r.trabajador_id ?? ""),
  nombre: String(r.nombre ?? ""),
  dni: (r.dni as string | null) ?? null,
  cargo: (r.cargo as string | null) ?? null,
  fecha_ingreso: (r.fecha_ingreso as string | null) ?? null,
  tipo_sueldo: (r.tipo_sueldo as string | null) ?? null,
  pension: (r.pension as string | null) ?? null,
  afp_porcentaje: num(r.afp_porcentaje),
  sueldo: num(r.sueldo),
  dias: num(r.dias),
  horas: num(r.horas),
  tardanzas: num(r.tardanzas),
  valor_hora: num(r.valor_hora),
  bruto: num(r.bruto),
  descuento_afp: num(r.descuento_afp),
  neto: num(r.neto),
  adelantos: num(r.adelantos),
  conceptos: r.conceptos == null ? undefined : num(r.conceptos),
  total_pagar: r.total_pagar == null ? num(r.neto) - num(r.adelantos) : num(r.total_pagar),
  origen: (r.origen as string | null) ?? null,
});

/** Detalle guardado de los cierres indicados (montos reales de la boleta ya pagada). */
export async function detalleDeCierres(historialIds: string[]): Promise<HistorialDetalle[]> {
  if (!historialIds.length) return [];
  const { data, error } = await createClient().from("planilla_historial_detalle").select("*").in("historial_id", historialIds);
  if (error) throw errorHistorial(error);
  return (data ?? []).map(aDetalle);
}

/** Periodos cerrados, del más reciente al más antiguo. */
export async function listarHistorial(): Promise<HistorialPlanilla[]> {
  const { data, error } = await createClient().from("planilla_historial").select("*").order("fecha_cierre", { ascending: false });
  if (error) throw errorHistorial(error);
  return (data ?? []).map(aCabecera);
}

/** Un periodo cerrado con su detalle, en el orden en que se vio la planilla. */
export async function obtenerHistorial(id: string): Promise<{ cabecera: HistorialPlanilla; detalle: HistorialDetalle[] } | null> {
  const sb = createClient();
  const [cab, det] = await Promise.all([
    sb.from("planilla_historial").select("*").eq("id", id).maybeSingle(),
    sb.from("planilla_historial_detalle").select("*").eq("historial_id", id), // se ordena abajo: "orden" puede no existir
  ]);
  if (cab.error) throw errorHistorial(cab.error);
  if (det.error) throw errorHistorial(det.error);
  if (!cab.data) return null;
  const detalle = (det.data ?? []).map(aDetalle).map((d) => ({
    ...d,
    valor_hora: d.valor_hora || (d.horas > 0 ? d.bruto / d.horas : 0), // tablas sin columna valor_hora
    descuento_afp: d.descuento_afp || r2(d.bruto - d.neto),
  }));
  detalle.sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0) || a.trabajador_id.localeCompare(b.trabajador_id, undefined, { numeric: true }));
  const cabecera = aCabecera(cab.data);
  if (!cabecera.total_horas) cabecera.total_horas = r2(detalle.reduce((a, d) => a + d.horas, 0));
  if (!cabecera.total_descuento) cabecera.total_descuento = r2(cabecera.total_bruto - cabecera.total_neto);
  return { cabecera, detalle };
}

/**
 * "Cerrar semana": copia la planilla al historial. Devuelve el id del periodo guardado.
 * 1) Con la función cerrar_planilla() (una sola transacción).
 * 2) Si la función no existe, inserta directo: cabecera y luego detalle (si el detalle falla, se quita la cabecera).
 */
export async function cerrarPlanilla(periodo: string, filas: FilaCierre[], rango?: { desde: string; hasta: string }): Promise<string> {
  const id = await guardarCierreSb(periodo, filas, rango);
  // Bonos y viáticos pagados: PENDIENTE -> PAGADO con planilla_id (igual que los adelantos)
  const idsConceptos = filas.flatMap((f) => f.concepto_ids ?? []);
  const errConceptos = await marcarConceptosPagados(idsConceptos, id);
  if (errConceptos) throw new ErpError(`Planilla guardada, pero no se pudieron marcar los bonos y viáticos como pagados: ${errConceptos}. Revíselos en Bonos y viáticos.`);
  return id;
}

async function guardarCierreSb(periodo: string, filas: FilaCierre[], rango?: { desde: string; hasta: string }): Promise<string> {
  const sb = createClient();
  const { data, error } = await sb.rpc("cerrar_planilla", {
    p_periodo: periodo,
    p_filas: filas,
    p_desde: rango?.desde || null,
    p_hasta: rango?.hasta || null,
  });
  if (!error) return String(data);
  if (!sinFuncion(error)) throw errorHistorial(error);
  return insertarDirecto(periodo, filas, rango);
}

/**
 * Guarda de qué caja salió el pago de la planilla. La planilla ya quedó pagada: si no se puede guardar
 * (falta supabase/cajas.sql o la política no deja actualizar) devuelve false sin fallar.
 */
export async function guardarCajaPlanilla(id: string, caja: string): Promise<boolean> {
  const { error } = await createClient().rpc("fijar_caja_planilla", { p_id: id, p_caja: caja });
  if (error) console.warn("[planilla] caja no guardada", error.message);
  return !error;
}

const suma = (filas: FilaCierre[], k: "bruto" | "neto" | "descuento_afp" | "horas" | "adelantos" | "conceptos" | "total_pagar") => r2(filas.reduce((a, f) => a + (Number(f[k]) || 0), 0));

/** Inserta con todas las columnas; si la tabla solo tiene las básicas, reintenta con esas. */
async function insertar<T>(tabla: string, completo: object | object[], basico: object | object[], select?: string): Promise<T> {
  const sb = createClient();
  const intento = async (filas: object | object[]) => {
    const q = sb.from(tabla).insert(filas);
    return select ? q.select(select) : q;
  };
  let r = await intento(completo);
  if (r.error && sinColumna(r.error)) r = await intento(basico);
  if (r.error) throw errorHistorial(r.error);
  return r.data as T;
}

async function insertarDirecto(periodo: string, filas: FilaCierre[], rango?: { desde: string; hasta: string }): Promise<string> {
  const per = normalizarPeriodo(periodo);
  const sesion = getSesion();
  const basico = {
    periodo: per,
    total_neto: suma(filas, "neto"),
    total_bruto: suma(filas, "bruto"),
    cantidad_trabajadores: filas.length,
    creado_por: sesion?.nombre || sesion?.usuario || null,
  };
  const completo = {
    ...basico,
    total_descuento: suma(filas, "descuento_afp"),
    total_horas: suma(filas, "horas"),
    total_adelantos: suma(filas, "adelantos"),
    total_conceptos: suma(filas, "conceptos"),
    total_pagar: suma(filas, "total_pagar"),
    asistencia_desde: rango?.desde || null,
    asistencia_hasta: rango?.hasta || null,
  };
  const cab = await insertar<{ id: string }[]>("planilla_historial", completo, basico, "id");
  const id = cab?.[0]?.id;
  if (!id) throw new ErpError("Historial: Supabase no devolvió el id del periodo guardado (revise la política SELECT de planilla_historial).");

  const detBasico = filas.map((f) => ({
    historial_id: id,
    trabajador_id: f.trabajador_id,
    nombre: f.nombre,
    dias: f.dias,
    horas: f.horas,
    tardanzas: f.tardanzas,
    sueldo: f.sueldo,
    bruto: f.bruto,
    neto: f.neto,
  }));
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const detCompleto = filas.map(({ adelanto_ids, concepto_ids, ...f }, i) => ({ ...detBasico[i], ...f, orden: i + 1 }));
  try {
    await insertar("planilla_historial_detalle", detCompleto, detBasico);
  } catch (e) {
    await createClient().from("planilla_historial").delete().eq("id", id); // no dejar una cabecera sin detalle
    throw e;
  }
  // Adelantos pagados: PENDIENTE -> DESCONTADO con planilla_id (sin la función no hay transacción)
  const ids = filas.flatMap((f) => f.adelanto_ids);
  if (ids.length) {
    const { error } = await createClient()
      .from("adelantos")
      .update({ estado: "DESCONTADO", planilla_id: id, descontado_en: new Date().toISOString() })
      .in("id", ids)
      .ilike("estado", "pendiente");
    if (error) throw new ErpError(`Planilla guardada, pero no se pudieron marcar los adelantos como descontados: ${error.message}. Márquelos en Adelantos.`);
  }
  return id;
}

/** Pagos de planilla de un trabajador (periodos cerrados), del más reciente al más antiguo. */
export interface PagoTrabajador {
  periodo: string;
  fecha_cierre: string;
  dias: number;
  horas: number;
  bruto: number;
  descuento_afp: number;
  adelantos: number;
  total_pagar: number;
}

export async function historialPagosTrabajador(trabajadorId: string): Promise<PagoTrabajador[]> {
  const sb = createClient();
  const det = await sb.from("planilla_historial_detalle").select("*").eq("trabajador_id", trabajadorId);
  if (det.error) throw errorHistorial(det.error);
  const filas = (det.data ?? []).map(aDetalle);
  if (!filas.length) return [];
  const cab = await sb.from("planilla_historial").select("id, periodo, fecha_cierre").in("id", [...new Set(filas.map((f) => f.historial_id))]);
  if (cab.error) throw errorHistorial(cab.error);
  const porId = new Map((cab.data ?? []).map((h) => [String(h.id), h as { periodo: string; fecha_cierre: string }]));
  return filas
    .map((d) => ({
      periodo: porId.get(d.historial_id)?.periodo ?? "-",
      fecha_cierre: porId.get(d.historial_id)?.fecha_cierre ?? "",
      dias: d.dias,
      horas: d.horas,
      bruto: d.bruto,
      descuento_afp: d.descuento_afp || r2(d.bruto - d.neto),
      adelantos: d.adelantos,
      total_pagar: d.total_pagar,
    }))
    .sort((a, b) => b.fecha_cierre.localeCompare(a.fecha_cierre));
}

/**
 * Trabajadores que ya cobraron el periodo: cualquier cierre guardado con ese periodo ("X") o con sufijo ("X · ...").
 * El estado de pago se mira POR TRABAJADOR, no por periodo: así un cierre parcial no marca a todos como pagados.
 */
export async function trabajadoresPagadosPeriodo(periodo: string): Promise<Set<string>> {
  const p = normalizarPeriodo(periodo);
  const sb = createClient();
  const cab = await sb.from("planilla_historial").select("id, periodo");
  if (cab.error) throw errorHistorial(cab.error);
  const ids = (cab.data ?? [])
    .filter((h) => {
      const x = String(h.periodo);
      return x === p || x.startsWith(`${p} · `);
    })
    .map((h) => String(h.id));
  if (!ids.length) return new Set();
  const det = await sb.from("planilla_historial_detalle").select("trabajador_id").in("historial_id", ids);
  if (det.error) throw errorHistorial(det.error);
  return new Set((det.data ?? []).map((d) => String(d.trabajador_id)));
}

/** Una línea del registro de pagos (un trabajador en un cierre), para Excel y PDF. */
export interface FilaRegistroPago {
  periodo: string;
  fecha_cierre: string;
  trabajador_id: string;
  nombre: string;
  dni: string;
  cargo: string;
  pension: string;
  tipo_sueldo: string;
  dias: number;
  horas: number;
  bruto: number;
  descuento_afp: number;
  neto: number;
  conceptos: number;
  adelantos: number;
  total_pagar: number;
}

/**
 * Registro de pagos de planilla: todos los cierres guardados, filtrados por nombre o DNI y por periodo
 * (el periodo se busca como texto: "ABRIL 2026", "SEMANA 14", "MENSUAL - DICIEMBRE 2026"...).
 */
export interface FiltroRegistroPagos {
  nombre?: string; // nombre o DNI
  periodo?: string; // texto dentro del periodo ("ABRIL 2026", "SEMANA 14")
  desde?: string; // fecha de cierre desde (YYYY-MM-DD)
  hasta?: string; // fecha de cierre hasta (YYYY-MM-DD)
  trabajadorId?: string; // N° del trabajador
  regimen?: "PLANILLA" | "RH" | ""; // tipo de contrato: planilla (AFP/ONP) o RH (sin AFP/ONP)
  area?: string; // área de trabajo (de la ficha del trabajador)
}

export async function registroPagos(f: FiltroRegistroPagos): Promise<FilaRegistroPago[]> {
  const sb = createClient();
  const [cab, det] = await Promise.all([sb.from("planilla_historial").select("id, periodo, fecha_cierre"), sb.from("planilla_historial_detalle").select("*")]);
  if (cab.error) throw errorHistorial(cab.error);
  if (det.error) throw errorHistorial(det.error);
  const porId = new Map((cab.data ?? []).map((h) => [String(h.id), h as { periodo: string; fecha_cierre: string }]));
  const texto = f.nombre?.trim().toLowerCase() ?? "";
  const periodo = f.periodo?.trim().toUpperCase() ?? "";
  const areaPorId = new Map(getTrabajadores().map((t) => [t.id, (t.areaTrabajo ?? "").trim()]));
  return (det.data ?? [])
    .map((r) => aDetalle(r as Record<string, unknown>))
    .map((d) => ({ d, c: porId.get(d.historial_id) }))
    .filter(({ d, c }) => {
      if (!c) return false;
      const fecha = (c.fecha_cierre ?? "").slice(0, 10);
      // Pagos RH llevan "· RH" en la clave del periodo ("ABRIL 2026 · RH · DIARIO"); lo demás es planilla
      const esRH = /(^|\s·\s)RH(\s·|$)/.test(c.periodo);
      return (
        (!periodo || c.periodo.toUpperCase().includes(periodo)) &&
        (!f.desde || fecha >= f.desde) &&
        (!f.hasta || fecha <= f.hasta) &&
        (!texto || `${d.nombre} ${d.dni ?? ""}`.toLowerCase().includes(texto)) &&
        (!f.trabajadorId || d.trabajador_id === f.trabajadorId) &&
        (!f.regimen || (f.regimen === "RH") === esRH) &&
        (!f.area || areaPorId.get(d.trabajador_id) === f.area)
      );
    })
    .map(({ d, c }) => ({
      periodo: c!.periodo,
      fecha_cierre: c!.fecha_cierre ?? "",
      trabajador_id: d.trabajador_id,
      nombre: d.nombre,
      dni: d.dni ?? "",
      cargo: d.cargo ?? "",
      pension: d.pension ?? "",
      tipo_sueldo: d.tipo_sueldo ?? "",
      dias: d.dias,
      horas: d.horas,
      bruto: d.bruto,
      descuento_afp: d.descuento_afp || r2(d.bruto - d.neto),
      neto: d.neto,
      conceptos: d.conceptos ?? 0,
      adelantos: d.adelantos,
      total_pagar: d.total_pagar,
    }))
    .sort((a, b) => a.periodo.localeCompare(b.periodo) || a.nombre.localeCompare(b.nombre, "es"));
}
