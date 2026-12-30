// =====================================================================
// Arquitectura de 4 módulos (Williams, 2026-12-07): COMERCIAL, LOGÍSTICA (con Almacén dentro), PRODUCCIÓN y
// FINANZAS. Cada usuario pertenece a UN módulo (su rol / área asignada en Soporte › Accesos) y solo entra a las
// pantallas de ese módulo. SOPORTE entra a los 4. Sin React ni Supabase: lo usan el navegador y middleware.ts.
//
// Las rutas de cada módulo se suman a perfiles.modulos (no se quita ningún acceso que el perfil ya tenía), para que
// una cuenta nueva creada desde Accesos funcione aunque su perfil solo tenga la ruta del INICIO.
// =====================================================================

import type { Sesion } from "./permisos";
import { RUTAS_CONTABILIDAD, areaPrincipal, isAdmin, perfilPlanta } from "./permisosPlanta";

export type ModuloERP = "comercial" | "logistica" | "produccion" | "finanzas";

export interface DefModuloERP {
  titulo: string;
  /** INICIO del módulo (clave de lib/inicioModulos.ts y su ruta). */
  inicio: "ventas" | "logistica" | "produccion" | "finanzas";
  home: string;
  descripcion: string;
}

export const MODULOS_ERP: Record<ModuloERP, DefModuloERP> = {
  comercial: { titulo: "Comercial", inicio: "ventas", home: "/ventas", descripcion: "Ventas, precios, clientes, cotizaciones, facturas, guías y orden de despacho" },
  logistica: { titulo: "Logística y Almacén", inicio: "logistica", home: "/logistica", descripcion: "Requerimientos, proveedores, compras, transporte, stock y despacho" },
  produccion: { titulo: "Producción", inicio: "produccion", home: "/produccion", descripcion: "Órdenes de producción, tiempos, costos y control de calidad" },
  finanzas: { titulo: "Tesorería, Contabilidad y Planilla", inicio: "finanzas", home: "/finanzas", descripcion: "Pagos, contabilidad, cuentas por cobrar, planilla e impuestos" },
};

/** Orden en que se muestran los 4 módulos (fila de módulos de SOPORTE, Accesos). */
export const ORDEN_MODULOS_ERP: ModuloERP[] = ["comercial", "logistica", "produccion", "finanzas"];

/** Funciones nuevas en preparación (lib/funcionesNuevas.ts): cada módulo ve solo las suyas desde su INICIO. */
export const RUTA_FUNCIONES_NUEVAS = "/funciones-nuevas";

/** Pantallas de fabricación (expedientes 26W): las usan Logística, Producción, Finanzas y Almacén en sus fases. */
const EXPEDIENTES = ["/erp/lotes", "/erp/expediente"];

/**
 * Williams 2026-12-09: el CRM se oculta hasta terminarlo; solo SOPORTE lo ve y lo prueba.
 * Mientras sea true, ningún otro rol (ni Comercial) ve sus pantallas, su menú ni sus APIs.
 */
export const CRM_SOLO_SOPORTE = true;

/**
 * Williams 2026-12-30: el Expediente 26W se oculta hasta nuevo aviso; solo SOPORTE lo ve (botones, tarjetas y avisos).
 * No borra datos. Para volver a mostrarlo a todos: false.
 */
export const EXPEDIENTES_SOLO_SOPORTE = true;

/** ¿Se le muestra el Expediente 26W a este usuario? */
export const veExpedientes = (sesion: Sesion | null): boolean => !EXPEDIENTES_SOLO_SOPORTE || isAdmin(sesion);

/** ¿Es una pantalla del Expediente 26W? */
export const esRutaExpediente = (ruta: string): boolean => EXPEDIENTES.some((b) => dentro(ruta.split("?")[0], b));

/** ERP Comercial (CRM, competencia, WhatsApp, cotizaciones, fichas): parte del módulo Comercial. */
export const RUTAS_ERP_COMERCIAL = ["/erp/crm", "/erp/clientes", "/erp/comercial", "/erp/competencia", "/erp/cotizaciones", "/erp/precios", "/erp/equipos", "/erp/fichas", "/erp/whatsapp", "/erp/automatizaciones", "/erp/configuracion"];

/** Módulo al que pertenece el usuario según su rol. SOPORTE y GERENCIA no tienen uno (SOPORTE ve los 4). */
export function moduloERPDe(sesion: Sesion | null): ModuloERP | null {
  switch (perfilPlanta(sesion)) {
    case "ventas":
      return "comercial";
    case "logistica":
    case "almacen":
      return "logistica";
    case "produccion":
      return "produccion";
    case "finanzas":
      return "finanzas";
    default:
      return null;
  }
}

/**
 * Rutas que el módulo del usuario le abre. Dentro de un módulo, el rol puede ser más estrecho:
 * - Almacén (rol almacen) es parte de Logística pero no abre Tesorería/Compras (/dashboard/compras: pagos y gastos).
 * - Finanzas tiene tres áreas: Tesorería, Contabilidad y Planilla; cada una abre solo lo suyo.
 */
export function rutasDelModulo(sesion: Sesion | null): string[] {
  if (!sesion) return [];
  // Módulos adicionales (perfiles.roles_extra, Williams 2026-12-07): se suman las rutas de cada uno
  const extras = (sesion.rolesExtra ?? []).map((rol) => ({ ...sesion, rol, rolesExtra: [], moduloAsignado: undefined }));
  return [...new Set([sesion, ...extras].flatMap(rutasDeUnModulo))];
}

/** Módulos del usuario: el principal y los adicionales (sin repetir). */
export function modulosERPDe(sesion: Sesion | null): ModuloERP[] {
  if (!sesion) return [];
  const lista = [sesion.rol, ...(sesion.rolesExtra ?? [])].map((rol) => moduloERPDe({ ...sesion, rol, rolesExtra: [] }));
  return [...new Set(lista.filter((m): m is ModuloERP => !!m))];
}

function rutasDeUnModulo(sesion: Sesion | null): string[] {
  const m = moduloERPDe(sesion);
  if (!m || !sesion) return [];
  const rol = sesion.rol as string;
  switch (m) {
    case "comercial":
      return [
        "/ventas",
        "/dashboard/ventas",
        "/ventas/base-clientes",
        "/logistica/precios-venta",
        "/logistica/solicitudes-productos",
        "/logistica/catalogo-productos",
        ...(CRM_SOLO_SOPORTE ? [] : RUTAS_ERP_COMERCIAL),
        RUTA_FUNCIONES_NUEVAS,
      ];
    case "logistica":
      return [
        "/logistica",
        "/almacen",
        "/dashboard/almacen",
        ...(rol === "almacen" ? ["/dashboard/produccion"] : ["/dashboard/compras"]),
        ...EXPEDIENTES,
        RUTA_FUNCIONES_NUEVAS,
      ];
    case "produccion":
      return ["/produccion", "/dashboard/produccion", ...EXPEDIENTES, RUTA_FUNCIONES_NUEVAS];
    case "finanzas":
      // Tres áreas separadas (Williams 2026-12-30); el Panel Finanzas lo ven las tres
      switch (areaPrincipal(sesion)) {
        case "planilla":
          return ["/planilla", "/finanzas/panel", "/dashboard/planilla", RUTA_FUNCIONES_NUEVAS];
        case "contabilidad":
          return ["/contabilidad", "/finanzas/panel", ...RUTAS_CONTABILIDAD, "/dashboard/contable", RUTA_FUNCIONES_NUEVAS];
        default:
          return ["/finanzas", "/dashboard/compras", "/dashboard/contable", ...EXPEDIENTES, RUTA_FUNCIONES_NUEVAS];
      }
  }
}

const dentro = (ruta: string, base: string) => ruta === base || ruta.startsWith(`${base}/`);

/** ¿La ruta es parte del módulo del usuario? */
export const rutaEnSuModulo = (sesion: Sesion | null, ruta: string): boolean => rutasDelModulo(sesion).some((b) => dentro(ruta, b));

/** ¿Es una pantalla del ERP Comercial (/erp/crm…)? Las de expedientes 26W no lo son. */
export const esRutaErpComercial = (ruta: string): boolean => RUTAS_ERP_COMERCIAL.some((b) => dentro(ruta, b));
