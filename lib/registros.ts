"use client";

// =====================================================================
// Registros por módulo (fichas "en preparación" programadas, Williams 2026-12-07).
// Tabla public.registros_modulo (SQL 20270118): la base pone quién creó / cambió cada registro y su historial;
// cada módulo ve solo lo suyo (RLS). Nunca se borra: se anula.
// =====================================================================

import { useCallback, useEffect, useState } from "react";
import { createClient } from "./supabase/client";

export type ModuloRegistro = "COMERCIAL" | "LOGISTICA" | "PRODUCCION" | "FINANZAS";

export interface Registro {
  id: string;
  modulo: ModuloRegistro;
  tipo: string;
  data: Record<string, unknown>;
  estado: string;
  creado_por_nombre: string | null;
  creado_en: string;
  actualizado_por_nombre: string | null;
  actualizado_en: string | null;
  historial: { fecha: string; accion: string; persona: string }[];
}

const FALTA_SQL = "Esta pantalla aún no está activa: falta correr en Supabase los SQL 20270115_puente_modulos.sql y 20270118_registros_modulo.sql.";
const sinTabla = (code?: string) => code === "42P01" || code === "PGRST205" || code === "42883" || code === "PGRST202";
const mensaje = (e: { code?: string; message: string }) => (sinTabla(e.code) ? FALTA_SQL : e.message);

export function useRegistros(modulo: ModuloRegistro, tipo: string) {
  const [registros, setRegistros] = useState<Registro[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const recargar = useCallback(async () => {
    const { data, error: e } = await createClient()
      .from("registros_modulo")
      .select("*")
      .eq("modulo", modulo)
      .eq("tipo", tipo)
      .order("creado_en", { ascending: false })
      .limit(1000);
    if (e) setError(mensaje(e));
    else {
      setError(null);
      setRegistros((data ?? []) as Registro[]);
    }
    setCargando(false);
  }, [modulo, tipo]);

  useEffect(() => {
    void recargar();
    const sb = createClient();
    const canal = sb
      .channel(`erp-registros-${modulo}-${tipo}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "registros_modulo", filter: `tipo=eq.${tipo}` }, () => void recargar())
      .subscribe();
    return () => {
      void sb.removeChannel(canal);
    };
  }, [modulo, tipo, recargar]);

  return { registros, cargando, error, recargar: () => void recargar() };
}

export async function crearRegistro(modulo: ModuloRegistro, tipo: string, data: Record<string, unknown>, estado = "ACTIVO"): Promise<void> {
  const { error } = await createClient().from("registros_modulo").insert({ modulo, tipo, data, estado });
  if (error) throw new Error(mensaje(error));
}

export async function actualizarRegistro(id: string, cambios: { data?: Record<string, unknown>; estado?: string }): Promise<void> {
  const { error } = await createClient().from("registros_modulo").update(cambios).eq("id", id);
  if (error) throw new Error(mensaje(error));
}

/** Lee registros de otro tipo del mismo módulo (p. ej. Real vs presupuesto lee "presupuesto-area"). */
export async function leerRegistros(modulo: ModuloRegistro, tipo: string): Promise<Registro[]> {
  const { data, error } = await createClient().from("registros_modulo").select("*").eq("modulo", modulo).eq("tipo", tipo).limit(2000);
  if (error) throw new Error(mensaje(error));
  return (data ?? []) as Registro[];
}
