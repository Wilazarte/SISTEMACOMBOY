// Datos de la empresa para cabeceras de PDF. Edítalos con los datos reales.
export const EMPRESA = {
  /** Titular legal: facturas, pagos a nombre de, declaraciones juradas. */
  razonSocial: "INVERSIONES GLOBAL COMPANY ROUSVID S.A.C.",
  nombreComercial: "Inversiones Global Company Rousvid SAC",
  ruc: "20613238566", //
  direccion: "El Nazareno Mz. A Lt. 25 - Paucarpata, Arequipa - Perú", // <-- reemplazar
  telefono: "+51 942304539", // <-- reemplazar
  email: "informatica@comboyvid.com", // <-- reemplazar
  /** Cuentas para pagos (Nota de Pedido y comprobantes): Interbank Negocios de la CAJA GENERAL (las mismas de lib/cajas.ts). */
  cuentas: [
    { banco: "Interbank", moneda: "Soles", numero: "3003008986156", cci: "00330000300898615618" },
    { banco: "Interbank", moneda: "Dólares", numero: "3003008986163", cci: "00330000300898616314" },
  ],
  /** Cuentas de Secocha (Williams 2026-12-17): se imprimen en NP, cotizaciones y comprobantes de la sede Secocha. */
  cuentasSecocha: [
    { banco: "BCP", moneda: "Soles", numero: "2507082839077", cci: "00225000708283907796" },
    { banco: "BCP", moneda: "Dólares", numero: "2507109534135", cci: "00225000710953413591" },
  ],
  /** Yape de Secocha (se imprime junto a las cuentas de Secocha). */
  yapeSecocha: "983018576",
  /** Logo opcional en base64 (data:image/png;base64,...). Si queda vacío se dibuja un isotipo. */
  logoDataUrl: "",
};

export const SEDES = ["Adm Aqp", "Taller Principal Aqp", "Sucursal Secocha", "Area Comercial", "Gerencia", "Oficina Lima"];
/** Sedes de los requerimientos (Williams 2026-11-22): sin Oficina Lima; iguales en Arequipa y Secocha. */
export const SEDES_REQ = SEDES.filter((s) => !/lima/i.test(s));

/** Almacenes físicos: Taller Principal (Arequipa), Sucursal Secocha y Sucursal Abancay (ingreso de compras, equipos terminados de Producción, despacho). */
export const ALMACENES = ["Taller Principal Aqp", "Sucursal Secocha", "Sucursal Abancay"];
export const ALMACEN_DEFECTO = "Taller Principal Aqp";
/** Ubicaciones donde puede haber stock: los tres almacenes (los nombres viejos se leen con sedeNormalizada). */
export const SEDES_STOCK = ALMACENES;

export const UNIDADES = ["UND", "PZA", "KG", "M", "M2", "M3", "GLN", "LT", "CAJA", "PAR", "JGO", "ROLLO", "BOLSA"];

/** Sede por defecto del stock de repuestos (importación de saldos del almacén). */
export const SEDE_REPUESTOS = "Taller Principal Aqp";
