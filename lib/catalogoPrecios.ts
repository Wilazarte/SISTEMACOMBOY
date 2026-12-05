import { IGV, r2 } from "@/lib/storage";
import { normalizarNombre } from "@/lib/productos-modelos";
import type { Compra, OrdenCompra } from "@/lib/types";

/**
 * Precio de compra de un producto del catálogo, SIN IGV (Williams 2026-12-02): se toma de las compras registradas
 * (compras directas / facturas y órdenes de compra, sin cotizaciones). Gana el registro más reciente.
 * Criterio igual a pc_precio_compra (supabase/migrations/20270107_costo_precio_compra.sql):
 * si el documento tiene precios con IGV y lleva IGV, se divide entre 1.18; si no, el precio ya es sin IGV.
 */
export interface PrecioCompra {
  precioSinIgv: number;
  fecha: string;
  documento: string;
  origen: "COMPRA" | "OC";
}

/** Clave del mapa: por producto normalizado (nombre). */
export const claveNombreCompra = (nombre: string): string => `n:${normalizarNombre(nombre)}`;
/** Clave del mapa: por id del catálogo (OC con productoId). */
export const claveIdCompra = (productoId: string): string => `id:${productoId}`;

const sinIgv = (precio: number, conIgv: boolean): number => (conIgv ? r2(precio / (1 + IGV)) : r2(precio));

export function ultimosPreciosCompra(compras: Compra[], ordenes: OrdenCompra[]): Map<string, PrecioCompra> {
  const out = new Map<string, PrecioCompra>();
  const registrar = (claves: string[], p: PrecioCompra) => {
    claves.forEach((k) => {
      const prev = out.get(k);
      if (!prev || p.fecha > prev.fecha) out.set(k, p);
    });
  };
  for (const c of compras) {
    // Boletas: siempre con IGV. Facturas y demás antiguas: sin IGV, salvo que tengan preciosConIgv y IGV.
    const afecto = c.tipoComprobante === "BOLETA" || (c.igv ?? 0) > 0;
    const conIgv = afecto && (c.tipoComprobante === "BOLETA" || !!c.preciosConIgv);
    for (const i of c.items ?? []) {
      const precio = Number(i.precioUnit) || 0;
      if (precio <= 0 || !i.nombre?.trim()) continue;
      registrar([claveNombreCompra(i.nombre)], { precioSinIgv: sinIgv(precio, conIgv), fecha: c.fecha, documento: c.numero, origen: "COMPRA" });
    }
  }
  for (const o of ordenes) {
    if (o.compraId) continue; // la OC de una compra con stock repite la compra
    const conIgv = (o.igv ?? 0) > 0 && !!o.preciosConIgv;
    for (const i of o.items ?? []) {
      const precio = Number(i.precioUnit) || 0;
      if (precio <= 0 || !i.nombre?.trim()) continue;
      const claves = [claveNombreCompra(i.nombre)];
      if (i.productoId) claves.push(claveIdCompra(i.productoId));
      registrar(claves, { precioSinIgv: sinIgv(precio, conIgv), fecha: o.fecha, documento: o.numero, origen: "OC" });
    }
  }
  return out;
}

/** Último precio sin IGV de un producto del catálogo (por id, o por nombre si no hay id). */
export function precioCompraDe(mapa: Map<string, PrecioCompra>, producto: { id: string; nombre_normalizado: string }): PrecioCompra | undefined {
  const porId = mapa.get(claveIdCompra(producto.id));
  const porNombre = mapa.get(claveNombreCompra(producto.nombre_normalizado));
  if (porId && porNombre) return porId.fecha >= porNombre.fecha ? porId : porNombre;
  return porId ?? porNombre;
}
