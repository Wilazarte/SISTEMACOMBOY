// =====================================================================
// TRÁMITES VEHICULARES (Williams 2026-12-16): tarjeta de propiedad (TIVe) y placas de motos
// lineales, cuatrimotos y cargueras de cualquier concesionario (RONCO, ASYA, KATERS...).
// Catálogo compartido por las pantallas del ERP (/erp/tramites) y la API del portal de clientes
// (/erp/api/portal), que muestra comboyvid.com/clientes. Sin imports de servidor: sirve en ambos lados.
// =====================================================================

export type TipoTramite = "TIVE" | "PLACA";

interface Estado {
  label: string;
  /** Lo que lee el cliente en el portal. */
  desc: string;
}

export const TIPOS_TRAMITE: Record<TipoTramite, { titulo: string; nombre: string; estados: Record<string, Estado> }> = {
  TIVE: {
    titulo: "SEGUIMIENTO TIVE",
    nombre: "Tarjeta de Identificación Vehicular electrónica (tarjeta de propiedad)",
    estados: {
      RECIBIDO: { label: "Documentos recibidos", desc: "Recibimos su expediente y lo estamos revisando." },
      PRESENTADO: { label: "Presentado en SUNARP", desc: "El título fue presentado en SUNARP para su inscripción." },
      OBSERVADO: { label: "Observado", desc: "SUNARP pidió una corrección. Nuestro equipo lo está subsanando." },
      INSCRITO: { label: "Inscrito", desc: "La inscripción fue aprobada por SUNARP." },
      LISTO: { label: "Tarjeta lista", desc: "Su tarjeta está lista. Ya puede descargarla en este portal." },
      ENTREGADO: { label: "Entregado", desc: "Trámite concluido." },
    },
  },
  PLACA: {
    titulo: "SEGUIMIENTO PLACAS",
    nombre: "Placa única nacional de rodaje",
    estados: {
      SOLICITADA: { label: "Placa solicitada", desc: "Solicitamos la placa a la entidad autorizada." },
      FABRICACION: { label: "En fabricación", desc: "La placa se está fabricando." },
      OBSERVADO: { label: "Observado", desc: "Hay una observación. Nuestro equipo la está resolviendo." },
      LISTA: { label: "Lista para recojo", desc: "Su placa está lista para recoger o enviar." },
      ENTREGADA: { label: "Entregada", desc: "Trámite concluido." },
    },
  },
};

export const TIPOS: TipoTramite[] = ["TIVE", "PLACA"];
export const esTipo = (t: unknown): t is TipoTramite => t === "TIVE" || t === "PLACA";
export const estadoInicial = (t: TipoTramite) => Object.keys(TIPOS_TRAMITE[t].estados)[0];
export const estadoValido = (t: TipoTramite, e: string) => e in TIPOS_TRAMITE[t].estados;
export const estadoLabel = (t: string, e: string) => (esTipo(t) ? TIPOS_TRAMITE[t].estados[e]?.label : undefined) ?? e;
export const estadoDesc = (t: string, e: string) => (esTipo(t) ? TIPOS_TRAMITE[t].estados[e]?.desc : undefined) ?? "";
export const tituloTipo = (t: string) => (esTipo(t) ? TIPOS_TRAMITE[t].titulo : t);

/** Avance en % (observado queda a medio camino). */
export function progreso(t: string, e: string): number {
  if (!esTipo(t)) return 0;
  if (e === "OBSERVADO") return 40;
  const ks = Object.keys(TIPOS_TRAMITE[t].estados).filter((k) => k !== "OBSERVADO");
  const i = ks.indexOf(e);
  return i < 0 ? 0 : Math.round(((i + 1) / ks.length) * 100);
}
export const terminado = (e: string) => ["ENTREGADO", "ENTREGADA"].includes(e);
export const listo = (e: string) => ["LISTO", "LISTA", "INSCRITO"].includes(e);

export const CATEGORIAS: Record<string, string> = { LINEAL: "Moto lineal", CUATRIMOTO: "Cuatrimoto", CARGUERA: "Moto carguera", OTRO: "Otro vehículo" };
export const CONCESIONARIOS_SUGERIDOS = ["RONCO", "ASYA", "KATERS", "COMBOY VID"];

export const TIPOS_DOCUMENTO: Record<string, string> = {
  TIVE: "Tarjeta de propiedad (TIVe)",
  CONSTANCIA: "Constancia / esquela SUNARP",
  PLACA: "Constancia de placa",
  OTRO: "Otro documento",
};
/** Límite de Vercel para el cuerpo de una petición: 4.5 MB. */
export const MAX_PDF = 4 * 1024 * 1024;

/** "Moto carguera RONCO · 200cc roja" */
export function vehiculoTexto(t: { categoria?: string | null; concesionario?: string | null; vehiculo?: string | null }): string {
  const a = [CATEGORIAS[t.categoria ?? ""] ?? "", t.concesionario ?? ""].filter(Boolean).join(" ");
  const v = (t.vehiculo ?? "").trim();
  return [a, v].filter(Boolean).join(" · ") || "Vehículo";
}

export const normalizarPlaca = (p: string) => p.toUpperCase().replace(/[^A-Z0-9]/g, "");
export const dniValido = (d: string) => /^\d{8}$/.test(d);
export const dniMascara = (d: string) => (d.length >= 4 ? `${d.slice(0, 2)}****${d.slice(-2)}` : "****");

/** Celular peruano a formato 51XXXXXXXXX (como Cliente.telefono). null si no es un celular válido. */
export function celularPeru(t: string | null | undefined): string | null {
  let d = (t ?? "").replace(/\D/g, "");
  if (d.length === 9) d = `51${d}`;
  return /^519\d{8}$/.test(d) ? d : null;
}
export const celularMascara = (t: string) => `*** *** ${t.slice(-3)}`;

/** Datos del registro (vehículo, aduanas y boleta) que llegan desde el formulario. Sin imports de servidor. */
export const CAMPOS_REGISTRO = ["modelo", "color", "anioFabricacion", "serieChasis", "vin", "dua", "itemAduanas", "boletaNumero", "boletaRef"] as const;
export type CamposRegistro = Record<(typeof CAMPOS_REGISTRO)[number], string>;

/** Normaliza el cuerpo de la petición. Devuelve error legible si el año no es válido. */
export function camposRegistro(b: Record<string, unknown>): { valores: CamposRegistro; error?: string } {
  const txt = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const anio = txt(b.anioFabricacion, 4);
  const valores: CamposRegistro = {
    modelo: txt(b.modelo, 60).toUpperCase(),
    color: txt(b.color, 40).toUpperCase(),
    anioFabricacion: anio,
    serieChasis: txt(b.serieChasis, 40).toUpperCase(),
    vin: txt(b.vin, 40).toUpperCase(),
    dua: txt(b.dua, 40).toUpperCase(),
    itemAduanas: txt(b.itemAduanas, 40).toUpperCase(),
    boletaNumero: txt(b.boletaNumero, 30).toUpperCase(),
    boletaRef: txt(b.boletaRef, 60),
  };
  if (anio && !/^(19|20)\d{2}$/.test(anio)) return { valores, error: "Año de fabricación no válido (4 dígitos)." };
  return { valores };
}
