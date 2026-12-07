"use client";

import { Suspense } from "react";
import { PuenteModulos } from "@/components/puente/PuenteModulos";

/** Puente entre módulos: solicitudes, órdenes y avisos con límites (SQL 20270115). */
export default function Page() {
  return (
    <Suspense fallback={null}>
      <PuenteModulos />
    </Suspense>
  );
}
