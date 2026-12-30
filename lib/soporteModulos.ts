// =====================================================================
// Tarjetas de módulos en el INICIO de SOPORTE (Williams 2026-12-08).
// Cada tarjeta muestra: nombre, para qué sirve, personas con acceso y activas (módulo principal + adicionales),
// configuración faltante y un nivel de riesgo de vulneración. Solo SOPORTE la ve (InicioModulo).
// Las reglas del riesgo son simples y se muestran en la tarjeta (ver `motivosRiesgo`):
//   +1  por cada cuenta activa cuyo módulo no tiene permisos por submódulo configurados (queda todo en edición)
//   +1  por cada cuenta pendiente de firma (acceso dado y sin contraseña creada)
//   +1  por cada cuenta suspendida o cesada que todavía tiene ese módulo asignado
//   +peso del módulo si hay alguna cuenta activa (Finanzas, Planilla y Secocha pesan 2; Gerencia 0 por ser solo lectura)
// Nivel: 0-1 Bajo · 2-4 Medio · 5 o más Alto.
// Lo calcula el navegador con los datos de listarAccesos (Edge gestionar-acceso); no se guarda nada nuevo.
// =====================================================================

import type { AccesoSistema } from "@/lib/accesos";
import { submodulosDeAcceso } from "@/lib/accesos";
import { AREA_DE_ACCESO, nombreArea, type AreaERP } from "@/lib/areas";
import { REGLAS } from "@/lib/puente";

/** Con qué áreas se comunica un módulo por el puente (lib/puente.ts). null = sede, sin buzón propio. */
export function comunicacionDe(modulo: string): { area: AreaERP; recibeDe: string[]; enviaA: string[] } | null {
  const area = AREA_DE_ACCESO[modulo];
  if (!area) return null;
  const internas = REGLAS.filter((r) => !r.entreSedes);
  const nombres = (l: string[]) => [...new Set(l)].map(nombreArea);
  return { area, recibeDe: nombres(internas.filter((r) => r.destino === area).map((r) => r.origen)), enviaA: nombres(internas.filter((r) => r.origen === area).map((r) => r.destino)) };
}

export type NivelRiesgo = "Bajo" | "Medio" | "Alto";

export interface DefinicionTarjeta {
  /** Valor del módulo en la cuenta (MODULOS_ACCESO). */
  id: string;
  nombre: string;
  /** Para qué sirve, en una frase. */
  resumen: string;
  /** Pantalla de inicio del módulo (lo que abre el botón). */
  home: string;
  /** Peso de riesgo del módulo (0 = solo lectura). */
  peso: number;
}

export const TARJETAS_MODULOS: DefinicionTarjeta[] = [
  { id: "finanzas", nombre: "Tesorería", resumen: "Pagos y gastos, cobranza, caja y bancos. Paga lo que Logística pide por OC. No ve libros ni estados financieros.", home: "/finanzas", peso: 2 },
  { id: "contabilidad", nombre: "Contabilidad", resumen: "Libros, cierre mensual, estados financieros, ratios, impuestos, activos, costos y presupuesto.", home: "/contabilidad", peso: 2 },
  { id: "planilla", nombre: "Planilla", resumen: "Trabajadores, contratistas, adelantos, cierre y pago de planilla (AFP/ONP y RH).", home: "/planilla", peso: 2 },
  { id: "logistica", nombre: "Logística", resumen: "Requerimientos por atender, cotizaciones, órdenes de compra, proveedores, transporte y catálogo de productos.", home: "/logistica", peso: 1 },
  { id: "almacen", nombre: "Almacén", resumen: "Pedidos internos, ingresos, stock, inventario, despachos y transferencias.", home: "/almacen", peso: 1 },
  { id: "produccion", nombre: "Producción", resumen: "Órdenes de producción en curso, costos de fabricación, tiempos por etapa y control de calidad. Crear OP está suspendido.", home: "/produccion", peso: 1 },
  { id: "ventas", nombre: "Comercial", resumen: "Ventas, precios de venta, clientes, CRM, cotizaciones y facturación electrónica.", home: "/ventas", peso: 1 },
  { id: "secocha", nombre: "Secocha", resumen: "Sede Secocha: administrador de sede con ventas, tesorería y almacén propios.", home: "/secocha", peso: 2 },
  { id: "abancay", nombre: "Abancay", resumen: "Sede Abancay: administrador de sede con ventas, tesorería y almacén propios. Empieza sin stock ni documentos.", home: "/abancay", peso: 2 },
  { id: "gerencia", nombre: "Gerencia", resumen: "Indicadores y estados financieros en solo lectura. No registra operaciones.", home: "/gerencia", peso: 0 },
];

export interface TarjetaModulo {
  def: DefinicionTarjeta;
  /** Cuentas activas (principal o adicional). */
  activas: number;
  /** Todas las cuentas con este módulo (cualquier estado). */
  total: number;
  pendientes: number;
  inactivas: number;
  sinPermisos: number;
  nombres: string[];
  ultimaModificacion: string | null;
  puntos: number;
  riesgo: NivelRiesgo;
  motivos: string[];
  /** Adicionales: cuentas que tienen este módulo como adicional (no como principal). */
  adicionales: number;
}

const tieneModulo = (a: AccesoSistema, id: string): boolean => a.modulo === id || (a.modulos_extra ?? []).includes(id);

export function nivelRiesgo(puntos: number): NivelRiesgo {
  if (puntos >= 5) return "Alto";
  if (puntos >= 2) return "Medio";
  return "Bajo";
}

export function calcularTarjetas(accesos: AccesoSistema[]): TarjetaModulo[] {
  return TARJETAS_MODULOS.map((def) => {
    const del = accesos.filter((a) => tieneModulo(a, def.id));
    const activos = del.filter((a) => a.estado === "activa");
    const pendientes = del.filter((a) => a.estado === "pendiente_firma");
    const inactivos = del.filter((a) => a.estado === "suspendida" || a.estado === "cesada");
    // Solo los módulos con botones de submódulo pueden tener permisos configurados (Secocha y Gerencia no)
    const configurable = submodulosDeAcceso(def.id).length > 0;
    const sinPermisos = configurable ? activos.filter((a) => !a.permisos_submodulos?.[def.id]).length : 0;
    const modificados = del.map((a) => a.modificado_at).sort();
    const ultimaModificacion = modificados.length ? modificados[modificados.length - 1] ?? null : null;

    const puntos = sinPermisos + pendientes.length + inactivos.length + (activos.length > 0 ? def.peso : 0);
    const motivos: string[] = [];
    if (sinPermisos) motivos.push(`${sinPermisos} ${sinPermisos === 1 ? "cuenta activa sin permisos por submódulo" : "cuentas activas sin permisos por submódulo"}`);
    if (pendientes.length) motivos.push(`${pendientes.length} ${pendientes.length === 1 ? "cuenta sin contraseña creada" : "cuentas sin contraseña creada"}`);
    if (inactivos.length) motivos.push(`${inactivos.length} ${inactivos.length === 1 ? "cuenta suspendida o cesada con este módulo" : "cuentas suspendidas o cesadas con este módulo"}`);

    return {
      def,
      activas: activos.length,
      total: del.length,
      pendientes: pendientes.length,
      inactivas: inactivos.length,
      sinPermisos,
      nombres: activos.map((a) => a.nombre_completo).sort((x, y) => x.localeCompare(y, "es")),
      ultimaModificacion,
      puntos,
      riesgo: nivelRiesgo(puntos),
      motivos,
      adicionales: del.filter((a) => a.modulo !== def.id).length,
    };
  });
}

/** Resumen de la empresa para la franja de arriba de las tarjetas. */
export function resumenAccesos(accesos: AccesoSistema[]) {
  return {
    total: accesos.length,
    activas: accesos.filter((a) => a.estado === "activa").length,
    pendientes: accesos.filter((a) => a.estado === "pendiente_firma").length,
    suspendidas: accesos.filter((a) => a.estado === "suspendida").length,
    cesadas: accesos.filter((a) => a.estado === "cesada").length,
  };
}
