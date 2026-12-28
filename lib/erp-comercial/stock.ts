// Stock REAL de Almacén (tabla Supabase public.almacen), SOLO LECTURA, para la IA de WhatsApp.
// Requiere SUPABASE_SERVICE_ROLE_KEY en Vercel (solo servidor, nunca con NEXT_PUBLIC_).
// Si no se puede leer o no hay coincidencias, devuelve error y la IA no afirma stock.

export interface FilaStock {
  tipo: "stock" | "equipo_terminado";
  sede: string;
  nombre: string;
  unidad?: string;
  cantidad: number;
}

export type ResultadoStock =
  | { ok: true; filas: FilaStock[]; totalPorSede: Record<string, number> }
  | { ok: false; motivo: string };

const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Busca en Almacén stock de insumos/repuestos y equipos terminados DISPONIBLES que contengan el termino. */
export async function consultarStockAlmacen(termino: string): Promise<ResultadoStock> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return { ok: false, motivo: "Sin acceso de lectura al Almacén" };
  const t = norm(termino.trim());
  if (t.length < 3) return { ok: false, motivo: "Término demasiado corto" };

  const res = await fetch(`${url}/rest/v1/almacen?select=tipo,data&tipo=in.(stock,EQUIPO_TERMINADO)&limit=5000`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
    cache: "no-store",
  });
  if (!res.ok) return { ok: false, motivo: `Almacén no respondió (${res.status})` };
  const rows: { tipo: string; data: Record<string, unknown> }[] = await res.json();

  const filas: FilaStock[] = [];
  for (const r of rows) {
    const d = r.data ?? {};
    const texto = norm(JSON.stringify(d));
    if (!texto.includes(t)) continue;
    if (r.tipo === "stock") {
      const cantidad = Number(d.cantidad ?? 0);
      const sede = String(d.sede ?? "");
      if (!sede || !Number.isFinite(cantidad)) continue;
      filas.push({ tipo: "stock", sede, nombre: String(d.nombre ?? ""), unidad: String(d.unidad ?? ""), cantidad });
    } else if (r.tipo === "EQUIPO_TERMINADO") {
      if (String(d.estado ?? "") !== "DISPONIBLE") continue;
      const sede = String(d.ubicacion_sede || d.sede || "");
      if (!sede) continue;
      filas.push({ tipo: "equipo_terminado", sede, nombre: String(d.tipo ?? d.codigo ?? ""), cantidad: 1 });
    }
  }
  if (!filas.length) return { ok: false, motivo: "No encontrado en el Almacén" };

  const totalPorSede: Record<string, number> = {};
  for (const f of filas) totalPorSede[f.sede] = (totalPorSede[f.sede] ?? 0) + f.cantidad;
  return { ok: true, filas: filas.slice(0, 20), totalPorSede };
}
