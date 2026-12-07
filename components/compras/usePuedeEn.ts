"use client";

import { useEffect, useState } from "react";
import { getSesion } from "@/lib/auth";
import { nivelDeRuta } from "@/lib/inicioModulos";
import { puede as puedeRol } from "@/lib/storage";
import type { Rol } from "@/lib/types";

/**
 * Permiso dentro de Compras (Williams 2026-12-07). Por submódulo de Soporte › Accesos:
 * "lectura" bloquea el control; "edicion" configurada lo desbloquea; sin configurar manda el rol como antes.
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
  return (permiso: string) => (nivel === "lectura" ? false : puedeRol(rol, permiso) || (configurado && nivel === "edicion"));
}
