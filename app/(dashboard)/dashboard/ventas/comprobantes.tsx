"use client";

import { ListaDocs, type FilaDoc } from "@/components/ui/ListaDocs";
import { useEffect, useState } from "react";
import { Ban, FilePlus2, Send, Trash2, Truck } from "lucide-react";
import { Badge, Button, Card, CardHeader, Field, Input, Modal, Select, Textarea, cn, ejecutar, ejecutarAsync, toast } from "@/components/ui";
import { esSoporte, getSesion } from "@/lib/auth";
import { imprimirComprobanteVenta, pdfComprobanteVenta } from "@/lib/pdf";
import { KEYS, enSucursal, fechaPE, hoy, previewNumero, puede, r2, soles, uid, useRol, useStore } from "@/lib/storage";
import { guardarPrefillGuia, guiaDesdeComprobante } from "@/lib/guias";
import {
  SERIE,
  cotizacionAFacturar,
  getNotasPedido,
  despachoVacio,
  anularComprobante,
  eliminarComprobanteSoporte,
  eliminarBorrador,
  emitirComprobante,
  formaDeCondicion,
  guardarBorrador,
  lineaVacia,
  sumarDias,
  tipoLabel,
  totalesVenta,
  type DatosComprobante,
} from "@/lib/ventas";
import type { ComprobanteVenta, CotizacionVenta, FormaPagoVenta, LineaVenta, NotaPedido, OrdenDespacho, TipoComprobanteVenta } from "@/lib/types";
import { CUENTAS_COBRO, DatosDespachoForm, medioCobro, LineasEditor, SelectorCliente, TotalesVenta, useVentas } from "./comun";
import { enviarSunat, sunatValido, useSunat } from "@/lib/sunat";
import { AccionesSunat, EstadoSunatChip, ModalBaja, ModalNota } from "./sunat";
import { ArchivosSunat } from "./archivosSunat";
import { BotonesPdf } from "@/components/ventas/BotonesPdf";
import { getSucursalActual } from "@/lib/sucursalActual";

type Filtro = "TODOS" | TipoComprobanteVenta;

const datosVacios = (): DatosComprobante => ({
  tipo: "FACTURA",
  fecha: hoy(),
  clienteId: "",
  items: [lineaVacia()],
  conIgv: true,
  preciosConIgv: true,
  descuento: 0,
  formaPago: "CONTADO",
  condPagoId: "",
  diasCredito: 0,
  nCuotas: 2,
  inicial: 0,
  lugarEntrega: "",
  despacho: despachoVacio(),
});

export function Comprobantes({ preNp, onListo, nuevoPedido = 0, soloConsulta = false }: { /** Registro de Ventas de Contabilidad: ver e imprimir, sin emitir ni anular. */ soloConsulta?: boolean; preNp?: string; onListo: () => void; /** Sube con "Emitir Nuevo" de la isla: abre el formulario. */ nuevoPedido?: number }) {
  const [rol] = useRol();
  const comprobantes = useStore<ComprobanteVenta[]>(KEYS.COMPROBANTES, []);
  const notas = useStore<NotaPedido[]>(KEYS.NOTAS_PEDIDO, []);
  // Se suscribe a los despachos: al emitir se genera la OD y su lista debe estar cargada
  useStore<OrdenDespacho[]>(KEYS.DESPACHOS, []);
  const { clientes, condiciones, stock } = useVentas();
  const [filtro, setFiltro] = useState<Filtro>("TODOS");
  const [form, setForm] = useState<DatosComprobante | null>(null);
  const [borradorId, setBorradorId] = useState<string | undefined>();
  const [cobro, setCobro] = useState<{ medio: "CAJA" | "BANCO"; cuenta: string }>({ medio: medioCobro(CUENTAS_COBRO[0]), cuenta: CUENTAS_COBRO[0] });
  const [anular, setAnular] = useState<ComprobanteVenta | null>(null);
  const [eliminar, setEliminar] = useState<ComprobanteVenta | null>(null);
  const [pinEliminar, setPinEliminar] = useState("");
  const [motivo, setMotivo] = useState("");
  const [enviando, setEnviando] = useState(false);
  const sunat = useSunat();
  const [nota, setNota] = useState<ComprobanteVenta | null>(null);
  const [baja, setBaja] = useState<ComprobanteVenta | null>(null);
  const habilitado = !soloConsulta && puede(rol, "venta.gestionar");
  const vendedor = getSesion()?.usuario ?? "";
  const aprobadas = notas.filter((n) => n.estado === "APROBADA" && !(enSucursal() && n.comprobanteId));
  // Secocha (Williams 2026-12-08): un comprobante puede juntar varias NP aprobadas y cotizaciones vigentes
  // del mismo cliente que aún no se facturaron. Las cotizaciones pasan a NP aprobada (descuentan stock) al emitir.
  const secocha = enSucursal();
  const cotizaciones = useStore<CotizacionVenta[]>(KEYS.COTIZACIONES_SEC, []);
  const [cotsSel, setCotsSel] = useState<string[]>([]);
  const idsNP = (f: DatosComprobante): string[] => (f.npIds?.length ? f.npIds : f.npId ? [f.npId] : []);
  /** Líneas de varias NP / cotizaciones juntas (cada línea con id nuevo). */
  const lineasDe = (docs: { items: LineaVenta[] }[]): LineaVenta[] => docs.flatMap((d) => d.items.map((l) => ({ ...l, id: uid() })));
  /** Arma el comprobante con las NP elegidas (la primera fija cliente y condición) y las cotizaciones marcadas. */
  const conVarias = (ids: string[], cots: string[], base: DatosComprobante, fuente: NotaPedido[] = notas): DatosComprobante => {
    const nps = ids.map((id) => fuente.find((n) => n.id === id)).filter((n): n is NotaPedido => !!n);
    const cs = cots.map((id) => cotizaciones.find((c) => c.id === id)).filter((c): c is CotizacionVenta => !!c);
    if (nps.length <= 1 && !cs.length) return nps.length ? desdeNP(nps[0].id, base, fuente) : { ...base, npId: undefined, npIds: undefined };
    const primera = nps[0] ? desdeNP(nps[0].id, base, fuente) : { ...base, clienteId: cs[0].clienteId, condPagoId: base.condPagoId || cs[0].condPagoId };
    return {
      ...primera,
      npId: nps[0]?.id,
      npIds: nps.length > 1 ? nps.map((n) => n.id) : undefined,
      items: lineasDe([...nps, ...cs]),
      descuento: r2([...nps, ...cs].reduce((a, d) => a + (d.descuento || 0), 0)),
      preciosConIgv: [...nps, ...cs].every((d) => d.preciosConIgv === true),
    };
  };

  const desdeNP = (npId: string, base: DatosComprobante, fuente: NotaPedido[] = notas): DatosComprobante => {
    const np = fuente.find((n) => n.id === npId);
    if (!np) return { ...base, npId: undefined, npIds: undefined };
    const cliente = clientes.find((c) => c.id === np.clienteId);
    const cond = condiciones.find((c) => c.id === np.condPagoId);
    return {
      ...base,
      npId,
      npIds: undefined,
      tipo: cliente?.tipoDoc === "RUC" ? "FACTURA" : "BOLETA",
      clienteId: np.clienteId,
      items: np.items.map((l) => ({ ...l })),
      conIgv: cliente?.tipoDoc === "RUC" ? true : np.conIgv,
      preciosConIgv: np.preciosConIgv === true, // mismos precios que la NP (las anteriores, sin IGV)
      descuento: np.descuento,
      condPagoId: np.condPagoId,
      // Los días que se pactaron en la nota de pedido (crédito / personalizado)
      formaPago: formaDeCondicion(cond, np.diasCredito ?? cond?.dias ?? 0),
      diasCredito: np.diasCredito ?? cond?.dias ?? 0,
      lugarEntrega: np.lugarObra,
    };
  };

  // Facturar desde una Nota de Pedido aprobada (botón Facturar)
  useEffect(() => {
    if (preNp && habilitado) {
      setBorradorId(undefined);
      setCotsSel([]);
      setForm(desdeNP(preNp, datosVacios()));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preNp]);

  // "Emitir Nuevo" de la isla de Ventas
  useEffect(() => {
    if (nuevoPedido > 0 && habilitado) {
      setBorradorId(undefined);
      setForm(datosVacios());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nuevoPedido]);

  const npConOD = form?.npId ? notas.find((n) => n.id === form.npId && n.odId) : undefined;
  const t = form ? totalesVenta(form.items, form.tipo === "FACTURA" ? true : form.conIgv, form.descuento, form.preciosConIgv !== false) : null;
  const cond = condiciones.find((c) => c.id === form?.condPagoId);

  const elegirCondicion = (id: string) => {
    if (!form) return;
    const c = condiciones.find((x) => x.id === id);
    const forma: FormaPagoVenta = formaDeCondicion(c);
    setForm({
      ...form,
      condPagoId: id,
      formaPago: forma === "CONTADO" ? "CONTADO" : form.formaPago === "CREDITO_CUOTAS" ? "CREDITO_CUOTAS" : "CREDITO",
      diasCredito: c?.dias ?? 0,
      inicial: c && t ? r2((t.total * c.porcentajeInicial) / 100) : 0,
    });
  };

  const cerrar = () => {
    setForm(null);
    setCotsSel([]);
    setBorradorId(undefined);
    onListo();
  };

  const accion = async (emitir: boolean) => {
    if (!form) return;
    setEnviando(true);
    let emitido: ComprobanteVenta | undefined;
    const ok = emitir
      ? await ejecutarAsync(
          async () => {
            // Cotizaciones marcadas: pasan a NP aprobada (descuenta stock) y se juntan con las NP elegidas
            let datos = form;
            if (secocha && cotsSel.length) {
              const nuevas: string[] = [];
              for (const id of cotsSel) nuevas.push((await cotizacionAFacturar(id, vendedor, rol)).id);
              setCotsSel([]);
              const ids = [...idsNP(form), ...nuevas];
              datos = { ...conVarias(ids, [], form, getNotasPedido()), tipo: form.tipo, fecha: form.fecha, condPagoId: form.condPagoId, formaPago: form.formaPago, diasCredito: form.diasCredito, nCuotas: form.nCuotas, inicial: form.inicial, lugarEntrega: form.lugarEntrega };
              setForm(datos);
            }
            const c = await emitirComprobante(datos, vendedor, rol, cobro, borradorId);
            emitido = c;
            if (enSucursal()) guardarPrefillGuia(guiaDesdeComprobante(c)); // Secocha: la guía sale del comprobante
          },
          enSucursal() ? `Comprobante emitido en ${getSucursalActual().nombre}: ahora emita la guía de remisión` : "Comprobante emitido: asiento contable y orden de despacho generados"
        )
      : secocha && cotsSel.length
        ? (toast("Las cotizaciones se juntan al emitir: emita el comprobante o quite las cotizaciones para guardar el borrador.", "error"), false)
        : ejecutar(() => guardarBorrador(form, vendedor, rol, borradorId), "Borrador guardado");
    setEnviando(false);
    if (ok) cerrar();
    // Facturación electrónica: se envía a SUNAT apenas se emite (si falla, queda el botón "Enviar SUNAT")
    if (emitido) {
      const c = emitido;
      try {
        const r = await enviarSunat(c, rol);
        if (sunatValido(r.estado)) toast(`${c.numero}: ${r.descripcion || "aceptado por SUNAT"}`, "ok");
        else toast(`${c.numero}: ${r.estado} ${r.codigo ?? ""} ${r.descripcion ?? ""}`.trim(), "error");
      } catch (e) {
        toast(`${c.numero} emitido, pero no se envió a SUNAT: ${e instanceof Error ? e.message : e}`, "error");
      } finally {
        sunat.recargar();
      }
    }
  };

  const abrirBorrador = (c: ComprobanteVenta) => {
    setBorradorId(c.id);
    setForm({
      tipo: c.tipo === "BOLETA" ? "BOLETA" : "FACTURA",
      fecha: c.fecha,
      clienteId: c.clienteId,
      npId: c.npId,
      npIds: c.npIds,
      items: c.items,
      conIgv: c.conIgv,
      preciosConIgv: c.preciosConIgv === true,
      descuento: c.descuento,
      formaPago: c.formaPago,
      condPagoId: c.condPagoId,
      diasCredito: c.diasCredito,
      nCuotas: c.cuotas.length || 2,
      inicial: c.inicial,
      lugarEntrega: c.lugarEntrega,
      despacho: c.despacho ?? despachoVacio(),
    });
  };

  const lista = comprobantes.filter((c) => filtro === "TODOS" || c.tipo === filtro);

  return (
    <Card>
      <CardHeader
        title="Comprobantes de venta"
        subtitle={soloConsulta ? "Registro de Ventas, solo consulta: los comprobantes los emite Comercial." : "Al emitir: asiento contable + Orden de Despacho en Almacén + cobro (contado) o Cuentas por Cobrar (crédito)."}
        action={
          habilitado && (
            <Button variant="warning" onClick={() => { setBorradorId(undefined); setForm(datosVacios()); }}>
              <FilePlus2 size={16} /> Nuevo comprobante
            </Button>
          )
        }
      />
      <div className="flex flex-wrap gap-1 border-b border-plomo-100 px-5 py-2">
        {(["TODOS", "FACTURA", "BOLETA", "NOTA_CREDITO", "NOTA_DEBITO"] as Filtro[]).map((f) => (
          <button
            key={f}
            onClick={() => setFiltro(f)}
            className={cn("rounded-md px-3 py-1.5 text-sm font-medium", filtro === f ? "bg-azul-900 text-white" : "text-plomo-600 hover:bg-plomo-100")}
          >
            {f === "TODOS" ? "Todos" : tipoLabel[f]}
          </button>
        ))}
      </div>
      <ListaDocs
          tipo="ventas"
          filas={lista.map((c): FilaDoc => {
          return {
          id: c.id,
          fecha: c.fecha,
          contraparte: c.cliente,
          ref: (
            <>
              <span className="font-semibold text-fg">{c.numero || <span className="text-slate-400">{c.serie}-(borrador)</span>}</span>
              {c.npNumero && <span className="ml-1.5 text-xs text-plomo-500">{c.npNumero}</span>}
              <span className="ml-2 inline-block align-middle"><Badge estado={c.estado} /></span>
              <EstadoSunatChip c={c} f={sunat.filas[c.id]} />
              {c.ref && <span className="ml-1.5 text-xs text-plomo-500">modifica {c.ref.numero}</span>}
            </>
          ),
          total: (
            <>
              {soles(c.total)}
              {c.estado === "EMITIDO" && c.saldo > 0 && <p className="text-[11px] font-semibold text-red-600">saldo {soles(c.saldo)}</p>}
            </>
          ),
          acciones: (
            <>
              <div className="flex flex-wrap gap-1">
                <BotonesPdf numero={c.numero || "borrador"} ver={(t) => pdfComprobanteVenta(c, t)} imprimir={(t) => imprimirComprobanteVenta(c, t)} />
                <ArchivosSunat c={c} />
                {habilitado && c.estado === "BORRADOR" && (
                  <>
                    <Button size="sm" variant="warning" onClick={() => abrirBorrador(c)}>
                      <Send size={14} /> Emitir
                    </Button>
                    <Button size="sm" variant="ghost" title="Eliminar borrador" onClick={() => confirm("¿Eliminar el borrador?") && ejecutar(() => eliminarBorrador(c.id), "Borrador eliminado")}>
                      <Trash2 size={14} className="text-red-600" />
                    </Button>
                  </>
                )}
                {!soloConsulta && esSoporte(getSesion()) && (
                  <Button size="sm" variant="ghost" title="Eliminar (SOPORTE, con PIN): revierte stock, cobros y asientos" onClick={() => { setPinEliminar(""); setEliminar(c); }}>
                    <Trash2 size={14} className="text-red-600" />
                  </Button>
                )}
                <AccionesSunat c={c} f={sunat.filas[c.id]} rol={rol} habilitado={habilitado} onNota={setNota} onBaja={setBaja} recargar={sunat.recargar} />
                {habilitado && c.estado === "EMITIDO" && !sunatValido(sunat.filas[c.id]?.estado ?? c.estadoSunat) && sunat.filas[c.id]?.estado !== "ENVIADO" && (
                  <Button size="sm" variant="ghost" title="Anular (solo comprobantes que SUNAT no aceptó)" onClick={() => { setMotivo(""); setAnular(c); }}>
                    <Ban size={14} className="text-red-600" />
                  </Button>
                )}
              </div>
            </>
          ),
          buscar: `${c.numero ?? ""} ${c.serie} ${c.npNumero ?? ""} ${c.clienteDoc}`,
          tipoDoc: c.tipo,
          estado: c.estado,
          };
        })}
        />

      <Modal open={!!form} onClose={cerrar} title={borradorId ? "Emitir comprobante (borrador)" : "Nuevo comprobante"} wide>
        {form && t && (
          <div className="space-y-4">
            <div className="grid gap-3 md:grid-cols-4">
              <Field label="Tipo *">
                <Select
                  value={form.tipo}
                  onChange={(e) => setForm({ ...form, tipo: e.target.value as "FACTURA" | "BOLETA", clienteId: "" })}
                  options={[{ value: "FACTURA", label: "Factura" }, { value: "BOLETA", label: "Boleta de venta" }]}
                />
              </Field>
              <Field label="Serie / número" hint="Correlativo automático al emitir">
                <Input value={previewNumero(SERIE[form.tipo])} disabled />
              </Field>
              <Field label="Fecha emisión">
                <Input type="date" value={form.fecha} onChange={(e) => setForm({ ...form, fecha: e.target.value })} />
              </Field>
              <Field label="Nota de pedido vinculada">
                <Select
                  value={form.npId ?? ""}
                  onChange={(e) => {
                    setCotsSel([]);
                    setForm(e.target.value ? desdeNP(e.target.value, form) : { ...form, npId: undefined, npIds: undefined });
                  }}
                  placeholder="(sin NP — creación libre)"
                  options={aprobadas.map((n) => ({ value: n.id, label: `${n.numero} · ${n.cliente} · ${soles(n.total)}` }))}
                />
              </Field>
              <Field label={form.tipo === "FACTURA" ? "Cliente (solo RUC) *" : "Cliente *"} className="md:col-span-2">
                <SelectorCliente clientes={clientes} value={form.clienteId} onChange={(id) => setForm({ ...form, clienteId: id })} soloRuc={form.tipo === "FACTURA"} />
              </Field>
              <Field label="Lugar de entrega" className="md:col-span-2">
                <Input value={form.lugarEntrega} onChange={(e) => setForm({ ...form, lugarEntrega: e.target.value })} placeholder="Para la orden de despacho" />
              </Field>
              <Field label="Condición de pago *">
                <Select value={form.condPagoId} onChange={(e) => elegirCondicion(e.target.value)} placeholder="Seleccione…" options={condiciones.filter((c) => c.activo).map((c) => ({ value: c.id, label: c.nombre }))} />
              </Field>
              <Field label="Forma de pago">
                <Select
                  value={form.formaPago}
                  onChange={(e) => setForm({ ...form, formaPago: e.target.value as FormaPagoVenta })}
                  options={[
                    { value: "CONTADO", label: "Contado" },
                    { value: "CREDITO", label: "Crédito" },
                    { value: "CREDITO_CUOTAS", label: "Crédito en cuotas" },
                  ]}
                />
              </Field>
              {form.formaPago !== "CONTADO" && (
                <>
                  <Field label="Días de crédito" hint={cond?.contraentrega ? "Contraentrega: 0 = al entregar" : undefined}>
                    <Input type="number" min={0} value={form.diasCredito || ""} onChange={(e) => setForm({ ...form, diasCredito: parseInt(e.target.value) || 0 })} />
                  </Field>
                  <Field label="Vencimiento">
                    <Input value={fechaPE(sumarDias(form.fecha, form.diasCredito))} disabled />
                  </Field>
                  <Field label="Inicial S/" hint={cond?.porcentajeInicial ? `${cond.porcentajeInicial}% según la condición` : undefined}>
                    <Input type="number" min={0} step="0.01" value={form.inicial || ""} onChange={(e) => setForm({ ...form, inicial: parseFloat(e.target.value) || 0 })} />
                  </Field>
                  {form.formaPago === "CREDITO_CUOTAS" && (
                    <Field label="N° de cuotas" hint={`${soles(r2((t.total - form.inicial) / Math.max(form.nCuotas, 1)))} c/u aprox.`}>
                      <Input type="number" min={2} value={form.nCuotas || ""} onChange={(e) => setForm({ ...form, nCuotas: parseInt(e.target.value) || 0 })} />
                    </Field>
                  )}
                </>
              )}
              {(form.formaPago === "CONTADO" || form.inicial > 0) && (
                <Field label={form.formaPago === "CONTADO" ? "Cobro al contado en" : "Inicial cobrada en"}>
                  <Select
                    value={cobro.cuenta}
                    onChange={(e) => setCobro({ cuenta: e.target.value, medio: medioCobro(e.target.value) })}
                    options={CUENTAS_COBRO.map((c) => ({ value: c, label: c }))}
                  />
                </Field>
              )}
            </div>
            {npConOD ? (
              <div className="flex items-center gap-2 rounded-xl border border-plomo-200 bg-plomo-50 px-4 py-3 text-sm text-fg">
                <Truck size={16} /> Despacho: la orden <b>{npConOD.odNumero}</b> se generó al aprobar {npConOD.numero} y queda vinculada a este comprobante.
              </div>
            ) : (
              <DatosDespachoForm
                value={form.despacho ?? despachoVacio()}
                onChange={(despacho) => setForm({ ...form, despacho })}
                direccionCliente={(() => {
                  const c = clientes.find((x) => x.id === form.clienteId);
                  return form.lugarEntrega || c?.direccionesEntrega[0] || c?.direccionFiscal || "";
                })()}
              />
            )}
            {secocha && form.clienteId && (() => {
              const elegidas = idsNP(form);
              const npsCliente = aprobadas.filter((n) => n.clienteId === form.clienteId);
              const cotsCliente = cotizaciones.filter((c) => c.estado === "VIGENTE" && c.clienteId === form.clienteId);
              if (npsCliente.length + cotsCliente.length < 2 && !cotsSel.length && elegidas.length < 2) return null;
              const marcarNP = (id: string, si: boolean) => setForm(conVarias(si ? [...elegidas, id] : elegidas.filter((x) => x !== id), cotsSel, form));
              const marcarCot = (id: string, si: boolean) => {
                const cots = si ? [...cotsSel, id] : cotsSel.filter((x) => x !== id);
                setCotsSel(cots);
                setForm(conVarias(elegidas, cots, form));
              };
              return (
                <fieldset className="rounded-lg border border-plomo-200 p-3">
                  <legend className="px-1 text-xs font-semibold uppercase text-plomo-600">Facturar juntas (mismo cliente, aún sin facturar)</legend>
                  <div className="grid gap-1 text-sm md:grid-cols-2">
                    {npsCliente.map((n) => (
                      <label key={n.id} className="flex items-center gap-2">
                        <input type="checkbox" checked={elegidas.includes(n.id)} onChange={(e) => marcarNP(n.id, e.target.checked)} />
                        Nota de pedido {n.numero} · {fechaPE(n.fecha)} · {soles(n.total)}
                      </label>
                    ))}
                    {cotsCliente.map((c) => (
                      <label key={c.id} className="flex items-center gap-2">
                        <input type="checkbox" checked={cotsSel.includes(c.id)} onChange={(e) => marcarCot(c.id, e.target.checked)} />
                        Cotización {c.numero} · {fechaPE(c.fecha)} · {soles(c.total)}
                      </label>
                    ))}
                  </div>
                  <p className="mt-2 text-xs text-plomo-500">
                    Las líneas de todas se suman en este comprobante. Al emitir, cada cotización marcada pasa a nota de pedido aprobada (descuenta stock) y todas quedan FACTURADAS con
                    este número.
                  </p>
                </fieldset>
              );
            })()}
            <LineasEditor items={form.items} onChange={(items) => setForm({ ...form, items })} stock={stock} preciosConIgv={form.preciosConIgv !== false} tipoPrecio={clientes.find((c) => c.id === form.clienteId)?.tipoPrecio} />
            <div className="flex flex-wrap items-start gap-4">
              <div className="space-y-3">
                {form.tipo === "BOLETA" ? (
                  <label className="flex items-center gap-2 text-sm text-slate-700">
                    <input type="checkbox" checked={form.conIgv} onChange={(e) => setForm({ ...form, conIgv: e.target.checked })} /> Boleta con IGV 18 %
                  </label>
                ) : (
                  <p className="text-sm text-plomo-600">Factura: operación gravada, IGV 18 %.</p>
                )}
                <Field label="Descuento S/">
                  <Input type="number" min={0} step="0.01" value={form.descuento || ""} onChange={(e) => setForm({ ...form, descuento: parseFloat(e.target.value) || 0 })} className="w-40" />
                </Field>
              </div>
              <TotalesVenta items={form.items} conIgv={form.tipo === "FACTURA" ? true : form.conIgv} descuento={form.descuento} preciosConIgv={form.preciosConIgv !== false} />
            </div>
            <p className="rounded-lg bg-sky-50 px-3 py-2 text-xs text-sky-900">
              Facturación electrónica: al emitir, el ERP genera el XML UBL 2.1, lo firma con el certificado digital y lo envía a SUNAT; la constancia (CDR) queda guardada con el comprobante.
            </p>
            <div className="flex flex-wrap justify-end gap-2 border-t border-plomo-100 pt-4">
              <Button variant="secondary" onClick={cerrar}>
                Cancelar
              </Button>
              <Button variant="secondary" onClick={() => accion(false)} disabled={enviando}>
                Guardar borrador
              </Button>
              <Button variant="warning" onClick={() => accion(true)} disabled={enviando}>
                <Send size={16} /> {enviando ? "Emitiendo…" : "Guardar y emitir"}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={!!anular} onClose={() => setAnular(null)} title={`Anular ${anular?.numero ?? ""}`}>
        <p className="mb-3 text-sm text-plomo-600">Se anula también su orden de despacho (si aún no se despachó) y se registra el asiento de reversión. Los cobros ya registrados no se revierten.</p>
        <Field label="Motivo">
          <Textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} autoFocus />
        </Field>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setAnular(null)}>
            Cancelar
          </Button>
          <Button variant="danger" onClick={() => anular && ejecutar(() => anularComprobante(anular.id, motivo, rol), `${anular.numero} anulado`) && setAnular(null)}>
            Anular comprobante
          </Button>
        </div>
      </Modal>
      <Modal open={!!eliminar} onClose={() => setEliminar(null)} title={`Eliminar ${eliminar?.numero ?? ""}`}>
        <p className="mb-3 text-sm text-plomo-600">Se elimina el comprobante y se revierte: cobros (con su asiento), stock de sus despachos (vuelve al almacén) y el asiento de venta. La NP vuelve a APROBADA. Solo SOPORTE, con la clave.</p>
        <Field label="PIN de validación (SOPORTE) *">
          <Input type="password" value={pinEliminar} onChange={(e) => setPinEliminar(e.target.value)} />
        </Field>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setEliminar(null)}>
            Cancelar
          </Button>
          <Button variant="danger" onClick={() => eliminar && ejecutar(() => eliminarComprobanteSoporte(eliminar.id, pinEliminar, rol), `${eliminar.numero} eliminado`) && (setEliminar(null), setPinEliminar(""))}>
            Eliminar comprobante
          </Button>
        </div>
      </Modal>
      <ModalNota origen={nota} onClose={() => setNota(null)} rol={rol} vendedor={vendedor} recargar={sunat.recargar} />
      <ModalBaja c={baja} onClose={() => setBaja(null)} rol={rol} recargar={sunat.recargar} />
    </Card>
  );
}

