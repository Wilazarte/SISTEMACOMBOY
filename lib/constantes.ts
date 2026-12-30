/**
 * Almacenes: Taller Principal Aqp, Sucursal Secocha y Sucursal Abancay. Nombres viejos que aún pueden estar
 * guardados en stock, equipos u OP -> su almacén real (ver scripts/unificar-inventario.mjs).
 */
export const SEDE_MAP: Record<string, string> = {
  "Almacen Aqp": "Taller Principal Aqp",
  "Adm Aqp": "Taller Principal Aqp",
  "Planta Arequipa": "Taller Principal Aqp",
  "Suc Secocha": "Sucursal Secocha",
  "Suc Abancay": "Sucursal Abancay",
};

export const sedeNormalizada = (sede: string): string => SEDE_MAP[sede.trim()] ?? sede.trim();

/** "  Bateria 500  u1r " -> "bateria 500 u1r" (para detectar el mismo producto escrito distinto). */
export const productoNormalizado = (nombre: string): string => nombre.trim().replace(/\s+/g, " ").toLowerCase();
