"use client";

// =====================================================================
// Excel de activos de la empresa (Williams 2026-12-04): exportar la lista, bajar la plantilla e IMPORTAR activos.
// Lógica pura (sin tocar el almacenamiento): arma las columnas, convierte cada fila del Excel en un
// DatosActivo validado y avisa de cada error por número de fila. El guardado real lo hace guardarActivo().
// Las columnas del Excel exportado son las mismas que la plantilla, así que el mismo archivo sirve para
// corregir y volver a subir (los activos del Excel se AGREGAN como nuevos; el código ACT-xxxx se asigna solo).
// =====================================================================

import { CATEGORIAS_ACTIVO, CONDICIONES, ESTADOS_ACTIVO, MODULOS_ACTIVO, depreciacion, nombreCategoria, tasaCategoria, type Activo, type DatosActivo, type EstadoActivo } from "./activos";
import { SEDES } from "./empresa";

/** Encabezados del Excel (exportación y plantilla usan los mismos). */
export const COLUMNAS = {
  nombre: "Nombre",
  categoria: "Categoría",
  modulo: "Módulo",
  sede: "Sede",
  fechaCompra: "Fecha compra",
  costo: "Costo (S/)",
  marca: "Marca",
  modelo: "Modelo",
  serie: "Serie",
  area: "Área",
  estado: "Estado",
  condicion: "Condición",
  proveedor: "Proveedor",
  comprobante: "Comprobante",
  fechaUso: "Inicio de uso",
  tasa: "Tasa anual %",
  residual: "Valor residual (S/)",
  frecuencia: "Mantenimiento cada (meses)",
  proximo: "Próximo mantenimiento",
  observaciones: "Observaciones",
} as const;

/** Cabecera de la plantilla (sin datos). */
export const CABECERA_PLANTILLA: string[] = Object.values(COLUMNAS);

const norm = (s: unknown): string =>
  String(s ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();

/** Filas de la hoja "Activos" de la exportación (la lista que está en pantalla con sus filtros). */
export function filasExportacion(lista: Activo[]): Record<string, string | number>[] {
  return lista.map((a) => {
    const d = depreciacion(a);
    return {
      Código: a.codigo,
      [COLUMNAS.nombre]: a.nombre,
      [COLUMNAS.categoria]: nombreCategoria(a.categoria),
      [COLUMNAS.modulo]: MODULOS_ACTIVO.find((m) => m.value === a.modulo)?.label ?? "",
      [COLUMNAS.sede]: a.sede,
      [COLUMNAS.fechaCompra]: a.fechaCompra,
      [COLUMNAS.costo]: a.costo,
      [COLUMNAS.marca]: a.marca,
      [COLUMNAS.modelo]: a.modelo,
      [COLUMNAS.serie]: a.serie,
      [COLUMNAS.estado]: ESTADOS_ACTIVO.find((e) => e.id === a.estado)?.nombre ?? a.estado,
      [COLUMNAS.condicion]: a.condicion,
      [COLUMNAS.proveedor]: a.proveedor,
      [COLUMNAS.comprobante]: a.comprobante,
      [COLUMNAS.fechaUso]: a.fechaUso,
      [COLUMNAS.tasa]: a.tasaAnual,
      [COLUMNAS.residual]: a.valorResidual,
      [COLUMNAS.frecuencia]: a.frecuenciaMantMeses,
      [COLUMNAS.proximo]: a.proximoMantenimiento,
      [COLUMNAS.area]: a.area,
      [COLUMNAS.observaciones]: a.observaciones,
      Responsable: a.responsable,
      "Dep. mensual": d.mensual,
      "Dep. acumulada": d.acumulada,
      "Valor en libros": d.valorLibros,
    };
  });
}

/** Hoja "Listas" de la plantilla: categorías, sedes, estados y condiciones válidos. */
export function filasListas(sedes: readonly string[]): (string | number)[][] {
  const filas: (string | number)[][] = [["Categorías (escriba el nombre o el código)", "Código", "Tasa anual % de referencia"]];
  for (const c of CATEGORIAS_ACTIVO) filas.push([nombreCategoria(c.id), c.id, c.tasa]);
  filas.push([], ["Sedes", ""]);
  for (const s of sedes) filas.push([s, ""]);
  filas.push([], ["Estados", ""]);
  for (const e of ESTADOS_ACTIVO.filter((x) => x.id !== "BAJA")) filas.push([e.nombre, ""]);
  filas.push([], ["Condiciones", ""]);
  for (const c of CONDICIONES) filas.push([c, ""]);
  return filas;
}

/** Instrucciones que van en la hoja "Instrucciones" de la plantilla. */
export const INSTRUCCIONES_PLANTILLA: string[] = [
  "Cómo llenar la plantilla de activos",
  "1. Escriba un activo por fila, desde la fila 2 de la hoja «Activos». No cambie los nombres de las columnas.",
  "2. Obligatorios: Nombre, Categoría, Módulo, Sede, Fecha compra (AAAA-MM-DD o DD/MM/AAAA).",
  "3. Categoría y Sede: use los nombres de la hoja «Listas». Módulo: Comercial, Finanzas, Logística o Producción.",
  "4. Costo (S/) es sin IGV. Si la tasa anual se deja vacía, se usa la de la categoría (validar con el contador).",
  "5. Estado vacío = Operativo. Los activos de baja se registran desde la ficha, no por Excel.",
  "6. Serie: si ya existe en el registro o se repite en el archivo, esa fila no se importa.",
  "7. Código, Responsable, Dep. mensual, Dep. acumulada y Valor en libros se calculan solos: se ignoran al importar.",
  "8. Al importar se muestra una vista previa con los errores por fila antes de guardar nada.",
];

export interface FilaErronea {
  fila: number;
  nombre: string;
  error: string;
}

export interface ResultadoLectura {
  validos: { fila: number; datos: DatosActivo }[];
  errores: FilaErronea[];
  /** Filas con algún dato (las vacías se ignoran). */
  filasLeidas: number;
}

/** Lee una fila por encabezado aunque tenga mayúsculas, acentos o un texto de ayuda: "Fecha compra (AAAA-MM-DD)" = "Fecha compra". */
function campo(fila: Record<string, unknown>, etiqueta: string): unknown {
  const k = Object.keys(fila).find((c) => norm(c).startsWith(norm(etiqueta)));
  return k ? fila[k] : "";
}

/** Fecha en Excel: serial numérico, AAAA-MM-DD o DD/MM/AAAA. Devuelve "" si está vacía y null si no se entiende. */
export function leerFecha(v: unknown): string | null {
  if (v === "" || v === null || v === undefined) return "";
  if (typeof v === "number") {
    if (!(v > 0)) return null;
    return new Date(Math.round((v - 25569) * 86400000)).toISOString().slice(0, 10);
  }
  if (v instanceof Date) return isNaN(v.getTime()) ? null : v.toISOString().slice(0, 10);
  const s = String(v).trim();
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  const pe = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s);
  const p = iso ? [iso[1], iso[2], iso[3]] : pe ? [pe[3], pe[2], pe[1]] : null;
  if (!p) return null;
  const f = `${p[0]}-${p[1].padStart(2, "0")}-${p[2].padStart(2, "0")}`;
  return isNaN(new Date(`${f}T12:00:00`).getTime()) || new Date(`${f}T12:00:00`).toISOString().slice(0, 10) !== f ? null : f;
}

/** Número en Excel: admite "1,250.50", "S/ 980" o celdas numéricas. Vacío = 0. Devuelve null si no es número. */
export function leerNumero(v: unknown): number | null {
  if (v === "" || v === null || v === undefined) return 0;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const s = String(v).replace(/S\/|\s/g, "").replace(/,(?=\d{3}(\D|$))/g, "");
  if (s === "") return 0;
  const n = Number(s.replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

/**
 * Convierte las filas de la hoja en activos listos para guardar. Cada fila se valida por separado:
 * una fila mala no impide importar las demás.
 * @param sedes sedes permitidas para este usuario (en Secocha, solo Secocha).
 * @param seriesExistentes N° de serie ya registrados (no vigentes de baja) para no duplicarlos.
 */
export function leerFilasActivos(filas: Record<string, unknown>[], sedes: readonly string[] = SEDES, seriesExistentes: ReadonlySet<string> = new Set()): ResultadoLectura {
  const validos: ResultadoLectura["validos"] = [];
  const errores: FilaErronea[] = [];
  const seriesArchivo = new Set<string>();
  let filasLeidas = 0;

  filas.forEach((fila, i) => {
    const numero = i + 2; // fila 1 = encabezado
    const vacia = Object.values(fila).every((v) => String(v ?? "").trim() === "");
    if (vacia) return;
    filasLeidas++;
    const nombre = String(campo(fila, COLUMNAS.nombre)).trim();
    const errs: string[] = [];

    const cat = CATEGORIAS_ACTIVO.find((c) => norm(c.id) === norm(campo(fila, COLUMNAS.categoria)) || norm(nombreCategoria(c.id)) === norm(campo(fila, COLUMNAS.categoria)));
    const sede = sedes.find((s) => norm(s) === norm(campo(fila, COLUMNAS.sede)));
    const moduloTxt = norm(campo(fila, COLUMNAS.modulo));
    const modulo = MODULOS_ACTIVO.find((m) => norm(m.label) === moduloTxt || m.value === moduloTxt)?.value;
    const estadoTxt = norm(campo(fila, COLUMNAS.estado));
    const estado = estadoTxt === "" ? "OPERATIVO" : ESTADOS_ACTIVO.find((e) => norm(e.nombre) === estadoTxt || e.id === estadoTxt)?.id;
    const condicionTxt = norm(campo(fila, COLUMNAS.condicion));
    const condicion = condicionTxt === "" ? "Nuevo" : CONDICIONES.find((c) => norm(c) === condicionTxt);
    const fechaCompra = leerFecha(campo(fila, COLUMNAS.fechaCompra));
    const fechaUso = leerFecha(campo(fila, COLUMNAS.fechaUso));
    const proximo = leerFecha(campo(fila, COLUMNAS.proximo));
    const costo = leerNumero(campo(fila, COLUMNAS.costo));
    const residual = leerNumero(campo(fila, COLUMNAS.residual));
    const tasaTxt = campo(fila, COLUMNAS.tasa);
    const tasa = leerNumero(tasaTxt);
    const frecuencia = leerNumero(campo(fila, COLUMNAS.frecuencia));
    const serie = String(campo(fila, COLUMNAS.serie)).trim().toUpperCase();

    if (!nombre) errs.push("falta el nombre");
    if (!cat) errs.push(`categoría «${String(campo(fila, COLUMNAS.categoria)) || "vacía"}» no existe (vea la hoja Listas)`);
    if (!modulo) errs.push(`módulo «${String(campo(fila, COLUMNAS.modulo)) || "vacío"}» no válido (Comercial, Finanzas, Logística o Producción)`);
    if (!sede) errs.push(`sede «${String(campo(fila, COLUMNAS.sede)) || "vacía"}» no existe o no está permitida`);
    if (estado === undefined) errs.push(`estado «${String(campo(fila, COLUMNAS.estado))}» no válido`);
    if (estado === "BAJA") errs.push("los activos de baja se registran desde la ficha, no por Excel");
    if (condicion === undefined) errs.push(`condición «${String(campo(fila, COLUMNAS.condicion))}» no válida`);
    if (fechaCompra === null || fechaCompra === "") errs.push("fecha de compra vacía o no válida (use AAAA-MM-DD)");
    if (fechaUso === null) errs.push("inicio de uso no válido (use AAAA-MM-DD)");
    if (proximo === null) errs.push("próximo mantenimiento no válido (use AAAA-MM-DD)");
    if (costo === null) errs.push("costo no es un número");
    if (residual === null) errs.push("valor residual no es un número");
    if (tasa === null) errs.push("tasa anual no es un número");
    if (frecuencia === null) errs.push("frecuencia de mantenimiento no es un número");
    if (serie) {
      if (seriesExistentes.has(serie)) errs.push(`la serie ${serie} ya está registrada`);
      else if (seriesArchivo.has(serie)) errs.push(`la serie ${serie} se repite en el archivo`);
    }
    // Tipos de cada campo: si hay algún error, la fila va a la lista de errores
    if (errs.length || !cat || !sede || !modulo || estado === undefined || estado === "BAJA" || condicion === undefined || !fechaCompra || fechaUso === null || proximo === null || costo === null || residual === null || tasa === null || frecuencia === null) {
      errores.push({ fila: numero, nombre: nombre || "(sin nombre)", error: errs.join("; ") || "dato no válido" });
      return;
    }
    if (serie) seriesArchivo.add(serie);
    validos.push({
      fila: numero,
      datos: {
        nombre,
        categoria: cat.id,
        marca: String(campo(fila, COLUMNAS.marca)).trim(),
        modelo: String(campo(fila, COLUMNAS.modelo)).trim(),
        serie,
        sede,
        modulo,
        area: String(campo(fila, COLUMNAS.area)).trim(),
        estado: estado as EstadoActivo,
        condicion: condicion as string,
        fechaCompra,
        costo,
        proveedor: String(campo(fila, COLUMNAS.proveedor)).trim(),
        comprobante: String(campo(fila, COLUMNAS.comprobante)).trim(),
        fechaUso: fechaUso ?? "",
        tasaAnual: tasaTxt === "" ? tasaCategoria(cat.id) : tasa,
        valorResidual: residual,
        frecuenciaMantMeses: frecuencia,
        proximoMantenimiento: proximo ?? "",
        observaciones: String(campo(fila, COLUMNAS.observaciones)).trim(),
      },
    });
  });

  return { validos, errores, filasLeidas };
}
