"use client";

import { CuentasPorCobrar } from "@/app/(dashboard)/dashboard/ventas/cobrar";
import { useCargaCondiciones } from "@/app/(dashboard)/dashboard/ventas/comun";

/** Tesorería · Cuentas por cobrar (Williams 2026-12-30): la misma pantalla de Comercial, sin abrir el resto de Ventas. */
export default function Page() {
  useCargaCondiciones();
  return <CuentasPorCobrar />;
}
