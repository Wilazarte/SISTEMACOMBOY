// =====================================================================
// Sucursal en pantalla (Secocha, Abancay, …). Sin dependencias para que lo usen storage, sedes y pdf sin ciclos.
// El código de la sede decide la serie de comprobantes (Secocha 05, Abancay 08; Arequipa 06) y el texto de los documentos.
// =====================================================================

export interface SucursalActual {
  codigo: string;
  nombre: string;
}

/** Serie de Nubefact que emite cada sucursal (la última cifra de F0x5 / B0x5 …). */
const SUFIJO_SERIE: Record<string, string> = { SEC: "05", ABA: "08" };

let actual: SucursalActual = { codigo: "SEC", nombre: "Secocha" };

export const fijarSucursalActual = (s: SucursalActual): void => {
  actual = s;
};
export const getSucursalActual = (): SucursalActual => actual;
/** Sufijo de serie de la sucursal en pantalla: "05" Secocha, "08" Abancay. Sede desconocida: "05". */
export const sufijoSerieSucursal = (): string => SUFIJO_SERIE[actual.codigo.toUpperCase()] ?? "05";
