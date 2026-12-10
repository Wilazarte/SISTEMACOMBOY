"use client";

import { useCallback, useEffect, useState } from "react";
import { listarConceptosPendientes, type Concepto } from "@/lib/conceptos";
import { createClient } from "@/lib/supabase/client";

/** Bonos y viáticos PENDIENTES de todos los periodos, al día (un cambio en otra PC aparece al instante). */
export function useConceptosPendientes() {
  const [lista, setLista] = useState<Concepto[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);

  const recargar = useCallback(async () => {
    try {
      setLista(await listarConceptosPendientes());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo leer los bonos y viáticos.");
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    const sb = createClient();
    const canal = sb
      .channel(`conceptos-planilla-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "planilla_conceptos" }, () => void recargar())
      .subscribe((estado) => {
        if (estado === "SUBSCRIBED") void recargar();
      });
    void recargar();
    return () => {
      void sb.removeChannel(canal);
    };
  }, [recargar]);

  return { lista, error, cargando, recargar };
}
