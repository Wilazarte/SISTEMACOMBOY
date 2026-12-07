"use client";

// =====================================================================
// Panel de accesos al sistema (Williams, 2026-12-05). Solo SOPORTE.
// - Cada persona tiene UNA cuenta: correo + contraseña personal (la contraseña la define la persona con el enlace).
// - El DNI se verifica con Decolecta (lib/dni.ts) al registrarla. No se pide para entrar.
// - Las cuentas se crean, firman, suspenden y cesan con la Edge Function gestionar-acceso (service role).
// - Estados: pendiente_firma → activa → suspendida / cesada. Nunca se borra una cuenta.
// =====================================================================

import { createClient } from "./supabase/client";

export type EstadoAcceso = "pendiente_firma" | "activa" | "suspendida" | "cesada";

export const ESTADOS_ACCESO: Record<EstadoAcceso, { nombre: string; clase: string }> = {
  pendiente_firma: { nombre: "Pendiente de firma", clase: "bg-amber-100 text-amber-900" },
  activa: { nombre: "Activa", clase: "bg-emerald-100 text-emerald-900" },
  suspendida: { nombre: "Suspendida", clase: "bg-orange-100 text-orange-900" },
  cesada: { nombre: "Cesada", clase: "bg-slate-200 text-slate-800" },
};

/**
 * Área de trabajo asignable (arquitectura de 4 módulos, Williams 2026-12-07). La persona solo entra a ese módulo.
 * Debe coincidir con MODULOS en supabase/functions/gestionar-acceso/index.ts.
 * "almacen" y "planilla" son áreas más estrechas dentro de Logística y de Finanzas (no abren pagos ni compras).
 * Los valores no cambian (ventas = Comercial) para no tocar las cuentas ya creadas.
 */
export const MODULOS_ACCESO: { value: string; label: string }[] = [
  { value: "ventas", label: "Comercial" },
  { value: "logistica", label: "Logística y Almacén" },
  { value: "produccion", label: "Producción" },
  { value: "finanzas", label: "Finanzas" },
  { value: "almacen", label: "Logística › solo Almacén" },
  { value: "planilla", label: "Finanzas › solo Planilla" },
  { value: "secocha", label: "Secocha (administrador de sede)" },
  { value: "gerencia", label: "Gerencia (solo lectura)" },
];

/** Nombre visible del área asignada (también para cuentas antiguas). */
export const nombreModuloAcceso = (value: string): string => MODULOS_ACCESO.find((m) => m.value === value)?.label ?? value;

export interface AccesoSistema {
  id: string;
  trabajador_id: string | null;
  nombre_completo: string;
  dni: string;
  celular: string;
  correo: string;
  puesto: string;
  fecha_inicio: string;
  fecha_cese: string | null;
  modulo: string;
  estado: EstadoAcceso;
  user_id: string | null;
  firma_at: string | null;
  firma_registrada_por: string | null;
  politicas_version: string;
  creado_por: string;
  creado_at: string;
  modificado_por: string;
  modificado_at: string;
}

export interface DatosAcceso {
  dni: string;
  nombre_completo: string;
  celular: string;
  correo: string;
  puesto: string;
  fecha_inicio: string;
  fecha_cese: string;
  modulo: string;
  trabajador_id?: string;
}

/** Errores del formulario (vacío = bien). Refleja las reglas de la Edge Function. */
export function validarAcceso(d: DatosAcceso): string[] {
  const e: string[] = [];
  if (!/^\d{8}$/.test(d.dni.trim())) e.push("El DNI debe tener 8 dígitos.");
  if (!d.nombre_completo.trim()) e.push("Falta el nombre completo.");
  if (!/^9\d{8}$/.test(d.celular.replace(/\s+/g, ""))) e.push("El WhatsApp debe tener 9 dígitos y empezar con 9.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(d.correo.trim())) e.push("El correo no es válido.");
  if (!d.puesto.trim()) e.push("Falta el puesto.");
  if (!d.fecha_inicio) e.push("Falta la fecha de inicio.");
  if (d.fecha_cese && d.fecha_inicio && d.fecha_cese < d.fecha_inicio) e.push("La fecha de cese no puede ser anterior al inicio.");
  if (!d.modulo) e.push("Elija el módulo que se le asigna.");
  return e;
}

const fn = async <T,>(body: Record<string, unknown>): Promise<T> => {
  const { data, error } = await createClient().functions.invoke("gestionar-acceso", { body });
  // invoke devuelve el JSON de error en error.context; priorizamos el mensaje claro de la función
  if (error) {
    let msg = error.message;
    try {
      const ctx = (error as unknown as { context?: Response }).context;
      if (ctx && typeof ctx.json === "function") {
        const j = (await ctx.json()) as { error?: string };
        if (j?.error) msg = j.error;
      }
    } catch {
      /* sin cuerpo JSON */
    }
    throw new Error(msg);
  }
  const r = data as T & { error?: string };
  if (r?.error) throw new Error(r.error);
  return r;
};

export const listarAccesos = async (): Promise<AccesoSistema[]> => (await fn<{ accesos: AccesoSistema[] }>({ accion: "listar" })).accesos ?? [];
export const crearAcceso = async (d: DatosAcceso): Promise<AccesoSistema> => (await fn<{ acceso: AccesoSistema }>({ accion: "crear", ...d })).acceso;
export const actualizarAcceso = async (id: string, d: DatosAcceso): Promise<AccesoSistema> => (await fn<{ acceso: AccesoSistema }>({ accion: "actualizar", id, ...d })).acceso;
export const accionAcceso = async (id: string, accion: "firma" | "suspender" | "reactivar" | "cesar"): Promise<AccesoSistema> =>
  (await fn<{ acceso: AccesoSistema }>({ accion, id })).acceso;
export const enlaceAcceso = async (id: string): Promise<string> => (await fn<{ enlace: string }>({ accion: "enlace", id })).enlace;
