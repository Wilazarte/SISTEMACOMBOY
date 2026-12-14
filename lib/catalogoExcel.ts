// Catálogo › Importar Excel (Secocha, Williams 2026-12-14): plantilla y lectura de las filas.
// Cada fila crea el producto en el catálogo (con la ficha de Secocha: precios, factura, motivo) si no existe,
// y su cantidad entra al almacén de la sede. Aquí solo se lee y valida; no se escribe nada.

import { UNIDADES } from "./empresa";
import { normalizarNombre, validarAltaSede, type AltaSede } from "./productos-modelos";

export const CABECERA_PLANTILLA = [
  "Nombre *",
  "Unidad *",
  "Marca",
  "Categoría",
  "Descripción",
  "Cantidad *",
  "Precio compra con IGV *",
  "Precio venta con IGV *",
  "N° factura compra *",
  "RUC proveedor",
  "Proveedor",
  "Motivo *",
  "Fecha (AAAA-MM-DD)",
] as const;

/** Filas de ejemplo de la plantilla (se pueden borrar o reemplazar). */
export const EJEMPLOS_PLANTILLA: (string | number)[][] = [
  ["Temple Blanco Pato 25KG", "BOLSA", "Pato", "", "Saco de 25 kg", 10, 48.5, 60, "F001-00012345", "20123456789", "Distribuidora Ejemplo SAC", "Stock inicial del almacén de Secocha", ""],
  ["Disco de corte 4 1/2 pulg", "UND", "Bosch", "", "", 25, 6.8, 9.5, "F001-00012345", "20123456789", "Distribuidora Ejemplo SAC", "Stock inicial del almacén de Secocha", ""],
  ["Aceite hidráulico ISO 68", "GLN", "Repsol", "", "", 4, 95, 120, "F002-00000456", "", "", "Reposición para venta", ""],
];

export const INSTRUCCIONES_PLANTILLA = [
  "IMPORTAR CATÁLOGO DE PRODUCTOS AL ALMACÉN DE SECOCHA",
  "",
  "1. Llene una fila por producto en la hoja Catalogo. Borre las filas de ejemplo antes de importar.",
  "2. Las columnas con * son obligatorias (las que no se llenen se pueden completar en la pantalla de importación: fecha, factura y motivo).",
  "3. Nombre: nombre oficial del producto. Si ya existe en el catálogo, NO se crea otro: solo se suma la cantidad al almacén.",
  "4. Unidad: una de " + UNIDADES.join(", ") + ". Si el producto ya existe, se usa la unidad del catálogo.",
  "5. Cantidad: lo que entra al almacén de Secocha. Con 0, el producto solo se crea en el catálogo.",
  "6. Precios en soles, con IGV, como en la factura. El costo del almacén se guarda sin IGV.",
  "7. Fecha de creación: AAAA-MM-DD (vacía = la de la pantalla de importación). No puede ser futura.",
  "8. El mismo archivo no se puede importar dos veces (duplicaría el stock): cambie el nombre solo si es otro ingreso.",
];

export interface FilaCatalogo {
  fila: number;
  nombre: string;
  unidad: string;
  marca: string;
  categoria: string;
  descripcion: string;
  cantidad: number;
  alta: AltaSede;
}

export interface LecturaCatalogo {
  validos: FilaCatalogo[];
  errores: { fila: number; nombre: string; error: string }[];
}

/** Valores por defecto de la pantalla: completan las celdas vacías. */
export interface DefectosCatalogo {
  fecha: string;
  factura: string;
  motivo: string;
}

const sinTildes = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");
const claveCab = (s: string) => sinTildes(String(s)).toLowerCase().replace(/[^a-z0-9]/g, "");

/** Cabecera del Excel -> campo (acepta variantes: "Precio de compra", "P. compra", "Factura"…). */
const CAMPOS: [campo: keyof Celdas, claves: string[]][] = [
  ["nombre", ["nombre", "producto", "descripcionproducto", "nombreproducto"]],
  ["unidad", ["unidad", "und", "um", "unidadmedida"]],
  ["marca", ["marca"]],
  ["categoria", ["categoria"]],
  ["descripcion", ["descripcion", "detalle"]],
  ["cantidad", ["cantidad", "ctd", "cant", "stock"]],
  ["precioCompra", ["preciocompraconigv", "preciocompra", "preciodecompra", "pcompra", "costo", "costoconigv"]],
  ["precioVenta", ["precioventaconigv", "precioventa", "preciodeventa", "pventa"]],
  ["factura", ["nfacturacompra", "facturacompra", "factura", "nfactura", "nrofactura"]],
  ["proveedorRuc", ["rucproveedor", "ruc"]],
  ["proveedor", ["proveedor", "razonsocial"]],
  ["motivo", ["motivo", "motivodecreacion"]],
  ["fecha", ["fechaaaaammdd", "fecha", "fechadecreacion"]],
];

type Celdas = Record<"nombre" | "unidad" | "marca" | "categoria" | "descripcion" | "cantidad" | "precioCompra" | "precioVenta" | "factura" | "proveedorRuc" | "proveedor" | "motivo" | "fecha", unknown>;

const texto = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
const numero = (v: unknown): number => {
  if (typeof v === "number") return v;
  const t = texto(v).replace(/s\/|\$|\s/gi, "");
  if (!t) return NaN;
  // 1.234,50 -> 1234.50 ; 1,234.50 -> 1234.50 ; 12,5 -> 12.5
  const norm = /,\d{1,2}$/.test(t) ? t.replace(/\./g, "").replace(",", ".") : t.replace(/,/g, "");
  return Number(norm);
};
/** Fecha de Excel (número de serie, Date o texto AAAA-MM-DD / DD/MM/AAAA) -> AAAA-MM-DD. */
const fechaISO = (v: unknown): string => {
  if (typeof v === "number" && v > 20000) return new Date(Math.round((v - 25569) * 86400000)).toISOString().slice(0, 10);
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  const t = texto(v);
  const dmy = t.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
  return t.slice(0, 10);
};

/** Lee las filas de la hoja (sheet_to_json) y valida cada una. Las vacías se saltan; las repetidas en el archivo son error. */
export function leerFilasCatalogo(filas: Record<string, unknown>[], defectos: DefectosCatalogo, hoyISO: string): LecturaCatalogo {
  const validos: FilaCatalogo[] = [];
  const errores: LecturaCatalogo["errores"] = [];
  const vistos = new Map<string, number>();
  filas.forEach((raw, i) => {
    const fila = i + 2; // fila 1 = cabecera
    const c = {} as Celdas;
    for (const [col, valor] of Object.entries(raw)) {
      const k = claveCab(col);
      const campo = CAMPOS.find(([, claves]) => claves.includes(k))?.[0];
      if (campo && (c[campo] === undefined || texto(c[campo]) === "")) c[campo] = valor;
    }
    const nombre = texto(c.nombre);
    if (!nombre && Object.values(raw).every((v) => texto(v) === "")) return;
    const error = (e: string) => errores.push({ fila, nombre: nombre || "(sin nombre)", error: e });
    if (!nombre) return error("Falta el nombre del producto.");
    const norm = normalizarNombre(nombre);
    const repetida = vistos.get(norm);
    if (repetida) return error(`Repetido: ya está en la fila ${repetida} del archivo.`);
    vistos.set(norm, fila);

    const unidad = sinTildes(texto(c.unidad)).toUpperCase() || "UND";
    if (!UNIDADES.includes(unidad)) return error(`Unidad "${texto(c.unidad)}" no válida. Use: ${UNIDADES.join(", ")}.`);
    const cantidad = texto(c.cantidad) === "" ? 0 : numero(c.cantidad);
    if (!Number.isFinite(cantidad) || cantidad < 0) return error("La cantidad debe ser un número igual o mayor a 0.");
    const precioCompra = numero(c.precioCompra);
    const precioVenta = numero(c.precioVenta);
    if (!Number.isFinite(precioCompra)) return error("Falta el precio de compra (con IGV).");
    if (!Number.isFinite(precioVenta)) return error("Falta el precio de venta (con IGV).");

    const alta: AltaSede = {
      fecha: texto(c.fecha) ? fechaISO(c.fecha) : defectos.fecha,
      moneda: "PEN",
      precioCompra: Math.round(precioCompra * 10000) / 10000,
      precioVenta: Math.round(precioVenta * 10000) / 10000,
      factura: texto(c.factura) || defectos.factura.trim(),
      motivo: texto(c.motivo) || defectos.motivo.trim(),
      proveedorRuc: texto(c.proveedorRuc).replace(/\D/g, ""),
      proveedor: texto(c.proveedor),
    };
    const e = validarAltaSede(alta, hoyISO);
    if (e) return error(e);
    validos.push({ fila, nombre, unidad, marca: texto(c.marca), categoria: texto(c.categoria), descripcion: texto(c.descripcion), cantidad, alta });
  });
  return { validos, errores };
}
