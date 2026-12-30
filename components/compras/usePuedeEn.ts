"use client";

import { useEffect, useState } from "react";
import { getSesion } from "@/lib/auth";
import { nivelDeRuta } from "@/lib/inicioModulos";
import { puede as puedeRol } from "@/lib/storage";
import { rolesDe, type Sesion } from "@/lib/permisos";
import { perfilPlanta } from "@/lib/permisosPlanta";
import type { Rol } from "@/lib/types";

/**
 * Flujo de compras que hace Logística (Williams 2026-12-30): aceptar REQ, pedir cotización, registrar cotización,
 * emitir la OC (= solicitud de pago a Finanzas). El rol "logistica" no tiene permisos en la matriz de negocio
 * (cae en CONTADOR), así que sin esta lista los botones quedaban deshabilitados aunque Soporte le diera Edición.
 */
const PERMISOS_LOGISTICA = ["req.crear", "req.revisar", "compra.crear", "coti.crear", "oc.crear", "fac.crear"];

/**
 * Permiso dentro de Compras (Williams 2026-12-07). Por submódulo de Soporte › Accesos:
 * "lectura" bloquea el control; "edicion" configurada lo desbloquea; sin configurar manda el rol como antes.
 * Logística (principal o adicional, no solo lectura) puede hacer el flujo de compras, salvo que Soporte lo ponga en lectura.
 */
export function usePuedeEn(rol: Rol): (permiso: string) => boolean {
  const [query, setQuery] = useState("");
  // Tras cada render compara la URL: el cambio de pestaña (?tab=) vuelve a evaluar el nivel
  useEffect(() => {
    const ahora = window.location.search;
    if (ahora !== query) setQuery(ahora);
  });
  const sesion = getSesion();
  const nivel = nivelDeRuta(sesion, "/dashboard/compras", query);
  const configurado = !!sesion?.permisosSubmodulos && Object.keys(sesion.permisosSubmodulos).length > 0;
  const esLogistica = !!sesion && !sesion.soloLectura && rolesDe(sesion).includes("logistica");
  // Módulo adicional de Finanzas (Tesorería): puede pagar la OC aunque su módulo principal sea Logística (Williams 2026-12-30)
  const esFinanzasAdicional = !!sesion && !sesion.soloLectura && rolesDe(sesion).some((r) => r === "tesoreria" || r === "finanzas");
  return (permiso: string) => {
    if (nivel === "lectura") return false;
    if (permiso === "fac.pagar" && esFinanzasAdicional && nivel !== "ninguno") return true;
    if (puedeRol(rol, permiso) || (configurado && nivel === "edicion")) return true;
    return esLogistica && nivel !== "ninguno" && PERMISOS_LOGISTICA.includes(permiso);
  };
}

/** ¿Puede abrir la bancarización (pagar) una OC? Logística principal no paga, salvo que tenga Finanzas como módulo adicional. */
export function puedePagarOC(sesion: Sesion | null): boolean {
  if (!sesion) return false;
  if (perfilPlanta(sesion) !== "logistica") return true;
  return rolesDe(sesion).some((r) => r === "tesoreria" || r === "finanzas");
}
