"use client";

import { useMemo, useState } from "react";
import { Ban, CheckCircle2, FileDown, Pencil, Plus, Receipt, ShieldCheck, Wrench } from "lucide-react";
import { Badge, Button, Card, CardHeader, Field, Input, Modal, Select, Textarea, ejecutar, ejecutarAsync } from "@/components/ui";
import { getSesion } from "@/lib/auth";
import { pdfOrdenMantenimiento } from "@/lib/pdf";
import { KEYS, fechaPE, puede, soles, useRol, useStore, useTrabajadores } from "@/lib/storage";
import { clienteVacio, getCondicionesPago, guardarCliente, pideDias, type DatosNP } from "@/lib/ventas";
import {
  LUGARES_MANTENIMIENTO,
  TIPOS_MANTENIMIENTO,
  anularMantenimiento,
  cerrarGarantiaOM,
  crearMantenimiento,
  editarMantenimiento,
  esGarantia,
  faltaReporte,
  generarCobroOM,
  horasEntre,
  nombreLugarOM,
  nombreTipoOM,
  omVacia,
  terminarMantenimiento,
  totalesOM,
  type DatosOM,
} from "@/lib/mantenimientos";
import type { Cliente, NotaPedido, OrdenMantenimiento } from "@/lib/types";
import { FormCliente, LineasEditor, SelectorCliente, useCargaCondiciones, useVentas } from "./comun";
import { getSucursalActual } from "@/lib/sucursalActual";

const ESTADOS = ["ABIERTA", "TERMINADA", "CERRADA", "ANULADA"] as const;

/** Datos editables de una orden ya guardada (mismo formulario que la creación). */
const datosDe = (o: OrdenMantenimiento): DatosOM => {
  const { id: _i, numero: _n, cliente: _c, clienteDoc: _d, estado: _e, npId: _np, npNumero: _nn, stockDescontado: _s, motivoAnulacion: _m, creadoPor: _cp, historial: _h, ...datos } = o;
  return { ...datos, repuestos: datos.repuestos.map((l) => ({ ...l })) };
};

/**
 * Secocha › Mantenimientos (Williams 2026-12-08): orden de mantenimiento, reparación o garantía de fábrica,
 * en taller o en labor minera. El reporte (PDF) lleva fecha, empresa, representante y su número, repuestos,
 * tiempo de trabajo, mecánico, quién autorizó y el reporte del mecánico. El cobro genera la nota de pedido
 * APROBADA: queda en Cuentas por cobrar y con Facturar se emite el comprobante electrónico.
 */
export function Mantenimientos({ onFacturar }: { onFacturar: (npId: string) => void }) {
  const [rol] = useRol();
  const sesion = getSesion();
  const usuario = sesion?.usuario ?? "";
  const ordenes = useStore<OrdenMantenimiento[]>(KEYS.MANTENIMIENTOS_SEC, []);
  const notas = useStore<NotaPedido[]>(KEYS.NOTAS_PEDIDO, []);
  const { clientes, condiciones, stock } = useVentas();
  const trabajadores = useTrabajadores();
  const habilitado = !!sesion && !sesion.soloLectura;
  const cobra = puede(rol, "venta.gestionar");

  const [form, setForm] = useState<DatosOM | null>(null);
  const [editando, setEditando] = useState<OrdenMantenimiento | null>(null);
  const [clienteRapido, setClienteRapido] = useState<Cliente | null>(null);
  const [cobrar, setCobrar] = useState<{ om: OrdenMantenimiento; datos: Pick<DatosNP, "condPagoId" | "diasCredito" | "condPagoDetalle"> } | null>(null);
  const [anular, setAnular] = useState<OrdenMantenimiento | null>(null);
  const [motivo, setMotivo] = useState("");
  const [filtro, setFiltro] = useState("");
  const [enviando, setEnviando] = useState(false);
  const carga = useCargaCondiciones(!!cobrar);
  const activas = condiciones.filter((c) => c.activo);

  const lista = useMemo(() => ordenes.filter((o) => !filtro || o.estado === filtro), [ordenes, filtro]);
  const mecanicos = useMemo(() => trabajadores.filter((t) => t.activo).map((t) => t.nombre), [trabajadores]);
  const cliente = clientes.find((c) => c.id === form?.clienteId);
  const npDe = (o: OrdenMantenimiento) => (o.npId ? notas.find((n) => n.id === o.npId) : undefined);

  const cerrarForm = () => {
    setForm(null);
    setEditando(null);
  };

  const guardar = async () => {
    if (!form) return;
    setEnviando(true);
    const ok = editando
      ? ejecutar(() => void editarMantenimiento(editando.id, form, rol), `${editando.numero} actualizada`)
      : await ejecutarAsync(() => crearMantenimiento(form, usuario, rol), "Orden de mantenimiento registrada");
    setEnviando(false);
    if (ok) cerrarForm();
  };

  const guardarClienteRapido = () => {
    if (!clienteRapido) return;
    let creado: Cliente | undefined;
    if (ejecutar(() => (creado = guardarCliente(clienteRapido)), "Cliente registrado")) {
      setClienteRapido(null);
      if (creado) setForm((f) => f && { ...f, clienteId: creado!.id });
    }
  };

  const generarCobro = async () => {
    if (!cobrar) return;
    const r: { npId?: string } = {};
    setEnviando(true);
    const ok = await ejecutarAsync(async () => {
      r.npId = await generarCobroOM(cobrar.om.id, cobrar.datos, usuario, rol);
    }, `${cobrar.om.numero}: nota de pedido aprobada, en cuentas por cobrar`);
    setEnviando(false);
    if (ok) setCobrar(null);
    if (ok && r.npId) onFacturar(r.npId);
  };

  const condCobro = condiciones.find((c) => c.id === cobrar?.datos.condPagoId);
  const totales = form ? totalesOM(form) : null;

  return (
    <Card>
      <CardHeader
        title={`Mantenimientos de ${getSucursalActual().nombre}`}
        subtitle="Orden de mantenimiento, reparación o garantía de fábrica, en taller o en labor minera. El cobro pasa a Cuentas por cobrar y a la factura o boleta electrónica."
        action={
          habilitado && (
            <Button
              onClick={() => {
                setEditando(null);
                setForm(omVacia());
              }}
            >
              <Plus size={16} /> Nueva orden
            </Button>
          )
        }
      />
      <div className="flex flex-wrap items-center gap-2 border-b border-plomo-100 px-5 py-3 text-sm">
        <span className="text-plomo-600">Estado:</span>
        <Select value={filtro} onChange={(e) => setFiltro(e.target.value)} placeholder="Todos" options={ESTADOS.map((e) => ({ value: e, label: e }))} className="w-44" />
        <span className="ml-auto text-xs text-plomo-500">{lista.length} orden(es)</span>
      </div>
      {lista.length === 0 ? (
        <p className="p-5 text-sm text-plomo-500">Sin órdenes de mantenimiento registradas.</p>
      ) : (
        <ul className="divide-y divide-plomo-100">
          {lista.map((o) => {
            const t = totalesOM(o);
            const np = npDe(o);
            const falta = faltaReporte(o);
            return (
              <li key={o.id} className="flex flex-wrap items-start justify-between gap-3 px-5 py-3">
                <div className="min-w-[260px] flex-1 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-fg">{o.numero}</span>
                    <Badge estado={o.estado} />
                    <span className="text-xs text-plomo-600">
                      {nombreTipoOM(o.tipo)} · {nombreLugarOM(o.lugar)}
                      {o.ubicacion ? ` · ${o.ubicacion}` : ""}
                    </span>
                  </div>
                  <div className="mt-0.5 text-plomo-700">
                    {fechaPE(o.fecha)} · {o.cliente} · {o.equipo}
                    {o.equipoSerie ? ` (serie ${o.equipoSerie})` : ""}
                  </div>
                  <div className="mt-0.5 text-xs text-plomo-500">
                    Representante: {o.contactoNombre} ({o.contactoTelefono}) · Mecánico: {o.mecanicos || "-"} · Autorizó: {o.autorizadoPor || "-"} · {o.horas} h ·{" "}
                    {esGarantia(o) ? "Garantía: sin cobro" : soles(t.total)}
                    {np ? ` · ${np.numero} (${np.estado})` : ""}
                    {o.estado === "ABIERTA" && falta.length > 0 ? ` · Falta: ${falta.join(", ")}` : ""}
                    {o.estado === "ANULADA" && o.motivoAnulacion ? ` · Motivo: ${o.motivoAnulacion}` : ""}
                  </div>
                </div>
                <div className="flex flex-wrap gap-1">
                  <Button size="sm" variant="secondary" onClick={() => pdfOrdenMantenimiento(o)} title="Reporte en PDF">
                    <FileDown size={14} /> Reporte
                  </Button>
                  {habilitado && (o.estado === "ABIERTA" || o.estado === "TERMINADA") && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setEditando(o);
                        setForm(datosDe(o));
                      }}
                    >
                      <Pencil size={14} /> Editar
                    </Button>
                  )}
                  {habilitado && o.estado === "ABIERTA" && (
                    <Button size="sm" variant="success" onClick={() => ejecutar(() => void terminarMantenimiento(o.id, rol), `${o.numero} terminada`)}>
                      <CheckCircle2 size={14} /> Terminar
                    </Button>
                  )}
                  {cobra && !esGarantia(o) && (o.estado === "TERMINADA" || (o.estado === "CERRADA" && np?.estado === "ANULADA")) && !(np && np.estado !== "ANULADA") && (
                    <Button
                      size="sm"
                      variant="warning"
                      onClick={() => {
                        const c = clientes.find((x) => x.id === o.clienteId);
                        const cond = getCondicionesPago().find((x) => x.id === c?.condPagoId && x.activo);
                        setCobrar({ om: o, datos: { condPagoId: cond?.id ?? "", diasCredito: pideDias(cond) ? cond!.dias : undefined } });
                      }}
                    >
                      <Receipt size={14} /> Generar cobro
                    </Button>
                  )}
                  {np && np.estado === "APROBADA" && cobra && (
                    <Button size="sm" variant="warning" onClick={() => onFacturar(np.id)}>
                      <Receipt size={14} /> Facturar
                    </Button>
                  )}
                  {habilitado && esGarantia(o) && o.estado === "TERMINADA" && (
                    <Button size="sm" variant="success" onClick={() => ejecutar(() => void cerrarGarantiaOM(o.id, rol), `${o.numero} cerrada sin cobro`)}>
                      <ShieldCheck size={14} /> Cerrar garantía
                    </Button>
                  )}
                  {habilitado && o.estado !== "ANULADA" && (
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => {
                        setAnular(o);
                        setMotivo("");
                      }}
                    >
                      <Ban size={14} /> Anular
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <Modal open={!!form} onClose={cerrarForm} title={editando ? `Editar ${editando.numero}` : "Nueva orden de mantenimiento"} wide>
        {form && (
          <div className="space-y-5">
            <div className="grid gap-3 md:grid-cols-3">
              <Field label="Tipo de servicio *">
                <Select
                  value={form.tipo}
                  onChange={(e) => setForm({ ...form, tipo: e.target.value as DatosOM["tipo"], tarifaHora: e.target.value === "GARANTIA" ? 0 : form.tarifaHora })}
                  options={TIPOS_MANTENIMIENTO}
                />
              </Field>
              <Field label="Lugar *">
                <Select value={form.lugar} onChange={(e) => setForm({ ...form, lugar: e.target.value as DatosOM["lugar"] })} options={LUGARES_MANTENIMIENTO} />
              </Field>
              <Field label="Fecha del servicio *">
                <Input type="date" value={form.fecha} onChange={(e) => setForm({ ...form, fecha: e.target.value })} />
              </Field>
              <Field label={form.lugar === "LABOR_MINERA" ? "Labor minera (mina, nivel, tajo) *" : "Taller / ubicación"} className="md:col-span-3">
                <Input value={form.ubicacion} onChange={(e) => setForm({ ...form, ubicacion: e.target.value })} placeholder={form.lugar === "LABOR_MINERA" ? "Ej: Mina X, Nv. 1950, tajo 2" : "Taller Secocha"} />
              </Field>
            </div>

            <fieldset className="grid gap-3 rounded-lg border border-plomo-200 p-3 md:grid-cols-3">
              <legend className="px-1 text-xs font-semibold uppercase text-plomo-600">Cliente</legend>
              <Field label="Empresa a quien se realiza el servicio *" className="md:col-span-3">
                <SelectorCliente clientes={clientes} value={form.clienteId} onChange={(id) => setForm({ ...form, clienteId: id })} onNuevo={() => setClienteRapido(clienteVacio())} />
              </Field>
              <Field label="Representante del cliente (contacto) *" className="md:col-span-2">
                <Input value={form.contactoNombre} onChange={(e) => setForm({ ...form, contactoNombre: e.target.value })} placeholder="Nombre y cargo" />
              </Field>
              <Field label="N° de contacto del representante *">
                <Input inputMode="tel" value={form.contactoTelefono} onChange={(e) => setForm({ ...form, contactoTelefono: e.target.value })} placeholder="9XX XXX XXX" />
              </Field>
            </fieldset>

            <fieldset className="grid gap-3 rounded-lg border border-plomo-200 p-3 md:grid-cols-3">
              <legend className="px-1 text-xs font-semibold uppercase text-plomo-600">Equipo</legend>
              <Field label="Equipo (descripción, marca, modelo) *">
                <Input value={form.equipo} onChange={(e) => setForm({ ...form, equipo: e.target.value })} />
              </Field>
              <Field label="N° de serie">
                <Input value={form.equipoSerie} onChange={(e) => setForm({ ...form, equipoSerie: e.target.value })} />
              </Field>
              <Field label="Horómetro">
                <Input value={form.horometro} onChange={(e) => setForm({ ...form, horometro: e.target.value })} />
              </Field>
            </fieldset>

            <div>
              <p className="mb-2 text-xs font-semibold uppercase text-plomo-600">Repuestos usados {esGarantia(form) ? "(garantía: el precio es referencial, no se cobra)" : "(precios con IGV)"}</p>
              <LineasEditor items={form.repuestos} onChange={(repuestos) => setForm({ ...form, repuestos })} stock={stock} preciosConIgv tipoPrecio={cliente?.tipoPrecio} />
            </div>

            <fieldset className="grid gap-3 rounded-lg border border-plomo-200 p-3 md:grid-cols-4">
              <legend className="px-1 text-xs font-semibold uppercase text-plomo-600">Tiempo de trabajo y responsables</legend>
              <Field label="Hora de inicio">
                <Input
                  type="time"
                  value={form.horaInicio}
                  onChange={(e) => setForm({ ...form, horaInicio: e.target.value, horas: form.horaFin ? horasEntre(e.target.value, form.horaFin) : form.horas })}
                />
              </Field>
              <Field label="Hora de fin">
                <Input
                  type="time"
                  value={form.horaFin}
                  onChange={(e) => setForm({ ...form, horaFin: e.target.value, horas: form.horaInicio ? horasEntre(form.horaInicio, e.target.value) : form.horas })}
                />
              </Field>
              <Field label="Horas de trabajo *" hint="Se calcula con las horas; puede corregirlo (varios días).">
                <Input type="number" min={0} step="0.25" value={form.horas || ""} onChange={(e) => setForm({ ...form, horas: parseFloat(e.target.value) || 0 })} />
              </Field>
              <Field label="Mano de obra S/ por hora (inc. IGV)">
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  disabled={esGarantia(form)}
                  value={form.tarifaHora || ""}
                  onChange={(e) => setForm({ ...form, tarifaHora: parseFloat(e.target.value) || 0 })}
                />
              </Field>
              <Field label="Mecánico(s) que realizaron el servicio *" className="md:col-span-2">
                <Input value={form.mecanicos} list="om-mecanicos" onChange={(e) => setForm({ ...form, mecanicos: e.target.value })} placeholder="Nombre(s)" />
                <datalist id="om-mecanicos">
                  {mecanicos.map((m) => (
                    <option key={m} value={m} />
                  ))}
                </datalist>
              </Field>
              <Field label="Autorizado por *" className="md:col-span-2">
                <Input value={form.autorizadoPor} onChange={(e) => setForm({ ...form, autorizadoPor: e.target.value })} placeholder="Quién autorizó el servicio" />
              </Field>
            </fieldset>

            <fieldset className="grid gap-3 rounded-lg border border-plomo-200 p-3 md:grid-cols-2">
              <legend className="px-1 text-xs font-semibold uppercase text-plomo-600">Reporte del mecánico</legend>
              <Field label="Falla / diagnóstico *">
                <Textarea value={form.falla} onChange={(e) => setForm({ ...form, falla: e.target.value })} />
              </Field>
              <Field label="Trabajo realizado *">
                <Textarea value={form.trabajoRealizado} onChange={(e) => setForm({ ...form, trabajoRealizado: e.target.value })} />
              </Field>
              <Field label="Recomendaciones">
                <Textarea value={form.recomendaciones} onChange={(e) => setForm({ ...form, recomendaciones: e.target.value })} />
              </Field>
              <Field label="Observaciones">
                <Textarea value={form.observaciones} onChange={(e) => setForm({ ...form, observaciones: e.target.value })} />
              </Field>
            </fieldset>
            <p className="text-xs text-plomo-500">Puede guardar la orden al iniciar el servicio y completar el reporte después. Los campos con * del reporte se piden al terminar.</p>

            {totales && (
              <dl className="ml-auto w-72 space-y-1 text-sm">
                <div className="flex justify-between text-plomo-600">
                  <dt>Repuestos</dt>
                  <dd>{soles(totales.repuestos)}</dd>
                </div>
                <div className="flex justify-between text-plomo-600">
                  <dt>Mano de obra</dt>
                  <dd>{soles(totales.manoObra)}</dd>
                </div>
                <div className="flex justify-between border-t border-plomo-200 pt-1 font-bold text-fg">
                  <dt>{esGarantia(form) ? "Garantía (sin cobro)" : "Total inc. IGV"}</dt>
                  <dd>{esGarantia(form) ? soles(0) : soles(totales.total)}</dd>
                </div>
              </dl>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={cerrarForm}>
                Cancelar
              </Button>
              <Button onClick={guardar} disabled={enviando}>
                <Wrench size={16} /> {editando ? "Guardar cambios" : "Registrar orden"}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={!!clienteRapido} onClose={() => setClienteRapido(null)} title="Nuevo cliente" wide>
        {clienteRapido && (
          <div className="space-y-4">
            <FormCliente form={clienteRapido} onChange={setClienteRapido} condiciones={condiciones} rapido />
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setClienteRapido(null)}>
                Cancelar
              </Button>
              <Button onClick={guardarClienteRapido}>Guardar cliente</Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={!!cobrar} onClose={() => setCobrar(null)} title={`Generar cobro de ${cobrar?.om.numero ?? ""}`}>
        {cobrar && (
          <div className="space-y-3 text-sm">
            <p className="text-plomo-600">
              Se crea y aprueba la nota de pedido con los repuestos y la mano de obra ({soles(totalesOM(cobrar.om).total)}). Los repuestos del almacén se descuentan del stock de
              Secocha, la deuda queda en Cuentas por cobrar y luego se emite la factura o boleta electrónica.
            </p>
            <Field label="Condición de pago *">
              <Select
                value={cobrar.datos.condPagoId}
                onChange={(e) => {
                  const c = getCondicionesPago().find((x) => x.id === e.target.value);
                  setCobrar({ ...cobrar, datos: { condPagoId: e.target.value, diasCredito: pideDias(c) ? c!.dias : undefined } });
                }}
                placeholder={activas.length ? "Seleccione…" : carga.cargando ? "Cargando condiciones…" : "Configure condiciones de pago"}
                options={activas.map((c) => ({ value: c.id, label: c.nombre }))}
              />
            </Field>
            {pideDias(condCobro) && (
              <Field label={condCobro?.tipo === "CREDITO" ? "Días de crédito *" : "Días de plazo"}>
                <Input
                  type="number"
                  min={condCobro?.tipo === "CREDITO" ? 1 : 0}
                  max={365}
                  value={cobrar.datos.diasCredito ?? ""}
                  onChange={(e) => setCobrar({ ...cobrar, datos: { ...cobrar.datos, diasCredito: e.target.value === "" ? undefined : parseInt(e.target.value) } })}
                />
              </Field>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setCobrar(null)}>
                Cancelar
              </Button>
              <Button variant="warning" disabled={enviando || !cobrar.datos.condPagoId} onClick={generarCobro}>
                <Receipt size={16} /> Generar nota de pedido y facturar
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={!!anular} onClose={() => setAnular(null)} title={`Anular ${anular?.numero ?? ""}`}>
        <div className="space-y-3">
          <p className="text-sm text-plomo-600">La orden no se borra: queda anulada con su motivo. Si tiene nota de pedido vigente, anule primero la nota de pedido.</p>
          <Textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Motivo de la anulación" />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setAnular(null)}>
              Cancelar
            </Button>
            <Button
              variant="danger"
              disabled={!motivo.trim()}
              onClick={() => {
                if (anular && ejecutar(() => void anularMantenimiento(anular.id, motivo, rol), `${anular.numero} anulada`)) setAnular(null);
              }}
            >
              Anular orden
            </Button>
          </div>
        </div>
      </Modal>
    </Card>
  );
}
