"use client";

// =====================================================================
// TRAZABILIDAD DE PROCESOS (Gestión Documentaria, Williams 2026-11-17; ampliada 2026-12-08)
// Cada proceso del ERP es una línea: todos sus documentos, en orden, con fecha, responsable, estado,
// bitácora y adjuntos. Solo LEE lo que cada módulo ya guarda (no cambia ninguna tabla ni pantalla) y
// enlaza los documentos por sus códigos. Todo documento registrado entra en alguna línea: los que no
// se enlazan con un REQ, NP u OP arrancan su propia línea (COMPRA_SIN_REQ / DOCUMENTO_SUELTO).
//   Cotización sin REQ → OC → Pago (baucher / bancarización) → Guía de transporte → Recepción → Factura
//   Factura o comprobante suelto · Cotización Secocha (COT-SEC) · Orden de mantenimiento Secocha (OM-SEC)
//   Constancia de no adeudo (CNA) se muestra dentro de la NP o comprobante que la emite
//   Compra    REQ (Almacén) → Cotización → OC → Pago → Factura/DJ → Guía → Ingreso a almacén (V°B°)
//   Servicio  REQ tipo SERVICIO → OS → Aprobación de Gerencia → Comprobante / pago
//   Venta     NP → Aprobación → OD → Comprobante → Cobros → Alistado → Entrega al cliente
//   Producción OP → Vales de materiales → QC → Ingreso de equipo → NP / OD → Entrega
//   Gasto     GST → OC / OS → Sustento (comprobante o DJ) → Pago
//   Compra con ingreso a stock: Compra → OC / OS → Ingreso a almacén → Pago / DJ
// Los documentos de Gestión Documentaria se enlazan por su "Código en otro módulo" (referencia_externa).
// =====================================================================

import { fechaPE, getCompras, getCotizaciones, getFacturas, getGuias, getKardex, getOrdenes, getOrdenesServicio, getPendientes, getProcesados, soles } from "./storage";
import { estadoOD, getCobros, getComprobantes, getCotizacionesSec, getDespachos, getNotasPedido } from "./ventas";
import { getMantenimientos } from "./mantenimientos";
import { cobrosVigentes } from "./cobros";
import { equipoDeLinea, getEquipos, getMovimientos, type EquipoTerminado } from "./equipos";
import { getOrdenesProduccion, type OrdenProduccion } from "./produccion";
import { consumosDeChasis } from "./inventario";
import { codigoDesdeNumero } from "./utils/codigos";
import type { DocRef } from "@/components/doc-viewer";
import type { TamanoPdf } from "./pdf";
import { responsableDe } from "./quien";
import type { Compra, ComprobanteVenta, ConstanciaNoAdeudo, CotizacionVenta, Cotizacion, EventoHistorial, Factura, NotaPedido, OrdenCompra, OrdenDespacho, OrdenMantenimiento, OrdenServicio, Requerimiento } from "./types";

export type TipoProceso = "COMPRA" | "SERVICIO" | "VENTA" | "PRODUCCION" | "GASTO" | "COMPRA_STOCK" | "COMPRA_SIN_REQ" | "DOCUMENTO_SUELTO";

export const NOMBRE_PROCESO: Record<TipoProceso, string> = {
  COMPRA: "Compra (REQ de Almacén)",
  SERVICIO: "Servicio (REQ → OS)",
  VENTA: "Venta (NP → entrega)",
  PRODUCCION: "Producción (OP → entrega)",
  GASTO: "Gasto de Tesorería",
  COMPRA_STOCK: "Compra con ingreso a stock",
  COMPRA_SIN_REQ: "Compra sin REQ (cotización / OC)",
  DOCUMENTO_SUELTO: "Documento sin proceso enlazado",
};

/** Etapas fijas de cada proceso: la línea de avance de la historia. */
export const ETAPAS: Record<TipoProceso, string[]> = {
  COMPRA: ["Requerimiento", "Cotización", "Orden de compra", "Pago", "Comprobante", "Ingreso a almacén (V°B°)"],
  SERVICIO: ["Requerimiento", "Orden de servicio", "Aprobación Gerencia", "Comprobante / pago"],
  VENTA: ["Nota de pedido", "Aprobación", "Orden de despacho", "Comprobante", "Cobro", "Entrega al cliente"],
  PRODUCCION: ["Orden de producción", "Materiales", "Control de calidad", "Ingreso a almacén", "Venta", "Entrega al cliente"],
  GASTO: ["Gasto registrado", "OC / OS", "Sustento", "Pago"],
  COMPRA_STOCK: ["Compra registrada", "OC / OS", "Ingreso a almacén", "Pago"],
  COMPRA_SIN_REQ: ["Cotización", "Orden de compra", "Pago", "Comprobante", "Ingreso a almacén (V°B°)"],
  DOCUMENTO_SUELTO: [],
};

/** Adjunto: "sb:tesoreria/…", data: URL antigua o enlace. Se abre con abrirArchivo(). */
export interface AdjuntoHistoria {
  nombre: string;
  ref: string;
}

export interface DocHistoria {
  clave: string;
  etapa: string; // una de ETAPAS[tipo]
  tipoDoc: string; // "Requerimiento", "Orden de compra"…
  codigo: string;
  fecha?: string; // ISO o YYYY-MM-DD
  estado?: string;
  responsable?: string;
  detalle: string;
  monto?: number;
  hecho: boolean; // false = etapa aún pendiente
  critico?: boolean; // anulado / observado / rechazado
  ver?: DocRef; // visor de documentos del ERP
  pdf?: (tam?: TamanoPdf) => Promise<void>; // PDF del documento (vista previa del ERP), A4 o ticket
  imprimir?: (tam: TamanoPdf) => Promise<void>; // imprimir directo en A4 o ticket
  adjuntos: AdjuntoHistoria[];
  bitacora: EventoHistorial[];
}

export interface HistoriaProceso {
  id: string; // código raíz
  tipo: TipoProceso;
  titulo: string;
  partes: string; // proveedor / cliente / equipo
  inicio: string;
  fin?: string;
  estado: "EN CURSO" | "CERRADO" | "ANULADO";
  etapaActual: string;
  etapasHechas: string[];
  monto?: number;
  docs: DocHistoria[];
  codigos: string[]; // todos los códigos del proceso (buscador y enlace con Gestión Documentaria)
}

// ------------------------------------------------------------------ utilidades
const up = (s?: string | null) => (s ?? "").trim().toUpperCase();
const ultimo = (h?: EventoHistorial[]) => (h?.length ? h[h.length - 1] : undefined);
const quien = (h?: EventoHistorial[]) => responsableDe(h?.[0]);
const conAccion = (h: EventoHistorial[] | undefined, re: RegExp) => h?.find((e) => re.test(`${e.accion} ${e.detalle ?? ""}`));
const pdfDe =
  <T>(fn: (m: typeof import("./pdf")) => (x: T, tam?: TamanoPdf) => void, x: T) =>
  async (tam?: TamanoPdf) => {
    const m = await import("./pdf");
    fn(m)(x, tam);
  };
const imprimirDe =
  <T>(fn: (m: typeof import("./pdf")) => (x: T, tam: TamanoPdf) => void, x: T) =>
  async (tam: TamanoPdf) => {
    const m = await import("./pdf");
    fn(m)(x, tam);
  };

function cerrar(
  p: Omit<HistoriaProceso, "etapaActual" | "etapasHechas" | "fin"> & {
    fin?: string;
  },
): HistoriaProceso {
  const docs = [...p.docs].sort((a, b) => Number(!a.hecho) - Number(!b.hecho) || (a.fecha ?? "9999").localeCompare(b.fecha ?? "9999"));
  const etapas = ETAPAS[p.tipo];
  const hechas = etapas.filter((e) => docs.some((d) => d.etapa === e && d.hecho));
  const pendiente = etapas.find((e) => !hechas.includes(e));
  const ultimoDoc = [...docs].reverse().find((d) => d.hecho && d.fecha);
  const estado = p.estado === "ANULADO" ? "ANULADO" : pendiente ? p.estado : "CERRADO";
  return {
    ...p,
    docs,
    estado,
    etapasHechas: hechas,
    etapaActual: estado === "ANULADO" ? "Anulado" : pendiente ? `Pendiente: ${pendiente}` : p.tipo === "DOCUMENTO_SUELTO" ? "Sin proceso enlazado" : "Proceso completo",
    fin: estado === "CERRADO" ? (p.fin ?? ultimoDoc?.fecha) : p.fin,
    codigos: Array.from(new Set(p.codigos.map(up).filter(Boolean))),
  };
}

function pendienteDoc(etapa: string, detalle: string): DocHistoria {
  return {
    clave: `pend-${etapa}`,
    etapa,
    tipoDoc: etapa,
    codigo: "",
    detalle,
    hecho: false,
    adjuntos: [],
    bitacora: [],
  };
}

const adjuntoVoucher = (o: OrdenCompra): AdjuntoHistoria[] =>
  o.voucherUrl
    ? [
        {
          nombre: o.voucherNombre ?? "Baucher de pago",
          ref: /^(data:|sb:|https?:)/.test(o.voucherUrl) ? o.voucherUrl : `sb:tesoreria/${o.voucherUrl}`,
        },
      ]
    : [];

const adjuntosFactura = (f: Factura): AdjuntoHistoria[] => (f.archivos ?? []).filter((a) => a.dataUrl).map((a) => ({ nombre: `${a.tipo}: ${a.nombre}`, ref: a.dataUrl }));

function docOC(o: OrdenCompra, etapa = "Orden de compra"): DocHistoria {
  return {
    clave: `oc-${o.id}`,
    etapa,
    tipoDoc: "Orden de compra",
    codigo: o.numero,
    fecha: o.fecha,
    estado: o.estado,
    responsable: quien(o.historial),
    detalle: `${o.proveedor} (RUC ${o.ruc}) · ${o.formaPago} · ${o.items.length} ítem(s)`,
    monto: o.total,
    hecho: true,
    ver: { tipo: "OC", id: o.id },
    pdf: pdfDe((m) => m.pdfOrdenCompra, o),
    adjuntos: adjuntoVoucher(o),
    bitacora: o.historial ?? [],
  };
}

function docOS(o: OrdenServicio, etapa = "Orden de servicio"): DocHistoria {
  return {
    clave: `os-${o.id}`,
    etapa,
    tipoDoc: "Orden de servicio",
    codigo: o.numero,
    fecha: o.fecha,
    estado: o.estado,
    responsable: o.creadoPor ?? quien(o.historial),
    detalle: `${o.proveedor} (RUC ${o.ruc}) · ${o.concepto}`,
    monto: o.total,
    hecho: true,
    critico: o.estado === "ANULADA",
    pdf: pdfDe((m) => m.pdfOrdenServicio, o),
    adjuntos: o.adjunto ? [{ nombre: o.adjuntoNombre ?? "Adjunto de la OS", ref: o.adjunto }] : [],
    bitacora: o.historial ?? [],
  };
}

function docFactura(f: Factura, etapa = "Comprobante"): DocHistoria {
  const dj = f.tipo === "DECLARACION_JURADA";
  return {
    clave: `fa-${f.id}`,
    etapa,
    tipoDoc: f.esGastoTesoreria ? "Gasto / comprobante" : dj ? "Declaración jurada" : "Factura de compra",
    codigo: f.codigo ? `${f.codigo} · ${f.numero}` : f.numero,
    fecha: f.fecha,
    estado: f.estadoPago,
    responsable: f.creadoPor ?? quien(f.historial),
    detalle: `${f.proveedor}${f.ruc ? ` (${f.ruc})` : ""}${f.descripcion ? ` · ${f.descripcion}` : ""}${f.djNumero ? ` · ${f.djNumero}` : ""}`,
    monto: f.total,
    hecho: true,
    ver: { tipo: "FACTURA", id: f.id },
    pdf: dj || f.djNumero ? pdfDe((m) => m.pdfDeclaracionJurada, f) : pdfDe((m) => (x: Factura) => m.pdfFactura(x), f),
    adjuntos: adjuntosFactura(f),
    bitacora: f.historial ?? [],
  };
}

function docPago(clave: string, codigo: string, b: { tipo: string; nroOperacion?: string; fecha: string; caja: string } | undefined, monto?: number): DocHistoria | null {
  if (!b) return null;
  return {
    clave: `pago-${clave}`,
    etapa: "Pago",
    tipoDoc: "Pago (bancarización)",
    codigo: b.nroOperacion ? `Op. ${b.nroOperacion}` : codigo,
    fecha: b.fecha,
    estado: "PAGADO",
    detalle: `${b.tipo} · ${b.caja}`,
    monto,
    hecho: true,
    adjuntos: [],
    bitacora: [],
  };
}

function ingresosKardex(codigo: string): DocHistoria[] {
  const c = up(codigo);
  if (!c) return [];
  const filas = getKardex().filter(
    (k) =>
      k.tipo_movimiento === "INGRESO" &&
      up(k.documento)
        .split(/\s*·\s*/)
        .includes(c),
  );
  if (!filas.length) return [];
  const f = filas.sort((a, b) => a.fecha.localeCompare(b.fecha));
  return [
    {
      clave: `ing-${c}`,
      etapa: "Ingreso a almacén (V°B°)",
      tipoDoc: "Ingreso a almacén (kardex)",
      codigo: f[0].documento,
      fecha: f[0].fecha,
      estado: "INGRESADO",
      responsable: f[0].usuario,
      detalle: `${f[0].sede} · ${f.map((k) => `${k.cantidad} ${k.unidad} ${k.producto}`).join(" · ")}${f[0].motivo ? ` · ${f[0].motivo}` : ""}`,
      hecho: true,
      adjuntos: [],
      bitacora: [],
    },
  ];
}


/** Documentos que cuelgan de una OC además de la OC misma: pago por baucher, guía de transporte, recepciones, pago programado. */
function docsExtraOC(o: OrdenCompra): DocHistoria[] {
  const out: DocHistoria[] = [];
  if (o.voucherUrl && !o.bancarizacion) {
    out.push({
      clave: `vou-${o.id}`,
      etapa: "Pago",
      tipoDoc: "Pago (baucher)",
      codigo: o.numero,
      fecha: conAccion(o.historial, /pag|vouch|baucher/i)?.fecha ?? o.fecha,
      estado: "PAGADO",
      responsable: responsableDe(conAccion(o.historial, /pag|vouch|baucher/i)),
      detalle: `${o.voucherTipo ?? "Baucher"}${o.caja ? ` · ${o.caja}` : ""}`,
      monto: o.voucherMonto ?? o.total,
      hecho: true,
      adjuntos: adjuntoVoucher(o),
      bitacora: [],
    });
  }
  const t = o.transporte;
  if (t?.fueraArequipa) {
    out.push({
      clave: `tr-${o.id}`,
      etapa: "Ingreso a almacén (V°B°)",
      tipoDoc: "Guía de transporte",
      codigo: t.codigoGuia || o.numero,
      fecha: t.fechaEnvio,
      estado: t.codigoGuia ? "GUÍA REGISTRADA" : "SIN GUÍA",
      responsable: t.registradoPor,
      detalle: `${t.empresa ?? "Transportista"}${t.origen ? ` · desde ${t.origen}` : ""}${t.paquetes ? ` · ${t.paquetes} paquete(s)` : ""}${t.pesoKg ? ` · ${t.pesoKg} kg` : ""}${t.detalle ? ` · ${t.detalle}` : ""}`,
      monto: t.costo,
      hecho: !!t.codigoGuia,
      adjuntos: t.archivo ? [{ nombre: t.archivoNombre ?? "Guía de transporte", ref: /^(data:|sb:|https?:)/.test(t.archivo) ? t.archivo : `sb:tesoreria/${t.archivo}` }] : [],
      bitacora: [],
    });
  }
  (o.recepciones ?? []).forEach((r, i) =>
    out.push({
      clave: `rc-${o.id}-${i}`,
      etapa: "Ingreso a almacén (V°B°)",
      tipoDoc: "Recepción de almacén",
      codigo: o.numero,
      fecha: r.fecha,
      estado: "RECIBIDO",
      responsable: r.persona,
      detalle: `${r.sede}${r.lote ? ` · lote ${r.lote}` : ""} · ${r.items.map((x) => `${x.cantidad} ${x.unidad} ${x.nombre}`).join(" · ")}`,
      hecho: true,
      adjuntos: [],
      bitacora: [],
    }),
  );
  if (o.recepcionCerrada)
    out.push({
      clave: `rcc-${o.id}`,
      etapa: "Ingreso a almacén (V°B°)",
      tipoDoc: "Recepción cerrada con faltante",
      codigo: o.numero,
      fecha: o.recepcionCerrada.fecha,
      estado: "CERRADA",
      responsable: o.recepcionCerrada.persona,
      detalle: o.recepcionCerrada.motivo,
      hecho: true,
      critico: true,
      adjuntos: [],
      bitacora: [],
    });
  if (o.pagoProgramado && !o.bancarizacion && !o.voucherUrl)
    out.push({
      clave: `pp-${o.id}`,
      etapa: "Pago",
      tipoDoc: "Pago programado",
      codigo: o.numero,
      fecha: o.pagoProgramado.fecha,
      estado: "PROGRAMADO",
      responsable: o.pagoProgramado.persona,
      detalle: o.pagoProgramado.nota || "Programado por Finanzas",
      hecho: false,
      adjuntos: [],
      bitacora: [],
    });
  return out;
}

/** Línea completa de una OC: OC, pago, ingresos de kardex, y lo que cuelga de ella. */
function docsDeOC(o: OrdenCompra, facturas: Factura[], guias: { id: string; numero: string; fecha: string; estado: string; ocId: string; historial: EventoHistorial[] }[]): DocHistoria[] {
  const f = facturas.find((x) => x.ocId === o.id);
  const out: DocHistoria[] = [docOC(o)];
  const pago = docPago(o.id, o.numero, o.bancarizacion ?? f?.bancarizacion, o.total);
  if (pago) out.push(pago);
  out.push(...ingresosKardex(o.numero));
  out.push(...docsExtraOC(o));
  if (f) out.push(docFactura(f));
  guias
    .filter((g) => g.ocId === o.id)
    .forEach((g) =>
      out.push({
        clave: `gr-${g.id}`,
        etapa: "Ingreso a almacén (V°B°)",
        tipoDoc: "Guía de remisión",
        codigo: g.numero,
        fecha: g.fecha,
        estado: g.estado,
        responsable: quien(g.historial),
        detalle: o.numero,
        hecho: g.estado === "CONFORME",
        critico: g.estado === "OBSERVADA",
        adjuntos: [],
        bitacora: g.historial ?? [],
      }),
    );
  return out;
}

function docCotizacionProv(c: Cotizacion): DocHistoria {
  return {
    clave: `cot-${c.id}`,
    etapa: "Cotización",
    tipoDoc: "Cotización del proveedor",
    codigo: c.numero,
    fecha: c.fechaEmision,
    estado: c.estado,
    responsable: quien(c.historial),
    detalle: `${c.proveedor} (RUC ${c.ruc})${c.reqNumero ? ` · ${c.reqNumero}` : ""}`,
    monto: c.total,
    hecho: true,
    ver: { tipo: "COTI", id: c.id },
    pdf: pdfDe((m) => m.pdfCotizacion, c),
    adjuntos: (c.archivos ?? []).filter((a) => a.dataUrl).map((a) => ({ nombre: a.nombre, ref: a.dataUrl })),
    bitacora: c.historial ?? [],
  };
}

/** Cotización de Secocha (COT-SEC): sin NP todavía, o como primer paso de la NP en que se convirtió. */
function docCotSec(c: CotizacionVenta): DocHistoria {
  return {
    clave: `cts-${c.id}`,
    etapa: "Nota de pedido",
    tipoDoc: c.estado === "CONVERTIDA" ? "Cotización de Secocha (convertida)" : "Cotización de Secocha",
    codigo: c.numero,
    fecha: c.fecha,
    estado: c.estado,
    responsable: c.vendedor,
    detalle: `${c.cliente}${c.motivoAnulacion ? ` · anulada: ${c.motivoAnulacion}` : ""}`,
    monto: c.total,
    hecho: true,
    critico: c.estado === "ANULADA",
    adjuntos: [],
    bitacora: c.historial ?? [],
  };
}

/** Orden de mantenimiento de Secocha (OM-SEC): su cobro es una NP. */
function docMantenimiento(m: OrdenMantenimiento): DocHistoria {
  return {
    clave: `om-${m.id}`,
    etapa: "Nota de pedido",
    tipoDoc: `Orden de mantenimiento (${m.tipo.toLowerCase()})`,
    codigo: m.numero,
    fecha: m.fecha,
    estado: m.estado,
    responsable: m.creadoPor,
    detalle: `${m.cliente} · ${m.lugar === "TALLER" ? "Taller" : "Labor minera"} · ${m.ubicacion}`,
    hecho: true,
    critico: m.estado === "ANULADA",
    adjuntos: [],
    bitacora: m.historial ?? [],
  };
}

/** Constancia de no adeudo (Secocha): CNA-<documento>, emitida al completar el pago. */
function docCNA(cna: ConstanciaNoAdeudo, detalle: string): DocHistoria {
  return {
    clave: `cna-${cna.numero}`,
    etapa: "Cobro",
    tipoDoc: "Constancia de no adeudo",
    codigo: cna.numero,
    fecha: cna.fecha,
    estado: "EMITIDA",
    responsable: cna.usuario,
    detalle,
    hecho: true,
    adjuntos: [],
    bitacora: [],
  };
}

function cadenaSuelta(tipo: TipoProceso, id: string, titulo: string, partes: string, inicio: string, docs: DocHistoria[], codigos: string[], monto?: number): HistoriaProceso {
  // Lo que falta en la línea: etapas que ningún documento cubre todavía
  ETAPAS[tipo].forEach((e) => {
    if (!docs.some((d) => d.etapa === e)) docs.push(pendienteDoc(e, `Falta: ${e.toLowerCase()}`));
  });
  return cerrar({ id, tipo, titulo, partes, inicio, estado: "EN CURSO", monto, docs, codigos });
}

/**
 * Documentos que no entran en ninguna línea (cotización sin REQ, OC sin cotización, factura suelta, CPE, COT-SEC, OM-SEC):
 * cada uno arranca su propia línea, para que nada registrado quede fuera de la trazabilidad. Usa el código del documento inicial.
 */
function procesosSueltos(conocidos: Set<string>): HistoriaProceso[] {
  const out: HistoriaProceso[] = [];
  const nuevo = (codigo: string) => !!codigo && !conocidos.has(up(codigo));
  const marcar = (p: HistoriaProceso) => p.codigos.forEach((c) => conocidos.add(up(c)));

  const facturas = getFacturas();
  const guias = getGuias();

  // 1) Cotizaciones de proveedor sin REQ (o cuyo REQ ya no existe): con sus OC, facturas y guías
  getCotizaciones()
    .filter((c) => nuevo(c.numero))
    .forEach((c) => {
      const ocs = getOrdenes().filter((o) => o.cotizacionId === c.id && nuevo(o.numero));
      const fs = facturas.filter((f) => !f.esGastoTesoreria && !conocidos.has(up(f.numero)) && ocs.some((o) => o.id === f.ocId));
      const docs: DocHistoria[] = [docCotizacionProv(c), ...ocs.flatMap((o) => docsDeOC(o, fs, guias))];
      const codigos = [c.numero, ...ocs.map((o) => o.numero), ...fs.flatMap((f) => [f.numero, f.codigo ?? "", f.djNumero ?? ""]), ...guias.filter((g) => ocs.some((o) => o.id === g.ocId)).map((g) => g.numero)];
      const p = cadenaSuelta("COMPRA_SIN_REQ", c.numero, `Compra · ${c.numero}`, c.proveedor, c.fechaEmision, docs, codigos, c.total);
      marcar(p);
      out.push(p);
    });

  // 2) OC sueltas (sin cotización registrada, por ejemplo emitidas directo desde Logística)
  getOrdenes()
    .filter((o) => nuevo(o.numero))
    .forEach((o) => {
      const fs = facturas.filter((f) => !f.esGastoTesoreria && !conocidos.has(up(f.numero)) && f.ocId === o.id);
      const docs = docsDeOC(o, fs, guias);
      const codigos = [o.numero, o.cotizacionNumero ?? "", ...fs.flatMap((f) => [f.numero, f.codigo ?? ""])];
      const p = cadenaSuelta("COMPRA_SIN_REQ", o.numero, `Compra · ${o.numero}`, o.proveedor, o.fecha, docs, codigos, o.total);
      marcar(p);
      out.push(p);
    });

  // 3) Documentos sueltos: factura de compra, comprobante de venta, COT-SEC, OM-SEC
  const suelto = (id: string, titulo: string, partes: string, inicio: string, docs: DocHistoria[], codigos: string[], monto?: number) => {
    const p = cerrar({ id, tipo: "DOCUMENTO_SUELTO", titulo, partes, inicio, estado: "CERRADO", monto, docs, codigos });
    marcar(p);
    out.push(p);
  };

  facturas
    .filter((f) => !f.esGastoTesoreria && nuevo(f.numero) && !(f.codigo && conocidos.has(up(f.codigo))))
    .forEach((f) => {
      const docs: DocHistoria[] = [docFactura(f, "Comprobante")];
      const pago = docPago(f.id, f.numero, f.bancarizacion, f.total);
      if (pago) docs.push(pago);
      suelto(f.numero, `Factura · ${f.numero}`, f.proveedor, f.fecha, docs, [f.numero, f.codigo ?? "", f.djNumero ?? ""], f.total);
    });

  getComprobantes()
    .filter((c) => !c.npId && nuevo(c.numero))
    .forEach((c) => {
      const docs: DocHistoria[] = [docComprobante(c)];
      if (c.constanciaNoAdeudo) docs.push(docCNA(c.constanciaNoAdeudo, c.cliente));
      suelto(c.numero, `Comprobante · ${c.numero}`, c.cliente, c.fecha, docs, [c.numero], c.total);
    });

  getCotizacionesSec()
    .filter((c) => !c.npId && nuevo(c.numero))
    .forEach((c) => suelto(c.numero, `Cotización · ${c.numero}`, c.cliente, c.fecha, [docCotSec(c)], [c.numero], c.total));

  getMantenimientos()
    .filter((m) => !m.npId && nuevo(m.numero))
    .forEach((m) => suelto(m.numero, `Mantenimiento · ${m.numero}`, m.cliente, m.fecha, [docMantenimiento(m)], [m.numero]));

  return out;
}

// ------------------------------------------------------------------ COMPRA / SERVICIO desde un REQ
function historiaReq(r: Requerimiento): HistoriaProceso {
  const servicio = r.tipo === "SERVICIO";
  const tipo: TipoProceso = servicio ? "SERVICIO" : "COMPRA";
  const docs: DocHistoria[] = [];
  const codigos = [r.numero];
  docs.push({
    clave: `req-${r.id}`,
    etapa: "Requerimiento",
    tipoDoc: r.origen === "SUCURSAL" ? "Requerimiento de Secocha" : "Requerimiento de Almacén",
    codigo: r.numero,
    fecha: r.fecha,
    estado: r.estado,
    responsable: r.creadoPor ?? r.solicitante,
    detalle: `${r.sede} · ${r.motivo} · ${r.items.length} ítem(s)`,
    hecho: true,
    critico: r.estado === "OBSERVADO",
    ver: { tipo: "REQ", id: r.id },
    pdf: pdfDe((m) => m.pdfRequerimiento, r),
    adjuntos: [],
    bitacora: r.historial ?? [],
  });

  const cotis = getCotizaciones().filter((c) => c.reqId === r.id || up(c.reqNumero) === up(r.numero));
  cotis.forEach((c) => {
    codigos.push(c.numero);
    docs.push({
      clave: `cot-${c.id}`,
      etapa: "Cotización",
      tipoDoc: "Cotización del proveedor",
      codigo: c.numero,
      fecha: c.fechaEmision,
      estado: c.estado,
      responsable: quien(c.historial),
      detalle: `${c.proveedor} (RUC ${c.ruc})`,
      monto: c.total,
      hecho: true,
      ver: { tipo: "COTI", id: c.id },
      pdf: pdfDe((m) => m.pdfCotizacion, c),
      adjuntos: [],
      bitacora: c.historial ?? [],
    });
  });

  const ocs = getOrdenes().filter((o) => o.reqId === r.id || (!!o.reqNumero && up(o.reqNumero) === up(r.numero)));
  const facturas = getFacturas().filter((f) => f.reqId === r.id || ocs.some((o) => o.id === f.ocId));
  const guias = getGuias().filter((g) => ocs.some((o) => o.id === g.ocId));
  ocs.forEach((o) => {
    codigos.push(o.numero);
    docs.push(docOC(o));
    docs.push(...docsExtraOC(o));
    const f = facturas.find((x) => x.ocId === o.id);
    const pago = docPago(o.id, o.numero, o.bancarizacion ?? f?.bancarizacion, o.total);
    if (pago) docs.push(pago);
    const ing = ingresosKardex(o.numero);
    if (ing.length) docs.push(...ing);
    else if (o.vistoBueno)
      docs.push({
        clave: `vb-${o.id}`,
        etapa: "Ingreso a almacén (V°B°)",
        tipoDoc: "V°B° de ingreso",
        codigo: o.numero,
        fecha: o.vistoBueno.fecha,
        estado: "CONFORME",
        responsable: o.vistoBueno.recibidoPor,
        detalle: o.vistoBueno.observaciones || "Ingreso conforme",
        hecho: true,
        pdf: pdfDe(
          (m) => (x: OrdenCompra) =>
            m.pdfActaIngreso(
              x,
              f,
              guias.find((g) => g.ocId === x.id),
            ),
          o,
        ),
        adjuntos: [],
        bitacora: [],
      });
    else if (o.ingresadaAlmacen) {
      const e = conAccion(o.historial, /ingreso a almac/i);
      docs.push({
        clave: `vb-${o.id}`,
        etapa: "Ingreso a almacén (V°B°)",
        tipoDoc: "Ingreso a almacén",
        codigo: o.numero,
        fecha: e?.fecha,
        estado: "INGRESADO",
        responsable: responsableDe(e),
        detalle: e?.detalle ?? "Ingreso registrado",
        hecho: true,
        adjuntos: [],
        bitacora: [],
      });
    }
  });
  facturas.forEach((f) => {
    codigos.push(f.numero, f.codigo ?? "", f.djNumero ?? "");
    docs.push(docFactura(f));
  });
  guias.forEach((g) => {
    codigos.push(g.numero);
    docs.push({
      clave: `gr-${g.id}`,
      etapa: "Ingreso a almacén (V°B°)",
      tipoDoc: "Guía de remisión",
      codigo: g.numero,
      fecha: g.fecha,
      estado: g.estado,
      responsable: quien(g.historial),
      detalle: `${g.ocNumero} · ${g.facturaNumero}`,
      hecho: g.estado === "CONFORME",
      critico: g.estado === "OBSERVADA",
      ver: { tipo: "GUIA", id: g.id },
      adjuntos: g.archivoDataUrl ? [{ nombre: g.archivoNombre || "Guía", ref: g.archivoDataUrl }] : [],
      bitacora: g.historial ?? [],
    });
  });

  const oss = getOrdenesServicio().filter((o) => o.reqId === r.id || (!!o.reqNumero && up(o.reqNumero) === up(r.numero)));
  oss.forEach((o) => {
    codigos.push(o.numero);
    docs.push(docOS(o));
    if (o.estado === "APROBADA") {
      const e = conAccion(o.historial, /aprob/i);
      docs.push({
        clave: `osap-${o.id}`,
        etapa: "Aprobación Gerencia",
        tipoDoc: "Aprobación de la OS",
        codigo: o.numero,
        fecha: e?.fecha,
        estado: "APROBADA",
        responsable: o.aprobadoPor ?? responsableDe(e),
        detalle: e?.detalle ?? "Aprobada por Gerencia",
        hecho: true,
        adjuntos: [],
        bitacora: [],
      });
    }
    const f = getFacturas().find((x) => x.ocId === o.id || (!!o.gastoId && x.id === o.gastoId));
    if (f && !facturas.includes(f)) {
      codigos.push(f.numero, f.codigo ?? "");
      docs.push(docFactura(f, "Comprobante / pago"));
    }
  });

  // Etapas aún pendientes: se muestran en gris para ver qué falta
  ETAPAS[tipo].forEach((e) => {
    if (!docs.some((d) => d.etapa === e)) docs.push(pendienteDoc(e, servicio && e === "Orden de servicio" ? "Logística debe emitir la OS" : `Falta: ${e.toLowerCase()}`));
  });
  const anulado = oss.length > 0 && oss.every((o) => o.estado === "ANULADA");
  return cerrar({
    id: r.numero,
    tipo,
    titulo: `${servicio ? "Servicio" : "Compra"} · ${r.numero}`,
    partes: [r.sede, ...new Set([...ocs.map((o) => o.proveedor), ...oss.map((o) => o.proveedor)])].filter(Boolean).join(" · "),
    inicio: r.fecha,
    estado: anulado ? "ANULADO" : "EN CURSO",
    fin: r.estado === "FINALIZADO" ? ultimo(r.historial)?.fecha : undefined,
    monto: ocs.reduce((s, o) => s + o.total, 0) + oss.filter((o) => o.estado !== "ANULADA").reduce((s, o) => s + o.total, 0) || undefined,
    docs,
    codigos,
  });
}

// ------------------------------------------------------------------ VENTA desde una NP
function docComprobante(c: ComprobanteVenta): DocHistoria {
  return {
    clave: `cv-${c.id}`,
    etapa: "Comprobante",
    tipoDoc: c.tipo === "NOTA_CREDITO" ? "Nota de crédito" : c.tipo === "NOTA_DEBITO" ? "Nota de débito" : c.tipo === "BOLETA" ? "Boleta de venta" : "Factura de venta",
    codigo: c.numero || "(borrador)",
    fecha: c.fecha,
    estado: `${c.estado} · SUNAT ${c.estadoSunat ?? "-"}`,
    responsable: c.vendedor,
    detalle: `${c.cliente} · ${c.formaPago}${c.saldo > 0 ? ` · saldo ${soles(c.saldo)}` : ""}`,
    monto: c.total,
    hecho: c.estado === "EMITIDO",
    critico: c.estado === "ANULADO" || c.estadoSunat === "RECHAZADO",
    pdf: pdfDe((m) => m.pdfComprobanteVenta, c),
    imprimir: imprimirDe((m) => m.imprimirComprobanteVenta, c),
    adjuntos: [],
    bitacora: c.historial ?? [],
  };
}

function docsDespacho(od: OrdenDespacho): DocHistoria[] {
  const codigo = codigoDesdeNumero("OD", od.numero, od.fecha);
  const est = estadoOD(od);
  const out: DocHistoria[] = [
    {
      clave: `od-${od.id}`,
      etapa: "Orden de despacho",
      tipoDoc: "Orden de despacho",
      codigo,
      fecha: od.fecha,
      estado: est,
      responsable: od.creadoPor,
      detalle: `${od.cliente} · ${od.lugarEntrega || od.lugar || ""}${od.agenciaNombre ? ` · ${od.agenciaNombre}` : ""}`,
      hecho: true,
      critico: est === "ANULADO",
      pdf: pdfDe((m) => m.pdfOrdenDespacho, od),
      adjuntos: [],
      bitacora: od.historial ?? [],
    },
  ];
  od.despachos.forEach((m, i) =>
    out.push({
      clave: `odm-${od.id}-${i}`,
      etapa: "Entrega al cliente",
      tipoDoc: "Salida de almacén",
      codigo: m.guiaRemision || codigo,
      fecha: m.fecha,
      estado: "DESPACHADO",
      responsable: m.responsable,
      detalle: `${m.sede}${m.observacion ? ` · ${m.observacion}` : ""}`,
      hecho: true,
      adjuntos: m.foto ? [{ nombre: m.foto.nombre || "Foto del despacho", ref: m.foto.url }] : [],
      bitacora: [],
    }),
  );
  if (est === "PEDIDO_ENTREGADO" || est === "DEJADO_EN_AGENCIA") {
    const e = conAccion(od.historial, /entreg|agencia/i) ?? ultimo(od.historial);
    const adj: AdjuntoHistoria[] = [];
    if (od.firmaCliente?.url)
      adj.push({
        nombre: `Firma del cliente${od.recibidoPor ? ` (${od.recibidoPor})` : ""}`,
        ref: od.firmaCliente.url,
      });
    if (od.fotoGuia?.url)
      adj.push({
        nombre: `Guía de la agencia${od.guiaNro ? ` ${od.guiaNro}` : ""}`,
        ref: od.fotoGuia.url,
      });
    out.push({
      clave: `ent-${od.id}`,
      etapa: "Entrega al cliente",
      tipoDoc: est === "DEJADO_EN_AGENCIA" ? "Dejado en agencia" : "Entregado al cliente",
      codigo,
      fecha: e?.fecha ?? od.actualizado,
      estado: est,
      responsable: od.atendidoPor ?? responsableDe(e),
      detalle: est === "DEJADO_EN_AGENCIA" ? `${od.agenciaNombre ?? "Agencia"} · guía ${od.guiaNro || "-"}` : `Recibió ${od.recibidoPor || od.encargadoNombre || od.cliente}`,
      hecho: true,
      adjuntos: adj,
      bitacora: [],
    });
  } else if (est === "PEDIDO_ALISTADO") {
    const e = conAccion(od.historial, /alist/i);
    out.push({
      clave: `ali-${od.id}`,
      etapa: "Orden de despacho",
      tipoDoc: "Pedido alistado",
      codigo,
      fecha: e?.fecha,
      estado: est,
      responsable: od.atendidoPor ?? responsableDe(e),
      detalle: "Almacén alistó el pedido",
      hecho: true,
      adjuntos: [],
      bitacora: [],
    });
  }
  return out;
}

function historiaNP(np: NotaPedido): HistoriaProceso {
  const docs: DocHistoria[] = [];
  const codigos = [np.numero, np.origenId ?? ""];
  docs.push({
    clave: `np-${np.id}`,
    etapa: "Nota de pedido",
    tipoDoc: np.origen === "SECOCHA" ? `Nota de pedido (Secocha ${np.origenId ?? ""})` : "Nota de pedido",
    codigo: np.numero,
    fecha: np.fecha,
    estado: np.estado,
    responsable: np.vendedor,
    detalle: `${np.cliente} (${np.clienteDoc}) · ${np.condPagoNombre}${np.lugarObra ? ` · ${np.lugarObra}` : ""}`,
    monto: np.total,
    hecho: true,
    critico: np.estado === "ANULADA",
    pdf: pdfDe((m) => m.pdfNotaPedido, np),
    imprimir: imprimirDe((m) => m.imprimirNotaPedido, np),
    adjuntos: [],
    bitacora: np.historial ?? [],
  });
  if (np.estado === "APROBADA" || np.estado === "FACTURADA") {
    const e = conAccion(np.historial, /aprob/i);
    docs.push({
      clave: `npap-${np.id}`,
      etapa: "Aprobación",
      tipoDoc: "Aprobación de la NP",
      codigo: np.numero,
      fecha: e?.fecha ?? np.fecha,
      estado: "APROBADA",
      responsable: responsableDe(e),
      detalle: e?.detalle ?? "Nota de pedido aprobada",
      hecho: true,
      adjuntos: [],
      bitacora: [],
    });
  }
  const ods = getDespachos().filter((o) => o.npId === np.id || o.id === np.odId);
  const comps = getComprobantes().filter((c) => c.npId === np.id || ods.some((o) => o.comprobanteId && o.comprobanteId === c.id) || c.id === np.comprobanteId);
  const notas = getComprobantes().filter((c) => c.ref && comps.some((x) => x.id === c.ref!.id));
  [...comps, ...notas].forEach((c) => {
    codigos.push(c.numero);
    docs.push(docComprobante(c));
    if (c.constanciaNoAdeudo) {
      codigos.push(c.constanciaNoAdeudo.numero);
      docs.push(docCNA(c.constanciaNoAdeudo, `${c.numero} · ${np.cliente}`));
    }
  });
  if (np.constanciaNoAdeudo) {
    codigos.push(np.constanciaNoAdeudo.numero);
    docs.push(docCNA(np.constanciaNoAdeudo, `${np.numero} · ${np.cliente}`));
  }
  // Cotización de Secocha que se convirtió en esta NP, y orden de mantenimiento cuyo cobro es esta NP
  getCotizacionesSec()
    .filter((c) => c.npId === np.id)
    .forEach((c) => {
      codigos.push(c.numero);
      docs.push(docCotSec(c));
    });
  getMantenimientos()
    .filter((m) => m.npId === np.id)
    .forEach((m) => {
      codigos.push(m.numero);
      docs.push(docMantenimiento(m));
    });
  if (np.comprobanteExterno) {
    const ce = np.comprobanteExterno;
    codigos.push(ce.numero);
    docs.push({
      clave: `cex-${np.id}`,
      etapa: "Comprobante",
      tipoDoc: `${ce.tipo} (sistema externo)`,
      codigo: ce.numero,
      fecha: ce.fecha,
      estado: "EMITIDO",
      responsable: ce.registradoPor,
      detalle: "Comprobante emitido fuera del ERP",
      hecho: true,
      adjuntos: [],
      bitacora: [],
    });
  }
  cobrosVigentes(getCobros(), getComprobantes(), getNotasPedido())
    .filter((c) => c.npId === np.id || comps.some((x) => x.id === c.comprobanteId))
    .forEach((c) =>
      docs.push({
        clave: `cob-${c.id}`,
        etapa: "Cobro",
        tipoDoc: "Cobro",
        codigo: c.referencia ? `Op. ${c.referencia}` : c.comprobanteNumero || np.numero,
        fecha: c.fecha,
        estado: "COBRADO",
        responsable: c.usuario,
        detalle: `${c.medio} · ${c.cuenta}${c.observacion ? ` · ${c.observacion}` : ""}`,
        monto: c.monto,
        hecho: true,
        adjuntos: [],
        bitacora: [],
      }),
    );
  ods.forEach((o) => {
    codigos.push(o.numero, codigoDesdeNumero("OD", o.numero, o.fecha), o.guiaNro ?? "", o.trasladoCodigo ?? "");
    docs.push(...docsDespacho(o));
  });
  ETAPAS.VENTA.forEach((e) => {
    if (!docs.some((d) => d.etapa === e)) docs.push(pendienteDoc(e, `Falta: ${e.toLowerCase()}`));
  });
  return cerrar({
    id: np.numero,
    tipo: "VENTA",
    titulo: `Venta · ${np.numero}`,
    partes: np.cliente,
    inicio: np.fecha,
    estado: np.estado === "ANULADA" ? "ANULADO" : "EN CURSO",
    monto: np.total,
    docs,
    codigos,
  });
}

// ------------------------------------------------------------------ PRODUCCIÓN desde una OP
function historiaOP(op: OrdenProduccion, equipos: EquipoTerminado[]): HistoriaProceso {
  const docs: DocHistoria[] = [];
  const codigos = [op.id, op.codigo_chasis];
  docs.push({
    clave: `op-${op.id}`,
    etapa: "Orden de producción",
    tipoDoc: "Orden de producción",
    codigo: op.id,
    fecha: op.creado || op.fecha,
    estado: op.estado,
    responsable: op.creado_por,
    detalle: `${op.tipo_equipo} ${op.modelo} · chasis ${op.codigo_chasis || "-"} · motor ${op.marca_motor} ${op.serie_motor}`,
    hecho: true,
    critico: !!op.anulacion,
    adjuntos: [],
    bitacora: [],
  });
  consumosDeChasis(op.codigo_chasis, op.id).forEach((v) => {
    codigos.push(v.id);
    docs.push({
      clave: `vpi-${v.id}`,
      etapa: "Materiales",
      tipoDoc: "Vale de producción",
      codigo: v.id,
      fecha: v.fecha,
      estado: "ENTREGADO",
      responsable: v.usuario,
      detalle: `${v.cantidad} ${v.unidad} ${v.producto} · ${v.motivo} · autoriza ${v.autoriza}`,
      hecho: true,
      adjuntos: [],
      bitacora: [],
    });
  });
  if (op.qc)
    docs.push({
      clave: `qc-${op.id}`,
      etapa: "Control de calidad",
      tipoDoc: "V°B° de calidad (QC)",
      codigo: op.id,
      fecha: op.qc.aprobado || op.qc.fecha,
      estado: "APROBADO",
      responsable: op.qc.supervisor,
      detalle: `${op.qc.observaciones || "Sin observaciones"} · aprobó ${op.qc.aprobado_por}`,
      hecho: true,
      adjuntos: op.qc.firma?.url ? [{ nombre: "Firma del supervisor QC", ref: op.qc.firma.url }] : [],
      bitacora: [],
    });
  const e = equipos.find((x) => x.op_id === op.id || x.id === op.equipo_id);
  if (e) {
    codigos.push(e.id);
    const ing = getMovimientos().find((m) => m.tipo === "INGRESO" && (m.equipo_id === e.id || up(m.chasis) === up(e.codigo_chasis)));
    docs.push({
      clave: `eq-${e.id}`,
      etapa: "Ingreso a almacén",
      tipoDoc: "Equipo terminado",
      codigo: e.id,
      fecha: ing?.fecha ?? e.fecha_ingreso ?? e.fecha_fabricacion,
      estado: e.estado,
      responsable: e.creado_por,
      detalle: `${e.tipo_equipo} ${e.modelo} · ${e.sede}`,
      hecho: true,
      adjuntos: (e.fotos ?? []).map((f, i) => ({
        nombre: f.nombre || `Foto ${i + 1}`,
        ref: f.url,
      })),
      bitacora: [],
    });
    const od = getDespachos().find((o) => o.estado !== "ANULADO" && o.items.some((l) => equipoDeLinea(l, [e])));
    if (od) {
      const np = getNotasPedido().find((n) => n.id === od.npId);
      if (np) {
        codigos.push(np.numero);
        docs.push({
          clave: `np-${np.id}`,
          etapa: "Venta",
          tipoDoc: "Nota de pedido",
          codigo: np.numero,
          fecha: np.fecha,
          estado: np.estado,
          responsable: np.vendedor,
          detalle: np.cliente,
          monto: np.total,
          hecho: true,
          pdf: pdfDe((m) => m.pdfNotaPedido, np),
          imprimir: imprimirDe((m) => m.imprimirNotaPedido, np),
          adjuntos: [],
          bitacora: np.historial ?? [],
        });
      }
      codigos.push(od.numero, codigoDesdeNumero("OD", od.numero, od.fecha));
      const d = docsDespacho(od).map((x) => (x.etapa === "Orden de despacho" ? { ...x, etapa: "Venta" } : x));
      docs.push(...d);
    }
    if (e.estado === "VENDIDO" && !docs.some((d) => d.etapa === "Entrega al cliente"))
      docs.push({
        clave: `sal-${e.id}`,
        etapa: "Entrega al cliente",
        tipoDoc: "Salida del equipo",
        codigo: e.vendido_od ?? e.id,
        fecha: e.fecha_salida,
        estado: "VENDIDO",
        detalle: `Cliente ${e.cliente ?? "-"}`,
        hecho: true,
        adjuntos: [],
        bitacora: [],
      });
  }
  ETAPAS.PRODUCCION.forEach((x) => {
    if (!docs.some((d) => d.etapa === x)) docs.push(pendienteDoc(x, x === "Materiales" ? "Sin vales de producción registrados" : `Falta: ${x.toLowerCase()}`));
  });
  return cerrar({
    id: op.id,
    tipo: "PRODUCCION",
    titulo: `Producción · ${op.id}`,
    partes: `${op.tipo_equipo} ${op.modelo}`.trim(),
    inicio: op.fecha,
    estado: op.anulacion ? "ANULADO" : "EN CURSO",
    docs,
    codigos,
  });
}

// ------------------------------------------------------------------ GASTO de Tesorería
function historiaGasto(f: Factura): HistoriaProceso {
  const id = f.codigo || f.numero;
  const docs: DocHistoria[] = [{ ...docFactura(f, "Gasto registrado"), tipoDoc: "Gasto registrado" }];
  const codigos = [id, f.numero, f.djNumero ?? "", f.cotizacionProveedor ?? ""];
  if (f.comprobanteGasto && f.comprobanteGasto !== "SIN_COMPROBANTE")
    docs.push({
      ...docFactura(f, "Sustento"),
      clave: `sus-${f.id}`,
      tipoDoc: `Comprobante ${f.comprobanteGasto}`,
    });
  if (f.djNumero)
    docs.push({
      ...docFactura(f, "Sustento"),
      clave: `dj-${f.id}`,
      tipoDoc: "Declaración jurada",
      codigo: f.djNumero,
      estado: f.djEstado ?? "PENDIENTE",
    });
  getOrdenes()
    .filter((o) => o.gastoId === f.id || (!!f.ocId && o.id === f.ocId))
    .forEach((o) => {
      codigos.push(o.numero);
      docs.push(docOC(o, "OC / OS"));
      docs.push(...docsExtraOC(o));
    });
  getOrdenesServicio()
    .filter((o) => o.gastoId === f.id)
    .forEach((o) => {
      codigos.push(o.numero);
      docs.push(docOS(o, "OC / OS"));
    });
  const pago = docPago(f.id, id, f.bancarizacion, f.netoPagar ?? f.total);
  if (pago) docs.push(pago);
  else if (f.estadoPago === "PAGADA")
    docs.push({
      clave: `pg-${f.id}`,
      etapa: "Pago",
      tipoDoc: "Pago",
      codigo: id,
      estado: "PAGADA",
      detalle: f.caja ?? "Pagado",
      hecho: true,
      adjuntos: [],
      bitacora: [],
    });
  ETAPAS.GASTO.forEach((e) => {
    if (!docs.some((d) => d.etapa === e)) docs.push(pendienteDoc(e, e === "OC / OS" ? "Sin OC ni OS (opcional en gastos)" : `Falta: ${e.toLowerCase()}`));
  });
  return cerrar({
    id,
    tipo: "GASTO",
    titulo: `Gasto · ${id}`,
    partes: f.proveedor,
    inicio: f.fecha,
    estado: "EN CURSO",
    monto: f.total,
    docs,
    codigos,
  });
}

// ------------------------------------------------------------------ COMPRA con ingreso a stock
function historiaCompra(c: Compra): HistoriaProceso {
  const id = c.numero;
  const docs: DocHistoria[] = [
    {
      clave: `cd-${c.id}`,
      etapa: "Compra registrada",
      tipoDoc: `Compra con ingreso a stock (${c.tipoComprobante})`,
      codigo: c.numero,
      fecha: c.fecha,
      estado: c.pago?.estado ?? "REGISTRADA",
      responsable: c.creadoPor ?? quien(c.historial),
      detalle: `${c.proveedor} (RUC ${c.ruc}) · ${c.sede} · ${c.items.length} ítem(s)${c.djNumero ? ` · ${c.djNumero}` : ""}`,
      monto: c.total,
      hecho: true,
      adjuntos: [],
      bitacora: c.historial ?? [],
    },
  ];
  const codigos = [c.numero, c.djNumero ?? ""];
  const oc = getOrdenes().find((o) => o.compraId === c.id || o.id === c.ordenCompraId);
  const os = getOrdenesServicio().find((o) => o.compraId === c.id || o.id === c.ordenServicioId);
  if (oc) {
    codigos.push(oc.numero);
    docs.push(docOC(oc, "OC / OS"));
    docs.push(...docsExtraOC(oc));
    docs.push(
      ...ingresosKardex(oc.numero).map((d) => ({
        ...d,
        etapa: "Ingreso a almacén",
      })),
    );
  }
  if (os) {
    codigos.push(os.numero);
    docs.push(docOS(os, "OC / OS"));
  }
  if (!docs.some((d) => d.etapa === "Ingreso a almacén")) {
    const k = getKardex().find((x) => x.tipo_movimiento === "INGRESO" && up(x.documento).includes(up(c.numero)));
    if (k)
      docs.push({
        clave: `ingc-${c.id}`,
        etapa: "Ingreso a almacén",
        tipoDoc: "Ingreso a almacén (kardex)",
        codigo: k.documento,
        fecha: k.fecha,
        estado: "INGRESADO",
        responsable: k.usuario,
        detalle: c.sede,
        hecho: true,
        adjuntos: [],
        bitacora: [],
      });
  }
  const pago = docPago(c.id, c.numero, c.pago?.bancarizacion, c.total);
  if (pago) docs.push(pago);
  ETAPAS.COMPRA_STOCK.forEach((e) => {
    if (!docs.some((d) => d.etapa === e)) docs.push(pendienteDoc(e, `Falta: ${e.toLowerCase()}`));
  });
  return cerrar({
    id,
    tipo: "COMPRA_STOCK",
    titulo: `Compra · ${c.numero}`,
    partes: c.proveedor,
    inicio: c.fecha,
    estado: "EN CURSO",
    monto: c.total,
    docs,
    codigos,
  });
}

// ------------------------------------------------------------------ API
/** Todos los procesos que el usuario puede ver (lo que su rol ya puede leer de cada módulo). */
export function listarProcesos(): HistoriaProceso[] {
  const reqs = new Map<string, Requerimiento>();
  [...getPendientes(), ...getProcesados()].forEach((r) => reqs.set(r.id, r));
  const equipos = getEquipos();
  const base: HistoriaProceso[] = [
    ...[...reqs.values()].map(historiaReq),
    ...getNotasPedido().map(historiaNP),
    ...getOrdenesProduccion().map((op) => historiaOP(op, equipos)),
    ...getFacturas()
      .filter((f) => f.esGastoTesoreria && !f.reqId)
      .map(historiaGasto),
    ...getCompras().map(historiaCompra),
  ];
  // Todo lo que no cayó en una línea arranca la suya (ningún documento queda fuera)
  const conocidos = new Set(base.flatMap((p) => p.codigos.map(up)));
  const out = [...base, ...procesosSueltos(conocidos)];
  return out.sort((a, b) => (b.inicio ?? "").localeCompare(a.inicio ?? ""));
}

/** Proceso que contiene un código (REQ, OC, factura, NP, OD, OP, GST…), exacto primero. */
export function buscarProceso(codigo: string, procesos: HistoriaProceso[] = listarProcesos()): HistoriaProceso | undefined {
  const c = up(codigo);
  if (!c) return undefined;
  return procesos.find((p) => up(p.id) === c) ?? procesos.find((p) => p.codigos.includes(c)) ?? procesos.find((p) => p.codigos.some((x) => x.includes(c)));
}

/** ¿El "Código en otro módulo" de un documento de Gestión Documentaria apunta a este proceso? */
export function referenciaDeProceso(referencia: string | null | undefined, p: HistoriaProceso): boolean {
  const partes = up(referencia)
    .split(/[\s,;/|]+/)
    .filter((x) => x.length >= 3);
  return partes.some((x) => p.codigos.includes(x));
}

export const duracionDias = (p: HistoriaProceso): number => {
  const a = new Date((p.inicio ?? "").slice(0, 10) + "T00:00:00").getTime();
  const b = p.fin ? new Date(p.fin.slice(0, 10) + "T00:00:00").getTime() : Date.now();
  return Number.isFinite(a) && Number.isFinite(b) ? Math.max(0, Math.round((b - a) / 86_400_000)) : 0;
};

const horaLima = (iso: string) => new Date(iso).toLocaleTimeString("es-PE", { hour: "2-digit", minute: "2-digit", timeZone: "America/Lima" });
const diaLima = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Lima" });
const esInstante = (f?: string) => !!f && f.length > 10 && !Number.isNaN(new Date(f).getTime());

/**
 * Fecha y hora en que se hizo el documento. Si el documento guarda solo el día, la hora sale del
 * primer evento de su bitácora ese mismo día (Lima). Sin evento con hora, se muestra "hora no registrada".
 */
export const fechaHoraDoc = (d: Pick<DocHistoria, "fecha" | "bitacora">): string => {
  if (!d.fecha) return "—";
  if (esInstante(d.fecha)) return fechaHistoria(d.fecha);
  const dia = d.fecha.slice(0, 10);
  const primero = d.bitacora
    .map((e) => e.fecha)
    .filter((f) => esInstante(f) && diaLima(f) === dia)
    .sort()[0];
  return primero ? `${fechaPE(dia)} ${horaLima(primero)}` : `${fechaPE(dia)} · hora no registrada`;
};

export const fechaHistoria = (f?: string): string => {
  if (!f) return "—";
  if (f.length <= 10) return fechaPE(f);
  const d = new Date(f);
  return Number.isNaN(d.getTime())
    ? fechaPE(f)
    : d.toLocaleString("es-PE", {
        timeZone: "America/Lima",
        dateStyle: "short",
        timeStyle: "short",
      });
};
