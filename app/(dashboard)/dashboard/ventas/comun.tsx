"use client";

import { esPiezaPropia, normalizarNombre, useCatalogo } from "@/lib/productos";

import { Fragment, useEffect, useMemo, useState } from "react";
import { Plus, Search, Trash2, UserPlus } from "lucide-react";
import { Button, Field, Input, Select, cn } from "@/components/ui";
import { VerificarDni } from "@/components/VerificarDni";
import { MAX_DOCUMENTO, TIPOS_DOCUMENTO, avisoDniDuplicado, limpiarDocumento, nombreDesdeDni, type TipoDocumento } from "@/lib/dni";
import { EstadoRuc } from "@/components/EstadoRuc";
import { UNIDADES } from "@/lib/empresa";
import { KEYS, cargarCondicionesPago, enSucursal, r2, soles, useStore } from "@/lib/storage";
import { clasificacionesCliente, DETALLE_LUGAR, LARGO_DOC, LUGARES_ENTREGA, lugarConDireccion, calcularLinea, lineaVacia, totalesVenta, validarDocumento } from "@/lib/ventas";
import { normalizarEquipo, sedeEquipo, type EquipoTerminado } from "@/lib/equipos";
import type { ClasificacionCliente, Cliente, CondicionPago, DatosDespacho, LugarEntrega, LineaVenta, StockItem, TipoDocCliente } from "@/lib/types";
import { ProductoInput, UnidadProducto } from "@/components/productos/ProductoInput";
import { BotonFormatoEquipo, CamposFormatoEquipo } from "@/components/ventas/FormatoEquipo";
import { precioEquipo, precioGuardado, precioParaTipo, sinIgv, usePreciosVenta, type PrecioVenta } from "@/lib/preciosVenta";

/** Datos de Ventas sincronizados con Supabase (tiempo real). */
export function useVentas() {
  return {
    clientes: useStore<Cliente[]>(KEYS.CLIENTES, []),
    condiciones: useStore<CondicionPago[]>(KEYS.COND_PAGO, []),
    stock: useStore<StockItem[]>(KEYS.STOCK, []),
  };
}

/**
 * Lee condiciones_pago directo de Supabase (select * order by nombre) cada vez que cambia `clave`
 * (al entrar a Ventas y al abrir la nota de pedido) y devuelve el estado para mostrar avisos.
 */
export function useCargaCondiciones(clave: unknown = 0) {
  const [estado, setEstado] = useState<{ cargando: boolean; total: number; error?: string }>({ cargando: true, total: 0 });
  useEffect(() => {
    let vivo = true;
    setEstado((e) => ({ ...e, cargando: true }));
    cargarCondicionesPago()
      .then((r) => vivo && setEstado({ cargando: false, ...r }))
      .catch((e) => vivo && setEstado({ cargando: false, total: 0, error: e instanceof Error ? e.message : String(e) }));
    return () => {
      vivo = false;
    };
  }, [clave]);
  return estado;
}

/** Aviso bajo el select cuando no llegan condiciones (error real de Supabase o 0 filas por RLS). */
export function AvisoCondiciones({ carga, activas }: { carga: ReturnType<typeof useCargaCondiciones>; activas: number }) {
  if (carga.cargando || activas > 0) return null;
  const msg = carga.error
    ? carga.error
    : carga.total === 0
      ? "Supabase devolvió 0 condiciones para su usuario. Si la tabla tiene datos, falta la política de lectura (RLS): ejecute supabase/condiciones_pago.sql."
      : "Todas las condiciones están inactivas: active alguna en Ventas › Configuración.";
  return <span className="mt-1 block text-xs font-medium text-red-600">{msg}</span>;
}

// ---------------------------------------------------------------- Líneas
export function LineasEditor({
  items,
  onChange,
  stock,
  preciosConIgv = true,
  tipoPrecio,
}: {
  items: LineaVenta[];
  onChange: (l: LineaVenta[]) => void;
  stock: StockItem[];
  /** Tipo de precio del cliente (código de tipos_cliente). Sin tipo: precio general. */
  tipoPrecio?: string;
  /** Precios con IGV incluido (por defecto). false: documento anterior con precios sin IGV. */
  preciosConIgv?: boolean;
}) {
  // Productos del CATÁLOGO MAESTRO en vivo (Williams 2026-11-25): uno por producto, con su unidad del catálogo y
  // el stock sumado de todos los almacenes (aunque en stock haya quedado con otra unidad). Antes salía del stock
  // agrupado por nombre + unidad: repetía productos (UND / PZA) y no mostraba los productos nuevos sin stock.
  const { productos: catalogo } = useCatalogo();
  const productos = useMemo(() => {
    const enStock = new Map<string, number>();
    stock.forEach((s) => {
      const k = normalizarNombre(s.nombre);
      enStock.set(k, r2((enStock.get(k) ?? 0) + s.cantidad));
    });
    return catalogo
      .filter((p) => p.activo && !esPiezaPropia(p.categoria)) // piezas fabricadas propias: no se venden
      .map((p) => ({ nombre: p.nombre_normalizado, unidad: (p.unidad || "UND").trim().toUpperCase(), cantidad: enStock.get(p.nombre_normalizado) ?? 0 }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre));
  }, [stock, catalogo]);

  // Equipos terminados DISPONIBLES (se venden por código de chasis)
  const equipos = useStore<EquipoTerminado[]>(KEYS.EQUIPOS, []).map(normalizarEquipo).filter((e) => e.estado === "DISPONIBLE" && e.codigo_chasis);

  // Base de precios de venta (Ventas › Precios de venta): se propone al elegir el producto o equipo
  const estadoPrecios = usePreciosVenta();
  const { precios } = estadoPrecios;
  const precioDe = (pv: PrecioVenta | undefined): number => {
    if (!pv) return 0;
    const conIgvTipo = precioParaTipo(estadoPrecios, pv, tipoPrecio);
    return preciosConIgv ? conIgvTipo : sinIgv(conIgvTipo);
  };
  const precioDeLinea = (l: LineaVenta): PrecioVenta | undefined => {
    const eq = equipos.find((e) => e.codigo_chasis === l.productoNombre.trim().toUpperCase());
    return eq ? precioEquipo(precios, eq.tipo_equipo, eq.modelo) : l.productoNombre.trim() ? precioGuardado(precios, "PRODUCTO", l.productoNombre) : undefined;
  };

  const set = (id: string, cambios: Partial<LineaVenta>) => onChange(items.map((l) => (l.id === id ? calcularLinea({ ...l, ...cambios }) : l)));
  const elegirProducto = (id: string, nombre: string) => {
    const actual = items.find((l) => l.id === id);
    // El precio guardado solo se pone si la línea aún no tiene precio (no pisa lo que ya se escribió)
    const conPrecio = (pv: PrecioVenta | undefined): Partial<LineaVenta> => (pv && !(Number(actual?.precio) > 0) ? { precio: precioDe(pv) } : {});
    const eq = equipos.find((e) => e.codigo_chasis === nombre.trim().toUpperCase());
    if (eq)
      return set(id, {
        productoNombre: eq.codigo_chasis,
        unidad: "UND",
        cantidad: 1,
        descripcion: `${eq.tipo_equipo} ${eq.modelo} · chasis ${eq.codigo_chasis} · motor ${eq.marca_motor} ${eq.serie_motor}`,
        ...conPrecio(precioEquipo(precios, eq.tipo_equipo, eq.modelo)),
      });
    const p = productos.find((x) => x.nombre === normalizarNombre(nombre));
    const pv = nombre.trim() ? precioGuardado(precios, "PRODUCTO", nombre) : undefined;
    set(id, p ? { productoNombre: p.nombre, unidad: p.unidad, descripcion: actual?.descripcion || p.nombre, ...conPrecio(pv) } : { productoNombre: nombre, ...conPrecio(pv) });
  };

  return (
    <div className="space-y-2">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[1000px] text-sm">
          <thead className="bg-azul-900 text-[11px] font-semibold uppercase tracking-widest text-white">
            <tr>
              <th className="w-8 px-2 py-2 text-left">#</th>
              <th className="w-48 px-2 py-2 text-left">Producto (Almacén)</th>
              <th className="px-2 py-2 text-left">Descripción *</th>
              <th className="w-20 px-2 py-2 text-left">Und.</th>
              <th className="w-20 px-2 py-2 text-left">Ancho m</th>
              <th className="w-20 px-2 py-2 text-left">Alto m</th>
              <th className="w-20 px-2 py-2 text-left">Cant. *</th>
              <th className="w-16 px-2 py-2 text-right">m²</th>
              <th className="w-28 px-2 py-2 text-left">{preciosConIgv ? "Precio inc. IGV *" : "Precio sin IGV *"}</th>
              <th className="w-28 px-2 py-2 text-right">Total</th>
              <th className="w-8" />
            </tr>
          </thead>
          <tbody className="divide-y divide-plomo-100">
            {items.map((l, k) => (
              <Fragment key={l.id}>
              <tr>
                <td className="px-2 py-1.5 text-slate-400">{k + 1}</td>
                <td className="px-2 py-1.5">
                  <ProductoInput
                    value={l.productoNombre}
                    placeholder="Buscar… (vacío = servicio)"
                    modulo="Ventas"
                    listId="productos-almacen"
                    libre={(t) => equipos.some((e) => e.codigo_chasis === t.trim().toUpperCase())}
                    onChange={(nombre) => elegirProducto(l.id, nombre)}
                  />
                  {(() => {
                    // Mismo formato que los repuestos de Servicio técnico: disponible y costo bajo el producto
                    const p = productos.find((x) => x.nombre === normalizarNombre(l.productoNombre));
                    if (!p) return null;
                    const costo = stock.find((x) => normalizarNombre(x.nombre) === p.nombre)?.costoUnit ?? 0;
                    const excede = Number(l.cantidad) > p.cantidad + 1e-9;
                    return (
                      <p className={`mt-0.5 text-[11px] ${excede ? "font-semibold text-red-600" : "text-plomo-500"}`}>
                        Disponible: {p.cantidad} {p.unidad}
                        {costo > 0 ? ` · costo ${soles(costo)}` : ""}
                        {excede ? " · la cantidad supera el stock" : ""}
                      </p>
                    );
                  })()}
                </td>
                <td className="px-2 py-1.5">
                  <Input value={l.descripcion} onChange={(e) => set(l.id, { descripcion: e.target.value })} placeholder="Vidrio templado incoloro 8mm / Instalación" />
                  <BotonFormatoEquipo equipo={l.equipo} onChange={(equipo) => set(l.id, { equipo })} />
                </td>
                <td className="px-2 py-1.5">
                  <UnidadProducto nombre={l.productoNombre} value={l.unidad} onChange={(unidad) => set(l.id, { unidad })} modulo="Ventas" />
                </td>
                {(["ancho", "alto", "cantidad"] as const).map((c) => (
                  <td key={c} className="px-2 py-1.5">
                    <Input type="number" min={0} step="any" value={l[c] || ""} onChange={(e) => set(l.id, { [c]: parseFloat(e.target.value) || 0 })} className="text-right" aria-label={c} />
                  </td>
                ))}
                <td className="px-2 py-1.5 text-right text-plomo-600">{l.m2 > 0 ? l.m2.toFixed(2) : "-"}</td>
                <td className="px-2 py-1.5">
                  <Input type="number" min={0} step="0.01" value={l.precio || ""} onChange={(e) => set(l.id, { precio: parseFloat(e.target.value) || 0 })} className="text-right" title={l.m2 > 0 ? "Precio por m²" : "Precio por unidad"} aria-label="precio" />
                  {(() => {
                    const pv = precioDeLinea(l);
                    const lista = precioDe(pv);
                    if (!pv || !(lista > 0) || Math.abs(lista - l.precio) < 0.005) return null;
                    return (
                      <button type="button" onClick={() => set(l.id, { precio: lista })} className="mt-0.5 block w-full text-right text-[10px] font-semibold text-blue-700 hover:underline" title="Usar el precio guardado en Precios de venta">
                        Precio lista {soles(lista)}
                      </button>
                    );
                  })()}
                </td>
                <td className="px-2 py-1.5 text-right font-medium">{soles(l.total)}</td>
                <td className="px-2 py-1.5">
                  <button onClick={() => onChange(items.length > 1 ? items.filter((x) => x.id !== l.id) : [lineaVacia()])} className="rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600" aria-label="Quitar línea">
                    <Trash2 size={15} />
                  </button>
                </td>
              </tr>
                {l.equipo && (
                  <tr className="bg-blue-50/20">
                    <td />
                    <td colSpan={10} className="px-2 pb-3">
                      <CamposFormatoEquipo equipo={l.equipo} onChange={(equipo) => set(l.id, { equipo })} />
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
        <datalist id="productos-almacen">
          {productos.map((p) => (
            <option key={p.nombre} value={p.nombre}>{`${p.unidad} · stock ${p.cantidad}`}</option>
          ))}
          {equipos.map((e) => (
            <option key={e.id} value={e.codigo_chasis}>{`Equipo ${e.tipo_equipo} ${e.modelo} · ${sedeEquipo(e)} · DISPONIBLE`}</option>
          ))}
        </datalist>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button size="sm" variant="secondary" onClick={() => onChange([...items, lineaVacia()])}>
          <Plus size={14} /> Agregar línea
        </Button>
        <p className="text-xs text-plomo-500">
          Con medidas: m² = ancho × alto × cantidad y precio por m². Sin medidas (ej. instalación): precio por unidad.{" "}
          {preciosConIgv ? "Escriba el precio CON IGV incluido: el sistema desglosa base imponible e IGV." : "Documento anterior: precios sin IGV."}
        </p>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Totales
export function TotalesVenta({ items, conIgv, descuento, preciosConIgv = true }: { items: LineaVenta[]; conIgv: boolean; descuento: number; preciosConIgv?: boolean }) {
  const t = totalesVenta(items, conIgv, descuento, preciosConIgv);
  return (
    <dl className="ml-auto w-72 space-y-1 text-sm">
      <div className="flex justify-between text-plomo-600">
        <dt>{preciosConIgv && conIgv ? "Suma (inc. IGV)" : "Subtotal"}</dt>
        <dd>{soles(t.bruto)}</dd>
      </div>
      {t.descuento > 0 && (
        <div className="flex justify-between text-red-600">
          <dt>Descuento</dt>
          <dd>- {soles(t.descuento)}</dd>
        </div>
      )}
      <div className="flex justify-between text-plomo-600">
        <dt>{conIgv ? "Base imponible" : "Base (sin IGV)"}</dt>
        <dd>{soles(t.base)}</dd>
      </div>
      <div className="flex justify-between text-plomo-600">
        <dt>IGV 18%</dt>
        <dd>{soles(t.igv)}</dd>
      </div>
      <div className="flex justify-between rounded-lg bg-azul-900 px-3 py-2 font-bold text-white">
        <dt>TOTAL</dt>
        <dd className="text-white">{soles(t.total)}</dd>
      </div>
    </dl>
  );
}

// ---------------------------------------------------------------- Cliente
/** Buscador de cliente por RUC/DNI o nombre + botón de registro rápido. */
export function SelectorCliente({
  clientes,
  value,
  onChange,
  onNuevo,
  soloRuc,
}: {
  clientes: Cliente[];
  value: string;
  onChange: (id: string) => void;
  onNuevo?: () => void;
  soloRuc?: boolean;
}) {
  const [q, setQ] = useState("");
  const lista = clientes
    .filter((c) => c.estado === "ACTIVO" && (!soloRuc || c.tipoDoc === "RUC"))
    .filter((c) => !q || `${c.numDoc} ${c.razonSocial}`.toLowerCase().includes(q.toLowerCase()))
    .slice(0, 50);
  const sel = clientes.find((c) => c.id === value);
  return (
    <div className="space-y-1.5">
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar RUC / DNI / nombre…" className="pl-8" />
        </div>
        {onNuevo && (
          <Button type="button" variant="secondary" onClick={onNuevo} title="Registro rápido de cliente">
            <UserPlus size={16} />
          </Button>
        )}
      </div>
      <Select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={lista.length ? "Seleccione cliente…" : soloRuc ? "Sin clientes con RUC" : "Sin coincidencias"}
        options={[...(sel && !lista.includes(sel) ? [sel] : []), ...lista].map((c) => ({ value: c.id, label: `${c.tipoDoc} ${c.numDoc} · ${c.razonSocial}` }))}
      />
      {sel?.tipoDoc === "RUC" && <EstadoRuc ruc={sel.numDoc} />}
    </div>
  );
}

/** Número de documento al escribir: CODIGO admite letras, números y guion; el resto sigue las reglas de cada tipo. */
const limpiarNumDoc = (tipo: TipoDocCliente, v: string): string =>
  tipo === "CODIGO" ? v.toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 20) : limpiarDocumento(tipo as TipoDocumento, v);

/** Formulario de cliente (completo o rápido). */
export function FormCliente({
  form,
  onChange,
  condiciones,
  rapido,
}: {
  form: Cliente;
  onChange: (c: Cliente) => void;
  condiciones: CondicionPago[];
  rapido?: boolean;
}) {
  const set = <K extends keyof Cliente>(k: K, v: Cliente[K]) => onChange({ ...form, [k]: v });
  const errDoc = form.numDoc ? validarDocumento(form.tipoDoc, form.numDoc.trim().toUpperCase()) : null;
  const todos = useStore<Cliente[]>(KEYS.CLIENTES, []);
  const dupDni = form.tipoDoc === "DNI" ? avisoDniDuplicado(form.numDoc, todos.filter((c) => c.id !== form.id), (c) => c.numDoc, (c) => c.razonSocial) : null;
  // Al cambiar nombres o apellidos a mano se rearma el nombre completo
  const setPersona = (cambio: Partial<Pick<Cliente, "nombres" | "apellidoPaterno" | "apellidoMaterno">>) => {
    const x = { ...form, ...cambio };
    onChange({ ...x, razonSocial: [x.nombres, x.apellidoPaterno, x.apellidoMaterno].map((t) => (t ?? "").trim()).filter(Boolean).join(" ").toUpperCase() });
  };
  const clasificaciones = clasificacionesCliente(useStore<ClasificacionCliente[]>(KEYS.CLASIF_CLIENTES, []));
  const enSecocha = enSucursal();
  const opcionesTipoDoc: { value: string; label: string }[] = [
    ...TIPOS_DOCUMENTO,
    ...(enSecocha || form.tipoDoc === "CODIGO" ? [{ value: "CODIGO", label: "Sin RUC: código interno" }] : []),
  ];
  // Un cliente con una clasificación que ya no está en la lista la conserva hasta que se cambie
  const opcionesClasif = form.clasificacion && !clasificaciones.includes(form.clasificacion) ? [...clasificaciones, form.clasificacion] : clasificaciones;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Tipo documento *">
        <Select
          value={form.tipoDoc}
          onChange={(e) => {
            const tipoDoc = e.target.value as TipoDocCliente;
            // Secocha: un cliente con código (sin RUC) que pasa a RUC conserva su nombre comercial para cotización y NP
            const nombreComercial = form.tipoDoc === "CODIGO" && tipoDoc === "RUC" ? form.nombreComercial || form.razonSocial : form.nombreComercial;
            onChange({ ...form, tipoDoc, numDoc: limpiarNumDoc(tipoDoc, form.numDoc), nombreComercial, dniVerificadoAt: undefined });
          }}
          options={opcionesTipoDoc}
        />
      </Field>
      <Field
        label="Número *"
        hint={dupDni ?? errDoc ?? (form.tipoDoc === "RUC" ? "11 dígitos · se valida en SUNAT (obligatorio) y completa razón social y dirección" : form.tipoDoc === "DNI" ? "8 dígitos · pulse Verificar para traer nombres y apellidos de RENIEC" : form.tipoDoc === "CODIGO" ? "Código que usted designa; sale como N° en cotización y nota de pedido. Para comprobante, edítelo con RUC." : LARGO_DOC[form.tipoDoc])}
      >
        <Input
          value={form.numDoc}
          inputMode={form.tipoDoc === "RUC" || form.tipoDoc === "DNI" ? "numeric" : "text"}
          maxLength={form.tipoDoc === "CODIGO" ? 20 : MAX_DOCUMENTO[form.tipoDoc]}
          onChange={(e) => onChange({ ...form, numDoc: limpiarNumDoc(form.tipoDoc, e.target.value), dniVerificadoAt: undefined })}
          className={cn(form.numDoc && (errDoc || dupDni ? "border-red-400" : "border-emerald-400"))}
        />
        {form.tipoDoc === "RUC" && (
          <EstadoRuc
            ruc={form.numDoc}
            onValidado={(r) =>
              onChange({ ...form, razonSocial: r.razon_social, direccionFiscal: r.direccion || form.direccionFiscal })
            }
          />
        )}
        {form.tipoDoc === "DNI" && (
          <VerificarDni
            dni={form.numDoc}
            verificadoAt={form.dniVerificadoAt}
            onVerificado={(r) =>
              onChange({
                ...form,
                nombres: r.nombres,
                apellidoPaterno: r.apellidoPaterno,
                apellidoMaterno: r.apellidoMaterno,
                razonSocial: nombreDesdeDni(r),
                dniVerificadoAt: r.verificadoAt,
              })
            }
          />
        )}
      </Field>
      {form.tipoDoc === "CODIGO" && (
        <Field label="Nombre comercial *" hint="Sale en cotización y nota de pedido">
          <Input value={form.razonSocial} onChange={(e) => set("razonSocial", e.target.value.toUpperCase())} />
        </Field>
      )}
      {form.tipoDoc === "RUC" && enSecocha && (
        <Field label="Nombre comercial" hint="Opcional. Si lo llena, sale en cotización y nota de pedido en vez de la razón social">
          <Input value={form.nombreComercial ?? ""} onChange={(e) => set("nombreComercial", e.target.value.toUpperCase())} />
        </Field>
      )}
      {form.tipoDoc !== "RUC" && form.tipoDoc !== "CODIGO" && (
        <>
          <Field label="Nombres">
            <Input value={form.nombres ?? ""} onChange={(e) => setPersona({ nombres: e.target.value })} />
          </Field>
          <Field label="Apellido paterno">
            <Input value={form.apellidoPaterno ?? ""} onChange={(e) => setPersona({ apellidoPaterno: e.target.value })} />
          </Field>
          <Field label="Apellido materno">
            <Input value={form.apellidoMaterno ?? ""} onChange={(e) => setPersona({ apellidoMaterno: e.target.value })} />
          </Field>
        </>
      )}
      <Field label={form.tipoDoc === "RUC" ? "Razón social *" : "Nombre completo *"} className={form.tipoDoc === "RUC" ? "sm:col-span-2" : undefined}>
        <Input value={form.razonSocial} onChange={(e) => set("razonSocial", e.target.value)} />
      </Field>
      <Field label="Dirección fiscal" className="sm:col-span-2">
        <Input value={form.direccionFiscal} onChange={(e) => set("direccionFiscal", e.target.value)} />
      </Field>
      <Field label="Labor minera" hint="Mina, unidad o labor donde opera el cliente">
        <Input value={form.laborMinera ?? ""} onChange={(e) => set("laborMinera", e.target.value)} />
      </Field>
      <Field label="Clasificación">
        <Select value={form.clasificacion ?? ""} onChange={(e) => set("clasificacion", e.target.value)} placeholder="(sin clasificar)" options={opcionesClasif.map((c) => ({ value: c, label: c }))} />
      </Field>
      <Field label="Tipo de precio" hint="Qué precio de venta se le propone en notas de pedido y comprobantes">
        <TipoPrecioSelect value={form.tipoPrecio ?? ""} onChange={(v) => set("tipoPrecio", v)} />
      </Field>
      <Field label="Número de contacto">
        <Input value={form.telefono} onChange={(e) => set("telefono", e.target.value)} inputMode="tel" />
      </Field>
      <Field label="Email">
        <Input type="email" value={form.email} onChange={(e) => set("email", e.target.value)} />
      </Field>
      {!rapido && (
        <>
          <Field label="Contacto">
            <Input value={form.contacto} onChange={(e) => set("contacto", e.target.value)} />
          </Field>
          <Field label="Condición de pago por defecto">
            <Select
              value={form.condPagoId}
              onChange={(e) => set("condPagoId", e.target.value)}
              placeholder="(ninguna)"
              options={condiciones.filter((c) => c.activo).map((c) => ({ value: c.id, label: c.nombre }))}
            />
          </Field>
          <Field label="Línea de crédito S/" hint="0 = sin límite">
            <Input type="number" min={0} step="0.01" value={form.lineaCredito || ""} onChange={(e) => set("lineaCredito", parseFloat(e.target.value) || 0)} />
          </Field>
          <Field label="Estado">
            <Select value={form.estado} onChange={(e) => set("estado", e.target.value as Cliente["estado"])} options={[{ value: "ACTIVO", label: "Activo" }, { value: "INACTIVO", label: "Inactivo" }]} />
          </Field>
          <Field label="Direcciones de obra / entrega (una por línea)" className="sm:col-span-2">
            <textarea
              value={form.direccionesEntrega.join("\n")}
              onChange={(e) => set("direccionesEntrega", e.target.value.split("\n"))}
              rows={3}
              className="w-full rounded-lg border border-plomo-200 px-3 py-2 text-sm outline-none focus:border-azul-900 focus:ring-2 focus:ring-plomo-200"
            />
          </Field>
        </>
      )}
    </div>
  );
}

/** Dónde entra el cobro: las cajas de Arequipa (Caja General = BCP; BCP cuenta principal AQP). */
export const CUENTAS_COBRO = ["Caja General · BCP Soles", "Caja General · BCP Dólares", "BCP · Cuenta principal AQP", "Caja Chica (efectivo)", "Fondo de Reserva (efectivo)"];
/** Interbank = BANCO (cuenta 1041); Caja Chica y Fondo de Reserva = CAJA (1011). */
export const medioCobro = (cuenta: string): "CAJA" | "BANCO" => (/interbank|bcp|bbva|yape/i.test(cuenta) ? "BANCO" : "CAJA");

/**
 * Datos de despacho (obligatorios): 6 lugares de entrega en grilla 3×2 y los datos de cada uno
 * (agencia y guía · dirección del cliente · encargado que recoge).
 */
export function DatosDespachoForm({ value, onChange, direccionCliente }: { value: DatosDespacho; onChange: (d: DatosDespacho) => void; direccionCliente?: string }) {
  const set = <K extends keyof DatosDespacho>(k: K, v: DatosDespacho[K]) => onChange({ ...value, [k]: v });
  const elegir = (k: LugarEntrega) =>
    onChange({ ...value, lugar: k, clienteDireccion: lugarConDireccion(k) && !value.clienteDireccion?.trim() ? direccionCliente ?? "" : value.clienteDireccion });
  const falta = (v?: string) => cn(!v?.trim() && "border-red-300");
  return (
    <fieldset className="rounded-xl border border-plomo-200 p-4">
      <legend className="px-1 text-[12px] font-semibold uppercase tracking-wider text-plomo-500">Datos de despacho * (obligatorio)</legend>
      <div role="radiogroup" aria-label="Lugar de entrega" className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {(Object.keys(LUGARES_ENTREGA) as LugarEntrega[]).map((k) => (
          <label
            key={k}
            className={cn(
              "flex cursor-pointer items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-sm transition",
              value.lugar === k ? "border-azul-900 bg-azul-900 text-white" : "border-plomo-200 bg-surface text-fg hover:bg-plomo-50"
            )}
          >
            <input type="radio" name="lugar-entrega" value={k} checked={value.lugar === k} onChange={() => elegir(k)} className="mt-0.5 accent-corp" />
            <span>
              <span className="block font-semibold">{LUGARES_ENTREGA[k]}</span>
              {DETALLE_LUGAR[k] && <span className={cn("block text-xs", value.lugar === k ? "text-white/70" : "text-plomo-500")}>{DETALLE_LUGAR[k]}</span>}
            </span>
          </label>
        ))}
      </div>
      {value.lugar === "ENVIO_AGENCIA" && (
        <div className="mt-3 grid gap-3 md:grid-cols-4">
          <Field label="Nombre agencia *">
            <Input value={value.agenciaNombre} onChange={(e) => set("agenciaNombre", e.target.value)} placeholder="Ej: Shalom, Marvisur" className={falta(value.agenciaNombre)} />
          </Field>
          <Field label="N° guía *">
            <Input value={value.guiaNro} onChange={(e) => set("guiaNro", e.target.value.toUpperCase())} placeholder="Ej: 0045-123456" className={falta(value.guiaNro)} />
          </Field>
          <Field label="Costo envío S/">
            <Input type="number" min={0} step="0.01" value={value.costoEnvio || ""} onChange={(e) => set("costoEnvio", parseFloat(e.target.value) || 0)} />
          </Field>
          <Field label="Dirección destino">
            <Input value={value.direccionDestino} onChange={(e) => set("direccionDestino", e.target.value)} placeholder="Agencia / ciudad destino" />
          </Field>
        </div>
      )}
      {lugarConDireccion(value.lugar) && (
        <div className="mt-3">
          <Field label="Dirección del cliente *" hint={direccionCliente ? "Tomada de la ficha del cliente; puede corregirla." : undefined}>
            <Input value={value.clienteDireccion ?? ""} onChange={(e) => set("clienteDireccion", e.target.value)} placeholder="Av. / calle, número, distrito" className={falta(value.clienteDireccion)} />
          </Field>
        </div>
      )}
      {value.lugar === "ENTREGA_ENCARGADO" && (
        <div className="mt-3 grid gap-3 md:grid-cols-3">
          <Field label="Nombre completo de quien recoge *">
            <Input value={value.encargadoNombre ?? ""} onChange={(e) => set("encargadoNombre", e.target.value)} className={falta(value.encargadoNombre)} />
          </Field>
          <Field label="DNI de quien recoge *">
            <Input
              value={value.encargadoDni ?? ""}
              inputMode="numeric"
              maxLength={8}
              onChange={(e) => set("encargadoDni", e.target.value.replace(/\D/g, ""))}
              className={cn((value.encargadoDni ?? "").length !== 8 && "border-red-300")}
            />
          </Field>
          <Field label="Teléfono de quien recoge">
            <Input value={value.encargadoTelefono ?? ""} inputMode="tel" onChange={(e) => set("encargadoTelefono", e.target.value)} />
          </Field>
        </div>
      )}
      {!value.lugar && <p className="mt-2 text-xs text-plomo-500">Obligatorio: genera la Orden de Despacho para Almacén.</p>}
    </fieldset>
  );
}

/** Tipo de precio del cliente (Distribuidor, Minera corporativa, Cliente final…). Nombres editables en Precios de venta. */
export function TipoPrecioSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { tipos } = usePreciosVenta();
  const opciones = tipos.filter((t) => t.activo || t.codigo === value);
  return <Select value={value} onChange={(e) => onChange(e.target.value)} placeholder="(precio general)" options={opciones.map((t) => ({ value: t.codigo, label: t.nombre }))} />;
}
