// Áreas del ERP para el puente, los avisos y las solicitudes del chat (Williams 2026-12-30). Los códigos son los de la
// base (SQL 20270310, funciones mi_area / mis_areas / nombre_area). FINANZAS es Tesorería: se conserva el código.

export type AreaERP = "COMERCIAL" | "LOGISTICA" | "ALMACEN" | "PRODUCCION" | "FINANZAS" | "CONTABILIDAD" | "PLANILLA" | "GERENCIA";

export const AREAS_ERP: AreaERP[] = ["COMERCIAL", "LOGISTICA", "ALMACEN", "PRODUCCION", "FINANZAS", "CONTABILIDAD", "PLANILLA", "GERENCIA"];

const NOMBRE: Record<string, string> = {
  COMERCIAL: "Comercial",
  VENTAS: "Comercial",
  LOGISTICA: "Logística",
  ALMACEN: "Almacén",
  PRODUCCION: "Producción",
  FINANZAS: "Tesorería",
  TESORERIA: "Tesorería",
  CONTABILIDAD: "Contabilidad",
  PLANILLA: "Planilla",
  GERENCIA: "Gerencia",
  SOPORTE: "Soporte",
  CREADOR: "Soporte",
  SUCURSAL: "Secocha",
  SECOCHA: "Secocha",
  ABANCAY: "Abancay",
  DOCUMENTOS: "Gestión documentaria",
};

/** Nombre visible de un área o módulo guardado en la base (también roles y códigos antiguos). */
export const nombreArea = (codigo?: string | null): string => (codigo ? (NOMBRE[codigo.toUpperCase()] ?? codigo) : "");

/** Módulo de antes al que pertenecía el área: así se reparten los envíos y solicitudes anteriores al SQL 20270310. */
const MODULO_ANTERIOR: Partial<Record<string, string>> = { ALMACEN: "LOGISTICA", CONTABILIDAD: "FINANZAS", PLANILLA: "FINANZAS" };

/** ¿Este destino (u origen) es de alguna de mis áreas? `nueva` = columna area_nueva. */
export const esDeMisAreas = (area: string | null | undefined, nueva: boolean | null | undefined, areas: string[]): boolean =>
  !!area && (nueva ? areas : areas.map((a) => MODULO_ANTERIOR[a] ?? a)).includes(area);

/** Módulo de Soporte › Accesos → área. */
export const AREA_DE_ACCESO: Record<string, AreaERP> = {
  ventas: "COMERCIAL",
  logistica: "LOGISTICA",
  almacen: "ALMACEN",
  produccion: "PRODUCCION",
  finanzas: "FINANZAS",
  contabilidad: "CONTABILIDAD",
  planilla: "PLANILLA",
  gerencia: "GERENCIA",
};
