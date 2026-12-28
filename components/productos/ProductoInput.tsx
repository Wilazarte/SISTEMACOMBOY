"use client";

import { useEffect, useMemo, useState } from "react";
import { PackagePlus } from "lucide-react";
import { Button, Field, Input, Modal, Select, Textarea, cn, ejecutarAsync, toast } from "@/components/ui";
import { UNIDADES } from "@/lib/empresa";
import { RUTA_SUCURSAL, getSesion, puedeVer } from "@/lib/auth";
import { KEYS, r2, useStore } from "@/lib/storage";
import { buscarProducto, crearProducto, equivalentesDe, normalizarNombre, solicitarProducto, sugerencias, sugerirCategoriaVigente, useCatalogo, type ProductoMaestro } from "@/lib/productos";
import { puedeCrearProductos } from "@/lib/productos-modelos";
import { SelectCategoria } from "@/components/productos/Categorias";
import { CamposAltaSede, altaConFicha, sedeDeFicha, useAltaSede } from "@/components/productos/AltaSede";
import type { StockItem } from "@/lib/types";
import type { StockLocal } from "@/lib/sucursal-modelos";

/** Lista única del catálogo (una por página, en el layout): la usan todos los ProductoInput. */
export const ID_LISTA_CATALOGO = "catalogo-maestro";

/**
 * <datalist> del catálogo maestro con el stock por almacén:
 * "TEMPLE BLANCO PATO 25KG - PROD-0001 - CPP - UND (Stock almacenes: 7 · Sucursal: 2)".
 */
export function DatalistCatalogo() {
  const { productos } = useCatalogo();
  const s = getSesion();
  const veAlmacen = !!s && (puedeVer(s, "/dashboard/almacen") || puedeVer(s, "/dashboard/compras") || puedeVer(s, "/dashboard/ventas"));
  const veSuc = !!s && puedeVer(s, RUTA_SUCURSAL);
  const stock = useStore<StockItem[]>(KEYS.STOCK, [], veAlmacen);
  const stockSuc = useStore<StockLocal[]>(KEYS.SUC_STOCK, [], veSuc);
  const totales = useMemo(() => {
    const alm = new Map<string, number>();
    const suc = new Map<string, number>();
    stock.forEach((x) => alm.set(normalizarNombre(x.nombre), r2((alm.get(normalizarNombre(x.nombre)) ?? 0) + x.cantidad)));
    stockSuc.forEach((x) => suc.set(normalizarNombre(x.producto), r2((suc.get(normalizarNombre(x.producto)) ?? 0) + x.stock)));
    return { alm, suc };
  }, [stock, stockSuc]);
  return (
    <datalist id={ID_LISTA_CATALOGO}>
      {productos
        .filter((p) => p.activo)
        .map((p) => {
          const st = [veAlmacen && `Stock almacenes: ${totales.alm.get(p.nombre_normalizado) ?? 0}`, veSuc && `Sucursal: ${totales.suc.get(p.nombre_normalizado) ?? 0}`].filter(Boolean).join(" · ");
          return <option key={p.id} value={p.nombre_normalizado}>{`${p.sku}${p.categoria ? ` - ${p.categoria}` : ""}${p.marca ? ` - ${p.marca}` : ""} - ${p.unidad}${st ? ` (${st})` : ""}`}</option>;
        })}
    </datalist>
  );
}

/**
 * Campo de producto de todos los formularios (Tesorería, Almacén, Ventas, Sucursal):
 * busca en el catálogo maestro y solo acepta productos de ahí. Un nombre que no existe
 * muestra "¿Quisiste decir…?" y "Solicitar nuevo producto" (lo aprueba el administrador).
 */
export function ProductoInput({
  value,
  onChange,
  placeholder = "Buscar en el catálogo…",
  libre,
  modulo,
  className,
  ariaLabel,
  listId = ID_LISTA_CATALOGO,
}: {
  value: string;
  /** Nombre oficial (si se eligió del catálogo) o el texto que se va escribiendo. */
  onChange: (nombre: string, producto?: ProductoMaestro) => void;
  placeholder?: string;
  /** Textos válidos fuera del catálogo (p. ej. chasis de un equipo en Ventas). */
  libre?: (texto: string) => boolean;
  modulo?: string;
  className?: string;
  ariaLabel?: string;
  /** Otra lista de sugerencias (Ventas: stock del almacén + equipos por chasis). */
  listId?: string;
}) {
  const { disponible } = useCatalogo();
  const [solicitar, setSolicitar] = useState(false);
  const texto = value ?? "";
  const p = texto.trim() ? buscarProducto(texto) : undefined;
  const invalido = disponible && !!texto.trim() && !p && !libre?.(texto);
  const sug = invalido ? sugerencias(texto, 2) : [];
  /** Misma función con otro nombre: no se puede crear (Williams 2026-12-28). */
  const igual = invalido ? equivalentesDe({ nombre: texto })[0] : undefined;

  /** Al escribir: si ya es el nombre oficial (elegido de la lista) se fija con su producto. */
  const escribir = (t: string) => {
    const m = buscarProducto(t);
    onChange(t, m && m.nombre_normalizado === t ? m : undefined);
  };
  /** Al salir del campo: un alias o el nombre con otras mayúsculas / espacios pasa al nombre oficial. */
  const fijar = (t: string) => {
    const m = t.trim() ? buscarProducto(t) : undefined;
    if (m) onChange(m.nombre_normalizado, m);
  };

  return (
    <div className={className}>
      <Input
        list={listId}
        value={texto}
        onChange={(e) => escribir(e.target.value)}
        onBlur={(e) => fijar(e.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel ?? "Producto"}
        aria-invalid={invalido || undefined}
        className={cn(invalido && "border-red-500 focus:border-red-500")}
        autoComplete="off"
      />
      {p && <p className="mt-0.5 text-[11px] text-plomo-500">{`${p.sku} · ${p.unidad}${p.marca ? ` · ${p.marca}` : ""}${p.categoria ? ` · ${p.categoria}` : ""}`}</p>}
      {invalido && (
        <div className="mt-0.5 space-y-0.5 text-[11px]">
          <p className="text-rojo">No está en el catálogo maestro.</p>
          {igual && (
            <p className="text-amber-400">
              Ya existe {igual.producto.nombre_normalizado} ({igual.producto.sku}) con la misma función. Elíjalo de la lista; no se crea con otro nombre.
            </p>
          )}
          {sug.map((s) => (
            <button key={s.p.id} type="button" onClick={() => onChange(s.p.nombre_normalizado, s.p)} className="block text-left text-blue-400 hover:underline">
              ¿Quisiste decir {s.p.nombre_normalizado} ({s.p.sku})?
            </button>
          ))}
          {!igual && (
            <button type="button" onClick={() => setSolicitar(true)} className="flex items-center gap-1 text-amber-400 hover:underline">
              <PackagePlus size={12} /> {puedeCrearProductos(getSesion()) || altaConFicha() ? "Crear producto nuevo" : "Solicitar nuevo producto maestro"}
            </button>
          )}
        </div>
      )}
      {solicitar && <SolicitarProducto nombre={texto} modulo={modulo} onClose={() => setSolicitar(false)} onCreado={(nuevo) => onChange(nuevo.nombre_normalizado, nuevo)} />}
    </div>
  );
}

/**
 * Unidad de medida de una fila con producto (Williams 2026-11-25): si el producto está en el catálogo maestro,
 * la unidad es SIEMPRE la del catálogo (fija, no se puede cambiar). Otra unidad = otro producto: "¿Otra unidad?"
 * abre la solicitud de producto nuevo, que se autoriza en Ventas › Catálogo de productos.
 * Sin producto del catálogo (texto libre, servicios) se elige de la lista como antes.
 */
export function UnidadProducto({
  nombre,
  value,
  onChange,
  opciones = UNIDADES,
  modulo,
  className,
  conSolicitud = true,
}: {
  nombre: string;
  value: string;
  onChange: (unidad: string) => void;
  opciones?: readonly string[];
  modulo?: string;
  className?: string;
  /** false: sin el enlace "¿Otra unidad?" (gastos de Tesorería, que no piden registrar producto nuevo). */
  conSolicitud?: boolean;
}) {
  useCatalogo(); // vuelve a dibujar cuando carga o cambia el catálogo
  const p = nombre?.trim() ? buscarProducto(nombre) : undefined;
  const fija = p?.unidad?.trim().toUpperCase() || "";
  const [solicitar, setSolicitar] = useState(false);
  useEffect(() => {
    if (fija && value !== fija) onChange(fija);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fija, value]);
  if (!p || !fija)
    return (
      <Select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        options={Array.from(new Set([...opciones, ...(value ? [value] : [])])).map((u) => ({ value: u, label: u }))}
        className={className}
        aria-label="Unidad"
      />
    );
  return (
    <div>
      <Select
        value={fija}
        disabled
        options={[{ value: fija, label: fija }]}
        className={cn("cursor-not-allowed opacity-80", className)}
        title={`Unidad del catálogo maestro (${p.sku}). Para otra unidad, solicite un producto nuevo.`}
        aria-label="Unidad (del catálogo)"
      />
      {conSolicitud && (
        <button type="button" onClick={() => setSolicitar(true)} className="mt-0.5 block whitespace-nowrap text-[11px] text-amber-600 hover:underline">
          ¿Otra unidad?
        </button>
      )}
      {solicitar && (
        <SolicitarProducto
          nombre={`${p.nombre_normalizado} `}
          modulo={modulo}
          motivo={`Otra unidad de medida: ${p.nombre_normalizado} está registrado en ${fija} (${p.sku}).`}
          onClose={() => setSolicitar(false)}
        />
      )}
    </div>
  );
}

/**
 * Producto nuevo fuera del catálogo. Quien tiene permiso (Soporte › Usuarios y accesos › Catálogo de productos en
 * Edición, o creador / admin) lo crea al instante. Los demás lo envían como solicitud: lo aprueba alguien con
 * permiso en Logística › Solicitudes de productos (aviso en la campana).
 */
export function SolicitarProducto({
  nombre,
  modulo,
  motivo,
  onClose,
  onCreado,
}: {
  nombre: string;
  modulo?: string;
  motivo?: string;
  onClose: () => void;
  /** Se llama con el producto recién creado (solo si el usuario tiene permiso). */
  onCreado?: (producto: ProductoMaestro) => void;
}) {
  // Secocha (Williams 2026-12-08): cualquier usuario crea el producto, con la ficha obligatoria
  const conFicha = altaConFicha();
  const puede = conFicha || puedeCrearProductos(getSesion());
  const ficha = useAltaSede();
  const [f, setF] = useState({ nombre, unidad: "UND", marca: "", categoria: sugerirCategoriaVigente(nombre) ?? "", motivo: motivo ?? "" });
  const [enviando, setEnviando] = useState(false);
  const [similar, setSimilar] = useState<string | null>(null);

  const crearDirecto = async (forzar: boolean) => {
    setEnviando(true);
    try {
      if (conFicha && ficha.error) return void toast(ficha.error, "error");
      const r = await crearProducto({ nombre: f.nombre, unidad: f.unidad, marca: f.marca, categoria: f.categoria }, { forzar, ...(conFicha ? { alta: ficha.alta, sedeId: sedeDeFicha() } : {}) });
      if (r.ok) {
        toast(`Producto creado: ${r.producto.sku} · ${r.producto.nombre_normalizado}`, "ok");
        onCreado?.(r.producto);
        onClose();
      } else if (r.error === "PRODUCTO_SIMILAR") setSimilar(r.mensaje);
      else toast(r.mensaje, "error");
    } finally {
      setEnviando(false);
    }
  };

  const enviar = async () => {
    if (puede) return crearDirecto(false);
    setEnviando(true);
    const ok = await ejecutarAsync(
      () => solicitarProducto({ ...f, modulo, usuario: getSesion()?.usuario }),
      "Solicitud enviada: la aprueba quien tiene permiso en Logística › Solicitudes de productos"
    );
    setEnviando(false);
    if (ok) onClose();
  };

  return (
    <Modal open onClose={onClose} title={puede ? "Crear producto nuevo" : "Solicitar nuevo producto maestro"}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Nombre *" className="sm:col-span-2" hint="Revise antes que no exista con otro nombre (marca, medida, presentación).">
          <Input value={f.nombre} onChange={(e) => { setSimilar(null); setF({ ...f, nombre: e.target.value }); }} />
        </Field>
        <Field label="Unidad">
          <Select value={f.unidad} onChange={(e) => setF({ ...f, unidad: e.target.value })} options={UNIDADES.map((u) => ({ value: u, label: u }))} />
        </Field>
        <Field label="Marca">
          <Input value={f.marca} onChange={(e) => setF({ ...f, marca: e.target.value })} />
        </Field>
        <Field label="Categoría" className="sm:col-span-2">
          <SelectCategoria value={f.categoria} onChange={(v) => setF({ ...f, categoria: v })} />
        </Field>
        {conFicha && <CamposAltaSede alta={ficha.alta} setAlta={ficha.setAlta} className="sm:col-span-2" />}
        {!puede && (
          <Field label="Para qué se necesita" className="sm:col-span-2">
            <Textarea value={f.motivo} onChange={(e) => setF({ ...f, motivo: e.target.value })} />
          </Field>
        )}
        {sugerencias(f.nombre, 3).length > 0 && (
          <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2 text-xs text-amber-200 sm:col-span-2">
            Parecidos en el catálogo: {sugerencias(f.nombre, 3).map((s) => `${s.p.nombre_normalizado} (${s.p.sku})`).join(" · ")}
          </div>
        )}
        {similar && (
          <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-2 text-xs text-red-200 sm:col-span-2">
            <p>{similar}</p>
            <p className="mt-1">Si de todos modos es un producto distinto, créelo igual.</p>
          </div>
        )}
        <div className="flex justify-end gap-2 sm:col-span-2">
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          {similar && (
            <Button variant="ghost" onClick={() => crearDirecto(true)} disabled={enviando}>
              Crear de todos modos
            </Button>
          )}
          <Button onClick={enviar} disabled={enviando || (conFicha && !!ficha.error)} title={conFicha ? (ficha.error ?? undefined) : undefined}>
            <PackagePlus size={15} /> {enviando ? "Guardando…" : puede ? "Crear producto" : "Enviar para autorización"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
