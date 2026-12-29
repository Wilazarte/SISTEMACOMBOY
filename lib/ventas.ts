"use client";

import { PIN_ERP } from "./pin";
import { errorOperacionObligatoria, esCuentaDolares, normalizarOperacion } from "./operacion";

// =====================================================================
// VENTAS — flujo COMBOY VID:
// Nota de Pedido -> Aprobada -> Factura/Boleta -> Orden de Despacho (Almacén) -> Cobro
// Toda la lógica pasa por aquí; los datos se sincronizan con Supabase vía lib/storage.ts.
// =====================================================================

import {
  ErpError,
  exigirOperacionUnica,
  IGV,
  desglosarIgv,
  KEYS,
  descontarStock,
  escribir,
  esperarGuardado,
  getStock,
  puede,
  hoy,
  leer,
  marcarEditado,
  nuevoEvento,
  r2,
  rucValido,
  serieSede,
  devolverStock,
  enSucursal,
  getVistaSede,
  siguienteNumero,
  sumarDias,
  uid,
} from "./storage";
import type { CotizacionVenta } from "./types";
import { exigirRucSunat } from "./ruc";
import { LARGO_DOCUMENTO, validarDocumentoPersona } from "./dni";
import { esSoporte, getSesion } from "./auth";
import { disponibleEquipo, equipoDeLinea, liberarEquiposVendidos, marcarEquiposVendidos, sedeEquipo } from "./equipos";
import { getDerivaciones, getReqsSuc, getSucursal, marcarAceptadoVentas, type ProductoTraslado, type Traslado } from "./sucursal";
import { asientoAjusteVenta, asientoDe, asientoNotaPedido, eliminarAsientosDiario, esAsientoContable, revertirAsiento, revertirAsientoId } from "./contable";
import type {
  AdjuntoOperacion,
  AsientoContable,
  ClasificacionCliente,
  Cliente,
  CobroVenta,
  ComprobanteExterno,
  ConstanciaNoAdeudo,
  ComprobanteVenta,
  CondicionPago,
  CostosNP,
  Cuota,
  DatosDespacho,
  LugarEntrega,
  ArchivoAdjunto,
  FormaPagoVenta,
  LineaDespacho,
  LineaVenta,
  MovimientoDespacho,
  NotaPedido,
  OrdenDespacho,
  OrigenSecocha,
  Rol,
  TipoComprobanteExterno,
  TipoComprobanteVenta,
  TipoDocCliente,
} from "./types";

export const getClientes = () => leer<Cliente[]>(KEYS.CLIENTES, []);

// ---------------------------------------------------------------------
// Clasificación de clientes (lista editable, compartida por Arequipa y Secocha)
// ---------------------------------------------------------------------

/** Clasificaciones iniciales: valen mientras nadie haya guardado la lista propia. */
export const CLASIFICACIONES_DEFECTO = ["A1", "VIP", "DISTRIBUIDOR", "NORMAL", "NUEVO"];

/** Nombres de clasificación en orden. Recibe la lista guardada (useStore) o la lee de la caché. */
export function clasificacionesCliente(guardadas: ClasificacionCliente[] = leer<ClasificacionCliente[]>(KEYS.CLASIF_CLIENTES, [])): string[] {
  if (guardadas.length === 0) return [...CLASIFICACIONES_DEFECTO];
  return [...guardadas].sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre)).map((c) => c.nombre);
}

/** Guarda la lista completa de clasificaciones (en el orden recibido). Una en uso por clientes no se puede quitar. */
export function guardarClasificaciones(nombres: string[]): void {
  const limpias: string[] = [];
  for (const n of nombres) {
    const nombre = n.trim().replace(/\s+/g, " ").toUpperCase();
    if (nombre && !limpias.includes(nombre)) limpias.push(nombre);
  }
  if (limpias.length === 0) throw new ErpError("Deje al menos una clasificación.");
  if (limpias.some((n) => n.length > 30)) throw new ErpError("Cada clasificación admite hasta 30 caracteres.");
  const enUso = Array.from(new Set(getClientes().map((c) => c.clasificacion).filter((c): c is string => !!c && !limpias.includes(c))));
  if (enUso.length) throw new ErpError(`Hay clientes con la clasificación ${enUso.join(", ")}: cámbielos antes de quitarla.`);
  const previas = leer<ClasificacionCliente[]>(KEYS.CLASIF_CLIENTES, []);
  escribir(
    KEYS.CLASIF_CLIENTES,
    limpias.map((nombre, i) => ({ id: previas.find((p) => p.nombre === nombre)?.id ?? uid(), nombre, orden: i + 1 })),
  );
}
export const getCondicionesPago = () => leer<CondicionPago[]>(KEYS.COND_PAGO, []);
export const getNotasPedido = () => leer<NotaPedido[]>(KEYS.NOTAS_PEDIDO, []);
export const getComprobantes = () => leer<ComprobanteVenta[]>(KEYS.COMPROBANTES, []);
export const getCobros = () => leer<CobroVenta[]>(KEYS.COBROS, []);
export const getAsientos = () => leer<AsientoContable[]>(KEYS.ASIENTOS, []);
export const getDespachos = () => leer<OrdenDespacho[]>(KEYS.DESPACHOS, []);

/** Versión segura (fecha vacía / DD/MM/YYYY / días inválidos): ver lib/storage.ts. */
export { sumarDias } from "./storage";

// ---------------------------------------------------------------------
// Cálculos
// ---------------------------------------------------------------------

/** Con medidas: m² = ancho × alto × cantidad y total = m² × precio. Sin medidas: total = cantidad × precio. */
export function calcularLinea(l: LineaVenta): LineaVenta {
  const ancho = Math.max(0, Number(l.ancho) || 0);
  const alto = Math.max(0, Number(l.alto) || 0);
  const cantidad = Math.max(0, Number(l.cantidad) || 0);
  const precio = Math.max(0, Number(l.precio) || 0);
  const m2 = ancho > 0 && alto > 0 ? Math.round(ancho * alto * cantidad * 10000) / 10000 : 0;
  return { ...l, ancho, alto, cantidad, precio, m2, total: r2((m2 > 0 ? m2 : cantidad) * precio) };
}

export const lineaVacia = (): LineaVenta => ({
  id: uid(),
  productoNombre: "",
  descripcion: "",
  unidad: "M2",
  ancho: 0,
  alto: 0,
  m2: 0,
  cantidad: 1,
  precio: 0,
  total: 0,
});

/**
 * Subtotal (con descuento), IGV 18 % opcional y total.
 * `preciosConIgv` (por defecto, Williams 2026-11-14): los precios se ingresan CON IGV; el descuento se resta del total
 * y se desglosa base = total / 1.18, IGV = total − base. Sin IGV (`conIgv = false`) el precio es final, sin desglose.
 * Documentos anteriores (`preciosConIgv = false`): precios sin IGV y se suma el 18 %.
 */
export function totalesVenta(items: LineaVenta[], conIgv: boolean, descuento: number, preciosConIgv = true) {
  const bruto = r2(items.reduce((a, l) => a + calcularLinea(l).total, 0));
  const desc = Math.min(Math.max(0, Number(descuento) || 0), bruto);
  if (preciosConIgv) {
    const t = desglosarIgv(bruto - desc, conIgv);
    return { bruto, descuento: desc, base: t.subtotal, igv: t.igv, total: t.total };
  }
  const base = r2(bruto - desc);
  const igv = conIgv ? r2(base * IGV) : 0;
  return { bruto, descuento: desc, base, igv, total: r2(base + igv) };
}

// ---------------------------------------------------------------------
// Clientes
// ---------------------------------------------------------------------

export const LARGO_DOC: Record<TipoDocCliente, string> = { ...LARGO_DOCUMENTO, CODIGO: "3 a 20 letras o números (lo designa usted)" };

/** Código de cliente sin RUC (solo Secocha): letras, números y guion. */
const CODIGO_CLIENTE = /^[A-Z0-9-]{3,20}$/;

export const validarDocumento = (tipo: TipoDocCliente, num: string): string | null =>
  tipo === "CODIGO" ? (CODIGO_CLIENTE.test(num) ? null : "El código debe tener de 3 a 20 letras, números o guion.") : validarDocumentoPersona(tipo, num);

/** Nombre que sale en cotización y nota de pedido: en Secocha el nombre comercial, si lo tiene. */
export const nombreEnDocumento = (c: Cliente): string => (c.nombreComercial?.trim() ? c.nombreComercial : c.razonSocial);

/** Arequipa: un cliente con nombre comercial no necesita RUC validado en SUNAT para cotización y NP (el comprobante sí). */
const sinSunatPorNombre = (c: Pick<Cliente, "nombreComercial">): boolean => !enSucursal() && !!c.nombreComercial?.trim();

export const clienteVacio = (): Cliente => ({
  id: "",
  tipoDoc: "RUC",
  numDoc: "",
  razonSocial: "",
  direccionFiscal: "",
  direccionesEntrega: [],
  telefono: "",
  email: "",
  contacto: "",
  condPagoId: "",
  lineaCredito: 0,
  estado: "ACTIVO",
  created_at: "",
  laborMinera: "",
  clasificacion: "NUEVO",
});

export function guardarCliente(data: Cliente): Cliente {
  const numDoc = data.numDoc.trim().toUpperCase();
  const err = validarDocumento(data.tipoDoc, numDoc);
  if (err) throw new ErpError(err);
  if (data.tipoDoc === "RUC") exigirRucSunat(numDoc, "del cliente", { sinSunat: sinSunatPorNombre({ nombreComercial: data.nombreComercial }) });
  // Persona con DNI: nombres y apellidos por separado (de RENIEC o a mano) y el nombre completo en razonSocial
  const persona = data.tipoDoc !== "RUC" && data.tipoDoc !== "CODIGO";
  const nombres = persona ? (data.nombres ?? "").trim().toUpperCase() : "";
  const apellidoPaterno = persona ? (data.apellidoPaterno ?? "").trim().toUpperCase() : "";
  const apellidoMaterno = persona ? (data.apellidoMaterno ?? "").trim().toUpperCase() : "";
  // Arequipa: con nombre comercial la razón social es opcional (si falta, queda el nombre comercial hasta validar el RUC)
  const razonSocial = (data.razonSocial.trim() || [nombres, apellidoPaterno, apellidoMaterno].filter(Boolean).join(" ") || (sinSunatPorNombre(data) ? data.nombreComercial?.trim() ?? "" : "")).toUpperCase();
  if (!razonSocial) throw new ErpError(persona ? "Ingrese los nombres y apellidos." : "Ingrese la razón social o nombres.");
  if (data.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email.trim())) throw new ErpError("Email inválido.");
  if (!(Number(data.lineaCredito) >= 0)) throw new ErpError("La línea de crédito no puede ser negativa.");
  const lista = getClientes();
  const dup = lista.find((c) => c.numDoc === numDoc && c.id !== data.id);
  if (dup) throw new ErpError(data.tipoDoc === "DNI" ? `Este DNI ya está registrado como ${dup.razonSocial}.` : `Ya existe un cliente con ${data.tipoDoc} ${numDoc}.`);
  const cliente: Cliente = {
    ...data,
    id: data.id || uid(),
    numDoc,
    razonSocial,
    nombres: nombres || undefined,
    apellidoPaterno: apellidoPaterno || undefined,
    apellidoMaterno: apellidoMaterno || undefined,
    dniVerificadoAt: data.tipoDoc === "DNI" ? data.dniVerificadoAt || undefined : undefined,
    direccionFiscal: data.direccionFiscal.trim(),
    direccionesEntrega: data.direccionesEntrega.map((d) => d.trim()).filter(Boolean),
    email: data.email.trim(),
    nombreComercial: (data.nombreComercial ?? "").trim().toUpperCase() || undefined,
    laborMinera: (data.laborMinera ?? "").trim().toUpperCase(),
    clasificacion: (data.clasificacion ?? "").trim().toUpperCase(),
    tipoPrecio: (data.tipoPrecio ?? "").trim() || undefined,
    lineaCredito: r2(Number(data.lineaCredito) || 0),
    created_at: data.created_at || new Date().toISOString(),
  };
  const i = lista.findIndex((c) => c.id === cliente.id);
  if (i >= 0) lista[i] = cliente;
  else lista.unshift(cliente);
  escribir(KEYS.CLIENTES, lista);
  return cliente;
}

export function eliminarCliente(id: string): void {
  const usado = getNotasPedido().some((n) => n.clienteId === id) || getComprobantes().some((c) => c.clienteId === id);
  if (usado) throw new ErpError("El cliente tiene notas de pedido o comprobantes: márquelo como INACTIVO en lugar de eliminarlo.");
  escribir(KEYS.CLIENTES, getClientes().filter((c) => c.id !== id));
}

/**
 * Guarda las filas validadas de la importación de clientes (lib/clientesExcel.ts). Nunca borra ni cambia lo que ya existe:
 * un documento nuevo se crea; uno ya registrado solo recibe los campos que estaban vacíos.
 */
export function guardarImportacionClientes(filas: { cliente: Cliente; existente?: Cliente }[]): { creados: number; completados: number } {
  const lista = getClientes();
  const r = { creados: 0, completados: 0 };
  const completables = ["razonSocial", "nombreComercial", "direccionFiscal", "telefono", "email", "contacto", "laborMinera", "clasificacion", "sedeId"] as const;
  for (const { cliente, existente } of filas) {
    if (existente) {
      const i = lista.findIndex((c) => c.id === existente.id);
      if (i < 0) continue;
      const actual = lista[i];
      const completado: Cliente = { ...actual };
      for (const k of completables) if (!actual[k] && cliente[k]) (completado as unknown as Record<string, unknown>)[k] = cliente[k];
      if (!actual.lineaCredito && cliente.lineaCredito) completado.lineaCredito = cliente.lineaCredito;
      if (JSON.stringify(completado) !== JSON.stringify(actual)) {
        lista[i] = completado;
        r.completados++;
      }
    } else {
      lista.unshift({ ...cliente, id: uid(), created_at: new Date().toISOString(), direccionesEntrega: [] });
      r.creados++;
    }
  }
  if (r.creados || r.completados) escribir(KEYS.CLIENTES, lista);
  return r;
}

/** Importar clientes desde Excel: columnas Tipo Doc, Numero, Razon Social, Direccion, Telefono, Email, Contacto, Linea Credito. */
export function importarClientes(filas: Record<string, unknown>[]): { creados: number; actualizados: number; errores: string[] } {
  const lista = getClientes();
  const r = { creados: 0, actualizados: 0, errores: [] as string[] };
  const v = (f: Record<string, unknown>, ...k: string[]) => String(k.map((x) => f[x]).find((x) => x !== undefined && x !== "") ?? "").trim();
  filas.forEach((f, i) => {
    const numDoc = v(f, "Numero", "Número", "Num Doc", "RUC", "DNI").toUpperCase();
    if (!numDoc) return;
    const tipoTxt = v(f, "Tipo Doc", "Tipo", "TipoDoc").toUpperCase();
    const tipoDoc: TipoDocCliente = tipoTxt === "DNI" || tipoTxt === "CE" || tipoTxt === "RUC" || tipoTxt === "PASAPORTE" ? tipoTxt : numDoc.length === 8 ? "DNI" : "RUC";
    const err = validarDocumento(tipoDoc, numDoc);
    const razon = v(f, "Razon Social", "Razón Social", "Nombres", "Cliente");
    if (err || !razon) {
      r.errores.push(`Fila ${i + 2}: ${err ?? "falta razón social"}`);
      return;
    }
    const previo = lista.find((c) => c.numDoc === numDoc);
    const c: Cliente = {
      ...(previo ?? clienteVacio()),
      id: previo?.id ?? uid(),
      tipoDoc,
      numDoc,
      razonSocial: razon.toUpperCase(),
      direccionFiscal: v(f, "Direccion", "Dirección", "Direccion Fiscal") || previo?.direccionFiscal || "",
      telefono: v(f, "Telefono", "Teléfono") || previo?.telefono || "",
      email: v(f, "Email", "Correo") || previo?.email || "",
      contacto: v(f, "Contacto") || previo?.contacto || "",
      laborMinera: v(f, "Labor Minera", "Labor minera", "Labor").toUpperCase() || previo?.laborMinera || "",
      clasificacion: v(f, "Clasificacion", "Clasificación").toUpperCase() || previo?.clasificacion || "NUEVO",
      lineaCredito: Number(v(f, "Linea Credito", "Línea Crédito", "Linea de Credito")) || previo?.lineaCredito || 0,
      created_at: previo?.created_at ?? new Date().toISOString(),
    };
    if (previo) {
      lista[lista.indexOf(previo)] = c;
      r.actualizados++;
    } else {
      lista.unshift(c);
      r.creados++;
    }
  });
  if (r.creados || r.actualizados) escribir(KEYS.CLIENTES, lista);
  return r;
}

// ---------------------------------------------------------------------
// Condiciones de pago
// ---------------------------------------------------------------------

export const TIPOS_CONDICION: Record<CondicionPago["tipo"], string> = {
  CONTADO: "Contado",
  CREDITO: "Crédito (pide días)",
  PERSONALIZADO: "Personalizado",
};

export const MEDIOS_PAGO = ["EFECTIVO", "TRANSFERENCIA", "DEPOSITO", "YAPE", "PLIN", "TARJETA"] as const;

/** Crédito o personalizado: la nota de pedido pide días y calcula la fecha de vencimiento. */
export const pideDias = (c?: CondicionPago): boolean => !!c && (c.tipo === "CREDITO" || c.tipo === "PERSONALIZADO");

export function guardarCondicion(data: CondicionPago): void {
  const codigo = data.codigo.trim().toUpperCase().replace(/\s+/g, "");
  if (!codigo) throw new ErpError("Ingrese el código.");
  if (!data.nombre.trim()) throw new ErpError("Ingrese el nombre.");
  if (!(data.tipo in TIPOS_CONDICION)) throw new ErpError("Seleccione el tipo de condición.");
  const dias = data.tipo === "CONTADO" ? 0 : Number(data.dias);
  if (!(Number.isInteger(dias) && dias >= 0 && dias <= 365)) throw new ErpError("Los días deben ser un entero entre 0 y 365.");
  if (data.tipo === "CREDITO" && dias < 1) throw new ErpError("Una condición de crédito necesita días (mayor a 0).");
  if (!(data.porcentajeInicial >= 0 && data.porcentajeInicial <= 100)) throw new ErpError("El % inicial debe estar entre 0 y 100.");
  const lista = getCondicionesPago();
  if (lista.some((c) => c.codigo === codigo && c.id !== data.id)) throw new ErpError(`El código ${codigo} ya existe.`);
  const c: CondicionPago = {
    ...data,
    id: data.id || uid(),
    codigo,
    nombre: data.nombre.trim(),
    dias,
    medio: data.tipo === "CONTADO" ? data.medio || undefined : undefined,
    porcentajeInicial: Number(data.porcentajeInicial),
    orden: data.orden ?? 100,
  };
  const i = lista.findIndex((x) => x.id === c.id);
  if (i >= 0) lista[i] = c;
  else lista.push(c);
  escribir(KEYS.COND_PAGO, lista);
}

export function eliminarCondicion(id: string): void {
  const usada =
    getNotasPedido().some((n) => n.condPagoId === id) || getComprobantes().some((c) => c.condPagoId === id) || getClientes().some((c) => c.condPagoId === id);
  if (usada) throw new ErpError("La condición está en uso: desactívela en lugar de eliminarla.");
  escribir(KEYS.COND_PAGO, getCondicionesPago().filter((c) => c.id !== id));
}

/** Forma de pago del comprobante según la condición (y los días elegidos en la nota de pedido). */
export function formaDeCondicion(c?: CondicionPago, dias = c?.dias ?? 0): FormaPagoVenta {
  if (!c || (dias === 0 && c.porcentajeInicial === 0 && !c.contraentrega)) return "CONTADO";
  return "CREDITO";
}

/**
 * Días y vencimiento de la nota de pedido según la condición:
 * contado -> sin días; crédito -> días > 0 (por defecto los de la condición); personalizado -> días ≥ 0 y detalle libre.
 */
export function plazoNP(cond: CondicionPago, fecha: string, dias?: number, detalle?: string): Pick<NotaPedido, "diasCredito" | "fechaVencimiento" | "condPagoDetalle"> {
  if (!pideDias(cond)) return { diasCredito: 0, fechaVencimiento: undefined, condPagoDetalle: undefined };
  const d = dias === undefined || Number.isNaN(dias) ? cond.dias : Number(dias);
  if (!Number.isInteger(d) || d < 0 || d > 365) throw new ErpError("Los días de crédito deben ser un entero entre 0 y 365.");
  if (cond.tipo === "CREDITO" && d < 1) throw new ErpError("Indique los días de crédito (mayor a 0).");
  return {
    diasCredito: d,
    fechaVencimiento: sumarDias(fecha, d),
    condPagoDetalle: cond.tipo === "PERSONALIZADO" ? detalle?.trim() || undefined : undefined,
  };
}

// ---------------------------------------------------------------------
// Notas de pedido
// ---------------------------------------------------------------------

export type DatosNP = Pick<
  NotaPedido,
  "fecha" | "clienteId" | "condPagoId" | "validezDias" | "fechaEntrega" | "lugarObra" | "items" | "conIgv" | "descuento" | "observaciones"
> &
  Partial<Pick<NotaPedido, "diasCredito" | "condPagoDetalle" | "preciosConIgv">>;

function prepararLineas(items: LineaVenta[]): LineaVenta[] {
  const lineas = items.map(calcularLinea).filter((l) => l.descripcion.trim() || l.productoNombre.trim());
  if (lineas.length === 0) throw new ErpError("Agregue al menos un producto o servicio.");
  if (lineas.some((l) => !(l.cantidad > 0))) throw new ErpError("Todas las cantidades deben ser mayores a 0.");
  if (lineas.some((l) => !(l.precio > 0))) throw new ErpError("Todas las líneas deben tener precio mayor a 0.");
  if (lineas.some((l) => (l.ancho > 0) !== (l.alto > 0))) throw new ErpError("Si indica medidas, ingrese ancho y alto.");
  return lineas.map((l) => ({ ...l, descripcion: (l.descripcion || l.productoNombre).trim() }));
}

export async function crearNotaPedido(data: DatosNP, vendedor: string, rol: Rol): Promise<NotaPedido> {
  const base = armarNP(data);
  const numero = await siguienteNumero("NP");
  const np: NotaPedido = {
    ...base,
    id: uid(),
    numero,
    vendedor,
    estado: "PENDIENTE",
    historial: [nuevoEvento(rol, "Nota de pedido registrada", `${base.cliente} · ${vendedor}`)],
  };
  escribir(KEYS.NOTAS_PEDIDO, [np, ...getNotasPedido()]);
  return np;
}

/**
 * Quién edita una NP: solo PENDIENTE (aún sin orden de despacho ni asiento), y solo su vendedor o el creador.
 * Una APROBADA ya generó OD y asiento contable: se anula y se duplica.
 */
export function permisoEditarNP(n: NotaPedido, sesion: { usuario: string; rol: string; soloLectura: boolean } | null): { ok: boolean; motivo: string } {
  if (n.estado === "ANULADA") return { ok: false, motivo: "Documento anulado: solo ver" };
  if (n.origen === "SECOCHA") return { ok: false, motivo: "Nota de pedido de Secocha: se modifica con Costear" };
  if (n.estado !== "PENDIENTE") return { ok: false, motivo: "Documento ya procesado (tiene orden de despacho y asiento): anule y duplique" };
  if (!sesion || sesion.soloLectura) return { ok: false, motivo: "Su usuario es de solo lectura" };
  if (sesion.rol === "creador" || n.vendedor === sesion.usuario) return { ok: true, motivo: "" };
  return { ok: false, motivo: "Solo su vendedor puede editarla" };
}

/** Edita una NP PENDIENTE con los mismos datos y validaciones de la creación; conserva número, vendedor y estado. */
export function editarNotaPedido(id: string, data: DatosNP, rol: Rol): NotaPedido {
  const lista = getNotasPedido();
  const vieja = lista.find((n) => n.id === id);
  if (!vieja) throw new ErpError("Nota de pedido no encontrada.");
  if (vieja.estado !== "PENDIENTE") throw new ErpError(`Documento ya procesado: la ${vieja.numero} está ${vieja.estado}.`);
  const base = armarNP(data);
  const editada = marcarEditado(
    { ...vieja, ...base, diasCredito: base.diasCredito, fechaVencimiento: base.fechaVencimiento, condPagoDetalle: base.condPagoDetalle },
    rol,
    "Nota de pedido editada",
    vieja.total !== base.total ? `Total ${vieja.total.toFixed(2)} → ${base.total.toFixed(2)}` : undefined
  );
  escribir(KEYS.NOTAS_PEDIDO, lista.map((n) => (n.id === id ? editada : n)));
  return editada;
}

/** Valida los datos de la NP y calcula cliente, plazo y totales (común a crear y editar). */
function armarNP(data: DatosNP): Omit<NotaPedido, "id" | "numero" | "vendedor" | "estado" | "historial"> {
  const cliente = getClientes().find((c) => c.id === data.clienteId);
  if (!cliente) throw new ErpError("Seleccione el cliente.");
  if (cliente.tipoDoc === "RUC") exigirRucSunat(cliente.numDoc, `de ${cliente.razonSocial}`, { sinSunat: sinSunatPorNombre(cliente) });
  const cond = getCondicionesPago().find((c) => c.id === data.condPagoId);
  if (!cond) throw new ErpError("Seleccione la condición de pago.");
  if (!cond.activo) throw new ErpError(`La condición ${cond.nombre} está desactivada.`);
  const plazo = plazoNP(cond, data.fecha, data.diasCredito, data.condPagoDetalle);
  if (!(data.validezDias > 0)) throw new ErpError("La validez de la oferta debe ser mayor a 0 días.");
  const items = prepararLineas(data.items);
  const preciosConIgv = data.preciosConIgv !== false;
  const t = totalesVenta(items, data.conIgv, data.descuento, preciosConIgv);
  if (!(t.total > 0)) throw new ErpError("El total debe ser mayor a 0.");
  return {
    ...data,
    preciosConIgv,
    cliente: nombreEnDocumento(cliente),
    clienteDoc: `${cliente.tipoDoc} ${cliente.numDoc}`,
    condPagoNombre: cond.nombre,
    ...plazo,
    items,
    descuento: t.descuento,
    subtotal: t.base,
    igv: t.igv,
    total: t.total,
  };
}

function actualizarNP(id: string, fn: (n: NotaPedido) => NotaPedido): void {
  const lista = getNotasPedido();
  const i = lista.findIndex((n) => n.id === id);
  if (i < 0) throw new ErpError("Nota de pedido no encontrada.");
  lista[i] = fn(lista[i]);
  escribir(KEYS.NOTAS_PEDIDO, lista);
}

/**
 * Aprobar la NP genera la Orden de Despacho (PENDIENTE) para Almacén con los datos de despacho
 * (obligatorios; agencia y N° de guía si es envío por agencia). Al facturar, el comprobante se vincula a esa OD.
 */
export async function aprobarNP(id: string, datos: DatosDespacho, usuario: string, rol: Rol): Promise<OrdenDespacho> {
  const np = getNotasPedido().find((n) => n.id === id);
  if (!np) throw new ErpError("Nota de pedido no encontrada.");
  if (np.estado !== "PENDIENTE") throw new ErpError(`La ${np.numero} está ${np.estado}; solo se aprueban notas PENDIENTES.`);
  return crearODdeNP(np, datos, usuario, rol, "Aprobada");
}

export const getCotizacionesSec = () => leer<CotizacionVenta[]>(KEYS.COTIZACIONES_SEC, []);

function actualizarCotizacion(id: string, fn: (c: CotizacionVenta) => CotizacionVenta): void {
  const lista = getCotizacionesSec();
  if (!lista.some((c) => c.id === id)) throw new ErpError("Cotización no encontrada.");
  escribir(KEYS.COTIZACIONES_SEC, lista.map((c) => (c.id === id ? fn(c) : c)));
}

/** Secocha: crea una cotización (COT-SEC-0001). No descuenta stock ni genera despacho. */
export async function crearCotizacionSec(data: DatosNP, vendedor: string, rol: Rol): Promise<CotizacionVenta> {
  if (!enSucursal()) throw new ErpError("Las cotizaciones de este tipo son de Secocha.");
  if (!puede(rol, "venta.gestionar")) throw new ErpError("Su usuario no puede registrar cotizaciones.");
  const base = armarNP(data);
  const numero = await siguienteNumero("COT");
  const cot: CotizacionVenta = {
    ...base,
    id: uid(),
    numero,
    vendedor,
    estado: "VIGENTE",
    historial: [nuevoEvento(rol, "Cotización registrada", `${base.cliente} · ${vendedor}`)],
  };
  escribir(KEYS.COTIZACIONES_SEC, [cot, ...getCotizacionesSec()]);
  return cot;
}

/** Cotización → nota de pedido (PENDIENTE). La nota de pedido nunca vuelve a ser cotización. */
export async function cotizacionANotaPedido(id: string, vendedor: string, rol: Rol): Promise<NotaPedido> {
  const cot = getCotizacionesSec().find((c) => c.id === id);
  if (!cot) throw new ErpError("Cotización no encontrada.");
  if (cot.estado !== "VIGENTE") throw new ErpError(`La ${cot.numero} está ${cot.estado}.`);
  const { id: _id, numero: _numero, vendedor: _vendedor, estado: _estado, historial: _historial, npId: _npId, motivoAnulacion: _motivo, ...datos } = cot;
  const np = await crearNotaPedido(datos as unknown as DatosNP, vendedor, rol);
  actualizarCotizacion(id, (c) => ({ ...c, estado: "CONVERTIDA", npId: np.id, historial: [...c.historial, nuevoEvento(rol, "Convertida en nota de pedido", np.numero)] }));
  return np;
}

/** Secocha: factura una cotización. Pasa a nota de pedido, la aprueba (descuenta stock) y queda lista para el comprobante. */
export async function cotizacionAFacturar(id: string, vendedor: string, rol: Rol): Promise<NotaPedido> {
  const np = await cotizacionANotaPedido(id, vendedor, rol);
  return aprobarNPSinDespacho(np.id, vendedor, rol);
}

export function anularCotizacionSec(id: string, motivo: string, rol: Rol): void {
  if (!motivo.trim()) throw new ErpError("Indique el motivo de la anulación.");
  const cot = getCotizacionesSec().find((c) => c.id === id);
  if (!cot) throw new ErpError("Cotización no encontrada.");
  if (cot.estado !== "VIGENTE") throw new ErpError(`La ${cot.numero} está ${cot.estado}.`);
  actualizarCotizacion(id, (c) => ({ ...c, estado: "ANULADA", motivoAnulacion: motivo.trim(), historial: [...c.historial, nuevoEvento(rol, "Anulada", motivo.trim())] }));
}

/**
 * Secocha (Williams 2026-12-08): sin orden de despacho. Aprobar la NP descuenta su stock de la sede Secocha
 * (y marca los equipos vendidos). El comprobante y luego la guía de remisión completan la venta.
 */
export async function aprobarNPSinDespacho(id: string, usuario: string, rol: Rol): Promise<NotaPedido> {
  if (!puede(rol, "venta.gestionar")) throw new ErpError("Su usuario no puede aprobar notas de pedido.");
  const sede = getVistaSede();
  if (sede?.modo !== "sucursal") throw new ErpError("Esta aprobación sin orden de despacho es solo de Secocha.");
  const np = getNotasPedido().find((n) => n.id === id);
  if (!np) throw new ErpError("Nota de pedido no encontrada.");
  if (np.estado !== "PENDIENTE") throw new ErpError(`La ${np.numero} está ${np.estado}; solo se aprueban notas PENDIENTES.`);
  const conEquipo = np.items.map((it) => ({ it, eq: equipoDeLinea(it) }));
  const equipos = conEquipo.filter((x) => x.eq);
  for (const { it, eq } of equipos) {
    const disp = disponibleEquipo(eq!.codigo_chasis, sede.propia);
    if (disp + 1e-9 < it.cantidad) throw new ErpError(`Equipo ${eq!.codigo_chasis}: no está DISPONIBLE en Secocha. ${it.descripcion}`);
  }
  // Solo productos de almacén mueven stock (los servicios y los equipos tienen su propia trazabilidad)
  const salidas = np.items
    .filter((it) => it.productoNombre && !equipos.some((x) => x.it.id === it.id))
    .map((it) => ({ nombre: it.productoNombre, unidad: it.unidad, cantidad: it.cantidad }));
  if (salidas.length) descontarStock(sede.propia, salidas, { tipo: "SALIDA-VENTA", documento: np.numero });
  if (equipos.length) marcarEquiposVendidos(equipos.map((x) => x.eq!.codigo_chasis), np.numero, np.cliente, sede.propia, usuario);
  actualizarNP(np.id, (n) => ({
    ...n,
    estado: "APROBADA",
    historial: [...n.historial, nuevoEvento(rol, "Aprobada", "Stock descontado de la sede Secocha")],
  }));
  return getNotasPedido().find((n) => n.id === id)!;
}

/** OD activa (no anulada) de una nota de pedido. */
export const odDeNP = (n: NotaPedido, ods: OrdenDespacho[] = getDespachos()): OrdenDespacho | undefined =>
  ods.find((o) => o.estado !== "ANULADO" && (o.id === n.odId || o.npId === n.id));

/** NP aprobadas / facturadas sin orden de despacho (p. ej. aprobadas antes de que existiera este flujo). */
export const npsSinDespacho = (notas: NotaPedido[], ods: OrdenDespacho[]): NotaPedido[] =>
  notas.filter((n) => (n.estado === "APROBADA" || n.estado === "FACTURADA") && !odDeNP(n, ods));

/** Genera la OD de una NP ya aprobada o facturada que no la tiene. */
export async function generarDespachoNP(id: string, datos: DatosDespacho, usuario: string, rol: Rol): Promise<OrdenDespacho> {
  const np = getNotasPedido().find((n) => n.id === id);
  if (!np) throw new ErpError("Nota de pedido no encontrada.");
  if (np.estado !== "APROBADA" && np.estado !== "FACTURADA") throw new ErpError(`La ${np.numero} está ${np.estado}: apruébela primero.`);
  const previa = odDeNP(np);
  if (previa) throw new ErpError(`La ${np.numero} ya tiene la orden de despacho ${previa.numero}.`);
  return crearODdeNP(np, datos, usuario, rol, np.estado);
}

/**
 * Crea la OD de la NP y ESPERA a que Supabase la confirme: si no se guarda, la NP no cambia
 * y se muestra el error (antes la pantalla quedaba en 0 sin aviso claro).
 */
async function crearODdeNP(np: NotaPedido, datos: DatosDespacho, usuario: string, rol: Rol, estado: NotaPedido["estado"] | "Aprobada"): Promise<OrdenDespacho> {
  if (!puede(rol, "venta.gestionar")) throw new ErpError("Su usuario no puede generar órdenes de despacho.");
  if (enSucursal()) throw new ErpError("En Secocha no hay orden de despacho: la venta sale por comprobante y guía de remisión.");
  const despacho = validarDespacho(datos);
  const odNumero = await siguienteNumero("OD");
  const comp = np.comprobanteId ? getComprobantes().find((c) => c.id === np.comprobanteId && c.estado === "EMITIDO") : undefined;
  const od = armarOD({
    numero: odNumero,
    despacho,
    clienteId: np.clienteId,
    cliente: np.cliente,
    clienteDoc: np.clienteDoc,
    vendedor: np.vendedor || usuario,
    items: np.items,
    direccion: np.lugarObra,
    creadoPor: usuario,
    npId: np.id,
    npNumero: np.numero,
    comprobanteId: comp?.id,
    comprobanteNumero: comp?.numero,
    origenSecocha: np.origenSecocha,
    evento: nuevoEvento(rol, "Orden de despacho generada", `${estado === "Aprobada" ? "Al aprobar" : "Desde"} ${np.numero} · ${resumenDespacho(despacho)}`),
  });
  await esperarGuardado(); // descarta errores anteriores
  escribir(KEYS.DESPACHOS, [od, ...getDespachos()]);
  const error = await esperarGuardado();
  if (error) {
    const columna = /null value in column "([^"]+)"/i.exec(error)?.[1];
    throw new ErpError(
      columna
        ? `No se pudo guardar la orden de despacho: la tabla almacen de Supabase tiene la columna antigua "${columna}" obligatoria. Ejecute supabase/fix_almacen.sql en el SQL Editor y vuelva a aprobar. La ${np.numero} no se modificó.`
        : /row-level security|permission|42501/i.test(error)
          ? `No se pudo guardar la orden de despacho: su usuario no tiene permiso para escribir en Almacén (RLS). La ${np.numero} no se modificó.`
          : `No se pudo guardar la orden de despacho en Supabase: ${error}. La ${np.numero} no se modificó.`
    );
  }
  actualizarNP(np.id, (n) => ({
    ...n,
    estado: estado === "Aprobada" ? "APROBADA" : n.estado,
    odId: od.id,
    odNumero: od.numero,
    despacho,
    historial: [...n.historial, nuevoEvento(rol, estado === "Aprobada" ? "Aprobada" : "Orden de despacho generada", `Orden de despacho ${od.numero} enviada a Almacén`)],
  }));
  if (comp) escribir(KEYS.COMPROBANTES, getComprobantes().map((c) => (c.id === comp.id ? { ...c, odId: od.id, odNumero: od.numero, despacho } : c)));
  // Contable: venta aprobada -> DEBE 1212 Clientes / HABER 70 Ventas + 40 IGV (si aún no tiene asiento de venta).
  // Secocha no: es un traslado entre sedes (la venta, si la hay, ya se registró en Secocha).
  if (estado === "Aprobada" && np.origen !== "SECOCHA") asientoNotaPedido(np, usuario);
  return od;
}

/** Orden de despacho nueva (PENDIENTE, "nueva" para la campana de Almacén). */
function armarOD(d: {
  numero: string;
  despacho: DatosDespacho;
  clienteId: string;
  cliente: string;
  clienteDoc: string;
  vendedor: string;
  items: LineaVenta[];
  direccion: string;
  creadoPor: string;
  evento: ReturnType<typeof nuevoEvento>;
  npId?: string;
  npNumero?: string;
  comprobanteId?: string;
  comprobanteNumero?: string;
  origenSecocha?: OrigenSecocha;
}): OrdenDespacho {
  return {
    id: uid(),
    numero: d.numero,
    fecha: hoy(),
    comprobanteId: d.comprobanteId ?? "",
    comprobanteNumero: d.comprobanteNumero ?? "",
    npId: d.npId,
    npNumero: d.npNumero,
    clienteId: d.clienteId,
    cliente: d.cliente,
    lugarEntrega: d.direccion,
    items: d.items.map(lineaDespacho),
    estado: "PENDIENTE",
    despachos: [],
    historial: [d.evento],
    clienteDoc: d.clienteDoc,
    vendedor: d.vendedor,
    lugar: d.despacho.lugar as LugarEntrega,
    agenciaNombre: d.despacho.agenciaNombre || undefined,
    guiaNro: d.despacho.guiaNro || undefined,
    costoEnvio: d.despacho.lugar === "ENVIO_AGENCIA" ? d.despacho.costoEnvio : undefined,
    direccionDestino: d.despacho.direccionDestino || d.direccion,
    clienteDireccionEntrega: d.despacho.clienteDireccion || undefined,
    encargadoNombre: d.despacho.encargadoNombre || undefined,
    encargadoDni: d.despacho.encargadoDni || undefined,
    encargadoTelefono: d.despacho.encargadoTelefono || undefined,
    creadoPor: d.creadoPor,
    vistoAlmacen: false, // campana de Almacén: "1 nueva orden"
    origenSecocha: d.origenSecocha,
    postVentaStatus: null,
    actualizado: new Date().toISOString(),
  };
}

/** Venta de origen de la OD: NP y/o comprobante. */
export const origenOD = (o: OrdenDespacho): string => [o.npNumero, o.comprobanteNumero].filter(Boolean).join(" · ") || "-";

// ---------------------------------------------------------------------
// Secocha -> Ventas Arequipa: REQ-SEC y ventas derivadas se aceptan como Nota de Pedido
// [Aceptar] -> NP PENDIENTE_COSTEO -> costos -> PENDIENTE -> Aprobar (OD a Secocha) -> OT + guía -> traslado
// ---------------------------------------------------------------------

/** Línea de la NP desde un producto de Secocha (sin precio: se pone al costear). */
const lineaDeSecocha = (p: ProductoTraslado & { marca?: string; caracteristica?: string }): LineaVenta => ({
  ...lineaVacia(),
  productoNombre: p.producto,
  descripcion: [p.producto, p.marca, p.caracteristica].filter(Boolean).join(" · "),
  unidad: p.unidad || "UND",
  cantidad: Number(p.cantidad) || 0,
});

/** Costeo vacío / precargado: un material por línea de la NP con su precio unitario actual. */
export const costosDeNP = (n: NotaPedido): CostosNP => {
  const previos = new Map((n.costos?.items ?? []).map((i) => [i.lineaId, i.precio_unitario]));
  const items = n.items.map((l) => ({
    lineaId: l.id,
    descripcion: l.descripcion || l.productoNombre,
    cantidad: Number(l.cantidad) || 0,
    unidad: l.unidad || "UND",
    precio_unitario: previos.get(l.id) ?? (Number(l.precio) || 0),
  }));
  return { req_id: n.origenId ?? "", np_id: n.numero, cliente: n.cliente, items, total: totalCostos({ items } as CostosNP) };
};
/** Total de la nota = Σ cantidad × precio unitario. */
export const totalCostos = (c: Pick<CostosNP, "items">): number =>
  r2((c.items ?? []).reduce((a, i) => a + r2((Number(i.cantidad) || 0) * (Number(i.precio_unitario) || 0)), 0));

/**
 * [Aceptar] en "Requerimientos de Secocha": crea la Nota de Pedido (origen=SECOCHA, origenId=REQ-SEC-001,
 * estado PENDIENTE_COSTEO, lugar de entrega Secocha) y el REQ / derivación pasa a EN PRODUCCIÓN con el N° de NP.
 */
export async function aceptarSecocha(tipo: OrigenSecocha["tipo"], id: string, vendedor: string, rol: Rol): Promise<NotaPedido> {
  if (!puede(rol, "venta.gestionar")) throw new ErpError("Su usuario no puede aceptar requerimientos de Secocha.");
  const req = tipo === "REQ" ? getReqsSuc().find((x) => x.id === id) : undefined;
  const der = tipo === "DERIVACION" ? getDerivaciones().find((x) => x.id === id) : undefined;
  if (!req && !der) throw new ErpError("Requerimiento de Secocha no encontrado.");
  if (req && req.estado !== "enviado" && req.estado !== "aprobado") throw new ErpError(`El ${req.numero} ya fue aceptado${req.npNumero ? ` (${req.npNumero})` : ""}.`);
  if (der && der.estado !== "pendiente" && der.estado !== "en-preparacion") throw new ErpError(`La ${der.numero ?? der.ventaNumero} ya fue aceptada${der.npNumero ? ` (${der.npNumero})` : ""}.`);
  const sede = der?.sucursal || getSucursal().nombre;
  const origen: OrigenSecocha = req
    ? { tipo, id, numero: req.numero, sede }
    : { tipo, id, numero: der!.numero ?? `OD-${der!.ventaNumero}`, sede };
  const items = (req ? req.items : der!.productos).map(lineaDeSecocha).filter((l) => l.cantidad > 0);
  if (items.length === 0) throw new ErpError(`${origen.numero} no tiene productos.`);
  const numero = await siguienteNumero("NP");
  const np: NotaPedido = {
    id: uid(),
    numero,
    fecha: hoy(),
    clienteId: "",
    // REQ: el solicitante de Secocha (VTA-SEC-001-2026 WILLIAMS LAZARTE) · derivación: el cliente de la venta
    cliente: (req ? req.solicitante || req.creadoPor : der!.cliente) || sede,
    clienteDoc: "",
    condPagoId: "",
    condPagoNombre: "Traslado interno",
    validezDias: 15,
    fechaEntrega: "",
    lugarObra: sede,
    vendedor,
    items,
    conIgv: false,
    descuento: 0,
    subtotal: 0,
    igv: 0,
    total: 0,
    estado: "PENDIENTE_COSTEO",
    observaciones: req ? `${req.numero}: ${req.motivo}` : `${origen.numero} · venta ${der!.ventaNumero}${der!.detalle ? ` · ${der!.detalle}` : ""}`,
    despacho: { ...despachoVacio(), lugar: "SECOCHA", direccionDestino: sede },
    origen: "SECOCHA",
    origenId: origen.numero,
    origenSecocha: origen,
    historial: [nuevoEvento(rol, "Aceptada de Secocha", `${origen.numero} · ${vendedor} · pendiente de costeo`)],
  };
  escribir(KEYS.NOTAS_PEDIDO, [np, ...getNotasPedido()]);
  marcarAceptadoVentas(tipo, id, { id: np.id, numero });
  return np;
}

/**
 * Costeo de la NP de Secocha: cada material del REQ-SEC lleva su precio unitario (ya incluye todo). La suma de
 * cantidad × precio unitario es el subtotal (sin IGV, traslado interno). Queda PENDIENTE para Aprobar (OD a Secocha).
 */
export function guardarCostosNP(id: string, precios: Record<string, number>, rol: Rol): NotaPedido {
  if (!puede(rol, "venta.gestionar")) throw new ErpError("Su usuario no puede costear notas de pedido.");
  if (Object.values(precios).some((v) => (Number(v) || 0) < 0)) throw new ErpError("Los precios no pueden ser negativos.");
  let editada!: NotaPedido;
  actualizarNP(id, (n) => {
    if (n.origen !== "SECOCHA") throw new ErpError(`La ${n.numero} no viene de Secocha.`);
    if (n.estado !== "PENDIENTE_COSTEO" && n.estado !== "PENDIENTE") throw new ErpError(`La ${n.numero} está ${n.estado}: ya no se puede costear.`);
    const sinPrecio = n.items.filter((l) => !((Number(precios[l.id]) || 0) > 0));
    if (sinPrecio.length > 0) throw new ErpError(`Ponga el precio unitario de: ${sinPrecio.map((l) => l.descripcion || l.productoNombre).join(", ")}.`);
    const items = n.items.map((l) => calcularLinea({ ...l, ancho: 0, alto: 0, precio: r2(Number(precios[l.id])) }));
    const t = totalesVenta(items, n.conIgv, n.descuento, n.preciosConIgv === true);
    const costos: CostosNP = {
      req_id: n.origenId ?? "",
      np_id: n.numero,
      cliente: n.cliente,
      items: items.map((l) => ({ lineaId: l.id, descripcion: l.descripcion || l.productoNombre, cantidad: l.cantidad, unidad: l.unidad, precio_unitario: l.precio })),
      total: t.base,
    };
    editada = {
      ...n,
      items,
      costos,
      subtotal: t.base,
      igv: t.igv,
      total: t.total,
      estado: "PENDIENTE",
      historial: [
        ...n.historial,
        nuevoEvento(rol, "Costeo", `${costos.items.map((i) => `${i.cantidad} ${i.unidad} ${i.descripcion} × ${i.precio_unitario.toFixed(2)}`).join(" · ")} = ${t.base.toFixed(2)}`),
      ],
    };
    return editada;
  });
  return editada;
}

/**
 * Almacén emitió la OT + guía de remisión de una OD de Secocha: descuenta el stock de la sede de salida y la deja
 * PEDIDO_ENTREGADO (trasladada a Secocha, sin firma: la recepción la confirma Secocha en Traslados).
 */
export function cerrarODSecocha(id: string, mov: Omit<MovimientoDespacho, "fecha">, traslado: Traslado, rol: Rol): OrdenDespacho {
  soloAlmacen(rol);
  const od = getDespachos().find((o) => o.id === id);
  if (!od) throw new ErpError("Orden de despacho no encontrada.");
  if (!od.origenSecocha) throw new ErpError(`La ${od.numero} no es de Secocha.`);
  let o = od;
  if (od.items.some((l) => pendienteLinea(l) > 0) && mov.lineas.some((l) => l.cantidad > 0)) o = registrarDespacho(id, { ...mov, guiaRemision: traslado.guiaRemision }, rol);
  const total = o.items.every((l) => pendienteLinea(l) <= 0);
  let actualizada!: OrdenDespacho;
  actualizarOD(id, (x) => {
    actualizada = {
      ...x,
      estado: total ? "PEDIDO_ENTREGADO" : "PEDIDO_ALISTADO",
      vistoAlmacen: true,
      atendidoPor: mov.responsable.trim() || x.atendidoPor,
      guiaNro: traslado.guiaRemision,
      recibidoPor: `Traslado ${traslado.codigo} a ${od.origenSecocha!.sede}`,
      trasladoId: traslado.id,
      trasladoCodigo: traslado.codigo,
      actualizado: new Date().toISOString(),
      historial: [...x.historial, nuevoEvento(rol, "Trasladado a Secocha", `${traslado.codigo} · guía ${traslado.guiaRemision}${total ? "" : " · parcial"}`)],
    };
    return actualizada;
  });
  return actualizada;
}

export function anularNP(id: string, motivo: string, rol: Rol): void {
  if (!motivo.trim()) throw new ErpError("Indique el motivo de la anulación.");
  // Secocha: si la aprobación ya descontó stock, la anulación lo devuelve (los equipos no se tocan)
  const previa = getNotasPedido().find((n) => n.id === id);
  const stockDescontado =
    !!previa && enSucursal() && previa.estado === "APROBADA" && previa.historial.some((h) => h.accion === "Aprobada" && (h.detalle ?? "").includes("Stock descontado"));
  actualizarNP(id, (n) => {
    if (n.estado === "FACTURADA") throw new ErpError(`La ${n.numero} ya está facturada: anule el comprobante.`);
    if (n.estado === "ANULADA") throw new ErpError("Ya está anulada.");
    const od = n.odId ? getDespachos().find((o) => o.id === n.odId) : undefined;
    if (od && (od.despachos.length > 0 || ["PEDIDO_ENTREGADO", "DEJADO_EN_AGENCIA"].includes(estadoOD(od))))
      throw new ErpError(`La ${od.numero} ya salió de almacén: no se puede anular la nota de pedido.`);
    if (od && od.estado !== "ANULADO")
      escribir(
        KEYS.DESPACHOS,
        getDespachos().map((o) => (o.id === od.id ? { ...o, estado: "ANULADO" as const, historial: [...o.historial, nuevoEvento(rol, "Anulada", `${n.numero} anulada: ${motivo.trim()}`)] } : o))
      );
    return { ...n, estado: "ANULADA", historial: [...n.historial, nuevoEvento(rol, "Anulada", motivo.trim())] };
  });
  if (stockDescontado && previa)
    devolverStock(
      (() => { const v = getVistaSede(); return v?.modo === "sucursal" ? v.propia : ""; })(),
      previa.items.filter((it) => it.productoNombre && !equipoDeLinea(it)).map((it) => ({ nombre: it.productoNombre, unidad: it.unidad, cantidad: it.cantidad })),
      { tipo: "INGRESO", documento: `ANULACION ${previa.numero}`, motivo: motivo.trim() }
    );
  revertirAsiento("NP", id, motivo.trim(), String(rol));
  // Cobros de la NP anulada: dejan de contar en los reportes (lib/cobros.ts) y se revierte su asiento
  if (previa) revertirAsientosCobros(getCobros().filter((x) => x.npId === id), `${previa.numero} anulada`);
}

export async function clonarNP(id: string, vendedor: string, rol: Rol): Promise<NotaPedido> {
  const o = getNotasPedido().find((n) => n.id === id);
  if (!o) throw new ErpError("Nota de pedido no encontrada.");
  return crearNotaPedido(
    { ...o, fecha: hoy(), preciosConIgv: o.preciosConIgv === true, items: o.items.map((l) => ({ ...l, id: uid() })) },
    vendedor,
    rol
  );
}

// ---------------------------------------------------------------------
// Comprobantes (Factura / Boleta) -> asiento + Orden de Despacho + cobro / CxC
// ---------------------------------------------------------------------

export const SERIE: Record<"FACTURA" | "BOLETA", "F006" | "B006"> = { FACTURA: "F006", BOLETA: "B006" }; // las viejas F001 / B001 / F005 / B005 quedan como están

export interface DatosComprobante {
  tipo: "FACTURA" | "BOLETA";
  fecha: string;
  clienteId: string;
  npId?: string;
  /** Secocha: varias notas de pedido aprobadas del mismo cliente en un solo comprobante (incluye npId). */
  npIds?: string[];
  items: LineaVenta[];
  conIgv: boolean;
  /** Precios de las líneas con IGV incluido (por defecto). false solo al editar un borrador anterior. */
  preciosConIgv?: boolean;
  descuento: number;
  formaPago: FormaPagoVenta;
  condPagoId: string;
  diasCredito: number;
  nCuotas: number;
  inicial: number;
  lugarEntrega: string;
  /** Datos de despacho (obligatorios para emitir). */
  despacho?: DatosDespacho;
  /**
   * Servicio técnico (2026-12-29): repuestos de un servicio ya entregado. El stock ya salió al entregar el servicio,
   * así que el comprobante NO genera orden de despacho ni vuelve a descontar stock.
   */
  origenServicio?: { id: string; numero: string };
}

// ---------------------------------------------------------------------
// Datos de despacho (Ventas) y estados de Almacén
// ---------------------------------------------------------------------

export const LUGARES_ENTREGA: Record<LugarEntrega, string> = {
  OFICINA_AREQUIPA: "Oficina Arequipa",
  SECOCHA: "Secocha",
  ENVIO_AGENCIA: "Envío por agencia",
  LOCAL_COMERCIAL_CLIENTE: "Local comercial del cliente",
  OFICINA_CLIENTE: "Oficina del cliente",
  ENTREGA_ENCARGADO: "Entrega a encargado del cliente",
};

/** Detalle bajo cada opción del formulario. */
export const DETALLE_LUGAR: Partial<Record<LugarEntrega, string>> = {
  OFICINA_AREQUIPA: "El Nazareno Mz. A Lt. 25",
  SECOCHA: "Taller Principal",
  ENVIO_AGENCIA: "Shalom, Marvisur…",
  LOCAL_COMERCIAL_CLIENTE: "Dejar en su local",
  OFICINA_CLIENTE: "Dejar en su oficina",
  ENTREGA_ENCARGADO: "Recoge una persona enviada",
};

export const lugarConDireccion = (l: DatosDespacho["lugar"] | undefined) => l === "LOCAL_COMERCIAL_CLIENTE" || l === "OFICINA_CLIENTE";

export const despachoVacio = (): DatosDespacho => ({
  lugar: "",
  agenciaNombre: "",
  guiaNro: "",
  costoEnvio: 0,
  direccionDestino: "",
  clienteDireccion: "",
  encargadoNombre: "",
  encargadoDni: "",
  encargadoTelefono: "",
});

/** Resumen de la entrega para listas y avisos: "Entrega a encargado Juan Pérez (DNI 45879632)". */
export function resumenEntrega(o: Pick<OrdenDespacho, "lugar" | "agenciaNombre" | "guiaNro" | "clienteDireccionEntrega" | "encargadoNombre" | "encargadoDni">): string {
  if (!o.lugar) return "";
  if (o.lugar === "ENTREGA_ENCARGADO") return `Entrega a encargado ${o.encargadoNombre ?? ""}${o.encargadoDni ? ` (DNI ${o.encargadoDni})` : ""}`;
  if (o.lugar === "ENVIO_AGENCIA") return `Agencia ${o.agenciaNombre ?? ""}${o.guiaNro ? ` · guía ${o.guiaNro}` : ""}`;
  if (lugarConDireccion(o.lugar)) return `${LUGARES_ENTREGA[o.lugar]}: ${o.clienteDireccionEntrega ?? ""}`;
  return LUGARES_ENTREGA[o.lugar];
}

/** null si los datos de despacho están completos; si no, qué falta (para deshabilitar el botón). */
export function faltaDespacho(d?: DatosDespacho): string | null {
  try {
    validarDespacho(d);
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}

export const resumenDespacho = (d: DatosDespacho): string =>
  resumenEntrega({
    lugar: (d.lugar || undefined) as LugarEntrega | undefined,
    agenciaNombre: d.agenciaNombre,
    guiaNro: d.guiaNro,
    clienteDireccionEntrega: d.clienteDireccion,
    encargadoNombre: d.encargadoNombre,
    encargadoDni: d.encargadoDni,
  });

/** Lugar de entrega obligatorio y sus datos según la opción. */
export function validarDespacho(d?: DatosDespacho): DatosDespacho {
  if (!d || !d.lugar || !(d.lugar in LUGARES_ENTREGA)) throw new ErpError("Datos de despacho: seleccione el lugar de entrega.");
  const base = { ...despachoVacio(), lugar: d.lugar };
  if (lugarConDireccion(d.lugar)) {
    const clienteDireccion = (d.clienteDireccion ?? "").trim();
    if (!clienteDireccion) throw new ErpError(`${LUGARES_ENTREGA[d.lugar]}: indique la dirección del cliente.`);
    return { ...base, clienteDireccion, direccionDestino: clienteDireccion };
  }
  if (d.lugar === "ENTREGA_ENCARGADO") {
    const encargadoNombre = (d.encargadoNombre ?? "").trim().toUpperCase();
    const encargadoDni = (d.encargadoDni ?? "").replace(/\D/g, "");
    if (!encargadoNombre) throw new ErpError("Entrega a encargado: indique el nombre completo de quien recoge.");
    if (!/^\d{8}$/.test(encargadoDni)) throw new ErpError("Entrega a encargado: el DNI de quien recoge debe tener 8 dígitos.");
    return { ...base, encargadoNombre, encargadoDni, encargadoTelefono: (d.encargadoTelefono ?? "").trim() };
  }
  if (d.lugar !== "ENVIO_AGENCIA") return base;
  const agenciaNombre = d.agenciaNombre.trim();
  const guiaNro = d.guiaNro.trim().toUpperCase();
  if (!agenciaNombre) throw new ErpError("Envío por agencia: indique el nombre de la agencia (Shalom, Marvisur…).");
  if (!guiaNro) throw new ErpError("Envío por agencia: indique el N° de guía.");
  const costoEnvio = r2(Number(d.costoEnvio) || 0);
  if (costoEnvio < 0) throw new ErpError("El costo de envío no puede ser negativo.");
  return { lugar: d.lugar, agenciaNombre, guiaNro, costoEnvio, direccionDestino: d.direccionDestino.trim() };
}

/** Estado de Almacén (las órdenes antiguas se traducen a los estados nuevos). */
export type EstadoAlmacen = "PENDIENTE" | "PEDIDO_ALISTADO" | "PEDIDO_ENTREGADO" | "DEJADO_EN_AGENCIA" | "ANULADO";
export function estadoOD(o: OrdenDespacho): EstadoAlmacen {
  if (o.estado === "EN_PREPARACION" || o.estado === "DESPACHADO_PARCIAL") return "PEDIDO_ALISTADO";
  if (o.estado === "DESPACHADO_TOTAL") return "PEDIDO_ENTREGADO";
  return o.estado;
}

export const ESTADOS_OD: Record<EstadoAlmacen, string> = {
  PENDIENTE: "Pendiente",
  PEDIDO_ALISTADO: "Alistado",
  PEDIDO_ENTREGADO: "Entregado",
  DEJADO_EN_AGENCIA: "En agencia",
  ANULADO: "Anulado",
};

/** Texto de aviso para Almacén: "NP-0002 GRUPO MINER CEJURO S.R.L. - Entrega a encargado JUAN PÉREZ (DNI …)". */
export const avisoOD = (o: OrdenDespacho): string =>
  `${o.npNumero || o.comprobanteNumero || o.numero} ${o.cliente}${o.lugar ? ` - ${resumenEntrega(o)}` : ""}`;

/** Órdenes nuevas que Almacén aún no abrió (campana). */
export const odsNuevas = (ods: OrdenDespacho[]) => ods.filter((o) => o.vistoAlmacen === false && estadoOD(o) === "PENDIENTE");

export const saldoCliente = (clienteId: string): number =>
  r2(
    getComprobantes().filter((c) => c.clienteId === clienteId && c.estado === "EMITIDO").reduce((a, c) => a + c.saldo, 0) +
      getNotasPedido().filter((n) => n.clienteId === clienteId && npPorCobrar(n)).reduce((a, n) => a + saldoNP(n), 0)
  );

function generarCuotas(fecha: string, monto: number, n: number, dias: number): Cuota[] {
  const cuotas: Cuota[] = [];
  let acumulado = 0;
  for (let i = 1; i <= n; i++) {
    const m = i === n ? r2(monto - acumulado) : r2(monto / n);
    acumulado = r2(acumulado + m);
    cuotas.push({ n: i, fecha: sumarDias(fecha, Math.round((dias * i) / n)), monto: m });
  }
  return cuotas;
}

/** Notas de pedido de un comprobante: la vinculada (npId) o, en Secocha, varias (npIds). */
export const npIdsDe = (c: Pick<ComprobanteVenta, "npId" | "npIds">): string[] => (c.npIds?.length ? c.npIds : c.npId ? [c.npId] : []);

/**
 * Valida las NP a facturar. Una sola: la de siempre. Varias (solo Secocha, Williams 2026-12-08): todas APROBADAS,
 * del mismo cliente, sin comprobante previo y con el mismo criterio de precios (con / sin IGV).
 */
function notasDelComprobante(data: DatosComprobante, clienteId: string, existente?: ComprobanteVenta): NotaPedido[] {
  const ids = [...new Set(data.npIds?.length ? data.npIds : data.npId ? [data.npId] : [])];
  if (ids.length > 1 && !enSucursal()) throw new ErpError("Facturar varias notas de pedido en un comprobante es solo de Secocha.");
  const todas = getNotasPedido();
  const nps = ids.map((id) => {
    const n = todas.find((x) => x.id === id);
    if (!n) throw new ErpError("Una nota de pedido vinculada no existe.");
    return n;
  });
  for (const n of nps) {
    const propia = !!existente && n.comprobanteId === existente.id;
    if (n.estado !== "APROBADA" && !propia) throw new ErpError(`La ${n.numero} está ${n.estado}: solo se facturan notas APROBADAS que no tengan comprobante.`);
    if (enSucursal() && n.comprobanteId && !propia) throw new ErpError(`La ${n.numero} ya fue facturada.`);
    if (nps.length > 1 && n.clienteId !== clienteId) throw new ErpError(`La ${n.numero} es de ${n.cliente}: un comprobante solo junta notas del mismo cliente.`);
  }
  if (nps.length > 1 && new Set(nps.map((n) => n.preciosConIgv === true)).size > 1)
    throw new ErpError("Las notas elegidas tienen precios con y sin IGV: factúrelas por separado.");
  if (nps.length > 1 && nps.some((n) => asientoDe("NP", n.id))) throw new ErpError("Una de las notas ya tiene asiento contable propio: factúrelas por separado.");
  return nps;
}

function armarComprobante(data: DatosComprobante, existente?: ComprobanteVenta): ComprobanteVenta {
  const cliente = getClientes().find((c) => c.id === data.clienteId);
  if (!cliente) throw new ErpError("Seleccione el cliente.");
  if (cliente.tipoDoc === "RUC") exigirRucSunat(cliente.numDoc, `de ${cliente.razonSocial}`);
  if (cliente.tipoDoc === "CODIGO") throw new ErpError(`Para emitir comprobante edite a ${nombreEnDocumento(cliente)} e ingrese su RUC y razón social.`);
  if (data.tipo === "FACTURA" && cliente.tipoDoc !== "RUC") throw new ErpError("La factura requiere un cliente con RUC. Para DNI/CE emita boleta.");
  const cond = getCondicionesPago().find((c) => c.id === data.condPagoId);
  if (!cond) throw new ErpError("Seleccione la condición de pago.");
  const nps = notasDelComprobante(data, cliente.id, existente);
  const np = nps[0];
  const items = prepararLineas(data.items);
  const conIgv = data.tipo === "FACTURA" ? true : data.conIgv; // factura: siempre gravada
  const preciosConIgv = data.preciosConIgv !== false;
  const t = totalesVenta(items, conIgv, data.descuento, preciosConIgv);
  if (!(t.total > 0)) throw new ErpError("El total debe ser mayor a 0.");

  const credito = data.formaPago !== "CONTADO";
  const diasCredito = credito ? Math.max(0, Math.round(Number(data.diasCredito) || 0)) : 0;
  if (credito && diasCredito <= 0 && !cond.contraentrega) throw new ErpError("Indique los días de crédito.");
  const inicial = credito ? r2(Math.max(0, Number(data.inicial) || 0)) : 0;
  if (inicial >= t.total && credito) throw new ErpError("La inicial no puede cubrir todo el total: use CONTADO.");
  const nCuotas = data.formaPago === "CREDITO_CUOTAS" ? Math.max(1, Math.round(Number(data.nCuotas) || 0)) : 0;
  if (data.formaPago === "CREDITO_CUOTAS" && nCuotas < 2) throw new ErpError("Crédito en cuotas: indique 2 o más cuotas.");
  const cuotas = nCuotas ? generarCuotas(data.fecha, r2(t.total - inicial), nCuotas, diasCredito) : [];
  const fechaVenc = credito ? (cuotas.length ? cuotas[cuotas.length - 1].fecha : sumarDias(data.fecha, diasCredito)) : data.fecha;

  return {
    ...(existente ?? ({} as ComprobanteVenta)),
    id: existente?.id ?? uid(),
    tipo: data.tipo,
    serie: serieSede(SERIE[data.tipo]), // Secocha: F002 / B002
    numero: existente?.numero ?? "",
    fecha: data.fecha,
    clienteId: cliente.id,
    cliente: cliente.razonSocial,
    clienteDoc: `${cliente.tipoDoc} ${cliente.numDoc}`,
    clienteDireccion: cliente.direccionFiscal,
    npId: np?.id,
    npNumero: nps.length ? nps.map((n) => n.numero).join(", ") : undefined,
    npIds: nps.length > 1 ? nps.map((n) => n.id) : undefined,
    servicioTecnicoId: data.origenServicio?.id,
    servicioTecnicoNumero: data.origenServicio?.numero,
    items,
    conIgv,
    preciosConIgv,
    descuento: t.descuento,
    base: t.base,
    igv: t.igv,
    total: t.total,
    formaPago: data.formaPago,
    condPagoId: cond.id,
    condPagoNombre: cond.nombre,
    diasCredito,
    fechaVenc,
    inicial,
    cuotas,
    saldo: t.total,
    estado: "BORRADOR",
    estadoSunat: "NO_ENVIADO",
    lugarEntrega: data.lugarEntrega.trim() || np?.lugarObra || cliente.direccionesEntrega[0] || cliente.direccionFiscal,
    despacho: data.despacho,
    vendedor: existente?.vendedor ?? "",
    historial: existente?.historial ?? [],
  };
}

/** Guarda un borrador (sin número ni efectos). */
export function guardarBorrador(data: DatosComprobante, vendedor: string, rol: Rol, borradorId?: string): ComprobanteVenta {
  const existente = borradorId ? getComprobantes().find((c) => c.id === borradorId) : undefined;
  if (existente && existente.estado !== "BORRADOR") throw new ErpError("Solo se editan comprobantes en BORRADOR.");
  const c = armarComprobante(data, existente);
  c.vendedor = existente?.vendedor || vendedor;
  c.historial = [...c.historial, nuevoEvento(rol, existente ? "Borrador actualizado" : "Borrador creado")];
  const lista = getComprobantes().filter((x) => x.id !== c.id);
  escribir(KEYS.COMPROBANTES, [c, ...lista]);
  return c;
}

/** Asiento de venta (PCGE): 1212 cuentas por cobrar / 40111 IGV / 70121 ventas. */
function asientoVenta(c: ComprobanteVenta, reverso = false): AsientoContable {
  const lado = (debe: number, haber: number) => (reverso ? { debe: haber, haber: debe } : { debe, haber });
  return {
    id: uid(),
    fecha: hoy(),
    glosa: `${reverso ? "Anulación " : ""}${c.tipo === "FACTURA" ? "Factura" : "Boleta"} ${c.numero} · ${c.cliente}`,
    comprobanteId: c.id,
    lineas: [
      { cuenta: "1212", nombre: "Emitidas en cartera (cuentas por cobrar)", ...lado(c.total, 0) },
      ...(c.igv > 0 ? [{ cuenta: "40111", nombre: "IGV - Cuenta propia", ...lado(0, c.igv) }] : []),
      { cuenta: "70121", nombre: "Ventas - Mercaderías", ...lado(0, c.base) },
    ],
  };
}

function asientoCobro(c: ComprobanteVenta, monto: number, medio: CobroVenta["medio"], cuenta: string): AsientoContable {
  return {
    id: uid(),
    fecha: hoy(),
    glosa: `Cobro ${c.numero} · ${c.cliente} · ${cuenta}`,
    comprobanteId: c.id,
    lineas: [
      { cuenta: medio === "CAJA" ? "1011" : "1041", nombre: medio === "CAJA" ? "Caja" : `Cuenta corriente ${cuenta}`, debe: monto, haber: 0 },
      { cuenta: "1212", nombre: "Emitidas en cartera (cuentas por cobrar)", debe: 0, haber: monto },
    ],
  };
}

/** Línea de venta -> línea de despacho. Productos en m² se despachan por m²; servicios no mueven stock. */
function lineaDespacho(l: LineaVenta): LineaDespacho {
  const porM2 = l.unidad === "M2" && l.m2 > 0;
  const nombre = l.productoNombre.trim().toUpperCase();
  // Equipo terminado (fabricado): código EQ, chasis y sede donde está DISPONIBLE
  const eq = equipoDeLinea(l);
  // Código y ubicación (sedes con stock) del producto en Almacén
  const enStock = nombre && !eq ? getStock().filter((s) => s.nombre === nombre && s.unidad === l.unidad) : [];
  return {
    codigo: eq ? eq.id : enStock[0]?.id.slice(0, 8).toUpperCase() || (nombre ? "-" : "SERV"),
    codigo_chasis: eq?.codigo_chasis,
    ubicacion: eq
      ? eq.estado === "DISPONIBLE"
        ? sedeEquipo(eq)
        : `${sedeEquipo(eq)} (${eq.estado})`
      : enStock.filter((s) => s.cantidad > 0).map((s) => s.sede).join(", ") || (nombre ? "Sin stock" : "-"),
    id: uid(),
    productoNombre: l.productoNombre.trim().toUpperCase(),
    descripcion: l.descripcion,
    unidad: l.unidad,
    ancho: l.ancho,
    alto: l.alto,
    cantidadPiezas: l.cantidad,
    solicitado: porM2 ? l.m2 : l.cantidad,
    despachado: 0,
  };
}

/**
 * Guardar y emitir: 1) número F006/B006, 2) asiento contable, 3) Orden de Despacho PENDIENTE en Almacén,
 * 4) CONTADO -> cobrado; CRÉDITO -> queda en Cuentas por Cobrar (con la inicial cobrada si hay).
 */
export async function emitirComprobante(
  data: DatosComprobante,
  vendedor: string,
  rol: Rol,
  cobro: { medio: CobroVenta["medio"]; cuenta: string; referencia?: string; adjunto?: AdjuntoOperacion },
  borradorId?: string
): Promise<ComprobanteVenta> {
  const existente = borradorId ? getComprobantes().find((c) => c.id === borradorId) : undefined;
  if (existente && existente.estado !== "BORRADOR") throw new ErpError("Este comprobante ya fue emitido.");
  const c = armarComprobante(data, existente);
  // SUNAT: fecha de emisión no futura y dentro del plazo máximo de envío (3 días calendario)
  if (c.fecha > hoy()) throw new ErpError("La fecha de emisión no puede ser posterior a hoy.");
  if (c.fecha < sumarDias(hoy(), -3))
    throw new ErpError("La fecha de emisión supera el plazo de envío a SUNAT (3 días calendario): emita con la fecha de hoy.");
  // Si viene de una NP aprobada, su Orden de Despacho ya existe: solo se vincula
  const nps = npIdsDe(c).map((id) => getNotasPedido().find((n) => n.id === id)!).filter(Boolean);
  const np = nps[0];
  const varias = nps.length > 1;
  // Secocha (2026-12-08): sin orden de despacho y comprobante solo desde una NP aprobada
  const secocha = enSucursal();
  if (secocha && (!nps.length || nps.some((n) => n.estado !== "APROBADA")))
    throw new ErpError("En Secocha el comprobante sale de una nota de pedido aprobada.");
  const cobradoNPs = r2(nps.reduce((a, n) => a + (n.cobrado ?? 0), 0));
  const origenSt = !!data.origenServicio; // repuestos de servicio técnico: stock ya descontado al entregar
  const odNP = np && !secocha && !origenSt ? odDeNP(np) : undefined;
  c.despacho = origenSt ? undefined : odNP ? np!.despacho : validarDespacho(data.despacho); // antes de pedir números
  const cliente = getClientes().find((x) => x.id === c.clienteId)!;
  const porCobrar = r2(c.total - (c.formaPago === "CONTADO" ? c.total : c.inicial) - cobradoNPs);
  // Las NP que se facturan dejan de contar como deuda propia (pasan al comprobante)
  const saldoPrevio = r2(saldoCliente(cliente.id) - nps.reduce((a, n) => a + (npPorCobrar(n) ? saldoNP(n) : 0), 0));
  if (porCobrar > 0 && cliente.lineaCredito > 0 && saldoPrevio + porCobrar > cliente.lineaCredito)
    throw new ErpError(
      `Supera la línea de crédito de ${cliente.razonSocial} (S/ ${cliente.lineaCredito.toFixed(2)}; saldo actual S/ ${saldoPrevio.toFixed(2)}).`
    );

  // Números primero (atómicos en Supabase); luego todas las escrituras
  const numero = await siguienteNumero(SERIE[data.tipo]);
  const sinOD = secocha || origenSt;
  const odNumero = sinOD ? "" : odNP ? odNP.numero : await siguienteNumero("OD");
  const ahora = new Date().toISOString();
  c.numero = numero;
  c.vendedor = existente?.vendedor || vendedor;
  c.estado = "EMITIDO";

  // Si la NP ya generó su asiento al aprobarse (contable), la factura no vuelve a registrar la venta
  const asientoNP = np && !varias ? asientoDe("NP", np.id) : undefined;
  const asiento = asientoNP ? undefined : asientoVenta(c);
  const od: OrdenDespacho | undefined = sinOD
    ? undefined
    : odNP
    ? {
        ...odNP,
        comprobanteId: c.id,
        comprobanteNumero: numero,
        actualizado: ahora,
        historial: [...odNP.historial, nuevoEvento(rol, "Facturada", `${numero} vinculado a la orden`)],
      }
    : armarOD({
        numero: odNumero,
        despacho: c.despacho!,
        clienteId: c.clienteId,
        cliente: c.cliente,
        clienteDoc: c.clienteDoc,
        vendedor: c.vendedor,
        items: c.items,
        direccion: c.lugarEntrega,
        creadoPor: vendedor,
        comprobanteId: c.id,
        comprobanteNumero: numero,
        evento: nuevoEvento(rol, "Orden de despacho generada", `Desde ${numero} · ${resumenDespacho(c.despacho!)}`),
      });
  c.odId = od?.id;
  c.odNumero = od?.numero;
  c.asientoId = asientoNP?.id ?? asiento!.id;

  // Lo ya cobrado a cuenta de la NP (cuentas por cobrar de la NP) se descuenta del comprobante
  const previoNP = r2(Math.min(cobradoNPs, c.total));
  const cobrado = c.formaPago === "CONTADO" ? r2(c.total - previoNP) : r2(Math.min(c.inicial, c.total - previoNP));
  c.comprobanteExterno = c.comprobanteExterno ?? np?.comprobanteExterno;
  const asientos = asiento ? [asiento] : [];
  const cobros: CobroVenta[] = [];
  if (cobrado > 0) {
    cobros.push({
      id: uid(),
      comprobanteId: c.id,
      comprobanteNumero: numero,
      cliente: c.cliente,
      fecha: c.fecha,
      monto: cobrado,
      medio: cobro.medio,
      cuenta: cobro.cuenta,
      referencia: cobro.referencia?.trim() || (c.formaPago === "CONTADO" ? "Pago al contado" : "Inicial"),
      adjunto: cobro.adjunto,
      usuario: vendedor,
      created_at: ahora,
    });
    asientos.push(asientoCobro(c, cobrado, cobro.medio, cobro.cuenta));
  }
  c.saldo = r2(c.total - previoNP - cobrado);
  c.historial = [
    ...c.historial,
    ...(previoNP > 0 ? [nuevoEvento(rol, "Cobrado en la nota de pedido", `${c.npNumero}: S/ ${previoNP.toFixed(2)} a cuenta`)] : []),
    nuevoEvento(rol, "Emitido", `${numero} · ${c.formaPago}${c.saldo > 0 ? ` · saldo S/ ${c.saldo.toFixed(2)} a Cuentas por Cobrar` : " · cobrado"}`),
  ];

  escribir(KEYS.COMPROBANTES, [c, ...getComprobantes().filter((x) => x.id !== c.id)]);
  escribir(KEYS.ASIENTOS, [...asientos, ...getAsientos()]);
  if (od) escribir(KEYS.DESPACHOS, odNP ? getDespachos().map((o) => (o.id === od.id ? od : o)) : [od, ...getDespachos()]);
  if (cobros.length) escribir(KEYS.COBROS, [...cobros, ...getCobros()]);
  for (const n of nps)
    actualizarNP(n.id, (x) => ({ ...x, estado: "FACTURADA", comprobanteId: c.id, historial: [...x.historial, nuevoEvento(rol, "Facturada", varias ? `${numero} (junto con ${nps.length - 1} nota(s) más)` : numero)] }));
  if (asientoNP && np) asientoAjusteVenta(np, c, vendedor); // solo si el importe facturado difiere de la NP
  return c;
}

/**
 * `porSunat`: la anulación ya la aceptó SUNAT (comunicación de baja o nota de crédito por anulación / devolución
 * total). Un comprobante ACEPTADO por SUNAT no se puede anular solo en el ERP: sigue vigente para SUNAT.
 */
export function anularComprobante(id: string, motivo: string, rol: Rol, opciones: { porSunat?: boolean } = {}): void {
  if (!motivo.trim()) throw new ErpError("Indique el motivo de la anulación.");
  const lista = getComprobantes();
  const c = lista.find((x) => x.id === id);
  if (!c) throw new ErpError("Comprobante no encontrado.");
  if (c.estado === "ANULADO") throw new ErpError("Ya está anulado.");
  if (!opciones.porSunat && (c.estadoSunat === "ACEPTADO" || c.estadoSunat === "OBSERVADO"))
    throw new ErpError(
      `${c.numero} ya fue aceptado por SUNAT: anúlelo con "Baja" (anulación ante SUNAT) o con una nota de crédito (motivo 01).`
    );
  // Recibido por el PSE y en espera de SUNAT: no se puede anular solo en el ERP (quedaría vigente ante SUNAT)
  if (!opciones.porSunat && c.estadoSunat === "ENVIADO")
    throw new ErpError(`${c.numero} ya se envió a SUNAT y espera respuesta: use Consultar y, si es aceptado, anúlelo con "Baja" o nota de crédito.`);
  // Las notas de crédito / débito no tienen asiento ni orden de despacho propios
  if (c.tipo === "NOTA_CREDITO" || c.tipo === "NOTA_DEBITO") {
    escribir(KEYS.COMPROBANTES, lista.map((x) => (x.id === id ? { ...c, estado: "ANULADO" as const, historial: [...c.historial, nuevoEvento(rol, "Anulado", motivo.trim())] } : x)));
    return;
  }
  const od = c.odId ? getDespachos().find((o) => o.id === c.odId) : undefined;
  if (od && od.despachos.length > 0) throw new ErpError(`La ${od.numero} ya tiene despachos: no se puede anular el comprobante.`);
  const emitido = c.estado === "EMITIDO";
  const nuevo: ComprobanteVenta = { ...c, estado: "ANULADO", saldo: 0, historial: [...c.historial, nuevoEvento(rol, "Anulado", motivo.trim())] };
  escribir(KEYS.COMPROBANTES, lista.map((x) => (x.id === id ? nuevo : x)));
  // La venta de una NP aprobada se queda (la NP vuelve a APROBADA); solo se revierte el ajuste de importe
  if (emitido && esAsientoContable(c.asientoId)) revertirAsientoId(`NPAJ-${c.id}`, `${c.numero} anulado`, String(rol));
  else if (emitido) escribir(KEYS.ASIENTOS, [asientoVenta(c, true), ...getAsientos()]);
  if (od)
    escribir(
      KEYS.DESPACHOS,
      getDespachos().map((o) =>
        o.id !== od.id
          ? o
          : o.npId // la OD es de la nota de pedido (vuelve a APROBADA): se conserva, solo se desvincula
            ? { ...o, comprobanteId: "", comprobanteNumero: "", historial: [...o.historial, nuevoEvento(rol, "Comprobante anulado", `${c.numero}: la orden sigue con ${o.npNumero}`)] }
            : { ...o, estado: "ANULADO" as const, historial: [...o.historial, nuevoEvento(rol, "Anulada", `Comprobante ${c.numero} anulado`)] }
      )
    );
  for (const npId of npIdsDe(c))
    if (getNotasPedido().find((n) => n.id === npId)?.comprobanteId === c.id)
      actualizarNP(npId, (n) => ({ ...n, estado: "APROBADA", comprobanteId: undefined, historial: [...n.historial, nuevoEvento(rol, "Comprobante anulado", c.numero)] }));
  // Cobros propios del comprobante (no los de la NP): dejan de contar en los reportes (lib/cobros.ts) y se revierte su asiento
  revertirAsientosCobros(getCobros().filter((x) => x.comprobanteId === c.id && !x.npId), `${c.numero} anulado`);
}

/** Reversa contable de los cobros de un documento anulado (los cobros se conservan como registro; ver lib/cobros.ts). */
function revertirAsientosCobros(cobros: CobroVenta[], motivo: string): void {
  if (!cobros.length) return;
  escribir(KEYS.ASIENTOS, [
    ...cobros.map((x) => asientoCobroManual(x, `Reversa cobro ${x.npNumero || x.comprobanteNumero} (${motivo}) · ${x.cliente} · ${x.cuenta}`, -1)),
    ...getAsientos(),
  ]);
}

/** Devuelve al almacén lo que salió con los despachos de una orden (AJUSTE en kardex). */
function devolverDespachos(od: OrdenDespacho, documento: string): void {
  for (const m of od.despachos) {
    const items = m.lineas.flatMap((l) => {
      const li = od.items.find((x) => x.id === l.lineaId);
      return li && li.productoNombre && l.cantidad > 0 ? [{ nombre: li.productoNombre, unidad: li.unidad, cantidad: l.cantidad }] : [];
    });
    if (items.length) devolverStock(m.sede, items, { tipo: "AJUSTE", documento, motivo: "Reversa por documento eliminado (SOPORTE)" });
  }
}

/**
 * SOPORTE + PIN (Williams 2026-12-10): elimina una nota de pedido que ya no tiene comprobante.
 * Revierte: cobros de la NP (con sus asientos), stock de su orden de despacho y el stock que se
 * descontó al aprobarla (Secocha), asientos de la NP, y los equipos vendidos con ella (vuelven a DISPONIBLE).
 */
export function eliminarNPSoporte(npId: string, pin: string, rol: Rol): void {
  const usuario = exigirSoporteYPin(pin);
  const np = getNotasPedido().find((n) => n.id === npId);
  if (!np) throw new ErpError("Nota de pedido no encontrada.");
  if (np.comprobanteId && getComprobantes().some((c) => c.id === np.comprobanteId))
    throw new ErpError(`La ${np.numero} ya tiene comprobante: elimine primero el comprobante.`);

  // 1) cobros de la NP: se quitan (sus asientos salen de los libros abajo)
  escribir(KEYS.COBROS, getCobros().filter((x) => x.npId !== np.id));

  // 2) orden de despacho de la NP: el stock despachado vuelve al almacén
  const od = getDespachos().find((o) => o.npId === np.id);
  if (od) {
    devolverDespachos(od, `${od.numero} · ${np.numero} eliminado`);
    escribir(KEYS.DESPACHOS, getDespachos().filter((o) => o.id !== od.id));
  }

  // 3) stock descontado al aprobar la NP (Secocha): vuelve a la sede de la NP
  const aprobadaConStock = np.historial.some((h) => h.accion === "Aprobada" && (h.detalle ?? "").includes("Stock descontado"));
  const vista = getVistaSede();
  const sedeNP = (np as { sedeId?: string }).sedeId ?? (vista?.modo === "sucursal" ? vista.propia : "");
  if (aprobadaConStock && sedeNP) {
    const salidas = np.items
      .filter((it) => it.productoNombre && !equipoDeLinea(it))
      .map((it) => ({ nombre: it.productoNombre, unidad: it.unidad, cantidad: it.cantidad }));
    if (salidas.length) devolverStock(sedeNP, salidas, { tipo: "AJUSTE", documento: `${np.numero} eliminada`, motivo: "Reversa por NP eliminada (SOPORTE)" });
  }

  // 4) asientos: la NP y sus cobros salen de los libros
  escribir(KEYS.ASIENTOS, getAsientos().filter((a) => a.comprobanteId !== np.id));
  const asientoNP = asientoDe("NP", np.id);
  if (asientoNP) eliminarAsientosDiario([asientoNP.id]);

  // 5) equipos vendidos con esta NP vuelven a DISPONIBLE
  liberarEquiposVendidos(np.numero, usuario);

  // 6) se quita la NP
  escribir(KEYS.NOTAS_PEDIDO, getNotasPedido().filter((n) => n.id !== np.id));
}

/**
 * SOPORTE + PIN (Williams 2026-12-10): elimina un comprobante y revierte lo que generó.
 * - cobros del comprobante: se quitan y se revierte su asiento;
 * - despachos de su orden: el stock vuelve al almacén (entrada en kardex) y la orden queda sin despachos;
 * - asiento de venta: se revierte (o solo el ajuste si la NP ya lo tenía en contabilidad);
 * - las NP vinculadas vuelven a APROBADA; sus cobros propios (npId) no se tocan.
 * Los equipos vendidos y los cobros de NP no se revierten aquí.
 */
export function eliminarComprobanteSoporte(id: string, pin: string, rol: Rol): void {
  exigirSoporteYPin(pin);
  const c = getComprobantes().find((x) => x.id === id);
  if (!c) throw new ErpError("Comprobante no encontrado.");
  if (c.estadoSunat === "ACEPTADO" || c.estadoSunat === "OBSERVADO")
    throw new ErpError(`${c.numero} fue aceptado por SUNAT: no se puede eliminar. Anúlelo con Baja o nota de crédito.`);

  // 1) cobros del comprobante (no los de la NP): se quitan con sus asientos
  const cobros = getCobros().filter((x) => x.comprobanteId === c.id && !x.npId);
  if (cobros.length) escribir(KEYS.COBROS, getCobros().filter((x) => !cobros.some((y) => y.id === x.id)));

  // 2) despachos de la orden: el stock vuelve al almacén
  const od = c.odId ? getDespachos().find((o) => o.id === c.odId) : undefined;
  if (od) {
    devolverDespachos(od, `${od.numero} · ${c.numero} eliminado`);
    const ahora = new Date().toISOString();
    if (od.npId) {
      // La orden pertenece a la NP: queda pendiente, sin despachos
      escribir(
        KEYS.DESPACHOS,
        getDespachos().map((o) =>
          o.id !== od.id
            ? o
            : {
                ...o,
                estado: "PENDIENTE" as const,
                despachos: [],
                items: o.items.map((l) => ({ ...l, despachado: 0 })),
                comprobanteId: "",
                comprobanteNumero: "",
                actualizado: ahora,
                historial: [...o.historial, nuevoEvento(rol, "Comprobante eliminado (SOPORTE)", `${c.numero}: stock devuelto, orden pendiente`)],
              }
        )
      );
    } else escribir(KEYS.DESPACHOS, getDespachos().filter((o) => o.id !== od.id));
  }

  // 3) asientos: se quitan de los libros (venta y cobros del comprobante, y el ajuste de la NP si lo hubo)
  escribir(KEYS.ASIENTOS, getAsientos().filter((a) => a.comprobanteId !== c.id));
  eliminarAsientosDiario([`NPAJ-${c.id}`]);

  // 4) las NP vinculadas vuelven a APROBADA
  for (const npId of npIdsDe(c))
    if (getNotasPedido().find((n) => n.id === npId)?.comprobanteId === c.id)
      actualizarNP(npId, (n) => ({ ...n, estado: "APROBADA", comprobanteId: undefined, historial: [...n.historial, nuevoEvento(rol, "Comprobante eliminado (SOPORTE)", c.numero)] }));

  // 5) se quita el comprobante
  escribir(KEYS.COMPROBANTES, getComprobantes().filter((x) => x.id !== c.id));
}

export function eliminarBorrador(id: string): void {
  const c = getComprobantes().find((x) => x.id === id);
  if (!c || c.estado !== "BORRADOR") throw new ErpError("Solo se eliminan borradores.");
  escribir(KEYS.COMPROBANTES, getComprobantes().filter((x) => x.id !== id));
}

// ---------------------------------------------------------------------
// Cuentas por cobrar
// ---------------------------------------------------------------------

export type EstadoCxC = "PENDIENTE" | "PAGADO" | "VENCIDO";

export function estadoCxC(c: ComprobanteVenta): { estado: EstadoCxC; diasVencido: number; pagado: number } {
  const pagado = r2(c.total - c.saldo);
  if (c.saldo <= 0) return { estado: "PAGADO", diasVencido: 0, pagado };
  const dias = diasAtraso(c.fechaVenc);
  return dias > 0 ? { estado: "VENCIDO", diasVencido: dias, pagado } : { estado: "PENDIENTE", diasVencido: 0, pagado };
}

/** Días de atraso respecto a una fecha de vencimiento (0 si aún no vence). */
const diasAtraso = (venc: string) =>
  Math.max(0, Math.floor((new Date(`${hoy()}T12:00:00`).getTime() - new Date(`${venc}T12:00:00`).getTime()) / 86400000));

/**
 * NP que genera cuenta por cobrar: APROBADA (ya tiene asiento 1212) y sin comprobante del sistema.
 * Al facturarse en el ERP la deuda pasa al comprobante. Secocha no: es traslado interno.
 */
export const npPorCobrar = (n: NotaPedido): boolean => n.estado === "APROBADA" && n.origen !== "SECOCHA";

export const saldoNP = (n: NotaPedido): number => r2(Math.max(0, n.total - (n.cobrado ?? 0)));

/** Vencimiento de la NP: fecha + días de crédito (contado = fecha de la nota). */
export const vencimientoNP = (n: NotaPedido): string => n.fechaVencimiento || n.fecha;

export function estadoCxCNP(n: NotaPedido): { estado: EstadoCxC; diasVencido: number; pagado: number } {
  const pagado = r2(n.cobrado ?? 0);
  if (saldoNP(n) <= 0) return { estado: "PAGADO", diasVencido: 0, pagado };
  const dias = diasAtraso(vencimientoNP(n));
  return dias > 0 ? { estado: "VENCIDO", diasVencido: dias, pagado } : { estado: "PENDIENTE", diasVencido: 0, pagado };
}

/** Fila de Cuentas por Cobrar: nota de pedido aprobada o comprobante del sistema. */
export interface FilaCxC {
  origen: "NP" | "COMPROBANTE";
  id: string;
  documento: string; // NP-0001 / F001-0001
  detalle: string; // "Nota de pedido" / "Factura"
  cliente: string;
  clienteDoc: string;
  fecha: string;
  vencimiento: string;
  total: number;
  saldo: number;
  externo?: ComprobanteExterno;
  vendedor: string;
  /** Productos / equipos vendidos (para el reporte por equipo). */
  items: { nombre: string; total: number }[];
  estado: EstadoCxC;
  diasVencido: number;
  pagado: number;
}

const itemsCxC = (items: LineaVenta[]) =>
  items.map((l) => ({ nombre: (l.productoNombre || l.descripcion || "Sin descripción").trim().toUpperCase(), total: l.total }));

/** Cuentas por cobrar: saldos de las NP aprobadas + comprobantes emitidos a crédito o con saldo. */
export function filasCxC(notas: NotaPedido[], comprobantes: ComprobanteVenta[]): FilaCxC[] {
  const deNP = notas.filter(npPorCobrar).map(
    (n): FilaCxC => ({
      origen: "NP",
      id: n.id,
      documento: n.numero,
      detalle: `Nota de pedido · ${n.condPagoNombre}`,
      cliente: n.cliente,
      clienteDoc: n.clienteDoc,
      fecha: n.fecha,
      vencimiento: vencimientoNP(n),
      total: n.total,
      saldo: saldoNP(n),
      externo: n.comprobanteExterno,
      vendedor: n.vendedor || "-",
      items: itemsCxC(n.items),
      ...estadoCxCNP(n),
    })
  );
  const deComp = comprobantes
    .filter((c) => c.estado === "EMITIDO" && (c.formaPago !== "CONTADO" || c.saldo > 0))
    .map(
      (c): FilaCxC => ({
        origen: "COMPROBANTE",
        id: c.id,
        documento: c.numero,
        detalle: `${tipoLabel[c.tipo]}${c.npNumero ? ` · ${c.npNumero}` : ""}`,
        cliente: c.cliente,
        clienteDoc: c.clienteDoc,
        fecha: c.fecha,
        vencimiento: c.fechaVenc,
        total: c.total,
        saldo: c.saldo,
        externo: c.comprobanteExterno,
        vendedor: c.vendedor || "-",
        items: itemsCxC(c.items),
        ...estadoCxC(c),
      })
    );
  return [...deNP, ...deComp];
}

/**
 * Datos de la "nota de pedido actualizada" de una fila de Cuentas por cobrar: la NP (o el comprobante directo),
 * sus cobros a cuenta (de la NP y del comprobante que la facturó), lo pagado y el saldo.
 */
export function ventaActualizada(
  fila: FilaCxC,
  notas: NotaPedido[],
  comprobantes: ComprobanteVenta[],
  cobros: CobroVenta[]
): { np?: NotaPedido; comprobante?: ComprobanteVenta; pagos: CobroVenta[]; total: number; pagado: number; saldo: number; vencimiento: string } {
  const comprobante = fila.origen === "COMPROBANTE" ? comprobantes.find((c) => c.id === fila.id) : undefined;
  const npId = fila.origen === "NP" ? fila.id : comprobante?.npId;
  const np = npId ? notas.find((n) => n.id === npId) : undefined;
  const pagos = cobros.filter((c) => (np && c.npId === np.id) || (comprobante && c.comprobanteId === comprobante.id));
  return {
    np,
    comprobante,
    pagos,
    total: fila.total,
    pagado: r2(fila.total - fila.saldo),
    saldo: fila.saldo,
    vencimiento: fila.vencimiento,
  };
}

export type AgruparDeuda = "cliente" | "vendedor" | "mes" | "equipo";

export interface GrupoDeuda {
  grupo: string;
  documentos: number;
  total: number;
  pagado: number;
  saldo: number;
  vencido: number;
}

/**
 * Reporte de deuda agrupado. Por equipo / producto, el total, lo pagado y el saldo de cada documento
 * se reparten según el peso de cada línea en el documento.
 */
export function reporteDeuda(filas: FilaCxC[], por: AgruparDeuda): GrupoDeuda[] {
  const grupos = new Map<string, GrupoDeuda & { docs: Set<string> }>();
  const sumar = (clave: string, doc: string, peso: number, f: FilaCxC) => {
    const g = grupos.get(clave) ?? { grupo: clave, documentos: 0, total: 0, pagado: 0, saldo: 0, vencido: 0, docs: new Set<string>() };
    g.docs.add(doc);
    g.total += f.total * peso;
    g.pagado += f.pagado * peso;
    g.saldo += f.saldo * peso;
    if (f.estado === "VENCIDO") g.vencido += f.saldo * peso;
    grupos.set(clave, g);
  };
  for (const f of filas) {
    const doc = `${f.origen}-${f.id}`;
    if (por === "equipo") {
      const base = f.items.reduce((a, i) => a + i.total, 0);
      if (!f.items.length || !(base > 0)) sumar("Sin detalle", doc, 1, f);
      else f.items.forEach((i) => sumar(i.nombre, doc, i.total / base, f));
    } else {
      const clave = por === "cliente" ? `${f.cliente} · ${f.clienteDoc}` : por === "vendedor" ? f.vendedor : f.fecha.slice(0, 7);
      sumar(clave, doc, 1, f);
    }
  }
  return [...grupos.values()]
    .map(({ docs, ...g }) => ({ ...g, documentos: docs.size, total: r2(g.total), pagado: r2(g.pagado), saldo: r2(g.saldo), vencido: r2(g.vencido) }))
    .sort((a, b) => (por === "mes" ? b.grupo.localeCompare(a.grupo) : b.saldo - a.saldo));
}

// ---------------------------------------------------------------------
// Constancia de no adeudo (Secocha, Williams 2026-12-08): al completar el pago total de la factura / boleta o de la
// NP aprobada se emite sola. Número CNA-<documento> (uno por documento), sin SQL (va en ventas.data).
// ---------------------------------------------------------------------
const constanciaPara = (documento: string, fecha: string, usuario: string): ConstanciaNoAdeudo => ({ numero: `CNA-${documento}`, fecha, usuario });

export interface DatosConstancia {
  constancia: ConstanciaNoAdeudo;
  documento: string;
  tipoDocumento: string;
  fechaDocumento: string;
  cliente: string;
  clienteDoc: string;
  total: number;
  externo?: ComprobanteExterno;
  npNumero?: string;
  pagos: CobroVenta[];
}

/** Datos de la constancia de una fila de Cuentas por cobrar ya cancelada (o null si aún debe o no es de Secocha). */
export function datosConstancia(fila: FilaCxC, notas: NotaPedido[], comprobantes: ComprobanteVenta[], cobros: CobroVenta[]): DatosConstancia | null {
  if (fila.saldo > 0.001) return null;
  const v = ventaActualizada(fila, notas, comprobantes, cobros);
  const doc = fila.origen === "NP" ? v.np : v.comprobante;
  const constancia = doc?.constanciaNoAdeudo ?? (enSucursal() ? constanciaPara(fila.documento, v.pagos.map((p) => p.fecha).sort().at(-1) ?? hoy(), getSesion()?.usuario ?? "") : null);
  if (!constancia) return null;
  return {
    constancia,
    documento: fila.documento,
    tipoDocumento: fila.origen === "NP" ? "Nota de pedido" : (v.comprobante ? tipoLabel[v.comprobante.tipo] : "Comprobante"),
    fechaDocumento: fila.fecha,
    cliente: fila.cliente,
    clienteDoc: fila.clienteDoc,
    total: fila.total,
    externo: fila.externo,
    npNumero: v.comprobante?.npNumero,
    pagos: [...v.pagos].sort((a, b) => a.fecha.localeCompare(b.fecha)),
  };
}

/** Cobro a cuenta de una NP aprobada: DEBE Caja/Banco / HABER 1212 (la venta ya se registró al aprobar). */
/**
 * Williams 2026-12-11: el cobro de NP-0032 (S/ 6,400, op. 04356208) se guardó dos veces y el flujo de caja lo sumó doble.
 * Un mismo documento no puede tener dos cobros con el mismo N° de operación, monto y caja / banco.
 */
function exigirCobroNoDuplicado(delDocumento: CobroVenta[], monto: number, cuenta: string, referencia: string, documento: string): void {
  const op = referencia.trim().toUpperCase();
  if (!op) return;
  const previo = delDocumento.find((x) => x.referencia.trim().toUpperCase() === op && Math.abs(x.monto - monto) < 0.005 && x.cuenta.trim() === cuenta);
  if (previo)
    throw new ErpError(`Este cobro ya está registrado: ${documento} · S/ ${monto.toFixed(2)} · ${cuenta} · op. ${referencia.trim()} (${previo.fecha}, ${previo.usuario}).`);
}

/** Regla de N° de operación y adjunto para todo cobro (Williams 2026-12-15). `cuenta` define la moneda del cobro. */
function exigirOperacionCobro(monto: number, cuenta: string, referencia: string, adjunto: AdjuntoOperacion | undefined, excluirId?: string): void {
  const errOp = errorOperacionObligatoria(monto, esCuentaDolares(cuenta), { nroOperacion: referencia, adjunto });
  if (errOp) throw new ErpError(errOp);
  exigirOperacionUnica(normalizarOperacion(referencia), excluirId ? [excluirId] : []);
}

export function registrarCobroNP(
  npId: string,
  datos: { monto: number; medio: CobroVenta["medio"]; cuenta: string; referencia: string; fecha: string; observacion?: string; adjunto?: AdjuntoOperacion },
  usuario: string,
  rol: Rol
): void {
  if (!puede(rol, "venta.cobrar")) throw new ErpError("Su usuario no puede registrar cobros.");
  const np = getNotasPedido().find((n) => n.id === npId);
  if (!np) throw new ErpError("Nota de pedido no encontrada.");
  if (!npPorCobrar(np)) throw new ErpError(`La ${np.numero} está ${np.estado}: solo se cobran notas APROBADAS.`);
  const saldo = saldoNP(np);
  const monto = r2(Number(datos.monto) || 0);
  if (!(monto > 0)) throw new ErpError("El monto debe ser mayor a 0.");
  if (monto > saldo + 0.001) throw new ErpError(`El monto supera el saldo (S/ ${saldo.toFixed(2)}).`);
  if (!datos.cuenta.trim()) throw new ErpError("Indique la caja o banco.");
  const cuenta = datos.cuenta.trim();
  exigirCobroNoDuplicado(getCobros().filter((x) => x.npId === np.id), monto, cuenta, datos.referencia, np.numero);
  exigirOperacionCobro(monto, cuenta, datos.referencia, datos.adjunto);
  const ref = np.comprobanteExterno ? `${np.numero} (${np.comprobanteExterno.numero})` : np.numero;
  const cobro: CobroVenta = {
    id: uid(),
    comprobanteId: "",
    comprobanteNumero: np.comprobanteExterno?.numero ?? "",
    npId: np.id,
    npNumero: np.numero,
    cliente: np.cliente,
    fecha: datos.fecha || hoy(),
    monto,
    medio: datos.medio,
    cuenta,
    referencia: normalizarOperacion(datos.referencia),
    ...(datos.adjunto ? { adjunto: datos.adjunto } : {}),
    ...(datos.observacion?.trim() ? { observacion: datos.observacion.trim() } : {}),
    usuario,
    created_at: new Date().toISOString(),
  };
  const asiento: AsientoContable = {
    id: uid(),
    fecha: cobro.fecha,
    glosa: `Cobro ${ref} · ${np.cliente} · ${cuenta}`,
    comprobanteId: np.id,
    lineas: [
      { cuenta: datos.medio === "CAJA" ? "1011" : "1041", nombre: datos.medio === "CAJA" ? "Caja" : `Cuenta corriente ${cuenta}`, debe: monto, haber: 0 },
      { cuenta: "1212", nombre: "Emitidas en cartera (cuentas por cobrar)", debe: 0, haber: monto },
    ],
  };
  actualizarNP(np.id, (n) => {
    const cobrado = r2((n.cobrado ?? 0) + monto);
    const total = cobrado >= n.total - 0.001;
    // Secocha: al completar el pago se emite la constancia de no adeudo (Williams 2026-12-08)
    const cna = total && enSucursal() && !n.constanciaNoAdeudo ? constanciaPara(n.numero, cobro.fecha, usuario) : undefined;
    return {
      ...n,
      cobrado,
      ...(cna ? { constanciaNoAdeudo: cna } : {}),
      historial: [
        ...n.historial,
        nuevoEvento(rol, total ? "Cobrado (total)" : "Cobro parcial", `S/ ${monto.toFixed(2)} · ${cuenta}`),
        ...(cna ? [nuevoEvento(rol, "Constancia de no adeudo", cna.numero)] : []),
      ],
    };
  });
  escribir(KEYS.COBROS, [cobro, ...getCobros()]);
  escribir(KEYS.ASIENTOS, [asiento, ...getAsientos()]);
}

export const TIPOS_COMPROBANTE_EXTERNO: Record<TipoComprobanteExterno, string> = {
  FACTURA: "Factura",
  BOLETA: "Boleta de venta",
  NOTA_VENTA: "Nota de venta",
  RECIBO: "Recibo",
  OTRO: "Otro",
};

/** Formato SUNAT para factura / boleta electrónica: serie de 4 (F001 / B001 / E001) y correlativo hasta 8 dígitos. */
const FORMATO_EXTERNO: Partial<Record<TipoComprobanteExterno, RegExp>> = {
  FACTURA: /^[FE][A-Z0-9]{3}-\d{1,8}$/,
  BOLETA: /^[BE][A-Z0-9]{3}-\d{1,8}$/,
};

/**
 * Refiere el comprobante emitido en un sistema externo (sin conexión a SUNAT) a una NP o a un comprobante del ERP.
 * Vacío = quitar la referencia. No se repite el mismo tipo + número en otra venta.
 */
export function registrarComprobanteExterno(
  origen: "NP" | "COMPROBANTE",
  id: string,
  datos: { tipo: TipoComprobanteExterno; numero: string; fecha: string } | null,
  usuario: string,
  rol: Rol
): void {
  if (!puede(rol, "venta.gestionar") && !puede(rol, "venta.cobrar")) throw new ErpError("Su usuario no puede modificar ventas.");
  let externo: ComprobanteExterno | undefined;
  if (datos) {
    const numero = datos.numero.trim().toUpperCase().replace(/\s+/g, "");
    if (!(datos.tipo in TIPOS_COMPROBANTE_EXTERNO)) throw new ErpError("Seleccione el tipo de comprobante.");
    if (!numero) throw new ErpError("Ingrese el N° del comprobante.");
    const re = FORMATO_EXTERNO[datos.tipo];
    if (re && !re.test(numero)) throw new ErpError(`N° de ${TIPOS_COMPROBANTE_EXTERNO[datos.tipo].toLowerCase()} inválido. Ej: ${datos.tipo === "FACTURA" ? "F001-00001234" : "B001-00000456"}`);
    if (!datos.fecha) throw new ErpError("Indique la fecha de emisión del comprobante.");
    const mismo = (e?: ComprobanteExterno) => e?.tipo === datos.tipo && e.numero === numero;
    // La NP y su comprobante del ERP comparten la referencia: no cuentan como repetida
    const npPropia = origen === "NP" ? id : getComprobantes().find((c) => c.id === id)?.npId;
    const repetida =
      getNotasPedido().find((n) => n.id !== npPropia && n.estado !== "ANULADA" && mismo(n.comprobanteExterno))?.numero ??
      getComprobantes().find((c) => c.id !== id && (!npPropia || c.npId !== npPropia) && c.estado !== "ANULADO" && mismo(c.comprobanteExterno))?.numero;
    if (repetida) throw new ErpError(`El comprobante ${numero} ya está referido en ${repetida}.`);
    externo = { tipo: datos.tipo, numero, fecha: datos.fecha, registradoPor: usuario, registradoEn: new Date().toISOString() };
  }
  const texto = externo ? `${TIPOS_COMPROBANTE_EXTERNO[externo.tipo]} ${externo.numero}` : "Referencia quitada";
  if (origen === "NP") {
    actualizarNP(id, (n) => {
      if (n.estado === "ANULADA") throw new ErpError(`La ${n.numero} está anulada.`);
      return { ...n, comprobanteExterno: externo, historial: [...n.historial, nuevoEvento(rol, "Comprobante externo", texto)] };
    });
    return;
  }
  const lista = getComprobantes();
  const c = lista.find((x) => x.id === id);
  if (!c) throw new ErpError("Comprobante no encontrado.");
  if (c.estado === "ANULADO") throw new ErpError(`El ${c.numero} está anulado.`);
  escribir(
    KEYS.COMPROBANTES,
    lista.map((x) => (x.id === id ? { ...x, comprobanteExterno: externo, historial: [...x.historial, nuevoEvento(rol, "Comprobante externo", texto)] } : x))
  );
}

export function registrarCobro(
  comprobanteId: string,
  datos: { monto: number; medio: CobroVenta["medio"]; cuenta: string; referencia: string; fecha: string; observacion?: string; adjunto?: AdjuntoOperacion },
  usuario: string,
  rol: Rol
): void {
  const lista = getComprobantes();
  const c = lista.find((x) => x.id === comprobanteId);
  if (!c || c.estado !== "EMITIDO") throw new ErpError("Seleccione un comprobante emitido.");
  const monto = r2(Number(datos.monto) || 0);
  if (!(monto > 0)) throw new ErpError("El monto debe ser mayor a 0.");
  if (monto > c.saldo + 0.001) throw new ErpError(`El monto supera el saldo (S/ ${c.saldo.toFixed(2)}).`);
  if (!datos.cuenta.trim()) throw new ErpError("Indique la caja o banco.");
  exigirCobroNoDuplicado(getCobros().filter((x) => x.comprobanteId === c.id && !x.npId), monto, datos.cuenta.trim(), datos.referencia, c.numero);
  exigirOperacionCobro(monto, datos.cuenta.trim(), datos.referencia, datos.adjunto);
  const nuevo: ComprobanteVenta = { ...c, saldo: r2(c.saldo - monto) };
  nuevo.historial = [...c.historial, nuevoEvento(rol, nuevo.saldo <= 0 ? "Cobrado (total)" : "Cobro parcial", `S/ ${monto.toFixed(2)} · ${datos.cuenta}`)];
  // Secocha: al completar el pago se emite la constancia de no adeudo (Williams 2026-12-08)
  if (nuevo.saldo <= 0.001 && enSucursal() && !c.constanciaNoAdeudo) {
    nuevo.constanciaNoAdeudo = constanciaPara(c.numero, datos.fecha || hoy(), usuario);
    nuevo.historial = [...nuevo.historial, nuevoEvento(rol, "Constancia de no adeudo", nuevo.constanciaNoAdeudo.numero)];
  }
  const cobro: CobroVenta = {
    id: uid(),
    comprobanteId: c.id,
    comprobanteNumero: c.numero,
    cliente: c.cliente,
    fecha: datos.fecha || hoy(),
    monto,
    medio: datos.medio,
    cuenta: datos.cuenta.trim(),
    referencia: normalizarOperacion(datos.referencia),
    ...(datos.adjunto ? { adjunto: datos.adjunto } : {}),
    ...(datos.observacion?.trim() ? { observacion: datos.observacion.trim() } : {}),
    usuario,
    created_at: new Date().toISOString(),
  };
  escribir(KEYS.COMPROBANTES, lista.map((x) => (x.id === c.id ? nuevo : x)));
  escribir(KEYS.COBROS, [cobro, ...getCobros()]);
  escribir(KEYS.ASIENTOS, [asientoCobro(c, monto, datos.medio, datos.cuenta.trim()), ...getAsientos()]);
}

// ---------------------------------------------------------------------
// Corrección de cobros (solo SOPORTE, con PIN)
// ---------------------------------------------------------------------

/** PIN que pide Cuentas por cobrar para editar o eliminar un cobro (Williams 2026-11-16). */
const PIN_EDITAR_COBRO = PIN_ERP;

export type DatosCobroEditado = { monto: number; medio: CobroVenta["medio"]; cuenta: string; referencia: string; fecha: string; observacion?: string };

function exigirSoporteYPin(pin: string): string {
  const sesion = getSesion();
  if (!esSoporte(sesion)) throw new ErpError("Solo SOPORTE puede editar o eliminar cobros.");
  if (pin.trim() !== PIN_EDITAR_COBRO) throw new ErpError("PIN de validación incorrecto.");
  return sesion?.usuario ?? "soporte";
}

/** Asiento del cobro (DEBE Caja/Banco · HABER 1212) o su reversa (signo -1). */
function asientoCobroManual(cobro: CobroVenta, glosa: string, signo: 1 | -1): AsientoContable {
  const caja = { cuenta: cobro.medio === "CAJA" ? "1011" : "1041", nombre: cobro.medio === "CAJA" ? "Caja" : `Cuenta corriente ${cobro.cuenta}` };
  const cxc = { cuenta: "1212", nombre: "Emitidas en cartera (cuentas por cobrar)" };
  const m = cobro.monto;
  return {
    id: uid(),
    fecha: hoy(),
    glosa,
    comprobanteId: cobro.npId || cobro.comprobanteId,
    lineas:
      signo === 1
        ? [{ ...caja, debe: m, haber: 0 }, { ...cxc, debe: 0, haber: m }]
        : [{ ...cxc, debe: m, haber: 0 }, { ...caja, debe: 0, haber: m }],
  };
}

/**
 * Aplica la diferencia de un cobro corregido (delta = nuevo - anterior) a la NP y/o al comprobante:
 * NP.cobrado sube con el delta y el saldo del comprobante baja. Valida que el saldo no quede negativo.
 */
function aplicarDeltaCobro(cobro: CobroVenta, delta: number, evento: string, detalle: string, rolEv: Rol): void {
  const comps = getComprobantes();
  let compId = cobro.comprobanteId;
  if (cobro.npId) {
    const np = getNotasPedido().find((n) => n.id === cobro.npId);
    if (!np) throw new ErpError("No se encontró la nota de pedido del cobro.");
    const cobrado = r2((np.cobrado ?? 0) + delta);
    if (cobrado < -0.001) throw new ErpError("El cobro corregido deja lo cobrado de la NP en negativo.");
    if (cobrado > np.total + 0.001) throw new ErpError(`El monto supera el total de la ${np.numero} (S/ ${np.total.toFixed(2)}).`);
    actualizarNP(np.id, (n) => ({ ...n, cobrado: Math.max(0, cobrado), historial: [...n.historial, nuevoEvento(rolEv, evento, detalle)] }));
    // NP ya facturada en el ERP: el saldo vive en el comprobante
    compId = np.comprobanteId && comps.some((c) => c.id === np.comprobanteId && c.estado === "EMITIDO") ? np.comprobanteId : "";
  }
  if (compId) {
    const c = comps.find((x) => x.id === compId);
    if (!c) throw new ErpError("No se encontró el comprobante del cobro.");
    const saldo = r2(c.saldo - delta);
    if (saldo < -0.001) throw new ErpError(`El monto supera el saldo del ${c.numero} (S/ ${(c.saldo + Math.max(0, -delta)).toFixed(2)} disponible).`);
    if (saldo > c.total + 0.001) throw new ErpError(`El saldo del ${c.numero} superaría su total.`);
    escribir(
      KEYS.COMPROBANTES,
      comps.map((x) => (x.id === c.id ? { ...x, saldo: Math.max(0, saldo), historial: [...x.historial, nuevoEvento(rolEv, evento, detalle)] } : x))
    );
  }
}

/** SOPORTE + PIN: corrige monto, fecha, caja/banco, N° de operación u observación de un cobro (con asiento de corrección). */
export function editarCobro(cobroId: string, datos: DatosCobroEditado, pin: string, rol: Rol): void {
  const usuario = exigirSoporteYPin(pin);
  const lista = getCobros();
  const viejo = lista.find((c) => c.id === cobroId);
  if (!viejo) throw new ErpError("Cobro no encontrado.");
  const monto = r2(Number(datos.monto) || 0);
  if (!(monto > 0)) throw new ErpError("El monto debe ser mayor a 0. Para quitarlo use Eliminar.");
  if (!datos.cuenta.trim()) throw new ErpError("Indique la caja o banco.");
  if (!datos.fecha) throw new ErpError("Indique la fecha.");
  // Un N° de operación nuevo no puede estar en otro pago o cobro (los cobros antiguos se corrigen sin cambiar el N°)
  if (normalizarOperacion(datos.referencia) !== normalizarOperacion(viejo.referencia)) exigirOperacionUnica(datos.referencia, [cobroId]);
  const nuevo: CobroVenta = {
    ...viejo,
    monto,
    fecha: datos.fecha,
    medio: datos.medio,
    cuenta: datos.cuenta.trim(),
    referencia: datos.referencia.trim(),
    observacion: datos.observacion?.trim() || undefined,
    editadoPor: usuario,
    editadoEn: new Date().toISOString(),
  };
  const doc = viejo.npNumero || viejo.comprobanteNumero;
  const cambios = [
    viejo.monto !== monto && `monto S/ ${viejo.monto.toFixed(2)} → S/ ${monto.toFixed(2)}`,
    viejo.fecha !== nuevo.fecha && `fecha ${viejo.fecha} → ${nuevo.fecha}`,
    viejo.cuenta !== nuevo.cuenta && `caja ${viejo.cuenta} → ${nuevo.cuenta}`,
    viejo.referencia !== nuevo.referencia && `ref. ${viejo.referencia || "-"} → ${nuevo.referencia || "-"}`,
    (viejo.observacion ?? "") !== (nuevo.observacion ?? "") && "observación",
  ].filter(Boolean) as string[];
  if (!cambios.length) throw new ErpError("No hay cambios que guardar.");
  aplicarDeltaCobro(viejo, r2(monto - viejo.monto), "Cobro corregido (SOPORTE)", cambios.join(" · "), rol);
  escribir(KEYS.COBROS, lista.map((c) => (c.id === cobroId ? nuevo : c)));
  // Asiento: si cambió el monto o la caja/banco, se revierte el anterior y se registra el corregido
  if (viejo.monto !== monto || viejo.cuenta !== nuevo.cuenta || viejo.medio !== nuevo.medio)
    escribir(KEYS.ASIENTOS, [
      asientoCobroManual(nuevo, `Cobro corregido ${doc} · ${nuevo.cliente} · ${nuevo.cuenta}`, 1),
      asientoCobroManual(viejo, `Reversa cobro ${doc} (corrección) · ${viejo.cliente} · ${viejo.cuenta}`, -1),
      ...getAsientos(),
    ]);
}

/** SOPORTE + PIN: elimina un cobro; el monto vuelve al saldo de la NP / comprobante y se revierte su asiento. */
export function eliminarCobro(cobroId: string, pin: string, rol: Rol): void {
  exigirSoporteYPin(pin);
  const lista = getCobros();
  const c = lista.find((x) => x.id === cobroId);
  if (!c) throw new ErpError("Cobro no encontrado.");
  const doc = c.npNumero || c.comprobanteNumero;
  aplicarDeltaCobro(c, -c.monto, "Cobro eliminado (SOPORTE)", `S/ ${c.monto.toFixed(2)} · ${c.fecha} · ref. ${c.referencia || "-"}`, rol);
  escribir(KEYS.COBROS, lista.filter((x) => x.id !== cobroId));
  escribir(KEYS.ASIENTOS, [asientoCobroManual(c, `Reversa cobro eliminado ${doc} · ${c.cliente} · ${c.cuenta}`, -1), ...getAsientos()]);
}

// ---------------------------------------------------------------------
// Órdenes de despacho (Almacén)
// ---------------------------------------------------------------------

export const pendienteLinea = (l: LineaDespacho) => r2(l.solicitado - l.despachado);

/** Estado de entrega del comprobante según su Orden de Despacho. */
export function estadoEntrega(c: ComprobanteVenta, ods: OrdenDespacho[]): "PENDIENTE" | "PARCIAL" | "ENTREGADO" | "-" {
  const od = ods.find((o) => o.id === c.odId);
  if (!od || c.estado !== "EMITIDO") return "-";
  const e = estadoOD(od);
  if (e === "PEDIDO_ENTREGADO" || e === "DEJADO_EN_AGENCIA") return "ENTREGADO";
  if (od.despachos.length > 0) return "PARCIAL";
  return "PENDIENTE";
}

function actualizarOD(id: string, fn: (o: OrdenDespacho) => OrdenDespacho): void {
  const lista = getDespachos();
  const i = lista.findIndex((o) => o.id === id);
  if (i < 0) throw new ErpError("Orden de despacho no encontrada.");
  lista[i] = fn(lista[i]);
  escribir(KEYS.DESPACHOS, lista);
}

const soloAlmacen = (rol: Rol) => {
  if (rol !== "ALMACEN" && rol !== "GERENCIA") throw new ErpError("Solo Almacén puede cambiar el estado de la orden de despacho.");
};

/** Almacén abrió la pestaña: las órdenes dejan de contar como "nuevas" en la campana. */
export function marcarODsVistas(rol: Rol): void {
  if (rol !== "ALMACEN" && rol !== "GERENCIA") return;
  const lista = getDespachos();
  if (!lista.some((o) => o.vistoAlmacen === false)) return;
  escribir(KEYS.DESPACHOS, lista.map((o) => (o.vistoAlmacen === false ? { ...o, vistoAlmacen: true } : o)));
}

/** Observación de Almacén (sin cambiar estado). */
export function guardarObservacionOD(id: string, observacion: string, usuario: string, rol: Rol): void {
  soloAlmacen(rol);
  actualizarOD(id, (o) => ({ ...o, observacion: observacion.trim(), atendidoPor: usuario, actualizado: new Date().toISOString(), historial: [...o.historial, nuevoEvento(rol, "Observación de Almacén", observacion.trim() || "(vacía)")] }));
}

/** PENDIENTE → PEDIDO_ALISTADO. */
export function marcarAlistado(id: string, usuario: string, observacion: string, rol: Rol): void {
  soloAlmacen(rol);
  actualizarOD(id, (o) => {
    if (estadoOD(o) !== "PENDIENTE") throw new ErpError(`La ${o.numero} ya está ${ESTADOS_OD[estadoOD(o)].toUpperCase()}.`);
    return {
      ...o,
      estado: "PEDIDO_ALISTADO",
      vistoAlmacen: true,
      atendidoPor: usuario,
      observacion: observacion.trim() || o.observacion,
      actualizado: new Date().toISOString(),
      historial: [...o.historial, nuevoEvento(rol, "Pedido alistado", usuario)],
    };
  });
}

/**
 * Cierre de Almacén: descuenta stock de lo pendiente (registrarDespacho) y deja la orden en
 * PEDIDO_ENTREGADO (con firma del cliente) o DEJADO_EN_AGENCIA (foto de la guía opcional).
 * Si se entrega solo una parte, queda PEDIDO_ALISTADO con el despacho parcial registrado.
 */
export function cerrarDespacho(
  id: string,
  final: "PEDIDO_ENTREGADO" | "DEJADO_EN_AGENCIA",
  datos: {
    mov: Omit<MovimientoDespacho, "fecha">;
    observacion: string;
    firmaCliente?: ArchivoAdjunto;
    recibidoPor?: string;
    fotoGuia?: ArchivoAdjunto;
    guiaNro?: string;
  },
  rol: Rol
): OrdenDespacho {
  soloAlmacen(rol);
  const od = getDespachos().find((o) => o.id === id);
  if (!od) throw new ErpError("Orden de despacho no encontrada.");
  const e = estadoOD(od);
  if (e === "ANULADO" || e === "PEDIDO_ENTREGADO" || e === "DEJADO_EN_AGENCIA") throw new ErpError(`La ${od.numero} está ${ESTADOS_OD[e].toUpperCase()}.`);
  if (final === "PEDIDO_ENTREGADO") {
    if (!datos.firmaCliente) throw new ErpError("Marcar entregado: falta la firma del cliente.");
    if (!datos.recibidoPor?.trim()) throw new ErpError("Indique el nombre de quien recibe.");
  }
  const pendiente = od.items.some((l) => pendienteLinea(l) > 0);
  let o = od;
  if (pendiente && datos.mov.lineas.some((l) => l.cantidad > 0)) o = registrarDespacho(id, datos.mov, rol);
  const total = o.items.every((l) => pendienteLinea(l) <= 0);
  const ahora = new Date().toISOString();
  let actualizada!: OrdenDespacho;
  actualizarOD(id, (x) => {
    actualizada = {
      ...x,
      estado: total ? final : "PEDIDO_ALISTADO",
      vistoAlmacen: true,
      atendidoPor: datos.mov.responsable.trim() || x.atendidoPor,
      observacion: datos.observacion.trim() || x.observacion,
      firmaCliente: datos.firmaCliente ?? x.firmaCliente,
      recibidoPor: datos.recibidoPor?.trim() || x.recibidoPor,
      fotoGuia: datos.fotoGuia ?? x.fotoGuia,
      guiaNro: datos.guiaNro?.trim().toUpperCase() || x.guiaNro,
      actualizado: ahora,
      historial: total
        ? [...x.historial, nuevoEvento(rol, final === "PEDIDO_ENTREGADO" ? "Pedido entregado" : "Dejado en agencia", final === "PEDIDO_ENTREGADO" ? `Recibió: ${datos.recibidoPor?.trim()}` : `${x.agenciaNombre ?? "Agencia"}${datos.guiaNro || x.guiaNro ? ` · guía ${datos.guiaNro || x.guiaNro}` : ""}`)]
        : x.historial,
    };
    return actualizada;
  });
  return actualizada;
}

/** Despacho (parcial o total): valida stock, descuenta (m² o unidades) y actualiza el estado de la OD. */
export function registrarDespacho(id: string, mov: Omit<MovimientoDespacho, "fecha">, rol: Rol): OrdenDespacho {
  const od = getDespachos().find((o) => o.id === id);
  if (!od) throw new ErpError("Orden de despacho no encontrada.");
  if (["ANULADO", "DESPACHADO_TOTAL", "PEDIDO_ENTREGADO", "DEJADO_EN_AGENCIA"].includes(od.estado)) throw new ErpError(`La ${od.numero} está ${od.estado}.`);
  if (!mov.responsable.trim()) throw new ErpError("Indique quién despacha.");
  if (!mov.sede) throw new ErpError("Seleccione el almacén (sede) de salida.");
  const lineas = mov.lineas.filter((l) => l.cantidad > 0);
  if (lineas.length === 0) throw new ErpError("Indique al menos una cantidad a despachar.");
  for (const l of lineas) {
    const it = od.items.find((x) => x.id === l.lineaId);
    if (!it) throw new ErpError("Línea de despacho inválida.");
    if (l.cantidad > pendienteLinea(it) + 1e-9) throw new ErpError(`${it.descripcion}: máximo pendiente ${pendienteLinea(it)} ${it.unidad}.`);
  }
  // Equipos terminados: se cuentan por chasis + sede + DISPONIBLE (no por stock de repuestos) y pasan a VENDIDO
  const conItem = lineas.map((l) => ({ it: od.items.find((x) => x.id === l.lineaId)!, cantidad: l.cantidad }));
  const equipos = conItem.map((x) => ({ ...x, eq: equipoDeLinea(x.it) })).filter((x) => x.eq);
  for (const { it, eq, cantidad } of equipos) {
    const disp = disponibleEquipo(eq!.codigo_chasis, mov.sede);
    if (disp + 1e-9 < cantidad)
      throw new ErpError(
        `Equipo ${eq!.codigo_chasis} (${eq!.id}): no está DISPONIBLE en ${mov.sede}` +
          (eq!.estado !== "DISPONIBLE" ? ` (estado ${eq!.estado})` : ` (está en ${sedeEquipo(eq!)})`) +
          `. ${it.descripcion}`
      );
  }
  // Salida de stock solo de productos de Almacén (los servicios no mueven stock). Si falta stock, no se despacha nada.
  const salidas = conItem
    .filter(({ it }) => it.productoNombre && !equipos.some((e) => e.it.id === it.id))
    .map(({ it, cantidad }) => ({ nombre: it.productoNombre, unidad: it.unidad, cantidad }));
  if (salidas.length) descontarStock(mov.sede, salidas, { tipo: "SALIDA-VENTA", documento: od.numero });
  if (equipos.length) marcarEquiposVendidos(equipos.map((e) => e.eq!.codigo_chasis), od.numero, od.cliente, mov.sede, mov.responsable.trim() || String(rol));

  let actualizada!: OrdenDespacho;
  actualizarOD(id, (o) => {
    const items = o.items.map((it) => {
      const l = lineas.find((x) => x.lineaId === it.id);
      return l ? { ...it, despachado: r2(it.despachado + l.cantidad) } : it;
    });
    const total = items.every((it) => pendienteLinea(it) <= 0);
    actualizada = {
      ...o,
      items,
      estado: total ? "DESPACHADO_TOTAL" : "DESPACHADO_PARCIAL",
      despachos: [...o.despachos, { ...mov, lineas, responsable: mov.responsable.trim(), fecha: new Date().toISOString() }],
      historial: [
        ...o.historial,
        nuevoEvento(rol, total ? "Despachado total (entregado)" : "Despacho parcial", `${mov.responsable.trim()} · ${mov.sede}${mov.guiaRemision ? ` · GR ${mov.guiaRemision}` : ""}`),
      ],
    };
    return actualizada;
  });
  return actualizada;
}

export const tipoLabel: Record<TipoComprobanteVenta, string> = {
  FACTURA: "Factura",
  BOLETA: "Boleta",
  NOTA_CREDITO: "Nota de crédito",
  NOTA_DEBITO: "Nota de débito",
};

/** Factura o boleta vigente (para KPIs de ventas). Las notas de crédito / débito no suman como venta. */
export const esVentaEmitida = (c: Pick<ComprobanteVenta, "estado" | "tipo">) => c.estado === "EMITIDO" && (c.tipo === "FACTURA" || c.tipo === "BOLETA");
