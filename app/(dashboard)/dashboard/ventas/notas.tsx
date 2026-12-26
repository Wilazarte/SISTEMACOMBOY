"use client";

import { FiltrosPlegables } from "@/components/ui/BotonFiltros";
import { ListaDocs, type FilaDoc } from "@/components/ui/ListaDocs";
import { useState } from "react";
import { CampoAdjuntoOperacion } from "@/components/operacion/CampoAdjuntoOperacion";
import { esCuentaDolares, requiereOperacion } from "@/lib/operacion";
import type { AdjuntoOperacion } from "@/lib/types";
import { Ban, Banknote, Calculator, CalendarClock, Check, Copy, FileCheck2, FileText, Pencil, Plus, Receipt, Trash2, Truck } from "lucide-react";
import { Badge, Button, Card, CardHeader, Field, Input, Modal, Select, Table, Td, Textarea, ejecutar, ejecutarAsync } from "@/components/ui";
import { esSoporte, getSesion } from "@/lib/auth";
import { pdfCotizacionSec, pdfNotaPedido } from "@/lib/pdf";
import { codigoDesdeNumero } from "@/lib/utils/codigos";
import { KEYS, enSucursal, fechaPE, hoy, puede, soles, useRol, useStore } from "@/lib/storage";
import { registrarCobroNP, TIPOS_COMPROBANTE_EXTERNO, npPorCobrar, saldoNP, costosDeNP, guardarCostosNP, totalCostos, anularNP, eliminarNPSoporte, aprobarNP, aprobarNPSinDespacho, anularCotizacionSec, cotizacionANotaPedido, cotizacionAFacturar, crearCotizacionSec, despachoVacio, faltaDespacho, generarDespachoNP, odDeNP, clienteVacio, clonarNP, crearNotaPedido, editarNotaPedido, permisoEditarNP, getCondicionesPago, guardarCliente, guardarCondicion, lineaVacia, pideDias, sumarDias, type DatosNP } from "@/lib/ventas";
import type { Cliente, CondicionPago, CostosNP, CotizacionVenta, DatosDespacho, NotaPedido, OrdenDespacho } from "@/lib/types";
import { AvisoCondiciones, CUENTAS_COBRO, DatosDespachoForm, FormCliente, LineasEditor, SelectorCliente, TotalesVenta, useCargaCondiciones, useVentas, medioCobro } from "./comun";
import { FormCondicion, condVacia } from "./maestros";
import { ModalComprobanteExterno } from "./cobrar";
import { getSucursalActual } from "@/lib/sucursalActual";

const npVacia = (): DatosNP => ({
  fecha: hoy(),
  clienteId: "",
  condPagoId: "",
  validezDias: 15,
  fechaEntrega: "",
  lugarObra: "",
  items: [lineaVacia()],
  conIgv: true,
  preciosConIgv: true,
  descuento: 0,
  observaciones: "",
});

export function NotasPedido({ onFacturar }: { onFacturar: (npId: string) => void }) {
  const [rol] = useRol();
  const notas = useStore<NotaPedido[]>(KEYS.NOTAS_PEDIDO, []);
  const ods = useStore<OrdenDespacho[]>(KEYS.DESPACHOS, []);
  const cotizaciones = useStore<CotizacionVenta[]>(KEYS.COTIZACIONES_SEC, []);
  // Secocha: el mismo formulario guarda una cotización (lista propia) en vez de una nota de pedido
  const [comoCotizacion, setComoCotizacion] = useState(false);
  const { clientes, condiciones, stock } = useVentas();
  const [form, setForm] = useState<DatosNP | null>(null);
  // NP que se está editando (el mismo modal de "Nueva nota de pedido" con sus datos precargados)
  const [editando, setEditando] = useState<NotaPedido | null>(null);
  const [clienteRapido, setClienteRapido] = useState<Cliente | null>(null);
  const [condRapida, setCondRapida] = useState<CondicionPago | null>(null);
  const carga = useCargaCondiciones(!!form); // se vuelve a leer de Supabase al abrir la nota de pedido
  const activas = condiciones.filter((c) => c.activo);
  const [anular, setAnular] = useState<NotaPedido | null>(null);
  const [eliminarNP, setEliminarNP] = useState<NotaPedido | null>(null);
  const [pinNP, setPinNP] = useState("");
  const [motivo, setMotivo] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [filtro, setFiltro] = useState("");
  const [aprobar, setAprobar] = useState<{ np: NotaPedido; despacho: DatosDespacho } | null>(null);
  // Costeo de las NP que vienen de Secocha (PENDIENTE_COSTEO)
  const [costear, setCostear] = useState<{ np: NotaPedido; costos: CostosNP } | null>(null);
  // N° del comprobante emitido en el sistema externo (sin SUNAT)
  const [externo, setExterno] = useState<NotaPedido | null>(null);
  // Registrar pago de una NP aprobada: elige a qué caja ingresa el dinero (igual que en Cuentas por cobrar)
  const [pagar, setPagar] = useState<NotaPedido | null>(null);
  const habilitado = puede(rol, "venta.gestionar");
  const sesion = getSesion();
  const vendedor = sesion?.usuario ?? "";
  const abrirEdicion = (n: NotaPedido) => {
    setEditando(n);
    setForm({
      fecha: n.fecha,
      clienteId: n.clienteId,
      condPagoId: n.condPagoId,
      validezDias: n.validezDias,
      fechaEntrega: n.fechaEntrega,
      lugarObra: n.lugarObra,
      items: n.items.map((l) => ({ ...l })),
      conIgv: n.conIgv,
      preciosConIgv: n.preciosConIgv === true, // NP anteriores: precios sin IGV
      descuento: n.descuento,
      observaciones: n.observaciones,
      diasCredito: n.diasCredito,
      condPagoDetalle: n.condPagoDetalle,
    });
  };
  const cerrarForm = () => {
    setForm(null);
    setEditando(null);
    setComoCotizacion(false);
  };
  const lista = notas.filter((n) => !filtro || n.estado === filtro);

  /** Al cambiar la condición se proponen sus días (crédito) y se limpia el detalle (personalizado). */
  const conCondicion = (f: DatosNP, condPagoId: string): DatosNP => {
    const c = getCondicionesPago().find((x) => x.id === condPagoId);
    return { ...f, condPagoId, diasCredito: pideDias(c) ? c!.dias : undefined, condPagoDetalle: undefined };
  };

  const elegirCliente = (id: string) => {
    const c = clientes.find((x) => x.id === id);
    setForm((f) => {
      if (!f) return f;
      const conCliente = { ...f, clienteId: id, lugarObra: f.lugarObra || c?.direccionesEntrega[0] || "" };
      return c?.condPagoId && c.condPagoId !== f.condPagoId ? conCondicion(conCliente, c.condPagoId) : conCliente;
    });
  };

  const guardarCondRapida = () => {
    if (!condRapida) return;
    if (ejecutar(() => guardarCondicion(condRapida), "Condición de pago creada")) {
      const nueva = getCondicionesPago().find((c) => c.codigo === condRapida.codigo.trim().toUpperCase().replace(/\s+/g, ""));
      setCondRapida(null);
      if (nueva) setForm((f) => f && conCondicion(f, nueva.id));
    }
  };

  const guardar = async () => {
    if (!form) return;
    setEnviando(true);
    const ok = editando
      ? ejecutar(() => void editarNotaPedido(editando.id, form, rol), `${editando.numero} actualizada`)
      : comoCotizacion && enSucursal()
        ? await ejecutarAsync(() => crearCotizacionSec(form, vendedor, rol), "Cotización registrada")
        : await ejecutarAsync(() => crearNotaPedido(form, vendedor, rol), "Nota de pedido registrada");
    setEnviando(false);
    if (ok) cerrarForm();
  };

  const guardarClienteRapido = () => {
    if (!clienteRapido) return;
    let creado: Cliente | undefined;
    if (ejecutar(() => (creado = guardarCliente(clienteRapido)), "Cliente registrado")) {
      setClienteRapido(null);
      if (creado) elegirCliente(creado.id);
    }
  };

  const cliente = clientes.find((c) => c.id === form?.clienteId);
  const cond = condiciones.find((c) => c.id === form?.condPagoId);
  const diasNP = form?.diasCredito ?? cond?.dias ?? 0;

  return (
    <>
    {enSucursal() && <ListaCotizacionesSec cotizaciones={cotizaciones} habilitado={habilitado} vendedor={vendedor} rol={rol} onFacturar={onFacturar} />}
    <Card>
      <CardHeader
        title="Notas de pedido"
        subtitle="Cotización al cliente. Al aprobarla se habilita Facturar."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <FiltrosPlegables activos={filtro ? 1 : 0}>
              <Select
                value={filtro}
                onChange={(e) => setFiltro(e.target.value)}
                placeholder="Todos los estados"
                options={["PENDIENTE_COSTEO", "PENDIENTE", "APROBADA", "FACTURADA", "ANULADA"].map((s) => ({ value: s, label: s.replace("_", " ") }))}
                className="w-44"
              />
            </FiltrosPlegables>
            {habilitado && (
              <Button variant="warning" onClick={() => { setComoCotizacion(false); setForm(npVacia()); }}>
                <Plus size={16} /> Nueva Nota Pedido
              </Button>
            )}
            {habilitado && enSucursal() && (
              <Button variant="secondary" onClick={() => { setComoCotizacion(true); setForm(npVacia()); }}>
                <Plus size={16} /> Nueva cotización
              </Button>
            )}
          </div>
        }
      />
      <ListaDocs
          tipo="ventas"
          filas={lista.map((n): FilaDoc => {
          return {
          id: n.id,
          fecha: n.fecha,
          contraparte: n.cliente,
          ref: (
            <>
              <span className="font-semibold text-fg">{n.numero}</span>
              {(() => {
                const od = odDeNP(n, ods) ?? (n.odId ? ods.find((o) => o.id === n.odId) : undefined);
                return od ? <span className="ml-1.5 text-xs text-plomo-500">{codigoDesdeNumero("OD", od.numero, od.fecha)}</span> : null;
              })()}
              <span className="ml-2 inline-block align-middle"><Badge estado={n.estado} /></span>
              {n.origen === "SECOCHA" && (
                <span className="ml-1.5 inline-block align-middle text-[11px] font-semibold text-amber-400" title="Origen Secocha">
                  SECOCHA · {n.origenId}
                </span>
              )}
              {n.comprobanteExterno && (
                <span className="ml-1.5 text-xs text-plomo-500" title="Comprobante emitido en el sistema externo">
                  {TIPOS_COMPROBANTE_EXTERNO[n.comprobanteExterno.tipo]} {n.comprobanteExterno.numero}
                </span>
              )}
            </>
          ),
          total: (
            <>
              {soles(n.total)}
              {npPorCobrar(n) && (
                <span className={`block text-xs ${saldoNP(n) > 0 ? "text-amber-600" : "text-emerald-700"}`}>
                  {saldoNP(n) > 0 ? `Saldo ${soles(saldoNP(n))}` : "Cobrada"}
                </span>
              )}
            </>
          ),
          acciones: (
            <>
              <div className="flex flex-wrap gap-1">
                {(() => {
                  const p = permisoEditarNP(n, sesion);
                  return (
                    <span className="tip" data-tip={p.ok ? "Editar" : p.motivo}>
                      <Button size="sm" variant="ghost" disabled={!p.ok} onClick={() => abrirEdicion(n)} aria-label="Editar">
                        <Pencil size={14} />
                      </Button>
                    </span>
                  );
                })()}
                <Button size="sm" variant="secondary" onClick={() => pdfNotaPedido(n)} title="Ver / PDF cotización">
                  <FileText size={14} /> PDF
                </Button>
                {habilitado && n.origen === "SECOCHA" && (n.estado === "PENDIENTE_COSTEO" || n.estado === "PENDIENTE") && (
                  <Button size="sm" variant={n.estado === "PENDIENTE_COSTEO" ? "warning" : "ghost"} onClick={() => setCostear({ np: n, costos: costosDeNP(n) })}>
                    <Calculator size={14} /> {n.estado === "PENDIENTE_COSTEO" ? "Poner costos" : "Costos"}
                  </Button>
                )}
                {habilitado && n.estado === "PENDIENTE" && enSucursal() && (
                  <Button
                    size="sm"
                    variant="success"
                    onClick={() => ejecutarAsync(() => aprobarNPSinDespacho(n.id, vendedor, rol), `${n.numero} aprobada: stock descontado de Secocha`)}
                  >
                    <Check size={14} /> Aprobar
                  </Button>
                )}
                {habilitado && n.estado === "PENDIENTE" && !enSucursal() && (
                  <Button size="sm" variant="success" onClick={() => setAprobar({ np: n, despacho: n.despacho ?? { ...despachoVacio(), direccionDestino: n.lugarObra } })}>
                    <Check size={14} /> Aprobar
                  </Button>
                )}
                {habilitado && (n.estado === "APROBADA" || n.estado === "FACTURADA") && !enSucursal() && !odDeNP(n, ods) && (
                  <Button size="sm" variant="danger" title="Esta nota no tiene orden de despacho" onClick={() => setAprobar({ np: n, despacho: n.despacho ?? { ...despachoVacio(), direccionDestino: n.lugarObra } })}>
                    <Truck size={14} /> Generar despacho
                  </Button>
                )}
                {habilitado && n.estado === "APROBADA" && (enSucursal() || n.origen !== "SECOCHA") && (
                  <Button size="sm" variant="warning" onClick={() => onFacturar(n.id)}>
                    <Receipt size={14} /> Facturar
                  </Button>
                )}
                {habilitado && npPorCobrar(n) && saldoNP(n) > 0 && (
                  <Button size="sm" variant="warning" onClick={() => setPagar(n)}>
                    <Banknote size={14} /> Registrar pago
                  </Button>
                )}
                {habilitado && n.origen !== "SECOCHA" && (n.estado === "APROBADA" || n.estado === "FACTURADA") && (
                  <span className="tip" data-tip={n.comprobanteExterno ? "Ver / cambiar comprobante externo" : "Referir comprobante externo"}>
                    <Button size="sm" variant="ghost" onClick={() => setExterno(n)} aria-label="Comprobante externo">
                      <FileCheck2 size={14} />
                    </Button>
                  </span>
                )}
                {habilitado && n.origen !== "SECOCHA" && (
                  <Button size="sm" variant="ghost" title="Duplicar" onClick={() => ejecutarAsync(() => clonarNP(n.id, vendedor, rol), "Nota de pedido duplicada")}>
                    <Copy size={14} />
                  </Button>
                )}
                {habilitado && (n.estado === "PENDIENTE_COSTEO" || n.estado === "PENDIENTE" || n.estado === "APROBADA") && (
                  <Button size="sm" variant="ghost" title="Anular" onClick={() => { setMotivo(""); setAnular(n); }}>
                    <Ban size={14} className="text-red-600" />
                  </Button>
                )}
                {esSoporte(getSesion()) && !n.comprobanteId && (
                  <Button size="sm" variant="ghost" title="Eliminar (SOPORTE, con PIN): revierte cobros, stock, equipos y asientos" onClick={() => { setPinNP(""); setEliminarNP(n); }}>
                    <Trash2 size={14} className="text-red-600" />
                  </Button>
                )}
              </div>
            </>
          ),
          buscar: `${n.numero} ${n.clienteDoc} ${n.vendedor} ${n.condPagoNombre} ${n.comprobanteExterno?.numero ?? ""}`,
          tipoDoc: "NP",
          estado: n.estado,
          };
        })}
        />

      <Modal open={!!form} onClose={cerrarForm} title={editando ? `Editar ${editando.numero}` : comoCotizacion ? "Nueva cotización" : "Nueva nota de pedido"} wide>
        {form && (
          <div className="space-y-4">
            <div className="grid gap-3 md:grid-cols-3">
              <Field label="Cliente (RUC / DNI) *" className="md:col-span-2">
                <SelectorCliente clientes={clientes} value={form.clienteId} onChange={elegirCliente} onNuevo={() => setClienteRapido(clienteVacio())} />
              </Field>
              <Field label="Vendedor">
                <Input value={vendedor} disabled />
              </Field>
              <Field label="Fecha">
                <Input type="date" value={form.fecha} onChange={(e) => setForm({ ...form, fecha: e.target.value })} />
              </Field>
              <Field label="Fecha de entrega">
                <Input type="date" value={form.fechaEntrega} onChange={(e) => setForm({ ...form, fechaEntrega: e.target.value })} />
              </Field>
              <Field label="Validez de la oferta (días) *">
                <Input type="number" min={1} value={form.validezDias || ""} onChange={(e) => setForm({ ...form, validezDias: parseInt(e.target.value) || 0 })} />
              </Field>
              <Field label="Lugar de obra" className="md:col-span-2">
                <Input value={form.lugarObra} list="obras-cliente" onChange={(e) => setForm({ ...form, lugarObra: e.target.value })} />
                <datalist id="obras-cliente">
                  {(cliente?.direccionesEntrega ?? []).map((d) => (
                    <option key={d} value={d} />
                  ))}
                </datalist>
              </Field>
              <Field label="Condición de pago *">
                <div className="flex gap-2">
                  <Select
                    value={form.condPagoId}
                    onChange={(e) => setForm(conCondicion(form, e.target.value))}
                    placeholder={activas.length ? "Seleccione…" : carga.cargando ? "Cargando condiciones…" : "Configure condiciones de pago"}
                    options={activas.map((c) => ({ value: c.id, label: c.nombre }))}
                  />
                  <Button type="button" variant="secondary" onClick={() => setCondRapida(condVacia())} title="Nueva condición de pago">
                    <Plus size={16} />
                  </Button>
                </div>
                <AvisoCondiciones carga={carga} activas={activas.length} />
              </Field>
              {pideDias(cond) && (
                <>
                  <Field label={cond?.tipo === "CREDITO" ? "Días de crédito *" : "Días de plazo"} hint={cond?.tipo === "PERSONALIZADO" ? "0 = sin plazo" : undefined}>
                    <Input
                      type="number"
                      min={cond?.tipo === "CREDITO" ? 1 : 0}
                      max={365}
                      value={form.diasCredito ?? ""}
                      onChange={(e) => setForm({ ...form, diasCredito: e.target.value === "" ? undefined : parseInt(e.target.value) })}
                    />
                  </Field>
                  <Field label="Fecha de vencimiento" hint="Automática: fecha + días">
                    <div className="flex items-center gap-2 rounded-lg border border-plomo-200 bg-plomo-50 px-3 py-2 text-sm font-semibold text-fg">
                      <CalendarClock size={16} className="text-rojo" />
                      {form.fecha && diasNP >= 0 ? fechaPE(sumarDias(form.fecha, diasNP)) : "-"}
                    </div>
                  </Field>
                  {cond?.tipo === "PERSONALIZADO" && (
                    <Field label="Detalle de la condición" className="md:col-span-3">
                      <Input
                        value={form.condPagoDetalle ?? ""}
                        onChange={(e) => setForm({ ...form, condPagoDetalle: e.target.value })}
                        placeholder="Ej: 50% adelanto, saldo a 20 días con letra"
                      />
                    </Field>
                  )}
                </>
              )}
            </div>
            <LineasEditor items={form.items} onChange={(items) => setForm({ ...form, items })} stock={stock} preciosConIgv={form.preciosConIgv !== false} tipoPrecio={cliente?.tipoPrecio} />
            <div className="flex flex-wrap items-start gap-4">
              <div className="space-y-3">
                <label className="flex items-center gap-2 text-sm text-slate-700">
                  <input type="checkbox" checked={form.conIgv} onChange={(e) => setForm({ ...form, conIgv: e.target.checked })} /> Afecto a IGV 18 % (precio incluye IGV)
                </label>
                <Field label="Descuento S/">
                  <Input type="number" min={0} step="0.01" value={form.descuento || ""} onChange={(e) => setForm({ ...form, descuento: parseFloat(e.target.value) || 0 })} className="w-40" />
                </Field>
              </div>
              <Field label="Observaciones" className="min-w-[240px] flex-1">
                <Textarea value={form.observaciones} onChange={(e) => setForm({ ...form, observaciones: e.target.value })} />
              </Field>
              <TotalesVenta items={form.items} conIgv={form.conIgv} descuento={form.descuento} preciosConIgv={form.preciosConIgv !== false} />
            </div>
            <div className="flex justify-end gap-2 border-t border-plomo-100 pt-4">
              <Button variant="secondary" onClick={cerrarForm}>
                Cancelar
              </Button>
              <Button variant="warning" onClick={guardar} disabled={enviando}>
                {enviando ? "Guardando…" : editando ? "Guardar cambios" : "Guardar nota de pedido"}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={!!condRapida} onClose={() => setCondRapida(null)} title="Nueva condición de pago">
        {condRapida && <FormCondicion form={condRapida} onChange={setCondRapida} onCancel={() => setCondRapida(null)} onSave={guardarCondRapida} />}
      </Modal>

      <Modal open={!!clienteRapido} onClose={() => setClienteRapido(null)} title="Registro rápido de cliente">
        {clienteRapido && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              guardarClienteRapido();
            }}
            className="space-y-4"
          >
            <FormCliente form={clienteRapido} onChange={setClienteRapido} condiciones={condiciones} rapido />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setClienteRapido(null)}>
                Cancelar
              </Button>
              <Button type="submit" variant="warning">
                Guardar cliente
              </Button>
            </div>
          </form>
        )}
      </Modal>

      <Modal
        open={!!aprobar}
        onClose={() => setAprobar(null)}
        title={`${aprobar?.np.estado === "PENDIENTE" ? "Aprobar" : "Generar despacho"} ${aprobar?.np.numero ?? ""} · ${aprobar?.np.cliente ?? ""}`}
        wide
      >
        {aprobar && (
          <div className="space-y-4">
            <p className="text-sm text-plomo-600">
              Al aprobar se genera la <b>Orden de Despacho</b> y se notifica a Almacén. Indique dónde se entrega el pedido.
            </p>
            <DatosDespachoForm
              value={aprobar.despacho}
              onChange={(despacho) => setAprobar({ ...aprobar, despacho })}
              direccionCliente={(() => {
                const c = clientes.find((x) => x.id === aprobar.np.clienteId);
                return c?.direccionesEntrega[0] || c?.direccionFiscal || aprobar.np.lugarObra || "";
              })()}
            />
            <div className="flex justify-end gap-2 border-t border-plomo-100 pt-4">
              <Button variant="secondary" onClick={() => setAprobar(null)}>
                Cancelar
              </Button>
              {faltaDespacho(aprobar.despacho) && <p className="mr-auto self-center text-xs text-vino">{faltaDespacho(aprobar.despacho)}</p>}
              <Button
                variant="success"
                disabled={enviando || !!faltaDespacho(aprobar.despacho)}
                onClick={async () => {
                  setEnviando(true);
                  const ok = await ejecutarAsync(async () => {
                    const pendiente = aprobar.np.estado === "PENDIENTE";
                    return pendiente ? aprobarNP(aprobar.np.id, aprobar.despacho, vendedor, rol) : generarDespachoNP(aprobar.np.id, aprobar.despacho, vendedor, rol);
                  }, `${aprobar.np.numero}: orden de despacho enviada a Almacén`);
                  setEnviando(false);
                  if (ok) setAprobar(null);
                }}
              >
                <Check size={16} /> {aprobar.np.estado === "PENDIENTE" ? "Aprobar y generar orden de despacho" : "Generar orden de despacho"}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={!!costear} onClose={() => setCostear(null)} title={`Costos ${costear?.np.numero ?? ""} · ${costear?.np.origenId ?? ""} · ${costear?.np.cliente ?? ""}`} wide>
        {costear && (
          <div className="space-y-4">
            <p className="text-sm text-plomo-600">
              Nota de pedido jalada del requerimiento <b>{costear.costos.req_id}</b> de Secocha (no es una cotización). Ponga el precio unitario de cada
              material: ya incluye todo (sin utilidad ni mano de obra aparte). La suma es el subtotal de la nota, sin IGV por ser traslado interno. Luego
              apruébela para generar la Orden de Despacho a Secocha.
            </p>
            <Table tarjetas head={["Cant.", "Unidad", "Material", "Precio unitario S/", "Total S/"]} empty={costear.costos.items.length === 0}>
              {costear.costos.items.map((i, idx) => (
                <tr key={i.lineaId}>
                  <Td className="text-right">{i.cantidad}</Td>
                  <Td>{i.unidad}</Td>
                  <Td className="text-fg">{i.descripcion}</Td>
                  <Td className="w-40">
                    <Input
                      type="number"
                      min={0}
                      step="0.01"
                      value={i.precio_unitario || ""}
                      aria-label={`Precio unitario ${i.descripcion}`}
                      autoFocus={idx === 0}
                      onChange={(e) =>
                        setCostear({
                          ...costear,
                          costos: { ...costear.costos, items: costear.costos.items.map((x) => (x.lineaId === i.lineaId ? { ...x, precio_unitario: parseFloat(e.target.value) || 0 } : x)) },
                        })
                      }
                    />
                  </Td>
                  <Td className="text-right">{soles(i.cantidad * (i.precio_unitario || 0))}</Td>
                </tr>
              ))}
            </Table>
            <div className="flex flex-wrap items-center justify-end gap-3 border-t border-plomo-100 pt-4">
              <span className="mr-auto text-sm text-plomo-600">
                Total de la nota: <b className="text-lg text-fg">{soles(totalCostos(costear.costos))}</b>
              </span>
              <Button variant="secondary" onClick={() => setCostear(null)}>
                Cancelar
              </Button>
              <Button
                variant="warning"
                disabled={costear.costos.items.some((i) => !(i.precio_unitario > 0))}
                onClick={() => ejecutar(() => void guardarCostosNP(costear.np.id, Object.fromEntries(costear.costos.items.map((i) => [i.lineaId, i.precio_unitario])), rol), `${costear.np.numero}: costos guardados, lista para aprobar`) && setCostear(null)}
              >
                <Calculator size={16} /> Guardar costos
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={!!pagar} onClose={() => setPagar(null)} title={`Registrar pago · ${pagar?.numero ?? ""}`}>
        {pagar && <FormPagoNP key={pagar.id} np={pagar} onClose={() => setPagar(null)} />}
      </Modal>

      <ModalComprobanteExterno
        doc={externo && { origen: "NP", id: externo.id, documento: externo.numero, externo: externo.comprobanteExterno }}
        onClose={() => setExterno(null)}
      />

      <Modal open={!!anular} onClose={() => setAnular(null)} title={`Anular ${anular?.numero ?? ""}`}>
        <Field label="Motivo">
          <Textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} autoFocus />
        </Field>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setAnular(null)}>
            Cancelar
          </Button>
          <Button variant="danger" onClick={() => anular && ejecutar(() => anularNP(anular.id, motivo, rol), `${anular.numero} anulada`) && setAnular(null)}>
            Anular
          </Button>
        </div>
      </Modal>
      <Modal open={!!eliminarNP} onClose={() => setEliminarNP(null)} title={`Eliminar ${eliminarNP?.numero ?? ""}`}>
        <p className="mb-3 text-sm text-plomo-600">Se elimina la nota de pedido y se revierte: cobros (con su asiento), stock de su orden de despacho, stock descontado al aprobar, equipos vendidos (vuelven a DISPONIBLE) y asientos. Solo SOPORTE, con la clave.</p>
        <Field label="PIN de validación (SOPORTE) *">
          <Input type="password" value={pinNP} onChange={(e) => setPinNP(e.target.value)} />
        </Field>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setEliminarNP(null)}>
            Cancelar
          </Button>
          <Button variant="danger" onClick={() => eliminarNP && ejecutar(() => eliminarNPSoporte(eliminarNP.id, pinNP, rol), `${eliminarNP.numero} eliminada`) && (setEliminarNP(null), setPinNP(""))}>
            Eliminar nota de pedido
          </Button>
        </div>
      </Modal>
    </Card>
    </>
  );
}

/** Registrar pago (parcial o total) de una NP aprobada. Caja / banco a la que ingresa el dinero: la misma lista de Cuentas por cobrar. */
function FormPagoNP({ np, onClose }: { np: NotaPedido; onClose: () => void }) {
  const [rol] = useRol();
  const saldo = saldoNP(np);
  const [datos, setDatos] = useState({ monto: saldo, fecha: hoy(), cuenta: CUENTAS_COBRO[0], referencia: "", observacion: "" });
  // Voucher de la operación bancaria: obligatorio desde S/ 2,000 o US$ 500 (lib/operacion.ts)
  const [adjunto, setAdjunto] = useState<AdjuntoOperacion | undefined>();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const ok = ejecutar(
          () => registrarCobroNP(np.id, { ...datos, medio: medioCobro(datos.cuenta), adjunto }, getSesion()?.usuario ?? "", rol),
          "Pago registrado"
        );
        if (ok) onClose();
      }}
      className="space-y-3"
    >
      <p className="text-sm text-plomo-600">
        {np.cliente} · Saldo <b>{soles(saldo)}</b>
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Monto S/ (parcial o total)">
          <Input type="number" min={0} step="0.01" max={saldo} value={datos.monto || ""} onChange={(e) => setDatos({ ...datos, monto: parseFloat(e.target.value) || 0 })} autoFocus />
        </Field>
        <Field label="Fecha">
          <Input type="date" value={datos.fecha} onChange={(e) => setDatos({ ...datos, fecha: e.target.value })} />
        </Field>
        <Field label="¿A qué caja ingresa el dinero? *" className="sm:col-span-2">
          <Select value={datos.cuenta} onChange={(e) => setDatos({ ...datos, cuenta: e.target.value })} options={CUENTAS_COBRO.map((c) => ({ value: c, label: c }))} />
        </Field>
        <Field label={requiereOperacion(datos.monto, esCuentaDolares(datos.cuenta)) ? "N° operación / referencia *" : "N° operación / referencia"}>
          <Input value={datos.referencia} onChange={(e) => setDatos({ ...datos, referencia: e.target.value })} />
        </Field>
        <CampoAdjuntoOperacion value={adjunto} onChange={setAdjunto} obligatorio={requiereOperacion(datos.monto, esCuentaDolares(datos.cuenta))} className="sm:col-span-2" />
        <Field label="Observación (opcional)" className="sm:col-span-2">
          <Textarea rows={2} value={datos.observacion} onChange={(e) => setDatos({ ...datos, observacion: e.target.value })} />
        </Field>
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onClose}>
          Cancelar
        </Button>
        <Button type="submit" variant="warning">
          Registrar pago
        </Button>
      </div>
    </form>
  );
}

/** Secocha (2026-12-08): cotizaciones propias. Pasan a nota de pedido o se facturan; una nota de pedido nunca vuelve a cotización. */
function ListaCotizacionesSec({
  cotizaciones,
  habilitado,
  vendedor,
  rol,
  onFacturar,
}: {
  cotizaciones: CotizacionVenta[];
  habilitado: boolean;
  vendedor: string;
  rol: Parameters<typeof cotizacionANotaPedido>[2];
  onFacturar: (npId: string) => void;
}) {
  const [anular, setAnular] = useState<CotizacionVenta | null>(null);
  const [motivo, setMotivo] = useState("");
  const [enviando, setEnviando] = useState(false);
  const facturar = async (c: CotizacionVenta) => {
    const resultado: { np?: NotaPedido } = {};
    setEnviando(true);
    const ok = await ejecutarAsync(async () => {
      resultado.np = await cotizacionAFacturar(c.id, vendedor, rol);
    }, `${c.numero} lista para comprobante: nota de pedido aprobada y stock descontado`);
    setEnviando(false);
    if (ok && resultado.np) onFacturar(resultado.np.id);
  };
  return (
    <Card>
      <CardHeader title={`Cotizaciones de ${getSucursalActual().nombre}`} subtitle="Una cotización pasa a nota de pedido o se factura. Una nota de pedido nunca vuelve a cotización." />
      {cotizaciones.length === 0 ? (
        <p className="p-4 text-sm text-plomo-500">Sin cotizaciones registradas.</p>
      ) : (
        <ul className="divide-y divide-plomo-100">
          {cotizaciones.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
              <div className="text-sm">
                <span className="font-semibold text-fg">{c.numero}</span> · {c.cliente} · {soles(c.total)}
                <span className="ml-2 text-xs text-plomo-500">{c.estado}</span>
              </div>
              <div className="flex flex-wrap gap-1">
                <Button size="sm" variant="secondary" onClick={() => pdfCotizacionSec(c)} title="Vista previa: Ver, Imprimir, Descargar y WhatsApp">
                  <FileText size={14} /> Vista previa
                </Button>
                {habilitado && c.estado === "VIGENTE" && (
                  <>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={enviando}
                      onClick={() => ejecutarAsync(() => cotizacionANotaPedido(c.id, vendedor, rol), `${c.numero} pasó a nota de pedido`)}
                    >
                      <FileText size={14} /> Pasar a NP
                    </Button>
                    <Button size="sm" variant="warning" disabled={enviando} onClick={() => facturar(c)}>
                      <Receipt size={14} /> Facturar
                    </Button>
                    <Button size="sm" variant="danger" onClick={() => { setAnular(c); setMotivo(""); }}>
                      <Ban size={14} /> Anular
                    </Button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      <Modal open={!!anular} onClose={() => setAnular(null)} title={`Anular ${anular?.numero ?? ""}`}>
        <div className="space-y-3">
          <Textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Motivo de la anulación" />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setAnular(null)}>
              Cancelar
            </Button>
            <Button
              variant="danger"
              disabled={!motivo.trim()}
              onClick={() => {
                if (anular && ejecutar(() => anularCotizacionSec(anular.id, motivo, rol), `${anular.numero} anulada`)) setAnular(null);
              }}
            >
              Anular cotización
            </Button>
          </div>
        </div>
      </Modal>
    </Card>
  );
}
