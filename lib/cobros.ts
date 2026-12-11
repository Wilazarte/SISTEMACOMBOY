// ---------------------------------------------------------------------
// Cobros que cuentan (Williams 2026-12-11): un cobro cuyo documento se anuló ya no es ingreso de la venta.
// - cobro de un comprobante (sin npId) cuyo comprobante está ANULADO (p. ej. boleta B001-0001 anulada);
// - cobro de una nota de pedido ANULADA.
// Los cobros de una NP cuyo comprobante se anuló SÍ cuentan: la NP vuelve a APROBADA y conserva sus cobros.
// No borra nada: los reportes (Cuentas por cobrar, flujo de caja, EEFF, registro de ingresos) usan esta lista.
// ---------------------------------------------------------------------
import type { Cliente, CobroVenta, ComprobanteVenta, NotaPedido } from "./types";
import { EMPRESA } from "./empresa";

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

// ---------------------------------------------------------------------
// Traslados internos (Williams 2026-12-11): las NP de Arequipa a la propia tienda de Secocha ("TIENDA COMBOY VID
// SECOCHA", cliente con el RUC de la empresa) y sus "cobros" son traslados entre sedes, no ventas ni ingresos de caja.
// No cuentan en el flujo de caja ni en los estados financieros. Siguen en Cuentas por cobrar (deuda entre sedes).
// ---------------------------------------------------------------------
const NOMBRE_INTERNO = /\b(COMBOY|ROUSVID)\b/i;
const soloDigitos = (x?: string | null) => (x ?? "").replace(/\D/g, "");

/** Ids de los clientes que son la propia empresa (RUC de EMPRESA o nombre COMBOY / ROUSVID). */
export function clientesInternos(clientes: Pick<Cliente, "id" | "numDoc" | "razonSocial">[]): Set<string> {
  return new Set(clientes.filter((c) => soloDigitos(c.numDoc) === EMPRESA.ruc || NOMBRE_INTERNO.test(c.razonSocial ?? "")).map((c) => c.id));
}

/** true si la NP / comprobante es a la propia empresa (traslado interno entre sedes). */
export function esVentaInterna(d: { cliente?: string; clienteDoc?: string; clienteId?: string }, internos: Set<string>): boolean {
  return (!!d.clienteId && internos.has(d.clienteId)) || soloDigitos(d.clienteDoc).includes(EMPRESA.ruc) || NOMBRE_INTERNO.test(d.cliente ?? "");
}

/** Cobros que son traslados internos: los de una NP o comprobante a la propia empresa. */
export function esCobroInterno(c: CobroVenta, notas: NotaPedido[], comprobantes: ComprobanteVenta[], internos: Set<string>): boolean {
  const doc = c.npId ? notas.find((n) => n.id === c.npId) : comprobantes.find((x) => x.id === c.comprobanteId);
  return doc ? esVentaInterna(doc, internos) : NOMBRE_INTERNO.test(c.cliente ?? "");
}
