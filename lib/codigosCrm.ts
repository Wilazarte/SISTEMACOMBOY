/**
 * Código CRM de cada equipo (Williams 2026-12-09): el código del CRM se muestra como código del producto en
 * Almacén, Producción, Ventas e Inventario. Es un dato derivado del modelo: no reescribe nada guardado.
 * Los códigos anteriores (chasis, PROD-) se quedan como respaldo.
 * Filas dudosas se dejan fuera (vacías) hasta confirmar con Williams: ECO-MINE 3000 (en Almacén figura como RONCO AZUL).
 */
const TABLA: Record<string, string> = {
  "REMOLCADOR ECO-MINE 3500 PRO": "ECO-MINE-3500-PRO",
  "REMOLCADOR ELECTRIC 4000": "ELC-4000-PLUS-400",
  "COCHE MINERO": "Z20",
};

const norm = (s: string) => s.trim().replace(/\s+/g, " ").toUpperCase();

/** Código CRM del modelo de Almacén, o "" si aún no está confirmado. */
export function codigoCrmDe(modelo: string | undefined | null, tipo?: string | null): string {
  const claves = [modelo, tipo].filter((v): v is string => !!v).map(norm);
  for (const c of claves) if (TABLA[c]) return TABLA[c];
  return "";
}
