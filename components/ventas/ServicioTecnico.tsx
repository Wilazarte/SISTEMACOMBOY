"use client";

import { useMemo, useState } from "react";
import { Badge, Button, Card, CardHeader, Field, Input, Modal, Select, Textarea, toast } from "@/components/ui";
import { getSesion } from "@/lib/auth";
import { pdfActaServicioTecnico } from "@/lib/pdf";
import { TIPOS_EQUIPO, reducirFoto, type FotoEquipo } from "@/lib/equipos";
import { personaActual, soles, fechaPE, hoy, useRol } from "@/lib/storage";
import { clienteVacio, getClientes, getCondicionesPago, guardarCliente } from "@/lib/ventas";
import { CUENTAS_COBRO, FormCliente, medioCobro } from "@/app/(dashboard)/dashboard/ventas/comun";
import { CampoAdjuntoOperacion } from "@/components/operacion/CampoAdjuntoOperacion";
import { esCuentaDolares, requiereOperacion } from "@/lib/operacion";
import { formaDeCondicion, lineaVacia, totalesVenta } from "@/lib/ventas";
import type { AdjuntoOperacion } from "@/lib/types";
import { enviarSunat, sunatValido } from "@/lib/sunat";
import { datosFacturaRepuestos, facturaVigenteServicio, facturarRepuestosServicio, type LineaFacturaRepuesto } from "@/lib/servicioTecnico";
import type { Cliente } from "@/lib/types";
import type { IndirectoServicio, InsumoServicio } from "@/lib/servicioTecnico";
import {
  costoInternoServicio,
  DIAS_GARANTIA_SERVICIO,
  ESTADOS_SERVICIO,
  LUGARES_SERVICIO,
  TIPOS_SERVICIO,
  datosDeServicio,
  agregarSeguimiento,
  anularServicio,
  cambiarEstado,
  editarServicio,
  entregarServicio,
  garantiaVigente,
  nombreEstadoServicio,
  nombreLugarServicio,
  nombreTipoServicio,
  registrarServicio,
  servicioVacio,
  stockRepuestos,
  totalesServicio,
  useServicios,
  validarCodigoMotor,
  faltasServicio,
  type DatosServicio,
  type RepuestoServicio,
  type ResultadoValidacion,
  type ServicioTecnico,
} from "@/lib/servicioTecnico";

/** Ejecuta una acción y avisa el resultado (mismo criterio que ejecutar() de components/ui). */
function accion(fn: () => void, ok: string): boolean {
  try {
    fn();
    toast(ok, "ok");
    return true;
  } catch (e) {
    toast(e instanceof Error ? e.message : "Error inesperado", "error");
    return false;
  }
}

const persona = () => personaActual().persona || "Sin nombre";
const nuevoRepuesto = (): RepuestoServicio => ({ id: Math.random().toString(36).slice(2), stockId: "", libre: false, unidad: "", descripcion: "", cantidad: 1, precioUnitario: 0, esCambio: false, aprobadoPorCliente: false });

/** Servicio técnico (beta) de Comercial Arequipa: equipos de taller y labor minera, garantía del servicio y post venta. */
export function ServicioTecnico() {
  const servicios = useServicios();
  const [buscar, setBuscar] = useState("");
  const [filtroEstado, setFiltroEstado] = useState("");
  const [editor, setEditor] = useState<{ id?: string; datos: DatosServicio } | null>(null);
  const [detalleId, setDetalleId] = useState<string | null>(null);
  const soloLectura = !!getSesion()?.soloLectura;

  const filas = useMemo(() => {
    const q = buscar.trim().toUpperCase();
    return servicios.filter(
      (s) =>
        (!filtroEstado || s.estado === filtroEstado) &&
        (!q || [s.numero, s.cliente, s.codigoMotor, s.tipoEquipo, s.modelo].some((x) => (x ?? "").toUpperCase().includes(q)))
    );
  }, [servicios, buscar, filtroEstado]);

  const detalle = servicios.find((s) => s.id === detalleId) ?? null;

  return (
    <div className="space-y-4">
      <div className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
        <strong>Beta.</strong> Garantía del servicio: {DIAS_GARANTIA_SERVICIO} días desde la entrega. No cubre repuestos. Ningún cambio de pieza se hace sin validación previa del cliente.
      </div>

      <Card>
        <CardHeader
          title="Servicio técnico"
          subtitle="Mantenimiento, reparación y garantía de equipos en taller o labor minera"
          action={!soloLectura ? <Button onClick={() => setEditor({ datos: servicioVacio() })}>Nuevo servicio</Button> : undefined}
        />
        <div className="mb-3 flex flex-wrap gap-2">
          <Input placeholder="Buscar por N°, cliente, código de motor o equipo" value={buscar} onChange={(e) => setBuscar(e.target.value)} className="max-w-md" />
          <Select value={filtroEstado} onChange={(e) => setFiltroEstado(e.target.value)} options={ESTADOS_SERVICIO.map((x) => ({ value: x.value, label: x.label }))} placeholder="Todos los estados" />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs uppercase text-slate-500">
                <th className="py-2 pr-3">N°</th>
                <th className="pr-3">Ingreso</th>
                <th className="pr-3">Cliente</th>
                <th className="pr-3">Equipo · motor</th>
                <th className="pr-3">Tipo</th>
                <th className="pr-3">Estado</th>
                <th className="pr-3">Garantía hasta</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {filas.map((s) => (
                <tr key={s.id} className="border-b last:border-0">
                  <td className="py-2 pr-3 font-semibold">{s.numero}</td>
                  <td className="pr-3">{fechaPE(s.fechaIngreso)}</td>
                  <td className="pr-3">{s.cliente}</td>
                  <td className="pr-3">
                    {s.tipoEquipo}
                    <div className="text-xs text-slate-500">
                      Motor {s.codigoMotor} · {s.validacion === "PROPIO" ? `Equipo COMBOY ${s.equipoId}` : "Otra marca"}
                    </div>
                  </td>
                  <td className="pr-3">{nombreTipoServicio(s.tipo)}</td>
                  <td className="pr-3"><Badge estado={s.estado} /></td>
                  <td className="pr-3">{s.garantiaHasta ? fechaPE(s.garantiaHasta) : "-"}</td>
                  <td className="text-right">
                    <Button size="sm" variant="secondary" onClick={() => setDetalleId(s.id)}>Ver</Button>
                  </td>
                </tr>
              ))}
              {filas.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-6 text-center text-slate-500">No hay servicios con esos datos.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {editor && <FormularioServicio inicial={editor.datos} id={editor.id} onCerrar={() => setEditor(null)} onGuardado={(id) => { setEditor(null); setDetalleId(id); }} />}
      {detalle && <DetalleServicio s={detalle} soloLectura={soloLectura} onCerrar={() => setDetalleId(null)} onEditar={() => setEditor({ id: detalle.id, datos: datosDeServicio(detalle) })} />}
    </div>
  );
}

// ---------------------------------------------------------------------
// Alta y edición
// ---------------------------------------------------------------------
function FormularioServicio({ inicial, id, onCerrar, onGuardado }: { inicial: DatosServicio; id?: string; onCerrar: () => void; onGuardado: (id: string) => void }) {
  const [d, setD] = useState<DatosServicio>(inicial);
  const [val, setVal] = useState<ResultadoValidacion | null>(null);
  const [fotosCargando, setFotosCargando] = useState(false);
  const clientes = getClientes();
  const set = <K extends keyof DatosServicio>(k: K, v: DatosServicio[K]) => setD((x) => ({ ...x, [k]: v }));
  const totales = totalesServicio(d);
  const vigente = d.codigoMotor ? garantiaVigente(d.codigoMotor, d.fechaIngreso) : null;

  const setRep = (i: number, patch: Partial<RepuestoServicio>) => set("repuestos", d.repuestos.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const validar = () => {
    try {
      const r = validarCodigoMotor(d.codigoMotor);
      setVal(r);
      const eq = r.equipo;
      if (eq) setD((x) => ({ ...x, tipoEquipo: x.tipoEquipo || eq.tipo_equipo, modelo: x.modelo || eq.modelo || "", serieChasis: x.serieChasis || eq.codigo_chasis || "", marcaMotor: x.marcaMotor || eq.marca_motor || "" }));
    } catch (e) {
      setVal(null);
      toast(e instanceof Error ? e.message : "Error inesperado", "error");
    }
  };

  const fotos = async (files: FileList | null) => {
    if (!files?.length) return;
    setFotosCargando(true);
    try {
      const nuevas: FotoEquipo[] = [];
      for (const f of Array.from(files)) nuevas.push(await reducirFoto(f, 1024));
      set("fotos", [...d.fotos, ...nuevas]);
    } catch (e) {
      toast(e instanceof Error ? e.message : "No se pudo leer la foto", "error");
    } finally {
      setFotosCargando(false);
    }
  };

  const guardar = () => {
    try {
      const r: ServicioTecnico = id ? editarServicio(id, d, persona()) : registrarServicio(d, persona(), clientes);
      toast(id ? "Servicio actualizado" : "Servicio registrado");
      onGuardado(r.id);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Error inesperado", "error");
    }
  };

  const faltan = faltasServicio(d, clientes);

  return (
    <Modal open onClose={onCerrar} title={id ? "Editar servicio técnico" : "Nuevo servicio técnico"} wide>
      <div className="space-y-5">
        <section className="grid gap-3 md:grid-cols-3">
          <Field label="Tipo de servicio">
            <Select value={d.tipo} onChange={(e) => set("tipo", e.target.value as DatosServicio["tipo"])} options={TIPOS_SERVICIO.map((x) => ({ value: x.value, label: x.label }))} />
          </Field>
          <Field label="Fecha de ingreso">
            <Input type="date" value={d.fechaIngreso} onChange={(e) => set("fechaIngreso", e.target.value)} />
          </Field>
          <Field label="Lugar">
            <Select value={d.lugar} onChange={(e) => set("lugar", e.target.value as DatosServicio["lugar"])} options={LUGARES_SERVICIO.map((x) => ({ value: x.value, label: x.label }))} />
          </Field>
          <Field label={d.lugar === "TALLER" ? "Taller" : "Labor minera (nombre, nivel, tajo)"} className="md:col-span-3">
            <Input value={d.ubicacion} onChange={(e) => set("ubicacion", e.target.value)} />
          </Field>
        </section>

        <section>
          <h3 className="mb-2 font-semibold">Cliente</h3>
          <div className="grid gap-3 md:grid-cols-3">
            <Field label="Cliente (base de clientes)" hint="Escriba el nombre o el RUC para filtrar" className="md:col-span-3">
              <BuscadorCliente clientes={clientes} value={d.clienteId} onChange={(id) => set("clienteId", id)} />
            </Field>
            <Field label="Contacto (representante)"><Input value={d.contactoNombre} onChange={(e) => set("contactoNombre", e.target.value)} /></Field>
            <Field label="Teléfono de contacto"><Input value={d.contactoTelefono} onChange={(e) => set("contactoTelefono", e.target.value)} /></Field>
          </div>
        </section>

        <section>
          <h3 className="mb-2 font-semibold">Equipo y código de motor</h3>
          <div className="grid gap-3 md:grid-cols-3">
            <Field label="Tipo de equipo">
              <Select value={d.tipoEquipo} onChange={(e) => set("tipoEquipo", e.target.value)} placeholder="Seleccione" options={TIPOS_EQUIPO.map((t) => ({ value: t, label: t }))} />
            </Field>
            <Field label="Modelo"><Input value={d.modelo} onChange={(e) => set("modelo", e.target.value)} /></Field>
            <Field label="Marca de motor"><Input value={d.marcaMotor} onChange={(e) => set("marcaMotor", e.target.value)} /></Field>
            <Field label="Código de motor" hint="Se valida con la base de Producción">
              <div className="flex gap-2">
                <Input value={d.codigoMotor} onChange={(e) => { set("codigoMotor", e.target.value); setVal(null); }} />
                <Button variant="secondary" onClick={validar} disabled={!d.codigoMotor.trim()}>Validar</Button>
              </div>
            </Field>
            <Field label="Chasis / serie del equipo"><Input value={d.serieChasis} onChange={(e) => set("serieChasis", e.target.value)} /></Field>
            <Field label="Horómetro"><Input value={d.horometro} onChange={(e) => set("horometro", e.target.value)} /></Field>
          </div>
          {val && (
            <p className={`mt-2 rounded-md px-3 py-2 text-sm ${val.estado === "PROPIO" ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-700"}`}>
              {val.mensaje}
            </p>
          )}
          {vigente && (
            <p className="mt-2 rounded-md bg-sky-50 px-3 py-2 text-sm text-sky-900">
              Este motor tiene garantía del servicio vigente ({vigente.numero}, hasta {fechaPE(vigente.garantiaHasta)}).
            </p>
          )}
        </section>

        <section className="grid gap-3 md:grid-cols-2">
          <h3 className="font-semibold md:col-span-2">Ingreso</h3>
          <Field label="Fallas que reporta el cliente"><Textarea rows={3} value={d.fallas} onChange={(e) => set("fallas", e.target.value)} /></Field>
          <Field label="Estado en que ingresa el equipo" hint="Golpes, fugas, tablero, horómetro, accesorios, etc."><Textarea rows={3} value={d.estadoIngreso} onChange={(e) => set("estadoIngreso", e.target.value)} /></Field>
          <Field label="Fotos del ingreso" className="md:col-span-2">
            <input type="file" accept="image/*" multiple disabled={fotosCargando} onChange={(e) => void fotos(e.target.files)} className="text-sm" />
            {fotosCargando && <p className="text-xs text-slate-500">Procesando fotos…</p>}
            <div className="mt-2 flex flex-wrap gap-2">
              {d.fotos.map((f, i) => (
                <div key={i} className="relative">
                  <img src={f.url} alt={f.nombre} className="h-20 w-20 rounded object-cover" />
                  <button type="button" className="absolute -right-1 -top-1 rounded-full bg-white px-1 text-xs shadow" onClick={() => set("fotos", d.fotos.filter((_, j) => j !== i))}>×</button>
                </div>
              ))}
            </div>
          </Field>
        </section>

        <section className="grid gap-3">
          <h3 className="font-semibold">Diagnóstico y repuestos</h3>
          <Field label="Diagnóstico"><Textarea rows={3} value={d.diagnostico} onChange={(e) => set("diagnostico", e.target.value)} /></Field>
          <div className="space-y-2">
            {d.repuestos.map((r, i) => (
              <div key={r.id} className="grid items-end gap-2 rounded-md border p-2 md:grid-cols-[2fr_80px_120px_auto_auto]">
                {r.libre ? (
                  <Field label="Pieza nueva" hint="Solo para este servicio: no descuenta stock ni entra al catálogo">
                    <div className="flex gap-2">
                      <Input value={r.descripcion} placeholder="Descripción de la pieza" onChange={(e) => setRep(i, { descripcion: e.target.value })} />
                      <Button size="sm" variant="ghost" onClick={() => setRep(i, { libre: false, stockId: "", unidad: "", descripcion: "" })}>Del stock</Button>
                    </div>
                  </Field>
                ) : (
                  <Field label="Repuesto (stock de Almacén)" hint={!r.stockId ? "Elija un producto de la lista o marque pieza nueva" : undefined}>
                    <BuscadorLista
                      items={stockRepuestos(d.sedeStock).map((x) => ({ id: x.id, label: `${x.nombre} · ${x.unidad}`, sub: `Disponible: ${x.cantidad} · costo ${soles(x.costoUnit)}` }))}
                      value={r.stockId}
                      placeholder="Buscar repuesto en stock"
                      onNueva={() => setRep(i, { libre: true, stockId: "", unidad: "", descripcion: "" })}
                      onChange={(id) => {
                        const item = stockRepuestos(d.sedeStock).find((x) => x.id === id);
                        if (item) setRep(i, { stockId: item.id, unidad: item.unidad, descripcion: item.nombre, precioUnitario: item.costoUnit || r.precioUnitario });
                      }}
                    />
                  </Field>
                )}
                <Field label="Cant."><Input type="number" min={0} value={r.cantidad} onChange={(e) => setRep(i, { cantidad: Number(e.target.value) })} /></Field>
                <Field label="Precio unit. (con IGV)"><Input type="number" min={0} step="0.01" value={r.precioUnitario} onChange={(e) => setRep(i, { precioUnitario: Number(e.target.value) })} /></Field>
                <label className="flex items-center gap-2 pb-2 text-sm"><input type="checkbox" checked={r.esCambio} onChange={(e) => setRep(i, { esCambio: e.target.checked, aprobadoPorCliente: e.target.checked ? r.aprobadoPorCliente : false })} /> Cambio de pieza</label>
                <div className="flex items-center gap-2">
                  {r.esCambio && (
                    <label className="flex items-center gap-2 text-sm text-rose-700"><input type="checkbox" checked={r.aprobadoPorCliente} onChange={(e) => setRep(i, { aprobadoPorCliente: e.target.checked })} /> Cliente aprobó</label>
                  )}
                  <Button size="sm" variant="secondary" onClick={() => set("repuestos", d.repuestos.filter((_, j) => j !== i))}>Quitar</Button>
                </div>
              </div>
            ))}
            <Button variant="secondary" size="sm" onClick={() => set("repuestos", [...d.repuestos, nuevoRepuesto()])}>+ Agregar repuesto</Button>
          </div>
          <div className="grid gap-3 md:grid-cols-3">
            <Field label="Horas de trabajo"><Input type="number" min={0} step="0.5" value={d.horasTrabajo} onChange={(e) => set("horasTrabajo", Number(e.target.value))} /></Field>
            <Field label="Tarifa por hora (con IGV)"><Input type="number" min={0} step="0.01" value={d.tarifaHora} onChange={(e) => set("tarifaHora", Number(e.target.value))} /></Field>
            <div className="rounded-md bg-slate-50 px-3 py-2 text-sm">
              <div>Repuestos: <strong>{soles(totales.repuestos)}</strong></div>
              <div>Insumos e indirectos: <strong>{soles(totales.insumos + totales.indirectos)}</strong></div>
              <div>Mano de obra: <strong>{d.tipo === "GARANTIA" ? "cubierta por garantía" : soles(totales.manoObra)}</strong></div>
              <div>Costo del servicio: <strong>{soles(totales.total)}</strong></div>
            </div>
          </div>
          {d.tipo === "GARANTIA" && !vigente && (
            <Field label="Garantía fuera de plazo: autorizada por" hint="Obligatorio si no hay servicio previo vigente de este motor">
              <Input value={d.autorizadoGarantiaPor} onChange={(e) => set("autorizadoGarantiaPor", e.target.value)} />
            </Field>
          )}
          <CostosInternos insumos={d.insumos} indirectos={d.indirectos} onCambio={(insumos, indirectos) => setD((x) => ({ ...x, insumos, indirectos }))} costo={costoInternoServicio(d)} />
          <Field label="Observaciones"><Textarea rows={2} value={d.observaciones} onChange={(e) => set("observaciones", e.target.value)} /></Field>
        </section>

        {faltan.length > 0 && <p className="text-sm text-amber-700">Falta: {faltan[0]}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onCerrar}>Cancelar</Button>
          <Button onClick={guardar}>{id ? "Guardar cambios" : "Registrar servicio"}</Button>
        </div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------
// Detalle: estado, seguimiento post venta, entrega, acta y anulación
// ---------------------------------------------------------------------
function DetalleServicio({ s, soloLectura, onCerrar, onEditar }: { s: ServicioTecnico; soloLectura: boolean; onCerrar: () => void; onEditar: () => void }) {
  const [estado, setEstado] = useState<string>(s.estado);
  const [seg, setSeg] = useState({ medio: "LLAMADA" as const, detalle: "" });
  const [ent, setEnt] = useState({ fecha: hoy(), recibidoPor: "", dni: "", clausulasAceptadas: false });
  const [motivo, setMotivo] = useState("");
  const [anulando, setAnulando] = useState(false);
  const t = totalesServicio(s);
  const ci = costoInternoServicio(s);
  const cerrado = s.estado === "ENTREGADO" || s.estado === "ANULADO";

  return (
    <Modal open onClose={onCerrar} title={`${s.numero} · ${s.cliente}`} wide>
      <div className="space-y-4 text-sm">
        <div className="grid gap-2 md:grid-cols-3">
          <div><span className="text-slate-500">Estado:</span> <Badge estado={s.estado} /></div>
          <div><span className="text-slate-500">Tipo:</span> {nombreTipoServicio(s.tipo)} · {nombreLugarServicio(s.lugar)}{s.ubicacion ? ` · ${s.ubicacion}` : ""}</div>
          <div><span className="text-slate-500">Ingreso:</span> {fechaPE(s.fechaIngreso)}</div>
          <div><span className="text-slate-500">Equipo:</span> {s.tipoEquipo} {s.modelo}</div>
          <div><span className="text-slate-500">Código de motor:</span> {s.codigoMotor} · {s.validacion === "PROPIO" ? `COMBOY VID ${s.equipoId}` : "Otra marca"}</div>
          <div><span className="text-slate-500">Garantía del servicio:</span> {s.garantiaHasta ? `hasta ${fechaPE(s.garantiaHasta)}` : `${DIAS_GARANTIA_SERVICIO} días desde la entrega`}</div>
        </div>
        <div><strong>Fallas:</strong> {s.fallas || "-"}</div>
        <div><strong>Estado al ingresar:</strong> {s.estadoIngreso || "-"}</div>
        <div><strong>Diagnóstico:</strong> {s.diagnostico || "-"}</div>
        {s.fotos.length > 0 && (
          <div className="flex flex-wrap gap-2">{s.fotos.map((f, i) => <img key={i} src={f.url} alt={f.nombre} className="h-24 w-24 rounded object-cover" />)}</div>
        )}
        {s.repuestos.length > 0 && (
          <ul className="list-disc pl-5">
            {s.repuestos.map((r) => (
              <li key={r.id}>
                {r.descripcion} × {r.cantidad} · {soles(r.cantidad * r.precioUnitario)}
                {r.libre && <span className="text-slate-500"> · pieza nueva (no descuenta stock)</span>}
                {r.esCambio && <span className={r.aprobadoPorCliente ? " text-emerald-700" : " text-rose-700"}> · cambio {r.aprobadoPorCliente ? "validado por el cliente" : "SIN validación"}</span>}
              </li>
            ))}
          </ul>
        )}
        <div className="rounded-md border border-dashed border-slate-300 bg-slate-50 p-2 text-xs text-slate-600">
          <strong>Insumos cobrados al cliente:</strong> insumos {soles(ci.insumos)} · costos indirectos {soles(ci.indirectos)} · utilidad estimada {soles(ci.utilidad)}
        </div>
        <div className="font-semibold">Costo del servicio: {soles(t.total)} (repuestos {soles(t.repuestos)} · mano de obra {s.tipo === "GARANTIA" ? "cubierta por garantía" : soles(t.manoObra)})</div>

        {s.estado === "ENTREGADO" && s.repuestos.length > 0 && !soloLectura && <FacturarRepuestos s={s} onHecho={onCerrar} />}
        {s.comprobanteNumero && (
          facturaVigenteServicio(s) ? (
            <div className="text-sm text-emerald-700">Repuestos facturados: <strong>{s.comprobanteNumero}</strong></div>
          ) : (
            <div className="text-sm text-amber-700">Factura anterior <strong>{s.comprobanteNumero}</strong> anulada: puede volver a emitir abajo.</div>
          )
        )}

        {s.seguimientos.length > 0 && (
          <div>
            <strong>Seguimiento post venta:</strong>
            <ul className="list-disc pl-5">{s.seguimientos.map((x, i) => <li key={i}>{fechaPE(x.fecha)} · {x.medio} · {x.detalle} ({x.persona})</li>)}</ul>
          </div>
        )}

        {!soloLectura && !cerrado && (
          <div className="grid gap-3 rounded-md border p-3 md:grid-cols-2">
            <Field label="Cambiar estado">
              <div className="flex gap-2">
                <Select value={estado} onChange={(e) => setEstado(e.target.value)} options={ESTADOS_SERVICIO.filter((x) => x.value !== "ENTREGADO" && x.value !== "ANULADO").map((x) => ({ value: x.value, label: x.label }))} />
                <Button variant="secondary" onClick={() => accion(() => cambiarEstado(s.id, estado as ServicioTecnico["estado"], persona()), `Estado: ${nombreEstadoServicio(estado)}`)}>Guardar</Button>
              </div>
            </Field>
            <Field label="Seguimiento post venta">
              <div className="flex gap-2">
                <Select value={seg.medio} onChange={(e) => setSeg({ ...seg, medio: e.target.value as typeof seg.medio })} options={[{ value: "LLAMADA", label: "Llamada" }, { value: "WHATSAPP", label: "WhatsApp" }, { value: "VISITA", label: "Visita" }, { value: "CORREO", label: "Correo" }]} />
                <Input value={seg.detalle} onChange={(e) => setSeg({ ...seg, detalle: e.target.value })} placeholder="¿Cómo funciona el equipo?" />
                <Button variant="secondary" onClick={() => accion(() => agregarSeguimiento(s.id, seg.medio, seg.detalle, persona()), "Seguimiento registrado") && setSeg({ ...seg, detalle: "" })}>+</Button>
              </div>
            </Field>

            <div className="md:col-span-2 space-y-2 rounded-md bg-slate-50 p-3">
              <strong>Entrega al cliente (acta)</strong>
              <div className="grid gap-2 md:grid-cols-3">
                <Input type="date" value={ent.fecha} onChange={(e) => setEnt({ ...ent, fecha: e.target.value })} />
                <Input placeholder="Recibe (nombre)" value={ent.recibidoPor} onChange={(e) => setEnt({ ...ent, recibidoPor: e.target.value })} />
                <Input placeholder="DNI" value={ent.dni} onChange={(e) => setEnt({ ...ent, dni: e.target.value })} />
              </div>
              <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={ent.clausulasAceptadas} onChange={(e) => setEnt({ ...ent, clausulasAceptadas: e.target.checked })} /> El cliente leyó y acepta las cláusulas del acta, incluida la garantía del servicio de {DIAS_GARANTIA_SERVICIO} días (no cubre repuestos).</label>
              <div className="flex flex-wrap gap-2">
                <Button disabled={s.estado !== "LISTO"} onClick={() => accion(() => entregarServicio(s.id, ent, persona()), "Equipo entregado")}>Registrar entrega</Button>
                {s.estado !== "LISTO" && <span className="self-center text-xs text-slate-500">Se entrega cuando el estado sea &quot;Listo para entregar&quot;.</span>}
              </div>
            </div>
          </div>
        )}

        {!soloLectura && !cerrado && (
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={onEditar}>Editar datos</Button>
            {!anulando ? (
              <Button variant="danger" onClick={() => setAnulando(true)}>Anular</Button>
            ) : (
              <>
                <Input placeholder="Motivo de anulación" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
                <Button variant="danger" onClick={() => accion(() => anularServicio(s.id, motivo, persona()), `${s.numero} anulado`) && onCerrar()}>Confirmar anulación</Button>
              </>
            )}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => pdfActaServicioTecnico(s)}>Acta de entrega (PDF)</Button>
          {s.entregaRecibidoPor && <span className="text-xs text-slate-500">Entregado a {s.entregaRecibidoPor} · DNI {s.entregaDni} · {soles(t.total)}</span>}
        </div>
      </div>
    </Modal>
  );
}

/** Buscador de cliente: se filtra mientras escribe el nombre o el RUC/DNI; al final, "Añadir nuevo". */
/** Vista previa editable + pago antes de emitir la factura o boleta de los repuestos (Williams 2026-12-29). */
function FacturarRepuestos({ s, onHecho }: { s: ServicioTecnico; onHecho: () => void }) {
  const [rol] = useRol();
  const condiciones = getCondicionesPago();
  const cliente = getClientes().find((c) => c.id === s.clienteId);
  const tipoDoc = cliente?.tipoDoc === "RUC" ? "Factura" : "Boleta";
  const [lineas, setLineas] = useState<LineaFacturaRepuesto[]>(() =>
    s.repuestos.map((r) => ({ descripcion: r.descripcion, cantidad: Number(r.cantidad), precio: Number(r.precioUnitario) }))
  );
  const [condPagoId, setCondPagoId] = useState(condiciones[0]?.id ?? "");
  const [cuenta, setCuenta] = useState(CUENTAS_COBRO[0]);
  const [inicial, setInicial] = useState(0);
  const [nroOperacion, setNroOperacion] = useState("");
  const [adjunto, setAdjunto] = useState<AdjuntoOperacion | undefined>(undefined);
  const [vista, setVista] = useState(false);
  const [enviando, setEnviando] = useState(false);

  if (facturaVigenteServicio(s)) return null;

  const condicion = condiciones.find((c) => c.id === condPagoId);
  const aCredito = !!condicion && formaDeCondicion(condicion) !== "CONTADO";
  const totales = totalesVenta(
    lineas.map((l) => ({ ...lineaVacia(), descripcion: l.descripcion, cantidad: Number(l.cantidad) || 0, precio: Number(l.precio) || 0 })),
    true,
    0,
    true
  );
  const cobrar = aCredito ? Math.max(0, Number(inicial) || 0) : totales.total;
  const fueraDeTope = cobrar > 0 && requiereOperacion(cobrar, esCuentaDolares(cuenta));
  let previa: string | null = null;
  try {
    datosFacturaRepuestos(s, getClientes(), lineas);
  } catch (e) {
    previa = e instanceof Error ? e.message : "No se puede facturar";
  }

  const cambiarLinea = (i: number, cambio: Partial<LineaFacturaRepuesto>) =>
    setLineas(lineas.map((l, j) => (j === i ? { ...l, ...cambio } : l)));

  const emitir = async () => {
    setEnviando(true);
    try {
      const c = await facturarRepuestosServicio(
        s.id,
        { condPagoId, cuenta, medio: medioCobro(cuenta), lineas, inicial: aCredito ? inicial : 0, nroOperacion, adjunto },
        persona(),
        rol
      );
      toast(`${c.numero} emitido`, "ok");
      try {
        const r = await enviarSunat(c, rol);
        toast(sunatValido(r.estado) ? `${c.numero}: ${r.descripcion || "aceptado por SUNAT"}` : `${c.numero}: ${r.estado} ${r.descripcion ?? ""}`.trim(), sunatValido(r.estado) ? "ok" : "error");
      } catch (e) {
        toast(`${c.numero} emitido, pero no se envió a SUNAT: ${e instanceof Error ? e.message : e}`, "error");
      }
      onHecho();
    } catch (e) {
      toast(e instanceof Error ? e.message : "No se pudo emitir", "error");
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="space-y-3 rounded-md border border-slate-300 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong>Facturar repuestos · {tipoDoc}</strong>
        <Button variant="secondary" onClick={() => setVista(!vista)}>{vista ? "Editar" : "Vista previa"}</Button>
      </div>

      {!vista ? (
        <div className="space-y-2">
          {lineas.map((l, i) => (
            <div key={i} className="grid gap-2 md:grid-cols-[1fr_90px_120px_auto]">
              <Input value={l.descripcion} onChange={(e) => cambiarLinea(i, { descripcion: e.target.value })} placeholder="Descripción" />
              <Input type="number" min="0" value={l.cantidad} onChange={(e) => cambiarLinea(i, { cantidad: Number(e.target.value) })} placeholder="Cant." />
              <Input type="number" min="0" step="0.01" value={l.precio} onChange={(e) => cambiarLinea(i, { precio: Number(e.target.value) })} placeholder="P. unit. con IGV" />
              <Button variant="danger" onClick={() => setLineas(lineas.filter((_, j) => j !== i))}>Quitar</Button>
            </div>
          ))}
          <Button variant="secondary" onClick={() => setLineas([...lineas, { descripcion: "", cantidad: 1, precio: 0 }])}>+ Agregar repuesto</Button>
        </div>
      ) : (
        <div className="overflow-x-auto text-sm">
          <table className="w-full">
            <thead className="text-left text-xs text-slate-500">
              <tr><th>Descripción</th><th className="text-right">Cant.</th><th className="text-right">P. unit.</th><th className="text-right">Total</th></tr>
            </thead>
            <tbody>
              {lineas.map((l, i) => (
                <tr key={i} className="border-t">
                  <td>{l.descripcion}</td>
                  <td className="text-right">{l.cantidad}</td>
                  <td className="text-right">{soles(Number(l.precio) || 0)}</td>
                  <td className="text-right">{soles((Number(l.cantidad) || 0) * (Number(l.precio) || 0))}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-2 text-right text-xs text-slate-600">Base {soles(totales.base)} · IGV {soles(totales.igv)}</div>
          <div className="text-right font-semibold">Total {soles(totales.total)}</div>
          <div className="text-xs text-slate-500">Cliente: {cliente?.razonSocial ?? s.cliente} · {cliente?.tipoDoc} {cliente?.numDoc}</div>
        </div>
      )}

      <div className="grid gap-2 rounded-md bg-slate-50 p-3 md:grid-cols-2">
        <Field label="Condición de pago">
          <Select value={condPagoId} onChange={(e) => setCondPagoId(e.target.value)} options={condiciones.map((c) => ({ value: c.id, label: c.nombre }))} />
        </Field>
        <Field label={aCredito ? "Pago inicial" : "Cuenta donde entra el cobro"}>
          {aCredito ? (
            <Input type="number" min="0" step="0.01" value={inicial} onChange={(e) => setInicial(Number(e.target.value))} />
          ) : (
            <Select value={cuenta} onChange={(e) => setCuenta(e.target.value)} options={CUENTAS_COBRO.map((c) => ({ value: c, label: c }))} />
          )}
        </Field>
        {aCredito && (
          <Field label="Cuenta donde entra el pago inicial">
            <Select value={cuenta} onChange={(e) => setCuenta(e.target.value)} options={CUENTAS_COBRO.map((c) => ({ value: c, label: c }))} />
          </Field>
        )}
        {cobrar > 0 && (
          <div className="md:col-span-2 space-y-2">
            <div className="text-xs text-slate-600">
              {aCredito ? `Pago inicial ${soles(cobrar)} · saldo ${soles(Math.max(0, totales.total - cobrar))} a cuentas por cobrar` : `Cobro al contado ${soles(cobrar)}`}
            </div>
            <Field label={`N° de operación${fueraDeTope ? " (obligatorio)" : ""}`}>
              <Input value={nroOperacion} onChange={(e) => setNroOperacion(e.target.value)} placeholder="N° de operación del banco" />
            </Field>
            <CampoAdjuntoOperacion value={adjunto} onChange={setAdjunto} obligatorio={fueraDeTope} />
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button disabled={!!previa || enviando || !condPagoId} onClick={emitir}>{enviando ? "Emitiendo…" : `Emitir ${tipoDoc.toLowerCase()}`}</Button>
        {previa && <span className="text-xs text-rose-700">{previa}</span>}
      </div>
    </div>
  );
}

function BuscadorCliente({ clientes, value, onChange }: { clientes: Cliente[]; value: string; onChange: (id: string) => void }) {
  const [q, setQ] = useState("");
  const [abierto, setAbierto] = useState(false);
  const [nuevo, setNuevo] = useState<Cliente | null>(null);
  const sel = clientes.find((c) => c.id === value);
  const termino = q.trim().toUpperCase();
  const lista = clientes
    .filter((c) => c.estado === "ACTIVO")
    .filter((c) => !termino || c.razonSocial.toUpperCase().includes(termino) || c.numDoc.toUpperCase().includes(termino))
    .slice(0, 30);

  const guardarNuevo = () => {
    if (!nuevo) return;
    try {
      const creado = guardarCliente(nuevo);
      toast("Cliente registrado", "ok");
      setNuevo(null);
      onChange(creado.id);
      setQ("");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Error inesperado", "error");
    }
  };

  return (
    <div className="relative">
      <Input
        value={abierto ? q : sel ? `${sel.razonSocial} · ${sel.numDoc}` : q}
        placeholder="Nombre o RUC del cliente"
        onFocus={() => { setAbierto(true); setQ(""); }}
        onBlur={() => setTimeout(() => setAbierto(false), 150)}
        onChange={(e) => { setQ(e.target.value); setAbierto(true); }}
      />
      {abierto && (
        <ul className="absolute z-20 mt-1 max-h-72 w-full overflow-auto rounded-md border bg-white text-sm shadow-lg">
          {lista.map((c) => (
            <li key={c.id}>
              <button type="button" className="block w-full px-3 py-2 text-left hover:bg-slate-100" onMouseDown={(e) => { e.preventDefault(); onChange(c.id); setAbierto(false); setQ(""); }}>
                <span className="font-medium">{c.razonSocial}</span> <span className="text-slate-500">· {c.tipoDoc} {c.numDoc}</span>
              </button>
            </li>
          ))}
          {lista.length === 0 && <li className="px-3 py-2 text-slate-500">Sin coincidencias.</li>}
          <li className="border-t">
            <button type="button" className="block w-full px-3 py-2 text-left font-semibold text-sky-800 hover:bg-sky-50" onMouseDown={(e) => { e.preventDefault(); setAbierto(false); setNuevo({ ...clienteVacio(), numDoc: /^\d+$/.test(termino) ? termino : "", razonSocial: /^\d+$/.test(termino) ? "" : q.trim() }); }}>
              + Añadir nuevo cliente
            </button>
          </li>
        </ul>
      )}
      <Modal open={!!nuevo} onClose={() => setNuevo(null)} title="Nuevo cliente" wide>
        {nuevo && (
          <div className="space-y-4">
            <FormCliente form={nuevo} onChange={setNuevo} condiciones={getCondicionesPago()} rapido />
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setNuevo(null)}>Cancelar</Button>
              <Button onClick={guardarNuevo}>Guardar cliente</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

/** Lista buscable genérica (repuestos del stock). */
function BuscadorLista({ items, value, onChange, placeholder, onNueva }: { items: { id: string; label: string; sub?: string }[]; value: string; onChange: (id: string) => void; placeholder?: string; onNueva?: () => void }) {
  const [q, setQ] = useState("");
  const [abierto, setAbierto] = useState(false);
  const sel = items.find((x) => x.id === value);
  const t = q.trim().toUpperCase();
  const lista = items.filter((x) => !t || x.label.toUpperCase().includes(t)).slice(0, 40);
  return (
    <div className="relative">
      <Input
        value={abierto ? q : sel?.label ?? q}
        placeholder={placeholder}
        onFocus={() => { setAbierto(true); setQ(""); }}
        onBlur={() => setTimeout(() => setAbierto(false), 150)}
        onChange={(e) => { setQ(e.target.value); setAbierto(true); }}
      />
      {abierto && (
        <ul className="absolute z-20 mt-1 max-h-72 w-full overflow-auto rounded-md border bg-white text-sm shadow-lg">
          {lista.map((x) => (
            <li key={x.id}>
              <button type="button" className="block w-full px-3 py-2 text-left hover:bg-slate-100" onMouseDown={(e) => { e.preventDefault(); onChange(x.id); setAbierto(false); setQ(""); }}>
                <span className="font-medium">{x.label}</span>
                {x.sub && <span className="block text-xs text-slate-500">{x.sub}</span>}
              </button>
            </li>
          ))}
          {lista.length === 0 && <li className="px-3 py-2 text-slate-500">No hay productos en stock con ese nombre.</li>}
          {onNueva && (
            <li className="border-t">
              <button type="button" className="block w-full px-3 py-2 text-left font-semibold text-sky-800 hover:bg-sky-50" onMouseDown={(e) => { e.preventDefault(); setAbierto(false); setQ(""); onNueva(); }}>
                + Pieza nueva (no es de stock)
              </button>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

/** Insumos y costos indirectos (interno): se calcula el costo real y la utilidad, no sale en acta ni boleta. */
function CostosInternos({ insumos, indirectos, onCambio, costo }: { insumos: InsumoServicio[]; indirectos: IndirectoServicio[]; onCambio: (i: InsumoServicio[], c: IndirectoServicio[]) => void; costo: ReturnType<typeof costoInternoServicio> }) {
  const setIns = (id: string, p: Partial<InsumoServicio>) => onCambio(insumos.map((x) => (x.id === id ? { ...x, ...p } : x)), indirectos);
  const setInd = (id: string, p: Partial<IndirectoServicio>) => onCambio(insumos, indirectos.map((x) => (x.id === id ? { ...x, ...p } : x)));
  return (
    <section className="space-y-3 rounded-md border border-dashed border-slate-300 p-3">
      <div>
        <h3 className="font-semibold">Insumos y costos indirectos</h3>
        <p className="text-xs text-slate-500">Se suman al cobro del cliente como insumos (aparecen en el acta y en la boleta). El costo y la utilidad se calculan con estos mismos montos.</p>
      </div>
      <div className="space-y-2">
        <strong className="text-sm">Insumos</strong>
        {insumos.map((i) => (
          <div key={i.id} className="grid items-end gap-2 md:grid-cols-[2fr_80px_120px_auto]">
            <Field label="Insumo"><Input value={i.descripcion} onChange={(e) => setIns(i.id, { descripcion: e.target.value })} /></Field>
            <Field label="Cant."><Input type="number" min={0} step="any" value={i.cantidad} onChange={(e) => setIns(i.id, { cantidad: Number(e.target.value) })} /></Field>
            <Field label="Costo unit."><Input type="number" min={0} step="0.01" value={i.costoUnitario} onChange={(e) => setIns(i.id, { costoUnitario: Number(e.target.value) })} /></Field>
            <Button size="sm" variant="secondary" onClick={() => onCambio(insumos.filter((x) => x.id !== i.id), indirectos)}>Quitar</Button>
          </div>
        ))}
        <Button variant="secondary" size="sm" onClick={() => onCambio([...insumos, { id: Math.random().toString(36).slice(2), descripcion: "", cantidad: 1, costoUnitario: 0 }], indirectos)}>+ Agregar insumo</Button>
      </div>
      <div className="space-y-2">
        <strong className="text-sm">Costos indirectos</strong>
        {indirectos.map((x) => (
          <div key={x.id} className="grid items-end gap-2 md:grid-cols-[2fr_120px_auto]">
            <Field label="Concepto"><Input value={x.descripcion} onChange={(e) => setInd(x.id, { descripcion: e.target.value })} placeholder="Movilidad, energía, viáticos…" /></Field>
            <Field label="Monto"><Input type="number" min={0} step="0.01" value={x.monto} onChange={(e) => setInd(x.id, { monto: Number(e.target.value) })} /></Field>
            <Button size="sm" variant="secondary" onClick={() => onCambio(insumos, indirectos.filter((y) => y.id !== x.id))}>Quitar</Button>
          </div>
        ))}
        <Button variant="secondary" size="sm" onClick={() => onCambio(insumos, [...indirectos, { id: Math.random().toString(36).slice(2), descripcion: "", monto: 0 }])}>+ Agregar costo indirecto</Button>
      </div>
      <div className="grid gap-2 rounded-md bg-white p-2 text-sm md:grid-cols-4">
        <div>Insumos: <strong>{soles(costo.insumos)}</strong></div>
        <div>Indirectos: <strong>{soles(costo.indirectos)}</strong></div>
        <div>Costo total: <strong>{soles(costo.total)}</strong></div>
        <div>Utilidad estimada: <strong className={costo.utilidad < 0 ? "text-red-600" : "text-emerald-700"}>{soles(costo.utilidad)}</strong></div>
      </div>
    </section>
  );
}
