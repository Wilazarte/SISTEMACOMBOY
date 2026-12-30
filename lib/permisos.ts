// =====================================================================
// Permisos por módulo, sin React ni Supabase: los usa el navegador
// (lib/auth.ts) y el servidor (middleware.ts) con las mismas reglas.
// =====================================================================

import { RUTA_NO_AUTORIZADO, homeAsignado, rutaDeSuArea, esSoporteReal, homePlantaDe, isAdmin, perfilPlanta, permisosPlanta } from "./permisosPlanta";
import { CRM_SOLO_SOPORTE, esRutaErpComercial, rutaEnSuModulo } from "./modulosERP";

/** Roles con permisos definidos en el ERP. Cualquier otro rol de la tabla perfiles se trata como solo lectura. */
export type RolAuth = "creador" | "tesoreria" | "almacen" | "planilla" | "gerencia" | "sucursal" | "ventas" | "contabilidad";

/** Dominio de los correos de Supabase Auth: en el login basta con escribir "tesoreria". */
export const DOMINIO = "comboyvid.local";

export interface Sesion {
  usuario: string;
  rol: RolAuth;
  nombre: string;
  /** Rutas permitidas; "*" = todos los módulos. */
  modulos: string[];
  soloLectura: boolean;
  /** Cargo del usuario (columna opcional perfiles.cargo). */
  cargo?: string;
  /** Nombre completo real (columna opcional perfiles.nombre_completo). */
  nombreCompleto?: string;
  /** Iniciales del avatar (perfiles.avatar_iniciales: AD, LC, JO, WL, MC). */
  iniciales?: string;
  /** Módulo asignado (perfiles.modulo_asignado: TODOS, FINANZAS, ALMACEN, LOGISTICA, PRODUCCION, VENTAS). */
  moduloAsignado?: string;
  /**
   * Permisos individuales de ESTE usuario (perfiles.permisos), excepciones a la regla "cada rol solo su módulo".
   * Ej.: "req.editar_almacen" = Tesorería puede editar los REQ de Almacén (Lizbeth, pedido de Williams 2026-11-17).
   */
  permisos?: string[];
  /**
   * Roles de los módulos ADICIONALES del usuario (perfiles.roles_extra, Williams 2026-12-07: un usuario puede entrar a
   * más de un módulo). El rol principal (rol) decide su INICIO; estos suman las pantallas de sus módulos.
   */
  rolesExtra?: RolAuth[];
  /** Nivel por submódulo (perfiles.permisos_submodulos, SQL 20270123): módulo → slug → edicion | lectura | ninguno. */
  permisosSubmodulos?: Record<string, Record<string, string>>;
}

/** INICIO de cada módulo del usuario (principal + adicionales): /logistica, /ventas, /finanzas… */
export function homesDe(sesion: Sesion | null): string[] {
  return [...new Set(porModulo(sesion).map(homeAsignado).filter((h): h is string => !!h))];
}

/**
 * La sesión vista como cada uno de sus módulos por separado (principal y adicionales). En los adicionales no aplica
 * modulo_asignado, que es solo del principal.
 */
export const porModulo = (sesion: Sesion | null): Sesion[] =>
  sesion ? [{ ...sesion, rolesExtra: [] }, ...(sesion.rolesExtra ?? []).map((rol) => ({ ...sesion, rol, rolesExtra: [], moduloAsignado: undefined }))] : [];

/** Rol principal + roles de los módulos adicionales. */
export const rolesDe = (sesion: Sesion | null): string[] => (sesion ? [sesion.rol as string, ...((sesion.rolesExtra ?? []) as string[])] : []);

/** Permiso individual de Tesorería para editar requerimientos de Almacén antes de revisarlos. */
export const PERMISO_EDITAR_REQ_ALMACEN = "req.editar_almacen";

/** ¿El usuario tiene este permiso individual (perfiles.permisos)? */
export const tienePermiso = (sesion: Sesion | null, permiso: string): boolean => !!sesion?.permisos?.includes(permiso);

/**
 * Permiso "editar_asistencia_creador": edición manual de DÍAS / TARD. en el Módulo Creador.
 * Roles: creador y admin (ADMINISTRADORA). La base aplica la misma regla en editar_asistencia_creador().
 */
const ROLES_EDITAR_ASISTENCIA = ["creador", "admin"];
export const RUTA_CREADOR = "/dashboard/creador";

export function puedeEditarAsistencia(sesion: Sesion | null): boolean {
  return !!sesion && !sesion.soloLectura && ROLES_EDITAR_ASISTENCIA.includes(sesion.rol);
}

/** Dashboard (resumen): creador, gerencia, tesorería / ventas y almacén. */
export const ROLES_DASHBOARD: RolAuth[] = ["creador", "gerencia", "tesoreria", "almacen"];
export const veDashboard = (sesion: Sesion | null): boolean => !!sesion && ROLES_DASHBOARD.includes(sesion.rol);

export function puedeVer(sesion: Sesion | null, ruta: string): boolean {
  if (!sesion) return false;
  if (ruta === "/dashboard") return true; // solo redirige al primer módulo permitido
  // Pestañas de los botones del INICIO SOPORTE (/soporte/{accion}): solo SOPORTE
  if (ruta === "/soporte" || ruta.startsWith("/soporte/")) return esSoporteReal(sesion);
  // Módulo Creador: por rol, no por módulos (gerencia tiene "*" pero no debe entrar)
  if (ruta === RUTA_CREADOR || ruta.startsWith(`${RUTA_CREADOR}/`)) return puedeEditarAsistencia(sesion);
  // Accesos al sistema (cuentas por persona, 2026-12-05): solo SOPORTE real. El administrador de Secocha ve todo el ERP
  // en modo Secocha, pero no administra cuentas (regla ADMIN = solo SOPORTE, auditoría 2026-12-07)
  if (ruta === "/dashboard/accesos" || ruta.startsWith("/dashboard/accesos/")) return esSoporteReal(sesion);
  // Producción: también Almacén (registra las órdenes de producción y el QC)
  if (ruta === RUTA_PRODUCCION || ruta.startsWith(`${RUTA_PRODUCCION}/`)) if (rolesDe(sesion).includes("almacen")) return true;
  if (ruta === RUTA_NO_AUTORIZADO) return true;
  // Configuración › Temas de color: todos (cada uno su tema; SOPORTE además el global, por módulo y por usuario)
  if (ruta === RUTA_CONFIGURACION || ruta.startsWith(`${RUTA_CONFIGURACION}/`)) return true;
  // Gestión Documentaria (/documentos): entra todo perfil, también GERENCIA; cada uno ve solo sus documentos o los que
  // tienen permiso explícito para su rol (lo decide la base: SQL 20261204_gestion_documentaria.sql, gd_nivel)
  if (ruta === RUTA_DOCUMENTOS || ruta.startsWith(`${RUTA_DOCUMENTOS}/`)) return true;
  // Puente entre módulos (/puente, 2026-12-07): entra todo perfil; la base decide qué ve y qué puede enviar cada módulo
  // (SQL 20270115_puente_modulos.sql: puente_reglas, puente_enviar). GERENCIA solo mira.
  if (ruta === RUTA_PUENTE || ruta.startsWith(`${RUTA_PUENTE}/`)) return true;
  // GERENCIA es visor (pedido de Williams, 2026-10-29): solo su Dashboard Gerencia, ningún módulo;
  // las reuniones y el chat grupal están dentro de /gerencia
  if (sesion.rol === "gerencia") return ruta === RUTA_GERENCIA || ruta.startsWith(`${RUTA_GERENCIA}/`);
  // Arquitectura de 4 módulos (Williams 2026-12-07): las pantallas del módulo asignado al usuario (Comercial, Logística
  // con Almacén, Producción o Finanzas) se abren aunque su perfil antiguo no las tenga en perfiles.modulos
  // Tesorería, Contabilidad y Planilla separadas (Williams 2026-12-30): cada área abre solo sus pantallas, aunque su perfil
  // antiguo tenga las rutas de las otras en perfiles.modulos
  if (!rutaDeSuArea(sesion, ruta)) return false;
  // Secocha (Williams 2026-12-08): sin CRM ni WhatsApp; su Comercial es solo ventas, clientes, cotizaciones, NP, comprobantes y guías
  if (sesion.rol === "sucursal" && esRutaErpComercial(ruta)) return false;
  // Logística y Almacén separados (Williams 2026-12-30): cada INICIO es solo de quien tiene ese módulo (principal o
  // adicional). Las pantallas de trabajo compartidas siguen con la regla de abajo.
  if (ruta === "/logistica" || ruta === "/almacen") {
    const homes = homesDe(sesion);
    if (homes.length > 0 && !homes.includes(ruta)) return false;
  }
  if (rutaEnSuModulo(sesion, ruta)) return true;
  // Dashboard Gerencia: además de GERENCIA (arriba), solo SOPORTE
  if (ruta === RUTA_GERENCIA || ruta.startsWith(`${RUTA_GERENCIA}/`)) return isAdmin(sesion);
  // Expedientes 26W (/erp/lotes, /erp/expediente/…): el flujo pasa por las 4 áreas de la planta; cada una actúa solo en sus fases.
  // VENTAS no participa del flujo de fabricación (Williams, 2026-11-16: módulo propio solo de ventas)
  // ERP Comercial (/erp/crm, /erp/competencia, /erp/whatsapp…): es del módulo Comercial (regla de arriba) y de SOPORTE
  // APIs del ERP Comercial (/erp/api/*, Williams 2026-12-09): solo el Comercial de Arequipa (módulo principal ventas) y SOPORTE.
  // Antes la regla genérica de /erp dejaba pasar a Logística, Almacén, Producción y Finanzas (hallazgo 1 del reporte).
  if (ruta === "/erp/api" || ruta.startsWith("/erp/api/")) return isAdmin(sesion) || (!CRM_SOLO_SOPORTE && perfilPlanta(sesion) === "ventas");
  if (esRutaErpComercial(ruta)) return isAdmin(sesion);
  if (ruta === RUTA_ERP || ruta.startsWith(`${RUTA_ERP}/`)) {
    const p = perfilPlanta(sesion);
    return !!p && p !== "gerencia" && p !== "ventas";
  }
  // Ventas es un módulo aparte (Williams, 2026-11-16): Logística ya no entra a /dashboard/ventas aunque su perfil
  // antiguo lo tenga en perfiles.modulos (el SQL 20261127_modulo_ventas.sql también se lo quita)
  if ((ruta === "/dashboard/ventas" || ruta.startsWith("/dashboard/ventas/")) && perfilPlanta(sesion) === "logistica") return false;
  // Catálogo de Productos vive en Logística (Williams 2026-12-01), pero Almacén también lo ve (solo esa pantalla)
  if (sesion.rol === "almacen" && ruta.startsWith("/logistica/catalogo-productos")) return true;
  // Homes de la planta: solo SOPORTE entra a todas; los moduladores (Finanzas, Logística, Almacén, Producción, Ventas) solo a la suya
  const homePlanta = homePlantaDe(ruta);
  const perfil = perfilPlanta(sesion);
  if (homePlanta && perfil && perfil !== "soporte") return permisosPlanta(sesion).canViewOtherModules || homesDe(sesion).includes(homePlanta);
  // Homes de la planta (/almacen, /finanzas, /produccion): quien puede abrir el módulo de trabajo
  const home = Object.keys(HOMES_PLANTA).find((h) => ruta === h || ruta.startsWith(`${h}/`));
  if (home) return HOMES_PLANTA[home].some((r) => puedeVer(sesion, r));
  // Logística Planta (/logistica): los roles con Dashboard, o quien lo tenga en perfiles.modulos
  if (ruta === RUTA_LOGISTICA || ruta.startsWith(`${RUTA_LOGISTICA}/`)) if (veDashboard(sesion)) return true;
  // Secocha (sistema aparte, /secocha): solo quien tiene /secocha en perfiles.modulos (o "*", o es creador)
  if (ruta === RUTA_SUCURSAL || ruta.startsWith(`${RUTA_SUCURSAL}/`)) return tieneSecocha(sesion);
  return sesion.modulos.some((m) => {
    const mod = m === RUTA_SUCURSAL_ANTIGUA ? RUTA_SUCURSAL : m; // perfiles con el módulo antiguo /sucursal
    return mod === "*" || ruta === mod || ruta.startsWith(`${mod}/`);
  });
}

export const RUTA_PRODUCCION = "/dashboard/produccion";
/** Configuración (temas de color, 2026-11-22). */
export const RUTA_CONFIGURACION = "/configuracion";
/** Gestión Documentaria auditada (módulo independiente). */
export const RUTA_DOCUMENTOS = "/documentos";
/** Puente entre módulos (solicitudes y órdenes con límites). */
export const RUTA_PUENTE = "/puente";
/** Flujo v3.0: tablero de expedientes 26W y expediente por código. */
export const RUTA_ERP = "/erp";
/** Dashboard Gerencia (War Room): GERENCIA y SOPORTE. */
export const RUTA_GERENCIA = "/gerencia";
/** Logística Planta: home de compras / ventas nacionales y agencias (solo lectura de los demás módulos). */
export const RUTA_LOGISTICA = "/logistica";
/** Módulo Ventas (separado de Logística el 2026-11-16): INICIO /ventas, pantallas en /dashboard/ventas. */
export const RUTA_VENTAS = "/ventas";
/** Homes de la planta -> módulos de trabajo que habilitan verlas. */
const HOMES_PLANTA: Record<string, string[]> = {
  "/almacen": ["/dashboard/almacen"],
  "/finanzas": ["/dashboard/compras", "/dashboard/planilla", "/dashboard/contable"],
  "/contabilidad": ["/dashboard/contable"],
  "/planilla": ["/dashboard/planilla"],
  "/produccion": ["/dashboard/produccion"],
  "/ventas": ["/dashboard/ventas"],
};
/** Módulo Secocha (sucursal): app aparte con su propio login (/secocha/login). Arequipa es la Planta Principal (el ERP). */
export const RUTA_SUCURSAL = "/secocha";
export const RUTA_LOGIN_SUCURSAL = "/secocha/login";
/** Dirección anterior: redirige a /secocha (next.config.mjs). */
export const RUTA_SUCURSAL_ANTIGUA = "/sucursal";

/** ¿Puede abrir este enlace? Como puedeVer, pero mira también la pestaña (?tab=): libros solo Contabilidad, etc. */
export const puedeAbrir = (sesion: Sesion | null, href: string): boolean => {
  const ruta = href.split(/[?#]/)[0];
  if (!rutaDeSuArea(sesion, href)) return false;
  // La Planilla vive en una pestaña de /dashboard/compras: quien solo tiene Planilla abre esa y ninguna otra
  if (ruta === "/dashboard/compras" && /[?&]tab=planilla(&|$)/.test(href)) return puedeVer(sesion, "/dashboard/planilla");
  return puedeVer(sesion, ruta);
};

/** Tesorería / Compras: también entra quien solo tiene Planilla (ve solo esa pestaña). */
export const veTesoreria = (sesion: Sesion | null): boolean => puedeVer(sesion, "/dashboard/compras") || puedeVer(sesion, "/dashboard/planilla");

/** Módulos del perfil con el antiguo /sucursal leído como /secocha. */
const modulosDe = (sesion: Sesion): string[] => sesion.modulos.map((m) => (m === RUTA_SUCURSAL_ANTIGUA ? RUTA_SUCURSAL : m));

/** Ve el módulo Secocha: tiene "/secocha" (o "*") en perfiles.modulos, o es creador. Sin eso no se muestra. */
export const tieneSecocha = (sesion: Sesion | null): boolean =>
  !!sesion && (sesion.rol === "creador" || modulosDe(sesion).some((m) => m === "*" || m === RUTA_SUCURSAL));

/** Usuario solo de Secocha (modulos = ["/secocha"], ej. sucsecocha): entra directo a /secocha, nunca al ERP. */
export const soloSecocha = (sesion: Sesion | null): boolean => {
  if (!sesion || sesion.rol === "creador") return false;
  const mods = modulosDe(sesion);
  return (mods.length > 0 && mods.every((m) => m === RUTA_SUCURSAL)) || (sesion.rol === "sucursal" && !mods.includes("*"));
};


/** Roles que dan acceso a cada módulo (espejo de public.puede_editar_modulo en SQL, 20270132 y 20270206). */
const ROLES_DE_MODULO: Record<string, string[]> = {
  logistica: ["logistica", "almacen"],
  almacen: ["almacen"],
  finanzas: ["tesoreria", "contabilidad", "planilla", "finanzas"],
  produccion: ["produccion"],
  ventas: ["ventas"],
};

/**
 * ¿Puede corregir el stock de almacén (cantidades) y editar productos del almacén? (Williams 2026-12-23: a los usuarios
 * con acceso a Logística). Logística (principal o adicional) y Almacén; creador siempre. Solo lectura o "Ninguno" en
 * Logística (Soporte, Usuarios y accesos) lo bloquea.
 */
export function puedeEditarAlmacen(sesion: Sesion | null): boolean {
  if (!sesion || sesion.soloLectura) return false;
  if (sesion.rol === "creador") return true;
  if (rolesDe(sesion).includes("almacen")) return true;
  return puedeEditarModulo(sesion, "logistica");
}

/**
 * ¿Puede EDITAR en este módulo? (Williams 2026-12-10: la única restricción es la que Soporte da en Usuarios y accesos).
 * Edición explícita en un submódulo = sí. Solo lectura / Ninguno configurado y sin Edición = no. Sin configurar = el rol
 * principal o adicional del módulo. Soporte (creador/admin) siempre. Sin el espejo SQL no hay regla única.
 */
export function puedeEditarModulo(sesion: Sesion | null, modulo: string): boolean {
  if (!sesion || sesion.soloLectura) return false;
  if (sesion.rol === "creador") return true;
  const niveles = Object.values(sesion.permisosSubmodulos?.[modulo] ?? {});
  if (niveles.includes("edicion")) return true;
  if (niveles.some((n) => n === "lectura" || n === "ninguno")) return false;
  return rolesDe(sesion).some((r) => (ROLES_DE_MODULO[modulo] ?? []).includes(r));
}
