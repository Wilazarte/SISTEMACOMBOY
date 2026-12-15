"use client";

import { ListaDocs, type FilaDoc } from "@/components/ui/ListaDocs";
import { ProductoInput, UnidadProducto } from "@/components/productos/ProductoInput";
import { SelectorCaja } from "@/components/SelectorCaja";
import { EtiquetasCategorias, FiltroCategoria, categoriasDeItems, contarCategoriasDocs, docPasaCategoria } from "@/components/productos/Categorias";
import { useCatalogo } from "@/lib/productos";
import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import {
  AlertTriangle,
  ClipboardList,
  ListChecks,
  Download,
  Check,
  Eye,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  History,
  MessageSquareWarning,
  PackagePlus,
  Pencil,
  Plus,
  Receipt,
  ShoppingBag,
  Trash2,
  Truck,
  Upload,
  X,
  Users,
  Wrench,
  MessageCircle,
} from "lucide-react";
import { Badge, Button, Card, CardHeader, Empty, Field, Input, Modal, Select, Table, Tabs, Td, Textarea, cn, ejecutar, ejecutarAsync, toast } from "@/components/ui";
import { abrirDoc } from "@/components/doc-viewer";
import { EstadoRuc } from "@/components/EstadoRuc";
import { avisoDniDuplicado, nombreDesdeDni } from "@/lib/dni";
import { CLAVE_TC, FormGasto, tcGuardado } from "@/components/compras/FormGasto";
import { EscanearGasto, type ResultadoEscaneo } from "@/components/compras/EscanearGasto";
import { rucSunat } from "@/lib/ruc";
import { numeroCotizacion, parecidoNombre } from "@/lib/parseFactura";
import { FormBancarizacion, bancarizacionVacia } from "@/components/compras/FormBancarizacion";
import { requiereOperacion } from "@/lib/operacion";
import { OPCIONES_COMPROBANTE, PROVEEDOR_VARIOS_ID, numeroAutomatico, placeholderComprobante, proveedorVarios } from "@/lib/comprobantes";
import { SelectorOrden } from "@/components/compras/SelectorOrden";
import { useDJsAutomaticas } from "@/components/compras/useDJsAutomaticas";
import { PagoCompraForm, pagoCompraDe, pagoCompraVacio, type FormPagoCompra } from "@/components/compras/PagoCompra";
import { CAJA_POR_DEFECTO } from "@/lib/cajas";
import {
  IGV,
  desglosarIgv,
  totalesLineas,
  COMPROBANTES_GASTO,
  docCompra,
  bancarizarOC,
  requiereBancarizacion,
  TOPE_BANCARIZACION,
  KEYS,
  esContratista,
  esDeclaracionJurada,
  djDeCompra,
  djsDeCompras,
  numeroDJ,
  MAX_ARCHIVO,
  TOPE_DJ,
  abrirArchivo,
  permisoEditarGasto,
  aceptarMultiple,
  aceptarRequerimiento,
  crearCotizacion,
  crearDeclaracionJurada,
  crearFactura,
  crearGuia,
  crearProveedor,
  emitirOrdenCompra,
  fechaPE,
  hoy,
  marcarPago,
  motivoNoEditableOC,
  editarOrdenCompra,
  type EdicionOC,
  observarRequerimiento,
  parseFechaPE,
  puede,
  r2,
  TC_MIN,
  TC_MAX,
  subirBaucher,
  rechazarMultiple,
  rechazarRequerimiento,
  registrarCompra,
  editarCompra,
  eliminarCompra,
  permisoEditarCompra,
  rucValido,
  soles,
  totalesCompra,
  uid,
  useRol,
  useStore,
  sumarDias,
  montoDocumento,
} from "@/lib/storage";
import { ALMACENES, ALMACEN_DEFECTO, SEDES, UNIDADES } from "@/lib/empresa";
import { pdfCotizacion, pdfFactura, pdfOrdenCompra, pdfRequerimiento } from "@/lib/pdf";
import { asientoOrdenCompra, reasentarOrdenCompra } from "@/lib/contable";
import { esSoporte, getSesion, puedeVer } from "@/lib/auth";
import { perfilPlanta } from "@/lib/permisosPlanta";
import { rolesDe } from "@/lib/permisos";
import { usePuedeEn } from "@/components/compras/usePuedeEn";
import { useBloqueoSerie } from "@/lib/bloqueos";
import PlanillaInterna from "@/components/tesoreria/PlanillaTab";
import { DeclaracionesJuradas } from "@/components/tesoreria/DeclaracionesJuradas";
import { pdfDeclaracionJurada } from "@/lib/pdf";
import { EditarReq, permisoEditarReq } from "@/components/compras/EditarReq";
import QuickActions, { QA_IDS } from "@/components/tesoreria/QuickActions";
import { BotonNuevo } from "@/components/ui/BotonFiltros";
import { useTogglePanel } from "@/hooks/useTogglePanel";
import { EditarGasto } from "@/components/compras/EditarGasto";
import { FormOrdenServicio, filasOrdenesServicio } from "@/components/compras/OrdenesServicio";
import { ListasProveedor } from "@/components/compras/ListasProveedor";
import { SugerenciaProveedorReq } from "@/components/compras/AnalisisPrecios";
import { SolicitarCotizacionReq, SolicitudesEnviadas } from "@/components/compras/SolicitarCotizacionReq";
import { sincronizarListas, type ListaProveedor } from "@/lib/listasProveedor";
import type { Trabajador } from "@/lib/types";
import type { ArchivoGasto, Bancarizacion, Compra, Cotizacion, Factura, FormaPago, Guia, ItemCompra, ItemPrecio, OrdenCompra, OrdenServicio, Proveedor, Requerimiento, Rol, OrdenAGenerar, StockItem, TipoComprobanteCompra } from "@/lib/types";

type Tab = "nuevos" | "listas" | "registrar" | "antecedentes" | "cotizaciones" | "ordenes" | "facturas" | "guias" | "planilla" | "declaraciones";

const FORMAS_PAGO: FormaPago[] = ["CONTADO", "CREDITO 15 DIAS", "CREDITO 30 DIAS", "CREDITO 60 DIAS", "ADELANTO 50%"];
const DIAS_CREDITO: Record<FormaPago, number> = {
  CONTADO: 0,
  "CREDITO 15 DIAS": 15,
  "CREDITO 30 DIAS": 30,
  "CREDITO 60 DIAS": 60,
  "ADELANTO 50%": 0,
};

/** Días de crédito de la forma de pago; formas antiguas o escritas a mano ("Crédito 45 días") se leen del texto. */
const diasCredito = (forma?: string): number => {
  if (forma && forma in DIAS_CREDITO) return DIAS_CREDITO[forma as FormaPago];
  const n = /(\d+)\s*D[IÍ]AS?/i.exec(forma ?? "")?.[1];
  return n ? Number(n) : 0;
};

/** X / Cancelar arriba a la derecha de un formulario que se abrió con las acciones rápidas. */
function CerrarForm({ onClick }: { onClick: () => void }) {
  return (
    <Button size="sm" variant="ghost" onClick={onClick} title="Cerrar formulario">
      <X size={15} /> Cancelar
    </Button>
  );
}

// =====================================================================
/** Botones de acción de la tarjeta REQ por revisar (tema azul): pill compacta con glow. */
const BTN_REQ =
  "inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-xs font-medium text-white transition duration-150 hover:scale-105 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:scale-100";

/** Última pestaña abierta de Tesorería / Compras (por navegador). */
const CLAVE_TAB = "tesoreria-tab-activa";

/** Emitir OC (Williams 2026-12-07): cualquier usuario con acceso a Logística puede generarla, además de quien ya tiene oc.crear. */
function puedeOC(puedeEn: (permiso: string) => boolean): boolean {
  const s = getSesion();
  return puedeEn("oc.crear") || (!!s && !s.soloLectura && rolesDe(s).includes("logistica"));
}

export default function ComprasPage() {
  const [rol] = useRol();
  const puedeEn = usePuedeEn(rol);
  const pendientes = useStore<Requerimiento[]>(KEYS.REQS_PENDIENTES, []);
  const procesados = useStore<Requerimiento[]>(KEYS.REQS_PROCESADOS, []);
  const cotizaciones = useStore<Cotizacion[]>(KEYS.COTIZACIONES, []);
  const ordenes = useStore<OrdenCompra[]>(KEYS.ORDENES, []);
  const ordenesServicio = useStore<OrdenServicio[]>(KEYS.ORDENES_SERVICIO, []);
  const facturas = useStore<Factura[]>(KEYS.FACTURAS, []);
  const guias = useStore<Guia[]>(KEYS.GUIAS, []);
  const proveedores = useStore<Proveedor[]>(KEYS.PROVEEDORES, []);
  const compras = useStore<Compra[]>(KEYS.COMPRAS, []);
  const stock = useStore<StockItem[]>(KEYS.STOCK, []);

  // Planilla vive aquí (antes /dashboard/planilla): quien solo tiene Planilla ve solo esa pestaña
  const sesion = getSesion();
  const veCompras = puedeVer(sesion, "/dashboard/compras");
  const vePlanilla = puedeVer(sesion, "/dashboard/planilla");
  const [tab, setTab] = useState<Tab>(!veCompras ? "planilla" : puede(rol, "compra.crear") ? "registrar" : "antecedentes");
  // Contador de la pestaña Planilla (solo se descarga si el usuario ve planilla)
  const trabajadores = useStore<Trabajador[]>(KEYS.TRABAJADORES, [], vePlanilla);
  const activos = trabajadores.filter((t) => t.activo && !esContratista(t)).length;
  const tabsPermitidas: Tab[] = [...(veCompras ? (["nuevos", "listas", "registrar", "antecedentes", "cotizaciones", "ordenes", "facturas", "declaraciones"] as Tab[]) : []), ...(vePlanilla ? (["planilla"] as Tab[]) : [])];
  // Al volver a Tesorería abre la última pestaña usada (salvo que la URL pida otra con ?tab=)
  useEffect(() => {
    try {
      const guardada = window.localStorage.getItem(CLAVE_TAB) as Tab | null;
      // Planilla tiene su propio botón en el dock: "Tesorería / Compras" nunca reabre en Planilla
      if (!new URLSearchParams(window.location.search).get("tab") && guardada && guardada !== "planilla" && tabsPermitidas.includes(guardada)) setTab(guardada);
    } catch {
      /* almacenamiento bloqueado */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    try {
      if (tab !== "planilla") window.localStorage.setItem(CLAVE_TAB, tab);
    } catch {
      /* almacenamiento bloqueado */
    }
  }, [tab]);
  const [pre, setPre] = useState<{ req?: string; coti?: string; oc?: string; fac?: string; gasto?: string }>({});

  // Listas por proveedor (Williams 2026-11-26): con Tesorería abierta, los REQ nuevos se juntan solos por proveedor
  const listasProv = useStore<ListaProveedor[]>(KEYS.LISTAS_PROVEEDOR, [], veCompras);
  const revisaReq = veCompras && puedeEn("req.revisar");
  useEffect(() => {
    if (!revisaReq) return;
    const t = window.setTimeout(() => {
      try {
        sincronizarListas();
      } catch {
        /* datos aún cargando: se reintenta con el siguiente cambio */
      }
    }, 800);
    return () => window.clearTimeout(t);
  }, [revisaReq, pendientes, procesados, proveedores, listasProv]);
  const listasPorAtender = listasProv.filter((l) => l.estado === "ABIERTA" || l.estado === "ACEPTADA").length;

  const ir = (t: Tab, p: typeof pre = {}) => {
    setPre(p);
    setTab(t);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  // Acciones rápidas: solo saltan a pestañas que este usuario ve
  const irTab = (t: string) => tabsPermitidas.includes(t as Tab) && ir(t as Tab);

  const cotizables = procesados.filter((r) => r.estado === "ACEPTADO" || r.estado === "COTIZADO");
  // Cotización sin REQ (Williams 2026-12-07): reqId vacío en ambas; no debe ocultar a todas las demás
  const cotisSinOC = cotizaciones.filter((c) => c.estado === "REGISTRADA" && !ordenes.some((o) => o.cotizacionId === c.id || (!!c.reqId && o.reqId === c.reqId)));
  // Flujo: OC EMITIDA -> BANCARIZADA -> FACTURA (la OC que no requiere bancarización puede facturarse EMITIDA)
  const ocsSinFactura = ordenes.filter((o) => o.estado === "EMITIDA" || o.estado === "BANCARIZADA");
  // Los gastos de Tesorería no llevan guía ni V°B° (no ingresan a almacén)
  const facturasSinGuia = facturas.filter((f) => f.tipo === "FACTURA" && !f.esGastoTesoreria && (!guias.some((g) => g.facturaId === f.id) || guias.some((g) => g.facturaId === f.id && g.estado === "OBSERVADA")));

  const enPlanilla = tab === "planilla";

  return (
    // Requerimientos por revisar: sección de la barra derecha de notificaciones (layout)
    <div className="w-full space-y-6">
      {/* Planilla (botón propio del dock) muestra solo su título, isla y contenido */}
      {/* El nombre del módulo ya está en la barra superior (Williams 2026-11-16): el título queda solo para lectores de pantalla */}
      {!enPlanilla && <h1 className="sr-only">Tesorería / Compras</h1>}
      {!enPlanilla && !puedeEn("req.revisar") && (
        <div className="flex justify-end">
          <span className="rounded-lg bg-slate-200 px-3 py-1.5 text-xs font-semibold text-plomo-600">Modo lectura para su rol</span>
        </div>
      )}

      {/* Isla de Tesorería sin Planilla: Planilla abre desde su botón del dock y dibuja su propia isla */}
      <Tabs<Tab>
        value={tab}
        onChange={(t) => ir(t)}
        fueraDeIsla={["planilla"]}
        tabs={[
          // Isla: Registrar gasto · Cotizaciones · Órdenes compra · Facturas · Declaraciones · Antecedentes
          ...(veCompras
            ? [
                { id: "nuevos" as const, label: "NUEVOS REQ", icon: <ClipboardList size={16} />, count: pendientes.length },
                { id: "listas" as const, label: "Listas por proveedor", icon: <ListChecks size={16} />, count: listasPorAtender },
                { id: "registrar" as const, label: "Registrar gasto", icon: <PackagePlus size={16} /> },
                { id: "cotizaciones" as const, label: "Cotizaciones", icon: <FileSpreadsheet size={16} />, count: cotizables.filter((r) => r.estado === "ACEPTADO").length },
                { id: "ordenes" as const, label: "Órdenes OC / OS", icon: <ShoppingBag size={16} />, count: cotisSinOC.length },
                { id: "facturas" as const, label: "Facturas", icon: <Receipt size={16} />, count: ocsSinFactura.length },
                // Guías de remisión: ya no son parte del flujo (pestaña oculta; las guías cargadas siguen guardadas)
              ]
            : []),
          ...(vePlanilla ? [{ id: "planilla" as const, label: "Planilla", icon: <Users size={16} />, count: activos }] : []),
          ...(veCompras
            ? [
                { id: "declaraciones" as const, label: "Declaraciones", icon: <FileText size={16} />, count: facturas.filter(esDeclaracionJurada).length + djsDeCompras(compras).length },
                { id: "antecedentes" as const, label: "Antecedentes", icon: <History size={16} /> },
              ]
            : []),
        ]}
      />

      {tab === "nuevos" && veCompras && (
        <NuevosReq
          pendientes={pendientes}
          porCotizar={procesados.filter((r) => r.estado === "ACEPTADO" && !cotizaciones.some((c) => c.reqId === r.id))}
          rol={rol}
          onCotizar={(id) => ir("cotizaciones", { req: id })}
        />
      )}
      {tab === "listas" && veCompras && <ListasProveedor rol={rol} onIrCotizaciones={() => ir("cotizaciones")} />}
      {tab === "registrar" && <RegistrarCompra rol={rol} proveedores={proveedores} compras={compras} gastos={facturas.filter((f) => f.esGastoTesoreria)} stock={stock} onGenerarOS={(id) => ir("ordenes", { gasto: id })} />}
      {tab === "antecedentes" && <Antecedentes reqs={procesados} ordenes={ordenes} rol={rol} onCotizar={(id) => ir("cotizaciones", { req: id })} onIr={irTab} />}
      {tab === "cotizaciones" && (
        <Cotizaciones key={pre.req ?? "c"} rol={rol} reqs={cotizables} cotizaciones={cotizaciones} preReq={pre.req} onOC={(id) => ir("ordenes", { coti: id })} onIr={irTab} />
      )}
      {tab === "ordenes" && (
        <Ordenes
          key={pre.coti ?? pre.gasto ?? "o"}
          rol={rol}
          cotis={cotisSinOC}
          todasCotis={cotizaciones}
          ordenes={ordenes}
          reqs={procesados}
          preCoti={pre.coti}
          onFacturar={(id) => ir("facturas", { oc: id })}
          onIr={irTab}
          onVerCoti={(reqId) => ir("cotizaciones", { req: reqId })}
          servicio={{ ordenes: ordenesServicio, reqs: [...pendientes, ...procesados], gastos: facturas.filter((f) => f.esGastoTesoreria), proveedores, preGasto: pre.gasto }}
        />
      )}
      {tab === "facturas" && <Facturas key={pre.oc ?? "f"} rol={rol} ocs={ocsSinFactura} ordenes={ordenes} facturas={facturas} preOc={pre.oc} onIr={irTab} />}
      {tab === "declaraciones" && veCompras && <DeclaracionesJuradas facturas={facturas} compras={compras} rol={rol} />}
      {tab === "planilla" && vePlanilla && (
        <div>
          <PlanillaInterna />
        </div>
      )}
      {tab === "guias" && <Guias key={pre.fac ?? "g"} rol={rol} facturas={facturasSinGuia} guias={guias} preFac={pre.fac} />}
    </div>
  );
}

// =====================================================================
// NUEVOS REQ (Tesorería): requerimientos de Almacén por revisar
// Ver · Descargar · Editar · Aceptar (→ Ingresar cotización) · Observar · Rechazar
// Antes vivían en la barra derecha de notificaciones, que el ERP v3.0 ya no dibuja.
// =====================================================================
function NuevosReq({
  pendientes: todosPendientes,
  porCotizar,
  rol,
  onCotizar,
}: {
  pendientes: Requerimiento[];
  /** REQ aceptados que aún no tienen cotización: siguiente paso del flujo. */
  porCotizar: Requerimiento[];
  rol: Rol;
  onCotizar: (reqId: string) => void;
}) {
  const puedeEn = usePuedeEn(rol);
  // Cada REQ una sola vez (por número), aunque llegue repetido de la caché
  const pendientes = todosPendientes.filter((r, i, arr) => i === arr.findIndex((x) => x.id === r.id || (!!x.numero && x.numero === r.numero)));
  const [rechazo, setRechazo] = useState<Requerimiento | null>(null);
  const [obs, setObs] = useState<Requerimiento | null>(null);
  const [motivo, setMotivo] = useState("");
  // Aprobación en lote: ids marcados (se limpian los que ya no están pendientes)
  const [marcados, setMarcados] = useState<Set<string>>(new Set());
  const [rechazoLote, setRechazoLote] = useState(false);
  const [editReq, setEditReq] = useState<Requerimiento | null>(null);
  const [solicitar, setSolicitar] = useState<string | null>(null);
  const sesion = getSesion();
  const habilitado = puedeEn("req.revisar");
  const elegidos = pendientes.filter((r) => marcados.has(r.id)).map((r) => r.id);
  const todos = pendientes.length > 0 && elegidos.length === pendientes.length;
  const marcar = (id: string) =>
    setMarcados((m) => {
      const n = new Set(m);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const plural = (n: number, txt: string) => `${n} requerimiento${n === 1 ? "" : "s"} ${txt}${n === 1 ? "" : "s"}`;
  const aceptarLote = () => {
    if (ejecutar(() => void aceptarMultiple(elegidos, rol), plural(elegidos.length, "aceptado"))) setMarcados(new Set());
  };

  const puedeCotizar = puedeEn("coti.crear");
  const aceptar = (r: Requerimiento) => {
    if (ejecutar(() => aceptarRequerimiento(r.id, rol), `${r.numero} ACEPTADO`) && puedeCotizar) onCotizar(r.id);
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader
          title={`NUEVOS REQ · por revisar (${pendientes.length})`}
          subtitle="Requerimientos de Almacén uno por uno. También llegan juntos por proveedor en la pestaña Listas por proveedor. Al aceptar se abre Ingresar cotización con el REQ elegido."
          action={
          habilitado && pendientes.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex cursor-pointer items-center gap-1.5 rounded-md border border-white/10 bg-white/10 px-2 py-1 text-xs font-medium text-white">
                <input
                  type="checkbox"
                  className="h-3.5 w-3.5 accent-[#2a7bff]"
                  checked={todos}
                  onChange={() => setMarcados(todos ? new Set() : new Set(pendientes.map((r) => r.id)))}
                />
                Seleccionar todos ({pendientes.length})
              </label>
              <button className={`${BTN_REQ} h-7 border-[#2a7bff] grad-azul px-2`} disabled={elegidos.length === 0} onClick={aceptarLote}>
                <Check size={13} /> Aceptar{elegidos.length ? ` (${elegidos.length})` : ""}
              </button>
              <button className={`${BTN_REQ} h-7 border-[#ff1a1a] bg-[#ff1a1a] px-2 font-bold`} disabled={elegidos.length === 0} onClick={() => setRechazoLote(true)}>
                <X size={13} /> Rechazar{elegidos.length ? ` (${elegidos.length})` : ""}
              </button>
            </div>
          )
        }
        />
        <div className="p-4">
        {pendientes.length === 0 ? (
          <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-300">
            <Check size={16} /> No hay requerimientos pendientes de revisión.
          </div>
        ) : (
        <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
        {pendientes.map((r) => (
          <div key={r.id} className={cn("flex flex-col rounded-lg border bg-[#212a3a] p-3", marcados.has(r.id) ? "border-[#2a7bff]" : "border-amber-500/30")}>
            <div className="flex items-start justify-between">
              <div className="flex items-start gap-2.5">
                {habilitado && (
                  <input
                    type="checkbox"
                    className="mt-1 h-4 w-4 shrink-0 cursor-pointer accent-[#2a7bff]"
                    checked={marcados.has(r.id)}
                    onChange={() => marcar(r.id)}
                    aria-label={`Seleccionar ${r.numero}`}
                  />
                )}
                <div>
                <p className="font-bold text-fg">{r.numero}</p>
                <p className="text-xs text-plomo-600">
                  {fechaPE(r.fecha)} · {r.sede}
                </p>
                {r.editadoPor && r.editadoEn && (
                  <p className="text-[11px] text-amber-500" title="Queda en el historial del REQ y en la auditoría de ediciones">
                    Editado por {r.editadoPor} · {new Date(r.editadoEn).toLocaleString("es-PE", { dateStyle: "short", timeStyle: "short" })}
                  </p>
                )}
                </div>
              </div>
              <span className="rounded-full bg-[#fbbf24] px-2 py-0.5 text-[11px] font-bold text-black">PENDIENTE</span>
            </div>
            <p className="mt-2 line-clamp-2 text-xs text-white">
              <span className="font-medium">{r.solicitante}:</span> {r.motivo}
            </p>
            <ul className="mt-2 space-y-0.5 text-xs text-plomo-600">
              {r.items.slice(0, 3).map((i) => (
                <li key={i.id}>
                  • {i.cantidad} {i.unidad} — {i.nombre} {i.marca && `(${i.marca})`}
                </li>
              ))}
              {r.items.length > 3 && <li className="font-medium">+ {r.items.length - 3} producto(s) más</li>}
            </ul>
            <div className="mt-auto flex flex-wrap gap-1.5 pt-3">
              <button className={`${BTN_REQ} border-[#60a5fa] bg-[#1e3a8a] shadow-[0_0_12px_rgba(30,58,138,0.6)]`} onClick={() => abrirDoc({ tipo: "REQ", id: r.id })}>
                <Eye size={14} /> Ver
              </button>
              <button className={`${BTN_REQ} border-[#60a5fa] bg-[#1e3a8a] shadow-[0_0_12px_rgba(30,58,138,0.6)]`} onClick={() => pdfRequerimiento(r)}>
                <Download size={14} /> Descargar
              </button>
              {(() => {
                const p = permisoEditarReq(r, sesion);
                return (
                  <span className="tip" data-tip={p.ok ? "Editar antes de revisar" : p.motivo}>
                    <button className={`${BTN_REQ} border-[#94a3b8]/60 bg-[#1e2a45] shadow-[0_0_10px_rgba(148,163,184,0.25)]`} disabled={!p.ok} onClick={() => setEditReq(r)}>
                      <Pencil size={14} /> Editar
                    </button>
                  </span>
                );
              })()}
              <button className={`${BTN_REQ} border-[#2a7bff] grad-azul shadow-[0_0_14px_rgba(42,123,255,0.6)]`} disabled={!habilitado} onClick={() => aceptar(r)}>
                <Check size={14} /> Aceptar
              </button>
              <button className={`${BTN_REQ} border-[#2a7bff] bg-[#212a3a] shadow-[0_0_12px_rgba(42,123,255,0.35)]`} disabled={!habilitado} onClick={() => { setMotivo(""); setObs(r); }}>
                <MessageSquareWarning size={14} /> Observar
              </button>
              <button className={`${BTN_REQ} border-[#ff1a1a] bg-[#ff1a1a] font-bold shadow-[0_0_14px_rgba(255,26,26,0.6)]`} disabled={!habilitado} onClick={() => setRechazo(r)}>
                <X size={14} /> Rechazar
              </button>
            </div>
          </div>
        ))}
        </div>
        )}
        </div>
      </Card>

      {porCotizar.length > 0 && (
        <Card>
          <CardHeader title={`Aceptados · por cotizar (${porCotizar.length})`} subtitle="Siguiente paso: ingresar la cotización del proveedor y luego emitir la OC / OS." />
          <div className="divide-y divide-plomo-100">
            {porCotizar.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                <div className="min-w-0">
                  <p className="font-semibold text-fg">
                    {r.numero} <span className="ml-1 inline-block align-middle"><Badge estado={r.estado} /></span>
                  </p>
                  <p className="truncate text-xs text-plomo-500">
                    {fechaPE(r.fecha)} · {r.sede} · {r.solicitante} · {r.items.length} ítem(s)
                  </p>
                  {r.tipo !== "SERVICIO" && <SugerenciaProveedorReq items={r.items} className="mt-0.5" />}
                  <SolicitudesEnviadas req={r} />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Button size="sm" variant="ghost" onClick={() => abrirDoc({ tipo: "REQ", id: r.id })} title="Ver e historial">
                    <Eye size={15} />
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => pdfRequerimiento(r)} title="Descargar PDF">
                    <Download size={15} />
                  </Button>
                  {(puedeCotizar || habilitado) && (
                    <Button size="sm" variant="success" onClick={() => setSolicitar(r.id)} title="Enviar la lista de productos al WhatsApp del asesor de ventas">
                      <MessageCircle size={15} /> Solicitar cotización
                    </Button>
                  )}
                  {puedeCotizar && (
                    <Button size="sm" onClick={() => onCotizar(r.id)}>
                      <FileSpreadsheet size={15} /> Ingresar cotización
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {editReq && <EditarReq req={editReq} rol={rol} onClose={() => setEditReq(null)} />}
      {(() => {
        const r = solicitar ? porCotizar.find((x) => x.id === solicitar) : undefined;
        return r ? <SolicitarCotizacionReq key={r.id} req={r} rol={rol} onClose={() => setSolicitar(null)} /> : null;
      })()}

      <Modal open={rechazoLote} onClose={() => setRechazoLote(false)} title={`Rechazar ${elegidos.length} requerimiento(s)`}>
        <div className="flex gap-3 rounded-lg bg-red-50 p-3 text-sm text-red-800">
          <AlertTriangle size={20} className="shrink-0" />
          {pendientes.filter((r) => marcados.has(r.id)).map((r) => r.numero).join(", ")} se <b>eliminarán de todo el sistema</b>. Esta acción no se puede deshacer.
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setRechazoLote(false)}>Cancelar</Button>
          <Button
            variant="danger"
            onClick={() => {
              if (ejecutar(() => void rechazarMultiple(elegidos), `${plural(elegidos.length, "rechazado")} y eliminado${elegidos.length === 1 ? "" : "s"}`)) {
                setMarcados(new Set());
                setRechazoLote(false);
              }
            }}
          >
            Rechazar y eliminar
          </Button>
        </div>
      </Modal>

      <Modal open={!!rechazo} onClose={() => setRechazo(null)} title={`Rechazar ${rechazo?.numero ?? ""}`}>
        <div className="flex gap-3 rounded-lg bg-red-50 p-3 text-sm text-red-800">
          <AlertTriangle size={20} className="shrink-0" />
          El requerimiento se <b>eliminará de todo el sistema</b> (notificaciones y lista). Esta acción no se puede deshacer.
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setRechazo(null)}>Cancelar</Button>
          <Button
            variant="danger"
            onClick={() => {
              if (rechazo && ejecutar(() => rechazarRequerimiento(rechazo.id), `${rechazo.numero} rechazado y eliminado`)) setRechazo(null);
            }}
          >
            Rechazar y eliminar
          </Button>
        </div>
      </Modal>

      <Modal open={!!obs} onClose={() => setObs(null)} title={`Observar ${obs?.numero ?? ""}`}>
        <Field label="Motivo de la observación" hint="Almacén verá esta observación y podrá corregir y reenviar.">
          <Textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ej: Especificar medida del rodamiento y marca aceptada" autoFocus />
        </Field>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setObs(null)}>Cancelar</Button>
          <Button
            variant="warning"
            onClick={() => {
              if (obs && ejecutar(() => observarRequerimiento(obs.id, motivo, rol), `${obs.numero} OBSERVADO`)) setObs(null);
            }}
          >
            Enviar observación
          </Button>
        </div>
      </Modal>
    </div>
  );
}

// =====================================================================
// REGISTRAR COMPRA (proveedor + comprobante + productos -> stock)
// =====================================================================
type FilaCompra = Omit<ItemCompra, "subtotal">;
const filaVacia = (): FilaCompra => ({ id: uid(), nombre: "", unidad: "UND", cantidad: 1, precioUnit: 0 });

/** Máscara DD/MM/AAAA mientras se escribe: solo dígitos y barras automáticas. */
const mascaraFecha = (v: string): string => {
  const d = v.replace(/\D/g, "").slice(0, 8);
  return [d.slice(0, 2), d.slice(2, 4), d.slice(4, 8)].filter(Boolean).join("/");
};

type ModoRegistro = "GASTO" | "COMPRA";
const MODOS_REGISTRO: { value: ModoRegistro; label: string }[] = [
  { value: "GASTO", label: "Gasto / Servicio sin stock - Tesorería" },
  { value: "COMPRA", label: "Compra con ingreso a stock" },
];

function RegistrarCompra({
  rol,
  proveedores,
  compras,
  gastos,
  stock,
  onGenerarOS,
}: {
  rol: Rol;
  proveedores: Proveedor[];
  compras: Compra[];
  gastos: Factura[];
  stock: StockItem[];
  /** "Generar OS" de un gasto: abre Órdenes con el formulario de Orden de Servicio precargado. */
  onGenerarOS: (gastoId: string) => void;
}) {
  const puedeEn = usePuedeEn(rol);
  const [modo, setModo] = useState<ModoRegistro>("GASTO");
  // Por defecto VARIOS/SIN DATOS (N° 010101), primera opción de la lista
  const [proveedorId, setProveedorId] = useState(PROVEEDOR_VARIOS_ID);
  const [nuevoProv, setNuevoProv] = useState<
    ({ razonSocial: string; ruc: string } & Partial<Pick<Proveedor, "nombres" | "apellidoPaterno" | "apellidoMaterno" | "dniVerificadoAt">>) | null
  >(null);
  const [fechaTxt, setFechaTxt] = useState(fechaPE(hoy()));
  const [tipo, setTipo] = useState<TipoComprobanteCompra>("FACTURA");
  const [numero, setNumero] = useState("");
  const [sede, setSede] = useState(SEDES[0]);
  const [pago, setPago] = useState<FormPagoCompra>(pagoCompraVacio);
  const [generarOrden, setGenerarOrden] = useState<OrdenAGenerar>("NINGUNA");
  const ordenesServicio = useStore<OrdenServicio[]>(KEYS.ORDENES_SERVICIO, []);
  const gastosConOS = useMemo(() => new Set(ordenesServicio.filter((o) => o.estado !== "ANULADA" && o.gastoId).map((o) => o.gastoId!)), [ordenesServicio]);
  // Gastos y compras marcados "Sin comprobante": su declaración jurada se genera sola (también los ya registrados)
  useDJsAutomaticas(rol);
  const [guardandoCompra, setGuardandoCompra] = useState(false);
  const [filas, setFilas] = useState<FilaCompra[]>([filaVacia()]);
  // Escaneo del comprobante (Williams 2026-11-24): adjuntos y, si vino en dólares, las líneas en US$ y el tipo de cambio
  const [archivosCompra, setArchivosCompra] = useState<ArchivoGasto[]>([]);
  const [lineasUsd, setLineasUsd] = useState<FilaCompra[] | null>(null);
  const [tcCompra, setTcCompra] = useState(0);
  const conTc = (lineas: FilaCompra[], tc: number) => lineas.map((l) => ({ ...l, id: uid(), precioUnit: tc ? r2(l.precioUnit * tc) : 0 }));
  const cambiarTc = (tc: number) => {
    setTcCompra(tc);
    if (lineasUsd) setFilas(conTc(lineasUsd, tc));
    if (tc >= TC_MIN && tc <= TC_MAX)
      try {
        localStorage.setItem(CLAVE_TC, String(tc));
      } catch {
        /* sin almacenamiento local: no pasa nada */
      }
  };
  const aplicarEscaneo = ({ datos, archivo }: ResultadoEscaneo) => {
    // Guía de remisión: solo se adjunta
    if (datos.tipoElectronico === "GUIA") {
      if (archivo) setArchivosCompra((a) => [...a.filter((x) => x.tipo !== "GUIA"), archivo]);
      return;
    }
    if (archivo) setArchivosCompra((a) => [...a.filter((x) => x.tipo !== "FACTURA"), archivo]);
    if (datos.fecha) setFechaTxt(fechaPE(datos.fecha));
    const comp = datos.comprobante ?? tipo;
    if (datos.comprobante) setTipo(datos.comprobante);
    if (datos.numero) setNumero(datos.numero);
    // Proveedor: el de la base con ese RUC; si no existe, se abre "Nuevo proveedor" con el RUC y la razón social SUNAT
    if (datos.ruc) {
      const p = proveedores.find((x) => x.ruc === datos.ruc);
      if (p) setProveedorId(p.id);
      else {
        setNuevoProv({ razonSocial: rucSunat(datos.ruc)?.razon_social ?? "", ruc: datos.ruc });
        toast(`El RUC ${datos.ruc} no está en proveedores: confírmelo y guárdelo.`);
      }
    }
    // Artículos → tabla de productos, precio CON IGV incluido (si el comprobante los trae sin IGV, se suma)
    const factor = datos.itemsConIgv === false && comp === "FACTURA" ? 1.18 : 1;
    const leidas: FilaCompra[] = (datos.items ?? []).map((i) => ({ id: uid(), nombre: i.descripcion.toUpperCase().slice(0, 200), unidad: i.unidad || "UND", cantidad: i.cantidad, precioUnit: r2(i.precioUnit * factor) }));
    // Sin artículos leídos: una línea con el total para que elija el producto
    const lineas = leidas.length ? leidas : datos.total ? [{ ...filaVacia(), precioUnit: datos.total }] : [];
    setPreciosConIgv(true);
    if (datos.moneda === "USD") {
      const tc = tcCompra || tcGuardado();
      setLineasUsd(lineas);
      setTcCompra(tc);
      if (lineas.length) setFilas(conTc(lineas, tc));
    } else {
      setLineasUsd(null);
      if (lineas.length) setFilas(lineas);
    }
  };
  // Precios con IGV incluido (Williams 2026-11-14). false solo al editar una compra con factura anterior (sin IGV)
  const [preciosConIgv, setPreciosConIgv] = useState(true);
  const habilitado = puedeEn("compra.crear");
  const sesion = getSesion();
  // Gasto / servicio sin stock (Williams 2026-12-12): todo usuario de Tesorería / Finanzas (rol principal o adicional)
  // lo registra, con el costo del servicio, sin depender de los niveles por submódulo. La compra con stock sigue igual.
  const soloGasto = !habilitado && !!sesion && !sesion.soloLectura && rolesDe(sesion).some((r) => r === "tesoreria" || r === "finanzas");
  const puedeRegistrar = habilitado || soloGasto;
  // Edición: el mismo formulario de "Registrar compra" con los datos de la compra
  const [editando, setEditando] = useState<Compra | null>(null);
  const [borrar, setBorrar] = useState<Compra | null>(null);
  const [pinBorrar, setPinBorrar] = useState("");
  const [editGasto, setEditGasto] = useState<Factura | null>(null);
  const [verCompra, setVerCompra] = useState<Compra | null>(null);
  const editarEnFormulario = (c: Compra) => {
    setEditando(c);
    setModo("COMPRA");
    setProveedorId(c.proveedorId);
    setFechaTxt(fechaPE(c.fecha));
    setTipo(c.tipoComprobante);
    setNumero(c.numero);
    setSede(c.sede);
    setPago(pagoCompraDe(c));
    setGenerarOrden(c.ordenCompraId ? "OC" : c.ordenServicioId ? "OS" : "NINGUNA");
    setFilas(c.items.map((i) => ({ id: uid(), nombre: i.nombre, unidad: i.unidad, cantidad: i.cantidad, precioUnit: i.precioUnit })));
    setPreciosConIgv(c.preciosConIgv === true || c.tipoComprobante !== "FACTURA");
    setArchivosCompra(c.archivos ?? []);
    setLineasUsd(null);
    setTcCompra(c.tipoCambio ?? 0);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const cancelarEdicion = () => {
    setEditando(null);
    setNumero("");
    setFilas([filaVacia()]);
    setPreciosConIgv(true);
    setPago(pagoCompraVacio());
    setGenerarOrden("NINGUNA");
    setArchivosCompra([]);
    setLineasUsd(null);
    setTcCompra(0);
  };

  const fechaISO = parseFechaPE(fechaTxt);
  const fechaError = fechaTxt.length === 10 && !fechaISO ? "Fecha inexistente" : fechaISO > hoy() ? "La fecha no puede ser futura" : undefined;
  const { subtotal, igv, total } = totalesCompra(tipo, filas, preciosConIgv);
  // Factura y boleta: precio con IGV incluido (salvo una factura anterior que se está editando)
  const conIgv = tipo === "BOLETA" || (tipo === "FACTURA" && preciosConIgv);
  const listaProveedores = useMemo(() => [proveedorVarios(), ...proveedores], [proveedores]);
  const prov = listaProveedores.find((p) => p.id === proveedorId);
  const set = (id: string, campo: keyof FilaCompra, v: string | number) => setFilas((p) => p.map((i) => (i.id === id ? { ...i, [campo]: v } : i)));
  const productosStock = useMemo(() => Array.from(new Set(stock.map((s) => s.nombre))).sort(), [stock]);

  const guardarProveedor = () => {
    if (!nuevoProv) return;
    let creado: Proveedor | undefined;
    if (ejecutar(() => (creado = crearProveedor(nuevoProv)), "Proveedor registrado")) {
      setProveedorId(creado!.id);
      setNuevoProv(null);
    }
  };

  const guardar = async () => {
    const { bancarizacion, ...resto } = pago;
    const datos = {
      proveedorId,
      fecha: fechaISO,
      tipoComprobante: tipo,
      numero: numeroAutomatico(tipo) ? "" : numero,
      sede,
      caja: bancarizacion.caja,
      pago: { ...resto, ...(pago.estado === "PAGADO" ? { bancarizacion } : {}) },
      generarOrden,
      items: filas,
      preciosConIgv,
      archivos: archivosCompra,
      ...(lineasUsd ? { moneda: "USD" as const, tipoCambio: tcCompra } : {}),
    };
    if (lineasUsd && !(tcCompra >= TC_MIN && tcCompra <= TC_MAX)) return toast("Compra en dólares: ingrese el tipo de cambio.", "error");
    setGuardandoCompra(true);
    let ordenNumero = "";
    const ok = await ejecutarAsync(
      async () => {
        const r = editando ? await editarCompra(editando.id, datos, rol) : await registrarCompra(datos, rol);
        ordenNumero = r.oc?.numero ?? r.os?.numero ?? "";
      },
      editando ? `${editando.numero} corregida · stock de ${sede} ajustado` : `Compra registrada · stock de ${sede} actualizado`
    );
    setGuardandoCompra(false);
    if (!ok) return;
    if (ordenNumero) toast(`${ordenNumero.startsWith("OS") ? "Orden de servicio" : "Orden de compra"} ${ordenNumero} vinculada a la compra (APROBADA)`);
    cancelarEdicion();
  };

  // Compras (con stock) y gastos de Tesorería en una sola lista, de la más reciente a la más antigua
  const registros = [
    ...compras.map((c) => ({ tipo: "COMPRA" as const, id: c.id, fecha: c.fecha, compra: c })),
    ...gastos.map((g) => ({ tipo: "GASTO_TESORERIA" as const, id: g.id, fecha: g.fecha, gasto: g })),
  ].sort((a, b) => b.fecha.localeCompare(a.fecha));
  const totalRegistros = r2(compras.reduce((a, c) => a + c.total, 0) + gastos.reduce((a, g) => a + g.total, 0));

  // Formulario oculto por defecto: se abre con "Nuevo registro" (o al editar una compra de la lista)
  const { showForm, setShowForm } = useTogglePanel();
  const verForm = puedeRegistrar && (showForm || !!editando);

  return (
    <div className="space-y-6">
      {puedeRegistrar && (
        <div className="mb-3 flex gap-2">
          <BotonNuevo
            abierto={verForm}
            label="Nuevo gasto / compra"
            onClick={() => {
              if (verForm) cancelarEdicion();
              setShowForm(!verForm);
            }}
          />
        </div>
      )}
      {verForm && (
        <Card>
          <div className="flex flex-wrap items-end gap-4 p-5">
            <Field label="Tipo de registro" className="min-w-[320px]">
              <Select value={modo} onChange={(e) => setModo(e.target.value as ModoRegistro)} options={soloGasto ? MODOS_REGISTRO.filter((m) => m.value === "GASTO") : MODOS_REGISTRO} className="text-base font-semibold" />
            </Field>
            <p className="pb-2 text-sm text-plomo-500">
              {modo === "GASTO"
                ? "No ingresa a almacén: queda en Facturas como POR PAGAR para Tesorería."
                : "Los productos ingresan al stock del almacén seleccionado."}
            </p>
          </div>
        </Card>
      )}

      {verForm && (modo === "GASTO" || soloGasto) && <FormGasto rol={rol} proveedores={proveedores} stock={stock} />}

      {verForm && modo === "COMPRA" && !soloGasto && (
        <Card>
          <CardHeader
            title={editando ? `Editar compra ${editando.numero}` : "Registrar compra"}
            subtitle={
              editando
                ? "Al guardar se devuelve al almacén lo que ingresó esta compra y entra lo corregido (queda como AJUSTE en el kardex)."
                : "Factura y boleta: escriba los precios CON IGV incluido (el sistema desglosa base e IGV). Recibos, DJ, ticket y sin comprobante: sin IGV. Al guardar, los productos ingresan al stock del almacén seleccionado."
            }
          />
          <div className="px-5 pt-5">
            <EscanearGasto onLeido={aplicarEscaneo} rol={rol} modo="compra" />
            {(archivosCompra.length > 0 || lineasUsd) && (
              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                {archivosCompra.map((a) => (
                  <span key={a.tipo} className="inline-flex items-center gap-1 rounded-full bg-plomo-100 px-2.5 py-1 font-medium text-fg">
                    <button type="button" onClick={() => abrirArchivo(a.dataUrl)} className="underline" title="Ver adjunto">
                      {a.tipo === "GUIA" ? "Guía" : "Comprobante"}: {a.nombre}
                    </button>
                    <button type="button" onClick={() => setArchivosCompra((x) => x.filter((y) => y.tipo !== a.tipo))} aria-label="Quitar adjunto" className="opacity-60 hover:opacity-100">
                      <X size={12} />
                    </button>
                  </span>
                ))}
                {lineasUsd && (
                  <label className="inline-flex items-center gap-2 rounded-lg bg-amber-50 px-2.5 py-1 font-semibold text-amber-900">
                    Comprobante en US$ · Tipo de cambio
                    <Input
                      type="number"
                      min={TC_MIN}
                      max={TC_MAX}
                      step="0.001"
                      value={tcCompra || ""}
                      onChange={(e) => cambiarTc(parseFloat(e.target.value) || 0)}
                      className="!h-8 w-24 text-right"
                    />
                  </label>
                )}
              </div>
            )}
          </div>
          <div className="grid gap-4 p-5 md:grid-cols-3">
            <Field label="Proveedor" className="md:col-span-2" hint={prov ? (prov.id === PROVEEDOR_VARIOS_ID ? `Por defecto · N° ${prov.ruc}` : `RUC ${prov.ruc}`) : undefined}>
              <div className="flex gap-2">
                <Select
                  value={proveedorId}
                  onChange={(e) => setProveedorId(e.target.value)}
                  placeholder="Seleccione proveedor…"
                  options={listaProveedores.map((p) => ({ value: p.id, label: `${p.razonSocial} · ${p.ruc}` }))}
                />
                <Button type="button" variant="secondary" onClick={() => setNuevoProv({ razonSocial: "", ruc: "" })} title="Nuevo proveedor">
                  <Plus size={16} />
                </Button>
              </div>
              {prov && <EstadoRuc ruc={prov.ruc} />}
            </Field>
            <Field label="Fecha de compra" hint={fechaError ? `⚠ ${fechaError}` : "DD/MM/AAAA"}>
              <Input
                value={fechaTxt}
                inputMode="numeric"
                placeholder="DD/MM/AAAA"
                maxLength={10}
                onChange={(e) => setFechaTxt(mascaraFecha(e.target.value))}
                className={cn(fechaError && "border-red-400")}
              />
            </Field>
            <Field label="Comprobante">
              <Select value={tipo} onChange={(e) => setTipo(e.target.value as TipoComprobanteCompra)} options={OPCIONES_COMPROBANTE} />
            </Field>
            <Field
              label={numeroAutomatico(tipo) ? (tipo === "DJ" ? "N° DJ" : "N° interno") : `N° ${COMPROBANTES_GASTO[tipo].toLowerCase()}`}
              hint={numeroAutomatico(tipo) && !(editando && editando.tipoComprobante === tipo) ? "Se asigna solo al guardar" : undefined}
            >
              <Input
                value={numeroAutomatico(tipo) ? (editando?.tipoComprobante === tipo ? editando.numero : "") : numero}
                disabled={numeroAutomatico(tipo)}
                onChange={(e) => setNumero(e.target.value.toUpperCase())}
                placeholder={placeholderComprobante(tipo)}
              />
            </Field>
            <Field label="Ingresa a almacén">
              <Select value={sede} onChange={(e) => setSede(e.target.value)} options={SEDES.map((x) => ({ value: x, label: x }))} />
            </Field>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="bg-azul-900 text-[11px] font-semibold uppercase tracking-widest text-white">
                <tr>
                  <th className="w-8 px-3 py-2 text-left">#</th>
                  <th className="px-2 py-2 text-left">Producto *</th>
                  <th className="w-28 px-2 py-2 text-left">Unidad</th>
                  <th className="w-28 px-2 py-2 text-left">Cantidad *</th>
                  <th className="w-36 px-2 py-2 text-left">P. Unit. ({conIgv ? "con IGV" : tipo === "FACTURA" ? "sin IGV" : "final"}) *</th>
                  <th className="w-32 px-2 py-2 text-right">Subtotal</th>
                  <th className="w-10" />
                </tr>
              </thead>
              <tbody className="divide-y divide-plomo-100">
                {filas.map((i, k) => (
                  <tr key={i.id}>
                    <td className="px-3 py-1.5 text-slate-400">{k + 1}</td>
                    <td className="px-2 py-1.5">
                      <ProductoInput
                        value={i.nombre}
                        modulo="Tesorería · Registrar compra"
                        onChange={(nombre, p) => setFilas((fs) => fs.map((x) => (x.id === i.id ? { ...x, nombre, ...(p ? { unidad: p.unidad } : {}) } : x)))}
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <UnidadProducto nombre={i.nombre} value={i.unidad} onChange={(u) => set(i.id, "unidad", u)} modulo="Tesorería" />
                    </td>
                    <td className="px-2 py-1.5">
                      <Input type="number" min={0} step="any" value={i.cantidad || ""} onChange={(e) => set(i.id, "cantidad", parseFloat(e.target.value) || 0)} className="text-right" />
                    </td>
                    <td className="px-2 py-1.5">
                      <Input type="number" min={0} step="0.01" value={i.precioUnit || ""} onChange={(e) => set(i.id, "precioUnit", parseFloat(e.target.value) || 0)} className="text-right" />
                    </td>
                    <td className="px-2 py-1.5 text-right font-medium">{soles(r2((i.cantidad || 0) * (i.precioUnit || 0)))}</td>
                    <td className="px-2 py-1.5">
                      <button
                        onClick={() => setFilas((p) => (p.length > 1 ? p.filter((x) => x.id !== i.id) : [filaVacia()]))}
                        className="rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        aria-label="Eliminar fila"
                      >
                        <Trash2 size={16} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <datalist id="productos-stock">
              {productosStock.map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
          </div>
          <div className="px-5 pt-3">
            <Button size="sm" variant="secondary" onClick={() => setFilas((p) => [...p, filaVacia()])}>
              <Plus size={14} /> Agregar producto
            </Button>
          </div>
          {conIgv && <p className="px-5 pt-3 text-right text-xs text-plomo-500">Los precios incluyen IGV: base imponible = total / 1.18 e IGV = total − base.</p>}
          {tipo === "FACTURA" && !preciosConIgv && <p className="px-5 pt-3 text-right text-xs text-amber-600">Compra registrada antes del cambio: sus precios están sin IGV (se suma 18 %).</p>}
          <Totales subtotal={subtotal} igv={igv} total={total} />
          <div className="space-y-4 px-5 pb-5">
            {/* OC u OS opcional (una sola): se genera con los productos de esta compra */}
            <SelectorOrden
              value={generarOrden}
              onChange={setGenerarOrden}
              bloqueado={!!(editando?.ordenCompraId || editando?.ordenServicioId)}
              disabled={!puedeOC(puedeEn)}
              nota={
                editando?.ordenCompraId || editando?.ordenServicioId
                  ? `Vinculada a ${editando.ordenCompraNumero ?? editando.ordenServicioNumero}: al guardar se actualiza con los datos corregidos.`
                  : generarOrden === "OS"
                    ? "Crea una OS con correlativo (OS-001-2026), APROBADA, con los productos / servicios de esta compra."
                    : "OC: con correlativo, APROBADA y ya ingresada a almacén, con los productos de esta compra."
              }
            />
            <PagoCompraForm value={pago} onChange={setPago} />
          </div>
          <div className="flex justify-end border-t border-plomo-100 px-5 py-4">
            {editando && (
              <Button variant="secondary" onClick={cancelarEdicion} className="mr-2">
                Cancelar edición
              </Button>
            )}
            {/* data-guardar-pestana: abierta desde el INICIO, este botón va en la barra inferior (un solo botón de guardar) */}
            <Button onClick={guardar} disabled={!proveedorId || !fechaISO || guardandoCompra} data-guardar-pestana>
              {editando ? <Pencil size={16} /> : <PackagePlus size={16} />} {editando ? "Guardar cambios" : "Guardar compra e ingresar a stock"}
            </Button>
          </div>
        </Card>
      )}

      <Card>
        <CardHeader title="Compras registradas" subtitle={`${compras.length} compra(s) · ${gastos.length} gasto(s) de Tesorería · Total ${soles(totalRegistros)}`} />
        {/* Vista previa: una línea por registro. Comprobante, almacén / gasto, ítems, subtotal e IGV se ven en "Ver". */}
        <ListaDocs
          tipo="compras"
          filas={registros.map((r): FilaDoc => {
            if (r.tipo === "GASTO_TESORERIA") {
              const g = r.gasto;
              const p = permisoEditarGasto(g, sesion);
              return {
                id: g.id,
                fecha: g.fecha,
                contraparte: g.proveedor,
                subFecha: g.tipoGasto === "PLANILLA" ? <span className="text-plomo-500">{g.numero.replace(/^PLLA\s+/, "")}</span> : undefined,
                ref: esDeclaracionJurada(g) ? (
                  <span className="whitespace-nowrap">
                    <span className="font-semibold text-fg">{g.codigo ?? "-"}</span>
                    <button type="button" onClick={() => pdfDeclaracionJurada(g)} className="ml-1.5 text-xs font-semibold text-[#2a7bff] underline" title="Ver PDF de la declaración jurada">
                      {numeroDJ(g)}
                    </button>
                  </span>
                ) : (
                  <span className="whitespace-nowrap font-semibold text-fg">{g.codigo ?? g.numero}</span>
                ),
                total: soles(g.total),
                buscar: `${g.codigo ?? ""} ${g.numero} ${g.djNumero ?? ""} ${g.ruc} ${g.descripcion ?? ""}`,
                tipoDoc: g.tipoGasto === "PLANILLA" ? "PLANILLA" : "GASTO",
                estado: g.estadoPago,
                acciones: (
                  <div className="flex gap-1">
                    <Button size="sm" variant="ghost" onClick={() => abrirDoc({ tipo: "FACTURA", id: g.id })} title="Ver detalle" aria-label="Ver">
                      <Eye size={15} />
                    </Button>
                    <span className="tip" data-tip={p.ok ? "Editar" : p.motivo}>
                      <Button size="sm" variant="ghost" disabled={!p.ok} onClick={() => setEditGasto(g)} aria-label="Editar">
                        <Pencil size={15} />
                      </Button>
                    </span>
                    {/* Una sola orden por gasto: sin botón si ya tiene OC u OS vigente */}
                    {g.tipoGasto !== "PLANILLA" && !g.ocId && !gastosConOS.has(g.id) && puedeOC(puedeEn) && (
                      <span className="tip" data-tip="Generar orden de servicio desde este gasto">
                        <Button size="sm" variant="ghost" onClick={() => onGenerarOS(g.id)} aria-label="Generar OS">
                          <Wrench size={15} />
                        </Button>
                      </span>
                    )}
                  </div>
                ),
              };
            }
            const c = r.compra;
            const p = permisoEditarCompra(c, sesion);
            return {
              id: c.id,
              fecha: c.fecha,
              contraparte: c.proveedor,
              ref: (
                <span className="whitespace-nowrap font-semibold text-fg">
                  {c.numero}
                  {c.tipoComprobante === "SIN_COMPROBANTE" && c.djNumero && (
                    <button type="button" onClick={() => pdfDeclaracionJurada(djDeCompra(c))} className="ml-1.5 text-xs font-semibold text-[#2a7bff] underline" title="Ver PDF de la declaración jurada">
                      {c.djNumero}
                    </button>
                  )}
                  {(c.ordenCompraNumero || c.ordenServicioNumero) && <span className="ml-1.5 text-xs font-normal text-plomo-500">{c.ordenCompraNumero ?? c.ordenServicioNumero}</span>}
                </span>
              ),
              total: soles(c.total),
              buscar: `${c.numero} ${c.djNumero ?? ""} ${c.ruc} ${c.sede} ${c.items.map((i) => i.nombre).join(" ")}`,
              tipoDoc: "COMPRA",
              ...(c.pago ? { estado: c.pago.estado === "PAGADO" ? "PAGADA" : "POR_PAGAR" } : {}),
              acciones: (
                <div className="flex gap-1">
                  <Button size="sm" variant="ghost" onClick={() => setVerCompra(c)} title="Ver detalle" aria-label="Ver">
                    <Eye size={15} />
                  </Button>
                  <span className="tip" data-tip={p.ok ? "Editar" : p.motivo}>
                    <Button size="sm" variant="ghost" disabled={!p.ok} onClick={() => editarEnFormulario(c)} aria-label="Editar">
                      <Pencil size={15} />
                    </Button>
                  </span>
                  <span className="tip" data-tip={esSoporte(sesion) ? "Eliminar (SOPORTE, con PIN)" : "Solo SOPORTE puede eliminar"}>
                    <Button size="sm" variant="ghost" disabled={!esSoporte(sesion)} onClick={() => setBorrar(c)} aria-label="Eliminar">
                      <Trash2 size={15} className="text-red-600" />
                    </Button>
                  </span>
                </div>
              ),
            };
          })}
        />
      </Card>

      {editGasto && <EditarGasto gasto={editGasto} rol={rol} onClose={() => setEditGasto(null)} />}

      <Modal open={!!verCompra} onClose={() => setVerCompra(null)} title={`Compra ${verCompra?.numero ?? ""}`} wide>
        {verCompra && (
          <div className="space-y-4 text-sm">
            <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
              {(
                [
                  ["Comprobante", docCompra(verCompra)],
                  ["Fecha", fechaPE(verCompra.fecha)],
                  ["Proveedor", `${verCompra.proveedor} · RUC ${verCompra.ruc}`],
                  ["Ingresó a almacén", verCompra.sede],
                  [verCompra.pago?.estado === "PENDIENTE" ? "Cuenta de pago" : "Pagado desde", verCompra.caja ?? "-"],
                  ...(verCompra.pago
                    ? ([
                        ["Forma de pago", verCompra.pago.formaPago === "CREDITO" ? "Crédito" : "Contado"],
                        ["Estado de pago", verCompra.pago.estado === "PAGADO" ? "Pagado" : "Pendiente"],
                        ["Fecha de vencimiento", fechaPE(verCompra.pago.fechaVencimiento)],
                        ...(verCompra.pago.bancarizacion
                          ? [
                              ["Fecha de pago", fechaPE(verCompra.pago.bancarizacion.fecha)],
                              ["Bancarización", `${verCompra.pago.bancarizacion.tipo}${verCompra.pago.bancarizacion.nroOperacion ? ` · N° ${verCompra.pago.bancarizacion.nroOperacion}` : ""}`],
                            ]
                          : []),
                        ...(verCompra.pago.observaciones ? [["Observaciones de pago", verCompra.pago.observaciones]] : []),
                      ] as [string, string][])
                    : []),
                  ...(verCompra.ordenCompraNumero ? ([["Orden de compra", verCompra.ordenCompraNumero]] as [string, string][]) : []),
                  ...(verCompra.ordenServicioNumero ? ([["Orden de servicio", verCompra.ordenServicioNumero]] as [string, string][]) : []),
                ] as [string, string][]
              ).map(([k, v]) => (
                <div key={k}>
                  <dt className="text-xs font-medium uppercase tracking-wide text-plomo-500">{k}</dt>
                  <dd className="text-fg">{v}</dd>
                </div>
              ))}
            </dl>
            <Table head={["Producto", "Unidad", "Cantidad", verCompra.igv > 0 ? (verCompra.tipoComprobante === "BOLETA" || verCompra.preciosConIgv ? "P. unit. (inc. IGV)" : "P. unit. (sin IGV)") : "P. unit.", "Importe"]}>
              {verCompra.items.map((i) => (
                <tr key={i.id}>
                  <Td>{i.nombre}</Td>
                  <Td>{i.unidad}</Td>
                  <Td className="text-right">{i.cantidad}</Td>
                  <Td className="text-right">{soles(i.precioUnit)}</Td>
                  <Td className="text-right">{soles(i.subtotal)}</Td>
                </tr>
              ))}
            </Table>
            <Totales subtotal={verCompra.subtotal} igv={verCompra.igv} total={verCompra.total} />
            {verCompra.moneda === "USD" && <p className="text-right text-xs text-plomo-500">Comprobante en dólares: precios pasados a soles con T.C. {verCompra.tipoCambio}.</p>}
            {(verCompra.archivos ?? []).length > 0 && (
              <div className="flex flex-wrap gap-2">
                {verCompra.archivos!.map((a) => (
                  <Button key={a.tipo} size="sm" variant="secondary" title={a.nombre} onClick={() => abrirArchivo(a.dataUrl)}>
                    <Upload size={14} /> {a.tipo === "GUIA" ? "Guía de remisión" : "Comprobante escaneado"}
                  </Button>
                ))}
              </div>
            )}
          </div>
        )}
      </Modal>

      <Modal open={!!borrar} onClose={() => setBorrar(null)} title={`Eliminar compra ${borrar?.numero ?? ""}`}>
        <div className="flex gap-3 rounded-lg bg-red-50 p-3 text-sm text-red-800">
          <AlertTriangle size={20} className="shrink-0" />
          <span>
            Se elimina la compra y se <b>saca del almacén {borrar?.sede}</b> lo que ingresó ({borrar?.items.length} producto(s)), como AJUSTE en el kardex. Si esos productos ya se usaron, no se podrá eliminar.
          </span>
        </div>
        <Field label="PIN de validación (SOPORTE) *" className="mt-4">
          <Input type="password" value={pinBorrar} onChange={(e) => setPinBorrar(e.target.value)} />
        </Field>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setBorrar(null)}>
            Cancelar
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              if (borrar && ejecutar(() => eliminarCompra(borrar.id, rol, pinBorrar), `${borrar.numero} eliminada · stock ajustado`)) {
                setPinBorrar("");
                if (editando?.id === borrar.id) cancelarEdicion();
                setBorrar(null);
              }
            }}
          >
            Eliminar compra
          </Button>
        </div>
      </Modal>

      <Modal open={!!nuevoProv} onClose={() => setNuevoProv(null)} title="Nuevo proveedor">
        {nuevoProv && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              guardarProveedor();
            }}
            className="space-y-4"
          >
            <Field
              label="RUC / DNI"
              hint={
                nuevoProv.ruc.length === 11 && !rucValido(nuevoProv.ruc)
                  ? "⚠ Dígito verificador inválido"
                  : nuevoProv.ruc && nuevoProv.ruc.length !== 8 && nuevoProv.ruc.length !== 11
                    ? "RUC: 11 dígitos · DNI: 8 dígitos"
                    : (avisoDniDuplicado(nuevoProv.ruc, proveedores, (p) => p.ruc, (p) => p.razonSocial) ?? "RUC: se valida en SUNAT · DNI: pulse Verificar (RENIEC)")
              }
            >
              <Input
                value={nuevoProv.ruc}
                maxLength={11}
                inputMode="numeric"
                onChange={(e) => setNuevoProv({ ...nuevoProv, ruc: e.target.value.replace(/\D/g, ""), dniVerificadoAt: undefined })}
                className={cn(nuevoProv.ruc.length === 11 && (rucValido(nuevoProv.ruc) ? "border-emerald-400" : "border-red-400"))}
                placeholder="20XXXXXXXXX o DNI"
                autoFocus
              />
              <EstadoRuc
                ruc={nuevoProv.ruc}
                onValidado={(r) => setNuevoProv((p) => p && { ...p, razonSocial: r.razon_social })}
                onDni={(r) =>
                  setNuevoProv((p) =>
                    p && { ...p, razonSocial: nombreDesdeDni(r), nombres: r.nombres, apellidoPaterno: r.apellidoPaterno, apellidoMaterno: r.apellidoMaterno, dniVerificadoAt: r.verificadoAt },
                  )
                }
              />
            </Field>
            <Field label={nuevoProv.ruc.length === 8 ? "Nombres y apellidos" : "Razón social"}>
              <Input value={nuevoProv.razonSocial} onChange={(e) => setNuevoProv({ ...nuevoProv, razonSocial: e.target.value })} />
            </Field>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setNuevoProv(null)}>
                Cancelar
              </Button>
              <Button type="submit">Guardar proveedor</Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}

// =====================================================================
// ANTECEDENTES
// =====================================================================
function Antecedentes({ reqs, ordenes, rol, onCotizar, onIr }: { reqs: Requerimiento[]; ordenes: OrdenCompra[]; rol: Rol; onCotizar: (id: string) => void; onIr: (tab: string) => void }) {
  const puedeEn = usePuedeEn(rol);
  // Búsqueda y estado: en el panel "Buscar / Filtrar" de la lista (oculto por defecto)
  const [cat, setCat] = useState("");
  useCatalogo(); // vuelve a pintar cuando llega el catálogo (categorías de los ítems)
  const catsReq = new Map(reqs.map((r) => [r.id, categoriasDeItems(r.items)]));
  const lista = reqs.filter((r) => docPasaCategoria(catsReq.get(r.id) ?? [], cat));
  return (
    <div>
      <QuickActions tab="requerimiento" onIr={onIr} puedeCrear={puedeEn("req.crear")} />
      <Card id={QA_IDS.listaRequerimientos}>
      <CardHeader
        title="Antecedentes de requerimientos"
        subtitle="Histórico de REQ aceptados, observados y en proceso de compra"
      />
      <ListaDocs
          tipo="requerimientos"
          extraActivos={cat ? 1 : 0}
          filtrosExtra={<FiltroCategoria value={cat} onChange={setCat} conteo={contarCategoriasDocs(Array.from(catsReq.values()))} />}
          filas={lista.map((r): FilaDoc => {
          const oc = ordenes.find((o) => o.reqId === r.id);
          return {
          id: r.id,
          fecha: r.fecha,
          contraparte: r.solicitante,
          ref: (
            <>
              <span className="font-semibold text-fg">{r.numero}</span>
                {oc && <span className="ml-1.5 text-xs text-plomo-500">→ {oc.numero}</span>}
                <span className="ml-2 inline-block align-middle"><Badge estado={r.estado} /></span>
                <EtiquetasCategorias categorias={catsReq.get(r.id) ?? []} />
            </>
          ),
          total: `${(r.items || []).length} ítem(s)`,
          acciones: (
            <>
              <div className="flex gap-1">
                  <Button size="sm" variant="ghost" onClick={() => abrirDoc({ tipo: "REQ", id: r.id })} title="Ver e historial">
                    <Eye size={15} />
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => pdfRequerimiento(r)} title="PDF">
                    <FileText size={15} />
                  </Button>
                  {(r.estado === "ACEPTADO" || r.estado === "COTIZADO") && puedeEn("coti.crear") && (
                    <Button size="sm" variant="secondary" onClick={() => onCotizar(r.id)}>
                      Cotizar
                    </Button>
                  )}
                </div>
            </>
          ),
          buscar: `${r.numero} ${r.sede} ${r.motivo} ${oc?.numero ?? ""} ${(catsReq.get(r.id) ?? []).join(" ")}`,
          tipoDoc: "REQ",
          estado: r.estado,
          };
        })}
        />
      </Card>
    </div>
  );
}

// =====================================================================
// COTIZACIONES
// =====================================================================
function Cotizaciones({
  rol,
  reqs,
  cotizaciones,
  preReq,
  onOC,
  onIr,
}: {
  rol: Rol;
  reqs: Requerimiento[];
  cotizaciones: Cotizacion[];
  preReq?: string;
  onOC: (id: string) => void;
  onIr: (tab: string) => void;
}) {
  const puedeEn = usePuedeEn(rol);
  const [reqId, setReqId] = useState(preReq ?? "");
  const [proveedor, setProveedor] = useState("");
  const [ruc, setRuc] = useState("");
  const [numero, setNumero] = useState("");
  const [fecha, setFecha] = useState(hoy());
  const [items, setItems] = useState<ItemPrecio[]>([]);
  const habilitado = puedeEn("coti.crear");
  // Proveedor de la base (Logística): al elegirlo se jalan RUC, razón social y asesor de ventas
  const baseProv = useStore<Proveedor[]>(KEYS.PROVEEDORES, []);
  const provBase = baseProv.find((p) => p.ruc === ruc && ruc.length === 11);
  // Cotización escaneada (Williams 2026-11-24): datos del proveedor, precios por parecido del nombre y adjunto
  const [archivosCoti, setArchivosCoti] = useState<ArchivoGasto[]>([]);
  const aplicarEscaneoCoti = ({ datos, archivo, texto }: ResultadoEscaneo) => {
    if (archivo) setArchivosCoti((a) => [...a.filter((x) => x.tipo !== archivo.tipo), archivo]);
    if (datos.tipoElectronico === "GUIA") return;
    if (datos.ruc) {
      setRuc(datos.ruc);
      const s = rucSunat(datos.ruc);
      if (s) setProveedor(s.razon_social);
    }
    const n = numeroCotizacion(texto) ?? datos.numero;
    if (n) setNumero(n);
    if (datos.fecha) setFecha(datos.fecha);
    if (datos.moneda === "USD") toast("Cotización en dólares: los precios se pusieron tal cual (US$). Páselos a soles antes de guardar.", "error");
    const leidos = datos.items ?? [];
    if (!leidos.length) return toast("No se leyeron precios: escríbalos a mano.", "error");
    const factor = datos.itemsConIgv === false ? 1.18 : 1;
    // Sin requerimiento (Williams 2026-12-07): los productos salen del escaneo y el precio se puede editar en la tabla
    if (!reqId) {
      const propios: ItemPrecio[] = leidos.map((l) => {
        const precioUnit = r2(l.precioUnit * factor);
        return { itemReqId: uid(), nombre: l.descripcion, cantidad: l.cantidad, unidad: l.unidad || "UND", marca: "", precioUnit, subtotal: r2(precioUnit * l.cantidad) };
      });
      setItems(propios);
      toast(`Se leyeron ${propios.length} producto(s). Revise los precios en la tabla y dé Guardar.`);
      return;
    }
    if (!items.length) return toast("El requerimiento no tiene productos para poner precios.", "error");
    const usados = new Set<number>();
    let puestos = 0;
    const nuevos = items.map((it, k) => {
      // El más parecido por nombre; si no se parece ninguno y hay tantas líneas como productos, el del mismo orden
      let mejor = -1;
      let puntaje = 0.5;
      leidos.forEach((l, j) => {
        const p = parecidoNombre(it.nombre, l.descripcion);
        if (!usados.has(j) && p >= puntaje) {
          mejor = j;
          puntaje = p;
        }
      });
      if (mejor < 0 && leidos.length === items.length && !usados.has(k)) mejor = k;
      if (mejor < 0) return it;
      usados.add(mejor);
      puestos++;
      const precioUnit = r2(leidos[mejor].precioUnit * factor);
      return { ...it, precioUnit, subtotal: r2(precioUnit * it.cantidad) };
    });
    setItems(nuevos);
    toast(`Precios puestos en ${puestos} de ${items.length} producto(s)${puestos < items.length ? ": complete los que faltan" : ""}.`, puestos === items.length ? "ok" : "error");
  };

  useEffect(() => {
    const req = reqs.find((r) => r.id === reqId);
    setItems(
      req
        ? req.items.map((i) => ({ itemReqId: i.id, nombre: i.nombre, cantidad: i.cantidad, unidad: i.unidad, marca: i.marca, precioUnit: 0, subtotal: 0 }))
        : []
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reqId]);

  // Precios con IGV incluido: se desglosa base e IGV
  const { subtotal, igv, total } = totalesLineas(items, true, true);

  const guardar = () => {
    const deBase = provBase ? { proveedorId: provBase.id, ...(provBase.asesorVentas ? { asesorVentas: provBase.asesorVentas } : {}) } : {};
    const ok = ejecutar(() => crearCotizacion({ reqId, proveedor, ruc, numero, fechaEmision: fecha, items, ...deBase, ...(archivosCoti.length ? { archivos: archivosCoti } : {}) }, rol), "Cotización registrada");
    if (ok) {
      setArchivosCoti([]);
      setProveedor("");
      setRuc("");
      setNumero("");
      if (reqId) setItems((p) => p.map((i) => ({ ...i, precioUnit: 0, subtotal: 0 })));
      else setItems([]);
    }
  };

  // Menor total por REQ para comparativo
  const minPorReq = useMemo(() => {
    const m: Record<string, number> = {};
    cotizaciones.forEach((c) => (m[c.reqId] = Math.min(m[c.reqId] ?? Infinity, c.total)));
    return m;
  }, [cotizaciones]);

  // Por defecto solo la lista; el formulario se abre con "Nueva COT" (o al venir de "Cotizar" con un REQ elegido)
  const [showRegistrar, setShowRegistrar] = useState(!!preReq);
  const nuevaCoti = () => {
    setReqId("");
    setProveedor("");
    setRuc("");
    setNumero("");
    setFecha(hoy());
    setArchivosCoti([]);
    setShowRegistrar(true);
  };

  return (
    <div className="space-y-6">
      <QuickActions tab="cotizacion" onIr={onIr} onBuscar={() => setShowRegistrar(false)} onNuevo={nuevaCoti} puedeCrear={habilitado} />
      {habilitado && showRegistrar && (
        <Card id={QA_IDS.formCotizacion}>
          <CardHeader
            title="Registrar cotización"
            subtitle="Vinculada a un requerimiento ACEPTADO. Puede registrar varias cotizaciones por REQ para comparar."
            action={<CerrarForm onClick={() => setShowRegistrar(false)} />}
          />
          <div className="px-5 pt-5">
            <EscanearGasto onLeido={aplicarEscaneoCoti} modo="coti" />
            {archivosCoti.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-2 text-xs">
                {archivosCoti.map((a) => (
                  <span key={a.tipo} className="inline-flex items-center gap-1 rounded-full bg-plomo-100 px-2.5 py-1 font-medium text-fg">
                    <button type="button" onClick={() => abrirArchivo(a.dataUrl)} className="underline" title="Ver adjunto">
                      {a.tipo === "GUIA" ? "Guía" : "Cotización"}: {a.nombre}
                    </button>
                    <button type="button" onClick={() => setArchivosCoti((x) => x.filter((y) => y.tipo !== a.tipo))} aria-label="Quitar adjunto" className="opacity-60 hover:opacity-100">
                      <X size={12} />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
          <div className="grid gap-4 p-5 md:grid-cols-3">
            <Field label="Requerimiento">
              <Select
                value={reqId}
                onChange={(e) => setReqId(e.target.value)}
                placeholder={reqs.length ? "Opcional: sin REQ" : "No hay REQ aceptados"}
                options={reqs.map((r) => ({ value: r.id, label: `${r.numero} · ${r.sede} · ${r.estado}` }))}
              />
              {(() => {
                const r = reqs.find((x) => x.id === reqId);
                return r && r.tipo !== "SERVICIO" ? <SugerenciaProveedorReq items={r.items} className="mt-1" /> : null;
              })()}
            </Field>
            <Field label="Nro cotización">
              <Input value={numero} onChange={(e) => setNumero(e.target.value)} placeholder="COT-000123" />
            </Field>
            <Field label="Fecha de emisión">
              <Input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
            </Field>
            <Field label="Proveedor de la base" className="md:col-span-3" hint={provBase ? `Asesor: ${provBase.asesorVentas || "-"} · ${[provBase.contacto, provBase.correo].filter(Boolean).join(" · ") || "sin contacto"}` : "Elíjalo y se jalan RUC, razón social y asesor de ventas"}>
              <Select
                value={provBase?.id ?? ""}
                onChange={(e) => {
                  const p = baseProv.find((x) => x.id === e.target.value);
                  if (p) {
                    setRuc(p.ruc);
                    setProveedor(p.razonSocial);
                  }
                }}
                placeholder="Buscar en la base de proveedores…"
                options={baseProv.filter((p) => p.estado !== "INACTIVO" && (p.tipoDoc ?? "RUC") === "RUC").map((p) => ({ value: p.id, label: `${p.razonSocial} · ${p.ruc}` }))}
              />
            </Field>
            <Field label="Proveedor" className="md:col-span-2">
              <Input value={proveedor} onChange={(e) => setProveedor(e.target.value)} placeholder="Razón social" />
            </Field>
            <Field label="RUC" hint={ruc.length === 11 && !rucValido(ruc) ? "⚠ Dígito verificador inválido" : undefined}>
              <Input
                value={ruc}
                maxLength={11}
                inputMode="numeric"
                onChange={(e) => setRuc(e.target.value.replace(/\D/g, ""))}
                className={cn(ruc.length === 11 && (rucValido(ruc) ? "border-emerald-400" : "border-red-400"))}
                placeholder="20XXXXXXXXX"
              />
              <EstadoRuc ruc={ruc} onValidado={(r) => setProveedor(r.razon_social)} />
            </Field>
          </div>
          {!reqId && (
            <div className="space-y-3 px-5 pb-2">
              <div className="flex items-center justify-between gap-3">
                <p className="text-xs text-plomo-500">Sin requerimiento: escriba los productos a mano o escanee la cotización. Ingrese los precios CON IGV incluido.</p>
                <Button size="sm" variant="secondary" onClick={() => setItems((p) => [...p, { itemReqId: uid(), nombre: "", cantidad: 1, unidad: "UND", marca: "", precioUnit: 0, subtotal: 0 }])}>
                  <Plus size={14} /> Agregar producto
                </Button>
              </div>
              {items.length > 0 && (
                <Table head={["Producto", "Und.", "Cant.", "P. Unit. (inc. IGV)", "Importe", ""]}>
                  {items.map((i, k) => (
                    <tr key={i.itemReqId}>
                      <Td>
                        <ProductoInput
                          value={i.nombre}
                          modulo="Logística · Cotización manual"
                          onChange={(nombre, p) => setItems((prev) => prev.map((x, j) => (j === k ? { ...x, nombre, ...(p ? { unidad: p.unidad } : {}) } : x)))}
                        />
                      </Td>
                      <Td>
                        <UnidadProducto nombre={i.nombre} value={i.unidad} onChange={(u) => setItems((prev) => prev.map((x, j) => (j === k ? { ...x, unidad: u } : x)))} modulo="Logística" />
                      </Td>
                      <Td>
                        <Input
                          type="number"
                          min={0}
                          step="any"
                          value={i.cantidad || ""}
                          onChange={(e) => {
                            const c = parseFloat(e.target.value) || 0;
                            setItems((prev) => prev.map((x, j) => (j === k ? { ...x, cantidad: c, subtotal: r2(c * x.precioUnit) } : x)));
                          }}
                          className="w-24 text-right"
                        />
                      </Td>
                      <Td>
                        <Input
                          type="number"
                          min={0}
                          step="0.01"
                          value={i.precioUnit || ""}
                          onChange={(e) => {
                            const v = parseFloat(e.target.value) || 0;
                            setItems((prev) => prev.map((x, j) => (j === k ? { ...x, precioUnit: v, subtotal: r2(v * x.cantidad) } : x)));
                          }}
                          className="w-32 text-right"
                        />
                      </Td>
                      <Td className="text-right font-medium">{soles(r2(i.cantidad * (i.precioUnit || 0)))}</Td>
                      <Td>
                        <button
                          onClick={() => setItems((prev) => prev.filter((_, j) => j !== k))}
                          className="rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                          aria-label="Eliminar producto"
                        >
                          <Trash2 size={14} />
                        </button>
                      </Td>
                    </tr>
                  ))}
                </Table>
              )}
              {items.length > 0 && <Totales subtotal={subtotal} igv={igv} total={total} />}
            </div>
          )}
          {reqId && items.length > 0 && (
            <>
              <Table head={["Producto", "Marca", "Cant.", "Und.", "P. Unit. (inc. IGV)", "Importe"]}>
                {items.map((i, k) => (
                  <tr key={i.itemReqId}>
                    <Td className="font-medium">{i.nombre}</Td>
                    <Td>{i.marca || "-"}</Td>
                    <Td>{i.cantidad}</Td>
                    <Td>{i.unidad}</Td>
                    <Td>
                      <Input
                        type="number"
                        min={0}
                        step="0.01"
                        value={i.precioUnit || ""}
                        onChange={(e) => {
                          const v = parseFloat(e.target.value) || 0;
                          setItems((p) => p.map((x, j) => (j === k ? { ...x, precioUnit: v, subtotal: r2(v * x.cantidad) } : x)));
                        }}
                        className="w-32 text-right"
                      />
                    </Td>
                    <Td className="text-right font-medium">{soles(r2(i.cantidad * (i.precioUnit || 0)))}</Td>
                  </tr>
                ))}
              </Table>
              <p className="px-5 pt-3 text-right text-xs text-plomo-500">Escriba los precios CON IGV incluido: base imponible = total / 1.18.</p>
              <Totales subtotal={subtotal} igv={igv} total={total} />
            </>
          )}
          <div className="flex justify-end border-t border-plomo-100 px-5 py-4">
            <Button onClick={guardar} disabled={!items.length || (!reqId && items.some((i) => !i.nombre.trim() || !(i.cantidad > 0)))}>
              <FileCheck2 size={16} /> Guardar cotización
            </Button>
          </div>
        </Card>
      )}

      {!showRegistrar && (
      <Card id={QA_IDS.listaCotizaciones}>
        <CardHeader title="Cotizaciones registradas" subtitle="★ = menor precio del requerimiento" />
        <ListaDocs
          tipo="cotizaciones"
          filas={cotizaciones.map((c): FilaDoc => {
          return {
          id: c.id,
          fecha: c.fechaEmision,
          contraparte: c.proveedor,
          ref: (
            <>
              <span className="font-semibold text-fg">{c.numero}</span>
                <span className="ml-1.5 text-xs text-plomo-500">{c.reqNumero}</span>
                <span className="ml-2 inline-block align-middle"><Badge estado={c.estado} /></span>
            </>
          ),
          total: (
            <>
              {minPorReq[c.reqId] === c.total && <span className="mr-1 text-rojo">★</span>}
                {soles(c.total)}
            </>
          ),
          acciones: (
            <>
              <div className="flex gap-1">
                  <Button size="sm" variant="ghost" onClick={() => abrirDoc({ tipo: "COTI", id: c.id })}>
                    <Eye size={15} />
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => pdfCotizacion(c)}>
                    <FileText size={14} /> Ver PDF
                  </Button>
                  {c.estado === "REGISTRADA" && puedeOC(puedeEn) && (
                    <Button size="sm" onClick={() => onOC(c.id)}>
                      Generar OC
                    </Button>
                  )}
                </div>
            </>
          ),
          buscar: `${c.numero} ${c.reqNumero} ${c.ruc}`,
          tipoDoc: "COTI",
          estado: c.estado,
          };
        })}
        />
      </Card>
      )}
    </div>
  );
}

function Totales({ subtotal, igv, total = r2(subtotal + igv) }: { subtotal: number; igv: number; total?: number }) {
  return (
    <div className="flex justify-end px-5 py-3">
      <dl className="w-72 space-y-1 text-sm">
        <div className="flex justify-between text-plomo-600">
          <dt>{igv > 0 ? "Base imponible" : "Subtotal"}</dt>
          <dd>{soles(subtotal)}</dd>
        </div>
        <div className="flex justify-between text-plomo-600">
          <dt>IGV 18%</dt>
          <dd>{soles(igv)}</dd>
        </div>
        <div className="flex justify-between rounded-lg bg-azul-900 px-3 py-2 font-bold text-white">
          <dt>TOTAL</dt>
          <dd>{soles(total)}</dd>
        </div>
      </dl>
    </div>
  );
}

// =====================================================================
// ÓRDENES DE COMPRA
// =====================================================================
function Ordenes({
  rol,
  cotis,
  todasCotis,
  ordenes,
  reqs,
  preCoti,
  onFacturar,
  onIr,
  onVerCoti,
  servicio,
}: {
  rol: Rol;
  cotis: Cotizacion[];
  todasCotis: Cotizacion[];
  ordenes: OrdenCompra[];
  reqs: Requerimiento[];
  preCoti?: string;
  onFacturar: (id: string) => void;
  onIr: (tab: string) => void;
  /** Abre Cotizaciones con el REQ de la cotización elegida. */
  onVerCoti: (reqId: string) => void;
  /** Órdenes de servicio (misma lista, Tipo doc. OS) y lo que necesita su formulario. */
  servicio: { ordenes: OrdenServicio[]; reqs: Requerimiento[]; gastos: Factura[]; proveedores: Proveedor[]; preGasto?: string };
}) {
  const puedeEn = usePuedeEn(rol);
  const [bancarizar, setBancarizar] = useState<OrdenCompra | null>(null);
  const [editar, setEditar] = useState<OrdenCompra | null>(null);
  // Enlace desde Solicitudes de pago / avisos (?oc=ID): abre directo el registro de pago de esa OC (Williams 2026-12-15)
  const ocAbierta = useRef(false);
  useEffect(() => {
    if (ocAbierta.current || ordenes.length === 0) return;
    const id = new URLSearchParams(window.location.search).get("oc");
    if (!id) return;
    ocAbierta.current = true;
    const o = ordenes.find((x) => x.id === id);
    if (o && o.estado === "EMITIDA" && puedeEn("fac.pagar") && perfilPlanta(getSesion()) !== "logistica") {
      setBanc({ ...bancarizacionVacia(), caja: o.caja || CAJA_POR_DEFECTO });
      setBancarizar(o);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ordenes]);
  // Filtro por categoría de los productos de la OC (las OS son servicios: salen solo sin filtro)
  const [catOC, setCatOC] = useState("");
  useCatalogo();
  const catsOC = new Map(ordenes.map((o) => [o.id, categoriasDeItems(o.items)]));
  const facturasOC = useStore<Factura[]>(KEYS.FACTURAS, []);
  const [banc, setBanc] = useState<Bancarizacion>(bancarizacionVacia);
  const [cotiId, setCotiId] = useState(preCoti ?? "");
  const [fecha, setFecha] = useState(hoy());
  const [formaPago, setFormaPago] = useState<FormaPago>("CREDITO 30 DIAS");
  const [tiempo, setTiempo] = useState("");
  const [lugar, setLugar] = useState("");
  const [almacenIngreso, setAlmacenIngreso] = useState(ALMACEN_DEFECTO);
  const coti = cotis.find((c) => c.id === cotiId);
  // Documento del proveedor escaneado (Williams 2026-11-24): elige la cotización por RUC, compara el total y se adjunta
  const [archivosOC, setArchivosOC] = useState<ArchivoGasto[]>([]);
  const aplicarEscaneoOC = ({ datos, archivo }: ResultadoEscaneo) => {
    if (archivo) setArchivosOC((a) => [...a.filter((x) => x.tipo !== archivo.tipo), archivo]);
    if (datos.tipoElectronico === "GUIA") return;
    let elegida = coti;
    if (datos.ruc) {
      const delProv = cotis.filter((c) => c.ruc === datos.ruc);
      if (!delProv.length) toast(`No hay cotización pendiente del RUC ${datos.ruc}${rucSunat(datos.ruc) ? ` (${rucSunat(datos.ruc)!.razon_social})` : ""}. Elija la cotización a mano.`, "error");
      else if (!coti || coti.ruc !== datos.ruc) {
        // La del mismo total si hay varias; si no, la primera de ese proveedor
        elegida = delProv.find((c) => datos.total && Math.abs(c.total - datos.total) <= 0.5) ?? delProv[0];
        setCotiId(elegida.id);
        toast(`Cotización ${elegida.numero} de ${elegida.proveedor} seleccionada.`);
      }
    }
    if (elegida && datos.total && datos.moneda !== "USD" && Math.abs(elegida.total - datos.total) > 0.5)
      toast(`El total leído (${soles(datos.total)}) no coincide con la cotización ${elegida.numero} (${soles(elegida.total)}). Revise antes de emitir.`, "error");
  };
  // Solo TESORERÍA y CREADOR (oc.crear) emiten la OC; el resto ve el formulario en solo lectura.
  const habilitado = puedeOC(puedeEn);

  useEffect(() => {
    const sede = reqs.find((r) => r.id === coti?.reqId)?.sede;
    if (sede) setLugar(sede);
  }, [coti, reqs]);

  const competidoras = coti ? todasCotis.filter((c) => c.reqId === coti.reqId) : [];
  const minimo = competidoras.length ? Math.min(...competidoras.map((c) => c.total)) : 0;

  // Por defecto solo la lista; el formulario se abre con "Emitir OC" (o al venir de "Generar OC" con una cotización)
  const [showRegistrar, setShowRegistrar] = useState(!!preCoti);
  // Orden de Servicio: su propio formulario (al venir de "Generar OS" de un gasto se abre precargado)
  const [showOS, setShowOS] = useState(!!servicio.preGasto && !preCoti);
  const [enviando, setEnviando] = useState(false);
  const guardar = async () => {
    setEnviando(true);
    // Williams 2026-12-07: Logística solo emite la OC; el pago y su baucher los registra Finanzas
    const ok = await ejecutarAsync(async () => {
      const oc = await emitirOrdenCompra(
        { cotizacionId: cotiId, fecha, formaPago, tiempoEntrega: tiempo, lugarEntrega: lugar, almacenIngreso, ...(archivosOC.length ? { archivos: archivosOC } : {}) },
        null,
        rol
      );
      // Contable: DEBE 60 Compras + 40 IGV / HABER 42 Proveedores
      asientoOrdenCompra(oc, getSesion()?.usuario ?? String(rol));
      return oc;
    }, "Orden de compra emitida · asiento contable generado");
    setEnviando(false);
    if (ok) {
      setShowRegistrar(false);
      setCotiId("");
      setTiempo("");
      setArchivosOC([]);
    }
  };

  return (
    <div className="space-y-6">
      <QuickActions
        tab="ordenes"
        onIr={onIr}
        onBuscar={() => {
          setShowRegistrar(false);
          setShowOS(false);
        }}
        onNuevo={() => {
          setShowOS(false);
          setShowRegistrar(true);
        }}
        puedeCrear={habilitado}
        onVerCoti={coti ? () => onVerCoti(coti.reqId) : undefined}
      />
      {showRegistrar && (
      <Card id={QA_IDS.formOrden}>
        <CardHeader
          title="Emitir orden de compra"
          subtitle={habilitado ? "Se genera desde una COTIZACIÓN (no directamente desde el REQ)." : "Solo lectura: solo Tesorería y Creador pueden emitir órdenes de compra."}
          action={<CerrarForm onClick={() => setShowRegistrar(false)} />}
        />
        <fieldset disabled={!habilitado} className="min-w-0">
          <div className="px-5 pt-5">
            <EscanearGasto onLeido={aplicarEscaneoOC} modo="oc" />
            {archivosOC.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-2 text-xs">
                {archivosOC.map((a) => (
                  <span key={a.tipo} className="inline-flex items-center gap-1 rounded-full bg-plomo-100 px-2.5 py-1 font-medium text-fg">
                    <button type="button" onClick={() => abrirArchivo(a.dataUrl)} className="underline" title="Ver adjunto">
                      {a.tipo === "GUIA" ? "Guía" : a.tipo === "FACTURA" ? "Factura" : "Documento"}: {a.nombre}
                    </button>
                    <button type="button" onClick={() => setArchivosOC((x) => x.filter((y) => y.tipo !== a.tipo))} aria-label="Quitar adjunto" className="opacity-60 hover:opacity-100">
                      <X size={12} />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
          <div className="grid gap-4 p-5 md:grid-cols-3">
            <Field label="Cotización" className="md:col-span-3">
              <Select
                value={cotiId}
                onChange={(e) => setCotiId(e.target.value)}
                placeholder={cotis.length ? "Seleccione Nro de cotización…" : "No hay cotizaciones disponibles"}
                options={cotis.map((c) => ({ value: c.id, label: `${c.numero} · ${c.proveedor} · ${c.reqNumero} · ${soles(c.total)}` }))}
              />
              {coti && <EstadoRuc ruc={coti.ruc} />}
            </Field>
            <Field label="Fecha OC">
              <Input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
            </Field>
            <Field label="Forma de pago">
              <Select value={formaPago} onChange={(e) => setFormaPago(e.target.value as FormaPago)} options={FORMAS_PAGO.map((f) => ({ value: f, label: f }))} />
            </Field>
            <Field label="Tiempo de entrega">
              <Input value={tiempo} onChange={(e) => setTiempo(e.target.value)} placeholder="Ej: 5 días hábiles" />
            </Field>
            <Field label="Lugar de entrega" className="md:col-span-2">
              <Input value={lugar} onChange={(e) => setLugar(e.target.value)} />
            </Field>
            <Field label="Almacén de ingreso *" hint="Almacén registra el ingreso de los repuestos en este almacén">
              <Select value={almacenIngreso} onChange={(e) => setAlmacenIngreso(e.target.value)} options={ALMACENES.map((a) => ({ value: a, label: a }))} />
            </Field>
          </div>
        </fieldset>
        {coti && (
          <>
            {competidoras.length > 1 && coti.total > minimo && (
              <div className="mx-5 mb-3 flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
                <AlertTriangle size={16} /> Existe una cotización más barata para {coti.reqNumero} ({soles(minimo)}).
              </div>
            )}
            <Table head={["Producto", "Marca", "Cant.", "Und.", coti.preciosConIgv ? "P. Unit. (inc. IGV)" : "P. Unit. (sin IGV)", "Importe"]}>
              {coti.items.map((i) => (
                <tr key={i.itemReqId}>
                  <Td className="font-medium">{i.nombre}</Td>
                  <Td>{i.marca || "-"}</Td>
                  <Td>{i.cantidad}</Td>
                  <Td>{i.unidad}</Td>
                  <Td className="text-right">{soles(i.precioUnit)}</Td>
                  <Td className="text-right">{soles(i.subtotal)}</Td>
                </tr>
              ))}
            </Table>
            <Totales subtotal={coti.subtotal} igv={coti.igv} total={coti.total} />
          </>
        )}
        <div className="flex justify-end border-t border-plomo-100 px-5 py-4">
          <Button onClick={guardar} disabled={!habilitado || !cotiId || enviando}>
            <ShoppingBag size={16} /> {enviando ? "Emitiendo…" : "Emitir OC"}
          </Button>
        </div>
      </Card>
      )}

      {showOS && !showRegistrar && (
        <FormOrdenServicio
          rol={rol}
          reqs={servicio.reqs}
          gastos={servicio.gastos}
          proveedores={servicio.proveedores}
          ordenesServicio={servicio.ordenes}
          pre={{ gastoId: servicio.preGasto }}
          onClose={() => setShowOS(false)}
        />
      )}

      {!showRegistrar && !showOS && (
      <Card id={QA_IDS.listaOrdenes}>
        <CardHeader
          title="Órdenes de compra y de servicio"
          subtitle="Filtre por Tipo doc. (OC / OS) en Buscar / Filtrar."
          action={
            habilitado && (
              <Button size="sm" variant="secondary" onClick={() => setShowOS(true)}>
                <Wrench size={14} /> Generar OS desde Requerimiento/Gasto
              </Button>
            )
          }
        />
        <ListaDocs
          tipo="ordenes"
          extraActivos={catOC ? 1 : 0}
          filtrosExtra={<FiltroCategoria value={catOC} onChange={setCatOC} conteo={contarCategoriasDocs(Array.from(catsOC.values()))} />}
          filas={[...ordenes.filter((o) => docPasaCategoria(catsOC.get(o.id) ?? [], catOC)).map((o): FilaDoc => {
          return {
          id: o.id,
          fecha: o.fecha,
          contraparte: o.proveedor,
          ref: (
            <>
              <span className="font-semibold text-fg">{o.numero}</span>
                <span className="ml-1.5 text-xs text-plomo-500">{o.cotizacionNumero}</span>
                <span className="ml-2 inline-block align-middle"><Badge estado={o.estado} /></span>
                <EtiquetasCategorias categorias={catsOC.get(o.id) ?? []} />
            </>
          ),
          total: (
            <>
              {soles(o.total)}
            </>
          ),
          acciones: (
            <>
              <div className="flex gap-1">
                  <Button size="sm" variant="ghost" onClick={() => abrirDoc({ tipo: "OC", id: o.id })}>
                    <Eye size={15} />
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => pdfOrdenCompra(o)}>
                    <FileText size={14} /> Ver PDF
                  </Button>
                  {puedeOC(puedeEn) &&
                    (() => {
                      const bloqueo = motivoNoEditableOC(o, facturasOC);
                      return (
                        <span title={bloqueo ?? "Editar OC"}>
                          <Button size="sm" variant="ghost" disabled={!!bloqueo} onClick={() => setEditar(o)}>
                            <Pencil size={14} />
                          </Button>
                        </span>
                      );
                    })()}
                  {/* Williams 2026-12-07: Logística no bancariza. La OC la paga Finanzas (Solicitudes de pago) y vuelve como "pagada" */}
                  {o.estado === "EMITIDA" && puedeEn("fac.pagar") && perfilPlanta(getSesion()) !== "logistica" && (
                    <Button
                      size="sm"
                      variant="success"
                      onClick={() => {
                        setBanc({ ...bancarizacionVacia(), caja: o.caja || CAJA_POR_DEFECTO });
                        setBancarizar(o);
                      }}
                    >
                      Bancarizar
                    </Button>
                  )}
                  {/* Williams 2026-12-07: la factura la registra Logística (ingreso a almacén). Finanzas solo paga */}
                  {(o.estado === "BANCARIZADA" || (o.estado === "EMITIDA" && !requiereBancarizacion(o.total, o.ruc))) && puedeEn("fac.crear") && ["logistica", "soporte"].includes(perfilPlanta(getSesion()) ?? "") && (
                    <Button size="sm" onClick={() => onFacturar(o.id)}>
                      Registrar factura
                    </Button>
                  )}
                </div>
            </>
          ),
          buscar: `${o.numero} ${o.cotizacionNumero} ${o.reqNumero} ${o.ruc} ${o.formaPago} ${(catsOC.get(o.id) ?? []).join(" ")}`,
          tipoDoc: "OC",
          estado: o.estado,
          };
        }), ...(catOC ? [] : filasOrdenesServicio(servicio.ordenes, rol))].sort((a, b) => b.fecha.localeCompare(a.fecha))}
        />
      </Card>
      )}

      <Modal open={!!editar} onClose={() => setEditar(null)} title={`Editar · ${editar?.numero ?? ""}`} wide>
        {editar && <EditarOC key={editar.id} oc={editar} rol={rol} cotizaciones={todasCotis} onClose={() => setEditar(null)} />}
      </Modal>

      <Modal open={!!bancarizar} onClose={() => setBancarizar(null)} title={`Bancarización · ${bancarizar?.numero ?? ""}`}>
        {bancarizar && (
          <div className="space-y-4 text-sm">
            <p className="text-plomo-600">
              {bancarizar.proveedor} · <b className="text-fg">{soles(bancarizar.total)}</b>. Después de bancarizar se registra la factura y termina el proceso.
            </p>
            <FormBancarizacion value={banc} onChange={setBanc} obligatoria={requiereOperacion(bancarizar.total, false)} />
            <div className="flex justify-end gap-2 border-t border-plomo-100 pt-4">
              <Button variant="secondary" onClick={() => setBancarizar(null)}>
                Cancelar
              </Button>
              <Button
                variant="success"
                onClick={() => {
                  if (ejecutar(() => bancarizarOC(bancarizar.id, banc, rol), `${bancarizar.numero} bancarizada: ya puede registrar la factura`)) {
                    setBancarizar(null);
                    onFacturar(bancarizar.id);
                  }
                }}
              >
                Registrar bancarización
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

// =====================================================================
// EDITAR OC (solo sin factura ni pago)
// =====================================================================
function EditarOC({ oc, rol, cotizaciones, onClose }: { oc: OrdenCompra; rol: Rol; cotizaciones: Cotizacion[]; onClose: () => void }) {
  const puedeEn = usePuedeEn(rol);
  const [d, setD] = useState<EdicionOC>(() => ({
    fecha: oc.fecha.slice(0, 10),
    proveedor: oc.proveedor,
    ruc: oc.ruc,
    formaPago: oc.formaPago,
    tiempoEntrega: oc.tiempoEntrega,
    lugarEntrega: oc.lugarEntrega,
    cotizacionId: oc.cotizacionId,
    items: oc.items.map((i) => ({ ...i })),
  }));
  const [guardando, setGuardando] = useState(false);
  // Un solo equipo edita la OC a la vez (lib/bloqueos.ts)
  const bloqueo = useBloqueoSerie(oc.numero, "oc");
  const opcionesCoti = cotizaciones.filter((c) => c.id === oc.cotizacionId || c.estado !== "CON_OC");
  const coti = cotizaciones.find((c) => c.id === d.cotizacionId);
  // Mismo criterio que editarOrdenCompra: OC / cotización nuevas con IGV incluido; las anteriores sin IGV
  const cambiaCoti = d.cotizacionId !== oc.cotizacionId;
  const conIgvIncluido = cambiaCoti ? coti?.preciosConIgv === true : oc.preciosConIgv === true;
  const { subtotal, igv, total } = totalesLineas(d.items, cambiaCoti || oc.igv > 0, conIgvIncluido);
  const set = <K extends keyof EdicionOC>(k: K, v: EdicionOC[K]) => setD((x) => ({ ...x, [k]: v }));
  const setItem = (n: number, cambio: Partial<ItemPrecio>) => set("items", d.items.map((i, j) => (j === n ? { ...i, ...cambio } : i)));

  const elegirCoti = (id: string) => {
    const c = cotizaciones.find((x) => x.id === id);
    if (!c) return;
    // Otra cotización: se cargan su proveedor y productos
    setD((x) => ({ ...x, cotizacionId: id, proveedor: c.proveedor, ruc: c.ruc, items: c.items.map((i) => ({ ...i })) }));
  };

  const guardar = async () => {
    setGuardando(true);
    try {
      const nueva = await editarOrdenCompra(oc.id, d, rol);
      reasentarOrdenCompra(nueva, getSesion()?.usuario ?? String(rol));
      toast(`${oc.numero} actualizada`, "ok");
      onClose();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Error inesperado", "error");
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="space-y-4 text-sm">
      {bloqueo.mensaje && (
        <div className="rounded-xl border border-amber-300/60 bg-amber-500/10 px-3 py-2 font-semibold text-amber-600">
          🔒 {bloqueo.mensaje}. Podrá guardar cuando termine.
        </div>
      )}
      <div className="grid gap-3 md:grid-cols-3">
        <Field label="Cotización" className="md:col-span-2">
          <Select value={d.cotizacionId} onChange={(e) => elegirCoti(e.target.value)} options={opcionesCoti.map((c) => ({ value: c.id, label: `${c.numero} · ${c.proveedor} · ${soles(c.total)}` }))} />
        </Field>
        <Field label="Requerimiento">
          <Input value={coti?.reqNumero ?? oc.reqNumero} disabled />
        </Field>
        <Field label="Proveedor" className="md:col-span-2">
          <Input value={d.proveedor} onChange={(e) => set("proveedor", e.target.value)} />
        </Field>
        <Field label="RUC">
          <Input value={d.ruc} onChange={(e) => set("ruc", e.target.value.replace(/\D/g, "").slice(0, 11))} />
          <EstadoRuc ruc={d.ruc} />
        </Field>
        <Field label="Fecha OC">
          <Input type="date" value={d.fecha} onChange={(e) => set("fecha", e.target.value)} />
        </Field>
        <Field label="Forma de pago">
          <Select value={d.formaPago} onChange={(e) => set("formaPago", e.target.value as FormaPago)} options={FORMAS_PAGO.map((f) => ({ value: f, label: f }))} />
        </Field>
        <Field label="Tiempo de entrega">
          <Input value={d.tiempoEntrega} onChange={(e) => set("tiempoEntrega", e.target.value)} />
        </Field>
        <Field label="Lugar de entrega" className="md:col-span-3">
          <Input value={d.lugarEntrega} onChange={(e) => set("lugarEntrega", e.target.value)} />
        </Field>
      </div>

      <Table head={["Producto", "Cant.", "Und", "Marca", conIgvIncluido ? "P. unit (inc. IGV)" : "P. unit (sin IGV)", "Importe", ""]}>
        {d.items.map((i, n) => (
          <tr key={n}>
            <Td>
              <Input value={i.nombre} onChange={(e) => setItem(n, { nombre: e.target.value })} />
            </Td>
            <Td className="w-24">
              <Input type="number" min={0} step="any" value={i.cantidad} onChange={(e) => setItem(n, { cantidad: Number(e.target.value) })} />
            </Td>
            <Td className="w-24">
              <UnidadProducto nombre={i.nombre} value={i.unidad} onChange={(unidad) => setItem(n, { unidad })} modulo="Tesorería" />
            </Td>
            <Td className="w-28">
              <Input value={i.marca} onChange={(e) => setItem(n, { marca: e.target.value })} />
            </Td>
            <Td className="w-32">
              <Input type="number" min={0} step="0.01" value={i.precioUnit} onChange={(e) => setItem(n, { precioUnit: Number(e.target.value) })} />
            </Td>
            <Td className="text-right">{soles(r2(i.cantidad * i.precioUnit))}</Td>
            <Td>
              <Button size="sm" variant="ghost" disabled={d.items.length === 1} onClick={() => set("items", d.items.filter((_, j) => j !== n))}>
                <Trash2 size={14} />
              </Button>
            </Td>
          </tr>
        ))}
      </Table>
      <Button size="sm" variant="secondary" onClick={() => set("items", [...d.items, { itemReqId: uid(), nombre: "", cantidad: 1, unidad: "UND", marca: "", precioUnit: 0, subtotal: 0 }])}>
        <Plus size={14} /> Agregar producto
      </Button>
      <Totales subtotal={subtotal} igv={igv} total={total} />

      <div className="flex justify-end gap-2 border-t border-plomo-100 pt-4">
        <Button variant="secondary" onClick={onClose}>
          Cancelar
        </Button>
        <Button onClick={guardar} disabled={guardando || !bloqueo.libre}>
          <Pencil size={14} /> {guardando ? "Guardando…" : bloqueo.cargando ? "Verificando…" : "Guardar cambios"}
        </Button>
      </div>
    </div>
  );
}

// =====================================================================
// FACTURAS + DECLARACIÓN JURADA
// =====================================================================
function Facturas({
  rol,
  ocs,
  ordenes,
  facturas,
  preOc,
  onIr,
}: {
  rol: Rol;
  ocs: OrdenCompra[];
  ordenes: OrdenCompra[];
  facturas: Factura[];
  preOc?: string;
  onIr: (tab: string) => void;
}) {
  const puedeEn = usePuedeEn(rol);
  const [editGasto, setEditGasto] = useState<Factura | null>(null);
  const sesion = getSesion();
  const [modo, setModo] = useState<"FACTURA" | "DJ">("FACTURA");
  const [ocId, setOcId] = useState(preOc ?? "");
  const [numero, setNumero] = useState("");
  const [fecha, setFecha] = useState(hoy());
  const [venc, setVenc] = useState(hoy());
  // Total de la factura CON IGV incluido (Williams 2026-11-14): el sistema desglosa base e IGV
  const [totalFac, setTotalFac] = useState(0);
  // DJ
  const [dni, setDni] = useState("");
  const [vendedor, setVendedor] = useState("");
  const [motivoDJ, setMotivoDJ] = useState("");
  const [aprobador, setAprobador] = useState("");
  const [filtroPago, setFiltroPago] = useState("");
  const [pagarFac, setPagarFac] = useState<Factura | null>(null);
  const [cajaFac, setCajaFac] = useState(CAJA_POR_DEFECTO);
  const [bancFac, setBancFac] = useState<Bancarizacion>(bancarizacionVacia);
  const abrirPago = (f: Factura) => {
    setBancFac(bancarizacionVacia());
    setCajaFac(CAJA_POR_DEFECTO);
    setPagarFac(f);
  };

  const oc = ocs.find((o) => o.id === ocId);
  const { subtotal, igv } = desglosarIgv(totalFac);
  const difiere = oc && Math.abs(totalFac - oc.total) > 0.01;

  // Factura escaneada (Williams 2026-11-24): adjunto y total leído (manda sobre el total de la OC)
  const [archivosFac, setArchivosFac] = useState<ArchivoGasto[]>([]);
  const totalLeido = useRef<number | null>(null);
  useEffect(() => {
    if (oc) setTotalFac(totalLeido.current ?? oc.total);
  }, [oc]);
  useEffect(() => {
    if (oc) setVenc(sumarDias(fecha, diasCredito(oc.formaPago)));
  }, [oc, fecha]);
  const aplicarEscaneoFactura = ({ datos, archivo }: ResultadoEscaneo) => {
    if (archivo) setArchivosFac((a) => [...a.filter((x) => x.tipo !== archivo.tipo), archivo]);
    if (datos.tipoElectronico === "GUIA") return;
    if (datos.comprobante && datos.comprobante !== "FACTURA") toast("El documento no es una factura: aquí solo se registran facturas de una OC.", "error");
    if (datos.numero) setNumero(datos.numero);
    if (datos.fecha) setFecha(datos.fecha);
    if (datos.total && datos.moneda !== "USD") {
      totalLeido.current = datos.total;
      setTotalFac(datos.total);
    } else if (datos.moneda === "USD") toast("Factura en dólares: escriba el total en soles.", "error");
    if (datos.ruc && oc && datos.ruc !== oc.ruc) toast(`El RUC leído (${datos.ruc}) no es el de la OC (${oc.ruc}): revise que sea la OC correcta.`, "error");
  };

  const [enviando, setEnviando] = useState(false);
  const guardar = async () => {
    setEnviando(true);
    const ok =
      modo === "FACTURA"
        ? ejecutar(() => crearFactura({ ocId, numero, fecha, fechaVencimiento: venc, total: totalFac, ...(archivosFac.length ? { archivos: archivosFac } : {}) }, rol), "Factura registrada")
        : await ejecutarAsync(
            () => crearDeclaracionJurada({ ocId, fecha, dniVendedor: dni, nombreVendedor: vendedor, motivoSinComprobante: motivoDJ, aprobadoPor: aprobador }, rol),
            "Declaración jurada registrada"
          );
    setEnviando(false);
    if (ok) {
      setShowRegistrar(false);
      setOcId("");
      setNumero("");
      setDni("");
      setVendedor("");
      setMotivoDJ("");
      setArchivosFac([]);
      totalLeido.current = null;
    }
  };

  // Por defecto solo la lista; el formulario se abre con "Nueva Factura" (o al venir de "Facturar" con una OC)
  const [showRegistrar, setShowRegistrar] = useState(!!preOc);
  const ocsDJ = ocs.filter((o) => o.subtotal <= TOPE_DJ);
  const lista = facturas.filter((f) => !filtroPago || f.estadoPago === filtroPago);
  // Por pagar al proveedor: en gastos con detracción, el neto (la detracción va al Banco de la Nación)
  const porPagar = r2(facturas.filter((f) => f.estadoPago === "POR_PAGAR").reduce((a, f) => a + (f.netoPagar ?? f.total), 0));

  return (
    <div className="space-y-6">
      <QuickActions tab="factura" onIr={onIr} onBuscar={() => setShowRegistrar(false)} onNuevo={() => setShowRegistrar(true)} puedeCrear={puedeEn("fac.crear")} />
      {puedeEn("fac.crear") && showRegistrar && (
        <Card id={QA_IDS.formFactura}>
          <CardHeader
            title={modo === "FACTURA" ? "Registrar factura" : "Declaración jurada de compra"}
            subtitle={modo === "FACTURA" ? "Vinculada a una Orden de Compra. IGV y total se calculan automáticamente." : `Excepción: compras sin comprobante, tope ${soles(TOPE_DJ)}. Finanzas la genera y aprueba sin autorización de Gerencia.`}
            action={
              <div className="flex items-center gap-2">
                <div className="flex rounded-lg bg-plomo-100 p-0.5 text-sm">
                  {(["FACTURA", "DJ"] as const).map((m) => (
                    <button key={m} onClick={() => { setModo(m); setOcId(""); }} className={cn("rounded-md px-3 py-1.5 font-medium", modo === m ? "bg-surface shadow" : "text-plomo-500")}>
                      {m === "FACTURA" ? "Factura" : "Decl. Jurada"}
                    </button>
                  ))}
                </div>
                <CerrarForm onClick={() => setShowRegistrar(false)} />
              </div>
            }
          />
          <div className="grid gap-4 p-5 md:grid-cols-3">
            <Field label="Orden de compra" className="md:col-span-3">
              <Select
                value={ocId}
                onChange={(e) => setOcId(e.target.value)}
                placeholder={(modo === "FACTURA" ? ocs : ocsDJ).length ? "Seleccione Nro OC…" : "No hay OC pendientes de comprobante"}
                options={(modo === "FACTURA" ? ocs : ocsDJ).map((o) => ({ value: o.id, label: `${o.numero} · ${o.proveedor} · ${soles(o.total)} · ${o.formaPago}` }))}
              />
            </Field>
            {modo === "FACTURA" ? (
              <>
                <div className="md:col-span-3">
                  <EscanearGasto onLeido={aplicarEscaneoFactura} rol={rol} modo="factura" />
                  {archivosFac.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-2 text-xs">
                      {archivosFac.map((a) => (
                        <span key={a.tipo} className="inline-flex items-center gap-1 rounded-full bg-plomo-100 px-2.5 py-1 font-medium text-fg">
                          <button type="button" onClick={() => abrirArchivo(a.dataUrl)} className="underline" title="Ver adjunto">
                            {a.tipo === "GUIA" ? "Guía" : "Factura"}: {a.nombre}
                          </button>
                          <button type="button" onClick={() => setArchivosFac((x) => x.filter((y) => y.tipo !== a.tipo))} aria-label="Quitar adjunto" className="opacity-60 hover:opacity-100">
                            <X size={12} />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <Field label="Nro factura">
                  <Input value={numero} onChange={(e) => setNumero(e.target.value.toUpperCase())} placeholder="F001-00001234" />
                </Field>
                <Field label="Fecha emisión">
                  <Input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
                </Field>
                <Field label="Fecha vencimiento" hint={oc ? `Según forma de pago: ${oc.formaPago}` : undefined}>
                  <Input type="date" value={venc} onChange={(e) => setVenc(e.target.value)} />
                </Field>
                <Field label="Proveedor">
                  <Input value={oc ? `${oc.proveedor} (${oc.ruc})` : ""} disabled />
                  {oc && <EstadoRuc ruc={oc.ruc} />}
                </Field>
                <Field label="Total con IGV incluido" hint={difiere ? `⚠ Difiere de la OC (${soles(oc!.total)})` : undefined}>
                  <Input type="number" step="0.01" value={totalFac || ""} onChange={(e) => setTotalFac(parseFloat(e.target.value) || 0)} className={cn("text-right font-bold", difiere && "border-amber-400")} />
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Base imponible">
                    <Input value={soles(subtotal)} disabled className="text-right" />
                  </Field>
                  <Field label="IGV 18%">
                    <Input value={soles(igv)} disabled className="text-right" />
                  </Field>
                </div>
              </>
            ) : (
              <>
                {!puedeEn("dj.generar") && (
                  <div className="flex items-center gap-2 rounded-lg bg-plomo-100 px-3 py-2 text-sm text-azul-700 md:col-span-3">
                    <AlertTriangle size={16} /> Solo Finanzas / Tesorería puede generar una declaración jurada.
                  </div>
                )}
                <Field label="DNI vendedor">
                  <Input value={dni} maxLength={8} inputMode="numeric" onChange={(e) => setDni(e.target.value.replace(/\D/g, ""))} />
                </Field>
                <Field label="Nombre del vendedor" className="md:col-span-2">
                  <Input value={vendedor} onChange={(e) => setVendedor(e.target.value)} />
                </Field>
                <Field label="Fecha">
                  <Input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
                </Field>
                <Field label="Aprobado por" className="md:col-span-2" hint="Si lo deja vacío, queda su nombre.">
                  <Input value={aprobador} onChange={(e) => setAprobador(e.target.value)} placeholder={sesion?.nombreCompleto || sesion?.nombre || "Responsable de Finanzas"} />
                </Field>
                <Field label="Motivo (¿por qué no hay comprobante?)" className="md:col-span-3">
                  <Textarea value={motivoDJ} onChange={(e) => setMotivoDJ(e.target.value)} placeholder="Ej: compra en zona rural a persona natural sin RUC" />
                </Field>
                {oc && (
                  <p className="text-sm text-plomo-600 md:col-span-3">
                    Monto a declarar: <b>{soles(oc.subtotal)}</b> (sin IGV, sin crédito fiscal)
                  </p>
                )}
              </>
            )}
          </div>
          <div className="flex justify-end border-t border-plomo-100 px-5 py-4">
            <Button onClick={guardar} disabled={!ocId || enviando || (modo === "DJ" && !puedeEn("dj.generar"))}>
              <Receipt size={16} /> {modo === "FACTURA" ? "Registrar factura" : "Aprobar declaración jurada"}
            </Button>
          </div>
        </Card>
      )}

      {!showRegistrar && (
      <Card id={QA_IDS.listaFacturas}>
        <CardHeader
          title="Facturas y comprobantes"
          subtitle={`Total por pagar: ${soles(porPagar)}`}
        />
        <ListaDocs
          tipo="facturas"
          extraActivos={filtroPago ? 1 : 0}
          filtrosExtra={
            <Select
              value={filtroPago}
              onChange={(e) => setFiltroPago(e.target.value)}
              placeholder="Pago: todos"
              options={[
                { value: "POR_PAGAR", label: "Por pagar" },
                { value: "PAGADA", label: "Pagadas" },
              ]}
              className="w-40"
            />
          }
          filas={lista.map((f): FilaDoc => {
          const vencida = f.estadoPago === "POR_PAGAR" && f.fechaVencimiento < hoy();
          return {
          id: f.id,
          fecha: f.fecha,
          contraparte: f.proveedor,
          ref: (
            <>
              <span className="font-semibold text-fg">{f.numero}</span>
                  <span className="ml-1.5 text-xs text-plomo-500">{f.esGastoTesoreria ? f.codigo ?? "Gasto" : f.ocNumero}</span>
                  {/* El estado de pago sigue siendo el botón para pagar / revertir */}
                  <button
                    disabled={!puedeEn("fac.pagar")}
                    onClick={() => (f.estadoPago === "POR_PAGAR" ? abrirPago(f) : ejecutar(() => marcarPago(f.id, false, rol), `${f.numero} revertida a por pagar`))}
                    title={f.estadoPago === "POR_PAGAR" ? "Marcar como pagada (elegir caja)" : "Revertir a por pagar"}
                    className="ml-2 align-middle disabled:cursor-not-allowed"
                  >
                    <Badge estado={f.estadoPago} />
                  </button>
            </>
          ),
          total: (
            <>
              {soles(f.total)}
              {f.moneda === "USD" && (
                <span className="block text-[11px] font-normal text-plomo-500">
                  US$ {(f.totalUsd ?? 0).toFixed(2)} · T.C. {f.tipoCambio?.toFixed(3)}
                </span>
              )}
              {(f.notas ?? []).map((n) => (
                <span key={n.numero} className={cn("block text-[11px] font-normal", n.tipo === "CREDITO" ? "text-emerald-700" : "text-red-600")} title={n.motivo}>
                  {n.tipo === "CREDITO" ? "NC" : "ND"} {n.numero} {n.tipo === "CREDITO" ? "−" : "+"}
                  {soles(n.monto)}
                </span>
              ))}
            </>
          ),
          acciones: (
            <>
              <div className="flex gap-1">
                    <Button size="sm" variant="ghost" onClick={() => abrirDoc({ tipo: "FACTURA", id: f.id })} title="Ver">
                      <Eye size={15} />
                    </Button>
                    {(() => {
                      const p = permisoEditarGasto(f, sesion);
                      return (
                        <span className="tip" data-tip={p.ok ? "Editar" : p.motivo}>
                          <Button size="sm" variant="ghost" disabled={!p.ok} onClick={() => setEditGasto(f)} aria-label="Editar">
                            <Pencil size={15} />
                          </Button>
                        </span>
                      );
                    })()}
                    <Button size="sm" variant="secondary" onClick={() => pdfFactura(f, ordenes.find((o) => o.id === f.ocId))}>
                      <FileText size={14} /> PDF
                    </Button>
                    {(f.archivos ?? []).map((a) => (
                      <Button
                        key={a.tipo}
                        size="sm"
                        variant="ghost"
                        title={a.nombre}
                        onClick={() => abrirArchivo(a.dataUrl)}
                      >
                        <Upload size={14} /> {a.tipo === "GUIA" ? "Guía" : a.tipo === "COTIZACION" ? "Cotización" : "Adjunto"}
                      </Button>
                    ))}
                  </div>
            </>
          ),
          buscar: `${f.numero} ${f.ocNumero} ${f.codigo ?? ""} ${f.ruc} ${f.cotizacionProveedor ?? ""}`,
          tipoDoc: f.esGastoTesoreria ? "GASTO" : f.tipo === "DECLARACION_JURADA" ? "DJ" : "FACTURA",
          estado: f.estadoPago,
          subFecha: vencida ? <span className="font-semibold text-red-600">venció {fechaPE(f.fechaVencimiento)}</span> : undefined,
          };
        })}
        />
      </Card>
      )}

      {editGasto && <EditarGasto gasto={editGasto} rol={rol} onClose={() => setEditGasto(null)} />}

      <Modal open={!!pagarFac} onClose={() => setPagarFac(null)} title={`Pagar ${pagarFac?.numero ?? ""}`}>
        {pagarFac && (
          <div className="space-y-4 text-sm">
            <p className="text-plomo-600">
              {pagarFac.proveedor} · <b className="text-fg">{soles(pagarFac.netoPagar ?? pagarFac.total)}</b>
            </p>
            {requiereBancarizacion(pagarFac.netoPagar ?? pagarFac.total, pagarFac.ruc) ? (
              <>
                <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-800">
                  <b>Bancarización obligatoria:</b> el pago supera S/ {TOPE_BANCARIZACION.toLocaleString("es-PE")} o el proveedor tiene RUC.
                </p>
                <FormBancarizacion value={bancFac} onChange={setBancFac} obligatoria={requiereOperacion(montoDocumento(pagarFac.netoPagar ?? pagarFac.total, pagarFac.moneda, pagarFac.tipoCambio, pagarFac.totalUsd).monto, pagarFac.moneda === "USD")} />
              </>
            ) : (
              <SelectorCaja value={cajaFac} onChange={setCajaFac} />
            )}
            <div className="flex justify-end gap-2 border-t border-plomo-100 pt-4">
              <Button variant="secondary" onClick={() => setPagarFac(null)}>
                Cancelar
              </Button>
              <Button
                variant="success"
                onClick={() => {
                  const banc = requiereBancarizacion(pagarFac.netoPagar ?? pagarFac.total, pagarFac.ruc);
                  const caja = banc ? bancFac.caja : cajaFac;
                  if (ejecutar(() => marcarPago(pagarFac.id, true, rol, caja, banc ? bancFac : undefined), `${pagarFac.numero} pagada desde ${caja}`)) setPagarFac(null);
                }}
              >
                Marcar como pagada
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

// =====================================================================
// GUÍAS DE REMISIÓN (drag & drop)
// =====================================================================
function Guias({ rol, facturas, guias, preFac }: { rol: Rol; facturas: Factura[]; guias: Guia[]; preFac?: string }) {
  const puedeEn = usePuedeEn(rol);
  const [facId, setFacId] = useState(preFac ?? "");
  const [numero, setNumero] = useState("");
  const [fecha, setFecha] = useState(hoy());
  // url: vista previa local; ref: lo que se guarda (Storage "sb:..." o base64 si Storage lo rechaza)
  const [archivo, setArchivo] = useState<{ nombre: string; tipo: string; url: string; ref: string } | null>(null);
  const [subiendo, setSubiendo] = useState(false);
  const [drag, setDrag] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const fac = facturas.find((f) => f.id === facId);
  const observada = guias.find((g) => g.facturaId === facId && g.estado === "OBSERVADA");

  const cargar = (file: File | undefined) => {
    if (!file) return;
    if (!/^(image\/(png|jpe?g|webp)|application\/pdf)$/.test(file.type)) {
      toast("Formato no permitido. Use PDF, JPG, PNG o WEBP.", "error");
      return;
    }
    if (file.size > MAX_ARCHIVO) {
      toast(`El archivo pesa ${(file.size / 1048576).toFixed(1)} MB. Máximo 1.5 MB (comprima o escanee en menor resolución).`, "error");
      return;
    }
    setSubiendo(true);
    subirBaucher(file, "guia")
      .then(({ ref }) => setArchivo({ nombre: file.name, tipo: file.type, url: URL.createObjectURL(file), ref }))
      .catch((e) => toast((e as Error).message, "error"))
      .finally(() => setSubiendo(false));
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDrag(false);
    cargar(e.dataTransfer.files[0]);
  };

  const guardar = () => {
    const ok = ejecutar(
      () =>
        crearGuia(
          { facturaId: facId, numero, fecha, archivoNombre: archivo?.nombre ?? "", archivoTipo: archivo?.tipo ?? "", archivoDataUrl: archivo?.ref ?? "" },
          rol
        ),
      "Guía cargada. Almacén ya puede dar el visto bueno."
    );
    if (ok) {
      setFacId("");
      setNumero("");
      setArchivo(null);
    }
  };

  return (
    <div className="space-y-6">
      {puedeEn("guia.crear") && (
        <Card>
          <CardHeader title="Cargar guía de remisión" subtitle="Suba la guía escaneada (PDF o imagen) vinculada a la factura / OC." />
          <div className="grid gap-5 p-5 lg:grid-cols-2">
            <div className="space-y-4">
              <Field label="Factura / OC">
                <Select
                  value={facId}
                  onChange={(e) => setFacId(e.target.value)}
                  placeholder={facturas.length ? "Seleccione factura…" : "No hay facturas pendientes de guía"}
                  options={facturas.map((f) => ({ value: f.id, label: `${f.numero} · ${f.ocNumero} · ${f.proveedor}` }))}
                />
              </Field>
              {observada && (
                <div className="rounded-lg bg-orange-50 px-3 py-2 text-sm text-orange-800">
                  Guía {observada.numero} fue OBSERVADA por almacén: {observada.historial[observada.historial.length - 1]?.detalle}. Cargue la guía corregida.
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <Field label="Nro guía">
                  <Input value={numero} onChange={(e) => setNumero(e.target.value.toUpperCase())} placeholder="T001-000123" />
                </Field>
                <Field label="Fecha">
                  <Input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
                </Field>
              </div>
              {fac && (
                <p className="text-sm text-plomo-600">
                  Proveedor: <b>{fac.proveedor}</b> · Total factura: <b>{soles(fac.total)}</b>
                </p>
              )}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDrag(true);
                }}
                onDragLeave={() => setDrag(false)}
                onDrop={onDrop}
                onClick={() => inputRef.current?.click()}
                className={cn(
                  "flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-10 text-center transition",
                  drag ? "border-azul-900 bg-plomo-100" : "border-plomo-200 hover:border-slate-400 hover:bg-plomo-50"
                )}
              >
                <Upload size={28} className="text-slate-400" />
                <p className="text-sm font-medium text-slate-700">{archivo ? archivo.nombre : "Arrastre aquí la guía o haga clic"}</p>
                <p className="text-xs text-slate-400">PDF, JPG, PNG · máx. 1.5 MB</p>
                <input ref={inputRef} type="file" accept="application/pdf,image/*" className="hidden" onChange={(e) => cargar(e.target.files?.[0])} />
              </div>
            </div>
            <div className="min-h-[300px] overflow-hidden rounded-xl border border-plomo-200 bg-plomo-50">
              {!archivo ? (
                <div className="flex h-full items-center justify-center text-sm text-slate-400">Vista previa</div>
              ) : archivo.tipo.startsWith("image/") ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={archivo.url} alt="Vista previa guía" className="h-full max-h-[460px] w-full object-contain" />
              ) : (
                <iframe src={archivo.url} title="Vista previa guía" className="h-[460px] w-full" />
              )}
            </div>
          </div>
          <div className="flex justify-end gap-2 border-t border-plomo-100 px-5 py-4">
            {archivo && (
              <Button variant="secondary" onClick={() => setArchivo(null)}>
                Quitar archivo
              </Button>
            )}
            <Button onClick={guardar} disabled={!facId || !archivo || subiendo}>
              <Truck size={16} /> Guardar guía
            </Button>
          </div>
        </Card>
      )}

      <Card>
        <CardHeader title="Guías de remisión" />
        {guias.length === 0 ? (
          <div className="p-5">
            <Empty icon={<Truck size={28} />} text="Aún no se cargan guías" />
          </div>
        ) : (
          <Table head={["Nro guía", "Fecha", "Factura", "OC", "Archivo", "Estado", ""]}>
            {guias.map((g) => (
              <tr key={g.id} className="hover:bg-plomo-50">
                <Td className="font-semibold text-fg">{g.numero}</Td>
                <Td>{fechaPE(g.fecha)}</Td>
                <Td>{g.facturaNumero}</Td>
                <Td>{g.ocNumero}</Td>
                <Td className="max-w-[200px] truncate">{g.archivoNombre}</Td>
                <Td>
                  <Badge estado={g.estado} />
                </Td>
                <Td>
                  <Button size="sm" variant="secondary" onClick={() => abrirDoc({ tipo: "GUIA", id: g.id })}>
                    <Eye size={14} /> Ver
                  </Button>
                </Td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </div>
  );
}
