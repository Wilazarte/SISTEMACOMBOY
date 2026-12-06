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
