/**
 * N° de operación bancaria y bancarización (Williams 2026-12-15).
 * - Ningún N° de operación se repite en los pagos ni en los cobros de todo el sistema.
 * - Si el monto supera S/ 2,000 o US$ 500, el N° de operación y el adjunto (voucher) son obligatorios.
 * Funciones puras: no leen ni escriben datos. Las comprobaciones contra los registros viven en lib/storage.ts.
 */

export const TOPE_OPERACION_SOLES = 2000;
export const TOPE_OPERACION_DOLARES = 500;

/** Un monto en dólares o en soles: ¿supera el tope que exige N° de operación y adjunto? */
export const requiereOperacion = (monto: number, enDolares: boolean) => (enDolares ? monto > TOPE_OPERACION_DOLARES : monto > TOPE_OPERACION_SOLES);

/** La cuenta o caja es en dólares (nombre con "$", "Dólares" o "USD"). */
export const esCuentaDolares = (texto?: string | null) => /\$|d[oó]lares|usd/i.test(texto ?? "");

/** Forma única de guardar y comparar un N° de operación: mayúsculas, sin espacios. */
export const normalizarOperacion = (nro?: string | null) => (nro ?? "").trim().toUpperCase().replace(/\s+/g, "");

/** Mensaje si falta el N° de operación o el adjunto donde son obligatorios; null si está bien. */
export function errorOperacionObligatoria(
  monto: number,
  enDolares: boolean,
  datos: { nroOperacion?: string | null; adjunto?: unknown }
): string | null {
  if (!requiereOperacion(monto, enDolares)) return null;
  const tope = enDolares ? `US$ ${TOPE_OPERACION_DOLARES}` : `S/ ${TOPE_OPERACION_SOLES.toLocaleString("es-PE")}`;
  if (!normalizarOperacion(datos.nroOperacion)) return `Desde ${tope} el N° de operación es obligatorio.`;
  if (!datos.adjunto) return `Desde ${tope} adjunte la bancarización (voucher o constancia del banco).`;
  return null;
}
