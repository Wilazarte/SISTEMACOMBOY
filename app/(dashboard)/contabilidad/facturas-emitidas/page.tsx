"use client";

import { Comprobantes } from "@/app/(dashboard)/dashboard/ventas/comprobantes";
import { useCargaCondiciones } from "@/app/(dashboard)/dashboard/ventas/comun";

/** Contabilidad · Registro de Ventas (solo consulta): los comprobantes los emite y anula Comercial. */
export default function Page() {
  useCargaCondiciones();
  return <Comprobantes soloConsulta onListo={() => undefined} />;
}
