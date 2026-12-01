"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { getSesion, inicioDe } from "@/lib/auth";

/**
 * /secocha: la pantalla antigua de Secocha se quitó (Williams 2026-12-01). Secocha usa el ERP completo
 * en modo Secocha; esta ruta solo reenvía al INICIO de quien entra. Sin sesión, el middleware lleva al login.
 */
export default function SecochaRedirect() {
  const router = useRouter();
  useEffect(() => {
    const sesion = getSesion();
    router.replace(sesion ? inicioDe(sesion) : "/secocha/login");
  }, [router]);
  return null;
}
