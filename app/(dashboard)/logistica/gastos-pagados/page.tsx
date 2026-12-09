"use client";

import { FormGasto } from "@/components/compras/FormGasto";
import { Card, CardHeader } from "@/components/ui";
import { KEYS, useRol, useStore } from "@/lib/storage";
import type { Cotizacion, Proveedor, StockItem } from "@/lib/types";

/**
 * Logística · Registrar gastos pagados (Williams 2026-12-07).
 * Mismo registro de gastos de Finanzas (compras tipo factura), con el pago ya marcado, sin requerimiento previo.
 * La cotización de origen es opcional (Williams 2026-12-09): si se elige, copia proveedor, RUC y N° de cotización.
 */
export default function GastosPagadosLogisticaPage() {
  const [rol] = useRol();
  const proveedores = useStore<Proveedor[]>(KEYS.PROVEEDORES, []);
  const stock = useStore<StockItem[]>(KEYS.STOCK, []);
  const cotizaciones = useStore<Cotizacion[]>(KEYS.COTIZACIONES, []);
  // Solo cotizaciones que aún no tienen OC: la que ya la tiene se paga por su OC
  const origenes = cotizaciones.filter((c) => c.estado === "REGISTRADA");

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader title="Registrar gastos pagados" subtitle="Sin requerimiento previo. La cotización de origen es opcional. Queda en Registro de gastos de Finanzas, marcado como pagado." />
      </Card>
      <FormGasto rol={rol} proveedores={proveedores} stock={stock} cotizacionesOrigen={origenes} pagadoPorDefecto />
    </div>
  );
}
