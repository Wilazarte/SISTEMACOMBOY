// Perfil de la planta y lo que puede hacer cada uno (pedido de Williams, 2026-10-29).
// Se usa en las homes de la planta (/logistica, /almacen, /finanzas, /produccion) para mostrar u ocultar
// acciones. Los módulos de trabajo (Ventas, Tesorería…) siguen con sus permisos de siempre.

import type { Sesion } from "./permisos";

/** gerencia: visor general (Dashboard Gerencia /gerencia), no es admin ni opera. */
export type PerfilPlanta = "soporte" | "logistica" | "almacen" | "finanzas" | "produccion" | "ventas" | "gerencia";

/**
 * ADMIN = únicamente SOPORTE (regla de Williams, 2026-10-29). En la BD SOPORTE es el rol "creador"
 * (se muestra como SOPORTE); también se acepta un rol "soporte" si se crea. Nadie más es admin.
 */
export const isAdmin = (sesion: Sesion | null): boolean => {
  const rol = sesion?.rol as string | undefined;
  return rol === "creador" || rol === "soporte";
};

/**
 * Administrador de Secocha (Williams 2026-11-17): Secocha no tiene perfiles separados; su administrador
 * (rol "sucursal" con módulos ["*"]) ve TODO el ERP, en modo Secocha (solo datos de Secocha, RLS sede_isolation).
 * No es SOPORTE: no entra a /soporte ni administra usuarios.
 */
export const esAdminSede = (sesion: Sesion | null): boolean => sesion?.rol === "sucursal" && (sesion.modulos ?? []).includes("*");
/** SOPORTE real (dueño del sistema). */
export const esSoporteReal = (sesion: Sesion | null): boolean => {
  const rol = sesion?.rol as string | undefined;
  return rol === "creador" || rol === "soporte";
};

/** Todo el que no es SOPORTE es modulador: solo ve su módulo. */
/** El administrador de Secocha no es SOPORTE, pero tampoco es un modulador: ve el ERP completo en modo Secocha. */
export const isModulador = (sesion: Sesion | null): boolean => !!sesion && !isAdmin(sesion) && !esAdminSede(sesion);

/**
 * - soporte: solo isAdmin (SOPORTE).
 * - moduladores: logistica, almacen, finanzas (tesorería, planilla), produccion, ventas.
 * Los roles logistica / finanzas / produccion / ventas se reconocen si existen en la tabla perfiles.
 */
export function perfilPlanta(sesion: Sesion | null): PerfilPlanta | null {
  if (!sesion) return null;
  const rol = sesion.rol as string;
  // El administrador de Secocha conserva el perfil de SOPORTE dentro de su sede (no es admin del sistema).
  if (isAdmin(sesion) || esAdminSede(sesion)) return "soporte";
  if (rol === "gerencia") return "gerencia";
  if (rol === "logistica") return "logistica";
  if (rol === "almacen") return "almacen";
  if (rol === "produccion") return "produccion";
  if (rol === "ventas") return "ventas";
  if (rol === "tesoreria" || rol === "contabilidad" || rol === "planilla" || rol === "finanzas") return "finanzas";
  return null;
}

/**
 * INICIO asignado a un modulador (perfiles.modulo_asignado / rol): /logistica, /almacen, /finanzas, /produccion, /ventas o /gerencia.
 * SOPORTE no tiene uno fijo (entra a todo): null. El middleware y el login llevan ahí a cada usuario.
 */
export function homeAsignado(sesion: Sesion | null): string | null {
  const p = perfilPlanta(sesion);
  if (p === "finanzas") return HOME_AREA[areaPrincipal(sesion) ?? "finanzas"];
  return p && p !== "soporte" ? HOME_PERFIL[p] : null;
}

// ---------------------------------------------------------------------
// Finanzas separada en tres áreas (Williams 2026-12-30): Tesorería mueve el dinero, Contabilidad registra e informa,
// Planilla paga al personal. Cada una tiene su INICIO y su menú; quien hace más de una lleva las otras como adicionales.
// ---------------------------------------------------------------------

/** "finanzas" es Tesorería (se conserva la clave para no tocar las cuentas ni los enlaces que ya existen). */
export type AreaFinanzas = "finanzas" | "contabilidad" | "planilla";

export const HOME_AREA: Record<AreaFinanzas, string> = { finanzas: "/finanzas", contabilidad: "/contabilidad", planilla: "/planilla" };
export const NOMBRE_AREA: Record<AreaFinanzas, string> = { finanzas: "TESORERIA", contabilidad: "CONTABILIDAD", planilla: "PLANILLA" };

function areaDeRol(rol: string, moduloAsignado?: string): AreaFinanzas | null {
  if (rol === "planilla") return "planilla";
  if (rol === "contabilidad") return "contabilidad";
  // En la base, Contabilidad como módulo principal usa el rol "tesoreria" (mismas políticas) con modulo_asignado CONTABILIDAD
  if (rol === "tesoreria" || rol === "finanzas") return (moduloAsignado ?? "").toUpperCase() === "CONTABILIDAD" ? "contabilidad" : "finanzas";
  return null;
}

/** Área del módulo principal del usuario (null si no es de Finanzas). */
export const areaPrincipal = (sesion: Sesion | null): AreaFinanzas | null => (sesion ? areaDeRol(sesion.rol as string, sesion.moduloAsignado) : null);

/** Áreas de Finanzas del usuario: principal y adicionales. SOPORTE y el administrador de sede tienen las tres. */
export function areasFinanzas(sesion: Sesion | null): AreaFinanzas[] {
  if (!sesion) return [];
  if (perfilPlanta(sesion) === "soporte") return ["finanzas", "contabilidad", "planilla"];
  const lista = [areaPrincipal(sesion), ...(sesion.rolesExtra ?? []).map((r) => areaDeRol(r as string))];
  return [...new Set(lista.filter((a): a is AreaFinanzas => !!a))];
}

export const tieneArea = (sesion: Sesion | null, area: AreaFinanzas): boolean => areasFinanzas(sesion).includes(area);

/** Pantallas que son solo de Contabilidad aunque su ruta empiece con /finanzas. */
export const RUTAS_CONTABILIDAD = ["/finanzas/costos-produccion", "/finanzas/real-vs-presupuesto", "/finanzas/r/cierre-mensual", "/finanzas/r/calendario-tributario", "/finanzas/r/presupuesto-area"];

/** Pestañas de /dashboard/contable que sí usa Tesorería (caja y bancos). Libros, estados financieros y ratios, no. */
export const PESTANAS_CAJA = ["flujo", "estados", "ingresos"];

/**
 * ¿Le corresponde esta pantalla según su área de Finanzas? Quien no tiene ninguna área de Finanzas no se limita aquí
 * (sigue con las reglas de su módulo). Acepta la ruta con ?tab=.
 */
export function rutaDeSuArea(sesion: Sesion | null, href: string): boolean {
  const areas = areasFinanzas(sesion);
  if (areas.length === 0) return true;
  const [ruta = "", query = ""] = href.split("#")[0].split("?");
  const en = (base: string) => ruta === base || ruta.startsWith(`${base}/`);
  if (en("/dashboard/planilla")) return areas.includes("planilla");
  if (RUTAS_CONTABILIDAD.some(en)) return areas.includes("contabilidad");
  const tab = new URLSearchParams(query).get("tab");
  if (ruta === "/dashboard/contable" && query && !areas.includes("contabilidad")) return !!tab && PESTANAS_CAJA.includes(tab);
  if (ruta === "/dashboard/compras" && tab === "planilla") return areas.includes("planilla");
  return true;
}

/**
 * Williams 2026-12-30: crear órdenes de producción queda SUSPENDIDO para todos (también SOPORTE) hasta reordenar el flujo
 * de trabajo de la empresa. Las OP ya creadas se siguen viendo y trabajando. Para reactivar: false.
 */
export const OP_SUSPENDIDA = true;
export const AVISO_OP_SUSPENDIDA = "La creación de órdenes de producción está suspendida hasta reordenar el flujo de trabajo.";

/** Emitir Orden de Producción: solo LOGISTICA y SOPORTE (Williams, 2026-10-30). Producción ejecuta, no emite. */
export const puedeEmitirOP = (sesion: Sesion | null): boolean => {
  const p = perfilPlanta(sesion);
  return !OP_SUSPENDIDA && !!sesion && !sesion.soloLectura && (p === "soporte" || p === "logistica");
};

/** Iniciales del avatar: perfiles.avatar_iniciales, o la primera letra de las dos primeras palabras del nombre. */
export function inicialesDe(nombre: string, iniciales?: string): string {
  if (iniciales?.trim()) return iniciales.trim().toUpperCase().slice(0, 3);
  const p = nombre.trim().split(/\s+/).filter(Boolean);
  return (p.length > 1 ? p[0][0] + p[1][0] : (p[0] ?? "").slice(0, 2)).toUpperCase();
}

export interface PermisosPlanta {
  /** Emitir factura / boleta (Ventas › Comprobantes). Solo VENTAS y SOPORTE (Ventas ya no es de Logística, 2026-11-16). */
  canEmitFactura: boolean;
  /** Ver facturas, IGV, balance y PDT (solo lectura). */
  canViewFacturas: boolean;
  /** Emitir guía de remisión (Almacén › Órdenes de despacho). */
  canEmitGuia: boolean;
  /** Botón "Mundo Ventas" (/mundo-ventas → Ventas). */
  canAccessMundoVentas: boolean;
  /**
   * Ve los accesos rápidos a los 4 módulos (Logística, Almacén, Finanzas, Producción) y navega entre sus homes.
   * Solo SOPORTE (isAdmin). Los moduladores (Finanzas, Logística, Almacén, Producción…) solo su módulo.
   */
  canViewOtherModules: boolean;
}

const NINGUNO: PermisosPlanta = { canEmitFactura: false, canViewFacturas: false, canEmitGuia: false, canAccessMundoVentas: false, canViewOtherModules: false };

const PERMISOS: Record<PerfilPlanta, PermisosPlanta> = {
  soporte: { canEmitFactura: true, canViewFacturas: true, canEmitGuia: true, canAccessMundoVentas: true, canViewOtherModules: true },
  // Logística ya no es dueña de Ventas (módulo propio desde 2026-11-16): sigue emitiendo guías de remisión
  logistica: { ...NINGUNO, canEmitGuia: true },
  ventas: { canEmitFactura: true, canViewFacturas: true, canEmitGuia: false, canAccessMundoVentas: true, canViewOtherModules: false },
  finanzas: { ...NINGUNO, canViewFacturas: true },
  almacen: { ...NINGUNO, canEmitGuia: true },
  produccion: NINGUNO,
  gerencia: NINGUNO,
};

export const permisosPlanta = (sesion: Sesion | null): PermisosPlanta => {
  const p = perfilPlanta(sesion);
  return p ? PERMISOS[p] : NINGUNO;
};

/** Ruta del botón Mundo Ventas (redirige al INICIO VENTAS /ventas, ver next.config.mjs). */
export const RUTA_MUNDO_VENTAS = "/mundo-ventas";

/** Cómo se muestra cada perfil en el encabezado: avatar = 2 primeras letras de `label`. */
export const ETIQUETA_PERFIL: Record<PerfilPlanta, { label: string; titulo: string; badge?: string }> = {
  soporte: { label: "SOPORTE", titulo: "SOPORTE (Dueño) · acceso a todos los módulos", badge: "Soporte Dueño" },
  logistica: { label: "LOGISTICA", titulo: "Logística · compras, proveedores y transporte" },
  ventas: { label: "COMERCIAL", titulo: "Comercial · ventas, precios, clientes y cobranza" },
  almacen: { label: "ALMACEN", titulo: "Almacén · dentro del módulo Logística" },
  finanzas: { label: "TESORERIA", titulo: "Finanzas · acceso solo a su módulo" },
  produccion: { label: "PRODUCCION", titulo: "Producción · acceso solo a su módulo" },
  gerencia: { label: "GERENCIA", titulo: "Gerencia · visor general (solo lectura)", badge: "Visor General" },
};

/** Etiqueta del usuario en el encabezado: en Finanzas dice su área (Tesorería, Contabilidad o Planilla). */
export function etiquetaDe(sesion: Sesion | null): { label: string; titulo: string; badge?: string } | undefined {
  const p = perfilPlanta(sesion);
  if (!p) return undefined;
  const area = p === "finanzas" ? areaPrincipal(sesion) : null;
  return area ? { ...ETIQUETA_PERFIL[p], label: NOMBRE_AREA[area] } : ETIQUETA_PERFIL[p];
}

/** Home de cada perfil de la planta (solo SOPORTE entra a todas). */
export const HOME_PERFIL: Record<Exclude<PerfilPlanta, "soporte">, string> = {
  logistica: "/logistica",
  // Almacén tiene su propio INICIO, separado de Logística (Williams 2026-12-30)
  almacen: "/almacen",
  finanzas: "/finanzas",
  produccion: "/produccion",
  ventas: "/ventas",
  gerencia: "/gerencia",
};

/** Home de la planta a la que pertenece una ruta (/logistica/agencias → /logistica). */
/** Todas las homes de la planta. /almacen sigue siendo una home (INICIO Almacén) aunque Almacén entre por Logística. */
const HOMES_PLANTA = [...new Set([...Object.values(HOME_PERFIL), ...Object.values(HOME_AREA)])];

export const homePlantaDe = (ruta: string): string | undefined => HOMES_PLANTA.find((h) => ruta === h || ruta.startsWith(`${h}/`));

export const RUTA_NO_AUTORIZADO = "/no-autorizado";
