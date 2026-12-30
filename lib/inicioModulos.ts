// INICIO de cada módulo (ERP v3.0, pedido de Williams 2026-10-30): sin menús, cada función del sistema es un
// botón que abre /{modulo}/{accion}?doc=26W-XXX en la misma ventana. Este catálogo es la única lista de botones:
// cada acción apunta a una pantalla que YA existe (pestaña ?tab= de los módulos de trabajo, secciones de Logística
// o el expediente 26W). Las funciones nuevas aprobadas el 2026-12-07 que aún no tienen pantalla abren su ficha
// (lib/funcionesNuevas.ts, marcadas "en preparación").

import type { Sesion } from "./auth";
import { puedeAbrir, rolesDe } from "./permisos";
import { CRM_SOLO_SOPORTE, esRutaErpComercial, esRutaExpediente, veExpedientes } from "./modulosERP";
import { OP_SUSPENDIDA, areasFinanzas, isAdmin, perfilPlanta } from "./permisosPlanta";
import { permisosPlanta, type AreaFinanzas, type PermisosPlanta } from "./permisosPlanta";
import { enSucursal } from "./storage";
import { getSucursalActual } from "./sucursalActual";
import { FASES, NOMBRE_PERFIL, RESPONSABLE, TITULO_FASE, type Fase } from "./expedientes";
import { FUNCIONES_NUEVAS, type FuncionNueva, type ModuloFuncionNueva } from "./funcionesNuevas";

export type ModuloInicio = "logistica" | "almacen" | "finanzas" | "contabilidad" | "planilla" | "produccion" | "ventas" | "soporte";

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
  /** Función nueva en preparación (lib/funcionesNuevas.ts). */
  nueva?: boolean;
}

export const TITULO_INICIO: Record<ModuloInicio, string> = {
  logistica: "LOGISTICA",
  almacen: "ALMACEN",
  // "finanzas" es Tesorería: Finanzas se separó en tres menús (Williams 2026-12-30)
  finanzas: "TESORERIA",
  contabilidad: "CONTABILIDAD",
  planilla: "PLANILLA",
  produccion: "PRODUCCION",
  ventas: "COMERCIAL",
  soporte: "SOPORTE",
};

/** INICIO de cada módulo (primera pantalla). SOPORTE entra por /dashboard. */
export const RUTA_INICIO: Record<ModuloInicio, string> = {
  logistica: "/logistica",
  almacen: "/almacen",
  finanzas: "/finanzas",
  contabilidad: "/contabilidad",
  planilla: "/planilla",
  produccion: "/produccion",
  ventas: "/ventas",
  soporte: "/dashboard",
};

/** Sala del chat grupal / reunión de cada módulo (mismos nombres que usaba el panel derecho). */
export const SALA_MODULO: Record<ModuloInicio, string> = {
  logistica: "Logística",
  almacen: "Almacén",
  // Las tres áreas de Finanzas comparten la sala que ya existe
  finanzas: "Finanzas",
  contabilidad: "Finanzas",
  planilla: "Finanzas",
  produccion: "Producción",
  ventas: "Comercial",
  soporte: "Soporte",
};

/** Módulo de los avisos en la base: las tres áreas de Finanzas comparten FINANZAS. */
export const claveAvisos = (m: ModuloInicio): string => m.toUpperCase();

const EXP = "Expediente 26W (flujo de 8 fases)";
const LOTES = "/erp/lotes";

const C = "/dashboard/compras";
const V = "/dashboard/ventas";
const A = "/dashboard/almacen";
const K = "/dashboard/contable";
const P = "/dashboard/produccion";

// Arquitectura de 4 módulos (Williams 2026-12-07): COMERCIAL (clave "ventas", ruta /ventas), LOGÍSTICA Y ALMACÉN
// (clave "logistica"; Almacén vive dentro), PRODUCCIÓN y FINANZAS. Los grupos son los ítems aprobados y cada botón un
// subítem. Una función tiene UN dueño: se quitaron los botones repetidos entre módulos (REQ, cotizaciones y OC son de
// Logística; Finanzas paga; clientes y precios son de Comercial). El INICIO /almacen sigue igual para el rol almacen.
// Las funciones nuevas en preparación (lib/funcionesNuevas.ts) se agregan al final de su grupo.
const ACCIONES_BASE: Record<Exclude<ModuloInicio, "soporte" | "contabilidad" | "planilla">, AccionInicio[]> = {
  logistica: [
    { slug: "expedientes", label: "Expedientes 26W · Tablero de lotes", grupo: EXP, destino: LOTES },
    { slug: "crear-op", label: "Crear OP · lote mixto · Fase 1", grupo: EXP, destino: "/logistica/crear-op", fase: 1 },
    { slug: "validar-stock", label: "Validar Stock y Acta de Entrega de Materiales · Fase 3", grupo: EXP, destino: LOTES, fase: 3 },
    { slug: "cotizacion-oc", label: "Cotización y OC del REQ · Fase 4", grupo: EXP, destino: LOTES, fase: 4 },
    { slug: "transporte", label: "Registrar Transporte · Fase 6", grupo: EXP, destino: LOTES, fase: 6 },
    { slug: "acta-entrega-completa", label: "Recepción y Acta de Entrega Completa · Fase 7", grupo: EXP, destino: LOTES, fase: 7 },

    { slug: "nuevo-requerimiento", label: "Nuevo requerimiento", grupo: "Requerimientos", destino: `${A}?tab=nuevo` },
    { slug: "requerimientos", label: "Requerimientos emitidos", grupo: "Requerimientos", destino: `${A}?tab=lista` },
    { slug: "nuevos-req", label: "Requerimientos por revisar (aceptar, observar, rechazar)", grupo: "Requerimientos", destino: `${C}?tab=nuevos` },
    { slug: "listas-proveedor", label: "Requerimientos por proveedor (listas)", grupo: "Requerimientos", destino: `${C}?tab=listas` },
    { slug: "reqs-de-secocha", label: "REQ de Secocha (atender desde Arequipa)", grupo: "Requerimientos", destino: `${A}?tab=secocha` },
    { slug: "antecedentes", label: "REQ procesados (antecedentes)", grupo: "Requerimientos", destino: `${C}?tab=antecedentes` },

    { slug: "base-proveedores", label: "Base de proveedores", grupo: "Proveedores y compras", destino: "/logistica/base-proveedores" },
    { slug: "cotizaciones", label: "Cotizaciones de proveedores", grupo: "Proveedores y compras", destino: `${C}?tab=cotizaciones` },
    { slug: "ordenes-oc-os", label: "Órdenes de compra y servicio (la OC es la solicitud de pago)", grupo: "Proveedores y compras", destino: `${C}?tab=ordenes` },
    { slug: "solicitud-pago", label: "Estado de pago de mis OC (Finanzas)", grupo: "Proveedores y compras", destino: "/logistica/pagos-oc" },
    { slug: "gastos-pagados", label: "Registrar gastos pagados", grupo: "Proveedores y compras", destino: "/logistica/gastos-pagados" },
    { slug: "facturas-compra", label: "Facturas de compra", grupo: "Proveedores y compras", destino: `${C}?tab=facturas` },
    { slug: "solicitudes-productos", label: "Solicitudes de productos nuevos (de Comercial)", grupo: "Proveedores y compras", destino: "/logistica/solicitudes-productos" },

    { slug: "cotizar-flete", label: "Cotizar flete", grupo: "Transporte y flete", destino: "/logistica/cotizar-flete" },
    { slug: "agencias", label: "Agencias (Marvisur · Grael · Shalom)", grupo: "Transporte y flete", destino: "/logistica/agencias" },
    { slug: "guia-sunat", label: "Guía SUNAT de transportista", grupo: "Transporte y flete", destino: "/logistica/guia-sunat" },

    { slug: "recepcion", label: "Recepción MP (Ingresos · V°B° de guía)", grupo: "Ingresos y stock", destino: `${A}?tab=ingresos` },
    { slug: "stock", label: "Stock y Kardex", grupo: "Ingresos y stock", destino: `${A}?tab=stock` },
    { slug: "stock-minimo", label: "Stock mínimo y alertas (reposición)", grupo: "Ingresos y stock", destino: "/almacen/stock-minimo" },
    { slug: "ingresar-equipo", label: "Ingresar equipo de producción (modelo, N° serie, V°B° QC)", grupo: "Ingresos y stock", destino: `${A}?tab=equipos&nuevo=1` },
    { slug: "equipos-produccion", label: "Equipos de producción (terminados)", grupo: "Ingresos y stock", destino: `${A}?tab=equipos` },
    { slug: "catalogo-productos", label: "Catálogo de Productos", grupo: "Ingresos y stock", destino: "/logistica/catalogo-productos" },
    // Solo en Secocha (Williams 2026-12-08): cada sede tiene su lista de precios de venta (SQL 20270127)
    { slug: "precios-venta-sede", label: "Precios de venta de Secocha", grupo: "Ingresos y stock", destino: "/logistica/precios-venta" },
    { slug: "categorias-productos", label: "Categorías de productos", grupo: "Ingresos y stock", destino: "/logistica/categorias-productos" },

    { slug: "ordenes-despacho", label: "Órdenes de despacho de Comercial (envío y guía)", grupo: "Despacho y traslados", destino: `${A}?tab=despacho` },
    { slug: "transferencias", label: "Transferencias Planta ↔ Secocha", grupo: "Despacho y traslados", destino: "/logistica/transferencias" },

    { slug: "guias-transporte", label: "Guías de transporte de compras (fuera de Arequipa)", grupo: "Seguimiento", destino: "/logistica/guias-transporte" },
    { slug: "detalle", label: "Panel Logística (detalle)", grupo: "Seguimiento", destino: "/logistica/detalle" },
    { slug: "panel-almacen", label: "Panel Almacén (ubicaciones, movimientos, PT)", grupo: "Seguimiento", destino: "/almacen/panel" },
    { slug: "historial", label: "Historial General", grupo: "Seguimiento", destino: "/logistica/historial" },
    { slug: "infraestructura", label: "Infraestructura Planta", grupo: "Seguimiento", destino: "/logistica/infraestructura" },

    { slug: "puente", label: "Puente entre módulos (enviar y recibir solicitudes y órdenes)", grupo: "Puente entre módulos", destino: "/puente" },
    { slug: "gestion-documentaria", label: "Gestión Documentaria", grupo: "Documentos", destino: "/documentos" },
  ],
  // ALMACÉN (INICIO /almacen): menú propio desde 2026-12-30 (ver SOLO_ALMACEN)
  almacen: [
    { slug: "expedientes", label: "Expedientes 26W · Tablero de lotes", grupo: EXP, destino: LOTES },
    { slug: "validar-stock", label: "Validar Stock y Acta de Entrega de Materiales · Fase 3", grupo: EXP, destino: LOTES, fase: 3 },
    { slug: "acta-entrega-completa", label: "Recepción y Acta de Entrega Completa · Fase 7", grupo: EXP, destino: LOTES, fase: 7 },

    { slug: "nuevo-requerimiento", label: "Nuevo requerimiento", grupo: "Requerimientos", destino: `${A}?tab=nuevo` },
    { slug: "requerimientos", label: "Requerimientos emitidos", grupo: "Requerimientos", destino: `${A}?tab=lista` },
    // REQ que Secocha envía al Almacén de Arequipa (Williams 2026-11-22); en Secocha no se muestra
    { slug: "reqs-de-secocha", label: "REQ de Secocha (atender desde Arequipa)", grupo: "Requerimientos", destino: `${A}?tab=secocha` },
    // Al revés: REQ que Arequipa envía al Almacén de Secocha (Williams 2026-12-30); solo sale en Secocha
    { slug: "reqs-de-arequipa", label: "REQ de Arequipa (atender desde Secocha)", grupo: "Requerimientos", destino: `${A}?tab=desdeAqp` },

    { slug: "recepcion", label: "Recepción MP (Ingresos · V°B° de guía)", grupo: "Ingresos y stock", destino: `${A}?tab=ingresos` },
    { slug: "ingresar-equipo", label: "Ingresar equipo de producción (modelo, N° serie, V°B° QC)", grupo: "Ingresos y stock", destino: `${A}?tab=equipos&nuevo=1` },
    { slug: "equipos-produccion", label: "Equipos de producción (terminados)", grupo: "Ingresos y stock", destino: `${A}?tab=equipos` },
    { slug: "stock", label: "Stock y Kardex", grupo: "Ingresos y stock", destino: `${A}?tab=stock` },
    { slug: "stock-minimo", label: "Stock mínimo y alertas (reposición)", grupo: "Ingresos y stock", destino: "/almacen/stock-minimo" },
    { slug: "inventario-fisico", label: "Inventario físico", grupo: "Ingresos y stock", destino: "/logistica/r/inventario-fisico" },
    // Solo consulta: los productos los crea y edita Logística (lib/productos-modelos.ts)
    { slug: "catalogo-productos", label: "Catálogo de productos (consulta)", grupo: "Ingresos y stock", destino: "/logistica/catalogo-productos" },

    { slug: "ordenes-despacho", label: "Órdenes de despacho (Guía de Remisión)", grupo: "Despacho y traslados", destino: `${A}?tab=despacho` },
    { slug: "transferencias", label: "Transferencias Planta ↔ Secocha", grupo: "Despacho y traslados", destino: "/logistica/transferencias" },

    { slug: "panel", label: "Panel Almacén (ubicaciones, movimientos, PT)", grupo: "Seguimiento", destino: "/almacen/panel" },

    { slug: "puente", label: "Puente entre módulos (enviar y recibir solicitudes y órdenes)", grupo: "Puente entre módulos", destino: "/puente" },
    { slug: "gestion-documentaria", label: "Gestión Documentaria", grupo: "Documentos", destino: "/documentos" },
  ],
  // FINANZAS: paga (solo con OC), lleva la contabilidad, la cobranza, la planilla y los impuestos. Ya no revisa REQ ni
  // cotiza: eso es de Logística (Williams 2026-12-07: "la solicitud de pago es la orden de compra").
  // Esta es la lista completa; MENUS_FINANZAS la reparte entre Tesorería, Contabilidad y Planilla.
  finanzas: [
    { slug: "expedientes", label: "Expedientes 26W · Tablero de lotes", grupo: EXP, destino: LOTES },
    { slug: "pago-bancarizacion", label: "Pagar OC y Bancarización · Fase 5", grupo: EXP, destino: LOTES, fase: 5 },

    { slug: "solicitudes-pago", label: "Solicitudes de pago (OC de Logística por pagar)", grupo: "Pagos", destino: "/finanzas/pagos-oc" },
    { slug: "programacion-pagos", label: "Programación de pagos (calendario de OC por pagar)", grupo: "Pagos", destino: "/finanzas/programacion-pagos" },
    { slug: "ordenes-oc-os", label: "Pagar OC / OS (bancarizar voucher)", grupo: "Pagos", destino: `${C}?tab=ordenes` },
    { slug: "facturas", label: "Facturas · Pagar proveedor (CxP)", grupo: "Pagos", destino: `${C}?tab=facturas` },
    { slug: "registrar-gasto", label: "Registrar gasto (Cajas)", grupo: "Pagos", destino: `${C}?tab=registrar` },

    { slug: "libro-diario", label: "Libro Diario", grupo: "Contabilidad", destino: `${K}?tab=diario` },
    { slug: "libro-mayor", label: "Libro Mayor", grupo: "Contabilidad", destino: `${K}?tab=mayor` },
    { slug: "balance", label: "Balance", grupo: "Contabilidad", destino: `${K}?tab=balance` },
    { slug: "flujo-caja", label: "Flujo de caja", grupo: "Contabilidad", destino: `${K}?tab=flujo` },
    { slug: "eeff", label: "Estados Financieros (Situación y Resultados)", grupo: "Contabilidad", destino: `${K}?tab=eeff` },
    { slug: "ratios", label: "Ratios financieros", grupo: "Contabilidad", destino: `${K}?tab=ratios` },
    { slug: "estados-cuenta", label: "Estados de cuenta", grupo: "Contabilidad", destino: `${K}?tab=estados` },
    { slug: "ingresos-cobros", label: "Registro de ingresos y cobros", grupo: "Contabilidad", destino: `${K}?tab=ingresos` },
    { slug: "activos", label: "Activos de la empresa (entrega, mantenimiento, depreciación)", grupo: "Contabilidad", destino: `${K}?tab=activos` },
    { slug: "validar-costos-produccion", label: "Validar costos de producción", grupo: "Contabilidad", destino: "/finanzas/costos-produccion" },

    { slug: "cuentas-por-cobrar", label: "Cuentas por cobrar", grupo: "Cuentas por cobrar", destino: "/finanzas/cuentas-por-cobrar" },
    { slug: "facturas-emitidas", label: "Facturas emitidas (Registro de Ventas)", grupo: "Cuentas por cobrar", destino: "/contabilidad/facturas-emitidas" },

    { slug: "planilla", label: "Planilla periodo", grupo: "Planilla y personal", destino: `${C}?tab=planilla&sub=planilla` },
    { slug: "trabajadores", label: "Trabajadores", grupo: "Planilla y personal", destino: `${C}?tab=planilla&sub=trabajadores` },
    { slug: "contratistas", label: "Contratistas", grupo: "Planilla y personal", destino: `${C}?tab=planilla&sub=contratistas` },
    { slug: "historial-planilla", label: "Historial de planilla (boletas)", grupo: "Planilla y personal", destino: `${C}?tab=planilla&sub=historial` },
    { slug: "adelantos", label: "Adelantos", grupo: "Planilla y personal", destino: "/dashboard/planilla/adelantos" },

    { slug: "declaraciones", label: "Declaraciones juradas (gastos sin comprobante)", grupo: "Impuestos y declaraciones", destino: `${C}?tab=declaraciones` },

    { slug: "panel", label: "Panel Finanzas (CxC, CxP, IGV, cajas, costeo)", grupo: "Seguimiento", destino: "/finanzas/panel" },

    { slug: "puente", label: "Puente entre módulos (enviar y recibir solicitudes y órdenes)", grupo: "Puente entre módulos", destino: "/puente" },
    { slug: "gestion-documentaria", label: "Gestión Documentaria", grupo: "Documentos", destino: "/documentos" },
  ],
  // COMERCIAL (clave "ventas", ruta /ventas): clientes, precios, pedidos, facturación, cobranza y nuevos equipos.
  // No participa del flujo 26W de fabricación. Emite la orden de despacho que Logística envía.
  ventas: [
    { slug: "clientes", label: "Clientes (ventas)", grupo: "CRM · Clientes", destino: `${V}?tab=clientes` },
    { slug: "base-clientes", label: "Base de clientes (contactos, RUC, asesor)", grupo: "CRM · Clientes", destino: "/ventas/base-clientes" },
    { slug: "crm", label: "Pipeline de oportunidades", grupo: "CRM · Oportunidades", destino: "/erp/crm" },
    { slug: "competencia", label: "Competencia: precios, fichas y debilidades", grupo: "CRM · Competencia y precios", destino: "/erp/competencia" },
    { slug: "erp-dashboard", label: "Dashboard comercial (indicadores)", grupo: "Resumen comercial", destino: "/erp/comercial" },
    { slug: "erp-equipos", label: "Equipos (catálogo, costos y modelos)", grupo: "Resumen comercial", destino: "/erp/equipos" },
    { slug: "erp-cotizaciones", label: "Cotizaciones (propuestas por cliente)", grupo: "CRM · Ofertas", destino: "/erp/cotizaciones" },
    { slug: "erp-precios", label: "Precios de equipos (reglas y listas)", grupo: "CRM · Competencia y precios", destino: "/erp/precios" },
    { slug: "whatsapp", label: "WhatsApp: bandeja de chats", grupo: "WhatsApp", destino: "/erp/whatsapp" },
    { slug: "whatsapp-ofertas", label: "WhatsApp: enviar ofertas", grupo: "WhatsApp", destino: "/erp/whatsapp/ofertas" },
    { slug: "whatsapp-campanas", label: "WhatsApp: campañas masivas", grupo: "WhatsApp", destino: "/erp/whatsapp/campanas" },
    { slug: "whatsapp-plantillas", label: "WhatsApp: plantillas de mensaje", grupo: "WhatsApp", destino: "/erp/whatsapp/plantillas" },
    { slug: "automatizaciones", label: "Automatizaciones comerciales", grupo: "WhatsApp", destino: "/erp/automatizaciones" },
    { slug: "erp-configuracion", label: "Configuración de CRM y automatizaciones", grupo: "CRM · Configuración", destino: "/erp/configuracion" },

    // Williams 2026-12-16: TIVe y placas de motos (cualquier concesionario); el cliente los sigue en comboyvid.com/clientes
    { slug: "tramites", label: "Trámites TIVe y placas (portal de clientes)", grupo: "Trámites vehiculares", destino: "/erp/tramites" },

    { slug: "precios-venta", label: "Precios de venta (con IGV, por tipo de cliente)", grupo: "Precios y cotización", destino: "/logistica/precios-venta" },
    { slug: "precios-compra", label: "Precios de compra con flete (costo puesto en Arequipa)", grupo: "Precios y cotización", destino: "/ventas/precios-compra" },
    { slug: "notas-pedido", label: "Cotización y Nota de pedido", grupo: "Pedidos y despacho", destino: `${V}?tab=notas` },
    { slug: "despachos", label: "Órdenes de despacho (seguimiento)", grupo: "Pedidos y despacho", destino: `${V}?tab=despachos` },
    { slug: "requerimientos-secocha", label: "Requerimientos de Secocha", grupo: "Pedidos y despacho", destino: `${V}?tab=secocha` },

    // Solo en Secocha (Williams 2026-12-08): mantenimiento, reparación o garantía de fábrica, en taller o labor minera
    { slug: "mantenimientos", label: "Órdenes de mantenimiento, reparación y garantía", grupo: "Mantenimientos", destino: `${V}?tab=mantenimientos` },

    // Solo Arequipa (Williams 2026-12-16, beta): mantenimiento en taller o labor minera, garantía del servicio y post venta
    { slug: "servicio-tecnico", label: "Servicio técnico (beta): mantenimiento, garantía y post venta", grupo: "Servicio técnico", destino: "/ventas/servicio-tecnico" },

    { slug: "comprobantes", label: "Emitir Factura / Boleta (Comprobantes)", grupo: "Facturación y cobranza", destino: `${V}?tab=comprobantes`, requiere: "canEmitFactura" },
    { slug: "guias-remision", label: "Guías de Remisión", grupo: "Facturación y cobranza", destino: `${V}?tab=guias`, requiere: "canEmitFactura" },
    { slug: "cuentas-por-cobrar", label: "Cuentas por cobrar", grupo: "Facturación y cobranza", destino: `${V}?tab=cobrar` },
    { slug: "configuracion-ventas", label: "Condiciones de pago", grupo: "Facturación y cobranza", destino: `${V}?tab=condiciones` },

    { slug: "solicitar-producto", label: "Solicitar producto nuevo a Logística", grupo: "Nuevos equipos y productos", destino: "/logistica/solicitudes-productos" },
    { slug: "catalogo-productos", label: "Catálogo de productos (consulta)", grupo: "Nuevos equipos y productos", destino: "/logistica/catalogo-productos" },
    { slug: "fichas-tecnicas", label: "Fichas técnicas de equipos", grupo: "Nuevos equipos y productos", destino: "/erp/fichas" },

    { slug: "puente", label: "Puente entre módulos (enviar y recibir solicitudes y órdenes)", grupo: "Puente entre módulos", destino: "/puente" },
    { slug: "gestion-documentaria", label: "Gestión Documentaria", grupo: "Documentos", destino: "/documentos" },
  ],
  // PRODUCCION (permisos limitados, Williams 2026-10-30): no emite OP (solo Logística), no ve Finanzas ni Gerencia.
  produccion: [
    { slug: "expedientes", label: "Expedientes 26W · Tablero de lotes", grupo: EXP, destino: LOTES },
    { slug: "aceptar-op", label: "Aceptar OP y Solicitud de Materiales · Fase 2", grupo: EXP, destino: LOTES, fase: 2 },
    { slug: "cierre-pt", label: "N° de serie, QC y entrega de PT a Almacén · Fase 8", grupo: EXP, destino: LOTES, fase: 8 },

    { slug: "ordenes", label: "Mis OPs asignadas", grupo: "Órdenes y expedientes", destino: P },
    { slug: "programacion-produccion", label: "Programación de producción (prioridad y fecha comprometida)", grupo: "Órdenes y expedientes", destino: "/produccion/programacion" },
    { slug: "reportar-avance", label: "Reportar avance y horas máquina", grupo: "Tiempos y avance", destino: LOTES },
    { slug: "panel", label: "Panel Producción (OT, estaciones, consumo)", grupo: "Tiempos y avance", destino: "/produccion/panel" },
    { slug: "tiempo-estandar", label: "Tiempo estándar vs real", grupo: "Tiempos y avance", destino: "/produccion/tiempos" },
    // Costo de Producción (Williams 2026-11-17): hoja de costo auditada por equipo (tablas production_*)
    { slug: "costo-produccion", label: "Costo de Producción (hoja auditada por equipo)", grupo: "Costos", destino: "/produccion/costos" },
    { slug: "merma-retrabajo", label: "Merma y retrabajo", grupo: "Costos", destino: "/produccion/merma" },
    { slug: "calidad", label: "Control de calidad (QC con firma)", grupo: "Calidad", destino: `${P}?estado=EN_FABRICACION` },

    { slug: "puente", label: "Puente entre módulos (enviar y recibir solicitudes y órdenes)", grupo: "Puente entre módulos", destino: "/puente" },
    { slug: "gestion-documentaria", label: "Gestión Documentaria", grupo: "Documentos", destino: "/documentos" },
  ],
};

/** Botón de una función nueva en preparación (abre su ficha en /funciones-nuevas/{slug}). */
const accionNueva = (f: FuncionNueva): AccionInicio =>
  f.destino
    ? { slug: f.slug, label: f.titulo, grupo: f.grupo, destino: f.destino }
    : { slug: f.slug, label: `${f.titulo} · en preparación`, grupo: f.grupo, destino: `/funciones-nuevas/${f.slug}`, nueva: true };

/** Las funciones nuevas van al final de su grupo, antes de Documentos. */
function conNuevas(modulo: ModuloFuncionNueva, base: AccionInicio[]): AccionInicio[] {
  const nuevas = FUNCIONES_NUEVAS.filter((f) => f.modulo === modulo);
  if (!nuevas.length) return base;
  const grupos = [...new Set([...base.map((a) => a.grupo), ...nuevas.map((f) => f.grupo)])].filter((g) => g !== "Documentos");
  const enGrupo = (g: string) => [...base.filter((a) => a.grupo === g), ...nuevas.filter((f) => f.grupo === g).map(accionNueva)];
  return [...grupos.flatMap(enGrupo), ...base.filter((a) => a.grupo === "Documentos")];
}

/**
 * Logística y Almacén con menús separados (aprobado por Williams 2026-12-30): Almacén recibe, guarda y entrega;
 * Logística compra y transporta. Solo cambian el grupo y el orden de los botones; ninguna pantalla cambia de ruta.
 */
const ORDEN_LOGISTICA = [EXP, "Requerimientos por atender", "Proveedores y compras", "Catálogo de productos", "Transporte y flota", "Personal y control", "Puente y documentos"];
const ORDEN_ALMACEN = [EXP, "Pedidos internos", "Ingresos y stock", "Salidas y traslados", "Control de almacén", "Puente y documentos"];

const GRUPO_LOGISTICA: Record<string, string> = {
  Requerimientos: "Requerimientos por atender",
  "Transporte y flete": "Transporte y flota",
  "Mano de obra de planta": "Personal y control",
  Seguimiento: "Personal y control",
  "Puente entre módulos": "Puente y documentos",
  Documentos: "Puente y documentos",
};
const GRUPO_ALMACEN: Record<string, string> = {
  Requerimientos: "Pedidos internos",
  "Despacho y traslados": "Salidas y traslados",
  Seguimiento: "Control de almacén",
  "Puente entre módulos": "Puente y documentos",
  Documentos: "Puente y documentos",
};

/** Funciones de Logística que van en una categoría distinta a la de su grupo original. */
const SLUG_LOGISTICA: Record<string, string> = {
  "tiempos-proveedor": "Proveedores y compras",
  "guias-transporte": "Transporte y flota",
  "catalogo-productos": "Catálogo de productos",
  "categorias-productos": "Catálogo de productos",
  "precios-venta-sede": "Catálogo de productos",
};

/**
 * Funciones que son netamente de Almacén: no salen en el menú de Logística. Siguen en su catálogo para respetar los
 * niveles por submódulo ya configurados en Soporte y los enlaces antiguos (/logistica/stock…).
 */
export const SOLO_ALMACEN = new Set([
  "nuevo-requerimiento",
  "requerimientos",
  "reqs-de-secocha",
  "recepcion",
  "stock",
  "stock-minimo",
  "inventario-fisico",
  "ingresar-equipo",
  "equipos-produccion",
  "ordenes-despacho",
  "transferencias",
  "panel-almacen",
]);

/** Pone la categoría aprobada y ordena por categoría (conserva el orden interno de cada una). */
function categorizar(lista: AccionInicio[], grupos: Record<string, string>, orden: string[], porSlug: Record<string, string> = {}): AccionInicio[] {
  const pos = (g: string) => (orden.includes(g) ? orden.indexOf(g) : orden.length);
  return lista.map((a) => ({ ...a, grupo: porSlug[a.slug] ?? grupos[a.grupo] ?? a.grupo })).sort((x, y) => pos(x.grupo) - pos(y.grupo));
}

/**
 * Finanzas en tres menús (aprobado por Williams 2026-12-30): Tesorería mueve el dinero, Contabilidad registra e informa,
 * Planilla paga al personal. Tesorería no ve libros, estados financieros ni ratios. Las pantallas no cambian.
 */
const PARA_LAS_TRES: [string, string[]] = ["Panel y documentos", ["panel", "puente", "gestion-documentaria"]];
const MENUS_FINANZAS: Record<AreaFinanzas, [string, string[]][]> = {
  finanzas: [
    [EXP, ["expedientes", "pago-bancarizacion"]],
    ["Pagos y gastos", ["solicitudes-pago", "programacion-pagos", "ordenes-oc-os", "facturas", "registrar-gasto", "declaraciones"]],
    ["Cobranza", ["cuentas-por-cobrar", "ingresos-cobros"]],
    ["Caja y bancos", ["estados-cuenta", "flujo-caja", "conciliacion-bancaria"]],
    PARA_LAS_TRES,
  ],
  contabilidad: [
    ["Libros y cierre", ["libro-diario", "libro-mayor", "balance", "cierre-mensual"]],
    ["Estados financieros", ["eeff", "ratios"]],
    ["Impuestos", ["facturas-emitidas", "calendario-tributario"]],
    ["Activos y costos", ["activos", "validar-costos-produccion"]],
    ["Presupuesto", ["presupuesto-area", "real-vs-presupuesto"]],
    PARA_LAS_TRES,
  ],
  // Cada función de Planilla es un botón principal, sin submenú (Williams 2026-12-30)
  planilla: [
    ["Planilla periodo", ["planilla"]],
    ["Trabajadores", ["trabajadores"]],
    ["Contratistas", ["contratistas"]],
    ["Historial de planilla (boletas)", ["historial-planilla"]],
    ["Adelantos", ["adelantos"]],
    PARA_LAS_TRES,
  ],
};

function menuFinanzas(area: AreaFinanzas): AccionInicio[] {
  const todas = conNuevas("finanzas", ACCIONES_BASE.finanzas);
  return MENUS_FINANZAS[area].flatMap(([grupo, slugs]) => slugs.flatMap((s) => todas.filter((a) => a.slug === s).map((a) => ({ ...a, grupo }))));
}

/** Módulo que hoy tiene esta función: los enlaces antiguos de Finanzas (/finanzas/libro-diario) van a su nueva área. */
export function moduloDeAccion(modulo: ModuloInicio, slug: string): ModuloInicio {
  if (modulo !== "finanzas" || buscarAccion("finanzas", slug)) return modulo;
  return (["contabilidad", "planilla"] as const).find((m) => buscarAccion(m, slug)) ?? modulo;
}

export const ACCIONES_INICIO: Record<Exclude<ModuloInicio, "soporte">, AccionInicio[]> = {
  logistica: categorizar(conNuevas("logistica", ACCIONES_BASE.logistica), GRUPO_LOGISTICA, ORDEN_LOGISTICA, SLUG_LOGISTICA),
  almacen: categorizar(ACCIONES_BASE.almacen, GRUPO_ALMACEN, ORDEN_ALMACEN),
  finanzas: menuFinanzas("finanzas"),
  contabilidad: menuFinanzas("contabilidad"),
  planilla: menuFinanzas("planilla"),
  ventas: conNuevas("ventas", ACCIONES_BASE.ventas),
  produccion: conNuevas("produccion", ACCIONES_BASE.produccion),
};

/** SOPORTE: funciones globales (los INICIO de cada módulo van en el acceso rápido a los módulos, arriba del INICIO). */
export const ACCIONES_SOPORTE: AccionInicio[] = [
  { slug: "gerencia", label: "Dashboard Gerencia", grupo: "Módulos", destino: "/gerencia" },
  { slug: "secocha", label: "Secocha (sucursal)", grupo: "Módulos", destino: "/secocha" },
  { slug: "expedientes", label: "Expedientes 26W · Tablero de lotes", grupo: EXP, destino: LOTES },
  // Usuarios primero (Williams 2026-12-07: "no se ven las funciones de soporte, por ejemplo crear usuario")
  { slug: "accesos", label: "Usuarios y accesos: crear usuario, área asignada, suspender o cesar", grupo: "Soporte", destino: "/dashboard/accesos" },
  { slug: "resumen", label: "Dashboard general (resumen)", grupo: "Soporte", destino: "/dashboard?vista=resumen" },
  { slug: "creador", label: "Creador: edición manual de asistencia", grupo: "Soporte", destino: "/dashboard/creador" },
  { slug: "puente", label: "Puente entre módulos (enviar y recibir solicitudes y órdenes)", grupo: "Puente entre módulos", destino: "/puente" },
  { slug: "gestion-documentaria", label: "Gestión Documentaria", grupo: "Documentos", destino: "/documentos" },
  { slug: "conflictos", label: "Conflictos de sincronización (apps sin señal)", grupo: "Soporte", destino: "/soporte/conflictos" },

];

export const accionesDe = (modulo: ModuloInicio): AccionInicio[] => (modulo === "soporte" ? ACCIONES_SOPORTE : ACCIONES_INICIO[modulo]);

/** Comercial de Secocha (Williams 2026-12-08): clientes, cotizaciones y NP, comprobantes electrónicos y guías. Lo demás se quita. */
const COMERCIAL_SECOCHA = new Set(["clientes", "base-clientes", "notas-pedido", "comprobantes", "guias-remision", "mantenimientos"]);

/** Secocha (2026-12-08): sin Orden de Despacho; el despacho lo da la guía de remisión tras el comprobante. */
const SIN_DESPACHO_SECOCHA = new Set(["ordenes-despacho", "despachos"]);

/** Funciones de fabricación que la sucursal (Secocha) no tiene. */
const SOLO_PLANTA = new Set(["ingresar-equipo", "equipos-produccion", "crear-op", "orden-produccion", "validar-costos-produccion"]);

/**
 * Sin uso en una sede (aprobado por Williams 2026-12-30): allí cualquiera crea productos directo, la guía SUNAT de
 * Logística abre la Orden de Despacho que las sedes ya no usan (la guía de remisión está en Comercial) y la
 * infraestructura es la de la planta de Arequipa. Solo salen del menú: las pantallas y los datos no cambian.
 */
const SIN_USO_EN_SEDE = new Set(["solicitudes-productos", "guia-sunat", "infraestructura"]);

/** Nombres de categoría en las sedes: no tienen CRM, orden de despacho ni cobranza dentro de Comercial. */
const GRUPO_SEDE: Record<string, string> = {
  "CRM · Clientes": "Clientes",
  "Pedidos y despacho": "Cotizaciones y pedidos",
  "Facturación y cobranza": "Facturación",
};

/** La función con los textos de la sede en pantalla (Secocha, Abancay). En Arequipa queda igual. */
function conTextosDeSede(a: AccionInicio): AccionInicio {
  if (!enSucursal()) return a;
  const sede = getSucursalActual().nombre;
  const label =
    a.slug === "precios-venta-sede" ? `Precios de venta de ${sede}` : a.slug === "transferencias" ? `Transferencias Arequipa ↔ ${sede}` : a.label;
  return { ...a, label, grupo: GRUPO_SEDE[a.grupo] ?? a.grupo };
}

/** Pantallas de fabricación (Producción, OP, expedientes 26W): fuera de Secocha. */
export const esRutaProduccion = (path: string): boolean =>
  ["/produccion", "/dashboard/produccion", "/logistica/crear-op", "/erp/lotes", "/erp/expediente"].some((r) => path === r || path.startsWith(`${r}/`));

/** Las acciones que el usuario puede abrir: permiso del perfil y acceso a la pantalla de destino. */
/** Claves de Soporte › Accesos (permisos por submódulo) que corresponden a cada INICIO. */
const CLAVES_ACCESO: Record<ModuloInicio, string[]> = {
  logistica: ["logistica"],
  almacen: ["almacen"],
  finanzas: ["finanzas"],
  contabilidad: ["contabilidad"],
  planilla: ["planilla"],
  produccion: ["produccion"],
  ventas: ["ventas"],
  soporte: [],
};

/** Nivel del usuario en un submódulo: "edicion" (por defecto), "lectura" o "ninguno" (Williams 2026-12-07). */
export function nivelDeAccion(sesion: Sesion | null, modulo: ModuloInicio, slug: string): string {
  for (const k of CLAVES_ACCESO[modulo] ?? []) {
    const nivel = sesion?.permisosSubmodulos?.[k]?.[slug];
    if (nivel) return nivel;
  }
  return "edicion";
}

/** Módulos que el usuario tiene asignados (principal y adicionales). SOPORTE y administradores de sede: vacío (todos). */
function modulosDelUsuario(sesion: Sesion): ModuloInicio[] {
  if (perfilPlanta(sesion) === "soporte") return [];
  const roles = rolesDe(sesion);
  return [...(["ventas", "logistica", "almacen", "produccion"] as const).filter((m) => roles.includes(m)), ...areasFinanzas(sesion)];
}

/**
 * Nivel del submódulo cuya pantalla es la ruta actual. Mira también el ?tab= de la URL: varias funciones comparten
 * /dashboard/compras y se distinguen por su pestaña. Gana la coincidencia más específica; sin coincidencia = "edicion".
 */
export function nivelDeRuta(sesion: Sesion | null, ruta: string, search = ""): string {
  if (!sesion) return "edicion";
  const pura = (ruta.split("?")[0] ?? "").replace(/\/$/, "");
  const actual = new URLSearchParams(search.startsWith("?") ? search : `?${search}`);
  let mejor: { puntos: number; nivel: string } | null = null;
  // Solo cuentan los módulos del usuario: si no, una pantalla compartida abierta sin ?pestana= (desde un aviso) tomaba
  // el nivel de un módulo ajeno (edición) y "Vista" no se respetaba (Williams 2026-12-30)
  const propios = modulosDelUsuario(sesion);
  for (const modulo of Object.keys(CLAVES_ACCESO) as ModuloInicio[]) {
    if (modulo === "soporte" || (propios.length > 0 && !propios.includes(modulo))) continue;
    for (const a of ACCIONES_INICIO[modulo] ?? []) {
      const [dBase = "", dQuery = ""] = a.destino.split("?");
      const base = dBase.replace(/\/$/, "");
      if (!base || !(pura === base || pura.startsWith(`${base}/`))) continue;
      let puntos = 0;
      let coincide = true;
      new URLSearchParams(dQuery).forEach((valor, clave) => {
        if (actual.get(clave) === valor) puntos += 1;
        else coincide = false;
      });
      if (!coincide) continue;
      // Empate entre módulos (p. ej. "Pagar OC" existe en Logística y en Finanzas con la misma pestaña de Compras):
      // gana el módulo que abrió la pantalla (?pestana=finanzas), si no, el primero de la lista leía el nivel de Logística.
      if (actual.get("pestana") === modulo) puntos += 1;
      if (!mejor || puntos > mejor.puntos) mejor = { puntos, nivel: nivelDeAccion(sesion, modulo, a.slug) };
    }
  }
  return mejor?.nivel ?? "edicion";
}

export function accionesPermitidas(sesion: Sesion | null, modulo: ModuloInicio): AccionInicio[] {
  if (!sesion) return [];
  const permisos = permisosPlanta(sesion);
  return accionesDe(modulo).filter((a) => {
    if (a.externo) return true;
    // Menús separados (Williams 2026-12-30): lo que es netamente de Almacén no sale en Logística
    if (modulo === "logistica" && SOLO_ALMACEN.has(a.slug)) return false;
    // Crear OP suspendido para todos (Williams 2026-12-30)
    if (OP_SUSPENDIDA && a.slug === "crear-op") return false;
    // Expediente 26W oculto hasta nuevo aviso (Williams 2026-12-30): solo SOPORTE lo ve
    if ((a.grupo === EXP || esRutaExpediente(a.destino)) && !veExpedientes(sesion)) return false;
    // Submódulo sin acceso (Soporte › Accesos): no aparece en el INICIO
    if (nivelDeAccion(sesion, modulo, a.slug) === "ninguno") return false;
    // Lista de precios propia de Secocha: el acceso aparece solo dentro de Secocha
    if (a.slug === "precios-venta-sede" && !enSucursal()) return false;
    // Mantenimientos es un submódulo solo de Secocha: Arequipa no lo ve
    if (a.slug === "mantenimientos" && !enSucursal()) return false;
    // REQ de Arequipa: Arequipa solo se los envía al Almacén de Secocha
    if (a.slug === "reqs-de-arequipa" && !(enSucursal() && getSucursalActual().codigo.toUpperCase() === "SEC")) return false;
    // Ya dentro de Secocha: sin enlace a la Secocha antigua
    if (enSucursal()) {
      if (modulo === "soporte" && a.slug === "secocha") return false;
      // La bandeja "Requerimientos de Secocha" es de Ventas Arequipa: no va dentro de Secocha (Williams 2026-11-22)
      if (a.slug === "requerimientos-secocha" || a.slug === "reqs-de-secocha") return false;
      // Secocha solo vende, no fabrica (Williams 2026-11-17): sin Producción ni el flujo de OP / Expediente 26W
      if (modulo === "produccion" || a.grupo === EXP || a.fase || SOLO_PLANTA.has(a.slug)) return false;
      // Secocha (Williams 2026-12-08): ya no hay Orden de Despacho; la venta sale por NP, comprobante y guía
      if (SIN_DESPACHO_SECOCHA.has(a.slug) || SIN_USO_EN_SEDE.has(a.slug)) return false;
      // Comercial de Secocha (Williams 2026-12-08): solo ventas, clientes, cotizaciones, NP, comprobantes y guías
      if (modulo === "ventas" && !COMERCIAL_SECOCHA.has(a.slug)) return false;
      // Puente en Secocha (Williams 2026-12-08): solo Logística Secocha <-> Logística Arequipa
      if (a.slug === "puente" && modulo !== "logistica") return false;
    }
    // CRM oculto hasta terminarlo (Williams 2026-12-09): solo SOPORTE lo ve en el INICIO
    if (CRM_SOLO_SOPORTE && esRutaErpComercial(a.destino) && !isAdmin(sesion)) return false;
    if (a.requiere && !permisos[a.requiere]) return false;
    return puedeAbrir(sesion, a.permiso ?? a.destino);
  }).map(conTextosDeSede);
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
  if (a) return conTextosDeSede(a);
  const f = Number(/^fase-([1-8])$/.exec(slug)?.[1]) as Fase;
  return f ? accionFase(f) : undefined;
};

export const esModuloInicio = (m: string | null | undefined): m is ModuloInicio => !!m && m in TITULO_INICIO;
