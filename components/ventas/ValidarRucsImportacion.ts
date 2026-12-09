// Validación en lote de RUC para la importación de clientes: consulta SUNAT (Decolecta) uno por uno,
// con pausa entre llamadas y tope por clic para no gastar de más. Lo que falla queda con su motivo.
import { validarRuc } from "@/lib/ruc";

/** Tope de consultas por clic. Con más RUC pendientes se vuelve a pulsar. */
export const MAX_RUC_POR_CLIC = 100;
const PAUSA_MS = 300;

export interface ResultadoValidacionRuc {
  consultados: number;
  validados: number;
  /** Sin respuesta de SUNAT o la consulta falló, con el motivo. */
  fallidos: { documento: string; motivo: string }[];
  /** SUNAT respondió, pero el RUC no está ACTIVO / HABIDO: el sistema lo importa con aviso (regla vigente). */
  noActivos: number;
  pendientes: number;
}

export async function validarRucsEnLote(documentos: string[], alAvanzar?: (hechos: number, total: number) => void): Promise<ResultadoValidacionRuc> {
  const unicos = Array.from(new Set(documentos));
  const lote = unicos.slice(0, MAX_RUC_POR_CLIC);
  const fallidos: { documento: string; motivo: string }[] = [];
  let validados = 0;
  let noActivos = 0;
  for (const [i, doc] of lote.entries()) {
    try {
      const r = await validarRuc(doc);
      if (r.validado) validados++;
      else noActivos++;
    } catch (e) {
      fallidos.push({ documento: doc, motivo: e instanceof Error ? e.message : "no se pudo consultar SUNAT" });
    }
    alAvanzar?.(i + 1, lote.length);
    if (i < lote.length - 1) await new Promise((res) => setTimeout(res, PAUSA_MS));
  }
  return { consultados: lote.length, validados, fallidos, noActivos, pendientes: unicos.length - lote.length };
}
