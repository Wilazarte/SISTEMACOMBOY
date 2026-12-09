// =====================================================================
// Excel de clientes (Comercial · Base de clientes, Secocha): bajar la plantilla e IMPORTAR una base externa.
// Lógica pura: convierte cada fila del Excel en un cliente validado y avisa del error por número de fila.
// El guardado lo hace guardarImportacionClientes() en lib/ventas.ts. Nunca borra nada:
// - documento nuevo  -> se crea
// - documento ya registrado -> no se cambia lo que ya tiene; solo se completan los campos vacíos
// - documento repetido en el mismo archivo -> la segunda fila se rechaza
// =====================================================================

import type { Cliente, TipoDocCliente } from "./types";
import { validarDocumentoPersona, type TipoDocumento } from "./dni";
import { rucSunat } from "./ruc";

/** Encabezados de la plantilla y de la hoja "Clientes". */
export const COLUMNAS_CLIENTES = {
  tipo: "Tipo Doc",
  numero: "Numero",
  razon: "Razon Social",
  nombreComercial: "Nombre Comercial",
  labor: "Labor Minera",
  clasificacion: "Clasificacion",
  direccion: "Direccion",
  telefono: "Telefono",
  email: "Email",
  contacto: "Contacto",
  linea: "Linea Credito",
} as const;

export const CABECERA_CLIENTES: string[] = Object.values(COLUMNAS_CLIENTES);

/** Fila de ejemplo de la plantilla (CODIGO sin RUC). Se ignora al importar: bórrela o déjela, no se guarda. */
export const CODIGO_EJEMPLO = "EJEMPLO-01";
export const FILA_EJEMPLO: string[] = ["CODIGO", CODIGO_EJEMPLO, "EJEMPLO NOMBRE COMERCIAL", "", "", "", "", "", "", "", ""];

export const INSTRUCCIONES_CLIENTES: string[] = [
  "Cómo llenar la plantilla de clientes",
  "1. Escriba un cliente por fila, desde la fila 2 de la hoja «Clientes». No cambie los nombres de las columnas.",
  "2. Tipo Doc: RUC, DNI, CE, PASAPORTE o CODIGO. Numero: solo dígitos para RUC (11) y DNI (8).",
  "3. Razon Social: para RUC la razón social formal; para DNI, los nombres y apellidos completos.",
  "3b. Nombre Comercial (opcional, solo Secocha): si lo llena, sale en cotización y nota de pedido en vez de la razón social.",
  "3c. CODIGO (solo Secocha): cliente sin RUC. Numero = el código que usted designa (3 a 20 letras, números o guion) y Razon Social = nombre comercial. No necesita SUNAT; para emitir comprobante hay que editarlo con RUC y razón social formal.",
  "4. Los RUC deben estar validados con SUNAT en el sistema (botón Validar RUC en Nuevo cliente) antes de importar; si no, esa fila se rechaza.",
  "5. Clasificacion vacía = NUEVO. Linea Credito en soles, vacía = 0.",
  "6. Un documento que ya existe en la base no se modifica: solo se completan sus campos vacíos.",
  "7. Un mismo documento no puede repetirse en el archivo.",
  "3d. La fila de ejemplo (EJEMPLO-01) se ignora al importar; puede borrarla o dejarla.",
  "8. Antes de guardar se muestra una vista previa con los errores por fila. Las filas válidas se guardan; las demás no.",
];

export interface FilaClienteValida {
  fila: number;
  /** Datos del Excel, listos para crear el cliente (o para completar uno existente). */
  cliente: Cliente;
  /** Cliente que ya estaba en la base con ese documento. */
  existente?: Cliente;
}

export interface FilaClienteErronea {
  fila: number;
  nombre: string;
  error: string;
  /** RUC de la fila cuando el error es que no está validado con SUNAT (para validarlo en lote). */
  documento?: string;
}

export interface ResultadoClientes {
  validos: FilaClienteValida[];
  errores: FilaClienteErronea[];
  /** Filas con algún dato (las vacías se ignoran). */
  filasLeidas: number;
}

const norm = (s: unknown): string =>
  String(s ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();

/** Lee una columna por encabezado aunque tenga mayúsculas, acentos o un texto de ayuda. */
function campo(fila: Record<string, unknown>, etiqueta: string): unknown {
  const k = Object.keys(fila).find((c) => norm(c).startsWith(norm(etiqueta)));
  return k ? fila[k] : "";
}

const TIPOS: TipoDocCliente[] = ["RUC", "DNI", "CE", "PASAPORTE", "CODIGO"];

/** Código de cliente sin RUC (solo Secocha): letras, números y guion, de 3 a 20. */
const CODIGO_CLIENTE = /^[A-Z0-9-]{3,20}$/;

/**
 * Convierte las filas de la hoja en clientes validados.
 * @param existentes clientes que ya están en la base (para no duplicar y para completar campos vacíos).
 * @param sedeId sede que registra la importación (Secocha); queda como dato informativo del cliente.
 */
export function leerFilasClientes(filas: Record<string, unknown>[], existentes: Cliente[], sedeId?: string): ResultadoClientes {
  const porDoc = new Map(existentes.map((c) => [c.numDoc, c]));
  const vistos = new Set<string>();
  const validos: FilaClienteValida[] = [];
  const errores: FilaClienteErronea[] = [];
  let filasLeidas = 0;

  filas.forEach((fila, i) => {
    const numero = i + 2; // fila 1 = encabezado
    if (Object.values(fila).every((v) => String(v ?? "").trim() === "")) return;
    if (String(campo(fila, COLUMNAS_CLIENTES.numero)).trim().toUpperCase() === CODIGO_EJEMPLO) return;
    filasLeidas++;
    const razon = String(campo(fila, COLUMNAS_CLIENTES.razon)).trim().toUpperCase();
    const errs: string[] = [];

    // Número: en Excel un DNI con cero inicial puede llegar como número; se completa a 8 dígitos
    const tipoTxt = norm(campo(fila, COLUMNAS_CLIENTES.tipo));
    let numDoc = String(campo(fila, COLUMNAS_CLIENTES.numero)).trim().toUpperCase().replace(/\.0+$/, "");
    const tipo: TipoDocCliente | undefined = (TIPOS as string[]).includes(tipoTxt)
      ? (tipoTxt as TipoDocCliente)
      : /^\d{8}$/.test(numDoc) || /^\d{7}$/.test(numDoc)
        ? "DNI"
        : /^\d{11}$/.test(numDoc)
          ? "RUC"
          : undefined;
    if (tipo === "DNI" && /^\d{7}$/.test(numDoc)) numDoc = numDoc.padStart(8, "0");

    const esCodigo = tipo === "CODIGO";
    if (esCodigo) numDoc = numDoc.replace(/\s+/g, "");
    if (esCodigo && !sedeId) errs.push("el cliente sin RUC (CODIGO) solo se registra en Secocha");
    if (!numDoc) errs.push("falta el número de documento");
    else if (!tipo) errs.push(`tipo de documento «${String(campo(fila, COLUMNAS_CLIENTES.tipo)) || "vacío"}» no válido (RUC, DNI, CE, PASAPORTE o CODIGO)`);
    else if (esCodigo) {
      if (!CODIGO_CLIENTE.test(numDoc)) errs.push("el código debe tener de 3 a 20 letras, números o guion");
    } else {
      const e = validarDocumentoPersona(tipo as TipoDocumento, numDoc);
      if (e) errs.push(e);
      else if (tipo === "RUC" && !porDoc.has(numDoc) && !rucSunat(numDoc)) errs.push("RUC no validado con SUNAT (valídelo en Nuevo cliente antes de importar)");
    }
    if (!razon) errs.push(esCodigo ? "falta el nombre comercial (Razon Social)" : "falta la razón social o los nombres");

    const email = String(campo(fila, COLUMNAS_CLIENTES.email)).trim();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errs.push("email no válido");

    const lineaTxt = String(campo(fila, COLUMNAS_CLIENTES.linea)).replace(/S\/|\s|,/g, "").trim();
    const linea = lineaTxt === "" ? 0 : Number(lineaTxt);
    if (!Number.isFinite(linea) || linea < 0) errs.push("línea de crédito no es un número válido");

    if (numDoc && vistos.has(numDoc)) errs.push(`el documento ${numDoc} se repite en el archivo`);

    if (errs.length || !tipo) {
      const sinSunat = tipo === "RUC" && errs.some((e) => e.includes("no validado con SUNAT"));
      errores.push({ fila: numero, nombre: razon || "(sin nombre)", error: errs.join("; ") || "dato no válido", documento: sinSunat ? numDoc : undefined });
      return;
    }
    vistos.add(numDoc);

    const cliente: Cliente = {
      id: "",
      tipoDoc: tipo,
      numDoc,
      razonSocial: razon,
      nombreComercial: sedeId && !esCodigo ? String(campo(fila, COLUMNAS_CLIENTES.nombreComercial)).trim().toUpperCase() || undefined : undefined,
      direccionFiscal: String(campo(fila, COLUMNAS_CLIENTES.direccion)).trim(),
      direccionesEntrega: [],
      telefono: String(campo(fila, COLUMNAS_CLIENTES.telefono)).trim(),
      email,
      contacto: String(campo(fila, COLUMNAS_CLIENTES.contacto)).trim(),
      condPagoId: "",
      lineaCredito: linea,
      estado: "ACTIVO",
      created_at: "",
      laborMinera: String(campo(fila, COLUMNAS_CLIENTES.labor)).trim().toUpperCase(),
      clasificacion: String(campo(fila, COLUMNAS_CLIENTES.clasificacion)).trim().toUpperCase() || "NUEVO",
      sedeId,
    };
    validos.push({ fila: numero, cliente, existente: porDoc.get(numDoc) });
  });

  return { validos, errores, filasLeidas };
}
