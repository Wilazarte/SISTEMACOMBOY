"use client";

import { ListaDocs, type FilaDoc } from "@/components/ui/ListaDocs";
import { useEffect, useRef, useState } from "react";
import { AlertTriangle, ArrowRightLeft, Pencil, Building2, Camera, CheckCircle2, ClipboardCheck, FileText, MapPin, PackageCheck, Save, Truck } from "lucide-react";
import { Badge, Button, Card, CardHeader, Empty, Field, Input, Modal, Select, Textarea, Timeline, cn, ejecutar, ejecutarAsync, toast } from "@/components/ui";
import { getSesion } from "@/lib/auth";
import { FirmaPad } from "@/components/FirmaPad";
import { ArchivoImg } from "@/components/ArchivoRef";
import { useEditar } from "@/lib/hooks/useEditar";
import { SEDES_STOCK as SEDES } from "@/lib/empresa";
import { pdfActaEntregaVenta, pdfGuiaRemision, pdfOrdenDespacho, pdfOrdenTraslado } from "@/lib/pdf";
import { useSedeSecocha } from "@/lib/sedes";
import { crearTraslado, type Traslado } from "@/lib/sucursal";
import { KEYS, MAX_ARCHIVO, abrirArchivo, subirBaucher, fechaPE, puede, r2, soles, stockDisponible, transferirStock, useRol, useStore } from "@/lib/storage";
import { disponibleEquipo, equipoDeLinea, registrarMovimiento, sedeEquipo, transferirEquipo, type EquipoTerminado } from "@/lib/equipos";
import { codigoDesdeNumero } from "@/lib/utils/codigos";
import {
  ESTADOS_OD,
  LUGARES_ENTREGA,
  cerrarDespacho,
  cerrarODSecocha,
  estadoOD,
  guardarObservacionOD,
  marcarAlistado,
  marcarODsVistas,
  origenOD,
  pendienteLinea,
  type EstadoAlmacen,
} from "@/lib/ventas";
import type { ArchivoAdjunto, LugarEntrega, OrdenDespacho, StockItem } from "@/lib/types";

const CONTADORES: { estado: EstadoAlmacen; label: string; cls: string }[] = [
  { estado: "PENDIENTE", label: "Pendiente", cls: "border-l-amber-500" },
  { estado: "PEDIDO_ALISTADO", label: "Alistado", cls: "border-l-azul-700" },
  { estado: "PEDIDO_ENTREGADO", label: "Entregado", cls: "border-l-emerald-600" },
  { estado: "DEJADO_EN_AGENCIA", label: "En agencia", cls: "border-l-corp" },
];

export const codigoOD = (o: OrdenDespacho) => codigoDesdeNumero("OD", o.numero, o.fecha);
const lugarTxt = (o: OrdenDespacho) => (o.lugar ? LUGARES_ENTREGA[o.lugar] : o.lugarEntrega || "-");

/** Órdenes de despacho: las crea Ventas al emitir; Almacén las alista y entrega. */
/**
 * vista "almacen": atiende (alistar / entregar / agencia). vista "ventas": registro y seguimiento
 * (solo lectura para Ventas; los botones de estado dependen del permiso despacho.dar).
 */
export function OrdenesDespacho({ vista = "almacen" }: { vista?: "almacen" | "ventas" }) {
  const [rol] = useRol();
  const ods = useStore<OrdenDespacho[]>(KEYS.DESPACHOS, []);
  useStore<StockItem[]>(KEYS.STOCK, []); // se re-renderiza cuando cambia el stock
  const [estado, setEstado] = useState<EstadoAlmacen | "">("");
  const [lugar, setLugar] = useState<LugarEntrega | "">("");
  const [selId, setSelId] = useState<string | null>(null);
  const habilitado = puede(rol, "despacho.dar");

  // Al abrir la pestaña, Almacén "ve" las órdenes nuevas (se apaga la campana)
  useEffect(() => {
    if (vista === "almacen" && habilitado && !getSesion()?.soloLectura) {
      try {
        marcarODsVistas(rol);
      } catch {
        /* sin permiso de escritura: la campana sigue */
      }
    }
  }, [vista, habilitado, rol, ods.length]);

  // Fechas y búsqueda: las del panel "Buscar / Filtrar" de la lista
  const lista = ods.filter((o) => (!estado || estadoOD(o) === estado) && (!lugar || o.lugar === lugar));
  const sel = ods.find((o) => o.id === selId) ?? null;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {CONTADORES.map((c) => {
          const n = ods.filter((o) => estadoOD(o) === c.estado).length;
          return (
            <button
              key={c.estado}
              onClick={() => setEstado(estado === c.estado ? "" : c.estado)}
              className={cn(
                "rounded-xl border border-l-4 border-plomo-200 bg-surface p-4 text-left shadow-card transition hover:bg-plomo-50",
                c.cls,
                estado === c.estado && "ring-2 ring-azul-900"
              )}
            >
              <p className="text-[11px] font-semibold uppercase tracking-wider text-plomo-500">{c.label}</p>
              <p className="mt-1 font-serif text-3xl text-fg">{n}</p>
            </button>
          );
        })}
      </div>

      <Card>
        <CardHeader
          title={vista === "ventas" ? "Registro y seguimiento de despachos" : "Órdenes de despacho"}
          subtitle={
            vista === "ventas"
              ? "Cada nota de pedido aprobada genera su orden de despacho. Aquí se ve en qué estado la tiene Almacén."
              : "Las genera Ventas al aprobar la nota de pedido. Almacén alista, entrega (con firma) o deja en agencia."
          }
        />
        {ods.length === 0 ? (
          <div className="p-5">
            <Empty icon={<Truck size={28} />} text="No hay órdenes de despacho" />
          </div>
        ) : (
          <ListaDocs
          tipo="ventas"
          extraActivos={[estado, lugar].filter(Boolean).length}
          filtrosExtra={
            <>
              <Select
                value={estado}
                onChange={(e) => setEstado(e.target.value as EstadoAlmacen | "")}
                placeholder="Estado: todos"
                options={(Object.keys(ESTADOS_OD) as EstadoAlmacen[]).map((k) => ({ value: k, label: ESTADOS_OD[k] }))}
                className="w-44"
              />
              <Select
                value={lugar}
                onChange={(e) => setLugar(e.target.value as LugarEntrega | "")}
                placeholder="Sede / lugar: todas"
                options={(Object.keys(LUGARES_ENTREGA) as LugarEntrega[]).map((k) => ({ value: k, label: LUGARES_ENTREGA[k] }))}
                className="w-52"
              />
            </>
          }
          filas={lista.map((o): FilaDoc => {
          return {
          id: o.id,
          fecha: o.fecha,
          contraparte: o.cliente,
          ref: (
            <>
              <span className="font-semibold text-fg">{codigoOD(o)}</span>
                  {o.vistoAlmacen === false && <span className="ml-2 rounded-full bg-corp px-1.5 py-0.5 text-[10px] font-bold text-white">NUEVA</span>}
                  <span className="ml-1.5 text-xs text-plomo-500">{origenOD(o)}</span>
                  <span className="ml-2 inline-block align-middle"><Badge estado={estadoOD(o)} /></span>
            </>
          ),
          total: `${o.items.length} ítem(s)`,
          acciones: (
            <>
              <div className="flex gap-1" onClick={(e) => e.stopPropagation()}>
                    <Button size="sm" variant="secondary" onClick={() => setSelId(o.id)}>
                      <ClipboardCheck size={14} /> Ver
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => pdfOrdenDespacho(o)} title="PDF">
                      <FileText size={14} />
                    </Button>
                  </div>
            </>
          ),
          buscar: `${codigoOD(o)} ${o.numero} ${origenOD(o)} ${o.clienteDoc ?? ""} ${o.guiaNro ?? ""}`,
          tipoDoc: "OD",
          estado: estadoOD(o),
          };
        })}
        />
        )}
      </Card>

      {sel && <DetalleOD od={sel} habilitado={habilitado} onClose={() => setSelId(null)} />}
    </div>
  );
}

type Modo = null | "ENTREGADO" | "AGENCIA" | "SECOCHA";

function DetalleOD({ od, habilitado, onClose }: { od: OrdenDespacho; habilitado: boolean; onClose: () => void }) {
  const [rol] = useRol();
  const usuario = getSesion()?.usuario ?? "";
  const e = estadoOD(od);
  const abierta = e === "PENDIENTE" || e === "PEDIDO_ALISTADO";
  const [obs, setObs] = useState(od.observacion ?? "");
  // Corregir la foto de la guía de una OD ya cerrada (queda en el historial de la OD)
  const { editar } = useEditar<OrdenDespacho>(KEYS.DESPACHOS);
  const fotoNuevaRef = useRef<HTMLInputElement>(null);
  const cambiarFoto = (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) return toast("La foto debe ser una imagen (JPG, PNG o WEBP).", "error");
    if (file.size > MAX_ARCHIVO) return toast(`La foto pesa ${(file.size / 1048576).toFixed(1)} MB. Máximo 1.5 MB.`, "error");
    subirBaucher(file, "despacho")
      .then(({ ref }) => ejecutar(() => void editar(od.id, { fotoGuia: { nombre: file.name, tipo: file.type, url: ref } }, "Foto de la guía corregida"), "Foto de la guía actualizada"))
      .catch((err) => toast((err as Error).message, "error"));
  };
  const [modo, setModo] = useState<Modo>(null);
  useStore<EquipoTerminado[]>(KEYS.EQUIPOS, []); // en vivo: equipos terminados
  /** Disponible en la sede: equipos terminados por chasis + sede + DISPONIBLE; repuestos por stock. */
  const dispLinea = (l: OrdenDespacho["items"][number], s: string): number | null => {
    const eq = equipoDeLinea(l);
    if (eq) return disponibleEquipo(eq.codigo_chasis, s);
    return l.productoNombre ? stockDisponible(s, l.productoNombre, l.unidad) : null;
  };
  /** Ubicación real: sede del equipo (si está DISPONIBLE) o sedes con stock del repuesto. */
  const ubicacionLinea = (l: OrdenDespacho["items"][number]): string => {
    const eq = equipoDeLinea(l);
    if (eq) return eq.estado === "DISPONIBLE" ? sedeEquipo(eq) : `${sedeEquipo(eq)} (${eq.estado})`;
    if (!l.productoNombre) return l.ubicacion ?? "-";
    const sedes = SEDES.filter((x) => stockDisponible(x, l.productoNombre, l.unidad) > 0);
    return sedes.length ? sedes.join(", ") : "Sin stock";
  };
  /** Otra sede con stock suficiente para lo que falta entregar de la línea. */
  const otraSede = (l: OrdenDespacho["items"][number]): string | null => {
    const eq = equipoDeLinea(l);
    if (eq) return eq.estado === "DISPONIBLE" && sedeEquipo(eq) !== sede ? sedeEquipo(eq) : null;
    if (!l.productoNombre) return null;
    const falta = cant[l.id] ?? pendienteLinea(l);
    return SEDES.find((x) => x !== sede && stockDisponible(x, l.productoNombre, l.unidad) + 1e-9 >= falta) ?? null;
  };
  const transferir = (l: OrdenDespacho["items"][number]) => {
    const de = otraSede(l);
    if (!de) return;
    const eq = equipoDeLinea(l);
    ejecutar(() => {
      if (eq) transferirEquipo(eq.codigo_chasis, sede, usuario, od.numero);
      else {
        const cantidad = r2(cant[l.id] ?? pendienteLinea(l));
        transferirStock(l.productoNombre, l.unidad, cantidad, de, sede);
        registrarMovimiento({ tipo: "TRANSFERENCIA", producto: l.productoNombre, cantidad, de_sede: de, a_sede: sede, od: od.numero, usuario });
      }
    }, `${eq ? `Equipo ${eq.codigo_chasis}` : l.descripcion}: transferido de ${de} a ${sede}`);
  };
  const [sede, setSede] = useState(() => {
    const p = od.items.find((l) => l.productoNombre || equipoDeLinea(l));
    if (!p) return SEDES[0];
    const eq = equipoDeLinea(p);
    if (eq && sedeEquipo(eq)) return sedeEquipo(eq); // la sede real del equipo, aunque no esté en la lista
    return [...SEDES].sort((a, b) => (dispLinea(p, b) ?? 0) - (dispLinea(p, a) ?? 0))[0];
  });
  const [cant, setCant] = useState<Record<string, number>>(() => Object.fromEntries(od.items.map((l) => [l.id, pendienteLinea(l)])));
  // Si recoge un encargado del cliente, ya se sabe quién recibe
  const [recibidoPor, setRecibidoPor] = useState(od.lugar === "ENTREGA_ENCARGADO" ? `${od.encargadoNombre ?? ""} DNI ${od.encargadoDni ?? ""}`.trim() : "");
  const [firma, setFirma] = useState<ArchivoAdjunto | undefined>();
  const [guia, setGuia] = useState(od.guiaNro ?? "");
  const [foto, setFoto] = useState<ArchivoAdjunto | undefined>();
  const fotoRef = useRef<HTMLInputElement>(null);
  // OD de Secocha: se atiende con OT + guía de remisión (traslado a Secocha)
  const secocha = od.origenSecocha;
  const sedesSec = useSedeSecocha();
  const traslados = useStore<Traslado[]>(KEYS.SUC_TRASLADOS, [], !!secocha && sedesSec.listo);
  const traslado = od.trasladoId ? traslados.find((t) => t.id === od.trasladoId) : undefined;
  const [transportista, setTransportista] = useState("");
  const [placa, setPlaca] = useState("");
  const [trasladando, setTrasladando] = useState(false);

  const conPendiente = od.items.some((l) => pendienteLinea(l) > 0);
  const faltantes = modo
    ? od.items.filter((l) => {
        const d = dispLinea(l, sede);
        return d !== null && (cant[l.id] ?? 0) > 0 && d + 1e-9 < (cant[l.id] ?? 0);
      })
    : [];

  const cargarFoto = (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) return toast("La foto debe ser una imagen (JPG, PNG o WEBP).", "error");
    if (file.size > MAX_ARCHIVO) return toast(`La foto pesa ${(file.size / 1048576).toFixed(1)} MB. Máximo 1.5 MB.`, "error");
    // url guarda la referencia: Storage ("sb:...") o base64 si Storage lo rechaza
    subirBaucher(file, "despacho")
      .then(({ ref }) => setFoto({ nombre: file.name, tipo: file.type, url: ref }))
      .catch((e) => toast((e as Error).message, "error"));
  };

  const cerrar = () => {
    if (!modo) return;
    const final = modo === "ENTREGADO" ? "PEDIDO_ENTREGADO" : "DEJADO_EN_AGENCIA";
    let parcial = false;
    const ok = ejecutar(() => {
      const r = cerrarDespacho(
        od.id,
        final,
        {
          mov: { responsable: usuario, sede, guiaRemision: modo === "AGENCIA" ? guia.trim() : "", observacion: obs.trim(), lineas: od.items.map((l) => ({ lineaId: l.id, cantidad: r2(cant[l.id] ?? 0) })) },
          observacion: obs,
          firmaCliente: modo === "ENTREGADO" ? firma : undefined,
          recibidoPor: modo === "ENTREGADO" ? recibidoPor : undefined,
          fotoGuia: modo === "AGENCIA" ? foto : undefined,
          guiaNro: modo === "AGENCIA" ? guia : undefined,
        },
        rol
      );
      parcial = r.estado === "PEDIDO_ALISTADO";
    }, modo === "ENTREGADO" ? `${codigoOD(od)}: pedido entregado` : `${codigoOD(od)}: dejado en agencia`);
    if (ok) {
      if (parcial) toast("Entrega parcial registrada: la orden sigue ALISTADA hasta completar.", "ok");
      setModo(null);
    }
  };

  const trasladar = async () => {
    if (!secocha) return;
    const lineas = od.items.map((l) => ({ lineaId: l.id, cantidad: r2(cant[l.id] ?? 0) }));
    const productos = od.items
      .filter((l) => (cant[l.id] ?? 0) > 0)
      .map((l) => ({ producto: l.productoNombre || l.descripcion, unidad: l.unidad, cantidad: r2(cant[l.id] ?? 0) }));
    setTrasladando(true);
    let t: Traslado | undefined;
    const ok = await ejecutarAsync(async () => {
      t = await crearTraslado({
        productos,
        motivoTraslado: "Traslado entre establecimientos de la misma empresa",
        transportista,
        placa,
        reqId: secocha.tipo === "REQ" ? secocha.id : undefined,
        derivacionId: secocha.tipo === "DERIVACION" ? secocha.id : undefined,
      });
      cerrarODSecocha(od.id, { responsable: usuario, sede, guiaRemision: t.guiaRemision, observacion: obs.trim(), lineas }, t, rol);
    }, `${codigoOD(od)}: OT y guía de remisión emitidas a ${secocha.sede}`);
    setTrasladando(false);
    if (ok && t) {
      pdfOrdenTraslado(t);
      setModo(null);
    }
  };

  return (
    <Modal open onClose={onClose} title={`${codigoOD(od)} · ${od.cliente}`} wide>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <Badge estado={e} />
          <span className="text-plomo-600">
            {fechaPE(od.fecha)} · Venta {origenOD(od)}
            {od.vendedor ? ` · Vendedor ${od.vendedor}` : ""}
            {od.atendidoPor ? ` · Atendido por ${od.atendidoPor}` : ""}
          </span>
          {secocha && <span className="text-xs font-semibold text-amber-400">SECOCHA · {secocha.numero}</span>}
          <span className="ml-auto flex flex-wrap gap-2">
            {traslado && (
              <>
                <Button size="sm" variant="ghost" onClick={() => pdfOrdenTraslado(traslado)}>
                  <FileText size={14} /> {traslado.codigo}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => pdfGuiaRemision(traslado)}>
                  <FileText size={14} /> Guía {traslado.guiaRemision}
                </Button>
              </>
            )}
            <Button size="sm" variant="secondary" onClick={() => pdfOrdenDespacho(od)}>
              <FileText size={14} /> PDF
            </Button>
            {(estadoOD(od) === "PEDIDO_ENTREGADO" || estadoOD(od) === "DEJADO_EN_AGENCIA") && (
              <Button size="sm" variant="secondary" onClick={() => pdfActaEntregaVenta(od)}>
                <FileText size={14} /> Acta de entrega
              </Button>
            )}
          </span>
        </div>

        <div className="overflow-x-auto rounded-xl border border-plomo-200">
          <table className="w-full text-sm">
            <thead className="bg-azul-900 text-[11px] font-semibold uppercase tracking-widest text-white">
              <tr>
                <th className="px-3 py-2 text-left">Código</th>
                <th className="px-3 py-2 text-left">Nombre repuesto / equipo</th>
                <th className="px-3 py-2 text-right">Cantidad</th>
                <th className="px-3 py-2 text-left">Ubicación</th>
                {modo && <th className="px-3 py-2 text-right">Stock en {sede}</th>}
                {modo && <th className="w-28 px-3 py-2 text-left">Entregar</th>}
              </tr>
            </thead>
            <tbody className="bg-surface [&>tr]:border-b [&>tr]:border-plomo-100">
              {od.items.map((l) => {
                const disp = dispLinea(l, sede);
                const falta = !!modo && disp !== null && (cant[l.id] ?? 0) > disp + 1e-9;
                return (
                  <tr key={l.id} className={cn(falta && "bg-red-50")}>
                    <td className="px-3 py-2 text-xs">{equipoDeLinea(l)?.id || l.codigo || "-"}</td>
                    <td className="px-3 py-2">
                      {l.descripcion}
                      {l.ancho > 0 && <span className="text-xs text-plomo-500"> · {l.ancho}×{l.alto} m × {l.cantidadPiezas}</span>}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {l.solicitado} {l.unidad}
                      {l.despachado > 0 && <p className="text-xs text-plomo-500">entregado {l.despachado}</p>}
                    </td>
                    <td className="px-3 py-2 text-plomo-600">
                      {ubicacionLinea(l)}
                      {equipoDeLinea(l) && <p className="text-[11px] text-plomo-500">Chasis {equipoDeLinea(l)!.codigo_chasis}</p>}
                    </td>
                    {modo && (
                      <td className={cn("px-3 py-2 text-right", falta ? "font-bold text-red-600" : "text-plomo-600")}>
                        {disp === null ? "-" : `${disp} ${l.unidad}`}
                        {falta && habilitado && otraSede(l) && (
                          <Button size="sm" variant="secondary" className="mt-1" onClick={() => transferir(l)}>
                            <ArrowRightLeft size={12} /> Transferir desde {otraSede(l)}
                          </Button>
                        )}
                      </td>
                    )}
                    {modo && (
                      <td className="px-3 py-2">
                        <Input
                          type="number"
                          min={0}
                          max={pendienteLinea(l)}
                          step="any"
                          value={cant[l.id] ?? 0}
                          onChange={(ev) => setCant({ ...cant, [l.id]: parseFloat(ev.target.value) || 0 })}
                          className={cn("text-right", falta && "border-red-400")}
                          aria-label={`Entregar ${l.descripcion}`}
                        />
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          <div className="rounded-xl border border-plomo-200 p-4 text-sm">
            <p className="mb-2 flex items-center gap-2 text-[12px] font-semibold uppercase tracking-wider text-plomo-500">
              <MapPin size={14} /> Lugar de entrega
            </p>
            <p className="font-semibold text-fg">{lugarTxt(od)}</p>
            {od.lugar === "ENVIO_AGENCIA" && (
              <ul className="mt-1 space-y-0.5 text-plomo-600">
                <li>Agencia: {od.agenciaNombre}</li>
                <li>N° guía: {od.guiaNro}</li>
                {od.costoEnvio ? <li>Costo envío: {soles(od.costoEnvio)}</li> : null}
                {od.direccionDestino && <li>Destino: {od.direccionDestino}</li>}
              </ul>
            )}
            {od.lugar === "ENTREGA_ENCARGADO" && (
              <ul className="mt-1 space-y-0.5 text-plomo-600">
                <li>Recoge: {od.encargadoNombre}</li>
                <li>DNI: {od.encargadoDni}</li>
                {od.encargadoTelefono && <li>Teléfono: {od.encargadoTelefono}</li>}
              </ul>
            )}
            {od.lugar !== "ENVIO_AGENCIA" && od.lugar !== "ENTREGA_ENCARGADO" && (od.clienteDireccionEntrega || od.direccionDestino) && (
              <p className="text-plomo-600">{od.clienteDireccionEntrega || od.direccionDestino}</p>
            )}
            {od.recibidoPor && <p className="mt-2 text-plomo-600">Recibió: {od.recibidoPor}</p>}
            {od.firmaCliente && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={od.firmaCliente.url} alt="Firma del cliente" className="mt-2 h-16 rounded border border-plomo-200 bg-surface" />
            )}
            {od.fotoGuia && (
              <button type="button" onClick={() => abrirArchivo(od.fotoGuia!.url)} className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-azul-700 underline">
                <Camera size={12} /> Foto de la guía
              </button>
            )}
            {!abierta && od.lugar === "ENVIO_AGENCIA" && (
              <span className="tip ml-3" data-tip={habilitado ? "Reemplazar la foto de la guía" : "Su usuario no puede editar despachos"}>
                <Button type="button" size="sm" variant="ghost" disabled={!habilitado} onClick={() => fotoNuevaRef.current?.click()}>
                  <Pencil size={13} /> {od.fotoGuia ? "Cambiar foto" : "Agregar foto"}
                </Button>
                <input ref={fotoNuevaRef} type="file" accept="image/*" className="hidden" onChange={(ev) => cambiarFoto(ev.target.files?.[0])} />
              </span>
            )}
          </div>
          <Field label="Observación de Almacén">
            <Textarea value={obs} onChange={(ev) => setObs(ev.target.value)} disabled={!habilitado} className="min-h-[110px]" />
          </Field>
        </div>

        {modo && (
          <div className="space-y-3 rounded-xl border-2 border-azul-900 p-4">
            <p className="text-[12px] font-semibold uppercase tracking-wider text-fg">
              {modo === "SECOCHA"
                ? `Traslado a ${secocha?.sede ?? "Secocha"}: salida de almacén, OT y guía de remisión`
                : modo === "ENTREGADO"
                  ? "Marcar entregado: salida de almacén y firma del cliente"
                  : "Dejado en agencia: salida de almacén y guía"}
            </p>
            <div className="grid gap-3 md:grid-cols-3">
              <Field label="Almacén (sede) de salida">
                <Select value={sede} onChange={(ev) => setSede(ev.target.value)} options={Array.from(new Set([...SEDES, sede])).map((x) => ({ value: x, label: x }))} />
              </Field>
              {modo === "SECOCHA" ? (
                <>
                  <Field label="Transportista">
                    <Input value={transportista} onChange={(ev) => setTransportista(ev.target.value)} placeholder="Nombre / empresa" />
                  </Field>
                  <Field label="Placa">
                    <Input value={placa} onChange={(ev) => setPlaca(ev.target.value.toUpperCase())} placeholder="ABC-123" />
                  </Field>
                </>
              ) : modo === "ENTREGADO" ? (
                <Field label="Recibido por (cliente) *" className="md:col-span-2">
                  <Input value={recibidoPor} onChange={(ev) => setRecibidoPor(ev.target.value)} placeholder="Nombre y DNI de quien recibe" />
                </Field>
              ) : (
                <>
                  <Field label="N° guía agencia">
                    <Input value={guia} onChange={(ev) => setGuia(ev.target.value.toUpperCase())} />
                  </Field>
                  <Field label="Foto de la guía (opcional)">
                    <div className="flex items-center gap-2">
                      <Button type="button" variant="secondary" size="sm" onClick={() => fotoRef.current?.click()}>
                        <Camera size={14} /> {foto ? "Cambiar" : "Adjuntar"}
                      </Button>
                      {foto && <ArchivoImg refArchivo={foto.url} alt="Foto de la guía" className="h-10 w-10 rounded object-cover" />}
                      <input ref={fotoRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(ev) => cargarFoto(ev.target.files?.[0])} />
                    </div>
                  </Field>
                </>
              )}
            </div>
            {modo === "ENTREGADO" && <FirmaPad onChange={setFirma} />}
            {faltantes.length > 0 && (
              <div role="alert" className="flex items-start gap-2 rounded-lg bg-vino-900 px-4 py-3 text-sm font-medium text-white">
                <AlertTriangle size={18} className="shrink-0" />
                Stock insuficiente en {sede}: {faltantes.map((l) => `${l.descripcion} (hay ${dispLinea(l, sede) ?? 0} ${l.unidad}${equipoDeLinea(l) ? ` · el equipo está en ${ubicacionLinea(l)}` : ""})`).join(", ")}. Cambie de sede o entregue
                menos (entrega parcial).
              </div>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setModo(null)}>
                Cancelar
              </Button>
              {modo === "SECOCHA" ? (
                <Button onClick={trasladar} disabled={faltantes.length > 0 || trasladando || !sedesSec.listo}>
                  <Truck size={16} /> {trasladando ? "Emitiendo…" : "Emitir OT y guía de remisión"}
                </Button>
              ) : (
                <Button onClick={cerrar} disabled={faltantes.length > 0}>
                  <CheckCircle2 size={16} /> Confirmar {modo === "ENTREGADO" ? "entrega" : "dejado en agencia"}
                </Button>
              )}
            </div>
          </div>
        )}

        {habilitado && !modo && (
          <div className="flex flex-wrap justify-end gap-2 border-t border-plomo-100 pt-4">
            <Button variant="secondary" onClick={() => ejecutar(() => guardarObservacionOD(od.id, obs, usuario, rol), "Observación guardada")}>
              <Save size={16} /> Guardar observación
            </Button>
            {e === "PENDIENTE" && (
              <Button variant="success" onClick={() => ejecutar(() => marcarAlistado(od.id, usuario, obs, rol), `${codigoOD(od)}: pedido alistado`)}>
                <PackageCheck size={16} /> Marcar pedido alistado
              </Button>
            )}
            {abierta && secocha && (
              <Button onClick={() => setModo("SECOCHA")}>
                <Truck size={16} /> Emitir OT y guía a {secocha.sede}
              </Button>
            )}
            {abierta && !secocha && (
              <>
                <Button onClick={() => setModo("ENTREGADO")}>
                  <CheckCircle2 size={16} /> Marcar entregado
                </Button>
                <Button variant="danger" onClick={() => setModo("AGENCIA")}>
                  <Building2 size={16} /> Marcar dejado en agencia
                </Button>
              </>
            )}
          </div>
        )}
        <Seguimiento od={od} grande />
        <div className="rounded-xl border border-plomo-200 p-4">
          <p className="mb-3 text-[12px] font-semibold uppercase tracking-wider text-plomo-500">Historial de la orden</p>
          <Timeline eventos={od.historial} />
        </div>
        {!habilitado && abierta && <p className="text-right text-xs text-plomo-500">Solo Almacén cambia el estado de la orden.</p>}
        {abierta && !conPendiente && <p className="text-right text-xs text-plomo-500">Todo el pedido ya salió de almacén.</p>}
      </div>
    </Modal>
  );
}


/** Pasos del despacho: Pendiente → Alistado → Entregado / En agencia. */
function Seguimiento({ od, grande }: { od: OrdenDespacho; grande?: boolean }) {
  const e = estadoOD(od);
  if (e === "ANULADO") return <Badge estado="ANULADO" />;
  const final: EstadoAlmacen = e === "DEJADO_EN_AGENCIA" ? "DEJADO_EN_AGENCIA" : "PEDIDO_ENTREGADO";
  const pasos: EstadoAlmacen[] = ["PENDIENTE", "PEDIDO_ALISTADO", final];
  const actual = pasos.indexOf(e);
  const fecha = (k: EstadoAlmacen) => {
    const acc = { PENDIENTE: /generada/i, PEDIDO_ALISTADO: /alistado|preparación/i, PEDIDO_ENTREGADO: /entregado|despachado total/i, DEJADO_EN_AGENCIA: /agencia/i, ANULADO: /anulad/i }[k];
    const ev = [...od.historial].reverse().find((h) => acc.test(h.accion));
    return ev ? new Date(ev.fecha).toLocaleString("es-PE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
  };
  return (
    <ol className={cn("flex items-start", grande ? "gap-0 rounded-xl border border-plomo-200 p-4" : "gap-0")} aria-label="Seguimiento del despacho">
      {pasos.map((k, i) => {
        const hecho = i <= actual;
        return (
          <li key={k} className={cn("flex flex-1 items-start", i < pasos.length - 1 && "min-w-[70px]")}>
            <div className="flex flex-col items-center text-center">
              <span
                className={cn(
                  "flex items-center justify-center rounded-full font-bold",
                  grande ? "h-8 w-8 text-sm" : "h-5 w-5 text-[10px]",
                  hecho ? (i === actual ? "bg-corp text-white" : "bg-azul-900 text-white") : "border-2 border-plomo-200 bg-surface text-plomo-500"
                )}
              >
                {hecho ? "✓" : i + 1}
              </span>
              <span className={cn("mt-1 whitespace-nowrap", grande ? "text-xs" : "text-[10px]", hecho ? "font-semibold text-fg" : "text-plomo-500")}>{ESTADOS_OD[k]}</span>
              {grande && hecho && <span className="text-[10px] text-plomo-500">{fecha(k)}</span>}
            </div>
            {i < pasos.length - 1 && <span className={cn("mt-2.5 h-0.5 flex-1", grande && "mt-4", i < actual ? "bg-azul-900" : "bg-plomo-200")} />}
          </li>
        );
      })}
    </ol>
  );
}
