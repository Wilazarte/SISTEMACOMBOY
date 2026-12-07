"use client";

import { SolicitudesPago } from "@/components/finanzas/SolicitudesPago";

/** Logística › Estado de pago de mis OC: la misma lista que ve Finanzas, solo consulta. */
export default function Page() {
  return <SolicitudesPago modo="logistica" />;
}
