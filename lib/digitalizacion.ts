// Compras, gastos y pagos ANTERIORES al corte de digitalización (Williams 2026-12-06).
// Estos documentos se registran solo para digitalizar: llevan su Orden de Compra y su comprobante
// electrónico o DJ, con montos y precios, pero NO mueven cajas ni cuentas (estado de cuenta).
//
// "31/09/2026" no es una fecha válida (setiembre tiene 30 días): se toma el 30/09/2026.
// Para cambiar el corte basta con cambiar esta constante (formato YYYY-MM-DD).
export const FECHA_CORTE_DIGITALIZACION = "2026-09-30";

/** true si la fecha de emisión del documento es igual o anterior al corte. */
export const esDigitalizacion = (fecha?: string | null): boolean => !!fecha && fecha.slice(0, 10) <= FECHA_CORTE_DIGITALIZACION;

// Adelantos de sueldo: el estado de cuenta solo cuenta los de esta fecha en adelante (Williams 2026-12-06:
// "solo mantén los adelantos de diciembre"). Cambie la constante para mover el inicio.
export const ADELANTOS_DESDE = "2026-12-01";

/** true si el adelanto (fecha YYYY-MM-DD) sí mueve caja. */
export const adelantoMueveCaja = (fecha?: string | null): boolean => !!fecha && fecha.slice(0, 10) >= ADELANTOS_DESDE;

/** La fecha de pago no puede ser anterior a la fecha de emisión del documento. Devuelve el error o null. */
export function errorFechaPago(fechaEmision: string, fechaPago: string): string | null {
  if (!fechaPago || !fechaEmision) return null;
  return fechaPago.slice(0, 10) < fechaEmision.slice(0, 10) ? `La fecha de pago (${fechaPago}) no puede ser anterior a la fecha de emisión (${fechaEmision}).` : null;
}
