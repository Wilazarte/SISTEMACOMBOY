import type { DatosEquipo } from "./types";

/** Equipo vacío para empezar a llenar el formato equipo de una línea. */
export const equipoVacio = (): DatosEquipo => ({ nombre: "", color: "", motor: "", serie: "", capacidad: "" });

/** Texto del equipo para el comprobante, la guía y el PDF (sin campos vacíos). Vacío si no hay datos. */
export function textoEquipo(e?: DatosEquipo): string {
  if (!e) return "";
  const partes = [
    e.nombre?.trim(),
    e.color?.trim() && `Color: ${e.color.trim()}`,
    e.motor?.trim() && `Motor/Marca: ${e.motor.trim()}`,
    e.serie?.trim() && `N° de serie: ${e.serie.trim()}`,
    e.capacidad?.trim() && `Capacidad: ${e.capacidad.trim()}`,
  ];
  return partes.filter(Boolean).join(" · ");
}

/**
 * Descripción de una línea para comprobante, guía y PDF (Williams 2026-12-18).
 * - Línea de equipo: solo los datos del formulario de equipo (sin repetir el nombre del producto).
 * - Otra línea: producto y descripción, sin repetir el mismo texto dos veces.
 */
export function descripcionLinea(l: { productoNombre?: string; descripcion?: string; equipo?: DatosEquipo }, separador = " - "): string {
  const eq = textoEquipo(l.equipo);
  if (eq) return eq;
  const prod = l.productoNombre?.trim() ?? "";
  const desc = l.descripcion?.trim() ?? "";
  return [prod, desc && desc.toUpperCase() !== prod.toUpperCase() ? desc : ""].filter(Boolean).join(separador);
}
