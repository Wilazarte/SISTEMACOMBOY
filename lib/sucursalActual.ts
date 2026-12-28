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

/** Dirección del establecimiento de la sede (la que registró Nubefact). Sin entrada = dirección de Arequipa. */
const DIRECCION_SUCURSAL: Record<string, string> = {
  ABA: "Av. Panamericana s/n (a una cuadra de Marvisur), Abancay, Apurímac",
};
export const direccionSucursal = (): string | null => DIRECCION_SUCURSAL[actual.codigo.toUpperCase()] ?? null;
/** Sufijo de serie de la sucursal en pantalla: "05" Secocha, "08" Abancay. Sede desconocida: "05". */
export const sufijoSerieSucursal = (): string => SUFIJO_SERIE[actual.codigo.toUpperCase()] ?? "05";
