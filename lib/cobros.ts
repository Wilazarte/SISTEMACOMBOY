// ---------------------------------------------------------------------
// Cobros que cuentan (Williams 2026-12-11): un cobro cuyo documento se anuló ya no es ingreso de la venta.
// - cobro de un comprobante (sin npId) cuyo comprobante está ANULADO (p. ej. boleta B001-0001 anulada);
// - cobro de una nota de pedido ANULADA.
// Los cobros de una NP cuyo comprobante se anuló SÍ cuentan: la NP vuelve a APROBADA y conserva sus cobros.
// No borra nada: los reportes (Cuentas por cobrar, flujo de caja, EEFF, registro de ingresos) usan esta lista.
// ---------------------------------------------------------------------
import type { CobroVenta, ComprobanteVenta, NotaPedido } from "./types";

type Comp = Pick<ComprobanteVenta, "id" | "estado">;
type NP = Pick<NotaPedido, "id" | "estado">;

/** true si el documento del cobro (comprobante propio o NP) está anulado. */
export function cobroDeDocumentoAnulado(c: CobroVenta, comprobantes: Comp[], notas: NP[]): boolean {
  if (c.npId) return notas.find((n) => n.id === c.npId)?.estado === "ANULADA";
  if (c.comprobanteId) return comprobantes.find((x) => x.id === c.comprobanteId)?.estado === "ANULADO";
  return false;
}

/** Cobros vigentes: sin los de comprobantes anulados ni los de notas de pedido anuladas. */
export function cobrosVigentes(cobros: CobroVenta[], comprobantes: Comp[], notas: NP[]): CobroVenta[] {
  const compAnulados = new Set(comprobantes.filter((x) => x.estado === "ANULADO").map((x) => x.id));
  const npAnuladas = new Set(notas.filter((n) => n.estado === "ANULADA").map((n) => n.id));
  if (!compAnulados.size && !npAnuladas.size) return cobros;
  return cobros.filter((c) => (c.npId ? !npAnuladas.has(c.npId) : !(c.comprobanteId && compAnulados.has(c.comprobanteId))));
}
