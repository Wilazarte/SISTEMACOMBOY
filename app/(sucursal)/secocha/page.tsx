"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { getSesion, inicioDe } from "@/lib/auth";
import { esSoporteReal } from "@/lib/permisosPlanta";
import { elegirSedeErp } from "@/lib/sedes";

/**
 * /secocha: la pantalla antigua de Secocha se quitó (Williams 2026-12-01). Secocha usa el ERP completo
 * en modo Secocha; esta ruta solo reenvía al INICIO de quien entra. Sin sesión, el middleware lleva al login.
 */
export default function SecochaRedirect() {
  const router = useRouter();
  useEffect(() => {
    const sesion = getSesion();
    if (!sesion) {
      router.replace("/secocha/login");
      return;
    }
    // SOPORTE (2026-12-08): desde su INICIO abre el ERP en modo Secocha (la misma sede que su selector del encabezado)
    if (esSoporteReal(sesion)) {
      void elegirSedeErp("sucursal").then(() => router.replace("/dashboard"));
      return;
    }
    router.replace(inicioDe(sesion));
  }, [router]);
  return null;
}
