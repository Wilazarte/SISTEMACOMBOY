// INICIO de cada módulo (ERP v3.0, pedido de Williams 2026-10-30): sin menús, cada función del sistema es un
// botón que abre /{modulo}/{accion}?doc=26W-XXX en la misma ventana. Este catálogo es la única lista de botones:
// cada acción apunta a una pantalla que YA existe (pestaña ?tab= de los módulos de trabajo, secciones de Logística
// o el expediente 26W). No hay acciones inventadas: si algo aún no existe en el ERP, no tiene botón.

import { puedeVer, type Sesion } from "./auth";
import { permisosPlanta, type PermisosPlanta } from "./permisosPlanta";
import { enSucursal } from "./storage";
import { FASES, NOMBRE_PERFIL, RESPONSABLE, TITULO_FASE, type Fase } from "./expedientes";

export type ModuloInicio = "logistica" | "almacen" | "finanzas" | "produccion" | "ventas" | "soporte";

export interface AccionInicio {
  /** Segmento de la URL: /{modulo}/{slug}. */
  slug: string;
  /** Nombre real de la función en el ERP. */
  label: string;
  grupo: string;
  /** Pantalla que abre. Con `exp`, si hay un expediente elegido se abre /erp/expediente/{doc}. */
  destino: string;
  /** Fase del flujo 26W (1-8) que se trabaja dentro del expediente. */
  fase?: number;
  /** Permiso del perfil que exige (Emitir factura, Emitir guía…). */
  requiere?: keyof PermisosPlanta;
  /** Ruta con la que se valida el acceso, si `destino` no sirve (ej. una redirección). */
  permiso?: string;
  /** Enlace externo (videollamada): se abre tal cual. */
  externo?: boolean;
}

export const TITULO_INICIO: Record<ModuloInicio, string> = {
  logistica: "LOGISTICA",
  almacen: "ALMACEN",
  finanzas: "FINANZAS",
  produccion: "PRODUCCION",
  ventas: "VENTAS",
  soporte: "SOPORTE",
};

/** INICIO de cada módulo (primera pantalla). SOPORTE entra por /dashboard. */
export const RUTA_INICIO: Record<ModuloInicio, string> = {
  logistica: "/logistica",
  almacen: "/almacen",
  finanzas: "/finanzas",
  produccion: "/produccion",
  ventas: "/ventas",
  soporte: "/dashboard",
};

/** Sala del chat grupal / reunión de cada módulo (mismos nombres que usaba el panel derecho). */
export const SALA_MODULO: Record<ModuloInicio, string> = {
  logistica: "Logística",
  almacen: "Almacén",
  finanzas: "Finanzas",
  produccion: "Producción",
  ventas: "Ventas",
  soporte: "Soporte",
};

const EXP = "Expediente 26W (flujo de 8 fases)";
const LOTES = "/erp/lotes";

const C = "/dashboard/compras";
const V = "/dashboard/ventas";
const A = "/dashboard/almacen";
const K = "/dashboard/contable";
const P = "/dashboard/produccion";

export const ACCIONES_INICIO: Record<Exclude<ModuloInicio, "soporte">, AccionInicio[]> = {
  logistica: [
    { slug: "expedientes", label: "Expedientes 26W · Tablero de lotes", grupo: EXP, destino: LOTES },
    { slug: "crear-op", label: "Crear OP · lote mixto · Fase 1", grupo: EXP, destino: "/logistica/crear-op", fase: 1 },
    { slug: "cotizacion-oc", label: "Cotización y OC del REQ · Fase 4", grupo: EXP, destino: LOTES, fase: 4 },
    { slug: "transporte", label: "Registrar Transporte · Fase 6", grupo: EXP, destino: LOTES, fase: 6 },

    { slug: "cotizaciones", label: "Cotizaciones", grupo: "Compras nacionales", destino: `${C}?tab=cotizaciones` },
    { slug: "ordenes-oc-os", label: "Órdenes OC / OS", grupo: "Compras nacionales", destino: `${C}?tab=ordenes` },
    { slug: "facturas-compra", label: "Facturas de compra", grupo: "Compras nacionales", destino: `${C}?tab=facturas` },
    { slug: "antecedentes", label: "Antecedentes (REQ procesados)", grupo: "Compras nacionales", destino: `${C}?tab=antecedentes` },
    { slug: "proveedores", label: "Proveedores Nacionales", grupo: "Compras nacionales", destino: "/logistica/proveedores" },

    { slug: "base-proveedores", label: "Base de proveedores", grupo: "Proveedores y clientes", destino: "/logistica/base-proveedores" },
    { slug: "base-clientes", label: "Base de clientes", grupo: "Proveedores y clientes", destino: "/logistica/base-clientes" },
    // Productos (trasladados desde Ventas, Williams 2026-12-01): Logística es su dueña
    { slug: "catalogo-productos", label: "Catálogo de Productos", grupo: "Productos", destino: "/logistica/catalogo-productos" },
    { slug: "precios-venta", label: "Precios de venta", grupo: "Productos", destino: "/logistica/precios-venta" },
    { slug: "solicitudes-productos", label: "Solicitudes de productos", grupo: "Productos", destino: "/logistica/solicitudes-productos" },
    { slug: "categorias-productos", label: "Categorías de productos", grupo: "Productos", destino: "/logistica/categorias-productos" },

    { slug: "agencias", label: "Agencias (Marvisur · Grael · Shalom)", grupo: "Transporte", destino: "/logistica/agencias" },
    { slug: "cotizar-flete", label: "Cotizar Flete", grupo: "Transporte", destino: "/logistica/cotizar-flete" },
    { slug: "guia-sunat", label: "Guía SUNAT", grupo: "Transporte", destino: "/logistica/guia-sunat" },
    { slug: "guia-remision", label: "Emitir Guía de Remisión (Órdenes de despacho)", grupo: "Transporte", destino: `${A}?tab=despacho`, requiere: "canEmitGuia" },
    { slug: "transferencias", label: "Transferencias Planta ↔ Sucursal", grupo: "Transporte", destino: "/logistica/transferencias" },

    { slug: "infraestructura", label: "Infraestructura Planta", grupo: "Seguimiento", destino: "/logistica/infraestructura" },
    { slug: "historial", label: "Historial General", grupo: "Seguimiento", destino: "/logistica/historial" },
    { slug: "detalle", label: "Panel Logística (detalle)", grupo: "Seguimiento", destino: "/logistica/detalle" },

    { slug: "gestion-documentaria", label: "Gestión Documentaria", grupo: "Documentos", destino: "/documentos" },
  ],
  almacen: [
    { slug: "expedientes", label: "Expedientes 26W · Tablero de lotes", grupo: EXP, destino: LOTES },
    { slug: "validar-stock", label: "Validar Stock y Acta de Entrega de Materiales · Fase 3", grupo: EXP, destino: LOTES, fase: 3 },
    { slug: "acta-entrega-completa", label: "Recepción y Acta de Entrega Completa · Fase 7", grupo: EXP, destino: LOTES, fase: 7 },

    { slug: "nuevo-requerimiento", label: "Nuevo requerimiento", grupo: "Requerimientos", destino: `${A}?tab=nuevo` },
    { slug: "requerimientos", label: "Requerimientos emitidos", grupo: "Requerimientos", destino: `${A}?tab=lista` },
    // REQ que Secocha envía al Almacén de Arequipa (Williams 2026-11-22); en Secocha no se muestra
    { slug: "reqs-de-secocha", label: "REQ de Secocha (atender desde Arequipa)", grupo: "Requerimientos", destino: `${A}?tab=secocha` },

    { slug: "recepcion", label: "Recepción MP (Ingresos · V°B° de guía)", grupo: "Ingresos y stock", destino: `${A}?tab=ingresos` },
    { slug: "ingresar-equipo", label: "Ingresar equipo de producción (modelo, N° serie, V°B° QC)", grupo: "Ingresos y stock", destino: `${A}?tab=equipos&nuevo=1` },
    { slug: "equipos-produccion", label: "Equipos de producción (terminados)", grupo: "Ingresos y stock", destino: `${A}?tab=equipos` },
    { slug: "stock", label: "Stock y Kardex", grupo: "Ingresos y stock", destino: `${A}?tab=stock` },
    // Catálogo de Productos: vive en Logística; Almacén lo ve (Williams 2026-12-01)
    { slug: "catalogo-productos", label: "Catálogo de Productos", grupo: "Ingresos y stock", destino: "/logistica/catalogo-productos" },

    { slug: "ordenes-despacho", label: "Órdenes de despacho (Guía de Remisión)", grupo: "Despacho", destino: `${A}?tab=despacho` },
    { slug: "transferencias", label: "Transferencias Planta ↔ Sucursal", grupo: "Despacho", destino: "/logistica/transferencias" },

    { slug: "panel", label: "Panel Almacén (ubicaciones, movimientos, PT)", grupo: "Seguimiento", destino: "/almacen/panel" },

    { slug: "gestion-documentaria", label: "Gestión Documentaria", grupo: "Documentos", destino: "/documentos" },
  ],
  finanzas: [
    { slug: "expedientes", label: "Expedientes 26W · Tablero de lotes", grupo: EXP, destino: LOTES },
    { slug: "pago-bancarizacion", label: "Pagar OC y Bancarización · Fase 5", grupo: EXP, destino: LOTES, fase: 5 },

    { slug: "nuevos-req", label: "NUEVOS REQ (Almacén por revisar)", grupo: "Tesorería", destino: `${C}?tab=nuevos` },
    { slug: "registrar-gasto", label: "Registrar gasto (Cajas)", grupo: "Tesorería", destino: `${C}?tab=registrar` },
    { slug: "cotizaciones", label: "Cotizaciones", grupo: "Tesorería", destino: `${C}?tab=cotizaciones` },
    { slug: "ordenes-oc-os", label: "Órdenes OC / OS (bancarizar voucher)", grupo: "Tesorería", destino: `${C}?tab=ordenes` },
    { slug: "facturas", label: "Facturas · Pagar proveedor (CxP)", grupo: "Tesorería", destino: `${C}?tab=facturas` },
    { slug: "declaraciones", label: "Declaraciones juradas", grupo: "Tesorería", destino: `${C}?tab=declaraciones` },
    { slug: "antecedentes", label: "Antecedentes (REQ procesados)", grupo: "Tesorería", destino: `${C}?tab=antecedentes` },
    { slug: "validar-costos-produccion", label: "Validar costos de producción", grupo: "Tesorería", destino: "/finanzas/costos-produccion" },

    { slug: "planilla", label: "Planilla periodo", grupo: "Planilla", destino: `${C}?tab=planilla&sub=planilla` },
    { slug: "trabajadores", label: "Trabajadores", grupo: "Planilla", destino: `${C}?tab=planilla&sub=trabajadores` },
    { slug: "contratistas", label: "Contratistas", grupo: "Planilla", destino: `${C}?tab=planilla&sub=contratistas` },
    { slug: "historial-planilla", label: "Historial de planilla (boletas)", grupo: "Planilla", destino: `${C}?tab=planilla&sub=historial` },
    { slug: "adelantos", label: "Adelantos", grupo: "Planilla", destino: "/dashboard/planilla/adelantos" },

    { slug: "libro-diario", label: "Libro Diario", grupo: "Contabilidad", destino: `${K}?tab=diario`, requiere: "canViewFacturas" },
    { slug: "libro-mayor", label: "Libro Mayor", grupo: "Contabilidad", destino: `${K}?tab=mayor`, requiere: "canViewFacturas" },
    { slug: "balance", label: "Balance", grupo: "Contabilidad", destino: `${K}?tab=balance`, requiere: "canViewFacturas" },
    { slug: "flujo-caja", label: "Flujo de caja", grupo: "Contabilidad", destino: `${K}?tab=flujo`, requiere: "canViewFacturas" },
    { slug: "eeff", label: "Estados Financieros (Situación y Resultados)", grupo: "Contabilidad", destino: `${K}?tab=eeff`, requiere: "canViewFacturas" },
    { slug: "ratios", label: "Ratios financieros", grupo: "Contabilidad", destino: `${K}?tab=ratios`, requiere: "canViewFacturas" },
    { slug: "estados-cuenta", label: "Estados de cuenta", grupo: "Contabilidad", destino: `${K}?tab=estados`, requiere: "canViewFacturas" },
    { slug: "activos", label: "Activos de la empresa (entrega, mantenimiento, depreciación)", grupo: "Contabilidad", destino: `${K}?tab=activos` },
    { slug: "facturas-emitidas", label: "Facturas emitidas (Registro de Ventas)", grupo: "Contabilidad", destino: `${V}?tab=comprobantes`, requiere: "canViewFacturas" },
    { slug: "cuentas-por-cobrar", label: "Cuentas por cobrar", grupo: "Contabilidad", destino: `${V}?tab=cobrar` },

    { slug: "panel", label: "Panel Finanzas (CxC, CxP, IGV, cajas, costeo)", grupo: "Seguimiento", destino: "/finanzas/panel" },

    { slug: "gestion-documentaria", label: "Gestión Documentaria", grupo: "Documentos", destino: "/documentos" },
  ],
  // VENTAS (módulo propio, Williams 2026-11-16; antes era el grupo "Ventas" de Logística): pedidos, facturación,
  // cobranza, clientes y catálogo. No participa del flujo 26W de fabricación.
  ventas: [
    { slug: "notas-pedido", label: "Notas de pedido (cotizar cliente)", grupo: "Pedidos", destino: `${V}?tab=notas` },
    { slug: "requerimientos-secocha", label: "Requerimientos de Secocha", grupo: "Pedidos", destino: `${V}?tab=secocha` },
    { slug: "despachos", label: "Despachos (seguimiento)", grupo: "Pedidos", destino: `${V}?tab=despachos` },

    { slug: "comprobantes", label: "Emitir Factura / Boleta (Comprobantes)", grupo: "Facturación y cobranza", destino: `${V}?tab=comprobantes`, requiere: "canEmitFactura" },
    { slug: "guias-remision", label: "Guías de Remisión", grupo: "Facturación y cobranza", destino: `${V}?tab=guias`, requiere: "canEmitFactura" },
    { slug: "cuentas-por-cobrar", label: "Cuentas por cobrar", grupo: "Facturación y cobranza", destino: `${V}?tab=cobrar` },
    { slug: "configuracion-ventas", label: "Configuración (condiciones de pago)", grupo: "Facturación y cobranza", destino: `${V}?tab=condiciones` },

    { slug: "clientes", label: "Clientes", grupo: "Clientes y productos", destino: `${V}?tab=clientes` },

    { slug: "gestion-documentaria", label: "Gestión Documentaria", grupo: "Documentos", destino: "/documentos" },
  ],
  // PRODUCCION (permisos limitados, Williams 2026-10-30): no emite OP (solo Logística), no ve Finanzas ni Gerencia;
  // en Almacén solo entrega PT. Solo Panel, sus OPs, Control de calidad y Entregar PT (Fase 8), más su flujo 26W.
  produccion: [
    { slug: "expedientes", label: "Expedientes 26W · Tablero de lotes", grupo: EXP, destino: LOTES },
    { slug: "aceptar-op", label: "Aceptar OP y Solicitud de Materiales · Fase 2", grupo: EXP, destino: LOTES, fase: 2 },
    { slug: "reportar-avance", label: "Reportar avance y horas máquina", grupo: EXP, destino: LOTES },
    { slug: "cierre-pt", label: "N° de serie, QC y Acta de Entrega PT · Fase 8", grupo: EXP, destino: LOTES, fase: 8 },

    { slug: "panel", label: "Panel Producción (OT, estaciones, consumo)", grupo: "Producción", destino: "/produccion/panel" },
    { slug: "ordenes", label: "Mis OPs asignadas", grupo: "Producción", destino: P },
    { slug: "calidad", label: "Control de calidad (QC con firma)", grupo: "Producción", destino: `${P}?estado=EN_FABRICACION` },
    { slug: "entregar-pt", label: "Entregar PT a Almacén (chasis y serie de motor)", grupo: "Producción", destino: LOTES, fase: 8 },
    // Costo de Producción (Williams 2026-11-17): hoja de costo auditada por equipo (tablas production_*)
    { slug: "costo-produccion", label: "Costo de Producción (hoja auditada por equipo)", grupo: "Producción", destino: "/produccion/costos" },

    { slug: "gestion-documentaria", label: "Gestión Documentaria", grupo: "Documentos", destino: "/documentos" },
  ],
};

/** SOPORTE: funciones globales (los INICIO de cada módulo van en el acceso rápido a los módulos, arriba del INICIO). */
export const ACCIONES_SOPORTE: AccionInicio[] = [
  { slug: "gerencia", label: "Dashboard Gerencia", grupo: "Módulos", destino: "/gerencia" },
  { slug: "secocha", label: "Secocha (sucursal)", grupo: "Módulos", destino: "/secocha" },
  { slug: "expedientes", label: "Expedientes 26W · Tablero de lotes", grupo: EXP, destino: LOTES },
  { slug: "resumen", label: "Dashboard general (resumen)", grupo: "Soporte", destino: "/dashboard?vista=resumen" },
  { slug: "creador", label: "Creador (usuarios, asistencia)", grupo: "Soporte", destino: "/dashboard/creador" },
  { slug: "gestion-documentaria", label: "Gestión Documentaria", grupo: "Documentos", destino: "/documentos" },
  { slug: "conflictos", label: "Conflictos de sincronización (apps sin señal)", grupo: "Soporte", destino: "/soporte/conflictos" },
  { slug: "accesos", label: "Accesos al sistema (cuentas por persona)", grupo: "Soporte", destino: "/dashboard/accesos" },
];

export const accionesDe = (modulo: ModuloInicio): AccionInicio[] => (modulo === "soporte" ? ACCIONES_SOPORTE : ACCIONES_INICIO[modulo]);

/** Funciones de fabricación que la sucursal (Secocha) no tiene. */
const SOLO_PLANTA = new Set(["ingresar-equipo", "equipos-produccion", "crear-op", "orden-produccion", "validar-costos-produccion"]);

/** Pantallas de fabricación (Producción, OP, expedientes 26W): fuera de Secocha. */
export const esRutaProduccion = (path: string): boolean =>
  ["/produccion", "/dashboard/produccion", "/logistica/crear-op", "/erp/lotes", "/erp/expediente"].some((r) => path === r || path.startsWith(`${r}/`));

/** Las acciones que el usuario puede abrir: permiso del perfil y acceso a la pantalla de destino. */
export function accionesPermitidas(sesion: Sesion | null, modulo: ModuloInicio): AccionInicio[] {
  if (!sesion) return [];
  const permisos = permisosPlanta(sesion);
  return accionesDe(modulo).filter((a) => {
    if (a.externo) return true;
    // Ya dentro de Secocha: sin enlace a la Secocha antigua
    if (enSucursal()) {
      if (modulo === "soporte" && a.slug === "secocha") return false;
      // La bandeja "Requerimientos de Secocha" es de Ventas Arequipa: no va dentro de Secocha (Williams 2026-11-22)
      if (a.slug === "requerimientos-secocha" || a.slug === "reqs-de-secocha") return false;
      // Secocha solo vende, no fabrica (Williams 2026-11-17): sin Producción ni el flujo de OP / Expediente 26W
      if (modulo === "produccion" || a.grupo === EXP || a.fase || SOLO_PLANTA.has(a.slug)) return false;
    }
    if (a.requiere && !permisos[a.requiere]) return false;
    return puedeVer(sesion, (a.permiso ?? a.destino).split("?")[0]);
  });
}

/** URL del botón (lo que abre el botón, en la misma ventana): /{modulo}/{accion}?doc=26W-XXX. */
export function urlBoton(modulo: ModuloInicio, a: AccionInicio, doc?: string): string {
  if (a.externo) return a.destino;
  const base = modulo === "soporte" ? `/soporte/${a.slug}` : `${RUTA_INICIO[modulo]}/${a.slug}`;
  return doc ? `${base}?doc=${encodeURIComponent(doc)}` : base;
}

/**
 * Pantalla real de una acción, con los datos de la pestaña: `pestana` (módulo, para el encabezado Volver y el pie
 * Cancelar / Guardar y Cerrar), `accion` (título) y `doc` (código 26W). Con expediente, las fases abren su expediente.
 */
export function destinoDe(modulo: ModuloInicio, a: AccionInicio, doc?: string | null): string {
  const base = doc && a.destino === LOTES ? `/erp/expediente/${encodeURIComponent(doc)}` : a.destino;
  const url = new URL(base, "http://x");
  url.searchParams.set("pestana", modulo);
  url.searchParams.set("accion", a.slug);
  if (doc) url.searchParams.set("doc", doc);
  if (a.fase) url.searchParams.set("fase", String(a.fase));
  return `${url.pathname}${url.search}`;
}

/**
 * Flujo del expediente 26W en orden (Fase 1 → 8). Las fases del módulo usan su propia acción; las de otros módulos
 * abren el expediente en esa fase para seguirlo (cada módulo solo actúa en las suyas, ver ExpedienteView).
 */
export function fasesFlujo(modulo: ModuloInicio): AccionInicio[] {
  const propias = accionesDe(modulo).filter((a) => a.fase);
  return FASES.map((f) => propias.find((a) => a.fase === f) ?? accionFase(f));
}

const accionFase = (f: Fase): AccionInicio => ({ slug: `fase-${f}`, label: `${TITULO_FASE[f]} · Fase ${f} (${NOMBRE_PERFIL[RESPONSABLE[f]]})`, grupo: EXP, destino: LOTES, fase: f });

/** Fase de la que el módulo es responsable (la primera): su botón principal en el flujo. */
export const fasePrincipal = (modulo: ModuloInicio): Fase | undefined => FASES.find((f) => RESPONSABLE[f] === modulo);

export const GRUPO_EXPEDIENTE = EXP;

export const buscarAccion = (modulo: ModuloInicio, slug: string): AccionInicio | undefined => {
  // /logistica/crear-op: alias de "Crear OP · Fase 1"
  const a = accionesDe(modulo).find((x) => x.slug === (slug === "crear-op" ? "orden-produccion" : slug));
  if (a) return a;
  const f = Number(/^fase-([1-8])$/.exec(slug)?.[1]) as Fase;
  return f ? accionFase(f) : undefined;
};

export const esModuloInicio = (m: string | null | undefined): m is ModuloInicio => !!m && m in TITULO_INICIO;
