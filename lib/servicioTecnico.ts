"use client";

// =====================================================================
// COMERCIAL AREQUIPA › SERVICIO TÉCNICO (beta, Williams 2026-12-16).
// Mantenimiento de equipos en taller o en labor minera, seguimiento de post venta y garantía del servicio.
// - Cada equipo se registra con su CÓDIGO DE MOTOR. Se valida contra los equipos terminados de Producción /
//   Almacén (almacen tipo EQUIPO_TERMINADO): si es nuestro se toman sus datos; si no, queda como "otra marca".
// - Fallas, estado de ingreso y fotos; diagnóstico, repuestos usados (el cambio de piezas exige validación
//   previa del cliente), costo del servicio y acta de entrega con cláusulas.
// - Garantía del SERVICIO: 7 días desde la entrega. NO cubre repuestos.
// Nada se borra: los servicios se anulan con motivo. Solo Arequipa (Secocha tiene su propio módulo).
// =====================================================================

import { KEYS, ErpError, descontarStock, escribir, exigirOperacionUnica, getStock, hoy, leer, puede, r2, uid, useStore } from "./storage";
import { ALMACEN_DEFECTO } from "./empresa";
import { getEquipos, type EquipoTerminado, type FotoEquipo } from "./equipos";
import {
  calcularLinea,
  emitirComprobante,
  formaDeCondicion,
  getClientes,
  getComprobantes,
  getCondicionesPago,
  lineaVacia,
  totalesVenta,
  type DatosComprobante,
} from "./ventas";
import { validarRuc } from "./ruc";
import { errorOperacionObligatoria, esCuentaDolares } from "./operacion";
import type { AdjuntoOperacion, Cliente, ComprobanteVenta, Rol } from "./types";

export const DIAS_GARANTIA_SERVICIO = 7;

export const TIPOS_SERVICIO = [
  { value: "GARANTIA", label: "Garantía del servicio" },
  { value: "MANTENIMIENTO", label: "Mantenimiento" },
  { value: "REPARACION", label: "Reparación" },
  { value: "POST_VENTA", label: "Post venta (revisión)" },
  { value: "MODIFICACION", label: "Modificación de equipo" },
  { value: "PEDIDO", label: "Pedido (repuestos o servicio)" },
] as const;
export type TipoServicio = (typeof TIPOS_SERVICIO)[number]["value"];

export const LUGARES_SERVICIO = [
  { value: "TALLER", label: "En taller" },
  { value: "LABOR_MINERA", label: "En labor minera" },
] as const;
export type LugarServicio = (typeof LUGARES_SERVICIO)[number]["value"];

export const ESTADOS_SERVICIO = [
  { value: "RECIBIDO", label: "Recibido" },
  { value: "EN_DIAGNOSTICO", label: "En diagnóstico" },
  { value: "ESPERANDO_APROBACION", label: "Esperando aprobación del cliente" },
  { value: "EN_REPARACION", label: "En reparación" },
  { value: "LISTO", label: "Listo para entregar" },
  { value: "ENTREGADO", label: "Entregado" },
  { value: "ANULADO", label: "Anulado" },
] as const;
export type EstadoServicio = (typeof ESTADOS_SERVICIO)[number]["value"];

export const nombreEstadoServicio = (e: string) => ESTADOS_SERVICIO.find((x) => x.value === e)?.label ?? e;
export const nombreTipoServicio = (t: string) => TIPOS_SERVICIO.find((x) => x.value === t)?.label ?? t;
export const nombreLugarServicio = (l: string) => LUGARES_SERVICIO.find((x) => x.value === l)?.label ?? l;

export interface RepuestoServicio {
  id: string;
  /** Producto de Almacén (StockItem.id). Vacío cuando es pieza nueva (libre). */
  stockId: string;
  /** Pieza nueva, fabricada solo para este servicio: no sale del stock ni va al catálogo. */
  libre: boolean;
  unidad: string;
  descripcion: string;
  cantidad: number;
  precioUnitario: number; // con IGV
  /** Repuesto que reemplaza una pieza (cambio): exige validación previa del cliente. */
  esCambio: boolean;
  /** Aprobado por el cliente antes del cambio (si esCambio). */
  aprobadoPorCliente: boolean;
}

/** Interno: insumos gastados en el servicio (aceite, guaipe, sellos…). */
export interface InsumoServicio {
  id: string;
  descripcion: string;
  cantidad: number;
  costoUnitario: number;
}

/** Interno: costos indirectos del servicio (movilidad, energía, viáticos, herramientas…). */
export interface IndirectoServicio {
  id: string;
  descripcion: string;
  monto: number;
}

export interface SeguimientoServicio {
  fecha: string;
  medio: "LLAMADA" | "WHATSAPP" | "VISITA" | "CORREO";
  detalle: string;
  persona: string;
}

export interface ServicioTecnico {
  id: string;
  numero: string; // ST-AQP-2026-0001
  fechaIngreso: string;
  tipo: TipoServicio;
  lugar: LugarServicio;
  ubicacion: string; // taller, nombre de la labor minera, nivel, tajo
  // Cliente
  clienteId: string;
  cliente: string;
  clienteRuc: string;
  contactoNombre: string;
  contactoTelefono: string;
  // Equipo
  tipoEquipo: string;
  modelo: string;
  codigoMotor: string;
  marcaMotor: string;
  serieChasis: string;
  horometro: string;
  /** Resultado de validar el código de motor contra Producción / Almacén. */
  validacion: "PROPIO" | "NO_REGISTRADO" | "SIN_VALIDAR";
  equipoId: string; // EQ-2026-0001 si es propio
  equipoVendidoA: string; // cliente al que salió, según Almacén
  // Ingreso
  fallas: string;
  estadoIngreso: string;
  fotos: FotoEquipo[];
  // Servicio
  /** Almacén de donde salen los repuestos (Taller Principal Aqp). */
  sedeStock: string;
  /** true cuando ya se descontaron los repuestos del stock (al entregar). */
  stockDescontado: boolean;
  diagnostico: string;
  repuestos: RepuestoServicio[];
  /** INTERNO (Williams 2026-12-16): insumos y costos indirectos. Nunca sale en el acta ni en la boleta. */
  insumos: InsumoServicio[];
  indirectos: IndirectoServicio[];
  horasTrabajo: number;
  tarifaHora: number; // con IGV
  /** Servicio anterior del mismo equipo que sustenta la garantía (si tipo GARANTIA). */
  servicioGarantiaRef: string;
  autorizadoGarantiaPor: string; // obligatorio si es garantía fuera de plazo
  observaciones: string;
  // Estado y entrega
  estado: EstadoServicio;
  fechaEntrega: string;
  garantiaHasta: string;
  entregaRecibidoPor: string;
  entregaDni: string;
  clausulasAceptadas: boolean;
  motivoAnulacion: string;
  seguimientos: SeguimientoServicio[];
  /** Factura o boleta de los repuestos (2026-12-29). Se emite una sola vez por servicio. */
  comprobanteId?: string;
  comprobanteNumero?: string;
  creadoPor: string;
  historial: { fecha: string; accion: string; persona: string }[];
}

export type DatosServicio = Omit<
  ServicioTecnico,
  "id" | "numero" | "cliente" | "clienteRuc" | "validacion" | "equipoId" | "equipoVendidoA" | "estado" | "fechaEntrega" | "garantiaHasta" | "entregaRecibidoPor" | "entregaDni" | "clausulasAceptadas" | "motivoAnulacion" | "seguimientos" | "comprobanteId" | "comprobanteNumero" | "creadoPor" | "historial" | "stockDescontado"
>;

/** Datos editables de un servicio (para abrir la edición). */
export function datosDeServicio(s: ServicioTecnico): DatosServicio {
  return {
    sedeStock: s.sedeStock,
    fechaIngreso: s.fechaIngreso, tipo: s.tipo, lugar: s.lugar, ubicacion: s.ubicacion, clienteId: s.clienteId,
    contactoNombre: s.contactoNombre, contactoTelefono: s.contactoTelefono, tipoEquipo: s.tipoEquipo, modelo: s.modelo,
    codigoMotor: s.codigoMotor, marcaMotor: s.marcaMotor, serieChasis: s.serieChasis, horometro: s.horometro,
    fallas: s.fallas, estadoIngreso: s.estadoIngreso, fotos: s.fotos, diagnostico: s.diagnostico, repuestos: s.repuestos,
    insumos: s.insumos ?? [], indirectos: s.indirectos ?? [],
    horasTrabajo: s.horasTrabajo, tarifaHora: s.tarifaHora, servicioGarantiaRef: s.servicioGarantiaRef,
    autorizadoGarantiaPor: s.autorizadoGarantiaPor, observaciones: s.observaciones,
  };
}

export const servicioVacio = (): DatosServicio => ({
  fechaIngreso: hoy(),
  tipo: "REPARACION",
  lugar: "TALLER",
  ubicacion: "",
  clienteId: "",
  contactoNombre: "",
  contactoTelefono: "",
  tipoEquipo: "",
  modelo: "",
  codigoMotor: "",
  marcaMotor: "",
  serieChasis: "",
  horometro: "",
  fallas: "",
  estadoIngreso: "",
  fotos: [],
  sedeStock: ALMACEN_DEFECTO,
  diagnostico: "",
  repuestos: [],
  insumos: [],
  indirectos: [],
  horasTrabajo: 0,
  tarifaHora: 0,
  servicioGarantiaRef: "",
  autorizadoGarantiaPor: "",
  observaciones: "",
});

export const getServicios = (): ServicioTecnico[] => leer<ServicioTecnico[]>(KEYS.SERVICIOS_TEC, []);
export const useServicios = (): ServicioTecnico[] => useStore<ServicioTecnico[]>(KEYS.SERVICIOS_TEC, []);

const norm = (s?: string | null) => (s ?? "").replace(/[\s-]+/g, "").toUpperCase();

// ---------------------------------------------------------------------
// Validación del código de motor contra la base de Producción / Almacén
// ---------------------------------------------------------------------
export interface ResultadoValidacion {
  estado: "PROPIO" | "NO_REGISTRADO";
  equipo?: EquipoTerminado;
  mensaje: string;
}

export function validarCodigoMotor(codigo: string): ResultadoValidacion {
  const c = norm(codigo);
  if (c.length < 4) throw new ErpError("Escriba el código de motor completo (mínimo 4 caracteres).");
  const equipo = getEquipos().find((e) => norm(e.serie_motor) === c);
  if (equipo) {
    const vendido = equipo.cliente ? ` Salió a ${equipo.cliente}.` : "";
    return {
      estado: "PROPIO",
      equipo: equipo as EquipoTerminado,
      mensaje: `Es equipo de COMBOY VID (${equipo.id}, ${equipo.modelo || equipo.tipo_equipo}).${vendido}`,
    };
  }
  return { estado: "NO_REGISTRADO", mensaje: "No está en la base de equipos de Producción. Se registra como equipo de otra marca." };
}

// ---------------------------------------------------------------------
// Garantía del servicio
// ---------------------------------------------------------------------
export const sumarDias = (iso: string, dias: number): string => {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + dias);
  return d.toISOString().slice(0, 10);
};

/** Servicio entregado del mismo motor con garantía vigente a la fecha indicada (o null). */
export function garantiaVigente(codigoMotor: string, fecha: string, servicios: ServicioTecnico[] = getServicios()): ServicioTecnico | null {
  const c = norm(codigoMotor);
  if (!c) return null;
  return (
    servicios
      .filter((s) => s.estado === "ENTREGADO" && norm(s.codigoMotor) === c && !!s.garantiaHasta && s.garantiaHasta >= fecha)
      .sort((a, b) => b.garantiaHasta.localeCompare(a.garantiaHasta))[0] ?? null
  );
}

// ---------------------------------------------------------------------
// Costos
// ---------------------------------------------------------------------
/** Repuestos (siempre se cobran, incluso en garantía) + mano de obra (0 en garantía). */
/** Costo interno (insumos + costos indirectos) y utilidad estimada. Solo para uso interno: no se imprime. */
export function costoInternoServicio(s: Pick<ServicioTecnico, "tipo" | "repuestos" | "horasTrabajo" | "tarifaHora" | "insumos" | "indirectos">) {
  const insumos = round2((s.insumos ?? []).reduce((t, i) => t + (Number(i.cantidad) || 0) * (Number(i.costoUnitario) || 0), 0));
  const indirectos = round2((s.indirectos ?? []).reduce((t, i) => t + (Number(i.monto) || 0), 0));
  const total = round2(insumos + indirectos);
  const cobrado = totalesServicio(s).total;
  return { insumos, indirectos, total, cobrado, utilidad: round2(cobrado - total) };
}

/** Cobro al cliente: repuestos (siempre, también en garantía), insumos y costos indirectos (Williams 2026-12-16: se suman como insumos), y mano de obra (0 en garantía). */
export function totalesServicio(s: Pick<ServicioTecnico, "tipo" | "repuestos" | "horasTrabajo" | "tarifaHora"> & Partial<Pick<ServicioTecnico, "insumos" | "indirectos">>) {
  const repuestos = s.repuestos.reduce((t, r) => t + (Number(r.cantidad) || 0) * (Number(r.precioUnitario) || 0), 0);
  const insumos = (s.insumos ?? []).reduce((t, i) => t + (Number(i.cantidad) || 0) * (Number(i.costoUnitario) || 0), 0);
  const indirectos = (s.indirectos ?? []).reduce((t, i) => t + (Number(i.monto) || 0), 0);
  const manoObra = s.tipo === "GARANTIA" ? 0 : (Number(s.horasTrabajo) || 0) * (Number(s.tarifaHora) || 0);
  return {
    repuestos: round2(repuestos),
    insumos: round2(insumos),
    indirectos: round2(indirectos),
    manoObra: round2(manoObra),
    total: round2(repuestos + insumos + indirectos + manoObra),
  };
}
const round2 = (n: number) => Math.round(n * 100) / 100;

// ---------------------------------------------------------------------
// Validaciones antes de guardar
// ---------------------------------------------------------------------
/** Stock de Almacén disponible para repuestos (Arequipa; Secocha tiene su propio almacén y no se ve aquí). */
export const stockRepuestos = (sede: string = ALMACEN_DEFECTO) => getStock().filter((x) => x.sede === sede && x.cantidad > 0);

/** Repuestos cuyo pedido supera lo disponible (sumando repuestos iguales). */
export function repuestosSinStock(repuestos: RepuestoServicio[], sede: string = ALMACEN_DEFECTO): string[] {
  const pedido = new Map<string, { nombre: string; cant: number; disp: number }>();
  for (const r of repuestos.filter((x) => !x.libre)) {
    const item = getStock().find((x) => x.id === r.stockId && x.sede === sede);
    const prev = pedido.get(r.stockId) ?? { nombre: item ? `${item.nombre} (${item.unidad})` : r.descripcion, cant: 0, disp: item?.cantidad ?? 0 };
    prev.cant += Number(r.cantidad) || 0;
    pedido.set(r.stockId, prev);
  }
  return [...pedido.values()].filter((p) => p.cant > p.disp + 1e-9).map((p) => `${p.nombre}: hay ${p.disp}, se piden ${p.cant}`);
}

export function faltasServicio(d: DatosServicio, clientes: Cliente[] = getClientes()): string[] {
  const f: string[] = [];
  if (!d.clienteId || !clientes.some((c) => c.id === d.clienteId)) f.push("Seleccione el cliente (Base de clientes).");
  if (!d.tipoEquipo) f.push("Seleccione el tipo de equipo.");
  if (!norm(d.codigoMotor)) f.push("Registre el código de motor del equipo.");
  if (!d.fallas.trim()) f.push("Describa las fallas que reporta el cliente.");
  if (!d.estadoIngreso.trim()) f.push("Describa el estado en que ingresa el equipo.");
  if (d.repuestos.some((r) => r.esCambio && !r.aprobadoPorCliente)) f.push("El cambio de piezas requiere validación previa del cliente: marque la aprobación en cada cambio.");
  if (d.repuestos.some((r) => !r.libre && !r.stockId)) f.push("Cada repuesto debe elegirse del stock de Almacén o marcarse como pieza nueva.");
  if (d.repuestos.some((r) => r.libre && !r.descripcion.trim())) f.push("Escriba la descripción de cada pieza nueva.");
  if (d.repuestos.some((r) => !(Number(r.cantidad) > 0))) f.push("Cada repuesto necesita una cantidad mayor a cero.");
  const sinStock = repuestosSinStock(d.repuestos, d.sedeStock);
  if (sinStock.length) f.push(`Stock insuficiente en Almacén: ${sinStock.join(", ")}.`);
  if (d.tipo === "GARANTIA" && !d.servicioGarantiaRef && !d.autorizadoGarantiaPor.trim()) {
    f.push("Garantía sin servicio previo vigente para este motor: indique quién autorizó la excepción.");
  }
  return f;
}

// ---------------------------------------------------------------------
// Alta, edición, estados, entrega, seguimiento, anulación
// ---------------------------------------------------------------------
function siguienteNumeroST(): string {
  const anio = new Date().getFullYear();
  const max = getServicios()
    .map((s) => new RegExp(`^ST-AQP-${anio}-(\\d+)$`).exec(s.numero)?.[1])
    .reduce((m, n) => Math.max(m, Number(n ?? 0)), 0);
  return `ST-AQP-${anio}-${String(max + 1).padStart(4, "0")}`;
}

const evento = (accion: string, persona: string) => ({ fecha: new Date().toISOString(), accion, persona });

export function registrarServicio(d: DatosServicio, persona: string, clientes: Cliente[] = getClientes()): ServicioTecnico {
  const faltan = faltasServicio(d, clientes);
  if (faltan.length) throw new ErpError(faltan[0]);
  const cli = clientes.find((c) => c.id === d.clienteId)!;
  const val = validarCodigoMotor(d.codigoMotor);
  const s: ServicioTecnico = {
    ...d,
    stockDescontado: false,
    id: uid(),
    numero: siguienteNumeroST(),
    cliente: cli.razonSocial,
    clienteRuc: cli.numDoc,
    codigoMotor: d.codigoMotor.trim().toUpperCase(),
    validacion: val.estado,
    equipoId: val.equipo?.id ?? "",
    equipoVendidoA: val.equipo?.cliente ?? "",
    estado: "RECIBIDO",
    fechaEntrega: "",
    garantiaHasta: "",
    entregaRecibidoPor: "",
    entregaDni: "",
    clausulasAceptadas: false,
    motivoAnulacion: "",
    seguimientos: [],
    creadoPor: persona,
    historial: [evento("Equipo recibido", persona)],
  };
  escribir(KEYS.SERVICIOS_TEC, [s, ...getServicios()]);
  return s;
}

export function cambiarEstado(id: string, estado: EstadoServicio, persona: string): ServicioTecnico {
  return actualizar(id, (s) => {
    if (s.estado === "ENTREGADO" || s.estado === "ANULADO") throw new ErpError(`El servicio ya está ${nombreEstadoServicio(s.estado).toLowerCase()}.`);
    if (estado === "ENTREGADO") throw new ErpError("Para entregar use la acta de entrega.");
    return { ...s, estado, historial: [...s.historial, evento(`Estado: ${nombreEstadoServicio(estado)}`, persona)] };
  });
}

export interface DatosEntrega {
  fecha: string;
  recibidoPor: string;
  dni: string;
  clausulasAceptadas: boolean;
}

/** Entrega al cliente: exige aceptación de cláusulas y arranca la garantía del servicio (7 días). */
export function entregarServicio(id: string, d: DatosEntrega, persona: string): ServicioTecnico {
  if (!d.recibidoPor.trim() || !d.dni.trim()) throw new ErpError("Indique quién recibe el equipo (nombre y DNI).");
  if (!d.clausulasAceptadas) throw new ErpError("El cliente debe aceptar las cláusulas del acta de entrega.");
  return actualizar(id, (s) => {
    if (s.estado !== "LISTO") throw new ErpError("Solo se entrega un equipo con estado 'Listo para entregar'.");
    const garantiaHasta = sumarDias(d.fecha, DIAS_GARANTIA_SERVICIO);
    // Los repuestos salen del stock al entregar. Si falta stock, descontarStock lanza error y no se entrega.
    if (!s.stockDescontado) {
      const items = s.repuestos.filter((r) => !r.libre && Number(r.cantidad) > 0).map((r) => {
        const item = getStock().find((x) => x.id === r.stockId && x.sede === s.sedeStock);
        if (!item) throw new ErpError(`El repuesto ${r.descripcion || r.stockId} ya no está en el Almacén.`);
        return { nombre: item.nombre, unidad: item.unidad, cantidad: Number(r.cantidad) };
      });
      if (items.length) descontarStock(s.sedeStock, items, { tipo: "SALIDA-VENTA", documento: s.numero, motivo: "Servicio técnico" });
    }
    return {
      ...s,
      stockDescontado: true,
      estado: "ENTREGADO",
      fechaEntrega: d.fecha,
      garantiaHasta,
      entregaRecibidoPor: d.recibidoPor.trim(),
      entregaDni: d.dni.trim(),
      clausulasAceptadas: true,
      historial: [...s.historial, evento(`Entregado a ${d.recibidoPor.trim()}; garantía hasta ${garantiaHasta}`, persona)],
    };
  });
}

export function agregarSeguimiento(id: string, medio: SeguimientoServicio["medio"], detalle: string, persona: string): ServicioTecnico {
  if (!detalle.trim()) throw new ErpError("Escriba el detalle del seguimiento.");
  return actualizar(id, (s) => ({
    ...s,
    seguimientos: [...s.seguimientos, { fecha: hoy(), medio, detalle: detalle.trim(), persona }],
    historial: [...s.historial, evento("Seguimiento post venta", persona)],
  }));
}

export function anularServicio(id: string, motivo: string, persona: string): ServicioTecnico {
  if (!motivo.trim()) throw new ErpError("Indique el motivo de la anulación.");
  return actualizar(id, (s) => {
    if (s.estado === "ENTREGADO") throw new ErpError("Un equipo ya entregado no se anula: registre un seguimiento.");
    return { ...s, estado: "ANULADO", motivoAnulacion: motivo.trim(), historial: [...s.historial, evento(`Anulado: ${motivo.trim()}`, persona)] };
  });
}

/** Edita los datos del servicio mientras no esté entregado ni anulado. */
export function editarServicio(id: string, d: DatosServicio, persona: string): ServicioTecnico {
  const faltan = faltasServicio(d);
  if (faltan.length) throw new ErpError(faltan[0]);
  return actualizar(id, (s) => {
    if (s.estado === "ENTREGADO" || s.estado === "ANULADO") throw new ErpError("Este servicio ya no se puede editar.");
    const cli = getClientes().find((c) => c.id === d.clienteId);
    const val = validarCodigoMotor(d.codigoMotor);
    return {
      ...s,
      ...d,
      stockDescontado: s.stockDescontado,
      cliente: cli?.razonSocial ?? s.cliente,
      clienteRuc: cli ? cli.numDoc : s.clienteRuc,
      codigoMotor: d.codigoMotor.trim().toUpperCase(),
      validacion: val.estado,
      equipoId: val.equipo?.id ?? "",
      equipoVendidoA: val.equipo?.cliente ?? "",
      historial: [...s.historial, evento("Datos editados", persona)],
    };
  });
}

// ---------------------------------------------------------------------
// Facturación de repuestos (Williams 2026-12-29)
// ---------------------------------------------------------------------
/**
 * Arma el comprobante de los repuestos usados en un servicio ENTREGADO. Factura si el cliente tiene RUC,
 * boleta si no. Solo repuestos: la mano de obra, los insumos y los costos indirectos no van en la factura.
 * Los repuestos ya salieron del stock al entregar, así que el comprobante no vuelve a descontarlo.
 */
export interface LineaFacturaRepuesto {
  descripcion: string;
  cantidad: number;
  precio: number; // con IGV
}

/** Factura de repuestos del servicio que sigue vigente (no anulada), o undefined. Una anulada permite volver a emitir. */
export function facturaVigenteServicio(s: Pick<ServicioTecnico, "comprobanteId">, comprobantes: ComprobanteVenta[] = getComprobantes()): ComprobanteVenta | undefined {
  if (!s.comprobanteId) return undefined;
  return comprobantes.find((c) => c.id === s.comprobanteId && c.estado !== "ANULADO");
}

export function datosFacturaRepuestos(s: ServicioTecnico, clientes: Cliente[] = getClientes(), lineasEditadas?: LineaFacturaRepuesto[]): DatosComprobante {
  if (s.estado !== "ENTREGADO") throw new ErpError("Solo se factura un servicio ya entregado.");
  const vigente = facturaVigenteServicio(s);
  if (vigente) throw new ErpError(`Los repuestos de ${s.numero} ya están facturados (${vigente.numero}). Anule esa factura para volver a emitir.`);
  const cli = clientes.find((c) => c.id === s.clienteId);
  if (!cli) throw new ErpError("El cliente del servicio ya no está en la base de clientes.");
  // Líneas: las que Williams editó en la vista previa, o los repuestos del servicio
  const reps: LineaFacturaRepuesto[] = lineasEditadas
    ? lineasEditadas.filter((l) => l.descripcion.trim() || Number(l.cantidad) > 0)
    : s.repuestos.filter((r) => Number(r.cantidad) > 0).map((r) => ({ descripcion: r.descripcion, cantidad: Number(r.cantidad), precio: Number(r.precioUnitario) }));
  if (!reps.length) throw new ErpError("No hay repuestos para facturar.");
  if (reps.some((r) => !(Number(r.cantidad) > 0))) throw new ErpError("Cada repuesto necesita una cantidad mayor a cero.");
  if (reps.some((r) => !(Number(r.precio) > 0))) throw new ErpError("Todos los repuestos deben tener precio mayor a 0 para facturar.");
  if (reps.some((r) => !r.descripcion.trim())) throw new ErpError("Escriba la descripción de cada repuesto.");
  const items = reps.map((r) =>
    calcularLinea({
      ...lineaVacia(),
      productoNombre: "",
      descripcion: `${r.descripcion.trim()} (${s.numero})`,
      unidad: "UND",
      cantidad: Number(r.cantidad),
      precio: Number(r.precio),
    })
  );
  return {
    tipo: cli.tipoDoc === "RUC" ? "FACTURA" : "BOLETA",
    fecha: hoy(),
    clienteId: s.clienteId,
    items,
    conIgv: true,
    preciosConIgv: true,
    descuento: 0,
    formaPago: "CONTADO",
    condPagoId: "",
    diasCredito: 0,
    nCuotas: 0,
    inicial: 0,
    lugarEntrega: "",
    origenServicio: { id: s.id, numero: s.numero },
  };
}

/** Emite la factura o boleta de los repuestos de un servicio y la deja vinculada al servicio. */
export async function facturarRepuestosServicio(
  id: string,
  cobro: {
    condPagoId: string;
    cuenta: string;
    medio: "CAJA" | "BANCO";
    lineas?: LineaFacturaRepuesto[];
    /** Crédito: pago inicial. Contado: se ignora (cobra el total). */
    inicial?: number;
    nroOperacion?: string;
    adjunto?: AdjuntoOperacion;
  },
  persona: string,
  rol: Rol
): Promise<ComprobanteVenta> {
  if (!puede(rol, "venta.gestionar")) throw new ErpError("Su usuario no puede emitir comprobantes.");
  const s = getServicios().find((x) => x.id === id);
  if (!s) throw new ErpError("No se encontró el servicio.");
  const cond = getCondicionesPago().find((c) => c.id === cobro.condPagoId);
  if (!cond) throw new ErpError("Seleccione la condición de pago.");
  const forma = formaDeCondicion(cond);
  // RUC nuevo: se verifica en SUNAT una sola vez y queda registrado; si ya está, no vuelve a consultarse
  const cli = getClientes().find((c) => c.id === s.clienteId);
  if (cli?.tipoDoc === "RUC") await validarRuc(cli.numDoc);
  const base = datosFacturaRepuestos(s, getClientes(), cobro.lineas);
  const total = totalesVenta(base.items, true, 0, true).total;
  const inicial = forma === "CONTADO" ? total : r2(Math.max(0, Number(cobro.inicial) || 0));
  if (forma !== "CONTADO" && inicial >= total) throw new ErpError("El pago inicial no puede cubrir todo el total: use contado.");
  const datos: DatosComprobante = {
    ...base,
    condPagoId: cond.id,
    formaPago: forma,
    diasCredito: forma === "CONTADO" ? 0 : cond.dias ?? 0,
    inicial: forma === "CONTADO" ? 0 : inicial,
  };
  // Pago: si hay cobro y el monto pasa el tope, exige N° de operación y voucher; el N° no puede repetirse
  if (inicial > 0) {
    const errOp = errorOperacionObligatoria(inicial, esCuentaDolares(cobro.cuenta), { nroOperacion: cobro.nroOperacion, adjunto: cobro.adjunto });
    if (errOp) throw new ErpError(errOp);
    if (cobro.nroOperacion) exigirOperacionUnica(cobro.nroOperacion);
  }
  const c = await emitirComprobante(datos, persona, rol, {
    medio: cobro.medio,
    cuenta: cobro.cuenta,
    referencia: cobro.nroOperacion,
    adjunto: cobro.adjunto,
  });
  actualizar(s.id, (x) => ({
    ...x,
    comprobanteId: c.id,
    comprobanteNumero: c.numero,
    historial: [...x.historial, evento(`Repuestos facturados: ${c.numero}`, persona)],
  }));
  return c;
}

function actualizar(id: string, fn: (s: ServicioTecnico) => ServicioTecnico): ServicioTecnico {
  const lista = getServicios();
  const actual = lista.find((x) => x.id === id);
  if (!actual) throw new ErpError("No se encontró el servicio.");
  const nuevo = fn(actual);
  escribir(KEYS.SERVICIOS_TEC, lista.map((x) => (x.id === id ? nuevo : x)));
  return nuevo;
}

/** Foto del ingreso (la reducción se hace con reducirFoto de lib/equipos). */
export function agregarFotos(id: string, fotos: FotoEquipo[]): ServicioTecnico {
  return actualizar(id, (s) => ({ ...s, fotos: [...s.fotos, ...fotos] }));
}
