// Secocha › Mantenimientos (Williams 2026-12-08): orden de mantenimiento, reparación o garantía de fábrica,
// en taller o en labor minera. Reporte con fecha, empresa, contacto del representante, repuestos, tiempo de
// trabajo, mecánico, quién autorizó y reporte del mecánico. El cobro pasa por una nota de pedido APROBADA
// (cuentas por cobrar) y de ahí al comprobante electrónico, igual que una venta de Secocha.
// Nada se borra: las órdenes se anulan con motivo.

import {
  ErpError,
  KEYS,
  descontarStock,
  devolverStock,
  enSucursal,
  escribir,
  getVistaSede,
  hoy,
  leer,
  nuevoEvento,
  puede,
  r2,
  siguienteNumero,
  uid,
} from "./storage";
import { aprobarNPSinDespacho, calcularLinea, crearNotaPedido, getClientes, getNotasPedido, lineaVacia, type DatosNP } from "./ventas";
import type { LineaVenta, LugarMantenimiento, OrdenMantenimiento, Rol, TipoMantenimiento } from "./types";

export const TIPOS_MANTENIMIENTO: { value: TipoMantenimiento; label: string }[] = [
  { value: "MANTENIMIENTO", label: "Mantenimiento" },
  { value: "REPARACION", label: "Reparación" },
  { value: "GARANTIA", label: "Garantía de fábrica" },
];

export const LUGARES_MANTENIMIENTO: { value: LugarMantenimiento; label: string }[] = [
  { value: "TALLER", label: "En taller" },
  { value: "LABOR_MINERA", label: "En labor minera" },
];

export const nombreTipoOM = (t: TipoMantenimiento) => TIPOS_MANTENIMIENTO.find((x) => x.value === t)?.label ?? t;
export const nombreLugarOM = (l: LugarMantenimiento) => LUGARES_MANTENIMIENTO.find((x) => x.value === l)?.label ?? l;

export const getMantenimientos = () => leer<OrdenMantenimiento[]>(KEYS.MANTENIMIENTOS_SEC, []);

export type DatosOM = Omit<OrdenMantenimiento, "id" | "numero" | "cliente" | "clienteDoc" | "estado" | "npId" | "npNumero" | "stockDescontado" | "motivoAnulacion" | "creadoPor" | "historial">;

export const omVacia = (): DatosOM => ({
  fecha: hoy(),
  tipo: "MANTENIMIENTO",
  lugar: "TALLER",
  ubicacion: "",
  clienteId: "",
  contactoNombre: "",
  contactoTelefono: "",
  equipo: "",
  equipoSerie: "",
  horometro: "",
  repuestos: [],
  horaInicio: "",
  horaFin: "",
  horas: 0,
  tarifaHora: 0,
  mecanicos: "",
  autorizadoPor: "",
  falla: "",
  trabajoRealizado: "",
  recomendaciones: "",
  observaciones: "",
});

/** Horas entre "08:00" y "12:30" (si fin < inicio, cruza la medianoche). 0 si falta alguna. */
export function horasEntre(inicio: string, fin: string): number {
  const m = (t: string) => {
    const [h, mm] = t.split(":").map(Number);
    return Number.isFinite(h) && Number.isFinite(mm) ? h * 60 + mm : NaN;
  };
  const a = m(inicio);
  const b = m(fin);
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return r2(((b - a + 24 * 60) % (24 * 60)) / 60);
}

/** Repuestos con datos (descripción o producto) y cantidad > 0. */
const repuestosValidos = (l: LineaVenta[]) => l.map(calcularLinea).filter((x) => x.descripcion.trim() || x.productoNombre.trim());

export const esGarantia = (o: Pick<OrdenMantenimiento, "tipo">) => o.tipo === "GARANTIA";

/** Totales de la orden (precios con IGV): repuestos + mano de obra. En garantía es referencial (no se cobra). */
export function totalesOM(o: Pick<OrdenMantenimiento, "repuestos" | "horas" | "tarifaHora">) {
  const repuestos = r2(repuestosValidos(o.repuestos).reduce((a, l) => a + l.total, 0));
  const manoObra = r2((Number(o.horas) || 0) * (Number(o.tarifaHora) || 0));
  return { repuestos, manoObra, total: r2(repuestos + manoObra) };
}

function exigirSecocha(): string {
  const v = getVistaSede();
  if (!enSucursal() || v?.modo !== "sucursal") throw new ErpError("Las órdenes de mantenimiento son de Secocha.");
  return v.propia;
}

/** Valida los datos de registro (cliente, servicio, equipo) y devuelve cliente / repuestos limpios. */
function armar(d: DatosOM) {
  const cliente = getClientes().find((c) => c.id === d.clienteId);
  if (!cliente) throw new ErpError("Seleccione la empresa (cliente) a quien se realiza el servicio.");
  if (!d.fecha) throw new ErpError("Indique la fecha del servicio.");
  if (!d.contactoNombre.trim()) throw new ErpError("Indique el nombre del representante del cliente.");
  if (!/^[+\d][\d\s-]{5,}$/.test(d.contactoTelefono.trim())) throw new ErpError("Indique el número de contacto del representante (solo dígitos).");
  if (!d.equipo.trim()) throw new ErpError("Describa el equipo atendido.");
  if (d.lugar === "LABOR_MINERA" && !d.ubicacion.trim()) throw new ErpError("Indique la labor minera (mina, nivel, tajo…).");
  const repuestos = repuestosValidos(d.repuestos).map((l) => ({ ...l, descripcion: (l.descripcion || l.productoNombre).trim() }));
  if (repuestos.some((l) => !(l.cantidad > 0))) throw new ErpError("Las cantidades de los repuestos deben ser mayores a 0.");
  const horas = d.horaInicio && d.horaFin && !(Number(d.horas) > 0) ? horasEntre(d.horaInicio, d.horaFin) : r2(Math.max(0, Number(d.horas) || 0));
  return {
    ...d,
    cliente: cliente.razonSocial,
    clienteDoc: `${cliente.tipoDoc} ${cliente.numDoc}`,
    contactoNombre: d.contactoNombre.trim(),
    contactoTelefono: d.contactoTelefono.trim(),
    repuestos,
    horas,
    tarifaHora: d.tipo === "GARANTIA" ? 0 : r2(Math.max(0, Number(d.tarifaHora) || 0)),
  };
}

function actualizar(id: string, fn: (o: OrdenMantenimiento) => OrdenMantenimiento): OrdenMantenimiento {
  const lista = getMantenimientos();
  const i = lista.findIndex((o) => o.id === id);
  if (i < 0) throw new ErpError("Orden de mantenimiento no encontrada.");
  lista[i] = fn(lista[i]);
  escribir(KEYS.MANTENIMIENTOS_SEC, lista);
  return lista[i];
}

export async function crearMantenimiento(d: DatosOM, usuario: string, rol: Rol): Promise<OrdenMantenimiento> {
  exigirSecocha();
  const base = armar(d);
  const numero = await siguienteNumero("OM");
  const om: OrdenMantenimiento = {
    ...base,
    id: uid(),
    numero,
    estado: "ABIERTA",
    creadoPor: usuario,
    historial: [nuevoEvento(rol, "Orden registrada", `${nombreTipoOM(base.tipo)} · ${nombreLugarOM(base.lugar)} · ${base.cliente}`)],
  };
  escribir(KEYS.MANTENIMIENTOS_SEC, [om, ...getMantenimientos()]);
  return om;
}

/** Se edita mientras está ABIERTA o TERMINADA (antes de generar el cobro o cerrar la garantía). */
export function editarMantenimiento(id: string, d: DatosOM, rol: Rol): OrdenMantenimiento {
  exigirSecocha();
  const base = armar(d);
  return actualizar(id, (o) => {
    if (o.estado !== "ABIERTA" && o.estado !== "TERMINADA") throw new ErpError(`La ${o.numero} está ${o.estado}: ya no se edita.`);
    const editada = { ...o, ...base };
    // Si la terminada pierde datos del reporte, vuelve a ABIERTA
    const estado = o.estado === "TERMINADA" && faltaReporte(editada).length ? "ABIERTA" : o.estado;
    return { ...editada, estado, historial: [...o.historial, nuevoEvento(rol, "Orden editada")] };
  });
}

/** Lo que falta para dar el servicio por terminado (reporte completo). */
export function faltaReporte(o: Pick<OrdenMantenimiento, "mecanicos" | "autorizadoPor" | "horas" | "falla" | "trabajoRealizado">): string[] {
  const f: string[] = [];
  if (!o.mecanicos.trim()) f.push("mecánico que realizó el servicio");
  if (!o.autorizadoPor.trim()) f.push("quién autorizó el servicio");
  if (!(o.horas > 0)) f.push("tiempo de trabajo (horas)");
  if (!o.falla.trim()) f.push("falla / diagnóstico");
  if (!o.trabajoRealizado.trim()) f.push("trabajo realizado (reporte del mecánico)");
  return f;
}

export function terminarMantenimiento(id: string, rol: Rol): OrdenMantenimiento {
  exigirSecocha();
  return actualizar(id, (o) => {
    if (o.estado !== "ABIERTA") throw new ErpError(`La ${o.numero} está ${o.estado}.`);
    const falta = faltaReporte(o);
    if (falta.length) throw new ErpError(`Para terminar falta: ${falta.join(", ")}.`);
    return { ...o, estado: "TERMINADA", historial: [...o.historial, nuevoEvento(rol, "Servicio terminado", `${o.horas} h · ${o.mecanicos}`)] };
  });
}

/** Líneas de la nota de pedido: repuestos (mueven stock si son de almacén) + mano de obra (servicio). */
export function lineasCobroOM(o: OrdenMantenimiento): LineaVenta[] {
  const lineas: LineaVenta[] = o.repuestos.map((l) => ({ ...l, id: uid() }));
  if (o.horas > 0 && o.tarifaHora > 0)
    lineas.push(
      calcularLinea({
        ...lineaVacia(),
        productoNombre: "",
        descripcion: `Mano de obra: ${nombreTipoOM(o.tipo).toLowerCase()} ${o.equipo}${o.equipoSerie ? ` (serie ${o.equipoSerie})` : ""} · ${o.numero}`,
        unidad: "HORA",
        cantidad: o.horas,
        precio: o.tarifaHora,
      })
    );
  return lineas;
}

/**
 * Mantenimiento / reparación TERMINADA → nota de pedido APROBADA (descuenta los repuestos del stock de Secocha).
 * Queda en Cuentas por cobrar y con el botón Facturar para emitir la factura o boleta electrónica.
 */
export async function generarCobroOM(
  id: string,
  cobro: Pick<DatosNP, "condPagoId" | "diasCredito" | "condPagoDetalle">,
  usuario: string,
  rol: Rol
): Promise<string> {
  exigirSecocha();
  if (!puede(rol, "venta.gestionar")) throw new ErpError("Su usuario no puede generar cobros (notas de pedido).");
  const o = getMantenimientos().find((x) => x.id === id);
  if (!o) throw new ErpError("Orden de mantenimiento no encontrada.");
  if (esGarantia(o)) throw new ErpError("La garantía de fábrica no se cobra: ciérrela sin cobro.");
  const npPrevia = o.npId ? getNotasPedido().find((n) => n.id === o.npId) : undefined;
  if (npPrevia && npPrevia.estado !== "ANULADA") throw new ErpError(`La ${o.numero} ya tiene la nota de pedido ${o.npNumero}.`);
  // CERRADA con su NP anulada: se puede volver a generar el cobro
  const reabrible = o.estado === "CERRADA" && npPrevia?.estado === "ANULADA";
  if (o.estado !== "TERMINADA" && !reabrible)
    throw new ErpError(o.estado === "ABIERTA" ? `Termine la ${o.numero} (reporte del mecánico) antes de cobrar.` : `La ${o.numero} está ${o.estado}.`);
  const items = lineasCobroOM(o);
  if (!items.length) throw new ErpError("No hay nada que cobrar: agregue repuestos con precio o la tarifa por hora de la mano de obra.");
  if (items.some((l) => !(l.precio > 0))) throw new ErpError("Todos los repuestos deben tener precio mayor a 0 para cobrar.");
  const np = await crearNotaPedido(
    {
      fecha: hoy(),
      clienteId: o.clienteId,
      condPagoId: cobro.condPagoId,
      diasCredito: cobro.diasCredito,
      condPagoDetalle: cobro.condPagoDetalle,
      validezDias: 1,
      fechaEntrega: o.fecha,
      lugarObra: o.lugar === "LABOR_MINERA" ? o.ubicacion : o.ubicacion || "Taller Secocha",
      items,
      conIgv: true,
      preciosConIgv: true,
      descuento: 0,
      observaciones: `${nombreTipoOM(o.tipo)} ${o.numero} · ${o.equipo} · Mecánico: ${o.mecanicos} · Autorizó: ${o.autorizadoPor}`,
    },
    usuario,
    rol
  );
  // Aprobar descuenta los repuestos del stock de Secocha y deja la NP en Cuentas por cobrar
  try {
    await aprobarNPSinDespacho(np.id, usuario, rol);
  } catch (e) {
    actualizar(id, (x) => ({ ...x, npId: np.id, npNumero: np.numero, historial: [...x.historial, nuevoEvento(rol, "Nota de pedido creada sin aprobar", `${np.numero}: ${(e as Error).message}`)] }));
    throw new ErpError(`Se creó la ${np.numero} pero no se pudo aprobar: ${(e as Error).message} Apruébela desde Notas de pedido.`);
  }
  actualizar(id, (x) => ({
    ...x,
    estado: "CERRADA",
    npId: np.id,
    npNumero: np.numero,
    historial: [...x.historial, nuevoEvento(rol, "Cobro generado", `${np.numero} aprobada · en cuentas por cobrar`)],
  }));
  return np.id;
}

/** Garantía de fábrica TERMINADA → cerrada sin cobro; los repuestos de almacén salen del stock de Secocha. */
export function cerrarGarantiaOM(id: string, rol: Rol): OrdenMantenimiento {
  const sede = exigirSecocha();
  const o = getMantenimientos().find((x) => x.id === id);
  if (!o) throw new ErpError("Orden de mantenimiento no encontrada.");
  if (!esGarantia(o)) throw new ErpError("Solo la garantía de fábrica se cierra sin cobro.");
  if (o.estado !== "TERMINADA") throw new ErpError(o.estado === "ABIERTA" ? `Termine la ${o.numero} (reporte del mecánico) antes de cerrarla.` : `La ${o.numero} está ${o.estado}.`);
  const salidas = o.repuestos.filter((l) => l.productoNombre.trim()).map((l) => ({ nombre: l.productoNombre, unidad: l.unidad, cantidad: l.cantidad }));
  if (salidas.length) descontarStock(sede, salidas, { tipo: "SALIDA-VENTA", documento: o.numero, motivo: "Garantía de fábrica (sin cobro)" });
  return actualizar(id, (x) => ({
    ...x,
    estado: "CERRADA",
    stockDescontado: salidas.length > 0,
    historial: [...x.historial, nuevoEvento(rol, "Garantía cerrada sin cobro", salidas.length ? "Repuestos descontados del stock de Secocha" : undefined)],
  }));
}

/** Anula con motivo (nunca se borra). Si la NP de cobro sigue vigente, se anula primero la NP. Garantía cerrada: devuelve el stock. */
export function anularMantenimiento(id: string, motivo: string, rol: Rol): OrdenMantenimiento {
  const sede = exigirSecocha();
  if (!motivo.trim()) throw new ErpError("Indique el motivo de la anulación.");
  const o = getMantenimientos().find((x) => x.id === id);
  if (!o) throw new ErpError("Orden de mantenimiento no encontrada.");
  if (o.estado === "ANULADA") throw new ErpError("Ya está anulada.");
  const np = o.npId ? getNotasPedido().find((n) => n.id === o.npId) : undefined;
  if (np && np.estado !== "ANULADA") throw new ErpError(`Anule primero la nota de pedido ${np.numero} (o su comprobante): ahí se devuelve el stock y se quita el cobro.`);
  if (o.stockDescontado)
    devolverStock(
      sede,
      o.repuestos.filter((l) => l.productoNombre.trim()).map((l) => ({ nombre: l.productoNombre, unidad: l.unidad, cantidad: l.cantidad })),
      { tipo: "INGRESO", documento: `ANULACION ${o.numero}`, motivo: motivo.trim() }
    );
  return actualizar(id, (x) => ({
    ...x,
    estado: "ANULADA",
    motivoAnulacion: motivo.trim(),
    stockDescontado: false,
    historial: [...x.historial, nuevoEvento(rol, "Anulada", motivo.trim())],
  }));
}
