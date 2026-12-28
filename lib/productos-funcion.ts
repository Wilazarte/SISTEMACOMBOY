// =====================================================================
// Reconocimiento de la función de un producto (Williams 2026-12-28).
// Evita que el mismo producto entre al catálogo con otro nombre: a partir del nombre, la descripción,
// la marca, la categoría y la unidad del formulario saca la "firma funcional" (palabras que dicen qué es
// y para qué sirve, y las medidas o especificaciones) y la compara con el catálogo.
//   EQUIVALENTE -> misma función y mismas especificaciones con otro nombre: NO se crea (se bloquea).
//   PARECIDO    -> misma familia de función, pero con otra medida, marca o unidad: solo se avisa.
//   NO          -> productos distintos.
// Sin "use client": lo usan la ruta /api/productos (servidor), el formulario y la revisión del catálogo.
// Es pura (no toca la base), sin dependencias: se puede probar sola con Node 22 (--experimental-strip-types).
// =====================================================================

/** Lo mínimo que necesita la comparación (lo tienen los productos del catálogo y el formulario). */
export interface DatosFuncion {
  nombre: string;
  descripcion?: string | null;
  marca?: string | null;
  categoria?: string | null;
  unidad?: string | null;
}

export interface FirmaFuncion {
  /** Palabras que describen la función / tipo de producto (singular, sinónimos unificados), ordenadas. */
  funcion: string[];
  /** Especificaciones numéricas (medidas, capacidad, voltaje, grados…), ordenadas: "25", "1/2", "10", "1.5". */
  specs: string[];
  marca: string | null;
  categoria: string | null;
  unidad: string | null;
  /** Huella exacta: misma función + mismas specs. Sirve para agrupar en la revisión del catálogo. */
  clave: string;
}

export type NivelParecido = "EQUIVALENTE" | "PARECIDO" | "NO";

export interface ResultadoComparacion {
  nivel: NivelParecido;
  /** Similitud de la función (Jaccard 0..1). */
  funcion: number;
  /** Motivos legibles para el usuario. */
  motivos: string[];
}

/** Umbrales: >= EQUIVALENTE_MIN bloquea el alta; >= PARECIDO_MIN solo avisa. */
export const EQUIVALENTE_MIN = 0.8;
export const PARECIDO_MIN = 0.5;

/** Palabras que no dicen nada del producto. */
const VACIAS = new Set([
  "DE", "DEL", "LA", "EL", "LOS", "LAS", "Y", "A", "E", "O", "U", "CON", "PARA", "POR", "EN", "UN", "UNA", "SIN", "TIPO", "MARCA", "MODELO", "NUEVO", "NUEVA", "X", "N", "NRO", "NO", "N°",
]);

/** Unidades de medida: su número va a specs; la palabra no distingue productos. */
const UNIDADES = new Set([
  "KG", "KGS", "G", "GR", "GRS", "L", "LT", "LTS", "ML", "MM", "CM", "M", "MTS", "MT", "PULG", "PULGADA", "PULGADAS", "IN", "V", "VOLT", "VOLTIOS", "HP", "TN", "W", "KW", "A", "AMP", "GAL", "GALON", "PZ", "PZA", "UND", "UNID", "UNIDAD", "ROLLO", "CAJA", "PAR", "JUEGO", "BOLSA", "BALDE", "GLN", "OZ", "LB", "LBS",
]);

/**
 * Sinónimos: la palabra de la izquierda se cambia por la forma canónica de la derecha.
 * Solo sinónimos claros (no se unen palabras que pueden ser productos distintos: JUNTA homocinética ≠ JUNTA de culata).
 */
const SINONIMOS: Record<string, string> = {
  EMPAQUETADURA: "EMPAQUE",
  THINNER: "DILUYENTE", TINER: "DILUYENTE", TINNER: "DILUYENTE",
  DESARMADOR: "DESTORNILLADOR",
  NEUMATICO: "LLANTA",
  BOMBILLA: "FOCO", BOMBILLO: "FOCO",
  VOLANDA: "ARANDELA",
  ACUMULADOR: "BATERIA",
  RODAJE: "RODAMIENTO",
  GAFA: "LENTE", ANTEOJO: "LENTE",
};

/** Mayúsculas, sin tildes ni Ñ. */
function sinTildes(t: string): string {
  return (t ?? "").toUpperCase().replace(/Ñ/g, "N").normalize("NFD").replace(/[̀-ͯ]/g, "");
}

/** Plural -> singular: ORES/ONES/ANES/ENES -> sin ES; resto de terminaciones en S -> sin S. */
function singular(t: string): string {
  if (t.length > 4 && /(OR|ON|AN|EN)ES$/.test(t)) return t.slice(0, -2);
  if (t.length > 3 && t.endsWith("S") && !t.endsWith("SS")) return t.slice(0, -1);
  return t;
}

function canonico(t: string): string {
  const s = singular(t);
  return SINONIMOS[s] ?? SINONIMOS[t] ?? s;
}

/** Números de una cadena como especificación: "25KG" -> 25; "1/2" -> 1/2; "3,50" -> 3.5; "5W30" -> 5, 30. */
function extraerSpecs(texto: string): string[] {
  const out = new Set<string>();
  const re = /\d+(?:[.,]\d+)?(?:\/\d+)?/g;
  for (const m of texto.match(re) ?? []) {
    if (m.includes("/")) {
      out.add(m);
      continue;
    }
    const n = Number(m.replace(",", "."));
    if (!Number.isNaN(n)) out.add(String(n));
  }
  return [...out].sort();
}

/** Palabras de la función (sin números, sin unidades, sin vacías, sin palabras de la marca). */
function palabrasFuncion(texto: string, excluir: Set<string>): string[] {
  const palabras = new Set<string>();
  // Las medidas pegadas a letras ("25KG", "M10", "5W30") se separan: el número va a specs, la letra a la unidad.
  for (const raw of sinTildes(texto).replace(/[^A-Z0-9./,]+/g, " ").split(/\s+/)) {
    for (const p of raw.split(/[\d./,]+/)) {
      if (p.length < 2 || VACIAS.has(p) || UNIDADES.has(p)) continue;
      const c = canonico(p);
      if (VACIAS.has(c) || UNIDADES.has(c) || excluir.has(c)) continue;
      palabras.add(c);
    }
  }
  return [...palabras].sort();
}

/** Firma funcional de un producto (nombre + descripción + marca + categoría + unidad). */
export function firmaFuncion(d: DatosFuncion): FirmaFuncion {
  const marcaTokens = palabrasMarca(d.marca);
  // Las palabras de la marca no son la función ("TEMPLE PATO" con marca PATO = función TEMPLE)
  const texto = `${d.nombre ?? ""} ${d.descripcion ?? ""}`;
  const funcion = palabrasFuncion(texto, new Set(marcaTokens));
  const specs = extraerSpecs(texto);
  const categoria = d.categoria?.trim() ? sinTildes(d.categoria).replace(/[^A-Z0-9]+/g, " ").trim() : "";
  const unidad = d.unidad?.trim() ? sinTildes(d.unidad).trim().toUpperCase() : "";
  return {
    funcion,
    specs,
    marca: marcaTokens.length ? marcaTokens.join(" ") : null,
    categoria: categoria || null,
    unidad: unidad || null,
    clave: `${funcion.join(" ")}|${specs.join(" ")}`,
  };
}

function palabrasMarca(marca: string | null | undefined): string[] {
  if (!marca?.trim()) return [];
  return [...new Set(sinTildes(marca).replace(/[^A-Z0-9]+/g, " ").trim().split(" ").filter(Boolean).map(canonico))].sort();
}

/** Similitud de conjuntos (Jaccard): 1 = mismas palabras. */
export function jaccard(a: string[], b: string[]): number {
  if (!a.length || !b.length) return 0;
  const sb = new Set(b);
  const comun = a.filter((x) => sb.has(x)).length;
  return comun / (new Set([...a, ...b]).size);
}

/**
 * Compara la firma de un producto nuevo con la de uno del catálogo.
 * Conflictos de marca, unidad o categoría (ambos con dato y distintos) rebajan EQUIVALENTE a PARECIDO:
 * otra unidad o marca es otro producto (regla de unidades de Williams 2026-11-25).
 */
export function compararFuncion(nueva: FirmaFuncion, existente: FirmaFuncion): ResultadoComparacion {
  const j = jaccard(nueva.funcion, existente.funcion);
  const motivos: string[] = [];
  if (!nueva.funcion.length || !existente.funcion.length) return { nivel: "NO", funcion: j, motivos };
  if (j < PARECIDO_MIN) return { nivel: "NO", funcion: j, motivos };

  const conflictos: string[] = [];
  if (nueva.unidad && existente.unidad && nueva.unidad !== existente.unidad) conflictos.push(`unidad distinta (${nueva.unidad} / ${existente.unidad})`);
  if (nueva.marca && existente.marca && nueva.marca !== existente.marca) conflictos.push(`marca distinta (${nueva.marca} / ${existente.marca})`);
  if (nueva.categoria && existente.categoria && nueva.categoria !== existente.categoria) conflictos.push("categoría distinta");

  const specsConflicto = nueva.specs.length > 0 && existente.specs.length > 0 && nueva.specs.join(" ") !== existente.specs.join(" ");
  if (specsConflicto) conflictos.push(`medidas distintas (${nueva.specs.join(" ")} / ${existente.specs.join(" ")})`);

  motivos.push(`misma función: ${nueva.funcion.join(" ")} (${Math.round(j * 100)} %)`);
  if (conflictos.length) {
    motivos.push(...conflictos);
    return { nivel: j >= PARECIDO_MIN ? "PARECIDO" : "NO", funcion: j, motivos };
  }
  if (j >= EQUIVALENTE_MIN) {
    if (nueva.specs.length && existente.specs.length) motivos.push(`mismas medidas: ${nueva.specs.join(" ")}`);
    return { nivel: "EQUIVALENTE", funcion: j, motivos };
  }
  return { nivel: "PARECIDO", funcion: j, motivos };
}

/** Productos del catálogo que se pueden comparar (los campos mínimos de productos_maestro). */
export interface ProductoComparable {
  id: string;
  sku: string;
  nombre_display: string;
  nombre_normalizado?: string;
  descripcion?: string | null;
  marca?: string | null;
  categoria?: string | null;
  unidad?: string | null;
  activo?: boolean;
}

const firmaDeProducto = (p: ProductoComparable): FirmaFuncion =>
  firmaFuncion({ nombre: p.nombre_display || p.nombre_normalizado || "", descripcion: p.descripcion, marca: p.marca, categoria: p.categoria, unidad: p.unidad });

/** Coincidencias del producto nuevo contra el catálogo (solo EQUIVALENTE y PARECIDO), las más parecidas primero. */
export function buscarFuncionSimilar<T extends ProductoComparable>(
  nuevo: DatosFuncion,
  catalogo: T[],
  { excluirId }: { excluirId?: string } = {},
): { producto: T; resultado: ResultadoComparacion }[] {
  const f = firmaFuncion(nuevo);
  const out: { producto: T; resultado: ResultadoComparacion }[] = [];
  for (const p of catalogo) {
    if (p.activo === false || p.id === excluirId) continue;
    const r = compararFuncion(f, firmaDeProducto(p));
    if (r.nivel !== "NO") out.push({ producto: p, resultado: r });
  }
  const rango = { EQUIVALENTE: 2, PARECIDO: 1, NO: 0 };
  return out.sort((a, b) => rango[b.resultado.nivel] - rango[a.resultado.nivel] || b.resultado.funcion - a.resultado.funcion);
}

export interface GrupoFuncion<T extends ProductoComparable = ProductoComparable> {
  /** Función y especificaciones en común. */
  firma: string;
  productos: T[];
}

/**
 * Revisión de todo el catálogo: agrupa los productos que son EQUIVALENTES entre sí (misma función y medidas,
 * distinto nombre). Unión de componentes: si A≈B y B≈C, los tres van en el mismo grupo.
 * Devuelve solo grupos con 2 o más productos, los más grandes primero.
 */
export function revisarCatalogoFuncion<T extends ProductoComparable>(catalogo: T[]): GrupoFuncion<T>[] {
  const activos = catalogo.filter((p) => p.activo !== false);
  const firmas = activos.map(firmaDeProducto);
  const padre = activos.map((_, i) => i);
  const raiz = (i: number): number => (padre[i] === i ? i : (padre[i] = raiz(padre[i])));

  // Bloques por palabra de función para no comparar todo con todo
  const porPalabra = new Map<string, number[]>();
  firmas.forEach((f, i) => f.funcion.forEach((w) => porPalabra.set(w, [...(porPalabra.get(w) ?? []), i])));
  const vistos = new Set<string>();
  for (const idxs of porPalabra.values()) {
    if (idxs.length > 400) continue; // palabra genérica (p. ej. "EQUIPO"): se compara por las demás palabras
    for (let x = 0; x < idxs.length; x++)
      for (let y = x + 1; y < idxs.length; y++) {
        const a = idxs[x];
        const b = idxs[y];
        const clave = a < b ? `${a}-${b}` : `${b}-${a}`;
        if (vistos.has(clave)) continue;
        vistos.add(clave);
        if (compararFuncion(firmas[a], firmas[b]).nivel === "EQUIVALENTE") padre[raiz(a)] = raiz(b);
      }
  }

  const grupos = new Map<number, number[]>();
  activos.forEach((_, i) => grupos.set(raiz(i), [...(grupos.get(raiz(i)) ?? []), i]));
  return [...grupos.values()]
    .filter((g) => g.length > 1)
    .map((g) => ({
      firma: `${firmas[g[0]].funcion.join(" ")}${firmas[g[0]].specs.length ? ` · ${firmas[g[0]].specs.join(" ")}` : ""}`,
      productos: g.map((i) => activos[i]),
    }))
    .sort((a, b) => b.productos.length - a.productos.length || a.firma.localeCompare(b.firma));
}
